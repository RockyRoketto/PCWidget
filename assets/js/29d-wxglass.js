'use strict';
// Формы фона погоды для «Жидкого стекла» (glass), в духе «Погоды» Apple: у каждой погоды своё небо, облака с фактурой
// и светом сверху, белое солнце с острыми лучами и бликами объектива. Небо полупрозрачное: под ним видно стекло и обои.
//   ясно — солнце слева от значка и перистые облака; ночью тёмно-синее небо и мелкие мерцающие звёзды;
//   облачно — кучевые облака, переменная — то же с солнцем; туман — вытянутая дымка;
//   дождь — тонкие струи под облаками; снег — хлопья на трёх глубинах; гроза — дождь и редкие мягкие зарницы без молнии.
// Облака считаются из шума один раз (kit), в кадре только drawImage. Движок — 27-wxbg.js, посев частиц — 28-wxdraw.js.

// Небо: [верх, низ, плотность] для тёмного тона (белый текст) и светлого (тёмный текст).
var WX_AIR = {
  dark: {
    sun: ['16,80,158', '96,162,230', .6], night: ['16,16,56', '48,46,98', .66], cloud: ['74,94,126', '136,154,182', .5], fog: ['112,126,148', '164,176,194', .45],
    rain: ['44,62,94', '92,114,148', .56], storm: ['30,36,64', '74,84,118', .62], snow: ['92,118,158', '156,176,206', .5]
  },
  light: {
    sun: ['104,174,246', '206,230,252', .7], night: ['128,132,218', '206,206,242', .6], cloud: ['164,186,216', '226,234,245', .65], fog: ['184,198,216', '232,237,244', .6],
    rain: ['142,168,206', '206,220,238', .65], storm: ['136,148,192', '200,208,230', .65], snow: ['142,180,228', '220,232,248', .7]
  }
};
function wxAirKey(o) { return wxSky(o) ? (o.night ? 'night' : 'sun') : o.st; }
function wxAir(o, g, k) {
  var key = wxAirKey(o), c = WX_AIR[k.dark ? 'dark' : 'light'][key]; if (!c) return;
  if (!k.air[key]) {
    var s = k.air[key] = wxCanvas(4, 128), sg = s.getContext('2d'), gr = sg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, 'rgb(' + c[0] + ')'); gr.addColorStop(1, 'rgb(' + c[1] + ')'); sg.fillStyle = gr; sg.fillRect(0, 0, 4, 128);
  }
  g.globalAlpha = c[2]; g.drawImage(k.air[key], 0, 0, o.W, o.H); g.globalAlpha = 1;
}

