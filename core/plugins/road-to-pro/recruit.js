"use strict";

/**
 * Finding a team mate the way it works in the scene: you write to somebody, he answers, you try each other out, and
 * then YOU decide.
 *
 *   ask      a direct message. He says no with a reason (14 days before you may ask again) or yes
 *   tryout   for anybody up to one full rank above you. Three ways, your choice:
 *              party   you queue together, in Rocket League or not: 3 Ranked games or one 6Mans series
 *              sim     the same, simulated; the results count for both of you like any others
 *              watch   you look at one day of his own sessions
 *   direct   somebody more than one full rank above you needs no tryout and joins at once
 *
 * State: r.life.tryout and r.stackAskCooldowns { name: day }. Club trials are another thing (main.js, trialResult).
 */

const { seeded, addDays } = require("./logic");
const Life = require("./life");
const Handles = require("./handles");
const { rankShort } = require("./ranks");

const COOLDOWN = 14;
const TRYOUT_DAYS = 8;
const RANKED_GAMES = 3;
const ONE_RANK = 4; // divisions

const low = (name) => String(name || "").toLowerCase();
const mmrOf = (m) => Number(m.mmr2) || Number(m.mmr) || 1450;

/** the day somebody may be asked again, or null */
function blockedUntil(r, name) {
  const until = r.stackAskCooldowns?.[low(name)];
  return until && until > r.day ? until : null;
}
function cool(r, name) {
  const list = (r.stackAskCooldowns ||= {});
  for (const [k, day] of Object.entries(list)) if (day <= r.day) delete list[k];
  list[low(name)] = addDays(r.day, COOLDOWN);
  return list[low(name)];
}

/** ready messages for the composer; the later ones are for a team that is known already */
function drafts(r) {
  const level = Number(r.standing?.level) || 1, duo = (r.stack || []).length === 1, six = r.six?.rank || "C";
  const list = [
    `hey bro, what's good? i'm looking for a player in my stack to do 6mans, ranked sometimes and even low tier tournaments. you wanna join?`,
    duo
      ? `yo man saw u in the community, me and my duo are building a chill 3s stack for ranked, 6mans and weekly cups — u down to run with us?`
      : `yo man saw u in the community, i'm building a chill 3s stack for ranked, 6mans and weekly cups — u down to run with me?`,
    `hey! tryna put together a consistent squad for ranked grind + fastcups & d-tier quals. interested in joining?`,
    `yo, been looking for a ${duo ? "3rd" : "teammate"} around ${rankShort(r.mmr2 || r.mmr, 2)} who's on most evenings. wanna try some games together and see if it clicks?`,
    `hey man no pressure, but we need one more for a serious 3s roster. couple of games, if we vibe ur in. thoughts?`,
    `sup! i play a lot of 6mans (rank ${six}) and want a fixed team instead of randoms. u looking for one too?`,
  ];
  if (level >= 4 || r.officialTeam)
    list.unshift(
      `hey, ${r.teamName || "we"} ${r.teamName ? "are" : ""} looking for a third for d-tier and the next rlcs open. we've got results already and practice on a schedule, interested in a tryout?`.replace("  ", " "),
      `yo, u probably saw our last runs. we want to push for swiss this split and i think ur the kind of player we're missing. wanna talk?`
    );
  return list.slice(0, 8);
}

const NO = {
  club: [`appreciate it man but im under contract, can't just join a stack`, `can't bro im signed, gl tho`],
  trio: [`yo thanks for asking but im locked in with my trio rn`, `already got a full roster bro, we're running cups together this split. gl finding someone!`],
  higher: [`respect the grind but im looking for a team closer to my mmr rn`, `ngl id want a stack around my rank first, no hate`],
  slot: [`sounds good but our times don't match at all, im mostly on in the ${"{slot}"}`, `id be down but i can only play in the ${"{slot}"}, that won't work for practice`],
  busy: [`appreciate it bro, school is killing me rn, can't commit to a team`, `nah im good man, just playing solo q for fun atm. gl with the squad`],
};
const YES = {
  tryout: [`yeah i'm down, let's run a tryout and see how we mesh`, `yo sounds good, let's play some games first and see if it clicks`, `im in for a tryout, just tell me when`],
  direct: [`yeah sure i'm down, no need for a tryout tbh let's just lock the roster and run some cups`, `bet, i've seen enough of ur games. add me to the team and let's go`],
};
const line = (list, rand, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), list[Math.floor(rand() * list.length)]);

