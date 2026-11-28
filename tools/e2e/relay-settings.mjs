import { chromium } from "playwright";
import { spawn } from "node:child_process";
const exe = process.env.HOME + "/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const fail = (m) => { console.error("✗", m); process.exit(1); };
const srv = spawn("node", ["-e", `
const http=require("http"),fs=require("fs"),path=require("path");
const root=process.env.HOME+"/repos/klk/apps/pwa/dist/client";
http.createServer((req,res)=>{
 let f=path.join(root,decodeURIComponent(req.url.split("?")[0]));
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory())f=root+"/index.html";
 const ext=f.split(".").pop();
 const mime={js:"text/javascript",css:"text/css",html:"text/html"}[ext];
 if(mime)res.setHeader("content-type",mime);
 try{res.end(fs.readFileSync(f))}catch{res.statusCode=404;res.end()}
}).listen(3335);
`], { stdio: "ignore", env: process.env });
await new Promise((r) => setTimeout(r, 1000));
const ctx = await chromium.launchPersistentContext("/tmp/klk-uitest/profile-relayui", {
  executablePath: exe, args: ["--use-gl=swiftshader"], viewport: { width: 1100, height: 850 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
// pre-seed an override so the row must show it + offer clear
await page.goto("http://localhost:3335/", { waitUntil: "domcontentloaded" });
await page.evaluate(() => { localStorage.setItem("klk.relay", "ws://localhost:3334"); localStorage.setItem("klk.cohort.email", "t@t.co"); });
await page.goto("http://localhost:3335/profile", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(4000);
const b = await page.textContent("body");
if (!b.includes("ws://localhost:3334")) { console.log(b.slice(0,300)); fail("relay row missing"); }
if (!b.includes("(override)")) fail("override tag missing");
if (!b.includes("Change")) fail("change button missing");
console.log("▸ relay row renders with override tag");
await page.click('button:has-text("Change")');
await page.waitForTimeout(800);
if ((await page.locator('button:has-text("Clear override")').count()) === 0) fail("clear button missing");
console.log("▸ change expands, clear available");
await page.screenshot({ path: "/tmp/klk-uitest/relay-settings.png" });
await ctx.close();
srv.kill();
console.log("✓ relay settings UI proof complete");
process.exit(0);
