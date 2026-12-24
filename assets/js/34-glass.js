'use strict';
// «Жидкое стекло»: карточки рисует холст под плитками. Каждая — толстая линза поверх обоев: в середине
// матовая, у кромки (фаска) преломляет, как выпуклое стекло, по краю блик от света сверху слева.
// Обои присылает Go (wallpaper_windows.go): __wall — картинка кусками, __wallAt — место окна на экране.
// Живых обоев Windows не отдаёт: для них преломление выключается (CFG.refract), стекло просто полупрозрачное.
// Рисуем только когда сдвинулось окно или плитки, в покое холст ничего не стоит.

var LG = { cv: null, img: null, parts: [], fit: 'fill', color: '', at: null, wall: null, wallKey: '', sig: '', raf: 0 };
var LG_BEVEL = 15, LG_BEND = 26, LG_WALL_MAX = 2560; // фаска и сдвиг луча у самого края, CSS px
var lgCalm = window.matchMedia ? window.matchMedia('(prefers-reduced-transparency: reduce)') : null;

function lgOn() { return !!CFG && CFG.theme === 'liquid'; }
function lgRefract() { return CFG.refract && !(lgCalm && lgCalm.matches); }
// Go читает обои, только пока тема включена.
function syncGlass() { postOnce('wall', lgOn() && lgRefract() ? 1 : 0); lgDraw(true); }

window.__wall = function (op, v) {
  if (op === 'begin') { LG.parts = []; return; }
  if (op === 'part') {
    var s = atob(v), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    LG.parts.push(b); return;
  }
  LG.fit = v.fit; LG.color = v.color;
  var done = function (img) { if (LG.img && LG.img.close) LG.img.close(); LG.img = img; LG.wallKey = ''; lgDraw(true); };
  var parts = LG.parts; LG.parts = [];
  if (!parts.length) { done(null); return; }
  createImageBitmap(new Blob(parts)).then(done, function () { LG.color = ''; done(null); }); // формат не открылся: без преломления
};
window.__wallAt = function (x, y, w, h) { LG.at = { x: x, y: y, w: w, h: h }; lgDraw(); };

// Куда Windows кладёт картинку на экране sw x sh.
function lgFit(fit, iw, ih, sw, sh) {
  var k = fit === 'fit' ? Math.min(sw / iw, sh / ih) : fit === 'fill' || fit === 'span' ? Math.max(sw / iw, sh / ih) : 1;
  if (fit === 'stretch') return [0, 0, sw, sh];
  if (fit === 'tile') return [0, 0, iw, ih];
  return [(sw - iw * k) / 2, (sh - ih * k) / 2, iw * k, ih * k];
}
// Экран с обоями, уменьшенный до LG_WALL_MAX: из него вырезается кусок под окном.
function lgWall() {
  if (!lgRefract() || !LG.at || (!LG.img && !LG.color)) return null;
  var key = LG.at.w + 'x' + LG.at.h;
  if (LG.wall && LG.wallKey === key) return LG.wall;
  var k = Math.min(1, LG_WALL_MAX / LG.at.w), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = Math.round(LG.at.w * k); c.height = Math.round(LG.at.h * k);
  g.fillStyle = LG.color || '#000'; g.fillRect(0, 0, c.width, c.height);
  if (LG.img) {
    var f = lgFit(LG.fit, LG.img.width, LG.img.height, LG.at.w, LG.at.h);
    g.imageSmoothingQuality = 'high'; g.scale(k, k);
    if (LG.fit === 'tile') for (var y = 0; y < LG.at.h; y += f[3]) for (var x = 0; x < LG.at.w; x += f[2]) g.drawImage(LG.img, x, y);
    else g.drawImage(LG.img, f[0], f[1], f[2], f[3]);
  }
  LG.wallKey = key;
  return (LG.wall = { cv: c, k: k });
}
// Кусок обоев под окном с полем pad, размытый на blur (физические пиксели).
function lgPatch(wall, W, H, pad, blur) {
  var c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), k = wall.k, m = Math.ceil(blur * 2);
  c.width = W + pad * 2; c.height = H + pad * 2;
  g.filter = 'blur(' + blur + 'px) saturate(1.45)';
  g.drawImage(wall.cv, (LG.at.x - pad - m) * k, (LG.at.y - pad - m) * k, (c.width + 2 * m) * k, (c.height + 2 * m) * k, -m, -m, c.width + 2 * m, c.height + 2 * m);
  return g.getImageData(0, 0, c.width, c.height);
}

