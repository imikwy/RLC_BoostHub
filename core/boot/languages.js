// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");
const { swissSpelling } = require("../renderer/languages");

/**
 * Language packs: new languages (or better translations) for the whole game and the core.
 *
 * A pack is a plugin with "languages" in its plugin.json and one JSON file per language:
 *
 *   { "game": { "<English text of the game>": "<translation>", ... },
 *     "core": { "<English text of the core and its plugins>": "<translation>", ... } }
 *
 * Empty translations are skipped, so a half-done pack works: what is missing stays English.
 *
 * The game keeps its language in the main process (I18N + userData/language.json) and the window
 * follows it, so a new language is added in both places: here, before the game reads its setting,
 * and in the window (renderer/languages.js). It then shows up in the game's own language list.
 */
class Languages {
  /**
   * @param {{ kernel: any, logger: any, gameAppDir: string, installRoot: string, i18n: any }} opts
   */
  constructor(opts) {
    this.kernel = opts.kernel;
    this.log = opts.logger;
    this.gameAppDir = opts.gameAppDir;
    this.installRoot = opts.installRoot;
    this.I18N = opts.i18n;
    /** @type {{ code: string, name: string, locale: string, rtl: boolean, file: string, owner: string, extends: boolean }[]} */
    this.entries = [];
    /** @type {Map<string, { game: Record<string, string>, core: Record<string, string> }>} */
    this.cache = new Map();
    /** where lookup() finds a language's texts: @type {Map<string, { core: any, tables: any, game: any }>} */
    this.sources = new Map();
  }

  /** Read the packs of the active plugins and add their languages to the game. */
  attach() {
    for (const rec of this.kernel.plugins.active()) {
      for (const l of rec.manifest.languages || []) {
        if (this.entries.some((e) => e.code === l.code)) {
          this.log.warn(`language "${l.code}" of ${rec.id} skipped: another pack already has it`);
          continue;
        }
        this.entries.push({
          code: l.code,
          name: l.name,
          locale: typeof l.locale === "string" ? l.locale : l.code,
          rtl: !!l.rtl,
          file: path.join(rec.dir, l.file),
          owner: rec.id,
          extends: false,
        });
      }
    }
    const I18N = this.I18N;
    if (!I18N || !Array.isArray(I18N.LANGS)) {
      if (this.entries.length) this.log.warn("the game's language system was not found: language packs only work in the core menus");
    } else {
      const g = /** @type {any} */ (globalThis);
      g.I18N_PACKS = g.I18N_PACKS || {};
      for (const e of this.entries) {
        if (I18N.LANGS.some((/** @type {any} */ x) => x.code === e.code)) {
          // a language the game has: the pack adds or improves texts
          e.extends = true;
          const base = this.gamePack(e.code);
          if (base) Object.assign(base, this.load(e).game);
          continue;
        }
        I18N.LANGS.push({ code: e.code, name: e.name, locale: e.locale, rtl: e.rtl });
        // read when the game first needs it
        Object.defineProperty(g.I18N_PACKS, e.code, { configurable: true, enumerable: true, get: () => this.load(e).game });
      }
    }
    // German in the whole game is written the Swiss way ("ss", never "ß"): the main process writes texts too
    // (mails, the agents' and coaches' blurbs), so its copy of the German pack gets the same treatment
    const de = this.gamePack("de");
    if (de) {
      const n = swissSpelling(de);
      if (n) this.log.info(`German texts in Swiss spelling: ${n}`);
    }
    if (this.entries.length) this.log.info(`language packs: ${this.entries.map((e) => `${e.code} (${e.owner})`).join(", ")}`);

    const k = this.kernel;
    k.registerAction("core", "lang.list", () => this.list());
    k.registerAction("core", "lang.get", (/** @type {any} */ p) => {
      const e = this.entries.find((x) => x.code === (p && p.code));
      return e ? this.load(e) : null;
    });
    k.registerAction("core", "lang.template", (/** @type {any} */ p) => this.template(p || {}));
  }

  /** what the window needs at start: the list, and the active language's texts */
  forWindow() {
    const active = this.active();
    const e = this.entries.find((x) => x.code === active);
    return {
      list: this.entries.map(({ code, name, locale, rtl, extends: ext }) => ({ code, name, locale, rtl, extends: ext })),
      active,
      pack: e ? this.load(e) : null,
    };
  }

  active() {
    try {
      if (this.I18N && typeof this.I18N.getLanguage === "function") return this.I18N.getLanguage();
    } catch (e) {
      /* fall through */
    }
    return readJson(path.join(this.kernel.dataDir, "..", "language.json")).language || "en";
  }

  /** every language: the game's and the packs', with how much is translated */
  list() {
    const total = Object.keys(this.gamePack("de") || {}).length;
    const game = this.I18N && Array.isArray(this.I18N.LANGS) ? this.I18N.LANGS.filter((/** @type {any} */ l) => !l.dev) : [];
    return {
      active: this.active(),
      total,
      languages: game.map((/** @type {any} */ l) => {
        const e = this.entries.find((x) => x.code === l.code);
        const builtIn = !e || e.extends;
        const words = l.code === "en" ? total : e && !e.extends ? Object.keys(this.load(e).game).length : Object.keys(this.gamePack(l.code) || {}).length;
        return { code: l.code, name: l.name, builtIn, pack: e ? e.owner : null, done: total ? Math.min(1, words / total) : 1 };
      }),
      packsDir: path.join(this.installRoot, "plugins"),
    };
  }

