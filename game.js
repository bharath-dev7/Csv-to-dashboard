'use strict';
/* ============================================================
   EVENT HORIZON — real Newtonian gravity sandbox & game
   N-body gravity · momentum-conserving collisions ·
   black holes · supernovae · missions · touch + keyboard
   ============================================================ */
const $ = s => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = Math.PI * 2;
const G = 0.62;            // gravitational constant (tuned for pixel-scale orbits)
const SOFT2 = 30;          // gravitational softening^2 (prevents singularities)
const MAXBODIES = 260;
const VEL_SCALE = 0.014;   // drag distance (world px) -> launch velocity

const PLANET_PALETTES = [
  { name: 'Terran',  base: '#3d8bff', light: '#9fd0ff', dark: '#1450a0', cap: true },
  { name: 'Rust',    base: '#e0653a', light: '#ffb08a', dark: '#8a3418' },
  { name: 'Verdant', base: '#45b56b', light: '#a8e6b0', dark: '#1e6b3d' },
  { name: 'Cream',   base: '#e8cf9f', light: '#fff3d6', dark: '#b08d57' },
  { name: 'Frost',   base: '#bfe9ff', light: '#ffffff', dark: '#6fb6d9', cap: true },
  { name: 'Ember',   base: '#4a2020', light: '#ff7a3c', dark: '#1a0a08', lava: true },
  { name: 'Violet',  base: '#9a6bff', light: '#d3b8ff', dark: '#5a32a8' },
  { name: 'Banded',  base: '#d9b380', light: '#f7e3bb', dark: '#a97c50', bands: true },
];
const STAR_CLASSES = {
  red:     { label: 'Red Dwarf',   mass: 520,  r: 13, c1: '#ffe3d3', c2: '#ff8a5c', c3: '#e04a24', glow: '255,110,60' },
  sun:     { label: 'Sun-like',    mass: 1150, r: 20, c1: '#fffbe8', c2: '#ffd76e', c3: '#ff9a3d', glow: '255,180,80' },
  blue:    { label: 'Blue Giant',  mass: 2400, r: 26, c1: '#ffffff', c2: '#bfe4ff', c3: '#6fb1ff', glow: '140,190,255' },
  neutron: { label: 'Neutron Star',mass: 850,  r: 6,  c1: '#ffffff', c2: '#c9f6ff', c3: '#57c8ff', glow: '120,220,255', neutron: true },
};
const NAMES = ['Kepler','Astra','Nova','Orion','Lyra','Vega','Atlas','Helios','Zephyr','Cygnus','Polaris','Andro','Tethys','Rhea','Titan','Europa','Callisto','Miranda','Oberon','Titania','Phoebe','Charon','Eris','Sedna','Arrakis','Caladan','Krypton','Vulcan','Romulus','Remus','Pandora','Naboo','Hoth','Endor','Kronos','Thalassa','Nereid','Proteus','Despina','Galatea'];

/* ---------------- State ---------------- */
const S = {
  mode: 'sandbox',
  tool: 'move',
  paused: false,
  speedIdx: 4,
  bodies: [], particles: [], shocks: [], beams: [],
  cam: { x: 0, y: 0, z: 1 },
  follow: null,              // body | 'com' | null
  selected: null,
  drag: null,                // placement drag
  pan: null, grabbed: null, pinch: null,
  pointers: new Map(),
  mass: 10, starClass: 'sun', autoOrbit: false,
  showTrails: true, trailLen: 90,
  tick: 0, shake: 0,
  stats: { born: 0, devoured: 0, merges: 0, planetMerges: 0, orbits: 0, starOrbits: 0, supernovas: 0, naturalSupernovas: 0 },
  score: 0, missionIdx: 0, missionState: null,
  currentScenario: 'solar',
  sound: true, spaceHeld: false, shiftHeld: false,
  lastAcc: 0, fps: 60,
};
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
const speed = () => SPEEDS[S.speedIdx];

/* persistence */
const SAVE_KEY = 'eventHorizonSaveV1';
function saveProgress() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ score: S.score, missionIdx: S.missionIdx, sound: S.sound })); } catch (e) {}
}
function loadProgress() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (d) { S.score = d.score | 0; S.missionIdx = clamp(d.missionIdx | 0, 0, 99); if (typeof d.sound === 'boolean') S.sound = d.sound; }
  } catch (e) {}
}
function addScore(n) {
  S.score += n;
  $('#scoreVal').textContent = S.score.toLocaleString();
  saveProgress();
}

/* ---------------- Audio (synthesised, no assets) ---------------- */
const AU = {
  ctx: null, master: null, last: {},
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { this.ctx = null; }
  },
  ok(name, ms) {
    if (!S.sound || !this.ctx) return false;
    const now = performance.now();
    if (this.last[name] && now - this.last[name] < (ms || 90)) return false;
    this.last[name] = now; return true;
  },
  tone(f0, f1, dur, type, vol, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol, f0, f1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const fl = this.ctx.createBiquadFilter(); fl.type = 'lowpass';
    fl.frequency.setValueAtTime(f0, t);
    fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl); fl.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.02);
  },
  place() { if (this.ok('place')) { this.tone(520, 230, 0.1, 'sine', 0.16); this.noise(0.06, 0.05, 3000, 800); } },
  ui() { if (this.ok('ui', 40)) this.tone(880, 880, 0.04, 'sine', 0.05); },
  absorb() { if (this.ok('abs', 120)) this.tone(340, 55, 0.22, 'sawtooth', 0.1); },
  merge() { if (this.ok('merge', 120)) { this.noise(0.35, 0.28, 900, 90); this.tone(120, 40, 0.35, 'sine', 0.3); } },
  boom(big) { if (this.ok('boom', 150)) { this.noise(big ? 1.4 : 0.6, big ? 0.6 : 0.35, 1400, 60); this.tone(big ? 110 : 90, 28, big ? 1.2 : 0.6, 'sine', big ? 0.5 : 0.3); } },
  flare() { if (this.ok('flare')) this.tone(180, 950, 0.45, 'sawtooth', 0.07); },
  complete() {
    if (!this.ctx || !S.sound) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.32, 'triangle', 0.16, i * 0.09));
  },
};

/* ---------------- Helpers ---------------- */
function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function genName(type) {
  let base = NAMES[(Math.random() * NAMES.length) | 0];
  const taken = new Set(S.bodies.map(b => b.name));
  if (taken.has(base)) base += '-' + (1 + ((Math.random() * 89) | 0));
  if (type === 'blackhole') return base + ' Void';
  if (type === 'star') return base + ' Prime';
  return base;
}
function fmtNum(n) {
  const a = Math.abs(n);
  if (a >= 1e7) return (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e5) return (n / 1e3).toFixed(1) + 'k';
  if (a >= 1000) return n.toFixed(0);
  return n.toFixed(a < 10 && a > 0 ? 2 : 1);
}
function fmtTime(ticks) {
  const s = Math.floor(ticks / 60);
  const m = Math.floor(s / 60), ss = s % 60;
  if (m >= 60) return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
  return String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}
function planetRadius(m) { return 2.6 + Math.pow(Math.max(m, 0.1), 0.4) * 1.7; }
function bhRadius(m) { return clamp(3 + Math.cbrt(Math.max(m, 1)) * 1.55, 8, 32); }
function tangentVel(cx, cy, x, y, centralMass) {
  const dx = x - cx, dy = y - cy;
  const r = Math.max(1, Math.hypot(dx, dy));
  const sp = Math.sqrt(G * centralMass / r);
  return { vx: (-dy / r) * sp, vy: (dx / r) * sp, r };
}
function nearestMassive(x, y, excludeId) {
  let best = null, bd = Infinity;
  for (const b of S.bodies) {
    if (b.dead || b.id === excludeId) continue;
    if (b.type !== 'star' && b.type !== 'blackhole') continue;
    const dx = b.x - x, dy = b.y - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = b; }
  }
  return best ? { body: best, dist: Math.sqrt(bd) } : null;
}

