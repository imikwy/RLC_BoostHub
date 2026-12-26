"use strict";

/**
 * Bots: the numbers (no game access here, so it can be tested on its own).
 *
 * How the game weakens a bot (RL Career Hub 0.2.0-beta.38):
 *  - each pro is played by a bot of RLBot's botpack (GalactusV2, Megabyte, ...), by Ripple or by Nexto, at the strength
 *    of their rating. setup/player-bots.js reads data/bot-ladders.json: per bot, rungs from stock down to its weakest,
 *    each with the settings it was played at and the strength measured there (theta = log goal rate, 2097 simulated
 *    matches). A rating becomes a theta, and the bot plays the settings drawn between the two rungs around it. A pro
 *    whose own botpack bot is not installed (the player bots are an extra download) is played by Ripple 1.1 above
 *    rating 90 and by Nexto below (main.js botTomlFor).
 *  - three kinds of handicap, two of them random:
 *      delay      it sees the ball and the other cars that many ticks late (120 a second): steady, like a reaction time;
 *      hesitate   in that share of its 8-tick windows, drawn at random, the car keeps the controls it had
 *                 (rlbot/calibrate/relay.py Hesitation): runs of frozen controls at random moments;
 *      sampling   Ripple's `temperature` (1 = its policy sampled as it is; it always samples, mixed with its imitation
 *                 model by `blend`) and Nexto's `beta` (1 = its best action, 0.5 = sampled): every few ticks an action
 *                 drawn at random from what the network thinks, so a good read is sometimes thrown away.
 *    Together they make the "a genius, then clueless" bot: the bot is as strong on average as measured, but its
 *    misses come at random, mid-attack, on an easy ball.
 *
 * The steady transform keeps the measured strength and trades the random handicaps for the steady one:
 *  - sampling: Ripple's temperature is lowered towards 0.25 (the lowest its Python accepts: 4x sharper, nearly always
 *    the best action) and Nexto's beta raised to 1. What that is worth comes from the one measurement there is: stock
 *    Ripple 1.1 (its bandit, which mostly plays its deterministic modes) against the same Ripple sampling, both
 *    undelayed: theta 3.38 vs 3.06, so SAMPLING_GAIN = 0.35 theta for the whole step (a little above 0.32, so if
 *    anything the bot ends up weaker). It is paid for with delay at the bot's own measured delay slope.
 *  - hesitating: its cost, in theta, is read off the ladder's own hesitating rungs, and traded for delay at the
 *    ladder's slope over its last calibrated ticks (0.05 to 0.08 theta a tick for the botpack bots; Ripple's own
 *    blend-1 stretch for Ripple).
 *  - delay may now go up to the 60 ticks the Python accepts. Each tick past the calibrated range is credited only
 *    CREDIT of the slope, as the slope is extrapolated there: if anything the bot ends up a touch weaker, never
 *    stronger.
 *  - what still does not fit (the weakest bots) is not left to chance either: it becomes a steady hold (`hold`), the
 *    same share of windows with the controls kept, but spread evenly (relay/rules.py held_window, applied in our
 *    relay): a slower, regular rhythm of decisions instead of random freezes.
 *
 * And the bot is picked by level first (pickNative): a bot whose own level is just above the player's is handicapped
 * a little, instead of a much stronger bot handicapped a lot.
 */

const RELAY = { delay: [0, 60], hesitate: [0, 0.98] }; // rlbot/calibrate/relay.py (Delayer, Hesitation)
const RIPPLE = { delay: [0, 60], blend: [0, 1], temperature: [0.25, 4] }; // rlbot/ripple/ripple_strength.py
const NEXTO = { beta: [-1, 1], delay: [0, 60], tickSkip: [4, 16], commit: [0, 1] }; // rlbot/nexto/v5/bot_strength.py

const CREDIT = 0.85; // share of the measured slope an extrapolated tick is credited with
const UNKNOWN_CREDIT = 0.8; // and again for a slope borrowed from other bots
const FALLBACK_SLOPE = 0.058; // theta a tick: the botpack's median near 45 ticks, when no ladder data is at hand
const SLOPE_SPAN = 20; // ticks before the last calibrated delay a slope may be measured from

