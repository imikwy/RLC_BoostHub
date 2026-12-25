// @ts-check
"use strict";

/** arenas that are dark already: half the evening light */
const DARK = new Set(["NeoTokyo_Standard_P", "UF_Night_P", "Beach_Night_P"]);
/** "auto": another arena every time one is loaded anyway (the hub starts, a match is over) */
const ARENAS = ["Paname_Dusk_P", "UtopiaStadium_Dusk_P", "Beach_Night_P", "EuroStadium_Dusk_P", "NeoTokyo_Standard_P", "FF_Dusk_P", "UF_Night_P", "Stadium_Foggy_P"];

const CORAL = "#ff6a52";
/**
 * The places of the menu. Every part of it has its own spot in the arena, its own view and its own light; the stage
 * (car, platform, camera) is there after a short blink. The car itself only moves when it drives ("go", "in"). at: the spot, to: what the camera looks at behind it (the
 * goals stand at y -5120, blue, and 5120, orange; the walls at x -4096 and 4096: always look across the arena, a wall
 * close behind the car is a grey picture; no spot on a boost pad); elevation, fov, zoom (.55-1.9), far (times the
 * distance, for a view over the whole arena); carX, carY: where the car stands in the picture (-1..1 from the
 * middle); front: how far the car is turned away from the camera; tint and ink: how dark it gets away from the car,
 * and in which colour; glow: the platform's light; ms: the flight; sway: how much the picture breathes; orbit: degrees
 * per second around the car; ball (0/1), ballX, ballB: the ball beside the car, units to its right and behind it.
 */
