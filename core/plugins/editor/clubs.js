// @ts-check
"use strict";

/**
 * Editor: the clubs of the running career. Rename a club, change its tag, colours and logo, move players between clubs,
 * make a new club and close one, all in place, the way the game keeps them (tried with the game's own engine over whole
 * seasons). Pure on the career state: what the game does itself comes in through `g` (main.js), so test/editor-clubs
 * can run it without the game.
 *
 * What keeps a career whole:
 *   - a club is known by its id everywhere, so a new name reaches every table and screen; texts already written keep the old one
 *   - a closed club stays in the save (old matches, news and records name it) without a region and without players;
 *     main.js keeps the game's AI from signing players for it (`rlcClosed`)
 *   - a club with a match to play or in a running event is closed on the day that is over; an event that is drawn but
 *     not started is drawn again without it
 *   - a club never stays under three players: it signs a free agent of its level
 *
 * The limits of names, tags and colours are "My world"'s (world-plus/lib/mine.js): an org means the same in both places.
 */

const M = require("../world-plus/lib/mine");
const { fold } = require("./logic");

const MIN_SQUAD = 3;
const MAX_SQUAD = 7;
/** a region keeps this many clubs: the Opens and the Majors' places need them */
const MIN_REGION = 8;
/** clubs of an Open (the game's field) */
const FIELD = 16;
/** ids from here on belong to the game's national teams and 1v1/2v2 sides */
const SPECIAL_ID = 90000;

