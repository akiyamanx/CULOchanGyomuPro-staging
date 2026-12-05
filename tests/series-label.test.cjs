const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('ヘッダーとタイトルは COCOMI業務Pro（Cマークとシリーズ名は残す）', () => {
    const html = read('index.html');
    const header = html.slice(html.indexOf('<header class="app-header">'), html.indexOf('</header>') + 9);
    assert.match(header, /aria-label="COCOMI WORKS SERIES"/);
    assert.match(header, /COCOMI WORKS<span class="mg-series-sub">SERIES<\/span>/);
    assert.match(header, /class="brand-mark" aria-hidden="true">C</);
    assert.match(header, /<h1 class="app-title">COCOMI<span class="accent">業務<\/span>Pro<\/h1>/);
    assert.match(html, /<title>COCOMI業務Pro<\/title>/);
    assert.match(html, /<meta name="apple-mobile-web-app-title" content="COCOMI業務\(お試し\)">/);
    assert.doesNotMatch(html, /<title>CULOchan業務Pro<\/title>/);
    assert.doesNotMatch(header, /CULOchan/);
});

test('お試し版のマニフェストは表示名だけ変え、開始URLは変えていない', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.equal(m.name, 'COCOMI業務Pro（お試し）');
    assert.equal(m.short_name, 'COCOMI業務(お試し)');
    assert.equal(m.start_url, './index.html');
    assert.equal(m.id, undefined);
    assert.equal(m.scope, undefined);
});

test('シリーズ名の字間は他アプリと同じ（ヘッダー用の色だけ別）', () => {
    const css = read('styles/workflow.css');
    assert.match(css, /\.app-header \.mg-series[^}]*letter-spacing:\s*\.16em/);
    assert.match(css, /\.app-header \.mg-series-sub[^}]*letter-spacing:\s*\.18em/);
    assert.match(css, /\.brand-text \{[^}]*flex:\s*0 1 auto/);
});

test('お試し版のSWキャッシュ名を進め、本番パスの番号は変えていない', () => {
    const sw = read('sw.js');
    assert.match(sw, /CACHE_PREFIX \+ \(IS_STAGING \? 'v130' : 'v82'\)/);
});
