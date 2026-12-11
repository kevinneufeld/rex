"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseIssues, group } = require("../jira/issues");
const { lines, ui } = require("../jira/panel");
const { strip, width } = require("../lib/tui");

const issue = (key, cat, status = cat) => ({ key, fields: { summary: `summary of ${key}`, status: { name: status, statusCategory: { key: cat } }, priority: { name: "High" }, issuetype: { name: "Task" } } });

test("parseIssues reads acli's JSON array", () => {
  const [i] = parseIssues(JSON.stringify([issue("PROJ-1", "indeterminate", "In Development")]));
  assert.deepEqual(i, { key: "PROJ-1", summary: "summary of PROJ-1", status: "In Development", category: "indeterminate", priority: "High", type: "Task" });
});

test("group puts in progress first, then to do, then done, stable within each", () => {
  const issues = parseIssues(JSON.stringify([issue("A", "done"), issue("B", "new"), issue("C", "indeterminate"), issue("D", "new"), issue("E", "weird")]));
  assert.deepEqual(group(issues).map((i) => i.key), ["C", "B", "D", "A", "E"]);
});

test("lines fit the panel and keep the cursor visible", () => {
  ui.issues = group(parseIssues(JSON.stringify(Array.from({ length: 30 }, (_, n) => issue(`PROJ-${n}`, n % 2 ? "new" : "indeterminate")))));
  ui.cursor = 25;
  ui.at = Date.now();
  const out = lines(40, 12);
  assert.equal(out.length, 12);
  for (const l of out) assert.ok(width(l) <= 40, strip(l));
  assert.ok(out.some((l) => strip(l).includes(ui.issues[25].key)), "cursor row on screen");
});
