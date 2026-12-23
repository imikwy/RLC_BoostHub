// @ts-check
"use strict";

/** Save backups: the pure part (names, order, what is kept, a save's short description). */

/** how many season-start backups a career keeps; the user's own ones are never removed by themselves */
const KEEP_SEASONS = 5;
const KINDS = ["manual", "season"];

/** a save id as the game makes them; anything else (a path, "..") is no save of ours */
const goodId = (/** @type {any} */ id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(id);

/** our file for a backup: "2026-12-22T01-05-09-123Z.manual.json.gz" (its time as the game writes it, then the kind) */
function fileName(/** @type {Date} */ at, /** @type {string} */ kind) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
  return `${at.toISOString().replace(/[:.]/g, "-")}.${kind}.json.gz`;
}

/** what a file name says: { kind, at } or null when it is no backup ("game": the game's own, plain JSON) */
function parseName(/** @type {string} */ name) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z(?:\.([a-z]+)\.json\.gz|\.json)$/.exec(String(name));
  if (!m || (m[6] && !KINDS.includes(m[6]))) return null;
  const at = `${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`;
  return Number.isNaN(Date.parse(at)) ? null : { kind: m[6] || "game", at };
}

/** the season-start backups to remove: everything after the newest KEEP_SEASONS. @param {string[]} names */
function toPrune(names, keep = KEEP_SEASONS) {
  return names
    .filter((n) => (parseName(n) || {}).kind === "season")
    .sort()
    .reverse()
    .slice(keep);
}

/** a career in a save? (a broken or foreign file is not offered) */
const isCareer = (/** @type {any} */ save) =>
  !!save && !!save.state && Array.isArray(save.state.teams) && Array.isArray(save.state.players) && typeof save.state.currentDate === "string";

/** what the list shows of a save. @param {any} save */
function describe(save) {
  const s = save.state;
  const team = s.teams.find((/** @type {any} */ t) => t && t.id === s.userTeamId) || null;
  return {
    name: String(save.name || ""),
    club: team ? String(team.name) : null,
    season: Number(s.season) || 1,
    date: s.currentDate,
    mode: s.mode === "player" ? "player" : "manager",
  };
}

/** the new save's name: "Team Vitality (2027-03-12)"; an earlier restore's date is not added twice */
function restoredName(/** @type {string} */ name, /** @type {string} */ date) {
  const base = String(name || "Career").replace(/ \(\d{4}-\d{2}-\d{2}\)$/, "").slice(0, 60);
  return `${base} (${date})`;
}

module.exports = { KEEP_SEASONS, KINDS, goodId, fileName, parseName, toPrune, isCareer, describe, restoredName };
