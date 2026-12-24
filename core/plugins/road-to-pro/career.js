"use strict";
const { addDays } = require("./logic");

/** somebody you shared a match with, on either side; eight times are enough to know him (handles.js) */
function meet(r, names) {
  r.met ||= {};
  for (const n of new Set(names)) if (n && n !== r.name) r.met[n] = Math.min(8, (r.met[n] || 0) + 1);
}

function migrate(r) {
  if (!r) return;
  // also for a scene that got a revision before it had been through here (a career from before 2.0)
  r.completed ||= {};
  r.mateStats ||= {};
  if (r.six) r.six.totalPlayed ??= Math.max(r.six.history?.length || 0, r.six.wins + r.six.losses + (r.six.monthsArchive || []).reduce((n, x) => n + x.wins + x.losses, 0));
  if (!r.met) for (const g of (r.met = {}, r.six?.history || [])) meet(r, (g.players || []).filter((p) => !p.isUser).map((p) => p.name));
  if (r.roadRevision >= 3) return upgrade(r);
  r.entries ||= {};
  r.archive ||= [];
  r.completed ||= {};
  r.mateStats ||= {};
  r.contacts ||= [];
  r.stack ||= [];
  r.six ||= require("./sixmans").createSixMansState(r.mmr, r.day || r.since);
  r.pacing ||= require("./standing").createPacing();
  delete r.pacing.mmrMultiplier;
  r.six.totalPlayed ??= Math.max(
    r.six.history?.length || 0,
    r.six.wins + r.six.losses + (r.six.monthsArchive || []).reduce((n, x) => n + x.wins + x.losses, 0),
  );
  r.cupGames ??= r.archive.reduce((n, x) => n + (x.rounds?.length || 0), 0);
  for (const x of r.archive) if (x.eventId) r.completed[x.eventId] = x.date;
  for (const m of [...Object.values(r.mateStats), ...r.contacts]) {
    if (m.sixRank?.id) m.sixRank = m.sixRank.id;
    for (const session of m.sessions || []) {
      if (session.kind?.includes("[object Object]")) session.kind = "RL6Mans (legacy)";
    }
  }
  r.six.calibrated = r.six.totalPlayed > 0;
  r.roadRevision = 3;
  upgrade(r);
}

/**
 * Revision 4: a session row says what its number is. Rows from before carried one bare "delta" that the page
 * printed as MMR, 6Mans points and an invented cup number included. The invented number goes, the rest gets its unit.
 */
function upgrade(r) {
  if (r.roadRevision >= 4) return;
  for (const st of Object.values(r.mateStats || {})) st.sessions = (st.sessions || []).map(oldSession);
  // entries of a beta before 4 were made by the daily check without a mark
  for (const en of Object.values(r.entries || {})) if (en?.event?.tier === "A" && (r.club || r.officialTeam)) en.auto ??= true;
  r.autoRefused ||= {};
  if (r.provenTier >= 1 && !r.provenRoster) {
    const run = (r.archive || []).find((x) => x.mode === 3 && x.tier !== "G" && x.roster?.length === 2);
    if (run) r.provenRoster = run.roster.map((p) => p.id);
  }
  r.roadRevision = 4;
}
/**
 * Revision 5: the RLCS season of the scene is the career's own (circuit.js). What was played stays; an entry that has not
 * been played is given back, because the dates are others now; one in progress goes on by the rules it began with.
 */
function season(r, now) {
  if (!r || r.roadRevision >= 5 || r.roadRevision < 4) return;
  const Circuit = require("./circuit");
  Circuit.convert(r, now);
  const KIND = { regional: "open" };
  for (const [id, en] of Object.entries(r.entries || {})) {
    const e = en?.event;
    if (!e) continue;
    if (e.kind && !en.rounds?.length && en.fixtureId == null && !en.resume) {
      delete r.entries[id];
      continue;
    }
    if (e.kind) {
      e.season = now;
      e.index = e.kind === "regional" ? (e.split - 1) * 3 + (Number(/Regional (\d)/.exec(e.title)?.[1]) || 1) : e.kind === "major" ? e.split : 0;
      e.kind = KIND[e.kind] || e.kind;
    }
    if (en.draw) en.draw = Circuit.adopt(en.draw, Boolean(e.kind));
  }
  for (const a of r.archive || []) if (a.kind === "regional") a.kind = "open";
  r.autoRefused = {};
  r.roadRevision = 5;
}
function oldSession(s) {
  if (!s || s.unit) return s;
  const kind = String(s.kind || "");
  if (kind.startsWith("Ranked ")) return { ...s, unit: "MMR" };
  if (kind.startsWith("RL6Mans")) return { ...s, unit: "pts" };
  const { delta, ...rest } = s;
  return { ...rest, unit: "cup", good: Number(delta) > 0 };
}
/** did a session go well (1), badly (-1) or even (0)? A cup has no rating change, so it says so itself */
function sessionSign(s) {
  return s.unit === "cup" ? (s.good ? 1 : -1) : Math.sign(Number(s.delta) || 0);
}

/**
 * Two of three make a core (as in RLCS: the points stay with two of the three). For the user that means: at least one
 * team mate of the roster that earned it. Without one, the team starts again: no automatic entries, no roster buyout.
 */
