"use strict";

/**
 * Animated title effects: earned, not given. Each effect has a challenge; what was played in Rocket League (the
 * plugin's match report, ranked results, the career's big titles) moves its progress; at the goal the effect is the
 * user's for good, in every career. The unlocked effects make the user's title move in Rocket League itself (the
 * BakkesMod plugin, titlefx.h: text, colour and glow, about 30 times a second) and in the hub.
 *
 * The record is signed (HMAC-SHA256 with a key of this machine): an effect written into the data file by hand does
 * not count and the record starts over. Not a lock against someone who changes the program itself, but nobody gets
 * them by editing a file.
 *
 * Only matches the hub started count (the plugin's report says so), never matches played on one's own.
 */

const crypto = require("crypto");
const os = require("os");

const L = (de, en) => ({ de, en });

/** the effects, in the order they are usually earned */
// each effect is an earned title of its own (its words over the car, a colour of Rocket League's, the effect)
const EFFECTS = [
  { id: "pulse", title: L("HERZSCHLAG", "HEARTBEAT"), look: "red", name: L("Herzschlag", "Heartbeat"), task: L("Gewinne 5 Ranked-Matches in Folge.", "Win 5 ranked matches in a row."), goal: 5 },
  { id: "fire", title: L("ON FIRE", "ON FIRE"), look: "gold", name: L("On Fire", "On Fire"), task: L("Schiess einen Hattrick in einem Match in Rocket League.", "Score a hat-trick in one match in Rocket League."), goal: 1 },
  { id: "frost", title: L("EISKALT", "ICE COLD"), look: "ice", name: L("Eiskalt", "Ice Cold"), task: L("Gewinne 3 Matches in Rocket League zu null.", "Win 3 matches in Rocket League without conceding."), goal: 3 },
  { id: "electric", title: L("HOCHSPANNUNG", "HIGH VOLTAGE"), look: "ice", name: L("Hochspannung", "High Voltage"), task: L("Gewinne 3 Matches in der Verlängerung.", "Win 3 matches in overtime."), goal: 3 },
  { id: "glitch", title: L("GLITCH IN DER MATRIX", "GLITCH IN THE MATRIX"), look: "pink", name: L("Glitch", "Glitch"), task: L("Dreh ein Match nach zwei Toren Rückstand und gewinne.", "Come back from two goals down and win."), goal: 1 },
  { id: "void", title: L("AUS DEM NICHTS", "OUT OF THE VOID"), look: "purple", name: L("Void", "Void"), task: L("Gewinne ein Ranked-Match gegen eine viel stärkere Lobby (+15 MMR oder mehr).", "Win a ranked match against a far stronger lobby (+15 MMR or more)."), goal: 1 },
  { id: "typewriter", title: L("DER CHRONIST", "THE CHRONICLER"), look: "white", name: L("Chronist", "Chronicler"), task: L("Spiel 50 Matches mit dem Hub in Rocket League.", "Play 50 matches with the hub in Rocket League."), goal: 50 },
  { id: "eternal", title: L("EWIG", "ETERNAL"), look: "gold", name: L("Ewig", "Eternal"), task: L("Erreiche Grand Champion in Ranked oder gewinne einen Major- oder WM-Titel in der Karriere.", "Reach Grand Champion in ranked, or win a Major or World title in a career."), goal: 1 },
  { id: "rainbow", title: L("SPEKTRUM", "SPECTRUM"), look: "ssl", name: L("Regenbogen", "Rainbow"), task: L("Schalte alle anderen Effekte frei.", "Unlock every other effect."), goal: 8 },
];
const IDS = EFFECTS.map((e) => e.id);
const byId = (id) => EFFECTS.find((e) => e.id === id) || null;

const SALT = "boosthub-title-fx-1";
function keyOf(extra) {
  let who = "";
  try {
    who = `${os.hostname()}|${os.userInfo().username}`;
  } catch (e) {
    who = os.hostname();
  }
  return crypto.createHash("sha256").update(`${SALT}|${who}|${extra || ""}`).digest();
}

const blank = () => ({ v: 1, progress: Object.fromEntries(IDS.map((id) => [id, 0])), unlocked: [], at: {}, sig: "" });

/** the part that is signed: the unlocks and the progress, in a fixed order */
function body(rec) {
  const p = {};
  for (const id of IDS) p[id] = Math.max(0, Math.floor(Number(rec.progress && rec.progress[id]) || 0));
  const u = IDS.filter((id) => (rec.unlocked || []).includes(id));
  return JSON.stringify({ p, u });
}
function sign(rec, key) {
  return crypto.createHmac("sha256", key).update(body(rec)).digest("hex");
}
/** a record as it is stored: unknown parts dropped, the signature checked. Returns { rec, tampered } */
function load(raw, key) {
  if (!raw || typeof raw !== "object") return { rec: blank(), tampered: false };
  const rec = blank();
  for (const id of IDS) rec.progress[id] = Math.max(0, Math.floor(Number(raw.progress && raw.progress[id]) || 0));
  rec.unlocked = IDS.filter((id) => Array.isArray(raw.unlocked) && raw.unlocked.includes(id));
  if (raw.at && typeof raw.at === "object") for (const id of rec.unlocked) if (typeof raw.at[id] === "string") rec.at[id] = raw.at[id].slice(0, 30);
  const empty = !rec.unlocked.length && IDS.every((id) => !rec.progress[id]);
  if (empty) return { rec: blank(), tampered: false };
  const want = sign(rec, key);
  const got = typeof raw.sig === "string" ? raw.sig : "";
  const ok = got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return { rec: blank(), tampered: true };
  rec.sig = want;
  return { rec, tampered: false };
}
function seal(rec, key) {
  rec.sig = sign(rec, key);
  return rec;
}

