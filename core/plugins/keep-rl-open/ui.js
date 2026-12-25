"use strict";

/**
 * Rocket League's state in the hub's header (top right, before the date): a small chip with a dot.
 *   grey      closed (a click opens it the way every match needs it)
 *   gold      starting, or open and waiting for BakkesMod (pulsing)
 *   green     ready: our BakkesMod plugin answers from the menu, free play, training or a replay
 *   red       in a match
 * main.js (rlView) decides the state; it pushes "rl" when it changes and answers "rl" when the window asks.
 */
module.exports = function activate(ctx) {
  const ui = ctx.ui;
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const icon = (n, s) => (ctx.icon ? ctx.icon(n, s || 18) : null);

  ui.addStyle(`
    /* a small round button: the car, its state as a dot on it; what happens in a card on hover / focus */
    .kro-rl { position: relative; display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border-radius: 50%;
      border: 1px solid var(--rlc-line-2); background: rgba(0,0,0,.22); color: var(--rlc-text-dim); font: inherit; cursor: default; }
    .kro-rl.can { cursor: pointer; }
    .kro-rl.can:hover { border-color: var(--rlc-gold); color: var(--rlc-text); }
    .kro-rl:focus-visible { outline: 2px solid var(--rlc-gold); outline-offset: 2px; }
    .kro-rl i { position: absolute; right: -1px; bottom: -1px; width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,.32); border: 2px solid #0b0d11; }
    .kro-card { position: absolute; top: calc(100% + 10px); left: 50%; z-index: 30; width: max-content; max-width: 260px; transform: translate(-50%, -4px);
      padding: 10px 12px; border-radius: 12px; background: var(--rlc-surface-2, #151a22); border: 1px solid var(--rlc-line-2);
      box-shadow: 0 10px 30px rgba(0,0,0,.45); text-align: left; white-space: normal; opacity: 0; pointer-events: none; transition: opacity .12s, transform .12s; }
    .kro-card b { display: block; color: var(--rlc-text); font-size: 13px; font-weight: 700; margin-bottom: 3px; }
    .kro-card span { display: block; color: var(--rlc-text-dim); font-size: 12px; font-weight: 500; line-height: 1.4; }
    .kro-rl:hover .kro-card, .kro-rl:focus-visible .kro-card { opacity: 1; transform: translate(-50%, 0); }
    .kro-rl.s-ready i, .kro-rl.s-open i { background: var(--rlc-ok); box-shadow: 0 0 8px var(--rlc-ok); }
    .kro-rl.s-starting i, .kro-rl.s-waiting i { background: var(--rlc-gold); animation: kro-pulse 1.1s ease-in-out infinite; }
    .kro-rl.guest i { background: var(--rlc-gold); box-shadow: 0 0 8px var(--rlc-gold); }
    .kro-rl.s-match i { background: #ff5a5a; box-shadow: 0 0 8px #ff5a5a; }
    @keyframes kro-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .35; transform: scale(.75); } }
  `);

  const TEXT = {
    closed: L("Rocket League zu", "Rocket League closed"),
    launching: L("Rocket League startet …", "Rocket League starting …"),
    waiting: L("Wartet auf BakkesMod …", "Waiting for BakkesMod …"),
    open: L("Rocket League offen", "Rocket League open"),
    menu: L("Rocket League bereit", "Rocket League ready"),
    freeplay: L("Bereit · Freies Spiel", "Ready · free play"),
    training: L("Bereit · Training", "Ready · training"),
    replay: L("Bereit · Replay", "Ready · replay"),
    match: L("Rocket League · im Match", "Rocket League · in a match"),
    guest: L("Rocket League ohne dein Konto", "Rocket League without your account"),
  };
  const TIP = {
    closed: L("Rocket League ist zu. Klicken, um es zu öffnen (angemeldet, mit BakkesMod), damit das nächste Match ohne Wartezeit startet.", "Rocket League is closed. Click to open it (signed in, with BakkesMod) so the next match starts without the wait."),
    starting: L("Rocket League wird geöffnet. Sobald BakkesMod und das Karriere-Plugin da sind, wird der Punkt grün.", "Rocket League is opening. Once BakkesMod and the career plugin are in, the dot turns green."),
    waiting: L("Rocket League läuft, BakkesMod und das Karriere-Plugin sind noch nicht da.", "Rocket League runs; BakkesMod and the career plugin are not in yet."),
    open: L("Rocket League läuft (das BakkesMod-Plugin ist aus, mehr lässt sich nicht sagen).", "Rocket League runs (the BakkesMod plugin is off, nothing more to tell)."),
    ready: L("Rocket League ist bereit: BakkesMod und das Karriere-Plugin sind drin. Das nächste Match startet sofort.", "Rocket League is ready: BakkesMod and the career plugin are in. The next match starts right away."),
    match: L("Du bist in einem Match in Rocket League.", "You are in a match in Rocket League."),
    guest: L("Rocket League läuft nicht angemeldet: höchstens 60 Bilder pro Sekunde und die Standard-Kamera, es fühlt sich langsam an. Klicken, um es angemeldet neu zu öffnen.", "Rocket League is not signed in: at most 60 pictures a second and the standard camera, it feels slow. Click to open it again, signed in."),
  };

  // the message, in the window and in the menu inside Rocket League (there is no button up there)
  const SAY_GUEST = L("Rocket League läuft ohne dein Konto: höchstens 60 Bilder pro Sekunde und die Standard-Kamera, es fühlt sich langsam an. Schliess Rocket League und starte BoostHub neu.", "Rocket League runs without your account: at most 60 pictures a second and the standard camera, it feels slow. Close Rocket League and start BoostHub again.");

  let v = { state: "closed" };
  let asked = false;
  let told = false; // the guest profile, once for each start of the game
  const set = (next) => {
    if (!next || typeof next.state !== "string") return;
    const before = JSON.stringify(v);
    v = next;
    if (JSON.stringify(v) !== before && ui.update) ui.update();
    if (v.guest && !told && ui.toast) {
      told = true;
      ui.toast(ctx.t(SAY_GUEST), "error");
    }
    if (v.state === "closed") told = false;
  };
  const ask = () =>
    ctx.invoke("rl").then(
      (r) => set(r),
      () => {}
    );
  ctx.on("rl", (m) => set(m));

  const tip = () => (v.guest ? TIP.guest : TIP[v.state] || TIP.closed);

  function label() {
    if (v.state === "starting") return TEXT[v.step === "waiting" ? "waiting" : "launching"];
    if (v.state === "waiting") return TEXT.waiting;
    if (v.guest) return TEXT.guest;
    if (v.state === "ready") return TEXT[v.where] || TEXT.menu;
    return TEXT[v.state] || TEXT.closed;
  }

  ui.addHeaderItem({
    id: "keep-rl-open.rl",
    order: 5,
    render: () => {
      if (!asked) {
        asked = true;
        ask();
      }
      const can = v.state === "closed" || !!v.guest;
      return h(
        "button",
        {
          class: ["kro-rl", "s-" + v.state, can && "can", v.guest && "guest"],
          "data-focus-key": "keep-rl-open/rl",
          "aria-label": `${ctx.t(label())}. ${ctx.t(tip())}`,
          onclick: () => {
            if (!can) return;
            set({ state: "starting", step: "launching" });
            // the hub may decide not to open it (no BakkesMod set up yet, a match starting): the chip asks again
            ctx.invoke("open").then(
              () => setTimeout(ask, 2500),
              () => ask()
            );
          },
        },
        icon("car", 17),
        h("i"),
        // what happens now, in a small card on hover / focus (the header shows only the car and its dot)
        h("span", { class: "kro-card", "aria-hidden": "true" }, h("b", null, ctx.t(label())), h("span", null, ctx.t(tip())))
      );
    },
  });
};
