"use strict";

/**
 * Car presets: the link to our own BakkesMod plugin (RLCareerCore.dll, source in bakkesmod/ of the repository).
 *
 * The two sides swap JSON files in BakkesMod's data folder, data\rlcareercore\ (bakkesmod/README.md has the whole
 * protocol). Each file is written under a temporary name and renamed, so nobody reads half a file; each carries
 * "v" (the protocol version) and "kind".
 *
 *   items.json        game -> core   every product of the game (the exact thumbnail package of each item)
 *   status.json       game -> core   what the plugin does; "at" is renewed about once a second
 *   presets.json      core -> game   the presets of the loaded career, for the editor opened in the game
 *   to-game\*.json    core -> game   commands, one per file, done in name order and deleted
 *   to-core\*.json    game -> core   events (a preset saved in the game ...), read and deleted here
 *   thumbs\<pkg>.png  core -> game   item pictures for the in-game editor
 *   thumbs-raw\<pkg>.raw  game -> core   a picture the game read itself, made a PNG here and removed
 *
 * No game access here: it is tested on its own (test/car-presets-bm.test.js).
 */

const fs = require("fs");
const path = require("path");

const PROTOCOL = 1;
/** BOOSTHUB_TWIN: a second pair of hub and Rocket League on one PC, for co-op tests (bakkesmod/src/twin.h) */
const TWIN = String(process.env.BOOSTHUB_TWIN || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
const FOLDER = "rlcareercore" + (TWIN ? "-" + TWIN : "");
const KIND = {
  command: "rlcareercore-command",
  event: "rlcareercore-event",
  status: "rlcareercore-status",
  items: "rlcareercore-items",
  presets: "rlcareercore-presets",
};
/** the commands the plugin knows (protocol 1) */
const COMMANDS = ["hello", "dump", "preview", "match-look", "free-look", "stop", "edit", "close", "presets", "thumbs", "game-thumbs", "showroom", "forfeit-profile", "hold-kickoff", "match-binds", "notices", "board", "match-length", "stream", "bot-chat", "team-names", "bot-names", "board-names", "hub-pictures", "training", "training-toast", "coop", "next-match", "game-menu", "title-fx", "workshop", "keys", "caster", "ingame"];
/** status older than this: the plugin (or Rocket League) is not running */
const ALIVE_MS = 5000;

/** the files of the link, from BakkesMod's folder (…\bakkesmod\bakkesmod) */
function paths(bmDir) {
  const dir = path.join(bmDir, "data", FOLDER);
  return {
    dir,
    items: path.join(dir, "items.json"),
    status: path.join(dir, "status.json"),
    presets: path.join(dir, "presets.json"),
    inbox: path.join(dir, "to-game"),
    outbox: path.join(dir, "to-core"),
    thumbs: path.join(dir, "thumbs"),
    thumbsRaw: path.join(dir, "thumbs-raw"),
  };
}

/** "<13 digit ms>-<4 digit counter>.json": names sort by time, as the plugin reads them */
function queueName(ms, counter) {
  return String(Math.max(0, Math.floor(ms))).padStart(13, "0") + "-" + String(Math.abs(counter) % 10000).padStart(4, "0") + ".json";
}

/** write JSON so a reader never sees half of it */
function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value), "utf8");
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    try {
      fs.rmSync(file, { force: true });
      fs.renameSync(tmp, file);
    } catch (e2) {
      fs.rmSync(tmp, { force: true });
      throw e2;
    }
  }
}

function readJson(file) {
  try {
    const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

/** a command as the plugin reads it */
function command(cmd, payload, now = Date.now()) {
  if (!COMMANDS.includes(cmd)) throw new Error("unknown command: " + cmd);
  return { ...(payload || {}), v: PROTOCOL, kind: KIND.command, at: now, cmd };
}

let counter = 0;
/** put a command in the plugin's inbox; returns the file */
function send(dir, cmd, payload, now = Date.now()) {
  const p = typeof dir === "string" ? { inbox: path.join(dir, "to-game") } : dir;
  const file = path.join(p.inbox, queueName(now, counter++));
  writeJsonAtomic(file, command(cmd, payload, now));
  return file;
}

/** an event of the plugin, checked; null when it is not one we can read */
function readEvent(value) {
  if (!value || typeof value !== "object" || value.kind !== KIND.event) return null;
  const v = Number(value.v);
  if (!(v >= 1) || v > PROTOCOL) return null;
  if (typeof value.event !== "string" || !value.event) return null;
  return value;
}

/** the plugin's events, oldest first; every file is deleted once read (unreadable ones too) */
function takeEvents(dir) {
  const p = typeof dir === "string" ? { outbox: path.join(dir, "to-core") } : dir;
  let names = [];
  try {
    names = fs.readdirSync(p.outbox).filter((n) => /\.json$/i.test(n)).sort();
  } catch (e) {
    return [];
  }
  const out = [];
  for (const n of names) {
    const file = path.join(p.outbox, n);
    const ev = readEvent(readJson(file));
    try {
      fs.rmSync(file, { force: true });
    } catch (e) {
      continue; // still held by the writer: next time
    }
    if (ev) out.push(ev);
  }
  return out;
}

/**
 * The plugin's state: { alive, where, live: { on, method, why }, editor: { open }, items: { count }, ... }.
 * alive: the plugin wrote its status in the last few seconds (so Rocket League runs with it).
 */
function readStatus(dir, now = Date.now()) {
  const p = typeof dir === "string" ? { status: path.join(dir, "status.json") } : dir;
  const s = readJson(p.status);
  if (!s || s.kind !== KIND.status || !(Number(s.v) >= 1)) return { alive: false, where: "none" };
  const fresh = typeof s.at === "number" && now - s.at < ALIVE_MS && s.loaded !== false;
  return { ...s, alive: fresh };
}

/** the presets of the career for the editor in the game */
function writePresets(dir, { career, careerName, lang, active, presets }, now = Date.now()) {
  const p = typeof dir === "string" ? { presets: path.join(dir, "presets.json") } : dir;
  writeJsonAtomic(p.presets, {
    v: PROTOCOL,
    kind: KIND.presets,
    at: now,
    career: String(career || ""),
    careerName: String(careerName || ""),
    lang: lang === "en" ? "en" : "de",
    active: Number.isInteger(active) ? active : 0,
    presets: Array.isArray(presets) ? presets : [],
  });
}

module.exports = { PROTOCOL, FOLDER, KIND, COMMANDS, ALIVE_MS, paths, queueName, command, send, readEvent, takeEvents, readStatus, writePresets, writeJsonAtomic, readJson };
