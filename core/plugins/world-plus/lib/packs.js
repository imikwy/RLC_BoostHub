"use strict";

/**
 * World packs: data files that bring orgs, players and staff into the game's world.
 *
 * A pack is `<id>.json`; its pictures sit in a folder of the same name next to it (`<id>/logos/...`,
 * `<id>/photos/...`), and paths in the pack are relative to that folder. Packs come from the plugin
 * (`core/plugins/world-plus/packs/`) and from the player's own folder (`<install>/data/world-plus/`),
 * where the community can drop packs it shares. The format is described in the plugin's README.
 *
 * validatePack() never throws: it returns the cleaned pack, plus errors (the pack is not used) and warnings
 * (the pack is used, the named part is left out), each in German and English.
 */

const path = require("path");
const { fold, regionId, isIsoDate, L } = require("./util");

const FORMAT = "rlc-world-pack";
const FORMAT_VERSION = 1;

/** categories, in the order the settings show them */
const CATEGORIES = [
  { id: "rl-active", label: L("Echte RL-Pros (aktiv)", "Real RL pros (active)") },
  { id: "rl-legends", label: L("RL-Pros (inaktiv/Legenden)", "RL pros (inactive/legends)") },
  { id: "creators", label: L("Content Creator", "Content creators") },
  { id: "fortnite", label: L("Fortnite-Pros", "Fortnite pros") },
  { id: "football", label: L("Fussballer", "Footballers") },
  { id: "custom", label: L("Eigene Packs", "Own packs") },
];
const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

const PLAYER_STATUS = new Set(["active", "inactive", "retired", "creator"]);
const PLAYER_ROLE = new Set(["player", "substitute", "coach", "creator"]);
const ORG_STATUS = new Set(["active", "inactive", "disbanded", "fake"]);
// a club's staff, and the player's own staff in a player career (mental coach, physio, social media manager)
const STAFF_ROLE = new Set(["coach", "manager", "analyst", "staff", "mental", "physio", "social", "scout"]);
const PACK_ID = /^[a-z0-9][a-z0-9.-]{1,63}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const TAG = /^[A-Z0-9]{2,4}$/;
const IMAGE = /\.(png|jpe?g)$/i;
const LIMITS = { orgs: 3000, players: 20000, staff: 5000, roster: 7, fileBytes: 64 * 1024 * 1024, text: 64 };

/** which category a player of a pack belongs to: the pack's, except creators and inactive pros of RL packs */
function playerCategory(packCategory, player) {
  const status = player && player.status;
  const role = player && player.role;
  if (packCategory === "rl-active" || packCategory === "rl-legends") {
    if (status === "creator" || role === "creator") return "creators";
    if (status === "retired" || status === "inactive") return "rl-legends";
    return "rl-active";
  }
  return packCategory;
}

const issue = (code, where, de, en) => ({ code, where, de, en });

/** a safe relative path to a picture inside the pack's folder, or null */
function safeImagePath(p) {
  if (typeof p !== "string" || !p.trim()) return null;
  const s = p.trim().replace(/\\/g, "/");
  if (s.startsWith("/") || /^[a-zA-Z]:/.test(s) || s.split("/").some((part) => part === ".." || part === "")) return null;
  if (!IMAGE.test(s)) return null;
  return s;
}

function text(v, max = LIMITS.text) {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

/** { de, en } or a string -> { de, en } */
function i18n(v) {
  if (typeof v === "string" && v.trim()) return { de: v.trim(), en: v.trim() };
  if (v && typeof v === "object" && (typeof v.de === "string" || typeof v.en === "string")) {
    const de = text(v.de, 200) || text(v.en, 200);
    const en = text(v.en, 200) || de;
    return de ? { de, en } : null;
  }
  return null;
}

function credit(c) {
  if (!c || typeof c !== "object") return null;
  const licence = text(c.licence || c.license, 80);
  if (!licence) return null;
  return { licence, author: text(c.author, 200), source: text(c.source || c.url, 400), licenceUrl: text(c.licenceUrl || c.licenseUrl, 400) };
}

function socials(s) {
  if (!s || typeof s !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    const key = String(k).toLowerCase();
    if (!/^[a-z]{1,16}$/.test(key) || typeof v !== "string" || !v.trim()) continue;
    out[key] = v.trim().replace(/^@/, "").slice(0, 60);
  }
  return Object.keys(out).length ? out : null;
}

function results(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r && typeof r === "object" && Number.isFinite(Number(r.tier)) && Number.isFinite(Number(r.place)))
    .slice(0, 40)
    .map((r) => ({ tier: Math.round(Number(r.tier)), place: Math.round(Number(r.place)), event: text(r.event, 120) }));
}

