"use strict";

/**
 * Records: the record book of a career, built from the game's own data.
 *
 *   single game   one player in one game: goals, assists, saves, score       (from fixture game lines)
 *   match         biggest win and most goals in one game, biggest comeback in a series
 *   season        a player's season: goals, assists, saves, MVPs           (players[].season, every region)
 *   career        a player's career: goals, assists, saves, MVPs, games, series won
 *   team          longest series win streak, most titles, most RLCS points in a season
 *
 * Sources: state.fixtures + seasonHistory[].fixtures (game lines exist for the own region and the international
 * events), players and seasonHistory[].players, the events' slots and standings of every region, the rankings.
 * 1v1/2v2 and World Cup series do not count, nor do the qualifiers of a recorded RLCS season (the historical plugin
 * marks them: fixture.qualifier, event.qualifier, event.qualifierStage).
 *
 * Pure functions: main.js keeps the book in the save, ui.js can build one from S.career when main is not running.
 */

const TOP = 10;
const TITLE_KINDS = ["worlds", "major", "open"];

const L = (de, en) => ({ de, en });
/** group, label, unit; `stat` = the field in game lines / player stats */
const CATS = [
  { id: "game.goals", group: "game", stat: "goals", label: L("Meiste Tore in einem Spiel", "Most goals in one game"), unit: L("Tore", "goals") },
  { id: "game.assists", group: "game", stat: "assists", label: L("Meiste Vorlagen in einem Spiel", "Most assists in one game"), unit: L("Vorlagen", "assists") },
  { id: "game.saves", group: "game", stat: "saves", label: L("Meiste Paraden in einem Spiel", "Most saves in one game"), unit: L("Paraden", "saves") },
  { id: "game.score", group: "game", stat: "points", label: L("Höchster Score in einem Spiel", "Highest score in one game"), unit: L("Punkte", "points") },
  { id: "match.margin", group: "match", label: L("Höchster Sieg in einem Spiel", "Biggest win in one game"), unit: L("Tore Differenz", "goal margin") },
  { id: "match.total", group: "match", label: L("Torreichstes Spiel", "Highest-scoring game"), unit: L("Tore", "goals") },
  { id: "match.comeback", group: "match", label: L("Grösste Aufholjagd in einer Serie", "Biggest series comeback"), unit: L("Spiele Rückstand", "games down") },
  { id: "season.goals", group: "season", stat: "goals", label: L("Meiste Tore in einer Saison", "Most goals in a season"), unit: L("Tore", "goals") },
  { id: "season.assists", group: "season", stat: "assists", label: L("Meiste Vorlagen in einer Saison", "Most assists in a season"), unit: L("Vorlagen", "assists") },
  { id: "season.saves", group: "season", stat: "saves", label: L("Meiste Paraden in einer Saison", "Most saves in a season"), unit: L("Paraden", "saves") },
  { id: "season.mvps", group: "season", stat: "mvps", label: L("Meiste MVPs in einer Saison", "Most MVPs in a season"), unit: L("MVPs", "MVPs") },
  { id: "career.goals", group: "career", stat: "goals", label: L("Meiste Tore (Karriere)", "Most career goals"), unit: L("Tore", "goals") },
  { id: "career.assists", group: "career", stat: "assists", label: L("Meiste Vorlagen (Karriere)", "Most career assists"), unit: L("Vorlagen", "assists") },
  { id: "career.saves", group: "career", stat: "saves", label: L("Meiste Paraden (Karriere)", "Most career saves"), unit: L("Paraden", "saves") },
  { id: "career.mvps", group: "career", stat: "mvps", label: L("Meiste MVPs (Karriere)", "Most career MVPs"), unit: L("MVPs", "MVPs") },
  { id: "career.games", group: "career", stat: "games", label: L("Meiste Spiele (Karriere)", "Most games played"), unit: L("Spiele", "games") },
  { id: "career.wins", group: "career", stat: "wins", label: L("Meiste gewonnene Serien (Karriere)", "Most series won"), unit: L("Serien", "series") },
  { id: "team.streak", group: "team", label: L("Längste Siegesserie", "Longest winning run"), unit: L("Serien in Folge", "series in a row") },
  { id: "team.titles", group: "team", label: L("Meiste Titel", "Most titles"), unit: L("Titel", "titles") },
  { id: "team.points", group: "team", label: L("Meiste RLCS-Punkte in einer Saison", "Most RLCS points in a season"), unit: L("Punkte", "points") },
];
const GROUPS = [
  { id: "game", label: L("Einzelspiel", "Single game") },
  { id: "match", label: L("Partien", "Matches") },
  { id: "season", label: L("Saison", "Season") },
  { id: "career", label: L("Karriere", "Career") },
  { id: "team", label: L("Teams", "Teams") },
];
const catById = new Map(CATS.map((c) => [c.id, c]));

