const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const {webcrypto}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../expense/etc-proof-drive.js'),'utf8');
function fake(){
 const files=[], queries=[];let state={connected:true,email:'demo@example.test',session:'initial'}, corrupt=false;
 const env={AppProfile:{staging:true,channel:'gyomupro-staging'},URLSearchParams,Blob,crypto: webcrypto,DriveTransfer:{state:()=>state,appdataRequest:async(url,opts,parse)=>{
  if(opts.method==='POST'){
   const s=await opts.body.text();const meta=JSON.parse(s.split('\r\n')[3]);const raw=s.split('Content-Type: application/pdf\r\n\r\n')[1].split('\r\n--')[0];
   const blob=new Blob([raw]);const row={...meta,id:'id'+files.length,size:String(blob.size),blob};files.push(row);return parse(new Response(JSON.stringify(row)));
  }
  const match=url.match(/\/files\/(id\d+)\?alt=media/);
  if(match){const blob=files.find(f=>f.id===match[1]).blob;return parse(new Response(corrupt?'x'.repeat(blob.size):blob));}
  const q=new URL(url).searchParams.get('q');queries.push(q); const name=q.match(/name = '([^']+)'/)?.[1];
  return parse(new Response(JSON.stringify({files:files.filter(f=>f.appProperties.app==='CULOTollProofPilot1'&&(!name||f.name===name))})));
 }}};
 vm.createContext(env);const api=vm.runInContext(source+'\nEtcProofDrive',env);
 return {api,env,files,queries,session:state,reconnect:()=>{state={...state,session:'new'}},corrupt:()=>{corrupt=true}};
}
const proof=new Blob(['%PDF-1.7\n%%EOF'],{type:'application/pdf'});
const records=[{date:'2026-11-02',id:'a'},{date:'2026-11-06',id:'b'}];
test('preserves original bytes and lists deduplicated, private PDFs by date',async()=>{
 const f=fake(),a=f.api.open(f.session);
 const result=await a.put(proof,records);
 await a.put(proof,records);
 assert.equal(f.files.length,1);
 assert.equal(f.files[0].parents[0],'appDataFolder');
 assert.equal(f.files[0].appProperties.channel,'gyomupro-staging');
 assert.match(f.queries[0],/CULOTollProofPilot1/);
 const [item]=await a.list();
 assert.equal(item.first,'2026-11-02');assert.equal(item.last,'2026-11-06');assert.equal(item.count,2);
 assert.equal(item.key,result.key);
 assert.equal(await (await a.read(item.key)).text(),await proof.text());
});
test('rejects an archive key not obtained from its validated namespace',async()=>{
 const f=fake(),a=f.api.open(f.session);
 await assert.rejects(a.read("x' or true"),/識別子/);
 await assert.rejects(a.put(new Blob(['not a PDF'],{type:'application/pdf'}),records),/PDF/);
 await assert.rejects(a.put(proof,[{date:'2026-02-30',id:'z'}]),/日付/);
 assert.equal(f.queries.length+f.files.length,0);
});
test('rejects corrupted bytes and refuses to reuse a session after a switch',async()=>{
 const f=fake(),a=f.api.open(f.session),r=await a.put(proof,records);
 f.corrupt();await assert.rejects(a.read(r.key),/一致/);
 f.reconnect();await assert.rejects(a.list(),/アカウント/);
 f.env.AppProfile.staging=false;assert.throws(()=>f.api.open(f.session),/お試し版/);
});
