import {
  createPublicClient,
  http,
  encodeFunctionData,
  getAddress,
  isAddress,
  zeroAddress,
  parseEther,
  formatEther,
  numberToHex,
  keccak256,
  maxUint256,
  decodeErrorResult,
  parseEventLogs,
} from "viem";
import artifact from "./artifact.json" with { type: "json" };
import { qms, getSession, walletError } from "./wallet.mjs";

export const rpc = createPublicClient({
  chain: qms,
  cacheTime: 0,
  transport: http(qms.rpcUrls.default.http[0], {
    batch: { batchSize: 8, wait: 12 },
    timeout: 10000,
    retryCount: 1,
  }),
});
export const explorer = qms.blockExplorers.default.url;
export const genesis =
  "0xd6cc3645464c52b28689279443579352b41211474f0ed14b1fb9115b341cc8dc";
export const short = (x) => x.slice(0, 6) + "…" + x.slice(-4);
export const money = (x) => formatEther(x) + " QMS";
export const perPage = 6;
export const isHash = (s) => /^0x[0-9a-f]{64}$/i.test(s);
const { abi, bytecode, runtimeHash } = artifact;
export class Issue extends Error {}
export function explain(e) {
  if (e instanceof Issue) return e.message;
  if (e?.walk) {
    const cause = e.walk(
      (c) =>
        c?.data?.errorName ||
        c?.reason ||
        (typeof c?.data === "string" && c.data.startsWith("0x08c379a0")),
    );
    let reason = cause?.reason || cause?.data?.args?.[0];
    if (!reason && typeof cause?.data === "string") {
      try {
        reason = decodeErrorResult({ abi, data: cause.data }).args?.[0];
      } catch {}
    }
    if (reason) return "Simulation blocked · " + String(reason).slice(0, 100);
  }
  if (/insufficient funds/i.test(e?.message))
    return "The signer needs test QMS for this amount and network fees.";
  return "Could not verify QMS data. Check your connection and refresh.";
}
export function addressOf(raw) {
  const x = raw?.trim();
  if (!x || !isAddress(x) || x.toLowerCase() === zeroAddress)
    throw new Issue(
      "Enter a valid nonzero EVM address. Check the letter case.",
    );
  return getAddress(x);
}
export function units(input, zero = false) {
  const s = String(input).trim();
  if (!/^\d{1,60}(\.\d{1,18})?$/.test(s))
    throw new Issue("Use a decimal amount with up to 18 decimal places.");
  const n = parseEther(s);
  if ((!zero && !n) || n > maxUint256)
    throw new Issue("Amount is outside the permitted range.");
  return n;
}
export async function network(client = rpc) {
  const [chain, first, latest, final] = await Promise.all([
    client.getChainId(),
    client.getBlock({ blockNumber: 0n }),
    client.getBlock({ blockTag: "latest" }),
    client.getBlock({ blockTag: "finalized" }),
  ]);
  if (chain !== qms.id || first.hash !== genesis)
    throw new Issue(
      "Unexpected network or testnet reset. Confirm the current QMS network before continuing.",
    );
  if (final.number > latest.number)
    throw new Issue(
      "QMS nodes disagree on the current head. Refresh to retry.",
    );
  return {
    head: latest.number,
    number: final.number,
    time: final.timestamp,
    hash: final.hash,
  };
}
async function requireVault(client, address, blockNumber) {
  const code = await client.getCode({ address, blockNumber });
  if (!code || code === "0x")
    throw new Issue(
      "No finalized contract at this address. Check the network, address or deployment receipt.",
    );
  if (keccak256(code) !== runtimeHash)
    throw new Issue(
      "This address does not contain this version of Quantara. Check the contract address.",
    );
}
export async function readVault(
  client,
  address,
  snapshot,
  account,
  agentPage = 0,
  requestPage = 0,
) {
  const blockNumber = snapshot.number;
  await requireVault(client, address, blockNumber);
  const read = (functionName, ...args) =>
    client.readContract({ address, abi, functionName, args, blockNumber });
  const [owner, balance, reserved, agentCount, count, deployedBlock] =
    await Promise.all([
      read("owner"),
      client.getBalance({ address, blockNumber }),
      read("reserved"),
      read("agentCount"),
      read("count"),
      read("deployedBlock"),
    ]);
  const indices = (total, page) =>
    Array.from(
      { length: perPage },
      (_, i) => total - BigInt(i + page * perPage),
    ).filter((i) => i > 0n);
  const hydrate = (key, name, policy) => ({
    key,
    name,
    ...policy,
    used: policy.day === snapshot.time / 86400n ? policy.used : 0n,
  });
  const [agents, requests, own] = await Promise.all([
    Promise.all(
      indices(agentCount, agentPage).map(async (n) =>
        hydrate(...(await read("agentAt", n - 1n))),
      ),
    ),
    Promise.all(
      indices(count, requestPage).map(async (id) => {
        const [r, recipient, name, stale] = await read("requestAt", id);
        return { ...r, id, recipient, name, stale };
      }),
    ),
    account && account !== owner ? read("agents", account) : null,
  ]);
  const signer = own?.[8]
    ? hydrate(
        account,
        await read("names", account),
        Object.fromEntries(
          [
            "recipient",
            "budget",
            "spent",
            "automatic",
            "daily",
            "day",
            "used",
            "paused",
            "version",
          ].map((k, i) => [k, own[i]]),
        ),
      )
    : null;
  return {
    address,
    owner,
    balance,
    reserved,
    agentCount,
    count,
    deployedBlock,
    agents,
    requests,
    signer,
    blockNumber,
  };
}
export async function recent(client, vault, until) {
  const toBlock = until ?? vault.blockNumber;
  const fromBlock =
    toBlock - 499n > vault.deployedBlock ? toBlock - 499n : vault.deployedBlock;
  // The public QMS RPC accepts at most 100 blocks per eth_getLogs call.
  // Keep a 500-block page and only show it once every range has loaded.
  const ranges = [];
  for (let start = fromBlock; start <= toBlock; start += 100n) {
    ranges.push(
      client.getLogs({
        address: vault.address,
        fromBlock: start,
        toBlock: start + 99n < toBlock ? start + 99n : toBlock,
      }),
    );
  }
  const logs = (await Promise.all(ranges)).flat();
  return { fromBlock, toBlock, logs: parseEventLogs({ abi, logs }).reverse() };
}