// sampling (see above)
const SAMPLING_GAIN = 0.35; // theta from sampled (inverse temperature 1) to near-deterministic (SHARP_K)
const SHARP_K = 4; // inverse temperature counted as deterministic: Ripple's floor, temperature 0.25
const RIPPLE_SLOPE = 0.038; // theta a tick for Ripple when its ladder has no blend-1 stretch (v1.1 0.041, v1.0 0.036)
const NEXTO_SLOPE = 0.05; // theta a tick for Nexto: no ladder; between Ripple's and the botpack's measured slopes

// What playing without chance is really worth to a weak Nexto. SAMPLING_GAIN is Ripple's; for Nexto it was a guess, and
// far too low at the bottom. Measured 2026-12-25 (Nexto 3v3 against itself in RocketSim, 40 minutes a pairing, goals):
//   the game's rating 40 (beta 0.5, delay 30):  best action at delay 39 25:4, at 50 16:13, at 60 18:22 -> about 55
//   the game's rating 61 (beta 0.65, delay 24): at 31 26:13, at 42 5:18                              -> about 35
//   the game's rating 66 (beta 0.72, delay 18): at 24 20:13, at 32 9:11                              -> within the noise
// So the more it rolled the dice, the more ticks come on top: NEXTO_WEAK_TICKS at beta 0.5, none from NEXTO_WEAK_TO up
// (nearly every bot of the "Professional" difficulty stands there and plays as before).
const NEXTO_WEAK_TICKS = 16;
const NEXTO_WEAK_FROM = 0.5;
const NEXTO_WEAK_TO = 0.7;

// picking a bot by its own level
const NEXTO_NATIVE = 90; // main.js STRENGTH_POINTS: the hub's Nexto at 90 and above is stock Nexto
const OWN_SLACK = 15; // a pro keeps his own bot when it is natively at most this far above his rating
// bots that learned team play: Ripple (copied 37,000 h of SSL and RLCS replays, ripple_strength.py), Nexto (1s, 2s and
// 3s, the Necto README) and SeerV6 (its README: 1v1, 2v2 and 3v3). The other botpack bots do not say.
const TEAM_TRAINED = ["ripple-1.1", "ripple-1.0", "nexto", "seerv6"];
/**
 * Bots nobody gets by himself, only by a preset that names them. SeerV6 is one packed program: at every match it
 * unpacks 100 MB of program files into the temp folder before it can start (and leaves them there when it is killed),
 * and the match waits for its last bot. A tester's log: 76 of 76 matches without it loaded, 15 of 24 with it (issue 78).
 */
const ONLY_BY_NAME = ["seerv6"];

// team chemistry and condition, for the user's team-mates (small steps: a few points on the game's bot scale at most).
// Bot-scale points, not player-rating points: the game squeezes player ratings onto the bot scale (engine.botRating,
// half the spread around 67, and nearly flat between 75 and 82), so a few player points would do nothing for many pros.
const CHEM_DEAD = 0.1; // |chemistry| below 10 does nothing
const CHEM_POINTS = 2.5; // bot-scale points at chemistry +-100 (about a quarter of a goal rate step, see the ladder's scale)
const CHEM_STEADY = 0.35; // steadiness added at chemistry +100 (taken at -100)
const COND_POINTS = 1.5; // bot-scale points for mind / fatigue
const COND_STEADY = 0.15; // steadiness taken by a poor mind / heavy legs
const MAX_POINTS = 3;
const RIVAL_POINTS = 2; // the rival himself, on top of playing without the random handicap
const RIVAL_AT = -40; // a rival: at or below this, both ways (the shared career contract)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const num = (v) => typeof v === "number" && Number.isFinite(v);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// ------------------------------------------------------------------ ladders

const analysed = new WeakMap();

/**
 * What a ladder says about delay and hesitating near its bottom, or null when it cannot be read.
 * @returns {{ dMax: number, cap: number, curve: number[][], slope: number|null, kind: string }|null}
 */
function analyse(ladder) {
  if (!ladder || typeof ladder !== "object") return null;
  if (analysed.has(ladder)) return analysed.get(ladder);
  const out = read(ladder);
  analysed.set(ladder, out);
  return out;
}

