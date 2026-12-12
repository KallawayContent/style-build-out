// The whole app in a headless Chrome: the intro, an automatic swipe + a 10 % test build for the topic "ai", Send to ChatGPT (the
// clipboard + the panel), and the download (the zip with the style file). Env: APP (the app's address), OUT (a folder for the
// screenshots and the download), CHROME (the Chrome to use). Exit code 1 when a step fails.
import puppeteer from "puppeteer-core";
import fs from "fs";
import path from "path";

const O = process.env.APP, D = process.env.OUT, DL = path.join(D, "download");
fs.mkdirSync(DL, { recursive: true });
const fails = [], check = (ok, what) => { console.log((ok ? "PASS " : "FAIL ") + what); if (!ok) fails.push(what); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, protocolTimeout: 1800000 });
await b.defaultBrowserContext().overridePermissions(O, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
const cdp = await p.createCDPSession(); await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL });
const logs = []; p.on("console", m => logs.push(m.text())); p.on("pageerror", e => logs.push("pageerror " + e));
const opened = []; b.on("targetcreated", t => opened.push(t.url()));

// the intro (the swipe deck design)
await p.goto(`${O}/`, { waitUntil: "networkidle2", timeout: 90000 }); await wait(4000);
await p.screenshot({ path: path.join(D, "1 intro.png") });
const deck = await p.evaluate(() => [...document.querySelectorAll(".hcard img")].filter(i => i.naturalWidth > 0).length);
check(deck >= 2, `the intro shows its swipe deck (${deck} pictures loaded)`);

// swipe + build
const t0 = Date.now();
await p.goto(`${O}/?auto=more&test=1&topic=ai`, { waitUntil: "networkidle2", timeout: 90000 });
await p.waitForFunction(() => document.querySelector("#topic.on"), { timeout: 300000 }); await wait(1500);
let ready = false;
for (let k = 0; k < 900 && !ready; k++) { await wait(1000); ready = await p.evaluate(() => !!document.querySelector("#mgrid.ready")); }
const title = await p.evaluate(() => document.querySelector("#mtitle")?.innerText || "");
const shown = await p.evaluate(() => document.querySelectorAll("#mgrid .mtile.cand:not(.gone)").length);
console.log(`build ready after ${Math.round((Date.now() - t0) / 1000)} s: ${title}`);
await p.screenshot({ path: path.join(D, "2 assets.png") });
check(ready && /\d+/.test(title) && !/^0 /.test(title), `the build finished with assets (${title})`);

// Send to ChatGPT
await p.click("#mai"); await wait(1500);
await p.screenshot({ path: path.join(D, "3 send to chatgpt.png") });
const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
check(await p.evaluate(() => !document.querySelector("#gptpanel").hidden), "the Send to ChatGPT panel opens");
check(clip.length > 2000 && clip.startsWith("Here is my B-roll style"), `the style is on the clipboard (${clip.length} characters)`);
await p.click("#gptopen"); await wait(2000);
check(opened.some(u => /chatgpt\.com/.test(u)), "Open ChatGPT opens chatgpt.com");
await p.bringToFront(); await p.click("#gptclose"); await wait(400);

// the download
await p.click("#mdl");
let files = [];
for (let k = 0; k < 900; k++) { await wait(1000); files = fs.readdirSync(DL); if (files.some(x => x.endsWith(".zip"))) break; }
await wait(2000); files = fs.readdirSync(DL);
console.log("downloads:", files.join(" | "));
const zip = files.find(x => x.endsWith(".zip"));
check(!!zip && fs.statSync(path.join(DL, zip)).size > 100000, `the zip downloaded (${zip || "none"})`);
check(files.includes("my-style-build-out.md"), "the style file downloaded");
const errs = logs.filter(l => /pageerror/i.test(l));
check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join(" / ") : ""));
await b.close();
console.log(fails.length ? `${fails.length} FAILED` : "ALL PASSED");
process.exit(fails.length ? 1 : 0);
