/* vt-pose.js: strong poses to snap into, on every character.

   VT.POSES                          the ready-made poses; VT.POSE_SLOTS = the eight on the keys T Y U I G H J K at first
   VT.poseDef(id, doc)               a ready-made pose, or one of your own (they travel inside the picture: doc.poses = {id: def})
   VT.posePose(actor, def)           the pose on this character: {head, l, r} like a recorded frame
   VT.poseFrom(actor, frame, name)   the other way round: what somebody is doing now, as a pose for any character
   new VT.Snapper()                  live: .to(def | null), .step(actor, frame, dt) -> the frame with the pose blended in
   VT.clearBody(actor, frame, hands) pushes forearms and hands out of the body and the head, also halfway through a blend

   A pose is written in the character's own proportions, not in metres: a hand is so many arm lengths from its shoulder, so many
   head sizes from the face, or so far across the chest. x points away from the body on both sides, so one description fits the
   left and the right arm. A hand always points where its forearm points (only the palm's side is chosen), so no wrist bends. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var T = window.THREE;
  if (!T || !VT.handQ) return;
  var V3 = T.Vector3, Q = T.Quaternion, D2R = Math.PI / 180;
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function jerk(x) { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); }
  VT.SNAP_IN = 0.28; VT.SNAP_OUT = 0.34;

  // hands: a = measured from (sh shoulder, hip, chest, head), p = how far (x outward), n = where the palm looks, c = finger curls
  var OPEN = [0.05, 0.04, 0.04, 0.06], EASY = [0.2, 0.14, 0.2, 0.28], FIST = [0.85, 1, 1, 1], POINT = [0.75, 0, 1, 1], SOFT = [0.35, 0.4, 0.5, 0.55];
  VT.POSES = [
    { id: 'hero', name: 'Hands on hips', emoji: '🦸', head: { pitch: -6 }, l: { a: 'hip', p: [0.13, 0.36, 0.1], n: [-1, 0, -0.4], c: FIST }, r: { a: 'hip', p: [0.13, 0.36, 0.1], n: [-1, 0, -0.4], c: FIST } },
    { id: 'crossed', name: 'Arms crossed', emoji: '😤', head: { pitch: 5, roll: 4 }, l: { a: 'chest', p: [-0.55, 0.12, 0.1], n: [0, 0, -1], c: SOFT }, r: { a: 'chest', p: [-0.5, -0.1, 0.26], n: [0, 0, -1], c: SOFT } },
    { id: 'tada', name: 'Ta-da', emoji: '🎉', head: { pitch: -8, roll: 5 }, l: { a: 'sh', p: [0.62, 0.42, 0.34], n: [-0.2, 0.7, 0.6], c: OPEN }, r: { a: 'sh', p: [0.62, 0.42, 0.34], n: [-0.2, 0.7, 0.6], c: OPEN } },
    { id: 'you', name: 'Pointing at you', emoji: '🫵', head: { pitch: 4 }, l: { a: 'sh', p: [-0.12, 0.04, 0.95], n: [-1, -0.3, 0], c: POINT }, r: { a: 'hip', p: [0.13, 0.36, 0.1], n: [-1, 0, -0.4], c: FIST } },
    { id: 'thinker', name: 'The thinker', emoji: '🤔', head: { pitch: 6, yaw: 10, roll: -6 }, l: { a: 'head', p: [0.12, -1.05, 0.95], n: [-0.6, 0.2, -1], c: [0.4, 0.35, 0.85, 0.9] }, r: { a: 'chest', p: [-0.35, -0.22, 0.12], n: [0, 0, -1], c: SOFT } },
    { id: 'surrender', name: 'Hands up', emoji: '🙌', head: { pitch: -4, dz: -0.02 }, l: { a: 'sh', p: [0.42, 0.74, 0.18], n: [0, 0, 1], c: OPEN }, r: { a: 'sh', p: [0.42, 0.74, 0.18], n: [0, 0, 1], c: OPEN } },
    { id: 'victory', name: 'Victory fist', emoji: '✊', head: { pitch: -14 }, l: { a: 'sh', p: [0.3, 0.92, 0.1], n: [-0.4, 0, 1], c: FIST }, r: { a: 'hip', p: [0.13, 0.36, 0.1], n: [-1, 0, -0.4], c: FIST } },
    { id: 'ohno', name: 'Oh no!', emoji: '😱', head: { pitch: 4, dz: 0.02 }, l: { a: 'head', p: [0.98, -0.42, 0.5], n: [-1, 0, -0.3], c: OPEN }, r: { a: 'head', p: [0.98, -0.42, 0.5], n: [-1, 0, -0.3], c: OPEN } },
    { id: 'heart', name: 'Hand on heart', emoji: '🫶', head: { pitch: 3, roll: 8 }, l: { a: 'chest', p: [0.2, 0.16, 0.12], n: [0, 0, -1], c: EASY }, r: null },
    { id: 'please', name: 'Please, please', emoji: '🙏', head: { pitch: -8, dz: 0.03 }, l: { a: 'chest', p: [0.14, 0.42, 0.62], n: [-1, 0, 0], c: OPEN }, r: { a: 'chest', p: [0.14, 0.42, 0.62], n: [-1, 0, 0], c: OPEN } },
    { id: 'secret', name: 'Telling a secret', emoji: '🤫', head: { yaw: 16, pitch: 5, roll: 7, dz: 0.03 }, l: { a: 'head', p: [0.62, -0.55, 1.0], n: [-1, 0, 0.1], c: EASY }, r: null },
    { id: 'salute', name: 'Salute', emoji: '🫡', head: { pitch: -5 }, l: { a: 'head', p: [1.02, 0.12, 0.62], n: [0, -0.8, 0.6], c: OPEN }, r: null },
    { id: 'wag', name: 'Finger wag', emoji: '☝️', head: { pitch: 7 }, l: { a: 'sh', p: [0.34, 0.6, 0.36], n: [-0.3, 0, 1], c: POINT }, r: { a: 'hip', p: [0.13, 0.36, 0.1], n: [-1, 0, -0.4], c: FIST } },
    { id: 'boo', name: 'Boo!', emoji: '👻', head: { pitch: 8, dz: 0.05 }, l: { a: 'sh', p: [0.3, 0.58, 0.5], n: [0, -0.6, 1], c: [0.4, 0.45, 0.45, 0.45] }, r: { a: 'sh', p: [0.3, 0.58, 0.5], n: [0, -0.6, 1], c: [0.4, 0.45, 0.45, 0.45] } },
    { id: 'whoknows', name: 'Who knows?', emoji: '🤷', head: { roll: 10, pitch: -2, dy: -0.02 }, l: { a: 'sh', p: [0.6, -0.22, 0.45], n: [0, 1, 0.2], c: EASY }, r: { a: 'sh', p: [0.6, -0.22, 0.45], n: [0, 1, 0.2], c: EASY } }
  ];
  VT.POSE_BY = {}; VT.POSES.forEach(function (p) { VT.POSE_BY[p.id] = p; });
  VT.POSE_SLOTS = ['hero', 'crossed', 'tada', 'you', 'thinker', 'surrender', 'victory', 'ohno'];
  VT.POSE_KEYS = ['KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'];
  VT.poseDef = function (id, doc) {
    id = String(id || '').replace(/^pose:/, '');
    return VT.POSE_BY[id] || (doc && doc.poses && doc.poses[id]) || null;
  };

  /* ------------------------------------------------------------------ proportions <-> metres */
  function side(k) { return k === 'r' ? 1 : -1; }
  function frameOf(actor, a, k, headP) {  // [origin, scale of x, y, z] of a measuring point
    var P = actor.P, s = side(k), R = P.upper + P.fore, hr = headP || [actor.headRest.x, actor.headRest.y, actor.headRest.z];
    if (a === 'head') return { o: [hr[0], hr[1], hr[2]], u: [s * P.headR, P.headR, P.headR] };
    if (a === 'hip') return { o: [s * P.torsoW, P.hipY + P.torsoH * 0.06, 0], u: [s * R, R, R] };
    if (a === 'chest') return { o: [0, P.hipY + P.torsoH * 0.52, P.torsoD], u: [s * P.torsoW, P.torsoH, R] };
    var A = actor.arms[k].shoulder; return { o: [A.x, P.hipY + A.y, A.z], u: [s * R, R, R] };
  }
  VT.posePose = function (actor, def, live) {
    var h = actor.def.build.h, hr = actor.headRest, H = def.head || {}, out = {}, hd = live && live.head;
    out.head = def.hq ? { p: [hr.x + def.hp[0] * h, hr.y + def.hp[1] * h, hr.z + def.hp[2] * h], q: def.hq.slice() }
      : { p: [hr.x + (H.dx || 0) * h, hr.y + (H.dy || 0) * h, hr.z + (H.dz || 0) * h], q: VT.quatYXZ(H.pitch || 0, H.yaw || 0, H.roll || 0) };
    ['l', 'r'].forEach(function (k) {
      var d = def[k];
      if (!d) { out[k] = null; return; }  // this arm stays free
      var F = frameOf(actor, d.a, k, out.head.p);
      out[k] = { p: [F.o[0] + d.p[0] * F.u[0], F.o[1] + d.p[1] * F.u[1], F.o[2] + d.p[2] * F.u[2]], c: d.c.slice(), g: VT.nearestShape(d.c), n: d.n ? [d.n[0] * side(k), d.n[1], d.n[2]] : null, q: d.q ? d.q.slice() : null };
    });
    return out;
  };
  // somebody's pose now -> a description in proportions
  VT.poseFrom = function (actor, fr, name, id) {
    var h = actor.def.build.h, hr = actor.headRest, P = actor.P, r3 = function (v) { return Math.round(v * 1000) / 1000; };
    var hp = fr.head.p, def = { id: id || VT.uid('p'), name: String(name || 'My pose').slice(0, 30), emoji: '⭐', hp: [r3((hp[0] - hr.x) / h), r3((hp[1] - hr.y) / h), r3((hp[2] - hr.z) / h)], hq: (fr.head.q || [0, 0, 0, 1]).map(r3) };
    var full = VT.withHands ? VT.withHands(actor, { head: fr.head, l: fr.l, r: fr.r }) : fr;
    ['l', 'r'].forEach(function (k) {
      var x = full[k]; if (!x || !x.p) { def[k] = null; return; }
      var p = x.p, dH = Math.hypot(p[0] - hp[0], p[1] - hp[1], p[2] - hp[2]) / P.headR, a = 'sh';
      if (dH < 1.9) a = 'head';
      else if (Math.abs(p[0]) < P.torsoW * 0.95 && p[1] > P.hipY && p[2] > 0 && p[2] < P.torsoD + (P.upper + P.fore) * 0.45) a = 'chest';
      var F = frameOf(actor, a, k, hp);
      def[k] = { a: a, p: [0, 1, 2].map(function (i) { return r3((p[i] - F.o[i]) / F.u[i]); }), q: x.q.map(r3), c: (x.c || VT.handCurls(x.g || 0)).map(r3) };
    });
    return def;
  };
  // what the server keeps: only numbers and short words (the same check runs there)
  VT.poseOk = function (d) { try { return !!(d && d.id && d.hq.length === 4 && d.hp.length === 3); } catch (e) { return false; } };

  /* ------------------------------------------------------------------ out of the body */
  function shapes(actor) {
    if (actor._solid) return actor._solid;
    var P = actor.P, S = actor.def.build.h, list = [], body = actor.torso.getObjectByName('body'), tail = actor.def.build.torso;
    var rx = P.torsoW, ry = P.torsoH * 0.55, rz = P.torsoD, cy = P.torsoH * 0.5, box = false;
    if (body) { body.geometry.computeBoundingBox(); var bb = body.geometry.boundingBox; rx = bb.max.x * body.scale.x; ry = bb.max.y * body.scale.y; rz = bb.max.z * body.scale.z; cy = body.position.y; box = body.geometry.type !== 'SphereGeometry' && Math.abs(body.scale.x - 1) < 1e-6; }
    list.push({ k: box ? 'box' : 'egg', c: [0, cy, 0], r: [rx, ry, rz] });
    if (tail === 'dress') list.push({ k: 'cone', y0: P.torsoH * 0.05 - P.torsoH * 0.275, y1: P.torsoH * 0.05 + P.torsoH * 0.275, r0: [P.torsoW * 1.75, P.torsoD * 1.75], r1: [P.torsoW * 0.96, P.torsoD * 0.96] });
    if (tail === 'coat') list.push({ k: 'cone', y0: -0.04 * S - P.torsoH * 0.3, y1: -0.04 * S + P.torsoH * 0.3, r0: [P.torsoW * 1.25, P.torsoD * 1.25], r1: [P.torsoW, P.torsoD] });
    return (actor._solid = list);
  }
  function skull(actor) {  // the head as it was built: the frog's is wide, the robot's is a box
    if (actor._skull) return actor._skull;
    var hr = actor.P.headR, r = [hr * 0.96, hr * 0.96, hr * 0.94], c = [0, 0, 0], big = null, bs = 0;
    actor.headMesh.children.forEach(function (o) { if (!o.isMesh || o.rotation.x || o.rotation.z) return; o.geometry.computeBoundingBox(); var b = o.geometry.boundingBox, v = b.max.x * o.scale.x * b.max.y * o.scale.y * b.max.z * o.scale.z; if (v > bs) { bs = v; big = o; } });
    if (big) { var bb = big.geometry.boundingBox; r = [bb.max.x * big.scale.x, bb.max.y * big.scale.y, bb.max.z * big.scale.z]; c = big.position.toArray(); }
    return (actor._skull = { k: actor.def.species === 'robot' ? 'box' : 'egg', c: c, r: r });
  }
  // how far p (a V3 in the solid's space) is inside, as the vector that brings it out; null = outside
  function outOf(sh, p, m) {
    if (sh.k === 'cone') {
      if (p.y < sh.y0 - m || p.y > sh.y1) return null;
      var u = clamp((p.y - sh.y0) / (sh.y1 - sh.y0), 0, 1), a = sh.r0[0] + (sh.r1[0] - sh.r0[0]) * u + m, b = sh.r0[1] + (sh.r1[1] - sh.r0[1]) * u + m, e = Math.hypot(p.x / a, p.z / b);
      if (e >= 1) return null;
      if (e < 0.05) return new V3(0, 0, b);
      return new V3(p.x / e - p.x, 0, p.z / e - p.z);
    }
    var r = [sh.r[0] + m, sh.r[1] + m, sh.r[2] + m], x = p.x - sh.c[0], y = p.y - sh.c[1], z = p.z - sh.c[2];
    if (sh.k === 'box') {
      var dx = r[0] - Math.abs(x), dy = r[1] - Math.abs(y), dz = r[2] - Math.abs(z);
      if (dx <= 0 || dy <= 0 || dz <= 0) return null;
      return dx < dz ? new V3(x < 0 ? -dx : dx, 0, 0) : new V3(0, 0, z < 0 ? -dz : dz);
    }
    var k = Math.hypot(x / r[0], y / r[1], z / r[2]);
    if (k >= 1) return null;
    if (k < 0.08) return new V3(0, 0, r[2]);
    return new V3(x / k - x, (y / k - y) * 0.5, z / k - z);
  }
  VT.outOf = outOf;
  // the points of one arm that must stay outside, in the root's space, for the pose the rig is in now
  function armPoints(actor, k) {
    var A = actor.arms[k], S = actor.def.build.h, root = actor.root, e = root.worldToLocal(A.fore.getWorldPosition(new V3())), w = root.worldToLocal(A.hand.getWorldPosition(new V3())), f = w.clone().sub(e).normalize();
    var ar = actor.P.armR, hs = 0.03 * S * (actor.def.build.hand || 1);
    return { e: e, w: w, f: f, pts: [[0.3, ar * 0.8], [0.55, ar * 0.85], [0.8, ar * 0.85], [1, ar * 0.8]].map(function (z) { return { p: e.clone().lerp(w, z[0]), m: z[1], u: z[0] }; }).concat([{ p: w.clone().addScaledVector(f, 0.05 * S), m: hs, u: 1.1 }]) };
  }
  VT.armPoints = armPoints;
  VT.deepest = function (actor, k) {  // for the tests: the deepest any point of the arm is inside the body or the head (metres)
    actor.root.updateMatrixWorld(true);
    var A = armPoints(actor, k), worst = 0;
    A.pts.forEach(function (x) { var v = push(actor, x, 0); if (v) worst = Math.max(worst, v.length()); });
    return worst;
  };
  // transformDirection normalises: keep the length by hand
  function lenDir(v, m) { var l = v.length(); return v.transformDirection(m).multiplyScalar(l); }
  function push(actor, x, m) {
    var best = null, root = actor.root, wp = root.localToWorld(x.p.clone()), inv = root.getWorldQuaternion(new Q()).invert();
    var tl = actor.torso.worldToLocal(wp.clone());
    shapes(actor).forEach(function (s) { var v = outOf(s, tl, m); if (v && (!best || v.length() > best.length())) best = lenDir(v, actor.torso.matrixWorld); });
    var hl = actor.headMesh.worldToLocal(wp.clone()), hv = outOf(skull(actor), hl, m);
    if (hv && (!best || hv.length() > best.length())) best = lenDir(hv, actor.headMesh.matrixWorld);
    return best ? best.applyQuaternion(inv) : null;
  }
  /* frame -> the same frame with the named hands outside the body, pointing along their forearms where the pose only names the
     palm's side (n). The actor's rig is used for the arithmetic and is posed again by whoever draws it. */
  VT.clearBody = function (actor, fr, hands) {
    var out = { head: fr.head, l: fr.l && Object.assign({}, fr.l), r: fr.r && Object.assign({}, fr.r) }, neutral = VT.faceOf('neutral');
    hands = hands || ['l', 'r'];
    for (var it = 0; it < 5; it++) {
      actor.setPose({ head: out.head, l: out.l, r: out.r, face: neutral }); actor.root.updateMatrixWorld(true);
      var moved = 0;
      hands.forEach(function (k) {
        var x = out[k]; if (!x || !x.p) return;
        var A = armPoints(actor, k), sum = new V3(), n = 0;
        A.pts.forEach(function (y) { var v = push(actor, y, y.m); if (v) { sum.addScaledVector(v, 1 / Math.max(0.45, y.u)); n++; } });
        if (n && it < 4) { sum.multiplyScalar(Math.min(1, 1.6 / n)); var w = A.w.clone().add(sum); x.p = [w.x, w.y, w.z]; moved = Math.max(moved, sum.length()); }
        if (x.n) x.q = VT.handQ(A.f.x, A.f.y, A.f.z, x.n[0], x.n[1], x.n[2]);
      });
      if (moved < 0.002) { if (it) break; }
    }
    return out;
  };

  /* ------------------------------------------------------------------ blending */
  function pick(live, p) { return { head: p.head, l: p.l || live.l, r: p.r || live.r }; }
  // the pose, still breathing: a share of what the performer (or the idle motion) does around it shows through
  function alive(target, live, ref) {
    if (!ref) return target;
    var o = { head: { p: target.head.p.slice(), q: target.head.q }, l: target.l, r: target.r }, k;
    for (k = 0; k < 3; k++) o.head.p[k] += clamp(live.head.p[k] - ref.head.p[k], -0.12, 0.12) * 0.5;
    var a = new Q().fromArray(ref.head.q).invert().premultiply(new Q().fromArray(live.head.q)), b = new Q().slerp(a, 0.55);
    o.head.q = b.multiply(new Q().fromArray(target.head.q)).toArray();
    ['l', 'r'].forEach(function (s) { if (!target[s] || !live[s] || !ref[s] || target[s] === live[s]) return; o[s] = Object.assign({}, target[s], { p: target[s].p.map(function (v, i) { return v + clamp(live[s].p[i] - ref[s].p[i], -0.15, 0.15) * 0.22; }) }); });
    return o;
  }
  VT.applyPose = function (actor, live, def, w, ref) {
    if (!def || w <= 0) return live;
    var tg = pick(live, VT.posePose(actor, def, live)), hands = ['l', 'r'].filter(function (k) { return !!def[k]; });
    tg = VT.clearBody(actor, alive(tg, live, ref), hands);
    if (w >= 1) return Object.assign({}, live, tg);
    return Object.assign({}, live, VT.clearBody(actor, strip(VT.blendPose(live, tg, w)), hands));
  };
  function strip(p) { ['l', 'r'].forEach(function (k) { if (p[k]) p[k] = Object.assign({}, p[k], { n: null }); }); return p; }
  function Snapper() { this.def = null; this.w = 1; this.from = null; this.ref = null; this.last = null; }
  VT.Snapper = Snapper;
  Snapper.prototype.to = function (def) {
    if ((def || null) === this.def) return;
    this.from = this.last; this.def = def || null; this.w = 0; this.ref = null;
  };
  Snapper.prototype.active = function () { return !!this.def || this.w < 1; };
  Snapper.prototype.step = function (actor, live, dt) {
    if (!live) return live;
    if (!this.active()) { this.last = live; return live; }
    if (this.def && !this.ref) this.ref = live;
    this.w = Math.min(1, this.w + dt / (this.def ? VT.SNAP_IN : VT.SNAP_OUT));
    var u = jerk(this.w), out, lv = VT.withHands ? VT.withHands(actor, { head: live.head, l: live.l || rest(actor, 'l'), r: live.r || rest(actor, 'r') }) : live;
    var hands = ['l', 'r'];
    if (this.def) {
      var free = this.def, tg = alive(pick(lv, VT.posePose(actor, this.def, lv)), lv, this.ref);
      hands = hands.filter(function (k) { return !!free[k]; });
      tg = VT.clearBody(actor, tg, hands);
      out = u >= 1 ? tg : VT.clearBody(actor, strip(VT.blendPose(this.from || lv, tg, u)));
    } else out = u >= 1 ? lv : VT.clearBody(actor, strip(VT.blendPose(this.from || lv, lv, u)));
    out = Object.assign({}, live, { head: out.head, l: out.l, r: out.r });
    this.last = out;
    return out;
  };
  function rest(actor, k) { var r = actor.handRest[k]; return { p: [r.x, r.y, r.z], q: null, g: 7, c: VT.handCurls(7) }; }
  // how strongly a pose placed on the timeline shows, `at` seconds after its key, held for `len` seconds
  VT.poseWeight = function (at, len) { return jerk(at / VT.SNAP_IN) * jerk((len - at) / VT.SNAP_OUT); };
})();