const PLACES = {
  // before the career
  title: { at: [0, -3300], to: [-250, 5120], elevation: 3, fov: 66, zoom: 0.78, carX: 0.3, carY: 0.34, front: 28, tint: 0.34, ink: "#1a0a2c", glow: CORAL, ms: 2600, sway: 1.6, orbit: 0, ball: 1, ballX: -330, ballB: 520 },
  menu: { at: [-2500, 2700], to: [900, -5120], elevation: 5, fov: 74, zoom: 0.86, carX: 0.3, carY: 0.26, front: 34, tint: 0.3, ink: "#0a1236", glow: "#8f7bff", ms: 2200, sway: 1.2 },
  arena: { at: [0, 0], to: [-3000, -2200], elevation: 17, fov: 88, zoom: 1.1, far: 2.2, carX: 0.3, carY: 0.3, front: 60, tint: 0.24, ink: "#0a1236", glow: "#8f7bff", ms: 2200, sway: 1.4, orbit: 1.6, ball: 1, ballX: 420, ballB: 420 },
  club: { at: [2600, -1700], to: [-2300, 5120], elevation: 9, fov: 76, zoom: 1.1, carX: 0.52, carY: 0.3, front: 40, tint: 0.42, ink: "#0b1a33", glow: "#5fc8ff", ms: 1700, sway: 0.8 },
  // the career's home and the way to a match
  home: { at: [600, -2400], to: [-2100, -5400], elevation: 6, fov: 80, zoom: 1, carX: 0.24, carY: 0.24, front: 35, tint: 0.3, ink: "#0a1236", glow: "#59c8ff", ms: 1700, sway: 1 },
  play: { at: [0, -1900], to: [0, 5120], elevation: 3, fov: 72, zoom: 0.8, carX: 0.02, carY: 0.3, front: 158, tint: 0.26, ink: "#2c0d10", glow: CORAL, ms: 1700, sway: 0.7, ball: 1, ballX: 120, ballB: 1100 },
  ranked: { at: [1500, 380], to: [-4096, 100], elevation: 6, fov: 70, zoom: 1.45, carX: -0.03, carY: 0.3, front: 36, tint: 0.3, ink: "#241040", glow: CORAL, ms: 1800, sway: 0.8, ball: 1, ballX: 60, ballB: 520 },
  search: { at: [0, 0], to: [-4096, 100], elevation: 3, fov: 64, zoom: 0.8, carX: 0, carY: 0.26, front: 24, tint: 0.5, ink: "#2c0d10", glow: CORAL, ms: 1900, sway: 0.6, orbit: 9 },
  versus: { at: [420, 1500], to: [0, -5120], elevation: 4, fov: 66, zoom: 1.3, carX: -0.5, carY: 0.5, front: -38, tint: 0.3, ink: "#1a0a2c", glow: "#59b8ff", ms: 1500, sway: 0.4, ball: 1, ballX: 390, ballB: 420 },
  won: { at: [0, 2300], to: [500, -5120], elevation: 2, fov: 68, zoom: 0.8, carX: 0, carY: 0.44, front: 20, tint: 0.3, ink: "#2c1604", glow: "#ffc94f", ms: 1500, sway: 1, orbit: 5, ball: 1, ballX: -240, ballB: 420 },
  lost: { at: [2300, -3300], to: [-2600, 4200], elevation: 14, fov: 78, zoom: 1.35, carX: 0, carY: 0.42, front: 150, tint: 0.6, ink: "#0a1424", glow: "#6d86ad", ms: 1900, sway: 0.5 },
  training: { at: [0, 3300], to: [220, -5120], elevation: 5, fov: 78, zoom: 0.95, carX: 0.1, carY: 0.3, front: 165, tint: 0.28, ink: "#06281f", glow: "#4fe0b0", ms: 1800, sway: 0.8, ball: 1, ballX: -300, ballB: 700 },
  // the career's parts
  career: { at: [2500, -2700], to: [-1700, 5120], elevation: 6, fov: 76, zoom: 0.96, carX: 0.34, carY: 0.26, front: 44, tint: 0.34, ink: "#2a1606", glow: "#f0b653", ms: 1700, sway: 0.9 },
  team: { at: [2500, 1500], to: [-4096, -900], elevation: 11, fov: 84, zoom: 1.15, far: 1.3, carX: 0.32, carY: 0.3, front: 50, tint: 0.3, ink: "#07203a", glow: "#5f9bff", ms: 1800, sway: 1 },
  garage: { at: [1300, 3300], to: [-2300, -5120], elevation: 6, fov: 52, zoom: 0.72, carX: 0.06, carY: 0.14, front: 52, tint: 0.9, ink: "#05070d", glow: "#f4f7ff", ms: 1900, sway: 0.4, orbit: 0 },
  // the camera goes around the standing car: turn
  garageSide: { at: [1300, 3300], to: [-2300, -5120], turn: -38, elevation: 4, fov: 50, zoom: 0.66, carX: 0.06, carY: 0.12, front: 90, tint: 0.9, ink: "#05070d", glow: "#f4f7ff", ms: 1100, sway: 0.3 },
  garageRear: { at: [1300, 3300], to: [-2300, -5120], turn: -96, elevation: 8, fov: 54, zoom: 0.78, carX: 0.06, carY: 0.14, front: 148, tint: 0.9, ink: "#05070d", glow: "#f4f7ff", ms: 1200, sway: 0.4 },
  garageTop: { at: [1300, 3300], to: [-2300, -5120], turn: 6, elevation: 21, fov: 50, zoom: 0.68, carX: 0.06, carY: 0.1, front: 46, tint: 0.9, ink: "#05070d", glow: "#f4f7ff", ms: 1100, sway: 0.3 },
  cups: { at: [-900, -2700], to: [700, -5120], elevation: 7, fov: 78, zoom: 1, carX: 0.28, carY: 0.28, front: 30, tint: 0.32, ink: "#2a1c04", glow: "#ffc94f", ms: 1800, sway: 0.9, ball: 1, ballX: -300, ballB: 640 },
  money: { at: [-2600, -2900], to: [2100, 5120], elevation: 5, fov: 72, zoom: 0.9, carX: 0.32, carY: 0.26, front: 60, tint: 0.38, ink: "#04251a", glow: "#5fd38d", ms: 1800, sway: 0.8 },
  social: { at: [-1500, 1500], to: [4096, 300], elevation: 4, fov: 74, zoom: 0.92, carX: 0.3, carY: 0.3, front: 26, tint: 0.34, ink: "#2a0a33", glow: "#e36bff", ms: 1800, sway: 1.2 },
  stats: { at: [0, 0], to: [2600, 4600], elevation: 22, fov: 82, zoom: 1.2, far: 1.7, carX: 0.34, carY: 0.24, front: 70, tint: 0.36, ink: "#061c30", glow: "#74dcec", ms: 1900, sway: 0.8, orbit: 1.2 },
  settings: { at: [-1300, 3300], to: [2400, -5120], elevation: 9, fov: 78, zoom: 1.15, carX: 0.56, carY: 0.3, front: 40, tint: 0.5, ink: "#0b1220", glow: "#9fb4cc", ms: 1600, sway: 0.6 },
  page: { at: [-900, -1500], to: [4096, 1300], elevation: 9, fov: 80, zoom: 1.2, carX: 0.46, carY: 0.34, front: 46, tint: 0.4, ink: "#0a1236", glow: "#59c8ff", ms: 1600, sway: 0.9 },
};
/** the spot and the camera's side in the plugin's numbers @type {Record<string, any>} */
const SHOTS = Object.fromEntries(Object.entries(PLACES).map(([id, { at, to, turn, ...s }]) => [id, { x: at[0], y: at[1], yaw: Math.round((Math.atan2(to[0] - at[0], at[1] - to[1]) * 1800) / Math.PI) / 10 + (turn || 0), ...s }]));
const VIEW = SHOTS.menu;

