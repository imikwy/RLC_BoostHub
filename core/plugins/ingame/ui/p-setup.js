"use strict";

/**
 * The setup, inside Rocket League: one page instead of the window's guide. Whoever reads it has the game, BakkesMod and
 * our plugin running already, so on the first start it only shows when something really needs a hand. The checks and
 * their fixes are the setup plugin's (RLC.setup).
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t } = ig;
  const S = () => RLC.setup;

  const STATE = {
    ok: [L("In Ordnung", "All good"), "check"],
    fix: [L("Lässt sich beheben", "Can be fixed"), "refresh"],
    you: [L("Braucht dich", "Needs you"), "info"],
    info: [L("Zur Info", "For your information"), "info"],
    off: [L("Noch nicht möglich", "Not possible yet"), "info"],
  };
  const MARK = { ok: L("OK", "OK"), warn: L("Prüfen", "Check"), bad: L("Fehlt", "Missing"), info: "" };
  const text = (x) => (x == null ? "" : typeof x === "string" ? x : t(x));

  let busy = "";
  /** what a fix said, by step */
  const said = new Map();
  let at = "";

  async function run(step, page) {
    if (busy) return;
    busy = step.id;
    page.draw();
    let r = null;
    try {
      r = await S().fix(step);
    } catch (e) {
      r = { ok: false, why: String((e && e.message) || e).replace(/^locked:\s*/, "") };
    }
    busy = "";
    if (r) said.set(step.id, r);
    if (r && r.ok) ctx.ui.toast(r.text ? t(r.text) : t(L("Erledigt", "Done")), "ok");
    page.load();
  }

  function detail(s, page) {
    const r = said.get(s.id);
    const note = (kind, x) => h("p", { class: ["su-n", kind] }, text(x));
    return [
      h(
        "div",
        { class: "g-panel g-glass su-d" },
        h("div", { class: ["su-h", s.state] }, h("i", null, ctx.icon((STATE[s.state] || STATE.info)[1], 26)), h("div", null, h("b", null, text(s.title)), h("span", null, text(s.headline || (STATE[s.state] || STATE.info)[0])))),
        h("p", { class: "su-w" }, text(s.what)),
        s.items.length ? h("div", { class: "g-kv su-i" }, s.items.map((it) => h("div", { class: it.state === "ok" ? "good" : it.state === "bad" ? "bad" : "" }, h("span", null, text(it.label)), h("b", null, t(MARK[it.state] || "") || text(it.text).slice(0, 40))))) : null,
        s.notes.map((n) => note(n.kind, n.text)),
        r && !r.ok ? note("bad", r.why || (r.errors || []).join("\n") || L("Das hat nicht geklappt.", "That did not work.")) : null
      ),
      (s.toggles || []).map((tg) => ig.row({ key: "su/t/" + tg.key, title: text(tg.label), sub: text(tg.text), side: h("span", { class: ["su-sw", tg.value && "on"] }, h("i")), run: async () => (await S().set(tg.key, !tg.value), page.load()) })),
      s.fix && s.fix.blocked ? note("", s.fix.blocked) : null,
      // "check again" is in the bar already
      s.actions.some((a) => a.id !== "recheck") ? h("div", { class: "g-btns" }, s.actions.filter((a) => a.id !== "recheck").map((a) => ig.btn2(`su/a/${s.id}/${a.id}`, "globe", a.label, () => S().action(a)))) : null,
    ];
  }
  const again = (page) => {
    refresh = true;
    page.load();
  };

  let refresh = false;
  const page = ig.own("over.setup", {
    over: true,
    place: "menu",
    title: L("Einrichtung", "Setup"),
    sub: (v) => (v && v.steps ? (needs(v).length ? t(needs(v).length === 1 ? L("1 Punkt braucht dich", "1 thing needs you") : L("{n} Punkte brauchen dich", "{n} things need you"), { n: needs(v).length }) : L("Alles bereit", "Everything is ready")) : ""),
    load: async () => {
      const r = refresh;
      refresh = false;
      return S().look(r);
    },
    every: 60000,
    sig: (v) => JSON.stringify([v, busy, [...said]]),
    view: (v, _part, pg) => {
      // what needs a hand first
      const rank = { you: 0, fix: 1 };
      const steps = (v.steps || []).slice().sort((x, y) => (rank[x.state] ?? 2) - (rank[y.state] ?? 2));
      const ld = ig.listDetail({
        id: "su",
        items: steps,
        key: (s) => s.id,
        onPick: (s) => (at = s.id),
        run: (s) => s.fix && !s.fix.blocked && run(s, pg),
        row: (s) => ({ art: h("span", { class: ["su-dot", s.state] }, ctx.icon((STATE[s.state] || STATE.info)[1], 24)), title: s.title, sub: (STATE[s.state] || STATE.info)[0] }),
        detail: (s) => detail(s, pg),
      });
      const open = needs(v);
      const s = steps.find((x) => x.id === at) || open[0];
      const f = open.find((x) => x.fix && !x.fix.blocked) || null;
      return {
        left: { nodes: ig.scroll("su/list", ld.list) },
        right: { nodes: ig.scroll("su/detail", ld.detail) },
        bar: {
          say: [open.length ? t(L("Du kannst trotzdem loslegen", "You can start anyway")) : t(L("Dein PC hat alles, was es braucht", "Your PC has everything it needs"))],
          cta: S().restartNeeded()
            ? { key: "su/restart", icon: "refresh", title: L("Neu starten", "Restart"), first: true, run: () => S().done().then(() => RLC.invoke("core", "app.restart")).catch(() => {}) }
            : f
            ? { key: "su/fix", icon: "refresh", title: busy ? L("Arbeite …", "Working …") : f.fix.label, sub: f !== s ? text(f.title) : null, first: true, busy: !!busy, run: () => run(f, pg) }
            : { key: "su/ok", icon: "check", title: L("Fertig", "Done"), first: true, run: () => (S().done().catch(() => {}), ig.leaveOver()) },
          more: [ig.btn2("su/again", "refresh", L("Nochmal prüfen", "Check again"), () => again(pg))],
        },
      };
    },
    back: () => (S().done().catch(() => {}), false),
  });
  const needs = (v) => ((v && v.steps) || []).filter((s) => s.state === "fix" || s.state === "you");

  RLC.ingame = RLC.ingame || {};
  /** @param {boolean} first nobody asked for it: only when something is missing */
  RLC.ingame.setup = async (first) => {
    if (!first) return page.show();
    const v = await S().look(false).catch(() => null);
    if (v && !needs(v).length) return S().done().catch(() => {});
    if (!v) return;
    // behind the title nothing can stand over the page: once the player is in the menu
    const wait = setInterval(() => {
      if (!ig.state.front || ig.state.front === "title" || /^(match|win)\//.test(ig.state.front) || ig.over || ig.state.window) return;
      clearInterval(wait);
      page.show();
    }, 400);
  };
};
