"use strict";

/**
 * The update notice at the bottom left, above the button bar: what BoostHub's updater (boot/self-update.js) is
 * doing. Searching, downloading with its progress, "ready: restart", and after a restart "updated to x".
 * Nothing shows while there is nothing to say (automatic updates off, up to date, developer install).
 *
 * The same state is in RLC.state.selfUpdate for the settings page (its banner reaches the controller too).
 */

const CSS = `
.rlc-upd { position: fixed; left: var(--rlc-pad-x, 56px); bottom: calc(var(--rlc-hints-h, 50px) + 10px); z-index: 4;
  display: flex; align-items: center; gap: 12px; min-width: 240px; max-width: 440px; padding: 10px 12px 10px 14px;
  border-radius: 14px; background: rgba(16,18,23,.92); border: 1px solid var(--rlc-line, rgba(255,255,255,.08));
  box-shadow: 0 10px 30px rgba(0,0,0,.35); color: var(--rlc-text, #eef0f4); font-size: 13px; pointer-events: auto;
  transition: opacity .25s ease, transform .25s ease; }
.rlc-upd.hidden { opacity: 0; transform: translateY(8px); pointer-events: none; }
.rlc-upd-ico { flex: none; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(229,180,83,.14); color: var(--rlc-gold, #e5b453); font-weight: 800; font-size: 14px; }
.rlc-upd-ico.spin { border: 2px solid rgba(229,180,83,.25); border-top-color: var(--rlc-gold, #e5b453); background: none;
  animation: rlc-upd-spin .9s linear infinite; }
.rlc-upd-ico.ok { background: rgba(70,200,130,.15); color: #5bd49a; }
.rlc-upd-ico.bad { background: rgba(235,90,90,.15); color: #f07a7a; }
@keyframes rlc-upd-spin { to { transform: rotate(360deg); } }
.rlc-upd-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rlc-upd-text b { font-weight: 750; font-size: 13.5px; }
.rlc-upd-text span { color: var(--rlc-text-dim, #a9afbb); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rlc-upd-bar { height: 4px; margin-top: 5px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
.rlc-upd-bar i { display: block; height: 100%; width: 0; border-radius: 3px; background: linear-gradient(90deg, #dca947, #f0c773); transition: width .3s ease; }
.rlc-upd-btn { flex: none; height: 30px; padding: 0 13px; border: 0; border-radius: 9px; font: inherit; font-weight: 750; font-size: 12.5px;
  background: linear-gradient(180deg, #f0c773, #dca947); color: var(--rlc-gold-ink, #1b1406); cursor: pointer; }
.rlc-upd-btn.ghost { background: rgba(255,255,255,.07); color: var(--rlc-text, #eef0f4); }
.rlc-upd-btn:hover { filter: brightness(1.08); }
/* the menu inside Rocket League: its own glass, at the top like its other messages */
:host-context(html.rlc-ingame) .rlc-upd { left: 50%; bottom: auto; top: 34px; max-width: 760px; margin: 0; padding: 14px 18px; translate: -50% 0; border: 1.5px solid rgba(146,178,208,.42); border-radius: 10px; background: linear-gradient(180deg, rgba(38,52,71,.97), rgba(20,29,43,.97)); font-family: Bahnschrift, "Segoe UI", sans-serif; }
:host-context(html.rlc-ingame) .rlc-upd-text b { font-size: 20px; font-weight: 550; } :host-context(html.rlc-ingame) .rlc-upd-text span { font-size: 16.5px; }
:host-context(html.rlc-ingame) .rlc-upd-btn { height: 42px; padding: 0 18px; border-radius: 8px; font-size: 17px; font-weight: 550; text-transform: uppercase; background: linear-gradient(180deg, #ff9a78, #ff6a58); color: #2b1210; }
:host-context(html.rlc-ingame) .rlc-upd-btn.ghost { background: rgba(120,150,185,.18); color: #eef3f9; } :host-context(html.rlc-ingame) .rlc-upd-ico { color: #ff9a78; } :host-context(html.rlc-ingame) .rlc-upd-bar i { background: linear-gradient(90deg, #ff9a78, #ff6a58); }
.rlc-lite .rlc-upd { transition: none; }
.rlc-lite .rlc-upd-ico.spin { animation: none; }
`;

const L = (de, en) => ({ de, en });

/** "3.4 MB" @param {number} n */
function mb(n) {
  const v = (Number(n) || 0) / 1048576;
  return v >= 10 ? `${v.toFixed(0)} MB` : v >= 0.1 ? `${v.toFixed(1)} MB` : `${Math.max(1, Math.round((Number(n) || 0) / 1024))} KB`;
}

/**
 * What the notice says for a state; null: nothing to show. Pure, for the tests.
 * @param {any} s the updater's state @param {{ dismissed?: string|null, lastNone?: boolean }} [seen]
 */
