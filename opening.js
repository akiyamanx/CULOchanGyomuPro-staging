// COCOMI WORKS 共通 - 起動オープニング（はじめの画面・音・進行・スキップ・せっていの切替）v1.2
// 映像は COCOMITalk-staging 8b69fc9 の opening-scene.js（星空修正済み・見た目は変えていない）。
// v0.4.1: 音つきにした。ブラウザは「タップの前に音を鳴らす」ことを止めるので、
//   1) まず暗い「はじめの画面」（COCOMI のマーク＋「タップしてはじめる 🔊」、すみに「🔇 音なしではじめる」）
//   2) タップ → その処理の中で AudioContext を作って鳴らし始め、映像と同時にスタート
//   3) 再生中は「スキップ」ボタン、または画面をもう一度タップでスキップ（最後の画面ではタップで進む）
//   音あり/なしは localStorage（お試し版は別の名前）に覚える。覚えていても、はじめの画面は毎回出す（自動再生はできないため）
//   音が出せない・失敗しても、映像は音なしで最後まで流れる。WebGL は使わない（Canvas 2D）。
'use strict';
/** CocomiOpening.start({onEnd(reason), soundKey?, parent?}) → コントローラ or null（未対応。呼び出し側はすぐアプリを出す）
 *  reason: 'ended' / 'skipped' / 'error'
 *  CocomiOpening.getSound(key) / setSound(key, on): 音あり/なしの記憶（既定は「あり」）
 *  CocomiOpening.keyFor(app): 記憶のキー名 '<app>.opening.sound'（お試し版 *-staging のパスでは '_stg' を付けて本番と分ける）
 *  CocomiOpening.mountSettings(host, {app, parent?}): せっていに「🔊 音あり/なし」と「もう一度見る」を出す。
 *   HTML に <div data-opening-settings="アプリ名"></div> を置くと、自動で入る */
