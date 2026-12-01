const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../expense/etc-proof-sync.js'),'utf8');
function node(kind){
 return {kind,children:[],textContent:'',files:[],value:'',append(...nodes){this.children.push(...nodes);},appendChild(n){this.append(n);},
 replaceChildren(){this.children=[];},setAttribute(){},insertBefore(n){this.append(n);}};
}
const find=(root,pred)=>pred(root)?root:root.children.map(n=>find(n,pred)).find(Boolean);
function fixture(staging=true){
 const root=node('fieldset'), date=node('div'), toolbar=node('div'); date.closest=()=>toolbar;root.append(toolbar);
 let session={connected:true,email:'demo@example.test',session:1}, approve=true;
 const events=[], saved=[];
 const proofs=[{id:'one',date:'2026-11-02'},{id:'two',date:'2026-11-03'}], mock=new Blob(['%PDF-1.7\n%%EOF'],{type:'application/pdf'});
 const item={first:'2026-11-02',last:'2026-11-03',count:2,key:'mock'};
 const ctx=vm.createContext({document:{createElement:node,getElementById:id=>id==='etcControls'?root:date},
 AppProfile:{staging,channel:staging?'gyomupro-staging':'gyomupro-main'},
 DriveTransfer:{prepare:async()=>{},state:()=>session},
 EtcProofDrive:{open:()=>({
   put:async file=>{saved.push(file.name);return {reused:false};},list:async()=>[item],read:async()=>mock
 })},
 EtcPdfReader:{read:async file=>{if(file.name==='monthly-list.pdf')throw Error('利用明細一覧は対象外');return proofs;}},
 File,AbortController,confirm:prompt=>{events.push(prompt);return approve;}});
 vm.runInContext(source+`\nEtcProofSync.mount({run:async f=>f(),importFile:async records=>records.length});`,ctx);
 return {root,ctx,events,saved,find:pred=>find(root,pred),switchAccount:()=>{session={...session,session:2,email:'other@example.test'};},
  approve:value=>{approve=value;},pdf:name=>new File([mock],name,{type:'application/pdf'})};
}
test('preview upload requires confirmation, skips unsupported files, and imports valid originals',async()=>{
 const f=fixture();const input=f.find(n=>n.id==='etcProofFiles');
 const save=f.find(n=>n.textContent==='選んだPDFをDriveに保存'), status=f.find(n=>n.id==='etcProofSyncStatus');
 input.files=[f.pdf('proof-nov.pdf'),f.pdf('monthly-list.pdf')];f.approve(false);
 await save.onclick();assert.equal(f.saved.length,0);
 f.approve(true);await save.onclick();assert.deepEqual(f.saved,['proof-nov.pdf']);
 assert.match(f.events.at(-1),/demo@example.test/);assert.match(status.textContent,/新規 1.*端末：新規 2件.*一覧は対象外/);
});
test('lists archives, shows chosen month, loads original for separate device, and blocks a switched account',async()=>{
 const f=fixture(), status=f.find(n=>n.id==='etcProofSyncStatus'), month=f.find(n=>n.id==='etcProofMonth');
 await f.find(n=>n.textContent==='Driveの証明書を探す').onclick();
 month.value='2026-12';month.onchange();assert.ok(f.find(n=>n.textContent==='該当する証明書はありません。'));
 month.value='2026-11';month.onchange();const receive=f.find(n=>n.textContent==='取り込んで日別に確認');
 await receive.onclick();assert.match(status.textContent,/2件を追加/);
 f.switchAccount();await receive.onclick();assert.match(status.textContent,/接続先が変わりました/);
});
test('no ETC archive controls mount on production, and draft hides controls',()=>{
 assert.equal(fixture(false).find(n=>n.id==='etcProofSync'),undefined);
 const f=fixture(),details=f.find(n=>n.id==='etcProofSync');vm.runInContext('EtcProofSync.setLive(false)',f.ctx);
 assert.equal(details.hidden,true);
});
