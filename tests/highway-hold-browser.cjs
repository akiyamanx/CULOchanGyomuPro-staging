// Isolated browser test. No live account, network, or real expense data.
const assert=require('node:assert/strict'), http=require('node:http'), fs=require('node:fs'), path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), prefix='/CULOchanGyomuPro-staging/';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 const file=path.resolve(root,pathname.slice(prefix.length)||'index.html');
 if(!pathname.startsWith(prefix)||!file.startsWith(root+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
 const base='http://127.0.0.1:'+server.address().port;
 for(const viewport of [{width:1280,height:850},{width:390,height:844}]){
  const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
  await ctx.addInitScript(()=>{document.addEventListener('DOMContentLoaded',()=>{try{window.__cocomiOpening&&window.__cocomiOpening.skip()}catch(e){}})}); // 起動オープニングは読み込み直後に閉じる
  await ctx.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.fulfill({status:200,body:'',contentType:'application/javascript'}));
  const page=await ctx.newPage();const alerts=[];
  page.on('dialog',d=>{if(d.type()==='alert')alerts.push(d.message());return d.accept();});
  await page.goto(base+prefix,{waitUntil:'load'});
  const open=async()=>page.locator('[data-tab="expense"]').click();
  await open();
  await page.evaluate(()=>{document.getElementById('expDestCompany').value='試験企業';});
  const row=page.locator('.exp-row').first(), status=row.locator('.exp-toll-status');
  await row.locator('.exp-date').fill('2026-11-02');
  await row.locator('.exp-distance').fill('89');
  await row.locator('.exp-parking').fill('500');
  await row.locator('.exp-highway').fill('1730');
  await row.locator('.exp-highway-count').fill('3');
  await status.selectOption('hold');
  await row.locator('.exp-toll-reason').fill('請求条件の回答を待つ');
  assert.equal(await page.locator('#expGrandTotal').innerText(),'¥500');
  await page.locator('#expHighwayHoldCount').click();
  await page.getByRole('button',{name:/2026-11-02.*1,730円.*請求条件/}).click();
  assert.equal(await status.evaluate(e=>e===document.activeElement),true);
  assert.equal(await page.evaluate(()=>ExpenseManager.blocksEtcSubmission('2026-11-02')),true);
  assert.equal(await page.evaluate(()=>ExpenseManager.blocksEtcSubmission('2026-11-03')),false);
  if(process.env.HOLD_SCREENSHOT_DIR) await row.screenshot({path:path.join(process.env.HOLD_SCREENSHOT_DIR,'highway-hold-'+viewport.width+'.png')});
  async function pdfCheck(include){
   // Run the app's actual generation path and inspect exactly the DOM supplied for PDF rendering.
   const packet=await page.evaluate(async()=>{
    const seen=[];
    window.jspdf={jsPDF:class {addPage(){} save(){seen.push('saved');}}};
    const restore=PdfRenderer.addPage;
    PdfRenderer.addPage=async (_,el)=>seen.push(el.innerText);
    try{await ExpensePdf.generate();return seen;}finally{PdfRenderer.addPage=restore;}
   });
   assert.equal(packet.at(-1),'saved',alerts.join('\n'));
   const txt=packet[0];
   assert.match(txt,/89キロ/);
   assert.equal(txt.includes('1730円'),include);
   assert.equal(txt.includes('3枚'),include);
   assert.match(txt,include?/総合計: 2,230円/:/総合計: 500円/);
  }
  await pdfCheck(false);
  await page.locator('#draftReceiptSource').selectOption('none');
  await page.locator('#expDraftSave').click();
  await page.waitForFunction(()=>document.getElementById('expDraftSave').textContent.includes('更新'));
  let list=await page.evaluate(()=>ExpenseDraftStore.list());assert.equal(list.length,1);assert.equal(list[0].highwayHoldCount,1);
  let raw=await page.evaluate(id=>ExpenseDraftStore.get(id),list[0].id);
  assert.equal(raw.rows[0].highway,'');assert.equal(raw.rows[0].highwayReview.amount,'1730');
  await page.reload({waitUntil:'load'});await open();
  await page.locator('#expHighwayHoldCount').click();
  await page.getByRole('button',{name:/試験企業.*確認待ち 1件/}).click();
  await page.waitForFunction(()=>document.querySelector('.exp-toll-status')?.value==='hold');
  assert.equal(await row.locator('.exp-highway').inputValue(),'1730');
  assert.equal(await row.locator('.exp-distance').inputValue(),'89');
  assert.equal(await row.locator('.exp-toll-reason').inputValue(),'請求条件の回答を待つ');
  await status.selectOption('excluded');await pdfCheck(false);
  assert.equal(await page.locator('#expHighwayHolds').isVisible(),false);
  await status.selectOption('claim');await pdfCheck(true);
  assert.equal(await page.evaluate(()=>ExpenseManager.blocksEtcSubmission('2026-11-02')),false);
  await page.locator('#expDraftSave').click();
  await page.waitForFunction(async()=>{const rows=await ExpenseDraftStore.list();return rows.length===1&&rows[0].highwayHoldCount===0;});
  // Start with real ETC calculations and a genuine reflection into the expense row.
  await page.evaluate(async()=>{
   const date='2026-11-02';
   const day={date,stops:[{id:'home_start',name:'架空拠点',address:'架空住所',job:'hq'},{id:'visit',name:'試験企業',address:'架空訪問先',job:'hq'}],legs:[{id:'leg1',fromId:'home_start',toId:'visit',label:'架空拠点 → 試験企業',distanceOwner:'hq',km:89}]};
   const rec={id:'sample-trip',date,amount:1730,owner:'hq',legId:'leg1',claimAmount:1730,
      visitCompany:'試験企業',machineName:'架空機種',purpose:'点検'};
   EtcJourney.confirm(rec,day);
   const evidence={records:[rec],days:{[date]:day},selectedDate:date};
   EtcWorkflow.load(evidence);
   await document.getElementById('etcReflect').onclick();
   window.fixtureEvidence=evidence;
  });
  await status.selectOption('hold');
  assert.equal(await row.locator('.exp-highway-count').inputValue(),'1');
  await page.evaluate(()=>{
   // The same persisted marker used when the route plan changes.
   window.fixtureEvidence.days['2026-11-02'].planChanged=true;
   EtcWorkflow.load(window.fixtureEvidence);
  });
  const preview=await page.evaluate(async()=>{
   const seen=[];
   window.jspdf={jsPDF:class {save(filename){seen.push(filename);}}};
   const restore=PdfRenderer.addPage;
   PdfRenderer.addPage=async(_,el)=>seen.push(el.innerText);
   try{await ExpensePdf.generate();return seen;}finally{PdfRenderer.addPage=restore;}
  });
  assert.match(preview[0],/確認用・提出不可/);
  assert.match(preview[0],/総合計: 500円/);
  assert.doesNotMatch(preview[0],/89キロ|1730円/);
  assert.match(preview[1],/^確認用_交通費精算_/);
  assert.equal(await row.locator('.exp-distance').inputValue(),'89');
  await status.selectOption('claim');
  await page.evaluate(()=>ExpensePdf.generate());
  assert.match(alerts.at(-1),/反映し直してください/);
  await ctx.close();console.log('PASS viewport '+viewport.width+': hold, PDF data, IndexedDB reload, excluded, release, stale ETC route');
 }
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
