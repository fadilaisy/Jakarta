// Run against a running web app. No wallet, chain or Courier required.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  for (const width of [390, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 900 } });
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).click();
    const lit = p.locator('.win[data-state="claimed"]');
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(
      (process.env.BASE_URL || "http://localhost:3000") + "/city?sample=1",
    );
    await p.getByTestId("sample-banner").waitFor();
    await lit.first().waitFor({ state: "attached" });
    const before = await lit.count();
    assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
    await click("Find my wallet");
    await p.locator('[data-pin="you"]').waitFor({ state: "attached" });
    await click("Simulate delivery");
    await lit.nth(before).waitFor({ state: "attached" });
    assert.equal(await lit.count(), before + 1);
    await click("Reset demo");
    await lit.nth(before).waitFor({ state: "detached" });
    await click("Zoom in");
    await click("Reset map");
    await click("Wallets");
    await p.getByLabel("Filter status").selectOption("flagged");
    assert.equal(await p.locator(".wlist li").count(), 8);
    await p.getByLabel("Search wallet").fill("zzzz");
    await p.getByText("No matching wallets.").waitFor();
    await click("Map");
    await p.getByLabel("Exclude signal").selectOption("sameTiming");
    await p.getByText("0 of 75", { exact: true }).waitFor();
    await p.getByLabel("Filter activity").selectOption("Mayor");
    assert.equal(await p.locator(".feed li").count(), 2);
    assert.deepEqual(errors, []);
    await p.close();
    console.log("Demo passed at", width);
  }
} finally {
  await browser.close();
}
