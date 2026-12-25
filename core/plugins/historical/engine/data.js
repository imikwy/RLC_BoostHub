"use strict";

/**
 * The recorded RLCS (data/*.json.gz), read when a historical career needs it and kept until the hub closes.
 * Nothing here may be changed: whoever puts a record into a career copies it first.
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const DIR = path.join(__dirname, "..", "data");
const kept = new Map();

function read(name) {
  if (!kept.has(name)) kept.set(name, JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${name}.json.gz`))).toString("utf8")));
  return kept.get(name);
}

module.exports = {
  /** the seasons, their clubs, players, qualifier draws and artwork ids */
  history: () => read("history"),
  /** the cars of the time, by season and player */
  cars: () => read("cars"),
  /** club decals, goal explosions and the dates they came out */
  cosmetics: () => read("cosmetics"),
};
