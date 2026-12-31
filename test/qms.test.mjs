import { test } from "node:test";
import assert from "node:assert/strict";
import {
  encodeAbiParameters,
  encodeEventTopics,
  keccak256,
  maxUint256,
  formatEther,
  zeroAddress,
} from "viem";
import artifact from "../artifact.json" with { type: "json" };
import {
  network,
  receiptState,
  recent,
  addressOf,
  units,
  Issue,
  preflight,
} from "../qms.mjs";

const genesisHash =
  "0xd6cc3645464c52b28689279443579352b41211474f0ed14b1fb9115b341cc8dc";
const blockHash = "0x" + "ab".repeat(32);
const hash = "0x" + "12".repeat(32);
const signer = "0x52908400098527886E0F7030069857D2E4169EE7";
const vault = "0x" + "11".repeat(20);
const sent = {
  account: signer,
  target: vault,
  payload: keccak256("0x1234"),
  value: "22",
};
const snapshot = { head: 12n, number: 10n, hash: blockHash, time: 1700000000n };
function mockNetwork({ id = 19480, genesis = genesisHash, head = 12n } = {}) {
  return {
    getChainId: async () => id,
    getBlock: async ({ blockTag, blockNumber }) => {
      if (blockNumber === 0n) return { hash: genesis };
      if (blockTag === "latest") return { number: head };
      assert.equal(blockTag, "finalized");
      return { number: 10n, hash: blockHash, timestamp: 1700000000n };
    },
  };
}
function mockReceipt(fields = {}, tx = {}) {
  return {
    getTransactionReceipt: async (request) => {
      assert.deepEqual(request, { hash });
      return {
        from: signer.toLowerCase(),
        to: vault,
        status: "success",
        blockNumber: 10n,
        blockHash,
        contractAddress: null,
        logs: [],
        ...fields,
      };
    },
    getBlock: async (request) => {
      assert.deepEqual(request, { blockNumber: 10n });
      return { hash: blockHash };
    },
    getTransaction: async (request) => {
      assert.deepEqual(request, { hash });
      return { input: "0x1234", value: 22n, ...tx };
    },
  };
}

test("QMS snapshot uses the finalized head and rejects wrong networks, resets and inconsistent heads", async () => {
  assert.deepEqual(await network(mockNetwork()), snapshot);
  await assert.rejects(network(mockNetwork({ id: 1 })), Issue);
  await assert.rejects(network(mockNetwork({ genesis: blockHash })), Issue);
  await assert.rejects(network(mockNetwork({ head: 9n })), Issue);
});

test("preflight stops before estimating fees if signer, network, or finality has changed", async () => {
  const provider = (account = signer, chainId = "0x4c18") => ({
    request: async ({ method }) =>
      method === "eth_accounts" ? [account] : chainId,
  });
  for (const wallet of [provider(vault), provider(signer, "0x1"), provider()]) {
    await assert.rejects(
      preflight(mockNetwork(), wallet, { account: signer }),
      Issue,
    );
  }
});

test("missing receipts stay submitted, provider errors propagate and malformed hashes fail locally", async () => {
  const missing = {
    getTransactionReceipt: async () => {
      throw Object.assign(Error(), { name: "TransactionReceiptNotFoundError" });
    },
  };
  assert.deepEqual(await receiptState(missing, hash, snapshot, sent), {
    stage: "Submitted",
  });
  const broken = {
    getTransactionReceipt: async () => {
      throw Error("RPC outage");
    },
  };
  await assert.rejects(
    receiptState(broken, hash, snapshot, sent),
    /RPC outage/,
  );
  for (const bad of ["0x11", hash + "a", "0x" + "zz".repeat(32), null]) {
    await assert.rejects(receiptState(broken, bad, snapshot, sent), Issue);
  }
});

test("a reorg or inclusion above finality cannot complete an operation", async () => {
  assert.deepEqual(
    await receiptState(mockReceipt({ blockHash: hash }), hash, snapshot, sent),
    { stage: "Rechecking chain" },
  );
  for (const status of ["success", "reverted"]) {
    assert.deepEqual(
      await receiptState(
        mockReceipt({ status }),
        hash,
        { ...snapshot, number: 9n },
        sent,
      ),
      { stage: "Included", block: 10n },
    );
  }
});

