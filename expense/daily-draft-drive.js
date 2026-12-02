// Content addressed immutable revisions in the staging app's Drive appDataFolder.
// A concurrent send can create a fork, never destroy a revision. A fork blocks pulls/pushes.
const DailyDraftDrive = (() => {
    const app='CULODailyExpenseStage1', channel='gyomupro-staging';
    const api='https://www.googleapis.com/drive/v3/files',upload='https://www.googleapis.com/upload/drive/v3/files';
    const pattern=/^day-([0-9-]{10})-(waiting|ready|trash|purged)-([a-f0-9]{64})-([a-f0-9]{64})-(root|[a-f0-9]{64})\.json$/;
    function meta(file) {
        const m=typeof file.name==='string'&&file.name.match(pattern),size=Number(file.size);
        if(!m||!DailyDraft.dateOk(m[1])||typeof file.id!=='string'||!(/^[\w-]{1,250}$/.test(file.id))||
           !Number.isSafeInteger(size)||size<=0||size>DailyDraft.max||file.mimeType!=='application/json')
            throw new Error('Driveの日別下書きの一覧に確認できない項目があります。上書きはしていません。');
        return {id:file.id,name:file.name,date:m[1],status:m[2],hash:m[3],content:m[4],base:m[5]==='root'?'':m[5],size};
    }
    function open(session) {
        function check() {
            const now=DriveTransfer.state();
            if(!AppProfile.staging||AppProfile.channel!==channel||!now.connected||!DailyDraft.accountOk(now.email)||
               now.email!==session?.email||now.session!==session?.session)throw new Error('お試し版で、同じGoogleアカウントへの接続を確認してください。');
        }
        check();
        async function request(url,opts,parse) {
            check();const result=await DriveTransfer.appdataRequest(url,opts,parse);check();return result;
        }
        async function list(month) {
            if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw new Error('対象月を選んでください。');
            const query=new URLSearchParams({spaces:'appDataFolder',pageSize:'100',fields:'nextPageToken,incompleteSearch,files(id,name,size,mimeType)',
                q:"trashed = false and appProperties has { key='app' and value='"+app+"' } and appProperties has { key='channel' and value='"+channel+"' } and name contains 'day-"+month+"-'"});
            const rows=[], tokens=new Set();let token='';
            do{
                if(token)query.set('pageToken',token);
                const result=await request(api+'?'+query,{},r=>r.json());
                if(result.incompleteSearch||!Array.isArray(result.files))throw new Error('Driveの一覧を最後まで確認できません。');
                rows.push(...result.files.map(meta).filter(r=>r.date.startsWith(month+'-')));
                token=result.nextPageToken||'';
                if(rows.length>2000||tokens.size>=24||token&&tokens.has(token))throw new Error('Driveの一覧を最後まで確認できません。');
                tokens.add(token);
            }while(token);
            return DailyDraft.groups(rows).map(g=>({...g,files:rows.filter(r=>r.date===g.date)}));
        }
        const find=async date=>(await list(date.slice(0,7))).find(d=>d.date===date);
        async function read(item) {
            return request(api+'/'+item.id+'?alt=media',{},async r=>{
                const reader=r.body.getReader(),chunks=[];let size=0;
                try{
                    for(;;){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;
                        if(size>item.size)throw new Error('Driveの下書きのサイズが一致しません。');
                        chunks.push(x.value);}
                }finally{await reader.cancel().catch(()=>{});}
                if(size!==item.size)throw new Error('Driveの下書きのサイズが一致しません。');
                return DailyDraft.decode(new Blob(chunks,{type:'application/json'}),item);
            });
        }
        const conflict=()=>new Error('別の端末で内容が更新されています。自動で上書きせず、両方を残しました。');
        async function send(draft, {purge=false,newAfterPurge=''}={}) {
            let base=draft.dailyBase||'';
            const latest=await find(draft.workDate);
            if(newAfterPurge){
                if(base||latest?.head?.status!=='purged'||latest.head.hash!==newAfterPurge||latest.chain.length!==1||
                    draft.dailyTrashed||draft.dailyPurged)throw conflict();
                await read(latest.head);base=newAfterPurge;
            }
            if(draft.dailyPurged&&(!purge||latest?.head?.status!=='trash'||latest.head.hash!==base))throw conflict();
            if(latest?.head?.status==='purged'&&!newAfterPurge)throw new Error('この日はDriveで完全削除済みです。以前の控えは再送できません。');
            const packet=await DailyDraft.encode(draft,base);
            if(latest&&!latest.head)throw conflict();
            if(latest?.head?.content===packet.content){
                await read(latest.head);
                return latest.head.hash;
            }
            if((latest?.head?.hash||'')!==base)throw conflict();
            const name=['day',packet.date,packet.status,packet.hash,packet.content,packet.base||'root'].join('-')+'.json';
            const boundary='culo-'+crypto.randomUUID();
            const metadata={name,mimeType:'application/json',parents:['appDataFolder'],appProperties:{app,channel}};
            const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),
                '\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',packet.blob,'\r\n--'+boundary+'--\r\n']);
            let saveError;
            try{
                const saved=await request(upload+'?uploadType=multipart&fields=id,name,size',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body},r=>r.json());
                if(saved.name!==name||Number(saved.size)!==packet.blob.size)throw new Error('Driveの保存結果を確認できません。');
            }catch(error){saveError=error;}
            const after=await find(packet.date);
            if(after&&!after.head)throw conflict();
            if(after?.head?.hash!==packet.hash)throw saveError||new Error('共有版をまだ確認できません。もう一度一覧を確認してください。');
            await read(after.head);
            return after.head.hash;
        }
        async function purge(date,expected) {
            let group=await find(date);
            if(group?.head?.hash!==expected)throw conflict();
            let marker=group.head;
            if(marker.status==='trash'){
                await read(marker);
                const hash=await send({...DailyDraft.purgeMarker(date),dailyBase:marker.hash},{purge:true});
                group=await find(date);
                if(group?.head?.hash!==hash)throw conflict();
                marker=group.head;
            }
            if(marker.status!=='purged')throw conflict();
            await read(marker);
            // Only remove predecessors, oldest first. A partial failure leaves a
            // verifiable purge marker and the next attempt resumes cleanup.
            const limit=group.files.length;
            for(let i=0;i<limit;i++){
                group=await find(date);
                if(group?.head?.hash!==marker.hash)throw conflict();
                const ancestor=group.chain.slice(1).at(-1);
                if(!ancestor)return marker.hash;
                const item=group.files.find(f=>f.hash===ancestor.hash);
                if(!item)throw conflict();
                check();await DriveTransfer.deleteDailyRevision(item.id,item.name);check();
            }
            throw new Error('Driveの完全削除を確認できません。ゴミ箱から再確認してください。');
        }
        async function receive(date,expected) {
            const current=await find(date);
            if(!current?.head||current.head.hash!==expected)throw conflict();
            if(current.head.status==='purged'&&current.chain.length>1)throw new Error('Driveの完全削除を先に完了してください。');
            const draft=await read(current.head);
            return {draft,head:current.head,versions:current.versions};
        }
        return {list,send,receive,purge,check};
    }
    return {open};
})();
if(typeof module!=='undefined')module.exports=DailyDraftDrive;
