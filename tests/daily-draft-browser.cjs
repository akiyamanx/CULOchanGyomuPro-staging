// Production-candidate UI in two isolated browser profiles, using a shared mock Drive.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),prefix='/CULOchanGyomuPro-staging/';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=path.resolve(root,pathname.slice(prefix.length)||'index.html');
 if(!pathname.startsWith(prefix)||!file.startsWith(root+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
const originals=[], actor='owner@example.test', other='other@example.test';
const date='2026-03-04', image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfnoAAAAASUVORK5CYII=';
let pause, corrupt=false, deleteBudget=Infinity, removeId=0;
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined,args:['--no-sandbox']});
 try{
 const base='http://127.0.0.1:'+server.address().port;
 async function device(viewport){
    const context=await browser.newContext({viewport,serviceWorkers:'block'});
    await context.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{try{window.__cocomiOpening&&window.__cocomiOpening.skip()}catch(e){}})}); // 起動オープニングは読み込み直後に閉じる
    await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()), reply=(json)=>route.fulfill({json});
        if(url.origin===base&&url.pathname.endsWith('/opening.js'))return route.fulfill({body:'',contentType:'application/javascript'});
        if(url.origin===base)return route.continue();
        if(url.pathname.endsWith('/jspdf.umd.min.js') && process.env.JSPDF_FIXTURE)return route.fulfill({path:process.env.JSPDF_FIXTURE,contentType:'application/javascript'});
        if(url.hostname==='www.googleapis.com'){
            const owner=req.headers().authorization?.slice(7);
            assert.ok([actor,other].includes(owner));
            if(url.pathname.endsWith('/about'))return reply({user:{permissionId:owner,emailAddress:owner}});
            if(req.method()==='POST'){
                const boundary=req.headers()['content-type'].split('boundary=')[1];
                const sections=req.postDataBuffer().toString().split('--'+boundary);
                const metadata=JSON.parse(sections[1].split('\r\n\r\n')[1]);
                const body=sections[2].split('\r\n\r\n')[1].slice(0,-2);
                assert.deepEqual(metadata.parents,['appDataFolder']);
                assert.deepEqual(metadata.appProperties,{app:'CULODailyExpenseStage1',channel:'gyomupro-staging'});
                const f={id:'test_'+(++removeId),name:metadata.name,mimeType:metadata.mimeType,size:Buffer.byteLength(body)};
                if(pause)await pause();
                originals.push({owner,f,body});return reply(f);
            }
            if(req.method()==='DELETE'||url.searchParams.get('fields')==='id,name,appProperties,spaces,trashed'){
                const index=originals.findIndex(x=>x.owner===owner&&x.f.id===url.pathname.split('/').pop());
                assert.ok(index>=0);
                if(req.method()==='DELETE'){
                    if(deleteBudget--<=0)return route.fulfill({status:503,body:''});
                    originals.splice(index,1);return route.fulfill({status:204,body:''});
                }
                return reply({...originals[index].f,appProperties:{app:'CULODailyExpenseStage1',channel:'gyomupro-staging'},spaces:['appDataFolder'],trashed:false});
            }
            if(url.searchParams.get('alt')==='media'){
                const file=originals.find(x=>x.owner===owner&&x.f.id===url.pathname.split('/').pop());
                assert.ok(file);
                return route.fulfill({body:corrupt?file.body.replace('試験訪問先','破損訪問先'):file.body,contentType:'application/json'});
            }
            const q=url.searchParams.get('q');assert.match(q,/CULODailyExpenseStage1/);assert.equal(url.searchParams.get('spaces'),'appDataFolder');
            const month=q.match(/day-(\d{4}-\d{2})-/)[1];
            return reply({files:originals.filter(x=>x.owner===owner&&x.f.name.startsWith('day-'+month+'-')).map(x=>x.f)});
        }
        return route.fulfill({body:'',contentType:'application/javascript'});
    });
    const p=await context.newPage(), errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.on('dialog',d=>d.accept());
    await p.goto(base+prefix,{waitUntil:'load'});
    await p.locator('[data-tab="expense"]').click();
    await p.evaluate(()=>AppStorage.setItem('culo_google_calendar_client_id','123-mock.apps.googleusercontent.com'));
    await login(p,actor);
    await p.locator('#expenseSelectDrafts').click();
    await p.locator('#dailyDraftMonth').fill('2026-03');
    await p.locator('#expenseSelectInput').click();
    return {p,errors};
 }
 async function login(page,email){
    await page.evaluate(e=>DriveTransfer.acceptToken({access_token:e,expires_in:3600}),email);
 }
 const desktop=await device({width:1360,height:900}), mobile=await device({width:390,height:844});
 const A=desktop.p,B=mobile.p,row=p=>p.locator('.exp-row').first(), local=p=>p.locator('#dailyDraftList > li, #dailyCompletedList > li').filter({hasText:date}), cloud=p=>p.locator('#dailyDriveList li').filter({hasText:date});
 const status=async(p,re)=>p.waitForFunction(source=>new RegExp(source).test(document.getElementById('dailyDraftStatus').textContent),re.source);
 const view=(p,name)=>p.locator('#expenseSelect'+name).click();
 const fresh=async p=>{await view(p,'Drafts');await p.locator('#dailyDraftNew').click();};
 const checkDay=(p,d)=>p.locator('#dailyPdfList').getByRole('checkbox',{name:new RegExp(d)});
 const openDrive=async p=>{await view(p,'Drafts');const c=p.locator('#dailyDriveControls');if(!await c.evaluate(x=>x.open))await c.locator('summary').click();};
 const summary=(p)=>p.evaluate(()=>ExpenseDraftStore.get('daily_2026-03-04'));
 const toDrive=async p=>{await view(p,'Drafts');await local(p).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();};
 const refresh=async p=>{await openDrive(p);await p.locator('#dailyDraftFind').click();await status(p,/日分を確認/);};
 await A.evaluate(async ({date,image})=>{
   const day={date,stops:[{id:'home_start',name:'架空拠点',address:'架空住所',job:'hq'},{id:'visit',name:'試験訪問先',address:'架空訪問先',job:'hq'}],legs:[{id:'leg1',fromId:'home_start',toId:'visit',label:'架空拠点 → 試験訪問先',distanceOwner:'hq',km:127}]};
   const rec={id:'sample-trip',date,amount:1720,owner:'hq',legId:'leg1',claimAmount:1720,imageDataUrl:image,sourcePage:1,
      visitCompany:'試験訪問先',machineName:'試験機種',purpose:'点検'};
   EtcJourney.confirm(rec,day);
   EtcWorkflow.load({records:[rec,{...rec,date:'2026-03-05',id:'different-day'}],days:{[date]:day},selectedDate:date});
   await document.getElementById('etcReflect').onclick();
 },{date,image});
 await row(A).locator('.exp-measured-distance').fill('127.2');
 assert.equal(await row(A).locator('.exp-gas').inputValue(),'816');
 await A.locator('#draftReceiptSource').selectOption('none');
 await A.locator('#dailyDraftCreate').click();
 await view(A,'Drafts');await local(A).waitFor();assert.match(await local(A).innerText(),/作り途中[\s\S]*駐車場の明細待ち[\s\S]*ETC 1件/);
 assert.equal((await summary(A)).etcEvidence.records.length,1);
 await toDrive(A);await status(A,/同期しました/);assert.equal(originals.length,1);
 await toDrive(A);await status(A,/同期しました/);assert.equal(originals.length,1);
 const manage=async item=>{const options=item.getByText('日付の訂正・削除',{exact:true});if(!await options.evaluate(x=>x.parentElement.open))await options.click();};
 await B.locator('[data-tab="map"]').click();
 await B.locator('#requestEntry summary').click();
 await B.getByRole('button',{name:'メールから依頼を取り込む'}).click();
 await B.locator('#mailBoxOverlay').waitFor();await B.locator('#mailBoxClose').click();
 await B.locator('#requestEntry summary').click();
 assert.equal(await B.locator('#fileInput').getAttribute('aria-label'),'ファイルから依頼を取り込む');
 await B.locator('#requestEntry summary').click();
 const testSite=await B.evaluate(()=>{
     const sample={company:'架空の試験店',address:'架空の試験住所',status:'appointed',appoDate:'2026-03-04T09:00'};
     const a=DataStorage.addCustomer({...sample,managementNo:'TEST-A'}),b=DataStorage.addCustomer({...sample,managementNo:'TEST-B'});
     MapCore.openCompletion(a.id);return {a:a.id,b:b.id};
 });
 const done=B.locator('#siteCompletionDialog');
 assert.equal(await done.getByRole('checkbox',{name:/TEST-A/}).isChecked(),true);
 assert.equal(await done.getByRole('checkbox',{name:/TEST-B/}).isChecked(),false);
 await done.getByRole('checkbox',{name:/TEST-A/}).uncheck();
 assert.equal(await done.locator('#siteCompletionApply').isDisabled(),true);
 await done.getByRole('checkbox',{name:/TEST-B/}).check();
 await done.locator('#siteCompletionApply').click();
 const completion=await B.evaluate(({a,b})=>DataStorage.getCustomers().filter(x=>x.id===a||x.id===b).map(x=>x.status),testSite);
 assert.deepEqual(completion,['appointed','completed']);
 await B.evaluate(()=>showGcalConfirm('架空の試験店','架空住所','2026-03-04T09:00','','','',''));
 assert.match(await B.locator('#editModal .modal-buttons').textContent(),/業務プロに保存済み.*Google側ではまだ保存されていません/);
 await B.evaluate(()=>restoreEditButtons());
 await B.locator('[data-tab="expense"]').click();
 await refresh(B);
 corrupt=true;
 await cloud(B).getByRole('button',{name:'この日を端末に取り込む'}).click();await status(B,/一致しません/);
 assert.equal(await summary(B),undefined);
 corrupt=false;
 await cloud(B).getByRole('button',{name:'この日を端末に取り込む'}).click();await status(B,/端末に保存しました/);
 await cloud(B).getByRole('button',{name:'この日を端末に取り込む'}).click();await status(B,/保存済み/);
 await local(B).getByRole('button',{name:'この日の精算を進める'}).click();
 await B.getByRole('heading',{name:date+' の精算',exact:true}).waitFor();
 await B.locator('[data-day-task="distance"]').click();
 assert.equal(await B.locator('#mapExpenseDate').inputValue(),date);
 await B.locator('[data-day-task="etc"]').click();
 assert.equal(await B.locator('#etcDate').inputValue(),date);
 await B.locator('[data-day-task="parking"]').click();
 assert.equal(await B.locator('#parkingFilterDay').inputValue(),date);
 await B.getByRole('button',{name:'精算へ戻る',exact:true}).click();
 await B.locator('[data-day-task="pdf"]').click();
 await B.getByRole('dialog',{name:'保存済み精算書のプレビュー'}).waitFor();
 await B.getByRole('button',{name:'プレビューを閉じる'}).click();
 await B.locator('[data-day-task="list"]').click();
 await B.locator('#dailyWorkDate').fill(date);
 await B.locator('#dailyWorkOpen').click();
 await B.waitForFunction(()=>document.querySelector('.exp-highway')?.value==='1720');
 assert.equal(await row(B).locator('.exp-distance').inputValue(),'127');
 assert.equal(await row(B).locator('.exp-distance').getAttribute('readonly'),'');
 assert.equal(await row(B).locator('.exp-measured-distance').inputValue(),'127.2');
 assert.equal(await row(B).locator('.exp-gas').inputValue(),'816');
 assert.equal((await summary(B)).rows[0].mileageRule,'fractional-v104');

 // Restore and select a realistic saved receipt on the second browser profile.
 await B.evaluate(async ({date,image})=>{
    const q=await ParkingManager.append([{date,visitCompany:'試験訪問先',amount:500,imageDataUrl:image,machineName:'試験機種',purpose:'点検'}]);
    document.getElementById('parkingFilterMonth').value='2026-03';
    ParkingManager.renderParkingList();ParkingManager.selectVisible(true);
    await ParkingManager.settled();return q;
 },{date,image});
 // Use the same parking reflection control the user does.
 await B.locator('[data-day-task="parking"]').click();
 assert.equal(await B.locator('#parkingFilterDay').inputValue(),date);
 await B.getByRole('button',{name:'金額を反映し、選んだ領収書も付ける'}).click();
 await B.waitForFunction(()=>document.querySelector('.exp-parking')?.value==='500');
 await B.locator('#expenseOverview').waitFor();
 assert.equal(await B.locator('#draftReceiptSource').inputValue(),'combined');
 await B.locator('#dailyParkingStatus').selectOption('ready');
 await B.locator('#expDraftSave').click();
 await view(B,'Pdf');await checkDay(B,date).waitFor();
 assert.equal((await summary(B)).parkingReceipts.items.length,1);
 await view(B,'Drafts');
 assert.equal(await B.locator('#dailyDraftList > li').filter({hasText:date}).count(),0);
 assert.equal(await B.locator('#dailyCompletedList > li').filter({hasText:date}).count(),1);
 await local(B).getByRole('button',{name:'精算書と添付を見る'}).click();
 await local(B).locator('.daily-packet-detail').waitFor({state:'visible',timeout:10000}).catch(async e=>{throw new Error(e.message+'; card feedback: '+await local(B).innerText());});
 assert.match(await local(B).locator('.daily-packet-detail').innerText(),/駐車場の領収書（1枚）[\s\S]*ETC利用明細（1件）/);
 const docDetails=local(B).locator('.daily-packet-detail');
 for(const buttonName of ['駐車場の領収書（1枚）','ETC利用明細（1件）']){
    const group=docDetails.locator(':scope > details').filter({hasText:buttonName});
    await group.locator(':scope > summary').click();
    const source=group.locator('details > summary').first();
    await source.click();
    const visibleImage=group.locator('img').first();
    await visibleImage.waitFor({state:'visible'});
    await visibleImage.evaluate(img=>img.decode());
 }
 await local(B).getByRole('button',{name:'精算書を見る',exact:true}).click();
 await B.getByRole('dialog',{name:'保存済み精算書のプレビュー'}).waitFor();
 assert.match(await B.getByRole('dialog',{name:'保存済み精算書のプレビュー'}).innerText(),/未提出/);
 await B.getByRole('button',{name:'プレビューを閉じる'}).click();

 await toDrive(B);await status(B,/同期しました/);assert.equal(originals.length,2);
 // An older device's edited copy may NOT silently replace the cloud revision.
 await view(A,'Input');await row(A).locator('.exp-parking').fill('999');
 await A.locator('#expDraftSave').click();
 await A.waitForFunction(async()=> (await ExpenseDraftStore.get('daily_2026-03-04'))?.rows[0].parking==='999');
 await toDrive(A);await status(A,/上書きせず/);assert.equal(originals.length,2);
 assert.equal((await summary(A)).rows[0].parking,'999');assert.equal((await summary(B)).rows[0].parking,'500');
 await login(A,other);await toDrive(A);await status(A,/異なります/);assert.equal(originals.length,2);
 await view(B,'Pdf');await checkDay(B,date).check();
 await B.evaluate(()=>{
    window.dailyPdfReport=[];
    window.jspdf={jsPDF:class{addPage(){}save(x){window.dailyPdfReport.push(x);}}};
    PdfRenderer.addPage=async(_,element)=>window.dailyPdfReport.push(element.innerText);
 });
 await B.locator('#dailyDraftPdf').click();
 await B.waitForFunction(()=>window.dailyPdfReport?.length===2);
 const pdf=await B.evaluate(()=>window.dailyPdfReport);
 assert.match(pdf[0],/127\.2キロ/);
 assert.match(pdf[0],/816円/);
 assert.match(pdf[0],/総合計: 3,036円/);assert.equal(pdf[1],'交通費精算_2026-03.pdf');
 await fresh(B);
 await B.reload({waitUntil:'load'});
 await B.locator('[data-tab="expense"]').click();
 await view(B,'Drafts');await B.locator('#dailyDraftMonth').fill('2026-03');
 assert.match(await local(B).innerText(),/完成/);
 await login(A,actor);await login(B,actor);
 const forkDate='2026-03-06';
 for(const [p,amount] of [[A,'200'],[B,'300']]){
    await fresh(p);
    await row(p).locator('.exp-date').fill(forkDate);
    await row(p).locator('.exp-parking').fill(amount);
    await p.locator('#draftReceiptSource').selectOption('none');
    await p.locator('#dailyDraftCreate').click();
    await view(p,'Drafts');await p.locator('#dailyDraftList li').filter({hasText:forkDate}).waitFor();
 }
 let release,waiting=0,timer;
 const barrier=new Promise((res,rej)=>{release=res;timer=setTimeout(()=>rej(new Error('both writes did not reach Drive')),12000);});
 pause=()=>{if(++waiting===2){clearTimeout(timer);release();}return barrier;};
 await Promise.all([A,B].map(p=>p.locator('#dailyDraftList li').filter({hasText:forkDate}).getByRole('button',{name:'保存済みの内容をDriveへ'}).click()));
 await Promise.all([status(A,/上書きせず/),status(B,/上書きせず/)]);
 pause=null;
 assert.equal(originals.length,4);
 await refresh(A);
 assert.match(await A.locator('#dailyDriveList li').filter({hasText:forkDate}).innerText(),/複数の更新を検出/);
 assert.equal(await A.locator('#dailyDriveList li').filter({hasText:forkDate}).getByRole('button').count(),0);
 // Manual toll entry has no ETC source fingerprint to revalidate.
 const tollDate='2026-03-07', itemized='640、 450，640', tollId='daily_'+tollDate;
 const tollLocal=p=>p.locator('#dailyDraftList > li, #dailyCompletedList > li').filter({hasText:tollDate});
 await fresh(A);
 await row(A).locator('.exp-date').fill(tollDate);
 await row(A).locator('.exp-highway').fill(itemized);
 await row(A).locator('.exp-highway-count').fill('3');
 await row(A).locator('.exp-toll-status').selectOption('hold');
 await A.locator('#dailyParkingStatus').selectOption('waiting');
 await A.locator('#draftReceiptSource').selectOption('none');
 await A.locator('#dailyDraftCreate').click();
 await view(A,'Drafts');await tollLocal(A).waitFor();
 await tollLocal(A).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();
 await status(A,/同期しました/);
 await refresh(B);
 await B.locator('#dailyDriveList li').filter({hasText:tollDate}).getByRole('button',{name:'この日を端末に取り込む'}).click();
 await status(B,/端末に保存しました/);
 await tollLocal(B).getByRole('button',{name:'この日の精算を進める'}).click();
 await B.waitForFunction(value=>document.querySelector('.exp-highway')?.value===value,itemized);
 assert.equal(await row(B).locator('.exp-toll-status').inputValue(),'hold');
 await row(B).locator('.exp-toll-status').selectOption('claim');
 await B.locator('#dailyParkingStatus').selectOption('ready');
 await B.locator('#expDraftSave').click();
 await view(B,'Pdf');await checkDay(B,tollDate).waitFor();
 await view(B,'Drafts');
 assert.equal(await B.evaluate(async id=>(await ExpenseDraftStore.get(id)).rows[0].highway,tollId),itemized);
 await tollLocal(B).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();
 await status(B,/同期しました/);
 assert.equal(JSON.parse(originals.at(-1).body).draft.rows[0].highway,itemized);
 await view(B,'Pdf');await checkDay(B,tollDate).check();
 await B.evaluate(()=>{
    window.dailyPdfReport=[];
    window.jspdf={jsPDF:class{addPage(){}save(x){window.dailyPdfReport.push(x);}}};
    PdfRenderer.addPage=async(_,element)=>window.dailyPdfReport.push(element.innerText);
 });
 await B.locator('#dailyDraftPdf').click();
 await status(B,/精算書PDFを作成/);
 const itemizedPdf=await B.evaluate(()=>window.dailyPdfReport);
 assert.match(itemizedPdf[0],/640円\s+450円\s+640円\s+3枚/);
 assert.match(itemizedPdf[0],/総合計: 1,730円/);
 // Correct from the currently opened draft without letting a same-day target be overwritten.
 const corrected='2026-03-08', list=(p,d)=>p.locator('#dailyDraftList li').filter({hasText:d}),
       bin=(p,d)=>p.locator('#dailyTrashList > li').filter({hasText:d}), online=(p,d)=>p.locator('#dailyDriveList li').filter({hasText:d});
 const correction=async (p,target)=>{await view(p,'Drafts');await manage(tollLocal(p));await tollLocal(p).getByRole('button',{name:'日付を訂正'}).click();await p.locator('#dailyCorrectDate').fill(target);await p.locator('#dailyCorrectApply').click();};
 await correction(B,date);await status(B,/訂正先に下書き/);
 assert.equal((await B.evaluate(id=>ExpenseDraftStore.get(id),tollId)).dailyTrashed,undefined);
 await B.locator('#dailyCorrectCancel').click();
 await correction(B,corrected);await status(B,/に訂正しました/);
 assert.equal(await tollLocal(B).count(),0);
 const updated=await B.evaluate(d=>ExpenseDraftStore.get('daily_'+d),corrected);
 assert.equal(updated.rows[0].highway,itemized);assert.equal(updated.parkingStatus,'waiting');
 await list(B,corrected).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();
 await status(B,/ゴミ箱の状態を先に/);
 const showBin=async p=>{if(!await p.locator('#dailyTrash').evaluate(x=>x.open))await p.locator('#dailyTrash > summary').click();};
 await showBin(B);
 await bin(B,tollDate).getByRole('button',{name:'内容を見る'}).click();
 await bin(B,tollDate).locator('.daily-readonly').waitFor({state:'visible'});
 assert.match(await bin(B,tollDate).locator('.daily-readonly').innerText(),/640円 ＋ 450円 ＋ 640円/);
 assert.match(await bin(B,tollDate).locator('.daily-readonly').innerText(),/閲覧のみ/);
 assert.ok((await B.evaluate(id=>ExpenseDraftStore.get(id),tollId)).dailyTrashed);
 await bin(B,tollDate).getByRole('button',{name:'元に戻す'}).click();await status(B,/二重計上/);
 assert.match(await bin(B,tollDate).locator('[data-feedback$=":元に戻す"]').innerText(),/二重計上/);
 await bin(B,tollDate).getByText('削除オプション').click();
 await bin(B,tollDate).getByRole('button',{name:'完全に削除'}).click();await status(B,/未反映/);
 assert.match(await bin(B,tollDate).locator('[data-feedback$=":完全に削除"]').innerText(),/ゴミ箱への移動をDriveに反映/);
 await bin(B,tollDate).getByRole('button',{name:'ゴミ箱への移動をDriveに反映'}).click();await status(B,/同期しました/);
 await list(B,corrected).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();await status(B,/同期しました/);
 await fresh(A);await refresh(A);
 await online(A,tollDate).getByRole('button',{name:'ゴミ箱の状態を端末に取り込む'}).click();await status(A,/ゴミ箱の状態をこの端末に反映/);
 assert.equal(await tollLocal(A).count(),0);
 // Simulate a transport failure mid-purge, retry from the verified marker, and reflect only on this copy.
 deleteBudget=1;
 await bin(B,tollDate).getByText('削除オプション').click();
 await bin(B,tollDate).getByRole('button',{name:'完全に削除'}).click();await status(B,/503/);
 await refresh(B);
 assert.match(await online(B,tollDate).innerText(),/削除処理中|完全削除済み/);
 deleteBudget=Infinity;
 await online(B,tollDate).getByRole('button',{name:'Driveの完全削除を再開'}).click();await status(B,/完全削除が完了/);
 const keep=originals.filter(x=>x.f.name.startsWith('day-'+tollDate+'-'));
 assert.equal(keep.length,1);assert.equal(JSON.parse(keep[0].body).draft.dailyPurged,true);
 assert.ok(!keep[0].body.includes('1730')&&!keep[0].body.includes('rows'));
 assert.equal(originals.filter(x=>x.f.name.startsWith('day-'+date+'-')).length,2);
 for(const p of [B,A]){
    await refresh(p);await online(p,tollDate).getByRole('button',{name:'削除をこの端末に反映'}).click();
    await status(p,/削除をこの端末に反映しました/);
    assert.equal(await p.evaluate(id=>ExpenseDraftStore.get(id),tollId),undefined);
 }
 // The local-only bin supports restore and fully deleting without Drive.
 const only='2026-03-09';
 await fresh(A);
 await row(A).locator('.exp-date').fill(only);await row(A).locator('.exp-parking').fill('300');
 await A.locator('#dailyParkingStatus').selectOption('waiting');await A.locator('#draftReceiptSource').selectOption('none');
 await A.locator('#dailyDraftCreate').click();
 await view(A,'Drafts');await manage(list(A,only));await list(A,only).getByRole('button',{name:'ゴミ箱へ移す'}).click();await status(A,/ゴミ箱に移しました/);
 await showBin(A);
 await bin(A,only).getByRole('button',{name:'元に戻す'}).click();await status(A,/元に戻しました/);
 await view(A,'Drafts');await manage(list(A,only));await list(A,only).getByRole('button',{name:'ゴミ箱へ移す'}).click();await status(A,/ゴミ箱に移しました/);
 await bin(A,only).getByText('削除オプション').click();
 await bin(A,only).getByRole('button',{name:'完全に削除'}).click();await status(A,/完全に削除しました/);
 assert.equal(await A.evaluate(d=>ExpenseDraftStore.get('daily_'+d),only),undefined);

 // Overnight packet is one card on both devices, with both dates retained.
 const first='2026-03-24',last='2026-03-26';
 await fresh(A);
 await row(A).locator('.exp-date').fill(first);
 await row(A).locator('.exp-parking').fill('200');
 await A.getByRole('button',{name:'＋ 別の日の明細を追加',exact:true}).click();
 await A.locator('.exp-row').last().locator('.exp-date').fill(last);
 await A.locator('.exp-row').last().locator('.exp-parking').fill('300');
 await A.locator('#dailyOvernight').check();
 await A.locator('#draftReceiptSource').selectOption('none');
 await A.locator('#dailyDraftCreate').click();
 await view(A,'Drafts');
 await list(A,first).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();
 await status(A,/同期しました/);
 await refresh(B);
 await online(B,first).getByRole('button',{name:'この日を端末に取り込む'}).click();
 await status(B,/端末に保存しました/);
 const packet=await B.evaluate(d=>ExpenseDraftStore.get('daily_'+d),first);
 assert.equal(packet.overnight,true);
 assert.deepEqual(packet.rows.map(r=>[r.date,r.parking]),[[first,'200'],[last,'300']]);
 assert.equal(await list(B,last).count(),1);
 // Purge an actual synced copy with both kinds of evidence; leave the sources in their separate stores.
 const sourceBefore=await B.evaluate(async date=>{
    const draft=await ExpenseDraftStore.get('daily_'+date);
    await EtcStore.save(draft.etcEvidence);
    return {parking:ParkingManager.getItems().map(x=>x.id),etc:(await EtcStore.read()).records.map(x=>x.id)};
 },date);
 assert.equal(sourceBefore.parking.length,1);assert.equal(sourceBefore.etc.length,1);
 await view(B,'Drafts');await manage(local(B));await local(B).getByRole('button',{name:'ゴミ箱へ移す'}).click();
 await status(B,/ゴミ箱に移しました/);
 await showBin(B);
 await bin(B,date).getByRole('button',{name:'内容を見る'}).click();
 await bin(B,date).locator('.daily-readonly').getByText(/添付：領収書 1枚 ／ ETC 1件/).waitFor();
 await bin(B,date).getByRole('button',{name:'ゴミ箱への移動をDriveに反映'}).click();await status(B,/同期しました/);
 await bin(B,date).getByText('削除オプション').click();
 await bin(B,date).getByRole('button',{name:'完全に削除'}).click();await status(B,/完全に削除しました/);
 assert.equal(await summary(B),undefined);
 assert.deepEqual(await B.evaluate(async()=>({parking:ParkingManager.getItems().map(x=>x.id),etc:(await EtcStore.read()).records.map(x=>x.id)})),sourceBefore);
 assert.ok(await B.evaluate(d=>ExpenseDraftStore.get('daily_'+d),first));
 // An independently saved phone draft stays intact until explicit comparison and selection.
 const contested='2026-03-29', getContested=p=>p.evaluate(d=>ExpenseDraftStore.get('daily_'+d),contested);
 for(const [p,amount] of [[A,'3800'],[B,'1400']]){
     await fresh(p);await row(p).locator('.exp-date').fill(contested);
     await row(p).locator('.exp-parking').fill(amount);
     await p.locator('#dailyParkingStatus').selectOption('waiting');
     await p.locator('#draftReceiptSource').selectOption('none');
     await p.locator('#dailyDraftCreate').click();
     await view(p,'Drafts');await list(p,contested).waitFor();
 }
 await list(A,contested).getByRole('button',{name:'保存済みの内容をDriveへ'}).click();await status(A,/同期しました/);
 const cloudBefore=originals.length;
 await list(B,contested).getByRole('button',{name:'Driveの版を確認'}).click();
 const comparison=list(B,contested).locator('section').filter({hasText:'いまの端末'});
 await comparison.getByText('Driveの版',{exact:true}).waitFor();
 assert.match(await comparison.innerText(),/1,400円[\s\S]*3,800円/);
 assert.equal((await getContested(B)).rows[0].parking,'1400');
 await comparison.getByRole('button',{name:'閉じる',exact:true}).click();
 assert.equal((await getContested(B)).rows[0].parking,'1400');
 await list(B,contested).getByRole('button',{name:'Driveの版を確認'}).click();
 await comparison.getByRole('button',{name:'Drive版をこの端末に取り込む'}).click();
 await status(B,/端末に保存しました/);
 const merged=await getContested(B);
 assert.equal(merged.rows[0].parking,'3800');
 assert.equal(merged.dailyDirty,false);
 assert.equal(merged.dailyDeviceCopies[0].rows[0].parking,'1400');
 assert.equal(originals.length,cloudBefore);
 await list(B,contested).getByRole('button',{name:'精算書と添付を見る'}).click();
 await list(B,contested).getByText(/取り込み前の端末控え/).click();
 await list(B,contested).getByText(/駐車場 1,400円/).waitFor();
 await list(B,contested).getByRole('button',{name:'この日の精算を進める'}).click();
 await row(B).locator('.exp-parking').waitFor();
 await view(B,'Drafts');
 await list(B,contested).getByRole('button',{name:'Driveの版を確認'}).click();
 await comparison.getByRole('button',{name:'Drive版をこの端末に取り込む'}).click();
 await status(B,/端末に保存しました/);
 assert.equal((await getContested(B)).dailyDeviceCopies.length,1);
 const nextDate='2026-03-30';
 await view(B,'Drafts');
 await B.locator('#dailyWorkDate').fill(nextDate);
 await B.locator('#dailyWorkOpen').click();
 await B.getByRole('heading',{name:nextDate+' の精算',exact:true}).waitFor();
 assert.equal(await row(B).locator('.exp-date').inputValue(),nextDate);
 assert.equal(await row(B).locator('.exp-parking').inputValue(),'');
 assert.equal(await B.locator('[data-day-task="pdf"]').isDisabled(),true);
 assert.equal(await B.evaluate(d=>ExpenseDraftStore.get('daily_'+d),nextDate),undefined);
 assert.equal((await getContested(B)).rows[0].parking,'3800');
 const remaining=originals.filter(x=>x.f.name.startsWith('day-'+date+'-'));
 assert.equal(remaining.length,1);assert.equal(JSON.parse(remaining[0].body).draft.dailyPurged,true);
 await B.goto(base+prefix+'?v=139&trial=1',{waitUntil:'load'});
 await B.evaluate(()=>{
   localStorage.setItem('mm_customers_2099-01','PROD_DO_NOT_TOUCH');
 });
 await B.getByRole('button',{name:'架空の精算例を開く'}).click();
 const sample=list(B,'2030-12-23');
 await sample.getByText(/架空の訪問先/).first().waitFor();
 await sample.getByText(/1,400円.*ETC 確認待ち/).waitFor();
 assert.equal(await B.evaluate(()=>AppProfile.staging && AppProfile.storagePrefix==='stg:' && localStorage.getItem('mm_customers_2099-01')==='PROD_DO_NOT_TOUCH'),true);
 await sample.getByRole('button',{name:'この日の精算を進める'}).click();
 const flow=B.getByRole('list',{name:'この日の精算の順番'});
 await flow.waitFor();
 assert.deepEqual(await flow.locator('li').evaluateAll(nodes=>nodes.map(n=>n.dataset.dayStep)),['distance','parking','etc','save','pdf']);
 assert.match(await flow.locator('[data-day-step="distance"]').innerText(),/139.6 km/);
 assert.match(await flow.locator('[data-day-step="parking"]').innerText(),/1,400円.*1枚/);
 assert.match(await flow.locator('[data-day-step="etc"]').innerText(),/高速代の確認待ち.*合計に入りません/);
 assert.equal(await flow.locator('[aria-current="step"]').getAttribute('data-day-step'),'save');
 await flow.getByRole('button',{name:'高速代の明細を開く'}).click();
 assert.equal(await B.locator('#etcSection').evaluate(e=>e.open),true);
 await flow.getByRole('button',{name:'保留のまま下書きへ'}).click();
 assert.equal(await B.locator('#dailyParkingStatus').inputValue(),'waiting');
 await B.locator('[data-day-task="pdf"]').click();
 await B.getByRole('dialog',{name:'保存済み精算書のプレビュー'}).waitFor();
 await B.getByRole('dialog',{name:'保存済み精算書のプレビュー'}).press('Escape');
 await flow.getByRole('button',{name:'現金の通行券を付ける'}).click();
 assert.equal(await B.locator('#cashTollDate').inputValue(),'2030-12-23');
 await B.locator('#cashTollRoad').fill('試験有料道路');
 await B.locator('#cashTollAmount').fill('50');
 const jpeg=await B.evaluate(()=>{const c=document.createElement('canvas');c.width=100;c.height=150;c.getContext('2d').fillRect(20,20,60,110);return c.toDataURL('image/jpeg');});
 await B.locator('#cashTollPhoto').setInputFiles({name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpeg.split(',')[1],'base64')});
 await B.locator('#cashTollAdd').click();
 await B.getByText('写真を追加しました。金額は変わりません。', {exact:false}).waitFor({timeout:4000}).catch(async error=>{throw new Error(await B.locator('#cashTollStatus').innerText(),{cause:error});});
 assert.equal(await row(B).locator('.exp-highway').inputValue(),'100');
 await B.locator('#expDraftSave').click();
 await B.waitForFunction(async()=> (await ExpenseDraftStore.get('daily_2030-12-23'))?.cashTollReceipts?.length===2);
 await view(B,'Drafts');
 await sample.getByRole('button',{name:'精算書と添付を見る'}).click();
 await sample.getByText('現金の通行券（2枚）',{exact:true}).click();
 await sample.getByText(/試験有料道路.*50円/).click();
 const attachment=sample.getByRole('img',{name:'現金の通行券',exact:true}).last();
 await attachment.waitFor();
 await attachment.evaluate(img=>img.decode());
 if(process.env.JSPDF_FIXTURE){
    await sample.getByRole('button',{name:'現金の通行券PDFを見る'}).click();
    await B.locator('#parkingPdfDialog').waitFor();
    assert.match(await B.locator('#parkingPdfDownload').getAttribute('download'),/現金の通行券_2030-12-23\.pdf$/);
    assert.equal(await B.locator('#parkingPdfPages img').count(),1);
    const bytes=await B.locator('#parkingPdfDownload').evaluate(async a=>new Uint8Array(await (await fetch(a.href)).arrayBuffer()).slice(0,5).join(','));
    assert.equal(bytes,'37,80,68,70,45');
 }
  assert.deepEqual([...desktop.errors,...mobile.errors],[]);
 console.log('PASS: two device profiles, date scoping, images and ETC, dedupe, corrupt data, account isolation, stale write, monthly PDF, reload, itemized toll hold and release, date correction, trash, restore, and resumable scoped purge');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
