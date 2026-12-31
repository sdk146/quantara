import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
});
try {
  const page = await browser.newPage({ deviceScaleFactor: 0.65 });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  for (const width of [1440, 850, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 940 : 850 });
    for (const route of [
      "home",
      "Overview",
      "Approvals",
      "Agents",
      "Activity",
      "Treasury",
      "Policies",
      "Analytics",
    ]) {
      await page.goto("http://127.0.0.1:4178/#" + route);
      await page
        .locator("h1")
        .filter({ hasText: route === "home" ? "Give" : route })
        .waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (["home", "Overview"].includes(route))
        await page.screenshot({ path: "/tmp/q-" + route + width + ".png" });
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw Error("overflow " + width + route);
    }
  }
  console.log(errors);
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
}
