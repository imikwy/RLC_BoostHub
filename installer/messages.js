// @ts-check
"use strict";

/**
 * Everything the installer says, in German (Swiss spelling: "ss") and English. The language follows the Windows
 * display language (Install.bat passes it as BOOSTHUB_LANG): German for a German Windows, English for every other.
 * Install.bat and installer\run.cmd say the few things they need themselves, in the same two languages.
 */

/** @typedef {Record<string, any>} Vars */
/** @type {Record<string, { de: string | ((v: Vars) => string), en: string | ((v: Vars) => string) }>} */
const MESSAGES = {
  title: { de: (v) => `${v.app} – Installation`, en: (v) => `${v.app} – installation` },
  error: { de: "FEHLER", en: "ERROR" },

  hubGivenBad: {
    de: (v) => `In "${v.dir}" liegt kein RL Career Hub ("RL Career Hub.exe" und "resources\\app.asar" fehlen). Lass --hub weg, dann sucht Install.bat selbst.`,
    en: (v) => `"${v.dir}" is not an RL Career Hub folder ("RL Career Hub.exe" and "resources\\app.asar" are missing). Leave out --hub and Install.bat looks by itself.`,
  },
  hubNotFound: {
    de: (v) =>
      `RL Career Hub wurde auf diesem PC nicht gefunden.\n` +
      `Installiere zuerst RL Career Hub (${v.url}) und starte Install.bat danach noch einmal.\n` +
      `Liegt RL Career Hub in einem besonderen Ordner, gib ihn an: Install.bat --hub "D:\\Ordner\\RL Career Hub"`,
    en: (v) =>
      `RL Career Hub was not found on this PC.\n` +
      `Install RL Career Hub first (${v.url}), then start Install.bat again.\n` +
      `If RL Career Hub is in a special folder, name it: Install.bat --hub "D:\\Folder\\RL Career Hub"`,
  },
  hubFound: { de: (v) => `RL Career Hub ${v.version} gefunden: ${v.hub}`, en: (v) => `Found RL Career Hub ${v.version}: ${v.hub}` },
  hubRunning: {
    de: "RL Career Hub (oder BoostHub) ist noch offen. Bitte schliessen, auch im Infobereich der Taskleiste.\nDie Installation wartet und geht danach von selbst weiter (abbrechen: Strg+C).",
    en: "RL Career Hub (or BoostHub) is still open. Please close it, also in the system tray.\nThe installation waits and then carries on by itself (cancel: Ctrl+C).",
  },
  hubClosed: { de: "Geschlossen, es geht weiter.", en: "Closed, carrying on." },

  foreignClean: {
    de: (v) => `Dein RL Career Hub wurde von einem anderen Mod verändert. BoostHub nimmt die unveränderte Sicherung: ${v.file}`,
    en: (v) => `Your RL Career Hub was changed by another mod. BoostHub uses the untouched backup: ${v.file}`,
  },
  foreignNoClean: {
    de: (v) =>
      `Dein RL Career Hub in ${v.hub} wurde von einem anderen Mod (z. B. RLC Hub Addon Manager) verändert,\n` +
      `und eine unveränderte Sicherung von Version ${v.version} gibt es nicht.\n` +
      `Installiere RL Career Hub neu (Installer von ${v.url} nochmals ausführen) und starte Install.bat danach noch einmal.`,
    en: (v) =>
      `Your RL Career Hub in ${v.hub} was changed by another mod (e.g. RLC Hub Addon Manager),\n` +
      `and there is no untouched backup of version ${v.version}.\n` +
      `Reinstall RL Career Hub (run the installer from ${v.url} again), then start Install.bat again.`,
  },

  copyUpdate: { de: (v) => `Spiel-Update ${v.from} -> ${v.to}: das Spiel wird neu kopiert ...`, en: (v) => `Game update ${v.from} -> ${v.to}: copying the game again ...` },
  copyFirst: { de: "Das Spiel wird kopiert (einmalig, ein paar hundert MB) ...", en: "Copying the game (once, a few hundred MB) ..." },
  copyLabel: { de: "Spiel", en: "Game" },
  patching: { de: (v) => `${v.app}-Anbindung wird ins Spiel eingetragen ...`, en: (v) => `Adding the ${v.app} hook to the game ...` },
  placedDev: {
    de: (v) => `${v.app} verlinkt (Entwicklermodus): Änderungen im Repository gelten nach einem Spielneustart.`,
    en: (v) => `${v.app} linked (developer mode): changes in the repository apply after a game restart.`,
  },
  placed: { de: (v) => `${v.app} installiert.`, en: (v) => `${v.app} installed.` },
  placedSelf: {
    de: (v) => `${v.app} läuft aus diesem Ordner und bleibt, wie es ist. Für eine neue Version: neues ZIP herunterladen, Install.bat starten.`,
    en: (v) => `${v.app} runs from this folder and stays as it is. For a new version: download the new ZIP and start its Install.bat.`,
  },

  savesBackup: { de: (v) => `Bisherige Spielstände gesichert: ${v.dir}`, en: (v) => `Earlier saves backed up: ${v.dir}` },
  savesImport: { de: (v) => `Spielstände und Einstellungen werden übernommen aus: ${v.dir}`, en: (v) => `Taking over saves and settings from: ${v.dir}` },
  botsCopy: {
    de: (v) => `Die Community-Bots kommen mit (${v.mb} MB in ${v.files} Dateien). Das kann ein paar Minuten dauern, bitte offen lassen.`,
    en: (v) => `The community bots come along (${v.mb} MB in ${v.files} files). This can take a few minutes, please leave this open.`,
  },
  botsLabel: { de: "Bots", en: "Bots" },
  botsLater: { de: (v) => `Die Bots wurden nicht ganz kopiert (${v.why}). BoostHub bietet sie im Spiel zum Installieren an.`, en: (v) => `The bots were not copied completely (${v.why}). BoostHub offers to install them in the game.` },
  savesNone: { de: "Keine Spielstände gefunden: Start mit leerem Spielstand-Ordner.", en: "No saves found: starting with an empty save folder." },
  savesKept: { de: "Vorhandene Spielstände bleiben unverändert.", en: "Existing saves stay as they are." },

  shortcutOk: { de: "Verknüpfung auf dem Desktop erstellt.", en: "Desktop shortcut created." },
  rootOneDrive: {
    de: (v) => `Deine Dokumente liegen in OneDrive: ${v.app} kommt deshalb nach ${v.root}, damit OneDrive das Spiel und die Spielstände nicht hochlädt.`,
    en: (v) => `Your Documents are in OneDrive: ${v.app} goes to ${v.root} instead, so OneDrive does not upload the game and the saves.`,
  },
  desktopHub: {
    de: (v) => `Das Symbol "RL Career Hub" auf dem Desktop startet jetzt ${v.app}. Den normalen RL Career Hub gibt es weiter im Startmenü (abschalten: ${v.app} → Einstellungen → Setup).`,
    en: (v) => `The "RL Career Hub" icon on the desktop now starts ${v.app}. The plain RL Career Hub is still in the Start menu (to turn this off: ${v.app} → Settings → Setup).`,
  },
  shortcutFail: { de: (v) => `Verknüpfung konnte nicht erstellt werden: starte mit "Start ${v.app}.bat".`, en: (v) => `Could not create the shortcut: start with "Start ${v.app}.bat".` },
  oldFileRemoved: { de: (v) => `Alte Datei entfernt: ${v.file}`, en: (v) => `Old file removed: ${v.file}` },

  pluginsOn: {
    de: (v) => `Alle Plugins eingeschaltet, auch: ${v.list} (abschalten im BoostHub-Menü unter Plugins).`,
    en: (v) => `Every plugin turned on, also: ${v.list} (turn off in the BoostHub menu under Plugins).`,
  },

  bmInstalled: { de: "BakkesMod-Plugin RLCareerCore eingerichtet.", en: "BakkesMod plugin RLCareerCore set up." },
  bmCurrent: { de: "BakkesMod-Plugin RLCareerCore ist schon aktuell.", en: "BakkesMod plugin RLCareerCore is already up to date." },
  bmOff: { de: "BakkesMod-Plugin: in den Einstellungen ausgeschaltet, bleibt draussen.", en: "BakkesMod plugin: turned off in the settings, left out." },
  bmMissing: {
    de: "BakkesMod nicht gefunden: kein Problem. Installierst du BakkesMod später, richtet BoostHub sein Plugin beim Spielstart selbst ein.",
    en: "BakkesMod not found: no problem. If you install BakkesMod later, BoostHub sets up its plugin by itself when the game starts.",
  },
  bmRlRunning: {
    de: "Rocket League läuft gerade: das BakkesMod-Plugin richtet BoostHub selbst ein, sobald Rocket League geschlossen ist.",
    en: "Rocket League is running: BoostHub sets up the BakkesMod plugin by itself once Rocket League is closed.",
  },
  bmUnknown: {
    de: "Ob Rocket League läuft, liess sich nicht prüfen: das BakkesMod-Plugin richtet BoostHub später selbst ein.",
    en: "Could not check whether Rocket League runs: BoostHub sets up the BakkesMod plugin later by itself.",
  },
  stepFailed: {
    de: (v) => `Schritt "${v.step}" ging nicht (${v.why}). Die Installation geht weiter; Einzelheiten in logs\\install.log.`,
    en: (v) => `Step "${v.step}" did not work (${v.why}). The install goes on; details in logs\\install.log.`,
  },
  bmLater: {
    de: (v) => `BakkesMod-Plugin noch nicht eingerichtet (${v.why}): BoostHub versucht es beim Spielstart selbst wieder.`,
    en: (v) => `BakkesMod plugin not set up yet (${v.why}): BoostHub tries again by itself when the game starts.`,
  },

  done: { de: (v) => `Fertig! ${v.app} ${v.core} für RL Career Hub ${v.game} ist in ${v.root}`, en: (v) => `Done! ${v.app} ${v.core} for RL Career Hub ${v.game} is in ${v.root}` },
  howToStart: {
    de: (v) => `Starte das Spiel mit der Verknüpfung "${v.app}". Im Spiel öffnet F10 (oder Start am Controller) das ${v.app}-Menü.`,
    en: (v) => `Start the game with the "${v.app}" shortcut. In the game, F10 (or Start on a controller) opens the ${v.app} menu.`,
  },
  starting: { de: (v) => `${v.app} startet ...`, en: (v) => `Starting ${v.app} ...` },
  startFailed: { de: (v) => `${v.app} liess sich nicht starten (${v.why}): starte es mit der Verknüpfung.`, en: (v) => `Could not start ${v.app} (${v.why}): start it with the shortcut.` },

  // ---------------------------------------------------------------- the uninstall (uninstall.js)
  unTitle: { de: (v) => `${v.app} – Deinstallation`, en: (v) => `${v.app} – uninstall` },
  unRefused: {
    de: (v) =>
      v.why === "repo"
        ? `"${v.root}" ist ein Quellcode-Ordner (.git): den löscht die Deinstallation nie. Nichts wurde entfernt.`
        : v.why === "noInstall"
          ? `In "${v.root}" ist kein ${v.app} installiert (install.json fehlt). Nichts wurde entfernt.`
          : `"${v.root}" darf die Deinstallation nicht löschen. Nichts wurde entfernt.`,
    en: (v) =>
      v.why === "repo"
        ? `"${v.root}" is a source checkout (.git): the uninstall never deletes one. Nothing was removed.`
        : v.why === "noInstall"
          ? `"${v.root}" holds no ${v.app} install (install.json is missing). Nothing was removed.`
          : `The uninstall may not delete "${v.root}". Nothing was removed.`,
  },
  unWhat: {
    de: (v) =>
      `Das entfernt ${v.app} von diesem PC:\n` +
      `  - den Ordner ${v.root} (die Spielkopie, BoostHub, deine Plugins, Einstellungen und BoostHub-Spielstände)\n` +
      `  - die Verknüpfung "${v.app}" auf dem Desktop; das Symbol "RL Career Hub" startet wieder das normale Spiel\n` +
      `  - das BakkesMod-Plugin von BoostHub\n` +
      `RL Career Hub selbst, seine eigenen Spielstände, Rocket League und BakkesMod bleiben.`,
    en: (v) =>
      `This removes ${v.app} from this PC:\n` +
      `  - the folder ${v.root} (the game copy, BoostHub, your plugins, settings and BoostHub saves)\n` +
      `  - the "${v.app}" shortcut on the desktop; the "RL Career Hub" icon starts the normal game again\n` +
      `  - BoostHub's BakkesMod plugin\n` +
      `RL Career Hub itself, its own saves, Rocket League and BakkesMod stay.`,
  },
  unAsk: {
    de: (v) =>
      `Was passiert mit deinen BoostHub-Spielständen (${v.size})?\n` +
      `  1 = eine Kopie behalten (in ${v.dest}), dann deinstallieren\n` +
      `  2 = alles löschen\n` +
      `  3 = abbrechen\n` +
      `Drücke 1, 2 oder 3:`,
    en: (v) =>
      `What about your BoostHub saves (${v.size})?\n` +
      `  1 = keep a copy (in ${v.dest}), then uninstall\n` +
      `  2 = delete everything\n` +
      `  3 = cancel\n` +
      `Press 1, 2 or 3:`,
  },
  unNoAnswer: {
    de: (v) => `Keine Antwort erhalten: nichts wurde entfernt. Im Spiel geht es auch: Einstellungen, Setup, "${v.app.replace("RLC ", "")} deinstallieren".`,
    en: (v) => `No answer came: nothing was removed. It also works in the game: Settings, Setup, "Uninstall ${v.app.replace("RLC ", "")}".`,
  },
  unCancelled: { de: "Abgebrochen: nichts wurde entfernt.", en: "Cancelled: nothing was removed." },
  unWaitHub: { de: (v) => `${v.app} ist noch offen: schliesse es, danach geht es von selbst weiter ...`, en: (v) => `${v.app} is still open: close it and the uninstall goes on by itself ...` },
  unWaitRl: {
    de: "Rocket League ist offen und hält das BakkesMod-Plugin von BoostHub: schliesse Rocket League, danach geht es von selbst weiter ...",
    en: "Rocket League is open and holds BoostHub's BakkesMod plugin: close Rocket League and the uninstall goes on by itself ...",
  },
  unGoOn: { de: "Geschlossen, es geht weiter.", en: "Closed, going on." },
  unBackupLabel: { de: "Spielstände kopieren", en: "Copying saves" },
  unBackupFailed: {
    de: (v) => `Die Spielstände liessen sich nicht kopieren (${v.why}). Nichts wurde entfernt. Mach Platz frei oder wähle "alles löschen" (vorher von Hand sichern: ${v.data}).`,
    en: (v) => `Could not copy your saves (${v.why}). Nothing was removed. Free some space, or pick "delete everything" (copy them by hand first: ${v.data}).`,
  },
  unBackupDone: {
    de: (v) => `Spielstände gesichert in ${v.dir}\n  Für eine neue Installation: Install.bat --import "${v.data}"`,
    en: (v) => `Saves kept in ${v.dir}\n  To take them into a new install: Install.bat --import "${v.data}"`,
  },
  unDesktop: { de: (v) => `Desktop aufgeräumt (${v.list}).`, en: (v) => `Desktop cleaned up (${v.list}).` },
  unBm: { de: "BakkesMod-Plugin von BoostHub entfernt.", en: "BoostHub's BakkesMod plugin removed." },
  unBmFailed: {
    de: (v) => `Das BakkesMod-Plugin liess sich nicht entfernen (${v.why}). Entferne es von Hand: ${v.dll} und die Zeile "plugin load rlcareercore" in ${v.cfg}.`,
    en: (v) => `Could not remove the BakkesMod plugin (${v.why}). Remove it by hand: ${v.dll} and the line "plugin load rlcareercore" in ${v.cfg}.`,
  },
  unRemoving: { de: (v) => `Lösche ${v.root} ...`, en: (v) => `Deleting ${v.root} ...` },
  unLeft: {
    de: (v) => `Einiges liess sich nicht löschen (noch in Gebrauch?): ${v.list}\n  Lösche den Ordner ${v.root} von Hand, wenn ihn nichts mehr benutzt.`,
    en: (v) => `Some files could not be deleted (still in use?): ${v.list}\n  Delete the folder ${v.root} by hand once nothing uses it.`,
  },
  unDone: {
    de: (v) => `Fertig: ${v.app} ist entfernt. RL Career Hub, Rocket League und BakkesMod sind unverändert.`,
    en: (v) => `Done: ${v.app} is removed. RL Career Hub, Rocket League and BakkesMod were not touched.`,
  },
  unAgain: { de: "Neu installieren: die neueste Version herunterladen und Install.bat starten.", en: "To install it again: download the newest release and start Install.bat." },
};

/**
 * A message in a language, with its values filled in. Unknown keys come back as the key, never an error.
 * @param {"de"|"en"|string} lang @param {string} key @param {Vars} [vars]
 */
function message(lang, key, vars = {}) {
  const m = MESSAGES[key];
  if (!m) return key;
  const text = lang === "de" ? m.de : m.en;
  return typeof text === "function" ? text(vars) : text;
}

module.exports = { MESSAGES, message };
