"use strict";

/**
 * What the Road to Pro pages show, as data: the next decision with its deadline and consequence, the day, the team,
 * the cups you are in, the offers side by side, the coach's view, the split's moments. Read only: nothing in here
 * changes the career. Every action it offers is one the rules (life.js desk, main.js actions) accept right now.
 *
 * Texts are { de, en }. Dates inside a text stay ISO (2026-11-22): the page writes them in the reader's language.
 */

const { addDays, daysBetween, seeded } = require("./logic");
const Career = require("./career");
const Circuit = require("./circuit");
const Life = require("./life");
const Recruit = require("./recruit");
const Ranks = require("./ranks");
const { say } = require("./words");

function snapRound(x, fallbackMode = 3) {
  const mode = Number(x.mode || fallbackMode) || 3;
  const mmr = x.mmr != null ? Math.round(Number(x.mmr)) : null;
  const oppPlayers = Array.isArray(x.oppPlayers) && x.oppPlayers.length
    ? x.oppPlayers.map((p) => ({
        name: p.name,
        mmr: p.mmr != null ? Math.round(Number(p.mmr)) : mmr,
        rankLabel: p.rankLabel || (p.mmr != null ? Ranks.rankShort(p.mmr, mode) : null),
        rankIcon: p.rankIcon || (p.mmr != null ? Ranks.rankIcon(p.mmr, mode) : null),
      }))
    : null;
  return {
    stage: say(x.stage),
    opponent: x.opponent,
    score: x.score,
    won: x.won,
    org: x.org,
    mode,
    mmr,
    oppRankLabel: x.oppRankLabel || (mmr != null ? Ranks.rankShort(mmr, mode) : null),
    oppRankIcon: x.oppRankIcon || (mmr != null ? Ranks.rankIcon(mmr, mode) : null),
    oppPlayers,
  };
}

const T = (de, en) => ({ de, en });
const both = (a, b, sep = " ") => {
  const x = say(a), y = say(b);
  return T((x.de ?? x) + sep + (y.de ?? y), (x.en ?? x) + sep + (y.en ?? y));
};
const keyOf = (p) => (p.id != null ? "p" + p.id : "n:" + p.name);
const CUP_ENERGY = 14;
const TIRED = 40;

/** the plan button `type` of today's desk, as an action a page can send */
const plan = (r, type, id) => ({ action: "plan", payload: { type, id, version: r.life.version } });

// ------------------------------------------------------------------ the cups you are in

function entries(r, state, members = []) {
  const today = r.day;
  const list = Object.values(r.entries || {}).filter((en) => en && en.status !== "done");
  const byName = new Map((members || []).map((m) => [String(m.name || "").toLowerCase(), m]));
  const byId = new Map((members || []).filter((m) => m.playerId != null).map((m) => [m.playerId, m]));
  const hasMyTeam = Boolean(r.club || (Array.isArray(r.stack) && r.stack.length > 0 && r.teamName && r.teamName.toLowerCase() !== "free agent"));
  const mySolo = !hasMyTeam;
  const myTeamName = hasMyTeam ? (r.club || r.teamName) : r.name;

  const sidePlayersForOpp = (en, mode) => {
    const opp = en.opponent;
    if (!opp) return [];
    const mKey = "mmr" + mode, pKey = "peak" + mode;
    const enrich = (p) => {
      const m = (p.playerId != null ? byId.get(p.playerId) : null) || byName.get(String(p.name || "").toLowerCase()) || null;
      const mmr = Math.round(Number(p.mmr || m?.[mKey] || opp.mmr) || (mode === 1 ? 1150 : 1450));
      const peakMmr = Math.max(mmr, Math.round(Number(p.peakMmr || m?.[pKey] || m?.peakMmr || mmr + 55)));
      return {
        name: p.name || m?.name || "Opponent",
        playerId: p.playerId ?? m?.playerId ?? null,
        portraitFile: p.portraitFile || m?.portraitFile || null,
        mmr,
        peakMmr,
        clubTag: p.clubTag || m?.clubTag || null,
      };
    };
    if (Array.isArray(opp.roster) && opp.roster.length >= mode) return opp.roster.slice(0, mode).map(enrich);
    if (opp.clubId != null && state?.teams) {
      const tm = state.teams.find((t) => t && t.id === opp.clubId);
      if (tm) {
        const ids = [...new Set([...(tm.lineup || []), ...(tm.playerIds || [])])];
        const out = ids.map((id) => state.players?.find((x) => x && x.id === id)).filter(Boolean).slice(0, mode).map((p) => {
          const m = byId.get(p.id);
          const fallback = mode === 1 ? Math.round(900 + Math.max(0, (p.rating || 65) - 45) * 19) : Math.round(1100 + Math.max(0, (p.rating || 65) - 45) * 32);
          const mmr = Math.round(Number(m?.[mKey]) || fallback);
          const peakMmr = Math.max(mmr, Math.round(Number(m?.[pKey] || m?.peakMmr || mmr + 65)));
          return { name: p.name, playerId: p.id, portraitFile: m?.portraitFile || null, mmr, peakMmr, clubTag: tm.abbrev || null };
        });
        if (out.length >= mode) return out;
      }
    }
    if (mode === 1) {
      const m = byName.get(String(opp.name || "").toLowerCase());
      const mmr = Math.round(Number(opp.mmr || m?.mmr1) || 1150);
      const peakMmr = Math.max(mmr, Math.round(Number(opp.peakMmr || m?.peak1 || mmr + 45)));
      return [{ name: opp.name, playerId: m?.playerId ?? null, portraitFile: m?.portraitFile || null, mmr, peakMmr, clubTag: m?.clubTag || null }];
    }
    const regLow = String(opp.region || r.region || "EU").toLowerCase();
    const regPool = (members || []).filter((m) => m && m.name && m.name !== r.name && String(m.region || "").toLowerCase() === regLow && !m.pro);
    if (regPool.length >= mode) {
      const rand = seeded(`oppros:${en.event?.id}:${opp.name}`);
      const hint = Number(opp.mmr) || 1450;
      const near = regPool.filter((m) => Math.abs((Number(m[mKey] || m.mmr2 || m.mmr) || 1450) - hint) <= 220);
      const src = near.length >= mode ? near : regPool;
      const out = [], used = new Set();
      for (let i = 0; i < mode * 4 && out.length < mode; i++) {
        const m = src[Math.floor(rand() * src.length)];
        if (m && !used.has(m.name)) {
          used.add(m.name);
          const mmr = Math.round(Number(m[mKey] || m.mmr2 || m.mmr) || hint);
          const peakMmr = Math.max(mmr, Math.round(Number(m[pKey] || m.peakMmr || mmr + 55)));
          out.push({ name: m.name, playerId: m.playerId ?? null, portraitFile: m.portraitFile || null, mmr, peakMmr, clubTag: m.clubTag || null });
        }
      }
      if (out.length >= mode) return out;
    }
    const baseMmr = Math.round(Number(opp.mmr) || 1450);
    return Array.from({ length: mode }, (_, i) => ({ name: `${String(opp.name || "Opp").split(" ")[0]}_${i + 1}`, playerId: null, portraitFile: null, mmr: baseMmr, peakMmr: baseMmr + 65, clubTag: null }));
  };

  return list
    .map((en) => {
      const e = en.event;
      const mode = Number(e.mode) || 3;
      const mKey = "mmr" + mode, pKey = "peak" + mode;
      const due = Boolean(en.resume) || (e.start <= today && e.end >= today);
      const ready = due && Career.ready(state, r, { ...en, roster: en.roster });
      const vs = r.life.rivals["team:" + en.opponent?.name];
      const other = list.find((x) => x !== en && x.event.start <= e.end && e.start <= x.event.end);
      const started = en.rounds.length > 0 || en.fixtureId != null || Boolean(en.resume);
      const possible = en.draw ? Circuit.possible(en.draw).map((x) => x.name) : [];

      const uMmr = Math.round(Number(r[mKey] || (mode === 1 ? r.mmr1 : r.mmr)) || (mode === 1 ? 1150 : 1450));
      const uPeak = Math.max(uMmr, Math.round(Number(r[pKey] || (mode === 1 ? uMmr : r.peakMmr || uMmr))));
      const myPlayers = [
        { name: r.name, isUser: true, mmr: uMmr, peakMmr: uPeak },
        ...(mode > 1 ? (en.roster || []).slice(0, mode - 1) : []).map((p) => {
          const m = (p.id != null ? byId.get(p.id) : null) || byName.get(String(p.name || "").toLowerCase()) || null;
          const mmr = Math.round(Number(m?.[mKey] || p.mmr || uMmr));
          const peakMmr = Math.max(mmr, Math.round(Number(m?.[pKey] || m?.peakMmr || p.peakMmr || mmr + 55)));
          return { name: p.name, playerId: m?.playerId ?? p.id ?? null, portraitFile: m?.portraitFile || null, mmr, peakMmr };
        }),
      ];
      const myAvg = Math.round(myPlayers.reduce((s, x) => s + (x.mmr || 0), 0) / myPlayers.length);
      const mySide = { name: myTeamName, solo: mySolo, mmr: myAvg, players: myPlayers };

      const oppPlayers = sidePlayersForOpp(en, mode);
      const oppSolo = Boolean(en.opponent?.solo || (mode === 1 && en.opponent?.clubId == null && !en.opponent?.org && !en.opponent?.stackName));
      const oppName = en.opponent ? (oppSolo && oppPlayers[0]?.name ? oppPlayers[0].name : en.opponent.name) : null;
      const oppAvg = oppPlayers.length
        ? Math.round(oppPlayers.reduce((s, x) => s + (x.mmr || 0), 0) / oppPlayers.length)
        : Math.round(Number(en.opponent?.mmr) || 0);
      const oppSide = en.opponent ? { name: oppName, solo: oppSolo, mmr: oppAvg, clubId: en.opponent.clubId ?? null, players: oppPlayers } : null;

      return {
        id: e.id, title: e.title, tier: e.tier, kind: e.kind || null, mode: e.mode, bestOf: en.bestOf || e.bestOf, start: e.start, end: e.end,
        days: daysBetween(today, e.start), stage: say(en.label || e.stages[en.stageIdx] || "Final"), stageIdx: en.stageIdx, stages: e.stages.map(say),
        round: en.rounds.length, rounds: en.rounds.map((x) => snapRound(x, e.mode)),
        opponent: oppName, mySide, oppSide, record: vs ? { w: vs.w, l: vs.l } : null, roster: (en.roster || []).map((x) => x.name),
        auto: Boolean(en.auto), due, ready, lastDay: e.end === today, started, live: en.fixtureId != null,
        resume: en.resume ? { mine: en.resume.homeWins || 0, theirs: en.resume.awayWins || 0 } : null,
        why: due && !ready && en.fixtureId == null ? blockedBy(r, state, en) : null,
        clash: other ? other.event.title : null,
        prepared: Boolean(en.opponent && r.life.prepared?.name === en.opponent.name && r.life.prepared.until >= today),
        possible, film: Boolean(vs), canAmend: !started && today < e.start, canWithdraw: !started,
      };
    })
    .sort((a, b) => Number(b.due) - Number(a.due) || (a.start < b.start ? -1 : 1));
}

