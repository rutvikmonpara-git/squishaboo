/* Squishaboo - original HTML5 casual game for YouTube Playables.
   Plain JS + canvas. No build step, no external assets, no audio files.
   All art is drawn in code and all sound is synthesized with WebAudio. */
(() => {
'use strict';

/* ------------------------------------------------------------------ utils */
const TAU = Math.PI * 2, PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const easeOutBack = t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeInOut = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const FONT = '"Arial Rounded MT Bold","Nunito","Trebuchet MS",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

function hexRgb(h) {
  h = h.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
/* shade('#rrggbb', +0.4) lightens, shade(c, -0.2) darkens; optional alpha */
function shade(hex, a, al) {
  const c = hexRgb(hex);
  let r, g, b;
  if (a >= 0) { r = c[0] + (255 - c[0]) * a; g = c[1] + (255 - c[1]) * a; b = c[2] + (255 - c[2]) * a; }
  else { r = c[0] * (1 + a); g = c[1] * (1 + a); b = c[2] * (1 + a); }
  return al == null ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${al})`;
}
function rrect(g, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
function text(g, str, x, y, size, color, align, weight) {
  g.font = `${weight || 800} ${size}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = align || 'left';
  g.textBaseline = 'middle';
  g.fillText(str, x, y);
}
function fitText(g, str, maxW, size, weight) {
  g.font = `${weight || 800} ${size}px ${FONT}`;
  const m = g.measureText(str).width;
  return m > maxW ? size * maxW / m : size;
}

/* ------------------------------------------------------------ YouTube SDK */
const yt = () => { const g = globalThis.ytgame; return g && typeof g === 'object' ? g : null; };
const inYT = () => !!(yt() && yt().IN_PLAYABLES_ENV);
let firstFrameSent = false, gameReadySent = false, errorLogged = false;
function sdkFirstFrame() {
  if (firstFrameSent) return; firstFrameSent = true;
  try { const g = yt(); g && g.game && g.game.firstFrameReady && g.game.firstFrameReady(); } catch (e) { /* ignore */ }
}
function sdkGameReady() {
  if (gameReadySent || !firstFrameSent) return; gameReadySent = true;
  try { const g = yt(); g && g.game && g.game.gameReady && g.game.gameReady(); } catch (e) { /* ignore */ }
}
function sdkLogError() {
  if (errorLogged) return; errorLogged = true;
  try { const g = yt(); g && g.health && g.health.logError && g.health.logError(); } catch (e) { /* ignore */ }
}
function sdkHooks(h) {
  const g = yt();
  const audio = v => { try { h.audio(!!v); } catch (e) { /* ignore */ } };
  /* Outside YouTube the SDK reports audio as disabled, so only trust it inside Playables. */
  if (!g || !g.IN_PLAYABLES_ENV) { audio(true); return; }
  try { typeof (g.system && g.system.isAudioEnabled) === 'function' ? audio(g.system.isAudioEnabled()) : audio(true); } catch (e) { audio(true); }
  try { g.system && g.system.onAudioEnabledChange && g.system.onAudioEnabledChange(audio); } catch (e) { /* ignore */ }
  try { g.system && g.system.onPause && g.system.onPause(() => { try { h.pause(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
  try { g.system && g.system.onResume && g.system.onResume(() => { try { h.resume(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------- save */
const SAVE_KEY = 'squishaboo-save-v1';
const PACK_EVERY = 40;             /* satisfying actions per new sound pack */
const defaultSave = () => ({ v: 1, acts: 0, pack: 0, mute: false, haptics: true, streak: 0, best: 0, last: '', toy: 0 });
function sanitize(raw) {
  const d = defaultSave();
  let s = raw;
  if (typeof raw === 'string') { if (!raw) return d; try { s = JSON.parse(raw); } catch (e) { return d; } }
  if (!s || typeof s !== 'object') return d;
  const int = (x, max) => { x = Math.floor(Number(x)); return !Number.isFinite(x) || x < 0 ? 0 : Math.min(x, max); };
  d.acts = int(s.acts, 1e9); d.pack = int(s.pack, 3); d.streak = int(s.streak, 100000);
  d.best = Math.max(int(s.best, 100000), d.streak); d.toy = int(s.toy, 3);
  d.mute = !!s.mute; d.haptics = s.haptics !== false;
  d.last = typeof s.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.last) ? s.last : '';
  return d;
}
function mergeSave(a, b) {
  const x = sanitize(a), y = sanitize(b), m = defaultSave();
  m.acts = Math.max(x.acts, y.acts); m.best = Math.max(x.best, y.best);
  const newer = y.last > x.last ? y : x;
  m.last = newer.last; m.streak = newer.streak; m.pack = newer.pack; m.mute = newer.mute; m.haptics = newer.haptics; m.toy = newer.toy;
  return m;
}
let save = defaultSave(), saveLoaded = false, saveViaYT = false, saveTimer = 0, saveChain = Promise.resolve();
function loadSave() {
  const g = yt();
  if (g && g.IN_PLAYABLES_ENV && g.game && g.game.loadData) {
    saveViaYT = true; saveLoaded = false;
    return Promise.resolve().then(() => g.game.loadData()).then(d => { save = mergeSave(save, d); saveLoaded = true; })
      .catch(() => { saveLoaded = false; });
  }
  saveViaYT = false;
  try { save = sanitize(globalThis.localStorage ? globalThis.localStorage.getItem(SAVE_KEY) : null); } catch (e) { save = defaultSave(); }
  saveLoaded = true;
  return Promise.resolve();
}
function writeSave() {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!saveLoaded) return saveChain;
  const str = JSON.stringify(save);
  const g = yt();
  if (saveViaYT && g && g.IN_PLAYABLES_ENV && g.game && g.game.saveData) {
    saveChain = saveChain.catch(() => {}).then(() => g.game.saveData(str)).catch(() => {
      try { g.health && g.health.logWarning && g.health.logWarning(); } catch (e) { /* ignore */ }
    });
    return saveChain;
  }
  if (!saveViaYT) { try { globalThis.localStorage && globalThis.localStorage.setItem(SAVE_KEY, str); } catch (e) { /* ignore */ } }
  return saveChain;
}
function queueSave() { if (!saveTimer) saveTimer = setTimeout(writeSave, 1500); }

/* day / streak */
const p2 = n => (n < 10 ? '0' : '') + n;
const dayKey = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
function daysBetween(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
}
const today = () => dayKey(new Date());
function liveStreak() {
  if (!save.last) return 0;
  const g = daysBetween(save.last, today());
  return g <= 1 ? save.streak : 0;
}
function countedToday() { return save.last === today(); }
function registerDay() {
  const t = today();
  if (save.last === t) return;
  const g = save.last ? daysBetween(save.last, t) : 99;
  save.streak = g === 1 ? save.streak + 1 : g < 0 ? Math.max(1, save.streak) : 1;
  save.best = Math.max(save.best, save.streak);
  save.last = t;
  toast(save.streak > 1 ? `${save.streak} day streak!` : 'Streak started!');
  queueSave();
}

/* ------------------------------------------------------------ sound packs */
const PACKS = [
  { name: 'Classic', desc: 'Soft & round', wave: 'sine', sweep: .55, dur: 1, noise: .25, nf: 2400, nq: 1, base: 1 },
  { name: 'Crunchy', desc: 'Snappy & crisp', wave: 'triangle', sweep: .4, dur: .7, noise: 1, nf: 1500, nq: .8, base: .6 },
  { name: 'Bubbly', desc: 'Watery bloops', wave: 'sine', sweep: 1.9, dur: 1.4, noise: .06, nf: 3500, nq: 3, base: 1.15 },
  { name: 'Retro', desc: '8-bit blips', wave: 'square', sweep: .5, dur: .6, noise: .12, nf: 3000, nq: 1, base: .9 },
];
const unlockedCount = () => clamp(1 + Math.floor(save.acts / PACK_EVERY), 1, PACKS.length);
const packIdx = () => Math.min(save.pack, unlockedCount() - 1);

const S = {
  w: 1, h: 1, dpr: 1, t: 0, safe: { t: 0, r: 0, b: 0, l: 0 }, toy: 0, panel: false, paused: false, ready: false,
  ytAudio: true, audioActive: false, toastText: '', toastT: 0, knownUnlocked: 1, pressed: null, reduced: false,
};

/* ------------------------------------------------------------------ audio */
const A = { ctx: null, master: null, nbuf: null, voices: 0, last: 0 };
function audioOK() { return S.ytAudio && !save.mute && S.audioActive && !S.paused; }
function getCtx() {
  if (!audioOK()) return null;
  if (!A.ctx) {
    const C = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!C) return null;
    try { A.ctx = new C(); } catch (e) { return null; }
    const comp = A.ctx.createDynamicsCompressor();
    A.master = A.ctx.createGain(); A.master.gain.value = .8;
    A.master.connect(comp); comp.connect(A.ctx.destination);
    const n = Math.floor(A.ctx.sampleRate * .6);
    A.nbuf = A.ctx.createBuffer(1, n, A.ctx.sampleRate);
    const d = A.nbuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {});
  return A.ctx;
}
function tone(f0, f1, dur, type, gain, delay) {
  const c = getCtx(); if (!c || A.voices > 26) return;
  const t = c.currentTime + (delay || 0);
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002, gain), t + Math.min(.008, dur * .25));
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(A.master); o.start(t); o.stop(t + dur + .03);
  A.voices++; o.onended = () => { A.voices--; };
}
function noise(dur, ftype, f0, f1, q, gain, delay) {
  const c = getCtx(); if (!c || A.voices > 26) return;
  const t = c.currentTime + (delay || 0);
  const s = c.createBufferSource(); s.buffer = A.nbuf;
  const f = c.createBiquadFilter(); f.type = ftype; f.Q.value = q || 1;
  f.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(.0002, gain), t + Math.min(.006, dur * .2));
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(A.master); s.start(t, Math.random() * .15); s.stop(t + dur + .03);
  A.voices++; s.onended = () => { A.voices--; };
}
const SCALE = [0, 2, 4, 7, 9];
const noteFreq = (n, base) => base * 330 * Math.pow(2, (SCALE[n % 5] + 12 * Math.floor(n / 5)) / 12);
const P = () => PACKS[packIdx()];
const sfx = {
  pop(n) {
    const p = P(), f = noteFreq(n | 0, p.base) * rand(.98, 1.03);
    tone(f, f * p.sweep, .1 * p.dur, p.wave, .2);
    noise(.03 + .02 * p.dur, 'bandpass', p.nf, p.nf * .5, p.nq, .22 * p.noise);
    if (p.wave === 'square') tone(f * 2, f * 1.5, .04, 'square', .05, .02);
  },
  unpop(n) { const p = P(), f = noteFreq(n | 0, p.base) * .8; tone(f * .6, f, .07 * p.dur, p.wave, .12); },
  wrap() {
    const p = P(), f = rand(900, 1500) * p.base;
    noise(.05 * p.dur + .02, 'bandpass', rand(2500, 4800), 1800, 1.2, .5 * (.4 + p.noise));
    tone(f, f * .3, .05 * p.dur + .02, p.wave === 'sine' ? 'triangle' : p.wave, .12);
    if (p.name === 'Crunchy') noise(.04, 'highpass', 3000, 6000, .8, .3, .035);
    if (p.name === 'Bubbly') tone(500 * p.base, 1000 * p.base, .1, 'sine', .1, .01);
  },
  squelch(a) {
    const p = P(), f = 130 + 110 * a;
    tone(f, f * 2.4, .07, p.wave === 'square' ? 'square' : 'sawtooth', .05 + .04 * a);
    tone(f * 2.4, f * .6, .24 * p.dur + .08, p.wave === 'sine' ? 'sine' : p.wave, .12 + .05 * a, .06);
    noise(.22, 'lowpass', 900, 200, 1, .22 * (.5 + p.noise));
  },
  stretch(a) { const p = P(), f = 160 + a * 360; tone(f, f * 1.05, .06, p.wave, .05); },
  poke() { const p = P(); tone(190, 90, .14 * p.dur + .04, p.wave, .22); noise(.1, 'lowpass', 700, 250, 1, .2 * (.4 + p.noise)); },
  slice() {
    const p = P();
    noise(.16, 'highpass', 2500, 9000, .8, .24);
    if (p.name !== 'Bubbly') { for (let i = 0; i < 3 + (p.name === 'Crunchy' ? 3 : 0); i++) noise(.035, 'bandpass', rand(1000, 2400), 700, 1.4, .28 * (.4 + p.noise), .04 + i * .035); }
    else tone(700, 1500, .14, 'sine', .1, .02);
    if (p.name === 'Retro') tone(900, 200, .15, 'square', .06);
  },
  crumble() {
    const p = P();
    for (let i = 0; i < 6; i++) noise(.03 + Math.random() * .03, 'bandpass', rand(900, 2800), 600, 1.5, .2 * (.4 + p.noise), i * .045 + Math.random() * .03);
  },
  flip() {
    const p = P();
    for (let i = 0; i < 7; i++) tone(noteFreq(i + 1, p.base) * .8, noteFreq(i + 1, p.base) * .8 * p.sweep, .07, p.wave, .09, i * .035);
    noise(.25, 'bandpass', 600, 3000, .6, .12);
  },
  click() { tone(620, 760, .05, 'sine', .08); },
  whoosh() { noise(.35, 'bandpass', 400, 2600, .5, .15); },
  unlock() { [523, 659, 784, 1047].forEach((f, i) => tone(f, f, .22, 'triangle', .12, i * .09)); },
  streak() { tone(659, 659, .14, 'sine', .1); tone(880, 880, .2, 'sine', .1, .1); },
};
let lastBuzz = 0;
function buzz(ms) {
  if (!save.haptics || !navigator.vibrate) return;
  const now = performance.now(); if (now - lastBuzz < 28) return; lastBuzz = now;
  try { navigator.vibrate(ms); } catch (e) { /* ignore */ }
}
function toast(msg) { S.toastText = msg; S.toastT = 2.4; const l = document.getElementById('live'); if (l) l.textContent = msg; }

/* ------------------------------------------------------------- particles */
const parts = [];
function spawn(x, y, vx, vy, life, size, color, kind, g, rot) {
  if (parts.length > 260) parts.shift();
  parts.push({ x, y, vx, vy, life, max: life, s: size, c: color, k: kind, g: g || 0, r: rot || 0, vr: (Math.random() - .5) * 10 });
}
function burst(x, y, color, n, speed, size) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), v = rand(.35, 1) * speed;
    spawn(x, y, Math.cos(a) * v, Math.sin(a) * v - speed * .15, rand(.35, .65), rand(.6, 1) * size, color, 0, 260);
  }
}
function ringFx(x, y, color, size) { spawn(x, y, 0, 0, .35, size, color, 1, 1.2); }
function sparkle(x, y, color, size) { spawn(x, y, rand(-30, 30), rand(-50, -10), rand(.45, .8), size, color, 2, 40); }
function updateParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
    if (p.k === 3 && p.floor && p.y > p.floor) { p.y = p.floor; p.vy *= -.35; p.vx *= .6; p.vr *= .6; }
  }
}
function drawParts(g) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], a = p.life / p.max;
    g.globalAlpha = clamp(a * 1.5, 0, 1);
    if (p.k === 0) { g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.s * (.5 + a * .5), 0, TAU); g.fill(); }
    else if (p.k === 1) { g.strokeStyle = p.c; g.lineWidth = 2.5 * a + .5; g.beginPath(); g.arc(p.x, p.y, p.s * (1 + (1 - a) * p.g), 0, TAU); g.stroke(); }
    else if (p.k === 2) {
      const s = p.s * (.4 + a * .6); g.fillStyle = p.c; g.beginPath();
      g.moveTo(p.x, p.y - s); g.quadraticCurveTo(p.x, p.y, p.x + s, p.y); g.quadraticCurveTo(p.x, p.y, p.x, p.y + s);
      g.quadraticCurveTo(p.x, p.y, p.x - s, p.y); g.quadraticCurveTo(p.x, p.y, p.x, p.y - s); g.fill();
    } else {
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .75); g.restore();
    }
  }
  g.globalAlpha = 1;
}

