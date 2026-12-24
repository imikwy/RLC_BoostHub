"use strict";

/**
 * Setup wizard: what the probed facts mean, in plain words. Pure: facts in, steps out (no files, no game).
 *
 * facts (probe.js collects them; every part may be missing when the game could not tell):
 *   hub          the game's own setup functions were found (machine, bakkesSetup)
 *   rlRunning    true / false / null (unknown)
 *   rl           { platform, dir, exe, buildId, updatePending, manual } or null (not found)
 *   bm           { dir, exe, version, supportedBuilds[], running }
 *   hubPart      { installed, checks: { plugin, autoload, rconPlugin, rconEnabled, allowlist }, shipped } or null
 *   ownPart      car-presets' "bm-plugin" state { bm, dll, line, same, enabled, shipped, alive, last } or null
 *   careerPlus   RL Career+'s BakkesMod plugin is loaded at every start (plugins.cfg), its DLL is there
 *   carPresets   is the car-presets plugin there and on (null: unknown)
 *   bots         true / false / null
 *   rcon         { port, state: "free"|"busy"|"listening"|"silent"|"unknown", owner, injected: true|false|null }
 *   quarantine   { hub, own, rcon }: a DLL we (or BakkesMod) put in place is gone or empty now
 *   saves        { root, install: install.json or null, dir, count, broken: [{ id, why }] }
 *   plugins      [{ id, name, enabled, source, status }] or null; restartNeeded
 *   updates      { auto, betas, dev } (BoostHub's own updates, core settings) or null
 *
 * A step: { id, title, what, state, headline, lines: [[label, value]], items: [{ label, state, text }],
 *           notes: [{ kind, text }], fix: { id, label, blocked } | null, actions: [{ id, label }],
 *           toggles: [{ key, label, text, value }] (core settings the player switches right here) }
 * state: "ok" (all good), "fix" (one click fixes it), "you" (needs the player), "info" (nothing to do), "off" (not
 * possible yet, an earlier step comes first). Texts are { de, en }.
 */

const L = (de, en) => ({ de, en });

/** where the official BakkesMod download is (opened in the browser, never downloaded by us) */
const LINKS = {
  bakkesmod: "https://bakkesmod.com/download.php",
};

const ORDER = ["rl", "bakkesmod", "hub-bm", "own-bm", "bots", "plugins", "updates", "saves", "trouble"];

const isOk = (x) => !!(x && x.ok);

/** the BakkesMod plugins folder, for texts about antivirus exceptions */
function pluginsFolder(facts) {
  const dir = facts.bm && facts.bm.dir;
  return dir ? `${dir}\\plugins` : "%APPDATA%\\bakkesmod\\bakkesmod\\plugins";
}

const closeRl = L("Schliesse zuerst Rocket League: solange es läuft, hält BakkesMod seine Dateien fest.", "Close Rocket League first: while it runs, BakkesMod holds on to its files.");

function antivirusText(facts, file) {
  return L(
    `${file} war schon an seinem Platz und ist jetzt weg oder leer. Meist hat das Antivirenprogramm die Datei in die Quarantäne geschoben. Stell sie dort wieder her und füge eine Ausnahme für diesen Ordner hinzu: ${pluginsFolder(facts)} (Windows-Sicherheit: Viren- & Bedrohungsschutz → Einstellungen verwalten → Ausschlüsse). Dann hier nochmal reparieren.`,
    `${file} was in place and is gone or empty now. Usually the antivirus moved it to quarantine. Restore it there and add an exception for this folder: ${pluginsFolder(facts)} (Windows Security: Virus & threat protection → Manage settings → Exclusions). Then repair here again.`
  );
}

// ------------------------------------------------------------------ the steps

function stepRl(facts) {
  const s = base("rl", L("Rocket League", "Rocket League"), L(
    "Deine Karriere-Spiele finden in Rocket League statt: RL Career Hub startet das Spiel für dich, mit den richtigen Teams und Bots. Dafür muss es wissen, wo Rocket League liegt (Steam oder Epic Games).",
    "Your career matches are played in Rocket League: RL Career Hub starts the game for you, with the right teams and bots. For that it needs to know where Rocket League is (Steam or Epic Games)."
  ));
  if (!facts.hub) return unknownStep(s);
  const rl = facts.rl;
  if (!rl) {
    s.state = "you";
    s.headline = L("Rocket League wurde nicht gefunden.", "Rocket League was not found.");
    s.notes.push({
      kind: "",
      text: L(
        "Installiere Rocket League über Steam oder Epic Games und starte es einmal. Liegt es an einem ungewöhnlichen Ort, wähle die RocketLeague.exe auf der Setup-Seite von RL Career Hub. Ohne Rocket League kannst du deine Spiele nur simulieren.",
        "Install Rocket League through Steam or Epic Games and start it once. If it is in an unusual place, pick RocketLeague.exe on RL Career Hub's Setup page. Without Rocket League you can only simulate your matches."
      ),
    });
    s.actions.push({ id: "recheck", label: L("Nochmal prüfen", "Check again") });
    return s;
  }
  s.state = "ok";
  const platform = rl.platform === "epic" ? "Epic Games" : rl.platform === "steam" ? "Steam" : String(rl.platform || "?");
  s.headline = L(`Gefunden (${platform}).`, `Found (${platform}).`);
  s.lines.push([L("Plattform", "Platform"), platform + (rl.manual ? " *" : "")]);
  if (rl.dir) s.lines.push([L("Ordner", "Folder"), rl.dir]);
  if (rl.buildId) s.lines.push([L("Version (Build)", "Version (build)"), String(rl.buildId)]);
  if (rl.manual) s.notes.push({ kind: "", text: L("* Von Hand gewählt (Setup-Seite von RL Career Hub).", "* Picked by hand (RL Career Hub's Setup page).") });
  if (rl.updatePending) s.notes.push({ kind: "warn", text: L("Steam hat für Rocket League ein Update offen. Lass es fertig laden, bevor du spielst.", "Steam has an update for Rocket League waiting. Let it finish before you play.") });
  return s;
}

