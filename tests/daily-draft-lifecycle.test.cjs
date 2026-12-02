const {test}=require('node:test'),a=require('node:assert/strict');
const {readFileSync}=require('node:fs'), vm=require('node:vm');
const DailyDraft=require('../expense/daily-draft');
const day='2026-03-07', other='2026-03-08';
const draft=(date=day)=>DailyDraft.start({rows:[{date,highway:'860,860'}],parkingReceipts:{items:[],pageSize:6}},'waiting');
function fixture(){
 const app='CULODailyExpenseStage1',channel='gyomupro-staging', actor='owner@example.test';
 const files=new Map(), removed=[], calls=[];
 let seq=0,budget=Infinity,account=actor, session=1, staging=true;
 const context=vm.createContext({DailyDraft,Blob,crypto,URLSearchParams,AppStorage:{getItem:()=> '123-test.apps.googleusercontent.com'},AbortController,
    window:{addEventListener(){}},AppProfile:{get staging(){return staging;},channel},setTimeout,clearTimeout,
    fetch:async (target,options)=>{
        const u=new URL(target), m=options.method||'GET', id=u.pathname.match(/\/files\/(.+)$/)?.[1];
        calls.push([m,u.pathname]);
        const token=options.headers.Authorization.slice(7), reply=data=>Response.json(data);
        if(u.pathname.endsWith('/about'))return reply({user:{emailAddress:token,permissionId:token}});
        if(m==='POST'){
            const key=options.headers['Content-Type'].split('boundary=')[1];
            const [, metadata, payload]=(await options.body.text()).split('--'+key);
            const data=JSON.parse(metadata.split('\r\n\r\n')[1]), body=payload.split('\r\n\r\n')[1].slice(0,-2);
            const id='f'+(++seq), file={...data,id,size:Buffer.byteLength(body),mimeType:'application/json',spaces:['appDataFolder'],trashed:false};
            files.set(id,{file,body,owner:token});return reply(file);
        }
        if(!id){
            a.equal(u.searchParams.get('spaces'),'appDataFolder');
            const month=u.searchParams.get('q').match(/day-(\d{4}-\d\d)-/)[1];
            return reply({files:[...files.values()].filter(x=>x.owner===token&&x.file.name.startsWith('day-'+month+'-')).map(x=>x.file)});
        }
        const e=files.get(id);if(!e||e.owner!==token)return new Response('',{status:404});
        if(m==='DELETE'){
            if(budget--<=0)return new Response('',{status:503});
            files.delete(id);removed.push(id);return new Response(null,{status:204});
        }
        if(u.searchParams.get('alt')==='media')return new Response(e.body);
        a.equal(u.searchParams.get('fields'),'id,name,appProperties,spaces,trashed');
        return reply(e.file);
    }
 });
 const file=(p)=>readFileSync(require.resolve(p),'utf8');
 const api=vm.runInContext(file('../shared/drive-transfer.js')+'\n'+file('../expense/daily-draft-drive.js')+'\n;({DriveTransfer,DailyDraftDrive})',context);
 async function connect(email=actor){account=email;session++;await api.DriveTransfer.acceptToken({access_token:account,expires_in:3600});return api.DailyDraftDrive.open(api.DriveTransfer.state());}
 return {files,removed,calls,connect,api, budget:n=>{budget=n;}, prod:()=>{staging=false;}};
}
test('shared trash revision, restore, then scoped permanent deletion and stale-device protection',async()=>{
 const f=fixture(), store=await f.connect(), d=draft();
 const root=await store.send(d), unrelated=await store.send(draft(other));
 const archived=await store.send({...d,dailyBase:root,dailyTrashed:true});
 a.equal((await store.receive(day,archived)).draft.dailyTrashed,true);
 await a.rejects(store.send({...d,dailyBase:root}),/上書きせず/);
 const restored=await store.send({...d,dailyBase:archived});
 a.equal((await store.receive(day,restored)).draft.dailyTrashed,undefined);
 await a.rejects(store.purge(day,restored),/上書きせず/);
 const b=await store.send({...d,dailyBase:restored,dailyTrashed:true});
 f.budget(1);await a.rejects(store.purge(day,b),/503/);
 const pending=(await store.list('2026-03')).find(g=>g.date===day);
 a.equal(pending.head.status,'purged');a.ok(pending.chain.length>1);
 await a.rejects(store.receive(day,pending.head.hash),/先に完了/);
 await a.rejects(store.send({...d,dailyBase:b}),/再送できません/);
 f.budget(Infinity);
 const final=await store.purge(day,pending.head.hash);
 a.equal(final,pending.head.hash);
 a.equal((await store.receive(day,final)).draft.dailyPurged,true);
 a.equal(f.removed.length,4);a.equal(f.files.size,2);
 a.equal((await store.receive(other,unrelated)).draft.rows[0].highway,'860,860');
 const newRecord=await store.send(d,{newAfterPurge:final});
 const secondTrash=await store.send({...d,dailyBase:newRecord,dailyTrashed:true});
 const nextPurge=await store.purge(day,secondTrash);
 a.notEqual(nextPurge,final);a.equal(f.files.size,2);
});
test('permanent deletion rejects wrong namespace or account and production without a DELETE request',async()=>{
 const f=fixture(), store=await f.connect(), d=draft();
 const key=await store.send(d), archived=await store.send({...d,dailyBase:key,dailyTrashed:true});
 const item=[...f.files.values()].find(f=>f.file.name.includes(key));
 item.file.appProperties={app:'unrelated',channel:'gyomupro-staging'};
 await a.rejects(store.purge(day,archived),/削除対象/);
 a.equal(f.removed.length,0);
 const alienStore=await f.connect('another@example.test');
 await a.rejects(alienStore.purge(day,archived),/上書きせず/);
 await a.rejects(store.purge(day,archived),/同じGoogleアカウント/);
 f.prod();
 await a.rejects(f.api.DriveTransfer.deleteDailyRevision(item.file.id,item.file.name),/完全削除できる/);
 a.equal(f.removed.length,0);a.equal(f.calls.filter(([m])=>m==='DELETE').length,0);
});
