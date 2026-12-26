"use strict";

const fs = require("fs");
const path = require("path");

/** which of the 240 pictures a player has: Road to Pro's choice, so it is the same one in its Discord; null without it */
function avatarFile(name) {
  try {
    return require("../road-to-pro/handles").avatarFile(name);
  } catch (e) {
    return null;
  }
}

/**
 * Ranked like online: everybody has a profile picture and a player banner of their own in Rocket League (Riesxz).
 *
 * RL Career Hub's plugin shows two pictures per player, found by the name in its folder `photos`:
 *   <key>.png            the picture spot on the scoreboard (128 x 128); for a pro it is their face
 *   _banner_<key>.png    the banner behind the name in the goal replay's "SCORED BY" box (378 x 76, times the size of
 *                        the interface). The game draws it for the squads of the two clubs only, everybody with the same
 *                        blue one
 * For a ranked match both are ours: the picture is one of BoostHub's 240 (scripts/road-avatars.js), the banner's
 * background is drawn here from shapes and colours, the name and the title on it by the game's own function. By the
 * name alone, so a player looks the same in every match (only two with the same picture in one match: the second takes
 * another). About every tenth keeps the standard banner, as online.
 *
 * The files are the career's too: what was there is kept aside before and put back when any other match starts, when the
 * hub starts, and when the plugin stops.
 *
 * RL Career Hub's plugin keeps a picture it has loaded by the player's name until Rocket League closes (seen 2026-12-26:
 * whoever was met in ranked kept the profile picture in the club's matches). So for each run of Rocket League it is
 * noted who was there with which kind of picture (`seen`); when somebody comes with another kind, the plugin has to be
 * loaded anew before the match (our plugin's command "hub-pictures").
 */

/** the key of a player's pictures, as RL Career Hub makes it */
const keyOf = (name) => String(name || "").replace(/[^A-Za-z0-9]+/g, "").toLowerCase();

function hash(text) {
  let v = 2166136261;
  for (const c of String(text)) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  v = Math.imul(v ^ (v >>> 15), 2246822507);
  return (v ^ (v >>> 13)) >>> 0;
}

const STYLES = ["stripes", "hex", "waves", "ridge", "rings", "shards", "grid", "beams"];
/** [left, right, shape] */
const COLORS = [
  ["#1a1f5c", "#b0386f", "#ff8a5c"], ["#06283d", "#1b7f8c", "#7af0d8"], ["#2a0f4f", "#7b4bd6", "#d6b3ff"], ["#0d3b2e", "#1f9d63", "#c1ffd2"],
  ["#5a1a08", "#e0701f", "#ffd9a0"], ["#10131c", "#3a4358", "#ffb02e"], ["#450616", "#c62348", "#ffb3c4"], ["#04263f", "#1674c4", "#a5dcff"],
  ["#1d2f06", "#6a9c1a", "#e3ff9b"], ["#38063f", "#b526b0", "#ffc0fb"], ["#141416", "#4b4b52", "#ef4848"], ["#122a70", "#5f8fe8", "#ffe14d"],
];

/** the look of a player's banner: { style, colors, seed }, or null for the standard one */
function bannerOf(name) {
  const v = hash("banner:" + keyOf(name));
  if (v % 10 === 0) return null;
  return { style: STYLES[(v >>> 3) % STYLES.length], colors: COLORS[(v >>> 9) % COLORS.length], seed: v };
}

/**
 * Runs in a hidden page: a background for each look, cut to the shape of the standard one (`base`, a data address).
 * @param {{ base: string, looks: any[], W: number, H: number }} o
 */
