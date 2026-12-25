"use strict";

const fs = require("fs");

/**
 * A drill in a Rocket League that runs in fullscreen.
 *
 * The game's drills.js lays its loading screen over Rocket League. Windows minimises a game in (exclusive) fullscreen as
 * soon as another window comes over it, and a drill waits for a game window it can see: it stayed at "Loading the course
 * and getting your car ready" and gave up after three minutes ("Training did not finish loading", PaLeRider), with the
 * car long on its spot. Bringing the game back is not enough, the loading screen minimises it again at once. When the
 * drill opens Rocket League itself it writes "borderless" into the game's settings before; an open one never got that.
 *
 * So the open one is switched to borderless for the drill, live (the engine's "setres"), and back to its own mode after
 * it. While it is switched the hub's own note lies there (drill-display.json, the format of its setup/rl-display.js): if
 * the hub ends in between, it puts the setting back itself at its next start.
 *
 * @param {{
 *   ini: () => string, marker: () => string,
 *   screens: () => { w: number, h: number }[],
 *   send: (cmd: string) => Promise<any>,
 *   running: () => Promise<boolean|null>,
 *   busy: () => boolean,
 *   log: any,
 *   wait?: (ms: number) => Promise<any>, now?: () => number,
 * }} io  ini: Rocket League's TASystemSettings.ini; screens: the monitors in real pixels, the main one first; send: a
 *        command for the engine, fails when Rocket League does not hear it; busy: a drill has the game
 */
module.exports = function makeDisplay(io) {
  const wait = io.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = io.now || Date.now;
  /** what the player had, while it is switched @type {null | { mode: any, since: number, seen: boolean, tryAt: number, said: boolean }} */
  let was = null;
  let working = false;

  const mode = () => {
    try {
      return readMode(fs.readFileSync(io.ini(), "utf8"));
    } catch (e) {
      return null;
    }
  };
  const forget = () => fs.rmSync(io.marker(), { force: true });

  /** before a drill in the open game: true when it was switched now */
  async function prepare() {
    if (was) {
      // the drill before is hardly over: it is borderless still, and stays it
      Object.assign(was, { since: now(), seen: false });
      return false;
    }
    const m = mode();
    if (!m || !m.fullscreen || !(m.w > 0 && m.h > 0)) return false;
    const to = borderlessSize(m, io.screens());
    was = { mode: m, since: now(), seen: false, tryAt: 0, said: false };
    try {
      if (!fs.existsSync(io.marker())) fs.writeFileSync(io.marker(), JSON.stringify({ fullscreen: true, borderless: !!m.borderless }), "utf8");
      await io.send(`setres ${to.w}x${to.h}b`);
    } catch (e) {
      was = null;
      forget();
      io.log.warn("training: Rocket League runs in fullscreen and could not be switched to borderless for the drill:", (e && e.message) || e);
      return false;
    }
    // it writes its settings itself once it has switched
    for (let i = 0; i < 25 && (mode() || m).fullscreen; i++) await wait(100);
    await wait(300);
    if (was) was.since = now();
    io.log.info(`training: Rocket League runs in fullscreen (${m.w}x${m.h}): borderless (${to.w}x${to.h}) for the drill`);
    return true;
  }

  /** every second: the drill is over (or never came), the player gets their fullscreen back */
  async function look() {
    if (!was || working) return;
    if (io.busy()) {
      was.seen = true;
      return;
    }
    if ((!was.seen && now() - was.since < NEVER_CAME_MS) || now() < was.tryAt) return;
    working = true;
    const { mode: m } = was;
    try {
      const open = await io.running();
      if (open === false) {
        // closed meanwhile: into its settings, for its next start
        const text = fs.readFileSync(io.ini(), "utf8");
        const next = withMode(text, m);
        if (next !== text) fs.writeFileSync(io.ini(), next, "utf8");
      } else {
        if (io.busy()) return; // the next drill started while we asked
        await io.send(`setres ${m.w}x${m.h}f`);
      }
      was = null;
      forget();
      io.log.info(`training: Rocket League is back in fullscreen (${m.w}x${m.h})`);
    } catch (e) {
      // not heard (it loads an arena, or it is closing): again in a moment
      was.tryAt = now() + 4000;
      if (!was.said) io.log.warn("training: Rocket League could not be switched back to fullscreen yet:", (e && e.message) || e);
      was.said = true;
    } finally {
      working = false;
    }
  }

  return { prepare, look, switched: () => !!was };
};

/** a drill that was refused is never seen running */
const NEVER_CAME_MS = 10000;

/** the lines of [SystemSettings], the part of the file the game itself runs by: [from, to) */
function section(lines) {
  const from = lines.findIndex((l) => /^\[SystemSettings\]\s*$/i.test(l));
  if (from < 0) return null;
  let to = from + 1;
  while (to < lines.length && !/^\[/.test(lines[to])) to++;
  return [from + 1, to];
}

/** @returns {null | { fullscreen: boolean, borderless: boolean, w: number, h: number }} */
function readMode(text) {
  const lines = String(text).split(/\r?\n/);
  const s = section(lines);
  if (!s) return null;
  const get = (key) => {
    for (let i = s[0]; i < s[1]; i++) {
      const m = /^([A-Za-z]+)=(.*)$/.exec(lines[i]);
      if (m && m[1].toLowerCase() === key) return m[2].trim();
    }
    return "";
  };
  const yes = (key) => /^true$/i.test(get(key));
  return { fullscreen: yes("fullscreen"), borderless: yes("borderless"), w: parseInt(get("resx"), 10) || 0, h: parseInt(get("resy"), 10) || 0 };
}

/** the file's text with this mode in it, everything else as it was */
function withMode(text, m) {
  const lines = String(text).split("\n");
  const s = section(lines.map((l) => l.replace(/\r$/, "")));
  if (!s) return String(text);
  const want = { fullscreen: m.fullscreen ? "True" : "False", borderless: m.borderless ? "True" : "False", resx: String(m.w), resy: String(m.h) };
  for (let i = s[0]; i < s[1]; i++) {
    const x = /^([A-Za-z]+)=[^\r]*(\r?)$/.exec(lines[i]);
    const v = x && want[x[1].toLowerCase()];
    if (x && v != null) lines[i] = `${x[1]}=${v}${x[2]}`;
  }
  return lines.join("\n");
}

/**
 * How big the game is without its frame. Its own size when a monitor has it; a smaller one would be a small window in the
 * middle of the screen, so it fills the main monitor instead.
 */
function borderlessSize(m, screens) {
  const list = (screens || []).filter((s) => s && s.w > 0 && s.h > 0);
  if (!list.length || list.some((s) => s.w === m.w && s.h === m.h)) return { w: m.w, h: m.h };
  return { w: list[0].w, h: list[0].h };
}

Object.assign(module.exports, { readMode, withMode, borderlessSize });
