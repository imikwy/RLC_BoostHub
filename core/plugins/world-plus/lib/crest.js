"use strict";

/**
 * A crest for a club without a logo of its own (most orgs of the packs: Liquipedia's team logos are not free to
 * use), drawn by us: a shape (shield, roundel, hexagon ...), the club's two colours with a pattern, and its tag.
 * Always the same for the same name, so a club keeps its crest in every career. The colours and the tag become the
 * club's own, so the crest, the kit colours and the tag on the scoreboard belong together like a club of the game.
 *
 * crestSpec(name, used) is pure (main process and window); drawCrest(ctx2d, spec, size, font) draws it on a canvas
 * (the game window: Node has no canvas). VERSION is in the picture's key: a new look means new pictures.
 */

const VERSION = 1;

/** colour pairs that look like esports clubs: [main, second] */
const PALETTES = [
  ["#1d4ed8", "#f5c542"], ["#b91c1c", "#111827"], ["#0f766e", "#e5e7eb"], ["#6d28d9", "#22d3ee"],
  ["#111827", "#f97316"], ["#be123c", "#f8fafc"], ["#0369a1", "#f8fafc"], ["#15803d", "#facc15"],
  ["#1f2937", "#a3e635"], ["#7c2d12", "#fbbf24"], ["#312e81", "#f472b6"], ["#0e7490", "#fde047"],
  ["#9f1239", "#fbbf24"], ["#1e3a8a", "#ef4444"], ["#18181b", "#e11d48"], ["#4c1d95", "#fcd34d"],
  ["#064e3b", "#34d399"], ["#c2410c", "#1c1917"], ["#0f172a", "#38bdf8"], ["#a21caf", "#0f172a"],
  ["#14532d", "#f8fafc"], ["#7f1d1d", "#e5e7eb"], ["#1e40af", "#93c5fd"], ["#27272a", "#d4d4d8"],
];
const SHAPES = ["shield", "round", "hex", "badge", "diamond", "pennant"];
const PATTERNS = ["solid", "split", "diag", "chevron", "band", "rings"];
/** words that say what a club is, not who: left out of its tag */
const FILLER = new Set(["esports", "esport", "e-sports", "e-sport", "gaming", "team", "club", "the", "gg", "rl", "rocket", "league", "of", "and", "de", "la", "el"]);

function hash32(s) {
  let h = 0x811c9dc5;
  const t = String(s || "");
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
/** letters without accents, and the ones NFKD keeps as they are written out (Þór -> thor) */
const SPELL = { "þ": "th", "ð": "d", "ø": "o", "æ": "ae", "œ": "oe", "\u00df": "ss", "ł": "l", "đ": "d", "ı": "i" };
const fold = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[þðøæœ\u00dfłđı]/g, (ch) => SPELL[ch] || ch)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

