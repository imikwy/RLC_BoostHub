"use strict";

const R = require("./roles");
const REP = require("./reports");

/**
 * Staff (manager careers).
 *
 * Staff members live where the game keeps them: `state.staff` ({ id, role, name, wage } plus our `tier`),
 * so their wages are part of the game's own wage bill and wage budget, and the game's scouts are simply
 * Tier I scouts. Every effect is a hook on the game function that does the job:
 *
 *   scout            engine:startScouting (shorter jobs, free scouts only), league:processScouting (closer estimates)
 *   assistant coach  league/engine:trainingReady + trainingDaysLeft (shorter break), engine:runTraining (bigger gains),
 *                    engine:trainingGain (shown gains), daily auto training with the game's own runTraining
 *   mental coach     league:adjustMorale, league:applyFormLoss (a lost series costs form less often)
 *   playstyle coach  league:applySeriesResult (players of his playstyle who played may improve; styles from the
 *                    game's setup/player-bots.js, the same ones the game shows)
 *   physio           league:startAbsence
 *   media trainer    league/engine:sponsorIncome, league:bumpFollowers, league:mediaRestDays
 *   engineer         league/engine:facilityUpgradeCost (the game's buyFacility and facilityBoard use it)
 *   financial dir.   league:contractInfo (a new negotiation's demand), league:creatorDemand; monthly finance mail
 *   data analyst     monthly report and opponent report by mail (reports.js)
 *   youth coach      weekly development of players up to 21
 *   loan manager     used by the youth academy (service "staff")
 *
 * The daily work runs after the game's own day (league:processDailyEvents), with game:day-advanced as a fallback.
 * Hires, promotions and departures go into the career memory (ctx.career.remember, "staff.hired" / "staff.fired"),
 * like the player's own staff ("player-staff.*").
 */
