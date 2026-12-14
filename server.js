'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');

// ---- Game modes ----------------------------------------------------------
// wrap: no walls | speed: ms per move | accel: ms faster per apple | shrink: edges turn to lava
const MODES = {
  classic: { name: 'Classic', wrap: 0, speed: 115 },
  wrap:    { name: 'Wraparound', wrap: 1, speed: 115 },
  rush:    { name: 'Speed Rush', wrap: 0, speed: 150, accel: 5 },
  shrink:  { name: 'Shrinking Arena', wrap: 0, speed: 120, shrink: 1 },
};

// ---- Servers (edit this list to add or change servers) ------------------------
const SERVERS = [
  { id: 'classic-1', name: 'Classic 1',       mode: 'classic', apples: 4, W: 32, H: 22, max: 16 },
  { id: 'classic-2', name: 'Classic 2',       mode: 'classic', apples: 6, W: 40, H: 26, max: 24 },
  { id: 'wrap-1',    name: 'Wraparound 1',    mode: 'wrap',    apples: 5, W: 36, H: 24, max: 16 },
  { id: 'rush-1',    name: 'Speed Rush 1',    mode: 'rush',    apples: 5, W: 32, H: 22, max: 16 },
  { id: 'shrink-1',  name: 'Shrinking Arena', mode: 'shrink',  apples: 5, W: 32, H: 22, max: 16 },
];

const COLS = ['#ff9ecb', '#ffd166', '#8ecbff', '#c9a7ff', '#ffb48a', '#9cf29c', '#f58fff', '#ff8a8a'];
const rnd = n => Math.floor(Math.random() * n);

class Room {
  constructor(c) {
    Object.assign(this, c);
    this.M = MODES[c.mode];
    this.players = new Map(); this.apples = [];
    this.margin = 0; this.st = 0; this.seq = 0; this.dirty = false; this.last = Date.now();
    for (let i = 0; i < c.apples; i++) this.apples.push(this.newApple());
    setInterval(() => this.tick(), 25);
  }
  info() { return { id: this.id, name: this.name, mode: this.mode, modeName: this.M.name, count: this.players.size, max: this.max }; }
  bounds() { const m = this.margin; return { x0: m, x1: this.W - 1 - m, y0: m, y1: this.H - 1 - m }; }
  newApple() {
    const b = this.bounds(), ps = [...this.players.values()];
    for (let i = 0; i < 100; i++) {
      const x = b.x0 + rnd(b.x1 - b.x0 + 1), y = b.y0 + rnd(b.y1 - b.y0 + 1);
      if (!this.apples.some(a => a.x === x && a.y === y) && !ps.some(p => p.alive && p.body.some(c => c.x === x && c.y === y))) return { x, y };
    }
    return { x: b.x0, y: b.y0 };
  }
  spawn(p) {
    const b = this.bounds();
    const x = b.x0 + 4 + rnd(Math.max(1, b.x1 - b.x0 - 7)), y = b.y0 + 3 + rnd(Math.max(1, b.y1 - b.y0 - 5));
    p.dir = { x: 1, y: 0 }; p.q = []; p.body = [{ x, y }, { x: x - 1, y }, { x: x - 2, y }];
    p.alive = true; p.score = 0; p.eaten = 0; p.acc = 0;
  }
  add(ws, name) {
    if (this.players.size >= this.max) return null;
    const id = ++this.seq;
    const p = { id, ws, name, color: COLS[id % COLS.length] };
    this.spawn(p); this.players.set(id, p); this.dirty = true;
    return p;
  }
  remove(p) { this.players.delete(p.id); this.dirty = true; }
  kill(p) { p.alive = false; this.dirty = true; send(p.ws, { t: 'dead', score: p.score, len: p.body.length }); }
  move(p) {
    if (p.q.length) p.dir = p.q.shift();
    const b = this.bounds(); let x = p.body[0].x + p.dir.x, y = p.body[0].y + p.dir.y;
    if (this.M.wrap) { x = (x + this.W) % this.W; y = (y + this.H) % this.H; }
    else if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return this.kill(p);
    const ai = this.apples.findIndex(a => a.x === x && a.y === y);
    // Only your own tail is dangerous. Other players are ghosts.
    if ((ai >= 0 ? p.body : p.body.slice(0, -1)).some(c => c.x === x && c.y === y)) return this.kill(p);
    p.body.unshift({ x, y });
    if (ai >= 0) { p.score += 10; p.eaten++; this.apples[ai] = this.newApple(); } else p.body.pop();
  }
  tick() {
    const now = Date.now(), dt = now - this.last; this.last = now;
    if (!this.players.size) { this.margin = 0; this.st = 0; return; }
    if (this.M.shrink) {
      this.st += dt;
      if (this.margin < 7 && this.st >= 6000) {
        this.margin++; this.st = 0; this.dirty = true;
        const b = this.bounds();
        this.apples = this.apples.map(a => (a.x < b.x0 || a.x > b.x1 || a.y < b.y0 || a.y > b.y1) ? this.newApple() : a);
        for (const p of this.players.values()) { const h = p.body[0]; if (p.alive && (h.x < b.x0 || h.x > b.x1 || h.y < b.y0 || h.y > b.y1)) this.kill(p); }
      } else if (this.margin >= 7 && this.st >= 15000) { this.margin = 0; this.st = 0; this.dirty = true; }
    }
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const spd = Math.max(55, this.M.speed - (this.M.accel || 0) * p.eaten);
      p.acc += dt;
      if (p.acc < spd) continue;
      p.acc = Math.min(p.acc - spd, spd);
      this.move(p); this.dirty = true;
    }
    if (this.dirty) { this.dirty = false; this.broadcast(); }
  }
  broadcast() {
    const msg = JSON.stringify({
      t: 's', m: this.margin, a: this.apples.map(a => [a.x, a.y]),
      p: [...this.players.values()].filter(p => p.alive).map(p => [p.id, p.name, p.color, p.score, p.dir.x, p.dir.y, p.body.flatMap(c => [c.x, c.y])]),
    });
    for (const p of this.players.values()) if (p.ws.readyState === 1) p.ws.send(msg);
  }
}

