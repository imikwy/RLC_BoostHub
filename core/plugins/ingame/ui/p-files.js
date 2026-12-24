"use strict";

/**
 * A file, picked in the menu (../files.js): for what the game's own pages ask Windows for (a logo, a world, a profile
 * picture) and for every file field of a page. Windows' own window would open behind Rocket League.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.row) return;
  const { h, L, t } = ig;

  const when = (/** @type {number} */ at) => new Date(at).toLocaleDateString(ctx.i18n.language() === "de" ? "de-CH" : "en-GB", { day: "2-digit", month: "short", year: "numeric" });
  /** @param {{ title?: any, pictures?: boolean, exts?: string[], files: any[] }} q @returns {Promise<any>} a number of the list, "windows" or null */
  function show(q) {
    return new Promise((resolve) => {
      const kinds = (q.exts || []).slice(0, 4).join(", ");
      const list = q.files;
      const o = ctx.ui.overlay({
        kind: "wide",
        title: q.title || L("Datei wählen", "Choose a file"),
        text: L("Die neuesten aus Downloads, Desktop, Dokumente und Bilder", "The newest from Downloads, Desktop, Documents and Pictures"),
        render: (el) =>
          el.append(
            !list.length
              ? ig.empty("info", L("Nichts Passendes gefunden", "Nothing that fits was found"), t(L("Lege die Datei ({k}) in deinen Ordner Downloads und öffne das hier nochmal.", "Put the file ({k}) into your Downloads folder and open this again."), { k: kinds }))
              : q.pictures
                ? h("div", { class: "tl-pictures" }, list.map((p, i) => h("button", { class: "tl-picture", "data-focus-key": "tl/file/" + p.id, "data-focus-default": i ? null : "1", title: p.folder, onclick: () => o.close(p.id) }, h("span", null, p.thumb ? h("img", { src: p.thumb, alt: "" }) : ctx.icon("info", 40)), h("small", null, p.name))))
                : h("div", { class: "g-cards g-rows tl-files" }, list.map((p, i) => ig.row({ key: "tl/file/" + p.id, i, first: i === 0, title: p.name, sub: `${p.folder} · ${when(p.at)}`, run: () => o.close(p.id) })))
          ),
        buttons: [
          { label: L("Anderer Ordner (Windows)", "Another folder (Windows)"), value: "windows", onClick: () => void ctx.ui.toast(t(L("Das Fenster von Windows liegt hinter Rocket League: Alt+Tab bringt dich hin.", "The Windows window is behind Rocket League: Alt+Tab takes you there."))) },
          { label: L("Abbrechen", "Cancel") },
        ],
        // (0 is a file too)
        onClose: (v) => resolve(v === undefined ? null : v),
      });
    });
  }
  ctx.on("file.ask", async (/** @type {any} */ q) => {
    const v = await show(q);
    ctx.invoke("file.answer", { id: v });
  });
  ctx.on("file.saved", (/** @type {any} */ q) => ctx.ui.toast(t(L("Gespeichert in Downloads: {name}", "Saved in Downloads: {name}"), { name: q.name }), "success"));

  /** a file field somebody pressed: the menu's list instead, and the page gets the file as if Windows had given it @param {any} input */
  async function field(input) {
    const exts = String(input.accept || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).flatMap((x) => (x === "image/*" ? [".png", ".jpg", ".jpeg", ".webp"] : x === "image/jpeg" ? [".jpg", ".jpeg"] : x === "image/svg+xml" ? [".svg"] : x.startsWith("image/") ? ["." + x.slice(6)] : x.startsWith(".") ? [x] : []));
    const r = await ctx.invoke("file.list", { exts }).catch(() => null);
    const v = await show({ ...(r || { files: [] }), exts, title: L("Bild wählen", "Choose a picture") });
    if (v === "windows") return void click.call(input);
    const f = v == null ? null : await ctx.invoke("file.read", { id: v }).catch(() => null);
    if (!f || !f.ok) return;
    const data = new DataTransfer();
    // (the page may not fetch a data URL: its rules allow it for pictures only)
    const bytes = Uint8Array.from(atob(f.url.slice(f.url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    data.items.add(new File([bytes], f.name, { type: f.mime }));
    input.files = data.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type !== "file" || this.disabled) return click.call(this);
    field(this).catch((/** @type {any} */ e) => ctx.log.warn("file: " + e.message));
  };
};
