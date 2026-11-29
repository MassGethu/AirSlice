const ROUND_LENGTH = 60;
const STARTING_LIVES = 3;
const FRENZY_SECONDS = 8;
const BEST_SCORE_KEY = "airslice-best";
const TAU = Math.PI * 2;
const COMBO_WINDOW = 2.3;
const TRAIL_MS = 150;
const BOMB_PENALTY = 30;
const BOMB_COLOR = "#ff7056";
const BOMB = { shape: "bomb", body: "#26283a", bomb: true };

const FRUITS = [
  { bright: "#ffcc43", body: "#ff8d29", dark: "#b23824", flesh: "#ffed9d", juice: "#ffb43a", shape: "orange" },
  { bright: "#ff7586", body: "#ed3b5d", dark: "#87164b", flesh: "#ffd4ab", juice: "#ff4d6d", shape: "apple" },
  { bright: "#e0f873", body: "#9ed64d", dark: "#286647", flesh: "#dbfbab", juice: "#b8f25a", shape: "lime" },
  { bright: "#c7a0ff", body: "#8658ec", dark: "#4b288f", flesh: "#ffe0a0", juice: "#a77dff", shape: "plum" },
  { bright: "#91d972", body: "#4cae75", dark: "#155a48", flesh: "#ff8199", juice: "#ff6b8b", shape: "melon" },
];
const GOLD = { bright: "#fff6c2", body: "#ffcf3f", dark: "#b8740f", flesh: "#fff3b0", juice: "#ffe27a", shape: "orange", gold: true };

// Blade colours: each hand has its own so players can tell them apart.
const BLADES = {
  left: { core: "#e9fffd", glow: [95, 242, 235] },
  right: { core: "#fff1e8", glow: [255, 140, 96] },
  pointer: { core: "#e9fffd", glow: [95, 242, 235] },
};

const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? { matches: false };
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const random = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);
const hexToRgb = (hex) => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);

function fruitOutline(ctx, shape) {
  ctx.beginPath();
  if (shape === "apple") {
    ctx.moveTo(0, -0.64);
    ctx.bezierCurveTo(-1.14, -1.25, -1.18, 0.1, -0.69, 0.76);
    ctx.bezierCurveTo(-0.45, 1.08, -0.2, 0.94, 0, 0.86);
    ctx.bezierCurveTo(0.25, 0.99, 0.49, 1.02, 0.72, 0.71);
    ctx.bezierCurveTo(1.2, 0.02, 1.09, -1.25, 0, -0.64);
    ctx.closePath();
  } else {
    const wide = shape === "lime" ? 1.02 : 0.94;
    const tall = shape === "lime" ? 0.77 : 0.93;
    ctx.ellipse(0, 0, wide, tall, shape === "lime" ? -0.27 : 0, 0, TAU);
  }
}

function paintFruit(ctx, kind, half = 0) {
  ctx.save();

  if (half) {
    ctx.beginPath();
    ctx.rect(half < 0 ? -1.5 : 0, -1.34, 1.5, 2.68);
    ctx.clip();
  }

  fruitOutline(ctx, kind.shape);
  const skin = ctx.createRadialGradient(-0.32, -0.46, 0.04, 0.13, 0.02, 1.24);
  skin.addColorStop(0, kind.bright);
  skin.addColorStop(0.48, kind.body);
  skin.addColorStop(1, kind.dark);
  ctx.shadowColor = "#0804188c";
  ctx.shadowBlur = 0.26;
  ctx.shadowOffsetY = 0.08;
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 0.04;
  ctx.strokeStyle = "#ffffff35";
  ctx.stroke();

  ctx.save();
  ctx.clip();
  ctx.lineCap = "round";
  if (kind.shape === "melon") {
    ctx.lineWidth = 0.11;
    ctx.strokeStyle = "#134a42b5";
    for (const stripe of [-0.6, -0.2, 0.2, 0.6]) {
      ctx.beginPath();
      ctx.moveTo(stripe * 0.47, -1);
      ctx.bezierCurveTo(stripe + 0.28, -0.4, stripe - 0.24, 0.5, stripe * 0.55, 1);
      ctx.stroke();
    }
  } else if (kind.shape === "orange" || kind.shape === "lime") {
    ctx.fillStyle = "#fff3b44d";
    for (let dot = 0; dot < 30; dot += 1) {
      const angle = dot * 2.399963;
      const radius = Math.sqrt((dot + 0.5) / 30) * 0.89;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.018, 0, TAU);
      ctx.fill();
    }
  }
  // Rim light from below, so fruit read as lit by the arena floor.
  const rim = ctx.createLinearGradient(0, 0.2, 0, 1);
  rim.addColorStop(0, "#00000000");
  rim.addColorStop(1, kind.gold ? "#fff6c255" : "#7ff5ee3a");
  ctx.fillStyle = rim;
  ctx.fillRect(-1.3, -1.3, 2.6, 2.6);
  ctx.lineWidth = 0.085;
  ctx.strokeStyle = "#ffffff68";
  ctx.beginPath();
  ctx.ellipse(-0.15, -0.09, 0.53, 0.59, -0.42, 3.46, 4.68);
  ctx.stroke();
  ctx.restore();

  if (!half) {
    ctx.lineCap = "round";
    ctx.strokeStyle = "#473239";
    ctx.lineWidth = 0.095;
    ctx.beginPath();
    ctx.moveTo(0, -0.65);
    ctx.quadraticCurveTo(-0.09, -0.93, 0.04, -1.11);
    ctx.stroke();
    ctx.fillStyle = kind.gold ? "#fff2a8" : "#b5e86b";
    ctx.beginPath();
    ctx.moveTo(-0.01, -0.83);
    ctx.quadraticCurveTo(0.16, -1.17, 0.53, -1.07);
    ctx.quadraticCurveTo(0.39, -0.78, -0.01, -0.83);
    ctx.fill();
  }
  ctx.restore();

  if (half) {
    ctx.fillStyle = kind.flesh;
    ctx.strokeStyle = "#fff2cc";
    ctx.lineWidth = 0.038;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.16, 0.82, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = kind.dark;
    for (const seed of [-0.36, -0.04, 0.27]) {
      ctx.beginPath();
      ctx.ellipse(-half * 0.022, seed, 0.033, 0.062, -0.15, 0, TAU);
      ctx.fill();
    }
  }
}

