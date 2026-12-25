// @ts-check
"use strict";

/**
 * Ranked together: the messages between the host's hub and a friend's hub (pure; sent sealed over channel.js).
 *
 *   host -> friend   party:invite   { mode, host, career, kind }           "come and play with me": kind ranked (a
 *                                                                          ranked queue) or career (the career's matches)
 *   friend -> host   party:answer   { yes }                               join the party (yes) or not
 *   friend -> host   party:leave    {}                                    the friend leaves the party
 *   host -> friend   party:state    { mode, kind, phase, mates, kicked? } the party as the host has it (on every change);
 *                                                                          mates: { name, game, you, host, mmr, tier, div }
 *   friend -> host   party:game     { state, why }                        the friend's Rocket League: off | starting |
 *                                                                          ready | busy | failed (why)
 *   host -> friend   match:join     { match, mode }                       the host's lobby is open: join it now
 *   friend -> host   match:joined   { match, name }                       in the host's match (name: the friend's
 *                                                                          name in Rocket League, for the scoreboard)
 *   host -> friend   match:board    { match, board, logos, people }       the host's scoreboard for the match, so the
 *                                                                          friend's Rocket League draws it too
 *   friend -> host   match:failed   { match, why }                        could not join
 *   host -> friend   match:stage    { match, stage }                      how far the start is (for the friend's screen)
 *   host -> friend   match:prepare  { label }                             a career match together is about to start: open
 *                                                                          Rocket League (a career party does not open it
 *                                                                          when joined; ranked's does)
 *   host -> friend   match:result   { match, kind, won, score, ot, mmr, ... }  the counted result: ranked with the
 *                                                                          friend's MMR in it; career with the series
 *   host -> friend   match:over     { match, why }                        the start was given up (no MMR change)
 *   host -> friend   career:you     see career.js                         the friend's own path in the host's career
 *   friend -> host   party:ready    { state }                             ready | training | match | away (the calendar)
 *   host -> friend   party:wait     { by }                                the host wants to go on: are you done?
 *   friend -> host   train:block    { minutes, touches, ok }              a block of free play for their player
 *   friend -> host   q:enter        { mode, game }                        the friend searches ranked on their own in the
 *                                                                          host's career (the shared queue)
 *   friend -> host   q:leave        {}                                    the friend stops searching
 *   host -> friend   q:match        { match, mode, seconds, diff, bots, view }  nobody of the career found in time:
 *                                                                          the friend's own match, on the friend's PC
 *   friend -> host   q:run          { match, kind, stage, why, won, score, ... }  that match: its steps, its result;
 *                                                                          "join" (the server's lobby is open), "joined"
 *   host -> friend   q:go           { match, stop }                       a joiner: join the server's lobby now
 *   host -> friend   q:peer         { match, pid, name, joined, why }     the server: a joiner is in (or not)
 *   host -> friend   q:state        { phase, mode, view, why }            their search: searching, found into a match
 *                                                                          (the match as their guest screen shows it), over
 *   host -> friend   train:got      { xp, capped, day, cap, rating }      what it gave their player
 *   both ways        you:face       { img }                               this hub's picture (64 px) for the header
 *   both ways        live:state     { on, title, viewers }                our stream on Twitch (creator-hub) or its end
 *   both ways        live:chat      { text }                              a line for the other side's stream chat
 *   both ways        road:*         see road.js                           Road to Pro together
 *
 * The peer is paired and authenticated, yet every body is read through clean(): fixed fields, bounded strings and
 * numbers, nothing else. A message that does not fit is dropped.
 */