function numberOrNull(v, lo, hi) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
}

/**
 * Check a pack and return it cleaned.
 * @param {any} raw the parsed JSON
 * @param {{ file?: string }} [info]
 * @returns {{ ok: boolean, pack: any, errors: any[], warnings: any[] }}
 */
function validatePack(raw, info = {}) {
  const errors = [];
  const warnings = [];
  const file = info.file || "pack";
  const fail = (code, de, en) => errors.push(issue(code, file, de, en));
  const warn = (code, where, de, en) => warnings.push(issue(code, where, de, en));

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    fail("not-object", "Die Datei ist kein Pack (kein JSON-Objekt).", "The file is not a pack (not a JSON object).");
    return { ok: false, pack: null, errors, warnings };
  }
  if (raw.format !== FORMAT) fail("format", `"format" muss "${FORMAT}" sein.`, `"format" must be "${FORMAT}".`);
  if (raw.formatVersion != null && Number(raw.formatVersion) > FORMAT_VERSION) {
    fail("format-version", `Das Pack braucht eine neuere Version von «Welt erweitern» (Format ${raw.formatVersion}).`, `The pack needs a newer version of "World plus" (format ${raw.formatVersion}).`);
  }
  const m = raw.manifest && typeof raw.manifest === "object" ? raw.manifest : null;
  if (!m) {
    fail("manifest", 'Es fehlt "manifest" (id, name, category, source, version, date).', 'The "manifest" is missing (id, name, category, source, version, date).');
    return { ok: false, pack: null, errors, warnings };
  }
  const id = typeof m.id === "string" ? m.id.trim() : "";
  if (!PACK_ID.test(id)) fail("id", '"manifest.id" muss 2 bis 64 Zeichen haben: a-z, 0-9, "." oder "-".', '"manifest.id" must be 2 to 64 characters: a-z, 0-9, "." or "-".');
  const name = i18n(m.name);
  if (!name) fail("name", 'Es fehlt "manifest.name".', '"manifest.name" is missing.');
  const category = typeof m.category === "string" ? m.category.trim() : "";
  if (!CATEGORY_IDS.has(category)) {
    fail("category", `Unbekannte Kategorie "${category}". Erlaubt: ${[...CATEGORY_IDS].join(", ")}.`, `Unknown category "${category}". Allowed: ${[...CATEGORY_IDS].join(", ")}.`);
  }
  const src = m.source && typeof m.source === "object" ? m.source : null;
  const source = src
    ? { name: text(src.name, 120), url: text(src.url, 400), licence: text(src.licence || src.license, 80), licenceUrl: text(src.licenceUrl || src.licenseUrl, 400), attribution: text(src.attribution, 600) }
    : null;
  if (!source || !source.name || !source.licence) {
    fail("source", 'Es fehlt "manifest.source" mit "name" und "licence" (woher die Daten kommen und unter welcher Lizenz).', '"manifest.source" with "name" and "licence" is missing (where the data comes from, under which licence).');
  } else if (!source.attribution) {
    warn("attribution", file, 'Ohne "source.attribution" zeigt die Übersicht nur Quelle und Lizenz.', 'Without "source.attribution" the overview shows only the source and licence.');
  }
  const version = text(m.version, 20) || "0.0.0";
  const date = isIsoDate(m.date) ? m.date : null;
  if (!date) warn("date", file, '"manifest.date" (JJJJ-MM-TT) fehlt: Alter werden nicht nachgerechnet.', '"manifest.date" (YYYY-MM-DD) is missing: ages are not moved on.');
  if (errors.length) return { ok: false, pack: null, errors, warnings };

  const pack = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    manifest: {
      id,
      name,
      category,
      version,
      date,
      description: i18n(m.description),
      source,
      authors: Array.isArray(m.authors) ? m.authors.map((a) => text(a, 80)).filter(Boolean) : [],
      // packs are applied from low to high priority: a higher one wins where two packs disagree
      priority: numberOrNull(m.priority, -100, 100) || 0,
      // only adds to the world: never changes an org or a player of the game (a scraped source like Liquipedia: its
      // "active squad" of a big org can be its academy or its staff, the game's own rosters are curated)
      addOnly: m.addOnly === true,
      // orgs of the past: they come after every other org, and a roster whose players are elsewhere by now is filled up with
      // free players (one of its own is enough), instead of leaving the org out
      fill: m.fill === true,
    },
    orgs: [],
    players: [],
    staff: [],
  };

  // ---- orgs
  const orgsRaw = Array.isArray(raw.orgs) ? raw.orgs : [];
  if (raw.orgs != null && !Array.isArray(raw.orgs)) warn("orgs", file, '"orgs" ist keine Liste und wird übersprungen.', '"orgs" is not a list and is skipped.');
  if (orgsRaw.length > LIMITS.orgs) warn("orgs-limit", file, `Mehr als ${LIMITS.orgs} Orgs: der Rest wird übersprungen.`, `More than ${LIMITS.orgs} orgs: the rest is skipped.`);
  const orgKeys = new Set();
  for (const [i, o] of orgsRaw.slice(0, LIMITS.orgs).entries()) {
    const where = `${file} › orgs[${i}]`;
    if (!o || typeof o !== "object") {
      warn("org", where, "Eintrag ist kein Objekt.", "Entry is not an object.");
      continue;
    }
    const oname = text(o.name, 32);
    if (!oname) {
      warn("org-name", where, "Org ohne Namen (höchstens 32 Zeichen).", "Org without a name (at most 32 characters).");
      continue;
    }
    const key = fold(oname);
    if (orgKeys.has(key)) {
      warn("org-twice", where, `«${oname}» steht zweimal im Pack; der zweite Eintrag zählt nicht.`, `"${oname}" is in the pack twice; the second entry does not count.`);
      continue;
    }
    const status = o.status == null ? "active" : String(o.status).toLowerCase();
    if (!ORG_STATUS.has(status)) {
      warn("org-status", where, `Unbekannter Status "${o.status}" (active, inactive, disbanded, fake).`, `Unknown status "${o.status}" (active, inactive, disbanded, fake).`);
      continue;
    }
    const region = o.region == null ? null : regionId(o.region);
    if (o.region != null && !region) warn("org-region", where, `Unbekannte Region "${o.region}" bei «${oname}»: die Org kommt nicht neu dazu.`, `Unknown region "${o.region}" for "${oname}": the org is not added.`);
    const colors = Array.isArray(o.colors) ? o.colors.filter((c) => typeof c === "string" && HEX.test(c)).slice(0, 2).map((c) => c.toLowerCase()) : [];
    if (Array.isArray(o.colors) && colors.length !== Math.min(2, o.colors.length)) warn("org-colors", where, "Farben müssen #rrggbb sein.", "Colours must be #rrggbb.");
    const tag = typeof o.tag === "string" && TAG.test(o.tag.trim().toUpperCase()) ? o.tag.trim().toUpperCase() : null;
    let logo = null;
    if (o.logo != null) {
      logo = safeImagePath(o.logo);
      const c = credit(o.logoCredit);
      if (!logo) warn("org-logo", where, `Logo-Pfad "${o.logo}" ist ungültig (relativ, .png oder .jpg).`, `Logo path "${o.logo}" is invalid (relative, .png or .jpg).`);
      else if (!c) {
        warn("org-logo-credit", where, `Logo von «${oname}» ohne "logoCredit.licence": es wird nicht gezeigt.`, `Logo of "${oname}" without "logoCredit.licence": it is not shown.`);
        logo = null;
      }
    }
    const roster = Array.isArray(o.roster) ? [...new Set(o.roster.map((h) => text(h, 24)).filter(Boolean))] : [];
    if (roster.length > LIMITS.roster) warn("org-roster", where, `Kader von «${oname}» hat mehr als ${LIMITS.roster} Spieler: die ersten ${LIMITS.roster} zählen.`, `The roster of "${oname}" has more than ${LIMITS.roster} players: the first ${LIMITS.roster} count.`);
    orgKeys.add(key);
    for (const a of Array.isArray(o.aliases) ? o.aliases : []) if (text(a)) orgKeys.add(fold(a));
    pack.orgs.push({
      id: text(o.id, 64) || key,
      name: oname,
      aliases: (Array.isArray(o.aliases) ? o.aliases : []).map((a) => text(a, 64)).filter(Boolean),
      tag,
      region,
      status,
      statusGiven: o.status != null,
      colors: colors.length === 2 ? colors : null,
      logo,
      logoCredit: logo ? credit(o.logoCredit) : null,
      // the game's logo of this org is wrong: without a logo of the pack it gets the placeholder
      badLogo: o.badLogo === true,
      roster: roster.slice(0, LIMITS.roster),
      coach: text(o.coach, 24),
      tier: numberOrNull(o.tier, 1, 5) || null,
      results: results(o.results),
      socials: socials(o.socials),
      followers: numberOrNull(o.followers, 0, 1e9) || null,
      replaces: text(o.replaces, 32),
    });
  }

  // ---- players
  const playersRaw = Array.isArray(raw.players) ? raw.players : [];
  if (raw.players != null && !Array.isArray(raw.players)) warn("players", file, '"players" ist keine Liste und wird übersprungen.', '"players" is not a list and is skipped.');
  if (playersRaw.length > LIMITS.players) warn("players-limit", file, `Mehr als ${LIMITS.players} Spieler: der Rest wird übersprungen.`, `More than ${LIMITS.players} players: the rest is skipped.`);
  const handles = new Set();
  for (const [i, p] of playersRaw.slice(0, LIMITS.players).entries()) {
    const where = `${file} › players[${i}]`;
    if (!p || typeof p !== "object") {
      warn("player", where, "Eintrag ist kein Objekt.", "Entry is not an object.");
      continue;
    }
    const handle = text(p.handle, 24);
    if (!handle) {
      warn("player-handle", where, 'Spieler ohne "handle" (höchstens 24 Zeichen).', 'Player without a "handle" (at most 24 characters).');
      continue;
    }
    const key = fold(handle);
    if (!key || handles.has(key)) {
      warn("player-twice", where, `«${handle}» steht zweimal im Pack; der zweite Eintrag zählt nicht.`, `"${handle}" is in the pack twice; the second entry does not count.`);
      continue;
    }
    const status = p.status == null ? "active" : String(p.status).toLowerCase();
    if (!PLAYER_STATUS.has(status)) {
      warn("player-status", where, `Unbekannter Status "${p.status}" bei «${handle}» (active, inactive, retired, creator).`, `Unknown status "${p.status}" for "${handle}" (active, inactive, retired, creator).`);
      continue;
    }
    const role = p.role == null ? "player" : String(p.role).toLowerCase();
    if (!PLAYER_ROLE.has(role)) {
      warn("player-role", where, `Unbekannte Rolle "${p.role}" bei «${handle}» (player, substitute, coach, creator).`, `Unknown role "${p.role}" for "${handle}" (player, substitute, coach, creator).`);
      continue;
    }
    const born = p.born == null ? null : isIsoDate(p.born) ? p.born : undefined;
    if (born === undefined) warn("player-born", where, `Geburtsdatum von «${handle}» ist kein JJJJ-MM-TT.`, `Birth date of "${handle}" is not YYYY-MM-DD.`);
    const age = numberOrNull(p.age, 10, 70);
    if (age === undefined) warn("player-age", where, `Alter von «${handle}» muss zwischen 10 und 70 liegen.`, `Age of "${handle}" must be between 10 and 70.`);
    const rating = numberOrNull(p.rating, 1, 100);
    const potential = numberOrNull(p.potential, 1, 100);
    if (rating === undefined || potential === undefined) warn("player-rating", where, `Wertung oder Potenzial von «${handle}» ausserhalb 1 bis 100: wird berechnet.`, `Rating or potential of "${handle}" outside 1 to 100: it is worked out instead.`);
    let photo = null;
    if (p.photo != null) {
      photo = safeImagePath(p.photo);
      if (!photo) warn("player-photo", where, `Foto-Pfad "${p.photo}" ist ungültig (relativ, .png oder .jpg).`, `Photo path "${p.photo}" is invalid (relative, .png or .jpg).`);
      else if (!credit(p.photoCredit)) {
        warn("player-photo-credit", where, `Foto von «${handle}» ohne "photoCredit.licence": es wird nicht gezeigt.`, `Photo of "${handle}" without "photoCredit.licence": it is not shown.`);
        photo = null;
      }
    }
    handles.add(key);
    pack.players.push({
      handle,
      name: text(p.name, 80),
      aliases: (Array.isArray(p.aliases) ? p.aliases : []).map((a) => text(a, 24)).filter(Boolean),
      nation: text(p.nation, 48),
      born: born || null,
      age: age == null ? null : age,
      role,
      status,
      statusGiven: p.status != null || p.role != null,
      team: text(p.team, 64),
      tier: numberOrNull(p.tier, 1, 5) || null,
      results: results(p.results),
      rating: rating == null ? null : rating,
      potential: potential == null ? null : potential,
      photo,
      photoCredit: photo ? credit(p.photoCredit) : null,
      socials: socials(p.socials),
      followers: numberOrNull(p.followers, 0, 1e10) || null,
    });
  }

  // ---- staff
  const staffRaw = Array.isArray(raw.staff) ? raw.staff : [];
  for (const [i, s] of staffRaw.slice(0, LIMITS.staff).entries()) {
    const where = `${file} › staff[${i}]`;
    const sname = s && typeof s === "object" ? text(s.name, 24) : null;
    const role = s && typeof s === "object" ? String(s.role || "coach").toLowerCase() : "";
    if (!sname || !STAFF_ROLE.has(role)) {
      warn("staff", where, 'Staff braucht "name" und "role" (coach, manager, analyst, staff, mental, physio, social, scout).', 'Staff needs "name" and "role" (coach, manager, analyst, staff, mental, physio, social, scout).');
      continue;
    }
    pack.staff.push({ name: sname, role, team: text(s.team, 64), nation: text(s.nation, 48) });
  }

  // roster entries that are not players of the pack: kept (they may be the game's own pros), but said once
  const known = new Set(pack.players.flatMap((p) => [fold(p.handle), ...p.aliases.map(fold)]));
  const unknown = pack.orgs.flatMap((o) => o.roster.filter((h) => !known.has(fold(h))).map((h) => `${h} (${o.name})`));
  if (unknown.length) {
    warn("roster-unknown", file, `${unknown.length} Kaderplätze nennen Spieler, die nicht im Pack stehen (sie werden im Spiel gesucht): ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? " …" : ""}`, `${unknown.length} roster places name players who are not in the pack (they are looked for in the game): ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? " …" : ""}`);
  }
  if (!pack.orgs.length && !pack.players.length && !pack.staff.length) {
    errors.push(issue("empty", file, "Das Pack enthält weder Orgs noch Spieler noch Staff.", "The pack has no orgs, players or staff."));
    return { ok: false, pack: null, errors, warnings };
  }
  return { ok: true, pack, errors, warnings };
}

