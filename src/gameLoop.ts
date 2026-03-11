import { room } from './room';

const TICK_MS = 50; // 20 ticks/s
const PLAYER_SPEED = 200; // px/s
const PLAYER_RADIUS = 15;
const ARENA_W = 800;
const ARENA_H = 600;

export interface InputState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

// Stored last input per player id
const playerInputs = new Map<string, InputState>();

let tickCounter = 0;
let loopTimer: ReturnType<typeof setInterval> | null = null;

export function setPlayerInput(playerId: string, input: InputState): void {
  playerInputs.set(playerId, input);
}

export function clearPlayerInput(playerId: string): void {
  playerInputs.delete(playerId);
}

export function startGameLoop(): void {
  if (loopTimer !== null) return;
  tickCounter = 0;
  loopTimer = setInterval(tick, TICK_MS);
}

export function stopGameLoop(): void {
  if (loopTimer !== null) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
}

export function getCurrentTick(): number {
  return tickCounter;
}

function tick(): void {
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

  // Send game_update to all players
  room.broadcast('game_update', {
    tick: tickCounter,
    players: room.players.map(p => ({
      id: p.id,
      x: p.x,
      y: p.y,
      alive: p.alive,
    })),
    bullets: [], // populated in US-006
  });
}
