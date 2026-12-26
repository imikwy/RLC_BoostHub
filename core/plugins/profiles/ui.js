"use strict";

/**
 * Profiles (game window): the game's windows for a player and a club get their history. The main part answers for one
 * person or club (main.js); until it has, the window is as the game draws it. The menu inside Rocket League reads these
 * windows too and has pages of its own (ingame/ui/p-profile.js), which take their data and words from RLC.profiles.
 */
module.exports = function activate(ctx) {
  const L = (de, en) => ({ de, en });
  const t = (x, v) => ctx.t(x, v);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const FREE = -1;
  const RETIRED = -2;
  /** lines of a list in a window before "Show all" */
  const ROWS = 12;

  // ------------------------------------------------------------------ the data: asked once per day of the career

  const career = () => {
    const s = ctx.game.has("S") ? ctx.game.get("S") : ctx.snapshot && ctx.game.snapshot ? ctx.game.snapshot() : null;
    return (s && s.career) || null;
  };
  const cache = new Map();
  const waiting = new Map();
  let day = "";
  function stamp() {
    const c = career();
    const played = c && Array.isArray(c.fixtures) ? c.fixtures.reduce((n, f) => n + (f && f.played ? 1 : 0), 0) : 0;
    const mates = c && Array.isArray(c.players) ? c.players.reduce((n, p) => n + (p && p.teamId === c.userTeamId ? p.id + 1 : 0), 0) : 0;
    return c ? [c.startDate, c.season, c.currentDate, played, c.userTeamId, mates].join("|") : "";
  }
  function peek(kind, id) {
    const now = stamp();
    if (now !== day) {
      day = now;
      cache.clear();
    }
    return cache.get(kind + id) || null;
  }
  /** @param {"player" | "team"} kind @param {number} id */
  function get(kind, id) {
    const have = peek(kind, id);
    if (have) return Promise.resolve(have);
    const key = kind + id;
    const at = day;
    if (!waiting.has(key + at))
      waiting.set(
        key + at,
        ctx.invoke(kind, { id }).then(
          (d) => (waiting.delete(key + at), d && at === day && cache.set(key, d), d),
          (e) => (waiting.delete(key + at), ctx.log.warn("profile:", e), null)
        )
      );
    return waiting.get(key + at);
  }

  // ------------------------------------------------------------------ words

  const lang = () => (typeof RLC !== "undefined" && RLC.i18n ? RLC.i18n.language : "en");
  function date(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return "";
    try {
      return new Intl.DateTimeFormat(lang() === "de" ? "de-CH" : lang() === "en" ? "en-GB" : lang(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) {
      return iso;
    }
  }
  const WORD = {
    season: L("Saison", "Season"),
    club: L("Club", "Club"),
    ovr: "OVR",
    seasons: L("Saison für Saison", "Season by season"),
    moves: L("Clubs und Wechsel", "Clubs and moves"),
    transfers: L("Zugänge und Abgänge", "Players in and out"),
    honours: L("Titel und Platzierungen", "Titles and placements"),
    event: L("Turnier", "Event"),
    place: L("Platz", "Place"),
    date: L("Datum", "Date"),
    from: L("Von", "From"),
    to: L("Zu", "To"),
    fee: L("Ablöse", "Transfer fee"),
    player: L("Spieler", "Player"),
    world: L("Welt", "World"),
    points: L("Punkte", "Points"),
    titles: L("Titel", "Titles"),
    in: L("Zugang", "New arrival"),
    out: L("Abgang", "Departure"),
    none: L("Bisher kein Wechsel und kein Titel in dieser Karriere.", "No move and no title in this career so far."),
    more: L("Alle zeigen ({n})", "Show all ({n})"),
    ovrNote: L("OVR: das Overall zu Beginn der Saison.", "OVR: the overall as the season began."),
    late: L("Overall und Ablösen werden seit dem {d} festgehalten.", "Overall and fees are written down since {d}."),
  };
  const seasonText = (r) => r.seasonLabel || t(L("S{n}", "S{n}"), { n: r.season });
  const clubText = (id, name) => (id === RETIRED ? t(L("Karriereende", "Retired")) : id === FREE ? t(L("Vereinslos", "Free agent")) : name || "?");
  /** the clubs of a season, short: "VIT → KC" */
  const clubsText = (r) => r.clubs.map((c) => (c.id < 0 ? clubText(c.id) : r.clubs.length > 1 ? c.abbrev || c.name || "?" : c.name || "?")).join(" → ") || "–";
  const feeText = (m) => (m.to < 0 || m.fee == null ? "–" : m.fee > 0 ? ctx.ui.money(m.fee) : t(L("Ablösefrei", "Free")));
  /** a move without a day happened between two seasons, before anything was written down */
  const whenText = (m) => (m.date ? date(m.date) : t(L("vor S{n}", "before S{n}"), { n: m.season }));
  const eventText = (x) => {
    const A = typeof RLC !== "undefined" && RLC.archives;
    return (A && A.evName ? A.evName(x.name) : t({ en: String(x.name || "") })) + (x.who ? ` (${x.who})` : "");
  };
  const KINDS = [
    ["worlds", L("Worlds", "Worlds")],
    ["major", L("Majors", "Majors")],
    ["open", L("Opens", "Opens")],
    ["other", L("Weitere", "Others")],
  ];
  /** [[how many, of what]] of a count of titles */
  const titleList = (n) => KINDS.filter(([k]) => n[k]).map(([k, label]) => [n[k], t(label)]);
  const notes = (d, withOvr) => [withOvr ? t(WORD.ovrNote) : "", d.late ? t(WORD.late, { d: date(d.since) }) : ""].filter(Boolean).join(" ");
  /** may this rating be seen: what you have not scouted stays hidden */
  function seen(id) {
    try {
      const c = career();
      if (c && id === c.userPlayerId) return true;
      const v = ctx.game.has("viewOf") ? ctx.game.get("viewOf")(id) : null;
      return !!(v && v.ratingKnown);
    } catch (e) {
      return false;
    }
  }
  const ovrText = (r, id) => (r.ovr == null ? "–" : seen(id) ? String(r.ovr) : "?");
  const rankText = (r) => (r.world && r.points ? "#" + r.world : "–");

  // ------------------------------------------------------------------ the game's windows

  const cell = (v, cls) => `<td${cls ? ` class="${cls}"` : ""}>${v}</td>`;
  const table = (heads, rows) => `<table class="tbl compact pf-t"><thead><tr>${heads.map(([x, l]) => `<th${l ? ' class="l"' : ""}>${esc(t(x))}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;
  const head = (x) => `<div class="ev-sechead">${esc(t(x))}</div>`;
  const rest = (n, all) => (n > ROWS && !all ? `<div class="pf-more"><button type="button" class="btn ghost" data-pf-more data-focus-key="pf/more">${esc(t(WORD.more, { n }))}</button></div>` : "");
  const some = (list, all) => (all ? list : list.slice(0, ROWS));
  const chips = (n) => {
    const all = titleList(n);
    return all.length ? `<div class="statchips pf-chips">${all.map(([k, label]) => `<div class="chip"><div class="v">${k}</div><div class="k">${esc(label)}</div></div>`).join("")}</div>` : "";
  };
  const honours = (list, withClub, all) =>
    list.length
      ? table(
          [[WORD.season], [WORD.event, 1], ...(withClub ? [[WORD.club]] : []), [WORD.place]],
          some(list, all).map((x) => `<tr${x.title ? ' class="pf-won"' : ""}>${cell(esc(seasonText(x)))}${cell(esc(eventText(x)), "l")}${withClub ? cell(esc(x.club || "–")) : ""}${cell(esc(x.label))}</tr>`)
        ) + rest(list.length, all)
      : "";

  function playerHtml(d, all) {
    const seasons = d.seasons.length
      ? head(WORD.seasons) +
        table(
          [[WORD.season], [WORD.club, 1], [WORD.ovr], [L("Spiele", "Games")], [L("Tore", "Goals")], [L("Vorl.", "Assists")], [L("Paraden", "Saves")], ["MVP"]],
          d.seasons.map((r) => `<tr>${[cell(esc(seasonText(r))), cell(esc(clubsText(r)), "l"), cell(esc(ovrText(r, d.id))), ...["games", "goals", "assists", "saves", "mvps"].map((k) => cell(r.stats[k]))].join("")}</tr>`)
        ) +
        `<p class="pf-note">${esc(notes(d, true))}</p>`
      : "";
    const moves = d.moves.length
      ? head(WORD.moves) +
        table(
          [[WORD.date], [WORD.from], [WORD.to, 1], [WORD.fee]],
          some(d.moves, all).map((m) => `<tr${m.to >= 0 ? ` class="clickrow" data-action="club-detail" data-team="${m.to}"` : ""}>${cell(esc(whenText(m)))}${cell(esc(clubText(m.from, m.fromName)))}${cell(esc(clubText(m.to, m.toName)), "l")}${cell(esc(feeText(m)))}</tr>`)
        ) +
        rest(d.moves.length, all)
      : "";
    const won = d.honours.length ? head(WORD.honours) + chips(d.titles) + honours(d.honours, true, all) : "";
    return seasons + moves + won + (moves || won ? "" : `<p class="pf-note">${esc(t(WORD.none))}</p>`);
  }
  function teamHtml(d, all) {
    const seasons = d.seasons.length
      ? head(WORD.seasons) + table([[WORD.season, 1], [WORD.world], [WORD.points], [WORD.titles]], d.seasons.map((r) => `<tr>${cell(esc(seasonText(r)), "l")}${cell(rankText(r))}${cell(r.points || 0)}${cell(r.titles || "–")}</tr>`))
      : "";
    const won = d.results.length ? head(WORD.honours) + chips(d.titles) + honours(d.results, false, all) : "";
    const moves = d.moves.length
      ? head(WORD.transfers) +
        table(
          [[WORD.date], [WORD.player, 1], [""], [WORD.club], [WORD.fee]],
          some(d.moves, all).map((m) => `<tr${m.here ? ` class="clickrow" data-action="player-detail" data-pid="${m.pid}"` : ""}>${cell(esc(date(m.date)))}${cell(esc(m.name), "l")}${cell(esc(t(m.in ? WORD.in : WORD.out)))}${cell(esc(m.in ? clubText(m.from, m.fromName) : clubText(m.to, m.toName)))}${cell(esc(feeText(m)))}</tr>`)
        ) +
        rest(d.moves.length, all)
      : "";
    const note = notes(d, false);
    return won + seasons + moves + (note ? `<p class="pf-note">${esc(note)}</p>` : "");
  }
  const HTML = { player: playerHtml, team: teamHtml };

  /** the place for it in a window of the game: filled at once when we know, else as soon as the answer is there */
  function box(kind, id) {
    const have = peek(kind, id);
    if (!have) setTimeout(() => get(kind, id).then((d) => d && fill(kind, id, d)), 0);
    return `<div class="pf" data-pf="${kind}${esc(id)}"${have ? "" : " hidden"}>${have ? HTML[kind](have) : ""}</div>`;
  }
  function fill(kind, id, d) {
    for (const el of document.querySelectorAll(`[data-pf="${kind}${id}"]`)) {
      if (el.innerHTML) continue;
      el.innerHTML = HTML[kind](d);
      el.hidden = false;
    }
  }
  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest("[data-pf-more]") : null;
    const el = b && b.closest("[data-pf]");
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const [, kind, id] = /^(player|team)(\d+)$/.exec(el.dataset.pf) || [];
    const d = kind && peek(kind, Number(id));
    if (!d) return;
    el.innerHTML = HTML[kind](d, true);
  }
  document.addEventListener("click", onClick, true);

  function add(point, kind) {
    try {
      ctx.hooks.around(point, (next, x, ...more) => {
        const html = next(x, ...more);
        try {
          if (typeof html !== "string" || !x || !Number.isInteger(x.id) || x.id < 0 || x.national || x.duelSide) return html;
          const at = html.lastIndexOf('<div class="btnrow"');
          return at < 0 ? html : html.slice(0, at) + box(kind, x.id) + html.slice(at);
        } catch (e) {
          ctx.log.warn("profile:", e);
          return html;
        }
      });
    } catch (e) {
      ctx.log.warn(`game window part not found: ${point}`);
    }
  }
  add("hub:playerModalHtml", "player");
  add("hub:clubModalHtml", "team");

  if (typeof RLC !== "undefined") RLC.profiles = { get, peek, WORD, FREE, RETIRED, date, seasonText, clubText, clubsText, feeText, whenText, eventText, titleList, notes, ovrText, rankText };
  return {
    deactivate() {
      document.removeEventListener("click", onClick, true);
      if (typeof RLC !== "undefined") delete RLC.profiles;
    },
  };
};
