"use strict";

/**
 * The card for the access code (settings, "Early access"): one field, and what came of it. The code is tried and kept
 * by the updater (boot/self-update.js); the update it opens is then fetched like any other, with its progress here.
 */

const L = (de, en) => ({ de, en });

/** what the card says after a try, or about the code that is there @param {any} s the updater's state @param {string} why */
function lineOf(s, why) {
  if (why === "format") return ["bad", L("So sieht kein BoostHub-Code aus. Er beginnt mit BH.", "That does not look like a BoostHub code. It starts with BH.")];
  if (why === "wrong") return ["bad", L("Dieser Code öffnet keine Version. Prüf die Schreibweise.", "This code does not open any version. Check the spelling.")];
  if (why === "net") return ["bad", L("GitHub ist gerade nicht erreichbar. Versuch es gleich nochmals.", "GitHub cannot be reached right now. Try again in a moment.")];
  if (!s || !s.access) return ["", L("Du bekommst alle Versionen, die für jeden da sind.", "You get every version that is there for everybody.")];
  if (s.access.ok === null) return ["ok", L("Code gespeichert. Sobald es eine Version dafür gibt, kommt sie von selbst.", "Code saved. As soon as there is a version for it, it comes by itself.")];
  const v = { v: s.version || "" };
  if (s.phase === "checking") return ["ok", L("Code stimmt. Suche die Version …", "The code is right. Looking for the version …")];
  if (s.phase === "available" || s.phase === "downloading") return ["ok", fill(L("Code stimmt. BoostHub {v} wird geladen …", "The code is right. Downloading BoostHub {v} …"), v)];
  if (s.phase === "ready") return ["ok", fill(L("BoostHub {v} ist geladen und kommt beim nächsten Start.", "BoostHub {v} is downloaded and goes in at the next start."), v)];
  if (s.phase === "error") return ["bad", fill(L("Laden ging nicht: {e}", "The download failed: {e}"), { e: s.error || "" })];
  return ["ok", fill(L("Dein Code ist aktiv. Du hast die neuste Version ({c}).", "Your code is active. You have the newest version ({c})."), { c: s.current })];
}
const fill = (/** @type {any} */ x, /** @type {any} */ v) => Object.fromEntries(Object.entries(x).map(([k, s]) => [k, String(s).replace(/\{(\w)\}/g, (m, n) => (v[n] == null ? m : v[n]))]));

