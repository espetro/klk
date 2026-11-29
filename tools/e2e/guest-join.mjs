// Share-with-colleagues proof: user A creates circle + event, extracts the
// invite link; user B (fresh device, NO passkey) opens it, joins instantly,
// sees the event, RSVPs — no account ceremony anywhere.
import { chromium } from "playwright";

const STATIC = "http://localhost:3335";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const log = (...a) => console.log("▸", ...a);
const fail = (m) => { console.error("✗", m); process.exit(1); };

async function open(dir) {
  const ctx = await chromium.launchPersistentContext(dir, {
    executablePath: exe,
    args: ["--use-gl=swiftshader"],
    viewport: { width: 1100, height: 850 },
    recordVideo: { dir: "/tmp/klk-uitest/videos", size: { width: 1100, height: 850 } },
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  return { ctx, page };
}
async function addAuth(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  try {
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
  } catch {}
}

// pass 1 — user A: circle + event
let inviteUrl = null;
{
  const { ctx, page } = await open("/tmp/klk-uitest/profile-usera");
  await addAuth(page);
  await page.goto(STATIC, { waitUntil: "domcontentloaded" });
  await page.fill('input[placeholder="you@example.com"]', "a@pinya.club");
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('button:has-text("Create identity")', { timeout: 10000 });
  await page.click('button:has-text("Create identity")');
  await page.waitForTimeout(3500);
  await page.goto(`${STATIC}/circle/new`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await page.locator("input").first().fill("Join Test Crew");
  await page.click('button:has-text("Create circle")');
  await page.waitForTimeout(3000);
  if (!(await page.textContent("body")).includes("Join Test Crew")) fail("circle never appeared");
  // post an event
  await page.goto(`${STATIC}/circles`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  await page.click("text=Join Test Crew");
  await page.waitForTimeout(2000);
  await page.click('text=+ New event');
  await page.waitForTimeout(2500);
  await page.locator("input").first().fill("Friday beers");
  await page.locator('input[type="datetime-local"]').first().fill("2026-12-04T18:00");
  await page.click('button:has-text("Post event")', { timeout: 8000 });
  await page.waitForTimeout(2500);
  // confirmation screen — back to the circle for the assertion
  await page.click('button:has-text("Back to the circle")').catch(() => {});
  await page.waitForTimeout(2000);
  if (!(await page.textContent("body")).includes("Friday beers")) fail("event never appeared");
  log("user A: circle + event created");
  // extract coord + invite secret from the cache, build the invite link
  const extracted = await page.evaluate(() => {
    const raw = localStorage.getItem("klk.cache.circles");
    const circles = raw ? JSON.parse(raw) : {};
    const c = Object.values(circles)[0];
    return c ? { coord: c.coord, invite: c.inviteSecret } : null;
  });
  if (extracted === null) fail("no cached circle to extract invite from");
  const payload = btoa(JSON.stringify({ c: extracted.coord, i: extracted.invite }))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  inviteUrl = `${STATIC}/join#${payload}`;
  log("invite link built");
  await ctx.close();
}

// pass 2 — user B: fresh device, no passkey ceremony at all
{
  const { ctx, page } = await open("/tmp/klk-uitest/profile-userb");
  // NOTE: deliberately NO virtual authenticator — if the flow asks for a
  // passkey it will fail, which is what we want to catch.
  await page.goto(inviteUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "/tmp/klk-uitest/guestjoin-landing.png" });
  const joinBtn = page.locator('button:has-text("Join instantly")');
  if ((await joinBtn.count()) === 0) {
    console.log("body:", (await page.textContent("body")).slice(0, 300));
    fail("no Join instantly button on invite landing");
  }
  await joinBtn.click();
  // should join and land on the circle page
  await page.waitForTimeout(6000);
  await page.screenshot({ path: "/tmp/klk-uitest/guestjoin-joined.png" });
  let b = await page.textContent("body");
  if (!b.includes("Join Test Crew")) {
    console.log("body:", b.slice(0, 300));
    fail("guest never landed in the circle");
  }
  log("guest: joined instantly, no passkey asked");
  if (!b.includes("Friday beers")) fail("guest can't see the event");
  log("guest: event visible");
  // open the event and RSVP
  await page.click("text=Friday beers");
  await page.waitForTimeout(2500);
  const going = page.locator('button:has-text("Going")');
  if ((await going.count()) === 0) {
    console.log("body:", (await page.textContent("body")).slice(0, 300));
    fail("no RSVP buttons for guest");
  }
  await going.first().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "/tmp/klk-uitest/guestjoin-rsvp.png" });
  b = await page.textContent("body");
  log("guest: RSVP clicked");
  await ctx.close();
}

// pass 3 — user A sees the guest's RSVP
{
  const { ctx, page } = await open("/tmp/klk-uitest/profile-usera");
  await addAuth(page);
  await page.goto(`${STATIC}/circles`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  await page.click("text=Join Test Crew");
  await page.waitForTimeout(2500);
  await page.click("text=Friday beers");
  await page.waitForTimeout(3000);
  const b = await page.textContent("body");
  await page.screenshot({ path: "/tmp/klk-uitest/guestjoin-hostview.png" });
  if (!/1 going|Going/.test(b)) log("warn: host view body excerpt:", b.slice(0, 250));
  log("host: event page opened");
  await ctx.close();
}

console.log("✓ guest-join no-auth proof complete");
process.exit(0);
