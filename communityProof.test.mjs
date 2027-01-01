import assert from "node:assert/strict";
import test from "node:test";
import solc from "solc";
import { encodeAbiParameters, encodeEventTopics, toHex } from "viem";
import artifact from "./artifact.json" with { type: "json" };
import input from "./public/standard-input.json" with { type: "json" };
import proof from "./proofs/qms-testnet.json" with { type: "json" };
import { ProofError, scanTreasury } from "./communityProof.mjs";
import { genesis } from "./qms.mjs";

const { owner, treasury, supplier, agent } = proof;
const compiled = JSON.parse(solc.compile(JSON.stringify(input)));
const runtime =
  "0x" +
  compiled.contracts["contracts/AgentTreasury.sol"].AgentTreasury.evm
    .deployedBytecode.object;
const hash = (n) => toHex(n, { size: 32 });
const deployment = {
  from: owner,
  to: null,
  input: artifact.bytecode,
  nonce: 0,
};

function event(blockNumber, eventName, args, logIndex = 0) {
  const abi = artifact.abi;
  const fields = abi
    .find((e) => e.name === eventName)
    .inputs.filter((f) => !f.indexed);
  return {
    address: treasury,
    blockNumber,
    logIndex,
    transactionIndex: logIndex,
    blockHash: hash(blockNumber),
    transactionHash: hash(blockNumber * 10n + BigInt(logIndex)),
    data: encodeAbiParameters(
      fields,
      fields.map((f) => args[f.name]),
    ),
    topics: encodeEventTopics({ abi, eventName, args }),
    removed: false,
  };
}
const deposit = event(10n, "Deposited", { sender: owner, amount: 5n });
const policy = {
  agent,
  recipient: supplier,
  budget: 5n,
  automatic: 1n,
  daily: 3n,
  paused: false,
  version: 1n,
};
const decision = (block, id, result, idx = 0) =>
  event(block, "Decision", { id, result, amount: 1n, agent }, idx);

// A local RPC fixture with real ABI encoding and the compiled runtime. No network calls.
function fixture(logs = []) {
  const ranges = [];
  const client = {
    async getChainId() {
      return 19480;
    },
    async getBlock({ blockTag, blockNumber, includeTransactions }) {
      if (blockNumber === 0n) return { hash: genesis };
      const number = blockNumber ?? (blockTag === "latest" ? 530n : 520n);
      const transactions = [];
      for (const log of logs)
        if (log.blockNumber === number)
          transactions[log.transactionIndex] = log.transactionHash;
      return {
        number,
        hash: hash(number),
        timestamp: BigInt(Math.floor(Date.now() / 1000)),
        transactions: includeTransactions ? [deployment] : transactions,
      };
    },
    async getCode({ address, blockNumber }) {
      assert.equal(address, treasury);
      assert.equal(blockNumber, 520n);
      return runtime;
    },
    async readContract({ functionName, blockNumber }) {
      assert.equal(blockNumber, 520n);
      return { owner, deployedBlock: 10n }[functionName];
    },
    async getLogs({ address, fromBlock, toBlock }) {
      assert.equal(address, treasury);
      ranges.push([fromBlock, toBlock]);
      return logs.filter(
        (l) => fromBlock <= l.blockNumber && l.blockNumber <= toBlock,
      );
    },
  };
  return {
    ranges,
    client,
    scan: (values = {}) => scanTreasury({ owner, treasury, client, ...values }),
  };
}
const rejects = (result, status) =>
  assert.rejects(result, (e) => e instanceof ProofError && e.status === status);

