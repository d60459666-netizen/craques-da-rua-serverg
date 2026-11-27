const http = require('http');
const WebSocket = require('ws');

const PORT = Number(process.env.PORT || 10000);
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode() {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Could not allocate room code');
}
function send(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ status: 'ok', name: 'Craques da Rua server', rooms: rooms.size }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Craques da Rua multiplayer server is running. Check /health.');
});
const wss = new WebSocket.Server({ server });

wss.on('connection', (ws) => {
  ws.room = null;
  ws.role = null;
  ws.peerId = null;

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.t === 'ping') { send(ws, { t: 'pong' }); return; }

    if (m.t === 'host') {
      if (ws.room) return;
      const code = makeCode();
      const room = { code, host: ws, guests: new Map() };
      rooms.set(code, room);
      ws.room = room; ws.role = 'host'; ws.peerId = 'host';
      send(ws, { t: 'hosted', code });
      return;
    }

    if (m.t === 'join') {
      if (ws.room) return;
      const code = String(m.code || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room || room.host.readyState !== WebSocket.OPEN) { send(ws, { t: 'err', m: 'none' }); return; }
      if (room.guests.size >= 3) { send(ws, { t: 'err', m: 'full' }); return; }
      const id = 'p' + Math.random().toString(36).slice(2, 9);
      room.guests.set(id, ws);
      ws.room = room; ws.role = 'guest'; ws.peerId = id;
      send(ws, { t: 'joined', code });
      send(room.host, { t: 'pj', id });
      return;
    }

    if (m.t === 'msg') {
      const room = ws.room;
      if (!room) return;
      const data = { t: 'msg', from: ws.role === 'host' ? 'host' : ws.peerId, d: m.d };
      if (ws.role === 'host') {
        const target = room.guests.get(String(m.to || ''));
        send(target, data);
      } else if (m.to === 'host') {
        send(room.host, data);
      }
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    if (ws.role === 'host') {
      for (const guest of room.guests.values()) send(guest, { t: 'closed' });
      rooms.delete(room.code);
    } else if (ws.role === 'guest') {
      room.guests.delete(ws.peerId);
      send(room.host, { t: 'pl', id: ws.peerId });
    }
  });
  ws.on('error', () => {});
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Craques da Rua server listening on ${PORT}`);
});