(function () {
  var HOLD_MS = 1800;
  var HOLD_REDUCED_MS = 2600;
  var FADE_MS = 800;
  var DEFAULT_KEY = 'cocomi.opening.sound';
  var active = null;

  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function getSound(key) {
    try { return localStorage.getItem(key || DEFAULT_KEY) !== 'off'; } catch (e) { return true; }
  }
  function setSound(key, on) {
    try { localStorage.setItem(key || DEFAULT_KEY, on ? 'on' : 'off'); } catch (e) { /* 保存できない端末でも動く */ }
  }

  function isSupported() {
    if (!(window.CocomiOpeningScene && document && document.createElement && document.body && window.requestAnimationFrame)) return false;
    try {
      var c = document.createElement('canvas');
      if (!(c.getContext && c.getContext('2d'))) return false;
    } catch (e) { return false; }
    return true;
  }

  function el(tag, id, cls, text) {
    var n = document.createElement(tag);
    if (id) n.id = id;
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  // COCOMI のマーク: 正20面体の線画（SVG を DOM で組み立てる。innerHTML は使わない）
  function mark() {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-60 -60 120 120'); svg.setAttribute('class', 'op-mark'); svg.setAttribute('aria-hidden', 'true');
    var p = (1 + Math.sqrt(5)) / 2;
    var V = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]];
    var ay = 0.55, ax = 0.35, P = V.map(function (v) {
      var x = v[0] * Math.cos(ay) + v[2] * Math.sin(ay), z = -v[0] * Math.sin(ay) + v[2] * Math.cos(ay);
      var y = v[1] * Math.cos(ax) - z * Math.sin(ax); z = v[1] * Math.sin(ax) + z * Math.cos(ax);
      return [x * 27, -y * 27, z];
    });
    for (var i = 0; i < 12; i++) for (var j = i + 1; j < 12; j++) {
      var dx=V[i][0]-V[j][0],dy=V[i][1]-V[j][1],dz=V[i][2]-V[j][2]; var d=Math.sqrt(dx*dx+dy*dy+dz*dz);
      if (Math.abs(d - 2) > 0.01) continue;
      var ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', P[i][0].toFixed(2)); ln.setAttribute('y1', P[i][1].toFixed(2)); ln.setAttribute('x2', P[j][0].toFixed(2)); ln.setAttribute('y2', P[j][1].toFixed(2));
      ln.setAttribute('class', (P[i][2] + P[j][2]) / 2 < -0.3 ? 'back' : 'front');
      svg.appendChild(ln);
    }
    var c = document.createElementNS(NS, 'circle'); c.setAttribute('r', '6'); c.setAttribute('class', 'core'); svg.appendChild(c);
    return svg;
  }

  function start(opts) {
    opts = opts || {};
    if (active) return active;
    if (!isSupported()) return null;
    var key = opts.soundKey || DEFAULT_KEY;
    var reduce = reducedMotion();
    var soundPref = getSound(key);

    var overlay = el('div', 'opening-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'COCOMI CORE オープニング');
    var canvas = el('canvas', 'op-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    // はじめの画面
    var startEl = el('button', 'op-start');
    startEl.type = 'button';
    try { startEl.appendChild(mark()); } catch (e) { /* マークが描けなくても続ける */ }
    startEl.appendChild(el('span', null, 'op-brand', 'COCOMI CORE'));
    var startLbl = el('span', 'op-start-label', 'op-lbl');
    startEl.appendChild(startLbl);
    startEl.appendChild(el('span', null, 'op-sub', '画面のどこをタップしても はじまります'));
    var altEl = el('button', 'op-alt', 'op-ui op-corner');
    altEl.type = 'button';
    function drawStart() {
      startLbl.textContent = soundPref ? 'タップしてはじめる 🔊' : 'タップしてはじめる（音なし）';
      startEl.setAttribute('aria-label', soundPref ? 'タップしてはじめる（音あり）' : 'タップしてはじめる（音なし）');
      altEl.textContent = soundPref ? '🔇 音なしではじめる' : '🔊 音ありではじめる';
    }
    drawStart();
    // 再生中のボタン
    var skipEl = el('button', 'op-skip', 'op-ui', 'スキップ');
    skipEl.type = 'button';
    skipEl.setAttribute('aria-label', 'オープニングをとばしてアプリを開く');
    var muteEl = el('button', 'op-mute', 'op-ui');
    muteEl.type = 'button';
    var hint = el('div', 'op-skip-hint', 'op-hint', 'もう一度タップでスキップ');

    var scene = null, audio = null, playing = false, withSound = false;
    var raf = 0, t0 = 0, running = false, ended = false, fading = false, done = false;
    var timers = [];
    var ctl = null;

    function later(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }
    function drawMute() {
      muteEl.textContent = withSound ? '🔊 音あり' : '🔇 音なし';
      muteEl.setAttribute('aria-label', withSound ? '音を消す' : '音を出す');
      muteEl.setAttribute('aria-pressed', String(!withSound));
    }

    function destroy() {
      running = false;
      if (raf) { try { cancelAnimationFrame(raf); } catch (e) { /* 無視 */ } raf = 0; }
      timers.forEach(function (id) { clearTimeout(id); });
      timers = [];
      if (audio) { try { audio.close(fading ? 0 : 250); } catch (e) { /* 無視 */ } audio = null; }
      try { window.removeEventListener('resize', onResize); } catch (e) { /* 無視 */ }
      try { document.removeEventListener('keydown', onKey); } catch (e) { /* 無視 */ }
      try { canvas.width = 0; canvas.height = 0; } catch (e) { /* 無視 */ }
      try { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); } catch (e) { /* 無視 */ }
      if (active === ctl) active = null;
      if (window.__cocomiOpening === ctl) window.__cocomiOpening = null;
    }

    function finish(reason) {
      if (done) return;
      done = true;
      destroy();
      try { window.dispatchEvent(new CustomEvent('cocomi:opening-done', { detail: { reason: reason } })); } catch (e) { /* 無視 */ }
      try { if (typeof opts.onEnd === 'function') opts.onEnd(reason); } catch (e) { console.warn('[Opening] onEnd例外:', e); }
    }

    function endWithFade() {
      if (done || fading) return;
      fading = true;
      overlay.classList.add('op-out');
      if (audio) { try { audio.fadeOut(FADE_MS); } catch (e) { /* 無視 */ } }
      later(function () { finish('ended'); }, FADE_MS);
    }

    function skip(ev) {
      if (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* 無視 */ } }
      if (done) return;
      if (ended) { endWithFade(); return; }
      if (audio) { try { audio.close(200); } catch (e) { /* 無視 */ } audio = null; }
      finish('skipped');
    }

    function fail(e) {
      console.warn('[Opening] 描画失敗→アプリへ:', e && e.message);
      finish('error');
    }

    function loop(now) {
      if (done || !running) return;
      try {
        var t = ((typeof now === 'number' ? now : performance.now()) - t0) / 1000;
        if (t >= scene.DUR && !ended) {
          ended = true;
          hint.textContent = 'タップで進む';
          later(endWithFade, HOLD_MS);
        }
        scene.render(t);
        raf = requestAnimationFrame(loop);
      } catch (e) { fail(e); }
    }

    // タップの処理の中で呼ぶ（ここで AudioContext を作る）
    function play(sound, ev) {
      if (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* 無視 */ } }
      if (done || playing) return;
      playing = true;
      withSound = !!sound;
      audio = null;
      if (withSound && window.CocomiOpeningAudio) {
        // 動きを抑える設定のときは、光るところ（12秒あたり）からの音だけを短く
        try { audio = window.CocomiOpeningAudio.create(false, { from: reduce ? 12.0 : 0 }); } catch (e) { audio = null; }
        if (!audio) console.info('[Opening] 音は出せませんでした（映像だけで続けます）');
      }
      drawMute();
      startEl.classList.add('op-hide'); altEl.classList.add('op-hide');
      overlay.classList.add('op-playing');
      if (!audio) muteEl.hidden = true;
      if (reduce) { // 動きを抑える: 完成した画面を静止で見せて、少ししたら進む（タップで進める）
        ended = true;
        hint.textContent = 'タップで進む';
        scene.render(scene.DUR);
        later(endWithFade, HOLD_REDUCED_MS);
        return;
      }
      running = true;
      t0 = performance.now();
      raf = requestAnimationFrame(loop);
    }

    function onResize() {
      try { scene.resize(); if (!running) scene.render(playing && ended ? scene.DUR : (scene.time ? scene.time() : 0)); } catch (e) { fail(e); }
    }
    function onKey(e) {
      if (!e) return;
      if (e.key === 'Escape') { skip(e); return; }
      if (!playing && (e.key === 'Enter' || e.key === ' ')) return; // ボタンの click に任せる
    }

    try {
      overlay.appendChild(canvas);
      overlay.appendChild(startEl);
      overlay.appendChild(altEl);
      overlay.appendChild(skipEl);
      overlay.appendChild(muteEl);
      overlay.appendChild(hint);
      if (reduce) overlay.classList.add('op-reduce');
      (opts.parent || document.body).appendChild(overlay);
      scene = window.CocomiOpeningScene.create(canvas);
      if (!scene) throw new Error('canvas 2D 未対応');
      ctl = { skip: skip, destroy: destroy, isActive: function () { return !done; }, seek: seek, play: play, audio: function () { return audio; }, isPlaying: function () { return playing; } };
      active = ctl;
      window.__cocomiOpening = ctl;

      startEl.addEventListener('click', function (e) { setSound(key, soundPref); play(soundPref, e); });
      altEl.addEventListener('click', function (e) { soundPref = !soundPref; setSound(key, soundPref); play(soundPref, e); });
      skipEl.addEventListener('click', function (e) { skip(e); });
      muteEl.addEventListener('click', function (e) {
        try { e.preventDefault(); e.stopPropagation(); } catch (x) { /* 無視 */ }
        withSound = !withSound; setSound(key, withSound); drawMute();
        if (audio) audio.setMuted(!withSound);
      });
      // 再生中に画面（ボタン以外）をタップ → スキップ。最後の画面なら進む
      overlay.addEventListener('click', function (e) {
        if (!playing || done) return;
        if (e && e.target && e.target.closest && e.target.closest('button')) return;
        skip(e);
      });
      window.addEventListener('resize', onResize);
      document.addEventListener('keydown', onKey);

      // はじめの画面の後ろに、映像の最初の1枚（暗い星空）を出しておく
      scene.render(0);
    } catch (e) {
      console.warn('[Opening] 初期化失敗→アプリへ:', e && e.message);
      done = true;
      destroy();
      return null;
    }

    /** 検証用: 指定秒の1フレームを静止表示（再生ループは止める。音はそのまま） */
    function seek(t) {
      running = false;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      timers.forEach(function (id) { clearTimeout(id); });
      timers = [];
      ended = false;
      fading = false;
      overlay.classList.remove('op-out');
      scene.render(t);
    }

    return ctl;
  }

  function keyFor(app) {
    var staging = false;
    try { staging = /^\/[^/]+-staging(\/|$)/.test(location.pathname || ''); } catch (e) { staging = false; }
    return String(app || 'cocomi') + '.opening.sound' + (staging ? '_stg' : '');
  }

  // せっていの1枚（DOM で組み立てる。文字は textContent だけ）
  function mountSettings(host, o) {
    o = o || {};
    if (!host || host.getAttribute('data-op-mounted')) return null;
    host.setAttribute('data-op-mounted', '1');
    var key = o.soundKey || keyFor(o.app);
    var box = el('div', null, 'op-setcard');
    box.appendChild(el('h3', null, 'op-sethead', '🔊 はじめの音（オープニング）'));
    box.appendChild(el('p', null, 'op-sethint', 'アプリを開くと、COCOMI のオープニングが出ます。音はタップしてから鳴ります（スマホのきまりで、勝手には鳴らせません）。iPhone はマナーモード（消音スイッチ）だと音が出ないことがあります。'));
    var row = el('div', null, 'op-setrow');
    var tg = el('button', 'opSoundToggle', 'op-setbtn'); tg.type = 'button';
    var rp = el('button', 'opSoundReplay', 'op-setbtn', '▶ オープニングをもう一度見る'); rp.type = 'button';
    row.appendChild(tg); row.appendChild(rp); box.appendChild(row);
    var note = el('p', 'opSoundNote', 'op-sethint');
    box.appendChild(note);
    function draw() {
      var on = getSound(key);
      tg.textContent = on ? '🔊 音あり' : '🔇 音なし';
      tg.setAttribute('aria-pressed', String(on));
      tg.setAttribute('aria-label', on ? '音あり（押すと音なしにします）' : '音なし（押すと音ありにします）');
      note.textContent = on ? '次に開いたときは、はじめの画面で「タップしてはじめる 🔊」が出ます（タップするまで音は出ません）。' : '次に開いたときは、はじめの画面で音なしではじまります。「🔊 音ありではじめる」を押すと、その回だけ音が出ます。';
    }
    tg.addEventListener('click', function () { setSound(key, !getSound(key)); draw(); });
    rp.addEventListener('click', function () {
      if (active) return;
      try { start({ soundKey: key, parent: o.parent || document.documentElement, onEnd: o.onReplayEnd }); } catch (e) { console.warn('[Opening] もう一度見る失敗:', e && e.message); }
    });
    draw();
    host.appendChild(box);
    return box;
  }
  function autoMount() {
    try {
      var hosts = document.querySelectorAll('[data-opening-settings]');
      for (var i = 0; i < hosts.length; i++) mountSettings(hosts[i], { app: hosts[i].getAttribute('data-opening-settings') });
    } catch (e) { /* せっていが無いアプリでも壊さない */ }
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount); else autoMount();
  }

  window.CocomiOpening = { version: 'v1.2', isSupported: isSupported, start: start, getSound: getSound, setSound: setSound, keyFor: keyFor, mountSettings: mountSettings, isActive: function () { return !!active; } };
})();
