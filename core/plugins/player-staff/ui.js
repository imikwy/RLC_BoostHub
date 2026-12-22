"use strict";

/**
 * Personal staff (game window): Team → Staff (where the manager's club staff is too).
 *  - Home: open decisions (the personal coach against the club coach), what the staff costs a week in one line,
 *    one even card per role (who, tier, manner, what they think of you, what they do), the social media manager too.
 *  - One page per role: who they are and letting them go (left), the candidates (right). The social media manager's
 *    page also shows his last posts and leads to Career → Socials, where you switch what he posts.
 *  - Other plugins open a role's page with ctx.events.emit("player-staff:open", { role }).
 *  - Talking to them is a chat in the △ panel (plugin social, Messages), like with everyone else.
 */
module.exports = function activate(ctx) {
  const kit = ctx.ui.kit;
  const { h } = ctx.dom;
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const TAB = "player-staff.staff";
  const ROLES = ["coach", "mental", "physio", "analyst", "social"];

  const ROLE = {
    coach: L("Persönlicher Coach", "Personal coach"),
    mental: L("Mentalcoach", "Mental coach"),
    physio: L("Physio", "Physio"),
    analyst: L("Analyst", "Analyst"),
    social: L("Social-Media-Manager", "Social media manager"),
  };
  const ROLE_TEXT = {
    coach: L("Holt mehr aus deinem Training und trainiert mit deinen Mitspielern.", "Gets more out of your training and trains with your team-mates."),
    mental: L("Hält deinen Kopf ruhig, Niederlagen treffen dich weniger.", "Keeps your head calm, defeats hurt you less."),
    physio: L("Weniger Belastung, fitterer Körper, kürzere Verletzungen.", "Less load, a fitter body, shorter injuries."),
    analyst: L("Bericht vor jeder Serie, an Spieltagen etwas schärfer.", "A report before every series, a little sharper on match days."),
    social: L("Postet für dich auf Y, deine Kanäle wachsen schneller; ab Stufe II kündigt er Videos und Streams an, ab III beruhigt er die Fans.", "Posts for you on Y and your channels grow faster; from tier II he announces videos and streams, from III he calms the fans."),
  };
  const ICON = { coach: "dumbbell", mental: "pulse", physio: "check", analyst: "chart", social: "chat" };
  const MANNER = { calm: L("ruhig", "calm"), demanding: L("fordernd", "demanding"), easy: L("locker", "easy-going"), analytical: L("analytisch", "analytical") };
  const TIER = ["", "I", "II", "III"];

  ctx.ui.addStyle(`
    .ps-bar { position: relative; height: 6px; border-radius: 3px; background: var(--rlc-line); overflow: hidden; margin: 8px 0 4px; }
    .ps-bar i { position: absolute; top: 0; bottom: 0; background: var(--rlc-gold, #e5b453); }
    .ps-bar i.neg { background: var(--rlc-bad); }
    .ps-bar span { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: var(--rlc-text-dim); opacity: .5; }
    .ps-line { display: block; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; margin: 2px 0; }
    .ps-roles { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 22px; align-items: stretch; }
    .ps-role, .ps-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 22px 26px 20px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); color: var(--rlc-text); text-align: left; font: inherit; }
    .ps-role { cursor: pointer; min-height: 250px; transition: border-color var(--rlc-speed), background var(--rlc-speed), transform .12s; }
    .ps-role { align-items: stretch; justify-content: flex-start; }
    .ps-role > *, .ps-card > * { align-self: stretch; width: auto; }
    .ps-role .ps-bar { width: 100%; }
    .ps-role:hover, .ps-role:focus-visible, .ps-role.gp-focus { border-color: rgba(240,199,104,.55); transform: translateY(-1px); }
    /* an open role is the same card (no dashed empty box), only its name stays dim */
    .ps-role.free .ps-role-h span { color: var(--rlc-text-dim); }
    .ps-role.on .ps-role-h span { color: var(--rlc-text); }
    .ps-role-h, .ps-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; color: var(--rlc-text-dim); font-size: 14px; font-weight: 650; }
    .ps-role-h .rlc-icon, .ps-card-h .rlc-icon { color: var(--rlc-gold); }
    .ps-role-h em, .ps-card-h em { margin-left: auto; font-style: normal; padding: 3px 10px; border-radius: 999px; background: rgba(240,199,104,.12); color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; letter-spacing: .04em; }
    .ps-role-h em.free, .ps-card-h em.free { background: rgba(255,255,255,.06); color: var(--rlc-text-faint); }
    .ps-card-h b { color: var(--rlc-text); font-size: 19px; }
    .ps-card-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13px; font-weight: 500; }
    .ps-role-n { font-size: 24px; font-weight: 800; }
    .ps-effect { margin-top: auto; padding-top: 8px; border-top: 1px solid rgba(255,255,255,.07); color: var(--rlc-text); font-size: 13.5px; }
    .ps-go { margin-top: auto; color: var(--rlc-gold); font-size: 14px; font-weight: 650; }
    .ps-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 22px; align-items: start; }
    /* an open role: the candidates alone, no stand-in card beside them */
    .ps-cols.one { grid-template-columns: minmax(0, 1fr); max-width: 1000px; }
    .ps-rows { display: flex; flex-direction: column; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 330px); overflow-y: auto; padding: 0 12px; margin: 0 -12px; }
    .ps-empty { margin: 4px 0 0; color: var(--rlc-text-faint); font-size: 13.5px; }
    @media (max-width: 1500px) { .ps-roles { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
    @media (max-width: 1300px) { .ps-roles { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ps-cols { grid-template-columns: 1fr; } }
    .ps-posts { margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(255,255,255,.07); }
    .ps-posts b { display: block; margin-bottom: 6px; font-size: 13px; color: var(--rlc-text-dim); }
    .ps-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 14px; }
  `);

  let data = null;
  let loading = null;
  const snap = () => ctx.snapshot();
  const money = (v) => ctx.ui.money(v, { full: true });

  function load(force) {
    if (loading && !force) return loading;
    loading = ctx.invoke("view").then(
      (v) => {
        data = v;
        loading = null;
        return v;
      },
      (e) => {
        loading = null;
        throw e;
      }
    );
    return loading;
  }
  const reload = () => load(true).then(() => ctx.ui.refresh(), (e) => fail(e));

  const ERR = {
    money: L("Nicht genug Geld auf dem Konto ({cost})", "Not enough money in your wallet ({cost})"),
    cooldown: L("Wieder in {n} Tag(en)", "Again in {n} day(s)"),
    gone: L("Dieser Kandidat ist nicht mehr da", "This candidate is no longer available"),
    mate: L("Wähle einen Mitspieler", "Pick a team-mate"),
  };
  function fail(e, r) {
    const msg = String((e && e.message) || e || "");
    if (msg.startsWith("locked:")) return ctx.ui.toast(L("Nicht während eines Matches", "Not during a match"), "error");
    if (r && ERR[r.error]) return ctx.ui.toast(t(ERR[r.error], { cost: money(r.cost || 0), n: r.left || 0 }), "error");
    ctx.log.warn("staff: " + msg);
    ctx.ui.toast(L("Das hat nicht geklappt", "That did not work"), "error");
  }
  /** run an action, then read everything again; `ok` gets the result */
  function act(name, payload, ok) {
    return ctx.invoke(name, payload).then(
      (r) => {
        if (r && r.ok === false) {
          fail(null, r);
          return;
        }
        if (ok) ok(r);
        reload();
      },
      (e) => fail(e)
    );
  }

  const opinionWord = (o) =>
    o >= 40 ? L("Sehr gut", "Very good") : o >= 10 ? L("Gut", "Good") : o > -10 ? L("Neutral", "Neutral") : o > -30 ? L("Angespannt", "Strained") : L("Kurz vor dem Absprung", "About to leave");
  function bar(o) {
    const v = Math.max(-100, Math.min(100, Number(o) || 0));
    const w = Math.abs(v) / 2;
    return h("div", { class: "ps-bar" }, h("i", { class: v < 0 ? "neg" : "", style: v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%` }), h("span"));
  }
  const pct = (x) => `${Math.round(x * 100)} %`;
  function effectText(p) {
    const e = p.effects || {};
    if (p.role === "coach") return t(L("+{x} aus dem Training", "+{x} from training"), { x: pct(e.training || 0) });
    if (p.role === "mental") return t(L("Kopf +{m} pro Tag, Moral-Verluste −{s}", "Head +{m} a day, morale losses −{s}"), { m: (e.mind || 0).toFixed(1), s: pct(e.soften || 0) });
    if (p.role === "social") return t(L("Kanäle +{x} schneller, postet für dich", "Channels +{x} faster, posts for you"), { x: pct(e.reach || 0) });
    if (p.role === "physio") return t(L("Belastung −{f}, Körper +{b} pro Tag, Verletzungen −{s}", "Load −{f}, body +{b} a day, injuries −{s}"), { f: (e.fatigue || 0).toFixed(1), b: (e.fitness || 0).toFixed(1), s: pct(e.shorten || 0) });
    return t(L("+{r} Wertung an Spieltagen, Bericht vor jeder Serie", "+{r} rating on match days, a report before every series"), { r: (e.rating || 0).toFixed(1) });
  }
  const tierChip = (p) => t(L("Stufe {n}", "Tier {n}"), { n: TIER[p.tier] || p.tier });

  // ------------------------------------------------------------------ pages

  const nav = kit.subpages({
    tab: TAB,
    home(body, _nav, api) {
      if (!data) {
        head(api, { sub: L("Lädt …", "Loading …"), action: null });
        load().then(() => ctx.ui.refresh(), (e) => fail(e));
        return;
      }
      home(body, api);
    },
    pages: {
      role: {
        title: (p) => t(ROLE[p.role] || p.role),
        render: (body, p, _nav, api) => {
          // the line under the sub-page's name: what this role does (the core put the name and Back in the head)
          head(api, { sub: ROLE_TEXT[p.role] || null });
          if (data) rolePage(body, p.role);
          else body.append(kit.empty({ size: "inline", text: L("Lädt …", "Loading …") }));
        },
      },
    },
  });

  /** the core page head (DESIGN.md §5), when the shell gives one */
  const head = (api, def) => {
    if (api && typeof api.head === "function") api.head(def);
  };

  ctx.ui.addTab({
    id: TAB,
    section: "team",
    order: 30,
    title: L("Staff", "Staff"),
    // no subtitle: the five role cards say who is who; the line under the title is the staff's state (home)
    visible: () => !!snap(),
    badge: () => {
      const s = snap();
      // a decision waits here; unread lines show on the △ panel's Messages
      return s && s.pending ? s.pending : 0;
    },
    activate: () => {
      load(true).then(() => ctx.ui.refresh(), () => {});
    },
    render: (el, api) => {
      // their messages are read in the chat (△ panel), not here
      return nav.render(el, api);
    },
  });

  /** the chat with them lives in the △ panel (Messages), like everyone else's */
  const openChat = (role) => ctx.events.emit("social:open", { staff: role });

  function home(body, api) {
    for (const c of data.pending) {
      body.append(
        kit.banner(t(L("{name}: Dein Clubtrainer mag die Übungen deines Coaches nicht. Wem folgst du?", "{name}: your club coach doesn't like your coach's drills. Whom do you follow?"), { name: c.name }), {
          icon: "users",
          actions: [
            kit.button(L("Clubtrainer", "Club coach"), { small: true, key: `ps/clash/${c.id}/club`, onClick: () => act("decide", { id: c.id, side: "club" }) }),
            kit.button(L("Mein Coach", "My coach"), { small: true, kind: "gold", key: `ps/clash/${c.id}/own`, onClick: () => act("decide", { id: c.id, side: "own" }) }),
          ],
        })
      );
    }
    // the staff's state in the head's one line (the wallet itself is in the top bar); the chat as the one
    // secondary button on the right
    const n = ROLES.filter((r) => data.staff[r]).length;
    const tight = data.weekly && data.wallet < data.weekly * 2;
    head(api, {
      sub: [
        `${n}/${ROLES.length} ${t(L("im Staff", "on your staff"))}`,
        `${money(data.weekly)} ${t(L("pro Woche", "a week"))}`,
        `${t(L("dein Lohn", "your wage"))} ${money(data.wage)}`,
        tight ? t(L("das Geld reicht keine zwei Wochen mehr", "the money lasts less than two weeks")) : null,
      ]
        .filter(Boolean)
        .join(" · "),
      action: n
        ? kit.button(L("Chat", "Chat"), { kind: "secondary", className: "big", icon: "chat", key: "ps/chat", onClick: () => openChat(ROLES.find((r) => data.staff[r])) })
        : null,
    });
    body.append(
      h(
        "div",
        { class: "ps-roles" },
        ROLES.map((role) => {
          const p = data.staff[role];
          return h(
            "button",
            { class: ["ps-role", p ? "on" : "free"], "data-focus-key": `ps/role/${role}`, onclick: () => nav.open("role", { role }) },
            h("div", { class: "ps-role-h" }, ctx.icon ? ctx.icon(ICON[role], 18) : null, h("span", null, t(ROLE[role])), p ? h("em", null, tierChip(p)) : h("em", { class: "free" }, t(L("Frei", "Open")))),
            p
              ? [
                  h("b", { class: "ps-role-n" }, p.name),
                  h("span", { class: "ps-line" }, `${t(MANNER[p.manner] || p.manner)} · ${money(p.wage)} ${t(L("pro Woche", "a week"))}${p.unpaid ? ` · ${t(L("Lohn offen", "wage owed"))}` : ""}`),
                  bar(p.opinion),
                  h("span", { class: "ps-line" }, `${t(L("Meinung von dir", "Opinion of you"))}: ${t(opinionWord(p.opinion))}${p.focused ? ` · ${t(L("hoch konzentriert", "fully focused"))}` : ""}`),
                  h("span", { class: "ps-effect" }, effectText(p)),
                ]
              : [h("span", { class: "ps-line" }, t(ROLE_TEXT[role])), h("span", { class: "ps-go" }, t(L("Kandidaten ansehen", "See the candidates")))]
          );
        })
      )
    );
  }

  function rolePage(body, role) {
    const p = data.staff[role];
    const left = h("div", { class: "ps-card" });
    if (p) {
      left.append(
        h("div", { class: "ps-card-h" }, ctx.icon ? ctx.icon(ICON[role], 18) : null, h("b", null, p.name), h("em", null, tierChip(p))),
        kit.kv([
          [L("Art", "Manner"), t(MANNER[p.manner] || p.manner)],
          [L("Lohn", "Wage"), `${money(p.wage)} ${t(L("pro Woche", "a week"))}`],
          [L("Dabei seit", "With you since"), p.since],
          [L("Wirkung", "Effect"), effectText(p)],
        ]),
        bar(p.opinion),
        h("p", { class: "ps-line" }, `${t(L("Meinung von dir", "Opinion of you"))}: ${t(opinionWord(p.opinion))} (${p.opinion > 0 ? "+" : ""}${Math.round(p.opinion)})`),
        h(
          "div",
          { class: "ps-actions" },
          // card actions are quiet pills; the head holds the sub-page's name and Back
          kit.button(L("Im Chat schreiben", "Write in the chat"), { icon: "chat", key: `ps/chat/${role}`, onClick: () => openChat(role) }),
          role === "social" && data.socials ? kit.button(L("Was er postet", "What he posts"), { key: "ps/socials", onClick: () => ctx.events.emit("creator-hub:open", { page: "pr" }) }) : null,
          kit.button(t(L("Entlassen ({cost})", "Let go ({cost})"), { cost: money(p.wage) }), {
            icon: "exit",
            key: `ps/fire/${role}`,
            onClick: async () => {
              const ok = await kit.confirm({
                title: t(L("{name} entlassen?", "Let {name} go?"), { name: p.name }),
                text: t(L("Dafür ist noch ein Wochenlohn fällig ({cost}). Wieder einstellen kannst du {name} erst nach 7 Tagen.", "One more week's wage is due for it ({cost}). You can hire {name} again only after 7 days."), { cost: money(p.wage), name: p.name }),
                yes: L("Entlassen", "Let go"),
                danger: true,
              });
              if (ok) act("fire", { role });
            },
          })
        )
      );
      if (role === "social" && data.posts && data.posts.length) {
        left.append(h("div", { class: "ps-posts" }, h("b", null, t(L("Seine letzten Posts", "His last posts"))), data.posts.map((x) => h("span", { class: "ps-line" }, `${x.date} · ${x.text}`))));
      }
    }
    // an open role has no person to show: what the role does is in the head, the candidates take the page
    // candidates
    const list = (data.market[role] || []).map((c) =>
      kit.row({
        title: `${c.name} · ${tierChip(c)}`,
        text: c.former
          ? `${t(L("War schon bei dir", "Worked for you before"))} · ${money(c.wage)} ${t(L("pro Woche", "a week"))}${c.ready ? "" : ` · ${t(L("wieder ab {date}", "again from {date}"), { date: c.back })}`}`
          : `${t(MANNER[c.manner] || c.manner)} · ${money(c.wage)} ${t(L("pro Woche", "a week"))} · ${t(L("Einstand", "signing"))} ${money(c.wage)}`,
        key: `ps/hire/${c.id}`,
        disabled: !!c.former && !c.ready,
        right: c.former && !c.ready ? kit.chip(t(L("Gesperrt · noch {n} Tg.", "Blocked · {n} d left"), { n: c.left }), "") : kit.chip(TIER[c.tier] || "", c.tier === 3 ? "gold" : ""),
        onClick: c.former && !c.ready ? undefined : async () => {
          const ok = await kit.confirm({
            title: t(L("{name} einstellen?", "Hire {name}?"), { name: c.name }),
            text: p
              ? t(L("Kostet jetzt {fee} Einstand und {sev} Abfindung für {old}, danach {wage} pro Woche.", "Costs {fee} to sign and {sev} severance for {old} now, then {wage} a week."), { fee: money(c.wage), sev: money(p.wage), old: p.name, wage: money(c.wage) })
              : t(L("Kostet jetzt {fee} Einstand, danach {wage} pro Woche aus deinem Konto.", "Costs {fee} to sign now, then {wage} a week from your wallet."), { fee: money(c.wage), wage: money(c.wage) }),
            yes: L("Einstellen", "Hire"),
          });
          if (ok) act("hire", { role, id: c.id }, () => ctx.ui.toast(t(L("{name} ist dabei", "{name} has joined"), { name: c.name })));
        },
      })
    );
    const right = h(
      "div",
      { class: "ps-card" },
      h("div", { class: "ps-card-h" }, h("b", null, p ? t(L("Ersatz", "Replacements")) : t(L("Kandidaten", "Candidates"))), h("small", null, t(L("neue ab {date}", "new ones from {date}"), { date: data.marketNext || "" }))),
      // rows straight in the card (no card in a card), they scroll inside it
      list.length ? h("div", { class: "ps-rows" }, list) : h("p", { class: "ps-empty" }, t(L("Diesen Monat keine weiteren Kandidaten.", "No more candidates this month.")))
    );
    body.append(p ? h("div", { class: "ps-cols" }, left, right) : h("div", { class: "ps-cols one" }, right));
  }

  // another plugin opens a role's page (the Social Hub: the social media manager)
  ctx.events.on("player-staff:open", (e) => {
    const role = e && ROLES.includes(e.role) ? e.role : null;
    load(true).then(
      () => (role ? nav.open("role", { role }) : ctx.ui.select(TAB)),
      () => ctx.ui.select(TAB)
    );
  });

  // ------------------------------------------------------------------ messages that need you

  ctx.on("feed", (m) => {
    if (!m) return;
    if (ctx.ui.page === TAB) reload();
    if (m.key === "clash.ask" || m.key === "unpaid" || String(m.key).startsWith("quit.")) {
      ctx.ui.notify({
        kicker: t(ROLE[m.role] || m.role),
        title: m.name,
        text: m.key === "clash.ask" ? t(L("Dein Coach und der Clubtrainer sind sich uneinig.", "Your coach and the club coach disagree.")) : m.key === "unpaid" ? t(L("Ein Lohn ist offen.", "A wage is owed.")) : t(L("Hat aufgehört.", "Has left.")),
        action: { label: L("Ansehen", "View"), run: () => ctx.ui.select(TAB) },
      });
    }
    ctx.ui.update();
  });

  // the menu inside Rocket League draws the staff its own way: the data and the texts come from here
  if (typeof RLC !== "undefined") RLC.playerStaff = {
    view: () => ctx.invoke("view"),
    invoke: (name, payload) => ctx.invoke(name, payload),
    roles: ROLES,
    role: ROLE,
    roleText: ROLE_TEXT,
    icon: ICON,
    manner: MANNER,
    opinion: opinionWord,
    effect: effectText,
    error: (r) => (r && ERR[r.error] ? t(ERR[r.error], { cost: money(r.cost || 0), n: r.left || 0 }) : ""),
    chat: openChat,
  };
};
