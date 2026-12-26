"use strict";

/**
 * Car presets (game window).
 *
 *  - the editor (Career → Car presets): the car big on the left, the parts on the right.
 *      top:    your presets as chips, "+" for a new one, "…" for rename / duplicate / a pro's look / delete
 *      left:   the 3D car (turns slowly; drag it or push the right stick), the team it is shown for,
 *              the preset's name and the one switch that matters: "Aktivieren"
 *      right:  the categories with what is chosen; a category opens its list in the same place.
 *              Moving over an item shows it on the car at once, confirming puts it on the preset.
 *      under:  the garage sheet: every part the car really wears in a match (the preset's, else your own), with
 *              its picture (or a clean placeholder), paint, the other team's differences and the colours
 *  - the panel's second tab "All presets": every preset with all its settings at a glance
 *  - the car in the garage is the body you drive: the 3D model for the Octane (the only model the game ships),
 *    Rocket League's own picture of any other body, else a placeholder drawn in the preset's colours
 *  - a home card "Your car": the car you drive in your next match
 *  - the match preview shows "Your car" under the match details
 *  - Kick Off's match preview gets a "My car" row: your garage look or one of your presets
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const icon = ctx.icon;
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const LOOK = ctx.carLook;
  const STAGE = ctx.carStage;
  const TAB = "car-presets.editor";

  ctx.i18n.add({
    de: { "car-presets.career": "Karriere-Spiele", "car-presets.general": "Allgemein", "car-presets.kickoff": "Anstoss", "car-presets.rl": "Rocket League", "car-presets.binds": "Steuerung im Karriere-Spiel", "car-presets.keys": "Tasten in Rocket League" },
    en: { "car-presets.career": "Career matches", "car-presets.general": "General", "car-presets.kickoff": "Kick Off", "car-presets.rl": "Rocket League", "car-presets.binds": "Controls in career matches", "car-presets.keys": "Keys in Rocket League" },
  });

  // ------------------------------------------------------------------ texts

  const SLOT_LABEL = {
    body: L("Karosserie", "Body"),
    decal: L("Aufkleber", "Decal"),
    wheels: L("Räder", "Wheels"),
    boost: L("Boost", "Boost"),
    antenna: L("Antenne", "Antenna"),
    topper: L("Topper", "Topper"),
    finish: L("Lackierung", "Paint finish"),
    accent: L("Akzent-Finish", "Accent finish"),
    engine: L("Motor-Sound", "Engine audio"),
    trail: L("Spur", "Trail"),
    goal: L("Torexplosion", "Goal explosion"),
    anthem: L("Hymne", "Player anthem"),
    colors: L("Farben", "Colours"),
  };
  const ORDER = ["body", "decal", "wheels", "boost", "antenna", "topper", "finish", "accent", "engine", "trail", "goal", "anthem"];
  const slotLabel = (key) => t(SLOT_LABEL[key] || L(key, key));

  const paintName = (i) => {
    if (!i) return t(L("Unlackiert", "Unpainted"));
    const en = (cat && cat.paints[i]) || "";
    return t(L((LOOK.PAINTS[en] || [])[1] || en, en));
  };
  const paintHex = (i) => LOOK.paintHex(cat && cat.paints, i);
  const swatchName = (hex) => {
    const s = LOOK.SWATCHES.find((x) => x[0] === hex);
    return s ? t(L(s[1], s[2])) : hex;
  };

  // ------------------------------------------------------------------ data

  let cat = null; // { slots, lists, paints, max, art: Set, byId: { list: Map }, sorted: { list: [] } }
  let view = null; // the main part's view: { data, wear, clubKit, useBody, drivenBody, lockerReady, ready, own, club }
  let catLoading = null;

  function loadCatalogue() {
    if (cat) return Promise.resolve(cat);
    if (catLoading) return catLoading;
    catLoading = ctx
      .invoke("catalogue")
      .then((c) => {
        if (!c || !c.ok) throw new Error("no item list");
        const byId = {};
        const sorted = {};
        const absent = new Set(c.absent || []); // not in this Rocket League: keeps its name in an old preset, but nobody can pick it
        for (const [list, items] of Object.entries(c.lists)) {
          byId[list] = new Map(items.map((x) => [x[0], x]));
          sorted[list] = items
            .filter((x) => !absent.has(x[0]))
            .map((x) => ({ id: x[0], name: String(x[1]), body: x[2] || 0, bodies: Array.isArray(x[3]) && x[3].length ? x[3] : null, sort: sortKey(x[1]) }))
            .sort((a, b) => a.sort.localeCompare(b.sort, undefined, { sensitivity: "base" }));
          for (const x of sorted[list]) {
            x.letter = letterOf(x.sort);
            x.find = fold(x.name);
          }
        }
        cat = { ...c, art: new Set(c.art || []), maybe: new Set(c.maybe || []), plain: new Set(c.plain || []), byId, sorted };
        return cat;
      })
      .finally(() => {
        catLoading = null;
      });
    return catLoading;
  }
  /** does Rocket League have paints for this item? (yes while its own list is not there) */
  const paintable = (id) => !cat || !cat.plain || !cat.plain.has(id);
  /** is this decal made for the body (or for every car)? Some cars share their decals (the Dominus and its twins). */
  const decalFor = (x, body) => !x.body || (body > 0 && (x.body === body || (!!x.bodies && x.bodies.includes(body))));
  // "(Alpha Reward) Gold Rush" sorts under G
  const sortKey = (name) => String(name || "").replace(/^\s*\([^)]*\)\s*/, "").replace(/^['"\s]+/, "");
  const letterOf = (s) => {
    const c = String(s).charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : "#";
  };
  const fold = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase();
  const itemName = (list, id) => {
    const it = cat && cat.byId[list] && cat.byId[list].get(id);
    return it ? String(it[1]) : "";
  };
  const slotOf = (key) => cat.slots.find((s) => s.key === key);
  const nameOf = (key, id) => (cat ? itemName((slotOf(key) || { list: key }).list, id) : "");

  const careerShown = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career && Array.isArray(s.career.teams));
  };

  // Decal pictures for the car, read from Rocket League's files by the main part (null: none for this one).
  // "yes": it shows on the car; "maybe": a package by its name is there, not read yet; "no": only in the game.
  const art = new Map();

  // 2D pictures of items: Rocket League's own garage pictures, read by the main part ("pictures"). They show in
  // the lists, on the part tiles and beside the car, so what the 3D car cannot show is still seen.
  // "list-id" -> data URL | null (none) | undefined (asked, not here yet)
  const pics = new Map();
  const picWant = new Map();
  let picTimer = 0;
  const picKey = (list, id) => list + "-" + id;
  function wantPic(list, id) {
    if (!(id > 0) || pics.has(picKey(list, id))) return;
    if (!picWant.has(list)) picWant.set(list, new Set());
    picWant.get(list).add(id);
    if (!picTimer) picTimer = setTimeout(flushPics, 40);
  }
  function flushPics() {
    picTimer = 0;
    for (const [list, set] of picWant) {
      const ids = [...set].slice(0, 60);
      for (const id of ids) {
        set.delete(id);
        pics.set(picKey(list, id), undefined);
      }
      if (!set.size) picWant.delete(list);
      ctx
        .invoke("pictures", { list, ids })
        .then((res) => {
          for (const id of ids) showPic(list, id, (res && res[id]) || null);
        })
        .catch(() => {
          for (const id of ids) showPic(list, id, null);
        });
    }
    if (picWant.size) picTimer = setTimeout(flushPics, 40);
  }
  /** elements waiting for a picture: "list-id" -> Set of elements */
  const picWaiting = new Map();
  function showPic(list, id, url) {
    const key = picKey(list, id);
    pics.set(key, url);
    const waiting = picWaiting.get(key);
    picWaiting.delete(key);
    for (const el of waiting || []) if (el.isConnected && el.getAttribute("data-pic") === key) applyPic(el, url);
    if (!els) return;
    if (list === "body") drawCaption(carNow().look);
    const pv = st.preview;
    if (pv && pv.kind === "item" && pv.id === id && slotOf(pv.slot) && slotOf(pv.slot).list === list) drawPicCard();
  }
  /** pictures arrived that were not there before (Rocket League read them itself): what had none asks again */
  function retryPics() {
    for (const [key, url] of [...pics]) if (url === null) pics.delete(key);
    document.querySelectorAll("[data-pic].nopic").forEach((el) => {
      const key = el.getAttribute("data-pic") || "";
      const cut = key.lastIndexOf("-");
      const id = Number(key.slice(cut + 1));
      if (cut <= 0 || !(id > 0) || pics.has(key)) return;
      el.classList.remove("nopic");
      if (!picWaiting.has(key)) picWaiting.set(key, new Set());
      picWaiting.get(key).add(el);
      wantPic(key.slice(0, cut), id);
    });
  }
  function applyPic(el, url) {
    if (url) {
      el.classList.add("pic");
      el.style.backgroundImage = `url("${url}")`;
      el.textContent = "";
    } else el.classList.add("nopic");
  }
  /** an element that gets the item's picture (now, or when it has been read) */
  /** @param {boolean} [finishes] the finishes' pictures too (the window draws a ball in the car's own colour) */
  function withPic(el, list, id, finishes) {
    if (!(id > 0) || (list === "finish" && !finishes)) return el;
    const key = picKey(list, id);
    el.setAttribute("data-pic", key);
    const url = pics.get(key);
    if (url) applyPic(el, url);
    else if (url === null) el.classList.add("nopic");
    else {
      if (!picWaiting.has(key)) picWaiting.set(key, new Set());
      picWaiting.get(key).add(el);
      wantPic(list, id);
    }
    return el;
  }
  function decalState(id) {
    if (!id || !cat) return "no";
    if (cat.art.has(id)) return "yes";
    return cat.maybe.has(id) ? "maybe" : "no";
  }
  function artFor(id) {
    if (decalState(id) === "no") return Promise.resolve(null);
    if (!art.has(id)) {
      const got = ctx
        .invoke("decalArt", { id })
        .catch((e) => {
          ctx.log.warn(`decal ${id}: ${e && e.message}`);
          return null;
        })
        .then((d) => {
          if (cat) {
            cat.maybe.delete(id);
            if (d) cat.art.add(id);
            else cat.art.delete(id);
          }
          markDecal(id);
          return d;
        });
      art.set(id, got);
    }
    return art.get(id);
  }
  /** a decal found out: its row in the list gets (or loses) the 3D mark */
  function markDecal(id) {
    if (!els || st.view !== "list" || st.slot !== "decal") return;
    const row = els.panel.querySelector(`[data-focus-key="cp/it/decal/${id}"]`);
    if (!row) return;
    const tag = row.querySelector(".cp-tag");
    if (cat.art.has(id) && !tag) row.insertBefore(h("span", { class: "cp-tag" }, "3D"), row.querySelector(".cp-check"));
    else if (!cat.art.has(id) && tag) tag.remove();
  }
  let clubArt = null;
  function clubDecal() {
    if (!clubArt) {
      const hub = window.hub;
      clubArt = hub && typeof hub.clubDecal === "function" ? Promise.resolve(hub.clubDecal()).then((r) => (r && r.decal) || null).catch(() => null) : Promise.resolve(null);
    }
    return clubArt;
  }

  /** the car of a preset on one side, as the stage wants it: { look, decal: Promise } */
  function carOf(preset, side, opts) {
    const o = opts || {};
    const kit = o.kit !== undefined ? o.kit : view && view.clubKit && view.club ? view.club : null;
    const look = LOOK.lookOf(preset, {
      side,
      items: o.items,
      own: o.own !== undefined ? o.own : view && view.own,
      clubKit: kit,
      useBody: o.useBody !== undefined ? o.useBody : view ? view.useBody !== false : true,
      drivenBody: o.drivenBody !== undefined ? o.drivenBody : view ? view.drivenBody || 0 : 0,
      name: nameOf,
      paints: cat && cat.paints,
    });
    // a decal not read yet waits a moment while you move through a list (each one is a read of a game file)
    const decal = kit ? clubDecal() : o.lazy && decalState(look.decalId) === "maybe" && !art.has(look.decalId) ? null : artFor(look.decalId);
    return { look, decal };
  }

  // the menu inside Rocket League has a garage of its own (core/plugins/ingame/ui/p-garage.js): the item list, the names
  // and the pictures come from here
  if (typeof RLC !== "undefined") /** @type {any} */ (RLC).carPresets = { LOOK, ORDER, catalogue: loadCatalogue, decalFor, paintable, slotLabel, paintName, paintHex, swatchName, itemName, presetName: (p) => presetName(p), withPic, fold, letterOf, sortKey };

  // ------------------------------------------------------------------ page state

  const st = {
    edit: 0, // the preset on screen
    team: "blue",
    view: "cats", // "cats" | "all" | "list" | "colors" | "pros" | "pro"
    slot: null,
    query: "",
    preview: null, // { kind: "item", slot, id, paint } | { kind: "paint", slot, paint } | { kind: "color", field, hex } | { kind: "look", preset, label }
    pros: null,
    pro: null,
    lastCat: null,
  };
  let els = null;
  /**
   * Rocket League itself (our BakkesMod plugin, main side in bm.js).
   * live: the user wants the look on the real car; state: the last answer of "bmState"
   */
  const rl = { live: false, state: null, timer: null, sendTimer: null, sent: "" };
  let saveTimer = null;
  let changeSeq = 0;
  let has3d = false;
  let detach = null;
  /** takes the live 3D car away from the stage (null: not on it, a body picture shows instead) */
  let stageOff = null;

  const data = () => view.data;
  const preset = () => data().presets[st.edit] || data().presets[0];

  function changed() {
    changeSeq++;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 450);
  }
  /** the preset you build is the one you drive: it stayed in the garage until somebody pressed "Activate" */
  function driveThis() {
    if (data().active === st.edit) return;
    data().active = st.edit;
    if (els) drawTop();
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!view) return Promise.resolve();
    const seq = changeSeq;
    return ctx
      .invoke("save", { active: data().active, presets: data().presets })
      .then((v) => {
        if (seq === changeSeq && v && v.data) view = v; // nothing changed meanwhile: take the checked data
      })
      .catch((e) => {
        ctx.log.warn("save failed: " + (e && e.message));
        ctx.ui.toast(t(L("Speichern hat nicht geklappt.", "Could not save.")), "error");
      });
  }

  // ------------------------------------------------------------------ the page

  ctx.ui.addStyle(PAGE_CSS);
  ctx.ui.addTab({
    id: TAB,
    section: "garage",
    title: L("Auto", "Car"),
    subtitle: L("Deine Auto-Presets. Das aktive fährst du in Karriere-Spielen, im Freeplay und in Drills.", "Your car presets. You drive the active one in career matches, free play and drills."),
    order: 10,
    visible: careerShown,
    render(el, api) {
      st.view = "cats";
      st.preview = null;
      els = null;
      el.append(h("div", { class: "cp-loading" }, t(L("Lade die Items des Spiels …", "Loading the game's items …"))));
      Promise.all([loadCatalogue(), ctx.invoke("state"), STAGE ? STAGE.available() : false])
        .then(([, v, ok]) => {
          if (!el.isConnected) return;
          el.textContent = "";
          if (!v || !v.career) {
            const none = L("Lade zuerst eine Karriere. Danach stehen hier deine Auto-Presets.", "Load a career first. Then your car presets are here.");
            el.append(typeof ctx.ui.empty === "function" ? ctx.ui.empty({ text: none, size: "inline" }) : h("div", { class: "rlc-empty inline" }, t(none)));
            return;
          }
          view = v;
          has3d = !!ok;
          // the garage opens on the car you drive: the active preset
          st.edit = Math.max(0, Math.min(data().active, data().presets.length - 1));
          build(el, api);
        })
        .catch((e) => {
          if (!el.isConnected) return;
          el.textContent = "";
          el.append(h("div", { class: "rlc-problem" }, t(L("Die Item-Liste des Spiels fehlt: ", "The game's item list is missing: ")) + (e && e.message)));
        });
      return () => {
        if (saveTimer) flush();
        if (detach) detach();
        detach = null;
        els = null;
        rlLeave();
        ctx.ui.setContextHints("car-presets", []);
      };
    },
  });

  function build(el, api) {
    // the presets are the switch in the core head's middle, their menu its one button on the right
    // (DESIGN.md §5); an old core without api.head keeps them in a row above the car
    const inHead = !!(api && typeof api.head === "function");
    els = {
      top: h("div", { class: "cp-top" }),
      more: h("div", { class: "cp-more-box" }),
      teams: h("div", { class: "cp-teams" }),
      car: h("div", { class: "cp-stage-car" }),
      caption: h("div", { class: "cp-caption" }),
      pic: h("div", { class: "cp-pic" }),
      body: h("div", { class: "cp-body" }),
      under: h("div", { class: "cp-under" }),
      sheet: h("div", { class: "cp-sheet" }),
      rl: h("div", { class: "cp-rl" }),
      warn: h("div", { class: "cp-warns" }),
      panel: h("section", { class: "cp-panel" }),
    };
    els.page = h(
        "div",
        { class: ["cp-page", !inHead && "with-top"] },
        inHead ? null : h("div", { class: "cp-top-row" }, els.top, els.more),
        h(
          "div",
          { class: "cp-main" },
          h("div", { class: "cp-left" }, h("div", { class: "cp-stage" }, els.car, els.body, els.teams, els.pic, els.caption), els.under, els.sheet, els.rl, els.warn),
          els.panel
        )
      );
    el.append(els.page);
    if (inHead) api.head({ center: els.top, action: els.more });
    const unfit = fitPage();
    detach = () => {
      if (stageOff) stageOff();
      stageOff = null;
      unfit();
    };
    if (!has3d) drawFlat();
    drawAll();
    rlWatch();
    // start on the parts, not on the chips above
    requestAnimationFrame(() => {
      const first = els && els.panel.querySelector(".cp-cat");
      if (first) first.focus({ preventScroll: true });
    });
  }

  /**
   * The page is exactly as high as the window leaves it: nothing scrolls but a long item list in the panel.
   * Returns the cleanup.
   */
  function fitPage() {
    const page = els.page;
    let box = page.parentElement;
    while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!box) return () => {};
    const fit = () => {
      if (!page.isConnected) return;
      const top = page.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      const pad = parseFloat(getComputedStyle(box).paddingBottom) || 0;
      page.style.height = Math.max(360, Math.floor(box.clientHeight - top - pad)) + "px";
      if (box.scrollTop && box.scrollHeight <= box.clientHeight + 1) box.scrollTop = 0;
    };
    fit();
    requestAnimationFrame(fit);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    if (ro) ro.observe(box);
    window.addEventListener("resize", fit);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }

  function drawAll() {
    if (!els) return;
    drawTop();
    drawTeams();
    drawUnder();
    drawPanel();
    updateCar();
  }

  /** replace a container's content and keep the selection on the same control */
  function swap(container, nodes) {
    const root = container.getRootNode();
    const active = root && root.activeElement;
    const key = active && container.contains(active) ? active.getAttribute("data-focus-key") : null;
    container.textContent = "";
    for (const n of [].concat(nodes)) if (n) container.append(n);
    if (key) {
      const again = [...container.querySelectorAll("[data-focus-key]")].find((x) => x.getAttribute("data-focus-key") === key);
      if (again) again.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- top: the presets

  function drawTop() {
    const d = data();
    const full = d.presets.length >= cat.max;
    // the presets: the core's switch (.rlc-pills), the active one with its gold dot; + next to it
    const chips = d.presets.map((p, i) =>
      h(
        "button",
        {
          class: ["rlc-pill", "cp-chip", i === st.edit && "active"],
          role: "tab",
          "aria-selected": String(i === st.edit),
          "data-focus-key": "cp/p/" + i,
          title: (i === d.active ? t(L("Aktives Preset", "Active preset")) + "\n" : "") + presetSummary(p),
          onclick: () => {
            if (st.edit === i) return;
            st.edit = i;
            st.view = st.view === "pros" || st.view === "pro" ? st.view : "cats";
            st.preview = null;
            drawAll();
          },
        },
        i === d.active ? h("i", { class: "cp-live" }) : null,
        h("span", null, presetName(p))
      )
    );
    swap(els.top, [
      h("div", { class: "rlc-pills cp-chips", role: "tablist" }, chips),
      h(
        "button",
        {
          class: "cp-round",
          "data-focus-key": "cp/new",
          disabled: full,
          title: full ? t(L("Höchstens 8 Presets.", "At most 8 presets.")) : t(L("Neues Preset", "New preset")),
          "aria-label": t(L("Neues Preset", "New preset")),
          onclick: addPreset,
        },
        "+"
      ),
    ]);
    swap(
      els.more,
      h("button", { class: "rlc-btn secondary big cp-more", "data-focus-key": "cp/more", onclick: openMenu }, icon("menu", 18), t(L("Preset", "Preset")))
    );
  }

  function addPreset() {
    const d = data();
    if (d.presets.length >= cat.max) return;
    d.presets.push({ name: t(L("Auto {n}", "Car {n}"), { n: d.presets.length + 1 }), items: {}, orange: null, colors: null });
    st.edit = d.presets.length - 1;
    d.active = st.edit;
    st.view = "cats";
    st.preview = null;
    changed();
    drawAll();
  }

  /** the name a preset shows: the automatic "Auto 3" / "Car 3" follows the language, a name you gave stays as it is */
  function presetName(p) {
    const name = (p && p.name) || "";
    const m = /^(?:Auto|Car) (\d+)$/.exec(name);
    return m ? t(L("Auto {n}", "Car {n}"), { n: m[1] }) : name;
  }

  async function openMenu() {
    const d = data();
    const full = d.presets.length >= cat.max;
    const options = [
      { label: L("Umbenennen", "Rename"), value: "rename" },
      !full ? { label: L("Duplizieren", "Duplicate"), hint: L("Eine Kopie zum Ausprobieren", "A copy to try things"), value: "copy" } : null,
      { label: L("Look eines Pros übernehmen", "Take a pro's look"), hint: L("Echte Designs der Profis aus den Daten des Spiels", "Real designs of the pros from the game's data"), value: "pro" },
      { label: L("Code einfügen", "Paste a code"), hint: L("Ein Design-Code aus BakkesMod, von Freunden oder einer Design-Seite", "A design code from BakkesMod, friends or a design site"), value: "code" },
      { label: L("Designs auf Modify ansehen", "Browse designs on Modify"), hint: L("Öffnet modifyapp.com im Browser: «Copy code» und hier einfügen", "Opens modifyapp.com in your browser: \"Copy code\" and paste it here"), value: "designs" },
      d.presets.length > 1 ? { label: L("Löschen", "Delete"), value: "delete", kind: "danger" } : null,
    ].filter(Boolean);
    const pick = await ctx.ui.choice({ kicker: L("Preset", "Preset"), title: presetName(preset()), options });
    if (!els) return;
    if (pick === "rename") rename();
    else if (pick === "copy") duplicate();
    else if (pick === "pro") openPros();
    else if (pick === "code") pasteCode();
    else if (pick === "designs") ctx.invoke("openDesigns").catch(() => null);
    else if (pick === "delete") remove();
  }

  /** a preset from a code: a new car (or in place of this one when the garage is full) */
  function pasteCode() {
    let input;
    const go = async () => {
      const d = data();
      const full = d.presets.length >= cat.max;
      if (saveTimer) await flush();
      const r = await ctx.invoke("importCode", { code: input ? input.value : "", replace: full ? st.edit : null }).catch(() => null);
      if (!r || !r.ok) {
        ctx.ui.toast(t(r && r.error === "full" ? L("Alle Plätze belegt.", "All slots are taken.") : L("Das ist kein gültiger Code.", "That is not a valid code.")), "error");
        return false;
      }
      view = { ...view, ...r };
      st.edit = r.index;
      st.view = "cats";
      st.preview = null;
      ctx.ui.toast(t(L("Design übernommen.", "Design taken over.")), "ok");
      if (els) drawAll();
      return true;
    };
    ctx.ui.overlay({
      kind: "popup",
      kicker: L("Preset", "Preset"),
      title: L("Code einfügen", "Paste a code"),
      text: L("Ein Code wie aus BakkesMods Auto-Designer («Copy code» auf modifyapp.com). Teile, die das Spiel nicht kennt, bleiben bei deinem eigenen Auto.", "A code like from BakkesMod's car designer (\"Copy code\" on modifyapp.com). Parts the game does not know stay as your own car has them."),
      render(body, handle) {
        input = h("input", { class: "rlc-input", placeholder: "hAZKC1wAHESq…", spellcheck: "false", onkeydown: async (e) => { if (e.key === "Enter" && (await go())) handle.close(true); } });
        body.append(input);
        setTimeout(() => input.focus(), 50);
      },
      buttons: [
        { label: L("Abbrechen", "Cancel"), value: false },
        { label: L("Übernehmen", "Take over"), kind: "gold", onClick: () => go() },
      ],
    });
  }

  function rename() {
    const p = preset();
    let input;
    const save = () => {
      const name = input.value.replace(/\s+/g, " ").trim().slice(0, 32);
      if (name && name !== p.name) {
        p.name = name;
        changed();
        if (els) {
          drawTop();
          drawUnder();
        }
      }
    };
    const o = ctx.ui.overlay({
      kind: "popup",
      title: L("Preset umbenennen", "Rename preset"),
      render(body, handle) {
        input = h("input", {
          class: "rlc-input cp-name-input",
          maxlength: 32,
          value: presetName(p),
          onkeydown: (e) => {
            if (e.key === "Enter") {
              save();
              handle.close(true);
            }
          },
        });
        body.append(input);
        setTimeout(() => input.isConnected && input.focus(), 60);
      },
      buttons: [
        { label: L("Abbrechen", "Cancel"), value: false },
        { label: L("Speichern", "Save"), kind: "gold", onClick: () => save() },
      ],
    });
    return o;
  }

  function duplicate() {
    const d = data();
    if (d.presets.length >= cat.max) return;
    const copy = JSON.parse(JSON.stringify(preset()));
    copy.name = (copy.name + " 2").slice(0, 32);
    d.presets.splice(st.edit + 1, 0, copy);
    st.edit++;
    d.active = st.edit;
    changed();
    drawAll();
    ctx.ui.toast(t(L("Kopie erstellt: {name}", "Copy made: {name}"), { name: copy.name }));
  }

  async function remove() {
    const d = data();
    if (d.presets.length < 2) return;
    const name = presetName(preset());
    const ok = await ctx.ui.choice({
      kicker: L("Preset löschen", "Delete preset"),
      title: name,
      text: L("Das Preset ist danach weg.", "The preset is gone afterwards."),
      options: [
        { label: L("Löschen", "Delete"), value: true, kind: "danger" },
        { label: L("Behalten", "Keep it"), value: false },
      ],
    });
    if (!ok || !els) return;
    d.presets.splice(st.edit, 1);
    if (d.active === st.edit) d.active = 0;
    else if (d.active > st.edit) d.active--;
    st.edit = Math.max(0, st.edit - 1);
    st.view = "cats";
    st.preview = null;
    changed();
    drawAll();
  }

  function activate() {
    const name = presetName(preset());
    data().active = st.edit;
    changeSeq++;
    drawTop();
    drawUnder();
    // the whole set is stored at once, changes still waiting included
    flush().then(() => {
      ctx.ui.toast(t(L("Aktiv: {name}. Ab dem nächsten Spiel.", "Active: {name}. From the next game on."), { name }));
      if (els) {
        drawTop();
        drawUnder();
      }
    });
  }

  function setSetting(key, value) {
    return ctx
      .invoke("setting", { key, value })
      .then((v) => {
        view = { ...v, data: view.data };
        clubArt = null;
        if (els) drawAll();
      })
      .catch(() => ctx.ui.toast(t(L("Speichern hat nicht geklappt.", "Could not save.")), "error"));
  }

  // ---------------------------------------------------------------- left: the car

  function drawTeams() {
    const dot = (side) => carOf(preset(), side).look.primary;
    swap(
      els.teams,
      ["blue", "orange"].map((side) =>
        h(
          "button",
          {
            class: ["cp-team", st.team === side && "active"],
            "data-focus-key": "cp/team/" + side,
            onclick: () => setTeam(side),
          },
          h("i", { style: { background: dot(side) } }),
          side === "blue" ? t(L("Blaues Team", "Blue team")) : t(L("Oranges Team", "Orange team"))
        )
      )
    );
  }

  function setTeam(side) {
    if (st.team === side) return;
    st.team = side;
    st.preview = null;
    drawTeams();
    drawPanel();
    updateCar();
  }

  /** the look on the car now: the preset on the team on screen, with what is being looked at on top */
  function carNow() {
    const { p, side, items } = lookNow();
    return carOf(p, side, { items, lazy: true });
  }
  /** { p, side, items }: the preset (colours looked at included), the team, its items (the part looked at included) */
  function lookNow() {
    const pv = st.preview;
    let p = pv && pv.kind === "look" ? pv.preset : preset();
    let side = st.team;
    if (pv && pv.kind === "color" && pv.field !== "accent") side = pv.field;
    const items = LOOK.sideItems(p, side);
    if (pv && pv.kind === "item") {
      const slot = slotOf(pv.slot);
      if (pv.id === "same") {
        const b = LOOK.sideItems(p, "blue")[pv.slot];
        if (b) items[pv.slot] = b;
        else delete items[pv.slot];
      } else if (!pv.id) delete items[pv.slot];
      else {
        const old = items[pv.slot];
        items[pv.slot] = { id: pv.id, paint: slot && slot.paint ? (old && old.id === pv.id ? old.paint : old ? old.paint : 0) : 0 };
      }
    }
    if (pv && pv.kind === "paint" && items[pv.slot]) items[pv.slot] = { ...items[pv.slot], paint: pv.paint };
    if (pv && pv.kind === "color") {
      const c = { ...(p.colors || {}) };
      if (pv.hex) c[pv.field] = pv.hex;
      else delete c[pv.field];
      p = { ...p, colors: c };
    }
    return { p, side, items };
  }

  let carSeq = 0;
  function updateCar() {
    if (!els) return;
    rlSend();
    const { look, decal } = carNow();
    drawSheet();
    const model = showBody(look);
    drawCaption(look);
    if (!model) return;
    if (!has3d) {
      drawFlat(look);
      return;
    }
    const seq = ++carSeq;
    // the colours at once; a decal picture when it has arrived
    STAGE.look(look, null);
    const show = (p) =>
      p.then((d) => {
        if (seq !== carSeq || !els) return;
        if (d) STAGE.look(look, d);
        drawCaption(look);
      });
    if (decal) show(decal);
    else
      setTimeout(() => {
        if (seq === carSeq && els) show(artFor(look.decalId));
      }, 280);
  }

  /**
   * The body on the stage: the 3D model when it is the Octane's shape, else Rocket League's own picture of the
   * body (read from the player's game), else a placeholder in the car's colours. Returns true when the model shows.
   */
  function showBody(look) {
    const fits = LOOK.modelFits(look.bodyId);
    els.car.classList.toggle("away", !fits);
    if (has3d && fits && !stageOff) stageOff = STAGE.attach(els.car);
    else if (!fits && stageOff) {
      stageOff();
      stageOff = null;
    }
    els.body.classList.toggle("on", !fits);
    if (fits) {
      if (els.body.firstChild) swap(els.body, []);
      els.body.removeAttribute("data-shown");
      return true;
    }
    const key = [look.bodyId, look.primary, look.secondary].join("|");
    if (els.body.getAttribute("data-shown") === key) return false;
    els.body.setAttribute("data-shown", key);
    swap(els.body, [bodyPicture(look, "cp-body-img"), h("div", { class: "cp-body-name" }, look.bodyName || slotLabel("body"))]);
    return false;
  }

  /** a body that is not the Octane: its picture from Rocket League, a placeholder in the car's colours until then */
  function bodyPicture(look, cls) {
    const el = h("div", { class: ["cp-bodypic", cls] });
    el.innerHTML = silhouette(look.primary, look.secondary);
    return withPic(el, "body", look.bodyId);
  }

  /** our own plain car drawing (side view), in two colours: the placeholder for a body without a picture */
  function silhouette(primary, secondary) {
    const c1 = /^#[0-9a-f]{6}$/i.test(primary || "") ? primary : LOOK.TEAM_DEFAULT.blue;
    const c2 = /^#[0-9a-f]{6}$/i.test(secondary || "") ? secondary : LOOK.ACCENT_DEFAULT;
    return (
      '<svg class="cp-sil" viewBox="0 0 240 112" aria-hidden="true">' +
      '<ellipse cx="125" cy="100" rx="108" ry="7" fill="rgba(0,0,0,.35)"/>' +
      `<path fill="${c1}" d="M16 76c0-12 8-19 22-21l40-5 26-21c6-5 14-7 24-7h36c10 0 18 4 24 10l17 17 18 6c8 3 11 8 11 16v9H16z"/>` +
      `<path fill="${c2}" d="M22 74h205v6H22z" opacity=".9"/>` +
      '<path fill="#0c0f14" d="M108 33c4-4 10-6 18-6h34c7 0 12 2 16 6l13 15H92z"/>' +
      '<g fill="#15181d" stroke="#3b4049" stroke-width="6"><circle cx="64" cy="84" r="16"/><circle cx="190" cy="84" r="16"/></g>' +
      "</svg>"
    );
  }

  /** without 3D: the game's own little car drawing, in the colours */
  function drawFlat(look) {
    const draw = ctx.game.get("carSvgHtml");
    const l = look || carNow().look;
    els.car.classList.add("flat");
    if (typeof draw === "function") {
      try {
        els.car.innerHTML = draw({ colors: [l.primary, l.secondary] });
        return;
      } catch (e) {
        /* below */
      }
    }
    els.car.textContent = "";
    els.car.append(h("div", { class: "cp-flat" }, h("i", { style: { background: l.primary } }), h("i", { style: { background: l.secondary } })));
  }

  /** what you are looking at, or what the preview cannot show */
  function drawCaption(look) {
    const pv = st.preview;
    let text = null;
    if (pv && pv.kind === "item") {
      const slot = slotOf(pv.slot);
      const name = pv.id === "same" ? t(L("Wie im blauen Team", "Same as blue team")) : pv.id ? itemName(slot.list, pv.id) : ownLabel(pv.slot);
      text = [h("b", null, slotLabel(pv.slot) + ": " + name), hiddenNote(pv.slot, pv.id)];
    } else if (pv && pv.kind === "paint") {
      text = [h("b", null, slotLabel(pv.slot) + ": " + paintName(pv.paint)), pv.slot === "wheels" ? null : hiddenNote(pv.slot, 1)];
    } else if (pv && pv.kind === "color") {
      text = [h("b", null, (pv.field === "accent" ? t(L("Akzentfarbe", "Accent colour")) : t(L("Hauptfarbe", "Primary colour"))) + ": " + (pv.hex ? swatchName(pv.hex) : t(L("deine eigene", "your own"))))];
    } else if (pv && pv.kind === "look") {
      text = [h("b", null, pv.label)];
    } else if (!LOOK.modelFits(look.bodyId)) {
      const url = pics.get(picKey("body", look.bodyId));
      const note =
        url === null
          ? L(" · kein Bild gefunden: ein Platzhalter in deinen Farben", " · no picture found: a placeholder in your colours")
          : url
            ? L(" · das Bild aus deinem Rocket League, die Teile darunter", " · the picture from your Rocket League, the parts below")
            : L(" · das Bild wird gelesen …", " · reading its picture …");
      text = [h("b", null, look.bodyName || slotLabel("body")), t(note)];
    } else if (look.decalId && decalState(look.decalId) === "no") {
      text = [h("b", null, slotLabel("decal") + ": " + (itemName("decal", look.decalId) || "#" + look.decalId)), t(L(" – nur im Spiel sichtbar", " – only visible in game"))];
    } else if (view.clubKit && view.club) {
      text = [h("b", null, t(L("Vereinsfarben", "Club colours"))), " · " + view.club.name];
    }
    els.caption.classList.toggle("on", !!text);
    swap(els.caption, text || []);
    drawPicCard();
  }

  /** beside the car: the game's own picture of the part looked at (what the 3D car shows is left to it) */
  function drawPicCard() {
    if (!els || !els.pic) return;
    const pv = st.preview;
    let show = null;
    if (pv && pv.kind === "item" && pv.id > 0 && pv.slot !== "finish" && pv.slot !== "accent" && pv.slot !== "body") {
      const slot = slotOf(pv.slot);
      const shownIn3d = pv.slot === "decal" && decalState(pv.id) === "yes";
      if (slot && !shownIn3d) show = { list: slot.list, id: pv.id, slot: pv.slot };
    }
    const url = show ? pics.get(picKey(show.list, show.id)) : null;
    if (show && url === undefined && !pics.has(picKey(show.list, show.id))) wantPic(show.list, show.id);
    if (!show || !url) {
      els.pic.classList.remove("on");
      els.pic.textContent = "";
      return;
    }
    els.pic.classList.add("on");
    swap(els.pic, [
      h("div", { class: "cp-pic-img", style: { backgroundImage: `url("${url}")` } }),
      h("div", { class: "cp-pic-k" }, slotLabel(show.slot)),
      h("div", { class: "cp-pic-n" }, itemName(show.list, show.id)),
    ]);
  }

  /** "· only visible in game" for what the 3D car cannot show */
  function hiddenNote(slot, id) {
    if (!id || id === "same") return null;
    if (slot === "finish" || slot === "accent") return null;
    if (slot === "body") return LOOK.modelFits(id) ? null : t(L(" · mit dem Bild aus Rocket League", " · with its picture from Rocket League"));
    if (slot === "decal") {
      const s = decalState(id);
      if (s === "yes") return null;
      if (s === "maybe") return t(L(" · wird gesucht …", " · looking for it …"));
    }
    if (slot === "wheels") return t(L(" · die Farbe siehst du an den Felgen", " · its paint shows on the rims"));
    return t(L(" · nur im Spiel sichtbar", " · only visible in game"));
  }

  function drawUnder() {
    const d = data();
    const p = preset();
    const isActive = d.active === st.edit;
    const sum = presetCount(p);
    swap(els.under, [
      h("div", { class: "cp-under-text" }, h("div", { class: "cp-name" }, presetName(p)), h("div", { class: "cp-sum" }, sum)),
      h(
        "div",
        { class: "cp-act" },
        isActive
          ? h("span", { class: "cp-on" }, h("i", { class: "cp-live" }), t(L("Aktiv", "Active")))
          : h("button", { class: "rlc-btn gold", "data-focus-key": "cp/activate", onclick: activate }, icon("check", 16), t(L("Aktivieren", "Activate")))
      ),
    ]);
    const warns = [];
    if (!view.wear)
      warns.push(
        h(
          "div",
          { class: "cp-warn" },
          t(L("Presets sind in deinen Karriere-Spielen ausgeschaltet.", "Presets are switched off in your career matches.")),
          h("button", { class: "rlc-btn small", "data-focus-key": "cp/wear", onclick: () => setSetting("wear", true) }, t(L("Einschalten", "Switch on")))
        )
      );
    else if (view.lockerReady) warns.push(h("div", { class: "cp-warn" }, t(L("Das Spiel trägt gerade seinen eigenen Locker: diese Presets ruhen.", "The game wears its own Locker now: these presets rest."))));
    else if (!view.ready)
      warns.push(h("div", { class: "cp-warn" }, t(L("BakkesMod wurde nicht gefunden: die Presets werden erst getragen, wenn das Spiel es eingerichtet hat.", "BakkesMod was not found: presets are worn once the game has set it up."))));
    swap(els.warn, warns);
    ctx.ui.setContextHints(
      "car-presets",
      [
        isActive ? null : { action: "aux", key: "A", label: L("Aktivieren", "Activate"), run: () => els && activate() },
        { action: "aux2", key: "T", label: L("Team wechseln", "Switch team"), run: () => els && setTeam(st.team === "blue" ? "orange" : "blue") },
      ].filter(Boolean)
    );
  }

  // ---------------------------------------------------------------- the garage sheet: every part, at a glance

  /** small line glyphs for parts without a picture (24 x 24, our own drawings) */
  const GLYPH = {
    body: "M3.5 15.5v-2.8l2.2-4.4a2 2 0 0 1 1.8-1.1h7.3a2 2 0 0 1 1.6.8l2.6 3.4 1.8.7a1 1 0 0 1 .7 1v2.4h-2M3.5 15.5h1.8M9.5 15.5h5M7.5 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM16.5 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
    decal: "M4.5 5.5h15v13h-15zM4.5 15l4.5-4 3.5 3 2.5-2 4.5 3.5M15 9.5h.01",
    wheels: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 4v5M12 15v5M4 12h5M15 12h5",
    boost: "M12 3.5c1.2 3.2 5 5.2 5 10a5 5 0 0 1-10 0c0-2.6 1.4-3.8 2-6.2 1 1.1 1.8 2.1 2.6 3 .4-2.3.4-4.4.4-6.8Z",
    antenna: "M12 20.5V10M12 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 20.5h8",
    topper: "M4 17.5h16M7 17.5v-7a5 5 0 0 1 10 0v7",
    finish: "M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5Z",
    accent: "M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5ZM9 14a3 3 0 0 0 3 3",
    engine: "M4 9.5h4l5-4v13l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11",
    trail: "M3 17c4 0 5-10 9-10s5 10 9 10M3 13c3 0 4-3 6-4",
    goal: "M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8",
    anthem: "M9 18a2.5 2.5 0 1 1-2.5-2.5H9V5l10-2v12.5a2.5 2.5 0 1 1-2.5-2.5H19",
  };
  /** a part's picture box: Rocket League's picture when there is one, else the part's glyph (a clean placeholder) */
  function partPic(key, id, cls, paint) {
    const el = h("i", { class: ["cp-pp", cls] });
    const d = GLYPH[key] || GLYPH.decal;
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
    if (paint) el.style.setProperty("--cp-paint", paint);
    const slot = slotOf(key);
    return id > 0 && slot ? withPic(el, slot.list, id) : el;
  }

  /** "Titanium White", the paint dot and name of an item, or null when unpainted */
  function paintBit(key, paint) {
    const slot = slotOf(key);
    if (!slot || !slot.paint || !paint) return null;
    return h("span", { class: "cp-paint" }, h("i", { class: "cp-dot", style: { background: paintHex(paint) || "#888" } }), paintName(paint));
  }

  /** where a part comes from, when not from the preset */
  function fromLabel(w) {
    if (w.from === "own") return t(L("dein eigenes", "your own"));
    if (w.from === "garage") return t(L("dein Garage-Auto", "your garage car"));
    if (w.from === "off") return t(L("Karosserie in den Einstellungen aus", "body switched off in the settings"));
    if (w.from === "kit") return view && view.club ? view.club.name : t(L("Verein", "Club"));
    if (w.from === "none") return t(L("Standard von Rocket League", "Rocket League's default"));
    return "";
  }

  /** the small line under a part's name: paint, where it comes from, the other team */
  function metaLine(bits) {
    const shown = bits.filter(Boolean);
    return shown.length ? h("span", { class: "cp-tile-m" }, shown) : null;
  }

  function partName(key, id) {
    const slot = slotOf(key);
    return id > 0 ? (slot && itemName(slot.list, id)) || "#" + id : "";
  }

  /** the part's line for the other team, when the preset gives it something else there */
  function diffLine(diff, other) {
    if (!diff) return null;
    const it = diff[other];
    const name = it && it.id ? partName(diff.key, it.id) : t(L("dein eigenes", "your own"));
    return h("span", { class: ["cp-diff", other] }, h("i", null), (other === "orange" ? t(L("Orange", "Orange")) : t(L("Blau", "Blue"))) + ": " + name);
  }

  /** the sheet under the car: what the car on screen wears in a match, slot by slot, and its colours */
  function drawSheet() {
    if (!els || !els.sheet) return;
    const { p, side, items } = lookNow();
    const kit = view.clubKit && view.club ? view.club : null;
    const keys = ORDER.filter((k) => slotOf(k));
    const worn = LOOK.wornItems(p, { side, items, own: view.own, clubKit: kit, useBody: view.useBody !== false, drivenBody: view.drivenBody || 0, keys });
    const diffs = new Map(LOOK.teamDiffs(p).map((d) => [d.key, d]));
    const other = side === "blue" ? "orange" : "blue";
    const shown = carOf(p, side, { items }).look;
    const finishColour = { finish: shown.primary, accent: shown.secondary };
    const tiles = worn.map((w) => {
      const name = w.id ? partName(w.key, w.id) : w.from === "kit" ? t(L("Vereins-Aufkleber", "Club decal")) : t(L("Standard", "Default"));
      // "Default" says it all for a slot nothing sets
      const from = w.from === "preset" || w.from === "none" ? null : h("span", { class: "cp-from" }, fromLabel(w));
      return h(
        "button",
        { class: ["cp-tile", w.from !== "preset" && "dim"], "data-focus-key": "cp/sh/" + w.key, title: slotLabel(w.key) + ": " + name, onclick: () => openList(w.key) },
        partPic(w.key, w.from === "kit" ? 0 : w.id, w.key === "finish" || w.key === "accent" ? "ball" : null, w.key === "finish" || w.key === "accent" ? finishColour[w.key] : null),
        h(
          "span",
          { class: "cp-tile-t" },
          h("small", null, slotLabel(w.key)),
          h("b", null, name),
          metaLine([paintBit(w.key, w.paint), from, diffLine(diffs.get(w.key), other)])
        )
      );
    });
    const cs = LOOK.colourSheet(p, { own: view.own, clubKit: kit });
    const colour = (field, label) => {
      const c = cs[field];
      const from = c.from === "kit" ? (view.club ? view.club.name : t(L("Verein", "Club"))) : c.from === "own" ? t(L("deine eigene", "your own")) : c.from === "default" ? t(L("Standard von Rocket League", "Rocket League's default")) : null;
      return h(
        "button",
        { class: ["cp-tile", "cp-tile-col", c.from !== "preset" && "dim"], "data-focus-key": "cp/sh/col/" + field, onclick: () => openColours() },
        h("i", { class: "cp-pp cp-col", style: { background: c.hex } }),
        h("span", { class: "cp-tile-t" }, h("small", null, label), h("b", null, swatchName(c.hex)), metaLine([from ? h("span", { class: "cp-from" }, from) : null]))
      );
    };
    tiles.push(
      colour("blue", t(L("Hauptfarbe Blau", "Primary blue"))),
      colour("orange", t(L("Hauptfarbe Orange", "Primary orange"))),
      colour("accent", t(L("Akzentfarbe", "Accent colour")))
    );
    const isActive = data().active === st.edit;
    const title = isActive ? t(L("So fährst du im Spiel", "What you drive in a match")) : t(L("So fährt dieses Preset im Spiel", "How this preset drives in a match"));
    const team = side === "orange" ? t(L("Oranges Team", "Orange team")) : t(L("Blaues Team", "Blue team"));
    swap(els.sheet, [h("div", { class: "cp-sheet-h" }, h("b", null, title), h("span", null, team)), h("div", { class: "cp-tiles" }, tiles)]);
  }

  /** "6 parts set · 2 differences for orange", the line under the preset's name */
  function presetCount(p) {
    const n = Object.keys((p && p.items) || {}).length;
    const diffs = LOOK.teamDiffs(p).length;
    const bits = [];
    bits.push(n === 0 ? t(L("Noch alles wie in Rocket League", "Everything still as in Rocket League")) : n === 1 ? t(L("1 Teil gesetzt", "1 part set")) : t(L("{n} Teile gesetzt", "{n} parts set"), { n }));
    if (diffs) bits.push(diffs === 1 ? t(L("1 Unterschied fürs orange Team", "1 difference for the orange team")) : t(L("{n} Unterschiede fürs orange Team", "{n} differences for the orange team"), { n: diffs }));
    if (p && p.colors) bits.push(t(L("eigene Farben", "own colours")));
    return bits.join("  ·  ");
  }

  /** a preset as text, one line per setting (the chip's tooltip) */
  function presetSummary(p) {
    const lines = [];
    for (const key of ORDER) {
      const it = p && p.items && p.items[key];
      if (!it || !it.id || !slotOf(key)) continue;
      lines.push(slotLabel(key) + ": " + partName(key, it.id) + (slotOf(key).paint && it.paint ? " (" + paintName(it.paint) + ")" : ""));
    }
    for (const d of LOOK.teamDiffs(p)) lines.push(t(L("Orange", "Orange")) + " · " + slotLabel(d.key) + ": " + (d.orange && d.orange.id ? partName(d.key, d.orange.id) : t(L("dein eigenes", "your own"))));
    const c = (p && p.colors) || {};
    for (const [field, label] of [["blue", L("Hauptfarbe Blau", "Primary blue")], ["orange", L("Hauptfarbe Orange", "Primary orange")], ["accent", L("Akzentfarbe", "Accent colour")]]) {
      if (c[field]) lines.push(t(label) + ": " + swatchName(c[field]));
    }
    return lines.length ? lines.join("\n") : t(L("Noch alles wie in Rocket League", "Everything still as in Rocket League"));
  }

  // ---------------------------------------------------------------- the panel's tabs: the parts, all presets

  function panelTabs(meta) {
    const tab = (id, label) =>
      h(
        "button",
        {
          class: ["rlc-pill", "cp-ptab", st.view === id && "active"],
          role: "tab",
          "aria-selected": String(st.view === id),
          "data-focus-key": "cp/ptab/" + id,
          onclick: () => {
            if (st.view === id) return;
            st.view = id;
            st.preview = null;
            drawPanel();
            updateCar();
          },
        },
        label
      );
    return h(
      "div",
      { class: "cp-phead cp-ptabs" },
      h("div", { class: "rlc-pills", role: "tablist" }, tab("cats", t(L("Teile", "Parts"))), tab("all", t(L("Alle Presets ({n})", "All presets ({n})"), { n: data().presets.length }))),
      meta ? h("span", { class: "meta" }, meta) : null
    );
  }

  /** every preset with every setting: the items with picture and paint, the orange changes, the colours */
  function drawOverview() {
    const d = data();
    const cards = d.presets.map((p, i) => {
      const cells = ORDER.filter((k) => slotOf(k)).map((key) => {
        const it = p.items[key];
        const set = !!(it && it.id);
        return h(
          "div",
          { class: ["cp-ov-cell", !set && "dim"] },
          partPic(key, set ? it.id : 0, "small"),
          h("span", null, h("small", null, slotLabel(key)), h("b", null, set ? partName(key, it.id) : key === "body" ? t(L("Garage-Auto", "Garage car")) : t(L("Eigenes", "Own"))), set ? paintBit(key, it.paint) : null)
        );
      });
      const diffs = LOOK.teamDiffs(p);
      const c = p.colors || {};
      const col = (field, label) =>
        h(
          "span",
          { class: ["cp-ov-col", !c[field] && "dim"] },
          h("i", { class: "cp-dot", style: c[field] ? { background: c[field] } : null }),
          h("small", null, t(label)),
          c[field] ? swatchName(c[field]) : t(L("eigene", "own"))
        );
      const show = () => setPreview({ kind: "look", preset: p, label: presetName(p) });
      return h(
        "button",
        {
          class: ["cp-ov-card", i === st.edit && "editing", i === d.active && "live"],
          "data-focus-key": "cp/ov/" + i,
          onfocus: show,
          onmouseenter: show,
          onclick: () => {
            st.edit = i;
            st.view = "cats";
            st.preview = null;
            drawAll();
          },
        },
        h(
          "div",
          { class: "cp-ov-h" },
          h("b", null, presetName(p)),
          i === d.active ? h("span", { class: "cp-ov-on" }, h("i", { class: "cp-live" }), t(L("Aktiv", "Active"))) : null,
          i === st.edit ? h("span", { class: "cp-ov-ed" }, t(L("Im Editor", "In the editor"))) : null
        ),
        h("div", { class: "cp-ov-grid" }, cells),
        diffs.length
          ? h(
              "div",
              { class: "cp-ov-diff" },
              h("small", null, t(L("Oranges Team", "Orange team"))),
              diffs.map((x) => h("span", null, slotLabel(x.key) + ": " + (x.orange && x.orange.id ? partName(x.key, x.orange.id) : t(L("dein eigenes", "your own"))) + (x.orange && x.orange.paint && slotOf(x.key) && slotOf(x.key).paint ? " (" + paintName(x.orange.paint) + ")" : "")))
            )
          : null,
        h(
          "div",
          { class: "cp-ov-cols" },
          col("blue", L("Blau", "Blue")),
          col("orange", L("Orange", "Orange")),
          col("accent", L("Akzent", "Accent"))
        )
      );
    });
    swap(els.panel, [panelTabs(t(L("Wähle eins zum Bearbeiten", "Pick one to edit"))), h("div", { class: "cp-scroll cp-ov", onmouseleave: () => clearPreview() }, cards)]);
  }

  // ---------------------------------------------------------------- Rocket League: live and the editor in the game

  /** what the hub's editor shows now, as one preset for one team (what is looked at included) */
  function rlLook() {
    const { p, side, items } = lookNow();
    // the side's items already resolved (orange differences, the part looked at): one team, no orange overrides
    return { preset: { name: p.name, items, orange: null, colors: p.colors || {} }, team: side };
  }

  /** the look to Rocket League, a moment after the last change (moving over many parts sends only the last) */
  function rlSend() {
    if (!rl.live || !rl.state || !rl.state.alive) return;
    clearTimeout(rl.sendTimer);
    rl.sendTimer = setTimeout(() => {
      if (!rl.live || !els) return;
      let look;
      try {
        look = rlLook();
      } catch (e) {
        return;
      }
      const key = JSON.stringify(look);
      if (key === rl.sent) return;
      rl.sent = key;
      ctx.invoke("live", look).catch(() => {});
    }, 140);
  }

  function rlRefresh() {
    return ctx
      .invoke("bmState")
      .then((s) => {
        const was = JSON.stringify(rl.state);
        rl.state = s;
        if (rl.live && s && s.alive && !(s.live && s.live.on)) rl.sent = ""; // stopped there (left freeplay ...): send again
        if (els && JSON.stringify(s) !== was) drawRl();
        if (rl.live) rlSend();
      })
      .catch(() => {});
  }
  function rlWatch() {
    clearInterval(rl.timer);
    rl.timer = setInterval(() => {
      if (!els) return clearInterval(rl.timer);
      rlRefresh();
    }, 2000);
    rlRefresh();
  }
  /** leaving the page: the real car gets its own look back */
  function rlLeave() {
    clearInterval(rl.timer);
    clearTimeout(rl.sendTimer);
    if (rl.live) ctx.invoke("liveStop").catch(() => {});
    rl.sent = "";
  }

  function setLive(on) {
    rl.live = !!on;
    rl.sent = "";
    if (rl.live) rlSend();
    else ctx.invoke("liveStop").catch(() => {});
    drawRl();
  }

  function editInGame() {
    const go = () =>
      ctx
        .invoke("editInGame", { index: st.edit, team: st.team })
        .then((r) => {
          if (r && r.ok) ctx.ui.toast(t(L("Der Editor ist in Rocket League offen.", "The editor is open in Rocket League.")));
          else ctx.ui.toast(rlWhy(r && r.why), "error");
        })
        .catch((e) => ctx.ui.toast(String((e && e.message) || e), "error"));
    // what is still waiting to be saved goes first: the game starts from the stored presets
    (saveTimer ? flush() : Promise.resolve()).then(go);
  }

  /** why Rocket League cannot do it now, in words */
  function rlWhy(why) {
    const s = rl.state || {};
    if (why === "off" || s.enabled === false) return t(L("Der Editor in Rocket League ist in den Einstellungen ausgeschaltet.", "The editor in Rocket League is switched off in the settings."));
    if (!s.bm) return t(L("BakkesMod wurde nicht gefunden.", "BakkesMod was not found."));
    if (!s.shipped && !s.installed) return t(L("Das BakkesMod-Plugin fehlt in dieser Version von BoostHub.", "The BakkesMod plugin is missing from this version of BoostHub."));
    if (!s.installed) return t(L("Das BakkesMod-Plugin wird eingerichtet, sobald Rocket League geschlossen ist.", "The BakkesMod plugin is set up once Rocket League is closed."));
    if (why === "online" || s.where === "online") return t(L("Nicht während eines Online-Spiels.", "Not during an online match."));
    if (why === "rl" || !s.alive) return t(L("Rocket League läuft nicht (oder BakkesMod ist nicht geladen).", "Rocket League is not running (or BakkesMod is not loaded)."));
    return t(L("Das geht gerade nicht.", "Not possible right now."));
  }

  function drawRl() {
    if (!els || !els.rl) return;
    const s = rl.state;
    if (!s || !s.enabled) {
      swap(els.rl, []);
      return;
    }
    const ready = s.alive && s.installed;
    const inFreeplay = s.where === "freeplay";
    const liveOn = rl.live && ready && s.live && s.live.on;
    let line;
    if (!ready) line = rlWhy();
    else if (s.where === "online") line = t(L("Online-Spiel: Rocket League bleibt, wie es ist.", "Online match: Rocket League stays as it is."));
    else if (!s.liveAllowed) line = t(L("Live-Vorschau ist in den Einstellungen aus.", "Live preview is switched off in the settings."));
    else if (rl.live && !inFreeplay) line = t(L("Starte Freeplay: dort zeigt dein Auto den Look live.", "Start freeplay: there your car shows the look live."));
    else if (liveOn) line = t(L("Dein Auto in Rocket League zeigt diesen Look. Beim Verlassen kommt dein eigener zurück.", "Your car in Rocket League shows this look. Leaving brings your own back."));
    else if (rl.live) line = t(L("Wird an dein Auto geschickt …", "Being sent to your car …"));
    else line = t(L("Zeigt den Look im Freeplay an deinem echten Auto.", "Shows the look on your real car in freeplay."));
    const canLive = ready && s.liveAllowed && s.where !== "online";
    const canEdit = ready && s.where !== "online" && !(s.editor && s.editor.open);
    swap(els.rl, [
      h(
        "button",
        {
          class: ["cp-switch", "cp-rl-live", !canLive && "off"],
          "data-focus-key": "cp/rl-live",
          onclick: () => (canLive || rl.live ? setLive(!rl.live) : ctx.ui.toast(rlWhy(), "error")),
        },
        h("span", { class: ["rlc-toggle", rl.live && canLive && "on"] }),
        h("span", null, h("b", null, t(L("Live in Rocket League", "Live in Rocket League"))), h("small", null, line))
      ),
      h(
        "button",
        {
          // quiet: Activate is the page's one gold button
          class: ["rlc-btn", !canEdit && "off"],
          "data-focus-key": "cp/rl-edit",
          title: canEdit ? "" : s.editor && s.editor.open ? t(L("Der Editor ist in Rocket League schon offen.", "The editor is already open in Rocket League.")) : rlWhy(),
          onclick: () => (canEdit ? editInGame() : ctx.ui.toast(s.editor && s.editor.open ? t(L("Der Editor ist in Rocket League schon offen.", "The editor is already open in Rocket League.")) : rlWhy(), "error")),
        },
        t(L("Im Spiel bearbeiten", "Edit in game"))
      ),
    ]);
  }

  // the presets changed in the main part (another place switched the active one, a code, the game's editor):
  // the garage follows the active preset at once. Our own saves come back here too: nothing to do for those.
  ctx.on("presets", (m) => {
    if (!m || !m.view || !m.view.data || !view || saveTimer) return;
    const before = view.data;
    if (JSON.stringify(before) === JSON.stringify(m.view.data)) {
      view = { ...m.view, data: before };
      return;
    }
    const switched = before.active !== m.view.data.active;
    view = m.view;
    if (!els) return;
    if (switched) {
      st.edit = data().active;
      st.preview = null;
      if (st.view !== "all") st.view = "cats";
    } else st.edit = Math.min(st.edit, data().presets.length - 1);
    drawAll();
  });

  // presets saved in the editor inside Rocket League arrive here
  ctx.on("bm", (m) => {
    if (!m) return;
    // a co-op host's board needs a crest this window has to draw first
    if (m.kind === "logos") {
      convertLogos().catch(() => {});
      return;
    }
    if (m.kind === "pictures") return retryPics();
    if (m.kind === "saved" && m.view && view) {
      view = m.view;
      if (els) {
        st.edit = Math.max(0, Math.min(m.index, data().presets.length - 1));
        drawAll();
      }
      ctx.ui.toast(t(L("Aus Rocket League gespeichert: {name}", "Saved in Rocket League: {name}"), { name: m.name || "" }));
    } else if (m.kind === "refused") ctx.ui.toast(t(L("Rocket League: nicht während eines Online-Spiels.", "Rocket League: not during an online match.")), "error");
    else if (m.kind === "closed" && els) rlRefresh();
  });

  // ---------------------------------------------------------------- SVG team logos as PNG for Rocket League
  // The in-game scoreboard reads PNG only; a team with an SVG logo showed its tag (slipz: "M8" for Gentle Mates).
  // This window can draw an SVG: each one once into a PNG (the longer side 256 px, its own proportions), handed to the
  // main part, which puts it where the scoreboard looks (bm.js "logoSvgs" / "logoPng").
  const LOGO_PX = 256;
  /** the proportions of an SVG from its viewBox (or width/height), else square */
  function svgRatio(svg) {
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg);
    if (vb && Number(vb[1]) > 0 && Number(vb[2]) > 0) return Number(vb[1]) / Number(vb[2]);
    const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(svg);
    const hh = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(svg);
    return w && hh && Number(w[1]) > 0 && Number(hh[1]) > 0 ? Number(w[1]) / Number(hh[1]) : 1;
  }
  function svgToPng(svg) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const r = Math.max(0.2, Math.min(5, svgRatio(svg)));
          const w = r >= 1 ? LOGO_PX : Math.round(LOGO_PX * r);
          const hh = r >= 1 ? Math.round(LOGO_PX / r) : LOGO_PX;
          const c = document.createElement("canvas");
          c.width = Math.max(1, w);
          c.height = Math.max(1, hh);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/png").split(",")[1] || null);
        } catch (e) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  }
  let logoBusy = false;
  async function convertLogos() {
    if (logoBusy || typeof document === "undefined") return;
    logoBusy = true;
    try {
      for (let round = 0; round < 6; round++) {
        const r = await ctx.invoke("logoSvgs").catch(() => null);
        const list = r && Array.isArray(r.list) ? r.list : [];
        if (!list.length) break;
        let done = 0;
        for (const x of list) {
          const png = await svgToPng(x.svg);
          if (png && (await ctx.invoke("logoPng", { name: x.name, png }).catch(() => null) || {}).ok) done++;
        }
        if (!done) break; // none could be drawn: not again and again
      }
    } finally {
      logoBusy = false;
    }
  }
  // a while after the start (a career is loaded by then), then now and then for careers loaded later
  // (only in a real window: tests load this file without one, and a timer would keep them running)
  if (typeof window !== "undefined" && typeof document !== "undefined" && typeof Image !== "undefined") {
    for (const tm of [setTimeout(convertLogos, 15000), setInterval(convertLogos, 10 * 60 * 1000)]) if (tm && typeof tm.unref === "function") tm.unref();
  }

  // ---------------------------------------------------------------- right: categories and lists

  function drawPanel() {
    if (!els) return;
    if (st.view === "list") drawList();
    else if (st.view === "all") drawOverview();
    else if (st.view === "colors") drawColours();
    else if (st.view === "pros") drawPros();
    else if (st.view === "pro") drawLooks();
    else drawCats();
  }

  function head(title, meta, back) {
    return h(
      "div",
      { class: "cp-phead" },
      back ? h("button", { class: "cp-back", "data-focus-key": "cp/back", "aria-label": t(L("Zurück", "Back")), onclick: back }, icon("back", 16)) : null,
      h("b", null, title),
      meta ? h("span", { class: "meta" }, meta) : null
    );
  }

  /** the item of a slot on the team on screen: { id, paint, override } (id 0: your own) */
  function current(key) {
    const p = preset();
    const blue = p.items[key] || null;
    if (st.team === "orange" && p.orange && p.orange[key]) {
      const o = p.orange[key];
      return o.id > 0 ? { ...o, override: true } : { id: 0, paint: 0, override: true };
    }
    return blue ? { ...blue, override: false } : { id: 0, paint: 0, override: false };
  }
  const ownItem = (key) => {
    const side = view.own && (st.team === "orange" ? view.own.orange || view.own.blue : view.own.blue);
    return (side && side.items && side.items[key]) || null;
  };
  const ownLabel = (key) => (key === "body" ? t(L("Dein Garage-Auto", "Your garage car")) : t(L("Dein eigenes", "Your own")));

  function drawCats() {
    const rows = ORDER.filter((k) => slotOf(k)).map((key) => {
      const slot = slotOf(key);
      const cur = current(key);
      const value = cur.id ? itemName(slot.list, cur.id) || "#" + cur.id : ownLabel(key);
      const dot = cur.id && slot.paint && cur.paint ? paintHex(cur.paint) : null;
      return h(
        "button",
        { class: "cp-cat", "data-focus-key": "cp/cat/" + key, onclick: () => openList(key) },
        h("span", { class: "k" }, slotLabel(key)),
        h("span", { class: ["v", !cur.id && "own"] }, dot ? h("i", { class: "cp-dot", style: { background: dot } }) : null, h("span", { class: "t" }, value)),
        cur.id ? withPic(h("i", { class: "cp-cat-pic" }), slot.list, cur.id) : null
      );
    });
    const c = carOf(preset(), st.team).look;
    rows.push(
      h(
        "button",
        { class: "cp-cat", "data-focus-key": "cp/cat/colors", onclick: () => openColours() },
        h("span", { class: "k" }, slotLabel("colors")),
        h(
          "span",
          { class: ["v", c.ownColours && !view.clubKit && "own"] },
          h("i", { class: "cp-dot", style: { background: c.primary } }),
          h("i", { class: "cp-dot", style: { background: c.secondary } }),
          h("span", { class: "t" }, view.clubKit && view.club ? t(L("Vereinsfarben", "Club colours")) : c.ownColours ? t(L("Deine eigenen", "Your own")) : t(L("Eigene Wahl", "Chosen")))
        )
      )
    );
    rows.push(
      h(
        "button",
        { class: "cp-cat cp-cat-pro", "data-focus-key": "cp/pros", onclick: openPros },
        h("span", { class: "k" }, t(L("Pro-Look", "Pro look"))),
        h("span", { class: "v own" }, icon("users", 15), h("span", { class: "t" }, t(L("Übernehmen …", "Take one …"))))
      )
    );
    swap(els.panel, [
      panelTabs(st.team === "orange" ? t(L("Oranges Team: nur Abweichungen", "Orange team: differences only")) : null),
      h("div", { class: "cp-cats" }, rows),
    ]);
    if (st.lastCat) {
      const back = els.panel.querySelector(`[data-focus-key="cp/cat/${st.lastCat}"]`);
      st.lastCat = null;
      if (back) back.focus({ preventScroll: false });
    }
  }

  function backToCats() {
    st.lastCat = st.view === "colors" ? "colors" : st.slot;
    st.view = "cats";
    st.preview = null;
    drawPanel();
    updateCar();
  }

  // ------------------------------------------------------------- one category's items

  let listRows = []; // the entries shown (after the search)
  let listShown = 0;
  let listObserver = null;

  function openList(key) {
    st.view = "list";
    st.slot = key;
    st.query = "";
    st.preview = null;
    drawList(true);
  }

  /** the body the decals are shown for: the preset's own, else the garage car */
  function bodyForDecals() {
    const items = LOOK.sideItems(preset(), st.team);
    const own = view.useBody !== false && items.body ? items.body.id : 0;
    return own || view.drivenBody || 0;
  }

  function entriesFor(key) {
    const slot = slotOf(key);
    let list = cat.sorted[slot.list] || [];
    if (key === "decal") {
      const body = bodyForDecals();
      list = list.filter((x) => decalFor(x, body));
    }
    const q = fold(st.query).trim();
    return q ? list.filter((x) => x.find.includes(q)) : list;
  }

  function drawList(focusChosen) {
    const key = st.slot;
    const slot = slotOf(key);
    const cur = current(key);
    listRows = entriesFor(key);
    const chosenIdx = cur.id ? listRows.findIndex((x) => x.id === cur.id) : -1;
    listShown = Math.min(listRows.length, Math.max(140, chosenIdx + 40));

    const search = h("input", {
      class: "rlc-input cp-search",
      type: "search",
      placeholder: t(L("Suchen …", "Search …")),
      value: st.query,
      "data-focus-key": "cp/search",
      oninput: (e) => {
        st.query = e.target.value;
        refillList();
      },
      onkeydown: (e) => {
        if (e.key === "ArrowDown" || e.key === "Enter") {
          const first = els.panel.querySelector(".cp-list .cp-it");
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }
      },
    });

    const paints = slot.paint && cur.id && paintable(cur.id) && (st.team === "blue" || cur.override) ? paintRow(key, cur) : null;
    const list = h("div", { class: "cp-scroll cp-list", onmouseleave: () => clearPreview() });
    els.list = list;
    swap(els.panel, [
      head(slotLabel(key), listRows.length > 60 ? t(L("L2 / R2: nächster Buchstabe", "L2 / R2: next letter")) : t(L("{n} Items", "{n} items"), { n: listRows.length }), backToCats),
      h("div", { class: "cp-searchbox" }, search),
      paints,
      key === "decal" ? h("div", { class: "cp-hint" }, decalNote(), " ", h("span", { class: "cp-tag" }, "3D"), t(L(" zeigt auch das Auto hier.", " also shows on the car here."))) : null,
      list,
    ]);
    fillList(list, key);
    if (focusChosen) {
      requestAnimationFrame(() => {
        const sel = list.querySelector(".cp-it.active") || list.querySelector(".cp-it");
        if (sel) {
          sel.focus({ preventScroll: true });
          sel.scrollIntoView({ block: "center" });
        }
      });
    }
  }

  function decalNote() {
    const body = bodyForDecals();
    const name = body ? itemName("body", body) : "";
    return name
      ? t(L("Aufkleber für den {body} und für alle Autos.", "Decals for the {body}, and for every car."), { body: name })
      : t(L("Aufkleber für alle Autos. Wähle eine Karosserie, dann kommen die passenden dazu.", "Decals for every car. Pick a body to get the ones made for it."));
  }

  function refillList() {
    if (!els || !els.list) return;
    listRows = entriesFor(st.slot);
    listShown = Math.min(listRows.length, 140);
    els.list.textContent = "";
    els.list.scrollTop = 0;
    fillList(els.list, st.slot);
  }

  function fillList(list, key) {
    const cur = current(key);
    const special = [];
    if (!st.query) {
      if (st.team === "orange") special.push(specialRow(key, "same", t(L("Wie im blauen Team", "Same as blue team")), t(L("kein Unterschied", "no difference")), !cur.override));
      const own = ownItem(key);
      const ownName = own ? itemName(slotOf(key).list, own.id) : "";
      special.push(
        specialRow(
          key,
          0,
          ownLabel(key),
          ownName ? t(L("Jetzt: {name}", "Now: {name}"), { name: ownName }) : t(L("Was du in Rocket League fährst", "What you drive in Rocket League")),
          !cur.id && (st.team === "blue" || cur.override)
        )
      );
    }
    for (const n of special) list.append(n);
    if (!listRows.length && st.query) list.append(h("div", { class: "rlc-empty inline cp-empty" }, t(L("Nichts gefunden.", "Nothing found."))));
    appendRows(list, key, 0, listShown);
    watchEnd(list, key);
  }

  function appendRows(list, key, from, to) {
    const cur = current(key);
    const chosen = cur.id && (st.team === "blue" || cur.override) ? cur.id : 0;
    const frag = document.createDocumentFragment();
    for (let i = from; i < to; i++) frag.append(itemRow(key, listRows[i], i, chosen === listRows[i].id));
    const end = list.querySelector(".cp-end");
    if (end) list.insertBefore(frag, end);
    else list.append(frag);
  }

  /** more rows when the end of the list comes into view (long lists: 1000+ wheels) */
  function watchEnd(list, key) {
    if (listObserver) listObserver.disconnect();
    listObserver = null;
    if (listShown >= listRows.length) return;
    const end = h("div", { class: "cp-end" });
    list.append(end);
    listObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || !list.isConnected) return;
        growTo(list, key, listShown + 140);
      },
      { root: list, rootMargin: "300px" }
    );
    listObserver.observe(end);
  }
  function growTo(list, key, n) {
    const to = Math.min(listRows.length, n);
    if (to <= listShown) return;
    appendRows(list, key, listShown, to);
    listShown = to;
    if (listShown >= listRows.length) {
      const end = list.querySelector(".cp-end");
      if (end) end.remove();
      if (listObserver) listObserver.disconnect();
    }
  }

  function swatchFor(key, x, chosenPaint) {
    if (key === "finish" || key === "accent") {
      const l = carOf(preset(), st.team).look;
      const f = LOOK.finishLook(x.name);
      const colour = key === "accent" ? l.secondary : l.primary;
      const shine = Math.round(30 + f.metalness * 40 + (1 - f.roughness) * 30);
      return h("i", {
        class: "cp-sw ball",
        style: { background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,${(shine / 100).toFixed(2)}) 0, transparent ${Math.round(18 + (1 - f.roughness) * 20)}%), ${colour}` },
      });
    }
    const list = (slotOf(key) || { list: key }).list;
    if (chosenPaint) return withPic(h("i", { class: "cp-sw", style: { background: paintHex(chosenPaint) || "#23272e" } }), list, x.id);
    return withPic(h("i", { class: "cp-sw" }, x.letter === "#" ? "#" : x.letter), list, x.id);
  }

  function itemRow(key, x, i, active) {
    const slot = slotOf(key);
    const cur = current(key);
    const paint = active && slot.paint ? cur.paint : 0;
    const look = () => setPreview({ kind: "item", slot: key, id: x.id });
    return h(
      "button",
      {
        class: ["cp-it", active && "active"],
        "data-focus-key": `cp/it/${key}/${x.id}`,
        "data-idx": i,
        onfocus: look,
        onmouseenter: look,
        onclick: () => choose(key, x.id),
      },
      swatchFor(key, x, paint),
      h("span", { class: "cp-it-name" }, x.name),
      key === "decal" && x.body ? h("span", { class: "cp-it-sub" }, itemName("body", x.body)) : null,
      key === "decal" && cat.art.has(x.id) ? h("span", { class: "cp-tag", title: t(L("Auch hier auf dem Auto zu sehen", "Shows on the car here too")) }, "3D") : null,
      h("span", { class: "cp-check" }, active ? icon("check", 16) : null)
    );
  }

  function specialRow(key, id, title, sub, active) {
    const look = () => setPreview({ kind: "item", slot: key, id });
    return h(
      "button",
      { class: ["cp-it", "cp-it-own", active && "active"], "data-focus-key": `cp/it/${key}/${id}`, onfocus: look, onmouseenter: look, onclick: () => choose(key, id) },
      h("i", { class: "cp-sw own" }),
      h("span", { class: "cp-it-name" }, title, h("small", null, sub)),
      h("span", { class: "cp-check" }, active ? icon("check", 16) : null)
    );
  }

  function choose(key, id) {
    setItem(key, id);
    st.preview = null;
    // mark the new choice in the list, show the paints, keep the selection where it is
    const keep = els.panel.querySelector(`[data-focus-key="cp/it/${key}/${id}"]`);
    const scroll = els.list ? els.list.scrollTop : 0;
    const shown = listShown;
    drawList(false);
    if (shown > listShown) growTo(els.list, key, shown);
    if (els.list) els.list.scrollTop = scroll;
    const again = els.panel.querySelector(`[data-focus-key="cp/it/${key}/${id}"]`);
    if (again && keep) again.focus({ preventScroll: true });
    drawTeams();
    drawUnder();
    updateCar();
  }

  function setItem(key, id, paint) {
    const p = preset();
    const slot = slotOf(key);
    const keepPaint = (old) => (slot && slot.paint ? (paint != null ? paint : old ? old.paint || 0 : 0) : 0);
    if (st.team === "orange") {
      const blue = p.items[key];
      const o = { ...(p.orange || {}) };
      if (id === "same") delete o[key];
      else if (!id) {
        if (blue) o[key] = { id: 0, paint: 0 };
        else delete o[key];
      } else {
        const old = o[key] && o[key].id ? o[key] : blue;
        const next = { id, paint: keepPaint(old) };
        if (blue && blue.id === next.id && (blue.paint || 0) === next.paint) delete o[key];
        else o[key] = next;
      }
      p.orange = Object.keys(o).length ? o : null;
    } else {
      if (!id || id === "same") delete p.items[key];
      else p.items[key] = { id, paint: keepPaint(p.items[key]) };
      // an orange change that now equals blue (or "your own" without a blue item) is not needed any more
      const o = p.orange && p.orange[key];
      if (o && ((p.items[key] && o.id === p.items[key].id && (o.paint || 0) === p.items[key].paint) || (!o.id && !p.items[key]))) {
        delete p.orange[key];
        if (!Object.keys(p.orange).length) p.orange = null;
      }
    }
    driveThis();
    changed();
  }

  function paintRow(key, cur) {
    const paints = (cat.paints || []).map((_, i) => i);
    const label = h("span", { class: "meta" }, paintName(cur.paint));
    return h(
      "div",
      { class: "cp-paints" },
      h("div", { class: "cp-paints-h" }, h("span", null, t(L("Farbe", "Paint"))), label),
      h(
        "div",
        { class: "cp-paint-row", onmouseleave: () => clearPreview() },
        paints.map((i) => {
          const look = () => {
            label.textContent = paintName(i);
            setPreview({ kind: "paint", slot: key, paint: i });
          };
          return h("button", {
            class: ["cp-pt", !i && "none", cur.paint === i && "active"],
            "data-focus-key": `cp/paint/${key}/${i}`,
            title: paintName(i),
            "aria-label": paintName(i),
            style: i ? { background: paintHex(i) || "#888" } : null,
            onfocus: look,
            onmouseenter: look,
            onclick: () => {
              const now = current(key);
              if (!now.id) return;
              setItem(key, now.id, i);
              st.preview = null;
              label.textContent = paintName(i);
              for (const b of els.panel.querySelectorAll(".cp-pt")) b.classList.toggle("active", b === document.activeElement || b.getAttribute("data-focus-key") === `cp/paint/${key}/${i}`);
              const sel = els.panel.querySelector(`.cp-it.active .cp-sw`);
              if (sel && key !== "finish" && key !== "accent") {
                sel.textContent = "";
                sel.style.backgroundColor = paintHex(i) || "";
              }
              drawUnder();
              updateCar();
            },
          });
        })
      )
    );
  }

  function setPreview(pv) {
    st.preview = pv;
    updateCar();
  }
  function clearPreview() {
    if (!st.preview) return;
    // keys and pad keep their preview on the selected row; the mouse lets go when it leaves the list
    st.preview = null;
    updateCar();
  }

  /** L2 / R2 in a long list: the first item of the next (or previous) letter */
  function jumpLetter(step) {
    if (!els || !els.list) return;
    const rows = listRows;
    if (!rows.length) return;
    const root = els.list.getRootNode();
    const active = root && root.activeElement;
    let i = active && active.getAttribute && active.hasAttribute("data-idx") ? Number(active.getAttribute("data-idx")) : -1;
    const letter = i >= 0 ? rows[i].letter : null;
    let target = -1;
    if (step > 0) {
      target = rows.findIndex((x, k) => k > i && x.letter !== letter);
      if (target < 0) target = 0;
    } else {
      // the start of this letter group; when already there, the start of the one before
      let k = i;
      while (k > 0 && rows[k - 1].letter === letter) k--;
      if (k === i || i < 0) {
        k = (i < 0 ? rows.length : k) - 1;
        if (k < 0) k = rows.length - 1;
        const l = rows[k].letter;
        while (k > 0 && rows[k - 1].letter === l) k--;
      }
      target = k;
    }
    growTo(els.list, st.slot, target + 60);
    const el = els.list.querySelector(`[data-idx="${target}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "start" });
    }
  }

  // ------------------------------------------------------------- colours

  function openColours() {
    st.view = "colors";
    st.preview = null;
    drawColours(true);
  }

  function drawColours(focusFirst) {
    const c = preset().colors || {};
    const group = (field, title) =>
      h(
        "div",
        { class: "cp-group" },
        h("div", { class: "cp-group-h" }, title),
        h(
          "div",
          { class: "cp-sws" },
          swatchButton(field, null, !c[field]),
          LOOK.SWATCHES.map(([hex]) => swatchButton(field, hex, c[field] === hex))
        )
      );
    const kitOn = !!view.clubKit;
    const nodes = [
      head(slotLabel("colors"), null, backToCats),
      h(
        "div",
        { class: "cp-scroll", onmouseleave: () => clearPreview() },
        h(
          "button",
          { class: "cp-switch", "data-focus-key": "cp/kit", onclick: () => setSetting("clubKit", !kitOn) },
          h("span", { class: ["rlc-toggle", kitOn && "on"] }),
          h(
            "span",
            null,
            h("b", null, t(L("Vereinsfarben tragen", "Wear my club's colours"))),
            h("small", null, view.club ? t(L("{club}: Farben und Sticker deines Vereins, in jedem Preset.", "{club}: your club's colours and decal, in every preset."), { club: view.club.name }) : t(L("Farben und Sticker deines Vereins, in jedem Preset.", "Your club's colours and decal, in every preset.")))
          )
        ),
        kitOn ? h("div", { class: "cp-hint" }, t(L("Solange die Vereinsfarben an sind, gelten die Farben unten nicht.", "While club colours are on, the colours below are not used."))) : null,
        group("blue", t(L("Hauptfarbe · Blaues Team", "Primary colour · blue team"))),
        group("orange", t(L("Hauptfarbe · Oranges Team", "Primary colour · orange team"))),
        group("accent", t(L("Akzentfarbe · beide Teams", "Accent colour · both teams")))
      ),
    ];
    swap(els.panel, nodes);
    if (focusFirst) {
      requestAnimationFrame(() => {
        const first = els && els.panel.querySelector(".cp-swb.active") || (els && els.panel.querySelector(".cp-swb"));
        if (first) first.focus({ preventScroll: true });
      });
    }
  }

  function swatchButton(field, hex, active) {
    const look = () => setPreview({ kind: "color", field, hex });
    return h(
      "button",
      {
        class: ["cp-swb", !hex && "own", active && "active"],
        "data-focus-key": `cp/col/${field}/${hex || "own"}`,
        title: hex ? swatchName(hex) : t(L("Deine eigene", "Your own")),
        "aria-label": hex ? swatchName(hex) : t(L("Deine eigene", "Your own")),
        style: hex ? { background: hex } : null,
        onfocus: look,
        onmouseenter: look,
        onclick: () => {
          const p = preset();
          const c = { ...(p.colors || {}) };
          if (hex) c[field] = hex;
          else delete c[field];
          p.colors = Object.keys(c).length ? c : null;
          driveThis();
          changed();
          st.preview = null;
          for (const b of els.panel.querySelectorAll(`[data-focus-key^="cp/col/${field}/"]`)) b.classList.toggle("active", b.getAttribute("data-focus-key") === `cp/col/${field}/${hex || "own"}`);
          drawTeams();
          updateCar();
        },
      },
      hex ? null : t(L("Eigene", "Own"))
    );
  }

  // ------------------------------------------------------------- a pro's look

  function openPros() {
    if (!els) return;
    st.view = "pros";
    st.preview = null;
    st.query = "";
    drawPros(true);
  }

  function drawPros(focusFirst) {
    if (!st.pros) {
      swap(els.panel, [head(t(L("Looks der Pros", "Pros' looks")), null, backToCats), h("div", { class: "cp-loading" }, t(L("Lade die Pros …", "Loading the pros …")))]);
      ctx
        .invoke("pros")
        .then((list) => {
          st.pros = Array.isArray(list) ? list : [];
          if (els && st.view === "pros") drawPros(true);
        })
        .catch(() => els && swap(els.panel, [head(t(L("Looks der Pros", "Pros' looks")), null, backToCats), h("div", { class: "rlc-empty inline cp-empty" }, t(L("Die Pros konnten nicht gelesen werden.", "The pros could not be read.")))]));
      return;
    }
    const q = fold(st.query).trim();
    const shown = st.pros.filter((p) => !q || fold(p.name).includes(q));
    const search = h("input", {
      class: "rlc-input cp-search",
      type: "search",
      placeholder: t(L("Pro suchen …", "Search a pro …")),
      value: st.query,
      "data-focus-key": "cp/prosearch",
      oninput: (e) => {
        st.query = e.target.value;
        const caret = e.target.selectionStart;
        drawPros(false);
        const again = els.panel.querySelector(".cp-search");
        if (again) {
          again.focus();
          try {
            again.setSelectionRange(caret, caret);
          } catch (err) {
            /* fine */
          }
        }
      },
    });
    let lastGroup = null;
    const rows = [];
    shown.forEach((p) => {
      const group = p.inCareer ? "★" : letterOf(sortKey(p.name));
      if (group !== lastGroup && p.inCareer) rows.push(h("div", { class: "cp-group-h cp-group-in" }, t(L("In deiner Karriere", "In your career"))));
      else if (group !== lastGroup && lastGroup === "★") rows.push(h("div", { class: "cp-group-h cp-group-in" }, t(L("Alle Pros", "All pros"))));
      lastGroup = group;
      rows.push(
        h(
          "button",
          { class: "cp-it", "data-focus-key": "cp/pro/" + p.key, onclick: () => openPro(p) },
          h("i", { class: "cp-sw" }, letterOf(sortKey(p.name))),
          h("span", { class: "cp-it-name" }, p.name),
          h("span", { class: "cp-it-sub" }, p.looks === 1 ? t(L("1 Look", "1 look")) : t(L("{n} Looks", "{n} looks"), { n: p.looks })),
          h("span", { class: "chev" }, icon("chevron", 16))
        )
      );
    });
    swap(els.panel, [
      head(t(L("Looks der Pros", "Pros' looks")), t(L("Echte Designs aus den Daten des Spiels", "Real designs from the game's data")), backToCats),
      h("div", { class: "cp-searchbox" }, search),
      h("div", { class: "cp-scroll" }, rows.length ? rows : h("div", { class: "rlc-empty inline cp-empty" }, t(L("Nichts gefunden.", "Nothing found.")))),
    ]);
    if (focusFirst) {
      requestAnimationFrame(() => {
        const first = els && els.panel.querySelector(".cp-scroll .cp-it");
        if (first) first.focus({ preventScroll: true });
      });
    }
  }

  function openPro(p) {
    st.view = "pro";
    st.pro = { key: p.key, name: p.name, looks: null };
    drawLooks(true);
    ctx
      .invoke("pro", { key: p.key })
      .then((r) => {
        if (st.pro && st.pro.key === p.key) {
          st.pro = r;
          if (els && st.view === "pro") drawLooks(true);
        }
      })
      .catch(() => {});
  }

  function drawLooks(focusFirst) {
    const pro = st.pro;
    const back = () => {
      st.view = "pros";
      st.preview = null;
      drawPros(false);
      updateCar();
      const again = els.panel.querySelector(`[data-focus-key="cp/pro/${pro.key}"]`);
      if (again) again.focus();
    };
    if (!pro.looks) {
      swap(els.panel, [head(pro.name, null, back), h("div", { class: "cp-loading" }, t(L("Lade die Looks …", "Loading the looks …")))]);
      return;
    }
    const rows = pro.looks.map((look) => {
      const p = look.preset;
      const show = () => setPreview({ kind: "look", preset: p, label: t(L("Look von {pro}", "Look of {pro}"), { pro: pro.name }) + (look.body ? " · " + look.body : "") });
      const items = LOOK.keyItems(p, nameOf, 3).map((x) => x[1]);
      return h(
        "button",
        { class: "cp-it cp-look", "data-focus-key": `cp/look/${look.id}`, onfocus: show, onmouseenter: show, onclick: () => takeLook(look) },
        h("span", { class: "cp-it-name" }, look.body || pro.name, h("small", null, [look.posted, items.join(" · ")].filter(Boolean).join("  ·  "))),
        h("span", { class: "chev" }, icon("chevron", 16))
      );
    });
    swap(els.panel, [
      head(pro.name, t(L("{n} Looks, neueste zuerst", "{n} looks, newest first"), { n: pro.looks.length }), back),
      h("div", { class: "cp-scroll", onmouseleave: () => clearPreview() }, rows),
    ]);
    if (focusFirst) {
      requestAnimationFrame(() => {
        const first = els && els.panel.querySelector(".cp-look");
        if (first) first.focus({ preventScroll: true });
      });
    }
  }

  async function takeLook(look) {
    const full = data().presets.length >= cat.max;
    const pick = await ctx.ui.choice({
      kicker: L("Look übernehmen", "Take this look"),
      title: (st.pro && st.pro.name ? st.pro.name + " · " : "") + (look.body || ""),
      options: [
        full ? null : { label: L("Als neues Preset", "As a new preset"), value: "new" },
        { label: t(L("\"{name}\" ersetzen", "Replace \"{name}\""), { name: presetName(preset()) }), value: "replace" },
      ].filter(Boolean),
    });
    if (!pick || !els) return;
    const go = () =>
      ctx
        .invoke("addPro", { key: st.pro.key, id: look.id, replace: pick === "replace" ? st.edit : null })
        .then((v) => {
          view = { ...view, ...v };
          st.edit = v.index;
          st.view = "cats";
          st.preview = null;
          ctx.ui.toast(t(L("Aktiv: {name}", "Active: {name}"), { name: presetName(data().presets[v.index]) }));
          if (els) drawAll();
        })
        .catch(() => ctx.ui.toast(t(L("Das hat nicht geklappt.", "That did not work.")), "error"));
    // changes still waiting are stored first, so they are not lost
    if (saveTimer) flush().then(go);
    else go();
  }

  // ------------------------------------------------------------------ controller

  ctx.ui.onBack(() => {
    if (!els || ctx.ui.page !== TAB) return false;
    if (st.view === "pro") {
      st.view = "pros";
      st.preview = null;
      drawPros(true);
      updateCar();
      return true;
    }
    if (st.view === "all") {
      st.view = "cats";
      st.preview = null;
      drawPanel();
      updateCar();
      return true;
    }
    if (st.view !== "cats") {
      backToCats();
      return true;
    }
    return false;
  });

  ctx.ui.onAction((action, source, ev) => {
    if (!els || ctx.ui.page !== TAB) return false;
    // right stick sideways turns the car; up and down still scroll the lists
    if (action === "scroll" && ev && has3d && Math.abs(ev.dx || 0) > Math.abs(ev.dy || 0) * 1.3) {
      STAGE.spin((ev.dx || 0) * 0.006);
      return true;
    }
    if ((action === "prevTab" || action === "nextTab") && st.view === "list" && listRows.length > 60) {
      jumpLetter(action === "nextTab" ? 1 : -1);
      return true;
    }
    return false;
  });

  // keyboard: A activates, T switches the team (the bottom bar shows them)
  window.addEventListener(
    "keydown",
    (e) => {
      if (!els || ctx.ui.page !== TAB || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const a = e.composedPath()[0];
      if (a && a.matches && a.matches("input, textarea, select, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if (k === "a" && data().active !== st.edit) activate();
      else if (k === "t") setTeam(st.team === "blue" ? "orange" : "blue");
      else return;
      e.preventDefault();
    },
    true
  );

  // ------------------------------------------------------------------ small car pictures (home, previews)

  /** a picture of a preset's car: <img> filled when it is drawn; null without 3D */
  function carPicture(p, side, cls, w, hgt, opts) {
    const { look, decal } = carOf(p, side, opts);
    if (!LOOK.modelFits(look.bodyId)) return bodyPicture(look, cls);
    if (!STAGE) return null;
    const img = h("img", { class: cls, alt: "" });
    decal
      .then((d) => STAGE.snapshot(look, d, w, hgt))
      .then((url) => {
        if (url) img.src = url;
        else img.remove();
      })
      .catch(() => img.remove());
    return img;
  }

  // ------------------------------------------------------------------ home card: "Your car"

  ctx.ui.addHomeCard({
    id: "car-presets.home",
    order: 30,
    title: L("Dein Auto", "Your car"),
    icon: "car",
    visible: careerShown,
    render(el) {
      el.append(h("div", { class: "cp-hc-wait" }, t(L("Lade dein Auto …", "Loading your car …"))));
      Promise.all([loadCatalogue(), ctx.invoke("state")])
        .then(([, v]) => {
          if (!el.isConnected || !v || !v.career) return;
          const d = v.data;
          const p = d.presets[d.active] || d.presets[0];
          const kit = v.clubKit && v.club ? v.club : null;
          // every part the car wears in the match (the preset's, else your own), with its picture
          const worn = LOOK.wornItems(p, { side: "blue", own: v.own, clubKit: kit, useBody: v.useBody !== false, drivenBody: v.drivenBody || 0, keys: ORDER.filter((k) => slotOf(k)) }).filter((w) => w.id > 0);
          const rows = worn.length
            ? [h("div", { class: "cp-hc-parts" }, worn.map((w) => h("div", { class: ["cp-hc-part", w.from !== "preset" && "dim"], title: slotLabel(w.key) + (w.from !== "preset" ? " · " + fromLabel(w) : "") }, partPic(w.key, w.id, "small"), h("span", null, h("small", null, slotLabel(w.key)), h("b", null, partName(w.key, w.id))))))]
            : [];
          let note = null;
          if (!v.wear) note = t(L("In Karriere-Spielen ausgeschaltet", "Switched off in career matches"));
          else if (kit) note = t(L("Mit Vereinsfarben", "In club colours"));
          el.textContent = "";
          el.append(
            h(
              "div",
              { class: "cp-hc" },
              h("div", { class: "cp-hc-car" }, carPicture(p, "blue", "cp-hc-img", 560, 280, { kit, own: v.own, useBody: v.useBody !== false, drivenBody: v.drivenBody || 0 })),
              h(
                "div",
                { class: "cp-hc-info" },
                h("div", { class: "cp-hc-name" }, presetName(p)),
                rows.length ? rows : h("div", { class: "cp-hc-row dim" }, t(L("Alles wie in Rocket League", "Everything as in Rocket League"))),
                note ? h("div", { class: "cp-hc-note" }, note) : null,
                h("button", { class: "rlc-btn small", "data-focus-key": "home/car", onclick: () => ctx.ui.select(TAB) }, t(L("Auto bearbeiten", "Edit car")))
              )
            )
          );
        })
        .catch(() => {
          el.textContent = "";
          el.append(h("button", { class: "rlc-btn small", "data-focus-key": "home/car", onclick: () => ctx.ui.select(TAB) }, t(L("In die Garage", "To the Garage"))));
        });
    },
  });

  // ------------------------------------------------------------------ match preview: "Your car"

  let mpAsked = null; // { key, view }
  function mpInject() {
    const info = document.querySelector("#office-root .ow-preview .cu-mp-info");
    if (!info || info.querySelector(".cp-mp-car")) return;
    const snap = ctx.game.snapshot() || {};
    const c = snap.career;
    if (!c) return;
    const fx = ctx.game.get("previewFx");
    const f = (Array.isArray(c.fixtures) ? c.fixtures : []).find((x) => x && x.id === fx);
    const side = f && f.awayId === c.userTeamId ? "orange" : "blue";
    const key = String(fx);
    if (!mpAsked || mpAsked.key !== key) {
      mpAsked = { key, view: null };
      Promise.all([loadCatalogue(), ctx.invoke("state")])
        .then(([, v]) => {
          if (mpAsked && mpAsked.key === key) mpAsked.view = v || { career: false };
          mpInject();
        })
        .catch(() => {
          if (mpAsked && mpAsked.key === key) mpAsked.view = { career: false };
        });
      return;
    }
    const v = mpAsked.view;
    if (!v || !v.career || !v.wear || v.lockerReady) return;
    const d = v.data;
    const p = d.presets[d.active] || d.presets[0];
    const kit = v.clubKit && v.club ? v.club : null;
    const items = LOOK.keyItems({ items: LOOK.sideItems(p, side) }, nameOf, 3).map((x) => x[1]);
    info.append(
      h(
        "div",
        { class: "cp-mp-car" },
        h("div", { class: "cp-mp-h" }, t(L("Dein Auto", "Your car")), h("span", null, presetName(p))),
        carPicture(p, side, "cp-mp-img", 520, 260, { kit, own: v.own, useBody: v.useBody !== false, drivenBody: v.drivenBody || 0 }),
        h("div", { class: "cp-mp-sum" }, kit ? t(L("Vereinsfarben", "Club colours")) + (items.length ? " · " : "") : "", items.join(" · "))
      )
    );
  }

  // ------------------------------------------------------------------ Kick Off: "My car"

  let ko = null; // the main part's answer
  let koAsked = 0;

  function koRefresh() {
    const ask = ++koAsked;
    return ctx
      .invoke("kickoff")
      .then((r) => {
        if (ask === koAsked) ko = r && Array.isArray(r.presets) ? r : { on: false, presets: [], use: -1 };
        return ko;
      })
      .catch(() => {
        // no answer: no row this time (and no asking in a loop)
        if (ask === koAsked) ko = { on: false, presets: [], use: -1, failed: true };
        return ko;
      });
  }

  function koText() {
    if (!ko || ko.use < 0) return t(L("Dein Garage-Look", "Your garage look"));
    const p = ko.presets[ko.use];
    return p ? presetName(p) : t(L("Dein Garage-Look", "Your garage look"));
  }

  function koStep(step) {
    if (!ko) return;
    const n = ko.presets.length;
    if (!n) return;
    // -1 (garage), 0 .. n-1
    let i = ko.use + step;
    if (i < -1) i = n - 1;
    if (i > n - 1) i = -1;
    ko.use = i;
    koPaint();
    ctx.invoke("kickoffUse", { index: i }).catch(() => {});
  }

  function koPaint() {
    for (const b of document.querySelectorAll(".cp-ko-row .cp-ko-value")) b.textContent = koText();
    for (const n of document.querySelectorAll(".cp-ko-sub")) n.textContent = koSub();
    for (const box of document.querySelectorAll(".cp-ko-car")) koCar(box);
  }
  function koSub() {
    if (!ko || !ko.presets.length) return t(L("Spiele eine Karriere mit Auto-Presets, dann stehen sie hier.", "Play a career with car presets and they show up here."));
    return ko.club ? t(L("Presets deiner letzten Karriere ({club})", "Presets of your last career ({club})"), { club: ko.club }) : t(L("Presets deiner letzten Karriere", "Presets of your last career"));
  }
  function koCar(box) {
    box.textContent = "";
    const p = ko && ko.use >= 0 && ko.presets[ko.use] && ko.presets[ko.use].preset;
    box.classList.toggle("on", !!p);
    if (!p) return;
    loadCatalogue()
      .catch(() => null)
      .then(() => {
        if (!box.isConnected) return;
        const img = carPicture(p, "blue", "cp-ko-img", 400, 200, { kit: null, own: null, drivenBody: 0 });
        if (img) box.append(img);
      });
  }

  let koBox = null;
  function koInject() {
    const box = document.querySelector("#app .pm.ko.ko-pv .ko-pv-set");
    if (!box) {
      koBox = null;
      return;
    }
    if (box.querySelector(".cp-ko-row")) return;
    if (box !== koBox) {
      // the screen was drawn anew: ask for the current list first (a setting or the last career may have changed)
      koBox = box;
      koRefresh().then(() => koInject());
      return;
    }
    if (!ko || !ko.on) return;
    const arrow = (step, label) =>
      h(
        "button",
        {
          type: "button",
          class: "cp-ko-arrow",
          "aria-label": label,
          disabled: !ko.presets.length,
          onclick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            koStep(step);
          },
        },
        step < 0 ? "◀" : "▶"
      );
    const row = h(
      "div",
      { class: "ko-pv-row cp-ko-row" },
      h("span", null, t(L("Mein Auto", "My car"))),
      h("span", { class: "cp-ko-pick" }, arrow(-1, t(L("Vorheriges", "Previous"))), h("b", { class: "cp-ko-value" }, koText()), arrow(1, t(L("Nächstes", "Next"))))
    );
    const note = h("div", { class: "cp-ko-sub" }, koSub());
    const car = h("div", { class: "cp-ko-car" });
    const change = box.querySelector(".ko-btn");
    box.insertBefore(row, change || null);
    box.insertBefore(car, change || null);
    box.insertBefore(note, change || null);
    koCar(car);
  }

  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try {
        koInject();
      } catch (e) {
        ctx.log.warn("kick off: " + (e && e.message));
      }
      try {
        mpInject();
      } catch (e) {
        ctx.log.warn("match preview: " + (e && e.message));
      }
    });
  };
  try {
    ctx.hooks.after("hub:render", () => queue());
  } catch (e) {
    ctx.log.warn("hub:render not found, the screens are watched instead");
  }
  for (const id of ["app", "office-root"]) {
    const root = document.getElementById(id);
    if (root) new MutationObserver(queue).observe(root, { childList: true, subtree: true });
  }
};