/* ---------------------------------------------------------------- satisfy */
function satisfy(n) {
  save.acts += n || 1;
  registerDay();
  const u = unlockedCount();
  if (u > S.knownUnlocked) {
    S.knownUnlocked = u; save.pack = u - 1;
    toast(`New sound pack: ${PACKS[u - 1].name}!`);
    sfx.unlock(); buzz([20, 40, 30]);
    const L = S.L;
    for (let i = 0; i < 30; i++) sparkle(L.area.x + Math.random() * L.area.w, L.area.y + Math.random() * L.area.h * .8, ['#ffd166', '#ff8fc7', '#7fe0c3', '#9fb4ff'][i & 3], rand(5, 11));
  }
  queueSave();
}

/* ----------------------------------------------------------------- canvas */
const cv = document.getElementById('c');
const ctx = cv.getContext('2d', { alpha: false });
const probe = document.getElementById('probe');
const TOYS = [
  { id: 'bubbles', label: 'Bubbles', tip: 'Tap or drag to squish!', col: '#ff9ab8', aria: 'Fidget bubbles' },
  { id: 'slime', label: 'Slime', tip: 'Stretch, poke and jiggle!', col: '#ff8fc7', aria: 'Slime' },
  { id: 'wrap', label: 'Bubble Wrap', tip: 'Pop every bubble!', col: '#b79cf5', aria: 'Bubble wrap' },
  { id: 'soap', label: 'Soap Cut', tip: 'Swipe to slice!', col: '#7fcdf5', aria: 'Soap cutting' },
];
const SLIME_COLORS = ['#ff8fc7', '#6fe3c1', '#b79cf5', '#7fcdf5', '#ffb27a'];
const SOAP_COLORS = ['#8fd3f7', '#ffb3d1', '#9ee6c6', '#c9b3f5', '#ffe08a'];
let L = null;            /* current layout */
let C = {};              /* cached layers */

function readSafe() {
  const r = probe.getBoundingClientRect();
  S.safe = { t: Math.max(0, r.top), l: Math.max(0, r.left), r: Math.max(0, innerWidth - r.right), b: Math.max(0, innerHeight - r.bottom) };
}

function computeLayout() {
  const w = S.w, h = S.h, sf = S.safe;
  const land = w > h * 1.12;
  const R = { land, cards: [] };
  const availW = w - sf.l - sf.r;
  if (!land) {
    const u = Math.min(availW, h * .56);
    const cw = Math.min(availW, u), x0 = sf.l + (availW - cw) / 2, pad = Math.max(8, u * .04);
    const colX = x0 + pad, colW = cw - pad * 2;
    let y = sf.t + Math.max(6, h * .012);
    R.u = u;
    R.title = { x: colX, y, w: colW, h: u * .15 }; y += R.title.h + u * .015;
    R.card = { x: colX, y, w: colW, h: u * .19 }; y += R.card.h + u * .02;
    const bh = u * .125;
    let yb = h - sf.b - Math.max(8, u * .022);
    R.bar = { x: colX + colW * .07, y: yb - bh, w: colW * .86, h: bh }; yb = R.bar.y - u * .022;
    const ch = u * .205, gap = u * .02, cwid = (colW - gap * 3) / 4;
    for (let i = 0; i < 4; i++) R.cards.push({ x: colX + i * (cwid + gap), y: yb - ch, w: cwid, h: ch });
    yb -= ch + u * .012;
    R.tip = { x: colX, y: yb - u * .07, w: colW, h: u * .07 };
    const top = y, bot = R.tip.y - u * .005, side = Math.max(60, Math.min(colW + pad * 1.4, bot - top));
    R.area = { x: sf.l + (availW - side) / 2, y: top + (bot - top - side) / 2, w: side, h: side };
  } else {
    const pw = clamp(h * .62, 280, availW * .42), pad = Math.max(10, h * .03);
    const x0 = sf.l + pad;
    R.u = pw;
    const gap = pw * .03;
    const th = pw * .15, chh = pw * .19, sh = pw * .19, bh = pw * .125;
    const total = th + chh + sh * 2 + bh + gap * 4 + pw * .05;
    let y = sf.t + Math.max(pad, (h - sf.t - sf.b - total) / 2);
    R.title = { x: x0, y, w: pw, h: th }; y += th + gap;
    R.card = { x: x0, y, w: pw, h: chh }; y += chh + gap * 1.4;
    const cwid = (pw - gap) / 2;
    for (let i = 0; i < 4; i++) R.cards.push({ x: x0 + (i % 2) * (cwid + gap), y: y + Math.floor(i / 2) * (sh + gap), w: cwid, h: sh });
    y += sh * 2 + gap * 2.4;
    R.bar = { x: x0 + pw * .07, y, w: pw * .86, h: bh };
    R.tip = { x: 0, y: 0, w: 0, h: 0 };
    const ax = x0 + pw + pad * 1.5, aw = w - sf.r - ax - pad, ah = h - sf.t - sf.b - pad * 2.4;
    const side = Math.max(60, Math.min(aw, ah));
    R.area = { x: ax + (aw - side) / 2, y: sf.t + (h - sf.t - sf.b - side) / 2 - pad * .1, w: side, h: side };
    R.tip = { x: R.area.x, y: R.area.y + side + pad * .1, w: side, h: pad * 1.2 };
  }
  /* bar buttons */
  const b = R.bar, br = b.h * .4;
  R.mute = { x: b.x + b.w * .17, y: b.y + b.h / 2, r: br };
  R.act = { x: b.x + b.w * .5, y: b.y + b.h / 2, r: b.h * .52 };
  R.gear = { x: b.x + b.w * .83, y: b.y + b.h / 2, r: br };
  /* settings panel */
  const pwid = Math.min(w * .92, h * .8, 520), px = (w - pwid) / 2, phei = pwid * 1.07, py = Math.max(sf.t + 6, (h - phei) / 2);
  const pp = { x: px, y: py, w: pwid, h: phei };
  pp.close = { x: px + pwid - pwid * .09, y: py + pwid * .09, r: pwid * .065 };
  const rowH = pwid * .13;
  pp.sound = { x: px + pwid * .06, y: py + pwid * .2, w: pwid * .88, h: rowH };
  pp.haptics = { x: px + pwid * .06, y: py + pwid * .2 + rowH * 1.15, w: pwid * .88, h: rowH };
  pp.packs = [];
  const ty = py + pwid * .2 + rowH * 2.3 + pwid * .1, tg = pwid * .03, tw = (pwid * .88 - tg) / 2, th2 = pwid * .2;
  for (let i = 0; i < 4; i++) pp.packs.push({ x: px + pwid * .06 + (i % 2) * (tw + tg), y: ty + Math.floor(i / 2) * (th2 + tg), w: tw, h: th2 });
  pp.labelY = ty - pwid * .045;
  R.panel = pp;
  return R;
}

/* ---------------------------------------------------------- cached layers */
function layer(w, h, fn) {
  const c = makeCanvas(w * S.dpr, h * S.dpr), g = c.getContext('2d');
  g.scale(S.dpr, S.dpr); fn(g, w, h);
  return { c, w, h };
}
function blit(g, l, x, y) { g.drawImage(l.c, x, y, l.w, l.h); }

