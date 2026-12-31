import { chromium } from "playwright";
import assert from "node:assert/strict";
import { network, rpc } from "../qms.mjs";
const base = process.argv[2] || "http://127.0.0.1:4178/";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
});
try {
  const page = await browser.newPage({ deviceScaleFactor: 0.7 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text().slice(0, 180));
  });
  const methods = new Set();
  page.on("request", (req) => {
    if (
      req.url().includes("rpc.testnet.qms.finance") &&
      req.method() === "POST"
    )
      for (const body of [req.postDataJSON()].flat()) methods.add(body.method);
  });
  await page.goto(base + "#qms");
  await page
    .getByText(/Block time|Could not verify/)
    .first()
    .waitFor({ timeout: 25000 });
  await page.evaluate(() => document.fonts.ready);
  console.log(
    await page
      .locator("main")
      .innerText()
      .then((t) => t.slice(0, 205)),
  );
  for (const width of [1440, 850, 390, 320]) {
    await page.setViewportSize({ width, height: 920 });
    await page.screenshot({
      path: "/tmp/quantara-public-" + width + ".png",
      fullPage: true,
    });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "overflow " + width,
    );
  }
  await page.getByRole("button", { name: "Connect wallet" }).first().click();
  assert(await page.getByText(/No wallet detected/).isVisible());
  await page.keyboard.press("Escape");
  console.log({ errors, methods: [...methods] });
  assert.deepEqual(errors, []);
  assert(
    await page.getByText("Finalized", { exact: false }).first().isVisible(),
  );
  assert(!methods.has("eth_sendTransaction"));
  console.log(
    "Verified QMS finalized height",
    String((await network(rpc)).number),
  );
} finally {
  await browser.close();
}
