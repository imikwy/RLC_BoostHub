"use strict";

/**
 * World plus from the game menu: "My world" (your own orgs and staff for new careers) and the packs with what a new
 * career gets from them. In the hub both are windows, so they stand over whatever is there (ig.own with over).
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.kit || !ig.tools) return;
  const { h, L, t } = ig;
  const { deep, show } = ig.kit;
  const { values, turn, first, clubDraft, clubData, clubValues, chevron } = ig.tools;
  const { ask, chip, btns } = ig.more;
  const W = () => RLC.worldPlus;
  const soft = (x) => h("em", { class: "tl-soft" }, ig.text(x));
  const note = (x) => h("div", { class: "ig-note" }, ctx.icon("info", 22), t(x));

  let rev = 0;
  /** one thing for the main part: its answer, null when it did not work (said) */
  async function run(action, q) {
    let r = null;
    try {
      r = await W().invoke(action, q);
    } catch (e) {
      r = { ok: false, message: { de: e.message, en: e.message } };
    }
    if (r && r.ok) return r;
    ctx.ui.toast(r && r.message ? ctx.t(r.message, r.vars) : t(L("Das ging nicht.", "That did not work.")), "error");
    return null;
  }

  // ------------------------------------------------------------------ My world

  const region = (id) => t(W().REGION[id] || id);
  const role = (id) => t(W().ROLE[id] || id);
  const redraw = () => (rev++, mine.draw());
  const again = async () => {
    rev++;
    await mine.load();
  };
  const playerLine = (r) => (r.new ? [r.rating, t(L("neu", "new"))].filter(Boolean).join("  ·  ") : t(L("Bekannt", "Known")));

  async function findPlayers(q) {
    const r = await W().invoke("mine.players", { q });
    return ((r && r.players) || []).map((p) => ({ value: p.handle, sub: p.org ? `${p.org}${p.rating ? "  ·  " + p.rating : ""}` : t(L("Vereinslos", "Free agent")) }));
  }
  async function saveOrg(d) {
    const r = await run("mine.saveOrg", { was: d.was, ...clubData(d) });
    if (!r) return;
    ctx.ui.toast(r.moved && r.moved.length ? t(L("Gewechselt aus deinen anderen Orgs: {list}", "Moved from your other orgs: {list}"), { list: r.moved.map((m) => `${m.handle} (${m.from})`).join(", ") }) : t(L("Gespeichert. Gilt für neue Karrieren.", "Saved. Applies to new careers.")), "success");
    mine.sub = null;
    again();
  }
  async function saveStaff(d) {
    const r = await run("mine.saveStaff", { was: d.was, name: d.name, role: d.role, team: d.team || null, nation: d.nation });
    if (!r) return;
    ctx.ui.toast(t(L("Gespeichert", "Saved")), "success");
    mine.sub = null;
    again();
  }
  async function remove(kind, x) {
    if (!(await ask(t(L("{name} entfernen?", "Remove {name}?"), { name: x.name }), t(L("Laufende Karrieren ändern sich nicht.", "Careers you already have do not change.")), t(L("Entfernen", "Remove")), true))) return;
    if (await run(kind === "org" ? "mine.deleteOrg" : "mine.deleteStaff", { name: x.name })) {
      if (mine.sub) mine.sub = null;
      again();
    }
  }
  async function join(o) {
    const r = await run("mine.intoCareer", { name: o.name });
    if (!r) return;
    ctx.ui.toast(t(L("{name} ist jetzt in deiner Karriere.", "{name} is in your career now."), { name: r.name }), "success");
    ctx.game.refresh().catch(() => null);
    again();
  }
  const openOrg = (o) => mine.open({ kind: "org", d: clubDraft(o), o });
  const openStaff = (s) => mine.open({ kind: "staff", d: { was: s ? s.name : null, name: (s && s.name) || "", role: (s && s.role) || "coach", team: (s && s.team) || "", nation: (s && s.nation) || "" }, s });

  const paints = (c) => h("span", { class: "wd-paints" }, (c || []).slice(0, 2).map((x) => h("em", { class: "tl-paint", style: { background: x } })));
  const orgCard = (v, o) => [
    ig.panel(null, h("div", { class: "tl-name" }, o.name), ig.kv([[L("Kürzel", "Tag"), o.tag], [L("Region", "Region"), region(o.region)], [L("Farben", "Colours"), paints(o.colors)], o.coach ? [L("Coach", "Coach"), o.coach] : null, ...o.roster.map((r) => [r.handle, playerLine(r)])])),
    btns(
      ig.btn2("wd/edit", "edit", L("Ändern", "Edit"), () => openOrg(o)),
      v.intoCareer && !v.inCareer.includes(W().foldName(o.name)) ? ig.btn2("wd/join", "plus", L("In diese Karriere", "Into this career"), () => join(o)) : null,
      ig.btn2("wd/del", "trash", L("Entfernen", "Remove"), () => remove("org", o))
    ),
  ];
  function orgsView(v) {
    const ld = ig.listDetail({
      id: "wd/orgs",
      items: [...v.orgs, { add: true, name: "+" }],
      key: (o) => (o.add ? "+" : o.name),
      row: (o) => (o.add ? { art: ctx.icon("plus", 32), title: L("Neue Org", "New org"), sub: L("Kommt dazu und ersetzt keine", "Comes in addition and replaces none"), side: chevron() } : { art: h("b", { class: "wd-tag" }, o.tag), title: o.name, sub: `${region(o.region)}  ·  ${o.roster.map((r) => r.handle).join(", ")}`, side: chevron() }),
      detail: (o) =>
        o.add
          ? ig.panel(null, show(ctx.icon("globe", 110), L("Eigene Orgs", "Your own orgs"), t(L("Für neue Karrieren. Sie bekommen als Erste einen Platz in ihrer Region, bis {max} Orgs pro Region.", "For new careers. They get a place in their region first, up to {max} orgs a region."), { max: v.maxPerRegion })))
          : orgCard(v, o),
      run: (o) => openOrg(o.add ? null : o),
    });
    return { left: { nodes: [...warnings(v), ig.scroll("wd/orgs", ld.list)] }, right: { nodes: ld.detail } };
  }
  function staffView(v) {
    const ld = ig.listDetail({
      id: "wd/staff",
      items: [...v.staff, { add: true, name: "+" }],
      key: (s) => (s.add ? "+" : s.name),
      row: (s) => (s.add ? { art: ctx.icon("plus", 32), title: L("Neuer Staff", "New staff"), sub: L("Coaches, Manager, Berater", "Coaches, managers, advisors"), side: chevron() } : { art: ctx.icon("user", 32), title: s.name, sub: [role(s.role), s.team, s.nation].filter(Boolean).join("  ·  "), side: chevron() }),
      detail: (s) =>
        s.add
          ? ig.panel(null, show(ctx.icon("users", 110), L("Eigener Staff", "Your own staff"), L("Wird zuerst angeboten, wenn ein Club oder du jemanden einstellt. Ein Coach mit Club wird dessen Coach.", "Offered first when a club or you hire someone. A coach with a club becomes its coach.")))
          : [ig.panel(null, h("div", { class: "tl-name" }, s.name), ig.kv([[L("Rolle", "Role"), role(s.role)], [L("Club", "Club"), s.team || "–"], [L("Nation", "Nation"), s.nation || "–"]])), btns(ig.btn2("wd/sedit", "edit", L("Ändern", "Edit"), () => openStaff(s)), ig.btn2("wd/sdel", "trash", L("Entfernen", "Remove"), () => remove("staff", s)))],
      run: (s) => openStaff(s.add ? null : s),
    });
    return { left: { nodes: [...warnings(v), ig.scroll("wd/staff", ld.list)] }, right: { nodes: ld.detail } };
  }
  const warnings = (v) =>
    [
      v.on ? null : note(L("«Eigene Packs» ist in den Einstellungen von «Welt erweitern» aus: deine Welt kommt so nicht ins Spiel.", "\"Own packs\" is off in the World plus settings: your world does not reach the game like this.")),
      v.expand ? null : note(L("«Was die Packs tun» steht auf «Nur korrigieren»: neue Orgs kommen so nicht dazu.", "\"What the packs do\" is set to \"Only correct\": new orgs do not come in like this.")),
    ].filter(Boolean);

  const INSIDE = {
    org(sub, v) {
      const d = sub.d;
      const ready = d.name && d.places.filter((p) => p.handle).length >= 3;
      return {
        title: d.was || L("Neue Org", "New org"),
        sub: L("Für neue Karrieren", "For new careers"),
        ...values("wd/org", [
          ...clubValues(d, { regions: v.regions.map((r) => ({ value: r, label: W().REGION[r] || r })), find: findPlayers, top: 99, draw: redraw }),
          { id: "hx", head: L("Fertig", "Done") },
          { id: "save", type: "go", off: !ready, art: ctx.icon("check", 30), label: L("Speichern", "Save"), sub: ready ? "" : L("Braucht einen Namen und 3 Spieler", "Needs a name and 3 players"), run: () => saveOrg(d), more: () => ig.panel(null, show(ctx.icon("shield", 110), d.name || L("Neue Org", "New org"), d.places.map((p) => p.handle).filter(Boolean).join(", "))) },
          sub.o ? { id: "del", type: "go", art: ctx.icon("trash", 30), label: L("Entfernen", "Remove"), run: () => remove("org", sub.o), more: () => null } : null,
        ]),
      };
    },
    staff(sub, v) {
      const d = sub.d;
      const put = (k) => (x) => ((d[k] = x), redraw());
      return {
        title: d.was || L("Neuer Staff", "New staff"),
        sub: L("Für neue Karrieren", "For new careers"),
        ...values("wd/st", [
          { id: "name", type: "text", max: 24, label: L("Name", "Name"), value: d.name, set: put("name") },
          { id: "role", type: "pick", label: L("Rolle", "Role"), options: v.roles.map((r) => ({ value: r, label: W().ROLE[r] || r })), value: d.role, set: put("role") },
          { id: "team", type: "pick", label: L("Club", "Club"), options: [{ value: "", label: L("Kein Club", "No club") }, ...v.orgs.map((o) => ({ value: o.name, label: o.name }))], value: d.team, about: L("Eine deiner Orgs. Ohne Club wird er zuerst angeboten, wenn jemand diese Rolle sucht.", "One of your orgs. Without a club they are offered first when someone looks for this role."), set: put("team") },
          { id: "nation", type: "text", max: 48, label: L("Nation", "Nation"), value: d.nation, hold: L("Optional", "Optional"), sub: L("Optional", "Optional"), set: put("nation") },
          { id: "save", type: "go", off: !d.name, art: ctx.icon("check", 30), label: L("Speichern", "Save"), sub: d.name ? "" : L("Braucht einen Namen", "Needs a name"), run: () => saveStaff(d), more: () => ig.panel(null, show(ctx.icon("user", 110), d.name || L("Neuer Staff", "New staff"), role(d.role))) },
          sub.s ? { id: "del", type: "go", art: ctx.icon("trash", 30), label: L("Entfernen", "Remove"), run: () => remove("staff", sub.s), more: () => null } : null,
        ]),
      };
    },
  };

  const mine = deep(
    ig.own("over.mine", {
      over: true,
      place: "settings",
      mid: true,
      title: L("Meine Welt", "My world"),
      sub: L("Eigene Orgs und Staff für neue Karrieren", "Your own orgs and staff for new careers"),
      every: 3600000,
      load: () => first(mine, () => W().invoke("mine.get")),
      parts: () => (mine.sub ? [] : [{ id: "orgs", title: L("Orgs", "Orgs") }, { id: "staff", title: L("Staff", "Staff") }]),
      sig: () => [rev, !!mine.sub],
      view: (v, part, page) => (page.sub ? INSIDE[page.sub.kind](page.sub, v) : part === "staff" ? staffView(v) : orgsView(v)),
      action: (a, page) => turn(a, page, !!page.sub),
    })
  );

  // ------------------------------------------------------------------ the packs

  const cat = (id) => t(W().CAT[id] || id);
  function packsView(v) {
    const o = v.o;
    const on = new Map(o.categories.map((c) => [c.id, c.on]));
    const items = [...o.packs.map((p) => ({ ...p, k: p.id })), ...(o.problems.length ? [{ k: "h", head: L("Probleme in Packs", "Problems in packs") }] : []), ...o.problems.map((p) => ({ ...p, k: "!" + p.file, bad: true }))];
    const tools = h("div", { class: "g-btns mv" }, ig.btn2("wd/folder", "globe", L("Ordner öffnen", "Open folder"), () => W().invoke("openFolder").catch(() => null)), ig.btn2("wd/reload", "refresh", L("Neu laden", "Reload"), () => run2("reload")));
    if (!items.length) return { left: { nodes: ig.empty("globe", L("Noch kein Pack da", "No pack yet")) }, right: { nodes: tools } };
    const said = (i, p) => `${i.where && i.where !== p.file ? i.where + ": " : ""}${ig.text(i.message || i)}`;
    const ld = ig.listDetail({
      id: "wd/packs",
      items,
      key: (p) => p.k,
      head: (p) => p.head,
      row: (p) => (p.bad ? { art: ctx.icon("alert", 32), title: p.file, sub: (p.errors || []).length ? L("Nicht geladen", "Not loaded") : L("Geladen, mit Hinweisen", "Loaded, with notes") } : { art: ctx.icon("globe", 32), title: p.name, sub: cat(p.category), side: on.get(p.category) ? chip(L("An", "On"), "good") : soft(L("Aus", "Off")) }),
      detail: (p) => {
        if (p.bad) return ig.panel(p.file, [...(p.errors || []), ...(p.warnings || [])].slice(0, 8).map((i) => ig.line(said(i, p))), p.more ? ig.line(t(L("… und {n} weitere", "… and {n} more"), { n: p.more }), "dim") : null);
        const s = p.source || {};
        return [
          ig.panel(null, h("div", { class: "tl-name" }, ig.text(p.name)), p.description ? ig.line(p.description) : null, ig.kv([[L("Orgs", "Orgs"), String(p.orgs)], [L("Spieler", "Players"), String(p.players)], [L("Staff", "Staff"), String(p.staff)], [L("Bilder", "Pictures"), String(p.photos)], [L("Version", "Version"), [p.version, p.date].filter(Boolean).join("  ·  ")], [L("Von", "From"), p.origin === "user" ? L("Dein Ordner", "Your folder") : L("Mitgeliefert", "Built in")]])),
          ig.panel(L("Quelle", "Source"), ig.line([s.name, s.licence].filter(Boolean).join("  ·  ") || "?"), s.url ? ig.line(s.url, "dim") : null, s.attribution ? ig.line(s.attribution, "dim") : null),
        ];
      },
    });
    return { left: { nodes: ig.scroll("wd/packs", ld.list) }, right: { nodes: [ld.detail, tools] } };
  }
  async function run2(action) {
    try {
      await W().invoke(action);
      ctx.ui.toast(t(L("Packs neu gelesen", "Packs read again")), "success");
    } catch (e) {
      ctx.ui.toast(e.message || String(e), "error");
    }
    rev++;
    packs.load();
  }
  function newView(v) {
    const r = v.p && v.p.report;
    if (!r) return { left: { nodes: ig.empty("globe", L("Keine Kategorie mit Packs ist an", "No category with packs is on"), L("Du schaltest sie in den Einstellungen von «Welt erweitern» ein.", "Switch them on in the World plus settings.")) } };
    const lists = [
      ["added", L("Neue Orgs", "New orgs"), r.added.map((x) => [x.name, region(x.region)])],
      ["replaced", L("Ersetzt", "Replaced"), r.replaced.map((x) => [x.from, x.to])],
      ["corrected", L("Korrigiert", "Corrected"), r.corrected.map((x) => [x.name, x.changes.join(", ")])],
      ["creators", L("Creator aus Profi-Kadern", "Creators off pro rosters"), r.creators.map((x) => [x.name, x.from])],
      ["moved", L("Wechsel", "Moves"), r.moved.map((x) => [x.name, `${x.from} → ${x.to}`])],
      ["dropped", L("Nicht mehr im Kader", "No longer on a roster"), r.dropped.map((x) => [x.name, x.from])],
      ["kept", L("Kein Ersatz in den Packs", "No replacement in the packs"), (r.defunctKept || []).map((x) => [x, ""])],
    ].filter((x) => x[2].length);
    if (!lists.length) return { left: { nodes: ig.empty("check", L("Nichts zu ändern", "Nothing to change")) } };
    const ld = ig.listDetail({
      id: "wd/new",
      items: lists,
      key: (x) => x[0],
      row: (x) => ({ title: x[1], side: h("b", { class: "tl-money" }, String(x[2].length)) }),
      detail: (x) => ig.scroll("wd/new/" + x[0], ig.panel(x[1], ig.kv(x[2]))),
    });
    return { left: { nodes: ig.scroll("wd/new", ld.list) }, right: { nodes: ld.detail } };
  }
  const packs = deep(
    ig.own("over.packs", {
      over: true,
      place: "settings",
      mid: true,
      title: L("Welt erweitern", "World plus"),
      sub: (v, part) => (part === "new" ? L("Das bekommt eine neue Karriere", "What a new career gets") : L("Packs für neue Karrieren", "Packs for new careers")),
      every: 3600000,
      load: () => first(packs, async () => ({ o: await W().invoke("overview"), p: await W().invoke("preview").catch(() => null) })),
      parts: () => [{ id: "packs", title: L("Packs", "Packs") }, { id: "new", title: L("Neue Karriere", "New career") }],
      sig: () => rev,
      view: (v, part) => (part === "new" ? newView(v) : packsView(v)),
    })
  );

  RLC.ingame = Object.assign(RLC.ingame || {}, { myWorld: () => mine.show(), worldPacks: () => packs.show() });
};