function stepBakkesMod(facts) {
  const s = base("bakkesmod", L("BakkesMod", "BakkesMod"), L(
    "BakkesMod ist ein kostenloses Zusatzprogramm für Rocket League. RL Career Hub braucht es, um deine Karriere-Spiele in Rocket League zu starten und das Ergebnis danach zu lesen. Du installierst es einmal selbst, von der offiziellen Seite; der Hub startet es danach bei jedem Spiel von allein.",
    "BakkesMod is a free add-on for Rocket League. RL Career Hub needs it to start your career matches in Rocket League and to read the result afterwards. You install it once yourself, from its official page; after that the hub starts it by itself for every match."
  ));
  if (!facts.hub) return unknownStep(s);
  const bm = facts.bm || {};
  const download = { id: "open-bm-download", label: L("Download-Seite öffnen", "Open the download page"), gold: true };
  const recheck = { id: "recheck", label: L("Nochmal prüfen", "Check again") };
  if (!bm.dir) {
    s.state = "you";
    s.headline = L("BakkesMod ist nicht installiert.", "BakkesMod is not installed.");
    s.notes.push({
      kind: "",
      text: L(
        "1. Öffne die Download-Seite und lade BakkesMod herunter.\n2. Installiere es und starte es einmal, bis es fertig eingerichtet ist.\n3. Komm zurück und drück \"Nochmal prüfen\".\nOhne BakkesMod geht alles im Hub, aber deine Spiele lassen sich nur simulieren, nicht in Rocket League spielen.",
        "1. Open the download page and download BakkesMod.\n2. Install it and start it once, until it has finished setting itself up.\n3. Come back and press \"Check again\".\nWithout BakkesMod everything in the hub works, but your matches can only be simulated, not played in Rocket League."
      ),
    });
    s.actions.push(download, recheck);
    return s;
  }
  s.lines.push([L("Daten-Ordner", "Data folder"), bm.dir]);
  if (bm.version) s.lines.push([L("Version", "Version"), String(bm.version)]);
  if (!bm.exe) {
    s.state = "you";
    s.headline = L("Der Ordner ist da, das Programm (BakkesMod.exe) fehlt.", "The folder is there, the program (BakkesMod.exe) is missing.");
    s.notes.push({ kind: "", text: L("Installiere BakkesMod neu (Download-Seite), dann \"Nochmal prüfen\". Der Hub braucht das Programm, um BakkesMod vor einem Spiel zu starten.", "Install BakkesMod again (download page), then \"Check again\". The hub needs the program to start BakkesMod before a match.") });
    s.actions.push(download, recheck);
    return s;
  }
  s.lines.push([L("Programm", "Program"), bm.exe]);
  s.state = "ok";
  s.headline = L("Installiert.", "Installed.");
  return s;
}

const HUB_ITEMS = [
  ["plugin", L("Karriere-Plugin des Hubs (rlcareermode.dll)", "The hub's career plugin (rlcareermode.dll)")],
  ["autoload", L("Wird beim Start geladen (plugins.cfg)", "Loaded at start (plugins.cfg)")],
  ["rconPlugin", L("Fernsteuerung von BakkesMod (rconplugin.dll)", "BakkesMod's remote control (rconplugin.dll)")],
  ["rconEnabled", L("Fernsteuerung eingeschaltet (rcon_enabled 1 in config.cfg)", "Remote control switched on (rcon_enabled 1 in config.cfg)")],
  ["allowlist", L("Erlaubte Befehle (rcon_commands.cfg)", "Allowed commands (rcon_commands.cfg)")],
];