/** why an entered cup cannot be played today, and what helps */
function blockedBy(r, state, en) {
  const names = r.club ? null : r.stack;
  if (en.event.mode > 1 && !Career.lineup(state, r, en.event)) {
    const away = (names || [])
      .map((n) => Career.findPlayer(state, r, n) || { name: n })
      .find((p) => p.teamId != null && p.teamId !== state.userTeamId && !r.permits?.[en.event.id]?.includes(p.id));
    return away
      ? T(`${away.name} steht bei einem Verein unter Vertrag und hat keine Freigabe.`, `${away.name} is under contract with a club and has no release.`)
      : T(`Dir fehlen Mitspieler für ${en.event.mode}v${en.event.mode}.`, `You are missing players for ${en.event.mode}v${en.event.mode}.`);
  }
  const now = (Career.lineup(state, r, en.event) || []).map((p) => p.id).join();
  if (en.roster && now !== en.roster.map((p) => p.id).join()) return T("Heute stünde ein anderes Team auf dem Feld als gemeldet.", "Today's team is not the one that was entered.");
  return T("Ein Mitspieler spielt an diesen Tagen für seinen Verein.", "A teammate plays for his club on these days.");
}

// ------------------------------------------------------------------ the next decisions

/** level: 3 today, 2 this week, 1 when you like. The first one is the page's big question. */
function next(r, state, d, events, mine, tables) {
  const today = r.day, l = r.life, out = [];
  const add = (x) => out.push({ level: 1, when: null, ...x, days: x.when ? daysBetween(today, x.when) : null });
  const goCup = (id) => ({ tab: "cups", event: id });

  for (const c of mine) {
    if (c.live) continue;
    if (c.due && c.ready)
      add({
        id: "play:" + c.id, kind: "cup", level: 3, when: c.end,
        title: T(`${c.stage.de ?? c.stage} gegen ${c.opponent || "–"}`, `${c.stage.en ?? c.stage} against ${c.opponent || "–"}`),
        text: c.lastDay
          ? T(`${c.title}. Heute ist der letzte Tag: Ohne Spiel zählt der Cup als nicht angetreten.`, `${c.title}. Today is the last day: without a match the cup counts as a no-show.`)
          : T(`${c.title}. Der Cup läuft bis ${c.end}.`, `${c.title}. The cup runs until ${c.end}.`),
        button: T("Zum Spiel", "Go to the match"), go: goCup(c.id),
      });
    else if (c.due)
      add({
        id: "blocked:" + c.id, kind: "problem", level: 3, when: c.end, title: T(`${c.title}: Ihr könnt nicht antreten`, `${c.title}: you cannot play`),
        text: both(c.why, T(`Bis ${c.end} muss gespielt sein.`, `It has to be played by ${c.end}.`)), button: T("Team ansehen", "Open the team"), go: { tab: "team" },
      });
  }
  if (d.offer) add({ id: "offer", kind: "offer", level: 2, when: d.offer.expires, title: T(`${d.offer.club} bietet dir einen Vertrag`, `${d.offer.club} offer you a contract`), text: T("Mit der Unterschrift endet die Zeit ohne Verein: Cups für Teams ohne Organisation fallen weg.", "Signing ends your time without a club: cups for teams without an organisation are gone."), button: T("Angebote vergleichen", "Compare the offers"), go: { tab: "career", view: "offers" } });
  if (d.trial) add({ id: "trial", kind: "offer", level: d.trial.expires <= addDays(today, 2) ? 3 : 2, when: d.trial.expires, title: T(`Probetraining bei ${d.trial.club}: Schritt ${(d.trial.step || 0) + 1} von 4`, `Trial with ${d.trial.club}: step ${(d.trial.step || 0) + 1} of 4`), text: T(`Du brauchst 2 Siege aus 4, bisher ${d.trial.wins || 0}. Danach verfällt das Probetraining.`, `You need 2 wins out of 4, ${d.trial.wins || 0} so far. After that the trial lapses.`), button: T("Zum Probetraining", "Go to the trial"), go: { tab: "career", view: "offers" } });
  if (d.invite) add({ id: "invite", kind: "offer", level: 2, when: d.invite.expires, title: T(`${d.invite.club} lädt dich zum Probetraining ein`, `${d.invite.club} invite you to a trial`), text: T(`Ohne Antwort verfällt die Einladung, und ${d.invite.club} meldet sich 30 Tage nicht.`, `Without an answer the invitation lapses, and ${d.invite.club} stay away for 30 days.`), button: T("Einladung ansehen", "Open the invitation"), go: { tab: "career", view: "offers" } });
  if (!r.club && !r.orgSigned && r.orgPickupOffers?.length)
    add({ id: "orgs", kind: "offer", level: 1, title: T(`${r.orgPickupOffers.length} Organisationen wollen euer Team`, `${r.orgPickupOffers.length} organisations want your team`), text: T("Startgeld und Bonus gegen ein Ziel. Cups für Teams ohne Organisation fallen weg.", "A grant and a bonus for a goal. Cups for teams without an organisation are gone."), button: T("Angebote vergleichen", "Compare the offers"), go: { tab: "career", view: "offers" } });
  if (r.poach) add({ id: "poach", kind: "team", level: 2, when: r.poach.expires, title: T(`${r.poach.suitor} will ${r.poach.mate}`, `${r.poach.suitor} want ${r.poach.mate}`), text: T("Ohne Antwort läuft die Anfrage aus.", "Without an answer the request runs out."), button: T("Anfrage ansehen", "Open the request"), go: { tab: "discord", server: "dm", dm: r.poach.mate } });
  if (r.dilemma) add({ id: "dilemma", kind: "team", level: 2, when: r.dilemma.expires || null, title: T("Dein Team wartet auf eine Entscheidung", "Your team waits for a decision"), text: T("Die Nachricht liegt in Discord.", "The message is in Discord."), button: T("Discord öffnen", "Open Discord"), go: { tab: "discord", server: "dm", dm: "__group__" } });
  if (r.groupProposal) add({ id: "proposal", kind: "team", level: 2, title: T("Zwei Freunde wollen mit dir ein Team bilden", "Two friends want to form a team with you"), text: T("Zu dritt stehen dir Cups der Stufe D und die RLCS Opens offen.", "As three you can enter D-Tier cups and the RLCS Opens."), button: T("Vorschlag ansehen", "Open the proposal"), go: { tab: "discord", server: "dm", dm: "__group__" } });
  if (l.arrangement) add({ id: "date", kind: "team", level: 3, when: l.arrangement.until, title: T(`${l.arrangement.name} wartet auf eure Session`, `${l.arrangement.name} is waiting for your session`), text: T("Verpasst du sie, sinkt das Vertrauen um 12.", "If you miss it, trust drops by 12."), button: T("Ranked-Duo starten", "Start the Ranked duo"), act: plan(r, "confirm") });
  if (l.charter && l.charter.done < l.charter.sessions && !r.club) {
    const open = l.charter.sessions - l.charter.done;
    add({ id: "charter", kind: "team", level: daysBetween(today, l.charter.deadline) <= 2 ? 2 : 1, when: l.charter.deadline, title: T(open === 1 ? "Ein Training steht noch aus" : `${open} Trainings stehen noch aus`, open === 1 ? "One practice is still open" : `${open} practices are still open`), text: T("Das habt ihr vereinbart. Verpasst kostet es 5 Punkte Teamchemie.", "You agreed on it. Missing it costs 5 team chemistry."), button: T("Heute trainieren", "Practise today"), act: l.slots.length < 3 ? plan(r, "practice") : null, go: l.slots.length < 3 ? null : { tab: "team" } });
  }
  if (r.club && l.appearances) add({ id: "minutes", kind: "club", level: 1, when: l.appearances.deadline, title: T(`${l.appearances.count} von 2 zugesagten Einsätzen`, `${l.appearances.count} of 2 promised appearances`), text: T("Hält der Coach die Zusage nicht, bist du offen für einen Wechsel.", "If the coach does not keep it, you are open to a move."), button: T("Verein ansehen", "Open the club"), go: { tab: "team" } });

  // the events ahead: what stops you, and what it is worth
  const soon = events.filter((e) => e.start >= today && daysBetween(today, e.start) <= 14 && !r.entries[e.id]);
  for (const e of soon.filter((x) => x.kind)) {
    const st = e.state || {};
    const days = daysBetween(today, e.start);
    if (st.code === "open" && !e.eligibility && !e.auto) {
      add({ id: "enter:" + e.id, kind: "cup", level: days <= 7 ? 2 : 1, when: e.start, title: T(`${e.title}: Anmeldung offen`, `${e.title}: entries are open`), text: worth(r, e, tables), button: T("Anmelden", "Enter"), act: { action: "cup", payload: { type: "register", eventId: e.id } } });
      continue;
    }
    const lacks = !r.club && e.mode > 1 && r.stack.length + 1 < e.mode;
    const away = !r.club && !lacks ? r.stack.map((n) => Career.findPlayer(state, r, n)).find((p) => p && p.teamId !== state.userTeamId && p.teamId !== -1 && !r.permits?.[e.id]?.includes(p.id)) : null;
    if (e.tier === "S") continue;
    if (lacks && days <= 14)
      add({ id: "lack:" + e.id, kind: "problem", level: days <= 7 ? 2 : 1, when: e.start, title: T(`${e.title}: Euch fehlt noch jemand`, `${e.title}: you are one short`), text: both(T(`Ihr seid ${r.stack.length + 1} von ${e.mode}.`, `You are ${r.stack.length + 1} of ${e.mode}.`), worth(r, e, tables)), button: T("Spieler suchen", "Find a player"), go: { tab: "team", view: "market" } });
    else if (away)
      add({ id: "release:" + e.id, kind: "problem", level: days <= 7 ? 2 : 1, when: e.start, title: T(`${away.name} braucht eine Freigabe`, `${away.name} needs a release`), text: both(T(`Ohne sie seid ihr bei ${e.title} nicht dabei.`, `Without it you are not in ${e.title}.`), worth(r, e, tables)), button: T("Freigabe anfragen", "Ask for the release"), act: plan(r, "permit", e.id + "|" + away.id) });
    else if (st.code === "refused")
      add({ id: "refused:" + e.id, kind: "problem", level: 2, when: e.start, title: T(`${e.title}: nicht angemeldet`, `${e.title}: not entered`), text: both(st.why, worth(r, e, tables)), button: T("Cup ansehen", "Open the cup"), go: goCup(e.id) });
  }
  for (const c of mine)
    if (!c.due && c.days <= 7) {
      const points = c.kind ? worth(r, { ...c, season: events.find((e) => e.id === c.id)?.season, split: events.find((e) => e.id === c.id)?.split }, tables) : null;
      add({
        id: "soon:" + c.id, kind: "cup", level: c.kind && c.days <= 3 ? 2 : 1, when: c.start, title: T(c.title, c.title),
        text: both(points || T(`Erster Gegner: ${c.opponent || "noch offen"}.`, `First opponent: ${c.opponent || "not known yet"}.`), c.clash ? T(`Läuft an denselben Tagen wie ${c.clash}.`, `Runs on the same days as ${c.clash}.`) : null),
        button: T("Vorbereiten", "Prepare"), go: goCup(c.id),
      });
    }
  if (r.six?.lobby) add({ id: "six", kind: "six", level: 2, title: T("Deine 6Mans-Lobby steht", "Your 6Mans lobby is ready"), text: r.six.lobby.resume ? T(`Die Serie steht ${r.six.lobby.resume.homeWins}–${r.six.lobby.resume.awayWins}.`, `The series stands at ${r.six.lobby.resume.homeWins}–${r.six.lobby.resume.awayWins}.`) : T("Fünf Spieler warten auf dich.", "Five players are waiting for you."), button: T("Zur Lobby", "Open the lobby"), go: { tab: "sixmans" } });
  if (l.tryout) {
    const x = l.tryout, dm = { tab: "discord", server: "dm", dm: x.name };
    if (x.done) add({ id: "tryout", kind: "team", level: 2, when: x.until, title: T(`Wie entscheidest du dich bei ${x.name}?`, `What do you say to ${x.name}?`), text: T("Das Tryout ist gespielt. Ob es passt, entscheidest nur du.", "The tryout is played. Whether it fits is only up to you."), button: T("Entscheiden", "Decide"), go: dm });
    else add({ id: "tryout", kind: "team", level: 1, when: x.until, title: T(`Tryout mit ${x.name}`, `Tryout with ${x.name}`), text: x.how ? T(`${x.games.length} von ${Recruit.target(x)} gespielt.`, `${x.games.length} of ${Recruit.target(x)} played.`) : T("Zusammen spielen, simulieren oder einen Tag zusehen: Du suchst es dir aus.", "Play together, simulate or watch for a day: your choice."), button: T("Weiter", "Go on"), go: dm });
  }
  if (l.review && !l.review.answer) add({ id: "review", kind: "team", level: 1, when: l.review.until, title: T(`Probetraining mit ${l.review.person.name}: ${l.review.results.length} von 3`, `Trial with ${l.review.person.name}: ${l.review.results.length} of 3`), text: T("Danach fällt die Entscheidung, ob ihr zusammen weitermacht.", "After that the player decides whether to join."), button: T("Weiter testen", "Go on testing"), go: { tab: "team", view: "market" } });

  // nothing presses: what brings the career on from here
  if (!out.some((x) => x.level >= 2)) {
    const cup = events.find((e) => !e.kind && !r.entries[e.id] && e.state?.code === "open" && !e.eligibility && e.access?.allowed !== false && e.start >= today);
    if (cup) add({ id: "enter:" + cup.id, kind: "cup", level: 1, when: cup.start, title: T(`${cup.title}: Anmeldung offen`, `${cup.title}: entries are open`), text: T(`${cup.mode}v${cup.mode}, Best of ${cup.bestOf}, $${cup.prize} Preisgeld. Ergebnisse aus Cups machen dich bekannt.`, `${cup.mode}v${cup.mode}, best of ${cup.bestOf}, $${cup.prize} prize money. Cup results make your name known.`), button: T("Anmelden", "Enter"), act: { action: "cup", payload: { type: "register", eventId: cup.id } } });
    if (!r.club && r.stack.length < 2) add({ id: "team", kind: "team", level: 1, title: r.stack.length ? T("Euch fehlt ein dritter Spieler", "You need a third player") : T("Du spielst noch allein", "You still play alone"), text: T("Mit einem Team zu dritt stehen dir Stufe D und die RLCS Opens offen.", "As a team of three you can enter D-Tier cups and the RLCS Opens."), button: T("Spieler suchen", "Find players"), go: { tab: "team", view: "market" } });
    if (!out.length) add({ id: "queue", kind: "six", level: 1, title: T("Heute steht nichts an", "Nothing is due today"), text: T("Ein guter Tag für 6Mans oder Training.", "A good day for 6Mans or practice."), button: T("Zu 6Mans", "Open 6Mans"), go: { tab: "sixmans" } });
  }
  return out.sort((a, b) => b.level - a.level || (a.kind === "problem" ? 0 : 1) - (b.kind === "problem" ? 0 : 1) || (a.days ?? 99) - (b.days ?? 99)).slice(0, 8);
}