function paintBomb(ctx) {
  const shell = ctx.createRadialGradient(-0.32, -0.4, 0.05, 0, 0, 1);
  shell.addColorStop(0, "#65637b");
  shell.addColorStop(0.48, BOMB.body);
  shell.addColorStop(1, "#0d1020");
  ctx.beginPath();
  ctx.arc(0, 0, 0.94, 0, TAU);
  ctx.fillStyle = shell;
  ctx.fill();
  ctx.lineWidth = 0.065;
  ctx.strokeStyle = BOMB_COLOR;
  ctx.stroke();

  ctx.lineCap = "round";
  ctx.lineWidth = 0.13;
  ctx.strokeStyle = "#e0bd86";
  ctx.beginPath();
  ctx.moveTo(0.1, -0.88);
  ctx.quadraticCurveTo(0.18, -1.24, 0.48, -1.21);
  ctx.stroke();
  ctx.fillStyle = "#ffdf7d";
  ctx.beginPath();
  ctx.arc(0.52, -1.21, 0.14, 0, TAU);
  ctx.fill();

  ctx.lineWidth = 0.11;
  ctx.strokeStyle = BOMB_COLOR;
  ctx.beginPath();
  ctx.moveTo(-0.25, -0.25);
  ctx.lineTo(0.25, 0.25);
  ctx.moveTo(0.25, -0.25);
  ctx.lineTo(-0.25, 0.25);
  ctx.stroke();
}

// Targets are painted once into sprites, then stamped each frame. Much cheaper than
// rebuilding gradients for every fruit on every frame.
const SPRITE_RADIUS = 120;
const spriteCache = new Map();
function fruitSprite(kind, half = 0) {
  const key = `${kind.shape}|${kind.body}|${half}`;
  let sprite = spriteCache.get(key);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = SPRITE_RADIUS * 3;
    const ctx = sprite.getContext("2d");
    ctx.translate(SPRITE_RADIUS * 1.5, SPRITE_RADIUS * 1.5);
    ctx.scale(SPRITE_RADIUS, SPRITE_RADIUS);
    if (kind.bomb) paintBomb(ctx);
    else paintFruit(ctx, kind, half);
    spriteCache.set(key, sprite);
  }
  return sprite;
}

const splatCache = new Map();
function splatSprite(color) {
  let sprite = splatCache.get(color);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = 160;
    const ctx = sprite.getContext("2d");
    ctx.translate(80, 80);
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let step = 0; step <= 24; step += 1) {
      const angle = (step / 24) * TAU;
      const radius = 34 + Math.sin(step * 2.7) * 7 + Math.cos(step * 5.1) * 5;
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.fill();
    for (let drop = 0; drop < 11; drop += 1) {
      const angle = drop * 2.4;
      const distance = 44 + (drop % 4) * 8;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, 3 + (drop % 3) * 2.2, 0, TAU);
      ctx.fill();
    }
    splatCache.set(color, sprite);
  }
  return sprite;
}

let glowSprite;
function glow() {
  if (!glowSprite) {
    glowSprite = document.createElement("canvas");
    glowSprite.width = glowSprite.height = 64;
    const ctx = glowSprite.getContext("2d");
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "#ffffffff");
    gradient.addColorStop(0.25, "#ffffff80");
    gradient.addColorStop(1, "#ffffff00");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  return glowSprite;
}