function flamePath(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx, cy - s);
  g.bezierCurveTo(cx + s * .15, cy - s * .55, cx + s * .85, cy - s * .35, cx + s * .78, cy + s * .25);
  g.bezierCurveTo(cx + s * .74, cy + s * .8, cx + s * .3, cy + s * 1.0, cx, cy + s * 1.0);
  g.bezierCurveTo(cx - s * .4, cy + s * 1.0, cx - s * .85, cy + s * .75, cx - s * .78, cy + s * .2);
  g.bezierCurveTo(cx - s * .72, cy - s * .15, cx - s * .4, cy - s * .35, cx - s * .38, cy - s * .62);
  g.bezierCurveTo(cx - s * .2, cy - s * .55, cx - s * .05, cy - s * .8, cx, cy - s);
  g.closePath();
}
function drawFlame(g, cx, cy, s, lit) {
  const gr = g.createLinearGradient(cx, cy - s, cx, cy + s);
  gr.addColorStop(0, lit ? '#ffb347' : '#ffd0b0'); gr.addColorStop(1, lit ? '#ff4d4d' : '#ff9d8a');
  g.fillStyle = gr; flamePath(g, cx, cy, s); g.fill();
  g.fillStyle = lit ? '#fff1d6' : '#fff6ee'; flamePath(g, cx, cy + s * .32, s * .52); g.fill();
}
function drawStar(g, cx, cy, ro, ri, col) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const r = i & 1 ? ri : ro, a = -PI / 2 + i * PI / 5; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  g.closePath(); g.fillStyle = col; g.lineJoin = 'round'; g.lineWidth = ro * .22; g.strokeStyle = col; g.stroke(); g.fill();
}
function drawNote(g, cx, cy, s, col, slash) {
  g.fillStyle = col; g.strokeStyle = col; g.lineWidth = s * .16; g.lineCap = 'round';
  g.beginPath(); g.ellipse(cx - s * .22, cy + s * .42, s * .32, s * .24, -.4, 0, TAU); g.fill();
  g.beginPath(); g.moveTo(cx + s * .06, cy + s * .35); g.lineTo(cx + s * .06, cy - s * .62); g.stroke();
  g.beginPath(); g.moveTo(cx + s * .06, cy - s * .62); g.quadraticCurveTo(cx + s * .6, cy - s * .45, cx + s * .46, cy + s * .02); g.stroke();
  if (slash) {
    g.strokeStyle = '#fff'; g.lineWidth = s * .36; g.beginPath(); g.moveTo(cx - s * .7, cy - s * .7); g.lineTo(cx + s * .7, cy + s * .7); g.stroke();
    g.strokeStyle = col; g.lineWidth = s * .15; g.beginPath(); g.moveTo(cx - s * .7, cy - s * .7); g.lineTo(cx + s * .7, cy + s * .7); g.stroke();
  }
}
function drawGear(g, cx, cy, s, col) {
  g.beginPath();
  for (let i = 0; i < 16; i++) { const r = (i >> 1) & 1 ? s * .62 : s * .85, a = i * TAU / 16 - TAU / 32; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a + TAU / 32) * r, cy + Math.sin(a + TAU / 32) * r); }
  g.moveTo(cx + s * .3, cy); g.arc(cx, cy, s * .3, 0, TAU, true);
  g.fillStyle = col; g.fill('evenodd');
}
function softCard(g, x, y, w, h, r, fill, border) {
  g.save(); g.shadowColor = 'rgba(120,70,150,.22)'; g.shadowBlur = h * .18; g.shadowOffsetY = h * .06;
  rrect(g, x, y, w, h, r); g.fillStyle = fill; g.fill(); g.restore();
  rrect(g, x, y, w, h, r); g.lineWidth = Math.max(1.5, h * .025); g.strokeStyle = border; g.stroke();
}

/* mini toy icons */
function iconBubbles(g, cx, cy, s) {
  const gr = g.createRadialGradient(cx - s * .3, cy - s * .3, s * .1, cx, cy, s);
  gr.addColorStop(0, '#ffc2d6'); gr.addColorStop(1, '#ff8fb5');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, s, 0, TAU); g.fill();
  const rings = [[.72, 10, '#ffb15e'], [.46, 7, '#6fe0b8'], [.22, 4, '#a58cf5']];
  for (const [rf, n, col] of rings) for (let i = 0; i < n; i++) {
    const a = i * TAU / n, x = cx + Math.cos(a) * s * rf, y = cy + Math.sin(a) * s * rf, r = s * .13;
    const bg = g.createRadialGradient(x - r * .3, y - r * .35, r * .1, x, y, r); bg.addColorStop(0, shade(col, .6)); bg.addColorStop(1, col);
    g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  g.fillStyle = '#5fd8e6'; g.beginPath(); g.arc(cx, cy, s * .1, 0, TAU); g.fill();
}
function iconSlime(g, cx, cy, s) {
  g.fillStyle = '#e8a6e8'; rrect(g, cx - s * .95, cy + s * .25, s * 1.9, s * .62, s * .3); g.fill();
  const gr = g.createRadialGradient(cx - s * .3, cy - s * .3, s * .1, cx, cy, s);
  gr.addColorStop(0, '#ffc2e2'); gr.addColorStop(1, '#ff7fbf');
  g.fillStyle = gr; g.beginPath();
  g.moveTo(cx - s * .8, cy + s * .55); g.bezierCurveTo(cx - s * .9, cy - s * .2, cx - s * .4, cy - s * .8, cx, cy - s * .85);
  g.bezierCurveTo(cx + s * .4, cy - s * .8, cx + s * .9, cy - s * .2, cx + s * .8, cy + s * .55); g.closePath(); g.fill();
  g.fillStyle = '#4a2a5a'; g.beginPath(); g.arc(cx - s * .28, cy - s * .05, s * .09, 0, TAU); g.arc(cx + s * .28, cy - s * .05, s * .09, 0, TAU); g.fill();
  g.strokeStyle = '#4a2a5a'; g.lineWidth = s * .06; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy + s * .08, s * .13, .2, PI - .2); g.stroke();
  g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.ellipse(cx - s * .42, cy - s * .45, s * .16, s * .08, -.6, 0, TAU); g.fill();
}
function iconWrap(g, cx, cy, s) {
  g.save(); g.translate(cx, cy); g.rotate(.12);
  const gr = g.createLinearGradient(-s, -s, s, s); gr.addColorStop(0, '#fff6e6'); gr.addColorStop(1, '#f2dcc2');
  rrect(g, -s * .9, -s * .85, s * 1.8, s * 1.7, s * .2); g.fillStyle = gr; g.fill();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const x = -s * .52 + i * s * .52, y = -s * .5 + j * s * .5, r = s * .2;
    const bg = g.createRadialGradient(x - r * .3, y - r * .3, r * .1, x, y, r); bg.addColorStop(0, '#ffffff'); bg.addColorStop(1, '#d9c7f0');
    g.fillStyle = bg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  g.restore();
}
function iconSoap(g, cx, cy, s) {
  const col = '#7fcdf5';
  g.fillStyle = shade(col, -.2); rrect(g, cx - s * .72, cy - s * .05, s * 1.44, s * .85, s * .2); g.fill();
  const gr = g.createLinearGradient(cx - s, cy - s, cx + s, cy + s); gr.addColorStop(0, shade(col, .65)); gr.addColorStop(1, col);
  g.fillStyle = gr; rrect(g, cx - s * .72, cy - s * .62, s * 1.44, s * 1.0, s * .22); g.fill();
  g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.ellipse(cx - s * .3, cy - s * .4, s * .3, s * .09, -.3, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = s * .05;
  for (const [x, y, r] of [[.75, -.55, .2], [.9, -.2, .11], [-.8, .5, .16]]) { g.beginPath(); g.arc(cx + s * x, cy + s * y, s * r, 0, TAU); g.fillStyle = 'rgba(190,230,255,.55)'; g.fill(); g.stroke(); }
}
const ICONS = [iconBubbles, iconSlime, iconWrap, iconSoap];

function buildCaches() {
  const w = S.w, h = S.h;
  C.bg = layer(w, h, (g) => {
    const gr = g.createLinearGradient(w * .1, 0, w * .9, h);
    gr.addColorStop(0, '#c7a4f2'); gr.addColorStop(.28, '#f2b3df'); gr.addColorStop(.55, '#ffd8c4'); gr.addColorStop(.8, '#dff3d4'); gr.addColorStop(1, '#a9ecdd');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const glow = (x, y, r, a) => { const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, `rgba(255,255,255,${a})`); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); };
    glow(w * .2, h * .12, Math.max(w, h) * .35, .35); glow(w * .85, h * .55, Math.max(w, h) * .3, .3); glow(w * .3, h * .95, Math.max(w, h) * .3, .25);
    let sd = 7; const rn = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 18; i++) { g.fillStyle = `rgba(255,255,255,${.06 + rn() * .1})`; g.beginPath(); g.arc(rn() * w, rn() * h, 8 + rn() * Math.min(w, h) * .07, 0, TAU); g.fill(); }
  });
  /* title */
  const T = L.title;
  C.title = layer(T.w, T.h, (g) => {
    const parts2 = [['S', '#ff8fb5'], ['q', '#ffab6b'], ['u', '#ffd24d'], ['i', '#74d99f'], ['s', '#5fd0c8'], ['h', '#6fb4f2'], [' ', '#fff'], ['S', '#a98af0'], ['t', '#a98af0'], ['u', '#9d82ee'], ['d', '#9d82ee'], ['i', '#8f78ea'], ['o', '#8f78ea']];
    let size = Math.min(T.h * .9, T.w * .14);
    g.font = `900 ${size}px ${FONT}`;
    const full = parts2.map(p => p[0]).join('');
    const tw = g.measureText(full).width * 1.04;
    if (tw > T.w) size *= T.w / tw;
    g.font = `900 ${size}px ${FONT}`;
    let x = (T.w - g.measureText(full).width) / 2; const y = T.h / 2 + size * .04;
    g.textBaseline = 'middle'; g.textAlign = 'left'; g.lineJoin = 'round';
    const widths = parts2.map(p => g.measureText(p[0]).width);
    for (const pass of [0, 1]) {
      let xx = x;
      parts2.forEach((p, i) => {
        if (pass === 0) {
          g.save(); g.shadowColor = 'rgba(110,60,150,.35)'; g.shadowBlur = size * .12; g.shadowOffsetY = size * .06;
          g.strokeStyle = '#fff'; g.lineWidth = size * .2; g.strokeText(p[0], xx, y); g.restore();
        } else {
          const gr = g.createLinearGradient(0, y - size * .5, 0, y + size * .5); gr.addColorStop(0, shade(p[1], .35)); gr.addColorStop(.55, p[1]); gr.addColorStop(1, shade(p[1], -.12));
          g.fillStyle = gr; g.fillText(p[0], xx, y);
        }
        xx += widths[i];
      });
    }
  });
  /* streak card shell */
  const K = L.card;
  C.card = layer(K.w, K.h, (g) => {
    softCard(g, 3, 3, K.w - 6, K.h - 8, K.h * .24, 'rgba(255,255,255,.88)', 'rgba(255,255,255,.95)');
    g.strokeStyle = 'rgba(160,120,200,.25)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(K.w * .4, K.h * .2); g.lineTo(K.w * .4, K.h * .74); g.stroke();
    const bx = K.w * .45, bw = K.w * .37, by = K.h * .42, bh = K.h * .14;
    rrect(g, bx, by, bw, bh, bh / 2); g.fillStyle = 'rgba(190,175,210,.4)'; g.fill();
  });
  /* bottom bar shell */
  const B = L.bar;
  C.bar = layer(B.w, B.h, (g) => {
    softCard(g, 3, 3, B.w - 6, B.h - 8, B.h * .5, 'rgba(255,255,255,.88)', 'rgba(255,255,255,.95)');
  });
  /* toy cards */
  C.cards = L.cards.map((r, i) => layer(r.w, r.h, (g) => {
    softCard(g, 3, 3, r.w - 6, r.h - 8, Math.min(r.w, r.h) * .2, 'rgba(255,252,248,.92)', 'rgba(255,255,255,.95)');
    const wide = r.w > r.h * 1.5, is = Math.min(r.h * .3, r.w * .28);
    const cx = wide ? r.h * .55 : r.w / 2, cy = wide ? r.h / 2 - 2 : r.h * .38;
    ICONS[i](g, cx, cy, is);
    const lx = wide ? r.h * 1.0 : r.w / 2, ly = wide ? r.h / 2 - 2 : r.h * .8, lw = wide ? r.w - r.h * 1.05 : r.w * .9;
    const size = fitText(g, TOYS[i].label, lw, Math.max(11, r.h * (wide ? .2 : .16)), 800);
    text(g, TOYS[i].label, lx, ly, size, '#4a3560', wide ? 'left' : 'center', 800);
  }));
  /* toy plate (soft glow behind the toy) */
  const a = L.area;
  C.plate = layer(a.w * 1.1, a.h * 1.1, (g, pw, ph) => {
    const rg = g.createRadialGradient(pw / 2, ph / 2, 0, pw / 2, ph / 2, pw / 2);
    rg.addColorStop(0, 'rgba(255,255,255,.35)'); rg.addColorStop(.7, 'rgba(255,255,255,.16)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, pw, ph);
  });
}

