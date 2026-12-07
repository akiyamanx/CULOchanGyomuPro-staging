#!/usr/bin/env node
// COCOMI業務Pro（お試し版 v131） の起動オープニング（音あり）の確認。Chrome で動かす（puppeteer-core。NODE_PATH と CHROME を指定）。
// はじめの画面 → タップで AudioContext が running → アプリに着く／音なし／スキップ／せっていの切替・もう一度見る／動きを減らす／コンソールエラーなし。
// 使うデータはすべて架空・新しいブラウザの中だけ。お試し版のパスで動かすので、保存の名前は本番と混ざらない。
"use strict";
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const CFG = {
  port: 8792, prefix: "/CULOchanGyomuPro-staging", index: "index.html", swName: "'v131'", soundKey: "gyomupro.opening.sound_stg",
  reached: () => !document.getElementById("opening-overlay") && document.body.inert === false && !!document.querySelector(".app-header"),
  openSettings: async (page) => { /* 設定（⚙）の「はじめの音（オープニング）」を開く。保存データ・Gmail には触らない */ await page.evaluate(() => AppCore.openSettings("opening")); await page.waitForSelector("#settingsModal [data-settings-category=opening][open]", { timeout: 8000 }); await new Promise((r) => setTimeout(r, 300)); }
};
const CHROME = process.env.CHROME || "/usr/bin/google-chrome-stable";
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || CFG.port);
const BASE = "http://127.0.0.1:" + PORT + CFG.prefix + "/";
const SHOT = process.env.SHOT || "";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (n, c, d) => { if (c) console.log("  OK  " + n); else { failures.push(n + (d ? " :: " + d : "")); console.log("  NG  " + n + (d ? " :: " + d : "")); } };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };

function startServer() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    let rel = decodeURIComponent(u.pathname);
    if (rel === CFG.prefix || rel === CFG.prefix + "/") rel = "/" + CFG.index;
    else if (rel.indexOf(CFG.prefix + "/") === 0) rel = rel.slice(CFG.prefix.length);
    else { res.writeHead(404); return res.end("not found"); }
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

const errors = [];
async function openPage(browser, opts) {
  opts = opts || {};
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/favicon|Failed to load resource|ERR_|net::/i.test(t)) return; // 外部CDNや画像が取れない環境の音は無視
    errors.push("console.error: " + t);
  });
  // 外部（別オリジン）へは出ない。取れなくてもアプリが動くことを見る
  await page.setRequestInterception(true);
  page.on("request", (r) => { if (r.url().indexOf("http://127.0.0.1:" + PORT) === 0 || r.url().indexOf("data:") === 0 || r.url().indexOf("blob:") === 0) r.continue(); else r.abort(); });
  if (opts.reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.setViewport({ width: opts.width || 390, height: opts.height || 844, deviceScaleFactor: 1 });
  await page.goto(BASE + (opts.query || ""), { waitUntil: "domcontentloaded" });
  return { ctx, page };
}
const gone = (page, ms) => page.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: ms || 6000 });
const playing = (page) => page.waitForFunction(() => { const o = document.getElementById("opening-overlay"); return o && o.classList.contains("op-playing"); }, { timeout: 5000 });
const reached = (page) => page.waitForFunction(CFG.reached, { timeout: 15000 }).then(() => true, () => false);

