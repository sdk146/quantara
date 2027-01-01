import assert from "node:assert/strict";
import test from "node:test";
import solc from "solc";
import { encodeEventTopics, parseEther, toHex } from "viem";
import artifact from "./artifact.json" with { type: "json" };
import input from "./public/standard-input.json" with { type: "json" };
import { ProofError } from "./communityProof.mjs";
import { verifyTransfer } from "./communityTransfer.mjs";
import { genesis } from "./qms.mjs";

const compiled = JSON.parse(solc.compile(JSON.stringify(input)));
const runtime =
  "0x" +
  compiled.contracts["contracts/AgentTreasury.sol"].AgentTreasury.evm
    .deployedBytecode.object;
const owner = toHex(1, { size: 20 });
const treasury = toHex(2, { size: 20 });
const other = toHex(3, { size: 20 });
const hash = toHex(0xab, { size: 32 });
const blockHash = toHex(40, { size: 32 });
const amount = "0.1";
const value = parseEther(amount);

function fixture() {
  const fields = {
    from: owner,
    to: treasury,
    blockNumber: 40n,
    blockHash,
    transactionIndex: 0,
  };
  const tx = { ...fields, hash, input: "0x", value, chainId: 19480 };
  const log = {
    ...fields,
    address: treasury,
    transactionHash: hash,
    logIndex: 0,
    removed: false,
    topics: encodeEventTopics({
      abi: artifact.abi,
      eventName: "Deposited",
      args: { sender: owner },
    }),
    data: toHex(value, { size: 32 }),
  };
  const receipt = {
    ...fields,
    status: "success",
    transactionHash: hash,
    logs: [log],
  };
  const block = { number: 40n, hash: blockHash, transactions: [hash] };
  const head = {
    number: 41n,
    hash: toHex(41, { size: 32 }),
    timestamp: BigInt(Math.floor(Date.now() / 1000)),
  };
  const client = {
    async getChainId() {
      return 19480;
    },
    async getBlock({ blockNumber }) {
      if (blockNumber === 0n) return { hash: genesis };
      if (blockNumber === 40n) return block;
      return head;
    },
    async getTransactionReceipt() {
      return receipt;
    },
    async getTransaction() {
      return tx;
    },
    async getCode({ address, blockNumber }) {
      assert.equal(address, treasury);
      assert.equal(blockNumber, 40n);
      return runtime;
    },
  };
  return {
    client,
    head,
    tx,
    receipt,
    block,
    log,
    verify: (changes = {}) =>
      verifyTransfer({ owner, treasury, amount, hash, client, ...changes }),
  };
}

function rejects(promise, status = 422) {
  return assert.rejects(
    promise,
    (error) => error instanceof ProofError && error.status === status,
  );
}

test("only native sends and exact deposit() calls with a final receipt count", async () => {
  const { verify, tx } = fixture();
  assert.deepEqual(await verify({ hash: hash.toUpperCase() }), {
    hash,
    block: 40,
  });
  tx.input = "0xd0e30db0";
  assert.deepEqual(await verify({ amount: "0.100" }), { hash, block: 40 });
  tx.input += "00";
  await rejects(verify());
  tx.input = "0x12345678";
  await rejects(verify());
});

test("rejects invalid inputs, different senders, wrong recipients and amounts", async () => {
  for (const amount of [0.1, "0", "-1", "1e-1", "0.0000000000000000001"]) {
    await rejects(fixture().verify({ amount }), 400);
  }
  await rejects(fixture().verify({ hash: "invalid" }), 400);
  await rejects(fixture().verify({ owner: "0x" }), 400);
  await rejects(fixture().verify({ amount: "0.100000000000000001" }));
  for (const key of ["tx", "receipt"]) {
    for (const change of [{ from: other }, { to: other }, { to: null }]) {
      const f = fixture();
      Object.assign(f[key], change);
      await rejects(f.verify());
    }
  }
});

test("rejects absent, removed or mismatched deposit logs and wrong runtime", async () => {
  for (const change of [
    { address: other },
    { removed: true },
    { transactionHash: blockHash },
    { blockNumber: 39n },
    { transactionIndex: 1 },
    { data: toHex(value - 1n, { size: 32 }) },
    {
      topics: encodeEventTopics({
        abi: artifact.abi,
        eventName: "Deposited",
        args: { sender: other },
      }),
    },
  ]) {
    const f = fixture();
    Object.assign(f.log, change);
    await rejects(f.verify());
  }
  const f = fixture();
  f.receipt.logs = [];
  await rejects(f.verify());
  const missing = fixture();
  missing.client.getCode = async () => "0x00";
  await rejects(missing.verify());
});

test("refuses stale, missing, unfinalized, failed and noncanonical transfers", async () => {
  for (const [key, change, status] of [
    ["receipt", { status: "reverted" }, 422],
    ["receipt", { blockNumber: 42n }, 422],
    ["head", { timestamp: 1n }, 503],
    ["tx", { chainId: 1 }, 503],
    ["tx", { hash: blockHash }, 503],
    ["block", { hash: hash }, 503],
    ["block", { transactions: [] }, 503],
    ["client", { getChainId: async () => 1 }, 503],
    ["client", { getTransactionReceipt: async () => null }, 422],
  ]) {
    const f = fixture();
    Object.assign(f[key], change);
    await rejects(f.verify(), status);
  }
  const f = fixture();
  f.client.getTransactionReceipt = async () => {
    throw new Error("private network detail");
  };
  await assert.rejects(
    f.verify(),
    (error) =>
      error instanceof ProofError &&
      error.status === 503 &&
      !error.message.includes("private network detail"),
  );
});
