const DailyDraftUI = (() => {
    const el=id=>document.getElementById(id);
    const enabled=()=>AppProfile.staging&&AppProfile.channel==='gyomupro-staging';
    const status=()=>el('dailyParkingStatus').value;
    const month=()=>el('dailyDraftMonth').value;
    let local=[], remote=[], remoteScope=null, busy=false, correcting=null;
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
        if(daily){
            el('expDraftCopy').hidden=true;el('expDraftSave').textContent='この日別下書きを更新';
            el('expDraftSaveHint').textContent=draft.workDate+' の下書きを編集中。日付を直すときは、下の一覧で「日付を訂正」を選んでください。';
        }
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
        const all=local.filter(d=>d.workDate.startsWith(target+'-'));
        const rows=all.filter(d=>!d.dailyTrashed), trash=el('dailyTrashList');
        trash.replaceChildren();
        const discarded=all.filter(d=>d.dailyTrashed);
        el('dailyTrash').querySelector('summary').textContent='日別下書きのゴミ箱（'+discarded.length+'件）';
        if(!discarded.length)trash.append(node('li','この月のゴミ箱は空です。'));
        for(const d of discarded){
            const box=node('li',''), actions=node('div','');actions.className='daily-actions';
            box.append(node('strong',d.workDate+' ｜ ゴミ箱'),node('p',(d.destCompany?d.destCompany+' ｜ ':'')+
                (d.dailyCorrectedTo?'訂正先：'+d.dailyCorrectedTo+' ／ ':'')+
                (d.dailyDirty?'端末に保存・未同期':'Drive同期済み')));
            actions.append(button('元に戻す',()=>setTrash(d,false)));
            if(d.receiptCount)actions.append(button('領収書PDFを見る',()=>ExpenseManager.previewDraftReceipts(d.id)));
            if(d.dailyBase || d.dailyCorrectedTo)actions.append(button('ゴミ箱の状態をDriveへ',()=>send(d)));
            actions.append(button('完全に削除',()=>purgeLocal(d)));
            box.append(actions);trash.append(box);
        }
        if(!rows.length)host.append(node('p','この月の日別下書きはまだありません。'));
        for(const d of rows) {
            const box=node('li',''), title=node('strong',d.workDate+' ｜ '+DailyDraft.statuses[d.parkingStatus]);
            const supporting='領収書 '+d.receiptCount+'枚 ／ ETC '+d.etcCount+'件';
            const dayLabel=d.destCompany?d.destCompany+' ｜ ':'';
            box.append(title,node('p',dayLabel+supporting+(d.dailyDirty?' ／ 端末に保存・未同期':' ／ Drive同期済み')));
            const actions=node('div','');actions.className='daily-actions';
            actions.append(button('開く・修正',()=>ExpenseManager.loadDraft(d.id)),button('保存済みの内容をDriveへ',()=>send(d)));
            if(d.receiptCount)actions.append(button('領収書PDFを見る',()=>ExpenseManager.previewDraftReceipts(d.id)));
            actions.append(button('日付を訂正',()=>openCorrection(d)),button('ゴミ箱へ移す',()=>setTrash(d,true)));
            box.append(actions);
            if(d.parkingStatus==='ready'&&!d.highwayHoldCount){
                const label=node('label',''), c=document.createElement('input');c.type='checkbox';c.value=d.id;c.checked=checked.has(d.id);
                label.append(c,document.createTextNode(' '+d.workDate+' を月別PDFに含める'));box.append(label);
            }
            host.append(box);
        }
        const account=DriveTransfer.state(), same=remoteScope?.month===target&&remoteScope?.email===account.email&&remoteScope?.session===account.session;
        if(!same)return;
        const visible=remote.filter(g=>g.head?.status!=='purged'||g.chain.length>1||all.some(d=>d.workDate===g.date));
        if(!visible.length)cloud.append(node('p','この月に同期された日別下書きはありません。'));
        for(const group of visible) {
            const b=node('li','');
            if(group.head?.status==='purged'){
                b.append(node('strong',group.date+(group.chain.length>1?' ｜ 削除処理中':' ｜ 完全削除済み')));
                if(group.chain.length>1)b.append(button('Driveの完全削除を再開',()=>resumePurge(group)));
                if(group.chain.length===1&&all.some(d=>d.workDate===group.date&&d.dailyBase))b.append(button('削除をこの端末に反映',()=>receive(group)));
                cloud.append(b);continue;
            }
            b.append(node('strong',group.date+' ｜ '+(group.head?(group.head.status==='trash'?'ゴミ箱':DailyDraft.statuses[group.head.status]):'複数の更新を検出')));
            if(group.head)b.append(button(group.head.status==='trash'?'ゴミ箱の状態を端末に取り込む':'この日を端末に取り込む',()=>receive(group)));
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
    async function current(listItem) {
        const draft=await ExpenseDraftStore.get(listItem.id);
        if(!unchanged(draft,listItem))throw new Error('端末の下書きが変わりました。一覧を読み直してください。');
        return draft;
    }
    const activeNote=id=>ExpenseManager.activeDraft()?.id===id?' 画面の未保存の入力は閉じます。保存した内容だけを使います。':'';
    function openCorrection(d) {
        correcting=d;
        el('dailyCorrectSource').textContent=d.workDate+' の保存済み下書きの日付を訂正します。訂正前の控えはゴミ箱に残ります。';
        el('dailyCorrectDate').value=d.workDate;
        el('dailyCorrectForm').hidden=false;
        el('dailyCorrectDate').focus();
    }
    function closeCorrection(){correcting=null;el('dailyCorrectForm').hidden=true;}
    async function correct() {
        if(!correcting)return;
        const draft=await current(correcting), date=el('dailyCorrectDate').value;
        DailyDraft.correct(draft,date,Date.now());
        if(!confirm(draft.workDate+' → '+date+' に訂正しますか？ 旧日付はゴミ箱に移り、新しい下書きは確認途中になります。'+activeNote(draft.id)))return;
        let check, state=DriveTransfer.state();
        if(draft.dailyBase || state.connected){
            if(!state.connected)state=await connect();
            accountMatch(draft,state);
            const store=DailyDraftDrive.open(state), from=(await store.list(draft.workDate.slice(0,7))).find(g=>g.date===draft.workDate),
                to=(await store.list(date.slice(0,7))).find(g=>g.date===date);
            if((from?.head?.hash||'')!==(draft.dailyBase||'')||(from&&!from.head))
                throw new Error('訂正前の日付はDriveで更新されています。先に最新の版を確認してください。');
            if(to)throw new Error('Driveの訂正先に下書きまたはゴミ箱の控えがあります。上書きしません。');
            check=store.check;
        }
        await ExpenseManager.withDailyChange(draft.id,()=>ExpenseDraftStore.correctDaily(draft,date,check));
        closeCorrection();showMonth(date);await ExpenseManager.renderDraftList();
        say(date+' に訂正しました。元の下書きは '+draft.workDate+' のゴミ箱にあります。'+
            (draft.dailyBase?' 他の端末へは、新しい日付を送る前に、旧日付のゴミ箱の状態をDriveへ同期してください。':''));
    }
    async function setTrash(listItem,trashed) {
        const draft=await current(listItem);
        if(!!draft.dailyTrashed===trashed)return;
        if(!trashed&&draft.dailyCorrectedTo){
            const target=await ExpenseDraftStore.get(DailyDraft.id(draft.dailyCorrectedTo));
            if(target&&!target.dailyTrashed)throw new Error('訂正先 '+draft.dailyCorrectedTo+' が一覧にあります。二重計上を防ぐため、そちらを先にゴミ箱へ移してください。');
            if(draft.dailyBase){
                const state=await connect();accountMatch(draft,state);
                const groups=await DailyDraftDrive.open(state).list(draft.dailyCorrectedTo.slice(0,7));
                const shared=groups.find(g=>g.date===draft.dailyCorrectedTo);
                if(shared&&shared.head?.status!=='trash')throw new Error('訂正先がDriveにあります。先に訂正先のゴミ箱の状態を同期してください。');
            }
        }
        if(!confirm(draft.workDate+(trashed?' をゴミ箱へ移しますか？ 元に戻せます。':' をゴミ箱から元に戻しますか？')+activeNote(draft.id)))return;
        const updated={...draft,dailyTrashed:trashed,dailyCorrectedTo:undefined,dailyDirty:true};
        await ExpenseManager.withDailyChange(draft.id,()=>ExpenseDraftStore.syncDaily(updated,draft,()=>{}));
        if(trashed)el('dailyTrash').open=true;
        await ExpenseManager.renderDraftList();
        say(draft.workDate+(trashed?' をゴミ箱に移しました。':' を元に戻しました。')+(draft.dailyBase?' 別の端末へは、Driveにも状態を送ってください。':''));
    }
    async function purgeLocal(listItem) {
        const draft=await current(listItem);
        if(!draft.dailyTrashed)throw new Error('ゴミ箱にある下書きだけ完全削除できます。');
        const linked=!!draft.dailyBase;
        if(!confirm(draft.workDate+' の下書きと下書きに付けた控えを、'+(linked?'この端末とDriveから':'この端末から')+
            '完全に削除しますか？ 元に戻せません。原本の領収書やETC証明書は削除しません。'))return;
        if(linked){
            const state=await connect(), store=DailyDraftDrive.open(state);
            accountMatch(draft,state);
            if(draft.dailyDirty)throw new Error('先に「ゴミ箱の状態をDriveへ」を押してください。');
            const remote=(await store.list(draft.workDate.slice(0,7))).find(x=>x.date===draft.workDate);
            if(remote?.head?.status!=='trash'||remote.head.hash!==draft.dailyBase)
                throw new Error('Driveの版が異なります。Driveの一覧を確認してください。');
            say('Driveの下書きと過去の版を削除中…');
            await store.purge(remote.date,remote.head.hash);
            store.check();
            await ExpenseDraftStore.remove(draft.id,draft,store.check);
            await ExpenseManager.renderDraftList();
            try{await find(state);}catch(_){}
        }else{
            await ExpenseDraftStore.remove(draft.id,draft);
            await ExpenseManager.renderDraftList();
        }
        say(draft.workDate+' を'+(linked?'端末とDrive':'この端末')+'から完全に削除しました。'+
            (linked?' 別の端末に控えがある場合は、その端末で削除を反映してください。':''));
    }
    async function resumePurge(group) {
        const state=DriveTransfer.state(), store=DailyDraftDrive.open(state);
        if(!confirm(group.date+' のDriveの削除を再開しますか？ 元に戻せません。'))return;
        await store.purge(group.date,group.head.hash);
        await find(state);say(group.date+' のDriveの完全削除が完了しました。');
    }
    async function send(listItem) {
        // Connect before awaiting a local read so the Google popup keeps the button gesture.
        const state=await connect(), store=DailyDraftDrive.open(state);
        const draft=await ExpenseDraftStore.get(listItem.id);
        if(!unchanged(draft,listItem))throw new Error('端末の下書きが変わりました。一覧を読み直してください。');
        accountMatch(draft,state);
        if(!draft.dailyTrashed&&draft.dailyCorrectedFrom){
            const previous=(await store.list(draft.dailyCorrectedFrom.slice(0,7))).find(g=>g.date===draft.dailyCorrectedFrom);
            if(!['trash','purged'].includes(previous?.head?.status))
                throw new Error('訂正前 '+draft.dailyCorrectedFrom+' のゴミ箱の状態を先にDriveへ同期してください。');
        }
        let newAfterPurge='';
        if(!draft.dailyBase&&!draft.dailyTrashed){
            const day=(await store.list(draft.workDate.slice(0,7))).find(g=>g.date===draft.workDate);
            if(day?.head?.status==='purged'){
                if(day.chain.length!==1)throw new Error('Driveで削除が完了するまで新しい下書きは同期できません。');
                if(!confirm('この日はDriveで完全削除済みです。以前の内容ではなく、新しく作った下書きとして同期しますか？'))return;
                newAfterPurge=day.head.hash;
            }
        }
        if(!confirm(draft.workDate+' の保存済み下書き・選んだ証憑を '+state.email+' のDriveの非公開領域へ同期しますか？ 未保存の変更は送りません。'))return;
        say('保存済みの下書きを同期中…');
        const hash=await store.send(draft,{newAfterPurge});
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
        if(data.draft.dailyPurged){
            if(!local||!local.dailyBase)throw new Error('この端末に同期済みの控えはありません。');
            if(local.dailyDirty)throw new Error('この端末の変更を守るため、Driveの削除を自動で反映できません。');
            if(!confirm(group.date+' はDriveで完全削除済みです。この端末の同期済みの控えも完全に削除しますか？'))return;
            store.check();
            await ExpenseDraftStore.remove(id,local,store.check);
            await ExpenseManager.renderDraftList();say(group.date+' の削除をこの端末に反映しました。');return;
        }
        if(local){
            const same=await DailyDraft.signature(local)===data.head.content;
            if(!same&&(local.dailyDirty||!data.versions.has(local.dailyBase)))
                throw new Error('この日には端末だけの変更があります。Driveの版と両方を残し、上書きはしません。');
        }
        if(!confirm(group.date+' のDrive下書きを端末に保存しますか？ 他の日の下書きは変更しません。'))return;
        await ExpenseDraftStore.syncDaily({...data.draft,createdAt:local?.createdAt||Date.now(),
            dailyBase:data.head.hash,dailyAccount:state.email,dailyDirty:false},local,store.check);
        await ExpenseManager.renderDraftList();
        if(data.draft.dailyTrashed)el('dailyTrash').open=true;
        say(group.date+(data.draft.dailyTrashed?' のゴミ箱の状態をこの端末に反映しました。':' を端末に保存しました。「開く・修正」で続けられます。'));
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
        if(drafts.some(d=>d.dailyTrashed))throw new Error('ゴミ箱の下書きは出力できません。');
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
        el('dailyCorrectApply').onclick=()=>run(correct);
        el('dailyCorrectCancel').onclick=closeCorrection;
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