(async () => {
  // 0) 静的な約束
  for (const f of ["opening.js", "opening-audio.js", "opening.css", "opening-scene.js", "sw.js"]) check("ファイルがある: " + f, fs.existsSync(path.join(ROOT, f)));
  const src = {};
  for (const f of ["opening.js", "opening-audio.js", "opening.css", "opening-scene.js"]) src[f] = fs.readFileSync(path.join(ROOT, f), "utf8");
  check("オープニング一式に CDN / 外部 URL が無い（SVG の名前空間だけ除く）", !/https?:\/\//.test(Object.values(src).join("\n").split("http://www.w3.org/2000/svg").join("")));
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  check("SW の控えの名前: " + CFG.swName, sw.includes(CFG.swName));
  for (const f of ["opening.js", "opening-audio.js", "opening.css", "opening-scene.js"]) check("SW の控えに ./" + f, sw.includes('"./' + f + '"') || sw.includes("'./" + f + "'"));
  const html = fs.readFileSync(path.join(ROOT, CFG.index), "utf8");
  check("index は scene → audio → opening の順で読む", (() => { const a = html.indexOf("opening-scene.js"), b = html.indexOf("opening-audio.js"), c = html.indexOf("opening.js"); return a > 0 && a < b && b < c; })());
  check("記憶のキーはアプリ専用で、お試し版は _stg 付き（" + CFG.soundKey + "）", /^[a-z0-9]+\.opening\.sound_stg$/.test(CFG.soundKey));

  const server = await startServer();
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"], headless: "new" });

  // 1) はじめの画面
  const a = await openPage(browser);
  await a.page.waitForSelector("#op-start", { timeout: 10000 });
  check("はじめの画面に「タップしてはじめる」", (await a.page.$eval("#op-start-label", (e) => e.textContent)).includes("タップしてはじめる"));
  check("すみに「音なしではじめる」", (await a.page.$eval("#op-alt", (e) => e.textContent)).includes("音なしではじめる"));
  check("「スキップ」ボタンがある", (await a.page.$eval("#op-skip", (e) => e.textContent)).includes("スキップ"));
  check("まだ再生していない", await a.page.$eval("#opening-overlay", (e) => !e.classList.contains("op-playing")));
  check("COCOMI のマーク（SVG）がある", !!(await a.page.$("#op-start svg")));
  check("タップする前は AudioContext を作っていない（自動再生しない）", await a.page.evaluate(() => !window.__cocomiOpeningAudio));
  check("画面が横にはみ出さない（390px）", await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (SHOT) { await wait(900); await a.page.screenshot({ path: SHOT }); console.log("  shot " + SHOT); }

  // 2) タップ → AudioContext running → アプリに着く
  await a.page.click("#op-start");
  await playing(a.page);
  await wait(500);
  const st = await a.page.evaluate(() => { const x = window.__cocomiOpeningAudio; return { has: !!x, state: x && x.state && x.state() }; });
  check("タップのあと AudioContext は running（" + JSON.stringify(st) + "）", st.has && st.state === "running");
  await a.page.click("#op-skip");
  await gone(a.page);
  check("スキップするとオープニングが消えてアプリに着く", await reached(a.page));
  check("音ありのときの記憶は「あり」（off ではない）", await a.page.evaluate((k) => localStorage.getItem(k) !== "off", CFG.soundKey));

  // 3) せってい: 切替 → もう一度見る
  await CFG.openSettings(a.page);
  await a.page.waitForSelector("#opSoundToggle", { visible: true, timeout: 8000 });
  check("せっていに「🔊 音あり」の切替がある", (await a.page.$eval("#opSoundToggle", (e) => e.textContent)).includes("音あり"));
  await a.page.click("#opSoundToggle");
  check("切替で「音なし」を記憶する（" + CFG.soundKey + "=off）", await a.page.evaluate((k) => localStorage.getItem(k) === "off", CFG.soundKey));
  check("切替のボタンが「🔇 音なし」に変わる", (await a.page.$eval("#opSoundToggle", (e) => e.textContent)).includes("音なし"));
  await a.page.click("#opSoundToggle");
  check("もう一度押すと「あり」に戻る", await a.page.evaluate((k) => localStorage.getItem(k) === "on", CFG.soundKey));
  await a.page.click("#opSoundReplay");
  await a.page.waitForSelector("#op-start", { timeout: 6000 });
  check("「もう一度見る」ではじめの画面が出る", true);
  await a.page.click("#op-start");
  await playing(a.page);
  await wait(400);
  check("もう一度見るでも AudioContext は running", await a.page.evaluate(() => !!(window.__cocomiOpeningAudio && window.__cocomiOpeningAudio.state() === "running")));
  await a.page.click("#op-skip");
  await gone(a.page);
  check("もう一度見たあとアプリに戻る", await reached(a.page));
  await a.ctx.close();

  // 4) 音なしではじめる（新しいブラウザ）
  const b = await openPage(browser);
  await b.page.waitForSelector("#op-alt", { timeout: 10000 });
  await b.page.click("#op-alt");
  await playing(b.page);
  const m = await b.page.evaluate((k) => ({ pref: localStorage.getItem(k), hasAudio: !!window.__cocomiOpeningAudio }), CFG.soundKey);
  check("音なしのとき記憶は off", m.pref === "off", JSON.stringify(m));
  check("音なしのときは AudioContext を作らない", !m.hasAudio);
  await b.page.click("#op-skip");
  await gone(b.page);
  check("音なしでもアプリに着く", await reached(b.page));
  // 5) 前回「音なし」→ 次の起動でも、はじめの画面は出る
  await b.page.goto(BASE, { waitUntil: "domcontentloaded" });
  await b.page.waitForSelector("#op-start", { timeout: 10000 });
  check("前回「音なし」でも、はじめの画面は出る（音なしの案内）", (await b.page.$eval("#op-start-label", (e) => e.textContent)).includes("音なし"));
  check("すみは「音ありではじめる」", (await b.page.$eval("#op-alt", (e) => e.textContent)).includes("音ありではじめる"));
  await b.page.click("#op-skip");
  await gone(b.page);
  check("スキップでアプリに着く", await reached(b.page));
  await b.ctx.close();

  // 6) 動きを減らす
  const c = await openPage(browser, { reduced: true });
  await c.page.waitForSelector("#op-start", { timeout: 10000 });
  await c.page.click("#op-start");
  await playing(c.page);
  await gone(c.page, 9000);
  check("動きを減らす設定でも、止まった画面のあとアプリに着く", await reached(c.page));
  await c.ctx.close();

  await browser.close();
  server.close();
  check("コンソールエラー・ページエラーなし", errors.length === 0, errors.slice(0, 4).join(" | "));
  if (failures.length) { console.log("\nFAILED " + failures.length); failures.forEach((f) => console.log(" - " + f)); process.exit(1); }
  console.log("\nALL PASSED");
})().catch((e) => { console.error(e); process.exit(2); });
