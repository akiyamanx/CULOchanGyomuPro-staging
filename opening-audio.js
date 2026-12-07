// COCOMI WORKS 共通 - オープニングの音（Web Audio で合成。音声ファイル・外部通信なし）v1.2
// 音の中身は COCOMITalk-staging 8b69fc9 の opening-audio.js（cocomi_opening_v3.html 由来・葵の合成）を元に、
// v0.4.1: 映像の場面に合わせて少し足した（集まるキラキラ／中心へ吸いこまれる風の音／光るときのチャイム）。
//   - 音量はやさしめ（全体 0.5）＋最後にリミッター（コンプレッサー）で割れないようにする
//   - 同じ組み立て関数 schedule() を、本番の再生と OfflineAudioContext（試聴用WAV）の両方で使う
//   - AudioContext は「タップした処理の中」で作って resume する（iPhone Safari の決まり）。作れなければ null → 映像だけで続ける
// 場面（opening-scene.js の時間・秒）: 0〜4.6 光の粒が待つ／4.6〜10.6 辺をたどって正20面体が編み上がる／
//   10.6〜12.0 中心へ吸いこまれてかたまる／12.05 光る（フラッシュ）／13.4〜 タイトル／18.5 終わり → 1.8秒見せて0.8秒で消える
'use strict';
(function () {
  var MASTER = 0.5;     // 全体の音量（やさしめ）
  var TOTAL = 21.2;     // 映像の長さ 18.5 + 見せる 1.8 + 消える 0.8 くらい

  function ACClass() { return (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext); }
  function isSupported() { return !!ACClass(); }

  /** AC（AudioContext か OfflineAudioContext）に音を全部予約して、出口の Gain を返す。now = 開始時刻（秒） */
  function schedule(AC, dest, now, from) {
    from = from || 0; now -= from; // from 秒より前の音は鳴らさない（動きを抑える設定のとき、光るところからだけ鳴らす）
    var out = AC.createGain(); out.gain.value = 1;
    // 割れ防止のリミッター（強めのコンプレッサー）
    var lim = AC.createDynamicsCompressor();
    lim.threshold.value = -12; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
    out.connect(lim); lim.connect(dest);
    // ちょっとした響き（ディレイ2本＋フィードバック。強すぎない）
    var dl = AC.createDelay(1.0); dl.delayTime.value = 0.33;
    var fb = AC.createGain(); fb.gain.value = 0.34;
    var dlf = AC.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 3200;
    var wet = AC.createGain(); wet.gain.value = 0.3;
    dl.connect(dlf); dlf.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(out);
    var dl2 = AC.createDelay(1.0); dl2.delayTime.value = 0.19; var wet2 = AC.createGain(); wet2.gain.value = 0.16;
    dl2.connect(wet2); wet2.connect(out);

    function tone(f, t0, dur, type, vol) {
      if (t0 < from) return;
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, now + t0);
      g.gain.linearRampToValueAtTime(vol, now + t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
      o.connect(g); g.connect(out); g.connect(dl); g.connect(dl2);
      o.start(now + t0); o.stop(now + t0 + dur + 0.1);
    }
    // 白いノイズ（風の音・きらめき用）
    var nlen = Math.floor(AC.sampleRate * 2.5), nbuf = AC.createBuffer(1, nlen, AC.sampleRate), nd = nbuf.getChannelData(0);
    var seed = 12345; for (var i = 0; i < nlen; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; nd[i] = seed / 0x3fffffff - 1; } // 毎回同じ音（試聴WAVと同じ）
    function noise(t0, dur, f0, f1, q, vol, peakAt) {
      if (t0 < from) return;
      var s = AC.createBufferSource(), bp = AC.createBiquadFilter(), g = AC.createGain();
      s.buffer = nbuf; s.loop = true; bp.type = 'bandpass'; bp.Q.value = q;
      bp.frequency.setValueAtTime(f0, now + t0); bp.frequency.exponentialRampToValueAtTime(f1, now + t0 + dur * peakAt);
      g.gain.setValueAtTime(0.0001, now + t0);
      g.gain.exponentialRampToValueAtTime(vol, now + t0 + dur * peakAt);
      g.gain.exponentialRampToValueAtTime(0.0001, now + t0 + dur);
      s.connect(bp); bp.connect(g); g.connect(out); g.connect(dl);
      s.start(now + t0); s.stop(now + t0 + dur + 0.05);
    }

    // 1) 下で鳴り続ける和音（ゆっくり明るくなって、光ったあとに消える）
    if (!from) [110, 164.8, 220, 277.2].forEach(function (f, k) {
      var o = AC.createOscillator(), g = AC.createGain(), lp = AC.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (k - 1.5) * 6;
      lp.type = 'lowpass'; lp.frequency.setValueAtTime(200, now); lp.frequency.linearRampToValueAtTime(1800, now + 12); lp.frequency.linearRampToValueAtTime(700, now + 18);
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.03, now + 11.8); g.gain.linearRampToValueAtTime(0.042, now + 14); g.gain.linearRampToValueAtTime(0, now + 20.2);
      o.connect(lp); lp.connect(g); g.connect(out); g.connect(dl);
      o.start(now); o.stop(now + 20.5);
    });
    // 2) 光の粒がまたたく・はねる（0〜4.6秒）
    tone(1318, 1.0, 0.6, 'sine', 0.07); tone(1760, 2.3, 0.25, 'sine', 0.045); tone(1568, 3.35, 0.25, 'sine', 0.045);
    tone(988, 3.65, 0.3, 'triangle', 0.05); tone(1480, 4.5, 0.35, 'triangle', 0.05);
    // 3) 集まるキラキラ: 辺をたどって編み上がる間（4.6〜10.6秒）、上がっていく音階＋細かいきらめき
    var scale = [659, 784, 880, 988, 1175, 1318, 1568, 1760, 1975, 2349, 2637, 3136];
    for (var s2 = 0; s2 < 12; s2++) tone(scale[s2], 4.6 + (s2 + 0.9) * (5.8 / 12), 0.9, 'sine', 0.042);
    var sp = [2637, 3136, 3520, 2349, 3951, 2960, 3322, 4186];
    for (var j = 0; j < 22; j++) { var tt = 4.9 + j * 0.25 + ((j * 7) % 5) * 0.03; tone(sp[j % sp.length], tt, 0.18, 'sine', 0.012 + 0.0008 * j); }
    noise(4.6, 6.0, 5000, 9000, 6, 0.006, 0.85); // シャラシャラ（とても小さく）
    // 4) 中心へ吸いこまれる風の音（10.2〜12.3秒、上がっていく）
    noise(10.2, 2.1, 300, 4000, 1.2, 0.09, 0.81);
    if (!from) { var up = AC.createOscillator(), ug = AC.createGain(); up.type = 'sine';
    up.frequency.setValueAtTime(180, now + 10.4); up.frequency.exponentialRampToValueAtTime(880, now + 12.0);
    ug.gain.setValueAtTime(0, now + 10.4); ug.gain.linearRampToValueAtTime(0.035, now + 11.9); ug.gain.exponentialRampToValueAtTime(0.0001, now + 12.15);
    up.connect(ug); ug.connect(out); up.start(now + 10.4); up.stop(now + 12.3); }
    // 5) 光る: やわらかい低音＋チャイム（12.05秒）。低音は元より小さめ
    tone(55, 12.05, 2.8, 'sine', 0.32); tone(110, 12.05, 1.2, 'triangle', 0.1);
    [1046, 1318, 1568, 2093].forEach(function (f, k) { tone(f, 12.05 + k * 0.03, 3.5, 'sine', 0.05); });
    noise(12.0, 1.6, 6000, 2500, 0.8, 0.02, 0.06); // ふわっと広がる
    // 6) タイトルが出るとき（13.4秒）
    tone(41.2, 13.4, 3.5, 'sine', 0.26);
    [523, 784, 1046].forEach(function (f, k) { tone(f, 13.45 + k * 0.12, 4, 'sine', 0.038); });
    // 7) 最後の画面で小さく1回（18.6秒）→ だんだん消える
    tone(1568, 18.6, 2.2, 'sine', 0.022); tone(2093, 18.66, 2.0, 'sine', 0.016);
    return out;
  }

  /** iPhone 対策: タップの中で無音を1つ鳴らしておく（鍵を開ける） */
  function unlock(AC) {
    try { var b = AC.createBuffer(1, 1, AC.sampleRate || 22050), s = AC.createBufferSource(); s.buffer = b; s.connect(AC.destination); s.start(0); } catch (e) { /* 無視 */ }
  }

  /** タップの処理の中で呼ぶ。{ context, setMuted, fadeOut(ms), close, state() } か null（音が出せない端末） */
  function create(muted, opts) {
    opts = opts || {};
    var C = ACClass(); if (!C) return null;
    var AC = null, master = null, closed = false;
    try { AC = new C(); } catch (e) { return null; }
    try {
      unlock(AC);
      if (AC.state === 'suspended' && AC.resume) { var pr = AC.resume(); if (pr && pr.catch) pr.catch(function () { /* 鍵が開かなくても映像は続ける */ }); }
      master = AC.createGain(); master.gain.value = muted ? 0 : MASTER; master.connect(AC.destination);
      schedule(AC, master, AC.currentTime + 0.05, opts.from || 0);
    } catch (e) {
      try { AC.close(); } catch (e2) { /* 無視 */ }
      return null;
    }
    var api = {
      context: AC,
      state: function () { return AC ? AC.state : 'closed'; },
      setMuted: function (m) { try { master.gain.setTargetAtTime(m ? 0 : MASTER, AC.currentTime, 0.05); } catch (e) { /* 無視 */ } },
      fadeOut: function (ms) { try { master.gain.cancelScheduledValues(AC.currentTime); master.gain.setTargetAtTime(0, AC.currentTime, Math.max(0.02, (ms || 300) / 3000)); } catch (e) { /* 無視 */ } },
      close: function (afterMs) {
        if (closed) return; closed = true;
        var c = AC;
        function shut() { AC = null; try { if (c && c.close && c.state !== 'closed') { var p = c.close(); if (p && p.catch) p.catch(function () {}); } } catch (e) { /* 無視 */ } }
        if (afterMs) { api.fadeOut(afterMs); setTimeout(shut, afterMs + 60); } else shut();
      }
    };
    if (typeof window !== 'undefined') window.__cocomiOpeningAudio = api; // 検証用（状態を見るだけ）
    return api;
  }

  /** 試聴用: OfflineAudioContext で同じ音を作る → Promise<AudioBuffer>（画面には鳴らさない） */
  function renderOffline(seconds, sampleRate) {
    var OC = (typeof window !== 'undefined') && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
    if (!OC) return Promise.reject(new Error('OfflineAudioContext なし'));
    var sr = sampleRate || 44100, len = Math.ceil((seconds || TOTAL) * sr);
    var oc = new OC(2, len, sr);
    var m = oc.createGain(); m.gain.value = MASTER; m.connect(oc.destination);
    // 最後の0.8秒は映像と同じように消える
    var endT = (seconds || TOTAL);
    m.gain.setValueAtTime(MASTER, Math.max(0, endT - 0.9)); m.gain.linearRampToValueAtTime(0, endT - 0.05);
    schedule(oc, m, 0.05);
    return oc.startRendering();
  }

  window.CocomiOpeningAudio = { version: 'v1.2', TOTAL: TOTAL, isSupported: isSupported, create: create, renderOffline: renderOffline, schedule: schedule };
})();
