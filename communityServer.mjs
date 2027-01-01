import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { recoverMessageAddress } from "viem";
import { createSiweMessage } from "viem/siwe";
import { qms } from "./wallet.mjs";
import { addressOf, isHash } from "./qms.mjs";
import { scanTreasury, ProofError } from "./communityProof.mjs";

const milestones = ["fund", "configure", "automatic", "request", "approval"];
const pageSize = 25;
const sessionSeconds = 86400;
const randomId = () => randomBytes(32).toString("hex");

class InputError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function address(value) {
  try {
    return addressOf(value);
  } catch {
    throw new InputError(400, "Enter a valid wallet or treasury address.");
  }
}
async function readBody(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    throw new InputError(415, "Send JSON.");
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 2048) throw new InputError(413, "Request too large.");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {}
  throw new InputError(400, "Invalid request.");
}

export function createCommunityServer({
  dbPath = ":memory:",
  origin,
  scan = scanTreasury,
  fallback,
}) {
  const site = new URL(origin);
  if (
    site.origin !== origin ||
    (site.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(site.hostname))
  )
    throw Error("Expected an HTTPS origin or local development URL.");
  const secure = site.protocol === "https:";
  const cookie = secure ? "__Host-quantara" : "quantara";
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS members(
      id INTEGER PRIMARY KEY AUTOINCREMENT, address TEXT UNIQUE NOT NULL,
      treasury TEXT, proofs TEXT NOT NULL DEFAULT '{}', score INTEGER NOT NULL DEFAULT 0,
      nextBlock INTEGER, finalizedBlock INTEGER, joined INTEGER NOT NULL, earned INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS board ON members(score DESC, earned, id);
  `);
  const get = db.prepare("SELECT * FROM members WHERE address = ?");
  const countAhead = db.prepare(`SELECT count(*) AS ahead FROM members WHERE
    score > ? OR (score = ? AND (earned, id) < (?, ?))`);
  const list = db.prepare(
    "SELECT address,score,treasury FROM members ORDER BY score DESC, earned, id LIMIT ? OFFSET ?",
  );
  const totals = db.prepare(
    "SELECT count(*) AS total, coalesce(sum(score),0) AS verified FROM members",
  );
  const create = db.prepare(
    "INSERT OR IGNORE INTO members(address, joined, earned) VALUES (?, ?, ?)",
  );
  const save = db.prepare(
    `UPDATE members SET treasury=?, proofs=?, score=?, nextBlock=?, finalizedBlock=?, earned=? WHERE id=?`,
  );
  const remove = db.prepare("DELETE FROM members WHERE address=?");
  // Short-lived credentials and rate counters stay in memory. Only membership
  // and public evidence persist across restarts of this single service.
  const challenges = new Map(),
    sessions = new Map(),
    limits = new Map(),
    checking = new Set();
  const sweep = setInterval(() => {
    for (const store of [limits, challenges, sessions])
      for (const [k, v] of store) if (v.expires <= Date.now()) store.delete(k);
  }, 60000);
  sweep.unref();
  function limit(k, max) {
    const now = Date.now();
    let entry = limits.get(k);
    if (!entry || entry.expires <= now) {
      if (limits.size >= 20000)
        throw new InputError(429, "Please try again in a minute.");
      entry = { expires: now + 60000, n: 0 };
      limits.set(k, entry);
    }
    if (++entry.n > max)
      throw new InputError(429, "Too many attempts. Try again in a minute.");
  }
  function profile(owner) {
    const row = owner && get.get(owner);
    if (!row) return { member: null };
    const { id, earned, proofs, ...member } = row;
    const rank = countAhead.get(row.score, row.score, earned, id).ahead + 1;
    return { member: { ...member, rank, proofs: JSON.parse(proofs) } };
  }
  async function handle(req, res) {
    const url = new URL(req.url, origin);
    const path = url.pathname;
    const header = req.headers["x-real-ip"];
    // Only the private reverse proxy may connect to the production process.
    const ip =
      secure && typeof header === "string" && isIP(header)
        ? header
        : req.socket.remoteAddress;
    const token = req.headers.cookie
      ?.split(/;\s*/)
      .find((x) => x.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    const issue = (value) =>
      res.setHeader(
        "Set-Cookie",
        cookie +
          "=" +
          value +
          "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
          (value ? sessionSeconds : 0) +
          (secure ? "; Secure" : ""),
      );
    function current() {
      const session = sessions.get(token);
      return session && session.expires > Date.now() ? session.owner : null;
    }
    if (req.method === "GET" && path === "/community/health") {
      db.prepare("SELECT 1").get();
      return { ok: true };
    }
    limit("all:" + ip, 240);
    if (req.method === "GET" && path === "/community/me")
      return profile(current());
    if (req.method === "GET" && path === "/community/leaderboard") {
      const page = Number(url.searchParams.get("page") ?? 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
        throw new InputError(400, "Check the leaderboard page.");
      const offset = (page - 1) * pageSize;
      const rows = list
        .all(pageSize, offset)
        .map((row, i) => ({ ...row, rank: offset + i + 1 }));
      return { ...totals.get(), rows, page, pageSize };
    }
    if (
      req.method !== "POST" ||
      !["challenge", "join", "verify", "leave", "logout"].some(
        (action) => path === "/community/" + action,
      )
    )
      throw new InputError(404, "Unknown request.");
    if (req.headers.origin !== origin)
      throw new InputError(403, "Use the Quantara site to continue.");
    const body = await readBody(req);
    if (path === "/community/challenge") {
      limit("challenge:" + ip, 24);
      const owner = address(body.address);
      if (challenges.size >= 5000)
        throw new InputError(429, "Please try again shortly.");
      const nonce = randomId(),
        expires = Date.now() + 300000;
      const message = createSiweMessage({
        address: owner,
        chainId: qms.id,
        domain: site.host,
        uri: origin + "/#waitlist",
        nonce,
        version: "1",
        issuedAt: new Date(),
        expirationTime: new Date(expires),
        statement:
          "Join or access the Quantara waitlist. My wallet address, verified treasury and score will be public. This does not authorize a transaction.",
      });
      challenges.set(nonce, { owner, expires, message });
      return { message, nonce };
    }
    if (path === "/community/join") {
      limit("join:" + ip, 24);
      const { nonce, signature } = body;
      const challenge = challenges.get(nonce);
      challenges.delete(nonce);
      if (!challenge || challenge.expires <= Date.now())
        throw new InputError(401, "Sign-in expired. Request a new message.");
      const { message, owner } = challenge;
      let signedBy;
      if (
        typeof signature === "string" &&
        /^0x[0-9a-fA-F]{130}$/.test(signature)
      ) {
        try {
          signedBy = await recoverMessageAddress({ message, signature });
        } catch {}
      }
      if (signedBy !== owner)
        throw new InputError(
          401,
          "Signature could not be verified. Check the account and sign again.",
        );
      if (sessions.size >= 20000)
        throw new InputError(429, "Please try again later.");
      const now = Date.now();
      create.run(owner, now, now);
      sessions.delete(token);
      const sid = randomId();
      sessions.set(sid, { owner, expires: now + sessionSeconds * 1000 });
      issue(sid);
      return profile(owner);
    }
    if (path === "/community/logout") {
      sessions.delete(token);
      issue("");
      return { member: null };
    }
    const owner = current();
    if (!owner)
      throw new InputError(401, "Sign in with your owner wallet to continue.");
    if (body.owner !== undefined && address(body.owner) !== owner)
      throw new InputError(409, "Your account changed. Refresh and try again.");
    if (path === "/community/leave") {
      remove.run(owner);
      for (const store of [challenges, sessions])
        for (const [k, v] of store) if (v.owner === owner) store.delete(k);
      issue("");
      return { member: null };
    }
    const treasury = address(body.treasury);
    const row = get.get(owner);
    const switching = !!row.treasury && row.treasury !== treasury;
    if (switching && body.replace !== row.treasury)
      throw new InputError(
        409,
        "Confirm the treasury change to reset your progress.",
      );
    if (!switching && row.score === milestones.length) return profile(owner);
    if (checking.size >= 12 || checking.has(owner))
      throw new InputError(429, "Verification is busy. Try again shortly.");
    limit("verify:" + ip, 36);
    limit("wallet:" + owner, 24);
    checking.add(owner);
    try {
      const result = await scan({
        owner,
        treasury,
        fromBlock: switching ? undefined : (row.nextBlock ?? undefined),
      });
      // Do not restore a deleted membership or overwrite another login.
      if (current() !== owner || get.get(owner)?.id !== row.id)
        throw new InputError(401, "Sign in again to verify your activity.");
      const proofs = switching ? {} : JSON.parse(row.proofs);
      for (const k of milestones) {
        const hash = result.proofs[k];
        if (!proofs[k] && isHash(hash)) proofs[k] = hash;
      }
      const score = Object.keys(proofs).length;
      save.run(
        treasury,
        JSON.stringify(proofs),
        score,
        result.nextBlock,
        result.finalizedBlock,
        switching || row.score !== score ? Date.now() : row.earned,
        row.id,
      );
      return profile(owner);
    } finally {
      checking.delete(owner);
    }
  }
  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      if (fallback && !req.url.startsWith("/community/"))
        return fallback(req, res);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      try {
        if (!secure && req.headers.host !== site.host && fallback)
          throw new InputError(403, "Use the local URL.");
        res.end(JSON.stringify(await handle(req, res)));
      } catch (e) {
        const known = e instanceof InputError || e instanceof ProofError;
        res.statusCode = known ? e.status : 500;
        if (res.statusCode === 429) res.setHeader("Retry-After", "60");
        if (!known)
          console.error("Community service request failed", e.code || e.name);
        res.end(
          JSON.stringify({
            error: known
              ? e.message
              : "Unable to save your progress. Please try again.",
          }),
        );
      }
    },
  );
  server.on("close", () => {
    clearInterval(sweep);
    db.close();
  });
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const origin = process.env.PUBLIC_ORIGIN || "http://127.0.0.1:4180";
  const dbPath = process.env.DB_PATH;
  if (!dbPath)
    throw Error("Set DB_PATH to a private SQLite file outside the project.");
  const server = createCommunityServer({ origin, dbPath });
  server.listen(8787, origin.startsWith("https:") ? "0.0.0.0" : "127.0.0.1");
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => server.close());
}
