import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  parseEther,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ipc } from "viem/node";
import artifact from "../artifact.json" with { type: "json" };
import { Quantara } from "../sdk/index.ts";

const { abi, bytecode } = artifact;
const genesis =
  "0xd6cc3645464c52b28689279443579352b41211474f0ed14b1fb9115b341cc8dc";
const chain = defineChain({
  id: 19480,
  name: "Isolated Anvil",
  nativeCurrency: { name: "QMS", symbol: "QMS", decimals: 18 },
  rpcUrls: { default: { http: [] } },
});

async function setup(t) {
  const dir = mkdtempSync("/tmp/quantara-sdk-");
  const socket = dir + "/rpc.ipc";
  const proc = spawn(
    "anvil",
    [
      "--silent",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--slots-in-an-epoch",
      "1",
      "--chain-id",
      String(chain.id),
      "--no-cors",
      "--ipc",
      socket,
      "--mnemonic-random",
      "--timestamp",
      "1800000000",
    ],
    { stdio: "ignore" },
  );
  let failed;
  proc.on("error", (error) => (failed = error));
  const close = () => {
    process.removeListener("exit", close);
    proc.kill();
    rmSync(dir, { recursive: true, force: true });
  };
  process.once("exit", close);
  t.after(close);
  for (let i = 0; i < 150 && !existsSync(socket) && !failed; i++)
    await delay(30);
  if (failed) throw failed;
  assert.ok(existsSync(socket), "Anvil IPC startup timed out");
  const wallet = createWalletClient({
    chain,
    transport: ipc(socket, { retryCount: 0, timeout: 5000, reconnect: false }),
  });
  const [owner, recipient, other] = await wallet.getAddresses();
  const signer = privateKeyToAccount(generatePrivateKey());
  await wallet.request({
    method: "anvil_setBalance",
    params: [signer.address, "0xde0b6b3a7640000"],
  });
  // Stand in for QMS genesis only. Anvil itself supplies finalized blocks and receipts.
  const client = createPublicClient({
    chain,
    pollingInterval: 30,
    cacheTime: 0,
    transport: custom(
      {
        async request(args) {
          const result = await wallet.request(args);
          if (
            args.method === "eth_getBlockByNumber" &&
            result?.number === "0x0"
          )
            return { ...result, hash: genesis };
          if (args.method === "eth_sendRawTransaction")
            await wallet.request({ method: "anvil_mine", params: ["0x3"] });
          return result;
        },
      },
      { retryCount: 0 },
    ),
  });
  async function confirm(hash) {
    const receipt = await client.waitForTransactionReceipt({
      hash,
      timeout: 10000,
    });
    assert.equal(receipt.status, "success");
    await wallet.request({ method: "anvil_mine", params: ["0x3"] });
    return receipt;
  }
  const deployment = await confirm(
    await wallet.deployContract({
      account: owner,
      abi,
      bytecode,
      value: parseEther("5"),
    }),
  );
  const treasury = deployment.contractAddress;
  const write = async (functionName, args) =>
    confirm(
      await wallet.writeContract({
        address: treasury,
        abi,
        account: owner,
        functionName,
        args,
      }),
    );
  const configure = (paused, version) =>
    write("configure", [
      signer.address,
      recipient,
      parseEther("5"),
      parseEther("1"),
      parseEther("3"),
      paused,
      "Supplier",
      version,
    ]);
  await configure(false, 0n);
  return {
    client,
    treasury,
    signer,
    recipient,
    other,
    configure,
    write,
    deployment,
  };
}

