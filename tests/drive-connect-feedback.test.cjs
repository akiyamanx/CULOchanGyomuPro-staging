const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../shared/drive-transfer.js'),'utf8');
function make(){
 let now=0, id=0, calls=0;
 const pending=new Map(), entries=[];
 const sdk={interfaces:null,initTokenClient(options){entries.push(options);return {requestAccessToken(){}}}};
 const window={addEventListener(){},google:{accounts:{oauth2:sdk}}};
 const ctx=vm.createContext({window, google:window.google, AppStorage:{getItem:()=> '123-test.apps.googleusercontent.com'}, AbortController,
  fetch:async()=>{calls++;return {ok:true,status:200,json:async()=>({user:{permissionId:'mock',emailAddress:'work@example.test'}})}},
  setTimeout:(fn,ms)=>{pending.set(++id,{fn,at:now+ms});return id},clearTimeout:n=>pending.delete(n),
 });
 vm.runInContext(source,ctx);
 return {api:vm.runInContext('DriveTransfer',ctx),entries,calls:()=>calls,advance(to){now=to;for(const [id,t] of [...pending])if(t.at<=now&&pending.delete(id))t.fn()}};
}
const ok={access_token:'mock-token',expires_in:3600};
test('Drive本人確認: 60秒を超えても3分までは同じ要求を待つ',async()=>{
 const r=make(),out=r.api.connect().then(result=>({result}),error=>({error}));
 r.advance(75_000);
 await r.entries[0].callback(ok);
 assert.equal((await out).result?.email,'work@example.test');
 assert.equal(r.calls(),1);
});
test('Drive本人確認: 3分経過後は新しいエラー、遅い返事は無視',async()=>{
 const r=make(),out=r.api.connect();
 const assertion=assert.rejects(out,e=>e.code==='drive_oauth_timeout'&&e.message.includes('3分'));
 r.advance(180_000);await assertion;
 await r.entries[0].callback(ok);
 assert.equal(r.calls(),0);assert.equal(r.api.state().connected,false);
});
test('Drive本人確認: ポップアップを開けない場合と閉じた場合を区別',async()=>{
 for(const [type,code] of [['popup_failed_to_open','drive_popup_failed'],['popup_closed','drive_popup_closed']]){
  const r=make(),out=r.api.connect();const assertion=assert.rejects(out,e=>e.code===code);
  r.entries[0].error_callback({type});await assertion;assert.equal(r.calls(),0);
 }
});
test('Drive本人確認: Googleの拒否・設定エラーを区別。外部の詳細文は表示しない',async()=>{
 for(const [error,code] of [['access_denied','drive_oauth_denied'],['invalid_request','drive_oauth_config']]){
  const r=make(),out=r.api.connect();
  const assertion=assert.rejects(out,e=>e.code===code&&!e.message.includes('private'));
  await r.entries[0].callback({error,error_description:'private'});await assertion;assert.equal(r.calls(),0);
 }
});
test('Drive本人確認: 別の接続が始まったら前の返事で接続しない',async()=>{
 const r=make(),first=r.api.connect();const firstError=assert.rejects(first,/中止/);
 const second=r.api.connect();
 await r.entries[0].callback(ok);await firstError;assert.equal(r.calls(),0);
 await r.entries[1].callback(ok);assert.equal((await second).connected,true);
});
