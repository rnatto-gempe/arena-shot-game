import { WebSocket } from 'ws';
import { room } from './room';
import { recordTickDuration } from './metrics';

const TICK_MS = 50; // 20 ticks/s
const PLAYER_SPEED = 200; // px/s
const PLAYER_RADIUS = 15;
const BULLET_RADIUS = 3;
const COLLISION_DIST_SQ = (PLAYER_RADIUS + BULLET_RADIUS) ** 2; // squared for fast check
const BULLET_SPEED = 600; // px/s
const BULLET_COOLDOWN_MS = 500;
const ARENA_W = 800;
const ARENA_H = 600;
const BROADCAST_EVERY_N_TICKS = 2; // 10 network updates/s
const INV_SQRT2 = 1 / Math.sqrt(2);

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export interface Bullet {
  id: string;
  ownerId: string;
  ownerColor: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

const playerInputs = new Map<string, InputState>();
const lastShotAt = new Map<string, number>();
export const bullets: Bullet[] = [];

let tickCounter = 0;
let loopTimer: ReturnType<typeof setInterval> | null = null;
let bulletIdCounter = 0;

export function setPlayerInput(playerId: string, input: InputState): void {
  playerInputs.set(playerId, input);
}

export function clearPlayerInput(playerId: string): void {
  playerInputs.delete(playerId);
  lastShotAt.delete(playerId);
}

export function startGameLoop(): void {
  if (loopTimer !== null) return;
  tickCounter = 0;
  bulletIdCounter = 0;
  bullets.length = 0;
  loopTimer = setInterval(tick, TICK_MS);
}

export function stopGameLoop(): void {
  if (loopTimer !== null) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  bullets.length = 0;
}

export function getCurrentTick(): number {
  return tickCounter;
}

export function shoot(playerId: string, angle: number): void {
  if (room.state !== 'playing') return;
  const player = room.players.find(p => p.id === playerId);
  if (!player || !player.alive) return;

  const now = Date.now();
  const last = lastShotAt.get(playerId) ?? 0;
  if (now - last < BULLET_COOLDOWN_MS) return;
  lastShotAt.set(playerId, now);

  bullets.push({
    id: String(++bulletIdCounter),
    ownerId: playerId,
    ownerColor: player.color,
    x: player.x,
    y: player.y,
    vx: Math.cos(angle) * BULLET_SPEED,
    vy: Math.sin(angle) * BULLET_SPEED,
    angle,
  });
}

function tick(): void {
  const tickStart = Date.now();

  if (room.state !== 'playing') {
    stopGameLoop();
    return;
  }

  tickCounter++;
  const dt = TICK_MS / 1000;

  // ─── Movement ─────────────────────────────────────────────
  const players = room.players;
  for (let pi = 0; pi < players.length; pi++) {
    const player = players[pi];
    if (!player.alive) continue;
    const input = playerInputs.get(player.id);
    if (!input) continue;

    let dx = 0;
    let dy = 0;
    if (input.up) dy -= 1;
    if (input.down) dy += 1;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;

    if (dx !== 0 && dy !== 0) {
      dx *= INV_SQRT2;
      dy *= INV_SQRT2;
    }

    player.x += dx * PLAYER_SPEED * dt;
    player.y += dy * PLAYER_SPEED * dt;

    // Clamp
    if (player.x < PLAYER_RADIUS) player.x = PLAYER_RADIUS;
    else if (player.x > ARENA_W - PLAYER_RADIUS) player.x = ARENA_W - PLAYER_RADIUS;
    if (player.y < PLAYER_RADIUS) player.y = PLAYER_RADIUS;
    else if (player.y > ARENA_H - PLAYER_RADIUS) player.y = ARENA_H - PLAYER_RADIUS;
  }

  // ─── Bullet movement (swap-and-pop for removal) ───────────
  let bulletCount = bullets.length;
  for (let i = bulletCount - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < 0 || b.x > ARENA_W || b.y < 0 || b.y > ARENA_H) {
      bullets[i] = bullets[--bulletCount];
    }
  }
  bullets.length = bulletCount;

  // ─── Collision (squared distance, no sqrt) ────────────────
  bulletCount = bullets.length;
  for (let i = bulletCount - 1; i >= 0; i--) {
    const b = bullets[i];
    for (let pi = 0; pi < players.length; pi++) {
      const player = players[pi];
      if (!player.alive || player.id === b.ownerId) continue;
      const ddx = player.x - b.x;
      const ddy = player.y - b.y;
      if (ddx * ddx + ddy * ddy < COLLISION_DIST_SQ) {
        player.alive = false;
        // Swap-and-pop bullet
        bullets[i] = bullets[--bulletCount];

        const killer = players.find(p => p.id === b.ownerId);
        if (killer) {
          killer.kills++;
          killer.killsAllTime++;
        }

        room.broadcast('player_died', {
          playerId: player.id,
          playerName: player.name,
          playerColor: player.color,
          killerId: b.ownerId,
          killerName: killer?.name ?? '',
          killerColor: killer?.color ?? '#fff',
          x: Math.round(player.x),
          y: Math.round(player.y),
        });

        room.emitMetricsEvent('player_died', {
          playerId: player.id,
          victimName: player.name,
          killerId: b.ownerId,
          killerName: killer?.name ?? '',
          timestamp: Date.now(),
        });

        break;
      }
    }
  }
  bullets.length = bulletCount;

  recordTickDuration(Date.now() - tickStart);

  // ─── Round-end check ──────────────────────────────────────
  let aliveCount = 0;
  let lastAlive: typeof players[0] | null = null;
  for (let i = 0; i < players.length; i++) {
    if (players[i].alive) {
      aliveCount++;
      lastAlive = players[i];
    }
  }
  if (aliveCount <= 1) {
    room.endRound(lastAlive?.id ?? null);
    return;
  }

  // ─── Broadcast (stringify once, send raw to all) ──────────
  if (tickCounter % BROADCAST_EVERY_N_TICKS !== 0) return;

  const msg = JSON.stringify({
    type: 'game_update',
    payload: {
      t: tickCounter,
      p: players.map(p => [p.id, Math.round(p.x), Math.round(p.y), p.alive ? 1 : 0]),
      b: bullets.map(b => [b.id, Math.round(b.x), Math.round(b.y), b.angle, b.ownerColor]),
    },
  });

  for (let i = 0; i < players.length; i++) {
    const ws = players[i].ws;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(msg);
    }
  }
}