// Карточка w x h с углом r в точке (x, y). st: d — масштаб экрана, light, dens 0..1; soft и sharp — куски обоев или null.
function lgCard(x, y, w, h, r, st, soft, sharp, pad) {
  var out = new ImageData(w, h), o = out.data, d = st.d, B = Math.min(LG_BEVEL * d, h * .42), bend = LG_BEND * d * B / (LG_BEVEL * d);
  var tint = st.light ? [250, 251, 254] : [16, 18, 25], a = st.light ? .2 + .34 * st.dens : .14 + .34 * st.dens, i, j, S = soft && soft.data, SW = soft && soft.width, edge = .16;
  if (soft) { // стекло подстраивается под фон: подкрашивается ровно настолько, чтобы текст читался
    var L = [];
    for (j = 4; j < h; j += 9) for (i = 4; i < w; i += 9) { var q = ((y + j + pad) * SW + x + i + pad) * 4; L.push((S[q] * 299 + S[q + 1] * 587 + S[q + 2] * 114) / 1000); }
    L.sort(function (m, n) { return m - n; });
    var ext = L[Math.floor(L.length * (st.light ? .1 : .9))] || 0;
    if (st.light && ext < 174) a = Math.max(a, (174 - ext) / (251 - ext));
    if (!st.light && ext > 92) a = Math.max(a, (ext - 92) / (ext - 18));
    if (!st.light && ext < 70) { var up = (70 - ext) / 70; tint = [16 + 62 * up, 18 + 66 * up, 25 + 74 * up]; edge += .22 * up; } // на тёмных обоях стекло светлее фона, иначе его не видно
  }
  var T = sharp && sharp.data, lx = -.5, ly = -.866, hx = w / 2, hy = h / 2, xm = soft ? soft.width - 2 : 0, ym = soft ? soft.height - 2 : 0;
  var pick = function (px, py, c, mix) { // точка обоев: у кромки резкая, к середине матовая
    px = px < 0 ? 0 : px > xm ? xm : px; py = py < 0 ? 0 : py > ym ? ym : py;
    var ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, p = (iy * SW + ix) * 4 + c, n = p + SW * 4;
    var s = (T[p] * (1 - fx) + T[p + 4] * fx) * (1 - fy) + (T[n] * (1 - fx) + T[n + 4] * fx) * fy;
    return s + (S[p] - s) * mix;
  };
  for (j = 0; j < h; j++) for (i = 0; i < w; i++) {
    var cx = i + .5 - hx, cy = j + .5 - hy, ax = Math.abs(cx) - hx + r, ay = Math.abs(cy) - hy + r, nx = 0, ny = 0, sd;
    if (ax > 0 && ay > 0) { var l = Math.sqrt(ax * ax + ay * ay); sd = l - r; nx = ax / l; ny = ay / l; }
    else if (ax > ay) { sd = ax - r; nx = 1; } else { sd = ay - r; ny = 1; }
    var k = (j * w + i) * 4, cov = .5 - sd;
    if (cov <= 0) continue;
    if (cov > 1) cov = 1;
    if (cx < 0) nx = -nx; if (cy < 0) ny = -ny;
    var t = sd < 0 ? -sd / B : 0, R, G, Bl, al = 1, tt = a;
    if (t >= 1) {
      if (soft) { var z = ((y + j + pad) * SW + x + i + pad) * 4; R = S[z]; G = S[z + 1]; Bl = S[z + 2]; }
    } else if (soft) { // выпуклая фаска: чем ближе к краю, тем круче поверхность и сильнее сдвиг луча внутрь
      var u = 1 - t, s = bend * (1 - Math.sqrt(1 - u * u * .98)), bx = x + i + pad, by = y + j + pad, mix = t * t * (3 - 2 * t);
      R = pick(bx - nx * s * .95, by - ny * s * .95, 0, mix); G = pick(bx - nx * s, by - ny * s, 1, mix); Bl = pick(bx - nx * s * 1.05, by - ny * s * 1.05, 2, mix);
      tt = a * (.72 + .28 * mix);
    }
    if (soft) { R += (tint[0] - R) * tt; G += (tint[1] - G) * tt; Bl += (tint[2] - Bl) * tt; }
    else { R = tint[0]; G = tint[1]; Bl = tint[2]; al = (st.light ? .5 : .42) + .42 * st.dens; }
    if (t < 1) { // блик: вдоль края к свету и напротив, внутри мягкое свечение
      var e = -sd / d, nl = nx * lx + ny * ly, face = nl > 0 ? nl : -nl * .62;
      var hi = Math.exp(-e * e / 1.1) * (edge + .62 * face * face * face) + (1 - t) * (1 - t) * .09 * (nl > 0 ? nl : 0);
      if (st.light) hi *= 1.25;
      if (hi > .95) hi = .95;
      R += (255 - R) * hi; G += (255 - G) * hi; Bl += (255 - Bl) * hi; al = al + (1 - al) * hi;
      if (nl < 0) { var sh = 1 + nl * (st.light ? .1 : .2) * (1 - t); R *= sh; G *= sh; Bl *= sh; } // дальняя от света сторона чуть темнее
    }
    o[k] = R; o[k + 1] = G; o[k + 2] = Bl; o[k + 3] = 255 * al * cov;
  }
  return out;
}

