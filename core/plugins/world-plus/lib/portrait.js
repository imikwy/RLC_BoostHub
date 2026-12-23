"use strict";

/**
 * The portrait of a pack player without a photo: drawn by us, like the clubs' crests. A figure without a face in a
 * jersey with a headset, in two colours, with the player's initials on the chest. It never shows what a real player
 * looks like (nobody's face is made up), it only tells one player from the next.
 * Always the same for the same name, whatever club he plays for, so a career needs nothing in its save to draw it again.
 *
 * The main part asks (ArtBank.registerCrest with the spec), the game window draws (drawPortrait) and sends a PNG back.
 */

const VERSION = 1;
/** [background, jersey]: calm behind, the jersey clearly in front of it */
const PALETTES = [
  ["#1f2a44", "#e8b54a"], ["#132e35", "#2dd4bf"], ["#33203f", "#c084fc"], ["#3a1f1f", "#f87171"],
  ["#1b3326", "#4ade80"], ["#1c2b4a", "#60a5fa"], ["#3b2a18", "#fb923c"], ["#26262b", "#e5e7eb"],
  ["#2d1b36", "#f472b6"], ["#12303f", "#38bdf8"], ["#2f3318", "#bef264"], ["#1d1f3d", "#818cf8"],
  ["#3a1a2a", "#fb7185"], ["#23303a", "#94a3b8"], ["#3a3115", "#facc15"], ["#182c2c", "#a7f3d0"],
];
const HEADS = ["plain", "cap", "beanie", "hood"];
const JERSEYS = ["plain", "yoke", "sash", "stripe", "halves"];