function read(ladder) {
  const rungs = (Array.isArray(ladder.rungs) ? ladder.rungs : []).filter((r) => r && !r.stock && num(r.theta) && num(r.delay));
  if (!rungs.length) return null;
  const dMax = Math.max(...rungs.map((r) => r.delay));
  const same = (a, b) => (a.blend == null || a.blend === b.blend) && (a.temperature == null || a.temperature === b.temperature);
  const atMax = rungs.filter((r) => r.delay === dMax);
  const calm = atMax.filter((r) => !(r.hesitate > 0));
  // the weakest rung at the last delay that does not hesitate yet: hesitating starts from it
  const base = (calm.length ? calm : atMax).reduce((a, b) => (b.theta < a.theta ? b : a));
  const baseH = base.hesitate > 0 ? base.hesitate : 0;
  const pts = atMax
    .filter((r) => same(base, r) && (r.hesitate || 0) > baseH)
    .map((r) => [r.hesitate, base.theta - r.theta])
    .sort((a, b) => a[0] - b[0]);
  const curve = [[baseH, 0]];
  for (const [h, c] of pts) {
    const last = curve[curve.length - 1];
    const cost = Math.max(last[1], c); // a noisy rung never makes more hesitating cheaper
    if (h === last[0]) last[1] = Math.max(last[1], cost);
    else curve.push([h, cost]);
  }
  if (baseH > 0) curve.unshift([0, 0]);
  // theta a tick over the last calibrated stretch, with everything else as at the base
  const before = rungs.filter((r) => !(r.hesitate > 0) && same(base, r) && r.delay < dMax && r.delay >= dMax - SLOPE_SPAN);
  let slope = null;
  if (before.length) {
    const from = before.reduce((a, b) => (b.delay < a.delay || (b.delay === a.delay && b.theta < a.theta) ? b : a));
    const s = (from.theta - base.theta) / (dMax - from.delay);
    if (s > 0) slope = s;
  }
  // Ripple trades blend and delay together near its bottom: its delay slope is the stretch at blend 1 (delay alone)
  if (slope == null && ladder.kind === "ripple") {
    const pure = rungs.filter((r) => r.blend === 1 && (r.temperature == null || r.temperature === 1) && !(r.hesitate > 0));
    if (pure.length > 1) {
      const lo = pure.reduce((a, b) => (b.delay < a.delay ? b : a));
      const hi = pure.reduce((a, b) => (b.delay > a.delay ? b : a));
      const s = hi.delay > lo.delay ? (lo.theta - hi.theta) / (hi.delay - lo.delay) : 0;
      if (s > 0) slope = s;
    }
  }
  return { dMax, cap: RELAY.delay[1], curve, slope, kind: ladder.kind || "" };
}

/** the botpack's median delay slope (theta a tick), for a ladder without one of its own */
function pooledSlope(bots) {
  const list = Object.values(bots || {})
    .filter((l) => l && l.kind !== "ripple")
    .map((l) => analyse(l))
    .filter((a) => a && a.slope)
    .map((a) => a.slope)
    .sort((a, b) => a - b);
  if (!list.length) return FALLBACK_SLOPE;
  const m = list.length >> 1;
  return list.length % 2 ? list[m] : (list[m - 1] + list[m]) / 2;
}

/** theta lost to hesitating `h` on a curve [[h, cost], ...] */
function costAt(curve, h) {
  if (!(h > 0)) return 0;
  if (h <= curve[0][0]) return curve[0][0] > 0 ? (curve[0][1] * h) / curve[0][0] : 0;
  for (let i = 1; i < curve.length; i++) {
    const [h0, c0] = curve[i - 1];
    const [h1, c1] = curve[i];
    if (h <= h1) return h1 === h0 ? c1 : c0 + ((c1 - c0) * (h - h0)) / (h1 - h0);
  }
  return curve[curve.length - 1][1];
}

/** the hesitating that costs `cost` (the inverse of costAt; the least hesitating where costs are level) */
function hesitateFor(curve, cost) {
  if (!(cost > 0)) return 0;
  for (let i = 1; i < curve.length; i++) {
    const [h0, c0] = curve[i - 1];
    const [h1, c1] = curve[i];
    if (cost <= c1) return c1 === c0 ? h0 : h0 + ((h1 - h0) * (cost - c0)) / (c1 - c0);
  }
  return curve[curve.length - 1][0];
}

// ------------------------------------------------------------------ sampling

/** how far along from sampled (0) to deterministic (1) an inverse temperature is */
function sharpness(k) {
  if (!(k > 0)) return -1;
  if (!Number.isFinite(k)) return 1;
  return clamp(Math.log(k) / Math.log(SHARP_K), -1, 1);
}

