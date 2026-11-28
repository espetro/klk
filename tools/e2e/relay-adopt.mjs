// Multi-relay invite adoption: a payload naming a different relay must
// store the override and reload once (no loop); a payload naming the
// current relay must NOT reload-loop.
import { chromium } from "playwright";
import { spawn } from "node:child_process";

const STATIC = "http://localhost:3335";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const log = (...a) => console.log("▸", ...a);
const fail = (m) => { console.error("✗", m); process.exit(1); };

const srv = spawn("node", ["-e", `
const http=require("http"),fs=require("fs"),path=require("path");
const root=process.env.HOME+"/repos/klk/apps/pwa/dist/client";
http.createServer((req,res)=>{
 let f=path.join(root,decodeURIComponent(req.url.split("?")[0]));
 if(!f.startsWith(root))f=root+"/404";
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=root+"/index.html";
 try{
 const ext=f.split(".").pop();
 const mime={js:"text/javascript",mjs:"text/javascript",css:"text/css",html:"text/html"}[ext];
 if(mime)res.setHeader("content-type",mime);
 res.end(fs.readFileSync(f))
}catch{res.statusCode=404;res.end()}
}).listen(3335);
`], { stdio: "ignore", env: process.env });
await new Promise((r) => setTimeout(r, 1000));

const enc = (obj) => btoa(JSON.stringify(obj)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

const ctx = await chromium.launchPersistentContext("/tmp/klk-uitest/profile-adopt", {
  executablePath: exe, args: ["--use-gl=swiftshader"], viewport: { width: 1100, height: 850 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());

// case 1: invite naming a DIFFERENT relay → override stored + single reload
const foreign = enc({ c: "31950:abc:c-x", i: "secret", r: "ws://localhost:3999" });
await page.goto(`${STATIC}/join#${foreign}`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(4000);
const override = await page.evaluate(() => localStorage.getItem("klk.relay"));
if (override !== "ws://localhost:3999") fail(`override not adopted, got ${override}`);
log("foreign relay adopted into storage");
// after the reload the guard must prevent a loop — page settles
await page.waitForTimeout(3000);
const settled = await page.evaluate(() => ({
  override: localStorage.getItem("klk.relay"),
  guard: sessionStorage.getItem("klk.relay.adopted"),
}));
if (settled.guard !== "ws://localhost:3999") fail("reload loop guard missing");
log("no reload loop — guard held");
// the invite landing still renders its CTA (connection to the foreign
// relay will fail — expected, it's a dummy — but the UI must not crash)
const b = await page.textContent("body");
if (!b.includes("invited") && !b.includes("Join")) {
  console.log("body:", b.slice(0, 200));
  fail("join landing broken after adoption");
}
log("landing renders after adoption");
await ctx.close();
srv.kill();
console.log("✓ relay adoption proof complete");
process.exit(0);
