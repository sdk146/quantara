import { addressOf, isHash, units } from "./qms.mjs";
import { ProofError } from "./communityProof.mjs";

// Only the server sets the campaign terms. Submitted links are parsed locally,
// never fetched or used to choose an RPC host.
function link(raw, hosts) {
  if (typeof raw !== "string" || raw.length > 750) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      hosts.includes(url.hostname)
      ? url.pathname
      : null;
  } catch {
    return null;
  }
}
const xHosts = [
  "x.com",
  "www.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
];
function status(raw) {
  const path = link(raw, xHosts);
  return path?.match(
    /^\/(?:[a-z0-9_]{1,15}|i)\/status\/([1-9][0-9]{14,19})\/?$/i,
  )?.[1];
}
export function campaignSettings({ post, treasury, amount }) {
  if (!post && !treasury && !amount) return null;
  const id = status(post);
  if (
    !id ||
    !/^\/usequantara\/status\//i.test(link(post, xHosts)) ||
    typeof amount !== "string" ||
    units(amount) <= 0n
  )
    throw Error("Check the Quantara announcement URL and test QMS amount.");
  return {
    post: "https://x.com/usequantara/status/" + id,
    treasury: addressOf(treasury),
    amount,
  };
}
export function replyId(raw, post) {
  const id = status(raw);
  return id && id !== status(post) ? id : null;
}
export function transactionHash(input) {
  const raw = typeof input === "string" ? input.trim() : "";
  return isHash(raw)
    ? raw
    : link(raw, ["testnet.qmsscan.io"])?.match(
        /^\/tx\/(0x[a-fA-F0-9]{64})\/?$/,
      )?.[1];
}
export function readEntry(body, campaign) {
  if (body.follow !== true || body.like !== true || body.repost !== true)
    throw new ProofError("Confirm you completed the X tasks.", 400);
  const reply = replyId(body.reply, campaign.post);
  if (!reply)
    throw new ProofError(
      "Paste the link to your own X reply with your wallet address.",
      400,
    );
  const hash = transactionHash(body.transaction);
  if (!hash)
    throw new ProofError(
      "Paste a QMSScan testnet transaction link or its full hash.",
      400,
    );
  return { hash: hash.toLowerCase(), reply };
}