function stepHubPart(facts) {
  const s = base("hub-bm", L("RL Career Hub in BakkesMod", "RL Career Hub in BakkesMod"), L(
    "RL Career Hub legt ein paar eigene Dinge in BakkesMod ab: sein Karriere-Plugin, das das Spiel startet und das Ergebnis liest, und die Fernsteuerung (RCON), über die der Hub während des Spiels mit Rocket League spricht. Dazu gehören zwei Zeilen in plugins.cfg, \"rcon_enabled 1\" in config.cfg und eine Liste der Befehle, die der Hub schicken darf. Alles davon richtet \"Reparieren\" ein.",
    "RL Career Hub puts a few things of its own into BakkesMod: its career plugin, which starts the match and reads the result, and the remote control (RCON) the hub uses to talk to Rocket League during the match. That includes two lines in plugins.cfg, \"rcon_enabled 1\" in config.cfg and a list of commands the hub may send. \"Repair\" sets all of it up."
  ));
  if (!facts.hub) return unknownStep(s);
  if (!facts.bm || !facts.bm.dir) return offStep(s, L("Kommt nach BakkesMod (Schritt 2).", "Comes after BakkesMod (step 2)."));
  const part = facts.hubPart;
  if (!part || !part.checks) return unknownStep(s);
  const c = part.checks;
  for (const [key, label] of HUB_ITEMS) {
    const x = c[key];
    const ok = isOk(x);
    let text = null;
    if (!ok && key === "plugin") text = x && x.stale ? L("veraltet", "out of date") : L("fehlt", "missing");
    if (!ok && key === "autoload" && x && Array.isArray(x.missing) && x.missing.length) text = L(`fehlt: ${x.missing.join(", ")}`, `missing: ${x.missing.join(", ")}`);
    if (!ok && key === "allowlist" && x && Array.isArray(x.missing)) text = L(`${x.missing.length} fehlen`, `${x.missing.length} missing`);
    if (!ok && key === "rconEnabled") text = L("aus", "off");
    if (!ok && key === "rconPlugin") text = L("fehlt: gehört zu BakkesMod selbst", "missing: part of BakkesMod itself");
    s.items.push({ label, state: ok ? "ok" : key === "rconPlugin" ? "bad" : "warn", text });
  }
  const fixable = ["plugin", "autoload", "rconEnabled", "allowlist"].filter((k) => !isOk(c[k]));
  const rconPluginMissing = !isOk(c.rconPlugin);
  if (!fixable.length && !rconPluginMissing) {
    s.state = "ok";
    s.headline = L("Alles eingerichtet.", "All set up.");
  } else if (fixable.length) {
    s.state = "fix";
    s.headline = L("Nicht vollständig: ein Klick richtet es ein.", "Not complete: one click sets it up.");
    s.fix = { id: "hub-bm", label: L("Reparieren", "Repair"), blocked: facts.rlRunning === true ? closeRl : null };
    if (part.shipped === false) s.notes.push({ kind: "bad", text: L("Das Karriere-Plugin fehlt in RL Career Hub selbst. Installiere RL Career Hub neu und starte danach \"Repair or update RLC BoostHub\".", "The career plugin is missing in RL Career Hub itself. Install RL Career Hub again, then run \"Repair or update RLC BoostHub\".") });
  } else {
    s.state = "you";
    s.headline = L("BakkesMod selbst ist unvollständig.", "BakkesMod itself is incomplete.");
  }
  if (rconPluginMissing) {
    s.notes.push({
      kind: "bad",
      text: L(
        "rconplugin.dll gehört zu BakkesMod. Fehlt sie, hat oft das Antivirenprogramm sie entfernt, oder die Installation ist kaputt: installiere BakkesMod neu (Download-Seite) und füge eine Ausnahme für " + pluginsFolder(facts) + " hinzu.",
        "rconplugin.dll belongs to BakkesMod. If it is missing, the antivirus often removed it, or the install is broken: install BakkesMod again (download page) and add an exception for " + pluginsFolder(facts) + "."
      ),
    });
    s.actions.push({ id: "open-bm-download", label: L("Download-Seite öffnen", "Open the download page") });
  }
  if (facts.quarantine && facts.quarantine.hub) s.notes.push({ kind: "bad", text: antivirusText(facts, "rlcareermode.dll") });
  if (facts.bm && facts.bm.dir) s.actions.push({ id: "open-bm-folder", label: L("Plugin-Ordner öffnen", "Open the plugins folder") });
  return s;
}