  /**
   * Start a new language: a plugin folder with every text of the game and the core to translate.
   * @param {{ code?: string, name?: string, locale?: string, base?: string }} p
   */
  template(p) {
    const code = String(p.code || "").trim().toLowerCase();
    const name = String(p.name || "").trim();
    if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(code)) throw new Error('the language code must look like "pl" or "pt-pt"');
    if (!name) throw new Error("the language needs a name");
    const dir = path.join(this.installRoot, "plugins", `lang-${code}`);
    if (fs.existsSync(dir)) throw new Error(`there is already a folder ${dir}`);

    const gameKeys = Object.keys(this.gamePack("de") || {}).sort();
    const coreKeys = coreEnglishTexts(this.kernel);
    // start from a related language if asked (e.g. Spanish for Catalan), else empty
    const base = p.base ? this.texts(p.base) : { game: {}, core: {} };
    const pack = {
      game: Object.fromEntries(gameKeys.map((k) => [k, base.game[k] || ""])),
      core: Object.fromEntries(coreKeys.map((k) => [k, base.core[k] || ""])),
    };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "plugin.json"),
      JSON.stringify(
        {
          id: `lang-${code}`,
          name: `${name} (language)`,
          version: "0.1.0",
          description: `${name} for RL Career Hub and BoostHub.`,
          languages: [{ code, name, locale: p.locale || code, file: `${code}.json` }],
        },
        null,
        2
      ) + "\n"
    );
    fs.writeFileSync(path.join(dir, `${code}.json`), JSON.stringify(pack, null, 2) + "\n");
    fs.writeFileSync(
      path.join(dir, "README.md"),
      `# ${name}\n\nTranslate the right-hand side of every line in \`${code}.json\` (leave the left side as it is).\n` +
        `Empty lines stay English, so the pack works while it is unfinished.\n\n` +
        `- \`game\`: the texts of RL Career Hub (${gameKeys.length})\n- \`core\`: the texts of BoostHub and its plugins (${coreKeys.length})\n\n` +
        `Keep \`{placeholders}\` like \`{club}\` or \`{name}\` exactly as they are. Restart the game to see your changes.\n` +
        `To share the pack, zip this folder: others put it in their \`plugins\` folder.\n`
    );
    this.log.info(`new language template ${code} (${name}) in ${dir}`);
    return { dir, game: gameKeys.length, core: coreKeys.length };
  }

  /**
   * An English text of the core or a plugin in a language (kernel.t asks this): the language pack's "core"
   * part, then the core's own tables, then the game's pack (a text the game has too). null when none has it.
   * @param {string} en @param {string} code
   */
  lookup(en, code) {
    if (!en || !code || code === "en") return null;
    let src = this.sources.get(code);
    if (!src) {
      const e = this.entries.find((x) => x.code === code);
      const { translationsFor } = require("../renderer/i18n");
      src = { core: e ? this.load(e).core : {}, tables: translationsFor(code), game: (e && !e.extends ? this.load(e).game : this.gamePack(code)) || {} };
      this.sources.set(code, src);
    }
    const hit = src.core[en] || src.tables[en] || src.game[en];
    if (typeof hit === "string" && hit) return hit;
    if (!src.patterns) src.patterns = require("../kernel/patterns").createPatterns(src.core);
    return src.patterns(en);
  }

  /** the texts of any language, game or pack, keyed by English */
  /** @param {string} code */
  texts(code) {
    const e = this.entries.find((x) => x.code === code);
    if (e && !e.extends) return this.load(e);
    const { translationsFor } = require("../renderer/i18n");
    return { game: { ...(this.gamePack(code) || {}) }, core: translationsFor(code) };
  }

  /** @param {{ file: string, code: string }} e */
  load(e) {
    const hit = this.cache.get(e.code);
    if (hit) return hit;
    const raw = readJson(e.file);
    const clean = (/** @type {any} */ o) =>
      Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k, v]) => typeof v === "string" && v.trim() && k));
    const pack = { game: clean(raw.game), core: clean(raw.core) };
    if (!raw.game && !raw.core) this.log.warn(`language file ${e.file} has no "game" or "core" texts`);
    this.cache.set(e.code, pack);
    return pack;
  }

  /** the game's own dictionary of a language (English text -> translation) */
  /** @param {string} code */
  gamePack(code) {
    if (code === "en") return null;
    try {
      return require(path.join(this.gameAppDir, "renderer", "lang", `${code}.js`));
    } catch (e) {
      return null;
    }
  }
}

/** English texts the core and its plugins show (from the core's tables and every setting label) */
/** @param {any} kernel */
function coreEnglishTexts(kernel) {
  const { englishTexts } = require("../renderer/i18n");
  const set = new Set(englishTexts());
  const add = (/** @type {any} */ v) => {
    if (v && typeof v === "object" && typeof v.en === "string") set.add(v.en);
  };
  try {
    for (const group of kernel.settings.describe()) {
      add(group.title);
      for (const s of group.settings) {
        add(s.label);
        add(s.description);
        for (const o of s.options || []) add(o.label);
      }
    }
  } catch (e) {
    /* settings not ready: the tables are enough */
  }
  return [...set].filter(Boolean).sort();
}

/** @param {string} file */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    return {};
  }
}

module.exports = { Languages };
