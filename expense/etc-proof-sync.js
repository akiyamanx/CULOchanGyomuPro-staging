// Explicit upload/download of the source PDF. Never syncs expense decisions or sends email.
const EtcProofSync = (() => {
    const enabled=()=>AppProfile.staging && AppProfile.channel==='gyomupro-staging';
    let host,actions,list,filter,status,select,entries=[],listedSession=null,busy=false;
    const el=(tag,label)=>{const n=document.createElement(tag);if(label)n.textContent=label;return n;};
    const button=(label,fn)=>{const b=el('button',label);b.type='button';b.className='btn btn-secondary';b.onclick=fn;return b;};
    const message=text=>{status.textContent=text;};
    function setLive(live) {if(host)host.hidden=!live;}
    function check(session) {
        const now=DriveTransfer.state();
        if(!now.connected || now.session!==session.session || now.email!==session.email)
            throw new Error('接続先が変わりました。もう一度「Driveの証明書を探す」を押してください。');
    }
    async function connect() {
        const current=DriveTransfer.state();
        const session=current.connected?current:await DriveTransfer.connect();
        return {session,store:EtcProofDrive.open(session)};
    }
    async function run(fn) {
        if(busy)return;
        busy=true;host.setAttribute('aria-busy','true');
        try{await actions.run(fn);}
        catch(e){message(e.message||'ETC利用証明書の同期を完了できませんでした。');}
        finally{busy=false;host.setAttribute('aria-busy','false');}
    }
    function show(items) {
        list.replaceChildren();
        const month=filter.value;
        const filtered=items.filter(item=>!month || item.first.slice(0,7)<=month&&item.last.slice(0,7)>=month);
        filtered.forEach(item=>{
            const li=el('li'),p=el('p',item.first+(item.last!==item.first?' 〜 '+item.last:'')+' ｜ '+item.count+'件');
            const buttons=el('div');buttons.className='etc-toolbar';
            buttons.append(button('取り込んで日別に確認',()=>get(item,false)),button('原本PDFを保存',()=>get(item,true)));
            li.append(p,buttons);list.append(li);
        });
        if(!filtered.length)list.append(el('li','該当する証明書はありません。'));
    }
    function find() {
        return run(async()=>{
            list.replaceChildren();entries=[];listedSession=null;
            const {session,store}=await connect();
            message('Driveの証明書を確認中…');
            entries=await store.list();
            check(session);listedSession=session;show(entries);message(session.email+'：同期済み '+entries.length+'ファイル');
        });
    }
    function get(item,download) {
        const session=listedSession;if(!session)return;
        return run(async()=>{
            check(session);
            message('原本PDFを確認中…');
            const pdf=await EtcProofDrive.open(session).read(item.key);
            check(session);
            const file=new File([pdf],'ETC利用証明書_'+item.first+'_'+item.last+'.pdf',{type:'application/pdf'});
            if(download){
                const url=URL.createObjectURL(file),a=el('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();
                setTimeout(()=>URL.revokeObjectURL(url),30000);
                message('原本PDFの保存を開始しました。このPDFには表示期間内の複数日の明細が含まれることがあります。');return;
            }
            const records=await EtcPdfReader.read(file,message,new AbortController().signal);
            check(session);
            const added=await actions.importFile(records);
            message(added+'件を追加しました。取り込み済みの明細・確認内容は変更していません。「明細のある日」で作業日を選べます。');
        });
    }
    function send() {
        const files=[...select.files];
        if(!files.length){message('先にETC利用証明書PDFを選んでください。');return;}
        if(files.length>12){message('一度に選べるのは12ファイルまでです。複数回に分けてください。');return;}
        return run(async()=>{
            const {session,store}=await connect();
            if(!confirm(session.email+' のDriveアプリ専用領域（お試し版）に、選んだ利用証明書PDF '+files.length+'ファイルを原本のまま保管しますか？ 個人利用分が含まれていればその分も保管されます。提出・メール送信はしません。')){
                message('取り消しました。Driveには保存していません。');return;
            }
            let saved=0,reused=0,added=0,localFailed=0;
            const errors=[];
            for(const [i,file] of files.entries()) {
                try{check(session);} catch(e){errors.push(e.message+' 残りのファイルは処理していません。');break;}
                try {
                    const records=await EtcPdfReader.read(file,s=>message((i+1)+'/'+files.length+'：'+s),new AbortController().signal);
                    const item=await store.put(file,records);
                    item.reused?reused++:saved++;
                    check(session);
                    try{added+=await actions.importFile(records);}
                    catch(e){localFailed++;errors.push((i+1)+'番目の端末取込：'+e.message);}
                } catch(e){errors.push((i+1)+'番目：'+e.message);}
            }
            const summary='Drive：新規 '+saved+'、保存済み '+reused+'ファイル。端末：新規 '+added+'件。';
            if(errors.length){message(summary+(localFailed?' Driveに保存済みでも、端末には取り込めなかったファイルがあります。':'')+' '+errors.join(' ／ '));}
            else {
                select.value='';message(summary+' 別の端末で「Driveの証明書を探す」を押してください。');
            }
        });
    }
    function mount(callbacks) {
        if(!enabled())return;
        actions=callbacks;host=el('details');host.id='etcProofSync';host.className='etc-plan';
        const heading=el('summary','利用証明書を端末間で同期（Drive）');
        const intro=el('p','ETC利用照会の「利用証明書発行」で保存したPDFを選びます。月の一覧PDF（利用明細PDF出力）とは別です。作業日だけの提出用PDFは、下で日付と対象を確認して作ります。');
        const toolbar=el('div');toolbar.className='etc-toolbar';
        const attachment=el('label','利用証明書PDF（複数可）');
        select=el('input');select.type='file';select.accept='.pdf,application/pdf';select.multiple=true;select.id='etcProofFiles';
        attachment.append(select);
        toolbar.append(attachment,button('選んだPDFをDriveに保存',send));
        const browse=el('div');browse.className='etc-toolbar';
        const monthLabel=el('label','表示する月（任意）');
        filter=el('input');filter.type='month';filter.id='etcProofMonth';filter.onchange=()=>{if(listedSession)show(entries);};monthLabel.append(filter);
        browse.append(button('Driveの証明書を探す',find),monthLabel);
        status=el('p');status.id='etcProofSyncStatus';status.setAttribute('role','status');
        list=el('ul');list.id='etcProofSyncList';
        host.append(heading,intro,toolbar,browse,status,list);
        document.getElementById('etcControls').insertBefore(host,document.getElementById('etcDate').closest('.etc-toolbar'));
        DriveTransfer.prepare().catch(()=>{});
    }
    return {mount,setLive};
})();