/** progress towards an effect: count up (or set at least), unlock at its goal. Returns the ids newly unlocked */
function bump(rec, id, { add = 0, atLeast = null, date = null } = {}) {
  const e = byId(id);
  if (!e || rec.unlocked.includes(id)) return [];
  const now = Math.max(0, Math.floor(Number(rec.progress[id]) || 0));
  let next = now + Math.max(0, Math.floor(add));
  if (atLeast != null) next = Math.max(next, Math.floor(Number(atLeast) || 0));
  rec.progress[id] = Math.min(e.goal, next);
  if (rec.progress[id] < e.goal) return [];
  rec.unlocked.push(id);
  rec.at[id] = date || new Date().toISOString().slice(0, 10);
  const out = [id];
  // the rainbow: every other one
  const others = IDS.filter((x) => x !== "rainbow");
  rec.progress.rainbow = others.filter((x) => rec.unlocked.includes(x)).length;
  if (rec.progress.rainbow >= byId("rainbow").goal && !rec.unlocked.includes("rainbow")) {
    rec.unlocked.push("rainbow");
    rec.at.rainbow = rec.at[id];
    out.push("rainbow");
  }
  return out;
}

/**
 * A match the user played in Rocket League (the plugin's report: { hub, team, score, overtime, players, goals }).
 * Returns the effects it unlocked.
 */
function fromReport(rec, rep, date) {
  if (!rep || !rep.hub || rep.online) return [];
  const mine = rep.team === 1 ? 1 : 0;
  const score = Array.isArray(rep.score) ? rep.score : [0, 0];
  const my = Number(score[mine]) || 0, their = Number(score[1 - mine]) || 0;
  const won = my > their;
  const me = (rep.players || []).find((p) => p && p.you) || null;
  const out = [];
  out.push(...bump(rec, "typewriter", { add: 1, date }));
  if (me && Number(me.goals) >= 3) out.push(...bump(rec, "fire", { add: 1, date }));
  if (won && their === 0) out.push(...bump(rec, "frost", { add: 1, date }));
  if (won && rep.overtime) out.push(...bump(rec, "electric", { add: 1, date }));
  if (won && deepestDeficit(rep.goals, mine) >= 2) out.push(...bump(rec, "glitch", { add: 1, date }));
  return out;
}

/** how far behind the user's team was at its worst, from the goals in order */
function deepestDeficit(goals, mine) {
  let d = 0;
  let worst = 0;
  for (const g of Array.isArray(goals) ? goals : []) {
    d += g && g.team === mine ? 1 : -1;
    worst = Math.min(worst, d);
  }
  return worst < 0 ? -worst : 0;
}

/** a ranked result ({ won, streak, delta, tier }); `gc`: the tier index of Grand Champion I */
function fromRanked(rec, ev, gc, date) {
  if (!ev) return [];
  const out = [];
  if (ev.won) out.push(...bump(rec, "pulse", { atLeast: Number(ev.streak) || 0, date }));
  if (ev.won && Number(ev.delta) >= 15) out.push(...bump(rec, "void", { add: 1, date }));
  if (Number.isFinite(gc) && Number(ev.tier) >= gc) out.push(...bump(rec, "eternal", { add: 1, date }));
  return out;
}

/** a big title in the career (the titles' kinds: Major or World champion) */
function fromTitle(rec, kind, date) {
  if (!/(^|_)(major|worlds|world_?cup)_?champion$|^multi_worlds$/.test(String(kind || ""))) return [];
  return bump(rec, "eternal", { add: 1, date });
}

/** every challenge with its task, progress and title (the Objectives page shows them as a group) */
function view(rec, lang, tr) {
  // tr: the translator of the plugin (other languages than German and English come from a pack)
  const t = (o) => (typeof tr === "function" ? tr(o) : lang === "de" ? o.de : o.en);
  return EFFECTS.map((e) => ({ id: e.id, name: t(e.name), title: t(e.title), task: t(e.task).replace(/\.$/, ""), goal: e.goal, progress: Math.min(e.goal, rec.progress[e.id] || 0), unlocked: rec.unlocked.includes(e.id), at: rec.at[e.id] || null }));
}

/** the earned title an unlocked effect gives (titles: { code, text, look, rank, src, fx }) */
function titleOf(id, lang) {
  const e = byId(id);
  if (!e) return null;
  const t = (o) => (lang === "de" ? o.de : o.en);
  return { code: `fx:${id}`, text: t(e.title), look: e.look, rank: 48, fx: id, src: { de: `Herausforderung: ${e.task.de}`, en: `Challenge: ${e.task.en}` } };
}

module.exports = { EFFECTS, IDS, byId, titleOf, keyOf, blank, load, seal, sign, bump, fromReport, fromRanked, fromTitle, deepestDeficit, view };
