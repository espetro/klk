// Offline-write proof: onboard online, kill relay, post an event offline
// (must render via optimistic ingest), restart relay, verify the outbox
// flushes and the event reaches the relay.
import { chromium } from "playwright";
import { spawn, execSync } from "node:child_process";

const STATIC = "http://localhost:3335";
const DIR = "/tmp/klk-uitest/profile-outbox";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const log = (...a) => console.log("▸", ...a);
const fail = (m) => { console.error("✗", m); process.exit(1); };

async function open() {
  const ctx = await chromium.launchPersistentContext(DIR, {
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
function staticServer() {
  const srv = spawn("node", ["-e", `
const http=require("http"),fs=require("fs"),path=require("path");
const root=process.env.HOME+"/repos/klk/apps/pwa/dist/client";
http.createServer((req,res)=>{
 let f=path.join(root,decodeURIComponent(req.url.split("?")[0]));
 if(!f.startsWith(root))f=root+"/404";
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=root+"/index.html";
 try{
 const ext=f.split(".").pop();
 const mime={js:"text/javascript",mjs:"text/javascript",css:"text/css",html:"text/html",json:"application/json",png:"image/png",svg:"image/svg+xml",webmanifest:"application/manifest+json",woff2:"font/woff2",ico:"image/x-icon"}[ext];
 if(mime)res.setHeader("content-type",mime);
 res.end(fs.readFileSync(f))
}catch{res.statusCode=404;res.end()}
}).listen(3335);
`], { stdio: "ignore", env: process.env });
  return srv;
}
function killRelay() {
  try {
    const pid = execSync("ss -ltnp 2>/dev/null | grep 3334 | grep -oP 'pid=\\K[0-9]+' | head -1").toString().trim();
    if (pid) { process.kill(Number(pid)); return pid; }
  } catch {}
  return null;
}
function startRelay() {
  const srv = spawn("sh", ["-c",
    "cd ~/repos/klk/apps/relay && ADDR=:3334 DATA_DIR=/tmp/klk-e2e STATIC_DIR=$HOME/repos/klk/apps/pwa/dist/client AI_UPSTREAM_URL=https://openrouter.ai/api/v1/chat/completions AI_UPSTREAM_KEY=$AI_API_KEY_PAID AI_MODEL=openai/gpt-oss-20b go run ./cmd/klk-relay"
  ], { stdio: "ignore", env: process.env, detached: true });
  return srv;
}

const staticSrv = staticServer();
await new Promise((r) => setTimeout(r, 1000));

// pass 1 — online onboard + circle
{
  const { ctx, page } = await open();
  await addAuth(page);
  await page.goto(STATIC, { waitUntil: "domcontentloaded" });
  await page.fill('input[placeholder="you@example.com"]', "dev@pinya.club");
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('button:has-text("Create identity")', { timeout: 10000 });
  await page.click('button:has-text("Create identity")');
  await page.waitForTimeout(3500);
  await page.goto(`${STATIC}/circle/new`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await page.locator("input").first().fill("Outbox Crew");
  await page.click('button:has-text("Create circle")');
  await page.waitForTimeout(3000);
  const b = await page.textContent("body");
  if (!b.includes("Outbox Crew")) fail("circle never appeared online");
  log("online: circle created");
  await page.waitForTimeout(1000);
  await ctx.close();
}

const killed = killRelay();
log("relay killed, pid", killed);

// pass 2 — offline: post an event, must render optimistically
{
  const { ctx, page } = await open();
  await addAuth(page);
  await page.goto(STATIC + "/circles", { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(5000);
  if (!(await page.textContent("body")).includes("Outbox Crew")) fail("offline boot lost the circle");
  await page.click("text=Outbox Crew");
  await page.waitForTimeout(2000);
  await page.click('text=+ New event');
  await page.waitForTimeout(2000);
  // fill the form: title first input, starts is the datetime-local input
  await page.locator("input").first().fill("Offline bouldering");
  const dt = page.locator('input[type="datetime-local"]').first();
  await dt.fill("2026-12-05T10:00");
  await page.click('button:has-text("Post event")', { timeout: 8000 });
  await page.waitForTimeout(2500);
  // confirmation screen — back to the circle for the assertion
  await page.click('button:has-text("Back to the circle")').catch(() => {});
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "/tmp/klk-uitest/outbox-posted.png" });
  const b = await page.textContent("body");
  if (!b.includes("Offline bouldering")) {
    console.log("body excerpt:", b.slice(0, 400));
    fail("offline event never rendered — optimistic ingest broken");
  }
  log("offline: event posted and visible (optimistic)");
  // confirm it is queued
  const queued = await page.evaluate(() => {
    const raw = localStorage.getItem("klk.cache.outbox");
    return raw ? JSON.parse(raw).length : 0;
  });
  if (queued < 1) fail("outbox empty while offline — event was not queued");
  log("offline: outbox holds", queued, "write(s)");
  await ctx.close();
}

// restart relay
const relay = startRelay();
await new Promise((r) => setTimeout(r, 4000));
log("relay restarted");

// pass 3 — back online: outbox must flush
{
  const { ctx, page } = await open();
  await addAuth(page);
  await page.goto(STATIC + "/circles", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  const left = await page.evaluate(() => {
    const raw = localStorage.getItem("klk.cache.outbox");
    return raw ? JSON.parse(raw).length : 0;
  });
  if (left !== 0) fail(`outbox did not flush — ${left} write(s) left`);
  log("online: outbox flushed to relay");
  // event still visible after relay echo
  await page.click("text=Outbox Crew");
  await page.waitForTimeout(2500);
  const b = await page.textContent("body");
  if (!b.includes("Offline bouldering")) fail("event lost after reconnect");
  log("online: event present after reconnect");
  await ctx.close();
}

staticSrv.kill();
relay.kill();
console.log("✓ offline-write outbox proof complete");
process.exit(0);
