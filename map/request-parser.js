// Pure parsers. Source documents stay on the device; nothing here writes storage.
const RequestParser = (() => {
    const text = value => String(value ?? '').trim();
    const norm = value => text(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    const clean = value => text(value).replace(/[ \u3000]+/g, ' ');
    const unique = values => [...new Set(values.filter(Boolean))];
    const fieldNames = {
        company: ['会社名','顧客名','設置先会社名','設置先名','客先名(工事先)','客先名','設置先','company','名称'],
        address: ['住所','設置先住所','所在地','address'],
        prefecture: ['都道府県','prefecture'],
        phone: ['固定電話','携帯電話','設置先tel','電話番号','電話','tel','phone'],
        contact: ['設置先担当者','担当者','ご担当者','受付担当者','contact'],
        managementNo: ['管理番号','管理no.','管理no','u管理no','シリアル№','シリアルno.'],
        branch: ['営業所','支店','依頼ss名','担当部署名','branch'],
        equipType: ['機種','型式','機種(型式)','浄水器名','本体種類'],
        filter: ['交換フィルター','フィルター','交換フィルタ','filter'],
        purpose: ['目的','作業内容','依頼業務内容','依頼内容','purpose'],
        appointment: ['工事予定日時','アポ日時','作業希望日','工事日','訪問日'],
        note: ['備考','備考(設置先情報)','特記事項','履歴','設置先情報','note','memo']
    };
    function field(label) {
        const key = norm(label).replace(/[.:：]+$/g, '');
        return Object.keys(fieldNames).find(name => fieldNames[name].some(value => norm(value).replace(/[.:：]+$/g, '') === key));
    }
    function purpose(value, fallback = '') {
        const n = norm(value);
        if (/修理/.test(n)) return '修理';
        if (/設置/.test(n)) return '本体設置';
        if (/メンテ|フィルタ|点検|定期/.test(n)) return 'メンテナンス';
        return n ? 'その他' : fallback;
    }
    function appointment(value, time = '') {
        const s = text(value).normalize('NFKC');
        const d = s.match(/(20\d{2}|\d{2})[年\/-](\d{1,2})[月\/-](\d{1,2})/);
        const t = (time || s).normalize('NFKC').match(/(?:^|\s|[)）日T])([01]?\d|2[0-3])[:：]([0-5]\d)/);
        if (!d || !t) return ''; // 時刻のない日付や複数日は備考で保持し、時刻を推測しない。
        const year = d[1].length === 2 ? 2000 + Number(d[1]) : Number(d[1]);
        const month = Number(d[2]), day = Number(d[3]);
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return '';
        return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}T${t[1].padStart(2,'0')}:${t[2]}`;
    }
    function scheduleKind(value, label = '') {
        const v = text(value).normalize('NFKC');
        if (!/\d/.test(v) || /^(?:日程)?未定$/.test(v)) return 'undated';
        if (/希望/.test(label) || /希望|仮(?:予定|予約)/.test(v)) return 'preferred';
        if (!/(?:未|不|仮|要)確定/.test(v) && /(?:確定(?:済み?|です|しました)?|アポ済み?)[\s)】。！!]*$/.test(v)) return 'confirmed';
        return 'unknown';
    }
    function weekdayWarning(value) {
        const v = text(value).normalize('NFKC');
        const days = '日月火水木金土';
        const dates = v.matchAll(/(?:^|[^\d])(20\d{2}|\d{2})[年/.\-](\d{1,2})[月/.\-](\d{1,2})日?\s*(?:\(\s*([日月火水木金土])(?:曜日|曜)?\s*\)|([日月火水木金土])曜日)/g);
        for (const d of dates) {
            const year = Number(d[1]) + (d[1].length === 2 ? 2000 : 0), month = Number(d[2]), day = Number(d[3]);
            const date = new Date(Date.UTC(year, month-1, day));
            if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month-1 || date.getUTCDate() !== day) continue;
            const actual = days[date.getUTCDay()], stated = d[4] || d[5];
            if (stated !== actual) return `日付と曜日が一致しません（原文: ${stated}曜、${year}/${month}/${day}は${actual}曜）。原本を確認して日時を入力してください。`;
        }
        return '';
    }
    function setSchedule(item, value, label, time = '', useDate = true) {
        item.scheduleKind = scheduleKind(value, label);
        const warning = weekdayWarning(value);
        if (warning) { item.dateNeedsReview = true; item.warnings.push(warning); }
        else if (useDate) item.appoDate = appointment(value, time);
        // 日付だけの「確定」は原文に保持。時刻のない予定を確定日時として扱わない。
        if (!item.appoDate && item.scheduleKind === 'confirmed') item.scheduleKind = 'unknown';
    }
    const scheduleLabels = Object.freeze({ preferred:'希望', confirmed:'確定', unknown:'日程区分未確認', undated:'日程未定' });
    function scheduleLabel(item) {
        if (item.dateNeedsReview === true) return '日付・曜日を要確認';
        if (item.scheduleKind === 'preferred') return '希望';
        if (item.scheduleKind === 'confirmed') return '確定';
        if (item.scheduleKind === 'unknown' || item.appoDate) return '日程区分未確認';
        return '日程未定';
    }
    function base(source, kind) {
        return {company:'',address:'',phone:'',contact:'',managementNo:'',branch:'',equipType:'',filter:'',purpose:'',note:'',appoDate:'',workDateText:'',titleText:'',unitCount:1,source,kind,warnings:[]};
    }
    function parseTable(rows, source) {
        let headerIndex = -1, columns;
        for (let i = 0; i < Math.min(rows.length, 30); i++) {
            const c = {};
            (rows[i] || []).forEach((value, col) => { const f = field(value); if (f && c[f] === undefined) c[f] = col; });
            if (c.company !== undefined && c.address !== undefined) { headerIndex = i; columns = c; break; }
        }
        if (headerIndex < 0) return [];
        // 作成日・発行日だけのセルは表題に含めない(その月を、一覧の対象月と取り違えないため)。
        const title = rows.slice(0, headerIndex).flat().filter(value => !/^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(\s+\d{1,2}:\d{2})?\s*$/.test(String(value ?? ''))).join(' ');
        const fallback = /メンテ|フィルター交換/.test(title) ? 'メンテナンス' : '';
        const result = [];
        rows.slice(headerIndex + 1).forEach((row, offset) => {
            const address = clean(row[columns.address]);
            const company = clean(row[columns.company]);
            // フッターの挨拶・注記は住所を持たないため候補にしない。
            if (!address || (!company && !/[都道府県市区町村]/.test(address))) return;
            if (field(company) === 'company' && field(address) === 'address') return;
            const item = base(`${source} · ${headerIndex + offset + 2}行`, '一覧表');
            item.titleText = clean(title);
            // 登録月の判定用: 日付の列が「工事予定日」等の別名でも原文だけは残す(表示・appoDateの扱いは変えない)。
            const dateCol = (rows[headerIndex] || []).findIndex(label => /^(作業予定日|工事予定日(時)?|訪問予定日|作業希望日|アポ日時|工事日|訪問日)$/.test(norm(label).replace(/[.:：]+$/g,'')));
            if (dateCol >= 0) item.workDateText = clean(row[dateCol]);
            Object.entries(columns).forEach(([key, col]) => { if (!['appointment','prefecture'].includes(key)) item[key] = clean(row[col]); });
            const pref = columns.prefecture !== undefined ? clean(row[columns.prefecture]) : '';
            item.address = pref && !address.startsWith(pref) ? pref + address : address;
            item.purpose = purpose(item.purpose, fallback);
            const details = [];
            (rows[headerIndex] || []).forEach((label, col) => {
                if (!Object.values(columns).includes(col) && text(label) && text(row[col])) details.push(`${clean(label)}: ${clean(row[col])}`);
            });
            const hasAppointment = columns.appointment !== undefined && Boolean(text(row[columns.appointment]));
            if (hasAppointment) details.push(`工事・訪問日（原文）: ${text(row[columns.appointment])}`);
            setSchedule(item, hasAppointment ? text(row[columns.appointment]) : item.workDateText,
                hasAppointment ? text(rows[headerIndex][columns.appointment]) : text(rows[headerIndex][dateCol]), '', hasAppointment);
            item.note = unique([item.note, ...details]).join('\n');
            result.push(item);
        });
        return result;
    }
    // 依頼書の見出しの右側の値。結合セルや空白のマスを挟んで右に書かれた値も読む。
    // 次の見出し(「台数」「到着日」など)に当たったら、その行の値は空欄とみなす。
    const FORM_LABELS = new Set(Object.values(fieldNames).flat().concat([
        '台数','数量','出荷日','到着日','初回設置日','最終訪問日','販社名','住居形態','現地集金','時間指定',
        '受付年月日','受付者名','送信日時','備考欄','受領年月日','受領者名','客先連絡日時','工事完了日時','返信日時',
        '注文日','発注日','商品コード','品番','品名','本部','ss'
    ]).map(label => norm(label).replace(/[.:：]+$/g, '')));
    const isFormLabel = value => FORM_LABELS.has(norm(value).replace(/[.:：]+$/g, ''));
    function valueRight(row, col) {
        for (let c = col + 1; c < row.length; c++) {
            const value = clean(row[c]);
            if (!value) continue;
            return isFormLabel(value) ? '' : value;
        }
        return '';
    }
    function parseForm(rows, source) {
        const get = labels => {
            for (const row of rows) for (let c = 0; c < row.length; c++) {
                if (labels.some(label => norm(row[c]) === norm(label))) return {row, col:c, value:valueRight(row, c)};
            }
            return {row:[],col:-1,value:''};
        };
        const company = get(fieldNames.company), addr = get(fieldNames.address);
        // Monthly visit books may also contain a parts order. Its supplier is not a visit.
        if (get(['注文日','発注日']).col >= 0 && get(['商品コード','品番','品名']).col >= 0) return [];
        if (!company.value || field(company.value) || addr.col < 0 || company.row === addr.row) return [];
        const item = base(source, '業務依頼書');
        item.company = company.value;
        const addressParts = [];
        for (let c = addr.col+1; c < addr.row.length; c++) {
            const value = clean(addr.row[c]);
            if (/^(搬入|担当|受付|TEL|電話)/i.test(value)) break;
            if (value) addressParts.push(value);
        }
        item.address = addressParts.join('');
        item.equipType = get(fieldNames.equipType).value;
        item.branch = get(['依頼SS名']).value || get(['担当部署名','営業所']).value;
        item.contact = get(['設置先担当者','ご担当者']).value || get(['受付担当者']).value;
        item.unitCount = Number((get(['台数','数量']).value.match(/\d+/) || [1])[0]) || 1;
        const phones = [];
        rows.forEach(row => row.forEach((value,col) => {
            const v = text(value).normalize('NFKC');
            if (/^(TEL|携帯|電話)/i.test(v)) {
                const combined = v + ' ' + text(row[col+1]);
                const phone = combined.match(/0[\d() -]{8,18}\d/);
                if (phone) phones.push(phone[0].trim());
            }
        }));
        item.phone = unique(phones).join(' / ');
        const work = get(['依頼業務内容','依頼内容']);
        const workIndex = rows.indexOf(work.row);
        const workText = rows.slice(workIndex, workIndex+2).flat().map(text).join(' ');
        const checked = [...workText.matchAll(/[■☑✓]([^□■☑✓]+)/g)].map(m => m[1].trim());
        item.purpose = purpose(checked.length ? checked.join(' ') : work.value);
        const workDate = get(['工事予定日時']);
        const preferred = get(['作業希望日']);
        const usePlannedDate = /\d/.test(workDate.value);
        const dateText = usePlannedDate ? workDate.value : preferred.value;
        setSchedule(item, dateText, usePlannedDate ? '工事予定日時' : '作業希望日', get(['時間指定']).value);
        item.workDateText = /\d/.test(dateText) ? clean(dateText) : '';
        const notes = [];
        rows.forEach(row => row.forEach((value, col) => {
            if (/^(特記事項|備考)/.test(norm(value)) && text(row[col+1])) notes.push(clean(row[col+1]));
        }));
        if (dateText && /\d/.test(dateText)) notes.push(`工事予定・希望日（原文）: ${dateText} ${get(['時間指定']).value}`.trim());
        if (work.col >= 0) {
            const reference = work.row.map(text).find(value => /^MF\d+$/i.test(value));
            if (reference) item.managementNo = reference;
        }
        item.note = unique(notes).join('\n');
        return [item];
    }
    function parseRows(rows, source = '') {
        const table = parseTable(rows, source);
        return table.length ? table : parseForm(rows, source);
    }
    // 作業内容として扱う■の語彙。ここに無い■(ポンプ有無・住居形態・代金回収など)は読まない。
    const WORK_ITEM = /設置工事|取外し?工事|クレーム|フィルター交換|移設|取付|修理|現地(?:調査|確認)|点検|メンテ|入替|交換/;
    // 所在地の値は見出しの近くの郵便番号行(「〒」が落ちたOCRでも可)か、都道府県から始まる行。
    // 電話番号の 0xx-xxxx を郵便番号と取り違えない。
    function formAddress(joined) {
        const lines = joined.split('\n');
        const pref = /東京都|北海道|(?:京都|大阪)府|[^\s]{2,3}県/;
        const zipRe = /(?:〒\s*)?\d{3}[-ー]\d{4}/;
        const withoutPhone = line => line.replace(/(?:TEL|電話|携帯)[:：]?\s*0[\d() \-]{8,18}\d/gi, '').replace(/0\d[\d() \-]{8,18}\d/g, '');
        const hasZip = line => zipRe.test(withoutPhone(line)) || (zipRe.test(line) && pref.test(line));
        const anchorOf = re => lines.findIndex(line => re.test(line));
        let anchor = anchorOf(/所\s*在\s*地/);
        if (anchor < 0) anchor = anchorOf(/顧\s*客\s*名/);
        let best = -1, prefBest = -1;
        lines.forEach((line, index) => {
            const near = anchor < 0 || Math.abs(index - anchor) <= 3;
            if (!near) return;
            if (hasZip(line) && (best < 0 || Math.abs(index - anchor) < Math.abs(best - anchor))) best = index;
            if (pref.test(line) && (prefBest < 0 || Math.abs(index - anchor) < Math.abs(prefBest - anchor))) prefBest = index;
        });
        const idx = best >= 0 ? best : prefBest;
        if (idx < 0) return '';
        const line = lines[idx];
        const afterZip = line.replace(/^.*?(?:〒\s*)?\d{3}[-ー]\d{4}\s*/, '');
        const fromPref = (line.match(/((?:東京都|北海道|(?:京都|大阪)府|[^\s]{2,3}県)\s*\S*)/) || ['', afterZip])[1];
        return clean((zipRe.test(withoutPhone(line)) ? afterZip : fromPref).split(/TEL|電話|携帯/i)[0]);
    }
    // 特記事項。見出しが「過去の履歴/特記事項」だったり、OCRで見出しが欠けて電話の次に本文が来る場合もある。
    function formNotes(joined) {
        const stop = '(?:\\(?\\s*JRO|受付年月日|受付者名|依頼SS名|備\\s*考|$)';
        const tagged = joined.match(new RegExp('(?:特\\s*記\\s*事\\s*項|過\\s*去\\s*の\\s*履\\s*歴)[\\s※＊*/／・詳細記入]*' + '([\\s\\S]*?)(?=' + stop + ')', 'i'));
        if (tagged && tagged[1].trim()) return tagged[1].replace(/\n?（[^）\n]*）\s*$/, '').trim();
        const afterPhone = joined.match(new RegExp('(?:電話|TEL)[^\\n]*\\n([\\s\\S]*?)(?=' + stop + ')', 'i'));
        const body = afterPhone ? afterPhone[1].trim() : '';
        return body.length >= 8 ? body.replace(/\n?（[^）\n]*）\s*$/, '').trim() : '';
    }
    // PDFのページが「業務依頼書」かを判定する。精算書・納品書・調査票・コスト試算などの参考資料は取り込まない。
    // 通す条件(上から順に判定):
    //   1. 先頭付近の見出しに「業務依頼書」がある。
    //   2. 先頭付近の見出しが参考資料(精算書・納品書・請求書・見積書・調査票・コスト試算・報告書・領収書)なら通さない。
    //   3. 本文に「業務依頼書」がある。
    //   4. 「顧客名」と「所在地」、または「設置先名」と「設置先住所」の組がある(見出しが崩れた画像PDF向け)。
    //   5. ファイル名に「業務依頼」があり、1ページ目(OCRで文字が崩れた依頼書を、空欄のまま手入力できるよう残す)。
    const REFERENCE_DOCUMENT = /精算書|納品書|請求書|見積書|コスト試算|調査票|報告書|領収書/;
    function requestDocumentCheck(raw, source = '') {
        const compact = text(raw).normalize('NFKC').split(/\r?\n/).map(line => line.replace(/\s+/g,'')).filter(Boolean);
        const head = compact.slice(0,6).join('\n');
        const body = compact.join('\n');
        const [fileName, page] = String(source).normalize('NFKC').split(' · ');
        const firstPage = !page || /^1ページ/.test(page);
        if (/業務依頼書/.test(head)) return {ok:true, reason:'見出しに業務依頼書があります。'};
        if (REFERENCE_DOCUMENT.test(head) || REFERENCE_DOCUMENT.test(fileName)) return {ok:false, reason:'精算書・納品書・調査票などの参考資料のため、依頼書として取り込みません。'};
        if (/業務依頼書/.test(body)) return {ok:true, reason:'本文に業務依頼書があります。'};
        if ((/顧客名/.test(body) && /所在地/.test(body)) || (/設置先名/.test(body) && /設置先住所/.test(body))) return {ok:true, reason:'顧客名と所在地の項目があります。'};
        if (/業務依頼/.test(fileName) && firstPage) return {ok:true, reason:'ファイル名が業務依頼書で、文字が読み取れなかった1ページ目です。'};
        return {ok:false, reason:'業務依頼書の見出しも、顧客名と所在地の項目もないため、依頼書として取り込みません。'};
    }
    const PREFECTURE = /^(?:東京都|北海道|京都府|大阪府|[一-龯]{2,3}県)/u;
    const siteAddressText = value => text(value).normalize('NFKC').replace(/\s+/g,'').replace(/[‐‑‒–—−－]/g,'-').replace(/(?<=\d)ー(?=\d)/g,'-');
    const siteAddress = value => siteAddressText(value).toLowerCase();
    function listedLocations(lines, source) {
        const anchor = lines.findIndex(line => /所在地|設置先住所/.test(line));
        if (anchor < 0) return null;
        const start = lines.findLastIndex((line, i) => i < anchor && /顧客名|設置先名/.test(line));
        const region = lines.slice(Math.max(start + 1, anchor - 5), anchor + 9);
        const hint = lines.join('\n').match(/(?:^|[^\d])(\d{1,2})\s*(?:か|ヶ|箇)?店舗(?:分)?の(?:現地調査|現調)/m)
            || String(source).normalize('NFKC').match(/(?:現調|現地調査)\s*(\d{1,2})\s*店舗/);
        const expected = hint && Number(hint[1]) >= 2 && Number(hint[1]) <= 20 ? Number(hint[1]) : 0;
        const sites = [];
        for (const line of region) {
            if (/特記事項|過去の履歴|受付年月日|候補日/.test(line)) break;
            const match = line.replace(/^.*?(?:所在地|設置先住所)[\s:：]*/, '')
                .match(/^[\s・･●•*\-]*([^/／:：\n]{1,45}(?:店|支店|営業所|事業所|センター))[\s]*[/／:：]\s*(?:〒?\s*\d{3}-\d{4}\s*)?(.+)$/u);
            if (!match) continue;
            const address = siteAddressText(match[2]);
            if (!PREFECTURE.test(address) || !/\d+(?:-\d+|番地)/.test(address)) continue;
            if (!sites.some(site => siteAddress(site.address) === siteAddress(address))) sites.push({name:clean(match[1]), address});
        }
        return sites.length >= 2 || expected ? {sites, expected:Math.max(sites.length,expected)} : null;
    }
    // PDFから再追加する場合、先に旧版で登録された同じ店舗は日時や登録先の月が変わっていても残す。
    function sameListedSite(item, other) {
        if (!item?.listedSite || !item.address || !other?.address || !item.company || !other.company) return false;
        const lhs = siteAddress(item.address);
        // 旧版が「店舗名/住所」を住所欄に残した場合も照合する。
        const rhs = siteAddress(other.address).split('/').at(-1).replace(/^〒?\d{3}-\d{4}/,'');
        const a = lhs.match(PREFECTURE)?.[0], b = rhs.match(PREFECTURE)?.[0];
        if (a && b && a !== b) return false;
        const company = norm(other.company);
        return lhs.replace(PREFECTURE,'') === rhs.replace(PREFECTURE,'')
            && (company === norm(item.company) || company === norm(item.listedSite));
    }
    function parsePdfText(raw, source = '') {
        if (!requestDocumentCheck(raw, source).ok) return [];
        const lines = text(raw).normalize('NFKC').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        // OCRが日本語の間へ入れた空白だけ除去し、英語名の単語区切りは残す。
        const joined = lines.map(line => line.replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー])/gu,'')).join('\n');
        const value = (labels, stop = '') => {
            for (const label of labels) {
                const flexible = [...label].join('\\s*');
                // 「初回設置日」「最終訪問日」などの過去の日付を、予定日の見出しと取り違えない。
                const match = joined.match(new RegExp('(?<!(?:初回|前回|最終)\\s*)' + flexible + '[ :：.]*([^\\n]+)'));
                if (match) return clean(stop ? match[1].split(new RegExp(stop,'i'))[0] : match[1]);
            }
            return '';
        };
        const item = base(source, 'PDF依頼書');
        // 「顧客名」「所在地」「■チェック欄」の業務依頼書(特定顧客の書式)。設置先名などの別書式とは別に扱う。
        const customerForm = /顧\s*客\s*名/.test(joined);
        item.company = value(['設置先名','客先名','会社名'], '設置先担当者|担当者') || value(['顧客名'], '\\s*様(?:\\s.*)?$');
        item.address = value(['設置先住所','所在地','住所'], 'TEL|電話|携帯').replace(/^〒?\s*\d{3}[- ]?\d{4}\s*/, '');
        if (!item.address && customerForm) item.address = formAddress(joined);
        item.contact = value(['設置先担当者','ご担当者']);
        item.phone = (value(['TEL','電話']).match(/0[\d() -]{8,18}\d/) || [''])[0];
        item.equipType = value(['本体種類','機種','浄水器名','型式'], '数量|台数');
        if (customerForm) {
            item.branch = value(['依頼SS名'], '\\s{2,}|受付');
            item.unitCount = Number((value(['台数','数量']).match(/\d+/) || [1])[0]) || 1;
        }
        item.managementNo = value(['管理No','管理NO','管理番号']).replace(/^[. :]+/,'');
        if (item.managementNo && !/^[A-Z0-9][A-Z0-9-]{0,30}$/i.test(item.managementNo)) {
            item.managementNo = '';
            item.warnings.push('管理番号を正しく読み取れませんでした。必要に応じて原本から入力してください。');
        }
        item.purpose = customerForm ? '' : purpose(value(['依頼内容','依頼業務内容']));
        if (customerForm) {
            // ■の付いた作業だけを読む。ポンプ有無・住居形態・代金回収など、同じ用紙の別の■は作業内容ではない。
            const checkedWork = [...joined.matchAll(/■\s*([^□■\n]+)/g)].map(m => m[1].trim()).filter(v => WORK_ITEM.test(v));
            if (checkedWork.length) item.purpose = purpose(checkedWork.join(' '));
            else {
                const hint = String(source).match(/[（(]([^）)]*(?:修理|設置|メンテ|フィルタ|点検|定期)[^）)]*)[）)]/);
                if (hint) {
                    item.purpose = purpose(hint[1]);
                    item.warnings.push(`作業内容のチェック欄を読み取れなかったため、ファイル名の「${hint[1]}」から推定しました。原本で確認してください。`);
                } else item.warnings.push('作業内容のチェック欄を読み取れませんでした。原本を見て作業内容を選んでください。');
            }
        }
        if (!item.purpose && /設置業務依頼書/.test(norm(joined))) item.purpose = '本体設置';
        const dateLabels = ['設置日','工事予定日時','作業予定日','工事予定日','訪問予定日','作業希望日'];
        const dateLabel = dateLabels.find(label => /\d/.test(value([label]))) || dateLabels.find(label => value([label]));
        const dateText = dateLabel ? value([dateLabel]) : '';
        setSchedule(item, dateText, dateLabel);
        item.workDateText = dateText;
        const noteIndex = joined.search(/備\s*考|【\s*(?:物置|本体|電気)/);
        const special = customerForm ? formNotes(joined) : '';
        item.note = unique([dateText && `設置・予定日（原文）: ${dateText}`, special, noteIndex >= 0 ? joined.slice(noteIndex).trim() : '']).join('\n');
        item.warnings.push('PDFの読取結果です。会社名・住所・電話・日程を原本と照合してください。');
        const listed = listedLocations(joined.split('\n'), source);
        if (listed && item.company) {
            const request = joined.match(/[^\n]*(?:現地調査|現調)を(?:お願い|依頼)[^\n]*/);
            if (request && !item.purpose) {
                item.purpose = 'その他';
                item.warnings = item.warnings.filter(w => !w.includes('作業内容'));
            }
            const siteNote = unique([request?.[0]?.trim(), item.note]).join('\n');
            const result = listed.sites.map(site => ({...item, company:`${item.company} ${site.name}`, address:site.address,
                listedSite:item.company, note:siteNote, warnings:[...item.warnings]}));
            const missing = listed.expected - result.length;
            for (let i=0; i<missing; i++) {
                result.push({...item, address:'', listedSite:item.company, note:siteNote,
                    warnings:[...item.warnings,`原本は${listed.expected}店舗ですが、住所を読めたのは${listed.sites.length}店舗です。原本で店舗名と住所を確認してください。`]});
            }
            return result;
        }
        return [item]; // 読めない項目も空欄で表示し、確認画面で補える。
    }
    function duplicate(candidate, existing) {
        if (candidate.sourceKey && existing.sourceKey === candidate.sourceKey) return true;
        if (candidate.managementNo && existing.managementNo && norm(candidate.managementNo) !== norm(existing.managementNo)) return false;
        if (candidate.equipType && existing.equipType && norm(candidate.equipType) !== norm(existing.equipType)) return false;
        return Boolean(norm(candidate.company) && norm(candidate.address)
            && norm(candidate.company) === norm(existing.company)
            && norm(candidate.address) === norm(existing.address)
            && norm(candidate.purpose) === norm(existing.purpose)
            && (candidate.appoDate || '') === (existing.appoDate || ''));
    }
    return {parseRows, parsePdfText, requestDocumentCheck, appointment, duplicate, sameListedSite, norm, scheduleLabel, scheduleLabels};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RequestParser;