function noticeFor(s, seen = {}) {
  if (!s) return null;
  if (s.applied && s.applied.version) {
    if (s.applied.ok)
      return {
        icon: "ok",
        title: L(`BoostHub ${s.applied.version} ist installiert`, `BoostHub ${s.applied.version} is installed`),
        text: L(`Aktualisiert von ${s.applied.from}`, `Updated from ${s.applied.from}`),
        auto: 9000,
        seen: true,
      };
    return {
      icon: "bad",
      title: L(`Update ${s.applied.version} ging nicht`, `Update ${s.applied.version} failed`),
      text: L("Alles ist wie vorher. Es wird später nochmal versucht.", "Everything is as before. It is tried again later."),
      auto: 12000,
      seen: true,
    };
  }
  const key = `${s.phase}:${s.version || ""}`;
  if (seen.dismissed === key) return null;
  switch (s.phase) {
    case "checking":
      return { icon: "spin", title: L("Suche nach Updates …", "Looking for updates …"), text: L(`BoostHub ${s.current}`, `BoostHub ${s.current}`) };
    case "none":
      return seen.lastNone ? { icon: "ok", title: L("BoostHub ist aktuell", "BoostHub is up to date"), text: L(`Version ${s.current}`, `Version ${s.current}`), auto: 3500 } : null;
    case "available":
      return {
        icon: "↓",
        title: L(`BoostHub ${s.version} ist da`, `BoostHub ${s.version} is out`),
        text: partsText(s),
        button: { label: L("Laden", "Download"), action: "selfUpdate.download" },
        close: true,
      };
    case "downloading": {
      const pct = s.bytes ? Math.min(100, Math.round((s.done / s.bytes) * 100)) : 0;
      return { icon: "spin", title: L(`Update ${s.version} wird geladen · ${pct} %`, `Downloading update ${s.version} · ${pct} %`), text: partsText(s), progress: pct };
    }
    case "ready":
      return {
        icon: "✓",
        title: L(`Update ${s.version} ist bereit`, `Update ${s.version} is ready`),
        text: L("Kommt beim nächsten Start, oder jetzt neu starten", "Goes in at the next start, or restart now"),
        button: { label: L("Neu starten", "Restart"), action: "selfUpdate.restart" },
        close: true,
      };
    case "error":
      return { icon: "bad", title: L("Update-Suche ging nicht", "Update check failed"), text: L(String(s.error || ""), String(s.error || "")), auto: 8000, close: true };
    default:
      return null;
  }
}

/** "Ranked, Bots · 1.2 MB" @param {any} s */
function partsText(s) {
  const parts = Array.isArray(s.parts) ? s.parts : [];
  const names = parts.length > 3 ? `${parts.slice(0, 3).join(", ")} +${parts.length - 3}` : parts.join(", ");
  const size = s.bytes ? mb(s.bytes) : "";
  return L([names, size].filter(Boolean).join(" · "), [names, size].filter(Boolean).join(" · "));
}

/**
 * @param {any} RLC the window API @param {any} shell @param {any} events the window's event bus
 */
function setupUpdatePill(RLC, shell, events) {
  const { h } = RLC.dom;
  const t = RLC.t;
  const css = document.createElement("style");
  css.textContent = CSS;
  const box = h("div", { class: "rlc-upd hidden", role: "status" });
  shell.hudRoot.append(css, box);

  let state = null;
  let dismissed = null;
  let lastNone = false;
  let timer = null;

  const draw = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const n = noticeFor(state, { dismissed, lastNone });
    if (!n) {
      box.classList.add("hidden");
      return;
    }
    box.textContent = "";
    const ico = h("div", { class: ["rlc-upd-ico", n.icon === "spin" && "spin", n.icon === "ok" && "ok", n.icon === "bad" && "bad"] }, n.icon === "spin" ? "" : n.icon === "ok" ? "✓" : n.icon === "bad" ? "!" : n.icon);
    const text = h("div", { class: "rlc-upd-text" }, h("b", null, t(n.title)), n.text ? h("span", null, t(n.text)) : null);
    if (typeof n.progress === "number") {
      const bar = h("i");
      bar.style.width = `${n.progress}%`;
      text.append(h("div", { class: "rlc-upd-bar" }, bar));
    }
    box.append(ico, text);
    if (n.button) {
      box.append(
        h(
          "button",
          {
            class: "rlc-upd-btn",
            onclick: () => RLC.invoke("core", n.button.action).catch((e) => RLC.ui.toast(t("core.error", { msg: String(e.message || e).replace(/^locked:\s*/, "") }), "error")),
          },
          t(n.button.label)
        )
      );
    }
    if (n.close) {
      box.append(
        h(
          "button",
          {
            class: "rlc-upd-btn ghost",
            "aria-label": t(L("Ausblenden", "Hide")),
            onclick: () => {
              dismissed = `${state.phase}:${state.version || ""}`;
              draw();
            },
          },
          "✕"
        )
      );
    }
    box.classList.remove("hidden");
    if (n.auto) {
      timer = setTimeout(() => {
        if (n.seen) {
          state = { ...state, applied: null };
          RLC.invoke("core", "selfUpdate.seen").catch(() => {});
        } else if (state && state.phase === "none") lastNone = false;
        else dismissed = `${state.phase}:${state.version || ""}`;
        draw();
      }, n.auto);
    }
  };

  const take = (s) => {
    if (!s) return;
    const prev = state && state.phase;
    // "up to date" only right after a check this session, and only briefly
    lastNone = s.phase === "none" && prev === "checking";
    state = s;
    RLC.state.selfUpdate = s;
    draw();
  };

  events.on("core:selfUpdate", take);
  RLC.invoke("core", "selfUpdate.state").then(take, () => {});
}

module.exports = { setupUpdatePill, noticeFor };
