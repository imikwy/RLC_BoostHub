"use strict";

/**
 * Car presets: the game's own item list, as our BakkesMod plugin writes it (data\rlcareercore\items.json).
 *
 * Rocket League knows every product: its id (the same product ids the hub's items.json and presets use), its
 * name, slot, quality, the bodies a decal is made for, and the exact package of its garage picture
 * ("Wheel_Crypt_T_SF"). The hub's list only has id, name and (decals) body, so pictures had to be found by name.
 *
 * Here: read that file, turn it into the hub's list shape ([id, name, body?] per list), add what the hub's list
 * does not know, and answer "which picture package is this item's". No game access: tested on its own.
 */

const fs = require("fs");

/** a product's loadout slot -> our item list (paint and accent finishes share one list) */
const SLOT_LIST = { 0: "body", 1: "decal", 2: "wheels", 3: "boost", 4: "antenna", 5: "topper", 7: "finish", 12: "finish", 13: "engine", 14: "trail", 15: "goal", 18: "anthem" };

/** items.json, checked; null when it is missing or not ours */
function read(file) {
  let j = null;
  try {
    j = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    return null;
  }
  if (!j || j.kind !== "rlcareercore-items" || !Array.isArray(j.products)) return null;
  return j;
}

/** a bundle ("2021 NFL Fan Pass"): it stands in the list of decals, but there is nothing in it to put on */
const bundle = (p) => /^pack_/i.test(String((p && p.asset) || ""));

/**
 * The name to show. An item the game has no text for yet comes as "?DEU?Products.engineaudio_revivalline.Label?":
 * its picture's name says it better ("Revival Line").
 */
function labelOf(p) {
  const name = String(p.label || p.ascii || "").trim();
  if (!/^\?[A-Z]{3}\?/.test(name)) return name;
  const own = String(p.thumb || p.asset || "").replace(/_T$/i, "").replace(/^[^_]*_/, "");
  return own.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).trim() || name;
}

/** a product the editor offers: one of our lists, a name, not a blueprint, crate, bundle or currency */
function listed(p) {
  return !!(p && SLOT_LIST[p.slot] && !bundle(p) && (p.label || p.ascii) && !p.blueprint && !p.container && !p.currency && !p.schematic && p.id > 0);
}

/**
 * The index of an items.json:
 *   byId:   Map(id -> product)
 *   lists:  { list: [[id, name, body, bodies?], ...] }   the hub's shape; body 0 = fits every car
 *   thumb(id) -> "Wheel_Crypt_T_SF" | null
 */
function index(items) {
  const byId = new Map();
  const lists = {};
  for (const p of (items && items.products) || []) {
    const id = Math.floor(Number(p && p.id));
    if (!(id > 0)) continue;
    byId.set(id, p);
    if (!listed(p)) continue;
    const list = SLOT_LIST[p.slot];
    const name = labelOf(p);
    const bodies = Array.isArray(p.bodies) ? p.bodies.map(Number).filter((b) => b > 0) : [];
    const entry = list === "decal" ? [id, name, bodies[0] || 0] : [id, name];
    if (list === "decal" && bodies.length > 1) entry.push(bodies);
    (lists[list] || (lists[list] = [])).push(entry);
  }
  const thumb = (id) => {
    const p = byId.get(Math.floor(Number(id)));
    const t = p && typeof p.thumb === "string" ? p.thumb.trim() : "";
    return /^[A-Za-z0-9_\-]+$/.test(t) ? t : null;
  };
  return { byId, lists, thumb, build: (items && items.build) || "", count: byId.size };
}

/**
 * The hub's lists with what only the game's list knows added. The hub's entries stay as they are (their names
 * are the ones the game's screens and the pro presets use); new ids are appended with the game's name.
 * A decal made for several bodies keeps them all (4th field).
 * @returns {{ lists: Record<string, any[]>, added: number }}
 */
function merge(hubLists, idx) {
  const out = {};
  let added = 0;
  const names = new Set([...Object.keys(hubLists || {}), ...Object.keys((idx && idx.lists) || {})]);
  for (const list of names) {
    const hub = Array.isArray(hubLists && hubLists[list]) ? hubLists[list] : [];
    const seen = new Map(hub.map((x) => [x[0], x]));
    const merged = hub.slice();
    for (const x of (idx && idx.lists[list]) || []) {
      const had = seen.get(x[0]);
      if (had) {
        if (list === "decal" && x[3] && !had[3]) merged[merged.indexOf(had)] = [had[0], had[1], had[2] || 0, x[3]];
        continue;
      }
      merged.push(x);
      seen.set(x[0], x);
      added++;
    }
    out[list] = merged;
  }
  return { lists: out, added };
}

/**
 * What the hub's list offers and this Rocket League does not have: the cars and parts of the consoles (Armadillo,
 * Sweet Tooth, Mario NSR ...). Picking one changed nothing on the car and had no picture. Only with a whole list of
 * the game's: a broken or half one takes nothing away. Bundles are nothing to put on either.
 * @returns {number[]}
 */
function absent(hubLists, idx) {
  if (!idx || idx.count < 2000) return [];
  const out = [];
  for (const list of Object.keys(hubLists || {})) for (const x of (Array.isArray(hubLists[list]) && hubLists[list]) || []) if (x && x[0] > 0 && (!idx.byId.has(x[0]) || bundle(idx.byId.get(x[0])))) out.push(x[0]);
  return [...new Set(out)];
}

/** the item of a list by id, from merged lists (Map cache per list) */
function finder(lists) {
  const maps = {};
  return (list, id) => {
    if (!maps[list]) maps[list] = new Map(((lists && lists[list]) || []).map((x) => [x[0], x]));
    return maps[list].get(Math.floor(Number(id))) || null;
  };
}

/** the picture packages the in-game editor shows, in list order (bodies first: what one sees first) */
function thumbPackages(idx) {
  const order = ["body", "decal", "wheels", "boost", "finish", "antenna", "topper", "trail", "goal", "engine", "anthem"];
  const out = [];
  const seen = new Set();
  for (const list of order)
    for (const x of (idx && idx.lists[list]) || []) {
      const t = idx.thumb(x[0]);
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
  return out;
}

module.exports = { SLOT_LIST, read, listed, index, merge, absent, finder, thumbPackages };
