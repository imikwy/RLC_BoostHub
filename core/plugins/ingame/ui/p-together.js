"use strict";

/**
 * The club as a place, for one person with the squad and for friends in one career (the "together" plugin):
 *   over.club       who is here, today, the squad and how well you know each other, what you went through
 *   over.training   the squad's session: who comes, then everybody plays for one goal
 *   over.locker     after a match: marks, the player of the match, a word to a mate
 * The home shows who is here and who has ended the day; the main menu the careers of friends.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig) return;
  const { h, L, t, safe, crest } = ig;
  const T = () => RLC.together;
  const V = () => (T() && T().v) || { on: false, careers: [] };
  const S = () => (ctx.game.snapshot() || {});
  const pct = (x) => Math.round(Math.max(0, Math.min(1, x)) * 100);

  // ------------------------------------------------------------------ people

  /** a face: their picture, else their first letter; ring: ready | busy | here | off */
  function face(p, size, ring) {
    const f = ig.facts() || {};
    const src = p.pic ? p.pic : p.me && f.avatar ? f.avatar : (T() && T().face(p.pid || p.id)) || safe(() => { const x = S().photoById && S().photoById[p.id || p.pid]; return x ? x.src || "players/" + x.file : ""; }, "");
    return h("span", { class: ["tg-face", ring], style: { "--s": (size || 56) + "px", ...(src ? { backgroundImage: `url("${/^data:/.test(src) ? src : encodeURI(src)}")` } : {}) } }, src ? null : h("b", null, String(p.name || "?").slice(0, 1).toUpperCase()), ring === "ready" ? h("i", null, ctx.icon("check", Math.max(12, Math.round((size || 56) * 0.28)))) : null);
  }
  const DOING = { match: L("im Match", "in a match"), training: L("beim Training", "training"), menu: L("im Verein", "at the club") };
  const doing = (p) => t(!p.online ? L("nicht da", "not here") : p.done ? L("fertig für heute", "done for today") : DOING[p.doing] || DOING.menu);
  const ringOf = (p) => (!p.online ? "off" : p.done ? "ready" : p.doing === "match" || p.doing === "training" ? "busy" : "here");
  const LEVEL = [L("Neu zusammen", "New to each other"), L("Lernt sich kennen", "Getting to know each other"), L("Eingespielt", "Well-rehearsed"), L("Blindes Verständnis", "Blind understanding"), L("Unzertrennlich", "Inseparable")];
  const FOCUS = {
    passing: { title: L("Passspiel", "Passing"), sub: L("Ballstafetten und Rotation", "Combinations and rotation"), icon: "refresh" },
    attack: { title: L("Angriff", "Attack"), sub: L("Abschluss und Nachsetzen", "Finishing and following up"), icon: "target" },
    defence: { title: L("Verteidigung", "Defence"), sub: L("Paraden und saubere Klärung", "Saves and clean clears"), icon: "shield" },
  };
  const byId = (id) => {
    const v = V();
    const s = (v.squad || []).find((p) => p.id === id);
    if (s) return s;
    const p = (v.people || []).find((x) => Number(x.pid) === Number(id));
    return p ? { id, name: p.name, me: p.me, person: p } : { id, name: "?" };
  };
  /** seconds until a time of this PC's clock */
  const left = (until) => (until == null ? null : Math.max(0, Math.ceil((until - Date.now()) / 1000)));

  /** a number that runs to its value once per value */
  const seenNum = new Map();
  function runTo(key, value, digits) {
    const el = h("b", null, "");
    const from = seenNum.has(key) ? seenNum.get(key) : 0;
    seenNum.set(key, value);
    const show = (x) => (el.textContent = x.toFixed(digits || 0));
    if (ig.lite || from === value) return show(value), el;
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 700);
      show(from + (value - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    step();
    return el;
  }

  /** the pieces the pages about plans are made of (p-plans.js) */
  ig.tg = { face, byId, ringOf, doing, V, T };

  // ------------------------------------------------------------------ the club

  let focus = "passing";
  const today = (v) => {
    const c = v.club || {};
    return c.training ? c.training.phase : c.trained === v.date ? "done" : "open";
  };

  /** the clock under "are done for today". The host's PC ends the day: when it is due and nothing comes from there, say so */
  function countText(n, until) {
    if (!n && V().host && Date.now() - Number(until) > 4000) return t(L("{n} antwortet gerade nicht", "{n} is not answering right now"), { n: V().host });
    return t(L("Der Tag endet in {n} s", "The day ends in {n} s"), { n });
  }

  /** whom the day waits for ("" = nobody) */
  function waitsFor(v) {
    const list = (v.people || []).filter((p) => p.online && !p.me && (!p.done || (p.host && p.match)));
    if (!list.length) return "";
    if (list.length > 2) return t(L("Wartet auf {n} Leute", "Waiting for {n} people"), { n: list.length });
    const n = list.map((p) => p.name).join(" & ");
    return list.length === 1 && (list[0].match || list[0].doing === "match") ? t(L("{n} hat noch ein Match", "{n} still has a match"), { n }) : t(L("Wartet auf {n}", "Waiting for {n}"), { n });
  }

  function dayBar(v) {
    const co = T().company();
    const st = today(v);
    // your match of today comes first
    if (v.match && !v.match.theirs) return { say: [t(L("Heute ist Matchtag", "Today is match day"))], cta: { key: "club/play", icon: "play", title: L("Zum Match", "To the match"), first: st !== "open", run: () => (ig.leaveOver(), ig.level("play"), ig.sync()) }, more: st === "open" ? [ig.btn2("club/train", "dumbbell", L("Teamtraining", "Team training"), () => page.open("train"))] : [] };
    if (co) {
      const d = v.day || {};
      const n = left(d.until);
      return {
        say: [[h("strong", null, `${d.done || 0} / ${d.here || 1}`), " " + ((d.mine && !d.until && waitsFor(v)) || t(L("sind fertig für heute", "are done for today")))], n != null ? h("span", { class: "tg-count", "data-until": String(d.until) }, countText(n, d.until)) : null],
        cta: d.mine ? { key: "club/undo", icon: "refresh", title: L("Doch noch nicht", "Not yet after all"), first: true, run: () => T().done(false) } : { key: "club/done", icon: "check", title: L("Tag beenden", "End the day"), first: st !== "open", run: () => endDay() },
        more: st === "open" ? [ig.btn2("club/train", "dumbbell", L("Teamtraining", "Team training"), () => page.open("train"))] : [],
      };
    }
    return st === "open"
      ? { say: [t(L("Das Training heute steht noch an", "Today's training is still to come"))], cta: { key: "club/train", icon: "dumbbell", title: L("Teamtraining", "Team training"), first: true, run: () => page.open("train") } }
      : { say: [t(L("Das Training für heute ist geschafft", "Today's training is done"))], cta: { key: "club/play", icon: "play", title: L("Zum Spieltag", "To match day"), first: true, run: () => (ig.leaveOver(), ig.level("play"), ig.sync()) } };
  }
  const endDay = () => {
    T().done(true);
    if (ig.feel) ig.feel("confirm");
  };

  /** a friend's last match, when they are at another club */
  const lastOf = (p) => (p.last ? h("span", { class: ["tg-last", p.last.us > p.last.them ? "w" : "l"], title: p.last.opp }, `${p.last.us}:${p.last.them}`) : null);
  const personRow = (p, i) => ig.row({ i, cls: "tg-p", art: face(p, 52, ringOf(p)), title: p.me ? `${p.name} (${t(L("du", "you"))})` : p.name, sub: [doing(p), p.club && p.team !== V().team.id ? p.club : "", p.last ? "vs " + p.last.opp : ""].filter(Boolean).join("  ·  "), side: lastOf(p) });

  function todayView(v, pg) {
    const f = ig.facts() || {};
    const st = today(v);
    const tr = v.club && v.club.training;
    const cards = [
      v.starts ? ig.card({ key: "club/c/begin", i: 0, art: ctx.icon("star", 78), title: L("Verein wählen", "Choose your club"), lines: [t(L("Wo fängst du an?", "Where do you start?"))], side: "", run: () => first.show() }) : null,
      ig.card({ key: "club/c/train", i: 0, on: st === "open" || st === "call" || st === "on", art: ctx.icon("dumbbell", 78), title: L("Teamtraining", "Team training"), lines: [st === "done" ? t(L("Geschafft: {n} %", "Done: {n} %"), { n: tr && tr.result ? pct(tr.result.share) : 100 }) : st === "open" ? t(L("Alle zusammen, ein Ziel", "All together, one goal")) : t(L("Läuft gerade", "On right now"))], side: st === "done" ? ctx.icon("check", 40) : [ig.tag(L("Heute", "Today"))], run: () => (st === "open" ? pg.open("train") : training.show()) }),
      f.next ? ig.card({ key: "club/c/match", i: 1, art: crest(f.next.logo, f.next.name), title: "vs " + f.next.name, lines: [f.next.event, `${ig.when(f.next.days)} · ${f.next.date}`], side: f.next.days ? t(ig.when(f.next.days)) : [ig.tag(L("Matchtag", "Match day"))], run: () => (ig.leaveOver(), ig.level("play"), ig.sync()) }) : null,
    ].filter(Boolean);
    // the way starts with what is still to choose; then what they decide together
    const plans = ig.plans ? ig.plans.cards(pg) : [];
    const people = (v.people || []).slice().sort((a, b) => Number(b.online) - Number(a.online) || Number(b.me || 0) - Number(a.me || 0));
    const mates = (v.squad || []).filter((p) => !p.me).sort((a, b) => b.bond - a.bond).slice(0, 5);
    return {
      left: { title: L("Heute", "Today"), nodes: ig.scroll("club/today", h("div", { class: ["g-cards", cards.length + plans.length > 3 && "g-tight"] }, cards, plans)) },
      right: v.together
        ? { title: L("Wer ist da", "Who is here"), nodes: ig.scroll("club/people", h("div", { class: "g-cards g-rows" }, people.map(personRow))) }
        : { title: L("Deine Mannschaft", "Your squad"), nodes: h("div", { class: "g-cards g-rows" }, mates.map((p, i) => bondRow(p, i))) },
      bar: dayBar(v),
    };
  }
  const bondRow = (p, i, extra) => ({ ...extra, el: 1 }) && ig.row({ i, cls: "tg-p", art: face(p, 52, p.person ? ringOf(p.person) : ""), title: p.name, sub: t(LEVEL[p.level || 0]), side: h("i", { class: "tg-bond", style: { "--p": p.bond || 0 } }, h("i")) });

  function squadView(v) {
    const list = (v.squad || []).slice().sort((a, b) => Number(b.starts) - Number(a.starts) || b.rating - a.rating);
    const ld = ig.listDetail({
      id: "club/sq",
      items: list,
      key: (p) => String(p.id),
      row: (p) => ({ art: face(p, 52, p.person ? ringOf(p.person) : ""), title: p.me ? `${p.name} (${t(L("du", "you"))})` : p.name, sub: [p.starts ? t(L("Stammplatz", "Starter")) : t(L("Bank", "Bench")), p.person && !p.me ? doing(p.person) : ""].filter(Boolean).join("  ·  "), side: h("b", { class: "tg-ovr" }, String(p.rating)) }),
      detail: (p) => [
        h("div", { class: "g-panel g-glass tg-card" },
          h("div", { class: "tg-top" }, face(p, 116, p.person ? ringOf(p.person) : ""), h("div", null, h("b", null, p.name), h("span", null, p.me ? t(L("Das bist du", "That is you")) : p.person ? t(L("Dein Freund", "Your friend")) : t(L("Dein Mitspieler", "Your team-mate")))), h("strong", null, String(p.rating))),
          p.me ? null : h("div", { class: "tg-know" }, h("span", null, h("b", null, t(LEVEL[p.level || 0])), runTo("bond" + p.id, p.bond || 0)), h("i", { class: "tg-bond big", style: { "--p": p.bond || 0 } }, h("i"))),
          ig.kv([[L("Form", "Form"), p.form > 0 ? "+" + p.form : String(p.form), p.form > 0 ? "good" : p.form < 0 ? "bad" : ""], [L("Stimmung", "Mood"), p.morale + " %"], p.absent ? [L("Fällt aus", "Out"), "", "bad"] : null].filter(Boolean))
        ),
        ig.plans ? ig.plans.duo(p) : null,
        p.me ? null : h("div", { class: "g-panel g-glass" }, h("span", { class: "g-k" }, t(L("Zusammen erlebt", "Together"))), moments(v, p.id).length ? moments(v, p.id).slice(0, 3).map((m) => h("p", { class: "tg-mo" }, ctx.icon(m.icon, 20), h("span", null, m.text), h("small", null, ig.date(m.date)))) : ig.line(L("Noch nichts. Das erste Training wartet.", "Nothing yet. The first training is waiting."), "dim")),
      ],
    });
    return { left: { nodes: ig.scroll("club/squad", ld.list) }, right: { nodes: ig.scroll("club/mate", ld.detail) }, bar: dayBar(v) };
  }

  /** what they went through, in words */
  function moments(v, id) {
    return (v.story || []).filter((m) => !id || m.who.includes(id)).map((m) => {
      const names = (m.names || []).filter(Boolean);
      const all = names.length > 1 ? names.slice(0, -1).join(", ") + t(L(" und ", " and ")) + names[names.length - 1] : names[0] || "";
      const d = m.data || {};
      if (m.kind === "training") return { date: m.date, icon: "dumbbell", text: t(L("Teamtraining: {f}, {n} %", "Team training: {f}, {n} %"), { f: t((FOCUS[d.focus] || FOCUS.passing).title), n: pct(d.share) }) };
      if (m.kind === "match") return { date: m.date, icon: d.us > d.them ? "trophy" : "shield", good: d.us > d.them, text: t(d.us > d.them ? L("{a}:{b} gegen {o} gewonnen", "Won {a}:{b} against {o}") : L("{a}:{b} gegen {o} verloren", "Lost {a}:{b} against {o}"), { a: d.us, b: d.them, o: d.oppName }) + (d.potmName ? t(L(", Spieler des Spiels: {p}", ", player of the match: {p}"), { p: d.potmName }) : "") };
      if (m.kind === "moved") return { date: m.date, icon: "forward", text: t(L("{who} wechselt zu {c}", "{who} moves to {c}"), { who: all, c: m.teamName }) };
      return (ig.plans && ig.plans.story(m, all)) || { date: m.date, icon: "star", text: all };
    });
  }
  function storyView(v) {
    const list = moments(v);
    return { left: { nodes: list.length ? ig.scroll("club/story", h("div", { class: "tg-story" }, list.map((m, i) => h("div", { class: ["tg-ev", m.good && "good"], style: { "--i": Math.min(i, 12) } }, ctx.icon(m.icon, 24), h("span", null, m.text), h("small", null, ig.date(m.date)))))) : ig.empty("star", L("Eure Geschichte beginnt heute", "Your story begins today"), L("Trainiert zusammen und spielt euer erstes Match.", "Train together and play your first match.")) }, right: { nodes: list.length ? sums(v) : [] }, bar: dayBar(v) };
  }

  /** what you have behind you together */
  function sums(v) {
    const s = v.sum || { matches: 0, won: 0, trainings: 0, best: null };
    const best = s.best && byId(s.best.id);
    const num = (key, label, n) => h("div", null, h("small", null, t(label)), runTo("sum" + key, n));
    return [
      h("div", { class: "g-panel g-glass" }, h("div", { class: "g-big" }, num("m", L("Matches", "Matches"), s.matches), num("w", L("Siege", "Wins"), s.won), num("t", L("Trainings", "Trainings"), s.trainings))),
      best && best.name !== "?" ? h("div", { class: "g-panel g-glass tg-card" }, h("span", { class: "g-k" }, t(L("Am besten verstehst du dich mit", "You get on best with"))), h("div", { class: "tg-top" }, face(best, 92, ""), h("div", null, h("b", null, best.name), h("span", null, t(LEVEL[best.level || 0]))), h("strong", null, String(Math.round(s.best.bond))))) : null,
    ];
  }

  // ------------------------------------------------------------------ one code for everybody

  let code = "";
  let codeOf = 0; // the career it belongs to (view.run)
  async function copy(x) {
    const r = await T().clip(x).catch(() => null);
    ctx.ui.toast(r && r.ok ? L("Code kopiert", "Code copied") : L("Kopieren ging nicht", "Copying failed"), r && r.ok ? "ok" : "error");
  }
  function inviteView(v, pg) {
    const all = (v.people || []).slice().sort((a, b) => Number(b.online) - Number(a.online));
    const right = { title: t(L("In dieser Karriere: {n} von 100", "In this career: {n} of 100"), { n: Math.max(1, all.length) }), nodes: ig.scroll("club/all", h("div", { class: "g-cards g-rows" }, all.map(personRow))) };
    if (v.role === "member")
      return {
        left: { nodes: ig.empty("users", L("Bring noch jemanden mit", "Bring somebody along"), t(L("Den Code für diese Karriere hat {n}.", "{n} has the code of this career."), { n: v.host || "Host" })) },
        right,
        bar: { say: [t(L("Diese Karriere gehört {n}", "This career is {n}'s"), { n: v.host || "Host" })], cta: { key: "club/alone", icon: "save", title: L("Allein weiterführen", "Go on alone"), sub: t(L("Als eigener Spielstand", "As a save of your own")), run: async () => {
          const ok = await ctx.ui.choice({ title: L("Allein weiterführen?", "Go on alone?"), text: L("Du bekommst eine Kopie dieser Karriere, die nur dir gehört. Die gemeinsame bleibt, wie sie ist.", "You get a copy of this career that is all yours. The one together stays as it is."), options: [{ label: L("Kopie machen", "Make a copy"), value: true, kind: "primary" }, { label: L("Abbrechen", "Cancel"), value: false }] });
          if (!ok) return;
          const r = await T().alone().catch(() => null);
          ctx.ui.toast(r && r.ok ? t(L("„{n}“ liegt unter Karriere laden", "\"{n}\" is under Load career"), { n: r.name }) : t(L("Das geht gerade nicht.", "Not possible right now.")), r && r.ok ? "ok" : "error");
        } } },
      };
    if (codeOf !== v.run) (codeOf = v.run), (code = "");
    if (!code) T().coop("careerCode").then((r) => r && r.ok && ((code = r.code), pg.draw()), () => {});
    return {
      left: {
        title: L("Ein Code für alle", "One code for everybody"),
        nodes: [h("div", { class: "g-panel g-glass tg-code" }, h("b", null, code || "…"), h("p", null, t(L("Schick ihn deinen Freunden. Sie wählen im Hauptmenü „Mit Freunden“ und geben ihn ein.", "Send it to your friends. In the main menu they choose \"With friends\" and enter it.")))), noNet()],
      },
      right,
      bar: { say: [t(L("Für bis zu 100 Leute", "For up to 100 people"))], cta: { key: "club/copy", icon: "check", title: L("Code kopieren", "Copy the code"), first: true, off: !code, run: () => copy(code) }, more: !code ? [] : [ig.btn2("club/newcode", "refresh", L("Neuer Code", "New code"), async () => {
        const ok = await ctx.ui.choice({ title: L("Neuen Code machen?", "Make a new code?"), text: L("Der alte gilt dann nicht mehr. Wer schon dabei ist, bleibt dabei.", "The old one stops working. Who is in already stays in."), options: [{ label: L("Neuer Code", "New code"), value: true, kind: "primary" }, { label: L("Abbrechen", "Cancel"), value: false }] });
        if (!ok) return;
        const r = await T().coop("careerCodeNew").catch(() => null);
        if (r && r.ok) (code = r.code), pg.draw();
      })] },
    };
  }

  /** without our own internet everybody looks offline: say whose fault it is (it goes on by itself: coop/relays.js) */
  const noNet = () => ((V().self || {}).noNet ? h("div", { class: "g-panel g-glass" }, h("b", null, t(L("Keine Verbindung", "No connection"))), ig.line(L("Dein PC erreicht das Internet gerade nicht. Deine Freunde siehst du wieder, sobald die Verbindung da ist.", "Your PC does not reach the internet right now. You see your friends again as soon as the connection is back."))) : null);

  // the main menu: the careers of friends, and the way in with a code
  const ERR = { empty: L("Gib zuerst einen Code ein.", "Enter a code first."), length: L("Der Code ist zu kurz oder zu lang.", "The code is too short or too long."), typo: L("Der Code hat einen Tippfehler.", "There is a typo in the code."), version: L("Der Code ist von einer anderen BoostHub-Version.", "The code is from another BoostHub version."), own: L("Das ist dein eigener Code.", "That is your own code."), name: L("Der Name braucht mindestens 2 Zeichen.", "The name needs at least 2 characters.") };
  async function redeem(x) {
    const r = await T().coop("redeem", { code: x }).catch(() => null);
    if (r && r.ok) ctx.ui.toast(r.already ? L("Den hast du schon", "You have that one already") : L("Verbunden. Gleich siehst du die Karriere hier.", "Linked. The career shows here in a moment."), "ok");
    else ctx.ui.toast(t(ERR[r && r.error] || L("Das ist kein BoostHub-Code.", "That is not a BoostHub code.")), "error");
    friends.load();
  }
  /** the code a friend sent is mostly in the clipboard already: nobody types it with a controller */
  async function enterCode() {
    const type = () => ig.tools.write({ type: "text", label: L("Code eingeben", "Enter a code"), about: L("Er beginnt mit BH", "It starts with BH"), max: 48, value: "", hold: "BH-XXXX-XXXX-…", set: redeem });
    const r = await T().clip().catch(() => null);
    if (!r || !r.ok) return type();
    const pick = await ctx.ui.choice({ title: L("Diesen Code nehmen?", "Use this code?"), text: r.code, options: [{ label: L("Ja, beitreten", "Yes, join"), value: "use", kind: "primary" }, { label: L("Einen anderen eintippen", "Type another one"), value: "type" }, { label: L("Abbrechen", "Cancel"), value: null }] });
    if (pick === "use") redeem(r.code);
    else if (pick === "type") type();
  }
  const friends = ig.own("over.friends", {
    over: true,
    place: "menu",
    title: L("Mit Freunden", "With friends"),
    sub: L("Eine Karriere, jeder lebt sein eigenes Leben darin", "One career, everybody lives a life of their own in it"),
    load: () => T().load(),
    every: 4000,
    sig: () => JSON.stringify([V().careers, V().self, ig.friendRoads ? ig.friendRoads().map((x) => [x.key, x.title, x.lines]) : 0]),
    view: () => {
      const v = V();
      const self = v.self || { name: "", waiting: 0 };
      const line = (c) => (c.mine && !c.online ? t(L("Dein Leben bei {c} · {n} ist nicht da", "Your life at {c} · {n} is not here"), { c: c.mine.club, n: c.name }) : c.online && c.open ? [c.home && c.home.club, c.home && ig.date(c.home.date)].filter(Boolean).join("  ·  ") : c.online ? [c.mine && c.mine.club, t(L("Gerade nicht in dieser Karriere", "Not in this career right now"))].filter(Boolean).join("  ·  ") : t(self.noNet ? L("Keine Verbindung", "No connection") : L("Offline", "Offline")));
      // one that can be entered now stands first
      const now = (c) => (c.online && c.open ? 1 : 0);
      const cards = (v.careers || []).slice().sort((x, y) => now(y) - now(x)).map((c, i) => c.old ? ig.card({ key: "fr/" + c.id, i, first: !i, art: face({ name: c.name || "?", pic: c.face }, 104, c.online ? "here" : "off"), title: c.name || t(L("Ein Freund", "A friend")), lines: [t(c.online ? L("Braucht das Menü im Spiel für eine gemeinsame Karriere", "Needs the menu in the game for a career together") : L("Offline", "Offline"))], side: "", run: () => ctx.ui.openSide("coop.side") }) : ig.card({ key: "fr/" + c.id, i, first: !i, on: !i, art: face({ name: c.name || "?", pic: c.face }, 104, c.online ? "here" : "off"), title: t(L("Karriere mit {n}", "Career with {n}"), { n: c.name || "?" }), lines: [line(c)], side: c.mine || (c.online && c.open) ? [ig.tag(c.mine ? L("Weiter", "Continue") : L("Beitreten", "Join"))] : "", run: () => (c.mine || (c.online && c.open) ? enter(c) : ctx.ui.toast(t(L("{n} muss diese Karriere erst öffnen.", "{n} has to open this career first."), { n: c.name || "?" }))) }));
      // Road to Pro with a friend (co-op): their road, as a page of its own
      for (const x of ig.friendRoads ? ig.friendRoads() : []) cards.push(ig.card({ ...x, i: cards.length, first: !cards.length }));
      cards.push(ig.card({ key: "fr/code", i: cards.length, first: !cards.length, art: ctx.icon("plus", 78), title: L("Code eingeben", "Enter a code"), lines: [t(self.waiting ? L("Wartet auf Antwort …", "Waiting for an answer …") : L("Von einem Freund, der eine Karriere hat", "From a friend who has a career"))], side: "", run: () => enterCode() }));
      return {
        left: { title: L("Karrieren deiner Freunde", "Your friends' careers"), nodes: ig.scroll("fr/list", h("div", { class: ["g-cards", cards.length > 3 && "g-tight"] }, cards)) },
        right: { title: L("Du", "You"), nodes: [noNet(), h("div", { class: "g-cards g-rows" }, ig.row({ key: "fr/name", art: ctx.icon("user", 32), title: self.name || t(L("Noch kein Name", "No name yet")), sub: L("So heisst du in ihrer Karriere", "Your name in their career"), side: ctx.icon("edit", 22), run: () => ig.tools.write({ type: "text", label: L("Dein Name", "Your name"), max: 24, value: self.name || "", set: async (n) => { const r = await T().coop("setName", { name: n }).catch(() => null); if (!r || !r.ok) ctx.ui.toast(t(ERR.name), "error"); friends.load(); } }) })), h("div", { class: "g-panel g-glass" }, ig.line(L("Du bekommst einen eigenen Spielstand mit eigenem Vertrag, eigenem Geld und eigenem Weg. Die Welt und der Kalender sind für alle gleich.", "You get a save of your own with your own contract, money and path. The world and the calendar are the same for everybody."))) ] },
      };
    },
  });
  ig.friends = () => friends.show();

  const trainView = (pg) => ({
    title: L("Teamtraining", "Team training"),
    sub: L("Woran arbeitet ihr heute?", "What do you work on today?"),
    left: { nodes: h("div", { class: "g-cards" }, Object.entries(FOCUS).map(([id, f], i) => ig.card({ key: "train/" + id, i, first: id === focus, on: id === focus, art: ctx.icon(f.icon, 78), title: f.title, lines: [t(f.sub)], run: () => begin(id, pg) }))) },
    right: { title: L("Wer kommt", "Who comes"), nodes: h("div", { class: "tg-faces" }, (V().squad || []).filter((p) => !p.absent && (!p.person || p.person.online)).map((p, i) => h("div", { style: { "--i": i } }, face(p, 92, p.person ? ringOf(p.person) : ""), h("b", null, p.name)))) },
  });
  async function begin(id, pg) {
    focus = id;
    const r = await T().do({ what: "call", focus: id }).catch(() => ({ ok: false }));
    if (!r || !r.ok) return ctx.ui.toast(r && r.why === "host" ? t(L("{n} muss dafür da sein.", "{n} has to be here for that."), { n: V().host || "Host" }) : t(L("Heute wurde schon trainiert.", "You have trained today already.")), "error");
    pg.sub = null;
    training.show();
  }

  const page = ig.own("over.club", {
    over: true,
    place: "team",
    title: L("Vereinsheim", "Clubhouse"),
    sub: () => [V().team && V().team.name, (ig.facts() || {}).date].filter(Boolean).join("  ·  "),
    load: () => T().load(),
    every: 20000,
    sig: () => stable(V()),
    parts: () => [{ id: "today", title: L("Heute", "Today") }, { id: "squad", title: L("Mannschaft", "Squad") }, { id: "story", title: L("Unser Weg", "Our story") }, { id: "invite", title: L("Einladen", "Invite") }],
    view: (_v, part, pg) => (ig.plans && ig.plans.view(pg.sub, pg)) || (pg.sub === "train" ? trainView(pg) : part === "squad" ? squadView(V()) : part === "story" ? storyView(V()) : part === "invite" ? inviteView(V(), pg) : todayView(V(), pg)),
  });
  /** what makes a page draw again: not the running clocks */
  const stable = (v) => JSON.stringify(v, (k, x) => (k === "moment" ? undefined : k === "left" ? x != null : k === "at" || k === "until" ? undefined : x));

  // ------------------------------------------------------------------ the session

  const game = { on: false, round: 0, score: 0, last: "" };
  const ROUNDS = 6;

  /**
   * The exercise: a pass goes round the squad; press in the moment the ring meets the mark. Everybody plays their own,
   * the points go to the goal of all.
   */
  function drill(v, tr) {
    const mine = tr.got[v.me] || 0;
    if (!game.on) {
      const again = mine > 0;
      return h("div", { class: "tg-drill" }, h("button", { class: "tg-ball", "data-focus-key": "train/go", "data-focus-default": "1", onclick: () => play(v, tr) }, h("i"), h("b", null, t(again ? L("Weiter", "Go on") : L("Los", "Go")))), h("p", null, t(L("Drücke, wenn der Ring die Marke trifft", "Press when the ring meets the mark"))));
    }
    return game.el;
  }
  function play(v, tr) {
    game.on = true;
    game.round = 0;
    game.score = 0;
    const ring = h("i", { class: "tg-ring" });
    const dots = h("div", { class: "tg-dots" }, Array.from({ length: ROUNDS }, () => h("i")));
    const word = h("b", null, "");
    const btn = h("button", { class: "tg-ball live", "data-focus-key": "train/hit", "data-focus-default": "1", onclick: () => hit() }, h("i", { class: "tg-mark" }), ring, word);
    game.el = h("div", { class: "tg-drill" }, btn, dots);
    let t0 = 0;
    let dur = 0;
    let open = false;
    let raf = 0;
    const next = () => {
      if (!game.on) return;
      dur = Math.max(720, 1350 - game.round * 110);
      t0 = performance.now();
      open = true;
      word.textContent = "";
      btn.classList.remove("good", "fine", "bad");
      const run = () => {
        if (!open || !game.on) return;
        const k = (performance.now() - t0) / dur;
        ring.style.setProperty("--k", String(Math.max(0, 1.9 - 1.9 * k + 0)));
        if (k > 1) return mark(0);
        raf = requestAnimationFrame(run);
      };
      run();
    };
    // the ring shrinks from 1.9 to 0; the mark is at 1: how far off, in milliseconds
    const hit = () => {
      if (!open) return;
      const off = Math.abs(performance.now() - t0 - dur * (0.9 / 1.9));
      mark(off < 45 ? 14 : off < 95 ? 10 : off < 170 ? 6 : 1);
    };
    const mark = (n) => {
      open = false;
      cancelAnimationFrame(raf);
      const cls = n >= 14 ? "good" : n >= 6 ? "fine" : "bad";
      btn.classList.add(cls);
      dots.children[game.round].className = cls;
      word.textContent = n >= 14 ? t(L("Perfekt", "Perfect")) : n >= 10 ? t(L("Stark", "Great")) : n >= 6 ? t(L("Gut", "Good")) : t(L("Daneben", "Missed"));
      if (ig.feel) ig.feel(n >= 6 ? "confirm" : "back");
      if (n > 1) T().do({ what: "add", n }).catch(() => {});
      game.score += n;
      game.round++;
      if (game.round < ROUNDS) return void setTimeout(next, 520);
      setTimeout(() => {
        game.on = false;
        training.draw();
      }, 900);
    };
    training.draw();
    setTimeout(next, 500);
  }

  const training = ig.own("over.training", {
    over: true,
    place: "training",
    title: L("Teamtraining", "Team training"),
    sub: () => {
      const tr = (V().club || {}).training;
      return tr ? (FOCUS[tr.focus] || FOCUS.passing).title : "";
    },
    load: () => T().load(),
    every: 20000,
    // while the exercise runs only the others' part moves (paint), never the button under the thumb
    sig: () => (game.on ? "drill" : stable([V().club && V().club.training, V().me])),
    view: () => {
      const v = V();
      const tr = v.club && v.club.training;
      if (!tr) return { left: { nodes: ig.empty("dumbbell", L("Kein Training", "No training"), L("Heute hat noch niemand gerufen.", "Nobody has called today yet.")) } };
      const asked = tr.asked.includes(v.me) && !tr.in.includes(v.me) && !tr.no.includes(v.me);
      const open = tr.phase === "call" ? tr.asked.filter((id) => !tr.in.includes(id) && !tr.no.includes(id)) : [];
      const squad = [...tr.in, ...open, ...tr.squad];
      const people = h("div", { class: "tg-faces big" }, squad.map((id, i) => {
        const p = byId(id);
        return h("div", { style: { "--i": i }, class: tr.in.includes(id) ? "human" : "" }, face(p, 104, tr.in.includes(id) ? "here" : open.includes(id) ? "off" : ""), h("b", null, p.name), h("small", { "data-got": String(id) }, tr.phase !== "call" ? String(Math.round(tr.got[id] || 0)) : ""));
      }));
      const goal = h("div", { class: "g-panel g-glass tg-goal" }, h("span", { class: "g-k" }, t(tr.phase === "done" ? L("Geschafft", "Done") : L("Euer Ziel", "Your goal"))), h("div", { class: "tg-pct" }, runTo("goal", pct((tr.sum || 0) / Math.max(1, tr.goal || 1))), h("em", null, "%")), h("i", { class: "g-track", style: { "--p": pct((tr.sum || 0) / Math.max(1, tr.goal || 1)) } }, h("i")));
      if (tr.phase === "call") {
        const n = left(tr.until);
        return {
          left: { title: tr.by === v.me ? L("Du rufst zum Training", "You call for training") : t(L("{n} ruft zum Training", "{n} calls for training"), { n: byId(tr.by).name }), nodes: people },
          right: { nodes: h("div", { class: "g-panel g-glass tg-goal" }, h("span", { class: "g-k" }, t(L("Es geht los in", "Starts in"))), h("div", { class: "tg-pct" }, h("b", { class: "tg-count", "data-until": String(tr.until), "data-plain": "1" }, String(n)), h("em", null, "s")), ig.line(t(L("{a} von {b} sind dabei", "{a} of {b} are in"), { a: tr.in.length, b: tr.asked.length }), "dim")) },
          bar: asked ? { say: [t(L("Kommst du mit?", "Are you coming?"))], cta: { key: "train/yes", icon: "check", title: L("Bin dabei", "I am in"), first: true, run: () => T().do({ what: "come", yes: true }) }, more: [ig.btn2("train/no", "close", L("Heute nicht", "Not today"), () => (T().do({ what: "come", yes: false }), ig.leaveOver()))] } : { say: [t(L("Warten auf die anderen", "Waiting for the others"))], cta: { key: "train/wait", title: L("Gleich geht es los", "About to start"), busy: true, first: true, run: () => {} } },
        };
      }
      if (tr.phase === "on")
        return {
          left: { title: L("Dabei", "In it"), nodes: people },
          right: { nodes: [goal, tr.in.includes(v.me) ? drill(v, tr) : ig.btn2("train/late", "check", L("Noch mitmachen", "Join in"), () => T().do({ what: "come", yes: true }))] },
          bar: tr.by === v.me || tr.in.length === 1
            ? { say: [t(L("Drills zählen auch mit", "Drills count too"))], cta: { key: "train/end", icon: "check", title: L("Training beenden", "End training"), run: () => T().do({ what: "end" }) }, more: [ig.btn2("train/pitch", "play", L("Auf den Platz", "On the pitch"), () => pitch(tr))] }
            : { say: [t(L("Drills zählen auch mit", "Drills count too"))], cta: { key: "train/pitch", icon: "play", title: L("Auf den Platz", "On the pitch"), run: () => pitch(tr) } },
        };
      const r = tr.result || {};
      const up = (r.up || []).filter((x) => x.a === v.me || x.b === v.me);
      return {
        left: { title: r.mvp ? t(L("Trainingsbester: {n}", "Best in training: {n}"), { n: byId(r.mvp).name }) : L("Starke Einheit", "Strong session"), nodes: people },
        right: { nodes: [goal, h("div", { class: "g-panel g-glass" }, ig.kv([[L("Extra-XP für alle", "Extra XP for everybody"), "+" + (r.xp || 0), "good"], ...up.map((x) => [byId(x.a === v.me ? x.b : x.a).name, t(LEVEL[x.level]), "good"])]))] },
        bar: { say: [t(L("Ihr kennt euch wieder ein Stück besser", "You know each other a little better"))], cta: { key: "train/ok", icon: "forward", title: L("Weiter", "Continue"), first: true, run: () => ig.leaveOver() } },
      };
    },
  });
  /** with friends a match of the squad against itself, alone the drills in Rocket League */
  async function pitch(tr) {
    const host = (V().people || []).find((p) => p.host);
    if (tr.in.length > 1 && host && tr.in.includes(host.pid)) {
      const r = await T().do({ what: "pitch" }).catch(() => null);
      return r && r.ok ? ctx.ui.toast(L("Gleich geht es auf den Platz", "Off to the pitch in a moment"), "ok") : ctx.ui.toast(L("Das geht gerade nicht.", "Not possible right now."), "error");
    }
    ig.leaveOver();
    ig.openPage("career-ui.training");
  }
  const quitDrill = () => (game.on = false);

  // ------------------------------------------------------------------ the locker room

  const CHEER = { pass: L("Super Pass", "Great pass"), save: L("Starke Parade", "Great save"), goal: L("Was für ein Tor", "What a goal"), calm: L("Kopf hoch", "Chin up"), gg: L("Gut gespielt", "Well played") };
  let pick = 0;
  /** the room as it was last: it stays on the screen until you leave it */
  let last = null;
  const room = () => {
    const k = V().club && V().club.locker;
    if (k) last = k;
    return last && { ...last, closed: last.closed || !k };
  };
  /** "2 goals · 1 assist · 3 saves" */
  const did = (r) => [[r.g, L("Tor", "goal"), L("Tore", "goals")], [r.a, L("Vorlage", "assist"), L("Vorlagen", "assists")], [r.s, L("Parade", "save"), L("Paraden", "saves")]].map(([n, one, many]) => n + " " + t(n === 1 ? one : many)).join("  ·  ");
  const locker = ig.own("over.locker", {
    over: true,
    place: "won",
    title: L("Kabine", "Locker room"),
    sub: () => {
      const k = room();
      const c = k && safe(() => ctx.game.get("teamById")(k.opp), null);
      return k ? (c ? "vs " + c.name : "") : "";
    },
    load: () => T().load(),
    every: 20000,
    sig: () => stable([room(), V().me]),
    view: () => {
      const v = V();
      const k = room();
      if (!k) return { left: { nodes: ig.empty("shield", L("Die Kabine ist leer", "The locker room is empty"), "") } };
      const voted = k.votes[v.me];
      const can = !k.closed && k.asked.includes(v.me);
      const rows = k.rows.map((r, i) => {
        const p = byId(r.id);
        const got = Object.values(k.votes).filter((x) => x === r.id).length;
        const words = k.cheers.filter((c) => c.to === r.id).slice(-1)[0];
        return h("button", { class: ["g-row tg-lr", k.potm === r.id && "potm", voted === r.id && "on"], style: { "--i": i }, "data-focus-key": "lk/" + r.id, "data-focus-default": i === (r.id === v.me ? 1 : 0) ? "1" : null, onfocus: () => (pick = r.id), onmouseenter: () => (pick = r.id), onclick: () => can && r.id !== v.me && !voted && T().do({ what: "vote", pid: r.id }) },
          h("span", { class: "g-art" }, face({ ...p, id: r.id, name: r.name, me: r.id === v.me }, 60, "")),
          h("span", { class: "g-txt" }, h("b", null, r.name), h("small", null, words ? `${byId(words.by).name}: ${t(CHEER[words.what])}` : did(r))),
          h("span", { class: "g-end" }, got ? h("em", { class: "tg-votes" }, ctx.icon("star", 18), String(got)) : null, h("span", { class: ["tg-mark", r.mark >= 7.5 ? "a" : r.mark >= 6 ? "b" : "c"] }, runTo("mark" + k.id + r.id, r.mark, 1))));
      });
      const potm = k.closed && k.potm ? k.rows.find((r) => r.id === k.potm) : null;
      return {
        left: { title: k.won ? L("Sieg", "Win") : L("Niederlage", "Defeat"), nodes: h("div", { class: "g-cards g-rows" }, rows) },
        right: { nodes: [ig.plans ? ig.plans.after(k) : null, potm ? h("div", { class: "g-panel g-glass tg-potm" }, h("span", { class: "g-k" }, t(L("Spieler des Spiels", "Player of the match"))), face({ ...byId(potm.id), id: potm.id, name: potm.name, me: potm.id === v.me }, 168, ""), h("b", null, potm.name), h("span", null, potm.mark.toFixed(1))) : h("div", { class: ["g-panel g-glass tg-score", k.won ? "won" : "lost"] }, h("span", { class: "g-k" }, t(L("Endstand", "Final score"))), h("div", null, h("b", null, String(k.us)), h("i", null, ":"), h("b", null, String(k.them))))].filter(Boolean) },
        bar: potm
          ? { say: [t(L("Das nehmt ihr mit ins nächste Match", "You take this into the next match"))], cta: { key: "lk/ok", icon: "forward", title: L("Weiter", "Continue"), first: true, run: () => ig.leaveOver() } }
          : { say: [t(can && !voted ? L("Wer war heute der Beste?", "Who was the best today?") : L("Die anderen stimmen noch ab", "The others are still voting"))], cta: { key: "lk/go", icon: "forward", title: L("Weiter", "Continue"), run: () => (T().do({ what: "leave" }), ig.leaveOver()) } },
      };
    },
    action: (a) => {
      if (a !== "aux") return false;
      const k = (V().club || {}).locker;
      if (!k || k.closed || !pick || pick === V().me) return true;
      ctx.ui.choice({ title: byId(pick).name, options: Object.entries(CHEER).map(([id, x]) => ({ label: x, value: id })) }).then((x) => x && T().do({ what: "cheer", pid: pick, kind: x }));
      return true;
    },
    hints: () => ((room() || { closed: true }).closed ? [] : [["aux", L("Zuruf", "Say something")]]),
  });

  // ------------------------------------------------------------------ Play: the match and the calendar are everybody's

  /**
   * What the Play screen shows when friends are here. today: is a match on; own: its button as it is on your own.
   * @returns {null | { main: any, more: any[], say: any[] }} null: you are on your own
   */
  ig.shared = (today, own) => {
    const v = V();
    if (!v.on) return null;
    // the world is the host's: without them no day passes and no match counts (ranked and training always do)
    if (v.role === "member" && (v.coming || !T().company())) {
      const n = v.host || "Host";
      return v.coming
        ? { main: { title: L("Einen Moment", "One moment"), icon: "forward", busy: true, sub: t(L("Die Welt von {n} kommt", "{n}'s world is coming"), { n }), run: () => {} }, more: [], say: null }
        : { main: { title: L("Zum Match", "To the match"), icon: "forward", off: true, sub: t(L("Wartet auf {n}", "Waiting for {n}"), { n }), run: () => {} }, more: [], say: [[t(L("Weiter geht es, sobald {n} da ist", "It goes on when {n} is here"), { n })]] };
    }
    const m = today || (v.match && v.match.theirs) ? v.match : null;
    if (m && !m.theirs && m.who.length > 1) {
      const ready = m.who.filter((p) => p.ready && p.pid !== m.lead).length;
      const lead = (m.who.find((p) => p.pid === m.lead) || {}).name || m.leadName;
      if (m.mine) return { main: { ...own, sub: t(L("{a} von {b} bereit", "{a} of {b} ready"), { a: ready, b: m.who.length - 1 }) }, more: null, say: null };
      const me = m.who.find((p) => p.me) || {};
      return {
        main: { title: me.ready ? L("Du bist bereit", "You are ready") : L("Ich bin bereit", "I am ready"), icon: "check", busy: !!me.ready, sub: t(L("{n} startet das Match", "{n} starts the match"), { n: lead }), run: () => T().ready() },
        more: [],
        say: null,
      };
    }
    // a club-mate's cup match: theirs to play, the day is everybody's
    if (m && m.theirs) return { main: { title: v.day && v.day.mine ? L("Doch nicht", "Not yet") : L("Tag beenden", "End the day"), icon: "calendar", sub: m.cup ? t(L("{n} spielt heute allein", "{n} plays on their own today"), { n: m.leadName }) : t(L("Heute auf der Bank, {n} spielt", "On the bench today, {n} plays"), { n: m.leadName }), run: () => (v.day && v.day.mine ? T().done(false) : endDay()) }, more: [], say: null };
    if (today || !T().company()) return null;
    const d = v.day || {};
    const n = left(d.until);
    return {
      main: T().ahead ? { title: L("Anhalten", "Stop"), icon: "pause", busy: true, sub: waitsFor(v) || t(L("Der nächste Tag", "The next day")), run: () => T().goAhead(false) } : { title: L("Zum Match", "To the match"), icon: "forward", sub: t(L("Gemeinsam mit {n}", "Together with {n}"), { n: others(v) }), run: () => T().goAhead(true) },
      more: T().ahead ? [] : [d.mine ? ig.btn2("play/day", "refresh", L("Doch nicht", "Not yet"), () => T().done(false)) : ig.btn2("play/day", "calendar", L("Tag beenden", "End the day"), () => endDay())],
      say: [[h("strong", null, `${d.done || 0} / ${d.here || 1}`), " " + ((d.mine && !d.until && waitsFor(v)) || t(L("sind fertig für heute", "are done for today")))], n != null && !T().ahead ? h("span", { class: "tg-count", "data-until": String(d.until) }, countText(n, d.until)) : null],
    };
  };
  /** in a career together: a cup match of the club that somebody else is entered for (not mine to play) */
  ig.theirs = (f, c) => {
    const l = f.rlcEvent && f.rlcEvent.owner && f.rlcEvent.lineups;
    const v = V();
    return !!(l && v.on && v.together && !(l[c.userTeamId] || []).map(Number).includes(Number(c.userPlayerId)));
  };
  const others = (v) => {
    const list = (v.people || []).filter((p) => p.online && !p.me).map((p) => p.name);
    return list.length > 2 ? t(L("{n} Leuten", "{n} people"), { n: list.length }) : list.join(t(L(" und ", " and ")));
  };
  /** who plays today's match with you, and who is ready */
  /** the club's match of today is a cup somebody else plays */
  ig.notMine = () => !!(V().on && V().match && V().match.theirs);
  ig.withYou = () => {
    const m = V().on && V().match;
    if (!m || m.theirs || m.who.length < 2) return null;
    return h("div", { class: "g-right" }, ig.sec(L("Ihr spielt zusammen", "You play together")), ig.plans ? ig.plans.today() : null, h("div", { class: "tg-faces big" }, m.who.map((p, i) => h("div", { style: { "--i": i } }, face({ id: p.pid, name: p.name, me: p.me }, 104, p.direct === false ? "off" : p.pid === m.lead || p.ready ? "ready" : "here"), h("b", null, p.name), h("small", { class: p.direct === false ? "w bad" : "w" }, p.direct === false ? t(L("keine direkte Verbindung", "no direct connection")) : p.pid === m.lead ? t(L("startet", "starts")) : p.club !== V().team.id ? t(L("Gegner", "Opponent")) : p.ready ? t(L("bereit", "ready")) : "")))));
  };

  // ------------------------------------------------------------------ who is here, on the home

  /** the people of this career, small, with who has ended the day; "" when you are on your own */
  ig.company = () => {
    if (!T() || !T().company()) return "";
    const v = V();
    const big = ig.plans && ig.plans.home((sub) => ig.club("today", sub));
    if (big) return big;
    const d = v.day || {};
    const list = (v.people || []).filter((p) => p.online).slice(0, 6);
    const more = (v.people || []).filter((p) => p.online).length - list.length;
    return h("button", { class: "tg-strip g-glass rlc-no-focus", tabindex: "-1", onclick: () => page.show() }, h("div", null, list.map((p) => face(p, 46, ringOf(p))), more > 0 ? h("em", null, "+" + more) : null), h("span", null, h("b", null, `${d.done || 0} / ${d.here || list.length}`), d.mine && !d.until && waitsFor(V()) ? " " + waitsFor(V()) : t(L(" fertig für heute", " done for today"))));
  };
  ig.companySig = () => (V().on && (T().company() || V().role === "member") ? stable([V().people, V().day, V().match, V().coming, V().plans, V().club, T().ahead]) : "");
  RLC.ingame = Object.assign(RLC.ingame || {}, { club: () => ig.club() });
  /** whose career this is, when it is not mine; "" else */
  ig.guestOf = () => (V().on && V().role === "member" ? V().host || "Host" : "");
  ig.club = (part, sub) => {
    page.show();
    if (part) page.go(part);
    if (sub) page.open(sub);
  };
  ig.clubOn = () => !!V().on;
  ig.clubBadge = () => (V().on && V().plans && V().plans.follow ? 1 : V().on && today(V()) === "open" ? "dot" : V().on && ["call", "on"].includes(today(V())) ? 1 : 0);

  // ------------------------------------------------------------------ things that happen by themselves

  // the first time in a friend's career: where do you play?
  const first = ig.own("over.begin", {
    over: true,
    place: "team",
    title: L("Wo fängst du an?", "Where do you start?"),
    sub: () => t(L("Deine Karriere mit {n}", "Your career with {n}"), { n: V().host || "Host" }),
    load: () => T().load(),
    every: 20000,
    sig: () => JSON.stringify(V().starts),
    view: () => {
      const list = V().starts || [];
      const team = (id) => ig.team(ig.career() || {}, id);
      const sign = async (c) => {
        const r = await T().begin(c.id).catch(() => null);
        if (!r || !r.ok) return ctx.ui.toast(L("Der Kader ist schon voll.", "The squad is full already."), "error");
        ig.leaveOver();
      };
      const ld = ig.listDetail({
        id: "begin",
        items: list,
        key: (c) => String(c.id),
        run: (c) => (c.here || c.room) && sign(c),
        row: (c) => ({ art: crest(ig.logo(team(c.id)), c.name), title: c.name, sub: c.friends.length ? t(L("Mit {n}", "With {n}"), { n: c.friends.map((f) => f.name).join(", ") }) : c.room ? "" : t(L("Kader voll", "Squad full")), side: h("b", { class: "tg-ovr" }, String(c.strength || "–")), off: !c.here && !c.room }),
        detail: (c) => h("div", { class: "g-panel g-glass tg-card" }, h("div", { class: "tg-top" }, h("span", { class: "tg-crest" }, crest(ig.logo(team(c.id)), c.name)), h("div", null, h("b", null, c.name), h("span", null, c.friends.length ? t(L("Mit {n}", "With {n}"), { n: c.friends.map((f) => f.name).join(", ") }) : t(L("Ihr trefft euch als Gegner", "You meet as rivals")))), h("strong", null, String(c.strength || "–"))), h("div", { class: "g-cards g-rows" }, c.squad.map((p, i) => ig.row({ i, cls: "tg-p", art: face(p, 44, c.friends.some((f) => f.pid === p.id) ? "here" : ""), title: p.name, side: String(p.rating) })))),
      });
      return { left: { title: L("Vereine", "Clubs"), nodes: ig.scroll("begin/list", ld.list) }, right: { nodes: ld.detail }, bar: { say: [t(L("Wechseln geht später auch", "You can move later"))], cta: { key: "begin/go", icon: "check", title: L("Hier unterschreiben", "Sign here"), run: () => ld.at() && sign(ld.at()) } } };
    },
  });
  let began = false;

  let calledFor = "";
  let roomFor = 0;
  const free = () => ig.career() && !ig.state.window && !(RLC.shell.overlays && RLC.shell.overlays.open) && !/^(title|match\/|win\/)/.test(ig.state.front || "");
  function happen() {
    const v = V();
    if (!v.on) return;
    if (v.starts && !began && free() && !ig.over) (began = true), first.show();
    if (!v.starts) began = false;
    const c = v.club || {};
    const tr = c.training;
    if (tr && tr.phase === "call" && tr.id !== calledFor && tr.asked.includes(v.me) && tr.by !== v.me) {
      calledFor = tr.id;
      if (ig.feel) ig.feel("found");
      if (free() && !ig.over) training.show();
      else ctx.ui.toast(t(L("{n} ruft zum Training", "{n} calls for training"), { n: byId(tr.by).name }));
    }
    const k = c.locker;
    if (k && !k.closed && k.id !== roomFor && k.asked.includes(v.me) && (v.together || k.real) && free()) {
      roomFor = k.id;
      locker.show();
    }
    paint();
  }
  /** what moves without a new page: the others' points and the goal while your own exercise runs */
  function paint() {
    if (!game.on || ig.state.front !== "tab/over.training" || !ig.state.el) return;
    const tr = (V().club || {}).training;
    if (!tr) return;
    for (const el of ig.state.el.querySelectorAll("[data-got]")) el.textContent = String(Math.round(tr.got[el.dataset.got] || 0));
    const p = pct((tr.sum || 0) / Math.max(1, tr.goal || 1));
    const bar = ig.state.el.querySelector(".tg-goal .g-track");
    if (bar) bar.style.setProperty("--p", String(p));
    const b = ig.state.el.querySelector(".tg-pct b");
    if (b) (b.textContent = String(p)), seenNum.set("goal", p);
    if (tr.phase === "done") quitDrill();
  }
  let hearing = false;
  let released = 0;
  setInterval(() => {
    if (!hearing && T()) {
      hearing = true;
      T().on(() => (safe(happen, null), ig.sync()));
    }
    if (ig.state.front !== "tab/over.training" && game.on) quitDrill();
    const cards = RLC.shell.overlays;
    if (cards && !cards.quiet) cards.quiet = () => RLC.shell.sideOpen || !!(T() && T().ahead) || /^tab\/over\.(training|locker|begin)$/.test(ig.state.front || ""); // days that fly by too
    // the ones that were up already step aside too
    if (cards && cards.notes) cards.notes.style.visibility = (cards.isQuiet ? cards.isQuiet() : cards.quiet()) ? "hidden" : "";
    if (cards && cards.waiting && cards.waiting.length && Date.now() - released > 900) (released = Date.now()), cards.release();
    // a locker room that opened while the final score was on the screen
    const k = V().on && V().club && V().club.locker;
    if (k && !k.closed && k.id !== roomFor) safe(happen, null);
    // the clocks
    for (const el of document.querySelectorAll("#ig .tg-count")) {
      const n = left(Number(el.dataset.until));
      el.textContent = el.dataset.plain ? String(n) : countText(n, Number(el.dataset.until));
    }
  }, 250);

  // ------------------------------------------------------------------ the careers of friends, in the main menu

  /**
   * Entries for the main menu: the careers of friends. One that cannot be entered right now is there too and says why:
   * left out, all somebody saw was their own career, and their matches at another club were nowhere to be found.
   */
  ig.friendCareers = () => {
    const can = (c) => !c.old && (c.mine || (c.online && c.open));
    const open = (c) => !!(can(c) && c.online && c.open);
    const list = (V().careers || []).slice().sort((x, y) => Number(open(y)) - Number(open(x)) || Number(can(y)) - Number(can(x)) || Number(!!y.mine) - Number(!!x.mine) || Number(y.online) - Number(x.online));
    // paired twice with the same person (an old invite and a new one): one entry, the one that leads somewhere
    const one = list.filter((c, i) => can(c) || !c.who || list.findIndex((x) => x.who === c.who) === i);
    return one.slice(0, 2).map((c) => {
      const n = c.name || t(L("einem Freund", "a friend"));
      const why = can(c) ? "" : !c.online ? L("{n} ist gerade nicht da", "{n} is not here right now") : c.old ? L("{n} braucht noch das Menü im Spiel", "{n} still needs the menu in the game") : L("{n} hat sie gerade nicht offen", "{n} does not have it open right now");
      return {
        id: "with/" + c.id, icon: "users", title: t(L("Karriere mit {n}", "Career with {n}"), { n }), short: t(L("Mit {n}", "With {n}"), { n }), quiet: !can(c), noted: true,
        sub: why ? t(why, { n }) : c.mine || (c.home && c.online) ? (c.open && c.home ? [c.home.club, ig.date(c.home.date)] : [(c.mine || c.home).club, ig.date((c.mine || c.home).date)]).filter(Boolean).join("  ·  ") : L("Gemeinsam in einer Welt", "Together in one world"),
        live: open(c),
        run: () => (can(c) ? enter(c) : needs(c, n)),
      };
    });
  };
  /** what is missing before two can live in one career */
  const needs = (c, n) =>
    ctx.ui.choice({
      title: t(L("Karriere mit {n}", "Career with {n}"), { n }),
      text: t(c.old && c.online
        ? L("Für eine gemeinsame Karriere braucht ihr beide die neueste Version mit dem Zugriffscode und das Menü in Rocket League. Bei {n} fehlt das noch. Bis dahin könnt ihr nur in den Matches des anderen aushelfen.", "For a career together you both need the newest version with the access code and the menu inside Rocket League. {n} does not have that yet. Until then you can only help out in each other's matches.")
        : L("{n} muss BoostHub offen haben und die Karriere geladen. Dann gehst du hier hinein und spielst dort dein eigenes Leben: eigener Verein, eigene Matches, ein gemeinsamer Kalender.", "{n} needs to have BoostHub open and the career loaded. Then you go in here and live your own life there: your own club, your own matches, one shared calendar."), { n }),
      options: [{ label: L("Alles klar", "Got it"), value: 1, kind: "primary" }],
    });

  // in a career of my own while a friend waits in the one we share: say so, once for each time they come
  /** @type {Set<string>} */ const told = new Set();
  function elsewhere() {
    const v = V();
    const list = v.on && v.role === "host" ? (v.careers || []).filter((c) => !c.old && c.online && c.open) : [];
    for (const id of [...told]) if (!(v.careers || []).some((c) => c.id === id && c.online && c.open)) told.delete(id);
    if (!v.on || !free() || ig.over) return;
    for (const c of list) {
      if (told.has(c.id)) continue;
      told.add(c.id);
      const n = c.name || t(L("Ein Freund", "A friend"));
      ctx.ui.notify({ kicker: L("Gemeinsame Karriere", "Career together"), title: t(L("{n} ist in eurer Karriere", "{n} is in your shared career"), { n }), text: t(L("Hier spielst du deine eigene. Die gemeinsame steht im Hauptmenü ganz oben.", "This one is your own. The shared one is at the top of the main menu.")), timeout: 15000, action: { label: L("Zum Hauptmenü", "To the main menu"), run: () => ig.home("system") } });
    }
  }
  setInterval(() => safe(elsewhere, null), 3000);
  let entering = false;
  async function enter(c) {
    if (entering) return;
    entering = true;
    const el = h("div", { class: "ig-loading tg-enter" }, face({ name: c.name }, 132, "here"), h("b", null, t(L("Karriere mit {n}", "Career with {n}"), { n: c.name })), h("i", null));
    el.append(h("small", null, ...ig.keys("back"), t(L("Abbrechen", "Cancel"))));
    ig.root.append(el);
    // it can take a while on a slow line: back gives it up, nothing under the cover hears a button meanwhile
    let off = false;
    const stop = () => (ig.grab = null);
    ig.grab = (a) => {
      if (a === "back" && !off) (off = true), (entering = false), el.classList.add("out"), stop(), setTimeout(() => el.remove(), 420);
      return true;
    };
    const r = await T().join(c.id).catch((e) => ({ ok: false, error: e.message }));
    if (off) return;
    stop();
    entering = false;
    if (!r || !r.ok) {
      el.classList.add("out");
      setTimeout(() => el.remove(), 420);
      const WHY = { version: L("Ihr habt verschiedene Versionen vom Spiel. Bringt beide auf den neuesten Stand.", "You have different versions of the game. Update both to the newest one."), offline: L("{n} hat gerade keine Karriere offen.", "{n} has no career open right now."), slow: L("Die Verbindung zu {n} kam nicht zustande.", "The connection to {n} did not work."), other: L("{n} hat gerade eine andere Karriere offen als eure gemeinsame.", "{n} has another career open right now, not the one you share."), quiet: L("{n} antwortet nicht. Startet BoostHub auf beiden PCs neu und versucht es noch einmal.", "{n} does not answer. Start BoostHub again on both PCs and try once more."), world: L("Die Karriere von {n} konnte nicht geladen werden.", "The career of {n} could not be loaded.") };
      return ctx.ui.toast(t(WHY[r && r.error] || L("Das hat nicht geklappt.", "That did not work."), { n: c.name }), "error");
    }
    ig.openSave(r.save);
    setTimeout(() => (el.classList.add("out"), setTimeout(() => el.remove(), 420)), 900);
  }
};
