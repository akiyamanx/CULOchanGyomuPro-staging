// Explicit, staging-only transfer. Never reads or changes ordinary Drive sync files.
const ReceiptPhotoDrive = (() => {
    const api='https://www.googleapis.com/drive/v3/files', upload='https://www.googleapis.com/upload/drive/v3/files';
    const app='CULOReceiptPhotoPilot1', channel='gyomupro-staging', keyPattern=/^(photo|draft)-[a-f0-9]{64}$/;
    function open(session) {
        const check=()=>{
            const now=DriveTransfer.state();
            if(!AppProfile.staging || AppProfile.channel!==channel || !now.connected || !now.email || now.session!==session?.session || now.email!==session.email)
                throw new Error('お試し版で同じGoogleアカウントへの接続を確認してください。');
        };
        check();
        async function request(...args) {check();const result=await DriveTransfer.appdataRequest(...args);check();return result;}
        async function list(filter) {
            const rows=[], tokens=new Set();
            let token='';
            do {
                const params=new URLSearchParams({spaces:'appDataFolder',pageSize:'100',fields:'nextPageToken,incompleteSearch,files(id,name,size)',
                    q:"trashed = false and appProperties has { key='app' and value='"+app+"' } and appProperties has { key='channel' and value='"+channel+"' } and "+filter});
                if(token)params.set('pageToken',token);
                const data=await request(api+'?'+params,{},r=>r.json());
                if(data.incompleteSearch || !Array.isArray(data.files))throw new Error('同期先の一覧を確認できません。');
                rows.push(...data.files);token=data.nextPageToken||'';
                if(rows.length>500 || (token && tokens.has(token)))throw new Error('同期先の一覧を最後まで確認できません。');
                tokens.add(token);
            }while(token);
            return rows.filter(f=>typeof f.id==='string' && /^[\w-]+$/.test(f.id) && keyPattern.test(f.name));
        }
        async function find(key) {
            if(!keyPattern.test(key))throw new Error('同期先の識別子が不正です。');
            return (await list("name = '"+key+"'")).filter(f=>f.name===key);
        }
        async function write(key,blob) {
            if((await find(key)).some(f=>Number(f.size)===blob.size))return;
            const boundary='culo-'+crypto.randomUUID();
            const metadata={name:key,mimeType:blob.type,parents:['appDataFolder'],appProperties:{app,channel}};
            const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),
                '\r\n--'+boundary+'\r\nContent-Type: '+blob.type+'\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n']);
            try {
                const result=await request(upload+'?uploadType=multipart&fields=id,name,size',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body},r=>r.json());
                if(result?.name!==key || Number(result.size)!==blob.size)throw new Error('Driveで保存結果を確認できません。');
            } catch(error) {
                // If the response was lost, look up the same immutable file first.
                const files=await find(key).catch(()=>[]);
                if(!files.some(f=>Number(f.size)===blob.size))throw error;
            }
        }
        async function read(key,max) {
            const file=(await find(key)).filter(f=>Number(f.size)>0 && Number(f.size)<=max).sort((a,b)=>a.id.localeCompare(b.id))[0];
            if(!file)throw new Error(key.startsWith('photo-')?'写真の同期待ちです。しばらくしてから開き直してください。':'共有下書きがまだ見つかりません。');
            return request(api+'/'+file.id+'?alt=media',{},async r=>{
                const reader=r.body.getReader(),chunks=[];let size=0;
                try{for(;;){const n=await reader.read();if(n.done)break;size+=n.value.byteLength;if(size>max)throw new Error('同期ファイルの上限を超えました。');chunks.push(n.value);}}
                finally{await reader.cancel().catch(()=>{});}
                if(size!==Number(file.size))throw new Error('同期ファイルを最後まで確認できません。');
                return new Blob(chunks);
            });
        }
        return {write,read,keys:async()=>[...new Set((await list("name contains 'draft-'")).filter(f=>f.name.startsWith('draft-')).map(f=>f.name))]};
    }
    return {open};
})();
