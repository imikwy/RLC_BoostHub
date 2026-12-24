"use strict";

const { fill } = require("../kernel/fill");
const { createPatterns } = require("../kernel/patterns");

/**
 * Text in the BoostHub menus (the core). A text is either a key of the dictionaries below, or an object
 * { de: "...", en: "..." } (that is how plugins and settings give their labels).
 * {name} placeholders are filled from `vars`.
 */
const DICT = {
  de: {
    "quick.title": "Schnellnavigation",
    "quick.sub": "Direkt zu jedem Bereich wechseln",
    "game.old.title": "RL Career Hub {version} ist zu alt",
    "game.old.text": "BoostHub braucht RL Career Hub {min} oder neuer. Mit dieser Version fehlen Teile des Spiels: Antworten auf Y, 1v1 und 2v2 in Rocket League und mehr. Aktualisiere RL Career Hub und starte danach «Repair or update RLC BoostHub».",
    "hold.hold": "Halten",
    "hold.press": "Drücken",
    "hold.nav": "Navigation",
    "hold.social": "Social",
    "hold.navTip": "Halten: alle Bereiche auf einen Blick (links)",
    "hold.socialTip": "Halten: Freunde, Nachrichten, Posteingang und Einladungen (rechts)",
    "hint.sideTabs": "Tabs",
    "core.title": "BoostHub",
    "core.close": "Schliessen",
    "core.back": "Zurück",
    "core.restart": "Spiel neu starten",
    "core.restartNeeded": "Änderungen werden nach einem Neustart des Spiels aktiv.",
    "core.saved": "Gespeichert",
    "core.error": "Fehler: {msg}",
    "core.noBridge": "Die Verbindung zu BoostHub fehlt. Bitte das Spiel über die BoostHub-Verknüpfung starten.",
    "update.available": "RL Career Hub {version} ist installiert. Im BoostHub-Menü kannst du BoostHub darauf aktualisieren.",
    "update.banner": "RL Career Hub {version} ist installiert, BoostHub läuft noch auf {current}.",
    "update.run": "Jetzt aktualisieren",
    "page.settings": "Allgemein",
    "core.menu": "Menü",
    "hint.move": "Bewegen",
    "hint.moveKeys": "Bewegen",
    "hint.select": "Auswählen",
    "hint.back": "Zurück",
    "hint.close": "Schliessen",
    "hint.sections": "Bereich",
    "hint.tabs": "Tab",
    "hint.menu": "Menü",
    "page.plugins": "Plugins",
    "page.system": "System",
    "settings.section.general": "Allgemein",
    "settings.section.controls": "Steuerung",
    "settings.section.updates": "Updates",
    "settings.section.advanced": "Erweitert",
    "settings.careerOnly": "Nur mit geladener Karriere",
    "settings.reset": "Standard",
    "settings.none": "Keine Einstellungen.",
    "plugins.on": "Aktiv",
    "plugins.off": "Aus",
    "plugins.error": "Problem",
    "plugins.pending": "Startet beim Neustart",
    "plugins.stopping": "Aus nach Neustart",
    "plugins.builtin": "Mitgeliefert",
    "plugins.user": "Installiert",
    "plugins.community": "Community",
    "plugins.by": "von {author}",
    "plugins.communityWarn": "Community-Plugin: nicht von BoostHub gemacht oder geprüft. Plugins laufen mit vollem Zugriff auf das Spiel, deine Spielstände und deine Dateien. Installiere nur Plugins aus Quellen, denen du vertraust.",
    "plugins.enable": "Einschalten",
    "plugins.disable": "Ausschalten",
    "plugins.openFolder": "Plugin-Ordner öffnen",
    "plugins.empty": "Noch keine Plugins installiert. Lege einen Plugin-Ordner in den Plugin-Ordner und starte das Spiel neu.",
    "plugins.provides": "Stellt bereit",
    "plugins.needs": "Braucht",
    "plugins.careers": "Karrieren",
    "plugins.count": "{on} von {all} aktiv",
    "plugins.features": "Was es kann",
    "plugins.where": "Wo du es findest",
    "plugins.whereSection": "Bereich",
    "plugins.whereHome": "Startseite",
    "plugins.whereNone": "Läuft im Hintergrund, ohne eigene Seite.",
    "plugins.changes": "Was es im Spiel verändert",
    "plugins.effect.rating": "Wirkt aufs Match-Rating: {what}",
    "plugins.effect.morale": "Wirkt auf die Moral: {what}",
    "plugins.effect.training": "Wirkt aufs Training: {what}",
    "plugins.hooks": "Greift in {n} Spiel-Funktionen ein",
    "plugins.settings": "Einstellungen",
    "plugins.oneSetting": "1 Einstellung",
    "plugins.nSettings": "{n} Einstellungen",
    "plugins.nFeatures": "{n} Funktionen",
    "plugins.onePage": "1 Seite",
    "plugins.nPages": "{n} Seiten",
    "plugins.onHint": "Einschalten wirkt nach einem Neustart.",
    "plugins.offHint": "Ausschalten wirkt nach einem Neustart. Gespeichertes bleibt erhalten.",
    "plugins.alsoOn": "Mit eingeschaltet, weil es gebraucht wird: {names}",
    "plugins.alsoOff": "Mit ausgeschaltet, weil es ohne nicht läuft: {names}",
    "career.player": "Spieler",
    "career.manager": "Manager",
    "system.core": "BoostHub",
    "system.game": "Spiel",
    "system.career": "Karriere",
    "system.noCareer": "keine geladen",
    "system.parts": "Spiel-Anbindung",
    "system.hooks": "Eingriffe ins Spiel",
    "system.services": "Dienste",
    "system.log": "Log",
    "system.openLogs": "Log-Ordner öffnen",
    "system.found": "gefunden",
    "system.missing": "fehlt",
    "system.nobody": "niemand",
    "system.about": "BoostHub ist ein inoffizielles Add-on für RL Career Hub (von STA & Elekid). Nicht verbunden mit Psyonix oder Epic Games.",
    "system.feedback": "Fehler und Ideen: {url}",
  },
  en: {
    "quick.title": "Quick navigation",
    "quick.sub": "Jump straight to any screen",
    "game.old.title": "RL Career Hub {version} is too old",
    "game.old.text": "BoostHub needs RL Career Hub {min} or newer. With this version parts of the game are missing: answers on Y, 1v1 and 2v2 in Rocket League and more. Update RL Career Hub, then run \"Repair or update RLC BoostHub\".",
    "hold.hold": "Hold",
    "hold.press": "Press",
    "hold.nav": "Navigation",
    "hold.social": "Social",
    "hold.navTip": "Hold: every screen at a glance (left)",
    "hold.socialTip": "Hold: friends, messages, inbox and invites (right)",
    "hint.sideTabs": "Tabs",
    "core.title": "BoostHub",
    "core.close": "Close",
    "core.back": "Back",
    "core.restart": "Restart the game",
    "core.restartNeeded": "Changes take effect after the game restarts.",
    "core.saved": "Saved",
    "core.error": "Error: {msg}",
    "core.noBridge": "The link to BoostHub is missing. Start the game with the BoostHub shortcut.",
    "update.available": "RL Career Hub {version} is installed. Update BoostHub to it from the BoostHub menu.",
    "update.banner": "RL Career Hub {version} is installed, BoostHub still runs on {current}.",
    "update.run": "Update now",
    "page.settings": "General",
    "core.menu": "Menu",
    "hint.move": "Move",
    "hint.moveKeys": "Move",
    "hint.select": "Select",
    "hint.back": "Back",
    "hint.close": "Close",
    "hint.sections": "Section",
    "hint.tabs": "Tab",
    "hint.menu": "Menu",
    "page.plugins": "Plugins",
    "page.system": "System",
    "settings.section.general": "General",
    "settings.section.controls": "Controls",
    "settings.section.updates": "Updates",
    "settings.section.advanced": "Advanced",
    "settings.careerOnly": "Only with a career loaded",
    "settings.reset": "Default",
    "settings.none": "No settings.",
    "plugins.on": "Active",
    "plugins.off": "Off",
    "plugins.error": "Problem",
    "plugins.pending": "Starts after a restart",
    "plugins.stopping": "Off after a restart",
    "plugins.builtin": "Built in",
    "plugins.user": "Installed",
    "plugins.community": "Community",
    "plugins.by": "by {author}",
    "plugins.communityWarn": "Community plugin: not made or checked by BoostHub. Plugins run with full access to the game, your saves and your files. Only install plugins from sources you trust.",
    "plugins.enable": "Turn on",
    "plugins.disable": "Turn off",
    "plugins.openFolder": "Open plugin folder",
    "plugins.empty": "No plugins installed yet. Put a plugin folder in the plugin folder and restart the game.",
    "plugins.provides": "Provides",
    "plugins.needs": "Needs",
    "plugins.careers": "Careers",
    "plugins.count": "{on} of {all} active",
    "plugins.features": "What it does",
    "plugins.where": "Where you find it",
    "plugins.whereSection": "Section",
    "plugins.whereHome": "Home",
    "plugins.whereNone": "Runs in the background, without a page of its own.",
    "plugins.changes": "What it changes in the game",
    "plugins.effect.rating": "Changes the match rating: {what}",
    "plugins.effect.morale": "Changes morale: {what}",
    "plugins.effect.training": "Changes training: {what}",
    "plugins.hooks": "Hooks into {n} game functions",
    "plugins.settings": "Settings",
    "plugins.oneSetting": "1 setting",
    "plugins.nSettings": "{n} settings",
    "plugins.nFeatures": "{n} features",
    "plugins.onePage": "1 page",
    "plugins.nPages": "{n} pages",
    "plugins.onHint": "Turning it on works after a restart.",
    "plugins.offHint": "Turning it off works after a restart. What it saved stays.",
    "plugins.alsoOn": "Turned on with it, because it is needed: {names}",
    "plugins.alsoOff": "Turned off with it, because it can't run without: {names}",
    "career.player": "Player",
    "career.manager": "Manager",
    "system.core": "BoostHub",
    "system.game": "Game",
    "system.career": "Career",
    "system.noCareer": "none loaded",
    "system.parts": "Game link",
    "system.hooks": "Changes to the game",
    "system.services": "Services",
    "system.log": "Log",
    "system.openLogs": "Open log folder",
    "system.found": "found",
    "system.missing": "missing",
    "system.nobody": "nobody",
    "system.about": "BoostHub is an unofficial add-on for RL Career Hub (by STA & Elekid). Not affiliated with Psyonix or Epic Games.",
    "system.feedback": "Bugs and ideas: {url}",
  },
};

