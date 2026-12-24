"use strict";

/**
 * Editor (window): the clubs. The picked team's card (name, tag, colours, logo, delete), the transfer in the player's
 * card, the form for a new club and the clubs that were closed. ui.js draws them inside Settings › Editor; every
 * change goes to the main part (clubs.js) and is saved there.
 */

const L = (de, en) => ({ de, en });
const REGION = {
  eu: L("Europa", "Europe"),
  na: L("Nordamerika", "North America"),
  sam: L("Südamerika", "South America"),
  oce: L("Ozeanien", "Oceania"),
  mena: L("Naher Osten und Nordafrika", "Middle East and North Africa"),
  apac: L("Asien-Pazifik", "Asia-Pacific"),
  ssa: L("Subsahara-Afrika", "Sub-Saharan Africa"),
};
/** a logo: a PNG of at most this many pixels a side, and characters as a data URL (the game's limit) */
const SIDE = 256;
const MAX_URL = 716800;

/**
 * deps: { ctx, st (the page's state), reload() (teams and players again, then draw) }
 */
function create({ ctx, st, reload }) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const t = (de, en, vars) => ctx.t(L(de, en), vars);
  /** the transfer being put together in the player's card: { pid, to, swap, squad } */
  let deal = { pid: null, to: null, swap: null, squad: [] };

  // ------------------------------------------------------------------ asking the main part

  const problem = (r) => ctx.ui.toast(r && r.message ? ctx.t(r.message, r.vars) : t("Das ging nicht.", "That did not work."), "error");
  /** one change: true when it worked (the page and the game's screens then show it) */
  async function ask(action, q, done) {
    if (st.busy) return false;
    st.busy = true;
    let r = null;
    try {
      r = await ctx.invoke(action, q);
    } catch (e) {
      r = { ok: false, message: { de: String(e.message || e), en: String(e.message || e) } };
    }
    st.busy = false;
    if (!r || !r.ok) {
      problem(r);
      ctx.ui.refresh(); // the fields show what counts again
      return false;
    }
    if (done) done(r);
    ctx.game.refresh().catch(() => ctx.game.render());
    await reload();
    return true;
  }
  const signedText = (r) => (r.signed && r.signed.length ? " " + t("Nachverpflichtet: {list}.", "Signed as a replacement: {list}.", { list: r.signed.join(", ") }) : "");

  // ------------------------------------------------------------------ pictures

  function logoUrl(logo) {
    const f = ctx.game.get("logoSrc");
    try {
      if (typeof f === "function") return f(logo);
    } catch (e) {
      /* the plain path */
    }
    return "logos/" + encodeURI(logo);
  }
  function crest(team, size) {
    const box = h("span", { class: "ed-crest", style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.max(9, Math.round(size * 0.3))}px` } });
    const text = () => {
      box.textContent = String(team.abbrev || team.name || "?").slice(0, 4).toUpperCase();
    };
    if (!team.logo) {
      text();
      return box;
    }
    let tries = 0;
    const img = h("img", { src: logoUrl(team.logo), alt: "", draggable: "false" });
    img.addEventListener("error", () => {
      // a crest that is being drawn right now: its file comes a moment later
      if (String(team.logo).startsWith("custom:") && tries++ < 4) {
        setTimeout(() => {
          const src = logoUrl(team.logo);
          img.src = `${src}${src.includes("?") ? "&" : "?"}n=${tries}`;
        }, 400 * tries);
      } else text();
    });
    box.append(img);
    return box;
  }
  /** a picture file as a small PNG data URL (the logo keeps its transparent parts) */
  function shrink(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("could not read the file"));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file);
    }).then(shrinkUrl);
  }
  function shrinkUrl(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onerror = () => reject(new Error("not a picture"));
      img.onload = () => {
        const w = img.naturalWidth || SIDE;
        const hh = img.naturalHeight || SIDE;
        for (const side of [SIDE, 192, 128]) {
          const scale = side / Math.max(w, hh);
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = side;
          const g = canvas.getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(img, (side - w * scale) / 2, (side - hh * scale) / 2, w * scale, hh * scale);
          const url = canvas.toDataURL("image/png");
          if (url.length <= MAX_URL) return resolve(url);
        }
        reject(new Error("too large"));
      };
      img.src = url;
    });
  }
  /** pick a picture file, then use(url) */
  function pickPicture(use) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/svg+xml";
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      shrink(file)
        .then(use)
        .catch(() => ctx.ui.toast(t("Dieses Bild geht nicht.", "That picture does not work."), "error"));
    };
    input.click();
  }

  const btn = (label, key, onclick, cls) => h("button", { class: `rlc-btn small ${cls || ""}`.trim(), type: "button", "data-focus-key": key, onclick }, label);
  const color = (value, key, onChange) => {
    const el = h("input", { type: "color", class: "ed-color", value, "data-focus-key": key });
    el.addEventListener("change", () => onChange(el.value));
    return el;
  };

  // ------------------------------------------------------------------ the picked team

  /** everything about the picked team; amounts: the page's budget and followers rows */
  function teamCard(team, amounts) {
    const own = team.id === st.teams.own;
    const colors = [team.colors[0] || "#3a7bd5", team.colors[1] || "#f2c14e"];
    const edit = (q) => ask("club.edit", Object.assign({ id: team.id }, q));
    const name = kit.input({ value: team.name, maxLength: 32, key: `ed/team/${team.id}/name`, onChange: (v) => v.trim() !== team.name && edit({ name: v }) });
    const tag = kit.input({ value: team.abbrev || "", maxLength: 4, key: `ed/team/${team.id}/tag`, onChange: (v) => v.trim().toUpperCase() !== team.abbrev && edit({ tag: v }) });
    tag.classList.add("ed-tag");
    const body = [
      h(
        "div",
        { class: "ed-club" },
        crest(team, 72),
        h(
          "div",
          { class: "ed-club-names" },
          h("label", null, h("span", null, t("Name", "Name")), name),
          h("div", { class: "ed-club-line" }, h("label", null, h("span", null, t("Kürzel", "Tag")), tag), h("label", null, h("span", null, t("Farben", "Colours")), h("span", { class: "ed-colors" }, color(colors[0], `ed/team/${team.id}/c1`, (v) => edit({ colors: [v, colors[1]] })), color(colors[1], `ed/team/${team.id}/c2`, (v) => edit({ colors: [colors[0], v] })))))
        )
      ),
      h(
        "div",
        { class: "ed-club-btns" },
        btn(t("Logo wählen", "Choose a logo"), `ed/team/${team.id}/logo`, () => pickPicture((url) => ask("club.logo", { id: team.id, url }))),
        st.teams.worldPlus ? btn(t("Wappen zeichnen", "Draw a crest"), `ed/team/${team.id}/crest`, () => ask("club.logo", { id: team.id })) : null,
        team.changed ? btn(t("Original", "Original"), `ed/team/${team.id}/reset`, () => ask("club.reset", { id: team.id })) : null
      ),
    ];
    // waiting to be deleted: said at the top, where it is seen
    if (team.closing) {
      body.push(
        h("p", { class: "ed-note ed-warn" }, team.closing.event ? t("Wird gelöscht, sobald {event} vorbei ist: der Club spielt dort noch.", "Will be deleted once {event} is over: the club still plays in it.", { event: team.closing.event }) : t("Wird gelöscht, sobald sein letztes Spiel vorbei ist.", "Will be deleted once its last match is over.")),
        h("div", { class: "ed-club-btns" }, btn(t("Doch behalten", "Keep it after all"), `ed/team/${team.id}/keep`, () => ask("club.keep", { id: team.id })))
      );
    }
    if (team.coach && !(st.teams.manager && own)) body.push(kit.field({ label: t("Coach", "Coach"), control: kit.input({ value: team.coach, maxLength: 24, key: `ed/team/${team.id}/coach`, onChange: (v) => v.trim() && v.trim() !== team.coach && ask("club.coach", { id: team.id, name: v }) }) }));
    body.push(...amounts);
    if (!team.closing && !own) body.push(h("div", { class: "ed-club-btns end" }, btn(t("Club löschen", "Delete club"), `ed/team/${team.id}/close`, () => close(team), "danger")));
    return kit.card({ title: team.name, icon: "users", chip: ctx.t(REGION[team.region] || team.region || ""), body });
  }

  async function close(team) {
    const yes = await kit.confirm({
      title: t("{name} löschen?", "Delete {name}?", { name: team.name }),
      text: t("Seine Spieler werden Free Agents und der Club spielt keine Events mehr. Frühere Resultate bleiben. Du kannst ihn hier wieder zurückholen.", "Its players become free agents and the club plays no more events. Past results stay. You can bring it back here."),
      yes: L("Löschen", "Delete"),
      danger: true,
    });
    if (!yes) return;
    ask("club.close", { id: team.id }, (r) => {
      if (r.closed) st.teamId = st.teams.own;
      ctx.ui.toast(r.closed ? t("{name} ist gelöscht.", "{name} is deleted.", { name: r.name }) : r.waits ? t("{name} wird nach {event} gelöscht.", "{name} will be deleted after {event}.", { name: r.name, event: r.waits }) : t("{name} wird nach seinem letzten Spiel gelöscht.", "{name} will be deleted after its last match.", { name: r.name }));
    });
  }

  /** clubs that were deleted: bring one back; null when there are none */
  function closedCard() {
    const list = st.teams.closed || [];
    if (!list.length) return null;
    return kit.card({
      title: t("Gelöschte Clubs", "Deleted clubs"),
      icon: "users",
      body: list.map((c) =>
        kit.field({
          label: c.name,
          text: ctx.t(REGION[c.region] || c.region || ""),
          control: btn(t("Zurückholen", "Bring back"), `ed/closed/${c.id}`, () =>
            ask("club.reopen", { id: c.id }, (r) => {
              st.teamId = r.teamId;
              ctx.ui.toast(t("{name} ist zurück.", "{name} is back.", { name: r.name }) + signedText(r));
            })
          ),
        })
      ),
    });
  }

  // ------------------------------------------------------------------ a player to another club

  async function target(id) {
    deal.to = id;
    deal.swap = null;
    deal.squad = [];
    ctx.ui.refresh();
    if (id == null || id === -1) return;
    const r = await ctx.invoke("club.squad", { id }).catch(() => null);
    if (deal.to !== id) return;
    deal.squad = (r && r.players) || [];
    ctx.ui.refresh();
  }

  /** the "Transfer" rows of the player's card */
  function transferRows(p) {
    if (deal.pid !== p.id) deal = { pid: p.id, to: null, swap: null, squad: [] };
    const v = st.teams;
    const clubs = v.teams.filter((x) => x.id !== p.teamId);
    const options = [{ value: null, label: L("Club wählen", "Pick a club") }]
      .concat(p.teamId === -1 || p.isUser ? [] : [{ value: -1, label: L("Free Agent (ohne Club)", "Free agent (no club)") }])
      .concat(clubs.map((x) => ({ value: x.id, label: `${x.name} (${x.players})` })));
    const to = clubs.find((x) => x.id === deal.to) || null;
    const canSwap = !!to && !p.isUser && p.teamId !== -1;
    const full = !!to && to.players >= v.maxSquad;
    const from = v.teams.find((x) => x.id === p.teamId);
    const go = btn(
      t("Wechseln", "Transfer"),
      `ed/move/${p.id}/go`,
      () => {
        if (deal.to == null) return ctx.ui.toast(t("Wähle zuerst einen Club.", "Pick a club first."), "error");
        ask("club.transfer", { playerId: p.id, to: deal.to, swap: deal.swap }, (r) => {
          const text = r.to == null ? t("{name} ist jetzt Free Agent.", "{name} is a free agent now.", { name: r.player.name }) : r.swap ? t("{name} wechselt zu {to}, {swap} kommt dafür.", "{name} moves to {to}, {swap} comes in return.", { name: r.player.name, to: r.to, swap: r.swap }) : t("{name} wechselt zu {to}.", "{name} moves to {to}.", { name: r.player.name, to: r.to });
          ctx.ui.toast(text + signedText(r));
          st.pid = r.player.id;
          st.picked = Object.assign({}, st.picked || {}, r.player, { team: r.to });
          if (st.teams.user && st.teams.user.id === r.player.id) st.teamId = r.player.teamId;
          deal = { pid: null, to: null, swap: null, squad: [] };
        });
      },
      "gold"
    );
    return [
      kit.field({
        label: t("Club wechseln", "Change club"),
        text: from ? t("Jetzt: {team}. Ohne Ablöse, der Vertrag bleibt.", "Now: {team}. No fee, the contract stays.", { team: from.name }) : t("Jetzt: Free Agent", "Now: free agent"),
        control: kit.select({ value: deal.to, options, key: `ed/move/${p.id}/to`, onChange: target }),
      }),
      canSwap
        ? kit.field({
            label: t("Im Tausch gegen", "In return for"),
            text: full ? t("Der Kader ist voll: wähle einen Spieler.", "The squad is full: pick a player.") : null,
            control: kit.select({ value: deal.swap, options: [{ value: null, label: L("Niemand", "Nobody") }].concat(deal.squad.map((x) => ({ value: x.id, label: `${x.name} (${x.rating})` }))), key: `ed/move/${p.id}/swap`, onChange: (id) => (deal.swap = id) }),
          })
        : null,
      h("div", { class: "ed-club-btns end" }, go),
    ].filter(Boolean);
  }

  // ------------------------------------------------------------------ a new club

  function openNew() {
    const v = st.teams;
    const here = v.teams.find((x) => x.id === v.own);
    const val = { name: "", tag: "", region: (here && here.region) || (v.regions[0] && v.regions[0].id), c1: "#3a7bd5", c2: "#f2c14e", coach: "", url: null, also: false };
    const places = [0, 1, 2, 3, 4].map(() => ({ handle: "", rating: "" }));
    const datalist = h("datalist", { id: "ed-new-players" });
    let timer = 0;
    const lookup = (q) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const r = await ctx.invoke("search", { q }).catch(() => null);
        datalist.replaceChildren(...((r && r.players) || []).filter((p) => !p.isUser).slice(0, 12).map((p) => h("option", { value: p.name }, `${p.team || t("Free Agent", "Free agent")} · ${p.rating}`)));
      }, 200);
    };
    ctx.ui.overlay({
      kind: "wide",
      kicker: L("Editor", "Editor"),
      title: L("Neuer Club", "New club"),
      text: L(
        "Kommt sofort in diese Karriere und spielt ab dem nächsten Event, das noch nicht ausgelost ist. Ein bekannter Name holt diesen Spieler aus seinem Club, ein neuer Name wird ein neuer Spieler mit deiner Wertung.",
        "Joins this career at once and plays from the next event that is not drawn yet. A known name brings that player over from his club, a new name becomes a new player with your rating."
      ),
      render(body) {
        const field = (label, el, wide) => h("label", { class: wide ? "ed-wide" : "" }, h("span", null, ctx.t(label)), el);
        const pick = (k) => {
          const el = h("input", { type: "color", class: "ed-color", value: val[k] });
          el.addEventListener("input", () => (val[k] = el.value));
          return el;
        };
        const shown = h("span", { class: "ed-crest", style: { width: "44px", height: "44px" } });
        const roster = h("div", { class: "ed-roster" });
        places.forEach((pl, i) => {
          const name = kit.input({ placeholder: i < 3 ? L("Spieler (Pflicht)", "Player (required)") : L("Spieler (optional)", "Player (optional)"), maxLength: 24, onInput: (x) => ((pl.handle = x), lookup(x)) });
          name.setAttribute("list", "ed-new-players");
          const rating = kit.input({ type: "number", placeholder: L("Wertung, wenn neu", "Rating, if new"), onInput: (x) => (pl.rating = x) });
          rating.min = "40";
          rating.max = v.manager ? "95" : "99";
          roster.append(name, rating);
        });
        body.append(
          h(
            "div",
            { class: "ed-form" },
            field(L("Name", "Name"), kit.input({ maxLength: 32, onInput: (x) => (val.name = x) })),
            field(L("Kürzel (2 bis 4)", "Tag (2 to 4)"), kit.input({ maxLength: 4, placeholder: L("leer: aus dem Namen", "empty: from the name"), onInput: (x) => (val.tag = x) })),
            field(L("Region", "Region"), kit.select({ value: val.region, options: v.regions.map((r) => ({ value: r.id, label: REGION[r.id] || r.name })), onChange: (x) => (val.region = x) })),
            field(L("Coach (optional)", "Coach (optional)"), kit.input({ maxLength: 24, onInput: (x) => (val.coach = x) })),
            h("div", null, h("span", null, t("Farben", "Colours")), h("span", { class: "ed-colors" }, pick("c1"), pick("c2"))),
            h(
              "div",
              null,
              h("span", null, t("Logo (optional)", "Logo (optional)")),
              h(
                "span",
                { class: "ed-colors" },
                btn(t("Logo wählen", "Choose a logo"), "ed/new/logo", () =>
                  pickPicture((url) => {
                    val.url = url;
                    shown.replaceChildren(h("img", { src: url, alt: "" }));
                  })
                ),
                shown
              )
            ),
            h("div", { class: "ed-wide" }, h("span", null, t("Kader: 3 bis 5 Spieler", "Roster: 3 to 5 players")), roster, datalist),
            v.worldPlus ? h("div", { class: "ed-wide" }, kit.field({ label: L("Auch für neue Karrieren", "For new careers too"), text: L("Kommt zusätzlich in «Meine Welt».", "Also goes into \"My world\"."), control: kit.toggle({ label: L("Auch für neue Karrieren", "For new careers too"), value: false, onChange: (x) => (val.also = x) }) })) : null
          )
        );
      },
      buttons: [
        {
          label: L("Club erstellen", "Create club"),
          kind: "primary",
          onClick: async () => {
            const roster = places.filter((p) => p.handle.trim()).map((p) => ({ handle: p.handle.trim(), rating: p.rating === "" ? null : Number(p.rating) }));
            return ask("club.create", { name: val.name, tag: val.tag, region: val.region, colors: [val.c1, val.c2], coach: val.coach, url: val.url, also: val.also, roster }, (r) => {
              st.teamId = r.teamId;
              st.pid = null;
              ctx.ui.toast(t("{name} ist jetzt in deiner Karriere.", "{name} is in your career now.", { name: r.name }) + signedText(r));
              if (r.also === false && val.also) ctx.ui.toast(t("In «Meine Welt» gibt es diesen Club schon oder der Name ist im Spiel vergeben.", "\"My world\" already has this club, or the game uses the name."), "error");
            });
          },
        },
        { label: L("Abbrechen", "Cancel") },
      ],
    });
  }

  ctx.on("clubClosed", (e) => {
    if (e && e.name) ctx.ui.toast(t("{name} ist gelöscht.", "{name} is deleted.", { name: e.name }));
    st.teams = null; // the page reads the clubs again
    ctx.ui.refresh();
  });

  ctx.ui.addStyle(`
    .ed-crest { display: inline-grid; place-items: center; flex: none; border-radius: 12px; background: rgba(255,255,255,.05); font-weight: 800; letter-spacing: .02em; color: var(--rlc-text-dim); overflow: hidden; }
    .ed-crest img { width: 86%; height: 86%; object-fit: contain; }
    .ed-club { display: flex; align-items: center; gap: 16px; padding-bottom: 12px; }
    .ed-club-names { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
    .ed-club-line { display: flex; gap: 14px; }
    .ed-club label, .ed-form label, .ed-form > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; color: var(--rlc-text-dim); font-size: 12px; }
    .ed-club .rlc-input, .ed-form .rlc-input, .ed-form .rlc-select { width: 100%; min-width: 0; box-sizing: border-box; color: var(--rlc-text); font-size: 14px; }
    .ed-club .ed-tag { width: 84px; text-transform: uppercase; }
    .ed-colors { display: flex; align-items: center; gap: 8px; }
    .ed-color { width: 44px; height: 36px; padding: 0; border: 1px solid var(--rlc-line-2); border-radius: 8px; background: none; cursor: pointer; }
    .ed-club-btns { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0 12px; }
    .ed-club-btns.end { justify-content: flex-end; padding-top: 12px; }
    .ed .ed-warn { color: var(--rlc-gold); padding-top: 10px; }
    .ed-form { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
    .ed-form .ed-wide { grid-column: 1 / -1; }
    .ed-roster { display: grid; grid-template-columns: minmax(0, 1fr) 170px; gap: 6px 10px; }
  `);

  return { teamCard, closedCard, transferRows, openNew, pickPicture, shrinkUrl, ask, btn, regionName: (r) => ctx.t(REGION[r.id] || r.name || r.id) };
}

module.exports = { create };
// in the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.editorClubs = module.exports;