/** theta a sampling bot gains going from inverse temperature k0 to k1 */
function samplingGain(k0, k1) {
  return Math.max(0, SAMPLING_GAIN * (sharpness(k1) - sharpness(k0)));
}

/**
 * Sharpen a sampling bot from inverse temperature k0 by `s` of the way to SHARP_K (s = 1: all the way, `exact` lets
 * it go to Infinity, Nexto's beta 1), paying with delay at `perTick` theta a tick, within `room` ticks.
 * @returns {{ k: number, add: number }}
 */
function sharpen(k0, s, room, perTick, exact = false) {
  // already as sharp as counts: the last step to the best action every time is free (Nexto's beta 0.99 -> 1)
  if (k0 >= SHARP_K) return { k: s >= 1 && exact ? Infinity : k0, add: 0 };
  if (!(s > 0) || !(perTick > 0) || !(k0 > 0)) return { k: k0, add: 0 };
  let k = s >= 1 && exact ? Infinity : k0 + s * (SHARP_K - k0);
  let add = Math.ceil(samplingGain(k0, k) / perTick - 1e-6);
  if (add > room) {
    // as sharp as the room pays for
    add = Math.max(0, Math.floor(room));
    const f = sharpness(k0) + (add * perTick) / SAMPLING_GAIN;
    k = Math.min(SHARP_K, SHARP_K ** f);
  }
  return { k, add };
}

// ------------------------------------------------------------------ the transforms

/**
 * A botpack or Ripple strength ({ delay, hesitate } or { blend, temperature, delay, hesitate }), steadier by `amount`
 * (0 = as the game made it, 1 = no randomness left). Returns a new object, with `hold` (the share of windows our relay
 * holds evenly) when hesitating was left over; anything it cannot read comes back as it was.
 * @param {any} strength @param {any} ladder @param {number} amount @param {{ pooled?: number }} [opts]
 */
function steady(strength, ladder, amount, opts = {}) {
  if (!strength || typeof strength !== "object" || strength.stock) return strength;
  const s = clamp(Number(amount) || 0, 0, 1);
  if (!(s > 0)) return strength;
  const a = analyse(ladder);
  const ripple = num(strength.temperature) || num(strength.blend) || (a && a.kind === "ripple");
  const out = { ...strength };
  let d = clamp(Math.round(Number(strength.delay) || 0), RELAY.delay[0], RELAY.delay[1]);
  let changed = false;

  // 1. sampling (Ripple)
  if (ripple) {
    const t = num(strength.temperature) ? strength.temperature : 1;
    const perTick = (a && a.slope ? a.slope : RIPPLE_SLOPE) * CREDIT;
    const { k, add } = sharpen(1 / t, s, RIPPLE.delay[1] - d, perTick);
    if (k !== 1 / t) {
      out.temperature = clamp(round(1 / k, 2), RIPPLE.temperature[0], RIPPLE.temperature[1]);
      d += add;
      changed = true;
    }
  }

  // 2. hesitating, traded for delay
  const h = Number(strength.hesitate) || 0;
  if (h > 0) {
    let left = h;
    if (a && a.curve.length >= 2) {
      const k = a.slope
        ? a.slope * CREDIT
        : ripple
          ? RIPPLE_SLOPE * CREDIT
          : (opts.pooled || FALLBACK_SLOPE) * CREDIT * UNKNOWN_CREDIT;
      const cost = costAt(a.curve, h);
      const room = Math.max(0, Math.floor(a.cap - d));
      if (cost > 0 && k > 0) {
        const add = Math.min(room, Math.ceil((s * cost) / k - 1e-6));
        left = clamp(round(hesitateFor(a.curve, Math.max(0, cost - Math.max(0, add) * k)), 2), 0, h);
        d += Math.max(0, add);
      }
    }
    // 3. what is left: held evenly by our relay instead of at random (the share `s` of it)
    out.hesitate = clamp(round(left * (1 - s), 2), RELAY.hesitate[0], RELAY.hesitate[1]);
    const hold = round(left * s, 2);
    if (hold > 0) out.hold = clamp(hold, 0, RELAY.hesitate[1]);
    changed = true;
  }
  if (!changed) return strength;
  out.delay = clamp(Math.round(d), RELAY.delay[0], RELAY.delay[1]);
  if (out.blend != null) out.blend = clamp(Number(out.blend), RIPPLE.blend[0], RIPPLE.blend[1]);
  return out;
}

