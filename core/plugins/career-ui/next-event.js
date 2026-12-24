// @ts-check
"use strict";

/**
 * "To next event": the rules for when the calendar stops, without the game (tested in test/career-ui-next-event.test.js).
 *
 * ui.js moves the calendar one day at a time with the game's own step (advanceStep, the same one its "Advance" uses)
 * and asks stopReason() after every day. It stops on:
 *   - any stop of the game itself: the user's match ("matchday"), a drill still running, the end of the season, sacked
 *   - a new message that needs an answer (the game opens it by itself)
 *   - a training that has just become due: a new week's drill (player career), the training ready again (manager)
 *   - MAX_DAYS days without any of these
 *
 * The setting "Bis zum nächsten Termin hält an bei" (nextStop) picks what counts:
 *   both     training and matches (default)
 *   match    matches only: a due training is passed
 *   training training only: matches are simulated on the way (the game's own series sim)
 *   sim      nothing: matches are simulated, trainings passed; only decisions, the season end and the limit stop
 */
const MODES = ["both", "match", "training", "sim"];
const modeOf = (m) => (MODES.includes(m) ? m : "both");
/** does this mode stop when a training becomes due */
const stopsAtTraining = (m) => modeOf(m) === "both" || modeOf(m) === "training";
/** does this mode simulate the user's match and go on */
const simsMatches = (m) => modeOf(m) === "training" || modeOf(m) === "sim";

const MAX_DAYS = 60;

/**
 * What the snapshot says about today's training.
 *   player career: the game's drill week (S.player.week), one drill a week, due until it is done
 *   manager career: the game's training (S.training), ready again some days after the last session
 * @param {any} S the game window's snapshot
 * @returns {{ date: string|null, due: boolean, week: string|null }}
 */
function marks(S) {
  const c = S && S.career;
  const date = c && typeof c.currentDate === "string" ? c.currentDate : null;
  if (S && S.player && S.player.week) return { date, due: !S.player.week.done, week: S.player.week.key || null };
  if (S && S.training) return { date, due: !!S.training.ready, week: null };
  return { date, due: false, week: null };
}

/**
 * A training that was not due when the run started, or a new week's drill.
 * (One that was already due at the start was left on purpose: the run goes past it.)
 * @param {{ due: boolean, week: string|null }} start
 * @param {{ due: boolean, week: string|null }} now
 */
function trainingBecameDue(start, now) {
  if (!now.due) return false;
  if (!start.due) return true;
  return !!now.week && now.week !== start.week;
}

/**
 * Why the run stops after a day, or null to go on.
 * @param {{ start: ReturnType<typeof marks>, now: ReturnType<typeof marks>, prevDate?: string|null, stopped?: string|null, decision?: boolean, days: number, max?: number, mode?: string }} o
 *   prevDate: the date before this day's step; stopped: the game's answer to the step (S.advance.stopped)
 * @returns {null | "match" | "decision" | "training" | "limit" | "stuck" | string} a game stop other than a match keeps its own name
 */
function stopReason(o) {
  const stopped = o.stopped || "day";
  if (stopped === "matchday" || stopped === "match") return "match";
  if (stopped !== "day") return stopped;
  if (o.decision) return "decision";
  if (stopsAtTraining(o.mode) && trainingBecameDue(o.start, o.now)) return "training";
  // the day did not move: nothing more will happen by stepping again
  if (o.days > 0 && o.now.date && o.prevDate === o.now.date) return "stuck";
  if (o.days >= (o.max || MAX_DAYS)) return "limit";
  return null;
}

/**
 * Is the season over? The game's own flag (S.seasonComplete, what its home turns into "Start next season"),
 * or its last advance said so.
 * @param {any} S the game window's state
 */
function seasonOver(S) {
  return !!(S && (S.seasonComplete === true || (S.advance && S.advance.stopped === "season-end")));
}

/**
 * Why a press on Advance did not move the date, for the note under it.
 * Training is only named when the game said a drill is running; the end of the season comes first.
 * @param {{ S?: any, popup?: boolean }} o S: the game window's state after the press; popup: a dialog is open
 * @returns {"season-end" | "decision" | "drill" | "none"}
 */
function stuckReason(o) {
  const S = (o && o.S) || {};
  if (seasonOver(S)) return "season-end";
  if (o && o.popup) return "decision";
  if (S.advance && S.advance.stopped === "drill") return "drill";
  return "none";
}

/** the Road to Pro cup match of today as a key, or null */
const roadKey = (day) => (day && day.eventId != null ? `${day.eventId}:${day.stage}` : null);
/**
 * The game's own "Advance" knows its matches but not the cups of Road to Pro: it ran past the day and the entry was
 * lost. It stops when a cup match has just become due. Pressed again on that day it goes on: that is a decision.
 */
const roadStops = (running, before, now) => Boolean(running && now && now !== before);

/** a note is only shown while it is true: "your training is still running" goes with the training @param {string} note @param {boolean} drill @param {any} S */
const noteNow = (note, drill, S) => (drill && !((S && S.drills) || {}).running ? "" : note);

module.exports = { noteNow, roadKey, roadStops, MAX_DAYS, MODES, modeOf, stopsAtTraining, simsMatches, marks, trainingBecameDue, stopReason, seasonOver, stuckReason };
// in the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.careerNextEvent = module.exports;
