const test=require('node:test'),a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const DailyDraft=require('../expense/daily-draft'),ExpenseImport=require('../expense/expense-import');
function setup() {
 const dates=['2026-03-24','2026-03-26'];
 function row(date) {
   const f=new Map();return {dataset:{},querySelector(key){if(!f.has(key))f.set(key,{value:key==='.exp-date'?date:''});return f.get(key)}};
 }
 const rows=dates.map(row), records=new Map(), feedback=[];
 const ctx=vm.createContext({
   document:{getElementById:()=>undefined,querySelectorAll:()=>rows},
   DailyDraft,ExpenseImport,DailyDraftUI:{enabled:()=>true,overnight:()=>true,status:()=> 'waiting',reportSave:message=>feedback.push(message),selected:()=>{},showMonth:()=>{}},
   ExpenseDraftReceipts:{capture:async()=>({items:[],pageSize:6}),load:()=>{}},
   ExpenseDraftStore:{get:async id=>records.get(id),save:async draft=>records.set(draft.id,draft)},
   confirm:()=>true,alert:()=>{}
 });
 vm.runInContext(fs.readFileSync(require.resolve('../expense/expense-manager.js'),'utf8'),ctx);
 return {manager:vm.runInContext('ExpenseManager',ctx),records,rows,feedback,dates};
}
test('update saved two-day trip in place; subsequent date edit stays forbidden',async()=>{
 const {manager,records,rows,feedback,dates}=setup();
 const id=await manager.saveDraft({daily:true});
 a.equal(id,'daily_2026-03-24');
 rows[0].querySelector('.exp-measured-distance').value='312.5';
 rows[0].querySelector('.exp-highway').value='500,1400,2100';
 rows[1].querySelector('.exp-highway').value='2100,1400,500';
 a.equal(await manager.saveDraft(),id,feedback.at(-1));
 a.equal(records.size,1);
 const d=records.get(id);
 a.deepEqual(Array.from(d.rows,r=>r.date),dates);a.equal(d.overnight,true);
 a.equal(d.rows[0].gasCost,'7275');a.equal(d.rows[0].highway,'500,1400,2100');
 a.equal(d.rows[1].highway,'2100,1400,500');
 rows[1].querySelector('.exp-date').value='2026-03-25';
 a.equal(await manager.saveDraft(),undefined);
 a.match(feedback.at(-1),/保存済みの出張の作業日は変更できません/);
 a.equal(records.get(id),d);
});
test('saving the same content does not mark a synced day as changed',async()=>{
 const {manager,records,feedback}=setup();
 const id=await manager.saveDraft({daily:true});
 const previous=records.get(id);
 records.set(id,{...previous,dailyDirty:false,dailyBase:'base'});
 a.equal(await manager.saveDraft(),id,feedback.at(-1));
 a.equal(records.get(id).dailyDirty,false);
});
