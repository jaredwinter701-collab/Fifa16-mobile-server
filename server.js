// Mini Soccer 3D server: matchmaking, private rooms, rematch, emotes, ping, heartbeat.
const http = require("http"), crypto = require("crypto"), fs = require("fs"), path = require("path");
const { WebSocketServer } = require("ws");
const PORT = Number(process.env.PORT) || 8080, HOST = process.env.HOST || "0.0.0.0";
const players = new Map(), matches = new Map(), rooms = new Map();
let waiting = null;
const EMOTES = ["👍", "😂", "😡", "😮", "GG"];
const send = (ws, type, data = {}) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...data })); };

const setCommonHeaders = (res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:");
};

const server = http.createServer((req, res) => {
  setCommonHeaders(res);
  const url = (req.url || "/").split("?")[0];
  res.setHeader("Cache-Control", url === "/health" ? "no-store" : "no-cache");
  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, online: players.size, matches: matches.size }));
  }
  if ((req.method === "GET" || req.method === "HEAD") && (url === "/" || url === "/index.html")) {
    return fs.readFile(path.join(__dirname, "index.html"), (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : data);
    });
  }
  res.writeHead(url === "/" ? 405 : 404, { "Allow": "GET" }); res.end();
});
const wss = new WebSocketServer({ server, path: "/match", maxPayload: 2048 });

function leaveQueue(id) {
  const p = players.get(id);
  if (waiting === id) waiting = null;
  if (p && p.room) { rooms.delete(p.room); p.room = null; }
}
function startMatch(aId, bId) {
  const a = players.get(aId), b = players.get(bId);
  if (!a || !b) return;
  const matchId = crypto.randomUUID();
  a.matchId = b.matchId = matchId;
  matches.set(matchId, { a: aId, b: bId, rm: new Set() });
  send(a.ws, "match_found", { side: "home", opponent: b.name, oppColor: b.color });
  send(b.ws, "match_found", { side: "away", opponent: a.name, oppColor: a.color });
}
function endMatch(id, reason) {
  const p = players.get(id);
  if (!p || !p.matchId) return;
  const m = matches.get(p.matchId);
  if (m) {
    const other = players.get(m.a === id ? m.b : m.a);
    if (other) { other.matchId = null; send(other.ws, "match_end", { reason }); }
    matches.delete(p.matchId);
  }
  p.matchId = null;
}
const opponentOf = (id) => {
  const p = players.get(id), m = p && matches.get(p.matchId);
  return m ? players.get(m.a === id ? m.b : m.a) : null;
};

wss.on("connection", (ws) => {
  const id = crypto.randomUUID();
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  players.set(id, { ws, name: "Player", color: "#3b82f6", matchId: null, room: null, n: 0, t: Date.now() });
  send(ws, "welcome", { id });

  ws.on("message", (raw) => {
    const p = players.get(id);
    if (!p) return;
    const now = Date.now();
    if (now - p.t > 1000) { p.t = now; p.n = 0; }
    if (++p.n > 100) return; // rate limit
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case "hello":
        p.name = String(msg.name || "Player").replace(/[<>]/g, "").slice(0, 16) || "Player";
        if (/^#[0-9a-f]{6}$/i.test(msg.color || "")) p.color = msg.color;
        break;
      case "ping": send(ws, "pong", { t: msg.t }); break;
      case "queue":
        if (p.matchId || waiting === id) break;
        leaveQueue(id);
        if (waiting && players.has(waiting)) { const o = waiting; waiting = null; startMatch(o, id); }
        else { waiting = id; send(ws, "queued"); }
        break;
      case "create": {
        if (p.matchId) break;
        leaveQueue(id);
        let code; do { code = Array.from({ length: 4 }, () => "ABCDEFGHJKMNPQRSTUVWXYZ"[Math.floor(Math.random() * 23)]).join(""); } while (rooms.has(code));
        rooms.set(code, id); p.room = code; send(ws, "room", { code });
        break;
      }
      case "join": {
        if (p.matchId) break;
        const code = String(msg.code || "").toUpperCase().slice(0, 4), hid = rooms.get(code);
        const host = hid && players.get(hid);
        if (!host || hid === id || host.matchId) { send(ws, "error", { msg: "Room not found" }); break; }
        leaveQueue(id); rooms.delete(code); host.room = null; startMatch(hid, id);
        break;
      }
      case "cancel": leaveQueue(id); break;
      case "state": { const o = opponentOf(id); if (o) send(o.ws, "state", { data: msg.data }); break; }
      case "emote": { const o = opponentOf(id); if (o && EMOTES.includes(msg.e)) send(o.ws, "emote", { e: msg.e }); break; }
      case "rematch": {
        const m = matches.get(p.matchId); if (!m) break;
        m.rm.add(id);
        const o = opponentOf(id);
        if (m.rm.size < 2) { if (o) send(o.ws, "rematch_wait"); break; }
        m.rm = new Set(); [m.a, m.b] = [m.b, m.a]; // swap sides
        const a = players.get(m.a), b = players.get(m.b);
        send(a.ws, "match_found", { side: "home", opponent: b.name, oppColor: b.color });
        send(b.ws, "match_found", { side: "away", opponent: a.name, oppColor: a.color });
        break;
      }
      case "leave": endMatch(id, "opponent_left"); break;
    }
  });
  ws.on("close", () => { leaveQueue(id); endMatch(id, "opponent_disconnected"); players.delete(id); });
});

// drop dead connections so ghost players never block matchmaking
const heartbeat = setInterval(() => wss.clients.forEach((ws) => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); }), 15000);
heartbeat.unref();
server.listen(PORT, HOST, () => console.log(`Listening on ${HOST}:${PORT}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    clearInterval(heartbeat);
    wss.close();
    server.close(() => process.exit(0));
  });
}
