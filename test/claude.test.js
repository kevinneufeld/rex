"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "rex-claude-"));

test("statusline.sh saves the payload and passes it to the next command", () => {
  const cache = tmp();
  const payload = JSON.stringify({ model: { display_name: "Opus" }, rate_limits: { five_hour: { used_percentage: 5 } } });
  const out = execFileSync(path.join(ROOT, "claude/statusline.sh"), ["sh", "-c", "wc -c | tr -d ' '"], {
    input: payload,
    env: { ...process.env, REX_STATUSBAR_CACHE: cache, REX_BLOCK: "block:abc", CLAUDE_JOB_DIR: "" },
  }).toString();
  assert.equal(out.trim(), String(payload.length));
  assert.equal(fs.readFileSync(path.join(cache, "claude", "block:abc.json"), "utf8").trim(), payload);
  assert.ok(fs.existsSync(path.join(cache, "claude", "latest.json")));
});

test("statusline.sh ignores an unsafe REX_BLOCK", () => {
  const cache = tmp();
  execFileSync(path.join(ROOT, "claude/statusline.sh"), [], { input: "{}", env: { ...process.env, REX_STATUSBAR_CACHE: cache, REX_BLOCK: "../x" } });
  assert.deepEqual(fs.readdirSync(path.join(cache, "claude")), []);
});

test("hook.sh records state and clears it", () => {
  const cache = tmp();
  const env = { ...process.env, REX_STATUSBAR_CACHE: cache, REX_BLOCK: "block:abc" };
  const opts = { input: "{}", env, stdio: ["pipe", "pipe", "pipe"] };
  execFileSync(path.join(ROOT, "claude/hook.sh"), ["blocked"], opts);
  const file = path.join(cache, "claude", "block:abc.state");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).state, "blocked");
  execFileSync(path.join(ROOT, "claude/hook.sh"), ["clear"], opts);
  assert.equal(fs.existsSync(file), false);
});

test("hook.sh does nothing outside Rex or for unknown states", () => {
  const cache = tmp();
  execFileSync(path.join(ROOT, "claude/hook.sh"), ["working"], { input: "", env: { ...process.env, REX_STATUSBAR_CACHE: cache, REX_BLOCK: "" } });
  execFileSync(path.join(ROOT, "claude/hook.sh"), ["bogus"], { input: "", env: { ...process.env, REX_STATUSBAR_CACHE: cache, REX_BLOCK: "block:abc" } });
  assert.equal(fs.existsSync(path.join(cache, "claude")), false);
});