/* ---------------- Sprites ---------------- */
function renderSprite(b) {
  const SS = 2;
  let pad = 5;
  if (b.type === 'star') pad = b.r * (b.starClass === 'neutron' ? 3.2 : 2.4);
  else if (b.type === 'planet') pad = b.r * 0.9 + 5;
  else if (b.type === 'comet') pad = b.r * 1.7;
  const R = b.r + pad, size = Math.ceil(R * 2);
  const c = document.createElement('canvas');
  c.width = size * SS; c.height = size * SS;
  const x = c.getContext('2d');
  x.scale(SS, SS); x.translate(R, R);
  const r = b.r;

  if (b.type === 'planet') {
    const p = b.palette;
    let g = x.createRadialGradient(0, 0, r * 0.6, 0, 0, R);
    g.addColorStop(0, hexA(p.light, 0.32)); g.addColorStop(1, hexA(p.light, 0));
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.fill();
    x.save(); x.beginPath(); x.arc(0, 0, r, 0, TAU); x.clip();
    g = x.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, p.light); g.addColorStop(0.45, p.base); g.addColorStop(1, p.dark);
    x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2);
    if (p.bands) {
      for (let i = 0; i < 5; i++) {
        x.fillStyle = i % 2 ? hexA(p.dark, 0.35) : hexA(p.light, 0.3);
        x.fillRect(-r, -r + (i + 0.5) * (r * 2 / 5) - r * 0.09, r * 2, r * 0.2);
      }
    } else {
      for (let i = 0; i < 6; i++) {
        x.fillStyle = Math.random() < 0.5 ? hexA(p.light, 0.22) : hexA(p.dark, 0.25);
        x.beginPath();
        x.ellipse(rand(-r * 0.65, r * 0.65), rand(-r * 0.65, r * 0.65), rand(r * 0.14, r * 0.4), rand(r * 0.1, r * 0.26), rand(0, TAU), 0, TAU);
        x.fill();
      }
    }
    if (p.lava) {
      x.strokeStyle = 'rgba(255,140,60,.9)'; x.lineWidth = Math.max(0.8, r * 0.09);
      x.shadowColor = '#ff8a3c'; x.shadowBlur = r * 0.5;
      for (let i = 0; i < 5; i++) {
        x.beginPath();
        let px = rand(-r * 0.7, 0), py = rand(-r * 0.7, r * 0.7);
        x.moveTo(px, py);
        for (let j = 0; j < 3; j++) { px += rand(r * 0.15, r * 0.45); py += rand(-r * 0.3, r * 0.3); x.lineTo(px, py); }
        x.stroke();
      }
      x.shadowBlur = 0;
    }
    if (p.cap) {
      x.fillStyle = 'rgba(255,255,255,.88)';
      x.beginPath(); x.ellipse(0, -r * 0.78, r * 0.48, r * 0.24, 0, 0, TAU); x.fill();
    }
    g = x.createRadialGradient(r * 0.55, r * 0.55, r * 0.1, r * 0.55, r * 0.55, r * 1.9);
    g.addColorStop(0, 'rgba(2,6,18,.55)'); g.addColorStop(0.55, 'rgba(2,6,18,0)');
    x.fillStyle = g; x.fillRect(-r, -r, r * 2, r * 2);
    x.restore();
    x.strokeStyle = 'rgba(255,255,255,.18)'; x.lineWidth = 1;
    x.beginPath(); x.arc(0, 0, r, 0, TAU); x.stroke();
  } else if (b.type === 'star') {
    const sc = STAR_CLASSES[b.starClass] || STAR_CLASSES.sun;
    let g = x.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, `rgba(${sc.glow},.85)`);
    g.addColorStop(0.35, `rgba(${sc.glow},.28)`);
    g.addColorStop(1, `rgba(${sc.glow},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.fill();
    g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, sc.c1); g.addColorStop(0.4, sc.c2); g.addColorStop(0.82, sc.c3); g.addColorStop(1, sc.c3);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill();
    x.fillStyle = 'rgba(255,255,255,.14)';
    for (let i = 0; i < 4; i++) { x.beginPath(); x.ellipse(rand(-r * 0.5, r * 0.5), rand(-r * 0.5, r * 0.5), rand(r * 0.15, r * 0.35), rand(r * 0.1, r * 0.2), rand(0, TAU), 0, TAU); x.fill(); }
    if (sc.neutron) {
      x.strokeStyle = 'rgba(160,240,255,.9)'; x.lineWidth = Math.max(1, r * 0.18);
      x.beginPath(); x.arc(0, 0, r * 1.7, 0, TAU); x.stroke();
    }
  } else if (b.type === 'asteroid' || b.type === 'comet') {
    if (b.type === 'comet') {
      let g = x.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, 'rgba(190,235,255,.55)'); g.addColorStop(1, 'rgba(120,200,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(0, 0, R, 0, TAU); x.fill();
    }
    x.beginPath();
    b.verts.forEach((v, i) => { if (i === 0) x.moveTo(Math.cos(v.a) * v.r, Math.sin(v.a) * v.r); else x.lineTo(Math.cos(v.a) * v.r, Math.sin(v.a) * v.r); });
    x.closePath();
    const g = x.createLinearGradient(-r, -r, r, r);
    if (b.type === 'comet') { g.addColorStop(0, '#eaf8ff'); g.addColorStop(0.6, '#a8d4ee'); g.addColorStop(1, '#5f93ba'); }
    else { g.addColorStop(0, '#a08b72'); g.addColorStop(0.55, '#77644e'); g.addColorStop(1, '#453b2e'); }
    x.fillStyle = g; x.fill();
    x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 1; x.stroke();
    x.fillStyle = 'rgba(0,0,0,.25)';
    for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(rand(-r * 0.45, r * 0.45), rand(-r * 0.45, r * 0.45), rand(r * 0.1, r * 0.22), 0, TAU); x.fill(); }
  }
  b.sprite = c; b.spriteSize = size;
}

/* ---------------- Bodies ---------------- */
let UID = 1;
function makeBody(o) {
  const b = {
    id: UID++, type: o.type, x: o.x, y: o.y, vx: o.vx || 0, vy: o.vy || 0,
    mass: o.mass, name: o.name || genName(o.type), pinned: !!o.pinned, dead: false,
    trail: [], rot: rand(0, TAU), spin: rand(-0.012, 0.012),
    acc: 0, prevAng: null, orbitRef: null, jetT: 0, seed: Math.random() * 1000,
  };
  if (o.type === 'planet') {
    b.palette = o.palette || PLANET_PALETTES[(Math.random() * PLANET_PALETTES.length) | 0];
    b.r = planetRadius(b.mass);
    b.ring = b.mass > 34 && Math.random() < 0.55;
    b.trailColor = b.palette.light;
  } else if (o.type === 'star') {
    b.starClass = o.starClass || 'sun';
    const sc = STAR_CLASSES[b.starClass];
    if (!o.mass) b.mass = sc.mass;
    b.r = sc.r;
    b.trailColor = sc.c2;
  } else if (b.type === 'blackhole') {
    b.r = bhRadius(b.mass); b.horizon = b.r;
    b.trailColor = '#ffb066';
  } else { // asteroid / comet
    b.r = o.radius || clamp(1.6 + Math.pow(b.mass, 0.4) * 1.6, 2, 8);
    const nv = 9;
    b.verts = Array.from({ length: nv }, (_, i) => ({ a: (i / nv) * TAU + rand(-0.15, 0.15), r: b.r * rand(0.72, 1.1) }));
    b.trailColor = o.type === 'comet' ? '#9fd8ff' : '#b8a88f';
  }
  if (o.type !== 'blackhole') renderSprite(b);
  return b;
}
function addBody(o) {
  if (S.bodies.length >= MAXBODIES) { toast('Body limit reached (260) — erase something first.', 'amber'); return null; }
  const b = makeBody(o);
  S.bodies.push(b);
  S.stats.born++;
  return b;
}
function killBody(b, effect) {
  if (b.dead) return;
  b.dead = true;
  if (effect) burst(b.x, b.y, Math.round(clamp(b.r * 2.2, 8, 42)), { colors: [b.trailColor, '#ffffff', '#ffb066'], speed: 2.4 });
  if (S.selected === b) select(null);
  if (S.grabbed && S.grabbed.body === b) S.grabbed = null;
}

/* ---------------- Particles & effects ---------------- */
function spawnP(x, y, vx, vy, life, size, color, kind) {
  if (S.particles.length > 1100) S.particles.splice(0, 60);
  S.particles.push({ x, y, vx, vy, life, maxLife: life, size, color, kind: kind || 'dot' });
}
function burst(x, y, n, o) {
  o = o || {};
  const cols = o.colors || ['#ffffff', '#ffd76e', '#ff9a3d'];
  const sp = o.speed || 2.6;
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), v = rand(sp * 0.25, sp) * (o.dir ? 1 : 1);
    spawnP(x, y, Math.cos(a) * v + (o.vx || 0), Math.sin(a) * v + (o.vy || 0), rand(26, 70), rand(0.8, o.size || 2.4), cols[(Math.random() * cols.length) | 0], Math.random() < 0.4 ? 'spark' : 'dot');
  }
}
function ringPuff(x, y, r, color) {
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * TAU;
    spawnP(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.cos(a) * rand(0.4, 1), Math.sin(a) * rand(0.4, 1), rand(16, 34), rand(1, 2), color, 'dot');
  }
}
function addShock(x, y, maxR, color) { S.shocks.push({ x, y, r: 8, maxR, color: color || '#ffd76e', pushed: new Set() }); }
function explosion(x, y, big) {
  burst(x, y, big ? 130 : 55, { speed: big ? 4.4 : 3, colors: ['#ffffff', '#ffd76e', '#ff9a3d', '#ff5f3c'], size: 3 });
  addShock(x, y, big ? 560 : 260, '#ffb066');
  spawnP(x, y, 0, 0, 10, big ? 44 : 22, 'rgba(255,220,170,.9)', 'flash');
  S.shake = Math.max(S.shake, big ? 13 : 6);
}

/* ---------------- Physics core ---------------- */
let _ax = null, _ay = null;
function computeAccels() {
  const bs = S.bodies, n = bs.length;
  if (!_ax || _ax.length < n) { _ax = new Float64Array(n + 64); _ay = new Float64Array(n + 64); }
  _ax.fill(0, 0, n); _ay.fill(0, 0, n);
  for (let i = 0; i < n; i++) {
    const bi = bs[i]; if (bi.dead) continue;
    let axi = 0, ayi = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const bj = bs[j]; if (bj.dead) continue;
      const dx = bj.x - bi.x, dy = bj.y - bi.y;
      const r2 = dx * dx + dy * dy + SOFT2;
      const inv = 1 / Math.sqrt(r2);
      const s = G * bj.mass * inv * inv * inv;
      axi += s * dx; ayi += s * dy;
    }
    _ax[i] = axi; _ay[i] = ayi;
  }
}
function stepTick() {
  S.tick++;
  const SUB = 3, dt = 1 / SUB;
  for (let s = 0; s < SUB; s++) {
    computeAccels();
    for (let i = 0; i < S.bodies.length; i++) {
      const b = S.bodies[i];
      if (b.dead || b.pinned) continue;
      if (S.grabbed && S.grabbed.body === b) continue;
      b.vx += _ax[i] * dt; b.vy += _ay[i] * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
    }
  }
  handleCollisions();
  updateOrbitTracking();
  // comet tails when close to a star
  for (const b of S.bodies) {
    if (b.dead || b.type !== 'comet') continue;
    const c = nearestMassive(b.x, b.y, b.id);
    if (c && c.dist < 300 && Math.random() < 0.7) {
      const sp = Math.hypot(b.vx, b.vy) || 1;
      spawnP(b.x - (b.vx / sp) * b.r, b.y - (b.vy / sp) * b.r, -b.vx * 0.15 + rand(-0.2, 0.2), -b.vy * 0.15 + rand(-0.2, 0.2), rand(18, 40), rand(1, 2.4), 'rgba(160,220,255,.9)', 'dot');
    }
    b.rot += b.spin;
  }
  for (const b of S.bodies) if (b.type === 'asteroid') b.rot += b.spin;
  // shockwave impulses
  for (const sh of S.shocks) {
    sh.r += 6.5;
    for (const b of S.bodies) {
      if (b.dead || b.pinned || sh.pushed.has(b.id)) continue;
      const dx = b.x - sh.x, dy = b.y - sh.y;
      const d = Math.hypot(dx, dy);
      if (Math.abs(d - sh.r) < 46 && d < sh.maxR) {
        const f = 2.1 * (1 - sh.r / sh.maxR);
        b.vx += (dx / (d || 1)) * f; b.vy += (dy / (d || 1)) * f;
        sh.pushed.add(b.id);
      }
    }
  }
  S.shocks = S.shocks.filter(sh => sh.r < sh.maxR);
  // gamma beams push + sparkle
  for (const bm of S.beams) {
    bm.life--;
    for (let i = 0; i < 3; i++) {
      const d = rand(30, 1250), a = bm.ang + rand(-0.1, 0.1);
      spawnP(bm.x + Math.cos(a) * d, bm.y + Math.sin(a) * d, Math.cos(a) * 3, Math.sin(a) * 3, rand(8, 20), rand(0.8, 2), 'rgba(170,240,255,.95)', 'spark');
    }
    for (const b of S.bodies) {
      if (b.dead || b.pinned) continue;
      const dx = b.x - bm.x, dy = b.y - bm.y;
      const d = Math.hypot(dx, dy);
      if (d > 1300 || d < 1) continue;
      let da = Math.atan2(dy, dx) - bm.ang;
      while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
      if (Math.abs(da) < 0.17) { const f = 0.004 * (1 - d / 1300); b.vx += Math.cos(bm.ang) * f * 16; b.vy += Math.sin(bm.ang) * f * 16; }
    }
  }
  S.beams = S.beams.filter(bm => bm.life > 0);
  if (S.bodies.some(b => b.dead)) {
    S.bodies = S.bodies.filter(b => !b.dead);
    if (S.selected && S.selected.dead) select(null);
  }
}

function handleCollisions() {
  const bs = S.bodies;
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i]; if (a.dead) continue;
    for (let j = i + 1; j < bs.length; j++) {
      const b = bs[j]; if (b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const aBH = a.type === 'blackhole', bBH = b.type === 'blackhole';
      if (aBH || bBH) {
        const bh = aBH ? a : b, o = aBH ? b : a;
        const rr = bh.horizon + o.r * 0.35;
        if (d2 < rr * rr) absorb(bh, o);
        continue;
      }
      const rr = a.r + b.r;
      if (d2 < rr * rr) collidePair(a, b);
    }
  }
}
function absorb(bh, o) {
  // spiral-in sparkles before it dies
  for (let i = 0; i < 10; i++) {
    const a = rand(0, TAU);
    spawnP(o.x + Math.cos(a) * o.r, o.y + Math.sin(a) * o.r, -o.vx * 0.3, -o.vy * 0.3, rand(14, 30), rand(1, 2), '#ffb066', 'dot');
  }
  const nm = bh.mass + o.mass * 0.9;
  bh.vx = (bh.vx * bh.mass + o.vx * o.mass) / nm;
  bh.vy = (bh.vy * bh.mass + o.vy * o.mass) / nm;
  bh.mass = nm;
  bh.r = bhRadius(nm); bh.horizon = bh.r;
  bh.jetT = 1;
  const wasStar = o.type === 'star';
  killBody(o, false);
  S.stats.devoured++;
  addScore(Math.round(o.mass * 0.15) + 5);
  AU.absorb();
  if (wasStar) { explosion(o.x, o.y, false); logEvent(bh.name + ' swallowed the star ' + o.name + '!', true); toast(bh.name + ' devoured a star!', 'amber'); }
  else if (o.mass >= 20) logEvent(bh.name + ' devoured ' + o.name);
}
function collidePair(a, b) {
  const aStar = a.type === 'star', bStar = b.type === 'star';
  if (aStar && bStar) return supernovaMerge(a, b);
  if (aStar || bStar) {
    const st = aStar ? a : b, o = aStar ? b : a;
    const ox = o.x, oy = o.y, oname = o.name, otype = o.type;
    explosion(ox, oy, otype === 'planet');
    AU.boom(false);
    st.mass += o.mass * (st.starClass === 'neutron' ? 0.9 : 0.35);
    if (st.starClass === 'neutron' && st.mass > 2400) {
      collapseToBH(st);
      logEvent(st.name + ' collapsed into a black hole!', true);
    } else {
      logEvent(st.name + ' vaporised ' + oname);
      if (otype === 'planet') { S.stats.merges++; addScore(10); }
    }
    killBody(o, false);
    return;
  }
  // body + body: merge, momentum conserved
  const big = a.mass >= b.mass ? a : b;
  const small = big === a ? b : a;
  const nm = big.mass + small.mass;
  big.vx = (big.vx * big.mass + small.vx * small.mass) / nm;
  big.vy = (big.vy * big.mass + small.vy * small.mass) / nm;
  big.x = (big.x * big.mass + small.x * small.mass) / nm;
  big.y = (big.y * big.mass + small.y * small.mass) / nm;
  big.mass = nm;
  if (big.type === 'planet') {
    big.r = planetRadius(nm);
    if (nm > 34 && !big.ring && Math.random() < 0.3) big.ring = true;
    renderSprite(big);
  }
  burst(small.x, small.y, 16, { speed: 2, colors: ['#ffffff', big.trailColor || '#ffd76e'] });
  ringPuff(big.x, big.y, big.r + 2, big.trailColor);
  AU.merge();
  S.stats.merges++;
  if (big.type === 'planet' && small.type === 'planet') S.stats.planetMerges++;
  addScore(small.type === 'planet' ? 15 : 5);
  logEvent(big.name + ' absorbed ' + small.name);
  killBody(small, false);
}
function supernovaMerge(a, b) {
  const m = a.mass + b.mass;
  const x = (a.x * a.mass + b.x * b.mass) / m, y = (a.y * a.mass + b.y * b.mass) / m;
  const vx = (a.vx * a.mass + b.vx * b.mass) / m, vy = (a.vy * a.mass + b.vy * b.mass) / m;
  explosion(x, y, true);
  AU.boom(true);
  S.shake = 16;
  killBody(a, false); killBody(b, false);
  const remnant = addBody(m > 2600
    ? { type: 'blackhole', x, y, vx, vy, mass: m * 0.55, name: a.name }
    : { type: 'star', x, y, vx, vy, mass: m * 0.72, starClass: 'neutron', name: a.name });
  if (remnant) remnant.starClass = remnant.type === 'star' ? 'neutron' : remnant.starClass;
  for (let i = 0; i < 7; i++) {
    const ang = rand(0, TAU), sp = rand(1, 2.2);
    addBody({ type: 'asteroid', x: x + Math.cos(ang) * 20, y: y + Math.sin(ang) * 20, vx: vx + Math.cos(ang) * sp, vy: vy + Math.sin(ang) * sp, mass: rand(0.5, 2) });
  }
  S.stats.supernovas++; S.stats.naturalSupernovas++;
  addScore(150);
  logEvent('SUPERNOVA — two stars became ' + (remnant ? remnant.name : 'a remnant') + '!', true);
  toast('Supernova! Stellar collision created a new remnant.', 'amber');
}
function collapseToBH(b) {
  b.type = 'blackhole'; b.starClass = null;
  b.r = bhRadius(b.mass); b.horizon = b.r;
  b.sprite = null; b.trailColor = '#ffb066'; b.jetT = 1;
  explosion(b.x, b.y, true);
  AU.boom(true);
}
function supernovaTransform(st, natural) {
  explosion(st.x, st.y, true);
  AU.boom(true);
  S.stats.supernovas++;
  if (natural) S.stats.naturalSupernovas++;
  addScore(120);
  if (st.mass > 2100 || Math.random() < 0.35) {
    st.mass *= 0.6;
    collapseToBH(st);
    logEvent(st.name + ' went supernova and collapsed into a black hole!', true);
    toast(st.name + ' supernova → black hole!', 'amber');
  } else {
    st.starClass = 'neutron';
    st.mass *= 0.72; st.r = STAR_CLASSES.neutron.r;
    renderSprite(st);
    logEvent(st.name + ' went supernova, leaving a neutron star!', true);
    toast(st.name + ' supernova → neutron star!', 'amber');
  }
  burst(st.x, st.y, 40, { speed: 3.5, colors: ['#ffffff', '#7ee7ff', '#ffd76e'] });
}

/* orbit tracking (missions, score, inspector) */
function wrapAngle(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
function orbitalInfo(b) {
  const c = nearestMassive(b.x, b.y, b.id);
  if (!c) return null;
  const cen = c.body;
  const rvx = b.vx - cen.vx, rvy = b.vy - cen.vy;
  const mu = G * cen.mass;
  const eps = (rvx * rvx + rvy * rvy) / 2 - mu / c.dist;
  let period = 0;
  if (eps < 0) { const aSemi = -mu / (2 * eps); period = TAU * Math.sqrt(aSemi * aSemi * aSemi / mu) / 60; }
  return { central: cen, dist: c.dist, bound: eps < 0, period, speed: Math.hypot(rvx, rvy) };
}
function updateOrbitTracking() {
  for (const b of S.bodies) {
    if (b.dead || b.type === 'blackhole') continue;
    const c = nearestMassive(b.x, b.y, b.id);
    if (!c) { b.prevAng = null; b.acc = 0; b.orbitRef = null; continue; }
    const cen = c.body;
    const ang = Math.atan2(b.y - cen.y, b.x - cen.x);
    if (b.prevAng !== null && b.orbitRef === cen.id) {
      b.acc += wrapAngle(ang - b.prevAng);
      if (Math.abs(b.acc) >= TAU) {
        const dir = Math.sign(b.acc);
        b.acc -= dir * TAU;
        S.stats.orbits++;
        if (b.type === 'star') S.stats.starOrbits++;
        if (S.missionState && (b.type === 'planet' || b.type === 'comet')) S.missionState.orbiters.add(b.id);
        addScore(b.type === 'star' ? 40 : 25);
        if (Math.random() < 0.4) logEvent(b.name + ' completed an orbit around ' + cen.name);
        ringPuff(b.x, b.y, b.r + 4, b.trailColor);
      }
    }
    b.prevAng = ang; b.orbitRef = cen.id;
  }
}

/* ---------------- Scenarios / universes ---------------- */
function clearWorld() {
  S.bodies = []; S.particles = []; S.shocks = []; S.beams = [];
  if (S.selected) select(null);
  S.follow = null; updateFollowBtn();
  S.drag = null; S.grabbed = null;
}
function spawnOrbit(central, dist, mass, ang, opts) {
  opts = opts || {};
  const x = central.x + Math.cos(ang) * dist, y = central.y + Math.sin(ang) * dist;
  const t = tangentVel(central.x, central.y, x, y, central.mass);
  const f = opts.factor || rand(0.98, 1.02);
  return addBody({
    type: opts.type || 'planet', x, y,
    vx: central.vx + t.vx * f, vy: central.vy + t.vy * f,
    mass, palette: opts.palette, radius: opts.radius, name: opts.name,
  });
}
const SCENARIOS = {
  solar() {
    const sun = addBody({ type: 'star', x: 0, y: 0, starClass: 'sun', pinned: true, name: 'Sol Prime' });
    spawnOrbit(sun, 100, 3, 0.6, { palette: PLANET_PALETTES[4] });
    const earth = spawnOrbit(sun, 158, 7, 2.2, { palette: PLANET_PALETTES[0] });
    if (earth) {
      const t = tangentVel(earth.x, earth.y, earth.x + 17, earth.y, Math.max(earth.mass, 1));
      addBody({ type: 'planet', x: earth.x + 17, y: earth.y, vx: earth.vx + t.vx, vy: earth.vy + t.vy, mass: 0.5, palette: PLANET_PALETTES[2], name: 'Luna' });
    }
    spawnOrbit(sun, 222, 4, 4.4, { palette: PLANET_PALETTES[1] });
    spawnOrbit(sun, 300, 13, 1.1, { palette: PLANET_PALETTES[3] });
    const giant = spawnOrbit(sun, 392, 55, 5.6, { palette: PLANET_PALETTES[7] });
    if (giant) giant.ring = true;
    spawnOrbit(sun, 492, 18, 3.3, { palette: PLANET_PALETTES[4] });
    for (let i = 0; i < 26; i++) {
      const a = rand(0, TAU), d = rand(330, 362);
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const t = tangentVel(0, 0, x, y, sun.mass);
      addBody({ type: 'asteroid', x, y, vx: t.vx, vy: t.vy, mass: rand(0.3, 1.1) });
    }
    return 'The Solar System — drag a planet with Shift held for a perfect orbit.';
  },
  bhSun() {
    const sun = addBody({ type: 'star', x: 0, y: 0, starClass: 'sun', pinned: true, name: 'Sol Prime' });
    const bhPos = { x: 330, y: 0 };
    const t = tangentVel(0, 0, bhPos.x, bhPos.y, sun.mass);
    addBody({ type: 'blackhole', x: bhPos.x, y: bhPos.y, vx: t.vx, vy: t.vy, mass: 420, name: 'The Starved Void' });
    spawnOrbit(sun, 120, 6, 1.2, { palette: PLANET_PALETTES[0] });
    spawnOrbit(sun, 185, 8, 3.9, { palette: PLANET_PALETTES[1] });
    spawnOrbit(sun, 255, 12, 5.1, { palette: PLANET_PALETTES[7] });
    return 'A black hole circles your sun, hungry. Feed it planets — but don\'t let it eat the star.';
  },
  binary() {
    const m1 = 1100, m2 = 750, d = 270;
    const rel = Math.sqrt(G * (m1 + m2) / d);
    const a = addBody({ type: 'star', x: -d * (m2 / (m1 + m2)), y: 0, vx: 0, vy: -rel * (m1 / (m1 + m2)), mass: m1, starClass: 'sun', name: 'Aurora Prime' });
    const b = addBody({ type: 'star', x: d * (m1 / (m1 + m2)), y: 0, vx: 0, vy: rel * (m2 / (m1 + m2)), mass: m2, starClass: 'red', name: 'Cinder Twin' });
    // circumbinary planet
    const px = 520, py = 0;
    const t = tangentVel(0, 0, px, py, m1 + m2);
    addBody({ type: 'planet', x: px, y: py, vx: t.vx, vy: t.vy, mass: 14, palette: PLANET_PALETTES[0], name: 'Two-Sun World' });
    return 'Two stars dance around their shared centre of mass, with a planet orbiting both.';
  },
  triple() {
    const defs = [
      { mass: 1200, starClass: 'sun', name: 'Alpha' },
      { mass: 1000, starClass: 'blue', name: 'Beta' },
      { mass: 700, starClass: 'red', name: 'Gamma' },
    ];
    defs.forEach((df, i) => {
      const a = (i / 3) * TAU + 0.5;
      const x = Math.cos(a) * 210, y = Math.sin(a) * 210;
      const tv = tangentVel(0, 0, x, y, 2900);
      addBody({ type: 'star', x, y, vx: tv.vx * 0.42, vy: tv.vy * 0.42, mass: df.mass, starClass: df.starClass, name: df.name });
    });
    return 'Three-body chaos: this system is mathematically doomed. How long until someone is ejected — or collides?';
  },
  accretion() {
    const bh = addBody({ type: 'blackhole', x: 0, y: 0, mass: 1000, pinned: true, name: 'Gargantua' });
    for (let i = 0; i < 64; i++) {
      const a = rand(0, TAU), d = rand(85, 330);
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const t = tangentVel(0, 0, x, y, bh.mass);
      const isPlanet = Math.random() < 0.22;
      addBody({ type: isPlanet ? 'planet' : 'asteroid', x, y, vx: t.vx * rand(0.92, 1.02), vy: t.vy * rand(0.92, 1.02), mass: isPlanet ? rand(4, 16) : rand(0.4, 1.6) });
    }
    return 'Gargantua feeds. Grab planets with the Move tool and throw them into the accretion disk.';
  },
  galaxy() {
    const mkCluster = (cx, cy, cvx, cvy, seedRot) => {
      const cen = addBody({ type: 'star', x: cx, y: cy, vx: cvx, vy: cvy, mass: 1700, starClass: 'sun' });
      for (let i = 0; i < 38; i++) {
        const a = rand(0, TAU), d = rand(26, 190);
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const tv = tangentVel(cx, cy, x, y, cen.mass * 2.2);
        const dir = seedRot ? -1 : 1;
        addBody({ type: Math.random() < 0.3 ? 'planet' : 'asteroid', x, y, vx: cvx + tv.vx * dir * 0.8, vy: cvy + tv.vy * dir * 0.8, mass: rand(0.5, 7) });
      }
    };
    mkCluster(-360, -60, 0.55, 0.12, 0);
    mkCluster(360, 60, -0.55, -0.12, 1);
    return 'Two galaxies on a collision course. Gravity will do the rest.';
  },
  nebula() {
    const star = addBody({ type: 'star', x: 0, y: 0, mass: 420, starClass: 'red', name: 'Proto Prime' });
    for (let i = 0; i < 46; i++) {
      const a = rand(0, TAU), d = rand(30, 300);
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const tv = tangentVel(0, 0, x, y, star.mass + 260);
      addBody({
        type: Math.random() < 0.45 ? 'planet' : 'asteroid', x, y,
        vx: tv.vx * rand(0.25, 0.55), vy: tv.vy * rand(0.25, 0.55),
        mass: rand(0.6, 12),
      });
    }
    return 'A collapsing nebula. Slow, dense, and full of future collisions.';
  },
  firstOrbit() {
    const sun = addBody({ type: 'star', x: 0, y: 0, starClass: 'sun', pinned: true, name: 'Sol Prime' });
    for (let i = 0; i < 16; i++) {
      const a = rand(0, TAU), d = rand(250, 285);
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      const t = tangentVel(0, 0, x, y, sun.mass);
      addBody({ type: 'asteroid', x, y, vx: t.vx, vy: t.vy, mass: rand(0.4, 1) });
    }
    return 'A lone star and a belt of rocks. The planets are up to you.';
  },
  keeper() {
    const sun = addBody({ type: 'star', x: 0, y: 0, starClass: 'sun', pinned: true, name: 'Sol Prime' });
    spawnOrbit(sun, 115, 4, 0.7, { palette: PLANET_PALETTES[1] });
    spawnOrbit(sun, 215, 10, 3.4, { palette: PLANET_PALETTES[3] });
    return 'Two worlds already turning. A third completes the family.';
  },
  bang() {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + rand(-0.3, 0.3);
      addBody({ type: 'star', x: Math.cos(a) * 60, y: Math.sin(a) * 60, vx: Math.cos(a) * rand(0.4, 0.9), vy: Math.sin(a) * rand(0.4, 0.9), starClass: ['sun', 'red', 'blue', 'red'][i] });
    }
    for (let i = 0; i < 70; i++) {
      const a = rand(0, TAU), d = rand(5, 60), sp = rand(0.5, 2.6);
      addBody({ type: Math.random() < 0.2 ? 'planet' : 'asteroid', x: Math.cos(a) * d, y: Math.sin(a) * d, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, mass: rand(0.4, 6) });
    }
    return 'In the beginning…';
  },
};
function loadScenario(key, opts) {
  opts = opts || {};
  clearWorld();
  S.currentScenario = key;
  const msg = SCENARIOS[key] ? SCENARIOS[key]() : '';
  document.querySelectorAll('.scnBtn').forEach(b => b.classList.toggle('active', b.dataset.scn === key));
  fitCamera();
  if (!opts.silent && msg) { toast(msg); logEvent('Universe loaded: ' + key); }
  genNebula();
  return msg;
}

/* ---------------- Camera ---------------- */
function screenToWorld(sx, sy) {
  const r = canvas.getBoundingClientRect();
  const x = sx - r.left, y = sy - r.top;
  return { x: (x - VW / 2) / S.cam.z + S.cam.x, y: (y - VH / 2) / S.cam.z + S.cam.y, sx: x, sy: y };
}
function worldToScreen(wx, wy) {
  return { x: VW / 2 + (wx - S.cam.x) * S.cam.z, y: VH / 2 + (wy - S.cam.y) * S.cam.z };
}
function centreOfMass() {
  let m = 0, x = 0, y = 0;
  for (const b of S.bodies) { if (b.dead) continue; x += b.x * b.mass; y += b.y * b.mass; m += b.mass; }
  return m ? { x: x / m, y: y / m } : { x: 0, y: 0 };
}
function fitCamera() {
  const bs = S.bodies.filter(b => !b.dead);
  S.follow = null; updateFollowBtn();
  if (!bs.length) { S.cam.x = 0; S.cam.y = 0; S.cam.z = 1; return; }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of bs) {
    minX = Math.min(minX, b.x - b.r); maxX = Math.max(maxX, b.x + b.r);
    minY = Math.min(minY, b.y - b.r); maxY = Math.max(maxY, b.y + b.r);
  }
  const bw = Math.max(120, maxX - minX), bh = Math.max(120, maxY - minY);
  const pad = 1.25;
  S.cam.z = clamp(Math.min(VW / (bw * pad), VH / (bh * pad)), 0.08, 1.8);
  S.cam.x = (minX + maxX) / 2; S.cam.y = (minY + maxY) / 2;
}

/* ---------------- Orbit prediction ---------------- */
function predictPath(x, y, vx, vy, testR) {
  const pts = []; let hit = null;
  let px = x, py = y, pvx = vx, pvy = vy;
  const dt = 0.85, steps = 520;
  const bodies = S.bodies.filter(b => !b.dead);
  for (let s = 0; s < steps; s++) {
    let ax = 0, ay = 0;
    for (const b of bodies) {
      const dx = b.x - px, dy = b.y - py;
      const r2 = dx * dx + dy * dy + SOFT2;
      const inv = 1 / Math.sqrt(r2);
      const sc = G * b.mass * inv * inv * inv;
      ax += sc * dx; ay += sc * dy;
      const rr = (b.type === 'blackhole' ? b.horizon : b.r) + testR * 0.6;
      if (!hit && dx * dx + dy * dy < rr * rr) hit = { x: px, y: py };
    }
    pvx += ax * dt; pvy += ay * dt;
    px += pvx * dt; py += pvy * dt;
    if (s % 3 === 0) pts.push([px, py]);
    if (hit || px * px + py * py > 9e7) break;
  }
  return { pts, hit };
}

/* ---------------- Canvas & background ---------------- */
const canvas = $('#game');
const ctx = canvas.getContext('2d');
let VW = 800, VH = 600, DPR = 1;
let nebulaCanvas = null, bgGrad = null, bgStars = [];

function genNebula() {
  const c = document.createElement('canvas');
  c.width = Math.max(2, VW); c.height = Math.max(2, VH);
  const x = c.getContext('2d');
  const hues = ['103,232,249', '167,139,250', '255,176,102', '94,234,160', '255,122,122'];
  for (let i = 0; i < 16; i++) {
    const bx = rand(0, VW), by = rand(0, VH), br = rand(120, 440);
    const col = hues[(Math.random() * hues.length) | 0];
    const g = x.createRadialGradient(bx, by, 0, bx, by, br);
    g.addColorStop(0, `rgba(${col},${rand(0.04, 0.1)})`);
    g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g;
    x.fillRect(bx - br, by - br, br * 2, br * 2);
  }
  nebulaCanvas = c;
}
function genStars() {
  bgStars = [];
  const TW = 2400, TH = 1600;
  for (let i = 0; i < 210; i++) {
    bgStars.push({ x: rand(0, TW), y: rand(0, TH), s: rand(0.5, 1.9), par: Math.random() < 0.6 ? 0.12 : 0.3, tw: rand(0.5, 2.4), ph: rand(0, TAU) });
  }
}
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = Math.round(VW * DPR); canvas.height = Math.round(VH * DPR);
  bgGrad = ctx.createLinearGradient(0, 0, 0, VH);
  bgGrad.addColorStop(0, '#070b18'); bgGrad.addColorStop(0.5, '#05070f'); bgGrad.addColorStop(1, '#090a16');
  genNebula();
}
window.addEventListener('resize', resize);

/* ---------------- Drawing ---------------- */
function drawBody(b) {
  ctx.save();
  ctx.translate(b.x, b.y);
  if (b.type === 'blackhole') { drawBlackHole(b); ctx.restore(); return; }
  if (b.type === 'comet') {
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0.05) {
      const a = Math.atan2(b.vy, b.vx);
      ctx.save(); ctx.rotate(a);
      const len = clamp(160 - (nearestMassive(b.x, b.y, b.id)?.dist || 160), 30, 140);
      const g = ctx.createLinearGradient(-b.r, 0, -len, 0);
      g.addColorStop(0, 'rgba(170,225,255,.5)'); g.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-b.r, -b.r * 0.8); ctx.lineTo(-len, 0); ctx.lineTo(-b.r, b.r * 0.8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  if (b.ring && b.type === 'planet') {
    ctx.save(); ctx.rotate(-0.35);
    ctx.strokeStyle = hexA(b.palette.light, 0.4);
    ctx.lineWidth = Math.max(1, b.r * 0.32);
    ctx.beginPath(); ctx.ellipse(0, 0, b.r * 1.95, b.r * 0.62, 0, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  ctx.save(); ctx.rotate(b.rot);
  if (b.sprite) ctx.drawImage(b.sprite, -b.spriteSize / 2, -b.spriteSize / 2, b.spriteSize, b.spriteSize);
  ctx.restore();
  if (b.ring && b.type === 'planet') {
    ctx.save(); ctx.rotate(-0.35);
    ctx.strokeStyle = hexA(b.palette.light, 0.75);
    ctx.lineWidth = Math.max(1, b.r * 0.32);
    ctx.beginPath(); ctx.ellipse(0, 0, b.r * 1.95, b.r * 0.62, 0, 0, Math.PI); ctx.stroke();
    ctx.restore();
  }
  if (b.type === 'star' && b.starClass === 'neutron') {
    const pr = (S.tick * 0.35 + b.seed) % (b.r * 3.2);
    ctx.strokeStyle = `rgba(140,230,255,${0.5 * (1 - pr / (b.r * 3.2))})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, b.r + pr, 0, TAU); ctx.stroke();
  }
  ctx.restore();
}
function drawBlackHole(b) {
  const R = b.r;
  const t = S.tick * 0.02;
  // relativistic jets (fire when recently fed)
  if (b.jetT > 0.02) {
    ctx.save();
    ctx.rotate(-0.5 + Math.sin(t * 3) * 0.05);
    const jl = R * 7 * b.jetT;
    for (const sgn of [1, -1]) {
      const g = ctx.createLinearGradient(0, 0, 0, sgn * jl);
      g.addColorStop(0, `rgba(170,240,255,${0.5 * b.jetT})`); g.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-R * 0.5, 0); ctx.lineTo(R * 0.5, 0); ctx.lineTo(R * 0.12, sgn * jl); ctx.lineTo(-R * 0.12, sgn * jl); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // accretion disk (back half + full glow)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.rotate(-0.32); ctx.scale(1, 0.38);
  const diskR = R * 2.8;
  for (let i = 0; i < 5; i++) {
    const rr = diskR * (0.55 + i * 0.13);
    ctx.strokeStyle = i % 2 ? 'rgba(255,150,70,.5)' : 'rgba(255,220,160,.55)';
    ctx.lineWidth = R * 0.24;
    ctx.setLineDash([R * 1.5, R * 0.8]);
    ctx.lineDashOffset = -S.tick * (0.5 + i * 0.12);
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, TAU); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
  // photon ring
  ctx.save();
  ctx.shadowColor = '#ff9a3d'; ctx.shadowBlur = 18;
  ctx.strokeStyle = '#ffd9a0';
  ctx.lineWidth = Math.max(1.5, R * 0.13);
  ctx.beginPath(); ctx.arc(0, 0, R * 1.16, 0, TAU); ctx.stroke();
  ctx.restore();
  // event shadow
  const g = ctx.createRadialGradient(0, 0, R * 0.4, 0, 0, R);
  g.addColorStop(0, '#000000'); g.addColorStop(0.85, '#000000'); g.addColorStop(1, 'rgba(0,0,0,.92)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.99, 0, TAU); ctx.fill();
  // bright front arc of disk
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.rotate(-0.32); ctx.scale(1, 0.38);
  ctx.strokeStyle = 'rgba(255,205,140,.85)';
  ctx.lineWidth = R * 0.3;
  ctx.setLineDash([R * 1.5, R * 0.8]);
  ctx.lineDashOffset = -S.tick * 0.55;
  ctx.beginPath(); ctx.arc(0, 0, diskR * 0.82, 0, Math.PI); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function draw(dtMs) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, VW, VH);
  if (nebulaCanvas) {
    const ox = ((-S.cam.x * 0.05) % VW + VW) % VW - VW;
    const oy = ((-S.cam.y * 0.05) % VH + VH) % VH - VH;
    ctx.globalAlpha = 0.9;
    for (let ix = ox; ix < VW; ix += VW) for (let iy = oy; iy < VH; iy += VH) ctx.drawImage(nebulaCanvas, ix, iy);
    ctx.globalAlpha = 1;
  }
  // parallax starfield
  const now = performance.now() / 1000;
  for (const st of bgStars) {
    let sx = (st.x - S.cam.x * st.par * S.cam.z) % (VW + 40); if (sx < 0) sx += VW + 40;
    let sy = (st.y - S.cam.y * st.par * S.cam.z) % (VH + 40); if (sy < 0) sy += VH + 40;
    const a = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(now * st.tw + st.ph));
    ctx.fillStyle = `rgba(220,235,255,${a * (st.par > 0.2 ? 1 : 0.65)})`;
    ctx.fillRect(sx - 20, sy - 20, st.s, st.s);
  }

  ctx.save();
  ctx.translate(VW / 2, VH / 2);
  if (S.shake > 0.15) ctx.translate(rand(-S.shake, S.shake), rand(-S.shake, S.shake));
  ctx.scale(S.cam.z, S.cam.z);
  ctx.translate(-S.cam.x, -S.cam.y);

  // trails
  if (S.showTrails && S.trailLen > 0) {
    ctx.lineWidth = clamp(1.4 / S.cam.z, 0.6, 3);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const b of S.bodies) {
      if (b.dead || b.trail.length < 2) continue;
      ctx.strokeStyle = hexA2(b.trailColor, 0.5);
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (let i = 1; i < b.trail.length; i++) ctx.lineTo(b.trail[i].x, b.trail[i].y);
      ctx.stroke();
    }
  }

  // shockwaves
  for (const sh of S.shocks) {
    const a = 1 - sh.r / sh.maxR;
    ctx.strokeStyle = hexA2(sh.color, 0.55 * a);
    ctx.lineWidth = 3 * a + 0.5;
    ctx.beginPath(); ctx.arc(sh.x, sh.y, sh.r, 0, TAU); ctx.stroke();
  }

  // bodies
  for (const b of S.bodies) if (!b.dead) drawBody(b);

  // particles (additive)
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const f = clamp(dtMs / 16.7, 0.1, 3);
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= f;
    if (p.life <= 0) { S.particles.splice(i, 1); continue; }
    p.x += p.vx * f; p.y += p.vy * f;
    p.vx *= 0.985; p.vy *= 0.985;
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    if (p.kind === 'spark') {
      ctx.lineWidth = Math.max(0.6, p.size * 0.55);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke();
    } else if (p.kind === 'flash') {
      const rr = p.size * (1.6 - a * 0.6);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rr);
      g.addColorStop(0, p.color); g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, TAU); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // gamma beams
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const bm of S.beams) {
    const a = clamp(bm.life / 50, 0, 1) * (0.75 + Math.random() * 0.25);
    const len = 1300, w = 0.085;
    ctx.fillStyle = `rgba(140,230,255,${0.16 * a})`;
    ctx.beginPath();
    ctx.moveTo(bm.x, bm.y);
    ctx.lineTo(bm.x + Math.cos(bm.ang - w) * len, bm.y + Math.sin(bm.ang - w) * len);
    ctx.lineTo(bm.x + Math.cos(bm.ang + w) * len, bm.y + Math.sin(bm.ang + w) * len);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(220,250,255,${0.7 * a})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(bm.x, bm.y); ctx.lineTo(bm.x + Math.cos(bm.ang) * len, bm.y + Math.sin(bm.ang) * len); ctx.stroke();
  }
  ctx.restore();

  // selection ring
  if (S.selected && !S.selected.dead) {
    const b = S.selected;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(S.tick * 0.02);
    ctx.strokeStyle = 'rgba(103,232,249,.95)';
    ctx.lineWidth = 1.6 / S.cam.z;
    ctx.setLineDash([8 / S.cam.z, 6 / S.cam.z]);
    ctx.beginPath(); ctx.arc(0, 0, b.r + 8 / S.cam.z, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  // placement drag ghost + prediction
  if (S.drag && S.drag.ghost) {
    const d = S.drag;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.translate(d.cur.x, d.cur.y);
    if (d.ghost.sprite) {
      ctx.drawImage(d.ghost.sprite, -d.ghost.spriteSize / 2, -d.ghost.spriteSize / 2, d.ghost.spriteSize, d.ghost.spriteSize);
    } else {
      drawBlackHoleGhost(d.ghost.r);
    }
    ctx.restore();
    // velocity arrow
    const vx = d.vel.vx, vy = d.vel.vy;
    const sp = Math.hypot(vx, vy);
    if (sp > 0.03) {
      const ex = d.cur.x + vx * 42, ey = d.cur.y + vy * 42;
      ctx.strokeStyle = 'rgba(103,232,249,.95)';
      ctx.lineWidth = 2 / S.cam.z;
      ctx.beginPath(); ctx.moveTo(d.cur.x, d.cur.y); ctx.lineTo(ex, ey); ctx.stroke();
      const a = Math.atan2(ey - d.cur.y, ex - d.cur.x);
      ctx.fillStyle = 'rgba(103,232,249,.95)';
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - Math.cos(a - 0.45) * 12 / S.cam.z, ey - Math.sin(a - 0.45) * 12 / S.cam.z);
      ctx.lineTo(ex - Math.cos(a + 0.45) * 12 / S.cam.z, ey - Math.sin(a + 0.45) * 12 / S.cam.z);
      ctx.closePath(); ctx.fill();
    }
    if (d.path && d.path.pts.length > 1) {
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(103,232,249,.16)'; ctx.lineWidth = 3.4 / S.cam.z;
      ctx.beginPath();
      d.path.pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.stroke();
      ctx.strokeStyle = 'rgba(103,232,249,.8)'; ctx.lineWidth = 1.3 / S.cam.z;
      ctx.beginPath();
      d.path.pts.forEach((p, i) => { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.stroke();
      if (d.path.hit) {
        const hx = d.path.hit.x - 7 / S.cam.z, hy = d.path.hit.y - 7 / S.cam.z, hw = 14 / S.cam.z;
        ctx.strokeStyle = 'rgba(255,110,110,.95)'; ctx.lineWidth = 2 / S.cam.z;
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + hw, hy + hw); ctx.moveTo(hx + hw, hy); ctx.lineTo(hx, hy + hw); ctx.stroke();
      }
      ctx.restore();
    }
  }
  ctx.restore();

  // vignette
  const vg = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.42, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);

  // drag speed label (screen space)
  if (S.drag && S.drag.label) {
    const sp = Math.hypot(S.drag.vel.vx, S.drag.vel.vy);
    const txt = 'v ≈ ' + (sp * 12).toFixed(1) + ' km/s' + (S.drag.auto ? '  · auto-orbit' : '');
    ctx.font = '600 12px JetBrains Mono, monospace';
    const w = ctx.measureText(txt).width + 16;
    const lx = clamp(S.drag.label.x + 16, 8, VW - w - 8), ly = clamp(S.drag.label.y - 34, 66, VH - 40);
    ctx.fillStyle = 'rgba(8,12,24,.85)';
    ctx.strokeStyle = 'rgba(103,232,249,.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(lx, ly, w, 24, 8); else ctx.rect(lx, ly, w, 24); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#a5f3fc';
    ctx.fillText(txt, lx + 8, ly + 16);
  }
}
function drawBlackHoleGhost(r) {
  ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, TAU); ctx.stroke();
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  ctx.save(); ctx.rotate(-0.32); ctx.scale(1, 0.38);
  ctx.strokeStyle = 'rgba(255,180,100,.9)'; ctx.lineWidth = Math.max(1.5, r * 0.3);
  ctx.beginPath(); ctx.arc(0, 0, r * 2.1, 0, TAU); ctx.stroke();
  ctx.restore();
}
function hexA2(color, a) {
  if (color.startsWith('rgba')) return color.replace(/[\d.]+\)$/, a + ')');
  if (color.startsWith('#')) return hexA(color, a);
  return color;
}

