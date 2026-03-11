import { room } from './room';
import { recordTickDuration } from './metrics';

const TICK_MS = 50; // 20 ticks/s
const PLAYER_SPEED = 200; // px/s
const PLAYER_RADIUS = 15;
const BULLET_RADIUS = 3;
const COLLISION_THRESHOLD = PLAYER_RADIUS + BULLET_RADIUS; // 18px
const BULLET_SPEED = 600; // px/s
const BULLET_COOLDOWN_MS = 500;
const ARENA_W = 800;
const ARENA_H = 600;
const BROADCAST_EVERY_N_TICKS = 2; // Send network update every 2 ticks (10/s instead of 20/s)

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export interface Bullet {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

// Stored last input per player id
const playerInputs = new Map<string, InputState>();
// Last shot timestamp per player id
const lastShotAt = new Map<string, number>();
// Active bullets
export const bullets: Bullet[] = [];

let tickCounter = 0;
let loopTimer: ReturnType<typeof setInterval> | null = null;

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
    id: Math.random().toString(36).slice(2, 10),
    ownerId: playerId,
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
  const dt = TICK_MS / 1000; // seconds

  // Process movement for each alive player
  for (const player of room.players) {
    if (!player.alive) continue;
    const input = playerInputs.get(player.id);
    if (!input) continue;

    let dx = 0;
    let dy = 0;
    if (input.up) dy -= 1;
    if (input.down) dy += 1;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;

    // Normalize diagonal movement
    if (dx !== 0 && dy !== 0) {
      const inv = 1 / Math.sqrt(2);
      dx *= inv;
      dy *= inv;
    }

    player.x += dx * PLAYER_SPEED * dt;
    player.y += dy * PLAYER_SPEED * dt;

    // Clamp to arena bounds
    player.x = Math.max(PLAYER_RADIUS, Math.min(ARENA_W - PLAYER_RADIUS, player.x));
    player.y = Math.max(PLAYER_RADIUS, Math.min(ARENA_H - PLAYER_RADIUS, player.y));
  }

  // Move bullets and remove out-of-bounds
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < 0 || b.x > ARENA_W || b.y < 0 || b.y > ARENA_H) {
      bullets.splice(i, 1);
    }
  }

  // Collision detection: bullets vs players
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    for (const player of room.players) {
      if (!player.alive) continue;
      if (player.id === b.ownerId) continue;
      const dist = Math.hypot(player.x - b.x, player.y - b.y);
      if (dist < COLLISION_THRESHOLD) {
        // Kill player
        player.alive = false;
        bullets.splice(i, 1);

        // Find killer
        const killer = room.players.find(p => p.id === b.ownerId);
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
          x: player.x,
          y: player.y,
        });

        // Notify metrics subscribers about the kill event
        room.emitMetricsEvent('player_died', {
          playerId: player.id,
          victimName: player.name,
          killerId: b.ownerId,
          killerName: killer?.name ?? '',
          timestamp: Date.now(),
        });

        break; // bullet consumed
      }
    }
  }

  recordTickDuration(Date.now() - tickStart);

  // Round-end check
  const alivePlayers = room.players.filter(p => p.alive);
  if (alivePlayers.length <= 1) {
    const winnerId = alivePlayers.length === 1 ? alivePlayers[0].id : null;
    room.endRound(winnerId);
    // game_update is skipped — state is now 'victory'
    return;
  }

  // Only broadcast every N ticks to reduce bandwidth
  if (tickCounter % BROADCAST_EVERY_N_TICKS !== 0) return;

  // Send game_update — compact payload (only alive players, short keys)
  room.broadcast('game_update', {
    t: tickCounter,
    p: room.players.map(p => ({
      i: p.id,
      x: Math.round(p.x),
      y: Math.round(p.y),
      a: p.alive,
      c: p.color,
      n: p.name,
    })),
    b: bullets.map(b => ({
      i: b.id,
      o: b.ownerId,
      x: Math.round(b.x),
      y: Math.round(b.y),
      g: b.angle,
      c: room.players.find(p => p.id === b.ownerId)?.color ?? '#fff',
    })),
  });
}
