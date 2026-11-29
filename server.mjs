import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);
const bridgePort = 1984;
const streamName = 'airslice-xiaomi';
const bridge = 'http://127.0.0.1:' + bridgePort;
const bridgeDir = resolve(root, '.go2rtc');
const bridgeExecutable = resolve(bridgeDir, 'go2rtc');
const bridgeConfig = resolve(bridgeDir, 'go2rtc.yaml');
const appHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
};

let ownedBridge;
let startingBridge;

async function bridgeStatus() {
  try {
    const response = await fetch(bridge + '/api/streams', { signal: AbortSignal.timeout(1400) });
    if (!response.ok) return { running: false, configured: false };
    const streams = await response.json();
    return { running: true, configured: Object.hasOwn(streams, streamName) };
  } catch {
    return { running: false, configured: false };
  }
}

async function startBridge() {
  const current = await bridgeStatus();
  if (current.running) return current;
  try {
    await Promise.all([access(bridgeExecutable), access(bridgeConfig)]);
  } catch {
    return { ...current, error: 'The local Xiaomi bridge has not been installed or configured.' };
  }

  let exited = false;
  const child = spawn(bridgeExecutable, ['-config', bridgeConfig], {
    cwd: bridgeDir,
    stdio: 'ignore',
  });
  ownedBridge = child;
  child.once('error', () => { exited = true; });
  child.once('exit', () => {
    exited = true;
    if (ownedBridge === child) ownedBridge = undefined;
  });

  for (let attempt = 0; attempt < 12; attempt++) {
    if (exited) break;
    await delay(200);
    const status = await bridgeStatus();
    if (status.running) return status;
  }
  child.kill();
  return { ...current, error: 'Could not start the local go2rtc bridge.' };
}

function replyJson(response, value, status = 200) {
  response.writeHead(status, { 'Content-Type': mime['.json'], 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function validHost(request) {
  return appHosts.has(request.headers.host);
}

function validOrigin(request) {
  const origin = request.headers.origin;
  return !origin || origin === 'http://' + request.headers.host;
}

async function cameraRequest(request, response, path) {
  if (!validOrigin(request)) return replyJson(response, { error: 'Local requests only.' }, 403);

  if (request.method === 'GET' && path === '/api/xiaomi/status') {
    return replyJson(response, await bridgeStatus());
  }
  if (request.method === 'POST' && path === '/api/xiaomi/start') {
    startingBridge ||= startBridge().finally(() => { startingBridge = undefined; });
    const state = await startingBridge;
    return replyJson(response, state, state.running ? 200 : 503);
  }
  if (request.method === 'GET' && path === '/api/xiaomi/player.js') {
    const source = await fetch(bridge + '/video-rtc.js', { signal: AbortSignal.timeout(3000) });
    if (!source.ok) return replyJson(response, { error: 'The camera player is unavailable.' }, 502);
    response.writeHead(200, { 'Content-Type': mime['.js'], 'Cache-Control': 'no-store' });
    return response.end(await source.text());
  }
  return replyJson(response, { error: 'Camera endpoint not found.' }, 404);
}

const server = createServer(async (request, response) => {
  try {
    if (!validHost(request)) return replyJson(response, { error: 'Local requests only.' }, 403);
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.startsWith('/api/')) return await cameraRequest(request, response, path);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return replyJson(response, { error: 'Method not allowed.' }, 405);
    }

    const assetPath = path === '/' ? '/index.html' : path;
    if (assetPath.split('/').some(part => part.startsWith('.'))) {
      return replyJson(response, { error: 'File not found.' }, 404);
    }
    const file = resolve(root, '.' + assetPath);
    const type = mime[extname(file)];
    if (!file.startsWith(root + sep) || !type) return replyJson(response, { error: 'File not found.' }, 404);
    const info = await stat(file).catch(() => undefined);
    if (!info?.isFile()) return replyJson(response, { error: 'File not found.' }, 404);
    response.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    if (request.method === 'HEAD') return response.end();
    createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    if (response.headersSent) response.destroy();
    else replyJson(response, { error: 'Unable to serve this request.' }, 502);
  }
});

const sockets = new Set();
server.on('connection', socket => {
  sockets.add(socket);
  socket.once('close', () => sockets.delete(socket));
});

server.on('upgrade', (downstream, socket, head) => {
  if (downstream.url !== '/api/xiaomi/ws' || !validHost(downstream) ||
      downstream.headers.origin !== 'http://' + downstream.headers.host) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }

  const upstream = request({
    hostname: '127.0.0.1',
    port: bridgePort,
    path: '/api/ws?src=' + encodeURIComponent(streamName),
    headers: {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Key': downstream.headers['sec-websocket-key'],
      'Sec-WebSocket-Version': '13',
    },
    timeout: 4000,
  });
  socket.on('error', () => upstream.destroy());
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('response', result => {
    result.resume();
    socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
  });
  upstream.on('error', () => socket.destroy());
  upstream.on('upgrade', (response, streamSocket, streamHead) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' +
      response.rawHeaders.map((name, i, values) => i % 2 ? '' : name + ': ' + values[i + 1] + '\r\n').join('') + '\r\n');
    if (streamHead.length) socket.write(streamHead);
    if (head.length) streamSocket.write(head);
    streamSocket.on('error', () => socket.destroy());
    streamSocket.once('close', () => socket.destroy());
    socket.once('close', () => streamSocket.destroy());
    streamSocket.pipe(socket).pipe(streamSocket);
  });
  upstream.end();
});

function shutdown() {
  ownedBridge?.kill();
  server.close();
  for (const socket of sockets) socket.destroy();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
server.listen(port, '127.0.0.1', () => console.log('AirSlice is ready at http://127.0.0.1:' + port));
