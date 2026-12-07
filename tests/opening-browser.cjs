// 起動オープニングの実機動作(puppeteer-core + Chrome)。NODE_PATH に puppeteer-core、CHROME に Chrome を指定。
// 使うデータはすべて空か架空。外部(Google等)へは認証付きの通信をしない。
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const puppeteer = require('puppeteer-core');
const root = path.resolve(__dirname, '..'), prefix = '/CULOchanGyomuPro-staging/';
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = path.resolve(root, pathname.slice(prefix.length) || 'index.html');
    if (!pathname.startsWith(prefix) || !file.startsWith(root + '/') || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
});
let n = 0; const ok = (name) => console.log('  OK  ' + name);
(async () => {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port + prefix;
    const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome-stable', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
    async function open(opt) {
        opt = opt || {};
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e)));
        await page.setViewport({ width: 412, height: 915 });
        if (opt.reduced) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        if (opt.noCanvas) await page.evaluateOnNewDocument(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t) { return t === '2d' ? null : g.apply(this, arguments); }; });
        await page.evaluateOnNewDocument(() => { window.__ac = 0; ['AudioContext', 'webkitAudioContext'].forEach(k => { const C = window[k]; if (C) window[k] = function () { window.__ac++; return new C(...arguments); }; }); });
        await page.setRequestInterception(true);
        page.on('request', rq => {
            const u = new URL(rq.url());
            if (u.hostname === '127.0.0.1') {
                if (opt.failStart && u.pathname.endsWith('/shared/backup-store.js')) {
                    return rq.respond({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'shared/backup-store.js'), 'utf8') + "\nBackupStore.start = async () => { throw new Error('fake-start-failure'); };" });
                }
                return rq.continue();
            }
            // 外部は取りに行かず空で返す(CDN の有無でテストが揺れないように)。認証付き通信は一切しない
            if (/\.css(\?|$)/.test(u.pathname) || u.hostname.includes('fonts.')) return rq.respond({ status: 200, contentType: 'text/css', body: '' });
            return rq.respond({ status: 200, contentType: 'text/javascript', body: '' });
        });
        return { ctx, page, errs };
    }
    const overlayGone = page => page.waitForFunction(() => !document.getElementById('opening-overlay'), { timeout: 10000 });
    const ready = page => page.waitForFunction(() => document.body.inert === false, { timeout: 15000 });

    // 1) 通常
    {
        const { ctx, page, errs } = await open();
        const redirectLike = '?code=fake-code&state=fake-state#access_token=fake';
        await page.goto(base + 'index.html' + redirectLike, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#opening-overlay', { timeout: 10000 });
        const info = await page.evaluate(() => {
            const o = document.getElementById('opening-overlay');
            return { parentIsHtml: o.parentNode === document.documentElement, label: document.getElementById('op-start-label').textContent, z: getComputedStyle(o).zIndex };
        });
        assert.equal(info.parentIsHtml, true); assert.match(info.label, /タップしてはじめる/);
        ok('起動するとオープニングが html 直下に出て、はじめの画面（タップしてはじめる）がある');
        // 裏の初期化はオープニング中も進み、inert が外れる
        await ready(page);
        const stillOver = await page.evaluate(() => !!document.getElementById('opening-overlay'));
        assert.equal(stillOver, true);
        ok('オープニング中でも裏でアプリの起動が完了する（body の inert が外れ、保存データ確認が終わる）');
        const hdrHidden = await page.evaluate(() => document.getElementById('storageStartup').hidden);
        assert.equal(hdrHidden, true);
        // OAuth戻りのような URL が壊れない
        const url = new URL(page.url());
        assert.equal(url.search, '?code=fake-code&state=fake-state'); assert.equal(url.hash, '#access_token=fake');
        ok('?code=…&state=…#access_token=… 付きで開いても URL を書き換えず起動する');
        assert.equal(await page.evaluate(() => window.__ac), 0);
        ok('タップするまで音(AudioContext)を作らない');
        await page.click('#op-alt');
        await page.waitForFunction(() => document.getElementById('opening-overlay').classList.contains('op-playing'), { timeout: 4000 });
        await page.click('#op-skip');
        await overlayGone(page);
        assert.equal(await page.evaluate(() => window.__ac), 0);
        ok('音なしではじめてスキップでき、音(AudioContext)は作らない');
        const visible = await page.evaluate(() => !!document.querySelector('.app-header') && document.querySelector('.app-header').getBoundingClientRect().height > 0);
        assert.equal(visible, true);
        ok('スキップ後にアプリのヘッダーが見えて操作できる');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#opening-overlay', { timeout: 10000 });
        ok('再読込でも毎回出る');
        await page.keyboard.press('Escape');
        await overlayGone(page);
        ok('Esc でもスキップできる');
        assert.deepEqual(errs, []);
        ok('ページエラーなし');
        await ctx.close();
    }
    // 2) 起動エラーは隠さない
    {
        const { ctx, page } = await open({ failStart: true });
        await page.goto(base + 'index.html', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#opening-overlay', { timeout: 10000 }).catch(() => {});
        await overlayGone(page);
        const msg = await page.evaluate(() => { const b = document.getElementById('storageStartup'); return { text: b.textContent, hidden: b.hidden, inert: document.body.inert }; });
        assert.match(msg.text, /保存データの確認・復旧を完了できません/); assert.equal(msg.hidden, false);
        ok('保存データの起動に失敗したら、オープニングが自動で閉じてエラー文が見える');
        await ctx.close();
    }
    // 3) Canvas 2D 不可
    {
        const { ctx, page } = await open({ noCanvas: true });
        await page.goto(base + 'index.html', { waitUntil: 'domcontentloaded' });
        await ready(page);
        assert.equal(await page.evaluate(() => !!document.getElementById('opening-overlay')), false);
        ok('Canvas 2D が使えなければオープニングなしでそのままアプリへ');
        await ctx.close();
    }
    // 4) reduced-motion
    {
        const { ctx, page } = await open({ reduced: true });
        await page.goto(base + 'index.html', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#op-start', { timeout: 10000 });
        await page.click('#op-alt');
        const t0 = Date.now();
        await overlayGone(page);
        assert.ok(Date.now() - t0 < 5000);
        ok('動きを減らす設定では静止表示のあと自動で進む');
        await ctx.close();
    }
    await browser.close(); server.close();
    console.log('\nALL PASSED');
})().catch(e => { console.error('FAILED', e); try { server.close(); } catch (x) {} process.exit(1); });
