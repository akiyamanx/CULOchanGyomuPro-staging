// The ordinary visit sync stays unchanged. Only an explicitly chosen, saved
// parking draft is sent; fetching it does not replace what's currently open.
const ReceiptPhotoSyncUI = (() => {
    let busy=false;
    const el=id=>document.getElementById(id);
    const status=message=>{el('receiptSyncStatus').textContent=message;};
    async function execute(fn) {
        if(!AppProfile.staging || busy)return;
        busy=true;el('receiptPhotoSync').setAttribute('aria-busy','true');
        try{await fn();}
        catch(error){status(error.message || '同期を完了できませんでした。');}
        finally{busy=false;el('receiptPhotoSync').setAttribute('aria-busy','false');}
    }
    async function connection() {
        const session=DriveTransfer.state().connected ? DriveTransfer.state() : await DriveTransfer.connect();
        if(!session.connected || !session.email)throw new Error('Google Driveへの接続を確認してください。');
        return {session,store:ReceiptPhotoDrive.open(session)};
    }
    function send(id) {
        return execute(async()=>{
            el('receiptSyncCandidates').replaceChildren();
            const {session,store}=await connection();
            const draft=await ExpenseDraftStore.get(id);
            if(!draft?.parkingReceipts?.items.length)throw new Error('先に領収書を選んで下書きを保存してください。');
            if(!confirm(session.email+' のDriveアプリ専用領域（お試し版）へ、この保存済み下書きと領収書 '+draft.parkingReceipts.items.length+'枚を送りますか？ 提出やメール送信はしません。')){
                status('取り消しました。送信していません。');return;
            }
            status('写真と下書きを同期中…');
            await ReceiptPhotoSync.send(draft,store);
            status('同期用に保存しました。もう一方のお試し版で「Driveの下書きを探す」を押してください。');
        });
    }
    function pick(ref,store) {
        return execute(async()=>{
            status('写真の同期を確認中…');
            const draft=await ReceiptPhotoSync.receive(ref.key,store);
            const outcome=await ExpenseDraftStore.importPhotoSnapshot(draft,ref.key);
            if(outcome==='conflict'){status('この下書きは端末に別の内容で保存されています。上書きしていません。');return;}
            if(outcome==='duplicate'){status('この下書きは取り込み済みです。件数は変わっていません。');return;}
            await ExpenseManager.renderDraftList();
            status('領収書 '+draft.parkingReceipts.items.length+'枚付きで取り込みました。下の一覧から「領収書PDFを見る」を押せます。');
        });
    }
    function list() {
        return execute(async()=>{
            const candidates=el('receiptSyncCandidates');candidates.replaceChildren();
            const {session,store}=await connection();
            status(session.email+' のお試し版の下書きを確認中…');
            const keys=await store.keys();
            if(keys.length>60)throw new Error('共有下書きが60版を超えています。お試し版での追加は中止してください。');
            const latest=new Map();
            let unavailable=0;
            for(const key of keys) {
                try {
                    const ref=await ReceiptPhotoSync.info(key,store), old=latest.get(ref.id);
                    if(!old || old.updatedAt<ref.updatedAt || old.updatedAt===ref.updatedAt && old.key<ref.key)latest.set(ref.id,ref);
                }catch(error){if(DriveTransfer.state().session!==session.session)throw error;unavailable++;}
            }
            for(const ref of [...latest.values()].sort((a,b)=>b.updatedAt-a.updatedAt)) {
                const li=document.createElement('li'), button=document.createElement('button');
                button.className='btn btn-secondary';button.type='button';button.textContent='写真付きで取り込む';
                button.addEventListener('click',()=>pick(ref,store));
                li.append(document.createTextNode((ref.company||'（行先未入力）')+' ｜ '+ref.dates+' ｜ '+ref.count+'枚 '),button);
                candidates.append(li);
            }
            status(session.email+'：'+(latest.size?'取り込む下書きを選んでください。':'まだ共有下書きが見つかりません。')+(unavailable?' 確認できない版が '+unavailable+'件あります。':''));
        });
    }
    document.addEventListener('DOMContentLoaded',()=>{
        if(!AppProfile.staging)return;
        el('receiptPhotoSync').hidden=false;
        el('receiptSyncFind').addEventListener('click',list);
        DriveTransfer.prepare().catch(()=>{});
    });
    return {send};
})();
