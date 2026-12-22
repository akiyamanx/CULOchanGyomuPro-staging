const test=require('node:test');
const assert=require('node:assert/strict');
const {pullDisposition}=require('../expense/daily-draft.js');

const base='base', head={content:'new',status:'waiting'};
const versions=new Map([[base,{content:'old',status:'waiting'}]]);
const local={dailyDirty:true,dailyBase:base,parkingStatus:'waiting'};
test('a needless re-save of the verified previous Drive version is not a conflict',()=>{
    assert.equal(pullDisposition(local,'old',head,versions),'normal');
});
test('local edits, unknown base or local trash require deliberate review, never silent replacement',()=>{
    assert.equal(pullDisposition(local,'different',head,versions),'compare');
    assert.equal(pullDisposition({...local,dailyBase:''},'old',head,versions),'compare');
    assert.equal(pullDisposition({...local,dailyTrashed:true},'old',head,versions),'blocked');
});
test('cloud deletion never becomes a forced replacement; identical data need no backup',()=>{
    assert.equal(pullDisposition(local,'different',{...head,status:'trash'},versions),'blocked');
    assert.equal(pullDisposition(local,'new',head,versions),'normal');
    assert.equal(pullDisposition(null,null,head,versions),'normal');
});
