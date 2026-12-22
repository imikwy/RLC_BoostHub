"use strict";

/**
 * Road to Pro (game window): the page Career › Road to Pro.
 *  - how the scouts rate you, and since when you are on the road (or where you signed)
 *  - an invitation to a trial (yes / no), the trial (play it in Rocket League or simulate it), an offer (sign / no)
 *  - the clubs of your region that are watching, with the bar of their starting spot
 *  - what happened so far
 * A notification when a club invites you, makes an offer, or you signed.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const TAB = "road-to-pro.main";

  const isPlayer = () => {
    const s = ctx.game.snapshot() || {};
    const c = s.career;
    return !!c && Array.isArray(c.teams) && c.mode === "player";
  };

  const ERRORS = {
    road: L("Du bist nicht mehr auf der Road to Pro.", "You are no longer on the road to pro."),
    invite: L("Diese Einladung gibt es nicht mehr.", "That invitation is gone."),
    trial: L("Kein Probetraining offen.", "No trial waiting."),
    offer: L("Dieses Angebot gibt es nicht mehr.", "That offer is gone."),
    match: L("Nicht während eines Spiels.", "Not during a match."),
    off: L("Probetrainings in Rocket League sind in den Einstellungen aus.", "Trials in Rocket League are off in the settings."),
    game: L("Rocket League kann das Probetraining gerade nicht starten.", "Rocket League can't start the trial right now."),
    bots: L("Die Bots sind noch nicht installiert (Setup).", "The bots are not installed yet (Setup)."),
    club: L("Mit diesem Club geht gerade kein Probetraining.", "No trial with this club right now."),
  };
  const errText = (why) => t(ERRORS[why] || L("Das ging nicht.", "That did not work."));
  const KIND = {
    start: L("Ohne Verein gestartet (vorher {from})", "Started without a club (left {from})"),
    "start-new": L("Als Free Agent gestartet", "Started as a free agent"),
    invite: L("{club} lädt zum Probetraining ein", "{club} invite you to a trial"),
    "invite-accepted": L("Probetraining bei {club} zugesagt", "Said yes to {club}'s trial"),
    "invite-declined": L("Probetraining bei {club} abgesagt", "Turned down {club}'s trial"),
    "invite-lapsed": L("Einladung von {club} verfallen", "{club}'s invitation lapsed"),
    "trial-passed": L("Probetraining bei {club} bestanden", "Passed the trial at {club}"),
    "trial-failed": L("Probetraining bei {club} nicht bestanden", "Did not pass the trial at {club}"),
    "offer-refused": L("Angebot von {club} abgelehnt", "Turned down {club}'s offer"),
    "offer-lapsed": L("Angebot von {club} verfallen", "{club}'s offer lapsed"),
    signed: L("Unterschrieben bei {club}", "Signed with {club}"),
  };
  const ROLE = { starter: L("Stammspieler", "Starter"), squad: L("Kaderspieler", "Squad player") };

  let host = null;
  let v = null;
  let busy = false;

  async function load() {
    try {
      v = await ctx.invoke("view");
    } catch (e) {
      v = null;
    }
    draw();
  }
  async function act(name, payload, confirm) {
    if (busy) return;
    if (confirm && !(await kit.confirm(confirm))) return;
    busy = true;
    try {
      const r = await ctx.invoke(name, payload);
      if (r && r.ok === false) ctx.ui.notify({ kicker: L("Road to Pro", "Road to Pro"), title: errText(r.why) });
      else if (r && r.passed === true) ctx.ui.notify({ kicker: L("Probetraining", "Trial"), title: t(L("Bestanden: {club} machen dir ein Angebot", "Passed: {club} make you an offer"), { club: r.club }) });
      else if (r && r.passed === false) ctx.ui.notify({ kicker: L("Probetraining", "Trial"), title: t(L("{club}: diesmal nicht", "{club}: not this time"), { club: r.club }) });
    } catch (e) {
      ctx.ui.notify({ kicker: L("Road to Pro", "Road to Pro"), title: errText(null) });
    } finally {
      busy = false;
      load();
    }
  }

  function headCard() {
    if (!v.road && v.signed) {
      return kit.card({
        kicker: L("Road to Pro", "Road to Pro"),
        title: t(L("Geschafft: {club}", "Made it: {club}"), { club: v.signed.club }),
        body: kit.kv([
          [t(L("Unterschrieben am", "Signed on")), v.signed.date],
          [t(L("Rolle", "Role")), t(ROLE[v.signed.role] || ROLE.squad)],
        ]),
      });
    }
    if (!v.road) {
      return kit.empty({
        icon: "flag",
        title: t(L("Nicht auf der Road to Pro", "Not on the road to pro")),
        text: t(L("Starte eine neue Karriere und wähle beim Modus «Road to Pro».", "Start a new career and pick \"Road to Pro\" as the mode.")),
      });
    }
    return kit.card({
      kicker: L("Road to Pro", "Road to Pro"),
      title: t(L("Free Agent seit {date}", "Free agent since {date}"), { date: v.since || "-" }),
      body: kit.stats([
        { label: t(L("So sehen dich die Scouts", "How the scouts rate you")), value: v.level != null ? Math.round(v.level) : "-", tone: "gold" },
        { label: t(L("Aus deinem Ranked-Rang", "From your ranked rank")), value: v.rank != null ? Math.round(v.rank) : t(L("noch nicht platziert", "not placed yet")) },
        { label: t(L("Bonus Rangliste der Region", "Region ladder bonus")), value: v.ladder ? `+${v.ladder}` : "0" },
      ]),
    });
  }

  function actionCard() {
    if (v.offer) {
      const o = v.offer;
      return kit.card({
        kicker: L("Angebot", "Offer"),
        title: t(L("{club} wollen dich verpflichten", "{club} want to sign you"), { club: o.club }),
        chip: t(ROLE[o.role] || ROLE.squad),
        chipKind: o.role === "starter" ? "gold" : "",
        body: kit.kv([
          [t(L("Lohn", "Wage")), t(L("${w} pro Woche", "${w} a week"), { w: o.wage })],
          [t(L("Laufzeit", "Length")), t(o.seasons === 1 ? L("1 Saison", "1 season") : L("{n} Saisons", "{n} seasons"), { n: o.seasons })],
          [t(L("Gilt bis", "Open until")), o.expires],
        ]),
        actions: [
          kit.button(t(L("Unterschreiben", "Sign")), { kind: "gold", key: "road/sign", onClick: () => act("sign", null, { kicker: L("Vertrag", "Contract"), title: t(L("Bei {club} unterschreiben?", "Sign with {club}?"), { club: o.club }), yes: L("Unterschreiben", "Sign"), no: L("Abbrechen", "Cancel") }) }),
          kit.button(t(L("Ablehnen", "Turn down")), { kind: "ghost", key: "road/refuse", onClick: () => act("refuse", null, { kicker: L("Angebot", "Offer"), title: t(L("Das Angebot von {club} ablehnen?", "Turn down {club}'s offer?"), { club: o.club }), yes: L("Ablehnen", "Turn down"), no: L("Abbrechen", "Cancel"), danger: true }) }),
        ],
      });
    }
    if (v.trial) {
      const tr = v.trial;
      const acts = [];
      if (tr.canPlay) acts.push(kit.button(t(L("In Rocket League spielen", "Play in Rocket League")), { kind: "gold", key: "road/play", onClick: () => act("play", { how: "rl" }) }));
      acts.push(kit.button(t(L("Simulieren", "Simulate")), { kind: tr.canPlay ? "" : "gold", key: "road/sim", onClick: () => act("play", { how: "sim" }) }));
      acts.push(kit.button(t(L("Absagen", "Call it off")), { kind: "ghost", key: "road/decline", onClick: () => act("decline", null, { kicker: L("Probetraining", "Trial"), title: t(L("Das Probetraining bei {club} absagen?", "Call off the trial at {club}?"), { club: tr.club }), yes: L("Absagen", "Call it off"), no: L("Abbrechen", "Cancel"), danger: true }) }));
      return kit.card({
        kicker: L("Probetraining", "Trial"),
        title: tr.club,
        body: h("p", { class: "rtp-text" }, t(L("Ein Spiel mit zwei Spielern von {club} gegen ein Team der Region. Ein Sieg hilft, eine hohe Niederlage schadet.", "One game with two of {club}'s players against a side of the region. A win helps, a big loss hurts."), { club: tr.club }), tr.canPlay || !tr.why ? null : h("small", null, " " + errText(tr.why))),
        actions: acts,
      });
    }
    if (v.invite) {
      const iv = v.invite;
      return kit.card({
        kicker: L("Einladung", "Invitation"),
        title: t(L("{club} laden dich zum Probetraining ein", "{club} invite you to a trial"), { club: iv.club }),
        body: kit.kv([[t(L("Antworten bis", "Answer by")), iv.expires]]),
        actions: [
          kit.button(t(L("Zusagen", "Say yes")), { kind: "gold", key: "road/accept", onClick: () => act("accept") }),
          kit.button(t(L("Absagen", "Say no")), { kind: "ghost", key: "road/no", onClick: () => act("decline") }),
        ],
      });
    }
    if (!v.placed) {
      return kit.card({
        kicker: L("Die Scouts", "The scouts"),
        title: t(L("Erst auf die Rangliste", "Get on the ladder first")),
        body: h("p", { class: "rtp-text" }, t(L("Die Scouts schauen auf die Ranked-Rangliste. Spiel die Platzierungsspiele in einem Modus fertig: erst mit einem Rang sieht dich ein Club.", "The scouts watch the ranked ladder. Finish the placement matches in one mode: only with a rank does a club see you."))),
      });
    }
    return kit.card({
      kicker: L("Die Scouts", "The scouts"),
      title: t(L("Noch keine Einladung", "No invitation yet")),
      body: h("p", { class: "rtp-text" }, t(L("Spiel Ranked und steig auf: Clubs laden dich ein, sobald dein Niveau nah an ihren Stammspielern ist. 2v2 und 3v3 zählen am meisten.", "Play ranked and climb: clubs invite you once your level is close to their starters. 2v2 and 3v3 count most."))),
    });
  }

  function watchingCard() {
    if (!v.road || !v.watching.length) return null;
    return kit.list(
      v.watching.map((c) =>
        kit.row({
          title: c.name,
          text: t(L("Stammspieler ab etwa {bar}", "Starters from about {bar}"), { bar: c.bar }),
          right: c.close ? kit.chip(t(L("in Reichweite", "within reach")), "ok") : kit.chip(t(L("noch weit", "still far"))),
        })
      ),
      { title: t(L("Clubs deiner Region", "Clubs of your region")) }
    );
  }

  function historyCard() {
    if (!v.history.length) return null;
    return kit.list(
      v.history.map((x) => kit.row({ title: t(KIND[x.kind] || L(x.kind, x.kind), { club: x.club || "", from: x.from || "" }), text: x.date })),
      { title: t(L("Bisher", "So far")) }
    );
  }

  function draw() {
    if (!host) return;
    host.replaceChildren();
    if (!v) {
      host.append(kit.empty({ size: "small", title: t(L("Lädt …", "Loading …")) }));
      return;
    }
    if (!v.on) {
      host.append(kit.empty({ icon: "flag", title: t(L("Nur in einer Spielerkarriere", "Only in a player career")) }));
      return;
    }
    host.append(headCard());
    if (v.road) host.append(actionCard());
    const w = watchingCard();
    const hi = historyCard();
    const row = [w, hi].filter(Boolean);
    if (row.length) host.append(kit.grid(row, { min: 320 }));
  }

  ctx.ui.addTab({
    id: TAB,
    section: "career",
    title: L("Road to Pro", "Road to Pro"),
    order: 8,
    visible: () => isPlayer(),
    render(el) {
      host = el;
      draw();
      load();
      return () => {
        host = null;
      };
    },
  });

  const note = (title) => ctx.ui.notify({ kicker: L("Road to Pro", "Road to Pro"), title, action: { label: L("Ansehen", "View"), run: () => ctx.ui.openTab && ctx.ui.openTab(TAB) }, timeout: 12000 });
  ctx.on("invite", (m) => note(t(L("{club} laden dich zum Probetraining ein", "{club} invite you to a trial"), { club: m && m.club })));
  ctx.on("offer", (m) => note(t(L("{club} wollen dich verpflichten", "{club} want to sign you"), { club: m && m.club })));
  ctx.on("signed", (m) => note(t(L("Geschafft: du spielst jetzt für {club}", "Made it: you now play for {club}"), { club: m && m.club })));
  ctx.on("trial", (r) => {
    if (r && r.passed) note(t(L("Probetraining bestanden: {club} machen dir ein Angebot", "Trial passed: {club} make you an offer"), { club: r.club }));
    else if (r) note(t(L("{club}: diesmal nicht", "{club}: not this time"), { club: r.club }));
    if (host) load();
  });

  ctx.ui.addStyle(`
    .rtp-text { margin: 0; color: var(--rlc-text-dim); line-height: 1.45; }
  `);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.roadToPro = { view: () => ctx.invoke("view"), act, KIND, ROLE, busy: () => busy, shown: isPlayer };
};
