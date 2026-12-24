"use strict";

/**
 * World plus (game window): one dialog from the avatar menu with the installed packs, their sources and
 * licences (the attribution the packs ask for), problems in packs, and what a new career would get.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const say = (x) => (x && typeof x === "object" ? t(x) : String(x == null ? "" : x));

  ctx.i18n.add({ de: { "World plus": "Welt erweitern", Categories: "Kategorien", Events: "Turniere", "Pictures and Y": "Bilder und Y" } });

  ctx.ui.addStyle(`
.wp-list { display: grid; gap: 10px; }
.wp-pack { padding: 12px 14px; border-radius: 12px; border: 1px solid var(--rlc-line-2); background: rgba(255,255,255,.03); }
.wp-pack b { font-size: 15px; }
.wp-pack small, .wp-note { display: block; color: var(--rlc-text-dim); font-size: 13px; line-height: 1.45; margin-top: 3px; }
.wp-cats { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 12px; }
.wp-bad { border-color: rgba(232,102,95,.5); }
.wp-bad b { color: var(--rlc-bad); }
.wp-h { margin: 16px 0 8px; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: var(--rlc-gold); font-weight: 700; }
`);

  const CAT = {
    "rl-active": L("Aktive Pros", "Active pros"),
    "rl-legends": L("Legenden", "Legends"),
    creators: L("Creator", "Creators"),
    fortnite: L("Fortnite", "Fortnite"),
    football: L("Fussball", "Football"),
    custom: L("Eigene", "Own"),
  };

  function packCard(p) {
    const s = p.source || {};
    return h(
      "div",
      { class: "wp-pack" },
      h("b", {}, `${say(p.name)} `),
      h("span", { class: "rlc-chip" }, say(CAT[p.category] || p.category)),
      h("small", {}, t(L("{orgs} Orgs · {players} Spieler · {staff} Staff · {pics} Bilder · Version {v}{date} · {where}", "{orgs} orgs · {players} players · {staff} staff · {pics} pictures · version {v}{date} · {where}"), {
        orgs: p.orgs,
        players: p.players,
        staff: p.staff,
        pics: p.photos,
        v: p.version,
        date: p.date ? `, ${p.date}` : "",
        where: p.origin === "user" ? t(L("dein Ordner", "your folder")) : t(L("mitgeliefert", "built in")),
      })),
      h("small", {}, `${t(L("Quelle", "Source"))}: ${s.name || "?"}${s.url ? ` (${s.url})` : ""} · ${t(L("Lizenz", "Licence"))}: ${s.licence || "?"}`),
      s.attribution ? h("small", {}, s.attribution) : null,
      p.description ? h("small", {}, say(p.description)) : null
    );
  }

  function problemCard(p) {
    const bad = p.errors && p.errors.length;
    return h(
      "div",
      { class: "wp-pack" + (bad ? " wp-bad" : "") },
      h("b", {}, p.file),
      h("small", {}, bad ? t(L("Nicht geladen:", "Not loaded:")) : t(L("Geladen, mit Hinweisen:", "Loaded, with notes:"))),
      ...[...(p.errors || []), ...(p.warnings || [])].slice(0, 12).map((i) => h("small", {}, `${i.where && i.where !== p.file ? i.where + ": " : ""}${say(i)}`)),
      p.more ? h("small", {}, t(L("… und {n} weitere", "… and {n} more"), { n: p.more })) : null
    );
  }

  function previewList(title, items) {
    if (!items || !items.length) return null;
    return h("div", {}, h("div", { class: "wp-h" }, say(title)), h("div", { class: "wp-note" }, items.slice(0, 60).join(", ") + (items.length > 60 ? " …" : "")));
  }

  async function showPreview() {
    let r;
    try {
      r = await ctx.invoke("preview");
    } catch (e) {
      ctx.ui.toast(String(e.message || e));
      return;
    }
    const rep = r && r.report;
    ctx.ui.overlay({
      kind: "wide",
      kicker: t(L("Welt erweitern", "World plus")),
      title: t(L("So sieht eine neue Karriere aus", "What a new career gets")),
      text: rep
        ? t(L("{c} Orgs korrigiert, {r} ersetzt, {a} neu, {f} vereinslose Spieler, {x} Creator aus Profi-Kadern.", "{c} orgs corrected, {r} replaced, {a} new, {f} free agents, {x} creators off pro rosters."), {
            c: rep.corrected.length,
            r: rep.replaced.length,
            a: rep.added.length,
            f: rep.freeAgents,
            x: rep.creators.length,
          })
        : t(L("Keine Kategorie mit Packs ist eingeschaltet.", "No category with packs is switched on.")),
      render(body) {
        if (!rep) return;
        const parts = [
          previewList(L("Ersetzt (gibt es nicht mehr)", "Replaced (no longer exist)"), rep.replaced.map((x) => `${x.from} → ${x.to}`)),
          previewList(L("Neue Orgs", "New orgs"), rep.added.map((x) => `${x.name} (${String(x.region).toUpperCase()})`)),
          previewList(L("Korrigiert", "Corrected"), rep.corrected.map((x) => `${x.name} (${x.changes.join(", ")})`)),
          previewList(L("Creator aus Profi-Kadern", "Creators off pro rosters"), rep.creators.map((x) => `${x.name} (${x.from})`)),
          previewList(L("Wechsel", "Moves"), rep.moved.map((x) => `${x.name}: ${x.from} → ${x.to}`)),
          previewList(L("Nicht mehr im Kader", "No longer on a roster"), rep.dropped.map((x) => `${x.name} (${x.from})`)),
          previewList(L("Kein Ersatz in den Packs", "No replacement in the packs"), rep.defunctKept),
        ].filter(Boolean);
        body.append(...parts);
      },
      buttons: [{ label: L("Schliessen", "Close"), kind: "primary" }],
    });
  }

  async function open() {
    if (RLC.ingame && RLC.ingame.worldPacks) return RLC.ingame.worldPacks();
    let o;
    try {
      o = await ctx.invoke("overview");
    } catch (e) {
      ctx.ui.toast(String(e.message || e));
      return;
    }
    const dlg = ctx.ui.overlay({
      kind: "wide",
      kicker: t(L("Welt erweitern", "World plus")),
      title: t(L("Packs und Quellen", "Packs and sources")),
      text: t(
        L(
          "Packs gelten für neue Karrieren. Eigene Packs kommen in den Ordner {folder}. Kategorien schaltest du in den Einstellungen ein und aus.",
          "Packs apply to new careers. Own packs go into the folder {folder}. Switch categories on and off in the settings."
        ),
        { folder: o.folder || "data\\world-plus" }
      ),
      render(body) {
        body.append(
          h("div", { class: "wp-cats" }, ...o.categories.filter((c) => c.present).map((c) => h("span", { class: "rlc-chip" + (c.on ? " ok" : "") }, `${say(c.label)}: ${c.on ? t(L("an", "on")) : t(L("aus", "off"))}`))),
          h("div", { class: "wp-list" }, ...(o.packs.length ? o.packs.map(packCard) : [h("div", { class: "wp-note" }, t(L("Noch kein Pack da.", "No pack yet.")))]))
        );
        if (o.problems.length) body.append(h("div", { class: "wp-h" }, t(L("Probleme in Packs", "Problems in packs"))), h("div", { class: "wp-list" }, ...o.problems.map(problemCard)));
        if (o.career) {
          body.append(
            h("div", { class: "wp-h" }, t(L("Diese Karriere", "This career"))),
            h("div", { class: "wp-note" }, t(L("{a} neue Orgs, {c} korrigiert, {f} vereinslose Spieler aus den Packs.", "{a} new orgs, {c} corrected, {f} free agents from the packs."), { a: (o.career.added || []).length, c: o.career.corrected || 0, f: o.career.freeAgents || 0 }))
          );
        }
      },
      buttons: [
        { label: L("Meine Welt", "My world"), onClick: () => (openMine(), false) },
        { label: L("Vorschau neue Karriere", "Preview a new career"), onClick: () => (showPreview(), false) },
        { label: L("Ordner öffnen", "Open folder"), onClick: () => (ctx.invoke("openFolder").catch(() => null), false) },
        {
          label: L("Neu laden", "Reload"),
          onClick: async () => {
            try {
              await ctx.invoke("reload");
              dlg.close();
              open();
            } catch (e) {
              ctx.ui.toast(String(e.message || e));
            }
            return false;
          },
        },
        { label: L("Schliessen", "Close"), kind: "primary" },
      ],
    });
  }

  // ------------------------------------------------------------------ My world: your own orgs and staff

  const kit = ctx.ui.kit;
  const REGION = {
    eu: L("Europa", "Europe"),
    na: L("Nordamerika", "North America"),
    sam: L("Südamerika", "South America"),
    oce: L("Ozeanien", "Oceania"),
    mena: L("Naher Osten und Nordafrika", "Middle East and North Africa"),
    apac: L("Asien-Pazifik", "Asia-Pacific"),
    ssa: L("Subsahara-Afrika", "Sub-Saharan Africa"),
  };
  const ROLE = {
    coach: L("Coach", "Coach"),
    manager: L("Manager", "Manager"),
    analyst: L("Analyst", "Analyst"),
    staff: L("Staff", "Staff"),
    mental: L("Mentalcoach", "Mental coach"),
    physio: L("Physio", "Physio"),
    social: L("Social-Media-Manager", "Social media manager"),
    scout: L("Scout", "Scout"),
  };
  /** the name as the main part compares it (its list inCareer) */
  const foldName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/ø/g, "o").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ł/g, "l").replace(/[^a-z0-9]/g, "");
  const msg = (r) => (r && r.message ? say(r.message) : t(L("Das ging nicht.", "That did not work.")));
  const row = (main, sub, ...buttons) => h("div", { class: "wp-pack wp-row" }, h("div", { class: "wp-row-text" }, h("b", {}, main), sub ? h("small", {}, sub) : null), h("div", { class: "wp-row-btns" }, ...buttons));
  const btn = (label, onClick, cls = "rlc-btn small") => h("button", { class: cls, type: "button", onclick: onClick }, say(label));

  ctx.ui.addStyle(`
.wp-row { display: flex; align-items: center; gap: 12px; }
.wp-row-text { flex: 1; min-width: 0; }
.wp-row-btns { display: flex; gap: 6px; flex: none; }
.wp-form { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 14px; }
.wp-form label { display: grid; gap: 4px; font-size: 12px; color: var(--rlc-text-dim); }
.wp-form .wp-wide { grid-column: 1 / -1; }
.wp-form .rlc-input, .wp-form .rlc-select { width: 100%; min-width: 0; box-sizing: border-box; }
.wp-roster { display: grid; grid-template-columns: 1fr 110px 1fr; gap: 6px 10px; align-items: center; }
.wp-roster .wp-hint { font-size: 12px; color: var(--rlc-text-dim); }
.wp-colors { display: flex; gap: 10px; align-items: center; }
.wp-colors input[type=color] { width: 44px; height: 34px; padding: 0; border: 1px solid var(--rlc-line-2); border-radius: 8px; background: none; }
.wp-warn { color: var(--rlc-gold); }
`);

  // the menu inside Rocket League draws its own pages from these
  RLC.worldPlus = { invoke: (action, q) => ctx.invoke(action, q), CAT, REGION, ROLE, foldName };

  async function openMine() {
    if (RLC.ingame && RLC.ingame.myWorld) return RLC.ingame.myWorld();
    let v;
    try {
      v = await ctx.invoke("mine.get");
    } catch (e) {
      ctx.ui.toast(String(e.message || e));
      return;
    }
    const notes = [];
    if (!v.on) notes.push(L("Die Kategorie «Eigene Packs» ist in den Einstellungen von «Welt erweitern» aus: deine Welt kommt so nicht ins Spiel.", "The category \"Own packs\" is off in the World plus settings: your world does not reach the game like this."));
    if (!v.expand) notes.push(L("«Was die Packs tun» steht auf «Nur korrigieren»: neue Orgs kommen erst mit «Korrigieren und erweitern» dazu.", "\"What the packs do\" is set to \"Only correct\": new orgs only come in with \"Correct and expand\"."));
    const dlg = ctx.ui.overlay({
      kind: "wide",
      kicker: t(L("Welt erweitern", "World plus")),
      title: t(L("Meine Welt: eigene Orgs und Staff", "My world: your own orgs and staff")),
      text: t(
        L(
          "Für neue Karrieren. Deine Orgs kommen dazu und ersetzen keine: sie bekommen als Erste einen Platz in ihrer Region (bis {max} Orgs pro Region, darüber spielen die Orgs eine Qualifikation für die Opens). Dein Staff wird zuerst angeboten, wenn ein Club oder du jemanden einstellt; ein Coach mit Club wird dessen Coach.",
          "For new careers. Your orgs come in addition and replace none: they get a place in their region first (up to {max} orgs a region; beyond 16 the orgs play a qualifier for the opens). Your staff are offered first when a club or you hire someone; a coach with a club becomes its coach."
        ),
        { max: v.maxPerRegion }
      ),
      render(body) {
        for (const n of notes) body.append(h("div", { class: "wp-note wp-warn" }, say(n)));
        if (v.career) body.append(h("div", { class: "wp-note" }, t(L("Neue Karrieren bekommen deine Welt von selbst. Mit «In diese Karriere» kommt eine Org in die laufende.", "New careers get your world by themselves. With \"Into this career\" an org joins the one you have loaded."))));
        body.append(h("div", { class: "wp-h" }, t(L("Deine Orgs", "Your orgs"))));
        const orgs = v.orgs.length
          ? v.orgs.map((o) =>
              row(
                `${o.name} [${o.tag}]`,
                `${say(REGION[o.region] || o.region)} · ${o.roster.map((r) => r.handle + (r.new ? (r.rating ? ` (${t(L("neu", "new"))}, ${r.rating})` : ` (${t(L("neu", "new"))})`) : "")).join(", ")}${o.coach ? ` · Coach ${o.coach}` : ""}`,
                v.intoCareer && !v.inCareer.includes(foldName(o.name))
                  ? btn(L("In diese Karriere", "Into this career"), async () => {
                      const r = await ctx.invoke("mine.intoCareer", { name: o.name }).catch((e) => ({ ok: false, message: { de: String(e.message), en: String(e.message) } }));
                      if (!r.ok) return ctx.ui.toast(r.message ? t(r.message, r.vars) : msg(r), "error");
                      ctx.ui.toast(t(L("{name} ist jetzt in deiner Karriere.", "{name} is in your career now."), { name: r.name }));
                      ctx.game.refresh().catch(() => null);
                      dlg.close();
                      openMine();
                    })
                  : null,
                btn(L("Ändern", "Edit"), () => orgForm(v, o, () => (dlg.close(), openMine()))),
                btn(L("Entfernen", "Remove"), async () => {
                  const r = await ctx.invoke("mine.deleteOrg", { name: o.name }).catch((e) => ({ ok: false, message: { de: String(e.message), en: String(e.message) } }));
                  if (!r.ok) return ctx.ui.toast(msg(r));
                  dlg.close();
                  openMine();
                })
              )
            )
          : [h("div", { class: "wp-note" }, t(L("Noch keine eigene Org.", "No org of your own yet.")))];
        body.append(h("div", { class: "wp-list" }, ...orgs));
        body.append(h("div", { class: "wp-h" }, t(L("Dein Staff", "Your staff"))));
        const staff = v.staff.length
          ? v.staff.map((s) =>
              row(
                s.name,
                `${say(ROLE[s.role] || s.role)}${s.team ? ` · ${s.team}` : ""}${s.nation ? ` · ${s.nation}` : ""}`,
                btn(L("Ändern", "Edit"), () => staffForm(v, s, () => (dlg.close(), openMine()))),
                btn(L("Entfernen", "Remove"), async () => {
                  const r = await ctx.invoke("mine.deleteStaff", { name: s.name }).catch((e) => ({ ok: false, message: { de: String(e.message), en: String(e.message) } }));
                  if (!r.ok) return ctx.ui.toast(msg(r));
                  dlg.close();
                  openMine();
                })
              )
            )
          : [h("div", { class: "wp-note" }, t(L("Noch kein eigener Staff.", "No staff of your own yet.")))];
        body.append(h("div", { class: "wp-list" }, ...staff));
      },
      buttons: [
        { label: L("Neue Org", "New org"), onClick: () => (orgForm(v, null, () => (dlg.close(), openMine())), false) },
        { label: L("Neuer Staff", "New staff"), onClick: () => (staffForm(v, null, () => (dlg.close(), openMine())), false) },
        { label: L("Vorschau neue Karriere", "Preview a new career"), onClick: () => (showPreview(), false) },
        { label: L("Schliessen", "Close"), kind: "primary" },
      ],
    });
  }

  /** one org: name, tag, region, colours, coach and 3 to 5 roster places (a pro the game knows, or a new player) */
  function orgForm(v, org, done) {
    const o = org || { name: "", tag: "", region: "eu", colors: ["#3a7bd5", "#f2c14e"], coach: "", roster: [] };
    const val = { name: o.name, tag: o.tag || "", region: o.region, c1: (o.colors && o.colors[0]) || "#3a7bd5", c2: (o.colors && o.colors[1]) || "#f2c14e", coach: o.coach || "" };
    const places = [0, 1, 2, 3, 4].map((i) => {
      const r = o.roster[i] || {};
      return { handle: r.handle || "", rating: r.rating == null ? "" : String(r.rating) };
    });
    const listId = "wp-players-" + Math.random().toString(36).slice(2);
    const datalist = h("datalist", { id: listId });
    let timer = null;
    const lookup = (q) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const r = await ctx.invoke("mine.players", { q }).catch(() => null);
        datalist.replaceChildren(...((r && r.players) || []).map((p) => h("option", { value: p.handle }, p.org ? `${p.org}${p.rating ? " · " + p.rating : ""}` : t(L("vereinslos", "free agent")))));
      }, 200);
    };
    ctx.ui.overlay({
      kind: "wide",
      kicker: t(L("Meine Welt", "My world")),
      title: org ? t(L("Org ändern", "Edit org")) : t(L("Neue Org", "New org")),
      text: t(L("Ein Name, den das Spiel oder ein Pack kennt, holt diesen Pro in deine Org. Ein neuer Name wird ein neuer Spieler: gib ihm eine Wertung (40 bis 99, leer: das Spiel schätzt sie).", "A name the game or a pack knows brings that pro to your org. A new name becomes a new player: give him a rating (40 to 99, empty: the game estimates it).")),
      render(body) {
        const field = (label, el, wide) => h("label", { class: wide ? "wp-wide" : "" }, say(label), el);
        const c1 = h("input", { type: "color", value: val.c1, oninput: (e) => (val.c1 = e.target.value) });
        const c2 = h("input", { type: "color", value: val.c2, oninput: (e) => (val.c2 = e.target.value) });
        const roster = h("div", { class: "wp-roster" }, h("span", { class: "wp-hint" }, t(L("Spieler", "Player"))), h("span", { class: "wp-hint" }, t(L("Wertung (neu)", "Rating (new)"))), h("span", {}));
        places.forEach((pl, i) => {
          const name = kit.input({ value: pl.handle, placeholder: i < 3 ? L("Pflicht", "Required") : L("optional", "optional"), maxLength: 24, onInput: (x) => ((pl.handle = x), lookup(x)) });
          name.setAttribute("list", listId);
          const rating = kit.input({ value: pl.rating, type: "number", placeholder: "—", onInput: (x) => (pl.rating = x) });
          rating.min = "40";
          rating.max = "99";
          roster.append(name, rating, h("span", { class: "wp-hint" }, i === 0 ? t(L("mindestens 3, höchstens 5", "at least 3, at most 5")) : ""));
        });
        body.append(
          h(
            "div",
            { class: "wp-form" },
            field(L("Name", "Name"), kit.input({ value: val.name, maxLength: 32, onInput: (x) => (val.name = x) })),
            field(L("Kürzel (2 bis 4)", "Tag (2 to 4)"), kit.input({ value: val.tag, maxLength: 4, onInput: (x) => (val.tag = x) })),
            field(L("Region", "Region"), kit.select({ value: val.region, options: v.regions.map((r) => ({ value: r, label: REGION[r] || r })), onChange: (x) => (val.region = x) })),
            field(L("Farben", "Colours"), h("div", { class: "wp-colors" }, c1, c2)),
            field(L("Coach (optional)", "Coach (optional)"), kit.input({ value: val.coach, maxLength: 24, onInput: (x) => (val.coach = x) }), true),
            h("div", { class: "wp-wide" }, roster, datalist)
          )
        );
      },
      buttons: [
        {
          label: L("Speichern", "Save"),
          kind: "primary",
          onClick: async () => {
            const roster = places.filter((p) => p.handle.trim()).map((p) => ({ handle: p.handle.trim(), rating: p.rating === "" ? null : Number(p.rating) }));
            const r = await ctx.invoke("mine.saveOrg", { was: org ? org.name : null, name: val.name, tag: val.tag, region: val.region, colors: [val.c1, val.c2], coach: val.coach, roster }).catch((e) => ({ ok: false, message: { de: String(e.message), en: String(e.message) } }));
            if (!r.ok) {
              ctx.ui.toast(msg(r));
              return false;
            }
            if (r.moved && r.moved.length) ctx.ui.toast(t(L("Gewechselt aus deinen anderen Orgs: {list}", "Moved from your other orgs: {list}"), { list: r.moved.map((m) => `${m.handle} (${m.from})`).join(", ") }));
            else ctx.ui.toast(t(L("Gespeichert. Gilt für neue Karrieren.", "Saved. Applies to new careers.")));
            done();
          },
        },
        { label: L("Abbrechen", "Cancel") },
      ],
    });
  }

  /** one staff member: name, role, club (your orgs; a coach with a club is its coach), nation */
  function staffForm(v, staff, done) {
    const s = staff || { name: "", role: "coach", team: null, nation: "" };
    const val = { name: s.name, role: s.role, team: s.team || "", nation: s.nation || "" };
    ctx.ui.overlay({
      kind: "wide",
      kicker: t(L("Meine Welt", "My world")),
      title: staff ? t(L("Staff ändern", "Edit staff")) : t(L("Neuer Staff", "New staff")),
      text: t(L("Ohne Club wird er zuerst angeboten, wenn ein Club (Manager-Karriere) oder du (Spieler-Karriere: Coach, Mentalcoach, Physio, Analyst, Social Media) jemanden in dieser Rolle sucht.", "Without a club he is offered first when a club (manager career) or you (player career: coach, mental coach, physio, analyst, social media) look for someone in this role.")),
      render(body) {
        const field = (label, el) => h("label", {}, say(label), el);
        body.append(
          h(
            "div",
            { class: "wp-form" },
            field(L("Name", "Name"), kit.input({ value: val.name, maxLength: 24, onInput: (x) => (val.name = x) })),
            field(L("Rolle", "Role"), kit.select({ value: val.role, options: v.roles.map((r) => ({ value: r, label: ROLE[r] || r })), onChange: (x) => (val.role = x) })),
            field(L("Club (optional)", "Club (optional)"), kit.select({ value: val.team, options: [{ value: "", label: L("Kein Club", "No club") }, ...v.orgs.map((o) => ({ value: o.name, label: o.name }))], onChange: (x) => (val.team = x) })),
            field(L("Nation (optional)", "Nation (optional)"), kit.input({ value: val.nation, maxLength: 48, onInput: (x) => (val.nation = x) }))
          )
        );
      },
      buttons: [
        {
          label: L("Speichern", "Save"),
          kind: "primary",
          onClick: async () => {
            const r = await ctx.invoke("mine.saveStaff", { was: staff ? staff.name : null, name: val.name, role: val.role, team: val.team || null, nation: val.nation }).catch((e) => ({ ok: false, message: { de: String(e.message), en: String(e.message) } }));
            if (!r.ok) {
              ctx.ui.toast(msg(r));
              return false;
            }
            ctx.ui.toast(t(L("Gespeichert.", "Saved.")));
            done();
          },
        },
        { label: L("Abbrechen", "Cancel") },
      ],
    });
  }

  // the Editor (Settings → Editor) opens it too
  ctx.events.on("world-plus:open-mine", () => openMine());

  // ---- crests for clubs without a logo (lib/crest.js): the main part asks, the window draws (it has a canvas and the
  // hub's Montserrat), and each picture goes back as a PNG; then the game draws its screens again so they show
  const CREST = ctx.worldPlusCrest || (typeof require === "function" ? require("./lib/crest") : null);
  // portraits of players without a photo (lib/portrait.js), drawn the same way; smaller, as there are many
  const PORTRAIT = ctx.worldPlusPortrait || (typeof require === "function" ? require("./lib/portrait") : null);
  const PORTRAIT_SIDE = 160;
  const CREST_FONT = "WorldPlus Montserrat";
  let fontReady = null;
  function crestFont() {
    if (fontReady) return fontReady;
    const url = ctx.ui.asset ? ctx.ui.asset("fonts/Montserrat-ExtraBold.ttf") : null;
    fontReady =
      url && typeof FontFace === "function"
        ? new FontFace(CREST_FONT, `url("${url}")`, { weight: "800" })
            .load()
            .then((f) => (document.fonts.add(f), true))
            .catch(() => false)
        : Promise.resolve(false);
    return fontReady;
  }
  let crestQueue = [];
  let crestBusy = false;
  async function drawCrests() {
    if (crestBusy || !CREST) return;
    crestBusy = true;
    try {
      const ok = await crestFont();
      const family = ok ? `"${CREST_FONT}", Arial, sans-serif` : "Arial, sans-serif";
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const c2 = canvas.getContext("2d");
      const small = document.createElement("canvas");
      small.width = small.height = PORTRAIT_SIDE;
      const small2 = small.getContext("2d");
      while (crestQueue.length) {
        const batch = crestQueue.splice(0, 20);
        const list = [];
        for (const it of batch) {
          try {
            if (it.spec.kind === "portrait") {
              if (!PORTRAIT) continue;
              PORTRAIT.drawPortrait(small2, it.spec, PORTRAIT_SIDE, family);
              list.push({ key: it.key, url: small.toDataURL("image/png") });
              continue;
            }
            CREST.drawCrest(c2, it.spec, 256, family);
            list.push({ key: it.key, url: canvas.toDataURL("image/png") });
          } catch (e) {
            /* the next one */
          }
        }
        if (list.length) await ctx.invoke("crestDrawn", { list }).catch(() => null);
        await new Promise((r) => setTimeout(r, 0)); // the window stays smooth
      }
    } finally {
      crestBusy = false;
    }
  }
  ctx.on("crests", (list) => {
    if (!Array.isArray(list)) return;
    const have = new Set(crestQueue.map((x) => x.key));
    for (const it of list) if (it && it.key && it.spec && !have.has(it.key)) crestQueue.push(it);
    drawCrests();
  });
  let renderTimer = null;
  ctx.on("crestsWritten", () => {
    if (renderTimer) return;
    renderTimer = setTimeout(function show() {
      // many pictures on the way (a whole scene's portraits): the screens are drawn again once, when all are there
      if (crestQueue.length) {
        renderTimer = setTimeout(show, 400);
        return;
      }
      renderTimer = null;
      try {
        ctx.game.render();
      } catch (e) {
        /* the next screen shows them */
      }
    }, 400);
  });

  ctx.ui.addMenuItem({ id: "world-plus.packs", title: L("Welt erweitern", "World plus"), icon: "globe", order: 5, run: open });
  ctx.ui.addMenuItem({ id: "world-plus.mine", title: L("Meine Welt", "My world"), icon: "users", order: 6, run: openMine });
};