const MODES = [2, 3];
/** the sizes a match may have: a party is 2v2 or 3v3, but friends against each other may play 1v1 too */
const MATCH_MODES = [1, 2, 3];
/** what the party is for: a ranked queue, or the career's own matches */
const KINDS = ["ranked", "career"];
const career = require("./career");
const life = require("./career-life");
const road = require("./road");
/** the phases of the host's party, as the friend sees them */
const PHASES = ["idle", "searching", "found", "starting", "playing", "result"];
/** the friend's game, as the host sees it */
// "normal": Rocket League runs, but our plugin does not answer in it (started by hand, with anti-cheat, so BakkesMod
// cannot load; or the plugin is not installed yet): "closed" said the wrong thing (the owner: "his RL is open")
const GAME = ["off", "starting", "ready", "busy", "failed", "normal"];
/** a friend's search in the host's shared queue */
const Q_PHASES = ["idle", "searching", "found", "starting", "playing"];
/** the steps of a match start (host), as both screens show them */
const STAGES = ["game", "lobby", "joining", "bots", "kickoff", "playing"];

const str = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);
const int = (v, lo, hi, d) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
const pick = (v, list, d) => (list.includes(v) ? v : d);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

/** the body of a message as we take it; null when the type is unknown or the body does not fit */
/** a title line without its key: "title id\ttext" (no tabs or line breaks in either part), or null */
function titleLine(x) {
  if (typeof x !== "string") return null;
  const [id, text] = x.split("\t");
  const part = (v, n) => String(v == null ? "" : v).replace(/[\t\r\n]/g, " ").trim().slice(0, n);
  const a = part(id, 80);
  return a ? `${a}\t${part(text, 80)}` : null;
}
/** a whole line: "key\ttitle id\ttext"; the key is plain (letters, digits, @) */
function keyedTitle(x) {
  if (typeof x !== "string") return null;
  const i = x.indexOf("\t");
  if (i <= 0) return null;
  const key = x.slice(0, i).trim();
  if (!/^[@\p{L}\p{N}_ .-]{1,40}$/u.test(key)) return null;
  const rest = titleLine(x.slice(i + 1));
  return rest ? `${key}\t${rest}` : null;
}

