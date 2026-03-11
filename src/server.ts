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
const DASHBOARD_DIR = path.join(__dirname, '..', 'dashboard');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function serveStatic(baseDir: string, urlPath: string, res: http.ServerResponse): boolean {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const filePath = path.join(baseDir, safePath);
  // Prevent directory traversal
  if (!filePath.startsWith(baseDir)) { return false; }
  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  try {
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  // REST API routes
  if (req.method === 'GET' && url === '/api/metrics') {
    const snapshot = buildMetricsSnapshot();
    const body = JSON.stringify(snapshot);
    res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) });
    res.end(body);
    return;
  }

  // Dashboard static files under /dashboard/
  if (url.startsWith('/dashboard')) {
    const subPath = url.replace(/^\/dashboard/, '') || '/';
    if (serveStatic(DASHBOARD_DIR, subPath, res)) return;
  }

  // Frontend static files (default)
  if (serveStatic(PUBLIC_DIR, url, res)) return;

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on 0.0.0.0:${PORT}`);
});

export { server, wss };
