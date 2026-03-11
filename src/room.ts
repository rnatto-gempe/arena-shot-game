import * as crypto from 'crypto';
import { WebSocket } from 'ws';
import { startGameLoop, stopGameLoop, clearPlayerInput } from './gameLoop';

export type RoomState = 'waiting' | 'countdown' | 'playing' | 'victory';

export interface Player {
  id: string;
  name: string;
  color: string;
  ws: WebSocket;
  ready: boolean;
  alive: boolean;
  kills: number;
  killsAllTime: number;
  roundsWon: number;
  x: number;
  y: number;
  latency: number;
}

export interface RoomSnapshot {
  state: RoomState;
  round: number;
  players: Omit<Player, 'ws'>[];
}

const MAX_PLAYERS = 8;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const COUNTDOWN_SECONDS = 5;
const VICTORY_DELAY_MS = 5000;
const MAX_ROUND_HISTORY = 20;

export interface RoundResult {
  round: number;
  winnerId: string | null;
  winnerName: string | null;
  duration: number; // ms
}

// Metrics event emitter — injected from server.ts to avoid circular import with metrics.ts
type MetricsEventFn = (event: string, data: unknown) => void;
let metricsEventEmitter: MetricsEventFn = () => {};

export function setMetricsEventEmitter(fn: MetricsEventFn): void {
  metricsEventEmitter = fn;
}

// Arena dimensions
const ARENA_W = 800;
const ARENA_H = 600;
const SPAWN_MARGIN = 50;
const MIN_SPAWN_DIST = 100;
const MAX_SPAWN_ATTEMPTS = 50;

// Fallback grid positions (up to 8 players)
const GRID_SPAWNS: { x: number; y: number }[] = [
  { x: 150, y: 150 }, { x: 650, y: 150 },
  { x: 150, y: 450 }, { x: 650, y: 450 },
  { x: 400, y: 150 }, { x: 400, y: 450 },
  { x: 150, y: 300 }, { x: 650, y: 300 },
];

function generateSpawns(count: number): { x: number; y: number }[] {
  const spawns: { x: number; y: number }[] = [];

  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < MAX_SPAWN_ATTEMPTS; attempt++) {
      const x = SPAWN_MARGIN + Math.random() * (ARENA_W - SPAWN_MARGIN * 2);
      const y = SPAWN_MARGIN + Math.random() * (ARENA_H - SPAWN_MARGIN * 2);
      const tooClose = spawns.some(s => Math.hypot(s.x - x, s.y - y) < MIN_SPAWN_DIST);
      if (!tooClose) {
        spawns.push({ x, y });
        placed = true;
        break;
      }
    }
    if (!placed) {
      // Fall back to grid for this slot
      spawns.push(GRID_SPAWNS[i % GRID_SPAWNS.length]);
    }
  }

  return spawns;
}

class Room {
  state: RoomState = 'waiting';
  round = 0;
  players: Player[] = [];
  roundHistory: RoundResult[] = [];

  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private countdownValue = 0;
  private victoryTimer: ReturnType<typeof setTimeout> | null = null;
  private roundStartTime = 0;

  send(ws: WebSocket, type: string, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }

  broadcast(type: string, payload: unknown, exclude?: WebSocket): void {
    const msg = JSON.stringify({ type, payload });
    for (const p of this.players) {
      if (p.ws !== exclude && p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(msg);
      }
    }
  }

  snapshot(): RoomSnapshot {
    return {
      state: this.state,
      round: this.round,
      players: this.players.map(({ ws: _ws, ...rest }) => rest),
    };
  }

  broadcastRoomState(): void {
    const snap = this.snapshot();
    for (const p of this.players) {
      this.send(p.ws, 'room_state', snap);
    }
  }

