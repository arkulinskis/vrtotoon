/* vt-export.js: getting films out of VRtoToon, all in the browser (nothing is uploaded to export).
     VT.exportVideo(stage, {w, h, fps, subs, key, onProgress}) -> {done: Promise<{blob, mime, ext}>, cancel()}
        real-time render of the finished film (grade, letterbox, titles, subtitles) + the full sound mix, via MediaRecorder;
        key = '#00b140' etc.: green screen (no set, no floor, no title cards; the characters keep the look; Stage.setKey)
        key = 'clear': a transparent background (WebM with an alpha channel: Chrome and Edge); from / to = seconds of the film
     VT.exportFrames(stage, {w, h, fps, from, to, solo, onProgress}) -> {done: Promise<{blob, n}>, cancel()}   a .zip of
        transparent PNG pictures (every editor reads them) plus the sound mix of that stretch
     VT.exportGif(stage, {w, h, fps, from, to, clear, solo, onProgress}) -> {done: Promise<{blob, n}>, cancel()} (vt-gif.js)
     VT.exportGLB(stage, {fps}) -> Promise<{blob, info}>   glTF 2.0 binary: the set, every character as a jointed
        hierarchy with baked animation (head, hands, arms, legs, face: eyelids, brows, mouth), the film camera (cuts and
        lens changes in extras), the lights (KHR_lights_punctual). Blender imports it with File > Import > glTF.
     VT.exportGodot(stage, {fps}) -> Promise<{blob, info}>  a .zip for Godot 4: one .glb per cast member (a skinned skeleton
        with SkeletonProfileHumanoid bone names, T-pose rest, the film as one animation, the toon rigidly skinned),
        dialogue.wav, motion.json, README.txt (how to retarget onto your own characters)
     VT.mixdown(stage) -> Promise<AudioBuffer>; VT.wav(buffer) -> Blob; VT.srt(stage) -> string
     VT.blenderKit(stage, {fps}) -> Promise<Blob> a .zip: film.glb, dialogue.wav, subtitles.srt, import_vrtotoon.py, README.txt
     VT.zip([{name, data: Uint8Array | string}]) -> Blob (stored, no compression)
     VT.download(blob, name) */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  var T = window.THREE;
  if (!T) return;

  VT.download = function (blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  };
  VT.slug = function (s) { return String(s || 'film').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'film'; };
  VT.videoMime = function () {
    if (!window.MediaRecorder) return null;
    var list = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return null;
  };
  // the recorder formats that keep an alpha channel (null in Safari and Firefox: offer the PNG frames there)
  VT.alphaMime = function () {
    if (!window.MediaRecorder || !/Chrom(e|ium)\//.test(navigator.userAgent)) return null;
    return ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'].filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0] || null;
  };
  function preload(stage) {
    var d = stage.doc.d, jobs = [stage.takes.loadAll()];
    stage.film.sfx.forEach(function (x) { jobs.push(VT.sfxBuffer(x.sfx)); });
    jobs.push(VT.musicBuffer(d.music && d.music.id));
    return Promise.all(jobs);
  }

  /* ------------------------------------------------------------------ video */
  VT.exportVideo = function (stage, o) {
    o = o || {};
    var cancelled = false, rec = null, sources = [], chains = [];
    var done = preload(stage).then(function () {
      var mime = o.key === 'clear' ? VT.alphaMime() : VT.videoMime();
      if (!mime && o.key === 'clear') throw new Error('This browser can\'t record a clear background. Use Chrome or Edge, or take the PNG frames.');
      if (!mime) throw new Error('This browser can\'t record video. Try Chrome, Edge or Safari.');
      stage.pause(); stage.film.refresh();
      if (o.key && stage.setKey) stage.setKey(o.key);  // green screen: the characters on a flat key colour
      var w = o.w || 1280, h = o.h || 720, fps = o.fps || 30, t0 = VT.clamp(o.from || 0, 0, stage.total), t1 = VT.clamp(o.to || stage.total, t0 + 0.2, stage.total + 0.2), total = t1 - t0;
      if (o.solo) stage.setSolo(o.solo);
      var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      var c2 = cv.getContext('2d');
      if (o.key !== 'clear') { c2.fillStyle = '#000'; c2.fillRect(0, 0, w, h); }
      var vstream = cv.captureStream(fps);
      var ctx = VT.audioCtx(), dest = ctx.createMediaStreamDestination();
      var tracks = vstream.getVideoTracks().concat(dest.stream.getAudioTracks());
      var stream = new MediaStream(tracks), chunks = [];
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.bitrate || (w * h > 1e6 ? 8e6 : 5e6) });
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      var when = ctx.currentTime + 0.35;
      return VT.scheduleAudio(ctx, dest, stage.doc, stage.film, t0, when, sources, chains).then(function () {
        return new Promise(function (resolve, reject) {
          rec.onstop = function () {
            if (cancelled) { reject(new Error('cancelled')); return; }
            var type = mime.split(';')[0];
            resolve({ blob: new Blob(chunks, { type: type }), mime: type, ext: type.indexOf('mp4') >= 0 ? 'mp4' : 'webm' });
          };
          rec.start(1000);
          var lastT = -1;
          function step() {
            if (cancelled) { try { rec.stop(); } catch (e) {} return; }
            var t = ctx.currentTime - when;
            if (t >= total + 0.25) { setTimeout(function () { rec.stop(); }, 150); return; }
            var tt = Math.max(0, Math.min(total, t));
            if (tt !== lastT) { if (o.compose) o.compose(c2, t0 + tt); else stage.renderAt(t0 + tt, w, h, c2, { subs: o.subs, final: true }); lastT = tt; }
            if (o.onProgress) o.onProgress(Math.max(0, Math.min(1, t / total)));
            if (document.hidden) setTimeout(step, 1000 / fps); else requestAnimationFrame(step);
          }
          step();
        });
      });
    });
    return { done: done.finally(function () { if (stage.setKey) stage.setKey(null); if (o.solo) stage.setSolo(null); sources.forEach(function (s) { try { s.stop(); } catch (e) {} }); chains.forEach(function (c) { c.stop(); }); }),
      cancel: function () { cancelled = true; } };
  };

  /* every frame of a stretch, drawn one by one (not in real time, so nothing is dropped): each(ctx2d, i, n, canvas) may
     return a promise. Used by the PNG frames and the GIF. */
  VT.eachFrame = function (stage, o, each) {
    var cancelled = false;
    var done = preload(stage).then(function () {
      stage.pause(); stage.film.refresh();
      if (o.clear !== false && stage.setKey) stage.setKey('clear');
      if (o.solo) stage.setSolo(o.solo);
      var fps = o.fps || 24, t0 = VT.clamp(o.from || 0, 0, stage.total), t1 = VT.clamp(o.to || stage.total, t0 + 0.1, stage.total);
      var n = Math.max(1, Math.round((t1 - t0) * fps)), cv = document.createElement('canvas'); cv.width = o.w; cv.height = o.h;
      var c2 = cv.getContext('2d', { willReadFrequently: true }), i = 0;
      function next() {
        if (cancelled) throw new Error('cancelled');
        if (i >= n) return n;
        stage.renderAt(t0 + i / fps, o.w, o.h, c2, { subs: !!o.subs, final: true });
        return Promise.resolve(each(c2, i, n, cv)).then(function () {
          i++; if (o.onProgress) o.onProgress(i / n);
          return new Promise(function (r) { setTimeout(r, 0); }).then(next);
        });
      }
      return next();
    });
    return { done: done.finally(function () { if (stage.setKey) stage.setKey(null); if (o.solo) stage.setSolo(null); }), cancel: function () { cancelled = true; } };
  };
  VT.MAX_FRAMES = 900;  // 30 seconds at 30 fps: more would not fit in a browser's memory
  VT.exportFrames = function (stage, o) {
    var files = [], fps = o.fps || 24, t0 = o.from || 0, t1 = Math.min(o.to || stage.total, t0 + VT.MAX_FRAMES / fps), cut = (o.to || stage.total) - t1 > 0.05;
    var job = VT.eachFrame(stage, Object.assign({}, o, { fps: fps, from: t0, to: t1 }), function (c, i, n, cv) {
      return new Promise(function (res, rej) { cv.toBlob(function (b) { b ? res(b) : rej(new Error('The picture could not be saved.')); }, 'image/png'); })
        .then(function (b) { return b.arrayBuffer(); })
        .then(function (ab) { files.push({ name: 'frames/frame_' + String(i + 1).padStart(4, '0') + '.png', data: new Uint8Array(ab) }); });
    });
    return { cancel: job.cancel, done: job.done.then(function (n) {
      return VT.mixdown(stage).then(function (buf) {
        var a = Math.floor(t0 * buf.sampleRate), len = Math.max(1, Math.min(buf.length - a, Math.round((t1 - t0) * buf.sampleRate)));
        var cut2 = VT.audioCtx().createBuffer(buf.numberOfChannels, len, buf.sampleRate);
        for (var c = 0; c < buf.numberOfChannels; c++) cut2.copyToChannel(buf.getChannelData(c).subarray(a, a + len), c);
        return VT.wav(cut2).arrayBuffer();
      }).then(function (ab) {
        files.push({ name: 'sound.wav', data: new Uint8Array(ab) });
        files.push({ name: 'README.txt', data: 'Transparent PNG pictures at ' + fps + ' per second, made in VRtoToon.\n\nPremiere, DaVinci Resolve, After Effects, CapCut: import the first picture as an image sequence and set it to ' + fps + ' fps.\nBlender: Video Sequencer, Add, Image/Sequence, select all.\nffmpeg: ffmpeg -framerate ' + fps + ' -i frames/frame_%04d.png -i sound.wav -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le out.mov\n' });
        return { blob: VT.zip(files), n: n, cut: cut };
      });
    }) };
  };

  /* ------------------------------------------------------------------ audio out */
  VT.mixdown = function (stage, o) {
    o = o || {};
    return preload(stage).then(function () {
      var rate = 48000, total = stage.total, ctx = new OfflineAudioContext(2, Math.ceil(rate * total), rate);
      var sources = [], chains = [];
      var doc = stage.doc;
      if (o.dialogueOnly) doc = new VT.Doc(Object.assign(JSON.parse(stage.doc.json()), { sfx: [], music: { id: 'none' } }));
      var film = o.dialogueOnly ? new VT.Film(doc, stage.takes) : stage.film;
      return VT.scheduleAudio(ctx, ctx.destination, doc, film, 0, 0, sources, chains).then(function () { return ctx.startRendering(); });
    });
  };
  VT.wav = function (buf) {
    var ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate, bytes = 44 + n * ch * 2;
    var ab = new ArrayBuffer(bytes), v = new DataView(ab), p = 0;
    function s(str) { for (var i = 0; i < str.length; i++) v.setUint8(p++, str.charCodeAt(i)); }
    function u32(x) { v.setUint32(p, x, true); p += 4; } function u16(x) { v.setUint16(p, x, true); p += 2; }
    s('RIFF'); u32(bytes - 8); s('WAVE'); s('fmt '); u32(16); u16(1); u16(ch); u32(rate); u32(rate * ch * 2); u16(ch * 2); u16(16); s('data'); u32(n * ch * 2);
    var data = []; for (var c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    for (var i = 0; i < n; i++) for (var k = 0; k < ch; k++) { var x = Math.max(-1, Math.min(1, data[k][i])); v.setInt16(p, x < 0 ? x * 32768 : x * 32767, true); p += 2; }
    return new Blob([ab], { type: 'audio/wav' });
  };
  function stamp(t) {
    var ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000;
    function z(x, n) { x = String(x); while (x.length < n) x = '0' + x; return x; }
    return z(h, 2) + ':' + z(m, 2) + ':' + z(s, 2) + ',' + z(r, 3);
  }
  VT.srt = function (stage) {
    var out = [], n = 1;
    stage.film.L.beats.forEach(function (b) {
      if (b.kind !== 'line' || !b.text) return;
      var a = stage.doc.actor(b.who);
      out.push(n++ + '\n' + stamp(b.start) + ' --> ' + stamp(b.end + 0.1) + '\n' + (a ? a.name + ': ' : '') + b.text + '\n');
    });
    return out.join('\n');
  };

  /* ------------------------------------------------------------------ zip (stored) */
  var CRC = null;
  function crc32(u8) {
    if (!CRC) { CRC = new Uint32Array(256); for (var i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[i] = c >>> 0; } }
    var x = 0xFFFFFFFF; for (var j = 0; j < u8.length; j++) x = CRC[(x ^ u8[j]) & 255] ^ (x >>> 8);
    return (x ^ 0xFFFFFFFF) >>> 0;
  }
  VT.zip = function (files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, name = enc.encode(f.name), crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h.buffer, name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(c.buffer, name);
      offset += 30 + name.length + data.length;
    });
    var size = central.reduce(function (a, b) { return a + (b.byteLength || b.length); }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [e.buffer]), { type: 'application/zip' });
  };

  /* ------------------------------------------------------------------ glTF 2.0 binary */
  function Gltf() {
    this.j = { asset: { version: '2.0', generator: 'VRtoToon' }, scene: 0, scenes: [{ name: 'Film', nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [], animations: [], cameras: [], textures: [], images: [], samplers: [] };
    this.bin = []; this.len = 0; this.geo = {}; this.mats = {};
  }
  Gltf.prototype.view = function (typed, target) {
    var bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - (this.len % 4)) % 4;
    if (pad) { this.bin.push(new Uint8Array(pad)); this.len += pad; }
    var v = { buffer: 0, byteOffset: this.len, byteLength: bytes.length }; if (target) v.target = target;
    this.bin.push(bytes); this.len += bytes.length;
    this.j.bufferViews.push(v); return this.j.bufferViews.length - 1;
  };
  Gltf.prototype.acc = function (typed, type, comp, target, minmax) {
    var n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    var a = { bufferView: this.view(typed, target), componentType: comp, count: typed.length / n, type: type };
    if (minmax) {
      var mn = [], mx = [];
      for (var k = 0; k < n; k++) { mn.push(Infinity); mx.push(-Infinity); }
      for (var i = 0; i < typed.length; i++) { var c = i % n; if (typed[i] < mn[c]) mn[c] = typed[i]; if (typed[i] > mx[c]) mx[c] = typed[i]; }
      a.min = mn; a.max = mx;
    }
    this.j.accessors.push(a); return this.j.accessors.length - 1;
  };
  Gltf.prototype.material = function (m) {
    var key = m.uuid;
    if (this.mats[key] != null) return this.mats[key];
    var col = m.color || new T.Color(1, 1, 1), op = m.transparent ? (m.opacity == null ? 1 : m.opacity) : 1;
    var mat = { name: (m.userData && m.userData.vtColor) || m.type, pbrMetallicRoughness: { baseColorFactor: [col.r, col.g, col.b, op], metallicFactor: 0, roughnessFactor: 0.85 }, doubleSided: m.side === T.DoubleSide || m.side === T.BackSide };
    if (op < 1) mat.alphaMode = 'BLEND';
    if (m.emissive && (m.emissive.r + m.emissive.g + m.emissive.b) > 0) mat.emissiveFactor = [Math.min(1, m.emissive.r * (m.emissiveIntensity || 1)), Math.min(1, m.emissive.g * (m.emissiveIntensity || 1)), Math.min(1, m.emissive.b * (m.emissiveIntensity || 1))];
    if (m.isMeshBasicMaterial) { mat.extensions = { KHR_materials_unlit: {} }; this.used('KHR_materials_unlit'); }
    if (m.map && m.map.image && m.map.image.toDataURL) {
      var url = m.map.image.toDataURL('image/png'), raw = atob(url.split(',')[1]), u8 = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
      this.j.images.push({ bufferView: this.view(u8), mimeType: 'image/png' });
      if (!this.j.samplers.length) this.j.samplers.push({ wrapS: 10497, wrapT: 10497 });
      this.j.textures.push({ source: this.j.images.length - 1, sampler: 0 });
      var info = { index: this.j.textures.length - 1 };
      var rep = m.map.repeat;
      if (rep && (rep.x !== 1 || rep.y !== 1)) { info.extensions = { KHR_texture_transform: { scale: [rep.x, rep.y] } }; this.used('KHR_texture_transform'); }
      mat.pbrMetallicRoughness.baseColorTexture = info;
    }
    this.j.materials.push(mat);
    return (this.mats[key] = this.j.materials.length - 1);
  };
  Gltf.prototype.used = function (ext) { this.j.extensionsUsed = this.j.extensionsUsed || []; if (this.j.extensionsUsed.indexOf(ext) < 0) this.j.extensionsUsed.push(ext); };
  Gltf.prototype.mesh = function (o) {
    var g = o.geometry, key = g.uuid + '|' + o.material.uuid;
    if (this.geo[key] != null) return this.geo[key];
    var at = g.attributes, prim = { attributes: {}, material: this.material(o.material) };
    prim.attributes.POSITION = this.acc(new Float32Array(at.position.array), 'VEC3', 5126, 34962, true);
    if (at.normal) prim.attributes.NORMAL = this.acc(new Float32Array(at.normal.array), 'VEC3', 5126, 34962);
    if (at.uv && o.material.map) prim.attributes.TEXCOORD_0 = this.acc(flipV(at.uv.array), 'VEC2', 5126, 34962);
    if (g.index) { var big = at.position.count > 65535; prim.indices = this.acc(big ? new Uint32Array(g.index.array) : new Uint16Array(g.index.array), 'SCALAR', big ? 5125 : 5123, 34963); }
    this.j.meshes.push({ name: o.name || 'mesh', primitives: [prim] });
    return (this.geo[key] = this.j.meshes.length - 1);
  };
  function flipV(a) { var o = new Float32Array(a.length); for (var i = 0; i < a.length; i += 2) { o[i] = a[i]; o[i + 1] = 1 - a[i + 1]; } return o; }
  Gltf.prototype.glb = function () {
    var json = new TextEncoder().encode(JSON.stringify(this.j)), jpad = (4 - json.length % 4) % 4;
    var bpad = (4 - this.len % 4) % 4, binLen = this.len + bpad;
    var total = 12 + 8 + json.length + jpad + 8 + binLen, out = new Uint8Array(total), v = new DataView(out.buffer), p = 0;
    v.setUint32(p, 0x46546C67, true); v.setUint32(p + 4, 2, true); v.setUint32(p + 8, total, true); p += 12;
    v.setUint32(p, json.length + jpad, true); v.setUint32(p + 4, 0x4E4F534A, true); p += 8;
    out.set(json, p); p += json.length; for (var i = 0; i < jpad; i++) out[p++] = 0x20;
    v.setUint32(p, binLen, true); v.setUint32(p + 4, 0x004E4942, true); p += 8;
    this.bin.forEach(function (b) { out.set(b, p); p += b.length; });
    return out;
  };
  function keepNode(o) {
    if (o.userData.outline || o.userData.fx || o.isPoints || o.isLine || o.isLineSegments || o.isLight) return false;
    if (o.name === 'lights' || o.name === 'helpers' || o.name === 'hud') return false;
    if (o.isMesh && o.material && o.material.isShaderMaterial) return false;
    return true;
  }
  VT.exportGLB = function (stage, o) {
    o = o || {};
    return stage.takes.loadAll().then(function () {
      stage.pause(); stage.film.refresh();
      var G = new Gltf(), fps = o.fps || 24, total = stage.total, N = Math.max(2, Math.ceil(total * fps) + 1);
      var nodeOf = new Map(), animated = [];
      function add(obj, parentIdx, track) {
        if (!keepNode(obj)) return;
        if (!obj.visible && !track) return;
        var n = { name: (obj.name || obj.type) + '' };
        obj.updateMatrix();
        var p = obj.position, q = obj.quaternion, s = obj.scale;
        n.translation = [p.x, p.y, p.z]; n.rotation = [q.x, q.y, q.z, q.w]; n.scale = [s.x, s.y, s.z];
        if (obj.isMesh) n.mesh = G.mesh(obj);
        G.j.nodes.push(n);
        var idx = G.j.nodes.length - 1;
        nodeOf.set(obj, idx);
        if (parentIdx == null) G.j.scenes[0].nodes.push(idx);
        else { var par = G.j.nodes[parentIdx]; (par.children = par.children || []).push(idx); }
        if (track) animated.push({ obj: obj, idx: idx, T: new Float32Array(N * 3), R: new Float32Array(N * 4), S: new Float32Array(N * 3), V: new Uint8Array(N) });
        obj.children.forEach(function (c) { add(c, idx, track); });
      }
      // the set (static) and the actors (animated); the scene's own XR scale is ignored
      var setRoot = { name: 'Set_' + stage.doc.d.set };
      G.j.nodes.push(setRoot); G.j.scenes[0].nodes.push(G.j.nodes.length - 1);
      var setIdx = G.j.nodes.length - 1;
      stage.set.group.children.forEach(function (c) { add(c, setIdx, false); });
      stage.pose(0);
      var castRoot = { name: 'Cast' }; G.j.nodes.push(castRoot); G.j.scenes[0].nodes.push(G.j.nodes.length - 1);
      var castIdx = G.j.nodes.length - 1;
      stage.doc.d.cast.forEach(function (c) { var a = stage.actors[c.id]; if (a) { a.root.name = c.name; add(a.root, castIdx, true); } });
      // the film camera
      var cam = stage.cam, ar = VT.aspectOf(stage.aspectId()).r;
      G.j.cameras.push({ type: 'perspective', name: 'FilmCam', perspective: { yfov: 38 * Math.PI / 180, aspectRatio: ar, znear: 0.05, zfar: 200 } });
      G.j.nodes.push({ name: 'FilmCam', camera: 0 });
      var camIdx = G.j.nodes.length - 1; G.j.scenes[0].nodes.push(camIdx);
      var camTrack = { obj: cam, idx: camIdx, T: new Float32Array(N * 3), R: new Float32Array(N * 4), S: new Float32Array(N * 3), V: new Uint8Array(N), cam: true };
      animated.push(camTrack);
      var fovKeys = [], cuts = [], lastShot = null;
      // lights
      var lights = [];
      stage.set.lights.children.forEach(function (l) {
        if (!l.isDirectionalLight && !l.isPointLight) return;
        var def = { name: l.name, type: l.isPointLight ? 'point' : 'directional', color: [l.color.r, l.color.g, l.color.b], intensity: l.intensity * (l.isPointLight ? 40 : 1) };
        if (l.isPointLight && l.distance) def.range = l.distance;
        lights.push(def);
        var node = { name: 'Light_' + l.name, translation: [l.position.x, l.position.y, l.position.z], extensions: { KHR_lights_punctual: { light: lights.length - 1 } } };
        if (l.isDirectionalLight) { var m = new T.Matrix4().lookAt(l.position, l.target.position, new T.Vector3(0, 1, 0)), qq = new T.Quaternion().setFromRotationMatrix(m); node.rotation = [qq.x, qq.y, qq.z, qq.w]; }
        G.j.nodes.push(node); G.j.scenes[0].nodes.push(G.j.nodes.length - 1);
      });
      if (lights.length) { G.j.extensions = { KHR_lights_punctual: { lights: lights } }; G.used('KHR_lights_punctual'); }
      // bake every frame
      for (var f = 0; f < N; f++) {
        var t = Math.min(total, f / fps);
        stage.pose(t);
        animated.forEach(function (a) {
          var p = a.obj.position, q = a.obj.quaternion, s = a.obj.scale;
          a.T.set([p.x, p.y, p.z], f * 3); a.R.set([q.x, q.y, q.z, q.w], f * 4); a.S.set([s.x, s.y, s.z], f * 3); a.V[f] = a.obj.visible ? 1 : 0;
        });
        var sh = stage.camShot;
        fovKeys.push([f, Math.round(cam.fov * 100) / 100]);
        var sid = sh && sh.shot ? sh.shot.id : 'none';
        if (sid !== lastShot) { cuts.push([f, sh ? sh.type : 'wide']); lastShot = sid; }
      }
      // channels (constant ones are dropped; mouth / lids that switch visibility become scale 0)
      var times = new Float32Array(N); for (var i = 0; i < N; i++) times[i] = i / fps;
      var tAcc = G.acc(times, 'SCALAR', 5126, null, true);
      var anim = { name: VT.slug(stage.doc.d.title), samplers: [], channels: [] };
      function constant(arr, n) { for (var i = n; i < arr.length; i++) if (Math.abs(arr[i] - arr[i % n]) > 1e-5) return false; return true; }
      animated.forEach(function (a) {
        for (var k = 0; k < N; k++) if (!a.V[k]) { a.S[k * 3] = a.S[k * 3 + 1] = a.S[k * 3 + 2] = 0.0001; }
        [['translation', a.T, 3, 'VEC3'], ['rotation', a.R, 4, 'VEC4'], ['scale', a.S, 3, 'VEC3']].forEach(function (ch) {
          if (constant(ch[1], ch[2])) return;
          anim.samplers.push({ input: tAcc, output: G.acc(ch[1], ch[3], 5126), interpolation: a.cam ? 'STEP' : 'LINEAR' });
          anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: a.idx, path: ch[0] } });
        });
      });
      if (anim.channels.length) G.j.animations.push(anim);
      ['textures', 'images', 'samplers', 'cameras', 'animations'].forEach(function (k) { if (!G.j[k].length) delete G.j[k]; });
      G.j.buffers = [{ byteLength: G.len + ((4 - G.len % 4) % 4) }];
      G.j.scenes[0].extras = { vrtotoon: { title: stage.doc.d.title, fps: fps, frames: N, fov: fovKeys.filter(function (k, i) { return i === 0 || k[1] !== fovKeys[i - 1][1]; }), cuts: cuts, set: stage.doc.d.set, grade: stage.doc.d.look.grade, aspect: stage.aspectId() } };
      stage.pose(stage.time); stage._dirty = true;
      var bytes = G.glb();
      return { blob: new Blob([bytes], { type: 'model/gltf-binary' }), info: { frames: N, nodes: G.j.nodes.length, meshes: G.j.meshes.length, channels: anim.channels.length, bytes: bytes.length, cuts: cuts.length } };
    });
  };

  /* ------------------------------------------------------------------ motion for Godot
     One .glb per cast member: a real skinned skeleton named with Godot's SkeletonProfileHumanoid bones (Root, Hips, Spine,
     Chest, Neck, Head, LeftShoulder, LeftUpperArm ... LeftIndexProximal ... RightFoot), its rest pose a T-pose with palms down, and the
     whole film baked as one animation. So Godot's importer maps the bones by itself (Retarget > Bone Map > Humanoid) and the
     motion plays on ANY humanoid character in a Godot project. The toon comes along, rigidly skinned, so the file also
     plays as it is; parts that move on their own (mouth, lids, brows, tail, cape) are extra bones with their own tracks.
     Character space: +Z forward, +X the character's left (glTF and Godot's model-front convention). */
  var GD_FINGERS = ['Index', 'Middle', 'Ring'];
  function gdSafe(s) { return String(s || 'part').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'part'; }
  // the logical tree of one actor: merges (finger knuckle + first segment), a Chest between the torso and the arms/neck,
  // small constant offsets so no humanoid bone has zero length (Hips and Head never rotate, so moving them is exact)
  function gdTree(a) {
    var names = new Map(), merge = new Map(), nodes = [];
    names.set(a.root, 'Root'); names.set(a.hips, 'Hips'); names.set(a.torso, 'Spine'); names.set(a.neck, 'Neck'); names.set(a.head, 'Head');
    [['r', 'Left'], ['l', 'Right']].forEach(function (k) {
      var A = a.arms[k[0]], L = a.legs[k[0]], S = k[1];   // 'r' sits on +X = the character's left (see vt-cast.js)
      names.set(A.upper, S + 'UpperArm'); names.set(A.fore, S + 'LowerArm'); names.set(A.hand, S + 'Hand');
      if (A.H && A.H.f) {
        A.H.f.forEach(function (F, i) { merge.set(F.root, F.a); names.set(F.root, S + GD_FINGERS[i] + 'Proximal'); names.set(F.b, S + GD_FINGERS[i] + 'Intermediate'); });
        merge.set(A.H.th.root, A.H.th.a); names.set(A.H.th.root, S + 'ThumbMetacarpal'); names.set(A.H.th.b, S + 'ThumbProximal');
      }
      names.set(L.thigh, S + 'UpperLeg'); names.set(L.shin, S + 'LowerLeg'); names.set(L.foot, S + 'Foot');
    });
    if (a.tail) names.set(a.tail, 'Tail');
    if (a.cape) names.set(a.cape, 'Cape');
    var P = a.P, hipDrop = P.torsoH * 0.2, headUp = a.headC * 0.45, chestY = P.torsoH * 0.45;
    var chestKids = [a.neck, a.arms.l.upper, a.arms.r.upper];
    function push(n) { nodes.push(n); return n; }
    function walk(obj, parent, addT) {
      if (!keepNode(obj)) return;
      var own = obj === a.hips ? new T.Vector3(0, -hipDrop, 0) : obj === a.head ? new T.Vector3(0, headUp, 0) : null;
      var t = addT ? addT.clone() : new T.Vector3();
      if (own) t.add(own);
      var m = merge.get(obj) || null;
      var n = push({ obj: obj, m: m, name: names.get(obj) || null, parent: parent, addT: t, mesh: obj.isMesh ? obj : null });
      var kids = (m || obj).children, back = own ? own.clone().negate() : null;
      if (obj === a.torso) {
        var chest = push({ obj: null, name: 'Chest', parent: n, fixT: new T.Vector3(0, chestY, 0) });
        kids.forEach(function (c) {
          if (c === a.arms.l.upper || c === a.arms.r.upper) {
            // a collarbone (Godot's profile requires LeftShoulder / RightShoulder): a third of the way out, never rotating
            var at = new T.Vector3(c.position.x * 0.3, c.position.y - chestY, 0);
            var sh = push({ obj: null, name: c === a.arms.r.upper ? 'LeftShoulder' : 'RightShoulder', parent: chest, fixT: at });
            walk(c, sh, new T.Vector3(0, -chestY, 0).sub(at));
          } else if (chestKids.indexOf(c) >= 0) walk(c, chest, new T.Vector3(0, -chestY, 0));
          else walk(c, n, back);
        });
      } else kids.forEach(function (c) { walk(c, n, back); });
    }
    walk(a.root, null, null);
    return nodes;
  }
  var _gq = new T.Quaternion(), _gv = new T.Vector3(), _gs = new T.Vector3();
  function gdLocal(n, out) {
    if (!n.obj) return out.compose(n.fixT, _gq.identity(), _gs.set(1, 1, 1));
    var o = n.obj;
    _gv.copy(o.position).add(n.addT); _gq.copy(o.quaternion); _gs.copy(o.scale);
    if (n.m) { _gq.multiply(n.m.quaternion); _gs.multiply(n.m.scale); }
    return out.compose(_gv, _gq, _gs);
  }
  // the T-pose the skeleton rests in (the film itself is not touched: stage.pose() puts every part back)
  function gdRestPose(a) {
    a.setPose({});
    var qz = new T.Quaternion(), qx = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
    ['l', 'r'].forEach(function (k) {
      var A = a.arms[k];
      qz.setFromAxisAngle(new T.Vector3(0, 0, 1), A.side * Math.PI / 2);   // arm straight out to its side
      A.upper.quaternion.copy(qx).multiply(qz);                               // ... then palm down
      A.fore.quaternion.identity(); A.hand.quaternion.identity();
      if (A.H && A.H.f) a._handShape(A.H, 0, [0, 0, 0, 0]);
    });
  }
  function gdSame(m1, m2) { for (var i = 0; i < 16; i++) if (Math.abs(m1.elements[i] - m2.elements[i]) > 1e-5) return false; return true; }
  // 1. an actor's tree and its rest (bind) pose
  function gdPrep(a, N) {
    var nodes = gdTree(a);
    gdRestPose(a);
    nodes.forEach(function (n) {
      n.bind = n.parent ? gdLocal(n, new T.Matrix4()) : new T.Matrix4();   // Root rests at the origin
      n.bindVis = n.obj ? n.obj.visible : true;
      n.L = new Float32Array(N * 16); n.V = new Uint8Array(N);
    });
    return nodes;
  }
  // 2. one frame (after stage.pose)
  var _gr = new T.Matrix4();
  function gdRecord(nodes, f) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      gdLocal(n, _gr); n.L.set(_gr.elements, f * 16); n.V[f] = !n.obj || n.obj.visible ? 1 : 0;
    }
  }
  // 3-5. the recorded actor -> {bytes (its .glb), bones, channels, json}
  function gdBuild(stage, nodes, label, frames, fps) {
    var N = frames.length, f, tmp = new T.Matrix4();
    // 3. which nodes need a bone: humanoid ones, and anything that moves, scales or blinks on and off
    nodes.forEach(function (n) {
      var moves = false, seen = n.bindVis;
      for (f = 0; f < N; f++) {
        if (n.V[f]) seen = true;
        if (moves) continue;
        if (n.V[f] !== (n.bindVis ? 1 : 0)) moves = true;
        else if (n.parent) { tmp.fromArray(n.L, f * 16); if (!gdSame(tmp, n.bind)) moves = true; }
      }
      n.gone = !seen || !!(n.parent && n.parent.gone);
      n.bone = !n.gone && (!!n.name || moves);
    });
    // 4. bones: names, parents, bind matrices (Abind = from this node to the nearest bone above it)
    var bones = [], used = {};
    function uname(s) { var b = gdSafe(s), k = b, j = 2; while (used[k]) k = b + '_' + (j++); used[k] = 1; return k; }
    nodes.forEach(function (n) {
      if (n.gone) return;
      var p = n.parent;
      n.boneUp = p ? (p.bone ? p : p.boneUp) : null;
      n.Abind = p && !p.bone ? p.Abind.clone().multiply(n.bind) : n.bind.clone();
      if (n.bone) {
        n.b = bones.length; bones.push(n);
        n.gname = n.name ? uname(n.name) : uname((n.boneUp ? n.boneUp.gname : 'Root') + '_' + (n.obj.name || (n.mesh ? 'part' : 'joint')));
        n.W = n.boneUp ? n.boneUp.W.clone().multiply(n.Abind) : n.Abind.clone();
      }
    });
    // 5. glTF: an armature node holding the skeleton and the skinned toon
    var G = new Gltf();
    G.j.scenes[0].name = label;
    G.j.nodes.push({ name: label, children: [] });
    G.j.scenes[0].nodes.push(0);
    bones.forEach(function (n) {
      var tt = new T.Vector3(), qq = new T.Quaternion(), ss = new T.Vector3(); n.Abind.decompose(tt, qq, ss);
      n.rest = [tt.x, tt.y, tt.z, qq.x, qq.y, qq.z, qq.w, ss.x, ss.y, ss.z];
      G.j.nodes.push({ name: n.gname, translation: n.rest.slice(0, 3), rotation: n.rest.slice(3, 7), scale: n.rest.slice(7, 10) });
      n.node = G.j.nodes.length - 1;
    });
    bones.forEach(function (n) {
      var parent = G.j.nodes[n.boneUp ? n.boneUp.node : 0];
      (parent.children = parent.children || []).push(n.node);
    });
    // geometry: every part that is ever seen, rigidly skinned to its bone, in skeleton space at the T-pose
    var byMat = {}, order = [], nm3 = new T.Matrix3(), vv = new T.Vector3(), M = new T.Matrix4();
    nodes.forEach(function (n) {
      if (n.gone || !n.mesh || !n.mesh.geometry || Array.isArray(n.mesh.material)) return;
      var owner = n.bone ? n : n.boneUp, g = n.mesh.geometry, at = g.attributes;
      if (!owner || !at.position) return;
      M.copy(owner.W); if (!n.bone) M.multiply(n.Abind);
      nm3.getNormalMatrix(M);
      var mi = G.material(n.mesh.material), tex = !!n.mesh.material.map;
      var B = byMat[mi];
      if (!B) { B = byMat[mi] = { p: [], n: [], uv: [], j: [], idx: [], count: 0, tex: tex }; order.push(mi); }
      var cnt = at.position.count, base = B.count;
      for (var k = 0; k < cnt; k++) {
        vv.fromBufferAttribute(at.position, k).applyMatrix4(M); B.p.push(vv.x, vv.y, vv.z);
        if (at.normal) { vv.fromBufferAttribute(at.normal, k).applyMatrix3(nm3).normalize(); B.n.push(vv.x, vv.y, vv.z); } else B.n.push(0, 1, 0);
        if (tex) { if (at.uv) B.uv.push(at.uv.getX(k), 1 - at.uv.getY(k)); else B.uv.push(0, 0); }
        B.j.push(owner.b);
      }
      var flip = M.determinant() < 0, ix = g.index ? g.index.array : null, len = ix ? ix.length : cnt;
      for (var q = 0; q + 2 < len; q += 3) {
        var i0 = ix ? ix[q] : q, i1 = ix ? ix[q + 1] : q + 1, i2 = ix ? ix[q + 2] : q + 2;
        if (flip) B.idx.push(base + i0, base + i2, base + i1); else B.idx.push(base + i0, base + i1, base + i2);
      }
      B.count += cnt;
    });
    var prims = order.map(function (mi) {
      var B = byMat[mi], w = new Float32Array(B.count * 4), jj = new Uint16Array(B.count * 4);
      for (var k = 0; k < B.count; k++) { w[k * 4] = 1; jj[k * 4] = B.j[k]; }
      var pr = { material: mi, attributes: {
        POSITION: G.acc(new Float32Array(B.p), 'VEC3', 5126, 34962, true), NORMAL: G.acc(new Float32Array(B.n), 'VEC3', 5126, 34962),
        JOINTS_0: G.acc(jj, 'VEC4', 5123, 34962), WEIGHTS_0: G.acc(w, 'VEC4', 5126, 34962) } };
      if (B.tex) pr.attributes.TEXCOORD_0 = G.acc(new Float32Array(B.uv), 'VEC2', 5126, 34962);
      var big = B.count > 65535;
      pr.indices = G.acc(big ? new Uint32Array(B.idx) : new Uint16Array(B.idx), 'SCALAR', big ? 5125 : 5123, 34963);
      return pr;
    });
    var ibm = new Float32Array(bones.length * 16);
    bones.forEach(function (n, k) { ibm.set(tmp.copy(n.W).invert().elements, k * 16); });
    G.j.skins = [{ name: label + '_skeleton', joints: bones.map(function (n) { return n.node; }), skeleton: bones[0].node, inverseBindMatrices: G.acc(ibm, 'MAT4', 5126) }];
    if (prims.length) {
      G.j.meshes.push({ name: label + '_toon', primitives: prims });
      G.j.nodes.push({ name: label + '_toon', mesh: 0, skin: 0 });
      G.j.nodes[0].children.push(G.j.nodes.length - 1);
    }
    // the animation: each bone's local TRS per frame (hidden parts shrink to nothing); tracks that never leave the rest are dropped
    var times = new Float32Array(N); for (f = 0; f < N; f++) times[f] = frames[f] - frames[0];
    var tAcc = G.acc(times, 'SCALAR', 5126, null, true), anim = { name: VT.slug(stage.doc.d.title), samplers: [], channels: [] };
    var A = new T.Matrix4(), tt2 = new T.Vector3(), qq2 = new T.Quaternion(), ss2 = new T.Vector3();
    bones.forEach(function (n) {
      var folded = []; for (var c = n.parent; c && !c.bone; c = c.parent) folded.unshift(c);   // constant nodes between
      var Tt = new Float32Array(N * 3), Rr = new Float32Array(N * 4), Ss = new Float32Array(N * 3);
      for (f = 0; f < N; f++) {
        A.identity(); folded.forEach(function (c2) { A.multiply(c2.bind); });
        A.multiply(tmp.fromArray(n.L, f * 16));
        A.decompose(tt2, qq2, ss2);
        if (f && (qq2.x * Rr[f * 4 - 4] + qq2.y * Rr[f * 4 - 3] + qq2.z * Rr[f * 4 - 2] + qq2.w * Rr[f * 4 - 1]) < 0) { qq2.x = -qq2.x; qq2.y = -qq2.y; qq2.z = -qq2.z; qq2.w = -qq2.w; }
        if (!n.V[f]) ss2.set(0.0001, 0.0001, 0.0001);
        Tt.set([tt2.x, tt2.y, tt2.z], f * 3); Rr.set([qq2.x, qq2.y, qq2.z, qq2.w], f * 4); Ss.set([ss2.x, ss2.y, ss2.z], f * 3);
      }
      [['translation', Tt, 3, 'VEC3', 0], ['rotation', Rr, 4, 'VEC4', 3], ['scale', Ss, 3, 'VEC3', 7]].forEach(function (ch) {
        var arr = ch[1], w = ch[2], still = true;
        for (var k = 0; k < arr.length && still; k++) {
          var r = n.rest[ch[4] + (k % w)];
          if (Math.abs(arr[k] - r) > 1e-5) still = false;
        }
        if (still) return;
        anim.samplers.push({ input: tAcc, output: G.acc(arr, ch[3], 5126), interpolation: 'LINEAR' });
        anim.channels.push({ sampler: anim.samplers.length - 1, target: { node: n.node, path: ch[0] } });
      });
    });
    if (anim.channels.length) G.j.animations.push(anim);
    ['textures', 'images', 'samplers', 'cameras', 'animations', 'meshes'].forEach(function (k) { if (!G.j[k].length) delete G.j[k]; });
    G.j.scenes[0].extras = { vrtotoon: { actor: label, fps: fps, frames: N, bones: bones.length, humanoid: 'SkeletonProfileHumanoid' } };
    G.j.buffers = [{ byteLength: G.len + ((4 - G.len % 4) % 4) }];
    return { bytes: G.glb(), bones: bones.length, channels: anim.channels.length, json: G.j };
  }
  var GODOT_README = [
    '{title} - motion for Godot, made with VRtoToon',
    '',
    'What is in here',
    '  <name>.glb     one file per cast member: a humanoid skeleton + the whole film as one animation ("{anim}"),',
    '                 {fps} frames a second, {secs} s. The toon character comes along, so the file plays as it is.',
    '  dialogue.wav   every recorded line, in sync with the animations (0 s = frame 0).',
    '  motion.json    frame rate, length and which file is which character.',
    '',
    'Play it as it is (Godot 4.x)',
    '  1. Copy this folder into your Godot project.',
    '  2. Drag a .glb into a scene. It brings an AnimationPlayer: pick "{anim}" and press play.',
    '',
    'Put the motion on your own character',
    '  The bones already use Godot\'s humanoid names (Root, Hips, Spine, Chest, Neck, Head, LeftShoulder, LeftUpperArm,',
    '  LeftHand, LeftIndexProximal ... RightFoot), so Godot maps them by itself.',
    '  1. Double-click the VRtoToon .glb > Advanced Import Settings > click Skeleton3D.',
    '     Retarget > Bone Map > New BoneMap > Profile: New SkeletonProfileHumanoid. The bones turn green.',
    '     Leave Rest Fixer on (Overwrite Axis, Fix Silhouette). Then click the animation "{anim}" and tick',
    '     Save to File, so it is kept as a .res animation you can reuse.',
    '  2. Do the same Bone Map step on your own character\'s model (Mixamo, VRM and Blender rigs all work).',
    '  3. In your character\'s AnimationPlayer: Animation > Manage Animations > load that animation.',
    '     Both skeletons are now called GeneralSkeleton with the same bone names, so it just plays.',
    '',
    'Walking',
    '  The Root bone carries where the character walks on the set. For root motion: AnimationTree >',
    '  Root Motion Track = %GeneralSkeleton:Root, then move your CharacterBody3D with get_root_motion_position().',
    '  Without that, the character walks exactly as in the film (measured from the centre of the set).',
    '',
    'Good to know',
    '  - Fingers: thumb, index, middle and ring (cartoon hands have no little finger).',
    '  - The face (mouth, lids, brows) moves as extra bones on the toon; it does not carry over to other characters.',
    '  - Forward is +Z, the character\'s left is +X, 1 unit = 1 metre.'
  ].join('\n');
  // stage -> Promise<{blob: .zip, info: {actors, bones, channels, frames}}>; o.fps (30), o.keepJson (tests: info.json / info.glb [castId])
  VT.exportGodot = function (stage, o) {
    o = o || {};
    var fps = o.fps || 30;
    return stage.takes.loadAll().then(function () {
      stage.pause(); stage.film.refresh();
      var total = stage.total, N = Math.max(2, Math.ceil(total * fps) + 1), frames = [];
      for (var f = 0; f < N; f++) frames.push(Math.min(total, f / fps));
      var files = [], cast = [], taken = {}, info = { actors: 0, bones: 0, channels: 0, frames: N, seconds: total };
      var d = stage.doc.d, anim = VT.slug(d.title);
      var crew = d.cast.filter(function (c) { return stage.actors[c.id]; }).map(function (c) { return { c: c, nodes: gdPrep(stage.actors[c.id], N) }; });
      for (f = 0; f < N; f++) {
        stage.pose(frames[f]);
        crew.forEach(function (w) { gdRecord(w.nodes, f); });
      }
      crew.forEach(function (w) {
        var c = w.c, label = gdSafe(c.name), file = VT.slug(c.name), k = 2;
        while (taken[file]) file = VT.slug(c.name) + '-' + (k++);
        taken[file] = 1;
        var r = gdBuild(stage, w.nodes, label, frames, fps);
        files.push({ name: file + '.glb', data: r.bytes });
        cast.push({ name: c.name, file: file + '.glb', character: c.char, bones: r.bones });
        info.actors++; info.bones += r.bones; info.channels += r.channels;
        if (o.keepJson) { (info.json = info.json || {})[c.id] = r.json; (info.glb = info.glb || {})[c.id] = r.bytes; }
      });
      stage.pose(stage.time); stage._dirty = true;
      return VT.mixdown(stage, { dialogueOnly: true }).then(function (buf) {
        return VT.wav(buf).arrayBuffer().then(function (wav) {
          var readme = GODOT_README.replace(/\{title\}/g, d.title || 'Film').replace(/\{anim\}/g, anim).replace(/\{fps\}/g, fps).replace(/\{secs\}/g, Math.round(total * 10) / 10);
          files.push({ name: 'dialogue.wav', data: new Uint8Array(wav) });
          files.push({ name: 'motion.json', data: JSON.stringify({ title: d.title, animation: anim, fps: fps, frames: N, seconds: total, skeleton: 'SkeletonProfileHumanoid', forward: '+Z', left: '+X', cast: cast }, null, 1) });
          files.push({ name: 'README.txt', data: readme });
          return { blob: VT.zip(files), info: info };
        });
      });
    });
  };

  /* ------------------------------------------------------------------ the Blender kit */
  var BLENDER_PY = [
    '# VRtoToon -> Blender. Open Blender (3.6 or newer), go to the Scripting tab, open this file and press Run Script.',
    '# It imports film.glb, sets the frame rate and length, plays the dialogue, cuts between the film camera\'s shots,',
    '# animates the lens, turns on toon outlines (Freestyle) and picks Eevee. Keep this file next to film.glb and dialogue.wav.',
    'import bpy, os, json',
    '',
    'def folder():',
    '    for t in bpy.data.texts:',
    '        if t.name.startswith("import_vrtotoon") and t.filepath:',
    '            return os.path.dirname(bpy.path.abspath(t.filepath))',
    '    return os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()',
    '',
    'HERE = folder()',
    'scene = bpy.context.scene',
    'bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "film.glb"))',
    'info = {}',
    'for s in bpy.data.scenes:',
    '    if "vrtotoon" in s.keys():',
    '        info = s["vrtotoon"].to_dict() if hasattr(s["vrtotoon"], "to_dict") else dict(s["vrtotoon"])',
    'if not info:',
    '    try:',
    '        info = json.load(open(os.path.join(HERE, "film.json")))',
    '    except Exception:',
    '        info = {}',
    'fps = int(info.get("fps", 24))',
    'scene.render.fps = fps',
    'scene.frame_start = 0',
    'scene.frame_end = int(info.get("frames", 240)) - 1',
    'cam = bpy.data.objects.get("FilmCam")',
    'if cam:',
    '    scene.camera = cam',
    '    for frame, fov in info.get("fov", []):',
    '        cam.data.angle_y = fov * 3.14159265 / 180.0',
    '        cam.data.keyframe_insert("lens", frame=int(frame))',
    '    for frame, kind in info.get("cuts", []):',
    '        m = scene.timeline_markers.new(str(kind), frame=int(frame))',
    '        m.camera = cam',
    'aspect = info.get("aspect", "16:9")',
    'w, h = {"16:9": (1920, 1080), "2.39:1": (1920, 804), "4:3": (1440, 1080), "9:16": (1080, 1920), "1:1": (1080, 1080), "4:5": (1080, 1350)}.get(aspect, (1920, 1080))',
    'scene.render.resolution_x, scene.render.resolution_y = w, h',
    'wav = os.path.join(HERE, "dialogue.wav")',
    'if os.path.exists(wav):',
    '    if not scene.sequence_editor:',
    '        scene.sequence_editor_create()',
    '    se = scene.sequence_editor',
    '    strips = getattr(se, "strips", None) or se.sequences  # Blender 5 renamed sequences to strips',
    '    strips.new_sound("Dialogue", wav, channel=1, frame_start=0)',
    'try:',
    '    scene.render.engine = "BLENDER_EEVEE_NEXT"',
    'except TypeError:',
    '    scene.render.engine = "BLENDER_EEVEE"',
    'scene.render.use_freestyle = True',
    'try:',
    '    ls = scene.view_layers[0].freestyle_settings.linesets[0].linestyle',
    '    ls.thickness = 2.2',
    '    ls.color = (0.11, 0.08, 0.09)',
    'except Exception:',
    '    pass',
    'scene.view_settings.view_transform = "Standard"',
    'print("VRtoToon: imported", info.get("title", "film"), "-", scene.frame_end + 1, "frames at", fps, "fps")'
  ].join('\n');
  VT.blenderKit = function (stage, o) {
    o = o || {};
    var fps = o.fps || 24;
    return VT.exportGLB(stage, { fps: fps }).then(function (g) {
      return VT.mixdown(stage, { dialogueOnly: !o.fullMix }).then(function (buf) {
        return Promise.all([g.blob.arrayBuffer(), VT.wav(buf).arrayBuffer()]).then(function (arr) {
          var d = stage.doc.d;
          var extras = { title: d.title, fps: fps, frames: g.info.frames };
          var readme = [d.title + ' - made with VRtoToon', '', 'film.glb            the set, the cast (animated) and the film camera (glTF 2.0)',
            'dialogue.wav        every recorded line, mixed and in sync (frame 0 = 0 s)', 'subtitles.srt       the lines with their times',
            'import_vrtotoon.py  Blender: Scripting tab > Open > Run Script (sets everything up)', 'film.json           frame rate, frames, lens changes and cuts',
            '', 'Other 3D apps: import film.glb (glTF 2.0). Cuts and lens changes are in film.json.'].join('\n');
          var info = JSON.parse(JSON.stringify(Object.assign(extras, { fov: [], cuts: [] })));
          try { info = Object.assign(info, JSON.parse(JSON.stringify(stage._lastExtras || {}))); } catch (e) {}
          return VT.zip([{ name: 'film.glb', data: new Uint8Array(arr[0]) }, { name: 'dialogue.wav', data: new Uint8Array(arr[1]) },
            { name: 'subtitles.srt', data: VT.srt(stage) }, { name: 'import_vrtotoon.py', data: BLENDER_PY }, { name: 'README.txt', data: readme },
            { name: 'film.json', data: JSON.stringify(glbExtras(new Uint8Array(arr[0])) || info, null, 1) }]);
        });
      });
    });
  };
  // read our extras back out of the GLB (so film.json matches it exactly)
  function glbExtras(u8) {
    try {
      var v = new DataView(u8.buffer, u8.byteOffset), len = v.getUint32(12, true);
      var j = JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + len)));
      return j.scenes[0].extras.vrtotoon;
    } catch (e) { return null; }
  }
  VT._glbExtras = glbExtras;
})();
