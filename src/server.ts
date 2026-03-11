import * as http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { room, setMetricsEventEmitter } from './room';
import { setPlayerInput, InputState, shoot } from './gameLoop';
import { buildMetricsSnapshot, addMetricsSubscriber, removeMetricsSubscriber, isMetricsSubscriber, sendMetricsEvent } from './metrics';

setMetricsEventEmitter(sendMetricsEvent);

const PORT = parseInt(process.env.PORT ?? '3000', 10);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const server = http.createServer((req, res) => {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // REST API routes
  if (req.method === 'GET' && req.url === '/api/metrics') {
    const snapshot = buildMetricsSnapshot();
    const body = JSON.stringify(snapshot);
    res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) });
    res.end(body);
    return;
  }

  res.writeHead(404, { ...CORS_HEADERS, 'Content-Type': 'text/plain' });
  res.end('Not Found — this is the API/WS server. Frontend runs on port 3001.');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws: WebSocket) => {
  ws.on('message', (raw) => {
    try {
      const message = JSON.parse(raw.toString()) as { type: string; payload?: unknown };
      handleMessage(ws, message);
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    if (isMetricsSubscriber(ws)) {
      removeMetricsSubscriber(ws);
    } else {
      room.leave(ws);
    }
  });
});

function handleMessage(ws: WebSocket, message: { type: string; payload?: unknown }): void {
  switch (message.type) {
    case 'join':
      room.join(ws, message.payload ?? {});
      break;
    case 'ready':
      room.markReady(ws);
      break;
    case 'input': {
      if (room.state !== 'playing') break;
      const player = room.findBySocket(ws);
      if (!player || !player.alive) break;
      const raw = message.payload as Partial<InputState> | undefined ?? {};
      setPlayerInput(player.id, {
        up: raw.up === true,
        down: raw.down === true,
        left: raw.left === true,
        right: raw.right === true,
      });
      break;
    }
    case 'shoot': {
      if (room.state !== 'playing') break;
      const player = room.findBySocket(ws);
      if (!player || !player.alive) break;
      const raw = message.payload as { angle?: unknown } | undefined ?? {};
      const angle = typeof raw.angle === 'number' ? raw.angle : 0;
      shoot(player.id, angle);
      break;
    }
    case 'metrics_subscribe': {
      const added = addMetricsSubscriber(ws);
      if (!added) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'error', payload: { message: 'Max metrics subscribers reached' } }));
        }
      }
      break;
    }
    default:
      break;
  }
}

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

export { server, wss };