function stepOwnPart(facts) {
  const s = base("own-bm", L("BoostHub in BakkesMod", "BoostHub in BakkesMod"), L(
    "BoostHub hat ein eigenes kleines BakkesMod-Plugin (RLCareerCore.dll). Es bringt den Auto-Editor direkt in Rocket League, Hinweise im Spiel, das Aufgeben eines Spiels und das Halten beim Anstoss. Fehlt es, läuft alles andere ganz normal.",
    "BoostHub has a small BakkesMod plugin of its own (RLCareerCore.dll). It brings the car editor right into Rocket League, notices in the match, forfeiting a match and the kickoff hold. Without it, everything else works as usual."
  ));
  if (!facts.bm || !facts.bm.dir) return offStep(s, L("Kommt nach BakkesMod (Schritt 2).", "Comes after BakkesMod (step 2)."));
  const own = facts.ownPart;
  if (!own) {
    if (facts.carPresets === "off") return offStep(s, L("Gehört zum Plugin \"Auto-Presets\", das aus ist. Schalte es in Schritt 6 ein.", "Part of the \"Auto-Presets\" plugin, which is off. Turn it on in step 6."));
    if (facts.carPresets === "pending") return offStep(s, L("Das Plugin \"Auto-Presets\" startet nach dem Neustart; dann richtet es sich selbst ein.", "The \"Auto-Presets\" plugin starts after the restart; then it sets itself up."));
    return unknownStep(s);
  }
  const blocked = facts.rlRunning === true || own.alive ? closeRl : null;
  if (own.dir) s.lines.push([L("Ziel", "Target"), `${own.dir}\\plugins\\RLCareerCore.dll`]);
  if (!own.shipped) {
    s.state = "you";
    s.headline = L("Die Datei fehlt in BoostHub selbst.", "The file is missing in BoostHub itself.");
    s.notes.push({ kind: "", text: L("Starte \"Repair or update RLC BoostHub\" im BoostHub-Ordner; es legt die Datei wieder hin.", "Run \"Repair or update RLC BoostHub\" in the BoostHub folder; it puts the file back.") });
    return s;
  }
  if (!own.enabled) {
    s.state = "fix";
    s.headline = L("In den Einstellungen ausgeschaltet (Auto-Presets → Editor in Rocket League).", "Switched off in the settings (Auto-Presets → Editor in Rocket League).");
    s.fix = { id: "own-bm", label: L("Einschalten und installieren", "Turn on and install"), blocked, enable: true };
    return s;
  }
  if (own.dll && own.line && own.same) {
    s.state = "ok";
    s.headline = own.alive ? L("Installiert, läuft gerade in Rocket League.", "Installed, running in Rocket League right now.") : L("Installiert und aktuell.", "Installed and up to date.");
  } else {
    s.state = "fix";
    s.headline = own.dll && !own.same ? L("Eine ältere Version ist installiert.", "An older version is installed.") : L("Noch nicht installiert.", "Not installed yet.");
    s.fix = { id: "own-bm", label: own.dll ? L("Aktualisieren", "Update") : L("Installieren", "Install"), blocked };
    if (own.last && !own.last.ok && own.last.why) s.notes.push({ kind: "warn", text: L(`Letzter Versuch: ${own.last.why}`, `Last attempt: ${own.last.why}`) });
  }
  if (facts.quarantine && facts.quarantine.own) s.notes.push({ kind: "bad", text: antivirusText(facts, "RLCareerCore.dll") });
  if (facts.careerPlus) {
    s.notes.push({
      kind: "",
      text: L(
        "RL Career+ (eine andere Mod) lädt sein BakkesMod-Plugin auch hier. BoostHub schaltet dessen Anzeigetafel vor seinen Spielen aus. Brauchst du RL Career+ nicht mehr: starte es einmal in der neuesten Version und schliesse es wieder, dann lädt sein Plugin nicht mehr mit.",
        "RL Career+ (another mod) loads its BakkesMod plugin here too. BoostHub switches its scoreboard off before its own matches. If you no longer use RL Career+: start its newest version once and close it again, then its plugin no longer loads."
      ),
    });
  }
  return s;
}

function stepBots(facts) {
  const s = base("bots", L("Bots (RLBot und Python)", "Bots (RLBot and Python)"), L(
    "Deine Gegner und Mitspieler sind Community-Bots (z. B. Nexto). Sie laufen über RLBot, ein Programm mit Python. RL Career Hub bringt beides mit, du installierst nichts davon selbst. Ohne sie gehen keine 1v1- und 2v2-Spiele und kein Zuschauen.",
    "Your opponents and team mates are community bots (Nexto, for example). They run through RLBot, a program using Python. RL Career Hub ships both; you install none of it yourself. Without them there are no 1v1 and 2v2 matches and no watching."
  ));
  if (!facts.hub || facts.bots == null) return unknownStep(s);
  if (facts.bots) {
    s.state = "ok";
    s.headline = L("Vorhanden.", "Present.");
    return s;
  }
  s.state = "you";
  s.headline = L("Die Community-Bots sind noch nicht installiert.", "The community bots are not installed yet.");
  s.notes.push({
    kind: "",
    text: L(
      "Öffne eine Karriere: Dort bietet dir der Hub an, sie zu installieren (einmalig, rund 320 MB). Klappt das nicht, installiere RL Career Hub neu und starte danach \"Repair or update RLC BoostHub\" im BoostHub-Ordner.",
      "Open a career: the hub offers to install them there (once, about 320 MB). If that does not work, install RL Career Hub again, then run \"Repair or update RLC BoostHub\" in the BoostHub folder."
    ),
  });
  return s;
}

function stepPlugins(facts) {
  const s = base("plugins", L("BoostHub-Plugins", "BoostHub plugins"), L(
    "BoostHub besteht aus Plugins: jedes bringt einen Teil, zum Beispiel Ranked, Turniere oder die Auto-Presets. Die eingebauten sind normalerweise alle an. Hier siehst du, welche aus sind; jedes kannst du später unter Einstellungen → Plugins einzeln schalten.",
    "BoostHub is made of plugins: each brings one part, for example Ranked, tournaments or the car presets. The built-in ones are normally all on. Here you see which are off; you can switch each one later under Settings → Plugins."
  ));
  const list = Array.isArray(facts.plugins) ? facts.plugins : null;
  if (!list) return unknownStep(s);
  const builtin = list.filter((p) => p.source === "builtin");
  const off = builtin.filter((p) => !p.enabled);
  const broken = list.filter((p) => p.enabled && p.status === "error");
  if (!off.length) {
    s.state = "ok";
    s.headline = L(`Alle ${builtin.length} eingebauten Plugins sind an.`, `All ${builtin.length} built-in plugins are on.`);
  } else {
    s.state = "fix";
    s.headline = off.length === 1 ? L("1 eingebautes Plugin ist aus.", "1 built-in plugin is off.") : L(`${off.length} eingebaute Plugins sind aus.`, `${off.length} built-in plugins are off.`);
    for (const p of off) s.items.push({ label: p.name || p.id, state: "warn", text: L("aus", "off") });
    s.fix = { id: "plugins", label: L("Alle einschalten", "Turn all on"), blocked: null };
  }
  for (const p of broken) s.items.push({ label: p.name || p.id, state: "bad", text: L("Problem: siehe Einstellungen → Plugins", "Problem: see Settings → Plugins") });
  if (facts.restartNeeded) s.notes.push({ kind: "warn", text: L("Änderungen an Plugins gelten nach einem Neustart. Am Ende der Einrichtung kannst du neu starten.", "Plugin changes take effect after a restart. You can restart at the end of the setup.") });
  return s;
}

