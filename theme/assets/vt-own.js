/* vt-own.js: things that stay on this device: your own VRM characters, and the screen test you shot before signing up.

   VT.keep(key, value) / VT.kept(key) / VT.unkeep(key)   a small IndexedDB store (Blobs and typed arrays allowed); promises
   VT.own.add(file)      reads and checks a .vrm (or .glb with VRM data) -> Promise<{id, name, author, notes [str], tris}>
                         and keeps it on this device. id = the file's fingerprint, so the same file added on another
                         computer belongs to the same character. Nothing is uploaded.
   VT.own.has(id), VT.own.list(), VT.own.remove(id), VT.own.ready (promise: the list is known)
   VT.own.plain(stage, on)   the stand-in toons instead of the models (3D exports: a model's own licence and materials
                         don't travel through them)
   A character definition with vrm: {id, name} is an ordinary toon (so films work everywhere and hold no stranger's file)
   that puts the model on where its file is present: the toon's rig is copied onto the model's humanoid bones every frame
   (VT.Vrm.follow), its face onto the model's expressions. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {}, T = window.THREE;
  if (!T || !VT.Actor) return;
  var LIB_V = '158-2.1.0', MAX_MB = 60, MAX_TRIS = 400000;

  /* ------------------------------------------------------------------ the store */
  var _db = null;
  function db() {
    if (_db) return _db;
    _db = new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('This browser keeps no files (private window?).')); return; }
      var q = indexedDB.open('vrtotoon', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('kv'); };
      q.onsuccess = function () { res(q.result); };
      q.onerror = function () { rej(new Error('This browser keeps no files (private window?).')); };
    });
    _db.catch(function () { _db = null; });
    return _db;
  }
  function tx(mode, f) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction('kv', mode), q = f(t.objectStore('kv'));
        t.oncomplete = function () { res(q && q.result); };
        t.onerror = t.onabort = function () { rej(new Error(t.error && t.error.name === 'QuotaExceededError' ? 'There is no room left in this browser for that file.' : 'This browser could not keep the file.')); };
      });
    });
  }
  VT.keep = function (k, v) { return tx('readwrite', function (s) { return s.put(v, k); }).then(function () { return true; }); };
  VT.kept = function (k) { return tx('readonly', function (s) { return s.get(k); }); };
  VT.unkeep = function (k) { return tx('readwrite', function (s) { return s.delete(k); }).then(function () { return true; }); };

  /* ------------------------------------------------------------------ the library of models */
  var own = VT.own = { index: {}, max: MAX_MB }, bufs = {}, lib = null;
  own.ready = VT.kept('vrm-index').then(function (x) { own.index = x || {}; }).catch(function () {});
  own.has = function (id) { return !!own.index[id]; };
  own.list = function () { return Object.keys(own.index).map(function (k) { return own.index[k]; }); };
  own.thumb = function (id) { return own.index[id] && own.index[id].thumb || ''; };
  own.remove = function (id) {
    delete own.index[id]; delete bufs[id];
    return VT.unkeep('vrm-' + id).then(function () { return VT.keep('vrm-index', own.index); });
  };
  function loadLib() {
    if (window.VT_VRMLIB) return Promise.resolve(window.VT_VRMLIB);
    if (lib) return lib;
    lib = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = (VT.THEME || '_/theme/') + 'vt-vrmlib.min.js?v=' + LIB_V;
      s.onload = function () { window.VT_VRMLIB ? res(window.VT_VRMLIB) : rej(new Error('The model reader did not start.')); };
      s.onerror = function () { lib = null; rej(new Error('The model reader could not be loaded. Check your connection.')); };
      document.head.appendChild(s);
    });
    return lib;
  }
  // a stranger's file: look at its table of contents before any loader touches it
  function inspect(buf) {
    var v = new DataView(buf), bad = new Error('This is not a VRM character. Export a .vrm from VRoid Studio, Blender or Unity.');
    if (buf.byteLength < 40 || v.getUint32(0, true) !== 0x46546C67 || v.getUint32(4, true) !== 2) throw bad;
    if (v.getUint32(8, true) > buf.byteLength) throw new Error('This file is cut off: the copy or the download did not finish. Get it again.');
    var n = v.getUint32(12, true), j;
    if (n > buf.byteLength - 20 || v.getUint32(16, true) !== 0x4E4F534A) throw new Error('This file is damaged: its contents list is cut off.');
    try { j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))); } catch (e) { throw new Error('This file is damaged: its contents list cannot be read.'); }
    var x = j.extensions || {};
    if (!x.VRM && !x.VRMC_vrm) throw new Error('This 3D file has no VRM character in it. VRoid Studio (free) exports the right kind.');
    [].concat(j.buffers || [], j.images || []).forEach(function (o) {
      if (o.uri && !/^data:/.test(o.uri)) throw new Error('This model points to files outside itself. Export it again as one .vrm file.');
    });
    var tris = 0;
    (j.meshes || []).forEach(function (m) { (m.primitives || []).forEach(function (p) { var a = (j.accessors || [])[p.indices != null ? p.indices : (p.attributes || {}).POSITION]; tris += a ? a.count / 3 : 0; }); });
    if (tris > MAX_TRIS) throw new Error('This model has ' + Math.round(tris / 1000) + ' thousand triangles; the stage takes up to ' + MAX_TRIS / 1000 + ' thousand. Export a lighter version.');
    return { json: j, tris: Math.round(tris) };
  }
  function parse(buf) {
    return loadLib().then(function (L) {
      return new Promise(function (res, rej) {
        var gl = new L.GLTFLoader(); gl.register(function (p) { return new L.VRMLoaderPlugin(p); });
        gl.parse(buf.slice(0), '', function (g) {
          var vrm = g.userData.vrm;
          if (!vrm || !vrm.humanoid) { rej(new Error('The skeleton of this model could not be read.')); return; }
          L.VRMUtils.removeUnnecessaryVertices(vrm.scene); L.VRMUtils.removeUnnecessaryJoints(vrm.scene); L.VRMUtils.rotateVRM0(vrm);
          vrm.scene.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; } });
          res(vrm);
        }, function (e) { rej(new Error('This model could not be opened: ' + (e && e.message || e))); });
      });
    });
  }
  function notes(vrm) {  // what the model's own licence says, in plain words
    var m = vrm.meta || {}, out = [];
    if (m.metaVersion === '1' || m.authors) {
      if (m.avatarPermission && m.avatarPermission !== 'everyone') out.push(m.avatarPermission === 'onlyAuthor' ? 'Only its author may perform with it.' : 'Only people its author named may perform with it.');
      if (m.commercialUsage === 'personalNonProfit') out.push('Not for commercial use.');
      if (m.creditNotation !== 'unnecessary') out.push('Its author asks to be credited.');
    } else {
      if (m.allowedUserName && m.allowedUserName !== 'Everyone') out.push(m.allowedUserName === 'OnlyAuthor' ? 'Only its author may perform with it.' : 'Only people its author named may perform with it.');
      if (m.commercialUssageName === 'Disallow') out.push('Not for commercial use.');
      if (/BY/.test(m.licenseName || '')) out.push('Its author asks to be credited.');
    }
    return out;
  }
  own.add = function (file) {
    if (!file) return Promise.reject(new Error('No file was chosen.'));
    if (file.size > MAX_MB * 1048576) return Promise.reject(new Error('That file is ' + Math.round(file.size / 1048576) + ' MB; the limit is ' + MAX_MB + ' MB.'));
    var buf, info, id;
    return file.arrayBuffer().then(function (b) {
      buf = b; info = inspect(b);
      return crypto.subtle.digest('SHA-256', b);
    }).then(function (h) {
      id = Array.from(new Uint8Array(h)).slice(0, 8).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      return parse(buf);
    }).then(function (vrm) {
      var m = vrm.meta || {}, need = ['hips', 'spine', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'rightUpperLeg'];
      var miss = need.filter(function (n) { return !vrm.humanoid.getNormalizedBoneNode(n); });
      if (miss.length) throw new Error('This model misses bones it needs to act: ' + miss.join(', ') + '.');
      var rec = { id: id, name: String(m.name || m.title || file.name.replace(/\.\w+$/, '')).replace(/_/g, ' ').slice(0, 40), author: String((m.authors || [m.author]).filter(Boolean).join(', ') || 'unknown').slice(0, 80),
        notes: notes(vrm), tris: info.tris, mb: Math.round(buf.byteLength / 104857.6) / 10 };
      rec.thumb = snapshot(vrm);
      window.VT_VRMLIB.VRMUtils.deepDispose(vrm.scene);
      bufs[id] = Promise.resolve(buf);
      return VT.keep('vrm-' + id, new Blob([buf])).then(function () { own.index[id] = rec; return VT.keep('vrm-index', own.index); }).then(function () { return rec; });
    });
  };
  function buffer(id) {
    if (!bufs[id]) bufs[id] = VT.kept('vrm-' + id).then(function (b) { return b ? b.arrayBuffer() : null; });
    return bufs[id];
  }
  function snapshot(vrm) {
    var cv = document.createElement('canvas'), r = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }), s = new T.Scene();
    try {
      r.setSize(256, 256, false);
      s.add(new T.HemisphereLight('#fff6e8', '#5b4a66', 1.6)); var k = new T.DirectionalLight('#fff', 1.9); k.position.set(1.2, 2, 2.5); s.add(k);
      s.add(vrm.scene); vrm.update(0); vrm.scene.updateMatrixWorld(true);
      var hp = new T.Vector3(); vrm.humanoid.getNormalizedBoneNode('head').getWorldPosition(hp);
      var c = new T.PerspectiveCamera(24, 1, 0.05, 20); c.position.set(0.1, hp.y + 0.1, 1.45); c.lookAt(0, hp.y + 0.05, 0);
      r.render(s, c); s.remove(vrm.scene);
      return cv.toDataURL('image/png');
    } finally { r.dispose(); try { r.forceContextLoss(); } catch (e) {} }
  }

  /* ------------------------------------------------------------------ the toon's acting on the model's bones */
  var V3 = T.Vector3, Q = T.Quaternion, D2R = Math.PI / 180;
  function basisQ(dir, hinge, dir0, hinge0) {  // the turn that takes the T-pose pair (dir0, hinge0) to (dir, hinge)
    function m(d, h) { var x = d.clone().normalize(), z = h.clone().sub(x.clone().multiplyScalar(h.dot(x))).normalize(); return new T.Matrix4().makeBasis(x, new V3().crossVectors(z, x), z); }
    return new Q().setFromRotationMatrix(m(dir, hinge).multiply(m(dir0, hinge0).transpose()));
  }
  function Vrm(actor, vrm) {
    this.a = actor; this.vrm = vrm; this.v0 = vrm.meta && vrm.meta.metaVersion === '0';
    var H = vrm.humanoid, hd = H.getNormalizedBoneNode('head');
    vrm.scene.updateMatrixWorld(true);
    var y = hd.getWorldPosition(new V3()).y + 0.07;
    this.k = actor.eyeY / Math.max(0.2, y);
    this.group = new T.Group(); this.group.name = 'own_model'; this.group.scale.setScalar(this.k); this.group.add(vrm.scene);
    actor.root.add(this.group);
    this.hip0 = H.getNormalizedBoneNode('hips').position.clone(); this.t = null;
    // the model's own arm lengths and head place (from the hips, at the toon's size), for hands that touch the face
    var at = function (n) { return H.getNormalizedBoneNode(n).getWorldPosition(new V3()); }, h0 = vrm.humanoid.getNormalizedBoneNode('hips').getWorldPosition(new V3()), k = this.k;
    this.arm = {};
    [['r', 'left'], ['l', 'right']].forEach(function (x) {
      var u = at(x[1] + 'UpperArm'), lo = at(x[1] + 'LowerArm'), ha = at(x[1] + 'Hand');
      this.arm[x[0]] = { s: u.clone().sub(h0).multiplyScalar(k), a: u.distanceTo(lo) * k, b: lo.distanceTo(ha) * k };
    }, this);
    this.headAt = at('head').sub(h0).multiplyScalar(k); this.headUp = 0.085 * k; this.headR = 0.105 * k;
  }
  VT.Vrm = Vrm;
  Vrm.prototype._set = function (name, q) {
    var n = this.vrm.humanoid.getNormalizedBoneNode(name); if (!n) return;
    if (this.v0) n.quaternion.set(-q.x, q.y, -q.z, q.w); else n.quaternion.copy(q);  // VRM 0 models are built facing the other way
  };
  /* a hand near the toon's face goes to the same place on the model's face: a toon's head is big and its arms are short, so
     the same arm angles would put a slim model's hand above its forehead. Bends (du, df) in the torso's space, by nearness. */
  Vrm.prototype._toFace = function (k, A, du, df) {
    var a = this.a, M = this.arm[k], up = new V3(0, 1, 0).applyQuaternion(a.neck.quaternion);
    var wrist = A.shoulder.clone().addScaledVector(du, A.a).addScaledVector(df, A.b), palm = wrist.clone().addScaledVector(df, 0.045 * a.def.build.h);
    var head = a.neck.position.clone().addScaledVector(up, a.headC), off = palm.clone().sub(head), w = VT.clamp((2.1 - off.length() / a.headR) / 0.7, 0, 1);
    if (w <= 0 || off.z < 0) return;
    w = w * w * (3 - 2 * w);
    var to = this.headAt.clone().addScaledVector(up, this.headUp).addScaledVector(off, this.headR * 1.15 / a.headR).addScaledVector(df, -0.075 * this.k);
    var d = to.sub(M.s), len = Math.max(0.05, Math.min(d.length(), (M.a + M.b) * 0.995)), dir = d.normalize();
    var pole = new V3(A.side * 0.5, -0.75, -0.55), perp = pole.sub(dir.clone().multiplyScalar(dir.dot(pole))).normalize();
    var ang = Math.acos(VT.clamp((M.a * M.a + len * len - M.b * M.b) / (2 * M.a * len), -1, 1));
    var el = dir.clone().multiplyScalar(Math.cos(ang) * M.a).addScaledVector(perp, Math.sin(ang) * M.a);
    var du2 = el.clone().normalize(), df2 = dir.multiplyScalar(len).sub(el).normalize();
    du.lerp(du2, w).normalize(); df.lerp(df2, w).normalize();
  };
  Vrm.prototype.follow = function (p) {
    var a = this.a, H = this.vrm.humanoid, self = this, inv = function (q) { return q.clone().invert(); };
    var hips = H.getNormalizedBoneNode('hips'), s = this.v0 ? -1 : 1, hp = a.hips.position;
    hips.position.set(this.hip0.x + s * hp.x / this.k, this.hip0.y + (hp.y - a.P.hipY) / this.k, this.hip0.z + s * hp.z / this.k);
    var tq = a.torso.quaternion.clone(), hq = tq.clone().multiply(a.neck.quaternion), one = new Q();
    // the back: the torso's lean shared by spine, chest and upper chest (whichever the model has)
    var back = ['spine', 'chest', 'upperChest'].filter(function (n) { return H.getNormalizedBoneNode(n); });
    back.forEach(function (n) { self._set(n, one.clone().slerp(tq, 1 / back.length)); });
    var hasNeck = !!H.getNormalizedBoneNode('neck'), rel = inv(tq).multiply(hq), half = hasNeck ? one.clone().slerp(rel, 0.45) : one;
    if (hasNeck) this._set('neck', half);
    this._set('head', inv(half).multiply(rel));
    ['l', 'r'].forEach(function (k) {
      var A = a.arms[k], side = A.side, L = side > 0 ? 'left' : 'right';  // the rig's 'r' arm (+X) is the character's left
      if (H.getNormalizedBoneNode(L + 'Shoulder')) self._set(L + 'Shoulder', one);
      var qu = A.upper.quaternion, qf = qu.clone().multiply(A.fore.quaternion), qh = qf.clone().multiply(A.hand.quaternion);  // in the torso's space
      var du = new V3(0, -1, 0).applyQuaternion(qu), df = new V3(0, -1, 0).applyQuaternion(qf), df0 = df.clone();
      self._toFace(k, A, du, df);
      qh = new Q().setFromUnitVectors(df0, df).multiply(qh);  // the hand goes with its forearm
      var hinge = new V3().crossVectors(du, df).add(new V3().crossVectors(du, new V3(-side * 0.35, 0.6, 1)).multiplyScalar(0.08));  // a straight arm keeps its elbow the right way
      var x0 = new V3(side, 0, 0), h0 = new V3(0, -side, 0);
      var Ru = basisQ(du, hinge, x0, h0), Rf = basisQ(df, hinge, x0, h0);
      // the toon hand (fingers -Y, back +Z) seen from the model's T-pose hand (fingers sideways, back up)
      var C = new Q().setFromRotationMatrix(new T.Matrix4().makeBasis(new V3(0, -side, 0), new V3(0, 0, 1), new V3(-side, 0, 0)));
      var Rh = qh.multiply(C), r = inv(Rf).multiply(Rh);
      if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
      var tw = new Q(r.x, 0, 0, r.w); if (tw.lengthSq() < 1e-6) tw.identity(); tw.normalize();
      Rf.multiply(one.clone().slerp(tw, 0.6));  // most of the palm's turn happens along the forearm, as in a real arm
      self._set(L + 'UpperArm', Ru); self._set(L + 'LowerArm', inv(Ru).multiply(Rf)); self._set(L + 'Hand', inv(Rf).multiply(Rh));
      var c = (p[k] && p[k].c) || VT.handCurls(p[k] && p[k].g != null ? p[k].g : 7);
      var bend = function (deg) { return new Q().setFromAxisAngle(new V3(0, 0, 1), -side * deg * D2R); };
      [['Index', c[1]], ['Middle', c[2]], ['Ring', c[3]], ['Little', c[3]]].forEach(function (f) {
        self._set(L + f[0] + 'Proximal', bend(6 + f[1] * 72)); self._set(L + f[0] + 'Intermediate', bend(6 + f[1] * 88)); self._set(L + f[0] + 'Distal', bend(4 + f[1] * 58));
      });
      var th = function (deg) { return new Q().setFromAxisAngle(new V3(0, side, -0.35 * side).normalize(), deg * D2R); };
      self._set(L + 'ThumbMetacarpal', th(c[0] * 22)); self._set(L + 'ThumbProximal', th(c[0] * 38)); self._set(L + 'ThumbDistal', th(c[0] * 45));
      var G = a.legs[k];
      self._set(L + 'UpperLeg', G.thigh.quaternion); self._set(L + 'LowerLeg', G.shin.quaternion); self._set(L + 'Foot', G.foot.quaternion);
    });
    this._face(p);
    var t = p.time == null ? performance.now() / 1000 : p.time, dt = this.t == null ? 0 : t - this.t; this.t = t;
    if (dt < 0 || dt > 0.5) { if (this.vrm.springBoneManager) this.vrm.springBoneManager.reset(); dt = 0; }  // the film was moved: hair and skirts settle again
    this.vrm.update(Math.min(dt, 1 / 15));
  };
  Vrm.prototype._face = function (p) {
    var E = this.vrm.expressionManager; if (!E) return;
    var f = p.face || VT.faceOf('neutral'), m = p.mouth || {}, c = VT.clamp, b = p.blink || 0;
    function lid(v) { return c(Math.max(b, ((v || 0) - 0.14) / 0.8), 0, 1); }
    var L = lid(f.lidL != null ? f.lidL : f.lid), R = lid(f.lidR != null ? f.lidR : f.lid), open = Math.max(f.open || 0, m.open || 0), wide = m.wide != null && m.open > 0.05 ? m.wide : f.wide == null ? 0.5 : f.wide;
    var brow = f.browL != null ? (f.browL + f.browR) / 2 : f.browY || 0, tilt = f.browTilt || 0, cv = f.curve || 0;
    var happy = c((cv - 0.35) / 0.65, 0, 1) * 0.42,  // most models close their eyes at full "happy": leave them open
       angry = c((-tilt - 8) / 20, 0, 1) * 0.9, sad = c(-cv, 0, 1) * c(tilt / 22, 0, 1) * 0.9, sur = c((brow - 0.5) / 0.4, 0, 1) * c(1 - Math.abs(cv) * 1.4, 0, 1) * 0.9;
    function set(n, v) { if (E.getExpression(n)) E.setValue(n, v); }
    set('happy', happy); set('angry', angry); set('sad', sad); set('surprised', sur);
    if (E.getExpression('blinkLeft') && E.getExpression('blinkRight')) { set('blinkLeft', L * (1 - happy * 0.6)); set('blinkRight', R * (1 - happy * 0.6)); set('blink', 0); }
    else set('blink', Math.min(L, R) * (1 - happy * 0.6));
    var o = open * (1 - happy * 0.3);
    set('aa', o * (1 - Math.abs(wide - 0.5))); set('ih', o * c((wide - 0.5) * 2, 0, 1) * 0.7); set('ou', o * c((0.5 - wide) * 2, 0, 1) * 0.8);
    var K = this.vrm.lookAt;
    if (K) {
      var gx = (f.gx || 0) * 22, gy = (f.gy || 0) * 14;
      if (p.gaze) {  // towards the point the script looks at, minus where the head already points
        var g = new V3(p.gaze[0], p.gaze[1], p.gaze[2]).sub(new V3(0, this.a.eyeY, 0)), hq = this.a.torso.quaternion.clone().multiply(this.a.neck.quaternion);
        g.applyQuaternion(hq.invert()); gx += c(Math.atan2(g.x, Math.max(0.05, g.z)) / D2R, -24, 24); gy += c(Math.atan2(g.y, Math.max(0.05, g.z)) / D2R, -16, 16);
      }
      K.autoUpdate = false; K.yaw = c(gx, -30, 30); K.pitch = -c(gy, -20, 20);
    }
  };
  Vrm.prototype.dispose = function () {
    if (this.group.parent) this.group.parent.remove(this.group);
    if (window.VT_VRMLIB) window.VT_VRMLIB.VRMUtils.deepDispose(this.vrm.scene);
  };

  /* ------------------------------------------------------------------ putting it on */
  function dress(a) {
    var id = a.def.vrm && a.def.vrm.id;
    if (!id) return;
    own.ready.then(function () { return own.has(id) ? buffer(id) : null; }).then(function (b) { return b && !a.gone ? parse(b) : null; }).then(function (vrm) {
      if (!vrm) return;
      if (a.gone) { window.VT_VRMLIB.VRMUtils.deepDispose(vrm.scene); return; }
      a.own = new Vrm(a, vrm); a.setPose(a._p || {}); show(a);
      if (a.onDress) a.onDress();
    }).catch(function (e) { console.warn('own character: ' + (e && e.message || e)); a.ownError = String(e && e.message || e); });
  }
  function show(a) { var on = !!a.own && !a.plain && !a.fp; if (a.own) a.own.group.visible = on; a.hips.visible = !on; }
  var build = VT.buildActor, A = VT.Actor.prototype, pose0 = A.setPose, fp0 = A.firstPerson, dis0 = A.dispose;
  VT.buildActor = function (def) { var a = build(def); if (a.def.vrm) dress(a); return a; };
  A.setPose = function (p) { pose0.call(this, p); if (this.def.vrm) this._p = p; if (this.own && !this.plain && !this.fp) this.own.follow(p || {}); };
  A.firstPerson = function (on) { fp0.call(this, on); this.fp = !!on; if (this.own) show(this); };  // in a headset you are the toon: the model's hair would fill your view
  A.dispose = function () { this.gone = true; if (this.own) { this.own.dispose(); this.own = null; } dis0.call(this); };
  own.plain = function (stage, on) {
    var n = 0;
    Object.keys(stage.actors || {}).forEach(function (k) { var a = stage.actors[k]; if (a.own) { n++; a.plain = !!on; show(a); } });
    stage._dirty = true; return n;
  };
  own.waiting = function (stage) { return Object.keys(stage.actors || {}).filter(function (k) { var a = stage.actors[k]; return a.def.vrm && own.has(a.def.vrm.id) && !a.own && !a.ownError; }).length; };
  var portrait0 = VT.portrait;
  VT.portrait = function (def, o) { var t = def && def.vrm && own.thumb(def.vrm.id); return t || portrait0(def, o); };
  // a hidden file input for Python: resolves to the record, or throws a sentence people can act on; null = nothing chosen
  own.pick = function (input) {
    return new Promise(function (res, rej) {
      input.value = '';
      input.onchange = function () { var f = input.files && input.files[0]; if (!f) { res(null); return; } if (own.onReading) own.onReading(f.name); own.add(f).then(res, rej); };
      input.oncancel = function () { res(null); };
      input.click();
    });
  };
})();
