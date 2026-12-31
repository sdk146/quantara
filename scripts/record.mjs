// Optional local walkthrough. Playwright records the real UI against deterministic Anvil states.
// Test labels are composited into every frame, including the wallet confirmation screens.
import { chromium } from "playwright";
import { setupBrowserChain } from "../test-utils/browser-chain.mjs";
import { parseEther } from "viem";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
const dir = mkdtempSync("/tmp/quantara-capture-");
const size = { width: 1440, height: 900 };
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
});
const page = await browser.newPage({
  viewport: size,
  serviceWorkers: "block",
  recordVideo: { dir, size },
});
const fixture = await setupBrowserChain(page);
const { accounts, client } = fixture;
const video = page.video();
const button = (name) =>
  page.getByRole("button", { name, exact: true }).first();
const click = async (name) => button(name).click();
const modal = page.getByRole("dialog");
const fill = (name, value) => modal.locator("[name=" + name + "]").fill(value);
const text = async (value) => page.getByText(value).first().waitFor();
async function caption(message, ms = 2800) {
  await page.evaluate((message) => {
    let box = document.querySelector("#caption");
    if (!box) {
      box = document.createElement("div");
      box.id = "caption";
      box.style.cssText =
        'position:fixed;left:0;right:0;bottom:0;padding:22px;text-align:center;background:#100e29;border-top:1px solid #7353b8;z-index:999;color:white;font:500 22px "Geist Variable",sans-serif;pointer-events:none';
      document.body.append(box);
    }
    box.textContent = message;
    const scope = document.querySelector("dialog[open]") ?? document.body;
    scope.append(box);
  }, message);
  await delay(ms);
}
const review = async () => {
  await click("Review transaction");
  await button("Confirm in wallet").waitFor();
};
const confirm = async (mode) => {
  await click("Confirm in wallet");
  await page
    .getByRole("status")
    .filter({ hasText: mode + " · Finalized" })
    .waitFor();
};
const select = async (i) => {
  await page.evaluate((i) => testWallet.select(i), i);
  await text((i ? "Agent" : "Owner") + " · Treasury");
};
const snap = async () =>
  page.evaluate(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    }),
  );
page.setDefaultTimeout(11000);
try {
  await page.goto("http://127.0.0.1:4178/");
  await page.evaluate(() => document.fonts.ready);
  await caption(
    "Quantara gives each agent a budget and one approved recipient.",
  );
  await page.getByRole("link", { name: "Launch app" }).first().click();
  await button("Connect wallet").waitFor();
  await caption("The owner connects a browser wallet and selects QMS Testnet.");
  await click("Connect wallet");
  await delay(1100);
  await click("Switch to QMS Testnet");
  await click("Deploy treasury");
  await caption("The owner funds a new treasury with 5 test QMS.");
  await review();
  await caption(
    "Before signing, check the account, deposit and estimated network fee.",
  );
  await click("Confirm in wallet");
  await text("Deploy treasury · Included");
  await caption(
    "Inclusion is only the first step. The app waits for a finalized receipt.",
  );
  await client.request({ method: "anvil_mine", params: ["0x3"] });
  await click("Refresh network");
  await text("Owner · Treasury");
  const address = page.url().split("#qms/")[1];
  await click("Dismiss");
  await caption("Only this owner can assign agent permissions.");
  await click("Create agent");
  await fill("name", "Procurement");
  await fill("key", accounts[1]);
  await fill("recipient", accounts[2]);
  await caption(
    "The agent can pay up to 1 QMS automatically, with a 3 QMS daily cap.",
    3900,
  );
  await review();
  await caption(
    "The owner checks the signer and recipient before committing the policy.",
  );
  await confirm("Create agent");
  await text(/Procurement/);
  await click("Dismiss");
  await select(1);
  await caption("Now a separate test wallet acts as the agent.");
  await click("Request payment");
  await fill("amount", "1");
  await caption("The first payment falls within the automatic limit.");
  await review();
  await confirm("Request payment");
  assert.equal(await client.getBalance({ address }), parseEther("4"));
  await caption("The supplier receives 1 QMS. The treasury has 4 QMS left.");
  await click("Request payment");
  await fill("amount", "3");
  await click("Review transaction");
  await text(/Daily limit exceeded/);
  await caption(
    "A 3 QMS payment would exceed today’s cap. Contract simulation blocks it before signing.",
    4100,
  );
  await fill("amount", "2");
  await review();
  await caption(
    "A 2 QMS request fits the daily cap but needs the owner’s approval.",
    3500,
  );
  await confirm("Request payment");
  await text(/Awaiting approval/);
  assert.equal(await client.getBalance({ address }), parseEther("4"));
  await caption(
    "The request is on the ledger. The money stays in the treasury.",
  );
  await click("Dismiss");
  await select(0);
  await click("Requests");
  await snap();
  await caption(
    "Back in the owner wallet, the request shows the recipient and amount.",
  );
  await click("Approve");
  await review();
  await caption(
    "The contract checks the policy and available budget again at execution.",
    3700,
  );
  await confirm("Approve");
  assert.equal(await client.getBalance({ address }), parseEther("2"));
  await click("Dismiss");
  await click("Agents");
  await snap();
  await caption(
    "The agent has spent 3 QMS today and has 2 QMS left in its lifetime budget.",
    3600,
  );
  await click("Activity");
  await text(/Approval requested/);
  await snap();
  await caption(
    "The activity log separates approval requests from executed payments.",
    3600,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await caption("Quantara  /  Agent treasury controls for QMS Testnet", 2600);
} finally {
  await page.close();
  await fixture.close();
  await browser.close();
}
const path = await video.path();
execFileSync("ffmpeg", [
  "-y",
  "-loglevel",
  "error",
  "-i",
  path,
  "-vf",
  "pad=1440:960:0:60:color=0x28174d,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='QUANTARA     /     Local Anvil simulation     ·     Test wallets     ·     No public transactions':fontcolor=white:fontsize=21:x=(w-text_w)/2:y=18",
  "-an",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-threads",
  "4",
  "-crf",
  "17",
  "-preset",
  "fast",
  "-movflags",
  "+faststart",
  process.argv[2] ?? "/tmp/quantara-cohort.mp4",
]);
rmSync(dir, { recursive: true, force: true });
process.exit(0);
