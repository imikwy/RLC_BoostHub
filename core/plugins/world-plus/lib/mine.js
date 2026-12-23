"use strict";

/**
 * "My world": the orgs and staff a player makes in the app (World plus → My world, Settings → Editor), kept as one
 * world pack in the user's pack folder (data\world-plus\my-world.json). It is an ordinary pack (category "custom"):
 * the same reader, the same merge, the same truth as a pack someone wrote by hand. Its orgs go first in their region
 * and take their roster first (merge.js, isMine), so an org of your own never loses its place or its players to
 * another pack. Its staff come first when a club or you hire someone (staffName, ownStaff).
 *
 * Pure: in and out are plain objects; main.js reads and writes the file.
 */

const { fold } = require("./util");

const MY_PACK_ID = "my-world";
const FILE = "my-world.json";
const REGIONS = ["eu", "na", "sam", "oce", "mena", "apac", "ssa"];
/** staff roles: the packs' own (a club's) and the player's own staff (player careers: coach, mental, physio, analyst, social) */
const STAFF_ROLES = ["coach", "manager", "analyst", "staff", "mental", "physio", "social", "scout"];
const LIMIT = { orgs: 200, staff: 300, roster: 5, name: 24, org: 32 };

const clean = (s, max) => {
  const v = String(s == null ? "" : s)
    .replace(/[\u0000-\u001f"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return v.slice(0, max);
};
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || "")) ? String(c).toLowerCase() : null);
const tagOf = (name) =>
  String(name || "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 4)
    .padEnd(2, "X");

/** a fresh "my world" pack */
function emptyPack(today) {
  return {
    format: "rlc-world-pack",
    formatVersion: 1,
    manifest: {
      id: MY_PACK_ID,
      name: { de: "Meine Welt", en: "My world" },
      category: "custom",
      version: "1.0.0",
      date: today || "2026-01-01",
      priority: 50,
      description: { de: "Deine eigenen Orgs und dein Staff, im Spiel angelegt.", en: "Your own orgs and staff, made in the app." },
      source: { name: "You", licence: "own", attribution: "Made in the app (World plus → My world)" },
    },
    orgs: [],
    players: [],
    staff: [],
  };
}

/** the pack as read from the file (or a new one); anything odd is put right */
function normalize(raw, today) {
  const p = raw && typeof raw === "object" && raw.format === "rlc-world-pack" ? raw : emptyPack(today);
  const out = emptyPack(today);
  out.manifest = { ...out.manifest, ...(p.manifest || {}), id: MY_PACK_ID, category: "custom" };
  out.orgs = Array.isArray(p.orgs) ? p.orgs.filter((o) => o && o.name) : [];
  out.players = Array.isArray(p.players) ? p.players.filter((x) => x && x.handle) : [];
  out.staff = Array.isArray(p.staff) ? p.staff.filter((s) => s && s.name) : [];
  return out;
}

/**
 * Add or change one of your orgs.
 * input: { was?, name, tag?, region, colors?: [primary, accent], coach?, roster: [{ handle, rating?, nation?, new? }] }
 *   roster: 3 to 5 places; a name the game or a pack already knows is that pro (he joins your org in a new career);
 *   a new name (new: true, or unknown) becomes a player of this pack, with the rating you give (40 to 99).
 * known(handle) -> true when the game or a pack has such a player (main.js asks the game).
 * @returns {{ ok: true, pack: any, org: any } | { ok: false, error: string, de: string, en: string }}
 */
function saveOrg(pack, input, { known = () => false, today } = {}) {
  const p = normalize(pack, today);
  const bad = (error, de, en) => ({ ok: false, error, de, en });
  const name = clean(input && input.name, LIMIT.org);
  if (name.length < 2) return bad("name", "Die Org braucht einen Namen.", "The org needs a name.");
  const region = String((input && input.region) || "").toLowerCase();
  if (!REGIONS.includes(region)) return bad("region", "Wähle eine Region.", "Pick a region.");
  // an edit names the org it changes (was); without it the name must be new
  const was = input && input.was ? fold(input.was) : null;
  const others = p.orgs.filter((o) => was == null || fold(o.name) !== was);
  if (others.some((o) => fold(o.name) === fold(name))) return bad("duplicate", `«${name}» gibt es in deiner Welt schon.`, `"${name}" is already in your world.`);
  if (others.length >= LIMIT.orgs) return bad("limit", `Höchstens ${LIMIT.orgs} eigene Orgs.`, `At most ${LIMIT.orgs} orgs of your own.`);
  const tagIn = clean(input && input.tag, 4).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const tag = tagIn.length >= 2 ? tagIn : tagOf(name);
  const colors = [hex(input && input.colors && input.colors[0]) || "#3a7bd5", hex(input && input.colors && input.colors[1]) || "#f2c14e"];
  const coach = clean(input && input.coach, LIMIT.name) || null;

  const places = (Array.isArray(input && input.roster) ? input.roster : [])
    .map((r) => (typeof r === "string" ? { handle: r } : r || {}))
    .map((r) => ({ handle: clean(r.handle, LIMIT.name), rating: r.rating == null || r.rating === "" ? NaN : Number(r.rating), nation: clean(r.nation, 48) || null, isNew: r.new === true }))
    .filter((r) => r.handle)
    .slice(0, LIMIT.roster);
  const seen = new Set();
  for (const r of places) {
    if (seen.has(fold(r.handle))) return bad("roster-twice", `«${r.handle}» steht zweimal im Kader.`, `"${r.handle}" is on the roster twice.`);
    seen.add(fold(r.handle));
  }
  if (places.length < 3) return bad("roster", "Ein Kader braucht mindestens 3 Spieler.", "A roster needs at least 3 players.");
  // a player of another of your orgs moves here
  const takenBy = new Map();
  for (const o of others) for (const h of o.roster || []) takenBy.set(fold(h), o.name);

  // the pack's players: the new ones of this org (old ones of this org that left the roster go)
  const oldName = was == null ? null : p.orgs.find((o) => fold(o.name) === was);
  const players = p.players.filter((x) => !(oldName && fold(x.team) === fold(oldName.name)) || seen.has(fold(x.handle)));
  for (const r of places) {
    const mine = players.find((x) => fold(x.handle) === fold(r.handle));
    const isNew = mine || r.isNew || !known(r.handle);
    if (!isNew) continue;
    const rating = Number.isFinite(r.rating) ? Math.max(40, Math.min(99, Math.round(r.rating))) : null;
    const entry = { handle: r.handle, role: "player", status: "active", team: name, rating, nation: r.nation || (mine && mine.nation) || null, tier: 3 };
    if (mine) Object.assign(mine, entry);
    else players.push(entry);
  }
  const org = { name, tag, region, status: "active", colors, roster: places.map((r) => r.handle), coach, tier: 3 };
  // the same player on two of your orgs: the newest wins
  for (const o of others) o.roster = (o.roster || []).filter((h) => !seen.has(fold(h)));
  const at = was == null ? -1 : p.orgs.findIndex((o) => fold(o.name) === was);
  if (at >= 0) p.orgs[at] = org;
  else p.orgs.push(org);
  p.players = players;
  // staff of the renamed org follow it
  if (oldName && fold(oldName.name) !== fold(name)) for (const s of p.staff) if (fold(s.team) === fold(oldName.name)) s.team = name;
  return { ok: true, pack: p, org, moved: [...takenBy.entries()].filter(([k]) => seen.has(k)).map(([k, from]) => ({ handle: places.find((r) => fold(r.handle) === k).handle, from })) };
}

/** take one of your orgs out (its new players go with it; staff stay, without a club) */
function deleteOrg(pack, name, { today } = {}) {
  const p = normalize(pack, today);
  const k = fold(name);
  const org = p.orgs.find((o) => fold(o.name) === k);
  if (!org) return { ok: false, error: "missing", de: "Diese Org gibt es nicht.", en: "There is no such org." };
  p.orgs = p.orgs.filter((o) => o !== org);
  p.players = p.players.filter((x) => fold(x.team) !== k);
  for (const s of p.staff) if (fold(s.team) === k) s.team = null;
  return { ok: true, pack: p };
}

/**
 * Add or change one of your staff: { was?, name, role, team?, nation? }. A coach with a team is that club's coach in a
 * new career; everyone else is offered first when a club (staff) or you (player staff) hire someone of that role.
 */
function saveStaff(pack, input, { today } = {}) {
  const p = normalize(pack, today);
  const name = clean(input && input.name, LIMIT.name);
  if (name.length < 2) return { ok: false, error: "name", de: "Der Name fehlt.", en: "The name is missing." };
  const role = String((input && input.role) || "").toLowerCase();
  if (!STAFF_ROLES.includes(role)) return { ok: false, error: "role", de: "Wähle eine Rolle.", en: "Pick a role." };
  const was = input && input.was ? fold(input.was) : null;
  const others = p.staff.filter((s) => was == null || fold(s.name) !== was);
  if (others.some((s) => fold(s.name) === fold(name))) return { ok: false, error: "duplicate", de: `«${name}» gibt es schon.`, en: `"${name}" is already there.` };
  if (others.length >= LIMIT.staff) return { ok: false, error: "limit", de: `Höchstens ${LIMIT.staff} eigene Staff.`, en: `At most ${LIMIT.staff} staff of your own.` };
  const team = clean(input && input.team, LIMIT.org) || null;
  const entry = { name, role, team, nation: clean(input && input.nation, 48) || null };
  const at = was == null ? -1 : p.staff.findIndex((s) => fold(s.name) === was);
  if (at >= 0) p.staff[at] = entry;
  else p.staff.push(entry);
  // one coach per club
  if (role === "coach" && team) for (const s of p.staff) if (s !== entry && s.role === "coach" && fold(s.team) === fold(team)) s.team = null;
  return { ok: true, pack: p, staff: entry };
}

function deleteStaff(pack, name, { today } = {}) {
  const p = normalize(pack, today);
  const n = p.staff.length;
  p.staff = p.staff.filter((s) => fold(s.name) !== fold(name));
  return p.staff.length < n ? { ok: true, pack: p } : { ok: false, error: "missing", de: "Diesen Staff gibt es nicht.", en: "There is no such staff member." };
}

/** is this loaded pack entry "my world"? */
const isMine = (entry) => !!(entry && entry.pack && entry.pack.manifest && entry.pack.manifest.id === MY_PACK_ID);

module.exports = { MY_PACK_ID, FILE, REGIONS, STAFF_ROLES, LIMIT, emptyPack, normalize, saveOrg, deleteOrg, saveStaff, deleteStaff, isMine, tagOf, clean, hex };