// Distance test between a blade segment and a moving fruit, done in the fruit's frame
// so a fast crossing between two frames still counts.
function intersectSwipe(from, to, fruit) {
  const relativeX = from.x - fruit.previousX;
  const relativeY = from.y - fruit.previousY;
  const dx = to.x - fruit.x - relativeX;
  const dy = to.y - fruit.y - relativeY;
  const denominator = dx * dx + dy * dy;
  const t = denominator ? clamp(-(relativeX * dx + relativeY * dy) / denominator, 0, 1) : 0;
  return Math.hypot(relativeX + t * dx, relativeY + t * dy) <= fruit.radius * 1.05;
}

function makeScore() {
  try {
    return Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;
  } catch {
    return 0;
  }
}

export class AirSliceGame {
  constructor(canvas, { onUpdate, onEnd, onSlice } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onUpdate = onUpdate;
    this.onEnd = onEnd;
    this.onSlice = onSlice;
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.best = makeScore();
    this.muted = false;
    this.phase = "idle";
    this.hands = new Map();
    this.trails = new Map();
    this.resetRound();
  }

  resetRound() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.lives = STARTING_LIVES;
    this.remaining = ROUND_LENGTH;
    this.hits = 0;
    this.missed = 0;
    this.fruits = [];
    this.particles = [];
    this.pieces = [];
    this.splats = [];
    this.rings = [];
    this.flashes = [];
    this.labels = [];
    this.queue = [];
    this.hands.clear();
    this.trails.clear();
    this.lastUpdate = null;
    this.lastCut = -Infinity;
    this.nextWave = 0.5;
    this.waveCount = 0;
    this.reason = null;
    this.lastNotice = "";
    this.elapsed = 0;
    this.shake = 0;
    this.missFlash = 0;
    this.frenzy = false;
    this.newBest = false;
    this.lastSwish = 0;
  }

  resize(width, height) {
    width = Math.max(1, width);
    height = Math.max(1, height);
    const scaleX = width / this.width;
    const scaleY = height / this.height;
    const scaleRadius = Math.min(width, height) / Math.min(this.width, this.height);

    for (const fruit of this.fruits) {
      fruit.x *= scaleX;
      fruit.previousX *= scaleX;
      fruit.vx *= scaleX;
      fruit.y *= scaleY;
      fruit.previousY *= scaleY;
      fruit.vy *= scaleY;
      fruit.radius *= scaleRadius;
    }

    this.width = width;
    this.height = height;
    this.dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.hands.clear();
    this.trails.clear();
    this.particles.length = 0;
    this.pieces.length = 0;
    this.splats.length = 0;
    this.labels.length = 0;
  }

  start() {
    this.resetRound();
    this.phase = "playing";
    this.notify();
    if (!this.muted) this.warmAudio();
    this.playSound("go");
  }

  pause() {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this.lastUpdate = null;
    this.hands.clear();
    this.notify();
  }

  resume() {
    if (this.phase !== "paused") return;
    this.phase = "playing";
    this.lastUpdate = null;
    this.notify();
  }

  stop() {
    this.resetRound();
    this.phase = "idle";
    this.notify();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.muted) this.warmAudio();
  }

  snapshot() {
    return {
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      lives: this.lives,
      time: Math.ceil(this.remaining),
      phase: this.phase,
      best: this.best,
      hits: this.hits,
      missed: this.missed,
      reason: this.reason,
      frenzy: this.frenzy,
      newBest: this.newBest,
    };
  }

  notify() {
    const state = this.snapshot();
    const notice = JSON.stringify(state);
    if (notice === this.lastNotice) return;
    this.lastNotice = notice;
    this.onUpdate?.(state);
  }

  finish(reason) {
    this.phase = "ended";
    this.reason = reason;
    this.hands.clear();
    this.playSound(reason === "lives" ? "over" : "end");
    this.notify();
    this.onEnd?.(this.snapshot());
  }

  // ---------- Sound: synthesised, so there are no audio files to load. ----------

  warmAudio() {
    if (this.muted) return;
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.audio) {
        this.audio = new Audio({ latencyHint: "interactive" });
        this.master = this.audio.createDynamicsCompressor();
        this.master.threshold.value = -14;
        this.master.connect(this.audio.destination);
        const length = this.audio.sampleRate * 0.5;
        this.noise = this.audio.createBuffer(1, length, this.audio.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let n = 0; n < length; n += 1) data[n] = Math.random() * 2 - 1;
      }
      if (this.audio.state === "suspended") this.audio.resume().catch(() => {});
    } catch {
      this.audio = null;
    }
  }

  tone(type, frequency, endFrequency, start, duration, volume) {
    const { audio } = this;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  hiss(start, duration, from, to, volume, filterType = "bandpass") {
    const { audio } = this;
    const source = audio.createBufferSource();
    source.buffer = this.noise;
    const filter = audio.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + duration);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start, Math.random() * 0.3);
    source.stop(start + duration + 0.02);
  }

  playSound(type, detail = 0) {
    if (this.muted || this.audio?.state !== "running") return;
    const now = this.audio.currentTime;
    if (type === "slice") {
      const step = Math.min(detail, 12);
      this.hiss(now, 0.16, 5200, 1400, 0.32);
      this.hiss(now + 0.01, 0.12, 900, 300, 0.22, "lowpass");
      this.tone("triangle", 520 * 2 ** (step / 12), 1040 * 2 ** (step / 12), now, 0.11, 0.09);
    } else if (type === "gold") {
      for (const [index, note] of [880, 1109, 1319, 1760].entries()) this.tone("sine", note, 0, now + index * 0.05, 0.25, 0.08);
    } else if (type === "multi") {
      this.tone("square", 660, 1320, now, 0.14, 0.045);
      this.tone("triangle", 990, 1980, now + 0.06, 0.18, 0.06);
    } else if (type === "swish") {
      this.hiss(now, 0.14, 2400, 700, 0.07);
    } else if (type === "miss") {
      this.tone("sine", 160, 60, now, 0.28, 0.2);
      this.hiss(now, 0.2, 500, 120, 0.08, "lowpass");
    } else if (type === "bomb") {
      this.tone("triangle", 100, 38, now, 0.32, 0.2);
      this.hiss(now, 0.28, 2400, 180, 0.28, "lowpass");
    } else if (type === "tick") {
      this.tone("sine", 740, 0, now, 0.12, 0.09);
    } else if (type === "go") {
      this.tone("triangle", 880, 1760, now, 0.22, 0.1);
      this.hiss(now, 0.3, 6000, 1800, 0.08);
    } else if (type === "frenzy") {
      for (let n = 0; n < 4; n += 1) this.tone("sawtooth", 440 * 2 ** (n / 4), 0, now + n * 0.07, 0.12, 0.035);
    } else if (type === "end" || type === "over") {
      const notes = type === "end" ? [523, 659, 784, 1047] : [392, 330, 262];
      for (const [index, note] of notes.entries()) this.tone("triangle", note, 0, now + index * 0.11, 0.3, 0.08);
    }
  }

  // ---------- Waves: patterns that ask for reach, both hands, and a step to the side. ----------

  difficulty() {
    return clamp(this.elapsed / ROUND_LENGTH, 0, 1);
  }

  scheduleWave() {
    const level = this.difficulty();
    const side = Math.random() < 0.5 ? -1 : 1;
    const mid = (x) => 0.5 + side * x;
    let pattern;
    if (this.frenzy) pattern = "frenzy";
    else if (this.waveCount < 3) pattern = "single";
    else {
      const roll = Math.random();
      if (roll < 0.34 - level * 0.12) pattern = "single";
      else if (roll < 0.6) pattern = "pair";
      else if (roll < 0.78) pattern = "sweep";
      else if (roll < 0.9) pattern = "reach";
      else pattern = "wide";
    }
    this.waveCount += 1;
    const gold = this.waveCount > 4 && Math.random() < 0.09;
    if (pattern === "single") {
      this.queueFruit(0, random(0.22, 0.78), random(0.28, 0.5), gold);
    } else if (pattern === "pair") {
      // One fruit for each hand.
      this.queueFruit(0, random(0.16, 0.32), random(0.28, 0.48));
      this.queueFruit(0.05, random(0.68, 0.84), random(0.28, 0.48), gold);
    } else if (pattern === "sweep") {
      // A rising line across the arena: one long swing takes them all.
      for (let n = 0; n < 3; n += 1) this.queueFruit(n * 0.16, mid(-0.24 + n * 0.24), 0.36 - n * 0.04, gold && n === 2);
    } else if (pattern === "reach") {
      // High throws on the far side: stretch up, or step across.
      this.queueFruit(0, mid(0.36), random(0.14, 0.22), gold);
      this.queueFruit(0.35, mid(0.3), random(0.2, 0.3));
    } else if (pattern === "wide") {
      this.queueFruit(0, 0.1, random(0.3, 0.45));
      this.queueFruit(0.02, 0.9, random(0.3, 0.45));
      this.queueFruit(0.4, 0.5, random(0.2, 0.3), gold);
    } else {
      const count = 3 + Math.floor(Math.random() * 2);
      for (let n = 0; n < count; n += 1) this.queueFruit(n * 0.09, random(0.14, 0.86), random(0.2, 0.45), n === 0 && Math.random() < 0.3);
    }
    if (!this.frenzy && this.waveCount % 4 === 0) {
      // Alternate edges and keep the bomb's apex below the main fruit paths.
      const targetX = this.waveCount % 8 === 4 ? 0.08 : 0.92;
      this.queue.push({ at: this.elapsed + 0.25, targetX, peak: 0.58, bomb: true });
    }
    const gap = this.frenzy ? 0.95 : 1.75 - level * 0.85 + (pattern === "single" ? -0.25 : 0.25);
    this.nextWave = this.elapsed + Math.max(0.7, gap);
  }

  queueFruit(delay, targetX, peak, gold = false) {
    this.queue.push({ at: this.elapsed + delay, targetX, peak, gold });
  }

  spawn({ targetX, peak, gold, bomb }) {
    const radius = clamp(Math.min(this.height, this.width) * random(0.058, 0.072), 18, 58) * (gold ? 0.92 : 1);
    const target = this.width * clamp(targetX + random(-0.03, 0.03), 0.08, 0.92);
    const start = clamp(target + this.width * random(-0.08, 0.08), radius, this.width - radius);
    const y = this.height + radius * 1.45;
    const apex = this.height * peak;
    const gravity = this.height * (1.5 + this.difficulty() * 0.35);
    const vy = -Math.sqrt(2 * gravity * (y - apex));
    const kind = bomb ? BOMB : gold ? GOLD : FRUITS[Math.floor(Math.random() * FRUITS.length)];
    this.fruits.push({
      x: start,
      y,
      previousX: start,
      previousY: y,
      vx: (target - start) / (-vy / gravity),
      vy,
      gravity,
      radius,
      kind,
      rotation: random(-0.6, 0.6),
      spin: random(-1.8, 1.8),
      passed: false,
      born: this.elapsed,
    });
  }

  // ---------- Slicing ----------

  detonate(bomb) {
    bomb.removed = true;
    const penalty = Math.min(this.score, BOMB_PENALTY);
    this.score -= penalty;
    this.lives -= 1;
    this.combo = 0;
    this.lastCut = -Infinity;
    for (const hand of this.hands.values()) {
      hand.state.swingHits = 0;
      hand.state.swingTime = -Infinity;
    }

    this.shake = Math.max(this.shake, 14);
    this.missFlash = 1;
    this.playSound("bomb");
    this.rings.push({ x: bomb.x, y: bomb.y, radius: bomb.radius, life: 0.5, maxLife: 0.5, color: BOMB_COLOR });
    const text = penalty ? `BOMB −${penalty} · −1 LIFE` : "BOMB · −1 LIFE";
    this.labels.push({ text, x: clamp(bomb.x, 115, this.width - 115), y: bomb.y - bomb.radius, life: 1.1, maxLife: 1.1, size: 24, color: BOMB_COLOR });
  }

  slice(fruit, hand, dx, dy, state) {
    fruit.removed = true;
    const continued = this.elapsed - this.lastCut <= COMBO_WINDOW;
    this.combo = continued ? this.combo + 1 : 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.lastCut = this.elapsed;
    this.hits += 1;
    let points = (fruit.kind.gold ? 50 : 10) * Math.min(5, this.combo);

    // Several fruit in one swing earns a bonus.
    if (this.elapsed - state.swingTime < 0.28) state.swingHits += 1;
    else state.swingHits = 1;
    state.swingTime = this.elapsed;
    if (state.swingHits >= 2) {
      const bonus = state.swingHits * 15;
      points += bonus;
      const word = ["", "", "DOUBLE", "TRIPLE", "QUAD"][Math.min(4, state.swingHits)] || "MEGA";
      this.labels.push({ text: `${word} +${bonus}`, x: fruit.x, y: fruit.y - fruit.radius * 2.2, life: 1.1, maxLife: 1.1, size: 30, color: "#ffe27a", big: true });
      this.playSound("multi");
      this.shake = Math.max(this.shake, 9);
    }

    this.score += points;
    if (this.score > this.best) {
      this.best = this.score;
      this.newBest = true;
      try {
        localStorage.setItem(BEST_SCORE_KEY, String(this.best));
      } catch {
        // The session score is still available when storage is disabled.
      }
    }

    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const angle = Math.atan2(uy, ux);
    const speed = clamp(length * 9, 300, 1100);
    for (const half of [-1, 1]) {
      const nx = -uy * half;
      const ny = ux * half;
      this.pieces.push({
        kind: fruit.kind,
        x: fruit.x + nx * fruit.radius * 0.25,
        y: fruit.y + ny * fruit.radius * 0.25,
        vx: fruit.vx * 0.3 + nx * 170 + ux * speed * 0.18,
        vy: Math.min(fruit.vy * 0.25, 0) + ny * 170 + uy * speed * 0.18 - 120,
        rotation: angle - Math.PI / 2,
        spin: half * random(3, 5.5),
        radius: fruit.radius,
        half,
        life: 1.4,
      });
    }
    const juice = fruit.kind.juice;
    for (let count = 0; count < 26; count += 1) {
      const spread = random(-1.1, 1.1);
      const direction = angle + (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + spread * 0.6;
      const velocity = random(120, 520);
      const life = random(0.35, 0.8);
      this.particles.push({
        x: fruit.x,
        y: fruit.y,
        vx: Math.cos(direction) * velocity + ux * speed * 0.35,
        vy: Math.sin(direction) * velocity + uy * speed * 0.35,
        radius: random(2, 6),
        color: count % 4 ? juice : fruit.kind.flesh,
        life,
        maxLife: life,
        gravity: 900,
      });
    }
    if (fruit.kind.gold) {
      for (let count = 0; count < 22; count += 1) {
        const direction = random(0, TAU);
        const velocity = random(200, 620);
        const life = random(0.5, 1.1);
        this.particles.push({ x: fruit.x, y: fruit.y, vx: Math.cos(direction) * velocity, vy: Math.sin(direction) * velocity, radius: random(1.5, 3.5), color: "#fff6c2", life, maxLife: life, gravity: 120, spark: true });
      }
    }
    this.splats.push({ x: fruit.x, y: fruit.y, color: juice, rotation: random(0, TAU), size: fruit.radius * random(2.1, 2.7), life: 2.6, maxLife: 2.6 });
    this.rings.push({ x: fruit.x, y: fruit.y, radius: fruit.radius, life: 0.35, maxLife: 0.35, color: juice });
    this.flashes.push({ x: fruit.x, y: fruit.y, ux, uy, length: fruit.radius * 3.2, life: 0.16, maxLife: 0.16 });
    this.labels.push({ text: `+${points}`, x: fruit.x, y: fruit.y - fruit.radius, life: 0.85, maxLife: 0.85, size: fruit.kind.gold ? 28 : 22, color: fruit.kind.gold ? "#ffe27a" : "#f2fffb" });
    this.shake = Math.max(this.shake, fruit.kind.gold ? 10 : 3 + Math.min(this.combo, 6));
    this.playSound(fruit.kind.gold ? "gold" : "slice", this.combo);
    this.onSlice?.({ color: hexToRgb(fruit.kind.gold ? "#ffe27a" : juice), gold: Boolean(fruit.kind.gold), combo: this.combo, hand: hand.id });
  }

  trackHands(hands, now) {
    const visible = new Set();
    const scale = Math.min(this.width, this.height);
    for (const hand of hands) {
      if (!Number.isFinite(hand.x) || !Number.isFinite(hand.y)) continue;
      visible.add(hand.id);

      let trail = this.trails.get(hand.id);
      if (!trail) {
        trail = [];
        this.trails.set(hand.id, trail);
      }
      trail.push({ x: hand.x, y: hand.y, time: now });

      const previous = this.hands.get(hand.id);
      const state = previous?.state ?? { swingHits: 0, swingTime: -Infinity };
      this.hands.set(hand.id, { x: hand.x, y: hand.y, time: now, state });
      if (!previous || this.phase !== "playing") continue;

      const dx = hand.x - previous.x;
      const dy = hand.y - previous.y;
      const movement = Math.hypot(dx, dy);
      const gap = now - previous.time;
      // A long gap or a teleport means tracking jumped, not that the player swung.
      if (gap > 160 || gap <= 0 || movement > scale * 0.55) continue;
      const speed = movement / (gap / 1000);
      // A cut needs a real swing. Camera hands carry a filtered speed that ignores jitter.
      const swingSpeed = hand.speed ?? speed;
      const threshold = hand.id === "pointer" ? scale * 0.42 : scale * 0.5;
      if (swingSpeed < threshold || speed < threshold * 0.5) continue;

      if (this.elapsed - this.lastSwish > 0.32 && swingSpeed > scale * 1.4) {
        this.lastSwish = this.elapsed;
        this.playSound("swish");
      }
      for (const fruit of this.fruits) {
        if (!fruit.removed && fruit.passed && intersectSwipe(previous, hand, fruit)) {
          if (fruit.kind.bomb) {
            this.detonate(fruit);
            if (!this.lives) break;
          } else {
            this.slice(fruit, hand, dx, dy, state);
          }
        }
      }
      if (!this.lives) break;
    }
    for (const id of this.hands.keys()) {
      if (!visible.has(id)) this.hands.delete(id);
    }
    for (const [id, trail] of this.trails) {
      while (trail.length && now - trail[0].time > TRAIL_MS) trail.shift();
      if (!trail.length && !visible.has(id)) this.trails.delete(id);
    }
  }

  update(hands = [], now = performance.now()) {
    if (this.phase === "idle") {
      // Before a round: show the blades so the player can see they are being tracked.
      this.trackHands(hands, now);
      return;
    }
    const wallTime = this.lastUpdate === null ? 0 : Math.max(0, (now - this.lastUpdate) / 1000);
    this.lastUpdate = now;
    const dt = this.phase === "paused" ? 0 : Math.min(wallTime, 0.05);

    for (const list of [this.labels, this.rings, this.flashes, this.splats]) {
      for (const item of list) item.life -= dt;
    }
    for (const label of this.labels) label.y -= dt * (label.big ? 46 : 34);
    for (const ring of this.rings) ring.radius += dt * 420;
    for (const particle of this.particles) {
      particle.life -= dt;
      particle.vx *= 1 - dt * 1.2;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += dt * particle.gravity;
    }
    for (const piece of this.pieces) {
      piece.life -= dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.vy += dt * this.height * 1.7;
      piece.rotation += piece.spin * dt;
      if (piece.y - piece.radius > this.height) piece.life = 0;
    }
    this.shake *= Math.exp(-dt * 14);
    this.missFlash = Math.max(0, this.missFlash - dt * 2.5);
    this.labels = this.labels.filter((item) => item.life > 0);
    this.rings = this.rings.filter((item) => item.life > 0);
    this.flashes = this.flashes.filter((item) => item.life > 0);
    this.splats = this.splats.filter((item) => item.life > 0);
    this.particles = this.particles.filter((item) => item.life > 0);
    this.pieces = this.pieces.filter((item) => item.life > 0);

    if (this.phase !== "playing") {
      // Keep blades visible on menus and results so the player can see they are tracked.
      if (this.phase !== "paused") this.trackHands(hands, now);
      return;
    }
    this.elapsed += Math.min(wallTime, 1);
    this.remaining = Math.max(0, ROUND_LENGTH - this.elapsed);
    if (!this.frenzy && this.remaining <= FRENZY_SECONDS) {
      this.frenzy = true;
      this.labels.push({ text: "FRENZY", x: this.width / 2, y: this.height * 0.42, life: 1.4, maxLife: 1.4, size: 64, color: "#ffe27a", big: true });
      this.playSound("frenzy");
      this.nextWave = Math.min(this.nextWave, this.elapsed + 0.4);
    }
    if (this.elapsed - this.lastCut > COMBO_WINDOW) this.combo = 0;
    if (this.elapsed >= this.nextWave) this.scheduleWave();
    for (const item of this.queue) {
      if (item.at <= this.elapsed) {
        this.spawn(item);
        item.done = true;
      }
    }
    this.queue = this.queue.filter((item) => !item.done);

    for (const fruit of this.fruits) {
      fruit.previousX = fruit.x;
      fruit.previousY = fruit.y;
      fruit.vy += fruit.gravity * dt;
      fruit.x += fruit.vx * dt;
      fruit.y += fruit.vy * dt;
      fruit.rotation += fruit.spin * dt;
      if (fruit.y <= this.height - fruit.radius * 0.5) fruit.passed = true;
    }

    this.trackHands(hands, now);

    for (const fruit of this.lives ? this.fruits : []) {
      if (fruit.removed || !fruit.passed || fruit.y < this.height + fruit.radius || fruit.vy <= 0) continue;
      fruit.removed = true;
      if (fruit.kind.bomb) continue;
      this.combo = 0;
      if (this.frenzy || fruit.kind.gold) continue; // Frenzy and bonus fruit never cost a life.
      this.missed += 1;
      this.lives = Math.max(0, this.lives - 1);
      this.missFlash = 1;
      this.shake = Math.max(this.shake, 8);
      this.playSound("miss");
      this.labels.push({ text: "MISS", x: clamp(fruit.x, 40, this.width - 40), y: this.height - 54, life: 0.9, maxLife: 0.9, size: 26, color: "#ff8d80" });
    }
    this.fruits = this.fruits.filter((fruit) => !fruit.removed);
    if (!this.lives) {
      this.finish("lives");
    } else if (!this.remaining) {
      this.finish("time");
    } else {
      this.notify();
    }
  }

  // ---------- Drawing ----------

  drawBlade(ctx, id, trail) {
    if (trail.length < 2) return;
    const blade = BLADES[id] ?? BLADES.pointer;
    const head = trail[trail.length - 1];
    const tail = trail[0];
    const span = Math.hypot(head.x - tail.x, head.y - tail.y);
    const base = Math.min(this.width, this.height);
    const strength = clamp(span / (base * 0.12), 0, 1);
    if (strength < 0.05) return;
    const [r, g, b] = blade.glow;
    for (const pass of [{ width: 16, alpha: 0.22 }, { width: 7, alpha: 0.6 }, { width: 2.4, alpha: 1, core: true }]) {
      const left = [];
      const right = [];
      for (let n = 0; n < trail.length; n += 1) {
        const point = trail[n];
        const next = trail[Math.min(trail.length - 1, n + 1)];
        const prev = trail[Math.max(0, n - 1)];
        let tx = next.x - prev.x;
        let ty = next.y - prev.y;
        const length = Math.hypot(tx, ty) || 1;
        tx /= length;
        ty /= length;
        const taper = (n / (trail.length - 1)) ** 1.3;
        const half = pass.width * taper * (0.5 + strength * 0.7) / 2;
        left.push([point.x - ty * half, point.y + tx * half]);
        right.push([point.x + ty * half, point.y - tx * half]);
      }
      ctx.beginPath();
      ctx.moveTo(left[0][0], left[0][1]);
      for (const [x, y] of left) ctx.lineTo(x, y);
      for (let n = right.length - 1; n >= 0; n -= 1) ctx.lineTo(right[n][0], right[n][1]);
      ctx.closePath();
      ctx.fillStyle = pass.core ? blade.core : `rgba(${r},${g},${b},${pass.alpha * strength})`;
      ctx.globalAlpha = pass.core ? strength : 1;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawHandMarker(ctx, id, hand, now) {
    const blade = BLADES[id] ?? BLADES.pointer;
    const [r, g, b] = blade.glow;
    const size = Math.max(14, Math.min(this.width, this.height) * 0.024);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(glow(), hand.x - size * 1.6, hand.y - size * 1.6, size * 3.2, size * 3.2);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = `rgba(${r},${g},${b},0.9)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, size * (0.62 + Math.sin(now / 160) * 0.05), 0, TAU);
    ctx.stroke();
    ctx.fillStyle = blade.core;
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, size * 0.2, 0, TAU);
    ctx.fill();
  }

  draw(now = performance.now(), { showHands = true } = {}) {
    const { ctx, width, height } = this;
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (this.phase === "idle" && !this.trails.size) return;

    if (this.shake > 0.3 && !reducedMotion.matches) {
      ctx.translate(random(-1, 1) * this.shake, random(-1, 1) * this.shake);
    }

    // Juice stains under everything else.
    for (const splat of this.splats) {
      ctx.save();
      ctx.globalAlpha = 0.3 * clamp(splat.life / splat.maxLife * 1.6, 0, 1);
      ctx.translate(splat.x, splat.y);
      ctx.rotate(splat.rotation);
      ctx.drawImage(splatSprite(splat.color), -splat.size, -splat.size, splat.size * 2, splat.size * 2);
      ctx.restore();
    }

    for (const fruit of this.fruits) {
      const size = fruit.radius * 3;
      if (fruit.kind.gold) {
        ctx.globalAlpha = 0.55 + Math.sin(now / 90) * 0.2;
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(glow(), fruit.x - fruit.radius * 2.4, fruit.y - fruit.radius * 2.4, fruit.radius * 4.8, fruit.radius * 4.8);
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(fruit.x, fruit.y);
      ctx.rotate(fruit.rotation);
      ctx.drawImage(fruitSprite(fruit.kind), -size / 2, -size / 2, size, size);
      ctx.restore();
    }

    for (const piece of this.pieces) {
      const size = piece.radius * 3;
      ctx.save();
      ctx.globalAlpha = clamp(piece.life * 3, 0, 1);
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.rotation);
      ctx.drawImage(fruitSprite(piece.kind, piece.half), -size / 2, -size / 2, size, size);
      ctx.restore();
    }

    ctx.globalCompositeOperation = "lighter";
    for (const particle of this.particles) {
      const fade = clamp(particle.life / particle.maxLife * 1.5, 0, 1);
      ctx.globalAlpha = fade;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.radius * (particle.spark ? 1 : 0.6 + fade * 0.4), 0, TAU);
      ctx.fill();
      if (particle.spark) {
        ctx.globalAlpha = fade * 0.6;
        ctx.drawImage(glow(), particle.x - 9, particle.y - 9, 18, 18);
      }
    }
    for (const ring of this.rings) {
      const fade = ring.life / ring.maxLife;
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 3 * fade + 0.5;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.radius, 0, TAU);
      ctx.stroke();
    }
    for (const flash of this.flashes) {
      const fade = flash.life / flash.maxLife;
      const half = flash.length * (1.3 - fade * 0.3) / 2;
      ctx.globalAlpha = fade;
      ctx.strokeStyle = "#ffffff";
      ctx.lineCap = "round";
      ctx.lineWidth = 5 * fade + 1;
      ctx.beginPath();
      ctx.moveTo(flash.x - flash.ux * half, flash.y - flash.uy * half);
      ctx.lineTo(flash.x + flash.ux * half, flash.y + flash.uy * half);
      ctx.stroke();
    }

    for (const [id, trail] of this.trails) this.drawBlade(ctx, id, trail);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (showHands) {
      for (const [id, hand] of this.hands) {
        if (id !== "pointer") this.drawHandMarker(ctx, id, hand, now);
      }
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    for (const label of this.labels) {
      const progress = 1 - label.life / label.maxLife;
      const pop = progress < 0.12 ? 0.6 + (progress / 0.12) * 0.55 : 1.15 - Math.min(0.15, (progress - 0.12) * 0.6);
      ctx.globalAlpha = Math.min(1, label.life * 2.4);
      ctx.font = `italic 900 ${Math.round(label.size * pop)}px "Avenir Next Condensed", "Arial Narrow", system-ui, sans-serif`;
      ctx.lineWidth = Math.max(3, label.size * 0.16);
      ctx.strokeStyle = "#08131dcc";
      ctx.strokeText(label.text, label.x, label.y);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, label.x, label.y);
    }
    ctx.globalAlpha = 1;

    if (this.missFlash > 0) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const gradient = ctx.createLinearGradient(0, height, 0, height * 0.7);
      gradient.addColorStop(0, `rgba(255,80,70,${0.4 * this.missFlash})`);
      gradient.addColorStop(1, "rgba(255,80,70,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, height * 0.7, width, height * 0.3);
    }
  }
}
