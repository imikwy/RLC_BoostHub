// @ts-check
"use strict";

/**
 * The month calendar of the home screen (pure: no game, no DOM; tested in test/career-ui-calendar.test.js).
 *
 * The game draws one short code per day ("O4") over a line, and a "⇆" on every day of a transfer window. This draws
 * the month as weeks with the events as bars across their days, each with its name, in lanes when two run at once:
 *   rlcs-top   Majors, Worlds, LCQ, Kick-Off, Club Finale: solid gold
 *   rlcs       Opens, the 1v1/2v2 Opens, Club Open, Club League match days: soft gold
 *   intl       international events of other organizers (EWC, World Cup, invitationals): gold outline
 *   special    events with other rosters or rules (Captains Draft, All-Star Weekend, a clash of two regions): white
 *   region     cups and LANs of the user's region: neutral
 *   own        the user's own tournaments: light outline
 *   free       the free weeks the season leaves for the user's own tournament: dashed
 * The transfer window is a thin line at the top of its days, the user's match days show the opponent's crest, today
 * has the gold ring. A legend under the month names every kind that is on it, and the next event.
 *
 * ui.js reads the game's data (events, fixtures, windows, notes, the plugins' entries) into `input`; monthModel()
 * makes the weeks, html() the markup (the game's own .cal-head, so its month buttons work as before).
 */

const LANES = 2;
const TIERS = ["rlcs-top", "rlcs", "intl", "special", "region", "own", "free"];
const ISO = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const addDays = (d, n) => {
  const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd) + n * 86400000).toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** the tier of an event of the game or a plugin */
function tierOf(e) {
  if (!e) return "region";
  if (e.tier && TIERS.includes(e.tier)) return e.tier === "rlcs" && isTop(e) ? "rlcs-top" : e.tier;
  if (e.kind === "lcq" && e.key && e.type !== "lcq") return "rlcs"; // a qualifier of a recorded season
  if (["major", "worlds", "lcq"].includes(e.kind)) return "rlcs-top";
  if (e.kind === "open") return "rlcs";
  if (e.kind === "worldcup") return "intl";
  // a plugin's event without a tier (the EWC): international; the game's 1v1/2v2: RLCS
  if (e.kind === "duel") return e.owner ? "intl" : isTop(e) ? "rlcs-top" : "rlcs";
  return "region";
}
function isTop(e) {
  const n = String(e.short || e.name || "");
  return /Kick-Off|Finale|Major|World|LCQ/i.test(n) && !/Open|League/i.test(n);
}

/** a short readable label: the name without the year and the "RLCS " in front when the bar is short */
function labelOf(e, span) {
  const name = String(e.short || e.name || "").replace(/\s+20\d\d$/, "");
  if (span >= 3) return String(e.name || name).replace(/\s+20\d\d$/, "");
  return name.replace(/^RLCS\s+/, "");
}

/**
 * input: {
 *   year, month (0-11), today (ISO),
 *   events: [{ id, name, short?, tier?, kind?, startDate, endDate, matchDays?, mine?, stage? }],
 *   free: [{ startDate, endDate }],
 *   matches: { [iso]: { opp: [{ name, html }], played } }   the user's fixtures
 *   windows: { [iso]: title }                                 transfer window days
 *   notes: { [iso]: text }
 *   lanes?: bars a week holds at most (2: the card, 3: the big calendar); the rest is "+n"
 * }
 * Returns { year, month, weeks: [{ days: [...7], bars: [...], more: [...7] }], tiers: [tier on the month], next }.
 */
