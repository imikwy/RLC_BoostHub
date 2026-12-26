"use strict";

/**
 * Crests and faces in a historical career. BoostHub brings no pictures of clubs or players along: a club or player the
 * installed game knows wears the game's own crest or photo, every other club gets a crest World plus draws in its
 * colours, and the players of the bigger clubs a drawn portrait. The user's own logos (logos.js) come before all of it.
 */

const fs = require("node:fs");
const path = require("node:path");

const fold = (s) =>
  String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const LATER = { renaultvitality: "teamvitality", thegeneralnrg: "nrg", nrgesports: "nrg", gentlematesalpine: "gentlemates", furiaesports: "furia", quiktrippioneersgaming: "pioneers" };

let draw = null; // World plus: { crest(team), wearsCrest(team), portrait(name) }
let own = null; // what the game has: { crests: name -> { logo, ... }, nations: player -> country }
let mine = null; // the user's own logos: { scan(), of(name, era) } (logos.js)
let faces = () => ({}); // the photos the game has, by player ("vatira" -> file)

/** the game's data folder, found from its own engine */
function gameData() {
  const engine = Object.keys(require.cache).find((f) => /[\\/]engine[\\/]league\.js$/.test(f));
  return engine ? path.join(path.dirname(engine), "..", "data") : null;
}
function ofGame() {
  if (own) return own;
  own = { crests: new Map(), nations: new Map() };
  const dir = gameData();
  for (const file of dir ? ["rlcs.json", "rlcs-2027.json"] : []) {
    let j;
    try {
      j = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    } catch (e) {
      continue; // (another version of the game: drawn crests then)
    }
    for (const t of (j.regions || []).flatMap((r) => r.teams || [])) {
      if (t.logo) own.crests.set(fold(t.name), { logo: t.logo, logoLum: t.logoLum || 0, colors: t.colors });
      for (const p of t.players || []) own.nations.set(fold(p.name), p.nation || null);
    }
  }
  for (const file of dir ? ["free-agents.json", "free-agents-2027.json"] : []) {
    try {
      for (const p of JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")).players || []) if (!own.nations.has(fold(p.handle))) own.nations.set(fold(p.handle), p.nation || null);
    } catch (e) {
      continue;
    }
  }
  return own;
}

const gameCrest = (name) => ofGame().crests.get(fold(name)) || ofGame().crests.get(LATER[fold(name)]) || null;
/** the crest of a club for a page: the user's own, the game's, else a drawn one, else null @param {string} [era] the season */
function crest(name, look, era) {
  const m = mine && mine.of(name, era);
  if (m) return m;
  const g = gameCrest(name);
  if (g) return g.logo;
  return draw && draw.crest ? draw.crest({ name, abbrev: look.tag, colors: look.colors }) : null;
}
/** how light the game says a crest is (it puts a dark one on a light ground); 0 for every other picture */
const lumOf = (logo, name) => (((gameCrest(name) || {}).logo === logo && gameCrest(name).logoLum) || 0);
/** the key of the game's own photo of a player ("vatira"), null when it has none or means somebody of another country */
function photo(name, nation) {
  const key = fold(name);
  if (!key || !(faces() || {})[key]) return null;
  const theirs = ofGame().nations.get(key);
  return !theirs || !nation || theirs === nation ? key : null;
}

/** crests and faces for everybody in a career who has none (what the editor changed stays) */
function dress(state, era) {
  if (mine) mine.scan();
  const top = new Set();
  const strength = (t) => t.playerIds.reduce((n, id) => n + ((byId.get(id) || {}).rating || 0), 0) / Math.max(1, t.playerIds.length);
  const byId = new Map(state.players.map((p) => [p.id, p]));
  for (const t of state.teams) {
    if (!t.historyKey) continue;
    const g = gameCrest(t.name);
    const drawn = !t.logo || (draw && draw.wearsCrest && draw.wearsCrest(t));
    const own = mine && mine.of(t.name, era);
    // (a logo from the editor stays; one from the folder goes when its file is gone or another season has another)
    if (!drawn && t.logo !== t.historyLogo && !(own && g && t.logo === g.logo)) continue;
    if (own) Object.assign(t, { logo: own, logoLum: 0, historyLogo: own });
    else if (drawn || t.historyLogo) {
      delete t.historyLogo;
      if (g) Object.assign(t, { logo: g.logo, logoLum: g.logoLum });
      else if (draw && draw.crest) Object.assign(t, { logo: draw.crest(t), logoLum: 0 });
      else if (!drawn) Object.assign(t, { logo: null, logoLum: 0 });
    }
  }
  for (const r of new Set(state.teams.map((t) => t.region))) for (const t of state.teams.filter((x) => x.region === r).sort((a, b) => strength(b) - strength(a)).slice(0, 16)) top.add(t.id);
  if (state.userTeamId != null) top.add(state.userTeamId);
  for (const p of state.players) {
    if (!p.historyKey || p.isUser || p.teamId < 0) continue;
    p.gamePhoto = photo(p.name, p.nation) || undefined;
    if (p.gamePhoto || p.customPhoto) continue;
    if (top.has(p.teamId) && draw && draw.portrait) p.customPhoto = draw.portrait(p.name);
  }
}

module.exports = {
  crest,
  lumOf,
  photo,
  dress,
  /** World plus draws: set when it is on, null without it */
  setDrawing: (service) => (draw = service || null),
  /** the user's own logos (logos.js) */
  setOwn: (logos) => (mine = logos || null),
  /** read the user's logo folder again */
  scan: () => mine && mine.scan(),
  /** the game's photos: a function that gives them by player */
  setFaces: (fn) => (faces = fn || (() => ({}))),
};
