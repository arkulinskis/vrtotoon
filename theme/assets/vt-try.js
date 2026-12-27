/* vt-try.js: one toon you puppet right now, without a picture around it.

   new VT.LiveStage(el, {char: def | premade id, set, key, pad: element that catches the mouse (default el), shift, onState})
     The landing page's try-out and the live stage (#live, for OBS). The mouse is the desk puppet (VT.puppetPose), the
     webcam moves head, hands and face (VT.CamPuppet), the microphone moves the mouth. Nothing is recorded or sent.
     setChar(def|id)  setSet(id)  setKey(null | '#00b140' ..)  feel(id | null)  gesture(id)  both(on)  frame('full' | 'half' | 'head')
     camStart() camStop() recenter()   micStart() micStop()   info() -> {cam, camMsg, mic, feel, both, touched}
     destroy()
   Until somebody moves the mouse over it, the toon plays a little loop of its own.

   VT.tryDoc(id)          a screen test's production (VT.TESTS): two roles, three short lines, already directed
   VT.trySave(state) / VT.tryLoad() / VT.tryClear()   the screen test kept on this device until it becomes a picture */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {}, T = window.THREE;
  if (!T || !VT.Stage) return;

  function LiveStage(el, o) {
    var self = this; o = o || {};
    this.el = el; this.o = o; this.P = VT.newPuppet(); this.level = 0; this.touched = false; this.view = o.frame || 'full'; this.t0 = performance.now();
    this.doc = new VT.Doc({ title: '', set: o.set || 'soundstage', lead: 1, look: { grade: o.grade || 'daylight', aspect: '16:9', subs: false, titles: false, fades: false }, cast: [{ id: 'a_live', char: 'max', name: 'LIVE', mark: [0, 0.4, 0] }] });
    this._put(o.char || 'max');
    this.stage = new VT.Stage(el, { mode: 'hero', doc: this.doc, takes: new VT.Takes(), interactive: false, muted: true, fades: false, titles: false, subs: false, shift: o.shift || 0, maxDpr: 1.75 });
    if (this.stage.dead) { this.dead = true; return; }
    this.stage.live.a_live = function (a) { self._pose(a); };
    this.stage.hooks.afterPose = function () { self._cam3(); };
    if (o.key) this.setKey(o.key);
    this._input(o.pad || el);
  }
  VT.LiveStage = LiveStage;
  var L = LiveStage.prototype;
  L._put = function (c) {
    var d = this.doc.d;
    if (typeof c === 'string') { d.cast[0].char = VT.CAST_BY[c] ? c : 'max'; d.custom = {}; }
    else { d.custom = { c_live: JSON.parse(JSON.stringify(c)) }; d.cast[0].char = 'c_live'; }
  };
  L.setChar = function (c) { this._put(c); if (!this.dead) this.stage.refresh(); this.gesture('wave'); };
  L.setSet = function (id) { this.doc.d.set = id; var k = this.key; if (this.dead) return; this.stage.setKey(null); this.stage.refresh(); this.stage.setKey(k || null); };
  L.setKey = function (k) { this.key = k || null; if (!this.dead) this.stage.setKey(this.key); };
  L.feel = function (id) { this.P.feel = id && VT.EMO[id] ? id : null; this._say(); };
  L.both = function (on) { this.P.both = !!on; this._say(); };
  L.gesture = function (id) { if (VT.GEST[id]) this.g = { id: id, at: performance.now() }; };
  L.frame = function (v) { this.view = v; };
  L.info = function () {
    var c = this.cam ? this.cam.info() : null;
    return { cam: c ? c.state : 'off', camMsg: c ? c.msg : '', hands: c ? c.hands : 0, mic: !!this.stream, micMsg: this.micMsg || '', feel: this.P.feel || '', both: this.P.both, touched: this.touched };
  };
  L._say = function () { if (this.o.onState) this.o.onState(this.info()); };
  L._gest = function (now) {
    if (!this.g) return null;
    var u = (now - this.g.at) / 1000 / VT.GEST[this.g.id].len;
    if (u >= 1) { this.g = null; return null; }
    return { id: this.g.id, u: u };
  };
  var SHOW = [['wave', 0.6], ['peace', 4.2], ['shrug', 7.4], ['cheer', 10.6]], LOOP = 14;  // what it does alone, seconds
  L._pose = function (a) {
    var now = performance.now(), t = now / 1000, dt = Math.min(0.1, (now - (this._at || now)) / 1000); this._at = now;
    if (this.an) {
      this.an.getFloatTimeDomainData(this.buf); var s = 0; for (var i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
      var v = VT.clamp((Math.sqrt(s / this.buf.length) - 0.01) * 16, 0, 1); this.level += (v - this.level) * (v > this.level ? 0.6 : 0.3);
    } else this.level = 0;
    var g = this._gest(now), p, face, camOn = this.cam && this.cam.state === 'live';
    if (camOn) p = this.cam.pose(a, VT.proceduralPose(a, { t: t, seed: 4 }));
    else if (this.touched) p = VT.puppetPose(a, this.P, this.level);
    else {
      var u = ((now - this.t0) / 1000) % LOOP;
      if (!g) SHOW.forEach(function (x) { var len = VT.GEST[x[0]].len; if (u > x[1] && u < x[1] + len) g = { id: x[0], u: (u - x[1]) / len }; });
      p = VT.proceduralPose(a, { t: t, seed: 4, gesture: g }); g = null;
    }
    if (g) {
      var w = Math.min(1, g.u / 0.15, (1 - g.u) / 0.2);
      p = VT.blendPose(p, VT.proceduralPose(a, { t: t, seed: 4, gesture: g }), Math.max(0, w));
    }
    var emo = this.P.feel || (this.touched || camOn ? 'happy' : g ? 'laugh' : 'happy');
    if (!this._f) this._f = VT.faceOf(emo);
    var to = VT.faceOf(emo), f = this._f; Object.keys(to).forEach(function (k) { f[k] += (to[k] - f[k]) * Math.min(1, dt * 11); });
    face = Object.assign({}, f);
    p.blink = VT.blinkAt(t, 2);
    var cf = camOn ? this.cam.faceNow() : null;
    if (cf) { face = VT.mixCamFace(face, VT.faceGain(cf, 1.25), this.P.feel ? 0.45 : 1); p.blink = 0; if (this.an) face.open = Math.min(face.open, 0.25); }
    else if (this.touched) { face.gx = VT.clamp(this.P.mx, -1, 1) * 0.6; face.gy = VT.clamp(this.P.my, -1, 1) * 0.5; }
    p.face = face; p.mouth = { open: this.level, wide: 0.5 }; p.time = t;
    a.root.position.set(0, 0, 0.4); a.root.rotation.set(0, 0, 0);
    a.setPose(p);
  };
  L._cam3 = function () {
    var a = this.stage.actors.a_live; if (!a) return;
    var c = this.stage.cam, h = a.height, r = Math.max(0.4, this.el.clientWidth / Math.max(1, this.el.clientHeight)), v = this.view;
    var tall = v === 'head' ? a.headR * 4.2 : v === 'half' ? h * 0.78 : h * 1.34, wide = v === 'head' ? a.headR * 4.6 : h * 1.25;
    var y = v === 'head' ? a.headRest.y : v === 'half' ? h * 0.72 : h * 0.56, need = Math.max(tall, wide / Math.max(0.4, r * (1 - Math.abs(this.o.shift || 0) * 1.4)));
    if (this._need == null) { this._need = need; this._y = y; }
    this._need += (need - this._need) * 0.12; this._y += (y - this._y) * 0.12;
    var d = this._need / 2 / Math.tan(15 * Math.PI / 180);
    c.position.set(0, this._y + h * 0.06, 0.4 + d); c.up.set(0, 1, 0); c.lookAt(0, this._y, 0.4); c.fov = 30; c.updateProjectionMatrix();
  };
  L._input = function (pad) {
    var self = this, P = this.P;
    this.pad = pad;
    this._mv = function (ev) {
      if (ev.target && ev.target.closest && ev.target.closest('button, a, input, select')) return;
      var rc = self.el.getBoundingClientRect(), cx = rc.left + rc.width * (0.5 + (rc.width > 700 ? self.o.shift || 0 : 0));
      P.mx = VT.clamp((ev.clientX - cx) / (Math.min(rc.width, rc.height * 1.2) * 0.42), -1, 1) * 1.2;
      P.my = VT.clamp(-(ev.clientY - (rc.top + rc.height * 0.5)) / (rc.height * 0.42), -1, 1) * 1.1;
      if (!self.touched) { self.touched = true; self._say(); }
    };
    this._dn = function (ev) { if (ev.target && ev.target.closest && ev.target.closest('button, a, input, select')) return; self._mv(ev); P.down = true; };
    this._up = function () { P.down = false; };
    pad.addEventListener('pointermove', this._mv); pad.addEventListener('pointerdown', this._dn);
    window.addEventListener('pointerup', this._up); window.addEventListener('pointercancel', this._up);
    if (!this.o.keys) return;
    this._ky = function (ev) {
      if (/INPUT|TEXTAREA|SELECT/.test(ev.target && ev.target.tagName || '') || ev.ctrlKey || ev.metaKey) return;
      var on = ev.type === 'keydown', c = ev.code;
      if (c === 'KeyA') P.yaw = on ? 25 : 0; if (c === 'KeyD') P.yaw = on ? -25 : 0;
      if (c === 'KeyW') P.pitch = on ? -14 : 0; if (c === 'KeyS') P.pitch = on ? 16 : 0;
      if (c === 'KeyQ') P.lean = on ? -1 : 0; if (c === 'KeyE') P.lean = on ? 1 : 0;
      if (c === 'KeyF') P.point = on;
      if (!on || ev.repeat) return;
      if (c === 'KeyR') self.both(!P.both);
      var dg = /^Digit([1-8])$/.exec(c), n = dg ? +dg[1] - 1 : 0;
      if (dg) { var k = ev.shiftKey ? 'shapeL' : 'shapeR'; P[k] = P[k] === n ? null : n; self.touched = true; }
      var fk = VT.FEEL_KEYS.indexOf(c); if (fk >= 0) self.feel(P.feel === VT.FEELS[fk] ? null : VT.FEELS[fk]);
    };
    window.addEventListener('keydown', this._ky); window.addEventListener('keyup', this._ky);
  };
  L.camStart = function () { var self = this; if (this.cam) return; this.cam = new VT.CamPuppet({ host: this.o.camHost || this.el, onState: function () { self._say(); } }); this.cam.begin(); this._say(); };
  L.camStop = function () { if (this.cam) { this.cam.close(); this.cam = null; } this._say(); };
  L.recenter = function () { if (this.cam) this.cam.recenter(); };
  // the microphone opens the mouth; the sound goes nowhere
  L.micStart = function () {
    var self = this; if (this.stream || this._asking) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this.micMsg = 'This browser has no microphone access.'; this._say(); return; }
    this._asking = true; this.micMsg = '';
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
      self._asking = false;
      if (self.gone) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      var ctx = VT.audioCtx(); if (ctx.resume) ctx.resume();
      self.stream = s; self.an = ctx.createAnalyser(); self.an.fftSize = 1024; self.buf = new Float32Array(1024); ctx.createMediaStreamSource(s).connect(self.an); self._say();
    }).catch(function (e) { self._asking = false; self.micMsg = e && e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the address bar.' : 'No microphone was found.'; self._say(); });
  };
  L.micStop = function () { if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); }); this.stream = null; this.an = null; this._say(); };
  L.destroy = function () {
    this.gone = true; this.o.onState = null; this.camStop(); this.micStop();
    if (this._mv) { this.pad.removeEventListener('pointermove', this._mv); this.pad.removeEventListener('pointerdown', this._dn); }
    window.removeEventListener('pointerup', this._up); window.removeEventListener('pointercancel', this._up);
    if (this._ky) { window.removeEventListener('keydown', this._ky); window.removeEventListener('keyup', this._ky); }
    if (this.stage) this.stage.destroy();
  };

  VT.touchOnly = function () { return matchMedia('(hover: none)').matches; };

  /* ------------------------------------------------------------------ the screen tests */
  VT.TESTS = [
    { id: 'pie', title: 'The Last Slice', blurb: 'A polite fight over pie', set: 'diner', tone: 'pastel', music: 'romance', cast: ['rosie', 'max'],
      script: 'ROSIE: (happy) Is that the last slice of pie?\nMAX: (smug) It was.\nROSIE: (angry) You are dead to me.' },
    { id: 'alien', title: 'First Contact', blurb: 'Two worlds meet. One is lost', set: 'space', tone: 'neon', music: 'space', cast: ['zorp', 'nova'],
      script: 'ZORP: (angry) Take me to your leader!\nNOVA: (thinking) She is on her lunch break.\nZORP: (shy) I will wait. Do you have snacks?' },
    { id: 'ghost', title: 'Boo', blurb: 'The haunting goes badly', set: 'haunted', tone: 'moonlight', music: 'spooky', cast: ['boo', 'biscuit'],
      script: 'BOO: (angry) I am the ghost of this house!\nBISCUIT: (love) I am a dog. Want to be friends?\nBOO: (shy) Nobody ever asked me that.' }
  ];
  // the line of the week (server: Weekly.py) as one more screen test: one role, three beats
  VT.weekTest = function (s, char) {
    var c = VT.CAST_BY[char] ? char : s.char, name = c.toUpperCase(), old = VT.TESTS.filter(function (x) { return x.id === 'weekly'; })[0], t = old || { id: 'weekly' };
    Object.assign(t, { title: s.title, blurb: 'The line of the week', set: s.set, tone: 'golden', music: s.music, cast: [c], week: s.week, lines: s.lines, script: s.lines.map(function (l) { return name + ': (' + l.emo + ') ' + l.text; }).join('\n') });
    if (!old) VT.TESTS.push(t); return t;
  };
  VT.tryDoc = function (id) {
    var t = VT.TESTS.filter(function (x) { return x.id === id; })[0] || VT.TESTS[0];
    var doc = new VT.Doc({ title: t.title, set: t.set, look: { grade: 'daylight', aspect: '16:9', fps: 24, subs: true }, music: { id: t.music, vol: 0.22 } });
    t.cast.forEach(function (c) { doc.addCast(c); });
    doc.applyScript(t.script, 'replace'); VT.autoDirect(doc); if (t.week) doc.d.week = t.week;
    doc.undoStack = []; doc.redoStack = [];
    return doc;
  };
  VT.tryPass = function (p) { return { uid: p.uid, actor: p.actor, source: p.source, clips: p.clips, dur: p.dur, motion: VT.packMotion(p.motion), face: VT.ed.passFace(p), audio: p.audio || null }; };
  // passes is a JS array the page fills; kept so a reload (or a Google sign-in) doesn't lose the scene
  VT.trySave = function (id, doc, passes) { return VT.keep('try', { id: id, doc: doc.json(), passes: passes, at: Date.now() }).catch(function () { return false; }); };
  VT.tryLoad = function () { return VT.kept('try').then(function (x) { return x && x.passes && x.passes.length && Date.now() - x.at < 7 * 864e5 ? x : null; }).catch(function () { return null; }); };
  VT.tryClear = function () { return VT.unkeep('try').catch(function () { return false; }); };
  VT.tryTakes = function (passes, takes) {
    takes = takes || new VT.Takes();
    (passes || []).forEach(function (p) {
      var t = takes.add({ uid: p.uid, actor: p.actor, source: p.source, clips: p.clips, dur: p.dur, motion: VT.unpackMotion(JSON.parse(JSON.stringify(p.motion))) });
      if (p.face) t.face = VT.unpackFace(JSON.parse(p.face));
      if (p.audio) t._loading = p.audio.arrayBuffer().then(function (ab) { return new Promise(function (r) { VT.audioCtx().decodeAudioData(ab, function (b) { t.buffer = b; r(t); }, function () { r(t); }); }); });
    });
    return takes;
  };
})();