function coreKept(ids, core) {
  return !Array.isArray(core) || !core.length || core.some((id) => ids.includes(id));
}
function stackIds(state, r) {
  return (r.stack || []).map((n) => findPlayer(state, r, n)?.id).filter((id) => id != null);
}
/** drops the official status when the core that earned it is gone; true when it did */
function checkCore(state, r) {
  if (!r || r.club || !r.officialTeam) return false;
  const ids = stackIds(state, r);
  if (r.orgSigned || ids.length < 2) return false; // an incomplete trio is not another team yet
  r.officialCore ||= ids; // a save from before: the roster of today is the one that counts
  if (coreKept(ids, r.officialCore)) return false;
  r.officialTeam = false;
  r.officialCore = null;
  r.autoRefused = {};
  return true;
}
/** may this pair be signed together on what a roster proved? */
function provenCore(state, r) {
  if (!(r.provenTier >= 1)) return false;
  const ids = stackIds(state, r);
  return ids.length === 2 && (!Array.isArray(r.provenRoster) || ids.every((id) => r.provenRoster.includes(id)));
}

function closed(r, e) {
  return (
    !!r.completed?.[e.id] ||
    (r.archive || []).some((x) => !x.eventId && x.title === e.title && x.mode === e.mode && x.date >= e.start && x.date <= e.end)
  );
}

/** can the team that began this series still play it? */
function stands(state, r, en) {
  const list = lineup(state, r, en.event);
  return Boolean(list && (!en.roster || list.every((p, i) => p.id === en.roster[i]?.id)));
}

/** cups whose last day is over. A series that was cut off may still be finished, as long as its team is there */
function expire(r, date, state = null) {
  for (const [id, en] of Object.entries(r.entries)) {
    if (en.event.end && en.event.end < date && !en.fixtureId && !(en.resume && (!state || stands(state, r, en)))) {
      r.completed[id] = date;
      r.archive.unshift({
        eventId: id,
        title: en.event.title,
        tier: en.event.tier,
        mode: en.event.mode,
        date,
        won: false,
        placement: "Forfeit",
        money: 0,
        rounds: en.rounds,
      });
      r.archive.splice(50);
      delete r.entries[id];
    }
  }
  for (const [id, day] of Object.entries(r.completed)) if (day < addDays(date, -60)) delete r.completed[id];
}

function findPlayer(state, r, name) {
  const pid = r.contacts.find((c) => c.name === name)?.playerId;
  const list = state.players.filter(
    (p) =>
      p.id !== state.userPlayerId && !p.retired && (pid != null ? p.id === pid : p.name?.toLowerCase() === name.toLowerCase()),
  );
  return list.length === 1 ? list[0] : null;
}

function buyout(state, r) {
  if (!r || r.stack.length !== 2) return null;
  const ids = r.stack.map((n) => findPlayer(state, r, n)?.id);
  if (new Set(ids).size !== 2 || ids.some((id) => id == null)) return null;
  return ids.every(
    (id) =>
      state.players.some((p) => p.id === id && (p.teamId === state.userTeamId || p.teamId === -1)) &&
      !state.teams.some((t) => t.id !== state.userTeamId && !t.national && !t.duelSide && t.playerIds?.includes(id)),
  )
    ? ids
    : null;
}

function lineup(state, r, e) {
  if (e.mode === 1) return [];
  const club = state.teams.find((t) => t.id === state.userTeamId);
  if (!club) return null;
  const people = r.club
    ? [...new Set([...(club.lineup || []), ...club.playerIds])]
        .map((id) => state.players.find((p) => p.id === id && id !== state.userPlayerId && p.teamId === club.id && !p.retired))
        .filter(Boolean)
        .sort((a, b) => Number(Boolean(b.rlcCoop)) - Number(Boolean(a.rlcCoop))) // friends who signed with you play with you
    : (e.mode === 2 && r.stack.includes(r.cup2v2Partner) ? [r.cup2v2Partner] : r.stack).map((n) => findPlayer(state, r, n));
  const chosen = people.slice(0, e.mode - 1);
  if (
    chosen.length !== e.mode - 1 ||
    chosen.some((p) => !p || (p.teamId !== club.id && (!r.permits?.[e.id]?.includes(p.id) || (r.permitParents?.[e.id+"|"+p.id] ?? p.teamId)!==p.teamId))) ||
    new Set(chosen.map((p) => p.id)).size !== chosen.length
  )
    return null;
  return chosen.map((p) => ({
    id: p.id,
    name: p.name,
    mmr: r.club
      ? 1100 + Math.max(0, p.rating - 45) * 32
      : r.mateStats?.[p.name]?.["mmr" + e.mode] || r.contacts.find((c) => c.name === p.name)?.mmr || 1450,
  }));
}

function ready(state, r, en) {
  if (!en || en.status === "done" || en.fixtureId != null || closed(r, en.event)) return false;
  const e = en.event;
  if (!en.resume && (state.currentDate < e.start || state.currentDate > e.end)) return false;
  const list = lineup(state, r, e);
  if (
    list?.some((p) => {
      const parent = state.players.find((x) => x.id === p.id)?.teamId;
      return (
        parent !== state.userTeamId &&
        (parent === en.opponent?.clubId ||
          (state.fixtures || []).some(
            (f) => !f.played && [f.homeId, f.awayId].includes(parent) && f.date >= e.start && f.date <= e.end,
          ))
      );
    })
  )
    return false;
  if (!list || (en.roster && !list.every((p, i) => p.id === en.roster[i]?.id))) return false;
  en.roster ||= list;
  return true;
}
module.exports = { meet, sessionSign, season, checkCore, provenCore, stackIds, migrate, closed, expire, buyout, lineup, ready, findPlayer };
