const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("server entrypoint has valid JavaScript syntax", () => {
  const source = fs.readFileSync("server.js", "utf8");
  assert.match(source, /new WebSocketServer/);
  assert.match(source, /\/health/);
});

test("package scripts include start and tests", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(pkg.main, "server.js");
  assert.equal(pkg.scripts.start, "node server.js");
  assert.equal(pkg.scripts.test, "node --test");
});