/** a tag from a club's name: the initials of its words (2 to 4), else its first letters; A-Z and 0-9 only */
function tagOf(name, used) {
  const clean = fold(name).replace(/[^a-z0-9 ]+/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const core = words.filter((w) => !FILLER.has(w));
  const ws = core.length ? core : words;
  const cands = [];
  if (ws.length >= 2) cands.push(ws.slice(0, 4).map((w) => w[0]).join(""));
  const one = ws.join("");
  if (one.length) {
    cands.push(one.slice(0, 3), one.slice(0, 4));
    if (one.length > 3) cands.push(one[0] + one.slice(-2));
  }
  const taken = used instanceof Set ? used : new Set(used || []);
  for (const c of cands) {
    const t = c.toUpperCase().slice(0, 4);
    if (t.length >= 2 && !taken.has(t)) return t;
  }
  const base = (cands[0] || "CLB").toUpperCase().slice(0, 3);
  for (let i = 2; i < 100; i++) if (!taken.has(base + i)) return (base + i).slice(0, 5);
  return base;
}

/** a light colour? (for the text on it) */
function light(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

/**
 * The crest of a club: { v, shape, pattern, colors: [main, second], text, tag, star }.
 * used: tags already taken (a Set), so a new club's tag is its own.
 */
function crestSpec(name, used) {
  const h = hash32(fold(name));
  const pal = PALETTES[h % PALETTES.length];
  const swap = ((h >>> 5) & 1) === 1 && !light(pal[0]);
  const colors = swap && !light(pal[1]) ? [pal[1], pal[0]] : pal.slice();
  const tag = tagOf(name, used);
  return {
    v: VERSION,
    shape: SHAPES[(h >>> 8) % SHAPES.length],
    pattern: PATTERNS[(h >>> 12) % PATTERNS.length],
    colors,
    text: light(colors[0]) ? "#111318" : "#ffffff",
    tag,
    star: ((h >>> 16) % 5) === 0,
  };
}

// ---------------------------------------------------------------------------------------------- drawing (window)

/** the outline of a shape in a square of side s (inset already applied by the caller's translate) */
function shapePath(c, shape, s) {
  c.beginPath();
  const w = s, hh = s;
  if (shape === "round") {
    c.arc(w / 2, hh / 2, s / 2, 0, Math.PI * 2);
  } else if (shape === "hex") {
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      const x = w / 2 + (s / 2) * Math.cos(a), y = hh / 2 + (s / 2) * Math.sin(a);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
  } else if (shape === "diamond") {
    c.moveTo(w / 2, 0);
    c.lineTo(w, hh / 2);
    c.lineTo(w / 2, hh);
    c.lineTo(0, hh / 2);
    c.closePath();
  } else if (shape === "badge") {
    const r = s * 0.2;
    c.moveTo(r, 0);
    c.arcTo(w, 0, w, hh, r);
    c.arcTo(w, hh, 0, hh, r);
    c.arcTo(0, hh, 0, 0, r);
    c.arcTo(0, 0, w, 0, r);
    c.closePath();
  } else if (shape === "pennant") {
    c.moveTo(0, 0);
    c.lineTo(w, 0);
    c.lineTo(w, hh * 0.62);
    c.lineTo(w / 2, hh);
    c.lineTo(0, hh * 0.62);
    c.closePath();
  } else {
    // shield: flat top with rounded shoulders, a pointed foot
    c.moveTo(w * 0.08, 0);
    c.lineTo(w * 0.92, 0);
    c.quadraticCurveTo(w, 0, w, hh * 0.08);
    c.lineTo(w, hh * 0.5);
    c.quadraticCurveTo(w, hh * 0.82, w / 2, hh);
    c.quadraticCurveTo(0, hh * 0.82, 0, hh * 0.5);
    c.lineTo(0, hh * 0.08);
    c.quadraticCurveTo(0, 0, w * 0.08, 0);
    c.closePath();
  }
}

function star(c, x, y, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    const px = x + rr * Math.cos(a), py = y + rr * Math.sin(a);
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
  c.fill();
}

/**
 * Draws a crest on a 2D canvas context of side `size` (transparent around it). font: a CSS font family.
 */
function drawCrest(c, spec, size, font) {
  const s = size;
  const pad = Math.round(s * 0.06);
  const inner = s - pad * 2;
  const [main, second] = spec.colors;
  c.clearRect(0, 0, s, s);
  c.save();
  c.translate(pad, pad);
  // the shape, a soft shadow under it
  c.save();
  c.shadowColor = "rgba(0,0,0,0.35)";
  c.shadowBlur = s * 0.04;
  c.shadowOffsetY = s * 0.015;
  shapePath(c, spec.shape, inner);
  c.fillStyle = main;
  c.fill();
  c.restore();
  // the pattern, inside the shape
  c.save();
  shapePath(c, spec.shape, inner);
  c.clip();
  c.fillStyle = second;
  const w = inner;
  if (spec.pattern === "split") c.fillRect(w / 2, 0, w / 2, w);
  else if (spec.pattern === "diag") {
    c.beginPath();
    c.moveTo(w, 0);
    c.lineTo(w, w);
    c.lineTo(0, w);
    c.closePath();
    c.fill();
  } else if (spec.pattern === "chevron") {
    c.beginPath();
    c.moveTo(0, w * 0.6);
    c.lineTo(w / 2, w * 0.82);
    c.lineTo(w, w * 0.6);
    c.lineTo(w, w);
    c.lineTo(0, w);
    c.closePath();
    c.fill();
  } else if (spec.pattern === "band") c.fillRect(0, w * 0.68, w, w * 0.14);
  else if (spec.pattern === "rings") {
    c.lineWidth = w * 0.05;
    c.strokeStyle = second;
    for (const r of [0.3, 0.42]) {
      c.beginPath();
      c.arc(w / 2, w / 2, w * r, 0, Math.PI * 2);
      c.stroke();
    }
  }
  // light from above
  const g = c.createLinearGradient(0, 0, 0, w);
  g.addColorStop(0, "rgba(255,255,255,0.22)");
  g.addColorStop(0.5, "rgba(255,255,255,0)");
  g.addColorStop(1, "rgba(0,0,0,0.18)");
  c.fillStyle = g;
  c.fillRect(0, 0, w, w);
  c.restore();
  // the rim: white, a dark line inside it
  shapePath(c, spec.shape, inner);
  c.lineWidth = s * 0.045;
  c.strokeStyle = "#f4f5f7";
  c.stroke();
  c.save();
  c.translate(s * 0.035, s * 0.035);
  shapePath(c, spec.shape, inner - s * 0.07);
  c.lineWidth = s * 0.012;
  c.strokeStyle = "rgba(0,0,0,0.35)";
  c.stroke();
  c.restore();
  // the tag, as big as fits, with a star over it now and then
  const tag = String(spec.tag || "").slice(0, 5);
  const cy = spec.shape === "pennant" || spec.shape === "shield" ? w * 0.47 : w * 0.53;
  let px = Math.round(w * (tag.length <= 2 ? 0.42 : tag.length === 3 ? 0.34 : 0.27));
  c.font = `800 ${px}px ${font || "sans-serif"}`;
  const maxW = w * (spec.shape === "diamond" ? 0.56 : 0.7);
  while (px > 12 && c.measureText(tag).width > maxW) {
    px -= 2;
    c.font = `800 ${px}px ${font || "sans-serif"}`;
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  // the text stands out on both colours: its own colour, a dark (or light) outline
  c.lineJoin = "round";
  // white letters over a white half (or dark ones over a dark half) would vanish: there the outline is a full one
  const lost = spec.pattern !== "solid" && light(spec.colors[1]) === light(spec.text);
  c.lineWidth = Math.max(2, px * (lost ? 0.2 : 0.12));
  c.strokeStyle = spec.text === "#ffffff" ? `rgba(0,0,0,${lost ? 0.95 : 0.45})` : `rgba(255,255,255,${lost ? 0.95 : 0.55})`;
  c.strokeText(tag, w / 2, cy);
  c.fillStyle = spec.text;
  c.fillText(tag, w / 2, cy);
  if (spec.star) {
    c.fillStyle = spec.text;
    star(c, w / 2, cy - px * 0.85, px * 0.22);
  }
  c.restore();
}

module.exports = { VERSION, crestSpec, tagOf, light, drawCrest, hash32, PALETTES, SHAPES, PATTERNS };
// in the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.worldPlusCrest = module.exports;
