'use strict';
// «Жидкое стекло»: карточки рисует холст под плитками (шейдер — 33-glass-gl.js), здесь обои, место и яркость.
// Обои присылает Go (wallpaper_windows.go): __wall — картинка кусками, __wallAt — место окна на экране.
// Живых обоев Windows не отдаёт: для них преломление выключается (CFG.refract), стекло просто полупрозрачное.
// Рисуем только когда сдвинулось окно или плитки, в покое холст ничего не стоит.
// Тон «как в Windows» здесь следует за обоями, как у Apple: на светлых текст тёмный, на остальных белый.

var LG = { cv: null, gl: null, img: null, blob: null, busy: false, imgT: 0, parts: [], fit: 'fill', color: '', at: null, wall: null, wallKey: '', sig: '', raf: 0, light: null };
var LG_WALL_MAX = 2560, LG_LUM = 8; // сторона экрана с обоями; ячейка карты яркости в его пикселях
var lgCalm = window.matchMedia ? window.matchMedia('(prefers-reduced-transparency: reduce)') : null;

function lgOn() { return !!CFG && CFG.theme === 'liquid'; }
function lgRefract() { return CFG.refract && !(lgCalm && lgCalm.matches); }
function lgDens() { return clamp((CFG.glass - 20) / 75, 0, 1); }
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
  lgFree(); LG.blob = LG.parts.length ? new Blob(LG.parts) : null; LG.parts = []; LG.wallKey = '';
  lgDraw(true);
};
// Распакованные обои занимают десятки мегабайт: держим сжатый файл, картинку открываем, когда экран надо собрать заново.
function lgFree() { clearTimeout(LG.imgT); if (LG.img && LG.img.close) LG.img.close(); LG.img = null; }
function lgOpen() {
  var blob = LG.blob;
  if (LG.busy) return;
  LG.busy = true;
  createImageBitmap(blob).then(function (img) { LG.busy = false; if (LG.blob === blob && lgOn()) LG.img = img; else img.close(); lgDraw(true); },
    function () { LG.busy = false; if (LG.blob === blob) { LG.blob = null; LG.color = ''; } lgDraw(true); }); // формат не открылся: без преломления
}
window.__wallAt = function (x, y, w, h) { LG.at = { x: x, y: y, w: w, h: h }; lgDraw(); };

// Куда Windows кладёт картинку на экране sw x sh.
function lgFit(fit, iw, ih, sw, sh) {
  var k = fit === 'fit' ? Math.min(sw / iw, sh / ih) : fit === 'fill' || fit === 'span' ? Math.max(sw / iw, sh / ih) : 1;
  if (fit === 'stretch') return [0, 0, sw, sh];
  if (fit === 'tile') return [0, 0, iw, ih];
  return [(sw - iw * k) / 2, (sh - ih * k) / 2, iw * k, ih * k];
}
// Экран с обоями: матовый и почти резкий, и карта яркости. Готовится один раз, пока не сменились обои или плотность.
function lgWall() {
  if (!lgRefract() || !LG.at || (!LG.blob && !LG.color)) return null;
  var dens = lgDens(), key = [LG.at.w, LG.at.h, dens, devicePixelRatio].join();
  if (LG.wall && LG.wallKey === key) return LG.wall;
  if (LG.blob && !LG.img) { lgOpen(); return LG.wall; }
  clearTimeout(LG.imgT); LG.imgT = setTimeout(lgFree, 4000); // плотность могут ещё двигать
  var k0 = Math.min(1, LG_WALL_MAX / LG.at.w);
  var make = function (blur, k) {
    var w = Math.round(LG.at.w * k), h = Math.round(LG.at.h * k), px = devicePixelRatio * k, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w; c.height = h;
    g.fillStyle = LG.color || '#000'; g.fillRect(0, 0, w, h);
    if (!LG.img) return c;
    if (blur) g.filter = 'blur(' + (blur * px).toFixed(2) + 'px)';
    var f = lgFit(LG.fit, LG.img.width, LG.img.height, LG.at.w, LG.at.h);
    g.imageSmoothingQuality = 'high'; g.scale(k, k);
    if (LG.fit === 'tile') for (var y = 0; y < LG.at.h; y += f[3]) for (var x = 0; x < LG.at.w; x += f[2]) g.drawImage(LG.img, x, y);
    else g.drawImage(LG.img, f[0], f[1], f[2], f[3]);
    return c;
  };
  var soft = make(1.5 + 11 * dens * dens, k0 / 2), sharp = make(2.1, k0), m = document.createElement('canvas'), g = m.getContext('2d');
  m.width = Math.ceil(soft.width / LG_LUM); m.height = Math.ceil(soft.height / LG_LUM);
  g.imageSmoothingQuality = 'high'; g.drawImage(soft, 0, 0, m.width, m.height);
  LG.wallKey = key;
  return (LG.wall = { soft: soft, sharp: sharp, lum: g.getImageData(0, 0, m.width, m.height), sent: false });
}
// Яркость обоев (0..255) под прямоугольником окна, по возрастанию.
function lgLums(wall, x, y, w, h) {
  var L = wall.lum, kx = L.width / LG.at.w, ky = L.height / LG.at.h, out = [];
  for (var j = Math.floor((LG.at.y + y) * ky); j <= (LG.at.y + y + h) * ky; j++) for (var i = Math.floor((LG.at.x + x) * kx); i <= (LG.at.x + x + w) * kx; i++) {
    if (i < 0 || j < 0 || i >= L.width || j >= L.height) continue;
    var p = (j * L.width + i) * 4; out.push((L.data[p] * 299 + L.data[p + 1] * 587 + L.data[p + 2] * 114) / 1000);
  }
  return out.length ? out.sort(function (a, b) { return a - b; }) : [0];
}
// Вуаль (белого в стекле) и затемнение: ровно столько, чтобы текст читался.
function lgTone(q, wall, light, dens) {
  q.veil = light ? .24 + .3 * dens : .07 + .1 * dens; q.dim = 0;
  if (!wall) return;
  var L = lgLums(wall, q.x, q.y, q.w, q.h), lo = L[Math.floor(L.length * .1)], hi = L[Math.floor((L.length - 1) * .9)];
  if (light) { if (lo < 168) q.veil = Math.max(q.veil, (168 - lo) / (255 - lo)); return; }
  if (hi < 70) q.veil += .05 * (1 - hi / 70);
  var v = hi + (255 - hi) * q.veil;
  if (v > 122) q.dim = 1 - 122 / v;
}

