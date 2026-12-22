// @ts-check
"use strict";

/**
 * BoostHub Brain (brain/): our own bot, a utility AI without machine learning that plays like a person of a rank
 * and in a style. This file is the hub's side: the profile each career player gets and the bot.toml that starts the
 * bot on the hub's Python. The bot itself is Python (brain/bot.py, brain/README.md).
 *
 * Design by Mr Figg [DUCK] (BoostHub community): decision brain (utility AI with softmax temperature, continuity
 * lock, team blackboard), execution (controllers with steady human imperfection), profiles per player.
 *
 *   TIERS                    brain/tiers.json: per rank (0 Bronze I .. 21 SSL) temperature, reaction, aim noise and
 *                            the mechanics the tier uses; shared with the Python side
 *   STYLES                   trait sets: aggressive, mechanical, positional, boost-greedy, playmaker, balanced
 *   styleOf(id, playstyle)   the player's style: from his playstyle in the game when there is one, else picked by his
 *                            id (stable: the same every match)
 *   profileFor(o)            the profile JSON for one player
 *   tomlFor(o)               the bot.toml RLBotServer starts the bot from (our relay goes in front like for any bot)
 *   SYSTEMS                  the Brain as a bot system of a career, next to the hub's V1 to V3 (BH_BrainV1); a later
 *                            version gets an entry of its own with its own script, so a career can keep the old one
 *   systemOf(id)             that entry, or null for the hub's own systems
 */

const path = require("path");

const ID = "brain";
const NAME = "BoostHub Brain";
const DIR = path.join(__dirname, "brain");
const SCRIPT = path.join(DIR, "bot.py");
/** the Brain in the hub's list of bot systems (league.js BOT_SYSTEMS). Never change an id: careers keep it */
const SYSTEMS = [
  {
    id: "bh-brain-v1",
    name: "BH_BrainV1",
    script: SCRIPT,
    blurb: {
      de: "Experimentell. Jeder Spieler ist BoostHub Brain, unser eigener Bot: er wägt in jedem Moment ab, was ein Mensch seines Rangs tun würde, in der Spielweise des Spielers. V1 bis V3 bleiben, wie sie sind; du kannst jederzeit zurück.",
      en: "Experimental. Every player is BoostHub Brain, our own bot: at every moment it weighs what a person of its rank would do, in the player's style. V1 to V3 stay as they are; you can go back at any time.",
    },
  },
];
const systemOf = (id) => SYSTEMS.find((s) => s.id === id) || null;
const TIERS = require("./brain/tiers.json").tiers;
const TRAITS = ["aggression", "ground_mechanics", "air_mechanics", "boost_greed", "defensive_discipline", "teamplay"];

/** trait sets per style (1 = neutral, 0..2) */
const STYLES = {
  balanced: { aggression: 1.0, ground_mechanics: 1.0, air_mechanics: 1.0, boost_greed: 1.0, defensive_discipline: 1.0, teamplay: 1.0 },
  aggressive: { aggression: 1.6, ground_mechanics: 1.1, air_mechanics: 1.0, boost_greed: 1.3, defensive_discipline: 0.7, teamplay: 0.9 },
  mechanical: { aggression: 1.1, ground_mechanics: 1.6, air_mechanics: 1.5, boost_greed: 1.1, defensive_discipline: 0.85, teamplay: 0.85 },
  positional: { aggression: 0.75, ground_mechanics: 0.9, air_mechanics: 0.9, boost_greed: 0.85, defensive_discipline: 1.6, teamplay: 1.2 },
  "boost-greedy": { aggression: 1.05, ground_mechanics: 1.0, air_mechanics: 1.0, boost_greed: 1.7, defensive_discipline: 0.9, teamplay: 0.9 },
  playmaker: { aggression: 0.9, ground_mechanics: 1.2, air_mechanics: 0.9, boost_greed: 0.9, defensive_discipline: 1.1, teamplay: 1.6 },
};
/** the game's playstyles (setup/player-bots playstyleFor) as our styles */
const FROM_PLAYSTYLE = {
  bruiser: "aggressive",
  relentless: "boost-greedy",
  tiki_taka: "playmaker",
  anticipate: "positional",
  technical: "mechanical",
  trickster: "mechanical",
};
const PICK = ["balanced", "aggressive", "mechanical", "positional", "boost-greedy", "playmaker"];

/** a number from a text, the same every time (FNV-1a, as community.js) */
function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/** a seeded random source (mulberry32): the same numbers for the same seed */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