/* ---------------- Main loop ---------------- */
let lastT = performance.now(), acc = 0, hudTimer = 0, energyTimer = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dtMs = clamp(ts - lastT, 0, 100);
  lastT = ts;
  if (dtMs > 0) S.fps += ((1000 / Math.max(dtMs, 1)) - S.fps) * 0.06;

  if (!S.paused) {
    acc += (dtMs / 1000) * 60 * speed();
    let steps = 0;
    while (acc >= 1 && steps < 12) { stepTick(); acc--; steps++; }
    if (steps >= 12) acc = 0;
    if (steps > 0) {
      for (const b of S.bodies) {
        b.trail.push({ x: b.x, y: b.y });
        while (b.trail.length > S.trailLen) b.trail.shift();
      }
    }
  }
  // camera follow
  if (S.follow) {
    let tx = null, ty = null;
    if (S.follow === 'com') { const c = centreOfMass(); tx = c.x; ty = c.y; }
    else if (!S.follow.dead) { tx = S.follow.x; ty = S.follow.y; }
    else { S.follow = null; updateFollowBtn(); }
    if (tx !== null) { S.cam.x += (tx - S.cam.x) * 0.22; S.cam.y += (ty - S.cam.y) * 0.22; }
  }
  S.shake *= 0.88;
  for (const b of S.bodies) if (b.type === 'blackhole' && b.jetT > 0) b.jetT = Math.max(0, b.jetT - dtMs / 1600);

  // live prediction recompute
  if (S.drag && S.drag.dirty) { computeDragPath(); S.drag.dirty = false; }

  draw(dtMs);

  hudTimer += dtMs; energyTimer += dtMs;
  if (hudTimer > 140) { hudTimer = 0; updateHUD(); }
  if (energyTimer > 450) { energyTimer = 0; updateLab(); }
  if (S.mode === 'challenge') updateMissionCard();
  if (S.selected && !S.selected.dead && hudTimer === 0) updateInspector();
}
function updateHUD() {
  $('#hudBodies').textContent = S.bodies.length + ' bodies';
  $('#hudTime').textContent = 'T+ ' + fmtTime(S.tick);
  $('#hudFps').textContent = Math.round(S.fps) + ' fps';
  $('#stBodies').textContent = S.bodies.length;
}
function computeEnergy() {
  let ke = 0, pe = 0;
  const bs = S.bodies;
  for (const b of bs) if (!b.pinned) ke += 0.5 * b.mass * (b.vx * b.vx + b.vy * b.vy);
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const dx = bs[j].x - bs[i].x, dy = bs[j].y - bs[i].y;
    pe -= G * bs[i].mass * bs[j].mass / Math.sqrt(dx * dx + dy * dy + SOFT2);
  }
  return { ke, pe };
}
function updateLab() {
  const e = computeEnergy();
  $('#stKE').textContent = fmtNum(e.ke);
  $('#stPE').textContent = fmtNum(e.pe);
  $('#stE').textContent = fmtNum(e.ke + e.pe);
  $('#stBodies').textContent = S.bodies.length;
}

