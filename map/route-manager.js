// [CULOchanGyomuPro統合] v2.0 2026-04-02 - 行先住所を町名まで切り出すよう修正
// ============================================
// メンテナンスマップ v2.2.4 - route-manager.js
// v1.5修正 - updateLegendの自動display:block廃止
// v1.6改修 - applyDistanceToExpenseをExpenseManager直接呼び出しに変更
// v1.7改修 - buildDestinationTextを{company,address}の2フィールド対応に変更
// v1.8修正 - AppCore.switchTabとmapSwitchTabの競合を修正
// v1.9修正 - buildDestinationTextで住所の重複排除を廃止→会社名と1対1で並べる
// v2.0修正 - 住所切り出しを町名まで拡張（数字・スペース手前まで）
// ============================================

const RouteManager = (() => {
    let polylines = [];
    // 画面に出す文字列は必ずエスケープする(会社名・ルート名は取込データ由来)
    const esc = value => ExpenseImport.escapeHtml(value);
    const jsArg = value => esc(JSON.stringify(String(value)));

    // ルートの訪問日（各訪問先のアポ日・作業予定日から）。全部同じ日ならその日、違えば最初〜最後、無ければ日付未定
    const WD = ['日', '月', '火', '水', '木', '金', '土'];
    function routeDateInfo(members) {
        const days = [...new Set((members || []).map(c => {
            const m = String((c && c.appoDate) || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
            return m ? m[0] : '';
        }).filter(Boolean))].sort();
        const one = d => {
            const [y, mo, da] = d.split('-').map(Number);
            const w = new Date(Date.UTC(y, mo - 1, da)).getUTCDay();
            return { text: `${mo}/${da}(${WD[w]})`, cls: w === 0 ? 'sun' : w === 6 ? 'sat' : '' };
        };
        const undated = (members || []).filter(c => !/^\d{4}-\d{2}-\d{2}/.test(String((c && c.appoDate) || ''))).length;
        if (!days.length) return { kind: 'none', text: '日付未定', days: [], undated };
        const first = one(days[0]);
        if (days.length === 1) return { kind: 'same', text: first.text, first, days, undated };
        const last = one(days[days.length - 1]);
        // 同じ月なら後ろの月は省く（11/7(土)〜8(日)）。スマホの見出しに収めるため
        if (days[0].slice(0, 7) === days[days.length - 1].slice(0, 7)) last.text = last.text.replace(/^\d+\//, '');
        return { kind: 'mixed', text: `${first.text}〜${last.text}`, first, last, days, undated };
    }
    function routeDateHtml(members) {
        const info = routeDateInfo(members);
        const part = p => `<span class="${p.cls ? 'rd-' + p.cls : ''}">${esc(p.text)}</span>`;
        if (info.kind === 'none') return `<span class="route-date route-date-none">日付未定</span>`;
        const warn = info.kind === 'mixed' ? ' title="訪問先の日付がバラバラです"' : (info.undated ? ' title="日付が無い訪問先があります"' : '');
        let html = `<span class="route-date route-date-${info.kind}"${warn}>📅${part(info.first)}`;
        if (info.kind === 'mixed') html += `〜${part(info.last)}<small class="route-date-warn">⚠️バラバラ</small>`;
        else if (info.undated) html += `<small class="route-date-warn">⚠️未定${info.undated}件</small>`;
        return html + `</span>`;
    }

    function updateRoutePanel() {
        const routeEl = document.getElementById('routeManager');
        if (typeof DataStorage.isUndatedCombinedView === 'function' && DataStorage.isUndatedCombinedView()) {
            updateLegend(DataStorage.getViewCustomers?.() || []);
            routeEl.innerHTML = '<p class="empty-msg">日付が決まっていない訪問を全部の月から見ています。月をまたぐため、ここではルート作成・距離計算はできません。ルートを組むときは、対象月でその月を選んでください。</p>';
            return;
        }
        const routes = DataStorage.getRoutes();
        const customers = DataStorage.getCustomers();
        let html = '', unused = '', unusedCount = 0;

        for (const route of routes) {
            const members = customers.filter(c => c.routeId === route.id);
            if (!members.length) {
                unusedCount++;
                unused += '<li>'+RoutePinStyle.swatch(RoutePinStyle.routeStyle(route,routes))+' '+esc(route.name)+'</li>';
                continue;
            }
            if (route.order && route.order.length > 0) {
                members.sort((a, b) => {
                    const ai = route.order.indexOf(a.id);
                    const bi = route.order.indexOf(b.id);
                    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
                });
            }
            html += `<div class="route-section">`;
            html += `<div class="route-header" onclick="RouteManager.toggleRouteSection(this)">`;
            html += RoutePinStyle.swatch(RoutePinStyle.routeStyle(route,routes));
            html += `<span class="route-name">${esc(route.name)}</span>`;
            html += routeDateHtml(members);
            html += `<span class="route-count">${members.length}件</span>`;
            if (members.length >= 1) {
                html += `<button class="route-dist-btn" onclick="event.stopPropagation();RouteManager.calcDistance(${jsArg(route.id)})">距離計算</button>`;
            }
            html += `</div>`;
            if (members.length > 0) {
                html += `<div class="route-stops">`;
                members.forEach((m, idx) => {
                    html += `<div class="route-stop" data-stop-id="${esc(m.id)}" onclick="MapCore.focusMarker(${jsArg(m.id)})">`;
                    html += `<span class="stop-number">${idx + 1}</span>`;
                    html += `<span>${esc(m.company || '不明')}`;
                    if (m.unitCount > 1) html += ` (${m.unitCount}台)`;
                    html += `</span></div>`;
                });
                html += `</div>`;
            }
            html += `</div>`;
        }

        const unassigned = customers.filter(c => !c.routeId);
        if (unassigned.length > 0) {
            html += `<div class="route-section">`;
            html += `<div class="route-header">`;
            html += `<span class="route-color-dot" style="background:#9e9e9e"></span>`;
            html += `<span>未割当</span>`;
            html += `<span class="route-count">${unassigned.length}件</span>`;
            html += `</div>`;
            html += `<div class="route-stops">`;
            unassigned.forEach((m, idx) => {
                html += `<div class="route-stop" data-stop-id="${esc(m.id)}" onclick="MapCore.focusMarker(${jsArg(m.id)})">`;
                html += `<span class="stop-number">-</span>`;
                html += `<span>${esc(m.company || '不明')}</span>`;
                html += `</div>`;
            });
            html += `</div></div>`;
        }

        if(unusedCount)html+='<details class="unused-routes"><summary>未使用のルート（'+unusedCount+'）</summary><p>訪問先の編集画面で割り当てられます。</p><ul>'+unused+'</ul></details>';
        routeEl.innerHTML = html || '<p class="empty-msg">まだルートが設定されていません</p>';
        updateLegend(customers);
    }

    function toggleRouteSection(header) {
        const stops = header.nextElementSibling;
        if (stops) { stops.style.display = stops.style.display === 'none' ? 'block' : 'none'; }
    }

    function updateLegend(customers) {
        const itemsEl = document.getElementById('legendItems');
        if (!itemsEl) return;
        const item=(style,label)=>`<div class="legend-item">${RoutePinStyle.swatch(style)}<span>${esc(label)}</span></div>`;
        const status = item(RoutePinStyle.statusStyle('pending'),'未アポ（添えた数字はルート番号）')
            + item(RoutePinStyle.statusStyle('appointed'),'アポ済み・日付なし（R付きはルート番号）')
            + item(RoutePinStyle.statusStyle('completed'),'訪問完了（完了表示のみ）');
        const month=DataStorage.getCurrentWorkspaceId?.();
        const dates=new Map();
        for(const c of customers) {
            const date=c.status==='appointed' && RoutePinStyle.visitDay(c);
            if(date)dates.set(date.iso,c);
        }
        const samples=[...dates].sort(([a],[b])=>a.localeCompare(b)).map(([iso,c])=>item(RoutePinStyle.visitStyle(c,[],month),iso.slice(5).replace('-','/')));
        itemsEl.innerHTML=status+'<hr class="legend-divider"><p class="legend-help">数字は訪問開始日。対象月と違う日は「月/日」で表示します。</p>'
            +(samples.length ? '<div class="legend-date-grid">'+samples.join('')+'</div>' : item(RoutePinStyle.dayStyle(3),'例：3日'));
    }

    function drawRouteLines() {
        polylines.forEach(p => p.setMap(null));
        polylines = [];
        const routes = DataStorage.getRoutes();
        const customers = DataStorage.getCustomers();
        const cache = DataStorage.getGeoCache();
        const map = MapCore.getMap();
        if (!map) return;

        for (const route of routes) {
            const members = customers.filter(c => c.routeId === route.id);
            if (members.length < 2) continue;
            const path = [];
            for (const m of members) {
                const cached = cache[m.address];
                if (cached) { path.push(new google.maps.LatLng(cached.lat, cached.lng)); }
                else if (m.lat && m.lng) { path.push(new google.maps.LatLng(m.lat, m.lng)); }
            }
            if (path.length >= 2) {
                const polyline = new google.maps.Polyline({
                    path: path, strokeColor: route.color,
                    strokeOpacity: 0.7, strokeWeight: 3, map: map
                });
                polylines.push(polyline);
            }
        }
    }

    function exportPDF() { return RouteListPdf.generate(); }

    function hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? [parseInt(result[1], 16), parseInt(result[2], 16), parseInt(result[3], 16)] : [66, 133, 244];
    }

    function updateSummary() {
        const combined = typeof DataStorage.isUndatedCombinedView === 'function' && DataStorage.isUndatedCombinedView();
        const customers = combined && DataStorage.getViewCustomers ? DataStorage.getViewCustomers() : DataStorage.getCustomers();
        const routes = DataStorage.getRoutes();
        const summaryEl = document.getElementById('summaryContent');
        if (customers.length === 0) { summaryEl.innerHTML = '<p class="empty-msg">データがありません</p>'; return; }

        let html = '';
        const appointed = customers.filter(c => c.status === 'appointed').length;
        const completed = customers.filter(c => c.status === 'completed').length;
        const pending = customers.filter(c => c.status === 'pending' || !c.status).length;
        html += `<div class="summary-card"><h3>📊 全体集計</h3>`;
        html += `<div class="summary-row"><span>総件数</span><span class="summary-value">${customers.length}件</span></div>`;
        html += `<div class="summary-row"><span>🏴 未アポ</span><span class="summary-value">${pending}件</span></div>`;
        html += `<div class="summary-row"><span>🟢 アポ済み</span><span class="summary-value">${appointed}件</span></div>`;
        html += `<div class="summary-row"><span>⚪ 完了</span><span class="summary-value">${completed}件</span></div></div>`;
        if (combined) {
            html = '<p class="summary-note">日付が決まっていない訪問（全部の月）の件数です。完了済みは含みません。</p>' + html;
            summaryEl.innerHTML = html;
            return;
        }

        for (const route of routes) {
            const members = customers.filter(c => c.routeId === route.id);
            if (members.length === 0) continue;
            const rAppointed = members.filter(c => c.status === 'appointed').length;
            const rCompleted = members.filter(c => c.status === 'completed').length;
            html += `<div class="summary-card"><h3>${RoutePinStyle.swatch(RoutePinStyle.routeStyle(route,routes))} ${esc(route.name)}</h3>`;
            html += `<div class="summary-row"><span>件数</span><span class="summary-value">${members.length}件</span></div>`;
            html += `<div class="summary-row"><span>アポ済み</span><span class="summary-value">${rAppointed}件</span></div>`;
            html += `<div class="summary-row"><span>完了</span><span class="summary-value">${rCompleted}件</span></div></div>`;
        }
        summaryEl.innerHTML = html;
    }

    // v2.0修正 - 住所から番地を除いた町名レベルまで切り出す
    // 例: 「東京都中央区日本橋浜町3-21-1」→「東京都中央区日本橋浜町」
    // 例: 「東京都江東区夢の島3-3」→「東京都江東区夢の島」
    function trimToTownLevel(address) {
        if (!address) return '';
        // 数字・ハイフン・全角スペース・半角スペースが来る手前まで取る
        const match = address.match(/^(.*?)(?=\d|　| )/);
        if (match && match[1]) {
            // 末尾の不要な文字（ハイフン等）をトリム
            return match[1].replace(/[-\s]+$/, '');
        }
        return address;
    }

    function extractArea(address) {
        if (!address) return '';
        // v2.0: 町名レベルまで切り出す
        return trimToTownLevel(address) || address.substring(0, 10);
    }

    // v2.0修正 - 会社名と住所を1対1で並べる、住所は町名レベルまで
    // v79: 精算書へ反映した日の訪問を「完了」にするか聞く（キャンセルなら何も変えない）
    function offerMarkDone(ordered, date) {
        if (typeof VisitPicker === 'undefined') return 0;
        const todo = VisitPicker.notDone(ordered);
        if (!todo.length || !confirm('この日の訪問 ' + todo.length + '件を「完了」にしますか？\n（' + date + '・精算書の行先選びで使います）')) return 0;
        todo.forEach(c => DataStorage.updateCustomer(c.id, { status: 'completed' }));
        try { MapCore.refreshAllMarkers(); MapCore.updateCustomerList(); } catch (e) { /* 地図が無くても保存は済んでいる */ }
        return todo.length;
    }

    function buildDestinationText(orderedCustomers) {
        const companies = [];
        const areas = [];
        for (const c of orderedCustomers) {
            const name = (c.company || '').trim();
            if (name) companies.push(name);
            // 住所は町名レベルに切り詰め（数字の手前まで）
            const area = trimToTownLevel((c.address || '').trim());
            areas.push(area || (c.address || '').substring(0, 10));
        }
        return { company: companies.join(' → '), address: areas.join(' → ') };
    }

    async function calcDistance(routeId, selectedDate, {fromExpense=false} = {}) {
        const routes = DataStorage.getRoutes();
        const route = routes.find(r => r.id === routeId);
        if (!route) { alert('ルートが見つかりません'); return; }
        const customers = DataStorage.getCustomers();
        const allMembers = customers.filter(c => c.routeId === routeId);
        const dates = [...new Set(allMembers.map(c => ExpenseImport.normalizeDate(c.appoDate)).filter(Boolean))];
        const date = ExpenseImport.normalizeDate(selectedDate) || (dates.length === 1 ? dates[0] : '');
        if (!date) {
            mapSwitchTab('expense');
            const select = document.getElementById('mapExpenseRoute');
            if (select) select.value = routeId;
            MapExpenseForm.updateSummary();
            alert('精算する利用日を選び、走行距離を計算してください');
            return;
        }
        const members = allMembers.filter(c => ExpenseImport.normalizeDate(c.appoDate) === date);
        if (!members.length) { alert('この日の訪問先がありません'); return; }
        const ordered = [];
        if (route.order && route.order.length > 0) {
            for (const cid of route.order) {
                const found = members.find(m => m.id === cid);
                if (found) ordered.push(found);
            }
            for (const m of members) { if (!ordered.find(o => o.id === m.id)) ordered.push(m); }
        } else { ordered.push(...members); }

        const settings = DataStorage.getSettings();
        if (!settings.homeAddress) { alert('設定で会社住所（出発・帰着）を登録してください'); return; }

        const home = (DataStorage.getGeoCache && DataStorage.getGeoCache()[settings.homeAddress]) || {};
        const points = [];
        points.push({ id: 'home_start', address: settings.homeAddress, label: '🏢 会社（出発）', lat: home.lat, lng: home.lng });
        ordered.forEach(m => { points.push({ id: m.id, address: m.address, label: (m.company || '不明').substring(0, 15), lat: m.lat, lng: m.lng }); });
        points.push({ id: 'home_end', address: settings.homeAddress, label: '🏢 会社（帰着）', lat: home.lat, lng: home.lng });

        const workspace = DataStorage.getCurrentWorkspaceId();
        const signature = distanceSignature(routeId, date);
        const allSegments = DataStorage.getSegments();
        const savedSegments = allSegments[routeId] || {};
        const segmentChoices = await SegmentDialog.show(points, savedSegments);
        if (!segmentChoices) return;
        if (DataStorage.getCurrentWorkspaceId() !== workspace || distanceSignature(routeId, date) !== signature) {
            alert('月または訪問先が変更されました。計算し直してください'); return;
        }
        allSegments[routeId] = segmentChoices;
        DataStorage.saveSegments(allSegments);

        // 道路設定を選び直した再計算が失敗しても、以前の距離を使わない。
        const recalculatingRoutes = DataStorage.getRoutes();
        const recalculatingRoute = recalculatingRoutes.find(item => item.id === routeId);
        if (!recalculatingRoute) { alert('ルートが変更されました。選び直してください'); return; }
        if (recalculatingRoute.distanceResults) delete recalculatingRoute.distanceResults[date];
        DataStorage.saveRoutes(recalculatingRoutes);
        MapExpenseForm.updateSummary();

        const loading = document.getElementById('mapLoading');
        loading.style.display = 'flex';
        document.getElementById('mapLoadingProgress').textContent = '走行距離計算中...';

        try {
            const result = await DistanceCalc.calcRouteDistance(routeId, segmentChoices, date);
            if (DataStorage.getCurrentWorkspaceId() !== workspace) throw new Error('月が切り替わりました。選択中の月で計算し直してください');
            if (distanceSignature(routeId, date) !== signature) throw new Error('訪問先が変更されました。計算し直してください');
            route.distanceResults = route.distanceResults || {};
            const { mapData, ...stored } = result; // 地図の道筋は保存しない（容量を使わない）
            route.distanceResults[date] = { ...stored, signature };
            // 計算待ちの間に行われた他ルートの編集を上書きしない。
            const currentRoutes = DataStorage.getRoutes();
            const currentRoute = currentRoutes.find(item => item.id === routeId);
            currentRoute.distanceResults = { ...(currentRoute.distanceResults || {}), [date]: route.distanceResults[date] };
            DataStorage.saveRoutes(currentRoutes);
            MapExpenseForm.updateSummary();
            loading.style.display = 'none';
            if (await showDistanceResult(route.name, result)) {
                await ParkingManager.settled?.();
                if (DataStorage.getCurrentWorkspaceId() !== workspace || distanceSignature(routeId, date) !== signature) throw new Error('対象月または訪問先が変わりました。計算し直してください');
                const dest = buildDestinationText(ordered);
                ExpenseManager.applyRoute(date, result.totalKm, dest);
                ExpenseManager.syncParking(date);
                if(!fromExpense)offerMarkDone(ordered, date);
                AppCore.switchTab('expense');
                if(fromExpense)WorkflowUI.jumpExpense('expenseDetailsTitle');
            }
        } catch (err) {
            loading.style.display = 'none';
            alert('❌ 距離計算に失敗しました\n' + err.message);
        }
    }

    // 距離計算の結果（ブラウザの確認ダイアログは長い文で表示が崩れることがあるので、アプリ内で出す）
    function distanceResultHtml(name, result) {
        const HS = window.HighwaySegments;
        const km = value => esc(Number.isFinite(result.totalM) && Number.isFinite(value) ? value.toFixed(1) : String(value));
        let html = `<div class="seg-title">📏 ${esc(name)} の走行距離</div><div class="dist-result">`;
        html += `<div><b>総距離: ${km(result.totalKm)}km</b><br>🚗 下道: ${km(result.generalKm)}km ／ 🛣️ 高速: ${km(result.highwayKm)}km</div>`;
        if (Number.isFinite(result.totalM)) html += '<p class="section-desc">地図の推定距離です。区間や道路別の表示を足すと、丸めにより合計とずれる場合があります。</p>';
        html += '<ol>';
        result.segments.forEach((s, i) => {
            const icon = s.sameAddress ? '📍' : (HS && HS.ICONS[s.type]) || (s.type === 'highway' ? '🛣️' : '🚗');
            html += `<li data-seg="${i + 1}"><b>${i + 1}. ${icon} ${s.sameAddress ? "0" : km(s.km)}km（${esc(String(s.duration))}）</b><span class="dr-addr">${esc(s.from)} → ${esc(s.to)}</span>`;
            if (s.sameAddress) html += `<span class="dr-sub">同じ場所なので0km${s.ignoredChoice ? '（この区間の道路の選択は使っていません）' : ''}</span>`;
            if (s.breakdown) html += `<span class="dr-sub">${esc(s.breakdown)}</span>`;
            if (s.detourWarn) html += `<span class="dr-warn">${esc(s.detourWarn)}</span>`;
            html += '</li>';
        });
        html += '</ol><div class="dr-map-head">🗺️ 確認用ルートマップ <span class="dr-legend"><i class="lg-g"></i>下道 <i class="lg-h"></i>高速 <i class="lg-w"></i>要確認</span></div>'
            + '<div id="distMap" class="dr-map" aria-label="確認用ルートマップ"></div><div id="distMapNote" class="dr-map-note" hidden></div>'
            + '<button type="button" id="distMapAll" class="dr-map-all">🗺️ ルート全体を表示</button>';
        return html + '</div><div class="seg-actions"><button type="button" id="distCancel" class="seg-cancel">キャンセル</button><button type="button" id="distApply" class="seg-calc">精算書に反映</button></div>';
    }
    function showDistanceResult(name, result) {
        return new Promise(resolve => {
            const old = document.getElementById('distResultDialog');
            if (old) old.remove();
            const ov = document.createElement('div');
            ov.id = 'distResultDialog'; ov.className = 'seg-overlay';
            ov.innerHTML = '<div class="seg-dialog" role="dialog" aria-label="走行距離の結果">' + distanceResultHtml(name, result) + '</div>';
            document.body.appendChild(ov);
            const done = v => { ov.remove(); resolve(v); };
            ov.querySelector('#distCancel').onclick = () => done(false);
            ov.querySelector('#distApply').onclick = () => done(true);
            const note = msg => { const n = ov.querySelector('#distMapNote'); n.textContent = msg; n.hidden = false; ov.querySelector('#distMap').hidden = true; ov.querySelector('#distMapAll').hidden = true; };
            let ctl = null;
            try {
                if (typeof google === 'undefined' || !google.maps || !window.ResultMap || !result.mapData) throw new Error('no maps');
                ctl = ResultMap.draw(ov.querySelector('#distMap'), result, google.maps);
            } catch (e) { console.warn('確認用ルートマップを表示できません', e); note('⚠️ 地図を表示できませんでした。上の一覧で確認してください'); }
            if (ctl) {
                ov.querySelector('#distMapAll').onclick = () => { ctl.showAll(); mark(-1); };
                const mark = i => ov.querySelectorAll('.dist-result li').forEach((li, k) => li.classList.toggle('dr-active', k === i));
                ov.querySelectorAll('.dist-result li').forEach((li, i) => li.addEventListener('click', () => {
                    if (ctl.focus(i)) { mark(i); ov.querySelector('#distMap').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
                }));
            }
        });
    }

    function distanceSignature(routeId, date) {
        const route = DataStorage.getRoutes().find(item => item.id === routeId);
        const order = route && route.order || [];
        const members = DataStorage.getCustomers().filter(item => item.routeId === routeId && ExpenseImport.normalizeDate(item.appoDate) === date);
        members.sort((a, b) => {
            const ai = order.indexOf(a.id), bi = order.indexOf(b.id);
            return (ai < 0 ? order.length : ai) - (bi < 0 ? order.length : bi);
        });
        return JSON.stringify([DataStorage.getSettings().homeAddress, members.map(item => [item.id, item.address])]);
    }

    function getDistance(routeId, date) {
        const route = DataStorage.getRoutes().find(item => item.id === routeId);
        const result = route && route.distanceResults && route.distanceResults[date];
        return result && result.signature === distanceSignature(routeId, date) ? result : null;
    }

    return { offerMarkDone,
        updateRoutePanel, toggleRouteSection,
        drawRouteLines, exportPDF, updateSummary,
        calcDistance, getDistance, distanceSignature, buildDestinationText,
        routeDateInfo, routeDateHtml, distanceResultHtml, showDistanceResult
    };
})();


