import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import solc from "solc";
import { parseEventLogs, zeroAddress } from "viem";
import { createChain } from "../chain.mjs";

const source = readFileSync(
  new URL("../contracts/AgentTreasury.sol", import.meta.url),
  "utf8",
);
const output = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources: { "contracts/AgentTreasury.sol": { content: source } },
      settings: {
        evmVersion: "cancun",
        optimizer: { enabled: true, runs: 200 },
        outputSelection: {
          "*": {
            "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
          },
        },
      },
    }),
  ),
);
assert.ok(output.contracts, JSON.stringify(output.errors));
const { abi, evm } =
  output.contracts["contracts/AgentTreasury.sol"].AgentTreasury;

test("AgentTreasury wallet and accounting on an isolated Anvil chain", async (t) => {
  const {
    client,
    owner,
    keys: [a, b, c],
    vendor,
    close,
  } = await createChain();
  t.after(close);
  async function confirm(hash) {
    const receipt = await client.waitForTransactionReceipt({
      hash,
      pollingInterval: 30,
      timeout: 10000,
    });
    assert.equal(receipt.status, "success");
    return receipt;
  }
  const deployment = await confirm(
    await client.deployContract({
      account: owner,
      abi,
      bytecode: "0x" + evm.bytecode.object,
      value: 1000n,
    }),
  );
  const address = deployment.contractAddress;
  const balance = (target = address) => client.getBalance({ address: target });
  const read = (functionName, ...args) =>
    client.readContract({ address, abi, functionName, args });
  const events = (r) => parseEventLogs({ abi, logs: r.logs });
  async function send(account, functionName, args = [], value = 0n) {
    const { request } = await client.simulateContract({
      account,
      address,
      abi,
      functionName,
      args,
      value,
    });
    return events(await confirm(await client.writeContract(request)))[0];
  }
  const policy = [a, vendor, 800n, 50n, 200n, false, "Operations"];
  const version = async (key) => (await read("agents", key))[8];
  const configure = async (...args) =>
    send(owner, "configure", [...args, await version(args[0])]);
  const pay = async (n) => send(a, "pay", [vendor, n, await version(a)]);
  const decide = (n, approve) => send(owner, "decide", [n, approve]);
  // Pin UTC away from midnight, including when tests are launched near a day boundary.
  const nextDay = async () => {
    const { timestamp } = await client.getBlock();
    await client.request({
      method: "evm_setNextBlockTimestamp",
      params: [Number((timestamp / 86400n + 1n) * 86400n)],
    });
    await client.request({ method: "evm_mine", params: [] });
  };
  await nextDay();
  await t.test(
    "records owner, creation block, initial funds and stable runtime",
    async () => {
      assert.equal(await read("owner"), owner);
      assert.equal(await read("deployedBlock"), deployment.blockNumber);
      assert.equal(events(deployment)[0].args.amount, 1000n);
      assert.equal(
        await client.getCode({ address }),
        "0x" + evm.deployedBytecode.object,
      );
    },
  );
  await t.test(
    "validates assignment and keeps management owner-only",
    async () => {
      await assert.rejects(send(a, "configure", [...policy, 0n]), /Owner only/);
      await assert.rejects(send(a, "withdraw", [10n]), /Owner only/);
      await assert.rejects(send(a, "decide", [1n, true]), /Owner only/);
      await assert.rejects(
        configure(owner, ...policy.slice(1)),
        /Invalid agent/,
      );
      await assert.rejects(
        configure(a, zeroAddress, ...policy.slice(2)),
        /Invalid recipient/,
      );
      await assert.rejects(
        configure(...policy.slice(0, -1), "é".repeat(25)),
        /Invalid name/,
      );
      await assert.rejects(
        configure(a, vendor, 200n, 201n, 200n, false, "Ops"),
        /Invalid limits/,
      );
      const log = await configure(...policy);
      assert.equal(log.args.version, 1n);
      assert.equal(await read("keys", 0n), a);
      assert.equal(await read("names", a), "Operations");
      assert.equal(await read("reserved"), 800n);
    },
  );
  await t.test(
    "native deposits and withdrawals preserve other agents' funds",
    async () => {
      await assert.rejects(
        send(owner, "withdraw", [201n]),
        /Insufficient unallocated/,
      );
      await assert.rejects(send(owner, "deposit"), /Empty deposit/);
      assert.equal((await send(b, "deposit", [], 20n)).args.sender, b);
      assert.equal((await send(owner, "withdraw", [10n])).args.amount, 10n);
      const receipt = await confirm(
        await client.sendTransaction({ account: b, to: address, value: 5n }),
      );
      assert.equal(events(receipt)[0].args.amount, 5n);
      assert.equal(await balance(), 1015n);
      await assert.rejects(
        configure(b, vendor, 216n, 50n, 100n, false, "Ops2"),
        /Insufficient unallocated/,
      );
      await configure(b, vendor, 215n, 50n, 100n, false, "Ops2");
      assert.equal(await read("reserved"), 1015n);
    },
  );
  await t.test(
    "enforces designated signer, recipient and automatic threshold",
    async () => {
      const start = await balance(vendor);
      await assert.rejects(send(c, "pay", [vendor, 10n, 0n]), /Agent inactive/);
      await assert.rejects(
        send(a, "pay", [b, 1n, await version(a)]),
        /Recipient blocked/,
      );
      await assert.rejects(pay(0n), /Budget exceeded/);
      assert.equal((await pay(50n)).args.result, "Executed");
      assert.equal((await pay(100n)).args.result, "Pending");
      assert.equal((await pay(80n)).args.id, 2n);
      assert.equal((await balance(vendor)) - start, 50n);
      assert.equal(await read("reserved"), 965n);
    },
  );
  await t.test(
    "approval checks daily caps again and closes the proposal once",
    async () => {
      assert.equal((await decide(1n, true)).args.result, "Executed");
      await assert.rejects(decide(1n, true), /Request closed/);
      await assert.rejects(decide(2n, true), /Daily limit exceeded/);
      assert.equal((await decide(2n, false)).args.result, "Rejected");
      assert.equal(await read("count"), 2n);
      assert.equal(await balance(), 865n);
    },
  );
  await t.test(
    "UTC day rolls over independently from lifetime budget",
    async () => {
      await assert.rejects(pay(51n), /Daily limit exceeded/);
      await nextDay();
      assert.equal((await pay(51n)).args.result, "Pending");
      await pay(40n);
      const p = await read("agents", a);
      assert.equal(p[2], 190n);
      assert.equal(p[6], 40n);
    },
  );
  await t.test(
    "pause invalidates proposals and edits do not reset usage",
    async () => {
      await configure(...policy.slice(0, 5), true, "Ops");
      await assert.rejects(pay(1n), /Agent inactive/);
      await configure(...policy);
      await assert.rejects(decide(3n, true), /Policy changed/);
      await decide(3n, false);
      assert.equal(await read("agentCount"), 2n);
      await assert.rejects(
        configure(a, vendor, 189n, 50n, 200n, false, "Ops"),
        /Invalid limits/,
      );
      await configure(a, vendor, 200n, 20n, 30n, false, "Ops");
      await assert.rejects(pay(5n), /Daily limit exceeded/);
      await nextDay();
      await assert.rejects(pay(11n), /Budget exceeded/);
      await pay(10n);
      assert.equal(await read("reserved"), 215n);
      await send(owner, "withdraw", [600n]);
      assert.equal(await balance(), 215n);
    },
  );
  await t.test(
    "agentAt and requestAt return original vendor for stale requests",
    async () => {
      const [signer, label, policy] = await read("agentAt", 1n);
      assert.equal(signer, b);
      assert.equal(label, "Ops2");
      assert.equal(policy.budget, 215n);
      await assert.rejects(read("requestAt", 0n), /Unknown request/);
      const {
        args: { id },
      } = await send(b, "pay", [vendor, 51n, policy.version]);
      assert.equal((await read("requestAt", id))[3], false);
      await configure(b, c, 215n, 50n, 100n, false, "Renamed");
      const [request, recipient, name, stale] = await read("requestAt", id);
      assert.equal(stale, true);
      assert.equal(request.agent, b);
      assert.equal(request.open, true);
      assert.equal(request.amount, 51n);
      assert.equal(recipient, vendor);
      assert.equal(name, "Renamed");
      await assert.rejects(decide(id, true), /Policy changed/);
      await decide(id, false);
      assert.equal((await read("requestAt", id))[0].open, false);
    },
  );
  await t.test(
    "stale policy edits and payment intents fail before changing funds",
    async () => {
      const previous = await version(b);
      const oldPolicy = [b, c, 215n, 50n, 100n, false, "Renamed", previous];
      await configure(b, c, 215n, 80n, 100n, false, "Updated");
      const start = await balance(c);
      const pending = await read("count");
      await assert.rejects(
        send(owner, "configure", oldPolicy),
        /Policy changed/,
      );
      await assert.rejects(
        send(b, "pay", [c, 60n, previous]),
        /Policy changed/,
      );
      assert.equal(await balance(c), start);
      assert.equal(await read("count"), pending);
      assert.equal(await read("names", b), "Updated");
      assert.equal(
        (await send(b, "pay", [c, 60n, previous + 1n])).args.result,
        "Executed",
      );
      assert.equal(await balance(c), start + 60n);
    },
  );
});