const num = (x) => Number(x) || 0;
const list = (x) => (Array.isArray(x) ? x : x && typeof x === "object" ? Object.values(x) : []);
const cmp = (a, b) => (String(a || "") < String(b || "") ? -1 : String(a || "") > String(b || "") ? 1 : 0);

/** best first; on a tie whoever got there first stays ahead */
function order(a, b) {
  return b.v - a.v || cmp(a.date, b.date) || num(a.season) - num(b.season) || cmp(a.k, b.k);
}
/** a leaderboard that never holds more than `top` entries */
function push(board, e, top) {
  const n = top || TOP;
  if (board.length >= n && order(e, board[board.length - 1]) > 0) return;
  board.push(e);
  board.sort(order);
  if (board.length > n) board.length = n;
}

// ---------------------------------------------------------------- one season

/** the same shape for the season being played and for a finished one */
function seasons(state) {
  const out = [];
  for (const h of list(state.seasonHistory)) {
    if (!h || h.season == null || h.season === state.season) continue;
    out.push({
      season: h.season,
      current: false,
      start: h.startDate || "",
      userRegion: h.userRegion || state.userRegion,
      teams: list(h.teams).filter((t) => t && !t.duelSide && !t.national),
      players: list(h.players),
      fixtures: list(h.fixtures),
      events: list(h.events).filter((e) => e && !e.mode),
      regionEvents: h.regionEvents || {},
      ranking: h.ranking || {},
      src: h,
    });
  }
  out.sort((a, b) => a.season - b.season);
  const start = list(state.events).map((e) => e && e.startDate).filter(Boolean).sort()[0] || state.startDate || "";
  const regionEvents = {};
  for (const [r, evs] of Object.entries(state.regionEvents || {})) regionEvents[r] = list(evs).filter((e) => e && (!start || !e.startDate || cmp(e.startDate, start) >= 0));
  out.push({
    season: state.season,
    current: true,
    start,
    userRegion: state.userRegion,
    teams: list(state.teams).filter((t) => t && !t.duelSide && !t.national),
    players: list(state.players),
    fixtures: list(state.fixtures),
    events: list(state.events),
    regionEvents,
    ranking: state.ranking || {},
    src: null,
  });
  return out;
}

/** a played 3v3 series between two clubs, with its games */
function usable(f, teams) {
  return f && f.played === true && !f.qualifier && f.wcId == null && f.duelId == null && f.mode == null && Array.isArray(f.games) && f.games.length > 0 && teams.has(f.homeId) && teams.has(f.awayId);
}

function seriesWinner(f) {
  let h = num(f.homeWins);
  let a = num(f.awayWins);
  if (!h && !a) for (const g of f.games || []) num(g.homeGoals) > num(g.awayGoals) ? h++ : num(g.awayGoals) > num(g.homeGoals) ? a++ : 0;
  return h === a ? null : h > a ? f.homeId : f.awayId;
}