  private cancelCountdown(): void {
    if (this.countdownTimer !== null) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  private startCountdown(): void {
    this.state = 'countdown';
    this.countdownValue = COUNTDOWN_SECONDS;
    this.broadcast('countdown', { count: this.countdownValue });

    this.countdownTimer = setInterval(() => {
      this.countdownValue--;
      if (this.countdownValue > 0) {
        this.broadcast('countdown', { count: this.countdownValue });
      } else {
        this.cancelCountdown();
        this.startRound();
      }
    }, 1000);
  }

  startRound(): void {
    this.state = 'playing';
    this.round++;

    // Mark all connected players as alive for this round
    for (const p of this.players) {
      p.alive = true;
      p.kills = 0;
    }

    // Assign spawn positions
    const spawns = generateSpawns(this.players.length);
    const spawnMap: Record<string, { x: number; y: number }> = {};
    this.players.forEach((p, i) => {
      p.x = spawns[i].x;
      p.y = spawns[i].y;
      spawnMap[p.id] = { x: p.x, y: p.y };
    });

    this.broadcast('round_start', {
      round: this.round,
      spawns: spawnMap,
      players: this.players.map(p => ({ id: p.id, name: p.name, color: p.color, x: p.x, y: p.y })),
    });

    this.roundStartTime = Date.now();
    this.emitMetricsEvent('round_start', {
      round: this.round,
      playerCount: this.players.length,
      timestamp: this.roundStartTime,
    });
    startGameLoop();
  }

  endRound(winnerId: string | null): void {
    if (this.state !== 'playing') return;
    this.state = 'victory';
    stopGameLoop();

    const winner = winnerId ? this.players.find(p => p.id === winnerId) : null;
    if (winner) winner.roundsWon++;

    const duration = Date.now() - this.roundStartTime;
    const result: RoundResult = {
      round: this.round,
      winnerId,
      winnerName: winner?.name ?? null,
      duration,
    };

    if (this.roundHistory.length >= MAX_ROUND_HISTORY) {
      this.roundHistory.shift();
    }
    this.roundHistory.push(result);

    const scores = this.players.map(p => ({
      id: p.id,
      name: p.name,
      kills: p.kills,
      killsAllTime: p.killsAllTime,
      roundsWon: p.roundsWon,
    }));

    this.broadcast('round_end', {
      winnerId,
      winnerName: winner?.name ?? null,
      round: this.round,
      duration,
      scores,
    });

    this.emitMetricsEvent('round_end', {
      winnerName: winner?.name ?? null,
      round: this.round,
      duration,
      timestamp: Date.now(),
    });

    this.victoryTimer = setTimeout(() => {
      this.victoryTimer = null;
      if (this.players.length === 0) return;

      // Reset players for next round
      for (const p of this.players) {
        p.alive = true;
        p.kills = 0;
        p.ready = false;
      }

      this.state = 'waiting';
      this.broadcastRoomState();
    }, VICTORY_DELAY_MS);
  }

  private checkCountdownConditions(): void {
    const allReady = this.players.length >= 2 && this.players.every(p => p.ready);
    if (allReady && this.state === 'waiting') {
      this.startCountdown();
    }
  }

  join(ws: WebSocket, payload: unknown): void {
    if (this.players.length >= MAX_PLAYERS) {
      this.send(ws, 'error', { message: 'Room is full' });
      ws.close();
      return;
    }

    const raw = payload as { name?: unknown; color?: unknown };
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 12) : 'Player';
    const color = typeof raw.color === 'string' && HEX_COLOR_RE.test(raw.color)
      ? raw.color
      : '#ffffff';

    const player: Player = {
      id: crypto.randomBytes(4).toString('hex'),
      name,
      color,
      ws,
      ready: false,
      alive: this.state !== 'playing',
      kills: 0,
      killsAllTime: 0,
      roundsWon: 0,
      x: 400,
      y: 300,
      latency: 0,
    };

    this.players.push(player);

    // If joining during countdown, cancel and return to waiting
    if (this.state === 'countdown') {
      this.cancelCountdown();
      this.state = 'waiting';
    }

    this.send(ws, 'welcome', { id: player.id, name: player.name, color: player.color });
    this.broadcast('player_joined', { id: player.id, name: player.name, color: player.color }, ws);
    this.broadcastRoomState();

    this.emitMetricsEvent('player_joined', {
      playerId: player.id,
      playerName: player.name,
      timestamp: Date.now(),
    });
  }

  leave(ws: WebSocket): void {
    const idx = this.players.findIndex(p => p.ws === ws);
    if (idx === -1) return;
    const [player] = this.players.splice(idx, 1);
    clearPlayerInput(player.id);
    this.broadcast('player_left', { id: player.id, name: player.name });
    this.emitMetricsEvent('player_left', {
      playerId: player.id,
      playerName: player.name,
      timestamp: Date.now(),
    });

    // Cancel countdown if not enough players remain
    if (this.state === 'countdown' && this.players.length < 2) {
      this.cancelCountdown();
      this.state = 'waiting';
      this.broadcastRoomState();
    }
  }

  markReady(ws: WebSocket): void {
    const player = this.findBySocket(ws);
    if (!player) return;
    player.ready = true;
    this.broadcastRoomState();
    this.checkCountdownConditions();
  }

  findBySocket(ws: WebSocket): Player | undefined {
    return this.players.find(p => p.ws === ws);
  }

  emitMetricsEvent(event: string, data: unknown): void {
    metricsEventEmitter(event, data);
  }
}

export const room = new Room();
