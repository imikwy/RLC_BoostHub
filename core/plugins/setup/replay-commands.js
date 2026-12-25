"use strict";

/**
 * Replays of career matches (Documents\RL Career Replays).
 *
 * Before every match RL Career Hub tells its BakkesMod plugin to save the replay, with two commands. BakkesMod only
 * runs commands from outside that stand in data\rcon_commands.cfg, and the hub's own setup (0.2.0-beta.38) does not put
 * these two there: BakkesMod answered "ERR:illegal_command" and no replay was ever saved (Will, 2026-12-25). So they
 * are added here. The hub sends "rcon_refresh_allowed" before its commands, so a running Rocket League takes them too.
 * RL Career Hub's uninstaller removes every "rlcareer_" line, these included.
 */

const fs = require("fs");
const path = require("path");

const COMMANDS = ["rlcareer_save_replays", "rlcareer_replay_name"];

/**
 * @param {string|null|undefined} bmDir BakkesMod's folder
 * @returns {string[]} the commands added now; [] when all are there, or when the hub has not set up its list yet
 */
function allow(bmDir) {
  if (!bmDir) return [];
  const file = path.join(bmDir, "data", "rcon_commands.cfg");
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, "utf8");
  const have = text.split(/\r?\n/).map((x) => x.trim());
  if (!have.includes("rlcareer_arm")) return [];
  const missing = COMMANDS.filter((c) => !have.includes(c));
  if (missing.length) fs.appendFileSync(file, (/\n$/.test(text) ? "" : "\n") + missing.join("\n") + "\n");
  return missing;
}

module.exports = { COMMANDS, allow };