/** how likely a yes is, and what speaks most against it */
function chance(r, m) {
  const l = Life.init(r), how = Life.style(m.name), steps = Handles.steps(mmrOf(m)) - Handles.steps(r.mmr2 || r.mmr || 1450);
  const against = [];
  let p = 0.66;
  const add = (n, why) => {
    p += n;
    if (n < 0 && why) against.push([n, why]);
  };
  if (m.stackName && (m.teamRoster?.length || 3) >= 3) add(-0.55, "trio");
  if (steps > 0) add(-0.045 * steps, "higher");
  add(how.slot === (l.preferred || "Evening") ? 0.1 : -0.14, "slot");
  if (![l.role, ...(r.stack || []).map((n) => Life.style(n).role)].includes(how.role)) add(0.08);
  if ((r.friends || []).includes(m.name)) add(0.16 + ((r.friendMeta?.[m.name]?.chem ?? 50) - 50) / 250);
  add(((Number(r.standing?.level) || 1) - 1) * 0.03);
  // somebody far above you never says yes by luck: enough messages would find one
  return { p: Math.max(steps > 2 * ONE_RANK ? 0 : 0.05, Math.min(0.94, p)), why: against.sort((a, b) => a[0] - b[0])[0]?.[1] || "busy", slot: how.slot };
}

/** may this player get the message now? { ok } or { ok: false, message } */
function canAsk(r, m) {
  if (r.club) return { ok: false, message: "A club contract is active." };
  if ((r.stack || []).includes(m.name)) return { ok: false, message: "Already in the team." };
  const until = blockedUntil(r, m.name);
  if (until) return { ok: false, until, message: `Declined · can ask again on ${until}` };
  if (r.life?.tryout) return { ok: false, message: r.life.tryout.name === m.name ? "The tryout is running already." : `Finish the tryout with ${r.life.tryout.name} first.` };
  return { ok: true };
}

/**
 * You have sent the message. Returns { ok, outcome: "declined" | "tryout" | "join", posts } where posts are his answers
 * in the direct messages; "join" is carried out by the caller (discord.js joinStack).
 */
function ask(r, m) {
  const may = canAsk(r, m);
  if (!may.ok) return may;
  const rand = seeded(`recruit:${r.since}:${r.day}:${m.name}`), c = chance(r, m);
  const why = m.club ? "club" : rand() < c.p ? null : c.why;
  if (why) return { ok: true, outcome: "declined", why, until: cool(r, m.name), posts: [line(NO[why], rand, { slot: String(c.slot).toLowerCase() })] };
  const steps = Handles.steps(mmrOf(m)) - Handles.steps(r.mmr2 || r.mmr || 1450);
  if (steps > ONE_RANK) {
    if (r.stack.length >= 2) return { ok: true, outcome: "full", posts: [`id be down tbh but ur roster is full already, hmu when a spot opens`] };
    return { ok: true, outcome: "join", posts: [line(YES.direct, rand)] };
  }
  const how = Life.style(m.name);
  r.life.tryout = {
    name: m.name, playerId: m.playerId ?? null, mmr: mmrOf(m), mmr2: mmrOf(m), mmr3: m.mmr3 || null, mmr1: m.mmr1 || null, peakMmr: m.peakMmr || null, sixRank: m.sixRank || null, role: how.role, slot: how.slot, type: m.type || null,
    since: r.day, until: addDays(r.day, TRYOUT_DAYS), how: null, what: null, games: [], done: false,
  };
  return { ok: true, outcome: "tryout", posts: [line(YES.tryout, rand)] };
}

const target = (t) => (t.how === "watch" ? 1 : t.what === "sixmans" ? 1 : RANKED_GAMES);

/** picks one of the three ways; it can be changed as long as nothing was played */
function choose(r, how, what) {
  const t = r.life?.tryout;
  if (!t || t.done) return { ok: false, message: "This tryout is over." };
  if (t.games.length) return { ok: false, message: "The tryout has begun." };
  if (!["party", "sim", "watch"].includes(how)) return { ok: false, message: "Unavailable" };
  t.how = how;
  t.what = how === "watch" ? null : what === "sixmans" ? "sixmans" : "ranked";
  t.from = r.day;
  return { ok: true };
}

/** a finished game or series of yours: it counts for the tryout when he played on your side */
function played(r, what, mates, result) {
  const t = r.life?.tryout;
  if (!t || t.done || t.how === "watch" || t.what !== what || !mates.some((n) => low(n) === low(t.name))) return false;
  t.games.push({ won: Boolean(result.won), day: r.day, note: result.note || "", ...(result.mine != null ? { mine: result.mine } : {}), ...(result.his != null ? { his: result.his } : {}) });
  if (t.games.length >= target(t)) t.done = true;
  return true;
}

