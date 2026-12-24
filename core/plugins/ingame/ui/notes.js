"use strict";

/**
 * One place and one look for every message: bottom right (css/select.css). What BoostHub says, what a plugin says, what
 * the game itself says in its own bar, and what the updater has: all of them become cards of the same list.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { L, t, text } = ig;
  const shell = RLC.shell;
  const KIND = { error: "bad", bad: "bad", danger: "bad", warn: "bad", ok: "ok", success: "ok" };

  // ------------------------------------------------------------------ short messages

  let last = "";
  let lastAt = 0;
  let stays = 0;
  /** @param {any} message @param {string} [kind] */
  function say(message, kind) {
    const what = message && message.nodeType ? message.textContent : String(text(message) || "");
    if (!what.trim()) return;
    // the same thing again while it is still to be read (pressed twice, or the game and a plugin both say it): once
    if (what === last && Date.now() - lastAt < stays) return;
    last = what;
    lastAt = Date.now();
    const k = KIND[/** @type {keyof typeof KIND} */ (kind || "")] || "";
    stays = Math.max(k === "bad" ? 7000 : 0, Math.min(12000, 2800 + what.length * 45));
    shell.overlays.notify({ title: what, kind: k, plain: true, timeout: stays });
  }
  shell.toast = say;

  // ------------------------------------------------------------------ the game's own bar

  /** sentences the game has only in English */
  const SAID = [[/^Rocket League (was )?closed while the hub was not running/i, L("Rocket League wurde geschlossen, während der Hub nicht lief. Das unterbrochene Spiel zählt nicht.", "Rocket League was closed while the hub was not running. The interrupted game does not count.")]];
  const bar = document.querySelector("#toast-root");
  if (bar) {
    const seen = new WeakSet();
    const look = () => {
      for (const el of bar.children) {
        if (seen.has(el)) continue;
        seen.add(el);
        const what = (el.textContent || "").replace(/\s+/g, " ").trim();
        const known = SAID.find(([x]) => /** @type {RegExp} */ (x).test(what));
        say(known ? t(known[1]) : what, (Object.keys(KIND).find((k) => el.classList.contains(k)) || ""));
      }
    };
    new MutationObserver(look).observe(bar, { childList: true });
    look();
  }

  // the game's line while a match starts ("Rocket League is open. Waiting for BakkesMod ..."). An older RL Career Hub
  // never takes it down again when Rocket League was only opened, not a match. This menu is drawn inside Rocket League:
  // without a match that starts there is nothing left to wait for
  const line = document.querySelector("#statusbar");
  if (line)
    setInterval(() => {
      const c = ig.career();
      const starts = !!c && c.pendingMatch != null;
      line.classList.toggle("ig-stale", !starts && !line.classList.contains("err"));
      document.documentElement.classList.toggle("ig-line", !line.classList.contains("hidden") && !line.classList.contains("ig-stale"));
      // what the game says there in English only
      const span = line.querySelector("span");
      const known = span && SAID.find(([x]) => /** @type {RegExp} */ (x).test((span.textContent || "").trim()));
      if (span && known && span.textContent !== t(known[1])) span.textContent = t(known[1]);
    }, 400);

  // ------------------------------------------------------------------ updates

  // RL Career Hub itself was updated and BoostHub still runs on the older one: the settings page with that button is not in this menu
  RLC.invoke("core", "update.check").then((/** @type {any} */ u) => {
    if (!u || !u.available) return;
    shell.overlays.notify({
      kicker: "RL Career Hub",
      title: t(L("RL Career Hub {version} ist installiert, BoostHub läuft noch auf {current}.", "RL Career Hub {version} is installed, BoostHub still runs on {current}."), { version: u.available, current: RLC.gameVersion || "?" }),
      timeout: 30000,
      action: { label: L("Jetzt aktualisieren", "Update now"), run: () => RLC.invoke("core", "update.run").catch((/** @type {any} */ e) => say(String((e && e.message) || e), "error")) },
    });
  }, () => {});

  /** @type {any} */ let card = null;
  let told = "";
  const press = (action) => () => RLC.invoke("core", action).catch((e) => say(String((e && e.message) || e).replace(/^locked:\s*/, ""), "error"));
  const update = (s) => {
    if (!s) return;
    const key = `${s.phase}:${s.version || ""}`;
    if (key === told) return;
    const was = told;
    told = key;
    if (card) card.close();
    card = null;
    const v = { v: s.version || "" };
    const kicker = L("Update", "Update");
    if (s.phase === "ready") card = shell.overlays.notify({ kicker, title: t(L("BoostHub {v} ist bereit", "BoostHub {v} is ready"), v), text: L("Kommt beim nächsten Start, oder jetzt.", "Goes in at the next start, or now."), timeout: 20000, action: { label: L("Neu starten", "Restart"), run: press("selfUpdate.restart") } });
    else if (s.phase === "available" && !s.auto) card = shell.overlays.notify({ kicker, title: t(L("BoostHub {v} ist da", "BoostHub {v} is out"), v), timeout: 20000, action: { label: L("Laden", "Download"), run: press("selfUpdate.download") } });
    else if (s.phase === "error" && was) say(s.error, "error");
  };
  RLC.events.on("core:selfUpdate", update);
  RLC.invoke("core", "selfUpdate.state").then(update, () => {});

  // a question that closes gives the selection back to the button it came from (not to the start of the page)
  const overlays = RLC.shell.overlays;
  const show = overlays.show.bind(overlays);
  overlays.show = (/** @type {any} */ def = {}) => {
    const was = /** @type {any} */ (ctx.focus.current);
    const key = was && was.getAttribute && was.getAttribute("data-focus-key");
    return show({
      ...def,
      onClose: (/** @type {any} */ v) => {
        const at = was && was.isConnected ? was : key && ig.root.querySelector(`.ig-screen:not(.out) [data-focus-key="${CSS.escape(key)}"]`);
        if (at && !ctx.input.pointer) ctx.focus.mark(at, true);
        if (def.onClose) def.onClose(v);
      },
    });
  };
};