/* --------------------------------------------------------------- UI draw */
function drawCardDynamic(g) {
  const K = L.card, s = liveStreak(), u = K.h;
  blit(g, C.card, K.x, K.y);
  const lit = countedToday() || s > 0;
  drawFlame(g, K.x + K.w * .1, K.y + K.h * .5, u * .27, lit);
  text(g, `Streak ${s}`, K.x + K.w * .19, K.y + K.h * .36, Math.min(u * .24, K.w * .06), '#3e2a58', 'left', 900);
  text(g, countedToday() ? 'Keep squishing!' : 'Start today!', K.x + K.w * .19, K.y + K.h * .65, fitText(g, 'Keep squishing!', K.w * .2, u * .16, 700), '#6b5a85', 'left', 700);
  const un = unlockedCount(), done = un >= PACKS.length;
  const need = PACK_EVERY, have = done ? need : save.acts - (un - 1) * PACK_EVERY;
  text(g, done ? 'All sound packs' : 'New sound pack', K.x + K.w * .45, K.y + K.h * .27, u * .15, '#4a3560', 'left', 800);
  const bx = K.x + K.w * .45, bw = K.w * .37, by = K.y + K.h * .42, bh = K.h * .14, f = clamp(have / need, 0, 1);
  if (f > 0) {
    const gr = g.createLinearGradient(bx, 0, bx + bw, 0); gr.addColorStop(0, '#ff8fb5'); gr.addColorStop(1, '#ff6f98');
    rrect(g, bx, by, Math.max(bh, bw * f), bh, bh / 2); g.fillStyle = gr; g.fill();
    g.fillStyle = 'rgba(255,255,255,.4)'; rrect(g, bx + 3, by + 2, Math.max(bh - 6, bw * f - 6), bh * .3, bh * .15); g.fill();
  }
  text(g, `${Math.min(have, need)}/${need}`, K.x + K.w * .9, K.y + K.h * .49, u * .17, '#4a3560', 'center', 900);
  text(g, done ? `${save.acts} squishes!` : `${need - have} more to unlock!`, K.x + K.w * .45, K.y + K.h * .74, fitText(g, '99 more to unlock!', K.w * .5, u * .15, 700), '#6b5a85', 'left', 700);
}
function pressScale(id) { return S.pressed === id ? .93 : 1; }
function drawUI(g) {
  blit(g, C.title, L.title.x, L.title.y);
  drawCardDynamic(g);
  /* toy cards */
  for (let i = 0; i < 4; i++) {
    const r = L.cards[i], sel = S.toy === i, sc = pressScale('toy' + i) * (sel ? 1.03 : 1);
    g.save(); g.translate(r.x + r.w / 2, r.y + r.h / 2); g.scale(sc, sc); g.translate(-r.x - r.w / 2, -r.y - r.h / 2);
    blit(g, C.cards[i], r.x, r.y);
    if (sel) {
      rrect(g, r.x + 3, r.y + 3, r.w - 6, r.h - 8, Math.min(r.w, r.h) * .2); g.lineWidth = Math.max(2.5, r.h * .05); g.strokeStyle = shade(TOYS[i].col, -.05); g.stroke();
      rrect(g, r.x + 3, r.y + 3, r.w - 6, r.h - 8, Math.min(r.w, r.h) * .2); g.fillStyle = shade(TOYS[i].col, .6, .22); g.fill();
    }
    g.restore();
  }
  /* tip */
  const tp = L.tip, toy = toys[S.toy];
  const tipStr = (toy.tipText && toy.tipText()) || TOYS[S.toy].tip;
  if (tp.w > 0) {
    const pulse = 1 + Math.sin(S.t * 4) * .03;
    g.save(); g.translate(tp.x + tp.w / 2, tp.y + tp.h / 2); g.scale(pulse, pulse);
    const ts = Math.min(tp.h * .62, 22 * Math.max(.8, L.u / 390));
    const tw = (() => { g.font = `800 ${ts}px ${FONT}`; return g.measureText(tipStr).width; })();
    text(g, tipStr, 0, 0, ts, '#4a3560', 'center', 800);
    g.fillStyle = '#b79cf5'; g.beginPath(); g.arc(-tw / 2 - ts * 1.3, 0, ts * .22, 0, TAU); g.arc(tw / 2 + ts * 1.3, 0, ts * .22, 0, TAU); g.fill();
    drawHeart(g, -tw / 2 - ts * .6, 0, ts * .42, '#c5a6f7'); drawHeart(g, tw / 2 + ts * .6, 0, ts * .42, '#c5a6f7');
    g.restore();
  }
  /* bar */
  const B = L.bar; blit(g, C.bar, B.x, B.y);
  const btn = (b, id, fill, ring, iconFn) => {
    const sc = pressScale(id); g.save(); g.translate(b.x, b.y); g.scale(sc, sc);
    g.save(); g.shadowColor = 'rgba(100,60,140,.3)'; g.shadowBlur = b.r * .3; g.shadowOffsetY = b.r * .12;
    const gr = g.createLinearGradient(0, -b.r, 0, b.r); gr.addColorStop(0, shade(fill, .35)); gr.addColorStop(1, fill);
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, b.r, 0, TAU); g.fill(); g.restore();
    if (ring) { g.strokeStyle = '#fff'; g.lineWidth = b.r * .12; g.beginPath(); g.arc(0, 0, b.r * 1.08, 0, TAU); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(-b.r * .25, -b.r * .5, b.r * .4, b.r * .17, -.5, 0, TAU); g.fill();
    iconFn(g, b.r); g.restore();
  };
  btn(L.mute, 'mute', '#b79cf5', false, (g2, r) => drawNote(g2, 0, 0, r * .52, '#fff', save.mute || !S.ytAudio));
  btn(L.act, 'act', '#d98ae8', true, (g2, r) => drawStar(g2, 0, -r * .03, r * .5, r * .24, '#fff'));
  btn(L.gear, 'gear', '#7fdcbf', false, (g2, r) => drawGear(g2, 0, 0, r * .56, '#fff'));
  /* toast */
  if (S.toastT > 0) {
    const a = clamp(S.toastT / .4, 0, 1), A2 = L.area;
    const ts = Math.max(13, L.u * .042); g.font = `800 ${ts}px ${FONT}`;
    const tw = g.measureText(S.toastText).width + ts * 1.6, th = ts * 2;
    g.save(); g.globalAlpha = a; g.translate(0, (1 - a) * -8);
    const tx = A2.x + A2.w / 2 - tw / 2, ty = A2.y + th * .2;
    rrect(g, tx, ty, tw, th, th / 2); g.fillStyle = 'rgba(70,40,100,.82)'; g.fill();
    text(g, S.toastText, A2.x + A2.w / 2, ty + th / 2 + 1, ts, '#fff', 'center', 800);
    g.restore();
  }
}
function drawHeart(g, x, y, s, col) {
  g.fillStyle = col; g.beginPath(); g.moveTo(x, y + s * .9);
  g.bezierCurveTo(x - s * 1.3, y, x - s * .8, y - s * 1.0, x, y - s * .35);
  g.bezierCurveTo(x + s * .8, y - s * 1.0, x + s * 1.3, y, x, y + s * .9); g.fill();
}

/* settings panel */
function drawPanel(g) {
  const p = L.panel;
  g.fillStyle = 'rgba(60,30,90,.45)'; g.fillRect(0, 0, S.w, S.h);
  softCard(g, p.x, p.y, p.w, p.h, p.w * .07, 'rgba(255,250,255,.97)', '#fff');
  text(g, 'Settings', p.x + p.w / 2, p.y + p.w * .09, p.w * .075, '#4a3560', 'center', 900);
  const c = p.close; g.fillStyle = '#e9ddf8'; g.beginPath(); g.arc(c.x, c.y, c.r, 0, TAU); g.fill();
  g.strokeStyle = '#6b5a85'; g.lineWidth = c.r * .22; g.lineCap = 'round'; g.beginPath(); g.moveTo(c.x - c.r * .38, c.y - c.r * .38); g.lineTo(c.x + c.r * .38, c.y + c.r * .38); g.moveTo(c.x + c.r * .38, c.y - c.r * .38); g.lineTo(c.x - c.r * .38, c.y + c.r * .38); g.stroke();
  const row = (r, label, on) => {
    rrect(g, r.x, r.y, r.w, r.h, r.h * .3); g.fillStyle = '#f4ecfc'; g.fill();
    text(g, label, r.x + r.h * .45, r.y + r.h / 2, r.h * .36, '#4a3560', 'left', 800);
    const tw = r.h * 1.15, th = r.h * .6, tx = r.x + r.w - tw - r.h * .35, ty = r.y + (r.h - th) / 2;
    rrect(g, tx, ty, tw, th, th / 2); g.fillStyle = on ? '#74d99f' : '#cdbfe0'; g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(on ? tx + tw - th / 2 : tx + th / 2, ty + th / 2, th * .4, 0, TAU); g.fill();
  };
  row(p.sound, S.ytAudio ? 'Sound' : 'Sound (off by YouTube)', !save.mute && S.ytAudio);
  row(p.haptics, 'Haptics' + (navigator.vibrate ? '' : ' (not supported)'), save.haptics);
  text(g, 'Sound pack', p.x + p.w * .07, p.labelY, p.w * .05, '#6b5a85', 'left', 800);
  const un = unlockedCount();
  p.packs.forEach((r, i) => {
    const locked = i >= un, sel = packIdx() === i;
    rrect(g, r.x, r.y, r.w, r.h, r.h * .2); g.fillStyle = locked ? '#ece6f2' : sel ? '#ffe3ee' : '#f4ecfc'; g.fill();
    if (sel) { g.lineWidth = r.h * .05; g.strokeStyle = '#ff7fae'; g.stroke(); }
    text(g, PACKS[i].name, r.x + r.w / 2, r.y + r.h * .34, fitText(g, PACKS[i].name, r.w * .8, r.h * .26, 900), locked ? '#9a8fb0' : '#4a3560', 'center', 900);
    const sub = locked ? `Squish ${i * PACK_EVERY - save.acts} more` : sel ? 'Playing' : PACKS[i].desc;
    text(g, sub, r.x + r.w / 2, r.y + r.h * .7, fitText(g, sub, r.w * .86, r.h * .17, 700), locked ? '#9a8fb0' : '#6b5a85', 'center', 700);
    if (locked) { /* padlock */
      const lx = r.x + r.w - r.h * .22, ly = r.y + r.h * .24, s = r.h * .1;
      g.fillStyle = '#9a8fb0'; rrect(g, lx - s, ly - s * .1, s * 2, s * 1.5, s * .3); g.fill();
      g.strokeStyle = '#9a8fb0'; g.lineWidth = s * .35; g.beginPath(); g.arc(lx, ly - s * .1, s * .6, PI, 0); g.stroke();
    }
  });
}

/* ------------------------------------------------------------------- toys */
function sweepPoints(last, x, y, step) {
  const pts = [];
  if (!last) { pts.push([x, y]); return pts; }
  const d = Math.hypot(x - last.x, y - last.y), n = Math.max(1, Math.ceil(d / step));
  for (let i = 1; i <= n; i++) pts.push([lerp(last.x, x, i / n), lerp(last.y, y, i / n)]);
  return pts;
}

