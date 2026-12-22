const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8');
test('request import and calendar separate sources and save states',()=>{
 const html=read('index.html'), calendar=read('map/ui-actions.js');
 assert.match(html,/<summary[^>]*>依頼を取り込む<\/summary>/);
 assert.match(html,/メールから依頼を取り込む/);
 assert.match(html,/ファイルから依頼を取り込む/);
 assert.match(calendar,/業務プロに保存済み/);
 assert.match(calendar,/Google側ではまだ保存されていません/);
});
test('completion selects finished items, not omissions',()=>{
 const html=read('index.html'),map=read('map/map-core.js');
 assert.match(html,/作業が終わった機体を選んでください/);
 assert.match(map,/check.checked=row.id===c.id/);
 assert.match(map,/input:not\(:checked\)/);
 assert.match(map,/if\(!checks.some\(x=>x.checked\)\)return/);
});
test('one dated entry point with contextual editing and saved preview',()=>{
 const html=read('index.html'), ui=read('expense/daily-draft-ui.js');
 assert.match(html,/作業日から精算を始める/);
 assert.match(ui,/この日の精算を進める/);
 assert.match(ui,/距離・駐車場・ETC.*保存済み/);
 assert.match(ui,/ExpensePdf.openSavedPacket/);
 assert.match(ui,/selectDay\(date\)/);
 assert.match(ui,/openParking\(date\)/);
});