/** @param {any} s @param {string} arena */
const lit = (s, arena) => ({ ...s, tint: Math.round(s.tint * (DARK.has(arena) ? 0.6 : 1) * 100) / 100 });
/** a shot for the plugin, null for a name nobody knows @param {any} p @param {string} arena */
function shotOf(p, arena) {
  const s = p && Object.hasOwn(SHOTS, String(p.name)) ? SHOTS[p.name] : null;
  if (!s) return null;
  const glow = /^#[0-9a-f]{6}$/i.test(String(p.glow || "")) ? String(p.glow) : s.glow;
  // mid: a panel stands on both sides, the car keeps to the gap between them (a little smaller)
  const mid = p.mid ? { carX: typeof p.mid === "number" ? Math.max(-0.4, Math.min(0.4, p.mid)) : 0.04, zoom: Math.min(1.9, Math.max(s.zoom, 0.9) * 1.42), ball: 0 } : {};
  return { t: "shot", ...lit(s, arena), ...mid, glow, in: p.in ? 1 : 0 };
}

/** the arena after the last one @param {string} set the setting @param {string} last */
const arenaAfter = (set, last) => (set !== "auto" ? set : ARENAS[(ARENAS.indexOf(last) + 1) % ARENAS.length]);

/** @param {string} arena */
const sceneOf = (arena) => ({ ...lit(VIEW, arena), on: true, map: arena });

/** the main menu must show this long before our arena is loaded: between two maps the game says "menu" too */
const MENU_MS = 4000;
/** just opened, nothing was played yet: its menu is its menu */
const FIRST_MS = 300;
/** an arena that was asked for gets this long before it is asked for again */
const LOAD_MS = 45000;

/**
 * What the plugin in Rocket League gets now.
 * @param {{ alive: boolean, where: string, busy: boolean, asked: boolean, menuFor: number, sentFor: number, fresh: boolean, first?: boolean, left?: boolean }} s
 *   busy: a match, a drill or a co-op game is running or starting; asked: the hub wants to be seen (back after a series);
 *   menuFor / sentFor: ms in the main menu / since our arena was last asked for; fresh: this run of the game knows us;
 *   first: this run of the game has not had anything from us yet; left: a drill of ours is over, and the game still
 *   stands where it was
 * @returns {"" | "scene" | "wait"} "scene": load our arena; "wait": the hub is meant to show, but not over what runs
 */
function next(s) {
  if (!s.alive) return "";
  if (s.busy) return "wait";
  if (s.sentFor < LOAD_MS && s.fresh) return "";
  if (s.where === "menu") return s.menuFor >= (s.first ? FIRST_MS : MENU_MS) ? "scene" : "";
  // after a series the game stands in the arena with the result: only when the hub is asked for
  if (s.where === "offline-match" && (s.asked || s.left)) return "scene";
  // the hub started again while its arena is still loaded; or a drill is over: Rocket League stays open after it, in a
  // free play nobody asked for, and without this the player was stuck there with no menu
  if (s.where === "freeplay" && (!s.fresh || s.left)) return "scene";
  return "";
}

module.exports = { VIEW, SHOTS, ARENAS, shotOf, arenaAfter, sceneOf, next, MENU_MS, LOAD_MS };
