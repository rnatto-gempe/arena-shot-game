import { WebSocket } from 'ws';
import { room } from './room';
import { bullets, getCurrentTick } from './gameLoop';

const SERVER_START = Date.now();
const MAX_SUBSCRIBERS = 5;
const METRICS_INTERVAL_MS = 1000;

// Tick duration tracking
const TICK_HISTORY_SIZE = 100;
const tickDurations: number[] = [];
let peakTickDuration = 0;

// Metrics subscribers (do NOT appear as room players)
const subscribers = new Set<WebSocket>();
let metricsTimer: ReturnType<typeof setInterval> | null = null;

export function recordTickDuration(ms: number): void {
  tickDurations.push(ms);
  if (tickDurations.length > TICK_HISTORY_SIZE) tickDurations.shift();
  if (ms > peakTickDuration) peakTickDuration = ms;
}

export function buildMetricsSnapshot(): object {
  const mem = process.memoryUsage();
  const avgTick = tickDurations.length > 0
    ? tickDurations.reduce((a, b) => a + b, 0) / tickDurations.length
    : 0;

  return {
    server: {
      uptimeMs: Date.now() - SERVER_START,
      tickRate: 20,
      currentTick: getCurrentTick(),
      avgTickDurationMs: Math.round(avgTick * 100) / 100,
      peakTickDurationMs: peakTickDuration,
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
        external: mem.external,
      },
    },
    room: {
      state: room.state,
      round: room.round,
      playerCount: room.players.length,
      alivePlayers: room.players.filter(p => p.alive).length,
      activeBullets: bullets.length,
      players: room.players.map(p => ({
        id: p.id,
        name: p.name,
        color: p.color,
        alive: p.alive,
        kills: p.kills,
        killsAllTime: p.killsAllTime,
        roundsWon: p.roundsWon,
        latency: p.latency,
      })),
    },
    roundHistory: room.roundHistory,
  };
}

function sendToSubscriber(ws: WebSocket, type: string, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

function broadcastMetrics(): void {
  if (subscribers.size === 0) return;
  const snapshot = buildMetricsSnapshot();
  for (const ws of subscribers) {
    sendToSubscriber(ws, 'metrics_update', snapshot);
  }
}

function ensureMetricsTimer(): void {
  if (metricsTimer === null) {
    metricsTimer = setInterval(broadcastMetrics, METRICS_INTERVAL_MS);
  }
}

function maybeStopMetricsTimer(): void {
  if (subscribers.size === 0 && metricsTimer !== null) {
    clearInterval(metricsTimer);
    metricsTimer = null;
  }
}

export function addMetricsSubscriber(ws: WebSocket): boolean {
  if (subscribers.size >= MAX_SUBSCRIBERS) return false;
  subscribers.add(ws);
  ensureMetricsTimer();
  return true;
}

export function removeMetricsSubscriber(ws: WebSocket): void {
  subscribers.delete(ws);
  maybeStopMetricsTimer();
}

export function isMetricsSubscriber(ws: WebSocket): boolean {
  return subscribers.has(ws);
}

export function sendMetricsEvent(type: string, data: unknown): void {
  if (subscribers.size === 0) return;
  for (const ws of subscribers) {
    sendToSubscriber(ws, 'metrics_event', { event: type, ...( data as object) });
  }
}
