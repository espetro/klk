// Visual proof: accent picker in the form + accent applied on event page.
import { chromium } from "playwright";
const STATIC = "http://localhost:3335";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const fail = (m) => { console.error("✗", m); process.exit(1); };
const ctx = await chromium.launchPersistentContext("/tmp/klk-uitest/profile-accent", {
  executablePath: exe, args: ["--use-gl=swiftshader"], viewport: { width: 1100, height: 850 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
const cdp = await page.context().newCDPSession(page);
await cdp.send("WebAuthn.enable");
try { await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }); } catch {}
await page.goto(STATIC, { waitUntil: "domcontentloaded" });
await page.fill('input[placeholder="you@example.com"]', "a@pinya.club");
await page.click('button:has-text("Continue")');
await page.waitForSelector('button:has-text("Create identity")', { timeout: 10000 });
await page.click('button:has-text("Create identity")');
await page.waitForTimeout(3500);
await page.goto(`${STATIC}/circle/new`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.locator("input").first().fill("Accent Crew");
await page.click('button:has-text("Create circle")');
await page.waitForTimeout(3000);
await page.goto(`${STATIC}/circles`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(2000);
await page.click("text=Accent Crew");
await page.waitForTimeout(2000);
await page.click('text=+ New event');
await page.waitForTimeout(2500);
await page.locator("input").first().fill("Terracotta picnic");
await page.locator('input[type="datetime-local"]').first().fill("2026-12-06T12:00");
// pick the terracotta accent — first swatch
const swatches = page.locator('div').filter({ hasText: /^$/ });
// simpler: find the swatch by its background color via xpath-ish locator
// click the first swatch by screen position — it's the first colored
// circle in the row under the Accent label. Locate via the label then
// click offset below-left.
await page.locator('[accessibilitylabel="accent #8C4A2F"]').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.locator('[accessibilitylabel="accent #8C4A2F"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: "/tmp/klk-uitest/accent-picked.png" });
await page.waitForTimeout(600);
await page.screenshot({ path: "/tmp/klk-uitest/accent-form.png" });
await page.click('button:has-text("Post event")', { timeout: 8000 });
await page.waitForTimeout(2500);
await page.click('button:has-text("Back to the circle")').catch(() => {});
await page.waitForTimeout(2000);
await page.click("text=Terracotta picnic");
await page.waitForTimeout(2500);
await page.screenshot({ path: "/tmp/klk-uitest/accent-event.png" });
// tamagui renders colors as hashed classes, not inline rgb — check the
// computed style of the date line instead
const accented = await page.evaluate(() => {
  const els = document.querySelectorAll("span,div");
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.color === "rgb(140, 74, 47)") return true;
  }
  // border accent counts too
  for (const el of els) {
    if (getComputedStyle(el).borderColor === "rgb(140, 74, 47)") return true;
  }
  return false;
});
if (!accented) { console.error("✗ accent not applied on event page"); process.exit(1); }
console.log("▸ accent applied on event page");
console.log("✓ accent visual proof captured");
await ctx.close();
process.exit(0);