const bad = (/** @type {string} */ error, /** @type {string} */ de, /** @type {string} */ en, /** @type {any} */ vars) => ({ ok: false, error, message: { de, en }, vars: vars || null });
const num = (/** @type {any} */ v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** a club of the league: no national team, no 1v1/2v2 side, not the Road to Pro stand-in */
const isClub = (/** @type {any} */ t) => !!t && !t.national && !t.duelSide && !t.rlcFreeAgent;
const isOpen = (/** @type {any} */ t) => isClub(t) && !t.rlcClosed;
const teamOf = (/** @type {any} */ state, /** @type {any} */ id) => (state.teams || []).find((/** @type {any} */ t) => t && t.id === Number(id)) || null;
const playerOf = (/** @type {any} */ state, /** @type {any} */ id) => (state.players || []).find((/** @type {any} */ p) => p && p.id === Number(id)) || null;
/** everybody who belongs to a club; a co-op friend's player is one of them but not on the game's own list (playerIds) */
const membersOf = (/** @type {any} */ state, /** @type {any} */ t) => (state.players || []).filter((/** @type {any} */ p) => p && !p.retired && p.teamId === t.id);
/** the squad as the game counts it */
const squadOf = (/** @type {any} */ state, /** @type {any} */ t) => membersOf(state, t).filter((/** @type {any} */ p) => (t.playerIds || []).includes(p.id));
const inRegion = (/** @type {any} */ state, /** @type {any} */ region) => (state.teams || []).filter((/** @type {any} */ t) => isOpen(t) && t.region === region);
const isManager = (/** @type {any} */ state) => state.mode !== "player";
const median = (/** @type {number[]} */ list) => {
  const l = list.slice().sort((a, b) => a - b);
  return l.length ? l[Math.floor(l.length / 2)] : 0;
};

/** the user's own club, as the career has it */
function ownClub(/** @type {any} */ state) {
  const u = state.userPlayerId != null ? playerOf(state, state.userPlayerId) : null;
  return teamOf(state, u ? u.teamId : state.userTeamId);
}

// ------------------------------------------------------------------ name, tag, colours, logo

/** the name and tag of a club, checked: { name, tag } or a problem. id: the club that is changed (null for a new one) */
function checkNames(/** @type {any} */ state, /** @type {any} */ id, /** @type {any} */ q) {
  const name = M.clean(q.name, M.LIMIT.org);
  if (name.length < 2) return bad("name", "Der Club braucht einen Namen.", "The club needs a name.");
  const others = (state.teams || []).filter((/** @type {any} */ t) => isOpen(t) && t.id !== id);
  const twin = others.find((/** @type {any} */ t) => String(t.name).toLowerCase() === name.toLowerCase());
  if (twin) return bad("duplicate", "«{name}» gibt es in dieser Karriere schon.", "\"{name}\" is already in this career.", { name });
  const typed = M.clean(q.tag, 4).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (M.clean(q.tag, 4) && typed.length < 2) return bad("tag", "Das Kürzel braucht 2 bis 4 Buchstaben oder Zahlen.", "The tag needs 2 to 4 letters or numbers.");
  const taken = new Map(others.map((/** @type {any} */ t) => [String(t.abbrev || "").toUpperCase(), t.name]));
  if (typed && taken.has(typed)) return bad("tag-taken", "Das Kürzel {tag} hat schon {team}.", "{team} already has the tag {tag}.", { tag: typed, team: taken.get(typed) });
  let tag = typed || M.tagOf(name);
  for (let i = 2; !typed && taken.has(tag) && i < 100; i++) tag = `${M.tagOf(name).slice(0, i > 9 ? 2 : 3)}${i}`;
  return { ok: true, name, tag };
}

/** what a club was before its first change here, kept in the editor's data of the career (for "Original") */
function keepOriginal(/** @type {any} */ data, /** @type {any} */ t) {
  data.originals = data.originals || {};
  if (!data.originals[t.id]) data.originals[t.id] = { name: t.name, abbrev: t.abbrev, logo: t.logo == null ? null : t.logo, colors: (t.colors || []).slice(), handle: t.handle == null ? null : t.handle, custom: !!t.custom, origName: t.origName == null ? null : t.origName };
}

/**
 * Change a club: any of { name, tag, colors: [main, second], logo } (logo: a picture key of the game, or null).
 * g.crest(team, before) gives a drawn crest its new look when the club wears one.
 */
function editClub(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ q, /** @type {any} */ g) {
  const t = teamOf(state, q && q.id);
  if (!isOpen(t)) return bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
  const names = checkNames(state, t.id, { name: q.name == null ? t.name : q.name, tag: q.tag == null ? t.abbrev : q.tag });
  // a tag the game itself gave twice is no reason to refuse a new colour
  if (!names.ok && (q.name != null || q.tag != null)) return names;
  const colors = Array.isArray(q.colors) ? [M.hex(q.colors[0]), M.hex(q.colors[1])] : null;
  if (colors && (!colors[0] || !colors[1])) return bad("colors", "Diese Farbe geht nicht.", "That colour does not work.");
  keepOriginal(data, t);
  const drawn = q.logo === undefined && g.wearsCrest ? g.wearsCrest(t) : false;
  if (q.name != null && names.name !== t.name) {
    // the world editor's own mark: the game still knows which real club this is
    if (t.origName == null) t.origName = t.name;
    t.name = names.name;
    delete t.handle; // its Y name follows the new name
  }
  if (q.tag != null) t.abbrev = names.tag;
  if (colors) t.colors = colors;
  if (q.logo !== undefined) t.logo = q.logo;
  else if (drawn && g.crest) t.logo = g.crest(t) || t.logo;
  t.custom = true;
  return { ok: true, team: t };
}

/** the club as it was before the editor (name, tag, colours, logo) */
function resetClub(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ id) {
  const t = teamOf(state, id);
  const o = t && data.originals && data.originals[t.id];
  if (!isOpen(t) || !o) return bad("team", "Hier gibt es nichts zurückzusetzen.", "There is nothing to set back.");
  const names = checkNames(state, t.id, { name: o.name, tag: "" });
  if (!names.ok) return names;
  t.name = o.name;
  t.abbrev = o.abbrev;
  t.logo = o.logo;
  t.colors = o.colors.slice();
  for (const k of ["handle", "origName"]) {
    if (o[k] == null) delete t[k];
    else t[k] = o[k];
  }
  if (o.custom) t.custom = true;
  else delete t.custom;
  delete data.originals[t.id];
  return { ok: true, team: t };
}

// ------------------------------------------------------------------ moving players

/** offers and talks about this player or with this club are over */
function dropOffers(/** @type {any} */ state, /** @type {{ playerId?: number, teamId?: number }} */ what) {
  const TEAM = ["teamId", "clubId", "fromTeamId", "toTeamId", "buyerId", "sellerId", "fromId", "toId"];
  const gone = (/** @type {any} */ o) => !!o && ((what.playerId != null && o.playerId === what.playerId) || (what.teamId != null && TEAM.some((k) => o[k] === what.teamId)));
  for (const k of ["offersIn", "offersOut", "pendingDeals", "pendingReplies"]) if (Array.isArray(state[k])) state[k] = state[k].filter((/** @type {any} */ o) => !gone(o));
  if (what.teamId == null) return;
  for (const box of [state.careerMove, state.freeAgency]) if (box && Array.isArray(box.offers)) box.offers = box.offers.filter((/** @type {any} */ o) => !gone(o) || o.status === "done");
}

/** the game's transfer, without a fee, on the same contract; it keeps both squads and line-ups */
function move(/** @type {any} */ state, /** @type {any} */ p, /** @type {any} */ to, /** @type {any} */ g) {
  const from = p.teamId >= 0 ? teamOf(state, p.teamId) : null;
  const fresh = !from && to;
  const wage = fresh && g.wageFor ? num(g.wageFor(p, state)) || num(p.wage) : num(p.wage);
  g.transfer(state, p, from, to, to ? Math.max(1, num(p.contractSeasons) || (fresh ? 2 : 1)) : null, to ? wage : null);
  dropOffers(state, { playerId: p.id });
  for (const t of [from, to]) if (t && t.id !== managed(state)) lineUp(state, t, g);
}
/** the club whose line-up the user picks himself (a manager's), or null */
const managed = (/** @type {any} */ state) => (isManager(state) ? state.userTeamId : null);
function lineUp(/** @type {any} */ state, /** @type {any} */ t, /** @type {any} */ g) {
  const l = g.lineup ? g.lineup(state, t) : null;
  if (Array.isArray(l) && l.length) t.lineup = l;
}

/** a club under three players signs free agents of its level and region; returns their names */
function refill(/** @type {any} */ state, /** @type {any} */ t, /** @type {any} */ g, /** @type {number[]} */ not) {
  const names = [];
  for (let i = 0; i < MIN_SQUAD; i++) {
    const squad = squadOf(state, t);
    if (squad.length >= MIN_SQUAD) break;
    const peers = inRegion(state, t.region).filter((/** @type {any} */ x) => x !== t).flatMap((/** @type {any} */ x) => squadOf(state, x));
    const level = median((squad.length ? squad : peers).map((/** @type {any} */ p) => num(p.rating)));
    const free = (state.players || []).filter((/** @type {any} */ p) => p && !p.retired && p.teamId === -1 && !p.isUser && p.rlcCoop == null && !not.includes(p.id));
    const far = (/** @type {any} */ p) => Math.abs(num(p.rating) - level) + (p.home && p.home !== t.region ? 12 : 0);
    free.sort((/** @type {any} */ a, /** @type {any} */ b) => far(a) - far(b) || a.id - b.id);
    if (!free.length) break;
    move(state, free[0], t, g);
    names.push(free[0].name);
  }
  return names;
}

/**
 * Move a player to another club (to: a club's id, -1 = free agent), with `swap` a player of that club goes the other
 * way. The user's own player changes club the game's way for a free agent (new manager, new team-mates, his region).
 */
function transfer(/** @type {any} */ state, /** @type {any} */ q, /** @type {any} */ g) {
  const p = playerOf(state, q && q.playerId);
  if (!p || p.retired) return bad("player", "Diesen Spieler gibt es nicht.", "There is no such player.");
  const free = Number(q.to) === -1;
  const to = free ? null : teamOf(state, q.to);
  if (!free && !isOpen(to)) return bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
  if (p.teamId === (free ? -1 : to.id)) return bad("same", "{name} ist schon dort.", "{name} is already there.", { name: p.name });
  const from = p.teamId >= 0 ? teamOf(state, p.teamId) : null;
  const swap = q.swap != null && to ? playerOf(state, q.swap) : null;
  if (q.swap != null && (!swap || !from || swap.teamId !== to.id || swap.isUser || p.isUser)) return bad("swap", "Dieser Tausch geht nicht.", "That swap does not work.");
  const max = g.max || MAX_SQUAD;
  if (to && !swap && squadOf(state, to).length >= max) return bad("full", "{team} hat schon {n} Spieler. Wähle einen Spieler zum Tauschen.", "{team} already has {n} players. Pick a player to swap.", { team: to.name, n: max });
  const own = managed(state);
  if (from && from.id === own && !swap && squadOf(state, from).length <= MIN_SQUAD) return bad("own-squad", "Dein Kader braucht mindestens 3 Spieler. Tausche ihn oder hole zuerst einen neuen.", "Your squad needs at least 3 players. Swap him or bring in a new one first.");
  if (p.isUser) return moveUser(state, p, from, to, g);
  move(state, p, to, g);
  if (swap) move(state, swap, from, g);
  const signed = from && isClub(from) && !from.rlcClosed && from.id !== own ? refill(state, from, g, [p.id]) : [];
  return { ok: true, player: p, from, to, swap, signed };
}

function moveUser(/** @type {any} */ state, /** @type {any} */ u, /** @type {any} */ from, /** @type {any} */ to, /** @type {any} */ g) {
  if (!to) return bad("own-free", "Dein eigener Spieler braucht einen Club.", "Your own player needs a club.");
  if (!g.join) return bad("game", "Diese Spielversion kann das nicht.", "This game version cannot do that.");
  if (from && from.rlcFreeAgent) return bad("road", "Auf der Road to Pro holst du dir deinen Club im Probetraining.", "On the Road to Pro you earn your club in a trial.");
  const running = (state.events || []).find((/** @type {any} */ e) => e && e.opened && e.stage !== "done" && e.stage !== "pending");
  if (running && from && from.region !== to.region) return bad("event", "In eine andere Region geht es erst nach {event}.", "You can only move to another region after {event}.", { event: running.name });
  const before = state.freeAgency;
  state.freeAgency = { from: from ? from.id : -1, on: state.currentDate, listed: false, offers: [{ id: 1, clubId: to.id, role: "starter", wage: Math.max(0, Math.round(num(u.wage))), seasons: Math.max(1, Math.min(4, num(u.contractSeasons) || 1)) }] };
  const r = g.join(state, 1);
  if (!r || r.ok === false || u.teamId !== to.id) {
    state.freeAgency = before === undefined ? null : before;
    return bad("game", "Der Wechsel ging nicht.", "The move did not work.");
  }
  const signed = from ? refill(state, from, g, [u.id]) : [];
  return { ok: true, player: u, from, to, swap: null, signed, own: true };
}

// ------------------------------------------------------------------ a new club

/**
 * A new club in the running career: { name, tag, region, colors, coach, logo, roster: [{ handle, rating }] } (3 to 5
 * players: a name the career knows moves there, a new name becomes a new player). It plays from the next event that is
 * not drawn yet. Budget and followers: what a middle club of the region has.
 */
function createClub(/** @type {any} */ state, /** @type {any} */ q, /** @type {any} */ g) {
  const region = String((q && q.region) || "").toLowerCase();
  if (!(state.regions || []).some((/** @type {any} */ r) => r && r.id === region)) return bad("region", "Wähle eine Region.", "Pick a region.");
  const names = checkNames(state, null, q);
  if (!names.ok) return names;
  const colors = [M.hex(q.colors && q.colors[0]) || "#3a7bd5", M.hex(q.colors && q.colors[1]) || "#f2c14e"];
  if (!g.make || !g.manager) return bad("game", "Diese Spielversion kann das nicht.", "This game version cannot do that.");

  const known = new Map();
  for (const p of state.players || []) {
    if (!p || p.retired) continue;
    const k = fold(p.name);
    if (k && (!known.has(k) || num(p.rating) > num(known.get(k).rating))) known.set(k, p);
  }
  const places = (Array.isArray(q.roster) ? q.roster : []).map((/** @type {any} */ r) => ({ handle: M.clean(r && r.handle, M.LIMIT.name), rating: r && r.rating != null && r.rating !== "" ? num(r.rating) : null })).filter((/** @type {any} */ r) => r.handle).slice(0, M.LIMIT.roster);
  if (places.length < MIN_SQUAD) return bad("roster", "Ein Kader braucht mindestens 3 Spieler.", "A roster needs at least 3 players.");
  const seen = new Set();
  const own = managed(state);
  let ownLeft = own != null ? squadOf(state, teamOf(state, own) || { id: null }).length : 99;
  for (const r of places) {
    const p = known.get(fold(r.handle));
    const key = p ? `#${p.id}` : r.handle.toLowerCase();
    if (seen.has(key)) return bad("roster-twice", "«{name}» steht zweimal im Kader.", "\"{name}\" is on the roster twice.", { name: r.handle });
    seen.add(key);
    if (p && p.isUser) return bad("roster-own", "Dich selbst holst du danach mit «Wechseln» in den neuen Club.", "Move yourself to the new club afterwards, with \"Transfer\".");
    if (p && own != null && p.teamId === own && --ownLeft < MIN_SQUAD) return bad("own-squad", "Dein Kader braucht mindestens 3 Spieler. Tausche ihn oder hole zuerst einen neuen.", "Your squad needs at least 3 players. Swap him or bring in a new one first.");
  }

  const peers = inRegion(state, region);
  const id = (state.teams || []).reduce((/** @type {number} */ max, /** @type {any} */ t) => (t && num(t.id) < SPECIAL_ID ? Math.max(max, num(t.id)) : max), -1) + 1;
  const mid = (/** @type {string} */ k) => Math.round(median(peers.map((/** @type {any} */ t) => num(t[k]))));
  /** @type {any} */
  const t = { id, name: names.name, region, abbrev: names.tag, logo: q.logo || null, colors, playerIds: [], lineup: [], budget: mid("budget"), wageBudget: mid("wageBudget"), followers: Math.round(mid("followers") / 2), manager: null, custom: true, rlcMade: state.currentDate || true };
  state.teams.push(t);
  if (!t.logo && g.crest) t.logo = g.crest(t) || null;

  const level = median(peers.flatMap((/** @type {any} */ x) => squadOf(state, x)).map((/** @type {any} */ p) => num(p.rating))) || 70;
  const lost = new Set();
  const fresh = [];
  for (const r of places) {
    const p = known.get(fold(r.handle));
    if (p) {
      if (p.teamId >= 0) lost.add(p.teamId);
      move(state, p, t, g);
      continue;
    }
    const pid = (state.players || []).reduce((/** @type {number} */ max, /** @type {any} */ x) => Math.max(max, num(x && x.id)), 0) + 1;
    const rating = Math.max(40, Math.min(isManager(state) ? 95 : 99, Math.round(r.rating == null ? level : r.rating)));
    const made = g.make(state, { id: pid, name: r.handle, teamId: id, age: 17 + (pid % 7), rating, region });
    made.name = r.handle;
    made.teamId = id;
    made.rating = rating;
    made.ratingExact = rating;
    made.potential = Math.max(rating, num(made.potential));
    made.home = region;
    made.contractSeasons = 2;
    if (g.wageFor) made.wage = num(g.wageFor(made, state)) || made.wage;
    state.players.push(made);
    t.playerIds.push(pid);
    fresh.push(made.name);
  }
  lineUp(state, t, g);
  if (!t.lineup.length) t.lineup = t.playerIds.slice(0, MIN_SQUAD);
  t.manager = g.manager(state, t, M.clean(q.coach, M.LIMIT.name) || null);
  // the wages it starts with fit its budget
  t.wageBudget = Math.max(t.wageBudget, Math.round(squadOf(state, t).reduce((/** @type {number} */ s, /** @type {any} */ p) => s + num(p.wage), 0) * 1.2));
  // Without World plus (its qualifier decides) an Open takes the 16 with the most points: the new club gets the last place
  if (!g.qualifier && peers.length >= FIELD && state.ranking && typeof state.ranking === "object") {
    const points = peers.map((/** @type {any} */ x) => num(state.ranking[x.id])).sort((/** @type {number} */ a, /** @type {number} */ b) => b - a);
    state.ranking[id] = points[FIELD - 1] + 1;
  }
  const signed = [...lost].map((x) => teamOf(state, x)).filter((x) => isOpen(x) && x.id !== own).flatMap((x) => refill(state, x, g, []));
  return { ok: true, team: t, fresh, signed };
}

// ------------------------------------------------------------------ closing a club, and opening it again

const live = (/** @type {any} */ e) => !!e && e.stage !== "pending" && e.stage !== "done";

/** what a club still has to play: the event's name (or "" for a single match), null when it is free to go */
function busyWith(/** @type {any} */ state, /** @type {number} */ id, /** @type {any} */ g) {
  const running = (state.events || []).find((/** @type {any} */ e) => live(e) && (e.opened || !g.undraw) && (e.field || []).includes(id));
  if (running) return String(running.name || "");
  const other = g.busy ? g.busy(state, id) : null;
  if (other != null) return String(other);
  const drawn = new Set((state.events || []).filter((/** @type {any} */ e) => live(e) && !e.opened && g.undraw).map((/** @type {any} */ e) => e.id));
  return (state.fixtures || []).some((/** @type {any} */ f) => f && !f.played && (f.homeId === id || f.awayId === id) && !drawn.has(f.eventId)) ? "" : null;
}

/** may this club be closed at all */
function canClose(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ t) {
  if (!isOpen(t)) return bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
  const own = ownClub(state);
  if ((own && own.id === t.id) || t.id === state.userTeamId) return bad("own", "Deinen eigenen Club kannst du nicht löschen. Wechsle zuerst.", "You cannot delete your own club. Change club first.");
  if (membersOf(state, t).some((/** @type {any} */ p) => p.rlcCoop != null)) return bad("coop", "Ein Co-op-Freund spielt dort. Hol ihn zuerst in einen anderen Club.", "A co-op friend plays there. Move them to another club first.");
  const going = new Set((data.closing || []).map((/** @type {any} */ c) => c.id));
  const left = inRegion(state, t.region).filter((/** @type {any} */ x) => x.id !== t.id && !going.has(x.id)).length;
  if (left < MIN_REGION) return bad("region", "Eine Region braucht mindestens {n} Clubs. Erstelle dort zuerst einen neuen.", "A region needs at least {n} clubs. Make a new one there first.", { n: MIN_REGION });
  return { ok: true };
}

/** close a club: now, or on the day its running event is over ({ ok, closed } or { ok, waits: event name }) */
function closeClub(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ id, /** @type {any} */ g) {
  const t = teamOf(state, id);
  const can = canClose(state, data, t);
  if (!can.ok) return can;
  data.closing = (data.closing || []).filter((/** @type {any} */ c) => c.id !== t.id);
  const waits = busyWith(state, t.id, g);
  if (waits != null) {
    data.closing.push({ id: t.id, since: state.currentDate, waits });
    return { ok: true, team: t, waits };
  }
  shut(state, t, g);
  return { ok: true, team: t, closed: true };
}

function shut(/** @type {any} */ state, /** @type {any} */ t, /** @type {any} */ g) {
  const again = (state.events || []).filter((/** @type {any} */ e) => live(e) && !e.opened && (e.field || []).includes(t.id));
  if (g.undraw) for (const e of again) g.undraw(state, e);
  const squad = membersOf(state, t);
  for (const p of squad) g.transfer(state, p, t, null, null, null);
  t.rlcClosed = { on: state.currentDate, region: t.region, players: squad.map((/** @type {any} */ p) => p.id), budget: t.budget, wageBudget: t.wageBudget };
  Object.assign(t, { region: null, playerIds: [], lineup: [], budget: 0, wageBudget: 0 });
  // its points would still hold a place at a Major
  for (const r of [state.ranking, state.lastRanking, ...Object.values(state.splitRanking || {})]) if (r && typeof r === "object") delete r[t.id];
  dropOffers(state, { teamId: t.id });
  for (const p of squad) dropOffers(state, { playerId: p.id });
  if (g.gone) g.gone(state, t.id);
  if (again.length && g.redraw) g.redraw(state);
}

/** keep a club that was to be closed later */
function keepClub(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ id) {
  const n = (data.closing || []).length;
  data.closing = (data.closing || []).filter((/** @type {any} */ c) => c.id !== Number(id));
  return data.closing.length < n ? { ok: true, team: teamOf(state, id) } : bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
}

/** every day: the clubs whose last event is over close; returns them */
function closeDue(/** @type {any} */ state, /** @type {any} */ data, /** @type {any} */ g) {
  const done = [];
  for (const c of (data.closing || []).slice()) {
    const t = teamOf(state, c.id);
    if (!canClose(state, { closing: (data.closing || []).filter((/** @type {any} */ x) => x !== c) }, t).ok) {
      data.closing = data.closing.filter((/** @type {any} */ x) => x !== c); // meanwhile the user's own club, say
      continue;
    }
    const waits = busyWith(state, c.id, g);
    if (waits != null) {
      c.waits = waits;
      continue;
    }
    data.closing = data.closing.filter((/** @type {any} */ x) => x !== c);
    shut(state, t, g);
    done.push(t);
  }
  return done;
}

/** a closed club comes back: its old players who are still free, then free agents up to three */
function reopenClub(/** @type {any} */ state, /** @type {any} */ id, /** @type {any} */ g) {
  const t = teamOf(state, id);
  const was = t && t.rlcClosed;
  if (!isClub(t) || !was || typeof was !== "object") return bad("team", "Diesen Club gibt es nicht.", "There is no such club.");
  const names = checkNames(state, t.id, { name: t.name, tag: "" });
  if (!names.ok) return names;
  delete t.rlcClosed;
  Object.assign(t, { region: was.region, budget: num(was.budget), wageBudget: num(was.wageBudget), playerIds: [], lineup: [] });
  const back = (was.players || []).map((/** @type {any} */ pid) => playerOf(state, pid)).filter((/** @type {any} */ p) => p && !p.retired && p.teamId === -1);
  for (const p of back) move(state, p, t, g);
  const signed = refill(state, t, g, []);
  lineUp(state, t, g);
  if (!t.lineup.length) t.lineup = t.playerIds.slice(0, MIN_SQUAD);
  return { ok: true, team: t, back: back.map((/** @type {any} */ p) => p.name), signed };
}

module.exports = { MIN_SQUAD, MAX_SQUAD, MIN_REGION, isClub, isOpen, ownClub, squadOf, checkNames, editClub, resetClub, transfer, createClub, busyWith, canClose, closeClub, keepClub, closeDue, reopenClub };
