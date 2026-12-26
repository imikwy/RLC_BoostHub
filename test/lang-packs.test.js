"use strict";
// The built-in language packs (core/plugins/lang-*): valid manifests, every line keeps its English text's
// {placeholders}, tags and line breaks, and the text finder sees BoostHub's screens.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const { fits } = require("../scripts/lang-merge");
const { coreTexts, literal } = require("../scripts/lang-texts");

const PLUGINS = path.join(__dirname, "..", "core", "plugins");
const packs = fs.readdirSync(PLUGINS).filter((d) => /^lang-[a-z]{2,3}(-[a-z0-9]+)?$/.test(d));

test("language packs: ru, pl, pt and fr are there, each a valid plugin with its file", () => {
  for (const id of ["lang-ru", "lang-pl", "lang-pt", "lang-fr"]) assert.ok(packs.includes(id), id);
  for (const id of packs) {
    const m = JSON.parse(fs.readFileSync(path.join(PLUGINS, id, "plugin.json"), "utf8"));
    const r = validateManifest(m);
    assert.deepEqual(r.errors || [], [], id);
    assert.equal(m.languages.length, 1, id);
    assert.ok(fs.existsSync(path.join(PLUGINS, id, m.languages[0].file)), id);
  }
});

test("language packs: every line keeps the English text's placeholders, tags and line breaks", () => {
  for (const id of packs) {
    const m = JSON.parse(fs.readFileSync(path.join(PLUGINS, id, "plugin.json"), "utf8"));
    const pack = JSON.parse(fs.readFileSync(path.join(PLUGINS, id, m.languages[0].file), "utf8"));
    for (const part of ["game", "core"]) {
      const bad = Object.entries(pack[part] || {}).filter(([en, tr]) => !fits(en, tr));
      assert.deepEqual(bad.slice(0, 5), [], `${id} ${part}`);
    }
  }
});

test("language texts: the finder reads L(), t() and { de, en } texts, not built ones", () => {
  assert.equal(literal('"a \\"b\\""'), 'a "b"');
  assert.equal(literal("'it\\'s'"), "it's");
  assert.equal(literal("`x ${y}`"), null);
  const all = coreTexts();
  assert.ok(all.length > 3000, `${all.length} texts`);
  assert.ok(all.includes("Open the music folder"), "a plugin screen's button");
  assert.ok(all.includes("First kickoff waits for you"), "a setting's label");
});

test("main process: ctx.t picks the game's language, else the pack's line by the English text, else English", () => {
  const os = require("os");
  const { Kernel } = require("../core/kernel/kernel");
  const { Logger } = require("../core/kernel/logger");
  const k = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "rlc-t-")), logger: new Logger({ console: false }), pluginDirs: [] });
  const text = { de: "Zurück", en: "Back" };
  assert.equal(k.t(text), "Back", "English until the boot says otherwise");
  let lang = "de";
  k.language = () => lang;
  assert.equal(k.t(text), "Zurück");
  lang = "pl";
  assert.equal(k.t(text), "Back", "no pack: English");
  k.lookup = (en, code) => (code === "pl" && en === "Back" ? "Wstecz" : null);
  assert.equal(k.t(text), "Wstecz", "a pack's line by the English text");
  assert.equal(k.t({ de: "{n} Tore", en: "{n} goals" }, { n: 3 }), "3 goals", "placeholders filled");
  assert.equal(k.t(text, null, "de"), "Zurück", "another language on request");
  assert.equal(k.t("plain"), "plain");
});

// ------------------------------------------------------------------ nothing the plugins say stays English by accident