function wxStep(a, b, v) { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); }
// Шум из oct октав; cx и cy — ячеек по ширине и высоте в первой. По ширине повторяется без шва.
function wxNoise(w, h, cx, cy, oct) {
  var out = new Float32Array(w * h), amp = 1, sum = 0;
  for (var i = 0; i < oct; i++, cx *= 2, cy *= 2, amp *= .46) {
    var gw = cx, gh = Math.ceil(cy) + 2, r = new Float32Array(gw * gh); sum += amp;
    for (var q = 0; q < r.length; q++) r[q] = wxR();
    for (var y = 0; y < h; y++) {
      var fy = y / h * cy, y0 = fy | 0, ty = wxStep(0, 1, fy - y0), a = y0 * gw, b = a + gw;
      for (var x = 0; x < w; x++) {
        var fx = x / w * cx, x0 = fx | 0, x1 = (x0 + 1) % gw, tx = wxStep(0, 1, fx - x0);
        var p = r[a + x0] + (r[a + x1] - r[a + x0]) * tx, s = r[b + x0] + (r[b + x1] - r[b + x0]) * tx;
        out[y * w + x] += (p + (s - p) * ty) * amp;
      }
    }
  }
  for (q = 0; q < out.length; q++) out[q] /= sum;
  return out;
}
// Полоса облаков, в картинке она дважды подряд: рисуется одним куском, без шва посреди плитки. o: cx, cy, oct — шум; lo, hi — где облако начинается и где плотное; env(v) — плотность по высоте 0..1;
// lit — сила света сверху; sh — цвет тени.
function wxCloudBand(w, h, o) {
  var n = wxNoise(w, h, o.cx, o.cy, o.oct), c = wxCanvas(w * 2, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  for (var y = 0; y < h; y++) {
    var e = o.env(y / h), up = Math.max(0, y - 5);
    for (var x = 0; x < w; x++) {
      var i = y * w + x, v = n[i], a = wxStep(o.lo, o.hi, v * (.55 + .45 * e)) * Math.min(1, e * 1.6);
      var l = clamp(.62 + (v - n[up * w + x]) * o.lit, 0, 1); // гуще, чем выше, — это верхний край, он на свету
      for (var j = 0; j < 3; j++) d[i * 4 + j] = o.sh[j] + (255 - o.sh[j]) * l;
      d[i * 4 + 3] = a * 255;
    }
  }
  g.putImageData(im, 0, 0); g.putImageData(im, w, 0); return c;
}
// Полоса плывёт и замыкается сама на себя: w и h — размер на плитке, v — скорость, id — свой сдвиг слоя.
function wxBand(o, g, dt, img, id, y, w, h, v, a) {
  if (!o.bx) o.bx = {};
  w = Math.max(w, o.W);
  if (o.bx[id] == null) o.bx[id] = wxR();
  o.bx[id] = (o.bx[id] + v * dt / w) % 1;
  g.globalAlpha = a; g.drawImage(img, (o.bx[id] - 1) * w, y, w * 2, h); g.globalAlpha = 1;
}

// Мягкое пятно: stops — [место, цвет, плотность].
function wxSpot(size, stops) {
  var o = wxCanvas(size, size), g = o.getContext('2d'), r = size / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
  stops.forEach(function (s) { gr.addColorStop(s[0], 'rgba(' + s[1] + ',' + s[2] + ')'); }); g.fillStyle = gr; g.fillRect(0, 0, size, size); return o;
}
// Лучи солнца: острые, разной длины, как у звезды в объективе.
function wxSpikes(r, n) {
  var o = wxCanvas(r * 2, r * 2), g = o.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,246,226,.6)'); gr.addColorStop(1, 'rgba(255,238,206,0)');
  g.fillStyle = gr; g.filter = 'blur(' + (r / 60).toFixed(1) + 'px)';
  for (var i = 0; i < n; i++) {
    var a = (i + wxR() * .6) / n * Math.PI * 2, L = r * (.35 + wxR() * wxR() * .65), b = r * (.016 + wxR() * .03);
    g.beginPath(); g.moveTo(r + Math.cos(a) * L, r + Math.sin(a) * L); g.lineTo(r - Math.sin(a) * b, r + Math.cos(a) * b); g.lineTo(r + Math.sin(a) * b, r - Math.cos(a) * b); g.fill();
  }
  return o;
}
// Струя длиной L со сносом wind: снизу светлая голова, вверх хвост сходит на нет.
function wxStreak(rgb, L, wind, lw) {
  var pad = lw + 1, o = wxCanvas(L * wind + pad * 2, L + pad * 2), g = o.getContext('2d'), gr = g.createLinearGradient(0, pad, 0, L + pad);
  gr.addColorStop(0, 'rgba(' + rgb + ',0)'); gr.addColorStop(.75, 'rgba(' + rgb + ',.75)'); gr.addColorStop(1, 'rgba(' + rgb + ',1)');
  g.strokeStyle = gr; g.lineWidth = lw; g.lineCap = 'round';
  g.beginPath(); g.moveTo(L * wind + pad, pad); g.lineTo(pad, L + pad); g.stroke(); return o;
}
// Зарница: быстро разгорается, гаснет почти секунду, иногда вспыхивает дважды; следующая через 5–12 с.
function wxGleam(o, t) {
  if (t > o.next) { o.ft = t; o.fx = o.W * (.4 + wxR() * .5); o.f2 = wxR() < .5 ? .7 : 0; o.next = t + 5000 + wxR() * 7000; }
  var one = function (e) { return e < 0 ? 0 : e < 90 ? e / 90 : Math.exp(-(e - 90) / 260); }, e = t - o.ft;
  return e > 2200 ? 0 : Math.max(one(e), o.f2 * one(e - 330));
}
// Сплошные облака у верхнего края: под ними идут дождь и снег.
function wxDeck(o, g, dt, k, a, v) { var h = Math.min(o.H * .8, 230); wxBand(o, g, dt, k.sheet, 'deck', -h * .12, h * 4, h, v, a); }

