"use strict";

/**
 * Staff (window): Team › Staff. Built like the player's own staff page (plugin player-staff), so both feel like
 * one system:
 *  - Home: the staff in one line in the page head (who is on it, wages, wage room, HQ), one even card per role.
 *  - One page per role (kit.subpages): who works there, upgrading and letting go (left), the three tiers (right),
 *    and for the assistant coach / playstyle coach their settings.
 * Manager careers only: the tab hides itself in player careers.
 * All texts about roles and effects come from the main part (action "view"), so they exist only once.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const t = (de, en, vars) => ctx.t({ de, en }, vars);
  const TIER = ["I", "II", "III"];
  const TAB = "staff.overview";

  ctx.i18n.add({
    de: { "staff.section.difficulty": "Schwierigkeit", "staff.section.costs": "Kosten", "staff.section.reports": "Berichte" },
    en: { "staff.section.difficulty": "Difficulty", "staff.section.costs": "Costs", "staff.section.reports": "Reports" },
  });

  const isManager = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career && Array.isArray(s.career.teams) && s.career.mode !== "player");
  };

  let cache = null;
  let busy = false;

  async function load() {
    try {
      const v = await ctx.invoke("view");
      cache = v && v.manager ? v : null;
    } catch (e) {
      ctx.log.warn("staff view failed:", e);
    }
    return cache;
  }
  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  }
  async function reloadGame() {
    try {
      const api = window.hub;
      if (api && typeof api.getState === "function") ctx.game.set("S", await api.getState());
    } catch (e) {
      ctx.log.warn("could not refresh the game state:", e);
    }
    ctx.game.render();
    ctx.ui.update();
  }
  async function run(action, payload, ok) {
    if (busy) return;
    busy = true;
    try {
      const res = await ctx.invoke(action, payload);
      if (res && res.ok) toast(ok(res));
      else toast((res && res.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
    } catch (e) {
      toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
    }
    busy = false;
    await reloadGame();
    await load();
    ctx.ui.refresh();
  }

  // ------------------------------------------------------------------ pages

  const loading = (body) => body.append(kit.empty({ size: "inline", text: { de: "Lädt …", en: "Loading …" } }));
  const notManager = (body) => body.append(kit.empty({ size: "inline", text: { de: "Nur in einer Manager-Karriere.", en: "Only in a manager career." } }));

  const nav = kit.subpages({
    tab: TAB,
    home(body, nav, api) {
      const root = h("div", { class: "stf-root" });
      body.append(root);
      if (cache) draw(root, cache, api);
      else loading(root);
      const before = JSON.stringify(cache);
      load().then((v) => {
        if (!root.isConnected) return;
        if (!v) {
          root.textContent = "";
          notManager(root);
          return;
        }
        if (JSON.stringify(v) === before) return;
        ctx.dom.keepFocus(root, () => {
          root.textContent = "";
          draw(root, v, api);
        });
        ctx.focus.ensure();
      });
    },
    pages: {
      role: {
        title: (p) => {
          if (p.role === "others") return t("Weitere", "Others");
          const r = cache && cache.roles.find((x) => x.key === p.role);
          return r ? ctx.t(r.name) : t("Staff", "Staff");
        },
        render(body, p, nav, api) {
          if (!cache) {
            loading(body);
            load().then((v) => v && ctx.ui.refresh());
            return;
          }
          if (p.role === "others") othersPage(body, cache, api);
          else rolePage(body, cache, p.role, api);
        },
      },
    },
  });

  ctx.ui.addTab({
    id: TAB,
    section: "team",
    title: { de: "Staff", en: "Staff" },
    subtitle: { de: "Scouts, Trainer und Spezialisten deines Clubs.", en: "Your club's scouts, coaches and specialists." },
    order: 30,
    visible: isManager,
    render: (el, api) => nav.render(el, api),
  });

  /** the page's state in one line in the head: who is on the staff, what it costs, the wage room and the HQ */
  function headLine(v) {
    const filled = v.roles.filter((r) => r.hired.length).length;
    const people = v.roles.reduce((n, r) => n + r.hired.length, 0) + v.others.length;
    return h(
      "span",
      { class: "stf-meta" },
      h("b", null, `${filled}/${v.roles.length}`),
      ` ${t("Rollen besetzt", "roles filled")} · `,
      h("b", null, String(people)),
      ` ${people === 1 ? t("Person", "person") : t("Personen", "people")} · `,
      h("b", null, money(v.staffWages)),
      ` ${t("Löhne pro Woche", "wages a week")} · ${t("Spielraum Löhne", "wage room")} `,
      h("b", { class: v.wageRoom < 0 ? "stf-bad" : null }, money(v.wageRoom)),
      " · ",
      v.hq.tier ? `${t("HQ", "HQ")} ${v.hq.name} (${t("Stufe {n}", "level {n}", { n: v.hq.tier })})` : t("Kein HQ: höhere Stufen brauchen eins", "No HQ: higher tiers need one")
    );
  }

  function draw(root, v, api) {
    if (api && api.head) api.head({ sub: headLine(v) });
    const cards = v.roles.map((r) => {
      const top = r.hired.reduce((m, x) => (x.tier > (m ? m.tier : 0) ? x : m), null);
      const chip = r.max > 1 ? (r.hired.length ? `${r.hired.length} / ${r.max}` : null) : top ? t("Stufe {n}", "Tier {n}", { n: TIER[top.tier - 1] }) : null;
      const wage = r.hired.reduce((n, x) => n + x.wage, 0);
      const away = r.hired.map(busyText).filter(Boolean)[0];
      return h(
        "button",
        { class: ["stf-role", r.hired.length ? "on" : "free"], "data-focus-key": "stf/role/" + r.key, onclick: () => nav.open("role", { role: r.key }) },
        h("div", { class: "stf-role-h" }, ctx.icon(r.icon, 18), h("span", null, ctx.t(r.name)), chip ? h("em", null, chip) : h("em", { class: "free" }, t("Frei", "Open"))),
        r.hired.length
          ? [
              h("b", { class: "stf-role-n" }, r.hired.map((x) => x.name).join(", ")),
              h("span", { class: "stf-line" }, t("{money} pro Woche", "{money} a week", { money: money(wage) })),
              away ? h("span", { class: "stf-line stf-busy" }, away) : null,
              h("span", { class: "stf-effect" }, ctx.t(top.effect)),
            ]
          : [h("span", { class: "stf-line stf-clamp" }, ctx.t(r.summary)), h("span", { class: "stf-go" }, t("Stufen ansehen", "See the tiers"))]
      );
    });
    if (v.others.length) {
      cards.push(
        h(
          "button",
          { class: "stf-role on", "data-focus-key": "stf/role/others", onclick: () => nav.open("role", { role: "others" }) },
          h("div", { class: "stf-role-h" }, ctx.icon("users", 18), h("span", null, t("Weitere", "Others")), h("em", null, String(v.others.length))),
          h("span", { class: "stf-line stf-clamp" }, t("Aus einer älteren Staff-Mod: kosten Lohn, wirken hier nicht.", "From an older staff mod: they cost wages but have no effect here.")),
          h("span", { class: "stf-go" }, t("Ansehen", "View"))
        )
      );
    }
    root.append(h("div", { class: "stf-roles" }, cards));
  }

  // ------------------------------------------------------------------ one role

  function rolePage(body, v, key, api) {
    const r = v.roles.find((x) => x.key === key);
    if (!r) return notManager(body);
    const wage = r.hired.reduce((n, x) => n + x.wage, 0);
    if (api && api.head) {
      api.head({
        sub: r.max > 1
          ? t("{a} von {b} Plätzen besetzt · {money} pro Woche", "{a} of {b} places taken · {money} a week", { a: r.hired.length, b: r.max, money: money(wage) })
          : r.hired.length
            ? t("Besetzt · {money} pro Woche", "Filled · {money} a week", { money: money(wage) })
            : t("Frei · eine Person", "Open · one person"),
      });
    }

    // left: what the role does, who works there, its settings
    const left = h(
      "div",
      { class: "stf-card" },
      h("div", { class: "stf-card-h" }, ctx.icon(r.icon, 18), h("b", null, ctx.t(r.name)), h("small", null, r.max > 1 ? t("Bis zu {n} Personen", "Up to {n} people", { n: r.max }) : t("Eine Person", "One person"))),
      h("p", { class: "stf-text" }, ctx.t(r.summary)),
      h("div", { class: "stf-sec" }, r.max > 1 ? t("Angestellt", "Employed") : t("Aktuell", "Current"))
    );
    if (!r.hired.length) left.append(h("p", { class: "stf-line" }, t("Niemand. Wähle rechts eine Stufe.", "Nobody. Pick a tier on the right.")));
    else
      left.append(
        h(
          "div",
          { class: "stf-rows" },
          r.hired.map((m) => {
            const next = r.max > 1 && m.tier < 3 ? r.tiers[m.tier] : null;
            const away = busyText(m);
            return h(
              "div",
              { class: "stf-member" },
              h("span", { class: "stf-tier num" }, TIER[m.tier - 1]),
              h("div", { class: "stf-member-text" }, h("b", null, m.name), h("span", null, ctx.t(m.effect)), away ? h("span", { class: "stf-busy" }, away) : null),
              h("span", { class: "stf-wage num" }, money(m.wage)),
              next
                ? kit.button(next.locked ? t("Stufe {n}: HQ fehlt", "Tier {n}: no HQ", { n: TIER[next.tier - 1] }) : t("Auf Stufe {n}", "To tier {n}", { n: TIER[next.tier - 1] }), {
                    small: true,
                    key: "stf/up/" + m.id,
                    disabled: busy || next.locked,
                    onClick: () => hire(r, next, m.id),
                  })
                : null,
              kit.button(t("Entlassen", "Let go"), { small: true, kind: "ghost", key: "stf/fire/" + m.id, disabled: busy || !!m.busy, onClick: () => fire(m) })
            );
          })
        )
      );

    if (key === "assistant_coach" && r.hired.length) {
      const tier = r.hired[0].tier;
      left.append(
        h("div", { class: "stf-sec" }, t("Training", "Training")),
        kit.field({
          label: t("Auto-Training", "Auto training"),
          text: t("Trainiert, sobald die Pause von {n} Tagen vorbei ist.", "Trains as soon as the {n}-day break is over.", { n: v.cooldown }),
          control: kit.toggle({
            value: v.autoTrain,
            key: "stf/auto",
            disabled: busy,
            onChange: () => run("autoTrain", { autoTrain: !v.autoTrain }, () => (v.autoTrain ? t("Auto-Training aus", "Auto training off") : t("Auto-Training an", "Auto training on"))),
          }),
        }),
        tier >= 2
          ? kit.field({
              label: t("Leere Plätze füllen", "Fill empty slots"),
              text: t("Setzt Spieler mit dem meisten Potenzial ein.", "Puts in the players with the most potential."),
              control: kit.toggle({ value: v.autoFill, key: "stf/fill", disabled: busy, onChange: () => run("autoTrain", { autoFill: !v.autoFill }, () => t("Gespeichert", "Saved")) }),
            })
          : h("p", { class: "stf-line" }, t("Ab Stufe II stellt er die Trainingsgruppe selbst zusammen.", "From tier II he picks the training group himself."))
      );
    }
    if (key === "playstyle_coach") {
      left.append(h("div", { class: "stf-sec" }, t("Schwerpunkt", "Focus")));
      if (!v.stylesOn) left.append(h("p", { class: "stf-line" }, t("Spielstile gibt es nur mit dem Bot-System V2 oder V3 und den Community-Bots.", "Playstyles exist only with bot system V2 or V3 and the community bots.")));
      else
        left.append(
          kit.pills({
            key: "stf/style",
            className: "stf-styles",
            value: v.styleFocus,
            items: v.styles.map((st) => ({ id: st.key, title: st.name })),
            onSelect: (id) => {
              if (busy || id === v.styleFocus) return;
              const st = v.styles.find((x) => x.key === id);
              run("styleFocus", { style: id }, () => t("Schwerpunkt: {name}", "Focus: {name}", { name: st ? st.name : id }));
            },
          }),
          h("p", { class: "stf-line" }, t("{n} Spieler im Kader passen zu diesem Stil.", "{n} players in the squad match this style.", { n: v.styleCount }))
        );
    }

    // right: the three tiers as rows
    const current = r.max === 1 && r.hired[0] ? r.hired[0].tier : 0;
    const full = r.max > 1 && r.hired.length >= r.max;
    const right = h(
      "div",
      { class: "stf-card" },
      h("div", { class: "stf-card-h" }, h("b", null, r.max > 1 ? t("Neu einstellen", "Hire") : t("Stufen", "Tiers")), h("small", null, v.hq.tier ? t("Dein HQ: {name}", "Your HQ: {name}", { name: v.hq.name }) : t("Noch kein HQ", "No HQ yet"))),
      h(
        "div",
        { class: "stf-rows" },
        r.tiers.map((x) => {
          const isNow = current === x.tier;
          const label = isNow
            ? t("Aktuelle Stufe", "Current tier")
            : x.locked
              ? t("Braucht HQ «{hq}»", 'Needs the "{hq}" HQ', { hq: x.needName })
              : full
                ? t("Alle Plätze besetzt", "All places taken")
                : current
                  ? x.tier > current
                    ? t("Aufsteigen", "Upgrade")
                    : t("Zurückstufen", "Downgrade")
                  : t("Einstellen", "Hire");
          return h(
            "div",
            { class: ["stf-tierrow", isNow && "now", x.locked && "locked"] },
            h("span", { class: "stf-tier num" }, TIER[x.tier - 1]),
            h(
              "div",
              { class: "stf-member-text" },
              h("b", null, ctx.t(x.effect)),
              h(
                "span",
                null,
                t("{wage} pro Woche", "{wage} a week", { wage: money(x.wage) }) +
                  (x.fee ? t(" · Handgeld {fee}", " · signing fee {fee}", { fee: money(x.fee) }) : "") +
                  (x.needHq ? ` · ${t("HQ {name}", "HQ {name}", { name: x.needName })}` : ` · ${t("ohne HQ", "no HQ")}`)
              )
            ),
            kit.button(label, { small: true, kind: isNow ? "ghost" : "", key: `stf/hire/${r.key}/${x.tier}`, disabled: busy || isNow || x.locked || full, onClick: () => hire(r, x) })
          );
        })
      )
    );
    body.append(h("div", { class: "stf-cols" }, left, right));
  }

  function othersPage(body, v, api) {
    if (api && api.head) api.head({ sub: t("Rollen, die dieses Plugin nicht kennt", "Roles this plugin does not know") });
    body.append(
      h(
        "div",
        { class: "stf-cols one" },
        h(
          "div",
          { class: "stf-card" },
          h("p", { class: "stf-text" }, t("Diese Leute stammen aus einer älteren Staff-Mod. Sie kosten Lohn, haben hier aber keine Wirkung.", "These people come from an older staff mod. They cost wages but have no effect here.")),
          v.others.length
            ? h(
                "div",
                { class: "stf-rows" },
                v.others.map((m) =>
                  h(
                    "div",
                    { class: "stf-member" },
                    h("div", { class: "stf-member-text" }, h("b", null, m.name), h("span", null, m.role)),
                    h("span", { class: "stf-wage num" }, money(m.wage)),
                    kit.button(t("Entlassen", "Let go"), { small: true, kind: "ghost", key: "stf/fire/" + m.id, disabled: busy, onClick: () => fire(m) })
                  )
                )
              )
            : h("p", { class: "stf-line" }, t("Niemand mehr.", "Nobody left."))
        )
      )
    );
  }

  function busyText(m) {
    if (m.busy === "job") return m.watching ? t("Beobachtet {name} bis {date}", "Watching {name} until {date}", { name: m.watching, date: fmtDate(m.until) }) : t("Unterwegs bis {date}", "Away until {date}", { date: fmtDate(m.until) });
    if (m.busy === "reserved") return t("Talentsuche bis {date}", "Talent search until {date}", { date: fmtDate(m.until) });
    return null;
  }

  function hire(role, tier, memberId) {
    const fee = tier.fee ? t(" · Handgeld {money}", " · signing fee {money}", { money: money(tier.fee) }) : "";
    run("hire", { role: role.key, tier: tier.tier, memberId }, (r) => t("{name} arbeitet jetzt auf Stufe {n}{fee}", "{name} now works at tier {n}{fee}", { name: r.name, n: TIER[tier.tier - 1], fee: r.fee ? fee : "" }));
  }
  /** letting someone go asks first in the menu's own dialog, like on the player's own staff page */
  async function fire(m) {
    if (busy) return;
    const ok = await kit.confirm({
      title: t("{name} entlassen?", "Let {name} go?", { name: m.name }),
      text: t("{name} verlässt den Club sofort.", "{name} leaves the club straight away.", { name: m.name }),
      yes: { de: "Entlassen", en: "Let go" },
      danger: true,
    });
    if (ok) run("fire", { id: m.id }, () => t("{name} wurde entlassen", "{name} was let go", { name: m.name }));
  }

  function money(v) {
    return ctx.ui.money(v || 0);
  }
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "";
    const lang = typeof RLC !== "undefined" && RLC.i18n ? RLC.i18n.language : "en";
    try {
      return new Intl.DateTimeFormat(lang === "de" ? "de-CH" : lang === "en" ? "en-GB" : lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) {
      return iso.slice(0, 10);
    }
  }

  ctx.ui.addStyle(CSS);
  // the menu inside Rocket League draws the staff its own way
  if (typeof RLC !== "undefined") RLC.staff = { view: () => ctx.invoke("view"), invoke: (name, payload) => ctx.invoke(name, payload), busy: busyText };
};

