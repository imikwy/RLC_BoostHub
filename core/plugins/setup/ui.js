"use strict";

/**
 * Setup wizard (window): a full-screen guide over the main menu, once on the first start and again from
 * Settings → Setup ("Run setup again").
 *
 *   Welcome → 8 steps (Rocket League, BakkesMod, RL Career Hub in BakkesMod, BoostHub in BakkesMod, bots, plugins,
 *   saves, when a match does not start) → All set (what works, what is missing and what it means) → Start.
 *
 * The facts and what they mean come from the main part (action "look"); fixes run there too ("fix"), except
 * turning plugins on and the "Editor in Rocket League" setting, which are the core's own window calls.
 * Controller: every control is a button with a stable key; ○ / Esc / B and L1 / L2 go back a page, R1 / R2 forward.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const L = (de, en) => ({ de, en });
  // the core's window API (plugin list, settings of other plugins, restart); absent in plain tests
  // eslint-disable-next-line no-undef
  const core = typeof RLC !== "undefined" ? RLC : null;

  ctx.ui.addStyle(CSS);

  /** the open wizard: { o, root, page, view, busy, working, results, error } or null */
  let wiz = null;

  const STATE_CHIP = {
    ok: [L("OK", "OK"), "ok"],
    fix: [L("Mit einem Klick behebbar", "One click fixes it"), "warn"],
    you: [L("Braucht dich", "Needs you"), "bad"],
    info: [L("Info", "Info"), ""],
    off: [L("Noch nicht möglich", "Not possible yet"), ""],
  };
  const ITEM_CHIP = { ok: [L("OK", "OK"), "ok"], warn: [L("Prüfen", "Check"), "warn"], bad: [L("Problem", "Problem"), "bad"], info: [L("Info", "Info"), ""] };

  // ---------------------------------------------------------------- data

  async function pluginList() {
    if (!core) return null;
    try {
      const list = await core.invoke("core", "plugins.list");
      return (list || []).map((p) => ({ id: p.id, name: p.name, enabled: !!p.enabled, source: p.source, status: p.status }));
    } catch (e) {
      return null;
    }
  }
  const restartNeeded = () => !!(core && core.state && core.state.restartNeeded);
  /** BoostHub's own updates (core settings): { auto, betas, dev } */
  async function updates() {
    if (!core) return null;
    try {
      const s = await core.invoke("core", "selfUpdate.state");
      return { auto: core.settings.get("core", "autoUpdate") !== false, betas: core.settings.get("core", "updateBetas") !== false, dev: !!(s && s.phase === "dev") };
    } catch (e) {
      return null;
    }
  }
  /** the updater waits while the wizard is open: the player decides first @param {boolean} on */
  const holdUpdates = (on) => {
    if (core) core.invoke("core", "selfUpdate.hold", { on }).catch(() => {});
  };
  /** a core setting switched on a step page @param {string} key @param {boolean} on */
  async function setCore(key, on) {
    if (!core) return;
    try {
      await core.settings.set("core", key, on);
    } catch (e) {
      ctx.log.warn(`setting ${key}:`, errText(e));
    }
    if (!wiz || !wiz.view) return;
    const u = await updates();
    const v = await ctx.invoke("look", { refresh: false, plugins: await pluginList(), restartNeeded: restartNeeded(), updates: u }).catch(() => null);
    if (wiz && v) {
      wiz.view = v;
      draw();
    }
  }
  const errText = (e) => String((e && e.message) || e).replace(/^locked:\s*/, "");

  async function look(refresh) {
    if (!wiz) return;
    wiz.busy = refresh ? L("Prüfe nochmal …", "Checking again …") : L("Prüfe deinen PC …", "Checking your PC …");
    draw();
    try {
      const v = await ctx.invoke("look", { refresh: !!refresh, plugins: await pluginList(), restartNeeded: restartNeeded(), updates: await updates() });
      if (!wiz) return;
      wiz.view = v;
      wiz.error = null;
    } catch (e) {
      if (wiz) wiz.error = errText(e);
    }
    if (!wiz) return;
    wiz.busy = null;
    draw();
  }

  async function fix(step) {
    if (!wiz || wiz.working || !step.fix) return;
    wiz.working = step.id;
    draw();
    let result = null;
    try {
      if (step.fix.id === "plugins") {
        const off = ((await pluginList()) || []).filter((p) => p.source === "builtin" && !p.enabled);
        for (const p of off) await core.invoke("core", "plugins.setEnabled", { id: p.id, enabled: true });
        if (off.length && core) core.state.restartNeeded = true;
        result = { ok: true, text: L("Eingeschaltet. Sie starten nach dem Neustart am Ende.", "Turned on. They start after the restart at the end.") };
        await look(false);
      } else {
        // "Editor in Rocket League" was off: switch it on first (car-presets then installs by itself too)
        if (step.fix.enable && core) await core.settings.set("car-presets", "inGame", true);
        const r = await ctx.invoke("fix", { id: step.fix.id, plugins: await pluginList(), restartNeeded: restartNeeded(), updates: await updates() });
        if (!wiz) return;
        wiz.view = { steps: r.steps, summary: r.summary, facts: r.facts };
        result = r.result || null;
      }
    } catch (e) {
      result = { ok: false, why: errText(e) };
    }
    if (!wiz) return;
    wiz.working = null;
    wiz.results[step.id] = result;
    draw();
  }

  async function action(a) {
    try {
      if (a.id === "recheck") return look(true);
      if (a.id === "open-bm-download") {
        const r = await ctx.invoke("openLink", { which: "bakkesmod" });
        ctx.ui.toast(r && r.ok ? ctx.t(L("Im Browser geöffnet.", "Opened in your browser.")) : r.url);
        return;
      }
      if (a.id === "open-bm-folder") return void (await ctx.invoke("openFolder", { which: "bm-plugins" }));
      if (a.id === "open-saves") return void (await ctx.invoke("openFolder", { which: "saves" }));
    } catch (e) {
      ctx.ui.toast(errText(e), "error");
    }
  }

  // ---------------------------------------------------------------- navigation

  const count = () => (wiz && wiz.view ? wiz.view.steps.length : 0);
  const lastPage = () => count() + 1;
  function go(page) {
    if (!wiz) return;
    wiz.page = Math.max(0, Math.min(lastPage(), page));
    wiz.focusTop = true;
    draw();
  }

  async function finish(restart) {
    try {
      await ctx.invoke("finish");
    } catch (e) {
      ctx.log.warn("could not store that the setup is done:", e);
    }
    close();
    if (restart && core) core.invoke("core", "app.restart").catch(() => {});
  }
  function skip() {
    finish(false);
    ctx.ui.toast(ctx.t(L("Du findest die Einrichtung jederzeit unter Einstellungen → Setup.", "You find the setup any time under Settings → Setup.")));
  }

  // ---------------------------------------------------------------- open / close

  /** the same questions and answers for another look at them (the menu inside Rocket League has a page of its own) */
  const facts = async () => ({ plugins: await pluginList(), restartNeeded: restartNeeded(), updates: await updates() });
  if (core)
    core.setup = {
      look: async (refresh) => ctx.invoke("look", { refresh: !!refresh, ...(await facts()) }),
      /** @returns {Promise<{ ok: boolean, text?: any, why?: any, errors?: string[] } | null>} */
      fix: async (step) => {
        if (step.fix.id === "plugins") {
          const off = ((await pluginList()) || []).filter((p) => p.source === "builtin" && !p.enabled);
          for (const p of off) await core.invoke("core", "plugins.setEnabled", { id: p.id, enabled: true });
          if (off.length) core.state.restartNeeded = true;
          return { ok: true, text: L("Eingeschaltet. Sie starten nach dem nächsten Neustart.", "Turned on. They start after the next restart.") };
        }
        if (step.fix.enable) await core.settings.set("car-presets", "inGame", true);
        const r = await ctx.invoke("fix", { id: step.fix.id, ...(await facts()) });
        return r.result || null;
      },
      action: (a) => action(a),
      set: (key, on) => core.settings.set("core", key, on),
      restartNeeded,
      done: () => ctx.invoke("finish"),
    };

  /** @param {boolean} [first] the first start, nobody asked for it */
  function open(first) {
    if (core && core.ingame && core.ingame.setup) return core.ingame.setup(!!first);
    if (wiz) return;
    wiz = { o: null, root: null, page: 0, view: null, busy: null, working: null, results: {}, error: null, offAction: null, focusTop: false };
    const w = wiz;
    w.o = ctx.ui.overlay({
      kind: "full",
      dismiss: false,
      className: "su-ov",
      render(body) {
        w.root = h("div", { class: "su-host" });
        body.append(w.root);
        draw();
      },
      onClose() {
        if (w.offAction) w.offAction();
        if (wiz === w) wiz = null;
        holdUpdates(false);
      },
    });
    // the pad and keys move between pages while the wizard is up
    if (typeof ctx.ui.onAction === "function") {
      w.offAction = ctx.ui.onAction((act) => {
        if (wiz !== w) return false;
        if (act === "back" || act === "prev" || act === "prevTab") {
          if (wiz.page > 0) go(wiz.page - 1);
          return true;
        }
        if (act === "next" || act === "nextTab") {
          if (wiz.page < lastPage() && (wiz.view || wiz.page === 0)) go(wiz.page + 1);
          return true;
        }
        return act === "menu" || act === "quick";
      });
    }
    holdUpdates(true);
    look(false);
  }
  function close() {
    if (!wiz) return;
    const w = wiz;
    wiz = null;
    if (w.offAction) w.offAction();
    if (w.o) w.o.close();
  }

  // ---------------------------------------------------------------- drawing

  function draw() {
    const w = wiz;
    if (!w || !w.root) return;
    ctx.dom.keepFocus(w.root, () => {
      ctx.dom.clear(w.root);
      w.root.append(layout(w));
    });
    if (w.focusTop) {
      w.focusTop = false;
      const first = w.root.querySelector("[data-focus-key='setup/next'], [data-focus-key='setup/start']");
      if (first && typeof first.focus === "function") first.focus();
      const main = w.root.querySelector(".su-main");
      if (main) main.scrollTop = 0;
    }
  }

  function layout(w) {
    const steps = w.view ? w.view.steps : [];
    const rail = h(
      "nav",
      { class: "su-rail" },
      h("div", { class: "su-brand" }, h("b", null, "RLC BoostHub"), h("span", null, ctx.t(L("Einrichtung", "Setup")))),
      railItem(w, 0, L("Willkommen", "Welcome"), null, "·"),
      steps.map((s, i) => railItem(w, i + 1, s.title, s.state, String(i + 1))),
      railItem(w, steps.length + 1, L("Fertig", "All set"), null, "✓", !w.view)
    );
    const page = w.page === 0 ? welcome(w) : !w.view ? waiting(w) : w.page > steps.length ? done(w) : stepPage(w, steps[w.page - 1], w.page);
    return h("div", { class: "su-root" }, rail, h("div", { class: "su-col" }, h("section", { class: "su-main" }, h("div", { class: "su-in" }, page)), footer(w)));
  }

  function railItem(w, page, title, state, mark, disabled) {
    return h(
      "button",
      {
        class: ["su-step", w.page === page && "on"],
        "data-focus-key": `setup/rail/${page}`,
        disabled: disabled ? true : null,
        onclick: () => go(page),
      },
      h("span", { class: ["su-dot", state] }, state === "ok" ? "✓" : mark),
      h("span", { class: "su-step-t" }, ctx.t(title))
    );
  }

  function busyLine(w) {
    if (!w.busy) return null;
    return h("div", { class: "su-busy" }, h("span", { class: "su-spin" }), ctx.t(w.busy));
  }

  function welcome(w) {
    return [
      h("div", { class: "su-kicker" }, ctx.t(L("Willkommen bei RLC BoostHub", "Welcome to RLC BoostHub"))),
      h("h1", { class: "su-title" }, ctx.t(L("Kurz einrichten, dann geht's los", "A quick setup, then off you go"))),
      h(
        "p",
        { class: "su-what" },
        ctx.t(
          L(
            "BoostHub erweitert RL Career Hub. Damit deine Karriere-Spiele in Rocket League laufen, braucht dein PC ein paar Dinge. Wir schauen sie zusammen an: jeder Schritt sagt in einfachen Worten, was das ist und wozu es gut ist. Installiert oder geändert wird nur etwas, wenn du auf einen Knopf drückst.",
            "BoostHub extends RL Career Hub. For your career matches to run in Rocket League, your PC needs a few things. We look at them together: every step says in plain words what it is and what it is for. Nothing is installed or changed unless you press a button."
          )
        )
      ),
      kit.list(
        [
          L("Rocket League und BakkesMod finden", "Find Rocket League and BakkesMod"),
          L("Die Teile von RL Career Hub und BoostHub in BakkesMod einrichten", "Set up RL Career Hub's and BoostHub's parts in BakkesMod"),
          L("Bots, Plugins und Spielstände ansehen", "Look at the bots, the plugins and the saves"),
          L("Die häufigsten Gründe, warum ein Spiel nicht startet", "The most common reasons a match does not start"),
        ].map((t, i) => kit.row({ title: t, icon: ["play", "plug", "users", "info"][i] })),
        { title: L("Was wir prüfen", "What we check") }
      ),
      h("p", { class: "su-small" }, ctx.t(L("Dauert etwa eine Minute. Du kannst sie jederzeit unter Einstellungen → Setup wieder starten.", "Takes about a minute. You can start it again any time under Settings → Setup."))),
      w.error ? h("div", { class: "su-note bad" }, w.error) : null,
    ];
  }

  /** the first look is not back yet (or failed) */
  function waiting(w) {
    return [
      h("div", { class: "su-kicker" }, ctx.t(L("Einrichtung", "Setup"))),
      h("h1", { class: "su-title" }, ctx.t(L("Einen Moment", "One moment"))),
      busyLine(w),
      w.error
        ? [
            h("div", { class: "su-note bad" }, ctx.t(L(`Die Prüfung ging nicht: ${w.error}`, `The check did not work: ${w.error}`))),
            h("div", { class: "su-acts" }, kit.button(L("Nochmal versuchen", "Try again"), { kind: "gold", key: "setup/retry", onClick: () => look(true) })),
          ]
        : null,
    ];
  }

  function stepPage(w, s, n) {
    const [chipText, chipKind] = STATE_CHIP[s.state] || STATE_CHIP.info;
    const out = [
      h("div", { class: "su-kicker" }, ctx.t(L(`Schritt ${n} von ${count()}`, `Step ${n} of ${count()}`))),
      h("h1", { class: "su-title" }, ctx.t(s.title)),
      h("div", { class: "su-head" }, kit.chip(chipText, chipKind), s.headline ? h("span", null, ctx.t(s.headline)) : null),
      h("p", { class: "su-what" }, ctx.t(s.what)),
      busyLine(w),
    ];
    if (s.lines.length) out.push(kit.card({ body: kit.kv(s.lines.map(([k, v]) => [k, h("span", { class: "su-path" }, String(v))])) }));
    if (s.items.length) {
      out.push(
        kit.list(
          s.items.map((it) => {
            const [t, k] = ITEM_CHIP[it.state] || ITEM_CHIP.info;
            return kit.row({ title: it.label, text: it.text, right: kit.chip(t, k), className: "su-item" });
          }),
          { className: "su-list" }
        )
      );
    }
    if (s.toggles && s.toggles.length) {
      out.push(
        kit.list(
          s.toggles.map((tg) =>
            kit.row({
              title: tg.label,
              text: tg.text,
              right: kit.toggle({ value: tg.value, key: `setup/toggle/${s.id}/${tg.key}`, label: tg.label, disabled: !!(w.busy || w.working), onChange: (on) => setCore(tg.key, on) }),
              className: "su-item",
            })
          ),
          { className: "su-list" }
        )
      );
    }
    for (const note of s.notes) out.push(h("div", { class: ["su-note", note.kind] }, ctx.t(note.text)));
    const res = w.results[s.id];
    if (res) {
      const lines = [];
      if (res.ok) lines.push(ctx.t(res.text || L("Erledigt.", "Done.")));
      else if (res.why) lines.push(ctx.t(res.why));
      for (const e of res.errors || []) lines.push(String(e));
      if (!res.ok && !lines.length) lines.push(ctx.t(L("Hat nicht geklappt. Schau unten, was noch fehlt.", "That did not work. See below what is still missing.")));
      out.push(h("div", { class: ["su-note", res.ok ? "ok" : "bad"] }, lines.join("\n")));
    }
    const acts = [];
    if (s.fix) {
      const working = w.working === s.id;
      acts.push(
        kit.button(working ? L("Arbeite …", "Working …") : s.fix.label, {
          kind: "gold",
          key: `setup/fix/${s.id}`,
          disabled: !!(s.fix.blocked || w.working || w.busy),
          onClick: () => fix(s),
        })
      );
      if (s.fix.blocked) acts.push(h("span", { class: "su-blocked" }, ctx.t(s.fix.blocked)));
    }
    for (const a of s.actions) {
      acts.push(kit.button(a.label, { kind: a.gold && !s.fix ? "gold" : "", key: `setup/act/${s.id}/${a.id}`, disabled: !!(w.busy || w.working), onClick: () => action(a) }));
    }
    if (acts.length) out.push(h("div", { class: "su-acts" }, acts));
    return out;
  }

  function done(w) {
    const sum = w.view.summary;
    const restart = restartNeeded() || sum.restartNeeded;
    const steps = w.view.steps;
    const indexOf = (id) => steps.findIndex((s) => s.id === id) + 1;
    return [
      h("div", { class: "su-kicker" }, ctx.t(L("Fertig", "All set"))),
      h("h1", { class: "su-title" }, ctx.t(sum.ready ? L("Alles bereit", "Everything is ready") : L("Fast fertig", "Almost done"))),
      h(
        "p",
        { class: "su-what" },
        ctx.t(
          sum.ready
            ? L("Dein PC hat alles, was BoostHub und RL Career Hub brauchen. Viel Spass in deiner Karriere!", "Your PC has everything BoostHub and RL Career Hub need. Have fun in your career!")
            : L("Du kannst trotzdem loslegen. Unten steht, was noch fehlt und was das für dich heisst; ein Klick führt zum Schritt.", "You can start anyway. Below is what is still missing and what that means for you; a click takes you to the step.")
        )
      ),
      busyLine(w),
      kit.list(
        sum.works.map((t) => kit.row({ title: t, icon: "check" })),
        { title: L("Das geht", "What works") }
      ),
      sum.missing.length
        ? kit.list(
            sum.missing.map((m) => kit.row({ title: m.title, text: m.means, icon: "info", key: `setup/missing/${m.step}`, onClick: () => go(indexOf(m.step)) })),
            { title: L("Das fehlt noch", "Still missing") }
          )
        : null,
      restart ? h("div", { class: "su-note warn" }, ctx.t(L("Plugins, die du eingeschaltet hast, starten nach einem Neustart. \"Neu starten\" erledigt das.", "Plugins you turned on start after a restart. \"Restart\" does that."))) : null,
    ];
  }

  function footer(w) {
    const page = w.page;
    const last = lastPage();
    const left = page > 0 ? kit.button(L("Zurück", "Back"), { key: "setup/back", icon: "back", onClick: () => go(page - 1) }) : kit.button(L("Überspringen", "Skip"), { key: "setup/skip", onClick: skip });
    let right;
    if (page === 0) right = kit.button(L("Los geht's", "Let's go"), { kind: "gold", key: "setup/next", onClick: () => go(1) });
    else if (page < last) right = kit.button(page === last - 1 ? L("Zur Übersicht", "To the summary") : L("Weiter", "Next"), { kind: "primary", key: "setup/next", disabled: !w.view, onClick: () => go(page + 1) });
    else {
      const restart = restartNeeded() || (w.view && w.view.summary.restartNeeded);
      right = kit.button(restart ? L("Neu starten und loslegen", "Restart and start") : L("Loslegen", "Start"), { kind: "gold", key: "setup/start", onClick: () => finish(!!restart) });
    }
    return h("div", { class: "su-foot" }, left, h("span", { class: "grow" }), right);
  }

  // ---------------------------------------------------------------- when it opens

  // the settings page's "Run setup again" (main pushes "open")
  ctx.on("open", () => open());
  // the settings page's "Uninstall BoostHub" (main pushes "uninstall"): what happens to the saves, then main starts it
  ctx.on("uninstall", async () => {
    const pick = await ctx.ui.choice({
      kicker: L("Einstellungen", "Settings"),
      title: L("BoostHub deinstallieren?", "Uninstall BoostHub?"),
      text: L(
        "BoostHub schliesst sich und wird von diesem PC entfernt: die Spielkopie, BoostHub, deine Plugins, die Verknüpfung auf dem Desktop und das BakkesMod-Plugin. Ein Fenster zeigt, was passiert. RL Career Hub, seine eigenen Spielstände, Rocket League und BakkesMod bleiben.",
        "BoostHub closes and is removed from this PC: the game copy, BoostHub, your plugins, the desktop shortcut and the BakkesMod plugin. A window shows what happens. RL Career Hub, its own saves, Rocket League and BakkesMod stay."
      ),
      options: [
        {
          label: L("Deinstallieren, Spielstände behalten", "Uninstall, keep my saves"),
          hint: L("Eine Kopie deiner BoostHub-Karrieren und Einstellungen kommt nach Dokumente\\RLC BoostHub backup …", "A copy of your BoostHub careers and settings goes to Documents\\RLC BoostHub backup …"),
          value: "keep",
          kind: "danger",
        },
        {
          label: L("Deinstallieren, alles löschen", "Uninstall, delete everything"),
          hint: L("Auch deine BoostHub-Karrieren sind danach weg.", "Your BoostHub careers are gone too."),
          value: "delete",
          kind: "danger",
        },
        { label: L("Abbrechen", "Cancel"), value: null },
      ],
    });
    if (pick !== "keep" && pick !== "delete") return;
    try {
      await ctx.invoke("uninstallNow", { saves: pick });
    } catch (e) {
      ctx.ui.toast(String((e && e.message) || e), "error");
    }
  });
  // Rocket League got an update BakkesMod does not know yet: say so once, before a match fails without a reason
  ctx.events.on("core:ui-ready", () => {
    setTimeout(() => {
      ctx
        .invoke("versionCheck")
        .then((r) => {
          if (!r || r.ok || r.told || !ctx.ui.notify) return;
          ctx.ui.notify({
            kicker: L("Rocket League", "Rocket League"),
            title: L("Rocket League hat ein Update bekommen", "Rocket League got an update"),
            text: L(
              "BakkesMod kennt diese Version noch nicht. Bis BakkesMod sein Update hat, kommen Matches aus dem Hub nicht richtig in Gang. Öffne BakkesMod und lass es aktualisieren; nach grossen Updates dauert das manchmal ein paar Stunden.",
              "BakkesMod does not know this version yet. Until BakkesMod has its update, matches from the hub do not start properly. Open BakkesMod and let it update; after big updates this sometimes takes a few hours."
            ),
            kind: "bad",
            action: { label: L("Details", "Details"), run: () => open() },
            timeout: 30000,
          });
        })
        .catch(() => {});
    }, 4000);
  });
  // the first start: once the core's window is up, before the main menu is used
  ctx.events.on("core:ui-ready", () => {
    ctx
      .invoke("status")
      .then((s) => {
        if (s && !s.done) open(true);
      })
      .catch((e) => ctx.log.warn("setup status:", errText(e)));
  });
  // for tests and other window code: open / close by hand
  globalThis.__rlcSetup = { open, close, isOpen: () => !!wiz };
};

