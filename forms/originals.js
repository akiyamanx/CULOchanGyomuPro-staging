// Blank work-slip originals. No network calls, no access to visit/expense records.
(() => {
    'use strict';
    const slots = { hw: 'HW', acwith: 'アクウィズ', ar: 'AR' };
    const limit = 3 * 1024 * 1024;
    const type = 'gyomupro-blank-work-slips';
    const status = document.getElementById('originalsStatus');
    const panel = document.getElementById('tab-originals');
    const selects = Array.from(panel.querySelectorAll('input[type=file]'));
    const urls = new Map();
    let connection, busy = false;

    function connect() {
        if (!connection) connection = new Promise((resolve, reject) => {
            const request = indexedDB.open(AppProfile.dbName('gyomupro-blank-work-slips'), 1);
            request.onupgradeneeded = () => request.result.createObjectStore('originals', { keyPath: 'id' });
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                request.result.onversionchange = () => { request.result.close(); connection = null; };
                resolve(request.result);
            };
        }).catch(error => { connection = null; throw error; });
        return connection;
    }
    async function transact(mode, run) {
        const db = await connect();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('originals', mode);
            let value;
            tx.oncomplete = () => resolve(value);
            tx.onabort = () => reject(tx.error || new Error('保存を中止しました。'));
            run(tx.objectStore('originals'), result => { value = result; });
        });
    }
    function makeRecord(id, name, bytes) {
        if (!Object.hasOwn(slots, id) || typeof name !== 'string' || !/^[^/\\\u0000-\u001f]{1,150}\.pdf$/i.test(name) ||
            bytes.length < 8 || bytes.length > limit ||
            String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') {
            throw new Error('白紙のPDF（1枚3MBまで）を選んでください。');
        }
        return { id, name, pdf: new Blob([bytes], { type: 'application/pdf' }) };
    }
    async function readPack(file) {
        if (file.size > limit * 4 + 10_000) throw new Error('原本セットの容量が大きすぎます。');
        let value;
        try { value = JSON.parse(await file.text()); }
        catch { throw new Error('「伝票原本セット」のJSONファイルを選んでください。'); }
        if (value?.type !== type || value.version !== 1 || !Array.isArray(value.forms) || value.forms.length !== 3 ||
            new Set(value.forms.map(item => item?.id)).size !== 3) {
            throw new Error('これはHW・アクウィズ・ARの原本セットではありません。');
        }
        return value.forms.map(item => {
            if (typeof item?.pdf !== 'string' || item.pdf.length > Math.ceil(limit / 3) * 4) {
                throw new Error('原本セット内のPDFを読み込めません。');
            }
            let bytes;
            try { bytes = Uint8Array.from(atob(item.pdf), c => c.charCodeAt(0)); }
            catch { throw new Error('原本セット内のPDFを読み込めません。'); }
            return makeRecord(item.id, item.name, bytes);
        });
    }
    async function show() {
        const records = await transact('readonly', (store, result) => {
            const request = store.getAll();
            request.onsuccess = () => result(request.result);
        });
        for (const [id, name] of Object.entries(slots)) {
            const row = panel.querySelector('[data-form="' + id + '"]');
            const found = records.find(item => item.id === id);
            const previous = urls.get(id);
            if (previous) { URL.revokeObjectURL(previous); urls.delete(id); }
            row.querySelector('.original-state').textContent = found ? found.name : '未登録';
            row.querySelector('label span').textContent = found ? '原本を差し替え' : 'PDFを登録';
            const actions = row.querySelector('.original-actions');
            actions.hidden = !found;
            if (!found) {
                actions.querySelectorAll('a').forEach(a => a.removeAttribute('href'));
                continue;
            }
            const url = URL.createObjectURL(found.pdf);
            urls.set(id, url);
            for (const a of actions.querySelectorAll('a')) a.href = url;
            actions.querySelector('[download]').download = found.name;
            row.querySelector('.original-open').setAttribute('aria-label', name + 'のPDFを開く（印刷用）');
        }
        return records;
    }
    function announce(message, error = false) {
        status.textContent = message;
        status.classList.toggle('original-error', error);
    }
    async function register(event) {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = '';
        if (!file || busy) return;
        busy = true;
        selects.forEach(el => { el.disabled = true; });
        try {
            const id = input.dataset.originalId;
            if (id && file.size > limit) throw new Error('PDFは1枚3MBまでです。');
            const records = id ? [makeRecord(id, file.name, new Uint8Array(await file.arrayBuffer()))] : await readPack(file);
            const existing = await show();
            if (records.some(r => existing.some(old => old.id === r.id)) &&
                !window.confirm(id ? slots[id] + 'の原本を差し替えますか？' : '登録済みの原本を含め、3枚まとめて差し替えますか？')) {
                announce('差し替えを取り消しました。'); return;
            }
            await transact('readwrite', store => records.forEach(record => store.put(record)));
            await show();
            announce(id ? slots[id] + 'の原本をこの端末に保存しました。' : 'HW・アクウィズ・ARの原本3枚をこの端末に保存しました。');
        } catch (error) {
            announce(error?.name === 'Error' ? error.message : '原本を登録できませんでした。PDFと端末の空き容量を確認してください。', true);
        } finally {
            busy = false;
            selects.forEach(el => { el.disabled = false; });
        }
    }
    selects.forEach(input => input.addEventListener('change', register));
    document.addEventListener('app:tabchange', event => {
        if (event.detail === 'originals' && !busy) show().catch(() => announce('保存した原本を読み込めません。このブラウザの保存設定を確認してください。', true));
    });
})();