WX_KINDS.glass = {
  kit: function (k) {
    var w = '255,255,255', sh = k.dark ? [150, 168, 198] : [178, 198, 228], ink = k.dark ? w : '52,98,164';
    k.air = {};
    k.puffs = wxSet(2, function () { return wxCloudBand(480, 130, { cx: 5, cy: 2, oct: 6, lo: .44, hi: .62, lit: 5, sh: sh, env: function (v) { return Math.pow(Math.sin(Math.PI * clamp(v * .92 + .06, 0, 1)), .7); } }); });
    k.sheet = wxCloudBand(480, 120, { cx: 4, cy: 2, oct: 6, lo: .22, hi: .62, lit: 6, sh: sh, env: function (v) { return 1 - wxStep(.45, 1, v); } });
    k.wisps = wxCloudBand(480, 120, { cx: 3, cy: 7, oct: 5, lo: .46, hi: .8, lit: 0, sh: [255, 255, 255], env: function (v) { return Math.sin(Math.PI * v); } });
    k.mist = wxSet(2, function () { return wxCloudBand(480, 130, { cx: 2, cy: 4, oct: 4, lo: .3, hi: .72, lit: 2, sh: sh, env: function (v) { return Math.sin(Math.PI * v); } }); });
    k.halo = wxSpot(256, [[0, '255,253,246', 1], [.1, '255,251,240', .95], [.2, '255,246,226', .68], [.42, '255,242,220', .34], [.7, '236,242,252', .13], [1, '236,240,250', 0]]);
    k.spikes = [wxSpikes(300, 9), wxSpikes(300, 7)];
    k.ring = wxSpot(512, [[.78, '160,140,255', 0], [.84, '110,190,255', .5], [.89, '150,255,190', .4], [.94, '255,206,130', .45], [1, '255,140,140', 0]]);
    k.lens = wxSpot(64, [[0, w, .5], [.82, w, .7], [.92, w, .9], [1, w, 0]]); k.pink = wxSpot(64, [[0, '255,214,255', 1], [.4, '238,150,250', .6], [1, '200,120,255', 0]]);
    k.white = wxSpot(128, [[0, w, 1], [.3, w, .72], [.65, w, .2], [1, w, 0]]); k.flake = wxDot(w);
    k.drops = [.07, .18].map(function (wind) { return [[30, 1], [46, 1.4], [66, 1.8]].map(function (d) { return wxStreak(ink, d[0], wind, d[1]); }); });
  },
  // Солнце стоит левее значка погоды, иначе белый значок на нём пропадает. f — в переменную облачность свет слабее.
  sky: function (o, g, t, dt, k, f) {
    wxAir(o, g, k);
    var r = clamp(o.H * .62, 90, 210), x = o.ib.x0 - clamp(o.W * .16, 50, 120), y = Math.min(o.ib.y0, o.H * .12), q = Math.sin(t / 2600);
    var put = function (img, a, cx, cy, s) { g.globalAlpha = a * f; g.drawImage(img, cx - s, cy - s, s * 2, s * 2); };
    if (o.st === 'sun') wxBand(o, g, dt, k.wisps, 'wisp', -10, 960, Math.max(220, o.H * .9), .1, k.dark ? .4 : .7);
    put(k.ring, k.dark ? .16 : .22, x, y, r * 2.1);
    put(k.halo, .95 + .05 * q, x, y, r * 1.12);
    k.spikes.forEach(function (s, i) { // две звезды лучей чуть качаются навстречу и по очереди ярче: солнце переливается
      g.save(); g.translate(x, y); g.rotate(Math.sin(t / 9000 + i * 2) * .1 + i); put(s, .6 + .25 * (i ? q : -q), 0, 0, r * (1.15 + .06 * (i ? q : -q))); g.restore();
    });
    var fx = -.8, fy = .62, L = r * 2.3; // блики объектива по одной линии от солнца
    [[.42, .055, 'pink', .8], [.62, .14, 'lens', .13], [.84, .08, 'lens', .16], [1.12, .2, 'lens', .09]].forEach(function (b) { put(k[b[2]], b[3] * (.85 + .15 * q), x + fx * L * b[0], y + fy * L * b[0], r * b[1]); });
    g.globalAlpha = 1;
  },
  night: function (o, g, t, dt, k, f) {
    wxAir(o, g, k);
    if (o.st === 'sun') wxBand(o, g, dt, k.wisps, 'wisp', 0, 960, o.H, .1, .12);
    o.stars.forEach(function (s) {
      var big = s.s > .84, r = big ? 3.4 : 1.1 + s.s * 1.3;
      g.globalAlpha = Math.min(1, (.35 + s.s * .65) * (.62 + .38 * Math.sin(t / (500 + s.s * 900) + s.ph))) * (k.dark ? 1 : .95) * Math.max(f, .8); g.drawImage(k.flake, s.x - r, s.y / .7 - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;
  },
  cloud: function (o, g, t, dt, k) {
    var h = clamp(o.H, 150, 300), few = o.pw === 1;
    if (!few) { wxAir(o, g, k); wxDeck(o, g, dt, k, k.dark ? .4 : .75, .1); }
    wxBand(o, g, dt, k.puffs[0], 'far', -h * .1, h * 2.6, h * .7, .1, (k.dark ? .4 : .7) * (few ? .7 : 1));
    wxBand(o, g, dt, k.puffs[1], 'near', o.H - h * .82, h * 3.7, h, .2, (k.dark ? .55 : .9) * (few ? .85 : 1));
  },
  fog: function (o, g, t, dt, k) {
    wxAir(o, g, k); var a = k.dark ? .42 : .8, h = Math.max(o.H, 150);
    wxBand(o, g, dt, k.mist[0], 'f0', -h * .15, h * 4, h * .9, .16, a * (.85 + .15 * Math.sin(t / 5000)));
    wxBand(o, g, dt, k.mist[1], 'f1', o.H - h * .85, h * 5, h, .3, a * (.85 - .15 * Math.sin(t / 5000)));
  },
  rain: function (o, g, t, dt, k, storm) {
    var I = storm ? wxGleam(o, t) : 0, wind = storm ? .18 : .07, sp = (storm ? 1.25 : 1) * (.8 + o.pw * .1), set = k.drops[storm ? 1 : 0];
    wxAir(o, g, k); wxDeck(o, g, dt, k, Math.min(1, (k.dark ? .42 : .8) + I * .2), storm ? .4 : .2); // вспышка проявляет облака
    if (I > .01) { // свет изнутри туч: пятно сверху и слабый отсвет на всей плитке
      g.globalAlpha = I * (k.dark ? .12 : .3); g.fillStyle = '#fff'; g.fillRect(0, 0, o.W, o.H);
      var r = Math.max(o.W * .5, 200); g.globalAlpha = I * (k.dark ? .36 : .85); g.drawImage(k.white, o.fx - r, -r * .8, r * 2, r * 1.5);
    }
    for (var z = 0; z < 3; z++) {
      var img = set[z]; g.globalAlpha = Math.min(1, (k.dark ? .2 : .18) + z * .12 + I * .2);
      o.ps.forEach(function (p) {
        if (p.z !== z) return;
        var v = (9 + z * 5) * sp * dt; p.y += v; p.x -= v * wind;
        if (p.y > o.H + img.height) { p.y = -img.height * wxR(); p.x = wxR() * (o.W + o.H * wind); }
        g.drawImage(img, p.x, p.y - img.height);
      });
    }
    g.globalAlpha = 1;
  },
  snow: function (o, g, t, dt, k) {
    wxAir(o, g, k); wxDeck(o, g, dt, k, k.dark ? .32 : .6, .12);
    wxFlakes(o, t, dt, function (p, r) {
      if (p.z === 2) { r *= 1.7; g.globalAlpha = k.dark ? .42 : .8; g.drawImage(k.white, p.x - r, p.y - r, r * 2, r * 2); return; } // ближние не в фокусе
      g.globalAlpha = p.z ? .95 : .65; g.drawImage(k.flake, p.x - r, p.y - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;
  }
};
