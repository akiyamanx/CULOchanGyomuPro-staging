// A saved parking-only draft is immutable on Drive. The printable image is a
// separate content-addressed file; an incomplete import never reaches local storage.
const ReceiptPhotoSync = (() => {
    const mediaLimit=5*1024*1024, manifestLimit=256*1024, photoCount=12;
    const hex=/^[a-f0-9]{64}$/, idPattern=/^(?:draft_[\w-]{1,110}|[0-9]{1,16})$/;
    const mimeTypes=['image/jpeg','image/png','image/webp'];
    const guard=(condition,message)=>{if(!condition)throw new Error(message);};
    const asText=(v,max=1000)=>{guard(v==null || ['string','number'].includes(typeof v),'共有データの項目が不正です。');const s=String(v??'');guard(s.length<=max,'共有データの項目が長すぎます。');return s;};
    const fields=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,asText(obj?.[k])]));
    const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
    const json=obj=>new Blob([JSON.stringify(obj)],{type:'application/json'});
    const charges=['transport','distance','gasCost','highway','highwayCount','other','ship','train','air','hotel','hotelName','etcPdfFingerprint'];
    function metadata(d) {
        guard(d && idPattern.test(d.id) && Number.isSafeInteger(d.createdAt) && Number.isSafeInteger(d.updatedAt) && d.createdAt>0 && d.updatedAt>=d.createdAt,'下書きの保存情報が不正です。');
        guard(!d.etcEvidence?.records?.length && Array.isArray(d.rows) && d.rows.length>0 && d.rows.length<=100 &&
            !d.rows.some(r=>(r.measuredDistance != null && r.measuredDistance !== '') || charges.some(k=>r[k] && String(r[k])!=='0') || r.etcKeys?.length || r.etcEntries?.length || r.highwayReview),'お試し版は駐車場だけの下書きが対象です。');
        return {id:String(d.id),createdAt:d.createdAt,updatedAt:d.updatedAt,version:2,
            ...fields(d,['date','submitDate','ssName','employeeName','destCompany','destAddress','destination']),
            rows:d.rows.map(row=> {
                const safe=fields(row,['date','month','day','parking','destCompany','destAddress']);
                // Keep only the existing dedupe ledger of receipt ID -> amount.
                const entries=Object.entries(row.parkingImports || {});
                guard(entries.length<=100 && entries.every(([k,v])=>/^[\w-]{1,128}$/.test(k) && !['__proto__','constructor','prototype'].includes(k)
                    && ['number','string'].includes(typeof v) && /^\d{1,8}$/.test(String(v))),'駐車場の取込情報が不正です。');
                safe.parkingImports=Object.fromEntries(entries);
                return safe;
            }),etcEvidence:null};
    }
    function receipt(item) {
        const safe=fields(item,['id','date','visitCompany','machineName','purpose','amount','ocrStore','customerId','workspaceId','visitAddress','routeId','createdAt']);
        guard(/^\d{4}-\d{2}-\d{2}$/.test(safe.date),'写真の利用日を確認してください。');
        for (const key of ['rotation','pdfScale']) {
            if(item[key]==null || item[key]==='')continue;
            const n=Number(item[key]);guard(Number.isFinite(n) && (key==='rotation' ? Math.abs(n)<=360 : n>=50 && n<=100),'写真の表示設定が不正です。');safe[key]=n;
        }
        if(typeof item.amount==='number' && Number.isSafeInteger(item.amount))safe.amount=item.amount;
        safe.visitConfirmed=item.visitConfirmed===true; safe.visitCaptionReview=item.visitCaptionReview===true;
        safe.visitCaptionAuto=Object.fromEntries(Object.entries(fields(item.visitCaptionAuto,['machineName','purpose'])).filter(([,v])=>v));
        safe.visitCaptionUnknown=Array.isArray(item.visitCaptionUnknown)?item.visitCaptionUnknown.filter(k=>['machineName','purpose'].includes(k)):[];
        return safe;
    }
    function decode(url) {
        const match=typeof url==='string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(url);
        guard(match && match[2].length<=Math.ceil(mediaLimit/3)*4,'画像はJPEG・PNG・WebPで、1枚5MBまでです。');
        const raw=Uint8Array.from(atob(match[2]),x=>x.charCodeAt(0));
        guard(raw.length && raw.length<=mediaLimit,'画像は1枚5MBまでです。');
        return new Blob([raw],{type:match[1]});
    }
    async function imageType(blob) {
        const b=new Uint8Array(await blob.slice(0,12).arrayBuffer());
        if(b[0]===255 && b[1]===216 && b[2]===255)return 'image/jpeg';
        if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';
        if(String.fromCharCode(...b.slice(0,4))==='RIFF' && String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';
        throw new Error('画像の形式を確認できません。');
    }
    async function verifyDecode(blob,type) {
        if(typeof createImageBitmap!=='function')return;
        let bitmap;
        try {bitmap=await createImageBitmap(new Blob([blob],{type}));}
        catch {throw new Error('読み込めない領収書の画像があります。');}
        try {guard(bitmap.width*bitmap.height<=24000000,'領収書の画像が大きすぎます。小さくしてからお試しください。');}
        finally {bitmap.close();}
    }
    async function encode(blob,type) {
        const data=new Uint8Array(await blob.arrayBuffer());
        let raw='';for(let p=0;p<data.length;p+=8192) raw+=String.fromCharCode(...data.subarray(p,p+8192));
        return 'data:'+type+';base64,'+btoa(raw);
    }
    const approved=pkg=>Array.isArray(pkg.approvedMismatches)?pkg.approvedMismatches.slice(0,photoCount).map(v=>asText(v,2400)):[];
    async function send(draft,store) {
        const d=metadata(draft), pkg=draft.parkingReceipts;
        guard(Array.isArray(pkg?.items) && pkg.items.length>0 && pkg.items.length<=photoCount,'領収書を1〜12枚付けた下書きを選んでください。');
        const files=new Map(), items=[];
        for(const item of pkg.items) {
            const blob=decode(item.imageDataUrl), mime=await imageType(blob), sha=await hash(blob);
            guard(mime===blob.type,'画像の形式が一致しません。');
            await verifyDecode(blob,mime);
            const key='photo-'+sha;
            files.set(key,blob);
            items.push({...receipt(item),photo:{key,mime,size:blob.size}});
        }
        d.parkingReceipts={pageSize:pkg.pageSize===4?4:6,items,approvedMismatches:approved(pkg)};
        const blob=json({schema:1,draft:d}), key='draft-'+await hash(blob);
        guard(blob.size<=manifestLimit,'下書きのデータが大きすぎます。');
        for(const [k,b] of files)await store.write(k,b);
        await store.write(key,blob);
        return key;
    }
    async function details(key,store) {
        guard(/^draft-[a-f0-9]{64}$/.test(key),'共有下書きの番号が不正です。');
        const blob=await store.read(key,manifestLimit);
        guard(blob.size<=manifestLimit && await hash(blob)===key.slice(6),'共有下書きの内容が一致しません。');
        const pkg=JSON.parse(await blob.text()),d=metadata(pkg.draft), photos=pkg.draft.parkingReceipts;
        guard(pkg.schema===1 && Array.isArray(photos?.items) && photos.items.length && photos.items.length<=photoCount,'共有下書きの形式が不正です。');
        return {d,photos};
    }
    async function info(key,store) {
        const {d,photos}=await details(key,store);
        return {key,id:d.id,updatedAt:d.updatedAt,company:d.destCompany,dates:[...new Set(photos.items.map(i=>receipt(i).date))].join('、'),count:photos.items.length};
    }
    async function receive(key,store) {
        const {d,photos}=await details(key,store), items=[], downloaded=new Map();
        for(const item of photos.items) {
            const photo=item.photo;
            guard(photo && typeof photo.key==='string' && photo.key.startsWith('photo-') && hex.test(photo.key.slice(6))
                && mimeTypes.includes(photo.mime) && Number.isSafeInteger(photo.size) && photo.size>0 && photo.size<=mediaLimit,'写真の参照情報が不正です。');
            if(!downloaded.has(photo.key)){
                const blob=await store.read(photo.key,mediaLimit);
                guard(blob.size===photo.size && await hash(blob)===photo.key.slice(6) && await imageType(blob)===photo.mime,'同期先の写真が一致しません。');
                await verifyDecode(blob,photo.mime);
                downloaded.set(photo.key,{blob,mime:photo.mime,url:await encode(blob,photo.mime)});
            }
            const image=downloaded.get(photo.key);
            guard(image.blob.size===photo.size && image.mime===photo.mime,'同期先の写真が一致しません。');
            items.push({...receipt(item),imageDataUrl:image.url});
        }
        return {...d,parkingReceipts:{pageSize:photos.pageSize===4?4:6,items,approvedMismatches:approved(photos)}};
    }
    return {send,info,receive,mediaLimit,manifestLimit};
})();
if(typeof module!=='undefined')module.exports=ReceiptPhotoSync;