/** what an RLCS event is worth to you, with the distance to the line */
function worth(r, e, tables) {
  if (e.kind === "lcq") return T("Nur der Sieger fährt zur Weltmeisterschaft.", "Only the winner goes to the World Championship.");
  if (e.kind === "open" && e.mode !== 3) return T("Der Sieger spielt bei der Weltmeisterschaft, wenn seine Region dort einen Platz hat.", "The winner plays at the World Championship if the region has a place there.");
  const aim = e.kind === "open" ? ["major", 3, e.split] : e.kind === "major" ? ["worlds", 3, undefined] : e.kind === "qualifier" ? ["ewc", 3, undefined] : null;
  if (!aim) return T("Hier geht es um den Titel.", "This one is for the title.");
  const goal = { major: T("den Major", "the Major"), worlds: T("die Weltmeisterschaft", "the World Championship"), ewc: T("das EWC-Finale", "the EWC finals") }[aim[0]];
  const t = tables?.find((x) => x.kind === aim[0] && x.mode === aim[1] && (x.split || undefined) === aim[2]);
  const base = e.kind === "open" ? T("Die Punkte zählen für den Major und die Weltmeisterschaft.", "The points count towards the Major and the World Championship.") : T(`Die Punkte zählen für ${goal.de}.`, `The points count towards ${goal.en}.`);
  if (!t || t.gap == null || !t.sources.some((x) => x.done)) return base;
  return t.gap >= 0
    ? both(base, T(`Ihr liegt ${t.gap} Punkte über der Grenze.`, `You are ${t.gap} points above the line.`))
    : both(base, T(`Bis zur Grenze fehlen ${-t.gap} Punkte.`, `You are ${-t.gap} points short of the line.`));
}

