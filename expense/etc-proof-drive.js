// Immutable original ETC certificate PDFs. Separate from receipt and ordinary sync.
const EtcProofDrive = (() => {
    const app='CULOTollProofPilot1', channel='gyomupro-staging', max=20*1024*1024;
    const api='https://www.googleapis.com/drive/v3/files';
    const upload='https://www.googleapis.com/upload/drive/v3/files';
    const pattern=/^etc-proof-([a-f0-9]{64})-(\d{4}-\d{2}-\d{2})-(\d{4}-\d{2}-\d{2})-([1-9]\d{0,2})\.pdf$/;
    const dateOk=value=>typeof value==='string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
    function entry(key) {
        const m=typeof key==='string' && key.match(pattern);
        if(!m || !dateOk(m[2]) || !dateOk(m[3]) || m[2]>m[3] || +m[4]>300)return null;
        return {key,hash:m[1],first:m[2],last:m[3],count:+m[4]};
    }
    async function digest(blob) {
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    }
    async function assertPdf(blob) {
        if(!blob || blob.size>max || blob.size<8 || await blob.slice(0,5).text()!=='%PDF-')
            throw new Error('20MB以下のETC利用証明書PDFを選んでください。');
    }
    function open(session) {
        const check=()=>{
            const now=DriveTransfer.state();
            if(!AppProfile.staging || AppProfile.channel!==channel || !now.connected || !now.email ||
                now.session!==session?.session || now.email!==session.email)
                throw new Error('お試し版で同じGoogleアカウントへの接続を確認してください。');
        };
        check();
        async function request(url,opts,parse) {
            check();const result=await DriveTransfer.appdataRequest(url,opts,parse);check();return result;
        }
        async function rows(key) {
            if(key && !entry(key))throw new Error('証明書の識別子を確認できません。');
            const all=[], seen=new Set();
            const filter=key?"name = '"+key+"'":"name contains 'etc-proof-'";
            const params=new URLSearchParams({spaces:'appDataFolder',pageSize:'100',fields:'nextPageToken,incompleteSearch,files(id,name,size,mimeType)',
                q:"trashed = false and appProperties has { key='app' and value='"+app+"' } and appProperties has { key='channel' and value='"+channel+"' } and "+filter});
            let token='';
            do {
                if(token)params.set('pageToken',token);
                const page=await request(api+'?'+params,{},r=>r.json());
                if(page.incompleteSearch || !Array.isArray(page.files))throw new Error('Driveの証明書一覧を確認できません。');
                all.push(...page.files);
                token=page.nextPageToken||'';
                if(all.length>2000 || seen.size>=25 || token && seen.has(token))throw new Error('Driveの証明書一覧を最後まで確認できません。');
                seen.add(token);
            }while(token);
            return all.filter(f=>f && typeof f.id==='string' && /^[\w-]{1,250}$/.test(f.id) &&
                entry(f.name) && (!key||f.name===key) && f.mimeType==='application/pdf' &&
                Number.isSafeInteger(Number(f.size)) && Number(f.size)>=8 && Number(f.size)<=max);
        }
        async function read(key) {
            const meta=entry(key);
            if(!meta)throw new Error('証明書の識別子を確認できません。');
            const files=await rows(key);
            if(!files.length)throw new Error('証明書がまだ見つかりません。');
            for(const file of files) {
                const blob=await request(api+'/'+file.id+'?alt=media',{},async r=>{
                    const reader=r.body.getReader(),chunks=[];let length=0;
                    try {
                        for(;;){const x=await reader.read();if(x.done)break;length+=x.value.byteLength;if(length>max||length>Number(file.size))return null;chunks.push(x.value);}
                    } finally{await reader.cancel().catch(()=>{});}
                    return length===Number(file.size)?new Blob(chunks,{type:'application/pdf'}):null;
                });
                if(blob && await digest(blob)===meta.hash){check();return blob;}
            }
            throw new Error('Driveの証明書が原本と一致しません。');
        }
        async function put(blob,records) {
            await assertPdf(blob);
            if(!Array.isArray(records) || !records.length || records.length>300 || records.some(r=>!dateOk(r?.date) || !r.id))
                throw new Error('証明書の日付を確認できません。');
            const dates=[...new Set(records.map(r=>r.date))].sort(),count=new Set(records.map(r=>r.id)).size;
            const key='etc-proof-'+await digest(blob)+'-'+dates[0]+'-'+dates.at(-1)+'-'+count+'.pdf';
            const item=entry(key);
            if((await rows(key)).some(f=>Number(f.size)===blob.size)){await read(key);return {...item,reused:true};}
            const boundary='culo-'+crypto.randomUUID(),
                metadata={name:key,mimeType:'application/pdf',parents:['appDataFolder'],appProperties:{app,channel}};
            const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(metadata),
                '\r\n--'+boundary+'\r\nContent-Type: application/pdf\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n']);
            try {
                const saved=await request(upload+'?uploadType=multipart&fields=id,name,size',{method:'POST',
                    headers:{'Content-Type':'multipart/related; boundary='+boundary},body},r=>r.json());
                if(saved.name!==key || Number(saved.size)!==blob.size)throw new Error('Driveで保存結果を確認できません。');
            } catch(error) {
                // If the response was lost, check for the same PDF before reporting a retry.
                if(!await read(key).catch(()=>null))throw error;
            }
            return {...item,reused:false};
        }
        async function list() {
            const files=await rows();
            return [...new Set(files.map(f=>f.name))].map(entry).sort((a,b)=>b.last.localeCompare(a.last)||a.key.localeCompare(b.key));
        }
        return {put,read,list};
    }
    return {open};
})();
