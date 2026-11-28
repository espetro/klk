// Local-first proof: populate cache online, kill relay, reload offline —
// cached circles must render and the app must reach ready state.
import { chromium } from "playwright";

const BASE = "http://localhost:3334";
const DIR = "/tmp/klk-uitest/profile-offline";
const log = (...a) => console.log("▸", ...a);
const fail = (m) => { console.error("✗", m); process.exit(1); };

const STATIC = "http://localhost:3335";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";

async function open() {
  const ctx = await chromium.launchPersistentContext(DIR, {
    executablePath: exe,
    args: ["--use-gl=swiftshader"],
    viewport: { width: 1100, height: 850 },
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

// static SPA server simulates the CDN still up while the relay is down
const { spawn } = await import("node:child_process");
const staticSrv = spawn("node", ["-e", `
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
await new Promise((r) => setTimeout(r, 1000));

// pass 1 — online: onboard, create circle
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
  await page.locator("input").first().fill("Offline Proof Crew");
  await page.click('button:has-text("Create circle")');
  await page.waitForTimeout(3000);
  const b = await page.textContent("body");
  if (!b.includes("Offline Proof Crew")) fail("circle never appeared online");
  log("online: circle created and visible");
  // let cache write-through debounce flush
  await page.waitForTimeout(1000);
  await ctx.close();
}

// kill the relay
const { execSync } = await import("node:child_process");
let relayPid = null;
try {
  relayPid = execSync("ss -ltnp 2>/dev/null | grep 3334 | grep -oP 'pid=\\K[0-9]+' | head -1").toString().trim();
} catch {}
if (relayPid) {
  process.kill(Number(relayPid));
  log("relay killed, pid", relayPid);
} else {
  log("WARN: relay pid not found — is it running?");
}

// pass 2 — offline: fresh page load, no relay
{
  const { ctx, page } = await open();
  await addAuth(page);
  await page.goto(STATIC + "/circles", { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(6000);
  await page.screenshot({ path: "/tmp/klk-uitest/offline-circles.png" });
  const b = await page.textContent("body").catch(() => "");
  if (b.includes("Offline Proof Crew")) {
    log("offline: cached circle visible — local-first reads work");
  } else {
    console.log("body excerpt:", b.slice(0, 300));
    fail("offline boot did not render cached circles");
  }
  await ctx.close();
}

staticSrv.kill();
console.log("✓ offline local-first proof complete");
process.exit(0);
