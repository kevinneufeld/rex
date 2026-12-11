"use strict";
// Small ANSI helpers: colours, visible width and clipping.

const ESC = "\x1b[";
const wrap = (code) => (s) => `${ESC}${code}m${s}${ESC}0m`;
const c = {
  dim: wrap("2"), bold: wrap("1"), red: wrap("31"), green: wrap("32"), yellow: wrap("33"),
  blue: wrap("34"), magenta: wrap("35"), cyan: wrap("36"), gray: wrap("90"), inverse: wrap("7"),
};

// Zero-width escapes: SGR colours and OSC 8 hyperlinks.
// oxlint-disable-next-line no-control-regex -- matching terminal escapes on purpose
const ESCAPES = /\x1b\[[0-9;]*m|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g;
// oxlint-disable-next-line no-control-regex
const ESCAPE_SPLIT = /(\x1b\[[0-9;]*m|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\))/;
const strip = (s) => String(s).replace(ESCAPES, "");

// An OSC 8 hyperlink around `text`.
const link = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;

// Visible width in cells; treats every code point as one cell except combining marks.
const width = (s) => [...strip(s)].filter((ch) => !/\p{M}/u.test(ch)).length;

// Clip `s` (which may hold SGR escapes) to `max` visible cells, ending with … when cut.
function clip(s, max) {
  if (max <= 0) return "";
  if (width(s) <= max) return s;
  let out = "";
  let seen = 0;
  for (const part of String(s).split(ESCAPE_SPLIT)) {
    if (part.startsWith("\x1b")) { out += part; continue; }
    for (const ch of part) {
      if (seen >= max - 1) return `${out}…${ESC}0m\x1b]8;;\x1b\\`;
      out += ch;
      if (!/\p{M}/u.test(ch)) seen += 1;
    }
  }
  return out;
}

// Join segments with a separator, dropping segments from the end (lowest priority
// last) until the line fits `max` cells.
function fitSegments(segments, max, sep = c.gray(" │ ")) {
  const parts = segments.filter(Boolean);
  while (parts.length > 1 && width(parts.join(sep)) > max) parts.pop();
  return clip(parts.join(sep), max);
}

// A small bar of `n` cells for a percent.
function bar(pct, n = 6) {
  const full = Math.round((Math.max(0, Math.min(100, pct)) / 100) * n);
  return "█".repeat(full) + "░".repeat(n - full);
}

// Green under 80%, yellow from 80, red from 95.
const level = (pct) => (pct >= 95 ? c.red : pct >= 80 ? c.yellow : c.green);

// "3d4h", "2h10", "14m" for a number of seconds ahead.
function countdown(secs) {
  if (!(secs > 0)) return "";
  const m = Math.floor(secs / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d${h % 24}h`;
  if (h > 0) return `${h}h${String(m % 60).padStart(2, "0")}`;
  return `${m}m`;
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const screen = {
  enter: () => process.stdout.write(`${ESC}?1049h${ESC}?25l${ESC}?1000h${ESC}?1006h`),
  leave: () => process.stdout.write(`${ESC}?1006l${ESC}?1000l${ESC}?25h${ESC}?1049l`),
  draw: (lines) => process.stdout.write(`${ESC}H${lines.map((l) => `${l}${ESC}0m${ESC}K`).join("\r\n")}${ESC}J`),
};

module.exports = { c, strip, width, clip, link, fitSegments, bar, level, countdown, ago, screen };
