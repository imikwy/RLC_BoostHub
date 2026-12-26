"use strict";

/**
 * World plus (main process).
 *
 * Packs (lib/packs.js) bring orgs, players, staff and pictures. When a career is made, the game's real data
 * is copied and the packs are merged into the copy (lib/merge.js); the game then builds the career from it as usual.
 * The game's own shared data object is never changed.
 *
 * Game parts used (hooks, all undone when the plugin stops):
 *   engine:clubPreview      the new-career screen lists the merged world (new orgs, corrected rosters and logos)
 *   main:worldEditorBase, main:worldEditorFreeAgents, main:worldContext, world:checkWorld, world:applyWorld
 *                           the World editor and its worlds know every club of the packs (lib/worlds.js)
 *   engine:generateLeague   the career is made from the merged world (same copy as the screen showed)
 *   league:knownFollowers   while a career is made: followers a pack knows
 *   league:newClubManager   club coaches from the packs' staff when the game makes up a new one
 *   league:eventField       regions with more than 16 orgs: a fair qualifier for the opens (lib/qualifier.js)
 *   league:handleFor        Y handles from the packs (careers made with packs only)
 * Read only: main worlds() (the game's picture store), league freeAgentList, REAL_ABBREV, softenTop,
 * careerStartFor, rankingPoints, managerNamesInUse, EVENT_FIELD; main realFor / defaultRosterYear for the preview.
 *
 * Service "world-plus": staffName(used, rand), profileOf(name), orgProfile(name), packs(), report(state).
 */

const fs = require("fs");
const path = require("path");
const { loadPacks, categoriesPresent, CATEGORIES, playerCategory } = require("./lib/packs");
const { mergeWorld, buildIndex, yHandle } = require("./lib/merge");
const { qualifierField, qualifierNeed, rememberedField, FIELD } = require("./lib/qualifier");
const { ArtBank, PLACEHOLDER } = require("./lib/art");
const { fold, hash32, artKey } = require("./lib/util");
const CREST = require("./lib/crest");
const PORTRAIT = require("./lib/portrait");
const mine = require("./lib/mine");
const WORLDS = require("./lib/worlds");

