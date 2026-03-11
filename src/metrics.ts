import { room } from './room';
import { bullets, getCurrentTick } from './gameLoop';

const SERVER_START = Date.now();

// Tick duration tracking
const TICK_HISTORY_SIZE = 100;
const tickDurations: number[] = [];
let peakTickDuration = 0;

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