// ------------------------------------------------------------------ the day

/** what one more match today puts at risk, or null. It is said before Ranked and 6Mans start. */
function risk(r, mine) {
  const l = r.life;
  if (l.arrangement) return T(`${l.arrangement.name} wartet heute auf eure verabredete Session.`, `${l.arrangement.name} is waiting for the session you agreed on for today.`);
  const now = mine.find((c) => c.due && !c.live), soon = mine.find((c) => c.days === 1);
  const after = l.energy - CUP_ENERGY;
  if (now && after < TIRED) return T(`Heute steht noch ${now.title} an. Nach einer Serie hättest du nur noch ${Math.max(0, after)} Energie, und unter ${TIRED} spielt ihr schwächer.`, `${now.title} is still to be played today. After one series you would be down to ${Math.max(0, after)} energy, and below ${TIRED} your team plays worse.`);
  if (soon && after + 38 < TIRED) return T(`Morgen beginnt ${soon.title}. Du würdest müde antreten.`, `${soon.title} starts tomorrow. You would start it tired.`);
  return null;
}

function day(r, mine) {
  const l = r.life;
  const free = 3 - l.slots.length;
  return {
    energy: Math.round(l.energy), tilt: l.tilt, rust: l.rust || 0, role: say(l.role), roleId: l.role, free,
    slots: ["Morning", "Afternoon", "Evening"].map((name, i) => ({ name: say(name), did: l.slots[i] ? say(l.slots[i].slice(l.slots[i].indexOf(" · ") + 3)) : null })),
    booking: l.booking ? { name: l.booking.name, day: l.booking.day } : null, arrangement: l.arrangement ? l.arrangement.name : null,
    risk: risk(r, mine),
    actions: [
      { ...plan(r, "rest"), label: T("Pause", "Rest"), hint: T("Energie +18, Frust −2", "Energy +18, tilt −2"), off: free < 1 },
      { ...(r.club ? plan(r, "clubTrain") : plan(r, "practice")), label: T("Training", "Practice"), hint: r.club ? T("Energie −8, Vertrauen des Coachs +5", "Energy −8, coach confidence +5") : T("Energie −8, Zusammenspiel steigt", "Energy −8, teamwork grows"), off: free < 1 },
      { ...plan(r, "role"), label: T("Rolle wechseln", "Change role"), hint: T("Drei verschiedene Rollen spielen besser zusammen", "Three different roles play better together"), off: false },
    ],
  };
}

