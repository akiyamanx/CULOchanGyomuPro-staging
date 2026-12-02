const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
function fixture(){
    class Element {
        constructor(tag) { this.tagName=tag; this.children=[]; this.dataset={}; this.attributes={}; this.hidden=false; this.classList={toggle(){}}; }
        set textContent(value){this.children=[]; this.ownText=String(value);}
        get textContent(){return (this.ownText||'')+this.children.map(e=>e.textContent).join('');}
        append(...children){this.children.push(...children);}
        replaceChildren(...children){this.children=children; this.ownText='';}
        descendants(){return this.children.flatMap(e=>[e,...e.descendants()]);}
        querySelectorAll(key){return this.descendants().filter(e=>key==='[data-feedback]'?e.dataset.feedback!==undefined:key==='input:checked'?e.tagName==='input'&&e.checked:e.tagName===key);}
        querySelector(key){return this.querySelectorAll(key)[0];}
        setAttribute(key,value){this.attributes[key]=value;}
        removeAttribute(key){delete this.attributes[key];}
        focus(){}
    }
    const elements={}, doc={
        getElementById:id=>elements[id]??=new Element('div'),
        createElement:tag=>new Element(tag),
        createTextNode:text=>Object.assign(new Element('text'),{textContent:text}),
        addEventListener(){}
    };
    const date='2026-03-04', id='daily_'+date;
    let stored={workDate:date,id,dailyTrashed:true,dailyDirty:true,dailyBase:'abc',updatedAt:42,parkingStatus:'waiting',destCompany:'架空現場',
        rows:[{distance:127,parking:500,highwayReview:{status:'hold',amount:'640、450'}}],
        parkingReceipts:{items:[{visitCompany:'架空駐車場',amount:500}]},etcEvidence:{records:[{amount:640,owner:'hold'}]}};
    let writes=0, confirms=0;
    doc.getElementById('dailyDraftMonth').value='2026-03';
    doc.getElementById('dailyTrash').append(doc.createElement('summary'));
    for(const key of ['dailyDraftList','dailyTrashList','dailyDriveList']) doc.getElementById('dailyDraftPanel').append(doc.getElementById(key));
    const ui=vm.runInNewContext(fs.readFileSync(require.resolve('../expense/daily-draft-ui.js'),'utf8')+'\nDailyDraftUI',{
        document:doc,AppProfile:{staging:true,channel:'gyomupro-staging'}, DriveTransfer:{state:()=>({})},
        DailyDraft:{statuses:{waiting:'駐車場待ち'},id:s=>'daily_'+s},
        HighwayReview:{unpack:r=>({...r,highway:r.highwayReview.amount}),status:r=>r.status},
        ExpenseManager:{isBusy:()=>false,activeDraft:()=>null,previewDraftReceipts:()=>{},renderDraftList:()=>{ui.renderLocal(summaries());},
            withDailyChange:(_id,fn)=>fn()},
        ExpenseDraftStore:{get:async()=>stored,syncDaily:async(next)=>{writes++;stored=next;},remove:()=>{writes++;}},
        confirm:()=>{confirms++;return true;}
    });
    const summaries=()=>[{...stored, rows:undefined,parkingReceipts:undefined,etcEvidence:undefined,receiptCount:1,etcCount:1}];
    ui.renderLocal(summaries());
    const el=doc.getElementById, find=(parent,label)=>el(parent).querySelectorAll('button').find(b=>b.textContent===label);
    return {el,find,id,stored:()=>stored,writes:()=>writes,confirms:()=>confirms};
}
test('trash opens read-only details, including held tolls, without restoring or writing',async()=>{
    const f=fixture(), view=f.find('dailyTrashList','内容を見る');
    assert.ok(view);
    await view.onclick();
    const text=f.el('dailyTrashList').textContent;
    assert.match(text,/走行距離127 km/);
    assert.match(text,/ETC・高速代640円 ＋ 450円（保留・精算には未反映）/);
    assert.match(text,/駐車場代500円/);
    assert.match(text,/架空駐車場/);
    assert.equal(f.stored().dailyTrashed,true);
    assert.equal(f.writes(),0);
    assert.equal(f.el('dailyDraftList').querySelectorAll('input:checked').length,0);
});
test('unsynced trash blocks permanent deletion before confirmation and explains next step on the row',async()=>{
    const f=fixture();
    await f.find('dailyTrashList','完全に削除').onclick();
    const feedback=f.el('dailyTrashList').querySelector('[data-feedback]');
    assert.match(feedback.textContent,/未反映.*ゴミ箱への移動をDriveに反映/);
    assert.equal(f.writes(),0);
    assert.equal(f.confirms(),0);
});
test('restore result survives rendering and tells the user the action was local',async()=>{
    const f=fixture();
    await f.find('dailyTrashList','元に戻す').onclick();
    assert.equal(f.stored().dailyTrashed,false);
    assert.equal(f.writes(),1);
    assert.match(f.el('dailyTrashResult').textContent,/この端末.*元に戻しました.*Drive/);
});
