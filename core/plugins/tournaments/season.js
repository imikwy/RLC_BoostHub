"use strict";

/**
 * The season as a story in five acts (pure logic; tested in test/tournaments-season.test.js): what the season
 * calendar page shows. It reads the game's own events, the other plugins' (the EWC), the circuit's plan and every
 * tournament of the season, and says for each: when, where, what kind, how it stands for the user, who won.
 *
 * The acts follow the RLCS: the opening until New Year, split 1 until the first Major, split 2 until the second,
 * the summer until the Last Chance Qualifier, then Worlds. Without those events (another game version) the calendar's
 * own months draw the lines.
 */

const C = require("./circuit");
const { addDays, daysBetween, cmpDate } = require("../ewc/engine").dates;

const ACTS = ["opening", "split1", "split2", "summer", "worlds"];

/** the last day of every act */
function actEnds(year, game) {
  const majors = game.filter((e) => e.kind === "major").sort((a, b) => cmpDate(a.start, b.start));
  const lcq = game.find((e) => e.kind === "lcq");
  const ends = [`${year - 1}-12-31`, majors[0] ? majors[0].end : `${year}-02-28`, majors[1] ? majors[1].end : `${year}-05-31`, lcq ? lcq.end : `${year}-08-15`, "9999-12-31"];
  // never backwards, whatever a career's events are
  for (let i = 1; i < ends.length; i++) if (cmpDate(ends[i], ends[i - 1]) < 0) ends[i] = ends[i - 1];
  return ends;
}

const statusOf = (start, end, today) => (cmpDate(end, today) < 0 ? "done" : cmpDate(start, today) <= 0 ? "live" : "ahead");
/** the user's club in an event of the game: its place, "in", or null */
function mineOfGame(e, own) {
  const st = Array.isArray(e.standings) ? e.standings.find((x) => x && x.teamId === own) : null;
  if (st && Number(st.placement) > 0) return { state: "played", place: Number(st.placement) };
  if (Array.isArray(e.field) && e.field.includes(own)) return { state: "in" };
  return null;
}

/**
 * opts: { state, today, year, plan (circuit) or null, made: { key: tournament id | "none" }, list, archive (the
 * tournaments of the career), others: [plugin events], nameOf(teamId), points: { teamId: n } }
 */
