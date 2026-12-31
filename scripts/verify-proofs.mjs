import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  decodeEventLog,
  decodeFunctionData,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseEther,
} from "viem";
import artifact from "../artifact.json" with { type: "json" };
import { addressOf, isHash, network, rpc } from "../qms.mjs";

const { abi, bytecode } = artifact;
const runtimeHash =
  "0x75a481cf1ae639f3a947d108cb29485c2b0b806c088daebf2444a40ca3c1a52a";
const unit = parseEther("1");
const budget = 5n * unit;
const daily = 3n * unit;
const invoice = 2n * unit;
const steps = ["deployment", "configure", "automatic", "request", "approval"];
let stage = "proof file";

async function finalizedTransaction(hash, finalized, previous = 0n) {
  const [tx, receipt] = await Promise.all([
    rpc.getTransaction({ hash }),
    rpc.getTransactionReceipt({ hash }),
  ]);
  const { blockNumber } = receipt;
  assert(
    blockNumber > previous && blockNumber <= finalized.number,
    "Expected steps in strictly increasing finalized blocks",
  );
  const block = await rpc.getBlock({ blockNumber });
  assert.equal(
    block.transactions[receipt.transactionIndex],
    hash,
    "Transaction absent from canonical block",
  );
  assert.equal(receipt.transactionHash, hash);
  assert.equal(tx.hash, hash);
  assert.equal(receipt.blockHash, block.hash);
  assert.equal(tx.blockHash, block.hash);
  assert.equal(tx.blockNumber, blockNumber);
  assert.equal(tx.transactionIndex, receipt.transactionIndex);
  assert.equal(receipt.status, "success");
  return { tx, receipt, block };
}