/** Nexto's sampling sharpness: beta -> inverse temperature (agent.py: logits * log3((1 + beta) / (1 - beta))) */
function nextoK(beta) {
  if (beta >= 1) return Infinity;
  if (!(beta > 0)) return 0;
  return Math.log((1 + beta) / (1 - beta)) / Math.log(3);
}
function nextoBeta(k) {
  if (!Number.isFinite(k)) return 1;
  const e = 3 ** k;
  return (e - 1) / (e + 1);
}

/** the ticks of delay a weak Nexto pays on top for playing `s` of the way without chance (NEXTO_WEAK_TICKS) */
function weakNextoTicks(beta, s) {
  return NEXTO_WEAK_TICKS * clamp((NEXTO_WEAK_TO - beta) / (NEXTO_WEAK_TO - NEXTO_WEAK_FROM), 0, 1) * s;
}

/**
 * Nexto's strength ({ beta, delay, tickSkip, commit }), steadier by `amount`: its sampling (beta below 1) traded for
 * delay; at 1 it plays its best action every time, as stock Nexto does. Tick skip and commit, steady already, stay.
 */
function steadyNexto(strength, amount) {
  if (!strength || typeof strength !== "object" || !num(strength.beta)) return strength;
  const s = clamp(Number(amount) || 0, 0, 1);
  const beta = strength.beta;
  const delay = Number(strength.delay) || 0;
  if (!(s > 0) || !(beta < 1) || !(beta > 0)) return strength;
  const { k, add } = sharpen(nextoK(beta), s, NEXTO.delay[1] - delay, NEXTO_SLOPE * CREDIT, true);
  const b = round(nextoBeta(k), 3);
  if (!(b > beta)) return strength;
  const out = { ...strength };
  out.beta = clamp(b, NEXTO.beta[0], NEXTO.beta[1]);
  out.delay = clamp(Math.round(delay + add + weakNextoTicks(beta, s)), NEXTO.delay[0], NEXTO.delay[1]);
  if (out.tickSkip != null) out.tickSkip = clamp(Math.round(Number(out.tickSkip) || 8), NEXTO.tickSkip[0], NEXTO.tickSkip[1]);
  if (out.commit != null) out.commit = clamp(Number(out.commit) || 0, NEXTO.commit[0], NEXTO.commit[1]);
  return out;
}

/** a short label of a strength for the log: "d45 h60", "b25 t25 d24 h47 hold20", "n0.64 d25 k13", "stock" */
function tag(st) {
  if (!st || typeof st !== "object") return String(st);
  if (st.stock) return "stock";
  const parts = [];
  if (num(st.beta)) parts.push("n" + st.beta);
  if (num(st.blend)) parts.push("b" + Math.round(st.blend * 100) + (num(st.temperature) && st.temperature !== 1 ? " t" + Math.round(st.temperature * 100) : ""));
  parts.push("d" + (Number(st.delay) || 0));
  if (num(st.tickSkip) && st.tickSkip !== 8) parts.push("k" + st.tickSkip);
  if (st.hesitate > 0) parts.push("h" + Math.round(st.hesitate * 100));
  if (st.hold > 0) parts.push("hold" + Math.round(st.hold * 100));
  return parts.join(" ");
}

// ------------------------------------------------------------------ which bot

/** a ladder's own level: its strongest rung (stock where there is one), on the hub's rating scale */
function nativeLevel(ladder) {
  const top = ladder && Array.isArray(ladder.rungs) ? ladder.rungs[0] : null;
  return top && num(top.rating) ? top.rating : null;
}

/**
 * The bot to play a player of bot rating `rating`, from the installed `candidates` ([{ id, native }]).
 *  - nativeFirst: the one whose own level is the lowest still at or above the rating (the least handicap);
 *    the player's own bot (`own`) if it is no more than OWN_SLACK above; the strongest when none reaches;
 *  - teamOnly (the human's team-mates): only bots that learned team play;
 *  - without nativeFirst the own bot stays (if allowed), and only a not allowed one is replaced.
 * Returns an id, or null when there is nothing to pick from.
 * @param {number} rating @param {{ id: string, native: number }[]} candidates
 * @param {{ own?: string|null, nativeFirst?: boolean, teamOnly?: boolean }} [opts]
 */