function monthModel(input) {
  const y = input.year;
  const m = input.month;
  const first = new Date(Date.UTC(y, m, 1));
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const start = addDays(ISO(y, m, 1), -lead);
  const weeksN = Math.ceil((lead + len) / 7);
  const monthFrom = ISO(y, m, 1);
  const monthTo = ISO(y, m, len);
  // every event as day spans: a league only on its match days
  const spans = [];
  for (const e of input.events || []) {
    if (!e || !e.startDate) continue;
    const tier = tierOf(e);
    if (Array.isArray(e.matchDays) && e.matchDays.length) for (const d of e.matchDays) spans.push({ e, tier, from: d, to: d });
    else spans.push({ e, tier, from: e.startDate, to: e.endDate || e.startDate });
  }
  for (const f of input.free || []) if (f && f.startDate) spans.push({ e: { id: `free:${f.startDate}`, name: "", free: true }, tier: "free", from: f.startDate, to: f.endDate || f.startDate });
  const order = (a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || daysBetween(b.from, b.to) - daysBetween(a.from, a.to);
  const tiers = new Set();
  const weeks = [];
  for (let w = 0; w < weeksN; w++) {
    const wFrom = addDays(start, w * 7);
    const wTo = addDays(wFrom, 6);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const iso = addDays(wFrom, i);
      const out = iso < monthFrom || iso > monthTo;
      days.push({
        iso,
        n: Number(iso.slice(8, 10)),
        out,
        today: iso === input.today,
        past: !!input.today && iso < input.today,
        weekend: i >= 5,
        window: !out && input.windows ? input.windows[iso] || null : null,
        note: !out && input.notes ? input.notes[iso] || null : null,
        match: !out && input.matches ? input.matches[iso] || null : null,
      });
    }
    // the bars of this week, clipped to the month's own days
    const segs = spans
      .map((s) => {
        const from = [s.from, wFrom, monthFrom].sort()[2];
        const to = [s.to, wTo, monthTo].sort()[0];
        return from <= to ? Object.assign({}, s, { a: daysBetween(wFrom, from), b: daysBetween(wFrom, to), contL: s.from < from, contR: s.to > to }) : null;
      })
      .filter(Boolean)
      .sort(order);
    const lanes = [];
    const bars = [];
    const more = [0, 0, 0, 0, 0, 0, 0];
    for (const s of segs) {
      // a lane holds a flag per day of the week
      let lane = -1;
      for (let l = 0; l < lanes.length; l++) if (!lanes[l].slice(s.a, s.b + 1).some(Boolean)) {
        lane = l;
        break;
      }
      if (lane < 0 && lanes.length < (Number(input.lanes) || LANES)) {
        lanes.push([false, false, false, false, false, false, false]);
        lane = lanes.length - 1;
      }
      if (lane < 0) {
        for (let i = s.a; i <= s.b; i++) more[i]++;
        continue;
      }
      for (let i = s.a; i <= s.b; i++) lanes[lane][i] = true;
      const span = s.b - s.a + 1;
      tiers.add(s.tier);
      bars.push({ id: s.e.id, tier: s.tier, col: s.a + 1, span, lane: lane + 1, label: s.tier === "free" ? "" : labelOf(s.e, span), title: s.e.name || "", contL: s.contL, contR: s.contR, mine: !!s.e.mine, stage: s.e.stage || null });
    }
    weeks.push({ days, bars, more });
  }
  if (weeks.some((w) => w.days.some((d) => d.window))) tiers.add("window");
  if (weeks.some((w) => w.days.some((d) => d.match))) tiers.add("match");
  return { year: y, month: m, weeks, tiers: [...tiers], next: nextEvent(input) };
}

/** the next event from today (running or coming; the free weeks are not events) */
function nextEvent(input) {
  const today = input.today;
  if (!today) return null;
  let best = null;
  for (const e of input.events || []) {
    if (!e || !e.startDate || e.free) continue;
    const days = Array.isArray(e.matchDays) && e.matchDays.length ? e.matchDays : null;
    const from = days ? days.find((d) => d >= today) : e.startDate;
    const to = days ? from : e.endDate || e.startDate;
    if (!from || to < today) continue;
    const at = from < today ? today : from;
    if (!best || at < best.at || (at === best.at && TIERS.indexOf(tierOf(e)) < TIERS.indexOf(best.tier))) best = { at, name: String(e.name || "").replace(/\s+20\d\d$/, ""), tier: tierOf(e), running: from <= today, startsToday: from === today, inDays: Math.max(0, daysBetween(today, at)) };
  }
  return best;
}

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * The card's markup. txt: { title, month (e.g. "March 2026"), dows: [7 short day names, Monday first],
 * legend: { tier: text }, next: (model.next) -> text, free: text on a free week's bar, window: tooltip }
 */
