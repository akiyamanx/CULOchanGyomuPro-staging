// Photo evidence only: the expense row is the sole source of toll charges.
const CashTollReceipts = (() => {
    const limit=4, maxImage=240000;
    const el=id=>document.getElementById(id);
    let records=[], generation=0, busy=false;
    function validate(items,dates) {
        if(!Array.isArray(items)||items.length>limit)throw new Error('現金の通行券は4枚まで保存できます。');
        const seen=new Set(), photos=new Set();
        return items.map(item=>{
            if(!dates.includes(item?.date))throw new Error('現金通行券の日付と精算の作業日を合わせてください。');
            const {id,date,road,amount,imageDataUrl}=item;
            if(typeof id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(id)||typeof road!=='string'||!road.trim()||road.length>80||
                !Number.isSafeInteger(amount)||amount<1||amount>999999)throw new Error('現金通行券の道路名・金額を確認してください。');
            if(typeof imageDataUrl!=='string'||imageDataUrl.length>maxImage||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(imageDataUrl))
                throw new Error('現金通行券の画像を確認してください。');
            if(seen.has(id)||photos.has(imageDataUrl))throw new Error('同じ通行券の写真は重複登録できません。');
            seen.add(id);photos.add(imageDataUrl);
            return {id,date,road,amount,imageDataUrl};
        });
    }
    function dates(){return [...new Set(ExpenseManager.getRowsData().map(r=>r.date).filter(DailyDraft.dateOk))].sort();}
    function msg(s){el('cashTollStatus').textContent=s;}
    const mark=()=>records.map(r=>r.id);
    function changed(){DailyDraftUI.updateSteps();}
    function render(){
        const list=el('cashTollList');if(!list)return;
        list.replaceChildren();
        for(const item of records){
            const li=document.createElement('li'),details=document.createElement('details'),title=document.createElement('summary');
            title.textContent=caption(item);details.append(title,photo(item));
            const remove=document.createElement('button');remove.type='button';remove.className='btn btn-secondary';remove.textContent='この写真を外す';
            remove.onclick=()=>{records=records.filter(r=>r.id!==item.id);render();changed();msg('写真を外しました。下書きを保存すると反映します。');};
            li.append(details,remove);list.append(li);
        }
    }
    const caption=r=>r.date+' ｜ '+r.road+' ｜ '+r.amount.toLocaleString('ja-JP')+'円';
    function photo(item){
        const img=document.createElement('img');img.src=item.imageDataUrl;img.alt='現金の通行券';img.loading='lazy';img.className='daily-proof-image';return img;
    }
    function load(items){
        generation++;records=(items||[]).map(r=>({...r}));busy=false;
        if(!el('cashTollPhoto'))return;
        for(const id of ['cashTollDate','cashTollRoad','cashTollAmount','cashTollPhoto'])el(id).value='';
        el('cashTollAdd').disabled=false;render();msg('');
    }
    function capture(){
        if(busy)throw new Error('通行券の写真を追加中です。追加が終わってから保存してください。');
        if(el('cashTollPhoto')?.files?.length)throw new Error('選んだ通行券はまだ追加されていません。「写真を下書きに追加」を押してください。');
        return validate(records,dates());
    }
    async function jpeg(file){
        if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>16*1024*1024)throw new Error('16MB以内のJPEG・PNG・WebP画像を選んでください。');
        const bitmap=await createImageBitmap(file);
        try {
            const c=document.createElement('canvas');
            for(const edge of [1700,1400,1100,850]){
                const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
                c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));
                const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);
                const jpeg=c.toDataURL('image/jpeg',.84);if(jpeg.length<=maxImage)return jpeg;
            }
            throw new Error('写真を小さくできません。領収書だけが入るよう撮り直してください。');
        }finally{bitmap.close();}
    }
    async function add(){
        if(busy)return;
        const file=el('cashTollPhoto').files[0], date=el('cashTollDate').value,
            road=el('cashTollRoad').value.trim(), raw=el('cashTollAmount').value;
        if(!file||!dates().includes(date)||!road||!/^[1-9][0-9]{0,5}$/.test(raw)){msg('作業日・道路名・金額・写真を確認してください。');return;}
        const rev=generation;busy=true;el('cashTollAdd').disabled=true;msg('写真を準備しています…');
        try {
            const imageDataUrl=await jpeg(file);
            if(generation!==rev)return;
            const next={id:crypto.randomUUID(),date,road,amount:Number(raw),imageDataUrl};
            records=validate([...records,next],dates());
            for(const id of ['cashTollRoad','cashTollAmount','cashTollPhoto'])el(id).value='';
            render();changed();msg('写真を追加しました。金額は変わりません。この日の下書きを保存してください。');
        }catch(error){if(generation===rev)msg(error.message||'写真を読み込めませんでした。');}
        finally{if(generation===rev){busy=false;el('cashTollAdd').disabled=false;}}
    }
    function show(date){
        const panel=el('cashTollSection');panel.open=true;
        if(!el('cashTollDate').value&&dates().includes(date))el('cashTollDate').value=date;
        panel.querySelector('summary').focus();panel.scrollIntoView({block:'start'});
    }
    function init(){
        if(!el('cashTollSection'))return;
        el('cashTollAdd').onclick=add;
        el('cashTollSection').addEventListener('toggle',()=>{
            if(el('cashTollSection').open&&!el('cashTollDate').value&&dates().length===1)el('cashTollDate').value=dates()[0];
        });
    }
    function pdf(items){
        const title='現金の通行券';
        return ParkingPdf.generate({title,sourceLabel:'有料道路代の証憑（写真）',pageSize:4,items:items.map(r=>({
            ...r,visitCompany:r.road,machineName:'該当なし',purpose:title,
            captionLines:['利用日：'+r.date,'有料道路：'+r.road,'現金通行料：'+r.amount.toLocaleString('ja-JP')+'円']
        }))},{inline:true});
    }
    return {validate,caption,photo,load,capture,show,init,pdf,mark};
})();
if(typeof module!=='undefined')module.exports=CashTollReceipts;