// ------------------------------------------------------------------ the team

function team(r, state, events) {
  const l = r.life;
  const upcoming = events.filter((e) => e.mode > 1 && !r.entries[e.id]).slice(0, 6);
  const mates = r.stack.map((n) => Career.findPlayer(state, r, n) || { name: n }).map((p) => {
    const link = l.links[keyOf(p)] || {}, st = r.mateStats?.[p.name] || {}, how = Life.style(p.name);
    const parent = state.teams.find((x) => x.id === p.teamId && x.id !== state.userTeamId);
    return {
      id: p.id ?? null, name: p.name, role: say(how.role), slot: say(how.slot), goal: say(l.goals?.[p.name] || how.goal), trust: Math.round(link.trust ?? 50), played: link.played || 0, wins: link.wins || 0,
      practices: link.practices || 0, captain: l.captain === p.name, club: parent?.name || null, trend: st.trend || "steady", commitment: st.commitment || null, plans: st.lastPlansReply || null,
      mmr1: st.mmr1 || null, mmr2: st.mmr2 || null, mmr3: st.mmr3 || null, peak: st.peakMmr || null, six: st.sixRank || null,
      sessions: (st.sessions || []).slice(0, 8).map(session),
      releases: parent ? upcoming.map((e) => ({ id: e.id, title: e.title, start: e.start, given: Boolean(r.permits?.[e.id]?.includes(p.id)), ...(r.permits?.[e.id]?.includes(p.id) ? {} : { ask: plan(r, "permit", e.id + "|" + p.id) }) })) : [],
      // a friend from co-op plans their own evenings (duo-ui.js has what you can do with them)
      actions: r.club || r.humans?.includes(p.name) ? [] : [
        { ...plan(r, "book", p.name), label: T("Für morgen verabreden", "Book for tomorrow"), off: Boolean(l.booking || l.arrangement) },
        { ...plan(r, "mentor", p.name), label: l.protege === p.id ? T(`Zusammen trainieren (${l.mentored || 0}/3)`, `Train together (${l.mentored || 0}/3)`) : T("Zusammen trainieren", "Train together"), off: l.slots.length >= 3 },
        ...(l.protege === p.id && l.mentored >= 3 && !l.referral ? [{ ...plan(r, "recommend", p.name), label: T("Den Scouts empfehlen", "Recommend to scouts") }] : []),
        ...(l.captain === p.name ? [] : [{ ...plan(r, "captain", p.name), label: T("Zum Kapitän machen", "Make captain") }]),
        ...(l.reserve ? [{ ...plan(r, "replace", p.name), label: T(`Durch ${l.reserve.name} ersetzen`, `Replace with ${l.reserve.name}`) }] : []),
      ],
    };
  });
  return {
    name: r.club || r.teamName || null, club: r.club || null, chem: Math.round(r.chem ?? 50), captain: l.captain || r.name, official: Boolean(r.officialTeam), size: r.stack.length + 1, mates,
    charter: { label: l.charter?.strict ? "40/30/30" : T("Gleiche Anteile", "Equal shares"), strict: Boolean(l.charter?.strict), sessions: l.charter?.sessions || 1, done: l.charter?.done || 0, deadline: l.charter?.deadline || null,
      actions: r.club ? [] : [
        { ...plan(r, "equal"), label: T("Gleiche Anteile, 1 Training pro Woche", "Equal shares, 1 practice a week"), off: Boolean(l.charter && !l.charter.strict) },
        { ...plan(r, "strict"), label: T("40/30/30, 2 Trainings pro Woche", "40/30/30, 2 practices a week"), off: Boolean(l.charter?.strict) },
      ] },
    reserve: l.reserve ? l.reserve.name : null, bringIn: l.reserve && !r.club && r.stack.length < 2 ? { ...plan(r, "replace", ""), label: T(`${l.reserve.name} ins Team holen`, `Bring ${l.reserve.name} into the team`) } : null, leaving: l.transfer ? { name: l.transfer.name, to: l.transfer.suitor, date: l.transfer.date } : null,
    poach: r.poach ? { name: r.poach.mate, by: r.poach.suitor, until: r.poach.expires, delay: r.club ? null : plan(r, "delay") } : null,
    former: (r.formerStack || []).map((n) => Career.findPlayer(state, r, n)).filter(Boolean).map((p) => ({ name: p.name, club: state.teams.find((x) => x.id === p.teamId)?.name || null, played: l.links[keyOf(p)]?.played || 0, thank: l.thanked?.includes(p.id) ? null : plan(r, "thanks", p.id) })),
  };
}

const END = {
  goal: T("Ziel erreicht", "goal reached"), losses: T("nach drei Niederlagen aufgehört", "stopped after three losses"), games: T("alle Spiele des Abends gespielt", "played all games of the evening"), time: T("Zeit war um", "ran out of time"),
};
const WANT = {
  top100: T("will in die Top 100 im 2v2", "wants the top 100 in doubles"), climb: T("will aufsteigen", "wants to climb"), team: T("bereitet sich auf den Cup vor", "prepares for the cup"), trial: T("bereitet sich auf das Probetraining vor", "prepares for the trial"),
};
/** a row of the session list: the number with its unit, and why the evening ended */
function session(s) {
  const why = [WANT[s.goal], END[s.end]].filter(Boolean);
  return {
    date: s.date, kind: s.kind, result: s.wl || null, unit: s.unit, delta: s.unit === "cup" ? null : Math.round(Number(s.delta) || 0), place: s.place || null, stage: s.stage ? say(s.stage) : null,
    good: Career.sessionSign(s), money: s.money || 0, eventId: s.eventId || null, seriesId: s.id || null, note: s.note || "", from: s.before != null ? Math.round(s.before) : null, to: s.after != null ? Math.round(s.after) : null,
    why: why.length ? T(why.map((x) => x.de).join(", "), why.map((x) => x.en).join(", ")) : null,
  };
}

