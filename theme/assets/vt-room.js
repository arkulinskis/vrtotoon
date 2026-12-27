/* vt-room.js: the cutting room's table: one take, seen as sound, words, hands and mouth, over the film it plays in.

   var r = new VT.CutRoom({stage: el, strip: el}, {doc, takes, uid, onState(json)})
     r.setClean(percent, final)   how much the take is steadied (0 = as recorded); the recording itself never changes
     r.raw(on)                    hold to compare: the film shows the take as recorded
     r.setPart(a, b)  r.around(secs)  r.playPart()  r.zoom(factor)  r.follow(on)   the picked part, in film seconds
     r.pick(i)  r.setShape(n)  r.addShape(n)  r.dropShape()  r.hearMouth(lang)  r.autoMouth()   the mouth lane
     r.info() / onState -> {ok, a, b, clean, before, after, unit, cam, voice, cues, byHand, cue, fit, playing}
   The strip is one canvas that shows the visible stretch; the two handles are real sliders (arrow keys move them). */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  if (!VT.Stage) return;
  var LANE = { axis: 20, words: 24, wave: 56, hands: 66, mouth: 40 }, MIN = 0.5, MAX = 30;
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function el(tag, cls, host) { var e = document.createElement(tag); e.className = cls; if (host) host.appendChild(e); return e; }

  function Room(els, o) {
    var self = this; this.o = o; this.doc = o.doc; this.takes = o.takes; this.uid = o.uid; this.px = 60; this.cue = -1; this.fit = null; this.gone = false; this._sh = {};
    this.stage = new VT.Stage(els.stage, { mode: 'film', doc: o.doc, takes: o.takes, autoplay: false, interactive: false, subs: false, titles: false, fades: false });
    this.host = els.strip; this._build();
    if (this.stage.dead) return;
    this.isCam = this.take() && this.take().actor === 'cam';
    this.following = !this.isCam;
    this.stage.hooks.camera = function (t) { return self.following ? self._close(t) : null; };
    this.stage.o.onTime = function () { self._tick(); };
    this.stage.o.onState = function () { self._say(); };
    this._on = function (what) { self.stage.refresh(what); self._draw(); }; this.doc.on(this._on);
    this.span = this._span();
    if (this.span) { var a = o.from == null ? this.span.a : clamp(o.from, this.span.a, this.span.b - MIN); this.a = a; this.b = Math.min(this.span.b, a + 4); this.stage.seek(this.a); }
    this._size();
  }
  VT.CutRoom = Room;
  var R = Room.prototype;
  R.take = function () { return this.takes.map[this.uid]; };
  R._beats = function () { var t = this.take(), d = this.doc.d, L = this.stage.film.L; return t ? L.beats.filter(function (b) { return d.sel[b.id + '|' + t.actor] === t.uid; }) : []; };
  R._span = function () {  // the stretch of film this take plays in
    var u = this._beats(), L = this.stage.film.L; if (!u.length) return null;
    var z = u[u.length - 1], n = L.beats[z.i + 1]; return { a: u[0].start, b: n ? n.start : L.total };
  };
  // a medium shot that stays with the performer, whatever the film camera does
  R._close = function (t) {
    var tk = this.take(), a = tk && this.stage.actors[tk.actor]; if (!a) return null;
    var T = window.THREE, r = a.root.position, f = a.root.rotation.y, h = a.height, d = new T.Vector3(Math.sin(f) * 0.75, 0, Math.cos(f) * 0.75 + 0.65).normalize();
    if (!this._cam) this._cam = { p: r.clone(), d: d.clone() };
    this._cam.p.lerp(r, this.stage.playing ? 0.15 : 1); this._cam.d.lerp(d, this.stage.playing ? 0.1 : 1).normalize();
    var look = this._cam.p.clone(); look.y = h * 0.62; var pos = look.clone().addScaledVector(this._cam.d, h * 2.5 + 0.6); pos.y = h * 0.74;
    return { pos: pos, look: look, fov: 32, roll: 0 };
  };

  // ---------------------------------------------------------------- the strip
  R._build = function () {
    var self = this, h = this.host; h.innerHTML = ''; h.classList.add('vtr-strip'); this.H = LANE.axis + LANE.words + LANE.wave + LANE.hands + LANE.mouth;
    var sc = this.scroll = el('div', 'vtr-scroll', h), inner = this.inner = el('div', 'vtr-inner', sc); inner.style.height = this.H + 'px';
    this.cv = el('canvas', 'vtr-canvas', inner); this.head = el('i', 'vtr-head', inner);
    this.ha = this._handle('vtr-from', 'Where the part begins', 'a'); this.hb = this._handle('vtr-to', 'Where the part ends', 'b');
    sc.addEventListener('scroll', function () { self._draw(); });
    this._ro = new ResizeObserver(function () { self._size(); }); this._ro.observe(h);
    var drag = null;
    this.cv.addEventListener('pointerdown', function (e) {
      if (!self.span) return; var p = self._at(e); self.cv.setPointerCapture(e.pointerId);
      if (p.lane === 'mouth' && self.cues()) { var hit = self._hitCue(p); drag = { k: 'cue', edge: hit.edge, i: hit.i, x: e.clientX, moved: false }; self.pick(hit.i); }
      else { drag = { k: 'seek', t: p.t, x: e.clientX }; self.stage.pause(); self.stage.seek(p.t); }
    });
    this.cv.addEventListener('pointermove', function (e) {
      if (!drag) return; var p = self._at(e);
      if (drag.k === 'seek') { self.stage.seek(clamp(p.t, 0, self.stage.total)); return; }
      if (drag.edge && (drag.moved || Math.abs(e.clientX - drag.x) > 3)) { drag.moved = true; self._moveCue(drag.i, p.t, false); }
    });
    this.cv.addEventListener('pointerup', function (e) { if (drag && drag.moved) self._moveCue(drag.i, self._at(e).t, true); drag = null; });
    this.cv.addEventListener('pointercancel', function () { drag = null; });
  };
  R._handle = function (cls, label, which) {
    var self = this, b = el('button', 'vtr-h ' + cls, this.inner), on = false; b.type = 'button'; b.setAttribute('role', 'slider'); b.setAttribute('aria-label', label);
    var put = function (t) { if (which === 'a') self.setPart(clamp(t, self.b - MAX, self.b - MIN), self.b); else self.setPart(self.a, clamp(t, self.a + MIN, self.a + MAX)); };
    b.addEventListener('pointerdown', function (e) { on = true; b.setPointerCapture(e.pointerId); e.preventDefault(); b.focus(); });
    b.addEventListener('pointermove', function (e) { if (on) { put(self._at(e).t); self.stage.pause(); self.stage.seek(which === 'a' ? self.a : self.b); } });
    b.addEventListener('pointerup', function () { on = false; }); b.addEventListener('pointercancel', function () { on = false; });
    b.addEventListener('keydown', function (e) { var d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (!d) return; e.preventDefault(); put((which === 'a' ? self.a : self.b) + d * (e.shiftKey ? 0.5 : 0.1)); });
    return b;
  };
  R._at = function (e) {
    var r = this.inner.getBoundingClientRect(), y = e.clientY - r.top, x = e.clientX - r.left, t = (this.span ? this.span.a : 0) + x / this.px;
    return { t: t, y: y, x: x, lane: y > this.H - LANE.mouth ? 'mouth' : 'film' };
  };
  R._size = function () {
    if (this.gone || !this.span) { return; }
    var w = this.scroll.clientWidth || 600; this.w = w;
    this.px = Math.max(this.px, w / Math.max(0.5, this.span.b - this.span.a));
    this.inner.style.width = Math.ceil((this.span.b - this.span.a) * this.px) + 'px'; this._draw();
  };
  R.zoom = function (f) {
    if (!this.span) return; var w = this.scroll.clientWidth, fitPx = w / (this.span.b - this.span.a), mid = (this.scroll.scrollLeft + w / 2) / this.px;
    this.px = clamp(this.px * f, fitPx, 320); this._size(); this.scroll.scrollLeft = mid * this.px - w / 2; this._draw();
  };
  R._draw = function () { var self = this; if (this._raf || this.gone) return; this._raf = requestAnimationFrame(function () { self._raf = 0; if (!self.gone) self._paint(); }); };
  R._paint = function () {
    var sp = this.span = this._span(); this._place(); if (!sp) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1), w = this.scroll.clientWidth, H = this.H, cv = this.cv, x0 = this.scroll.scrollLeft, px = this.px;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); cv.style.width = w + 'px'; cv.style.height = H + 'px'; }
    var c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#17090d'; c.fillRect(0, 0, w, H);
    var X = function (t) { return (t - sp.a) * px - x0; }, t0 = sp.a + x0 / px, t1 = t0 + w / px, y = 0, i;
    // seconds
    c.font = '600 11px "DM Sans", sans-serif'; c.textBaseline = 'middle'; c.fillStyle = '#b9a8a2'; var step = px > 130 ? 0.5 : px > 45 ? 1 : px > 18 ? 5 : 10;
    for (var s = Math.ceil(t0 / step) * step; s < t1; s += step) { c.fillRect(X(s), 14, 1, 6); if (Math.abs(s - Math.round(s)) < 0.01) c.fillText(VT.fmtTime(s), X(s) + 3, 9); }
    y += LANE.axis;
    var tk = this.take(), used = this._beats(), by = this.doc, self = this;
    // the words, each at the start of its line
    c.font = '600 13px "DM Sans", sans-serif';
    used.forEach(function (b, k) { var bt = by.beat(b.id), n = used[k + 1], x = X(b.start), xe = n ? X(n.start) : X(sp.b); if (xe < 0 || x > w) return; c.save(); c.beginPath(); c.rect(x, y, Math.max(0, xe - x - 4), LANE.words); c.clip(); c.fillStyle = bt && bt.kind === 'line' && bt.who === tk.actor ? '#fff8ec' : '#b9a8a2'; var who = bt && bt.who && bt.who !== tk.actor && by.actor(bt.who); c.fillText((who ? who.name + ': ' : '') + (bt && bt.text || ''), Math.max(4, x + 4), y + LANE.words / 2); c.restore(); });
    y += LANE.words;
    // the voice
    c.fillStyle = '#241318'; c.fillRect(0, y, w, LANE.wave); var mid = y + LANE.wave / 2;
    if (tk.buffer) {
      var ch = tk.buffer.getChannelData(0), sr = tk.buffer.sampleRate; c.fillStyle = '#e8b54a';
      used.forEach(function (b) { var cl = VT.clipOf(tk, b.id); if (!cl || !cl.line) return; var xa = Math.max(0, Math.floor(X(b.start))), xb = Math.min(w, X(b.start + cl.dur)); for (var x = xa; x < xb; x++) { var ta = cl.off + (x + x0) / px + sp.a - b.start, i0 = Math.max(0, Math.floor(ta * sr)), i1 = Math.min(ch.length, Math.ceil((ta + 1 / px) * sr)), m = 0, st = Math.max(1, Math.floor((i1 - i0) / 60)); for (var j = i0; j < i1; j += st) { var v = ch[j] < 0 ? -ch[j] : ch[j]; if (v > m) m = v; } var hh = Math.max(0.5, Math.min(1, m * 1.5) * (LANE.wave / 2 - 4)); c.fillRect(x, mid - hh, 1, hh * 2); } });
    } else { c.fillStyle = '#b9a8a2'; c.font = '500 12px "DM Sans", sans-serif'; c.fillText(this.isCam ? 'A camera take: no voice' : 'No voice in this take', 8, mid); }
    y += LANE.wave;
    // the hands' height (or the camera's): as recorded in grey, as the film plays it in colour
    var m0 = tk.motion, m1 = VT.motionOf(tk, VT.cleanOf(this.doc, tk.uid));
    if (m0 && m0.n) {
      var sets = this.isCam ? [['l', '#7ff9ff']] : [['l', '#7ff9ff'], ['r', '#ff9f1a']], fps = m0.fps || 30, lo = 1e9, hi = -1e9, trk = sets.map(function (z) { return [VT.track(m0, z[0]), VT.track(m1, z[0]), z[1]]; });
      trk.forEach(function (z) { for (var q = 0; q < z[0].length; q++) { if (z[0][q] < lo) lo = z[0][q]; if (z[0][q] > hi) hi = z[0][q]; } }); if (hi - lo < 0.25) { var md = (hi + lo) / 2; lo = md - 0.125; hi = md + 0.125; }
      var line = function (arr, col, lw) { c.strokeStyle = col; c.lineWidth = lw; used.forEach(function (b, k) { var cl = VT.clipOf(tk, b.id), n = used[k + 1], end = n ? n.start : sp.b; c.beginPath(); var f0 = Math.max(0, Math.floor((cl.off + Math.max(0, t0 - b.start)) * fps)), f1 = Math.min(arr.length - 1, Math.ceil((cl.off + Math.min(end, t1) - b.start) * fps)); for (var f = f0; f <= f1; f++) { var xx = X(b.start + f / fps - cl.off), yy = y + LANE.hands - 6 - (arr[f] - lo) / (hi - lo) * (LANE.hands - 12); if (f === f0) c.moveTo(xx, yy); else c.lineTo(xx, yy); } c.stroke(); }); };
      trk.forEach(function (z) { line(z[0], 'rgba(246,236,221,.42)', 1); }); trk.forEach(function (z) { line(z[1], z[2], 1.75); });
    }
    y += LANE.hands;
    // the mouth
    c.fillStyle = '#241318'; c.fillRect(0, y, w, LANE.mouth); var cu = this.cues();
    if (cu) {
      used.forEach(function (b) {
        var cl = VT.clipOf(tk, b.id); if (!cl || !cl.line) return;
        for (i = 0; i < cu.length; i += 2) {
          var a = cu[i] / 100, e = i + 2 < cu.length ? cu[i + 2] / 100 : a + 0.1; if (e < cl.off - 0.05 || a > cl.off + cl.dur + 0.1) continue;
          var xa = X(b.start + a - cl.off), xe = X(b.start + e - cl.off), sh = VT.SOUNDS[cu[i + 1]]; if (xe < 0 || xa > w) continue;
          if (cu[i + 1]) { c.fillStyle = sh.col; c.fillRect(xa, y + 4, Math.max(1, xe - xa - 1), LANE.mouth - 8); if (xe - xa > 26) { c.fillStyle = '#17090d'; c.font = '700 11px "DM Sans", sans-serif'; c.fillText(sh.label, xa + 4, y + LANE.mouth / 2); } }
          if (i / 2 === self.cue) { c.strokeStyle = '#fff8ec'; c.lineWidth = 2; c.strokeRect(xa, y + 3, Math.max(3, xe - xa), LANE.mouth - 6); }
        }
      });
    } else { c.fillStyle = '#b9a8a2'; c.font = '500 12px "DM Sans", sans-serif'; c.fillText(tk.buffer ? 'The mouth follows how loud you are' : 'The mouth flaps to the words', 8, y + LANE.mouth / 2); }
    // outside the part: dimmed
    c.fillStyle = 'rgba(18,8,11,.62)'; var ax = X(this.a), bx = X(this.b); if (ax > 0) c.fillRect(0, LANE.axis, ax, H - LANE.axis); if (bx < w) c.fillRect(bx, LANE.axis, w - bx, H - LANE.axis);
  };
  R._place = function () {
    if (!this.span) return; var k = this.px, a = this.span.a; this.ha.style.left = (this.a - a) * k + 'px'; this.hb.style.left = (this.b - a) * k + 'px';
    this.head.style.left = clamp(this.stage.time - a, 0, this.span.b - a) * k + 'px';
    [[this.ha, this.a], [this.hb, this.b]].forEach(function (z) { z[0].setAttribute('aria-valuenow', z[1].toFixed(1)); z[0].setAttribute('aria-valuetext', VT.fmtTime(z[1]) + ', ' + z[1].toFixed(1) + ' seconds'); });
    this.ha.setAttribute('aria-valuemin', a.toFixed(1)); this.ha.setAttribute('aria-valuemax', this.b.toFixed(1)); this.hb.setAttribute('aria-valuemin', this.a.toFixed(1)); this.hb.setAttribute('aria-valuemax', this.span.b.toFixed(1));
  };
  R._tick = function () {
    if (this.gone || !this.span) return;
    if (this._until != null && this.stage.playing && this.stage.time >= this._until) { this._until = null; this.stage.pause(); this.stage.seek(this.a); }
    this._place();
    if (this.stage.playing) { var x = (this.stage.time - this.span.a) * this.px, sl = this.scroll.scrollLeft, w = this.scroll.clientWidth; if (x < sl || x > sl + w - 20) this.scroll.scrollLeft = x - 60; }
  };

  // ---------------------------------------------------------------- the part
  R.setPart = function (a, b) { if (!this.span) return; this.a = Math.round(clamp(a, this.span.a, this.span.b - MIN) * 100) / 100; this.b = Math.round(clamp(b, this.a + MIN, Math.min(this.span.b, this.a + MAX)) * 100) / 100; this._draw(); this._say(); };
  R.around = function (secs) { var t = this.stage.time; this.setPart(t - secs / 2, t + secs / 2); };
  R.playPart = function () { if (this.stage.playing) { this.stage.pause(); this._until = null; return; } var c = VT.audioCtx(); if (c.resume) c.resume(); this.stage.muted = false; this.stage.seek(Math.max(0, this.a - 0.7)); this._until = this.b + 0.5; this.stage.play(); this._say(); };
  R.follow = function (on) { this.following = !!on && !this.isCam; this._cam = null; this.stage._dirty = true; this._say(); };
  // ---------------------------------------------------------------- steady
  R._shake = function (p) { var t = this.take(); if (!t || !t.motion) return null; var k = p + ':' + t.motion.n; if (!(k in this._sh)) this._sh[k] = VT.shake(VT.motionOf(t, p)); return this._sh[k]; };
  R.setClean = function (p, final) {
    p = Math.round(clamp(+p || 0, 0, 100)); var u = this.uid, d = this.doc.d;
    if (final) { if (this._was !== undefined) { d.clean = this._was; this._was = undefined; } this.doc.change('clean', function (x) { x.clean = Object.assign({}, x.clean); if (p) x.clean[u] = p; else delete x.clean[u]; }); }
    else { if (this._was === undefined) this._was = d.clean; d.clean = Object.assign({}, d.clean); d.clean[u] = p; this.stage._dirty = true; this._draw(); }
    this._say();
  };
  R.raw = function (on) { this.stage.film.rawView = !!on; this.stage._dirty = true; };
  // ---------------------------------------------------------------- the mouth lane
  R.cues = function () { var t = this.take(); return t && !this.isCam ? VT.cuesOf(this.doc, t) : null; };
  R._put = function (c, final) {
    var u = this.uid; if (!final) { var d = this.doc.d; if (this._m0 === undefined) this._m0 = d.mouth; d.mouth = Object.assign({}, d.mouth); d.mouth[u] = c; this.stage._dirty = true; this._draw(); return; }
    if (this._m0 !== undefined) { this.doc.d.mouth = this._m0; this._m0 = undefined; }
    c = c && VT.tidyCues(c); this.doc.change('mouth', function (x) { x.mouth = Object.assign({}, x.mouth); if (c && c.length) x.mouth[u] = c; else delete x.mouth[u]; }); this._say();
  };
  R._toTake = function (t) { var tk = this.take(), best = null; this._beats().forEach(function (b) { if (b.start <= t + 0.05) best = b; }); if (!best) best = this._beats()[0]; return VT.clipOf(tk, best.id).off + t - best.start; };
  R._hitCue = function (p) {
    var c = this.cues(), t = this._toTake(p.t), i = VT.cueIndex(c, t), near = 6 / this.px;
    if (i >= 0 && Math.abs(c[i * 2] / 100 - t) < near) return { i: i, edge: true }; if (i >= 0 && (i + 1) * 2 < c.length && Math.abs(c[(i + 1) * 2] / 100 - t) < near) return { i: i + 1, edge: true };
    return { i: i, edge: false };
  };
  R._moveCue = function (i, t, final) {
    var c = (this._mv || (this._mv = this.cues().slice())).slice(), x = Math.round(this._toTake(t) * 100), lo = i ? c[i * 2 - 2] + 2 : 0, hi = (i + 1) * 2 < c.length ? c[i * 2 + 2] - 2 : x; c[i * 2] = clamp(x, lo, Math.max(lo, hi));
    if (final) this._mv = null; this._put(c, final);
  };
  R.pick = function (i) { this.cue = this.cues() ? i : -1; var c = this.cues(); if (i >= 0 && c) { var a = c[i * 2] / 100, tk = this.take(), b = this._beats().filter(function (z) { var cl = VT.clipOf(tk, z.id); return a >= cl.off - 0.06 && a <= cl.off + cl.dur + 0.1; })[0]; if (b) { this.stage.pause(); this.stage.seek(b.start + a - VT.clipOf(tk, b.id).off + 0.03); } } this._draw(); this._say(); };
  R.step = function (d) { var c = this.cues(); if (c) this.pick(clamp((this.cue < 0 ? VT.cueIndex(c, this._toTake(this.stage.time)) : this.cue) + d, 0, c.length / 2 - 1)); };
  R.setShape = function (n) { var c = this.cues(); if (!c || this.cue < 0 || this.cue * 2 >= c.length) return; c = c.slice(); var at = c[this.cue * 2]; c[this.cue * 2 + 1] = n; this._put(c, true); this.cue = VT.cueIndex(this.cues(), at / 100); this._draw(); this._say(); };
  R.addShape = function (n) {  // a shape of 0.12 s at the playhead; what was there carries on after it
    var c = (this.cues() || [0, 0]).slice(), t = this._toTake(this.stage.time), x = Math.round(t * 100), i = VT.cueIndex(c, t), was = i < 0 ? 0 : c[i * 2 + 1], out = [];
    for (var k = 0; k < c.length; k += 2) if (c[k] < x || c[k] > x + 12) out.push(c[k], c[k + 1]); else was = c[k + 1];
    out.push(x, n, x + 12, was); this._put(out, true); this.cue = VT.cueIndex(this.cues(), t + 0.02); this._draw(); this._say();
  };
  R.dropShape = function () { var c = this.cues(); if (!c || this.cue < 0) return; c = c.slice(); c.splice(this.cue * 2, 2); this._put(c.length ? c : [0, 0], true); this.cue = Math.max(0, this.cue - 1); this._draw(); this._say(); };
  // listen again: the recorded voice against its written words (also for takes from before this existed)
  R.hearMouth = function (lang) {
    var t = this.take(), doc = this.doc; if (!t || !t.buffer) return false;
    var r = VT.mouthCues(t.buffer, t.clips, function (id) { var b = doc.beat(id); return b ? b.text : ''; }, lang || doc.d.lang); this.fit = r.fit; if (!r.c) return false;
    this.cue = -1; this._put(r.c, true); return true;
  };
  R.autoMouth = function () { this.cue = -1; this._put(null, true); };

  R.info = function () {
    var t = this.take(), p = t ? VT.cleanOf(this.doc, this.uid) : 0, s0 = this._shake(0), s1 = this._shake(p), c = this.cues(), h = this.doc.d.mouth && this.doc.d.mouth[this.uid], k = this.cue;
    return { ok: !!this.span && !this.stage.dead, dead: !!this.stage.dead, a: this.a || 0, b: this.b || 0, clean: p, before: s0 ? s0.mm : 0, after: s1 ? s1.mm : 0, beforeDeg: s0 ? s0.deg : 0, afterDeg: s1 ? s1.deg : 0, moves: !!(t && t.motion && t.motion.n), cam: !!this.isCam, voice: !!(t && t.buffer), cues: !!c, byHand: !!(h && h.length),
      cue: c && k >= 0 && k * 2 < c.length ? { i: k, shape: c[k * 2 + 1] } : null, fit: this.fit, playing: !!this.stage.playing, follow: this.following };
  };
  R._say = function () { if (!this.gone && this.o.onState) this.o.onState(JSON.stringify(this.info())); };
  R.destroy = function () { this.gone = true; this.o.onState = null; if (this._ro) this._ro.disconnect(); if (this._on) this.doc.off(this._on); this.stage.hooks.camera = null; this.stage.destroy(); this.host.innerHTML = ''; };
})();