test(
  "Quantara SDK signs payments on an isolated Anvil chain",
  { timeout: 30000 },
  async (t) => {
    const {
      client,
      treasury,
      signer,
      recipient,
      other,
      configure,
      write,
      deployment,
    } = await setup(t);
    const signing = t.mock.method(signer, "signTransaction");
    const sdk = new Quantara({ client, treasury, signer });
    const one = { recipient, amount: "1" };
    const balance = () => client.getBalance({ address: recipient });
    const nonce = () => client.getTransactionCount({ address: signer.address });
    const initial = await balance();

    await t.test(
      "reads the exact policy and previews without broadcasting",
      async () => {
        const policy = await sdk.policy();
        assert.equal(policy.recipient, recipient);
        assert.equal(policy.budget, parseEther("5"));
        assert.equal(policy.daily, parseEther("3"));
        assert.equal(policy.automatic, parseEther("1"));
        assert.equal(policy.used, 0n);
        assert.equal(policy.spent, 0n);
        assert.equal(policy.version, 1n);
        assert.equal(policy.paused, false);
        assert.equal((await sdk.preview(one)).outcome, "automatic");
        assert.equal(
          (await sdk.preview({ ...one, amount: "1.000000000000000001" }))
            .outcome,
          "approval",
        );
        assert.equal(await nonce(), 0);
        assert.equal(signing.mock.callCount(), 0);
      },
    );

    await t.test(
      "refuses the wrong chain, genesis and treasury bytecode before signing",
      async () => {
        for (const overrides of [
          { client: { ...client, getChainId: async () => 1 } },
          {
            client: {
              ...client,
              getBlock: async (args) =>
                args?.blockNumber === 0n
                  ? {
                      ...(await client.getBlock(args)),
                      hash: "0x" + "00".repeat(32),
                    }
                  : client.getBlock(args),
            },
          },
          { treasury: other },
          { client: { ...client, getCode: async () => "0x6000" } },
        ]) {
          await assert.rejects(
            async () =>
              new Quantara({ client, treasury, signer, ...overrides }).pay(one),
            /Unexpected QMS network|Unrecognized Quantara treasury/,
          );
        }
        assert.equal(await nonce(), 0);
        assert.equal(signing.mock.callCount(), 0);
      },
    );

    await t.test(
      "rejects unapproved recipients and invalid or rounded amounts",
      async () => {
        await assert.rejects(
          sdk.pay({ ...one, recipient: other }),
          /Recipient blocked/,
        );
        for (const amount of ["0", "-1", "1e0", "1.0000000000000000001", 1]) {
          await assert.rejects(
            sdk.pay({ recipient, amount }),
            /decimal string|Amount out of range/,
          );
        }
        assert.equal(await nonce(), 0);
        assert.equal(signing.mock.callCount(), 0);
      },
    );

    await t.test(
      "executes at the automatic limit and recovers finalized evidence",
      async () => {
        const payment = await sdk.pay(one);
        assert.equal(payment.outcome, "executed");
        assert.equal(payment.requestId, 0n);
        const receipt = await client.getTransactionReceipt({
          hash: payment.hash,
        });
        assert.equal(receipt.from.toLowerCase(), signer.address.toLowerCase());
        assert.equal(receipt.blockNumber, payment.blockNumber);
        assert.ok(
          (await client.getBlock({ blockTag: "finalized" })).number >=
            payment.blockNumber,
        );
        assert.equal((await sdk.receipt(payment.hash)).outcome, "executed");
        await assert.rejects(
          sdk.receipt(deployment.transactionHash),
          /does not belong/,
        );
        assert.equal(await balance(), initial + parseEther("1"));
      },
    );

    await t.test(
      "blocks over-cap spending and defers settlement until owner approval",
      async () => {
        await assert.rejects(
          sdk.preview({ ...one, amount: "2.000000000000000001" }),
          /Daily limit exceeded/,
        );
        await assert.rejects(
          sdk.pay({ ...one, amount: "3" }),
          /Daily limit exceeded/,
        );
        assert.equal(await nonce(), 1);
        const proposal = await sdk.pay({ ...one, amount: "2" });
        assert.equal(proposal.outcome, "pending");
        assert.equal(proposal.requestId, 1n);
        assert.equal((await sdk.receipt(proposal.hash)).requestId, 1n);
        assert.equal(await balance(), initial + parseEther("1"));
        assert.equal((await sdk.policy()).spent, parseEther("1"));
        await write("decide", [proposal.requestId, true]);
        assert.equal(await balance(), initial + parseEther("3"));
        const policy = await sdk.policy();
        assert.equal(policy.used, parseEther("3"));
        assert.equal(policy.spent, parseEther("3"));
        await assert.rejects(sdk.pay(one), /Daily limit exceeded/);
        assert.equal(await nonce(), 2);
        assert.equal(signing.mock.callCount(), 2);
      },
    );

    await t.test(
      "resets daily usage on chain time and honors an owner pause",
      async () => {
        await client.request({ method: "evm_increaseTime", params: [86400] });
        await client.request({ method: "anvil_mine", params: ["0x3"] });
        assert.equal((await sdk.policy()).used, 0n);
        assert.equal((await sdk.preview(one)).outcome, "automatic");
        await assert.rejects(
          sdk.preview({ ...one, amount: "3" }),
          /Budget exceeded/,
        );
        await configure(true, 1n);
        const policy = await sdk.policy();
        assert.equal(policy.version, 2n);
        assert.equal(policy.paused, true);
        await assert.rejects(sdk.pay(one), /Agent inactive/);
        assert.equal(await nonce(), 2);
        assert.equal(signing.mock.callCount(), 2);
      },
    );
  },
);

