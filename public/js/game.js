/** @module game — Canvas rendering (optimized) */

const BULLET_RADIUS = 4;
const PLAYER_SPEED = 200;
const ARENA_W = 800;
const ARENA_H = 600;
const PLAYER_RADIUS = 15;
const TWO_PI = Math.PI * 2;

/** Current ping in ms */
let currentPing = 0;

export function setPing(ms) { currentPing = ms; }

/** @type {HTMLCanvasElement} */
let canvas = null;
/** @type {CanvasRenderingContext2D} */
let ctx = null;

// ─── State ──────────────────────────────────────────────────────────────────

/** @type {Map<string, {x:number,y:number,px:number,py:number,alive:boolean,color:string,name:string}>} */
const playerMap = new Map();

/** @type {Map<string, {x:number,y:number,px:number,py:number,angle:number,color:string}>} */
const bulletMap = new Map();

/** Current tick arrays (raw from server) */
let currentPlayers = [];
let currentBullets = [];

let lastTickTime = 0;
let tickInterval = 100; // 10 updates/s default

/** @type {string|null} */
let myId = null;

/** @type {Array} */
let particles = [];

let rafId = null;
let lastFrameTime = 0;

/** Client-side prediction */
const localInput = { up: false, down: false, left: false, right: false };

/** @type {() => string|null} */
let getMyIdFn = null;

/** @type {Map<string,{color:string,name:string}>} Player info from round_start */
const playerInfo = new Map();

/** @type {Set<string>} */
const deadPlayers = new Set();

// ─── API ────────────────────────────────────────────────────────────────────

export function initGame(canvasEl, getMyId) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  getMyIdFn = getMyId;
  rafId = requestAnimationFrame(renderLoop);
}

export function destroyGame() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
}

/**
 * Cache player info (color, name) from round_start — sent once
 * @param {Array<{id:string,name:string,color:string}>} players
 */
export function setPlayerInfo(players) {
  playerInfo.clear();
  for (const p of players) {
    playerInfo.set(p.id, { color: p.color, name: p.name });
  }
}

/**
 * Apply compact game_update from server
 * Arrays format: players=[[id,x,y,alive],...], bullets=[[id,x,y,angle,color],...]
 */
export function applyGameUpdate(update) {
  const now = performance.now();
  if (lastTickTime > 0) {
    const delta = now - lastTickTime;
    tickInterval = tickInterval * 0.8 + delta * 0.2;
  }
  lastTickTime = now;
  myId = getMyIdFn ? getMyIdFn() : null;

  // Update player positions (store previous for interpolation)
  const newPlayerIds = new Set();
  currentPlayers = update.players;
  for (const p of update.players) {
    newPlayerIds.add(p.id);
    const existing = playerMap.get(p.id);
    const info = playerInfo.get(p.id);
    if (existing) {
      existing.px = existing.x;
      existing.py = existing.y;
      // Don't overwrite local player position (client prediction handles it)
      if (p.id === myId) {
        // Blend server correction gently
        existing.x = existing.x * 0.8 + p.x * 0.2;
        existing.y = existing.y * 0.8 + p.y * 0.2;
      } else {
        existing.x = p.x;
        existing.y = p.y;
      }
      existing.alive = p.alive;
    } else {
      playerMap.set(p.id, {
        x: p.x, y: p.y, px: p.x, py: p.y,
        alive: p.alive,
        color: info?.color || p.color || '#fff',
        name: info?.name || p.name || '',
      });
    }
  }
  // Remove disconnected players
  for (const id of playerMap.keys()) {
    if (!newPlayerIds.has(id)) playerMap.delete(id);
  }

  // Update bullets
  const newBulletIds = new Set();
  currentBullets = update.bullets;
  for (const b of update.bullets) {
    newBulletIds.add(b.id);
    const existing = bulletMap.get(b.id);
    if (existing) {
      existing.px = existing.x;
      existing.py = existing.y;
      existing.x = b.x;
      existing.y = b.y;
    } else {
      bulletMap.set(b.id, {
        x: b.x, y: b.y, px: b.x, py: b.y,
        angle: b.angle, color: b.color,
      });
    }
  }
  for (const id of bulletMap.keys()) {
    if (!newBulletIds.has(id)) bulletMap.delete(id);
  }
}

export function spawnDeathParticles(x, y, color) {
  const count = 8;
  const now = performance.now();
  for (let i = 0; i < count; i++) {
    const angle = (TWO_PI * i) / count + Math.random() * 0.3;
    const speed = 60 + Math.random() * 80;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color, startTime: now, duration: 300,
    });
  }
}

export function markPlayerDead(id) { deadPlayers.add(id); }
export function clearDeadPlayers() { deadPlayers.clear(); }

export function getLocalPlayerPos() {
  if (!myId) return null;
  const p = playerMap.get(myId);
  return p ? { x: p.x, y: p.y } : null;
}

