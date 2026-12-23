// @ts-check
"use strict";

/**
 * The calendar of a career together. One date for everybody; a day ends when everybody who is here has ended it.
 *
 * Everybody has the same button ("End the day"). Nobody is dragged along and nobody can hold the others up for good:
 *   - somebody in a match or a training session is waited for
 *   - once most of those here are done, a countdown runs for the rest; whoever still has a match to play today has
 *     three minutes at least to start it (after that the world plays it)
 *   - who is not here is not waited for (their life goes on when they come back: world.js live)
 *
 *   look(people, o) -> { go, here, done, waiting, until, why }
 */

const COUNTDOWN_MS = 90 * 1000;
/** these hold the day, whatever the countdown says */
const BUSY = new Set(["match", "training"]);
/** for how long at most (a hub that hangs in "match" never stops a career) */
const BUSY_MAX_MS = 25 * 60 * 1000;
const OWES_MS = 20 * 1000;
/** a match of today that nobody has started yet */
const MATCH_MS = 3 * 60 * 1000;

/**
 * @typedef {{ id: string, name: string, online: boolean, done: boolean, doing?: string, since?: number, doneAt?: number, match?: boolean, owes?: number, host?: boolean }} Person match: one of today's is still theirs to play
 * @param {Person[]} people
 * @param {{ now: number, countdown?: number }} o countdown: ms, 0 = wait for everybody
 */
function look(people, o) {
  const here = people.filter((p) => p && p.online);
  const busy = here.filter((p) => BUSY.has(String(p.doing)) && !p.done && o.now - (p.since == null ? o.now : p.since) < BUSY_MAX_MS);
  // done, but the result of their match is still on its way (a few seconds at most)
  if (here.some((p) => p.done && p.owes && o.now - p.owes < OWES_MS)) return { here: here.length, done: here.filter((p) => p.done).length, waiting: [], until: null, go: false, why: "result" };
  const done = here.filter((p) => p.done);
  const waiting = here.filter((p) => !p.done);
  const list = waiting.map((p) => ({ id: p.id, name: p.name, doing: p.doing || "" }));
  const base = { here: here.length, done: done.length, waiting: list, until: /** @type {number|null} */ (null) };
  if (!here.length || !done.length) return { ...base, go: false, why: "nobody" };
  // the host's own match cannot be played by the world (the game stops at it), whoever says they are done
  if (here.some((p) => p.host && p.match)) return { ...base, go: false, why: "match" };
  if (!waiting.length) return { ...base, go: true, why: "all" };
  if (busy.length) return { ...base, go: false, why: "busy" };
  const wait = o.countdown === undefined ? COUNTDOWN_MS : o.countdown;
  const span = wait && waiting.some((p) => p.match) ? Math.max(wait, MATCH_MS) : wait;
  if (!span || done.length * 2 <= here.length) {
    // two people: the one who is done waits for the other, with the countdown too (half is enough for two)
    if (!span || !(here.length === 2 && done.length === 1)) return { ...base, go: false, why: "waiting" };
  }
  // it starts when enough were done, the last one of them
  const from = Math.max(...done.map((p) => p.doneAt || 0));
  const until = from + span;
  return { ...base, until, go: o.now >= until, why: o.now >= until ? "time" : "countdown" };
}

module.exports = { look, COUNTDOWN_MS, MATCH_MS, BUSY, BUSY_MAX_MS };