test(
  "Quantara SDK protects the signing and broadcast boundary",
  { timeout: 30000 },
  async (t) => {
    const { client, treasury, signer, recipient, configure } = await setup(t);
    const payment = { recipient, amount: "0.000000000000000001" };
    const nonce = () => client.getTransactionCount({ address: signer.address });
    const sdk = new Quantara({ client, treasury, signer });

    await t.test(
      "refuses a stale reviewed version even if the limits are unchanged",
      async () => {
        const { version } = await sdk.preview(payment);
        await configure(false, version);
        await assert.rejects(
          sdk.pay({ ...payment, version }),
          /Policy changed/,
        );
        assert.equal(await nonce(), 0);
      },
    );

    await t.test("rejects a signer that changes the native value", async () => {
      const changed = new Quantara({
        client,
        treasury,
        signer: {
          address: signer.address,
          signTransaction: (tx) => signer.signTransaction({ ...tx, value: 1n }),
        },
      });
      await assert.rejects(changed.pay(payment), /Signer changed payment/);
      assert.equal(await nonce(), 0);
    });

    await t.test(
      "aborts before broadcast if saving the prepared hash fails",
      async () => {
        const failed = new Quantara({
          client,
          treasury,
          signer,
          onPrepared: async () => {
            throw Error("Storage unavailable");
          },
        });
        await assert.rejects(failed.pay(payment), /Storage unavailable/);
        assert.equal(await nonce(), 0);
      },
    );

    await t.test(
      "recovers a lost broadcast response without paying twice",
      async () => {
        let saved;
        let broadcast;
        const interrupted = new Quantara({
          client: {
            ...client,
            async sendRawTransaction(args) {
              if (!saved) throw Error("Hash was not saved first");
              broadcast = await client.sendRawTransaction(args);
              throw Error("Disconnected after sending");
            },
          },
          treasury,
          signer,
          onPrepared(hash) {
            saved = hash;
          },
        });
        const first = interrupted.pay(payment);
        await assert.rejects(interrupted.pay(payment), /already in progress/);
        await assert.rejects(first, /Payment not confirmed/);
        assert.match(saved, /^0x[0-9a-f]{64}$/);
        assert.equal(saved, broadcast);
        await assert.rejects(
          interrupted.pay(payment),
          /Resolve previous payment/,
        );
        const receipt = await interrupted.receipt(saved);
        assert.equal(receipt.amount, 1n);
        assert.equal(receipt.outcome, "executed");
        assert.equal((await sdk.policy()).spent, 1n);
        assert.equal(await nonce(), 1);
      },
    );
  },
);