export function setLocalInput(keys) {
  localInput.up = keys.up;
  localInput.down = keys.down;
  localInput.left = keys.left;
  localInput.right = keys.right;
}

// ─── Render Loop ────────────────────────────────────────────────────────────

function renderLoop(timestamp) {
  rafId = requestAnimationFrame(renderLoop);

  // Client-side prediction for local player
  if (lastFrameTime > 0 && myId) {
    const dt = (timestamp - lastFrameTime) / 1000;
    const me = playerMap.get(myId);
    if (me && me.alive !== false) {
      let dx = 0, dy = 0;
      if (localInput.up) dy -= 1;
      if (localInput.down) dy += 1;
      if (localInput.left) dx -= 1;
      if (localInput.right) dx += 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.7071; dy *= 0.7071; }
      if (dx !== 0 || dy !== 0) {
        me.x = Math.max(PLAYER_RADIUS, Math.min(ARENA_W - PLAYER_RADIUS, me.x + dx * PLAYER_SPEED * dt));
        me.y = Math.max(PLAYER_RADIUS, Math.min(ARENA_H - PLAYER_RADIUS, me.y + dy * PLAYER_SPEED * dt));
      }
    }
  }
  lastFrameTime = timestamp;

  render(timestamp);
}

function render(timestamp) {
  const dpr = window.devicePixelRatio || 1;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Clear
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);

  const alpha = computeAlpha();

  // Draw bullets (batch — same lineWidth)
  ctx.lineWidth = 2;
  for (const [, b] of bulletMap) {
    drawBullet(b, alpha);
  }

  // Draw players
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.font = '12px monospace';
  ctx.textAlign = 'center';
  for (const [id, p] of playerMap) {
    if (deadPlayers.has(id) || p.alive === false) continue;
    drawPlayer(p, id === myId, alpha);
  }

  // Particles
  if (particles.length > 0) updateAndDrawParticles(timestamp);

  // HUD
  let alive = 0;
  for (const [id, p] of playerMap) {
    if (!deadPlayers.has(id) && p.alive !== false) alive++;
  }
  ctx.fillStyle = '#fff';
  ctx.font = '14px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`Vivos: ${alive}/${playerMap.size}`, 10, 24);

  // Ping indicator (top-right)
  const pingColor = currentPing < 80 ? '#44ff44' : currentPing < 150 ? '#ffff44' : '#ff4444';
  ctx.textAlign = 'right';
  ctx.fillStyle = pingColor;
  ctx.fillText(`${currentPing}ms`, ARENA_W - 10, 24);

  ctx.restore();
}

function computeAlpha() {
  if (lastTickTime === 0) return 1;
  const elapsed = performance.now() - lastTickTime;
  return Math.min(1, elapsed / tickInterval);
}

function drawPlayer(p, isLocal, alpha) {
  let x = p.x, y = p.y;
  // Interpolate remote players
  if (!isLocal && alpha < 1) {
    x = p.px + (p.x - p.px) * alpha;
    y = p.py + (p.y - p.py) * alpha;
  }

  ctx.beginPath();
  ctx.arc(x, y, PLAYER_RADIUS, 0, TWO_PI);
  ctx.fillStyle = p.color || '#fff';
  ctx.fill();
  ctx.stroke(); // strokeStyle already set to #fff

  ctx.fillStyle = '#fff';
  ctx.fillText(p.name || '', x, y - 21);
}

function drawBullet(b, alpha) {
  let x = b.x, y = b.y;
  if (alpha < 1) {
    x = b.px + (b.x - b.px) * alpha;
    y = b.py + (b.y - b.py) * alpha;
  }

  const trailX = x - Math.cos(b.angle) * 12;
  const trailY = y - Math.sin(b.angle) * 12;

  // Trail
  ctx.beginPath();
  ctx.moveTo(trailX, trailY);
  ctx.lineTo(x, y);
  ctx.strokeStyle = b.color || '#fff';
  ctx.globalAlpha = 0.5;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Dot
  ctx.beginPath();
  ctx.arc(x, y, BULLET_RADIUS, 0, TWO_PI);
  ctx.fillStyle = b.color || '#fff';
  ctx.fill();
}

function updateAndDrawParticles(timestamp) {
  let writeIdx = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const elapsed = timestamp - p.startTime;
    if (elapsed >= p.duration) continue;
    const t = elapsed / p.duration;
    p.x += p.vx * 0.016;
    p.y += p.vy * 0.016;

    ctx.beginPath();
    ctx.arc(p.x, p.y, 4 * (1 - t * 0.5), 0, TWO_PI);
    ctx.fillStyle = p.color;
    ctx.globalAlpha = 1 - t;
    ctx.fill();
    ctx.globalAlpha = 1;

    particles[writeIdx++] = p;
  }
  particles.length = writeIdx;
}
