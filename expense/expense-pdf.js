// ==========================================
// CULOchan業務Pro — 精算書PDF出力 v1.2
// このファイルは交通費精算書のPDF生成を担当する
// html2canvas + jsPDF で横向きA4に12列（駐車場代専用欄）テーブルを描画
// 日本ROメンテナンスサービス向けの書式
// v1.1改修 - 行先セルを会社名行＋住所行の2段表示に対応
// v1.2修正 - 行先セルの高さを拡大(50→60px)、会社名と住所の間のmarginを縮小(4px→1px)
//
// 依存: app-core.js, expense-manager.js, html2canvas, jsPDF
// ==========================================

const ExpensePdf = (() => {

    let busy = false;

    function destinationLine(value) {
        return String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).join(' → ');
    }

    function pageHeader(header, rows, pageRows) {
        const result = { ...header };
        for (const key of ['destCompany', 'destAddress']) {
            const auto = rows.filter(row => row.destCompany || row.destAddress).map(row => row.month + '/' + row.day + ' ' + row[key]).join('\n');
            if (auto && header[key] === auto) {
                result[key] = pageRows.filter(row => row.destCompany || row.destAddress).map(row => row[key]).filter(Boolean).join(' → ');
            }
        }
        return result;
    }

    function _buildPdfDom(header, rows) {
        const old = document.getElementById('expPdfContent');
        if (old) old.remove();

        const dateObj = new Date(header.submitDate);
        const year = dateObj.getFullYear();
        const month = dateObj.getMonth() + 1;
        const day = dateObj.getDate();
        const dateStr = Number.isNaN(dateObj.valueOf()) ? '未入力' : year + '年　　' + month + '月　　' + day + '日';

        const totals = { gas: 0, highway: 0, parking: 0, other: 0, ship: 0, train: 0, air: 0, hotel: 0, all: 0 };
        let dataRowsHtml = '';

        rows.forEach(r => {
            const gas = parseInt(r.gasCost) || 0;
            const highway = ExpenseManager.parseHighway(r.highway);
            const parking = parseInt(r.parking) || 0;
            const other = parseInt(r.other) || 0;
            const ship = parseInt(r.ship) || 0;
            const train = parseInt(r.train) || 0;
            const air = parseInt(r.air) || 0;
            const hotel = parseInt(r.hotel) || 0;
            const rowTotal = gas + highway + parking + other + ship + train + air + hotel;

            totals.gas += gas; totals.highway += highway; totals.parking += parking; totals.other += other;
            totals.ship += ship; totals.train += train; totals.air += air;
            totals.hotel += hotel; totals.all += rowTotal;

            let distDisp = '';
            if (r.distance) distDisp = r.distance + 'キロ';
            if (gas) distDisp += '\n' + gas + '円';

            let hwDisp = '';
            if (r.highway) {
                const amounts = r.highway.split(/[,、，]/).map(v => v.trim()).filter(v => v);
                hwDisp = amounts.map(a => parseInt(a) + '円').join('\n');
                if (r.highwayCount) hwDisp += '\n' + r.highwayCount + '枚';
            }

            let hotelDisp = '';
            if (hotel) {
                hotelDisp = hotel + '円';
                if (r.hotelName) hotelDisp += '\n' + r.hotelName;
            }

            dataRowsHtml += '<tr>'
                + '<td style="height:50px;">' + _esc(r.month) + '</td>'
                + '<td style="height:50px;">' + _esc(r.day) + '</td>'
                + '<td style="height:50px;">' + _esc(r.transport) + '</td>'
                + '<td style="height:50px;"><span class="cell-content">' + _esc(distDisp) + '</span></td>'
                + '<td style="height:50px;"><span class="cell-content">' + _esc(hwDisp) + '</span></td>'
                + '<td style="height:50px;">' + (parking ? parking + '円' : '') + '</td>'
                + '<td style="height:50px;">' + (other ? other + '円' : '') + '</td>'
                + '<td style="height:50px;">' + (ship ? ship + '円' : '') + '</td>'
                + '<td style="height:50px;">' + (train ? train + '円' : '') + '</td>'
                + '<td style="height:50px;">' + (air ? air + '円' : '') + '</td>'
                + '<td style="height:50px;"><span class="cell-content">' + _esc(hotelDisp) + '</span></td>'
                + '<td style="height:50px;">' + (rowTotal ? rowTotal + '円' : '') + '</td>'
                + '</tr>';
        });

        for (let i = rows.length; i < 6; i++) {
            dataRowsHtml += '<tr>' + '<td style="height:50px;"></td>'.repeat(12) + '</tr>';
        }

        const fmtCell = (v) => v ? v + '円' : '';

        const div = document.createElement('div');
        div.id = 'expPdfContent';
        div.style.cssText = 'position:absolute;left:-9999px;top:0;width:1050px;'
            + 'background:white;padding:20px 25px;'
            + 'font-family:"MS Gothic","ＭＳ ゴシック","Hiragino Kaku Gothic ProN",sans-serif;'
            + 'font-size:11px;color:#000;';

        div.innerHTML = ''
            + '<div style="font-size:13px;margin-bottom:10px;">日本ROメンテナンスサービス株式会社　御中</div>'
            + '<div style="text-align:center;font-size:20px;font-weight:bold;letter-spacing:8px;margin-bottom:12px;">出張費精算請求書</div>'
            + '<table style="width:100%;border-collapse:collapse;border:1px solid black;">'
            + '<tr style="height:20px;">'
            + '<td style="border:1px solid black;padding:3px 5px;text-align:center;">提出日</td>'
            + '<td colspan="6" style="border:1px solid black;text-align:left;padding-left:10px;">' + dateStr + '</td>'
            + '<td style="border:1px solid black;padding:3px 5px;text-align:center;">SS名</td>'
            + '<td colspan="2" style="border:1px solid black;text-align:center;">' + _esc(header.ssName) + '</td>'
            + '<td style="border:1px solid black;height:20px;padding:0;">'
            + '<table style="width:100%;height:100%;border-collapse:collapse;"><tr>'
            + '<td style="border-right:1px solid black;width:50%;"></td>'
            + '<td style="width:50%;text-align:center;font-size:10px;">経理</td></tr></table></td>'
            + '<td style="border:1px solid black;text-align:center;font-size:10px;">本部</td>'
            + '</tr>'
            // 行先の1マスを上下半分ずつ使う。長い場合も両段を同じ高さで拡張する。
            + '<tr>'
            + '<td colspan="2" style="border:1px solid black;padding:3px 5px;text-align:center;height:60px;">行先<br><span style="font-size:8px;">（お客様名）</span></td>'
            + '<td colspan="5" style="border:1px solid black;text-align:left;padding:0;height:60px;vertical-align:middle;">'
            + '<div class="pdf-destination" style="display:grid;grid-template-rows:1fr 1fr;min-height:60px;">'
            + '<div class="pdf-destination-company" style="display:flex;align-items:center;min-height:30px;box-sizing:border-box;padding:4px 6px;font-size:11px;white-space:normal;overflow-wrap:anywhere;">' + _esc(destinationLine(header.destCompany)) + '</div>'
            + '<div class="pdf-destination-address" style="display:flex;align-items:center;min-height:30px;box-sizing:border-box;padding:4px 6px;font-size:9px;color:#444;white-space:normal;overflow-wrap:anywhere;">' + _esc(destinationLine(header.destAddress)) + '</div>'
            + '</div>'
            + '</td>'
            + '<td style="border:1px solid black;padding:3px 5px;text-align:center;">氏名</td>'
            + '<td colspan="2" style="border:1px solid black;text-align:left;padding-left:5px;">' + _esc(header.employeeName) + '　印</td>'
            + '<td style="border:1px solid black;height:60px;padding:0;">'
            + '<table style="width:100%;height:100%;border-collapse:collapse;"><tr>'
            + '<td style="border-right:1px solid black;width:50%;"></td>'
            + '<td style="width:50%;"></td></tr></table></td>'
            + '<td style="border:1px solid black;height:60px;"></td>'
            + '</tr>'
            + '<tr style="height:45px;">'
            + '<td style="border:1px solid black;width:40px;text-align:center;font-size:10px;">月</td>'
            + '<td style="border:1px solid black;width:40px;text-align:center;font-size:10px;">日</td>'
            + '<td style="border:1px solid black;width:90px;text-align:center;font-size:10px;">利用交通機関</td>'
            + '<td style="border:1px solid black;width:70px;text-align:center;font-size:10px;">走行距離</td>'
            + '<td style="border:1px solid black;width:60px;text-align:center;font-size:10px;">高速代<br><span style="font-size:8px;">（枚数）</span></td>'
            + '<td style="border:1px solid black;width:60px;text-align:center;font-size:10px;">駐車場代</td>'
            + '<td style="border:1px solid black;width:70px;text-align:center;font-size:10px;">その他<br><span style="font-size:8px;">（タクシー・<br>バス等）</span></td>'
            + '<td style="border:1px solid black;width:55px;text-align:center;font-size:10px;">船賃</td>'
            + '<td style="border:1px solid black;width:55px;text-align:center;font-size:10px;">電車賃</td>'
            + '<td style="border:1px solid black;width:55px;text-align:center;font-size:10px;">航空賃</td>'
            + '<td style="border:1px solid black;width:70px;text-align:center;font-size:10px;">宿泊料<br><span style="font-size:8px;">（宿泊先）</span></td>'
            + '<td style="border:1px solid black;width:60px;text-align:center;font-size:10px;">合計</td>'
            + '</tr>'
            + dataRowsHtml
            + '<tr style="height:40px;">'
            + '<td colspan="2" style="border:1px solid black;text-align:center;font-weight:bold;">合　　計</td>'
            + '<td style="border:1px solid black;"></td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.gas) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.highway) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.parking) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.other) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.ship) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.train) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.air) + '</td>'
            + '<td style="border:1px solid black;text-align:center;">' + fmtCell(totals.hotel) + '</td>'
            + '<td style="border:1px solid black;text-align:center;font-weight:bold;">' + fmtCell(totals.all) + '</td>'
            + '</tr>'
            + '<tr><td colspan="12" style="border:1px solid black;height:60px;text-align:left;vertical-align:top;padding:6px;">'
            + '<span style="font-weight:bold;">【備考欄】</span></td></tr>'
            + '</table>';

        div.querySelectorAll('td').forEach(td => {
            if (!td.style.border) td.style.border = '1px solid black';
            if (!td.style.textAlign) td.style.textAlign = 'center';
            if (!td.style.fontSize) td.style.fontSize = '10px';
            td.style.verticalAlign = 'middle';
            td.style.whiteSpace = 'pre-wrap';
            td.style.overflowWrap = 'anywhere';
        });

        document.body.appendChild(div);
        return div;
    }

    async function generate() {
        if (busy) return;
        let staleMileageRows = new Map();
        try { if (typeof EtcWorkflow !== 'undefined') staleMileageRows = EtcWorkflow.assertSynced(); }
        catch(error) { alert(error.message); return; }
        const header = ExpenseManager.getHeaderData();
        let claimRows;
        try { claimRows = ExpenseManager.getClaimRows(); }
        catch (error) { alert(error.message); return; }
        if (!header.submitDate) { alert('提出日を入力してください'); return; }
        if (claimRows.some(row => (row.distance || row.highway || row.parking || row.other || row.ship || row.train || row.air || row.hotel) && !row.date)) {
            alert('金額・距離がある明細には利用日を入力してください'); return;
        }
        const reviewOnly = staleMileageRows.size > 0;
        if (reviewOnly && !confirm('訪問順や距離の再確認が必要です：' + [...new Set(staleMileageRows.values())].join('、')
            + '\n該当日の走行距離・距離分の金額を除き、駐車場代などを確認用PDFにしますか？ 提出用PDFは距離を確認し直してから出力してください。')) return;
        const rows = reviewOnly ? claimRows.map((row,index) => staleMileageRows.has(index)
            ? {...row, distance:'', gasCost:''} : row) : claimRows;
        return renderPdf(header,rows,reviewOnly);
    }

    function checkedPacketRows(draft) {
        const data=DailyDraft.compact(draft), rows=data.rows.map(HighwayReview.unpack);
        if(EtcWorkflow.checkDraftRows(rows,data.etcEvidence).size)throw new Error('保存した走行距離を確認してください。');
        for(const row of rows) {
            const date=row.date, day=data.etcEvidence?.days?.[date], records=(data.etcEvidence?.records||[]).filter(r=>r.date===date);
            if(HighwayReview.status(row.highwayReview)==='hold'||day?.planChanged||records.some(r=>!EtcJourney.validDecision(r,day))||
                records.length&&HighwayReview.status(row.highwayReview)==='claim'&&!row.etcPdfFingerprint)
                throw new Error(date+' のETCを確認して精算書へ反映してください。');
        }
        return rows;
    }
    // Keep the evidence check on the original calculated distance; render the chosen distance.
    function savedClaimRow(row) {
        return {...HighwayReview.forClaim(row),distance:row.measuredDistance || row.distance};
    }
    function openSavedPacket(draft) {
        const data=DailyDraft.compact(draft), rows=data.rows.map(HighwayReview.unpack).map(savedClaimRow);
        const dialog=document.createElement('dialog');
        dialog.className='expense-packet-preview';dialog.setAttribute('aria-label','保存済み精算書のプレビュー');
        dialog.addEventListener('close',()=>dialog.remove(),{once:true});
        const heading=document.createElement('h3'), close=document.createElement('button');
        heading.textContent='精算書のプレビュー（未提出）';
        close.type='button';close.className='btn btn-secondary';close.textContent='プレビューを閉じる';close.onclick=()=>dialog.close();
        const page=_buildPdfDom(data,rows);page.removeAttribute('id');page.style.position='relative';page.style.left='0';
        dialog.append(heading,close);
        if(!draft.dailyTrashed&&draft.parkingStatus==='ready'){
            const controls=document.createElement('div'), label=document.createElement('label');
            const date=document.createElement('input'), save=document.createElement('button'), feedback=document.createElement('p');
            date.type='date';date.value=DailyDraft.dateOk(data.submitDate)?data.submitDate:'';
            label.append('提出日 ',date);
            save.type='button';save.textContent='この精算書をPDFに保存';save.className='btn btn-primary';
            feedback.setAttribute('role','status');
            save.onclick=async()=>{
                if(!DailyDraft.dateOk(date.value)){feedback.textContent='提出日を入力してください。提出そのものは行われません。';return;}
                save.disabled=true;
                try{
                    checkedPacketRows(draft);
                    await renderPdf({...data,submitDate:date.value},rows,false,'交通費精算_'+data.workDate+'.pdf');
                }catch(e){feedback.textContent=e.message;}
                finally{save.disabled=false;}
            };
            controls.className='daily-actions';controls.append(label,save,feedback);dialog.append(controls);
        }
        dialog.append(page);document.body.append(dialog);dialog.showModal();
    }

    async function dailyPdf(drafts,month) {
        if (busy) throw new Error('PDFを作成中です。');
        const dates=new Set(), rows=[], labels=new Set(), namePairs=new Set();
        for(const draft of drafts){
            if(draft.dailyTrashed||draft.dailyPurged)throw new Error('ゴミ箱や削除済みの下書きは出力できません。');
            const data=DailyDraft.compact(draft), date=data.workDate, row=HighwayReview.unpack(data.rows[0]);
            if(!date.startsWith(month+'-')||dates.has(date)||data.parkingStatus!=='ready'||HighwayReview.status(row.highwayReview)==='hold')
                throw new Error('確認済みで、保留のない日付だけを選んでください。');
            if(EtcWorkflow.checkDraftRows([row],data.etcEvidence).size)throw new Error(date+' の走行距離を確認してください。');
            const etcDay=data.etcEvidence?.days?.[date], records=data.etcEvidence?.records||[];
            if(etcDay?.planChanged || records.some(r=>!EtcJourney.validDecision(r,etcDay)) ||
                records.length&&HighwayReview.status(row.highwayReview)==='claim'&&!row.etcPdfFingerprint)
                throw new Error(date+' のETCと精算書への反映を確認してください。');
            dates.add(date);namePairs.add(JSON.stringify([data.ssName,data.employeeName]));
            if(data.ssName&&data.employeeName)labels.add(data.ssName+'・'+data.employeeName);
            rows.push({...savedClaimRow(row),date,destCompany:row.destCompany||data.destCompany||'',destAddress:row.destAddress||data.destAddress||''});
        }
        if(!rows.length||namePairs.size!==1||labels.size!==1)throw new Error('同じSS・氏名の確認済み下書きを選んでください。');
        const submitDate=ExpenseManager.getHeaderData().submitDate;
        if(!DailyDraft.dateOk(submitDate))throw new Error('精算書の提出日を入れてください。');
        const [ssName,employeeName]=JSON.parse([...namePairs][0]);
        rows.sort((a,b)=>a.date.localeCompare(b.date));
        return renderPdf({submitDate,ssName,employeeName,destCompany:'',destAddress:''},rows,false,'交通費精算_'+month+'.pdf');
    }

    async function renderPdf(header,rows,reviewOnly,filename) {
        busy = true;
        AppCore.showLoading('精算書PDF生成中...');
        try {
            const pdf = new window.jspdf.jsPDF('landscape', 'mm', 'a4');
            const pages = Math.max(1, Math.ceil(rows.length / 6));
            const allTotal = rows.reduce((sum, row) => sum + ExpenseManager.parseHighway(row.highway)
                + ['gasCost', 'parking', 'other', 'ship', 'train', 'air', 'hotel'].reduce((total, key) => total + (parseInt(row[key]) || 0), 0), 0);
            for (let page = 0; page < pages; page++) {
                if (page) pdf.addPage();
                const pageRows = rows.slice(page * 6, page * 6 + 6);
                // 自動生成した行先はこのページの訪問順で会社名・住所をそれぞれ連結。
                const dom = _buildPdfDom(pageHeader(header, rows, pageRows), pageRows);
                if (reviewOnly) {
                    const warning = document.createElement('p');
                    warning.style.cssText = 'margin:0 0 8px;font-weight:bold;color:#8b2020;';
                    warning.textContent = '確認用・提出不可（未確認の走行距離・金額を除外）';
                    dom.prepend(warning);
                }
                const footer = document.createElement('div');
                footer.style.cssText = 'margin-top:8px;display:flex;justify-content:space-between;font-size:12px;';
                footer.textContent = (pages > 1 ? '表内はこのページの合計 ／ ' : '')
                    + '精算書の総合計: ' + allTotal.toLocaleString() + '円　　' + (page + 1) + ' / ' + pages;
                dom.appendChild(footer);
                await PdfRenderer.addPage(pdf, dom);
                dom.remove();
            }
            pdf.save(filename || (reviewOnly ? '確認用_交通費精算_' : '交通費精算_') + header.submitDate.replace(/-/g, '') + '.pdf');
            return true;
        } catch (error) {
            console.error('[ExpensePdf]', error);
            alert('PDF生成に失敗しました\n' + error.message);
        } finally {
            const dom = document.getElementById('expPdfContent');
            if (dom) dom.remove();
            AppCore.hideLoading(); busy = false;
        }
    }

    function _esc(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // 検証ページから、PDFと同じ行先レイアウトをダウンロードせず確認する。
    function preview() {
        const old = document.getElementById('expensePdfPreview');
        if (old) old.remove();
        const rows = ExpenseManager.getClaimRows();
        const pageRows = rows.slice(0, 6);
        const dom = _buildPdfDom(pageHeader(ExpenseManager.getHeaderData(), rows, pageRows), pageRows);
        dom.style.position = 'relative'; dom.style.left = '0';
        const overlay = document.createElement('div');
        overlay.id = 'expensePdfPreview';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:20000;background:#263442;padding:16px;overflow:auto;';
        const close = document.createElement('button');
        close.textContent = 'レイアウト確認を閉じる';
        close.style.cssText = 'display:block;margin-bottom:12px;padding:10px;';
        close.onclick = () => overlay.remove();
        overlay.appendChild(close); overlay.appendChild(dom); document.body.appendChild(overlay);
    }

    return { generate, dailyPdf, preview, checkedPacketRows, openSavedPacket };
})();