async function verify(proof) {
  const { treasury, owner, agent, supplier } = proof;
  assert.equal(proof.chainId, 19480, "Expected QMS testnet 19480");
  assert.equal(proof.requestId, "1", "Expected the first request");
  const addresses = [treasury, owner, agent, supplier];
  for (const address of addresses) {
    assert.equal(addressOf(address), address, "Use checksummed addresses");
  }
  assert.equal(new Set(addresses).size, 4, "Expected four distinct addresses");
  const hashes = "agentFunding" in proof ? [...steps, "agentFunding"] : steps;
  for (const step of hashes) {
    assert(
      typeof proof[step] === "string" && isHash(proof[step]),
      "Invalid hash for " + step,
    );
  }

  stage = "network";
  const finalized = await network();
  assert.equal(
    artifact.runtimeHash,
    runtimeHash,
    "Unexpected compiled runtime",
  );
  let fundingBlock;
  if (proof.agentFunding) {
    stage = "agent funding";
    const hash = proof.agentFunding.toLowerCase();
    const { tx } = await finalizedTransaction(hash, finalized);
    assert.equal(
      getAddress(tx.to),
      agent,
      "Funding recipient differs from agent",
    );
    assert(
      tx.value > 0n && getAddress(tx.from) !== agent,
      "Expected positive funding from another address",
    );
    fundingBlock = tx.blockNumber;
    console.log("Agent funding verified at block", String(fundingBlock), hash);
  }
  const vault = { address: treasury, abi };
  const policy = {
    agent,
    recipient: supplier,
    budget,
    automatic: unit,
    daily,
    paused: false,
    version: 1n,
  };
  // Each row specifies the signer, call, arguments, event, event fields and cumulative payout.
  const actions = {
    deployment: [
      owner,
      null,
      [],
      "Deposited",
      { sender: owner, amount: budget },
      0n,
    ],
    configure: [
      owner,
      "configure",
      [agent, supplier, budget, unit, daily, false],
      "Configured",
      policy,
      0n,
    ],
    automatic: [
      agent,
      "pay",
      [supplier, unit, 1n],
      "Decision",
      { agent, amount: unit, id: 0n, result: "Executed" },
      unit,
    ],
    request: [
      agent,
      "pay",
      [supplier, invoice, 1n],
      "Decision",
      { agent, amount: invoice, id: 1n, result: "Pending" },
      unit,
    ],
    approval: [
      owner,
      "decide",
      [1n, true],
      "Decision",
      { agent, amount: invoice, id: 1n, result: "Executed" },
      daily,
    ],
  };

  let previous = 0n;
  let deploymentBlock, name, day;
  for (const step of steps) {
    stage = step;
    const hash = proof[step].toLowerCase();
    const [signer, functionName, args, eventName, eventArgs, paid] =
      actions[step];
    const { tx, receipt, block } = await finalizedTransaction(
      hash,
      finalized,
      previous,
    );
    const { blockNumber } = receipt;
    previous = blockNumber;
    if (step === "automatic" && fundingBlock !== undefined) {
      assert(
        fundingBlock < blockNumber,
        "Expected agent funding before automatic payment",
      );
    }
    assert.equal(getAddress(tx.from), signer);
    assert.equal(getAddress(receipt.from), signer);
    const deploying = step === "deployment";
    assert.equal(tx.value, deploying ? budget : 0n);
    if (deploying) {
      deploymentBlock = blockNumber;
      assert.equal(tx.to, null);
      assert.equal(getAddress(receipt.contractAddress), treasury);
      assert.equal(tx.input, bytecode, "Deployment bytecode mismatch");
      const code = await rpc.getCode({ address: treasury, blockNumber });
      assert(
        code && keccak256(code) === runtimeHash,
        "Incorrect deployed runtime",
      );
    } else {
      assert.equal(getAddress(tx.to), treasury);
      if (step === "configure") {
        name = decodeFunctionData({ abi, data: tx.input }).args[6];
        args.push(name, 0n);
      }
      assert.equal(
        tx.input,
        encodeFunctionData({ abi, functionName, args }),
        "Incorrect call data",
      );
    }
    assert.equal(receipt.logs.length, 1, "Expected a single treasury event");
    const [log] = receipt.logs;
    assert.equal(getAddress(log.address), treasury);
    assert.equal(log.transactionHash, hash);
    const decoded = decodeEventLog({ abi, data: log.data, topics: log.topics });
    assert.equal(decoded.eventName, eventName);
    assert.deepEqual(decoded.args, eventArgs);

    const read = (functionName, args = []) =>
      rpc.readContract({ ...vault, functionName, args, blockNumber });
    const balance = (address) => rpc.getBalance({ address, blockNumber });
    const hasRequest = step === "request" || step === "approval";
    const [
      funds,
      received,
      reserved,
      agents,
      requests,
      agentState,
      requestState,
    ] = await Promise.all([
      balance(treasury),
      balance(supplier),
      read("reserved"),
      read("agentCount"),
      read("count"),
      deploying ? null : read("agentAt", [0n]),
      hasRequest ? read("requestAt", [1n]) : null,
    ]);
    assert.equal(funds, budget - paid, "Treasury balance mismatch");
    assert.equal(received, paid, "Supplier balance mismatch");
    if (step === "automatic" || hasRequest) {
      const before = await rpc.getBalance({
        address: supplier,
        blockNumber: blockNumber - 1n,
      });
      const transfer = step === "request" ? 0n : eventArgs.amount;
      assert.equal(
        received - before,
        transfer,
        "Incorrect supplier payment in this block",
      );
    }
    assert.equal(reserved, deploying ? 0n : funds, "Reserved amount mismatch");
    assert.equal(agents, deploying ? 0n : 1n, "Unexpected agent count");
    assert.equal(requests, hasRequest ? 1n : 0n, "Unexpected request count");
    if (deploying) {
      assert.equal(await read("owner"), owner);
      assert.equal(await read("deployedBlock"), deploymentBlock);
    } else {
      if (step === "automatic") day = block.timestamp / 86400n;
      if (step === "approval")
        assert.equal(block.timestamp / 86400n, day, "Payments span UTC days");
      assert.deepEqual(agentState, [
        agent,
        name,
        {
          recipient: supplier,
          budget,
          spent: paid,
          automatic: unit,
          daily,
          day: day ?? 0n,
          used: paid,
          paused: false,
          version: 1n,
        },
      ]);
    }
    if (hasRequest) {
      assert.deepEqual(requestState, [
        { agent, amount: invoice, version: 1n, open: step === "request" },
        supplier,
        name,
        false,
      ]);
    }
    console.log(step, "verified at block", String(blockNumber), hash);
    if (step === "automatic") {
      stage = "daily cap arithmetic";
      const policyAtPayment = agentState[2];
      const remaining = policyAtPayment.daily - policyAtPayment.used;
      assert.equal(remaining, invoice);
      assert(daily <= policyAtPayment.budget - policyAtPayment.spent);
      assert(
        daily > remaining,
        "Expected 3 QMS to exceed remaining daily capacity",
      );
      console.log(
        "Finalized state leaves 2 QMS of daily capacity. A 3 QMS payment exceeds it (arithmetic only).",
      );
    }
  }

  // A matching end balance alone would miss offsetting deposits and withdrawals.
  stage = "treasury history";
  const history = [];
  for (
    let fromBlock = deploymentBlock;
    fromBlock <= previous;
    fromBlock += 100n
  ) {
    const toBlock = fromBlock + 99n > previous ? previous : fromBlock + 99n;
    const logs = await rpc.getLogs({ address: treasury, fromBlock, toBlock });
    history.push(...logs.map((log) => log.transactionHash));
  }
  assert.deepEqual(
    history,
    steps.map((step) => proof[step].toLowerCase()),
    "Unexpected treasury history",
  );
  console.log(
    "Verified five treasury transactions. Finalized QMS head",
    String(finalized.number),
  );
}

try {
  const path = resolve(
    import.meta.dirname,
    "..",
    process.argv[2] ?? "proofs/qms-testnet.json",
  );
  await verify(JSON.parse(await readFile(path, "utf8")));
} catch (error) {
  const reason =
    error.code === "ENOENT"
      ? "Proof file missing"
      : error instanceof SyntaxError
        ? "Invalid JSON"
        : (error.shortMessage ?? error.message);
  console.error("Verification failed during", stage, "—", reason.slice(0, 300));
  process.exitCode = 1;
}