/** every 3v3 event of a season (own region, international, other regions) */
function allEvents(s) {
  const out = s.events.slice();
  for (const [r, evs] of Object.entries(s.regionEvents || {})) if (r !== s.userRegion) out.push(...list(evs));
  return out.filter((e) => e && e.kind);
}

/** what one season adds to the book: game, match, season, titles, points and its series in order */
function scanSeason(s, top) {
  const teams = new Map(s.teams.map((t) => [t.id, t]));
  const tname = (id) => (teams.get(id) || {}).name || "?";
  const events = allEvents(s);
  const evName = new Map(events.map((e) => [e.id, e.name || ""]));
  const boards = {};
  for (const c of CATS) boards[c.id] = [];
  let games = 0;

  const fixtures = s.fixtures.filter((f) => usable(f, teams)).sort((a, b) => cmp(a.date, b.date) || num(a.id) - num(b.id));
  for (const f of fixtures) {
    const base = { season: s.season, date: f.date || "", ev: evName.get(f.eventId) || (f.rlcEvent && f.rlcEvent.name) || "" }; // rlcEvent: a cup of the tournaments plugin
    f.games.forEach((g, gi) => {
      games++;
      const hg = num(g.homeGoals);
      const ag = num(g.awayGoals);
      for (const [lines, tid, oid] of [
        [g.homeLines, f.homeId, f.awayId],
        [g.awayLines, f.awayId, f.homeId],
      ]) {
        for (const ln of list(lines)) {
          if (!ln || ln.id == null) continue;
          for (const c of CATS) {
            if (c.group !== "game") continue;
            const v = num(ln[c.stat]);
            if (v > 0) push(boards[c.id], { k: `${f.id}:${gi}:${ln.id}`, v, pid: ln.id, name: ln.name || "", tid, team: tname(tid), oid, opp: tname(oid), ...base }, top);
          }
        }
      }
      if (hg !== ag) {
        const w = hg > ag ? f.homeId : f.awayId;
        const l = w === f.homeId ? f.awayId : f.homeId;
        const e = { tid: w, team: tname(w), oid: l, opp: tname(l), score: `${Math.max(hg, ag)}-${Math.min(hg, ag)}`, ot: !!g.overtime, ...base };
        push(boards["match.margin"], { k: `${f.id}:${gi}`, v: Math.abs(hg - ag), ...e }, top);
        push(boards["match.total"], { k: `${f.id}:${gi}`, v: hg + ag, ...e }, top);
      }
    });
    // comeback: how many games the winner was behind at the worst moment
    const winner = seriesWinner(f);
    if (winner == null) continue;
    let w = 0;
    let l = 0;
    let worst = 0;
    let at = "";
    for (const g of f.games) {
      const hg = num(g.homeGoals);
      const ag = num(g.awayGoals);
      if (hg === ag) continue;
      if ((hg > ag) === (winner === f.homeId)) w++;
      else l++;
      if (l - w > worst) {
        worst = l - w;
        at = `${w}-${l}`;
      }
    }
    if (worst >= 2) {
      const loser = winner === f.homeId ? f.awayId : f.homeId;
      push(boards["match.comeback"], { k: String(f.id), v: worst, tid: winner, team: tname(winner), oid: loser, opp: tname(loser), down: at, score: `${w}-${l}`, ...base }, top);
    }
  }

  // a player's season, every region
  for (const p of s.players) {
    const st = p && p.season;
    if (!st || !num(st.games)) continue;
    const tid = teams.has(p.teamId) ? p.teamId : null;
    for (const c of CATS) {
      if (c.group !== "season") continue;
      const v = num(st[c.stat]);
      if (v > 0) push(boards[c.id], { k: `${p.id}:${s.season}`, v, pid: p.id, name: p.name || "", tid, team: tid != null ? tname(tid) : "", season: s.season, date: "", games: num(st.games), live: s.current }, top);
    }
  }

  // titles: 3v3 Opens, Majors and Worlds of every region
  const titles = [];
  for (const e of events) {
    if (e.stage !== "done" || e.championId == null || !TITLE_KINDS.includes(e.kind) || !teams.has(e.championId)) continue;
    titles.push({ key: `${s.season}:${e.id}`, tid: e.championId, team: tname(e.championId), kind: e.kind, date: e.endDate || e.startDate || "" });
  }

  // RLCS points of the season
  for (const [id, pts] of Object.entries(s.ranking || {})) {
    const tid = Number(id);
    if (!teams.has(tid) || !num(pts)) continue;
    push(boards["team.points"], { k: `${tid}:${s.season}`, v: num(pts), tid, team: tname(tid), season: s.season, date: "", live: s.current }, top);
  }

  // every decided series of every region, in the order it was played (for win streaks)
  const series = [];
  const out = new Set(s.fixtures.filter((f) => f && f.qualifier).map((f) => String(f.id))); // matches that do not count
  events
    .slice()
    .sort((a, b) => cmp(a.startDate, b.startDate) || num(a.id) - num(b.id))
    .forEach((e) => {
      list(e.slots).forEach((sl, i) => {
        if (sl && (e.qualifier || (e.qualifierStage && sl.k === e.qualifierStage))) return void out.add(`${s.season}:${sl.id}`);
        if (!sl || sl.teamA == null || sl.teamB == null || sl.winner == null || !teams.has(sl.teamA) || !teams.has(sl.teamB)) return;
        series.push({ id: `${s.season}:${sl.id}`, date: e.startDate || "", i, a: sl.teamA, b: sl.teamB, winner: sl.winner, an: tname(sl.teamA), bn: tname(sl.teamB), season: s.season, ev: e.name || "" });
      });
    });

  return { season: s.season, boards, games, titles, series, out };
}

