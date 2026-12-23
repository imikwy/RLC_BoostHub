"use strict";

/**
 * Backups of the saved games (plugin "save-backups"), from the game menu and from the main menu. It is no page of the
 * hub (there it is a window), so it stands over whatever is there (ig.showOver), and back takes it away again.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.more) return;
  const { h, L, t } = ig;
  const { go, btns, name, ask, chip } = ig.more;
  const B = () => RLC.saveBackups;
  const ID = "over/backups";

  /** @type {any} */ let data = null;
  let err = false;
  /** the career whose backups are shown, "" while the careers are listed */
  let open = "";
  let busy = false;
  let rev = 0;

  const draw = () => (rev++, ig.sync());
  async function load(id) {
    try {
      data = await B().invoke("view", { id: id || null });
      err = false;
    } catch (e) {
      ctx.log.warn("backups:", e);
      err = true;
    }
    draw();
  }
  /** one thing at a time, then the list again */
  const run = async (action, payload, done) => {
    if (busy) return;
    busy = true;
    try {
      const r = await B().invoke(action, payload);
      ctx.ui.toast(done(r), "success");
      // the main menu's own list of saves
      if (typeof window.loadPreSaves === "function" && !ig.career()) Promise.resolve(window.loadPreSaves()).catch(() => {});
    } catch (e) {
      ctx.ui.toast(t(L("Das hat nicht geklappt: {why}", "That did not work: {why}"), { why: (e && e.message) || String(e) }), "error");
    }
    busy = false;
    await load(open);
  };
  const count = (n) => t(n === 1 ? L("1 Sicherung", "1 backup") : L("{n} Sicherungen", "{n} backups"), { n });
  const stateOf = (c) => (c.open ? t(L("gerade offen", "open now")) : c.deleted ? t(L("gelöscht", "deleted")) : c.club && c.club !== c.name ? c.club : "");
  const label = (b) => (b.broken ? t(L("Nicht lesbar", "Not readable")) : `${B().day(b.date)}  ·  ${t(L("Saison {n}", "Season {n}"), { n: b.season })}`);

  const restore = async (b) => (await ask(t(L("Diesen Stand zurückholen?", "Restore this backup?")), t(L("Er kommt als neuer Spielstand zu deinen Spielständen. Dein jetziger bleibt, wie er ist.", "It is added to your saved games as a new save. Your current one stays as it is.")), t(L("Zurückholen", "Restore")))) && run("restore", { id: open, key: b.key }, (r) => t(L("Zurückgeholt: «{name}». Du findest ihn bei deinen Spielständen.", "Restored: \"{name}\". You find it in your saved games."), { name: r.name }));
  const remove = async (b) => (await ask(t(L("Diese Sicherung löschen?", "Delete this backup?")), `${label(b)}. ${t(L("Das lässt sich nicht rückgängig machen.", "This cannot be undone."))}`, t(L("Löschen", "Delete")), true)) && run("remove", { id: open, key: b.key }, () => t(L("Sicherung gelöscht", "Backup deleted")));
  const make = () => run("create", {}, () => t(L("Karriere gesichert", "Career backed up")));

  function careers(el) {
    const ld = ig.listDetail({
      id: "saves/c",
      items: data.careers,
      key: (c) => c.id,
      row: (c) => ({ art: ctx.icon("save", 32), title: c.name, sub: [count(c.count), stateOf(c)].filter(Boolean).join("  ·  "), side: ctx.icon("chevron", 24) }),
      detail: (c) => [ig.panel(stateOf(c) || null, name(c.name), ig.kv([[L("Sicherungen", "Backups"), String(c.count)]]), ig.line(L("Zurückholen legt einen neuen Spielstand an. Nichts wird überschrieben.", "Restoring creates a new save. Nothing is overwritten."), "dim")), c.open ? go("saves/now", "save", L("Jetzt sichern", "Back up now"), make) : null],
      run: (c) => ((open = c.id), load(c.id)),
    });
    el.append(h("div", { class: "g-left" }, ig.sec(L("Karriere wählen", "Choose a career")), ig.scroll("saves/c", ld.list)), h("div", { class: "g-right" }, ig.sec(L("Karriere", "Career")), ld.detail));
  }
  function backups(el, c) {
    const kind = (b) => t(B().KIND[b.kind]);
    if (!data.backups.length) return void el.append(h("div", { class: "g-left" }, ig.empty("save", L("Noch keine Sicherung", "No backup yet"), L("Die erste entsteht, sobald du spielst.", "The first one is made as soon as you play."))));
    const ld = ig.listDetail({
      id: "saves/b/" + c.id,
      items: data.backups,
      key: (b) => b.key,
      row: (b) => ({ title: label(b), sub: `${B().clock(b.at)}  ·  ${kind(b)}`, side: b.kind === "manual" ? chip(L("Von dir", "Yours")) : null }),
      detail: (b) => [
        ig.panel(null, name(label(b)), ig.kv([[L("Gesichert am", "Backed up"), B().clock(b.at)], [L("Art", "Type"), kind(b).replace(/^./, (c) => c.toUpperCase())], b.club ? [L("Verein", "Club"), b.club] : null])),
        b.broken ? null : go("saves/restore", "refresh", L("Zurückholen", "Restore"), () => restore(b), { sub: L("Als neuer Spielstand", "As a new save") }),
        b.kind === "game" ? null : btns(ig.btn2("saves/remove", "trash", L("Löschen", "Delete"), () => remove(b))),
      ],
      run: restore,
    });
    el.append(h("div", { class: "g-left" }, ig.sec(count(data.backups.length)), ig.scroll("saves/b", ld.list)), h("div", { class: "g-right" }, ig.sec(L("Dieser Stand", "This backup")), ld.detail));
  }
  function leave() {
    if (!open) return void ig.leaveOver();
    ctx.focus.unmark();
    open = "";
    draw();
  }

  ig.screens.set(ID, {
    shot: "settings",
    mid: 0.05,
    cls: "g-two",
    sig: () => String(rev),
    draw(el) {
      const c = open && data ? data.careers.find((x) => x.id === open) : null;
      el.append(ig.head(c ? c.name : L("Backups", "Backups"), c ? L("Backups", "Backups") : L("Jeder Stand deiner Karrieren", "Every backup of your careers"), leave, L("Zurück", "Back")));
      if (!data) return void el.append(h("div", { class: "g-left" }, ig.empty("save", err ? L("Die Sicherungen konnten nicht gelesen werden", "The backups could not be read") : L("Lädt …", "Loading …"), "")));
      if (!data.careers.length) return void el.append(h("div", { class: "g-left" }, ig.empty("save", L("Noch keine Sicherungen", "No backups yet"), L("Die erste entsteht, sobald du eine Karriere spielst.", "The first one is made as soon as you play a career."))));
      if (c) backups(el, c);
      else careers(el);
    },
    back: leave,
    hints: () => [["confirm", L("Auswählen", "Select")], ["back", L("Zurück", "Back")]],
  });

  RLC.ingame = Object.assign(RLC.ingame || {}, { backups: () => ig.backups() });
  /** opens the page; false when the plugin is off (then its own window would not be there either) */
  ig.backups = () => {
    if (!B()) return false;
    open = "";
    data = null;
    ig.showOver(ID);
    load("");
    return true;
  };
};