test("finalized receipts distinguish successful and reverted transactions", async () => {
  const ok = await receiptState(mockReceipt(), hash, snapshot, sent);
  assert.equal(ok.stage, "Finalized");
  assert.equal(ok.done, true);
  assert.deepEqual(
    await receiptState(
      mockReceipt({ status: "reverted" }),
      hash,
      snapshot,
      sent,
    ),
    { stage: "Reverted", block: 10n, done: true },
  );
});

test("mismatched signer, target, payload, or value cannot confirm the reviewed call", async () => {
  for (const client of [
    mockReceipt({ from: vault }),
    mockReceipt({ to: signer }),
    mockReceipt({ to: null }),
    mockReceipt({}, { input: "0x1235" }),
    mockReceipt({}, { value: 23n }),
  ]) {
    await assert.rejects(receiptState(client, hash, snapshot, sent), Issue);
  }
});

test("deployment must have the expected runtime at the finalized height", async () => {
  for (const code of [undefined, "0x", "0x1234"]) {
    const client = mockReceipt({ to: null, contractAddress: vault });
    client.getCode = async (request) => {
      assert.deepEqual(request, { address: vault, blockNumber: 10n });
      return code;
    };
    await assert.rejects(
      receiptState(client, hash, snapshot, { ...sent, target: null }),
      Issue,
    );
  }
});

test("addresses normalize to checksum form and reject zero, malformed or invalid checksums", () => {
  assert.equal(addressOf(" " + signer.toLowerCase() + " "), signer);
  for (const bad of [
    zeroAddress,
    "",
    "0x1234",
    null,
    signer.replace("E", "e"),
    "0x" + "z".repeat(40),
  ])
    assert.throws(() => addressOf(bad), Issue);
});

test("native amounts are exact to one wei with explicit zero and uint256 bounds", () => {
  assert.equal(units("0.000000000000000001"), 1n);
  assert.equal(units(" 1.000000000000000001 "), 1000000000000000001n);
  assert.equal(units("0", true), 0n);
  assert.equal(units(formatEther(maxUint256)), maxUint256);
  for (const bad of [
    formatEther(maxUint256 + 1n),
    "0",
    "0.0",
    "-1",
    "+1",
    "1e3",
    "1,001",
    ".5",
    "1.",
    "1.0000000000000000001",
    "",
    "NaN",
    undefined,
    null,
  ])
    assert.throws(() => units(bad), Issue);
});

test("activity covers the whole page in inclusive QMS ranges without duplicating the boundary", async () => {
  const calls = [];
  const treasury = { address: vault, deployedBlock: 100n, blockNumber: 700n };
  const client = {
    async getLogs({ address, fromBlock, toBlock }) {
      assert.equal(address, vault);
      assert(toBlock - fromBlock < 100n);
      calls.push([fromBlock, toBlock]);
      return [100n, 199n, 200n, 201n, 300n, 301n, 700n]
        .filter((block) => block >= fromBlock && block <= toBlock)
        .map((blockNumber) => ({
          address,
          blockNumber,
          topics: encodeEventTopics({
            abi: artifact.abi,
            eventName: "Deposited",
            args: { sender: signer },
          }),
          data: encodeAbiParameters([{ type: "uint256" }], [blockNumber]),
        }));
    },
  };
  const latest = await recent(client, treasury);
  assert.equal(latest.fromBlock, 201n);
  assert.equal(latest.toBlock, 700n);
  assert.deepEqual(
    latest.logs.map((log) => log.args.amount),
    [700n, 301n, 300n, 201n],
  );
  const older = await recent(client, treasury, latest.fromBlock - 1n);
  assert.equal(older.fromBlock, 100n);
  assert.deepEqual(
    older.logs.map((log) => log.blockNumber),
    [200n, 199n, 100n],
  );
  assert.deepEqual(calls, [
    [201n, 300n],
    [301n, 400n],
    [401n, 500n],
    [501n, 600n],
    [601n, 700n],
    [100n, 199n],
    [200n, 200n],
  ]);
});

test("activity fails the whole page if one range cannot be read", async () => {
  const client = {
    async getLogs({ fromBlock }) {
      if (fromBlock === 101n) throw Error("RPC unavailable");
      return [];
    },
  };
  await assert.rejects(
    recent(client, { address: vault, deployedBlock: 1n, blockNumber: 201n }),
    /RPC unavailable/,
  );
});