function pickNative(rating, candidates, opts = {}) {
  let list = (candidates || []).filter((c) => c && c.id && num(c.native));
  if (opts.teamOnly) list = list.filter((c) => TEAM_TRAINED.includes(c.id));
  if (!list.length) return null;
  const own = list.find((c) => c.id === opts.own) || null;
  if (own && (!opts.nativeFirst || (own.native >= rating && own.native - rating <= OWN_SLACK))) return own.id;
  const above = list.filter((c) => c.native >= rating).sort((a, b) => a.native - b.native);
  if (above.length) return above[0].id;
  return list.reduce((a, b) => (b.native > a.native ? b : a)).id;
}

// ------------------------------------------------------------------ our relay in the bot's command

const RELAY_MARK = "bots_relay";

/** a string value of a toml line (`key = "..."` as the hub writes it, or a literal '...'), or null */
function tomlString(text, key) {
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(?:'([^']*)'|"((?:[^"\\\\]|\\\\.)*)")\\s*$`, "m").exec(String(text || ""));
  if (!m) return null;
  if (m[1] != null) return m[1];
  try {
    return JSON.parse(`"${m[2]}"`);
  } catch (e) {
    return null;
  }
}

/**
 * The bot.toml with our relay in front: run_command and root_dir replaced by `boot`'s. Returns { text, cmd, cwd }
 * (cmd / cwd: the hub's, for the relay to start), or null when the toml cannot be read or already runs our relay.
 */
function chainToml(text, boot) {
  const cmd = tomlString(text, "run_command");
  const cwd = tomlString(text, "root_dir");
  if (cmd == null || cwd == null || cmd.includes(RELAY_MARK) || !boot) return null;
  const line = (key, value) => `${key} = ${JSON.stringify(value)}`;
  const swap = (src, key, value) => src.replace(new RegExp(`^\\s*${key}\\s*=.*$`, "m"), () => line(key, value));
  const out = swap(swap(String(text), "run_command", boot.command), "root_dir", String(boot.rootDir).replace(/\\/g, "/"));
  return { text: out, cmd, cwd };
}

/**
 * The run_command that starts our relay with the hub's Python: `.\python.exe -c "..."` from its folder, the script
 * and its arguments in base64 (any path, any characters, through cmd.exe). If our relay cannot even be imported, the
 * hub's own command (from the spec) runs as it is: the bot must start whatever happens to us.
 */
function pythonBoot(pythonExe, relayDir, specPath) {
  const args = Buffer.from(JSON.stringify([relayDir, specPath]), "utf8").toString("base64");
  const code = [
    "import base64,json,subprocess,sys",
    `a=json.loads(base64.b64decode('${args}'))`,
    "try:",
    " sys.path.insert(0,a[0])",
    " import bots_relay",
    " r=bots_relay.boot(a[1])",
    "except Exception as e:",
    " print('[bots relay] without the relay: %r'%(e,),flush=True)",
    " s=json.load(open(a[1],encoding='utf-8'))",
    " r=subprocess.call(s['cmd'],cwd=s.get('cwd') or None,shell=True)",
    "sys.exit(r)",
  ].join("\n");
  const b64 = Buffer.from(code, "utf8").toString("base64");
  const dir = String(pythonExe).replace(/[\\/][^\\/]*$/, "");
  // the mark, a Python comment, tells a toml that already starts our relay (never two relays in a row)
  return { command: `.\\python.exe -c "import base64;exec(base64.b64decode('${b64}'))#${RELAY_MARK}"`, rootDir: dir };
}

/** the chat language from the setting ("game", "de", "en") and the game's language */
function chatLanguage(setting, gameLanguage) {
  if (setting === "de" || setting === "en") return setting;
  return String(gameLanguage || "").toLowerCase().startsWith("de") ? "de" : "en";
}

// ------------------------------------------------------------------ chemistry

/** team chemistry from the two directed relations (-100..100 each) */
function chemistry(mateToUser, userToMate) {
  const a = num(mateToUser) ? mateToUser : 0;
  const b = num(userToMate) ? userToMate : 0;
  return clamp(round((a + b) / 2, 1), -100, 100);
}

/** a word for a chemistry value (key for the window's texts) */
function chemTier(chem) {
  if (chem >= 50) return "close";
  if (chem >= 20) return "good";
  if (chem > -20) return "neutral";
  if (chem > -50) return "tense";
  return "broken";
}

