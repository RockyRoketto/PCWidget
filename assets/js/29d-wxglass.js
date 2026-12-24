'use strict';
// Формы фона погоды для «Жидкого стекла» (glass), в духе «Погоды» Apple. Всё светлое и полупрозрачное: сквозь рисунок
// видно стекло и обои. Тёмных туч нет: на стекле они выглядят грязью. Общий посев частиц — в 28-wxdraw.js.
//   ясно — тёплый свет из правого верхнего угла и медленно плывущие лучи; ночью мерцающие звёзды;
//   облачно и туман — белая дымка; дождь — тонкие струи, светлая голова и тающий хвост;
//   снег — хлопья на трёх глубинах; гроза — дождь и редкие мягкие зарницы без молнии.
// На светлом тоне белое по белому не видно, поэтому струям, хлопьям и звёздам добавлен голубой, а не серый.
// Спрайты готовятся один раз (kit), в кадре только drawImage: так дешевле, чем градиенты и размытие.

// Мягкое пятно: середина плотная, край сходит на нет без видимой границы.
function wxSoft(rgb, size) {
  var o = wxCanvas(size, size), g = o.getContext('2d'), r = size / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
  for (var i = 0; i <= 8; i++) gr.addColorStop(i / 8, 'rgba(' + rgb + ',' + Math.pow(Math.cos(i / 8 * Math.PI / 2), 2).toFixed(3) + ')');
  g.fillStyle = gr; g.fillRect(0, 0, size, size); return o;
}
// Клуб дымки: пятна вдоль длинной полосы, к краям мельче и бледнее.
function wxVeil(rgb, w, h) {
  var o = wxCanvas(w, h), g = o.getContext('2d'), dot = wxSoft(rgb, 128);
  for (var i = 0; i < 26; i++) {
    var e = wxR() * 2 - 1, r = h * (.22 + (1 - Math.abs(e)) * (.12 + wxR() * .14)), x = w / 2 + e * (w / 2 - r * 1.7), y = h / 2 + (wxR() - .5) * (h - 2 * r) * .8;
    g.globalAlpha = .16 + wxR() * .2; g.drawImage(dot, x - r * 1.7, y - r, r * 3.4, r * 2);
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
// Лучи: широкие размытые клинья из центра, к концу тают.
function wxRays(rgb, r) {
  var o = wxCanvas(r * 2, r * 2), g = o.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, 'rgba(' + rgb + ',1)'); gr.addColorStop(.5, 'rgba(' + rgb + ',.45)'); gr.addColorStop(1, 'rgba(' + rgb + ',0)');
  g.fillStyle = gr; g.filter = 'blur(' + Math.round(r / 40) + 'px)';
  for (var i = 0; i < 14; i++) {
    var a = (i + wxR() * .7) / 14 * Math.PI * 2, w = .04 + wxR() * .1;
    g.globalAlpha = .4 + wxR() * .6; g.beginPath(); g.moveTo(r, r); g.arc(r, r, r, a - w, a + w); g.fill();
  }
  return o;
}
// Зарница: быстро разгорается, гаснет почти секунду, иногда вспыхивает дважды; следующая через 5–12 с.
function wxGleam(o, t) {
  if (t > o.next) { o.ft = t; o.fx = o.W * (.15 + wxR() * .7); o.f2 = wxR() < .5 ? .7 : 0; o.next = t + 5000 + wxR() * 7000; }
  var one = function (e) { return e < 0 ? 0 : e < 90 ? e / 90 : Math.exp(-(e - 90) / 260); }, e = t - o.ft;
  return e > 2200 ? 0 : Math.max(one(e), o.f2 * one(e - 330));
}

// Небо на светлом тоне: голубое сверху, к низу бледнее. Белому рисунку есть на чём быть видным.
function wxWash(o, g, k, a) { if (!k.dark) { g.globalAlpha = a; g.drawImage(o.night && wxSky(o) ? k.dusk : k.air, 0, 0, o.W, o.H); g.globalAlpha = 1; } }
function wxAir(rgb) {
  var o = wxCanvas(4, 128), g = o.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(' + rgb + ',1)'); gr.addColorStop(1, 'rgba(' + rgb + ',.3)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128); return o;
}
// Дымка плывёт полосами и возвращается с другого края.
function wxHaze(o, g, dt, k, a, list, v) {
  list.forEach(function (p) {
    p.x += p.v * v * dt; var img = k.veils[p.k % 4], w = img.width * p.s; if (p.x > o.W + 20) p.x = -w;
    g.globalAlpha = a * (p.a || 1); g.drawImage(img, p.x, p.y, w, img.height * p.s);
  });
  g.globalAlpha = 1;
}

