const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const RequestParser = require('../map/request-parser');
const MfDedupe = require('../map/mf-dedupe');

test('添付PDFを手動で取り込み直すと、別の月にある旧版の浦安相当を保ち、未登録の2店舗だけ追加', async () => {
    const rows = RequestParser.parsePdfText([
        '業務依頼書','顧客名 株式会社架空商事','・南駅前店/千葉県架空市南1-2-3',
        '所在地 ・中央店/千葉県架空市中央2-3-4','・北駅前店/千葉県架空市北3-4-5',
        '3店舗の現地調査をお願い致します。','特記事項'
    ].join('\n'),'業務依頼書（現調3店舗）.pdf · 1ページ');
    const old = {
        id:'old', company:'株式会社架空商事', address:'・中央店/千葉県架空市中央2-3-4',
        appoDate:'2026-12-23T14:00', status:'appointed', routeId:'route-23', purpose:'その他'
    };
    const lists = new Map([['2026-12',[]],['unscheduled',[old]]]);
    const el = new Map();
    const document = { getElementById(id) {
        if (!el.has(id)) el.set(id,{value:'',replaceChildren(){},scrollIntoView(){},focus(){},
            addEventListener(k,fn){this[k]=fn;}});
        return el.get(id);
    }};
    const c = vm.createContext({
        document, RequestParser, MfDedupe, AbortController, crypto:require('node:crypto').webcrypto,
        ExpenseImport:{escapeHtml:String}, RequestReader:{read:async()=>rows},
        RouteManager:{updateRoutePanel(){}}, MapCore:{refreshAllMarkers(){},async geocodeAndPlot(){}},
        DataStorage:{
            getCustomersForWorkspace:ws=>lists.get(ws)||[], getCurrentWorkspaceId:()=> '2026-12',
            getWorkspaces:()=>Array.from(lists.keys(),id=>({id})),
            saveCustomersForWorkspace:(ws, data)=>lists.set(ws,data), switchWorkspace(){},
            createWorkspace:id=>lists.set(id,[])
        }
    });
    vm.runInContext(fs.readFileSync(require.resolve('../map/request-import'),'utf8'),c);
    vm.runInContext('RequestImport.init()',c);
    const load = () => vm.runInContext('RequestImport.handleFile({target:{files:[{name:"架空.pdf"}]}})',c);
    await load();
    assert.match(el.get('requestImportSave').textContent,/選択した2件/);
    assert.match(el.get('requestImportResults').innerHTML,/同じ店舗は登録済み/);
    await el.get('requestImportSave').click();
    assert.deepEqual(Array.from(lists.get('2026-12'),x=>x.company),['株式会社架空商事 南駅前店','株式会社架空商事 北駅前店']);
    assert.deepEqual(lists.get('unscheduled'),[old]);
    await load();
    assert.match(el.get('requestImportSave').textContent,/選択した0件/);
});
