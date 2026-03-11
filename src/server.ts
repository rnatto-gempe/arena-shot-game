import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { room, setMetricsEventEmitter } from './room';
import { setPlayerInput, InputState, shoot } from './gameLoop';
import { buildMetricsSnapshot, addMetricsSubscriber, removeMetricsSubscriber, isMetricsSubscriber, sendMetricsEvent } from './metrics';

setMetricsEventEmitter(sendMetricsEvent);

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  // REST API routes
  if (req.method === 'GET' && req.url === '/api/metrics') {
    const snapshot = buildMetricsSnapshot();
    const body = JSON.stringify(snapshot);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
    return;
  }

  // Static file serving
  const urlPath = req.url === '/' ? '/index.html' : (req.url ?? '/index.html');
  const filePath = path.join(PUBLIC_DIR, urlPath);
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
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