/* 1. Fidget bubbles -------------------------------------------------------*/
const bubblesToy = (() => {
  let a, cx, cy, R, br, list = [], sprites = {}, spriteDpr = 0, base = null, baseKey = '';
  let flipT = -1, flipDone = false, fullT = 0, pressedCount = 0;
  const last = new Map();
  const RINGS = [[.80, 24], [.60, 18], [.40, 12], [.20, 6], [0, 1]];
  const RCOL = [['#ff9a7a', '#ffb15e', '#ffd166'], ['#7ee6a8', '#5fdcc0'], ['#79c8f2', '#8fa8f5'], ['#b794f4', '#cf9cf0'], ['#5fd8e6']];
  const BAND = ['#ffd9b8', '#c9f3de', '#cfe3fb', '#e2d3fa', '#bdeef2'];
  const BANDR = [.905, .705, .505, .305, .12];

  function build() {
    const old = list.map(b => b.p);
    list = [];
    RINGS.forEach(([rf, n], ri) => {
      for (let i = 0; i < n; i++) {
        const ang = i * TAU / n - PI / 2 + (ri % 2) * PI / n;
        let col;
        if (ri === 0) col = RCOL[0][Math.min(2, Math.floor((Math.sin(ang) + 1) / 2 * 3))];
        else col = RCOL[ri][i % RCOL[ri].length];
        list.push({ x: cx + Math.cos(ang) * R * rf, y: cy + Math.sin(ang) * R * rf, ring: ri, col, p: false, t: 9, u: 1 });
      }
    });
    if (old.length === list.length) list.forEach((b, i) => { b.p = old[i]; });
    pressedCount = list.filter(b => b.p).length;
    sprites = {}; spriteDpr = S.dpr; base = null;
  }
  function domeSprite(col) {
    const key = col + 'd'; if (sprites[key]) return sprites[key];
    const s = Math.ceil(br * 2.7 * S.dpr), c = makeCanvas(s, s), g = c.getContext('2d'), m = s / 2, r = br * S.dpr;
    g.fillStyle = 'rgba(130,70,110,.25)'; g.beginPath(); g.ellipse(m + r * .08, m + r * .2, r * 1.02, r * .96, 0, 0, TAU); g.fill();
    const gr = g.createRadialGradient(m - r * .35, m - r * .4, r * .1, m, m, r * 1.05);
    gr.addColorStop(0, shade(col, .6)); gr.addColorStop(.5, col); gr.addColorStop(1, shade(col, -.16));
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
    g.strokeStyle = shade(col, .45, .7); g.lineWidth = r * .09; g.beginPath(); g.arc(m, m, r * .88, .2, 1.5); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.72)'; g.beginPath(); g.ellipse(m - r * .3, m - r * .4, r * .3, r * .17, -.6, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.arc(m + r * .32, m + r * .4, r * .06, 0, TAU); g.fill();
    return (sprites[key] = c);
  }
  function dimpleSprite(col) {
    const key = col + 'p'; if (sprites[key]) return sprites[key];
    const s = Math.ceil(br * 2.7 * S.dpr), c = makeCanvas(s, s), g = c.getContext('2d'), m = s / 2, r = br * S.dpr;
    const o = g.createLinearGradient(m - r, m - r, m + r, m + r); o.addColorStop(0, shade(col, -.3)); o.addColorStop(.5, shade(col, -.05)); o.addColorStop(1, shade(col, .45));
    g.fillStyle = o; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
    const gr = g.createRadialGradient(m + r * .12, m + r * .12, r * .1, m, m, r * .84);
    gr.addColorStop(0, shade(col, .12)); gr.addColorStop(1, shade(col, -.1));
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, r * .84, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = r * .08; g.beginPath(); g.arc(m, m, r * .94, .3, 1.3); g.stroke();
    return (sprites[key] = c);
  }
  function drawBase(g) {
    const key = `${a.x | 0},${a.y | 0},${a.w | 0},${S.dpr}`;
    if (!base || baseKey !== key) {
      baseKey = key;
      base = layer(a.w * 1.1, a.h * 1.1, (b, w, h) => {
        const m = w / 2;
        b.fillStyle = 'rgba(120,60,110,.2)'; b.beginPath(); b.ellipse(m + R * .02, m + R * .05, R * 1.01, R * 1.0, 0, 0, TAU); b.fill();
        const rim = b.createLinearGradient(m - R, m - R, m + R, m + R); rim.addColorStop(0, '#ffc9dc'); rim.addColorStop(1, '#ff8fb8');
        b.fillStyle = rim; b.beginPath(); b.arc(m, m, R, 0, TAU); b.fill();
        b.strokeStyle = 'rgba(255,255,255,.6)'; b.lineWidth = R * .035; b.lineCap = 'round'; b.beginPath(); b.arc(m, m, R * .975, PI * 1.08, PI * 1.45); b.stroke();
        b.fillStyle = '#ffe6d2'; b.beginPath(); b.arc(m, m, R * .945, 0, TAU); b.fill();
        for (let i = 0; i < 5; i++) {
          const rr = R * BANDR[i];
          b.fillStyle = BAND[i]; b.beginPath(); b.arc(m, m, rr, 0, TAU); b.fill();
          b.strokeStyle = 'rgba(150,90,120,.22)'; b.lineWidth = Math.max(1, R * .012); b.stroke();
          b.strokeStyle = 'rgba(255,255,255,.6)'; b.lineWidth = Math.max(1, R * .012); b.beginPath(); b.arc(m, m, rr - R * .012, PI * .9, PI * 1.6); b.stroke();
        }
      });
    }
    g.drawImage(base.c, cx - base.w / 2, cy - base.h / 2, base.w, base.h);
  }
  function noteFor(b) { return (4 - b.ring) * 2 + Math.floor(Math.random() * 3); }
  function press(b) {
    if (b.p) return false;
    b.p = true; b.t = 0; pressedCount++;
    sfx.pop(noteFor(b)); buzz(8);
    burst(b.x, b.y, shade(b.col, .35), 5, 110, br * .22); ringFx(b.x, b.y, 'rgba(255,255,255,.9)', br * .8);
    if (Math.random() < .35) sparkle(b.x, b.y, '#fff', br * .4);
    satisfy(1);
    if (pressedCount === list.length) { fullT = 0; toast('Board full! Flip it!'); }
    return true;
  }
  function hit(x, y) {
    let best = null, bd = (br * 1.18) * (br * 1.18);
    for (const b of list) { const d = (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  function flip() {
    if (flipT >= 0) return;
    flipT = 0; flipDone = false; sfx.flip(); buzz([12, 30, 12]);
  }
  return {
    init(area) { a = area; cx = a.x + a.w / 2; cy = a.y + a.h / 2; R = a.w / 2 * .975; br = R * .092; build(); },
    resize(area) { this.init(area); },
    tipText() { return pressedCount === list.length && flipT < 0 ? 'Tap to flip the board!' : null; },
    update(dt) {
      for (const b of list) { b.t += dt; if (b.u < 1) b.u = Math.min(1, b.u + dt * 5); }
      if (flipT >= 0) {
        flipT += dt / .7;
        if (flipT >= .5 && !flipDone) { flipDone = true; list.forEach(b => { b.p = false; b.u = -b.ring * .12; }); pressedCount = 0; }
        if (flipT >= 1) flipT = -1;
      } else if (pressedCount === list.length) { fullT += dt; if (fullT > 1.8) flip(); }
    },
    draw(g) {
      g.save(); g.translate(cx, cy);
      if (flipT >= 0) { const c = Math.cos(flipT * PI); g.scale(Math.max(.02, Math.abs(c)), 1 + .05 * Math.sin(flipT * PI)); g.translate(0, -Math.sin(flipT * PI) * R * .08); }
      g.translate(-cx, -cy);
      drawBase(g);
      const sz = br * 2.7;
      for (const b of list) {
        let s = 1, spr;
        if (!b.p) { spr = domeSprite(b.col); if (b.u < 1) s = Math.max(.01, .4 + .6 * easeOutBack(clamp(b.u, 0, 1))); if (b.u < 0) continue; }
        else if (b.t < .06) { spr = domeSprite(b.col); s = 1 - .16 * (b.t / .06); }
        else { spr = dimpleSprite(b.col); s = .84 + .16 * easeOutBack(clamp((b.t - .06) / .24, 0, 1)); }
        g.drawImage(spr, b.x - sz * s / 2, b.y - sz * s / 2, sz * s, sz * s);
      }
      g.restore();
    },
    down(id, x, y) {
      if (flipT >= 0) return;
      if (pressedCount === list.length) { flip(); return; }
      last.set(id, { x, y });
      const b = hit(x, y); if (b) press(b);
    },
    move(id, x, y) {
      if (flipT >= 0 || !last.has(id)) return;
      for (const [px, py] of sweepPoints(last.get(id), x, y, br * .7)) { const b = hit(px, py); if (b) press(b); }
      last.set(id, { x, y });
    },
    up(id) { last.delete(id); },
    action() { if (pressedCount === 0 && flipT < 0) { sfx.click(); list.forEach(b => { b.u = -b.ring * .1; }); } else flip(); },
    stats() { return { pressed: pressedCount, total: list.length, flipping: flipT >= 0 }; },
    fillAll() { list.forEach(b => { if (!b.p) { b.p = true; b.t = 0; } }); pressedCount = list.length; fullT = 0; },
    center() { return { x: cx, y: cy, R, br, list }; },
  };
})();

/* 2. Slime ----------------------------------------------------------------*/
const slimeToy = (() => {
  const N = 72;
  const r = new Float32Array(N), v = new Float32Array(N);
  let a, cx, cy, R = 0, ox = 0, oy = 0, ovx = 0, ovy = 0, sqx = 0, sqy = 0, svx = 0, svy = 0;
  let col = 0, ptr = null, mode = '', maxD = 0, t = 0, blink = 3, squint = 0, oh = 0, stretchT = 0, pokeT = 0, idle = 2;
  const wrapA = d => ((d + PI) % TAU + TAU) % TAU - PI;
  let ga = 0, tr = 0, sig = .5;
  function step(h) {
    const KS = 130, CD = 6.5, D = 1400, KV = 320, KP = 900;
    let ms = 0; for (let i = 0; i < N; i++) ms += r[i] * r[i];
    const ev = ms / N / (R * R) - 1;
    for (let i = 0; i < N; i++) {
      const il = (i + N - 1) % N, ir = (i + 1) % N;
      let acc = -KS * (r[i] - R) - CD * v[i] + D * (r[il] + r[ir] - 2 * r[i]) - KV * ev * R;
      if (ptr && mode === 'edge') { const d = wrapA(i * TAU / N - ga); acc += KP * Math.exp(-d * d / (2 * sig * sig)) * (tr - r[i]); }
      v[i] += acc * h;
    }
    for (let i = 0; i < N; i++) { r[i] = clamp(r[i] + v[i] * h, R * .35, R * 3.2); }
    const tx = ptr ? (ptr.x - cx) * (mode === 'edge' ? .3 : .1) : 0, ty = ptr ? (ptr.y - cy) * (mode === 'edge' ? .3 : .1) : 0;
    ovx += (-170 * (ox - tx) - 12 * ovx) * h; ovy += (-170 * (oy - ty) - 12 * ovy) * h; ox += ovx * h; oy += ovy * h;
    const tsy = ptr && mode === 'press' ? -.07 : 0, tsx = ptr && mode === 'press' ? .04 : 0;
    svy += (-190 * (sqy - tsy) - 9 * svy) * h; svx += (-190 * (sqx - tsx) - 9 * svx) * h; sqy += svy * h; sqx += svx * h;
  }
  function relPtr() { const dx = ptr.x - (cx + ox), dy = ptr.y - (cy + oy); return { dx, dy, d: Math.hypot(dx, dy) }; }
  function pokeImpulse(dx, dy, d) {
    const g0 = Math.atan2(dy, dx);
    for (let i = 0; i < N; i++) {
      const d1 = wrapA(i * TAU / N - g0), d2 = wrapA(i * TAU / N - g0 - PI);
      v[i] += -Math.exp(-d1 * d1 / 1.28) * R * 1.6 * (.4 + .6 * clamp(d / R, 0, 1)) + Math.exp(-d2 * d2 / 1.28) * R * .7;
    }
    svy -= 1.3; svx += .7;
  }
  return {
    init(area) {
      a = area; cx = a.x + a.w / 2; cy = a.y + a.h * .54;
      const nr = a.w * .29;
      if (R) { const k = nr / R; for (let i = 0; i < N; i++) r[i] *= k; ox *= k; oy *= k; } else r.fill(nr);
      R = nr;
    },
    resize(area) { this.init(area); },
    update(dt) {
      t += dt; blink -= dt; squint = Math.max(0, squint - dt); oh = Math.max(0, oh - dt); pokeT = Math.max(0, pokeT - dt);
      if (blink < -.13) blink = rand(2, 5);
      idle -= dt; if (idle < 0 && !ptr) { idle = rand(2.2, 4); const k = Math.floor(rand(0, N)); for (let j = -5; j <= 5; j++) v[(k + j + N) % N] += Math.cos(j / 5 * 1.4) * R * .5; }
      if (ptr) {
        const q = relPtr();
        if (mode === 'press' && q.d > R * .98) { mode = 'edge'; maxD = 0; }
        if (mode === 'edge') {
          ga = Math.atan2(q.dy, q.dx); tr = Math.min(q.d, R * 2.6); const sp = Math.max(0, tr / R - 1);
          sig = Math.max(.2, .5 / (1 + sp * 1.3)); maxD = Math.max(maxD, tr);
          oh = .15; stretchT -= dt;
          if (sp > .08 && stretchT <= 0) { stretchT = .075; sfx.stretch(sp); buzz(5); }
        }
      }
      let h = dt; const n = Math.min(5, Math.ceil(dt * 120)); h = dt / n;
      for (let i = 0; i < n; i++) step(h);
    },
    draw(g) {
      const ccx = cx + ox, ccy = cy + oy + R * .04, col0 = SLIME_COLORS[col];
      /* plate + shadow */
      const sh = clamp(1 - (ptr && mode === 'edge' ? .15 : 0), .6, 1);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(cx, cy + R * .62, R * 1.55, R * .5, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(120,60,130,.2)'; g.beginPath(); g.ellipse(cx + ox * .5, cy + R * .78, R * 1.05 * sh, R * .22 * sh, 0, 0, TAU); g.fill();
      /* body path */
      const pts = [];
      for (let i = 0; i < N; i++) { const an = i * TAU / N; pts.push([ccx + Math.cos(an) * r[i] * (1 + sqx), ccy + Math.sin(an) * r[i] * (1 + sqy) * .94]); }
      const path = () => {
        g.beginPath();
        let m0x = (pts[N - 1][0] + pts[0][0]) / 2, m0y = (pts[N - 1][1] + pts[0][1]) / 2; g.moveTo(m0x, m0y);
        for (let i = 0; i < N; i++) { const p = pts[i], q = pts[(i + 1) % N]; g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
        g.closePath();
      };
      path();
      const gr = g.createRadialGradient(ccx - R * .3, ccy - R * .45, R * .1, ccx, ccy, R * 1.25);
      gr.addColorStop(0, shade(col0, .55)); gr.addColorStop(.5, col0); gr.addColorStop(1, shade(col0, -.2));
      g.fillStyle = gr; g.fill();
      g.save(); g.clip(); path(); g.lineWidth = R * .2; g.strokeStyle = shade(col0, -.35, .35); g.stroke();
      path(); g.lineWidth = R * .05; g.strokeStyle = shade(col0, .6, .5); g.stroke(); g.restore();
      /* embedded bubbles */
      for (const [bx, by, bs] of [[.38, .2, .11], [-.47, .22, .075], [.08, .5, .06], [.55, -.18, .05], [-.3, .5, .05]]) {
        const x = ccx + bx * R, y = ccy + by * R * .94, rr = bs * R;
        g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = rr * .18; g.stroke();
        g.fillStyle = 'rgba(255,255,255,.8)'; g.beginPath(); g.arc(x - rr * .35, y - rr * .35, rr * .25, 0, TAU); g.fill();
      }
      /* gloss */
      g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(ccx - R * .42, ccy - R * .55, R * .26, R * .1, -.55, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(ccx - R * .12, ccy - R * .72, R * .035, 0, TAU); g.fill();
      /* finger dimple */
      if (ptr && mode === 'press') {
        const dx = ptr.x, dy = ptr.y, dr = R * .24;
        const dg = g.createRadialGradient(dx, dy, 0, dx, dy, dr); dg.addColorStop(0, shade(col0, -.38, .55)); dg.addColorStop(.7, shade(col0, -.25, .25)); dg.addColorStop(1, shade(col0, -.2, 0));
        g.fillStyle = dg; g.beginPath(); g.arc(dx, dy, dr, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = dr * .1; g.beginPath(); g.arc(dx, dy, dr * .78, .3, 1.3); g.stroke();
      }
      /* face */
      let lx = 0, ly = 0;
      if (ptr) { const q = relPtr(); lx = clamp(q.dx / R, -1, 1) * R * .05; ly = clamp(q.dy / R, -1, 1) * R * .04; }
      const fx = ccx + lx + (ptr ? 0 : Math.sin(t * .9) * R * .02), fy = ccy - R * .02 + ly, er = R * .075, ex = R * .27;
      const blinking = blink < 0, sq = squint > 0 || pokeT > 0;
      g.fillStyle = '#4a2a5a'; g.strokeStyle = '#4a2a5a'; g.lineWidth = R * .045; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const sgn of [-1, 1]) {
        const x = fx + sgn * ex;
        if (sq) { g.beginPath(); g.moveTo(x - sgn * er * 1.1, fy - er * .9); g.lineTo(x + sgn * er * .9, fy); g.lineTo(x - sgn * er * 1.1, fy + er * .9); g.stroke(); }
        else if (blinking) { g.beginPath(); g.moveTo(x - er, fy); g.quadraticCurveTo(x, fy + er * .5, x + er, fy); g.stroke(); }
        else {
          g.beginPath(); g.ellipse(x, fy, er, er * 1.25 * (oh > 0 ? 1.12 : 1), 0, 0, TAU); g.fill();
          g.fillStyle = '#fff'; g.beginPath(); g.arc(x - er * .3, fy - er * .45, er * .35, 0, TAU); g.fill(); g.fillStyle = '#4a2a5a';
        }
        g.fillStyle = 'rgba(255,120,150,.4)'; g.beginPath(); g.ellipse(x + sgn * er * 1.5, fy + er * 2, er * 1.2, er * .7, 0, 0, TAU); g.fill(); g.fillStyle = '#4a2a5a';
      }
      if (oh > 0 || (ptr && mode === 'edge')) { g.beginPath(); g.ellipse(fx, fy + er * 2.6, er * .8, er * 1.2, 0, 0, TAU); g.fill(); }
      else if (sq) { g.beginPath(); g.moveTo(fx - er * 1.2, fy + er * 2.2); g.quadraticCurveTo(fx, fy + er * 3.6, fx + er * 1.2, fy + er * 2.2); g.stroke(); }
      else { g.beginPath(); g.arc(fx, fy + er * 1.9, er * 1.2, .25, PI - .25); g.stroke(); }
    },
    down(id, x, y) {
      if (ptr) return;
      ptr = { id, x, y }; const q = relPtr(); maxD = 0;
      if (q.d < R * .98) {
        mode = 'press'; pokeImpulse(q.dx, q.dy, q.d); sfx.poke(); buzz(12); squint = .35; pokeT = .3; satisfy(1);
        burst(x, y, shade(SLIME_COLORS[col], .4), 4, 80, R * .03);
      } else if (q.d < R * 1.6) { mode = 'edge'; } else { ptr = null; }
    },
    move(id, x, y) { if (ptr && ptr.id === id) { ptr.x = x; ptr.y = y; } },
    up(id) {
      if (!ptr || ptr.id !== id) return;
      if (mode === 'edge' && maxD > R * 1.25) {
        const amt = clamp((maxD / R - 1) / 1.4, 0, 1); sfx.squelch(amt); buzz([10, 20, 18]); satisfy(1);
        for (let i = 0; i < N; i++) v[i] += (Math.random() - .5) * R * .8;
        ringFx(cx + ox, cy + oy, 'rgba(255,255,255,.8)', R * .5);
        for (let i = 0; i < 4; i++) sparkle(cx + rand(-R, R), cy + rand(-R, R), '#fff', rand(4, 8));
      }
      ptr = null; mode = '';
    },
    action() { col = (col + 1) % SLIME_COLORS.length; sfx.click(); for (let i = 0; i < N; i++) v[i] += (Math.random() - .5) * R * 1.5; svy -= 1; for (let i = 0; i < 8; i++) sparkle(cx + rand(-R, R), cy + rand(-R, R), '#fff', rand(5, 9)); },
    stats() { return { R, maxD, mode, col }; },
  };
})();

/* 3. Bubble wrap ----------------------------------------------------------*/
const wrapToy = (() => {
  const TINTS = ['#e4d4ff', '#d3ebff', '#ffdaf0', '#d6f6e8'];
  let a, sheet = null, sheetKey = '', cur = [], nxt = null, cell = 0, br = 0, remaining = 0, waitT = 0, slideT = -1, sprites = {}, spriteKey = '';
  const last = new Map();
  let sx, sy, sw;
  function gen() {
    const arr = [], m = sw * .045; cell = (sw - m * 2) / 7; br = cell * .43;
    const rowH = cell * .866, rows = Math.floor((sw - m * 2 - cell) / rowH) + 1;
    const top = sy + (sw - ((rows - 1) * rowH + cell)) / 2 + cell / 2;
    for (let r = 0; r < rows; r++) {
      const n = r % 2 ? 6 : 7, off = r % 2 ? cell : cell / 2;
      for (let c = 0; c < n; c++) arr.push({ x: sx + m + off + c * cell, y: top + r * rowH, popped: false, t: 9, tint: (Math.random() * 4) | 0, v: (Math.random() * 3) | 0 });
    }
    return arr;
  }
  function rebuild() {
    sx = a.x + a.w * .03; sy = a.y + a.h * .03; sw = a.w * .94;
    const old = cur.map(b => b.popped);
    cur = gen(); if (old.length === cur.length) cur.forEach((b, i) => { b.popped = old[i]; });
    nxt = null; remaining = cur.filter(b => !b.popped).length; sprites = {}; sheet = null;
  }
  function sheetLayer() {
    const key = `${sw | 0},${S.dpr}`;
    if (sheet && sheetKey === key) return sheet;
    sheetKey = key;
    sheet = layer(sw * 1.08, sw * 1.08, (g, w, h) => {
      const o = sw * .04;
      g.save(); g.shadowColor = 'rgba(110,60,140,.3)'; g.shadowBlur = sw * .04; g.shadowOffsetY = sw * .02;
      const gr = g.createLinearGradient(o, o, w - o, h - o); gr.addColorStop(0, '#fffaf0'); gr.addColorStop(.5, '#fdeedc'); gr.addColorStop(1, '#f6e0cc');
      rrect(g, o, o, sw, sw, sw * .06); g.fillStyle = gr; g.fill(); g.restore();
      g.save(); rrect(g, o, o, sw, sw, sw * .06); g.clip();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = sw * .02;
      for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(o + i * sw * .3, o); g.lineTo(o + i * sw * .3 + sw * .5, o + sw); g.stroke(); }
      g.restore();
      rrect(g, o, o, sw, sw, sw * .06); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    });
    return sheet;
  }
  function spr(kind, tint, v) {
    const key = kind + tint + v; if (sprites[key]) return sprites[key];
    const s = Math.ceil(br * 2.6 * S.dpr), c = makeCanvas(s, s), g = c.getContext('2d'), m = s / 2, r = br * S.dpr, col = TINTS[tint];
    if (kind === 'd') {
      g.fillStyle = 'rgba(120,70,120,.22)'; g.beginPath(); g.ellipse(m + r * .1, m + r * .18, r * 1.02, r, 0, 0, TAU); g.fill();
      const gr = g.createRadialGradient(m - r * .3, m - r * .35, r * .08, m, m, r);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(.55, col); gr.addColorStop(1, shade(col, -.22));
      g.fillStyle = gr; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = r * .08; g.beginPath(); g.arc(m, m, r * .9, .2, 1.45); g.stroke();
      g.strokeStyle = 'rgba(190,150,230,.45)'; g.lineWidth = r * .07; g.beginPath(); g.arc(m, m, r * .94, 3.4, 4.5); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(m - r * .32, m - r * .4, r * .26, r * .14, -.6, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.arc(m + r * .35, m + r * .38, r * .06, 0, TAU); g.fill();
    } else {
      const gr = g.createRadialGradient(m, m, r * .1, m, m, r);
      gr.addColorStop(0, '#f6e8d6'); gr.addColorStop(.7, '#eedac3'); gr.addColorStop(1, '#e2c9b0');
      g.fillStyle = gr; g.beginPath(); g.arc(m, m, r * .96, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = r * .07; g.beginPath(); g.arc(m, m, r * .93, .3, 1.3); g.stroke();
      g.strokeStyle = 'rgba(150,110,90,.45)'; g.lineWidth = r * .05; g.lineCap = 'round';
      const sets = [[[-.5, -.1, -.1, .15, .3, -.2], [.1, .5, .35, .2, .55, .1]], [[-.4, .3, 0, 0, .4, .25], [-.2, -.5, -.05, -.25, .15, -.35]], [[-.55, 0, -.2, -.25, .1, 0], [.05, .3, .25, .5, .5, .35]]][v];
      for (const q of sets) { g.beginPath(); g.moveTo(m + q[0] * r, m + q[1] * r); g.quadraticCurveTo(m + q[2] * r, m + q[3] * r, m + q[4] * r, m + q[5] * r); g.stroke(); }
    }
    return (sprites[key] = c);
  }
  function drawSheet(g, arr, offY) {
    const sl = sheetLayer(), o = sw * .04;
    g.drawImage(sl.c, sx - o, sy - o + offY, sl.w, sl.h);
    const sz = br * 2.6;
    for (const b of arr) {
      const y = b.y + offY;
      if (!b.popped) g.drawImage(spr('d', b.tint, 0), b.x - sz / 2, y - sz / 2, sz, sz);
      else {
        g.drawImage(spr('p', b.tint, b.v), b.x - sz / 2, y - sz / 2, sz, sz);
        if (b.t < .18) { const k = b.t / .18; g.globalAlpha = 1 - k; const s2 = sz * (1 + .3 * k); g.drawImage(spr('d', b.tint, 0), b.x - s2 / 2, y - s2 / 2, s2, s2); g.globalAlpha = 1; }
      }
    }
  }
  function pop(b) {
    if (b.popped) return;
    b.popped = true; b.t = 0; remaining--;
    sfx.wrap(); buzz(10);
    burst(b.x, b.y, 'rgba(255,255,255,.95)', 4, 90, br * .16); ringFx(b.x, b.y, 'rgba(255,255,255,.95)', br * .9);
    satisfy(1);
    if (remaining === 0) { waitT = .5; toast('Fresh sheet!'); }
  }
  function hit(x, y) {
    let best = null, bd = br * 1.12 * br * 1.12;
    for (const b of cur) { if (b.popped) continue; const d = (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  return {
    init(area) { a = area; rebuild(); },
    resize(area) { a = area; rebuild(); },
    update(dt) {
      for (const b of cur) if (b.popped && b.t < 1) b.t += dt;
      if (remaining === 0 && slideT < 0) { waitT -= dt; if (waitT <= 0) { slideT = 0; nxt = gen(); sfx.whoosh(); } }
      if (slideT >= 0) {
        slideT += dt / .8;
        if (slideT >= 1) { cur = nxt; nxt = null; slideT = -1; remaining = cur.length; last.clear(); }
      }
    },
    draw(g) {
      g.save(); rrect(g, a.x - 4, a.y - 4, a.w + 8, a.h + 8, a.w * .06); g.clip();
      if (slideT >= 0) {
        const e = easeInOut(clamp(slideT, 0, 1)), H = a.h * 1.1;
        drawSheet(g, cur, -e * H); if (nxt) drawSheet(g, nxt, (1 - e) * H);
      } else drawSheet(g, cur, 0);
      g.restore();
    },
    down(id, x, y) { if (slideT >= 0) return; last.set(id, { x, y }); const b = hit(x, y); if (b) pop(b); },
    move(id, x, y) {
      if (slideT >= 0 || !last.has(id)) return;
      for (const [px, py] of sweepPoints(last.get(id), x, y, br * .8)) { const b = hit(px, py); if (b) pop(b); }
      last.set(id, { x, y });
    },
    up(id) { last.delete(id); },
    action() { if (slideT < 0) { remaining = 0; cur.forEach(b => { if (!b.popped) { b.popped = true; b.t = 1; } }); waitT = .1; sfx.whoosh(); } },
    stats() { return { remaining, total: cur.length, sliding: slideT >= 0 }; },
    center() { return { cur, br }; },
  };
})();

/* 4. Soap cutting ---------------------------------------------------------*/
const soapToy = (() => {
  let a, cx, cy, W, H, depth, poly = [], A0 = 1, col = 0, scaleIn = 0, respawn = -1, floorY = 0;
  const pieces = [], trail = [];
  let st = null;     /* active stroke {id,sx,sy,seen} */
  let t = 0;
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; } return Math.abs(s) / 2; };
  function rpoly(x, y, w, h, r) {
    const pts = [], cs = [[x + w / 2 - r, y - h / 2 + r, -PI / 2], [x + w / 2 - r, y + h / 2 - r, 0], [x - w / 2 + r, y + h / 2 - r, PI / 2], [x - w / 2 + r, y - h / 2 + r, PI]];
    for (const [ccx, ccy, s0] of cs) for (let k = 0; k <= 4; k++) { const an = s0 + k * (PI / 2) / 4; pts.push([ccx + Math.cos(an) * r, ccy + Math.sin(an) * r]); }
    return pts;
  }
  function clip(p, nx, ny, c, sg) {
    const out = [], n = p.length;
    for (let i = 0; i < n; i++) {
      const p1 = p[i], p2 = p[(i + 1) % n], d1 = sg * (nx * p1[0] + ny * p1[1] - c), d2 = sg * (nx * p2[0] + ny * p2[1] - c);
      if (d1 >= 0) out.push(p1);
      if ((d1 >= 0) !== (d2 >= 0)) { const k = d1 / (d1 - d2); out.push([p1[0] + (p2[0] - p1[0]) * k, p1[1] + (p2[1] - p1[1]) * k]); }
    }
    return out;
  }
  function inside(x, y) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function fresh(animate) {
    poly = rpoly(cx, cy, W, H, Math.min(W, H) * .16); A0 = area(poly);
    scaleIn = animate ? 0 : 1; respawn = -1;
  }
  function crumble(p, n, color) {
    for (let i = 0; i < n; i++) {
      const s = rand(3, Math.max(5, W * .045));
      spawn(p[0] + rand(-W * .12, W * .12), p[1] + rand(-8, 8), rand(-110, 110), rand(-170, -30), rand(.7, 1.1), s, color, 3, 1200);
      parts[parts.length - 1].floor = floorY + rand(-4, 8);
    }
  }
  function cut(ax, ay, bx, by) {
    const len = Math.hypot(bx - ax, by - ay); if (len < 8 || poly.length < 3) return false;
    const dx = (bx - ax) / len, dy = (by - ay) / len, nx = -dy, ny = dx; let c = nx * ax + ny * ay;
    const pos = clip(poly, nx, ny, c, 1), neg = clip(poly, nx, ny, c, -1);
    if (pos.length < 3 || neg.length < 3) return false;
    const ap = area(pos), an = area(neg), sg = ap < an ? 1 : -1;
    let piece = sg > 0 ? pos : neg, pa = Math.min(ap, an);
    const maxA = A0 * .22;
    if (pa > maxA) {
      let lo = 0, hi = 0; for (const q of poly) hi = Math.max(hi, sg * (nx * q[0] + ny * q[1] - c));
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, pp = clip(poly, nx, ny, c + sg * mid, sg); if (pp.length >= 3 && area(pp) > maxA) lo = mid; else hi = mid; }
      c += sg * hi; piece = clip(poly, nx, ny, c, sg); pa = area(piece);
    }
    if (pa < A0 * .002 || piece.length < 3) return false;
    const rest = clip(poly, nx, ny, c, -sg);
    if (rest.length < 3) return false;
    /* chord on the cut line */
    let mn = 1e9, mx = -1e9;
    for (const q of piece) if (Math.abs(nx * q[0] + ny * q[1] - c) < .5) { const s = dx * q[0] + dy * q[1]; mn = Math.min(mn, s); mx = Math.max(mx, s); }
    if (mx - mn < 4) { mn = -Math.sqrt(pa); mx = Math.sqrt(pa); }
    const L2 = mx - mn, mid = (mn + mx) / 2;
    const px0 = dx * mid + nx * c, py0 = dy * mid + ny * c;   /* chord midpoint */
    const wd = clamp(pa / L2, 3, Math.max(4, L2 * .5));
    const ox2 = nx * sg, oy2 = ny * sg;
    pieces.push({ x: px0 + ox2 * wd / 2, y: py0 + oy2 * wd / 2, ang: Math.atan2(dy, dx), L: L2, w: wd, vx: ox2 * 60 + rand(-30, 30), vy: oy2 * 40 - 90, rot: 0, vr: rand(-2.5, 2.5), t: 0, dir: Math.random() < .5 ? -1 : 1, col });
    poly = rest;
    sfx.slice(); buzz([10, 14]); satisfy(1);
    for (let i = 0; i < 7; i++) spawn(px0 + dx * rand(-L2 / 2, L2 / 2), py0 + dy * rand(-L2 / 2, L2 / 2), ox2 * rand(20, 90), oy2 * rand(20, 90) - 40, rand(.3, .6), rand(2, 4), 'rgba(255,255,255,.95)', 0, 300);
    if (area(poly) < A0 * .2) crumbleAll();
    return true;
  }
  function crumbleAll() {
    crumble([cx, cy], 16, SOAP_COLORS[col]);
    sfx.crumble(); poly = []; respawn = .7;
  }
  return {
    init(area2) {
      const old = poly.length ? { cx, cy, W } : null;
      a = area2; cx = a.x + a.w / 2; cy = a.y + a.h * .44; W = a.w * .54; H = a.h * .36; depth = a.h * .1;
      floorY = cy + H / 2 + depth * .9 + a.h * .02;
      if (old && poly.length) { const k = W / old.W; poly = poly.map(p => [cx + (p[0] - old.cx) * k, cy + (p[1] - old.cy) * k]); A0 = area(rpoly(cx, cy, W, H, Math.min(W, H) * .16)); }
      else fresh(true);
    },
    resize(area2) { this.init(area2); },
    update(dt) {
      t += dt; if (scaleIn < 1) scaleIn = Math.min(1, scaleIn + dt * 3);
      if (respawn >= 0) { respawn -= dt; if (respawn < 0) { col = (col + 1) % SOAP_COLORS.length; fresh(true); sfx.click(); } }
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i]; p.t += dt; p.vy += 1100 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y > floorY - p.w) { crumble([p.x, p.y], 9, SOAP_COLORS[p.col]); sfx.crumble(); pieces.splice(i, 1); }
      }
      for (let i = trail.length - 1; i >= 0; i--) { trail[i].t -= dt; if (trail[i].t <= 0) trail.splice(i, 1); }
    },
    draw(g) {
      /* tray */
      const tx = cx, ty = cy + H / 2 + depth * .9, rx = W * .85, ry = a.h * .07;
      g.fillStyle = 'rgba(120,60,130,.2)'; g.beginPath(); g.ellipse(tx, ty + ry * .45, rx * 1.02, ry * 1.05, 0, 0, TAU); g.fill();
      const tg = g.createLinearGradient(tx, ty - ry, tx, ty + ry); tg.addColorStop(0, '#ffffff'); tg.addColorStop(1, '#e9dcf5');
      g.fillStyle = tg; g.beginPath(); g.ellipse(tx, ty, rx, ry, 0, 0, TAU); g.fill();
      g.fillStyle = '#d9c8ec'; g.beginPath(); g.ellipse(tx, ty + ry * .05, rx * .88, ry * .7, 0, 0, TAU); g.fill();
      /* foam bubbles */
      for (const [bx, by, bs, ph] of [[-.95, -.25, .1, 0], [-.8, .35, .06, 1], [1.0, -.35, .08, 2], [.9, .3, .12, 3], [-.1, 1.1, .05, 4], [.45, -1.0, .06, 5]]) {
        const x = cx + bx * W * .62, y = cy + by * H * .6 + Math.sin(t * 1.4 + ph) * 3, r = bs * W;
        g.fillStyle = 'rgba(200,235,255,.45)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = Math.max(1.5, r * .12); g.stroke();
        g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(x - r * .35, y - r * .35, r * .22, 0, TAU); g.fill();
      }
      /* soap */
      if (poly.length >= 3) {
        const base = SOAP_COLORS[col], sc = easeOutBack(scaleIn);
        g.save(); g.translate(cx, cy + H / 2 + depth); g.scale(sc, sc); g.translate(-cx, -(cy + H / 2 + depth));
        const path = (dy) => { g.beginPath(); poly.forEach((p, i) => (i ? g.lineTo(p[0], p[1] + dy) : g.moveTo(p[0], p[1] + dy))); g.closePath(); };
        g.fillStyle = shade(base, -.2); for (let k = depth; k > 0; k -= 2) { path(k); g.fill(); }
        path(depth); g.fill();
        path(depth * .5); g.fillStyle = shade(base, -.12); g.fill();
        path(0);
        const gr = g.createLinearGradient(cx - W / 2, cy - H / 2, cx + W / 2, cy + H / 2); gr.addColorStop(0, shade(base, .6)); gr.addColorStop(.55, shade(base, .15)); gr.addColorStop(1, base);
        g.fillStyle = gr; g.fill();
        g.save(); path(0); g.clip(); path(0); g.lineWidth = H * .16; g.strokeStyle = shade(base, -.22, .3); g.stroke();
        path(0); g.lineWidth = H * .035; g.strokeStyle = 'rgba(255,255,255,.85)'; g.stroke();
        g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(cx - W * .14, cy - H * .22, W * .26, H * .07, -.2, 0, TAU); g.fill();
        g.restore(); g.restore();
      }
      /* falling curls */
      for (const p of pieces) {
        const N2 = 14, ds = p.L / N2, tot = Math.min(2.9, p.t * 5) * p.dir;
        let x = 0, y = 0, ph = 0; const raw = [[0, 0, 0]];
        for (let j = 1; j <= N2; j++) { ph += tot / N2 * (j / N2) * 2; x += Math.cos(ph) * ds; y += Math.sin(ph) * ds; raw.push([x, y, ph]); }
        let mx = 0, my = 0; raw.forEach(q => { mx += q[0]; my += q[1]; }); mx /= raw.length; my /= raw.length;
        const ca = Math.cos(p.ang + p.rot), sa = Math.sin(p.ang + p.rot);
        const left = [], right = [];
        raw.forEach(q => {
          const lx = q[0] - mx, ly = q[1] - my, nxx = -Math.sin(q[2]) * p.w / 2, nyy = Math.cos(q[2]) * p.w / 2;
          left.push([p.x + (lx + nxx) * ca - (ly + nyy) * sa, p.y + (lx + nxx) * sa + (ly + nyy) * ca]);
          right.push([p.x + (lx - nxx) * ca - (ly - nyy) * sa, p.y + (lx - nxx) * sa + (ly - nyy) * ca]);
        });
        g.beginPath(); left.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); for (let i = right.length - 1; i >= 0; i--) g.lineTo(right[i][0], right[i][1]); g.closePath();
        const base = SOAP_COLORS[p.col]; g.fillStyle = shade(base, .25); g.fill();
        g.lineWidth = Math.max(1.5, p.w * .25); g.strokeStyle = shade(base, -.08); g.lineJoin = 'round'; g.stroke();
        g.beginPath(); left.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.lineWidth = Math.max(1, p.w * .18); g.strokeStyle = 'rgba(255,255,255,.8)'; g.stroke();
      }
      /* swipe trail */
      if (trail.length > 1) {
        g.lineCap = 'round';
        for (let i = 1; i < trail.length; i++) {
          const q0 = trail[i - 1], q1 = trail[i], al = clamp(q1.t / .3, 0, 1);
          if (q1.brk) continue;
          g.strokeStyle = `rgba(255,255,255,${al * .9})`; g.lineWidth = 3 + al * 7; g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q1.x, q1.y); g.stroke();
        }
      }
    },
    down(id, x, y) {
      if (st) return;
      st = { id, sx: x, sy: y, seen: inside(x, y), n: 0 }; trail.push({ x, y, t: .3, brk: true });
    },
    move(id, x, y) {
      if (!st || st.id !== id) return;
      trail.push({ x, y, t: .3 });
      const ins = inside(x, y); if (ins) st.seen = true;
      else if (st.seen && Math.hypot(x - st.sx, y - st.sy) > a.w * .08) { cut(st.sx, st.sy, x, y); st.sx = x; st.sy = y; st.seen = false; trail.push({ x, y, t: .3, brk: true }); }
    },
    up(id) {
      if (!st || st.id !== id) return;
      if (st.seen && Math.hypot(trail.length ? trail[trail.length - 1].x - st.sx : 0, trail.length ? trail[trail.length - 1].y - st.sy : 0) > a.w * .12) {
        const q = trail[trail.length - 1]; cut(st.sx, st.sy, q.x, q.y);
      }
      st = null;
    },
    action() { if (poly.length >= 3) crumbleAll(); else respawn = .05; sfx.flip(); },
    stats() { return { area: poly.length ? area(poly) / A0 : 0, pieces: pieces.length }; },
    cutLine(ax, ay, bx, by) { return cut(ax, ay, bx, by); },
    geom() { return { cx, cy, W, H }; },
  };
})();

const toys = [bubblesToy, slimeToy, wrapToy, soapToy];

/* ------------------------------------------------------------ app / input */
const live = document.getElementById('live');
const active = new Map();
let raf = 0, lastT = 0, avgDt = .0167, slow = 0, dprCap = 2;

function applyAudioState() {
  if (!A.ctx) return;
  if (audioOK()) A.ctx.resume().catch(() => {}); else if (A.ctx.state === 'running') A.ctx.suspend().catch(() => {});
}
function selectToy(i) {
  if (i === S.toy) return;
  for (const [id] of active) toys[S.toy].up(id);
  active.clear();
  S.toy = i; save.toy = i; sfx.click(); queueSave();
  if (live) live.textContent = TOYS[i].aria + ' selected';
  const A2 = L.area; for (let k = 0; k < 5; k++) sparkle(A2.x + Math.random() * A2.w, A2.y + Math.random() * A2.h, '#fff', rand(5, 9));
}
function toggleMute() { save.mute = !save.mute; applyAudioState(); if (!save.mute) sfx.click(); queueSave(); toast(save.mute ? 'Sound off' : 'Sound on'); }
function press(id) { S.pressed = id; setTimeout(() => { if (S.pressed === id) S.pressed = null; }, 150); }
const inRect = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const inCircle = (c, x, y, k) => Math.hypot(x - c.x, y - c.y) <= c.r * (k || 1.15);

function panelClick(x, y) {
  const p = L.panel;
  if (inCircle(p.close, x, y, 1.4) || !inRect(p, x, y)) { S.panel = false; sfx.click(); return; }
  if (inRect(p.sound, x, y)) { toggleMute(); return; }
  if (inRect(p.haptics, x, y)) { save.haptics = !save.haptics; sfx.click(); if (save.haptics) buzz(15); queueSave(); return; }
  p.packs.forEach((r, i) => {
    if (!inRect(r, x, y)) return;
    if (i < unlockedCount()) { save.pack = i; queueSave(); sfx.pop(5); sfx.pop(7); }
    else toast(`Squish ${i * PACK_EVERY - save.acts} more to unlock ${PACKS[i].name}`);
  });
}
function uiHit(x, y) {
  for (let i = 0; i < 4; i++) if (inRect(L.cards[i], x, y)) { press('toy' + i); selectToy(i); return true; }
  if (inCircle(L.mute, x, y)) { press('mute'); toggleMute(); return true; }
  if (inCircle(L.act, x, y, 1.1)) { press('act'); toys[S.toy].action(); return true; }
  if (inCircle(L.gear, x, y)) { press('gear'); S.panel = true; sfx.click(); return true; }
  return false;
}
function onDown(e) {
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  S.audioActive = true; getCtx();
  const x = e.clientX, y = e.clientY;
  if (S.panel) { panelClick(x, y); return; }
  if (uiHit(x, y)) return;
  const A2 = L.area, m = A2.w * .08;
  if (x < A2.x - m || x > A2.x + A2.w + m || y < A2.y - m || y > A2.y + A2.h + m) return;
  active.set(e.pointerId, 1); toys[S.toy].down(e.pointerId, x, y);
}
function onMove(e) { if (active.has(e.pointerId)) { e.preventDefault(); toys[S.toy].move(e.pointerId, e.clientX, e.clientY); } }
function onUp(e) { if (active.has(e.pointerId)) { toys[S.toy].up(e.pointerId); active.delete(e.pointerId); } }
function onKey(e) {
  S.audioActive = true;
  const k = e.key;
  if (k >= '1' && k <= '4') selectToy(Number(k) - 1);
  else if (k === 'm' || k === 'M') toggleMute();
  else if (k === ' ' || k === 'Enter') { e.preventDefault(); toys[S.toy].action(); }
  else if (k === 'Escape') S.panel = false;
  else if (k === 's' || k === 'S') S.panel = !S.panel;
  else if (k === 'ArrowRight') selectToy((S.toy + 1) % 4);
  else if (k === 'ArrowLeft') selectToy((S.toy + 3) % 4);
}

function resize() {
  S.w = Math.max(1, innerWidth); S.h = Math.max(1, innerHeight);
  S.dpr = Math.min(globalThis.devicePixelRatio || 1, dprCap);
  cv.width = Math.round(S.w * S.dpr); cv.height = Math.round(S.h * S.dpr);
  readSafe(); L = computeLayout(); S.L = L; buildCaches();
  toys.forEach(t => t.resize ? t.resize(L.area) : t.init(L.area));
}
function render() {
  const g = ctx;
  g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  g.drawImage(C.bg.c, 0, 0, S.w, S.h);
  const a = L.area;
  g.drawImage(C.plate.c, a.x - a.w * .05, a.y - a.h * .05, C.plate.w, C.plate.h);
  toys[S.toy].draw(g);
  drawParts(g);
  drawUI(g);
  if (S.panel) drawPanel(g);
}
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(.05, Math.max(.001, (now - lastT) / 1000)); lastT = now;
  S.t += dt; if (S.toastT > 0) S.toastT -= dt;
  toys[S.toy].update(dt); updateParts(dt);
  render();
  /* adaptive resolution: drop the pixel ratio if frames run slow */
  avgDt = avgDt * .95 + dt * .05;
  if (avgDt > .026 && S.dpr > 1) { if (++slow > 90) { slow = 0; dprCap = Math.max(1, S.dpr - .5); avgDt = .0167; resize(); } } else slow = 0;
}
function pauseGame() {
  if (S.paused) return; S.paused = true; cancelAnimationFrame(raf); raf = 0;
  if (A.ctx && A.ctx.state === 'running') A.ctx.suspend().catch(() => {});
  writeSave();
}
function resumeGame() {
  if (!S.paused) return; S.paused = false; applyAudioState();
  lastT = performance.now(); if (!raf) raf = requestAnimationFrame(frame);
}

