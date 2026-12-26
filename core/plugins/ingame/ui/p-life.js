"use strict";

/**
 * Pages about life beside the game: wealth, home, investments, betting, luxury (lifestyle) and the social hub with
 * YouTube, Twitch, Y and the rankings (creator-hub). Blocks with ig.more come from ui/p-career.js.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.more) return;
  const { h, L, t, safe, text } = ig;
  const { go, btns, name, who, asset, chip, chev, dial, dialKey, spark, ask } = ig.more;

  // ------------------------------------------------------------------ lifestyle

  const X = () => RLC.lifestyle;
  const pic = (file) => asset(`lifestyle/${file}.png`);
  const img = (src, cls) => (src ? h("img", { src, alt: "", class: cls }) : null);
  const thumb = (file) => img(pic(file));
  /** the picture of a thing, big, at the top of its panel */
  const hero = (file) => h("div", { class: ["pl-hero", file.startsWith("car") && "far"] }, img(pic(file)));
  const updown = (n) => (n > 0 ? "good" : n < 0 ? "bad" : "");
  const pips = (n, max) => h("span", { class: "pl-pips" }, Array.from({ length: max }, (_, i) => h("i", { class: i < n ? "on" : "" })));
  /** one of the plugin's own steps (it asks first and does not wait for its end) */
  const did = (page, fn) => async () => {
    await fn();
    for (let i = 0; i < 100 && X().busy(); i++) await new Promise((ok) => setTimeout(ok, 50));
    page.load();
  };
  const life = (id, def) =>
    ig.own("lifestyle." + id, {
      place: "money",
      mid: true,
      when: () => !!ig.career() && !!RLC.lifestyle && RLC.lifestyle.shown(),
      load: async () => {
        const v = await X().view();
        return v && v.worth ? v : null;
      },
      ...def,
    });

  life("overview", {
    title: L("Vermögen", "Wealth"),
    sub: () => L("Was du besitzt", "What you own"),
    view(v, part, page) {
      const { money, signedMoney, day, logText } = X();
      const w = v.worth;
      const total = Math.max(1, w.cash + w.home + w.invest + w.lux);
      const line = (e, i) => ig.row({ i, cls: "cr-slim", title: logText(e), sub: day(e.d), side: h("b", { class: e.a > 0 ? "g-up" : "" }, signedMoney(e.a)) });
      if (page.sub === "log") return { title: L("Bewegungen", "Transactions"), left: { nodes: ig.scroll("lf/log", h("div", { class: "g-cards g-rows" }, v.log.map(line))) } };
      const part_ = (icon, title, value, to, i) => ig.row({ key: "lf/" + icon, i, first: i === (v.log.length ? 0 : 1), art: ctx.icon(icon, 32), title, sub: h("i", { class: "g-track pl-share", style: { "--p": Math.round((Math.max(0, value) / total) * 100) } }, h("i")), side: [h("b", null, money(value)), to ? chev() : null], run: to ? () => ig.openPage(to) : v.log.length ? () => page.open("log") : null, cls: "cr-tall" });
      const pot = v.bets.open.reduce((a, b) => a + Math.round(b.stake * b.odds), 0);
      const next = [v.next.salary ? [t(L("Lohn am {date}", "Salary on {date}"), { date: day(v.next.salary.date) }), "+" + money(v.next.salary.amount), "good"] : null, v.next.week.amount ? [t(L("Wochenbilanz am {date}", "Weekly balance on {date}"), { date: day(v.next.week.date) }), signedMoney(v.next.week.amount), updown(v.next.week.amount)] : null, pot ? [L("Möglich aus offenen Wetten", "Possible from open bets"), money(pot)] : null].filter(Boolean);
      return {
        left: { nodes: [ig.panel(null, h("div", { class: "pl-worth" }, h("b", null, money(w.total)), h("span", { class: v.change > 0 ? "g-up" : v.change < 0 ? "g-down" : "" }, t(L("{n} diese Woche", "{n} this week"), { n: signedMoney(v.change) }))), spark(v.net.map((s) => s.v), { height: 104 })), h("div", { class: "g-cards g-rows cr-top" }, part_("coin", L("Bargeld", "Cash"), w.cash, null, 0), part_("home", L("Zuhause", "Home"), w.home, "lifestyle.home", 1), part_("chart", L("Anlagen", "Investments"), w.invest, "lifestyle.invest", 2), part_("star", L("Luxus", "Luxury"), w.lux, "lifestyle.lux", 3))] },
        right: {
          nodes: [
            ig.panel(L("Als Nächstes", "Coming up"), next.length ? ig.kv(next) : ig.line(L("Keine Zahlungen geplant.", "No payments planned."), "dim")),
            ig.panel(L("Bewegungen", "Transactions"), v.log.length ? v.log.slice(0, 5).map(line) : ig.line(L("Noch nichts gekauft oder verkauft.", "Nothing bought or sold yet."), "dim")),
            v.log.length > 5 ? btns(ig.btn2("lf/all", "calendar", L("Alle Bewegungen", "All transactions"), () => page.open("log"))) : null,
          ],
        },
      };
    },
  });

  life("home", {
    sub: (v) => {
      const { HOMES, pts } = X();
      if (!v.home) return L("Noch kein eigenes Zuhause", "No home of your own yet");
      const f = v.home.lift;
      const now = [f.mind >= 0.05 && t(L("Kopf +{n}", "Head +{n}"), { n: pts(f.mind) }), f.fitness >= 0.05 && t(L("Körper +{n}", "Body +{n}"), { n: pts(f.fitness) }), f.fatigue >= 0.05 && t(L("Belastung −{n}", "Load −{n}"), { n: pts(f.fatigue) })].filter(Boolean);
      return now.length ? t(L("Hilft dir gerade: {list}", "Helping you now: {list}"), { list: now.join(", ") }) : text(HOMES[v.home.id].name);
    },
    view(v, part, page) {
      const { HOMES, ROOMS, money, day, roomLine, askTake, askLeave, askRoom } = X();
      const home = v.home;
      if (!home || page.sub === "move") {
        const list = v.homes.filter((x) => !home || x.id !== home.id);
        const ld = ig.listDetail({
          id: "lf/homes",
          card: true,
          items: list,
          key: (x) => x.id,
          row: (x) => ({ art: thumb("home-" + x.id), title: HOMES[x.id].name, lines: [t(L("Miete {n} pro Woche", "Rent {n} a week"), { n: money(x.rent) }), t(L("{n} Räume, bis Stufe {max}", "{n} rooms, up to level {max}"), { n: x.rooms.length, max: x.max })], cls: "pl-card" }),
          detail: (x) => {
            const share = Math.min(1, v.worth.cash / Math.max(1, x.price));
            return [ig.panel(null, hero("home-" + x.id), name(HOMES[x.id].name), ig.line(HOMES[x.id].text, "dim"), ig.kv([[L("Kaufpreis", "Price"), money(x.price)], [L("Miete pro Woche", "Rent a week"), money(x.rent)], [L("Unterhalt pro Woche", "Upkeep a week"), money(x.upkeep)]]), x.canBuy ? null : ig.meter(L("Vom Kaufpreis auf dem Konto", "Of the price in the bank"), share, Math.floor(share * 100) + " %")), btns(ig.btn2(`lf/rent/${x.id}`, "calendar", L("Mieten", "Rent"), did(page, () => askTake(v, x, "rent"))), ig.btn2(`lf/buy/${x.id}`, "check", L("Kaufen", "Buy"), did(page, () => askTake(v, x, "own"))))];
          },
          run: (x) => did(page, () => askTake(v, x, x.canBuy ? "own" : "rent"))(),
        });
        return { title: home ? L("Umziehen", "Move") : null, left: { nodes: ld.list }, right: { nodes: ld.detail } };
      }
      const own = home.mode === "own";
      const here = v.homes.find((x) => x.id === home.id);
      const ld = ig.listDetail({
        id: "lf/home",
        items: ["home", ...Object.keys(ROOMS)],
        key: (k) => k,
        row: (k) => {
          if (k === "home") return { art: thumb("home-" + home.id), title: HOMES[home.id].name, sub: own ? L("Eigentum", "Owned") : t(L("Miete, {n} pro Woche", "Rented, {n} a week"), { n: money(home.rent) }), side: home.missed ? chip(L("Nicht bezahlt", "Unpaid"), "bad") : null, cls: "pl-room" };
          const r = home.rooms.find((x) => x.key === k);
          return { art: thumb("room-" + k), title: ROOMS[k].name, sub: !r ? L("Hier kein Platz", "No room for it here") : !r.level ? L("Noch leer", "Still empty") : t(L("Stufe {n}", "Level {n}"), { n: r.level }), side: r ? pips(r.level, r.max) : null, cls: "pl-room" + (r ? "" : " cr-off") };
        },
        detail: (k) => {
          if (k === "home")
            return [
              ig.panel(null, hero("home-" + home.id), name(HOMES[home.id].name), ig.kv([own ? [L("Marktwert", "Market value"), money(home.value)] : [L("Miete pro Woche", "Rent a week"), money(home.rent)], [L("Unterhalt pro Woche", "Upkeep a week"), money(home.upkeep)], [L("Seit", "Since"), day(home.since)], [own ? L("Verkauf bringt", "A sale brings") : L("Möbel bringen", "Furniture brings"), money(home.leave)]]), home.missed ? h("div", { class: "g-box cr-warn" }, t(L("{n} Woche(n) nicht bezahlt. Nach vier Wochen ist das Zuhause weg.", "{n} week(s) unpaid. After four weeks the home is gone."), { n: home.missed })) : null),
              own ? null : go("lf/own", "check", L("Kaufen", "Buy"), did(page, () => askTake(v, here, "own")), { sub: money(here.price) }),
              btns(ig.btn2("lf/move", "home", L("Umziehen", "Move"), () => page.open("move")), ig.btn2("lf/leave", "exit", own ? L("Verkaufen", "Sell") : L("Ausziehen", "Move out"), did(page, () => askLeave(home)))),
            ];
          const r = home.rooms.find((x) => x.key === k);
          const where = v.homes.filter((x) => x.rooms.includes(k)).map((x) => t(HOMES[x.id].name));
          return [
            ig.panel(null, hero("room-" + k), h("div", { class: "pl-top" }, name(ROOMS[k].name), r ? pips(r.level, r.max) : null), ig.line(r ? roomLine(k, r.level, v.roomFx) : t(L("Gibt es in: {list}.", "Available in: {list}."), { list: where.join(", ") }))),
            !r ? null : r.cost == null ? ig.inset(t(L("Voll ausgebaut", "Fully upgraded"))) : go("lf/room/" + k, "check", r.level ? L("Ausbauen", "Upgrade") : L("Einrichten", "Furnish"), did(page, () => askRoom(v, k, r)), { sub: money(r.cost) }),
          ];
        },
        run: (k) => {
          if (k === "home") return aim(own ? "lf/move" : "lf/own");
          const r = home.rooms.find((x) => x.key === k);
          if (r && r.cost != null) did(page, () => askRoom(v, k, r))();
        },
      });
      return { left: { nodes: [ld.list, ig.line(L("Dein Zuhause hilft, wenn Kopf, Körper oder Belastung nicht gut sind.", "Your home helps when head, body or load are not good."), "dim pl-foot")] }, right: { nodes: ld.detail } };
    },
  });

  life("invest", {
    sub: (v) => {
      const held = v.products.filter((p) => p.held);
      if (!held.length) return L("Noch nichts angelegt", "Nothing invested yet");
      const e = v.products.find((p) => p.key === "estate" && p.held);
      return [t(L("Angelegt: {money}", "Invested: {money}"), { money: X().money(held.reduce((a, p) => a + p.held.value, 0)) }), X().signedMoney(held.reduce((a, p) => a + p.held.gain, 0)), e ? t(L("Mieten: {money} pro Woche", "Rent: {money} a week"), { money: X().money(e.held.units * e.rent) }) : ""].filter(Boolean).join("  ·  ");
    },
    view(v, part, page) {
      const { PRODUCTS, money, signedMoney, pct, askBuy, askSell } = X();
      const ld = ig.listDetail({
        id: "lf/inv",
        card: true,
        items: v.products,
        key: (p) => p.key,
        row: (p) => ({ art: thumb("invest-" + p.key), title: PRODUCTS[p.key].name, lines: p.held ? [money(p.held.value), h("span", { class: p.held.gain >= 0 ? "g-up" : "g-down" }, signedMoney(p.held.gain))] : [L("Nichts angelegt", "Nothing invested")], side: [h("b", { class: p.week > 0 ? "g-up" : p.week < 0 ? "g-down" : "" }, pct(p.week)), h("small", null, t(L("Diese Woche", "This week")))], cls: "pl-card" }),
        detail: (p) => {
          const flat = p.key === "estate";
          return [
            ig.panel(
              null,
              h("div", { class: "pl-top" }, name(PRODUCTS[p.key].name), h("span", { class: "pl-risk" }, t(L("Risiko", "Risk")), pips(p.risk, 3))),
              ig.line(PRODUCTS[p.key].text, "dim"),
              spark(p.hist, { height: 130, warm: (p.year || 0) < 0 }) || ig.line(L("Der Verlauf füllt sich Woche für Woche.", "The history fills up week by week."), "dim"),
              ig.kv([[L("Seit Beginn", "Since the start"), pct(p.year), updown(p.year)], flat ? [L("Eine Wohnung", "One flat"), money(p.unit)] : p.fee ? [L("Kaufgebühr", "Buying fee"), pct(p.fee).replace("+", "")] : null, flat ? [L("Miete pro Wohnung und Woche", "Rent per flat a week"), money(p.rent)] : null, p.held ? [flat ? t(L("Dir gehören {n}", "You own {n}"), { n: p.held.units }) : L("Dein Anteil", "Your holding"), `${money(p.held.value)}  ·  ${signedMoney(p.held.gain)}`, updown(p.held.gain)] : null])
            ),
            go("lf/inv/buy/" + p.key, "check", flat ? L("Wohnung kaufen", "Buy a flat") : L("Kaufen", "Buy"), did(page, () => askBuy(v, p)), { sub: flat ? money(p.unitBuy) : null }),
            p.held ? btns(ig.btn2("lf/inv/sell/" + p.key, "coin", flat ? L("Wohnung verkaufen", "Sell a flat") : L("Verkaufen", "Sell"), did(page, () => askSell(p)))) : null,
          ];
        },
        run: (p) => did(page, () => askBuy(v, p))(),
      });
      return { left: { nodes: [ld.list, v.settings.events ? null : ig.line(L("Kurssprünge und Crashs sind in den Einstellungen ausgeschaltet.", "Price jumps and crashes are switched off in the settings."), "dim pl-foot")] }, right: { nodes: ld.detail } };
    },
  });

  const BET = { open: ["", L("Offen", "Open")], won: ["good", L("Gewonnen", "Won")], lost: ["bad", L("Verloren", "Lost")], void: ["", L("Erstattet", "Refunded")] };
  life("bets", {
    sub: () => L("Unterhaltung, kein Einkommen", "Entertainment, not income"),
    view(v, part, page) {
      const { ERRORS, money, signedMoney, day, oddsText, askBet, askPause } = X();
      const b = v.bets;
      if (!b.on) return { left: { nodes: ig.empty("target", ERRORS.off) } };
      const net = b.season.won - b.season.staked;
      const limit = ig.panel(null, ig.meter(L("Wochenlimit", "Weekly limit"), b.limit ? b.used / b.limit : 0, `${money(b.used)} / ${money(b.limit)}`, b.used >= b.limit * 0.8), b.paused ? ig.line(t(L("Wettpause bis {date}", "Betting break until {date}"), { date: day(b.paused) })) : b.streak <= -3 ? ig.line(t(L("{n} Wetten in Folge verloren. Eine Pause tut gut.", "{n} bets lost in a row. A break does you good."), { n: -b.streak })) : null);
      const break_ = b.paused ? null : [7, 30].map((n) => ig.btn2("lf/pause" + n, "pause", t(L("{n} Tage Pause", "{n} days' break"), { n }), did(page, () => askPause(n))));
      const season = ig.panel(L("Diese Saison", "This season"), ig.kv([[L("Eingesetzt", "Staked"), money(b.season.staked)], [L("Ausbezahlt", "Paid out"), money(b.season.won)], [L("Bilanz", "Balance"), signedMoney(net), updown(net)]]));
      const betRow = (x, i) => {
        const [tone, word] = BET[x.status] || BET.open;
        const r = x.status === "won" ? "+" + money(x.payout) : x.status === "lost" ? "−" + money(x.stake) : x.status === "void" ? money(x.stake) : t(L("bis {money}", "up to {money}"), { money: money(Math.round(x.stake * x.odds)) });
        return { i, cls: "cr-slim", title: x.pick === "home" ? x.hn : x.an, sub: `${x.hn} – ${x.an}${x.score ? "  " + x.score : ""}  ·  ${money(x.stake)} @ ${oddsText(x.odds)}`, side: [h("b", { class: tone === "good" ? "g-up" : "" }, r), chip(word, tone)] };
      };
      if (page.sub === "care") return { title: L("Limit und Pause", "Limit and break"), left: { nodes: [limit, season, btns(break_)] } };
      const items = [...b.fixtures.map((f) => ({ f, id: "f" + f.id })), ...(b.open.length ? [{ head: L("Deine offenen Wetten", "Your open bets") }, ...b.open.map((x, i) => ({ x, id: "o" + i }))] : []), ...(b.done.length ? [{ head: L("Vorbei", "Settled") }, ...b.done.map((x, i) => ({ x, id: "d" + i }))] : [])];
      const foot = [limit, btns(ig.btn2("lf/care", "pause", L("Limit und Pause", "Limit and break"), () => page.open("care")))];
      if (!items.length) return { left: { nodes: ig.empty("target", L("Gerade keine Serie", "No series right now"), L("Neue kommen, sobald die nächsten Runden ausgelost sind.", "New ones come once the next rounds are drawn.")) }, right: { nodes: [season, foot] } };
      const ld = ig.listDetail({
        id: "lf/bets",
        items,
        key: (x) => x.id || "h",
        head: (x) => x.head,
        row: (x) => (x.x ? betRow(x.x) : { title: `${x.f.home.name} – ${x.f.away.name}`, sub: [x.f.ev, `Bo${x.f.bestOf}`, day(x.f.date)].filter(Boolean).join("  ·  "), side: x.f.own ? chip(L("Dein Team", "Your team")) : x.f.mine ? chip(money(x.f.mine.stake), "hot") : null }),
        detail: (x) => {
          if (x.x) {
            const r = betRow(x.x);
            return ig.panel(null, name(r.title), ig.line(`${x.x.hn} – ${x.x.an}${x.x.score ? "  " + x.x.score : ""}`, "dim"), ig.kv([[L("Einsatz", "Stake"), money(x.x.stake)], [L("Quote", "Odds"), oddsText(x.x.odds)], [L("Stand", "Status"), r.side]]));
          }
          const f = x.f;
          if (f.own) return ig.panel(null, name(L("Dein Team", "Your team")), ig.line(ERRORS["own-team"]));
          return [
            ig.panel(L("Wer gewinnt?", "Who wins?"), h("div", { class: "cr-odds pl-odds" }, ["home", "away"].map((s) => h("button", { class: ["cr-odd", f.mine && f.mine.pick === s && "on"], "data-focus-key": `lf/bet/${f.id}/${s}`, onclick: did(page, () => askBet(v, f, s)) }, h("span", null, f[s].name), h("b", null, oddsText(f.odds[s]))))), f.mine ? ig.line(t(L("Dein Tipp: {money} zu {odds}", "Your bet: {money} at {odds}"), { money: money(f.mine.stake), odds: oddsText(f.mine.odds) })) : null),
          ];
        },
        run: (x) => {
          const el = x.f && document.querySelector(`[data-focus-key="lf/bet/${x.f.id}/home"]`);
          if (el) ctx.focus.mark(el, true);
        },
      });
      return { left: { nodes: ig.scroll("lf/bets", ld.list) }, right: { nodes: [ld.detail, h("div", { class: "cr-gap" }, foot)] } };
    },
  });

  life("lux", {
    title: L("Luxus", "Luxury"),
    parts: () => [
      { id: "car", title: L("Auto", "Car") },
      { id: "watch", title: L("Uhr", "Watch") },
      { id: "trips", title: L("Reisen", "Trips") },
      { id: "pr", title: L("PR", "PR") },
      { id: "gifts", title: L("Spenden", "Donations") },
    ],
    view(v, part, page) {
      const { CARS, WATCHES, TRIPS, money, askThing, askSellThing, askTrip, askGift } = X();
      const x = v.lux;
      if (part === "gifts")
        return {
          left: { nodes: h("div", { class: "g-cards g-rows" }, x.donations.map((d, i) => ig.row({ key: "lf/gift/" + d.index, i, first: !i, art: ctx.icon("coin", 32), title: money(d.amount), side: chev(), cls: "cr-tall", run: did(page, () => askGift(d)) }))) },
          right: { nodes: ig.panel(null, hero("donation"), name(L("Für den Nachwuchs", "For young players")), ig.line(L("Hilft Schulen und Vereinen beim Einstieg ins Esports. Die Fans mögen das; die Wirkung zählt einmal in 30 Tagen.", "Helps schools and clubs get into esports. The fans like it; the effect counts once in 30 days.")), ig.kv([[L("Bisher gespendet", "Donated so far"), money(x.donated)], x.giftLeft ? [L("Nächste Wirkung in", "Next effect in"), t(L("{n} Tag(en)", "{n} day(s)"), { n: x.giftLeft })] : null])) },
        };
      if (part === "pr" && x.pr) {
        const { PRS, askPr } = X();
        const c = x.pr;
        const n = (/** @type {number} */ v) => v.toLocaleString(ctx.i18n.locale());
        const ld = ig.listDetail({
          id: "lf/pr",
          card: true,
          items: c.list,
          key: (p) => p.id,
          row: (p) => ({ art: ctx.icon(p.id === "local" ? "news" : p.id === "media" ? "users" : "star", 78), title: PRS[p.id].name, lines: [t(PRS[p.id].text), c.on && c.on.id === p.id ? t(L("Läuft noch {n} Tage", "{n} days to go"), { n: c.on.left }) : t(L("{n} Tage", "{n} days"), { n: p.days })], side: h("b", { class: "cr-money" }, money(p.price)), cls: "pl-card" }),
          detail: (p) => ig.panel(null, name(PRS[p.id].name), ig.line(PRS[p.id].text), ig.kv([[L("Dauer", "Length"), t(L("{n} Tage", "{n} days"), { n: p.days })], [L("Neue Follower", "New followers"), t(L("etwa {n}", "about {n}"), { n: n(p.gain) }), "good"], c.on ? [L("Läuft gerade", "On right now"), t(L("{a} Follower bisher", "{a} followers so far"), { a: n(c.on.got) })] : c.rest ? [L("Wieder möglich", "Possible again"), t(L("in {n} Tag(en)", "in {n} day(s)"), { n: c.rest })] : null]), ig.line(L("Mehr Follower bringen bessere Sponsoren und Angebote.", "More followers bring better sponsors and offers."), "dim")),
          run: (p) => did(page, () => askPr(p, c))(),
        });
        return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
      }
      if (part === "trips") {
        const wait = (tr) => (tr.left > 0 ? t(L("Wieder in {n} Tag(en)", "Again in {n} day(s)"), { n: tr.left }) : tr.match ? t(L("Dein Team spielt in diesen Tagen", "Your team plays in those days")) : "");
        const ld = ig.listDetail({
          id: "lf/trips",
          card: true,
          items: x.trips,
          key: (tr) => tr.id,
          row: (tr) => ({ art: thumb("trip-" + tr.id), title: TRIPS[tr.id].name, lines: [t(L("{n} Tage", "{n} days"), { n: tr.days }), wait(tr)], side: h("b", { class: "cr-money" }, money(tr.price)), cls: "pl-card" }),
          detail: (tr) => [ig.panel(null, hero("trip-" + tr.id), name(TRIPS[tr.id].name), ig.kv([[L("Dauer", "Length"), t(L("{n} Tage", "{n} days"), { n: tr.days })], [L("Belastung", "Load"), "−" + -tr.fatigue, "good"], tr.mind ? [L("Kopf", "Head"), t(L("bis +{n}", "up to +{n}"), { n: tr.mind }), "good"] : null, tr.fitness ? [L("Körper", "Body"), t(L("bis +{n}", "up to +{n}"), { n: tr.fitness }), "good"] : null])), go("lf/trip/" + tr.id, "check", L("Buchen", "Book"), did(page, () => askTrip(tr)), { off: !!wait(tr), sub: wait(tr) || money(tr.price) })],
          run: (tr) => did(page, () => askTrip(tr))(),
        });
        return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
      }
      const [list, words, mine] = part === "watch" ? [x.watches, WATCHES, x.watch] : [x.cars, CARS, x.car];
      const ld = ig.listDetail({
        id: "lf/" + part,
        card: true,
        items: list,
        key: (it) => it.id,
        row: (it) => ({ art: thumb(`${part}-${it.id}`), title: words[it.id].name, lines: [words[it.id].text], side: it.id === mine ? ig.tag(L("Deins", "Yours")) : h("b", { class: "cr-money" }, money(it.price)), cls: "pl-card" }),
        detail: (it) => [
          ig.panel(null, hero(`${part}-${it.id}`), name(words[it.id].name), ig.kv([[L("Preis", "Price"), money(it.price)], [L("Wiederverkauf", "Resale"), money(it.resale)], it.upkeep && v.settings.upkeep ? [L("Versicherung pro Woche", "Insurance a week"), money(it.upkeep)] : null]), it.id === mine || x.had.includes(it.id) ? null : ig.line(L("Beim ersten Kauf bemerken es die Fans, und es hebt dich etwas, wenn dein Kopf unten ist.", "On the first purchase the fans notice, and it lifts you a little if your head is down."), "dim")),
          it.id === mine ? btns(ig.btn2("lf/sell/" + part, "coin", t(L("Verkaufen: {money}", "Sell: {money}"), { money: money(it.resale) }), did(page, () => askSellThing(part, it, words)))) : go(`lf/get/${part}/${it.id}`, "check", L("Kaufen", "Buy"), did(page, () => askThing(v, part, it, words, list)), { off: v.worth.cash < it.price, sub: v.worth.cash < it.price ? t(L("Zu wenig Geld ({n})", "Not enough money ({n})"), { n: money(it.price) }) : money(it.price) }),
        ],
        run: (it) => it.id !== mine && did(page, () => askThing(v, part, it, words, list))(),
      });
      return { left: { nodes: ld.list }, right: { nodes: ld.detail } };
    },
  });

  // ------------------------------------------------------------------ social hub (creator-hub)

  const Y = () => RLC.creatorHub;
  const oops = (r) => ctx.ui.toast((r && r.error) || t(L("Das hat nicht geklappt.", "That did not work.")), "error");
  const say = (name_, data) => Y().invoke(name_, data).catch((e) => ({ ok: false, error: e.message }));
  let form = null; // the video being set up
  let peek = null; // its title: { id, title }
  let people = null; // who can be asked for a collab
  let video = null; // the open video with its comments
  let stream = null; // the running stream: { live, lines, since, raid, ended }
  let title = ""; // of the stream about to start
  let rank = { kind: "players", by: "total" };
  let reply = null; // the comment whose answers are shown
  const PLATFORM = { total: L("Gesamt", "Total"), y: "Y", youtube: "YouTube", twitch: "Twitch" };
  const KINDS = { players: L("Spieler", "Players"), clubs: L("Clubs", "Clubs"), creators: L("Creator", "Creators") };
  const turn = (obj, at, n) => {
    const k = Object.keys(obj);
    return k[(k.indexOf(at) + n + k.length) % k.length];
  };
  const views = (n) => t(L("{n} Aufrufe", "{n} views"), { n: Y().compact(n) });
  /** a text typed by the player @returns {Promise<string|null>} */
  const typeText = (head, value, hint) =>
    new Promise((done) => {
      const input = h("input", { class: "ig-in", type: "text", maxlength: "80", value, placeholder: text(hint) });
      let out = null;
      const o = ctx.ui.overlay({ title: head, render: (el) => el.append(h("div", { class: "ig-lay-in" }, input)), buttons: [{ label: L("Übernehmen", "Apply"), kind: "primary", onClick: () => void (out = input.value) }, { label: L("Abbrechen", "Cancel") }], onClose: () => done(out == null ? null : out.trim()) });
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        out = input.value;
        o.close();
      });
      setTimeout(() => (input.focus(), input.select()), 60);
    });

  // the font of the video pictures; the social hub's own styles do not reach this page (see css/p-life.css)
  const font = asset("fonts/Montserrat-ExtraBold.ttf");
  if (font) safe(() => document.fonts.add(new FontFace("Socials Montserrat", `url("${font}")`, { weight: "800" })), 0);

  // ---- YouTube

  /** move the selection to a button @param {string} key */
  const aim = (key) => requestAnimationFrame(() => {
    const el = document.querySelector(`[data-focus-key="${key}"]`);
    if (el) ctx.focus.mark(el, true);
  });
  const videoStats = (x) => {
    const { compact, clock, percent, dollars } = Y();
    const all = (x.likes || 0) + (x.dislikes || 0);
    return ig.kv([[L("Likes", "Likes"), compact(x.likes) + (all ? `  ·  ${percent(x.likes / all, 0)}` : "")], [L("Kommentare", "Comments"), compact(x.comments)], [L("Neue Abos", "New subs"), "+" + compact(x.subs), "good"], x.avd != null ? [L("Ø Wiedergabe", "Average view"), clock(x.avd)] : null, x.ctr != null ? [L("Klickrate", "Click rate"), percent(x.ctr)] : null, x.earned != null ? [L("Einnahmen", "Revenue"), dollars(x.earned)] : null]);
  };
  const openVideo = async (page, id) => {
    const r = await say("yt.video", { id });
    if (!r || !r.ok) return oops(r);
    video = r;
    reply = null;
    page.open("video");
  };
  function youtube(v, page) {
    const { compact, dollars, ago } = Y();
    const yt = v.youtube;
    const bar = { say: [h("strong", null, compact(yt.subs) + " " + t(L("Abos", "subs"))), yt.unpaid ? t(L("+{n} diesen Monat", "+{n} this month"), { n: dollars(yt.unpaid) }) : t(L("{n} verdient", "{n} earned"), { n: dollars(yt.earned) })], cta: { key: "yt/new", icon: "play", title: L("Video machen", "Make a video"), first: !yt.list.length, run: () => page.open("upload") }, more: [ig.btn2("yt/stats", "chart", L("Zahlen", "Numbers"), () => page.open("stats"))] };
    if (!yt.list.length) return { left: { nodes: ig.empty("play", L("Noch keine Videos", "No videos yet"), L("Deine letzten Games, ein Tutorial oder ein eigenes Thema: Mach dein erstes.", "Your latest games, a tutorial or a topic of your own: make your first one.")) }, bar };
    const ld = ig.listDetail({
      id: "yt",
      items: yt.list,
      key: (x) => String(x.id),
      row: (x) => ({ art: Y().thumb(v, x), title: x.title, sub: `${views(x.views)}  ·  ${ago(x.date)}`, side: x.trending ? chip(L("Trends", "Trending"), "hot") : x.fresh ? chip(L("Neu", "New")) : null, cls: "pl-vid" }),
      detail: (x) => [ig.panel(null, h("div", { class: "pl-shot" }, Y().thumb(v, x, true)), name(x.title), ig.line([views(x.views), ago(x.date), x.collab ? t(L("mit {name}", "with {name}"), { name: x.collab.name }) : ""].filter(Boolean).join("  ·  "), "dim")), btns(ig.btn2("yt/open/" + x.id, "chat", L("Zahlen und Kommentare", "Numbers and comments"), () => openVideo(page, x.id)))],
      run: (x) => openVideo(page, x.id),
    });
    return { left: { nodes: ig.scroll("yt", ld.list) }, right: { nodes: ld.detail }, bar };
  }
  function videoPage(v, page) {
    const x = video.video;
    const act = (c, what, answer) => async () => {
      const r = await say("yt.comment", { id: x.id, comment: c.id, act: what, answer });
      if (!r || !r.ok) return oops(r);
      video.comments = r.comments;
      reply = null;
      if (r.fans) ctx.ui.toast(t(r.fans > 0 ? L("Deine Fans mögen das.", "Your fans like that.") : L("Nicht alle Fans finden das gut.", "Not every fan likes that.")));
      page.draw();
    };
    const ld = ig.listDetail({
      id: "yt/c",
      items: video.comments,
      key: (c) => String(c.id),
      row: (c) => ({ title: "@" + c.name, sub: c.text, side: [c.pinned ? chip(L("Oben", "Pinned")) : null, c.hearted ? h("i", { class: "pl-heart" }) : null, h("span", { class: "g-dim" }, Y().compact(c.likes))], cls: "cr-say" }),
      detail: (c) => [
        ig.panel(null, name("@" + c.name), ig.line(c.text), c.reply ? ig.inset(h("b", null, "@" + v.me.handle + "  "), c.reply.text) : null),
        reply === c.id ? h("div", { class: "g-cards g-rows" }, (c.answers || []).map((a) => ig.row({ key: "yt/a/" + a.id, title: a.text, run: act(c, "reply", a.id), cls: "cr-slim pl-wrap" }))) : btns(c.hearted ? null : ig.btn2("yt/heart", "star", L("Herz geben", "Heart"), act(c, "heart")), c.pinned ? null : ig.btn2("yt/pin", "check", L("Anpinnen", "Pin"), act(c, "pin")), (c.answers || []).length ? ig.btn2("yt/reply", "chat", L("Antworten", "Reply"), () => ((reply = c.id), page.draw(), aim("yt/a/" + c.answers[0].id))) : null),
      ],
      onPick: (c) => reply !== c.id && (reply = null),
      run: () => {},
    });
    return {
      title: "Video",
      sub: x.title,
      left: { title: L("Kommentare", "Comments"), nodes: video.comments.length ? ig.scroll("yt/c", ld.list) : ig.empty("chat", L("Noch keine Kommentare", "No comments yet"), L("Gib dem Video einen Tag.", "Give the video a day.")) },
      right: { nodes: ig.scroll("yt/v", video.comments.length ? ld.detail : null, ig.panel(null, video.comments.length ? null : h("div", { class: "pl-shot" }, Y().thumb(v, x, true)), ig.line([views(x.views), Y().ago(x.date), x.duration, x.announced ? t(L("auf Y angekündigt", "announced on Y")) : "", x.collab ? t(L("mit {name}", "with {name}"), { name: x.collab.name }) : "", x.trending ? t(L("in den Trends", "trending")) : ""].filter(Boolean).join("  ·  "), "dim"), videoStats(x))) },
    };
  }
  function numbers(v, page) {
    const { compact, dollars, clock, percent } = Y();
    const yt = v.youtube;
    const a = yt.analytics;
    const has = a && a.rows && a.rows.length;
    const top = has ? Math.max(1, ...a.rows.map((r) => r.views)) : 1;
    return {
      title: L("Zahlen", "Numbers"),
      left: { title: L("Aufrufe pro Video", "Views per video"), nodes: has ? ig.scroll("yt/n", h("div", { class: "g-cards g-rows" }, a.rows.map((r, i) => ig.row({ key: "yt/n/" + r.id, i, first: !i, title: r.title, sub: h("i", { class: "g-track pl-share", style: { "--p": Math.max(2, Math.round((r.views / top) * 100)) } }, h("i")), side: compact(r.views), run: () => openVideo(page, r.id) })))) : ig.empty("chart", L("Noch keine Zahlen", "No numbers yet"), L("Sie kommen mit deinem ersten Video.", "They come with your first video.")) },
      right: { title: L("Dein Kanal", "Your channel"), nodes: [ig.panel(null, ig.big([{ label: L("Abonnenten", "Subscribers"), value: compact(yt.subs) }, { label: L("Aufrufe", "Views"), value: compact(yt.views) }, { label: L("Videos", "Videos"), value: compact(yt.videos) }])), ig.panel(null, ig.kv([[L("Verdient", "Earned"), dollars(yt.earned)], yt.unpaid ? [L("Diesen Monat", "This month"), "+" + dollars(yt.unpaid), "good"] : null, ...(has ? [[L("Ø Wiedergabedauer", "Average view duration"), clock(a.avd)], [L("Klickrate", "Click rate"), percent(a.ctr)], [L("Impressionen", "Impressions"), compact(a.impressions)], [L("Gewonnene Abos", "Subscribers gained"), "+" + compact(a.subs)], [L("Like-Anteil", "Like ratio"), percent(a.likeRatio, 0)], a.best ? [L("Bestes Video", "Best video"), h("span", { class: "pl-cut" }, a.best.title)] : null] : [])]))] },
    };
  }

  const CATS = { gameplay: L("Gameplay", "Gameplay"), tutorial: L("Tutorial", "Tutorial"), vlog: L("Vlog", "Vlog"), question: L("Talk", "Talk") };
  function upload(v, page) {
    const yt = v.youtube;
    const presets = (yt.presets || []).slice().sort((a, b) => (b.ok ? 1 : 0) - (a.ok ? 1 : 0));
    if (!form || !presets.some((p) => p.id === form.preset && p.ok)) {
      const first = presets.find((p) => p.ok && p.id !== "custom") || presets.find((p) => p.ok);
      form = { preset: first ? first.id : null, pick: null, title: "", cat: "gameplay", background: null, announce: true };
    }
    const ld = ig.listDetail({
      id: "up",
      items: presets,
      key: (p) => p.id,
      row: (p) => ({ art: ctx.icon(p.icon || "play", 32), title: p.name, sub: p.ok ? "" : p.need, cls: p.ok ? "" : "cr-off" }),
      detail: (p) => {
        // "Upload" speaks of the video one looks at, not of the last one that was possible
        form.need = p.ok ? "" : p.need || p.name;
        if (!p.ok) return ig.panel(null, name(p.name), ig.line(p.need, "dim"));
        const own = p.id === "custom";
        if (form.preset !== p.id) Object.assign(form, { preset: p.id, pick: null });
        const opts = p.options || [];
        if (opts.length && !opts.some((o) => String(o.id) === form.pick)) form.pick = String(opts[0].id);
        const id = p.id + "/" + form.pick;
        if (!own && (!peek || peek.id !== id)) {
          peek = { id, title: "" };
          say("yt.preview", { preset: p.id, pick: form.pick }).then((r) => peek.id === id && r && r.ok && ((peek.title = r.title), page.sub === "upload" && page.draw()));
        }
        const at = opts.findIndex((o) => String(o.id) === form.pick);
        const ground = form.background || form.cat;
        const shown = { cover: own ? yt.customCovers && yt.customCovers[ground] : p.cover, title: own ? form.title : peek.title, cat: own ? form.cat : p.cat };
        const set = (x) => (Object.assign(form, x), page.draw());
        return [
          h("div", { class: "g-panel g-glass pl-shot pl-small" }, Y().thumb(v, shown, true)),
          h(
            "div",
            { class: "g-cards g-rows" },
            opts.length ? dial({ key: "up/pick", label: p.pick === "mechanic" ? L("Technik", "Mechanic") : p.pick === "rival" ? L("Rivale", "Rival") : L("Spieler", "Player"), value: opts[at] ? opts[at].name : "–", step: (n) => set({ pick: String(opts[(at + n + opts.length) % opts.length].id) }) }) : null,
            own ? ig.row({ key: "up/name", title: form.title || t(L("Titel eingeben", "Type a title")), side: ctx.icon("edit", 22), run: async () => { const x = await typeText(L("Titel deines Videos", "Your video's title"), form.title); if (x != null) set({ title: x }); } }) : null,
            own ? dial({ key: "up/cat", label: L("Art", "Kind"), value: t(CATS[form.cat]), step: (n) => set({ cat: turn(CATS, form.cat, n), background: null }) }) : null,
            own && (form.cat === "vlog" || form.cat === "question") ? dial({ key: "up/bg", label: L("Hintergrund", "Background"), value: t(ground === "vlog" ? L("Arena", "Arena") : L("Naturfoto", "Real-life photo")), step: () => set({ background: ground === "vlog" ? "question" : "vlog" }) }) : null,
            yt.collab ? ig.row({ key: "up/uncollab", title: t(L("Mit {name}", "With {name}"), { name: yt.collab.name }), side: ctx.icon("close", 22), run: async () => { const r = await say("yt.uncollab", {}); if (r && r.ok === false) oops(r); peek = null; page.load(); } }) : ig.row({ key: "up/collab", title: L("Zusammen mit jemandem", "Together with someone"), side: chev(), run: async () => { people = null; page.open("collab"); people = await say("yt.collabs", {}); page.draw(); } }),
            dial({ key: "up/y", label: L("Auf Y ankündigen", "Announce on Y"), value: t(form.announce ? L("An", "On") : L("Aus", "Off")), step: () => set({ announce: !form.announce }) })
          ),
        ];
      },
      run: () => {
        const el = document.querySelector('[data-focus-key="up/pick"], [data-focus-key="up/name"], [data-focus-key="up/collab"], [data-focus-key="up/uncollab"]');
        if (el) ctx.focus.mark(el, true);
      },
    });
    const send = async () => {
      if (form.need) return ctx.ui.toast(form.need);
      const r = await say("yt.upload", { preset: form.preset, pick: form.pick, title: form.title, cat: form.cat, background: form.background, announce: form.announce });
      if (!r || !r.ok) return oops(r);
      form = peek = null;
      ctx.ui.toast(t(L("Video ist online: {t}", "Video is up: {t}"), { t: r.video.title }), "success");
      Y().reloadGame();
      await page.load();
      openVideo(page, r.video.id);
    };
    return { title: L("Video machen", "Make a video"), left: { nodes: ig.scroll("up", ld.list) }, right: { nodes: ig.scroll("up/d", ld.detail) }, bar: { say: yt.canUpload ? [h("strong", null, t(L("Ein Video pro Tag", "One video a day"))), t(L("Kostet etwas Energie", "Costs a little energy"))] : [h("strong", null, t(L("Heute schon eins online", "One went up today"))), t(L("Das nächste geht morgen", "The next one tomorrow"))], cta: { key: "up/send", icon: "play", title: L("Hochladen", "Upload"), off: !yt.canUpload || !form.preset, run: send } } };
  }
  function collab(v, page) {
    const { KIND_NAME, CHANCE, compact } = Y();
    const back = { title: L("Zusammen mit", "Together with") };
    if (!people) return { ...back, left: { nodes: ig.line(L("Lädt …", "Loading …"), "dim") } };
    const list = (people.ok && people.list) || [];
    if (!list.length) return { ...back, left: { nodes: ig.empty("users", L("Gerade niemand verfügbar", "Nobody available right now")) } };
    const askFor = async (x) => {
      if (x.accepted || x.wait) return;
      const r = await say("yt.ask", { key: x.key });
      if (!r || !r.ok) return oops(r);
      ctx.ui.toast(t(r.yes ? L("{name} ist dabei!", "{name} is in!") : L("{name} hat abgesagt.", "{name} said no."), { name: r.name }), r.yes ? "success" : undefined);
      if (r.yes) {
        await page.load();
        return page.open("upload");
      }
      people = await say("yt.collabs", {});
      page.draw();
    };
    const odds = (x) => (x.accepted ? chip(L("Zugesagt", "Said yes"), "good") : x.wait ? chip(t(L("Abgesagt, {n} T.", "Said no, {n} d"), { n: x.wait }), "bad") : chip(CHANCE[x.word], x.word === "likely" ? "good" : x.word === "maybe" ? "warn" : "bad"));
    const items = [["pro", L("Pros", "Pros")], ["creator", L("Creator", "Creators")]].flatMap(([k, w]) => {
      const l = list.filter((x) => x.kind === k);
      return l.length ? [{ head: w }, ...l] : [];
    });
    const ld = ig.listDetail({
      id: "co",
      items,
      key: (x) => x.key || "h",
      head: (x) => x.head,
      row: (x) => ({ title: x.name, sub: [x.mate ? t(L("Teamkollege", "Team-mate")) : x.team, t(L("{n} Abos", "{n} subs"), { n: compact(x.size) })].filter(Boolean).join("  ·  "), side: odds(x) }),
      detail: (x) => [ig.panel(null, who(null, x.name, KIND_NAME[x.kind], odds(x)), ig.kv([[L("Abonnenten", "Subscribers"), compact(x.size)], x.team ? [L("Team", "Team"), x.team] : null, x.relation ? [L("Beziehung", "Relation"), (x.relation > 0 ? "+" : "") + x.relation, updown(x.relation)] : null])), x.accepted || x.wait ? null : go("co/ask", "chat", L("Anfragen", "Ask"), () => askFor(x))],
      run: askFor,
    });
    return { ...back, left: { nodes: ig.scroll("co", ld.list) }, right: { nodes: ld.detail } };
  }

  // ---- Twitch

  const chatLine = (l) => (l.name ? h("p", null, h("b", { style: { color: Y().nameColor(l.name) } }, l.name), "  ", l.text) : h("p", { class: "sys" }, l.text));
  /** new lines and viewers, straight into the page: drawing it again would move the focus */
  async function tick(page) {
    if (!stream || stream.ended || stream.busy) return;
    stream.busy = true;
    const r = await say("tw.tick", { since: stream.since });
    if (!stream) return;
    stream.busy = false;
    if (!r || !r.ok) return;
    if (!r.live) {
      stream = null;
      return page.load();
    }
    stream.live = r.live;
    feed(r.live.chat);
    const box = document.querySelector(".pl-chat");
    if (!box) return;
    const low = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.replaceChildren(...stream.lines.map(chatLine));
    if (low) box.scrollTop = box.scrollHeight;
    const n = document.querySelector(".pl-live");
    if (n) n.replaceChildren(liveNumbers());
  }
  const feed = (lines) => {
    for (const l of lines || []) {
      if (l.id && l.id <= stream.since) continue;
      stream.lines.push(l);
      stream.since = Math.max(stream.since, l.id || 0);
    }
    stream.lines = stream.lines.slice(-120);
  };
  const liveNumbers = () => {
    const l = stream.live;
    const c = Y().compact;
    return ig.big([{ label: L("Zuschauer", "Viewers"), value: c(l.viewers), sub: t(L("Spitze {n}", "Peak {n}"), { n: c(Math.max(l.peak || 0, l.viewers || 0)) }) }, { label: L("Follower", "Followers"), value: "+" + c(l.follows) }, { label: L("Abos", "Subs"), value: "+" + c(l.subs) }]);
  };
  setInterval(() => {
    if (document.querySelector(".pl-chat") && stream && stream.page) tick(stream.page);
  }, 2500);

  function twitch(v, page) {
    const { compact, dollars, ago } = Y();
    const tw = v.twitch;
    if (stream && stream.ended) {
      const s = stream.ended;
      return { left: { title: L("Stream beendet", "Stream ended"), nodes: [ig.panel(null, name(s.title), ig.big([{ label: L("Spitze", "Peak"), value: compact(s.peak) }, { label: L("Schnitt", "Average"), value: compact(s.avg) }, { label: L("Einnahmen", "Revenue"), value: dollars(s.revenue) }]), ig.kv([[L("Spiele", "Games"), t(L("{n}, {w} gewonnen", "{n}, {w} won"), { n: s.games, w: s.wins })], [L("Neue Follower", "New followers"), "+" + compact(s.follows), "good"], [L("Neue Abos", "New subs"), "+" + compact(s.subs), "good"], s.raided ? [L("Raid zu", "Raided"), `${s.raided.name}  ·  ${compact(s.raided.viewers)}`] : null])), go("tw/done", "check", L("Weiter", "Continue"), () => ((stream = null), page.draw()))] } };
    }
    if (tw.live) {
      if (!stream) {
        stream = { live: tw.live, lines: [], since: 0, raid: "", ended: null, busy: false };
        feed(tw.live.chat);
      }
      stream.page = page;
      const raids = { "": L("Kein Raid", "No raid"), ...Object.fromEntries((tw.raidTargets || []).map((x) => [String(x.id), x.name])) };
      const end = async () => {
        if (!(await ask(L("Stream beenden?", "End the stream?"), "", L("Beenden", "End it")))) return;
        const target = (tw.raidTargets || []).find((x) => String(x.id) === stream.raid);
        const r = await say("tw.end", { raid: target ? target.id : null });
        if (!r || !r.ok) return oops(r);
        stream.ended = r.summary;
        page.load();
        page.draw();
      };
      const box = h("div", { class: "pl-chat" }, stream.lines.length ? stream.lines.map(chatLine) : h("p", { class: "sys" }, t(L("Der Chat füllt sich gleich.", "The chat fills up in a moment."))));
      requestAnimationFrame(() => (box.scrollTop = box.scrollHeight));
      return {
        left: { nodes: [ig.panel(null, h("div", { class: "pl-top" }, name(stream.live.title), h("em", { class: "pl-on" }, "LIVE")), h("div", { class: "pl-live" }, liveNumbers()), stream.live.games ? ig.line(t(L("{n} Spiele, {w} gewonnen", "{n} games, {w} won"), { n: stream.live.games, w: stream.live.wins }), "dim") : ig.line(L("Spiel los: Der Chat schaut zu.", "Go and play: the chat is watching."), "dim")), h("div", { class: "g-cards g-rows cr-top" }, tw.raidTargets && tw.raidTargets.length ? dial({ key: "tw/raid", label: L("Raid am Ende", "Raid at the end"), note: L("Er merkt es sich", "They will remember it"), value: t(raids[stream.raid] || raids[""]), step: (n) => ((stream.raid = turn(raids, stream.raid, n)), page.draw()) }) : null, spotRow(page)), go("tw/end", "exit", L("Stream beenden", "End stream"), end, { soft: true })] },
        right: { nodes: ig.panel(L("Chat", "Chat"), box) },
      };
    }
    stream = null;
    const start = async () => {
      const r = await say("tw.live", { title });
      if (!r || !r.ok) return oops(r);
      title = "";
      page.load();
    };
    const last = tw.last || [];
    return {
      left: { title: L("Letzte Streams", "Last streams"), nodes: last.length ? ig.scroll("tw", h("div", { class: "g-cards g-rows" }, last.map((x, i) => ig.row({ i, title: x.title, sub: [ago(x.date), t(L("{n} Spiele, {w} gewonnen", "{n} games, {w} won"), { n: x.games, w: x.wins }), x.raided ? t(L("Raid zu {n}", "raided {n}"), { n: x.raided.name }) : ""].filter(Boolean).join("  ·  "), side: [h("small", { class: "g-dim" }, t(L("Spitze {n}", "Peak {n}"), { n: compact(x.peak) })), h("b", { class: "g-up" }, "+" + compact(x.follows))] })))) : ig.empty("pulse", L("Noch keine Streams", "No streams yet"), L("Geh live, bevor du spielst: Der Chat schaut mit und reagiert auf jedes Tor.", "Go live before you play: the chat watches and reacts to every goal.")) },
      right: { title: L("Dein Kanal", "Your channel"), nodes: [ig.panel(null, ig.big([{ label: L("Follower", "Followers"), value: compact(tw.followers) }, { label: L("Abos", "Subs"), value: compact(tw.subs) }]), ig.kv([[L("Streams", "Streams"), compact(tw.streams)], [L("Verdient", "Earned"), dollars(tw.earned)], tw.unpaid ? [L("Diesen Monat", "This month"), "+" + dollars(tw.unpaid), "good"] : null])), h("div", { class: "g-cards g-rows cr-top" }, ig.row({ key: "tw/title", title: title || t(L("Titel des Streams", "Stream title")), sub: title ? "" : L("Leer: einer wird gewählt", "Empty: one is picked"), side: ctx.icon("edit", 22), run: async () => { const x = await typeText(L("Titel des Streams", "Stream title"), title); if (x != null) ((title = x), page.draw()); } }), spotRow(page))] },
      bar: { say: [h("strong", null, t(L("Der Chat schaut deine Spiele", "The chat watches your games"))), t(L("Kostet etwas Energie", "Costs a little energy"))], cta: { key: "tw/go", first: true, icon: "pulse", title: L("Live gehen", "Go live"), run: start } },
    };
  }

  /** where the chat stands while you play: dragged with the mouse, or moved with left and right */
  const spotRow = (page) => ig.row({ key: "tw/spot", art: ctx.icon("chat", 30), title: L("Chat in Rocket League verschieben", "Move the chat in Rocket League"), sub: Y().spot.NAME[Y().spot.now().position], side: chev(), run: () => page.open("spot") });
  function spotPage(page) {
    const S = Y().spot;
    const now = S.now();
    const move = (to) => (void S.move(to), page.draw());
    const next = (n) => S.POSITIONS[(S.POSITIONS.indexOf(now.position) + n + S.POSITIONS.length) % S.POSITIONS.length];
    const pct = (n) => (n > 0 ? "+" : "") + n + " %";
    const by = (key, label) => dial({ key: "sp/" + key, label, value: pct(now[key]), step: (n) => move({ [key]: Math.max(-S.MAX, Math.min(S.MAX, now[key] + n)) }) });
    return {
      title: L("Chat in Rocket League verschieben", "Move the chat in Rocket League"),
      left: {
        nodes: [
          h("div", { class: "g-cards g-rows" }, dial({ key: "sp/at", first: true, label: L("Stelle", "Position"), value: S.NAME[now.position], step: (n) => move({ position: next(n), x: 0, y: 0 }) }), by("x", L("Links / rechts", "Left / right")), by("y", L("Hoch / runter", "Up / down"))),
          now.x || now.y ? go("sp/reset", "close", L("Zurück an die Stelle", "Back to the position"), () => move({ x: 0, y: 0 }), { soft: true }) : null,
        ],
      },
      right: { nodes: ig.panel(L("So steht er im Spiel", "How it stands in the game"), S.screen(() => page.draw()), ig.line(L("Mit der Maus ziehen geht auch.", "You can drag it with the mouse too."), "dim")) },
    };
  }

  // ---- Y, the social media manager, the rankings

  function posts(v, page) {
    const { compact, ago, openY, newsCount, TIER_NAMES } = Y();
    const pr = v.pr;
    const n = safe(() => newsCount("y"), 0) || 0;
    const bar = { say: [h("strong", null, compact(v.me.reach.y) + " " + t(L("Follower", "followers"))), t(v.y.posts === 1 ? L("1 Beitrag", "1 post") : L("{n} Beiträge", "{n} posts"), { n: compact(v.y.posts) })], cta: { key: "y/new", first: !v.y.feed.length, icon: "edit", title: L("Beitrag schreiben", "Write a post"), run: () => openY(true) }, more: [ig.btn2("y/open", "news", n ? `${t(L("Y öffnen", "Open Y"))} (${n})` : L("Y öffnen", "Open Y"), () => openY(false))] };
    const helper = pr ? ig.row({ key: "y/pr", art: ctx.icon("briefcase", 32), title: pr.who ? pr.who.name : L("Social-Media-Manager", "Social media manager"), sub: pr.who ? t(L("Dein Social-Media-Manager, Stufe {n}", "Your social media manager, tier {n}"), { n: TIER_NAMES[pr.who.tier - 1] }) : L("Postet für dich, sobald etwas passiert", "Posts for you when something happens"), side: chev(), run: () => page.open("pr") }) : null;
    if (!v.y.feed.length) return { left: { nodes: ig.empty("chat", L("Noch keine Beiträge", "No posts yet")) }, right: helper ? { nodes: helper } : null, bar };
    const ld = ig.listDetail({
      id: "y",
      items: v.y.feed,
      key: (p) => String(p.id),
      row: (p) => ({ art: faceOf(p), title: p.name, sub: p.text, side: p.date === v.date ? null : ago(p.date), cls: p.mine ? "cr-new" : "" }),
      detail: (p) => ig.panel(null, who(faceOf(p), p.name, "@" + p.handle), ig.line(p.text, "pl-post"), ig.kv([[L("Gefällt", "Likes"), compact(p.likes)], [L("Geteilt", "Reposts"), compact(p.reposts)], [L("Antworten", "Replies"), compact(p.replies)], [L("Aufrufe", "Views"), compact(p.views)]])),
      run: () => openY(false),
    });
    return { left: { nodes: ig.scroll("y", ld.list) }, right: { nodes: [ld.detail, helper ? h("div", { class: "cr-top" }, helper) : null] }, bar };
  }
  const faceOf = (p) => Y().face(p.kind === "club" ? { kind: "club", name: p.name, logo: p.logo } : { kind: p.authorId != null && p.authorId >= 0 ? "player" : "fan", id: p.authorId, name: p.name, handle: p.handle }, "pl-face");
  function press(v, page) {
    const { TIER_NAMES, toStaff, staffOff, dollars, ago } = Y();
    const pr = v.pr;
    const tier = (n) => t(L("Stufe {n}", "Tier {n}"), { n: TIER_NAMES[n - 1] });
    const does = (e, all) => [all ? t(L("Postet Ergebnisse, Titel, MVPs und Meilensteine", "Posts results, titles, MVPs and milestones")) : null, t(L("Kanäle wachsen {n} % schneller", "Channels grow {n}% faster"), { n: Math.round(e.reach * 100) }), e.announce ? t(L("Kündigt Videos und Streams an", "Announces videos and streams")) : null, e.calm ? t(L("Beruhigt die Fans nach Niederlagen", "Calms the fans after defeats")) : null].filter(Boolean);
    const w = pr.who;
    const kinds = pr.kinds || [];
    const staff = pr.staff ? go("pr/staff", "briefcase", w ? L("Im Staff ansehen", "View in the staff") : L("Jemanden anstellen", "Hire someone"), () => toStaff(v), { soft: !!w }) : ig.inset(staffOff(v));
    return {
      title: L("Social-Media-Manager", "Social media manager"),
      left: w && kinds.length ? { title: L("Was gepostet wird", "What gets posted"), nodes: ig.scroll("pr", h("div", { class: "g-cards g-rows" }, kinds.map((k, i) => ig.row({ key: "pr/" + k.id, i, first: !i, title: k.name, sub: k.works ? "" : t(L("ab {n}", "from {n}"), { n: tier(k.tier).toLowerCase() }), side: h("em", { class: ["pl-sw", k.on && "on"] }), cls: "cr-slim" + (k.works ? "" : " cr-off"), run: async () => { await say("pr.prefs", { id: k.id, on: !k.on }); page.load(); } })))) } : { nodes: w ? staff : (pr.tiers || []).map((e, i) => ig.panel(tier(i + 1), does(e).map((x) => ig.line(x)))) },
      right: { nodes: w ? [ig.panel(null, who(ctx.icon("briefcase", 54), w.name, tier(w.tier)), does({ reach: w.reach, announce: w.tier >= 2, calm: w.tier >= 3 }, true).map((x) => ig.line(x)), ig.kv([w.wage ? [L("Lohn pro Woche", "Wage a week"), dollars(w.wage)] : null])), staff, pr.log.length ? ig.panel(L("Letzte Posts", "Last posts"), pr.log.slice(0, 4).map((x, i) => ig.row({ i, cls: "cr-slim", title: x.text, side: ago(x.date) }))) : null] : [ig.panel(null, name(L("Noch keiner im Staff", "Nobody on the staff yet")), ig.line(L("Postet auf Y und lässt YouTube und Twitch wachsen.", "Posts on Y and grows YouTube and Twitch."))), staff] },
    };
  }
  function ranking(v, page) {
    const { compact } = Y();
    const set = (v.ranking && v.ranking[rank.kind]) || { rows: [] };
    const num = (r) => compact(rank.by === "total" ? r.total : r.reach[rank.by]);
    const under = (r) => (r.kind === "player" ? r.team || t(L("Ohne Team", "Free agent")) : r.kind === "creator" ? "@" + (r.handle || "") : t(L("Club", "Club")));
    const all = set.mine && !set.rows.some((r) => r.me) ? [set.mine, ...set.rows] : set.rows;
    const change = (x) => (Object.assign(rank, x), page.load());
    const ld = ig.listDetail({ id: "rk", items: all, key: (r) => `${r.kind}${r.id == null ? r.name : r.id}`, row: (r) => ({ art: h("span", { class: "pl-rk" }, h("i", null, String(r.rank)), Y().face(r, "pl-face")), title: r.name, sub: under(r), side: num(r), cls: "pl-rank" + (r.me ? " cr-new" : "") }), detail: (r) => ig.panel(null, who(Y().face(r, "pl-face"), r.name, under(r), h("b", { class: "cr-num" }, "#" + r.rank)), ig.kv([["Y", compact(r.reach.y)], ["YouTube", compact(r.reach.youtube)], ["Twitch", compact(r.reach.twitch)], [L("Gesamt", "Total"), compact(r.total)]])), run: () => {} });
    return { left: { nodes: all.length ? ig.scroll("rk", ld.list) : ig.empty("chart", L("Keine Einträge", "No entries")) }, right: { nodes: [h("div", { class: "g-cards g-rows" }, dial({ key: "rk/kind", label: L("Wer", "Who"), value: t(KINDS[rank.kind]), step: (n) => change({ kind: turn(KINDS, rank.kind, n) }) }), dial({ key: "rk/by", label: L("Wo", "Where"), value: t(PLATFORM[rank.by]), step: (n) => change({ by: turn(PLATFORM, rank.by, n) }) })), h("div", { class: "cr-gap" }, ld.detail)] } };
  }

  const social = ig.own("creator-hub.hub", {
    place: "social",
    mid: true,
    when: () => !!ig.career() && !!RLC.creatorHub && RLC.creatorHub.shown(),
    load: () => Y().view({ limit: 50, by: rank.by }),
    sig: (v, part) => [part, v.date, v.y, v.youtube, v.pr, part === "rank" ? v.ranking : 0, part === "twitch" ? { ...v.twitch, live: !!v.twitch.live } : 0, rank],
    parts: (v) => {
      const news = (id) => safe(() => Y().newsCount(id), 0) || null;
      return [
        // Y first: there is always something to read there, also before the first video or stream
        { id: "y", title: "Y", badge: news("y") },
        { id: "youtube", title: "YouTube", badge: news("youtube") },
        { id: "twitch", title: "Twitch", badge: v.twitch.live ? "Live" : news("twitch") },
        { id: "rank", title: L("Rangliste", "Ranking") },
      ];
    },
    sub: (v) => [`@${v.me.handle}`, v.me.kind === "player" ? v.me.club : ""].filter(Boolean).join("  ·  "),
    view(v, part, page) {
      if (page.sub === "upload") return upload(v, page);
      if (page.sub === "collab") return collab(v, page);
      if (page.sub === "stats") return numbers(v, page);
      if (page.sub === "spot") return spotPage(page);
      if (page.sub === "video" && video) return videoPage(v, page);
      if (page.sub === "pr" && v.pr) return press(v, page);
      if (part === "youtube" || part === "twitch") safe(() => Y().markSeen(part), 0);
      return part === "twitch" ? twitch(v, page) : part === "youtube" ? youtube(v, page) : part === "rank" ? ranking(v, page) : posts(v, page);
    },
    action(a, page) {
      if (dialKey(a)) return true;
      if (a === "back" && page.sub === "video" && reply != null) return (reply = null), page.draw(), true;
      if (a === "back" && page.sub === "collab") return page.open("upload"), true;
      return false;
    },
  });
  // another career: nothing of the last one's stream, video or people stays, and the page asks for its own data
  ctx.events.on("game:career-loaded", () => {
    form = peek = people = video = stream = reply = null;
    title = "";
    social.v = social.sub = null;
    social.at = 0;
  });
};
