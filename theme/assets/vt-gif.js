/* vt-gif.js: animated GIFs (stickers) made in the browser, no library.

   VT.exportGif(stage, {w, h, fps, from, to, clear, solo, credit, onProgress}) -> {done: Promise<{blob, n}>, cancel()}
     renders each frame (VT.eachFrame, vt-export.js), picks one palette for the whole clip (median cut over every frame,
     255 colours + see-through) and writes a looping GIF89a. A GIF pixel is either solid or see-through, so soft edges are
     cut at half; `credit` draws a small line at the bottom.
   VT.gifEncode(frames [Uint8ClampedArray rgba], w, h, delayCentisecs, clear) -> Uint8Array (pure; tools/testing/gif_test.js) */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : globalThis;
  var VT = root.VT = root.VT || {};

  // the palette: median cut over a 15-bit colour histogram; returns {pal: [[r, g, b]], lut: Uint8Array(32768)}
  function palette(frames, max) {
    var hist = new Uint32Array(32768), i, f, k;
    for (f = 0; f < frames.length; f++) {
      var d = frames[f];
      for (i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) hist[(d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3]++;
    }
    var cols = [];
    for (k = 0; k < 32768; k++) if (hist[k]) cols.push(k);
    function ch(c, a) { return a === 0 ? c >> 10 : a === 1 ? (c >> 5) & 31 : c & 31; }
    function box(list) {
      var lo = [31, 31, 31], hi = [0, 0, 0], n = 0;
      list.forEach(function (c) { n += hist[c]; for (var a = 0; a < 3; a++) { var v = ch(c, a); if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; } });
      var w = [(hi[0] - lo[0]) * 1.1, (hi[1] - lo[1]) * 1.3, hi[2] - lo[2]], ax = w[1] >= w[0] && w[1] >= w[2] ? 1 : w[0] >= w[2] ? 0 : 2;
      return { list: list, n: n, ax: ax, size: hi[ax] - lo[ax], score: list.length > 1 ? (hi[ax] - lo[ax]) * Math.pow(n, 0.35) : 0 };
    }
    var boxes = cols.length ? [box(cols)] : [];
    while (boxes.length < max) {
      var bi = -1, bs = 0;
      boxes.forEach(function (b, j) { if (b.score > bs) { bs = b.score; bi = j; } });
      if (bi < 0) break;
      var b = boxes[bi], ax = b.ax, l = b.list.slice().sort(function (p, q) { return ch(p, ax) - ch(q, ax); }), acc = 0, cut = 1;
      for (i = 0; i < l.length - 1; i++) { acc += hist[l[i]]; cut = i + 1; if (acc >= b.n / 2) break; }
      boxes.splice(bi, 1, box(l.slice(0, cut)), box(l.slice(cut)));
    }
    var pal = boxes.map(function (b) {
      var s = [0, 0, 0], n = 0;
      b.list.forEach(function (c) { n += hist[c]; for (var a = 0; a < 3; a++) s[a] += ch(c, a) * hist[c]; });
      return s.map(function (v) { var x = v / n; return Math.min(255, Math.round(x * 255 / 31)); });
    });
    var lut = new Uint8Array(32768);
    boxes.forEach(function (b, j) { b.list.forEach(function (c) { lut[c] = j; }); });
    return { pal: pal, lut: lut };
  }

  // LZW, 8-bit codes, as GIF wants it (sub-blocks of 255 bytes)
  function lzw(idx, out) {
    var min = 8, clear = 256, end = 257, next = 258, size = 9, buf = 0, bits = 0, block = [], dict = new Map();
    out.push(min);
    function byte(b) { block.push(b); if (block.length === 255) flush(); }
    function flush() { if (block.length) { out.push(block.length); for (var i = 0; i < block.length; i++) out.push(block[i]); block = []; } }
    function code(c) { buf |= c << bits; bits += size; while (bits >= 8) { byte(buf & 255); buf >>>= 8; bits -= 8; } }
    code(clear);
    var cur = idx[0];
    for (var i = 1; i < idx.length; i++) {
      var p = idx[i], key = cur << 8 | p, hit = dict.get(key);
      if (hit !== undefined) { cur = hit; continue; }
      code(cur);
      if (next < 4096) { dict.set(key, next); if (next === (1 << size) && size < 12) size++; next++; }
      else { code(clear); dict.clear(); next = 258; size = 9; }
      cur = p;
    }
    code(cur); code(end);
    if (bits > 0) byte(buf & 255);
    flush(); out.push(0);
  }

  VT.gifEncode = function (frames, w, h, delay, clear) {
    var P = palette(frames, 255), out = [], T = 255, i;
    function u16(v) { out.push(v & 255, v >> 8 & 255); }
    'GIF89a'.split('').forEach(function (c) { out.push(c.charCodeAt(0)); });
    u16(w); u16(h); out.push(0xF7, clear ? T : 0, 0);
    for (i = 0; i < 256; i++) { var c = P.pal[i] || [0, 0, 0]; out.push(c[0], c[1], c[2]); }
    out.push(0x21, 0xFF, 11); 'NETSCAPE2.0'.split('').forEach(function (ch) { out.push(ch.charCodeAt(0)); }); out.push(3, 1, 0, 0, 0);
    frames.forEach(function (d) {
      var idx = new Uint8Array(w * h);
      for (var j = 0, k = 0; j < d.length; j += 4, k++) idx[k] = clear && d[j + 3] < 128 ? T : P.lut[(d[j] >> 3) << 10 | (d[j + 1] >> 3) << 5 | d[j + 2] >> 3];
      out.push(0x21, 0xF9, 4, clear ? 0x09 : 0x04); u16(delay); out.push(T, 0);  // see-through: wipe before the next picture
      out.push(0x2C); u16(0); u16(0); u16(w); u16(h); out.push(0);
      lzw(idx, out);
    });
    out.push(0x3B);
    return Uint8Array.from(out);
  };

  VT.GIF_MAX = 8;  // seconds
  VT.exportGif = function (stage, o) {
    var frames = [], fps = o.fps || 12, t0 = o.from || 0, t1 = Math.min(o.to || stage.total, t0 + Math.min(VT.GIF_MAX, o.max || VT.GIF_MAX));
    var job = VT.eachFrame(stage, Object.assign({}, o, { fps: fps, from: t0, to: t1, clear: !!o.clear }), function (c) {
      if (o.credit) {
        var s = Math.max(10, Math.round(o.h * 0.042));
        c.font = '700 ' + s + 'px "DM Sans", sans-serif'; c.textAlign = 'right'; c.lineWidth = Math.max(2, s / 4); c.lineJoin = 'round';
        c.strokeStyle = '#120a0c'; c.fillStyle = '#fff8ec'; c.strokeText(o.credit, o.w - s * 0.6, o.h - s * 0.6); c.fillText(o.credit, o.w - s * 0.6, o.h - s * 0.6);
      }
      frames.push(c.getImageData(0, 0, o.w, o.h).data);
    });
    return { cancel: job.cancel, done: job.done.then(function (n) {
      return { blob: new Blob([VT.gifEncode(frames, o.w, o.h, Math.round(100 / fps), !!o.clear)], { type: 'image/gif' }), n: n };
    }) };
  };
})();
