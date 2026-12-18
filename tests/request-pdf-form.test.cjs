const test = require('node:test');
const assert = require('node:assert/strict');
const Parser = require('../map/request-parser');
const fx = require('./fixtures/pdf-form-text.cjs');

// 実際のPDF業務依頼書(「顧客名」「所在地」見出し・■チェック欄)の形を架空データで再現する。
test('PDF業務依頼書: 顧客名・所在地・電話・型式・台数を読み、「様」と郵便番号は除く', () => {
    const [item] = Parser.parsePdfText(fx.embedded(fx.work.filterIrregular),'依頼書.pdf · 1ページ');
    assert.equal(item.company,'架空商事(株) テスト店');
    assert.equal(item.address,'東京都架空区試験1-2-3');
    assert.equal(item.phone,'000-0000-0000');
    assert.equal(item.equipType,'XX-00ZZ0');
    assert.equal(item.unitCount,1);
    assert.equal(item.branch,'架空SS');
});
test('PDF業務依頼書: ■の付いた作業だけを作業内容にし、ポンプ有無・住居形態などの■は無視する', () => {
    const purposeOf = work => Parser.parsePdfText(fx.embedded(work),'依頼書.pdf · 1ページ')[0].purpose;
    assert.equal(purposeOf(fx.work.filterIrregular),'メンテナンス');
    assert.equal(purposeOf(fx.work.install),'本体設置');
    assert.equal(purposeOf(fx.work.repair),'修理');
});
test('PDF業務依頼書: 依頼日・受付日・最終訪問日を訪問予定日にしない', () => {
    const [item] = Parser.parsePdfText(fx.embedded(fx.work.repair),'依頼書.pdf · 1ページ');
    assert.equal(item.appoDate,'');
    assert.equal(item.workDateText,'');
});
test('PDF業務依頼書: 台数が2台以上ならそのまま読む', () => {
    const [item] = Parser.parsePdfText(fx.embedded(fx.work.install,{units:3}),'依頼書.pdf · 1ページ');
    assert.equal(item.unitCount,3);
});
test('OCR結果(チェック記号なし・文字間に空白)でも会社名・住所・電話を読み、作業内容を推測で埋めない', () => {
    const [item] = Parser.parsePdfText(fx.ocr,'依頼書.pdf · 1ページ');
    assert.equal(item.company,'架空商事(株) テスト店');
    assert.equal(item.address,'東京都架空区試験1-2-3');
    assert.equal(item.phone,'000-0000-0000');
    assert.equal(item.purpose,'');
    assert.ok(item.warnings.some(w => /作業内容/.test(w)),'作業内容を確認するよう警告する');
});
test('OCR結果でチェック欄を読めないときだけ、ファイル名の（修理）等を手掛かりにし、その旨を警告する', () => {
    const [item] = Parser.parsePdfText(fx.ocr,'業務依頼書_架空商事（修理）_2026.10.21.pdf · 1ページ');
    assert.equal(item.purpose,'修理');
    assert.ok(item.warnings.some(w => /ファイル名/.test(w)));
    // チェック欄が読めた場合はファイル名より■を優先する。
    const [checked] = Parser.parsePdfText(fx.embedded(fx.work.install),'業務依頼書_架空商事（修理）.pdf · 1ページ');
    assert.equal(checked.purpose,'本体設置');
    assert.ok(!checked.warnings.some(w => /ファイル名/.test(w)));
});
test('PDF業務依頼書: 何も■が付いていない場合は作業内容を空にして警告する', () => {
    const [item] = Parser.parsePdfText(fx.embedded(fx.work.none),'依頼書.pdf · 1ページ');
    assert.equal(item.purpose,'');
    assert.ok(item.warnings.some(w => /作業内容/.test(w)));
});
test('従来の設置業務依頼書(設置先名・設置先住所)の読み取りは変わらない', () => {
    const [item] = Parser.parsePdfText('設置業務依頼書\n設置先名 架空会社C 設置先担当者 試験\n設置先住所 〒100-0001 東京都架空区9-9 TEL 000-0000-0000\n本体種類 試験機 数量 1\n管理No TEST9\n設置日 2026/11/05 10:00','設置.pdf · 1ページ');
    assert.equal(item.company,'架空会社C');
    assert.equal(item.address,'東京都架空区9-9');
    assert.equal(item.purpose,'本体設置');
    assert.equal(item.appoDate,'2026-11-05T10:00');
});
test('PDF業務依頼書: 特記事項を備考へ残し、住所・電話などの個人情報を警告文に出さない', () => {
    const [item] = Parser.parsePdfText(fx.embedded(fx.work.repair),'依頼書.pdf · 1ページ');
    assert.match(item.note,/架空の注意書き/);
    assert.ok(item.warnings.every(w => !/架空商事|試験1-2-3|000-0000/.test(w)));
});

