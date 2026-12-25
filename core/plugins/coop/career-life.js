// @ts-check
"use strict";

/**
 * Co-op, step 3: a career for every player of the team (docs/plans/coop-career.md). The pure parts, for main.js and
 * the tests:
 *
 *   readyOf(status, o)        what a friend is doing now, for the party's calendar: ready | training | match | away
 *   waiting(friends)          the party's online friends who hold the calendar, with why
 *   cleanFace(img)            a party picture as it may travel: a small data URL (jpeg, png, webp), or null
 *   trainPlayer(p, xp, bar)   a friend's training XP onto their player, with the game's numbers (xpBar)
 *   room(day, date, cap)      the day's training record of a friend, and what is left of their limit
 *   comeAlong(state, ...)     the host changed clubs: which friends move with them, and who makes room
 */

/** a friend, for the party's calendar */
const READY = ["ready", "training", "match", "away", "off"];
/** the largest picture we take (a 64 px jpeg is about 3 KB as a data URL) */
const FACE_MAX = 16000;

/**
 * What the friend is doing now: in a match (their Rocket League in one, or a co-op match of ours), training (free
 * play counts for their player), away (they said they are not ready), else ready. Without a game: ready (the
 * calendar does not wait for a closed Rocket League).
 * @param {any} status our BakkesMod plugin's status (where: menu | freeplay | offline | online | ...)
 * @param {{ inMatch?: boolean, away?: boolean }} [o]
 */
function readyOf(status, o = {}) {
  if (o.inMatch) return "match";
  const s = status || {};
  // the menu inside Rocket League stands in free play itself (its car on the stage): that is no training
  if (s.alive && s.where === "freeplay" && !(s.ingame === true && s.showroom === true)) return "training";
  if (s.alive && (s.where === "offline-match" || s.where === "offline" || s.where === "online") && s.over !== true) return "match";
  if (o.away) return "away";
  return "ready";
}

/**
 * The friends who hold the calendar now: online, in the party, not ready.
 * @param {{ name: string, online: boolean, ready?: string }[]} friends
 */
function waiting(friends) {
  return friends.filter((f) => f && f.online && f.ready && f.ready !== "ready" && f.ready !== "off").map((f) => ({ name: f.name, why: f.ready }));
}

/** a party picture as it may travel and be shown: a data URL of a small jpeg, png or webp; null otherwise */
function cleanFace(img) {
  if (typeof img !== "string" || img.length > FACE_MAX) return null;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(img) ? img : null;
}

/**
 * A friend's training XP onto their player: the progress to the next point grows by xp / (the XP the game asks for
 * that point at this rating), a full point is a rating point, up to the career's cap. The potential is only raised
 * (to the rating), never lowered: the player still develops towards it the game's own way.
 * @param {any} p the player
 * @param {number} xp
 * @param {{ of: number, max: number }} bar the game's xpBar for that player: XP to the next point, the rating's cap
 * @returns {number} the rating points won
 */
function trainPlayer(p, xp, bar) {
  if (!p || !(xp > 0) || !bar || !(bar.of > 0)) return 0;
  const before = Number(p.rating) || 0;
  const max = Number(bar.max) > 0 ? Number(bar.max) : 99;
  let prog = (Number(p.strengthProgress) || 0) + xp / bar.of;
  let rating = before;
  while (prog >= 1 && rating < max) {
    rating++;
    prog -= 1;
  }
  if (rating >= max) prog = Math.min(prog, 0);
  p.rating = rating;
  p.strengthProgress = Math.max(0, prog);
  if (p.ratingExact != null && p.ratingExact < rating) p.ratingExact = rating;
  if (Number(p.potential) < rating) p.potential = rating;
  return rating - before;
}

/**
 * A friend's training day: the record for that date (a new day starts empty) and what is left of the limit.
 * @param {{ date: string, xp: number } | null | undefined} day
 * @param {string} date
 * @param {number} cap
 */
function room(day, date, cap) {
  const d = day && day.date === date ? day : { date, xp: 0 };
  return { day: d, left: Math.max(0, cap - (Number(d.xp) || 0)) };
}

/**
 * The host moved to the club `to`: the friends (their players' ids) who were at the old club go with them. A squad has
 * `max` places (0: no limit): when it is full, its weakest other player leaves, never the host or a friend.
 * @param {any} state @param {number} before the host's old club @param {any} to the new one
 * @param {number[]} friends @param {number} max
 * @param {number[]} [only] of the friends, the ones who move (all by default); the others only never make room
 * @returns {{ pid: number, out: number | null }[]} one step per friend, in order
 */
function comeAlong(state, before, to, friends, max, only) {
  const players = (state && state.players) || [];
  const of = (id) => players.find((p) => p && Number(p.id) === Number(id)) || null;
  const people = new Set([state.userPlayerId, ...friends].map(Number));
  let size = (to.playerIds || []).length;
  const spare = (to.playerIds || [])
    .map(of)
    .filter((p) => p && !people.has(Number(p.id)))
    .sort((a, b) => (Number(a.rating) || 0) - (Number(b.rating) || 0));
  const steps = [];
  for (const pid of only || friends) {
    const p = of(pid);
    if (!p || p.retired || p.teamId !== before) continue;
    const out = max && size >= max ? spare.shift() || null : null;
    if (!out) size++;
    steps.push({ pid: Number(pid), out: out ? out.id : null });
  }
  return steps;
}

module.exports = { READY, FACE_MAX, readyOf, waiting, cleanFace, trainPlayer, room, comeAlong };