const { TABLES, ENGLISH } = require("./translations");

/**
 * @param {string} initial language code (any: the game's, or one from a language pack)
 * @param {{ gameText?: (english: string, lang: string) => string|null }} [opts]
 *   gameText: the game's own translation of an English text, if it has one
 */
function createI18n(initial, opts) {
  let lang = initial || "en";
  const gameText = (opts && opts.gameText) || (() => null);
  /** keys added by plugins: { de: { key: text } } */
  const extra = { de: {}, en: {} };
  /** translations added by language packs, keyed by English: { pl: { "Back": "Wstecz" } } */
  const byEnglish = {};
  /** sentences with values in them, by language (kernel/patterns.js) */
  const patterns = {};

  /** an English text in the current language, or null */
  function fromEnglish(en) {
    if (lang === "en" || typeof en !== "string") return null;
    const own = (byEnglish[lang] && byEnglish[lang][en]) || (TABLES[lang] && TABLES[lang][en]);
    if (own) return own;
    const game = gameText(en, lang);
    if (game && game !== en) return game;
    if (!patterns[lang]) patterns[lang] = createPatterns(byEnglish[lang]);
    return patterns[lang](en) || game || null;
  }

  function t(text, vars) {
    let s;
    if (text && typeof text === "object") {
      s = text[lang] ?? fromEnglish(text.en) ?? text.en ?? Object.values(text)[0] ?? "";
    } else {
      // a plugin's own key (ctx.i18n.add) too: in a language it lacks, its English is looked up like any text
      const en = (extra.en && extra.en[text]) ?? DICT.en[text];
      s = (extra[lang] && extra[lang][text]) ?? (DICT[lang] && DICT[lang][text]) ?? fromEnglish(en) ?? en ?? String(text ?? "");
    }
    return fill(s, vars);
  }

  return {
    t,
    get language() {
      return lang;
    },
    setLanguage(l) {
      if (typeof l === "string" && l) lang = l;
    },
    /** let a plugin add its own keys: add({ de: {...}, en: {...} }) */
    add(dicts) {
      for (const [l, words] of Object.entries(dicts || {})) extra[l] = Object.assign(extra[l] || {}, words);
    },
    /** a language pack's "core" part: { "<English>": "<translation>" } */
    addEnglish(code, words) {
      byEnglish[code] = Object.assign(byEnglish[code] || {}, words);
      delete patterns[code];
    },
  };
}

/** every English text the core knows (for language pack templates) */
function englishTexts() {
  return [...new Set([...Object.values(DICT.en), ...ENGLISH])];
}

/** the core's own translations of a language, keyed by English */
function translationsFor(code) {
  if (code === "de") {
    const out = {};
    for (const [key, en] of Object.entries(DICT.en)) if (DICT.de[key]) out[en] = DICT.de[key];
    return out;
  }
  return { ...(TABLES[code] || {}) };
}

module.exports = { createI18n, englishTexts, translationsFor };