/** a tryout for the page and the message thread: the way, the games, what happened to both ratings, and what you can do */
function tryout(r) {
  const t = r.life?.tryout;
  if (!t) return null;
  const act = (payload, label, o = {}) => ({ action: "tryout", payload, label, ...o });
  const wins = t.games.filter((g) => g.won).length, unit = t.what === "sixmans" ? "pts" : "MMR";
  const sum = (k) => t.games.reduce((n, g) => n + (Number(g[k]) || 0), 0);
  return {
    name: t.name, role: say(t.role), slot: say(t.slot), since: t.since, until: t.until, how: t.how, what: t.what, done: t.done, of: Recruit.target(t), full: r.stack.length >= 2,
    games: t.games.map((g) => ({ won: g.won, note: g.note })), wins, unit, mine: t.games.length ? sum("mine") : null, his: !t.games.length ? null : t.what === "sixmans" ? sum("his") : t.hisMmr ?? null, report: t.report || null,
    choices: t.games.length || t.done ? [] : [
      act({ type: "choose", how: "party", what: "ranked" }, T("Zusammen in Ranked spielen", "Play Ranked together"), { on: t.how === "party" && t.what === "ranked", hint: T("Drei 2v2-Spiele als Party", "Three 2v2 games as a party") }),
      act({ type: "choose", how: "party", what: "sixmans" }, T("Zusammen 6Mans spielen", "Play 6Mans together"), { on: t.how === "party" && t.what === "sixmans", hint: T("Eine Serie, beide im selben Team", "One series on the same side") }),
      act({ type: "choose", how: "sim", what: "ranked" }, T("Ranked simulieren", "Simulate Ranked"), { on: t.how === "sim" && t.what === "ranked", hint: T("Drei Spiele. Sie zählen für euch beide.", "Three games. They count for both of you.") }),
      act({ type: "choose", how: "sim", what: "sixmans" }, T("6Mans simulieren", "Simulate 6Mans"), { on: t.how === "sim" && t.what === "sixmans", hint: T("Eine Serie. Sie zählt für euch beide.", "One series. It counts for both of you.") }),
      act({ type: "choose", how: "watch" }, T("Einen Tag zusehen", "Watch for a day"), { on: t.how === "watch", hint: T("Du siehst seine eigenen Spiele. Deine Wertung bleibt.", "You see the player's own games. Your rating stays.") }),
    ],
    actions: [
      ...(!t.done && ["party", "sim"].includes(t.how) ? [act({ type: "play" }, t.how === "sim" ? T(t.what === "sixmans" ? "Serie simulieren" : "Nächstes Spiel simulieren", t.what === "sixmans" ? "Simulate the series" : "Simulate the next game") : t.what === "sixmans" ? T("Zur 6Mans-Lobby", "To the 6Mans lobby") : T("Party bilden", "Form the party"), { main: true })] : []),
      ...(t.done && r.stack.length < 2 ? [act({ type: "decide", choice: "accept" }, T("Ins Team holen", "Accept into the team"), { main: true })] : []),
      ...(t.done && r.stack.length >= 2 ? [act({ type: "decide", choice: "reserve" }, T("Als Ersatzspieler", "Keep as reserve"), { main: true })] : []),
      act({ type: "decide", choice: "decline" }, T("Absagen", "Decline"), { ask: true, danger: true, askTitle: T(`${t.name} absagen?`, `Decline ${t.name}?`), askText: T("Danach kannst du 14 Tage lang nicht mehr fragen.", "You cannot ask again for 14 days.") }),
    ],
  };
}

function market(r) {
  const l = r.life;
  if (r.club) return null;
  const t = l.review;
  return {
    tryout: tryout(r),
    listing: l.listing ? { role: say(l.listing.role), until: l.listing.until, reply: l.listing.reply || null } : null,
    slot: l.preferred || "Evening",
    slots: ["Morning", "Afternoon", "Evening"].map((x) => ({ id: x, label: say(x), ...plan(r, "slot", x) })),
    roles: ["Pressure", "Support", "Anchor"].map((x) => ({ id: x, label: say(x), on: l.listing?.role === x, ...plan(r, "list", x) })),
    people: l.market.map((m) => ({
      name: m.name, mmr2: m.mmr2 || m.mmr, mmr3: m.mmr3 || null, role: say(m.role), slot: say(m.slot), goal: say(m.goal), sameSlot: m.slot === (l.listing?.slot || l.preferred || "Evening"), newRole: m.role !== l.role && !r.stack.some((n) => Life.style(n).role === m.role),
      blocked: Recruit.blockedUntil(r, m.name),
    })),
    review: t ? {
      name: t.person.name, role: say(t.person.role), slot: say(t.person.slot), goal: say(t.person.goal), until: t.until, results: t.results.slice(), answer: t.answer || null, why: t.why ? ANSWER[t.why] || null : null,
      steps: [T("Freies Spiel", "Open play"), T("Rollen tauschen", "Swap roles"), T("Vorsprung halten", "Hold a lead")],
      actions: [
        ...(!t.answer ? [{ ...plan(r, "scrim"), label: T("Scrim spielen", "Play a scrim"), main: true, off: l.slots.length >= 3 }] : []),
        ...(!t.answer && t.results.length ? [{ ...plan(r, "ask"), label: T("Jetzt schon fragen", "Ask now") }] : []),
        ...(t.answer === "Interested" && r.stack.length < 2 ? [{ ...plan(r, "invite"), label: T("Ins Team holen", "Invite to the team"), main: true }] : []),
        ...(t.answer === "Interested" ? [{ ...plan(r, "reserve"), label: T("Als Ersatzspieler", "Keep as reserve") }] : []),
        { ...plan(r, "pass"), label: T("Beenden", "Close") },
      ],
    } : null,
  };
}
const ANSWER = {
  slot: T("Eure Trainingszeiten passen nicht zusammen.", "Your practice times do not fit together."),
  goal: T("Er will zuerst in die Top 100 im 2v2 und wechselt nur in ein Team, das gewinnt.", "The top 100 in doubles comes first: only a winning team is worth the change."),
  won: T("Ihr habt zusammen gewonnen.", "You won together."),
  role: T("Er spielt genau die Rolle, die du suchst.", "It is exactly the role you are looking for."),
  lost: T("In den Tests lief es nicht.", "The tests did not work out."),
};

// ------------------------------------------------------------------ the club

function club(r, state) {
  if (!r.club) return null;
  const l = r.life, t = state.teams.find((x) => x.id === state.userTeamId);
  if (!t) return null;
  const form = Math.round(l.clubForm ?? 50), starts = Boolean(t.lineup?.includes(state.userPlayerId));
  const last = l.scouts?.[0];
  const why = starts
    ? form < 40 ? T("Du stehst in der Startaufstellung, aber das Vertrauen sinkt.", "You are in the starting line-up, but confidence is falling.") : T("Du stehst in der Startaufstellung.", "You are in the starting line-up.")
    : form >= 65 ? T("Der Coach vertraut dir. Du bist der Erste, der nachrückt.", "The coach trusts you. You are the first to come in.")
      : T(`Dir fehlen ${65 - form} Punkte Vertrauen zur ersten Reserve.`, `You are ${65 - form} points of confidence short of first reserve.`);
  return {
    name: r.club, role: say(l.rotation || (starts ? "Starter" : "Reserve")), form, why, change: l.coach?.change ?? null, asked: l.coach?.date || null,
    how: T("Sieg im Cup +12, Top 4 +6, Training +5, frühes Aus −4", "Cup win +12, top 4 +6, practice +5, early exit −4"),
    last: last ? { title: last.title, date: last.date, place: last.placement } : null,
    appearances: l.appearances ? { count: l.appearances.count, of: 2, deadline: l.appearances.deadline } : null, openToMove: Boolean(l.openToMove),
    ask: l.appearances ? null : plan(r, "minutes"),
    mates: (t.playerIds || []).filter((id) => id !== state.userPlayerId).map((id) => state.players.find((p) => p.id === id)).filter(Boolean).map((p) => ({ id: p.id, name: p.name, ovr: Math.round(p.rating), starts: Boolean(t.lineup?.includes(p.id)) })),
  };
}

