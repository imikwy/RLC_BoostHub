"use strict";

/**
 * Controller focus for the whole window: the core frame (shadow DOM) and the game's own screens.
 * Moves like a console menu: up/down/left/right picks the nearest thing in that direction.
 *
 * Where it looks, in this order:
 *   1. the avatar menu, when open
 *   2. a dialog of the game, when one is open
 *   3. the header and tabs, plus the open page or the game screen below
 */

const SEL = [
  "button:not([disabled])",
  "[data-action]",
  "a[href]",
  "input:not([type=hidden]):not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
  ".clickable",
].join(",");

class FocusNav {
  constructor({ shell }) {
    this.shell = shell;
    this.current = null;
    this.signature = null;
    document.addEventListener(
      "focusin",
      (e) => {
        const t = e.composedPath()[0];
        if (t && t.nodeType === 1 && t !== document.body) this.mark(t, false);
      },
      true
    );
    document.addEventListener("pointerdown", () => this.unmark(), true);
  }

  /**
   * With keys or a pad, something is always selected: when the screen changes and the selected thing is gone,
   * pick the screen's first thing, so the first press already moves.
   */
  ensure() {
    // a game window closed: go back to what opened it (the tile, the player), not to the first thing
    const modal = this.modalNow();
    const closed = !!this.modalWas && !modal;
    this.modalWas = modal;
    if (this.pointer) return;
    const active = deepActive();
    if (active && active.matches && active.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, [contenteditable]")) return;
    if (closed && this.outside) {
      const all = this.candidates();
      const again = findSig(all, this.outside);
      if (again) {
        this.mark(again, true, true);
        return;
      }
    }
    // (a screen that slides in is not "visible" for the first moments: .ig-screen.in)
    if (this.current && this.current.isConnected && (visible(this.current) || this.current.closest(".ig-screen.in")) && this.areas().some((a) => a.contains(this.current))) return;
    const all = this.candidates();
    if (!all.length) return;
    if (this.resolveCurrent(all)) return;
    this.mark(this.firstIn(all), true);
  }

  /** fn(el) runs when keys or a pad select something */
  onMark(fn) {
    if (!this.markers) this.markers = new Set();
    this.markers.add(fn);
    return () => this.markers.delete(fn);
  }

  setPointer(on) {
    this.pointer = on;
    if (!on) this.ensure();
  }

  /**
   * A dialog of a plugin outside the core's overlays: it gets the controller focus until the returned
   * function is called or it leaves the page. Dialogs stack; the newest one wins.
   * @param {Element} el
   */
  pushModal(el) {
    this.modals = (this.modals || []).filter((x) => x.isConnected);
    this.modals.push(el);
    this.unmark();
    setTimeout(() => this.ensure(), 0);
    return () => {
      this.modals = (this.modals || []).filter((x) => x !== el && x.isConnected);
      this.unmark();
      setTimeout(() => this.ensure(), 0);
    };
  }

  /** extra places to look (the game's dialogs), set by the career skin */
  setModalFinder(fn) {
    this.findModal = fn;
  }

  /** the game's window that takes the selection; none while a screen of ours stands in for it ("win/...") */
  modalNow() {
    const front = this.findFront ? this.findFront() : null;
    if (front && front.dataset && String(front.dataset.screen).startsWith("win/")) return null;
    return this.findModal ? this.findModal() : null;
  }

  setGameRoot(fn) {
    this.findGameRoot = fn;
  }

  /** fn() gives the element that takes the whole screen now (its things are the only ones to select), or null */
  setFront(fn) {
    this.findFront = fn;
  }

  /**
   * Where a screen starts for the controller: when a screen opens and nothing on it is selected yet, the first
   * thing matching one of these selectors is picked (the big "Play match" tile, not the first player card).
   * Newer rules come first. Every page can also mark its own start with data-focus-default.
   * @param {string} selector
   */
  preferStart(selector) {
    if (!this.starts) this.starts = [];
    this.starts.unshift(String(selector));
    return () => {
      this.starts = (this.starts || []).filter((x) => x !== selector);
    };
  }

  areas() {
    const s = this.shell;
    // a list to choose from is in front of the window its field is in
    if (s.pickerOpen) return [s.picker];
    // a core overlay is above everything
    const over = this.overlays ? this.overlays.top() : null;
    if (over) return [over];
    const mine = (this.modals || []).filter((x) => x.isConnected);
    if (mine.length) return [mine[mine.length - 1]];
    if (s.menuOpen) return [s.menuEl || s.dropdown];
    const modal = this.modalNow();
    if (modal) return [modal];
    // a screen of a plugin in front of everything else (the menu inside Rocket League)
    const front = this.findFront ? this.findFront() : null;
    if (front) return [front];
    const list = [];
    if (!s.chromeEl.classList.contains("hidden")) list.push(s.chromeEl);
    if (s.page) list.push(s.pageEl);
    else {
      const game = this.findGameRoot ? this.findGameRoot() : document.getElementById("app");
      if (game) list.push(game);
    }
    return list;
  }

  candidates() {
    const out = [];
    for (const area of this.areas()) {
      // scroll areas that take keyboard focus (tabindex) are not things to select
      for (const el of area.querySelectorAll(SEL)) if (!el.classList.contains("rlc-bumper") && !el.closest(".rlc-no-focus") && visible(el) && !isPane(el)) out.push(el);
    }
    // a drawing that does the same as a button (the regions of a world map and their buttons): only the button
    const plain = new Set(out.filter((el) => !(el instanceof SVGElement)).map((el) => sig(el)));
    return out.filter((el) => !(el instanceof SVGElement) || !plain.has(sig(el)));
  }

  move(direction) {
    const all = this.candidates();
    if (!all.length) return false;
    let cur = this.resolveCurrent(all);
    if (!cur) {
      this.mark(this.firstIn(all), true);
      return true;
    }
    const a = cur.getBoundingClientRect();
    // left/right stays where it is (header or screen): from a button on the screen it never jumps up into the tabs
    const chrome = this.shell.chromeEl;
    const inChrome = chrome.contains(cur);
    const sideways = direction === "left" || direction === "right";
    // the screen first: up from a card goes to what is above it on the screen (the hero's buttons, a small icon)
    // and reaches the header only when nothing on the screen is above any more (left/right never change area)
    const pick = (sameArea) => {
      let best = null;
      let bestScore = Infinity;
      for (const el of all) {
        if (el === cur || el.contains(cur) || cur.contains(el)) continue;
        if (sameArea && chrome.contains(el) !== inChrome) continue;
        const r = el.getBoundingClientRect();
        const score = distance(a, r, direction);
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }
      return best;
    };
    let best = pick(true);
    if (!sideways) {
      // up/down: something straight above in the header beats something far off to the side on the screen
      // (and when nothing is straight above on the screen, the nearest wins, the header included)
      const other = pick(false);
      if (!best) best = other;
      else if (other && other !== best && crossGap(a, best.getBoundingClientRect(), direction) > 0) {
        const ro = other.getBoundingClientRect();
        if (crossGap(a, ro, direction) === 0 || distance(a, ro, direction) < distance(a, best.getBoundingClientRect(), direction)) best = other;
      }
    }
    if (!best) {
      // nothing further down (or up): scroll what is around, so long texts can be read
      if (!sideways) return scrollStep(scrollerOf(cur), direction === "down" ? 1 : -1);
      return false;
    }
    this.mark(best, true);
    return true;
  }

  /** the element to start from when nothing is focused: the content, not the header */
  firstIn(all) {
    const s = this.shell;
    const content = all.filter((el) => !s.chromeEl.contains(el));
    const pool = content.length ? content : all;
    // the screen's own start: a page's data-focus-default, then the rules (preferStart)
    for (const sel of ["[data-focus-default]", ...(this.starts || [])]) {
      const hit = pool.find((el) => safeMatches(el, sel) || safeMatches(el, sel + " *"));
      if (hit) return hit;
    }
    const active = pool.find((el) => el.classList && (el.classList.contains("active") || el.classList.contains("picked"))) || null;
    if (active) return active;
    return pool.slice().sort((x, y) => {
      // a field to type in only when there is nothing else: the keys for the next section would be typed into it
      const f = Number(typesIn(x)) - Number(typesIn(y));
      if (f) return f;
      const a = x.getBoundingClientRect();
      const b = y.getBoundingClientRect();
      return a.top - b.top || a.left - b.left;
    })[0];
  }

  resolveCurrent(all) {
    if (this.current && this.current.isConnected && all.includes(this.current)) return this.current;
    if (this.signature) {
      const again = findSig(all, this.signature);
      if (again) {
        this.mark(again, true);
        return again;
      }
    }
    return null;
  }

  confirm() {
    const all = this.candidates();
    const cur = this.resolveCurrent(all);
    if (!cur) return false;
    if (cur.tagName === "INPUT" && cur.type === "color") return cur.click(), true;
    if (cur.tagName === "SELECT" || (cur.tagName === "INPUT" && cur.type !== "checkbox" && cur.type !== "radio")) {
      cur.focus();
      return true;
    }
    // SVG shapes (map regions) have no click(): send a real click event instead
    if (typeof cur.click === "function") cur.click();
    else cur.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    return true;
  }

  /**
   * @param {boolean} [focus]   also give it keyboard focus and scroll it into view
   * @param {boolean} [still]   do not scroll (coming back to a thing that is on screen already)
   */
  mark(el, focus, still) {
    if (!el) return;
    if (this.current && this.current !== el) this.current.classList.remove("rlc-gp-focus", "gp-focus");
    this.current = el;
    this.signature = sigOf(el, this.candidatesQuiet());
    // remember the last thing outside the game's windows, to come back to it when the window closes
    const modal = this.modalNow();
    if (!inShadow(el) && (!modal || !modal.contains(el))) this.outside = this.signature;
    el.classList.add(inShadow(el) ? "gp-focus" : "rlc-gp-focus");
    if (focus && this.markers) for (const fn of this.markers) safeRun(fn, el);
    if (focus) {
      if (!el.matches("button, a[href], input, select, textarea, [tabindex]")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
      if (!still) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  /** candidates without side effects (for signatures) */
  candidatesQuiet() {
    try {
      return this.candidates();
    } catch (e) {
      return [];
    }
  }

  unmark() {
    if (this.current) this.current.classList.remove("rlc-gp-focus", "gp-focus");
    this.current = null;
    this.signature = null;
  }

  /** is the current element inside the given area? */
  isIn(area) {
    return !!(this.current && area && area.contains(this.current));
  }
}

/** does this element take letters? @param {any} el */
function typesIn(el) {
  return el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|range|button|submit|color)$/i.test(el.type));
}

function safeMatches(el, sel) {
  try {
    return !!(el.matches && el.matches(sel));
  } catch (e) {
    return false;
  }
}

function safeRun(fn, el) {
  try {
    fn(el);
  } catch (e) {
    console.error(e);
  }
}

function deepActive() {
  let a = document.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

function inShadow(el) {
  return el.getRootNode() instanceof ShadowRoot;
}

/** a big plain area (a page that scrolls), focusable only so the keyboard can scroll it */
function isPane(el) {
  if (el.matches("button, a[href], input, select, textarea, [data-action], [role=button], .clickable")) return false;
  const r = el.getBoundingClientRect();
  return r.width * r.height > window.innerWidth * window.innerHeight * 0.35;
}

function visible(el) {
  if (!el.getClientRects().length) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const st = getComputedStyle(el);
  return st.visibility !== "hidden" && st.pointerEvents !== "none" && Number(st.opacity) > 0.05;
}

/** what an element is, so it can be found again after the game redraws its screen */
function sig(el) {
  const d = el.dataset || {};
  if (el.getAttribute("data-focus-key")) return "k:" + el.getAttribute("data-focus-key");
  if (d.action) return "a:" + JSON.stringify(d);
  return "t:" + el.tagName + ":" + (el.className && String(el.className).replace(/\b(rlc-gp-focus|gp-focus|active|on|sel|selected)\b/g, "").replace(/\s+/g, " ").trim()) + ":" + (el.textContent || "").trim().slice(0, 40);
}

/** the signature plus which one of the same kind it is (four tiles that all say "see-all" are told apart) */
function sigOf(el, all) {
  const base = sig(el);
  let n = 0;
  for (const x of all) {
    if (x === el) break;
    if (sig(x) === base) n++;
  }
  return base + "#" + n;
}

function findSig(all, signature) {
  const cut = signature.lastIndexOf("#");
  const base = signature.slice(0, cut);
  const n = Number(signature.slice(cut + 1)) || 0;
  const same = all.filter((x) => sig(x) === base);
  return same[Math.min(n, same.length - 1)] || null;
}

/** the nearest element around el that scrolls up/down (or the page's main scroll area) */
function scrollerOf(el) {
  for (let x = el; x && x !== document.documentElement; x = x.parentElement || (x.getRootNode && x.getRootNode().host)) {
    if (x.nodeType !== 1) continue;
    const st = getComputedStyle(x);
    if (/(auto|scroll)/.test(st.overflowY) && x.scrollHeight > x.clientHeight + 4) return x;
  }
  return null;
}

/** scroll one step; false when it cannot go further */
function scrollStep(el, dir) {
  if (!el) return false;
  const before = el.scrollTop;
  el.scrollBy({ top: dir * Math.max(120, el.clientHeight * 0.45), behavior: "smooth" });
  const max = el.scrollHeight - el.clientHeight;
  return dir > 0 ? before < max - 1 : before > 0;
}

/**
 * The biggest thing that scrolls in a window or screen (for the right stick when nothing is selected inside it).
 * @param {Element} root
 */
function mainScroller(root) {
  if (!root) return null;
  let best = null;
  let bestArea = 0;
  const all = [root, ...root.querySelectorAll("*")];
  for (const x of all) {
    if (x.scrollHeight <= x.clientHeight + 4 && x.scrollWidth <= x.clientWidth + 4) continue;
    const st = getComputedStyle(x);
    if (!/(auto|scroll)/.test(st.overflowY + st.overflowX)) continue;
    const r = x.getBoundingClientRect();
    const area = r.width * r.height;
    if (area > bestArea && r.width > 0 && r.height > 0) {
      best = x;
      bestArea = area;
    }
  }
  return best;
}

const ON = /(^|\s)(active|on|sel|selected|is-active|current|picked)(\s|$)/;

/**
 * Rows of tabs on screen (a row of buttons, one of them switched on), top to bottom.
 * Used for L1/R1 and L2/R2 inside the game's windows.
 * @param {Element} root
 * @returns {{ el: Element, items: HTMLElement[], index: number }[]}
 */
function tabGroups(root) {
  if (!root) return [];
  const byParent = new Map();
  for (const el of root.querySelectorAll("button, [data-action], [role=tab]")) {
    if (!visible(el) || el.closest("svg")) continue;
    const p = el.parentElement;
    if (!p) continue;
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(el);
  }
  const out = [];
  for (const [parent, list] of byParent) {
    // a row marked as not for the controller (a post's like / repost buttons) is no row of tabs
    if (parent.closest(".rlc-no-focus")) continue;
    const items = list.filter((x) => x.parentElement === parent);
    if (items.length < 2 || items.length > 16) continue;
    const on = items.findIndex((x) => ON.test(x.className) || x.getAttribute("aria-selected") === "true");
    if (on < 0) continue;
    // one row, side by side, similar sizes: tabs (not a list, not a grid of cards)
    const rects = items.map((x) => x.getBoundingClientRect());
    const top = rects[0].top;
    if (!rects.every((r) => Math.abs(r.top - top) < 14)) continue;
    if (rects.some((r) => r.height > 90 || r.width > 420)) continue;
    out.push({ el: parent, items, index: on, top, left: rects[0].left });
  }
  return out.sort((a, b) => a.top - b.top || a.left - b.left);
}

/** how far apart two boxes are across the direction (0 when they overlap: in one row or one column) */
function crossGap(a, b, dir) {
  return dir === "left" || dir === "right" ? Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)) : Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
}

/** distance in a direction; things that line up with the current one win */
function distance(a, b, dir) {
  const horizontal = dir === "left" || dir === "right";
  let along;
  if (dir === "right") along = b.left - a.right;
  else if (dir === "left") along = a.left - b.right;
  else if (dir === "down") along = b.top - a.bottom;
  else along = a.top - b.bottom;
  // only what really lies that way: a few pixels of overlap (cards that touch), never something beside or behind
  // (a small icon above the right edge of a card is not "to the right" of it)
  if (along < -4) return Infinity;
  along = Math.max(0, along);
  const gap = crossGap(a, b, dir);
  // left/right only within the row: a box that shares no height with this one is not beside it
  if (horizontal && gap > 0) return Infinity;
  const centre = horizontal ? Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) : Math.abs(a.left + a.width / 2 - (b.left + b.width / 2));
  return along + gap * 3 + centre * 0.15;
}

module.exports = { FocusNav, SEL, tabGroups, mainScroller, scrollerOf, distance };