function build(opts) {
  const { state, today } = opts;
  const own = state.userTeamId;
  const nameOf = opts.nameOf || (() => "");
  const rows = [];
  const push = (r) => rows.push(Object.assign({ status: statusOf(r.start, r.end, today), mine: null, champion: null, open: null }, r));

  // the game's RLCS and its 1v1/2v2 events, the World Cup of nations
  for (const e of state.events || []) {
    if (!e || !e.startDate) continue;
    const champ = Array.isArray(e.standings) ? e.standings.find((x) => x && Number(x.placement) === 1) : null;
    // (a qualifier of a recorded season is a small event, and no title: plugin "historical")
    const past = !!e.key;
    const top = ["major", "worlds", ...(past && e.type !== "lcq" ? [] : ["lcq"])].includes(e.kind);
    push({ id: `g${e.id}`, source: "game", kind: e.kind, tier: top ? "rlcs-top" : "rlcs", name: e.name || e.kind, start: e.startDate, end: e.endDate || e.startDate, lan: e.kind === "major" || e.kind === "worlds", size: 3, mine: mineOfGame(e, own), noTitle: past && e.kind === "lcq", champion: champ ? nameOf(champ.teamId) : null });
  }
  const region = ((state.teams || []).find((t) => t && t.id === own) || {}).region || null;
  for (const e of (state.duels && state.duels.events) || []) {
    if (!e || !e.startDate || (e.kind === "open" && e.regionId && region && e.regionId !== region)) continue;
    push({ id: `d${e.id}`, source: "game", kind: "duel", tier: e.kind === "finals" ? "rlcs-top" : "rlcs", name: e.name, start: e.startDate, end: e.endDate || e.startDate, lan: e.kind === "finals", size: Number(e.mode) || 1 });
  }
  for (const e of (state.intl && state.intl.cups) || []) if (e && e.startDate) push({ id: `w${e.id}`, source: "game", kind: "worldcup", tier: "intl", name: e.name, start: e.startDate, end: e.endDate || e.startDate, lan: true, size: 3 });
  for (const e of opts.others || []) if (e && e.startDate) push({ id: `p${e.id}`, source: "plugin", kind: e.kind || e.owner || "event", tier: "intl", name: e.name, start: e.startDate, end: e.endDate || e.startDate, lan: true, size: 3 });

  // the tournaments of this season: the circuit's, the user's own, other orgs' cups
  const seen = new Set();
  for (const t of [...(opts.list || []), ...(opts.archive || [])]) {
    if (!t || seen.has(t.id) || t.season !== state.season || t.openQual || t.status === "cancelled") continue;
    seen.add(t.id);
    const row = (t.invites || []).find((r) => r.teamId === own) || null;
    const res = t.result || null;
    let mine = null;
    if (res && res.own) mine = { state: "played", place: t.camps && res.own.place > 1 ? 2 : res.own.place }; // two camps: won or second
    else if (row && row.userInvite && row.status === "pending") mine = { state: "invited" };
    else if (row && row.status === "accepted") mine = { state: "in" };
    else if (row && row.status === "declined") mine = { state: "declined" };
    const mixName = (id) => {
      const x = t.mixed && Array.isArray(t.mixed.teams) ? t.mixed.teams.find((y) => y.carrier === id) : null;
      return x ? x.name : (t.names && t.names[id]) || nameOf(id);
    };
    let champion = res && res.champion != null ? mixName(res.champion) : null;
    if (champion && t.camps && t.camps[res.camp]) champion = t.camps[res.camp].label;
    const cir = t.circuit || null;
    push({
      id: `t${t.id}`,
      source: t.ai ? "circuit" : "own",
      kind: cir ? cir.series : "cup",
      tier: cir ? tierOf(cir.tier, cir.short) : t.ai ? "region" : "own",
      name: t.name,
      short: cir ? cir.short : null,
      start: t.startDate,
      end: t.endDate,
      status: t.status === "done" ? "done" : t.status === "running" ? "live" : statusOf(t.startDate, t.endDate, today),
      lan: !!t.cfg.lan,
      city: cir ? cir.city || cir.country || null : null,
      size: t.cfg.teamSize,
      teams: t.event ? t.event.field.length : t.size || t.cfg.size,
      prize: t.cfg.prize,
      format: formatOf(t.cfg.format),
      roster: t.mixed ? t.mixed.kind : t.camps ? "camps" : null,
      rule: t.mixed ? { limit: t.mixed.limit || null, ages: t.mixed.ages || null, pots: t.mixed.pots || null } : null,
      camps: t.camps ? t.camps.map((c) => c.label) : null,
      matchDays: (cir && cir.matchDays) || null,
      mine,
      turn: t.status === "announced" && !!t.mixed && !!t.mixed.draft && !t.mixed.draft.done && !!mine && mine.state === "in",
      champion,
      open: t.id,
    });
  }
  // what is planned and not a tournament yet
  const plan = opts.plan;
  for (const ev of (plan && plan.events) || []) {
    if ((opts.made && opts.made[ev.key]) || ev.skipped) continue;
    if (cmpDate(ev.endDate, today) < 0) continue;
    push({
      id: `c${ev.key}`,
      source: "planned",
      kind: ev.series,
      tier: tierOf(ev.tier, ev.short),
      name: ev.name,
      short: ev.short,
      start: ev.startDate,
      end: ev.endDate,
      lan: !!ev.lan,
      city: ev.city || ev.country || null,
      size: ev.teamSize,
      teams: ev.size,
      prize: ev.prize * (opts.scale || 1),
      format: formatOf(ev.cfg.format),
      roster: C.rosterOf(ev),
      rule: ev.mixed ? { limit: ev.mixed.ages ? (ev.mixed.ages.max != null ? ev.mixed.ages.max : ev.mixed.ages.min) : null, ages: ev.mixed.ages ? (ev.mixed.ages.max != null ? "max" : "min") : null, pots: ev.mixed.pots || null } : null,
      camps: ev.camps ? ev.camps.map((c) => c.label) : null,
      matchDays: ev.matchDays || null,
      from: ev.announceOn,
      debut: !!plan.debut && plan.debut === ev.series,
    });
  }
  for (const f of (plan && plan.free) || []) push({ id: `f${f.startDate}`, source: "free", kind: "free", tier: "free", name: "", start: f.startDate, end: f.endDate });

  rows.sort((a, b) => cmpDate(a.start, b.start) || cmpDate(a.end, b.end));
  // the day that counts for an event played once a week: its next match day
  for (const r of rows) if (r.matchDays && r.status === "live") r.day = r.matchDays.find((d) => cmpDate(d, today) >= 0) || r.end;

  const year = opts.year || Number((rows.length ? rows[rows.length - 1].end : today).slice(0, 4));
  const ends = actEnds(year, rows.filter((r) => r.source === "game"));
  const acts = ACTS.map((key, i) => ({ key, to: ends[i], events: rows.filter((r) => cmpDate(r.start, ends[i]) <= 0 && (i === 0 || cmpDate(r.start, ends[i - 1]) > 0)) }));
  const events = rows.filter((r) => r.tier !== "free");
  // what to look at first: a decision that waits, then what runs, then what comes
  const wait = events.find((r) => r.status === "ahead" && (r.turn || (r.mine && r.mine.state === "invited")));
  const live = events.find((r) => r.status === "live" && r.mine) || events.find((r) => r.status === "live" && (!r.day || r.day === today));
  const next = events.find((r) => r.status === "ahead");
  const played = events.filter((r) => r.mine && r.mine.state === "played");
  const places = played.map((r) => r.mine.place).filter(Boolean);
  const actNow = acts.findIndex((a) => cmpDate(today, a.to) <= 0);
  for (const r of rows) r.inDays = r.status === "ahead" ? daysBetween(today, r.start) : 0;
  return {
    year,
    today,
    act: actNow < 0 ? ACTS.length - 1 : actNow,
    acts,
    focus: (live || wait || next || events[events.length - 1] || {}).id || null,
    waiting: events.filter((r) => r.status === "ahead" && (r.turn || (r.mine && r.mine.state === "invited"))).length,
    totals: { events: events.length, done: events.filter((r) => r.status === "done").length, played: played.length, titles: played.filter((r) => r.mine.place === 1 && !r.noTitle).length, best: places.length ? Math.min(...places) : null },
    midweek: table(opts),
  };
}

/** RLCS LANs are the biggest thing on the calendar, everything else keeps its tier */
const tierOf = (tier, short) => (tier === "rlcs" && /Kick-Off|Finale/.test(String(short || "")) ? "rlcs-top" : tier);
/** the format in one key: "groups+ladder", "swiss+se", "lives" */
const formatOf = (f) => (!f ? "se" : ["groups", "swiss", "open"].includes(f.type) ? `${f.type === "groups" && f.groupKind === "gsl" ? "gsl" : f.type}+${f.playoff}` : f.type);

/** the Midweek Series: the best eight by points, and the user's club */
function table(opts) {
  const pts = opts.points || {};
  const rows = Object.keys(pts)
    .map((id) => ({ teamId: Number(id), name: (opts.nameOf || String)(Number(id)), points: pts[id], own: Number(id) === opts.state.userTeamId }))
    .sort((a, b) => b.points - a.points || a.teamId - b.teamId);
  rows.forEach((r, i) => (r.place = i + 1));
  const own = rows.find((r) => r.own) || null;
  return rows.length ? { rows: rows.slice(0, 8), own, nights: opts.nights || 0, of: (opts.plan && opts.plan.nights) || 0 } : null;
}

module.exports = { ACTS, build, actEnds, formatOf, addDays };