/** every text the core and the built-in plugins write as L("de", "en"), { de, en } or L(`…${x}`, `…${x}`) */
function writtenTexts() {
  const S = '"((?:[^"\\\\]|\\\\.)*)"';
  const plain = new Map();
  const filled = new Map();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!/^(lang-|node_modules$|assets$|packs$)/.test(e.name)) walk(f);
        continue;
      }
      if (!/\.js$|^plugin\.json$/.test(e.name)) continue;
      const src = fs.readFileSync(f, "utf8");
      const where = path.relative(path.join(__dirname, ".."), f);
      for (const [re, at] of [
        [new RegExp(`\\b[LT]\\(\\s*${S}\\s*,\\s*${S}\\s*[,)]`, "g"), 2],
        [new RegExp(`"?\\bde"?:\\s*${S}\\s*,\\s*"?en"?:\\s*${S}`, "g"), 2],
        [new RegExp(`"?\\ben"?:\\s*${S}\\s*,\\s*"?de"?:\\s*${S}`, "g"), 1],
      ])
        for (const m of src.matchAll(re)) {
          let t;
          try {
            t = JSON.parse(`"${m[at]}"`);
          } catch (err) {
            continue;
          }
          if (/[A-Za-z]{3}/.test(t)) plain.set(t, where);
        }
      for (const m of src.matchAll(/\b[LT]\(\s*`[^`]*`\s*,\s*`([^`]*)`/g)) {
        let n = 0;
        const t = m[1].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${++n}}`);
        if (/[A-Za-z]{2}/.test(t.replace(/\{\d\}/g, ""))) filled.set(t, where);
      }
    }
  };
  walk(path.join(__dirname, "../core"));
  return { plain, filled };
}

test("language packs: every text of the core and the plugins is in the menu's part of each pack", () => {
  const { plain, filled } = writtenTexts();
  assert.ok(plain.size > 7000 && filled.size > 250);
  for (const l of ["fr", "pl", "pt", "ru"]) {
    const pack = JSON.parse(fs.readFileSync(path.join(__dirname, `../core/plugins/lang-${l}/${l}.json`), "utf8"));
    const missing = [...plain, ...filled].filter(([t]) => pack.core[t] === undefined).map(([t, where]) => `${where}: ${t}`);
    assert.deepEqual(missing.slice(0, 10), [], `${l}: ${missing.length} text(s) without a translation (sentences with values as {1}, {2})`);
  }
});

test("language packs: French has every text the finder knows, also those behind tx() (training, a new career)", () => {
  const pack = JSON.parse(fs.readFileSync(path.join(PLUGINS, "lang-fr", "fr.json"), "utf8"));
  const all = coreTexts();
  assert.ok(all.includes("Training Center") && all.includes("Create your player"), "the finder reads tx() calls");
  assert.deepEqual(all.filter((t) => pack.core[t] === undefined).slice(0, 10), []);
  assert.equal(pack.core["Training Center"], "Centre d'entraînement");
});

test("language packs: a sentence with its values in it finds its translation, names are left alone", () => {
  const { createPatterns } = require("../core/kernel/patterns");
  const tr = createPatterns({ "Sell {1}?": "Vender {1}?", "{1} of {2}": "{1} de {2}", "{1} leaves for {2} on {3}.": "{1} vai para {2} em {3}.", "Rank {1}": "Rank {1}!", "{1} of {2} this week": "{1} de {2} nesta semana", Plain: "x" });
  assert.equal(tr("Sell M0nkey M00n?"), "Vender M0nkey M00n?");
  assert.equal(tr("Zed leaves for NRG on 14 Nov."), "Zed vai para NRG em 14 Nov.");
  assert.equal(tr("3 of 5"), "3 de 5");
  assert.equal(tr("3 of 5 this week"), "3 de 5 nesta semana", "the most specific one");
  assert.equal(tr("Master of Puck"), null, "a title is no count");
  assert.equal(tr("Rank Up"), null);
  assert.equal(tr("Rank S"), "Rank S!");
  assert.equal(tr("Sell a? b"), null);
  assert.equal(tr(""), null);
  const { createI18n } = require("../core/renderer/i18n");
  const i18n = createI18n("en");
  assert.equal(i18n.t({ de: "x", en: "Sell Zed?" }), "Sell Zed?");
});
