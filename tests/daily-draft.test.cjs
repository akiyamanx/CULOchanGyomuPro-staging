const {test}=require('node:test'),a=require('node:assert/strict'), Daily=require('../expense/daily-draft');
const workDate='2026-03-04', other='2026-03-05', x='a'.repeat(64),y='b'.repeat(64),z='c'.repeat(64);
const fixture=()=>({id:'discard',rows:[{date:workDate,distance:'127',highway:'1720'}],parkingReceipts:{items:[],pageSize:6}, etcEvidence:{records:[],days:{},selectedDate:other}, password:'exclude',dailyAccount:'exclude',createdAt:11,updatedAt:12});
test('daily save keeps charges and uses the travel date, not submit date or status time',async()=>{
 const d=Daily.start({...fixture(),submitDate:other,date:'something'},'waiting');
 a.equal(d.id,'daily_2026-03-04');a.equal(d.etcEvidence.selectedDate,workDate);
 const p=await Daily.encode(d,''), resumed=await Daily.decode(p.blob,p);
 a.deepEqual(resumed.rows,[{date:workDate,distance:'127',highway:'1720'}]);
 a.equal(resumed.submitDate,other);a.equal(resumed.parkingStatus,'waiting');
 a.equal(resumed.password,undefined);a.equal(resumed.dailyAccount,undefined);a.equal(resumed.updatedAt,undefined);
 a.equal(await Daily.signature(d),await Daily.signature({...d,date:'new timestamp',updatedAt:44}));
 await a.rejects(Daily.decode(new Blob(['{}']),p),/一致しません/);
});
test('reject mixed dates, absent date, unsafe images, unrelated receipts and prototype keys',()=>{
 a.throws(()=>Daily.start({...fixture(),rows:[...fixture().rows,{date:other}]},'ready'),/明細1行/);
 a.throws(()=>Daily.start({...fixture(),rows:[{date:'2026-02-30'}]},'ready'),/明細1行/);
 const d=Daily.start(fixture(),'waiting');
 a.throws(()=>Daily.compact({...d,parkingReceipts:{items:[{date:other}]}}),/同じ作業日/);
 a.throws(()=>Daily.compact({...d,parkingReceipts:{items:[{date:workDate,imageDataUrl:'data:image/svg+xml;base64,AAA='}]}}),/対応する/);
 d.rows[0].parkingImports=JSON.parse('{"__proto__":{}}');
 a.throws(()=>Daily.compact(d),/使用できない/);
});
test('identical retry is deduped; missing parent or concurrent sibling fails closed',()=>{
 const root={date:workDate,hash:x,base:''}, next={date:workDate,hash:y,base:x}, fork={date:workDate,hash:z,base:x};
 a.equal(Daily.groups([next,root,{...root,id:'retry'}])[0].head.hash,y);
 a.equal(Daily.groups([next])[0].head,null);
 a.equal(Daily.groups([root,next,fork])[0].head,null);
 a.equal(Daily.groups([root,next,{...fork,base:''}])[0].head,null);
 a.equal(Daily.groups([root,next,{...fork,base:z}])[0].head,null);
});

test('preserves itemized highway fares locally, in Drive, and when releasing a hold',async()=>{
 const Highway=require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../expense/expense-manager.js'),'utf8')+'\n;HighwayReview');
 for(const highway of ['640,450,640','640、 450，640']) {
    const row={...fixture().rows[0],highway,highwayCount:'3'};
    const byDay=(row)=>Daily.start({...fixture(),rows:[row]},'waiting');
    const d=byDay(row);
    a.equal(Daily.compact(d).rows[0].highway,highway);
    const encoded=await Daily.encode(d,'');
    a.deepEqual((await Daily.decode(encoded.blob,encoded)).rows[0],row);
    const held=byDay(Highway.pack({...row,highwayReview:{status:'hold'}}));
    const heldEncoded=await Daily.encode(held,'');
    const fromDrive=Highway.unpack((await Daily.decode(heldEncoded.blob,heldEncoded)).rows[0]);
    a.equal(fromDrive.highway,highway);
    fromDrive.highwayReview.status='claim';
    a.equal(Daily.compact(byDay(Highway.pack(fromDrive))).rows[0].highway,highway);
 }
 for(const highway of ['640,','640,,450','640,値引き','640,-450','640,450.5']) {
    a.throws(()=>Daily.compact(Daily.start({...fixture(),rows:[{date:workDate,highway}]},'waiting')),/距離・料金/);
 }
});
