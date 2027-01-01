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

// Only the QMS readers are replaced. Requests go through the HTTP boundary,
// real wallet signatures and a separate SQLite store for every test.
async function start(
  t,
  {
    dbPath = ":memory:",
    scan = async () => assert.fail("Unexpected scan"),
    campaign = null,
    transfer = async () => assert.fail("Unexpected transfer verification"),
  } = {},
) {
  const server = createCommunityServer({
    origin,
    dbPath,
    scan,
    campaign,
    transfer,
  });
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
  async function signIn(account) {
    const body = await challenge(account);
    const { data, cookie, setCookie } = await request("join", { body });
    assert.equal(data.member.address, account.address);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=(?:Strict|Lax)/i);
    return { member: data.member, cookie, body };
  }
  return {
    request,
    signIn,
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
  const { cookie, member, body } = await app.signIn(owner);
  assert.equal(member.score, 0);
  assert.equal(member.rank, 1);
  assert.equal((await app.me(cookie)).address, owner.address);
  await app.request("join", { body, status: "4xx" });
  await app.signIn(owner);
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
  const earlier = await app.signIn(wallet());
  const { cookie } = await app.signIn(owner);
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
  const { cookie } = await app.signIn(wallet());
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
  const { cookie } = await app.signIn(owner);
  await app.verify(cookie, treasury);
  await app.close();
  const restored = await start(t, { dbPath });
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal((await restored.board()).total, 1);
  assert.equal(await restored.me(cookie), null);
  const active = await restored.signIn(owner);
  assert.equal(active.member.score, 1);
  assert.equal(active.member.treasury, treasury);
  await restored.request("logout", { cookie: active.cookie, body: {} });
  assert.equal(await restored.me(active.cookie), null);
  assert.equal((await restored.board()).total, 1);
  const one = await restored.signIn(owner);
  const two = await restored.signIn(owner);
  await restored.request("leave", { cookie: two.cookie, body: {} });
  assert.equal(await restored.me(one.cookie), null);
  assert.equal(await restored.me(two.cookie), null);
  assert.equal((await restored.board()).total, 0);
  const fresh = await restored.signIn(owner);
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
  const { cookie } = await app.signIn(wallet());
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
  const { cookie } = await app.signIn(owner);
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

const campaignConfig = () => ({
  post: "https://x.com/usequantara/status/1234567890123456789",
  treasury: wallet().address,
  amount: "0.1",
});
function submission(owner, n = 1) {
  return {
    owner: owner.address,
    follow: true,
    like: true,
    repost: true,
    reply: "https://x.com/user/status/" + (1234567890123456789n + BigInt(n)),
    transaction: "https://testnet.qmsscan.io/tx/" + hash(n),
  };
}
const confirmed = async ({ hash }) => ({ hash, block: 1234 });

test("campaign sign-in is private until a confirmed entry, and submitting again is idempotent", async (t) => {
  const campaign = campaignConfig();
  const calls = [];
  const app = await start(t, {
    campaign,
    transfer: async (args) => {
      calls.push(args);
      return confirmed(args);
    },
  });
  const owner = wallet();
  const { cookie, member } = await app.signIn(owner);
  assert.equal(member.pending, true);
  assert.equal((await app.me(cookie)).pending, true);
  assert.deepEqual((await app.board()).rows, []);
  await app.request("verify", {
    cookie,
    body: { owner: owner.address, treasury: wallet().address },
    status: "4xx",
  });
  const body = submission(owner);
  const { data } = await app.request("submit", { cookie, body });
  assert.equal(data.member.rank, 1);
  assert.equal(data.member.score, 0);
  assert.deepEqual(data.member.entry, { hash: hash(1), block: 1234 });
  const again = await app.request("submit", { cookie, body });
  assert.deepEqual(again.data.member.entry, data.member.entry);
  assert.deepEqual(calls, [
    {
      owner: owner.address,
      treasury: campaign.treasury,
      amount: campaign.amount,
      hash: hash(1),
    },
  ]);
  const board = await app.board();
  assert.equal(board.total, 1);
  assert.equal(board.rows[0].address, owner.address);
  assert.equal(board.rows[0].score, 0);
  assert.equal(board.verified, 0);
  assert.ok(!JSON.stringify(board).includes(body.reply));
  const back = await app.signIn(owner);
  assert.deepEqual(back.member.entry, data.member.entry);
});

test("campaign requires all confirmations, correct proof URLs and the signed-in wallet", async (t) => {
  const campaign = campaignConfig();
  const app = await start(t, { campaign });
  const owner = wallet();
  const { cookie } = await app.signIn(owner);
  const valid = submission(owner);
  await app.request("submit", { body: valid, status: "4xx" });
  for (const change of [
    { owner: wallet().address },
    { follow: false },
    { like: false },
    { repost: false },
    { reply: "invalid" },
    { reply: valid.reply.replace("x.com", "example.org") },
    { reply: campaign.post.replace("usequantara", "user") },
    { transaction: "https://testnet.qmsscan.io/tx/0x1234" },
    {
      transaction: valid.transaction.replace(
        "testnet.qmsscan.io",
        "example.org",
      ),
    },
  ]) {
    await app.request("submit", {
      cookie,
      body: { ...valid, ...change },
      status: "4xx",
    });
  }
  assert.equal((await app.me(cookie)).pending, true);
  assert.equal((await app.board()).total, 0);
});

test("a pending transfer can be checked again and each reply and transfer counts for only one wallet", async (t) => {
  let finalized = false;
  const app = await start(t, {
    campaign: campaignConfig(),
    transfer: async (args) => {
      if (!finalized) throw new ProofError("Waiting for finality.");
      return confirmed(args);
    },
  });
  const alice = wallet(),
    bob = wallet();
  const original = submission(alice),
    next = submission(bob, 2);
  const first = await app.signIn(alice);
  await app.request("submit", {
    cookie: first.cookie,
    body: original,
    status: "4xx",
  });
  assert.equal((await app.board()).total, 0);
  finalized = true;
  await app.request("submit", { cookie: first.cookie, body: original });
  const second = await app.signIn(bob);
  for (const duplicate of [
    { reply: original.reply },
    { transaction: original.transaction },
  ]) {
    await app.request("submit", {
      cookie: second.cookie,
      body: { ...next, ...duplicate },
      status: "4xx",
    });
  }
  assert.equal((await app.me(second.cookie)).pending, true);
  assert.equal((await app.board()).total, 1);
  await app.request("submit", { cookie: second.cookie, body: next });
  assert.equal((await app.board()).total, 2);
});

test("manual registration verifies the pasted sender and only returns public rank data", async (t) => {
  const owner = wallet(),
    campaign = campaignConfig();
  const treasury = wallet().address;
  const calls = [];
  const app = await start(t, {
    campaign,
    transfer: async (args) => {
      calls.push(args);
      return confirmed(args);
    },
    scan: async () => ({
      nextBlock: 11,
      finalizedBlock: 10,
      proofs: { fund: hash(2) },
    }),
  });
  const address = owner.address.toLowerCase();
  const rank = () => app.request("rank", { body: { address } });
  assert.deepEqual((await rank()).data, { registration: null });
  const body = { ...submission(owner), owner: " " + address + " " };
  const result = await app.request("register", { body });
  assert.equal(result.setCookie, null);
  assert.deepEqual(calls, [
    {
      owner: owner.address,
      amount: campaign.amount,
      treasury: campaign.treasury,
      hash: hash(1),
    },
  ]);
  assert.deepEqual(result.data, {
    registration: { address: owner.address, score: 0, treasury: null, rank: 1 },
  });
  assert.deepEqual((await rank()).data, result.data);
  assert.equal(await app.me(), null);
  for (const path of ["verify", "leave", "submit"]) {
    await app.request(path, { body: { ...body, treasury }, status: 401 });
  }
  const again = await app.request("register", { body, status: 409 });
  assert.match(again.data.error, /already on the waitlist/i);
  assert.equal(calls.length, 1);
  const { cookie, member } = await app.signIn(owner);
  assert.deepEqual(member.entry, { hash: hash(1), block: 1234 });
  await app.verify(cookie, treasury);
  const lookup = await rank();
  assert.equal(lookup.setCookie, null);
  assert.deepEqual(lookup.data.registration, (await app.board()).rows[0]);
  assert.equal(lookup.data.registration.score, 1);
  await app.request("leave", { cookie, body: { owner: owner.address } });
  assert.deepEqual((await rank()).data, { registration: null });
});

test("manual entries require an active campaign, same-origin requests and a matching finalized receipt", async (t) => {
  const owner = wallet();
  const valid = submission(owner);
  const inactive = await start(t);
  await inactive.request("register", { body: valid, status: 409 });
  const campaign = campaignConfig();
  let finalized = false;
  const app = await start(t, {
    campaign,
    transfer: async (args) => {
      if (args.owner !== owner.address) throw new ProofError("Wrong sender.");
      if (!finalized) throw new ProofError("Waiting for finality.");
      return confirmed(args);
    },
  });
  for (const path of ["register", "rank"]) {
    await app.request(path, {
      body: { ...valid, address: owner.address },
      source: "https://example.org",
      status: 403,
    });
    await app.request(path, { status: 404 });
    for (const address of [undefined, "invalid", "0x" + "0".repeat(40)]) {
      await app.request(path, {
        body: { ...valid, address, owner: address },
        status: 400,
      });
    }
  }
  for (const change of [
    { follow: false },
    { repost: false },
    { like: false },
    { reply: campaign.post },
    { transaction: "bad link" },
  ]) {
    await app.request("register", {
      body: { ...valid, ...change },
      status: 400,
    });
  }
  await app.request("register", {
    body: { ...valid, owner: wallet().address },
    status: 422,
  });
  await app.request("register", { body: valid, status: 422 });
  assert.equal((await app.board()).total, 0);
  finalized = true;
  await app.request("register", { body: valid });
  assert.equal((await app.board()).total, 1);
});

test("signed and manual submissions share duplicate checks without changing the signed session", async (t) => {
  const app = await start(t, {
    campaign: campaignConfig(),
    transfer: confirmed,
  });
  const alice = wallet(),
    bob = wallet();
  const original = submission(alice);
  const next = submission(bob, 2);
  const { cookie } = await app.signIn(alice);
  await app.request("submit", { cookie, body: original });
  for (const change of [
    { reply: original.reply },
    { transaction: original.transaction },
  ]) {
    await app.request("register", {
      cookie,
      body: { ...next, ...change },
      status: 409,
    });
  }
  const result = await app.request("register", { cookie, body: next });
  assert.equal(result.setCookie, null);
  assert.equal(result.data.registration.rank, 2);
  assert.equal((await app.me(cookie)).address, alice.address);
  await app.request("leave", {
    cookie,
    body: { owner: bob.address },
    status: 409,
  });
  assert.equal((await app.board()).total, 2);
});

test("public rank queries are rate limited separately from sign-in", async (t) => {
  const app = await start(t, { campaign: campaignConfig() });
  const owner = wallet();
  const body = { address: owner.address };
  for (let i = 0; i < 60; i++) await app.request("rank", { body });
  await app.request("rank", { body, status: 429 });
  assert.equal((await app.signIn(owner)).member.pending, true);
});