function send(ws, o) { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }
const rooms = new Map(SERVERS.map(s => [s.id, new Room(s)]));

// ---- HTTP: static files + server list -----------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/servers') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ modes: MODES, servers: [...rooms.values()].map(r => r.info()) }));
    }
    const f = path.normalize(path.join(PUB, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname)));
    if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      res.end(d);
    });
  } catch (e) { res.writeHead(400); res.end(); }
});

// ---- WebSocket: join a room, steer, respawn --------------------------------
const wss = new WebSocketServer({ server, maxPayload: 512 });
wss.on('connection', ws => {
  let room = null, p = null; ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'join' && !p) {
      const r = rooms.get(m.room); if (!r) return;
      const name = String(m.name || '').replace(/[^\w \-.]/g, '').trim().slice(0, 12) || 'Player';
      p = r.add(ws, name);
      if (!p) return send(ws, { t: 'full' });
      room = r; send(ws, { t: 'j', id: p.id, W: r.W, H: r.H, mode: r.mode, modeName: r.M.name, name: r.name });
    } else if (p && m.t === 'd' && p.alive) {
      const x = m.x | 0, y = m.y | 0; if (Math.abs(x) + Math.abs(y) !== 1) return;
      const l = p.q.length ? p.q[p.q.length - 1] : p.dir;
      if ((x === -l.x && y === -l.y) || (x === l.x && y === l.y)) return;
      if (p.q.length < 2) p.q.push({ x, y });
    } else if (p && m.t === 'r' && !p.alive) { room.spawn(p); room.dirty = true; }
  });
  ws.on('close', () => { if (room && p) room.remove(p); });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 30000);

server.listen(PORT, () => console.log('Ghost Snake running on http://localhost:' + PORT));