/** a title as Rocket League shows it, for our plugin's rows: { key?, text, color, glow, fx } (hex without #), or null */
function titleLook(v, withKey) {
  const x = obj(v);
  if (!x) return null;
  const hex = (c) => (/^#?[0-9A-Fa-f]{6}$/.test(String(c || "")) ? String(c).replace(/^#/, "").toUpperCase() : "");
  const text = String(x.text == null ? "" : x.text).replace(/[\t\r\n\u0000-\u001f]/g, " ").trim().slice(0, 60);
  const key = withKey ? String(x.key == null ? "" : x.key).trim() : "";
  if (!text || (withKey && !/^[@\p{L}\p{N}_ .-]{1,40}$/u.test(key))) return null;
  const out = { text, color: hex(x.color) || "FFFFFF", glow: hex(x.glow), fx: /^[a-z0-9_-]{1,32}$/.test(String(x.fx || "")) ? String(x.fx) : null };
  return withKey ? { key, ...out } : out;
}

/**
 * The other side's own ranked ranks, as their hub tells them in its state: { region, org, modes: { 1|2|3: { mmr, peak,
 * games } } } (only the modes they are placed in), or null when there is nothing to read.
 */
function cleanRanks(v) {
  const x = obj(v);
  if (!x) return null;
  const modes = {};
  for (const m of MATCH_MODES) {
    const r = obj((obj(x.modes) || {})[m]);
    const mmr = r ? int(r.mmr, 0, 5000, null) : null;
    if (mmr != null) modes[m] = { mmr, peak: Math.max(mmr, int(r.peak, 0, 5000, mmr)), games: int(r.games, 0, 1e6, 0) };
  }
  return { region: str(x.region, 4), org: str(x.org, 8), modes };
}

/** a player of the match screen as the host's ranked shows it (what ranked's playerBlock reads), or null */
function viewPlayer(v) {
  const x = obj(v);
  if (!x) return null;
  const num = (y, lo, hi) => (y == null || !Number.isFinite(Number(y)) ? null : int(y, lo, hi, null));
  const pr = obj(x.peakRank);
  const out = {
    kind: pick(x.kind, ["p", "r", "c", "u"], "r"),
    id: num(x.id, 0, 1e9),
    name: str(x.name, 32),
    mmr: num(x.mmr, 0, 5000),
    tier: int(x.tier, -1, 30, -1),
    div: int(x.div, 0, 4, 0),
    peak: num(x.peak, 0, 5000),
    peakRank: pr ? { tier: int(pr.tier, -1, 30, -1), div: int(pr.div, 0, 4, 0) } : null,
    region: str(x.region, 8),
    org: str(x.org, 40) || null,
    age: num(x.age, 0, 99),
    games: num(x.games, 0, 100000),
    trend: num(x.trend, -2000, 2000),
    streak: num(x.streak, -99, 99),
    party: x.party === true,
    rec: Array.isArray(x.rec) && x.rec.length === 2 ? [int(x.rec[0], 0, 99999, 0), int(x.rec[1], 0, 99999, 0)] : null,
    hist: Array.isArray(x.hist) ? x.hist.slice(0, 5).map((h) => (h ? 1 : 0)) : null,
  };
  const cr = obj(x.creator);
  if (cr) out.creator = { followers: int(cr.followers, 0, 1e9, 0) };
  return out;
}
/**
 * The match as the host's ranked shows it, for a friend's guest screen: the teams (me: the host), the stakes, the
 * search's clock (wait: how long it runs, age: how old this view is), the countdown, you: the friend's player id in the
 * host's career (the guest screen puts them on the left). null when there is none.
 */
/**
 * The view packed small for the hubs' direct link (a message there must fit one packet, about 1 KB; the whole view
 * of a 3v3 was 2.6 KB and went over the slow relays only): each player as [kind, id, name, mmr, tier, div, region,
 * peak, peak tier, peak div] (empty ends left off), the rest in short keys. viewOf reads both forms.
 */
const packPlayer = (e) => {
  const x = obj(e) || {};
  const pr = obj(x.peakRank) || {};
  // no org (the guest screen shows "free agent" then): the bytes go to the names
  const a = [String(x.kind || "r").slice(0, 1), x.id == null ? null : x.id, str(x.name, 24), x.mmr == null ? null : x.mmr, x.tier == null ? -1 : x.tier, x.div || 0, str(x.region, 4), x.peak == null ? null : x.peak, pr.tier == null ? null : pr.tier, pr.div == null ? null : pr.div];
  while (a.length > 6 && (a[a.length - 1] == null || a[a.length - 1] === "")) a.pop();
  return a;
};
function packView(v) {
  const x = obj(v);
  if (!x || !x.me) return null;
  const list = (a) => (Array.isArray(a) ? a.slice(0, 3).map(packPlayer) : []);
  return { k: 1, m: x.mode, bn:x.blueName || undefined, on:x.orangeName || undefined, me: packPlayer(x.me), ma: list(x.mates), op: list(x.opps), c: x.chance, w: x.winGain, l: x.lossCost, wt: x.wait, as: x.autoStart, age: x.age, you: x.you == null ? null : x.you };
}
const unpackPlayer = (a) =>
  Array.isArray(a) ? { kind: a[0], id: a[1], name: a[2], mmr: a[3], tier: a[4], div: a[5], region: a[6], peak: a[7], peakRank: a[8] == null ? null : { tier: a[8], div: a[9] }, org: a[10] } : null;
function viewOf(v) {
  let x = obj(v);
  if (!x) return null;
  if (x.k === 1) {
    const many = (a) => (Array.isArray(a) ? a.map(unpackPlayer) : []);
    x = { mode: x.m, blueName:x.bn, orangeName:x.on, me: unpackPlayer(x.me), mates: many(x.ma), opps: many(x.op), chance: x.c, winGain: x.w, lossCost: x.l, wait: x.wt, autoStart: x.as, age: x.age, you: x.you };
  }
  const list = (a) => (Array.isArray(a) ? a.slice(0, 3).map(viewPlayer).filter(Boolean) : []);
  const me = viewPlayer(x.me);
  if (!me) return null;
  return {
    mode: MATCH_MODES.includes(Number(x.mode)) ? Number(x.mode) : 2,
    me,
    ...(x.blueName ? {blueName:str(x.blueName,32)} : {}),
    ...(x.orangeName ? {orangeName:str(x.orangeName,32)} : {}),
    mates: list(x.mates),
    opps: list(x.opps),
    chance: int(x.chance, 0, 100, 50),
    winGain: int(x.winGain, -200, 200, 0),
    lossCost: int(x.lossCost, -200, 200, 0),
    wait: int(x.wait, 0, 120000, 6000),
    autoStart: int(x.autoStart, 0, 60, 0),
    age: int(x.age, 0, 3600000, 0),
    you: x.you == null ? null : int(x.you, 0, 1e9, null),
  };
}

function clean(type, body) {
  const b = obj(body) || {};
  switch (type) {
    case "party:invite": {
      const mode = Number(b.mode);
      if (!MODES.includes(mode)) return null;
      // rejoin: the host invites back a friend of the career party it remembers (the friend takes it at once if it
      // remembers that party too)
      return { mode, host: str(b.host, 32), career: str(b.career, 48), kind: pick(b.kind, KINDS, "ranked"), rejoin: b.rejoin === true, living: b.living === true };
    }
    case "party:answer":
      return { yes: b.yes === true };
    case "party:leave":
      // why: "left" (on purpose: the career party is forgotten) or "restart" (the friend's hub forgot the party)
      return { why: b.why === "restart" ? "restart" : "left" };
    case "party:state": {
      const mode = Number(b.mode);
      // a career party: the host and up to five friends (a 3v3's six people); a ranked party: a team
      const mates = (Array.isArray(b.mates) ? b.mates : []).slice(0, 6).map((m) => {
        const x = obj(m) || {};
        // the mate's rank as the host's career has it (the one truth: every screen shows these numbers)
        const mmr = x.mmr == null ? null : int(x.mmr, 0, 5000, null);
        return { name: str(x.name, 32), game: pick(x.game, GAME, "off"), you: x.you === true, host: x.host === true, mmr, tier: mmr == null ? -1 : int(x.tier, -1, 30, -1), div: mmr == null ? 0 : int(x.div, 0, 4, 0), ready: pick(x.ready, life.READY, "ready") };
      });
      return { mode: MODES.includes(mode) ? mode : 2, kind: pick(b.kind, KINDS, "ranked"), phase: pick(b.phase, PHASES, "idle"), mates, view: viewOf(b.view), kicked: b.kicked === true, closed: b.closed === true };
    }
    case "party:game":
      return { state: pick(b.state, GAME, "off"), why: str(b.why, 40) };
    case "match:join":
      return MATCH_MODES.includes(Number(b.mode))
        ? {
            match: str(b.match, 24),
            mode: Number(b.mode),
            kind: pick(b.kind, KINDS, "ranked"),
            label: str(b.label, 80),
            // the names in the game with the clan tags (clan-tag plugin), not for a career match
            ...(b.playerName && b.kind !== "career"
              ? {
                  playerName: str(b.playerName, 32),
                  clanNames: Array.isArray(b.clanNames) ? b.clanNames.slice(0, 6).map((x) => ({ name: str(x?.name, 32), tagged: str(x?.tagged, 39) })) : [],
                  clanScored: b.clanScored === true,
                  blueName: str(b.blueName, 32),
                  orangeName: str(b.orangeName, 32),
                }
              : {}),
            team: b.team === 1 ? 1 : 0,
          }
        : null;
    case "match:prepare":
      return { label: str(b.label, 80), ...(b.again === true ? { again: true } : {}) };
    case "match:joined":
      // title: the friend's own title line without its key ("title id\ttext"), for the host's titles file
      // look: the same title as Rocket League shows it, with its effect (the others' plugins hold it and animate it)
      return { match: str(b.match, 24), name: str(b.name, 40), title: titleLine(b.title), look: titleLook(b.look, false) };
    case "match:titles": {
      // the host's title lines for the friend's titles file: everybody in the match, keyed by name
      const lines = Array.isArray(b.lines) ? b.lines.slice(0, 16).map(keyedTitle).filter(Boolean) : [];
      // looks: everybody's title as Rocket League shows it, with effects, keyed like the lines
      const looks = Array.isArray(b.looks) ? b.looks.slice(0, 16).map((x) => titleLook(x, true)).filter(Boolean) : [];
      return { match: str(b.match, 24), lines, looks };
    }
    case "match:board": {
      // the host's scoreboard for the match (car-presets board.shareable); the friend's hub checks it once more
      // (board.forFriend) before anything reaches its Rocket League
      const p = obj(b.board);
      if (!p) return null;
      const team = (t) => {
        const x = obj(t);
        if (!x || !str(x.name, 64)) return undefined;
        const out = { name: str(x.name, 64), tag: str(x.tag, 5), color: str(x.color, 7), color2: str(x.color2, 7) };
        if (/^[A-Za-z0-9_-]{1,80}\.png$/.test(String(x.logo || ""))) out.logo = String(x.logo);
        return out;
      };
      const se = obj(p.series);
      const board = {
        design: pick(p.design, ["pro", "minimal", "cyber"], "minimal"),
        match: int(p.match, 0, 1e9, 0),
        blue: team(p.blue),
        orange: team(p.orange),
        series: se ? { game: int(se.game, 1, 15, 1), bestOf: int(se.bestOf, 1, 15, 1), blue: int(se.blue, 0, 15, 0), orange: int(se.orange, 0, 15, 0) } : undefined,
        event: str(p.event, 60),
        round: str(p.round, 60),
      };
      if (!board.blue && !board.orange) return null;
      const logos = (Array.isArray(b.logos) ? b.logos : []).slice(0, 4).map((l) => {
        const x = obj(l) || {};
        return { name: str(x.name, 84), ...(typeof x.rank === "string" ? { rank: str(x.rank, 40) } : { file: str(x.file, 124) }) };
      });
      // everybody with their MMR, for the Tab scoreboard (an older host sends none)
      const people = (Array.isArray(b.people) ? b.people : []).slice(0, 8).map((x) => obj(x)).filter((x) => x && str(x.name, 48)).map((x) => ({ name: str(x.name, 48), show: str(x.show, 64), mmr: int(x.mmr, 0, 9999, 0), i: int(x.i, -1, 21, -1) }));
      return { match: str(b.match, 24), board, logos, people };
    }
    case "q:enter":
      // the friend searches ranked on their own in the host's career (the shared queue): the mode, their game
      return { mode: int(b.mode, 1, 3, 2), game: pick(b.game, GAME, "off") };
    case "q:leave":
      return {};
    case "q:match": {
      // the friend's own match from the host's queue (nobody of the career found in time): played on the friend's PC.
      // bots: what the friend's game needs to make each car (the player as the host's career has them, the club)
      const bots = (Array.isArray(b.bots) ? b.bots : []).slice(0, 5).map((x) => {
        const o = obj(x) || {};
        const player = obj(o.player);
        if (!player || JSON.stringify(player).length > 20000) return null;
        return { team: o.team === 1 ? 1 : 0, seat: int(o.seat, 0, 5, 0), points: Math.max(-60, Math.min(60, Number(o.points) || 0)), isHome: o.isHome === true, player, club: obj(o.club) };
      });
      if (bots.some((x) => !x) || !b.match) return null;
      // friends together without the host: the server ("host": its joiners, each with the link of their own) or a
      // joiner ("join": its link, the server's addresses)
      const hex = (v, n) => (typeof v === "string" && new RegExp(`^[0-9a-f]{${n}}$`).test(v) ? v : null);
      const addrs = (a) => (Array.isArray(a) ? a.slice(0, 8).map((x) => str(x, 64)).filter((x) => /^[\[\]0-9a-fA-F:.]+:\d{1,5}$/.test(x)) : []);
      const d = obj(b.duel);
      let duel = null;
      if (d && d.role === "host") {
        const peers = (Array.isArray(d.peers) ? d.peers : []).slice(0, 5).map((x) => {
          const o = obj(x) || {};
          return hex(o.link, 12) && hex(o.key, 64) ? { pid: int(o.pid, 0, 1e9, 0), name: str(o.name, 32), team: o.team === 1 ? 1 : 0, link: o.link, key: o.key, addrs: addrs(o.addrs) } : null;
        });
        if (!peers.length || peers.some((x) => !x)) return null;
        duel = { role: "host", peers };
      } else if (d && d.role === "join") {
        if (!hex(d.link, 12) || !hex(d.key, 64)) return null;
        duel = { role: "join", link: d.link, key: d.key, team: d.team === 1 ? 1 : 0, server: int(d.server, 0, 1e9, 0), addrs: addrs(d.addrs) };
      }
      return { match: str(b.match, 24), mode: int(b.mode, 1, 3, 2), seconds: int(b.seconds, 60, 1200, 300), diff: obj(b.diff) || {}, bots, view: b.view ? viewOf(b.view) : null, duel };
    }
    case "q:run": {
      // the friend's own match, from their PC: how far it is, why it was not played, or its result
      const line = (l) => {
        const x = obj(l) || {};
        return { name: str(x.name, 32), team: x.team === 1 ? 1 : 0, goals: int(x.goals, 0, 99, 0), assists: int(x.assists, 0, 99, 0), saves: int(x.saves, 0, 99, 0), shots: int(x.shots, 0, 99, 0), score: int(x.score, 0, 9999, 0) };
      };
      const kind = pick(b.kind, ["stage", "failed", "result", "join", "joined"], "failed");
      const out = { match: str(b.match, 24), kind, stage: pick(b.stage, STAGES, "game"), why: str(b.why, 40), name: str(b.name, 32) };
      if (kind === "result") {
        out.won = b.won === true;
        out.score = Array.isArray(b.score) ? [int(b.score[0], 0, 99, 0), int(b.score[1], 0, 99, 0)] : [0, 0];
        out.ot = b.ot === true;
        out.me = b.me ? line(b.me) : null;
        out.bots = (Array.isArray(b.bots) ? b.bots : []).slice(0, 6).map(line);
        // the other friends' lines, by their player in the host's career
        const fr = obj(b.friends) || {};
        out.friends = {};
        for (const k of Object.keys(fr).slice(0, 5)) if (/^\d{1,9}$/.test(k)) out.friends[k] = line(fr[k]);
      }
      return out;
    }
    case "q:go":
      // a joiner: the server's lobby is open, join it now (stop: the match is off)
      return { match: str(b.match, 24), stop: b.stop === true };
    case "q:peer":
      // the server: a joiner is in the match (or could not join)
      return { match: str(b.match, 24), pid: int(b.pid, 0, 1e9, 0), name: str(b.name, 32), joined: b.joined === true, why: str(b.why, 40) };
    case "q:state":
      // the friend's search as the host's queue has it: searching, matched into a match (its view), or over (why)
      return { phase: pick(b.phase, Q_PHASES, "idle"), mode: int(b.mode, 1, 3, 2), view: b.view ? viewOf(b.view) : null, why: str(b.why, 40) };
    case "match:failed":
      return { match: str(b.match, 24), why: str(b.why, 40) };
    case "match:stage":
      return { match: str(b.match, 24), stage: pick(b.stage, STAGES, "game") };
    case "match:over":
      return { match: str(b.match, 24), why: str(b.why, 40) };
    case "match:result": {
      const score = Array.isArray(b.score) ? [int(b.score[0], 0, 99, 0), int(b.score[1], 0, 99, 0)] : [0, 0];
      const mmr = obj(b.mmr);
      const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 6).map((l) => {
        const x = obj(l) || {};
        return { name: str(x.name, 32), team: x.team === 1 ? 1 : 0, you: x.you === true, goals: int(x.goals, 0, 99, 0), assists: int(x.assists, 0, 99, 0), saves: int(x.saves, 0, 99, 0), shots: int(x.shots, 0, 99, 0), score: int(x.score, 0, 9999, 0) };
      });
      return {
        match: str(b.match, 24),
        mode: MATCH_MODES.includes(Number(b.mode)) ? Number(b.mode) : 2,
        won: b.won === true,
        score,
        ot: b.ot === true,
        mmr: mmr ? { before: int(mmr.before, 0, 5000, 0), after: int(mmr.after, 0, 5000, 0), delta: int(mmr.delta, -500, 500, 0), tier: int(mmr.tier, -1, 30, -1), div: int(mmr.div, 0, 4, 0), placed: mmr.placed !== false } : null,
        lines,
        // the match's sides (the host's world): the friend's own save counts the game against them
        teamMmr: int(b.teamMmr, 0, 5000, 0),
        oppMmr: int(b.oppMmr, 0, 5000, 0),
        // a career match: which one (event, opponent, game of the series) and how the series stands after it
        kind: pick(b.kind, KINDS, "ranked"),
        label: str(b.label, 80),
        series: obj(b.series) ? { game: int(b.series.game, 1, 9, 1), us: int(b.series.us, 0, 9, 0), them: int(b.series.them, 0, 9, 0), bestOf: int(b.series.bestOf, 1, 9, 1), over: b.series.over === true } : null,
      };
    }
    case "career:you":
      return career.clean(body);
    case "party:ready":
      return { state: pick(b.state, life.READY, "ready") };
    case "party:wait":
      return { by: str(b.by, 32) };
    case "train:block":
      return { minutes: int(b.minutes, 1, 30, 5), touches: int(b.touches, 0, 5000, 0), ok: b.ok === true };
    case "train:got":
      return { xp: int(b.xp, 0, 10000, 0), capped: b.capped === true, day: int(b.day, 0, 100000, 0), cap: int(b.cap, 0, 100000, 0), rating: int(b.rating, 0, 99, 0), up: int(b.up, 0, 9, 0) };
    case "live:state":
      // the other side's stream (creator-hub): on with its title and viewers, or ended
      return b.on === true ? { on: true, title: str(b.title, 80), viewers: int(b.viewers, 0, 1e7, 0) } : { on: false };
    case "live:lines": {
      // the last lines of the other side's stream chat, for the match we play together
      const lines = (Array.isArray(b.lines) ? b.lines : []).slice(-4).map((/** @type {any} */ x) => ({ id: int(x && x.id, 0, 1e9, 0), name: str(x && x.name, 24), text: str(x && x.text, 120) })).filter((/** @type {any} */ x) => x.text);
      return { title: str(b.title, 80), viewers: int(b.viewers, 0, 1e7, 0), lines };
    }
    case "live:chat": {
      // a line for the other side's stream chat
      const text = str(String(b.text == null ? "" : b.text).replace(/\s+/g, " ").trim(), 120);
      return text ? { text } : null;
    }
    case "you:face": {
      const img = life.cleanFace(b.img);
      return img ? { img } : null;
    }
    default:
      return String(type).startsWith("road:") ? road.clean(type, body) : null;
  }
}

/**
 * The friend's Rocket League from our BakkesMod plugin's status (bm-plugin's status()): ready when the plugin
 * answers in the menu or free play (where a join command can run), or on the end screen of a match that is over
 * (the last co-op match: the next lobby is joined straight from it); in a match that runs it is busy.
 */
function gameState(status, starting, rlOpen) {
  const s = status || {};
  if (s.alive && (s.where === "menu" || s.where === "freeplay")) return "ready";
  if (s.alive && s.over === true && (s.where === "offline-match" || s.where === "online")) return "ready";
  if (s.alive) return "busy";
  if (starting) return "starting";
  return rlOpen ? "normal" : "off";
}

/** "it did not open" holds only until our plugin answers in it: it stayed for good, and the host waited for a game that
 *  was long ready (2026-12-25, a 2v2 cup with a friend) @param {string} state @param {any} status */
const stillFailed = (state, status) => state === "failed" && !(status && status.alive);

module.exports = { clean, cleanRanks, gameState, stillFailed, viewOf, packView, titleLook, MODES, MATCH_MODES, Q_PHASES, KINDS, PHASES, GAME, STAGES };
