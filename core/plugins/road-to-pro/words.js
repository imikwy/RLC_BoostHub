"use strict";

/**
 * The words of Road to Pro in German. The rules, notes and refusals are written once, in English, where they happen
 * (life.js, career.js, world.js, main.js) and are stored like that in the save. This file turns such a line into
 * { de, en } when a page shows it, so notes of old saves are translated too. A line it does not know stays English.
 *
 * Chat messages in Discord are not in here: people there write English, as they do in the real scene.
 * Runs in the main process, in Node (tests) and in the game window (ui.js reads it from ctx.roadWords).
 */

const ROLE = { Pressure: "Druck", Support: "Unterstützung", Anchor: "Absicherung", Development: "Nachwuchs", Starter: "Stammspieler", Reserve: "Reserve", "First reserve": "Erste Reserve" };
const SLOT = { Morning: "Vormittag", Afternoon: "Nachmittag", Evening: "Abend" };
const STAGE = {
  "Open Bracket": "Offenes Bracket", "Group Stage": "Gruppenphase", Playoffs: "Playoffs", "Play-In": "Play-in",
  "Upper Quarterfinals": "Oberes Viertelfinale", "Lower Quarterfinals": "Unteres Viertelfinale", "Lower Round 1": "Untere Runde 1", "Lower Round 2": "Untere Runde 2",
  "Open Qualifiers": "Offene Qualifikation", "Round of 16": "Achtelfinale", "Play-ins": "Play-ins", "Swiss Stage": "Schweizer System", Quarterfinals: "Viertelfinale", Semifinals: "Halbfinale",
  "Grand Final": "Finale", Forfeit: "Nicht angetreten", "1st": "1. Platz", Final: "Finale",
  "Stand-in Cup": "Aushilfe im Cup", "Tryout Scrim 1/2": "Probe-Scrim 1/2", "Tryout Scrim 2/2": "Probe-Scrim 2/2", "Trial Roster": "Voraussichtliche Aufstellung",
};
const LEVEL = {
  Unknown: "Unbekannt", "Local Grinder": "Lokaler Spieler", "Grassroots Name": "Name in der Amateurszene", "Bubble Prospect": "Talent kurz vor dem Sprung", "RLCS Contender": "RLCS-Teilnehmer",
  "Tier-2 Threat": "Starke zweite Reihe", "Main Event Pro": "Profi im Hauptturnier", "Global Elite": "Weltspitze",
  "Pickup Stack": "Loses Team", "Regular Mix": "Feste Runde", "Serious Roster": "Ernsthaftes Team", "Bubble Squad": "Team kurz vor dem Sprung", "Org-Ready Contender": "Bereit für eine Organisation", "Pro Roster": "Profiteam",
};
const GOAL = {
  "Top 100 in doubles": "Top 100 im 2v2", "Find a consistent trio": "Festes Trio finden", "Climb in duels": "Im 1v1 aufsteigen", "Win the trial": "Das Probespiel bestehen", "Keep the rhythm": "Im Rhythmus bleiben",
};
const word = (x) => ROLE[x] || SLOT[x] || STAGE[x] || LEVEL[x] || GOAL[x] || x;