/**
 * What chemistry and condition do to a team-mate's bot. `amount` 0..1 is the setting.
 * rating: points on the game's bot scale (fed to the game's own ladder, so "sharper" or "later" stays on calibrated
 * ground);
 * steady: added to the bot's steadiness (a negative value leaves more of the game's random handicap).
 * @param {{ chem?: number, mind?: number, fatigue?: number }} p
 */
function mateEffect(p, amount) {
  const s = clamp(Number(amount) || 0, 0, 1);
  const x = clamp((Number(p && p.chem) || 0) / 100, -1, 1);
  const c = Math.sign(x) * Math.max(0, Math.abs(x) - CHEM_DEAD) / (1 - CHEM_DEAD);
  const mind = num(p && p.mind) ? p.mind : 70;
  const fatigue = num(p && p.fatigue) ? p.fatigue : 0;
  const mindT = clamp((mind - 70) / 30, -1, 1);
  const fatT = -clamp((fatigue - 40) / 50, 0, 1);
  const q = (mindT + fatT) / 2;
  const points = clamp(s * (CHEM_POINTS * c + COND_POINTS * q), -MAX_POINTS, MAX_POINTS);
  return {
    rating: Math.round(points * 2) / 2 || 0,
    steady: round(s * (CHEM_STEADY * c + COND_STEADY * Math.min(0, q)), 2) || 0,
  };
}

// ------------------------------------------------------------------ the form of the day

/**
 * "Tagesform": every bot gets a form for the match, rolled once (the same at every kickoff and in every game of the
 * series) and played as a steady strength offset, never as freezes inside the match. It is counted in theta, the
 * ladder's own strength unit (log goal rate), not in bot-scale points: the game's bot scale is nearly flat between 75
 * and 82, so a few points there would do nothing while the same points below 70 would be a lot. Mostly a little up or
 * down; now and then a bad day; now and then a day he plays for three; the head and the legs count.
 */
const FORM = { sd: 0.14, badP: 0.07, bad: -0.4, goodP: 0.05, good: 0.3, max: 0.7 };
const FORM_STRENGTH = { off: 0, light: 0.5, normal: 1, strong: 1.6 };
const FORM_POINTS = 8; // bot-scale points per theta where the ladder is steep (no scale at hand)

