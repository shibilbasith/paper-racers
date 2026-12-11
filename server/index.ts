/**
 * Paper Racers server: serves the built client (dist/) and hosts race rooms
 * over WebSocket at /ws.  `npm start` (after `npm run build`) or `npm run dev`.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { type C2S, normalizeCode, type S2C } from '../src/shared/protocol';
import { Room } from '../src/shared/room';
import { MAPS } from '../src/shared/maps';
import { buildTrack } from '../src/shared/track';

const PORT = Number(process.env.PORT ?? process.env.SERVER_PORT ?? 8787);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

for (const m of MAPS) buildTrack(m); // warm the shared track cache

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: clients.size }));
    return;
  }
  if (!fs.existsSync(DIST)) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Paper Racers race server is running. Build the client with `npm run build`, or use `npm run dev`.');
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = path.normalize(path.join(DIST, pathname));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, {
    'content-type': MIME[ext] ?? 'application/octet-stream',
    'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
});

interface Client {
  ws: WebSocket;
  room: Room | null;
}
const clients = new Map<string, Client>();
const rooms = new Map<string, Room>();

function send(id: string, msg: S2C) {
  const c = clients.get(id);
  if (c && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
}

const io = { send, now: () => Date.now() };

function newCode() {
  for (let tries = 0; tries < 400; tries++) {
    const digits = tries < 200 ? 10 + Math.floor(Math.random() * 90) : 100 + Math.floor(Math.random() * 900);
    const code = `PAPER-${digits}`;
    if (!rooms.has(code)) return code;
  }
  return `PAPER-${Date.now() % 100000}`;
}

function leaveRoom(id: string) {
  const c = clients.get(id);
  if (!c?.room) return;
  const room = c.room;
  c.room = null;
  room.removeMember(id);
  if (room.isEmpty) rooms.delete(room.code);
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws')) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

let seq = 0;
wss.on('connection', (ws) => {
  const id = `p${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const client: Client = { ws, room: null };
  clients.set(id, client);
  send(id, { type: 'welcome', id, serverTime: Date.now() });

  ws.on('message', (data) => {
    let msg: C2S;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'create': {
        leaveRoom(id);
        const room = new Room(newCode(), io, msg.map, msg.laps);
        rooms.set(room.code, room);
        room.addPlayer(id, msg.name, msg.color);
        client.room = room;
        break;
      }
      case 'join': {
        const code = normalizeCode(String(msg.code ?? ''));
        const room = rooms.get(code);
        if (!room) {
          send(id, { type: 'error', message: `No race found with code ${code || '—'}.` });
          return;
        }
        if (client.room !== room) leaveRoom(id);
        const err = room.addPlayer(id, msg.name, msg.color);
        if (err) send(id, { type: 'error', message: err });
        else client.room = room;
        break;
      }
      case 'leave':
        leaveRoom(id);
        send(id, { type: 'left' });
        break;
      case 'ping':
        send(id, { type: 'pong', c: msg.c, s: Date.now() });
        break;
      default:
        client.room?.handle(id, msg);
    }
  });

  ws.on('close', () => {
    leaveRoom(id);
    clients.delete(id);
  });
});

setInterval(() => {
  for (const room of rooms.values()) room.tick();
}, 50);

server.listen(PORT, () => {
  console.log(`🏁 Paper Racers server on http://localhost:${PORT}  (ws: /ws)`);
});
