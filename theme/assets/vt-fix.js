/* vt-fix.js: repairing takes without touching the recording.

   STEADY   VT.steady(motion, amount 0..1) -> a smoothed copy (the raw motion is never changed)
            Works on the finished recording, so it looks both ways in time and adds no delay. How much it smooths depends on the
            speed at each moment: a hand held still is smoothed over up to 0.4 s, a punch hardly at all. Positions (head, hands),
            turns, finger curls; for a phone camera take (8 numbers a frame) the place, the aim and the lens.
            VT.motionOf(take, percent) the same, cached. The amount lives in the picture: doc.clean = {take uid: 0..100}.
            VT.shake(motion) -> {mm, deg}: how far the hands tremble around their own path while they are nearly still.
   ACT A PART AGAIN   VT.partPlan(film, actorId, a, b) -> which beats the seconds a..b touch, or null
            VT.spliceTake(o) -> Promise<pass>: a new take of just those beats: the old performance outside a..b, the new one inside,
            with eased joins for body, hands and face, and the voice cut at the quietest point near each join. The old take stays.
   MARKS    VT.startMarks(scene, actor, pose): gold balls where the old take had the head and hands, so you can start there. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var T = window.THREE;
  if (!T) return;
  var FPS = 30, clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };
  function ease(x) { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); }  // no jump in speed or acceleration at either end

  /* ------------------------------------------------------------------ steady */
  /* groups of channels that move together. v = a point (metres), q = a turn (quaternion), s = single numbers.
     max = the widest smoothing (seconds) at full strength, s0 = the speed (per second) at which it has dropped to half */
  var BODY = [{ o: 0, d: 3, max: 0.2, s0: 0.3 }, { o: 3, d: 4, q: 1, max: 0.18, s0: 0.75 }, { o: 7, d: 3, max: 0.22, s0: 0.34, hand: 1 }, { o: 10, d: 4, q: 1, max: 0.2, s0: 1.1 },
    { o: 14, d: 3, max: 0.22, s0: 0.34, hand: 1 }, { o: 17, d: 4, q: 1, max: 0.2, s0: 1.1 }];
  var FINGERS = [{ o: 23, d: 4, max: 0.15, s0: 1.6 }, { o: 27, d: 4, max: 0.15, s0: 1.6 }];
  var CAMERA = [{ o: 0, d: 3, max: 0.6, s0: 0.9 }, { o: 3, d: 4, q: 1, max: 0.55, s0: 0.9 }, { o: 7, d: 1, max: 0.5, s0: 25 }];
  VT.CAM_K = 8;
  function groupsOf(k) { return k === VT.CAM_K ? CAMERA : k >= 31 ? BODY.concat(FINGERS) : BODY; }

  function pull(m, g) {  // one group as an array of frames; quaternions on one side so that neighbours can be averaged
    var K = m.k || VT.FRAME0, out = [];
    for (var i = 0; i < m.n; i++) {
      var r = new Float64Array(g.d);
      for (var j = 0; j < g.d; j++) r[j] = m.f[i * K + g.o + j];
      if (g.q && i) { var p = out[i - 1], dot = r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3] * p[3]; if (dot < 0) for (j = 0; j < 4; j++) r[j] = -r[j]; }
      out.push(r);
    }
    return out;
  }
  function dist(a, b, q) {
    var s = 0, j;
    if (q) { for (j = 0; j < 4; j++) s += a[j] * b[j]; return 2 * Math.acos(Math.min(1, Math.abs(s))); }
    for (j = 0; j < a.length; j++) s += (a[j] - b[j]) * (a[j] - b[j]);
    return Math.sqrt(s);
  }
  // tracking pops: one or two frames that leave the path and come straight back. A real hit has its slowest frames at its far end.
  function despike(x, g) {
    var far = g.q ? 0.6 : g.d === 3 ? 0.09 : 0.5;
    for (var len = 1; len <= 2; len++) for (var i = 1; i + len < x.length; i++) {
      var A = x[i - 1], B = x[i + len], back = dist(A, B, g.q), d1 = dist(A, x[i], g.q), d2 = dist(x[i + len - 1], B, g.q);
      if (d1 > far && d2 > far && back < 0.3 * Math.min(d1, d2)) for (var k = 0; k < len; k++) {
        var u = (k + 1) / (len + 1), r = new Float64Array(g.d); for (var j = 0; j < g.d; j++) r[j] = A[j] + (B[j] - A[j]) * u; x[i + k] = r;
      }
    }
    return x;
  }
  // a weighted straight-line fit around each frame, sig[i] frames wide: no delay, and the ends don't shrink inwards
  function fit(x, sig, q) {
    var n = x.length, d = x[0].length, out = [];
    for (var i = 0; i < n; i++) {
      var s = typeof sig === 'number' ? sig : sig[i], r = new Float64Array(d), j;
      if (s < 0.25) { out.push(x[i]); continue; }
      var R = Math.ceil(s * 3), a = Math.max(0, i - R), b = Math.min(n - 1, i + R), S0 = 0, S1 = 0, S2 = 0, Y = new Float64Array(d), Z = new Float64Array(d);
      for (var k = a; k <= b; k++) {
        var t = k - i, w = Math.exp(-0.5 * t * t / (s * s)); S0 += w; S1 += w * t; S2 += w * t * t;
        for (j = 0; j < d; j++) { Y[j] += w * x[k][j]; Z[j] += w * t * x[k][j]; }
      }
      var det = S0 * S2 - S1 * S1;
      for (j = 0; j < d; j++) r[j] = det > 1e-9 ? (S2 * Y[j] - S1 * Z[j]) / det : Y[j] / S0;
      if (q) { var L = Math.sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2] + r[3] * r[3]) || 1; for (j = 0; j < 4; j++) r[j] /= L; }
      out.push(r);
    }
    return out;
  }
  // speed at each frame, from the lightly smoothed path (so trembling does not count as moving), widened to its neighbours
  function speeds(x, g, fps) {
    var y = fit(x, 1.6, g.q), n = x.length, raw = [], out = [], i, k;
    for (i = 0; i < n; i++) { var a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3); raw.push(b > a ? dist(y[a], y[b], g.q) * fps / (b - a) : 0); }
    // at the far end of a hit the hand is slow for a moment: it still belongs to the fast move around it
    for (i = 0; i < n; i++) { var mx = 0; for (k = Math.max(0, i - 6); k <= Math.min(n - 1, i + 6); k++) mx = Math.max(mx, raw[k] * (1 - Math.abs(k - i) / 14)); out.push(mx); }
    return out;
  }
  VT.steady = function (m, amount) {
    amount = clamp(+amount || 0, 0, 1);
    if (!m || !m.n || amount <= 0) return m;
    var K = m.k || VT.FRAME0, fps = m.fps || FPS, out = Object.assign({}, m, { f: new Float32Array(m.f), steady: amount });
    groupsOf(K).forEach(function (g) {
      var x = despike(pull(m, g), g), sp = speeds(x, g, fps), top = g.max * amount * fps;
      var sig = sp.map(function (s) { var r = s / g.s0; return top / (1 + r * r); });
      var y = fit(x, sig, g.q);
      for (var i = 0; i < m.n; i++) for (var j = 0; j < g.d; j++) out.f[i * K + g.o + j] = g.d === 4 && !g.q ? clamp(y[i][j], 0, 1) : y[i][j];
    });
    if (K >= 31 && VT.nearestShape) for (var i = 0; i < m.n; i++) { out.f[i * K + 21] = VT.nearestShape(Array.prototype.slice.call(out.f, i * K + 23, i * K + 27)); out.f[i * K + 22] = VT.nearestShape(Array.prototype.slice.call(out.f, i * K + 27, i * K + 31)); }
    return out;
  };
  VT.motionOf = function (take, percent) {
    var m = take && take.motion; percent = Math.round(clamp(+percent || 0, 0, 100));
    if (!m || !m.n || !percent) return m;
    if (!take._st || take._st.p !== percent || take._st.of !== m.f) take._st = { p: percent, of: m.f, m: VT.steady(m, percent / 100) };
    take._st.m.m = m.m; take._st.m.cues = m.cues;
    return take._st.m;
  };
  VT.cleanOf = function (doc, uid) { var c = doc.d.clean; return c && c[uid] || 0; };
  // tremble: the distance between the path and a 0.13 s wide fit of it, over the frames where the hands are nearly still
  VT.shake = function (m) {
    if (!m || m.n < 12) return null;
    var cam = m.k === VT.CAM_K, res = { mm: 0, deg: 0 }, fps = m.fps || FPS;
    [[cam ? [CAMERA[0]] : [BODY[2], BODY[4]], 'mm', 1000], [cam ? [CAMERA[1]] : [BODY[3], BODY[5]], 'deg', 180 / Math.PI]].forEach(function (z) {
      var all = [];
      z[0].forEach(function (g) {
        var x = pull(m, g), y = fit(x, 2, g.q), sp = speeds(x, g, fps), lim = g.s0;
        for (var i = 3; i < m.n - 3; i++) if (sp[i] < lim) all.push(dist(x[i], y[i], g.q));
      });
      all.sort(function (a, b) { return a - b; });
      var n = Math.floor(all.length * 0.92), sum = 0; for (var i = 0; i < n; i++) sum += all[i] * all[i];  // without the odd tracking pop
      res[z[1]] = n > 5 ? Math.sqrt(sum / n) * z[2] : 0;
    });
    return res;
  };
  // for the little chart in the cutting room: the hands' height (or the camera's aim) frame by frame
  VT.track = function (m, which) {
    if (!m || !m.n) return [];
    var K = m.k || VT.FRAME0, o = m.k === VT.CAM_K ? 1 : which === 'l' ? 15 : 8, out = [];  // your left hand drives the rig's 'r' arm (+X)
    for (var i = 0; i < m.n; i++) out.push(m.f[i * K + o]);
    return out;
  };

  /* ------------------------------------------------------------------ act a part again */
  // the stretch of film each beat covers: from its start to the next beat's start
  function region(L, i) { return { a: L.beats[i].start, b: i + 1 < L.beats.length ? L.beats[i + 1].start : L.total }; }
  VT.partPlan = function (film, aid, a, b) {
    var L = film.L, hit = [];
    if (!L.beats.length) return null;
    a = Math.max(a, L.beats[0].start); b = Math.min(b, L.total);
    if (b - a < 0.3) return null;
    L.beats.forEach(function (x, i) { var r = region(L, i); if (r.b > a + 0.01 && r.a < b - 0.01) hit.push(i); });
    if (!hit.length) return null;
    var A = L.beats[hit[0]].start, B = region(L, hit[hit.length - 1]).b;
    var clips = hit.map(function (i) { var x = L.beats[i]; return { beat: x.id, off: Math.round((x.start - A) * 1000) / 1000, dur: Math.round(x.dur * 1000) / 1000, line: x.kind === 'line' && x.who === aid, part: 1 }; });
    var tail = clips.filter(function (c) { return c.line; }).reduce(function (s, c) { return Math.max(s, c.off + c.dur + 0.15); }, 0);
    return { a: a, b: b, A: A, B: B, beats: hit.map(function (i) { return L.beats[i].id; }), clips: clips, dur: Math.max(B - A, tail), hasTake: hit.some(function (i) { return !!film.source(aid, L.beats[i]); }) };
  };
  // the hand's real turn when a pose leaves it to the forearm (no q): read from the rig
  function withHands(actor, p) {
    if (p.l && p.l.q && p.r && p.r.q) return p;
    actor.setPose(Object.assign({}, p, { face: VT.faceOf('neutral') })); actor.root.updateMatrixWorld(true);
    var rq = actor.root.getWorldQuaternion(new T.Quaternion()).invert();
    ['l', 'r'].forEach(function (k) { if (p[k] && !p[k].q) { var q = rq.clone().multiply(actor.arms[k].hand.getWorldQuaternion(new T.Quaternion())); p[k] = Object.assign({}, p[k], { q: [q.x, q.y, q.z, q.w] }); } });
    return p;
  }
  VT.withHands = withHands;
  VT.pushFrame = function (f, p, actor) {
    function v(x, n, d) { for (var i = 0; i < n; i++) f.push(x && x[i] != null ? x[i] : d ? d[i] : 0); }
    var I = [0, 0, 0, 1];
    v(p.head.p, 3); v(p.head.q, 4, I);
    ['l', 'r'].forEach(function (k) { var h = p[k] || {}, r = actor.handRest[k]; v(h.p || [r.x, r.y, r.z], 3); v(h.q, 4, I); });
    f.push(p.l && p.l.g || 0); f.push(p.r && p.r.g || 0);
    ['l', 'r'].forEach(function (k) { var h = p[k] || {}; v(h.c || VT.handCurls(h.g || 0), 4); });
  };
  function gap(p, q) { return Math.max(dist(p.head.p, q.head.p), dist(p.l.p, q.l.p) * 0.8, dist(p.r.p, q.r.p) * 0.8); }

  function monoWav(buf, limit) {  // 16-bit mono; halves the rate when a very long stretch would pass the upload limit
    var step = buf.length * 2 > (limit || 1.05e7) ? 2 : 1, src = buf.getChannelData(0), n = Math.floor(src.length / step), b = VT.audioCtx().createBuffer(1, n, buf.sampleRate / step), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = step === 1 ? src[i] : (src[i * 2] + src[i * 2 + 1]) / 2;
    return VT.wav(b);
  }
  VT.monoWav = monoWav;
  // the quietest moment within +-0.14 s of t, over every voice given as {buf, at}: where a cut is not heard
  VT.quietCut = function (t, voices, lo, hi) {
    var best = t, bv = Infinity;
    for (var x = Math.max(lo, t - 0.14); x <= Math.min(hi, t + 0.14); x += 0.01) {
      var e = 0;
      voices.forEach(function (v) {
        if (!v.buf) return;
        var d = v.buf.getChannelData(0), sr = v.buf.sampleRate, c = Math.floor((x - v.at) * sr), w = Math.floor(sr * 0.012), s = 0;
        for (var i = Math.max(0, c - w); i < Math.min(d.length, c + w); i++) s += d[i] * d[i];
        e += Math.sqrt(s / (2 * w));
      });
      e += Math.abs(x - t) * 0.004;
      if (e < bv) { bv = e; best = x; }
    }
    return best;
  };
  function loud(buf, a, b) {  // the level of the speech between a and b (seconds): the louder tenth
    if (!buf) return 0;
    var d = buf.getChannelData(0), sr = buf.sampleRate, hop = Math.floor(sr / 50), r = [];
    for (var i = Math.max(0, Math.floor(a * sr)); i + hop < Math.min(d.length, b * sr); i += hop) { var s = 0; for (var j = 0; j < hop; j++) s += d[i + j] * d[i + j]; r.push(Math.sqrt(s / hop)); }
    r.sort(function (x, y) { return x - y; });
    return r.length ? r[Math.floor(r.length * 0.9)] : 0;
  }

  /* o = {film, actor (the rig), aid, plan, uid, source, motion (the new recording, its frame 0 at film second t0), t0, buffer (new voice
     or null = keep the old voice), bufferAt (film second of the buffer's start), faces ([{t, v}] in recording time) or null, camMouth} */
  VT.spliceTake = function (o) {
    var P = o.plan, film = o.film, A = P.A, n = Math.max(2, Math.ceil(P.dur * FPS) + 1), end = o.t0 + (o.motion.n - 1) / FPS, i, t;
    var ctx = function (t) { return { t: t, seed: (o.aid.charCodeAt(2) || 7) % 13, speaking: false, talk: 0 }; };
    function old(t) { return withHands(o.actor, film.perform(o.actor, o.aid, Math.min(t, P.B - 0.001), ctx(t), true)); }
    function neu(t) { return VT.sampleMotion(o.motion, t - o.t0); }
    // the further apart the two performances are at a join, the longer the join takes (0.2 to 0.55 s), inside what was recorded
    var ja = clamp(0.2 + gap(old(P.a), neu(P.a)) * 0.9, 0.2, 0.55), jb = clamp(0.2 + gap(old(P.b), neu(P.b)) * 0.9, 0.2, 0.55);
    ja = P.a <= A + 0.02 ? 0 : Math.min(ja, P.a - A, P.a - o.t0); jb = P.b >= P.B - 0.02 ? 0 : Math.min(jb, P.B - P.b, end - P.b);
    function w(t) { return t < P.a ? (ja > 0.01 ? ease((t - P.a + ja) / ja) : 0) : t > P.b ? (jb > 0.01 ? 1 - ease((t - P.b) / jb) : 0) : 1; }
    var f = [], faces = [], anyFace = false, oldGain = 1.25;
    for (i = 0; i < n; i++) {
      t = A + i / FPS;
      var u = w(t), p = u <= 0 ? old(t) : u >= 1 ? neu(t) : VT.blendPose(old(t), neu(t), u);
      VT.pushFrame(f, p, o.actor);
      // the face: the old camera face (or the scene's feeling) outside, the new one inside
      var b = film.L.beatAt(Math.min(t, P.B - 0.001)), of = b && VT.faceAt ? film.camFace(o.aid, t, b) : null, nf = o.faces && o.faces.length ? faceNear(o.faces, t - o.t0) : null;
      if (of || nf) anyFace = true;
      faces.push({ t: i / FPS, o: of, n: nf, w: u, emo: film.emotion(o.aid, t) });
    }
    var face = null;
    if (anyFace && VT.packFace) {
      var S = faces.map(function (x) {
        var base = x.o ? VT.faceArr(x.o) : VT.faceArr(VT.feelFace(top(x.emo))), nw = x.n || (x.w > 0 && !o.faces ? base : VT.faceArr(VT.feelFace(top(x.emo))));
        return { t: x.t, v: base.map(function (v, k) { return v + (nw[k] - v) * x.w; }) };
      });
      face = VT.packFace(S, { gain: 1, mouth: false });
    }
    var out = { uid: o.uid || VT.uid('t'), actor: o.aid, source: o.source || 'desk', clips: P.clips, dur: Math.round(P.dur * 1000) / 1000, part: [P.a - A, P.b - A],
      motion: { fps: FPS, n: n, k: VT.FRAME, f: Float32Array.from(f), m: '' }, face: face, audio: null, buffer: null, mic: false, joins: { a: ja, b: jb } };
    return spliceVoice(o, P, out).then(function () {
      var m = '';
      if (out.buffer) m = VT.analyzeVoice(out.buffer, FPS);
      else for (i = 0; i < n; i++) {  // no voice on either side: the written line keeps moving the mouth
        m = ''; break;
      }
      out.motion.m = m;
      if (face && !out.buffer && o.camMouth) face.mouth = true;
      return out;
    });
  };
  function top(w) { var b = 'neutral', bv = -1; Object.keys(w || {}).forEach(function (k) { if (w[k] > bv) { bv = w[k]; b = k; } }); return b; }
  function faceNear(S, t) {
    if (t < S[0].t - 0.2 || t > S[S.length - 1].t + 0.2) return S[t < S[0].t ? 0 : S.length - 1].v;
    var lo = 0, hi = S.length - 1; while (hi - lo > 1) { var md = (lo + hi) >> 1; if (S[md].t <= t) lo = md; else hi = md; }
    var a = S[lo], b = S[hi], u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    return a.v.map(function (v, k) { return v + (b.v[k] - v) * u; });
  }
  function spliceVoice(o, P, out) {
    var film = o.film, mine = P.clips.filter(function (c) { return c.line; });
    if (!mine.length) return Promise.resolve();
    var jobs = mine.map(function (c) { var b = film.L.by[c.beat], s = film.source(o.aid, b); return s ? film.takes.load(s.uid).then(function (tk) { return tk && tk.buffer ? { buf: tk.buffer, clip: s.clip, b: b } : null; }) : Promise.resolve(null); });
    return Promise.all(jobs).then(function (olds) {
      olds = olds.filter(Boolean);
      if (!olds.length && !o.buffer) return;
      var rate = 48000, C = window.OfflineAudioContext || window.webkitOfflineAudioContext, ctx = new C(1, Math.ceil((P.dur + 0.05) * rate), rate), A = P.A, X = 0.03;
      var voices = olds.map(function (v) { return { buf: v.buf, at: v.b.start - v.clip.off }; });
      if (o.buffer) voices.push({ buf: o.buffer, at: o.bufferAt });
      var ca = P.a <= A + 0.02 ? A : VT.quietCut(P.a, voices, A, P.b), cb = P.b >= P.B - 0.02 ? A + P.dur + 1 : VT.quietCut(P.b, voices, P.a, P.B);
      out.cuts = [ca, cb];
      olds.forEach(function (v) {
        var s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = v.buf; s.connect(g); g.connect(ctx.destination);
        var at = v.b.start - A; g.gain.setValueAtTime(1, 0);
        if (o.buffer) curve(g.gain, ca - A, cb - A, X, true);
        s.start(at, v.clip.off, v.b.dur + 0.12);
      });
      if (o.buffer) {
        var lo = 0, ln = 0;
        olds.forEach(function (v) { lo = Math.max(lo, loud(v.buf, v.clip.off, v.clip.off + v.clip.dur)); });
        ln = loud(o.buffer, P.a - o.bufferAt, P.b - o.bufferAt);
        var lvl = lo > 0.004 && ln > 0.004 ? clamp(lo / ln, 0.5, 2) : 1;  // the same distance to the microphone, roughly
        out.level = lvl;
        var s2 = ctx.createBufferSource(), g2 = ctx.createGain(), g3 = ctx.createGain(); s2.buffer = o.buffer; g3.gain.value = lvl; s2.connect(g2); g2.connect(g3); g3.connect(ctx.destination);
        g2.gain.setValueAtTime(0, 0); curve(g2.gain, ca - A, cb - A, X, false);
        var st = o.bufferAt - A; if (st >= 0) s2.start(st); else s2.start(0, Math.min(-st, o.buffer.duration));
      }
      return ctx.startRendering().then(function (buf) { out.buffer = buf; out.audio = monoWav(buf); out.mic = true; });
    });
  }
  // equal power at both cuts. inside = silence between them (the old voice), else sound between them (the new one)
  function curve(p, a, b, X, inside) {
    var up = new Float32Array(24), dn = new Float32Array(24);
    for (var i = 0; i < 24; i++) { up[i] = Math.sin(i / 23 * Math.PI / 2); dn[i] = Math.cos(i / 23 * Math.PI / 2); }
    var first = inside ? dn : up, second = inside ? up : dn, a0 = a - X / 2;
    if (a0 <= 0.001) p.setValueAtTime(inside ? 0 : 1, 0); else p.setValueCurveAtTime(first, a0, X);
    if (b - X / 2 > Math.max(a0, 0) + X + 0.005) p.setValueCurveAtTime(second, b - X / 2, X);
  }

  /* ------------------------------------------------------------------ marks: start where the old take was */
  VT.startMarks = function (scene, h) {
    var g = new T.Group(); g.name = 'marks'; g.visible = false; scene.add(g);
    var mat = new T.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.85, depthTest: false, fog: false });
    var ok = new T.MeshBasicMaterial({ color: '#9be564', transparent: true, opacity: 0.9, depthTest: false, fog: false });
    var b = [0, 1, 2].map(function (i) { var m = new T.Mesh(i ? new T.SphereGeometry(0.03 * h, 14, 10) : new T.TorusGeometry(0.24 * h, 0.008 * h, 8, 32), mat); m.renderOrder = 20; g.add(m); return m; });
    return {
      group: g, near: 0,
      // old, live = poses in the character's space; root = the character's root object
      set: function (root, old, live) {
        g.visible = true; g.position.copy(root.position); g.quaternion.copy(root.quaternion);
        var n = 0;
        [old.head, old.l, old.r].forEach(function (p, i) {
          b[i].position.set(p.p[0], p.p[1], p.p[2]);
          var L = live && [live.head, live.l, live.r][i], d = L && L.p ? dist(L.p, p.p) : 9, near = d < (i ? 0.13 : 0.1) * h;
          b[i].material = near ? ok : mat; if (near) n++;
        });
        this.near = n;
      },
      first: function (on) { b[0].layers.set(on ? 3 : 0); },  // in the headset the ring would sit around your own eyes: only the film camera sees it
      hide: function () { g.visible = false; },
      dispose: function () { scene.remove(g); b.forEach(function (m) { m.geometry.dispose(); }); mat.dispose(); ok.dispose(); }
    };
  };
})();
