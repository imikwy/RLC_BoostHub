"use strict";

/**
 * Where the stream chat stands in Rocket League: one of eight spots, and how far it is moved away from it (x and y in
 * percent of the screen). Pure logic for the main part (the settings) and the window (the small screen to drag it on).
 * The same shares as in our BakkesMod plugin (bakkesmod/src/notices.h, stream.cpp), so the picture shows where it lands.
 */
const POSITIONS = ["top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"];
const DEFAULT = "top-left";
/** the furthest it can be moved from its spot, in percent of the screen */
const MAX = 50;

// shares of the screen's height
const EDGE = 0.035;
const UNDER_SCOREBOARD = 0.115;
const ABOVE_BOOST = 0.3;
const ASPECT = 16 / 9;
/** dropped this close to a spot (percent): it snaps to it */
const SNAP = 2;

const between = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const offset = (n) => between(Math.round(Number(n)) || 0, -MAX, MAX);

/** a place with only values the settings take @param {any} p */
function clean(p) {
  const o = p || {};
  return { position: POSITIONS.includes(o.position) ? o.position : DEFAULT, x: offset(o.x), y: offset(o.y) };
}

/** the top left corner of a box of w x h at a spot, all in shares of the screen */
function base(position, w, h) {
  const x = /left$/.test(position) ? EDGE / ASPECT : /right$/.test(position) ? 1 - EDGE / ASPECT - w : (1 - w) / 2;
  const y =
    position === "top-center" ? UNDER_SCOREBOARD
    : /^top/.test(position) ? EDGE
    : /^middle/.test(position) ? (1 - h) / 2
    : position === "bottom-right" ? 1 - ABOVE_BOOST - h
    : 1 - EDGE - h;
  return { x, y };
}

/** the same with the way it is moved; never off the screen */
function place(p, w, h) {
  const c = clean(p);
  const b = base(c.position, w, h);
  return { x: between(b.x + c.x / 100, 0, 1 - w), y: between(b.y + c.y / 100, 0, 1 - h) };
}

/** a box dropped with its corner at x, y: the nearest spot and the way from there */
function at(x, y, w, h) {
  let best = null;
  for (const position of POSITIONS) {
    const b = base(position, w, h);
    const far = Math.hypot((x - b.x) * ASPECT, y - b.y);
    if (!best || far < best.far) best = { position, far, x: (x - b.x) * 100, y: (y - b.y) * 100 };
  }
  const near = Math.abs(best.x) <= SNAP && Math.abs(best.y) <= SNAP;
  return clean({ position: best.position, x: near ? 0 : best.x, y: near ? 0 : best.y });
}

module.exports = { POSITIONS, DEFAULT, MAX, clean, place, at };
// in the game window the files of a plugin share its ctx (there is no require there): ui.js finds this module there
if (typeof ctx === "object" && ctx) ctx.creatorHubSpot = module.exports;