// ---------------------------------------------------------------- the whole career

const seasonCache = new WeakMap();

/**
 * Fresh top lists for every record, from what the save holds now.
 * @returns {{ boards: Record<string, any[]>, games: number }}
 */
function compute(state, opts) {
  const top = (opts && opts.top) || TOP;
  const parts = seasons(state).map((s) => {
    if (!s.src) return scanSeason(s, top);
    // a finished season never changes: read it once
    const hit = seasonCache.get(s.src);
    if (hit && hit.top === top) return hit.part;
    const part = scanSeason(s, top);
    seasonCache.set(s.src, { top, part });
    return part;
  });
  const boards = {};
  for (const c of CATS) boards[c.id] = [];
  let games = 0;
  for (const p of parts) {
    games += p.games;
    for (const [id, b] of Object.entries(p.boards)) for (const e of b) push(boards[id], e, top);
  }

  // career: finished seasons (career) + this season
  const teams = new Map(list(state.teams).filter((t) => t && !t.duelSide).map((t) => [t.id, t]));
  for (const p of list(state.players)) {
    if (!p) continue;
    const c = p.career || {};
    const s = p.season || {};
    const played = num(c.games) + num(s.games);
    if (!played) continue;
    const tid = teams.has(p.teamId) ? p.teamId : null;
    for (const cat of CATS) {
      if (cat.group !== "career") continue;
      const v = num(c[cat.stat]) + num(s[cat.stat]);
      if (v > 0) push(boards[cat.id], { k: String(p.id), v, pid: p.id, name: p.name || "", tid, team: tid != null ? teams.get(tid).name : "", retired: !!p.retired, games: played, season: state.season, date: "" }, top);
    }
  }

  // titles, all time
  const byTeam = new Map();
  for (const p of parts) {
    for (const x of p.titles) {
      const r = byTeam.get(x.tid) || { k: String(x.tid), v: 0, tid: x.tid, team: x.team, kinds: {}, date: "", season: p.season };
      r.v++;
      r.team = x.team || r.team;
      r.kinds[x.kind] = (r.kinds[x.kind] || 0) + 1;
      if (!r.date || cmp(x.date, r.date) > 0) r.date = x.date; // the last title: the earlier holder stays ahead on a tie
      byTeam.set(x.tid, r);
    }
  }
  for (const r of byTeam.values()) push(boards["team.titles"], r, top);

  // series win streaks, through the seasons
  const run = new Map();
  const close = (tid, live) => {
    const r = run.get(tid);
    run.delete(tid);
    if (r && r.v >= 3) push(boards["team.streak"], { k: `${tid}:${r.first}`, v: r.v, tid, team: r.team, date: r.from, to: r.to, season: r.season, live: !!live }, top);
  };
  for (const p of parts) {
    for (const x of p.series) {
      for (const [tid, team] of [
        [x.a, x.an],
        [x.b, x.bn],
      ]) {
        if (x.winner === tid) {
          const r = run.get(tid) || { v: 0, first: x.id, from: x.date, season: x.season, team };
          r.v++;
          r.to = x.date;
          r.team = team;
          run.set(tid, r);
        } else close(tid, false);
      }
    }
  }
  for (const tid of [...run.keys()]) close(tid, true);

  return { boards, games, out: new Set(parts.flatMap((p) => [...p.out])) };
}

