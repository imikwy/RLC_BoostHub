"use strict";

/**
 * The small windows of the game (a player, a club, an offer, a question) and its old office, in this menu's design.
 * A window stays open behind the page and is never seen: the page is read from it, and a press here presses its button,
 * so what the game or a plugin puts into a window is here without anyone knowing about it. The office (mail, talks) has
 * pages of its own: whoever opens the old one lands there.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe, text } = ig;
  const root = document.querySelector("#modal-root");
  const office = document.querySelector("#office-root");
  /** windows with a screen of their own (match.js, the training page) or with a page here they are sent to */
  const KNOWN = ".ow-preview, .ow-seriessim, .ow-fulltime, .ow-training, .ow-standings, .ow-season, .ow-worldcup, .ow-deal, .ow-x, .fifa-inbox";
  const MOVED = ".fifa-inbox, .ow-deal, .ow-standings, .ow-season, .ow-worldcup, .ow-training";
  const other = () => {
    const el = office && office.querySelector(".office-window[class*='ow-']");
    return el && !el.matches(KNOWN) ? el : null;
  };
  const modal = () => (root && ([...root.querySelectorAll(".modal")].pop() || root.firstElementChild)) || other();
  const words = (el) => (el ? el.textContent : "").replace(/\s+/g, " ").trim();
  const CLOSE = "[data-action='close-modal'], [data-action$='-close'], [data-action='close-office'], .ow-close";

  // ------------------------------------------------------------------ what a window says

  const HEAD = ".pp-head, .club-head";
  const TITLE = "h1, h2, h3, h4, .ev-sechead, .sv-pp-k";
  const PART = [HEAD, TITLE, ".statchips", ".rv-grid", ".rv-verdict", "table", "select", "input", "textarea", "button", "[data-action]"].join(", ");
  /** the window as a flat list of parts, in its own order */
  function read() {
    const box = modal();
    if (!box) return null;
    const bar = box.querySelector(".modal-h, .ow-title");
    const out = /** @type {any[]} */ ([]);
    const walk = (el) => {
      if (el === bar || el.hidden || (el instanceof SVGElement)) return;
      if (el.matches(HEAD)) return void out.push({ k: "head", el });
      if (el.matches(TITLE)) return void out.push({ k: "title", text: words(el) });
      if (el.matches(".statchips")) return void out.push({ k: "chips", list: [...el.children].map((c) => ({ value: words(c.querySelector(".v")), label: words(c.querySelector(".k")) })) });
      // the season's review: the manager's word, and a tile for every number with a line under it
      if (el.matches(".rv-verdict")) return void out.push({ k: "quote", text: words(el.firstChild), by: words(el.querySelector("span")) });
      if (el.matches(".rv-grid")) return void out.push({ k: "tiles", list: [...el.children].map((c) => ({ label: words(c.querySelector(".rv-k")), value: words(c.querySelector(".rv-v")), sub: words(c.querySelector(".rv-n")) })) });
      if (el.matches("table")) return void out.push({ k: "table", el });
      if (el.matches("select, input, textarea")) return void (el.type !== "hidden" && out.push({ k: "field", el }));
      if (el.matches("button, [data-action]")) return void (!el.matches(CLOSE) && words(el) && out.push({ k: "act", el }));
      if (el.children.length && el.querySelector(PART)) return void [...el.childNodes].forEach((n) => (n.nodeType === 1 ? walk(n) : n.nodeType === 3 && n.textContent.trim() && out.push({ k: "line", text: n.textContent.trim() })));
      if (words(el)) out.push({ k: "line", text: words(el) });
    };
    [...(box.querySelector(".modal-b") || box).children].forEach(walk);
    return { title: words(bar) || (out.find((x) => x.k === "title") || { text: "" }).text, parts: out };
  }

  // ------------------------------------------------------------------ the way through several windows: a club, its player, back

  /** what opened the window that shows, and the ones it was opened from */
  let last = /** @type {any} */ (null);
  let trail = /** @type {any[]} */ ([]);
  /** what was pressed last, of anything the game does */
  let did = /** @type {any} */ ({});
  document.addEventListener("click", (e) => {
    const b = /** @type {Element} */ (e.target).closest && /** @type {any} */ (e.target).closest("[data-action]");
    if (!b) return;
    did = { ...b.dataset };
    if (/^(player|club)-detail$/.test(did.action)) last = did;
  }, true);
  const press = (el, deeper) => {
    if (!el.isConnected || el.disabled) return;
    if (deeper && last && root.contains(el)) trail.push(last);
    el.click();
    setTimeout(ig.sync, 40);
  };
  function shut() {
    const box = modal();
    const x = box && box.querySelector(CLOSE);
    if (x) x.click();
    if (root.firstElementChild) safe(() => ctx.game.get("closeModal")(), null);
    if (root.firstElementChild) root.replaceChildren();
  }
  function leave() {
    const to = trail.pop();
    shut();
    if (to) ig.act(to);
    else last = null;
    setTimeout(ig.sync, 40);
  }

  // ------------------------------------------------------------------ drawn

  const tell = (el) => ["input", "change"].forEach((x) => el.dispatchEvent(new Event(x, { bubbles: true })));
  const nameOf = (el) => {
    const own = el.closest("label") || (el.id && modal().querySelector(`label[for="${CSS.escape(el.id)}"]`));
    if (own) return [...own.childNodes].filter((n) => n !== el && !(n.contains && n.contains(el))).map((n) => n.textContent).join(" ").trim();
    return el.getAttribute("aria-label") || el.placeholder || words(el.previousElementSibling);
  };
  function field(el, i) {
    const key = "win/f" + i;
    if (el.type === "checkbox" || el.type === "radio") return ig.row({ key, i, title: nameOf(el), side: el.checked ? ctx.icon("check", 24) : "", on: el.checked, run: () => press(el) });
    const step = (n) => {
      if (el.tagName === "SELECT") {
        const to = el.selectedIndex + n;
        if (to < 0 || to >= el.options.length) return;
        el.selectedIndex = to;
      } else {
        const by = Number(el.step) || 1;
        const v = (Number(el.value) || 0) + n * by;
        el.value = String(Math.max(el.min === "" ? -Infinity : Number(el.min), Math.min(el.max === "" ? Infinity : Number(el.max), v)));
      }
      tell(el);
      show();
    };
    const value = () => (el.tagName === "SELECT" ? words(el.selectedOptions[0]) : el.value);
    if (el.tagName !== "SELECT" && !["number", "range"].includes(el.type)) {
      const copy = /** @type {any} */ (h("input", { class: "w-in", type: "text", value: el.value, placeholder: el.placeholder || "", "data-focus-key": key, oninput: () => ((el.value = copy.value), tell(el)) }));
      return h("div", { class: "g-box" }, h("span", { class: "g-k" }, nameOf(el)), copy);
    }
    const shown = h("b", null, value());
    const show = () => (shown.textContent = value());
    const row = h(
      "button",
      { class: "g-row cr-dial", "data-focus-key": key, disabled: el.disabled || null, onclick: () => step(1) },
      h("span", { class: "g-txt" }, h("b", null, nameOf(el))),
      h("span", { class: "cr-set" }, h("i", { class: "l", onclick: (e) => (e.stopPropagation(), step(-1)) }), shown, h("i", { onclick: (e) => (e.stopPropagation(), step(1)) }))
    );
    /** @type {any} */ (row).igStep = step;
    return row;
  }
  function headOf(el) {
    const img = el.querySelector(".pp-face img, .chat-face img");
    const crest = el.querySelector(".crest");
    const name = words(el.querySelector(".pp-name, .club-name"));
    const subs = /** @type {any[]} */ ([...el.querySelectorAll(".pp-sub, .club-sub, .club-form-row, .fame-head")].map(words).filter(Boolean));
    // the last results: marks in their colour, not letters
    const form = el.querySelector(".club-form-row");
    const at = form ? subs.indexOf(words(form)) : -1;
    if (at >= 0 && /^[WLD\s]+$/.test(subs[at])) subs[at] = h("span", { class: "m-form" }, [...subs[at].replace(/\s/g, "")].map((x) => h("i", { class: x === "W" ? "w" : x === "L" ? "l" : "" })));
    return h("div", { class: "w-head" }, crest ? h("span", { class: "w-pic" }, crest.cloneNode(true)) : ig.photo(img && img.src, "w-pic"), h("div", null, h("b", null, name), subs.map((x) => h("small", null, x))));
  }
  function tableOf(el, id) {
    const heads = [...el.querySelectorAll("thead th")].map((c) => ({ label: words(c), left: c.classList.contains("l") }));
    const rows = [...el.querySelectorAll("tbody tr")].map((r, i) => {
      const go = r.matches("[data-action]") ? r : r.querySelector("[data-action]");
      return { cells: [...r.children].map(words), key: `win/${id}/${i}`, me: r.matches(".me, .mine, .you"), run: go ? () => press(go, true) : null };
    });
    const n = Math.max(heads.length, ...rows.map((r) => r.cells.length));
    // the name gets the room, numbers stay narrow
    const cols = Array.from({ length: n }, (_, i) => ({ label: "", ...heads[i], w: ((heads[i] || { label: "" }).label.length > 9 || rows.some((r) => (r.cells[i] || "").length > 9)) || /spieler|player|name/i.test((heads[i] || { label: "" }).label) ? "1.6fr" : ".8fr" }));
    return ig.panel(null, ig.table(cols, rows));
  }
  const ICON = { bench: "users", release: "forward", pick: "edit" };
  function draw(el) {
    const w = read();
    if (!w) return;
    const left = /** @type {any[]} */ ([]);
    const right = /** @type {any[]} */ ([]);
    let into = left;
    let box = /** @type {any} */ (null);
    let k = 0;
    const lines = (node) => {
      if (!box) into.push((box = ig.panel(null)));
      box.append(node);
    };
    const acts = w.parts.filter((x) => x.k === "act");
    const main = acts.find((x) => x.el.classList.contains("primary")) || acts.find((x) => !x.el.matches("[data-pf-more]")); // ("show all" stands in the middle of the page)
    for (const x of w.parts) {
      if (x.k === "head") lines(headOf(x.el));
      else if (x.k === "chips") lines(h("div", { class: "w-chips" }, x.list.map((c) => h("div", null, h("b", null, c.value), h("small", null, c.label)))));
      else if (x.k === "quote") lines(h("div", { class: "w-quote" }, h("p", null, x.text), x.by ? h("small", null, x.by) : null));
      else if (x.k === "tiles") {
        right.push(h("div", { class: "g-panel g-glass w-tiles" }, x.list.map((c) => h("div", null, h("small", null, c.label), h("b", null, c.value), c.sub ? h("em", null, c.sub) : null))));
        box = null;
      } else if (x.k === "title") {
        if (x.text === w.title) continue;
        into = right;
        box = null;
        right.push(h("div", { class: "g-hd" }, x.text));
      } else if (x.k === "table") {
        into = right;
        box = null;
        right.push(tableOf(x.el, "t" + k++));
      } else if (x.k === "line") lines(ig.line(x.text));
      else if (x.k === "field") (box = null), into.push(field(x.el, k++));
      else {
        box = null;
        const d = x.el.dataset;
        const b = ig.btn2("win/a" + k++, ICON[/** @type {keyof typeof ICON} */ (d.sv || d.ppPhoto)] || null, words(x.el), () => press(x.el));
        if (x.el.disabled) /** @type {any} */ (b).disabled = true;
        if (x === main) b.setAttribute("data-focus-default", "1");
        into.push(b);
      }
    }
    el.classList.toggle("g-two", !!right.length);
    el.append(ig.head(w.title, "", leave, L("Zurück", "Back")));
    el.append(h("div", { class: "g-left" }, ig.scroll("win/l", left)));
    // (a profile with its history has wide tables: the right side gets the room the left one leaves)
    const past = modal().querySelector(".pf");
    if (right.length) el.append(h("div", { class: ["g-right", past && "w-past"] }, ig.scroll("win/r", right)));
  }
  ig.screens.set("win/modal", {
    shot: "page",
    mid: 0.05,
    cls: "w",
    sig: () => {
      const box = modal();
      return box ? box.textContent + [...box.querySelectorAll("button, select, input")].map((x) => /** @type {any} */ (x).disabled).join() : "";
    },
    draw,
    back: leave,
    action(a) {
      const f = /** @type {any} */ (ctx.focus.current);
      if ((a !== "left" && a !== "right") || !f || !f.igStep) return false;
      f.igStep(a === "right" ? 1 : -1);
      return true;
    },
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });
  ig.modalFront = () => (modal() ? "win/modal" : "");

  // ------------------------------------------------------------------ the old office, the paper of an offer, the big table

  /** such a window of the game is open: closed again, and its page here opens instead */
  function moveOffice() {
    const deal = office && office.querySelector(".ow-deal");
    if (deal) {
      const { pid } = did;
      const x = /** @type {any} */ (deal.querySelector("[data-action='deal-close']"));
      if (!x) return;
      x.click();
      trail = [];
      if ((ig.career() || {}).mode === "player") return ig.toContract();
      return pid == null ? ig.openPage("hub.transfers") : ig.toPlayer(Number(pid));
    }
    // the season (also the duels, they are in its list of events), the World Cup, the training: opened from a mail
    const to = office && [[".ow-standings, .ow-season", "hub.season", "events"], [".ow-worldcup", "hub.season", "cup"], [".ow-training", "career-ui.training", ""]].find(([sel]) => office.querySelector(sel));
    if (to) {
      RLC.shell.onLeaveOverlay();
      return ig.openPage(to[1], to[2]);
    }
    const el = office && office.querySelector(".office-window.fifa-inbox");
    if (!el || !ig.toMail) return;
    const g = ctx.game;
    const tab = safe(() => g.get("officeTab"), "");
    const mail = safe(() => g.get("inboxOpenId"), null);
    const who = safe(() => g.get("ccWith"), null);
    g.set("officeOpen", false);
    g.render();
    if (tab === "chat") ig.toTalk(who);
    else ig.toMail(mail);
  }

  let queued = false;
  const seen = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!modal()) trail = [];
      safe(moveOffice, null);
      ig.sync();
    });
  };
  if (root) new MutationObserver(seen).observe(root, { childList: true, subtree: true, characterData: true });
  // Y opens and closes: the frame around it changes (its key hints, what is behind it)
  if (office) new MutationObserver(() => !!office.querySelector(".ow-x") !== document.documentElement.classList.contains("ig-y") && ig.sync()).observe(office, { childList: true });
  if (office) new MutationObserver(() => (other() || office.querySelector(MOVED)) && seen()).observe(office, { childList: true });
};