/* c8 ignore start */
async function drawBacks({ base, looks, W, H }) {
  const shape = new Image();
  shape.src = base;
  await shape.decode();
  return looks.map((look) => {
    if (!look) return base;
    let v = look.seed || 1;
    const rnd = () => ((v = (Math.imul(v, 1103515245) + 12345) >>> 0) >>> 8) / 16777216;
    const c = document.createElement("canvas");
    c.width = W * 2;
    c.height = H * 2;
    const g = c.getContext("2d");
    g.scale(2, 2);
    const [a, b, s] = look.colors;
    const fill = g.createLinearGradient(0, 0, W, H);
    fill.addColorStop(0, a);
    fill.addColorStop(1, b);
    g.fillStyle = fill;
    g.fillRect(0, 0, W, H);
    g.fillStyle = g.strokeStyle = s;
    const path = (points) => {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    };
    if (look.style === "stripes") {
      for (let x = W * 0.35; x < W + H; x += 16 + rnd() * 14) {
        const w = 3 + rnd() * 9;
        g.globalAlpha = 0.12 + rnd() * 0.4;
        path([[x, 0], [x + w, 0], [x + w - H * 0.6, H], [x - H * 0.6, H]]);
        g.fill();
      }
    } else if (look.style === "hex") {
      const r = 13;
      for (let y = 0, row = 0; y < H + r; y += r * 1.5, row++)
        for (let x = W * 0.3 + (row % 2) * r * 0.87; x < W + r; x += r * 1.74) {
          g.globalAlpha = Math.max(0, (x / W - 0.3) * rnd() * 0.9);
          path(Array.from({ length: 6 }, (_, i) => [x + (r - 1.5) * Math.sin((i * Math.PI) / 3), y + (r - 1.5) * Math.cos((i * Math.PI) / 3)]));
          g.fill();
        }
    } else if (look.style === "waves") {
      for (let k = 0; k < 5; k++) {
        const top = H * (0.2 + k * 0.17), amp = 5 + rnd() * 9, len = 55 + rnd() * 70, at = rnd() * 6;
        g.globalAlpha = 0.13 + k * 0.05;
        g.beginPath();
        g.moveTo(0, H);
        for (let x = 0; x <= W; x += 6) g.lineTo(x, top + Math.sin(x / len * 3 + at) * amp);
        g.lineTo(W, H);
        g.fill();
      }
    } else if (look.style === "ridge") {
      g.globalAlpha = 0.85;
      g.beginPath();
      g.arc(W * (0.7 + rnd() * 0.15), H * 0.42, 17, 0, 7);
      g.fill();
      for (let k = 0; k < 3; k++) {
        g.globalAlpha = 0.45 + k * 0.2;
        g.fillStyle = k === 2 ? "#0b0d16" : a;
        const pts = [[0, H]];
        for (let x = 0; x <= W + 30; x += 30) pts.push([x, H * (0.55 + k * 0.14) - rnd() * 22]);
        path([...pts, [W, H]]);
        g.fill();
      }
    } else if (look.style === "rings") {
      const x = W * (0.72 + rnd() * 0.15), y = H * (0.3 + rnd() * 0.4);
      for (let r = 10; r < 190; r += 13) {
        g.globalAlpha = Math.max(0.05, 0.6 - r / 260);
        g.lineWidth = 2 + rnd() * 5;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.stroke();
      }
    } else if (look.style === "shards") {
      for (let k = 0; k < 26; k++) {
        const x = W * (0.3 + rnd() * 0.7), y = rnd() * H, r = 8 + rnd() * 26, t = rnd() * 6;
        g.globalAlpha = 0.08 + rnd() * 0.4;
        path([[x + r * Math.cos(t), y + r * Math.sin(t)], [x + r * 0.6 * Math.cos(t + 2), y + r * 0.6 * Math.sin(t + 2)], [x + r * Math.cos(t + 4), y + r * Math.sin(t + 4)]]);
        g.fill();
      }
    } else if (look.style === "grid") {
      g.lineWidth = 1.2;
      g.globalAlpha = 0.55;
      for (let k = -14; k <= 14; k++) {
        g.beginPath();
        g.moveTo(W * 0.62 + k * 9, H * 0.45);
        g.lineTo(W * 0.62 + k * 46, H);
        g.stroke();
      }
      for (let y = H * 0.45, d = 3; y < H; y += d, d *= 1.5) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
    } else {
      const x = W * 0.86, y = H * 1.1;
      for (let k = 0; k < 13; k++) {
        const t = Math.PI + (k / 13) * Math.PI, w = 0.05 + rnd() * 0.07;
        g.globalAlpha = 0.12 + rnd() * 0.3;
        path([[x, y], [x + 460 * Math.cos(t), y + 460 * Math.sin(t)], [x + 460 * Math.cos(t + w), y + 460 * Math.sin(t + w)]]);
        g.fill();
      }
    }
    // the name stands on the left: calmer there
    g.globalAlpha = 1;
    const calm = g.createLinearGradient(0, 0, W * 0.75, 0);
    calm.addColorStop(0, "rgba(6,8,16,.62)");
    calm.addColorStop(1, "rgba(6,8,16,0)");
    g.fillStyle = calm;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "destination-in";
    g.drawImage(shape, 0, 0, W, H);
    return c.toDataURL("image/png");
  });
}
/* c8 ignore stop */

/**
 * @param {{
 *   photos: () => string | null, keep: () => string, assets: string, log: any,
 *   image?: (file: string) => Buffer | null,
 *   banners?: (specs: any[]) => Promise<(Buffer | null)[]>
 * }} io  photos: the folder of RL Career Hub's plugin; keep: a folder of ours for what was there; assets: core/assets;
 *        image: a picture as a 128 x 128 PNG; banners: the banners of these players ({ name, title, look })
 */
