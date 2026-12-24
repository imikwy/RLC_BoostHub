"use strict";

const M = require("./model");

/**
 * Money & life (main process), player career only.
 *
 *  - Zuhause: rent or buy one of three homes, furnish rooms level by level. The home is a small cushion for the
 *    shared condition (ctx.career.nudge, only below the good level, capped at a few points), the studio grows
 *    followers through the game's own follower growth, the gaming setup adds a tiny share to training gains
 *    (ctx.career.modify("training")). Rent and upkeep weekly.
 *  - Investitionen: savings, an index fund, a stake in an RL startup, investment flats; a seeded weekly random walk
 *    (ctx.career.rand), big moves in the news.
 *  - Wetten: single bets on other clubs' series, odds from the game's team strength, paid out once the series is
 *    played; never on the user's own club. Weekly limit, a pause, streaks touch the head a little.
 *  - Luxus: a car, a watch, trips, donations.
 * Every payment goes through ctx.career.money; the plugin never writes the wallet itself. The Overview's
 * transactions are the whole wallet: this plugin's book plus everything other plugins paid or earned through the
 * core (ctx.career.walletBook: the own staff, YouTube and Twitch, wellbeing bookings, tournaments …).
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({
      lastDay: null, // the day the daily effects ran up to
      week: null, // the Monday of the last weekly step
      seed: "", // the career's own market seed
      mkt: { savings: 100, index: 100, startup: 100, estate: 100, home: 100 },
      hist: { savings: [], index: [], startup: [], estate: [], home: [] }, // weekly price levels, newest last
      pos: {}, // product -> { units, cost }
      home: null, // { id, mode: "own"|"rent", since, paid, rooms: { key: level }, spent, missed }
      lift: { mind: 0, fitness: 0, fatigue: 0 }, // what the home's cushion still adds
      bets: [], // { id, fx, home, away, hn, an, ev, pick, odds, stake, date, fdate, status, payout, settled }
      betSeq: 0,
      streak: 0,
      betWeek: { key: null, staked: 0 },
      betSeason: { season: null, staked: 0, won: 0 },
      pauseUntil: null,
      lux: { car: null, watch: null, had: {}, trips: {}, donated: 0, lastGift: null },
      log: [], // money this plugin moved: { d, k, a, x }
      net: [], // net worth, one sample a week: { d, v }
      alerts: [],
      alertSeq: 0,
    }),
  });

  const league = (/** @type {string} */ name) => {
    const f = ctx.game.get("league", name);
    return typeof f === "function" ? f : null;
  };
  const setting = (/** @type {string} */ key, /** @type {any} */ state) => ctx.settings.get(key, state);
  const lang = () => {
    try {
      return ctx.game.language() === "de" ? "de" : "en";
    } catch (e) {
      return "en";
    }
  };
  // texts in the game's language (ctx.t: other languages by the English text); by hand in tests without ctx.t
  const tx = (/** @type {{ de: string, en: string }} */ o, /** @type {Record<string, any>} */ vars) =>
    typeof ctx.t === "function"
      ? ctx.t(o, vars)
      : String(o[lang()] || o.en).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));
  const money = (/** @type {number} */ n) => {
    const f = league("fmtMoney");
    try {
      if (f) return String(f(n));
    } catch (e) {
      /* plain below */
    }
    return (n < 0 ? "-" : "") + "$" + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  };

  const ours = (/** @type {any} */ state) =>
    !!state && Array.isArray(state.players) && M.isDate(state.currentDate) && ctx.game.runsFor(state) && ctx.career.isPlayer(state);
  const userOf = (/** @type {any} */ state) => ctx.career.player(state);
  const balanceOf = (/** @type {any} */ state) => Number(state.wallet && state.wallet.balance) || 0;

  /** the economy: real prices, or ten times as much in the prospect economy */
  function scaleOf(/** @type {any} */ state) {
    const f = league("realMoney");
    let real;
    try {
      real = f ? !!f(state) : state.economy === "real";
    } catch (e) {
      real = state.economy === "real";
    }
    return real ? M.SCALE.real : M.SCALE.prospect;
  }
  /** the user's monthly salary (the game's own number when it has it) */
  function monthly(/** @type {any} */ state) {
    const f = league("monthlySalary");
    try {
      if (f) return Number(f(state)) || 0;
    } catch (e) {
      /* below */
    }
    const u = userOf(state);
    return u && u.teamId === state.userTeamId ? Math.round(((Number(u.wage) || 0) * 52) / 12 / 100) * 100 : 0;
  }
  const strength = (/** @type {any} */ state) => M.strengthOf(setting("strength", state) || "normal");
  const upkeepOn = (/** @type {any} */ state) => setting("upkeep", state) !== false;
  const eventsOn = (/** @type {any} */ state) => setting("riskEvents", state) !== false;
  const bettingOn = (/** @type {any} */ state) => setting("betting", state) !== false;

  for (const name of ["fmtMoney", "realMoney", "monthlySalary", "teamStrength", "autoLineup", "bumpFollowers"]) {
    if (!league(name)) ctx.log.warn(`league ${name} not found: using a simpler stand-in`);
  }

  // ------------------------------------------------------------------ the plugin's own book

  function addLog(/** @type {any} */ d, /** @type {string} */ date, /** @type {string} */ k, /** @type {number} */ a, /** @type {any} */ x) {
    d.log.unshift({ d: date, k, a, ...(x ? { x } : null) });
    if (d.log.length > 40) d.log.length = 40;
  }
  // What the game itself pays into or takes from the wallet. The game keeps no history of it, so the change of the
  // balance is written down around each of its functions, as close to the function as possible: what another plugin
  // moves around the same moment is in the core's own book already.
  const GAME_MONEY = {
    payday: "salary", // the agent's share is off already
    processPlatformPay: "platform",
    payPrizeShare: "prize",
    payDuelPrize: "prize",
    payClauses: "bonus",
    awardEventMvp: "mvp",
    acceptMediaOffer: "media",
    buyDrill: "drill",
    hireCoach: "coach",
  };
  for (const [name, kind] of Object.entries(GAME_MONEY)) {
    if (!ctx.hooks.has(`league:${name}`)) continue;
    ctx.hooks.around(
      `league:${name}`,
      (next, state, ...rest) => {
        if (!ours(state)) return next(state, ...rest);
        const before = balanceOf(state);
        const result = next(state, ...rest);
        const moved = Math.round(balanceOf(state) - before);
        if (moved) addLog(store.get(state), state.currentDate, kind, moved);
        return result;
      },
      { priority: -1000 }
    );
  }
  /** this plugin's book and the other plugins' money (core wallet book), newest first */
  function walletLog(/** @type {any} */ state, /** @type {any} */ d, /** @type {number} */ n) {
    /** @type {any[]} */
    let ext = [];
    try {
      ext = typeof ctx.career.walletBook === "function" ? ctx.career.walletBook({ not: "lifestyle", limit: n }, state) || [] : [];
    } catch (e) {
      ext = [];
    }
    const mine = d.log.slice(0, n).map((/** @type {any} */ e, /** @type {number} */ i) => ({ e, i }));
    const other = ext.map((x, i) => ({ e: { d: x.d, k: "ext", a: x.a, x: { t: x.note, by: x.by } }, i: i + 0.5 }));
    // newest first; on the same day the order each book has
    return mine
      .concat(other)
      .sort((a, b) => (String(a.e.d) < String(b.e.d) ? 1 : String(a.e.d) > String(b.e.d) ? -1 : a.i - b.i))
      .slice(0, n)
      .map((x) => x.e);
  }
  /** money through the core; logged when it went through. false when the user cannot pay */
  function pay(/** @type {any} */ state, /** @type {any} */ d, /** @type {number} */ amount, /** @type {string} */ k, /** @type {any} */ x) {
    const n = Math.round(Number(amount) || 0);
    if (!n) return true;
    const ok = ctx.career.money(n, `lifestyle: ${k}`, state);
    if (ok) addLog(d, state.currentDate, k, n, x);
    return !!ok;
  }
  function alert(/** @type {any} */ state, /** @type {any} */ d, /** @type {string} */ kind, /** @type {any} */ extra) {
    const a = { id: ++d.alertSeq, kind, date: state.currentDate, ...(extra || {}) };
    d.alerts.push(a);
    if (d.alerts.length > 8) d.alerts.splice(0, d.alerts.length - 8);
    ctx.ui.push("alert", a);
  }

  // ------------------------------------------------------------------ worth

  function investWorth(/** @type {any} */ state, /** @type {any} */ d) {
    const scale = scaleOf(state);
    let sum = 0;
    for (const key of M.PRODUCT_ORDER) sum += M.holdingValue(key, d.pos[key], scale, d.mkt[key]);
    return sum;
  }
  function luxWorth(/** @type {any} */ state, /** @type {any} */ d) {
    const scale = scaleOf(state);
    const car = d.lux.car && /** @type {any} */ (M.CARS)[d.lux.car];
    const watch = d.lux.watch && /** @type {any} */ (M.WATCHES)[d.lux.watch];
    return Math.round((car ? car.price * scale * M.CAR_RESALE : 0) + (watch ? watch.price * scale * M.WATCH_RESALE : 0));
  }
  function worth(/** @type {any} */ state, /** @type {any} */ d) {
    const cash = balanceOf(state);
    const home = M.homeWorth(d.home, scaleOf(state), d.mkt.home);
    const invest = investWorth(state, d);
    const lux = luxWorth(state, d);
    return { cash, home, invest, lux, total: cash + home + invest + lux };
  }
  function sampleNet(/** @type {any} */ state, /** @type {any} */ d, /** @type {string} */ date) {
    const v = worth(state, d).total;
    const last = d.net[d.net.length - 1];
    if (last && last.d === date) last.v = v;
    else if (!last || last.d < date) d.net.push({ d: date, v });
    if (d.net.length > M.HIST) d.net.splice(0, d.net.length - M.HIST);
  }
  /** net worth now against a week ago */
  function weekChange(/** @type {any} */ state, /** @type {any} */ d) {
    const back = M.addDays(state.currentDate, -7);
    const then = d.net.filter((/** @type {any} */ s) => s.d <= back).pop() || d.net[0];
    return then ? worth(state, d).total - then.v : 0;
  }

  // ------------------------------------------------------------------ the first look, the days, the weeks

  function init(/** @type {any} */ state, /** @type {any} */ d) {
    d.lastDay = state.currentDate;
    d.week = M.weekOf(state.currentDate);
    d.seed = `${state.startDate || ""}:${state.userPlayerId}`;
    for (const k of Object.keys(d.hist)) if (!d.hist[k].length) d.hist[k].push(100);
    d.betSeason = { season: state.season, staked: 0, won: 0 };
    sampleNet(state, d, state.currentDate);
    ctx.log.info(`started on ${state.currentDate} (economy x${scaleOf(state)})`);
  }

  /** the home's cushion for the days since the last look */
  function days(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user, /** @type {number} */ n) {
    const k = strength(state);
    const pts = M.homePoints(d.home);
    const scaled = { mind: pts.mind * k, fitness: pts.fitness * k, fatigue: pts.fatigue * k };
    const ch = M.cushion(scaled, ctx.career.peekCondition(user), d.lift, n);
    if (Object.keys(ch).length) ctx.career.nudge(user, ch, n > 1 ? `home (${n} days)` : "home");
    campaign(state, d, user, n);
  }

  /** the days of a running campaign since the last look */
  function campaign(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user, /** @type {number} */ n) {
    const c = d.pr;
    if (!c || !c.left || !user || !M.PR[/** @type {keyof typeof M.PR} */ (c.id)]) return;
    const go = Math.min(n, c.left);
    const add = M.prGain(c.id, user.followers, go);
    user.followers = (Number(user.followers) || 0) + add;
    c.left -= go;
    c.got += add;
    if (c.left) return;
    c.until = state.currentDate;
    ctx.career.mail({ title: tx({ de: "Deine Kampagne ist zu Ende", en: "Your campaign is over" }), body: tx({ de: "Sie hat dir {n} neue Follower gebracht.", en: "It brought you {n} new followers." }, { n: c.got.toLocaleString("en-US") }) }, state);
  }
  function prView(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user, /** @type {number} */ scale) {
    const c = d.pr || null;
    const rest = c && !c.left && c.until ? Math.max(0, M.PR_REST - M.daysBetween(c.until, state.currentDate)) : 0;
    return { on: c && c.left ? { id: c.id, left: c.left, got: c.got } : null, rest, list: Object.keys(M.PR).map((id) => ({ id, days: M.PR[/** @type {keyof typeof M.PR} */ (id)].days, price: M.PR[/** @type {keyof typeof M.PR} */ (id)].price * scale, gain: M.prGain(/** @type {any} */ (id), user && user.followers, M.PR[/** @type {keyof typeof M.PR} */ (id)].days) })) };
  }
  function pr(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const v = prView(state, d, user, scale);
    const x = v.list.find((y) => y.id === String((p && p.id) || ""));
    if (!x || !user) return { ok: false, error: "unknown" };
    if (v.on || v.rest) return { ok: false, error: "cooldown", left: v.on ? v.on.left : v.rest };
    if (!pay(state, d, -x.price, "pr", { i: x.id })) return { ok: false, error: "money", need: x.price };
    d.pr = { id: x.id, left: x.days, got: 0, until: null };
    ctx.career.remember({ type: "money:pr", text: `${user.name} starts a PR campaign`, players: [user.id], data: { id: x.id } });
    save();
    return { ok: true, id: x.id };
  }

  const PRODUCT_NAME = {
    index: { de: "Welt-Index-Fonds", en: "World Index Fund" },
    startup: { de: "Boostpad Labs (RL-Startup)", en: "Boostpad Labs (RL startup)" },
  };

  /** one week: markets, rent income, costs, the studio */
  function week(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user, /** @type {string} */ date, /** @type {boolean} */ recent) {
    const scale = scaleOf(state);
    const events = eventsOn(state);
    const rand = ctx.career.rand(`lifestyle:mkt:${d.seed}:${date}`);
    const { jumps } = M.marketWeek(d.mkt, rand, events);
    for (const k of Object.keys(d.hist)) {
      d.hist[k].push(Math.round(d.mkt[k] * 100) / 100);
      if (d.hist[k].length > M.HIST) d.hist[k].splice(0, d.hist[k].length - M.HIST);
    }
    if (events && recent) {
      for (const j of jumps) {
        const name = tx(/** @type {any} */ (PRODUCT_NAME)[j.key]);
        const pct = Math.round(Math.abs(j.r) * 100);
        ctx.career.news(
          {
            headline: j.up ? tx({ de: "{name} springt um {pct} % nach oben", en: "{name} jumps {pct}%" }, { name, pct }) : tx({ de: "{name} bricht um {pct} % ein", en: "{name} falls {pct}%" }, { name, pct }),
            body: j.up
              ? tx({ de: "Anleger freuen sich: {name} legt in einer Woche {pct} % zu.", en: "Good week for investors: {name} gains {pct}% in a week." }, { name, pct })
              : tx({ de: "Unruhige Woche an den Märkten: {name} verliert {pct} %.", en: "A rough week on the markets: {name} loses {pct}%." }, { name, pct }),
            category: "club",
          },
          state
        );
        const held = d.pos[j.key] && d.pos[j.key].units > 0;
        if (held) alert(state, d, "jump", { key: j.key, r: Math.round(j.r * 1000) / 1000 });
      }
    }
    // rent from investment flats
    const flats = d.pos.estate ? Number(d.pos.estate.units) || 0 : 0;
    if (flats > 0) pay(state, d, M.estateRent(flats, scale, d.mkt.estate), "estate");
    // the home: rent or upkeep
    if (d.home) {
      const w = M.homeWeek(d.home, scale, d.mkt.home, upkeepOn(state));
      const cost = w.rent + w.upkeep;
      if (cost > 0) {
        if (pay(state, d, -cost, d.home.mode === "rent" ? "rent" : "upkeep")) d.home.missed = 0;
        else missed(state, d, user, cost);
      }
    }
    if (d.home && d.lux.car && upkeepOn(state)) {
      const car = /** @type {any} */ (M.CARS)[d.lux.car];
      if (car) pay(state, d, -Math.round(car.price * scale * M.CAR_UPKEEP), "car-upkeep");
    }
    // the studio: the game's own follower growth
    const studio = M.homePoints(d.home).studio * strength(state);
    if (studio > 0 && user) grow(state, user, studio, `lifestyle:studio:${d.seed}:${date}`);
    sampleNet(state, d, date);
  }

  /** followers through the game's own growth (fame, profile reach), or a plain stand-in */
  function grow(/** @type {any} */ state, /** @type {any} */ user, /** @type {number} */ units, /** @type {string} */ key) {
    const bump = league("bumpFollowers");
    const rand = ctx.career.rand(key);
    try {
      if (bump) return Number(bump(state, user, units, rand)) || 0;
    } catch (e) {
      ctx.log.warn("bumpFollowers failed: " + e.message);
    }
    const add = Math.round(units * (18 + (Number(user.followers) || 0) * 0.002));
    user.followers = (Number(user.followers) || 0) + add;
    return add;
  }

  /** a week of home costs the user could not pay: a warning, after four weeks the home is gone */
  function missed(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user, /** @type {number} */ cost) {
    const home = d.home;
    home.missed = (home.missed || 0) + 1;
    if (home.missed === 1) {
      ctx.career.mail(
        {
          title: tx({ de: "Zahlung für dein Zuhause fehlt", en: "Payment for your home missing" }),
          body: tx(
            {
              de: "Diese Woche konnten {cost} für dein Zuhause nicht bezahlt werden. Bleibt das Konto vier Wochen lang zu leer, ist das Zuhause weg. Mehr unter Vermögen › Zuhause.",
              en: "This week {cost} for your home could not be paid. If the account stays too empty for four weeks, the home is gone. More under Wealth › Home.",
            },
            { cost: money(cost) }
          ),
        },
        state
      );
      alert(state, d, "arrears", { cost });
    }
    if (home.missed < 4) return;
    const scale = scaleOf(state);
    const back = Math.round(M.leaveValue(home, scale, d.mkt.home) * 0.9);
    pay(state, d, back, home.mode === "own" ? "forced-sale" : "lease-end");
    d.home = null;
    d.lift = { mind: 0, fitness: 0, fatigue: 0 };
    if (user) {
      ctx.career.nudge(user, { mind: -3 }, "lost the home");
      ctx.career.remember({
        type: "money:house-lost",
        text: `${user.name} loses the ${home.id} (four weeks unpaid)`,
        players: [user.id],
        teams: user.teamId != null ? [user.teamId] : [],
        data: { home: home.id, mode: home.mode, back },
      });
    }
    alert(state, d, "homeLost", { home: home.id, back });
  }

  // ------------------------------------------------------------------ bets

  /** a team's strength: the game's own (its best line-up and match ratings), else the mean of its best three */
  function strengthOfTeam(/** @type {any} */ state, /** @type {any} */ team, /** @type {Map<any, number>} */ cache) {
    if (cache.has(team.id)) return /** @type {number} */ (cache.get(team.id));
    let v = null;
    const ts = league("teamStrength");
    const al = league("autoLineup");
    try {
      if (ts && al) v = Number(ts(state, al(state, team)));
    } catch (e) {
      v = null;
    }
    if (!(v != null && isFinite(v))) {
      const r = (state.players || [])
        .filter((/** @type {any} */ p) => p.teamId === team.id && !p.retired)
        .map((/** @type {any} */ p) => Number(p.rating) || 0)
        .sort((/** @type {number} */ a, /** @type {number} */ b) => b - a)
        .slice(0, 3);
      v = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 60;
    }
    cache.set(team.id, v);
    return v;
  }

  const teamOf = (/** @type {any} */ state, /** @type {any} */ id) => (state.teams || []).find((/** @type {any} */ t) => t.id === id) || null;
  const started = (/** @type {any} */ f) => !!f.played || (Array.isArray(f.games) && f.games.length > 0) || (Number(f.homeWins) || 0) + (Number(f.awayWins) || 0) > 0;

  /** series still open for a bet: not started, today or in the next two weeks, both clubs known */
  function openFixtures(/** @type {any} */ state) {
    const today = state.currentDate;
    const until = M.addDays(today, 14);
    return (state.fixtures || [])
      .filter((/** @type {any} */ f) => f && f.id != null && !started(f) && M.isDate(f.date) && f.date >= today && f.date <= until && teamOf(state, f.homeId) && teamOf(state, f.awayId))
      .sort((/** @type {any} */ a, /** @type {any} */ b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id))
      .slice(0, 60);
  }
  const isOwn = (/** @type {any} */ state, /** @type {any} */ f) => f.homeId === state.userTeamId || f.awayId === state.userTeamId;
  function oddsOf(/** @type {any} */ state, /** @type {any} */ f, /** @type {Map<any, number>} */ cache) {
    const hs = strengthOfTeam(state, teamOf(state, f.homeId), cache);
    const as = strengthOfTeam(state, teamOf(state, f.awayId), cache);
    return { ...M.odds(hs, as, f.bestOf || 3), hs: Math.round(hs * 10) / 10, as: Math.round(as * 10) / 10 };
  }
  const eventName = (/** @type {any} */ state, /** @type {any} */ f) => {
    const ev = (state.events || []).find((/** @type {any} */ e) => e && e.id === f.eventId);
    return ev ? String(ev.name || "") : "";
  };

  function betWindow(/** @type {any} */ state, /** @type {any} */ d) {
    const key = M.weekOf(state.currentDate);
    if (!d.betWeek || d.betWeek.key !== key) d.betWeek = { key, staked: 0 };
    if (!d.betSeason || d.betSeason.season !== state.season) d.betSeason = { season: state.season, staked: 0, won: 0 };
    const limit = M.betLimit(monthly(state), setting("betLimit", state) || "25", scaleOf(state));
    return { limit, used: d.betWeek.staked, left: Math.max(0, limit - d.betWeek.staked) };
  }
  const paused = (/** @type {any} */ state, /** @type {any} */ d) => !!d.pauseUntil && d.pauseUntil > state.currentDate;

  function placeBet(/** @type {any} */ state, /** @type {any} */ p) {
    const d = store.get(state);
    if (!d.lastDay) init(state, d);
    if (!bettingOn(state)) return { ok: false, error: "off" };
    if (paused(state, d)) return { ok: false, error: "paused", until: d.pauseUntil };
    const f = (state.fixtures || []).find((/** @type {any} */ x) => x && x.id === Number(p && p.fixture));
    if (!f) return { ok: false, error: "unknown" };
    if (isOwn(state, f)) return { ok: false, error: "own-team" };
    if (started(f) || !M.isDate(f.date) || f.date < state.currentDate || !teamOf(state, f.homeId) || !teamOf(state, f.awayId)) return { ok: false, error: "closed" };
    const pick = p.pick === "away" ? "away" : p.pick === "home" ? "home" : null;
    if (!pick) return { ok: false, error: "pick" };
    if (d.bets.some((/** @type {any} */ b) => b.fx === f.id && b.status === "open")) return { ok: false, error: "twice" };
    const stake = Math.round(Number(p.stake) || 0);
    const w = betWindow(state, d);
    if (!M.STAKES.map((x) => x * scaleOf(state)).includes(stake)) return { ok: false, error: "stake" };
    if (stake > w.left) return { ok: false, error: "limit", left: w.left };
    const o = oddsOf(state, f, new Map());
    const hn = teamOf(state, f.homeId).name;
    const an = teamOf(state, f.awayId).name;
    if (!pay(state, d, -stake, "bet", { t: `${hn} – ${an}` })) return { ok: false, error: "money" };
    const bet = { id: ++d.betSeq, fx: f.id, home: f.homeId, away: f.awayId, hn, an, ev: eventName(state, f), pick, odds: o[pick], stake, date: state.currentDate, fdate: f.date, status: "open", payout: 0 };
    d.bets.unshift(bet);
    d.betWeek.staked += stake;
    d.betSeason.staked += stake;
    save();
    return { ok: true, bet };
  }

  /** pay out what is decided; each bet once */
  function settle(/** @type {any} */ state, /** @type {any} */ d, /** @type {any} */ user) {
    const scale = scaleOf(state);
    let changed = false;
    for (const b of d.bets) {
      if (b.status !== "open") continue;
      const f = (state.fixtures || []).find((/** @type {any} */ x) => x && x.id === b.fx);
      const gone = !f || f.homeId !== b.home || f.awayId !== b.away;
      if (gone) {
        // the clubs changed: void at once; the series vanished: wait two days past its date
        if (f || M.daysBetween(b.fdate, state.currentDate) > 2) {
          b.status = "void";
          b.settled = state.currentDate;
          b.payout = b.stake;
          pay(state, d, b.stake, "bet-void", { t: `${b.hn} – ${b.an}` });
          changed = true;
        }
        continue;
      }
      if (!f.played) {
        // never played and long gone (a cancelled series): money back
        if (M.daysBetween(b.fdate, state.currentDate) > 7) {
          b.status = "void";
          b.settled = state.currentDate;
          b.payout = b.stake;
          pay(state, d, b.stake, "bet-void", { t: `${b.hn} – ${b.an}` });
          changed = true;
        }
        continue;
      }
      const hw = Number(f.homeWins) || 0;
      const aw = Number(f.awayWins) || 0;
      if (hw === aw) continue;
      const won = (b.pick === "home") === hw > aw;
      b.status = won ? "won" : "lost";
      b.settled = state.currentDate;
      b.score = `${hw}:${aw}`;
      changed = true;
      if (won) {
        b.payout = Math.round(b.stake * b.odds);
        pay(state, d, b.payout, "bet-win", { t: `${b.hn} – ${b.an}` });
        d.betSeason.won += b.payout;
      }
      const mood = M.betMood(d.streak, won, b.payout - b.stake, b.stake, scale);
      d.streak = mood.streak;
      if (user && mood.mind) ctx.career.nudge(user, { mind: mood.mind }, won ? "big betting win" : "betting losing streak");
      if (user && mood.event === "big") {
        ctx.career.remember({
          type: "money:bet-win",
          text: `${user.name} wins ${money(b.payout)} on ${b.pick === "home" ? b.hn : b.an} (${b.hn} – ${b.an})`,
          players: [user.id],
          teams: [b.home, b.away],
          data: { stake: b.stake, odds: b.odds, payout: b.payout },
        });
        alert(state, d, "bigwin", { payout: b.payout, t: `${b.hn} – ${b.an}` });
      }
      if (user && mood.event === "streak") {
        ctx.career.remember({ type: "money:bet-streak", text: `${user.name} loses five bets in a row`, players: [user.id], data: { streak: d.streak } });
        alert(state, d, "streak", { n: -d.streak });
      }
    }
    if (changed) {
      const open = d.bets.filter((/** @type {any} */ b) => b.status === "open");
      const done = d.bets.filter((/** @type {any} */ b) => b.status !== "open").slice(0, 25);
      d.bets = open.concat(done);
    }
  }

  // ------------------------------------------------------------------ one look at the career

  function tick(/** @type {any} */ state, /** @type {boolean} */ full) {
    if (!ours(state)) return;
    const d = store.get(state);
    if (!d.lastDay || !M.isDate(d.lastDay)) {
      init(state, d);
      return;
    }
    const user = userOf(state);
    settle(state, d, user);
    if (!full) return;
    const n = M.daysBetween(d.lastDay, state.currentDate);
    if (n > 0 && user) days(state, d, user, Math.min(60, n));
    if (n > 0) d.lastDay = state.currentDate;
    if (!M.isDate(d.week)) d.week = M.weekOf(state.currentDate);
    let guard = 0;
    while (M.daysBetween(d.week, state.currentDate) >= 7 && guard++ < 60) {
      d.week = M.addDays(d.week, 7);
      week(state, d, user, d.week, M.daysBetween(d.week, state.currentDate) < 14);
    }
    if (M.daysBetween(d.week, state.currentDate) >= 7) d.week = M.weekOf(state.currentDate);
  }

  const guard = (/** @type {string} */ what, /** @type {(p: any) => void} */ fn) => (/** @type {any} */ payload) => {
    try {
      fn(payload);
    } catch (e) {
      ctx.log.error(`${what} failed:`, e);
    }
  };
  ctx.events.on("game:career-loaded", guard("career loaded", ({ state }) => tick(state, true)));
  ctx.events.on("game:day-advanced", guard("day advanced", ({ state }) => tick(state, true)));
  ctx.events.on("game:match-finished", guard("match finished", ({ state, ok }) => ok !== false && tick(state, false)));

  // ------------------------------------------------------------------ the gaming setup: a tiny training share

  ctx.career.modify(
    "training",
    (/** @type {any} */ p, /** @type {number} */ gain, /** @type {any} */ state) => {
      if (!(gain > 0) || !p || !ours(state) || p.id !== state.userPlayerId || !store.has(state)) return gain;
      const d = store.get(state);
      const share = M.homePoints(d.home).training * strength(state);
      return share > 0 ? gain * (1 + share) : gain;
    },
    "gaming setup"
  );

  // ------------------------------------------------------------------ actions

  function current() {
    const state = ctx.game.state();
    if (!ours(state)) throw new Error("no player career loaded");
    const d = store.get(state);
    if (!d.lastDay) init(state, d);
    return { state, d, user: userOf(state), scale: scaleOf(state) };
  }
  function save() {
    try {
      ctx.game.save();
    } catch (e) {
      ctx.log.warn("could not save: " + e.message);
    }
  }
  const HOME_WORD = { flat: "flat", house: "house", villa: "villa" };

  function takeHome(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const id = String((p && p.id) || "");
    const mode = p && p.mode === "rent" ? "rent" : "own";
    if (!M.homeDef(id)) return { ok: false, error: "unknown" };
    const old = d.home;
    if (old && old.id === id && (old.mode === mode || old.mode === "own")) return { ok: false, error: "same" };
    const price = M.homePrice(id, scale, d.mkt.home);
    const rent = M.rentOf(id, scale, d.mkt.home);
    const keep = old && old.id === id; // renting it, now buying it: the rooms stay
    const back = old && !keep ? M.leaveValue(old, scale, d.mkt.home) : 0;
    const need = mode === "own" ? price : rent * M.RENT_RESERVE;
    if (balanceOf(state) + back < need) return { ok: false, error: "money", need, have: balanceOf(state) + back };
    if (back) pay(state, d, back, old.mode === "own" ? "home-sold" : "home-left", { h: old.id });
    if (!pay(state, d, mode === "own" ? -price : -rent, mode === "own" ? "home-bought" : "rent", { h: id })) return { ok: false, error: "money", need };
    d.home = keep ? { ...old, mode, paid: price, missed: 0 } : { id, mode, since: state.currentDate, paid: mode === "own" ? price : 0, rooms: {}, spent: 0, missed: 0 };
    if (!keep) d.lift = { mind: 0, fitness: 0, fatigue: 0 };
    if (user) {
      ctx.career.remember({
        type: "money:house",
        text: `${user.name} ${mode === "own" ? "buys" : "rents"} a ${/** @type {any} */ (HOME_WORD)[id]}`,
        players: [user.id],
        teams: user.teamId != null ? [user.teamId] : [],
        data: { home: id, mode, price: mode === "own" ? price : rent },
      });
      if (id === "villa" && mode === "own") {
        ctx.career.news(
          {
            headline: tx({ de: "{name} kauft eine Villa am See", en: "{name} buys a lakeside villa" }, { name: user.name }),
            body: tx({ de: "Der Profi gönnt sich ein neues Zuhause: eine Villa am See, mit Platz für Studio, Gym und Gaming-Raum.", en: "The pro treats himself to a new home: a lakeside villa with room for a studio, a gym and a gaming room." }),
            category: "club",
            playerId: user.id,
            teamId: user.teamId,
          },
          state
        );
      }
    }
    save();
    return { ok: true, home: d.home, price: mode === "own" ? price : rent, back };
  }

  function leaveHome() {
    const { state, d, user, scale } = current();
    const old = d.home;
    if (!old) return { ok: false, error: "none" };
    const back = M.leaveValue(old, scale, d.mkt.home);
    pay(state, d, back, old.mode === "own" ? "home-sold" : "home-left", { h: old.id });
    d.home = null;
    d.lift = { mind: 0, fitness: 0, fatigue: 0 };
    if (user) {
      ctx.career.remember({
        type: "money:house",
        text: `${user.name} ${old.mode === "own" ? "sells" : "moves out of"} the ${/** @type {any} */ (HOME_WORD)[old.id]}`,
        players: [user.id],
        data: { home: old.id, mode: old.mode, back, sold: old.mode === "own" },
      });
    }
    save();
    return { ok: true, back };
  }

  function upgradeRoom(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const key = String((p && p.room) || "");
    const home = d.home;
    if (!home) return { ok: false, error: "none" };
    const def = M.homeDef(home.id);
    if (!def || !def.rooms.includes(key)) return { ok: false, error: "room" };
    const lv = Number(home.rooms[key]) || 0;
    if (lv >= def.max) return { ok: false, error: "max" };
    const cost = M.roomCost(key, lv, scale);
    if (cost == null) return { ok: false, error: "max" };
    if (!pay(state, d, -cost, "room", { r: key, l: lv + 1 })) return { ok: false, error: "money", need: cost };
    home.rooms[key] = lv + 1;
    home.spent = (Number(home.spent) || 0) + cost;
    if (user && lv + 1 === def.max) {
      ctx.career.remember({ type: "money:home", text: `${user.name} finishes the ${key} room`, players: [user.id], data: { room: key, level: lv + 1, home: home.id } });
    }
    save();
    return { ok: true, room: key, level: lv + 1, cost };
  }

  function invest(/** @type {any} */ p) {
    const { state, d, scale } = current();
    const key = String((p && p.key) || "");
    const def = /** @type {any} */ (M.PRODUCTS)[key];
    if (!def || !M.PRODUCT_ORDER.includes(key)) return { ok: false, error: "unknown" };
    const pos = (d.pos[key] = d.pos[key] || { units: 0, cost: 0 });
    if (key === "estate") {
      const price = Math.round(M.unitPrice(scale, d.mkt.estate) * (1 + def.fee));
      if (!pay(state, d, -price, "invest", { p: key })) return { ok: false, error: "money", need: price };
      pos.units += 1;
      pos.cost += price;
      save();
      return { ok: true, key, amount: price };
    }
    const amount = Math.round(Number(p && p.amount) || 0);
    if (!(amount >= def.min * scale)) return { ok: false, error: "min", min: def.min * scale };
    if (!pay(state, d, -amount, "invest", { p: key })) return { ok: false, error: "money", need: amount };
    pos.units = Math.round((pos.units + (amount * (1 - def.fee)) / d.mkt[key]) * 1e6) / 1e6;
    pos.cost += amount;
    save();
    return { ok: true, key, amount };
  }

  function divest(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const key = String((p && p.key) || "");
    const def = /** @type {any} */ (M.PRODUCTS)[key];
    const pos = d.pos[key];
    if (!def || !pos || !(pos.units > 0)) return { ok: false, error: "none" };
    let share;
    let back;
    if (key === "estate") {
      share = 1 / pos.units;
      back = Math.round(M.unitPrice(scale, d.mkt.estate) * (1 - def.fee));
    } else {
      share = M.clamp(Number(p && p.share) || 1, 0.01, 1);
      back = Math.round(pos.units * share * d.mkt[key]);
    }
    const cost = Math.round(pos.cost * share);
    pay(state, d, back, "divest", { p: key });
    if (key === "estate") pos.units -= 1;
    else pos.units = share >= 1 ? 0 : Math.round(pos.units * (1 - share) * 1e6) / 1e6;
    pos.cost = pos.units > 0 ? pos.cost - cost : 0;
    const gain = back - cost;
    if (user && Math.abs(gain) >= 10000 * scale && Math.abs(gain) >= cost * 0.4) {
      ctx.career.remember({
        type: "money:invest",
        text: `${user.name} ${gain > 0 ? "cashes in" : "takes a loss of"} ${money(Math.abs(gain))} on ${key}`,
        players: [user.id],
        data: { product: key, gain, back },
      });
    }
    if (!(pos.units > 0)) delete d.pos[key];
    save();
    return { ok: true, key, back, gain };
  }

  function buyThing(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const kind = p && p.kind === "watch" ? "watch" : p && p.kind === "car" ? "car" : null;
    const list = kind === "car" ? M.CARS : kind === "watch" ? M.WATCHES : null;
    const id = String((p && p.id) || "");
    const def = list && /** @type {any} */ (list)[id];
    if (!def) return { ok: false, error: "unknown" };
    const old = d.lux[kind];
    if (old === id) return { ok: false, error: "same" };
    const resale = kind === "car" ? M.CAR_RESALE : M.WATCH_RESALE;
    const back = old ? Math.round(/** @type {any} */ (list)[old].price * scale * resale) : 0;
    const price = def.price * scale;
    if (balanceOf(state) + back < price) return { ok: false, error: "money", need: price };
    if (back) pay(state, d, back, `${kind}-sold`, { i: old });
    if (!pay(state, d, -price, kind, { i: id })) return { ok: false, error: "money", need: price };
    d.lux[kind] = id;
    const first = !d.lux.had[id];
    d.lux.had[id] = state.currentDate;
    if (user && first) {
      const mind = M.gated("mind", def.mind * Math.max(0.5, strength(state)), ctx.career.peekCondition(user).mind);
      if (mind > 0) ctx.career.nudge(user, { mind }, kind === "car" ? "new car" : "new watch");
      if (def.fans) ctx.career.relate("fans", user.id, def.fans, kind === "car" ? "new car" : "new watch");
      if (def.followers) grow(state, user, def.followers, `lifestyle:${kind}:${d.seed}:${state.currentDate}`);
      ctx.career.remember({ type: `money:${kind}`, text: `${user.name} buys a ${kind === "car" ? id + " car" : id + " watch"}`, players: [user.id], data: { id, price } });
    }
    save();
    return { ok: true, kind, id, price, back };
  }

  function sellThing(/** @type {any} */ p) {
    const { state, d, scale } = current();
    const kind = p && p.kind === "watch" ? "watch" : p && p.kind === "car" ? "car" : null;
    if (!kind || !d.lux[kind]) return { ok: false, error: "none" };
    const list = kind === "car" ? M.CARS : M.WATCHES;
    const back = Math.round(/** @type {any} */ (list)[d.lux[kind]].price * scale * (kind === "car" ? M.CAR_RESALE : M.WATCH_RESALE));
    pay(state, d, back, `${kind}-sold`, { i: d.lux[kind] });
    d.lux[kind] = null;
    save();
    return { ok: true, back };
  }

  const matchBetween = (/** @type {any} */ state, /** @type {string} */ from, /** @type {string} */ to) =>
    (state.fixtures || []).some((/** @type {any} */ f) => f && !f.played && isOwn(state, f) && f.date >= from && f.date <= to);

  function tripView(/** @type {any} */ state, /** @type {any} */ d, /** @type {number} */ scale) {
    return Object.keys(M.TRIPS).map((id) => {
      const t = /** @type {any} */ (M.TRIPS)[id];
      const last = d.lux.trips[id];
      const left = last ? Math.max(0, t.cooldown - M.daysBetween(last, state.currentDate)) : 0;
      return { id, price: t.price * scale, days: t.days, cooldown: t.cooldown, left, match: matchBetween(state, state.currentDate, M.addDays(state.currentDate, t.days - 1)), fatigue: t.fatigue, mind: t.mind, fitness: t.fitness };
    });
  }

  function trip(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const v = tripView(state, d, scale).find((x) => x.id === String((p && p.id) || ""));
    if (!v || !user) return { ok: false, error: "unknown" };
    if (v.left > 0) return { ok: false, error: "cooldown", left: v.left };
    if (v.match) return { ok: false, error: "match" };
    if (!pay(state, d, -v.price, "trip", { i: v.id })) return { ok: false, error: "money", need: v.price };
    d.lux.trips[v.id] = state.currentDate;
    const c = ctx.career.peekCondition(user);
    const ch = { fatigue: v.fatigue, mind: M.gated("mind", v.mind, c.mind), fitness: M.gated("fitness", v.fitness, c.fitness) };
    ctx.career.nudge(user, ch, "trip");
    ctx.career.remember({ type: "money:trip", text: `${user.name} goes on a ${v.id} trip`, players: [user.id], data: { id: v.id, days: v.days } });
    save();
    return { ok: true, id: v.id, change: ch };
  }

  function donate(/** @type {any} */ p) {
    const { state, d, user, scale } = current();
    const def = M.DONATIONS[Number(p && p.index)];
    if (!def || !user) return { ok: false, error: "unknown" };
    const amount = def.amount * scale;
    if (!pay(state, d, -amount, "donation")) return { ok: false, error: "money", need: amount };
    d.lux.donated = (d.lux.donated || 0) + amount;
    const fresh = !d.lux.lastGift || M.daysBetween(d.lux.lastGift, state.currentDate) >= M.DONATION_COOLDOWN;
    if (fresh) {
      d.lux.lastGift = state.currentDate;
      ctx.career.relate("fans", user.id, def.fans, "charity donation");
      const mind = M.gated("mind", def.mind, ctx.career.peekCondition(user).mind);
      if (mind > 0) ctx.career.nudge(user, { mind }, "charity donation");
    }
    ctx.career.remember({ type: "money:charity", text: `${user.name} donates ${money(amount)} to charity`, players: [user.id], data: { amount, effect: fresh } });
    if (amount >= 25000 * scale) {
      ctx.career.news(
        {
          headline: tx({ de: "{name} spendet {money} für den Nachwuchs", en: "{name} donates {money} to grassroots esports" }, { name: user.name, money: money(amount) }),
          body: tx({ de: "Das Geld geht an Schulen und Vereine, die Jugendlichen den Einstieg ins Esports ermöglichen.", en: "The money goes to schools and clubs that help young players get into esports." }),
          category: "club",
          playerId: user.id,
          teamId: user.teamId,
        },
        state
      );
    }
    save();
    return { ok: true, amount, effect: fresh };
  }

  function pause(/** @type {any} */ p) {
    const { state, d } = current();
    const n = Number(p && p.days) === 30 ? 30 : 7;
    const until = M.addDays(state.currentDate, n);
    if (!d.pauseUntil || d.pauseUntil < until) d.pauseUntil = until;
    save();
    return { ok: true, until: d.pauseUntil };
  }

  // ------------------------------------------------------------------ for the window

  function compact(/** @type {any} */ state) {
    const d = store.get(state);
    const w = worth(state, d);
    const salary = monthly(state);
    return {
      balance: w.cash,
      net: w.total,
      change: weekChange(state, d),
      home: d.home ? { id: d.home.id, mode: d.home.mode } : null,
      salary: salary ? { date: M.nextMonth(state.currentDate), amount: salary } : null,
      betting: bettingOn(state),
      open: d.bets.filter((/** @type {any} */ b) => b.status === "open").length,
    };
  }

  ctx.events.on("game:snapshot", ({ state, core }) => {
    try {
      if (!core || !core.plugins || !ours(state) || !store.has(state)) return;
      core.plugins[ctx.id] = compact(state);
    } catch (e) {
      ctx.log.warn("snapshot view failed: " + e.message);
    }
  });

  function view() {
    const { state, d, user, scale } = current();
    tick(state, false);
    const today = state.currentDate;
    const w = worth(state, d);
    const balance = w.cash;
    const k = strength(state);
    const pts = M.homePoints(d.home);
    const cost = M.homeWeek(d.home, scale, d.mkt.home, upkeepOn(state));
    const home = d.home
      ? {
          id: d.home.id,
          mode: d.home.mode,
          since: d.home.since,
          value: d.home.mode === "own" ? M.homePrice(d.home.id, scale, d.mkt.home) : 0,
          paid: d.home.paid || 0,
          leave: M.leaveValue(d.home, scale, d.mkt.home),
          rent: cost.rent,
          upkeep: cost.upkeep,
          missed: d.home.missed || 0,
          rooms: M.homeDef(d.home.id).rooms.map((key) => {
            const lv = Number(d.home.rooms[key]) || 0;
            const max = M.homeDef(d.home.id).max;
            return { key, level: lv, max, cost: lv < max ? M.roomCost(key, lv, scale) : null };
          }),
          points: { mind: M.r2(pts.mind * k), fitness: M.r2(pts.fitness * k), fatigue: M.r2(pts.fatigue * k), training: M.r2(pts.training * k), studio: M.r2(pts.studio * k) },
          lift: { mind: d.lift.mind, fitness: d.lift.fitness, fatigue: d.lift.fatigue },
        }
      : null;
    const homes = M.HOME_ORDER.map((id) => {
      const def = M.homeDef(id);
      const price = M.homePrice(id, scale, d.mkt.home);
      const rent = M.rentOf(id, scale, d.mkt.home);
      const back = d.home && d.home.id !== id ? M.leaveValue(d.home, scale, d.mkt.home) : 0;
      return { id, price, rent, upkeep: upkeepOn(state) ? Math.round(price * M.UPKEEP_RATE) : 0, rooms: def.rooms, max: def.max, comfort: M.r2(def.comfort * k), canBuy: balance + back >= price, canRent: balance + back >= rent * M.RENT_RESERVE, current: !!d.home && d.home.id === id };
    });
    const products = M.PRODUCT_ORDER.map((key) => {
      const def = /** @type {any} */ (M.PRODUCTS)[key];
      const pos = d.pos[key] || null;
      const hist = d.hist[key] || [];
      const value = M.holdingValue(key, pos, scale, d.mkt[key]);
      const prev = hist.length > 1 ? hist[hist.length - 2] : hist[0] || 100;
      const first = hist[0] || 100;
      return {
        key,
        risk: def.risk,
        px: d.mkt[key],
        hist,
        week: prev ? d.mkt[key] / prev - 1 : 0,
        year: first ? d.mkt[key] / first - 1 : 0,
        held: pos ? { units: pos.units, cost: Math.round(pos.cost), value, gain: value - Math.round(pos.cost) } : null,
        fee: def.fee,
        min: (def.min || 0) * scale,
        unit: key === "estate" ? M.unitPrice(scale, d.mkt.estate) : null,
        unitBuy: key === "estate" ? Math.round(M.unitPrice(scale, d.mkt.estate) * (1 + def.fee)) : null,
        unitSell: key === "estate" ? Math.round(M.unitPrice(scale, d.mkt.estate) * (1 - def.fee)) : null,
        rent: key === "estate" ? M.estateRent(1, scale, d.mkt.estate) : null,
        options: key === "estate" ? [] : M.buyOptions(balance, scale, def.min || 0),
      };
    });
    const win = betWindow(state, d);
    const cache = new Map();
    const fixtures = bettingOn(state)
      ? openFixtures(state).map((f) => {
          const own = isOwn(state, f);
          const o = own ? null : oddsOf(state, f, cache);
          const mine = d.bets.find((/** @type {any} */ b) => b.fx === f.id && b.status === "open");
          return {
            id: f.id,
            date: f.date,
            bestOf: f.bestOf || 3,
            stage: f.stage || "",
            ev: eventName(state, f),
            home: { id: f.homeId, name: teamOf(state, f.homeId).name, abbrev: teamOf(state, f.homeId).abbrev || "" },
            away: { id: f.awayId, name: teamOf(state, f.awayId).name, abbrev: teamOf(state, f.awayId).abbrev || "" },
            own,
            odds: o ? { home: o.home, away: o.away } : null,
            mine: mine ? { pick: mine.pick, stake: mine.stake, odds: mine.odds } : null,
          };
        })
      : [];
    const salary = monthly(state);
    const flats = d.pos.estate ? Number(d.pos.estate.units) || 0 : 0;
    const carDef = d.lux.car ? /** @type {any} */ (M.CARS)[d.lux.car] : null;
    const weekly = (flats ? M.estateRent(flats, scale, d.mkt.estate) : 0) - cost.rent - cost.upkeep - (carDef && upkeepOn(state) ? Math.round(carDef.price * scale * M.CAR_UPKEEP) : 0);
    return {
      player: true,
      today,
      scale,
      name: user ? user.name : "",
      worth: w,
      change: weekChange(state, d),
      net: d.net.slice(),
      next: { salary: salary ? { date: M.nextMonth(today), amount: salary } : null, week: { date: M.addDays(d.week, 7), amount: weekly } },
      home,
      homes,
      // what one room level gives (with the strength setting): cushion points, training share, studio units
      roomFx: Object.fromEntries(
        M.ROOM_ORDER.map((key) => {
          const r = /** @type {any} */ (M.ROOMS)[key];
          return [key, { mind: M.r2((r.mind || 0) * k), fitness: M.r2((r.fitness || 0) * k), fatigue: M.r2((r.fatigue || 0) * k), training: M.r2((r.training || 0) * k), studio: M.r2((r.studio || 0) * k) }];
        })
      ),
      cap: M.CAP,
      good: M.GOOD,
      products,
      bets: {
        on: bettingOn(state),
        paused: paused(state, d) ? d.pauseUntil : null,
        ...win,
        stakes: M.stakeOptions(balance, win.left, scale),
        fixtures,
        open: d.bets.filter((/** @type {any} */ b) => b.status === "open"),
        done: d.bets.filter((/** @type {any} */ b) => b.status !== "open").slice(0, 15),
        season: { staked: d.betSeason.staked, won: d.betSeason.won },
        streak: d.streak,
      },
      lux: {
        car: d.lux.car,
        watch: d.lux.watch,
        had: Object.keys(d.lux.had),
        cars: Object.keys(M.CARS).map((id) => ({ id, price: /** @type {any} */ (M.CARS)[id].price * scale, resale: Math.round(/** @type {any} */ (M.CARS)[id].price * scale * M.CAR_RESALE), upkeep: Math.round(/** @type {any} */ (M.CARS)[id].price * scale * M.CAR_UPKEEP) })),
        watches: Object.keys(M.WATCHES).map((id) => ({ id, price: /** @type {any} */ (M.WATCHES)[id].price * scale, resale: Math.round(/** @type {any} */ (M.WATCHES)[id].price * scale * M.WATCH_RESALE) })),
        trips: tripView(state, d, scale),
        pr: prView(state, d, current().user, scale),
        donations: M.DONATIONS.map((x, i) => ({ index: i, amount: x.amount * scale, fans: x.fans })),
        donated: d.lux.donated || 0,
        giftLeft: d.lux.lastGift ? Math.max(0, M.DONATION_COOLDOWN - M.daysBetween(d.lux.lastGift, today)) : 0,
      },
      log: walletLog(state, d, 25),
      settings: { strength: setting("strength", state) || "normal", upkeep: upkeepOn(state), events: eventsOn(state) },
    };
  }

  const act = (/** @type {string} */ name, /** @type {(p: any) => any} */ fn) =>
    ctx.actions.register(name, (/** @type {any} */ p) => {
      try {
        return fn(p);
      } catch (e) {
        ctx.log.error(`${name} failed:`, e);
        return { ok: false, error: "failed", message: e.message };
      }
    });
  ctx.actions.register("view", () => view());
  act("home.take", takeHome);
  act("home.leave", leaveHome);
  act("room.up", upgradeRoom);
  act("invest.buy", invest);
  act("invest.sell", divest);
  act("bet", (p) => placeBet(current().state, p));
  act("bet.pause", pause);
  act("lux.buy", buyThing);
  act("lux.sell", sellThing);
  act("trip", trip);
  act("pr", pr);
  act("donate", donate);

  ctx.actions.register("alerts", () => {
    const state = ctx.game.state();
    if (!ours(state) || !store.has(state)) return [];
    return store.get(state).alerts.filter((/** @type {any} */ a) => !a.seen);
  });
  ctx.actions.register("seen", (/** @type {any} */ p) => {
    const state = ctx.game.state();
    if (!ours(state) || !store.has(state)) return false;
    const ids = p && Array.isArray(p.ids) ? p.ids : null;
    for (const a of store.get(state).alerts) if (!ids || ids.includes(a.id)) a.seen = true;
    return true;
  });

  // for tests
  return { tick, view };
};
