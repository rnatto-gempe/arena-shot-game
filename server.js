const http = require('http');
const fs = require('fs');
const path = require('path');

const FRONTEND_PORT = parseInt(process.env.FRONTEND_PORT || '3001', 10);
const DASHBOARD_PORT = parseInt(process.env.DASHBOARD_PORT || '3002', 10);

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function createStaticServer(name, rootDir, port) {
  const server = http.createServer((req, res) => {
    const urlPath = req.url === '/' ? '/index.html' : (req.url || '/index.html');
    const filePath = path.join(rootDir, urlPath);
    const ext = path.extname(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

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

  server.listen(port, () => {
    console.log(`${name} server running on http://localhost:${port}`);
  });
}

createStaticServer('Frontend', path.join(__dirname, 'public'), FRONTEND_PORT);
createStaticServer('Dashboard', path.join(__dirname, 'dashboard'), DASHBOARD_PORT);
