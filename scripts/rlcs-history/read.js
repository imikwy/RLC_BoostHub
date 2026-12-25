"use strict";

/**
 * Reads the event pages of the Liquipedia Rocket League wiki for scripts/rlcs-history.js: the dates of an event and its
 * stages, prize money and points by place, line-ups, and the result of every series.
 */

const L = require("../liquipedia-pack");

const RLCS = "Rocket League Championship Series/";
const SEASONS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ key: String(n), label: `Season ${n}`, page: `Season ${n}` })),
  { key: "X", label: "Season X", page: "Season X" },
  { key: "2022", label: "2021/22", page: "2021-22" },
  { key: "2023", label: "2022/23", page: "2022-23" },
  { key: "2024", label: "2024", page: "2024" },
  { key: "2025", label: "2025", page: "2025" },
  { key: "2026", label: "2026", page: "2026" },
  { key: "2027", label: "2027", page: "Club Championship/2027" },
];

const strip = L.stripMarkup;
const num = (x) => Number(((/\d[\d,]*(?:\.\d+)?/.exec(String(x || "")) || [""])[0]).replace(/,/g, "")) || 0;
const nobody = (name) => !name || /^tb[ad]$/i.test(name);

// ------------------------------------------------------------------ the days of an event's stages

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** "December 8th - 10th" / "September 30th - October 2nd" -> [iso, iso]; the year is the event's */
function dateRange(text, start) {
  const found = [...text.matchAll(/(january|february|march|april|may|june|july|august|september|october|november|december)?\s*(\d{1,2})(?:st|nd|rd|th)/gi)];
  if (!found.length || !found[0][1]) return null;
  let month = found[0][1];
  const out = found.slice(0, 2).map((m) => {
    month = m[1] || month;
    const mm = MONTHS.indexOf(month.toLowerCase()) + 1;
    const year = Number(start.slice(0, 4)) + (mm < Number(start.slice(5, 7)) - 6 ? 1 : 0);
    return `${year}-${String(mm).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  });
  return [out[0], out[1] || out[0]];
}
/** the days of the stages an event page lists under "Format", in order */
function stageDays(text, start) {
  const m = /={2,4}\s*Format\s*={2,4}([\s\S]*?)(?=\n={2,4}[^=]|$)/i.exec(text);
  if (!m) return [];
  return m[1]
    .replace(/<!--[\s\S]*?-->|<ref[\s\S]*?<\/ref>|<ref[^>]*\/>|<[^>]+>|'''?/g, "")
    .split("\n")
    .map((l) => /^\*\s*([^*].*)$/.exec(l.trim()))
    .filter((x) => x && !/tiebreaker|crowd/i.test(x[1]))
    .map((x) => dateRange(x[1], start))
    .filter(Boolean);
}

// ------------------------------------------------------------------ prize money, points, places

/** [{ from, to, usd, points, teams: [name] }] of a page's prize pool */
function prizesOf(all) {
  const legacy = all.filter((t) => t.name === "prize pool slot");
  const pool = all.find((t) => t.name === "teamprizepool");
  const slots = legacy.length ? legacy : pool ? all.filter((t) => t.name === "slot" && t.start > pool.start && t.end <= pool.end) : [];
  const out = [];
  let place = 1;
  for (const s of slots) {
    const m = /(\d+)(?:\s*-\s*(\d+))?/.exec(strip(s.params.place || ""));
    const inside = legacy.length ? [] : all.filter((t) => /opponent$/.test(t.name) && t.start > s.start && t.end <= s.end);
    const teams = (legacy.length ? s.positional : inside.map((o) => o.params.template || o.params.team || o.positional[0])).map(strip).filter((x) => !nobody(x));
    const n = num(s.params.count) || (legacy.length ? teams.length : inside.length) || 1;
    const from = m ? Number(m[1]) : place;
    const to = m ? Number(m[2] || m[1]) : place + n - 1;
    place = to + 1;
    out.push({ from, to, usd: Math.round(num(s.params.usdprize)), points: Math.round(num(s.params.points)), teams });
  }
  return out;
}

// ------------------------------------------------------------------ line-ups

/** [{ team, players: [{ name, link, flag }], subs, coach }] of a page, each club once */
function lineupsOf(text) {
  const seen = new Map();
  const row = (p) => ({ name: p.id, link: p.link || null, flag: p.flag || null });
  for (const r of L.parseLineups(text)) {
    // ("MMA_(Saudi_Arabian_Team)": how the wiki tells clubs of one name apart)
    const team = String(r.team || "").replace(/_/g, " ").replace(/\s*\([^)]*team\)$/i, "");
    if (nobody(team) || seen.has(team.toLowerCase())) continue;
    seen.set(team.toLowerCase(), { team, players: r.players.slice(0, 3).map(row), subs: r.substitutes.slice(0, 2).map(row), coach: r.coach ? r.coach.id : null });
  }
  return [...seen.values()].filter((t) => t.players.length === 3);
}

// ------------------------------------------------------------------ results

const opponent = (v) => {
  const t = L.findTemplates(v || "").find((x) => /opponent$/.test(x.name));
  return t ? { name: strip(t.params.template || t.params.team || t.positional[0] || ""), score: t.params.score } : null;
};
/** every series among these templates: [{ a, b, w: 0 | 1, s: [games, games] }], clubs named as the page does */
function seriesOf(all) {
  const out = [];
  for (const t of all) {
    if (t.name === "match") {
      const a = opponent(t.params.opponent1);
      const b = opponent(t.params.opponent2);
      if (!a || !b || nobody(a.name) || nobody(b.name)) continue;
      const s = [a.score, b.score].map((x) => (/^\d+$/.test(String(x || "").trim()) ? Number(x) : null));
      const w = s[0] != null && s[1] != null && s[0] !== s[1] ? (s[0] > s[1] ? 0 : 1) : /^[12]$/.test(t.params.winner || "") ? Number(t.params.winner) - 1 : null;
      if (w != null) out.push({ a: a.name, b: b.name, w, s: [s[0] || 0, s[1] || 0] });
    } else if (t.name === "detailedcrosstable") {
      for (let i = 1; i <= 10; i++)
        for (let j = i + 1; j <= 10; j++) {
          const x = Number(t.params[`team${i}vsteam${j}result`]) || 0;
          const y = Number(t.params[`team${i}vsteam${j}resultvs`]) || 0;
          const a = strip(t.params[`team${i}`] || "");
          const b = strip(t.params[`team${j}`] || "");
          if (a && b && x !== y) out.push({ a, b, w: x > y ? 0 : 1, s: [x, y] });
        }
    }
  }
  return out;
}
/** who won the last bracket of a page: the winner of its last round */
function bracketWinner(all) {
  const br = all.filter((t) => t.name === "bracket").pop();
  if (!br) return null;
  const rows = Object.entries(br.params)
    .map(([k, v]) => ({ at: /^r(\d+)m(\d+)$/i.exec(k), v }))
    .filter((x) => x.at)
    .map(({ at, v }) => ({ r: Number(at[1]), m: Number(at[2]), s: seriesOf(L.findTemplates(v))[0] }))
    .filter((x) => x.s)
    .sort((x, y) => y.r - x.r || x.m - y.m);
  return rows.length ? (rows[0].s.w ? rows[0].s.b : rows[0].s.a) : null;
}

/** an event page -> its record, null when the page is none */
function parseEvent(title, text) {
  const all = L.findTemplates(text);
  const box = all.find((t) => /^infobox (league|tournament)$/.test(t.name));
  if (!box) return null;
  const end = L.parseDate(box.params.edate) || L.parseDate(box.params.date);
  const start = L.parseDate(box.params.sdate) || end;
  if (!end) return null;
  return {
    title,
    start,
    end,
    usd: num(box.params.prizepoolusd),
    lan: /offline/i.test(box.params.type || ""),
    city: strip(box.params.city || ""),
    days: stageDays(text, start),
    prizes: prizesOf(all),
    lineups: lineupsOf(text),
    series: seriesOf(all),
    winner: bracketWinner(all),
  };
}

module.exports = { SEASONS, RLCS, dateRange, stageDays, prizesOf, lineupsOf, seriesOf, bracketWinner, parseEvent };
