// Daily expense snapshots, separate from legacy drafts and ETC originals.
const DailyDraft = (() => {
    const cash=typeof module!=='undefined'?require('./cash-toll-receipts'):CashTollReceipts;
    const max=5*1024*1024-4096, hex=/^[a-f0-9]{64}$/, dateRe=/^20\d{2}-\d\d-\d\d$/;
    const statuses={waiting:'駐車場待ち',ready:'確認済み'};
    const need=(ok,message)=>{if(!ok)throw new Error(message);};
    const dateOk=x=>typeof x==='string'&&dateRe.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
    const id=date=>'daily_'+date;
    const accountOk=x=>typeof x==='string'&&x.length<=254&&/^[^@\s]+@[^@\s]+$/.test(x);
    const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
    const short=x=>x==null||(typeof x==='string'&&x.length<=64000);
    const fields=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]));
    const scalarAmount=/^\d{1,9}(?:\.\d{1,2})?$/;
    const distanceAmount=/^\d{1,9}(?:\.\d{1,9})?$/;
    // Match the expense form's three item separators without changing the stored value.
    function itemizedHighway(value) {
        if(typeof value!=='string'||value.length>64000||!/[,、，]/.test(value))return false;
        return value.split(/[,、，]/).every(part=>/^\d{1,9}$/.test(part.trim()));
    }
    function workDates(rows,overnight) {
        const dates=Array.isArray(rows)?rows.map(row=>row?.date).sort():[];
        const valid=dates.length>0&&dates.every(dateOk)&&new Set(dates).size===dates.length;
        if(overnight) need(valid&&dates.length>=2&&dates.length<=3&&Date.parse(dates.at(-1))-Date.parse(dates[0])<=2*86400000,
            '泊まりは同じ出張の3日以内で、重複しない作業日を2〜3行入力してください。');
        else need(valid&&dates.length===1,'日別下書きは、作業日を入れた明細1行を用意してください。空の行も削除してください。');
        return dates;
    }
    function start(draft,status,overnight=false) {
        const dates=workDates(draft.rows,overnight),date=dates[0],evidence=draft.etcEvidence;
        need(Object.hasOwn(statuses,status),'駐車場の確認状態を選んでください。');
        return {...draft,rows:[...draft.rows].sort((a,b)=>a.date.localeCompare(b.date)),id:id(date),workDate:date,parkingStatus:status,
            ...(overnight?{overnight:true}:{}),
            etcEvidence:evidence ? {records:evidence.records.filter(r=>dates.includes(r.date)),
                days:Object.fromEntries(dates.filter(d=>evidence.days[d]).map(d=>[d,evidence.days[d]])),selectedDate:date}:null};
    }
    // Rebuild the envelope from a declared schema. Do not carry settings, tokens,
    // HTML, delivery state or shared-account state inside the draft payload.
    const purgeMarker=date=>({id:id(date),workDate:date,dailyPurged:true});
    function compact(d) {
        if(d?.dailyPurged){
            need(dateOk(d.workDate)&&d.id===id(d.workDate),'削除した日付を確認してください。');
            return purgeMarker(d.workDate);
        }
        const date=d?.workDate, p=d?.parkingReceipts, e=d?.etcEvidence;
        const dates=workDates(d?.rows,d?.overnight===true);
        need(dateOk(date)&&d.id===id(date)&&dates[0]===date&&Object.hasOwn(statuses,d.parkingStatus),'作業日と日別下書きが一致しません。');
        need(Array.isArray(p?.items)&&p.items.length<=12&&p.items.every(x=>dates.includes(x?.date)),'日別下書きには同じ作業日の領収書を12枚まで付けられます。');
        need(!e || (Array.isArray(e.records)&&e.records.length<=300&&e.records.every(x=>dates.includes(x?.date))&&obj(e.days)&&Object.keys(e.days).every(x=>dates.includes(x))&&e.selectedDate===date),'日別下書きのETC明細の日付を確認してください。');
        const data=fields(d,['id','version','submitDate','ssName','employeeName','destCompany','destAddress','destination','rows','parkingReceipts','etcEvidence','workDate','parkingStatus']);
        if(d.overnight===true)data.overnight=true;
        if(d.dailyTrashed){data.dailyTrashed=true;if(d.dailyCorrectedTo){need(dateOk(d.dailyCorrectedTo)&&d.dailyCorrectedTo!==date,'訂正先を確認してください。');data.dailyCorrectedTo=d.dailyCorrectedTo;}}
        need(['submitDate','ssName','employeeName','destCompany','destAddress','destination'].every(k=>short(data[k])), '精算書の基本情報が正しくありません。');
        const rowKeys='date month day destCompany destAddress distance measuredDistance mileageRule gasCost highway highwayCount parking transport other ship train air hotel hotelName etcKeys etcEntries etcPdfFingerprint parkingImports highwayReview'.split(' ');
        data.rows=d.rows.map(row=>fields(row,rowKeys));
        for(const row of data.rows){
        need(['month','day','destCompany','destAddress','transport','hotelName','etcPdfFingerprint'].every(k=>short(row[k])), '精算書の明細を確認してください。');
        need(row.mileageRule==null||['legacy-v103','fractional-v104'].includes(row.mileageRule),'走行距離の計算方式が正しくありません。');
        for(const k of 'distance measuredDistance gasCost highway highwayCount parking other ship train air hotel'.split(' ')) {
            const v=row[k];
            need(v==null||v===''||(['string','number'].includes(typeof v)&&(['distance','measuredDistance'].includes(k)?distanceAmount:scalarAmount).test(String(v)))||(k==='highway'&&itemizedHighway(v)), '距離・料金の形式が正しくありません。');
        }
        }
        data.parkingReceipts={pageSize:p.pageSize===4?4:6,items:p.items.map(item=>{
            const photo=fields(item,'id date visitCompany machineName purpose amount ocrStore customerId workspaceId visitAddress routeId createdAt rotation pdfScale visitConfirmed visitCaptionReview visitCaptionAuto visitCaptionUnknown imageDataUrl'.split(' '));
            need(['visitCompany','machineName','purpose','visitAddress','ocrStore'].every(k=>short(photo[k])), '領収書の項目を確認してください。');
            photoImage(photo.imageDataUrl);
            return photo;
        })};
        if(e) {
            const recordKeys='id date time amount owner legId claimAmount visitCompany machineName purpose note confirmed routeSignature entry exit entryDate entryTime exitDate exitTime carClass vehicleClass vehicleNumber cardNumber number source sourceName sourcePage legSuggested valid rect sourceType proofId proofNumber pdfFingerprint documentId revisionRoot supersedes replacedBy distinctTripKey settlement lane printSize crop imageDataUrl'.split(' ');
            // Preserve fields produced by the ETC importer, validated below.
            for(const [dayDate,day] of Object.entries(e.days)){
            need(!day || (day.date===dayDate&&Array.isArray(day.stops)&&day.stops.length<=100&&Array.isArray(day.legs)&&day.legs.length<=100),'ETCの訪問順が正しくありません。');
            need(!day || day.stops.every(x=>obj(x)&&typeof x.id==='string'&&short(x.name)&&short(x.address)) &&
                day.legs.every(x=>obj(x)&&typeof x.id==='string'&&short(x.label)&&short(x.entry)&&short(x.exit)), 'ETCの訪問先・移動区間を確認してください。');
            }
            data.etcEvidence={selectedDate:date,days:e.days,records:e.records.map(r=>{
                const result=fields(r,recordKeys.concat(Object.keys(r).filter(k=>ETC_KEYS.has(k))));
                need(typeof result.id==='string'&&result.id.length>0&&Number.isSafeInteger(result.amount)&&result.amount>=0&&
                    (result.sourcePage==null||Number.isSafeInteger(result.sourcePage))&&
                    ['hq','other','hold'].includes(result.owner)&&
                    ['visitCompany','machineName','purpose','note','legId','routeSignature'].every(k=>short(result[k])),'ETC明細の内容を確認してください。');
                if(result.imageDataUrl)photoImage(result.imageDataUrl);
                return result;
            })};
        }
        if(d.cashTollReceipts!=null){
            const items=cash.validate(d.cashTollReceipts,dates);
            if(items.length)data.cashTollReceipts=items;
        }
        validateTree(data);
        return data;
    }
    function photoImage(value) {
        need(typeof value==='string' && value.length<=7*1024*1024 &&
            /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value),'対応する領収書・ETC画像を選んでください。');
    }
    const ETC_KEYS=new Set('imageDataUrl sourceFingerprint fareStatus issueDate issuer issuerId certificateId docId sourceHash pageIndex itemIndex revisionOf replacedIds settlementStatus slot plate routeVersion inputIndex'.split(' '));
    function validateTree(value,depth=0) {
        need(depth<=15,'下書きの構造が深すぎます。');
        if(value===null||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))return;
        if(typeof value==='string'){need(value.length<=7*1024*1024,'下書きの項目が大きすぎます。');return;}
        if(Array.isArray(value)){need(value.length<=1000,'下書きの項目数が多すぎます。');value.forEach(x=>validateTree(x,depth+1));return;}
        need(obj(value),'下書きの形式が正しくありません。');
        const entries=Object.entries(value);
        need(entries.length<=300,'下書きの項目数が多すぎます。');
        for(const [k,v] of entries){
            need(k.length<=1024&&!['__proto__','prototype','constructor'].includes(k),'下書きに使用できない項目があります。');
            if(/(?:access.?token|refresh.?token|password|secret|api.?key)/i.test(k))throw new Error('接続情報は日別下書きに含められません。');
            validateTree(v,depth+1);
        }
    }
    const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
    const json=x=>new Blob([JSON.stringify(x)],{type:'application/json'});
    const signature=d=>hash(json(compact(d)));
    const driveStatus=d=>d?.dailyPurged?'purged':d?.dailyTrashed?'trash':d?.parkingStatus;
    function correct(d,date,now) {
        need(!d?.dailyTrashed && dateOk(date) && date!==d.workDate, '別の作業日を選んでください。');
        need(!d.overnight,'泊まりの精算書は日付をまとめて訂正できません。元の控えを残し、正しい期間で作り直してください。');
        const payload=compact(d), row=payload.rows[0];
        need(!payload.parkingReceipts.items.length && !payload.cashTollReceipts?.length && !payload.etcEvidence?.records.length &&
            !Object.keys(payload.etcEvidence?.days||{}).length && !row.etcPdfFingerprint &&
            !row.etcKeys?.length && !row.etcEntries?.length && !Object.keys(row.parkingImports||{}).length,
            '日付のある証憑やETCルートが付いています。正しい日で証憑を確認し直すため、自動で日付は変えません。');
        const nextRow={...row,date,month:String(Number(date.slice(5,7))),day:String(Number(date.slice(8)))};
        const replacement={...start({...payload,rows:[nextRow],etcEvidence:null},'waiting'),
            date:new Date(now).toLocaleString('ja-JP'),createdAt:now,updatedAt:now,dailyDirty:true,
            dailyCorrectedFrom:d.dailyBase?d.workDate:undefined,dailyAccount:d.dailyAccount||''};
        const old={...d,dailyTrashed:true,dailyCorrectedTo:date,dailyDirty:true};
        return {old,replacement};
    }
    async function encode(d,base) {
        need(base===''||hex.test(base),'共有版を確認してください。');
        const draft=compact(d), content=await signature(draft),blob=json({schema:1,base,content,draft});
        need(blob.size<=max,'日別下書きは約5MBまで同期できます。端末の控えはそのままです。');
        return {blob,hash:await hash(blob),content,date:draft.workDate,base,status:driveStatus(draft)};
    }
    async function decode(blob,meta) {
        need(blob.size>0&&blob.size<=max&&await hash(blob)===meta.hash,'Driveの下書きが保存時の内容と一致しません。');
        const p=JSON.parse(await blob.text());
        validateTree(p);
        need(p.schema===1&&p.base===meta.base&&p.content===meta.content&&p.draft?.workDate===meta.date&&driveStatus(p.draft)===meta.status&&await signature(p.draft)===meta.content,'共有された下書きの情報が一致しません。');
        return compact(p.draft);
    }
    function pullDisposition(local, content, head, versions) {
        if(!local)return 'normal';
        if(content===head.content&&driveStatus(local)===head.status)return 'normal';
        const base=versions.get(local.dailyBase);
        if(base && (!local.dailyDirty || (content===base.content&&driveStatus(local)===base.status)))return 'normal';
        return ['waiting','ready'].includes(head.status)&&!local.dailyTrashed?'compare':'blocked';
    }
    function groups(files) {
        const days=new Map();
        for(const f of files){
            if(!days.has(f.date))days.set(f.date,new Map());
            days.get(f.date).set(f.hash,f);
        }
        return [...days].sort(([a],[b])=>b.localeCompare(a)).map(([date,versions])=>{
            const parents=new Set(), entries=[...versions.values()];
            for(const f of entries)if(f.base)parents.add(f.base);
            const heads=entries.filter(f=>!parents.has(f.hash));
            const chain=[], seen=new Set();
            let at=heads.length===1?heads[0]:null, valid=false, passedPurge=false;
            while(at&&!seen.has(at.hash)){
                seen.add(at.hash);chain.push(at);
                passedPurge ||= at.status==='purged';
                if(!at.base){valid=true;break;}
                const prior=versions.get(at.base);
                if(!prior){valid=passedPurge;break;}
                // A purge marks the end of an explicitly trashed copy.
                if(at.status==='purged' && prior.status!=='trash')break;
                at=prior;
            }
            return {date,head:valid&&seen.size===entries.length?heads[0]:null,heads,versions,chain};
        });
    }
    return {max,statuses,dateOk,workDates,id,accountOk,start,compact,signature,encode,decode,pullDisposition,groups,correct,purgeMarker};
})();
if(typeof module!=='undefined')module.exports=DailyDraft;