function hash(s) {
  let h = 0x811c9dc5;
  const t = String(s || "");
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // the last characters reach every bit ("rafa" and "rafa." look different)
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

/** one or two letters for the jersey: "M0nkey M00n" -> "MM", "zen" -> "ZE", "10M GOAT" -> "1G" */
function initialsOf(name) {
  const words = String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const two = words.length >= 2 ? [...words[0]][0] + [...words[1]][0] : [...(words[0] || "?")].slice(0, 2).join("");
  return two.toUpperCase();
}

/** @returns {{ v: number, kind: "portrait", colors: string[], head: string, jersey: string, text: string, initials: string, flip: boolean }} */
function portraitSpec(name) {
  const h = hash(String(name || "").trim().toLowerCase());
  const colors = PALETTES[h % PALETTES.length].slice();
  return {
    v: VERSION,
    kind: "portrait",
    colors,
    head: HEADS[(h >>> 6) % HEADS.length],
    jersey: JERSEYS[(h >>> 10) % JERSEYS.length],
    text: "#14161c",
    initials: initialsOf(name),
    flip: ((h >>> 17) & 1) === 1,
  };
}

/** a colour mixed with black (t < 0) or white (t > 0) */
function mix(hex, t) {
  const n = parseInt(String(hex).slice(1), 16);
  const to = t < 0 ? 0 : 255;
  const k = Math.abs(t);
  const f = (v) => Math.round(v + (to - v) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** draw a portrait into a canvas context of size s x s */
function drawPortrait(c, spec, s, font) {
  const [back, shirt] = spec.colors;
  const dark = mix(shirt, -0.45);
  const skin = "#8b93a3";
  c.clearRect(0, 0, s, s);
  c.save();
  c.scale(s / 256, s / 256);

  // the wall behind: two light bands and a glow, like a media day
  const g = c.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, mix(back, 0.12));
  g.addColorStop(1, mix(back, -0.45));
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  c.save();
  if (spec.flip) {
    c.translate(256, 0);
    c.scale(-1, 1);
  }
  c.globalAlpha = 0.16;
  c.fillStyle = shirt;
  for (const x of [150, 206]) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x + 30, 0);
    c.lineTo(x - 90, 256);
    c.lineTo(x - 120, 256);
    c.closePath();
    c.fill();
  }
  c.restore();
  // a soft light behind the head: three flat rings (a gradient would triple the size of the PNG)
  c.fillStyle = "rgba(255,255,255,0.05)";
  for (const r of [118, 92, 68]) {
    c.beginPath();
    c.arc(128, 100, r, 0, Math.PI * 2);
    c.fill();
  }

  // hood behind the head
  if (spec.head === "hood") {
    c.fillStyle = dark;
    c.beginPath();
    c.ellipse(128, 108, 60, 72, 0, 0, Math.PI * 2);
    c.fill();
  }
  // neck
  c.fillStyle = mix(skin, -0.28);
  c.beginPath();
  c.moveTo(106, 132);
  c.lineTo(150, 132);
  c.lineTo(156, 182);
  c.lineTo(100, 182);
  c.closePath();
  c.fill();

  // jersey
  const body = () => {
    c.beginPath();
    c.moveTo(18, 256);
    c.bezierCurveTo(20, 206, 40, 190, 98, 172);
    c.quadraticCurveTo(128, 196, 158, 172);
    c.bezierCurveTo(216, 190, 236, 206, 238, 256);
    c.closePath();
  };
  body();
  c.fillStyle = shirt;
  c.fill();
  c.save();
  body();
  c.clip();
  c.fillStyle = dark;
  if (spec.jersey === "yoke") {
    c.beginPath();
    c.moveTo(0, 160);
    c.lineTo(256, 160);
    c.lineTo(256, 206);
    c.lineTo(128, 222);
    c.lineTo(0, 206);
    c.closePath();
    c.fill();
  } else if (spec.jersey === "sash") {
    c.beginPath();
    c.moveTo(48, 160);
    c.lineTo(88, 160);
    c.lineTo(236, 256);
    c.lineTo(180, 256);
    c.closePath();
    c.fill();
  } else if (spec.jersey === "stripe") {
    c.fillRect(44, 160, 16, 100);
    c.fillRect(196, 160, 16, 100);
  } else if (spec.jersey === "halves") c.fillRect(128, 150, 128, 110);
  const sh = c.createLinearGradient(0, 170, 0, 256);
  sh.addColorStop(0, "rgba(255,255,255,0.18)");
  sh.addColorStop(1, "rgba(0,0,0,0.28)");
  c.fillStyle = sh;
  c.fillRect(0, 150, 256, 110);
  c.restore();
  // collar
  c.strokeStyle = mix(shirt, -0.65);
  c.lineWidth = 7;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(98, 173);
  c.quadraticCurveTo(128, 198, 158, 173);
  c.stroke();

  // head: no face, light from one side
  const hg = c.createLinearGradient(spec.flip ? 170 : 86, 60, spec.flip ? 86 : 170, 150);
  hg.addColorStop(0, mix(skin, 0.22));
  hg.addColorStop(1, mix(skin, -0.3));
  c.fillStyle = hg;
  c.beginPath();
  c.moveTo(86, 90);
  c.bezierCurveTo(86, 30, 170, 30, 170, 90);
  c.bezierCurveTo(170, 128, 150, 152, 128, 152);
  c.bezierCurveTo(106, 152, 86, 128, 86, 90);
  c.closePath();
  c.fill();
  if (spec.head === "cap" || spec.head === "beanie") {
    c.fillStyle = dark;
    c.beginPath();
    c.moveTo(82, spec.head === "cap" ? 82 : 88);
    c.bezierCurveTo(80, 24, 176, 24, 174, spec.head === "cap" ? 82 : 88);
    c.quadraticCurveTo(128, 64, 82, spec.head === "cap" ? 82 : 88);
    c.closePath();
    c.fill();
    if (spec.head === "cap") {
      c.fillStyle = mix(shirt, -0.62);
      c.beginPath();
      c.moveTo(80, 82);
      c.quadraticCurveTo(128, 58, 176, 82);
      c.quadraticCurveTo(128, 96, 80, 82);
      c.closePath();
      c.fill();
    } else {
      c.strokeStyle = shirt;
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(84, 82);
      c.quadraticCurveTo(128, 60, 172, 82);
      c.stroke();
    }
  } else {
    // short hair
    c.fillStyle = "#2b303b";
    c.beginPath();
    c.moveTo(84, 88);
    c.bezierCurveTo(74, 22, 182, 22, 172, 88);
    c.bezierCurveTo(164, 66, 146, 60, 128, 62);
    c.bezierCurveTo(108, 60, 92, 68, 84, 88);
    c.closePath();
    c.fill();
  }
  // headset
  c.strokeStyle = "#14161c";
  c.lineWidth = 9;
  c.beginPath();
  c.arc(128, 92, 51, Math.PI * 1.04, Math.PI * 1.96);
  c.stroke();
  for (const x of [68, 172]) {
    c.fillStyle = "#14161c";
    c.beginPath();
    c.ellipse(x + 8, 100, 11, 19, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = shirt;
    c.beginPath();
    c.ellipse(x + 8, 100, 5, 10, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.lineWidth = 4;
  c.strokeStyle = "#14161c";
  c.beginPath();
  if (spec.flip) {
    c.moveTo(180, 116);
    c.quadraticCurveTo(172, 142, 146, 139);
  } else {
    c.moveTo(76, 116);
    c.quadraticCurveTo(84, 142, 110, 139);
  }
  c.stroke();

  // initials on the chest
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.font = `800 34px ${font || "sans-serif"}`;
  c.lineWidth = 7;
  c.strokeStyle = "rgba(255,255,255,0.75)";
  c.strokeText(spec.initials, 128, 230);
  c.fillStyle = spec.text;
  c.fillText(spec.initials, 128, 230);
  c.restore();
}

module.exports = { VERSION, portraitSpec, drawPortrait, initialsOf, PALETTES, HEADS, JERSEYS };
if (typeof ctx === "object" && ctx) ctx.worldPlusPortrait = module.exports;
