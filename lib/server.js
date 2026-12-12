// Local-only HTTP server (127.0.0.1): serves the pet UI and receives Claude Code hook / status line events.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.tflite': 'application/octet-stream', '.json': 'application/json', '.png': 'image/png' };

function unpacked(p) { return p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); }

function createServer(appRoot, port) {
  const bus = new EventEmitter();
  const routes = {
    '/': path.join(appRoot, 'renderer'),
    '/vendor/': path.join(appRoot, 'node_modules', '@mediapipe', 'tasks-vision'),
    '/models/': path.join(appRoot, 'models'),
  };
  function staticFile(urlPath) {
    let base, rel;
    if (urlPath.startsWith('/vendor/')) { base = routes['/vendor/']; rel = urlPath.slice(8); }
    else if (urlPath.startsWith('/models/')) { base = routes['/models/']; rel = urlPath.slice(8); }
    else if (urlPath.startsWith('/hf/')) { base = path.join(appRoot, 'node_modules', '@huggingface', 'transformers', 'dist'); rel = urlPath.slice(4); }
    else if (urlPath.startsWith('/ort/')) { base = path.join(appRoot, 'node_modules', 'onnxruntime-web', 'dist'); rel = urlPath.slice(5); }
    else { base = routes['/']; rel = urlPath === '/' ? 'index.html' : urlPath.slice(1); }
    const full = path.normalize(path.join(base, rel));
    if (!full.startsWith(base)) return null;
    for (const f of [unpacked(full), full]) { try { if (fs.statSync(f).isFile()) return f; } catch {} }
    return null;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        let json = {};
        try { json = JSON.parse(body || '{}'); } catch {}
        if (url.pathname === '/claude/hook') bus.emit('hook', json);
        else if (url.pathname === '/claude/status') bus.emit('status', json);
        else if (url.pathname === '/debug' && process.env.PINCHY_DEBUG) bus.emit('debug', json);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      });
      return;
    }
    const file = staticFile(decodeURIComponent(url.pathname));
    if (!file) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(port, '127.0.0.1');
  return { server, bus };
}
module.exports = { createServer };
