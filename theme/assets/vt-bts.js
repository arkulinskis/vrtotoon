/* vt-bts.js: behind the scenes: you beside your toon.

   Off until you say yes. While it is on, every pass also records the webcam picture (no sound: the take has the voice) and keeps it
   in this browser only (IndexedDB, 30 days), under the take's id. Nothing here talks to a server.
   var b = new VT.Bts({onState(s)});  b.turnOn() -> Promise<bool>;  b.turnOff();   perform.bts = b  (vt-xr.js calls ready, begin, end, forget)
   VT.bts.has(uid) -> Promise<{uid, zero, from, secs, mime, at} | null>;  VT.bts.list();  VT.bts.remove(uid);  VT.bts.clear()
   VT.btsExport(stage, takeUid, {w, h, nudge, credit, max}) -> {done: Promise<{blob, ext}>, cancel()}  side by side (or one above the other) */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var DAYS = 30;
  function Bts(o) { this.o = o || {}; this.state = 'off'; this.stream = null; this.rec = null; }
  VT.Bts = Bts;
  Bts.prototype._say = function (s, msg) { this.state = s; if (this.o.onState) this.o.onState({ state: s, msg: msg || '' }); };
  Bts.prototype.turnOn = function () {
    var self = this;
    if (!window.MediaRecorder || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this._say('off', 'This browser can\'t film you.'); return Promise.resolve(false); }
    return navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user', frameRate: { ideal: 30 } }, audio: false })
      .then(function (s) { self.stream = s; self._say('on'); return true; }).catch(function (e) { console.warn('behind the scenes', e); self._say('off', 'The camera said no. Allow it next to the address, then try again.'); return false; });
  };
  Bts.prototype.turnOff = function () { this._drop(); if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); }); this.stream = null; this._say('off'); };
  Bts.prototype._drop = function () { var r = this.rec; this.rec = null; if (r && r.r.state !== 'inactive') { r.r.onstop = null; try { r.r.stop(); } catch (e) {} } };
  Bts.prototype.begin = function (tau) {
    this._drop(); if (!this.stream) return;
    var mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0], x = { chunks: [], zero: 0, t0: performance.now(), mime: mime };
    try { x.r = new MediaRecorder(new MediaStream(this.stream.getVideoTracks()), { mimeType: mime, videoBitsPerSecond: 2.5e6 }); } catch (e) { console.warn('behind the scenes', e); return; }
    x.r.ondataavailable = function (e) { if (e.data && e.data.size) x.chunks.push(e.data); };
    x.r.start(1000); x.zero = (performance.now() - x.t0) / 1000;  // the film begins with this call (measured with a flash and a beep); the browser's own "started" comes up to half a second later
    this.rec = x;
  };
  Bts.prototype.end = function (uid, info) {
    var x = this.rec; this.rec = null; if (!x) return;
    if (!uid) { x.r.onstop = null; try { x.r.stop(); } catch (e) {} return; }
    var secs = (performance.now() - x.t0) / 1000, self = this;
    this.last = new Promise(function (res) {
      x.r.onstop = function () {
        var blob = new Blob(x.chunks, { type: (x.mime || 'video/webm').split(';')[0] });
        VT.keep('bts:' + uid, { uid: uid, blob: blob, zero: x.zero, from: (info && info.from) || 0, secs: secs, at: Date.now() }).then(function () { return index(function (ix) { ix[uid] = Date.now(); }); }).then(function () { res(true); })
          .catch(function (e) { console.warn('behind the scenes', e); self._say(self.state, 'This browser has no room for the film of you. The take itself is fine.'); res(false); });
      };
      x.r.stop();
    });
  };
  Bts.prototype.forget = function (uid) { var p = this.last || Promise.resolve(); p.then(function () { return VT.bts.remove(uid); }).catch(function () {}); };
  Bts.prototype.close = function () { this.turnOff(); };

  function index(change) { return VT.kept('bts-index').then(function (ix) { ix = ix || {}; if (!change) return ix; change(ix); return VT.keep('bts-index', ix).then(function () { return ix; }); }); }
  VT.bts = {
    days: DAYS,
    has: function (uid) { return VT.kept('bts:' + uid).then(function (x) { return x || null; }).catch(function () { return null; }); },
    list: function () { return index().then(function (ix) { return Object.keys(ix); }).catch(function () { return []; }); },
    remove: function (uid) { return VT.unkeep('bts:' + uid).then(function () { return index(function (ix) { delete ix[uid]; }); }).then(function () { return true; }).catch(function () { return false; }); },
    clear: function () { return VT.bts.list().then(function (l) { return l.reduce(function (p, u) { return p.then(function () { return VT.bts.remove(u); }); }, Promise.resolve()).then(function () { return l.length; }); }); },
    tidy: function () { return index().then(function (ix) { var old = Object.keys(ix).filter(function (u) { return Date.now() - ix[u] > DAYS * 864e5; }); return old.reduce(function (p, u) { return p.then(function () { return VT.bts.remove(u); }); }, Promise.resolve()).then(function () { return old.length; }); }).catch(function () { return 0; }); }
  };
  if (VT.keep) VT.bts.tidy();

  // the stretch of film this take plays in (from its first used beat to the end of its last)
  VT.btsSpan = function (stage, uid) {
    var L = stage.film.L, t = stage.takes.map[uid], hit = L.beats.filter(function (b) { return t && stage.doc.d.sel[b.id + '|' + t.actor] === uid; });
    if (!hit.length) return null;
    var z = hit[hit.length - 1];
    return { from: Math.max(0, hit[0].start - 0.1), to: Math.min(L.total, z.end + 0.3), beats: hit };
  };
  // where in the film of the performer the film second t is
  function videoTime(stage, uid, x, t) {
    var L = stage.film.L, tk = stage.takes.map[uid], b = L.beatAt(t), best = null;
    if (b && stage.doc.d.sel[b.id + '|' + tk.actor] === uid) best = b;
    else VT.btsSpan(stage, uid).beats.forEach(function (z) { if (!best || Math.abs(z.start - t) < Math.abs(best.start - t)) best = z; });
    return VT.clipOf(tk, best.id).off + (t - best.start) + (x.from || 0) - x.zero;
  }
  VT.btsTime = videoTime;
  VT.btsExport = function (stage, uid, o) {
    o = o || {}; var job = null, dead = false, video = null, url = null;
    var done = VT.bts.has(uid).then(function (x) {
      if (!x) throw new Error('The film of you is not in this browser (it is only kept where you acted, for 30 days).');
      var sp = VT.btsSpan(stage, uid); if (!sp) throw new Error('This take is not in the cut right now. Press "Use it" first.');
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.src = url = URL.createObjectURL(x.blob);
      return new Promise(function (res, rej) {  // a recorded film doesn't know its own length until it has been to its end once
        video.onerror = function () { rej(new Error('The film of you could not be read.')); };
        video.onloadedmetadata = function () { if (isFinite(video.duration)) { res(); return; } video.ontimeupdate = function () { video.ontimeupdate = null; res(); }; video.currentTime = 1e7; };
      }).then(function () {
        if (dead) throw new Error('cancelled');
        var w = o.w || 1280, h = o.h || 720, tall = h > w, from = sp.from, to = o.max ? Math.min(sp.to, from + o.max) : sp.to, nudge = (o.nudge || 0) / 1000;
        var film = document.createElement('canvas'), fw = tall ? w : Math.round(w / 2), fh = tall ? Math.round(h / 2) : h; film.width = fw; film.height = fh; var fc = film.getContext('2d'), off = [];
        var ar = tall ? '16:9' : '9:16', over0 = stage.aspectOverride;
        var want = function (t) { return Math.max(0, videoTime(stage, uid, x, t) + nudge); };
        video.currentTime = want(from);
        return new Promise(function (r) { video.onseeked = function () { video.onseeked = null; r(); }; setTimeout(r, 1500); }).then(function () {
          if (dead) throw new Error('cancelled');
          stage.aspectOverride = Math.abs(fw / fh - 1) < 0.15 ? '1:1' : ar;
          job = VT.exportVideo(stage, { w: w, h: h, from: from, to: to, fps: 30, onProgress: o.onProgress, compose: function (c, t) {
            stage.renderAt(t, fw, fh, fc, { subs: false, final: true, titles: false });
            var v = want(t), d = video.currentTime - v;
            if (t > from && video.paused) { var p = video.play(); if (p && p.catch) p.catch(function () {}); }
            if (Math.abs(d) > 0.3) video.currentTime = v; else video.playbackRate = Math.abs(d) > 0.012 ? Math.max(0.75, Math.min(1.33, 1 - d * 2.5)) : 1;  // small drifts are caught up, not jumped over
            if (t > from + 0.5) off.push(d);
            c.fillStyle = '#120a0c'; c.fillRect(0, 0, w, h);
            cover(c, video, video.videoWidth, video.videoHeight, 0, 0, fw, fh); c.drawImage(film, tall ? 0 : fw, tall ? fh : 0);
            c.fillStyle = '#e8b54a'; if (tall) c.fillRect(0, fh - 2, w, 4); else c.fillRect(fw - 2, 0, 4, h);
            if (o.credit) { var s = Math.round(Math.min(w, h) / 32); c.font = '600 ' + s + 'px "DM Sans", sans-serif'; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; var tx = 'Made with VRtoToon', tw = c.measureText(tx).width; c.fillStyle = 'rgba(10,6,8,.7)'; c.fillRect(w - tw - s * 1.6, h - s * 2.1, tw + s * 1.6, s * 2.1); c.fillStyle = '#fff8ec'; c.fillText(tx, w - s * 0.8, h - s * 0.75); }
          } });
          return job.done.finally(function () { stage.aspectOverride = over0; }).then(function (r) { r.drift = off.length ? off.reduce(function (s, v) { return s + Math.abs(v); }, 0) / off.length : 0; r.secs = to - from; r.cut = to < sp.to - 0.05; return r; });
        });
      });
    });
    var end = done.finally(function () { if (video) { video.pause(); video.removeAttribute('src'); } if (url) URL.revokeObjectURL(url); });
    return { done: end, wait: function () { return end; }, cancel: function () { dead = true; if (job) job.cancel(); } };  // wait(): Anvil only waits for a promise that a call returns
  };
  function cover(c, img, iw, ih, x, y, w, h) { if (!iw || !ih) return; var k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k; c.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h); }
  VT.btsCover = cover;
  VT.blobUrl = function (b) { if (VT._bu) URL.revokeObjectURL(VT._bu); return (VT._bu = URL.createObjectURL(b)); };
})();
