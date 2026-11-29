// Golden-path UI test with AI: cohort gate → identity (virtual passkey
// authenticator) → circle → AI-filled event draft → post → recap.
import { chromium } from "playwright";

const BASE = "http://localhost:3334";
const shots = "/tmp/klk-uitest";
const log = (...a) => console.log("▸", ...a);
const fail = (msg) => { console.error("✗", msg); process.exit(1); };

const browser = await chromium.launch({
  executablePath: process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome",
  args: ["--use-gl=swiftshader"],
});
const ctx = await browser.newContext({
  viewport: { width: 1100, height: 850 },
  recordVideo: { dir: "/tmp/klk-uitest/videos", size: { width: 1100, height: 850 } },
});
const page = await ctx.newPage();
page.on("console", (m) => { if (m.type() === "error") console.log("console-err:", m.text().slice(0, 160)); });
page.on("pageerror", (e) => console.log("pageerror:", String(e).slice(0, 200)));

// virtual passkey authenticator — PRF-capable platform cred
const cdp = await ctx.newCDPSession(page);
await cdp.send("WebAuthn.enable");
let authenticatorId = "none";
for (const method of ["WebAuthn.addAuthenticator", "WebAuthn.addVirtualAuthenticator"]) {
  try {
    const opts = {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    };
    const res = await cdp.send(method, method.endsWith("Authenticator") && method.includes("Virtual") ? { options: opts } : { options: opts });
    authenticatorId = res.authenticatorId ?? "ok";
    break;
  } catch (e) {
    console.log("auth method failed:", method, String(e).slice(0, 80));
  }
}
log("virtual authenticator", authenticatorId);

// 1. cohort gate
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.fill('input[placeholder="you@example.com"]', "dev@pinya.club");
await page.click('button:has-text("Continue")');
log("cohort gate passed");

// 2. create identity
await page.waitForSelector('button:has-text("Create identity")', { timeout: 10000 });
await page.click('button:has-text("Create identity")');
// identity creation → setup screen or connecting → discover ready
await page.waitForSelector('text=Connecting…', { state: "detached", timeout: 20000 }).catch(() => {});
await page.waitForTimeout(3500);
await page.screenshot({ path: `${shots}/1-after-identity.png` });
const body = await page.textContent("body");
if (body.includes("Just looking around")) fail("identity creation did not complete — still guest");
log("identity created");

// 3. create a circle
await page.goto(`${BASE}/circle/new`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/2-circle-new.png` });
const nameInput = page.locator("input").first();
await nameInput.fill("AI Test Crew");
const hostedBtn = page.locator('button:has-text("Create circle")');
await hostedBtn.click();
await page.waitForTimeout(3000);
await page.screenshot({ path: `${shots}/3-circle-created.png` });
if (!page.url().includes("/circle/")) {
  // maybe nav committed differently — check for circle name on page
  const b2 = await page.textContent("body");
  if (!b2.includes("AI Test Crew")) fail("circle creation didn't land on circle page");
}
log("circle created:", page.url().slice(0, 90));

// 4. new event — AI draft fill
await page.goto(`${BASE}/circles`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
// navigate to the circle page first (need coord); click the circle card
await page.click('text=AI Test Crew');
await page.waitForTimeout(2000);
await page.click('text=+ New event');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${shots}/4-event-new.png` });

// the AI assist box
const assistBox = page.locator('textarea[placeholder*="climbing saturday"]');
await assistBox.fill("climbing saturday morning at the usual crag, bring ropes");
await page.click('button:has-text("Fill the form")');
log("AI fill requested — waiting for draft");
// wait until the title input is filled by the draft (up to 45s for LLM)
// playwright signature: waitForFunction(fn, arg, options) — the second
// positional is the ARG. Passing options there silently drops the timeout.
await page.waitForFunction(() => {
  const inputs = document.querySelectorAll("input");
  for (const i of inputs) if (i.value && i.value.length > 2 && !/^\d{4}-/.test(i.value)) return true;
  return false;
}, undefined, { timeout: 60000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${shots}/5-draft-filled.png` });
const titleVal = await page.locator("input").first().inputValue();
log("draft title filled:", JSON.stringify(titleVal));
if (titleVal.trim() === "") fail("AI draft did not fill the title");

// 5. post the event
await page.evaluate(() => {
  const btns = document.querySelectorAll("button");
  for (const b of btns) if (b.textContent === "Post event") b.scrollIntoView({ block: "center" });
});
await page.waitForTimeout(300);
await page.click('button:has-text("Post event")', { timeout: 10000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: `${shots}/6-posted.png` });
log("event posted, url:", page.url().slice(0, 90));

// 6. recap on the circle page
await page.goto(`${BASE}/circles`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.click('text=AI Test Crew');
await page.waitForTimeout(2000);
await page.screenshot({ path: `${shots}/7-circle-before-recap.png` });
const recapBtn = page.locator('button:has-text("Recap for me")');
if (await recapBtn.count() === 0) fail("recap button missing on circle page");
await recapBtn.click();
log("recap requested");
await page.waitForFunction(() => {
  const els = document.querySelectorAll("button");
  for (const b of els) if (b.textContent === "Refresh") return true;
  return false;
}, { timeout: 45000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${shots}/8-recap.png` });
log("recap rendered");

console.log("✓ golden path with AI complete");
await browser.close();
process.exit(0);