function html(model, txt) {
  let grid = `<div class="rlc-cal-dows">${txt.dows.map((d) => `<span>${esc(d)}</span>`).join("")}</div><div class="rlc-cal-weeks" style="--weeks:${model.weeks.length}">`;
  model.weeks.forEach((w, wi) => {
    let cells = "";
    w.days.forEach((d, i) => {
      const cls = ["rlc-cal-day", d.out && "out", d.today && "today", d.past && "past", d.weekend && "weekend", d.window && "win", d.match && (d.match.played ? "played" : "match"), d.note && "note"].filter(Boolean).join(" ");
      const title = [d.note, d.window].filter(Boolean).join(" · ");
      // the opponent's crest; a dot while the opponent is not drawn yet
      const crest = !d.match ? "" : d.match.opp && d.match.opp.length ? `<span class="rlc-cal-vs" title="${esc(d.match.opp.map((o) => o.name).join(", "))}">${d.match.opp.slice(0, 1).map((o) => o.html || "").join("")}</span>` : '<span class="rlc-cal-vs tbd"></span>';
      const more = w.more[i] ? `<span class="rlc-cal-more">+${w.more[i]}</span>` : "";
      cells += `<div class="${cls}" style="grid-column:${i + 1}"${title ? ` title="${esc(title)}"` : ""}>${d.out ? "" : `<span class="rlc-cal-n">${d.n}</span>${crest}${more}`}</div>`;
    });
    const bars = w.bars
      .map((b) => {
        const cls = ["rlc-cal-bar", `t-${b.tier}`, b.contL && "cont-l", b.contR && "cont-r", b.mine && "mine", b.stage === "planned" && "planned"].filter(Boolean).join(" ");
        // one day is narrow: no cut-off name on the last day of an event the week above has named, no number behind it
        const label = b.tier === "free" ? (b.span >= 3 ? txt.free : "") : b.span > 1 ? b.label : b.contL && wi > 0 ? "" : b.label.replace(/ #\d+$/, "");
        const title = b.tier === "free" ? txt.freeTitle || txt.free : b.title;
        return `<div class="${cls}" style="grid-column:${b.col} / span ${b.span};grid-row:${b.lane + 1}" title="${esc(title)}"><span>${esc(label)}</span></div>`;
      })
      .join("");
    grid += `<div class="rlc-cal-week">${cells}${bars}</div>`;
  });
  grid += "</div>";
  const order = ["rlcs-top", "rlcs", "intl", "special", "region", "own", "free", "window", "match"];
  const legend = order
    .filter((k) => model.tiers.includes(k) && txt.legend[k])
    .map((k) => `<span class="rlc-cal-key k-${k}"><i></i>${esc(txt.legend[k])}</span>`)
    .join("");
  return `<div class="rlc-cal">${grid}<div class="rlc-cal-foot"><div class="rlc-cal-legend">${legend}</div></div></div>`;
}

/** the next event for the card's head: "Next: <b>Spring Clash</b> · in 4 days" (txt.next gives the words) */
function nextHtml(model, txt) {
  if (!model.next || !txt.next) return "";
  const parts = txt.next(model.next);
  return `<span class="rlc-cal-next">${esc(parts.lead)}<b>${esc(model.next.name)}</b>${esc(parts.tail)}</span>`;
}

/**
 * The big calendar (the game's "Select event" window): the same month as the card, larger, and every day keeps what
 * the game's own cell does (open the day, pick its event, the sim target), so its clicks work as before.
 * txt: as html(), plus selected (the game's event id open on the right).
 * cell(day) -> { cls: [], attrs: "" } the game's classes and data-action for a day of the month.
 * A bar of one of the game's events picks it like its days do.
 */
function bigHtml(model, txt, cell) {
  let grid = `<div class="rlc-calbig-dows">${txt.dows.map((d) => `<span>${esc(d)}</span>`).join("")}</div><div class="rlc-calbig-weeks" style="--weeks:${model.weeks.length}">`;
  for (const w of model.weeks) {
    let cells = "";
    w.days.forEach((d, i) => {
      if (d.out) {
        cells += `<div class="rlc-calbig-day out" style="grid-column:${i + 1}"></div>`;
        return;
      }
      const c = (cell && cell(d)) || { cls: [], attrs: "" };
      const cls = ["rlc-calbig-day", d.today && "today", d.past && "past", d.weekend && "weekend", d.window && "win", d.match && (d.match.played ? "played" : "match"), d.note && "note", ...(c.cls || [])].filter(Boolean).join(" ");
      const title = [d.note, d.window].filter(Boolean).join(" · ");
      const crest = !d.match ? "" : d.match.opp && d.match.opp.length ? `<span class="rlc-calbig-vs" title="${esc(d.match.opp.map((o) => o.name).join(", "))}">${d.match.opp.slice(0, 1).map((o) => o.html || "").join("")}<em>${esc(d.match.opp[0].name)}</em></span>` : '<span class="rlc-calbig-vs tbd"></span>';
      const more = w.more[i] ? `<span class="rlc-calbig-more">+${w.more[i]}</span>` : "";
      const note = d.note ? `<span class="rlc-calbig-note">${esc(d.note)}</span>` : "";
      cells += `<div class="${cls}" style="grid-column:${i + 1}"${c.attrs || ""}${title ? ` title="${esc(title)}"` : ""}><span class="rlc-calbig-n">${d.n}</span>${crest}${note}${more}</div>`;
    });
    const bars = w.bars
      .map((b) => {
        const gameId = typeof b.id === "string" && /^g\d+$/.test(b.id) ? b.id.slice(1) : null;
        const on = gameId != null && String(txt.selected) === gameId;
        const cls = ["rlc-calbig-bar", `t-${b.tier}`, b.contL && "cont-l", b.contR && "cont-r", b.mine && "mine", b.stage === "planned" && "planned", on && "on"].filter(Boolean).join(" ");
        const label = b.tier === "free" ? (b.span >= 2 ? txt.free : "") : b.label;
        const title = b.tier === "free" ? txt.freeTitle || txt.free : b.title;
        const day = w.days[b.col - 1] ? w.days[b.col - 1].iso : "";
        const act = gameId != null ? ` data-action="cal-event" data-eid="${esc(gameId)}" data-day="${esc(day)}" role="button" tabindex="0"` : "";
        return `<div class="${cls}" style="grid-column:${b.col} / span ${b.span};grid-row:${b.lane + 1}" title="${esc(title)}"${act}><span>${esc(label)}</span></div>`;
      })
      .join("");
    grid += `<div class="rlc-calbig-week">${cells}${bars}</div>`;
  }
  grid += "</div>";
  const order = ["rlcs-top", "rlcs", "intl", "special", "region", "own", "free", "window", "match"];
  const legend = order
    .filter((k) => model.tiers.includes(k) && txt.legend[k])
    .map((k) => `<span class="rlc-cal-key k-${k}"><i></i>${esc(txt.legend[k])}</span>`)
    .join("");
  return `<div class="rlc-calbig">${grid}<div class="rlc-calbig-foot"><div class="rlc-cal-legend">${legend}</div>${nextHtml(model, txt)}</div></div>`;
}

module.exports = { LANES, TIERS, tierOf, labelOf, monthModel, nextEvent, html, nextHtml, bigHtml, addDays };
// in the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.careerCalendar = module.exports;