// ------------------------------------------------------------------ offers side by side

const ORGLESS_YES = T("Ja", "Yes"), ORGLESS_NO = T("Nein", "No");
function offers(r, state, d) {
  const out = [];
  if (d.offer) {
    const o = d.offer;
    // friends from co-op sign with the user (duo.js)
    const along = (r.humans || []).filter((n) => r.stack.includes(n));
    out.push({
      id: "club", name: o.club, kind: o.buyout ? T("Vertrag für das ganze Team", "Contract for the whole team") : along.length ? T("Ein Vertrag für jeden von euch", "A contract for each of you") : T("Dein eigener Vertrag", "Your own contract"), until: o.expires,
      role: say(o.role === "starter" ? "Starter" : "Reserve"), term: T(o.seasons === 1 ? "1 Saison" : `${o.seasons} Saisons`, o.seasons === 1 ? "1 season" : `${o.seasons} seasons`),
      sure: T(`$${o.wage} pro Woche`, `$${o.wage} a week`), bonus: null, orgless: ORGLESS_NO,
      who: o.buyout ? (o.roster || []).map((id) => state.players.find((p) => p.id === id)?.name).filter(Boolean).join(", ") : along.length ? [r.name, ...along].join(", ") : T("Nur du", "Only you"),
      duty: T("Alle laufenden Anmeldungen werden abgemeldet.", "All open entries are withdrawn."),
      actions: [{ action: "sign", label: T("Unterschreiben", "Sign"), main: true, ask: true }, ...(o.buyout ? [{ action: "personal", label: T("Nur für dich anfragen", "Ask for yourself only") }] : []), { action: "refuse", label: T("Ablehnen", "Decline") }],
    });
  }
  if (!r.club && !r.orgSigned)
    for (const o of r.orgPickupOffers || [])
      out.push({
        id: o.id, name: o.orgName, kind: T("Organisation für euer Team", "Organisation for your team"), until: null, role: T("Unverändert", "Unchanged"), term: T("126 Tage", "126 days"),
        sure: T(`$${o.grant} einmalig`, `$${o.grant} once`), bonus: T(`$${o.bonus} für: ${say(o.goal).de}`, `$${o.bonus} for: ${o.goal}`), orgless: ORGLESS_NO, who: [r.name, ...r.stack].join(", "), duty: T("Der Bonus gilt nur für genau diese drei.", "The bonus only counts for exactly these three."),
        actions: [{ action: "discord", payload: { type: "acceptOrgOffer", offerId: o.id }, label: T("Annehmen", "Accept"), main: true, ask: true }],
      });
  const l = r.life;
  if (!r.club && !r.orgSigned && !l.sponsor && r.stack.length === 2 && r.archive.some((a) => a.mode === 3))
    out.push({
      id: "partner", name: T("Partner ohne Bindung", "Independent partner"), kind: T("Werbevertrag", "Sponsorship"), until: null, role: T("Unverändert", "Unchanged"), term: T("14 Tage", "14 days"), sure: "$0", bonus: T("$200 für einen Auftritt im 3v3", "$200 for one 3v3 appearance"), orgless: ORGLESS_YES,
      who: T("Euer Team bleibt frei", "Your team stays free"), duty: T("Ein 3v3-Cup in 14 Tagen.", "One 3v3 cup within 14 days."), actions: [{ ...plan(r, "sponsor"), label: T("Annehmen", "Accept") }],
    });
  if (out.length && !r.club)
    out.push({
      id: "stay", name: T("Frei bleiben", "Stay free"), kind: T("Kein Vertrag", "No contract"), until: null, role: T("Unverändert", "Unchanged"), term: "–", sure: "$0", bonus: T("Euer Anteil am Preisgeld", "Your share of prize money"), orgless: ORGLESS_YES, who: r.stack.length ? [r.name, ...r.stack].join(", ") : T("Nur du", "Only you"), duty: T("Keine.", "None."),
      actions: r.orgPickupOffers?.length ? [{ action: "discord", payload: { type: "declineOrgOffer" }, label: T("Organisationen absagen", "Turn the organisations down") }] : [],
    });
  return out;
}

function deals(r) {
  const l = r.life;
  return {
    org: r.orgSigned ? { name: r.orgSigned.name, goal: say(r.orgSigned.goal), bonus: r.orgSigned.bonus, paid: Boolean(r.orgSigned.paid), until: r.orgSigned.until } : null,
    partner: l.sponsor ? { until: l.sponsor.until, paid: Boolean(l.sponsor.paid) } : null,
    ledger: l.ledger.slice(0, 30).map((x) => {
      const run = (r.archive || []).find((a) => a.eventId === x.id);
      return { date: x.date, amount: x.amount, reason: say(x.reason), run: run ? run.eventId : null, shares: run?.distribution ? run.distribution.map((a) => ({ name: a.name, amount: a.amount })) : null };
    }),
  };
}

// ------------------------------------------------------------------ rivals, portfolio, chronicle

function rivals(r) {
  const l = r.life;
  return Object.entries(l.rivals || {})
    .filter(([, v]) => v.w + v.l >= 2)
    .map(([k, v]) => ({
      name: k.slice(5), w: v.w, l: v.l, last: v.last, called: l.challenge === k,
      meetings: (v.meetings || []).map((m) => ({ title: m.title, date: m.date, score: m.score, stage: say(m.stage), run: String(m.id || "").split("/")[0] || null })),
    }))
    .sort((a, b) => b.w + b.l - (a.w + a.l) || (a.last < b.last ? 1 : -1))
    .slice(0, 8)
    .map((x) => ({ ...x, ...(x.called || !recent(r, "team:" + x.name) ? {} : { call: plan(r, "challenge", "team:" + x.name) }) }));
}
/** desk offers a call only for the last eight rivals */
const recent = (r, key) => Object.entries(r.life.rivals).filter(([, v]) => v.w + v.l >= 2).slice(-8).some(([k]) => k === key);

function portfolio(r) {
  const l = r.life;
  return (l.scouts || []).slice(0, 5).map((x) => ({
    id: x.id, title: x.title, date: x.date, mode: x.mode, wins: x.wins, games: x.games, place: x.placement, open: l.portfolio.includes(x.id), sent: l.lead?.id === x.id ? l.lead.until : null,
    ...(l.portfolio.includes(x.id) ? {} : { publish: plan(r, "publish", x.id) }), send: plan(r, "show", x.id),
  }));
}