export function prepare(mode, fields, { account, vault, agent, request }) {
  const base = { account, value: 0n, mode };
  if (mode === "Deploy treasury")
    return {
      ...base,
      value: units(fields.amount, true),
      data: bytecode,
      summary: "Create a new treasury owned by your connected wallet.",
    };
  const tx = (functionName, args, summary, value = 0n) => ({
    ...base,
    to: vault.address,
    summary,
    value,
    data: encodeFunctionData({ abi, functionName, args }),
  });
  if (mode === "Deposit")
    return tx(
      "deposit",
      [],
      "Add funds to this treasury.",
      units(fields.amount),
    );
  if (mode === "Withdraw")
    return tx(
      "withdraw",
      [units(fields.amount)],
      "Return " + money(units(fields.amount)) + " to the owner.",
    );
  if (mode === "Request payment") {
    const n = units(fields.amount);
    return {
      ...tx(
        "pay",
        [agent.recipient, n, agent.version],
        (n > agent.automatic ? "Request approval for " : "Pay ") +
          money(n) +
          " to " +
          agent.recipient +
          ".",
      ),
      policy: { key: agent.key, version: agent.version },
    };
  }
  if (mode === "Approve" || mode === "Reject")
    return tx(
      "decide",
      [request.id, mode === "Approve"],
      mode +
        " request #" +
        request.id +
        " for " +
        money(request.amount) +
        " to " +
        request.recipient +
        ".",
    );
  if (!["Create agent", "Edit policy", "Pause", "Resume"].includes(mode))
    throw new Issue("Unknown transaction.");
  const edit = mode === "Edit policy" || mode === "Create agent";
  const key = agent?.key ?? addressOf(fields.key);
  const recipient = edit ? addressOf(fields.recipient) : agent.recipient;
  const name = edit ? fields.name.trim() : agent.name;
  const budget = edit ? units(fields.budget, true) : agent.budget;
  const daily = edit ? units(fields.daily) : agent.daily;
  const automatic = edit ? units(fields.automatic, true) : agent.automatic;
  if (!name || new TextEncoder().encode(name).length > 48)
    throw new Issue("Use a name between 1 and 48 UTF-8 bytes.");
  if (!agent && budget === 0n)
    throw new Issue("Set a positive starting budget.");
  if (automatic > daily)
    throw new Issue("The automatic threshold must fit within the daily limit.");
  const paused = mode === "Pause" || (mode === "Edit policy" && agent.paused);
  return {
    ...tx(
      "configure",
      [
        key,
        recipient,
        budget,
        automatic,
        daily,
        paused,
        name,
        agent?.version ?? 0n,
      ],
      name +
        " · " +
        key +
        " · Recipient " +
        recipient +
        " · Budget " +
        money(budget) +
        " · Daily " +
        money(daily) +
        " · Automatic " +
        money(automatic) +
        (paused ? " · Paused" : " · Active"),
    ),
    policy: { key, version: agent?.version ?? 0n },
  };
}
async function checkSigner(provider, account) {
  const session = await getSession(provider);
  if (session.chainId !== qms.id || account !== session.account)
    throw new Issue(
      "Account or network changed. Close this review and reconnect.",
    );
}
export async function preflight(client, provider, tx) {
  await checkSigner(provider, tx.account);
  const snapshot = await network(client);
  if (Math.floor(Date.now() / 1000) - Number(snapshot.time) > 600)
    throw new Issue(
      "Finalized state is more than ten minutes old. Check the network before signing.",
    );
  if (tx.to) await requireVault(client, tx.to, snapshot.number);
  if (tx.policy) {
    const a = await client.readContract({
      address: tx.to,
      abi,
      functionName: "agents",
      args: [tx.policy.key],
    });
    if (a[8] !== tx.policy.version)
      throw new Issue(
        "Agent already exists or the policy changed. Refresh and edit the existing agent.",
      );
  }
  const txFields = {
    account: tx.account,
    to: tx.to,
    data: tx.data,
    value: tx.value,
  };
  const [gasEstimate, fees, balance] = await Promise.all([
    client.estimateGas(txFields),
    client.estimateFeesPerGas(),
    client.getBalance({ address: tx.account }),
  ]);
  const gas = (gasEstimate * 120n + 99n) / 100n;
  const fee = gas * fees.maxFeePerGas;
  if (balance < tx.value + fee)
    throw new Issue(
      "The wallet needs more test QMS to cover the transfer and maximum network fee.",
    );
  return { gas, fee, ...fees };
}
export async function sign(provider, tx, quote) {
  let timer;
  await checkSigner(provider, tx.account);
  try {
    const hash = await Promise.race([
      provider.request({
        method: "eth_sendTransaction",
        params: [
          {
            from: tx.account,
            ...(tx.to ? { to: tx.to } : {}),
            chainId: numberToHex(qms.id),
            data: tx.data,
            value: numberToHex(tx.value),
            gas: numberToHex(quote.gas),
            maxFeePerGas: numberToHex(quote.maxFeePerGas),
            maxPriorityFeePerGas: numberToHex(quote.maxPriorityFeePerGas),
          },
        ],
      }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Issue(
                "Wallet confirmation timed out. Check your wallet history before retrying.",
              ),
            ),
          120000,
        );
      }),
    ]);
    if (!isHash(hash))
      throw new Issue(
        "No valid hash returned. Check your wallet activity before retrying.",
      );
    return hash;
  } catch (e) {
    if (e instanceof Issue) throw e;
    throw new Issue(
      walletError(e) + " Check wallet history before sending again.",
    );
  } finally {
    clearTimeout(timer);
  }
}
export async function receiptState(client, hash, snapshot, sent) {
  if (!isHash(hash)) throw new Issue("Invalid transaction hash.");
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash });
  } catch (e) {
    if (e.name === "TransactionReceiptNotFoundError")
      return { stage: "Submitted" };
    throw e;
  }
  if (sent) {
    if (
      receipt.from.toLowerCase() !== sent.account.toLowerCase() ||
      receipt.to?.toLowerCase() !== sent.target?.toLowerCase()
    )
      throw new Issue(
        "Receipt does not match the selected wallet or treasury. Check the explorer.",
      );
  }
  const block = await client.getBlock({ blockNumber: receipt.blockNumber });
  if (block.hash !== receipt.blockHash) return { stage: "Rechecking chain" };
  const result = { block: receipt.blockNumber };
  if (snapshot.number < receipt.blockNumber)
    return { ...result, stage: "Included" };
  if (receipt.status !== "success")
    return { ...result, stage: "Reverted", done: true };
  if (sent?.payload) {
    const actual = await client.getTransaction({ hash });
    if (
      keccak256(actual.input) !== sent.payload ||
      actual.value.toString() !== sent.value
    )
      throw new Issue(
        "Transaction differs from the reviewed call. Check the explorer.",
      );
  }
  if (receipt.contractAddress)
    await requireVault(client, receipt.contractAddress, snapshot.number);
  const decision = parseEventLogs({
    abi,
    logs: receipt.logs.filter(
      (log) => log.address.toLowerCase() === receipt.to?.toLowerCase(),
    ),
    eventName: "Decision",
  })[0];
  return {
    ...result,
    stage: "Finalized",
    done: true,
    created: receipt.contractAddress,
    decision: decision?.args.result,
  };
}