module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ autoTrain: false, autoFill: true, managed: false, reserved: {}, lastWeek: null, styleFocus: "bruiser", lastMonth: null, previewed: [] }),
  });

  // ------------------------------------------------------------------ game access (with fallbacks)

  const lg = (name) => ctx.game.get("league", name);
  const fn = (name) => {
    const f = lg(name);
    return typeof f === "function" ? f : null;
  };
  const engine = () => {
    const e = ctx.game.get("main", "engine");
    return e && typeof e === "object" ? e : null;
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
  const lang_ = () => lang();
  const fillIn = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m)) : String(s));
  /**
   * a text { de, en } in the game's language through ctx.t (other languages from the language packs). When the
   * game's own I18N says German it stays German, as before (the kernel's language may not be set, as in tests).
   */
  const tr = (o, vars) => {
    if (typeof ctx.t === "function") return ctx.t(o, vars, lang() === "de" ? "de" : undefined);
    return fillIn(o[lang()] || o.en, vars);
  };
  const say = (text, vars) => (text && typeof text === "object" ? tr(text, vars) : String(text || ""));
  /** a role's effect for the window: { de, en } as before, plus the game's language if it is another one */
  const effectText = (role, e) => {
    const o = role.text(e);
    const code = safe("language", () => (lang() === "de" ? "de" : ctx.game.language()));
    if (code && typeof code === "string" && !(code in o) && typeof ctx.t === "function") o[code] = role.text(e, tr);
    return o;
  };
  const safe = (what, run) => {
    try {
      return run();
    } catch (e) {
      log.warn(`${what} failed: ${e && e.message}`);
      return null;
    }
  };

  function teamOf(state) {
    const f = fn("teamById");
    if (f) return f(state, state.userTeamId) || null;
    return (state.teams || []).find((t) => t && t.id === state.userTeamId) || null;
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
  function roundMoney(state, x) {
    const step = isReal(state) ? 50 : 500;
    return Math.max(step, Math.round(x / step) * step);
  }
  function wageRoom(state) {
    const team = teamOf(state);
    if (!team) return 0;
    const f = fn("wageRoom");
    if (f) return f(state);
    const bill = fn("wageBill");
    const total = bill ? Number(bill(state).total) || 0 : 0;
    return (Number(team.wageBudget) || 0) - total;
  }
  function ledger(state, kind, amount, note) {
    const f = fn("pushLedger");
    if (f) return f(state, kind, amount, note);
    if (!Array.isArray(state.ledger)) state.ledger = [];
    state.ledger.push({ date: state.currentDate, kind, amount: Math.round(amount), note });
  }
  function hqTier(state) {
    const f = fn("facilityTier");
    if (f) return Number(f(state)) || 0;
    return Number(state.facility && state.facility.tier) || 0;
  }
  function hqNames() {
    const list = lg("FACILITIES");
    const name = fn("facilityName");
    if (!Array.isArray(list)) return [];
    return list.map((f, i) => {
      try {
        return name ? String(name(f)) : `HQ ${i + 1}`;
      } catch (e) {
        return `HQ ${i + 1}`;
      }
    });
  }

  /** the game's player-bots module (playstyles), loaded through the game's own require */
  let pbCache;
  function playerBots() {
    if (pbCache !== undefined) return pbCache;
    pbCache = null;
    try {
      const req = ctx.game.get("main", "require");
      const m = typeof req === "function" ? req("./setup/player-bots") : null;
      if (m && typeof m.playstyleFor === "function") pbCache = m;
    } catch (e) {
      log.debug("player-bots not found, the playstyle coach has no styles:", e && e.message);
    }
    return pbCache;
  }
  const DEFAULT_STYLES = { bruiser: "Bruiser", relentless: "Relentless", tiki_taka: "Tiki Taka", anticipate: "Anticipate", technical: "Technical", trickster: "Trickster" };
  function styleNames() {
    const pb = playerBots();
    let names = null;
    try {
      const data = pb && typeof pb.load === "function" ? pb.load() : null;
      names = data && data.playstyleNames && typeof data.playstyleNames === "object" ? data.playstyleNames : null;
    } catch (e) {
      names = null;
    }
    return names && Object.keys(names).length ? names : DEFAULT_STYLES;
  }
  /** playstyles count only where the game shows them: not with the classic bot system */
  function stylesOn(state) {
    const f = fn("botSystemOf");
    try {
      const sys = f ? f(state) : null;
      return !(sys && sys.id === "classic");
    } catch (e) {
      return true;
    }
  }
  /** { main, extra: [] } of a player, or null */
  function stylesOf(player) {
    const pb = playerBots();
    if (!pb || !player) return null;
    try {
      const st = pb.playstyleFor(player);
      return st && typeof st === "object" && st.main ? { main: String(st.main), extra: Array.isArray(st.extra) ? st.extra.map(String) : [] } : null;
    } catch (e) {
      return null;
    }
  }
  function money(x) {
    const f = fn("fmtMoney");
    try {
      if (f) return String(f(Math.round(x)));
    } catch (e) {
      /* fall through */
    }
    return "$" + Math.round(x).toLocaleString("en-US");
  }

  // ------------------------------------------------------------------ the staff list

  const setting = (key, state) => ctx.settings.get(key, state);
  const strength = (state) => R.strengthOf(setting("difficulty", state));

  function staffList(state) {
    if (!Array.isArray(state.staff)) state.staff = [];
    return state.staff;
  }
  const members = (state, role) => staffList(state).filter((m) => m && typeof m === "object" && (!role || m.role === role));
  function best(state, role) {
    let top = null;
    for (const m of members(state, role)) if (!top || R.tierOf(m) > R.tierOf(top)) top = m;
    return top;
  }
  /** the effect of the best member of a role, or null */
  function effect(state, role) {
    if (!state || !isManager(state)) return null;
    const m = best(state, role);
    return m ? R.effectOf(role, R.tierOf(m), strength(state)) : null;
  }

  function wageFor(state, roleKey, tier) {
    const role = R.BY_KEY.get(roleKey);
    const scoutWage = fn("scoutWage");
    let base = scoutWage ? Number(scoutWage(state)) : 0;
    if (!(base > 0)) base = isReal(state) ? 300 : 9500;
    const costs = (Number(setting("costs", state)) || 100) / 100;
    return roundMoney(state, base * role.wage * R.TIER_WAGE[tier - 1] * costs);
  }
  function feeFor(state, roleKey, tier) {
    const weeks = R.TIER_FEE_WEEKS[tier - 1];
    return weeks ? roundMoney(state, wageFor(state, roleKey, tier) * weeks) : 0;
  }
  const requiredHq = (state, roleKey, tier) => (setting("hqUnlocks", state) ? R.BY_KEY.get(roleKey).hq[tier - 1] || 0 : 0);

  // ------------------------------------------------------------------ scouts, also for the youth academy

  function reservations(state) {
    const data = store.get(state);
    if (!data.reserved || typeof data.reserved !== "object") data.reserved = {};
    for (const [id, r] of Object.entries(data.reserved)) {
      const alive = r && members(state, "scout").some((m) => String(m.id) === id) && (!r.until || r.until >= state.currentDate);
      if (!alive) delete data.reserved[id];
    }
    return data.reserved;
  }
  function scoutStatus(state) {
    const jobs = (state.scouts && Array.isArray(state.scouts.jobs) ? state.scouts.jobs : []).filter(Boolean);
    const onJob = new Map(jobs.filter((j) => j.scoutId != null).map((j) => [j.scoutId, j]));
    const reserved = reservations(state);
    return members(state, "scout").map((m) => {
      const r = reserved[String(m.id)];
      const job = onJob.get(m.id);
      const watching = job ? playerOf(state, job.playerId) : null;
      return {
        id: m.id,
        name: m.name,
        tier: R.tierOf(m),
        busy: job ? "job" : r ? "reserved" : null,
        by: r ? r.by : null,
        until: job ? job.endDate : r ? r.until : null,
        watching: watching ? watching.name : null,
      };
    });
  }
  function freeScouts(state) {
    const list = scoutStatus(state).filter((s) => !s.busy);
    // jobs without a scout (older saves) take a free scout each
    const jobs = (state.scouts && Array.isArray(state.scouts.jobs) ? state.scouts.jobs : []).filter((j) => j && j.scoutId == null);
    return list.slice(0, Math.max(0, list.length - jobs.length));
  }

  // ------------------------------------------------------------------ hiring and firing

  function hire(state, p) {
    if (!isManager(state)) return { ok: false, error: say(R.L("Staff gibt es nur in der Manager-Karriere.", "Staff is only available in a manager career.")) };
    const role = R.BY_KEY.get(String(p && p.role));
    const tier = R.clampTier(p && p.tier);
    if (!role || !tier) return { ok: false, error: say(R.L("Unbekannte Rolle oder Stufe.", "Unknown role or tier.")) };
    const team = teamOf(state);
    if (!team) return { ok: false, error: say(R.L("Kein Club gefunden.", "No club found.")) };

    const need = requiredHq(state, role.key, tier);
    if (need > hqTier(state)) {
      const name = hqNames()[need - 1] || `HQ ${need}`;
      return { ok: false, error: say(R.L("Stufe {tier} braucht das HQ «{name}».", 'Tier {tier} needs the "{name}" HQ.'), { tier: R.TIER_NAMES[tier - 1], name }) };
    }
    const list = members(state, role.key);
    let target = null;
    if (p.memberId != null) {
      target = list.find((m) => String(m.id) === String(p.memberId)) || null;
      if (!target) return { ok: false, error: say(R.L("Diese Person arbeitet nicht mehr bei dir.", "This person no longer works for you.")) };
    } else if (role.max === 1 && list.length) target = list[0];
    if (target && R.tierOf(target) === tier) return { ok: false, error: say(R.L("Ist schon auf dieser Stufe.", "Already at this tier.")) };
    if (!target && list.length >= role.max) return { ok: false, error: say(R.L("Höchstens {n} pro Rolle.", "At most {n} per role."), { n: role.max }) };

    const wage = wageFor(state, role.key, tier);
    const oldWage = target ? Number(target.wage) || 0 : 0;
    const room = wageRoom(state);
    if (wage - oldWage > 0 && wage - oldWage > room) {
      return { ok: false, error: say(R.L("Zu wenig Spielraum im Lohnbudget.", "Not enough room in the wage budget.")) };
    }
    const fee = !target || tier > R.tierOf(target) ? feeFor(state, role.key, tier) : 0;
    if (fee > (Number(team.budget) || 0)) return { ok: false, error: say(R.L("Zu wenig Budget für das Handgeld.", "Not enough budget for the signing fee.")) };

    let member = target;
    if (member) {
      member.tier = tier;
      member.wage = wage;
    } else {
      const all = staffList(state);
      const id = all.reduce((max, m) => Math.max(max, Number(m && m.id) || 0), 0) + 1;
      const taken = all.map((m) => m && m.name).filter(Boolean);
      // names from the world packs ("World plus") when that plugin runs, else our own pool
      const world = ctx.services.get("world-plus");
      let name = null;
      try {
        name = world && typeof world.staffName === "function" ? world.staffName(taken) : null;
      } catch (e) {
        name = null;
      }
      member = { id, role: role.key, name: name || R.pickName(taken), wage, tier, hiredOn: state.currentDate || null };
      all.push(member);
    }
    if (fee > 0) {
      team.budget = Math.round((Number(team.budget) || 0) - fee);
      ledger(state, "staff", -fee, `${say(role.name)} ${R.TIER_NAMES[tier - 1]}: ${member.name}`);
    }
    const data = store.get(state);
    data.managed = true;
    if (role.key === "assistant_coach" && !target) data.autoTrain = true;
    safe("remember", () =>
      ctx.career.remember({
        type: "staff.hired",
        text: target ? `${member.name} (${role.key}) moved up to tier ${R.TIER_NAMES[tier - 1]} at ${team.name}` : `${team.name} hired ${member.name} as ${role.key}`,
        teams: [team.id],
        data: { role: role.key, tier, wage, fee, promoted: !!target },
      })
    );
    return { ok: true, id: member.id, name: member.name, wage, fee };
  }

  function fire(state, p) {
    if (!isManager(state)) return { ok: false, error: say(R.L("Staff gibt es nur in der Manager-Karriere.", "Staff is only available in a manager career.")) };
    const list = staffList(state);
    const i = list.findIndex((m) => m && String(m.id) === String(p && p.id));
    if (i < 0) return { ok: false, error: say(R.L("Diese Person arbeitet nicht mehr bei dir.", "This person no longer works for you.")) };
    const m = list[i];
    if (m.role === "scout") {
      const s = scoutStatus(state).find((x) => x.id === m.id);
      if (s && s.busy === "job") return { ok: false, error: say(R.L("{name} beobachtet gerade einen Spieler. Ruf ihn zuerst zurück.", "{name} is watching a player. Recall them first."), { name: m.name }) };
      if (s && s.busy === "reserved") return { ok: false, error: say(R.L("{name} sucht gerade Talente für die Akademie.", "{name} is searching talents for the academy."), { name: m.name }) };
    }
    list.splice(i, 1);
    store.get(state).managed = true;
    const team = teamOf(state);
    safe("remember", () =>
      ctx.career.remember({ type: "staff.fired", text: `${m.name} (${m.role}) was let go${team ? ` by ${team.name}` : ""}`, teams: team ? [team.id] : [], data: { role: m.role, tier: R.tierOf(m) } })
    );
    return { ok: true };
  }

  // ------------------------------------------------------------------ daily and weekly work

  function tick(state, rand) {
    if (!isManager(state) || !state.currentDate) return;
    const random = typeof rand === "function" ? rand : Math.random;
    const data = store.get(state);
    reservations(state);
    autoTrain(state, random, data);
    reports(state, data);
    if (!data.lastWeek) {
      data.lastWeek = state.currentDate;
      return;
    }
    for (let n = 0; n < 60 && daysBetween(data.lastWeek, state.currentDate) >= 7; n++) {
      data.lastWeek = addDays(data.lastWeek, 7);
      youthWeek(state, random);
    }
  }

  /** the analyst's and the financial director's mails */
  function reports(state, data) {
    if (setting("reports", state) === false) return;
    const lang = lang_();
    const month = String(state.currentDate).slice(0, 7);
    if (!data.lastMonth) data.lastMonth = month;
    else if (month > data.lastMonth) {
      // the month that just ended (after a long skip only the last one)
      const ended = String(addDays(month + "-01", -1)).slice(0, 7);
      data.lastMonth = month;
      const o = { from: ended + "-01", to: month + "-01", lang, monthName: REP.monthName(ended, lang), t: tr };
      const analyst = effect(state, "data_analyst");
      if (analyst && analyst.monthly) ctx.career.mail(REP.monthlyReport(state, o), state);
      const fd = effect(state, "financial_director");
      if (fd && fd.report) ctx.career.mail(REP.financeReport(state, { ...o, money, wageRoom: wageRoom(state) }), state);
    }
    const analyst = effect(state, "data_analyst");
    if (analyst && analyst.preview) {
      if (!Array.isArray(data.previewed)) data.previewed = [];
      const f = REP.nextSeries(state, state.currentDate, addDays(state.currentDate, 1));
      if (f && !data.previewed.includes(f.id)) {
        data.previewed.push(f.id);
        if (data.previewed.length > 60) data.previewed.splice(0, data.previewed.length - 60);
        const names = styleNames();
        const styleOf = (p) => {
          const st = stylesOn(state) ? stylesOf(p) : null;
          return st ? names[st.main] || st.main : null;
        };
        ctx.career.mail(REP.opponentReport(state, f, { lang, deep: !!analyst.deep, styleOf, t: tr }), state);
      }
    }
  }

  /** the playstyle coach, after a series: the own players who played, of his style, may improve */
  function styleSeries(state, ids, won) {
    const e = effect(state, "playstyle_coach");
    if (!e || !Array.isArray(ids) || !ids.length || !stylesOn(state)) return [];
    const focus = String(store.get(state).styleFocus || "bruiser");
    const rand = ctx.career.rand(`staff:style:${state.currentDate}:${ids.join(",")}:${won ? 1 : 0}`);
    const chance = won ? e.chance : e.chance / 2;
    const grown = [];
    for (const id of ids) {
      const p = playerOf(state, id);
      if (!p || p.retired || p.isUser || p.teamId !== state.userTeamId) continue;
      const st = stylesOf(p);
      if (!st || (st.main !== focus && !st.extra.includes(focus))) continue;
      const now = p.ratingExact == null ? Number(p.rating) : Number(p.ratingExact);
      const ceiling = Math.min(99, Number(p.potential == null ? p.rating : p.potential));
      if (!(ceiling - now > 0) || rand() >= chance) continue;
      p.ratingExact = Math.min(ceiling, now + e.gain);
      p.rating = Math.floor(p.ratingExact + 1e-9);
      grown.push({ name: p.name, gain: p.ratingExact - now });
    }
    if (grown.length && setting("reports", state) !== false) {
      const name = styleNames()[focus] || focus;
      const list = grown.map((g) => `${g.name} +${g.gain.toFixed(2)}`).join(", ");
      ctx.career.mail(
        {
          title: say(R.L("Spielstil-Coach: {name}", "Playstyle coach: {name}"), { name }),
          body: say(R.L("Nach der Serie haben sich verbessert: {list}.", "Improved after the series: {list}."), { list }),
        },
        state
      );
    }
    return grown;
  }

  /** the youth coach: extra development for players up to 21 */
  function youthWeek(state, random) {
    const e = effect(state, "youth_coach");
    const team = teamOf(state);
    if (!e || !team) return 0;
    let grown = 0;
    for (const id of team.playerIds || []) {
      const p = playerOf(state, id);
      if (!p || p.retired || p.isUser || (Number(p.age) || 99) > 21) continue;
      const now = p.ratingExact == null ? Number(p.rating) : Number(p.ratingExact);
      const room = Math.min(99, Number(p.potential == null ? p.rating : p.potential)) - now;
      if (!(room > 0) || random() >= e.chance) continue;
      p.ratingExact = now + Math.min(e.gain, room);
      p.rating = Math.floor(p.ratingExact + 1e-9);
      grown++;
    }
    return grown;
  }

  /** the assistant coach runs the game's own training when it is ready */
  function autoTrain(state, random, data) {
    const e = effect(state, "assistant_coach");
    const eng = engine();
    if (!e || !data.autoTrain || !eng || typeof eng.trainingReady !== "function" || typeof eng.runTraining !== "function") return false;
    if (!eng.trainingReady(state)) return false;
    if (e.autoFill && data.autoFill) fillSlots(state, random);
    const plan = typeof eng.trainingPlan === "function" ? eng.trainingPlan(state) : [];
    if (!plan.some((s) => s && s.pid != null)) return false;
    const r = eng.runTraining(state, random);
    if (!r || !r.ok) log.debug("auto training skipped:", r && r.error);
    return !!(r && r.ok);
  }
  function fillSlots(state, random) {
    const plan = fn("trainingPlan"), ids = fn("trainableIds"), set = fn("setTrainingSlot");
    if (!plan || !ids || !set) return;
    const slots = plan(state);
    const held = fn("trainingHeld") ? fn("trainingHeld")(state) || {} : {};
    const used = new Set(slots.map((s) => s && s.pid).filter((x) => x != null));
    const room = (p) => Number(p.potential == null ? p.rating : p.potential) - Number(p.ratingExact == null ? p.rating : p.ratingExact);
    const pool = ids(state)
      .filter((id) => !used.has(id) && !held[id])
      .map((id) => playerOf(state, id))
      .filter(Boolean)
      .sort((a, b) => room(b) - room(a) || (Number(a.age) || 99) - (Number(b.age) || 99));
    slots.forEach((s, i) => {
      if (s && s.pid == null && pool.length) set(state, i, pool.shift().id, random);
    });
  }

  // ------------------------------------------------------------------ hooks

  /** add a hook if the game has that function; otherwise log it and go on without that effect */
  function hook(kind, id, handler, opts) {
    try {
      if (!ctx.hooks.has(id)) {
        log.warn(`game function not found, effect skipped: ${id}`);
        return false;
      }
      ctx.hooks[kind](id, handler, opts);
      return true;
    } catch (e) {
      log.warn(`could not hook ${id}:`, e);
      return false;
    }
  }

  // the day: after the game's own daily work
  const daily = hook("after", "league:processDailyEvents", (_r, args) => tick(args[0], args[1]));
  ctx.events.on("game:day-advanced", ({ state }) => {
    // fallback (and catch-up): tick only does what is due
    if (!daily) tick(state);
  });

  // scouts: only free scouts start a job, and better scouts are quicker
  hook("around", "engine:startScouting", (next, state, playerId, ...rest) => {
    if (!isManager(state)) return next(state, playerId, ...rest);
    const scouts = members(state, "scout");
    if (!scouts.length) return { ok: false, error: say(R.L("Stelle zuerst einen Scout ein.", "Hire a scout first.")) };
    const free = freeScouts(state);
    if (!free.length) return { ok: false, error: say(R.L("Alle Scouts sind beschäftigt.", "All scouts are busy.")) };
    const before = new Set((state.scouts && state.scouts.jobs) || []);
    const result = next(state, playerId, ...rest);
    if (!result || !result.ok || !state.scouts || !Array.isArray(state.scouts.jobs)) return result;
    const job = state.scouts.jobs.find((j) => j && !before.has(j) && j.playerId === playerId);
    if (!job) return result;
    if (job.scoutId == null || !free.some((s) => s.id === job.scoutId)) job.scoutId = free[0].id;
    const m = scouts.find((s) => s.id === job.scoutId);
    const e = R.effectOf("scout", R.tierOf(m), strength(state));
    if (e && e.speed > 0 && job.startDate && job.endDate) {
      const total = Math.max(1, daysBetween(job.startDate, job.endDate));
      let end = addDays(job.startDate, Math.max(2, Math.ceil(total * (1 - e.speed))));
      if (end <= state.currentDate) end = addDays(state.currentDate, 1);
      job.endDate = end;
      result.days = Math.max(1, daysBetween(state.currentDate, end));
    }
    return result;
  });

  // scouts: the game's scouting screen counts reserved and missing scouts as used and shows who is away
  hook("after", "engine:scoutSlotsUsed", (used, args) => {
    const state = args[0];
    if (!isManager(state) || typeof used !== "number") return;
    const slots = Number(lg("SCOUT_SLOTS")) || 3;
    return Math.max(used, Math.min(slots, slots - freeScouts(state).length));
  });
  hook("after", "engine:scoutRoster", (list, args) => {
    const state = args[0];
    if (!isManager(state) || !Array.isArray(list)) return;
    const reserved = reservations(state);
    return list.map((s) => (s && !s.out && reserved[String(s.id)] ? { ...s, out: true, watching: say(R.L("Talentsuche", "Talent search")) } : s));
  });

  // scouts: a better scout puts the potential closer to the truth
  hook("around", "league:processScouting", (next, state, ...rest) => {
    if (!isManager(state) || !state.scouts || !Array.isArray(state.scouts.jobs)) return next(state, ...rest);
    const due = state.scouts.jobs.filter((j) => j && j.endDate <= state.currentDate && j.teamId == null && j.scoutId != null);
    const tierBy = new Map(due.map((j) => [j.playerId, R.tierOf(members(state, "scout").find((m) => m.id === j.scoutId))]));
    const result = next(state, ...rest);
    const ceiling = fn("reachableCeiling");
    for (const [pid, tier] of tierBy) {
      const e = R.effectOf("scout", tier || 1);
      const rep = state.scouts.reports && state.scouts.reports[pid];
      const p = playerOf(state, pid);
      if (!e || e.spread >= 3 || !rep || !p || !ceiling || rep.date !== state.currentDate) continue;
      const truth = Number(ceiling(p));
      const oldLo = rep.potLo, oldHi = rep.potHi;
      const centre = truth + Math.round(((oldLo + oldHi) / 2 - truth) * (e.spread / 3));
      rep.potLo = clamp(Math.max(p.rating, centre - e.spread), 40, 99);
      rep.potHi = clamp(Math.max(rep.potLo, centre + e.spread), 40, 99);
      // the game's mail about this report shows the range too
      const old = `${oldLo}-${oldHi}`;
      for (const m of (state.inbox || []).slice(-12)) {
        if (m && m.type === "scout_report" && m.date === state.currentDate && typeof m.body === "string" && m.body.split(old).length === 2 && m.body.includes(p.name)) {
          m.body = m.body.replace(old, `${rep.potLo}-${rep.potHi}`);
        }
      }
    }
    return result;
  });

  // assistant coach: shorter break between sessions
  const cooldown = (state) => {
    const e = effect(state, "assistant_coach");
    const base = Number(lg("TRAIN_COOLDOWN_DAYS")) || 7;
    return e && e.cut ? Math.max(1, base - e.cut) : 0;
  };
  const ready = (next, state, ...rest) => {
    const cd = state ? cooldown(state) : 0;
    if (!cd) return next(state, ...rest);
    if (!state.training || !state.training.lastDate) return true;
    return daysBetween(state.training.lastDate, state.currentDate) >= cd;
  };
  const daysLeft = (next, state, ...rest) => {
    const cd = state ? cooldown(state) : 0;
    if (!cd) return next(state, ...rest);
    if (!state.training || !state.training.lastDate) return 0;
    return Math.max(0, cd - daysBetween(state.training.lastDate, state.currentDate));
  };
  // "league:x" is one hook point with the engine's exported copy: inner calls and other game files both see it
  hook("around", "league:trainingReady", ready);
  hook("around", "league:trainingDaysLeft", daysLeft);

  // assistant coach: bigger gains per session
  hook("around", "engine:runTraining", (next, state, ...rest) => {
    const e = effect(state, "assistant_coach");
    const planFn = fn("trainingPlan");
    if (!e || !e.gain || !planFn) return next(state, ...rest);
    const ids = [...new Set(planFn(state).map((s) => s && s.pid).filter((x) => x != null))];
    const exact = (p) => (p.ratingExact == null ? Number(p.rating) : Number(p.ratingExact));
    const before = new Map(ids.map((id) => [id, playerOf(state, id)]).filter(([, p]) => p).map(([id, p]) => [id, exact(p)]));
    const result = next(state, ...rest);
    if (!result || !result.ok) return result;
    for (const [id, was] of before) {
      const p = playerOf(state, id);
      const gained = p ? exact(p) - was : 0;
      if (!(gained > 0)) continue;
      p.ratingExact = Math.min(99, exact(p) + gained * e.gain);
      p.rating = Math.floor(p.ratingExact + 1e-9);
    }
    return result;
  });
  hook("after", "engine:trainingGain", (gains, args) => {
    const e = effect(args[0], "assistant_coach");
    if (!e || !e.gain || !gains || typeof gains !== "object") return;
    const out = {};
    for (const [id, v] of Object.entries(gains)) out[id] = typeof v === "number" ? v * (1 + e.gain) : v;
    return out;
  });

  // mental coach: every morale change of the own players goes through adjustMorale
  hook("around", "league:adjustMorale", (next, player, delta, ...rest) => {
    const state = ctx.game.state();
    if (!state || !player || player.teamId !== state.userTeamId || typeof delta !== "number" || !delta) return next(player, delta, ...rest);
    const e = effect(state, "mental_coach");
    if (!e) return next(player, delta, ...rest);
    return next(player, delta < 0 ? delta * (1 - e.cushion) : delta * (1 + e.boost), ...rest);
  });

  // mental coach: a lost series costs form less often (the game calls applyFormLoss per player after a defeat)
  hook("around", "league:applyFormLoss", (next, state, player, ...rest) => {
    const e = state && player && player.teamId === state.userTeamId ? effect(state, "mental_coach") : null;
    if (e && e.form > 0 && ctx.career.rand(`staff:form:${state.currentDate}:${player.id}`)() < e.form) return undefined;
    return next(state, player, ...rest);
  });

  // playstyle coach: after every series the game settles (played or simulated)
  hook("after", "league:applySeriesResult", (_r, args) => {
    const [state, ids, won] = args;
    if (state && isManager(state)) styleSeries(state, ids, !!won);
  });

  // physio: injuries and illness of the own players are shorter (before the game writes dates and news)
  hook("around", "league:startAbsence", (next, state, rand, player, reason, days, ...rest) => {
    const cat = (reason && reason.cat) || "injury";
    const e = player && state && player.teamId === state.userTeamId && (cat === "injury" || cat === "illness") ? effect(state, "physio") : null;
    const n = Number(days);
    if (!e || !(n > 1)) return next(state, rand, player, reason, days, ...rest);
    return next(state, rand, player, reason, Math.max(1, n - Math.floor(n * e.shorten)), ...rest);
  });

  // media trainer: sponsors (paid by the game's season code, shown in finances) and followers
  {
    hook("after", "league:sponsorIncome", (income, args) => {
      const [state, team] = args;
      const e = team && state && team.id === state.userTeamId ? effect(state, "media_trainer") : null;
      if (!e || typeof income !== "number" || !(income > 0)) return;
      const step = isReal(state) ? 100 : 1000;
      return Math.round((income * (1 + e.sponsor)) / step) * step;
    });
  }
  hook("around", "league:bumpFollowers", (next, state, target, ...rest) => {
    const gained = next(state, target, ...rest);
    const e = state && target && typeof target.rating === "number" && target.teamId === state.userTeamId ? effect(state, "media_trainer") : null;
    if (!e || typeof gained !== "number" || !(gained > 0)) return gained;
    const extra = Math.round(gained * e.followers);
    target.followers = (Number(target.followers) || 0) + extra;
    return gained + extra;
  });

  // media trainer: players are ready for the next media job sooner
  hook("after", "league:mediaRestDays", (days, args) => {
    const e = effect(args[0], "media_trainer");
    if (!e || !e.rest || typeof days !== "number") return;
    return Math.max(1, days - e.rest);
  });

  // financial director: a new negotiation starts from a lower demand (transfers, renewals, free agents)
  hook("around", "league:contractInfo", (next, state, kind, id, ...rest) => {
    const e = state ? effect(state, "financial_director") : null;
    const keyFn = fn("negotiationKey");
    let had = true;
    if (e && keyFn) {
      try {
        const key = keyFn(state, kind, id);
        had = !!(state.negotiations && key != null && state.negotiations[key]);
      } catch (err) {
        had = true;
      }
    }
    const result = next(state, kind, id, ...rest);
    if (!e || had || !result || result.error || !result.neg || typeof result.neg.demand !== "number" || result.neg.staffCut != null) return result;
    const round = fn("roundWage");
    const lower = result.neg.demand * (1 - e.cut);
    result.neg.demand = round ? round(state, lower) : Math.round(lower);
    result.neg.staffCut = e.cut;
    result.demand = result.neg.demand;
    return result;
  });
  // financial director: content creators ask for less too
  hook("after", "league:creatorDemand", (demand, args) => {
    const state = args[0];
    const e = state ? effect(state, "financial_director") : null;
    if (!e || typeof demand !== "number" || !(demand > 0)) return;
    const lower = demand * (1 - e.cut);
    return isReal(state) ? Math.max(50, Math.round(lower / 50) * 50) : Math.max(500, Math.round(lower / 500) * 500);
  });

  // engineer: the headquarters costs less (buyFacility and facilityBoard ask facilityUpgradeCost)
  {
    hook("after", "league:facilityUpgradeCost", (cost, args) => {
      const e = effect(args[0], "engineer");
      if (!e || typeof cost !== "number" || !(cost > 0)) return;
      return Math.round(cost * (1 - e.discount));
    });
  }

  // the game hires three scouts when a manager has no staff at all; not after the player fired them
  // small start: a manager career that gets its first staff from the game keeps one scout, not three
  hook("around", "engine:seedStaff", (next, state, ...rest) => {
    if (isManager(state) && ctx.store.has(state) && store.get(state).managed && setting("keepEmpty", state) && !members(state).length) return undefined;
    const empty = isManager(state) && !members(state).length;
    const out = next(state, ...rest);
    if (empty && setting("smallStart", state)) {
      const scouts = members(state, "scout");
      if (scouts.length > 1) state.staff = staffList(state).filter((m) => m.role !== "scout" || m === scouts[0]);
    }
    return out;
  });

  // ------------------------------------------------------------------ the service for other plugins

  const api = {
    version: 1,
    roles: () => R.ROLES.map((r) => ({ key: r.key, name: r.name, max: r.max })),
    /** best tier (0 = nobody) of a role */
    tier: (state, role) => {
      const m = state && isManager(state) ? best(state, role) : null;
      return m ? R.tierOf(m) : 0;
    },
    effect: (state, role) => effect(state, role),
    members: (state, role) => (state ? members(state, role).map((m) => ({ id: m.id, role: m.role, name: m.name, tier: R.tierOf(m), wage: m.wage })) : []),
    /** scouts with what they are doing: busy = null | "job" | "reserved" */
    scouts: (state) => (state && isManager(state) ? scoutStatus(state).map((s) => ({ ...s, academy: R.effectOf("scout", s.tier).academy })) : []),
    /** keep a scout for something else (the academy) until a date; normal scouting skips him */
    reserveScout(state, scoutId, by, until) {
      if (!isManager(state)) return { ok: false, error: say(R.L("Nur in der Manager-Karriere.", "Manager careers only.")) };
      const s = scoutStatus(state).find((x) => String(x.id) === String(scoutId));
      if (!s) return { ok: false, error: say(R.L("Diesen Scout gibt es nicht mehr.", "This scout no longer exists.")) };
      if (s.busy) return { ok: false, error: say(R.L("{name} ist schon unterwegs.", "{name} is already busy."), { name: s.name }) };
      reservations(state)[String(scoutId)] = { by: String(by || "?"), until: until || null };
      return { ok: true };
    },
    releaseScout(state, scoutId) {
      if (!state) return false;
      const r = reservations(state);
      const had = !!r[String(scoutId)];
      delete r[String(scoutId)];
      return had;
    },
    engineerDiscount: (state) => {
      const e = effect(state, "engineer");
      return e ? e.discount : 0;
    },
    youthCoach: (state) => {
      const e = effect(state, "youth_coach");
      return e ? { tier: api.tier(state, "youth_coach"), academy: e.academy } : null;
    },
    loanManager: (state) => {
      const e = effect(state, "loan_manager");
      return e ? { tier: api.tier(state, "loan_manager"), capacity: e.capacity, chance: e.chance, gain: e.gain } : null;
    },
  };
  ctx.services.provide("staff", api);

  // ------------------------------------------------------------------ the game window

  function view() {
    const state = ctx.game.state();
    if (!isManager(state)) return { manager: false };
    const team = teamOf(state);
    const data = store.get(state);
    const tierNow = hqTier(state);
    const names = hqNames();
    const scouts = scoutStatus(state);
    const s = strength(state);
    const hired = staffList(state).filter((m) => m && typeof m === "object");
    const roles = R.ROLES.map((role) => {
      const list = members(state, role.key);
      return {
        key: role.key,
        name: role.name,
        icon: role.icon,
        summary: role.summary,
        max: role.max,
        hired: list.map((m) => {
          const t = R.tierOf(m);
          const sc = scouts.find((x) => x.id === m.id);
          return { id: m.id, name: m.name, tier: t, wage: Number(m.wage) || 0, effect: effectText(role, R.effectOf(role.key, t, s)), hiredOn: m.hiredOn || null, busy: sc ? sc.busy : null, until: sc ? sc.until : null, watching: sc ? sc.watching : null, by: sc ? sc.by : null };
        }),
        tiers: [1, 2, 3].map((t) => {
          const need = requiredHq(state, role.key, t);
          return {
            tier: t,
            effect: effectText(role, R.effectOf(role.key, t, s)),
            wage: wageFor(state, role.key, t),
            fee: feeFor(state, role.key, t),
            needHq: need,
            needName: need ? names[need - 1] || `HQ ${need}` : null,
            locked: need > tierNow,
          };
        }),
      };
    });
    const known = new Set(R.ROLES.map((r) => r.key));
    return {
      manager: true,
      date: state.currentDate,
      real: isReal(state),
      budget: team ? Number(team.budget) || 0 : 0,
      wageRoom: wageRoom(state),
      staffWages: hired.reduce((sum, m) => sum + (Number(m.wage) || 0), 0),
      hq: { tier: tierNow, name: tierNow ? names[tierNow - 1] || `HQ ${tierNow}` : null },
      autoTrain: !!data.autoTrain,
      autoFill: data.autoFill !== false,
      cooldown: cooldown(state) || Number(lg("TRAIN_COOLDOWN_DAYS")) || 7,
      styles: Object.entries(styleNames()).map(([key, name]) => ({ key, name: String(name) })),
      styleFocus: String(data.styleFocus || "bruiser"),
      stylesOn: !!playerBots() && stylesOn(state),
      styleCount: (() => {
        const focus = String(data.styleFocus || "bruiser");
        return (team ? team.playerIds || [] : []).map((id) => stylesOf(playerOf(state, id))).filter((st) => st && (st.main === focus || st.extra.includes(focus))).length;
      })(),
      roles,
      others: hired.filter((m) => !known.has(m.role)).map((m) => ({ id: m.id, name: m.name, role: String(m.role || "?"), wage: Number(m.wage) || 0 })),
    };
  }

  const guard = (fnc) => (p) => {
    const state = ctx.game.state();
    if (!state) return { ok: false, error: say(R.L("Keine Karriere geladen.", "No career loaded.")) };
    try {
      return fnc(state, p || {});
    } catch (e) {
      log.error("action failed:", e);
      return { ok: false, error: String((e && e.message) || e) };
    }
  };
  ctx.actions.register("view", () => view());
  ctx.actions.register("hire", guard(hire), { saves: true });
  ctx.actions.register("fire", guard(fire), { saves: true });
  ctx.actions.register(
    "autoTrain",
    guard((state, p) => {
      if (!isManager(state)) return { ok: false };
      const data = store.get(state);
      if (p.autoTrain !== undefined) data.autoTrain = !!p.autoTrain;
      if (p.autoFill !== undefined) data.autoFill = !!p.autoFill;
      return { ok: true, autoTrain: data.autoTrain, autoFill: data.autoFill };
    }),
    { saves: true }
  );

  ctx.actions.register(
    "styleFocus",
    guard((state, p) => {
      if (!isManager(state)) return { ok: false };
      const key = String(p.style || "");
      if (!Object.prototype.hasOwnProperty.call(styleNames(), key)) return { ok: false, error: say(R.L("Unbekannter Spielstil.", "Unknown playstyle.")) };
      store.get(state).styleFocus = key;
      return { ok: true, style: key };
    }),
    { saves: true }
  );

  // for tests and other code in this plugin
  return { api, hire, fire, tick, youthWeek, autoTrain, view, wageFor, feeFor, styleSeries };
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
