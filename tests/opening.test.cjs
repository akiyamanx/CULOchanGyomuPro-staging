// 起動オープニング(COCOMI CORE)の約束を、ファイルの中身で確かめる。node --test tests/opening.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');

test('オープニング一式は外部通信なし・Canvas 2D・音はタップのあとだけ（自動再生しない）', () => {
    const files = ['opening.js', 'opening-scene.js', 'opening-audio.js', 'opening.css'];
    for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
    // SVG の名前空間 URL（通信ではない）だけは使う
    assert.doesNotMatch(files.map(read).join('\n').split('http://www.w3.org/2000/svg').join(''), /https?:\/\//);
    assert.match(read('opening-scene.js'), /getContext\('2d'\)/);
    const op = read('opening.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); // コメントを除いた中身
    assert.doesNotMatch(op, /AudioContext/, 'opening.js は AudioContext を直接作らない');
    // 音を作る呼び出しは、タップの処理（play）の中の1か所だけ
    assert.equal((op.match(/CocomiOpeningAudio\.create\(/g) || []).length, 1);
    assert.ok(op.indexOf('CocomiOpeningAudio.create(') > op.indexOf('function play('));
    assert.ok(op.indexOf('CocomiOpeningAudio.create(') < op.indexOf('function onResize('));
});

test('音あり/なしの記憶: アプリ専用のキーで、お試し版は _stg 付き。バックアップ(許可リスト)・AppStorage には入れない', () => {
    const BackupFormat = require('../shared/backup-format.js');
    for (const key of ['gyomupro.opening.sound', 'gyomupro.opening.sound_stg']) assert.equal(BackupFormat.allowedKey(key), false, key);
    assert.match(html, /keyFor\('gyomupro'\)/);
    assert.match(read('opening.js'), /\.opening\.sound['"] \+ \(staging \? '_stg' : ''\)/);
    assert.match(html, /data-opening-settings="gyomupro"/);
    assert.match(html, /data-settings-category="opening"/);
});

test('index.html: scene→audio→opening の順に読み、body が inert の間も押せるよう html に重ねる', () => {
    const a = html.indexOf('opening-scene.js'), b = html.indexOf('opening-audio.js'), c = html.indexOf('opening.js');
    assert.ok(a > 0 && a < b && b < c);
    assert.match(html, /start\(\{ parent: document\.documentElement, soundKey: /);
    assert.match(html, /<body inert>\s*<script>/);
});

test('起動エラーの表示(storageStartup)を隠さない: 文言が変わったらオープニングを閉じる', () => {
    assert.match(html, /getElementById\('storageStartup'\)/);
    assert.match(html, /MutationObserver/);
    assert.match(html, /ctl\.skip\(\)/);
    assert.match(read('opening.css'), /z-index:100000/);
});

test('起動処理(BackupStore.start→ready→init)・OAuth・Gmail取り込みの呼び出しは変えていない', () => {
    for (const s of ['await BackupStore.start()', "new Event('app:storage-ready')", 'document.body.inert = false', 'RequestImport.init()', 'MailBoxUI.init()']) {
        assert.ok(html.includes(s), s);
    }
    const hook = html.slice(html.indexOf('<body inert>'), html.indexOf('<div id="migrationNotice"'));
    assert.doesNotMatch(hook, /location\.|history\.|localStorage|AppStorage|indexedDB|fetch\(/);
});

test('SW: オープニング一式を控えに入れ、お試し版の版を v131 に進めた（本番 v82 は触らない）', () => {
    const sw = read('sw.js');
    for (const f of ['./opening.css', './opening.js', './opening-scene.js', './opening-audio.js']) assert.ok(sw.includes("'" + f + "'"), f);
    assert.match(sw, /CACHE_PREFIX \+ \(IS_STAGING \? 'v131' : 'v82'\)/);
});

test('印刷ではオープニングを出さない', () => {
    assert.match(read('opening.css'), /@media print\{#opening-overlay\{display:none!important\}\}/);
});
