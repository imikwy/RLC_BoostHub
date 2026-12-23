"use strict";

/**
 * Money & life: the numbers and rules, without the game or the core (main.js wires them up).
 *
 * Prices are in the game's "real" economy (a starting pro earns about $1'300 a week, a top pro $7'000 to $10'000).
 * The "prospect" economy pays roughly ten times as much, so every price is multiplied by `scaleOf(state)`.
 */

// ------------------------------------------------------------------ dates (YYYY-MM-DD, as the game keeps them)

const DAY = 86400000;
const toMs = (/** @type {string} */ d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const isDate = (/** @type {any} */ d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d);
const addDays = (/** @type {string} */ d, /** @type {number} */ n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (/** @type {string} */ a, /** @type {string} */ b) => Math.round((toMs(b) - toMs(a)) / DAY);
/** the Monday of a date's week */
const weekOf = (/** @type {string} */ d) => addDays(d, -((new Date(toMs(d)).getUTCDay() + 6) % 7));
/** the first day of the next month */
const nextMonth = (/** @type {string} */ d) => {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
};

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.max(lo, Math.min(hi, v));
const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
const num = (/** @type {any} */ v) => typeof v === "number" && isFinite(v);

/** prospect economy pays about ten times the real one */
const SCALE = { real: 1, prospect: 10 };

// ------------------------------------------------------------------ homes

/**
 * Three homes. price in real dollars; rooms the home has space for; max room level; comfort = mind points the home
 * itself adds to the cushion (see `cushion`).
 */
const HOMES = {
  flat: { price: 45000, rooms: ["setup", "sleep", "lounge"], max: 2, comfort: 0 },
  house: { price: 180000, rooms: ["setup", "gym", "sleep", "studio", "lounge"], max: 3, comfort: 0.5 },
  villa: { price: 650000, rooms: ["setup", "gym", "sleep", "studio", "lounge"], max: 4, comfort: 1 },
};
const HOME_ORDER = ["flat", "house", "villa"];

/** rent per week as a share of the price; upkeep of an owned home per week as a share of its value */
const RENT_RATE = 0.005;
const UPKEEP_RATE = 0.001;
/** rooms cost this share of what was spent on them per week (power, repairs) */
const ROOM_UPKEEP = 0.002;
/** selling a home costs this share; furniture and rooms sell for this share of what they cost */
const SELL_FEE = 0.03;
const ROOM_RESALE = 0.4;
/** renting needs this many weeks of rent in the bank */
const RENT_RESERVE = 4;

/**
 * Rooms: cost of each level (real dollars) and what one level gives.
 *  mind / fitness / fatigue: points of the cushion (at most this much, and only when you are below your good level)
 *  training: share added to training gains (tiny)
 *  studio: units of the game's own follower growth per week
 */
const ROOMS = {
  setup: { cost: [2000, 6000, 15000, 40000], training: 0.01 },
  gym: { cost: [3000, 9000, 22000, 60000], fitness: 0.75 },
  sleep: { cost: [1500, 5000, 12000, 30000], fatigue: 0.75 },
  studio: { cost: [4000, 12000, 30000, 80000], studio: 0.6 },
  lounge: { cost: [1000, 4000, 10000, 25000], mind: 0.5 },
};
const ROOM_ORDER = ["setup", "gym", "sleep", "studio", "lounge"];

/** the cushion never gives more than this, whatever the home */
const CAP = { mind: 3.5, fitness: 3, fatigue: 3 };
/** "your good level": above it the home does nothing; the cushion applies fully at `FULL` points below it */
const GOOD = { mind: 85, fitness: 85 };
const FATIGUE_FROM = 25; // fatigue below this: nothing to help with
const FULL = 25;
const FATIGUE_FULL = 40;
/** the cushion fades by this share a day (like the wellbeing drift), and fills by this share of the points a day */
const FADE = 0.06;
const FILL = 0.3;

const STRENGTH = { off: 0, low: 0.5, normal: 1, high: 1.25 };
const strengthOf = (/** @type {any} */ s) => (s in STRENGTH ? STRENGTH[/** @type {keyof typeof STRENGTH} */ (s)] : 1);

const homeDef = (/** @type {any} */ id) => HOMES[/** @type {keyof typeof HOMES} */ (id)] || null;

/** what a home with its rooms gives: cushion points, training share, studio units (before the strength setting) */
function homePoints(/** @type {any} */ home) {
  const out = { mind: 0, fitness: 0, fatigue: 0, training: 0, studio: 0 };
  const def = home && homeDef(home.id);
  if (!def) return out;
  out.mind += def.comfort;
  for (const key of def.rooms) {
    const lv = clamp(Number((home.rooms || {})[key]) || 0, 0, def.max);
    const r = ROOMS[/** @type {keyof typeof ROOMS} */ (key)];
    for (const k of /** @type {const} */ (["mind", "fitness", "fatigue", "training", "studio"])) if (/** @type {any} */ (r)[k]) out[k] += /** @type {any} */ (r)[k] * lv;
  }
  out.mind = Math.min(CAP.mind, out.mind);
  out.fitness = Math.min(CAP.fitness, out.fitness);
  out.fatigue = Math.min(CAP.fatigue, out.fatigue);
  out.training = Math.min(0.04, out.training);
  return out;
}

/** how much a part needs help, 0..1: nothing at or above the good level, all of it far below */
function need(/** @type {"mind"|"fitness"|"fatigue"} */ key, /** @type {number} */ v) {
  if (key === "fatigue") return clamp((v - FATIGUE_FROM) / FATIGUE_FULL, 0, 1);
  return clamp((GOOD[key] - v) / FULL, 0, 1);
}

/**
 * The home's cushion over `days` days. points: from homePoints (times the strength), c: the condition now,
 * lift: what the home still adds { mind, fitness, fatigue } (changed in place). Returns the nudge to apply
 * ({ mind: +, fitness: +, fatigue: - }), never more than the points, and only while below the good level.
 */
function cushion(/** @type {any} */ points, /** @type {{ fitness: number, mind: number, fatigue: number }} */ c, /** @type {any} */ lift, /** @type {number} */ days) {
  const out = {};
  const fade = Math.pow(1 - FADE, Math.max(0, days));
  for (const k of /** @type {const} */ (["mind", "fitness", "fatigue"])) {
    lift[k] = r2((Number(lift[k]) || 0) * fade);
    const p = Math.max(0, Number(points[k]) || 0);
    if (!p || days <= 0) continue;
    const target = p * need(k, c[k]);
    let add = Math.min(Math.max(0, target - lift[k]), p * FILL * days);
    if (k === "fatigue") add = Math.min(add, c.fatigue);
    else add = Math.min(add, Math.max(0, GOOD[k] - c[k]));
    add = r2(add);
    if (add <= 0) continue;
    lift[k] = r2(lift[k] + add);
    /** @type {any} */ (out)[k] = k === "fatigue" ? -add : add;
  }
  return out;
}

/** price of a home now (real price times the economy and the housing market) */
const homePrice = (/** @type {string} */ id, /** @type {number} */ scale, /** @type {number} */ px) => Math.round(((homeDef(id) || { price: 0 }).price * scale * (px || 100)) / 100 / 100) * 100;
const rentOf = (/** @type {string} */ id, /** @type {number} */ scale, /** @type {number} */ px) => Math.round((homePrice(id, scale, px) * RENT_RATE) / 10) * 10;
const roomCost = (/** @type {string} */ key, /** @type {number} */ level, /** @type {number} */ scale) => {
  const r = ROOMS[/** @type {keyof typeof ROOMS} */ (key)];
  return r && level < r.cost.length ? r.cost[level] * scale : null;
};

/** what the home is worth to the user: market value (owned) plus the rooms' resale */
function homeWorth(/** @type {any} */ home, /** @type {number} */ scale, /** @type {number} */ px) {
  if (!home) return 0;
  const rooms = Math.round((Number(home.spent) || 0) * ROOM_RESALE);
  return (home.mode === "own" ? homePrice(home.id, scale, px) : 0) + rooms;
}
/** what leaving brings: a sale (fee off) plus the rooms' resale */
function leaveValue(/** @type {any} */ home, /** @type {number} */ scale, /** @type {number} */ px) {
  if (!home) return 0;
  const rooms = Math.round((Number(home.spent) || 0) * ROOM_RESALE);
  return (home.mode === "own" ? Math.round(homePrice(home.id, scale, px) * (1 - SELL_FEE)) : 0) + rooms;
}
/** weekly running costs: rent or upkeep, plus the rooms */
function homeWeek(/** @type {any} */ home, /** @type {number} */ scale, /** @type {number} */ px, /** @type {boolean} */ upkeep) {
  if (!home) return { rent: 0, upkeep: 0 };
  const rent = home.mode === "rent" ? rentOf(home.id, scale, px) : 0;
  const up = upkeep ? Math.round((home.mode === "own" ? homePrice(home.id, scale, px) * UPKEEP_RATE : 0) + (Number(home.spent) || 0) * ROOM_UPKEEP) : 0;
  return { rent, upkeep: up };
}

// ------------------------------------------------------------------ investments

/**
 * Products. drift / vol: weekly return and its spread; jump: rare big moves (risk events);
 * fee: on buying (estate: buying and selling); min: smallest buy (real dollars).
 */
const PRODUCTS = {
  savings: { risk: 1, drift: 0.0006, vol: 0, fee: 0, min: 100 },
  index: { risk: 2, drift: 0.0018, vol: 0.02, fee: 0.005, min: 500, jump: { p: 0.012, up: [0.05, 0.09], down: [-0.14, -0.07], upShare: 0.4 }, big: 0.05 },
  startup: { risk: 3, drift: 0.004, vol: 0.06, calm: 0.04, fee: 0.02, min: 1000, jump: { p: 0.03, up: [0.25, 0.8], down: [-0.5, -0.2], upShare: 0.5 }, big: 0.15, floor: 8 },
  estate: { risk: 1, drift: 0.0005, vol: 0.006, fee: 0.03, unit: 60000, rent: 0.0009 },
  home: { drift: 0.0005, vol: 0.004 },
};
const PRODUCT_ORDER = ["savings", "index", "startup", "estate"];
const HIST = 52;

/** a standard normal number from a uniform source */
function normal(/** @type {() => number} */ rand) {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * One week of the markets. mkt: { savings, index, startup, estate, home } price levels (start 100), changed in place.
 * Returns { moves: { key: return }, jumps: [{ key, r, up }] }. The same rand gives the same week.
 */
function marketWeek(/** @type {Record<string, number>} */ mkt, /** @type {() => number} */ rand, /** @type {boolean} */ events) {
  /** @type {Record<string, number>} */
  const moves = {};
  /** @type {{ key: string, r: number, up: boolean }[]} */
  const jumps = [];
  for (const key of ["savings", "index", "startup", "estate", "home"]) {
    const p = /** @type {any} */ (PRODUCTS)[key];
    const z = normal(rand);
    const u = rand();
    const w = rand();
    const vol = !events && p.calm != null ? p.calm : p.vol;
    let r = p.drift + vol * z;
    if (events && p.jump && u < p.jump.p) {
      const up = w < p.jump.upShare;
      const [lo, hi] = up ? p.jump.up : p.jump.down;
      r += lo + (hi - lo) * rand();
    }
    const before = num(mkt[key]) && mkt[key] > 0 ? mkt[key] : 100;
    let after = before * (1 + Math.max(-0.9, r));
    if (p.floor) after = Math.max(p.floor, after);
    mkt[key] = Math.round(after * 10000) / 10000;
    moves[key] = after / before - 1;
    if (p.big && Math.abs(moves[key]) >= p.big) jumps.push({ key, r: moves[key], up: moves[key] > 0 });
  }
  return { moves, jumps };
}

const unitPrice = (/** @type {number} */ scale, /** @type {number} */ px) => Math.round((PRODUCTS.estate.unit * scale * (px || 100)) / 100 / 100) * 100;
const estateRent = (/** @type {number} */ flats, /** @type {number} */ scale, /** @type {number} */ px) => Math.round(flats * unitPrice(scale, px) * PRODUCTS.estate.rent);

/** value of a holding: funds are units times the price; estate is flats times the price of one flat */
function holdingValue(/** @type {string} */ key, /** @type {any} */ pos, /** @type {number} */ scale, /** @type {number} */ px) {
  if (!pos) return 0;
  if (key === "estate") return (Number(pos.units) || 0) * unitPrice(scale, px);
  return Math.round((Number(pos.units) || 0) * (px || 100));
}

/** amounts offered for a purchase (real dollars times the scale), up to what is in the bank */
const BUY_STEPS = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000];
function buyOptions(/** @type {number} */ balance, /** @type {number} */ scale, /** @type {number} */ min) {
  const list = BUY_STEPS.map((x) => x * scale).filter((x) => x >= min * scale && x <= balance);
  return list.slice(-6);
}

// ------------------------------------------------------------------ betting

/** chance to win one game from the strength difference (fitted to played series of a real save: +9 wins about 3 of 4) */
const gameChance = (/** @type {number} */ diff) => 1 / (1 + Math.exp(-diff / 8));

/** chance to win a best-of-n series from the chance of one game */
function seriesChance(/** @type {number} */ p, /** @type {number} */ bestOf) {
  const need = Math.ceil((Number(bestOf) || 3) / 2);
  let sum = 0;
  let comb = 1; // C(need - 1 + k, k)
  for (let k = 0; k < need; k++) {
    if (k > 0) comb = (comb * (need - 1 + k)) / k;
    sum += comb * Math.pow(p, need) * Math.pow(1 - p, k);
  }
  return sum;
}

/** the bookmaker's margin, and the odds for home and away */
const MARGIN = 0.06;
function odds(/** @type {number} */ homeStrength, /** @type {number} */ awayStrength, /** @type {number} */ bestOf) {
  const p = seriesChance(gameChance(homeStrength - awayStrength), bestOf);
  const o = (/** @type {number} */ q) => r2(clamp(1 / (Math.max(0.01, q) * (1 + MARGIN)), 1.05, 15));
  return { home: o(p), away: o(1 - p), chance: r2(p) };
}

/** stakes offered (real dollars times the scale) */
const STAKES = [100, 250, 500, 1000, 2500, 5000, 10000, 25000];
function stakeOptions(/** @type {number} */ balance, /** @type {number} */ left, /** @type {number} */ scale) {
  return STAKES.map((x) => x * scale).filter((x) => x <= balance && x <= left);
}

/** the weekly limit: a share of the monthly salary, at least $500 (times the scale) */
function betLimit(/** @type {number} */ monthly, /** @type {any} */ share, /** @type {number} */ scale) {
  const s = clamp(Number(share) || 25, 5, 100) / 100;
  return Math.max(500 * scale, Math.round(((Number(monthly) || 0) * s) / 100) * 100);
}

/** after a settled bet: the streak (+wins / -losses in a row) and what it does to the head */
function betMood(/** @type {number} */ streak, /** @type {boolean} */ won, /** @type {number} */ profit, /** @type {number} */ stake, /** @type {number} */ scale) {
  const next = won ? Math.max(1, (streak > 0 ? streak : 0) + 1) : Math.min(-1, (streak < 0 ? streak : 0) - 1);
  let mind = 0;
  let event = null;
  if (!won && (next === -3 || next === -5 || next <= -8)) {
    mind = next === -3 ? -1 : -1.5;
    event = next === -5 ? "streak" : null;
  }
  if (won && profit >= 5000 * scale && profit >= stake * 2) {
    mind = 1.5;
    event = "big";
  }
  return { streak: next, mind, event };
}

// ------------------------------------------------------------------ luxury

/**
 * One-time mind points are only paid the first time a kind of thing is bought, and only below the good level.
 * followers: units of the game's own follower growth, once.
 */
const CARS = {
  compact: { price: 18000, mind: 1, fans: 1, followers: 1.5 },
  coupe: { price: 85000, mind: 2, fans: 2, followers: 3 },
  hyper: { price: 320000, mind: 3, fans: 3, followers: 5 },
};
const WATCHES = {
  steel: { price: 6000, mind: 1, fans: 0 },
  gold: { price: 40000, mind: 1, fans: 1 },
  haute: { price: 150000, mind: 2, fans: 1 },
};
const CAR_RESALE = 0.6;
const WATCH_RESALE = 0.8;
const CAR_UPKEEP = 0.0015;
/** trips: days away (no match of the user's club in them), cooldown, effects (fatigue always; mind/fitness only below the good level) */
const TRIPS = {
  mountains: { price: 2500, days: 2, cooldown: 21, fatigue: -5, mind: 1, fitness: 0 },
  beach: { price: 9000, days: 5, cooldown: 45, fatigue: -10, mind: 2, fitness: 2 },
  world: { price: 40000, days: 10, cooldown: 120, fatigue: -15, mind: 3, fitness: 2 },
};
/** a campaign of an agency: every day a few more people follow you (a share of who does, at least `min`); one at a time */
const PR = {
  local: { price: 1500, days: 14, rate: 0.003, min: 15 },
  media: { price: 6000, days: 21, rate: 0.0045, min: 40 },
  stars: { price: 25000, days: 28, rate: 0.0065, min: 120 },
};
/** days of rest after one: people have seen enough of you */
const PR_REST = 21;
/** new followers of `days` days of a campaign */
function prGain(/** @type {keyof typeof PR} */ id, /** @type {number} */ followers, /** @type {number} */ days) {
  let n = Number(followers) || 0;
  for (let i = 0; i < days; i++) n += Math.max(PR[id].min, Math.round(n * PR[id].rate));
  return Math.round(n - (Number(followers) || 0));
}
/** donations: real dollars, what the fans think of it, mind (below the good level); effects once in 30 days */
const DONATIONS = [
  { amount: 1000, fans: 1, mind: 0.5 },
  { amount: 5000, fans: 2, mind: 1 },
  { amount: 25000, fans: 4, mind: 1.5 },
  { amount: 100000, fans: 6, mind: 2 },
];
const DONATION_COOLDOWN = 30;

/** a one-time mind or fitness change, only as far as the user is below the good level */
const gated = (/** @type {"mind"|"fitness"} */ key, /** @type {number} */ points, /** @type {number} */ v) => r2(Math.min(points * need(key, v), Math.max(0, GOOD[key] - v)));

module.exports = {
  SCALE,
  HOMES,
  HOME_ORDER,
  RENT_RATE,
  UPKEEP_RATE,
  ROOM_UPKEEP,
  SELL_FEE,
  ROOM_RESALE,
  RENT_RESERVE,
  ROOMS,
  ROOM_ORDER,
  CAP,
  GOOD,
  FADE,
  STRENGTH,
  strengthOf,
  homeDef,
  homePoints,
  need,
  cushion,
  homePrice,
  rentOf,
  roomCost,
  homeWorth,
  leaveValue,
  homeWeek,
  PRODUCTS,
  PRODUCT_ORDER,
  HIST,
  marketWeek,
  unitPrice,
  estateRent,
  holdingValue,
  buyOptions,
  gameChance,
  seriesChance,
  odds,
  STAKES,
  stakeOptions,
  betLimit,
  betMood,
  CARS,
  WATCHES,
  CAR_RESALE,
  WATCH_RESALE,
  CAR_UPKEEP,
  TRIPS,
  PR,
  PR_REST,
  prGain,
  DONATIONS,
  DONATION_COOLDOWN,
  gated,
  isDate,
  addDays,
  daysBetween,
  weekOf,
  nextMonth,
  clamp,
  r2,
};