function stepUpdates(facts) {
  const s = base("updates", L("Updates", "Updates"), L(
    "BoostHub wird laufend besser. Mit automatischen Updates schaut es beim Start auf GitHub nach einer neuen Version, lädt nur die Teile, die sich geändert haben (zum Beispiel ein einzelnes Plugin), prüft jede Datei und spielt sie beim nächsten Start ein. Unten links siehst du, was gerade läuft. Spielstände und Einstellungen bleiben, wie sie sind. Ohne automatische Updates fragt BoostHub GitHub nie von sich aus; unter Einstellungen → Updates kannst du jederzeit selbst prüfen oder es umstellen.",
    "BoostHub keeps getting better. With automatic updates it looks on GitHub for a new version at the start, downloads only the parts that changed (for example a single plugin), checks every file and puts them in at the next start. Bottom left shows what is going on. Saves and settings stay as they are. Without automatic updates BoostHub never asks GitHub by itself; under Settings → Updates you can check yourself or change this at any time."
  ));
  const u = facts.updates;
  if (!u) return unknownStep(s);
  if (u.dev) {
    s.state = "info";
    s.headline = L("Entwickler-Installation: Updates kommen hier über git.", "Developer install: updates come through git here.");
    return s;
  }
  s.state = u.auto ? "ok" : "info";
  s.headline = u.auto ? L("Automatische Updates sind an.", "Automatic updates are on.") : L("Automatische Updates sind aus.", "Automatic updates are off.");
  s.toggles.push({
    key: "autoUpdate",
    label: L("Automatische Updates", "Automatic updates"),
    text: L("Neue Versionen selbst suchen, laden und beim nächsten Start einspielen", "Look for new versions, download them and put them in at the next start"),
    value: !!u.auto,
  });
  s.toggles.push({
    key: "updateBetas",
    label: L("Auch Beta-Versionen", "Beta versions too"),
    text: L("Neues früher, dafür noch nicht ganz fertig", "New things sooner, but not quite finished"),
    value: u.betas !== false,
  });
  return s;
}

function stepSaves(facts) {
  const s = base("saves", L("Deine Spielstände", "Your saves"), L(
    "BoostHub läuft auf einer eigenen Kopie von RL Career Hub, mit eigenem Ordner für Spielstände. Beim Installieren wurden deine Karrieren von RL Career Hub übernommen (falls es welche gab); das Original bleibt unberührt. Hier steht nur, woher sie kommen: nichts wird geändert.",
    "BoostHub runs on its own copy of RL Career Hub, with its own folder for saves. When it was installed, your careers were taken over from RL Career Hub (if there were any); the original stays untouched. This only shows where they come from: nothing is changed."
  ));
  s.state = "info";
  const sv = facts.saves || {};
  const n = Number(sv.count) || 0;
  s.headline =
    n === 1 ? L("1 Spielstand in diesem BoostHub.", "1 save in this BoostHub.")
    : n ? L(`${n} Spielstände in diesem BoostHub.`, `${n} saves in this BoostHub.`)
    : L("Noch keine Spielstände.", "No saves yet.");
  // a career that is simply missing from the list looks like a career the hub has eaten
  const broken = Array.isArray(sv.broken) ? sv.broken : [];
  if (broken.length) {
    s.state = "you";
    s.headline = broken.length === 1 ? L("1 Spielstand ist beschädigt.", "1 save is damaged.") : L(`${broken.length} Spielstände sind beschädigt.`, `${broken.length} saves are damaged.`);
    for (const b of broken) s.lines.push([L("Beschädigt", "Damaged"), `${b.id}.json`]);
    s.notes.push({ kind: "warn", text: L("Diese Karrieren fehlen in der Liste, weil sich weder die Datei noch eine Sicherung davon lesen lässt. BoostHub ändert nichts an den Dateien. Hast du anderswo eine Kopie, lege sie unter demselben Namen in den Ordner und starte den Hub neu.", "These careers are missing from the list because neither the file nor a backup of it can be read. BoostHub does not touch the files. If you have a copy somewhere else, put it into the folder under the same name and restart the hub.") });
  }
  if (sv.dir) s.lines.push([L("Ordner", "Folder"), sv.dir]);
  const inst = sv.install;
  if (inst) {
    if (inst.hubDir) s.lines.push([L("Übernommen von RL Career Hub in", "Taken over from RL Career Hub in"), String(inst.hubDir)]);
    if (inst.savesFrom) s.lines.push([L("Spielstände kamen aus", "Saves came from"), String(inst.savesFrom)]);
    if (inst.installedAt) s.lines.push([L("Installiert am", "Installed on"), String(inst.installedAt).slice(0, 10)]);
  } else if (sv.root === null) {
    s.notes.push({ kind: "", text: L("Keine install.json gefunden: wahrscheinlich eine Entwickler-Installation.", "No install.json found: probably a developer install.") });
  }
  if (!n) s.notes.push({ kind: "", text: L("Starte im Hauptmenü eine neue Karriere. Karrieren aus RL Career Hub werden nur beim ersten Installieren übernommen; was du danach dort spielst, bleibt dort.", "Start a new career in the main menu. Careers from RL Career Hub are only taken over at the first install; what you play there afterwards stays there.") });
  if (sv.dir) s.actions.push({ id: "open-saves", label: L("Ordner öffnen", "Open the folder") });
  return s;
}