function lgRects(d) {
  return $$('.cb, .cr', rootEl).map(function (e) {
    var b = e.getBoundingClientRect(), x = Math.round(b.left * d), y = Math.round(b.top * d);
    return { x: x, y: y, w: Math.round(b.right * d) - x, h: Math.round(b.bottom * d) - y, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, e: e };
  }).filter(function (q) { return q.w > 8 && q.h > 8; });
}
function lgDraw(force) {
  if (force) LG.sig = '';
  if (!LG.raf) LG.raf = requestAnimationFrame(function () { LG.raf = 0; lgPaint(); });
}
function lgPaint() {
  if (!lgOn()) { if (LG.cv) { LG.cv.remove(); LG.cv = null; } LG.img = LG.wall = null; LG.sig = ''; return; }
  if (editing) lgDraw(); // плитки таскают мышью: стекло едет за ними
  var d = window.devicePixelRatio || 1, list = lgRects(d), W = Math.round(innerWidth * d), H = Math.round(innerHeight * d), zoom = CFG.scale / 100;
  var sig = [W, H, d, LG.at && [LG.at.x, LG.at.y, LG.at.w, LG.at.h], list.map(function (q) { return [q.x, q.y, q.w, q.h, q.r]; })].join();
  if (sig === LG.sig || !W || !H) return;
  LG.sig = sig;
  if (!LG.cv) { LG.cv = mk('<canvas id="lg" aria-hidden="true"></canvas>'); document.body.insertBefore(LG.cv, rootEl); }
  if (LG.cv.width !== W || LG.cv.height !== H) { LG.cv.width = W; LG.cv.height = H; }
  var g = LG.cv.getContext('2d'), wall = lgWall(), pad = Math.ceil((LG_BEND + 4) * d), dens = lgCalm && lgCalm.matches ? 1 : (CFG.glass - 20) / 75;
  var st = { d: d, light: isLight(), dens: dens }, soft = wall && lgPatch(wall, W, H, pad, (3 + 13 * dens) * d), sharp = wall && lgPatch(wall, W, H, pad, .7 * d);
  g.clearRect(0, 0, W, H);
  list.forEach(function (q) {
    var r = Math.min(q.r * zoom * d, q.h / 2, q.w / 2), c = document.createElement('canvas');
    c.width = q.w; c.height = q.h;
    c.getContext('2d').putImageData(lgCard(q.x, q.y, q.w, q.h, r, st, soft, sharp, pad), 0, 0);
    g.save(); // тень только снаружи: сквозь стекло её не видно
    var out = new Path2D(); out.rect(0, 0, W, H); out.roundRect(q.x, q.y, q.w, q.h, r); g.clip(out, 'evenodd');
    g.shadowColor = st.light ? 'rgba(20,28,51,.2)' : 'rgba(0,0,0,.34)'; g.shadowBlur = 7 * d; g.shadowOffsetY = 1.5 * d;
    g.fillStyle = '#000'; g.beginPath(); g.roundRect(q.x, q.y, q.w, q.h, r); g.fill();
    g.restore();
    g.drawImage(c, q.x, q.y);
  });
}
window.addEventListener('resize', function () { lgDraw(); });
