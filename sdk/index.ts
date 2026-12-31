import {
  createPublicClient,
  defineChain,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  keccak256,
  maxUint256,
  parseAbi,
  parseEther,
  parseEventLogs,
  parseTransaction,
  recoverTransactionAddress,
  zeroAddress,
  type Address,
  type Hash,
  type TransactionSerializedEIP1559,
  type Hex,
  type PublicClient,
  type TransactionSerializableEIP1559,
} from "viem";

const chain = defineChain({
  id: 19480,
  name: "QMS Testnet",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.testnet.qms.finance"] } },
});
const genesis =
  "0xd6cc3645464c52b28689279443579352b41211474f0ed14b1fb9115b341cc8dc";
const runtime =
  "0x75a481cf1ae639f3a947d108cb29485c2b0b806c088daebf2444a40ca3c1a52a";
const abi = parseAbi([
  "function agents(address) view returns (address,uint256,uint256,uint256,uint256,uint256,uint256,bool,uint256)",
  "function pay(address recipient,uint256 amount,uint256 expectedVersion)",
  "event Decision(address indexed agent,uint256 amount,uint256 indexed id,string result)",
]);
export interface AgentSigner {
  address: Address;
  signTransaction(tx: TransactionSerializableEIP1559): Promise<Hex>;
}
export interface Payment {
  recipient: Address;
  /** Positive decimal QMS, up to 18 fractional digits. */
  amount: string;
  /** Require the same policy as the caller reviewed, even across separate calls. */
  version?: bigint;
}
export interface PaymentReceipt {
  hash: Hash;
  blockNumber: bigint;
  amount: bigint;
  requestId: bigint;
  outcome: "executed" | "pending";
}
export interface Options {
  treasury: Address;
  signer: AgentSigner;
  client?: PublicClient;
  /** Persist this hash before broadcast. Throw to abort submission. */
  onPrepared?: (hash: Hash) => void | Promise<void>;
}

function address(input: Address) {
  if (!isAddress(input) || input === zeroAddress)
    throw new Error("Invalid address");
  return getAddress(input);
}
function isEip1559(value: Hex): value is TransactionSerializedEIP1559 {
  return /^0x02(?:[a-f0-9]{2})+$/i.test(value);
}
function units(input: string) {
  if (typeof input !== "string" || !/^[0-9]{1,60}(\.[0-9]{1,18})?$/.test(input))
    throw new Error("Use a decimal string with at most 18 decimal places");
  const n = parseEther(input);
  if (!n || n > maxUint256) throw new Error("Amount out of range");
  return n;
}

export class Quantara {
  readonly treasury: Address;
  readonly agent: Address;
  #client: PublicClient;
  #signer: AgentSigner;
  #prepared: Options["onPrepared"];
  #sending = false;
  #uncertain?: Hash;

  constructor(options: Options) {
    this.treasury = address(options.treasury);
    this.#signer = options.signer;
    this.agent = address(options.signer.address);
    this.#prepared = options.onPrepared;
    this.#client =
      options.client ??
      createPublicClient({
        chain,
        cacheTime: 0,
        transport: http(chain.rpcUrls.default.http[0], { retryCount: 0 }),
      });
  }

