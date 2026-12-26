"use strict";

/**
 * Every English text a language pack can translate, for the built-in packs (core/plugins/lang-*).
 *
 *   node scripts/lang-texts.js <code> [out.json]
 *
 * Writes { game: [...], core: [...] }: the English texts that core/plugins/lang-<code>/<code>.json does not have
 * yet (all of them for a new language). Then translate them and add them to the pack (scripts/lang-merge.js).
 *
 * - game: the texts of RL Career Hub, the keys of the game's own Portuguese pack (renderer/lang/pt.js in the
 *   game's archive; every game language has the same keys). Left out for a language the game has itself (pt).
 * - core: BoostHub's texts, found in the source: L("de", "en") and t("de", "en") calls, { de, en } objects in the
 *   code and the plugin.json files, and the core's own table (renderer/i18n.js). Texts built at run time
 *   (template strings with ${...}) cannot be found this way and stay English.
 *
 * The settings' "Create language pack" (boot/languages.js template) lists only the core table and the settings;
 * this finds the plugins' screens too.
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const GAME_LANGS = ["en", "de", "es", "fr", "pt", "ar"];

/** a JS string literal's value, or null (a template with ${...}) */
function literal(raw) {
  const q = raw[0];
  const body = raw.slice(1, -1);
  if (q === "`") {
    if (body.includes("${")) return null;
    try {
      return JSON.parse(`"${body.replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`);
    } catch (e) {
      return null;
    }
  }
  if (q === '"') {
    try {
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }
  try {
    return JSON.parse(`"${body.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`);
  } catch (e) {
    return null;
  }
}

const STR = String.raw`("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + "`[^`]*`)";
const CALL = new RegExp(String.raw`\b(?:L|t|T|tr|tt|lt|tx|deEn|inline)\(\s*` + STR + String.raw`\s*,\s*` + STR, "g");
const DE_EN = new RegExp(String.raw`["']?de["']?\s*:\s*` + STR + String.raw`\s*,\s*["']?en["']?\s*:\s*` + STR, "g");
const EN_DE = new RegExp(String.raw`["']?en["']?\s*:\s*` + STR + String.raw`\s*,\s*["']?de["']?\s*:\s*` + STR, "g");

/** the strings of every `en: [ ... ]` list (line pools picked at random: coach talk, messages, video titles) */
function englishLists(src) {
  const out = [];
  const start = /["']?en["']?\s*:\s*\[/g;
  const item = new RegExp(String.raw`\s*` + STR + String.raw`\s*,?`, "y");
  let m;
  while ((m = start.exec(src))) {
    let i = start.lastIndex;
    for (;;) {
      item.lastIndex = i;
      const it = item.exec(src);
      if (!it) break;
      const v = literal(it[1]);
      if (v != null) out.push(v);
      i = item.lastIndex;
    }
  }
  return out;
}

/** BoostHub's English texts, sorted */
function coreTexts() {
  const set = new Set();
  const add = (v) => {
    if (typeof v === "string" && v.trim() && /[A-Za-z]/.test(v)) set.add(v);
  };
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) {
        if (!/^(node_modules|relay|bakkesmod|assets|lang-[a-z-]+)$/.test(f)) walk(p);
        continue;
      }
      if (!/\.(js|json)$/.test(f)) continue;
      const s = fs.readFileSync(p, "utf8");
      let m;
      for (const re of [CALL, DE_EN]) {
        re.lastIndex = 0;
        while ((m = re.exec(s))) add(literal(m[2]));
      }
      EN_DE.lastIndex = 0;
      while ((m = EN_DE.exec(s))) add(literal(m[1]));
      for (const t of englishLists(s)) add(t);
    }
  };
  walk(path.join(ROOT, "core"));
  try {
    for (const t of require(path.join(ROOT, "core", "renderer", "i18n")).englishTexts()) add(t);
  } catch (e) {
    /* the table is optional here */
  }
  return [...set].sort();
}

/** the game's English texts (from its Portuguese pack), sorted */
function gameTexts(asarFile) {
  const asar = require(path.join(ROOT, "installer", "asar"));
  const archive = asar.readArchive(asarFile);
  const src = asar.readFile(archive, "renderer/lang/pt.js");
  if (!src) throw new Error("renderer/lang/pt.js not in the game's archive");
  const sb = { module: { exports: {} } };
  sb.window = sb.globalThis = sb.self = sb;
  sb.exports = sb.module.exports;
  vm.createContext(sb);
  vm.runInContext(src.toString("utf8"), sb, { timeout: 30000 });
  const pack = sb.module.exports && Object.keys(sb.module.exports).length ? sb.module.exports : (sb.I18N_PACKS || {}).pt || {};
  return Object.keys(pack).sort();
}

function defaultAsar() {
  const home = process.env.USERPROFILE || require("os").homedir();
  return path.join(home, "Documents", "RL Career Core", "game", "resources", "app.asar.original");
}

if (require.main === module) {
  const [code, out] = process.argv.slice(2);
  if (!code) {
    console.error("usage: node scripts/lang-texts.js <code> [out.json]");
    process.exit(1);
  }
  const packFile = path.join(ROOT, "core", "plugins", `lang-${code}`, `${code}.json`);
  const have = fs.existsSync(packFile) ? JSON.parse(fs.readFileSync(packFile, "utf8")) : { game: {}, core: {} };
  const missing = (list, done) => list.filter((k) => !(done && typeof done[k] === "string" && done[k].trim()));
  const game = GAME_LANGS.includes(code) ? [] : missing(gameTexts(process.env.RLC_GAME_ASAR || defaultAsar()), have.game);
  const core = missing(coreTexts(), have.core);
  const res = { game, core };
  if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(`${code}: ${game.length} game texts and ${core.length} BoostHub texts to translate${out ? ` -> ${out}` : ""}`);
}

module.exports = { coreTexts, gameTexts, literal, englishLists };
