import { chromium } from "playwright";
import assert from "node:assert/strict";
import { setupBrowserChain } from "../test-utils/browser-chain.mjs";

import { parseEther } from "viem";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
});
const page = await browser.newPage({
  serviceWorkers: "block",
  deviceScaleFactor: 0.7,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text().slice(0, 150));
});
const fixture = await setupBrowserChain(page);
const { accounts, client } = fixture;
const base = process.argv[2] || "http://127.0.0.1:4178/";
page.setDefaultTimeout(7000);
const btn = (name, root = page) =>
  root.getByRole("button", { name, exact: true }).first();
const dialog = page.getByRole("dialog");
const click = async (name) => btn(name).click();
const text = async (value) => page.getByText(value).first().waitFor();
const sign = async (mode) => {
  await btn("Review transaction", dialog).click();
  await btn("Confirm in wallet", dialog).click();
  await page
    .getByRole("status")
    .filter({ hasText: mode + " · Finalized" })
    .waitFor();
  console.log(mode, "finalized on Anvil");
};
const shot = async (name) => {
  for (const width of [1440, 850, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({
      path: "/tmp/qms-" + name + "-" + width + ".png",
      fullPage: true,
    });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflow " + name + width,
    );
  }
  await page.setViewportSize({ width: 1300, height: 920 });
};
try {
  await page.goto(base + "#qms");
  await page.evaluate(() => testWallet.rejectNext());
  await click("Connect wallet");
  await text(/cancelled/);
  await click("Connect wallet");
  await click("Switch to QMS Testnet");
  await click("Deploy treasury");
  await btn("Review transaction", dialog).click();
  await page.evaluate(() => testWallet.rejectNext());
  await btn("Confirm in wallet", dialog).click();
  await dialog.getByText(/cancelled/).waitFor();
  await btn("Confirm in wallet", dialog).click();
  await text("Deploy treasury · Included");
  assert(await btn("Deploy treasury").isDisabled());
  await client.request({ method: "anvil_mine", params: ["0x3"] });
  await click("Refresh network");
  await text("Owner · Treasury");
  const address = page.url().split("#qms/")[1];
  assert.equal(await client.getBalance({ address }), parseEther("5"));
  await page.getByRole("link", { name: "Switch treasury" }).click();
  await text("New treasury");
  await page.getByRole("link", { name: /Recent/ }).click();
  await text("Owner · Treasury");
  await click("Create agent");
  await dialog.locator("[name=name]").fill("Procurement");
  await dialog.locator("[name=key]").fill(accounts[1]);
  await dialog.locator("[name=recipient]").fill(accounts[2]);
  await sign("Create agent");
  await text(/Procurement/);
  await shot("owner");
  await page.evaluate(() => testWallet.select(1));
  await text("Agent · Treasury");
  await click("Request payment");
  const pay = (n) => dialog.locator("[name=amount]").fill(n);
  await pay("1");
  await sign("Request payment");
  assert.equal(await client.getBalance({ address }), parseEther("4"));
  await click("Request payment");
  await pay("3");
  await btn("Review transaction", dialog).click();
  await dialog.getByText(/Daily limit exceeded/).waitFor();
  await pay("2");
  await sign("Request payment");
  await text(/Awaiting approval/);
  assert.equal(await client.getBalance({ address }), parseEther("4"));
  await page.evaluate(() => testWallet.select(0));
  await text("Owner · Treasury");
  await click("Requests");
  await shot("approval");
  await click("Approve");
  await sign("Approve");
  assert.equal(await client.getBalance({ address }), parseEther("2"));
  await click("Activity");
  await text(/Approval requested/);
  await shot("activity");
  await click("Agents");
  await click("Pause");
  await sign("Pause");
  await page.evaluate(() => testWallet.select(1));
  await text("Agent · Treasury");
  assert(await btn("Request payment").isDisabled());
  await page.evaluate(() => testWallet.setChain(1));
  await text("Switch to QMS Testnet");
  assert(!(await btn("Request payment").count()));
  await click("Switch to QMS Testnet");
  await text("Agent · Treasury");
  await page.evaluate(() => testWallet.select(0));
  await text("Owner · Treasury");
  await click("Resume");
  await sign("Resume");
  await click("Deposit");
  await pay("0.125");
  await sign("Deposit");
  assert.equal(await client.getBalance({ address }), parseEther("2.125"));
  await click("Withdraw");
  await pay("0.125");
  await sign("Withdraw");
  assert.equal(await client.getBalance({ address }), parseEther("2"));
  await click("Edit");
  await dialog.locator("[name=daily]").fill("4");
  await dialog.locator("[name=automatic]").fill("0");
  await sign("Edit policy");
  await page.evaluate(() => testWallet.select(1));
  await text("Agent · Treasury");
  await click("Request payment");
  await pay("0.25");
  await sign("Request payment");
  await page.evaluate(() => testWallet.select(0));
  await text("Owner · Treasury");
  await click("Requests");
  await click("Reject");
  await sign("Reject");
  assert.equal(await client.getBalance({ address }), parseEther("2"));
  await click("Disconnect");
  await text("Read only · Treasury");
  await page.reload();
  await text("Read only · Treasury");
  assert.deepEqual(errors, []);
  console.log("Checks passed for", address);
} catch (e) {
  console.error(
    await page
      .locator("body")
      .innerText()
      .then((s) => s.slice(-2200)),
    errors,
  );
  throw e;
} finally {
  await page.close();
  await fixture.close();
  await browser.close();
}