/** [English line, German line]. $1 is taken as it is, #1 is a word from the lists above, @1 is a line of its own */
const LINES = [
  [/^Your contract is still running\.$/, "Dein Vertrag läuft noch."],
  // may I enter?
  [/^Unavailable$/, "Nicht verfügbar"],
  [/^Completed$/, "Abgeschlossen"],
  [/^Registered$/, "Angemeldet"],
  [/^Automatically Registered$/, "Automatisch angemeldet"],
  [/^Not entered: (.+)$/, "Nicht angemeldet: @1"],
  [/^Need (\d) players in stack \((\d)\/(\d)\)$/, "Braucht $1 Spieler im Team ($2/$3)"],
  [/^Play an? ([DC])-Tier event first$/, "Erst ein Turnier der Stufe $1 spielen"],
  [/^Orgless stacks only$/, "Nur für Teams ohne Organisation"],
  [/^C2–GC2 MMR cap only$/, "Nur von C2 bis GC2"],
  [/^D1–C1 MMR cap only$/, "Nur von D1 bis C1"],
  [/^U(\d+) age limit$/, "Nur unter $1 Jahren"],
  [/^Collegiate players only$/, "Nur für Studierende"],
  [/^(.+) sub-region only$/, "Nur für die Region $1"],
  [/^Waiting for all three Opens of this split$/, "Wartet auf alle drei Opens dieses Splits"],
  [/^Waiting for both Majors$/, "Wartet auf beide Majors"],
  [/^Earn RLCS points in this split’s three Opens$/, "RLCS-Punkte in den drei Opens dieses Splits holen"],
  [/^Not enough season points\. The Last Chance Qualifier is the other way in$/, "Zu wenig Saisonpunkte. Der andere Weg ist der Last Chance Qualifier"],
  [/^The Last Chance Qualifier is only for the four strongest regions of the Majors$/, "Den Last Chance Qualifier gibt es nur für die vier stärksten Regionen der Majors"],
  [/^Already qualified for the World Championship$/, "Schon für die Weltmeisterschaft qualifiziert"],
  [/^Win the (\dv\d) Open of your region$/, "Gewinne das $1 Open deiner Region"],
  [/^The (\dv\d) World Championship has no place for this region$/, "Bei der $1-Weltmeisterschaft hat diese Region keinen Platz"],
  [/^Your club plays this event in its own season$/, "Das spielt dein Verein in seiner eigenen Saison"],
  [/^EWC Qualifier required$/, "Erst über die EWC-Qualifikation"],
  [/^Worlds requires Major points$/, "Zur Weltmeisterschaft geht es über Major-Punkte"],
  [/^Qualify through the (\dv\d) Open$/, "Qualifikation über das $1 Open"],
  [/^Check roster permits in My Stack$/, "Einem Mitspieler fehlt die Freigabe"],
  [/^Entries closed on (.+)$/, "Anmeldeschluss war am $1"],
  // refusals
  [/^Roster incomplete or under contract\. Request a stand-in permit\.$/, "Team unvollständig oder unter Vertrag. Bitte um eine Freigabe."],
  [/^Retain a qualifying teammate\.$/, "Mindestens ein Mitspieler aus der Qualifikation muss dabei sein."],
  [/^Starts on the same day as (.+)\. Withdraw there first\.$/, "Beginnt am selben Tag wie $1. Melde dich dort zuerst ab."],
  [/^Roster or eligibility changed\.$/, "Team oder Teilnahmerecht hat sich geändert."],
  [/^Check match date and registered players\.$/, "Prüfe Spieltag und gemeldete Spieler."],
  [/^A club contract is active\.$/, "Du stehst bei einem Verein unter Vertrag."],
  [/^Finish the current (cup|series) before changing the roster\.$/, "Spiele den laufenden Cup zu Ende, bevor du das Team änderst."],
  [/^Finish your active cup before signing\.$/, "Spiele deinen laufenden Cup zu Ende, bevor du unterschreibst."],
  [/^Roster has changed since this offer\.$/, "Dein Team hat sich seit dem Angebot geändert."],
  [/^Roster changed or a release is missing\. Request a personal deal\.$/, "Das Team hat sich geändert oder eine Freigabe fehlt. Bitte um einen eigenen Vertrag."],
  [/^No planning slots left( today)?\.$/, "Heute ist kein Zeitfenster mehr frei."],
  [/^Teammate unavailable\. Finish any pending game first\.$/, "Der Mitspieler kann nicht. Beende zuerst ein offenes Spiel."],
  [/^Could not form Ranked party.*$/, "Die Ranked-Party kam nicht zustande. Beende zuerst eine laufende Suche."],
  [/^Draft already closed$/, "Die Wahl ist schon vorbei"],
  [/^The lobby changed or has already started\.$/, "Die Lobby hat sich geändert oder läuft schon."],
  [/^Daily 6Mans limit reached \((\d+) series\/day\)\..*$/, "Tagesgrenze erreicht: $1 Serien pro Tag. Morgen geht es weiter."],
  [/^Choice expired\. Refresh the team page\.$/, "Diese Wahl gilt nicht mehr."],
  [/^Existing booking pending\.$/, "Es gibt schon eine offene Verabredung."],
  [/^Roster changed\.$/, "Das Team hat sich geändert."],
  [/^Parent club has a fixture in this window\.$/, "Sein Verein spielt in dieser Zeit selbst."],
  [/^Player already cleared for an overlapping cup\.$/, "Er ist schon für einen Cup in derselben Zeit freigegeben."],
  [/^Both teammates must trust you at 60\+\.$/, "Beide Mitspieler brauchen mindestens 60 Vertrauen."],
  [/^Declined · can ask again on (.+)$/, "Abgelehnt. Ab $1 kannst du wieder fragen"],
  [/^Finish the tryout with (.+) first\.$/, "Beende zuerst das Tryout mit $1."],
  [/^The tryout is running already\.$/, "Das Tryout läuft schon."],
  [/^This tryout is over\.$/, "Dieses Tryout ist vorbei."],
  [/^The tryout has begun\.$/, "Das Tryout hat schon begonnen."],
  [/^Finish the tryout first\.$/, "Spielt zuerst das Tryout zu Ende."],
  [/^You two cannot queue 6Mans together right now\.$/, "Ihr könnt gerade nicht zusammen 6Mans spielen."],
  [/^No decision on (.+) in time$/, "Keine rechtzeitige Entscheidung über $1"],
  [/^You two play in different 6Mans ranks\.$/, "Ihr spielt in verschiedenen 6Mans-Rängen."],
  [/^Choose your starting rank in Ranked first\.$/, "Wähle zuerst in Ranked deinen Startrang."],
  [/^Ranked is busy\. Finish the open search or match there first\.$/, "Ranked ist beschäftigt. Beende dort zuerst die offene Suche oder das Match."],
  [/^No more simulated Ranked games today\.$/, "Für heute sind keine simulierten Ranked-Spiele mehr übrig."],
  [/^Finish or leave your current 6Mans lobby first\.$/, "Beende oder verlasse zuerst deine 6Mans-Lobby."],
  [/^Overall (\d+) → (\d+) · (.+)$/, "Gesamtwertung $1 → $2 · $3"],
  [/^Tryout with (.+) finished$/, "Tryout mit $1 gespielt"],
  [/^Watched (.+) for a day$/, "$1 einen Tag lang zugesehen"],
  [/^The tryout with (.+) ran out$/, "Das Tryout mit $1 ist verfallen"],
  [/^Passed on (.+) after the tryout$/, "$1 nach dem Tryout abgesagt"],
  [/^Open and D-Tier cups are behind your team\.$/, "Offene Cups und Stufe D spielt dein Team nicht mehr."],
  [/^Your teammates do not want to play this C-Tier cup\.$/, "Deine Mitspieler wollen diesen Cup der Stufe C nicht spielen."],
  [/^Road to Pro complete · (.+)$/, "Road to Pro abgeschlossen · $1"],
  [/^Already in the team\.$/, "Er ist schon im Team."],
  [/^Form a 3-man stack or join a team before posting in #scrims\.$/, "Für #scrims brauchst du ein Team zu dritt oder einen Verein."],
  [/^Form a stack first to use Team Group Chat\.$/, "Für den Teamchat brauchst du zuerst ein Team."],
  [/^Unlock Realistic Grind in Settings to raise multipliers above 1x\.$/, "Mehr als 1x geht erst, wenn du das realistische Tempo in den Einstellungen freigibst."],
  [/^(.+) joined your (\dv\d) Ranked Party!$/, "$1 ist in deiner $2-Party."],
  [/^Realistic Grind daily limit reached \((\d+) ranked games\/day\)\.$/, "Tageslimit erreicht: $1 Ranked-Spiele am Tag."],
  [/^Top (\d+) in D-Tier or an RLCS Open$/, "Top $1 in einem D-Tier-Cup oder einem RLCS Open"],
  [/^Top (\d+) in an RLCS Open$/, "Top $1 in einem RLCS Open"],
  [/^6Mans Rank (\w)$/, "6Mans Rang $1"],
  [/^Idle$/, "Abwesend"],
  [/^In Rocket League · Scrims$/, "In Rocket League · Scrims"],
  [/^Playing (\dv\d) Ranked$/, "Spielt $1 Ranked"],
  [/^Playing Rocket League$/, "Spielt Rocket League"],
  [/^In 6Mans Queue$/, "In der 6Mans-Warteschlange"],
  [/^Orgless$/, "Ohne Organisation"],
  [/^Collegiate$/, "Studierende"],
  [/^Player now under contract\.$/, "Er steht inzwischen unter Vertrag."],
  [/^No head-to-head film yet\. Try a private scrim\.$/, "Es gibt noch keine Aufnahme gegen dieses Team. Ein Scrim hilft."],
  [/^Players are unavailable or lack permission\.$/, "Spieler fehlen oder haben keine Freigabe."],
  [/^Keep the qualifying core\.$/, "Der Kern aus der Qualifikation muss bleiben."],
  [/^You are already signed with a club\.$/, "Du bist schon bei einem Verein."],
  [/^Your 3-man stack is already full\.$/, "Dein Team ist schon zu dritt."],
  [/^Team name must be at least 2 characters\.?$/, "Der Name braucht mindestens 2 Zeichen."],
  [/^Form a stack first before naming your team\.?$/, "Erst ein Team bilden, dann den Namen wählen."],
  [/^(.+) wants a higher-MMR stack right now\.?$/, "$1 sucht gerade ein stärkeres Team."],
  [/^(.+) is already signed to (.+?)\.?$/, "$1 steht schon bei $2 unter Vertrag."],
  // who gets invited (Discord locks)
  [/^Locked — Form a 3-man stack.*$/, "Gesperrt: Für Stufe D brauchst du ein Team zu dritt."],
  [/^Low Recognition — C-Tier.*$/, "Noch zu unbekannt: Stufe C lädt nur Teams mit Ergebnissen aus Stufe D ein."],
  [/^Low Recognition — B-Tier.*$/, "Noch zu unbekannt: Stufe B lädt nur Teams mit Ergebnissen aus Stufe C ein."],
  // the chronicle
  [/^Fatigue or tilt is affecting simulated form\. A break is available\.$/, "Müdigkeit oder Frust drückt deine Form in simulierten Spielen. Eine Pause hilft."],
  [/^(.+) · Champion$/, "$1 · Sieger"],
  [/^(.+) paid the performance bonus$/, "$1 hat den Leistungsbonus gezahlt"],
  [/^(.+) · confirmed$/, "@1 · bestätigt"],
  [/^Clarification: no deal signed\. (.+)$/, "Richtigstellung: nichts unterschrieben. @1"],
  [/^Interest expired · (.+)$/, "Interesse erloschen · @1"],
  [/^(.+) interested in (.+)$/, "$1 interessiert sich für $2"],
  [/^Missed weekly practice commitment · chemistry −5$/, "Vereinbartes Training verpasst · Teamchemie −5"],
  [/^(.+) took another offer$/, "$1 hat ein anderes Angebot angenommen"],
  [/^(.+) contract ended · goal met$/, "Vertrag mit $1 beendet · Ziel erreicht"],
  [/^(.+) contract ended · goal missed$/, "Vertrag mit $1 beendet · Ziel verfehlt"],
  [/^(.+) is booked for today\. Confirm the session before advancing\.$/, "$1 ist heute mit dir verabredet. Bestätige es, bevor der Tag endet."],
  [/^Missed practice with (.+) · trust −12$/, "Verabredung mit $1 verpasst · Vertrauen −12"],
  [/^(.+) replied to your (\w+) listing$/, "$1 hat sich auf deine Anzeige gemeldet (#2)"],
  [/^(.+) earned a scout follow-up$/, "$1 wird von den Scouts weiter beobachtet"],
  [/^(.+) needs more verified results$/, "$1 braucht mehr belegte Ergebnisse"],
  [/^(.+) left for a trial with (.+)$/, "$1 ist zum Probetraining bei $2 gewechselt"],
  [/^Moved to (.+)$/, "Gewechselt zu $1"],
  [/^Back on the free agent market$/, "Wieder ohne Verein"],
  [/^Two appearances delivered$/, "Beide zugesagten Einsätze bekommen"],
  [/^Minutes promise missed · open to a move$/, "Zugesagte Einsätze nicht bekommen · offen für einen Wechsel"],
  [/^Withdrawn on transfer · (.+)$/, "Wegen des Wechsels abgemeldet · $1"],
  [/^Signed with (.+) · grant \$(.+)$/, "Vertrag mit $1 · Startgeld $$2"],
  [/^Signed with (.+) · starter$/, "Vertrag bei $1 · Stammspieler"],
  [/^Signed with (.+) · squad$/, "Vertrag bei $1 · Reserve"],
  [/^(.+) · not entered · (.+)$/, "$1 · nicht angemeldet · @2"],
  [/^New roster: the official team status.*$/, "Neues Team: Der offizielle Status bleibt beim alten Team. Ein weiter Lauf in Stufe D holt ihn zurück."],
  [/^(.+) · revised to a personal reserve offer$/, "$1 · jetzt ein eigener Vertrag für die Reserve"],
  [/^(.+) · Win with the first team (✓|×)$/, "$1 · Sieg mit der ersten Mannschaft $2"],
  [/^(.+) · Win a rotation scrim (✓|×)$/, "$1 · Sieg im Scrim mit der Rotation $2"],
  [/^(.+) · Win against pressure (✓|×)$/, "$1 · Sieg unter Druck $2"],
  [/^(.+) · Win with the projected roster (✓|×)$/, "$1 · Sieg mit der geplanten Aufstellung $2"],
  // what a decision of the day did
  [/^Break taken$/, "Pause gemacht"],
  [/^Practice complete$/, "Training beendet"],
  [/^Role: (\w+)$/, "Rolle: #1"],
  [/^Ranked duo ready$/, "Ranked-Duo steht bereit"],
  [/^Mentored (.+)$/, "Mit $1 trainiert"],
  [/^Thanked (.+) for the shared run$/, "$1 für die gemeinsame Zeit gedankt"],
  [/^Recommended (.+) · scouts will watch the next 7 days$/, "$1 empfohlen · Scouts schauen 7 Tage lang zu"],
  [/^Coach will review your next two cup appearances$/, "Der Coach prüft deine nächsten zwei Einsätze im Cup"],
  [/^(.+) takes the armband$/, "$1 ist jetzt Kapitän"],
  [/^Tomorrow: session with (.+)$/, "Morgen: Session mit $1"],
  [/^(.+) cleared only for (.+)$/, "$1 ist nur für $2 freigegeben"],
  [/^Roster agreed to Equal shares$/, "Das Team teilt Preisgeld zu gleichen Teilen"],
  [/^Roster agreed to 40\/30\/30$/, "Das Team teilt Preisgeld 40/30/30"],
  [/^Available: (\w+)$/, "Deine Trainingszeit: #1"],
  [/^Looking for (\w+)$/, "Gesucht: #1"],
  [/^(.+) starts a trial$/, "$1 beginnt das Probetraining"],
  [/^Private test (\d) · W$/, "Probe-Scrim $1 · Sieg"],
  [/^Private test (\d) · L$/, "Probe-Scrim $1 · Niederlage"],
  [/^(.+) · Interested$/, "$1 · möchte ins Team"],
  [/^(.+) · Declined$/, "$1 · hat abgesagt"],
  [/^Reserve: (.+)$/, "Ersatzspieler: $1"],
  [/^(.+) joined your stack$/, "$1 ist jetzt in deinem Team"],
  [/^Trial closed$/, "Probetraining beendet"],
  [/^Move delayed until fixtures are complete$/, "Der Wechsel wartet, bis die gemeldeten Cups gespielt sind"],
  [/^Three-day plan prepared against (.+)$/, "Drei Tage auf $1 vorbereitet"],
  [/^(.+) · (\d+) wins, (\d+) losses · last (.+) · prepared for 3 days$/, "$1 · $2 Siege, $3 Niederlagen · zuletzt $4 · 3 Tage vorbereitet"],
  [/^(.+) · Private practice · prepared for 3 days$/, "$1 · Scrim gespielt · 3 Tage vorbereitet"],
  [/^Updated roster · (.+)$/, "Aufstellung geändert · $1"],
  [/^Registration withdrawn · (.+)$/, "Abgemeldet · $1"],
  [/^Independent partner deal accepted$/, "Partner ohne Vereinsbindung angenommen"],
  [/^Rematch requested: (.+)$/, "Revanche gefordert: $1"],
  [/^Shared: (.+)$/, "Veröffentlicht: $1"],
  [/^Verified series sent for review$/, "Belegte Serien an die Scouts geschickt"],
  [/^No comment$/, "Kein Kommentar"],
  // money
  [/^(.+) · signing grant$/, "$1 · Startgeld"],
  [/^Independent partner appearance$/, "Auftritt für den Partner"],
  // plain place, last: "X · Top 8"
  [/^(.+) · Top (\d+)$/, "$1 · Top $2"],
];

/** the line as { de, en }; objects come back as they are, unknown lines stay as they were written */
function say(text) {
  if (text == null) return "";
  if (typeof text !== "string") return text;
  const plain = word(text);
  if (plain !== text) return { de: plain, en: text };
  for (const [re, de] of LINES) {
    const m = re.exec(text);
    if (!m) continue;
    return {
      en: text,
      de: de.replace(/\$\$(\d)|\$(\d)|#(\d)|@(\d)/g, (_, money, raw, listed, line) => {
        if (money) return "$" + m[money];
        if (raw) return m[raw];
        if (listed) return word(m[listed]);
        const inner = say(m[line]);
        return typeof inner === "string" ? inner : inner.de;
      }),
    };
  }
  return text;
}
/** is there a German line for it? (the tests ask) */
const known = (text) => typeof say(text) !== "string";

module.exports = { say, word, known, ROLE, SLOT, STAGE, LEVEL, GOAL };
// in the game window the files of a plugin share its ctx: ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.roadWords = module.exports;
