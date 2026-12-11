"use strict";
// Opening files and folders in VS Code with the `code` CLI, so its extensions apply.
const fs = require("node:fs");
const path = require("node:path");
const { run } = require("../lib/rex");

const CANDIDATES = [
  "/usr/local/bin/code",
  "/opt/homebrew/bin/code",
  "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
];

// REX_CODE_BIN, else `code` on PATH, else the usual install places.
function codeBin(env = process.env) {
  if (env.REX_CODE_BIN) return env.REX_CODE_BIN;
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    const p = path.join(dir, "code");
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch {}
  }
  return CANDIDATES.find((p) => fs.existsSync(p)) || null;
}

// Arguments that open `file` (optionally at `line`) in the window for `root`: VS Code
// focuses the window that has the folder open, or opens one.
function openArgs(root, file, line) {
  const args = [root];
  if (file) args.push("--goto", line ? `${file}:${line}` : file);
  return args;
}

async function open(root, file, line, bin = codeBin()) {
  if (!bin) return { ok: false, stderr: "VS Code's `code` command not found: set REX_CODE_BIN" };
  return run(bin, openArgs(root, file, line), { timeout: 15000 });
}

// vscode://file/<abs path> link that opens a file in VS Code.
const fileUrl = (abs) => `vscode://file${encodeURI(abs)}`;

module.exports = { CANDIDATES, codeBin, openArgs, open, fileUrl };
