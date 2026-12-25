"use strict";

/**
 * From nobody to pro: when the road is done, what it was, and how a pro lives on in the same career.
 *
 * Done means all four: a contract with one of the strongest clubs of the region, the rating and MMR of a pro, a result
 * against pros, and a name in the scene. It happens once (r.proGraduated) and stays, also without a club later.
 */

const { seeded, daysBetween } = require("./logic");
const Circuit = require("./circuit");

const GOALS = { club: 24, clubSmall: 12, ovr: 72, mmr: 1860, place: 16, level: 7 };
const MODEST = { level: 6 }; // enough next to a top 8 of an Open or a Major

/** the best RLCS place that counts for you: with your own team, or with the club you were signed for */
function bestPlace(r) {
  const own = (r.archive || []).filter((a) => a.kind && a.kind !== "qualifier" && a.mode === 3 && a.result?.points).map((a) => a.result.points.place);
  const club = Object.values(r.clubRuns || {}).map((x) => x.place);
  return Math.min(99, r.rlcsBest || 99, ...own, ...club);
}

/** where you stand on the last stretch: [{ id, have, need, met }] */
function goals(r, power, ovr) {
  // the club may play in another region than the one the road began in
  const end = r.club ? ":" + r.club.toLowerCase() : null, of = power?.of || {};
  const key = end && (of[r.region + end] ? r.region + end : Object.keys(of).find((k) => k.endsWith(end)));
  const mine = key ? of[key] : null, region = key ? key.split(":")[0] : r.region;
  const need = ["EU", "NA"].includes(region) ? GOALS.club : GOALS.clubSmall;
  const place = bestPlace(r), level = Number(r.standing?.level) || 1, tier = (r.archive || []).some((a) => a.won && a.tier === "B");
  const best = Math.max(Number(r.mmr2) || 0, Number(r.mmr3) || 0, Number(r.mmr) || 0);
  return [
    { id: "club", have: mine ? mine[1] : null, need, met: Boolean(r.club && mine && mine[1] <= need) },
    { id: "rating", have: Math.round(ovr || 0), need: GOALS.ovr, mmr: best, needMmr: GOALS.mmr, met: (ovr || 0) >= GOALS.ovr && best >= GOALS.mmr },
    { id: "result", have: place < 99 ? place : null, need: GOALS.place, met: place <= GOALS.place || tier },
    { id: "name", have: level, need: GOALS.level, met: level >= (place <= 8 ? MODEST.level : GOALS.level) },
  ];
}

/** the way in numbers, kept with the milestone: the archive forgets old cups */
function story(r, ovr) {
  const wins = (r.archive || []).filter((a) => a.won), known = Object.values(r.life?.links || {}).filter((x) => x.played > 0).sort((a, b) => b.played - a.played);
  const club = Object.values(r.clubRuns || {}).filter((x) => x.place === 1); // won with the club
  const rivals = Object.entries(r.life?.rivals || {}).filter(([, v]) => v.w + v.l >= 2).sort((a, b) => b[1].w + b[1].l - (a[1].w + a[1].l));
  return {
    date: r.day, club: r.club, days: Math.max(0, daysBetween(r.since, r.day)), startMmr: r.startMmr || null, mmr: Math.max(r.mmr2 || 0, r.mmr3 || 0, r.mmr || 0), ovr: Math.round(ovr || 0),
    cups: ((r.cupWins || 0) || wins.length) + club.length, series: r.cupGames || 0, six: r.six?.peakRank || null, place: bestPlace(r) < 99 ? bestPlace(r) : null,
    titles: (r.rlcsTags || []).map((x) => x.title).slice(-4), money: (r.life?.ledger || []).reduce((n, x) => n + (Number(x.amount) || 0), 0),
    mates: known.slice(0, 3).map((x) => x.name), rivals: rivals.slice(0, 2).map(([k]) => k.slice(5)), best: club[club.length - 1]?.title || wins.sort((a, b) => "GDCBAS".indexOf(b.tier) - "GDCBAS".indexOf(a.tier))[0]?.title || null, seen: false,
  };
}

/** checks the milestone; returns the story on the one day it is reached */
function check(r, power, ovr) {
  if (r.proGraduated || !r.club || !goals(r, power, ovr).every((x) => x.met)) return null;
  r.proGraduated = story(r, ovr);
  floor(r);
  return r.proGraduated;
}
/** the pro's career: signed and through. Without a club the scene is open again, the milestone stays */
const active = (r) => Boolean(r?.proGraduated && r.club);

/** a pro queues with pros: nobody sends him back to the amateur lobbies. Called every day and after every series */
function floor(r) {
  if (!r.six) return;
  r.six.floor = active(r) ? "A" : null;
  if (active(r) && !r.six.lobby && ["E", "D", "C", "B"].includes(r.six.rank)) Object.assign(r.six, { rank: "A", points: 1000, wins: 0, losses: 0, streak: 0, peakRank: ["A", "X", "S"].includes(r.six.peakRank) ? r.six.peakRank : "A", calibrated: true });
}

/**
 * Would a pro team play this cup? B-Tier and above: yes. C-Tier: rarely, and hardly ever in a week with the RLCS.
 * Below: no. The answer for a cup stays the same however often you ask. { ok } or { ok: false, message, said }
 */
function wouldPlay(r, e) {
  if (!active(r) || e.kind || !["G", "D", "C"].includes(e.tier)) return { ok: true };
  if (e.tier !== "C") return { ok: false, message: "Open and D-Tier cups are behind your team.", said: `bro we're not playing a ${e.tier === "G" ? "community cup" : "d-tier"} lol, let the young stacks have it` };
  const busy = Circuit.plan(r).events.some((x) => Math.abs(daysBetween(x.start, e.start)) <= 10 && x.mode === 3);
  const rand = seeded(`pro-c:${r.since}:${e.id}`), lan = /LAN|gamescom|Urban/i.test(e.name || "");
  if (rand() < (lan ? 0.45 : 0.16) * (busy ? 0.35 : 1)) return { ok: true };
  return { ok: false, message: "Your teammates do not want to play this C-Tier cup.", said: busy ? `nah man we have the rlcs that week, no way we grind a c-tier on top` : `ngl i'd rather scrim than play that one, let's save it for something bigger` };
}

module.exports = { GOALS, goals, check, active, floor, wouldPlay, bestPlace };
