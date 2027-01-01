import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { parseSiweMessage } from "viem/siwe";
import { createCommunityServer } from "./communityServer.mjs";
import { ProofError } from "./communityProof.mjs";

const origin = "http://127.0.0.1:4180";
const wallet = () => privateKeyToAccount(generatePrivateKey());
const hash = (n) => "0x" + n.toString(16).padStart(64, "0");

// Only the QMS reader is replaced. Requests go through the HTTP boundary,
// real wallet signatures and a separate SQLite store for every test.
async function start(
  t,
  {
    dbPath = ":memory:",
    scan = async () => assert.fail("Unexpected scan"),
  } = {},
) {
  const server = createCommunityServer({ origin, dbPath, scan });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/community/";
  async function close() {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    await closed;
  }
  t.after(close);
  async function request(
    path,
    { body, cookie, source = origin, status = 200 } = {},
  ) {
    const headers = cookie ? { cookie } : {};
    if (body)
      Object.assign(headers, {
        Origin: source,
        "Content-Type": "application/json",
      });
    const res = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    assert.match(res.headers.get("cache-control"), /no-store/);
    const data = await res.json();
    if (status === "4xx") {
      assert.ok(
        res.status >= 400 && res.status < 500,
        path + " returned " + res.status,
      );
      assert.ok(data.error);
    } else {
      assert.equal(res.status, status, path + " returned " + res.status);
    }
    const setCookie = res.headers.get("set-cookie");
    return { data, cookie: setCookie?.split(";")[0], setCookie };
  }
  async function challenge(account) {
    const { data } = await request("challenge", {
      body: { address: account.address },
    });
    const message = parseSiweMessage(data.message);
    assert.equal(message.domain, new URL(origin).host);
    assert.equal(new URL(message.uri).origin, origin);
    assert.equal(message.chainId, 19480);
    assert.equal(message.nonce, data.nonce);
    assert.equal(message.address, account.address);
    return {
      nonce: data.nonce,
      signature: await account.signMessage({ message: data.message }),
    };
  }
  async function enroll(account) {
    const body = await challenge(account);
    const { data, cookie, setCookie } = await request("join", { body });
    assert.equal(data.member.address, account.address);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=(?:Strict|Lax)/i);
    return { member: data.member, cookie, body };
  }
  return {
    request,
    enroll,
    challenge,
    close,
    me: async (cookie) => (await request("me", { cookie })).data.member,
    board: async () => (await request("leaderboard?page=1")).data,
    verify: async (cookie, treasury) =>
      (await request("verify", { cookie, body: { treasury } })).data.member,
  };
}

test("joining requires a wallet signature for the issued challenge and the intended origin", async (t) => {
  const app = await start(t);
  const owner = wallet();
  assert.equal(await app.me(), null);
  assert.deepEqual((await app.board()).rows, []);
  await app.request("leaderboard?page=0", { status: 400 });
  await app.request("challenge", {
    body: { address: owner.address },
    source: "https://example.org",
    status: "4xx",
  });
  await app.request("challenge", {
    body: { address: "invalid" },
    status: "4xx",
  });
  await app.request("verify", {
    body: { treasury: wallet().address },
    status: "4xx",
  });
  const proof = await app.challenge(owner);
  const other = await app.challenge(wallet());
  await app.request("join", {
    body: { nonce: proof.nonce, signature: other.signature },
    status: "4xx",
  });
  assert.equal((await app.board()).total, 0);
  const { cookie, member, body } = await app.enroll(owner);
  assert.equal(member.score, 0);
  assert.equal(member.rank, 1);
  assert.equal((await app.me(cookie)).address, owner.address);
  await app.request("join", { body, status: "4xx" });
  await app.enroll(owner);
  assert.equal((await app.board()).total, 1);
});

test("only server-verified milestones count once and move a member up the leaderboard", async (t) => {
  const owner = wallet();
  const treasury = wallet().address;
  const pages = [
    {
      nextBlock: 501,
      finalizedBlock: 1000,
      proofs: { fund: hash(1), configure: hash(2) },
    },
    {
      nextBlock: 1001,
      finalizedBlock: 1000,
      proofs: {
        fund: hash(3),
        automatic: hash(4),
        request: hash(5),
        approval: hash(6),
      },
    },
  ];
  const calls = [];
  const app = await start(t, {
    scan: async ({ owner, treasury, fromBlock }) => {
      calls.push({ owner, treasury, fromBlock });
      return pages.shift();
    },
  });
  const earlier = await app.enroll(wallet());
  const { cookie } = await app.enroll(owner);
  assert.equal((await app.me(earlier.cookie)).rank, 1);
  const first = await app.verify(cookie, treasury);
  assert.equal(first.score, 2);
  assert.equal(first.nextBlock, 501);
  assert.equal(first.treasury, treasury);
  await app.request("verify", {
    body: { treasury: wallet().address },
    cookie,
    status: "4xx",
  });
  const final = await app.verify(cookie, treasury);
  assert.deepEqual(calls, [
    { owner: owner.address, treasury, fromBlock: undefined },
    { owner: owner.address, treasury, fromBlock: 501 },
  ]);
  assert.equal(final.score, 5);
  assert.equal(final.proofs.fund, hash(1));
  assert.equal(final.proofs.approval, hash(6));
  assert.equal((await app.me(earlier.cookie)).score, 0);
  assert.equal((await app.me(earlier.cookie)).rank, 2);
  const board = await app.board();
  assert.equal(board.total, 2);
  assert.equal(board.verified, 5);
  assert.equal(board.rows[0].address, owner.address);
  assert.equal(board.rows[0].score, 5);
  assert.equal(board.rows[0].rank, 1);
  assert.equal(board.rows[1].score, 0);
});

