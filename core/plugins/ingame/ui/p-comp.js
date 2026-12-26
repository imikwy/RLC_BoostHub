"use strict";

/**
 * Competition: the season (events, calendar, matches, standings, World Cup, history), tournaments, the Esports World
 * Cup, the ranked leaderboards, and what stands under and before your name (titles, clan tag).
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, g, safe, text } = ig;

  // ------------------------------------------------------------------ small helpers

  const S = () => ctx.game.snapshot() || {};
  const C = () => ig.career() || {};
  const call = (name, ...a) => safe(() => g(name)(...a), null);
  const tl = (en, vars) => safe(() => g("tl")(en, vars), en);
  const isDe = () => t(L("1", "0")) === "1";
  const place = (n) => (n == null ? "–" : isDe() ? `${n}.` : safe(() => g("ordinal")(n), `${n}.`));
  const span = (from, to) => (to > from ? `${place(from)}–${place(to)}` : place(from));
  const day = (iso) => (iso ? safe(() => g("fmtDateShort")(iso), iso) : "–");
  const days = (a, b) => (!b || a === b ? day(a) : `${day(a)} – ${day(b)}`);
  const cash = (n) => ctx.ui.money(Math.round(n || 0));
  const signed = (n) => (n >= 0 ? "+" : "−") + cash(Math.abs(n));
  const nf = (n) => Math.round(Number(n) || 0).toLocaleString(t(L("de-CH", "en-US")));
  const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const me = () => C().userTeamId;
  const player = () => C().mode === "player";
  const club = (id) => (id == null ? {} : ig.team(C(), id));
  /** a club's crest, a nation's flag */
  const mark = (x) => {
    const flag = x && x.national && (S().flags || {})[x.nation];
    return ig.crest(flag ? "flags/" + encodeURI(flag) : ig.logo(x), x && x.name);
  };
  const nameOf = (x) => (x && x.national ? safe(() => g("nationText")(x.nation), x.name) : (x && x.name) || "?");
  const cup = (kind) => ctx.ui.picture(`misc/trophy-${kind}.png`, {});
  const tag = (x, cls) => h("span", { class: ["c-tag", cls] }, text(x));
  const ask = (title, body, yes, kind) => ctx.ui.choice({ title, text: body, options: [{ label: yes, value: 1, kind: kind || "primary" }, { label: L("Abbrechen", "Cancel"), value: 0 }] });
  const btns = (...b) => h("div", { class: "c-btns" }, b.flat().filter(Boolean));
  const showClub = (id) => id != null && id >= 0 && ig.act({ action: "club-detail", team: id });

  /** the panel on the right gets the selection (a press on a row whose buttons stand there) */
  const toRight = () => {
    const b = ig.$("#ig .ig-screen:not(.out) .g-right button:not(:disabled):not(.rlc-no-focus)");
    if (b) ctx.focus.mark(b, true);
    return !!b;
  };
  const keyed = (key) => key && [...ig.$$("#ig .ig-screen:not(.out) [data-focus-key]")].find((b) => b.dataset.focusKey === key);

  /**
   * ig.own with pages inside pages that have parts of their own: page.open({ title, parts, view, action, hints }).
   * Back returns to the part and to the row it was opened from.
   */
  const own = (id, def) => {
    const stack = [];
    const val = (x, ...a) => (typeof x === "function" ? x(...a) : x);
    const top = () => stack[stack.length - 1];
    const from = (k) => (...a) => (top() ? (top().x[k] == null ? null : val(top().x[k], ...a)) : val(def[k], ...a));
    // the selection starts at the screen's own start, also when the data came after the screen
    let fresh = false;
    const toStart = () => setTimeout(() => {
      const b = !ctx.input.pointer && ig.$("#ig .ig-screen:not(.out) [data-focus-default]");
      if (b && ig.state.front === "tab/" + id) ctx.focus.mark(b, true, true);
    }, 0);
    const page = ig.own(id, {
      ...def,
      // asked right before the page is shown: coming from the menu it starts at its beginning,
      // coming back from a club, a player or a match it stays where it was
      when: () => {
        const ok = def.when ? def.when() : !!ig.career();
        if (ok && stack.length && String(ig.state.front || "").startsWith("home/")) page.home();
        // fresh data every time it is opened
        if (ok && ig.state.front !== "tab/" + id) {
          page.at = 0;
          fresh = true;
        }
        return ok;
      },
      parts: (v) => from("parts")(v) || [],
      view: (v, part, p) => {
        if (fresh) toStart();
        fresh = false;
        return top() ? top().x.view(v, part, p) : def.view(v, part, p);
      },
      action: (a, p) => !!from("action")(a, p),
      hints: (v, part) => from("hints")(v, part) || [],
      sub: (v, part) => (top() ? "" : val(def.sub, v, part)),
    });
    Object.defineProperty(page, "sub", {
      get: () => (top() ? top().x : null),
      set(x) {
        if (x) {
          const c = ctx.focus.current;
          stack.push({ x, part: page.part, key: c && c.dataset ? c.dataset.focusKey : null });
          page.part = x.part || "";
          return;
        }
        const was = stack.pop();
        if (!was) return;
        page.part = was.part;
        setTimeout(() => {
          const b = !ctx.input.pointer && keyed(was.key);
          if (b) ctx.focus.mark(b, true);
        }, 60);
      },
    });
    page.go = (part) => {
      if (part === page.part) return;
      page.part = part;
      ctx.focus.unmark();
      page.draw();
      toStart();
    };
    page.home = () => {
      while (stack.length) page.part = stack.pop().part;
    };
    return page;
  };

  /**
   * Asks for a line of text; with a controller the letters stand below it.
   * @param {{ title: any, text?: any, value?: string, max?: number, chars?: string, upper?: boolean, area?: boolean, hold?: string, ok?: any }} o
   * @returns {Promise<string|null>}
   */
  const write = (o) =>
    new Promise((done) => {
      const input = h(o.area ? "textarea" : "input", { class: ["ig-in", o.area && "c-area"], maxlength: o.max || 60, placeholder: text(o.hold || ""), spellcheck: "false" });
      input.value = o.value || "";
      const clean = () => {
        if (o.upper) input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      };
      input.addEventListener("input", clean);
      const type = (c) => {
        if (c === "←") input.value = input.value.slice(0, -1);
        else if (input.value.length < (o.max || 60)) input.value += c;
        clean();
      };
      let low = false;
      const pad = h("div", { class: "c-keys" });
      const letters = () => {
        const list = [...("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" + (o.upper ? "" : ".-!?&'"))];
        pad.replaceChildren(
          ...list.map((c) => h("button", { "data-focus-key": "comp/key/" + c, onclick: () => type(low ? c.toLowerCase() : c) }, low ? c.toLowerCase() : c)),
          ...(o.upper ? [] : [h("button", { "data-focus-key": "comp/key/case", onclick: () => ((low = !low), letters(), keepKey("comp/key/case")) }, low ? "ABC" : "abc"), h("button", { class: "w", "data-focus-key": "comp/key/space", onclick: () => type(" ") }, t(L("Leer", "Space")))]),
          h("button", { class: "w", "data-focus-key": "comp/key/del", onclick: () => type("←") }, t(L("Löschen", "Delete")))
        );
      };
      const keepKey = (k) => setTimeout(() => {
        const b = [...pad.children].find((x) => x.dataset.focusKey === k);
        if (b) ctx.focus.mark(b, true);
      }, 0);
      letters();
      let out = null;
      const pc = RLC.shell.mode === "keyboard" || ctx.input.pointer;
      const box = ctx.ui.overlay({
        title: o.title,
        text: o.text,
        render: (el) => el.append(h("div", { class: "ig-lay-in" }, input), ...(pc ? [] : [pad])),
        buttons: [{ label: o.ok || L("Speichern", "Save"), kind: "primary", onClick: () => void (out = input.value.trim()) }, { label: L("Abbrechen", "Cancel") }],
        onClose: () => done(out),
      });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || o.area) return;
        out = input.value.trim();
        box.close();
      });
      if (pc) setTimeout(() => input.focus(), 60);
    });

  // ------------------------------------------------------------------ a match, a bracket, a table of a group

  /** one side of a match: { id | team, label, score, win } */
  const side = (x, done) => {
    const known = x.team && x.team.name;
    return h("span", { class: ["c-side", x.win && "win", done && !x.win && known && "lose", known && x.team.id === x.me && "me"] }, known ? mark(x.team) : h("i"), h("b", null, known ? nameOf(x.team) : x.label || "–"), h("em", null, x.score == null ? "" : String(x.score)));
  };
  /** @param {{ key: string, a: any, b: any, meta?: any, done?: boolean, run?: () => void, first?: boolean, cls?: string, style?: any }} m */
  const match = (m) => {
    const mine = [m.a, m.b].some((x) => x.team && x.team.id === x.me && x.me != null);
    return h("button", { class: ["c-match", mine && "mine", m.live && "live", m.cls], style: m.style || null, "data-focus-key": m.key, "data-focus-default": m.first ? "1" : null, onclick: m.run || (() => pickSide(m)) }, h("small", null, text(m.meta || "")), side(m.a, m.done), side(m.b, m.done));
  };
  /** a match without a result: the two clubs are what can be looked at */
  const pickSide = async (m) => {
    const list = [m.a, m.b].filter((x) => x.team && x.team.name);
    if (!list.length) return;
    const id = list.length === 1 ? list[0].team.id : await ctx.ui.choice({ title: L("Welcher Club?", "Which club?"), options: list.map((x) => ({ label: nameOf(x.team), value: x.team.id + 1 })) }).then((x) => (x ? x - 1 : null));
    if (id != null) showClub(id);
  };

  /**
   * A bracket with lines between the matches.
   * @param {{ id: string, cols: { title: any, list: any[] }[], third?: any }} o each match: match() options plus id and from: [ids]
   */
  const bracket = (o) => {
    // one long round (a qualifier) stands side by side
    if (o.cols.length === 1 && o.cols[0].list.length > 8) {
      const c = o.cols[0];
      const n = Math.ceil(c.list.length / 4);
      o = { ...o, cols: [0, 1, 2, 3].map((i) => ({ title: i ? "" : c.title, list: c.list.slice(i * n, i * n + n).map((m) => ({ ...m, y: undefined })) })).filter((x) => x.list.length) };
    }
    const most = Math.max(1, ...o.cols.map((c) => c.list.length + (c.gap || 0)));
    const room = 640;
    // eight matches under each other still fit without scrolling, a little lower each
    const dense = most > 5;
    const HIGH = dense ? 76 : 104;
    const tall = Math.max(room, most * (HIGH + (dense ? 4 : 14)));
    const wide = 1774;
    const w = Math.min(330, Math.floor((wide - (o.cols.length - 1) * 56) / o.cols.length));
    const step = o.cols.length > 1 ? (wide - w) / (o.cols.length - 1) : 0;
    const at = new Map();
    const x0 = o.cols.length === 1 ? (wide - w) / 2 : 0;
    o.cols.forEach((c, i) => c.list.forEach((m, k) => at.set(m.id, { x: x0 + i * step, y: m.y != null ? m.y * (tall - HIGH) : ((k + 0.5) / c.list.length) * tall - HIGH / 2 })));
    const lines = [];
    for (const c of o.cols)
      for (const m of c.list)
        for (const f of m.from || []) {
          const a = at.get(f);
          const b = at.get(m.id);
          if (!a || !b || b.x <= a.x) continue;
          const mid = b.x - (step - w) / 2;
          lines.push(`<path class="${m.lit === f ? "on" : ""}" d="M${a.x + w} ${a.y + HIGH / 2 + 9}H${mid}V${b.y + HIGH / 2 + 9}H${b.x}"/>`);
        }
    const svg = h("div", { class: "c-lines" });
    svg.innerHTML = `<svg width="${wide}" height="${tall}" aria-hidden="true">${lines.sort((a, b) => a.includes("on") - b.includes("on")).join("")}</svg>`;
    const all = o.cols.flatMap((c) => c.list);
    const start = all.find((m) => m.live) || all.find((m) => !m.done && [m.a, m.b].some((x) => x.team && x.team.id === x.me)) || all.find((m) => !m.done) || all.filter((m) => [m.a, m.b].some((x) => x.team && x.team.id === x.me)).pop() || all[all.length - 1];
    return h(
      "div",
      { class: ["c-bracket mv", dense && "dense"] },
      h("div", { class: "c-bhead" }, o.cols.map((c, i) => h("span", { style: { left: x0 + i * step + "px", width: w + "px" } }, text(c.title)))),
      h("div", { class: "g-scroll", "data-scroll": o.id }, h("div", { class: "c-tree", style: { height: tall + "px" } }, svg, o.cols.map((c) => c.list.map((m) => match({ ...m, first: m === start, style: { left: at.get(m.id).x + "px", top: at.get(m.id).y + "px", width: w + "px" } }))), (o.marks || []).map((x) => h("i", { class: "c-mark", style: { top: x.y * (tall - HIGH) - 30 + "px", left: "0" } }, text(x.title)))))
    );
  };

  const small = (x, sub) => h("span", { class: "c-club" }, mark(x), h("b", null, nameOf(x)), sub ? h("small", null, sub) : null);

  // ------------------------------------------------------------------ the season

  const KIND = { open: "regional", major: "major", lcq: "regional", worlds: "worlds", finals: "worlds" };
  const events = () => (C().events || []).filter(Boolean);
  /** what the game's own season screen lists: its events and the 1v1/2v2 */
  const strip = () => call("seasonStrip", events()) || events();
  /** a 1v1/2v2 entry stands for its open, later its finals */
  const live = (e) => {
    if (!e.duel) return e;
    // a row of the season calendar is one of the two, not whichever is next
    if (e.at) return call("duelFull", e.at.id) || e.at;
    const parts = [e.m.open, e.m.finals].filter((x) => x && !x.skipped);
    const now = parts.find((x) => x.stage !== "done") || parts[parts.length - 1];
    return (now && call("duelFull", now.id)) || now || e;
  };
  const running = (e) => e.stage === "groups" || e.stage === "playoffs";
  const slotsOf = (e) => call("bracketSlotsFor", e) || [];
  const mineIn = (e, id) => id === me() || (e.mode && club(id).entry);
  const myPlace = (e) => (e.standings || []).find((x) => x.teamId === me()) || (e.placings || []).find((x) => mineIn(e, x.teamId));
  const stageOf = (e) => t({ pending: L("Noch nicht ausgelost", "Not drawn yet"), groups: L("Gruppenphase", "Group stage"), playoffs: L("Playoffs", "Playoffs"), done: L("Beendet", "Finished") }[e.stage] || L("", ""));

  const eventRow = (e) => {
    const x = live(e);
    const mine = myPlace(x);
    const until = gap(C().currentDate, x.startDate);
    return {
      cls: x.stage === "done" ? "c-ev past" : "c-ev",
      art: e.duel ? h("b", { class: "c-mode" }, `${e.mode}v${e.mode}`) : cup(KIND[e.kind] || "regional"),
      title: e.name,
      sub: days(x.startDate, x.endDate),
      side: running(x) && until <= 0 ? tag(L("Läuft", "Live"), "hot") : x.stage === "done" ? (mine ? h("b", { class: mine.placement === 1 || mine.place === 1 ? "c-gold" : "" }, place(mine.placement || mine.place)) : h("span", { class: "c-dim" }, "–")) : until >= 0 && until < 60 ? h("span", { class: "c-dim" }, ig.when(until)) : null,
    };
  };

  /** my match in an event that is not played yet */
  const nextIn = (e) => {
    const s = (e.slots || []).find((x) => x.winner == null && x.teamA != null && x.teamB != null && (mineIn(e, x.teamA) || mineIn(e, x.teamB)));
    return s ? { slot: s, opp: club(mineIn(e, s.teamA) ? s.teamB : s.teamA) } : null;
  };
  const groupRows = (e, gr) =>
    call("openGroupTable", e, gr) ||
    (gr.seeds || []).filter((id) => id != null).map((id) => ({ teamId: id, ...(call("groupRecord", e, gr.prefix, id) || {}) }));
  const letter = (gr) => String(gr.prefix || "").slice(-1);
  const groupTable = (e, gr, from, count, short) => {
    const rows = groupRows(e, gr);
    const zone = (i) => call("groupZone", e, i);
    return ig.table(
      short ? [{ label: "#", w: "34px" }, { label: L("Team", "Team"), left: true, w: "1fr" }, { label: L("Serien", "Series"), w: "80px" }, { label: L("Pkt", "Pts"), w: "56px" }] : [{ label: "#", w: "34px" }, { label: L("Team", "Team"), left: true, w: "1fr" }, { label: L("Serien", "Series"), w: "84px" }, { label: L("Spiele", "Games"), w: "84px" }, { label: L("Tore", "Goals"), w: "84px" }, { label: L("Pkt", "Pts"), w: "56px" }],
      rows.slice(from || 0, (from || 0) + (count || 99)).map((r, k) => {
        const i = k + (from || 0);
        const x = club(r.teamId);
        const played = (r.w || 0) + (r.l || 0) > 0;
        const base = [h("b", { class: zone(i) ? "c-in" : "" }, String(i + 1)), h("span", null, mark(x), nameOf(x)), `${r.w || 0}:${r.l || 0}`];
        return { me: mineIn(e, r.teamId), first: mineIn(e, r.teamId), key: `comp/g/${gr.prefix}/${r.teamId}`, run: () => showClub(r.teamId), cells: short ? [...base, played ? r.pts : "–"] : [...base, `${r.gw || 0}:${r.gl || 0}`, `${r.gf || 0}:${r.ga || 0}`, played ? r.pts : "–"] };
      })
    );
  };

  /** where the club stands on the way to the next Major or the Worlds */
  const wayTo = () => {
    const race = call("racePoints");
    const cut = call("qualCut");
    if (!race || !cut || !cut.target) return null;
    const mine = club(me());
    const pool = cut.world ? (C().teams || []).filter((x) => !x.national) : call("regionTeamsOf", mine.region) || [];
    const list = pool.slice().sort((a, b) => race.cmp(a, b));
    const at = list.findIndex((x) => x.id === me());
    const inside = cut.ids ? cut.ids.has(me()) : at < cut.n;
    const line = race.of((list[cut.n - 1] || {}).id) || 0;
    const next = race.of((list[cut.n] || {}).id) || 0;
    const mineP = race.of(me());
    return { at: at + 1, n: cut.n, inside, points: mineP, diff: inside ? mineP - next : mineP - line, target: cut.target };
  };
  const wayPanel = (w) =>
    ig.panel(
      t(L("Weg zum {n}", "Road to {n}"), { n: w.target.name }),
      ig.big([
        { label: L("Rang", "Rank"), value: place(w.at), sub: t(L("Top {n} qualifiziert", "Top {n} qualify"), { n: w.n }) },
        { label: L("Punkte", "Points"), value: nf(w.points), sub: w.inside ? t(L("{n} Vorsprung", "{n} ahead"), { n: Math.max(0, w.diff) }) : t(L("{n} fehlen", "{n} short"), { n: Math.max(1, -w.diff) }), cls: w.inside ? "c-ok" : "c-bad" },
      ])
    );

  /** what an event is about, in one line (the game's own wording) */
  const meaning = (e) =>
    e.key && window.RLC && RLC.historical && RLC.historical.text.MEANING[RLC.historical.typeOf(e)]
      ? t(RLC.historical.text.MEANING[RLC.historical.typeOf(e)])
      : e.mode
      ? S().duels && S().duels.toWorlds
        ? e.kind === "finals"
          ? tl("Four qualifiers, single elimination.")
          : tl("The winner of your region goes to the finals at Worlds weekend.")
        : tl("Your region has no place at the finals: its Open is for the title and the prize money.")
      : e.kind === "open"
        ? tl("Placement banks ranking points toward the Major.")
        : e.kind === "major"
          ? tl("The event the Opens qualify you for. Worth far more points than an Open.")
          : e.kind === "lcq"
            ? tl("A last chance for the clubs outside the automatic Worlds places.")
            : tl("The end of the season. The ranking plus whoever came through the LCQ.");
  const shareOf = (e) => (S().player && S().player.prizes && S().player.prizes[e.kind]) || null;

  const eventDetail = (e) => {
    const x = live(e);
    const mine = myPlace(x);
    const next = running(x) ? nextIn(x) : null;
    const share = !e.duel && x.stage !== "done" ? shareOf(x) : null;
    const top = x.stage === "done" ? (x.standings && x.standings.length ? x.standings.map((r) => ({ id: r.teamId, p: r.placement, prize: r.prize })) : (x.placings || []).map((r) => ({ id: r.teamId, p: r.place, prize: r.prize }))).slice(0, 4) : [];
    const group = x.stage === "groups" ? (x.groups || []).find((gr) => (gr.seeds || []).some((id) => mineIn(x, id))) || (x.groups || [])[0] : null;
    const semis = x.stage === "playoffs" ? slotsOf(x).filter((s) => s.teamA != null && s.teamB != null).slice(-4) : [];
    const past = ig.history && ig.history.is(x);
    const w = !e.duel && x.stage === "pending" && !past ? wayTo() : null;
    return [
      ig.panel(
        null,
        h("div", { class: "c-evhead" }, e.duel ? h("b", { class: "c-mode big" }, `${e.mode}v${e.mode}`) : cup(KIND[e.kind] || "regional"), h("div", null, h("b", null, x.name || e.name), h("small", null, `${days(x.startDate, x.endDate)} · ${x.stage === "pending" ? (past && x.international ? t(L("International", "International")) : x.international || x.kind === "finals" ? tl("All seven regions") : call("myRegionName") || "") : stageOf(x)}`)), mine ? h("strong", { class: (mine.placement || mine.place) <= 3 ? "c-gold" : "" }, place(mine.placement || mine.place)) : null),
        x.stage === "pending" || past ? ig.line(meaning(x), "dim") : null,
        next ? h("div", { class: "g-box c-nextm" }, mark(next.opp), h("span", null, h("small", null, t(L("Dein nächstes Spiel", "Your next match"))), h("b", null, nameOf(next.opp))), h("em", null, "Bo" + (next.slot.bestOf || 3))) : null,
        top.length ? h("div", { class: "c-top" }, top.map((r) => h("div", { class: mineIn(x, r.id) ? "me" : "" }, h("em", null, place(r.p)), mark(club(r.id)), h("b", null, nameOf(club(r.id))), h("small", null, r.prize ? cash(r.prize) : "")))) : null,
        x.stage === "done" && x.myShare ? ig.line(t(L("Dein Anteil am Preisgeld: {m}", "Your share of the prize money: {m}"), { m: cash(x.myShare) }), "dim") : null,
        share && share.win ? ig.kv([[L("Dein Anteil beim Sieg", "Your share for winning"), cash(share.win)], share.top4 ? [L("Dein Anteil in den Top 4", "Your share in the top 4"), cash(share.top4)] : null]) : null,
        e.duel ? ig.kv([[L("Meldung", "Entry"), e.m.entryName || t(L("Nicht gemeldet", "Not entered"))], x.pool ? [L("Preisgeld", "Prize money"), cash(x.pool)] : (e.m[x.kind] || {}).pool ? [L("Preisgeld", "Prize money"), cash(e.m[x.kind].pool)] : null]) : null
      ),
      group ? ig.panel(t(L("Gruppe {g}", "Group {g}"), { g: letter(group) }), groupTable(x, group, 0, 8, true)) : null,
      semis.length ? ig.panel(L("Playoffs", "Playoffs"), h("div", { class: "c-mini" }, semis.map((s) => miniMatch(x, s)))) : null,
      w ? wayPanel(w) : null,
      past ? ig.history.about(x, { team: club, season: C().season, events: events() }).slice(x.championId != null ? 1 : 0) : null,
    ].flat();
  };
  const scoreOf = (e, s, id) => {
    const r = call("tieScore", s, id);
    return r ? r.won : null;
  };
  const miniMatch = (e, s) => h("div", { class: [(mineIn(e, s.teamA) || mineIn(e, s.teamB)) && "mine"] }, h("span", { class: s.winner != null && s.winner !== s.teamA ? "lose" : "" }, h("b", null, nameOf(club(s.teamA))), mark(club(s.teamA))), h("em", null, s.winner != null ? `${scoreOf(e, s, s.teamA) ?? ""}:${scoreOf(e, s, s.teamB) ?? ""}` : t(L("gegen", "vs"))), h("span", { class: ["c-rt", s.winner != null && s.winner !== s.teamB && "lose"] }, mark(club(s.teamB)), h("b", null, nameOf(club(s.teamB)))));

  const fixtureOf = (id) => (id == null ? null : (C().fixtures || []).find((f) => f && f.id === id));

  /** one event: groups, playoffs, final standing (and the finals of the 1v1/2v2 as their own part) */
  const eventPage = (page, e) => {
    // a career through the recorded RLCS: its events have stages of any kind
    if (ig.history && ig.history.is(e)) return ig.history.eventPage(page, e, { fixtures: () => C().fixtures || [], team: club, me: me(), season: C().season, events: events(), now: () => events().find((x) => x.id === e.id) });
    const both = e.duel ? [e.m.open, e.m.finals].filter((x) => x && !x.skipped).map((x) => call("duelFull", x.id) || x) : [events().find((x) => x.id === e.id) || e];
    const of = (part) => (e.duel && part.startsWith("fin") ? both.find((x) => x.kind === "finals") : both[0]) || both[0];
    const first = both[0];
    return {
      title: e.name,
      parts: () => {
        const ev = both[0];
        const fin = both.find((x) => x !== ev);
        return [
          (ev.groups || []).length ? { id: "groups", title: L("Gruppen", "Groups") } : null,
          { id: "tree", title: L("Playoffs", "Playoffs") },
          (ev.standings || []).length || (ev.placings || []).length || (ev.field || []).length ? { id: "table", title: ev.stage === "done" ? L("Endstand", "Final standings") : L("Teilnehmer", "Field") } : null,
          fin ? { id: "fin", title: L("Finals", "Finals") } : null,
          e.duel && e.m.winners && e.m.winners.length ? { id: "champs", title: L("Regionalsieger", "Regional champions") } : null,
        ].filter(Boolean);
      },
      part: first.stage === "groups" ? "groups" : "tree",
      view: (v, part) => {
        const ev = of(part);
        const sub = `${days(ev.startDate, ev.endDate)} · ${stageOf(ev)}`;
        if (part === "groups") {
          const n = ev.groups.length;
          const mineM = (ev.slots || []).filter((s) => !s.id.startsWith(`E${ev.id}P-`) && s.teamA != null && s.teamB != null && (mineIn(ev, s.teamA) || mineIn(ev, s.teamB)));
          return {
            title: e.name, sub,
            full: [
              h("div", { class: ["c-groups", n > 2 && "four"] }, ev.groups.map((gr) => ig.panel(t(L("Gruppe {g}", "Group {g}"), { g: letter(gr) }), groupTable(ev, gr, 0, 99, n > 2)))),
              mineM.length ? h("div", { class: "c-mine mv" }, h("span", { class: "g-k" }, t(L("Deine Spiele", "Your matches"))), h("div", null, mineM.slice(0, 5).map((s) => match(slotMatch(page, ev, s, []))))) : null,
            ],
          };
        }
        if (part === "table") return { title: e.name, sub, left: { nodes: [ig.scroll("comp/ev/table", standing(ev))] }, right: { nodes: ev.stage === "done" ? podium(ev) : [] } };
        if (part === "champs") return { title: e.name, sub, left: { nodes: [ig.panel(null, ig.table([{ label: L("Region", "Region"), left: true }, { label: e.mode === 1 ? L("Spieler", "Player") : L("Team", "Team"), left: true }, { label: L("Finals", "Finals"), w: "90px" }], e.m.winners.map((w) => ({ cells: [tl(w.region), w.name, w.toWorlds ? ctx.icon("check", 22) : "–"] }))))] } };
        const plan = call("bracketPlanFor", ev) || [];
        const slots = slotsOf(ev);
        if (!slots.length) return { title: e.name, sub, full: [ig.empty("bracket", tl("The bracket is not drawn yet."), days(ev.startDate, ev.endDate))] };
        return { title: e.name, sub, full: [seasonTree(page, ev, plan, slots)] };
      },
    };
  };
  /** "Winner M8 / GEN": the two that play for the place, when they are known */
  const feed = (ev, ref) => {
    const from = ref && ref.from && slotsOf(ev).find((x) => x.id === ref.from);
    if (!from || from.teamA == null || from.teamB == null) return "";
    const n = [from.teamA, from.teamB].map((id) => club(id).abbrev || nameOf(club(id))).join(" / ");
    return t(ref.take === "winner" ? L("Sieger {n}", "Winner {n}") : L("Verlierer {n}", "Loser {n}"), { n });
  };
  const slotMatch = (page, ev, s, plan) => {
    const sideOf = (id, ref) => ({ team: id != null ? club(id) : null, me: id != null && mineIn(ev, id) ? id : null, label: feed(ev, ref) || call("slotSourceLabel", ev, ref, plan) || "–", score: s.winner != null ? scoreOf(ev, s, id) : null, win: s.winner != null && s.winner === id });
    const when = ((S().eventSchedules || {})[ev.id] || {})[s.id];
    const f = fixtureOf(s.fixtureId);
    return { key: `comp/m/${s.id}`, id: s.id, from: [s.a && s.a.from, s.b && s.b.from].filter(Boolean), done: s.winner != null, a: sideOf(s.teamA, s.a), b: sideOf(s.teamB, s.b), meta: [`Bo${s.bestOf || 5}`, f ? day(f.date) : when ? day(when) : null].filter(Boolean).join(" · "), run: f && f.played ? () => page.open(matchPage(f)) : null, nodeName: null };
  };
  const seasonTree = (page, ev, plan, slots) => {
    const p = (s) => plan.find((x) => `E${ev.id}P-${x.id}` === s.id) || {};
    const ys = plan.map((x) => x.y);
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const cols = [];
    for (const s of slots) {
      const q = p(s);
      const c = q.col || 0;
      cols[c] = cols[c] || { title: "", list: [], groups: [] };
      cols[c].list.push({ ...slotMatch(page, ev, s, plan), y: hi > lo ? (q.y - lo) / (hi - lo) : 0.5 });
      if (q.group && !cols[c].groups.includes(q.group)) cols[c].groups.push(q.group);
    }
    const used = cols.filter(Boolean);
    const nice = (x) => (x ? tl(x.charAt(0) + x.slice(1).toLowerCase()) : "");
    const word = (x) => ({ "UPPER BRACKET ROUND 1": L("Upper Bracket", "Upper bracket"), "LOWER BRACKET ROUND 1": L("Lower Bracket", "Lower bracket"), QUARTERFINALS: L("Viertelfinals", "Quarter-finals"), SEMIFINALS: L("Halbfinals", "Semi-finals"), "GRAND FINAL": L("Final", "Grand final"), FINAL: L("Final", "Final") })[x] || nice(x);
    // a column of two parts (upper and lower bracket) names the second one where it starts
    const marks = [];
    used.forEach((c, i) => {
      c.title = word(c.groups[0]);
      if (i === 0 && c.groups[1]) {
        const y = Math.min(...plan.filter((x) => x.group === c.groups[1]).map((x) => x.y));
        marks.push({ y: (y - lo) / (hi - lo), title: word(c.groups[1]) });
      }
    });
    return bracket({ id: "comp/tree/" + ev.id, cols: used, marks });
  };
  const standing = (ev, club = (/** @type {any} */ id) => (id == null ? {} : ig.team(C(), id)), my = me()) => {
    const mineIn = (/** @type {any} */ e, /** @type {any} */ id) => id === my || (e.mode && club(id).entry);
    const done = (ev.standings || []).length ? ev.standings.map((r) => ({ id: r.teamId, p: r.placement, pts: r.points, prize: r.prize })) : (ev.placings || []).map((r) => ({ id: r.teamId, p: r.place, prize: r.prize }));
    if (done.length) return ig.panel(null, ig.table([{ label: "#", w: "52px" }, { label: L("Team", "Team"), left: true }, ...(ev.standings && ev.standings.length ? [{ label: L("Punkte", "Points"), w: "90px" }] : []), { label: L("Preisgeld", "Prize"), w: "120px" }], done.map((r, i) => ({ me: mineIn(ev, r.id), key: "comp/st/" + r.id, first: !i, run: () => showClub(r.id), cells: [place(r.p), h("span", null, mark(club(r.id)), nameOf(club(r.id))), ...(ev.standings && ev.standings.length ? [r.pts ? "+" + r.pts : "–"] : []), r.prize ? cash(r.prize) : "–"] }))));
    return ig.panel(null, ig.table([{ label: "#", w: "52px" }, { label: L("Team", "Team"), left: true }, { label: L("Setzung", "Seed"), w: "110px" }], (ev.field || []).map((id, i) => ({ me: mineIn(ev, id), key: "comp/st/" + id, first: !i, run: () => showClub(id), cells: [i + 1, h("span", null, mark(club(id)), nameOf(club(id))), call("seedLabel", ev, id) || "–"] }))));
  };
  const podium = (ev) => {
    const id = ev.championId != null ? ev.championId : ((ev.placings || []).find((r) => r.place === 1) || {}).teamId;
    if (id == null) return [];
    const mvp = (C().players || []).find((p) => p && p.id === ev.mvpId);
    return [ig.panel(L("Sieger", "Champion"), h("div", { class: "c-champ" }, mark(club(id)), h("b", null, nameOf(club(id))), mvp ? h("small", null, "MVP · " + mvp.name) : null))];
  };

  ig.comp = { bracket, match, mark, nameOf, day, days, place, standing, showClub, matchPage: (/** @type {any} */ f) => matchPage(f) };

  // ------------------------------------------------------------------ one match

  const sheetOf = (lines) => {
    const by = new Map();
    for (const list of lines) for (const p of list || []) {
      const x = by.get(p.id) || { id: p.id, name: p.name, points: 0, goals: 0, assists: 0, saves: 0, shots: 0 };
      for (const k of ["points", "goals", "assists", "saves", "shots"]) x[k] += Number(p[k]) || 0;
      by.set(p.id, x);
    }
    return [...by.values()].sort((a, b) => b.points - a.points);
  };
  const eventName = (f) => safe(() => g("eventById")(f.eventId).name, "") || (f.rlcEvent && f.rlcEvent.name) || (f.wcId != null ? tl("World Cup") : "");
  const winsOf = (f) => ((f.homeWins || 0) + (f.awayWins || 0) ? [f.homeWins || 0, f.awayWins || 0] : [f.homeGoals || 0, f.awayGoals || 0]);
  const sheet = (f, home, key) => {
    const rows = sheetOf((f.games || []).map((x) => (home ? x.homeLines : x.awayLines)));
    if (!rows.length) return ig.line(L("Keine Einzelwerte zu diesem Spiel.", "No player numbers for this match."), "dim");
    return ig.table([{ label: L("Spieler", "Player"), left: true }, { label: L("Pkt", "Pts"), w: "64px" }, { label: L("Tore", "G"), w: "52px" }, { label: L("Vorl", "A"), w: "52px" }, { label: L("Par", "SV"), w: "52px" }, { label: L("Sch", "SH"), w: "52px" }], rows.map((p) => ({ me: p.id === C().userPlayerId && player(), key: `${key}/${p.id}`, run: () => ig.act({ action: "player-detail", pid: p.id }), cells: [h("span", null, p.name, f.mvpId === p.id ? h("i", { class: "c-mvp" }, "MVP") : null), nf(p.points), p.goals, p.assists, p.saves, p.shots] })));
  };
  const gamesLine = (f) => h("div", { class: "c-games" }, (f.games || []).map((x, i) => h("span", { class: x.homeGoals > x.awayGoals ? "c-l" : "c-r" }, h("small", null, t(L("Spiel {n}", "Game {n}"), { n: i + 1 })), h("b", null, `${x.homeGoals}:${x.awayGoals}`), x.overtime ? h("em", null, t(L("n. V.", "OT"))) : null)));
  const matchPage = (f) => ({
    title: L("Match", "Match"),
    view: () => {
      const [a, b] = winsOf(f);
      const A = club(f.homeId);
      const B = club(f.awayId);
      return {
        title: L("Match", "Match"),
        sub: [eventName(f), ig.date(f.date), f.bestOf ? "Bo" + f.bestOf : null].filter(Boolean).join(" · "),
        left: { title: nameOf(A), nodes: [ig.panel(null, sheet(f, true, "comp/l")), h("div", { class: "c-plate c-score mv" }, h("div", null, mark(A), h("b", { class: a > b ? "win" : "" }, a), h("i", null, ":"), h("b", { class: b > a ? "win" : "" }, b), mark(B)), gamesLine(f))] },
        right: { title: nameOf(B), nodes: [ig.panel(null, sheet(f, false, "comp/r"))] },
      };
    },
  });

  // ------------------------------------------------------------------ the calendar

  const cal = { month: 0, day: "" };
  const monthOf = (iso) => {
    const [y, m] = C().currentDate.split("-").map(Number);
    return (Number(iso.slice(0, 4)) - y) * 12 + Number(iso.slice(5, 7)) - m;
  };
  /** events of a day, the game's and the plugins' */
  const onDay = (iso) => (call("calEventList") || events()).filter((e) => e && e.startDate && (Array.isArray(e.matchDays) && e.matchDays.length ? e.matchDays.includes(iso) : iso >= e.startDate && iso <= (e.endDate || e.startDate)));
  const matchOn = (iso) => (C().fixtures || []).filter((f) => f && f.date === iso && [f.homeId, f.awayId].includes(call("sideOf", f)));
  const oppOf = (f) => club(f.homeId === call("sideOf", f) ? f.awayId : f.homeId);
  const canSim = (iso) => iso > C().currentDate && !S().seasonComplete && !C().sacked && C().pendingMatch == null;
  const simOn = () => g("simTo");

  const openEvent = (page, e) => {
    const x = e.rlcEvent || e;
    if (x.page) {
      const tid = x.page === "tournaments.main" && x.id ? String(x.id).replace(/^d:tournaments:/, "") : "";
      // planned and not a tournament yet: its row in the season's list
      if (tid.startsWith("c:") && sea.d) return toRow(page, "c" + tid.slice(2));
      if (tid) wanted.tour = tid;
      return ctx.ui.select(x.page);
    }
    if (e.id === "wc" || e.kind === "worldcup") return page.home(), page.go("cup");
    const s = strip().find((k) => (e.duelId != null ? k.duel && [k.m.open, k.m.finals].some((o) => o && o.id === e.duelId) : k.id === e.id));
    if (s) page.open(eventPage(page, s));
  };
  const wanted = { tour: null, host: false };

  const writeNote = async (iso) => {
    const old = (S().notes || {})[iso] || "";
    const x = await write({ title: ig.date(iso), value: old, max: Math.min(240, S().noteMax || 240), area: true, hold: tl("Write a note for this day") });
    if (x == null || x === old) return;
    ig.act({ action: "day-open", day: iso });
    if (!x) return ig.act({ action: "day-note-clear", day: iso });
    // the game takes the text of its own field: hand it over the way it listens for it
    const el = h("textarea", { id: "day-note", style: { display: "none" } });
    const real = document.getElementById("day-note");
    const box = real || el;
    if (!real) ig.$("#app").append(el);
    box.value = x;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    ig.act({ action: "day-note-save", day: iso });
    setTimeout(() => el.remove(), 400);
  };

  const dayDetail = (page, iso) => {
    const list = onDay(iso);
    const ms = matchOn(iso);
    const win = call("windowOn", iso);
    const note = (S().notes || {})[iso];
    const free = (call_month(cal.month) || { weeks: [] }).weeks.some((w) => w.bars.some((b) => b.tier === "free" && w.days[b.col - 1] && iso >= w.days[b.col - 1].iso && iso <= addDays(w.days[b.col - 1].iso, b.span - 1)));
    const until = gap(C().currentDate, iso);
    const btn = (k, icon, label, run) => ig.btn2("comp/day/" + k, icon, label, run);
    return [
      ig.panel(
        until >= 0 ? ig.when(until) : t(L("Vor {n} Tagen", "{n} days ago"), { n: -until }),
        h("b", { class: "c-date" }, ig.date(iso)),
        ms.map((f) => {
          const o = oppOf(f);
          const home = f.homeId === call("sideOf", f);
          const [a, b] = winsOf(f);
          return h("div", { class: "g-box c-nextm" }, mark(o), h("span", null, h("small", null, eventName(f) || t(L("Dein Spiel", "Your match"))), h("b", null, nameOf(o))), h("em", { class: f.played ? ((home ? a > b : b > a) ? "c-ok" : "c-bad") : "" }, f.played ? (home ? `${a}:${b}` : `${b}:${a}`) : "Bo" + (f.bestOf || 5)));
        }),
        h("div", { class: "c-dayl" }, list.map((e) => h("div", null, h("i", { class: "t-" + tierOf(e) }), h("span", null, h("b", null, e.name), h("small", null, days(e.startDate, e.endDate))))), win ? h("div", null, h("i", { class: "t-window" }), h("span", null, h("b", null, tl("Transfer window open")), h("small", null, call("windowKindText", win.kind) || ""))) : null, free ? h("div", null, h("i", { class: "t-free" }), h("span", null, h("b", null, t(L("Freie Woche", "Free week"))), h("small", null, t(L("Platz für ein eigenes Turnier", "Room for a tournament of your own"))))) : null),
        !ms.length && !list.length && !win && !free ? ig.line(tl("Nothing scheduled"), "dim") : null,
        note ? h("div", { class: "g-box c-note" }, ctx.icon("edit", 20), h("span", null, note)) : null
      ),
      btns(
        canSim(iso) ? btn("sim", "forward", L("Bis hier simulieren", "Simulate to here"), async () => {
          if (await ask(t(L("Bis {d} simulieren?", "Simulate to {d}?"), { d: ig.date(iso) }), t(until === 1 ? L("1 Tag. Spiele unterwegs werden simuliert.", "1 day. Matches on the way are simulated.") : L("{n} Tage. Spiele unterwegs werden simuliert.", "{n} days. Matches on the way are simulated."), { n: until }), L("Simulieren", "Simulate"))) {
            ig.act({ action: "sim-to", day: iso });
            cal.month = 0;
            page.load();
          }
        }) : null,
        ms.filter((f) => f.played).slice(0, 1).map((f) => btn("match", "chart", L("Match ansehen", "View match"), () => page.open(matchPage(f)))),
        list.slice(0, 2).map((e, i) => btn("ev" + i, "bracket", t(L("Zu {n}", "View {n}"), { n: e.name }), () => openEvent(page, e))),
        btn("note", "edit", note ? L("Notiz ändern", "Edit note") : L("Notiz schreiben", "Write a note"), () => writeNote(iso).then(page.load)),
        note ? btn("del", "trash", L("Notiz löschen", "Delete note"), () => (ig.act({ action: "day-open", day: iso }), ig.act({ action: "day-note-clear", day: iso }), setTimeout(page.load, 300))) : null
      ),
    ];
  };
  const TIER = { open: "rlcs", lcq: "rlcs", major: "rlcs-top", worlds: "rlcs-top", worldcup: "intl", duel: "rlcs" };
  const tierOf = (e) => (e.rlcEvent ? e.rlcEvent.tier || (e.rlcEvent.owner === "tournaments" ? "own" : "intl") : TIER[e.kind] || "rlcs");
  const call_month = (n) => safe(() => RLC.career.month(n, 3), null);

  /** what the game does while it plays day after day */
  const simPanel = (page) => {
    const s = simOn();
    const all = Math.max(1, gap(s.from, s.target));
    const gone = Math.max(0, Math.min(all, gap(s.from, C().currentDate)));
    const why = !s.done ? (s.drill ? tl("Finish your training and it carries on") : t(L("Bis {d}", "To {d}"), { d: ig.date(s.target) })) : s.why === "season-end" ? tl("The season is over") : s.why === "sacked" ? tl("You have been sacked") : ig.date(C().currentDate);
    const now = s.done ? matchOn(C().currentDate).find((f) => !f.played) : null;
    return [
      ig.panel(
        s.done ? (s.why === "arrived" ? L("Angekommen", "Arrived") : L("Angehalten", "Stopped")) : L("Simuliert", "Simulating"),
        h("b", { class: "c-date" }, why),
        ig.track(gone / all),
        ig.line(t(L("{a} von {n} Tagen", "{a} of {n} days"), { a: gone, n: all }), "dim"),
        s.results && s.results.length ? h("div", { class: "c-top" }, s.results.slice(-6).reverse().map((r) => h("div", null, h("em", { class: r.won ? "c-ok" : "c-bad" }, `${r.us}:${r.them}`), mark(club(r.oppId)), h("b", null, nameOf(club(r.oppId))), h("small", null, day(r.date))))) : null,
        now ? ig.line(t(L("Heute spielst du gegen {n}.", "You play {n} today."), { n: nameOf(oppOf(now)) })) : null
      ),
      btns(ig.btn2("comp/sim/stop", s.done ? "check" : "pause", s.done ? L("Fertig", "Done") : L("Anhalten", "Stop"), () => (ig.act({ action: s.done ? "sim-close" : "sim-stop" }), page.load()))),
    ];
  };

  const calendarView = (page) => {
    const m = call_month(cal.month);
    if (!m) return { left: { nodes: [ig.empty("calendar", L("Kein Kalender", "No calendar"))] } };
    const flat = m.weeks.flatMap((w) => w.days);
    if (!flat.some((d) => d.iso === cal.day && !d.out)) cal.day = (flat.find((d) => d.today && !d.out) || flat.find((d) => !d.out)).iso;
    const box = h("div", { class: "g-detail" });
    const cells = new Map();
    const sim = simOn();
    const show = (iso) => {
      cal.day = iso;
      cells.forEach((el, k) => el.classList.toggle("on", k === iso));
      box.replaceChildren(...[sim ? simPanel(page) : dayDetail(page, iso)].flat(4).filter(Boolean));
    };
    const cell = (d, i) => {
      const opp = d.match && d.match.opp[0];
      const pic = h("span", { class: "c-opp" });
      if (opp) pic.innerHTML = opp.html;
      const b = h(
        "button",
        { class: ["c-day", d.out && "out", d.today && "today", d.past && "past", d.window && "win", d.match && d.match.played && "played"], style: { gridColumn: i + 1 }, disabled: d.out ? true : null, "data-focus-key": "comp/cal/" + d.iso, "data-focus-default": d.iso === cal.day ? "1" : null, onclick: () => (ctx.input.pointer && cal.day !== d.iso ? show(d.iso) : (show(d.iso), toRight())) },
        h("b", null, String(d.n)), opp ? pic : null, d.note ? h("i", { class: "c-dot" }) : null
      );
      if (!d.out) {
        cells.set(d.iso, b);
        b.addEventListener("focus", () => cal.day !== d.iso && show(d.iso));
      }
      return b;
    };
    const month = safe(() => g("monthName")(m.month), "") || "";
    const turn = (n) => {
      cal.month += n;
      cal.day = "";
      page.draw();
    };
    const grid = h(
      "div",
      { class: ["c-cal g-glass mv", m.weeks.length > 5 && "six"] },
      h("div", { class: "c-calh" }, h("button", { class: "g-btn2", "data-focus-key": "comp/cal/prev", onclick: () => turn(-1) }, ctx.icon("back", 20)), h("b", null, `${month} ${m.year}`), h("button", { class: "g-btn2 c-flip", "data-focus-key": "comp/cal/next", onclick: () => turn(1) }, ctx.icon("back", 20))),
      h("div", { class: "c-dows" }, [1, 2, 3, 4, 5, 6, 0].map((d) => h("span", null, String(call("dowShort", d) || "").slice(0, 2)))),
      m.weeks.map((w) => h("div", { class: "c-week" }, w.days.map((d, i) => cell(d, i)), w.bars.filter((b) => b.lane <= 2).map((b) => h("i", { class: ["c-bar", "t-" + b.tier, b.contL && "cl", b.contR && "cr"], style: { gridColumn: `${b.col} / span ${b.span}`, "--lane": b.lane } }, b.label || ""))))
    );
    const legend = h("div", { class: "c-legend" }, m.tiers.filter((x) => LEGEND[x]).map((x) => h("span", null, h("i", { class: "t-" + x }), t(LEGEND[x]))));
    show(cal.day);
    return { left: { nodes: [grid, legend] }, right: { nodes: [box] } };
  };
  const LEGEND = { "rlcs-top": L("RLCS LAN", "RLCS LAN"), rlcs: L("RLCS online", "RLCS online"), intl: L("International", "International"), region: L("Deine Region", "Your region"), own: L("Dein Turnier", "Your tournament"), free: L("Freie Woche", "Free week"), window: L("Transferfenster", "Transfer window") };

  // ------------------------------------------------------------------ my matches

  const matchesView = (page) => {
    const mine = (C().fixtures || []).filter((f) => f && [f.homeId, f.awayId].includes(call("sideOf", f)));
    const next = mine.filter((f) => !f.played).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 5);
    const past = mine.filter((f) => f.played).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id)).slice(0, 30);
    if (!next.length && !past.length) return { left: { nodes: [ig.empty("play", L("Noch kein Spiel", "No match yet"))] } };
    const items = [next.length ? { head: L("Als Nächstes", "Up next"), id: "h1" } : null, ...next, past.length ? { head: L("Gespielt", "Played"), id: "h2" } : null, ...past].filter(Boolean);
    const us = (f) => f.homeId === call("sideOf", f);
    const ld = ig.listDetail({
      id: "comp/matches",
      items,
      key: (x) => String(x.id),
      head: (x) => x.head,
      row: (f) => {
        const o = oppOf(f);
        const [a, b] = winsOf(f);
        const won = us(f) ? a > b : b > a;
        return { cls: "c-res", art: mark(o), title: nameOf(o), sub: `${eventName(f)} · ${day(f.date)}`, side: f.played ? h("b", { class: won ? "c-ok" : "c-bad" }, us(f) ? `${a}:${b}` : `${b}:${a}`) : h("span", { class: "c-dim" }, ig.when(gap(C().currentDate, f.date))) };
      },
      run: (f) => (f.played ? page.open(matchPage(f)) : showClub(oppOf(f).id)),
      detail: (f) => (f.played ? resultDetail(page, f, us(f)) : nextDetail(f, past)),
    });
    return { left: { nodes: [ig.scroll("comp/matches", ld.list)] }, right: { nodes: [ld.detail] } };
  };
  const resultDetail = (page, f, home) => {
    const [a, b] = winsOf(f);
    const mvp = (C().players || []).find((p) => p && p.id === f.mvpId);
    return [
      ig.panel(eventName(f), h("div", { class: "c-duel" }, mark(club(f.homeId)), h("b", null, `${a}:${b}`), mark(club(f.awayId))), h("div", { class: "c-names" }, h("span", null, nameOf(club(f.homeId))), h("span", null, nameOf(club(f.awayId)))), gamesLine(f), mvp ? ig.kv([["MVP", mvp.name]]) : null),
      (f.games || []).some((x) => (x.homeLines || []).length) ? ig.panel(L("Dein Team", "Your team"), sheet(f, home, "comp/p")) : null,
      btns(ig.btn2("comp/match/open", "chart", L("Ganzes Match", "Full match"), () => page.open(matchPage(f)))),
    ];
  };
  /** the last results of a club, newest first */
  const form = (id, n) => (C().fixtures || []).filter((f) => f && f.played && (f.homeId === id || f.awayId === id)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id)).slice(0, n || 5).map((f) => (f.homeId === id ? winsOf(f)[0] > winsOf(f)[1] : winsOf(f)[1] > winsOf(f)[0]));
  const pips = (list) => h("span", { class: "c-pips" }, list.length ? list.slice().reverse().map((w) => h("i", { class: w ? "" : "lo" })) : "–");
  const nextDetail = (f, past) => {
    const o = oppOf(f);
    const met = past.filter((x) => [x.homeId, x.awayId].includes(o.id));
    const race = call("racePoints");
    const roster = (o.playerIds || []).map((id) => (C().players || []).find((p) => p && p.id === id)).filter(Boolean).slice(0, 3);
    return [
      ig.panel(eventName(f), h("div", { class: "c-duel" }, mark(club(call("sideOf", f))), h("b", null, t(L("vs", "vs"))), mark(o)), h("div", { class: "c-names" }, h("span", null, nameOf(club(call("sideOf", f)))), h("span", null, nameOf(o))), ig.kv([[L("Termin", "Date"), `${ig.date(f.date)} · Bo${f.bestOf || 5}`], [L("Form (letzte 5)", "Form (last 5)"), h("span", null, pips(form(o.id)))], race && !o.national ? [L("Punkte", "Points"), nf(race.of(o.id))] : null, met.length ? [L("Zuletzt gegeneinander", "Last meeting"), h("span", null, (() => { const x = met[0]; const [a, b] = winsOf(x); const mine = x.homeId === call("sideOf", x); return `${mine ? a : b}:${mine ? b : a} · ${day(x.date)}`; })())] : null])),
      roster.length ? ig.panel(L("Gegner", "Opponents"), ig.table([{ label: L("Spieler", "Player"), left: true }, { label: L("Rating", "Rating"), w: "80px" }, { label: L("Tore", "Goals"), w: "70px" }], roster.map((p) => ({ key: "comp/opp/" + p.id, run: () => ig.act({ action: "player-detail", pid: p.id }), cells: [p.name, ig.rated(p), (p.season || {}).goals || 0] })))) : null,
      btns(ig.btn2("comp/next/club", "users", L("Club ansehen", "View club"), () => showClub(o.id))),
    ];
  };

  // ------------------------------------------------------------------ the ranking of a region

  let region = null;
  const regions = () => call("allRegions") || [];
  const regionNow = () => region || call("userRegionId") || (regions()[0] || {}).id;
  const turnRegion = (page, n) => {
    const list = regions();
    const i = list.findIndex((r) => r.id === regionNow());
    region = list[(i + n + list.length) % list.length].id;
    page.draw();
  };
  const boardRows = (rid) => {
    const race = call("racePoints") || { of: () => 0, cmp: () => 0 };
    const evs = (call("regionEventsOf", rid) || []).filter((e) => e.stage === "done" && !e.skipped);
    return (call("regionTeamsOf", rid) || [])
      .map((x) => {
        const res = evs.map((e) => ({ e, r: (e.standings || []).find((s) => s.teamId === x.id) })).filter((k) => k.r);
        return { x, pts: race.of(x.id), total: (C().ranking || {})[x.id] || 0, res, best: res.length ? Math.min(...res.map((k) => k.r.placement)) : null, titles: evs.filter((e) => e.championId === x.id).length, prize: res.reduce((a, k) => a + (k.r.prize || 0), 0) };
      })
      .sort((a, b) => race.cmp(a.x, b.x) || (a.best || 99) - (b.best || 99) || a.x.name.localeCompare(b.x.name));
  };
  const rankingView = (page) => {
    const rid = regionNow();
    const rows = boardRows(rid);
    const own = rid === (call("userRegionId") || rid);
    const cut = own ? call("qualCut") : null;
    const inside = (r, i) => (cut ? (cut.ids ? cut.ids.has(r.x.id) : i < cut.n) : false);
    const last = rows.reduce((a, r, i) => (inside(r, i) ? i : a), -1);
    const items = rows.flatMap((r, i) => (i === last + 1 && last >= 0 ? [{ cut: true, x: { id: "cut" } }, r] : [r]));
    const pos = new Map(rows.map((r, i) => [r.x.id, i + 1]));
    const ld = ig.listDetail({
      id: "comp/rank/" + rid,
      items,
      key: (r) => String(r.x.id),
      head: (r) => (r.cut ? t(L("Bis hier für {n} qualifiziert", "Qualified for {n} down to here"), { n: cut.target.name }) : null),
      row: (r) => ({ cls: r.x.id === me() ? "c-rk me" : "c-rk", art: [h("em", null, String(pos.get(r.x.id))), mark(r.x)], title: r.x.name, sub: r.best ? t(L("Bester Platz: {p}", "Best finish: {p}"), { p: place(r.best) }) : "", side: h("b", null, nf(r.pts)) }),
      run: (r) => showClub(r.x.id),
      detail: (r) => [
        ig.panel(null, h("div", { class: "c-evhead" }, mark(r.x), h("div", null, h("b", null, r.x.name), h("small", null, (regions().find((k) => k.id === rid) || {}).name || "")), h("strong", null, place(pos.get(r.x.id)))), ig.big([{ label: L("Punkte", "Points"), value: nf(r.pts), sub: r.total !== r.pts ? t(L("{n} insgesamt", "{n} in total"), { n: nf(r.total) }) : "" }, { label: L("Titel", "Titles"), value: r.titles }, { label: L("Preisgeld", "Prize"), value: r.prize ? cash(r.prize) : "–" }].map((k) => ({ ...k, cls: "c-mid" })))),
        ig.panel(L("Diese Saison", "This season"), r.res.length ? h("div", { class: "c-top" }, r.res.map((k) => h("div", null, h("em", { class: k.r.placement === 1 ? "c-gold" : "" }, place(k.r.placement)), h("b", null, k.e.name), h("small", null, k.r.points ? "+" + k.r.points : "")))) : ig.line(L("Noch kein Event gespielt.", "No event played yet."), "dim"), h("div", { class: "c-formline" }, h("span", null, t(L("Form", "Form"))), pips(form(r.x.id, 8)))),
        btns(ig.btn2("comp/rank/club", "users", L("Club ansehen", "View club"), () => showClub(r.x.id))),
      ],
    });
    const r0 = regions().find((k) => k.id === rid) || {};
    return { left: { nodes: [h("div", { class: "c-pick mv" }, h("button", { class: "g-btn2", "data-focus-key": "comp/region/prev", onclick: () => turnRegion(page, -1) }, ctx.icon("back", 20)), h("b", null, r0.name || ""), h("button", { class: "g-btn2 c-flip", "data-focus-key": "comp/region/next", onclick: () => turnRegion(page, 1) }, ctx.icon("back", 20))), rows.length ? h("div", { class: "c-under" }, ig.scroll("comp/rank", ld.list)) : ig.empty("globe", L("Keine Clubs", "No clubs"))] }, right: { nodes: rows.length ? [ld.detail] : [] } };
  };

  // ------------------------------------------------------------------ the World Cup

  const wcTeam = (id, label) => (id == null ? h("span", null, label || "–") : h("span", null, mark(club(id)), nameOf(club(id))));
  const FEED = { "K-qf1": ["A1", "B2"], "K-qf2": ["C1", "D2"], "K-qf3": ["B1", "A2"], "K-qf4": ["D1", "C2"] };
  const wcPage = (page) => ({
    title: tl("World Cup"),
    view: () => {
      const c = S().intl.cup;
      const slot = (id, from) => {
        const s = c.slots.find((x) => x.id === id);
        if (!s) return null;
        const feeds = safe(() => g("WC_FEEDS")[id].map((x) => tl(x)), null) || FEED[id] || ["–", "–"];
        const side = (tid, i) => ({ team: tid != null ? club(tid) : null, me: S().intl.side && S().intl.side.teamId === tid ? tid : null, label: feeds[i], score: s.score ? s.score[i] : null, win: s.winner != null && s.winner === tid });
        const f = fixtureOf(s.fixtureId);
        return { key: "comp/wc/" + id, id, from: from || [], done: s.winner != null, live: s.live, a: side(s.teamA, 0), b: side(s.teamB, 1), meta: day(s.date), run: f && f.played ? () => page.open(matchPage(f)) : null };
      };
      const third = slot("K-third");
      return {
        title: call("cupText", c) || tl("World Cup"), sub: tl("Knockout"),
        full: [bracket({ id: "comp/wc", cols: [{ title: tl("Quarter-finals"), list: ["K-qf1", "K-qf2", "K-qf3", "K-qf4"].map((x) => slot(x)).filter(Boolean) }, { title: tl("Semi-finals"), list: [slot("K-sf1", ["K-qf1", "K-qf2"]), slot("K-sf2", ["K-qf3", "K-qf4"])].filter(Boolean) }, { title: tl("Final"), list: [Object.assign(slot("K-final", ["K-sf1", "K-sf2"]) || {}, { y: 0.5 }), third ? Object.assign(third, { y: 0.86, meta: `${tl("Third place")} · ${third.meta}` }) : null].filter((x) => x && x.id) }] })],
      };
    },
  });
  const wcView = (page) => {
    const x = S().intl;
    const c = x.cup;
    const wcTable = (gr) => ig.table([{ label: "#", w: "34px" }, { label: L("Nation", "Nation"), left: true }, { label: L("Serien", "Series"), w: "84px" }, { label: L("Spiele", "Games"), w: "84px" }, { label: L("Pkt", "Pts"), w: "56px" }], gr.table.map((r, i) => ({ me: x.side && x.side.teamId === r.teamId, key: "comp/wcg/" + r.teamId, run: () => showClub(r.teamId), cells: [h("b", { class: i < 2 ? "c-in" : "" }, String(i + 1)), wcTeam(r.teamId), `${r.wins}:${r.losses}`, `${r.gamesFor}:${r.gamesAgainst}`, r.points] })));
    const items = [
      { id: "team", icon: "users", title: L("Nationalteam", "National team"), sub: x.side ? call("nationText", x.side.nation) || x.side.nation : x.offers.length ? t(L("{n} Angebote", "{n} offers"), { n: x.offers.length }) : "" },
      ...(c ? c.groups.map((gr) => ({ id: "g" + gr.id, gr, icon: "bracket", title: t(L("Gruppe {g}", "Group {g}"), { g: gr.id }), sub: gr.table.map((r) => nameOf(club(r.teamId))).join(", ") })) : []),
      c ? { id: "ko", icon: "trophy", title: L("K.-o.-Runde", "Knockout"), sub: `${day(c.slots.find((s) => s.id === "K-qf1") && c.slots.find((s) => s.id === "K-qf1").date)} – ${day(c.endDate)}` } : null,
      { id: "rank", icon: "globe", title: L("Weltrangliste", "World ranking"), sub: x.ranking[0] ? "1. " + (call("nationText", x.ranking[0].nation) || "") : "" },
      { id: "past", icon: "medal", title: L("Frühere World Cups", "Past World Cups"), sub: x.history.length ? String(x.history.length) : t(L("Noch keiner", "None yet")) },
    ].filter(Boolean);
    const ld = ig.listDetail({
      id: "comp/wc",
      items,
      key: (i) => i.id,
      row: (i) => ({ art: ctx.icon(i.icon, 30), title: i.title, sub: i.sub }),
      run: (i) => (i.id === "ko" ? page.open(wcPage(page)) : toRight()),
      detail: (i) => {
        if (i.gr) return ig.panel(i.title, wcTable(i.gr), h("div", { class: "c-mini", style: { marginTop: "16px" } }, c.slots.filter((s) => s.group === i.gr.id).map((s) => h("div", null, h("span", { class: s.winner != null && s.winner !== s.teamA ? "lose" : "" }, h("b", null, nameOf(club(s.teamA))), mark(club(s.teamA))), h("em", null, s.score ? s.score.join(":") : day(s.date)), h("span", { class: "c-rt" }, mark(club(s.teamB)), h("b", null, nameOf(club(s.teamB))))))));
        if (i.id === "ko") {
          const aw = c.awards || {};
          const who = (a) => a && ((C().players || []).find((p) => p && p.id === a.playerId) || {}).name;
          return [ig.panel(call("cupText", c), c.championId != null ? h("div", { class: "c-champ" }, mark(club(c.championId)), h("b", null, nameOf(club(c.championId))), h("small", null, tl("World champions"))) : ig.line(call("wcStageLine", x, c) || ""), who(aw.bestPlayer) || who(aw.topScorer) ? ig.kv([who(aw.bestPlayer) ? [tl("Player of the tournament"), who(aw.bestPlayer)] : null, who(aw.topScorer) ? [tl("Top scorer"), `${who(aw.topScorer)} · ${aw.topScorer.goals}`] : null]) : null), btns(ig.btn2("comp/wc/tree", "bracket", L("Tableau ansehen", "View bracket"), () => page.open(wcPage(page))))];
        }
        if (i.id === "rank") return ig.panel(i.title, ig.scroll("comp/wcrank", ig.table([{ label: "#", w: "44px" }, { label: L("Nation", "Nation"), left: true }, { label: L("Punkte", "Points"), w: "90px" }], x.ranking.map((r) => ({ me: r.nation === x.myNation, cells: [r.rank, h("span", null, ig.crest((S().flags || {})[r.nation] ? "flags/" + encodeURI(S().flags[r.nation]) : "", r.nation), call("nationText", r.nation) || r.nation), nf(r.points)] })))));
        if (i.id === "past") return x.history.length ? ig.panel(i.title, h("div", { class: "c-top" }, x.history.slice().reverse().map((r) => h("div", null, mark(club(r.championId)), h("b", null, nameOf(club(r.championId))), h("small", null, `${r.name} · ${t(L("gegen", "vs"))} ${nameOf(club(r.runnerUpId))}${r.myPlace ? " · " + t(L("Du: {p}", "You: {p}"), { p: place(r.myPlace.place) }) : ""}`))))) : ig.empty("trophy", tl("No World Cup has been played yet."), call("wcStageLine", x, c) || "");
        return wcTeamPanel(page, x, c);
      },
    });
    return { left: { nodes: [ig.scroll("comp/wc", ld.list)] }, right: { nodes: [ld.detail] } };
  };
  const wcTeamPanel = (page, x, c) => {
    const s = x.side;
    const now = c && c.current ? c : null;
    const names = (ids) => (ids || []).map((id) => (C().players || []).find((p) => p && p.id === id)).filter(Boolean);
    const press = (d) => (ig.act(d), setTimeout(page.load, 400));
    const record = x.record.length ? ig.panel(tl("Your record"), ig.kv(x.record.slice(-5).reverse().map((r) => [r.name, `${call("nationText", r.nation) || r.nation} · ${place(r.place)}`, r.met ? "good" : ""]))) : null;
    const flag = (n) => ig.crest((S().flags || {})[n] ? "flags/" + encodeURI(S().flags[n]) : "", n);
    if (!player() && x.offers.length && !(s && s.coach)) return [...x.offers.flatMap((o) => [ig.panel(tl("Federations want you"), h("div", { class: "c-evhead" }, flag(o.nation), h("div", null, h("b", null, call("nationText", o.nation) || o.nation), h("small", null, t(L("Ziel: {z}", "Target: {z}"), { z: o.targetLabel })))), ig.line(tl("The offer stands until {date}.", { date: ig.date(o.expires) }), "dim")), btns(ig.btn2("comp/wc/yes" + o.id, "check", L("Annehmen", "Accept"), () => press({ action: "wc-offer", oid: o.id, accept: "1" })), ig.btn2("comp/wc/no" + o.id, "close", L("Ablehnen", "Decline"), () => press({ action: "wc-offer", oid: o.id, accept: "0" })))]), record];
    if (!s) return [ig.panel(null, ig.line(call("wcStageLine", x, c) || tl("No World Cup has been played yet."))), record];
    const squad = names(s.squad);
    const said = s.coach ? (s.eliminated ? tl("Out of the tournament.") : "") : !s.named ? (now ? t(L("Der Coach nominiert am {d} {n} Spieler.", "The coach names {n} players on {d}."), { d: ig.date(now.squadDate), n: x.squadSize }) : "") : s.inSquad ? (s.starting ? tl("You are in the squad, and starting.") : tl("You are in the squad, on the bench for now.")) : tl("You were left out of the squad.");
    return [
      ig.panel(
        s.coach ? tl("Head coach") : L("Nationalteam", "National team"),
        h("div", { class: "c-evhead" }, flag(s.nation), h("div", null, h("b", null, call("nationText", s.nation) || s.nation), h("small", null, now ? call("cupText", now) + " · " + days(now.startDate, now.endDate) : call("wcStageLine", x, c) || "")), !s.coach && s.myRank ? h("strong", null, place(s.myRank)) : null),
        said ? ig.line(said) : null,
        !s.coach && !s.named && s.myRank ? ig.line(t(L("Aktuell bist du Nummer {n} unter den Spielern deines Landes.", "Right now you are number {n} among your country's players."), { n: s.myRank }), "dim") : null,
        s.target ? ig.kv([[L("Ziel des Verbands", "Federation's target"), s.target]]) : null
      ),
      squad.length ? ig.panel(L("Aufgebot", "Squad"), ig.table([{ label: L("Spieler", "Player"), left: true }, { label: L("Rating", "Rating"), w: "80px" }, { label: "", w: "110px" }], squad.map((p) => ({ me: p.isUser, key: "comp/sq/" + p.id, run: () => ig.act({ action: "player-detail", pid: p.id }), cells: [p.name, ig.rated(p), (s.lineup || []).includes(p.id) ? tl("Starts") : tl("Sub")] })))) : null,
      s.coach && now && now.stage !== "done" ? btns(ig.btn2("comp/wc/team", "users", L("Aufstellung", "Line-up"), () => ig.act({ action: "nat-manage" })), x.job && x.job.canResign ? ig.btn2("comp/wc/quit", "exit", L("Zurücktreten", "Resign"), async () => (await ask(L("Als Nationalcoach zurücktreten?", "Resign as national coach?"), "", L("Zurücktreten", "Resign"), "danger")) && press({ action: "wc-resign" })) : null) : null,
      record,
    ];
  };

  // ------------------------------------------------------------------ history and leaders

  const STATS = [["goals", L("Torjäger", "Top scorers"), "target"], ["assists", L("Vorlagen", "Assists"), "users"], ["mvps", L("MVPs", "MVPs"), "star"], ["saves", L("Paraden", "Saves"), "medal"]];
  const historyView = (page) => {
    const h0 = (C().seasonHistory || []).slice().reverse();
    const pl = (C().players || []).filter((p) => p && !p.retired);
    const user = pl.find((p) => p.id === C().userPlayerId);
    const items = [
      { id: "hd1", head: L("Diese Saison", "This season") },
      ...STATS.map(([k, title, icon]) => ({ id: k, k, title, icon })),
      { id: "hd2", head: L("Archiv", "Archive") },
      { id: "honours", icon: "trophy", title: player() ? L("Deine Karriere", "Your career") : L("Titel des Clubs", "Club honours"), sub: (C().honours || []).length ? t(L("{n} Erfolge", "{n} honours"), { n: C().honours.length }) : "" },
      ...h0.map((x) => ({ id: "s" + x.season, x, icon: "calendar", title: ig.seasonName(x.season), sub: x.startDate ? days(x.startDate, x.endDate) : "" })),
    ];
    const leaders = (k) => pl.slice().sort((a, b) => ((b.season || {})[k] || 0) - ((a.season || {})[k] || 0)).filter((p) => (p.season || {})[k] > 0).slice(0, 10);
    const ld = ig.listDetail({
      id: "comp/hist",
      items,
      key: (x) => x.id,
      head: (x) => x.head,
      row: (x) => {
        const top = x.k ? leaders(x.k)[0] : null;
        return { art: ctx.icon(x.icon, 30), title: x.title, sub: top ? top.name : x.sub, side: top ? h("b", null, top.season[x.k]) : null };
      },
      run: (x) => (x.x ? page.open(seasonPage(page, x.x)) : toRight()),
      detail: (x) => {
        if (x.k) return ig.panel(x.title, ig.table([{ label: "#", w: "40px" }, { label: L("Spieler", "Player"), left: true }, { label: L("Club", "Club"), w: "110px" }, { label: "", w: "64px" }], leaders(x.k).map((p, i) => ({ me: p.id === C().userPlayerId || p.teamId === me(), key: "comp/ld/" + p.id, run: () => ig.act({ action: "player-detail", pid: p.id }), cells: [i + 1, p.name, h("span", { class: "c-solo" }, mark(club(p.teamId))), h("b", null, p.season[x.k])] }))), leaders(x.k).length ? null : ig.line(tl("Nothing yet"), "dim"));
        if (x.x) return [...pastDetail(x.x), btns(ig.btn2("comp/hist/open", "bracket", L("Saison ansehen", "View season"), () => page.open(seasonPage(page, x.x))))];
        const sum = (k) => ((user && user.career && user.career[k]) || 0) + ((user && user.season && user.season[k]) || 0);
        return [
          user && player() ? ig.panel(user.name, ig.big([[L("Spiele", "Games"), "games"], [L("Tore", "Goals"), "goals"], [L("Vorlagen", "Assists"), "assists"], ["MVPs", "mvps"]].map(([label, k]) => ({ label, value: nf(sum(k)), cls: "c-mid" })))) : null,
          (C().honours || []).length ? ig.panel(L("Titel", "Honours"), h("div", { class: "c-top" }, C().honours.slice().reverse().map((x) => h("div", null, cup(/world/i.test(x) ? "worlds" : /major/i.test(x) ? "major" : "regional"), h("b", null, x))))) : ig.empty("trophy", L("Noch kein Titel", "No honours yet"), ""),
          user && player() ? btns(ig.btn2("comp/hist/me", "user", L("Ganzes Profil", "Full profile"), () => ig.act({ action: "player-detail", pid: user.id }))) : null,
        ];
      },
    });
    return { left: { nodes: [ig.scroll("comp/hist", ld.list)] }, right: { nodes: [ld.detail] } };
  };
  /** a finished season as the snapshot keeps it */
  const pastOf = (x) => ({ mine: (e) => (e.standings || []).find((r) => r.teamId === x.userTeamId), team: (id) => (x.teams || []).find((k) => k.id === id) || club(id) });
  const pastDetail = (x) => {
    const p = pastOf(x);
    const evs = (x.events || []).filter((e) => e && !e.mode);
    return [ig.panel(ig.seasonName(x.season), evs.length ? h("div", { class: "c-top" }, evs.map((e) => { const r = p.mine(e); const w = p.team(e.championId); return h("div", null, h("em", { class: r && r.placement === 1 ? "c-gold" : "" }, r ? place(r.placement) : "–"), h("b", null, e.name), e.championId != null ? h("small", null, mark(w), w.name || "") : null); })) : ig.line(L("Die Saison liegt im Archiv.", "The season is in the archive."), "dim"))];
  };
  const seasonPage = (page, x) => {
    const p = pastOf(x);
    let full = x;
    let pending = !(x.fixtures && x.teams);
    if (pending && window.hub && window.hub.getSeasonHistory) window.hub.getSeasonHistory(x.season).then((r) => { if (r && r.ok) full = r.record; pending = false; page.draw(); }, () => { pending = false; page.draw(); });
    const team = (id) => (full.teams || []).find((k) => k.id === id) || p.team(id);
    const evs = () => (full.events || []).filter(Boolean);
    let stat = "goals";
    const totals = () => {
      const by = new Map();
      const at = new Map((full.players || []).map((k) => [k.id, k]));
      for (const f of full.fixtures || []) for (const gm of f.games || []) for (const l of [...(gm.homeLines || []), ...(gm.awayLines || [])]) {
        const r = by.get(l.id) || { id: l.id, name: l.name, teamId: (at.get(l.id) || {}).teamId, games: 0, goals: 0, assists: 0, saves: 0, shots: 0 };
        r.games++;
        for (const k of ["goals", "assists", "saves", "shots"]) r[k] += Number(l[k]) || 0;
        by.set(l.id, r);
      }
      return [...by.values()];
    };
    return {
      title: ig.seasonName(x.season),
      parts: [{ id: "ev", title: L("Events", "Events") }, { id: "pl", title: L("Spieler", "Players") }],
      action: (a) => {
        if (a !== "aux" || page.part !== "pl") return false;
        const k = ["goals", "assists", "saves", "shots", "games"];
        stat = k[(k.indexOf(stat) + 1) % k.length];
        page.draw();
        return true;
      },
      hints: (v, part) => (part === "pl" ? [["aux", L("Sortieren", "Sort")]] : []),
      view: (v, part) => {
        const title = ig.seasonName(x.season);
        const sub = x.startDate ? days(x.startDate, x.endDate) : "";
        if (pending) return { title, sub, left: { nodes: [ig.empty("calendar", L("Wird geladen …", "Loading …"))] } };
        if (part === "pl") {
          const list = totals().sort((a, b) => b[stat] - a[stat]).slice(0, 60);
          const word = { goals: L("Tore", "Goals"), assists: L("Vorlagen", "Assists"), saves: L("Paraden", "Saves"), shots: L("Schüsse", "Shots"), games: L("Spiele", "Games") };
          return { title, sub, wide: true, left: { nodes: [ig.scroll("comp/past/pl", ig.panel(null, list.length ? ig.table([{ label: "#", w: "48px" }, { label: L("Spieler", "Player"), left: true }, { label: L("Club", "Club"), left: true }, ...Object.entries(word).map(([, label]) => ({ label, w: "104px" }))], list.map((r, i) => ({ me: r.id === full.userPlayerId, key: "comp/past/" + r.id, first: !i, run: () => ig.act({ action: "player-detail", pid: r.id }), cells: [i + 1, r.name, (team(r.teamId) || {}).name || "–", ...Object.keys(word).map((k) => (k === stat ? h("b", { class: "c-in" }, r[k]) : r[k]))] }))) : ig.line(L("Keine Spielerwerte gespeichert.", "No player numbers saved."), "dim")))] } };
        }
        const ld = ig.listDetail({
          id: "comp/past/ev" + x.season,
          items: evs(),
          key: (e) => String(e.id),
          row: (e) => { const r = (e.standings || []).find((k) => k.teamId === full.userTeamId); return { cls: "c-ev", art: e.mode ? h("b", { class: "c-mode" }, `${e.mode}v${e.mode}`) : cup(KIND[e.kind] || "regional"), title: e.name, sub: days(e.startDate, e.endDate), side: r ? h("b", { class: r.placement === 1 ? "c-gold" : "" }, place(r.placement)) : null }; },
          run: (e) => page.open(pastEvent(page, full, team, e)),
          detail: (e) => {
            const top = (e.standings && e.standings.length ? e.standings.map((r) => ({ id: r.teamId, p: r.placement, prize: r.prize })) : (e.placings || []).map((r) => ({ id: r.teamId, p: r.place, prize: r.prize }))).slice(0, 8);
            return [ig.panel(e.name, h("div", { class: "c-top" }, top.map((r) => h("div", { class: r.id === full.userTeamId ? "me" : "" }, h("em", { class: r.p === 1 ? "c-gold" : "" }, place(r.p)), mark(team(r.id)), h("b", null, nameOf(team(r.id))), h("small", null, r.prize ? cash(r.prize) : ""))))), (e.slots || []).length ? btns(ig.btn2("comp/past/tree", "bracket", L("Tableau ansehen", "View bracket"), () => page.open(pastEvent(page, full, team, e)))) : null];
          },
        });
        return { title, sub, left: { nodes: [ig.scroll("comp/past/ev", ld.list)] }, right: { nodes: [ld.detail] } };
      },
    };
  };
  const pastEvent = (page, full, team, e) => ig.history && ig.history.is(e) ? ig.history.eventPage(page, e, { fixtures: full.fixtures || [], team, me: full.userTeamId, season: full.season, events: full.events || [] }) : ({
    title: e.name,
    view: () => {
      const plan = call("bracketPlanFor", e) || [];
      const slots = (e.slots || []).filter((s) => s.id.startsWith(`E${e.id}P-`));
      const fx = new Map((full.fixtures || []).map((f) => [f.id, f]));
      if (!slots.length) return { title: e.name, full: [ig.empty("bracket", tl("No brackets were drawn for this event."))] };
      const cols = [];
      const ys = plan.map((x) => x.y);
      const lo = Math.min(...ys);
      const hi = Math.max(...ys);
      for (const s of slots) {
        const q = plan.find((x) => `E${e.id}P-${x.id}` === s.id) || { col: 0, y: 0 };
        const f = fx.get(s.fixtureId);
        const win = (id) => { const r = call("tieScore", s, id, full); return r ? r.won : null; };
        cols[q.col] = cols[q.col] || { title: "", list: [] };
        cols[q.col].list.push({ key: "comp/pm/" + s.id, id: s.id, from: [s.a && s.a.from, s.b && s.b.from].filter(Boolean), y: hi > lo ? (q.y - lo) / (hi - lo) : 0.5, done: s.winner != null, meta: [`Bo${s.bestOf || 5}`, f ? day(f.date) : null].filter(Boolean).join(" · "), a: { team: team(s.teamA), me: s.teamA === full.userTeamId ? s.teamA : null, score: win(s.teamA), win: s.winner === s.teamA }, b: { team: team(s.teamB), me: s.teamB === full.userTeamId ? s.teamB : null, score: win(s.teamB), win: s.winner === s.teamB }, run: f && f.played ? () => page.open(matchPage(f)) : null });
      }
      return { title: e.name, sub: days(e.startDate, e.endDate), full: [bracket({ id: "comp/ptree", cols: cols.filter(Boolean) })] };
    },
  });

  // ------------------------------------------------------------------ entering the 1v1 / 2v2 (managers)

  const entryPage = (page, e) => {
    const m = e.m;
    const n = e.mode;
    const squad = S().duels.squad || [];
    let sel = (m.entry || []).slice(0, n);
    const send = (action) => {
      const app = ig.$("#app");
      const old = ["duel-p1", "duel-p2"].map((id) => document.getElementById(id)).filter(Boolean);
      old.forEach((x) => x.remove());
      const box = h("div", { style: { display: "none" } }, sel.map((id, i) => h("input", { id: "duel-p" + (i + 1), value: String(id) })));
      app.append(box);
      ig.act({ action, mode: n });
      setTimeout(() => (box.remove(), page.sub && page.open && (page.sub = null), page.load()), 500);
    };
    return {
      title: L("Meldung", "Entry"),
      view: () => ({
        title: L("Meldung", "Entry"), sub: e.name,
        left: { title: n === 1 ? L("Wer spielt?", "Who plays?") : L("Welches Duo?", "Which duo?"), nodes: [h("div", { class: "g-cards g-rows" }, squad.map((p, i) => ig.row({ key: "comp/duel/" + p.id, i, first: !i, cls: sel.includes(p.id) ? "c-chosen" : "", title: p.name, sub: t(L("Rating {n}", "Rating {n}"), { n: p.rating }), side: sel.includes(p.id) ? ctx.icon("check", 26) : null, run: () => { sel = sel.includes(p.id) ? sel.filter((x) => x !== p.id) : sel.concat([p.id]).slice(-n); page.draw(); } })))] },
        bar: { say: [m.entryName ? [t(L("Gemeldet: ", "Entered: ")), h("strong", null, m.entryName)] : t(L("Noch nicht gemeldet", "Not entered yet"))], more: m.entry ? [ig.btn2("comp/duel/out", "close", L("Aussetzen", "Sit out"), () => send("duel-out"))] : [], cta: { key: "comp/duel/go", title: L("Melden", "Enter"), off: sel.length !== n, run: () => send("duel-save") } },
      }),
    };
  };

  // ------------------------------------------------------------------ the whole season (the tournaments plugin's calendar)

  /** the season as the tournaments plugin tells it: five acts with every event, its own and the game's; d: null without it */
  const sea = { d: null, key: "", n: 0, fresh: false, wait: false, show: "", keep: "", team: new Map() };
  const SX = () => (RLC.tournaments && RLC.tournaments.season) || null;
  /** what its answer hangs on: the day and how the tournaments stand */
  const seaKey = () => {
    const v = SX() ? safe(() => TR().view(), null) : null;
    return v ? [C().season, C().currentDate, v.list.map((c) => [c.id, c.status, c.userInvite || "", c.turn ? 1 : 0, c.day || 0])].join() : "";
  };
  const seaLoad = async () => {
    // without the plugin, or with its pages off in this career, the season is the game's alone
    if (!SX() || !safe(() => TR().view(), null)) return void (sea.d = null);
    // after an answer or a pick the list in the snapshot is old
    if (sea.fresh && ctx.game.refresh) await Promise.resolve(ctx.game.refresh()).catch(() => {});
    sea.fresh = false;
    const d = await TR().call("season").catch(() => null);
    sea.d = d && Array.isArray(d.acts) && d.acts.some((a) => a.events.length) ? d : null;
    sea.key = seaKey();
    sea.team.clear();
    sea.n++;
  };
  const seaMid = (r) => /^midweek/.test(r.kind || "");
  const seaHasMid = () => !!sea.d && (!!sea.d.midweek || sea.d.acts.some((a) => a.events.some(seaMid)));
  const seaName = (r) => (r.tier === "free" ? t(SX().text.TIER.free) : String(r.name || "").replace(/\s+20\d\d(?=$| )/, ""));
  const seaArt = (r, big) => (r.size && r.size < 3 ? h("b", { class: ["c-mode", big && "big"] }, `${r.size}v${r.size}`) : cup(r.kind === "worldcup" ? "worldcup" : r.tier === "rlcs-top" || r.tier === "intl" ? "major" : "regional"));

  /** a row of the plugin's events, in the look of the game's own */
  const seaRow = (r) => {
    const free = r.tier === "free";
    const m = r.mine ? r.mine.state : null;
    const side = free
      ? null
      : r.status === "live"
        ? tag(L("Läuft", "Live"), "hot")
        : r.status === "done"
          ? m === "played" && r.mine.place
            ? h("b", { class: r.mine.place === 1 ? "c-gold" : "" }, place(r.mine.place))
            : h("span", { class: "c-dim" }, "–")
          : r.turn
            ? tag(L("Draft", "Draft"), "hot")
            : m === "invited"
              ? tag(L("Einladung", "Invitation"), "hot")
              : m === "in"
                ? tag(L("Dabei", "Entered"), "good")
                : r.inDays >= 0 && r.inDays < 60
                  ? h("span", { class: "c-dim" }, ig.when(r.inDays))
                  : null;
    return { cls: r.status === "done" ? "c-ev past" : "c-ev", art: free ? ctx.icon("calendar", 30) : seaArt(r), title: seaName(r), sub: [days(r.start, r.end), free ? null : SX().rosterText(r) || SX().where(r)].filter(Boolean).join(" · "), side };
  };
  /** the user's own team at an event with drafted teams or selections: asked once, its line joins the others when it is known */
  const seaTeam = (r, kv) => {
    if (!r.open || !r.roster || r.roster === "camps") return;
    const say = (names) => names && kv.isConnected && kv.append(...ig.kv([[L("Dein Team", "Your team"), names]]).children);
    if (!sea.team.has(r.open))
      sea.team.set(
        r.open,
        TR().call("detail", { id: r.open }).then((d) => {
          const x = d && d.mixed ? d.mixed.teams.find((k) => k.mine) : null;
          return x ? x.players.map((p) => p.name).join(", ") || x.name : "";
        }).catch(() => "")
      );
    // the panel may be drawn again before the answer is there: every drawing waits for the same one
    sea.team.get(r.open).then(say);
  };
  /** accept or decline an invitation; a captain's yes leads into the draft */
  const seaAnswer = async (page, r, yes) => {
    const res = await TR().call("invite", { id: r.open, yes }).catch(() => null);
    if (res && res.ok) ctx.ui.toast(t(yes ? L("Zugesagt", "Accepted") : L("Abgesagt", "Declined")), "success");
    else ctx.ui.toast(t(L("Das geht nicht mehr.", "That is no longer possible.")), "error");
    sea.fresh = true;
    sea.keep = r.id;
    await page.load();
    if (res && res.ok && yes && res.draft) page.open(tourPage(page, r.open, "teams"));
  };
  /** what a press on a row shows: the tournament, the World Cup, another plugin's page */
  const seaOpen = (page, r, part) => {
    if (r.open) return page.open(tourPage(page, r.open, part));
    if (r.kind === "worldcup") return page.go("cup");
    const e = r.source === "plugin" ? (call("calEventList") || []).find((k) => k && k.rlcEvent && r.id.endsWith(`${k.rlcEvent.owner}:${k.rlcEvent.id}`)) : null;
    return e ? openEvent(page, e) : toRight();
  };
  const seaDetail = (page, r) => {
    const sx = SX();
    const T = sx.text;
    if (r.tier === "free") return [ig.panel(T.TIER.free, h("b", { class: "c-date" }, days(r.start, r.end)), ig.line(T.ABOUT.free, "dim")), RLC.shell.tabs.has("tournaments.main") ? btns(ig.btn2("comp/sea/host", "trophy", L("Turnier hosten", "Host a tournament"), () => ((wanted.host = true), ig.openPage("tournaments.main")))) : null];
    const m = r.mine ? r.mine.state : null;
    const invited = m === "invited";
    const stat = r.status === "live" ? t(L("Läuft", "Live")) : r.status === "done" ? t(L("Beendet", "Finished")) : ig.when(r.inDays);
    const rule = r.rule && r.rule.limit != null ? (Array.isArray(r.rule.limit) ? t(L("Rookies bis {a}, Veteranen ab {b} Jahren.", "Rookies up to {a}, veterans from {b} years."), { a: r.rule.limit[0], b: r.rule.limit[1] }) : r.rule.ages === "max" ? t(L("Alterslimit: {n} Jahre.", "Age limit: {n} years."), { n: r.rule.limit }) : t(L("Ab {n} Jahren.", "From {n} years on."), { n: r.rule.limit })) : "";
    const about = [r.camps && r.camps.length === 2 ? `${r.camps[0]} – ${r.camps[1]}.` : "", sx.aboutText(r), rule].filter(Boolean).join(" ");
    const state = invited ? L("Deine Antwort fehlt noch.", "Your answer is still open.") : r.turn ? L("Der Draft wartet auf dich.", "The draft waits for you.") : m === "in" && r.status !== "done" ? L("Du bist dabei.", "You are in.") : r.source === "planned" && r.from ? t(L("Das Feld steht ab {d}.", "The field is set from {d}."), { d: day(r.from) }) : "";
    const format = sx.formatText(r);
    const facts = ig.kv([
      [L("Art", "Kind"), [r.debut ? t(L("Neu", "New")) : null, t(T.TIER[r.tier] || T.TIER.region), sx.rosterText(r)].filter(Boolean).join(" · ")],
      [L("Austragung", "Where"), sx.where(r)],
      format ? [L("Format", "Format"), format] : null,
      r.size ? [L("Feld", "Field"), r.teams ? `${r.teams} × ${r.size}v${r.size}` : `${r.size}v${r.size}`] : null,
      r.prize ? [L("Preisgeld", "Prize pool"), cash(r.prize)] : null,
      r.status === "live" && r.day && r.day > sea.d.today ? [L("Nächster Spieltag", "Next match day"), day(r.day)] : null,
      r.status === "done" && r.champion ? [L("Sieger", "Champion"), r.champion] : null,
    ]);
    seaTeam(r, facts);
    return [
      ig.panel(
        null,
        h("div", { class: "c-evhead" }, seaArt(r, true), h("div", null, h("b", null, seaName(r)), h("small", null, `${days(r.start, r.end)} · ${stat}`)), m === "played" && r.mine.place ? h("strong", { class: r.mine.place <= 3 ? "c-gold" : "" }, place(r.mine.place)) : null),
        about ? ig.line(about, "dim") : null,
        facts,
        state ? ig.line(state) : null
      ),
      btns(
        invited ? [ig.btn2("comp/sea/y", "check", r.roster === "draft" ? L("Zusagen und draften", "Accept and draft") : L("Zusagen", "Accept"), () => seaAnswer(page, r, true)), ig.btn2("comp/sea/n", "close", L("Absagen", "Decline"), () => seaAnswer(page, r, false))] : null,
        r.turn && !invited ? ig.btn2("comp/sea/draft", "users", L("Zum Draft", "To the draft"), () => seaOpen(page, r, "teams")) : null,
        r.open || r.kind === "worldcup" || r.source === "plugin" ? ig.btn2("comp/sea/open", "bracket", L("Turnier ansehen", "View tournament"), () => seaOpen(page, r)) : null,
        seaMid(r) ? ig.btn2("comp/sea/mw", "chart", "Midweek Series", () => page.open(midweekPage())) : null
      ),
    ];
  };

  /** the Midweek Series: the points of the region's clubs, and its nights */
  const midweekPage = () => ({
    title: "Midweek Series",
    view: () => {
      const d = sea.d || { acts: [] };
      const m = d.midweek;
      const nights = d.acts.flatMap((a) => a.events).filter(seaMid);
      const rows = m ? m.rows.concat(m.own && m.own.place > 8 ? [m.own] : []) : [];
      return {
        title: "Midweek Series",
        sub: m ? t(L("{n} von {of} Abenden gespielt", "{n} of {of} nights played"), { n: m.nights, of: m.of }) : "",
        left: { nodes: [m ? ig.scroll("comp/mw", ig.panel(null, ig.table([{ label: "#", w: "52px" }, { label: L("Team", "Team"), left: true }, { label: L("Punkte", "Points"), w: "110px" }], rows.map((x, i) => ({ me: x.own, first: !i, key: "comp/mw/" + x.teamId, run: () => showClub(x.teamId), cells: [x.place, h("span", null, mark(club(x.teamId)), x.name), h("b", null, String(x.points))] }))))) : ig.empty("chart", L("Noch kein Abend gespielt", "No night played yet"))] },
        right: {
          nodes: [
            ig.panel(
              L("Abende", "Nights"),
              nights.length ? ig.kv(nights.map((e) => [e.short || seaName(e), e.status === "done" ? e.champion || "–" : e.status === "live" ? t(L("Läuft", "Live")) : `${day(e.start)} · ${e.size}v${e.size}`])) : null,
              ig.line(L("Jeder Platz gibt Punkte: 10 für den Sieg, 7, 5, 3 und 1 fürs Mitspielen.", "Every place gives points: 10 for the win, 7, 5, 3 and 1 for playing."), "dim"),
              ig.line(L("Die besten acht spielen die Midweek Finals, gesetzt nach Punkten.", "The best eight play the Midweek Finals, seeded by points."), "dim")
            ),
          ],
        },
      };
    },
  });

  // ------------------------------------------------------------------ the page itself

  /** the rows of the season: under the five acts with the plugin's calendar, else the game's events under their splits */
  const seasonItems = (list) => {
    const items = [];
    if (C().historical) {
      // a recorded season: its splits, or one list (the seasons of one league)
      const NAME = { fall: L("Herbst", "Fall"), winter: L("Winter", "Winter"), spring: L("Frühling", "Spring") };
      const many = new Set(list.map((e) => e.split)).size > 1;
      let last = null;
      for (const e of list) {
        const word = (/fall|winter|spring/.exec(e.key || "") || [])[0];
        const now = !many || !e.key ? last : e.kind === "worlds" ? "end" : word || "s" + e.split;
        if (now !== last) items.push({ id: "part-" + now, head: now === "end" ? L("Saisonabschluss", "Season finale") : NAME[now] || t(L("Split {n}", "Split {n}"), { n: e.split }) });
        last = now;
        items.push(e);
      }
      // tournaments of your own beside it
      const more = sea.d ? sea.d.acts.flatMap((/** @type {any} */ x) => x.events).filter((/** @type {any} */ r) => r.source !== "game") : [];
      if (more.length) items.push({ id: "part-more", head: L("Weitere Turniere", "More tournaments") }, ...more.map((/** @type {any} */ r) => ({ id: r.id, sea: r })));
      return items;
    }
    if (!sea.d) {
      let split = null;
      for (const e of list) {
        const s = e.duel ? split : e.kind === "worlds" || e.kind === "lcq" ? "end" : e.split;
        if (s !== split) items.push({ id: "split" + s, head: s === "end" ? L("Saisonabschluss", "Season finale") : t(L("Split {n}", "Split {n}"), { n: s }) });
        split = s;
        items.push(e);
      }
      return items;
    }
    const used = new Set();
    for (const a of sea.d.acts) {
      if (!a.events.length) continue;
      items.push({ id: "act-" + a.key, head: SX().text.ACT[a.key] });
      for (const r of a.events) {
        // the game's own events keep their rows and their pages
        const n = r.source === "game" ? Number(r.id.slice(1)) : null;
        const e = n == null ? null : r.id[0] === "g" ? list.find((k) => !k.duel && k.id === n) : r.id[0] === "d" ? list.find((k) => k.duel && [k.m.open, k.m.finals].some((o) => o && o.id === n)) : null;
        if (e) used.add(e);
        items.push(!e ? { id: r.id, sea: r } : e.duel ? { ...e, id: r.id, name: r.name, at: [e.m.open, e.m.finals].find((o) => o && o.id === n) } : e);
      }
    }
    // an event of the game the calendar leaves out still has its row
    return items.concat(list.filter((e) => !used.has(e)));
  };
  const evKey = (e) => (e.sea ? e.sea.id : String(e.id));
  /** the rows, the one the page opens on, and the name of the list (for ig.pick) */
  const seasonList = () => {
    const list = strip();
    const items = seasonItems(list);
    const real = items.filter((e) => !e.head);
    const game = list.find((e) => running(live(e))) || list.find((e) => live(e).stage === "pending") || list[list.length - 1];
    // with the calendar: a decision that waits, what runs, what comes (the plugin's own order)
    const f = sea.d ? sea.d.focus : null;
    const now = (f && real.find((e) => (e.sea ? e.sea.id : e.duel ? e.id : "g" + e.id) === f)) || (game && real.find((e) => e === game || (e.duel && game.duel && e.mode === game.mode && e.at && e.at.id === live(game).id))) || real[0];
    return { items, now, id: "comp/ev/" + C().season + "/" + (now ? evKey(now) : "") };
  };
  /** from the calendar to a row of the season's list */
  const toRow = (page, key) => {
    const l = seasonList();
    ig.pick(l.id, key);
    if (l.now) seen.add(evKey(l.now));
    sea.show = key;
    page.home();
    page.go("events");
  };
  const seasonView = (page) => {
    const l = seasonList();
    const now = l.now;
    if (!now) return leagueView(page);
    // after the player's own answer the selection stays on that event, whatever comes next now
    if (sea.keep && l.items.some((e) => !e.head && evKey(e) === sea.keep)) {
      ig.pick(l.id, sea.keep);
      seen.add(evKey(now));
      sea.show = sea.keep;
    }
    sea.keep = "";
    const ld = ig.listDetail({
      id: l.id,
      items: l.items,
      key: evKey,
      head: (e) => e.head,
      row: (e) => (e.sea ? seaRow(e.sea) : eventRow(e)),
      run: (e) => (e.sea ? seaOpen(page, e.sea, e.sea.turn ? "teams" : "") : page.open(eventPage(page, e))),
      detail: (e) => (e.sea ? seaDetail(page, e.sea) : [...eventDetail(e).filter(Boolean), btns(ig.btn2("comp/ev/open", "bracket", L("Tableau ansehen", "View bracket"), () => page.open(eventPage(page, e))), e.duel && e.m.canChange && !S().duels.playerCareer ? ig.btn2("comp/ev/entry", "edit", e.m.entry ? L("Meldung ändern", "Change entry") : L("Melden", "Enter"), () => page.open(entryPage(page, e))) : null)]),
    });
    const rowOf = (key) => [...ld.list.querySelectorAll("[data-focus-key]")].find((b) => b.dataset.focusKey === `${l.id}/${key}`);
    // the event that runs or comes next is where the page opens
    const start = rowOf(evKey(now));
    if (start && !seen.has(evKey(now))) {
      seen.add(evKey(now));
      ld.list.querySelectorAll("[data-focus-default]").forEach((x) => x.removeAttribute("data-focus-default"));
      start.setAttribute("data-focus-default", "1");
      start.dispatchEvent(new Event("focus"));
      sea.show = evKey(now);
    }
    // that row in sight and selected: the list is long. Drawn again before it happened, the next drawing does it
    const show = sea.show ? rowOf(sea.show) : null;
    if (show)
      setTimeout(() => {
        if (!show.isConnected) return;
        show.scrollIntoView({ block: "center" });
        if (!ctx.input.pointer) ctx.focus.mark(show, true, true);
        sea.show = "";
      }, 30);
    else sea.show = "";
    return { left: { nodes: [ig.scroll("comp/ev", ld.list)] }, right: { nodes: [ld.detail] } };
  };
  const seen = new Set();
  /** a league without RLCS events: the table and the rounds */
  const leagueView = (page) => {
    const rows = S().table || [];
    const c = C();
    const nextR = (c.fixtures || []).filter((f) => f && !f.played).sort((a, b) => (a.round || 0) - (b.round || 0))[0];
    if (page.round == null) page.round = nextR ? nextR.round || 0 : 0;
    const max = Math.max(0, ...(c.fixtures || []).map((f) => f.round || 0));
    const list = (c.fixtures || []).filter((f) => (f.round || 0) === page.round);
    const turn = (n) => ((page.round = Math.max(0, Math.min(max, page.round + n))), page.draw());
    return {
      left: { nodes: [ig.scroll("comp/league", ig.panel(null, ig.table([{ label: "#", w: "40px" }, { label: L("Team", "Team"), left: true }, { label: L("Sp", "P"), w: "56px" }, { label: L("S", "W"), w: "56px" }, { label: L("N", "L"), w: "56px" }, { label: L("Tore", "Goals"), w: "96px" }, { label: L("Pkt", "Pts"), w: "60px" }], rows.map((r, i) => ({ me: r.teamId === me(), key: "comp/lt/" + r.teamId, first: !i, run: () => showClub(r.teamId), cells: [i + 1, h("span", null, mark(club(r.teamId)), club(r.teamId).name), r.played, (r.wins || 0) + (r.otWins || 0), (r.losses || 0) + (r.otLosses || 0), `${r.goalsFor}:${r.goalsAgainst}`, h("b", null, r.points)] })))))] },
      right: { nodes: [h("div", { class: "c-pick mv" }, h("button", { class: "g-btn2", "data-focus-key": "comp/rd/prev", onclick: () => turn(-1) }, ctx.icon("back", 20)), h("b", null, t(L("Runde {n}", "Round {n}"), { n: page.round + 1 })), h("button", { class: "g-btn2 c-flip", "data-focus-key": "comp/rd/next", onclick: () => turn(1) }, ctx.icon("back", 20))), ig.panel(null, h("div", { class: "c-mini" }, list.map((f) => { const [a, b] = winsOf(f); return h("div", { class: f.homeId === me() || f.awayId === me() ? "mine" : "" }, h("span", null, h("b", null, nameOf(club(f.homeId))), mark(club(f.homeId))), h("em", null, f.played ? `${a}:${b}` : day(f.date)), h("span", { class: "c-rt" }, mark(club(f.awayId)), h("b", null, nameOf(club(f.awayId))))); })))] },
    };
  };

  const season = own("hub.season", {
    place: "cups",
    mid: true,
    every: 1e9,
    title: L("Saison", "Season"),
    load: async () => (await seaLoad(), {}),
    // the game's data is at hand: the page follows it, nothing is asked again and again
    sig: () => {
      const c = C();
      const sim = simOn();
      // the plugin's calendar is asked again when the day or one of its tournaments moved on
      if (SX() && !sea.wait && !season.busy && season.v != null && seaKey() !== sea.key) {
        sea.wait = true;
        setTimeout(() => ((sea.wait = false), season.load()), 0);
      }
      return { q: sea.n, d: c.currentDate, s: c.season, n: (c.fixtures || []).reduce((a, f) => a + (f && f.played ? 1 : 0), 0), e: events().map((e) => e.stage + (e.slots || []).filter((s) => s.winner != null).length).join(), u: S().duels ? S().duels.modes.map((m) => [m.entry, m.open && m.open.stage, m.finals && m.finals.stage]) : 0, w: S().intl ? [S().intl.offers.length, S().intl.cup && S().intl.cup.stage, S().intl.side && S().intl.side.coach] : 0, note: S().notes, sim: sim ? [sim.done, sim.why, sim.results.length] : 0 };
    },
    sub: (v, part) => {
      const race = call("racePoints");
      const all = part === "events" && sea.d ? sea.d.totals : null;
      return [ig.seasonName(C().season), ig.date(C().currentDate), race && events().length && (!C().historical || race.of(me())) ? t(race.of(me()) === 1 ? L("1 Punkt", "1 point") : L("{n} Punkte", "{n} points"), { n: nf(race.of(me())) }) : null, all ? t(L("{n} Events", "{n} events"), { n: all.events }) : null, all && all.titles ? t(all.titles === 1 ? L("1 Titel", "1 title") : L("{n} Titel", "{n} titles"), { n: all.titles }) : all && all.best ? t(L("bester Platz: {p}", "best place: {p}"), { p: place(all.best) }) : null].filter(Boolean).join(" · ");
    },
    // a league without RLCS events keeps its table in front, the calendar's events come after it
    parts: () => [!strip().length && sea.d ? { id: "table", title: L("Tabelle", "Table") } : null, { id: "events", title: L("Events", "Events") }, { id: "cal", title: L("Kalender", "Calendar") }, { id: "matches", title: L("Matches", "Matches") }, { id: "rank", title: L("Rangliste", "Standings") }, S().intl && !C().historical ? { id: "cup", title: L("World Cup", "World Cup"), badge: !player() && S().intl.offers.length } : null, { id: "hist", title: L("Verlauf", "History") }].filter(Boolean),
    view: (v, part, page) => ({ table: leagueView, cal: calendarView, matches: matchesView, rank: rankingView, cup: wcView, hist: historyView })[part]?.(page) || seasonView(page),
    action: (a, page) => {
      const n = a === "aux" ? -1 : a === "aux2" ? 1 : 0;
      if (!n) return false;
      if (page.part === "events") return n < 0 && seaHasMid() ? (page.open(midweekPage()), true) : false;
      if (page.part === "cal") return (cal.month += n), (cal.day = ""), page.draw(), true;
      if (page.part === "rank") return turnRegion(page, n), true;
      return false;
    },
    hints: (v, part) => (part === "events" ? (seaHasMid() ? [["aux", L("Midweek Series", "Midweek Series")]] : []) : part === "cal" ? [["aux", L("Monat zurück", "Previous month")], ["aux2", L("Monat vor", "Next month")]] : part === "rank" ? [["aux", L("Region zurück", "Previous region")], ["aux2", L("Region vor", "Next region")]] : []),
    back: (page) => {
      // from a day's buttons back to the day
      const c = ctx.focus.current;
      if (page.part !== "cal" || !c || !c.closest || !c.closest(".g-right") || ctx.input.pointer) return false;
      const b = keyed("comp/cal/" + cal.day);
      if (b) ctx.focus.mark(b, true);
      return !!b;
    },
  });

  // ------------------------------------------------------------------ titles

  const T = () => RLC.titles;
  /** a title in its own colours and with its effect */
  const titled = (x, cls) => {
    if (!x) return null;
    const own = T().tone(x) === "own" ? T().look(x) : null;
    return h("span", { class: ["c-t", T().tone(x) === "gold" && "gold", x.fx && x.fx !== "none" && "titles-fx-" + x.fx, cls], style: x.fx && x.fx !== "none" ? null : own }, x.display || x.text || "");
  };
  const tt = { who: null, q: "", group: "all", list: null, total: 0, seq: 0, busy: false, look: null };
  const nameCard = (name, title, before) => h("div", { class: ["c-plate c-name mv", String(name || "").length > 13 && "long"] }, h("b", null, before ? h("em", null, `[${before}]`) : null, name), title || h("span", { class: "none" }, t(L("Kein Titel", "No title"))));
  const titleWho = (v) => v.players.find((p) => p.id === tt.who) || v.players.find((p) => p.isUser) || v.players[0];
  const setPlate = (p, x) => {
    const el = ig.$("#ig .ig-screen:not(.out) .c-name");
    if (!el) return;
    el.querySelectorAll(":scope > span").forEach((n) => n.remove());
    el.append(titled(x) || h("span", { class: "none" }, t(L("Kein Titel", "No title"))));
  };
  const searchTitles = async (page, more) => {
    const seq = ++tt.seq;
    tt.busy = true;
    const r = await T().call("catalog", { q: tt.q, group: tt.group, offset: more ? tt.list.length : 0, limit: 60 }).catch(() => null);
    if (seq !== tt.seq) return;
    tt.busy = false;
    tt.list = more ? tt.list.concat((r && r.items) || []) : (r && r.items) || [];
    tt.total = (r && r.total) || 0;
    page.draw();
  };
  const pickTitle = (page, p, key) => page.do(() => T().call("pick", { playerId: p.id, key }).then((r) => { if (r && r.ok === false) throw new Error(t(L("Das ging nicht.", "That did not work."))); }), L("Gespeichert, ab dem nächsten Match", "Saved, from the next match on"));

  const customPage = (page, old) => {
    const at = old ? { n: old.n, text: old.text, color: old.colorIndex || 0, fx: old.fx || "none" } : { n: null, text: "", color: 0, fx: "none" };
    const now = () => {
      const c = page.v.colors.find((x) => x.i === at.color) || page.v.colors[0];
      return { kind: "custom", display: at.text || t(L("Dein Text", "Your text")), color: c.c, glow: c.g, fx: at.fx };
    };
    return {
      title: old ? L("Titel ändern", "Edit title") : L("Eigener Titel", "Own title"),
      view: (v) => ({
        title: old ? L("Titel ändern", "Edit title") : L("Eigener Titel", "Own title"),
        left: {
          nodes: [
            nameCard(titleWho(v).name, titled(now())),
            ig.row({ key: "comp/ct/text", first: true, art: ctx.icon("edit", 30), title: at.text || L("Text eingeben", "Enter a text"), sub: t(L("Höchstens {n} Zeichen", "Up to {n} characters"), { n: v.maxText }), run: async () => { const x = await write({ title: L("Dein Titel", "Your title"), value: at.text, max: v.maxText, ok: L("Übernehmen", "Apply") }); if (x != null) { at.text = x; page.draw(); } } }),
            ig.panel(L("Effekt", "Effect"), h("div", { class: "c-fxs" }, T().FX.map((f) => h("button", { class: ["g-btn2", at.fx === f.k && "on"], "data-focus-key": "comp/ct/fx/" + f.k, onclick: () => ((at.fx = f.k), page.draw()) }, h("span", { class: f.k === "none" ? "" : "titles-fx-" + f.k }, t(f.l)))))),
          ],
        },
        right: { nodes: [ig.panel(L("Farbe", "Colour"), h("div", { class: "c-swatch" }, v.colors.map((c) => h("button", { class: at.color === c.i ? "on" : "", title: t(L(c.de, c.en)), "data-focus-key": "comp/ct/c/" + c.i, onclick: () => ((at.color = c.i), page.draw()) }, h("i", { style: { background: "#" + (c.c || "e8e8eb"), boxShadow: c.g && c.g !== "000000" ? `0 0 10px #${c.g}` : "none" } })))), h("p", { class: "g-line dim", style: { marginTop: "14px" } }, t(L((v.colors.find((c) => c.i === at.color) || {}).de || "", (v.colors.find((c) => c.i === at.color) || {}).en || ""))))] },
        bar: {
          say: [at.fx !== "none" ? t(L("Farben vom Effekt", "Colours by the effect")) : t(L("Unter deinem Namen", "Under your name"))],
          more: old ? [ig.btn2("comp/ct/del", "trash", L("Löschen", "Delete"), async () => { if (await ask(L("Titel löschen?", "Delete the title?"), old.text, L("Löschen", "Delete"), "danger")) { page.sub = null; page.do(() => T().call("customDelete", { n: old.n })); } })] : [],
          cta: { key: "comp/ct/save", title: L("Speichern", "Save"), off: !at.text, run: async () => { const r = await T().call("customSave", { n: at.n, text: at.text, color: at.color, fx: at.fx }).catch((e) => ({ error: e.message })); if (!r || r.error) return ctx.ui.toast(t(r && r.error === "full" ? L("Alle Plätze sind belegt.", "Every slot is taken.") : L("Dieser Text geht nicht.", "This text does not work.")), "error"); page.sub = null; page.do(async () => {}, L("Titel gespeichert", "Title saved")); } },
        },
      }),
    };
  };

  own("titles.pick", {
    place: "garage",
    mid: 0.05,
    when: () => !!RLC.titles && !!ig.career(),
    title: L("Titel", "Titles"),
    every: 30000,
    load: () => T().call("view"),
    parts: () => [{ id: "mine", title: L("Verdient", "Earned") }, { id: "all", title: L("Alle Titel", "All titles") }, { id: "own", title: L("Eigene", "Own") }, { id: "todo", title: L("Herausforderungen", "Challenges") }],
    sub: (v) => (v && v.players && v.players.length ? t(L("Für {n}", "For {n}"), { n: titleWho(v).name }) : ""),
    sig: (v) => [v, T().challenges(), tt.busy],
    view: (v, part, page) => {
      if (!v || !v.players || !v.players.length) return { left: { nodes: [ig.empty("star", L("Keine Titel", "No titles"), t(L("Titel gibt es für deinen Club.", "Titles are for your club.")))] } };
      const p = titleWho(v);
      const on = T().shown(p);
      const plate = nameCard(p.name, titled(on));
      const state = (key) => (p.pick || "") === key;
      const about = (x, key, note) => [
        ig.panel(
          note || T().kindLabel(x) || L("Titel", "Title"),
          h("div", { class: "c-evhead" }, T().trophyOf(x) || null, h("div", null, h("b", null, titled(x)), x.year ? h("small", null, String(x.year)) : null)),
          x.fx && x.fx !== "none" ? ig.kv([[L("Effekt", "Effect"), (T().FX.find((f) => f.k === x.fx) || {}).l || x.fx]]) : null
        ),
        btns(state(key) ? ig.btn2("comp/tt/off", "close", L("Ablegen", "Take off"), () => pickTitle(page, p, "")) : ig.btn2("comp/tt/on", "check", L("Tragen", "Wear it"), () => pickTitle(page, p, key))),
      ];
      const left = (nodes, right) => ({ left: { nodes: [plate, ...nodes] }, right: { nodes: right ? [right] : [] } });
      const list = (id, items, o) => {
        const ld = ig.listDetail({ id: `comp/tt/${id}/${p.id}`, items, key: (x) => String(x.key), onPick: (x) => setPlate(p, x.auto || x.act ? on : x), ...o });
        return ld;
      };
      if (part === "mine") {
        const items = [{ key: "", auto: true, title: L("Automatisch", "Automatic") }, ...p.choices];
        const ld = list("mine", items, {
          row: (x) => (x.auto ? { cls: "c-tl", art: ctx.icon("star", 30), title: L("Automatisch", "Automatic"), sub: p.auto ? p.auto.display : t(L("Der beste Titel, sobald es einen gibt", "The best title once there is one")), side: state("") ? ctx.icon("check", 26) : null } : { cls: "c-tl", art: T().trophyOf(x) || ctx.icon("medal", 30), title: titled(x), sub: T().kindLabel(x), side: state(x.key) ? ctx.icon("check", 26) : null }),
          run: (x) => pickTitle(page, p, state(x.key) ? "" : x.key),
          detail: (x) => (x.auto ? ig.panel(L("Automatisch", "Automatic"), p.auto ? h("div", { class: "c-evhead" }, T().trophyOf(p.auto) || null, h("div", null, h("b", null, titled(p.auto)))) : null, ig.line(L("Zeigt immer den grössten Titel, den der Spieler gewonnen hat.", "Always shows the biggest title the player has won."), "dim")) : about(x, x.key)),
        });
        return left([ig.scroll("comp/tt/mine", ld.list)], ld.detail);
      }
      if (part === "own") {
        const items = [...(v.custom || []), (v.custom || []).length < v.maxCustom ? { key: "new", act: true } : null].filter(Boolean);
        const full = (x) => { const c = v.colors.find((k) => k.i === x.colorIndex) || v.colors[0]; return { ...x, kind: "custom", display: x.text, color: c.c, glow: c.g }; };
        const ld = list("own", items.map((x) => (x.act ? x : full(x))), {
          row: (x) => (x.act ? { cls: "c-tl", art: ctx.icon("edit", 30), title: L("Neuer Titel", "New title"), sub: L("Text, Farbe und Effekt selbst wählen", "Choose text, colour and effect") } : { cls: "c-tl", art: ctx.icon("star", 30), title: titled(x), side: state(x.key) ? ctx.icon("check", 26) : null }),
          run: (x) => (x.act ? page.open(customPage(page)) : pickTitle(page, p, state(x.key) ? "" : x.key)),
          detail: (x) => (x.act ? null : [...about(x, x.key, L("Eigener Titel", "Own title")), btns(ig.btn2("comp/tt/edit", "edit", L("Ändern", "Edit"), () => page.open(customPage(page, x))))]),
        });
        return left([ig.scroll("comp/tt/own", ld.list)], ld.detail);
      }
      if (part === "todo") {
        const items = T().challenges().map((e) => ({ ...e, key: e.id, display: e.title, fx: e.id, kind: "earned" }));
        const ld = list("todo", items, {
          row: (x) => ({ cls: "c-tl", art: ctx.icon(x.unlocked ? "check" : "target", 30), title: titled(x), sub: x.task, side: h("b", null, x.unlocked ? t(L("Geschafft", "Done")) : `${nf(Math.min(x.progress, x.goal))} / ${nf(x.goal)}`) }),
          run: (x) => { const c = p.choices.find((k) => k.fx === x.id && k.kind === "earned"); return x.unlocked && c ? pickTitle(page, p, c.key) : null; },
          detail: (x) => [ig.panel(x.unlocked ? L("Freigeschaltet", "Unlocked") : L("So bekommst du ihn", "How to get it"), h("div", { class: "c-evhead" }, h("div", null, h("b", null, titled(x)))), ig.line(x.task), ig.meter(L("Fortschritt", "Progress"), Math.min(1, x.progress / (x.goal || 1)), `${nf(Math.min(x.progress, x.goal))} / ${nf(x.goal)}`), ig.line(L("Zählt nur in Matches mit dem Hub.", "Only matches with the hub count."), "dim"))],
        });
        return left([ig.scroll("comp/tt/todo", ld.list)], ld.detail);
      }
      if (!tt.list && !tt.busy) searchTitles(page);
      const items = [{ key: "find", act: true }, { key: "group", act: true }, ...(tt.list || []), tt.list && tt.list.length < tt.total ? { key: "more", act: true } : null].filter(Boolean);
      const ld = list("all", items, {
        row: (x) =>
          x.key === "find" && x.act ? { cls: "c-tl", art: ctx.icon("search", 30), title: tt.q || L("Titel suchen", "Search titles"), sub: tt.busy ? L("Sucht …", "Searching …") : t(L("{n} Titel", "{n} titles"), { n: nf(tt.total) }), side: null }
          : x.key === "group" && x.act ? { cls: "c-tl", art: ctx.icon("menu", 30), title: T().GROUP_NAME[tt.group], sub: L("Gruppe", "Group") }
          : x.key === "more" && x.act ? { title: L("Mehr anzeigen", "Show more"), sub: t(L("{a} von {n}", "{a} of {n}"), { a: tt.list.length, n: nf(tt.total) }) }
          : { cls: "c-tl", title: titled(x), sub: T().kindLabel(x), side: state(x.key) ? ctx.icon("check", 26) : null },
        run: async (x) => {
          if (!x.act) return pickTitle(page, p, state(x.key) ? "" : x.key);
          if (x.key === "more") return searchTitles(page, true);
          if (x.key === "group") {
            const keys = ["all", ...v.groups.map((k) => k.id || k)];
            const i = await ctx.ui.choice({ title: L("Gruppe", "Group"), options: keys.map((k, n) => ({ label: T().GROUP_NAME[k] || k, value: n + 1, tag: k === tt.group ? L("Aktuell", "Current") : null })) });
            if (!i) return;
            tt.group = keys[i - 1];
          } else {
            const q = await write({ title: L("Titel suchen", "Search titles"), value: tt.q, max: 32, ok: L("Suchen", "Search") });
            if (q == null) return;
            tt.q = q;
          }
          searchTitles(page);
        },
        detail: (x) => (x.act ? null : about(x, x.key)),
      });
      return left([ig.scroll("comp/tt/all", ld.list)], ld.detail);
    },
    action: (a, page) => {
      if (a !== "aux" || !page.v || (page.v.players || []).length < 2) return false;
      const list = page.v.players;
      tt.who = list[(list.indexOf(titleWho(page.v)) + 1) % list.length].id;
      page.draw();
      return true;
    },
    hints: (v) => ((v.players || []).length > 1 ? [["aux", L("Spieler wechseln", "Switch player")]] : []),
  });

  // ------------------------------------------------------------------ the clan tag

  const K = () => RLC.clanTag;
  const clanDo = async (page, args, ok, name) => {
    const r = await K().change(args).catch((e) => ({ error: e.message }));
    if (!r || !r.ok || r.refused) {
      ctx.ui.toast((name ? name + ": " : "") + K().text((r && (r.reason || r.error)) || "Unavailable", r && r.days != null ? { n: r.days } : undefined), "error");
      return false;
    }
    if (ok) ctx.ui.toast(text(ok), "success");
    K().changed();
    await page.load();
    return true;
  };
  const clanForm = (page, o) => {
    const at = { team: !!o.team, tag: o.tag || "", name: o.name || (o.team ? club(me()).name : "") };
    const title = o.edit ? L("Clan bearbeiten", "Edit clan") : L("Clan gründen", "Create clan");
    return {
      title,
      view: (v) => ({
        title,
        left: {
          nodes: [
            nameCard(typeof v.me === "string" && v.me ? v.me : ((C().players || []).find((p) => p && p.id === C().userPlayerId) || {}).name || club(me()).name, h("span", { class: "none" }, at.name || t(L("Clanname", "Clan name"))), at.tag || "TAG"),
            // a team's clan carries the club's name
            h("div", { class: "g-cards g-rows" },
              ig.row({ key: "comp/cl/tag", first: true, art: ctx.icon("edit", 30), title: at.tag || L("Kürzel", "Tag"), sub: L("2 bis 4 Buchstaben oder Ziffern", "2 to 4 letters or digits"), run: async () => { const x = await write({ title: L("Kürzel", "Tag"), value: at.tag, max: 4, upper: true, ok: L("Übernehmen", "Apply") }); if (x != null) { at.tag = x; page.draw(); } } }),
              at.team ? null : ig.row({ key: "comp/cl/name", i: 1, art: ctx.icon("users", 30), title: at.name || L("Clanname", "Clan name"), sub: L("3 bis 32 Zeichen", "3 to 32 characters"), run: async () => { const x = await write({ title: L("Clanname", "Clan name"), value: at.name, max: 32, ok: L("Übernehmen", "Apply") }); if (x != null) { at.name = x; page.draw(); } } })
            ),
          ],
        },
        right: { nodes: !o.edit && (v.suggestions || []).length ? [ig.panel(L("Vorschläge", "Suggestions"), h("div", { class: "c-fxs" }, v.suggestions.slice(0, 9).map((s) => { const x = typeof s === "string" ? { tag: s } : s; return h("button", { class: ["g-btn2", at.tag === x.tag && "on"], "data-focus-key": "comp/cl/s/" + x.tag, onclick: () => ((at.tag = x.tag), x.name && !at.name && (at.name = x.name), page.draw()) }, x.tag); })))] : [] },
        bar: { say: [at.team ? t(L("Teamclan von {n}", "Team clan of {n}"), { n: (v.team && v.team.name) || club(me()).name }) : t(L("Eigener Clan", "Clan of your own"))], cta: { key: "comp/cl/save", title: o.edit ? L("Speichern", "Save") : L("Gründen", "Create"), off: at.tag.length < 2 || at.name.length < 3, run: async () => { if (await clanDo(page, { op: o.edit ? "edit" : "create", team: at.team, tag: at.tag, name: at.name }, o.edit ? L("Clan gespeichert", "Clan saved") : L("Clan gegründet", "Clan created"))) { page.home(); page.draw(); } } } },
      }),
    };
  };
  const clanInvite = (page) => {
    let q = "";
    let list = null;
    const find = async () => { const r = await K().view(q).catch(() => null); list = (r && r.candidates) || []; page.draw(); };
    find();
    return {
      title: L("Spieler einladen", "Invite players"),
      view: () => ({
        title: L("Spieler einladen", "Invite players"),
        left: { nodes: [ig.scroll("comp/cl/inv", h("div", { class: "g-cards g-rows" }, ig.row({ key: "comp/cl/find", first: true, art: ctx.icon("search", 30), title: q || L("Spieler suchen", "Search players"), run: async () => { const x = await write({ title: L("Spieler suchen", "Search players"), value: q, max: 32, ok: L("Suchen", "Search") }); if (x != null) { q = x; list = null; find(); } } }), (list || []).map((p, i) => ig.row({ key: "comp/cl/i/" + p.id, i, art: ctx.icon("user", 30), title: p.name, sub: p.days ? t(L("In {n} Tagen erneut möglich", "Possible again in {n} days"), { n: p.days }) : "", off: !!p.days, side: ctx.icon("plus", 24), run: async () => { await clanDo(page, { op: "invite", id: p.id }, t(L("{n} ist dabei", "{n} joined"), { n: p.name }), p.name); find(); } })), list && !list.length ? ig.line(page.v && page.v.c && page.v.c.team != null && !q ? L("Der ganze Kader ist schon dabei.", "The whole squad is already in.") : L("Niemand gefunden.", "Nobody found."), "dim") : null))] },
      }),
    };
  };

  own("clan-tag.garage", {
    place: "garage",
    mid: 0.05,
    when: () => !!RLC.clanTag && !!ig.career(),
    title: L("Clan-Tag", "Clan tag"),
    every: 30000,
    load: async () => { const v = await K().view(); if (!v) throw new Error("no clan data"); return v; },
    sub: (v) => (v && v.c ? `${v.c.name} · ${t(v.c.team != null && v.c.team !== false ? L("Teamclan", "Team clan") : L("Eigener Clan", "Clan of your own"))}` : t(L("Noch kein Clan", "No clan yet"))),
    view: (v, part, page) => {
      const c = v.c;
      const who = typeof v.me === "string" && v.me ? v.me : ((C().players || []).find((p) => p && p.id === C().userPlayerId) || {}).name;
      const plate = nameCard(who || club(me()).name, h("span", { class: "none" }, c && c.name !== (who || club(me()).name) ? c.name : ""), c && v.show !== false ? c.tag : "");
      const invites = (v.invites || []).map((x) => ig.panel(L("Einladung", "Invitation"), h("div", { class: "c-evhead" }, h("div", null, h("b", null, x.name))), btns(ig.btn2("comp/cl/y" + x.id, "check", L("Annehmen", "Accept"), () => clanDo(page, { op: "answer", id: x.id, yes: true }, L("Beigetreten", "Joined"))), ig.btn2("comp/cl/n" + x.id, "close", L("Ablehnen", "Decline"), () => clanDo(page, { op: "answer", id: x.id, yes: false })))));
      const rows = [];
      const row = (id, icon, title, sub, run, side, off) => rows.push(ig.row({ key: "comp/cl/" + id, i: rows.length, first: !rows.length, art: ctx.icon(icon, 30), title, sub, run, side, off }));
      if (!c) {
        const team = v.team;
        const taken = v.existing || !team;
        if (!v.manager) row("own", "edit", L("Eigenen Clan gründen", "Create your own clan"), L("Mit Freunden aus allen Teams", "With friends from any team"), () => page.open(clanForm(page, { team: false })));
        row("team", "users", L("Teamclan gründen", "Create a team clan"), v.existing ? K().text("Your team already has a clan") : !team ? K().text("Join a team to create a team clan") : club(me()).name, () => page.open(clanForm(page, { team: true })), null, !!taken);
        if (v.existing) row("ask", "chat", L("Einladung anfragen", "Request an invitation"), v.existing.name || "", () => clanDo(page, { op: "request" }, K().text("Invitation accepted")));
        return { left: { nodes: [plate, h("div", { class: "g-cards g-rows" }, rows)] }, right: { nodes: invites } };
      }
      row("show", "user", L("Kürzel anzeigen", "Show the tag"), L("Vor deinem Namen im Match", "Before your name in the match"), () => clanDo(page, { op: "show" }), h("i", { class: ["c-switch", v.show !== false && "on"] }));
      if (v.leader || v.manager) {
        row("invite", "users", L("Spieler einladen", "Invite players"), t((c.members || []).length === 1 ? L("1 Mitglied", "1 member") : L("{n} Mitglieder", "{n} members"), { n: (c.members || []).length }), () => page.open(clanInvite(page)));
        row("edit", "edit", c.team != null && c.team !== false ? L("Kürzel ändern", "Change the tag") : L("Kürzel und Name", "Tag and name"), `[${c.tag}] ${c.name}`, () => page.open(clanForm(page, { edit: true, team: c.team != null && c.team !== false, tag: c.tag, name: c.name })));
      }
      if (!v.manager) row("leave", "exit", L("Clan verlassen", "Leave the clan"), "", async () => (await ask(L("Clan verlassen?", "Leave clan?"), c.name, L("Verlassen", "Leave"), "danger")) && clanDo(page, { op: "leave" }));
      if (v.leader || v.manager) row("disband", "trash", L("Clan auflösen", "Disband the clan"), "", async () => (await ask(L("Clan auflösen?", "Disband clan?"), c.name, L("Auflösen", "Disband"), "danger")) && clanDo(page, { op: "disband" }));
      const nm = (id) => (v.names && v.names[id]) || ((C().players || []).find((p) => p && p.id === id) || {}).name || "?";
      const best = v.best && (v.best.name || (v.best.id != null ? nm(v.best.id) : typeof v.best === "string" ? v.best : ""));
      return {
        left: { nodes: [plate, h("div", { class: "g-cards g-rows" }, rows)] },
        right: {
          nodes: [
            ...invites,
            ig.panel(L("Zusammen", "Together"), ig.big([{ label: L("Spiele", "Matches"), value: nf(c.games) }, { label: L("Siege", "Wins"), value: nf(c.wins) }].map((x) => ({ ...x, cls: "c-mid" }))), best ? ig.kv([[L("Bester Partner", "Best partner"), best]]) : null, (c.history || []).length ? h("div", { class: "c-formline" }, h("span", null, t(L("Zuletzt", "Recently"))), pips(c.history.slice(-10).reverse().map((x) => x.won))) : null),
            ig.panel(L("Mitglieder", "Members"), ig.scroll("comp/cl/mem", h("div", { class: "c-top" }, (c.members || []).map((id) => h("div", null, h("b", null, typeof id === "object" ? id.name : nm(id)), (typeof id === "object" ? id.id : id) === c.leader ? h("small", null, t(L("Leitung", "Leader"))) : null))))),
          ],
        },
      };
    },
  });

  // ------------------------------------------------------------------ the ranked leaderboards

  const R = () => RLC.ranked;
  const B = () => RLC.ranked.boards;
  const lb = { mode: 2, region: null, filter: "all", prof: new Map(), timer: 0 };
  const MODE = { 1: "1v1", 2: "2v2", 3: "3v3" };
  const PHASE = { rising: L("Im Aufstieg", "On the rise"), falling: L("Über dem Zenit", "Past the peak"), peak: L("In Bestform", "At the peak") };
  const profile = (p) => {
    const facts = [p.org || (p.kind === "u" ? null : t(L("Free Agent", "Free agent"))), B().REGION[p.region], p.age != null ? t(L("{n} Jahre", "age {n}"), { n: Math.floor(p.age) }) : null, p.followers ? t(L("{n} Follower", "{n} followers"), { n: nf(p.followers) }) : null].filter(Boolean).join(" · ");
    const acts = B().actions(p, () => {});
    const buttons = acts ? [...acts.querySelectorAll("button")] : [];
    const notes = acts ? [...acts.children].filter((x) => x.tagName !== "BUTTON").map((x) => x.textContent) : [];
    const wl = (x) => `${x[0]}:${x[1]}`;
    const rows = [
      p.rating ? [L("Rating", "Rating"), p.id != null ? ig.rated(p) : p.rating] : null,
      p.kind === "r" && p.phase ? [L("Form", "Form"), PHASE[p.phase] || p.phase] : null,
      p.h2h ? [L("Gegen dich", "Against you"), wl(p.h2h)] : null,
      p.duo ? [L("Mit dir", "With you"), wl(p.duo)] : null,
      p.pal ? [L("Zusammen in der Party", "Together in a party"), `${p.pal.w}:${p.pal.l}`] : null,
      p.rel ? [L("Beziehung", "Relation"), `${p.rel.me} / ${p.rel.him}`] : null,
      p.chem != null && (p.pal || Math.abs(p.chem) >= 5) ? [L("Chemie", "Chemistry"), String(p.chem)] : null,
      p.follows ? [L("Folgt dir auf Y", "Follows you on Y"), t(L("Ja", "Yes"))] : null,
      p.fromRanked ? [L("Kam über Ranked in die Szene", "Came up through ranked"), ""] : null,
      ...(p.hall || []).filter((x) => Object.keys(x.m).length).slice(-3).map((x) => [ig.seasonName(x.s), Object.entries(x.m).map(([m, y]) => `${MODE[m]} #${y[0]}`).join("  ")]),
      ...(p.seasons || []).slice(-3).map((s) => [ig.seasonName(s.s), Object.entries(s.m).map(([m, y]) => `${MODE[m]} ${y[2] >= 0 ? R().rankLabel(y[2], 0, false) : "–"}`).join("  ")]),
    ].filter(Boolean);
    return [
      ig.panel(
        null,
        h("div", { class: "c-evhead" }, h("div", null, h("b", null, p.name || "?", p.crew ? h("small", { style: { color: p.crew.color } }, p.crew.tag) : null), h("small", null, facts))),
        h("div", { class: "c-modes" }, [1, 2, 3].map((m) => { const x = p.modes && p.modes[m]; return h("div", { class: m === lb.mode ? "on" : "" }, h("em", null, MODE[m]), R().emblem(x ? x.tier : -1, 78), h("b", null, x ? nf(x.mmr) : "–"), h("small", null, x ? R().rankLabel(x.tier, x.div) : t(L("Spielt nicht", "Not played"))), x && x.pos ? h("small", null, "#" + nf(x.pos)) : null, x && x.peak ? h("small", null, t(L("Bestwert {n}", "Peak {n}"), { n: nf(x.peak) })) : null); })),
        rows.length ? h("div", { style: { marginTop: "10px" } }, ig.kv(rows)) : null
      ),
      buttons.length ? btns(buttons.map((b, i) => ig.btn2("comp/lb/a" + i, null, b.textContent.trim(), () => b.click()))) : null,
      notes.length ? h("p", { class: "g-line dim" }, notes.join(" ")) : null,
    ];
  };
  const realPage = (page) => {
    let draft = "";
    const send = async (x) => {
      const r = await B().real(lb.mode, x);
      if (!r) return;
      ctx.ui.toast(r.count ? t(L("{n} echte Spieler im {m}", "{n} real players in {m}"), { n: r.count, m: MODE[lb.mode] }) : t(L("Liste entfernt", "List removed")), "success");
      draft = "";
      lb.prof.clear();
      page.sub = null;
      page.load();
    };
    return {
      title: L("Echte Spieler", "Real players"),
      view: (v) => {
        const real = v.real || { count: 0, on: true };
        return {
          title: L("Echte Spieler", "Real players"), sub: MODE[lb.mode],
          left: { nodes: [ig.panel(L("Rangliste einfügen", "Paste a leaderboard"), h("textarea", { class: "ig-in c-area c-paste", spellcheck: "false", "data-focus-key": "comp/real/text", placeholder: "1   PlayerName   Steam   2,650\n2   …", oninput: (e) => (draft = e.target.value) }, draft))] },
          right: { nodes: [ig.panel(L("So geht es", "How it works"), ig.line(L("Rangliste im Browser öffnen, Tabelle markieren, kopieren, hier einfügen. Platz, Name und MMR werden erkannt.", "Open a leaderboard in your browser, select the table, copy it, paste it here. Rank, name and MMR are recognised.")), ig.line(L("Die echten Spieler ersetzen unbekannte mit ähnlichem MMR.", "The real players replace unknown ones with a similar MMR."), "dim"), real.on ? null : ig.line(L("Echte Spieler sind in den Einstellungen ausgeschaltet.", "Real players are off in the settings."), "c-bad"))] },
          bar: { say: [real.count ? t(L("{n} Spieler aus deiner Liste", "{n} players from your list"), { n: real.count }) : t(L("Noch keine Liste", "No list yet"))], more: real.count ? [ig.btn2("comp/real/clear", "trash", L("Entfernen", "Remove"), () => send(""))] : [], cta: { key: "comp/real/go", title: L("Übernehmen", "Apply"), run: () => draft.trim() && send(draft) } },
        };
      },
    };
  };
  /** the leaderboard of one playlist: the one chosen where it is opened from */
  ig.boardsOf = (m) => {
    const page = (ig.screens.get("tab/ranked.boards") || {}).page;
    if (page) {
      if (lb.mode !== m) page.v = null;
      lb.mode = m;
      lb.set = true;
    }
    ig.openPage("ranked.boards", "m" + m);
  };
  own("ranked.boards", {
    place: "ranked",
    mid: true,
    when: () => !!(RLC.ranked && RLC.ranked.boards) && !!ig.career(),
    title: L("Ranglisten", "Leaderboards"),
    every: 30000,
    load: async () => { const v = await B().load({ mode: lb.mode, region: lb.region, filter: lb.filter }); if (!v || v.error) throw new Error(v && v.error ? R().errText(v.error) : ""); if (lb.filter !== v.filter && !B().shows(v, lb.filter)) lb.filter = v.filter; return v; },
    sub: () => [lb.region ? B().REGION[lb.region] : t(L("Weltweit", "Worldwide")), lb.filter === "all" ? null : t((B().filters.find((f) => f[0] === lb.filter) || [])[1] || "")].filter(Boolean).join(" · "),
    parts: () => [1, 2, 3].map((m) => ({ id: "m" + m, title: MODE[m] })),
    view: (v, part, page) => {
      const want = Number(part.slice(1));
      if (!lb.set) {
        lb.set = true;
        page.part = "m" + lb.mode;
      } else if (want !== lb.mode) {
        lb.mode = want;
        page.load();
      }
      if (v.mode !== lb.mode) return { left: { nodes: [h("div", { class: "g-empty" })] } };
      const rows = v.rows || [];
      const meRow = v.me || {};
      const bar = player() ? { say: [meRow.pos ? [t(L("Dein Platz: ", "Your place: ")), h("strong", null, "#" + nf(meRow.pos))] : meRow.placement && !meRow.placement.done ? t(L("Platzierung {a} von {b}", "Placement {a} of {b}"), { a: meRow.placement.played, b: meRow.placement.of }) : t(L("Noch ohne Platz", "Not placed yet")), meRow.mmr ? `${nf(meRow.mmr)} MMR · ${R().rankLabel(meRow.tier, meRow.div)}` : null], cta: { key: "comp/lb/play", title: L("Ranked spielen", "Play ranked"), run: () => ctx.ui.select("ranked.play") } } : null;
      if (!rows.length) return { left: { nodes: [ig.empty("medal", L("Niemand in dieser Auswahl", "Nobody in this selection"))] }, bar };
      const around = !meRow.inList && Array.isArray(meRow.around) ? meRow.around.filter((r) => r && r.key && !rows.some((x) => x.key === r.key)) : [];
      // co-op friends below the list's end (in it they are rows like any other)
      const pals = (v.friends || []).filter((r) => r && r.key && ![...rows, ...around].some((x) => x.key === r.key));
      const box = h("div", { class: "g-detail" });
      const show = async (r) => {
        const have = lb.prof.get(r.key);
        if (have) return box.replaceChildren(...profile(have).filter(Boolean));
        const p = await B().profile(r.key);
        if (!p) return;
        lb.prof.set(r.key, p);
        if (lb.at === r.key) box.replaceChildren(...profile(p).filter(Boolean));
      };
      const ld = ig.listDetail({
        id: `comp/lb/${lb.mode}/${lb.region}/${lb.filter}`,
        items: [...rows, ...(around.length ? [{ key: "around", head: L("Rund um dich", "Around you") }, ...around] : []), ...(pals.length ? [{ key: "pals", head: L("Freunde", "Friends") }, ...pals] : [])],
        key: (r) => r.key,
        head: (r) => r.head,
        row: (r) => ({ cls: r.kind === "u" ? "c-lb me" : "c-lb", art: [h("em", { class: r.pos <= 3 ? "t" : "" }, r.pos ? nf(r.pos) : "–"), R().emblem(r.tier, 50)], title: h("span", null, r.name || "?", r.crew ? B().crewBadge(r.crew) : null), sub: [r.org || (r.fa ? t(L("Free Agent", "Free agent")) : null), B().REGION[r.region], r.friend ? t(L("Freund", "Friend")) : null, r.kind === "r" ? t(r.real ? L("echter Spieler", "real player") : L("unbekannt", "unknown")) : null].filter(Boolean).join(" · "), side: [h("b", null, nf(r.mmr)), h("small", { class: r.trend > 0 ? "c-ok" : r.trend < 0 ? "c-bad" : "c-dim" }, r.trend ? (r.trend > 0 ? "+" : "−") + Math.abs(r.trend) : "–")] }),
        run: () => toRight(),
        detail: () => box,
        onPick: (r) => {
          lb.at = r.key;
          clearTimeout(lb.timer);
          lb.timer = setTimeout(() => show(r), lb.prof.has(r.key) ? 0 : 140);
        },
      });
      return { left: { nodes: [ig.scroll("comp/lb", ld.list)] }, right: { nodes: [ld.detail] }, bar };
    },
    action: (a, page) => {
      if (a === "aux") {
        const keys = [null, ...Object.keys(B().REGION)];
        lb.region = keys[(keys.indexOf(lb.region) + 1) % keys.length];
        page.load();
        return true;
      }
      if (a !== "aux2") return false;
      const v = page.v || {};
      const opts = B().filters.filter(([k]) => B().shows(v, k));
      ctx.ui.choice({ title: L("Wen zeigen?", "Show whom?"), options: [...opts.map(([k, label], i) => ({ label, value: i + 1, tag: k === lb.filter ? L("Aktuell", "Current") : null })), { label: L("Echte Spieler einfügen", "Paste real players"), value: 99 }] }).then((x) => {
        if (x === 99) return page.open(realPage(page));
        if (!x) return;
        lb.filter = opts[x - 1][0];
        page.load();
      });
      return true;
    },
    hints: () => [["aux", L("Region", "Region")], ["aux2", L("Filter", "Filter")]],
  });

  // ------------------------------------------------------------------ a stage of the plugins' events as a bracket

  /**
   * Columns from matches that know their round; in a knockout the lines come from the order.
   * @param {any[]} slots @param {{ id: string, col: (s: any) => any, title: (k: any, list: any[]) => any, one: (s: any) => any, tree?: boolean, y?: [number, number] }} o
   */
  const colsOf = (slots, o) => {
    const keys = [...new Set(slots.map(o.col))].sort((a, b) => a - b);
    const cols = keys.map((k) => ({ k, slots: slots.filter((s) => o.col(s) === k) }));
    const [lo, hi] = o.y || [0, 1];
    return cols.map((c, i) => {
      const prev = cols[i - 1];
      const n = c.slots.length;
      return {
        title: o.title(c.k, c.slots),
        list: c.slots.map((s, j) => {
          const m = o.one(s);
          const half = prev && prev.slots.length === n * 2;
          const same = prev && prev.slots.length === n;
          const at = n === 1 ? 0.5 : j / (n - 1);
          const from = m.from || (o.tree === false ? [] : half ? [prev.slots[j * 2].id, prev.slots[j * 2 + 1].id] : same ? [prev.slots[j].id] : []);
          return { ...m, id: s.id, from, y: o.y ? lo + at * (hi - lo) : undefined };
        }),
      };
    });
  };
  /** the upper bracket above the lower one, one tree with the final at the end */
  const doubleCols = (up, low, fin) => {
    const n = Math.max(up.length, low.length);
    const cols = Array.from({ length: n }, () => ({ title: "", list: [] }));
    // the upper rounds spread over the longer lower bracket
    up.forEach((c, i) => {
      const k = up.length > 1 ? Math.round((i * (n - 1)) / (up.length - 1)) : 0;
      cols[k].title = c.title;
      cols[k].list.push(...c.list);
    });
    low.forEach((c, i) => {
      cols[i].title = cols[i].title || c.title;
      cols[i].list.push(...c.list);
    });
    const lastUp = up.length && up[up.length - 1].list[0];
    const lastLow = low.length && low[low.length - 1].list[0];
    if (fin.length) fin[0].list.forEach((m, i) => { m.y = 0.42 + i * 0.24; if (!i) m.from = [lastUp && lastUp.id, lastLow && lastLow.id].filter(Boolean); });
    return cols.concat(fin);
  };

  // ------------------------------------------------------------------ the Esports World Cup

  const E = () => RLC.ewc;
  const ewcMatch = (ev, s) => {
    const side1 = (id, ref, i) => ({ team: id != null ? club(id) : null, me: id === me() ? id : null, label: E().refLabel(ev, ref), score: s.score ? s.score[i] : null, win: s.winner != null && s.winner === id });
    return { key: "comp/ewc/" + s.id, id: s.id, done: s.winner != null, a: side1(s.a, s.ra, 0), b: side1(s.b, s.rb, 1), meta: [`Bo${s.bestOf}`, s.day != null ? day(addDays(ev.startDate, s.day)) : null].filter(Boolean).join(" · "), from: [s.ra && s.ra.from, s.rb && s.rb.from].filter(Boolean) };
  };
  const ewcTree = (ev) => {
    const ps = ev.slots.filter((s) => s.id.startsWith(ev.playoffPrefix + "-"));
    if (!ps.length) return null;
    const order = ["r16", "quarter", "semi", "final"].filter((x) => ps.some((s) => s.stage === x));
    const cols = order.map((x) => ({ title: E().ROUNDS[x], list: ps.filter((s) => s.stage === x).map((s) => ewcMatch(ev, s)) }));
    const third = ps.find((s) => s.stage === "third");
    if (third) {
      const m = ewcMatch(ev, third);
      const last = cols[cols.length - 1].list;
      last.forEach((k) => (k.y = 0.5));
      last.push({ ...m, from: [], y: 0.88, meta: `${t(E().ROUNDS.third)} · ${m.meta}` });
    }
    return bracket({ id: "comp/ewc/" + ev.key, cols });
  };
  const ewcGroupPage = (ev, gr) => ({
    title: t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }),
    view: () => {
      const by = (x) => ev.slots.find((s) => s.id === `${gr.prefix}-${x}`);
      const col = (title, ids) => ({ title, list: ids.map(by).filter(Boolean).map((s) => ewcMatch(ev, s)) });
      return { title: t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }), sub: ev.name, full: [bracket({ id: "comp/ewcg", cols: [col(L("Runde 1", "Round 1"), ["open1", "open2", "open3", "open4"]), col(L("Runde 2", "Round 2"), ["win1", "win2", "elim1", "elim2"]), col(L("Entscheidung", "Deciders"), ["dec1", "dec2"])] })] };
    },
  });
  own("ewc.view", {
    place: "cups",
    mid: true,
    when: () => !!RLC.ewc && !!safe(() => RLC.ewc.view(), null),
    title: "Esports World Cup",
    every: 1e9,
    load: () => ({}),
    sig: () => { const v = safe(() => E().view(), null); return v && [C().currentDate, v.me, v.events.map((e) => e.stage + e.slots.filter((s) => s.winner != null).length)]; },
    sub: () => { const v = E().view(); return v ? E().headSub(v, v.events.find((e) => e.key === "ewc")) : ""; },
    parts: () => {
      const v = E().view();
      const lcq = v && v.events.find((e) => e.key === "lcq");
      return [{ id: "field", title: L("Teilnehmer", "Field") }, lcq && lcq.stage !== "skipped" ? { id: "lcq", title: "LCQ" } : null, { id: "groups", title: L("Gruppen", "Groups") }, { id: "playoffs", title: L("Playoffs", "Playoffs") }, { id: "prizes", title: L("Preisgeld", "Prize money") }].filter(Boolean);
    },
    view: (x, part, page) => {
      const v = E().view();
      if (!v) return { left: { nodes: [ig.empty("trophy", L("Diese Saison gibt es keine Esports World Cup.", "There is no Esports World Cup this season."))] } };
      const ewc = v.events.find((e) => e.key === "ewc");
      const lcq = v.events.find((e) => e.key === "lcq");
      // it opens where the event stands
      if (!page.started) {
        page.started = true;
        page.part = part = E().defaultSub(v);
      }
      const my = v.me || {};
      const said = my.status === "done" ? (my.place === 1 ? t(L("Weltmeister!", "World champions!")) : t(L("Platz {p}", "Finished {p}"), { p: place(my.place) })) : t((E().MY[my.status] || E().MY.later)[0]);
      const facts = ig.panel(L("Das Event", "The event"), ig.kv([[L("Termin", "Dates"), E().dateRange(ewc)], [L("Preisgeld", "Prize pool"), cash(ewc.pool)], [L("Sieger", "Winner"), cash((ewc.prizes[0] || {}).money)], [L("Vorstand", "Board"), t(L("Bonusziel: Titel", "Bonus target: title"))], lcq && lcq.stage !== "skipped" ? ["LCQ", E().dateRange(lcq)] : null]), lcq && lcq.stage === "skipped" ? ig.line(L("Diese Saison ohne LCQ: der nächste Club nach RLCS-Punkten bekommt den letzten Platz.", "No LCQ this season: the next club by RLCS points gets the last place."), "dim") : null);
      const none = (ev) => ({ left: { nodes: [ig.empty("calendar", E().notDrawn(v, ev || ewc), v.invites ? said : "")] }, right: { nodes: [facts] } });
      const next = [lcq, ewc].filter(Boolean).map((ev) => [ev, E().nextMatch(ev)]).find((k) => k[1]);
      const champ = ewc.championId != null ? club(ewc.championId) : null;
      const mine = ig.panel(L("Dein Club", "Your club"), h("div", { class: "c-evhead" }, mark(club(me())), h("div", null, h("b", null, club(me()).name), h("small", null, said))), next ? h("div", { class: "c-solo1" }, match({ ...ewcMatch(next[0], next[1]), key: "comp/ewcnext" })) : null);
      if (part === "groups") {
        if (!ewc.groups.length) return none();
        return {
          full: [h("div", { class: "c-groups" }, ewc.groups.map((gr, gi) => {
            const rows = gr.table.length ? gr.table : gr.seeds.map((id) => ({ teamId: id, w: 0, l: 0, gw: 0, gl: 0 }));
            return h("div", { class: "c-gcol" }, ig.panel(t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }), ig.table([{ label: "#", w: "40px" }, { label: L("Club", "Club"), left: true }, { label: L("Serien", "Series"), w: "84px" }, { label: L("Spiele", "Games"), w: "84px" }, { label: "", w: "160px" }], rows.map((r, i) => ({ me: r.teamId === me(), key: `comp/ewct/${r.teamId}`, run: () => showClub(r.teamId), cells: [i + 1, h("span", null, mark(club(r.teamId)), nameOf(club(r.teamId))), `${r.w}:${r.l}`, `${r.gw}:${r.gl}`, r.status === "out" ? h("em", { class: "c-dim" }, t(L("Raus", "Out"))) : r.status ? h("em", { class: "c-ok" }, t(L("Playoffs als {n}.", "Playoffs as #{n}"), { n: r.status.slice(1) })) : ""] })))), btns(ig.btn2("comp/ewcgo/" + gi, "bracket", L("Spiele der Gruppe", "Group matches"), () => page.open(ewcGroupPage(ewc, gr)))));
          }))],
        };
      }
      if (part === "playoffs") {
        if (ewc.stage === "pending") return none();
        const tree = ewc.stage === "groups" ? null : ewcTree(ewc);
        return tree ? { full: [tree], title: champ ? t(L("{c} gewinnt", "{c} win"), { c: champ.name }) : undefined } : { left: { nodes: [ig.empty("bracket", L("Nach der Gruppenphase", "After the group stage"), t(L("Gruppensieger gegen die Vierten der anderen Gruppe, Zweite gegen Dritte.", "Group winners against the fourth of the other group, seconds against thirds.")))] } };
      }
      if (part === "lcq") return !lcq || lcq.stage === "pending" ? none(lcq) : { full: [ewcTree(lcq) || ig.empty("bracket", E().notDrawn(v, lcq))] };
      if (part === "prizes") {
        const sheet1 = (ev) => ig.panel(`${ev.key === "lcq" ? "LCQ" : "Esports World Cup"} · ${cash(ev.pool)}`, h("div", { class: "c-top" }, ev.prizes.map((p) => { const won = (ev.placings || []).filter((k) => k.place === p.place); return h("div", { class: won.some((k) => k.teamId === me()) ? "me" : "" }, h("em", { class: p.place === 1 ? "c-gold" : "" }, E().placeRange(p.place, ev.prizes)), won.length === 1 ? mark(club(won[0].teamId)) : null, h("b", null, won.map((k) => nameOf(club(k.teamId))).join(", ")), h("small", null, cash(p.money))); })));
        return { left: { nodes: [ig.scroll("comp/ewcp", sheet1(ewc))] }, right: { nodes: [mine, lcq && lcq.stage !== "skipped" ? sheet1(lcq) : null] } };
      }
      if (!v.invites) return none();
      const why = (id, w) => t(E().QUAL[(ewc.qual && ewc.qual[id]) || w] || "");
      const rows = [...v.invites.map((k) => ({ id: k.teamId, sub: why(k.teamId, k.why) })), ...((v.lcqField || []).length ? [{ id: "lcq", head: t(L("Last Chance Qualifier ({n})", "Last Chance Qualifier ({n})"), { n: v.lcqField.length }) }, ...v.lcqField.map((id) => ({ id: "l" + id, team: id, sub: lcq && lcq.championId === id ? t(L("LCQ-Sieger", "LCQ winner")) : "" }))] : [])];
      return {
        left: { nodes: [ig.scroll("comp/ewcf", h("div", { class: "g-cards g-rows" }, h("div", { class: "g-hd" }, t(L("Eingeladen ({n})", "Invited ({n})"), { n: v.invites.length })), rows.map((r, i) => (r.head ? h("div", { class: "g-hd" }, r.head) : ig.row({ key: "comp/ewcf/" + r.id, i, first: !i, cls: (r.team || r.id) === me() ? "c-rk0 me" : "", art: mark(club(r.team || r.id)), title: nameOf(club(r.team || r.id)), sub: r.sub, run: () => showClub(r.team || r.id) })))))] },
        right: { nodes: [mine, facts] },
      };
    },
  });

  // ------------------------------------------------------------------ tournaments: the list and one tournament

  const TR = () => RLC.tournaments;
  const X = () => RLC.tournaments.text;
  const word = (map, k) => { const x = map[k]; return x ? t(Array.isArray(x) ? x[0] : x) : String(k || ""); };
  const tone = (map, k) => (Array.isArray(map[k]) ? { ok: "good", bad: "bad", warn: "hot" }[map[k][1]] : "") || "";
  const oops = (r) => ctx.ui.toast((r && r.text) || t(L("Das ging nicht.", "That did not work.")), "error");
  const cupOf = (c) => cup(X().PRESET_TROPHY[c.preset] || "regional");
  /** a long name in the head, small enough to stay clear of the bar on the right */
  const headName = (x) => (String(x).length > 22 ? h("span", { class: "c-longt" }, x) : x);
  const vs = (c) => `${c.teamSize}v${c.teamSize}`;

  /** @param {string} [part] the part it opens on ("teams": the draft) */
  const tourPage = (page, id, part) => {
    let d = null;
    let first = true;
    const drafting = () => !!(d && d.mixed && d.mixed.draft && !d.mixed.draft.done);
    const load = async () => {
      d = await TR().call("detail", { id }).catch(() => null);
      if (!d) d = { gone: true };
      // a draft that waits for the user is what they come for
      if (first && !part && page.sub === self && drafting() && d.mixed.draft.turn && d.card.userInvite === "accepted" && SX()) page.part = "teams";
      first = false;
      page.draw();
    };
    load();
    // a drafted team has its own name and no crest: the club only carries it
    const T1 = (k) => { const n = d.names && d.names[k]; if (n && n.mixed) return { ...n, id: k }; const c = club(k); if (c.name) return c; return n ? { ...n, id: k } : {}; };
    // the season's list hangs on the tournaments in the snapshot: fetched again after an answer
    const reload = () => ((sea.fresh = true), page.id === "hub.season" && (sea.keep = "t" + id), page.load());
    const act = async (name, args, ok) => { const r = await TR().call(name, args).catch((e) => ({ ok: false, text: e.message })); if (r && r.ok === false) oops(r); else if (ok) ctx.ui.toast(text(ok), "success"); await load(); reload(); };
    const answer = async (yes) => {
      await act("invite", { id, yes }, yes ? L("Zugesagt", "Accepted") : L("Abgesagt", "Declined"));
      // a captain's yes starts the draft
      if (yes && page.sub === self && drafting() && d.mixed.draft.turn && SX()) page.go("teams");
    };
    const cancel = async () => {
      const b = d.budget;
      if (await ask(b ? L("Turnier absagen?", "Cancel the tournament?") : L("Aus dem Kalender nehmen?", "Take it off the calendar?"), b ? t(L("Zurück kommen {m}. Eingeladene Teams und Fans nehmen es dir übel.", "{m} comes back. Invited teams and fans will hold it against you."), { m: cash(b.refundNow) }) : t(L("Es kostet dich nichts.", "It costs you nothing.")), L("Absagen", "Cancel it"), "danger")) act("cancel", { id });
    };
    const one = (s) => {
      const sd = (k, i) => ({ team: k != null && k >= 0 ? T1(k) : null, me: k === me() ? k : null, label: s.bye && k === -1 ? t(L("Freilos", "Bye")) : t(L("offen", "TBD")), score: s.score && !s.bye ? s.score[i] : null, win: s.winner != null && s.winner === k });
      // a drafted team is no club: a press must not show the club that carries it
      return { key: "comp/tm/" + s.id, done: s.winner != null, a: sd(s.a, 0), b: sd(s.b, 1), meta: [`Bo${s.bestOf}`, s.winner == null && s.day != null ? day(addDays(d.startDate, s.day)) : null, s.skipped ? t(L("nicht nötig", "not needed")) : null].filter(Boolean).join(" · "), run: d.mixed ? () => {} : undefined };
    };
    const round = (n) => t(L("Runde {n}", "Round {n}"), { n });
    const named = (k, list) => (list[0] && X().SLOT_STAGE[list[0].stage] && list[0].stage !== "group" && list[0].stage !== "swiss" ? X().SLOT_STAGE[list[0].stage] : round(k + 1));
    const ghost = (label) => ({ team: null, label });
    /** how a stage will look before its draw */
    const preview = (st) => {
      const p = st.preview;
      if (!p) return ig.empty("bracket", L("Noch nicht ausgelost", "Not drawn yet"));
      const pv = (x) => ghost(x.seed != null ? t(L("Setzplatz {n}", "Seed {n}"), { n: x.seed }) : x.win ? t(L("Sieger {r} {m}", "Winner {r} {m}"), { r: word(X().SLOT_STAGE, p.names[x.win[0]]), m: x.win[1] + 1 }) : t(L("Freilos", "Bye")));
      const tree = (y) => p.rounds.map((r, i) => ({ title: X().SLOT_STAGE[p.names[i]] || round(i + 1), list: r.map((m, j) => { const [a, b] = Array.isArray(m) ? m : [m.a, m.b]; const n = r.length; return { key: `comp/pv/${i}/${j}`, id: `u${i}-${j}`, from: i ? [`u${i - 1}-${j * 2}`, `u${i - 1}-${j * 2 + 1}`] : [], a: pv(a || {}), b: pv(b || {}), y: y ? (n === 1 ? 0.5 : j / (n - 1)) * y : undefined }; }) }));
      if (p.kind === "swiss")
        return h("div", { class: "c-swiss mv" }, p.rounds.map((r, i) => h("div", null, h("span", { class: "c-colh" }, round(i + 1)), r.buckets.map((b) => h("div", { class: "g-glass" }, h("b", null, `${b.w}:${b.l}`), h("span", null, t(L("{n} Serien", "{n} series"), { n: b.matches })))), r.through.map((x) => h("div", { class: "g-glass in" }, h("b", null, `${x.w}:${x.l}`), h("span", null, t(L("{n} weiter", "{n} through"), { n: x.n })))), r.out.map((x) => h("div", { class: "g-glass out" }, h("b", null, `${x.w}:${x.l}`), h("span", null, t(L("{n} raus", "{n} out"), { n: x.n })))))));
      if (p.kind === "tree") return bracket({ id: "comp/tpv", cols: tree() });
      if (p.kind === "de") return bracket({ id: "comp/tpv", cols: tree().concat([{ title: L("Grand Final", "Grand final"), list: [{ key: "comp/pv/gf", id: "gf", from: [`u${p.rounds.length - 1}-0`], a: ghost(t(L("Sieger Upper Bracket", "Upper bracket winner"))), b: ghost(t(L("Sieger Lower Bracket", "Lower bracket winner"))), meta: p.reset ? t(L("mit Bracket-Reset", "with a bracket reset")) : "" }] }]) });
      // the show formats: the gauntlet is a chain of matches, lives and the clash of two regions have no bracket
      if (p.kind === "ladder") return bracket({ id: "comp/tpv", cols: p.matches.map((m, i) => ({ title: round(i + 1), list: [{ key: "comp/pv/l" + i, id: "l" + i, from: i ? ["l" + (i - 1)] : [], a: pv(m.a), b: m.b.win != null ? ghost(t(L("Sieger davor", "Winner before"))) : pv(m.b) }] })) });
      if (p.kind === "lives") return ig.empty("bracket", L("Noch nicht ausgelost", "Not drawn yet"), t(L("{n} Teams, {l} Leben. Etwa {r} Runden, bis nur noch eines steht.", "{n} teams, {l} lives. About {r} rounds until only one is left."), { n: p.n, l: p.lives, r: p.rounds }));
      if (p.kind === "clash") return ig.empty("bracket", L("Noch nicht ausgelost", "Not drawn yet"), t(L("{k} gegen {k} Clubs, {p} Serien, {p} Punkte. Bei Gleichstand spielen die Besten beider Seiten die Entscheidung.", "{k} against {k} clubs, {p} series, {p} points. If it is level, the best of both sides play the decider."), { k: p.k, p: p.points }));
      if (!p.groups) return ig.empty("bracket", L("Noch nicht ausgelost", "Not drawn yet"));
      return h("div", { class: ["c-groups", p.groups.length > 2 && "four"] }, p.groups.map((gr) => ig.panel(t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }), ig.line(p.advance ? t(L("{n} Teams, die besten {a} weiter", "{n} teams, the best {a} go through"), { n: gr.n, a: p.advance }) : t(L("{n} Teams", "{n} teams"), { n: gr.n })))));
    };
    const table1 = (rows, key) => ig.table([{ label: "#", w: "38px" }, { label: L("Team", "Team"), left: true }, { label: L("Serien", "Series"), w: "76px" }, { label: L("Spiele", "Games"), w: "76px" }, { label: "", w: "78px" }], rows.map((r, i) => ({ me: r.teamId === me(), key: `comp/tt1/${key}/${r.teamId}`, run: () => (d.mixed ? null : showClub(r.teamId)), cells: [i + 1, h("span", null, mark(T1(r.teamId)), nameOf(T1(r.teamId))), `${r.w}:${r.l}`, `${r.gw}:${r.gl}`, r.status === "out" ? h("em", { class: "c-dim" }, t(L("raus", "out"))) : r.status ? h("em", { class: "c-ok" }, t(L("weiter", "through"))) : ""] })));
    const stage = (st) => {
      if (!st.drawn) return preview(st);
      const slots = st.slots.filter((s) => !(s.bye && st.type !== "swiss"));
      if (st.type === "rr" || st.type === "gsl") return h("div", { class: ["c-groups", st.groups.length > 2 && "four"] }, st.groups.map((gr, i) => h("div", { class: "c-gcol" }, ig.panel(gr.letter ? t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }) : t(L("Tabelle", "Table")), table1(gr.table, i)), btns(ig.btn2("comp/tgo/" + i, "bracket", L("Spiele", "Matches"), () => page.open(rounds(st, gr)))))));
      if (st.type === "swiss") return bracket({ id: "comp/tsw", cols: colsOf(slots, { col: (s) => s.round || 0, title: (k) => round(k + 1), one, tree: false }) });
      // lives and the clash of two regions: round after round, no tree (every round is drawn anew)
      if (st.type === "lives" || st.type === "clash") return bracket({ id: "comp/tsw", cols: colsOf(slots.filter((s) => !(s.stage === "final" && (s.skipped || s.a == null))), { col: (s) => s.round || 0, title: (k, list) => (st.type === "clash" && list[0] && list[0].stage === "final" ? L("Entscheidung", "Decider") : round(k + 1)), one, tree: false }) });
      if (st.type === "de") {
        const wave = (s) => s.wave || 0;
        const most1 = (list) => Math.max(1, ...[...new Set(list.map(wave))].map((k) => list.filter((s) => wave(s) === k).length));
        const up = slots.filter((s) => s.bracket === "upper");
        const low = slots.filter((s) => s.bracket === "lower");
        // both halves get room by their biggest round; the second final only when it is needed
        const all = most1(up) + most1(low) - 0.3;
        const lo = (most1(up) + 0.7) / all;
        const fin = slots.filter((s) => s.bracket !== "upper" && s.bracket !== "lower" && (s.a != null || s.b != null || s === slots.find((x) => x.stage === "final")));
        const cols = doubleCols(colsOf(up, { col: wave, title: () => "", one, y: [0, (most1(up) - 1) / all] }), colsOf(low, { col: wave, title: () => "", one, y: [lo, 1] }), fin.length ? [{ title: L("Grand Final", "Grand final"), gap: 0, list: fin.map((s) => ({ ...one(s), id: s.id })) }] : []);
        cols[0].title = L("Upper Bracket", "Upper bracket");
        cols[0].gap = 0.7;
        return bracket({ id: "comp/tde", cols, marks: low.length ? [{ y: lo, title: L("Lower Bracket", "Lower bracket") }] : [] });
      }
      const third = slots.find((s) => s.stage === "third");
      const cols = colsOf(slots.filter((s) => s !== third), { col: (s) => (s.wave != null ? s.wave : s.round || 0), title: named, one });
      if (third && cols.length) {
        cols[cols.length - 1].list.forEach((m) => (m.y = 0.5));
        cols[cols.length - 1].list.push({ ...one(third), id: third.id, from: [], y: 0.88, meta: word(X().SLOT_STAGE, "third") });
      }
      return bracket({ id: "comp/tko", cols });
    };
    const rounds = (st, gr) => ({ title: gr && gr.letter ? t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }) : t(L("Spiele", "Matches")), view: () => ({ title: gr && gr.letter ? t(L("Gruppe {g}", "Group {g}"), { g: gr.letter }) : t(L("Spiele", "Matches")), sub: d.card.name, full: [bracket({ id: "comp/tgr", cols: colsOf(st.slots.filter((s) => !gr || s.id.startsWith(gr.prefix + "-")), { col: (s) => s.wave || 0, title: (k) => round(k + 1), one, tree: false }) })] }) });
    // drafted teams and selections: while the draft runs the players left, the teams so far and the button that picks
    let sel = null;
    let busy = false;
    const pickNow = async () => {
      const p = drafting() ? d.mixed.draft.pool.find((x) => x.id === sel && x.can) : null;
      if (!p || busy) return;
      busy = true;
      page.draw();
      const r = await TR().call("draftPick", { id, player: p.id }).catch(() => null);
      busy = false;
      if (r && r.ok) {
        d = r.detail || d;
        const own = r.done && d.mixed ? d.mixed.teams.find((x) => x.mine) : null;
        if (own) ctx.ui.toast(t(L("Dein Team steht: {p}", "Your team is set: {p}"), { p: own.players.map((x) => x.name).join(", ") }), "success");
      } else ctx.ui.toast(t(L("Dieser Spieler ist nicht mehr da.", "This player is gone.")), "error");
      page.draw();
      reload();
    };
    const teamsView = () => {
      const m = d.mixed;
      const dr = m.draft;
      // a duo is named after its two players: their clubs say more than the names again
      const who = (x) => (m.size === 2 && x.players.length === 2 && x.name.includes(" & ") ? x.players.map((p) => p.clubName).filter(Boolean) : x.players.map((p) => p.name)).join(", ");
      if (!drafting()) {
        const ld = ig.listDetail({
          id: "comp/tms/" + id,
          items: m.teams.map((x, i) => ({ ...x, i })),
          key: (x) => String(x.i),
          row: (x) => ({ cls: x.mine ? "c-rk0 me" : "", art: mark({ name: x.name }), title: x.name, sub: who(x), side: x.level ? h("b", null, String(Math.round(x.level))) : null }),
          run: () => toRight(),
          detail: (x) => ig.panel(x.mine ? L("Dein Team", "Your team") : x.name, ig.table([{ label: L("Spieler", "Player"), left: true }, { label: L("Club", "Club"), left: true }, { label: L("Rating", "Rating"), w: "90px" }], x.players.map((p, k) => ({ me: p.user, key: `comp/tmp/${x.i}/${p.id}`, run: () => ig.act({ action: "player-detail", pid: p.id }), cells: [k === 0 && dr ? `${p.name} (C)` : p.name, p.clubName || "–", ig.rated({ id: p.id, rating: p.rating, isUser: p.user })] })))),
        });
        return { left: { nodes: [ig.scroll("comp/tms", ld.list)] }, right: { nodes: [ld.detail] } };
      }
      const POT = TR().season.text.POT;
      const items = (m.pots ? [0, 1] : [null]).flatMap((k) => [k != null ? { id: "pot" + k, head: POT[k] } : null, ...dr.pool.filter((p) => k == null || p.pot === k)]).filter(Boolean);
      const lid = "comp/dr/" + id;
      if (!dr.pool.some((p) => p.id === sel && (p.can || !dr.turn))) sel = (dr.pool.find((p) => p.can) || dr.pool[0] || {}).id;
      ig.pick(lid, String(sel));
      const name = h("span", null, "");
      const open = d.invites.find((r) => r.userInvite && r.status === "pending");
      const ld = ig.listDetail({
        id: lid,
        items,
        key: (p) => String(p.id),
        head: (p) => p.head,
        row: (p) => ({ art: h("b", { class: "c-mode" }, String(p.rating)), title: p.name, sub: [p.clubName, p.nation ? call("nationText", p.nation) || p.nation : null, p.age ? t(L("{n} Jahre", "age {n}"), { n: p.age }) : null].filter(Boolean).join(" · "), off: dr.turn && !p.can }),
        // a press on a player leads to the button that drafts him
        run: () => { const b = keyed("comp/dr/go") || keyed("comp/dr/yes"); if (b && !b.disabled) ctx.focus.mark(b, true); },
        onPick: (p) => { sel = p.id; name.textContent = p.name; },
        detail: () => [],
      });
      const teams = ig.panel(L("Teams", "Teams"), h("div", { class: "c-top" }, m.teams.map((x) => h("div", { class: x.mine ? "me" : "" }, h("em", null, x.level ? String(Math.round(x.level)) : "–"), h("b", null, x.name, h("i", null, who(x) || "–")), x.clock ? h("small", null, t(L("wählt …", "picking …"))) : null))));
      return {
        left: { title: dr.turn ? L("Du bist dran", "You are on the clock") : L("Noch zu haben", "Still available"), nodes: [ig.scroll("comp/dr", ld.list)] },
        right: { nodes: [ig.scroll("comp/drt", teams)] },
        bar: {
          say: [t(L("Pick {a} von {b}", "Pick {a} of {b}"), { a: dr.pick, b: dr.of }), round(dr.round)],
          cta: !dr.turn && open ? { key: "comp/dr/yes", title: L("Zusagen und draften", "Accept and draft"), run: () => answer(true) } : { key: "comp/dr/go", title: L("Draften", "Draft"), sub: name, off: !dr.turn || busy, busy, run: pickNow },
        },
      };
    };
    let at = null;
    const self = {
      title: L("Turnier", "Tournament"),
      part: part || "",
      parts: () => {
        if (!d || d.gone) return [];
        if (d.archived) return [];
        const mine = !d.card.ai && !d.card.organized;
        const mixed = !!d.mixed && !!SX();
        return [{ id: "info", title: L("Übersicht", "Overview") }, mixed ? { id: "teams", title: drafting() ? L("Draft", "Draft") : L("Teams", "Teams") } : null, { id: "tree", title: L("Tableau", "Bracket") }, mixed ? null : { id: "field", title: L("Teilnehmer", "Field") }, mine ? { id: "spons", title: L("Sponsoren", "Sponsors"), badge: d.sponsors.filter((s) => s.status === "offered").length } : null, mine ? { id: "money", title: L("Finanzen", "Money") } : null, { id: "prizes", title: L("Preisgeld", "Prize money") }].filter(Boolean);
      },
      action: (a) => {
        if (a !== "aux" || page.part !== "tree" || !d || !d.stages || d.stages.length < 2) return false;
        at = ((at == null ? d.stageIndex || 0 : at) + 1) % d.stages.length;
        page.draw();
        return true;
      },
      hints: (v, part) => (part === "tree" && d && d.stages && d.stages.length > 1 ? [["aux", L("Nächste Phase", "Next stage")]] : []),
      view: (v, part) => {
        if (!d) return { title: L("Turnier", "Tournament"), left: { nodes: [h("div", { class: "g-empty" })] } };
        if (d.gone) return { title: L("Turnier", "Tournament"), left: { nodes: [ig.empty("trophy", L("Dieses Turnier gibt es nicht mehr.", "This tournament is gone."))] } };
        if (d.archived) {
          const s = d.summary;
          return {
            title: headName(s.name), sub: `${days(s.startDate, s.endDate)} · ${s.size} ${t(L("Teams", "teams"))} · ${cash(s.prize)}`,
            left: { nodes: s.result ? [ig.scroll("comp/arch", ig.panel(L("Platzierungen", "Placings"), h("div", { class: "c-top" }, s.result.placings.map((p) => h("div", { class: p.teamId === me() ? "me" : "" }, h("em", { class: p.place === 1 ? "c-gold" : "" }, place(p.place)), mark(club(p.teamId)), h("b", null, nameOf(club(p.teamId))), h("small", null, p.prize ? cash(p.prize) : ""))))))] : [ig.empty("close", L("Abgesagt", "Cancelled"))] },
            right: { nodes: [s.result && s.result.champion != null ? ig.panel(null, h("div", { class: "c-champ" }, mark(club(s.result.champion)), h("b", null, nameOf(club(s.result.champion))), h("small", null, s.result.runnerUp != null ? t(L("{s} im Final gegen {r}", "{s} in the final against {r}"), { s: s.result.score || "", r: nameOf(club(s.result.runnerUp)) }) : ""))) : null, s.money ? moneyPanel(s.money.lines, s.money.net) : null] },
          };
        }
        const c = d.card;
        const cfg = d.cfg;
        const by = d.funder ? d.funder.name : c.host;
        const head = { title: headName(c.name), sub: [c.ai || c.organized ? (by && by !== c.name ? t(L("von {h}", "by {h}"), { h: by }) : t(L("Von einem Veranstalter", "Run by an organizer"))) : t(L("Dein Turnier", "Your tournament")), word(X().STATUS, c.status), c.status === "running" ? t(L("Tag {a} von {n}", "Day {a} of {n}"), { a: c.day, n: c.days }) : days(d.startDate, d.endDate)].join(" · ") };
        if (part === "tree") {
          const i = Math.min(at == null ? d.stageIndex || 0 : at, d.stages.length - 1);
          const st = d.stages[i];
          return { ...head, sub: [word(X().STAGE_KEY, st.key), word(X().STAGE_TYPE, st.type), st.drawn ? null : t(L("Vorschau", "Preview")), !st.drawn && st.preview && st.preview.kind === "de" ? t(L("Lower Bracket mit {n} Runden", "lower bracket with {n} rounds"), { n: st.preview.lower.length }) : null, st.clash && d.camps && d.camps.length === 2 ? `${d.camps[0].label} ${st.clash[0]}:${st.clash[1]} ${d.camps[1].label}` : null].filter(Boolean).join(" · "), full: [stage(st)] };
        }
        if (part === "teams" && d.mixed) return { ...head, ...teamsView() };
        if (part === "field") {
          const ld = ig.listDetail({ id: "comp/tf/" + id, items: d.invites, key: (r) => String(r.teamId), row: (r) => ({ cls: r.teamId === me() ? "c-rk0 me" : "", art: mark(T1(r.teamId)), title: nameOf(T1(r.teamId)), sub: [(d.names[r.teamId] || {}).rank ? "#" + d.names[r.teamId].rank : null, word(X().WHY, r.why)].filter(Boolean).join(" · "), side: tag(word(X().INV_STATUS, r.status), tone(X().INV_STATUS, r.status)) }), run: (r) => (cfg.nations ? null : showClub(r.teamId)), detail: (r) => ig.panel(null, h("div", { class: "c-evhead" }, mark(T1(r.teamId)), h("div", null, h("b", null, nameOf(T1(r.teamId))), h("small", null, String((d.names[r.teamId] || {}).region || "").toUpperCase()))), ig.kv([[L("Rangliste", "Ranking"), (d.names[r.teamId] || {}).rank ? "#" + d.names[r.teamId].rank : "–"], r.status === "pending" ? [L("Antwort bis", "Answer by"), day(r.answerOn)] : null, r.chance != null ? [L("Chance auf Zusage", "Chance of a yes"), typeof r.chance === "number" ? Math.round(r.chance * (r.chance <= 1 ? 100 : 1)) + " %" : String(r.chance)] : null, ((d.lineups || {})[r.teamId] || []).length ? [L("Aufstellung", "Line-up"), d.lineups[r.teamId].map((p) => (typeof p === "object" ? p.name : ((C().players || []).find((k) => k && k.id === p) || {}).name)).join(", ")] : null])) });
          return { ...head, left: { nodes: [ig.scroll("comp/tf", ld.list)] }, right: { nodes: [ld.detail] } };
        }
        if (part === "spons") {
          if (!d.sponsors.length) return { ...head, left: { nodes: [ig.empty("briefcase", L("Keine Sponsoren", "No sponsors"))] } };
          const ld = ig.listDetail({ id: "comp/tsp/" + id, items: d.sponsors, key: (s) => String(s.id), row: (s) => ({ art: ctx.icon("briefcase", 30), title: s.status === "future" ? L("Noch unbekannt", "Not known yet") : s.name, sub: word(X().TIER, s.tier), side: s.status === "future" ? "" : cash(s.amount) }), run: () => toRight(), detail: (s) => [ig.panel(word(X().TIER, s.tier), ig.big([{ label: s.status === "future" ? L("Noch unbekannt", "Not known yet") : s.name, value: s.status === "future" ? "?" : cash(s.amount), sub: word(X().SP_STATUS, s.status) }])), s.status === "offered" ? btns(ig.btn2("comp/sp/y", "check", L("Annehmen", "Accept"), () => act("sponsor", { id, sponsor: s.id, yes: true })), ig.btn2("comp/sp/n", "close", L("Ablehnen", "Decline"), () => act("sponsor", { id, sponsor: s.id, yes: false }))) : null] });
          return { ...head, left: { nodes: [ig.scroll("comp/tsp", ld.list)] }, right: { nodes: [ld.detail] } };
        }
        if (part === "money" && d.budget) return { ...head, left: { nodes: [ig.scroll("comp/tmon", moneyPanel(d.budget.lines, d.budget.net, d.budget.ownPrize))] }, right: { nodes: [ig.scroll("comp/tfor", ig.panel(L("Prognose beim Ankündigen", "Forecast when announced"), ecoRows(d.budget.forecast)))] } };
        if (part === "prizes") {
          const rows = d.placings && d.placings.length ? d.placings.map((p) => h("div", { class: p.teamId === me() ? "me" : "" }, h("em", { class: p.place === 1 ? "c-gold" : "" }, place(p.place)), mark(T1(p.teamId)), h("b", null, nameOf(T1(p.teamId))), h("small", null, p.prize ? cash(p.prize) : ""))) : d.prizes.map(prizeRow);
          return { ...head, left: { nodes: [ig.scroll("comp/tpr", ig.panel(t(L("Preisgeld {m}", "Prize pool {m}"), { m: cash(cfg.prize) }), h("div", { class: "c-top" }, rows)))] } };
        }
        const open = d.invites.find((r) => r.userInvite && r.status === "pending");
        const res = d.result;
        const nextM = c.status === "running" ? d.stages.flatMap((s) => s.slots).find((s) => s.winner == null && s.a >= 0 && s.b >= 0 && s.a != null && s.b != null && (s.a === me() || s.b === me())) : null;
        const b = d.budget;
        return {
          ...head,
          left: {
            nodes: [
              ig.panel(null, h("div", { class: "c-evhead" }, cupOf(c), h("div", null, h("b", null, cash(cfg.prize)), h("small", null, t(L("Preisgeld", "Prize pool"))))), ig.kv([[L("Termin", "Dates"), days(d.startDate, d.endDate)], [L("Feld", "Field"), `${c.size} × ${vs(c)}`], [L("Format", "Format"), word(X().FORMAT, cfg.format.type)], [L("Austragung", "Where"), cfg.lan ? `LAN · ${c.circuit && c.circuit.city ? c.circuit.city : word(X().VENUE, cfg.venue)}` : t(L("Online", "Online"))], [L("Gastgeber", "Host"), by && by !== c.name ? by : L("Ein Veranstalter", "An organizer")], d.funder && d.funder.fee ? [L("Deine Gage", "Your fee"), cash(d.funder.fee)] : null])),
              d.internal ? ig.line(cfg.nations ? L("Die Spiele der Nationalteams werden simuliert.", "The national teams' matches are simulated.") : L("Die Spiele deines Teams werden simuliert.", "Your team's matches are simulated."), "dim") : null,
            ],
          },
          right: {
            nodes: [
              res && res.champion != null ? ig.panel(null, h("div", { class: "c-champ" }, mark(T1(res.champion)), h("b", null, nameOf(T1(res.champion))), h("small", null, res.runnerUp != null ? t(L("{s} im Final gegen {r}", "{s} in the final against {r}"), { s: res.score || "", r: nameOf(T1(res.runnerUp)) }) : "")), res.own ? ig.kv([[L("Dein Team", "Your team"), `${place(res.own.place)} · ${cash(res.own.prize)}`]]) : null, res.flop ? ig.line(L("Das Turnier gilt als Flop: das kostet Ansehen.", "The tournament counts as a flop: that costs reputation."), "c-bad") : null) : null,
              d.cancelled ? ig.panel(L("Abgesagt", "Cancelled"), ig.line(t(L("Am {d}. Zurück: {m}.", "On {d}. Refunded: {m}."), { d: day(d.cancelled.date), m: cash(d.cancelled.refund || 0) }))) : null,
              nextM ? ig.panel(L("Dein nächstes Spiel", "Your next match"), h("div", { class: "c-solo1" }, match({ ...one(nextM), key: "comp/tnext" }))) : null,
              open ? [ig.panel(L("Einladung an dein Team", "Invitation to your team"), ig.line(t(L("{h} lädt dich ein. Antwort bis {d}.", "{h} invites you. Answer by {d}."), { h: d.host.name, d: day(open.answerOn) }))), btns(ig.btn2("comp/ti/y", "check", d.mixed && d.mixed.kind === "draft" ? L("Zusagen und draften", "Accept and draft") : L("Zusagen", "Accept"), () => answer(true)), ig.btn2("comp/ti/n", "close", L("Absagen", "Decline"), () => answer(false)))] : null,
              !c.ai && c.status === "announced" ? [ig.panel(L("Bis zum Start", "Until the start"), ig.meter(L("Zusagen", "Accepted"), c.accepted / (c.planned || 1), `${c.accepted} / ${c.planned}`), ig.kv([[L("Antworten offen", "Answers open"), c.pending], b ? [L("Sponsoren zugesagt", "Sponsors signed"), cash(d.sponsors.filter((s) => s.status === "accepted").reduce((a, s) => a + s.amount, 0))] : null, b ? [b.startPayment >= 0 ? L("Am ersten Tag erhältst du", "On the first day you get") : L("Am ersten Tag zahlst du", "On the first day you pay"), cash(Math.abs(b.startPayment))] : null])), btns(ig.btn2("comp/tc", "close", b ? L("Turnier absagen", "Cancel the tournament") : L("Aus dem Kalender nehmen", "Take it off the calendar"), cancel))] : null,
              c.status !== "announced" && !res && !d.cancelled && !nextM ? ig.panel(L("Läuft", "Running"), ig.line(c.own && c.own.status === "out" ? L("Dein Team ist ausgeschieden.", "Your team is out.") : c.own ? L("Dein Team ist noch dabei.", "Your team is still in.") : L("Ohne dein Team.", "Without your team."))) : null,
              c.ai && c.status === "announced" && !open ? ig.panel(L("Feld", "Field"), h("div", { class: "c-crests" }, d.invites.slice(0, 16).map((r) => mark(T1(r.teamId))))) : null,
            ].flat(),
          },
        };
      },
    };
    return self;
  };
  const prizeRow = (r) => h("div", null, h("em", { class: r.from === 1 ? "c-gold" : "" }, span(r.from, r.to)), h("b", null, r.to > r.from ? t(L("je Team", "each")) : ""), h("small", null, cash(r.each)));
  const moneyPanel = (lines, net, prize) => ig.panel(L("Abrechnung", "Money sheet"), h("div", { class: "c-top" }, lines.map((l) => h("div", null, h("em", { class: "c-dim" }, day(l.date)), h("b", null, word(X().LINE, l.key)), h("small", { class: l.amount >= 0 ? "c-ok" : "" }, signed(l.amount)))), net != null ? h("div", { class: "c-sum" }, h("b", null, t(L("Ergebnis", "Result"))), h("small", { class: net >= 0 ? "c-ok" : "c-bad" }, signed(net))) : null, prize ? h("div", null, h("b", null, t(L("Preisgeld deines Teams", "Your team's prize money"))), h("small", null, cash(prize))) : null));
  const ecoRows = (eco) => {
    const about = (map, l) => { const x = map[l.key]; if (!x || !x[1]) return null; const v = l.vars || {}; return t(x[1], { ...v, price: v.price != null ? cash(v.price) : "", fee: v.fee != null ? cash(v.fee) : "", viewers: v.viewers != null ? nf(v.viewers) : "", needed: v.needed != null ? cash(v.needed) : "" }); };
    const one = (map, l, value) => h("div", { class: "c-eco" }, h("span", null, h("b", null, word(map, l.key)), about(map, l) ? h("small", null, about(map, l)) : null), h("em", null, value));
    return [h("span", { class: "g-k" }, t(L("Kosten", "Costs"))), eco.costs.map((l) => one(X().COST, l, cash(l.amount))), h("span", { class: "g-k" }, t(L("Einnahmen (Prognose)", "Income (forecast)"))), eco.income.map((l) => one(X().INCOME, l, l.low === l.high ? cash(l.exp) : `${cash(l.low)} – ${cash(l.high)}`)), h("div", { class: "c-eco sum" }, h("span", null, h("b", null, t(L("Erwartet", "Expected"))), h("small", null, `${signed(eco.netLow)} … ${signed(eco.netHigh)}`)), h("em", { class: eco.netExp >= 0 ? "c-ok" : "c-bad" }, signed(eco.netExp)))];
  };

  // ------------------------------------------------------------------ hosting a tournament

  const W = { st: null, cfg: null, pv: null, host: "self", organizer: "", seq: 0, timer: 0, month: null, from: null };
  const homeRegion = () => { const o = W.st.clubs.find((x) => x.own); return o ? o.region : (club(me()) || {}).region || null; };
  const freeStart = () => {
    const st = W.st;
    const first = addDays(st.today, Math.max(st.minLead, 14));
    for (let i = 0, d = first; i < 60; i++, d = addDays(d, 1)) {
      const end = addDays(d, 4);
      if (!st.fixtures.some((f) => f >= d && f <= end) && !st.own.some((o) => !(o.endDate < d || o.startDate > end))) return d;
    }
    return first;
  };
  const maxSize = (n) => W.st.sizes.filter((s) => s <= n).pop() || 4;
  const tuned = (cfg, key) => {
    const st = W.st;
    const mineR = homeRegion();
    if (cfg.invite.mode === "regions" && !cfg.invite.regions.length && mineR) cfg.invite.regions = key === "ewc" ? st.regions.map((r) => r.id) : [mineR];
    if (key === "open" && mineR) cfg.invite = { mode: "regions", regions: [mineR], picks: [] };
    if (st.hostTeamId == null || (!st.hostTeamId && !st.clubs.some((x) => x.own))) cfg.includeOwn = false;
    if (key) cfg.size = Math.min(cfg.size, maxSize(cfg.nations ? st.nations.length : st.clubs.length));
    return cfg;
  };
  const changed = (page, reset) => {
    if (reset) W.cfg.days = null;
    clearTimeout(W.timer);
    const seq = ++W.seq;
    W.timer = setTimeout(async () => {
      const pv = await TR().call("preview", { cfg: W.cfg }).catch(() => null);
      if (seq !== W.seq || !pv) return;
      const name = W.cfg.name;
      W.pv = pv;
      W.cfg = Object.assign(pv.cfg, { name });
      page.draw();
    }, 90);
    page.draw();
  };
  const set = (page, fn, reset = true) => (fn(W.cfg), changed(page, reset));
  const theHost = () => (W.pv && W.pv.hosts && W.host !== "self" && W.host !== "organizer" ? W.pv.hosts.find((x) => x.id === W.host) || null : null);
  const hostStop = (o) => (!o ? null : o.blockedText ? o.blockedText : W.pv.hostLead ? W.pv.hostLead : W.pv.asksOpen >= W.pv.asksMax ? t(L("Es sind schon {n} Anfragen offen: warte erst ihre Antworten ab.", "{n} requests are already open: wait for their answers first."), { n: W.pv.asksOpen }) : null);
  const stepsOf = (c) => { const x = safe(() => TR().stages(c), []); return (Array.isArray(x) ? x : [x]).map((k) => t(k)).join(" + "); };
  const theName = () => W.cfg.name || (W.pv && W.pv.name) || t(L("Neues Turnier", "New tournament"));

  /** a value with less and more */
  const stepRow = (key, label, value, dec, inc) => h("div", { class: "c-step" }, h("span", null, text(label)), h("button", { class: "g-btn2", "data-focus-key": key + "/m", onclick: dec, "aria-label": "-" }, "−"), h("b", null, text(value)), h("button", { class: "g-btn2", "data-focus-key": key + "/p", onclick: inc, "aria-label": "+" }, "+"));
  /** a few words side by side, one of them on */
  const optRow = (key, list, on, pick) => h("div", { class: "c-opts" }, list.map((x) => h("button", { class: ["g-btn2", (Array.isArray(on) ? on.includes(x.id) : x.id === on) && "on"], disabled: x.off ? true : null, "data-focus-key": `${key}/${x.id}`, onclick: () => pick(x.id) }, text(x.title))));
  const swRow = (key, title, sub, on, run, i) => ig.row({ key, i, title, sub, run, side: h("i", { class: ["c-switch", on && "on"] }) });
  const clampTo = (x, a, b) => Math.max(a, Math.min(b, x));

  const fieldEdit = (page) => ({
    title: L("Teilnehmer", "Field"),
    view: () => {
      const { st, cfg: c, pv } = W;
      const sizes = st.sizes.filter((n) => n <= (c.nations ? st.nations.length : st.clubs.length));
      const si = Math.max(0, sizes.indexOf(c.size));
      const tog = (list, id) => (list.includes(id) ? list.filter((y) => y !== id) : list.concat([id]));
      const right = [];
      if (!c.nations && c.invite.mode === "regions") right.push(ig.panel(L("Regionen", "Regions"), optRow("comp/w/reg", st.regions.map((r) => ({ id: r.id, title: r.short || r.name })), c.invite.regions, (id) => set(page, (x) => (x.invite.regions = tog(x.invite.regions, id))))));
      if (c.teamSize < 3 && c.includeOwn && st.roster.length) right.push(ig.panel(t(L("Deine Spieler ({n})", "Your players ({n})"), { n: c.teamSize }), optRow("comp/w/lu", st.roster.map((p) => ({ id: p.id, title: p.name, off: p.user })), (c.lineup || []).concat(st.roster.filter((p) => p.user).map((p) => p.id)), (id) => set(page, (x) => (x.lineup = tog(x.lineup || [], id).slice(-x.teamSize)), false)), ig.line(st.career === "player" ? L("Du spielst immer selbst.", "You always play yourself.") : L("Ohne Auswahl spielen die Besten.", "Without a choice the best play."), "dim")));
      if (!c.nations && c.invite.mode === "pick") right.push(ig.scroll("comp/w/pick", h("div", { class: "g-hd" }, t(L("Deine Auswahl ({n} von {m})", "Your picks ({n} of {m})"), { n: c.invite.picks.length + (c.includeOwn ? 1 : 0), m: c.size })), h("div", { class: "g-cards g-rows" }, st.clubs.filter((x) => !x.own).slice(0, 80).map((x, i) => ig.row({ key: "comp/w/p/" + x.id, i, cls: c.invite.picks.includes(x.id) ? "c-chosen" : "", art: mark(club(x.id)), title: x.name, sub: `#${x.rank}`, side: c.invite.picks.includes(x.id) ? ctx.icon("check", 24) : null, run: () => set(page, (y) => (y.invite.picks = tog(y.invite.picks, x.id))) })))));
      else if (pv && pv.field) right.push(ig.panel(t(L("Eingeladen werden ({n})", "Invited ({n})"), { n: pv.field.length }), h("div", { class: "c-crests" }, pv.field.slice(0, 32).map((x) => (c.nations ? h("span", { class: "c-abb" }, x.abbrev || x.name) : mark(club(x.id))))), ig.line(t(L("Dazu {n} Ersatzteams, falls jemand absagt.", "Plus {n} replacement teams in case someone declines."), { n: pv.reserve }), "dim")));
      return {
        title: L("Teilnehmer", "Field"), sub: theName(),
        left: {
          nodes: [
            ig.panel(null, stepRow("comp/w/size", L("Teams", "Teams"), c.size, () => set(page, (x) => (x.size = sizes[clampTo(si - 1, 0, sizes.length - 1)])), () => set(page, (x) => (x.size = sizes[clampTo(si + 1, 0, sizes.length - 1)]))), optRow("comp/w/ts", [3, 2, 1].map((n) => ({ id: n, title: `${n}v${n}`, off: c.nations && n !== 3 })), c.teamSize, (n) => set(page, (x) => (x.teamSize = n))), c.nations ? ig.line(L("Nationalteams mit ihren besten drei Spielern. Ihre Spiele werden simuliert.", "National teams with their best three players. Their matches are simulated."), "dim") : c.teamSize < 3 && st.smallSim ? ig.line(L("Die Spiele deines Teams werden simuliert.", "Your team's matches are simulated."), "dim") : null),
            !c.nations && st.hostTeamId != null ? swRow("comp/w/own", L("Mein Team spielt mit", "My team plays"), L("Es sagt immer zu", "It always accepts"), c.includeOwn, () => set(page, (x) => (x.includeOwn = !x.includeOwn))) : null,
            c.nations ? null : h("div", { class: "g-hd" }, t(L("Wer eingeladen wird", "Who gets invited"))),
            c.nations ? null : h("div", { class: "g-cards g-rows" }, Object.keys(X().INVITE).map((k, i) => ig.row({ key: "comp/w/inv/" + k, i, cls: c.invite.mode === k ? "c-chosen" : "", title: X().INVITE[k], sub: X().INVITE_HINT[k], side: c.invite.mode === k ? ctx.icon("check", 24) : null, run: () => set(page, (x) => { x.invite.mode = k; if (k === "regions" && !x.invite.regions.length && homeRegion()) x.invite.regions = [homeRegion()]; }) }))),
          ],
        },
        right: { nodes: right },
      };
    },
  });
  const stagesPanel = () => (W.pv && W.pv.stages ? ig.panel(L("Ablauf", "Stages"), h("div", { class: "c-top" }, W.pv.stages.map((s) => h("div", null, h("b", null, word(X().STAGE_KEY, s.key), h("i", null, TR().stageText(s))), h("small", null, t(s.days === 1 ? L("1 Tag", "1 day") : L("{n} Tage", "{n} days"), { n: s.days }))))), W.pv.warnings.length ? W.pv.warnings.map((w) => ig.line(w.text, "c-gold")) : null) : null);
  const formatEdit = (page) => ({
    title: L("Format", "Format"),
    parts: [{ id: "type", title: L("Format", "Format") }, { id: "bo", title: L("Serien", "Series") }],
    view: (v, part) => {
      const c = W.cfg;
      const f = c.format;
      const F = (fn) => set(page, (x) => fn(x.format));
      const base = { title: L("Format", "Format"), sub: theName() };
      if (part === "bo") {
        const rows = [f.type === "open" ? ["qualifier", L("Qualifikation", "Qualifier")] : null, f.type === "groups" || f.type === "league" ? ["groups", L("Gruppen", "Groups")] : null, f.type === "swiss" || f.type === "open" ? ["swiss", "Swiss"] : null, ...(f.type !== "league" ? [["playoffs", L("Playoff-Runden", "Playoff rounds")], ["semi", L("Halbfinals", "Semi-finals")], ["final", L("Final", "Final")]] : [])].filter(Boolean);
        return { ...base, left: { nodes: [ig.panel(null, rows.map(([k, label]) => h("div", { class: "c-boline" }, h("span", null, text(label)), optRow("comp/w/bo/" + k, [1, 3, 5, 7].map((n) => ({ id: n, title: "Bo" + n })), c.bo[k], (n) => set(page, (x) => (x.bo[k] = n))))))] }, right: { nodes: [stagesPanel()] } };
      }
      const off = (k) => (k === "swiss" && c.size < 8) || (k === "open" && c.size < 32) || (k === "league" && c.size > 10);
      const po = f.type === "groups" || f.type === "swiss" || f.type === "open";
      const three = () => swRow("comp/w/third", L("Spiel um Platz 3", "Third place match"), "", f.third, () => F((x) => (x.third = !x.third)));
      const again = () => swRow("comp/w/reset", L("Bracket-Reset im Grand Final", "Bracket reset in the grand final"), "", f.reset, () => F((x) => (x.reset = !x.reset)));
      const adv = Math.max(1, Math.ceil(c.size / f.groups) - 1);
      return {
        ...base,
        left: { nodes: [h("div", { class: "g-cards g-rows" }, ["se", "de", "groups", "swiss", "open", "league"].map((k, i) => ig.row({ key: "comp/w/f/" + k, i, first: f.type === k, cls: f.type === k ? "c-chosen" : "", off: off(k), title: X().FORMAT[k], sub: X().FORMAT_SHORT[k], side: f.type === k ? ctx.icon("check", 24) : null, run: () => F((x) => (x.type = k)) })))] },
        right: {
          nodes: [ig.scroll("comp/w/fo",
            ig.panel(null, ig.line(X().FORMAT_HINT[f.type], "dim"),
              f.type === "groups" ? [optRow("comp/w/gk", [{ id: "rr", title: L("Jeder gegen jeden", "Round robin") }, { id: "gsl", title: "GSL" }], f.groupKind, (k) => F((x) => (x.groupKind = k))), stepRow("comp/w/gn", L("Gruppen", "Groups"), f.groups, () => F((x) => (x.groups = clampTo(x.groups - 1, 1, Math.max(1, Math.floor(c.size / 3))))), () => F((x) => (x.groups = clampTo(x.groups + 1, 1, Math.max(1, Math.floor(c.size / 3)))))), f.groupKind === "rr" ? stepRow("comp/w/ga", L("Weiter pro Gruppe", "Through per group"), f.advance, () => F((x) => (x.advance = clampTo(x.advance - 1, 1, adv))), () => F((x) => (x.advance = clampTo(x.advance + 1, 1, adv)))) : null] : null,
              f.type === "swiss" || f.type === "open" ? [stepRow("comp/w/sw", L("Siege bis weiter", "Wins to go through"), f.wins, () => F((x) => (x.wins = clampTo(x.wins - 1, 2, 4))), () => F((x) => (x.wins = clampTo(x.wins + 1, 2, 4)))), stepRow("comp/w/sl", L("Niederlagen bis raus", "Losses to go out"), f.losses, () => F((x) => (x.losses = clampTo(x.losses - 1, 2, 4))), () => F((x) => (x.losses = clampTo(x.losses + 1, 2, 4))))] : null,
              f.type === "open" ? optRow("comp/w/cut", [8, 16, 32].filter((n) => n < c.size).map((n) => ({ id: n, title: t(L("Quali auf {n}", "Qualifier to {n}"), { n }) })), f.cutTo, (n) => F((x) => (x.cutTo = n))) : null,
              po ? [h("span", { class: "g-k" }, t(L("Playoffs", "Playoffs"))), optRow("comp/w/po", [{ id: "se", title: L("K.-o.", "Knockout") }, { id: "de", title: L("Upper + Lower", "Upper + lower") }], f.playoff, (k) => F((x) => (x.playoff = k)))] : null,
              h("span", { class: "g-k" }, t(L("Setzliste", "Seeding"))), optRow("comp/w/seed", Object.keys(X().SEEDING).map((k) => ({ id: k, title: X().SEEDING[k] })), c.seeding, (k) => set(page, (x) => (x.seeding = k), false))),
            (po && f.playoff === "se") || f.type === "se" ? three() : (po && f.playoff === "de") || f.type === "de" ? again() : null,
            stagesPanel())],
        },
      };
    },
  });
  const dateEdit = (page) => ({
    title: L("Termin", "Dates"),
    action: (a) => {
      const n = a === "aux" ? -1 : a === "aux2" ? 1 : 0;
      if (!n) return false;
      turnMonth(n);
      page.draw();
      return true;
    },
    hints: () => [["aux", L("Monat zurück", "Previous month")], ["aux2", L("Monat vor", "Next month")]],
    view: () => {
      const { st, cfg: c, pv } = W;
      const base = W.month || c.startDate.slice(0, 7);
      const [y, m] = base.split("-").map(Number);
      const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
      const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const cells = Array.from({ length: n }, (_, i) => {
        const iso = `${base}-${String(i + 1).padStart(2, "0")}`;
        const evs = st.calendar.filter((e) => iso >= e.startDate && iso <= e.endDate);
        const ok = iso >= addDays(st.today, st.minLead) && iso <= st.seasonEnd;
        const own1 = st.own.find((o) => iso >= o.startDate && iso <= o.endDate);
        const inside = pv && iso >= c.startDate && iso <= pv.endDate;
        return h("button", { class: ["c-day", inside && "take", !ok && "out", iso === st.today && "today", iso === c.startDate && "on"], style: i ? null : { gridColumn: lead + 1 }, disabled: ok ? null : true, "data-focus-key": "comp/w/d/" + iso, "data-focus-default": iso === c.startDate ? "1" : null, onclick: () => set(page, (x) => (x.startDate = iso), false) }, h("b", null, String(i + 1)), evs[0] ? h("i", { class: ["c-chipev", evs[0].big ? "t-rlcs-top" : "t-rlcs"] }, evs[0].name) : own1 ? h("i", { class: "c-chipev t-own" }, own1.name) : null, st.fixtures.includes(iso) ? h("i", { class: "c-dot" }) : null);
      });
      const turn = (k) => (turnMonth(k), page.draw());
      const cl = (pv && pv.clash) || { fixtures: [], events: [], tours: [] };
      const bad = [cl.fixtures.length ? [t(L("Dein Team spielt an diesen Tagen: {d}.", "Your team plays on these days: {d}."), { d: cl.fixtures.map(day).join(", ") }), "c-bad"] : null, ...cl.tours.map((k) => [t(L("Überschneidet sich mit deinem Turnier {n}.", "Overlaps your tournament {n}."), { n: k }), "c-bad"]), ...cl.events.map((e) => [t(L("Gleichzeitig: {n}. Teams dort sagen eher ab.", "At the same time: {n}. Teams playing there tend to decline."), { n: e.name }), e.big || e.mine ? "c-gold" : "dim"])].filter(Boolean);
      return {
        title: L("Termin", "Dates"), sub: theName(),
        left: { nodes: [h("div", { class: ["c-cal c-pickday g-glass mv", lead + n > 35 && "six"] }, h("div", { class: "c-calh" }, h("button", { class: "g-btn2", "data-focus-key": "comp/w/prev", onclick: () => turn(-1) }, ctx.icon("back", 20)), h("b", null, `${safe(() => g("monthName")(m - 1), "") || ""} ${y}`), h("button", { class: "g-btn2 c-flip", "data-focus-key": "comp/w/next", onclick: () => turn(1) }, ctx.icon("back", 20))), h("div", { class: "c-dows" }, [1, 2, 3, 4, 5, 6, 0].map((k) => h("span", null, String(call("dowShort", k) || "").slice(0, 2)))), h("div", { class: "c-month" }, cells))] },
        right: {
          nodes: [
            ig.panel(L("Dein Turnier", "Your tournament"), h("b", { class: "c-date" }, pv ? days(pv.startDate, pv.endDate) : day(c.startDate)), pv ? h("div", null, pv.stages.map((s, i) => stepRow("comp/w/days/" + i, word(X().STAGE_KEY, s.key), t(s.days === 1 ? L("1 Tag", "1 day") : L("{n} Tage", "{n} days"), { n: s.days }), () => set(page, (x) => { x.days = pv.stages.map((k) => k.days); x.days[i] = clampTo(x.days[i] - 1, 1, 10); }, false), () => set(page, (x) => { x.days = pv.stages.map((k) => k.days); x.days[i] = clampTo(x.days[i] + 1, 1, 10); }, false)))) : null),
            ig.panel(L("Überschneidungen", "Clashes"), bad.length ? bad.map(([x, k]) => ig.line(x, k)) : ig.line(L("Keine: freie Bahn.", "None: all clear."), "c-ok")),
          ],
        },
      };
    },
  });
  const turnMonth = (n) => {
    const [y, m] = (W.month || W.cfg.startDate.slice(0, 7)).split("-").map(Number);
    W.month = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  };
  const venueEdit = (page) => ({
    title: L("Austragung", "Where"),
    view: () => {
      const c = W.cfg;
      const fee = 50 * (W.st.scale || 1);
      const pick = (map, key, on, fn) => Object.keys(map).map((k, i) => ig.row({ key: `comp/w/${key}/${k}`, i, cls: on === k ? "c-chosen" : "", title: map[k][0], sub: map[k][1], side: on === k ? ctx.icon("check", 24) : null, run: () => set(page, (x) => fn(x, k), false) }));
      return {
        title: L("Austragung", "Where"), sub: theName(),
        left: { nodes: [h("div", { class: "g-cards g-rows" }, ig.row({ key: "comp/w/online", first: !c.lan, cls: !c.lan ? "c-chosen" : "", art: ctx.icon("globe", 30), title: L("Online", "Online"), sub: L("Günstig, keine Halle, keine Tickets.", "Cheap, no venue, no tickets."), side: c.lan ? null : ctx.icon("check", 24), run: () => set(page, (x) => (x.lan = false), false) }), ig.row({ key: "comp/w/lan", i: 1, first: c.lan, cls: c.lan ? "c-chosen" : "", art: ctx.icon("users", 30), title: L("LAN", "LAN"), sub: L("Halle, Reisen, Tickets: teurer, mehr Prestige.", "Venue, travel, tickets: dearer, more prestige."), side: c.lan ? ctx.icon("check", 24) : null, run: () => set(page, (x) => (x.lan = true), false) }), c.lan ? h("div", { class: "g-hd" }, t(L("Halle", "Venue"))) : null, c.lan ? pick(X().VENUE, "ven", c.venue, (x, k) => (x.venue = k)) : null)] },
        right: { nodes: [h("div", { class: "g-hd" }, t(L("Produktion", "Production"))), h("div", { class: "g-cards g-rows" }, pick(X().PRODUCTION, "prod", c.production, (x, k) => (x.production = k))), ig.panel(null, stepRow("comp/w/fee", L("Startgeld pro Team", "Entry fee per team"), c.entryFee ? cash(c.entryFee) : L("keines", "none"), () => set(page, (x) => (x.entryFee = Math.max(0, x.entryFee - fee)), false), () => set(page, (x) => (x.entryFee = x.entryFee + fee), false)))] },
      };
    },
  });
  const prizeEdit = (page) => ({
    title: L("Preisgeld", "Prize pool"),
    view: () => {
      const { cfg: c, pv } = W;
      const mag = Math.pow(10, Math.floor(Math.log10(Math.max(c.prize, 1000))));
      const min = pv ? pv.eco.minPrize : 0;
      const bump = (d) => set(page, (x) => (x.prize = Math.max(0, Math.round((x.prize + d) / (mag / 4)) * (mag / 4))), false);
      const cust = c.dist === "custom" && Array.isArray(c.custom) && pv && Array.isArray(pv.bands) && pv.bands.length === c.custom.length;
      const sum = cust ? c.custom.reduce((a, b) => a + b, 0) : 100;
      const btn = (k, x, d) => h("button", { class: "g-btn2", "data-focus-key": "comp/w/pz/" + k, onclick: () => bump(d) }, x);
      return {
        title: L("Preisgeld", "Prize pool"), sub: theName(),
        left: {
          nodes: [
            ig.panel(null, h("b", { class: ["c-prize", c.prize < min && "c-bad"] }, cash(c.prize)), h("div", { class: "c-opts" }, btn("mm", "−" + cash(mag), -mag), btn("m", "−" + cash(mag / 4), -mag / 4), btn("p", "+" + cash(mag / 4), mag / 4), btn("pp", "+" + cash(mag), mag)), ig.line(t(L("Minimum für dieses Feld: {m}", "Minimum for this field: {m}"), { m: cash(min) }), c.prize < min ? "c-bad" : "dim"), min ? optRow("comp/w/pq", [1, 2, 5, 10].map((k) => ({ id: Math.round(min * k), title: cash(min * k) })), c.prize, (n) => set(page, (x) => (x.prize = n), false)) : null),
            h("div", { class: "g-hd" }, t(L("Verteilung", "Distribution"))),
            h("div", { class: "g-cards g-rows" }, Object.keys(X().DIST).map((k, i) => ig.row({ key: "comp/w/dist/" + k, i, cls: c.dist === k ? "c-chosen" : "", title: X().DIST[k][0], sub: X().DIST[k][1], side: c.dist === k ? ctx.icon("check", 24) : null, run: () => set(page, (x) => { x.dist = k; if (k === "custom" && (!x.custom || x.custom.reduce((a, b) => a + b, 0) !== 100)) x.custom = null; }, false) }))),
          ],
        },
        right: { nodes: [cust ? ig.panel(t(L("Anteile (zusammen {s} %)", "Shares (together {s}%)"), { s: sum }), pv.bands.map(([a, b], i) => stepRow("comp/w/cb/" + i, span(a, b), c.custom[i] + " %", () => set(page, (x) => (x.custom[i] = clampTo(x.custom[i] - 5, 0, 100)), false), () => set(page, (x) => (x.custom[i] = clampTo(x.custom[i] + 5, 0, 100)), false))), sum !== 100 ? ig.line(L("Zusammen müssen es 100 % sein.", "They must add up to 100%."), "c-bad") : null) : pv ? ig.panel(L("So wird verteilt", "How it is split"), h("div", { class: "c-top" }, pv.prizes.map(prizeRow))) : null] },
      };
    },
  });
  const hostEdit = (page) => ({
    title: L("Wer bezahlt?", "Who pays?"),
    view: () => {
      const { pv } = W;
      const org = pv.organized || { used: 0, max: 3 };
      const items = [{ id: "self", icon: "coin", name: L("Du selbst", "Yourself"), sub: t(L("Anzahlung {m}", "Deposit {m}"), { m: cash(pv.eco.deposit) }) }, { id: "organizer", icon: "trophy", name: L("Ein Veranstalter", "An organizer"), sub: t(L("Diese Saison {n} von {m}", "This season {n} of {m}"), { n: org.used, m: org.max }) }, ...(pv.hosts || []).map((o) => ({ id: o.id, o, icon: { sponsor: "briefcase", coach: "user", creator: "star" }[o.kind] || "users", name: o.name, sub: o.kindText + (o.sub ? ` · ${o.sub}` : "") }))];
      const ld = ig.listDetail({
        id: "comp/w/host",
        items,
        key: (x) => x.id,
        row: (x) => ({ cls: W.host === x.id ? "c-chosen" : "", art: ctx.icon(x.icon, 30), title: x.name, sub: x.sub, side: W.host === x.id ? ctx.icon("check", 26) : x.o ? tag(x.o.blocked ? (x.o.blocked === "pending" ? L("Anfrage offen", "Request open") : L("Noch nicht wieder", "Not again yet")) : x.o.bandText, x.o.blocked || x.o.band < 2 ? "bad" : x.o.band > 2 ? "good" : "gold") : null }),
        run: (x) => { W.host = x.id; page.draw(); },
        detail: (x) => {
          if (x.id === "self") return ig.panel(x.name, ig.big([{ label: L("Anzahlung jetzt", "Deposit now"), value: cash(pv.eco.deposit), cls: "c-mid" }, { label: L("Rest am ersten Tag", "Rest on the first day"), value: cash(pv.eco.rest), cls: "c-mid" }]), ig.line(L("Du trägst Kosten und Risiko, die Einnahmen gehören dir.", "You carry the costs and the risk, the income is yours.")), pv.funds < pv.eco.deposit ? ig.line(t(L("Du hast {m}: zu wenig.", "You have {m}: not enough."), { m: cash(pv.funds) }), "c-bad") : null, ig.line(L("Sponsoren und Startgelder verrechnen sich mit der Restzahlung; Tickets, Stream und Merch kommen nach dem Turnier.", "Sponsors and entry fees are set against the rest; tickets, stream and merch come after the tournament."), "dim"));
          if (x.id === "organizer") return [ig.panel(x.name, ig.kv([[L("Du zahlst", "You pay"), cash(0), "good"], [L("Name", "Name"), W.organizer || theName()]]), ig.line(L("Der Veranstalter bezahlt Preisgeld und Kosten, dein Team spielt mit. Du bekommst nur das Preisgeld deines Platzes.", "The organizer pays the prize pool and the costs, your team plays. You only get the prize money of your place."))), btns(ig.btn2("comp/w/oname", "edit", L("Name des Veranstalters", "Organizer's name"), async () => { const k = await write({ title: L("Name des Veranstalters", "Organizer's name"), value: W.organizer, max: 40, ok: L("Übernehmen", "Apply") }); if (k != null) { W.organizer = k; page.draw(); } }))];
          const o = x.o;
          const stop = hostStop(o);
          return ig.panel(o.name, ig.kv([[L("Chance", "Chance"), o.bandText], [L("Budget bis etwa", "Budget up to about"), cash(o.cap)], [L("{h} trägt", "{h} carries") && t(L("{h} trägt", "{h} carries"), { h: o.name }), cash(o.cost)], [L("Du zahlst", "You pay"), cash(0), "good"], o.fee ? [L("Mögliche Gage", "Possible fee"), cash(o.fee), "good"] : null]), o.reasons.map((r) => ig.line(`${r.good ? "+" : "−"} ${r.text}`, r.good ? "c-ok" : "c-bad")), o.counterText ? ig.line(t(L("Gut möglich, dass ein Gegenangebot kommt: {c}.", "A counter-offer may well come: {c}."), { c: o.counterText }), "dim") : null, stop ? ig.line(stop, "c-bad") : null);
        },
      });
      return { title: L("Wer bezahlt?", "Who pays?"), sub: theName(), left: { nodes: [ig.scroll("comp/w/host", ld.list)] }, right: { nodes: [ld.detail] } };
    },
  });

  const wizard = (page) => ({
    title: L("Dein Turnier", "Your tournament"),
    parts: [{ id: "plan", title: L("Planen", "Plan") }, { id: "eco", title: L("Budget", "Budget") }],
    view: (v, part) => {
      const { cfg: c, pv } = W;
      const head = { title: headName(theName()), sub: t(L("Neues Turnier", "New tournament")) };
      if (!pv) return { ...head, left: { nodes: [h("div", { class: "g-empty" })] } };
      if (W.host !== "self" && W.host !== "organizer" && !theHost()) W.host = "self";
      const o = theHost();
      const org = W.host === "organizer";
      const full = org && pv.organized && pv.organized.used >= pv.organized.max;
      const stop = pv.errors.length ? pv.errors[0].text : o ? hostStop(o) : full ? t(L("Höchstens {n} solche Turniere pro Saison.", "At most {n} such tournaments a season."), { n: pv.organized.max }) : !org && pv.funds < pv.eco.deposit ? t(L("Zu wenig Geld für die Anzahlung", "Not enough money for the deposit")) : null;
      const bar = {
        say: [stop ? h("span", { class: "c-bad" }, stop) : o ? t(L("{h} bezahlt", "{h} pays"), { h: o.name }) : org ? t(L("Der Veranstalter bezahlt", "The organizer pays")) : [t(L("Anzahlung ", "Deposit ")), h("strong", null, cash(pv.eco.deposit))]],
        cta: { key: "comp/w/go", title: o ? L("Anfragen", "Send request") : org ? L("Eintragen", "Add") : L("Ankündigen", "Announce"), off: !!stop, run: () => go(page, o, org) },
      };
      const extra = btns([ig.btn2("comp/w/name", "edit", L("Name ändern", "Change name"), async () => { const x = await write({ title: L("Name des Turniers", "Tournament name"), value: c.name || "", hold: pv.name, max: 60, ok: L("Übernehmen", "Apply") }); if (x != null) { W.cfg.name = x; changed(page, false); } }), ig.btn2("comp/w/save", "save", L("Als Vorlage sichern", "Save as template"), async () => { const x = await write({ title: L("Als Vorlage sichern", "Save as a template"), value: theName(), max: 40 }); if (!x) return; const r = await TR().call("saveTemplate", { name: x, cfg: W.cfg }); if (r && r.ok) { W.st.templates = r.list; ctx.ui.toast(t(L("Vorlage gespeichert", "Template saved")), "success"); } })]);
      if (part === "eco") return { ...head, bar, left: { nodes: [ig.scroll("comp/w/eco", ig.panel(null, ecoRows(pv.eco)))] }, right: { nodes: [budget()] } };
      const rows = [
        ["field", "users", L("Teilnehmer", "Field"), `${c.size} × ${vs(c)}${c.nations ? " · " + t(L("Nationen", "nations")) : ""}`, fieldEdit],
        ["format", "bracket", L("Format", "Format"), stepsOf(c), formatEdit],
        ["dates", "calendar", L("Termin", "Dates"), days(pv.startDate || c.startDate, pv.endDate), dateEdit],
        ["where", "globe", L("Austragung", "Where"), c.lan ? `LAN · ${word(X().VENUE, c.venue)}` : t(L("Online", "Online")), venueEdit],
        ["prize", "medal", L("Preisgeld", "Prize pool"), cash(c.prize), prizeEdit],
        ["host", "coin", L("Wer bezahlt?", "Who pays?"), o ? o.name : org ? t(L("Ein Veranstalter", "An organizer")) : t(L("Du selbst", "Yourself")), hostEdit],
      ];
      return { ...head, bar, left: { nodes: [h("div", { class: "g-cards g-rows" }, rows.map(([k, icon, title, sub, ed], i) => ig.row({ key: "comp/w/t/" + k, i, first: !i, art: ctx.icon(icon, 30), title, sub, side: ctx.icon("chevron", 22), run: () => page.open(ed(page)) })))] }, right: { nodes: [budget(), extra] } };
    },
  });
  const budget = () => {
    const eco = W.pv.eco;
    const o = theHost();
    const theirs = o || W.host === "organizer";
    return ig.panel(L("Budget", "Budget"), theirs ? ig.big([{ label: L("Du zahlst", "You pay"), value: cash(0), cls: "c-mid c-ok" }]) : ig.big([{ label: L("Erwartetes Ergebnis", "Expected result"), value: h("span", { class: eco.netExp >= 0 ? "c-ok" : "c-bad" }, signed(eco.netExp)), sub: `${signed(eco.netLow)} … ${signed(eco.netHigh)}` }]), ig.kv([[L("Kosten", "Costs"), cash(eco.cost)], [L("Einnahmen", "Income"), `${cash(eco.incomeLow)} – ${cash(eco.incomeHigh)}`], theirs ? null : [L("Verfügbar", "Available"), cash(W.pv.funds), W.pv.funds < eco.deposit ? "bad" : ""], o ? [L("Chance", "Chance"), o.bandText] : null, [L("Zuschauer", "Viewers"), "Ø " + nf(eco.viewers)]]));
  };
  const go = async (page, o, org) => {
    const eco = W.pv.eco;
    const yes = o
      ? await ask(o.name, t(L("{h} bekommt deine Anfrage für {n}. Die Antwort kommt in ein paar Tagen per Mail; bis dahin zahlst du nichts.", "{h} gets your request for {n}. The answer comes by mail in a few days; until then you pay nothing."), { h: o.name, n: theName() }), L("Anfrage senden", "Send request"))
      : await ask(theName(), org ? L("Der Veranstalter bezahlt alles, die Einladungen gehen sofort raus.", "The organizer pays for everything, the invitations go out right away.") : t(L("Jetzt werden {d} als Anzahlung fällig, am ersten Tag {r}. Die Einladungen gehen sofort raus.", "{d} is due now as a deposit, {r} on the first day. The invitations go out right away."), { d: cash(eco.deposit), r: cash(eco.rest) }), org ? L("Eintragen", "Add") : L("Ankündigen", "Announce"));
    if (!yes || W.busy) return;
    W.busy = true;
    const r = await (o ? TR().call("askHost", { cfg: W.cfg, host: o.id }) : TR().call("announce", org ? { cfg: W.cfg, organizer: W.organizer || "" } : { cfg: W.cfg })).catch((e) => ({ text: e.message }));
    W.busy = false;
    if (!r || !r.ok) return oops(r);
    ctx.ui.toast(o ? t(L("Anfrage an {h} verschickt", "Request sent to {h}"), { h: o.name }) : t(L("Angekündigt: die Einladungen sind raus", "Announced: the invitations are out")), "success");
    page.home();
    await page.load();
    // a request is not a tournament yet: it stands in the list until the host answers
    if (r.id && !o) page.open(tourPage(page, r.id));
  };

  /** the first step: what kind of tournament */
  const templates = (page) => {
    W.st = null;
    W.cfg = W.pv = null;
    W.host = "self";
    W.month = null;
    TR().call("setup").then((st) => { W.st = st; page.draw(); });
    const start = (cfg, key) => {
      cfg.startDate = freeStart();
      W.cfg = cfg;
      W.pv = null;
      W.from = key;
      changed(page, true);
      page.open(wizard(page));
    };
    return {
      title: L("Turnier hosten", "Host a tournament"),
      view: () => {
        const st = W.st;
        const head = { title: L("Turnier hosten", "Host a tournament"), sub: L("Womit fängst du an?", "What do you start from?") };
        if (!st) return { ...head, left: { nodes: [h("div", { class: "g-empty" })] } };
        const items = [...(st.templates.length ? [{ id: "h1", head: L("Deine Vorlagen", "Your templates") }, ...st.templates.map((x) => ({ id: "tpl" + x.id, tpl: x, cfg: x.cfg })), { id: "h2", head: L("Arten", "Kinds") }] : []), ...st.presetKeys.map((k) => ({ id: k, p: st.presets[k], cfg: st.presets[k].cfg })), { id: "random", random: true }];
        const ld = ig.listDetail({
          id: "comp/w/tpl",
          items,
          key: (x) => x.id,
          head: (x) => x.head,
          row: (x) => (x.random ? { art: ctx.icon("star", 30), title: L("Zufällig", "Random"), sub: L("Überraschung", "Surprise") } : { cls: "c-ev", art: cup(X().PRESET_TROPHY[x.cfg.preset] || "regional"), title: x.tpl ? x.tpl.name : x.p.name, sub: `${x.cfg.size} × ${vs(x.cfg)} · ${x.cfg.lan ? "LAN" : t(L("Online", "Online"))}`, side: cash(x.cfg.prize), off: !!(x.p && x.p.off) }),
          run: async (x) => {
            if (x.random) { const cfg = await TR().call("random"); return cfg && start(tuned(cfg), "random"); }
            if (x.tpl) { const r = await TR().call("loadTemplate", { id: x.tpl.id }); return r && r.ok && start(tuned(r.cfg), "tpl"); }
            start(Object.assign(tuned(JSON.parse(JSON.stringify(x.cfg)), x.id), { name: "" }), x.id);
          },
          detail: (x) => {
            if (x.random) return ig.panel(L("Zufällig", "Random"), ig.line(L("Ein passendes Turnier, zufällig zusammengestellt. Alles lässt sich danach ändern.", "A fitting tournament, put together at random. Everything can be changed afterwards.")));
            const stars = x.p ? TR().stars(x.p.prestige) : 0;
            return [
              ig.panel(null, h("div", { class: "c-champ" }, cup(X().PRESET_TROPHY[x.cfg.preset] || "regional"), h("b", null, x.tpl ? x.tpl.name : t(x.p.name))), x.p ? ig.line(x.p.off ? L("Diese Karriere hat (noch) zu wenige Nationalteams.", "This career has too few national teams (yet).") : x.p.about, x.p.off ? "c-bad" : "dim") : null, ig.kv([[L("Preisgeld", "Prize pool"), cash(x.cfg.prize)], [L("Teams", "Teams"), `${x.cfg.size} × ${vs(x.cfg)}`], [L("Format", "Format"), stepsOf(x.cfg)], stars ? [L("Prestige", "Prestige"), `${stars} / 5`] : null])),
              x.tpl ? btns(ig.btn2("comp/w/tdel", "trash", L("Vorlage löschen", "Delete template"), async () => { if (!(await ask(L("Vorlage löschen?", "Delete the template?"), x.tpl.name, L("Löschen", "Delete"), "danger"))) return; const r = await TR().call("deleteTemplate", { id: x.tpl.id }); if (r && r.list) st.templates = r.list; page.draw(); })) : null,
            ];
          },
        });
        return { ...head, left: { nodes: [ig.scroll("comp/w/tpl", ld.list)] }, right: { nodes: [ld.detail] } };
      },
    };
  };

  const tours = own("tournaments.main", {
    place: "cups",
    mid: true,
    when: () => !!RLC.tournaments && !!ig.career(),
    title: L("Turniere", "Tournaments"),
    every: 1e9,
    // the list lives in the career's snapshot: after an answer or an announcement it has to be fetched
    load: async () => {
      if (ctx.game.refresh) await Promise.resolve(ctx.game.refresh()).catch(() => {});
      return {};
    },
    sig: () => {
      // a mail, a note or the calendar wants to show one tournament
      const took = wanted.tour ? null : safe(() => TR().take(), null);
      const id = wanted.tour || took;
      if (id) {
        // a note about a draft opens the tournament on its draft
        const part = took && safe(() => TR().tab(), "") === "teams" ? "teams" : "";
        wanted.tour = null;
        setTimeout(() => (tours.home(), tours.open(tourPage(tours, id, part))), 0);
      } else if (wanted.host) {
        // a free week of the season's list: straight to hosting
        wanted.host = false;
        setTimeout(() => (tours.home(), tours.open(templates(tours))), 0);
      }
      const v = safe(() => TR().view(), null);
      return v && [v.today, v.list.map((c) => [c.id, c.status, c.accepted, c.offers, c.day]), (v.asks || []).map((a) => [a.id, a.status])];
    },
    parts: () => [{ id: "now", title: L("Aktuell", "Current") }, { id: "done", title: L("Beendet", "Finished") }],
    sub: () => { const v = TR().view(); return v && v.circuit && v.circuit.year ? ig.seasonName(C().season) : ""; },
    view: (x, part, page) => {
      const v = TR().view();
      const cta = { key: "comp/tour/host", title: L("Turnier hosten", "Host a tournament"), run: () => page.open(templates(page)) };
      if (!v) return { left: { nodes: [ig.empty("trophy", L("Keine Turniere", "No tournaments"))] } };
      const run = v.list.filter((c) => c.status === "running");
      const inv = v.list.filter((c) => c.status === "announced" && c.ai && c.userInvite);
      const circ = v.list.filter((c) => c.status === "announced" && c.ai && !c.userInvite);
      const mine = v.list.filter((c) => c.status === "announced" && !c.ai);
      const over = v.list.filter((c) => (c.status === "done" || c.status === "cancelled") && (!c.ai || c.ownPlace || c.own)).map((c) => ({ ...c, ownPlace: c.ownPlace || (c.own && c.own.place) || null })).concat(v.archive.filter((a) => !a.ai || (a.result && a.result.own)).map((a) => ({ ...a, arch: true, championName: a.result ? nameOf(club(a.result.champion)) : null, ownPlace: a.result && a.result.own ? a.result.own.place : null, champion: a.result ? a.result.champion : null, net: a.money ? a.money.net : null }))).sort((a, b) => String(b.endDate || b.startDate || "").localeCompare(String(a.endDate || a.startDate || "")));
      const group = (id, head, list) => (list.length ? [{ id, head }, ...list] : []);
      const items = part === "done" ? over : [...group("h1", L("Läuft", "Running"), run), ...group("h2", L("Einladungen", "Invitations"), inv), ...group("h3", L("Deine Turniere", "Your tournaments"), mine), ...group("h4", L("Anfragen an Gastgeber", "Requests to hosts"), (v.asks || []).map((a) => ({ ...a, ask: true, id: "ask" + a.id, aid: a.id }))), ...group("h5", L("Im Saison-Circuit", "On the season circuit"), circ)];
      const free = v.circuit && v.circuit.free && v.circuit.free.length ? v.circuit.free.filter((w) => w.endDate >= v.today)[0] : null;
      const bar = { say: [free ? [t(L("Nächste freie Woche: ", "Next free week: ")), h("strong", null, day(free.startDate))] : t(L("Dein eigenes Turnier", "A tournament of your own"))], cta };
      if (!items.length) return { left: { nodes: [ig.empty("trophy", part === "done" ? L("Noch keines beendet", "None finished yet") : L("Gerade kein Turnier", "No tournament right now"), part === "done" ? "" : t(L("Richte selbst eines aus.", "Host one yourself.")))] }, bar };
      const when = (c) => { const n = gap(v.today, c.startDate); return c.status === "running" ? tag(t(L("Tag {a}/{n}", "Day {a}/{n}"), { a: c.day, n: c.days }), "hot") : c.status === "cancelled" ? h("span", { class: "c-dim" }, t(L("Abgesagt", "Cancelled"))) : c.status === "done" ? (c.ownPlace ? h("b", { class: c.ownPlace === 1 ? "c-gold" : "" }, place(c.ownPlace)) : "") : c.userInvite === "pending" ? tag(L("Einladung", "Invitation"), "hot") : c.userInvite === "accepted" ? tag(L("Zugesagt", "Accepted"), "good") : c.userInvite ? tag(L("Abgesagt", "Declined"), "") : h("span", { class: "c-dim" }, ig.when(n)); };
      const answerAsk = async (a, yes) => { const r = await TR().call("counter", { id: a.aid, yes }).catch((e) => ({ text: e.message })); if (!r || !r.ok) return oops(r); await page.load(); if (yes && r.id) page.open(tourPage(page, r.id)); };
      const ld = ig.listDetail({
        id: "comp/tour/" + part,
        items,
        key: (c) => String(c.id),
        head: (c) => c.head,
        row: (c) => (c.ask ? { art: ctx.icon("chat", 30), title: c.name, sub: c.host, side: tag(word(X().ASK_STATUS, c.status), tone(X().ASK_STATUS, c.status)) } : { cls: "c-ev", art: cupOf(c), title: c.name, sub: `${days(c.startDate, c.endDate)} · ${cash(c.prize)}`, side: when(c) }),
        run: (c) => (c.ask ? (c.tournament ? page.open(tourPage(page, c.tournament)) : toRight()) : page.open(tourPage(page, c.id))),
        detail: (c) => {
          if (c.ask)
            return [
              ig.panel(c.host, h("b", { class: "c-date" }, c.name), ig.kv([[L("Feld", "Field"), `${vs(c)} · ${c.lan ? "LAN" : t(L("Online", "Online"))}`], [L("Preisgeld", "Prize pool"), cash(c.prize)], c.fee ? [L("Gage", "Fee"), cash(c.fee), "good"] : null, c.status === "pending" ? [L("Antwort bis", "Answer by"), day(c.answerOn)] : c.until ? [L("Gilt bis", "Stands until"), day(c.until)] : null]), ig.line(c.status === "counter" ? t(L("Bedingungen: {c}", "Conditions: {c}"), { c: c.changesText }) : c.status === "failed" ? c.errorText || "" : c.why || "", c.status === "counter" ? "" : "dim")),
              c.status === "counter" ? btns(ig.btn2("comp/ask/y", "check", L("Annehmen", "Accept"), () => answerAsk(c, true)), ig.btn2("comp/ask/n", "close", L("Ablehnen", "Decline"), () => answerAsk(c, false))) : c.status === "pending" ? btns(ig.btn2("comp/ask/w", "close", L("Zurückziehen", "Withdraw"), () => page.do(() => TR().call("withdraw", { id: c.aid }), L("Anfrage zurückgezogen", "Request withdrawn")))) : c.tournament ? btns(ig.btn2("comp/ask/o", "trophy", L("Turnier ansehen", "View tournament"), () => page.open(tourPage(page, c.tournament)))) : null,
            ];
          return [
            ig.panel(null, h("div", { class: "c-evhead" }, cupOf(c), h("div", null, h("b", null, c.name), h("small", null, [c.circuit && typeof c.circuit === "object" ? TR().circuitKicker(c.circuit) : c.ai ? (typeof c.host === "string" ? c.host : (c.host || {}).name) : c.organized ? (c.funder !== c.name ? c.funder : t(L("Von einem Veranstalter", "Run by an organizer"))) : t(L("Dein Turnier", "Your tournament"))].filter((k) => typeof k === "string" && k).join("")))), c.champion != null ? h("div", { class: "c-champ" }, mark(club(c.champion)), h("b", null, c.championName || nameOf(club(c.champion))), h("small", null, t(L("Sieger", "Champion")))) : null, ig.kv([[L("Termin", "Dates"), days(c.startDate, c.endDate)], [L("Preisgeld", "Prize pool"), cash(c.prize)], [L("Feld", "Field"), `${c.size} × ${vs(c)} · ${c.lan ? "LAN" : t(L("Online", "Online"))}`], !c.ai && c.status === "announced" ? [L("Zusagen", "Accepted"), `${c.accepted} / ${c.planned}`] : null, c.offers ? [L("Sponsoren-Angebote", "Sponsor offers"), c.offers, "good"] : null, c.net != null ? [L("Ergebnis", "Result"), signed(c.net), c.net >= 0 ? "good" : "bad"] : null])),
            btns(
              c.userInvite === "pending" ? [ig.btn2("comp/tour/y", "check", L("Zusagen", "Accept"), () => page.do(() => TR().call("invite", { id: c.id, yes: true }), L("Zugesagt", "Accepted"))), ig.btn2("comp/tour/n", "close", L("Absagen", "Decline"), () => page.do(() => TR().call("invite", { id: c.id, yes: false }), L("Abgesagt", "Declined")))] : null,
              ig.btn2("comp/tour/open", "bracket", L("Turnier ansehen", "View tournament"), () => page.open(tourPage(page, c.id)))
            ),
          ];
        },
      });
      return { left: { nodes: [ig.scroll("comp/tour", ld.list)] }, right: { nodes: [ld.detail] }, bar };
    },
  });
};
