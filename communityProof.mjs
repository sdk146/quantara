import { getAddress, getContractAddress, keccak256 } from "viem";
import artifact from "./artifact.json" with { type: "json" };
import { addressOf, isHash, network, recent, rpc } from "./qms.mjs";

export class ProofError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = "ProofError";
    this.status = status;
  }
}

function address(value) {
  try {
    return addressOf(value);
  } catch {
    throw new ProofError("Check the owner and treasury addresses.", 400);
  }
}

function milestone({ eventName, args }) {
  if (eventName === "Deposited" && args.amount > 0n) return "fund";
  if (eventName === "Configured" && !args.paused && args.budget > 0n)
    return "configure";
  if (eventName !== "Decision" || args.amount <= 0n) return;
  if (args.result === "Executed")
    return args.id === 0n ? "automatic" : "approval";
  if (args.result === "Pending" && args.id > 0n) return "request";
}

async function checkDeployment(client, owner, treasury, blockNumber) {
  // Runtime alone does not attest to the constructor that initialized storage.
  const block = await client.getBlock({
    blockNumber,
    includeTransactions: true,
  });
  const found = block.transactions.some(
    (tx) =>
      tx.to === null &&
      getAddress(tx.from) === owner &&
      tx.input === artifact.bytecode &&
      getContractAddress({ from: owner, nonce: BigInt(tx.nonce) }) === treasury,
  );
  if (!found)
    throw new ProofError(
      "Use a treasury deployed directly by this owner with the Quantara app.",
    );
}

async function scan(client, owner, treasury, fromBlock) {
  const snapshot = await network(client);
  const age = Math.floor(Date.now() / 1000) - Number(snapshot.time);
  const finalizedBlock = Number(snapshot.number);
  if (
    !Number.isFinite(age) ||
    age > 600 ||
    age < -60 ||
    !Number.isSafeInteger(finalizedBlock + 1) ||
    !isHash(snapshot.hash) ||
    fromBlock > finalizedBlock + 1
  )
    throw new ProofError(
      "Finalized QMS data is unavailable or stale. Try again later.",
      503,
    );

  const contract = { address: treasury, blockNumber: snapshot.number };
  const code = await client.getCode(contract);
  if (!code || keccak256(code) !== artifact.runtimeHash)
    throw new ProofError(
      "No matching Quantara treasury at this address. Check the address and wait for finality.",
    );
  const read = (functionName) =>
    client.readContract({ ...contract, abi: artifact.abi, functionName });
  const [recordedOwner, deployedBlock] = await Promise.all([
    read("owner"),
    read("deployedBlock"),
  ]);
  if (getAddress(recordedOwner) !== owner)
    throw new ProofError(
      "This treasury belongs to another wallet. Connect its owner to verify activity.",
    );
  if (deployedBlock <= 0n || deployedBlock > snapshot.number)
    throw new ProofError("Invalid treasury deployment block.");
  await checkDeployment(client, owner, treasury, deployedBlock);

  const start = Math.max(Number(deployedBlock), fromBlock ?? 0);
  if (start > finalizedBlock)
    return { nextBlock: start, finalizedBlock, proofs: {} };
  const end = Math.min(start + 499, finalizedBlock);
  // Reuse the activity view's five bounded, inclusive 100-block reads.
  const { logs } = await recent(
    client,
    { address: treasury, deployedBlock: BigInt(start) },
    BigInt(end),
  );
  const selected = new Map();
  for (const log of logs) {
    if (
      log.removed ||
      getAddress(log.address) !== treasury ||
      log.blockNumber < start ||
      log.blockNumber > end ||
      !isHash(log.transactionHash) ||
      !isHash(log.blockHash) ||
      !Number.isSafeInteger(log.logIndex) ||
      log.logIndex < 0
    )
      throw new ProofError(
        "QMS returned inconsistent logs. Retry verification.",
        503,
      );
    const key = milestone(log);
    if (!key) continue;
    const first = selected.get(key);
    if (
      !first ||
      log.blockNumber < first.blockNumber ||
      (log.blockNumber === first.blockNumber && log.logIndex < first.logIndex)
    )
      selected.set(key, log);
  }
  // Reject the entire page if any selected log or the pinned head changed.
  const blocks = new Map([
    [snapshot.number, client.getBlock({ blockNumber: snapshot.number })],
  ]);
  for (const { blockNumber } of selected.values()) {
    if (!blocks.has(blockNumber))
      blocks.set(blockNumber, client.getBlock({ blockNumber }));
  }
  await Promise.all(blocks.values());
  if ((await blocks.get(snapshot.number)).hash !== snapshot.hash)
    throw new ProofError("QMS finality changed. Retry verification.", 503);
  const proofs = {};
  for (const [key, log] of selected) {
    const block = await blocks.get(log.blockNumber);
    if (
      block.hash !== log.blockHash ||
      block.transactions[log.transactionIndex] !== log.transactionHash
    )
      throw new ProofError(
        "QMS could not confirm the transaction. Retry verification.",
        503,
      );
    proofs[key] = log.transactionHash;
  }
  return { nextBlock: end + 1, finalizedBlock, proofs };
}

// The caller must supply the authenticated wallet and its server-stored cursor.
export async function scanTreasury({
  owner,
  treasury,
  fromBlock,
  client = rpc,
}) {
  if (
    fromBlock !== undefined &&
    (!Number.isSafeInteger(fromBlock) || fromBlock <= 0)
  )
    throw new ProofError("Invalid verification cursor.", 400);
  try {
    return await scan(client, address(owner), address(treasury), fromBlock);
  } catch (error) {
    if (error instanceof ProofError) throw error;
    throw new ProofError("Could not verify QMS data. Please retry.", 503);
  }
}