/** the day of somebody you watch, from what he really played: { w, l, mmr, six: { w, l, pts }, steady } */
function watched(r, sessions, series) {
  const t = r.life?.tryout;
  if (!t || t.done || t.how !== "watch" || r.day <= t.from) return false;
  const wl = sessions.map((s) => /^(\d+)W-(\d+)L$/.exec(s.wl || "")).filter(Boolean);
  const w = wl.reduce((n, x) => n + Number(x[1]), 0), lost = wl.reduce((n, x) => n + Number(x[2]), 0);
  const six = series.map((g) => g.players.find((p) => low(p.name) === low(t.name))).filter(Boolean);
  if (!w && !lost && !six.length) return false; // a day off says nothing: the next one counts
  const mmr = Math.round(sessions.reduce((n, s) => n + (Number(s.delta) || 0), 0));
  t.report = {
    day: r.day, w, l: lost, mmr, six: six.length ? { w: six.filter((p) => p.win).length, l: six.filter((p) => !p.win).length, pts: six.reduce((n, p) => n + (p.win ? 26 : -22), 0) } : null,
    steady: w + lost + six.length < 3 ? null : Math.abs(w - lost) <= 1 || w > lost,
  };
  t.done = true;
  return true;
}

/** what a day does: a watched day, a tryout nobody finished */
function day(r, { sessions = [], series = [], gone = false } = {}) {
  const t = r.life?.tryout;
  if (!t) return null;
  if (gone) {
    r.life.tryout = null;
    return { from: t.name, text: `yo sorry man, i got an offer i can't turn down. gl with the squad`, note: t.name + " took another offer" };
  }
  if (watched(r, sessions, series)) return null;
  if (t.until < r.day) {
    r.life.tryout = null;
    if (t.done) return { from: t.name, text: `never heard back after our games so im looking elsewhere, no hard feelings`, note: "No decision on " + t.name + " in time" };
    return { from: t.name, text: `hey seems like the tryout isn't happening, all good. hmu if u wanna queue sometime`, note: "The tryout with " + t.name + " ran out" };
  }
  return null;
}

const GOOD = (t) => (t.how === "watch" ? (t.report?.mmr || 0) + (t.report?.six?.pts || 0) > 0 : t.games.filter((g) => g.won).length * 2 > t.games.length);
const WELCOME = {
  me: [`alright im convinced, welcome to the team bro`, `that was solid. ur in if u want, let's lock it`],
  him: { default: [`let's gooo, won't let u down`, `yesss appreciate it man, when's the first cup`], quiet: [`nice, thanks. ready when u are`], clout: [`LETS GO this roster is gonna be on everyone's radar`], captain: [`bet. i'll set up a practice plan for the week`], loyal: [`means a lot bro, im all in`] },
};
const FAREWELL = {
  me: [`hey thanks for the games but we're going in another direction, no hard feelings`, `appreciate ur time man, i think we keep looking for now. gl with the grind`],
  good: [`fr? we literally won most of those. ok man, ur call`, `ngl bit confusing after those games but alright, gl`],
  bad: [`all good bro gl with the grind`, `yeah fair, wasn't my best. hmu if u change ur mind`],
};
/** your decision: { ok, outcome: "join" | "reserve" | "declined", person, posts: [{ me, text }] } */
function decide(r, choice) {
  const t = r.life?.tryout;
  if (!t) return { ok: false, message: "This tryout is over." };
  const rand = seeded(`tryout:${r.day}:${t.name}:${choice}`), him = WELCOME.him[t.type] || WELCOME.him.default;
  if (choice === "decline") {
    r.life.tryout = null;
    const until = cool(r, t.name);
    return { ok: true, outcome: "declined", until, person: t, posts: [{ me: true, text: line(FAREWELL.me, rand) }, { text: line(t.done && GOOD(t) ? FAREWELL.good : FAREWELL.bad, rand) }] };
  }
  if (!t.done) return { ok: false, message: "Finish the tryout first." };
  if (choice === "reserve") {
    r.life.tryout = null;
    return { ok: true, outcome: "reserve", person: t, posts: [{ me: true, text: `we're full right now but i want u as our sub, u down?` }, { text: `yeah works for me, ping me when u need me` }] };
  }
  if (choice !== "accept") return { ok: false, message: "Unavailable" };
  if (r.stack.length >= 2) return { ok: false, message: "Your 3-man stack is already full." };
  r.life.tryout = null;
  return { ok: true, outcome: "join", person: t, posts: [{ me: true, text: line(WELCOME.me, rand) }, { text: line(him, rand) }] };
}

module.exports = { COOLDOWN, RANKED_GAMES, drafts, chance, canAsk, blockedUntil, ask, choose, played, day, decide, target };
