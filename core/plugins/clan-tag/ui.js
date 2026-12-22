"use strict";

module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const { ui } = ctx;
  const strings = [
    { de: "Einladung anfragen", en: "Request invitation" },
    { de: "Kürzel", en: "Tag" },
    { de: "Clanname", en: "Clan name" },
    { de: "Clan gründen", en: "Create clan" },
    { de: "Clan bearbeiten", en: "Edit clan" },
    { de: "Eigener Clan", en: "Custom" },
    { de: "Teamclan", en: "Team-linked" },
    { de: "Tritt für einen Teamclan einem Team bei", en: "Join a team to create a team clan" },
    { de: "Dein Team hat bereits einen Clan", en: "Your team already has a clan" },
    { de: "Erstellen", en: "Create" },
    { de: "Speichern", en: "Save" },
    { de: "Abbrechen", en: "Cancel" },
    { de: "Clan verlassen?", en: "Leave clan?" },
    { de: "Clan auflösen?", en: "Disband clan?" },
    { de: "Verlassen", en: "Leave" },
    { de: "Auflösen", en: "Disband" },
    { de: "Kürzel anzeigen", en: "Show tag" },
    { de: "An", en: "On" },
    { de: "Aus", en: "Off" },
    { de: "Bearbeiten", en: "Edit" },
    { de: "Einladen", en: "Invite" },
    { de: "Mitglieder", en: "Members" },
    { de: "Spieler suchen", en: "Search players" },
    { de: "Suchen", en: "Search" },
    { de: "Zurück", en: "Back" },
    { de: "Keine verfügbaren Spieler", en: "No available players" },
    { de: "Clan-Einladungen", en: "Clan invitations" },
    { de: "Clan-Einladung", en: "Clan invitation" },
    { de: "Noch keine Einladungen", en: "No invitations yet" },
    { de: "Verlasse zuerst deinen Clan", en: "Leave your current clan first" },
    { de: "Annehmen", en: "Accept" },
    { de: "Ablehnen", en: "Decline" },
    { de: "Gemeinsame Spiele", en: "Matches together" },
    { de: "Siege", en: "Wins" },
    { de: "Bester Partner", en: "Best partner" },
    { de: "Spielverlauf", en: "Match history" },
    { de: "Sieg", en: "Win" },
    { de: "Niederlage", en: "Loss" },
    { de: "Leerzeichen", en: "Space" },
    { de: "Übernehmen", en: "Apply" },
    { de: "Nicht verfügbar", en: "Unavailable" },
    { de: "Im Spiel nicht verfügbar", en: "Unavailable during a match" },
    { de: "In {n} Tagen erneut versuchen", en: "Try again in {n} days" },
    { de: "Einladung angenommen", en: "Invitation accepted" },
    { de: "Clan aktualisiert", en: "Clan updated" },
    { de: "Ich spiele mit Freunden", en: "Playing with friends" },
    { de: "Kürzel sind nichts für mich", en: "Tags aren't for me" },
    { de: "Warte vor der nächsten Einladung", en: "Wait before inviting again" },
    { de: "2–4 Buchstaben A–Z oder Ziffern", en: "Use 2–4 letters A–Z or digits" },
    { de: "3–32 Zeichen eingeben", en: "Use 3–32 characters" },
  ];
  const byEnglish = new Map(strings.map((x) => [x.en, x]));
  const t = (en, vars) => ctx.t(byEnglish.get(en) || { en }, vars);
  const tab = "clan-tag.garage";
  // Garage and the keyboard overlay have separate shadow roots.
  ui.addStyle(`
    .ct-layout { container-type:inline-size; width:100%; min-width:0 }
    .ct-page { display:grid; grid-template-columns:minmax(0,1.08fr) minmax(0,1fr);
      gap:clamp(16px,2cqw,30px); align-items:start; max-width:1200px; padding:4px 4px 26px }
    .ct-box { display:flex; flex-direction:column; gap:16px; min-width:0;
      background:var(--rlc-surface-solid); border:1px solid var(--rlc-line-2);
      border-radius:18px; padding:clamp(16px,2.2cqw,30px); line-height:1.45 }
    .ct-page :is(div,b,strong,small,h3,button), .ct-draft {
      min-width:0; max-width:100%; white-space:normal; overflow-wrap:anywhere }
    .ct-box h3 { font-size:clamp(20px,2cqw,26px); font-weight:750; line-height:1.2;
      margin:0; padding-bottom:16px; border-bottom:1px solid var(--rlc-line-2) }
    .ct-box small { display:block; font-size:12px; font-weight:700; color:var(--rlc-gold);
      text-transform:uppercase; letter-spacing:.09em }
    .ct-box .ct-hint { display:block; color:var(--rlc-text-dim); font-size:14px; line-height:1.5 }
    .ct-box strong { display:block; font-size:clamp(21px,2.3cqw,30px); line-height:1.25 }
    .ct-preview { padding:15px 18px; background:var(--rlc-bg-2); border-radius:12px; border-left:3px solid var(--rlc-gold) }
    .ct-preview span { color:var(--rlc-gold) }
    .ct-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap }
    .ct-page .rlc-btn { height:auto; min-height:40px; line-height:1.3 }
    .ct-field { display:grid; grid-template-columns:minmax(0,1fr) 46px; gap:10px }
    .ct-field .rlc-input { width:100%; min-width:0; height:46px; padding-inline:14px }
    .ct-field .rlc-btn { padding:0; border-radius:11px; font-size:18px }
    .ct-page button[data-focus-key="clan/save"] { min-height:46px; font-size:15px; margin-top:4px }
    .ct-invite { display:grid; gap:16px }
    .ct-invite b { font-size:19px; line-height:1.4 }
    .ct-invite + .ct-invite { padding-top:18px; border-top:1px solid var(--rlc-line-2) }
    .ct-keys { display:grid; grid-template-columns:repeat(9,minmax(0,1fr)); gap:6px; margin:14px 0 }
    .ct-keys button.rlc-btn { min-width:0; padding:8px 0 }
    @container (max-width:560px) { .ct-page { grid-template-columns:minmax(0,1fr) } }
  `);
  const box = (...items) => h("div", { class: "ct-box" }, ...items);
  const row = (...items) => h("div", { class: "ct-row" }, ...items);
  const heading = (text) => h("h3", null, t(text));
  const hint = (text) => h("div", { class: "ct-hint" }, t(text));
  const label = (text) => h("small", null, t(text));
  function button(key, text, onclick, active = false, disabled = false) {
    return h(
      "button",
      { class: "rlc-btn small" + (active ? " gold" : ""), "data-focus-key": "clan/" + key, disabled: disabled || null, onclick },
      text,
    );
  }
  function field(key, value, limit, set) {
    const input = ui.kit.input({ key: "clan/" + key, value, maxLength: limit, placeholder: t(key), onInput: set });
    const keyboard = () => {
      let draft = input.value;
      ui.overlay({
        kind: "popup",
        title: t(key),
        render(body) {
          const preview = h("strong", {class:"ct-draft"}, draft || "…");
          const change = (v) => {
            draft = v.slice(0, limit);
            preview.textContent = draft || "…";
          };
          const keys = h("div", { class: "ct-keys" });
          body.append(preview, keys);
          function draw(lower) {
            const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
            keys.replaceChildren(
              ...[...((lower ? abc.toLowerCase() : abc) + "0123456789")].map((ch) => button("key/" + ch, ch, () => change(draft + ch))),
            );
          }
          let lower = false;
          draw(lower);
          body.append(
            row(
              limit > 4 ? button("case", "Aa", () => draw((lower = !lower))) : null,
              limit > 4 ? button("space", t("Space"), () => change(draft + " ")) : null,
              button("erase", "⌫", () => change(draft.slice(0, -1))),
            ),
          );
        },
        buttons: [
          {
            label: t("Apply"),
            kind: "gold",
            onClick: () => {
              input.value = draft;
              set(draft);
            },
          },
        ],
      });
    };
    return h("div", {class:"ct-field"}, input, button("pad/" + key, "⌨", keyboard));
  }
  ui.addTab({
    id: tab,
    section: "garage",
    order: 30,
    title: { en: "Clan-tag", de: "Clan-Kürzel" },
    visible: () => Array.isArray(ctx.game.snapshot()?.career?.teams),
    render(el) {
      let alive = true,
        mode = "",
        v,
        team = false,
        tag = "",
        name = "",
        search = "",
        serial = 0;
      async function load() {
        const n = ++serial;
        const data = await ctx.invoke("view", mode === "invite" ? { search } : {});
        if (!alive || serial !== n || !data) return;
        v = data;
        if (v.manager) team = true;
        draw();
      }
      async function run(op, args = {}) {
        if (
          ["leave", "disband"].includes(op) &&
          !(await ui.kit.confirm({
            title: t(op === "leave" ? "Leave clan?" : "Disband clan?"),
            text: v.c.name,
            yes: t(op === "leave" ? "Leave" : "Disband"),
            danger: true,
          }))
        )
          return;
        const r = await ctx.invoke("change", { op, ...args });
        if (!r?.ok || r.refused) {
          ui.toast(
            [
              t(r?.reason || r?.error || "Unavailable"),
              r?.tag ? "[" + r.tag + "]" : "",
              r?.days ? t("Try again in {n} days", { n: r.days }) : "",
            ]
              .filter(Boolean)
              .join(" · "),
            "error",
          );
        } else {
          ui.toast(t(op === "invite" ? "Invitation accepted" : "Clan updated"));
          mode = "";
          tag = name = search = "";
          team = false;
          ctx.events.emit("clan-tag:changed");
          try {
            await ctx.game.refresh();
          } catch {
            ctx.game.render();
          }
          ui.update();
        }
        if (alive) load();
      }
      function draw() {
        const c = v.c;
        const left = box(),
          right = box();
        const page = h("div", { class: "ct-page" }, left, right);
        if (!c || mode === "edit") {
          const linked = c ? c.team != null : team;
          const choose = (b) => {
            team = b;
            tag = b ? v.suggestions[0] || "" : "";
            draw();
          };
          left.append(heading(c ? "Edit clan" : "Create clan"));
          if (!c)
            left.append(
              row(
                !v.manager ? button("custom", t("Custom"), () => choose(false), !team) : null,
                button("team", t("Team-linked"), () => choose(true), team, !v.team || v.existing),
              ),
            );
          if (!v.team) left.append(hint("Join a team to create a team clan"));
          else if (v.existing && !c) left.append(hint("Your team already has a clan"));
          if (!c && v.declined) left.append(button("request",t("Request invitation"),()=>run("request")));
          const preview = h("strong", {class:"ct-preview"});
          const update = (val) => {
            tag = val.toUpperCase();
            preview.replaceChildren(h("span", null, "[" + (tag || "TAG") + "]"), " " + v.me);
          };
          update(tag);
          const tagField = field("Tag", tag, 4, update);
          tagField.querySelector("input").style.textTransform = "uppercase";
          left.append(preview, tagField);
          if (linked)
            left.append(
              row(
                ...v.suggestions.map((x) =>
                  button(x, x, () => {
                    tag = x;
                    draw();
                  }),
                ),
              ),
              h("b", null, v.team || "—"),
            );
          else left.append(field("Clan name", name, 32, (val) => (name = val)));
          left.append(
            button(
              "save",
              t(c ? "Save" : "Create"),
              () => run(c ? "edit" : "create", { team: linked, tag, name }),
              true,
              linked && !v.team,
            ),
          );
          if (c)
            left.append(
              button("cancel", t("Cancel"), () => {
                mode = "";
                draw();
              }),
            );
        } else {
          left.append(
            label(c.team == null ? "Custom" : "Team-linked"),
            h("strong", null, "[" + c.tag + "] " + c.name),
            h("b", null, (v.show ? "[" + c.tag + "] " : "") + v.me),
            row(
              button("show", t("Show tag") + " · " + t(v.show ? "On" : "Off"), () => run("show"), v.show),
              v.leader
                ? button("edit", t("Edit"), () => {
                    mode = "edit";
                    tag = c.tag;
                    name = c.name;
                    draw();
                  })
                : null,
              v.leader
                ? button(
                    "invite",
                    t("Invite"),
                    () => {
                      mode = "invite";
                      load();
                    },
                    true,
                    c.team == null && c.members.length >= 20,
                  )
                : null,
            ),
            label("Members"),
            ...v.names.map((n, i) => h("div", null, (c.members[i] === c.leader ? "★ " : "") + n)),
            row(
              !v.manager ? button("leave", t("Leave"), () => run("leave")) : null,
              v.leader ? button("disband", t("Disband"), () => run("disband")) : null,
            ),
          );
        }
        if (mode === "invite" && c) {
          right.append(
            heading("Invite"),
            field("Search players", search, 64, (x) => (search = x)),
            row(
              button("find", t("Search"), load, true),
              button("back", t("Back"), () => {
                mode = "";
                draw();
              }),
            ),
          );
          for (const p of v.candidates)
            right.append(
              button(
                "player/" + p.id,
                p.name + (p.days ? " · " + t("Try again in {n} days", { n: p.days }) : ""),
                () => run("invite", { id: p.id }),
                false,
                !!p.days,
              ),
            );
          if (!v.candidates.length) right.append(label("No available players"));
        } else {
          if (!c || v.invites.length) {
            right.append(heading("Clan invitations"));
            if (!v.invites.length) right.append(h("b", null, t("No invitations yet")));
            if (c) right.append(hint("Leave your current clan first"));
            for (const x of v.invites)
              right.append(h("div", {class:"ct-invite"},
                h("b", null, x.name),
                row(
                  ...[true, false].map((yes) =>
                    button("answer/" + x.id + yes, t(yes ? "Accept" : "Decline"), () => run("answer", { id: x.id, yes }), yes, yes && !!c),
                  ),
                ),
              ));
          }
          if (c) {
            right.append(
              label("Matches together"),
              h("strong", null, String(c.games)),
              h("b", null, t("Wins") + " · " + c.wins + " / " + Math.round((c.wins * 100) / (c.games || 1)) + "%"),
              label("Best partner"),
              h("b", null, v.best || "—"),
              label("Match history"),
            );
            for (const x of c.history)
              right.append(h("div", null, x.date + " · " + t(x.won ? "Win" : "Loss") + " · " + x.names.join(", ")));
          }
        }
        el.replaceChildren(h("div", {class:"ct-layout"}, page));
        if (!ctx.input.pointer && ctx.focus.mark) {
          const start = page.querySelector((mode === "invite" ? ".ct-box:last-child " : "") + "button:not(:disabled)");
          if (start) ctx.focus.mark(start, true);
        }
      }
      const off = ui.onAction?.((action) => {
        if (!alive || !v || ui.overlayOpen || ui.page !== tab || !el.contains(ctx.focus.current)) return false;
        if (action === "back" && mode) {
          mode = "";
          load();
          return true;
        }
        if (action === "prev" || action === "next") {
          const cols = el.querySelectorAll(".ct-box");
          const target = cols[cols[0].contains(ctx.focus.current) ? 1 : 0]?.querySelector("button:not(:disabled),input");
          if (target) {
            ctx.focus.mark(target, true);
            return true;
          }
        }
        return false;
      });
      load();
      return () => {
        alive = false;
        off?.();
      };
    },
  });
  // for another menu (the "ingame" plugin draws its own page): the data, and the texts for a refusal
  if (typeof RLC !== "undefined") RLC.clanTag = {
    view: (/** @type {string} */ search) => ctx.invoke("view", { search: search || "" }),
    change: (/** @type {any} */ args) => ctx.invoke("change", args),
    changed: () => {
      ctx.events.emit("clan-tag:changed");
      ctx.game.refresh();
    },
    text: t,
  };

};
