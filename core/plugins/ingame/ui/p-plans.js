"use strict";

/**
 * What the people of a club decide and want together (together/plans.js), on the clubhouse's pages and on the home:
 *   meeting   how to play the next match       goal   what they want to reach in the next weeks
 *   camp      a training camp for everybody    come along   when a friend moves to another club
 * and the moments that belong to all of them. The clubhouse (p-together.js) asks for the pieces.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.tg) return;
  const { h, L, t, crest } = ig;
  const { face, byId, ringOf, V, T } = ig.tg;
  const P = () => V().plans || null;
  const money = (n) => ctx.ui.money(n, { full: true });

  // ------------------------------------------------------------------ words

  const PLAN = {
    attack: { title: L("Druck machen", "Press high"), sub: L("Früh stören, keine Ruhe lassen", "Challenge early, give them no rest"), icon: "target" },
    control: { title: L("Ball kontrollieren", "Keep the ball"), sub: L("Geduldig aufbauen, Fehler erzwingen", "Build up with patience, force mistakes"), icon: "refresh" },
    counter: { title: L("Kontern", "Counter-attack"), sub: L("Sicher stehen, schnell umschalten", "Stay safe, break fast"), icon: "forward" },
  };
  const BEATS = { attack: "control", control: "counter", counter: "attack" };
  const GOAL = {
    wins: { title: L("Siege", "Wins"), text: L("{n} Siege zusammen", "{n} wins together"), icon: "trophy" },
    row: { title: L("Serie", "Streak"), text: L("{n} Siege in Folge", "{n} wins in a row"), icon: "medal" },
    training: { title: L("Fleiss", "Hard work"), text: L("{n} Teamtrainings", "{n} team trainings"), icon: "dumbbell" },
  };
  const CAMP = {
    club: { title: L("Trainingswoche im Verein", "Training week at the club"), sub: L("Kurz und günstig", "Short and cheap"), icon: "home" },
    sea: { title: L("Trainingslager am Meer", "Training camp by the sea"), sub: L("Weg vom Alltag, Kopf frei", "Away from it all, a clear head"), icon: "globe" },
    far: { title: L("Bootcamp in Übersee", "Bootcamp overseas"), sub: L("Gegen die Besten der Welt trainieren", "Train against the best in the world"), icon: "star" },
  };
  const WHY = {
    money: L("Dafür reicht dein Geld nicht.", "You do not have the money for that."),
    match: L("Ein Match liegt dazwischen", "A match is in the way"),
    rest: L("Das letzte ist noch nicht lange her", "The last one was not long ago"),
    open: L("Eines ist schon geplant", "One is planned already"),
    late: L("Das Match läuft schon.", "The match is on already."),
    full: L("Der Kader dort ist schon voll.", "The squad there is full already."),
    host: L("{n} muss dafür da sein.", "{n} has to be here for that."),
  };
  const goalText = (g) => t((GOAL[g.kind] || GOAL.wins).text, { n: g.n });
  const days = (d) => t(ig.when(Math.max(0, Math.round((Date.parse(d) - Date.parse(V().date)) / 864e5))));

  async function act(b) {
    const r = await T().do(b).catch(() => null);
    if (r && r.ok) return true;
    ctx.ui.toast(t(WHY[(r && r.why) || ""] || L("Das geht gerade nicht.", "Not possible right now."), { n: V().host || "Host" }), "error");
    return false;
  }
  /** the faces of who said something, small */
  const faces = (said, what) => h("span", { class: "pn-said" }, (said || []).filter((x) => what == null || x.what === what).map((x) => face({ ...byId(x.pid), id: x.pid, name: x.name, me: x.me }, 42, "")));
  const lead = (title, ...x) => h("div", { class: "g-panel g-glass pn-lead" }, h("span", { class: "g-k" }, t(title)), x);

  // ------------------------------------------------------------------ the meeting

  function meetingView(pg) {
    const m = P() && P().meeting;
    if (!m) return { title: L("Mannschaftssitzung", "Team meeting"), left: { nodes: ig.empty("chat", L("Noch kein Match in Sicht", "No match in sight yet"), L("Ab drei Tagen vor dem Match besprecht ihr euch hier.", "From three days before the match you talk it over here.")) } };
    const c = ig.team(ig.career() || {}, m.opp.id);
    const other = m.said.filter((x) => !x.me);
    return {
      title: L("Mannschaftssitzung", "Team meeting"),
      sub: `vs ${m.opp.name}  ·  ${days(m.date)}`,
      left: {
        title: L("Wie spielt ihr?", "How do you play it?"),
        nodes: h("div", { class: "g-cards" }, Object.entries(PLAN).map(([id, x], i) =>
          ig.card({ key: "pn/plan/" + id, i, first: id === (m.mine || m.best), on: m.plan === id, art: ctx.icon(x.icon, 78), title: x.title, lines: [t(x.sub), t(L("Gut gegen: {x}", "Good against: {x}"), { x: t(PLAN[BEATS[id]].title) })], side: m.said.some((s) => s.what === id) ? faces(m.said, id) : t(L("Vorschlagen", "Suggest")), run: () => act({ what: "plan", id: m.id, plan: id }) })
        )),
      },
      right: {
        nodes: [
          lead(L("Euer Gegner", "Your opponent"), h("div", { class: "pn-opp" }, crest(ig.logo(c), m.opp.name), h("div", null, h("b", null, m.opp.name), h("span", null, t(L("Spielt meist: {x}", "Mostly plays: {x}"), { x: t(PLAN[m.habit].title) })))), ig.line(L("Etwa jedes vierte Match spielen sie anders. Euer Plan hilft allen im Team.", "About every fourth match they play differently. Your plan helps everybody in the team."), "dim")),
          lead(L("Euer Plan", "Your plan"), m.plan ? h("div", { class: "pn-now" }, ctx.icon(PLAN[m.plan].icon, 44), h("b", null, t(PLAN[m.plan].title)), faces(m.said, m.plan)) : ig.line(L("Noch niemand hat etwas gesagt.", "Nobody has said anything yet."), "dim"), m.united ? ig.line(L("Alle einig: Das macht euch noch stärker.", "All agreed: that makes you even stronger."), "good") : other.length && m.mine ? ig.line(L("Seid ihr euch einig, spielt ihr noch besser.", "When you agree, you play even better."), "dim") : null),
        ],
      },
      bar: { say: [t(m.mine ? L("Umstimmen geht bis zum Anstoss", "You can change it until the kickoff") : L("Sag, wie du spielen willst", "Say how you want to play"))], cta: { key: "pn/ok", icon: "check", title: L("Fertig", "Done"), run: () => pg.open(null) } },
    };
  }

  // ------------------------------------------------------------------ the goal

  const track = (g) => h("i", { class: "g-track", style: { "--p": String(Math.round((g.at / Math.max(1, g.n)) * 100)) } }, h("i"));
  function goalView(pg) {
    const g = P() && P().goal;
    const title = L("Unser Ziel", "Our goal");
    if (!g) return { title, left: { nodes: ig.empty("trophy", L("Gerade kein Ziel", "No goal right now"), "") } };
    if (g.kind && !g.done)
      return {
        title,
        left: { title: L("Daran arbeitet ihr", "This is what you work on"), nodes: h("div", { class: "g-panel g-glass tg-goal pn-goal" }, ctx.icon(GOAL[g.kind].icon, 72), h("b", { class: "pn-big" }, goalText(g)), h("div", { class: "tg-pct" }, h("b", null, String(g.at)), h("em", null, "/ " + g.n)), track(g)) },
        right: { nodes: [lead(L("Das bekommt jeder", "What everybody gets"), ig.kv([[L("Prämie", "Bonus"), money(g.prize.money), "good"], [L("Neue Follower", "New followers"), "+" + Math.round(g.prize.fans * 100) + " %", "good"], [L("Zusammenhalt", "Team spirit"), "+", "good"]])), lead(L("Zusammen gewählt von", "Chosen together by"), h("div", { class: "tg-faces" }, g.said.map((x, i) => h("div", { style: { "--i": i } }, face({ ...byId(x.pid), id: x.pid, name: x.name, me: x.me }, 84, ""), h("b", null, x.name)))))] },
        bar: { say: [t(L("Seit {d}", "Since {d}"), { d: ig.date(g.since) })], cta: { key: "pn/ok", icon: "forward", title: L("Weiter", "Continue"), first: true, run: () => pg.open(null) } },
      };
    return {
      title,
      sub: L("Wählt zusammen, was ihr als Nächstes schaffen wollt", "Choose together what you want to do next"),
      left: { nodes: h("div", { class: "g-cards" }, g.options.map((o, i) => ig.card({ key: "pn/goal/" + o.kind, i, first: !i, on: !g.done && g.mine === o.kind, art: ctx.icon(GOAL[o.kind].icon, 78), title: t(GOAL[o.kind].text, { n: o.n }), lines: [t(L("Prämie {m}, +{f} % Follower", "Bonus {m}, +{f}% followers"), { m: money(o.prize.money), f: Math.round(o.prize.fans * 100) })], side: !g.done && g.said.some((s) => s.what === o.kind) ? faces(g.said, o.kind) : t(L("Wählen", "Choose")), run: () => act({ what: "goal", kind: o.kind }) }))) },
      right: { nodes: [g.done ? lead(L("Geschafft", "Done"), h("div", { class: "pn-now" }, ctx.icon("trophy", 44), h("b", null, goalText(g)))) : null, lead(L("So geht es", "How it works"), ig.line(L("Jeder wählt eines. Das mit den meisten Stimmen gilt, sobald alle da gewählt haben, die da sind.", "Everybody picks one. The one with the most votes counts once everybody who is here has picked.")), ig.line(L("Jedes geschaffte Ziel macht das nächste grösser.", "Every goal you reach makes the next one bigger."), "dim"))].filter(Boolean) },
      bar: { say: [t(g.mine && !g.done ? L("Die anderen wählen noch", "The others are still choosing") : L("Was nehmt ihr euch vor?", "What are you going for?"))], cta: { key: "pn/ok", icon: "back", title: L("Zurück", "Back"), run: () => pg.open(null) } },
    };
  }

  // ------------------------------------------------------------------ the camp

  function campView(pg) {
    const v = P();
    const c = v && v.camp;
    const title = L("Trainingslager", "Training camp");
    if (!v) return { title, left: { nodes: ig.empty("globe", L("Gerade nicht möglich", "Not possible right now"), "") } };
    if (c && c.phase !== "off") {
      const mine = c.asked.find((x) => x.me);
      const x = CAMP[c.kind];
      const ask = c.phase === "ask";
      const need = Math.min(c.open, c.part);
      const rows = h("div", { class: "g-cards g-rows" }, c.asked.map((p, i) => ig.row({ i, cls: "tg-p", art: face({ ...byId(p.pid), id: p.pid, name: p.name, me: p.me }, 52, p.paid ? "ready" : p.no ? "off" : ""), title: p.me ? `${p.name} (${t(L("du", "you"))})` : p.name, sub: t(p.paid ? L("Hat bezahlt", "Has paid") : p.no ? L("Bleibt zu Hause", "Stays at home") : L("Überlegt noch", "Still thinking")), side: h("b", { class: "tg-ovr" }, p.paid ? money(p.paid) : "–") })));
      return {
        title,
        sub: x.title,
        left: { title: ask ? t(L("{n} plant das für euch", "{n} plans this for you"), { n: c.byName }) : c.asked.some((p) => p.no) ? L("Wer dabei ist", "Who is in") : L("Alle dabei", "Everybody is in"), nodes: rows },
        right: { nodes: lead(ask ? L("Schon beisammen", "Collected so far") : c.phase === "on" ? L("Zurück am", "Back on") : L("Wirkt noch nach", "Still paying off"), ask ? [h("div", { class: "pn-now" }, h("b", null, money(c.got)), h("span", null, "/ " + money(c.cost))), track({ at: c.got, n: c.cost })] : h("div", { class: "pn-now" }, h("b", null, ig.date(c.phase === "on" ? c.until : new Date(Date.parse(c.until) + 14 * 864e5).toISOString().slice(0, 10)))), ig.kv(gives(c.kind))) },
        bar: ask && mine && !mine.paid && !mine.no
          ? { say: [t(L("Dein Teil: {m}", "Your part: {m}"), { m: money(need) })], cta: { key: "pn/chip", icon: "coin", title: L("Dabei, ich zahle", "I am in, I pay"), first: true, run: () => act({ what: "chip", n: need }) }, more: [ig.btn2("pn/no", "close", L("Ich bleibe hier", "I stay here"), () => act({ what: "campno" }))] }
          : ask && c.open > 0 && c.asked.every((p) => p.paid || p.no)
            ? { say: [t(L("Es fehlen noch {m}", "{m} are still missing"), { m: money(c.open) })], cta: { key: "pn/rest", icon: "coin", title: L("Den Rest übernehmen", "Cover the rest"), first: true, run: () => act({ what: "chip", n: c.open }) }, more: c.asked.some((p) => p.me && p.pid === c.by) ? [ig.btn2("pn/off", "close", L("Absagen", "Call it off"), () => act({ what: "campoff" }))] : [] }
            : { say: [t(ask ? L("Die anderen überlegen noch", "The others are still thinking") : L("Das bringt euch zusammen weiter", "This takes you forward together"))], cta: { key: "pn/ok", icon: "forward", title: L("Weiter", "Continue"), first: true, run: () => pg.open(null) }, more: ask && c.asked.some((p) => p.me && p.pid === c.by) ? [ig.btn2("pn/off", "close", L("Absagen", "Call it off"), () => act({ what: "campoff" }))] : [] },
      };
    }
    const alone = !T().company();
    const ld = ig.listDetail({
      id: "pn/camp",
      card: true,
      items: v.camps,
      key: (x) => x.kind,
      row: (x) => ({ art: ctx.icon(CAMP[x.kind].icon, 78), title: CAMP[x.kind].title, lines: [t(CAMP[x.kind].sub), x.why ? t(WHY[x.why] || "") : t(L("{n} Tage", "{n} days"), { n: x.days })], side: h("b", { class: "cr-money" }, money(alone ? x.cost : x.part)), off: !!x.why }),
      detail: (x) => lead(CAMP[x.kind].title, ig.kv([[L("Dauer", "Length"), t(L("{n} Tage", "{n} days"), { n: x.days })], [L("Kosten", "Cost"), money(x.cost)], alone ? null : [L("Dein Teil", "Your part"), money(x.part)], ...gives(x.kind), [L("Dein Geld", "Your money"), money(v.wallet), v.wallet < x.part ? "bad" : ""]]), x.why ? ig.line(WHY[x.why] || "", "dim") : null),
      run: async (x) => {
        if (x.why) return ctx.ui.toast(t(WHY[x.why]), "error");
        const ok = await ctx.ui.choice({ title: CAMP[x.kind].title, text: t(alone ? L("Du bezahlst {m}. In {n} Tagen seid ihr zurück.", "You pay {m}. You are back in {n} days.") : L("Du bezahlst deinen Teil, {m}. Die anderen werden gefragt. Fehlt nach fünf Tagen noch Geld, bekommt jeder seines zurück.", "You pay your part, {m}. The others are asked. If money is still missing after five days, everybody gets theirs back."), { m: money(alone ? x.cost : x.part), n: x.days }), options: [{ label: L("Planen", "Plan it"), value: 1, kind: "primary" }, { label: L("Abbrechen", "Cancel"), value: 0 }] });
        if (ok) act({ what: "camp", kind: x.kind });
      },
    });
    return { title, sub: L("Ein paar Tage nur für euch und das Spiel", "A few days for nothing but you and the game"), left: { nodes: ld.list }, right: { nodes: ld.detail }, bar: { say: [t(L("Kein Match darf dazwischen liegen", "No match can be in the way"))], cta: { key: "pn/ok", icon: "back", title: L("Zurück", "Back"), run: () => pg.open(null) } } };
  }
  const gives = (kind) => {
    const x = ((P() && P().camps) || []).find((y) => y.kind === kind) || { rating: 0, xp: 0 };
    return [[L("Stärke im Match", "Strength in matches"), "+" + x.rating + "  ·  " + t(L("2 Wochen", "2 weeks")), "good"], [L("Training", "Training"), "+" + x.xp + " XP", "good"], [L("Zusammenhalt", "Team spirit"), kind === "far" ? "+++" : kind === "sea" ? "++" : "+", "good"]];
  };

  // ------------------------------------------------------------------ to another club, together

  let askedFor = "";
  async function follow() {
    const f = P() && P().follow;
    if (!f) return;
    askedFor = f.by + ">" + f.to;
    const pick = await ctx.ui.choice({
      title: t(L("{n} ist jetzt bei {c}", "{n} is at {c} now"), { n: f.name, c: f.club.name }),
      text: L("Der Club will dich auch, zu deinen heutigen Bedingungen. Kommst du mit?", "The club wants you too, on the terms you have today. Are you coming along?"),
      options: [{ label: L("Mitkommen", "Come along"), hint: t(L("Ihr spielt weiter zusammen", "You keep playing together")), value: "yes", kind: "primary" }, { label: L("Hier bleiben", "Stay here"), hint: t(L("Ihr trefft euch als Gegner wieder", "You meet again as opponents")), value: "no" }, { label: L("Später entscheiden", "Decide later"), hint: t(L("Noch {n} Tage Zeit", "{n} days left"), { n: f.left }), value: null }],
    });
    if (pick) act({ what: "follow", yes: pick === "yes" });
  }

  // ------------------------------------------------------------------ for the clubhouse

  const VIEW = { meeting: meetingView, goal: goalView, camp: campView };
  const goalLine = (g) => (!g ? "" : g.kind && !g.done ? `${goalText(g)}  ·  ${g.at} / ${g.n}` : g.said.length && !g.done ? t(L("{a} haben schon gewählt", "{a} have chosen already"), { a: g.said.map((x) => x.name).join(", ") }) : t(L("Nehmt euch zusammen etwas vor", "Set yourselves something together")));
  ig.plans = {
    /** a page inside the clubhouse, null when it is none of ours */
    view: (sub, pg) => (VIEW[sub] ? VIEW[sub](pg) : null),
    open: follow,
    /** entries of "Today" */
    cards(pg) {
      const v = P();
      if (!v) return [];
      const m = v.meeting;
      const c = v.camp;
      return [
        v.follow ? ig.card({ key: "club/c/follow", i: 0, on: true, art: crest(ig.logo(ig.team(ig.career() || {}, v.follow.club.id)), v.follow.club.name), title: t(L("Mit {n} wechseln?", "Move with {n}?"), { n: v.follow.name }), lines: [v.follow.club.name, t(L("Noch {n} Tage Zeit", "{n} days left"), { n: v.follow.left })], side: [ig.tag(L("Offen", "Open"))], run: follow }) : null,
        m ? ig.card({ key: "club/c/meeting", i: 1, on: !m.mine, art: ctx.icon("chat", 78), title: L("Mannschaftssitzung", "Team meeting"), lines: [m.plan ? t(L("Plan: {x}", "Plan: {x}"), { x: t(PLAN[m.plan].title) }) : `vs ${m.opp.name}`, m.mine ? "" : t(L("Wie spielt ihr?", "How do you play it?"))].filter(Boolean), side: m.said.length ? faces(m.said) : [ig.tag(L("Offen", "Open"))], run: () => pg.open("meeting") }) : null,
        ig.card({ key: "club/c/goal", i: 2, on: !!v.goal && !v.goal.mine && !v.goal.kind, art: ctx.icon("trophy", 78), title: L("Unser Ziel", "Our goal"), lines: [goalLine(v.goal)], side: v.goal && v.goal.kind && !v.goal.done ? track(v.goal) : "", run: () => pg.open("goal") }),
        ig.card({ key: "club/c/camp", i: 3, on: !!c && c.phase === "ask" && c.asked.some((x) => x.me && !x.paid && !x.no), art: ctx.icon("globe", 78), title: L("Trainingslager", "Training camp"), lines: [c && c.phase === "ask" ? t(L("{a} von {b} beisammen", "{a} of {b} collected"), { a: money(c.got), b: money(c.cost) }) : c && c.phase === "on" ? t(L("Zurück am {d}", "Back on {d}"), { d: ig.date(c.until) }) : c && c.phase === "done" ? t(L("Wirkt noch nach", "Still paying off")) : t(L("Alle legen zusammen", "Everybody chips in"))], side: "", run: () => pg.open("camp") }),
      ].filter(Boolean);
    },
    /** what two people have behind them */
    duo(p) {
      const d = p && p.duo;
      if (!d) return null;
      return lead(t(L("Du und {n}", "You and {n}"), { n: p.name }), ig.big([{ label: L("Matches", "Matches"), value: String(d.matches) }, { label: L("Siege", "Wins"), value: String(d.wins), sub: d.matches ? Math.round((d.wins / d.matches) * 100) + " %" : "" }, { label: L("Tore", "Goals"), value: String(d.goals) }, { label: L("Vorlagen", "Assists"), value: String(d.assists) }]));
    },
    /** a line of the story, null when it is none of ours */
    story(m, names) {
      const d = m.data || {};
      if (m.kind === "goal") return { date: m.date, icon: "trophy", good: true, text: t(L("Ziel erreicht: {x}", "Goal reached: {x}"), { x: goalText({ kind: d.goal, n: d.n }) }) };
      if (m.kind === "mile") return { date: m.date, icon: "star", good: true, text: mile(d.what, d.n, names) };
      if (m.kind === "camp") return { date: m.date, icon: "globe", good: true, text: t((CAMP[d.camp] || CAMP.club).title) };
      return null;
    },
    /** the plan of the match, for the locker room */
    after(k) {
      const x = k && k.plan;
      if (!x || !PLAN[x.plan] || !PLAN[x.them]) return null;
      return lead(L("Euer Plan", "Your plan"), h("div", { class: "pn-now" }, ctx.icon(PLAN[x.plan].icon, 40), h("b", null, t(PLAN[x.plan].title)), h("span", null, t(L("gegen {x}", "against {x}"), { x: t(PLAN[x.them].title) }))), ig.line(x.fits === "good" ? L("Der Plan ging auf.", "The plan worked.") : x.fits === "bad" ? L("Damit haben sie gerechnet.", "They saw that coming.") : L("Der Plan hat sich die Waage gehalten.", "The plan neither helped nor hurt."), x.fits === "good" ? "good" : "dim"));
    },
    /** a line for the match day's screen */
    today() {
      const m = P() && P().meeting;
      if (!m || !m.today) return null;
      return h("button", { class: "pn-chip g-glass", "data-focus-key": "play/meeting", onclick: () => ig.club("today", "meeting") }, ctx.icon(m.plan ? PLAN[m.plan].icon : "chat", 26), h("span", null, h("small", null, t(L("Mannschaftssitzung", "Team meeting"))), h("b", null, t(m.plan ? PLAN[m.plan].title : L("Wie spielt ihr?", "How do you play it?")))), m.said.length ? faces(m.said) : null);
    },
    /** the club's day on the home: who is here, and what is still to do together */
    home(open) {
      const v = V();
      const p = P();
      const mates = (v.people || []).filter((x) => x.online && !x.me);
      if (!p || !mates.length) return null;
      const d = v.day || {};
      const tr = v.club || {};
      const trained = tr.training ? tr.training.phase === "done" : tr.trained === v.date;
      const todo = [
        [trained, "dumbbell", L("Teamtraining", "Team training"), tr.training && tr.training.phase !== "done" ? t(L("Läuft", "On")) : "", () => open("train")],
        p.meeting ? [!!p.meeting.mine, "chat", L("Mannschaftssitzung", "Team meeting"), p.meeting.plan ? t(PLAN[p.meeting.plan].title) : "", () => open("meeting")] : null,
        p.goal ? [false, "trophy", p.goal.kind && !p.goal.done ? goalText(p.goal) : L("Unser Ziel", "Our goal"), p.goal.kind && !p.goal.done ? `${p.goal.at} / ${p.goal.n}` : t(L("Offen", "Open")), () => open("goal")] : null,
        [!!d.mine, "calendar", L("Tag beenden", "End the day"), `${d.done || 0} / ${d.here || 1}`, () => open("")],
      ].filter(Boolean);
      return h("div", { class: "pn-home g-glass" },
        h("button", { class: "pn-who rlc-no-focus", tabindex: "-1", onclick: () => open("") }, [...(v.people || []).filter((x) => x.me), ...mates].slice(0, 5).map((x) => h("span", null, face(x, 54, ringOf(x)), h("b", null, x.me ? t(L("Du", "You")) : x.name), h("small", null, ig.tg.doing(x))))),
        h("div", { class: "pn-todo" }, todo.map(([ok, icon, title, side, run]) => h("button", { class: ["rlc-no-focus", ok && "ok"], tabindex: "-1", onclick: run }, ctx.icon(ok ? "check" : icon, 22), h("span", null, t(title)), h("em", null, side))))
      );
    },
  };
  const mile = (what, n, names) => t(what === "wins" ? L("{who}: {n} Siege zusammen", "{who}: {n} wins together") : Number(n) === 1 ? L("{who}: das erste Match zusammen", "{who}: the first match together") : L("{who}: {n} Matches zusammen", "{who}: {n} matches together"), { who: names, n });

  // ------------------------------------------------------------------ things that happen

  let seenMoment = "";
  let said = null;
  let campCard = null;
  /** @type {number | null} */ let purse = null;
  const both = (x) => (x || []).filter(Boolean).join(t(L(" und ", " and ")));
  function happen() {
    const v = P();
    if (!V().on || !v) return void ((said = null), (seenMoment = ""));
    // paid, got back or won: the bar at the top shows it at once
    if (purse != null && v.wallet !== purse && ctx.game.refresh) Promise.resolve(ctx.game.refresh()).catch(() => {});
    purse = v.wallet;
    const m = v.moment;
    if (m && m.id !== seenMoment) {
      seenMoment = m.id;
      const show = (kicker, title, text) => ctx.ui.notify({ kicker, title, text, timeout: 12000, action: { label: L("Vereinsheim", "Clubhouse"), run: () => ig.club() } });
      if (m.kind === "mile") show(L("Ihr zwei", "The two of you"), mile(m.what, m.n, both(m.names)), "");
      else if (m.kind === "goal") show(L("Unser Ziel", "Our goal"), t(L("Geschafft: {x}", "Done: {x}"), { x: goalText({ kind: m.goal, n: m.n }) }), t(L("Zusammen gewollt, zusammen geschafft.", "Wanted together, done together.")));
      else if (m.kind === "aim") ctx.ui.toast(t(L("Euer Ziel steht: {x}", "Your goal is set: {x}"), { x: goalText({ kind: m.goal, n: m.n }) }), "ok");
      else if (m.kind === "camp") show(L("Trainingslager", "Training camp"), CAMP[m.camp].title, t(L("Alles bezahlt, es geht los.", "All paid, off you go.")));
      else if (m.kind === "camped") show(L("Trainingslager", "Training camp"), L("Ihr seid zurück", "You are back"), t(L("Die nächsten zwei Wochen spielt ihr stärker.", "You play stronger for the next two weeks.")));
      else if (m.kind === "campoff") ctx.ui.toast(L("Das Trainingslager fällt aus, das Geld ist zurück.", "The training camp is off, the money is back."));
      else if (m.kind === "came") show(L("Wechsel", "Transfer"), t(L("{a} kommt mit zu {b}", "{a} comes along with {b}"), { a: (m.names || [])[0] || "", b: (m.names || [])[1] || "" }), "");
      if (ig.feel && /mile|goal|camp$/.test(m.kind)) ig.feel("won");
    }
    // what a mate has just suggested
    const now = new Map();
    for (const x of (v.meeting && v.meeting.said) || []) if (!x.me) now.set(`m${v.meeting.id}/${x.pid}`, [x, "plan"]);
    for (const x of (v.goal && !v.goal.kind && v.goal.said) || []) if (!x.me) now.set(`g${v.goal.id}/${x.pid}`, [x, "goal"]);
    if (said)
      for (const [k, [x, kind]] of now) {
        if (said.get(k) === x.what) continue;
        const what = kind === "plan" ? t(PLAN[x.what].title) : t(GOAL[x.what].text, { n: ((v.goal.options || []).find((o) => o.kind === x.what) || { n: "" }).n });
        ctx.ui.notify({ kicker: kind === "plan" ? L("Mannschaftssitzung", "Team meeting") : L("Unser Ziel", "Our goal"), title: t(L("{n} schlägt vor: {x}", "{n} suggests: {x}"), { n: x.name, x: what }), timeout: 9000, action: { label: L("Mitreden", "Have a say"), run: () => ig.club("today", kind === "plan" ? "meeting" : "goal") } });
      }
    said = new Map([...now].map(([k, [x]]) => [k, x.what]));
    const c = v.camp;
    if (c && c.phase === "ask" && c.id !== campCard && c.asked.some((x) => x.me && !x.paid && !x.no)) {
      campCard = c.id;
      ctx.ui.notify({ kicker: L("Trainingslager", "Training camp"), title: t(L("{n} will mit euch ins Trainingslager", "{n} wants to take you to a training camp"), { n: c.byName }), text: `${t(CAMP[c.kind].title)}  ·  ${t(L("Dein Teil: {m}", "Your part: {m}"), { m: money(c.part) })}`, timeout: 15000, action: { label: L("Ansehen", "Have a look"), run: () => ig.club("today", "camp") } });
    }
    const f = v.follow;
    if (f && askedFor !== f.by + ">" + f.to && ig.career() && !ig.state.window && !ig.over && !(RLC.shell.overlays && RLC.shell.overlays.open) && !/^(title|match\/|win\/)/.test(ig.state.front || "")) follow();
  }
  let hearing = false;
  setInterval(() => {
    if (!hearing && T()) {
      hearing = true;
      T().on(happen);
    }
    // a question that could not be asked in the middle of a match
    if (P() && P().follow) happen();
  }, 1500);
};