const CSS = `
/* the whole window, above the core's frame; the button bar (always on top) keeps its strip at the bottom */
.su-ov .rlc-ov-body { padding: 0; overflow: hidden; height: calc(100vh - var(--rlc-ui-bottom, 0px)); }
.su-host { height: 100%; }
.su-root { display: grid; grid-template-columns: minmax(230px, 290px) 1fr; height: 100%;
  background: radial-gradient(1100px 650px at 75% -10%, rgba(229,180,83,.07), transparent 60%), var(--rlc-bg); }
.su-rail { display: flex; flex-direction: column; gap: 4px; padding: 32px 16px 24px; border-right: 1px solid var(--rlc-line);
  background: var(--rlc-bg-2); overflow: auto; }
.su-brand { display: grid; gap: 3px; padding: 0 12px 22px; }
.su-brand b { font-size: 20px; font-weight: 800; }
.su-brand span { color: var(--rlc-gold); font-size: 11.5px; font-weight: 750; letter-spacing: .14em; text-transform: uppercase; }
.su-step { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 12px; border-radius: var(--rlc-radius-sm); border: 1px solid transparent;
  background: none; color: var(--rlc-text-dim); font: 600 14px var(--rlc-font); text-align: left; cursor: pointer; transition: color var(--rlc-speed), border-color var(--rlc-speed); }
.su-step:hover, .su-step.gp-focus { color: var(--rlc-text); border-color: var(--rlc-line-2); }
.su-step.on { color: var(--rlc-text); background: rgba(229,180,83,.12); border-color: transparent; box-shadow: inset 3px 0 0 var(--rlc-gold); }
.su-step:disabled { opacity: .45; cursor: default; }
.su-dot { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--rlc-line-2);
  color: var(--rlc-text-faint); font: 700 11px var(--rlc-font-num); }
.su-dot.ok { border-color: transparent; background: rgba(79,200,131,.16); color: var(--rlc-ok); }
.su-dot.fix { border-color: transparent; background: var(--rlc-gold-soft); color: var(--rlc-gold-2); }
.su-dot.you { border-color: transparent; background: rgba(232,102,95,.16); color: var(--rlc-bad); }
.su-col { display: flex; flex-direction: column; min-width: 0; height: 100%; }
.su-main { flex: 1; min-height: 0; overflow: auto; padding: 40px 56px 24px; }
.su-in { max-width: 880px; }
.su-kicker { color: var(--rlc-gold); font-size: 13px; font-weight: 650; letter-spacing: .28em; text-transform: uppercase; }
.su-title { margin: 6px 0 0; font-size: clamp(36px, 4.6vh, 50px); font-weight: 800; letter-spacing: -.02em; line-height: 1.05; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.su-head { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 14px; font-size: 16px; font-weight: 600; }
.su-what { margin: 16px 0 22px; max-width: 780px; color: var(--rlc-text-dim); font-size: 15.5px; line-height: 1.6; }
.su-small { color: var(--rlc-text-faint); font-size: 13.5px; }
.su-path { font-family: var(--rlc-font-num); font-size: 13px; word-break: break-all; }
.su-list .rlc-row .label span { white-space: pre-line; }
.su-note { margin-top: 12px; padding: 12px 16px; border-radius: var(--rlc-radius-sm); border: 1px solid var(--rlc-line); background: var(--rlc-surface);
  font-size: 14px; line-height: 1.55; white-space: pre-line; }
.su-note.ok { border-color: rgba(79,200,131,.35); box-shadow: inset 3px 0 0 var(--rlc-ok); }
.su-note.warn { border-color: rgba(229,180,83,.35); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.su-note.bad { border-color: rgba(232,102,95,.4); box-shadow: inset 3px 0 0 var(--rlc-bad); }
.su-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 20px; }
.su-blocked { color: var(--rlc-text-dim); font-size: 13.5px; }
.su-busy { display: flex; align-items: center; gap: 12px; margin: -6px 0 18px; color: var(--rlc-text-dim); font-size: 14px; }
.su-spin { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--rlc-line-2); border-top-color: var(--rlc-gold); animation: su-spin .8s linear infinite; }
.su-foot { display: flex; align-items: center; gap: 10px; padding: 16px 56px 22px; border-top: 1px solid var(--rlc-line); background: var(--rlc-bg-2); }
.su-foot .grow { flex: 1; }
@keyframes su-spin { to { transform: rotate(360deg); } }
:host(.lite) .su-spin { animation: none; }
:host(.lite) .su-root { background: var(--rlc-bg); }
:host(.lite) .su-step { transition: none; }
`;