function stepTrouble(facts) {
  const s = base("trouble", L("Wenn ein Spiel nicht startet", "When a match does not start"), L(
    "Die häufigste Meldung im Discord ist \"BakkesMod did not connect to this game\". Sie heisst: Rocket League lief, aber der Hub hat BakkesMod darin nicht erreicht. Die üblichen Gründe stehen unten, mit dem, was wir davon prüfen konnten.",
    "The most common message on the Discord is \"BakkesMod did not connect to this game\". It means: Rocket League was running, but the hub could not reach BakkesMod inside it. The usual reasons are below, with what we could check of them."
  ));
  const r = facts.rcon || {};
  const port = r.port || 9002;
  const c = (facts.hubPart && facts.hubPart.checks) || null;
  const noBm = !facts.bm || !facts.bm.dir;

  // 1. BakkesMod in the game
  if (facts.rlRunning === true) {
    s.items.push(
      r.injected === true ? { label: L("BakkesMod ist in Rocket League geladen", "BakkesMod is loaded in Rocket League"), state: "ok", text: null }
      : r.injected === false ? { label: L("BakkesMod ist nicht in Rocket League geladen", "BakkesMod is not loaded in Rocket League"), state: "bad", text: notInjectedText(facts.rlNoEac) }
      : { label: L("BakkesMod in Rocket League", "BakkesMod in Rocket League"), state: "info", text: L("liess sich nicht prüfen", "could not be checked") }
    );
  } else {
    s.items.push({ label: L("BakkesMod in Rocket League", "BakkesMod in Rocket League"), state: "info", text: L("nur prüfbar, während Rocket League läuft; der Hub startet BakkesMod vor jedem Spiel selbst", "only checkable while Rocket League runs; the hub starts BakkesMod itself before every match") });
  }
  // 2. plugins loaded, remote control on
  if (noBm) s.items.push({ label: L("BakkesMod installiert", "BakkesMod installed"), state: "bad", text: L("siehe Schritt 2", "see step 2") });
  else if (c) {
    const loaded = isOk(c.plugin) && isOk(c.autoload) && isOk(c.rconPlugin);
    s.items.push({ label: L("Karriere-Plugin und Fernsteuerung werden geladen", "Career plugin and remote control are loaded"), state: loaded ? "ok" : "bad", text: loaded ? null : L("siehe Schritt 3: Reparieren", "see step 3: Repair") });
    s.items.push({ label: L("Fernsteuerung (RCON) eingeschaltet", "Remote control (RCON) switched on"), state: isOk(c.rconEnabled) && isOk(c.allowlist) ? "ok" : "bad", text: isOk(c.rconEnabled) && isOk(c.allowlist) ? null : L("siehe Schritt 3: Reparieren", "see step 3: Repair") });
  }
  // 3. the port
  const owner = r.owner ? String(r.owner) : null;
  const portLabel = L(`Port ${port} für die Fernsteuerung`, `Port ${port} for the remote control`);
  if (r.state === "free") s.items.push({ label: portLabel, state: "ok", text: L("frei: kein anderes Programm benutzt ihn", "free: no other program uses it") });
  else if (r.state === "listening") s.items.push({ label: portLabel, state: "ok", text: L("BakkesMod hört darauf, in Rocket League", "BakkesMod listens on it, inside Rocket League") });
  else if (r.state === "busy")
    s.items.push({
      label: portLabel,
      state: "bad",
      text: L(
        `belegt von ${owner || "einem anderen Programm"}. Schliesse es vor dem Spiel, oder gib BakkesMod einen anderen Port: rcon_port in config.cfg.`,
        `used by ${owner || "another program"}. Close it before the match, or give BakkesMod another port: rcon_port in config.cfg.`
      ),
    });
  else if (r.state === "silent")
    s.items.push({ label: portLabel, state: "warn", text: L("Rocket League läuft, aber niemand hört darauf: BakkesMod ist nicht im Spiel oder seine Fernsteuerung ist aus.", "Rocket League runs, but nothing listens on it: BakkesMod is not in the game or its remote control is off.") });
  else s.items.push({ label: portLabel, state: "info", text: L("liess sich nicht prüfen", "could not be checked") });
  // 4. antivirus
  const q = facts.quarantine || {};
  if (q.hub || q.own || q.rcon) s.items.push({ label: L("Antivirenprogramm", "Antivirus"), state: "bad", text: antivirusText(facts, [q.hub && "rlcareermode.dll", q.own && "RLCareerCore.dll", q.rcon && "rconplugin.dll"].filter(Boolean).join(", ")) });
  else s.items.push({ label: L("Antivirenprogramm", "Antivirus"), state: "info", text: L(`Verschwindet nach einem Reparieren eine DLL wieder, hat sie das Antivirenprogramm genommen: Ausnahme für ${pluginsFolder(facts)} hinzufügen.`, `If a DLL vanishes again after a repair, the antivirus took it: add an exception for ${pluginsFolder(facts)}.`) });
  // 5. BakkesMod and the Rocket League version
  const bm = facts.bm || {};
  const build = facts.rl && facts.rl.buildId ? String(facts.rl.buildId) : null;
  const builds = Array.isArray(bm.supportedBuilds) ? bm.supportedBuilds.map(String) : [];
  if (!noBm && build && builds.length) {
    const fits = builds.includes(build);
    s.items.push({
      label: L("BakkesMod passt zur Rocket-League-Version", "BakkesMod fits the Rocket League version"),
      state: fits ? "ok" : "warn",
      text: fits ? null : L("Nach einem Rocket-League-Update braucht BakkesMod ein eigenes Update: öffne BakkesMod und lass es aktualisieren. Nach grossen Updates dauert das manchmal ein paar Stunden.", "After a Rocket League update BakkesMod needs its own update: open BakkesMod and let it update. After big updates this sometimes takes a few hours."),
    });
  }
  // the popup players send most: BakkesMod's own message when it cannot get into a game with anti-cheat
  s.notes.push({
    kind: "",
    text: L(
      "Meldet BakkesMod \"injection was unsuccessful ... vc_redist.x64.exe\"? Fast immer lief Rocket League mit Anti-Cheat (normal über Epic oder Steam gestartet). Dort kann BakkesMod seit April 2026 nicht mehr hinein, das Windows-Paket fehlt meist gar nicht. Wähle \"No\", schliesse Rocket League und starte das Spiel aus dem Hub: Er öffnet Rocket League ohne Anti-Cheat. Startest du Rocket League selbst, dann mit der Option \"ohne Anti-Cheat\" (bei Epic das Startargument -noeac).",
      "BakkesMod says \"injection was unsuccessful ... vc_redist.x64.exe\"? Almost always Rocket League was running with anti-cheat (started normally from Epic or Steam). Since April 2026 BakkesMod cannot get into that game; the Windows package is usually not missing at all. Choose \"No\", close Rocket League and start the match from the hub: it opens Rocket League without anti-cheat. If you start Rocket League yourself, use the \"without anti-cheat\" option (on Epic the launch argument -noeac)."
    ),
  });
  const bad = s.items.some((x) => x.state === "bad");
  const warn = s.items.some((x) => x.state === "warn");
  s.state = bad || warn ? "you" : "ok";
  s.headline = bad || warn ? L("Hier ist etwas zu tun, siehe unten.", "Something to do here, see below.") : L("Nichts gefunden, was ein Spiel aufhält.", "Nothing found that would stop a match.");
  s.actions.push({ id: "recheck", label: L("Nochmal prüfen", "Check again") });
  if (!noBm) s.actions.push({ id: "open-bm-folder", label: L("Plugin-Ordner öffnen", "Open the plugins folder") });
  return s;
}