test('スキャンOCR(〒なし・所在地行は電話だけ)でも住所・電話・特記事項を読む。電話を住所にしない', () => {
    const [item] = Parser.parsePdfText(fx.ocrScan, '業務依頼書_架空商事.pdf · 1ページ');
    assert.equal(item.company, '架空商事(株) テスト店');
    assert.equal(item.address, '東京都架空区試験1-2-3');
    assert.equal(item.phone, '000-0000-0000');
    assert.equal(item.equipType, 'XX-00ZZ0');
    assert.ok(!/000-0000/.test(item.address));
    assert.match(item.note, /架空の注意書き/);
    assert.equal(item.purpose, '');
});
test('スキャンOCRでチェック欄が口に化けても、ファイル名の（修理）から作業内容を推定する', () => {
    const [item] = Parser.parsePdfText(fx.ocrScan, '業務依頼書_架空商事（修理）_2026.10.21.pdf · 1ページ');
    assert.equal(item.purpose, '修理');
    assert.ok(item.warnings.some(w => /ファイル名/.test(w)));
});

const multipleSites = (rows, total = 3) => [
    'MFD>JRO 業務 依頼 書',
    '依頼日 2026/12/14',
    '口修理 還現地調査',
    '顧客名　株式会社架空レンタル',
    ...rows,
    `架空レンタル ${total}店舗の現地調査をお願い致します。`,
    '先方へ候補日を3日ほど提示したいため、現調可能日の確認をお願い致します。',
    '特記事項',
    '受付年月日',
    '連絡先 / 東京都架空市別住所1-2-3'
].join('\n');
const multiRows = [
    '・南駅前店/千葉県架空市南中央東1-8-7',
    '所在地　・中央通り店/千葉県架空市中央2－13－25',
    '・ 北駅前店/千葉県架空市北町２-７-２１'
];
test('同じ依頼書の住所欄に縦並びの3店舗は、1店舗ずつ日程未定で返す', () => {
    const items = Parser.parsePdfText(multipleSites(multiRows), '業務依頼書_架空（現調3店舗）.pdf · 1ページ');
    assert.deepEqual(items.map(({company,address,purpose,appoDate}) => [company,address,purpose,appoDate]), [
        ['株式会社架空レンタル 南駅前店','千葉県架空市南中央東1-8-7','その他',''],
        ['株式会社架空レンタル 中央通り店','千葉県架空市中央2-13-25','その他',''],
        ['株式会社架空レンタル 北駅前店','千葉県架空市北町2-7-21','その他','']
    ]);
    assert.ok(items.every(x => x.note.includes('現地調査')));
});
test('一部の住所が読めないときは黙って省かず、確認用の空欄にする', () => {
    const items = Parser.parsePdfText(multipleSites(multiRows.slice(0,2)), '業務依頼書_架空（現調3店舗）.pdf · 1ページ');
    assert.equal(items.length,3);
    assert.equal(items[2].address,'');
    assert.match(items[2].warnings.join(' '),/2.*3|3.*2/);
});
test('旧取り込みの本社名だけの同一住所は登録済みとして扱い、別店舗は一致しない', () => {
    const [,central] = Parser.parsePdfText(multipleSites(multiRows), '業務依頼書.pdf · 1ページ');
    assert.equal(Parser.sameListedSite(central,{company:'株式会社架空レンタル',address:'・中央通り店/千葉県架空市中央2－13－25',purpose:'その他',appoDate:'2026-12-23T10:00'}),true);
    assert.equal(Parser.sameListedSite(central,{company:'株式会社架空レンタル',address:'千葉県架空市北町2-7-21',purpose:'その他'}),false);
    assert.equal(Parser.sameListedSite(central,{company:'別会社',address:central.address,purpose:'その他'}),false);
});
