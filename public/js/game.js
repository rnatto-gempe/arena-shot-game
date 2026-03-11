/** @module game — Canvas rendering */

const BULLET_RADIUS = 4;

/** @type {HTMLCanvasElement} */
let canvas = null;
/** @type {CanvasRenderingContext2D} */
let ctx = null;

/** @type {object} Game state snapshot from last game_update */
let gameState = {
  players: [],
  bullets: [],
  tick: 0,
};

/** @type {object} Previous game state for interpolation */
let prevState = {
  players: [],
  bullets: [],
  tick: 0,
};

/** Timestamp (ms) when the last game_update arrived */
let lastTickTime = 0;
/** Estimated tick interval in ms (default 50ms = 20 ticks/s) */
let tickInterval = 50;

/** @type {string|null} My player id */
let myId = null;

/** @type {Array} Active particle effects */
let particles = [];

/** @type {number} rAF handle */
let rafId = null;

/** Client-side prediction state */
const localInput = { up: false, down: false, left: false, right: false };
const PLAYER_SPEED = 200; // must match server
const ARENA_W = 800;
const ARENA_H = 600;
const PLAYER_RADIUS = 15;
let lastFrameTime = 0;

/**
 * @param {HTMLCanvasElement} canvasEl
 * @param {() => string|null} getMyId
 */
export function initGame(canvasEl, getMyId) {
  canvas = canvasEl;
  ctx = canvas.getContext('2d');
  getMyIdFn = getMyId;
  rafId = requestAnimationFrame(renderLoop);
}

/** @type {() => string|null} */
let getMyIdFn = null;

export function destroyGame() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

/**
 * Update game state from server
 * @param {object} update
 */
export function applyGameUpdate(update) {
  prevState = { ...gameState, players: [...gameState.players], bullets: [...gameState.bullets] };
  const now = performance.now();
  if (lastTickTime > 0) {
    const delta = now - lastTickTime;
    // Smooth estimate: weighted average to avoid jitter
    tickInterval = tickInterval * 0.8 + delta * 0.2;
  }
  lastTickTime = now;
  gameState = update;
  myId = getMyIdFn ? getMyIdFn() : null;
}

/**
 * Spawn death particles
 * @param {number} x
 * @param {number} y
 * @param {string} color
 */
export function spawnDeathParticles(x, y, color) {
  const count = 8 + Math.floor(Math.random() * 5);
  const now = performance.now();
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
    const speed = 60 + Math.random() * 80;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
      startTime: now,
      duration: 300,
    });
  }
}

/** @type {Set<string>} IDs of dead players to hide after particle anim */
const deadPlayers = new Set();

/**
 * Mark player as dead (hide after particle animation)
 * @param {string} id
 */
export function markPlayerDead(id) {
  deadPlayers.add(id);
}

export function clearDeadPlayers() {
  deadPlayers.clear();
}

/**
 * Get local player position for mouse angle calculation
 * @returns {{x: number, y: number}|null}
 */
export function getLocalPlayerPos() {
  if (!myId) return null;
  const player = gameState.players.find((p) => p.id === myId);
  return player ? { x: player.x, y: player.y } : null;
}

/**
 * Feed local input keys for client-side prediction
 * @param {{ up: boolean, down: boolean, left: boolean, right: boolean }} keys
 */
export function setLocalInput(keys) {
  localInput.up = keys.up;
  localInput.down = keys.down;
  localInput.left = keys.left;
  localInput.right = keys.right;
}

function renderLoop(timestamp) {
  rafId = requestAnimationFrame(renderLoop);

  // Client-side prediction: move local player instantly
  if (lastFrameTime > 0 && myId) {
    const dt = (timestamp - lastFrameTime) / 1000;
    const me = gameState.players.find((p) => p.id === myId);
    if (me && me.alive !== false) {
      let dx = 0, dy = 0;
      if (localInput.up) dy -= 1;
      if (localInput.down) dy += 1;
      if (localInput.left) dx -= 1;
      if (localInput.right) dx += 1;
      if (dx !== 0 && dy !== 0) { dx *= 0.7071; dy *= 0.7071; }
      me.x = Math.max(PLAYER_RADIUS, Math.min(ARENA_W - PLAYER_RADIUS, me.x + dx * PLAYER_SPEED * dt));
      me.y = Math.max(PLAYER_RADIUS, Math.min(ARENA_H - PLAYER_RADIUS, me.y + dy * PLAYER_SPEED * dt));
    }
  }
  lastFrameTime = timestamp;

  render(timestamp);
}

function render(timestamp) {
  const dpr = window.devicePixelRatio || 1;
  const W = 800;
  const H = 600;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Clear
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(0, 0, W, H);

  // Compute interpolation factor
  const alpha = computeAlpha();

  // Draw bullets
  for (const bullet of gameState.bullets) {
    drawBullet(bullet, alpha);
  }

  // Draw players
  for (const player of gameState.players) {
    if (deadPlayers.has(player.id)) continue;
    drawPlayer(player, alpha);
  }

  // Draw particles
  updateAndDrawParticles(timestamp);

  // HUD
  const alive = gameState.players.filter((p) => !deadPlayers.has(p.id)).length;
  const total = gameState.players.length;
  ctx.fillStyle = '#fff';
  ctx.font = '14px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`Vivos: ${alive}/${total}`, 10, 24);

  ctx.restore();
}

function computeAlpha() {
  if (lastTickTime === 0) return 1;
  const elapsed = performance.now() - lastTickTime;
  return Math.min(1, elapsed / tickInterval);
}

function drawPlayer(player, alpha) {
  const prev = prevState.players.find((p) => p.id === player.id);
  let x = player.x;
  let y = player.y;
  if (prev && alpha < 1) {
    x = prev.x + (player.x - prev.x) * alpha;
    y = prev.y + (player.y - prev.y) * alpha;
  }

  ctx.beginPath();
  ctx.arc(x, y, 15, 0, Math.PI * 2);
  ctx.fillStyle = player.color || '#fff';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Name — 20px above player center (i.e., above the circle top at y-15)
  ctx.fillStyle = '#fff';
  ctx.font = '12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(player.name || '', x, y - 15 - 6);
}

function drawBullet(bullet, alpha) {
  const prev = prevState.bullets ? prevState.bullets.find((b) => b.id === bullet.id) : null;
  let x = bullet.x;
  let y = bullet.y;
  if (prev && alpha < 1) {
    x = prev.x + (bullet.x - prev.x) * alpha;
    y = prev.y + (bullet.y - prev.y) * alpha;
  }

  const trailLen = 12;
  const trailX = x - Math.cos(bullet.angle) * trailLen;
  const trailY = y - Math.sin(bullet.angle) * trailLen;

  // Trail line
  ctx.beginPath();
  ctx.moveTo(trailX, trailY);
  ctx.lineTo(x, y);
  ctx.strokeStyle = bullet.color || '#fff';
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.5;
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Bullet head dot
  ctx.beginPath();
  ctx.arc(x, y, BULLET_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = bullet.color || '#fff';
  ctx.fill();
}

function updateAndDrawParticles(timestamp) {
  const toRemove = [];
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const elapsed = timestamp - p.startTime;
    if (elapsed >= p.duration) {
      toRemove.push(i);
      continue;
    }
    const t = elapsed / p.duration;
    const dt = 0.016; // approx per-frame dt
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const alpha = 1 - t;
    const radius = 4 * (1 - t * 0.5);

    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Remove finished particles (reverse to preserve indices)
  for (let i = toRemove.length - 1; i >= 0; i--) {
    particles.splice(toRemove[i], 1);
  }
}
