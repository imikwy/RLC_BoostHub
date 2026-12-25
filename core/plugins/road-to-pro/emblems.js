"use strict";

/**
 * The drawn signs of Road to Pro as SVG text: cup emblems, the six 6Mans crests, the signs of official accounts.
 * Pure functions (Node tests, the game window through ctx.roadEmblems). Real series have an emblem of their own; every
 * other cup gets one from twelve layouts, always the same for a series, so that a list of cups does not look like one
 * cup eight times. draw, games, redir, road, bird, rush, frost and prime come from the tournament list the owner sent.
 */

const FONT = "Segoe UI,system-ui,sans-serif";
function hash(str) {
  let v = 2166136261;
  for (const c of String(str || "")) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  return v >>> 0;
}
const esc = (s) => String(s || "").replace(/[<>&"]/g, "");
const word = (text, x, y, size, o = {}) => `<text x="${x}" y="${y}" text-anchor="middle" fill="${o.fill || "#fff"}" font-family="${FONT}" font-weight="${o.w || 900}" font-size="${size}"${o.i ? ' font-style="italic"' : ""}${o.ls ? ` letter-spacing="${o.ls}"` : ""}${o.t ? ` transform="${o.t}"` : ""}>${esc(text)}</text>`;
const grad = (id, a, b, c, dir = "x1='0' y1='0' x2='1' y2='1'") => `<linearGradient id="${id}" ${dir}><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;

// ------------------------------------------------------------------ real series (48 x 48)

const SERIES = {
  draw: ["#182445", () => '<path fill="#132440" d="M2 8L33 3l7 37-30 5z"/><path fill="#ffbe3d" d="M11 7l29-3 5 35-29 3z"/><path fill="#122342" d="M13 9l25-3 4 31-24 3z"/><path fill="#fff" d="M18 15l9-1q13 0 10 11-1 7-16 7l4-12h5l-2 7q7-3 4-8l-15 1z"/>'],
  games: ["#27a6ef", () => '<g fill="none" stroke="#27a6ef" stroke-width="5"><path d="M23 40H10V26a16 16 0 1 1 13 14z"/><circle cx="26" cy="24" r="7"/></g>'],
  redir: ["#7635ec", () => '<path fill="#7635ec" d="M3 37L16 7h22l6 8-7 14-9 1 8 11H23L14 26l11-1 4-8h-7L13 37z"/><path fill="#c785ff" d="M3 37l13-30h8L12 24z"/>'],
  road: ["#2353e2", () => '<path fill="#122c71" d="M4 7l20-5 20 5-4 24-16 15L8 31z"/><path fill="#367bff" d="M8 10l16-4 16 4-3 19-13 12-13-12z"/><path fill="#ffc240" d="M4 14l12 6 8-11 8 11 12-6-9 14H13z"/><path fill="#fff" d="M14 30h20l-10 8z"/>'],
  bird: ["#098ace", () => '<path fill="#094b9a" d="M3 9l20 6 15-6-3 9 12-2-14 13L21 44l-1-13-9-4 6-1z"/><path fill="#0bb1ff" d="M1 5l21 9 9 13-14-5-8-7 9 3zM38 6L24 16l7 6z"/><path fill="#fff" d="M27 18l5-2-2 4z"/>'],
  rush: ["#ff4b19", () => '<path fill="#ff5d19" d="M1 30L32 3l-3 11L46 9 14 45l6-16z"/><path fill="#ffb120" d="M4 29l28-26-14 20z"/>'],
  frost: ["#368aea", () => '<path stroke="#3289fb" stroke-width="5" d="M24 3v42M5 14l38 20M5 34l38-20M15 7l9 8 9-8m0 34-9-8-9 8" fill="none"/><path stroke="#cfe6ff" stroke-width="1.4" d="M24 6v36M8 15.500l32 17M8 32.500l32-17" fill="none"/>'],
  prime: ["#523cb9", () => '<path fill="#613ddb" d="M3 9h35l7 9-11 14H20l6-10h5l3-5H21L10 41H0l12-24H3z"/><path fill="#a48bff" d="M3 9h35l2 2.600H15z"/>'],
  salt: ["#3f93c4", (g) => `<defs>${grad(g, "#e9fbff", "#7cc8e8", "#2a6f9e")}</defs><path fill="#173349" d="M4 38h40l-5 7H9z"/><path fill="url(#${g})" d="M15 38l-6-14 7-10 6 9 3-19 11 14-2 9 6-2-3 13z"/><path fill="#fff" opacity=".65" d="M25 4l3 13-4 20-2-14zM16 14l2 10-3 13-6-13z"/>`],
  sel: ["#0a955f", (g) => `<defs>${grad(g, "#2fe0a0", "#0a955f", "#054c33")}</defs><path fill="url(#${g})" d="M24 2l19 8v14c0 11-8 18-19 22C13 42 5 35 5 24V10z"/><path fill="none" stroke="#e9ffe9" stroke-width="2.300" stroke-linecap="round" d="M24 34V17m0 0c-3-5-8-5-10-2m10 2c3-5 8-5 10-2m-10 2c-5-1-8 3-7 6m7-6c5-1 8 3 7 6"/><path stroke="#f0d28a" stroke-width="2.200" d="M15 37h18"/>`],
  urban: ["#ef553c", (g) => `<defs>${grad(g, "#ff9a5a", "#ef553c", "#7d1f24")}</defs><circle cx="24" cy="24" r="21" fill="url(#${g})"/><path fill="#1c1114" d="M5 33V22h5v-6h6v8h4V10l5-5 5 5v14h3v-7h7v7h3v9a21 21 0 0 1-38 0z"/><path fill="#ffd38a" d="M22 13h2v3h-2zM26 13h2v3h-2zM22 19h2v3h-2zM12 20h2v3h-2zM35 21h2v3h-2z"/>`],
  ets: ["#e33946", (g) => `<defs>${grad(g, "#ff8089", "#e33946", "#7a1420")}</defs><path fill="#1b2230" d="M3 7h42v29H3z"/><path fill="url(#${g})" d="M6 10h36v23H6z"/><path fill="#1b2230" d="M18 36h12l3 7H15z"/>${word("ETS", 24, 27, 13, { ls: "-.3" })}<path stroke="#fff" opacity=".35" d="M6 13h36"/>`],
  br: ["#16a479", (g) => `<defs>${grad(g, "#43d79d", "#139a6e", "#065040")}</defs><path fill="url(#${g})" d="M24 3l21 21-21 21L3 24z"/><path fill="#ffd84a" d="M24 9l15 15-15 15L9 24z"/><circle cx="24" cy="24" r="8.500" fill="#1d3f94"/><path fill="none" stroke="#fff" stroke-width="1.800" d="M16 22.500q9-3 16 4"/>`],
  tes: ["#e91680", (g) => `<defs>${grad(g, "#ff71b8", "#e91680", "#7b0a45")}</defs><path fill="url(#${g})" d="M5 5h38v11H30v27H18V16H5z"/><path fill="#fff" opacity=".9" d="M8 8h32v2.400H8zM21 18h2v22h-2z"/>`],
  cash: ["#19845e", (g) => `<defs>${grad(g, "#6fe3a6", "#19845e", "#0a3f2c")}</defs><rect x="3" y="10" width="42" height="28" rx="6" fill="url(#${g})"/><rect x="7" y="14" width="34" height="20" rx="3" fill="none" stroke="#d9ffe9" opacity=".7"/><circle cx="24" cy="24" r="7.500" fill="#0c3b2a"/>${word("$", 24, 29, 14, { fill: "#a9f5cc" })}`],
  off: ["#3063f4", (g) => `<defs>${grad(g, "#8fb0ff", "#3063f4", "#142a7a")}</defs><circle cx="24" cy="24" r="21" fill="url(#${g})"/><circle cx="24" cy="24" r="8" fill="#ffcf5a"/><path stroke="#ffcf5a" stroke-width="2.600" stroke-linecap="round" d="M24 9v3M24 36v3M9 24h3M36 24h3M13.500 13.500l2 2M32.500 32.500l2 2M34.500 13.500l-2 2M15.500 32.500l-2 2"/>`],
  rlgc: ["#aa46e6", (g) => `<defs>${grad(g, "#ff9bd6", "#aa46e6", "#4b1b86")}</defs><path fill="url(#${g})" d="M24 44C8 33 3 25 3 16 3 8 9 4 15 4c4 0 7 2 9 5 2-3 5-5 9-5 6 0 12 4 12 12 0 9-5 17-21 28z"/><path fill="none" stroke="#fff" stroke-width="2.600" d="M31 16a9 9 0 1 0 1 10h-8"/>`],
  sked: ["#ff5044", (g) => `<defs>${grad(g, "#ff9a7a", "#ff5044", "#8f1a20")}</defs><path fill="url(#${g})" d="M6 8h36v34H6z"/><path fill="#2a0d10" d="M6 8h36v9H6z"/><path fill="#fff" d="M13 4h4v8h-4zM31 4h4v8h-4z"/><path fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" d="M31 22H18v7h12v7H16"/>`],
  gen: ["#8531ce", (g) => `<defs>${grad(g, "#d49bff", "#8531ce", "#340f5e")}</defs><circle cx="24" cy="24" r="21" fill="url(#${g})"/><g fill="none" stroke="#fff" stroke-width="2.400"><path d="M15 8c0 10 18 12 18 32"/><path d="M33 8c0 10-18 12-18 32"/></g><path stroke="#fff" opacity=".8" stroke-width="1.600" d="M17 13h14M20 18h8M20 30h8M17 35h14"/>`],
  stride: ["#2563eb", (g) => `<defs>${grad(g, "#8ab6ff", "#2563eb", "#0d2872")}</defs><path fill="url(#${g})" d="M2 37l13-26h9L11 37z"/><path fill="#5ea0ff" d="M15 37l13-26h8L23 37z"/><path fill="#dcebff" d="M28 37l13-26h5L33 37z"/>`],
  legion: ["#48607f", (g) => `<defs>${grad(g, "#b9cbe2", "#48607f", "#18222f")}</defs><path fill="url(#${g})" d="M24 2l18 9v13c0 11-7 17-18 22C13 41 6 35 6 24V11z"/><path fill="#0d131b" d="M24 9l11 6v5l-11-5-11 5v-5zM24 19l11 5v5l-11-5-11 5v-5zM24 29l9 4-9 7-9-7z"/>`],
};

// ------------------------------------------------------------------ twelve layouts for all the others (64 x 64)

const LAYOUTS = [
  // a motorsport chevron
  (c, id) => `<path fill="url(#${id})" d="M6 8h52L49 44 32 58 15 44z"/><path fill="${c.dark}" d="M13 13h38l-7 27-12 10-12-10z"/><path fill="${c.a}" d="M18 34l14 10 14-10v6L32 50 18 40z"/>${word(c.tag, 32, 31, c.fit(17), { i: 1 })}`,
  // a round seal
  (c, id) => `<circle cx="32" cy="32" r="27" fill="url(#${id})"/><circle cx="32" cy="32" r="21" fill="${c.dark}"/><circle cx="32" cy="32" r="24" fill="none" stroke="${c.a}" stroke-width="1.600" stroke-dasharray="1.500 3.600"/><path fill="${c.a}" d="M20 41h24l-2.500 3h-19z"/>${word(c.tag, 32, 37, c.fit(17))}`,
  // speed lines through a monogram
  (c, id) => `<path fill="url(#${id})" d="M16 6h44L48 58H4z"/><path fill="${c.a}" opacity=".9" d="M12 22h12l-1 4H11zM9 34h10l-1 4H8zM6.500 46h8l-1 4h-8z"/><path fill="${c.dark}" opacity=".5" d="M50 6h10L48 58H38z"/>${word(c.tag, 35, 39, c.fit(21), { i: 1 })}`,
  // a crest in two halves
  (c, id) => `<path fill="url(#${id})" d="M32 4l24 8v19c0 15-9 24-24 29C17 55 8 46 8 31V12z"/><path fill="${c.dark}" d="M32 4l24 8v19c0 15-9 24-24 29z" opacity=".75"/><path stroke="${c.a}" stroke-width="2" d="M32 5v54"/>${word(c.tag[0], 20, 38, 20, { fill: c.dark })}${word(c.tag[1] || c.tag[0], 44, 38, 20, { fill: c.a })}`,
  // a hard word block
  (c, id) => `<rect x="5" y="12" width="54" height="40" fill="url(#${id})"/><rect x="5" y="12" width="54" height="9" fill="${c.a}"/><rect x="5" y="44" width="30" height="8" fill="${c.dark}"/>${word(c.long, 32, 40, Math.min(17, 78 / Math.max(3, c.long.length)), { ls: "-.6" })}`,
  // a neon ring
  (c, id) => `<circle cx="32" cy="32" r="28" fill="${c.dark}"/><circle cx="32" cy="32" r="23" fill="none" stroke="url(#${id})" stroke-width="5"/><circle cx="32" cy="32" r="23" fill="none" stroke="#fff" stroke-width="1" opacity=".75"/><path stroke="${c.a}" stroke-width="3" stroke-linecap="round" d="M32 3v7M32 54v7"/>${word(c.tag, 32, 38, c.fit(18), { fill: c.a })}`,
  // a burst
  (c, id) => `<path fill="url(#${id})" d="${burst(32, 32, 30, 22, 12)}"/><circle cx="32" cy="32" r="17" fill="${c.dark}"/><circle cx="32" cy="32" r="17" fill="none" stroke="${c.a}" stroke-width="2"/>${word(c.tag, 32, 38, c.fit(16))}`,
  // a cup with wings
  (c, id) => `<path fill="${c.a}" opacity=".85" d="M21 20L3 14l4 9-3 1 7 7-3 1 13 7zM43 20l18-6-4 9 3 1-7 7 3 1-13 7z"/><path fill="url(#${id})" d="M18 10h28v14c0 10-6 16-14 18-8-2-14-8-14-18z"/><path fill="url(#${id})" d="M28 41h8v7h7v6H21v-6h7z"/>${word(c.tag, 32, 30, c.fit(14), { fill: c.dark })}`,
  // a circuit hexagon
  (c, id) => `<path fill="url(#${id})" d="M32 3l25 14.500v29L32 61 7 46.500v-29z"/><path fill="${c.dark}" d="M32 11l18 10.500v21L32 53 14 42.500v-21z"/><path fill="none" stroke="${c.a}" stroke-width="1.800" d="M14 32h7l4 5M50 32h-7l-4-5M32 11v7M32 53v-7"/><circle cx="32" cy="18" r="2.200" fill="${c.a}"/><circle cx="32" cy="46" r="2.200" fill="${c.a}"/>${word(c.tag, 32, 37.5, c.fit(14))}`,
  // type only
  (c, id) => `<rect x="4" y="4" width="56" height="56" rx="13" fill="${c.dark}"/><path fill="url(#${id})" d="M12 47h40v5H12z"/><path fill="${c.a}" d="M12 12h9v3h-9z"/>${word(c.tag, 32, 41, c.fit(27), { w: 800, ls: "-1.500" })}`,
  // a pennant
  (c, id) => `<path fill="${c.dark}" d="M9 4h4v56H9z"/><path fill="url(#${id})" d="M13 8h45l-9 13 9 13H13z"/><path fill="${c.a}" d="M13 34h33l-6 8 6 8H13z" opacity=".9"/>${word(c.tag, 31, 27, c.fit(15), { i: 1 })}`,
  // a ball on its way
  (c, id) => `<circle cx="38" cy="28" r="20" fill="url(#${id})"/><path fill="none" stroke="${c.dark}" stroke-width="1.800" opacity=".7" d="M38 8c-7 6-9 13-9 20s2 14 9 20M20 19c8 5 28 5 36 0M20 37c8-5 28-5 36 0"/><path fill="none" stroke="${c.a}" stroke-width="4" stroke-linecap="round" d="M4 50c12 9 32 9 46-2"/><path fill="none" stroke="${c.a}" stroke-width="2" stroke-linecap="round" opacity=".6" d="M8 58c10 5 24 5 34 0"/>${word(c.tag, 38, 34, c.fit(16))}`,
];
function burst(cx, cy, out, inner, n) {
  let d = "";
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2, r = i % 2 ? inner : out;
    d += `${i ? "L" : "M"}${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;
  }
  return d + "z";
}

const RULES = [
  [/The Draw/i, "draw"], [/gamescom/i, "games"], [/Redirect/i, "redir"], [/Champions Road/i, "road"], [/BlueBird/i, "bird"], [/Rocket Rush/i, "rush"],
  [/Blizzard|Frost/i, "frost"], [/Prime eLeague/i, "prime"], [/Salt Mine/i, "salt"], [/Saudi eLeague/i, "sel"], [/Urban Series/i, "urban"], [/LAN ETS/i, "ets"],
  [/eBrasileir|Virada/i, "br"], [/T-esports/i, "tes"], [/Monthly Cash Cup/i, "cash"], [/Offseason Open/i, "off"], [/RLGC/i, "rlgc"], [/Sked/i, "sked"], [/Genesis|Doubles Commit/i, "gen"],
  [/Stride/i, "stride"], [/Rise of Legion/i, "legion"],
];
/** each tier has colours of its own: mint for the open cups, blue, violet, orange */
const HUES = { G: [158, 172, 186], D: [208, 222, 236], C: [262, 278, 296], B: [18, 30, 42] };
const SKIP = new Set(["the", "of", "and", "cup", "open", "series", "1v1", "2v2", "3v3", "s"]);

/** what the page data says about a cup's sign: { kind, primary, accent, tag, long } */
function specOf(name, tier) {
  if (/RLCS/i.test(name)) return { kind: "rlcs", primary: "#1e64dc", accent: "#f2cf83", tag: "RLCS" };
  if (/Esports World Cup|EWC/i.test(name)) return { kind: "ewc", primary: "#d9a943", accent: "#fff1c2", tag: "EWC" };
  if (/FIFAe/i.test(name)) return { kind: "fifae", primary: "#0b5cff", accent: "#c8f04b", tag: "FIFAe" };
  const words = String(name || "Cup").replace(/[^A-Za-z0-9α ]/g, " ").trim().split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !SKIP.has(w.toLowerCase())), use = main.length ? main : words;
  const tag = ((use[0]?.[0] || "R") + (use[1]?.[0] || use[0]?.[1] || "L")).toUpperCase(), long = (use[0] || "CUP").toUpperCase().slice(0, 8);
  const own = RULES.find(([re]) => re.test(name));
  if (own) return { kind: own[1], primary: SERIES[own[1]][0], accent: "#ffffff", tag };
  const h = hash("cup:" + name), hues = HUES[tier] || HUES.D, hue = hues[h % hues.length] + ((h >>> 5) % 13) - 6;
  return { kind: "l" + ((h >>> 9) % LAYOUTS.length), primary: `hsl(${hue} 70% 46%)`, accent: `hsl(${(hue + 28 + ((h >>> 14) % 3) * 24) % 360} 92% 72%)`, tag, long };
}

/** a cup's emblem; also for the plain signs an older save kept (shield, hex ...) */
function logoSvg(spec, size = 40) {
  const s = spec || { kind: "l3", primary: "#e5b453", accent: "#fff1c2", tag: "RL" };
  const id = `rl${hash([s.kind, s.primary, s.tag, size].join()).toString(36)}`;
  const open = (box) => `<svg viewBox="0 0 ${box} ${box}" width="${size}" height="${size}" aria-hidden="true">`;
  if (SERIES[s.kind]) return `${open(48)}${SERIES[s.kind][1](id)}</svg>`;
  // our own sign for the RLCS, not the league's logo
  if (s.kind === "rlcs") return `${open(64)}<defs>${grad(id, "#5b8cff", "#1e4fc4", "#0b1c4d")}</defs><path fill="#f2cf83" d="M32 2l26 9v20c0 16-10 25-26 31C16 56 6 47 6 31V11z"/><path fill="url(#${id})" d="M32 6l22 7.500V31c0 13.500-8 21.500-22 27-14-5.500-22-13.500-22-27V13.500z"/><path fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2" d="M18 20a18 18 0 0 1 28 0"/><circle cx="32" cy="18" r="5" fill="#fff"/><path fill="#0b1c4d" d="M4 29h56v14H4z"/><path fill="#f2cf83" d="M4 29h56v1.800H4zM4 41.200h56V43H4z"/>${word("RLCS", 32, 40, 12.5, { ls: ".6" })}</svg>`;
  if (s.kind === "ewc") return `${open(64)}<defs>${grad(id, "#fff0b8", "#d9a943", "#7a5210")}</defs><circle cx="32" cy="32" r="27" fill="#14110a"/><circle cx="32" cy="32" r="25" fill="none" stroke="url(#${id})" stroke-width="4"/><path fill="url(#${id})" d="M17 40l3-17 7 7 5-11 5 11 7-7 3 17z"/>${word("EWC", 32, 51, 9, { fill: "#f3cf6b", ls: ".6" })}</svg>`;
  if (s.kind === "fifae") return `${open(64)}<defs>${grad(id, "#5a93ff", "#0b5cff", "#062a80")}</defs><rect x="5" y="5" width="54" height="54" rx="12" fill="url(#${id})"/>${word("FIFAe", 32, 38, 16)}<path fill="#c8f04b" d="M14 44h36v4H14z"/></svg>`;
  const n = /^l\d+$/.test(s.kind) ? Number(s.kind.slice(1)) : hash(s.kind + s.tag) % LAYOUTS.length;
  const tag = String(s.tag || "RL").slice(0, 3);
  const c = { a: s.accent, tag, long: String(s.long || tag), dark: "#10141f", fit: (px) => (tag.length > 2 ? px * 0.72 : px) };
  return `${open(64)}<defs>${grad(id, s.accent, s.primary, "#141b2c")}</defs>${(LAYOUTS[n] || LAYOUTS[3])(c, id)}</svg>`;
}

// ------------------------------------------------------------------ the 6Mans crests, E to A, X and S (120 x 120)

const RANKS = {
  E: ["#c9dcf5", "#5b86c4", "#1d3357", "#eaf3ff"], D: ["#e6c8ff", "#9a4fe0", "#3d1273", "#f8edff"], C: ["#ffb3b8", "#d62a46", "#5c0b1d", "#fff0f1"],
  B: ["#ffe39a", "#e08a12", "#6b3303", "#fff8e4"], A: ["#b6ffdf", "#12b27a", "#03472f", "#effff8"],
  X: ["#ffc4ef", "#dc2f9c", "#4c0a38", "#fff0fa"], S: ["#ffffff", "#f1cf78", "#8a5f14", "#fffdf3"],
};
const mirror = (d) => `${d}<g transform="matrix(-1 0 0 1 120 0)">${d}</g>`;
function crestSvg(rank, size = 152) {
  const id = RANKS[rank] ? rank : "C", [light, base, deep, letter] = RANKS[id], g = `six${id}${Math.round(size)}`;
  const metal = `fill="url(#${g})"`, line = `stroke="${light}" stroke-opacity=".75" stroke-width="1.600"`;
  const face = (d, inner) => `<path ${metal} ${line} d="${d}"/><path fill="url(#${g}d)" d="${inner}"/>`;
  const shine = (d) => `<path fill="#fff" opacity=".16" d="${d}"/>`;
  const text = (y, px) => `<text x="60" y="${y}" text-anchor="middle" font-family="Montserrat,${FONT}" font-weight="900" font-size="${px}" fill="${letter}" stroke="${deep}" stroke-width="3" paint-order="stroke">${id}</text>`;
  const body = {
    // steel hexagon with one chevron
    E: () => face("M60 14l38 22v46l-38 24-38-24V36z", "M60 25l28 16.500v35L60 95 32 76.500v-35z") + `<path fill="none" stroke="${base}" stroke-width="4" d="M38 80l22 14 22-14"/>` + shine("M60 25v70L32 76.500v-35z") + text(73, 40),
    // cut diamond with side notches
    D: () => mirror(`<path ${metal} ${line} d="M22 46L8 60l14 14 6-14z"/>`) + face("M60 8l40 52-40 52-40-52z", "M60 23l28 37-28 37-28-37z") + `<path stroke="${light}" stroke-opacity=".5" fill="none" d="M60 8v15M60 97v15M20 60h12M88 60h12"/>` + shine("M60 23v74L32 60z") + text(74, 38),
    // forged shield with inner blades
    C: () => mirror(`<path ${metal} ${line} d="M24 30L10 22l6 26-8 6 12 10-4 14 14 4z"/>`) + face("M60 10l36 14-4 12 6 6v22c0 20-15 33-38 46-23-13-38-26-38-46V42l6-6-4-12z", "M60 23l26 10v31c0 14-10 23-26 33-16-10-26-19-26-33V33z") + mirror(`<path fill="${base}" d="M36 36l12 8-8 26z"/>`) + shine("M60 23v74c-16-10-26-19-26-33V33z") + text(75, 38),
    // two plates and first wings
    B: () => mirror(`<path ${metal} ${line} d="M30 40L3 24l6 15-6-1 9 13-6 1 11 11-5 2 20 10z"/>`) + `<path ${metal} ${line} d="M42 24l4-13 8 8 6-12 6 12 8-8 4 13z"/>` + face("M60 20l32 10v30c0 20-12 34-32 48-20-14-32-28-32-48V30z", "M60 32l22 7v22c0 14-8 23-22 34-14-11-22-20-22-34V39z") + `<path fill="none" stroke="${light}" stroke-opacity=".55" d="M60 26l27 8v26c0 17-10 29-27 42-17-13-27-25-27-42V34z"/>` + shine("M60 32v63c-14-11-22-20-22-34V39z") + text(75, 36),
    // double wings, a cut stone on top
    A: () => mirror(`<path ${metal} ${line} d="M32 36L1 14l7 18-7-2 9 14-7 0 10 12-6 2 25 12z"/><path fill="${base}" opacity=".85" d="M31 62L8 60l9 9-5 2 10 7-4 3 16 5z"/>`) + `<path fill="${light}" stroke="${deep}" d="M60 2l9 9-9 13-9-13z"/><path fill="${base}" d="M60 2l9 9h-18z"/><path ${metal} ${line} d="M38 28l6-12 8 8M82 28l-6-12-8 8"/>` + face("M60 22l30 11v27c0 20-11 34-30 49-19-15-30-29-30-49V33z", "M60 34l20 7.500V61c0 13-7 23-20 34-13-11-20-21-20-34V41.500z") + `<path fill="none" stroke="${light}" stroke-width="1.200" stroke-opacity=".8" d="M46 90l14 13 14-13M41 40l19-7 19 7"/>` + shine("M60 34v61c-13-11-20-21-20-34V41.500z") + text(76, 34),
    // two crossed blades behind the wings, a cut stone on top
    X: () => mirror(`<path ${metal} ${line} d="M18 4l9 3 62 84-7 6L20 13z"/><path fill="${base}" stroke="${deep}" stroke-width=".8" d="M74 97l18-14 3 5-6 5 11 14-7 5-10-14-6 4z"/>`) + mirror(`<path ${metal} ${line} d="M32 40L0 22l8 15-7-1 10 12-7 1 11 11-6 2 25 10z"/><path fill="${base}" opacity=".85" d="M31 66L9 65l9 9-5 2 10 7-4 3 15 4z"/>`) + `<path fill="${light}" stroke="${deep}" d="M60 1l10 10-10 14-10-14z"/><path fill="${base}" d="M60 1l10 10H50z"/>` + face("M60 22l30 11v27c0 20-11 34-30 49-19-15-30-29-30-49V33z", "M60 34l20 7.500V61c0 13-7 23-20 34-13-11-20-21-20-34V41.500z") + `<path fill="none" stroke="${light}" stroke-width="1.200" stroke-opacity=".8" d="M44 88l16 15 16-15M40 41l20-8 20 8"/>` + shine("M60 34v61c-13-11-20-21-20-34V41.500z") + text(76, 34),
    // three rows of feathers, laurel, crown
    S: () =>
      `<circle class="rp-six-halo" cx="60" cy="58" r="54" fill="url(#${g}h)"/>` +
      mirror(`<path ${metal} ${line} d="M34 34L0 6l6 18-6-1 8 14-7 0 9 12-7 1 10 10-6 3 27 12z"/><path fill="${base}" stroke="${deep}" stroke-width=".8" d="M34 46L10 30l6 13-5 0 8 10-5 1 9 8-5 3 16 8z"/><path fill="none" stroke="${light}" stroke-width="2.200" stroke-linecap="round" d="M24 84c3 14 14 23 30 28M25 88l-8-2M29 97l-9 1M37 105l-7 5M27 84l5-7M33 93l7-4M43 101l7-2"/>`) +
      `<path fill="url(#${g})" stroke="${deep}" stroke-width="1" d="M38 24L34 5l14 9L60 0l12 14 14-9-4 19z"/><circle cx="60" cy="13" r="3" fill="#fff"/><circle cx="43" cy="17" r="2" fill="#fff"/><circle cx="77" cy="17" r="2" fill="#fff"/>` +
      face("M60 24l29 10v26c0 19-11 33-29 47-18-14-29-28-29-47V34z", "M60 35l19.500 7V61c0 13-7 22-19.500 33-12.500-11-19.500-20-19.500-33V42z") + `<path fill="none" stroke="#fff" stroke-opacity=".9" d="M60 30l24 8.500V60c0 16-9 28-24 40-15-12-24-24-24-40V38.500z"/>` + shine("M60 35v59c-12.500-11-19.500-20-19.500-33V42z") + text(76, 35),
  }[id]();
  return `<svg class="rp-six rp-six-${id.toLowerCase()}" viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true"><defs>${grad(g, light, base, deep, "x1='.1' y1='0' x2='.9' y2='1'")}<radialGradient id="${g}d" cx=".5" cy=".3" r=".9"><stop offset="0" stop-color="${deep}"/><stop offset="1" stop-color="#090b11"/></radialGradient>${id === "S" ? `<radialGradient id="${g}h"><stop offset=".35" stop-color="#ffe9ae" stop-opacity=".5"/><stop offset="1" stop-color="#ffe9ae" stop-opacity="0"/></radialGradient>` : ""}</defs>${body}</svg>`;
}

/** the sign of an official account without a picture of its own */
function officialSvg(kind, size = 34) {
  const g = `off${kind}${size}`, box = (a, b, inner) => `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true"><defs>${grad(g, a, b, "#0c0f17")}</defs><circle cx="24" cy="24" r="24" fill="#12151e"/>${inner}</svg>`;
  if (kind === "sixmans") return box("#ffe3a0", "#d9a943", `<path fill="url(#${g})" d="M24 6l15 8.500v19L24 42 9 33.500v-19z"/><path fill="#12151e" d="M24 11l11 6v14l-11 6-11-6V17z"/>${word("6M", 24, 29.5, 13, { fill: "#ffe3a0", ls: "-.5" })}`);
  if (kind === "bracket") return box("#a9d0ff", "#4a86e8", `<path fill="none" stroke="url(#${g})" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M10 13h8v10h8M10 35h8V25M26 23h5M10 23.500h0"/><path fill="#ffe3a0" d="M32 16h9v5c0 4-2 6-4.500 7-2.500-1-4.500-3-4.500-7zM35 29h3v3h2v2h-7v-2h2z"/>`);
  if (kind === "ewc") return logoSvg({ kind: "ewc" }, size);
  if (kind === "wiki") return box("#cfe0ff", "#5a7fd0", `<path fill="url(#${g})" d="M24 7c7 9 11 14 11 20a11 11 0 0 1-22 0c0-6 4-11 11-20z"/>${word("L", 24, 33, 14, { fill: "#12151e" })}`);
  return box("#ffe7a8", "#d9a943", `<path fill="url(#${g})" d="M13 9h15c7 0 11 3 11 8 0 3-1.500 5-4 6 3.500 1 5.500 3.500 5.500 7 0 6-4.500 9-12 9H13zm8 6v6h6c2.500 0 4-1 4-3s-1.500-3-4-3zm0 12v6h7c2.500 0 4-1 4-3s-1.500-3-4-3z"/>`);
}

module.exports = { specOf, logoSvg, crestSvg, officialSvg, LAYOUTS: LAYOUTS.length, SERIES: Object.keys(SERIES) };
if (typeof ctx === "object" && ctx) ctx.roadEmblems = module.exports;