/**
 * Read every pack of some folders.
 * @param {{ path: string, source: string }[]} dirs  later folders win when two packs share an id
 * @param {{ fs?: any }} [deps]
 * @returns {{ packs: { pack: any, file: string, assetDir: string, source: string }[], problems: { file: string, source: string, errors: any[], warnings: any[] }[] }}
 */
function loadPacks(dirs, deps = {}) {
  const fs = deps.fs || require("fs");
  /** @type {Map<string, any>} */
  const byId = new Map();
  const problems = [];
  for (const d of dirs || []) {
    let names = [];
    try {
      names = fs.existsSync(d.path) ? fs.readdirSync(d.path).filter((n) => /\.json$/i.test(n)).sort() : [];
    } catch (e) {
      problems.push({ file: d.path, source: d.source, errors: [issue("folder", d.path, `Ordner nicht lesbar: ${e.message}`, `Folder not readable: ${e.message}`)], warnings: [] });
      continue;
    }
    for (const n of names) {
      const file = path.join(d.path, n);
      let raw;
      try {
        const st = fs.statSync(file);
        if (st.size > LIMITS.fileBytes) throw new Error(`larger than ${LIMITS.fileBytes / 1048576} MB`);
        raw = JSON.parse(String(fs.readFileSync(file, "utf8")).replace(/^﻿/, ""));
      } catch (e) {
        problems.push({ file, source: d.source, errors: [issue("json", n, `Kein gültiges JSON: ${e.message}`, `Not valid JSON: ${e.message}`)], warnings: [] });
        continue;
      }
      const r = validatePack(raw, { file: n });
      if (!r.ok) {
        problems.push({ file, source: d.source, errors: r.errors, warnings: r.warnings });
        continue;
      }
      const assetDir = path.join(d.path, n.replace(/\.json$/i, ""));
      // pictures that are not there: left out, said once per pack
      let missing = 0;
      for (const o of r.pack.orgs) if (o.logo && !fs.existsSync(path.join(assetDir, o.logo))) (o.logo = null), (o.logoCredit = null), missing++;
      for (const p of r.pack.players) if (p.photo && !fs.existsSync(path.join(assetDir, p.photo))) (p.photo = null), (p.photoCredit = null), missing++;
      if (missing) {
        r.warnings.push(issue("pictures-missing", n, `${missing} Bilder fehlen im Ordner ${path.basename(assetDir)}: Platzhalter.`, `${missing} pictures are missing in the folder ${path.basename(assetDir)}: placeholders.`));
      }
      if (byId.has(r.pack.manifest.id)) {
        r.warnings.push(issue("pack-twice", n, `Ein Pack mit der id "${r.pack.manifest.id}" gibt es schon (${path.basename(byId.get(r.pack.manifest.id).file)}): dieses ersetzt es.`, `A pack with the id "${r.pack.manifest.id}" exists already (${path.basename(byId.get(r.pack.manifest.id).file)}): this one replaces it.`));
      }
      if (r.warnings.length) problems.push({ file, source: d.source, errors: [], warnings: r.warnings });
      byId.set(r.pack.manifest.id, { pack: r.pack, file, assetDir, source: d.source });
    }
  }
  // low priority first (later packs win); the same priority keeps the folder order (built in, then yours)
  const packs = [...byId.values()].map((e, i) => ({ e, i })).sort((a, b) => a.e.pack.manifest.priority - b.e.pack.manifest.priority || a.i - b.i).map((x) => x.e);
  return { packs, problems };
}

/** the categories that have at least one pack (a pack of RL pros also feeds legends and creators when it has them) */
function categoriesPresent(packs) {
  const set = new Set();
  for (const entry of packs || []) {
    const p = entry.pack || entry;
    set.add(p.manifest.category);
    for (const pl of p.players || []) set.add(playerCategory(p.manifest.category, pl));
  }
  return CATEGORIES.filter((c) => set.has(c.id)).map((c) => c.id);
}

module.exports = { FORMAT, FORMAT_VERSION, CATEGORIES, CATEGORY_IDS, LIMITS, validatePack, loadPacks, categoriesPresent, playerCategory, safeImagePath };
