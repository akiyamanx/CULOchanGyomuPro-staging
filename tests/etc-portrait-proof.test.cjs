const test=require('node:test'),a=require('node:assert/strict');
const D=require('../expense/etc-document'),J=require('../expense/etc-journey');
// Synthetic only. Android print-to-PDF uses portrait paper, with the original
// landscape 5×2 layout scaled to the top half; never include a customer's PDF.
const widths=595, height=841, scale=widths/842;
function makeCell(col,row,pending=true,number='X00000‑000000‑000001') {
 const xs=[17.28,177.48,335.88,494.28,652.68], ys=[17.92,297.28];
 const lines=['利 用 証 明 書','料金所(自) 架空入口','料金所(至) 架空出口','２６年１２月１６日 ６時 １０分','通行料金 ￥１，６００−','取扱番号 '+number,pending?'※通行料金は確定しておりません。':'登録番号：T0000000000000'];
 return lines.map((text,i)=>({x:(xs[col]+8)*scale,y:(ys[row]+20+i*17)*scale,text}));
}
test('portrait print-to-PDF: partial final page, correct crop, pending fares without issuer',()=>{
 const parts=[...makeCell(0,0),...makeCell(4,1,true,'X00000‑000000‑000002')];
 const records=D.pageCells(parts,widths,height);
 a.equal(records.length,2);a.equal(records[0].date,'2026-12-16');a.equal(records[0].time,'06:10');
 a.equal(records[0].amount,1600);a.equal(records[0].fareStatus,'pending');a.equal(records[0].issuer,'');
 a.equal(records[0].number,'X00000-000000-000001');
 a.ok(records[1].rect.y>200&&records[1].rect.y+records[1].rect.h<420);
 a.equal(D.merge(records,records).added,0);
});
test('portrait rejects unrelated lower-half content and incomplete non-pending certificates',()=>{
 a.throws(()=>D.pageCells([...makeCell(0,0),{x:40,y:600,text:'unrelated'}],widths,height),/配置/);
 a.equal(D.parseCell('利用証明書 26年12月16日 6時10分 通行料金 ¥1600 取扱番号 X00000-000000-000001').valid,false);
});
test('provisional certificate cannot become payable, but can be excluded',()=>{
 const day={date:'2026-12-16',stops:[],legs:[{id:'L'}]}, r={...D.parseCell(makeCell(0,0).map(x=>x.text).join('\n')),owner:'hq',legId:'L',claimAmount:1600,visitCompany:'架空先',machineName:'架空機',purpose:'点検'};
 a.throws(()=>J.confirm(r,day),/料金未確定/);a.equal(J.totals([r],day).amount,0);
 r.owner='other';J.confirm(r,day);a.equal(J.totals([r],day).other,1);
});
test('landscape original remains supported; finalized issuer ID stays compatible',()=>{
 const parts=makeCell(2,1,false).map(p=>({x:p.x/scale,y:p.y/scale,text:p.text}));
 const records=D.pageCells(parts,842,595);
 a.equal(records.length,1);a.equal(records[0].id,'etc-proof:T0000000000000:X00000-000000-000001');
 a.notEqual(records[0].fareStatus,'pending');
});
test('pending marker survives the daily packet save and reload',async()=>{
 const Daily=require('../expense/daily-draft'),src=D.pageCells(makeCell(0,0),widths,height)[0];
 const d=Daily.start({rows:[{date:src.date}],parkingReceipts:{items:[]},etcEvidence:{records:[{...src,owner:'hold',confirmed:false}],days:{},selectedDate:src.date}},'waiting');
 const packet=await Daily.encode(d,'');
 a.equal((await Daily.decode(packet.blob,packet)).etcEvidence.records[0].fareStatus,'pending');
});
