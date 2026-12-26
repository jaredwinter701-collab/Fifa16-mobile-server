# Fifa16-mobile-server

A lightweight Node.js/WebSocket server and browser-based 1v1 soccer game.

## Run locally

```bash
npm install
npm start
```

Open `http://localhost:8080`. The game and WebSocket endpoint run on the same port.

## Controls

- **Move:** Arrow keys / WASD or the left touch joystick
- **Kick:** Space or the KICK button
- **Lob:** E or the LOB button
- **Sprint:** Shift or the lightning button

Set `PORT` or `HOST` to override the default `8080` and `0.0.0.0` values.

## GitHub Pages

GitHub Pages hosts only static files, so deploy `server.js` separately (for example on Render or another Node.js host). After the server is deployed:

1. Set the server's `PORT` environment variable if required by your host.
2. In `index.html`, set `<meta name="fifa-server-url" content="wss://your-server.example/match">`.
3. Enable HTTPS and a `wss://` WebSocket endpoint on the server.

The configured URL can also be supplied in JavaScript as `window.FIFA_SERVER_URL`. Bot mode works without an online server.

## Checks

```bash
npm run check
npm test
```