module.exports = function makeProfiles(io) {
  const kept = (name) => path.join(io.keep(), name);
  const LIST = "worn.json";
  const read = () => {
    try {
      const j = JSON.parse(fs.readFileSync(kept(LIST), "utf8"));
      return j && Array.isArray(j.files) ? j : null;
    } catch (e) {
      return null;
    }
  };
  let turn = 0;

  /** one file of ours; what stood there is kept first, and noted before anything is written */
  function put(dir, worn, name, bytes) {
    const at = path.join(dir, name);
    if (!worn.files.some((x) => x.name === name)) {
      const had = fs.existsSync(at);
      if (had) fs.copyFileSync(at, kept(name));
      worn.files.push({ name, had });
      fs.writeFileSync(kept(LIST), JSON.stringify(worn));
    }
    fs.writeFileSync(at, bytes);
  }

  /** everything as it was before; true when there was something to put back */
  function restore() {
    turn++;
    const worn = read();
    if (!worn) return false;
    const left = [];
    for (const x of worn.files) {
      const name = path.basename(String(x.name)), at = path.join(worn.dir, name), was = kept(name);
      try {
        if (x.had) {
          fs.copyFileSync(was, at);
          fs.rmSync(was, { force: true });
        } else fs.rmSync(at, { force: true });
      } catch (e) {
        // held by Rocket League for a moment: again next time (one whose copy is gone cannot come back)
        if (!x.had || fs.existsSync(was)) left.push(x);
      }
    }
    try {
      if (left.length) fs.writeFileSync(kept(LIST), JSON.stringify({ ...worn, files: left }));
      else fs.rmSync(kept(LIST), { force: true });
    } catch (e) {
      io.log.warn("ranked profiles: the list could not be written:", e);
    }
    return true;
  }

  /**
   * The players of a ranked match: their pictures and banners.
   * @param {{ name: string, title?: any, own?: boolean }[]} people  name: in Rocket League; own: the user chose a picture
   *        for them, which stays
   */
  async function wear(people) {
    restore();
    const dir = io.photos();
    const all = (Array.isArray(people) ? people : []).map((p) => ({ ...p, key: keyOf(p && p.name) })).filter((p) => p.key);
    if (!dir || !all.length) return 0;
    const mine = turn;
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(io.keep(), { recursive: true });
    const worn = { dir, files: /** @type {any[]} */ ([]) };
    let n = 0;
    const taken = new Set();
    for (const p of all) {
      if (p.own) continue;
      let file = avatarFile(p.name);
      for (let k = 2; file && taken.has(file) && k < 20; k++) file = avatarFile(p.name + "#" + k);
      taken.add(file);
      const png = io.image && file ? io.image(path.join(io.assets, ...file.split("/"))) : null;
      if (png) put(dir, worn, `${p.key}.png`, png), n++;
    }
    if (io.banners) {
      const pngs = await io.banners(all.map((p) => ({ name: p.name, title: p.title || null, look: bannerOf(p.name) })));
      if (mine !== turn) return n; // another match started meanwhile: its files are not ours any more
      all.forEach((p, i) => pngs && pngs[i] && put(dir, worn, `_banner_${p.key}.png`, pngs[i]));
    }
    return n;
  }

  const SEEN = "seen.json";
  /**
   * Who plays the match that starts now, and with which kind of picture ("face", "profile").
   * @param {number} pid Rocket League's process, 0 when it is closed (then it loads everything anew by itself)
   * @param {{ name: string, kind: string }[]} people
   * @returns {boolean} true: somebody was there with another kind since Rocket League opened
   */
  function seen(pid, people) {
    let was = /** @type {any} */ (null);
    try {
      was = JSON.parse(fs.readFileSync(kept(SEEN), "utf8"));
    } catch (e) {
      /* nobody yet */
    }
    const now = Object.fromEntries((people || []).map((p) => [keyOf(p.name), p.kind]).filter(([k]) => k));
    // 0 then: Rocket League opened for that match, so it is the one that runs now
    const old = was && pid && (was.pid === pid || !was.pid) && was.kinds ? was.kinds : {};
    const other = Object.keys(now).some((k) => old[k] && old[k] !== now[k]);
    try {
      fs.mkdirSync(io.keep(), { recursive: true });
      // loaded anew it has forgotten everybody
      fs.writeFileSync(kept(SEEN), JSON.stringify({ pid, kinds: other ? now : { ...old, ...now } }));
    } catch (e) {
      io.log.warn("ranked profiles: who was seen could not be noted:", e);
    }
    return other;
  }

  return { wear, restore, seen };
};

/** a title on the banner: its colour, and a dark edge instead of a glow of the same colour (red on red could not be read) */
function titleOf(t) {
  if (!t || !t.text) return null;
  const hex = (/** @type {any} */ c) => "#" + String(c || "").replace("#", "").toLowerCase();
  const color = /^#[0-9a-f]{6}$/.test(hex(t.color)) ? hex(t.color) : "#ffffff";
  const glow = /^#[0-9a-f]{6}$/.test(hex(t.glow)) && hex(t.glow) !== color ? hex(t.glow) : "#05070d";
  return { text: String(t.text).toUpperCase(), color, glow };
}

Object.assign(module.exports, { keyOf, bannerOf, titleOf, drawBacks, STYLES, COLORS });