test("first qualifying finalized event wins, with a bounded forward cursor", async () => {
  const active = event(14n, "Configured", policy);
  const automatic = decision(15n, 0n, "Executed");
  const request = decision(16n, 1n, "Pending");
  const approval = decision(510n, 1n, "Executed");
  const { ranges, scan } = fixture([
    deposit,
    event(11n, "Configured", { ...policy, budget: 0n }),
    event(12n, "Configured", { ...policy, paused: true }),
    event(13n, "Decision", { agent, id: 0n, result: "Executed", amount: 0n }),
    active,
    decision(15n, 0n, "Executed", 1),
    automatic,
    request,
    decision(19n, 2n, "Rejected"),
    decision(20n, 2n, "Pending"),
    approval,
    decision(521n, 0n, "Executed"),
  ]);
  const page = await scan({
    owner: owner.toLowerCase(),
    treasury: treasury.toLowerCase(),
  });
  assert.deepEqual(page, {
    nextBlock: 510,
    finalizedBlock: 520,
    proofs: {
      fund: deposit.transactionHash,
      configure: active.transactionHash,
      automatic: automatic.transactionHash,
      request: request.transactionHash,
    },
  });
  assert.deepEqual(ranges, [
    [10n, 109n],
    [110n, 209n],
    [210n, 309n],
    [310n, 409n],
    [410n, 509n],
  ]);
  const resumed = await scan({ fromBlock: page.nextBlock });
  assert.deepEqual(resumed, {
    nextBlock: 521,
    finalizedBlock: 520,
    proofs: { approval: approval.transactionHash },
  });
  assert.deepEqual(await scan({ fromBlock: 521 }), {
    nextBlock: 521,
    finalizedBlock: 520,
    proofs: {},
  });
  assert.equal(ranges.length, 6);
  assert.deepEqual(ranges[5], [510n, 520n]);
});

test("checks cursor, owner, deployment and runtime before reading activity", async () => {
  const { client, ranges, scan } = fixture();
  for (const fromBlock of [0, null, -1, 2.1, "20", Number.MAX_SAFE_INTEGER + 1])
    await rejects(scan({ fromBlock }), 400);
  await rejects(scan({ treasury: "0x00" }), 400);
  await rejects(scan({ owner: supplier }), 422);
  const read = client.getBlock;
  client.getBlock = async (p) =>
    p.includeTransactions
      ? { transactions: [{ ...deployment, input: "0x1234" }] }
      : read(p);
  await rejects(scan(), 422);
  client.getCode = async () => "0x1234";
  await rejects(scan(), 422);
  assert.equal(ranges.length, 0);
});

test("network changes, stale finality and inconsistent logs never advance the cursor", async () => {
  for (const log of [
    { removed: true },
    { address: supplier },
    { blockHash: hash(123n) },
    { transactionHash: "0x00" },
  ]) {
    await rejects(fixture([{ ...deposit, ...log }]).scan(), 503);
  }
  for (const [key, change] of [
    ["genesis", { hash: hash(1n) }],
    ["stale", { timestamp: 1n }],
    ["reorg", { hash: hash(2n) }],
    ["missing", { transactions: [] }],
  ]) {
    const { client, scan } = fixture([deposit]);
    const read = client.getBlock;
    client.getBlock = async (p) => {
      const block = await read(p);
      if (
        {
          genesis: p.blockNumber === 0n,
          stale: p.blockTag === "finalized",
          reorg: p.blockNumber === 520n,
          missing: p.blockNumber === 10n && !p.includeTransactions,
        }[key]
      )
        Object.assign(block, change);
      return block;
    };
    await rejects(scan(), 503);
  }
  const { client, scan } = fixture();
  client.getChainId = async () => 1;
  await rejects(scan(), 503);
});

test("RPC errors fail closed without disclosing the cause", async () => {
  const { client, scan } = fixture([deposit]);
  const get = client.getLogs;
  client.getLogs = async (p) => {
    if (p.fromBlock === 110n) throw new Error("internal RPC detail");
    return get(p);
  };
  await assert.rejects(
    scan(),
    (e) =>
      e instanceof ProofError &&
      e.status === 503 &&
      !e.message.includes("internal RPC detail"),
  );
});
