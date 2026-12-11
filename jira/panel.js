#!/usr/bin/env node
"use strict";
// rex-jira pane: the Jira issues assigned to you in the open sprint, grouped by
// status, in a column on the right of a Rex tab.
//
// Keys: j/k or arrows move, enter or o opens the issue, y copies the key,
// r refreshes, q closes. Click a row to open it.
const { Rex } = require("../lib/rex");
const { c, clip, width, screen, ago } = require("../lib/tui");
const jira = require("./issues");

const REFRESH = 5 * 60 * 1000;
const JQL = process.env.REX_JIRA_JQL || jira.DEFAULT_JQL;
const HEADINGS = { indeterminate: "In progress", new: "To do", done: "Done" };
const PRIORITY = { Highest: c.red("▲"), High: c.red("↑"), Medium: c.yellow("·"), Low: c.gray("↓"), Lowest: c.gray("▼") };
const CAT_STYLE = { indeterminate: c.blue, new: c.gray, done: c.green };

const rex = new Rex();
const ui = { issues: [], cursor: 0, error: null, loading: false, at: null, site: null, note: null, rowMap: [] };

function lines(cols, rows) {
  const out = [];
  ui.rowMap = [];
  const head = `${c.bold(" Jira · my sprint")} ${c.gray(`${ui.issues.length}`)}`;
  const status = ui.loading ? c.yellow("↻") : ui.at ? c.gray(ago(Date.now() - ui.at)) : "";
  const left = clip(head, cols - 4);
  out.push(left + " ".repeat(Math.max(1, cols - 1 - width(left) - width(status))) + status);
  if (ui.error) out.push(clip(c.red(` ✗ ${ui.error}`), cols - 1));
  let cat = null;
  ui.issues.forEach((issue, i) => {
    if (issue.category !== cat) {
      cat = issue.category;
      out.push("");
      out.push(clip(` ${(CAT_STYLE[cat] || c.gray)(HEADINGS[cat] || cat)}`, cols - 1));
    }
    const sel = i === ui.cursor;
    const mark = PRIORITY[issue.priority] || " ";
    const key = sel ? c.inverse(` ${issue.key} `) : c.cyan(` ${issue.key} `);
    ui.rowMap[out.length] = i;
    out.push(clip(`${mark}${key}${c.dim(issue.status)}`, cols - 1));
    ui.rowMap[out.length] = i;
    out.push(clip(`   ${sel ? issue.summary : c.dim(issue.summary)}`, cols - 1));
  });
  if (!ui.issues.length && !ui.loading && !ui.error) out.push("", c.gray(" nothing assigned in the open sprint"));
  const footer = c.gray(ui.note || " ⏎ open · y copy · r refresh · q close");
  // Keep the cursor's rows on screen: scroll the body, pin the header and footer.
  const body = out.slice(1);
  const room = Math.max(1, rows - 2);
  const at = ui.rowMap.indexOf(ui.cursor) - 1;
  const start = Math.max(0, Math.min(body.length - room, at - Math.floor(room / 2)));
  ui.offset = start;
  return [out[0], ...body.slice(start, start + room), ...Array(Math.max(0, room - body.length)).fill(""), clip(footer, cols - 1)];
}

function draw() {
  screen.draw(lines(process.stdout.columns || 40, process.stdout.rows || 20));
}

async function refresh() {
  if (ui.loading) return;
  ui.loading = true;
  draw();
  try {
    ui.issues = await jira.search({ jql: JQL });
    ui.error = null;
    ui.at = Date.now();
    ui.cursor = Math.min(ui.cursor, Math.max(0, ui.issues.length - 1));
  } catch (err) {
    ui.error = String(err.message || err);
  }
  ui.loading = false;
  draw();
}

async function openIssue(i = ui.cursor) {
  const issue = ui.issues[i];
  if (!issue) return;
  ui.site = ui.site || (await jira.site());
  if (!ui.site) return flash("no Jira site: set REX_JIRA_SITE");
  await rex.open(`${ui.site}/browse/${issue.key}`);
}

function flash(msg) {
  ui.note = ` ${msg}`;
  draw();
  setTimeout(() => { ui.note = null; draw(); }, 2000);
}

function copy(text) {
  // OSC 52: the Rex client puts it on its clipboard.
  process.stdout.write(`\x1b]52;c;${Buffer.from(text).toString("base64")}\x07`);
  flash(`copied ${text}`);
}

function move(d) {
  ui.cursor = Math.max(0, Math.min(ui.issues.length - 1, ui.cursor + d));
  draw();
}

function onKey(k) {
  if (k === "q" || k === "\x03") return quit();
  if (k === "j" || k === "\x1b[B") return move(1);
  if (k === "k" || k === "\x1b[A") return move(-1);
  if (k === "g") return move(-Infinity);
  if (k === "G") return move(Infinity);
  if (k === "r") return refresh();
  if (k === "\r" || k === "o") return openIssue();
  if (k === "y" && ui.issues[ui.cursor]) return copy(ui.issues[ui.cursor].key);
  // SGR mouse: ESC [ < b ; x ; y M — left press opens the clicked row.
  const m = k.match(/^\x1b\[<(\d+);(\d+);(\d+)M/);
  if (m) {
    const btn = +m[1];
    if (btn === 64) return move(-1);
    if (btn === 65) return move(1);
    if (btn === 0) {
      // Screen row y (0 = header) shows out[offset + y].
      const y = +m[3] - 1;
      const i = y === 0 ? undefined : ui.rowMap[(ui.offset || 0) + y];
      if (i != null) { ui.cursor = i; draw(); openIssue(i); }
    }
  }
}

function quit() {
  screen.leave();
  process.exit(0);
}

function main() {
  screen.enter();
  process.on("SIGTERM", quit);
  process.on("SIGHUP", quit);
  process.stdout.on("resize", draw);
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.on("data", (b) => onKey(b.toString()));
  }
  refresh();
  setInterval(refresh, REFRESH);
}

if (require.main === module) main();

module.exports = { lines, ui };
