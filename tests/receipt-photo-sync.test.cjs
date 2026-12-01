const assert=require('node:assert/strict'), test=require('node:test');
const S=require('../expense/receipt-photo-sync.js');
const img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=';
const draft={id:'draft_test',createdAt:100,updatedAt:200,destCompany:'試験用',rows:[{date:'2026-12-01',parking:'660'}],parkingReceipts:{pageSize:6,items:[{id:'photo1',date:'2026-12-01',amount:660,visitCompany:'試験用',machineName:'DP-400',purpose:'点検',imageDataUrl:img,originalImageDataUrl:img}]}};
function store(){
 const files=new Map();
 return {files,write:async(k,b)=>{ if(!files.has(k))files.set(k,b); },read:async k=>{ if(!files.has(k))throw Error('写真の同期待ち');return files.get(k); }};
}
test('二端末で再送・再受信しても同じ明細と画像、元画像はアップロードしない',async()=>{
 const db=store(), first=await S.send(draft,db), second=await S.send(draft,db);
 assert.deepEqual(first,second);assert.equal(db.files.size,2);
 const [a,b]=await Promise.all([S.receive(first,db),S.receive(first,db)]);
 assert.deepEqual(a,b);assert.equal(a.rows[0].parking,'660');
 assert.equal(a.parkingReceipts.items[0].imageDataUrl,img);
 assert.equal(a.parkingReceipts.items[0].originalImageDataUrl,undefined);
});
test('写真がない又は違う場合は明細を返さない',async()=>{
 const db=store(), ref=await S.send(draft,db), id=[...db.files.keys()].find(x=>x.startsWith('photo-'));
 db.files.delete(id); await assert.rejects(S.receive(ref,db),/同期待ち/);
 db.files.set(id,new Blob(['incorrect'],{type:'image/png'}));await assert.rejects(S.receive(ref,db),/一致しません/);
});
test('ETCを含む下書きや外部URLは送信前に拒否する',async()=>{
 const db=store(); await assert.rejects(S.send({...draft,rows:[{date:'2026-12-01',highway:100}]},db),/駐車場だけ/);
 await assert.rejects(S.send({...draft,parkingReceipts:{items:[{...draft.parkingReceipts.items[0],imageDataUrl:'https://example.com/test.png'}]}},db),/画像/);assert.equal(db.files.size,0);
});