/* ---------------- Toasts & log ---------------- */
function toast(msg, cls) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (cls ? ' ' + cls : '');
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 3600);
}
function logEvent(msg, big) {
  const log = $('#eventLog');
  const el = document.createElement('div');
  el.className = 'logItem' + (big ? ' big' : '');
  el.textContent = 'T+' + fmtTime(S.tick) + '  ' + msg;
  log.prepend(el);
  while (log.children.length > 26) log.lastChild.remove();
}

/* ---------------- Selection & inspector ---------------- */
function select(b) {
  S.selected = b;
  const ins = $('#inspector');
  if (!b) { ins.classList.add('hidden'); return; }
  ins.classList.remove('hidden');
  $('#inspName').textContent = b.name;
  const labels = { planet: 'Planet', star: 'Star', blackhole: 'Black hole', asteroid: 'Asteroid', comet: 'Comet' };
  let typeTxt = labels[b.type] || b.type;
  if (b.type === 'star' && b.starClass) typeTxt += ' · ' + STAR_CLASSES[b.starClass].label;
  $('#inspType').textContent = typeTxt;
  $('#inspDot').style.background = b.type === 'blackhole' ? '#ffb066' : (b.trailColor || '#67e8f9');
  $('#inspDot').style.boxShadow = '0 0 10px ' + (b.trailColor || '#67e8f9');
  updateInspector();
}
function updateInspector() {
  const b = S.selected;
  if (!b || b.dead) return;
  $('#inspMass').textContent = fmtNum(b.mass);
  $('#inspSpeed').textContent = (Math.hypot(b.vx, b.vy) * 12).toFixed(1) + ' km/s';
  const info = orbitalInfo(b);
  if (info && b.type !== 'blackhole') {
    $('#inspCentral').textContent = info.central.name;
    $('#inspDist').textContent = Math.round(info.dist) + ' units';
    $('#inspOrbit').textContent = info.bound ? ('Bound · P≈' + (info.period < 120 ? info.period.toFixed(0) + 's' : (info.period / 60).toFixed(1) + 'm')) : 'Escaping';
    $('#inspOrbit').style.color = info.bound ? 'var(--green)' : 'var(--amber)';
  } else {
    $('#inspCentral').textContent = '—';
    $('#inspDist').textContent = '—';
    $('#inspOrbit').textContent = b.type === 'blackhole' ? 'Devours on contact' : 'Free drift';
    $('#inspOrbit').style.color = '';
  }
  $('#inspPin').textContent = b.pinned ? 'Unpin' : 'Pin in place';
  $('#inspPin').classList.toggle('on', !!b.pinned);
  $('#inspFollow').classList.toggle('on', S.follow === b);
}
function bodyAtScreen(sx, sy) {
  const w = screenToWorld(sx, sy);
  let best = null, bd = Infinity;
  for (const b of S.bodies) {
    if (b.dead) continue;
    const s = worldToScreen(b.x, b.y);
    const d = Math.hypot(s.x - w.sx, s.y - w.sy);
    const thresh = Math.max(b.r * S.cam.z + 12, 20);
    if (d < thresh && d < bd) { bd = d; best = b; }
  }
  return best;
}