// ---------------------------------------------------------------- the book kept in the save

function empty() {
  return { books: {}, held: {}, games: 0, built: false, news: [], seq: 1 };
}

/** who stands behind an entry: a player, or a team for team and match records */
function holder(cat, e) {
  if (!e) return null;
  if (cat.group === "team" || cat.group === "match") return "t" + e.tid;
  return e.pid != null ? "p" + e.pid : "t" + e.tid;
}

/** old and fresh entries together (fresh wins: values that grow), best `top` kept */
function merge(old, fresh, top) {
  const m = new Map();
  for (const e of old || []) if (e && e.k != null) m.set(e.k, e);
  for (const e of fresh || []) if (e && e.k != null) m.set(e.k, e);
  return [...m.values()].sort(order).slice(0, top || TOP);
}

/**
 * Bring the book up to date. Returns the records broken now (only when `notify` and the book already existed):
 * a new holder at the top with a higher value, the first time that holder takes this record.
 * @param {any} book   the stored book (changed in place)
 * @param {any} state  the career
 * @param {{ notify?: boolean, top?: number, minGames?: number, userTeamId?: number, userPlayerId?: number }} [opts]
 */
function update(book, state, opts) {
  const o = opts || {};
  const top = o.top || TOP;
  const { boards, games, out } = compute(state, { top });
  // (a book from before they were left out)
  const counts = (c, e) => !out.size || !(c.group === "game" || c.group === "match" ? out.has(String(e.k).split(":")[0]) : c.id === "team.streak" && out.has(String(e.k).slice(String(e.k).indexOf(":") + 1)));
  const first = !book.built;
  const broken = [];
  for (const c of CATS) {
    const old = (book.books[c.id] || []).filter((e) => e && counts(c, e));
    const now = merge(old, boards[c.id], top);
    const held = (book.held[c.id] = book.held[c.id] || []);
    const a = old[0];
    const b = now[0];
    if (a && !held.includes(holder(c, a))) held.push(holder(c, a));
    if (b && first && !held.includes(holder(c, b))) held.push(holder(c, b));
    if (a && b && b.k !== a.k && b.v > a.v) {
      const who = holder(c, b);
      if (!held.includes(who)) {
        held.push(who);
        if (o.notify && !first && games >= (o.minGames || 0)) broken.push({ cat: c.id, now: b, prev: a });
      }
    }
    if (held.length > 40) held.splice(0, held.length - 40);
    book.books[c.id] = now;
  }
  book.games = games;
  book.built = true;
  return broken;
}