WX_KINDS.glass = {
  kit: function (k) {
    var w = '255,255,255', ink = k.dark ? w : '62,112,178';
    k.warm = wxSoft(k.dark ? '255,178,64' : '255,170,40', 256); k.core = wxSoft('255,246,220', 128);
    k.rays = wxRays(k.dark ? '255,224,160' : '255,186,70', 380);
    k.veils = wxSet(4, function (i) { return wxVeil(w, 460 + i * 40, 150 + i * 16); });
    k.white = wxSoft(w, 128); k.blue = wxSoft('120,170,235', 128);
    k.air = wxAir('112,166,236'); k.dusk = wxAir('92,104,206');
    k.flake = wxDot(w); k.star = wxSoft(w, 32);
    k.drops = [.1, .2].map(function (wind) { return [[26, 1.1], [40, 1.5], [58, 2]].map(function (d) { return wxStreak(ink, d[0], wind, d[1]); }); });
  },
  sky: function (o, g, t, dt, k, f) {
    var x = o.W - 26, y = 6, s = Math.min(o.W * 1.1, 520), b = .94 + .06 * Math.sin(t / 2600), put = function (img, a, r) { g.globalAlpha = a * f; g.drawImage(img, x - r, y - r, r * 2, r * 2); };
    put(k.warm, (k.dark ? .5 : .55) * b, s);
    [1, -1].forEach(function (d) { // два слоя лучей навстречу друг другу: свет переливается
      g.save(); g.translate(x, y); g.rotate(t / 60000 * d + (d > 0 ? 0 : 1)); g.globalAlpha = (k.dark ? .16 : .2) * f; g.drawImage(k.rays, -s, -s, s * 2, s * 2); g.restore();
    });
    put(k.core, (k.dark ? .6 : .8) * b, s * .34);
    g.globalAlpha = 1;
  },
  night: function (o, g, t, dt, k, f) {
    wxWash(o, g, k, .42 * f);
    o.stars.forEach(function (s) {
      var big = s.s > .86, r = big ? 5 : 1.6 + s.s * 1.8;
      g.globalAlpha = (k.dark ? .3 + s.s * .6 : .6 + s.s * .4) * (.6 + .4 * Math.sin(t / (700 + s.s * 900) + s.ph)) * f; g.drawImage(k.star, s.x - r, s.y - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;
  },
  cloud: function (o, g, t, dt, k) { if (o.pw !== 1) wxWash(o, g, k, .34); wxHaze(o, g, dt, k, k.dark ? .3 : .6, o.ps, .6); },
  fog: function (o, g, t, dt, k) {
    wxWash(o, g, k, .24);
    o.ps.forEach(function (p) {
      var img = k.veils[p.k % 4], w = img.width * 1.4; p.x += p.v * dt; if (p.x > o.W) p.x = -w;
      g.globalAlpha = (k.dark ? .26 : .5) * (.75 + .25 * Math.sin(t / 4000 + p.ph)); g.drawImage(img, p.x, p.y, w, img.height * .8);
    });
    g.globalAlpha = 1;
  },
  rain: function (o, g, t, dt, k, storm) {
    var I = storm ? wxGleam(o, t) : 0, wind = storm ? .2 : .1, sp = (storm ? 1.25 : 1) * (.8 + o.pw * .1), set = k.drops[storm ? 1 : 0];
    wxWash(o, g, k, storm ? .5 : .4); wxHaze(o, g, dt, k, k.dark ? .16 : .4, o.cl, 1);
    if (I > .01) { // свет изнутри туч: широкое пятно сверху и слабый отсвет на всей плитке
      g.globalAlpha = I * (k.dark ? .16 : .4); g.fillStyle = '#fff'; g.fillRect(0, 0, o.W, o.H);
      var r = Math.max(o.W * .55, 220); g.globalAlpha = I * (k.dark ? .45 : .9); g.drawImage(k.white, o.fx - r, -r * .8, r * 2, r * 1.5);
    }
    for (var z = 0; z < 3; z++) {
      var img = set[z]; g.globalAlpha = Math.min(1, (k.dark ? .2 : .18) + z * .12 + I * .2);
      o.ps.forEach(function (p) {
        if (p.z !== z) return;
        var v = (9 + z * 5) * sp * dt; p.y += v; p.x -= v * wind;
        if (p.y > o.H + 6) { p.y = -img.height * wxR(); p.x = wxR() * (o.W + o.H * wind); }
        g.drawImage(img, p.x, p.y - img.height);
      });
    }
    g.globalAlpha = 1;
  },
  snow: function (o, g, t, dt, k) {
    wxWash(o, g, k, .55); wxHaze(o, g, dt, k, k.dark ? .12 : .25, o.cl, 1);
    wxFlakes(o, t, dt, function (p, r) {
      if (p.z === 2) { r *= 1.7; g.globalAlpha = k.dark ? .4 : .7; g.drawImage(k.white, p.x - r, p.y - r, r * 2, r * 2); return; } // ближние не в фокусе
      if (!k.dark) { g.globalAlpha = .28; g.drawImage(k.blue, p.x - r * 3, p.y - r * 3, r * 6, r * 6); }
      g.globalAlpha = p.z ? .9 : .6; g.drawImage(k.flake, p.x - r, p.y - r, r * 2, r * 2);
    });
    g.globalAlpha = 1;
  }
};
