// COCOMI業務Pro - 起動オープニング（オーバーレイ・進行・スキップ）
// 映像は COCOMITalk-staging 8b69fc9 の opening-scene.js（星空修正済み）。現調図アプリと同じ仕様。
// 起動のたびに自動再生。音は自動再生しない（映像だけで成立）。画面のどこをタップしてもスキップ。
// WebGL は使わない（Canvas 2D）。2D が使えない・描画エラーなら即ホームへ。
'use strict';
/** CocomiOpening.start({onEnd(reason), parent?})  parent: 重ねる先（省略時は body。body が inert のアプリは html を渡す） → コントローラ or null（未対応。呼び出し側はすぐホームへ）
 *  reason: 'ended' / 'skipped' / 'error' */
(function () {
  var HOLD_MS = 1800;
  var HOLD_REDUCED_MS = 1200;
  var FADE_MS = 800;
  var active = null;

  function reducedMotion() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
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

  function start(opts) {
    opts = opts || {};
    if (active) return active;
    if (!isSupported()) return null;

    var reduce = reducedMotion();
    var overlay = el('div', 'opening-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'COCOMI CORE オープニング');
    overlay.setAttribute('aria-describedby', 'op-skip-hint');
    var canvas = el('canvas', 'op-canvas');
    var hint = el('div', 'op-skip-hint', 'op-hint', 'タップでスキップ');
    var scene = null;
    var raf = 0, t0 = 0, running = false, ended = false, fading = false, done = false;
    var timers = [];
    var ctl = null;

    function later(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }

    function destroy() {
      running = false;
      if (raf) { try { cancelAnimationFrame(raf); } catch (e) { /* 無視 */ } raf = 0; }
      timers.forEach(function (id) { clearTimeout(id); });
      timers = [];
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
      later(function () { finish('ended'); }, FADE_MS);
    }

    function skip(ev) {
      if (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) { /* 無視 */ } }
      if (done) return;
      if (ended) { endWithFade(); return; }
      finish('skipped');
    }

    function fail(e) {
      console.warn('[Opening] 描画失敗→ホームへ:', e && e.message);
      finish('error');
    }

    function loop(now) {
      if (done || !running) return;
      try {
        var t = ((typeof now === 'number' ? now : performance.now()) - t0) / 1000;
        if (t >= scene.DUR && !ended) {
          ended = true;
          later(endWithFade, HOLD_MS);
        }
        scene.render(t);
        raf = requestAnimationFrame(loop);
      } catch (e) { fail(e); }
    }

    function play() {
      if (done || running) return;
      running = true;
      t0 = performance.now();
      raf = requestAnimationFrame(loop);
    }

    function onResize() {
      try { scene.resize(); if (!running) scene.render(scene.time()); } catch (e) { fail(e); }
    }
    function onKey(e) { if (e && e.key === 'Escape') skip(e); }

    try {
      overlay.appendChild(canvas);
      overlay.appendChild(hint);
      (opts.parent || document.body).appendChild(overlay);
      scene = window.CocomiOpeningScene.create(canvas);
      if (!scene) throw new Error('canvas 2D 未対応');
      ctl = { skip: skip, destroy: destroy, isActive: function () { return !done; }, seek: seek };
      active = ctl;
      window.__cocomiOpening = ctl;

      overlay.addEventListener('click', skip);
      overlay.addEventListener('pointerup', function (e) {
        if (e && e.pointerType && e.pointerType !== 'mouse') skip(e);
      });
      window.addEventListener('resize', onResize);
      document.addEventListener('keydown', onKey);

      if (reduce) {
        scene.render(scene.DUR);
        ended = true;
        later(endWithFade, HOLD_REDUCED_MS);
      } else {
        scene.render(0);
        play();
      }
    } catch (e) {
      console.warn('[Opening] 初期化失敗→ホームへ:', e && e.message);
      done = true;
      destroy();
      return null;
    }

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

  window.CocomiOpening = { version: 'v1.0-gyomu', isSupported: isSupported, start: start };
})();