const WEIGHT = { G: 20, D: 50, C: 60, B: 70, A: 90, S: 100 };
/** the (at most three) moments of a stretch of the career that stand on a result or a signature in the save */
function moments(r, d, from, to) {
  const all = [];
  const inside = (x) => x && x >= from && x < to;
  const push = (weight, date, title, text, ref = null) => all.push({ weight, date, title, text, ref });
  // a team without a name is known by its people; the player's own name says nothing here
  const beside = (a) => {
    const mates = (a.roster || []).map((p) => p.name).filter(Boolean).slice(0, 2);
    const own = a.teamName && a.teamName !== r.name ? a.teamName : null;
    return own ? T(`Mit ${own}`, `With ${own}`) : mates.length ? T(`Mit ${mates.join(" und ")}`, `With ${mates.join(" and ")}`) : T("Allein", "On your own");
  };
  for (const a of r.archive || []) {
    if (!inside(a.date)) continue;
    const ref = { run: a.eventId || null };
    if (a.won) push(WEIGHT[a.tier] || 20, a.date, T(`${a.title} gewonnen`, `Won ${a.title}`), a.money ? T(`Dein Anteil: $${a.money}`, `Your share: $${a.money}`) : beside(a), ref);
    else {
      const place = a.result?.points?.place, big = (a.rounds || []).filter((x) => x.won && x.org).at(-1);
      if (big && !r.club) push(35 + (WEIGHT[a.tier] || 20) / 4, a.date, T(`${big.opponent} geschlagen`, `Beat ${big.opponent}`), T(`${big.score} bei ${a.title}`, `${big.score} at ${a.title}`), ref);
      if (place && place <= 8 && a.tier !== "G") push((WEIGHT[a.tier] || 20) * 0.7, a.date, T(`Top ${place} bei ${a.title}`, `Top ${place} at ${a.title}`), beside(a), ref);
    }
  }
  for (const x of d.history || []) if (x.kind === "signed" && inside(x.date)) push(85, x.date, T(`Vertrag bei ${x.club}`, `Signed with ${x.club}`), T(x.role === "starter" ? "Als Stammspieler" : "Für die Reserve", x.role === "starter" ? "As a starter" : "For the reserve"));
  for (const x of r.rlcsTags || []) if (["contender", "challenger"].includes(x.kind) && inside(x.date)) push(75, x.date, T(`Titel „${x.title}“`, `Title “${x.title}”`), T(x.event || "", x.event || ""));
  for (const m of r.six?.monthsArchive || []) {
    const end = m.month + "-28";
    if (m.top3 && inside(end)) push(45, end, T(`Platz ${m.pos} im 6Mans-Monat`, `Place ${m.pos} in the 6Mans month`), T(`Rang ${m.rank}, ${m.points} Punkte`, `Rank ${m.rank}, ${m.points} points`));
  }
  const seen = new Set();
  return all
    .sort((a, b) => b.weight - a.weight || (a.date < b.date ? 1 : -1))
    .filter((x) => { const k = x.ref?.run || x.title.en; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 3)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(({ weight, ...x }) => x);
}
/** a chapter is a split of the RLCS season: the first ends with Major 1, the second with the season */
function chapterOf(r, today) {
  const l = Life.init(r), c = Circuit.splitAt(r, today);
  if (!l.chapter) {
    // a save from before counted half years since its first day
    l.chapter = { season: c.season, split: c.split, from: l.split ? addDays(r.since, l.split * 182) : r.since };
    delete l.split;
  }
  return c;
}
/** when a split is over its moments are kept for good: the archive only holds the last 50 cups */
function closeSplit(r, d, today) {
  const now = chapterOf(r, today), l = r.life, c = l.chapter;
  if (c.season === now.season && c.split === now.split) return;
  (l.chapters ||= []).unshift({ season: c.season, split: c.split, items: moments(r, d, c.from, today) });
  l.chapters.splice(24);
  l.chapter = { season: now.season, split: now.split, from: today };
}
function chronicle(r, d) {
  const now = chapterOf(r, r.day), l = r.life;
  return {
    now: { season: now.season, split: now.split, to: now.to, items: moments(r, d, l.chapter.from, addDays(r.day, 1)) }, past: (l.chapters || []).filter((x) => x.items.length),
    log: l.notes.slice(0, 40).map((x) => ({ date: x.date, text: say(x.text), run: (r.archive || []).some((a) => a.eventId === x.ref) ? x.ref : null })),
    rumor: l.rumor ? { text: say(l.rumor.text), source: l.rumor.source || null, until: l.rumor.until, actions: [{ ...plan(r, "confirmNews"), label: T("Bestätigen", "Confirm") }, { ...plan(r, "correctNews"), label: T("Richtigstellen", "Correct it") }, { ...plan(r, "silence"), label: T("Nichts sagen", "Say nothing") }] } : null,
  };
}

/** the played cups, each with its way through the bracket and the winner's */
function runs(r) {
  return (r.archive || []).slice(0, 30).map((a) => {
    const names = a.result?.names || {}, log = a.result?.log || [];
    // the clubs' own result of the event has the last word about its winner
    const rec = r.circuit?.[a.eventId], open = rec && !Circuit.official(r, rec); // the others still play
    const champ = open ? null : a.result?.official || a.result?.champion || null, key = Object.keys(names).find((k) => names[k] === champ);
    const way = key && champ === a.result?.champion ? log.map((round) => round.find(([x, y]) => x === key || y === key)).filter(Boolean).map(([x, y, w]) => ({ opponent: names[x === key ? y : x] || (x === key ? y : x), won: w === key })) : [];
    return {
      id: a.eventId || null, title: a.title, tier: a.tier, mode: a.mode, kind: a.kind || null, date: a.date, won: Boolean(a.won), stage: say(a.placement), place: a.result?.points?.place || (a.won ? 1 : null), points: a.kind && a.result?.points ? a.result.points.points : null, money: a.money || 0,
      team: a.teamName || null, roster: [a.playerName || r.name, ...(a.roster || []).map((p) => p.name)], rounds: (a.rounds || []).map((x) => snapRound(x, a.mode)),
      shares: (a.distribution || []).map((x) => ({ name: x.name, amount: x.amount })), split: a.shares || null, champion: champ, way,
    };
  });
}

// ------------------------------------------------------------------ all of it

function build(r, state, d, events, live = {}, members = []) {
  Life.init(r);
  const season = Circuit.plan(r).season;
  const tables = [season, season - 1].filter((s) => s > 0).flatMap((s) => Circuit.tables(r, s));
  const now = tables.filter((t) => t.season === season);
  const mine = entries(r, state, members);
  const path = Circuit.path(r, season).map((x) => ({ title: x.title, kind: x.kind, mode: x.mode, split: x.split, index: x.index, own: x.own, tier: x.tier, start: x.start, days: daysBetween(r.day, x.start), done: x.done ? { winner: x.done.winner, me: x.done.points.find((p) => p.key === "user")?.place || null, points: x.done.points.find((p) => p.key === "user")?.points || 0 } : null }));
  // the race on: the Major of this split, after both Majors the World Championship
  const major = now.find((t) => t.kind === "major" && !(t.final && r.day > (r.rlcs?.events || Circuit.plan(r).events).find((x) => x.kind === "major" && x.split === t.split)?.end)) || now.find((t) => t.kind === "worlds" && t.mode === 3);
  return {
    day: r.day, season, live: { ok: Boolean(live.ok), why: live.why || null },
    tryout: tryout(r), cooldowns: r.stackAskCooldowns || {},
    next: next(r, state, d, events, mine, now), today: day(r, mine), mine, team: team(r, state, events), market: market(r), club: club(r, state), offers: offers(r, state, d), deals: deals(r),
    sixSeries: (r.six?.results || []).filter((x) => x.players && !x.players.some((p) => p.isUser)).slice(0, 40).map((x) => ({ id: x.id, date: x.date, rank: x.rank, score: x.score, players: x.players.map((p) => ({ name: p.name, side: p.side, mmr: p.mmr })) })),
    rivals: rivals(r), portfolio: portfolio(r), chronicle: chronicle(r, d), runs: runs(r), tables, path, points: Circuit.POINTS,
    race: major ? { id: major.id, kind: major.kind, split: major.split || null, points: major.me?.points || 0, place: major.me?.regionPlace || null, how: major.me?.how || null, line: major.line, gap: major.gap, left: major.left, final: major.final, sources: major.sources, parts: major.me?.parts || [] } : null,
  };
}

module.exports = { build, next, risk, moments, closeSplit, session, entries };