/* ---------------- Placement drag ---------------- */
function dragVelocity(d) {
  if (d.auto) {
    const c = nearestMassive(d.cur.x, d.cur.y);
    if (c) {
      const t = tangentVel(c.body.x, c.body.y, d.cur.x, d.cur.y, c.body.mass);
      return { vx: c.body.vx + t.vx, vy: c.body.vy + t.vy, auto: true };
    }
    return { vx: 0, vy: 0, auto: true };
  }
  let vx = (d.cur.x - d.start.x) * VEL_SCALE;
  let vy = (d.cur.y - d.start.y) * VEL_SCALE;
  const sp = Math.hypot(vx, vy);
  if (sp > 6.5) { vx *= 6.5 / sp; vy *= 6.5 / sp; }
  return { vx, vy, auto: false };
}
function makeGhost(tool, x, y) {
  if (tool === 'planet') return makeBody({ type: 'planet', x, y, mass: S.mass });
  if (tool === 'star') return makeBody({ type: 'star', x, y, starClass: S.starClass });
  if (tool === 'blackhole') return makeBody({ type: 'blackhole', x, y, mass: S.mass });
  const isComet = Math.random() < 0.3;
  return makeBody({ type: isComet ? 'comet' : 'asteroid', x, y, mass: S.mass / 10 });
}
function computeDragPath() {
  const d = S.drag; if (!d) return;
  d.vel = dragVelocity(d);
  const gr = d.ghost ? d.ghost.r : 5;
  d.path = predictPath(d.cur.x, d.cur.y, d.vel.vx, d.vel.vy, gr);
  const s = worldToScreen(d.cur.x, d.cur.y);
  d.label = { x: s.x, y: s.y };
}
function finishDrag() {
  const d = S.drag; if (!d) return;
  S.drag = null;
  const v = dragVelocity(d);
  let b = null;
  if (d.tool === 'planet') b = addBody({ type: 'planet', x: d.cur.x, y: d.cur.y, vx: v.vx, vy: v.vy, mass: S.mass });
  else if (d.tool === 'star') b = addBody({ type: 'star', x: d.cur.x, y: d.cur.y, vx: v.vx, vy: v.vy, starClass: S.starClass });
  else if (d.tool === 'blackhole') b = addBody({ type: 'blackhole', x: d.cur.x, y: d.cur.y, vx: v.vx, vy: v.vy, mass: S.mass });
  else {
    const isComet = Math.random() < 0.3;
    b = addBody({ type: isComet ? 'comet' : 'asteroid', x: d.cur.x, y: d.cur.y, vx: v.vx, vy: v.vy, mass: S.mass / 10 });
    if (b && isComet) logEvent('Comet ' + b.name + ' inbound');
  }
  if (b) {
    AU.place();
    ringPuff(b.x, b.y, b.r + 3, b.trailColor);
    addScore(2);
    if (b.type === 'star') logEvent(b.name + ' ignited (' + STAR_CLASSES[b.starClass].label + ')', true);
    if (b.type === 'blackhole') { logEvent(b.name + ' opened — mass ' + fmtNum(b.mass), true); toast(b.name + ' is here. Feed it… carefully.', 'amber'); }
    select(b);
    if (S.mode === 'challenge' && S.missionState && !S.missionState.hintShown && (b.type === 'planet')) {
      S.missionState.hintShown = true;
      if (S.missionIdx === 0) toast('Tip: hold Shift while dragging for a perfect circular orbit.', 'amber');
    }
  }
}

