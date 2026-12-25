"use strict";

/**
 * Names, links and ratings the rules and the pages read the same way. Pure functions; runs in the main process, in
 * Node (tests) and in the game window (base.js reads it from ctx.roadHandles).
 */

const Ranks = typeof require === "function" ? require("./ranks") : null;

// ------------------------------------------------------------------ official accounts

/** which official account a name is, or null for a person: a player called "Robot" is a player */
const OFFICIAL = {
  rlcs: ["RLCS", "RLCS Admin", "RLCS Administration", "RLCS Official"],
  ewc: ["EWC", "EWC Official", "Esports World Cup"],
  boosthub: ["BoostHub", "BoostHub RL", "BoostHub Bot", "BoostHub News", "BoostHub Events", "System"],
  sixmans: ["6Mans Bot", "RL6Mans News", "RL6Mans"],
  bracket: ["Bracket Bot", "Tournament Bot", "Tournament Admin"],
  wiki: ["Liquipedia Bot", "Liquipedia"],
};
const byOfficialName = new Map(Object.entries(OFFICIAL).flatMap(([kind, names]) => names.map((n) => [n.toLowerCase(), kind])));
const officialOf = (name) => byOfficialName.get(String(name || "").trim().toLowerCase()) || null;

// ------------------------------------------------------------------ invite links

const VANITY = [
  [/^(hub|BoostHub.*)$/i, "boosthub-rl"],
  [/^rlcs/i, "rlcs"],
  [/Esports World Cup|^EWC/i, "ewc-rl"],
  [/Solo Fastcup/i, "solofastcup"],
  [/Community 2v2 Clash/i, "community2v2"],
  [/Redirect/i, "redirectgg"],
  [/Friday Night Fastcup/i, "fnfastcup"],
];
/** the invite of a server: "discord.gg/solofastcup". Every edition of a series has the same one */
function vanityOf(server) {
  const name = String(server?.name || server || "");
  const known = VANITY.find(([re]) => re.test(name));
  if (known) return "discord.gg/" + known[1];
  const slug = name
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/\bs(?:eason)?\s*\d+\b|\bstage\s*\d+\b|#\s*\d+/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w, i, a) => !["the", "of"].includes(w) || a.length < 3).join("").slice(0, 24);
  return "discord.gg/" + (slug || "rl-cup");
}

// ------------------------------------------------------------------ @mentions

const EVERYONE = ["everyone", "here"];
/** the names a text may mention, ready for `mentions`: { set, max } */
function directory(names) {
  const set = new Set(EVERYONE);
  let max = 8;
  for (const n of names) {
    const low = String(n || "").toLowerCase();
    if (!low) continue;
    set.add(low);
    if (low.length > max) max = low.length;
  }
  return { set, max: Math.min(max, 40) };
}
const WORD = /[\p{L}\p{N}_]/u;
/**
 * Splits a text into [{ text }] and [{ text: "@M0nkey M00n", name: "M0nkey M00n" }]. The longest known name after the
 * @ wins, and it has to end where a word ends; "@[Some Name]" is always one name. Without a known name the old rule
 * holds: letters, digits, dot, dash and underscore.
 */
function mentions(text, dir) {
  const s = String(text || ""), out = [];
  let from = 0;
  const cut = (at, length, name) => {
    if (at > from) out.push({ text: s.slice(from, at) });
    out.push({ text: "@" + name, name });
    from = at + length;
  };
  for (let at = s.indexOf("@"); at >= 0; at = s.indexOf("@", Math.max(at + 1, from))) {
    if (at < from) continue;
    const before = s[at - 1];
    if (before && WORD.test(before)) continue; // an e-mail address
    const box = /^@\[([^\]\n]{1,40})\]/.exec(s.slice(at, at + 44));
    if (box) {
      cut(at, box[0].length, box[1]);
      continue;
    }
    let found = 0;
    for (let n = Math.min(dir?.max || 0, s.length - at - 1); n > 0; n--) {
      const end = s[at + 1 + n];
      if (end && WORD.test(end) && WORD.test(s[at + n])) continue;
      if (dir.set.has(s.slice(at + 1, at + 1 + n).toLowerCase())) {
        found = n;
        break;
      }
    }
    if (found) cut(at, found + 1, s.slice(at + 1, at + 1 + found));
    else {
      const plain = /^@([A-Za-z0-9_.\-]+)/.exec(s.slice(at));
      if (plain) {
        const name = plain[1].replace(/[.\-]+$/, "") || plain[1];
        cut(at, name.length + 1, name);
      }
    }
  }
  if (from < s.length) out.push({ text: s.slice(from) });
  return out;
}

// ------------------------------------------------------------------ the rating of somebody without an official one

/** the rating a Ranked MMR stands for: calibrated against real pros (top pros ~90-92; unproven ranked grinders cap ~82) */
function ovrOfMmr(mmr) {
  const m = Number(mmr) || 0;
  let o;
  if (m >= 2020) {
    const d = m - 2020;
    o = 75 + (9 * d) / (d + 150);
  } else if (m >= 1850) {
    o = 65 + (m - 1850) / 17;
  } else if (m >= 1650) {
    o = 55 + (m - 1650) / 20;
  } else {
    o = 42 + (m - 1360) / 22.3;
  }
  return Math.max(30, Math.min(83, o));
}
const SIX = { E: -1, D: -0.5, C: 0, B: 0.5, A: 1, X: 1.2, S: 1.5 };
/**
 * { official: true, ovr } for a player with a rating of the game, otherwise the estimate { ovr, low, high, sure }.
 * `met`: series and games you played with or against him. Everybody starts at plus or minus three; eight are enough
 * for one number. Unproven ranked players without an official pro OVR cap at 82 so they never outrate world #1 pros (~92).
 */
function rating(m, met = 0) {
  if (!m) return null;
  if (Number(m.ovr) > 0) return { official: true, ovr: Math.round(Number(m.ovr)) };
  const best = Math.max(Number(m.mmr2) || 0, Number(m.mmr3) || 0) || Number(m.mmr) || 0;
  if (!best) return null;
  const ovr = Math.max(30, Math.min(82, Math.round(ovrOfMmr(best) + (SIX[m.sixRank] || 0))));
  const spread = met >= 8 ? 0 : met >= 5 ? 1 : met >= 2 ? 2 : 3;
  return { official: false, ovr, low: ovr - spread, high: ovr + spread, sure: spread === 0, met };
}

/** full ranks between two ratings, in divisions: GC1 Div 1 to GC2 Div 1 is 4 */
const steps = (mmr, mode = 2) => {
  const r = (Ranks || (typeof ctx === "object" ? ctx.roadRanks : null)).rankInfo(mmr, mode);
  return r.tier * 4 + (r.div || 1);
};

/** the picture of somebody without a photo: by the name alone, the same in the hub and on Rocket League's scoreboard */
const AVATARS = 240; // scripts/road-avatars.js draws them
function avatarFile(name) {
  let v = 2166136261;
  for (const c of "avatar:" + (name || "bot")) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  return `road-to-pro/av-${String(((v >>> 0) % AVATARS) + 1).padStart(2, "0")}.jpg`;
}

module.exports = { avatarFile, AVATARS, officialOf, OFFICIAL, vanityOf, directory, mentions, rating, ovrOfMmr, steps };
if (typeof ctx === "object" && ctx) ctx.roadHandles = module.exports;