function hashOf(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** a seeded random source (the same key, the same numbers) */
function seeded(key) {
  let a = hashOf(key) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussOf(rand) {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * The form of one bot for one match, in theta. `key` makes it the same for the whole match (fixture and player);
 * `cond` is the player's condition ({ mind, fatigue }); `strength` the setting (off / light / normal / strong).
 */
function dayForm(key, cond, strength) {
  const k = FORM_STRENGTH[strength] == null ? FORM_STRENGTH.normal : FORM_STRENGTH[strength];
  if (!(k > 0)) return 0;
  const rand = seeded(`form:${key}`);
  const base = gaussOf(rand);
  const extra = gaussOf(rand);
  const x = rand();
  let f = base * FORM.sd;
  if (x < FORM.badP) f += FORM.bad + extra * 0.1;
  else if (x > 1 - FORM.goodP) f += FORM.good + extra * 0.08;
  const mind = num(cond && cond.mind) ? cond.mind : 70;
  const fatigue = num(cond && cond.fatigue) ? cond.fatigue : 0;
  f += (mind - 70) * 0.004 - Math.max(0, fatigue - 60) * 0.005;
  return round(clamp(f * k, -FORM.max * k, FORM.max * k), 3) || 0;
}
/** a word for the log */
const formWord = (f) => (f <= -0.3 ? "bad day" : f >= 0.25 ? "great day" : "");

/** theta of a bot-scale rating on the ladders' scale ([[rating, theta], ...], rising), straight past the ends */
function thetaOn(scale, rating) {
  const pts = scale;
  let i = 1;
  while (i < pts.length - 1 && rating > pts[i][0]) i++;
  const [r0, t0] = pts[i - 1];
  const [r1, t1] = pts[i];
  return t0 + ((rating - r0) * (t1 - t0)) / (r1 - r0);
}
/** the bot-scale rating of a theta (the inverse; where the scale is level, the lowest rating) */
function ratingOn(scale, theta) {
  const pts = scale;
  let i = 1;
  while (i < pts.length - 1 && theta > pts[i][1]) i++;
  const [r0, t0] = pts[i - 1];
  const [r1, t1] = pts[i];
  return t1 === t0 ? r0 : r0 + ((theta - t0) * (r1 - r0)) / (t1 - t0);
}
const goodScale = (scale) =>
  Array.isArray(scale) && scale.length >= 2 && scale.every((p, i) => Array.isArray(p) && num(p[0]) && num(p[1]) && (i === 0 || (p[0] > scale[i - 1][0] && p[1] >= scale[i - 1][1])));

/**
 * A bot-scale rating with the form on it: moved by `form` theta along the ladders' scale (kept inside the scale's
 * ends), or by FORM_POINTS a theta when no scale is at hand.
 */
function withForm(rating, form, scale) {
  if (!num(rating) || !num(form) || !form) return rating;
  if (!goodScale(scale)) return round(rating + form * FORM_POINTS, 3);
  const lo = scale[0][0];
  const hi = scale[scale.length - 1][0];
  const r = ratingOn(scale, thetaOn(scale, clamp(rating, lo, hi)) + form);
  return round(clamp(r, lo, hi), 3);
}

/**
 * Theta of one point of the strength settings ("Team-mates' strength", "Opponents' strength", a preset's strength):
 * what one bot-scale point is where the scale is steep (60 to 68: 0.98 theta over 8 points), but the same at every
 * level. Counted in bot-scale points, an offset did next to nothing between 75 and 82, where the scale is level: the
 * best players at "Professional" (rated 92 to 95 land at 74.5 to 82.5) and most of a league from "World Class" up
 * (rated 65 to 80 land at 74 to 88).
 */
const STEP_THETA = 0.12;

/**
 * A bot-scale rating moved by `steps` points of the strength settings: STEP_THETA a point along the ladders' scale
 * (kept inside its ends), or plain bot-scale points when no scale is at hand.
 */
function withSteps(rating, steps, scale) {
  if (!num(rating) || !num(steps) || !steps) return rating;
  if (!goodScale(scale)) return round(rating + steps, 3);
  return withForm(rating, steps * STEP_THETA, scale);
}

// ------------------------------------------------------------------ light bots

/** the levels of the "Light bots" setting, lightest last (relay/light.py has what each does) */
const LIGHT_LEVELS = ["off", "light", "lightest"];
/** "auto": a PC at or below these gets that level (logical processors, GB of memory) */
const LIGHT_AUTO = { lightest: { threads: 4, memGB: 9 }, light: { threads: 8, memGB: 13 } };

/**
 * The level the bots run at: the setting itself, or for "auto" by the PC: few processors or little memory make the
 * bots lighter, and the menu's performance mode makes them at least "light" (someone who turned that on has a PC
 * that struggles).
 */
function lightLevel(setting, pc = {}) {
  if (LIGHT_LEVELS.includes(setting)) return setting;
  const threads = Number(pc.threads) || 0;
  const gb = Number(pc.memGB) || 0;
  const below = (t) => (threads > 0 && threads <= t.threads) || (gb > 0 && gb < t.memGB);
  if (below(LIGHT_AUTO.lightest)) return "lightest";
  if (below(LIGHT_AUTO.light) || pc.menuLite === true) return "light";
  return "off";
}

/** a rival: both views at or below RIVAL_AT */
function isRival(userToOther, otherToUser) {
  return num(userToOther) && num(otherToUser) && userToOther <= RIVAL_AT && otherToUser <= RIVAL_AT;
}

module.exports = {
  RELAY,
  RIPPLE,
  NEXTO,
  CREDIT,
  SAMPLING_GAIN,
  SHARP_K,
  NEXTO_NATIVE,
  OWN_SLACK,
  TEAM_TRAINED,
  ONLY_BY_NAME,
  RIVAL_POINTS,
  RIVAL_AT,
  RELAY_MARK,
  LIGHT_LEVELS,
  LIGHT_AUTO,
  lightLevel,
  FORM,
  FORM_STRENGTH,
  FORM_POINTS,
  dayForm,
  formWord,
  thetaOn,
  ratingOn,
  withForm,
  STEP_THETA,
  withSteps,
  analyse,
  pooledSlope,
  costAt,
  hesitateFor,
  sharpness,
  samplingGain,
  sharpen,
  steady,
  nextoK,
  nextoBeta,
  steadyNexto,
  weakNextoTicks,
  tag,
  nativeLevel,
  pickNative,
  tomlString,
  chainToml,
  pythonBoot,
  chatLanguage,
  chemistry,
  chemTier,
  mateEffect,
  isRival,
};