/* ---------------- Pointer input (mouse + touch + pinch) ---------------- */
function setTool(t) {
  S.tool = t;
  document.querySelectorAll('.tool').forEach(el => el.classList.toggle('active', el.dataset.tool === t));
  const row = $('#starClassRow');
  row.classList.toggle('hidden', t !== 'star');
  updateMassUI();
  canvas.style.cursor = t === 'move' ? 'grab' : t === 'erase' ? 'not-allowed' : 'crosshair';
  const hints = {
    move: '<b>Move</b> — drag empty space to pan · grab a body to throw it · click to inspect',
    planet: '<b>Planet</b> — drag to set velocity · hold <b>Shift</b> for auto-orbit',
    star: '<b>Star</b> — pick a class on the right · neutron stars are tiny but mighty',
    blackhole: '<b>Black hole</b> — drag to launch it into orbit · it devours whatever crosses its horizon',
    debris: '<b>Debris</b> — asteroids &amp; comets · great black-hole food',
    erase: '<b>Erase</b> — click a body to remove it',
  };
  $('#hintBar').innerHTML = hints[t] || '';
}
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  AU.init();
  canvas.setPointerCapture(e.pointerId);
  S.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.pointers.size === 2) {
    // start pinch, cancel any in-progress drag
    S.drag = null; S.grabbed = null; S.pan = null;
    const p = [...S.pointers.values()];
    S.pinch = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), mx: (p[0].x + p[1].x) / 2, my: (p[0].y + p[1].y) / 2 };
    return;
  }
  const w = screenToWorld(e.clientX, e.clientY);
  const wantPan = e.button === 1 || e.button === 2 || S.spaceHeld || S.tool === 'move';
  if (wantPan) {
    const hit = (S.tool === 'move' && e.button === 0) ? bodyAtScreen(e.clientX, e.clientY) : null;
    if (hit) {
      select(hit);
      S.grabbed = { body: hit, last: { x: e.clientX, y: e.clientY, t: performance.now() }, vx: 0, vy: 0, wasPinned: hit.pinned, moved: false };
      hit.pinned = true;
    } else {
      S.pan = { x: e.clientX, y: e.clientY };
      canvas.style.cursor = 'grabbing';
      if (e.button === 0 && S.tool === 'move') select(null);
    }
    return;
  }
  if (S.tool === 'erase') {
    const hit = bodyAtScreen(e.clientX, e.clientY);
    if (hit) { if (hit.type === 'blackhole' || hit.type === 'star') logEvent(hit.name + ' erased'); killBody(hit, true); AU.boom(false); }
    return;
  }
  if (['planet', 'star', 'blackhole', 'debris'].includes(S.tool)) {
    const ghost = makeGhost(S.tool, w.x, w.y);
    S.drag = {
      tool: S.tool, start: { x: w.x, y: w.y }, cur: { x: w.x, y: w.y },
      ghost, vel: { vx: 0, vy: 0 }, auto: S.autoOrbit || S.shiftHeld, path: null, dirty: true, label: null,
    };
    canvas.style.cursor = 'grabbing';
  }
});
canvas.addEventListener('pointermove', e => {
  if (S.pointers.has(e.pointerId)) S.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.pointers.size === 2 && S.pinch) {
    const p = [...S.pointers.values()];
    const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
    const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
    if (S.pinch.d > 0) zoomAt(mx, my, d / S.pinch.d);
    S.cam.x -= (mx - S.pinch.mx) / S.cam.z;
    S.cam.y -= (my - S.pinch.my) / S.cam.z;
    S.pinch = { d, mx, my };
    S.follow = null; updateFollowBtn();
    return;
  }
  if (S.pan) {
    S.cam.x -= (e.clientX - S.pan.x) / S.cam.z;
    S.cam.y -= (e.clientY - S.pan.y) / S.cam.z;
    S.pan = { x: e.clientX, y: e.clientY };
    S.follow = null; updateFollowBtn();
    return;
  }
  if (S.grabbed) {
    const w = screenToWorld(e.clientX, e.clientY);
    const g = S.grabbed;
    const now = performance.now();
    const dt = Math.max(1, now - g.last.t);
    const nw = screenToWorld(g.last.x, g.last.y);
    g.vx = (w.x - nw.x) / dt * 16.7;
    g.vy = (w.y - nw.y) / dt * 16.7;
    g.body.x = w.x; g.body.y = w.y;
    g.body.trail.length = 0;
    g.last = { x: e.clientX, y: e.clientY, t: now };
    g.moved = true;
    return;
  }
  if (S.drag) {
    const w = screenToWorld(e.clientX, e.clientY);
    const d = S.drag;
    d.cur = { x: w.x, y: w.y };
    d.auto = S.autoOrbit || S.shiftHeld;
    if (d.ghost) { d.ghost.x = w.x; d.ghost.y = w.y; }
    d.dirty = true;
    return;
  }
  if (S.tool === 'erase' && e.buttons) {
    const hit = bodyAtScreen(e.clientX, e.clientY);
    if (hit) killBody(hit, true);
  }
});
function endPointer(e) {
  S.pointers.delete(e.pointerId);
  if (S.pointers.size < 2) S.pinch = null;
  if (S.grabbed) {
    const g = S.grabbed;
    const b = g.body;
    if (!b.dead) {
      b.pinned = g.wasPinned;
      if (g.moved) {
        const sp = Math.hypot(g.vx, g.vy);
        const cl = sp > 7 ? 7 / sp : 1;
        b.vx = g.vx * cl; b.vy = g.vy * cl;
        logEvent(b.name + ' thrown at ' + (Math.hypot(b.vx, b.vy) * 12).toFixed(1) + ' km/s');
      }
    }
    S.grabbed = null;
  }
  if (S.drag) finishDrag();
  S.pan = null;
  canvas.style.cursor = S.tool === 'move' ? 'grab' : S.tool === 'erase' ? 'not-allowed' : 'crosshair';
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
function zoomAt(clientX, clientY, factor) {
  const before = screenToWorld(clientX, clientY);
  S.cam.z = clamp(S.cam.z * factor, 0.06, 6);
  const after = screenToWorld(clientX, clientY);
  S.cam.x += before.x - after.x;
  S.cam.y += before.y - after.y;
}
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0012));
  S.follow = null; updateFollowBtn();
}, { passive: false });
canvas.addEventListener('dblclick', () => fitCamera());

