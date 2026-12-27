/* vt-phone.js: your phone as the film camera.

   The phone's motion sensors turn the film camera; buttons on its screen walk the camera around. The picture in the phone is
   the film, sent from the computer over the same kind of direct link as the live view (vt-live.js; the same four letters pair it).
   A browser gets no place in the room from a phone without AR, only which way it points: so turning is real, walking is on the
   screen, and a small arm's-length swing gives the picture the parallax of a hand-held camera.

   Computer: var c = new VT.PhoneCam(stage, {onState(s), onPass(pass)});  c.offer() -> Promise<sdp>;  c.accept(sdp);  c.setRange(from, to);  c.action();  c.cut();  c.close()
             a pass = a take of the actor 'cam': motion {k: 8, f: place 3, turn 4, lens 1}, 30 a second, one clip per beat
   Phone:    var p = new VT.PhoneShooter(el, {onState(s)});  p.answer(sdp) -> Promise<sdp>;  p.close()
   VT.phoneQ(alpha, beta, gamma, screenAngle) -> [x, y, z, w]: the browser's sensor angles as a camera's turn (looking out of the back) */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var T = window.THREE;
  if (!T) return;
  var FPS = 30, D2R = Math.PI / 180, ARM = 0.32, UPV = new T.Vector3(0, 1, 0);
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  VT.phoneQ = function (alpha, beta, gamma, angle) {
    var q = new T.Quaternion().setFromEuler(new T.Euler((beta || 0) * D2R, (alpha || 0) * D2R, -(gamma || 0) * D2R, 'YXZ'));
    q.multiply(new T.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));  // the camera looks out of the back of the phone, not out of its top edge
    q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), -(angle || 0) * D2R));
    return [q.x, q.y, q.z, q.w];
  };
  function yawOf(q) { var f = new T.Vector3(0, 0, -1).applyQuaternion(q); if (Math.hypot(f.x, f.z) < 0.2) { f.set(0, f.y > 0 ? -1 : 1, 0).applyQuaternion(q); } return Math.atan2(-f.x, -f.z); }

  /* the camera head on its own (no network): turns, smooths, walks. Used by the computer, and by the tests with made-up sensors */
  function Rig() { this.q = new T.Quaternion(); this.raw = null; this.p = new T.Vector3(0, 1.3, 5); this.fov = 38; this.align = 0; this.move = [0, 0, 0]; this.v = new T.Vector3(); this.zoom = 0; this.home = null; }
  VT.PhoneRig = Rig;
  Rig.prototype.start = function (cam) {  // stand where the film camera stands now; the way the phone points now is the way it looks
    var m = new T.Matrix4().lookAt(cam.pos, cam.look, UPV), cq = new T.Quaternion().setFromRotationMatrix(m);
    this.p.copy(cam.pos); this.fov = cam.fov; this.home = { p: cam.pos.clone(), yaw: yawOf(cq), fov: cam.fov };
    this.center();
  };
  Rig.prototype.center = function () {
    var yaw = this.home ? this.home.yaw : 0;
    this.align = this.raw ? yaw - yawOf(this.raw) : 0; this.free = !this.raw;
    if (this.raw) { this.q.copy(this.aim()); this.lever0 = this.lever(this.q); } else { this.q.setFromAxisAngle(UPV, yaw); this.lever0 = this.lever(this.q); }
  };
  Rig.prototype.aim = function () { return new T.Quaternion().setFromAxisAngle(UPV, this.align).multiply(this.raw); };
  Rig.prototype.lever = function (q) { return new T.Vector3(0, 0, -ARM).applyQuaternion(q); };  // the phone swings around a shoulder, not around itself
  Rig.prototype.feed = function (q) { var first = !this.raw; this.raw = (this.raw || new T.Quaternion()).fromArray(q).normalize(); if (first) this.center(); };
  Rig.prototype.step = function (dt) {
    if (this.raw) {  // smoothing that gives way: a slow hand is steadied, a whip pan is followed at once
      var to = this.aim(), gap = this.q.angleTo(to), k = 1 - Math.exp(-dt * (7 + Math.min(40, gap / D2R * 5)));
      this.q.slerp(to, k);
    }
    var fw = new T.Vector3(0, 0, -1).applyQuaternion(this.q); fw.y = 0; if (fw.lengthSq() < 1e-4) fw.set(0, 0, -1); fw.normalize();
    var rt = new T.Vector3(-fw.z, 0, fw.x), want = fw.multiplyScalar(this.move[1] * 1.7).addScaledVector(rt, this.move[0] * 1.7); want.y = this.move[2] * 1.1;
    this.v.lerp(want, 1 - Math.exp(-dt * 5)); this.p.addScaledVector(this.v, dt);  // a dolly starts and stops gently
    this.p.x = clamp(this.p.x, -8, 8); this.p.y = clamp(this.p.y, 0.25, 6); this.p.z = clamp(this.p.z, -4, 11);
    this.fov = clamp(this.fov + this.zoom * dt * 22, 12, 75);
  };
  Rig.prototype.frame = function () {
    var p = this.p.clone(); if (this.raw && this.lever0) p.add(this.lever(this.q)).sub(this.lever0);
    p.y = Math.max(0.2, p.y);
    return [p.x, p.y, p.z, this.q.x, this.q.y, this.q.z, this.q.w, this.fov];
  };

  /* ------------------------------------------------------------------ the computer */
  function PhoneCam(stage, o) {
    this.stage = stage; this.o = o || {}; this.state = 'idle'; this.rig = new Rig(); this.phase = 'ready'; this.from = null; this.to = null; this.frames = [];
  }
  VT.PhoneCam = PhoneCam;
  PhoneCam.prototype._say = function () { if (this.o.onState) this.o.onState(this.info()); };
  PhoneCam.prototype.info = function () { return { state: this.state, phase: this.phase, count: Math.ceil(this.count || 0), sensors: !!this.sensors, short: !!this.short, t: this.stage.time, from: this.range()[0].start, to: this.range()[1] }; };
  PhoneCam.prototype.range = function () {
    var L = this.stage.film.L, a = L.by[this.from] || L.beats[0], b = L.by[this.to] || L.beats[L.beats.length - 1] || a;
    if (!a) return [{ start: 0 }, this.stage.total];
    var n = L.beats[b.i + 1]; return [a, n ? n.start : L.total];
  };
  PhoneCam.prototype.setRange = function (from, to) { if (this.phase !== 'ready') return; this.from = from || null; this.to = to || null; this.stand(); this._say(); };
  PhoneCam.prototype.stand = function () {  // before Action the phone looks at the first moment of its stretch
    var st = this.stage, t = this.range()[0].start; st.pause(); st.seek(t);
    this.rig.start(st.film.camera(t, st.actors, st._frameAspect(), true));
  };
  PhoneCam.prototype.offer = function () {
    var self = this, st = this.stage;
    this.close(true);
    if (!window.RTCPeerConnection) return Promise.reject(new Error('This browser can\'t connect to a phone (no WebRTC).'));
    var pc = this.pc = new RTCPeerConnection({ iceServers: VT.LIVE_ICE });
    this.view = document.createElement('canvas'); this.view.width = 640; this.view.height = 360;
    var c = this.view.getContext('2d'); c.fillStyle = '#120a0c'; c.fillRect(0, 0, 640, 360);
    this.stream = this.view.captureStream(20);
    pc.addTrack(this.stream.getVideoTracks()[0], this.stream);
    var ch = this.ch = pc.createDataChannel('cam', { ordered: false, maxRetransmits: 0 }), ctl = this.ctl = pc.createDataChannel('ctl');
    ch.onmessage = function (e) { try { self.onPhone(JSON.parse(e.data)); } catch (x) {} };
    ctl.onmessage = ch.onmessage; ctl.onopen = function () { self._tell(); };
    pc.onconnectionstatechange = function () {
      if (pc !== self.pc) return; var s = pc.connectionState;
      if (s === 'connected') { self.state = 'live'; self.attach(); }
      else if (s === 'failed') self.state = 'failed';
      else if (s === 'disconnected' || s === 'closed') { self.state = 'ended'; self.detach(); }
      self._say();
    };
    this.state = 'calling'; this._say();
    return pc.createOffer().then(function (d) { return pc.setLocalDescription(d); }).then(function () { return VT.rtcGathered(pc, 3000); }).then(function () { return pc.localDescription.sdp; });
  };
  PhoneCam.prototype.accept = function (sdp) {
    var self = this; if (!this.pc || !sdp) return Promise.resolve(false);
    this.state = 'connecting'; this._say();
    return this.pc.setRemoteDescription({ type: 'answer', sdp: sdp }).then(function () { return true; }).catch(function (e) { console.warn('phone camera', e); self.state = 'failed'; self._say(); return false; });
  };
  PhoneCam.prototype.onPhone = function (d) {
    if (d.q && d.q.length === 4 && d.q.every(isFinite)) { this.sensors = !!d.s; this.rig.feed(d.q); }
    if (d.m) this.rig.move = [clamp(+d.m[0] || 0, -1, 1), clamp(+d.m[1] || 0, -1, 1), clamp(+d.m[2] || 0, -1, 1)];
    if (d.z != null) this.rig.zoom = clamp(+d.z || 0, -1, 1);
    if (d.act === 'action') this.action(); if (d.act === 'cut') this.cut(); if (d.act === 'center') this.rig.center();
    if (d.act === 'keep') this.keep(); if (d.act === 'again') this.again();
  };
  // take over the stage's camera while a phone is there
  PhoneCam.prototype.attach = function () {
    if (this.on) return; var self = this, st = this.stage; this.on = true; this._last = performance.now();
    this._oldBefore = st.hooks.beforeFrame; this._oldAfter = st.hooks.afterDraw; this._oldAlways = st.hooks.always;
    st.hooks.always = true; st.hooks.beforeFrame = function () { self.tick(); }; st.hooks.afterDraw = function () { self._viewfinder(); };
    st.hooks.camera = function () { if (self.phase === 'review') return null; var f = self.rig.frame(); return VT.camFrom(f, new T.Quaternion(f[3], f[4], f[5], f[6]), f[7]); };
    this.stand();
  };
  PhoneCam.prototype.detach = function () {
    if (!this.on) return; var st = this.stage; this.on = false;
    st.hooks.beforeFrame = this._oldBefore; st.hooks.afterDraw = this._oldAfter; st.hooks.always = this._oldAlways; st.hooks.camera = null; st._dirty = true;
  };
  PhoneCam.prototype.tick = function () {
    var now = performance.now(), dt = Math.min(0.1, (now - this._last) / 1000), st = this.stage; this._last = now;
    this.rig.step(dt);
    if (this.phase === 'countdown') {
      var c0 = Math.ceil(this.count); this.count -= dt;
      if (this.count <= 0) { this.phase = 'rec'; this.t0 = this.range()[0].start; this.frames = []; st.seek(this.t0); st.play(); this._say(); this._tell(); }
      else if (Math.ceil(this.count) !== c0) { this._say(); this._tell(); }
    } else if (this.phase === 'rec') {
      var end = this.range()[1], f = this.rig.frame(), n = Math.floor((Math.min(st.time, end) - this.t0) * FPS) + 1, have = this.frames.length / 8, last = have ? this.frames.slice(-8) : f;
      for (var i = have; i < n; i++) { var u = (i - have + 1) / (n - have); for (var j = 0; j < 8; j++) this.frames.push(last[j] + (f[j] * (j > 2 && j < 7 && dotq(last, f) < 0 ? -1 : 1) - last[j]) * u); }
      if (st.time >= end - 0.02 || !st.playing) this.finish();
    } else if (this.phase === 'review' && st.time >= this.range()[1] - 0.02 && st.playing) st.pause();
    if (now - (this._told || 0) > 500) this._tell();
  };
  function dotq(a, b) { return a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]; }
  PhoneCam.prototype._tell = function () {
    this._told = performance.now(); if (!this.ctl || this.ctl.readyState !== 'open') return;
    var b = this.stage.film.L.beatAt(this.stage.time), who = b && this.stage.doc.actor(b.who), r = this.range();
    this.ctl.send(JSON.stringify({ phase: this.phase, short: !!this.short, count: Math.ceil(this.count || 0), line: b ? (who ? who.name + ': ' : '') + (b.text || '') : '', done: clamp((this.stage.time - r[0].start) / Math.max(0.1, r[1] - r[0].start), 0, 1), title: this.stage.doc.d.title }));
  };
  PhoneCam.prototype._viewfinder = function () {
    if (!this.view) return; var now = performance.now(); if (now - (this._vf || 0) < 48) return; this._vf = now;
    var st = this.stage, cv = st.canvas, fr = st._frameRect(st.el.clientWidth, st.el.clientHeight), k = cv.width / Math.max(1, st.el.clientWidth), w = Math.round(fr.w >= fr.h ? 640 : 640 * fr.w / fr.h), h = Math.round(w * fr.h / fr.w);
    if (this.view.width !== w || this.view.height !== h) { this.view.width = w; this.view.height = h; }
    this.view.getContext('2d').drawImage(cv, fr.x * k, fr.y * k, fr.w * k, fr.h * k, 0, 0, w, h);
  };
  PhoneCam.prototype.action = function () { if (this.phase === 'review') this.again(); if (this.phase !== 'ready' || !this.on) return; this.stage.pause(); this.stage.seek(this.range()[0].start); this.phase = 'countdown'; this.count = 3; this.short = false; this._say(); this._tell(); };
  PhoneCam.prototype.cut = function () {
    if (this.phase === 'countdown') { this.phase = 'ready'; this._say(); this._tell(); return; }
    if (this.phase === 'rec') this.finish();
  };
  PhoneCam.prototype.finish = function () {
    var st = this.stage, L = st.film.L, t1 = Math.min(st.time, this.range()[1]), t0 = this.t0, n = this.frames.length / 8;
    st.pause();
    // only beats the camera covered (a short tail may be missing: it holds the last frame)
    var clips = L.beats.filter(function (b, i) { var e = i + 1 < L.beats.length ? L.beats[i + 1].start : L.total; return b.start >= t0 - 0.01 && b.start < t1 - 0.2 && (e <= t1 + 0.4 || t1 - b.start > 0.6 * (e - b.start)); })
      .map(function (b, i2, all) { return { beat: b.id, off: Math.round((b.start - t0) * 1000) / 1000, dur: Math.round(b.dur * 1000) / 1000, line: false }; });
    if (!clips.length || n < 10) { this.phase = 'ready'; this.short = true; this._say(); this._tell(); return; }
    this.pass = { uid: VT.uid('t'), actor: 'cam', source: 'phone', clips: clips, dur: Math.round((t1 - t0) * 1000) / 1000, motion: { fps: FPS, n: n, k: 8, f: Float32Array.from(this.frames), m: '' }, audio: null, face: null, mic: false };
    this.prev = JSON.stringify(st.doc.d.sel); var self = this;
    st.takes.add({ uid: this.pass.uid, actor: 'cam', clips: clips, motion: this.pass.motion, source: 'phone', temp: true });
    clips.forEach(function (c) { st.doc.d.sel[c.beat + '|cam'] = self.pass.uid; });
    this.phase = 'review'; st.refresh(); st.seek(t0); st.play(); this._say(); this._tell();
  };
  PhoneCam.prototype.keep = function () {
    if (this.phase !== 'review' || !this.pass) return null;
    var p = this.pass; this.stage.takes.map[p.uid].temp = false; this.pass = null; this.phase = 'ready'; this.stage.pause();
    this.stage.doc.emit('sel'); if (this.o.onPass) this.o.onPass(p); this.stand(); this._say(); this._tell(); return p;
  };
  PhoneCam.prototype.again = function () {
    if (this.phase !== 'review' || !this.pass) return;
    this.stage.doc.d.sel = JSON.parse(this.prev); this.stage.takes.remove(this.pass.uid); this.pass = null; this.phase = 'ready'; this.stage.pause(); this.stage.refresh(); this.stand(); this._say(); this._tell();
  };
  PhoneCam.prototype.close = function (quiet) {
    if (this.phase === 'review') this.again(); if (this.phase !== 'ready') { this.stage.pause(); this.phase = 'ready'; }
    this.detach(); if (this.pc) { try { this.pc.close(); } catch (e) {} } this.pc = this.ch = this.ctl = null;
    if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); }); this.stream = this.view = null;
    this.state = 'idle'; if (!quiet) this._say();
  };

  /* ------------------------------------------------------------------ the phone */
  function el(tag, cls, text, label) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (label) e.setAttribute('aria-label', label); if (tag === 'button') e.type = 'button'; return e; }
  function PhoneShooter(host, o) {
    var self = this; this.o = o || {}; this.host = host; this.state = 'waiting'; this.phase = 'ready'; this.drag = { yaw: 0, pitch: 0 }; this.move = [0, 0, 0]; this.z = 0;
    host.classList.add('vtp'); host.innerHTML = '';
    var v = this.video = el('video', 'vtp-view'); v.muted = true; v.playsInline = true; v.autoplay = true; v.setAttribute('aria-label', 'What the film camera sees'); host.appendChild(v);
    this.cap = el('p', 'vtp-line', ''); this.big = el('div', 'vtp-count', ''); host.appendChild(this.big);
    this.start = el('button', 'vtp-start', 'Turn on the motion sensors'); host.appendChild(this.start); this.start.onclick = function () { self.sensors(); };
    var bar = this.bar = el('div', 'vtp-bar'); host.appendChild(this.cap); host.appendChild(bar);
    var pad = this.pad = el('div', 'vtp-pad', '', 'Walk the camera: drag in any direction'); pad.setAttribute('role', 'application'); var knob = el('i', 'vtp-knob'); pad.appendChild(knob); bar.appendChild(pad);
    var mid = el('div', 'vtp-mid'); bar.appendChild(mid);
    this.go = el('button', 'vtp-go', 'Action'); mid.appendChild(this.go); this.keepB = el('button', 'vtp-keep', 'Keep it'); mid.appendChild(this.keepB);
    this.centerB = el('button', 'vtp-center', 'Look here'); mid.appendChild(this.centerB);
    var side = el('div', 'vtp-side'); bar.appendChild(side);
    function hold(label, aria, on, off) { var b = el('button', 'vtp-hold', label, aria); b.onpointerdown = function (e) { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} on(); self.send(); }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = function () { off(); self.send(); };
      b.onkeydown = function (e) { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); on(); self.send(); } }; b.onkeyup = function (e) { if (e.key === ' ' || e.key === 'Enter') { off(); self.send(); } }; side.appendChild(b); }
    hold('Up', 'Camera up', function () { self.move[2] = 1; }, function () { self.move[2] = 0; }); hold('In', 'Zoom in', function () { self.z = -1; }, function () { self.z = 0; });
    hold('Down', 'Camera down', function () { self.move[2] = -1; }, function () { self.move[2] = 0; }); hold('Out', 'Zoom out', function () { self.z = 1; }, function () { self.z = 0; });
    this.go.onclick = function () { self.act(self.phase === 'rec' || self.phase === 'countdown' ? 'cut' : self.phase === 'review' ? 'again' : 'action'); };
    this.keepB.onclick = function () { self.act('keep'); }; this.centerB.onclick = function () { self.drag = { yaw: 0, pitch: 0 }; self.act('center'); };
    var pid = null; pad.onpointerdown = function (e) { pid = e.pointerId; try { pad.setPointerCapture(pid); } catch (x) {} mv(e); }; pad.onpointermove = function (e) { if (pid === e.pointerId) mv(e); };
    pad.onpointerup = pad.onpointercancel = function () { pid = null; self.move[0] = self.move[1] = 0; knob.style.transform = ''; self.send(); };
    function mv(e) { var r = pad.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), y = clamp((e.clientY - r.top) / r.height * 2 - 1, -1, 1); if (Math.hypot(x, y) < 0.14) x = y = 0; self.move[0] = x; self.move[1] = -y; knob.style.transform = 'translate(' + x * 34 + 'px,' + y * 34 + 'px)'; self.send(); }
    // without sensors (a computer, a refused permission): drag the picture to turn
    var last = null; v.onpointerdown = function (e) { last = [e.clientX, e.clientY]; try { v.setPointerCapture(e.pointerId); } catch (x) {} };
    v.onpointermove = function (e) { if (!last || self.live) return; self.drag.yaw += (e.clientX - last[0]) * 0.18; self.drag.pitch = clamp(self.drag.pitch + (e.clientY - last[1]) * 0.18, -70, 70); last = [e.clientX, e.clientY]; self.q = VT.quatYXZ(self.drag.pitch, self.drag.yaw, 0); self.send(); };
    v.onpointerup = v.onpointercancel = function () { last = null; };
    this.onOri = function (e) {
      if (e.alpha == null && e.beta == null) return;
      var a = window.screen && screen.orientation && screen.orientation.angle != null ? screen.orientation.angle : window.orientation || 0;
      if (!self.live) { self.live = true; self.start.hidden = true; self._say(); }
      self.q = VT.phoneQ(e.alpha, e.beta, e.gamma, a); self.send(true);
    };
    this.paint();
  }
  VT.PhoneShooter = PhoneShooter;
  PhoneShooter.prototype._say = function () { this.paint(); if (this.o.onState) this.o.onState({ state: this.state, phase: this.phase, sensors: !!this.live, denied: !!this.denied }); };
  // iPhones ask first, and only from a tap
  PhoneShooter.prototype.sensors = function () {
    var self = this, D = window.DeviceOrientationEvent;
    function listen() { window.addEventListener('deviceorientation', self.onOri); setTimeout(function () { if (!self.live) { self.denied = self.denied || 'none'; self._say(); } }, 1500); }
    if (!D) { this.denied = 'none'; this._say(); return Promise.resolve(false); }
    if (!D.requestPermission) { listen(); return Promise.resolve(true); }
    return D.requestPermission().then(function (r) { if (r === 'granted') { self.denied = null; listen(); return true; } self.denied = 'refused'; self._say(); return false; }).catch(function () { self.denied = 'refused'; self._say(); return false; });
  };
  PhoneShooter.prototype.send = function (quick) {
    var now = performance.now(); if (quick && now - (this._sent || 0) < 28) return; this._sent = now;
    var d = { m: this.move, z: this.z, s: this.live ? 1 : 0 }; if (this.q) d.q = this.q.map(function (x) { return Math.round(x * 1e5) / 1e5; });
    var ch = quick ? this.ch : this.ctl; if (ch && ch.readyState === 'open') ch.send(JSON.stringify(d));
  };
  PhoneShooter.prototype.act = function (a) { this.send(); if (this.ctl && this.ctl.readyState === 'open') this.ctl.send(JSON.stringify({ act: a })); };
  PhoneShooter.prototype.paint = function () {
    var ok = this.state === 'live', ph = this.phase;
    this.host.dataset.phase = ph; this.host.dataset.state = this.state;
    this.go.textContent = ph === 'rec' || ph === 'countdown' ? 'Cut' : ph === 'review' ? 'Again' : 'Action'; this.go.disabled = !ok; this.keepB.hidden = ph !== 'review'; this.centerB.hidden = ph === 'review';
    this.big.textContent = ph === 'countdown' && this.count ? this.count : '';
    this.start.hidden = !!this.live || !!this.denied;
    this.cap.textContent = !ok ? (this.state === 'ended' ? 'The computer hung up. Press "Film it with my phone" there again.' : 'Waiting for your computer...') : ph === 'review' ? 'That was your move. Keep it?' : this.denied === 'refused' ? 'No motion sensors: drag the picture to turn. To allow them, reload the page and tap Allow.' : this.denied ? 'This device has no motion sensors: drag the picture to turn.' : this.short && ph === 'ready' ? 'Too short: film a line to its end.' : this.line || 'Point the phone, press Action.';
  };
  PhoneShooter.prototype.answer = function (sdp) {
    var self = this; this.hang(); if (!window.RTCPeerConnection) return Promise.reject(new Error('This browser can\'t connect to the computer.'));
    var pc = this.pc = new RTCPeerConnection({ iceServers: VT.LIVE_ICE });
    pc.ontrack = function (e) { self.video.srcObject = e.streams[0] || new MediaStream([e.track]); var p = self.video.play(); if (p && p.catch) p.catch(function () {}); };
    pc.ondatachannel = function (e) {
      if (e.channel.label === 'cam') { self.ch = e.channel; return; }
      self.ctl = e.channel; e.channel.onmessage = function (m) { try { var d = JSON.parse(m.data); } catch (x) { return; } self.phase = d.phase; self.count = d.count; self.line = d.line; self.short = d.short; self.paint(); };
    };
    pc.onconnectionstatechange = function () { if (pc !== self.pc) return; var s = pc.connectionState; self.state = s === 'connected' ? 'live' : s === 'failed' || s === 'closed' || s === 'disconnected' ? 'ended' : 'connecting'; self._say(); };
    return pc.setRemoteDescription({ type: 'offer', sdp: sdp }).then(function () { return pc.createAnswer(); }).then(function (d) { return pc.setLocalDescription(d); }).then(function () { return VT.rtcGathered(pc, 3000); }).then(function () { return pc.localDescription.sdp; });
  };
  PhoneShooter.prototype.hang = function () { if (this.pc) { try { this.pc.close(); } catch (e) {} } this.pc = this.ch = this.ctl = null; };
  PhoneShooter.prototype.close = function () { window.removeEventListener('deviceorientation', this.onOri); this.hang(); this.host.innerHTML = ''; };
})();
