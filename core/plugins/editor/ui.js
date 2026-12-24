"use strict";

/**
 * Editor (window): Settings › Editor. Your player and your money at the top, then a team (a list to pick from) with
 * its name, tag, colours, logo, budget and followers (clubs-ui.js), its players, and the player you picked with every
 * value he has and his transfer. Sliders move with
 * left/right on a controller; big numbers (followers, money, budget) have steps and a field for the exact value.
 * Every change goes to the main part at once and is saved there.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);
  const TAB = "editor.main";

  const inCareer = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career && Array.isArray(s.career.teams));
  };

  const st = { teams: null, teamId: null, players: null, pid: null, busy: false, loading: false, q: "", found: null, picked: null };

  const clubs = ctx.editorClubs.create({ ctx, st, reload });
  /** the clubs changed: everything read again, what is picked stays picked */
  async function reload() {
    await loadTeams();
    if (st.teams && st.teamId !== -1 && !st.teams.teams.some((x) => x.id === st.teamId)) st.teamId = st.teams.own;
    await loadPlayers();
    ctx.ui.refresh();
  }

  /** the search over every team: a moment after the last key, the results instead of the team's players */
  let searchTimer = 0;
  let searchSeq = 0;
  function searchFor(q) {
    st.q = q;
    clearTimeout(searchTimer);
    if (!String(q).trim()) {
      st.found = null;
      drawList();
      return;
    }
    const seq = ++searchSeq;
    searchTimer = setTimeout(async () => {
      try {
        const r = await ctx.invoke("search", { q });
        if (seq !== searchSeq) return;
        st.found = r && r.ok ? r.players : [];
      } catch (e) {
        st.found = [];
      }
      drawList();
    }, 220);
  }

  /** the list and its title, drawn again in place (the search field keeps its cursor while you type) */
  let listEl = null;
  let titleEl = null;
  let drawRowsInto = null;
  function drawList() {
    if (listEl && listEl.isConnected && drawRowsInto) drawRowsInto();
    else ctx.ui.refresh();
  }

  async function loadTeams() {
    st.loading = true;
    try {
      const r = await ctx.invoke("teams");
      st.ranked = !r || r.manager ? null : await ctx.invoke("ranked").catch(() => null);
      if (r && r.ok) {
        st.teams = r;
        if (st.teamId == null) st.teamId = r.own != null ? r.own : r.teams[0] ? r.teams[0].id : -1;
      }
    } catch (e) {
      ctx.log.warn("editor teams:", e.message);
    }
    st.loading = false;
  }
  async function loadPlayers() {
    try {
      const r = await ctx.invoke("players", { teamId: st.teamId });
      st.players = r && r.ok ? r.players : [];
    } catch (e) {
      st.players = [];
    }
  }

  let redrawGame = 0;
  /** the game's own screens show the new numbers too (once the changes stop for a moment) */
  function gameLater() {
    clearTimeout(redrawGame);
    redrawGame = setTimeout(() => ctx.game.refresh().catch(() => ctx.game.render()), 600);
  }

  async function set(kind, id, field, value) {
    try {
      const r = await ctx.invoke("set", { kind, id, field, value });
      if (!r || !r.ok) return ctx.ui.toast(t("Das ging nicht.", "That did not work."), "error");
      if (r.player) {
        if (st.teams && st.teams.user && st.teams.user.id === r.player.id) st.teams.user = r.player;
        if (st.players) st.players = st.players.map((p) => (p.id === r.player.id ? r.player : p));
        if (st.found) st.found = st.found.map((p) => (p.id === r.player.id ? Object.assign({}, p, r.player) : p));
        if (st.picked && st.picked.id === r.player.id) st.picked = Object.assign({}, st.picked, r.player);
      }
      if (r.team && st.teams) st.teams.teams = st.teams.teams.map((x) => (x.id === r.team.id ? r.team : x));
      for (const k of ["trust", "strikes"]) if (r[k] != null && st.teams) st.teams[k] = r[k];
      if (r.wallet != null && st.teams) st.teams.wallet = r.wallet;
      if (r.mate && st.teams && st.teams.mates) st.teams.mates = st.teams.mates.map((m) => (m.id === r.mate.id ? r.mate : m));
      gameLater();
      ctx.ui.refresh();
    } catch (e) {
      ctx.ui.toast(t("Fehler: {m}", "Error: {m}", { m: e.message }), "error");
    }
  }

  const fmt = (n) => Number(n).toLocaleString(ctx.i18n.language() === "de" ? "de-CH" : "en-US");

  /** a slider row for one value */
  function slide(kind, p, field, label, min, max, text) {
    return kit.field({
      label,
      text,
      control: kit.slider({ value: p[field], min, max, step: 1, key: `ed/${kind}/${p.id}/${field}`, format: (v) => (field === "form" && v > 0 ? `+${v}` : String(v)), onChange: (v) => set(kind, p.id, field, v) }),
    });
  }

  /** a big number: steps down and up, and the exact value in a field */
  function amount(kind, id, field, label, value, steps, money) {
    const show = (v) => (money ? ctx.ui.money(v, { full: true }) : fmt(v));
    const btn = (d) =>
      h(
        "button",
        { class: "rlc-btn small", "data-focus-key": `ed/${kind}/${id}/${field}/${d}`, onclick: () => set(kind, id, field, Math.max(0, value + d)) },
        `${d > 0 ? "+" : "−"}${money ? ctx.ui.money(Math.abs(d)) : fmt(Math.abs(d))}`
      );
    // two lines: the label, its value and the exact field; below it the steps (they wrap on a narrow card)
    return h(
      "div",
      { class: "ed-amount" },
      h(
        "div",
        { class: "ed-amount-top" },
        h("div", { class: "label" }, h("b", null, label), h("span", null, show(value))),
        kit.input({ value: String(value), type: "number", key: `ed/${kind}/${id}/${field}/exact`, onChange: (v) => set(kind, id, field, Number(v)) })
      ),
      h("div", { class: "ed-steps" }, ...steps.map((d) => btn(-d)).reverse(), ...steps.map((d) => btn(d)))
    );
  }

  /** chemistry words, the same steps as squad cards and bot-tuning */
  const CHEM = { close: L("Eng", "Close"), good: L("Gut", "Good"), neutral: L("Neutral", "Neutral"), tense: L("Angespannt", "Tense"), broken: L("Zerrüttet", "Broken") };
  const chemTier = (c) => (c >= 50 ? "close" : c >= 20 ? "good" : c > -20 ? "neutral" : c > -50 ? "tense" : "broken");
  const signed = (v) => (v > 0 ? `+${v}` : v < 0 ? `\u2212${Math.abs(v)}` : "0");

  /** chemistry with each team-mate: one slider per mate (-100..100), saved as the relations both ways */
  function chemCard(mates) {
    const rows = mates.map((m) => {
      const c = Math.round(m.chem);
      return kit.field({
        label: m.name,
        text: t("Rating {r} · {w}", "Rating {r} · {w}", { r: m.rating, w: ctx.t(CHEM[chemTier(c)]) }),
        control: kit.slider({ value: c, min: -100, max: 100, step: 1, key: `ed/chem/${m.id}`, format: signed, onChange: (v) => set("chem", m.id, "chemistry", v) }),
      });
    });
    return kit.card({
      title: t("Chemie mit deinen Mitspielern", "Chemistry with your team-mates"),
      icon: "users",
      body: [
        h("p", { class: "ed-note" }, t("Wie gut ihr zusammen spielt: Bots, Form und Stimmung im Team lesen diesen Wert.", "How well you play together: the bots, form and the team's mood read this value.")),
        rows.length ? h("div", null, rows) : kit.empty({ size: "inline", text: L("Ohne Team hast du keine Mitspieler.", "Without a team you have no team-mates.") }),
      ],
    });
  }

  /** ranked: your MMR in 1v1, 2v2 and 3v3, set by hand (a start rank picked by mistake); the rank shows beside it */
  // the rank names as Rocket League has them in each language (tier 0 Bronze I .. 21 Supersonic Legend)
  const FAMILIES = [L("Bronze", "Bronze"), L("Silber", "Silver"), L("Gold", "Gold"), L("Platin", "Platinum"), L("Diamant", "Diamond"), L("Champion", "Champion"), L("Grand Champion", "Grand Champion")];
  const rankName = (tier) => (tier >= 21 ? "Supersonic Legend" : `${ctx.t(FAMILIES[Math.floor(tier / 3)] || FAMILIES[0])} ${["I", "II", "III"][tier % 3]}`);
  function rankedCard(rk) {
    const rows = [1, 2, 3].map((mode) => {
      const m = rk.modes[mode] || {};
      const rank = m.tier >= 0 ? `${rankName(m.tier)}${m.tier < 21 && m.div ? ` · Div ${["I", "II", "III", "IV"][m.div - 1]}` : ""}` : t("Noch kein Rang", "No rank yet");
      return kit.field({
        label: `${mode}v${mode}`,
        text: rank,
        control: kit.slider({
          value: m.mmr == null ? 600 : m.mmr,
          min: 0,
          max: Math.min(rk.max || 3000, 3000), // the top of every mode's ladder (2v2's #1 is about 2,700) with room above
          step: 5,
          key: `ed/mmr/${mode}`,
          format: (x) => `${x} MMR`,
          onChange: async (x) => {
            const r = await ctx.invoke("rankedSet", { mode, mmr: x }).catch(() => null);
            if (!r || !r.ok) return ctx.ui.toast(t("Das ging nicht.", "That did not work."), "error");
            st.ranked = await ctx.invoke("ranked").catch(() => st.ranked);
            ctx.ui.refresh();
          },
        }),
      });
    });
    // the season's rules of this career, the same as in Settings → Ranked
    const rule = (key, label, text, lo = 1, hi = 10) =>
      kit.field({
        label,
        text,
        control: kit.slider({
          value: rk.rules && rk.rules[key] != null ? rk.rules[key] : hi,
          min: lo,
          max: hi,
          step: 1,
          key: `ed/rk/${key}`,
          onChange: async (x) => {
            const r = await ctx.invoke("rankedRule", { key, value: x }).catch(() => null);
            if (!r || !r.ok) return ctx.ui.toast(t("Das ging nicht.", "That did not work."), "error");
            st.ranked = await ctx.invoke("ranked").catch(() => st.ranked);
            ctx.ui.refresh();
          },
        }),
      });
    return kit.card({
      title: t("Ranked", "Ranked"),
      icon: "medal",
      body: [
        h("p", { class: "ed-note" }, t("Dein MMR pro Modus, z. B. wenn du beim Start den falschen Rang gewählt hast. Die Platzierungsspiele gelten dann als gespielt; Gegner und Mitspieler richten sich ab dem nächsten Spiel danach.", "Your MMR per mode, e.g. when you picked the wrong start rank. The placement matches then count as played; opponents and team-mates follow it from the next game.")),
        // stacked: the rank above its slider (side by side the rank wrapped word by word in the narrow card: slipz)
        h("div", { class: "ed-stack" }, rows),
        rule("rewardWins", t("Siege pro Belohnungsstufe", "Wins per reward level"), t("Siege in einem Rang für seine Saison-Stufe. Rocket League: 10.", "Wins at a rank for its season level. Rocket League: 10.")),
        rule("placements", t("Platzierungsspiele", "Placement matches"), t("Spiele pro Modus und Saison bis zum Rang. Rocket League: 10.", "Games per mode and season before the rank shows. Rocket League: 10.")),
        rule("partyAsks", t("Party-Einladungen pro Tag", "Party invites per day"), t("Einladungen an Spieler pro Tag. Co-op-Freunde zählen nie mit.", "Invites to players a day. Co-op friends never count."), 1, 30),
        rule("quickSims", t("Schnell simulieren pro Tag", "Quick sims per day"), t("Ranked-Spiele pro Tag, die du simulieren statt spielen kannst.", "Ranked games a day you can simulate instead of play."), 0, 30),
      ],
    });
  }

  /** what a player is besides his numbers: name, country, role, injury (people.js) */
  const change = (p, what, value) => clubs.ask("player.change", { id: p.id, what, value }, (r) => {
    if (r.player && st.picked && st.picked.id === r.player.id) st.picked = Object.assign({}, st.picked, r.player);
  });
  const nationName = (n) => {
    const f = ctx.game.get("nationText");
    try {
      return (typeof f === "function" && f(n)) || n;
    } catch (e) {
      return n;
    }
  };
  const nations = () => ((st.teams && st.teams.nations) || []).map((n) => ({ value: n, label: String(nationName(n)) })).sort((a, b) => a.label.localeCompare(b.label));
  const STATS = { games: L("Spiele", "Games"), wins: L("Siege", "Wins"), losses: L("Niederlagen", "Losses"), goals: L("Tore", "Goals"), assists: L("Vorlagen", "Assists"), saves: L("Paraden", "Saves"), shots: L("Schüsse", "Shots"), mvps: L("MVPs", "MVPs") };
  const small = (key, value, onChange) => {
    const i = kit.input({ value: String(value), type: "number", key, onChange });
    i.classList.add("ed-small");
    return i;
  };
  const statRows = (p, box, title) =>
    h("div", { class: "ed-stats" }, h("b", null, title), h("div", null, Object.keys(STATS).map((k) => h("label", null, h("span", null, ctx.t(STATS[k])), small(`ed/player/${p.id}/${box}.${k}`, (p[box] || {})[k] || 0, (v) => set("player", p.id, `${box}.${k}`, Number(v)))))));
  function moreRows(p) {
    return [
      kit.field({ label: t("Name", "Name"), control: kit.input({ value: p.name, maxLength: 24, key: `ed/player/${p.id}/name`, onChange: (v) => v.trim() && v.trim() !== p.name && change(p, "name", v) }) }),
      kit.field({ label: t("Land", "Country"), control: kit.select({ value: p.nation, options: nations(), key: `ed/player/${p.id}/nation`, onChange: (v) => change(p, "nation", v) }) }),
    ];
  }
  function lastRows(p) {
    return [
      p.xp == null ? null : slide("player", p, "xp", t("Erfahrung", "Experience"), 0, 999, t("Bei 1000 steigt dein Rating um einen Punkt.", "At 1000 your rating goes up by one point.")),
      kit.field({ label: t("Verletzt, Tage", "Injured, days"), text: t("So lange fällt er aus. 0: er ist fit.", "This is how long he is out. 0: he is fit."), control: kit.slider({ value: p.out || 0, min: 0, max: 180, step: 1, key: `ed/player/${p.id}/out`, onChange: (v) => change(p, "out", v) }) }),
      p.teamId === -1 ? null : slide("player", p, "contractSeasons", t("Vertrag, Saisons", "Contract, seasons"), 1, 6),
      amount("player", p.id, "wage", t("Lohn pro Woche", "Wage a week"), p.wage || 0, [50, 500, 5000], true),
      p.isUser ? null : kit.field({ label: t("Rolle", "Role"), text: t("Ein Ersatzspieler ist nicht unzufrieden, wenn er nicht spielt.", "A substitute is not unhappy when he does not play."), control: kit.select({ value: p.role, options: [{ value: "starter", label: L("Will spielen", "Wants to play") }, { value: "sub", label: L("Ersatz", "Substitute") }], key: `ed/player/${p.id}/role`, onChange: (v) => change(p, "role", v) }) }),
      statRows(p, "season", t("Diese Saison", "This season")),
      statRows(p, "career", t("Frühere Saisons", "Earlier seasons")),
      p.isUser ? null : h("div", { class: "ed-club-btns end" }, clubs.btn(t("Spieler entfernen", "Remove player"), `ed/player/${p.id}/remove`, async () => {
        const yes = await kit.confirm({ title: t("{name} entfernen?", "Remove {name}?", { name: p.name }), text: t("Er spielt für niemanden mehr. Seine früheren Resultate bleiben, und du kannst ihn unter «Spieler» wieder zurückholen.", "He plays for nobody any more. His past results stay, and you can bring him back under \"Players\"."), yes: L("Entfernen", "Remove"), danger: true });
        if (yes) clubs.ask("player.remove", { id: p.id }, () => ((st.pid = null), (st.picked = null)));
      }, "danger")),
    ].filter(Boolean);
  }

  /** whole regions stronger or weaker */
  function regionsCard(list) {
    return kit.card({
      title: t("Regionen", "Regions"),
      icon: "globe",
      body: [
        h("p", { class: "ed-note" }, t("Gilt für Rating und Potenzial, auch für neue Talente. Auf 0 ist alles wieder wie vorher. Dein eigener Spieler und von Hand geänderte Spieler bleiben, wie sie sind.", "Counts for rating and potential, for new talents too. At 0 everything is as before. Your own player and players changed by hand stay as they are.")),
        h("div", { class: "ed-stack" }, [...list].sort((a, b) => b.best - a.best).map((r) => kit.field({
          label: clubs.regionName(r),
          text: t("Beste Clubs {b} · Schnitt {a}", "Best clubs {b} · average {a}", { b: r.best, a: r.avg }),
          control: kit.slider({ value: r.shift, min: -30, max: 30, step: 1, key: `ed/region/${r.id}`, format: signed, onChange: (v) => clubs.ask("region.set", { region: r.id, value: v }) }),
        }))),
      ],
    });
  }

  /** a new player, put together in a window */
  function openNewPlayer() {
    const d = { name: "", rating: 75, potential: 85, age: 18, nation: (st.teams.user && st.teams.user.nation) || (st.teams.nations || [])[0], teamId: st.teamId == null ? -1 : st.teamId };
    const top = st.teams.manager ? 95 : 99;
    const num = (key, label, min, max) => kit.field({ label, control: kit.slider({ value: d[key], min, max, step: 1, key: `ed/fresh/${key}`, onChange: (v) => (d[key] = v) }) });
    const o = ctx.ui.overlay({
      title: L("Neuer Spieler", "New player"),
      render: (el) => el.append(
        kit.field({ label: t("Name", "Name"), control: kit.input({ value: "", maxLength: 24, key: "ed/fresh/name", onInput: (v) => (d.name = v), onChange: (v) => (d.name = v) }) }),
        kit.field({ label: t("Club", "Club"), control: kit.select({ value: d.teamId, options: [{ value: -1, label: L("Vereinslos", "Free agent") }].concat(st.teams.teams.map((x) => ({ value: x.id, label: x.name }))), key: "ed/fresh/club", onChange: (v) => (d.teamId = v) }) }),
        kit.field({ label: t("Land", "Country"), control: kit.select({ value: d.nation, options: nations(), key: "ed/fresh/nation", onChange: (v) => (d.nation = v) }) }),
        num("rating", t("Rating", "Rating"), 40, top),
        num("potential", t("Potenzial", "Potential"), 40, 99),
        num("age", t("Alter", "Age"), 16, 40)
      ),
      buttons: [
        { label: L("Spieler erstellen", "Create player"), kind: "primary", onClick: async () => {
          const ok = await clubs.ask("player.create", d, (r) => {
            st.pid = r.player.id;
            st.picked = r.player;
            st.teamId = d.teamId;
          });
          return ok ? undefined : false;
        } },
        { label: L("Abbrechen", "Cancel") },
      ],
    });
    return o;
  }

  function playerCard(p, manager, title) {
    const top = manager ? 95 : 99;
    return kit.card({
      title: title || p.name,
      chip: p.isUser ? t("Du", "You") : `${p.rating}`,
      chipKind: "gold",
      body: [
        ...clubs.transferRows(p),
        ...moreRows(p),
        slide("player", p, "rating", t("Rating", "Rating"), 40, top, t("Die Stärke im Spiel und in Rocket League", "The strength in the game and in Rocket League")),
        slide("player", p, "potential", t("Potenzial", "Potential"), 40, top, t("Bis wohin er sich entwickeln kann", "How far he can develop")),
        slide("player", p, "age", t("Alter", "Age"), 16, 40),
        slide("player", p, "form", t("Form", "Form"), -5, 5),
        slide("player", p, "morale", t("Moral", "Morale"), 0, 100),
        amount("player", p.id, "followers", t("Follower", "Followers"), p.followers, [1000, 10000, 100000]),
        // another player's ranked MMR (your own is in the Ranked card)
        ...(p.ranked && !p.isUser
          ? [1, 2, 3].map((mode) => {
              const m = p.ranked[mode] || {};
              const rank = m.tier >= 0 ? `${rankName(m.tier)}${m.tier < 21 && m.div ? ` · Div ${["I", "II", "III", "IV"][m.div - 1]}` : ""}` : t("Noch kein Rang", "No rank yet");
              return kit.field({
                label: t("Ranked {m}v{m}", "Ranked {m}v{m}", { m: mode }),
                text: rank,
                control: kit.slider({ value: m.mmr == null ? 600 : m.mmr, min: 0, max: 3000, step: 5, key: `ed/player/${p.id}/mmr${mode}`, format: (x) => `${x} MMR`, onChange: (x) => set("player", p.id, "mmr" + mode, x) }),
              });
            })
          : []),
        ...lastRows(p),
      ],
    });
  }

  function render(el) {
    if (!st.teams) {
      el.append(kit.empty({ icon: "gear", text: st.loading ? L("Lädt …", "Loading …") : L("Lädt …", "Loading …") }));
      if (!st.loading) loadTeams().then(() => loadPlayers()).then(() => ctx.ui.refresh());
      return;
    }
    const v = st.teams;
    const out = [];
    out.push(kit.banner(t("Was du hier änderst, gilt sofort und wird mit der Karriere gespeichert.", "What you change here counts at once and is saved with the career."), { icon: "info" }));
    // three columns: find a player (search or team) | the picked player (your own until you pick one) | your money and the team
    const side = [];
    const team = v.teams.find((x) => x.id === st.teamId) || null;
    if (team) side.push(clubs.teamCard(team, [amount("team", team.id, "budget", t("Budget", "Budget"), team.budget, [10000, 100000, 1000000], true), amount("team", team.id, "wageBudget", t("Lohnbudget pro Woche", "Wage budget a week"), team.wageBudget || 0, [500, 5000, 50000], true), amount("team", team.id, "followers", t("Follower", "Followers"), team.followers, [1000, 10000, 100000])]));
    if (Array.isArray(v.regions) && v.regions.length && v.regions[0].best != null) side.push(regionsCard(v.regions));
    if ((v.removed || []).length) side.push(kit.card({ title: t("Entfernte Spieler", "Removed players"), icon: "users", body: v.removed.map((x) => kit.field({ label: x.name, text: t("Rating {r}", "Rating {r}", { r: x.rating }), control: clubs.btn(t("Zurückholen", "Bring back"), `ed/removed/${x.id}`, () => clubs.ask("player.back", { id: x.id })) })) }));
    const closed = clubs.closedCard();
    if (closed) side.push(closed);
    if (v.wallet != null) side.push(kit.card({ title: t("Dein Geld", "Your money"), icon: "coin", body: [amount("wallet", 0, "balance", t("Kontostand", "Balance"), v.wallet, [1000, 10000, 100000], true)] }));
    const own = v.trust != null ? ["trust", t("Vertrauen des Coachs", "The coach's trust"), 100, t("Entscheidet mit, ob du spielst und was er dir erlaubt.", "Has a say in whether you play and what he lets you do.")] : v.strikes != null ? ["strikes", t("Verwarnungen des Vorstands", "Warnings from the board"), 2, t("Beim dritten Mal wirst du entlassen.", "The third one gets you sacked.")] : null;
    if (own) side.push(kit.card({ title: t("Deine Karriere", "Your career"), icon: "user", body: [kit.field({ label: own[1], text: own[3], control: kit.slider({ value: v[own[0]], min: 0, max: own[2], step: 1, key: `ed/career/${own[0]}`, onChange: (x) => set("career", 0, own[0], x) }) })] }));
    // your chemistry with each team-mate (a player career)
    if (!v.manager && Array.isArray(v.mates)) side.push(chemCard(v.mates));
    // your ranked MMR per mode (a player career with ranked)
    if (!v.manager && st.ranked && st.ranked.modes) side.push(rankedCard(st.ranked));
    // your own orgs and staff for new careers (World plus → My world)
    side.push(
      kit.card({
        title: t("Eigene Orgs und Staff", "Your own orgs and staff"),
        icon: "globe",
        body: [
          h("p", { class: "ed-note" }, t("Orgs, Coaches und Berater für neue Karrieren. Eine Org von dort kommt mit einem Klick auch in diese.", "Orgs, coaches and advisors for new careers. One click brings an org from there into this one too.")),
          v.worldPlus
            ? h("button", { class: "rlc-btn small gold", type: "button", "data-focus-key": "ed/mine", onclick: () => ctx.events.emit("world-plus:open-mine") }, t("Meine Welt öffnen", "Open my world"))
            : h("p", { class: "ed-note" }, t("Schalte dafür unter Plugins «Welt erweitern» ein.", "Switch on \"World plus\" under Plugins for this.")),
        ],
      })
    );
    // a team: pick it, its budget and followers, its players
    const options = [{ value: -1, label: t("Free Agents ({n})", "Free agents ({n})", { n: v.free }) }].concat(v.teams.map((x) => ({ value: x.id, label: `${x.name}${x.id === v.own ? " ★" : ""}` })));
    const search = kit.input({ value: st.q, placeholder: L("Spieler suchen (alle Teams)", "Search players (every team)"), key: "ed/search", onInput: (v) => searchFor(v), onChange: (v) => searchFor(v) });
    search.classList.add("ed-search");
    const teamBody = [
      h("div", { class: "ed-search-row" }, ctx.icon ? ctx.icon("users", 18) : null, search),
      kit.field({
        text: L("Oder ein Team und seine Spieler", "Or a team and its players"),
        label: t("Team", "Team"),
        control: kit.select({
          value: st.teamId,
          options,
          key: "ed/team",
          onChange: (id) => {
            st.teamId = id;
            st.pid = null;
            st.players = null;
            loadPlayers().then(() => ctx.ui.refresh());
          },
        }),
      }),
      h("div", { class: "ed-club-btns" }, h("button", { class: "rlc-btn small gold", type: "button", "data-focus-key": "ed/new", onclick: () => clubs.openNew() }, t("Neuer Club", "New club")), h("button", { class: "rlc-btn small gold", type: "button", "data-focus-key": "ed/newplayer", onclick: openNewPlayer }, t("Neuer Spieler", "New player"))),
    ];
    // the search over every team, else the picked team's players
    const searchingNow = () => st.found != null && String(st.q).trim() !== "";
    const searching = searchingNow();
    const players = searching ? st.found : st.players || [];
    const chosen = (st.picked && st.picked.id === st.pid ? st.picked : null) || players.find((p) => p.id === st.pid) || null;
    // nobody picked yet: your own player (so he is not shown twice on the page)
    const mine = !chosen && st.pid == null && v.user ? v.user : null;
    const picked = chosen || mine;
    const rowsOf = (players, searching) => players.map((p) =>
      kit.row({
        title: p.isUser ? `${p.name} (${t("du", "you")})` : p.name,
        text: [searching ? p.team || t("Free Agent", "Free agent") : null, t("Rating {r} · Potenzial {p} · {a} Jahre", "Rating {r} · potential {p} · age {a}", { r: p.rating, p: p.potential, a: p.age })].filter(Boolean).join(" · "),
        key: `ed/p/${p.id}`,
        className: picked && p.id === picked.id ? "active" : "",
        onClick: () => {
          st.pid = p.id;
          st.picked = p;
          ctx.ui.refresh();
        },
      })
    );
    const titleOf = (searching) => (searching ? t("Suche: «{q}»", "Search: \"{q}\"", { q: String(st.q).trim() }) : team ? t("Spieler von {t}", "Players of {t}", { t: team.name }) : t("Free Agents", "Free agents"));
    const listBody = (searching, players) => {
      const rows = rowsOf(players, searching);
      return rows.length ? h("div", { class: "ed-list" }, rows) : kit.empty({ size: "small", text: searching ? L("Kein Spieler mit diesem Namen", "No player with that name") : st.players ? L("Keine Spieler", "No players") : L("Lädt …", "Loading …") });
    };
    out.push(
      kit.grid(
        [
          (() => {
            listEl = h("div", { class: "ed-results" }, listBody(searching, players));
            const card = kit.card({ title: titleOf(searching), icon: "users", body: [...teamBody, listEl] });
            titleEl = card.querySelector(".rlc-card-head h3");
            drawRowsInto = () => {
              const now = searchingNow();
              listEl.textContent = "";
              listEl.append(listBody(now, now ? st.found : st.players || []));
              if (titleEl) titleEl.textContent = titleOf(now);
            };
            return card;
          })(),
          picked
            ? playerCard(picked, v.manager, picked.isUser ? t("Dein Spieler: {n}", "Your player: {n}", { n: picked.name }) : null)
            : kit.card({ title: t("Spieler", "Player"), body: [kit.empty({ size: "inline", text: L("Wähle links einen Spieler.", "Pick a player on the left.") })] }),
          side.length ? h("div", { class: "ed-side" }, side) : null,
        ].filter(Boolean),
        { min: 360, className: ["ed-grid", side.length ? "three" : ""].join(" ").trim() }
      )
    );
    el.append(h("div", { class: "ed" }, out));
  }

  ctx.ui.addStyle(`
    .ed { display: flex; flex-direction: column; gap: 18px; }
    .ed-side { display: flex; flex-direction: column; gap: 18px; min-width: 0; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 300px); overflow-y: auto; padding-right: 4px; }
    .ed-search-row { display: flex; align-items: center; gap: 10px; padding-bottom: 12px; color: var(--rlc-text-dim); }
    .ed-search-row .rlc-input { flex: 1; width: auto; }
    .ed-list { display: flex; flex-direction: column; gap: 2px; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 560px); min-height: 200px; overflow: hidden auto; margin: 8px -12px 0; padding: 0 12px; }
    .ed-list::-webkit-scrollbar { width: 8px; }
    .ed-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
    .ed-list .rlc-row.active { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
    .ed .rlc-grid { align-items: start; }
.ed-stats { padding: 12px 0; border-top: 1px solid var(--rlc-line); } .ed-stats > div { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 10px; }
.ed-stats label { display: grid; gap: 4px; min-width: 0; color: var(--rlc-text-dim); font-size: 12.5px; } .ed .ed-small { width: 100%; min-width: 0; padding-right: 6px; }
    .ed-note { margin: 0 0 4px; color: var(--rlc-text-dim); font-size: 13px; }
.ed .ed-stack .rlc-row { flex-direction: column; align-items: stretch; gap: 8px; }
.ed .ed-stack .rlc-row .label { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.ed .ed-stack .rlc-row .label span { margin-top: 0; white-space: nowrap; }
.ed .ed-stack .rlc-field-control { width: 100%; }
.ed .ed-stack .rlc-field-control > * { flex: 1; }
    .ed-amount { display: flex; flex-direction: column; gap: 10px; padding: 12px 0; border-top: 1px solid var(--rlc-line); }
    .ed-amount-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .ed-amount-top .label { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .ed-amount-top .label span { color: var(--rlc-text-dim); font-size: 13px; }
    .ed-amount .rlc-input { width: 150px; flex: none; }
    .ed-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
    .ed-steps .rlc-btn { justify-content: center; min-width: 0; }
    .ed .ed-grid { grid-template-columns: repeat(auto-fit, minmax(460px, 1fr)) !important; }
    .ed .ed-grid.three { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(340px, .8fr) !important; }
    .ed .ed-grid > .rlc-card { margin: 0; }
    @media (max-width: 1300px) { .ed .ed-grid.three { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; } }
    @media (max-width: 1100px) { .ed .ed-grid.three { grid-template-columns: minmax(0, 1fr) !important; } .ed-list { max-height: 520px; } }
  `);

  ctx.ui.addTab({
    id: TAB,
    section: "settings",
    order: 50,
    title: L("Editor", "Editor"),
    subtitle: L("Spieler, Clubs und Geld deiner Karriere ändern", "Change the players, clubs and money of your career"),
    visible: () => inCareer() && ctx.settings.get("enabled") !== false,
    activate: () => {
      st.teams = null;
      st.players = null;
    },
    render,
  });

  // for the menu inside Rocket League (ingame/ui/p-tools.js)
  if (typeof RLC !== "undefined") RLC.editor = { invoke: (action, q) => ctx.invoke(action, q), gameLater, rankName, CHEM, chemTier, openMine: () => ctx.events.emit("world-plus:open-mine"), pickPicture: clubs.pickPicture, shrinkUrl: clubs.shrinkUrl, on: () => inCareer() && ctx.settings.get("enabled") !== false };
};
