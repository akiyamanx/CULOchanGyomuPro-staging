const DailyDraftUI = (() => {
    const el=id=>document.getElementById(id);
    const enabled=()=>AppProfile.staging&&AppProfile.channel==='gyomupro-staging';
    const status=()=>el('dailyParkingStatus').value;
    const overnight=()=>!!el('dailyOvernight')?.checked;
    const month=()=>el('dailyDraftMonth').value;
    let local=[], remote=[], remoteScope=null, busy=false, correcting=null;
    const trashSyncLabel='ゴミ箱への移動をDriveに反映';
    let origin=null, notice=null, guideDate='', guideSnapshot=null, guideBaseline=null;
    const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
    function placeNotice(){
        const panel=el('expenseOverview'), status=el('dailyDraftStatus');
        const anchors=[...panel.querySelectorAll('[data-feedback]')];
        const target=notice?.scope && (anchors.find(x=>x.dataset.feedback===notice.scope.key)||el(notice.scope.fallback));
        for(const n of new Set([...anchors,...['dailyListResult','dailyTrashResult','dailyDriveResult','dailyCorrectionResult','dailyPdfResult'].map(el)])){
            const active=n===target&&!!notice?.message;
            n.hidden=!active;n.textContent=active?notice.message:'';
            n.classList.toggle('daily-feedback-error',!!(active&&notice.error));
        }
        status.classList.toggle('sr-only',!!target||!notice?.message);
        status.classList.toggle('daily-feedback-error',!!notice?.error&&!target);
        status.textContent=notice?.message||'';
    }
    function say(message,error=false){
        notice={message,error,scope:origin};placeNotice();
    }
    const scope=(kind,id,fallback)=>({key:kind+':'+id,fallback});
    function addFeedback(host,key){
        const p=node('p','');p.dataset.feedback=key;p.className='daily-feedback';p.hidden=true;host.append(p);
    }
    function button(label,action,source=null) {
        const b=node('button',label);b.type='button';b.className='btn btn-secondary';b.onclick=()=>run(action,source,label);return b;
    }
    function actionControl(label,action,source,style='btn btn-secondary'){
        const item=node('div','');item.className='daily-action-control';
        const key=source.key+':'+label;
        const control=button(label,action,{...source,key});control.className=style;
        item.append(control);addFeedback(item,key);
        return item;
    }
    async function run(action,source=null,label='操作') {
        if(busy)return;
        origin=source;
        if(ExpenseManager.isBusy()){
            say('別の処理が進行中です。終わってから「'+label+'」をもう一度押してください。',true);origin=null;return;
        }
        busy=true;el('dailyDraftCommands').disabled=true;el('dailyDraftPdf').disabled=true;
        const progress=label+'：処理中…';say(progress);
        try{await action();if(notice?.message===progress)say(label+'：完了しました。');}
        catch(error){say(error.message||'操作できませんでした。もう一度お試しください。',true);}
        finally{busy=false;el('dailyDraftCommands').disabled=false;el('dailyDraftPdf').disabled=false;origin=null;}
    }
    function reportSave(message,error=false){
        const result=el('dailyDraftSaveResult');result.textContent=message;result.hidden=false;
        result.classList.toggle('daily-feedback-error',error);
    }
    const skip=()=>say('キャンセルしました。変更はありません。');
    const formatted=(value,unit)=> {
        if(value==null||value==='')return '未入力';
        return String(value).split(/[,、，]/).map(x=>Number(x.trim()).toLocaleString('ja-JP')+unit).join(' ＋ ');
    };
    async function showTrashDetails(d,button,details){
        if(!details.hidden){details.hidden=true;button.textContent='内容を見る';button.setAttribute('aria-expanded','false');say('');return;}
        const saved=await current(d);
        if(!saved.dailyTrashed)throw new Error('この下書きはゴミ箱にありません。一覧を開き直してください。');
        if(saved.overnight){await packetDetail(d,details);button.textContent='内容を閉じる';button.setAttribute('aria-expanded','true');return;}
        const row=HighwayReview.unpack(saved.rows[0]), toll=HighwayReview.status(row.highwayReview);
        const tollNote=toll==='hold'?'（保留・精算には未反映）':toll==='excluded'?'（対象外）':'';
        const list=node('dl','');
        const pairs=[
            ['作業日',saved.workDate],
            ['行先',row.destCompany||saved.destCompany||saved.destination||'未入力'],
            ['住所',row.destAddress||saved.destAddress||'未入力'],
            ['確認状態',DailyDraft.statuses[saved.parkingStatus]||'未確認'],
            ['走行距離・地図の参考値',formatted(row.distance,' km')],
            ['走行距離・実測',formatted(row.measuredDistance,' km')],
            ['距離に応じた交通費',formatted(row.gasCost,'円')],
            ['ETC・高速代',formatted(row.highway,'円')+tollNote],
            ['駐車場代',formatted(row.parking,'円')],
            ...[['その他','other'],['船','ship'],['電車','train'],['航空','air'],['宿泊','hotel']]
                .filter(([,k])=>row[k]!=null&&row[k]!=='').map(([label,k])=>[label,formatted(row[k],'円')])
        ];
        pairs.forEach(([k,v])=>list.append(node('dt',k),node('dd',v)));
        const receipts=saved.parkingReceipts?.items||[], etc=saved.etcEvidence?.records||[];
        details.replaceChildren(node('p','閲覧のみ。通常の一覧や月別PDFには戻りません。'),list,node('strong','添付：領収書 '+receipts.length+'枚 ／ ETC '+etc.length+'件'));
        if(receipts.length||etc.length){
            const files=node('ul','');
            receipts.forEach((item,i)=>files.append(node('li','領収書 '+(i+1)+'：'+(item.ocrStore||item.visitCompany||'店名なし')+' ／ '+formatted(item.amount,'円'))));
            etc.forEach((item,i)=>files.append(node('li','ETC '+(i+1)+'：'+([item.entry,item.exit].filter(Boolean).join(' → ')||item.visitCompany||'区間なし')+' ／ '+formatted(item.amount,'円')+(item.owner==='hold'?'（保留）':item.owner==='other'?'（対象外）':''))));
            details.append(files);
        }
        details.hidden=false;button.textContent='内容を閉じる';button.setAttribute('aria-expanded','true');say('');
    }
    function label(draft) {
        const end=draft.through||(draft.overnight&&draft.rows?.at(-1)?.date);
        return end ? draft.workDate+'〜'+end+'（泊まり）' : draft.workDate;
    }
    async function packetDetail(item,host) {
        if(!host.hidden){host.hidden=true;return;}
        const saved=await current(item);
        packetContents(saved,host);
    }
    function packetContents(saved,host,{readOnly=false}={}) {
        const data=DailyDraft.compact(saved);
        const heading=node('h5',label(saved)+' の保存内容');
        const note=node('p',saved.dailyTrashed?'ゴミ箱・閲覧のみ。':'保存済みの控え。提出は行いません。');
        const actions=node('div','');actions.className='daily-actions';
        const source=scope('local',saved.id,'dailyListResult');
        if(!readOnly){
            actions.append(actionControl('精算書を見る',()=>ExpensePdf.openSavedPacket(saved),source));
            if(data.parkingReceipts.items.length)actions.append(actionControl('駐車場利用明細を見る',async()=>{await ParkingPdf.generate(data.parkingReceipts,{inline:true});},source));
        }
        const cash=data.cashTollReceipts||[], toll=node('details','');
        if(cash.length){
            toll.append(node('summary','現金の通行券（'+cash.length+'枚）'));
            if(!readOnly)toll.append(actionControl('現金の通行券PDFを見る',()=>CashTollReceipts.pdf(cash),source));
            for(const item of cash){
                const entry=node('details','');
                entry.append(node('summary',CashTollReceipts.caption(item)),CashTollReceipts.photo(item));
                toll.append(entry);
            }
        }
        const parking=node('details','');parking.append(node('summary','駐車場の領収書（'+data.parkingReceipts.items.length+'枚）'));
        const etc=node('details','');etc.append(node('summary','ETC利用明細（'+(data.etcEvidence?.records.length||0)+'件）'));
        const add=(section,items,summary)=>{
            if(!items.length){section.append(node('p','未登録（該当なしの場合もあります）'));return;}
            for(const item of items){
                const entry=node('details',''),line=node('summary',summary(item));entry.append(line);
                if(item.imageDataUrl){const img=node('img','');img.src=item.imageDataUrl;img.alt='保存した利用証明書・領収書の控え';img.loading='lazy';img.className='daily-proof-image';entry.append(img);}
                else entry.append(node('p','証明書画像は未登録です。'));
                section.append(entry);
            }
        };
        add(parking,data.parkingReceipts.items,r=>r.date+' ｜ '+formatted(r.amount,'円'));
        add(etc,data.etcEvidence?.records||[],r=>r.date+' '+r.time+' ｜ '+[r.entry,r.exit].filter(Boolean).join(' → ')+' ｜ '+formatted(r.amount,'円')+(!r.confirmed?'（要確認）':r.owner==='other'?'（対象外）':''));
        host.replaceChildren(heading,note,actions,parking,etc,...(cash.length?[toll]:[]));host.hidden=false;
        if(!readOnly)for(const copy of [...(saved.dailyDeviceCopies||[])].reverse()){
            const details=node('details','');details.append(node('summary','取り込み前の端末控え（'+new Date(copy.updatedAt).toLocaleString('ja-JP')+'）'));
            const content=node('div','');
            content.append(document.createTextNode('閲覧用。精算やDriveの日別一覧には入りません。'));
            content.append(compareSummary(copy));
            const files=node('div','');packetContents(copy,files,{readOnly:true});
            details.append(content,files);host.append(details);
        }
    }
    function compareSummary(draft){
        const data=DailyDraft.compact(draft),list=node('ul','');
        list.append(node('li','領収書 '+data.parkingReceipts.items.length+'枚 ／ ETC '+(data.etcEvidence?.records.length||0)+'件'+(data.cashTollReceipts?.length?' ／ 現金の通行券 '+data.cashTollReceipts.length+'枚':'')));
        if(data.destCompany||data.destAddress)list.append(node('li',data.destCompany||data.destAddress));
        for(const packed of data.rows){
            const r=HighwayReview.unpack(packed);
            const rest=[['その他','other'],['船','ship'],['電車','train'],['航空','air'],['宿泊','hotel']].filter(([,k])=>r[k]!=null&&r[k]!=='').map(([title,k])=>title+' '+formatted(r[k],'円'));
            list.append(node('li',r.date+'：駐車場 '+formatted(r.parking,'円')+' ／ 距離 '+formatted(r.measuredDistance??r.distance,' km')+' ／ 高速代 '+formatted(r.highway,'円')+(HighwayReview.status(r.highwayReview)==='hold'?'（保留）':HighwayReview.status(r.highwayReview)==='excluded'?'（対象外）':'')+(rest.length?' ／ '+rest.join(' ／ '):'')));
            if(r.highwayReview?.reason)list.append(node('li','確認メモ：'+r.highwayReview.reason));
        }
        return list;
    }
    function compareView(panel,device,drive,apply){
        panel.className='daily-packet-detail';
        panel.replaceChildren(node('h5',drive.workDate+' のDrive版を確認'));
        if(device){
            panel.append(node('strong','いまの端末'),compareSummary(device));
        }
        panel.append(node('strong','Driveの版'),compareSummary(drive));
        const preview=node('details',''), files=node('div','');
        preview.append(node('summary','Driveの領収書・ETCを見る'),files);
        packetContents(drive,files,{readOnly:true});panel.append(preview);
        panel.append(node('p',device?'取り込んでも、今の保存済み端末版は「精算書と添付を見る」に控えとして残ります。':'取り込むまでは端末の下書きを変更しません。'));
        panel.append(button('Drive版をこの端末に取り込む',apply,{fallback:'dailyListResult'}));
        const cancel=node('button','閉じる');cancel.type='button';cancel.className='btn btn-secondary';cancel.onclick=()=>{panel.hidden=true;};panel.append(cancel);
        panel.hidden=false;
        panel.querySelector('h5').tabIndex=-1;panel.querySelector('h5').focus();
    }
    function setGuide(date,draft){
        guideDate=date;
        guideSnapshot=draft?{
            parkingStatus:draft.parkingStatus,
            receipts:(draft.parkingReceipts?.items||[]).filter(item=>item.date===date).length,
            evidence:(draft.etcEvidence?.records||[]).filter(item=>item.date===date),
            etcDay:draft.etcEvidence?.days?.[date]
        }:null;
        if(!draft)guideBaseline=null;
        else if(!guideBaseline||guideBaseline.key!==draft.id+':'+draft.updatedAt){
            guideBaseline={key:draft.id+':'+draft.updatedAt,form:formMark()};
        }
        const guide=el('expenseDayGuide');
        if(!guide)return;
        guide.hidden=!date;
        el('cashTollSection').hidden=!date;
        if(!date)return;
        el('expenseDayTitle').textContent=date+' の精算';
        el('expenseDayStatus').textContent=draft?'保存済みの下書きあり':'新しい入力 · まだこの端末に保存していません。';
        updateSteps();
    }
    function formMark(){
        return JSON.stringify([ExpenseManager.getHeaderData(),ExpenseManager.getRowsData(),CashTollReceipts.mark()]);
    }
    function updateSteps(){
        const guide=el('expenseDayGuide');
        if(!guideDate||!guide||guide.hidden)return;
        const row=ExpenseManager.getRowsData().find(row=>row.date===guideDate)||{};
        const snap=guideSnapshot, amount=ExpenseManager.parseHighway(row.highway);
        const hasValue=x=>x!=null&&x!==''&&Number.isFinite(Number(x));
        const distance=row.measuredDistance??row.distance;
        const travelled=hasValue(distance);
        const hasPlace=Boolean(row.destCompany||row.destAddress||ExpenseManager.getHeaderData().destCompany);
        const parking=hasValue(row.parking), receipts=snap?.receipts||0;
        const receiptConfirmed=snap?.parkingStatus==='ready';
        const isPending=HighwayReview.status(row.highwayReview)==='hold'||
            (snap?.evidence||[]).some(item=>item.fareStatus==='pending'||!EtcJourney.validDecision(item,snap.etcDay));
        const excluded=HighwayReview.status(row.highwayReview)==='excluded';
        const tollChecked=excluded||amount>0||receiptConfirmed;
        const unsaved=!!guideBaseline&&guideBaseline.form!==formMark();
        const next=!travelled||!hasPlace?'distance':!parking&&!receiptConfirmed?'parking':isPending?'save':!tollChecked?'etc':!receiptConfirmed||unsaved?'save':'pdf';
        const status={
            distance:(travelled?formatted(distance,' km'):'距離は未入力')+(hasPlace?'':' ／ 行先は未入力'),
            parking:(parking?formatted(row.parking,'円'):receiptConfirmed?'駐車場代の計上なし':'金額は未入力')+' ／ 保存済みの領収書 '+receipts+'枚',
            etc:isPending?'高速代の確認待ち。保留分は合計に入りません。':excluded?'精算対象外':amount?formatted(amount,'円')+' を入力済み':receiptConfirmed?'精算額なし':'未入力。該当なしの場合はそのまま保存へ。',
            save:isPending?'高速代は確認が済むまで完成にせず、下書きに保存できます。':unsaved?'明細に保存されていない変更があります。':snap?'変更があれば、この日の下書きを更新。':'未保存。内容を確認して下書きに保存。',
            pdf:snap?(unsaved?'未保存の変更はプレビューに入りません。':receiptConfirmed&&!isPending?'保存済みの精算書を確認できます。':'保存済みの控えを確認できます。'):'先に下書きを保存してください。'
        };
        for(const step of guide.querySelectorAll('[data-day-step]')){
            const key=step.dataset.dayStep, button=step.querySelector('button'), state=step.querySelector('[data-day-state]');
            const message=status[key];
            if(state.textContent!==message)state.textContent=message;
            step.classList.toggle('day-step-next',key===next);
            if(key===next)step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');
            button.classList.toggle('btn-primary',key===next);
            button.classList.toggle('btn-secondary',key!==next);
            if(key==='save'){
                const label=isPending?'保留のまま下書きへ':'この日の保存へ';
                if(button.textContent!==label)button.textContent=label;
            }
            if(key==='pdf')button.disabled=!snap;
        }
    }
    function daySummary(draft){
        try{return readDaySummary(draft);}
        catch{return '保存済みの内訳を表示できません。「精算書と添付を見る」で内容を確認してください。';}
    }
    function readDaySummary(draft){
        const data=DailyDraft.compact(draft), rows=data.rows.map(HighwayReview.unpack);
        const distances=rows.map(r=>r.measuredDistance??r.distance).filter(k=>k!==''&&k!=null&&Number.isFinite(Number(k)));
        const parking=rows.reduce((sum,r)=>sum+(Number(r.parking)||0),0);
        const records=data.etcEvidence?.records||[];
        const hold=rows.some(r=>HighwayReview.status(r.highwayReview)==='hold')||draft.highwayHoldCount||draft.pendingEtcCount||
            records.some(r=>r.fareStatus==='pending'||!EtcJourney.validDecision(r,data.etcEvidence.days?.[r.date]));
        const etc=hold?'確認待ち'+(records.length?'（'+records.length+'件）':''):
            records.length?records.length+'件'+(rows.some(r=>r.etcPdfFingerprint)?'・反映あり':'・反映を確認'):
            rows.some(r=>HighwayReview.status(r.highwayReview)==='excluded')?'対象外':
            rows.some(r=>Number(r.highwayCount)||ExpenseManager.parseHighway(r.highway))?'金額入力あり':'明細なし';
        return '距離・駐車場・ETCの保存済み内容：距離 '+(distances.length?distances.map(k=>formatted(k,' km')).join('、'):'未入力')+
            ' ／ 駐車場 '+formatted(parking,'円')+'・領収書 '+data.parkingReceipts.items.length+'枚 ／ ETC '+etc+(data.cashTollReceipts?.length?' ／ 現金の通行券 '+data.cashTollReceipts.length+'枚':'');
    }
    async function openDay(date){
        if(!DailyDraft.dateOk(date))throw new Error('作業日を選んでください。');
        const activeDays=local.filter(d=>!d.dailyTrashed);
        const exact=activeDays.find(d=>d.workDate===date);
        let saved=exact?await current(exact):null;
        if(!saved){
            for(const d of activeDays.filter(d=>d.overnight&&d.workDate<date&&d.through>=date)){
                const trip=await current(d);
                if(trip.rows.some(r=>r.date===date)){saved=trip;break;}
            }
        }
        if(!saved&&local.some(d=>d.dailyTrashed&&d.workDate===date))
            throw new Error('この日の下書きはゴミ箱にあります。「元に戻す」を押してから開いてください。');
        if(saved){
            if(ExpenseManager.activeDraft()?.id!==saved.id&&!await ExpenseManager.loadDraft(saved.id,{inline:true}))return skip();
        } else if(date!==guideDate||ExpenseManager.activeDraft()){
            const sameDate=ExpenseManager.getRowsData().filter(r=>r.date);
            const undatedWithInput=ExpenseManager.getRowsData().some(r=>!r.date&&['parking','distance','measuredDistance','highway','other','ship','train','air','hotel','destCompany','destAddress'].some(k=>r[k]!=null&&r[k]!==''));
            if((ExpenseManager.activeDraft()||undatedWithInput||sameDate.some(r=>r.date!==date))&&!ExpenseManager.clearAll())return skip();
            ExpenseManager.getOrCreateDateRow(date);
        }
        setGuide(date,saved);WorkflowUI.showExpense('input',{focus:false});
        el('expenseDayTitle').focus();el('expenseDayTitle').scrollIntoView({block:'center'});
    }
    async function dayTask(task){
        const date=guideDate;if(!date)return;
        if(task==='list'){
            showMonth(date);render();WorkflowUI.showExpense('drafts');return;
        }
        if(task==='cashToll'){CashTollReceipts.show(date);return;}
        if(task==='distance'){WorkflowUI.openRouteImport(date);return;}
        if(task==='parking'){WorkflowUI.openParking(date);return;}
        if(task==='etc'){
            const hold=ExpenseManager.getRowsData().find(r=>r.date===date&&HighwayReview.status(r.highwayReview)==='hold');
            if(hold&&!guideSnapshot?.evidence.length){
                const pending=el('expHighwayHolds');pending.open=true;
                el('expHighwayHoldCount').focus();pending.scrollIntoView({block:'start'});return;
            }
            EtcWorkflow.selectDay(date);
            const etc=el('etcSection');etc.open=true;etc.querySelector('summary').focus();etc.scrollIntoView({block:'start'});return;
        }
        if(task==='save'){WorkflowUI.jumpExpense('expenseFinishTitle');return;}
        if(task==='pdf'){
            const id=ExpenseManager.activeDraft()?.id;
            const item=local.find(d=>d.id===id&&!d.dailyTrashed);
            if(!item)throw new Error('この日の入力を保存すると、ここから精算書を確認できます。');
            ExpensePdf.openSavedPacket(await current(item));
        }
    }
    async function attachParking(){
        const message=el('parkingReflectStatus'),date=guideDate;
        const source=el('draftReceiptSource');
        if(!date||el('parkingFilterDay').value!==date){message.textContent='この精算の作業日 '+date+' を表示してから反映してください。';return;}
        if(!await ExpenseManager.reflectParkingMonth())return;
        if(el('parkingFilterDay').value!==date||guideDate!==date)return;
        source.value=el('draftReceiptCombinedOption').disabled?'current':'combined';
        ExpenseDraftReceipts.updateHint();
        WorkflowUI.backFromParking();WorkflowUI.jumpExpense('expenseFinishTitle');
        reportSave('駐車場代を反映しました。付ける領収書を確認し、この日の下書きを保存してください。');
    }
    function selected(draft) {
        if(!enabled()||!el('dailyDraftEditor'))return;
        el('dailyDraftSaveResult').hidden=true;
        const daily=!!draft?.workDate;
        setGuide(daily?draft.workDate:'',daily?draft:null);
        el('dailyDraftEditor').hidden=!!draft&&!daily;
        el('dailyDraftCreate').hidden=daily;
        el('draftReceiptCombinedOption').hidden=!daily;
        el('draftReceiptCombinedOption').disabled=!daily;
        el('dailyOvernight').checked=!!draft?.overnight;el('dailyOvernight').disabled=daily;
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
        const host=el('dailyDraftList'), cloud=el('dailyDriveList'), pdfList=el('dailyPdfList'), target=month();
        const checked=new Set([...pdfList.querySelectorAll('input:checked')].map(x=>x.value));
        const completed=el('dailyCompletedList');
        host.replaceChildren();completed.replaceChildren();cloud.replaceChildren();pdfList.replaceChildren();
        const all=local.filter(d=>d.workDate.startsWith(target+'-'));
        const rows=all.filter(d=>!d.dailyTrashed), trash=el('dailyTrashList');
        trash.replaceChildren();
        const discarded=all.filter(d=>d.dailyTrashed);
        el('dailyTrash').querySelector('summary').textContent='日別下書きのゴミ箱（'+discarded.length+'件）';
        if(!discarded.length)trash.append(node('li','この月のゴミ箱は空です。'));
        for(const d of discarded){
            const box=node('li',''), actions=node('div','');actions.className='daily-actions';
            const source=scope('trash',d.id,'dailyTrashResult');
            const details=node('section','');
            details.id='trash-content-'+d.workDate;details.className='daily-readonly';details.hidden=true;
            box.append(node('strong',label(d)+' ｜ ゴミ箱'),node('p',(d.destCompany?d.destCompany+' ｜ ':'')+
                (d.dailyCorrectedTo?'訂正先：'+d.dailyCorrectedTo+' ／ ':'')+
                (d.dailyDirty?(d.dailyBase?'この端末のゴミ箱・Driveに未反映':'この端末のゴミ箱のみ'):'Driveにも反映済み')));
            const inspect=button('内容を見る',()=>showTrashDetails(d,inspect,details),source);
            inspect.className='btn btn-primary';
            inspect.setAttribute('aria-expanded','false');inspect.setAttribute('aria-controls',details.id);
            actions.append(inspect,actionControl('元に戻す',()=>setTrash(d,false),source));
            if(d.receiptCount)actions.append(actionControl('領収書PDFを見る',async()=>{await ExpenseManager.previewDraftReceipts(d.id,{inline:true});say('領収書PDFを開きました。');},source));
            if(d.dailyBase || d.dailyCorrectedTo){
                const sync=actionControl(trashSyncLabel,()=>send(d),source);
                actions.append(sync);
            }
            const danger=node('details','');danger.className='reset-details daily-danger';
            danger.append(node('summary','削除オプション'));
            const remove=actionControl('完全に削除',()=>purgeLocal(d),source,'btn btn-danger-quiet');
            danger.append(node('p','元に戻せません。領収書やETC証明書の原本は削除しません。'),remove);
            box.append(actions,details,danger);addFeedback(box,source.key);trash.append(box);
        }
        if(!rows.some(d=>d.parkingStatus!=='ready'))host.append(node('li','作り途中の精算書はありません。'));
        if(!rows.some(d=>d.parkingStatus==='ready'))completed.append(node('li','完成した精算書はありません。'));
        for(const d of rows) {
            const box=node('li',''), title=node('strong',label(d)+' ｜ '+(d.parkingStatus==='ready'?'完成':'作り途中'));
            const supporting='領収書 '+d.receiptCount+'枚 ／ ETC '+d.etcCount+'件';
            const dayLabel=d.destCompany?d.destCompany+' ｜ ':'';
            const stateHint=d.parkingStatus==='ready'?'':(d.highwayHoldCount||d.pendingEtcCount)?'ETC確認待ち ｜ ':d.receiptCount?'編集・確認待ち ｜ ':'駐車場の明細待ち・確認途中 ｜ ';
            box.append(title,node('p',dayLabel+stateHint+supporting+(d.dailyDirty?' ／ 端末に保存・未同期':' ／ Drive同期済み')));
            const actions=node('div','');actions.className='daily-actions';
            const source=scope('local',d.id,'dailyListResult');
            actions.append(actionControl('この日の精算を進める',()=>openDay(d.workDate),source,'btn btn-primary'));
            actions.append(actionControl('保存済みの内容をDriveへ',()=>send(d),source));
            if(d.receiptCount)actions.append(actionControl('領収書PDFを見る',async()=>{await ExpenseManager.previewDraftReceipts(d.id,{inline:true});say('領収書PDFを開きました。');},source));
            const detail=node('section','');detail.hidden=true;detail.className='daily-packet-detail';
            const compare=node('section','');compare.hidden=true;
            actions.append(actionControl('Driveの版を確認',()=>inspectDrive(d,compare),source));
            actions.append(actionControl('精算書と添付を見る',()=>packetDetail(d,detail),source));
            const manage=node('details','');manage.append(node('summary','日付の訂正・削除'));
            if(!d.overnight)manage.append(actionControl('日付を訂正',()=>openCorrection(d),source));
            manage.append(actionControl('ゴミ箱へ移す',()=>setTrash(d,true),source));
            const summary=node('p','');
            summary.hidden=true;
            current(d).then(saved=>{
                summary.textContent=daySummary(saved);summary.hidden=false;
            }).catch(()=>{});
            box.append(summary,actions,compare,detail,manage);
            addFeedback(box,source.key);(d.parkingStatus==='ready'?completed:host).append(box);
        }
        const eligible=rows.filter(d=>d.parkingStatus==='ready'&&!d.highwayHoldCount&&!d.overnight);
        if(!eligible.length)pdfList.append(node('li','この月に出力できる確認済みの日はありません。「日別の精算」から確認してください。'));
        for(const d of eligible){
            const item=node('li',''), label=node('label',''), c=document.createElement('input');
            c.type='checkbox';c.value=d.id;c.checked=checked.has(d.id);
            label.append(c,document.createTextNode(d.workDate+(d.destCompany?' ｜ '+d.destCompany:'')+' を月別PDFに含める'));
            item.append(label);pdfList.append(item);
        }
        const account=DriveTransfer.state(), same=remoteScope?.month===target&&remoteScope?.email===account.email&&remoteScope?.session===account.session;
        if(!same){placeNotice();return;}
        const visible=remote.filter(g=>g.head?.status!=='purged'||g.chain.length>1||all.some(d=>d.workDate===g.date));
        if(!visible.length)cloud.append(node('p','この月に同期された日別下書きはありません。'));
        for(const group of visible) {
            const b=node('li',''), source=scope('drive',group.date,'dailyDriveResult');
            if(group.head?.status==='purged'){
                b.append(node('strong',group.date+(group.chain.length>1?' ｜ 削除処理中':' ｜ 完全削除済み')));
                if(group.chain.length>1)b.append(actionControl('Driveの完全削除を再開',()=>resumePurge(group),source));
                if(group.chain.length===1&&all.some(d=>d.workDate===group.date&&d.dailyBase))b.append(actionControl('削除をこの端末に反映',()=>receive(group),source));
                addFeedback(b,source.key);cloud.append(b);continue;
            }
            b.append(node('strong',group.date+' ｜ '+(group.head?(group.head.status==='trash'?'ゴミ箱':DailyDraft.statuses[group.head.status]):'複数の更新を検出')));
            if(group.head){
                const compare=node('section','');compare.hidden=true;
                b.append(actionControl(group.head.status==='trash'?'ゴミ箱の状態を端末に取り込む':'この日を端末に取り込む',()=>receive(group,compare),source),compare);
            }else b.append(node('p','両方の更新をDriveに保持しています。自動で置き換えません。'));
            addFeedback(b,source.key);cloud.append(b);
        }
        placeNotice();
    }
    async function connect() {
        const state=DriveTransfer.state();
        if(state.connected)return state;
        say('Googleの本人確認・共有許可を待っています（最長3分）。許可後に同期先を確認します。');
        return DriveTransfer.connect();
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
        if(d?.dailyAccount&&d.dailyAccount!==state.email)throw new Error('この下書きを同期したGoogleアカウントと異なります。端末のデータはそのままです。同期に使ったGoogleアカウントへ切り替えてください。');
    }
    function unchanged(d,listItem) {
        return d?.updatedAt===listItem.updatedAt&&(d.dailyBase||'')===(listItem.dailyBase||'');
    }
    async function current(listItem) {
        const draft=await ExpenseDraftStore.get(listItem.id);
        if(!unchanged(draft,listItem)){
            await ExpenseManager.renderDraftList();
            throw new Error('端末の下書きが変わったので、一覧を更新しました。もう一度、日付と内容を確認して操作してください。');
        }
        return draft;
    }
    const activeNote=id=>ExpenseManager.activeDraft()?.id===id?' 画面の未保存の入力は閉じます。保存した内容だけを使います。':'';
    function openCorrection(d) {
        correcting=d;
        el('dailyCorrectSource').textContent=d.workDate+' の保存済み下書きの日付を訂正します。訂正前の控えはゴミ箱に残ります。';
        el('dailyCorrectDate').value=d.workDate;
        el('dailyCorrectForm').hidden=false;
        el('dailyCorrectDate').focus();say('');
    }
    function closeCorrection(){correcting=null;el('dailyCorrectForm').hidden=true;}
    async function correct() {
        if(!correcting)return;
        const draft=await current(correcting), date=el('dailyCorrectDate').value;
        DailyDraft.correct(draft,date,Date.now());
        if(!confirm(draft.workDate+' → '+date+' に訂正しますか？ 旧日付はゴミ箱に移り、新しい下書きは確認途中になります。'+activeNote(draft.id)))return skip();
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
        origin={fallback:'dailyListResult'};
        say(date+' に訂正しました。元の下書きは '+draft.workDate+' のゴミ箱にあります。'+
            (draft.dailyBase?' 他の端末へは、新しい日付を送る前に、旧日付で「'+trashSyncLabel+'」を押してください。':''));
    }
    async function setTrash(listItem,trashed) {
        const draft=await current(listItem);
        if(!!draft.dailyTrashed===trashed){say('この端末では、すでに'+(trashed?'ゴミ箱にあります。':'元に戻っています。'));return;}
        if(!trashed&&draft.dailyCorrectedTo){
            const target=await ExpenseDraftStore.get(DailyDraft.id(draft.dailyCorrectedTo));
            if(target&&!target.dailyTrashed)throw new Error('訂正先 '+draft.dailyCorrectedTo+' が一覧にあります。二重計上を防ぐため、そちらを先にゴミ箱へ移してください。');
            if(draft.dailyBase){
                const state=await connect();accountMatch(draft,state);
                const groups=await DailyDraftDrive.open(state).list(draft.dailyCorrectedTo.slice(0,7));
                const shared=groups.find(g=>g.date===draft.dailyCorrectedTo);
                if(shared&&shared.head?.status!=='trash')throw new Error('訂正先がDriveにあります。訂正先をゴミ箱に移し、「'+trashSyncLabel+'」を押してください。');
            }
        }
        if(!confirm(draft.workDate+(trashed?' をゴミ箱へ移しますか？ 元に戻せます。':' をゴミ箱から元に戻しますか？')+activeNote(draft.id)))return skip();
        const updated={...draft,dailyTrashed:trashed,dailyCorrectedTo:undefined,dailyDirty:true};
        await ExpenseManager.withDailyChange(draft.id,()=>ExpenseDraftStore.syncDaily(updated,draft,()=>{}));
        if(trashed)el('dailyTrash').open=true;
        await ExpenseManager.renderDraftList();
        say('この端末で '+draft.workDate+(trashed?' をゴミ箱に移しました。月別PDFから外れました。':' を元に戻しました。通常の一覧に表示されます。')+
            (draft.dailyBase?(trashed?' 別の端末にも反映するには「'+trashSyncLabel+'」を押してください。':' 別の端末にも反映するには「保存済みの内容をDriveへ」を押してください。'):''));
    }
    async function purgeLocal(listItem) {
        const draft=await current(listItem);
        if(!draft.dailyTrashed)throw new Error('ゴミ箱にある下書きだけ完全削除できます。');
        const linked=!!draft.dailyBase;
        if(linked&&draft.dailyDirty)throw new Error('この端末での移動がDriveに未反映なので、まだ完全に削除できません。先に「'+trashSyncLabel+'」を押してください。');
        const copies='領収書 '+(draft.parkingReceipts?.items.length||0)+'枚・ETC '+(draft.etcEvidence?.records.length||0)+'件の控え';
        if(!confirm(label(draft)+' '+(draft.destCompany||'')+' の精算書と '+copies+' を、'+(linked?'この端末とDriveから':'この端末から')+
            '完全に削除しますか？ 元に戻せません。原本の領収書やETC証明書は削除しません。'))return skip();
        if(linked){
            const state=await connect(), store=DailyDraftDrive.open(state);
            accountMatch(draft,state);
            const remote=(await store.list(draft.workDate.slice(0,7))).find(x=>x.date===draft.workDate);
            if(remote?.head?.status!=='trash'||remote.head.hash!==draft.dailyBase)
                throw new Error('Driveの下書きがこの端末と違うため、削除していません。「Driveの日別下書きを探す」で最新の状態を確認してください。');
            say('Driveの下書きと過去の版を削除中…');
            try {await store.purge(remote.date,remote.head.hash);}
            catch(error){throw new Error('Driveの完全削除を完了できませんでした。端末の控えは残っています。「Driveの日別下書きを探す」を押し、「Driveの完全削除を再開」が出たらそこから再開してください。'+(error.message?'（'+error.message+'）':''));}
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
        if(!confirm(group.date+' のDriveの削除を再開しますか？ 元に戻せません。'))return skip();
        await store.purge(group.date,group.head.hash);
        await find(state);say(group.date+' のDriveの完全削除が完了しました。');
    }
    async function send(listItem) {
        // Connect before awaiting a local read so the Google popup keeps the button gesture.
        const state=await connect(), store=DailyDraftDrive.open(state);
        const draft=await ExpenseDraftStore.get(listItem.id);
        if(!unchanged(draft,listItem)){
            await ExpenseManager.renderDraftList();
            throw new Error('端末の下書きが変わったので、一覧を更新しました。もう一度、日付と内容を確認して操作してください。');
        }
        accountMatch(draft,state);
        if(!draft.dailyTrashed&&draft.dailyCorrectedFrom){
            const previous=(await store.list(draft.dailyCorrectedFrom.slice(0,7))).find(g=>g.date===draft.dailyCorrectedFrom);
            if(!['trash','purged'].includes(previous?.head?.status))
                throw new Error('訂正前 '+draft.dailyCorrectedFrom+' のゴミ箱の状態を先にDriveへ同期してください。訂正前の日付で「'+trashSyncLabel+'」を押してください。');
        }
        let newAfterPurge='';
        if(!draft.dailyBase&&!draft.dailyTrashed){
            const day=(await store.list(draft.workDate.slice(0,7))).find(g=>g.date===draft.workDate);
            if(day?.head?.status==='purged'){
                if(day.chain.length!==1)throw new Error('Driveで削除が完了するまで新しい下書きは同期できません。');
                if(!confirm('この日はDriveで完全削除済みです。以前の内容ではなく、新しく作った下書きとして同期しますか？'))return skip();
                newAfterPurge=day.head.hash;
            }
        }
        const confirmText=draft.dailyTrashed
            ? draft.workDate+' のゴミ箱への移動を '+state.email+' のDriveに反映しますか？ 完全削除はしません。'
            : draft.workDate+' の保存済み下書き・選んだ証憑を '+state.email+' のDriveの非公開領域へ同期しますか？ 未保存の変更は送りません。';
        if(!confirm(confirmText))return skip();
        say('保存済みの下書きを同期中…');
        const hash=await store.send(draft,{newAfterPurge});
        await ExpenseDraftStore.syncDaily({...draft,dailyBase:hash,dailyAccount:state.email,dailyDirty:false},draft,store.check);
        const saved=await ExpenseDraftStore.get(draft.id);
        ExpenseManager.refreshDailyBaseline(draft,saved);
        await ExpenseManager.renderDraftList();
        try {await find(state);}catch(_){/* saved and verified; only refreshing the list failed */}
        say(draft.workDate+(draft.dailyTrashed?' のゴミ箱への移動をDriveに同期しました。':' の保存済み下書きをDriveに同期しました。')+
            ' 別の端末で、同じGoogleアカウントの「Driveの日別下書きを探す」を押してください。');
    }
    async function inspectDrive(item,panel){
        if(!panel.hidden){panel.hidden=true;return;}
        const state=await connect();
        const store=DailyDraftDrive.open(state);
        const groups=await store.list(item.workDate.slice(0,7));
        const group=groups.find(g=>g.date===item.workDate);
        if(!group)throw new Error('この日の下書きはDriveにありません。この端末の内容はそのままです。');
        if(!['waiting','ready'].includes(group.head?.status))
            throw new Error('この日のDrive版は通常の下書きではありません。Driveの一覧で状態を確認してください。');
        await receive(group,panel,{state,showFirst:true});
    }
    async function receive(group,panel,{state=DriveTransfer.state(),showFirst=false,reviewed}={}) {
        if(!showFirst&&!reviewed&&(!remoteScope||remoteScope.session!==state.session||remoteScope.email!==state.email||remoteScope.month!==month()))
            throw new Error('接続先が変わりました。Driveをもう一度確認してください。');
        const store=DailyDraftDrive.open(state), id=DailyDraft.id(group.date);
        const local=await ExpenseDraftStore.get(id);
        accountMatch(local,state);
        if(reviewed&&((local?.updatedAt!==reviewed.local?.updatedAt)||(local?.dailyBase!==reviewed.local?.dailyBase)||(local?.dailyDirty!==reviewed.local?.dailyDirty)))
            throw new Error('端末の下書きが変わりました。もう一度「Driveの版を確認」を開いてください。');
        if(!showFirst&&!reviewed&&local?.dailyBase===group.head.hash&&!local.dailyDirty){say('この版は端末に保存済みです。');return;}
        say('Driveの下書きを確認中…');
        const data=await store.receive(group.date,group.head.hash);
        const active=ExpenseManager.activeDraft()?.id===id;
        if(data.draft.dailyPurged){
            if(active)throw new Error('この日は編集中です。削除の反映は編集を閉じてから行ってください。');
            if(!local||!local.dailyBase)throw new Error('この端末に同期済みの控えはありません。');
            if(local.dailyDirty)throw new Error('この端末の変更を守るため、Driveの削除を自動で反映できません。');
            if(!confirm(group.date+' はDriveで完全削除済みです。この端末の同期済みの控えも完全に削除しますか？'))return skip();
            store.check();
            await ExpenseDraftStore.remove(id,local,store.check);
            await ExpenseManager.renderDraftList();say(group.date+' の削除をこの端末に反映しました。');return;
        }
        const content=local?await DailyDraft.signature(local):null;
        const mode=DailyDraft.pullDisposition(local,content,data.head,data.versions);
        const comparable=['waiting','ready'].includes(data.head.status);
        if(mode==='blocked'||(!comparable&&active))
            throw new Error('端末とDriveの状態が異なります。ゴミ箱の状態で上書きしません。');
        if(comparable&&panel&&!reviewed&&(mode==='compare'||showFirst||active)){
            compareView(panel,local,data.draft,()=>receive(group,panel,{state,reviewed:{local}}));
            say('中身を表示しました。まだ取り込んでいません。');return;
        }
        if(mode==='compare'&&!reviewed)throw new Error('端末とDriveの内容を先に確認してください。');
        const keepDeviceCopy=!!local&&!!reviewed&&(content!==data.head.content||!!local.dailyTrashed);
        const warning=active?' 開いている編集画面は閉じます。まだ保存していない入力を残す場合は、キャンセルしてください。':'';
        if(!confirm(group.date+' のDrive版をこの端末に取り込みますか？'+(keepDeviceCopy?' 現在の保存済み版は控えに残します。':' 他の日は変更しません。')+warning))return skip();
        await ExpenseManager.withDailyChange(id,()=>ExpenseDraftStore.syncDaily({...data.draft,createdAt:local?.createdAt||Date.now(),
            dailyBase:data.head.hash,dailyAccount:state.email,dailyDirty:false},local,store.check,{keepDeviceCopy}));
        await ExpenseManager.renderDraftList();
        if(data.draft.dailyTrashed)el('dailyTrash').open=true;
        origin={fallback:'dailyListResult'};
        say(group.date+(data.draft.dailyTrashed?' のゴミ箱の状態をこの端末に反映しました。':' を端末に保存しました。領収書は「精算書と添付を見る」で確認できます。'));
    }

    async function pdf() {
        const target=month(), ids=[...el('dailyPdfList').querySelectorAll('input:checked')].map(c=>c.value);
        if(!ids.length)throw new Error('月別PDFに含めたい確認済みの日にチェックを付けてください。');
        const drafts=await Promise.all(ids.map(id=>ExpenseDraftStore.get(id)));
        if(drafts.some((d,i)=>!unchanged(d,local.find(l=>l.id===ids[i]))))throw new Error('下書きが変更されました。一覧を開き直してください。');
        if(ExpenseManager.activeDraft()?.id && ids.includes(ExpenseManager.activeDraft().id) &&
            !confirm('PDFには保存済みの内容を使います。画面に未保存の変更があれば先に保存してください。続けますか？'))return skip();
        const linked=drafts.filter(d=>d.dailyBase);
        if(linked.length){
            const state=DriveTransfer.state();
            if(state.connected){
                linked.forEach(d=>accountMatch(d,state));
                const cloud=await DailyDraftDrive.open(state).list(target);
                if(linked.some(d=>cloud.find(g=>g.date===d.workDate)?.head?.hash!==d.dailyBase))
                    throw new Error('Driveに新しい版または競合があります。該当日の内容を確認してからPDFにしてください。');
            }else if(!confirm('Driveに接続していないため、他の端末の更新は確認できません。端末に保存した内容でPDFを作りますか？'))return skip();
        }
        if(drafts.some(d=>d.dailyTrashed))throw new Error('ゴミ箱の下書きは出力できません。');
        if(await ExpensePdf.dailyPdf(drafts,target))say('チェックした'+drafts.length+'日分の精算書PDFを作成しました。');
        else say('月別PDFを作成できませんでした。選んだ日と確認状態を見直してください。',true);

    }
    // The public trial entry contains only synthetic data, stored in the staging database.
    async function openTrial(){
        const date='2030-12-23', id=DailyDraft.id(date), name='【試用例】架空の訪問先';
        const previous=await ExpenseDraftStore.get(id);
        if(previous&&(previous.destCompany!==name||previous.dailyTrashed))
            throw new Error('同じ日付の控えがあるため追加していません。「日別の精算」から別の日を選べます。');
        if(!previous){
            const c=document.createElement('canvas');c.width=360;c.height=160;
            const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,360,160);
            ctx.fillStyle='#162939';ctx.font='bold 22px sans-serif';ctx.fillText('試用例・実際の領収書ではありません',12,44);
            ctx.font='20px sans-serif';ctx.fillText('架空の駐車場　1,400円',12,85);
            ctx.fillText(date,12,125);
            const parkingImage=c.toDataURL('image/png');
            ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#162939';
            ctx.font='bold 19px sans-serif';ctx.fillText('試用例・架空の現金通行券',12,44);
            ctx.font='18px sans-serif';ctx.fillText('サンプル有料道路　100円',12,85);ctx.fillText(date,12,125);
            const draft=DailyDraft.start({version:2,submitDate:date,createdAt:Date.now(),updatedAt:Date.now(),
                date,ssName:'試用例',employeeName:'試用担当',destCompany:name,destination:name,
                rows:[{date,destCompany:name,distance:'139.6',gasCost:'1188',mileageRule:'fractional-v104',parking:'1400',
                    highway:'100',highwayCount:'1'}],
                parkingReceipts:{pageSize:6,items:[{id:'trial-receipt-1',date,amount:1400,visitCompany:name,imageDataUrl:parkingImage}]},
                cashTollReceipts:[{id:'trial-cash-1',date,road:'サンプル有料道路',amount:100,imageDataUrl:c.toDataURL('image/jpeg',.88)}],
                etcEvidence:{selectedDate:date,records:[{id:'trial-etc-1',date,time:'10:15',amount:900,owner:'hold',fareStatus:'pending'}],days:{}},dailyDirty:true},'waiting');
            DailyDraft.compact(draft);
            await ExpenseDraftStore.save(draft,null);
        }
        showMonth(date);
        await ExpenseManager.renderDraftList();
        AppCore.switchTab('expense');WorkflowUI.showExpense('drafts');
    }
    function init() {
        if(!enabled()||!el('dailyDraftPanel'))return;
        CashTollReceipts.init();
        el('dailyDraftPanel').hidden=false;el('dailyDraftEditor').hidden=false;el('dailyPdfSection').hidden=false;
        if(new URLSearchParams(location.search).get('trial')==='1'){
            el('trialExpenseIntro').hidden=false;
            const launch=el('trialExpenseOpen');
            launch.onclick=async()=>{
                launch.disabled=true;el('trialExpenseMessage').textContent='';
                try{await openTrial();}
                catch(error){el('trialExpenseMessage').textContent=error.message;}
                finally{launch.disabled=false;}
            };
        }
        el('dailyDraftMonth').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'}).slice(0,7);
        el('dailyPdfMonth').value=month();
        el('dailyWorkDate').value=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
        el('dailyWorkOpen').onclick=()=>run(()=>openDay(el('dailyWorkDate').value),{fallback:'dailyListResult'},'上で選んだ日を開く');
        for(const b of el('expenseDayGuide').querySelectorAll('[data-day-task]'))b.onclick=()=>{
            dayTask(b.dataset.dayTask).catch(e=>{el('expenseDayStatus').textContent=e.message;});
        };
        function selectMonth(value){
            el('dailyDraftMonth').value=value;el('dailyPdfMonth').value=value;
            remote=[];remoteScope=null;closeCorrection();say('');render();
        }
        el('dailyDraftMonth').onchange=()=>selectMonth(month());
        el('dailyPdfMonth').onchange=()=>selectMonth(el('dailyPdfMonth').value);
        el('dailyDraftCreate').onclick=()=>ExpenseManager.saveDraft({daily:true});
        el('dailyDraftFind').onclick=()=>run(()=>find(),{fallback:'dailyDriveResult'},'Driveの日別下書きを探す');
        el('dailyDraftPdf').onclick=()=>run(pdf,{fallback:'dailyPdfResult'},'選んだ日を月別PDFにする');
        el('dailyDraftNew').onclick=()=>{if(ExpenseManager.clearAll())WorkflowUI.showExpense('input');};
        el('dailyCorrectApply').onclick=()=>run(correct,{fallback:'dailyCorrectionResult'},'訂正して保存');
        el('dailyCorrectCancel').onclick=()=>{closeCorrection();say('');};
        if(typeof DriveTransfer!=='undefined')DriveTransfer.prepare().catch(()=>{});
        render();
    }
    document.addEventListener('DOMContentLoaded',init);
    function showMonth(date) {
        if(month()===date.slice(0,7))return;
        el('dailyDraftMonth').value=date.slice(0,7);el('dailyPdfMonth').value=month();remote=[];remoteScope=null;say('');
    }
    return {enabled,status,overnight,selected,renderLocal,showMonth,reportSave,attachParking,updateSteps};
})();