module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ applied: false, packs: [], categories: [], mode: null, report: null, fields: {} }),
  });

  let electron = null;
  try {
    electron = require("electron");
  } catch (e) {
    electron = null;
  }

  // ------------------------------------------------------------------ folders and packs

  /** <install>\data\world-plus: the game's user data folder, next to the core's own data (rlc-core) */
  function userDir() {
    if (process.env.RLC_WORLD_PLUS_DIR) return process.env.RLC_WORLD_PLUS_DIR;
    try {
      if (electron && electron.app) return path.join(electron.app.getPath("userData"), "world-plus");
    } catch (e) {
      /* not ready */
    }
    return null;
  }
  function packDirs() {
    const dirs = [{ path: path.join(ctx.dir, "packs"), source: "builtin" }];
    const u = userDir();
    if (u) dirs.push({ path: u, source: "user" });
    return dirs;
  }

  let loaded = { packs: [], problems: [] };
  let present = [];
  let index = null;
  /** real object -> { sig, result } */
  let cache = new WeakMap();

  function reload() {
    try {
      loaded = loadPacks(packDirs());
    } catch (e) {
      ctx.log.error("packs could not be read:", e);
      loaded = { packs: [], problems: [] };
    }
    present = categoriesPresent(loaded.packs);
    index = null;
    cache = new WeakMap();
    for (const p of loaded.problems) {
      for (const e of p.errors) ctx.log.warn(`pack ${path.basename(p.file)} not used: ${e.en}`);
      for (const w of p.warnings.slice(0, 20)) ctx.log.info(`pack ${path.basename(p.file)}: ${w.en}`);
      if (p.warnings.length > 20) ctx.log.info(`pack ${path.basename(p.file)}: ${p.warnings.length - 20} more notes`);
    }
    ctx.log.info(`${loaded.packs.length} pack(s): ${loaded.packs.map((p) => `${p.pack.manifest.id} ${p.pack.manifest.version}`).join(", ") || "none"}`);
    describeSettings();
    preloadArt();
  }

  // ------------------------------------------------------------------ settings

  const S = (key, fallback) => {
    try {
      const v = ctx.settings.get(key);
      return v === undefined || v === null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  };
  function categoriesOn() {
    return CATEGORIES.filter((c) => present.includes(c.id) && S("cat." + c.id, c.id === "rl-active" || c.id === "custom")).map((c) => c.id);
  }
  const active = () => loaded.packs.length > 0 && categoriesOn().length > 0;

  /** the category switches show only when a pack of them is there; their text names the packs and their sources */
  function describeSettings() {
    try {
      const defs = (ctx.manifest.settings || []).map((d) => JSON.parse(JSON.stringify(d)));
      for (const d of defs) {
        if (!d.key.startsWith("cat.")) continue;
        const cat = d.key.slice(4);
        d.hidden = !present.includes(cat);
        const packs = loaded.packs.filter((e) => e.pack.manifest.category === cat || e.pack.players.some((p) => playerCategory(e.pack.manifest.category, p) === cat));
        if (packs.length) {
          const line = (e, lang) => {
            const m = e.pack.manifest;
            const s = m.source || {};
            return `${m.name[lang] || m.name.en} ${m.version}${m.date ? ` (${m.date})` : ""}: ${s.name || "?"}, ${s.licence || "?"}${s.attribution ? ". " + s.attribution : ""}`;
          };
          d.description = {
            de: `Packs: ${packs.map((e) => line(e, "de")).join(" · ")}`,
            en: `Packs: ${packs.map((e) => line(e, "en")).join(" · ")}`,
          };
        }
      }
      const bad = loaded.problems.filter((p) => p.errors.length);
      const modeDef = defs.find((d) => d.key === "mode");
      if (modeDef && bad.length) {
        const de = bad.map((p) => `${path.basename(p.file)}: ${p.errors[0].de}`).join(" · ");
        const en = bad.map((p) => `${path.basename(p.file)}: ${p.errors[0].en}`).join(" · ");
        modeDef.description = { de: `${(modeDef.description && modeDef.description.de) || ""} Nicht geladen: ${de}`.trim(), en: `${(modeDef.description && modeDef.description.en) || ""} Not loaded: ${en}`.trim() };
      }
      ctx.settings.define(defs);
    } catch (e) {
      ctx.log.warn("settings text: " + e.message);
    }
  }

  // ------------------------------------------------------------------ pictures

  const assets = path.join(ctx.dir, "..", "..", "assets", "misc");
  const art = new ArtBank({
    worlds: () => {
      const w = ctx.game.get("main", "worlds");
      return typeof w === "function" ? w() : null;
    },
    nativeImage: electron && electron.nativeImage,
    log: ctx.log,
    placeholders: { logo: path.join(assets, "org-placeholder.png"), silhouette: path.join(assets, "player-silhouette.png") },
    // crests are drawn by the game window (it has a canvas): it sends each one back as "crestDrawn"
    draw: (list) => ctx.ui.push("crests", list),
  });
  /** the key of a club's crest picture: the same for the same name (and crest version) */
  const crestKey = (name) => artKey("world-plus", "crest", CREST.VERSION, fold(name));
  /** a club without a logo of its own: its crest (registered to be drawn), its colours and tag */
  function crestFor(name, used, look) {
    const spec = CREST.crestSpec(name, used);
    if (look && look.colors) {
      // the club's real colours (and tag) from the pack: the same picture the editor makes for this look
      const t = { name, abbrev: look.abbrev || spec.tag, colors: look.colors };
      const own = lookSpec(t);
      return { key: art.registerCrest(lookKey(t), own), colors: own.colors, tag: own.tag };
    }
    if (look && look.abbrev) spec.tag = String(look.abbrev).slice(0, 5);
    const key = art.registerCrest(crestKey(name), spec);
    return { key, colors: spec.colors, tag: spec.tag };
  }
  /** the crest of a club whose name, tag or colours were changed by hand (the editor): a picture of its own per look */
  const lookKey = (t) => artKey("world-plus", "crest", CREST.VERSION, fold(t.name), t.abbrev || "", (t.colors || []).join());
  function lookSpec(t) {
    const spec = CREST.crestSpec(t.name, []);
    if (t.abbrev) spec.tag = String(t.abbrev).slice(0, 5);
    if (Array.isArray(t.colors) && t.colors.length >= 2) spec.colors = t.colors.slice(0, 2);
    spec.text = CREST.light(spec.colors[0]) ? "#111318" : "#ffffff";
    return spec;
  }
  /** a player without a photo: his drawn portrait (the same for the same name) */
  const portraitKey = (name) => artKey("world-plus", "portrait", PORTRAIT.VERSION, String(name || "").trim().toLowerCase());
  const portraitFor = (name) => art.registerCrest(portraitKey(name), PORTRAIT.portraitSpec(name));
  /** does this club wear one of our crests (not a real logo) */
  const wearsCrest = (t) => !!t && (t.logo === "custom:" + crestKey(t.name) || t.logo === "custom:" + lookKey(t));
  /** the crests a career's clubs wear and its players' drawn portraits (after a restart the bank knows them again; their pictures are drawn when missing) */
  function crestsOf(state) {
    for (const p of (state && state.players) || []) if (p && p.name && p.customPhoto && String(p.customPhoto).replace(/^custom:/, "") === portraitKey(p.name)) portraitFor(p.name);
    for (const t of (state && state.teams) || []) {
      if (t && typeof t.logo === "string" && t.logo === "custom:" + lookKey(t)) {
        art.registerCrest(lookKey(t), lookSpec(t));
        continue;
      }
      if (!t || typeof t.logo !== "string" || t.logo !== "custom:" + crestKey(t.name)) continue;
      const spec = CREST.crestSpec(t.name, []);
      if (t.abbrev) spec.tag = String(t.abbrev).slice(0, 5);
      if (Array.isArray(t.colors) && t.colors.length >= 2) spec.colors = t.colors.slice(0, 2);
      art.registerCrest(crestKey(t.name), spec);
    }
  }
  ctx.actions.register("crestDrawn", (q) => {
    const list = Array.isArray(q && q.list) ? q.list.slice(0, 200) : [];
    let n = 0;
    for (const c of list) if (c && art.crestDrawn(String(c.key || ""), c.url)) n++;
    // the game draws its screens again, so the new pictures show
    if (n) ctx.ui.push("crestsWritten", { n });
    return { ok: true, written: n };
  });
  const photosOn = () => S("photos", true) !== false;

  /** write every picture of the switched-on packs in the background, so the new-career screen has them */
  let preloadTimer = null;
  function preloadArt() {
    if (preloadTimer) clearTimeout(preloadTimer);
    preloadTimer = setTimeout(() => {
      preloadTimer = null;
      if (!active() || !photosOn()) return;
      const keys = [PLACEHOLDER.logo, PLACEHOLDER.silhouette];
      const cats = new Set(categoriesOn());
      for (const e of loaded.packs) {
        const packOn = cats.has(e.pack.manifest.category);
        if (packOn) for (const o of e.pack.orgs) if (o.logo) keys.push(art.register(e, o.logo));
        for (const p of e.pack.players) if (p.photo && cats.has(playerCategory(e.pack.manifest.category, p))) keys.push(art.register(e, p.photo));
      }
      art.ensure(keys);
    }, 8000);
  }

  // ------------------------------------------------------------------ the merged world

  const league = (name) => ctx.game.get("league", name);
  function call(name, ...args) {
    const fn = league(name);
    try {
      return typeof fn === "function" ? fn(...args) : undefined;
    } catch (e) {
      return undefined;
    }
  }
  function signature(onDate) {
    return JSON.stringify([
      categoriesOn(),
      S("mode", "expand"),
      S("maxPerRegion", 128),
      S("freeAgents", true),
      S("maxFreeAgents", 400),
      S("removeCreators", true),
      S("dropped", "free"),
      photosOn(),
      S("portraits", true),
      S("respectWorlds", true),
      S("staffNames", true),
      onDate,
      loaded.packs.map((e) => `${e.pack.manifest.id}@${e.pack.manifest.version}@${e.file}`),
    ]);
  }
  /** the day the career starts: the same for the new-career screen and the career, so both show one world */
  function startDay(real) {
    const year = Number(real && real.season) || 2026;
    const d = call("careerStartFor", year);
    return typeof d === "string" ? d : (real && real.fetched) || null;
  }
  function usedTags() {
    const map = league("REAL_ABBREV");
    return new Set(map && typeof map === "object" ? Object.values(map).map(String) : []);
  }
  /** does the game have this logo file (its data\logos, inside app.asar)? null when the folder is unknown */
  function logoExists() {
    const dir = ctx.game.get("main", "LOGO_SRC");
    if (typeof dir !== "string" || !fs.existsSync(dir)) return null;
    return (file) => {
      try {
        return fs.existsSync(path.join(dir, String(file)));
      } catch (e) {
        return true;
      }
    };
  }
  function hubFreeAgents(real) {
    const list = call("freeAgentList", { rosterYear: Number(real && real.season) || 2026 });
    return Array.isArray(list) ? list.map((f) => ({ handle: f.handle, rating: f.rating })) : [];
  }

  /** worlds of the World editor that were made from the merged world -> { real, report } */
  const worldMade = new WeakMap();

  /** the merged copy of a real-data object (cached per object and settings), or null when nothing is switched on */
  function mergedFor(real) {
    if (!real || typeof real !== "object" || !Array.isArray(real.regions) || !active()) return null;
    // a world of the World editor: made from the merged world, so everything is in it already
    if (worldMade.has(real)) return worldMade.get(real);
    const onDate = startDay(real);
    const sig = signature(onDate);
    const hit = cache.get(real);
    if (hit && hit.sig === sig) return hit.result;
    const soften = league("softenTop");
    const result = mergeWorld(real, loaded.packs, {
      categories: categoriesOn(),
      mode: S("mode", "expand"),
      maxPerRegion: S("maxPerRegion", 128),
      freeAgents: S("freeAgents", true),
      maxFreeAgents: S("maxFreeAgents", 400),
      removeCreators: S("removeCreators", true),
      dropped: S("dropped", "free"),
      photos: photosOn(),
      respectCustom: S("respectWorlds", true),
      coaches: S("staffNames", true),
      onDate,
      art: (entry, rel) => art.register(entry, rel),
      crest: (name, used, look) => crestFor(name, used, look),
      portrait: S("portraits", true) !== false ? portraitFor : null,
      placeholderLogo: PLACEHOLDER.logo,
      silhouette: PLACEHOLDER.silhouette,
      hubFreeAgents: hubFreeAgents(real),
      usedTags: usedTags(),
      soften: typeof soften === "function" ? (r) => soften(r) : null,
      logoExists: logoExists(),
    });
    cache.set(real, { sig, result });
    const r = result.report;
    ctx.log.info(`world: ${r.corrected.length} orgs corrected, ${r.replaced.length} replaced, ${r.added.length} added, ${r.creators.length} creators off pro rosters, ${r.moved.length} moves, ${r.dropped.length} dropped, ${r.freeAgents} free agents, ${r.fillers} made-up players`);
    if (r.defunctKept.length) ctx.log.info(`no replacement in the packs for: ${r.defunctKept.join(", ")}`);
    return result;
  }
  function idx() {
    if (!index) index = buildIndex(loaded.packs, categoriesOn());
    return index;
  }
  const teamNames = (real) => new Set((real.regions || []).flatMap((r) => (r.teams || []).map((t) => fold(t.name))));

  // ------------------------------------------------------------------ career data

  /** the loaded career, when it was made with packs */
  let appliedState = null;
  /** fold(name) -> Y handle, for the loaded career */
  let yMap = null;
  /** a career is being made right now */
  let generating = null;

  const applied = (state) => !!(state && store.has(state) && store.get(state).applied);

  function afterNew(state, m) {
    const data = store.get(state);
    data.applied = true;
    data.packs = loaded.packs.map((e) => ({ id: e.pack.manifest.id, version: e.pack.manifest.version }));
    data.categories = categoriesOn();
    data.mode = S("mode", "expand");
    const r = m.report;
    data.report = {
      corrected: r.corrected.length,
      replaced: r.replaced.slice(0, 40),
      added: r.added.slice(0, 80).map((a) => a.name),
      creators: r.creators.slice(0, 40).map((c) => c.name),
      freeAgents: r.freeAgents,
      fillers: r.fillers,
    };
    if (S("yProfiles", true) !== false) {
      for (const t of state.teams || []) {
        const o = t && idx().orgs.get(fold(t.name));
        if (o && o.y && !t.handle) t.handle = o.y.toLowerCase();
      }
    }
    if (photosOn()) art.ensure(ArtBank.keysOf(m.real, state));
  }

  function useCareer(state) {
    appliedState = applied(state) ? state : null;
    yMap = null;
    // crests the editor gave clubs, in every career (made with packs or not)
    if (state && !appliedState) {
      crestsOf(state);
      art.ensure(ArtBank.keysOf(null, state));
    }
    if (!appliedState) return;
    if (S("yProfiles", true) !== false) {
      yMap = new Map();
      for (const [k, p] of idx().players) if (p.y) yMap.set(k, p.y.toLowerCase());
    }
    if (photosOn()) {
      // pictures of this career that are not on disk (a new install, a cleaned folder): written again
      for (const e of loaded.packs) {
        for (const o of e.pack.orgs) if (o.logo) art.register(e, o.logo);
        for (const p of e.pack.players) if (p.photo) art.register(e, p.photo);
      }
      crestsOf(state);
      art.ensure(ArtBank.keysOf(null, state));
    }
  }
  ctx.events.on("game:career-loaded", ({ state }) => useCareer(state));
  ctx.events.on("game:career-closed", () => useCareer(null));
  ctx.settings.onChange(() => {
    index = null;
    if (appliedState) useCareer(appliedState);
    preloadArt();
  });

  // ------------------------------------------------------------------ hooks

  const hook = (id, kind, fn, opts) => {
    if (!ctx.hooks.has(id)) {
      ctx.log.warn(`game part not found: ${id}`);
      return false;
    }
    ctx.hooks[kind](id, fn, opts);
    return true;
  };

  hook(
    "engine:clubPreview",
    "around",
    (next, real, ...rest) => {
      let m = null;
      try {
        m = mergedFor(real);
      } catch (e) {
        ctx.log.error("world merge failed (new-career screen keeps the game's world):", e);
      }
      if (m && photosOn()) art.ensure(ArtBank.keysOf(m.real));
      return next(m ? m.real : real, ...rest);
    },
    { anyCareer: true }
  );

  // the World editor: every club of the packs is in its lists, and a world is made from all of them
  /** the merged world of a year, null when the packs are off or something fails (then the game's own 16 stay) */
  const mergedOr = (/** @type {any} */ real) => {
    try {
      return mergedFor(real);
    } catch (e) {
      ctx.log.error("world merge failed (the World editor keeps the game's clubs):", e);
      return null;
    }
  };
  let inEditor = false;
  if (["main:realFor", "main:worldEditorBase", "main:worldEditorFreeAgents", "main:worldContext", "world:checkWorld", "world:applyWorld"].every((id) => ctx.hooks.has(id))) {
    const any = { anyCareer: true };
    ctx.hooks.around("main:realFor", (next, ...a) => {
      const real = next(...a);
      const m = inEditor ? mergedOr(real) : null;
      return m ? m.real : real;
    }, any);
    const listed = (/** @type {any} */ next, /** @type {any[]} */ a, /** @type {(list: any[], real: any) => any} */ dress) => {
      const m = mergedOr(ctx.game.get("main", "realFor")(a[0] || 2026));
      if (!m) return next(...a);
      inEditor = true;
      try {
        return dress(next(...a), m.real);
      } finally {
        inEditor = false;
      }
    };
    ctx.hooks.around("main:worldEditorBase", (next, ...a) => {
      return listed(next, a, (list, real) => {
        if (photosOn()) art.ensure(ArtBank.keysOf(real));
        return WORLDS.dress(list, real);
      });
    }, any);
    ctx.hooks.around("main:worldEditorFreeAgents", (next, ...a) => listed(next, a, WORLDS.dressFree), any);
    ctx.hooks.around("main:worldContext", (next, world, ...a) => {
      const c = next(world, ...a);
      const year = Number(world && world.rosterYear) || 2026;
      const m = mergedOr((c.bases && c.bases[year]) || c.base);
      if (!m) return c;
      return { ...c, base: m.real, bases: { ...c.bases, [year]: m.real }, market: WORLDS.marketOf(c.market, m.real), plus: m };
    }, any);
    ctx.hooks.around("world:checkWorld", (next, world, c, ...a) => next(c && c.plus ? WORLDS.follow(world, c.base, c.market, c.plus.report.replaced) : world, c, ...a), any);
    ctx.hooks.around("world:applyWorld", (next, real, world, market, ...a) => {
      const m = world ? mergedOr(real) : null;
      if (!m) return next(real, world, market, ...a);
      const out = WORLDS.finish(next(m.real, world, market, ...a), m.real);
      worldMade.set(out, { real: out, report: m.report });
      return out;
    }, any);
  } else ctx.log.warn("the game's World editor has changed: it shows the game's own clubs only");

  hook(
    "engine:generateLeague",
    "around",
    (next, opts, ...rest) => {
      if (!opts || !opts.real || opts.historical) return next(opts, ...rest); // (an RLCS History career brings its own clubs)
      let m = null;
      try {
        m = mergedFor(opts.real);
      } catch (e) {
        ctx.log.error("world merge failed (the career uses the game's world):", e);
      }
      if (!m) return next(opts, ...rest);
      if (opts.teamName && !teamNames(m.real).has(fold(opts.teamName))) {
        ctx.log.warn(`"${opts.teamName}" is not in the merged world (settings changed?): the career uses the game's world`);
        return next(opts, ...rest);
      }
      generating = m;
      let state;
      try {
        state = next({ ...opts, real: m.real }, ...rest);
      } finally {
        generating = null;
      }
      if (state && typeof state === "object") {
        try {
          afterNew(state, m);
        } catch (e) {
          ctx.log.error("after the new career:", e);
        }
      }
      return state;
    },
    { anyCareer: true, priority: 50 }
  );

  if (ctx.hooks.has("league:knownFollowers")) {
    ctx.hooks.around(
      "league:knownFollowers",
      (next, name, ...rest) => {
        if (generating) {
          const p = idx().players.get(fold(name));
          if (p && p.followers != null) return Math.max(0, Math.round(p.followers));
        }
        return next(name, ...rest);
      },
      { anyCareer: true }
    );
  }

  hook(
    "league:newClubManager",
    "around",
    (next, state, team, name, ...rest) => {
      if (!name && team && S("staffNames", true) !== false && (generating || applied(state))) {
        try {
          name = pickCoach(state, team) || name;
        } catch (e) {
          ctx.log.debug("coach name: " + e.message);
        }
      }
      return next(state, team, name, ...rest);
    },
    { anyCareer: true }
  );
  function pickCoach(state, team) {
    const staff = idx().staff.filter((s) => s.role === "coach" || s.role === "manager");
    if (!staff.length) return null;
    const inUse = call("managerNamesInUse", state);
    const used = new Set([...(inUse instanceof Set ? inUse : [])].map(fold));
    for (const p of state.players || []) if (p && p.name) used.add(fold(p.name));
    const free = staff.filter((s) => !used.has(fold(s.name)));
    if (!free.length) return null;
    return free[hash32(`${team.id}:${state.managerSeq || 0}:${state.currentDate || ""}`) % free.length].name;
  }

  /**
   * An Open of a region with more than 16 orgs (the game's field): what decides its field. null for anything else.
   * -> { region, key, size, slots, rows (for qualifier.js), data (the career's memory), user (the user's club in
   *    this region, or null), userRegion }
   */
  function openPlan(state, ev, regionId) {
    if (!ev || ev.kind !== "open" || !state || state.historical || !Array.isArray(state.teams)) return null;
    const region = regionId || state.userRegion;
    if (!region) return null;
    // the team of a free agent (Road to Pro) is no club: it plays the Opens in its own scene, from the open bracket on
    const teams = state.teams.filter((t) => t && t.region === region && !t.national && !t.rlcFreeAgent);
    const size = Number(league("EVENT_FIELD")) || FIELD;
    if (teams.length <= size) return null;
    const data = store.get(state);
    data.fields = data.fields && typeof data.fields === "object" ? data.fields : {};
    const key = `${ev.id == null ? "" : ev.id}|${ev.name || ""}|${ev.startDate || ""}|${ev.split == null ? "" : ev.split}`;
    const ratings = new Map();
    for (const p of state.players || []) {
      if (!p || p.retired || p.teamId == null || p.teamId < 0) continue;
      if (!ratings.has(p.teamId)) ratings.set(p.teamId, []);
      ratings.get(p.teamId).push(Number(p.rating) || 0);
    }
    const strength = (id) => {
      const top = (ratings.get(id) || []).sort((a, b) => b - a).slice(0, 3);
      return top.length ? top.reduce((sum, r) => sum + r, 0) / top.length : 0;
    };
    const last = state.lastRanking && typeof state.lastRanking === "object" ? state.lastRanking : {};
    const rows = teams.map((t) => ({ id: t.id, points: Number(call("rankingPoints", state, t.id)) || 0, last: Number(last[t.id]) || 0, strength: strength(t.id) }));
    const user = teams.some((t) => t.id === state.userTeamId) ? state.userTeamId : null;
    return { region, key, size, slots: S("qualifierSlots", 4), rows, data, user, userRegion: region === state.userRegion };
  }

  // ---- the played qualifier: the user's club outside the seeded places plays for the Open's last places
  const QUAL_DAYS_BEFORE = 3; // the qualifier ends this many days before the Open
  const addDays = (d, n) => {
    const x = new Date(`${d}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  };
  const QUAL_MAX = 64; // clubs in a qualifier at most (the tournaments' biggest field)
  const tournaments = () => (ctx.services.has("tournaments") ? ctx.services.get("tournaments") : null);
  const playedOn = () => S("playedQualifier", true) !== false;
  /** the qualifier of an Open (data.quals[key]): { status: "waiting" | "running" | "done" | "none", through, lost } */
  function qualOf(plan) {
    plan.data.quals = plan.data.quals && typeof plan.data.quals === "object" ? plan.data.quals : {};
    return plan.data.quals[plan.key] || null;
  }

  /**
   * The game draws an Open once every event before it is over. When the user's club has to qualify, the draw waits
   * for the qualifier (made here through the tournaments plugin, played in the days before the Open). Without the
   * tournaments plugin, without free days or on the day before the Open it is drawn as before (your club in).
   */
  hook("league:eventDrawable", "around", (next, state, ev, ...rest) => {
    const ok = next(state, ev, ...rest);
    if (!ok) return ok;
    try {
      if (!playedOn() || !state || !state.currentDate) return ok;
      const plan = openPlan(state, ev, null);
      if (plan && plan.userRegion && plan.user == null) {
        // a qualifier made for that team by a version before is called off before it begins
        const made = qualOf(plan), svc = made && made.status === "running" ? tournaments() : null;
        if (svc && typeof svc.dropOpenQualifier === "function" && svc.dropOpenQualifier(state, plan.key)) plan.data.quals[plan.key] = { status: "none", why: "no club" };
      }
      if (!plan || plan.user == null || !plan.userRegion) return ok;
      let q = qualOf(plan);
      if (q && (q.status === "done" || q.status === "none")) return ok;
      const today = state.currentDate;
      const lastDay = ev.startDate ? addDays(ev.startDate, -1) : today;
      const svc = tournaments();
      if (!q) {
        const need = qualifierNeed({ teams: plan.rows, size: plan.size, slots: plan.slots, userTeamId: plan.user });
        if (!need.need) {
          plan.data.quals[plan.key] = { status: "none", why: "seeded" };
          return ok;
        }
        // a career being made (not the loaded one yet): the qualifier is made on its first day
        if (generating || (ctx.game && typeof ctx.game.state === "function" && ctx.game.state() !== state)) return false;
        let pool = need.pool.slice(0, QUAL_MAX);
        if (!pool.includes(plan.user)) pool = pool.slice(0, QUAL_MAX - 1).concat(plan.user);
        const made = svc && typeof svc.openQualifier === "function" ? svc.openQualifier(state, { key: plan.key, open: ev.name || "Open", openDate: ev.startDate, teams: pool, through: need.slots, direct: need.direct.length, bestOf: 5, daysBefore: QUAL_DAYS_BEFORE }) : null;
        q = plan.data.quals[plan.key] = made ? { status: "running", id: made.id, pool } : { status: "none", why: svc ? "no days" : "no tournaments" };
        ctx.log.info(`${ev.name}: ${made ? `your club plays the open qualifier (${made.startDate} to ${made.endDate})` : `no played qualifier (${q.why}), your club is in`}`);
        if (!made) return ok;
      }
      const res = svc && typeof svc.openQualifierResult === "function" ? svc.openQualifierResult(state, plan.key) : null;
      if (res && res.status === "done") {
        q.status = "done";
        q.through = res.through;
        q.lost = (q.pool || []).filter((id) => !res.through.includes(id));
        return ok;
      }
      if (!res || res.status === "cancelled" || today >= lastDay) {
        // the qualifier is gone or not over in time: drawn as before, your club in
        q.status = "none";
        q.why = !res || res.status === "cancelled" ? "gone" : "late";
        return ok;
      }
      return false;
    } catch (e) {
      ctx.log.warn("open qualifier: " + e.message);
      return ok;
    }
  });

  hook("league:eventField", "around", (next, state, ev, regionId, ...rest) => {
    const res = next(state, ev, regionId, ...rest);
    try {
      const plan = openPlan(state, ev, regionId);
      if (!plan) return res;
      const q = plan.userRegion ? qualOf(plan) : null;
      const played = q && q.status === "done" && (q.through || []).every((id) => plan.rows.some((t) => t.id === id)) ? q.through || [] : null;
      const exist = new Set(plan.rows.map((t) => t.id));
      // a club of this field was closed since (the editor) and the Open is drawn again: another club gets its place
      const kept = plan.data.fields[plan.region];
      if (Array.isArray(kept) && ev.stage === "pending") plan.data.fields[plan.region] = kept.filter((x) => !x || x.key !== plan.key || x.ids.every((id) => exist.has(id)));
      const ids = rememberedField(plan.data.fields, plan.region, plan.key, (history) =>
        qualifierField({ teams: plan.rows, size: plan.size, slots: plan.slots, userTeamId: plan.user, key: plan.key, history, played, lost: played ? q.lost || [] : null }).ids
      );
      const field = ids.filter((id) => exist.has(id));
      return field.length >= Math.min(4, plan.size) ? field : res;
    } catch (e) {
      ctx.log.warn("qualifier: " + e.message);
      return res;
    }
  });

  if (ctx.hooks.has("league:handleFor")) {
    ctx.hooks.around(
      "league:handleFor",
      (next, name, ...rest) => {
        if (yMap) {
          const h = yMap.get(fold(name));
          if (h) return h;
        }
        return next(name, ...rest);
      },
      { anyCareer: true }
    );
  }

  // ------------------------------------------------------------------ service

  ctx.services.provide("world-plus", {
    /** the career setup: an org of your own ("My world"), saved like the editor saves it; { ok, error, message } */
    saveOwnOrg: (q) => saveMineOrg(q),
    /** the editor: a drawn crest in a club's own tag and colours ("custom:<key>"), and does it wear one of ours */
    crest(t) {
      const key = art.registerCrest(lookKey(t), lookSpec(t));
      art.ensure([key]);
      return "custom:" + key;
    },
    wearsCrest: (t) => wearsCrest(t),
    /** a drawn portrait for a player without a photo: its key (player.customPhoto) */
    portrait: (name) => portraitFor(name),
    /** is World plus on for new careers (an org of your own needs it) */
    activeForNew: () => !!active(),
    /** a staff name from the packs that `used` does not have yet, or null (the caller then uses its own pool) */
    staffName(used, rand = Math.random) {
      if (S("staffNames", true) === false || !active()) return null;
      const taken = new Set([...(used || [])].map(fold));
      // your own staff first (My world), then the packs' names
      const own = ownStaffList().filter((x) => !x.team && !taken.has(fold(x.name)));
      if (own.length) return own[Math.floor(rand() * own.length)].name;
      const free = idx().staff.filter((s) => !taken.has(fold(s.name)));
      return free.length ? free[Math.floor(rand() * free.length)].name : null;
    },
    /** your own staff of a role (My world) not taken yet: names the player's own staff market offers first */
    ownStaff(role, used = []) {
      if (!active()) return [];
      const taken = new Set([...(used || [])].map(fold));
      return ownStaffList()
        .filter((x) => !x.team && x.role === role && !taken.has(fold(x.name)))
        .map((x) => ({ name: x.name, role: x.role, nation: x.nation || null }));
    },
    /** what the packs know about a person: { handle, name, y, followers, status, category, pack } or null */
    profileOf(name) {
      return active() ? idx().players.get(fold(name)) || null : null;
    },
    /** an org of the packs: { name, y, followers, region, pack } or null */
    orgProfile(name) {
      return active() ? idx().orgs.get(fold(name)) || null : null;
    },
    packs: () => overview().packs,
    /** what the packs did to a career, or null */
    report: (state) => (applied(state) ? store.get(state).report : null),
    yHandle,
  });

  // ------------------------------------------------------------------ actions for the window

  function overview() {
    const on = new Set(categoriesOn());
    return {
      folder: userDir(),
      packs: loaded.packs.map((e) => ({
        id: e.pack.manifest.id,
        name: e.pack.manifest.name,
        category: e.pack.manifest.category,
        version: e.pack.manifest.version,
        date: e.pack.manifest.date,
        description: e.pack.manifest.description,
        source: e.pack.manifest.source,
        origin: e.source,
        file: path.basename(e.file),
        orgs: e.pack.orgs.length,
        players: e.pack.players.length,
        staff: e.pack.staff.length,
        photos: e.pack.players.filter((p) => p.photo).length + e.pack.orgs.filter((o) => o.logo).length,
      })),
      problems: loaded.problems.map((p) => ({ file: path.basename(p.file), origin: p.source, errors: p.errors, warnings: p.warnings.slice(0, 30), more: Math.max(0, p.warnings.length - 30) })),
      categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label, present: present.includes(c.id), on: on.has(c.id) })),
      career: appliedState ? store.get(appliedState).report : null,
    };
  }
  ctx.actions.register("overview", () => overview(), { duringMatch: true });

  // ------------------------------------------------------------------ My world: your own orgs and staff (lib/mine.js)

  function minePath() {
    const dir = userDir();
    return dir ? path.join(dir, mine.FILE) : null;
  }
  function readMine() {
    const file = minePath();
    let raw = null;
    try {
      raw = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) : null;
    } catch (e) {
      ctx.log.warn("my world could not be read: " + e.message);
    }
    return mine.normalize(raw, today());
  }
  function writeMine(pack) {
    const file = minePath();
    if (!file) throw new Error("no folder for packs");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + "." + process.pid + ".tmp";
    pack.manifest.date = today();
    fs.writeFileSync(tmp, JSON.stringify(pack, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, file);
    reload();
  }
  function today() {
    const st = ctx.game.state();
    const d = st && typeof st.currentDate === "string" ? st.currentDate : new Date().toISOString().slice(0, 10);
    return d.slice(0, 10);
  }
  function ownStaffList() {
    const e = loaded.packs.find(mine.isMine);
    return e ? e.pack.staff : [];
  }
  /** the game's world for a new career (orgs and pros by name), for the checks of the editor */
  function gameWorld() {
    try {
      const realFor = ctx.game.get("main", "realFor");
      const year = ctx.game.get("main", "defaultRosterYear");
      const real = typeof realFor === "function" ? realFor(typeof year === "function" ? year() : 2026) : null;
      const orgs = new Set();
      const pros = new Set();
      for (const r of (real && real.regions) || []) for (const t of r.teams || []) {
        orgs.add(fold(t.name));
        for (const p of t.players || []) if (p && p.name) pros.add(fold(p.name));
      }
      for (const f of hubFreeAgents(real) || []) if (f && f.handle) pros.add(fold(f.handle));
      return { orgs, pros };
    } catch (e) {
      return { orgs: new Set(), pros: new Set() };
    }
  }
  /** does the game or a pack (not My world) know this player? */
  function knownPlayer(world) {
    const packs = new Set();
    for (const e of loaded.packs) if (!mine.isMine(e)) for (const p of e.pack.players) packs.add(fold(p.handle));
    return (h) => world.pros.has(fold(h)) || packs.has(fold(h));
  }
  function mineView(extra = {}) {
    const p = readMine();
    const world = gameWorld();
    const known = knownPlayer(world);
    const newOnes = new Map(p.players.map((x) => [fold(x.handle), x]));
    return {
      ok: true,
      enabled: true,
      on: categoriesOn().includes("custom"),
      expand: S("mode", "expand") !== "fix",
      maxPerRegion: S("maxPerRegion", 128),
      folder: userDir(),
      regions: mine.REGIONS,
      roles: mine.STAFF_ROLES,
      orgs: p.orgs.map((o) => ({
        ...o,
        roster: (o.roster || []).map((h) => {
          const n = newOnes.get(fold(h));
          return { handle: h, new: !!n || !known(h), rating: n ? n.rating : null, nation: n ? n.nation : null };
        }),
      })),
      staff: p.staff,
      career: !!(ctx.game.state() && ctx.game.state().userTeamId != null),
      // the editor can put an org into the loaded career
      intoCareer: !!(editor() && editor().ready()),
      inCareer: ((ctx.game.state() && ctx.game.state().teams) || []).filter((t) => t && !t.rlcClosed && !t.national && !t.duelSide).map((t) => fold(t.name)).filter((k) => p.orgs.some((o) => fold(o.name) === k)),
      ...extra,
    };
  }
  const mineResult = (r) => (r && r.ok ? (writeMine(r.pack), mineView({ moved: r.moved || [] })) : { ok: false, error: r.error, message: { de: r.de, en: r.en } });
  ctx.actions.register("mine.get", () => mineView(), { duringMatch: true });
  function editor() {
    return ctx.services.has("editor") ? ctx.services.get("editor") : null;
  }
  /** one of your orgs joins the career you have loaded (the editor makes the club) */
  ctx.actions.register("mine.intoCareer", (q) => {
    const org = mineView().orgs.find((o) => fold(o.name) === fold(q && q.name));
    const ed = editor();
    if (!org || !ed) return { ok: false, error: "missing", message: { de: "Das geht nicht: der Editor ist aus.", en: "That does not work: the editor is off." } };
    return ed.addClub({ name: org.name, tag: org.tag, region: org.region, colors: org.colors, coach: org.coach, roster: org.roster });
  });
  function saveMineOrg(q) {
    const world = gameWorld();
    const name = String((q && q.name) || "");
    if (world.orgs.has(fold(name)) && fold(name) !== fold((q && q.was) || "")) {
      return { ok: false, error: "game-org", message: { de: `«${name.trim()}» gibt es im Spiel schon. Wähle einen anderen Namen: eigene Orgs kommen dazu, sie ersetzen keine.`, en: `"${name.trim()}" is already in the game. Pick another name: your orgs come in addition, they replace none.` } };
    }
    return mineResult(mine.saveOrg(readMine(), q, { known: knownPlayer(world), today: today() }));
  }
  ctx.actions.register("mine.saveOrg", (q) => saveMineOrg(q));
  ctx.actions.register("mine.deleteOrg", (q) => mineResult(mine.deleteOrg(readMine(), q && q.name, { today: today() })));
  ctx.actions.register("mine.saveStaff", (q) => mineResult(mine.saveStaff(readMine(), q, { today: today() })));
  ctx.actions.register("mine.deleteStaff", (q) => mineResult(mine.deleteStaff(readMine(), q && q.name, { today: today() })));
  /** player names for the roster places: the game's pros and the packs' players that match a search */
  ctx.actions.register(
    "mine.players",
    (q) => {
      const needle = fold((q && q.q) || "");
      if (needle.length < 2) return { ok: true, players: [] };
      const out = [];
      try {
        const realFor = ctx.game.get("main", "realFor");
        const year = ctx.game.get("main", "defaultRosterYear");
        const real = typeof realFor === "function" ? realFor(typeof year === "function" ? year() : 2026) : null;
        for (const r of (real && real.regions) || []) for (const t of r.teams || []) for (const p of t.players || []) if (p && p.name && fold(p.name).includes(needle)) out.push({ handle: p.name, org: t.name, rating: p.rating || null });
        for (const f of hubFreeAgents(real) || []) if (f && f.handle && fold(f.handle).includes(needle)) out.push({ handle: f.handle, org: null, rating: f.rating || null });
      } catch (e) {
        /* the game's list only */
      }
      for (const e of loaded.packs) if (!mine.isMine(e)) for (const p of e.pack.players) if (fold(p.handle).includes(needle) && !out.some((x) => fold(x.handle) === fold(p.handle))) out.push({ handle: p.handle, org: p.team || null, rating: p.rating || null });
      return { ok: true, players: out.slice(0, 12) };
    },
    { duringMatch: true }
  );
  ctx.actions.register("reload", () => {
    reload();
    return overview();
  });
  ctx.actions.register("openFolder", () => {
    const dir = userDir();
    if (!dir) return { ok: false };
    fs.mkdirSync(dir, { recursive: true });
    if (electron && electron.shell) electron.shell.openPath(dir);
    return { ok: true, folder: dir };
  });
  /** what a new career would get, without making one ("fix the world": see what the packs correct) */
  ctx.actions.register(
    "preview",
    () => {
      const realFor = ctx.game.get("main", "realFor");
      const year = ctx.game.get("main", "defaultRosterYear");
      if (typeof realFor !== "function") return { ok: false, error: "realFor not found" };
      const real = realFor(typeof year === "function" ? year() : 2026);
      const m = mergedFor(real);
      if (!m) return { ok: true, report: null };
      const r = m.report;
      return {
        ok: true,
        report: {
          corrected: r.corrected.slice(0, 200),
          replaced: r.replaced,
          added: r.added,
          defunctKept: r.defunctKept,
          creators: r.creators,
          moved: r.moved.slice(0, 200),
          dropped: r.dropped.slice(0, 200),
          freeAgents: r.freeAgents,
          fillers: r.fillers,
        },
      };
    },
    { duringMatch: true }
  );

  reload();

  return {
    deactivate() {
      art.stop();
      if (preloadTimer) clearTimeout(preloadTimer);
    },
  };
};