/** @param {any} RLC the window's API */
function openAccessCard(RLC) {
  const { h } = RLC.dom;
  const t = RLC.t;
  let state = RLC.state.selfUpdate || null;
  let why = "";
  let busy = false;
  let typed = "";
  /** @type {any} */ let box = null;

  const say = h("p", { class: "rlc-acc-say", role: "status" });
  const bar = h("i", { class: "rlc-acc-bar", hidden: true }, h("i"));
  const act = h("div", { class: "rlc-acc-act" });
  const field = h("input", {
    class: "rlc-input rlc-acc-in",
    type: "text",
    placeholder: "BH-XXXX-XXXX-XXXX",
    maxlength: "64",
    autocomplete: "off",
    spellcheck: "false",
    "data-focus-key": "access/code",
    "data-focus-default": "1",
    oninput: () => (typed = field.value),
  });
  const mine = h("div", { class: "rlc-acc-mine" });

  const draw = () => {
    const a = state && state.access;
    const [cls, text] = busy ? ["", L("Prüfe den Code …", "Checking the code …")] : lineOf(state, why);
    say.className = `rlc-acc-say ${cls}`;
    say.textContent = t(text);
    const loading = !!a && !busy && !why && (state.phase === "downloading" || state.phase === "available");
    bar.hidden = !loading;
    bar.firstChild.style.width = `${loading && state.bytes ? Math.min(100, (state.done / state.bytes) * 100) : 0}%`;
    field.hidden = !!a;
    mine.hidden = !a;
    mine.textContent = a ? a.code : "";
    const button = (key, label, kind, run) => h("button", { class: `rlc-btn ${kind}`, "data-focus-key": `access/${key}`, disabled: busy ? true : null, onclick: run }, t(label));
    act.replaceChildren(
      ...[
        a ? null : button("go", L("Code prüfen", "Check the code"), "primary", go),
        a && state.phase === "ready" ? button("restart", L("Jetzt neu starten", "Restart now"), "primary", () => RLC.invoke("core", "selfUpdate.restart").catch(fail)) : null,
        a && state.phase === "error" ? button("again", L("Nochmals versuchen", "Try again"), "primary", () => RLC.invoke("core", "selfUpdate.check").then(() => RLC.invoke("core", "selfUpdate.download")).catch(() => {})) : null,
        // the code is active and the hub shows in its own window: the way to the menu inside Rocket League is here too
        a && state.phase !== "ready" && toMenu() ? button("menu", toMenu().title, state.phase === "error" ? "ghost" : "primary", () => (box.close(null), toMenu().toGame())) : null,
        a ? button("forget", L("Code entfernen", "Remove the code"), "ghost", forget) : null,
        button("close", L("Schliessen", "Close"), "ghost", () => box.close(null)),
      ].filter(Boolean)
    );
  };
  /** the in-game menu's plugin, in the hub's own window, for a tester (plugins/ingame/ui/switch.js); else null */
  const toMenu = () => (RLC.ingameMenu && RLC.ingameMenu.tester() ? RLC.ingameMenu : null);
  const fail = (/** @type {any} */ e) => RLC.ui.toast(t("core.error", { msg: String((e && e.message) || e).replace(/^locked:\s*/, "") }), "error");
  async function go() {
    if (busy) return;
    busy = true;
    why = "";
    draw();
    try {
      const r = await RLC.invoke("core", "selfUpdate.code", { code: typed });
      state = r.state;
      why = r.ok ? "" : r.why;
    } catch (e) {
      fail(e);
    }
    busy = false;
    draw();
    if (why) field.focus();
  }
  async function forget() {
    state = await RLC.invoke("core", "selfUpdate.forget").catch((e) => (fail(e), state));
    typed = field.value = "";
    why = "";
    draw();
  }
  field.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    void go();
  });

  const off = RLC.events.on("core:selfUpdate", (/** @type {any} */ s) => {
    if (!s || busy) return;
    state = s;
    draw();
  });
  box = RLC.ui.overlay({
    kind: "popup",
    className: "rlc-acc",
    title: L("Vorabzugang", "Early access"),
    text: L("Mit einem Zugangscode bekommst du Versionen, die es noch nicht für alle gibt.", "With an access code you get versions that are not there for everybody yet."),
    render: (/** @type {HTMLElement} */ el) => el.append(h("style", null, CSS), field, mine, say, bar, act),
    onClose: () => off(),
  });
  draw();
  RLC.invoke("core", "selfUpdate.state").then((/** @type {any} */ s) => {
    if (!busy) (state = s), draw();
  }, () => {});
  return box;
}

const CSS = `
  .rlc-acc-in { width: 100%; box-sizing: border-box; padding: 14px 16px; font: 650 18px/1.2 var(--rlc-font-num, inherit); letter-spacing: .06em; text-transform: uppercase; }
  .rlc-acc-in::placeholder { opacity: .4; }
  .rlc-acc-mine { padding: 14px 16px; border-radius: 10px; border: 1px solid var(--rlc-line-2); font: 650 18px/1.2 var(--rlc-font-num, inherit); letter-spacing: .06em; }
  .rlc-acc-say { min-height: 22px; margin: 14px 0 0; font-size: 14.5px; line-height: 1.45; color: var(--rlc-text-dim); }
  .rlc-acc-say.ok { color: #7fd3a4; } .rlc-acc-say.bad { color: #f19590; }
  .rlc-acc-bar { display: block; height: 6px; margin-top: 12px; border-radius: 6px; background: rgba(255,255,255,.1); overflow: hidden; }
  .rlc-acc-bar > i { display: block; height: 100%; background: var(--rlc-gold); transition: width .2s; }
  .rlc-acc-act { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
  .rlc-acc [hidden] { display: none !important; }
`;

module.exports = { openAccessCard, lineOf };
