/* vt-mouth.js: mouth shapes from the recorded voice and its written line. Everything runs in this browser.

   VT.SOUNDS                       the ten shapes: rest, closed (m b p), ah, eh, ee, oh, oo, f/v, l, teeth (s t k ...)
   VT.lineSounds(text, 'en'|'fr')  the written words as a row of sounds (spelling rules, not a dictionary)
   VT.mouthCues(buffer, clips, textOf(beat), lang) -> {c: cues, fit: 0..1, heard: bool}
        listens to each line clip (eight frequency bands, 100 times a second), then finds the best place in time for every written
        sound; it adapts to the voice and goes over it again. A line whose words don't fit what was said is read by ear alone.
   cues = [centisecond, shape, centisecond, shape ...] in take time, sorted; each shape lasts until the next number.
   VT.cueAt(cues, t, loud) -> {open, wide}    what the toon's mouth does (shapes run into each other, closed lips really close)
   Kept with a new take (motion.cues); corrections by hand live in the picture: doc.mouth = {take uid: cues}. Takes without cues
   keep the loudness mouth they always had. */
(function () {
  'use strict';
  var VT = window.VT = window.VT || {};
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

  // open 0..1, wide 0..1 (0 = round and small, 1 = a broad smile shape)
  VT.SOUNDS = [
    { id: 'rest', label: 'Rest', hint: 'no sound', open: 0, wide: 0.5, col: '#5b4c52' },
    { id: 'mbp', label: 'M B P', hint: 'lips closed', open: 0, wide: 0.42, col: '#c792ea' },
    { id: 'ah', label: 'Ah', hint: 'father, chat', open: 0.92, wide: 0.55, col: '#ff5a6e' },
    { id: 'eh', label: 'Eh', hint: 'bed, été', open: 0.52, wide: 0.78, col: '#ff9f1a' },
    { id: 'ee', label: 'Ee', hint: 'see, lit', open: 0.28, wide: 1, col: '#ffd166' },
    { id: 'oh', label: 'Oh', hint: 'go, beau', open: 0.66, wide: 0.16, col: '#5ab0ff' },
    { id: 'oo', label: 'Oo', hint: 'moon, vous, tu', open: 0.3, wide: 0, col: '#7ff9ff' },
    { id: 'fv', label: 'F V', hint: 'teeth on the lip', open: 0.13, wide: 0.6, col: '#b7e37a' },
    { id: 'l', label: 'L Th', hint: 'tongue up', open: 0.36, wide: 0.6, col: '#9be564' },
    { id: 'st', label: 'S T K', hint: 'teeth together', open: 0.19, wide: 0.66, col: '#d8cbbd' }
  ];

  /* ------------------------------------------------------------------ spelling -> sounds */
  // sound: [shape, how it sounds (class), usual length in seconds]
  var PH = {
    m: [1, 'N', 0.08], b: [1, 'P', 0.07], p: [1, 'P', 0.09], f: [7, 'F', 0.1], v: [7, 'V', 0.07], th: [8, 'F', 0.08], dh: [8, 'V', 0.05], l: [8, 'L', 0.07], r: [9, 'L', 0.07], w: [6, 'U', 0.07], y: [4, 'I', 0.06],
    n: [9, 'N', 0.07], ng: [9, 'N', 0.08], t: [9, 'T', 0.07], d: [9, 'T', 0.06], k: [9, 'T', 0.08], g: [9, 'T', 0.07], s: [9, 'Z', 0.11], z: [9, 'Z', 0.08], sh: [9, 'Z', 0.11], h: [9, 'F', 0.05],
    aa: [2, 'A', 0.13], ae: [2, 'A', 0.12], ah: [2, 'A', 0.08], ax: [3, 'E', 0.055], eh: [3, 'E', 0.1], er: [3, 'E', 0.11], ih: [4, 'I', 0.08], iy: [4, 'I', 0.11], ao: [5, 'O', 0.13], ow: [5, 'O', 0.11], uw: [6, 'U', 0.11], uh: [6, 'U', 0.08],
    eu: [6, 'E', 0.1], ue: [6, 'I', 0.1], an: [2, 'A', 0.13], on: [5, 'O', 0.13], in: [3, 'E', 0.12], rr: [9, 'L', 0.07]
  };
  VT.PHONES = PH;
  // English: whole words that don't follow the rules
  var EN = { the: 'dh ax', a: 'ax', an: 'ax n', to: 't uw', of: 'ax v', you: 'y uw', your: 'y ao', i: 'aa iy', is: 'ih z', was: 'w ah z', are: 'aa r', have: 'hh ae v', has: 'hh ae z', do: 'd uw', does: 'd ah z', dont: 'd ow uw n t', done: 'd ah n',
    one: 'w ah n', once: 'w ah n s', two: 't uw', who: 'h uw', what: 'w ah t', where: 'w eh r', there: 'dh eh r', their: 'dh eh r', they: 'dh eh iy', said: 's eh d', says: 's eh z', some: 's ah m', come: 'k ah m', love: 'l ah v', give: 'g ih v', live: 'l ih v',
    know: 'n ow uw', no: 'n ow uw', so: 's ow uw', go: 'g ow uw', going: 'g ow iy ng', my: 'm aa iy', by: 'b aa iy', me: 'm iy', he: 'h iy', she: 'sh iy', we: 'w iy', be: 'b iy', people: 'p iy p l', would: 'w uh d', could: 'k uh d', should: 'sh uh d',
    people_: '', here: 'h iy r', were: 'w er', her: 'h er', for: 'f ao r', from: 'f r ah m', with: 'w ih th', this: 'dh ih s', that: 'dh ae t', these: 'dh iy z', those: 'dh ow z', then: 'dh eh n', them: 'dh eh m', than: 'dh ae n', other: 'ah dh er', mother: 'm ah dh er',
    move: 'm uw v', eye: 'aa iy', eyes: 'aa iy z', put: 'p uh t', nothing: 'n ah th ih ng', any: 'eh n iy', many: 'm eh n iy', only: 'ow n l iy', very: 'v eh r iy', every: 'eh v r iy', again: 'ax g eh n', friend: 'f r eh n d', friends: 'f r eh n d z',
    great: 'g r eh iy t', heart: 'h aa r t', hello: 'h eh l ow uw', ok: 'ow k eh iy', okay: 'ow k eh iy', oh: 'ow uw', hour: 'aa uw r', our: 'aa uw r', half: 'h ae f', because: 'b ih k ao z', nobody: 'n ow b ah d iy', somebody: 's ah m b ah d iy', want: 'w ao n t',
    really: 'r iy l iy', movie: 'm uw v iy', lose: 'l uw z', whole: 'h ow l', whose: 'h uw z', sure: 'sh uh r', water: 'w ao t er', work: 'w er k', world: 'w er l d', word: 'w er d', words: 'w er d z', new: 'n uw', good: 'g uh d', look: 'l uh k', book: 'b uh k', foot: 'f uh t',
    door: 'd ao r', floor: 'f l ao r', blood: 'b l ah d', head: 'h eh d', dead: 'd eh d', bread: 'b r eh d', ready: 'r eh d iy', instead: 'ih n s t eh d', laugh: 'l ae f', enough: 'ih n ah f', though: 'dh ow uw', through: 'th r uw', thought: 'th ao t', night: 'n aa iy t', pie: 'p aa iy', die: 'd aa iy', lie: 'l aa iy' };
  // [letters, sounds, only before (regex), only after (regex)]; the first that fits wins
  var ENR = [['tion', 'sh ax n'], ['sion', 'sh ax n'], ['ough', 'ao'], ['eigh', 'eh iy'], ['igh', 'aa iy'], ['tch', 't sh'], ['dge', 'd sh'], ['sch', 's k'], ['ous', 'ax s', '$'], ['eau', 'ow'], ['ear', 'iy r'], ['eer', 'iy r'], ['air', 'eh r'], ['are', 'eh r', '$'], ['ore', 'ao r'], ['our', 'ao r'], ['ure', 'uh r', '$'],
    ['ing', 'ih ng'], ['th', 'th'], ['sh', 'sh'], ['ch', 't sh'], ['ph', 'f'], ['wh', 'w'], ['wr', 'r', '', '^$'], ['kn', 'n', '', '^$'], ['gn', 'n', '', '^$'], ['gh', '', ''], ['ck', 'k'], ['ng', 'ng'], ['qu', 'k w'], ['ll', 'l'], ['ss', 's'], ['mm', 'm'], ['nn', 'n'], ['pp', 'p'], ['bb', 'b'], ['tt', 't'], ['dd', 'd'], ['ff', 'f'], ['rr', 'r'], ['gg', 'g'], ['zz', 'z'], ['cc', 'k'],
    ['ee', 'iy'], ['ea', 'iy'], ['ai', 'eh iy'], ['ay', 'eh iy'], ['ei', 'iy'], ['ey', 'iy', '$'], ['ie', 'iy'], ['oa', 'ow uw'], ['oo', 'uw'], ['ou', 'aa uw'], ['ow', 'ow uw', '$'], ['ow', 'aa uw'], ['oi', 'ao iy'], ['oy', 'ao iy'], ['au', 'ao'], ['aw', 'ao'], ['ew', 'uw'], ['ue', 'uw', '$'], ['ui', 'uw'],
    ['ar', 'aa r'], ['or', 'ao r'], ['er', 'er'], ['ir', 'er'], ['ur', 'er'], ['al', 'ao l', 'k|l'],
    ['a', 'eh iy', '[^aeiouwxy]e(s|d)?$'], ['i', 'aa iy', '[^aeiouwxy]e(s|d)?$'], ['o', 'ow uw', '[^aeiouwxy]e(s|d)?$'], ['u', 'uw', '[^aeiouwxy]e(s|d)?$'], ['es', 'z', '$', '[^aeiou]$'], ['ed', 'd', '$', '[^td]$'], ['e', '', '$', '[aeiouy].*'], ['e', 'iy', '$'],
    ['y', 'y', '', '^$'], ['y', 'aa iy', '$', '^[^aeiou]+$'], ['y', 'iy'], ['o', 'ow uw', '$'], ['i', 'aa iy', '(nd|ld)$'], ['c', 's', '[eiy]'], ['g', 'd sh', '[ei]', '[^g]?$'], ['s', 'z', '$', '[aeioubdgmnlrvwy]$'], ['mb', 'm', '$'],
    ['a', 'ae'], ['e', 'eh'], ['i', 'ih'], ['o', 'aa'], ['u', 'ah'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['f', 'f'], ['g', 'g'], ['h', 'h'], ['j', 'd sh'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['q', 'k'], ['r', 'r'], ['s', 's'], ['t', 't'], ['v', 'v'], ['w', 'w'], ['x', 'k s'], ['z', 'z']];
  var FR = { et: 'eh', est: 'eh', es: 'eh', les: 'l eh', des: 'd eh', mes: 'm eh', tes: 't eh', ses: 's eh', ces: 's eh', de: 'd eu', le: 'l eu', je: 'sh eu', me: 'm eu', te: 't eu', se: 's eu', ne: 'n eu', ce: 's eu', que: 'k eu', un: 'in', une: 'ue n', eu: 'ue', femme: 'f aa m', monsieur: 'm eu s y eu', oui: 'w iy', ouais: 'w eh',
    fils: 'f iy s', plus: 'p l ue', tous: 't uw', six: 's iy s', dix: 'd iy s', hier: 'y eh rr', mer: 'm eh rr', cher: 'sh eh rr', chers: 'sh eh rr', fier: 'f y eh rr', hiver: 'iy v eh rr', ville: 'v iy l', mille: 'm iy l', tranquille: 't rr an k iy l', avec: 'aa v eh k', donc: 'd on k', bus: 'b ue s', os: 'ao s', chez: 'sh eh', nez: 'n eh', assez: 'aa s eh', quoi: 'k w aa', moi: 'm w aa', toi: 't w aa', ici: 'iy s iy', pays: 'p eh iy', a: 'aa', y: 'iy' };
  var V = 'aeiouyàâäéèêëîïôöùûüœæ', NV = '(?![' + V + 'nmh])';
  var FRR = [['eaux', 'ow'], ['eau', 'ow'], ['aux', 'ow', '$'], ['oeu', 'eu'], ['œu', 'eu'], ['aill', 'aa y'], ['eill', 'eh y'], ['euill', 'eu y'], ['ouill', 'uw y'], ['ail', 'aa y', '$'], ['eil', 'eh y', '$'], ['euil', 'eu y', '$'], ['ille', 'iy y'], ['ill', 'iy y', '[' + V + ']'], ['tion', 's y on'], ['ssion', 's y on'],
    ['oin', 'w in', NV], ['ien', 'y in', NV], ['ain', 'in', NV], ['aim', 'in', NV], ['ein', 'in', NV], ['eim', 'in', NV], ['aient', 'eh', '$'], ['ent', '', '$', '[^mv]{3,}$|(ai|oi|ou|ss|ch|rl|nn)$'], ['an', 'an', NV], ['am', 'an', '[bp]'], ['en', 'an', NV], ['em', 'an', '[bp]'], ['on', 'on', NV], ['om', 'on', '[bp]'], ['in', 'in', NV], ['im', 'in', '[bp]'], ['yn', 'in', NV], ['un', 'in', NV],
    ['oi', 'w aa'], ['oy', 'w aa y'], ['ou', 'uw'], ['où', 'uw'], ['oû', 'uw'], ['au', 'ow'], ['ai', 'eh'], ['aî', 'eh'], ['ay', 'eh y'], ['ei', 'eh'], ['eu', 'eu'], ['ch', 'sh'], ['ph', 'f'], ['th', 't'], ['gn', 'n y'], ['qu', 'k'], ['gu', 'g', '[eiyéèê]'], ['ge', 'sh', '[aoâô]'], ['sc', 's', '[eiyéèê]'],
    ['er', 'eh', '$', '..'], ['ez', 'eh', '$'], ['et', 'eh', '$'], ['es', '', '$', '.'], ['e', '', '$', '.'], ['ss', 's'], ['ll', 'l'], ['mm', 'm'], ['nn', 'n'], ['tt', 't'], ['pp', 'p'], ['ff', 'f'], ['rr', 'rr'], ['cc', 'k'], ['dd', 'd'], ['bb', 'b'],
    ['ts', '', '$'], ['ds', '', '$'], ['ps', '', '$'], ['s', '', '$', '.'], ['t', '', '$', '.'], ['d', '', '$', '.'], ['x', '', '$', '.'], ['p', '', '$', '.'], ['z', '', '$', '.'], ['g', '', '$', 'n$'],
    ['é', 'eh'], ['è', 'eh'], ['ê', 'eh'], ['ë', 'eh'], ['à', 'aa'], ['â', 'aa'], ['ô', 'ow'], ['î', 'iy'], ['ï', 'iy'], ['ù', 'ue'], ['û', 'ue'], ['ü', 'ue'], ['œ', 'eu'], ['æ', 'eh'], ['ç', 's'], ['c', 's', '[eiyéèê]'], ['g', 'sh', '[eiyéèê]'], ['s', 'z', '[' + V + ']', '[' + V + ']$'], ['i', 'y', '[' + V + ']'], ['u', 'w', 'i'],
    ['e', 'eh', '[^' + V + '][^' + V + 'lrh]'], ['e', 'eu'], ['a', 'aa'], ['i', 'iy'], ['y', 'iy'], ['o', 'ao'], ['u', 'ue'], ['h', ''], ['j', 'sh'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['f', 'f'], ['g', 'g'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['q', 'k'], ['r', 'rr'], ['s', 's'], ['t', 't'], ['v', 'v'], ['w', 'w'], ['x', 'k s'], ['z', 'z']];
  function compile(R) { return R.map(function (r) { return { s: r[0], p: r[1] ? r[1].split(' ') : [], b: r[2] ? new RegExp('^' + (r[2] === '$' ? '$' : r[2].charAt(0) === '(' && r[2].charAt(1) === '?' ? r[2] : '(?:' + r[2] + ')')) : null, a: r[3] ? new RegExp(r[3]) : null }; }); }
  var RULES = { en: compile(ENR), fr: compile(FRR) }, WORDS = { en: EN, fr: FR };
  var NUM = { en: 'zero one two three four five six seven eight nine ten eleven twelve'.split(' '), fr: 'zéro un deux trois quatre cinq six sept huit neuf dix onze douze'.split(' ') };
  function wordSounds(w, lang) {
    var known = WORDS[lang][w.replace(/'/g, '')];
    if (known) return known.split(' ').map(function (x) { return x === 'hh' ? 'h' : x; });
    var out = [], i = 0, R = RULES[lang];
    while (i < w.length) {
      var hit = null, rest, before = w.slice(0, i);
      for (var k = 0; k < R.length && !hit; k++) {
        var r = R[k]; if (w.substr(i, r.s.length) !== r.s) continue;
        rest = w.slice(i + r.s.length);
        if (r.b && !r.b.test(rest)) continue;
        if (r.a && !r.a.test(before)) continue;
        hit = r;
      }
      if (hit) { out = out.concat(hit.p); i += hit.s.length; } else i++;
    }
    return out;
  }
  // French or English? A few very common words and the accents decide; the page has a switch.
  VT.lineLang = function (text) {
    var s = ' ' + String(text || '').toLowerCase().replace(/[^a-zà-ÿœ' ]+/g, ' ') + ' ', fr = (s.match(/[éèêçàùâîôûœ]/g) || []).length * 2, en = 0;
    ' le la les un une des est et je tu il elle nous vous pas que qui dans pour avec sur mon ma ton ce c\'est j\'ai ne oui non bonjour merci '.split(' ').forEach(function (w) { if (w && s.indexOf(' ' + w + ' ') >= 0) fr++; });
    (s.match(/ [ldjcnmtsq]u?'[a-zà-ÿ]/g) || []).forEach(function () { fr += 2; });
    ' the a is and i you he she we they not that who in for with my your this it\'s i\'m do yes no hello thank of to '.split(' ').forEach(function (w) { if (w && s.indexOf(' ' + w + ' ') >= 0) en++; });
    return fr > en ? 'fr' : 'en';
  };
  // -> [[sound names of word 1], [word 2] ...]
  VT.lineSounds = function (text, lang) {
    lang = lang === 'fr' ? 'fr' : 'en';
    var s = String(text || '').toLowerCase().replace(/[’`]/g, "'").replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\d+/g, function (n) { return +n < 13 ? ' ' + NUM[lang][+n] + ' ' : ' ' + n.split('').map(function (c) { return NUM[lang][+c]; }).join(' ') + ' '; });
    if (lang === 'fr') s = s.replace(/([ldjcnmtsq]|qu)'(?=[a-zà-ÿ])/g, '$1'); // l'eau is said as one word
    return s.split(/[^a-zà-ÿœæ']+/).map(function (w) { return w.replace(/^'+|'+$/g, ''); }).filter(Boolean).map(function (w) {
      if (lang === 'en') {
        var m = /^(.+)'(s|ll|re|ve|d|m|t)$/.exec(w);
        if (m && m[2] === 't') return wordSounds(w.replace("'", ''), 'en').length ? contraction(w) : [];
        if (m) return wordSounds(m[1], 'en').concat({ s: ['z'], ll: ['l'], re: ['r'], ve: ['v'], d: ['d'], m: ['m'] }[m[2]]);
      }
      return wordSounds(w.replace(/'/g, ''), lang);
    }).filter(function (x) { return x.length; });
  };
  function contraction(w) { var stem = w.replace(/n't$/, ''); return ({ "don't": 'd ow uw n t', "won't": 'w ow uw n t', "can't": 'k ae n t' }[w] || (wordSounds(stem, 'en').join(' ') + ' ax n t')).split(' '); }

  /* ------------------------------------------------------------------ listening: eight bands, 100 times a second */
  var BANDS = [[80, 350], [350, 650], [650, 1000], [1000, 1500], [1500, 2100], [2100, 3000], [3000, 4200], [4200, 7800]], NB = 8, RATE = 16000, N = 512, HOP = 160;
  function fft(re, im) {
    var n = re.length, i, j = 0, k, len;
    for (i = 1; i < n; i++) { for (k = n >> 1; j & k; k >>= 1) j ^= k; j ^= k; if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (len = 2; len <= n; len <<= 1) {
      var a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
      for (i = 0; i < n; i += len) { var cr = 1, ci = 0; for (k = 0; k < len / 2; k++) { var p = i + k, q = p + len / 2, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; var nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
    }
  }
  function to16k(buf, a, b) {
    var sr = buf.sampleRate, d = buf.getChannelData(0), n = Math.max(0, Math.floor((b - a) * RATE)), out = new Float32Array(n), step = sr / RATE;
    for (var i = 0; i < n; i++) { var x = a * sr + i * step, s = 0, c = 0; for (var j = Math.floor(x); j < x + step; j++) if (j >= 0 && j < d.length) { s += d[j]; c++; } out[i] = c ? s / c : 0; }
    return out;
  }
  function hear(x) {
    var n = Math.max(1, Math.floor(x.length / HOP)), F = [], E = [], win = [], i, j, b;
    for (i = 0; i < 400; i++) win.push(0.5 - 0.5 * Math.cos(2 * Math.PI * i / 399));
    for (i = 0; i < n; i++) {
      var re = new Float64Array(N), im = new Float64Array(N), o = i * HOP + HOP / 2 - 200, e = 0;
      for (j = 0; j < 400; j++) { var v = x[o + j] || 0; re[j] = v * win[j]; e += v * v * win[j]; }
      fft(re, im);
      var f = [], mean = 0;
      for (b = 0; b < NB; b++) { var lo = Math.round(BANDS[b][0] * N / RATE), hi = Math.round(BANDS[b][1] * N / RATE), s = 1e-7; for (j = lo; j < hi; j++) s += re[j] * re[j] + im[j] * im[j]; f.push(10 * Math.log10(s / (hi - lo))); mean += f[b] / NB; }
      F.push(f.map(function (v2) { return v2 - mean; })); E.push(10 * Math.log10(e / 150 + 1e-9));
    }
    var so = E.slice().sort(function (p, q) { return p - q; }), floor = so[Math.floor(n * 0.08)], peak = so[Math.floor(n * 0.96)];
    floor = Math.max(floor, peak - 48); if (peak - floor < 12) floor = peak - 12;
    return { f: F, l: E.map(function (v3) { return clamp((v3 - floor) / (peak - floor), 0, 1); }), n: n, peak: peak };
  }

  /* what each kind of sound looks like: [band levels around their mean in dB, loudness 0..1, how strict about loudness] */
  var KIND = {
    A: [[4, 7, 13, 9, 0, -4, -11, -18], 0.88, 0.17], E: [[7, 13, 2, -3, 6, 3, -9, -19], 0.84, 0.18], I: [[18, 4, -9, -9, 3, 9, 1, -17], 0.76, 0.2],
    O: [[8, 15, 11, -1, -7, -7, -9, -10], 0.84, 0.18], U: [[19, 11, 4, -7, -8, -7, -5, -7], 0.72, 0.2], N: [[20, 2, -3, -4, -4, -3, -3, -5], 0.62, 0.17],
    L: [[13, 9, 3, 1, -2, -4, -8, -12], 0.68, 0.18], V: [[14, 2, -3, -4, -4, -3, -1, -1], 0.5, 0.18], F: [[-3, -4, -3, -2, 0, 2, 4, 6], 0.36, 0.17], Z: [[-9, -11, -9, -6, -1, 6, 12, 18], 0.56, 0.18],
    P: [[4, 2, 1, 0, 0, -1, -2, -4], 0.2, 0.17], T: [[0, 0, 0, 0, 1, 1, 0, -2], 0.36, 0.22], S: [[3, 1, 0, 0, 0, -1, -1, -2], 0.02, 0.085]
  }, KEYS = Object.keys(KIND), LOOSE = { P: 0.25, T: 0.3, S: 0.12, F: 0.7, V: 0.7 };
  function scores(H, tpl) {  // the running sum of each kind's fit, so any stretch is one subtraction
    var out = {};
    KEYS.forEach(function (k) {
      var t = tpl[k], c = new Float64Array(H.n + 1), str = LOOSE[k] == null ? 1 : LOOSE[k];
      for (var i = 0; i < H.n; i++) {
        var s = 0, f = H.f[i]; for (var b = 0; b < NB; b++) { var d = clamp((f[b] - t[0][b]) / 8, -2.6, 2.6); s += d * d; }
        var e = (H.l[i] - t[1]) / t[2]; c[i + 1] = c[i] - 0.17 * s * str - 0.5 * Math.min(12, e * e);
      }
      out[k] = c;
    });
    return out;
  }
  // the best place in time for every sound, in order, with room for silence between words
  function place(H, seq, C) {
    var n = H.n, S = seq.length, best = [], from = [], i, t, d;
    var talk = 0; H.l.forEach(function (v) { if (v > 0.22) talk++; });
    var want = seq.reduce(function (s, x) { return s + (x.sil ? 0 : x.d * 100); }, 0), k = clamp(talk / Math.max(1, want), 0.55, 2.2);
    for (i = 0; i <= S; i++) { best.push(new Float64Array(n + 1).fill(-1e15)); from.push(new Int32Array(n + 1)); }
    best[0][0] = 0;
    for (i = 0; i < S; i++) {
      var x = seq[i], c = C[x.k], B = best[i], O = best[i + 1], F = from[i + 1];
      if (x.sil) {  // any length, none included: a running maximum does it
        var m = -1e15, mt = 0;
        for (t = 0; t <= n; t++) {
          var keep = B[t]; if (keep > O[t]) { O[t] = keep; F[t] = t; }
          if (m > -1e14 && m + c[t] - 1.2 > O[t]) { O[t] = m + c[t] - 1.2; F[t] = mt; }
          if (B[t] - c[t] > m) { m = B[t] - c[t]; mt = t; }
        }
        continue;
      }
      var d0 = Math.max(2.5, x.d * 100 * k), lo = x.v ? 4 : 2, hi = Math.min(n, Math.ceil(d0 * (x.v ? 4.5 : 3) + 4));
      for (d = lo; d <= hi; d++) {
        var pen = Math.log(d / d0); pen = -1.7 * pen * pen;
        for (t = d; t <= n; t++) { var v = B[t - d]; if (v < -1e14) continue; v += c[t] - c[t - d] + pen; if (v > O[t]) { O[t] = v; F[t] = t - d; } }
      }
    }
    if (best[S][n] < -1e14) return null;
    var out = []; t = n;
    for (i = S; i > 0; i--) { var s0 = from[i][t]; out.unshift({ a: s0, b: t, x: seq[i - 1] }); t = s0; }
    out.score = best[S][n] / n;
    return out;
  }
  // no text (or other words were said): the likeliest kind of sound at each moment, without flickering
  var EAR = { A: 2, E: 3, I: 4, O: 5, U: 6, N: 9, L: 8, F: 7, Z: 9, S: 0 };
  function byEar(H, C) {
    var ks = Object.keys(EAR), n = H.n, prev = ks.map(function () { return 0; }), back = [], SW = 5.5;
    for (var t = 0; t < n; t++) {
      var mx = -1e15, mi = 0; prev.forEach(function (v, i) { if (v > mx) { mx = v; mi = i; } });
      var row = [], now = ks.map(function (k, i) { var stay = prev[i], v = stay; row.push(i); if (mx - SW > stay) { v = mx - SW; row[i] = mi; } return v + C[k][t + 1] - C[k][t]; });
      back.push(row); prev = now;
    }
    var b = 0; prev.forEach(function (v, i) { if (v > prev[b]) b = i; });
    var total = prev[b], lab = []; for (t = n - 1; t >= 0; t--) { lab[t] = b; b = back[t][b]; }
    var out = []; lab.forEach(function (l, i2) { var k = ks[l]; if (out.length && out[out.length - 1].k === k) out[out.length - 1].b = i2 + 1; else out.push({ a: i2, b: i2 + 1, k: k, x: { sh: EAR[k], k: k, sil: k === 'S' } }); });
    out.score = total / n;
    return out;
  }
  // learn this voice and microphone from a first placing: the average picture of each kind, mixed with the general one
  function adapt(H, segs, base) {
    var sum = {}, out = {};
    segs.forEach(function (g) { var k = g.x.k, pad = g.b - g.a > 5 ? 1 : 0; for (var t = g.a + pad; t < g.b - pad; t++) { var s = sum[k] || (sum[k] = { n: 0, f: new Float64Array(NB), l: 0 }); s.n++; s.l += H.l[t]; for (var b = 0; b < NB; b++) s.f[b] += H.f[t][b]; } });
    // what the microphone does to every sound alike (a boomy laptop, a thin headset)
    var tilt = new Float64Array(NB), tn = 0;
    ['A', 'E', 'I', 'O', 'U'].forEach(function (k) { var s = sum[k]; if (s && s.n > 6) { tn += 1; for (var b = 0; b < NB; b++) tilt[b] += s.f[b] / s.n - base[k][0][b]; } });
    if (tn) for (var b2 = 0; b2 < NB; b2++) tilt[b2] = tilt[b2] / tn * tn / (tn + 1);
    KEYS.forEach(function (k) {
      var B = base[k], s = sum[k], w = s ? s.n / (s.n + 25) : 0;
      if (k === 'S' || k === 'P') w *= 0.4;
      out[k] = [B[0].map(function (v, b) { var g = v + tilt[b]; return g + ((s ? s.f[b] / s.n : 0) - g) * w; }), B[1] + (s ? (s.l / s.n - B[1]) * w * 0.6 : 0), B[2]];
    });
    return out;
  }
  function build(words) {
    var seq = [{ sil: 1, k: 'S', sh: 0 }];
    words.forEach(function (w) { w.forEach(function (p) { var q = PH[p]; if (q) seq.push({ p: p, sh: q[0], k: q[1], d: q[2], v: 'AEIOU'.indexOf(q[1]) >= 0 && p !== 'w' && p !== 'y' }); }); seq.push({ sil: 1, k: 'S', sh: 0 }); });
    return seq;
  }
  // one line: buffer seconds a..b, its words. -> {segs: [{t0, t1, sh, p}], fit, heard}
  VT.hearLine = function (buf, a, b, text, lang) {
    var H = hear(to16k(buf, a, b));
    if (H.peak < -62 || H.n < 8) return { segs: [], fit: 0, heard: false };
    var words = VT.lineSounds(text, lang || VT.lineLang(text)), seq = build(words), tpl = KIND, C = scores(H, tpl), segs = null, free, how = 'text';
    if (seq.length > 1 && seq.length < 900) for (var r = 0; r < 3; r++) { segs = place(H, seq, C); if (!segs) break; if (r < 2) { tpl = adapt(H, segs, KIND); C = scores(H, tpl); } }
    var C0 = scores(H, KIND); free = byEar(H, C0);
    var fit = 0;
    if (segs) {  // do these words belong to this sound? Three signs, each measured on right and on wrong texts
      var z = shapeOfFit(segs), gap = free.score - scoreOf(segs, C0, H.n);
      fit = clamp(1 - Math.max(gap / 0.32, (z.sd - 0.5) / 0.35, (Math.abs(z.rate + 0.33) - 0.2) / 0.4), 0, 1);
    }
    if (!segs || fit <= 0) { segs = free; how = 'ear'; }
    return { segs: segs.filter(function (g) { return g.b > g.a; }).map(function (g) { return { t0: a + g.a / 100, t1: a + g.b / 100, sh: g.x.sh, p: g.x.p || '', k: g.x.k }; }), fit: fit, heard: true, how: how };
  };
  // the spread of stretch factors (words that don't belong are squeezed here and stretched there), and the average one
  function shapeOfFit(segs) {
    var r = [], sum = 0, sq = 0;
    segs.forEach(function (g) { if (!g.x.sil) r.push(Math.log(Math.max(1, g.b - g.a) / (g.x.d * 100))); });
    r.forEach(function (v) { sum += v / r.length; });
    r.forEach(function (v) { sq += (v - sum) * (v - sum) / r.length; });
    return { rate: sum, sd: Math.sqrt(sq) };
  }
  function scoreOf(segs, C, n) { var s = 0; segs.forEach(function (g) { s += C[g.x.k][g.b] - C[g.x.k][g.a]; }); return s / n; }

  /* ------------------------------------------------------------------ cues */
  VT.cuesFrom = function (segs) {
    // closed lips need two pictures at 30 a second to be seen: they borrow a little from their neighbours
    var S = segs.map(function (g) { return { a: g.t0, b: g.t1, s: g.sh }; }), out = [], i;
    for (i = 0; i < S.length; i++) if ((S[i].s === 1 || S[i].s === 7) && S[i].b - S[i].a < 0.075) {
      var need = (0.075 - (S[i].b - S[i].a)) / 2;
      if (i && S[i - 1].b - S[i - 1].a > need + 0.03) { S[i].a -= need; S[i - 1].b = S[i].a; }
      if (i + 1 < S.length && S[i + 1].b - S[i + 1].a > need + 0.03) { S[i].b += need; S[i + 1].a = S[i].b; }
    }
    S.forEach(function (g) {
      var a = Math.round(g.a * 100), last = out.length - 1;
      if (last > 0 && out[last] === g.s && Math.abs(out.end - a) < 2) { out.end = Math.round(g.b * 100); return; }
      if (last > 0 && a > out.end + 1) { out.push(out.end, 0); }
      out.push(a, g.s); out.end = Math.round(g.b * 100);
    });
    if (out.length) out.push(out.end, 0);
    return out.slice();
  };
  VT.mouthCues = function (buf, clips, textOf, lang) {
    var all = [], fit = [], heard = false, ear = 0;
    if (!buf) return { c: null, fit: 0, heard: false, ear: 0 };
    (clips || []).filter(function (c) { return c.line; }).sort(function (x, y) { return x.off - y.off; }).forEach(function (c) {
      var text = textOf(c.beat) || '', r = VT.hearLine(buf, Math.max(0, c.off - 0.04), Math.min(buf.duration, c.off + c.dur + 0.08), text, lang || VT.lineLang(text));
      if (r.heard) { heard = true; fit.push(r.fit); if (r.how === 'ear') ear++; all = all.concat(VT.cuesFrom(r.segs)); }
    });
    return { c: heard ? tidy(all) : null, fit: fit.length ? fit.reduce(function (s, v) { return s + v; }, 0) / fit.length : 0, heard: heard, ear: ear };
  };
  function tidy(c) {  // sorted, no shape twice in a row, no two cues at one moment
    var p = []; for (var i = 0; i + 1 < c.length; i += 2) p.push([Math.max(0, Math.round(c[i])), clamp(Math.round(c[i + 1]), 0, 9), i]);
    p.sort(function (a, b) { return a[0] - b[0] || a[2] - b[2]; });
    var out = [];
    p.forEach(function (x) { var L = out.length; if (L && out[L - 2] === x[0]) { out[L - 1] = x[1]; if (L > 2 && out[L - 3] === x[1]) out.length = L - 2; } else if (!L || out[L - 1] !== x[1]) out.push(x[0], x[1]); });
    return out;
  }
  VT.tidyCues = tidy;
  function idxAt(c, cs) { var lo = 0, hi = c.length / 2 - 1; if (!c.length || cs < c[0]) return -1; while (lo < hi) { var m = (lo + hi + 1) >> 1; if (c[m * 2] <= cs) lo = m; else hi = m - 1; } return lo; }
  VT.cueIndex = function (c, t) { return idxAt(c, t * 100); };
  VT.cueAt = function (c, t, loud) {
    if (!c || !c.length) return null;
    var o = 0, w = 0, n = 0;
    for (var d = -4; d <= 4; d++) { var i = idxAt(c, t * 100 + d), s = VT.SOUNDS[i < 0 ? 0 : c[i * 2 + 1]], k = 5 - Math.abs(d); o += s.open * k; w += s.wide * k; n += k; }
    var l = loud == null ? 0.8 : loud;
    return { open: o / n * (0.62 + 0.48 * clamp(l, 0, 1)), wide: w / n };
  };
  // the cues in use for a take: corrected by hand, else made with the recording, else none (the loudness mouth)
  VT.cuesOf = function (doc, take) { var m = doc.d.mouth, h = take && m && m[take.uid]; return h && h.length ? h : take && take.motion && take.motion.cues && take.motion.cues.length ? take.motion.cues : null; };
  // put them on a fresh recording (new takes only)
  VT.addCues = function (pass, doc, buf) {
    try {
      if (!pass || !pass.motion || !buf) return false;
      var r = VT.mouthCues(buf, pass.clips, function (id) { var b = doc.beat(id); return b ? b.text : ''; }, doc.d.lang);
      if (!r.c) return false;
      pass.motion.cues = r.c; return true;
    } catch (e) { console.warn('mouth shapes', e); return false; }  // the loudness mouth still works
  };
})();
