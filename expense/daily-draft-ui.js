const DailyDraftUI = (() => {
    const el=id=>document.getElementById(id);
    const enabled=()=>AppProfile.staging&&AppProfile.channel==='gyomupro-staging';
    const status=()=>el('dailyParkingStatus').value;
    const month=()=>el('dailyDraftMonth').value;
    let local=[], remote=[], remoteScope=null, busy=false;
    const say=message=>{el('dailyDraftStatus').textContent=message;};
    const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
    function button(label,action) {
        const b=node('button',label);b.type='button';b.className='btn btn-secondary';b.onclick=()=>run(action);return b;
    }
    async function run(action) {
        if(busy||ExpenseManager.isBusy())return;
        busy=true;el('dailyDraftCommands').disabled=true;el('dailyDraftPanel').setAttribute('aria-busy','true');
        try{await action();}catch(error){say(error.message||'操作できませんでした。');}
        finally{busy=false;el('dailyDraftCommands').disabled=false;el('dailyDraftPanel').removeAttribute('aria-busy');}
    }
    function selected(draft) {
        if(!enabled()||!el('dailyDraftEditor'))return;
        const daily=!!draft?.workDate;
        el('dailyDraftEditor').hidden=!!draft&&!daily;
        el('dailyDraftCreate').hidden=daily;
        el('draftReceiptCombinedOption').hidden=!daily;
        el('draftReceiptCombinedOption').disabled=!daily;
        el('dailyParkingStatus').value=daily?draft.parkingStatus:'waiting';
        if(daily){el('expDraftCopy').hidden=true;el('expDraftSave').textContent='この日別下書きを更新';}
    }
    function renderLocal(drafts) {
        if(!enabled()||!el('dailyDraftList'))return;
        local=drafts.filter(d=>d.workDate).sort((a,b)=>b.workDate.localeCompare(a.workDate));
        render();
    }
    function render() {
        const host=el('dailyDraftList'), cloud=el('dailyDriveList'), target=month();
        const checked=new Set([...host.querySelectorAll('input:checked')].map(x=>x.value));
        host.replaceChildren();cloud.replaceChildren();
        const rows=local.filter(d=>d.workDate.startsWith(target+'-'));
        if(!rows.length)host.append(node('p','この月の日別下書きはまだありません。'));
        for(const d of rows) {
            const box=node('li',''), title=node('strong',d.workDate+' ｜ '+DailyDraft.statuses[d.parkingStatus]);
            const supporting='領収書 '+d.receiptCount+'枚 ／ ETC '+d.etcCount+'件';
            const dayLabel=d.destCompany?d.destCompany+' ｜ ':'';
            box.append(title,node('p',dayLabel+supporting+(d.dailyDirty?' ／ 端末に保存・未同期':' ／ Drive同期済み')));
            const actions=node('div','');actions.className='daily-actions';
            actions.append(button('開く・修正',()=>ExpenseManager.loadDraft(d.id)),button('保存済みの内容をDriveへ',()=>send(d)));
            if(d.receiptCount)actions.append(button('領収書PDFを見る',()=>ExpenseManager.previewDraftReceipts(d.id)));
            if(!d.dailyBase)actions.append(button('未共有の下書きを削除',()=>ExpenseManager.deleteDraft(d.id,d)));
            box.append(actions);
            if(d.parkingStatus==='ready'&&!d.highwayHoldCount){
                const label=node('label',''), c=document.createElement('input');c.type='checkbox';c.value=d.id;c.checked=checked.has(d.id);
                label.append(c,document.createTextNode(' '+d.workDate+' を月別PDFに含める'));box.append(label);
            }
            host.append(box);
        }
        const account=DriveTransfer.state(), same=remoteScope?.month===target&&remoteScope?.email===account.email&&remoteScope?.session===account.session;
        if(!same)return;
        if(!remote.length)cloud.append(node('p','この月に同期された日別下書きはありません。'));
        for(const group of remote) {
            const b=node('li','');
            b.append(node('strong',group.date+' ｜ '+(group.head?DailyDraft.statuses[group.head.status]:'複数の更新を検出')));
            if(group.head)b.append(button('この日を端末に取り込む',()=>receive(group)));
            else b.append(node('p','両方の更新をDriveに保持しています。自動で置き換えません。'));
            cloud.append(b);
        }
    }
    async function connect() {
        const state=DriveTransfer.state();
        return state.connected?state:DriveTransfer.connect();
    }
    async function find(state=DriveTransfer.state()) {
        if(!state.connected)state=await connect();
        const target=month(), store=DailyDraftDrive.open(state);
        say('Driveを確認中…');
        const list=await store.list(target);
        if(month()!==target)return;
        remote=list;remoteScope={...state,month:target};render();
        say(state.email+'：'+list.length+'日分を確認しました。');
    }
    function accountMatch(d,state) {
        if(d?.dailyAccount&&d.dailyAccount!==state.email)throw new Error('この下書きを同期したGoogleアカウントと異なります。端末のデータはそのままです。');
    }
    function unchanged(d,listItem) {
        return d?.updatedAt===listItem.updatedAt&&(d.dailyBase||'')===(listItem.dailyBase||'');
    }
    async function send(listItem) {
        // Connect before awaiting a local read so the Google popup keeps the button gesture.
        const state=await connect(), store=DailyDraftDrive.open(state);
        const draft=await ExpenseDraftStore.get(listItem.id);
        if(!unchanged(draft,listItem))throw new Error('端末の下書きが変わりました。一覧を読み直してください。');
        accountMatch(draft,state);
        if(!confirm(draft.workDate+' の保存済み下書き・選んだ証憑を '+state.email+' のDriveの非公開領域へ同期しますか？ 未保存の変更は送りません。'))return;
        say('保存済みの下書きを同期中…');
        const hash=await store.send(draft);
        await ExpenseDraftStore.syncDaily({...draft,dailyBase:hash,dailyAccount:state.email,dailyDirty:false},draft,store.check);
        const saved=await ExpenseDraftStore.get(draft.id);
        ExpenseManager.refreshDailyBaseline(draft,saved);
        await ExpenseManager.renderDraftList();
        try {await find(state);}catch(_){/* saved and verified; only refreshing the list failed */}
        say(draft.workDate+' を '+state.email+' に同期しました。別の端末で同じアカウントのDriveを確認できます。');
    }
    async function receive(group) {
        const state=DriveTransfer.state();
        if(!remoteScope||remoteScope.session!==state.session||remoteScope.email!==state.email||remoteScope.month!==month())
            throw new Error('接続先が変わりました。Driveをもう一度確認してください。');
        const store=DailyDraftDrive.open(state), id=DailyDraft.id(group.date);
        const local=await ExpenseDraftStore.get(id);
        accountMatch(local,state);
        if(local?.dailyBase===group.head.hash&&!local.dailyDirty){say('この版は端末に保存済みです。');return;}
        if(ExpenseManager.activeDraft()?.id===id)
            throw new Error('この日は編集中です。必要な変更を保存し、「別の日の入力を始める」で閉じてから取り込んでください。');
        say('Driveの下書きを確認中…');
        const data=await store.receive(group.date,group.head.hash);
        if(local){
            const same=await DailyDraft.signature(local)===data.head.content;
            if(!same&&(local.dailyDirty||!data.versions.has(local.dailyBase)))
                throw new Error('この日には端末だけの変更があります。Driveの版と両方を残し、上書きはしません。');
        }
        if(!confirm(group.date+' のDrive下書きを端末に保存しますか？ 他の日の下書きは変更しません。'))return;
        await ExpenseDraftStore.syncDaily({...data.draft,createdAt:local?.createdAt||Date.now(),
            dailyBase:data.head.hash,dailyAccount:state.email,dailyDirty:false},local,store.check);
        await ExpenseManager.renderDraftList();say(group.date+' を端末に保存しました。「開く・修正」で続けられます。');
    }
    async function pdf() {
        const target=month(), ids=[...el('dailyDraftList').querySelectorAll('input:checked')].map(c=>c.value);
        if(!ids.length)throw new Error('月別PDFに含めたい確認済みの日にチェックを付けてください。');
        const drafts=await Promise.all(ids.map(id=>ExpenseDraftStore.get(id)));
        if(drafts.some((d,i)=>!unchanged(d,local.find(l=>l.id===ids[i]))))throw new Error('下書きが変更されました。一覧を開き直してください。');
        if(ExpenseManager.activeDraft()?.id && ids.includes(ExpenseManager.activeDraft().id) &&
            !confirm('PDFには保存済みの内容を使います。画面に未保存の変更があれば先に保存してください。続けますか？'))return;
        const linked=drafts.filter(d=>d.dailyBase);
        if(linked.length){
            const state=DriveTransfer.state();
            if(state.connected){
                linked.forEach(d=>accountMatch(d,state));
                const cloud=await DailyDraftDrive.open(state).list(target);
                if(linked.some(d=>cloud.find(g=>g.date===d.workDate)?.head?.hash!==d.dailyBase))
                    throw new Error('Driveに新しい版または競合があります。該当日の内容を確認してからPDFにしてください。');
            }else if(!confirm('Driveに接続していないため、他の端末の更新は確認できません。端末に保存した内容でPDFを作りますか？'))return;
        }
        if(await ExpensePdf.dailyPdf(drafts,target))say('チェックした'+drafts.length+'日分の精算書PDFを作成しました。');

    }
    function init() {
        if(!enabled()||!el('dailyDraftPanel'))return;
        el('dailyDraftPanel').hidden=false;el('dailyDraftEditor').hidden=false;
        el('dailyDraftMonth').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'}).slice(0,7);
        el('dailyDraftMonth').onchange=()=>{remote=[];remoteScope=null;render();say('');};
        el('dailyDraftCreate').onclick=()=>ExpenseManager.saveDraft({daily:true});
        el('dailyDraftFind').onclick=()=>run(()=>find());
        el('dailyDraftPdf').onclick=()=>run(pdf);
        el('dailyDraftNew').onclick=()=>ExpenseManager.clearAll();
        if(typeof DriveTransfer!=='undefined')DriveTransfer.prepare().catch(()=>{});
        render();
    }
    document.addEventListener('DOMContentLoaded',init);
    function showMonth(date) {
        if(month()===date.slice(0,7))return;
        el('dailyDraftMonth').value=date.slice(0,7);remote=[];remoteScope=null;say('');
    }
    return {enabled,status,selected,renderLocal,showMonth};
})();