const PAGE_CSS = `
.cp-loading { padding: 30px 4px; color: var(--rlc-text-dim); }
.rlc-page:has(.cp-page) { max-width: none; }
.cp-page { display: grid; grid-template-rows: minmax(0, 1fr); gap: 16px; height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 150px); min-height: 360px; }
.cp-page.with-top { grid-template-rows: auto minmax(0, 1fr); }

/* the presets: the core's switch (in the page head's middle), + next to it, the menu on the right */
.cp-top-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-width: 0; }
.cp-top { display: flex; align-items: center; gap: 10px; min-width: 0; max-width: min(980px, 52vw); }
.cp-chips { flex-wrap: nowrap; min-width: 0; margin: 0; overflow-x: auto; scrollbar-width: none; }
.cp-chips::-webkit-scrollbar { display: none; }
.cp-chip { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 9px; max-width: 220px; white-space: nowrap; }
.cp-chip span { overflow: hidden; text-overflow: ellipsis; }
.cp-round { flex: none; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 1px solid rgba(255,255,255,.14); border-radius: 50%;
  background: rgba(12,14,20,.55); color: var(--rlc-text); font-size: 22px; font-weight: 300; line-height: 1; transition: border-color var(--rlc-speed), background var(--rlc-speed); }
.cp-round:hover:not([disabled]), .cp-round.gp-focus { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.06); }
.cp-round[disabled] { opacity: .45; cursor: default; }
.cp-live { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--rlc-gold); box-shadow: 0 0 0 3px rgba(229,180,83,.18); }
.rlc-pill.active .cp-live { background: var(--rlc-gold-ink); box-shadow: none; }

/* the two columns */
.cp-main { display: grid; grid-template-columns: minmax(0, 1fr) clamp(380px, 26vw, 500px); gap: 44px; min-height: 0; }
.cp-left { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.cp-stage { position: relative; flex: 1; min-height: 200px; border-radius: 26px;
  background: radial-gradient(ellipse 50% 34% at 50% 64%, rgba(229,180,83,.07), transparent 72%); }
.cp-stage-car { position: absolute; inset: 0; overflow: hidden; border-radius: 26px; }
.cp-stage-car.flat { display: grid; place-items: center; padding: 8% 12%; }
.cp-stage-car.flat svg { width: 100%; max-width: 760px; height: auto; }
.cp-flat { display: flex; gap: 10px; }
.cp-flat i { width: 80px; height: 80px; border-radius: 20px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.2); }
.cp-canvas { display: block; width: 100%; height: 100%; cursor: grab; touch-action: none; }
.cp-canvas.dragging { cursor: grabbing; }
.cp-teams { position: absolute; top: 16px; left: 16px; display: flex; gap: 4px; padding: 4px; border-radius: 999px; background: rgba(11,13,17,.62); border: 1px solid var(--rlc-line); }
.cp-team { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 14px; border: 0; border-radius: 999px; background: none; color: var(--rlc-text-dim); font-size: 13px; font-weight: 600; }
.cp-team i { width: 9px; height: 9px; border-radius: 50%; box-shadow: 0 0 0 1px rgba(255,255,255,.25); }
.cp-team:hover { color: var(--rlc-text); }
.cp-team.active { background: rgba(255,255,255,.1); color: var(--rlc-text); }
.cp-caption { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); max-width: calc(100% - 40px); padding: 9px 18px; border-radius: 999px;
  background: rgba(11,13,17,.72); border: 1px solid var(--rlc-line); color: var(--rlc-text-dim); font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cp-caption:not(.on) { display: none; }
.cp-caption b { color: var(--rlc-text); font-weight: 650; }
.cp-under { display: flex; align-items: center; gap: 24px; padding: 12px 8px 0; }
.cp-under-text { min-width: 0; flex: 1; }
.cp-name { font-size: 28px; font-weight: 750; letter-spacing: -.015em; line-height: 1.15; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-sum { margin-top: 6px; color: var(--rlc-text-dim); font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-act { flex: none; display: flex; align-items: center; gap: 12px; }
.cp-on { display: inline-flex; align-items: center; gap: 10px; height: 42px; padding: 0 18px; border-radius: 999px; border: 1px solid rgba(229,180,83,.35);
  background: var(--rlc-gold-soft); color: var(--rlc-gold-2); font-size: 14px; font-weight: 700; }
.cp-warns:empty { display: none; }
.cp-rl:empty { display: none; }
.cp-rl { display: flex; align-items: center; gap: 14px; margin: 12px 8px 0; }
.cp-rl .cp-switch { flex: 1; min-width: 0; margin: 0; }
.cp-rl .cp-switch.off { opacity: .6; }
.cp-rl .rlc-btn { flex: none; }
.cp-rl .rlc-btn.off { opacity: .6; }
.cp-warn { display: flex; align-items: center; gap: 14px; margin: 12px 8px 0; color: var(--rlc-text-dim); font-size: 13.5px; }
.cp-warn::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--rlc-gold); flex: none; }

/* right: the panel */
.cp-panel { display: flex; flex-direction: column; min-height: 0; padding: 12px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.cp-phead { display: flex; align-items: center; gap: 12px; min-height: 42px; padding: 2px 8px 6px; }
.cp-phead b { font-size: 17px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cp-phead .meta { margin-left: auto; text-align: right; font-size: 12.5px; }
.cp-back { flex: none; display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 1px solid var(--rlc-line-2); border-radius: 50%; background: none; color: var(--rlc-text-dim); }
.cp-back:hover { color: var(--rlc-text); background: rgba(255,255,255,.06); }
.cp-scroll { flex: 1; min-height: 0; overflow: auto; padding: 2px 4px 8px; }
.cp-scroll::-webkit-scrollbar { width: 8px; }
.cp-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.cp-pfoot { padding: 6px 2px 0; border-top: 1px solid var(--rlc-line); }
.cp-link { display: inline-flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; border-radius: 12px; background: none; color: var(--rlc-text-dim); font-size: 13.5px; font-weight: 600; text-align: left; }
.cp-link:hover, .cp-link.gp-focus { color: var(--rlc-text); background: rgba(255,255,255,.05); }

.cp-cats { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: minmax(46px, 1fr); gap: 6px; padding: 2px 2px 8px; overflow: auto; }
.cp-cat { display: flex; flex-direction: column; justify-content: center; gap: 4px; min-width: 0; padding: 6px 14px; border: 1px solid transparent; border-radius: 12px;
  background: rgba(255,255,255,.028); text-align: left; }
.cp-cat .k { color: var(--rlc-text-faint); font-size: 12px; font-weight: 600; line-height: 1.2; }
.cp-cat .v { display: flex; align-items: center; gap: 7px; min-width: 0; color: var(--rlc-text); font-size: 14px; font-weight: 650; line-height: 1.25; }
.cp-cat .v .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-cat .v.own { color: var(--rlc-text-dim); font-weight: 500; }
.cp-cat-pro { background: none; border-color: var(--rlc-line); border-style: dashed; }
.cp-cat .v svg { flex: none; color: var(--rlc-text-faint); }
.cp-it .chev { color: var(--rlc-text-faint); display: flex; }
.cp-cat:hover { background: rgba(255,255,255,.06); }
.cp-it:hover { background: rgba(255,255,255,.045); }
.cp-cat.gp-focus, .cp-it.gp-focus, .cp-link.gp-focus { box-shadow: none !important; border-color: rgba(229,180,83,.7); background: linear-gradient(90deg, rgba(229,180,83,.13), rgba(229,180,83,.03)); }
.cp-dot { flex: none; width: 12px; height: 12px; border-radius: 50%; box-shadow: 0 0 0 1px rgba(255,255,255,.28); }

.cp-searchbox { padding: 0 6px 8px; }
.cp-search { width: 100%; min-width: 0; height: 40px; border-radius: 12px; }
.cp-hint { padding: 0 10px 8px; color: var(--rlc-text-faint); font-size: 12.5px; line-height: 1.4; }
.cp-it { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 6px 10px; border: 1px solid transparent; border-radius: 12px;
  background: none; text-align: left; color: var(--rlc-text); }
.cp-it-name { flex: 1; min-width: 0; font-size: 14.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-it-name small { display: block; margin-top: 2px; color: var(--rlc-text-faint); font-size: 12.5px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
.cp-it-sub { flex: none; color: var(--rlc-text-faint); font-size: 12.5px; }
.cp-it.active .cp-it-name { color: var(--rlc-gold-2); }
.cp-check { flex: none; width: 18px; display: flex; color: var(--rlc-gold); }
.cp-tag { flex: none; padding: 2px 7px; border-radius: 999px; background: var(--rlc-gold-soft); color: var(--rlc-gold-2); font-size: 10.5px; font-weight: 750; letter-spacing: .04em; }
.cp-sw { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: #22262d; color: var(--rlc-text-faint); font: 700 12px var(--rlc-font-num); font-style: normal;
  box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }
.cp-list .cp-sw { width: 40px; height: 40px; margin: -4px 0; border-radius: 9px; }
.cp-sw.pic { width: 40px; height: 40px; margin: -4px 0; border-radius: 9px; background-color: #1a1d23; background-size: 88%; background-position: center; background-repeat: no-repeat; color: transparent; }
.cp-cat { position: relative; }
.cp-cat:has(.cp-cat-pic) { padding-right: 56px; }
.cp-cat-pic { position: absolute; right: 8px; top: 50%; width: 40px; height: 40px; transform: translateY(-50%); border-radius: 9px; background: #1a1d23 center / 88% no-repeat; }
.cp-cat-pic:not(.pic) { display: none; }
.cp-cat:has(.cp-cat-pic.pic) { padding-right: 56px; }
.cp-pic { position: absolute; right: 18px; bottom: 66px; z-index: 3; width: 176px; padding: 12px 12px 10px; border-radius: 18px; background: rgba(14,16,20,.86);
  border: 1px solid var(--rlc-line-2); box-shadow: 0 18px 40px rgba(0,0,0,.45); backdrop-filter: blur(6px); pointer-events: none; }
.cp-pic:not(.on) { display: none; }
.cp-pic-img { width: 152px; height: 152px; border-radius: 12px; background: #1a1d23 center / 92% no-repeat; }
.cp-pic-k { margin-top: 8px; color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.cp-pic-n { margin-top: 2px; color: var(--rlc-text); font-size: 13.5px; font-weight: 650; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-sw.own { background: none; box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.2); border-radius: 50%; }
.cp-sw.ball { border-radius: 50%; box-shadow: inset 0 -4px 8px rgba(0,0,0,.35), 0 0 0 1px rgba(255,255,255,.12); }
.cp-look { min-height: 58px; }
.cp-paints { padding: 2px 10px 12px; }
.cp-paints-h { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; color: var(--rlc-text-dim); font-size: 13px; font-weight: 600; }
.cp-paint-row { display: flex; flex-wrap: wrap; gap: 6px; }
.cp-pt { width: 24px; height: 24px; padding: 0; border: 2px solid transparent; border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.25); }
.cp-pt.none { background: repeating-linear-gradient(45deg, #2b3038 0 4px, #1c2027 4px 8px); }
.cp-pt.active { border-color: var(--rlc-gold); }
.cp-pt.gp-focus { box-shadow: 0 0 0 2px var(--rlc-bg), 0 0 0 4px var(--rlc-gold) !important; }
.cp-end { height: 1px; }

.cp-group { padding: 4px 8px 16px; }
.cp-group-h { margin: 6px 0 10px; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; }
.cp-group-in { margin: 10px 12px 6px; }
.cp-sws { display: grid; grid-template-columns: repeat(auto-fill, minmax(34px, 1fr)); gap: 8px; }
.cp-swb { aspect-ratio: 1; min-height: 34px; padding: 0; border: 2px solid transparent; border-radius: 10px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); }
.cp-swb.own { grid-column: span 2; aspect-ratio: auto; background: rgba(255,255,255,.04); color: var(--rlc-text-dim); font-size: 12px; font-weight: 700; }
.cp-swb.active { border-color: var(--rlc-gold); }
.cp-swb.gp-focus { box-shadow: 0 0 0 2px var(--rlc-bg), 0 0 0 4px var(--rlc-gold) !important; }
.cp-switch { display: flex; align-items: center; gap: 14px; width: calc(100% - 8px); margin: 0 4px 10px; padding: 12px 14px; border: 1px solid transparent; border-radius: 14px; background: rgba(255,255,255,.035); text-align: left; }
.cp-switch b { display: block; font-size: 14px; }
.cp-switch small { display: block; margin-top: 3px; color: var(--rlc-text-faint); font-size: 12.5px; line-height: 1.35; }
.cp-switch.gp-focus { box-shadow: none !important; border-color: rgba(229,180,83,.7); }
.cp-name-input { width: 100%; height: 44px; font-size: 16px; }

/* home card */
.cp-hc-wait { color: var(--rlc-text-faint); font-size: 13px; padding: 8px 0; }
.cp-hc { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 18px; align-items: center; }
.cp-hc-car { aspect-ratio: 2 / 1; border-radius: 16px; background: radial-gradient(ellipse 60% 45% at 50% 66%, rgba(229,180,83,.08), transparent 72%); }
.cp-hc-img { display: block; width: 100%; height: 100%; object-fit: contain; }
.cp-hc-info { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.cp-hc-name { font-size: 18px; font-weight: 750; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 2px; }
.cp-hc-row { display: flex; gap: 10px; font-size: 13px; min-width: 0; }
.cp-hc-row span { flex: none; width: 78px; color: var(--rlc-text-faint); }
.cp-hc-row b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-hc-row.dim { color: var(--rlc-text-faint); }
.cp-hc-note { color: var(--rlc-gold-2); font-size: 12.5px; }
.cp-hc-info .rlc-btn { align-self: flex-start; margin-top: 6px; }
/* the body on the stage when it is not the Octane: Rocket League's picture, else our placeholder */
.cp-stage-car.away { visibility: hidden; }
.cp-body { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 64px 8% 64px; pointer-events: none; }
.cp-body.on { display: flex; }
.cp-bodypic { position: relative; display: grid; place-items: center; background: center / contain no-repeat; }
.cp-bodypic .cp-sil { width: 100%; height: auto; max-height: 100%; }
.cp-bodypic.pic .cp-sil { display: none; }
.cp-body-img { width: min(62%, 520px); aspect-ratio: 2 / 1; }
.cp-body-img.pic { aspect-ratio: 1; width: min(46%, 380px); max-height: 100%; filter: drop-shadow(0 22px 30px rgba(0,0,0,.45)); }
.cp-body-name { color: var(--rlc-text-dim); font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.cp-hc-img.cp-bodypic, .cp-mp-img.cp-bodypic, .cp-ko-img.cp-bodypic { width: 100%; height: 100%; aspect-ratio: 2 / 1; }

/* a part's picture box: the picture, or the part's glyph as a clean placeholder */
.cp-pp { flex: none; position: relative; display: grid; place-items: center; width: 38px; height: 38px; border-radius: 9px; background: #1a1d23 center / 88% no-repeat;
  color: var(--rlc-text-faint); box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); font-style: normal; }
.cp-pp svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; opacity: .75; }
.cp-pp.pic svg { display: none; }
.cp-pp.small { width: 30px; height: 30px; border-radius: 8px; }
.cp-pp.small svg { width: 16px; height: 16px; }
.cp-pp.ball { border-radius: 50%; background: radial-gradient(circle at 32% 28%, rgba(255,255,255,.55) 0, transparent 34%), var(--cp-paint, #2463c9); color: rgba(255,255,255,.0); }
.cp-pp.cp-col { border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.25), inset 0 -5px 10px rgba(0,0,0,.25); }

/* the garage sheet under the car */
.cp-sheet { padding: 10px 8px 0; }
.cp-sheet:empty { display: none; }
.cp-sheet-h { display: flex; align-items: baseline; gap: 12px; margin: 0 2px 8px; }
.cp-sheet-h b { font-size: 12px; font-weight: 750; letter-spacing: .09em; text-transform: uppercase; color: var(--rlc-text-dim); }
.cp-sheet-h span { color: var(--rlc-text-faint); font-size: 12px; }
.cp-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 6px; max-height: 34vh; overflow: auto; }
.cp-tile { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 6px 10px 6px 6px; border: 1px solid transparent; border-radius: 12px; background: rgba(255,255,255,.03); text-align: left; color: var(--rlc-text); }
.cp-tile:hover { background: rgba(255,255,255,.06); }
.cp-tile.gp-focus { box-shadow: none !important; border-color: rgba(229,180,83,.7); background: linear-gradient(90deg, rgba(229,180,83,.13), rgba(229,180,83,.03)); }
.cp-tile-t { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.cp-tile-t small { color: var(--rlc-text-faint); font-size: 11px; font-weight: 600; }
.cp-tile-t b { font-size: 13px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-tile.dim .cp-tile-t b { color: var(--rlc-text-dim); font-weight: 550; }
.cp-tile-m { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 1px; font-size: 11.5px; color: var(--rlc-text-faint); min-width: 0; }
.cp-tile-m > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.cp-paint { display: inline-flex; align-items: center; gap: 5px; color: var(--rlc-text-dim); }
.cp-paint .cp-dot { width: 9px; height: 9px; }
.cp-from { font-style: italic; }
.cp-diff { display: inline-flex; align-items: center; gap: 5px; color: var(--rlc-text-dim); }
.cp-diff i { width: 8px; height: 8px; border-radius: 50%; background: #2463c9; }
.cp-diff.orange i { background: #e8761e; }

/* the panel's tabs: the parts, all presets */
.cp-ptabs .rlc-pills { margin: 0; }
.cp-ptab { height: 34px; padding: 0 14px; font-size: 13px; }

/* all presets at a glance */
.cp-ov { display: flex; flex-direction: column; gap: 10px; }
.cp-ov-card { display: flex; flex-direction: column; gap: 10px; width: 100%; padding: 12px; border: 1px solid var(--rlc-line); border-radius: 16px; background: rgba(255,255,255,.025); text-align: left; color: var(--rlc-text); }
.cp-ov-card:hover { background: rgba(255,255,255,.05); }
.cp-ov-card.editing { border-color: rgba(255,255,255,.22); }
.cp-ov-card.live { box-shadow: inset 3px 0 0 var(--rlc-gold); }
.cp-ov-card.gp-focus { box-shadow: none !important; border-color: rgba(229,180,83,.7); }
.cp-ov-h { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cp-ov-h b { font-size: 15.5px; font-weight: 750; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-ov-on { display: inline-flex; align-items: center; gap: 7px; padding: 3px 10px; border-radius: 999px; background: var(--rlc-gold-soft); color: var(--rlc-gold-2); font-size: 11.5px; font-weight: 750; }
.cp-ov-on .cp-live { width: 6px; height: 6px; }
.cp-ov-ed { margin-left: auto; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 600; }
.cp-ov-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; }
.cp-ov-cell { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cp-ov-cell > span { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
.cp-ov-cell small { color: var(--rlc-text-faint); font-size: 10.5px; font-weight: 600; }
.cp-ov-cell b { font-size: 12.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-ov-cell .cp-paint { font-size: 11px; }
.cp-ov-cell.dim b { color: var(--rlc-text-faint); font-weight: 500; }
.cp-ov-diff { display: flex; flex-wrap: wrap; gap: 4px 12px; padding-top: 8px; border-top: 1px solid var(--rlc-line); font-size: 12px; color: var(--rlc-text-dim); }
.cp-ov-diff small, .cp-ov-col small { color: var(--rlc-text-faint); font-size: 10.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.cp-ov-diff small { flex-basis: 100%; color: #e8761e; }
.cp-ov-cols { display: flex; flex-wrap: wrap; gap: 6px 16px; padding-top: 8px; border-top: 1px solid var(--rlc-line); }
.cp-ov-col { display: inline-flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 600; }
.cp-ov-col.dim { color: var(--rlc-text-faint); font-weight: 500; }
.cp-ov-col .cp-dot { background: repeating-linear-gradient(45deg, #2b3038 0 3px, #1c2027 3px 6px); }

/* home card: every part */
.cp-hc-parts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 10px; }
.cp-hc-part { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cp-hc-part > span { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
.cp-hc-part small { color: var(--rlc-text-faint); font-size: 10.5px; }
.cp-hc-part b { font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-hc-part.dim b { color: var(--rlc-text-dim); font-weight: 500; }
`;