  async #checkpoint() {
    const c = this.#client;
    const [id, first, block] = await Promise.all([
      c.getChainId(),
      c.getBlock({ blockNumber: 0n }),
      c.getBlock({ blockTag: "finalized" }),
    ]);
    if (id !== chain.id || first.hash !== genesis)
      throw new Error("Unexpected QMS network or reset");
    const code = await c.getCode({
      address: this.treasury,
      blockNumber: block.number,
    });
    if (!code || keccak256(code) !== runtime)
      throw new Error("Unrecognized Quantara treasury");
    return block;
  }

  /** Amounts returned by the SDK are in base units. Daily usage follows UTC chain time. */
  async policy() {
    const block = await this.#checkpoint();
    const [
      recipient,
      budget,
      spent,
      automatic,
      daily,
      day,
      used,
      paused,
      version,
    ] = await this.#client.readContract({
      address: this.treasury,
      abi,
      functionName: "agents",
      args: [this.agent],
      blockNumber: block.number,
    });
    if (!version) throw new Error("Agent is not registered");
    return {
      recipient,
      budget,
      spent,
      automatic,
      daily,
      used: day === block.timestamp / 86400n ? used : 0n,
      paused,
      version,
      blockNumber: block.number,
    };
  }

  /** Simulate at one finalized block. The contract rechecks policy and limits at execution. */
  async preview(input: Payment) {
    const recipient = address(input.recipient);
    const amount = units(input.amount);
    const expected = input.version;
    const p = await this.policy();
    if (expected !== undefined && p.version !== expected)
      throw new Error("Policy changed");
    if (recipient !== p.recipient) throw new Error("Recipient blocked");
    if (p.paused) throw new Error("Agent inactive");
    // Some RPC nodes suppress revert reasons. Explain deterministic failures
    // from the same finalized state, never by guessing from a transport error.
    if (amount > p.budget - p.spent) throw new Error("Budget exceeded");
    if (amount > p.daily - p.used) throw new Error("Daily limit exceeded");
    const args = [recipient, amount, p.version] as const;
    await this.#client.simulateContract({
      address: this.treasury,
      account: this.agent,
      abi,
      functionName: "pay",
      args,
      blockNumber: p.blockNumber,
    });
    const outcome = amount <= p.automatic ? "automatic" : "approval";
    return {
      recipient,
      amount,
      version: p.version,
      blockNumber: p.blockNumber,
      outcome,
    } as const;
  }

  /** Submit once. A pending receipt is a request only, even if settled by a later owner transaction. */
  async pay(input: Payment): Promise<PaymentReceipt> {
    if (this.#sending) throw new Error("A payment is already in progress");
    if (this.#uncertain)
      throw new Error(
        "Resolve previous payment with receipt(): " + this.#uncertain,
      );
    this.#sending = true;
    try {
      const c = this.#client;
      const p = await this.preview(input);
      const data = encodeFunctionData({
        abi,
        functionName: "pay",
        args: [p.recipient, p.amount, p.version],
      });
      const call = { account: this.agent, to: this.treasury, value: 0n, data };
      const [estimate, fees, nonce, balance] = await Promise.all([
        c.estimateGas(call),
        c.estimateFeesPerGas({ type: "eip1559", chain }),
        c.getTransactionCount({ address: this.agent, blockTag: "pending" }),
        c.getBalance({ address: this.agent }),
      ]);
      const gas = (estimate * 13n) / 10n;
      const { maxFeePerGas, maxPriorityFeePerGas } = fees;
      if (gas * maxFeePerGas > parseEther("0.01"))
        throw new Error("Gas cost exceeds the 0.01 test QMS safety limit");
      if (gas * maxFeePerGas > balance)
        throw new Error("Insufficient agent gas balance");
      const tx = {
        type: "eip1559",
        chainId: chain.id,
        nonce,
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas,
        to: this.treasury,
        value: 0n,
        data,
      } as const;
      const signed = await this.#signer.signTransaction({ ...tx });
      if (!isEip1559(signed))
        throw new Error("Expected a signed EIP-1559 transaction");
      const recovered = await recoverTransactionAddress({
        serializedTransaction: signed,
      });
      const actual = parseTransaction(signed);
      if (
        recovered !== this.agent ||
        actual.chainId !== chain.id ||
        actual.type !== tx.type ||
        actual.nonce !== nonce ||
        actual.gas !== gas ||
        actual.maxFeePerGas !== maxFeePerGas ||
        (actual.maxPriorityFeePerGas ?? 0n) !== maxPriorityFeePerGas ||
        !actual.to ||
        getAddress(actual.to) !== this.treasury ||
        actual.data !== data ||
        (actual.value ?? 0n) !== 0n ||
        actual.accessList?.length
      )
        throw new Error("Signer changed payment");
      const hash = keccak256(signed);
      await this.#prepared?.(hash);
      this.#uncertain = hash;
      try {
        if (
          (await c.sendRawTransaction({ serializedTransaction: signed })) !==
          hash
        )
          throw new Error("RPC hash mismatch");
        return await this.receipt(hash);
      } catch {
        // Raw RPC errors may contain the serialized transaction. Keep recovery keyed to its hash.
        throw new Error(
          "Payment not confirmed. Check receipt before retrying: " + hash,
        );
      }
    } finally {
      this.#sending = false;
    }
  }

  /** Recover this agent's original payment decision without resubmitting. */
  async receipt(hash: Hash): Promise<PaymentReceipt> {
    const c = this.#client;
    await this.#checkpoint();
    const r = await c.waitForTransactionReceipt({
      hash,
      timeout: 90000,
      checkReplacement: false,
    });
    if (
      r.transactionHash !== hash ||
      !r.to ||
      getAddress(r.to) !== this.treasury ||
      getAddress(r.from) !== this.agent
    )
      throw new Error("Receipt does not belong to this agent and treasury");
    const deadline = Date.now() + 180000;
    while (
      (await c.getBlock({ blockTag: "finalized" })).number < r.blockNumber
    ) {
      if (Date.now() > deadline)
        throw new Error("Waiting for QMS finality: " + hash);
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(c.pollingInterval, 3000)),
      );
    }
    const block = await c.getBlock({ blockNumber: r.blockNumber });
    if (
      r.blockHash !== block.hash ||
      block.transactions[r.transactionIndex] !== hash
    )
      throw new Error("Receipt is outside the canonical chain");
    if (this.#uncertain === hash) this.#uncertain = undefined;
    if (r.status !== "success") throw new Error("Payment reverted: " + hash);
    const decisions = parseEventLogs({
      abi,
      eventName: "Decision",
      logs: r.logs.filter((l) => getAddress(l.address) === this.treasury),
    });
    if (decisions.length !== 1)
      throw new Error("Expected one treasury decision");
    const { agent, amount, id, result } = decisions[0].args;
    if (
      agent !== this.agent ||
      !(
        (result === "Executed" && id === 0n) ||
        (result === "Pending" && id > 0n)
      )
    )
      throw new Error("Unexpected treasury decision");
    return {
      hash,
      blockNumber: r.blockNumber,
      amount,
      requestId: id,
      outcome: result === "Executed" ? "executed" : "pending",
    };
  }
}
