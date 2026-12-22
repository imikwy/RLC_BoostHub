// @ts-check
"use strict";

/** the camera and the car's place, the same in every arena: sky and city on the left, the stands and a goal on the right */
const VIEW = { x: 600, y: -2400, yaw: -42, elevation: 6, fov: 80, zoom: 1, carX: 0.24, carY: 0.24, tint: 0.3 };
/** arenas that need less evening light */
const TINT = { NeoTokyo_Standard_P: 0.15 };

/** @param {string} arena */
const sceneOf = (arena) => ({ ...VIEW, tint: arena in TINT ? TINT[/** @type {keyof typeof TINT} */ (arena)] : VIEW.tint, on: true, map: arena });

/** the main menu must show this long before our arena is loaded: between two maps the game says "menu" too */
const MENU_MS = 4000;
/** an arena that was asked for gets this long before it is asked for again */
const LOAD_MS = 45000;

/**
 * What the plugin in Rocket League gets now.
 * @param {{ alive: boolean, where: string, busy: boolean, asked: boolean, menuFor: number, sentFor: number, fresh: boolean }} s
 *   busy: a match, a drill or a co-op game is running or starting; asked: the hub wants to be seen (back after a series);
 *   menuFor / sentFor: ms in the main menu / since our arena was last asked for; fresh: this run of the game knows us
 * @returns {"" | "scene" | "wait"} "scene": load our arena; "wait": the hub is meant to show, but not over what runs
 */
function next(s) {
  if (!s.alive) return "";
  if (s.busy) return "wait";
  if (s.sentFor < LOAD_MS && s.fresh) return "";
  if (s.where === "menu") return s.menuFor >= MENU_MS ? "scene" : "";
  // after a series the game stands in the arena with the result: only when the hub is asked for
  if (s.where === "offline" && s.asked) return "scene";
  // the hub started again while its arena is still loaded
  if (s.where === "freeplay" && !s.fresh) return "scene";
  return "";
}

module.exports = { VIEW, sceneOf, next, MENU_MS, LOAD_MS };