/** the tier row of a rank index (0..21) */
function tierOf(rankIndex) {
  const i = clamp(Math.round(Number(rankIndex) || 0), 0, TIERS.length - 1);
  return TIERS[i];
}

/** the player's style: his playstyle in the game when known, else one picked by his id */
function styleOf(id, playstyle) {
  const main = playstyle && typeof playstyle === "object" ? playstyle.main : playstyle;
  if (typeof main === "string" && FROM_PLAYSTYLE[main]) return FROM_PLAYSTYLE[main];
  return PICK[hash(`brain-style:${id}`) % PICK.length];
}

/**
 * The traits of a player: his style's set, each moved a little by his id (two "aggressive" players are not
 * clones), the same every match. `styles` false: all neutral (1.0).
 */
function traitsFor(id, style, styles = true) {
  if (!styles) return Object.fromEntries(TRAITS.map((k) => [k, 1]));
  const base = STYLES[style] || STYLES.balanced;
  const r = rng(hash(`brain-traits:${id}`));
  return Object.fromEntries(TRAITS.map((k) => [k, round(clamp(base[k] + (r() - 0.5) * 0.3, 0.2, 1.9), 2)]));
}

/**
 * The profile JSON for one player. o: { id, name, rankIndex, playstyle, styles (on), scale: { temperature,
 * reaction, aim } (1 = the tier's own), decideHz, yieldMargin }
 */
function profileFor(o) {
  const row = tierOf(o.rankIndex);
  const scale = o.scale || {};
  const k = (v) => (Number.isFinite(Number(v)) ? clamp(Number(v), 0, 2) : 1);
  const styles = o.styles !== false;
  const style = styles ? styleOf(o.id, o.playstyle) : "balanced";
  return {
    format: "boosthub-brain-profile",
    v: 1,
    player_name: String(o.name || o.id || NAME),
    player_id: o.id == null ? null : o.id,
    difficulty_tier: row.tier,
    rank: row.rank,
    temperature: round(Math.max(0.02, row.temperature * k(scale.temperature)), 3),
    reaction_delay_ms: Math.round(row.reaction_delay_ms * k(scale.reaction)),
    aim_noise_radians: round(row.aim_noise_radians * k(scale.aim), 4),
    style,
    traits: traitsFor(o.id, style, styles),
    decide_hz: clamp(Number(o.decideHz) || 20, 10, 30),
    yield_margin: Number.isFinite(Number(o.yieldMargin)) ? clamp(Number(o.yieldMargin), 0, 1) : 0.25,
    seed: hash(`brain-seed:${o.id}`) % 2147483647,
  };
}

const q = (s) => JSON.stringify(String(s).replace(/\\/g, "/"));

/**
 * The bot.toml RLBotServer starts the Brain from: as the community bots, root_dir is the Python's folder and the
 * command starts with .\python.exe unquoted (cmd keeps the quoted paths after it whole).
 * o: { python, profile (path), name, agentId, loadout? }
 */
function tomlFor(o) {
  const exe = path.win32.basename(o.python);
  const cmd = `.\\${exe} "${o.script || SCRIPT}" "${o.profile}"`;
  const lines = [
    "#:schema https://rlbot.org/schemas/agent.json",
    "# GENERATED by BoostHub (bot-tuning, BoostHub Brain): rewritten every match.",
    "[settings]",
    `name = ${q(o.name)}`,
    o.loadout ? `loadout_file = ${q(o.loadout)}` : null,
    `root_dir = ${q(path.win32.dirname(o.python))}`,
    `run_command = ${JSON.stringify(cmd)}`,
    `agent_id = ${q(o.agentId)}`,
    "hivemind = false",
    "",
    "[details]",
    `description = ${q(`${NAME}: BoostHub's own bot, plays like a person of its rank and style. Design by Mr Figg [DUCK].`)}`,
    `source_link = "https://github.com/imikwy/RLC_BoostHub"`,
    `language = "python"`,
    "",
  ];
  return lines.filter((l) => l !== null).join("\n");
}

/** the decisions a second by the light-bots level (fewer on a slow PC) */
function decideHzFor(light) {
  return light === "lightest" ? 12 : light === "light" ? 15 : 20;
}

module.exports = { ID, NAME, DIR, SCRIPT, SYSTEMS, systemOf, TIERS, TRAITS, STYLES, FROM_PLAYSTYLE, hash, tierOf, styleOf, traitsFor, profileFor, tomlFor, decideHzFor };
