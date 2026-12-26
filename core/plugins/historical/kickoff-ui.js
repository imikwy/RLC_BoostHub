"use strict";

/**
 * Past seasons in Kick Off (game window): a season to pick on each side's card. The clubs of the picked seasons come
 * from the main part (kickoff.js) as more regions of the game's own screen; here each side is kept to the regions of
 * its season, everything else stays the game's.
 */

module.exports = function activate(ctx) {
  const L = (de, en) => ({ de, en });
  const t = (x, v) => ctx.t(x, v);
  const get = (n) => (ctx.game.has(n) ? ctx.game.get(n) : undefined);
  const NEEDS = ["ko", "koRegions", "koRegion", "koClub", "koOther", "koSetClub", "koStepRegion", "koRandom", "koListHtml", "koCardHtml", "koOptions", "koPlayers", "loadKickoff", "render"];
  if (!NEEDS.every((n) => ctx.game.has(n)) || !window.hub || typeof window.hub.kickoffSetup !== "function") {
    ctx.log.warn("Kick Off has changed: no past seasons in it");
    return;
  }

  const SIDES = ["home", "away"];
  const ko = () => get("ko");
  const regions = () => get("koRegions")();
  /** the season a side plays in: null is today */
  const seasonOf = (side) => (ko() && ko().setup && (get("koRegion")(side) || {}).rlcSeason) || null;
  const seasons = () => ({ home: seasonOf("home"), away: seasonOf("away") });
  const inSeason = (r, key) => (r.rlcSeason || null) === key;
  const placeOf = (id) => {
    const all = regions();
    for (let r = 0; r < all.length; r++) {
      const c = all[r].clubs.findIndex((x) => x.id === id);
      if (c >= 0) return { r, c };
    }
    return null;
  };

  let list = null; // the seasons to pick from: [{ key, label }]
  let again = 0; // a pick made while the last one is loading: the newest counts

  /** region names in the user's language, and the map the game has for its own regions */
  function dress(setup) {
    const names = (window.RLC && RLC.historical && RLC.historical.text.REGION) || {};
    const shapes = new Map(setup.regions.map((r) => [r.id, r.shape]));
    for (const r of setup.regions) {
      if (!r.rlcSeason) continue;
      r.name = names[r.rlcRegion] ? t(names[r.rlcRegion]) : r.name;
      r.shape = shapes.get(r.rlcRegion) || (/^apac/.test(r.rlcRegion) ? shapes.get("apac") : null) || null;
      for (const c of r.clubs) c.regionName = `${r.name} · ${r.rlcLabel}`;
    }
  }

  /**
   * Get the clubs of these seasons and put both sides where they belong: `clubs` names a club id per side; a side
   * without one (its season is new) starts at its season's best club.
   */
  async function apply(want, clubs) {
    const mine = ++again;
    let setup = null;
    try {
      setup = await window.hub.kickoffSetup({ worldId: ko().world, rosterYear: ko().year, rlcSeasons: want });
    } catch (e) {
      ctx.log.warn("the clubs of a past season could not be read:", e);
    }
    if (mine !== again) return; // (a newer pick is on its way)
    if (!setup || !setup.ok) {
      ctx.ui.toast(t(L("Die Clubs dieser Saison konnten nicht geladen werden.", "The clubs of that season could not be loaded.")), "error");
      return get("render")();
    }
    dress(setup);
    const k = ko();
    k.setup = setup;
    const fresh = [];
    for (const side of SIDES) {
      const at = clubs[side] != null ? placeOf(clubs[side]) : null;
      if (at) Object.assign(k.sides[side], at);
      else fresh.push(side);
    }
    for (const side of fresh) {
      const r = regions().findIndex((x) => inSeason(x, want[side] || null));
      const at = { r: Math.max(0, r), c: 0 };
      // (not the club the other side has already; two new sides are set one after the other)
      const other = side === "home" && fresh.length > 1 ? null : get("koClub")(get("koOther")(side));
      if (other && regions()[at.r].clubs[0].id === other.id) at.c = 1;
      get("koSetClub")(side, at.r, at.c);
    }
    get("render")();
  }

  function pick(side, key) {
    const want = { ...seasons(), [side]: key || null };
    const clubs = Object.fromEntries(SIDES.map((s) => [s, s === side ? null : (get("koClub")(s) || {}).id]));
    return apply(want, clubs);
  }

  // ------------------------------------------------------------------ the game's own screen

  const around = (name, fn) => ctx.hooks.around("hub:" + name, fn, { priority: 50 });
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // the season to pick, on each side's card
  around("koCardHtml", (next, side) => {
    const html = next(side);
    if (typeof html !== "string" || !list || !html.endsWith("</section>")) return html;
    const now = seasonOf(side) || "";
    const option = (key, label) => `<option value="${esc(key)}"${key === now ? " selected" : ""}>${esc(label)}</option>`;
    const box = `<label class="ko-pick rlch-ko"><span>${esc(t(L("Saison", "Season")))}</span><select id="ko-season-${side}" class="pre-select" data-focus-key="ko/season-${side}">${option("", t(L("Heute", "Today")))}${list.map((s) => option(s.key, s.label)).join("")}</select></label>`;
    return html.slice(0, -"</section>".length) + box + "</section>";
  });
  document.addEventListener("change", (e) => {
    const m = e.target && /^ko-season-(home|away)$/.exec(e.target.id || "");
    if (m) pick(m[1], e.target.value);
  });

  // the screen opens, or another world or year is picked: the sides keep their past seasons
  around("loadKickoff", async (next, ...args) => {
    const first = !ko() || !ko().setup;
    const had = first ? null : { want: seasons(), clubs: Object.fromEntries(SIDES.map((s) => [s, (get("koClub")(s) || {}).id])) };
    if (!list)
      try {
        list = (await ctx.invoke("seasonNames")) || [];
      } catch (e) {
        ctx.log.warn("the seasons could not be read:", e);
      }
    const r = await next(...args);
    const k = ko();
    if (!k || !k.setup) return r;
    const back = had || (k.setup.prefs || {}).rlcSeasons || null;
    if (!back || !back.want || !SIDES.some((s) => back.want[s])) return r;
    // (a side of today stays where the game just put it: its clubs may be new)
    const clubs = Object.fromEntries(SIDES.map((s) => [s, back.want[s] ? (back.clubs || {})[s] : (get("koClub")(s) || {}).id]));
    await apply(back.want, clubs);
    return r;
  });

  // left and right go through the regions of the side's season
  around("koStepRegion", (next, side, step) => {
    if (!seasons().home && !seasons().away) return next(side, step);
    const all = regions();
    const mine = seasonOf(side);
    const other = get("koClub")(get("koOther")(side));
    const at = all.map((r, i) => i).filter((i) => inSeason(all[i], mine) && all[i].clubs.some((c) => !other || c.id !== other.id));
    if (!at.length) return;
    const now = ko().sides[side];
    const r = at[(at.indexOf(now.r) + step + at.length) % at.length];
    let c = Math.min(now.c, all[r].clubs.length - 1);
    if (other && all[r].clubs[c].id === other.id) c = (c + 1) % all[r].clubs.length;
    get("koSetClub")(side, r, c);
  });
  around("koRandom", (next) => {
    if (!seasons().home && !seasons().away) return next();
    const want = seasons();
    let taken = null;
    for (const side of SIDES) {
      const pool = regions().flatMap((r, ri) => (inSeason(r, want[side]) ? r.clubs.map((c, ci) => ({ r: ri, c: ci, club: c })) : [])).filter((x) => !x.club.anyPlayer && x.club.id !== taken);
      if (!pool.length) continue;
      const x = pool[Math.floor(Math.random() * pool.length)];
      taken = x.club.id;
      get("koSetClub")(side, x.r, x.c);
    }
  });

  // "Choose a club" shows the clubs of the side's season; the places in the list stay the game's
  let only; // the season the club list is drawn for (undefined: not drawing it)
  around("koListHtml", (next, ...args) => {
    const open = get("koOpen");
    if (!open || open.kind !== "team") return next(...args);
    only = seasonOf(open.side);
    try {
      return next(...args);
    } finally {
      only = undefined;
    }
  });
  around("koRegions", (next) => {
    const all = next();
    return only === undefined ? all : all.map((r) => (inSeason(r, only) ? r : { ...r, clubs: [] }));
  });
  // whose player it is, with the season: the same man may be there twice
  let named = null;
  around("koPlayers", (next) => {
    const all = next();
    if (all !== named) {
      named = all;
      for (const r of (ko().setup || {}).regions || []) if (r.rlcSeason) for (const c of r.clubs) for (const p of c.squad) if (all.has(p.id)) all.get(p.id).club = `${c.name} · ${r.rlcLabel}`;
    }
    return all;
  });

  // the match starts with them, and they are there again the next time
  around("koOptions", (next, ...args) => {
    const o = next(...args);
    const want = seasons();
    if (!o || (!want.home && !want.away)) return o;
    return { ...o, rlcSeasons: want, prefs: { ...o.prefs, rlcSeasons: { want, clubs: { home: o.home, away: o.away } } } };
  });
};