/* ---------------- Keyboard ---------------- */
window.addEventListener('keydown', e => {
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { if (e.key !== 'Escape') return; }
  if (e.key === ' ' || e.code === 'Space') { S.spaceHeld = true; if (!e.repeat && tag !== 'INPUT') { e.preventDefault(); togglePause(); } }
  else if (e.key === 'Shift') S.shiftHeld = true;
  else if (e.key === '1') setTool('planet');
  else if (e.key === '2') setTool('star');
  else if (e.key === '3') setTool('blackhole');
  else if (e.key === '4') setTool('debris');
  else if (e.key === '5') setTool('erase');
  else if (e.key.toLowerCase() === 'v') setTool('move');
  else if (e.key === '+' || e.key === '=') setSpeedIdx(S.speedIdx + 1);
  else if (e.key === '-' || e.key === '_') setSpeedIdx(S.speedIdx - 1);
  else if (e.key === '0') fitCamera();
  else if (e.key.toLowerCase() === 'c') { for (const b of S.bodies) b.trail.length = 0; toast('Trails cleared'); }
  else if (e.key.toLowerCase() === 'f') cycleFollow();
  else if (e.key.toLowerCase() === 'm') toggleSound();
  else if (e.key.toLowerCase() === 'h') toggleHelp();
  else if (e.key.toLowerCase() === 'r') { if (S.mode === 'challenge') loadMission(S.missionIdx); else loadScenario(S.currentScenario); }
  else if (e.key === 'Tab') { e.preventDefault(); cycleSelect(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (S.selected) { logEvent(S.selected.name + ' removed'); killBody(S.selected, true); }
  }
  else if (e.key === 'Escape') {
    S.drag = null;
    if (!$('#helpModal').classList.contains('hidden')) toggleHelp(false);
    else select(null);
  }
  else if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    const step = 70 / S.cam.z;
    if (e.key === 'ArrowLeft') S.cam.x -= step;
    if (e.key === 'ArrowRight') S.cam.x += step;
    if (e.key === 'ArrowUp') S.cam.y -= step;
    if (e.key === 'ArrowDown') S.cam.y += step;
    S.follow = null; updateFollowBtn();
  }
});
window.addEventListener('keyup', e => {
  if (e.key === ' ' || e.code === 'Space') S.spaceHeld = false;
  if (e.key === 'Shift') S.shiftHeld = false;
});
function cycleSelect(dir) {
  const bs = S.bodies.filter(b => !b.dead);
  if (!bs.length) return;
  let i = S.selected ? bs.indexOf(S.selected) : -1;
  i = ((i + dir) % bs.length + bs.length) % bs.length;
  select(bs[i]);
}

/* ---------------- Missions ---------------- */
function largestBody(type) {
  let best = null;
  for (const b of S.bodies) { if (b.dead) continue; if (type && b.type !== type) continue; if (!best || b.mass > best.mass) best = b; }
  return best;
}
function maxOrbitRatio() {
  let m = 0;
  for (const b of S.bodies) if (!b.dead && (b.type === 'planet' || b.type === 'comet')) m = Math.max(m, Math.abs(b.acc) / TAU);
  return m;
}
function maxStarOrbitRatio() {
  let m = 0;
  for (const b of S.bodies) if (!b.dead && b.type === 'star') m = Math.max(m, Math.abs(b.acc) / TAU);
  return m;
}
function orbitingNowCount() {
  let n = 0;
  for (const b of S.bodies) {
    if (b.dead || b.type !== 'planet') continue;
    if (Math.abs(b.acc) < TAU * 0.72) continue;
    const info = orbitalInfo(b);
    if (info && info.bound) n++;
  }
  return n;
}
const MISSIONS = [
  {
    title: 'First Orbit', pts: 100, setup: 'firstOrbit',
    desc: 'Place a planet that completes one <b>full revolution</b> around a star. <b>Drag</b> to launch it tangentially — or hold <b>Shift</b> for a perfect circular orbit.',
    progress(ms) {
      const done = (S.stats.orbits - ms.base.orbits) >= 1;
      return clamp(Math.max(done ? 1 : 0, maxOrbitRatio()), 0, 1);
    },
  },
  {
    title: 'Keeper of Worlds', pts: 150, setup: 'keeper',
    desc: 'Get <b>three different planets</b> to each complete a full orbit. Existing planets count — nudge the system with new arrivals.',
    progress(ms) { return clamp(ms.orbiters.size / 3, 0, 1); },
  },
  {
    title: 'Feeding Time', pts: 200, setup: 'bhSun',
    desc: 'The black hole is hungry. Feed it <b>6 bodies</b> by grabbing planets and throwing them in — but if it devours the star, the system is over.',
    progress(ms) { return clamp((S.stats.devoured - ms.base.devoured) / 6, 0, 1); },
  },
  {
    title: 'Demolition Derby', pts: 150, setup: 'nebula',
    desc: 'Cause <b>3 planet-on-planet mergers</b>. Grab planets and throw them into each other — watch momentum rewrite the system.',
    progress(ms) { return clamp((S.stats.planetMerges - ms.base.planetMerges) / 3, 0, 1); },
  },
  {
    title: 'Binary Dance', pts: 300, setup: 'binary',
    desc: 'Keep a <b>pair of stars</b> orbiting each other for <b>2 full revolutions</b>. If the dance wobbles, grab a star and throw it back into rhythm.',
    progress(ms) {
      const done = (S.stats.starOrbits - ms.base.starOrbits) >= 2;
      return clamp(Math.max(done ? 1 : 0, maxStarOrbitRatio() / 2), 0, 1);
    },
  },
  {
    title: 'Supernova', pts: 400, setup: 'solar',
    desc: 'Make two stars <b>collide</b>. Place a Blue Giant, slingshot it straight into the Sun. The remnant tells you how massive the pair was.',
    progress(ms) { return clamp(S.stats.naturalSupernovas - ms.base.naturalSupernovas, 0, 1); },
  },
  {
    title: 'Grand Architect', pts: 500, setup: 'solar',
    desc: 'Have <b>8 planets in stable orbit at the same time</b>. Use Shift auto-orbit to slot them in — outer planets orbit slower, so give them room.',
    progress(ms) { return clamp(orbitingNowCount() / 8, 0, 1); },
  },
  {
    title: 'Event Horizon', pts: 750, setup: 'accretion',
    desc: 'Grow Gargantua to <b>twice its starting mass</b> by feeding it the disk. Grab planets and throw them across the horizon.',
    progress(ms) {
      const d = clamp((S.stats.devoured - ms.base.devoured) / 18, 0, 1);
      const bh = largestBody('blackhole');
      if (bh && ms.baseBhMass > 0) return clamp(Math.max(d, bh.mass / ms.baseBhMass - 1), 0, 1);
      return d;
    },
  },
];
function loadMission(idx) {
  S.missionIdx = idx;
  const def = MISSIONS[idx];
  if (!def) {
    toast('You have mastered every mission. The sandbox is yours.', 'amber');
    setMode('sandbox');
    return;
  }
  loadScenario(def.setup, { silent: true });
  const bh = largestBody('blackhole');
  S.missionState = {
    def, idx, done: false, hintShown: false,
    base: { ...S.stats }, orbiters: new Set(),
    baseBhMass: bh ? bh.mass : 0,
  };
  const card = $('#missionCard');
  card.classList.remove('done', 'hidden');
  $('#missionLevel').textContent = 'LEVEL ' + (idx + 1) + ' / ' + MISSIONS.length;
  $('#missionTitle').textContent = def.title;
  $('#missionPts').textContent = '+' + def.pts;
  $('#missionDesc').innerHTML = def.desc;
  $('#missionBar').style.width = '0%';
  $('#missionProg').textContent = '0%';
  $('#missionNext').classList.add('hidden');
  toast('Mission ' + (idx + 1) + ': ' + def.title, 'amber');
  logEvent('Mission started: ' + def.title, true);
  saveProgress();
}
function completeMission() {
  const ms = S.missionState;
  if (!ms || ms.done) return;
  ms.done = true;
  const def = ms.def;
  addScore(def.pts);
  AU.complete();
  const b = largestBody();
  if (b) burst(b.x, b.y, 90, { speed: 3.4, colors: ['#5eeaa0', '#67e8f9', '#ffffff', '#ffd76e'], size: 2.8 });
  $('#missionCard').classList.add('done');
  $('#missionProg').textContent = 'Complete! +' + def.pts + ' points';
  const next = $('#missionNext');
  const isLast = ms.idx >= MISSIONS.length - 1;
  next.textContent = isLast ? 'Master the Sandbox →' : 'Next Mission →';
  next.classList.remove('hidden');
  toast('Mission complete: ' + def.title + ' (+' + def.pts + ')', 'amber');
  logEvent('Mission complete: ' + def.title + ' (+' + def.pts + ')', true);
  if (isLast) { S.missionIdx = MISSIONS.length; saveProgress(); }
}
function updateMissionCard() {
  const ms = S.missionState;
  if (!ms || ms.done || S.mode !== 'challenge') return;
  const p = ms.def.progress(ms);
  $('#missionBar').style.width = (p * 100).toFixed(1) + '%';
  $('#missionProg').textContent = Math.floor(p * 100) + '%';
  if (p >= 1) completeMission();
}
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('.modeBtn').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
  if (m === 'challenge') {
    if (S.missionIdx >= MISSIONS.length) {
      toast('Every mission complete — replay any level from the start?', 'amber');
      S.missionIdx = 0;
    }
    loadMission(S.missionIdx);
  } else {
    $('#missionCard').classList.add('hidden');
    S.missionState = null;
  }
}

