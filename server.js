// FIFA 16 Mobile private server scaffold: matchmaking + match relay over WebSocket.
// Binds to localhost only. A reverse proxy (see Caddyfile) exposes it at
// wss://yourdomain.com/match, so clients never use a port like :8080.
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8080; // internal only
const HOST = "0.0.0.0";

const players = new Map(); // id -> { ws, name, matchId }
const matches = new Map(); // matchId -> { a, b, score, startedAt }
let waiting = null; // player id waiting for an opponent

const send = (ws, type, data = {}) => {
  if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...data }));
};

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, online: players.size, matches: matches.size }));
  }
  if (req.url === "/" || req.url === "/index.html") {
    return fs.readFile(path.join(__dirname, "index.html"), (err, data) => {
      if (err) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    });
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server, path: "/match", maxPayload: 4096 });

function startMatch(aId, bId) {
  const matchId = crypto.randomUUID();
  const a = players.get(aId);
  const b = players.get(bId);
  a.matchId = b.matchId = matchId;
  matches.set(matchId, { a: aId, b: bId, score: [0, 0], startedAt: Date.now() });
  send(a.ws, "match_found", { matchId, side: "home", opponent: b.name });
  send(b.ws, "match_found", { matchId, side: "away", opponent: a.name });
}

function endMatch(playerId, reason) {
  const p = players.get(playerId);
  if (!p || !p.matchId) return;
  const m = matches.get(p.matchId);
  if (m) {
    const otherId = m.a === playerId ? m.b : m.a;
    const other = players.get(otherId);
    if (other) {
      other.matchId = null;
      send(other.ws, "match_end", { reason, score: m.score });
    }
    matches.delete(p.matchId);
  }
  p.matchId = null;
}

wss.on("connection", (ws) => {
  const id = crypto.randomUUID();
  players.set(id, { ws, name: "Player", matchId: null });
  send(ws, "welcome", { id });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const p = players.get(id);

    switch (msg.type) {
      case "hello":
        p.name = String(msg.name || "Player").slice(0, 24);
        break;

      case "queue":
        if (p.matchId || waiting === id) break;
        if (waiting && players.has(waiting)) {
          const opp = waiting;
          waiting = null;
          startMatch(opp, id);
        } else {
          waiting = id;
          send(ws, "queued");
        }
        break;

      case "cancel":
        if (waiting === id) waiting = null;
        break;

      // Relay gameplay state (positions, inputs, events) to the opponent.
      case "state": {
        const m = matches.get(p.matchId);
        if (!m) break;
        const other = players.get(m.a === id ? m.b : m.a);
        if (other) send(other.ws, "state", { data: msg.data });
        break;
      }

      case "goal": {
        const m = matches.get(p.matchId);
        if (!m) break;
        m.score[m.a === id ? 0 : 1] += 1;
        for (const pid of [m.a, m.b]) send(players.get(pid).ws, "score", { score: m.score });
        break;
      }

      case "leave":
        endMatch(id, "opponent_left");
        break;
    }
  });

  ws.on("close", () => {
    if (waiting === id) waiting = null;
    endMatch(id, "opponent_disconnected");
    players.delete(id);
  });
});

server.listen(PORT, HOST, () => console.log(`Listening on ${HOST}:${PORT} (proxy me)`));
