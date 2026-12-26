"use strict";

/**
 * Car presets (main process).
 *
 * Up to 8 looks for your own car, kept in the career save. The equipped one is put on your car for each
 * career match, the same way the game's own (switched off) Locker does it:
 *   - before each game the game calls exportLocker(match): it writes locker.txt (the item mod code) into the
 *     BakkesMod data folder of its plugin. While the game's Locker is off it writes an empty file; we write ours.
 *   - just before the match loads it calls lockerBeforeLoad(): we ask the game's BakkesMod plugin
 *     ("rlcareer_locker") to put the car on. The plugin gives your own car back after the game.
 * Only your car changes, and only on your screen. When the game turns its own Locker on (LOCKER_READY),
 * this plugin steps aside.
 *
 * Kick Off has no save: it uses the presets of the last career you played (kept in ctx.data) and the
 * choice made on its match screen ("My car").
 *
 * Rocket League itself (bm.js): BoostHub's own BakkesMod plugin shows a preset live on your car in
 * freeplay, has an editor inside the game, and writes the game's full item list (exact pictures, every item).
 */

const fs = require("fs");
const path = require("path");
const model = require("./model");
const decals = require("./decals");
const thumbs = require("./thumbs");
const bakkes = require("./bm");

module.exports = function activate(ctx) {
  const log = ctx.log;

  const game = (name) => {
    try {
      return ctx.game.get("main", name);
    } catch (e) {
      return undefined;
    }
  };
  const call = (name, ...args) => {
    const fn = game(name);
    if (typeof fn !== "function") return undefined;
    try {
      return fn(...args);
    } catch (e) {
      log.warn(`${name} failed: ${e && e.message}`);
      return undefined;
    }
  };
  const isCareer = (state) => !!state && typeof state === "object" && !state.kickoff && Array.isArray(state.teams);
  const lockerReady = () => game("LOCKER_READY") === true;

  // ---------------------------------------------------------------- the game's item list (setup/locker.js)

  let lockerMod;
  function locker() {
    if (lockerMod === undefined) {
      const lk = game("locker");
      lockerMod = lk && typeof lk.itemIn === "function" && typeof lk.items === "function" ? lk : null;
      if (!lockerMod) log.warn("the game's locker module was not found: presets can't be put on your car");
    }
    return lockerMod;
  }
  /** the BakkesMod link (bm.js), made below; it knows the items the hub's list does not */
  let bm = null;
  /** an item of a list: the hub's own entry, else the game's list (our BakkesMod plugin) */
  function itemOf(list, id) {
    const lk = locker();
    return (lk && lk.itemIn(list, id)) || (bm && bm.find(list, id)) || null;
  }
  let catalogue = null;
  function cat() {
    if (catalogue) return catalogue;
    const lk = locker();
    if (!lk) return null;
    catalogue = { slots: model.slotsFrom(lk.SLOTS), has: (list, id) => itemOf(list, id) };
    return catalogue;
  }

  // ---------------------------------------------------------------- data in the career

  const store = ctx.store.define({ version: 1, defaults: () => model.normalise(null, null) });

  function dataOf(state) {
    if (!isCareer(state)) return null;
    if (!ctx.store.has(state) && ctx.settings.get("importOld") !== false) {
      const old = state.hubPlusData && state.hubPlusData["car-presets"];
      const imported = old && cat() ? model.importLegacy(old, cat()) : null;
      if (imported) {
        store.set(state, imported);
        log.info(`${imported.presets.length} preset(s) taken over from My Car Presets`);
      }
    }
    return store.get(state);
  }

  function setData(state, raw) {
    const data = model.normalise(raw, cat());
    store.set(state, data);
    ctx.game.save();
    remember(state, data);
    if (bm) bm.publish(state);
    tellWindow(state);
    return data;
  }

  /**
   * The presets changed (the editor, a code, a pro's look, the editor inside Rocket League, another plugin's
   * "equip"): the window's garage shows the active one at once.
   */
  function tellWindow(state) {
    try {
      if (ctx.ui && typeof ctx.ui.push === "function") ctx.ui.push("presets", { kind: "changed", view: view(state) });
    } catch (e) {
      log.warn("the window was not told about the presets:", e);
    }
  }

  function clubOf(state) {
    const t = (state.teams || []).find((x) => x && x.id === state.userTeamId);
    return t ? t.name : "";
  }

  // ---------------------------------------------------------------- Kick Off: the last career's presets

  function koStore() {
    const d = ctx.data.get();
    if (!d.kickoff || typeof d.kickoff !== "object") d.kickoff = { use: -1 };
    return d;
  }
  function remember(state, data) {
    if (!isCareer(state) || !data) return;
    const d = koStore();
    const presets = JSON.parse(JSON.stringify(data.presets));
    const club = clubOf(state);
    if (d.last && d.last.club === club && JSON.stringify(d.last.presets) === JSON.stringify(presets)) return;
    d.last = { club, presets, at: Date.now() };
    ctx.data.save();
  }
  function kickoffPreset() {
    const d = koStore();
    const list = (d.last && d.last.presets) || [];
    const i = d.kickoff.use;
    return Number.isInteger(i) && i >= 0 && i < list.length ? list[i] : null;
  }

  ctx.events.on("game:career-loaded", ({ state }) => {
    try {
      remember(state, dataOf(state));
    } catch (e) {
      log.warn("could not read the presets of this career:", e);
    }
  });

  // ---------------------------------------------------------------- the car for a match

  /** the item mod code for this match, or "" (your own car stays) */
  function codeFor(state, match) {
    const lk = locker();
    const c = cat();
    if (!lk || !c || typeof lk.encode !== "function" || !match || match.spectating) return "";
    let preset = null;
    let kit = null;
    if (state.kickoff) {
      if (ctx.settings.get("kickoff") === false) return "";
      preset = kickoffPreset();
    } else if (isCareer(state)) {
      if (ctx.settings.get("wear", state) === false) return "";
      const d = dataOf(state);
      preset = d.presets[d.active] || null;
      if (match.id != null && ctx.settings.get("clubKit", state) === true) kit = call("lockerKitFor", match, { clubKit: true }) || null;
    }
    return encodeLook(preset, kit);
  }

  /** a preset (and the club's colours) as the item mod code, over your own setup; "" when nothing is put on */
  function encodeLook(preset, kit) {
    const lk = locker();
    const c = cat();
    if (!lk || !c || typeof lk.encode !== "function" || (!preset && !kit)) return "";
    let own = null;
    try {
      const code = call("ownItemModCode");
      own = code ? lk.decode(code) : null;
    } catch (e) {
      own = null;
    }
    const lo = model.loadoutFor(preset || model.emptyPreset(1), {
      cat: c,
      own,
      kit,
      drivenBody: Number(call("drivenBody")) || 0,
      useBody: ctx.settings.get("body") !== false,
    });
    return lo ? lk.encode(lo) : "";
  }

  /**
   * The active preset for free play, asked once a second (bm.js): made anew when something it is made of changed, and
   * twice a minute for what lies outside (your own setup in BakkesMod, the car in your garage).
   */
  let free = { sig: "", code: "", at: 0 };
  function freeCode() {
    const state = ctx.game.state();
    let preset = null;
    let kit = null;
    if (state && !lockerReady() && ctx.settings.get("wearFree") !== false) {
      if (state.kickoff) preset = ctx.settings.get("kickoff") === false ? null : kickoffPreset();
      else if (isCareer(state) && ctx.settings.get("wear", state) !== false) {
        const d = dataOf(state);
        preset = d.presets[d.active] || null;
        const club = ctx.settings.get("clubKit", state) === true ? clubColours(state) : null;
        if (club) kit = { primary: model.hexToRgb(club.primary), secondary: model.hexToRgb(club.secondary) };
      }
    }
    if (!preset && !kit) return "";
    const sig = JSON.stringify([preset, kit, ctx.settings.get("body") !== false]);
    if (sig !== free.sig || Date.now() - free.at > 30000) free = { sig, code: encodeLook(preset, kit), at: Date.now() };
    return free.code;
  }

  let armed = false;

  function afterExport(match) {
    armed = false;
    if (!match || lockerReady()) return;
    const state = ctx.game.state();
    if (!state) return;
    const file = call("bmDataFile", "locker.txt");
    if (!file) return;
    let code = "";
    try {
      code = codeFor(state, match);
    } catch (e) {
      log.warn("no car code for this game:", e);
      code = "";
    }
    // our own plugin in Rocket League gets the same code (bm.js matchLook): it also brings the car's body
    try {
      if (bm) bm.matchLook(code, match.id);
    } catch (e) {
      log.warn("the preset did not go to our plugin in Rocket League:", e);
    }
    if (!code) return; // the game already wrote its empty file
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, code + "\n", "utf8");
    armed = true;
    log.info(state.kickoff ? "Kick Off: your preset is ready for this game" : "your preset is ready for this game");
  }

  /**
   * A match together (co-op) that this PC hosts: it goes around the game's own start, so exportLocker never runs and
   * the preset stayed in the garage. Our plugin puts the whole look on by itself; the locker is not asked.
   */
  function wearTogether(fx) {
    const state = ctx.game.state();
    if (!bm || !state || lockerReady()) return;
    let code = "";
    try {
      code = codeFor(state, fx || {});
    } catch (e) {
      log.warn("no car code for this game together:", e);
    }
    bm.matchLook(code, fx && fx.id);
    if (code) log.info("your preset is ready for this game together");
  }

  async function putOn() {
    const send = game("rconSend");
    if (typeof send !== "function") return false;
    try {
      await send(["rcon_refresh_allowed", "rlcareer_locker"], 3000);
      return true;
    } catch (e) {
      log.warn("the game's plugin was not reached before the load: " + ((e && (e.code || e.message)) || e));
      return false;
    }
  }

  if (ctx.hooks.has("main:exportLocker")) {
    ctx.hooks.after("main:exportLocker", (_result, args) => {
      try {
        afterExport(args[0]);
      } catch (e) {
        log.warn("locker.txt not written:", e);
      }
      // every game of a series goes through here (the match start only for the first): the scoreboard's series
      const m = args[0];
      try {
        if (bm && m && m.id != null) bm.sendBoard(ctx.game.state(), m.id);
      } catch (e) {
        log.warn("scoreboard:", e);
      }
    });
  } else log.warn("main:exportLocker not found: presets are not worn in matches");

  if (ctx.hooks.has("main:lockerBeforeLoad")) {
    ctx.hooks.around("main:lockerBeforeLoad", (next, ...args) => {
      const go = () => (lockerReady() || !armed ? next(...args) : putOn());
      // a live look in Rocket League steps aside first: the item mod is the Locker's during the match
      if (bm && bm.busy()) return bm.stopForMatch().catch(() => {}).then(go);
      return go();
    });
  } else log.warn("main:lockerBeforeLoad not found: presets are not worn in matches");

  // ---------------------------------------------------------------- what the game window asks for

  /** "#rrggbb" from the item mod code's [r, g, b] */
  const rgbHex = (c) =>
    Array.isArray(c) && c.length >= 3 ? "#" + c.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0))).toString(16).padStart(2, "0")).join("") : null;

  /** your own item mod setup (what a slot on "your own" keeps), by our slot keys, for the preview */
  function ownLook() {
    const lk = locker();
    const c = cat();
    if (!lk || !c || typeof lk.decode !== "function") return null;
    let own = null;
    try {
      const code = call("ownItemModCode");
      own = code ? lk.decode(code) : null;
    } catch (e) {
      own = null;
    }
    if (!own || !own.blue) return null;
    const side = (x) => {
      if (!x) return null;
      const items = {};
      for (const s of c.slots) {
        const v = x.items && x.items[s.index];
        if (v && v.id > 0) items[s.key] = { id: v.id, paint: v.paint || 0 };
      }
      const colors = x.colors ? { primary: rgbHex(x.colors.primary), secondary: rgbHex(x.colors.secondary) } : null;
      return { items, colors: colors && colors.primary ? colors : null };
    };
    return { blue: side(own.blue), orange: side(own.orange || own.blue) };
  }

  /** your club's colours (the club kit), as the game keeps them on the team */
  function clubColours(state) {
    const t = (state.teams || []).find((x) => x && x.id === state.userTeamId);
    const c = t && Array.isArray(t.colors) ? t.colors.filter((x) => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x)) : [];
    return c.length ? { name: t.name || "", primary: c[0].toLowerCase(), secondary: (c[1] || "#ffffff").toLowerCase() } : null;
  }

  const view = (state) => {
    const d = dataOf(state);
    const body = Number(call("drivenBody")) || 0;
    return {
      career: true,
      data: d,
      wear: ctx.settings.get("wear", state) !== false,
      clubKit: ctx.settings.get("clubKit", state) === true,
      useBody: ctx.settings.get("body") !== false,
      drivenBody: body,
      lockerReady: lockerReady(),
      ready: !!(locker() && game("bmDataFile")),
      own: ownLook(),
      club: clubColours(state),
    };
  };
  const career = () => {
    const state = ctx.game.state();
    if (!isCareer(state)) throw new Error("no career loaded");
    return state;
  };

  ctx.actions.register("catalogue", () => {
    const lk = locker();
    const c = cat();
    if (!lk || !c) return { ok: false };
    const all = bm ? bm.lists(lk.items() || {}) : lk.items() || {};
    const lists = {};
    for (const s of c.slots) if (!lists[s.list]) lists[s.list] = all[s.list] || [];
    // plain: the items the game has no paints for (a paint picked for them would change nothing on the car)
    return { ok: true, slots: c.slots, lists, paints: Array.isArray(lk.PAINTS) ? lk.PAINTS : [], plain: bm ? bm.unpaintable() : [], absent: bm ? bm.absent(lk.items() || {}) : [], max: model.MAX_PRESETS, ...artLists(lists.decal || []) };
  }, { duringMatch: true });

  // ---------------------------------------------------------------- decal pictures for the 3D car
  // The game reads the esports decals of its clubs straight from Rocket League's files (setup/club-decal.js),
  // for the car on its own screens. The same reader gives us the picture of a decal in a preset: the game's
  // own list knows 84 packages, the others are found by name among Rocket League's files (decals.js).
  // A package is only read when its decal is looked at; what worked and what did not is remembered.

  function decalAssets() {
    const fn = game("decalAssets");
    try {
      const map = typeof fn === "function" ? fn() : null;
      return map && typeof map === "object" ? map : {};
    } catch (e) {
      return {};
    }
  }

  /** Rocket League's package folder (the game's own way to find it) */
  function cookedDir() {
    const m = game("machine");
    const dir = m && m.rl && m.rl.dir;
    return typeof dir === "string" && dir ? path.join(dir, "..", "..", "TAGame", "CookedPCConsole") : null;
  }

  /** why there are no decal pictures, said once per reason */
  let saidWhy = "";
  function sayOff(why) {
    if (why !== saidWhy) log.warn(`decal pictures are off: ${why}`);
    saidWhy = why;
  }

  let pkgIndex = null;
  function packages() {
    if (pkgIndex) return pkgIndex;
    const dir = cookedDir();
    if (!dir) {
      sayOff("the game has not found Rocket League"); // yet: try again next time
      return new Map();
    }
    try {
      pkgIndex = decals.indexFiles(fs.readdirSync(dir));
    } catch (e) {
      log.warn(`decal pictures: Rocket League's packages can't be listed (${dir}): ${e && e.message}`);
      pkgIndex = new Map();
    }
    return pkgIndex;
  }

  // The game's reader exists when the game was built with its player career; else we make one from the game's
  // own module (same folders, same cache).
  let ownReader;
  let readerWhy = "";
  function reader() {
    if (game("clubDecal")) {
      const r = call("clubDecalReader");
      if (r && typeof r.load === "function") return r;
    }
    if (ownReader !== undefined) return ownReader;
    ownReader = null;
    try {
      const req = game("require");
      const app = game("app");
      const dir = cookedDir();
      if (typeof req !== "function") readerWhy = "the game's modules can't be reached";
      else if (!dir) readerWhy = "the game has not found Rocket League";
      else {
        const mod = req("./setup/club-decal");
        const base = app && typeof app.getPath === "function" ? app.getPath("userData") : null;
        if (!mod || typeof mod.create !== "function") readerWhy = "the game has no decal reader";
        else if (!base) readerWhy = "no folder for the decal cache";
        else ownReader = mod.create({ cookedDir: dir, cacheDir: path.join(base, "decal-cache") });
      }
    } catch (e) {
      readerWhy = (e && e.message) || String(e);
    }
    if (!ownReader) {
      sayOff(readerWhy);
      // Rocket League may still be found later (the game looks for it at the start): ask again then
      if (!cookedDir()) ownReader = undefined;
    }
    return ownReader;
  }

  /** what we learnt about decals: { [id]: "asset" (it shows) | "" (it does not) } */
  function artMemory() {
    const d = ctx.data.get();
    if (!d.art || typeof d.art !== "object" || d.art.v !== 1) d.art = { v: 1, ids: {} };
    return d.art.ids;
  }

  /** the decals the car can show (art), and those that may (maybe: a package by that name, not read yet) */
  function artLists(list) {
    const known = decalAssets();
    const mem = artMemory();
    const idx = packages();
    const art = [];
    const maybe = [];
    for (const x of list) {
      const id = x[0];
      if (mem[id] === "") continue;
      if (mem[id] || (known[id] && decals.forOctane(known[id]))) art.push(id);
      else if ((known[id] && decals.octaneTwin(known[id], idx)) || decals.candidates(x[1], x[2] || 0, idx).length) maybe.push(id);
    }
    return { art, maybe };
  }

  /** the packages to try for a decal, best first */
  function packagesFor(id) {
    const lk = locker();
    const it = itemOf("decal", id);
    const idx = packages();
    const out = [];
    const known = decalAssets()[id];
    if (known) out.push(decals.forOctane(known) ? known : decals.octaneTwin(known, idx));
    if (it) {
      const found = decals.candidates(it[1], it[2] || 0, idx);
      // two decals of the same name for the same body (two seasons): each its own package where there are two
      const twins = ((lk ? lk.items() || {} : {}).decal || []).filter((x) => x[1] === it[1] && (x[2] || 0) === (it[2] || 0)).map((x) => x[0]).sort((a, b) => a - b);
      const k = Math.max(0, twins.indexOf(id)) % Math.max(1, found.length);
      out.push(...found.slice(k), ...found.slice(0, k));
    }
    return [...new Set(out.filter(Boolean))];
  }

  ctx.actions.register(
    "decalArt",
    (p) => {
      const id = Math.floor(Number(p && p.id));
      if (!(id > 0)) return null;
      const mem = artMemory();
      if (mem[id] === "") return null;
      const tries = mem[id] ? [mem[id]] : packagesFor(id);
      const name = (() => {
        const it = itemOf("decal", id);
        return it ? it[1] : String(id);
      })();
      const remember = (asset) => {
        if (mem[id] === asset) return;
        mem[id] = asset;
        ctx.data.save();
      };
      if (!tries.length) {
        if (packages().size) remember(""); // else Rocket League's folder is not known yet: ask again later
        return null;
      }
      const r = reader();
      if (!r) return null; // not remembered: the reader may come later
      let why = "";
      for (const asset of tries) {
        try {
          const d = r.load(asset);
          if (d && d.images) {
            remember(asset);
            return { kind: d.kind, asset: d.asset || asset, images: d.images };
          }
          why = `${asset}: no decal texture in the package`;
        } catch (e) {
          why = `${asset}: ${(e && e.message) || e}`;
        }
      }
      log.info(`decal "${name}" (${id}) can't be shown on the 3D car: ${why}`);
      remember("");
      return null;
    },
    { duringMatch: true }
  );

  // ---------------------------------------------------------------- 2D pictures of items (thumbs.js)
  // Rocket League's own garage pictures, for the lists and beside the car. Read on demand, kept as small PNGs.

  /** the key of Rocket League's packages, from the game's own package reader (never stored by us) */
  function packageKey() {
    try {
      const req = game("require");
      const pkg = typeof req === "function" ? req("./boards/rlpkg") : null;
      const key = pkg && pkg.KEY;
      return key ? (Buffer.isBuffer(key) ? key : Buffer.from(key)) : null;
    } catch (e) {
      return null;
    }
  }

  let thumbReader;
  function pictures() {
    if (thumbReader !== undefined) return thumbReader;
    thumbReader = null;
    try {
      const app = game("app");
      const dir = cookedDir();
      const key = packageKey();
      const lk = locker();
      if (!dir || !key || !lk) {
        log.warn("item pictures are off: " + (!dir ? "Rocket League was not found yet" : !key ? "the game's package key is not there" : "no item list"));
        if (!dir) thumbReader = undefined; // Rocket League may be found later
        return null;
      }
      const base = app && typeof app.getPath === "function" ? app.getPath("userData") : null;
      thumbReader = thumbs.create({
        cookedDir: dir,
        key,
        cacheDir: base ? path.join(base, "car-presets-items") : null,
        gameDir: () => (bm ? bm.thumbsDir() : null),
        decals: (lk.items() || {}).decal || [],
        // the item's own picture package, when the game's list (our BakkesMod plugin) is there
        exact: (list, item) => (bm && item ? bm.thumbOf(item[0]) : null),
        log,
      });
    } catch (e) {
      log.warn(`item pictures are off: ${(e && e.message) || e}`);
      thumbReader = null;
    }
    return thumbReader;
  }

  // { list, ids: [..] } -> { [id]: "data:image/png;base64,…" | null }
  ctx.actions.register(
    "pictures",
    (p) => {
      const list = String((p && p.list) || "");
      const ids = Array.isArray(p && p.ids) ? p.ids.slice(0, 80) : [];
      const out = {};
      const r = pictures();
      for (const raw of ids) {
        const id = Math.floor(Number(raw));
        if (!(id > 0)) continue;
        let url = null;
        if (r) {
          try {
            url = r.picture(list, itemOf(list, id));
          } catch (e) {
            url = null;
          }
        }
        out[id] = url;
      }
      return out;
    },
    { duringMatch: true }
  );

  ctx.actions.register("state", () => {
    const state = ctx.game.state();
    return isCareer(state) ? view(state) : { career: false };
  }, { duringMatch: true }); // only read: the garage behind a match asks for it too

  ctx.actions.register("save", (p) => {
    const state = career();
    setData(state, p);
    return view(state);
  });

  ctx.actions.register("equip", (p) => {
    const state = career();
    const d = dataOf(state);
    const i = Math.floor(Number(p && p.index));
    if (!(i >= 0 && i < d.presets.length)) throw new Error("no such preset");
    setData(state, { ...d, active: i });
    return view(state);
  });

  ctx.actions.register("setting", (p) => {
    const state = career();
    const key = p && p.key;
    if (!["wear", "clubKit"].includes(key)) throw new Error("unknown setting");
    ctx.settings.set(key, !!p.value, state);
    ctx.game.save();
    return view(state);
  });

  // pro looks: the game's own pro presets (data/presets.json, through setup/presets.js)
  function proTable() {
    const pm = game("presets");
    try {
      return pm && typeof pm.players === "function" ? pm.players() || {} : {};
    } catch (e) {
      return {};
    }
  }

  ctx.actions.register("pros", () => {
    const state = ctx.game.state();
    const inCareer = new Set(isCareer(state) ? (state.players || []).map((p) => model.proKey(p && p.name)) : []);
    const list = Object.entries(proTable())
      .filter(([, v]) => v && Array.isArray(v.presets) && v.presets.length)
      .map(([key, v]) => ({ key, name: String(v.name || key), looks: v.presets.length, inCareer: inCareer.has(key) || inCareer.has(model.proKey(v.name)) }));
    list.sort((a, b) => Number(b.inCareer) - Number(a.inCareer) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    return list;
  });

  ctx.actions.register("pro", (p) => {
    const pro = proTable()[String(p && p.key)];
    if (!pro) throw new Error("pro not found");
    return {
      key: p.key,
      name: pro.name,
      looks: (pro.presets || []).slice(0, 24).map((look) => ({
        id: String(look.id),
        posted: look.posted || "",
        body: look.body || "",
        look: look.look || "",
        preset: model.proLook(look, pro.name, cat()),
      })),
    };
  });

  ctx.actions.register("addPro", (p) => {
    const state = career();
    const pro = proTable()[String(p && p.key)];
    const look = pro && (pro.presets || []).find((x) => String(x.id) === String(p.id));
    if (!look) throw new Error("look not found");
    const preset = model.proLook(look, pro.name, cat());
    const d = JSON.parse(JSON.stringify(dataOf(state)));
    let index;
    if (Number.isInteger(p.replace) && p.replace >= 0 && p.replace < d.presets.length) {
      index = p.replace;
      d.presets[index] = preset;
    } else {
      if (d.presets.length >= model.MAX_PRESETS) throw new Error("full");
      d.presets.push(preset);
      index = d.presets.length - 1;
    }
    // "take this look" means wear it: a look that was only added stayed in the garage, and the old car drove on
    d.active = index;
    setData(state, d);
    return { index, ...view(state) };
  });

  /**
   * A preset from an item mod code (BakkesMod's car designer, a friend, a design site such as modifyapp.com: their
   * "Copy code"). Added as a new car, or in place of one (replace: index).
   */
  ctx.actions.register("importCode", (p) => {
    const state = career();
    const lk = locker();
    if (!lk || typeof lk.decode !== "function") throw new Error("the game cannot read codes");
    const text = String((p && p.code) || "").replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/=_-]{8,400}$/.test(text)) return { ok: false, error: "code" };
    let decoded = null;
    try {
      decoded = lk.decode(text);
    } catch (e) {
      decoded = null;
    }
    const preset = model.fromLoadout(decoded, cat(), (p && p.name) || null);
    if (!preset) return { ok: false, error: "code" };
    const d = JSON.parse(JSON.stringify(dataOf(state)));
    if (!p || !p.name) preset.name = `Import ${d.presets.length + 1}`;
    let index;
    if (Number.isInteger(p && p.replace) && p.replace >= 0 && p.replace < d.presets.length) {
      index = p.replace;
      d.presets[index] = preset;
    } else {
      if (d.presets.length >= model.MAX_PRESETS) return { ok: false, error: "full" };
      d.presets.push(preset);
      index = d.presets.length - 1;
    }
    d.active = index; // taken over means worn, as with a pro's look
    setData(state, d);
    log.info(`a preset from a code: ${Object.keys(preset.items).join(", ") || "orange only"}`);
    return { ok: true, index, ...view(state) };
  });
  /** the design site in the player's own browser (a link only: their pictures are theirs) */
  ctx.actions.register("openDesigns", () => {
    try {
      const e = require("electron");
      if (e && e.shell && typeof e.shell.openExternal === "function") e.shell.openExternal("https://modifyapp.com/rocket-league/car-designs");
      return { ok: true };
    } catch (err) {
      return { ok: false };
    }
  });

  // Kick Off's "My car"
  ctx.actions.register("kickoff", () => {
    const d = koStore();
    const list = (d.last && d.last.presets) || [];
    const use = Number.isInteger(d.kickoff.use) && d.kickoff.use < list.length ? d.kickoff.use : -1;
    return {
      on: ctx.settings.get("kickoff") !== false,
      club: (d.last && d.last.club) || "",
      use,
      presets: list.map((x, i) => ({ index: i, name: x.name, empty: model.isEmpty(x), preset: x })),
    };
  });
  ctx.actions.register("kickoffUse", (p) => {
    const d = koStore();
    const list = (d.last && d.last.presets) || [];
    const i = Math.floor(Number(p && p.index));
    d.kickoff.use = i >= 0 && i < list.length ? i : -1;
    ctx.data.save();
    return { use: d.kickoff.use };
  });

  bm = bakkes(ctx, {
    game,
    call,
    isCareer,
    dataOf,
    setData,
    view,
    wearTogether,
    freeCode,
    cookedDir,
    packageKey,
    cat,
    // the game's list arrived or changed: pictures are looked for again, with the exact names now
    onItems: () => {
      if (thumbReader) thumbReader.reset();
    },
    // pictures Rocket League read itself (bm.js): where they are kept, and what had none is looked for again
    pictureCache: () => {
      const app = game("app");
      const base = app && typeof app.getPath === "function" ? app.getPath("userData") : null;
      return base ? path.join(base, "car-presets-items") : null;
    },
    onGamePictures: () => {
      if (thumbReader) thumbReader.reset();
    },
  });

  log.info(locker() ? "ready" : "ready, without the game's item list");
  return {
    deactivate() {
      if (bm) bm.dispose();
    },
  };
};
