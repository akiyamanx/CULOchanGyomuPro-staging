// Run with CHROMIUM_BIN=/usr/bin/chromium and optional ORIGINALS_PACK_TEST_FILE.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const prefix = '/CULOchanGyomuPro-staging/';
const mimes = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.json':'application/json', '.png':'image/png' };
const server = http.createServer((req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const file = path.resolve(root, url.pathname.slice(prefix.length) || 'index.html');
    if (!url.pathname.startsWith(prefix) || !file.startsWith(root + '/') ||
        !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.setHeader('content-type',mimes[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
});
const pdf = Buffer.from('%PDF-1.4\n%%EOF\n'); // Only for storage tests. Use the optional private pack for real originals.
const keys = ['hw','acwith','ar'];
const expected = process.env.ORIGINALS_PACK_TEST_FILE ?
    JSON.parse(fs.readFileSync(process.env.ORIGINALS_PACK_TEST_FILE,'utf8')) :
    { type:'gyomupro-blank-work-slips', version:1, forms:keys.map(id => ({id, name:id+'.pdf', pdf:pdf.toString('base64')})) };
function file(value) { return { name:'originals.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(value)) }; }

(async () => {
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_BIN || undefined,args:['--no-sandbox'] });
    try {
        const ctx = await browser.newContext({viewport:{width:360,height:800},acceptDownloads:true});
        const page = await ctx.newPage();
        await ctx.route('**/*',route => {
            if (route.request().url().startsWith(base) && route.request().url().includes('/opening.js')) return route.fulfill({body:'',contentType:'application/javascript'});
            return route.request().url().startsWith(base) ? route.continue() : route.abort();
        });
        await page.goto(base + prefix + '?v=140');
        await page.waitForFunction(() => !document.body.inert);
        await page.locator('[data-tab=originals]').click();
        assert.equal(await page.locator('#tab-originals h2').innerText(),'伝票原本');
        assert.equal(await page.locator('[data-tab=originals]').getAttribute('aria-current'),'page');
        await page.locator('#originalsPack').setInputFiles(file({...expected, forms:[expected.forms[0],expected.forms[0],expected.forms[2]]}));
        await page.waitForFunction(() => document.querySelector('#originalsStatus').classList.contains('original-error'));
        assert.equal(await page.locator('.original-state').filter({hasText:'未登録'}).count(), 3);
        await page.locator('#originalsPack').setInputFiles(file(expected));
        await page.waitForFunction(() => document.querySelector('#originalsStatus').textContent.includes('原本3枚'));
        await page.reload();
        await page.waitForFunction(() => !document.body.inert);
        await page.locator('[data-tab=originals]').click();
        await page.locator('.original-open:visible').last().waitFor();
        for (const doc of expected.forms) {
            const row=page.locator('[data-form='+doc.id+']');
            const info=await row.locator('.original-open').evaluate(async a => {
                const result=await fetch(a.href);
                const bytes=new Uint8Array(await result.arrayBuffer());
                return {type:result.headers.get('content-type'), bytes:Array.from(bytes)};
            });
            assert.equal(info.type,'application/pdf');
            assert.deepEqual(Buffer.from(info.bytes),Buffer.from(doc.pdf,'base64'));
            assert.equal(await row.locator('.original-state').innerText(),doc.name);
        }
        const [download] = await Promise.all([
            page.waitForEvent('download'), page.locator('[data-form=hw] [download]').click()
        ]);
        assert.equal(download.suggestedFilename(),expected.forms[0].name);
        assert.deepEqual(fs.readFileSync(await download.path()),Buffer.from(expected.forms[0].pdf,'base64'));
        page.once('dialog', dialog => dialog.dismiss());
        await page.locator('[data-original-id=ar]').setInputFiles({name:'replace.pdf',mimeType:'application/pdf',buffer:pdf});
        await page.waitForFunction(() => document.querySelector('#originalsStatus').textContent.includes('取り消し'));
        assert.equal(await page.locator('[data-form=ar] .original-state').innerText(),expected.forms[2].name);
        assert.deepEqual(await page.evaluate(async()=> (await indexedDB.databases()).map(x=>x.name).filter(n=>n.includes('blank-work-slips'))),['stg-gyomupro-blank-work-slips']);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
        await page.setViewportSize({width:1280,height:900});
        await page.locator('[data-tab=map]').click();
        await page.locator('[data-tab=originals]').click();
        await page.locator('[data-form=ar] .original-open').waitFor();
        console.log('原本置き場: mobile/desktop navigation, rejected bad pack, three-file registration, reload, exact PDF bytes, download, cancel replace, staging-only storage passed');
    } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error);server.close();process.exitCode=1; });
