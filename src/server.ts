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

// ─── Static file cache (read once, serve from memory) ─────────────────────
const fileCache = new Map<string, { data: Buffer; contentType: string }>();

function loadStaticDir(baseDir: string, prefix: string): void {
  if (!fs.existsSync(baseDir)) return;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true, recursive: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join((entry as any).parentPath ?? (entry as any).path ?? baseDir, entry.name);
    const relative = '/' + path.relative(baseDir, fullPath).replace(/\\/g, '/');
    const ext = path.extname(fullPath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(fullPath);
    const cacheKey = prefix + relative;
    fileCache.set(cacheKey, { data, contentType });
    if (relative === '/index.html') {
      fileCache.set(prefix + '/', { data, contentType });
      if (prefix === '') fileCache.set('/', { data, contentType });
    }
  }
}

loadStaticDir(PUBLIC_DIR, '');
loadStaticDir(DASHBOARD_DIR, '/dashboard');

const server = http.createServer((req, res) => {
  const url = req.url || '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  if (req.method === 'GET' && url === '/api/metrics') {
    const snapshot = buildMetricsSnapshot();
    const body = JSON.stringify(snapshot);
    res.writeHead(200, { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)) });
    res.end(body);
    return;
  }

  // Serve from cache
  const cached = fileCache.get(url);
  if (cached) {
    res.writeHead(200, {
      'Content-Type': cached.contentType,
      'Content-Length': String(cached.data.length),
      'Cache-Control': 'public, max-age=60',
    });
    res.end(cached.data);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

// ─── WebSocket — disable perMessageDeflate (adds latency) ─────────────────
const wss = new WebSocketServer({ server, perMessageDeflate: false });

wss.on('connection', (ws: WebSocket) => {
  ws.on('message', (raw) => {
    try {
      const message = JSON.parse(raw.toString()) as { type: string; payload?: unknown };
      handleMessage(ws, message);
    } catch {
      // ignore malformed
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
    case 'ping': {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send('{"type":"pong"}');
      }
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
