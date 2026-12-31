// Optional read-only simulation. Requires Foundry's anvil executable.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createPublicClient, getAddress, keccak256, parseEther } from "viem";
import { ipc } from "viem/node";
import { network, rpc } from "../qms.mjs";
import artifact from "../artifact.json" with { type: "json" };

async function replay() {
  const path = resolve(
    import.meta.dirname,
    "..",
    process.argv[2] ?? "proofs/qms-testnet.json",
  );
  const { automatic, treasury, agent, supplier } = JSON.parse(
    await readFile(path, "utf8"),
  );
  const finalized = await network();
  const receipt = await rpc.getTransactionReceipt({ hash: automatic });
  const { blockNumber } = receipt;
  assert(blockNumber <= finalized.number);
  assert.equal(receipt.status, "success");
  assert.equal(getAddress(receipt.to), treasury);
  assert.equal(getAddress(receipt.from), agent);
  const block = await rpc.getBlock({ blockNumber });
  assert.equal(block.hash, receipt.blockHash);
  const dir = await mkdtemp(join(tmpdir(), "quantara-"));
  const socket = join(dir, "fork.ipc");
  const child = spawn(
    "anvil",
    [
      "--quiet",
      "--host",
      "127.0.0.1",
      "--port",
      "0",
      "--no-cors",
      "--accounts",
      "0",
      "--no-mining",
      "--no-storage-caching",
      "--ipc",
      socket,
      "--fork-url",
      rpc.chain.rpcUrls.default.http[0],
      "--fork-block-number",
      String(blockNumber),
    ],
    { stdio: "ignore", cwd: dir, timeout: 60000 },
  );
  let failed;
  child.once("error", (error) => {
    failed = error;
  });
  const closed = new Promise((resolve) => child.once("close", resolve));
  try {
    for (let i = 0; i < 200; i++) {
      if (failed || child.exitCode !== null)
        throw new Error(
          "Cannot start Anvil. Check Foundry installation and RPC access.",
        );
      if (
        await stat(socket).then(
          (s) => s.isSocket(),
          () => false,
        )
      )
        break;
      await delay(100);
    }
    const client = createPublicClient({
      transport: ipc(socket, {
        reconnect: false,
        retryCount: 0,
        timeout: 15000,
      }),
    });
    assert.equal(await client.getChainId(), 19480);
    const head = await client.getBlock();
    assert.equal(head.number, blockNumber);
    assert.equal(head.hash, block.hash);
    assert.equal(head.timestamp, block.timestamp);
    assert.equal(
      keccak256(await client.getCode({ address: treasury })),
      artifact.runtimeHash,
    );
    await assert.rejects(
      client.simulateContract({
        address: treasury,
        abi: artifact.abi,
        account: agent,
        functionName: "pay",
        args: [supplier, parseEther("3"), 1n],
      }),
      (error) => error.cause?.reason === "Daily limit exceeded",
    );
    console.log(
      "Local fork at finalized QMS block",
      String(blockNumber),
      "reverted 3 QMS with “Daily limit exceeded” (eth_call only).",
    );
  } finally {
    child.kill();
    await closed;
    await rm(dir, { force: true, recursive: true });
  }
}
replay().catch((error) => {
  console.error("Replay failed —", error.shortMessage ?? error.message);
  process.exitCode = 1;
});
