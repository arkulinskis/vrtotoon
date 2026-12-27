/* vt-check.js: does this device work? A guided check, run on the device itself.

   var c = new VT.DeviceCheck(el, {onState(json), onDone(json)});  c.quick();  c.enter();  c.leave();  c.close()
     quick()   what any browser can show without a headset: 3D and its frame rate, sound, microphone, saving, motion sensors
     enter()   in a headset: goes into VR and leads through head, controllers, hands + pinch, frame rate, sound, recording, saving
   result = {device, browser, kind: 'headset' | 'phone' | 'computer', tests: {webxr, head, controllers, hands, rate, sound, mic, record, save, motion: 'ok' | 'no' | 'skip'}, fps, notes}
   Only what was seen is 'ok'; a step that ran out of time is 'skip', and says so. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var T = window.THREE;
  VT.CHECKS = [
    { id: 'webxr', label: 'VR in this browser' }, { id: 'head', label: 'Head tracking' }, { id: 'controllers', label: 'Controllers' }, { id: 'hands', label: 'Hand tracking' },
    { id: 'rate', label: 'Smooth picture' }, { id: 'sound', label: 'Sound' }, { id: 'mic', label: 'Microphone' }, { id: 'record', label: 'Recording a move' }, { id: 'save', label: 'Saving on the device' }, { id: 'motion', label: 'Motion sensors' }
  ];
  VT.deviceName = function (ua) {
    ua = ua || navigator.userAgent;
    var m = /Quest\s?(3S|3|2|Pro)/i.exec(ua); if (m) return 'Meta Quest ' + (m[1].toLowerCase() === 'pro' ? 'Pro' : m[1].toUpperCase());
    if (/OculusBrowser|Quest/i.test(ua)) return 'Meta Quest'; if (/Pico/i.test(ua)) return 'Pico 4';
    if (/Vision/i.test(ua)) return 'Apple Vision Pro'; if (/iPhone/i.test(ua)) return 'iPhone'; if (/iPad/i.test(ua)) return 'iPad';
    if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android phone' : 'Android tablet'; return 'Computer';
  };
  VT.browserName = function (ua) {
    ua = ua || navigator.userAgent; var m;
    if ((m = /OculusBrowser\/(\d+)/.exec(ua))) return 'Meta Quest Browser ' + m[1]; if ((m = /PicoBrowser\/(\d+)/i.exec(ua))) return 'Pico Browser ' + m[1];
    if ((m = /Edg\/(\d+)/.exec(ua))) return 'Edge ' + m[1]; if ((m = /Firefox\/(\d+)/.exec(ua))) return 'Firefox ' + m[1]; if ((m = /Chrome\/(\d+)/.exec(ua))) return 'Chrome ' + m[1]; if ((m = /Version\/(\d+).*Safari/.exec(ua))) return 'Safari ' + m[1];
    return 'Another browser';
  };
  function kindOf(name) { return /Quest|Pico|Vision/.test(name) ? 'headset' : /phone|tablet|iPad/i.test(name) ? 'phone' : 'computer'; }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function Check(el, o) {
    this.el = el; this.o = o || {}; var d = VT.deviceName();
    this.r = { device: d, browser: VT.browserName(), kind: kindOf(d), tests: {}, fps: 0, notes: '' };
    this.busy = false; this.say = ''; this.vr = false;
    var self = this;
    this.ready = (navigator.xr ? navigator.xr.isSessionSupported('immersive-vr').catch(function () { return false; }) : Promise.resolve(false)).then(function (ok) { self.vr = !!ok; self.r.tests.webxr = ok ? 'ok' : 'no'; if (ok && self.r.kind === 'computer') self.r.kind = 'headset'; self._emit(); return ok; });
  }
  VT.DeviceCheck = Check;
  Check.prototype._emit = function () { if (this.o.onState) this.o.onState(JSON.stringify(this.info())); };
  Check.prototype.info = function () { return { result: this.r, busy: this.busy, say: this.say, vr: this.vr, step: this.step || '', rows: VT.CHECKS.map(function (c) { return { id: c.id, label: c.label, state: this.r.tests[c.id] || '' }; }, this) }; };
  Check.prototype._set = function (id, ok) { this.r.tests[id] = ok === true ? 'ok' : ok === false ? 'no' : 'skip'; this._emit(); };

  // ---- the parts that need no headset
  Check.prototype.saveTest = function () {
    var key = 'check-' + Date.now(), data = new Float32Array(31 * 60); for (var i = 0; i < data.length; i++) data[i] = Math.sin(i);
    return VT.keep(key, data).then(function () { return VT.kept(key); }).then(function (x) { return VT.unkeep(key).then(function () { return !!x && x.length === data.length && Math.abs(x[77] - data[77]) < 1e-6; }); }).catch(function () { return false; });
  };
  // a soft two-note chime, heard again through the sound engine itself (that it plays; whether you hear it, only you can say)
  Check.prototype.soundTest = function () {
    var ctx = VT.audioCtx(), an = ctx.createAnalyser(), g = ctx.createGain(); g.gain.value = 0.16; g.connect(an); an.connect(ctx.destination);
    [523, 784].forEach(function (f, i) { var o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(ctx.currentTime + i * 0.22); o.stop(ctx.currentTime + i * 0.22 + 0.3); });
    var buf = new Float32Array(1024), peak = 0, n = 0;
    return new Promise(function (res) { (function look() { an.getFloatTimeDomainData(buf); for (var i = 0; i < 1024; i++) peak = Math.max(peak, Math.abs(buf[i])); if (n++ < 12) setTimeout(look, 50); else res(ctx.state === 'running' && peak > 0.02); })(); });
  };
  Check.prototype.micTest = function () {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return Promise.resolve(false);
    var self = this;
    return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      var ctx = VT.audioCtx(), an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an);
      var buf = new Float32Array(1024), peak = 0, chunks = [], rec = new MediaRecorder(s), stop = new Promise(function (r) { rec.onstop = r; }), t0 = performance.now();
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); }; rec.start(200);
      return new Promise(function (res) { (function look() { an.getFloatTimeDomainData(buf); for (var i = 0; i < 1024; i++) peak = Math.max(peak, Math.abs(buf[i])); if (performance.now() - t0 < 1800) setTimeout(look, 40); else res(); })(); })
        .then(function () { rec.stop(); return stop; }).then(function () { s.getTracks().forEach(function (t) { t.stop(); }); var size = chunks.reduce(function (n, c) { return n + c.size; }, 0); if (peak < 0.004) self.r.notes = 'The microphone was on, but heard nothing.'; return size > 500 && peak >= 0.004; });
    }).catch(function () { return false; });
  };
  Check.prototype.motionTest = function () {
    if (!window.DeviceOrientationEvent) return Promise.resolve(false);
    var ask = DeviceOrientationEvent.requestPermission ? DeviceOrientationEvent.requestPermission().then(function (r) { return r === 'granted'; }).catch(function () { return false; }) : Promise.resolve(true);
    return ask.then(function (ok) { if (!ok) return false; return new Promise(function (res) { var n = 0, f = function (e) { if (e.beta != null && ++n > 4) { window.removeEventListener('deviceorientation', f); res(true); } }; window.addEventListener('deviceorientation', f); setTimeout(function () { window.removeEventListener('deviceorientation', f); res(n > 4); }, 2500); }); });
  };
  Check.prototype.rateTest = function () {  // a real scene of this app, two seconds
    var box = document.createElement('div'); box.className = 'vtk-view'; this.el.appendChild(box);
    var doc = VT.newDoc('Check', 'meet'), st = new VT.Stage(box, { mode: 'hero', doc: doc, muted: true, loop: true, autoplay: true, maxDpr: 1.5 });
    if (st.dead) { box.remove(); return Promise.resolve(0); }
    return wait(700).then(function () { return new Promise(function (res) { var n = 0, t0 = performance.now(); (function f() { n++; var d = performance.now() - t0; if (d < 2000) requestAnimationFrame(f); else res(n / d * 1000); })(); }); }).then(function (fps) { st.destroy(); box.remove(); return fps; });
  };
  Check.prototype.quick = function () {
    if (this.busy) return Promise.resolve(null);
    var self = this, motion = this.r.kind === 'phone' ? this.motionTest() : Promise.resolve(null);  // the iPhone question only works straight from the tap
    VT.audioCtx(); this.busy = true; this.say = 'Playing a little sound...'; this._emit();
    return this.soundTest().then(function (ok) { self._set('sound', ok); self.say = 'Say something out loud...'; self._emit(); return self.micTest(); })
      .then(function (ok) { self._set('mic', ok); self.say = 'Saving and reading back...'; self._emit(); return self.saveTest(); })
      .then(function (ok) { self._set('save', ok); self.say = 'Drawing a scene...'; self._emit(); return self.rateTest(); })
      .then(function (fps) { self.r.fps = Math.round(fps); self._set('rate', fps >= 27); return motion; })
      .then(function (m) { if (m != null) self._set('motion', m); self.busy = false; self.say = 'Done.'; self._emit(); if (self.o.onDone) self.o.onDone(JSON.stringify(self.r)); return self.r; })
      .catch(function (e) { console.warn('check', e); self.busy = false; self.say = 'The check stopped: ' + (e && e.message || e); self._emit(); return null; });
  };

  /* ---- in the headset: a dim room, one panel, one thing to do at a time. A step passes by itself; the panel says what it saw. */
  Check.prototype.enter = function () {
    var self = this; if (this.busy || !navigator.xr || !T) return Promise.resolve(false);
    this.busy = true; this.say = 'Look inside the headset: the check runs there.'; this._emit(); VT.audioCtx();
    // the microphone question must be answered before VR hides the page
    var mic = navigator.mediaDevices && navigator.mediaDevices.getUserMedia ? navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); }).catch(function () {}) : Promise.resolve();
    return navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] }).then(function (s) { return mic.then(function () { return self._run(s); }); })
      .catch(function (e) { console.warn('check', e); self._clean(); self.busy = false; self.say = 'VR did not start: ' + (e && e.message || e); self._emit(); return false; });
  };
  Check.prototype._run = function (session) {
    var self = this, r = this.gl = new T.WebGLRenderer({ antialias: true }), scene = new T.Scene(); this.session = session;
    r.setSize(320, 200); r.outputColorSpace = T.SRGBColorSpace; r.xr.enabled = true; r.xr.setReferenceSpaceType('local-floor'); r.domElement.className = 'vtk-gl'; this.el.appendChild(r.domElement);
    scene.background = new T.Color('#2a1d22'); scene.add(new T.HemisphereLight('#fff1dc', '#40303a', 2)); var sun = new T.DirectionalLight('#fff', 1.4); sun.position.set(1, 3, 2); scene.add(sun);
    var fl = new T.Mesh(new T.CircleGeometry(5, 48), new T.MeshStandardMaterial({ color: '#5a3a42' })); fl.rotation.x = -Math.PI / 2; scene.add(fl);
    var toon = VT.buildActor(VT.CAST[0]); toon.root.position.set(1.15, 0, -1.9); toon.root.rotation.y = -0.45; scene.add(toon.root);
    var cv = document.createElement('canvas'); cv.width = 1024; cv.height = 560; var tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    var panel = new T.Mesh(new T.PlaneGeometry(1.5, 0.82), new T.MeshBasicMaterial({ map: tex, toneMapped: false })); scene.add(panel);
    var cam = new T.PerspectiveCamera(70, 1.6, 0.05, 50), balls = [0, 1].map(function (i) { var m = new T.Mesh(new T.SphereGeometry(0.03, 16, 12), new T.MeshStandardMaterial({ color: i ? '#7ff9ff' : '#ffd166' })); m.visible = false; scene.add(m); return m; });
    var S = { yaw0: null, yawMin: 0, yawMax: 0, h: 0, frames: 0, trig: {}, moved: {}, last: {}, joints: {}, pinch: false, move: [], t: performance.now(), rt: [] };
    this.S = S;
    var ctl = [0, 1].map(function (i) { return { c: r.xr.getController(i), h: r.xr.getHand(i), g: r.xr.getControllerGrip(i), src: null }; });
    ctl.forEach(function (x) { x.on = function (e) { x.src = e.data; }; x.offf = function () { x.src = null; }; x.sel = function () { S.select = true; if (x.src && x.src.hand) S.pinch = true; else if (x.src) S.trig[x.src.handedness] = true; }; x.c.addEventListener('connected', x.on); x.c.addEventListener('disconnected', x.offf); x.c.addEventListener('selectstart', x.sel); scene.add(x.c); scene.add(x.h); scene.add(x.g); });
    this._ctl = ctl;
    session.addEventListener('end', function () { self.session = null; if (self.busy) self._finish('You left VR before the end.'); });
    var ask = { title: 'Welcome', text: 'Look around a little.', left: '', done: [] };
    function paint() {
      var c = cv.getContext('2d'); c.fillStyle = '#17090d'; c.fillRect(0, 0, 1024, 560); c.strokeStyle = '#e8b54a'; c.lineWidth = 8; c.strokeRect(6, 6, 1012, 548);
      c.fillStyle = '#f0c060'; c.font = '400 76px "Bebas Neue", Impact, sans-serif'; c.fillText(ask.title, 48, 104); c.fillStyle = '#fff8ec'; c.font = '600 42px "DM Sans", sans-serif';
      var y = 176, ln = ''; ask.text.split(' ').forEach(function (w) { if (c.measureText(ln + w).width > 920) { c.fillText(ln, 48, y); y += 54; ln = ''; } ln += w + ' '; }); c.fillText(ln, 48, y);
      c.fillStyle = '#d8cbbd'; c.font = '500 32px "DM Sans", sans-serif'; c.fillText(ask.left, 48, 400);
      c.font = '600 30px "DM Sans", sans-serif'; var x = 48, yy = 460; ask.done.forEach(function (d) { var t = (d[1] === 'ok' ? '✓ ' : d[1] === 'no' ? '✗ ' : '– ') + d[0], w = c.measureText(t).width + 28; if (x + w > 990) { x = 48; yy += 44; } c.fillStyle = d[1] === 'ok' ? '#9be564' : d[1] === 'no' ? '#ff9a8a' : '#d8cbbd'; c.fillText(t, x, yy); x += w; });
      tex.needsUpdate = true;
    }
    function world() { var v = new T.Vector3(), q = new T.Quaternion(), xc = r.xr.getCamera(); xc.updateMatrixWorld(true); xc.matrixWorld.decompose(v, q, new T.Vector3()); return { p: v, q: q }; }
    r.setAnimationLoop(function () {
      var now = performance.now(), w = world(), f = new T.Vector3(0, 0, -1).applyQuaternion(w.q), yaw = Math.atan2(-f.x, -f.z) * 180 / Math.PI; S.frames++; S.rt.push(now); if (S.rt.length > 600) S.rt.shift();
      if (w.p.lengthSq() > 1e-6) { S.h = w.p.y; if (S.yaw0 == null) S.yaw0 = yaw; var d = ((yaw - S.yaw0 + 540) % 360) - 180; S.yawMin = Math.min(S.yawMin, d); S.yawMax = Math.max(S.yawMax, d); }
      if (!S.placed && S.frames > 8) { S.placed = true; panel.position.set(w.p.x + f.x * 1.5, Math.max(0.9, w.p.y), w.p.z + f.z * 1.5); panel.lookAt(w.p); }
      ctl.forEach(function (x, i) {
        balls[i].visible = false; if (!x.src) return; var side = x.src.handedness, p = new T.Vector3();
        if (x.src.hand) { var j = x.h.joints, wr = j && j['wrist']; if (!wr || !wr.visible) return; wr.getWorldPosition(p); S.joints[side] = Object.keys(j).filter(function (n) { return j[n].visible; }).length; var a = j['thumb-tip'], b = j['index-finger-tip']; if (a && b && a.visible && b.visible && a.position.distanceTo(b.position) < 0.022) S.pinch = true; if (VT.fingerCurls) { var pos = {}; Object.keys(j).forEach(function (n) { if (j[n].visible) pos[n] = j[n].position.clone(); }); S.curls = VT.fingerCurls(pos) || S.curls; } }
        else { x.g.getWorldPosition(p); if (!S.last[side]) S.last[side] = p.clone(); S.moved[side] = (S.moved[side] || 0) + p.distanceTo(S.last[side]); S.last[side].copy(p); }
        balls[i].visible = true; balls[i].position.copy(p); if (S.rec && !i) S.move.push(p.x, p.y, p.z);
      });
      var pp = VT.proceduralPose(toon, { t: now / 1000, seed: 2 }); pp.face = VT.faceOf('happy'); pp.gaze = [0, 1.4, 2]; pp.time = now / 1000; toon.setPose(pp);
      r.render(scene, cam);
    });
    // one step: show it, watch until ok() or the time is up
    function step(id, title, text, secs, ok, begin) {
      self.step = id; ask.title = title; ask.text = text; if (begin) begin(); var end = performance.now() + secs * 1000; self.say = title; self._emit();
      return new Promise(function (res) { (function look() { if (!self.session) { res(null); return; } var v = ok(), left = Math.ceil((end - performance.now()) / 1000); ask.left = v ? 'Got it.' : left + ' s'; paint(); if (v || left <= 0) { setTimeout(function () { res(!!v); }, v ? 650 : 0); return; } setTimeout(look, 120); })(); })
        .then(function (v) { if (v == null) return; var st = v ? 'ok' : 'skip'; self.r.tests[id] = st; ask.done.push([VT.CHECKS.filter(function (c) { return c.id === id; })[0].label, st]); self._emit(); });
    }
    var fast = (window.VT_TEST && VT_TEST.checkSecs) || 0, sec = function (n) { return fast || n; };
    return r.xr.setSession(session).then(function () { return step('head', 'Look around', 'Turn your head to the left, then to the right.', sec(20), function () { return S.yawMax - S.yawMin > 45 && S.h > 0.3; }); })
      .then(function () { return step('controllers', 'Controllers', 'Pick up both controllers, wave them, and pull both triggers. No controllers? Just wait.', sec(25), function () { return ['left', 'right'].every(function (s) { return S.trig[s] && S.moved[s] > 0.25; }); }); })
      .then(function () { return step('hands', 'Your bare hands', 'Put the controllers down, hold both hands up, and pinch thumb and finger together.', sec(30), function () { return S.joints.left >= 20 && S.joints.right >= 20 && S.pinch && !!S.curls; }, function () { S.pinch = false; }); })
      .then(function () { return step('sound', 'Sound', 'Did you hear a chime? Pinch or pull a trigger if you did.', sec(12), function () { return S.select; }, function () { S.select = false; self.soundTest(); }); })
      .then(function () { var got = null; return step('mic', 'Microphone', 'Say your name out loud.', sec(8), function () { return got === true; }, function () { self.micTest().then(function (v) { got = v; }); }); })
      .then(function () { return step('record', 'Record a move', 'Draw a big circle in the air.', sec(10), function () { var m = S.move, lo = [9, 9, 9], hi = [-9, -9, -9]; for (var i = 0; i < m.length; i += 3) for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m[i + k]); hi[k] = Math.max(hi[k], m[i + k]); } return m.length > 90 && hi[1] - lo[1] > 0.2; }, function () { S.rec = true; S.move = []; }); })
      .then(function () { if (!self.session) return; S.rec = false; var ok = null; return step('save', 'Saving', 'Keeping your move on this device...', sec(6), function () { return ok; }, function () { self.saveTest().then(function (v) { ok = v; }); }); })
      .then(function () {
        if (!self.session) return; var a = S.rt, d = []; for (var i = 1; i < a.length; i++) d.push(a[i] - a[i - 1]); d.sort(function (x, y) { return x - y; });
        var mid = d[Math.floor(d.length / 2)] || 99, slow = d[Math.floor(d.length * 0.95)] || 99; self.r.fps = Math.round(1000 / mid); self.r.tests.rate = mid < 15.5 && slow < 30 ? 'ok' : 'no';
        self._finish('That was everything.'); var s = self.session; if (s) return s.end();
      }).then(function () { return true; });
  };
  Check.prototype._clean = function () {
    (this._ctl || []).forEach(function (x) { x.c.removeEventListener('connected', x.on); x.c.removeEventListener('disconnected', x.offf); x.c.removeEventListener('selectstart', x.sel); }); this._ctl = null;
    if (this.gl) { var g = this.gl; this.gl = null; setTimeout(function () { g.setAnimationLoop(null); g.dispose(); if (g.domElement.parentNode) g.domElement.remove(); }, 400); }
  };
  Check.prototype._finish = function (msg) {
    if (!this.busy) return; this.busy = false; this.step = ''; var t = this.r.tests; ['head', 'controllers', 'hands', 'sound', 'mic', 'record', 'save'].forEach(function (k) { if (!t[k]) t[k] = 'skip'; });
    this.say = msg; this._clean(); this._emit(); if (this.o.onDone) this.o.onDone(JSON.stringify(this.r));
  };
  Check.prototype.leave = function () { if (this.session) this.session.end(); };
  Check.prototype.close = function () { this.busy = false; if (this.session) { try { this.session.end(); } catch (e) {} } this._clean(); this.el.innerHTML = ''; };
})();