// the role cards are built like the player's own staff page (.ps-role in plugin player-staff)
const CSS = `
.stf-meta b { color: var(--rlc-text); font-family: var(--rlc-font-num); font-weight: 700; }
.stf-meta b.stf-bad { color: var(--rlc-bad); }

.stf-roles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 18px; }
.stf-role, .stf-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 20px 22px 18px; border-radius: 22px;
  background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08);
  box-shadow: 0 18px 40px rgba(0,0,0,.25); color: var(--rlc-text); text-align: left; font: inherit; }
.stf-role { cursor: pointer; min-height: clamp(190px, 27vh, 260px); align-items: stretch; justify-content: flex-start; transition: border-color var(--rlc-speed), background var(--rlc-speed); }
.stf-role > * { align-self: stretch; width: auto; }
.stf-role:hover, .stf-role:focus-visible, .stf-role.gp-focus { border-color: rgba(240,199,104,.55); }
.stf-role.free .stf-role-name, .stf-role.free h3 { color: var(--rlc-text-dim); } /* an open role is the same card as a filled one, like the player's own staff */
.stf-role-h, .stf-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; color: var(--rlc-text-dim); font-size: 14px; font-weight: 650; min-width: 0; }
.stf-role-h > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.stf-role-h .rlc-icon, .stf-card-h .rlc-icon { color: var(--rlc-gold); flex: none; }
.stf-role-h em { margin-left: auto; flex: none; font-style: normal; padding: 3px 10px; border-radius: 999px; background: rgba(240,199,104,.12); color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; letter-spacing: .04em; }
.stf-role-h em.free { background: rgba(255,255,255,.06); color: var(--rlc-text-faint); }
.stf-role-n { font-size: 20px; font-weight: 800; line-height: 1.2; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.stf-line { display: block; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; margin: 2px 0; }
.stf-clamp { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; }
.stf-busy { color: var(--rlc-gold) !important; }
.stf-effect { margin-top: auto; padding-top: 8px; border-top: 1px solid var(--rlc-line); color: var(--rlc-text); font-size: 13px; line-height: 1.4; }
.stf-go { margin-top: auto; color: var(--rlc-gold); font-size: 14px; font-weight: 650; }

.stf-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 22px; align-items: start; }
.stf-cols.one { grid-template-columns: minmax(0, 820px); }
.stf-card { cursor: default; }
.stf-card-h b { color: var(--rlc-text); font-size: 19px; }
.stf-card-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13px; font-weight: 500; }
.stf-text { margin: 0 0 4px; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.5; }
.stf-sec { margin: 14px 0 2px; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.stf-card .rlc-row { padding: 10px 0; }
.stf-card .rlc-pills { margin: 6px 0 4px; align-self: flex-start; }

.stf-rows { display: flex; flex-direction: column; max-height: calc(100vh - 560px); min-height: 0; overflow: auto; }
.stf-rows::-webkit-scrollbar { width: 8px; }
.stf-rows::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.stf-member, .stf-tierrow { display: flex; align-items: center; gap: 14px; padding: 12px 0; border-top: 1px solid var(--rlc-line); }
.stf-member:first-child, .stf-tierrow:first-child { border-top: 0; }
.stf-tier { flex: none; min-width: 34px; height: 24px; display: inline-grid; place-items: center; border-radius: 999px; border: 1px solid rgba(229,180,83,.55); color: var(--rlc-gold-2); font-size: 12px; font-weight: 750; }
.stf-member-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; text-align: left; }
.stf-member-text b { font-weight: 650; font-size: 15px; }
.stf-member-text span { color: var(--rlc-text-dim); font-size: 13px; }
.stf-wage { color: var(--rlc-text-dim); font-size: 14px; min-width: 76px; text-align: right; }
.stf-tierrow.now { box-shadow: inset 3px 0 0 var(--rlc-gold); padding-left: 14px; background: rgba(229,180,83,.06); border-radius: 10px; }
.stf-tierrow.locked .stf-member-text { opacity: .6; }
@media (max-width: 1500px) { .stf-roles { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
@media (max-width: 1300px) { .stf-roles { grid-template-columns: repeat(3, minmax(0, 1fr)); } .stf-cols { grid-template-columns: 1fr; } }
`;
