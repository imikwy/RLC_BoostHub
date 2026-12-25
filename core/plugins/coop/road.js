// @ts-check
"use strict";

/**
 * Road to Pro together: what travels between the host's hub and the friend's (pure; party.js clean() reads every body
 * through here). The host's road-to-pro plugin (duo.js) makes the view, the friend's Co-op view draws it (road-ui.js).
 *
 *   host -> friend   road:view     the road as the friend sees it: the team, the next match, the cups, what the two did
 *   host -> friend   road:recap    one series the two just played, with everybody's lines
 *   both ways        road:chat     { id, text, from, host }    a line of the team's chat, typed by a person; host: it
 *                                                              comes from the career's hub
 *   friend -> host   road:ask      { what, id, mode }          "let's do this": the host says yes or no
 *   host -> friend   road:answer   { what, id, yes, why }      what the host said to it
 *   friend -> host   road:vote     { key, yes }                for or against (a cup, an offer)
 *   friend -> host   road:hello    {}                          "send me the road as it is now"
 *
 * Texts are codes and names, never sentences: each side writes them in its own language.
 */

const str = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const int = (v, lo, hi, d) => {
  const n = v == null || v === "" ? NaN : Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** what a friend can suggest: the next series of a cup, entering one, 6Mans, ranked, the next day */
/** ids and keys that name something of the career; never a word every object knows */
const PROTO = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"];
const VOTE = /^(cup:|deal:(invite|trial|offer):).+/;
const ASKS = ["cup", "enter", "six", "ranked", "day"];
const CHAT_MAX = 240;
const CHAT_KEEP = 60;
const TIERS = ["G", "D", "C", "B", "A", "S"];
/** the moments a team can have (duo.js makes them, both windows have their words) */
const MOMENTS = ["start", "win", "wins", "streak", "reverse", "org", "cup", "money", "sign", "pro"];

const stat = (v) => {
  const x = obj(v) || {};
  const out = {};
  for (const k of ["games", "goals", "assists", "saves", "shots", "best", "cash"]) out[k] = int(x[k], 0, 99999, 0);
  return out;
};
const line = (v) => {
  const x = obj(v) || {};
  return { name: str(x.name, 32), team: x.team === 1 ? 1 : 0, you: x.you === true, host: x.host === true, human: x.human === true, goals: int(x.goals, 0, 199, 0), assists: int(x.assists, 0, 199, 0), saves: int(x.saves, 0, 199, 0), shots: int(x.shots, 0, 399, 0), score: int(x.score, 0, 99999, 0) };
};
const recap = (v) => {
  const x = obj(v);
  if (!x || !str(x.id, 80)) return null;
  return {
    id: str(x.id, 80),
    kind: pick(x.kind, ["cup", "six", "trial"], "cup"),
    date: day(x.date),
    title: str(x.title, 80),
    stage: str(x.stage, 40),
    opp: str(x.opp, 40),
    won: x.won === true,
    score: [int(arr(x.score, 2)[0], 0, 9, 0), int(arr(x.score, 2)[1], 0, 9, 0)],
    live: x.live === true,
    lines: arr(x.lines, 6).map(line),
    best: str(x.best, 32),
    champion: x.champion === true,
    place: int(x.place, 1, 4096, null),
    money: int(x.money, 0, 1e7, 0),
    // for the friend's own career: which road it was, how big the cup, how far the run went, how long the series
    road: str(x.road, 16),
    tier: pick(x.tier, TIERS, "G"),
    deep: x.deep === true,
    bestOf: int(x.bestOf, 0, 9, 0),
  };
};
const chatLine = (v) => {
  const x = obj(v) || {};
  const text = str(x.text, CHAT_MAX);
  const id = str(x.id, 24);
  return text && id ? { id, text, from: str(x.from, 32), at: int(x.at, 0, 9e15, 0), me: x.me === true, ...(x.host === true ? { host: true } : {}) } : null;
};
const moment = (v) => {
  const x = obj(v) || {};
  return MOMENTS.includes(x.kind) ? { kind: x.kind, date: day(x.date), n: int(x.n, 0, 1e7, 0), x: str(x.x, 60) } : null;
};
const person = (v) => {
  const x = obj(v) || {};
  return { name: str(x.name, 32), mmr: [0, 1, 2].map((i) => int(arr(x.mmr, 3)[i], 0, 5000, 0)), human: x.human === true, you: x.you === true, host: x.host === true };
};

/** the road as the friend takes it; null when it is not one */
function view(body) {
  const b = obj(body);
  const t = b && obj(b.team);
  if (!b || !t) return null;
  const n = obj(b.next);
  const s = obj(b.six) || {};
  const d = obj(b.deal);
  const u = obj(b.duo) || {};
  return {
    at: int(b.at, 0, 9e15, 0),
    key: str(b.key, 16),
    date: day(b.date),
    season: int(b.season, 0, 999, 0),
    host: str(b.host, 32),
    level: int(b.level, 1, 8, 1),
    team: { name: str(t.name, 40), tag: str(t.tag, 5), club: t.club === true, official: t.official === true, inTeam: t.inTeam !== false, chem: int(t.chem, 0, 100, 0), people: arr(t.people, 7).map(person) },
    next: n ? { id: str(n.id, 80), title: str(n.title, 80), tier: pick(n.tier, TIERS, "G"), mode: int(n.mode, 1, 3, 3), stage: str(n.stage, 40), opp: str(n.opp, 40), oppMmr: int(n.oppMmr, 0, 5000, 0), bestOf: int(n.bestOf, 1, 9, 3), score: [int(arr(n.score, 2)[0], 0, 9, 0), int(arr(n.score, 2)[1], 0, 9, 0)], start: day(n.start), due: n.due === true, last: n.last === true, live: n.live === true, with: n.with === true } : null,
    cups: arr(b.cups, 8)
      .map((v) => {
        const x = obj(v) || {};
        return { id: str(x.id, 80), title: str(x.title, 80), tier: pick(x.tier, TIERS, "G"), mode: int(x.mode, 1, 3, 3), start: day(x.start), prize: int(x.prize, 0, 1e8, 0), entered: x.entered === true, vote: int(x.vote, -1, 1, 0) };
      })
      .filter((x) => x.id),
    six: { rank: pick(s.rank, ["E", "D", "C", "B", "A", "X", "S"], "C"), points: int(s.points, 0, 9999, 1000), w: int(s.w, 0, 9999, 0), l: int(s.l, 0, 9999, 0), left: int(s.left, 0, 20, 0), lobby: s.lobby === true },
    deal: d ? { kind: pick(d.kind, ["invite", "trial", "offer"], "invite"), id: str(d.id, 24), club: str(d.club, 40), until: day(d.until), wins: int(d.wins, 0, 9, 0), step: int(d.step, 0, 9, 0), role: pick(d.role, ["starter", "squad"], "squad"), both: d.both === true, vote: int(d.vote, -1, 1, 0) } : null,
    duo: {
      since: day(u.since), series: int(u.series, 0, 99999, 0), wins: int(u.wins, 0, 99999, 0), losses: int(u.losses, 0, 99999, 0), streak: int(u.streak, -999, 999, 0), top: int(u.top, 0, 999, 0),
      rw: int(u.rw, 0, 99999, 0), rl: int(u.rl, 0, 99999, 0), you: stat(u.you), host: stat(u.host),
    },
    moments: arr(b.moments, 12).map(moment).filter(Boolean),
    recaps: arr(b.recaps, 4).map(recap).filter(Boolean),
    chat: arr(b.chat, 14).map(chatLine).filter(Boolean),
  };
}

/** a body of one of the road messages as we take it; null when it does not fit */
function clean(type, body) {
  const b = obj(body) || {};
  switch (type) {
    case "road:view":
      return view(body);
    case "road:recap":
      return recap(body);
    case "road:chat":
      return chatLine(b);
    case "road:ask":
      return ASKS.includes(b.what) && !PROTO.includes(str(b.id, 80)) ? { what: b.what, id: str(b.id, 80), mode: b.mode == null ? 0 : int(b.mode, 1, 3, 2) } : null;
    case "road:answer":
      return ASKS.includes(b.what) ? { what: b.what, id: str(b.id, 80), mode: int(b.mode, 0, 3, 0), yes: b.yes === true } : null;
    case "road:vote":
      return VOTE.test(str(b.key, 90)) ? { key: str(b.key, 90), yes: b.yes === true } : null;
    case "road:hello":
      return {};
    default:
      return null;
  }
}

/**
 * The hubs' direct link takes one packet per message (link.js MSG_MAX, about 1 KB); a whole road is 2 to 6 KB and would
 * only go over the relays, seconds later. So it is cut into parts for the link: { m: the message's id, i, n, d }.
 */
const PART = 600;
const PARTS_MAX = 60;
function split(type, body) {
  const m = body && body._m;
  const text = Buffer.from(JSON.stringify({ type, body }), "utf8").toString("base64");
  const n = Math.ceil(text.length / PART);
  if (typeof m !== "string" || n < 2 || n > PARTS_MAX) return [];
  return Array.from({ length: n }, (_, i) => ({ m, i, n, d: text.slice(i * PART, (i + 1) * PART) }));
}
/** puts parts together again: add(from, part) gives { type, body } with the last one, else null. A few at a time, for a
 *  short while: what does not get here whole comes over the relays */
function makeJoiner(now = Date.now) {
  const open = new Map();
  return {
    size: () => open.size,
    add(from, part) {
      const p = obj(part) || {};
      if (typeof p.m !== "string" || p.m.length > 24 || !Number.isInteger(p.n) || p.n < 2 || p.n > PARTS_MAX || !Number.isInteger(p.i) || p.i < 0 || p.i >= p.n || typeof p.d !== "string" || p.d.length > PART) return null;
      for (const [k, x] of open) if (now() - x.at > 10000) open.delete(k);
      const key = `${from}:${p.m}:${p.n}`;
      if (!open.has(key) && open.size >= 8) open.delete(open.keys().next().value);
      const x = open.get(key) || { at: now(), got: new Map() };
      open.set(key, x);
      x.got.set(p.i, p.d);
      if (x.got.size < p.n) return null;
      open.delete(key);
      try {
        const v = JSON.parse(Buffer.from(Array.from({ length: p.n }, (_, i) => x.got.get(i)).join(""), "base64").toString("utf8"));
        return /^road:(view|recap)$/.test(v && v.type) && obj(v.body) ? { type: v.type, body: v.body } : null;
      } catch (e) {
        return null;
      }
    },
  };
}

/** what is new for the friend between two views of the same road: codes with a name, the window has the words */
function news(before, after) {
  if (!before || !after || before.key !== after.key) return [];
  const out = [], n = after.next, was = before.next;
  if (after.team.club && !before.team.club) out.push({ kind: "signed", x: after.team.name });
  if (n && n.due && n.with && !n.live && !(was && was.id === n.id && was.due)) out.push({ kind: "due", x: n.title });
  if (after.deal && after.deal.kind !== "trial" && !(before.deal && before.deal.kind === after.deal.kind && before.deal.id === after.deal.id)) out.push({ kind: after.deal.kind, x: after.deal.club });
  if (after.team.inTeam !== before.team.inTeam) out.push({ kind: after.team.inTeam ? "in" : "out", x: after.team.name });
  return out;
}

/** lines of a chat put together: each once, in the order they were written, the newest kept */
function mergeChat(a, b) {
  const by = new Map();
  for (const x of [...(a || []), ...(b || [])]) if (x && x.id) by.set(x.id, { ...(by.get(x.id) || {}), ...x });
  return [...by.values()].sort((x, y) => (x.at || 0) - (y.at || 0)).slice(-CHAT_KEEP);
}

module.exports = { clean, view, split, makeJoiner, news, mergeChat, ASKS, MOMENTS, CHAT_MAX, CHAT_KEEP };
