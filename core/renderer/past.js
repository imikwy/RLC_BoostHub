"use strict";

/**
 * The finished seasons of the open career, whole. The game keeps them in the save but gives its window only a line for
 * each (season, first and last day): the archive and the world stats would know nothing before this season. They ask
 * here; what is missing is fetched from the game once (window.hub.getSeasonHistory) and "changed" says when it came.
 *
 * past.career(S) -> the snapshot's career with every season that is here already; the same object until something new came
 */
function createPast({ fetch, changed, log, now = Date.now }) {
  /** @type {Map<string, any>} the seasons that came, by save, season and last day */
  let whole = new Map();
  /** @type {WeakMap<object, { n: number, value: any }>} */
  const merged = new WeakMap();
  let save = "";
  let busy = false;
  let wait = 0; // no new try before this (a match is running: the game answers nobody)

  const isWhole = (h) => !!h && Array.isArray(h.teams);
  const keyOf = (h) => `${h.season}|${h.endDate || ""}`;

  async function load(mine, missing) {
    busy = true;
    let came = 0;
    try {
      for (const h of missing) {
        const r = await fetch(h.season);
        if (mine !== save) return; // another career was opened meanwhile
        if (!r || !r.ok || !isWhole(r.record)) {
          wait = now() + 5000;
          break;
        }
        whole.set(keyOf(h), r.record);
        came++;
      }
    } catch (e) {
      wait = now() + 5000;
      if (log) log.warn("an earlier season could not be read: " + (e && e.message));
    } finally {
      busy = false;
    }
    if (came && mine === save) changed();
  }

  return {
    career(S) {
      const c = S && S.career;
      const list = c && Array.isArray(c.seasonHistory) ? c.seasonHistory : [];
      const short = list.filter((h) => h && h.season != null && !isWhole(h));
      if (!short.length) return c || null;
      const id = `${S.saveId || ""}|${c.startDate || ""}|${c.userPlayerId ?? ""}`;
      if (id !== save) {
        save = id;
        whole = new Map();
        wait = 0;
      }
      const missing = short.filter((h) => !whole.has(keyOf(h)));
      if (missing.length && !busy && now() >= wait) load(id, missing);
      const was = merged.get(c);
      if (was && was.n === whole.size) return was.value;
      const value = whole.size ? { ...c, seasonHistory: list.map((h) => (h && !isWhole(h) && whole.get(keyOf(h))) || h) } : c;
      merged.set(c, { n: whole.size, value });
      return value;
    },
    /** another career, or this one was changed from outside (a backup, the editor) */
    reset() {
      save = "";
      whole = new Map();
      wait = 0;
    },
  };
}

module.exports = { createPast };
