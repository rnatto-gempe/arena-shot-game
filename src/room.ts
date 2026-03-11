import * as crypto from 'crypto';
import { WebSocket } from 'ws';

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

class Room {
  state: RoomState = 'waiting';
  round = 0;
  players: Player[] = [];

  private send(ws: WebSocket, type: string, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  }

  private broadcast(type: string, payload: unknown, exclude?: WebSocket): void {
    for (const p of this.players) {
      if (p.ws !== exclude) {
        this.send(p.ws, type, payload);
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

    // welcome the joining player
    this.send(ws, 'welcome', { id: player.id });

    // notify others
    this.broadcast('player_joined', { id: player.id, name: player.name, color: player.color }, ws);

    // send room state to everyone
    const snap = this.snapshot();
    for (const p of this.players) {
      this.send(p.ws, 'room_state', snap);
    }
  }

  leave(ws: WebSocket): void {
    const idx = this.players.findIndex(p => p.ws === ws);
    if (idx === -1) return;
    const [player] = this.players.splice(idx, 1);
    this.broadcast('player_left', { id: player.id, name: player.name });
  }

  findBySocket(ws: WebSocket): Player | undefined {
    return this.players.find(p => p.ws === ws);
  }
}

export const room = new Room();
