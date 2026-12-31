// A one-shot procurement worker. The owner reviews requests independently.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getAddress, parseEther } from "viem";
import { Quantara } from "../sdk/index.ts";

const report = (label, data) =>
  console.log(
    label,
    JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  );

async function run() {
  const [treasury, supplier, agent, mode, hash] = process.argv.slice(2);
  if (
    !agent ||
    ![undefined, "--execute", "--receipt", "--resume"].includes(mode) ||
    (mode === "--receipt" || mode === "--resume"
      ? !/^0x[0-9a-f]{64}$/i.test(hash ?? "")
      : hash !== undefined) ||
    process.argv.length > 7
  ) {
    throw new Error(
      "Use TREASURY SUPPLIER AGENT [--execute | --resume PAYMENT_HASH | --receipt TX_HASH]",
    );
  }
  const recipient = getAddress(supplier);
  const resume = mode === "--resume";
  const execute = mode === "--execute" || resume;
  let signer = { address: getAddress(agent) };
  if (execute) {
    const modulePath = process.env.QUANTARA_SIGNER_MODULE;
    if (!modulePath)
      throw new Error(
        "Set QUANTARA_SIGNER_MODULE to a trusted agent signer module",
      );
    signer = (await import(pathToFileURL(resolve(modulePath)).href)).default;
    assert.equal(
      getAddress(signer.address),
      getAddress(agent),
      "Wrong agent signer",
    );
    assert.equal(typeof signer.signTransaction, "function");
  }
  const journal = join(
    homedir(),
    ".quantara",
    "19480",
    getAddress(treasury),
    getAddress(agent),
  );
  let step;
  const sdk = new Quantara({
    treasury,
    signer,
    onPrepared(txHash) {
      // One file per step. An interrupted run cannot silently resubmit a payment.
      mkdirSync(journal, { recursive: true, mode: 0o700 });
      writeFileSync(join(journal, step + ".txt"), txHash + "\n", {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
      report("Prepared", { step, hash: txHash });
    },
  });
  if (mode === "--receipt")
    return report("Original decision", await sdk.receipt(hash));

  const p = await sdk.policy();
  report("Finalized policy", p);
  assert.equal(
    p.recipient,
    recipient,
    "Supplier differs from approved recipient",
  );
  assert.equal(p.paused, false);
  assert.equal(p.version, 1n, "This example uses a fresh policy");
  assert.equal(p.budget, parseEther("5"));
  assert.equal(p.daily, parseEther("3"));
  assert.equal(p.automatic, parseEther("1"));
  const order = (amount) => ({ recipient, amount, version: p.version });
  let paid;
  if (resume) {
    assert.equal(
      readFileSync(join(journal, "automatic.txt"), "utf8").trim(),
      hash,
      "Payment does not match this agent's journal",
    );
    assert.equal(
      existsSync(join(journal, "request.txt")),
      false,
      "Request already prepared. Check its receipt.",
    );
    assert.equal(p.spent, parseEther("1"));
    assert.equal(p.used, p.spent, "Run must finish on the same UTC day");
    paid = await sdk.receipt(hash);
  } else {
    assert.equal(p.spent, 0n, "Use --receipt to review an existing run");
    for (const amount of ["1", "2"])
      report("Preview", await sdk.preview(order(amount)));
    if (!execute) return console.log("Preview only. No signatures requested.");
    step = "automatic";
    paid = await sdk.pay(order("1"));
  }
  report("Finalized payment", paid);
  assert.equal(paid.outcome, "executed");
  assert.equal(paid.amount, parseEther("1"));
  await assert.rejects(
    sdk.preview(order("3")),
    (error) => error.message === "Daily limit exceeded",
    "Expected the finalized policy to block 3 QMS after the first payment",
  );
  console.log(
    "3 QMS exceeded the daily cap. Finalized policy check. No transaction sent.",
  );

  step = "request";
  const request = await sdk.pay(order("2"));
  report("Finalized request", request);
  assert.equal(request.outcome, "pending");
  assert.equal(request.amount, parseEther("2"));
  console.log(
    "Stopped for separate owner review of request",
    String(request.requestId),
  );
}

run().catch((error) => {
  console.error(
    (error.shortMessage ?? error.message).split("\n")[0].slice(0, 200),
  );
  process.exitCode = 1;
});
