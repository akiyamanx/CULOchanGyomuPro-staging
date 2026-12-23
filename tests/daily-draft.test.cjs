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

test('date correction preserves manual values, resets readiness, and refuses dated evidence',()=>{
 const d=Daily.start({...fixture(),submitDate:workDate,rows:[{...fixture().rows[0],month:'3',day:'4',parking:'600'}]},'ready');
 const {replacement,old}=Daily.correct(d,other,20);
 a.equal(replacement.workDate,other);a.equal(replacement.id,Daily.id(other));
 a.equal(replacement.rows[0].day,'5');a.equal(replacement.rows[0].parking,'600');
 a.equal(replacement.parkingStatus,'waiting');a.equal(replacement.submitDate,workDate);
 a.equal(old.dailyTrashed,true);a.equal(old.dailyCorrectedTo,other);a.equal(d.dailyTrashed,undefined);
 a.throws(()=>Daily.correct(d,workDate,20),/別の作業日/);
 a.throws(()=>Daily.correct({...d,rows:[{...d.rows[0],etcPdfFingerprint:'test'}]},other,20),/証憑/);
});
test('Drive archive state participates in the digest and cannot masquerade as active',async()=>{
 const d=Daily.start(fixture(),'ready');
 const trash={...d,dailyTrashed:true,dailyCorrectedTo:other};
 const p=await Daily.encode(trash,'');
 a.equal(p.status,'trash');a.notEqual(await Daily.signature(d),p.content);
 a.equal((await Daily.decode(p.blob,p)).dailyCorrectedTo,other);
 await a.rejects(Daily.decode(p.blob,{...p,status:'ready'}));
});
test('purge marker has no business payload and only its chain may be truncated',async()=>{
 const d=Daily.start(fixture(),'ready');
 const p=await Daily.encode(Daily.purgeMarker(d.workDate),x);
 a.equal(p.status,'purged');
 a.deepEqual(await Daily.decode(p.blob,p),{id:d.id,workDate:d.workDate,dailyPurged:true});
 a.doesNotMatch(await p.blob.text(),/1720|parkingReceipts|rows/);
 const root={date:workDate,hash:x,base:'',status:'trash'};
 const marker={date:workDate,hash:y,base:x,status:'purged'};
 const next={date:workDate,hash:z,base:y,status:'ready'};
 a.equal(Daily.groups([root,marker])[0].head.hash,y);
 a.equal(Daily.groups([marker,next])[0].head.hash,z);
 a.equal(Daily.groups([next])[0].head,null);
 a.equal(Daily.groups([marker,next,{...root,base:y}])[0].head,null);
});

test('overnight packet round trips through Drive, scopes originals and keeps each daily amount',async()=>{
 const d1='2026-03-24',d2='2026-03-26',outside='2026-03-28';
 const parking={id:'owned-by-source',date:d2,imageDataUrl:'data:image/png;base64,AAAA'};
 const records=[{id:'r1',date:d1,amount:2290,owner:'hq'},{id:'r2',date:d2,amount:2900,owner:'hq'},{id:'unrelated',date:outside,amount:42,owner:'hq'}];
 const input={...fixture(),rows:[{date:d2,gasCost:'450'},{date:d1,gasCost:'777'}],parkingReceipts:{items:[parking]},etcEvidence:{records,days:{},selectedDate:d2}};
 const overnight=Daily.start(input,'ready',true);
 const packet=await Daily.encode(overnight,'');
 const result=await Daily.decode(packet.blob,packet);
 a.deepEqual(result.rows.map(r=>[r.date,r.gasCost]),[[d1,'777'],[d2,'450']]);
 a.deepEqual(result.etcEvidence.records.map(r=>r.id),['r1','r2']);
 a.equal(result.parkingReceipts.items[0].id,parking.id);
 a.equal(result.workDate,d1);a.equal(result.overnight,true);
 a.equal(input.etcEvidence.records.length,3);
 a.throws(()=>Daily.correct(overnight,'2026-03-04',20),/泊まり/);
 a.throws(()=>Daily.start({...input,rows:[{date:d1},{date:outside}]},'waiting',true),/3日/);
 a.throws(()=>Daily.start({...input,rows:[{date:d1},{date:d1}]},'waiting',true),/3日/);
 a.throws(()=>Daily.compact({...result,parkingReceipts:{items:[{...parking,date:outside}]}}),/作業日/);
});

test('Drive round trip preserves route estimate, measured mileage, rule and stored gas cost', async()=>{
 for(const rule of ['fractional-v104','legacy-v103']) {
  const row={date:workDate,distance:'100.6',measuredDistance:'101.234',mileageRule:rule,gasCost:rule==='fractional-v104'?'37':'30'};
  const draft=Daily.start({...fixture(),rows:[row]},'waiting');
  const packet=await Daily.encode(draft,'');
  a.deepEqual((await Daily.decode(packet.blob,packet)).rows,[row]);
 }
});
test('cash toll proof survives Drive round trip without changing already entered tolls',async()=>{
 const receipt={id:'receipt1',date:workDate,road:'架空の有料道路',amount:100,imageDataUrl:'data:image/jpeg;base64,AAAA'};
 const d=Daily.start({...fixture(),cashTollReceipts:[receipt]},'waiting');
 const packed=await Daily.encode(d,''), loaded=await Daily.decode(packed.blob,packed);
 a.deepEqual(loaded.cashTollReceipts,[receipt]);
 a.equal(loaded.rows[0].highway,'1720');
 a.throws(()=>Daily.compact({...loaded,cashTollReceipts:[{...receipt,date:other}]}),/作業日/);
 a.throws(()=>Daily.compact({...loaded,cashTollReceipts:[receipt,receipt]}),/重複/);
 a.throws(()=>Daily.compact({...loaded,cashTollReceipts:[{...receipt,imageDataUrl:'https://example.com/photo'}]}),/画像/);
 a.throws(()=>Daily.correct({...loaded,etcEvidence:null},other,123),/証憑/);
 const old=Daily.start(fixture(),'waiting');
 a.equal(await Daily.signature(old),await Daily.signature({...old,cashTollReceipts:[]}));
});
