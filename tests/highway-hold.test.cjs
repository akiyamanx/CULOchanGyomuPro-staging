const test = require('node:test');
const assert = require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const H=vm.runInNewContext(fs.readFileSync(require.resolve('../expense/expense-manager.js'),'utf8')+'\n;HighwayReview');
const plain=v=>JSON.parse(JSON.stringify(v));
const raw = {date:'2026-11-02', distance:'89', parking:'500', highway:'640,450,640', highwayCount:'3', highwayReview:{status:'hold',reason:'請求条件を確認中'}, etcKeys:['fixture']};

test('保留・対象外は明細・合計用料金と枚数を消すが距離・他の費目は維持',()=>{
  for (const status of ['hold', 'excluded', 'unrecognized']) {
    const r=H.forClaim({...raw,highwayReview:{status,reason:'確認'}});
    assert.equal(r.highway,'');
    assert.equal(r.highwayCount,'');
    assert.equal(r.distance,'89');
    assert.equal(r.parking,'500');
    assert.equal(r.highwayReview,undefined);
  }
  assert.equal(H.forClaim({...raw,highwayReview:{status:'claim'}}).highway,raw.highway);
  assert.equal(H.forClaim({highway:'400'}).highway,'400');
});
test('下書き保存時は旧版が高速代を誤請求しない形式で元の明細を残す',()=>{
  const saved=H.pack(raw);
  assert.equal(saved.highway,'');
  assert.equal(saved.highwayReview.amount,raw.highway);
  assert.deepEqual(plain(H.unpack(saved)),raw);
  assert.deepEqual(saved.etcKeys,['fixture']);
  assert.equal(H.pack({...raw,highwayReview:{status:'claim'}}).highway,raw.highway);
});
test('ETC提出用PDFは同じ日の保留と対象外をガードし、別の日には影響しない',()=>{
  assert.equal(H.dayBlocked([raw],'2026-11-02'),true);
  assert.equal(H.dayBlocked([raw],'2026-11-03'),false);
  assert.equal(H.dayBlocked([{...raw,highwayReview:{status:'claim'}}],'2026-11-02'),false);
  assert.equal(H.dayBlocked([{...raw,highwayReview:{status:'excluded'}}],'2026-11-02'),true);
});