// ------------------------------------------------------------------ helpers

/**
 * What to do when BakkesMod is not in the running game, by how the game was started (facts.rlNoEac): with its
 * anti-cheat BakkesMod cannot get in (and BakkesMod blames a missing vc_redist); without it the usual causes stay.
 */
function notInjectedText(noEac) {
  const restart = L("Der Hub startet BakkesMod vor dem nächsten Spiel selbst; läuft BakkesMod als Administrator, sag bei der Windows-Frage \"Ja\".", "The hub starts BakkesMod itself before the next match; if BakkesMod runs as administrator, answer \"Yes\" when Windows asks.");
  const join = (a, b) => ({ de: a.de + " " + b.de, en: a.en + " " + b.en });
  if (noEac === false)
    return L(
      "Rocket League läuft mit Anti-Cheat (normal über Epic oder Steam gestartet). Dort kann BakkesMod nicht hinein. Schliesse Rocket League und starte das Spiel aus dem Hub: Er öffnet Rocket League ohne Anti-Cheat. Die BakkesMod-Meldung \"injection was unsuccessful ... vc_redist\" kommt genau davon: dort \"No\" wählen.",
      "Rocket League runs with anti-cheat (started normally from Epic or Steam). BakkesMod cannot get into it. Close Rocket League and start the match from the hub: it opens Rocket League without anti-cheat. BakkesMod's message \"injection was unsuccessful ... vc_redist\" comes from exactly this: choose \"No\" there."
    );
  if (noEac === true)
    return join(
      L("Rocket League läuft ohne Anti-Cheat, trotzdem ist BakkesMod nicht drin. Schliesse Rocket League.", "Rocket League runs without anti-cheat, still BakkesMod is not in it. Close Rocket League."),
      join(restart, L("Meldet BakkesMod dabei \"injection was unsuccessful ... vc_redist\", fehlt wirklich ein Windows-Paket: installiere \"Microsoft Visual C++ Redistributable\" (x64) von Microsoft und starte den PC neu.", "If BakkesMod then says \"injection was unsuccessful ... vc_redist\", a Windows package really is missing: install \"Microsoft Visual C++ Redistributable\" (x64) from Microsoft and restart the PC."))
    );
  return join(join(L("Schliesse Rocket League.", "Close Rocket League."), restart), L("Lief Rocket League mit Anti-Cheat (normal über Epic oder Steam gestartet), kann BakkesMod nicht hinein: starte das Spiel aus dem Hub, er öffnet Rocket League ohne Anti-Cheat.", "If Rocket League ran with anti-cheat (started normally from Epic or Steam), BakkesMod cannot get in: start the match from the hub, it opens Rocket League without anti-cheat."));
}

