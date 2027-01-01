import { encodeFunctionData, keccak256, parseEventLogs } from "viem";
import artifact from "./artifact.json" with { type: "json" };
import { addressOf, isHash, network, rpc, units } from "./qms.mjs";
import { qms } from "./wallet.mjs";
import { ProofError } from "./communityProof.mjs";

const deposit = encodeFunctionData({
  abi: artifact.abi,
  functionName: "deposit",
});
const retry = () =>
  new ProofError(
    "QMS could not confirm this transfer. Retry with the same hash.",
    503,
  );
const pending = () =>
  new ProofError(
    "Transfer not yet finalized. Check the hash and try again after finality.",
  );

function inputs(owner, treasury, amount, hash) {
  if (typeof hash !== "string" || !isHash(hash))
    throw new ProofError("Enter a QMS transaction hash.", 400);
  if (typeof amount !== "string")
    throw new ProofError("Expected a positive amount in test QMS.", 400);
  try {
    return {
      sender: addressOf(owner),
      recipient: addressOf(treasury),
      value: units(amount),
      hash: hash.toLowerCase(),
    };
  } catch {
    throw new ProofError("Check the wallet, treasury address and amount.", 400);
  }
}

async function confirm(client, { sender, recipient, value, hash }) {
  const head = await network(client);
  const age = Math.floor(Date.now() / 1000) - Number(head.time);
  if (
    !Number.isFinite(age) ||
    age > 600 ||
    age < -60 ||
    !isHash(head.hash) ||
    typeof head.number !== "bigint"
  )
    throw new ProofError("QMS finality data is stale. Try again later.", 503);

  const receipt = await client.getTransactionReceipt({ hash });
  if (
    !receipt ||
    receipt.blockNumber == null ||
    receipt.blockNumber > head.number
  )
    throw pending();
  const { blockNumber, blockHash, transactionIndex } = receipt;
  if (
    typeof blockNumber !== "bigint" ||
    blockNumber <= 0n ||
    !Number.isSafeInteger(Number(blockNumber)) ||
    !isHash(blockHash) ||
    !Number.isSafeInteger(transactionIndex) ||
    transactionIndex < 0 ||
    receipt.transactionHash !== hash
  )
    throw retry();
  if (receipt.status !== "success")
    throw new ProofError(
      "This transaction did not succeed. Only successful deposits count.",
    );

  const [tx, block, code, pinned] = await Promise.all([
    client.getTransaction({ hash }),
    client.getBlock({ blockNumber }),
    client.getCode({ address: recipient, blockNumber }),
    client.getBlock({ blockNumber: head.number }),
  ]);
  if (
    pinned.hash !== head.hash ||
    block.hash !== blockHash ||
    block.transactions[transactionIndex] !== hash ||
    tx.hash !== hash ||
    tx.blockNumber !== blockNumber ||
    tx.blockHash !== blockHash ||
    tx.transactionIndex !== transactionIndex ||
    (tx.chainId != null && tx.chainId !== qms.id)
  )
    throw retry();

  if (
    tx.from?.toLowerCase() !== sender.toLowerCase() ||
    receipt.from?.toLowerCase() !== sender.toLowerCase()
  )
    throw new ProofError(
      "This transfer was sent from a different wallet. Use the sending wallet’s address.",
    );
  if (
    tx.to?.toLowerCase() !== recipient.toLowerCase() ||
    receipt.to?.toLowerCase() !== recipient.toLowerCase()
  )
    throw new ProofError(
      "This transfer went to a different address. Check the listed treasury.",
    );
  if (tx.value !== value)
    throw new ProofError(
      "The amount does not match the task. Compare the transfer value before fees.",
    );
  if (tx.input !== "0x" && tx.input !== deposit)
    throw new ProofError(
      "Only a direct native QMS transfer or a deposit() call counts.",
    );
  if (!code || keccak256(code) !== artifact.runtimeHash)
    throw new ProofError(
      "The recipient was not a Quantara treasury at that block.",
    );

  const events = parseEventLogs({
    abi: artifact.abi,
    eventName: "Deposited",
    strict: true,
    logs: receipt.logs,
  });
  const confirmed = events.some(
    (log) =>
      !log.removed &&
      log.transactionHash === hash &&
      log.transactionIndex === transactionIndex &&
      log.blockHash === blockHash &&
      log.blockNumber === blockNumber &&
      log.address.toLowerCase() === recipient.toLowerCase() &&
      log.args.sender === sender &&
      log.args.amount === value,
  );
  if (!confirmed)
    throw new ProofError("This receipt has no matching treasury deposit.");
  return { hash, block: Number(blockNumber) };
}

// The caller supplies the expected sending address and server-defined task parameters.
export async function verifyTransfer({
  owner,
  treasury,
  amount,
  hash,
  client = rpc,
}) {
  const expected = inputs(owner, treasury, amount, hash);
  try {
    return await confirm(client, expected);
  } catch (error) {
    if (error instanceof ProofError) throw error;
    if (
      error?.name === "TransactionReceiptNotFoundError" ||
      error?.name === "TransactionNotFoundError"
    )
      throw pending();
    throw retry();
  }
}