/** a news item for a broken record (kept small: the window shows it as a popup) */
function newsItem(book, br, state, ids) {
  const e = br.now;
  const p = br.prev;
  const mine = (e.pid != null && e.pid === ids.userPlayerId) || (e.pid == null && e.tid != null && e.tid === ids.userTeamId);
  const item = {
    id: book.seq++,
    cat: br.cat,
    v: e.v,
    who: e.name || e.team || "?",
    team: e.name ? e.team || "" : "",
    tid: e.tid != null ? e.tid : null,
    pid: e.pid != null ? e.pid : null,
    prevV: p.v,
    prevWho: p.name || p.team || "?",
    prevTeam: p.name ? p.team || "" : "",
    date: state.currentDate || "",
    mine,
    seen: false,
  };
  book.news.push(item);
  if (book.news.length > 20) book.news.splice(0, book.news.length - 20);
  return item;
}

// ---------------------------------------------------------------- the old "records-book" addon

const OLD_IDS = {
  g_goals: "game.goals", g_assists: "game.assists", g_saves: "game.saves", g_points: "game.score",
  m_margin: "match.margin", m_total: "match.total", m_comeback: "match.comeback",
  s_goals: "season.goals", s_assists: "season.assists", s_saves: "season.saves", s_mvps: "season.mvps",
  c_goals: "career.goals", c_assists: "career.assists", c_saves: "career.saves", c_mvps: "career.mvps", c_games: "career.games", c_wins: "career.wins",
};

/**
 * Entries a save kept from the Addon Manager's records-book addon (state.hubPlusData["records-book"]), read only.
 * Team streaks and titles are left out: they are built again from the events.
 */
function importOld(state) {
  const old = state && state.hubPlusData && state.hubPlusData["records-book"];
  const books = old && old.books && typeof old.books === "object" ? old.books : null;
  if (!books) return null;
  const out = {};
  for (const [oldId, id] of Object.entries(OLD_IDS)) {
    const entries = [];
    for (const e of list(books[oldId])) {
      if (!e || e.k == null || !Number.isFinite(Number(e.v))) continue;
      const x = { k: String(e.k), v: Number(e.v), season: e.season != null ? e.season : null, date: e.date || "" };
      if (e.pid != null) x.pid = e.pid;
      if (e.name) x.name = String(e.name);
      if (e.tid != null) x.tid = e.tid;
      if (e.tname) x.team = String(e.tname);
      if (e.oid != null) x.oid = e.oid;
      if (e.oname) x.opp = String(e.oname);
      if (e.ev) x.ev = String(e.ev);
      if (e.games != null) x.games = e.games;
      if (e.retired) x.retired = true;
      if (e.ot) x.ot = true;
      if (id === "match.comeback") {
        const [down, score] = String(e.x || "").split("|");
        if (down) x.down = down;
        if (score) x.score = score;
      } else if (e.x) x.score = String(e.x);
      entries.push(x);
    }
    if (entries.length) out[id] = entries.sort(order).slice(0, TOP);
  }
  return Object.keys(out).length ? out : null;
}

/** the clubs a book names, with what the window needs to draw their crests */
function teamsOf(state, books) {
  const ids = new Set();
  for (const b of Object.values(books || {})) for (const e of b || []) for (const id of [e.tid, e.oid]) if (id != null) ids.add(id);
  const out = {};
  const pools = [list(state.teams)].concat(list(state.seasonHistory).slice().reverse().map((h) => list(h && h.teams)));
  for (const id of ids) {
    for (const pool of pools) {
      const t = pool.find((x) => x && x.id === id && !x.duelSide);
      if (t) {
        out[id] = { id: t.id, name: t.name, abbrev: t.abbrev || "", logo: t.logo || null, region: t.region || null };
        break;
      }
    }
  }
  return out;
}

module.exports = { CATS, GROUPS, TOP, catById, compute, update, merge, empty, newsItem, importOld, teamsOf, holder, scanSeason, seasons };
// in the game window the files of a plugin share its ctx: ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.recordsBook = module.exports;
