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
// what a person sees of the elements that match: for each, its opacity times the opacity of every parent (0 = invisible; 0 when it
// has no size). Returns the best one ("max") and how many are clearly visible ("n", 0.9 or more).
const seen = sel => p.evaluate(s => {
  const vis = e => {
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return 0;
    let o = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) { const c = getComputedStyle(x); if (c.display === "none" || c.visibility === "hidden") return 0; o *= +c.opacity; }
    return o;
  };
  const v = [...document.querySelectorAll(s)].map(vis);
  return { max: Math.round(Math.max(0, ...v) * 100) / 100, n: v.filter(x => x >= 0.9).length };
}, sel);
const reduce = await p.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
console.log(`browser ${await b.version()}, ${await p.evaluate(() => navigator.platform)}; this computer asks for reduced motion: ${reduce}`);

// the intro (the swipe deck design)
await p.goto(`${O}/`, { waitUntil: "networkidle2", timeout: 90000 }); await wait(4000);
await p.screenshot({ path: path.join(D, "1 intro.png") });
const deck = await p.evaluate(() => [...document.querySelectorAll(".hcard img")].filter(i => i.naturalWidth > 0).length);
check(deck >= 2, `the intro shows its swipe deck (${deck} pictures loaded)`);
for (const s of ["#intro", ".hcard", "#intro input", "#intro button"]) { const v = (await seen(s)).max; check(v >= 0.9, `a person can see ${s} (opacity ${v}, reduced motion ${reduce})`); }
// the other motion setting too: a person with "reduce motion" on (or off) must see the same page
await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: reduce ? "no-preference" : "reduce" }]);
await p.reload({ waitUntil: "networkidle2", timeout: 90000 }); await wait(4000);
await p.screenshot({ path: path.join(D, `1b intro, reduced motion ${!reduce}.png`) });
for (const s of ["#intro", ".hcard"]) { const v = (await seen(s)).max; check(v >= 0.9, `a person can see ${s} (opacity ${v}, reduced motion ${!reduce})`); }
await p.emulateMediaFeatures([]);

// swipe + build
const t0 = Date.now();
await p.goto(`${O}/?auto=more&test=1&topic=ai`, { waitUntil: "networkidle2", timeout: 90000 });
await p.waitForFunction(() => document.querySelector("#topic.on"), { timeout: 300000 }); await wait(1500);
let ready = false;
for (let k = 0; k < 900 && !ready; k++) { await wait(1000); ready = await p.evaluate(() => !!document.querySelector("#mgrid.ready")); }
const title = await p.evaluate(() => document.querySelector("#mtitle")?.innerText || "");
const shown = await p.evaluate(() => document.querySelectorAll("#mgrid .mtile.cand:not(.gone)").length);
console.log(`build ready after ${Math.round((Date.now() - t0) / 1000)} s: ${title}`);
await wait(4000);   // the tiles fly into their places first
await p.screenshot({ path: path.join(D, "2 assets.png") });
const overlap = await p.evaluate(() => {   // pairs of tiles that cover more than 15 % of the smaller one
  const r = [...document.querySelectorAll("#mgrid .mtile")].map(e => e.getBoundingClientRect()).filter(x => x.width > 2 && x.height > 2);
  let n = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const w = Math.min(r[i].right, r[j].right) - Math.max(r[i].left, r[j].left), h = Math.min(r[i].bottom, r[j].bottom) - Math.max(r[i].top, r[j].top);
    if (w > 0 && h > 0 && w * h > 0.15 * Math.min(r[i].width * r[i].height, r[j].width * r[j].height)) n++; }
  return n; });
check(overlap === 0, `the grid tiles sit in rows, none on top of another (${overlap} overlapping pairs)`);
check(ready && /\d+/.test(title) && !/^0 /.test(title), `the build finished with assets (${title})`);
for (const s of ["#mgrid", "#mdl"]) { const v = (await seen(s)).max; check(v >= 0.9, `a person can see ${s} (opacity ${v})`); }
const tiles = (await seen("#mgrid .mtile")).n;
check(tiles >= 10, `a person can see the assets in the grid (${tiles} tiles visible)`);

// Send to ChatGPT
await p.click("#mai"); await wait(1500);
await p.screenshot({ path: path.join(D, "3 send to chatgpt.png") });
const clip = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
check(await p.evaluate(() => !document.querySelector("#gptpanel").hidden), "the Send to ChatGPT panel opens");
check(clip.length > 2000 && clip.startsWith("Here is my B-roll style"), `the style is on the clipboard (${clip.length} characters)`);
const key = await p.evaluate(() => document.querySelector(".pastekey")?.textContent || "");
const mac = await p.evaluate(() => /mac/i.test(navigator.platform));
check(key === (mac ? "⌘V" : "Ctrl+V"), `the panel names this computer's paste key (${key})`);
await p.click("#gptopen"); await wait(2000);
check(opened.some(u => /chatgpt\.com\/download/.test(u)), "Get the ChatGPT app opens chatgpt.com/download");
await p.bringToFront(); await p.click("#gptclose"); await wait(400);

// the download
await p.click("#mdl");
let files = [];
for (let k = 0; k < 900; k++) { await wait(1000); files = fs.readdirSync(DL); if (files.some(x => x.endsWith(".zip"))) break; }
await wait(2000); files = fs.readdirSync(DL);
console.log("downloads:", files.join(" | "));
const zip = files.find(x => x.endsWith(".zip"));
check(!!zip && fs.statSync(path.join(DL, zip)).size > 100000, `the zip downloaded (${zip || "none"})`);
check(!!zip && fs.readFileSync(path.join(DL, zip)).includes("For ChatGPT/b-roll-finder.md"), "the zip holds the B-roll Finder file (For ChatGPT/b-roll-finder.md)");
const errs = logs.filter(l => /pageerror/i.test(l));
check(errs.length === 0, "no page errors" + (errs.length ? ": " + errs.join(" / ") : ""));
await b.close();
console.log(fails.length ? `${fails.length} FAILED` : "ALL PASSED");
process.exit(fails.length ? 1 : 0);
