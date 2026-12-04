const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('ヘッダーに COCOMI WORKS SERIES があり、アプリ名は変えていない', () => {
    const html = read('index.html');
    const header = html.slice(html.indexOf('<header class="app-header">'), html.indexOf('</header>') + 9);
    assert.match(header, /aria-label="COCOMI WORKS SERIES"/);
    assert.match(header, /COCOMI WORKS<span class="mg-series-sub">SERIES<\/span>/);
    assert.match(header, /<h1 class="app-title">CULOchan<span class="accent">業務<\/span>Pro<\/h1>/);
    assert.match(html, /<title>CULOchan業務Pro<\/title>/);
    assert.doesNotMatch(header, /COCOMI業務Pro/);
});

test('シリーズ名の字間は他アプリと同じ（ヘッダー用の色だけ別）', () => {
    const css = read('styles/workflow.css');
    assert.match(css, /\.app-header \.mg-series[^}]*letter-spacing:\s*\.16em/);
    assert.match(css, /\.app-header \.mg-series-sub[^}]*letter-spacing:\s*\.18em/);
    assert.match(css, /\.brand-text \{[^}]*flex:\s*0 1 auto/);
});

test('お試し版のSWキャッシュ名を進め、本番パスの番号は変えていない', () => {
    const sw = read('sw.js');
    assert.match(sw, /CACHE_PREFIX \+ \(IS_STAGING \? 'v128' : 'v82'\)/);
});