function base(id, title, what) {
  return { id, title, what, state: "info", headline: null, lines: [], items: [], notes: [], fix: null, actions: [], toggles: [] };
}
function unknownStep(s) {
  s.state = "info";
  s.headline = L("Liess sich nicht prüfen: diese Version von RL Career Hub gibt es nicht preis. Die Setup-Seite von RL Career Hub zeigt es.", "Could not be checked: this version of RL Career Hub does not tell. RL Career Hub's Setup page shows it.");
  return s;
}
function offStep(s, text) {
  s.state = "off";
  s.headline = text;
  return s;
}

/** every step, in order @param {any} facts */
function steps(facts) {
  const f = facts || {};
  return [stepRl(f), stepBakkesMod(f), stepHubPart(f), stepOwnPart(f), stepBots(f), stepPlugins(f), stepUpdates(f), stepSaves(f), stepTrouble(f)];
}

/**
 * The "all set" page: what works, what is missing and what that means.
 * @param {any[]} list steps() @param {any} facts
 */
function summary(list, facts) {
  const by = Object.fromEntries(list.map((s) => [s.id, s]));
  const ok = (id) => by[id] && by[id].state === "ok";
  const works = [L("Karriere, Menüs und alle Seiten von BoostHub", "Career, menus and every page of BoostHub")];
  const missing = [];
  const canPlay = ok("rl") && ok("bakkesmod") && ok("hub-bm");
  if (canPlay) works.push(L("Karriere-Spiele in Rocket League spielen, Ergebnisse zählen", "Play career matches in Rocket League, results count"));
  else
    missing.push({
      step: !ok("rl") ? "rl" : !ok("bakkesmod") ? "bakkesmod" : "hub-bm",
      title: !ok("rl") ? L("Rocket League", "Rocket League") : !ok("bakkesmod") ? L("BakkesMod", "BakkesMod") : L("RL Career Hub in BakkesMod", "RL Career Hub in BakkesMod"),
      means: L("Deine Spiele lassen sich nur simulieren, nicht in Rocket League spielen. Alles andere geht.", "Your matches can only be simulated, not played in Rocket League. Everything else works."),
    });
  if (ok("own-bm")) works.push(L("Auto-Editor und Hinweise direkt in Rocket League", "Car editor and notices right in Rocket League"));
  else if (by["own-bm"] && by["own-bm"].state !== "off")
    missing.push({ step: "own-bm", title: L("BoostHub in BakkesMod", "BoostHub in BakkesMod"), means: L("Kein Auto-Editor, keine Hinweise, kein Aufgeben und kein Anstoss-Halten in Rocket League. Alles andere geht.", "No car editor, no notices, no forfeit and no kickoff hold in Rocket League. Everything else works.") });
  if (ok("bots")) works.push(L("1v1, 2v2 und Zuschauen mit den Community-Bots", "1v1, 2v2 and watching with the community bots"));
  else if (by.bots && by.bots.state === "you") missing.push({ step: "bots", title: L("Bots", "Bots"), means: L("Keine 1v1- und 2v2-Spiele und kein Zuschauen.", "No 1v1 and 2v2 matches and no watching.") });
  if (ok("updates")) works.push(L("Automatische Updates: neue Versionen kommen von selbst", "Automatic updates: new versions come by themselves"));
  if (by.plugins && by.plugins.state === "fix")
    missing.push({ step: "plugins", title: L("Plugins aus", "Plugins off"), means: L("Diese Teile von BoostHub fehlen, bis du sie einschaltest: " + by.plugins.items.filter((x) => x.state === "warn").map((x) => x.label).join(", "), "These parts of BoostHub are missing until you turn them on: " + by.plugins.items.filter((x) => x.state === "warn").map((x) => x.label).join(", ")) });
  if (by.trouble && by.trouble.state === "you" && canPlay) missing.push({ step: "trouble", title: L("Wenn ein Spiel nicht startet", "When a match does not start"), means: L("Ein Grund, warum der Hub BakkesMod im Spiel nicht erreichen könnte; siehe dort.", "A reason why the hub might not reach BakkesMod in the match; see there.") });
  return { ready: missing.length === 0, works, missing, restartNeeded: !!(facts && facts.restartNeeded) };
}

/** steps and summary in one object, what the window draws @param {any} facts */
function view(facts) {
  const list = steps(facts);
  return { steps: list, summary: summary(list, facts) };
}

module.exports = { ORDER, LINKS, steps, summary, view };