/* ---------------- Events (user triggered) ---------------- */
function viewCentre() { return { x: S.cam.x, y: S.cam.y }; }
const EVENTS = {
  supernova() {
    const st = largestBody('star');
    if (!st) { toast('No star to blow up. Place one first.', 'amber'); return; }
    supernovaTransform(st, false);
  },
  flare() {
    const st = largestBody('star');
    if (!st) { toast('No star for a flare. Place one first.', 'amber'); return; }
    AU.flare();
    for (let i = 0; i < 55; i++) {
      const a = rand(0, TAU), v = rand(1, 3.4);
      spawnP(st.x, st.y, Math.cos(a) * v, Math.sin(a) * v, rand(26, 60), rand(1, 2.6), Math.random() < 0.5 ? '#ffd76e' : '#ff9a3d', 'spark');
    }
    addShock(st.x, st.y, 150, '#ffb066');
    let n = 0;
    for (const b of S.bodies) {
      if (b.dead || b.pinned || b.type === 'star') continue;
      const dx = b.x - st.x, dy = b.y - st.y, d = Math.hypot(dx, dy);
      if (d < 400 && d > 1) { const f = 0.32 * (1 - d / 400); b.vx += (dx / d) * f; b.vy += (dy / d) * f; n++; }
    }
    logEvent('Solar flare from ' + st.name + ' shook ' + n + ' bodies');
    toast('Solar flare! Nearby orbits destabilised.');
  },
  shower() {
    const c = viewCentre();
    const a0 = rand(0, TAU);
    for (let i = 0; i < 24; i++) {
      const a = a0 + rand(-0.5, 0.5);
      const dist = rand(520, 780);
      const x = c.x + Math.cos(a) * dist, y = c.y + Math.sin(a) * dist;
      const tx = c.x + rand(-160, 160), ty = c.y + rand(-160, 160);
      const d = Math.hypot(tx - x, ty - y) || 1;
      const sp = rand(1.1, 2.1);
      addBody({ type: Math.random() < 0.25 ? 'comet' : 'asteroid', x, y, vx: ((tx - x) / d) * sp, vy: ((ty - y) / d) * sp, mass: rand(0.4, 2.2) });
    }
    logEvent('Asteroid shower inbound!', true);
    toast('Asteroid shower inbound!', 'amber');
    AU.flare();
  },
  gamma() {
    const src = largestBody();
    if (!src) { toast('Nothing massive enough to emit a burst.', 'amber'); return; }
    const c = viewCentre();
    const ang = Math.atan2(c.y - src.y, c.x - src.x) + rand(-0.4, 0.4);
    S.beams.push({ x: src.x, y: src.y, ang, life: 78 });
    AU.flare();
    logEvent('Gamma-ray burst from ' + src.name + '!', true);
    toast('Gamma-ray burst from ' + src.name + '!', 'amber');
  },
  rogue() {
    const c = viewCentre();
    const a = rand(0, TAU);
    const x = c.x + Math.cos(a) * 640, y = c.y + Math.sin(a) * 640;
    const tx = c.x + rand(-120, 120), ty = c.y + rand(-120, 120);
    const d = Math.hypot(tx - x, ty - y) || 1;
    const b = addBody({ type: 'star', x, y, vx: ((tx - x) / d) * 1.5, vy: ((ty - y) / d) * 1.5, starClass: 'blue', name: 'The Rogue' });
    if (b) { burst(b.x, b.y, 26, { speed: 2, colors: ['#bfe4ff', '#ffffff'] }); logEvent('Rogue star entering the system!', true); toast('A rogue blue giant is coming through!', 'amber'); }
  },
  bang() { loadScenario('bang'); },
};

/* ---------------- UI wiring ---------------- */
function updateMassUI() {
  const sl = $('#massSlider'), lab = $('#massLabel'), val = $('#massVal');
  const cfgs = {
    planet: { min: 2, max: 80, label: 'Planet mass' },
    blackhole: { min: 250, max: 3500, step: 50, label: 'Black hole mass' },
    debris: { min: 1, max: 30, step: 1, label: 'Debris mass ×10' },
  };
  const row = $('#massRow');
  if (S.tool === 'star' || S.tool === 'move' || S.tool === 'erase') { row.classList.add('hidden'); return; }
  row.classList.remove('hidden');
  const c = cfgs[S.tool] || cfgs.planet;
  sl.min = c.min; sl.max = c.max; sl.step = c.step || 1;
  lab.textContent = c.label;
  const defaults = { planet: 10, blackhole: 900, debris: 12 };
  if (S.mass < c.min || S.mass > c.max) S.mass = defaults[S.tool] || 10;
  const v = clamp(S.mass, c.min, c.max);
  sl.value = v;
  val.textContent = S.tool === 'debris' ? (v / 10).toFixed(1) : Math.round(v);
}
$('#massSlider').addEventListener('input', e => {
  const v = parseFloat(e.target.value);
  S.mass = v;
  $('#massVal').textContent = S.tool === 'debris' ? (v / 10).toFixed(1) : Math.round(v);
});
$('#trailLenSlider').addEventListener('input', e => {
  S.trailLen = parseInt(e.target.value, 10);
  $('#trailLenVal').textContent = S.trailLen;
  for (const b of S.bodies) while (b.trail.length > S.trailLen) b.trail.shift();
});
$('#trailToggle').addEventListener('change', e => { S.showTrails = e.target.checked; });
$('#autoOrbitToggle').addEventListener('change', e => { S.autoOrbit = e.target.checked; });

document.querySelectorAll('.tool').forEach(el => el.addEventListener('click', () => { setTool(el.dataset.tool); AU.init(); AU.ui(); }));
document.querySelectorAll('.starChip').forEach(el => el.addEventListener('click', () => {
  S.starClass = el.dataset.star;
  document.querySelectorAll('.starChip').forEach(x => x.classList.toggle('active', x === el));
  AU.ui();
}));
document.querySelectorAll('.scnBtn').forEach(el => el.addEventListener('click', () => {
  AU.init(); AU.ui();
  if (S.mode === 'challenge') setMode('sandbox');
  loadScenario(el.dataset.scn);
}));
document.querySelectorAll('.eventBtn').forEach(el => el.addEventListener('click', () => {
  AU.init();
  const fn = EVENTS[el.dataset.event];
  if (fn) { fn(); AU.ui(); }
}));
document.querySelectorAll('.modeBtn').forEach(el => el.addEventListener('click', () => { AU.init(); AU.ui(); setMode(el.dataset.mode); }));
$('#missionNext').addEventListener('click', () => {
  AU.ui();
  const ms = S.missionState;
  if (!ms) return;
  if (ms.idx >= MISSIONS.length - 1) { setMode('sandbox'); toast('Sandbox unlocked — every mission complete. Free play!', 'amber'); }
  else loadMission(ms.idx + 1);
});

function togglePause() {
  S.paused = !S.paused;
  $('#pauseBtn').textContent = S.paused ? '▶' : '❚❚';
  $('#pauseBtn').classList.toggle('on', S.paused);
  $('#pausedChip').classList.toggle('hidden', !S.paused);
}
$('#pauseBtn').addEventListener('click', () => { AU.ui(); togglePause(); });
function setSpeedIdx(i) {
  S.speedIdx = clamp(i, 0, SPEEDS.length - 1);
  $('#speedSlider').value = S.speedIdx;
  $('#speedVal').textContent = '×' + SPEEDS[S.speedIdx];
}
$('#speedSlider').addEventListener('input', e => setSpeedIdx(parseInt(e.target.value, 10)));
$('#fitBtn').addEventListener('click', () => { AU.ui(); fitCamera(); });
$('#clearTrailBtn').addEventListener('click', () => { for (const b of S.bodies) b.trail.length = 0; AU.ui(); });
function updateFollowBtn() {
  $('#followBtn').classList.toggle('on', S.follow === 'com');
  if (S.selected) $('#inspFollow').classList.toggle('on', S.follow === S.selected);
}
function cycleFollow() {
  if (S.selected && S.follow !== S.selected) { S.follow = S.selected; toast('Following ' + S.selected.name); }
  else if (S.follow !== 'com') { S.follow = 'com'; toast('Following centre of mass'); }
  else { S.follow = null; }
  updateFollowBtn();
  if (S.selected) updateInspector();
}
$('#followBtn').addEventListener('click', () => { AU.ui(); if (S.follow === 'com') { S.follow = null; } else S.follow = 'com'; updateFollowBtn(); });
function toggleSound() {
  S.sound = !S.sound;
  $('#sndOn').style.display = S.sound ? '' : 'none';
  $('#sndOff').style.display = S.sound ? 'none' : '';
  saveProgress();
  if (S.sound) { AU.init(); AU.ui(); }
}
$('#soundBtn').addEventListener('click', toggleSound);
function toggleHelp(force) {
  const m = $('#helpModal');
  const show = typeof force === 'boolean' ? force : m.classList.contains('hidden');
  m.classList.toggle('hidden', !show);
  if (show) AU.ui();
}
$('#helpBtn').addEventListener('click', () => toggleHelp());
$('#helpClose').addEventListener('click', () => toggleHelp(false));
$('#helpModal').addEventListener('click', e => { if (e.target === e.currentTarget) toggleHelp(false); });

$('#labToggle').addEventListener('click', () => { $('#panel').classList.toggle('panelHidden'); AU.ui(); });
$('#panelClose').addEventListener('click', () => $('#panel').classList.add('panelHidden'));

/* inspector buttons */
$('#inspClose').addEventListener('click', () => select(null));
$('#inspDel').addEventListener('click', () => { if (S.selected) { logEvent(S.selected.name + ' removed'); killBody(S.selected, true); } });
$('#inspPin').addEventListener('click', () => {
  const b = S.selected; if (!b) return;
  b.pinned = !b.pinned;
  if (b.pinned) { b.vx = 0; b.vy = 0; }
  updateInspector(); AU.ui();
});
$('#inspFollow').addEventListener('click', () => {
  const b = S.selected; if (!b) return;
  S.follow = S.follow === b ? null : b;
  updateFollowBtn(); updateInspector(); AU.ui();
});
document.querySelectorAll('.resetSave').forEach(el => el.addEventListener('click', () => {
  try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
  S.score = 0; S.missionIdx = 0;
  $('#scoreVal').textContent = '0';
  if (S.mode === 'challenge') loadMission(0);
  toast('Progress reset. Fresh universe, fresh score.');
  AU.ui();
}));
document.addEventListener('click', e => { const b = e.target.closest('button'); if (b) b.blur(); });
document.addEventListener('pointerdown', () => AU.init(), { once: true });

/* ---------------- Boot ---------------- */
resize();
genStars();
loadProgress();
$('#scoreVal').textContent = S.score.toLocaleString();
if (!S.sound) { $('#sndOn').style.display = 'none'; $('#sndOff').style.display = ''; }
setSpeedIdx(4);
setTool('move');
loadScenario('solar');
if (window.innerWidth < 900) $('#panel').classList.add('panelHidden');
updateHUD();
logEvent('Universe initialised — Newtonian gravity online', true);
setTimeout(() => toast('Welcome to Event Horizon. Grab a planet and throw it at something.'), 500);
if (S.missionIdx > 0 && S.missionIdx < MISSIONS.length) {
  setTimeout(() => toast('Challenge progress restored — hit the Challenge tab to continue at Level ' + (S.missionIdx + 1) + '.'), 2400);
}
requestAnimationFrame(frame);