function lgRects(d) {
  return $$('.cb, .cr', rootEl).map(function (e) {
    var b = e.getBoundingClientRect(), x = Math.round(b.left * d), y = Math.round(b.top * d);
    return { x: x, y: y, w: Math.round(b.right * d) - x, h: Math.round(b.bottom * d) - y, r: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 };
  }).filter(function (q) { return q.w > 8 && q.h > 8; });
}
function lgDraw(force) {
  if (force) LG.sig = '';
  if (!LG.raf) LG.raf = requestAnimationFrame(function () { LG.raf = 0; lgPaint(); });
}
function lgDrop() { if (LG.gl) LG.gl.lose(); if (LG.cv) LG.cv.remove(); LG.cv = LG.gl = null; LG.wall = null; LG.sig = ''; }
function lgPaint() {
  if (!lgOn()) { if (LG.cv) lgDrop(); lgFree(); LG.blob = LG.wall = LG.light = null; return; }
  if (editing) lgDraw(); // плитки таскают мышью: стекло едет за ними
  var d = window.devicePixelRatio || 1, list = lgRects(d), W = Math.round(innerWidth * d), H = Math.round(innerHeight * d), zoom = CFG.scale / 100, wall = lgWall();
  if (wall && CFG.tone === 'auto') { // с запасом, чтобы тон не мигал на границе
    var all = lgLums(wall, 0, 0, W, H), mid = all[all.length >> 1], was = LG.light;
    LG.light = was ? mid > 140 : mid > 165;
    if (was !== LG.light) { applyBody(); return; } // applyBody перерисует стекло
  } else LG.light = null;
  var sig = [W, H, d, LG.at && [LG.at.x, LG.at.y, LG.at.w, LG.at.h], list.map(function (q) { return [q.x, q.y, q.w, q.h, q.r]; })].join();
  if (sig === LG.sig || !W || !H) return;
  if (!LG.cv) {
    LG.cv = mk('<canvas id="lg" aria-hidden="true"></canvas>'); document.body.insertBefore(LG.cv, rootEl);
    LG.gl = lgGl(LG.cv);
    LG.cv.addEventListener('webglcontextlost', function () { if (this === LG.cv) { LG.gl = null; lgDrop(); setTimeout(lgDraw, 500); } }); // сон, смена драйвера
  }
  if (!LG.gl) return;
  LG.sig = sig;
  if (LG.cv.width !== W || LG.cv.height !== H) { LG.cv.width = W; LG.cv.height = H; }
  if (wall && !wall.sent) { LG.gl.walls(wall.soft, wall.sharp); wall.sent = true; wall.soft.width = wall.sharp.width = 0; wall.soft = wall.sharp = null; } // дальше они живут в видеопамяти
  var light = isLight(), dens = lgDens();
  list.forEach(function (q) { q.r = Math.min(q.r * zoom * d, q.h / 2, q.w / 2); lgTone(q, wall, light, dens); });
  LG.gl.draw({ W: W, H: H, d: d, light: light, has: !!wall, flat: lgCalm && lgCalm.matches ? .94 : (light ? .5 : .4) + .42 * dens, at: LG.at }, list);
}
window.addEventListener('resize', function () { lgDraw(); });

// Кольцо, как в виджете «Батареи»: доля дугой, число плитки стоит внутри (theme-liquid.css).
function ringViz() {
  var el = mk('<svg class="ringv" viewBox="-20 -20 40 40" aria-hidden="true"><circle class="tr" r="17"/><circle class="pg" r="17" pathLength="100" transform="rotate(-90)"/></svg>'), pg = el.lastChild;
  return { el: el, set: function (o) { var p = clamp(o.pct || 0, 0, 100); pg.style.strokeDasharray = (p && Math.max(p, .1)) + ' 100'; pg.style.opacity = p ? 1 : 0; } };
}
