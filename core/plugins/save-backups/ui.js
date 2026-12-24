"use strict";

/**
 * Save backups in the window: "Backups" in the menu behind the avatar (in a career) and a button in the main menu
 * next to "Update logs". One dialog: the careers on the left, the chosen one's backups on the right. "Restore" makes
 * a new save, so nothing here can lose a career; only the player's own backups can be deleted.
 */
module.exports = function activate(ctx) {
  const ui = ctx.ui;
  const kit = ui.kit;
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);

  ui.addStyle(`
    .sb { display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 22px; height: min(600px, calc(100vh - 300px)); }
    .sb-list { display: grid; align-content: start; gap: 6px; min-height: 0; overflow-y: auto; padding: 4px 6px 4px 4px; }
    .sb-career { display: grid; gap: 2px; padding: 10px 12px; border: 1px solid transparent; border-radius: 12px; background: none; color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; }
    .sb-career:hover, .sb-career.gp-focus, .sb-career:focus-visible { background: var(--rlc-gold-soft); }
    .sb-career.on { border-color: rgba(240,199,104,.45); background: rgba(240,199,104,.08); }
    .sb-career b { font-size: 15px; overflow-wrap: anywhere; }
    .sb-career small, .sb-row small { color: var(--rlc-text-dim); font-size: 12.5px; }
    .sb-side { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 12px; min-width: 0; min-height: 0; }
    .sb-top { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .sb-top p, .sb-empty { margin: 0; color: var(--rlc-text-dim); font-size: 14px; line-height: 1.5; }
    .sb-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 10px 2px; border-top: 1px solid rgba(255,255,255,.07); }
    .sb-row:first-child { border-top: 0; }
    .sb-row b { display: block; font-size: 15px; }
    .sb-acts { display: flex; gap: 8px; }
  `);

  const KIND = {
    game: L("vom Spiel gesichert", "backed up by the game"),
    season: L("Saisonstart", "season start"),
    manual: L("von dir gesichert", "backed up by you"),
  };
  const locale = () => (String(ctx.t(L("de", "en"))) === "de" ? "de-CH" : "en-GB");
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
  const clock = (iso) => new Date(iso).toLocaleString(locale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  /** is a career on screen? (the main menu has no tab bar) */
  const inCareer = () => !!document.querySelector("#app .navrow");

  let data = null;
  let picked = null;
  let busy = false;

  /** one call at a time; the dialog is drawn again afterwards */
  async function run(box, action, payload, done) {
    if (busy) return;
    busy = true;
    try {
      const r = await ctx.invoke(action, payload);
      if (done) done(r);
    } catch (e) {
      ctx.log.warn(`${action} failed:`, e);
      ui.toast(t("Das hat nicht geklappt: {why}", "That did not work: {why}", { why: (e && e.message) || String(e) }), "error");
    }
    busy = false;
    await load(box);
  }
  async function load(box) {
    try {
      data = await ctx.invoke("view", { id: picked });
      picked = data.picked;
    } catch (e) {
      ctx.log.warn("backups could not be listed:", e);
      data = null;
    }
    ctx.dom.keepFocus(box, () => draw(box));
  }

  async function restore(box, b) {
    const yes = await kit.confirm({
      title: L("Diesen Stand zurückholen?", "Restore this backup?"),
      text: t(
        "Er kommt als neuer Spielstand zu deinen Spielständen. Dein jetziger bleibt, wie er ist.",
        "It is added to your saved games as a new save. Your current one stays as it is."
      ),
      yes: L("Zurückholen", "Restore"),
    });
    if (!yes) return;
    await run(box, "restore", { id: picked, key: b.key }, (r) => {
      ui.toast(t("Zurückgeholt: «{name}». Du findest ihn bei deinen Spielständen.", "Restored: \"{name}\". You find it in your saved games.", { name: r.name }));
      // the game's list of saves, when it is on screen
      if (typeof window.loadPreSaves === "function" && !inCareer()) Promise.resolve(window.loadPreSaves()).catch(() => {});
    });
  }
  async function remove(box, b) {
    const yes = await kit.confirm({
      title: L("Diese Sicherung löschen?", "Delete this backup?"),
      text: t("{date}, Saison {season}. Das lässt sich nicht rückgängig machen.", "{date}, season {season}. This cannot be undone.", { date: b.date ? day(b.date) : clock(b.at), season: b.season || "?" }),
      yes: L("Löschen", "Delete"),
      danger: true,
    });
    if (yes) await run(box, "remove", { id: picked, key: b.key });
  }

  function draw(box) {
    box.textContent = "";
    if (!data) return box.append(h("p", { class: "sb-empty" }, t("Die Sicherungen konnten nicht gelesen werden.", "The backups could not be read.")));
    if (!data.careers.length) return box.append(h("p", { class: "sb-empty" }, t("Noch keine Sicherungen. Die erste entsteht, sobald du eine Karriere spielst.", "No backups yet. The first one is made as soon as you play a career.")));
    const c = data.careers.find((x) => x.id === data.picked);
    const state = (x) => (x.open ? t("gerade offen", "open now") : x.deleted ? t("gelöscht", "deleted") : x.club && x.club !== x.name ? x.club : null);
    box.append(
      h(
        "div",
        { class: "sb-list" },
        data.careers.map((x) =>
          h(
            "button",
            { class: ["sb-career", x === c && "on"], "data-focus-key": `save-backups/career/${x.id}`, onclick: () => ((picked = x.id), load(box)) },
            h("b", null, x.name),
            h("small", null, [t(x.count === 1 ? "1 Sicherung" : "{n} Sicherungen", x.count === 1 ? "1 backup" : "{n} backups", { n: x.count }), state(x)].filter(Boolean).join(" · "))
          )
        )
      ),
      h(
        "div",
        { class: "sb-side" },
        h(
          "div",
          { class: "sb-top" },
          h("p", null, t("Zurückholen legt einen neuen Spielstand an. Nichts wird überschrieben.", "Restoring creates a new save. Nothing is overwritten.")),
          c.open
            ? kit.button(L("Jetzt sichern", "Back up now"), { kind: "gold", key: "save-backups/create", onClick: () => run(box, "create", {}, () => ui.toast(t("Karriere gesichert.", "Career backed up."))) })
            : null
        ),
        h(
          "div",
          { class: "sb-list" },
          data.backups.length
            ? data.backups.map((b) => backupRow(box, b))
            : h("p", { class: "sb-empty" }, t("Diese Karriere hat noch keine Sicherung.", "This career has no backup yet."))
        )
      )
    );
  }
  function backupRow(box, b) {
    return h(
      "div",
      { class: "sb-row" },
      h(
        "div",
        null,
        h("b", null, b.broken ? t("Nicht lesbar", "Not readable") : t("{date} · Saison {season}", "{date} · Season {season}", { date: day(b.date), season: b.season })),
        h("small", null, [clock(b.at), t(KIND[b.kind].de, KIND[b.kind].en), b.club].filter(Boolean).join(" · "))
      ),
      h(
        "div",
        { class: "sb-acts" },
        b.kind === "game" ? null : kit.button(L("Löschen", "Delete"), { small: true, key: `save-backups/remove/${b.key}`, onClick: () => remove(box, b) }),
        b.broken ? null : kit.button(L("Zurückholen", "Restore"), { small: true, key: `save-backups/restore/${b.key}`, onClick: () => restore(box, b) })
      )
    );
  }

  // the menu inside Rocket League draws its own page from these
  RLC.saveBackups = { invoke: (action, q) => ctx.invoke(action, q), KIND, day, clock };

  function open() {
    // that menu is there: its page instead of this window
    if (RLC.ingame && RLC.ingame.backups && RLC.ingame.backups()) return;
    picked = null;
    ui.overlay({
      kind: "wide",
      kicker: L("Spielstände", "Saved games"),
      title: L("Backups", "Backups"),
      render: (body) => {
        const box = h("div", { class: "sb" });
        body.append(box);
        load(box);
      },
    });
  }

  ctx.on("save-failed", (r) =>
    ui.toast(
      r && r.full
        ? t("Deine Karriere konnte nicht gespeichert werden: Die Festplatte ist voll.", "Your career could not be saved: the disk is full.")
        : t("Deine Karriere konnte nicht gespeichert werden: Windows lässt die Datei nicht schreiben.", "Your career could not be saved: Windows does not let the file be written."),
      "error"
    )
  );

  ui.addMenuItem({ id: "save-backups.open", title: L("Backups", "Backups"), icon: "save", order: 15, run: open, visible: inCareer });

  // ------------------------------------------------------------------ the button in the main menu

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  try {
    ctx.hooks.around("hub:langButtonHtml", (next, ...args) => `<button class="btn ghost" data-rlc-save-backups="1" data-focus-key="save-backups/open">${esc(t("Backups", "Backups"))}</button>${next(...args) || ""}`);
  } catch (e) {
    ctx.log.warn("main menu: the language button was not found, no Backups button");
  }
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-rlc-save-backups]") : null;
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  });
};
