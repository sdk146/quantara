import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.setDefaultTimeout(3500);
  const btn = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const status = async (text) =>
    page.getByRole("status").filter({ hasText: text }).waitFor();
  const visit = async (route) => {
    await page.goto("http://127.0.0.1:4178/#" + route);
    await page.getByRole("heading", { name: route, exact: true }).waitFor();
  };
  await visit("Overview");
  async function pay(n, blocked = false) {
    await btn("Request payment").click();
    await dialog.locator("input").fill(String(n));
    if (blocked) await dialog.getByLabel("Recipient").selectOption("other");
    await btn("Request payment", dialog).click();
    await status(
      blocked ? "Recipient blocked" : n > 50 ? "Pending" : "Executed",
    );
  }
  await pay(5);
  await pay(2, true);
  await pay(55);
  await visit("Approvals");
  await btn("Approve").first().click();
  await status("Executed");
  await btn("Reject").first().click();
  await status("Rejected");
  await btn("Executed").click();
  await page.getByText("55 QMS", { exact: false }).first().waitFor();
  await visit("Agents");
  await btn("Create agent").click();
  await dialog.getByLabel("Agent name").fill("Research");
  await btn("Create agent", dialog).click();
  await status("Created");
  const research = page.getByRole("button", { name: /Research/ });
  await research.click();
  await btn("Pause").click();
  await status("Paused");
  await research.click();
  await btn("Resume").click();
  await status("Resumed");
  await research.click();
  await btn("Edit policy").click();
  await dialog.getByLabel("Total budget", { exact: false }).fill("80");
  await btn("Save policy").click();
  await status("Policy updated");
  await page.reload();
  await research.click();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log(
    "Passed payment, block, approval, rejection, agent creation, pause, resume, policy edit, refresh and Escape",
  );
} finally {
  await browser.close();
}