function start() {
  S.reduced = !!(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  sdkHooks({
    audio(v) { S.ytAudio = !!v; applyAudioState(); },
    pause: pauseGame, resume: resumeGame,
  });
  addEventListener('error', sdkLogError);
  addEventListener('unhandledrejection', sdkLogError);
  addEventListener('resize', resize);
  cv.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove, { passive: false });
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  addEventListener('keydown', onKey);
  cv.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
  document.addEventListener('visibilitychange', () => { if (document.hidden) writeSave(); });
  addEventListener('pagehide', writeSave);
  S.w = innerWidth; S.h = innerHeight; resize();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    sdkFirstFrame();
    const loaded = loadSave().then(() => { S.toy = clamp(save.toy, 0, 3); S.knownUnlocked = unlockedCount(); });
    lastT = performance.now(); raf = requestAnimationFrame(frame);
    Promise.race([loaded, new Promise(r => setTimeout(r, 650))]).then(() => {
      S.toy = clamp(save.toy, 0, 3); S.knownUnlocked = unlockedCount(); S.ready = true;
      requestAnimationFrame(() => requestAnimationFrame(() => sdkGameReady()));
    });
  }));
  /* test hook, only on localhost with ?debug */
  const hn = location.hostname;
  if (new URLSearchParams(location.search).has('debug') && (hn === 'localhost' || hn === '127.0.0.1')) {
    globalThis.__SQ = {
      get save() { return save; }, get toy() { return S.toy; }, get layout() { return L; }, get panel() { return S.panel; },
      get ready() { return S.ready; }, get audioCtx() { return A.ctx ? A.ctx.state : 'none'; },
      select: selectToy, toys, S, unlockedCount, PACKS, satisfy, parts,
      setActs(n) { save.acts = n; S.knownUnlocked = unlockedCount(); },
    };
  }
}
start();
})();
