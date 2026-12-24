"use strict";

const M = require("./model");

/**
 * Youth academy (manager careers).
 *
 * - The club builds the academy itself (its own price, levels 1-8; the staff's engineer makes it cheaper).
 *   Extra places are bought one by one; facility, places and prospects cost upkeep every week (model.js).
 * - New prospects come on the season's intake days only (2-4, setting): scouts of the staff plugin search
 *   the club's region in the four weeks before an intake day; the found prospects come as a report on that day.
 * - Prospects in the academy are not game players yet: they live in this plugin's career data and grow weekly
 *   (level, youth coach, setting). Signing one makes a real game player with the game's own makePlayer.
 * - Graduates can be loaned out while a loan manager is hired. A loan is a game absence ("on loan at X"):
 *   the player stays registered with the club, cannot be picked, and develops every week (playing time)
 *   and with the host club's results, faster than in the academy.
 *
 * Game parts: league:processDailyEvents (the day), engine:startNextSeason (ageing, loans back),
 * league makePlayer, usedNamesSet, proHandle, nationPool, wageFor, pushInbox, pushLedger, fixtureHomeWon.
 */
module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 2,
    defaults: () => ({ level: 0, extraPlaces: 0, builtOn: null, seed: null, nextId: 1, searches: [], prospects: [], graduates: [], loans: [], history: [], lastWeek: null, seasonStart: null, seasonOf: null }),
    // v2: levels 1-8 and bought places (the old places stay as free extra places)
    migrations: { 2: (d) => M.migrateV1(d) },
  });
  const staff = () => ctx.services.get("staff");

  // ------------------------------------------------------------------ game access (with fallbacks)

  const lg = (name) => ctx.game.get("league", name);
  const fn = (name) => {
    const f = lg(name);
    return typeof f === "function" ? f : null;
  };
  const isManager = (state) => !!state && typeof state === "object" && ctx.game.careerType(state) === "manager";
  function lang() {
    try {
      const i18n = ctx.game.get("main", "I18N");
      const l = i18n && typeof i18n.getLanguage === "function" ? String(i18n.getLanguage() || "") : "";
      return l.startsWith("de") ? "de" : "en";
    } catch (e) {
      return "en";
    }
  }
  const say = (text) => (text && typeof text === "object" ? text[lang()] || text.en : String(text || ""));
  /** "29.01.2026" / "29 Jan 2026" */
  function dayText(iso, l) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return String(iso || "");
    if (l === "de") return `${m[3]}.${m[2]}.${m[1]}`;
    const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
    return `${Number(m[3])} ${mon} ${m[1]}`;
  }
  const L = M.L;
  const fail = (de, en) => ({ ok: false, error: say(L(de, en)) });

  function teamOf(state, id = state.userTeamId) {
    const f = fn("teamById");
    if (f) return f(state, id) || null;
    return (state.teams || []).find((t) => t && t.id === id) || null;
  }
  function playerOf(state, id) {
    const f = fn("playerById");
    if (f) return f(state, id) || null;
    return (state.players || []).find((p) => p && p.id === id) || null;
  }
  function addDays(date, n) {
    const f = fn("addDays");
    if (f) return f(date, n);
    const d = new Date(date + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    const f = fn("daysBetween");
    if (f) return f(a, b);
    return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  }
  const isReal = (state) => {
    const f = fn("realMoney");
    return f ? !!f(state) : state.economy === "real";
  };
  const legacyScale = () => Number(lg("FACILITY_LEGACY_SCALE")) || 35;
  function money(state, real, step) {
    const x = real * (isReal(state) ? 1 : legacyScale()) * ((Number(ctx.settings.get("costs", state)) || 100) / 100);
    const s = isReal(state) ? step : step * 10;
    return Math.max(s, Math.round(x / s) * s);
  }
  function ledger(state, amount, note) {
    const f = fn("pushLedger");
    if (f) return f(state, "facility", amount, note);
    if (!Array.isArray(state.ledger)) state.ledger = [];
    state.ledger.push({ date: state.currentDate, kind: "facility", amount: Math.round(amount), note });
  }
  function mail(state, title, body) {
    if (!ctx.settings.get("mails", state)) return;
    const msg = { type: "news", title: say(title), body: say(body) };
    const f = fn("pushInbox");
    if (f) return f(state, msg);
    if (!Array.isArray(state.inbox)) state.inbox = [];
    state.inbox.push({ id: state.nextId++, date: state.currentDate, unread: true, resolved: false, ...msg });
  }
  function wageRoom(state) {
    const f = fn("wageRoom");
    if (f) return Number(f(state)) || 0;
    const team = teamOf(state);
    const bill = fn("wageBill");
    return (Number(team && team.wageBudget) || 0) - (bill ? Number(bill(state).total) || 0 : 0);
  }
  const rosterMax = () => Number(lg("ROSTER_MAX")) || 7;
  /** is the player out today (injury, loan, ...)? */
  const absentToday = (state, p) => !!(p && p.absence && p.absence.until >= state.currentDate && (!p.absence.since || p.absence.since <= state.currentDate));

  // ------------------------------------------------------------------ career data

  function data(state) {
    const d = store.get(state);
    if (d.seed == null) d.seed = M.hash(`${state.userTeamId}:${state.startDate || ""}:${state.currentDate || ""}`);
    for (const k of ["searches", "prospects", "graduates", "loans", "history"]) if (!Array.isArray(d[k])) d[k] = [];
    d.level = M.clamp(Math.floor(Number(d.level) || 0), 0, M.MAX_LEVEL);
    d.extraPlaces = Math.max(0, Math.floor(Number(d.extraPlaces) || 0));
    return d;
  }
  const nextId = (d) => () => d.nextId++;
  const growth = (state) => M.growthMult(ctx.settings.get("growth", state));
  const discount = (state) => {
    const s = staff();
    return s && typeof s.engineerDiscount === "function" ? Number(s.engineerDiscount(state)) || 0 : 0;
  };
  /** what the next level costs right now (with the engineer), or null at the top */
  function nextPrice(state, d) {
    const base = M.priceOf(d.level);
    if (base == null) return null;
    return money(state, base * (1 - discount(state)), 1000);
  }
  const searchFee = (state) => money(state, M.SEARCH_FEE, 100);
  /** what the next extra place costs right now (with the engineer), or null at the limit */
  function placeCost(state, d) {
    const base = M.placePrice(d.extraPlaces);
    return base == null ? null : money(state, base * (1 - discount(state)), 1000);
  }
  /** the weekly upkeep in the save's money: facility, extra places, prospects in the academy */
  function upkeep(state, d, enrolledCount) {
    const u = M.upkeepOf({ level: d.level, extraPlaces: d.extraPlaces, enrolled: enrolledCount == null ? enrolled(d).length : enrolledCount });
    const m = (x) => (x ? money(state, x, 10) : 0);
    const out = { facility: m(u.facility), places: m(u.places), prospects: m(u.prospects), perProspect: d.level ? m(M.PROSPECT_UPKEEP) : 0, perPlace: d.level ? m(M.PLACE.upkeep) : 0 };
    out.total = out.facility + out.places + out.prospects;
    return out;
  }
  const coachTier = (state) => {
    const c = staff() && staff().youthCoach(state);
    return c ? Number(c.tier) || 0 : 0;
  };

  // ------------------------------------------------------------------ the season's intake days

  /** the season being played: its first and last event day (else the day the season began, plus a normal length) */
  function seasonSpan(state, d) {
    const evs = (Array.isArray(state.events) ? state.events : []).filter((e) => e && typeof e.startDate === "string" && typeof e.endDate === "string");
    const starts = evs.map((e) => e.startDate.slice(0, 10)).sort();
    const ends = evs.map((e) => e.endDate.slice(0, 10)).sort();
    const known = d.seasonStart && (d.seasonOf == null || state.season == null || d.seasonOf === state.season) ? d.seasonStart : null;
    let start = starts[0] || known || state.startDate || state.currentDate || null;
    if (known && start && known < start) start = known;
    return { start, end: ends.length ? ends[ends.length - 1] : null, eventEnds: ends };
  }
  const intakeSetting = (state) => M.intakeCount(ctx.settings.get("intakes", state));
  function intakes(state, d) {
    const s = seasonSpan(state, d);
    return M.intakeDates({ start: s.start, end: s.end, count: intakeSetting(state), eventEnds: s.eventEnds });
  }

  // ------------------------------------------------------------------ building and searching

  function build(state) {
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    const d = data(state);
    const price = nextPrice(state, d);
    if (price == null) return fail("Die Akademie ist schon voll ausgebaut.", "The academy is fully built.");
    const team = teamOf(state);
    if (!team) return fail("Kein Club gefunden.", "No club found.");
    if ((Number(team.budget) || 0) < price) return fail("Zu wenig Budget.", "Not enough budget.");
    team.budget = Math.round((Number(team.budget) || 0) - price);
    d.level += 1;
    if (d.level === 1) d.builtOn = state.currentDate || null;
    ledger(state, -price, say(L(`Nachwuchs-Akademie Stufe ${d.level}`, `Youth academy level ${d.level}`)));
    return { ok: true, level: d.level, price };
  }

  /** one more place for a prospect: dearer with every place, and it costs upkeep every week */
  function addPlace(state) {
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    const d = data(state);
    if (!d.level) return fail("Baue zuerst die Akademie.", "Build the academy first.");
    const price = placeCost(state, d);
    if (price == null) return fail("Mehr Plätze gehen nicht.", "No more places possible.");
    const team = teamOf(state);
    if (!team) return fail("Kein Club gefunden.", "No club found.");
    if ((Number(team.budget) || 0) < price) return fail("Zu wenig Budget.", "Not enough budget.");
    team.budget = Math.round((Number(team.budget) || 0) - price);
    d.extraPlaces += 1;
    ledger(state, -price, say(L("Nachwuchs-Akademie: ein Platz mehr", "Youth academy: one more place")));
    return { ok: true, places: places(d), price };
  }

  function search(state, p) {
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    const d = data(state);
    if (!d.level) return fail("Baue zuerst die Akademie.", "Build the academy first.");
    const s = staff();
    if (!s) return fail("Das Staff-Plugin fehlt.", "The staff plugin is missing.");
    const focus = M.FOCUS[p.focus] ? p.focus : "balanced";
    const scout = s.scouts(state).find((x) => String(x.id) === String(p.scoutId));
    if (!scout) return fail("Diesen Scout gibt es nicht mehr.", "This scout no longer exists.");
    const plan = M.searchPlan(intakes(state, d), state.currentDate);
    if (!plan) return fail("Diese Saison gibt es keine Sichtung mehr. Die nächste ist bald nach dem Saisonstart.", "No intake left this season. The next one is soon after the season starts.");
    if (!plan.open) {
      return fail(
        `Die nächste Sichtung ist am ${dayText(plan.intake, "de")}. Scouts können ab dem ${dayText(plan.opens, "de")} losgeschickt werden.`,
        `The next intake is on ${dayText(plan.intake, "en")}. Scouts can be sent from ${dayText(plan.opens, "en")}.`
      );
    }
    const team = teamOf(state);
    const fee = searchFee(state);
    if (!team || (Number(team.budget) || 0) < fee) return fail("Zu wenig Budget für die Suche.", "Not enough budget for the search.");
    const end = plan.intake;
    const r = s.reserveScout(state, scout.id, "youth-academy", end);
    if (!r || !r.ok) return r || fail("Der Scout ist nicht frei.", "The scout is not free.");
    team.budget = Math.round((Number(team.budget) || 0) - fee);
    ledger(state, -fee, say(L(`Talentsuche: ${scout.name}`, `Talent search: ${scout.name}`)));
    const entry = { id: d.nextId++, scoutId: scout.id, scoutName: scout.name, tier: scout.tier, width: scout.academy, focus, startDate: state.currentDate, endDate: end, days: plan.days };
    d.searches.push(entry);
    return { ok: true, search: entry, fee };
  }

  function cancelSearch(state, p) {
    const d = data(state);
    const i = d.searches.findIndex((x) => String(x.id) === String(p.id));
    if (i < 0) return fail("Diese Suche läuft nicht mehr.", "This search is no longer running.");
    const [entry] = d.searches.splice(i, 1);
    const s = staff();
    if (s) s.releaseScout(state, entry.scoutId);
    return { ok: true };
  }

  function prospectName(state, rand, taken) {
    const pro = fn("proHandle");
    for (let i = 0; i < 30; i++) {
      let name = null;
      try {
        name = pro ? String(pro(rand) || "") : "";
      } catch (e) {
        name = "";
      }
      if (!name) name = ownHandle(rand);
      if (!taken.has(name.toLowerCase())) {
        taken.add(name.toLowerCase());
        return name;
      }
    }
    const name = ownHandle(rand) + (taken.size % 100);
    taken.add(name.toLowerCase());
    return name;
  }
  function takenNames(state, d) {
    const set = new Set();
    for (const p of state.players || []) if (p && p.name) set.add(String(p.name).toLowerCase());
    for (const p of d.prospects) if (p && p.name) set.add(String(p.name).toLowerCase());
    return set;
  }
  function nationFor(state, rand) {
    const pool = fn("nationPool");
    const team = teamOf(state);
    try {
      const list = pool && team ? pool(state, team.region) : null;
      return Array.isArray(list) && list.length ? list[Math.floor(rand() * list.length)] : null;
    } catch (e) {
      return null;
    }
  }

  function finishSearch(state, d, entry) {
    const rand = M.rng(`${d.seed}:search:${entry.id}`);
    const taken = takenNames(state, d);
    const found = M.makeProspects(rand, {
      level: d.level,
      focus: entry.focus,
      scoutTier: entry.tier,
      width: entry.width,
      days: entry.days == null ? M.SEARCH_DAYS : entry.days,
      coachTier: coachTier(state),
      talent: ctx.settings.get("talent", state),
      name: (r) => prospectName(state, r, taken),
      nation: (r) => nationFor(state, r),
      nextId: nextId(d),
    });
    for (const p of found) Object.assign(p, { foundOn: state.currentDate, scoutName: entry.scoutName, focus: entry.focus });
    d.prospects.push(...found);
    const s = staff();
    if (s) s.releaseScout(state, entry.scoutId);
    const names = found.map((p) => p.name).join(", ");
    mail(
      state,
      L(`Talentsuche: ${found.length} ${found.length === 1 ? "Talent" : "Talente"} gefunden`, `Talent search: ${found.length} prospect${found.length === 1 ? "" : "s"} found`),
      L(
        `Sichtungstag: ${entry.scoutName} ist zurück und empfiehlt: ${names}. Du findest den Bericht unter Team → Akademie.`,
        `Intake day: ${entry.scoutName} is back and recommends: ${names}. The report is under Team → Academy.`
      )
    );
    return found;
  }

  // ------------------------------------------------------------------ prospects

  const findProspect = (d, id) => d.prospects.find((x) => String(x.id) === String(id)) || null;
  const places = (d) => M.placesOf(d.level, d.extraPlaces);
  const enrolled = (d) => d.prospects.filter((x) => x.status === "academy");

  function enroll(state, p) {
    const d = data(state);
    const pr = findProspect(d, p.id);
    if (!pr || pr.status !== "report") return fail("Dieses Talent ist nicht mehr da.", "This prospect is gone.");
    if (enrolled(d).length >= places(d)) return fail("Die Akademie ist voll. Kaufe einen Platz dazu oder gib einem Talent einen Vertrag.", "The academy is full. Buy another place or sign a prospect.");
    pr.status = "academy";
    pr.joinedOn = state.currentDate;
    pr.startRating = pr.rating;
    pr.gained = 0;
    pr.week = 0;
    return { ok: true };
  }

  function release(state, p) {
    const d = data(state);
    const i = d.prospects.findIndex((x) => String(x.id) === String(p.id));
    if (i < 0) return fail("Dieses Talent ist nicht mehr da.", "This prospect is gone.");
    d.prospects.splice(i, 1);
    return { ok: true };
  }

  /** what the club would pay the prospect as a pro (the game's own wage formula) */
  function wageOf(state, pr) {
    const f = fn("wageFor");
    if (!f) return null;
    try {
      return Number(f({ name: pr.name, rating: Math.floor(pr.rating), age: pr.age, followers: 0 }, state)) || 0;
    } catch (e) {
      return null;
    }
  }

  function sign(state, p) {
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    const d = data(state);
    const pr = findProspect(d, p.id);
    if (!pr || pr.status !== "academy") return fail("Nur Talente aus der Akademie bekommen einen Vertrag.", "Only academy prospects can be signed.");
    const team = teamOf(state);
    if (!team || !Array.isArray(team.playerIds)) return fail("Kein Club gefunden.", "No club found.");
    if (team.playerIds.length >= rosterMax()) return fail(`Der Kader ist voll (${rosterMax()} Spieler).`, `The squad is full (${rosterMax()} players).`);
    const make = fn("makePlayer");
    const names = fn("usedNamesSet");
    if (!make) return fail("Diese Spielversion kann keine Spieler anlegen.", "This game version cannot create players.");
    const wage = wageOf(state, pr);
    if (wage != null && wage > wageRoom(state)) return fail("Zu wenig Spielraum im Lohnbudget.", "Not enough room in the wage budget.");

    const id = (state.players || []).reduce((max, x) => Math.max(max, Number(x && x.id) || 0), 0) + 1;
    const used = names ? names(state) : new Set((state.players || []).map((x) => x && x.name));
    const rand = M.rng(`${d.seed}:sign:${pr.id}`);
    let name = pr.name;
    if (used.has(name)) name = `${name}${id % 100}`;
    used.add(name);
    const player = make(rand, used, { id, name, teamId: team.id, age: pr.age, rating: Math.floor(pr.rating), nation: pr.nation || null });
    if (!player || typeof player !== "object") return fail("Der Spieler konnte nicht angelegt werden.", "The player could not be created.");
    player.ratingExact = pr.rating;
    player.rating = Math.floor(pr.rating + 1e-9);
    player.potential = Math.max(player.rating, pr.potential);
    player.contractSeasons = 3;
    player.signedDate = state.currentDate;
    const w = fn("wageFor");
    if (w) player.wage = Number(w(player, state)) || player.wage;
    if (!Array.isArray(state.players)) state.players = [];
    state.players.push(player);
    team.playerIds.push(id);

    d.prospects = d.prospects.filter((x) => x !== pr);
    d.graduates.push({ playerId: id, name: player.name, signedOn: state.currentDate, fromRating: pr.startRating == null ? pr.rating : pr.startRating });
    if (d.graduates.length > 40) d.graduates.splice(0, d.graduates.length - 40);
    return { ok: true, playerId: id, name: player.name, wage: player.wage };
  }

  // ------------------------------------------------------------------ loans

  const loanOf = (d, playerId) => d.loans.find((l) => String(l.playerId) === String(playerId)) || null;
  const exact = (p) => (p.ratingExact == null ? Number(p.rating) : Number(p.ratingExact));

  function hostClubs(state, player) {
    const me = teamOf(state);
    const clubs = (state.teams || []).filter((t) => t && !t.national && t.id !== state.userTeamId && Array.isArray(t.playerIds) && t.playerIds.length >= 3);
    const local = clubs.filter((t) => me && t.region === me.region);
    const list = (local.length >= 3 ? local : clubs).map((t) => ({
      id: t.id,
      name: t.name,
      ratings: t.playerIds.map((id) => playerOf(state, id)).filter((x) => x && !x.retired).map((x) => Number(x.rating) || 0),
    }));
    return list.length ? list : [];
  }

  /** this week's offers for a graduate */
  function offers(state, playerId) {
    const d = data(state);
    const p = playerOf(state, playerId);
    if (!p) return [];
    const week = Math.floor(Math.max(0, daysBetween(state.startDate || state.currentDate, state.currentDate)) / 7);
    return M.loanOffers(M.rng(`${d.seed}:offers:${playerId}:${week}`), hostClubs(state, p), Number(p.rating) || 0);
  }

  /** games of a club on the schedule after `from`, up to `to` */
  function hostGames(state, hostId, from, to) {
    let n = 0;
    for (const f of state.fixtures || []) if (f && f.date && (f.homeId === hostId || f.awayId === hostId) && f.date > from && f.date <= to) n++;
    return n;
  }
  /** what a loan should bring: weekly rolls plus the host's scheduled games */
  function loanExpectation(state, hostId, weeks, playtime) {
    const lm = staff() && staff().loanManager(state);
    const games = hostGames(state, hostId, state.currentDate, addDays(state.currentDate, weeks * 7));
    return { games, gain: Math.round(M.expectedLoan({ weeks, games, playtime, lm, mult: growth(state) }) * 100) / 100 };
  }

  function canLoan(state, d, playerId) {
    const lm = staff() && staff().loanManager(state);
    if (!lm) return fail("Stelle einen Leihmanager ein (Team → Staff).", "Hire a loan manager (Team → Staff).");
    if (d.loans.length >= lm.capacity) return fail(`Dein Leihmanager betreut schon ${lm.capacity} ${lm.capacity === 1 ? "Leihe" : "Leihen"}.`, `Your loan manager already handles ${lm.capacity} loan${lm.capacity === 1 ? "" : "s"}.`);
    if (!d.graduates.some((g) => String(g.playerId) === String(playerId))) return fail("Nur Absolventen der Akademie können verliehen werden.", "Only academy graduates can be loaned.");
    const p = playerOf(state, playerId);
    const team = teamOf(state);
    if (!p || p.retired || !team || !team.playerIds.includes(p.id)) return fail("Der Spieler ist nicht mehr in deinem Kader.", "The player is no longer in your squad.");
    if (loanOf(d, p.id)) return fail("Der Spieler ist schon verliehen.", "The player is already on loan.");
    if (absentToday(state, p)) return fail("Der Spieler fällt gerade aus.", "The player is out at the moment.");
    const sc = fn("seasonComplete");
    if (sc && sc(state)) return fail("Die Saison ist vorbei. Leihen gibt es wieder in der neuen Saison.", "The season is over. Loans open again next season.");
    const available = team.playerIds.map((id) => playerOf(state, id)).filter((x) => x && !x.retired && x.id !== p.id && !absentToday(state, x)).length;
    if (available < M.MIN_AVAILABLE) return fail(`Ohne ihn hättest du keine ${M.MIN_AVAILABLE} einsatzbereiten Spieler mehr.`, `Without him you would not have ${M.MIN_AVAILABLE} available players.`);
    return { ok: true, player: p, lm };
  }

  function startLoan(state, p) {
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    const d = data(state);
    const check = canLoan(state, d, p.playerId);
    if (!check.ok) return check;
    const offer = offers(state, p.playerId).find((o) => String(o.hostId) === String(p.hostId) && Number(o.weeks) === Number(p.weeks));
    if (!offer) return fail("Dieses Angebot gilt nicht mehr.", "This offer is no longer valid.");
    const player = check.player;
    const days = offer.weeks * 7;
    const end = addDays(state.currentDate, days);
    player.absence = {
      reason: say(L(`Leihe bei ${offer.hostName}`, `On loan at ${offer.hostName}`)),
      cat: "loan",
      since: state.currentDate,
      until: end,
      days,
    };
    const loan = {
      playerId: player.id,
      name: player.name,
      hostId: offer.hostId,
      hostName: offer.hostName,
      playtime: offer.playtime,
      startDate: state.currentDate,
      endDate: end,
      startRating: exact(player),
      games: 0,
      wins: 0,
      gained: 0,
      seen: [],
    };
    d.loans.push(loan);
    return { ok: true, loan: { ...loan, seen: undefined } };
  }

  function endLoan(state, d, loan, reason) {
    d.loans = d.loans.filter((l) => l !== loan);
    const p = playerOf(state, loan.playerId);
    if (p && p.absence && p.absence.cat === "loan") p.absence = null;
    const end = p ? exact(p) : loan.startRating;
    d.history.unshift({
      name: loan.name,
      hostName: loan.hostName,
      startDate: loan.startDate,
      endDate: state.currentDate,
      games: loan.games,
      wins: loan.wins,
      from: Math.round(loan.startRating * 100) / 100,
      to: Math.round(end * 100) / 100,
      reason,
    });
    if (d.history.length > 12) d.history.length = 12;
    if (reason === "gone") return;
    const why = reason === "recall" ? L("zurückgeholt", "recalled") : reason === "season" ? L("zum Saisonende zurück", "back for the new season") : L("zurück", "back");
    mail(
      state,
      L(`${loan.name} ist ${why.de}`, `${loan.name} is ${why.en}`),
      L(
        `Leihe bei ${loan.hostName}: ${loan.games} Spiele, ${loan.wins} Siege. Rating ${loan.startRating.toFixed(2)} → ${end.toFixed(2)}.`,
        `Loan at ${loan.hostName}: ${loan.games} games, ${loan.wins} wins. Rating ${loan.startRating.toFixed(2)} → ${end.toFixed(2)}.`
      )
    );
  }

  function recall(state, p) {
    const d = data(state);
    const loan = loanOf(d, p.playerId);
    if (!loan) return fail("Der Spieler ist nicht verliehen.", "The player is not on loan.");
    endLoan(state, d, loan, "recall");
    return { ok: true };
  }

  function hostWon(f, hostId) {
    const homeWon = fn("fixtureHomeWon");
    let home;
    if (homeWon) home = !!homeWon(f);
    else {
      const hw = f.homeWins || 0, aw = f.awayWins || 0;
      home = hw || aw ? hw > aw : (f.homeGoals || 0) > (f.awayGoals || 0);
    }
    return f.homeId === hostId ? home : !home;
  }

  /** results of the host club since the last look: each game is a development roll */
  function loanDay(state, d, rand) {
    const lm = staff() && staff().loanManager(state);
    const chance = lm ? lm.chance : 0.15;
    const gain = (lm ? lm.gain : 0.15) * growth(state);
    for (const loan of d.loans.slice()) {
      const p = playerOf(state, loan.playerId);
      if (!p || p.retired || p.teamId !== state.userTeamId) {
        endLoan(state, d, loan, "gone");
        continue;
      }
      const seen = new Set(loan.seen);
      for (const f of state.fixtures || []) {
        if (!f || !f.played || seen.has(f.id) || (f.homeId !== loan.hostId && f.awayId !== loan.hostId)) continue;
        if (!f.date || f.date < loan.startDate || f.date > state.currentDate) continue;
        seen.add(f.id);
        loan.seen.push(f.id);
        const won = hostWon(f, loan.hostId);
        loan.games++;
        if (won) loan.wins++;
        const c = M.loanGameChance(chance, loan.playtime, won);
        if (rand() < c) {
          const now = exact(p);
          const cap = Math.min(99, Math.max(now, Number(p.potential == null ? p.rating : p.potential)));
          const g = Math.max(0, Math.min(gain, cap - now));
          if (g > 0) {
            p.ratingExact = now + g;
            p.rating = Math.floor(p.ratingExact + 1e-9);
            loan.gained += g;
          }
        }
      }
      if (state.currentDate >= loan.endDate) endLoan(state, d, loan, "done");
    }
  }

  // ------------------------------------------------------------------ the day and the week

  function tick(state, rand) {
    if (!isManager(state) || !state.currentDate || !ctx.store.has(state)) return;
    const d = data(state);
    if (!d.level && !d.loans.length && !d.searches.length) return;
    const random = typeof rand === "function" ? rand : Math.random;
    for (const entry of d.searches.slice()) {
      if (entry.endDate > state.currentDate) continue;
      d.searches = d.searches.filter((x) => x !== entry);
      finishSearch(state, d, entry);
    }
    loanDay(state, d, random);
    if (!d.lastWeek) d.lastWeek = state.currentDate;
    for (let n = 0; n < 60 && daysBetween(d.lastWeek, state.currentDate) >= 7; n++) {
      d.lastWeek = addDays(d.lastWeek, 7);
      week(state, d, random);
    }
  }

  function week(state, d, random) {
    const mult = growth(state);
    // on loan: training and playing with the host every week (the host's games roll on top, see loanDay)
    for (const loan of d.loans) {
      const p = playerOf(state, loan.playerId);
      if (!p || p.retired) continue;
      const now = exact(p);
      const cap = Math.min(99, Math.max(now, Number(p.potential == null ? p.rating : p.potential)));
      const box = { rating: now, potential: cap };
      const g = M.loanWeek(box, loan.playtime, mult, random);
      if (g > 0) {
        p.ratingExact = box.rating;
        p.rating = Math.floor(p.ratingExact + 1e-9);
        loan.gained = (Number(loan.gained) || 0) + g;
      }
      loan.weeks = (Number(loan.weeks) || 0) + 1;
    }
    if (!d.level) return;
    const coach = staff() && staff().youthCoach(state);
    for (const pr of enrolled(d)) {
      const g = M.growWeek(pr, d.level, coach ? coach.academy : 0, mult, random);
      pr.lastGain = Math.round(g * 1000) / 1000;
      pr.gained = Math.round(((Number(pr.gained) || 0) + g) * 1000) / 1000;
      pr.week = (Number(pr.week) || 0) + 1;
    }
    payUpkeep(state, d);
  }

  /** the weekly bill: facility, extra places and every prospect in the academy */
  function payUpkeep(state, d) {
    const team = teamOf(state);
    const u = upkeep(state, d);
    if (!team || !u.total) return;
    team.budget = Math.round((Number(team.budget) || 0) - u.total);
    ledger(state, -u.total, say(L(`Nachwuchs-Akademie: Unterhalt (${enrolled(d).length} Talente)`, `Youth academy: upkeep (${enrolled(d).length} prospects)`)));
    d.lastUpkeep = { date: state.currentDate, amount: u.total };
  }

  /** new season: loans end before the game's rollover; afterwards prospects are a year older */
  function newSeason(state) {
    const d = data(state);
    d.seasonStart = state.currentDate || null;
    d.seasonOf = state.season == null ? null : state.season;
    d.prospects = d.prospects.filter((p) => p.status === "academy");
    const leaving = [];
    for (const p of d.prospects) {
      p.age = (Number(p.age) || 15) + 1;
      if (p.age >= M.LEAVE_AGE) leaving.push(p);
    }
    if (leaving.length) {
      d.prospects = d.prospects.filter((p) => !leaving.includes(p));
      const names = leaving.map((p) => p.name).join(", ");
      mail(
        state,
        L("Nachwuchs-Akademie: Abgänge", "Youth academy: departures"),
        L(`Ohne Profivertrag verlassen die Akademie mit ${M.LEAVE_AGE}: ${names}.`, `Without a pro contract these prospects leave at ${M.LEAVE_AGE}: ${names}.`)
      );
    }
  }

  // ------------------------------------------------------------------ hooks

  function hook(kind, id, handler) {
    try {
      if (!ctx.hooks.has(id)) {
        log.warn(`game function not found, part skipped: ${id}`);
        return false;
      }
      ctx.hooks[kind](id, handler);
      return true;
    } catch (e) {
      log.warn(`could not hook ${id}:`, e);
      return false;
    }
  }
  const daily = hook("after", "league:processDailyEvents", (_r, args) => tick(args[0], args[1]));
  ctx.events.on("game:day-advanced", ({ state }) => {
    if (!daily) tick(state);
  });
  hook("around", "engine:startNextSeason", (next, state, ...rest) => {
    if (isManager(state) && ctx.store.has(state)) {
      const d = data(state);
      for (const loan of d.loans.slice()) endLoan(state, d, loan, "season");
    }
    const result = next(state, ...rest);
    if (isManager(state) && ctx.store.has(state) && !state.sacked) newSeason(state);
    return result;
  });

  // ------------------------------------------------------------------ the game window

  function view() {
    const state = ctx.game.state();
    if (!isManager(state)) return { manager: false };
    const d = data(state);
    const s = staff();
    const team = teamOf(state);
    const lv = d.level ? M.LEVELS[d.level - 1] : null;
    const coach = s ? s.youthCoach(state) : null;
    const lm = s ? s.loanManager(state) : null;
    const fee = searchFee(state);
    const searching = new Map(d.searches.map((x) => [String(x.scoutId), x]));
    const scouts = s
      ? s.scouts(state).map((sc) => ({ ...sc, search: searching.get(String(sc.id)) || null }))
      : [];
    const graduates = d.graduates.map((g) => {
      const p = playerOf(state, g.playerId);
      const here = !!(p && !p.retired && team && team.playerIds.includes(p.id));
      const loan = loanOf(d, g.playerId);
      const check = here && !loan ? canLoan(state, d, g.playerId) : null;
      return {
        playerId: g.playerId,
        name: p ? p.name : g.name,
        signedOn: g.signedOn,
        fromRating: g.fromRating,
        here,
        age: p ? p.age : null,
        rating: p ? exact(p) : null,
        potential: p ? p.potential : null,
        wage: p ? p.wage : null,
        contract: p ? p.contractSeasons : null,
        absent: p ? absentToday(state, p) : false,
        loan: loan ? { ...loan, seen: undefined } : null,
        canLoan: check ? check.ok : false,
        loanBlock: check && !check.ok ? check.error : null,
        offers: check && check.ok
          ? offers(state, g.playerId).map((o) => {
              const exp = loanExpectation(state, o.hostId, o.weeks, o.playtime);
              return { ...o, playtimeName: (M.PLAYTIME[o.playtime] || M.PLAYTIME.rotation).name, games: exp.games, expected: exp.gain };
            })
          : [],
      };
    });
    const mult = growth(state);
    const coachBonus = coach ? coach.academy : 0;
    const enrolledNow = enrolled(d).length;
    const u = upkeep(state, d, enrolledNow);
    const dates = intakes(state, d);
    const plan = M.searchPlan(dates, state.currentDate);
    /** expected weekly gain of a prospect, from the scout's estimate (the true potential stays hidden) */
    const expWeek = (p) => {
      const lv = d.level || 1;
      const rating = p.status === "academy" ? Number(p.rating) : (Number(p.ratingLo) + Number(p.ratingHi)) / 2;
      return M.expectedAcademyWeek(lv, coachBonus, mult, (Number(p.estLo) + Number(p.estHi)) / 2 - rating);
    };
    return {
      manager: true,
      date: state.currentDate,
      budget: team ? Number(team.budget) || 0 : 0,
      wageRoom: wageRoom(state),
      squad: team ? team.playerIds.length : 0,
      rosterMax: rosterMax(),
      level: d.level,
      maxLevel: M.MAX_LEVEL,
      builtOn: d.builtOn,
      places: places(d),
      basePlaces: lv ? lv.places : 0,
      extraPlaces: d.extraPlaces,
      placePrice: d.level ? placeCost(state, d) : null,
      /** the first extra place, for the build card */
      placeFrom: money(state, M.placePrice(0) * (1 - discount(state)), 1000),
      prospectUpkeep: money(state, M.PROSPECT_UPKEEP, 10),
      levels: M.LEVELS.map((x, i) => ({
        level: i + 1,
        places: x.places,
        chance: x.chance,
        gain: x.gain,
        upkeep: money(state, x.upkeep, 10),
        cap: M.potentialCap(i + 1, coachTier(state), 3, ctx.settings.get("talent", state)),
      })),
      chance: lv ? M.academyChance(d.level, coachBonus) : null,
      gain: lv ? lv.gain * mult : null,
      /** expected weekly gain of a prospect with room to grow, at this level and the next */
      expectedWeek: lv ? M.expectedAcademyWeek(d.level, coachBonus, mult) : M.expectedAcademyWeek(1, coachBonus, mult),
      expectedNext: d.level < M.MAX_LEVEL ? M.expectedAcademyWeek(d.level + 1, coachBonus, mult) : null,
      /** the best potential a search can find now (with the best scout) */
      potentialCap: M.potentialCap(d.level || 1, coachTier(state), 3, ctx.settings.get("talent", state)),
      upkeep: u,
      upkeepNext: d.level < M.MAX_LEVEL ? money(state, M.LEVELS[d.level].upkeep, 10) : null,
      coach,
      nextPrice: nextPrice(state, d),
      discount: discount(state),
      searchFee: fee,
      searchDays: M.SEARCH_DAYS,
      minSearchDays: M.MIN_SEARCH_DAYS,
      intakes: dates.map((x) => ({ date: x, past: x <= state.currentDate })),
      intakeCount: intakeSetting(state),
      plan,
      focus: Object.entries(M.FOCUS).map(([key, f]) => ({ key, name: f.name })),
      scouts,
      searches: d.searches,
      // the true potential stays hidden; a report also hides the exact rating
      prospects: d.prospects.map((p) => {
        const out = { ...p, potential: undefined, wage: p.status === "academy" ? wageOf(state, p) : null, expectedWeek: Math.round(expWeek(p) * 1000) / 1000 };
        if (p.status !== "academy") out.rating = undefined;
        return out;
      }),
      graduates,
      loans: d.loans.map((l) => ({ ...l, seen: undefined, playtimeName: (M.PLAYTIME[l.playtime] || M.PLAYTIME.rotation).name })),
      loanManager: lm,
      history: d.history,
      leaveAge: M.LEAVE_AGE,
    };
  }

  const guard = (fnc) => (p) => {
    const state = ctx.game.state();
    if (!state) return fail("Keine Karriere geladen.", "No career loaded.");
    if (!isManager(state)) return fail("Nur in der Manager-Karriere.", "Manager careers only.");
    try {
      return fnc(state, p || {});
    } catch (e) {
      log.error("action failed:", e);
      return { ok: false, error: String((e && e.message) || e) };
    }
  };
  ctx.actions.register("view", () => view());
  ctx.actions.register("build", guard(build), { saves: true });
  ctx.actions.register("addPlace", guard(addPlace), { saves: true });
  ctx.actions.register("search", guard(search), { saves: true });
  ctx.actions.register("cancelSearch", guard(cancelSearch), { saves: true });
  ctx.actions.register("enroll", guard(enroll), { saves: true });
  ctx.actions.register("release", guard(release), { saves: true });
  ctx.actions.register("sign", guard(sign), { saves: true });
  ctx.actions.register("loan", guard(startLoan), { saves: true });
  ctx.actions.register("recall", guard(recall), { saves: true });

  return { build, addPlace, search, cancelSearch, enroll, release, sign, startLoan, recall, offers, tick, newSeason, view, data, intakes };
};

const SYL = ["ze", "ka", "ri", "vo", "lu", "mi", "ty", "ro", "ne", "sa", "ki", "do", "va", "ly", "jo", "fe"];
const END = ["x", "n", "z", "r", "s", "k", "", "", "o"];
function ownHandle(rand) {
  const n = 1 + Math.floor(rand() * 2);
  let s = "";
  for (let i = 0; i < n; i++) s += SYL[Math.floor(rand() * SYL.length)];
  s += END[Math.floor(rand() * END.length)];
  return s.charAt(0).toUpperCase() + s.slice(1);
}