test("a failed QMS read keeps the last confirmed progress and retries from the same block", async (t) => {
  let retry = true;
  const cursors = [];
  const app = await start(t, {
    scan: async ({ fromBlock }) => {
      cursors.push(fromBlock);
      if (!fromBlock)
        return {
          nextBlock: 501,
          finalizedBlock: 750,
          proofs: { fund: hash(1) },
        };
      if (retry) {
        retry = false;
        throw new ProofError("Finalized data unavailable", 503);
      }
      return {
        nextBlock: 751,
        finalizedBlock: 750,
        proofs: { configure: hash(2) },
      };
    },
  });
  const { cookie } = await app.enroll(wallet());
  const treasury = wallet().address;
  await app.verify(cookie, treasury);
  await app.request("verify", { body: { treasury }, cookie, status: 503 });
  const saved = await app.me(cookie);
  assert.equal(saved.score, 1);
  assert.equal(saved.nextBlock, 501);
  assert.equal((await app.verify(cookie, treasury)).score, 2);
  assert.deepEqual(cursors, [undefined, 501, 501]);
});

test("SQLite persists enrollment and score across restarts, logout keeps them and leaving removes them", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "quantara-community-"));
  const dbPath = join(dir, "waitlist.sqlite");
  const owner = wallet();
  const treasury = wallet().address;
  const app = await start(t, {
    dbPath,
    scan: async () => ({
      nextBlock: 11,
      finalizedBlock: 10,
      proofs: { fund: hash(1) },
    }),
  });
  const { cookie } = await app.enroll(owner);
  await app.verify(cookie, treasury);
  await app.close();
  const restored = await start(t, { dbPath });
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal((await restored.board()).total, 1);
  assert.equal(await restored.me(cookie), null);
  const active = await restored.enroll(owner);
  assert.equal(active.member.score, 1);
  assert.equal(active.member.treasury, treasury);
  await restored.request("logout", { cookie: active.cookie, body: {} });
  assert.equal(await restored.me(active.cookie), null);
  assert.equal((await restored.board()).total, 1);
  const one = await restored.enroll(owner);
  const two = await restored.enroll(owner);
  await restored.request("leave", { cookie: two.cookie, body: {} });
  assert.equal(await restored.me(one.cookie), null);
  assert.equal(await restored.me(two.cookie), null);
  assert.equal((await restored.board()).total, 0);
  const fresh = await restored.enroll(owner);
  assert.equal(fresh.member.score, 0);
});

test("switching treasury needs confirmation and discards old progress only after verification", async (t) => {
  const first = wallet().address;
  const second = wallet().address;
  const app = await start(t, {
    scan: async ({ treasury, fromBlock }) => {
      assert.equal(fromBlock, undefined);
      if (treasury !== first && treasury !== second)
        throw new ProofError("Wrong owner");
      return {
        nextBlock: 51,
        finalizedBlock: 50,
        proofs:
          treasury === first
            ? { fund: hash(1), configure: hash(2) }
            : { fund: hash(3) },
      };
    },
  });
  const { cookie } = await app.enroll(wallet());
  await app.verify(cookie, first);
  await app.request("verify", {
    cookie,
    body: { treasury: wallet().address, replace: first },
    status: 422,
  });
  assert.equal((await app.me(cookie)).score, 2);
  const { data } = await app.request("verify", {
    cookie,
    body: { treasury: second, replace: first },
  });
  assert.equal(data.member.score, 1);
  assert.equal(data.member.treasury, second);
  assert.deepEqual(data.member.proofs, { fund: hash(3) });
  assert.equal((await app.board()).verified, 1);
});

test("a pending scan cannot duplicate work or restore a member who left", async (t) => {
  const started = Promise.withResolvers();
  const result = Promise.withResolvers();
  const app = await start(t, {
    scan: async () => {
      started.resolve();
      return result.promise;
    },
  });
  const owner = wallet();
  const { cookie } = await app.enroll(owner);
  const body = { treasury: wallet().address };
  const pending = app.request("verify", { cookie, body, status: 401 });
  try {
    await Promise.race([started.promise, pending]);
    await app.request("verify", { cookie, body, status: 429 });
    await app.request("leave", { cookie, body: { owner: owner.address } });
  } finally {
    result.resolve({
      nextBlock: 51,
      finalizedBlock: 50,
      proofs: { fund: hash(1) },
    });
    await pending;
  }
  assert.equal((await app.board()).total, 0);
});
