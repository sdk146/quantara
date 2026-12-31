import { test } from "node:test";
import assert from "node:assert/strict";
import { createChain } from "../chain.mjs";
import { parseEther } from "viem";
test("isolated treasury", async (t) => {
  const c = await createChain();
  t.after(c.close);
  const settings = {
    i: 0,
    name: "Procurement",
    budget: 100,
    automatic: 10,
    daily: 50,
  };
  await c.act({ ...settings, type: "create" });
  const pay = (n, wrong = false) => c.act({ type: "pay", i: 0, n, wrong });
  const decide = (id, type = "approve") => c.act({ type, id, i: 0 });
  await t.test("only owner may set policy or release exceptions", async () => {
    await assert.rejects(
      c.send(c.keys[0], "configure", c.keys[0], c.vendor, 1n, 1n, 1n, false),
      /Owner only/,
    );
    await assert.rejects(c.send(c.keys[0], "decide", 1n, true), /Owner only/);
    await assert.rejects(
      c.act({ ...settings, type: "edit", budget: 1100 }),
      /Insufficient/,
    );
  });
  await t.test("allowed transfer pays only the vendor", async () => {
    const before = await c.client.getBalance({ address: c.vendor });
    assert.equal(await pay(5), "Executed");
    assert.equal(
      (await c.client.getBalance({ address: c.vendor })) - before,
      parseEther("5"),
    );
    assert.match(await pay(5, true), /Recipient blocked/);
    assert.match(await pay(46), /Daily limit/);
    assert.equal((await c.state()).balance, 995);
  });
  await t.test("approval rechecks limits and cannot be repeated", async () => {
    assert.equal(await pay(30), "Pending");
    assert.equal(await pay(20), "Pending");
    assert.equal(await decide(1), "Executed");
    await assert.rejects(c.send(c.owner, "decide", 1n, true), /Request closed/);
    await assert.rejects(decide(2), /Daily limit/);
    assert.equal(await decide(2, "reject"), "Rejected");
    assert.equal((await c.state()).balance, 965);
  });
  await t.test(
    "pause revokes pending authority even after resume",
    async () => {
      await pay(12);
      await c.act({ type: "toggle", i: 0 });
      assert.match(await pay(1), /inactive/);
      await c.act({ type: "toggle", i: 0 });
      await assert.rejects(decide(3), /Policy changed/);
      await c.act({ ...settings, type: "edit", budget: 36 });
      assert.match(await pay(2), /Budget exceeded/);
    },
  );
});
