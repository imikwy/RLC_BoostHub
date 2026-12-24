"use strict";

/**
 * Rivals & challenges (game window):
 *  - the page Career › Rivals: your rivals (level, since, why, head-to-head, last meeting), open challenges
 *    (accept, decline, simulate) and the last showmatches (result, your reaction)
 *  - a home icon with a gold count of what waits for you, and a small card in its popup
 *  - a notification when someone challenges you, answers you, or a rivalry starts or ends
 *  - a line on the game's match preview when your rival or nemesis is in the other line-up
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const TAB = "rivals.main";

  ctx.i18n.add({
    de: { "rivals.sec.rivalries": "Rivalitäten", "rivals.sec.challenges": "1v1-Herausforderungen" },
    en: { "rivals.sec.rivalries": "Rivalries", "rivals.sec.challenges": "1v1 challenges" },
  });

  const snap = () => ctx.game.snapshot() || {};
  const career = () => {
    const c = snap().career;
    return c && Array.isArray(c.teams) ? c : null;
  };
  const isPlayer = () => {
    const c = career();
    return !!c && c.mode === "player";
  };
  const compact = () => {
    const s = snap();
    return (s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id]) || null;
  };
  const de = () => t(L("de", "en")) === "de";

  // ------------------------------------------------------------------ words

  const LEVEL = { nemesis: L("Erzfeind", "Nemesis"), rival: L("Rivale", "Rival") };
  const REASON = {
    final: [L("Final gegen ihn verloren", "Lost a final to him"), L("{n} Finals gegen ihn verloren", "Lost {n} finals to him")],
    feud: [L("Fehde auf Y", "Feud on Y"), L("Fehde auf Y", "Feud on Y")],
    replies: [L("Scharfe Antwort auf Y", "A sharp reply on Y"), L("{n} scharfe Antworten auf Y", "{n} sharp replies on Y")],
    callout: [L("Öffentlich angegriffen", "Called out in public"), L("{n}× öffentlich angegriffen", "Called out {n} times")],
    posts: [L("Sticheleien auf Y", "Jabs on Y"), L("{n} Sticheleien auf Y", "{n} jabs on Y")],
    trash: [L("Nachgetreten nach einem 1v1", "Trash talk after a 1v1"), L("{n}× nachgetreten", "Trash talk {n} times")],
    dodged: [L("Einem 1v1 ausgewichen", "Dodged a 1v1"), L("{n} Mal ausgewichen", "Dodged {n} times")],
    lost: [L("Eine Serie gegen ihn verloren", "Lost a series to him"), L("{n} Serien gegen ihn verloren", "Lost {n} series to him")],
    won: [L("Eine Serie gegen ihn gewonnen", "Beat him in a series"), L("{n} Serien gegen ihn gewonnen", "Beat him in {n} series")],
    shows: [L("Ein Showmatch", "One showmatch"), L("{n} Showmatches", "{n} showmatches")],
    showmatch: [L("Showmatch mit Folgen", "A showmatch with consequences"), L("Showmatches mit Folgen", "Showmatches with consequences")],
    mates: [L("Zusammen verloren", "Lost together"), L("Oft zusammen verloren", "Lost together often")],
  };
  const reasonText = (r) => {
    const pair = REASON[r.k];
    if (!pair) return r.k;
    return t(r.n > 1 ? pair[1] : pair[0], { n: r.n });
  };
  const ERRORS = {
    open: L("Mit ihm läuft schon eine Herausforderung.", "There is already a challenge with him."),
    full: L("Es sind schon drei Herausforderungen offen.", "Three challenges are open already."),
    cooldown: L("Ihr hattet gerade erst eine. Warte ein paar Tage.", "You just had one. Wait a few days."),
    match: L("Nicht während eines Spiels.", "Not during a match."),
    player: L("Mit diesem Spieler geht das nicht.", "Not possible with this player."),
    early: L("Das Showmatch ist noch nicht dran.", "The showmatch is not due yet."),
    closed: L("Das ist schon erledigt.", "That is done already."),
    late: L("Zu spät für eine Reaktion.", "Too late for a reaction."),
    done: L("Du hast schon reagiert.", "You already reacted."),
    career: L("Nur in einer Spieler-Karriere.", "Only in a player career."),
    off: L("Showmatches in Rocket League sind in den Einstellungen aus.", "Showmatches in Rocket League are off in the settings."),
    game: L("Rocket League kann das Showmatch gerade nicht starten.", "Rocket League can't start the showmatch right now."),
    bots: L("Die Bots sind noch nicht installiert (Setup).", "The bots are not installed yet (Setup)."),
    unknown: L("Dieses Showmatch gibt es nicht mehr.", "This showmatch is gone."),
  };
  const errText = (e) => t(ERRORS[e] || L("Das ging nicht.", "That did not work."));
  const BLOCK = {
    open: L("läuft schon", "already open"),
    full: L("3 offen", "3 open"),
    cooldown: L("Pause", "cooling down"),
    player: L("nicht möglich", "not possible"),
  };
  const TAG = { rival: L("Rivale", "Rival"), hostile: L("Mag dich nicht", "Dislikes you"), friendly: L("Mag dich", "Likes you"), met: L("Letzter Gegner", "Recent opponent"), star: L("Star", "Star") };

  function day(date, today) {
    if (!date) return "";
    if (today) {
      const diff = Math.round((Date.parse(date) - Date.parse(today)) / 86400000);
      if (diff === 0) return t(L("heute", "today"));
      if (diff === 1) return t(L("morgen", "tomorrow"));
      if (diff === -1) return t(L("gestern", "yesterday"));
    }
    const [, m, d] = String(date).split("-");
    if (de()) return `${Number(d)}.${Number(m)}.`;
    return `${Number(d)} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m) - 1]}`;
  }
  /** +3, −0,5 (a decimal comma in German) */
  const signed = (v) => {
    const n = String(Math.abs(v)).replace(".", t(L(",", ".")));
    return v > 0 ? `+${n}` : v < 0 ? `−${n}` : "0";
  };
  const levelChip = (level) => (level ? h("span", { class: ["rv-level", level] }, t(LEVEL[level])) : null);

  // ------------------------------------------------------------------ actions

  async function call(action, payload) {
    try {
      const r = await ctx.invoke(action, payload);
      if (r && r.ok === false) {
        ctx.ui.toast(errText(r.error), "error");
        return null;
      }
      return r;
    } catch (e) {
      ctx.ui.toast(e && e.message ? e.message : String(e), "error");
      return null;
    }
  }
  async function after() {
    try {
      await ctx.game.refresh();
    } catch (e) {
      /* the next snapshot brings it */
    }
    load();
  }

  async function answerFlow(c) {
    const name = c.other ? c.other.name : c.name;
    const pick = await ctx.ui.choice({
      kicker: L("1v1-Herausforderung", "1v1 challenge"),
      title: t(L("{name} fordert dich zum 1v1", "{name} challenges you to a 1v1"), { name }),
      text: L("Ein angenommenes 1v1 wird am nächsten freien Tag gespielt: Best of 5, ohne Einfluss auf Tabelle und Statistik.", "An accepted 1v1 is played on the next free day: best of 5, no effect on standings or stats."),
      options: [
        { label: L("Annehmen", "Accept"), hint: L("Sieg: Kopf und Fans rauf. Niederlage: Kopf runter.", "Win: head and fans up. Loss: head down."), value: "accept", kind: "primary" },
        { label: L("Ablehnen", "Decline"), hint: L("Kostet etwas Respekt bei den Fans und ein wenig Kopf.", "Costs a little respect with the fans and a little head."), value: "decline" },
        { label: L("Später", "Later"), hint: L("Nach drei Tagen ohne Antwort verfällt sie.", "Without an answer it expires after three days."), value: null },
      ],
    });
    if (!pick) return;
    const r = await call("answer", { id: c.id, how: pick });
    if (!r) return;
    ctx.ui.toast(pick === "accept" ? t(L("Angenommen: Showmatch {when}.", "Accepted: showmatch {when}."), { when: day(r.when, (lastView && lastView.today) || null) }) : t(L("Abgelehnt.", "Declined.")));
    after();
  }

  // the list takes a moment to come: a second press meanwhile would lay a second one over it
  let challenging = false;
  async function challengeFlow(preset) {
    if (challenging) return;
    challenging = true;
    try {
      return await challengeAsk(preset);
    } finally {
      challenging = false;
    }
  }
  async function challengeAsk(preset) {
    let pid = preset;
    if (pid == null) {
      const list = await call("candidates");
      if (!list) return;
      const free = list.filter((p) => !p.blocked);
      if (!free.length) {
        ctx.ui.toast(t(L("Gerade kannst du niemanden herausfordern.", "You cannot challenge anyone right now.")));
        return;
      }
      pid = await ctx.ui.choice({
        kicker: L("1v1-Herausforderung", "1v1 challenge"),
        title: L("Wen forderst du heraus?", "Who do you challenge?"),
        text: L("Dein Post geht auf Y raus. Er antwortet morgen, nach Charakter, Beziehung, Stärke und Bekanntheit.", "Your post goes out on Y. He answers tomorrow, by personality, relation, strength and fame."),
        options: free.slice(0, 8).map((p) => ({
          label: p.name,
          hint: [p.team, p.rating ? `${t(L("Rating", "Rating"))} ${p.rating}` : null, p.rel ? `${t(L("Beziehung", "Relation"))} ${signed(p.rel)}` : null].filter(Boolean).join(" · "),
          tag: p.level ? t(LEVEL[p.level]) : TAG[p.tag] ? t(TAG[p.tag]) : null,
          value: p.id,
        })),
      });
      if (pid == null) return;
    }
    const r = await call("challenge", { to: pid });
    if (!r) return;
    ctx.ui.toast(t(L("Herausforderung gepostet. Die Antwort kommt morgen.", "Challenge posted. The answer comes tomorrow.")));
    after();
  }

  /** a showmatch in Rocket League: the format first (games, minutes), then the game's own match start */
  async function playFlow(c) {
    const name = c.other ? c.other.name : c.name;
    let fmt = { bestOf: 3, minutes: 5 };
    try {
      const v = await ctx.invoke("view");
      if (v && v.liveFormat) fmt = v.liveFormat;
    } catch (e) {
      /* the defaults */
    }
    const last = t(L("Zuletzt", "Last time"));
    const bestOf = await ctx.ui.choice({
      kicker: t(L("Showmatch · 1v1 gegen {name}", "Showmatch · 1v1 vs {name}"), { name }),
      title: L("Wie viele Spiele?", "How many games?"),
      options: [1, 3, 5, 7].map((n) => ({
        label: n === 1 ? t(L("Ein Spiel", "One game")) : `Best of ${n}`,
        hint: n === 1 ? t(L("Ein Spiel entscheidet.", "One game decides.")) : t(L("Wer zuerst {k} Spiele gewinnt.", "First to win {k} games."), { k: Math.floor(n / 2) + 1 }),
        tag: n === fmt.bestOf ? last : null,
        kind: n === fmt.bestOf ? "primary" : "",
        value: n,
      })),
    });
    if (bestOf == null) return;
    const minutes = await ctx.ui.choice({
      kicker: t(L("Showmatch · 1v1 gegen {name}", "Showmatch · 1v1 vs {name}"), { name }),
      title: L("Wie lang ist ein Spiel?", "How long is a game?"),
      options: [1, 2, 3, 4, 5, 10].map((n) => ({
        label: n === 1 ? t(L("1 Minute", "1 minute")) : t(L("{n} Minuten", "{n} minutes"), { n }),
        hint: n === 5 ? t(L("Wie ein normales Spiel.", "Like a normal match.")) : n < 5 ? t(L("Kurz und knackig.", "Short and sharp.")) : null,
        tag: n === fmt.minutes ? last : null,
        kind: n === fmt.minutes ? "primary" : "",
        value: n,
      })),
    });
    if (minutes == null) return;
    const r = await call("playRL", { id: c.id, bestOf, minutes });
    if (!r) return;
    // the game's own match screen takes over: our page must not lie over it
    ctx.ui.close();
    ctx.ui.toast(t(L("Das Showmatch startet in Rocket League.", "The showmatch starts in Rocket League.")));
  }

  async function simFlow(c) {
    const r = await call("sim", { id: c.id });
    if (!r) return;
    showResult(r);
    after();
  }

  /** the result of a showmatch, with the user's word afterwards */
  function showResult(r) {
    const said = (how) => {
      if (!how) return;
      call("react", { id: r.id, how }).then((x) => {
        if (x) ctx.ui.toast(t(how === "respect" ? L("Respekt gezeigt.", "Respect shown.") : how === "trash" ? L("Nachgetreten.", "Rubbed it in.") : L("Du sagst nichts.", "You say nothing.")));
        after();
      });
    };
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.duel)
      return RLC.ingame.duel({
        kicker: L("Showmatch · 1v1", "Showmatch · 1v1"),
        won: r.won,
        theirs: r.name,
        score: Array.isArray(r.score) ? r.score : String(r.score).split(/[-:]/).map((x) => x.trim()),
        games: r.games,
        lines: [r.level ? t(L("Gegen deinen {lvl} zählt es doppelt.", "Against your {lvl} it counts double."), { lvl: t(LEVEL[r.level]) }) : "", r.effects ? effectsLine(r.effects) : ""],
        ask: L("Was sagst du danach auf Y?", "What do you say on Y afterwards?"),
        options: reactOptions(r.won),
        done: said,
      });
    const o = ctx.ui.overlay({
      kind: "popup",
      kicker: L("Showmatch · 1v1", "Showmatch · 1v1"),
      title: t(r.won ? L("Sieg gegen {name}", "Win against {name}") : L("Niederlage gegen {name}", "Loss against {name}"), { name: r.name }),
      dismiss: true,
      render: (body, ov) => {
        body.append(
          h(
            "div",
            { class: "rv-res" },
            h("div", { class: ["rv-res-score", r.won ? "won" : "lost"] }, r.score),
            h("div", { class: "rv-res-games" }, (r.games || []).map((g, i) => h("span", { class: g[0] > g[1] ? "w" : "" }, `${t(L("Spiel", "Game"))} ${i + 1}: ${g[0]}-${g[1]}${g[2] ? " OT" : ""}`))),
            r.level ? h("div", { class: "rv-res-note" }, levelChip(r.level), t(L("Gegen deinen {lvl} zählt es doppelt.", "Against your {lvl} it counts double."), { lvl: t(LEVEL[r.level]) })) : null,
            r.effects ? h("div", { class: "rv-res-fx" }, effectsLine(r.effects)) : null,
            h("div", { class: "rv-res-ask" }, t(L("Was sagst du danach auf Y?", "What do you say on Y afterwards?")))
          ),
          h(
            "div",
            { class: "rlc-ov-opts rv-res-opts" },
            reactOptions(r.won).map((x) =>
              h("button", { class: `rlc-ov-opt ${x.value === "respect" ? "primary" : ""}`, "data-focus-key": `rivals/react/${x.value}`, onclick: () => ov.close(x.value) }, h("b", null, t(x.label)), h("small", null, t(x.hint)))
            )
          )
        );
      },
      onClose: said,
    });
    return o;
  }

  function effectsLine(fx) {
    const parts = [];
    if (fx.mind) parts.push(`${t(L("Kopf", "Head"))} ${signed(fx.mind)}`);
    if (fx.fans) parts.push(`${t(L("Fans", "Fans"))} ${signed(fx.fans)}`);
    if (fx.followers) parts.push(`${t(L("Follower", "Followers"))} ${signed(fx.followers)}`);
    return parts.join(" · ");
  }

  function reactOptions(won) {
    return won
      ? [
          { value: "respect", label: L("Respekt zeigen", "Show respect"), hint: L("«GG, Respekt.» Er sieht dich besser, das kann eine Rivalität beenden.", "\"GG, respect.\" He thinks better of you, it can end a rivalry.") },
          { value: "trash", label: L("Nachtreten", "Rub it in"), hint: L("Die Fans feiern es, er vergisst es nicht.", "The fans love it, he won't forget it.") },
          { value: "none", label: L("Nichts sagen", "Say nothing"), hint: L("Das Ergebnis spricht für sich.", "The result speaks for itself.") },
        ]
      : [
          { value: "respect", label: L("Gratulieren", "Congratulate"), hint: L("Fair verloren. Das tut auch dem Kopf gut.", "Lost fair and square. Good for your head too.") },
          { value: "trash", label: L("Ausreden suchen", "Make excuses"), hint: L("Kommt bei den Fans schlecht an, er wird noch frecher.", "The fans don't like it, he gets even cockier.") },
          { value: "none", label: L("Nichts sagen", "Say nothing"), hint: L("Abhaken.", "Move on.") },
        ];
  }

  async function reactFlow(p) {
    const how = await ctx.ui.choice({ kicker: L("Nach dem Showmatch", "After the showmatch"), title: t(L("Dein Wort zu {name}", "Your word to {name}"), { name: p.other.name }), options: reactOptions(p.won).map((x) => ({ label: x.label, hint: x.hint, value: x.value })) });
    if (!how) return;
    const r = await call("react", { id: p.id, how });
    if (r) after();
  }

  // ------------------------------------------------------------------ page

  let host = null;
  let api = null;
  let lastView = null;
  let loading = false;

  function load() {
    if (!host || loading) return;
    loading = true;
    ctx
      .invoke("view")
      .then(
        (v) => {
          lastView = v;
          draw();
        },
        (e) => {
          lastView = { error: e && e.message };
          draw();
        }
      )
      .finally(() => {
        loading = false;
      });
  }

  function draw() {
    if (!host || !host.isConnected) return;
    ctx.dom.keepFocus(host, () => {
      host.textContent = "";
      host.append(page(lastView));
    });
  }

  /** the core page head (DESIGN.md §5): the state line under the title, the one secondary button on the right */
  function setHead(def) {
    if (api && typeof api.head === "function") api.head(def);
  }

  /** "2 rivalries · 1 nemesis · 0 open · match day today", plain text for the head */
  function stateLine(v) {
    const nem = v.rivals.filter((r) => r.level === "nemesis").length;
    const n = v.rivals.length;
    return [
      `${n} ${t(n === 1 ? L("Rivalität", "rivalry") : L("Rivalitäten", "rivalries"))}`,
      nem ? `${nem} ${t(nem === 1 ? L("Erzfeind", "nemesis") : L("Erzfeinde", "nemeses"))}` : null,
      `${v.open.length} ${t(L("offen", "open"))}`,
      v.matchDay ? t(L("Heute Spieltag", "Match day today")) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  function page(v) {
    if (!v) {
      setHead({ sub: L("Lädt …", "Loading …"), action: null });
      return h("div", { class: "rv-page" });
    }
    if (v.error) {
      setHead({ sub: L("Nur in einer Spieler-Karriere.", "Only in a player career."), action: null });
      return h("div", { class: "rv-page" });
    }
    setHead({
      sub: stateLine(v),
      action: ctx.ui.kit.button(L("Jemanden herausfordern", "Challenge someone"), { kind: "secondary", className: "big", icon: "target", key: "rivals/challenge", onClick: () => challengeFlow(null) }),
    });
    // nothing going on yet: rivals and challenges share one short card, the showmatches take the other side
    const quiet = !v.rivals.length && !v.open.length;
    return h(
      "div",
      { class: "rv-page" },
      quiet
        ? h("div", { class: "rv-cols two" }, quietPanel(v), showsPanel(v))
        : h("div", { class: "rv-cols" }, rivalsPanel(v), challengesPanel(v), showsPanel(v))
    );
  }

  function panel(title, count, ...body) {
    return h("section", { class: "rv-panel" }, h("div", { class: "rv-panel-h" }, h("span", null, t(title)), count != null ? h("span", { class: "rv-count" }, String(count)) : null), h("div", { class: "rv-scroll" }, ...body));
  }

  /** an empty part: one faint line */
  const emptyLine = (text) => h("p", { class: "rv-empty" }, t(text));
  const NO_RIVALS = L(
    "Noch keine Rivalen. Wer sich mit dir anlegt (scharfe Antworten auf Y, verlorene Finals, Nachtreten nach einem 1v1), wird ab −40 in beide Richtungen dein Rivale, ab −70 dein Erzfeind.",
    "No rivals yet. Whoever clashes with you (sharp replies on Y, lost finals, trash talk after a 1v1) becomes your rival at −40 both ways, your nemesis at −70."
  );
  const NO_CHALLENGES = L(
    "Keine offenen Herausforderungen. Fordere jemanden heraus, oder warte: wer sich mit dir anlegt, fordert dich früher oder später zum 1v1.",
    "No open challenges. Challenge someone, or wait: whoever picks a fight with you will challenge you to a 1v1 sooner or later."
  );
  const endedLine = (v) => (v.ended && v.ended.length ? h("p", { class: "rv-empty rv-ended" }, t(L("Vorbei: {list}", "Over: {list}"), { list: v.ended.map((e) => e.name).join(", ") })) : null);

  /** no rivals and no open challenges: both empty lines in one card, then the recent answers */
  function quietPanel(v) {
    const closed = closedRows(v);
    return panel(
      L("Rivalen und Herausforderungen", "Rivals and challenges"),
      null,
      emptyLine(NO_RIVALS),
      endedLine(v),
      emptyLine(NO_CHALLENGES),
      closed.length ? h("div", { class: "rv-sub" }, t(L("Zuletzt", "Recently"))) : null,
      closed
    );
  }

  function relBar(label, v) {
    const w = Math.min(100, Math.abs(v));
    return h(
      "div",
      { class: "rv-rel" },
      h("span", null, t(label)),
      h("div", { class: "rv-rel-bar" }, h("i", { class: v < 0 ? "neg" : "pos", style: `width:${w / 2}%;${v < 0 ? "right:50%" : "left:50%"}` }), h("em")),
      h("b", { class: "num" }, signed(v))
    );
  }

  function rivalsPanel(v) {
    if (!v.rivals.length) return panel(L("Deine Rivalen", "Your rivals"), 0, emptyLine(NO_RIVALS), endedLine(v));
    const cards = v.rivals.map((r) =>
      h(
        "article",
        { class: ["rv-rival", r.level] },
        h(
          "div",
          { class: "rv-rival-top" },
          h("div", { class: "rv-who" }, h("b", null, r.name), h("small", null, [r.team, r.rating ? `${t(L("Rating", "Rating"))} ${r.rating}` : null].filter(Boolean).join(" · "))),
          levelChip(r.level)
        ),
        h("div", { class: "rv-rels" }, relBar(L("Er über dich", "His view of you"), r.him), relBar(L("Du über ihn", "Your view of him"), r.me)),
        r.why && r.why.length ? h("div", { class: "rv-why" }, r.why.map((w) => h("span", null, reasonText(w)))) : null,
        h(
          "div",
          { class: "rv-facts" },
          h("span", null, t(L("Serien", "Series")), " ", h("b", null, `${r.h2h.w}:${r.h2h.l}`)),
          h("span", null, t(L("1v1", "1v1")), " ", h("b", null, `${r.h2h.sw}:${r.h2h.sl}`)),
          h("span", null, t(L("seit", "since")), " ", h("b", null, day(r.since)))
        ),
        r.last
          ? h(
              "div",
              { class: "rv-last" },
              t(L("Zuletzt", "Last")),
              ": ",
              t(r.last.kind === "show" ? L("1v1", "1v1") : r.last.final ? L("Final", "Final") : L("Serie", "Series")),
              " ",
              h("b", { class: r.last.won ? "won" : "" }, `${r.last.score} ${t(r.last.won ? L("gewonnen", "won") : L("verloren", "lost"))}`),
              `, ${day(r.last.date, v.today)}`
            )
          : null,
        r.calm != null ? h("div", { class: "rv-calm" }, t(L("Beruhigt sich: Tag {n} von 7", "Calming down: day {n} of 7"), { n: Math.min(7, r.calm + 1) })) : null,
        h(
          "div",
          { class: "rv-actions" },
          r.blocked
            ? h("span", { class: "rv-faint" }, t(L("1v1: {why}", "1v1: {why}"), { why: t(BLOCK[r.blocked] || BLOCK.player) }))
            : h("button", { class: "rlc-btn small", "data-focus-key": `rivals/r/${r.id}`, onclick: () => challengeFlow(r.id) }, t(L("Zum 1v1 herausfordern", "Challenge to a 1v1")))
        )
      )
    );
    return panel(L("Deine Rivalen", "Your rivals"), v.rivals.length, cards);
  }

  /** "3:1 for you in ranked 1v1": what a challenge after ranked duels is about */
  function duelsText(d) {
    if (!d) return null;
    const [w, l] = d;
    const o = w === l ? L("{w}:{l} in euren Ranked-Duellen", "{w}:{l} in your ranked duels") : w > l ? L("{w}:{l} für dich in euren Ranked-Duellen", "{w}:{l} for you in your ranked duels") : L("{l}:{w} gegen dich in euren Ranked-Duellen", "{l}:{w} against you in your ranked duels");
    return t(o, { w, l });
  }

  function statusText(c, today) {
    if (c.status === "pending" && c.dir === "in") return t(L("fordert dich zum 1v1 · verfällt {d}", "challenges you to a 1v1 · expires {d}"), { d: day(c.expires, today) });
    if (c.status === "pending") return t(L("Du hast ihn herausgefordert · Antwort {d}", "You challenged him · answer {d}"), { d: day(c.answerOn, today) });
    if (c.status === "scheduled") return c.canSim ? t(L("Showmatch heute · Best of 5", "Showmatch today · best of 5")) : t(L("Showmatch {d} · Best of 5", "Showmatch {d} · best of 5"), { d: day(c.when, today) });
    return c.status;
  }

  function challengesPanel(v) {
    // rows, not cards; what waits for you gets the gold line on the left, the buttons stay quiet pills
    // (the one gold button of a page is never repeated per row, DESIGN.md §1)
    const open = v.open.map((c) =>
      h(
        "article",
        { class: ["rv-ch", c.canSim || (c.dir === "in" && c.status === "pending") ? "act" : ""] },
        h("div", { class: "rv-ch-top" }, h("div", { class: "rv-who" }, h("b", null, c.other.name), h("small", null, c.other.team || "")), levelChip(c.level)),
        h("div", { class: "rv-ch-st" }, statusText(c, v.today)),
        c.duels ? h("div", { class: "rv-faint" }, duelsText(c.duels)) : null,
        c.dir === "in" && c.status === "pending"
          ? h(
              "div",
              { class: "rv-actions" },
              h("button", { class: "rlc-btn small", "data-focus-key": `rivals/c/${c.id}/yes`, onclick: () => answerFlow(c) }, t(L("Antworten", "Answer")))
            )
          : c.live
          ? h("div", { class: "rv-actions" }, h("span", { class: "rv-faint" }, t(L("Läuft in Rocket League", "Running in Rocket League"))))
          : c.canSim
          ? h(
              "div",
              { class: "rv-actions" },
              c.canPlay
                ? h("button", { class: "rlc-btn small", "data-focus-key": `rivals/c/${c.id}/play`, onclick: () => playFlow(c) }, ctx.icon ? ctx.icon("play", 14) : null, t(L("In Rocket League spielen", "Play in Rocket League")))
                : null,
              h("button", { class: "rlc-btn small", "data-focus-key": `rivals/c/${c.id}/sim`, onclick: () => simFlow(c) }, c.canPlay ? null : ctx.icon ? ctx.icon("play", 14) : null, t(L("Simulieren", "Simulate")))
            )
          : null
      )
    );
    const closed = closedRows(v);
    const body = open.length ? open : [emptyLine(NO_CHALLENGES)];
    return panel(L("Herausforderungen", "Challenges"), v.open.length, body, closed.length ? h("div", { class: "rv-sub" }, t(L("Zuletzt", "Recently"))) : null, closed);
  }

  /** the challenges that ended lately: who, how, when */
  function closedRows(v) {
    return (v.closed || []).map((c) =>
      h(
        "div",
        { class: "rv-closed" },
        h("b", null, c.other.name),
        h(
          "span",
          null,
          c.status === "expired"
            ? t(L("verfallen", "expired"))
            : c.snub
            ? t(L("hat dich ignoriert", "ignored you"))
            : c.by === "me"
            ? t(L("von dir abgelehnt", "declined by you"))
            : t(L("hat abgelehnt", "declined")),
          ` · ${day(c.date, v.today)}`
        )
      )
    );
  }

  function showsPanel(v) {
    if (!v.played.length) {
      return panel(
        L("Showmatches", "Showmatches"),
        0,
        emptyLine(L("Noch kein Showmatch. Deine Form, dein Kopf und dein Körper zählen; Tabelle und Saisonstatistik bleiben unberührt.", "No showmatch yet. Your form, head and body count; standings and season stats stay untouched."))
      );
    }
    const rows = v.played.map((p) =>
      h(
        "article",
        { class: ["rv-show", p.won ? "won" : "lost"] },
        h(
          "div",
          { class: "rv-show-top" },
          h("div", { class: "rv-who" }, h("b", null, p.other.name), h("small", null, `${day(p.date, v.today)}${p.auto ? " · " + t(L("automatisch", "automatic")) : ""}`)),
          h("div", { class: "rv-show-score" }, h("b", null, p.score), h("small", null, t(p.won ? L("Sieg", "Win") : L("Niederlage", "Loss"))))
        ),
        h("div", { class: "rv-games" }, p.games.map((g) => h("span", { class: g[0] > g[1] ? "w" : "" }, `${g[0]}-${g[1]}${g[2] ? " OT" : ""}`))),
        p.canReact
          ? h("div", { class: "rv-actions" }, h("button", { class: "rlc-btn small", "data-focus-key": `rivals/s/${p.id}`, onclick: () => reactFlow(p) }, t(L("Auf Y reagieren", "React on Y"))))
          : p.reacted
          ? h("div", { class: "rv-faint" }, t(p.reacted === "respect" ? L("Respekt gezeigt", "Showed respect") : p.reacted === "trash" ? (p.won ? L("Nachgetreten", "Rubbed it in") : L("Ausreden gesucht", "Made excuses")) : L("Nichts gesagt", "Said nothing")))
          : null
      )
    );
    return panel(L("Showmatches", "Showmatches"), v.played.length, rows);
  }

  ctx.ui.addTab({
    id: TAB,
    section: "career",
    title: L("Rivalen", "Rivals"),
    order: 9,
    visible: () => isPlayer(),
    badge: () => {
      const c = compact();
      return c && c.act > 0 ? c.act : 0;
    },
    render(el, pageApi) {
      host = el;
      api = pageApi || null;
      draw();
      load();
      return () => {
        host = null;
        api = null;
      };
    },
  });

  // ------------------------------------------------------------------ home icon

  ctx.ui.addHomeCard({
    id: "rivals.home",
    order: 30,
    title: L("Rivalen & 1v1", "Rivals & 1v1"),
    icon: "target",
    badge: () => {
      const c = compact();
      return c && c.act > 0 ? c.act : 0;
    },
    hint: () => {
      const c = compact();
      if (!c) return null;
      if (c.act) return t(c.act === 1 ? L("1 Herausforderung wartet", "1 challenge waiting") : L("{n} Herausforderungen warten", "{n} challenges waiting"), { n: c.act });
      if (c.rivals.length) return c.rivals.map((r) => `${r.name} (${t(LEVEL[r.level])})`).join(" · ");
      return t(L("Keine Rivalen", "No rivals"));
    },
    visible: () => isPlayer() && !!compact(),
    render(el) {
      const c = compact();
      if (!c) return;
      const rows = c.open.map((x) =>
        h(
          "div",
          { class: "rv-hc-row" },
          h("div", { class: "rv-who" }, h("b", null, x.name), h("small", null, x.dir === "in" && x.status === "pending" ? t(L("fordert dich heraus", "challenges you")) : x.status === "pending" ? t(L("wartet auf Antwort", "waiting for his answer")) : x.canSim ? t(L("Showmatch heute", "Showmatch today")) : t(L("Showmatch {d}", "Showmatch {d}"), { d: day(x.when) }))),
          levelChip(x.level),
          x.dir === "in" && x.status === "pending"
            ? h("button", { class: "rlc-btn small gold", "data-keep-open": "", "data-focus-key": `home/rivals/${x.id}`, onclick: () => answerFlow(x) }, t(L("Antworten", "Answer")))
            : x.canPlay
            ? h("button", { class: "rlc-btn small gold", "data-keep-open": "", "data-focus-key": `home/rivals/${x.id}`, onclick: () => playFlow(x) }, t(L("Spielen", "Play")))
            : x.canSim
            ? h("button", { class: "rlc-btn small gold", "data-keep-open": "", "data-focus-key": `home/rivals/${x.id}`, onclick: () => simFlow(x) }, t(L("Simulieren", "Simulate")))
            : null
        )
      );
      el.append(
        h(
          "div",
          { class: "rv-hc" },
          rows.length ? rows : h("p", { class: "rv-note" }, t(L("Keine offenen Herausforderungen.", "No open challenges."))),
          c.rivals.length ? h("div", { class: "rv-hc-riv" }, c.rivals.map((r) => h("span", null, levelChip(r.level), r.name))) : null,
          c.last ? h("div", { class: "rv-faint" }, t(L("Letztes 1v1: {score} gegen {name}", "Last 1v1: {score} vs {name}"), { score: c.last.score, name: c.last.name })) : null,
          h("button", { class: "rlc-btn small", "data-focus-key": "home/rivals/go", onclick: () => ctx.ui.select(TAB) }, t(L("Rivalen ansehen", "View rivals")))
        )
      );
    },
  });

  // ------------------------------------------------------------------ notifications

  const NOTE = {
    challenged: { title: L("{name} fordert dich zum 1v1", "{name} challenges you to a 1v1"), text: L("Auf Y, vor allen. Annehmen oder ablehnen?", "On Y, in front of everyone. Accept or decline?"), action: L("Antworten", "Answer") },
    accept: { title: L("{name} nimmt an", "{name} accepts"), text: L("Showmatch {when}. Best of 5.", "Showmatch {when}. Best of 5."), action: L("Ansehen", "View") },
    decline: { title: L("{name} lehnt ab", "{name} declines"), text: L("Er will nicht. Seine Fans finden das schwach.", "He won't. His fans think that's weak."), action: L("Ansehen", "View") },
    snub: { title: L("{name} ignoriert dich", "{name} ignores you"), text: L("Ein Star antwortet einem Unbekannten nicht. Er macht sich darüber lustig.", "A star doesn't answer a nobody. He makes fun of it."), action: L("Ansehen", "View") },
    expired: { title: L("1v1 gegen {name} verfallen", "1v1 vs {name} expired"), text: L("Du hast nicht geantwortet. Er erzählt es herum.", "You didn't answer. He tells everyone."), action: L("Ansehen", "View") },
    today: { title: L("Showmatch heute: {name}", "Showmatch today: {name}"), text: L("Spiel es in Rocket League oder simuliere es, wenn du bereit bist. Sonst wird es morgen automatisch simuliert.", "Play it in Rocket League or simulate it when you are ready. Otherwise it is simulated automatically tomorrow."), action: L("Zum Showmatch", "To the showmatch") },
    played: { title: L("Showmatch gegen {name}: {score}", "Showmatch vs {name}: {score}"), text: L("Gestern automatisch gespielt.", "Played automatically yesterday."), action: L("Ansehen", "View") },
    rival: { title: L("Neuer Rivale: {name}", "New rival: {name}"), text: L("Spiele gegen sein Team setzen dich jetzt unter Druck.", "Matches against his team now come with pressure."), action: L("Ansehen", "View") },
    nemesis: { title: L("Erzfeind: {name}", "Nemesis: {name}"), text: L("Es ist persönlich. Ein Sieg gegen ihn zählt doppelt, eine Niederlage auch.", "It is personal. A win against him counts double, so does a loss."), action: L("Ansehen", "View") },
    ended: { title: L("Rivalität mit {name} vorbei", "Rivalry with {name} over"), text: L("Eine Woche Ruhe. Spiele gegen ihn sind wieder normale Spiele.", "A quiet week. Matches against him are normal again."), action: L("Ansehen", "View") },
  };

  const shown = new Set();
  function notify(list) {
    const fresh = (list || []).filter((n) => n && !shown.has(n.id));
    if (!fresh.length) return;
    for (const n of fresh) shown.add(n.id);
    ctx.invoke("seen", { ids: fresh.map((n) => n.id) }).catch(() => {});
    for (const n of fresh.slice(-2)) {
      const key = n.kind === "answered" ? n.res : n.kind;
      const def = NOTE[key];
      if (!def) continue;
      if (key === "ended" && n.reason === "retired") continue;
      const vars = { name: n.name || "?", when: day(n.when, n.date), score: n.score || "" };
      ctx.ui.notify({
        kicker: L("Rivalen & 1v1", "Rivals & 1v1"),
        icon: ctx.icon ? ctx.icon("target", 16) : null,
        title: t(def.title, vars),
        text: key === "challenged" && n.duels ? t(L("{duels}. Er will es in einem Showmatch klären.", "{duels}. They want to settle it in a showmatch."), { duels: duelsText(n.duels) }) : t(def.text, vars),
        action: {
          label: def.action,
          run: () => {
            if (key === "challenged" && n.cid) answerFlow({ id: n.cid, name: n.name });
            else ctx.ui.select(TAB);
          },
        },
      });
    }
  }
  ctx.on("note", (n) => {
    notify([n]);
    if (host && host.isConnected) load();
  });
  // a showmatch played in Rocket League is over: its result, with the user's word afterwards
  ctx.on("result", (r) => {
    if (r && r.ok !== false) showResult(r);
    if (host && host.isConnected) load();
  });
  ctx
    .invoke("notes")
    .then((list) => notify(list))
    .catch(() => {});

  // ------------------------------------------------------------------ the game's match preview

  let pv = null; // { board, key, data }
  let asking = null;
  const $ = (sel) => document.querySelector(sel);
  function previewSync() {
    const board = $("#office-root .ow-preview .mp-board") || $("#office-root .mp-board:not(.mp-lineup)");
    if (!board) return;
    const lines = previewHost(board);
    if (!lines) return;
    // a line left in a place that is no longer the right one (career-ui drew its side panel later)
    board.querySelectorAll(".rv-mp").forEach((x) => x.parentElement !== lines && x.remove());
    const id = ctx.game.get("previewFx");
    if (id == null) return;
    const key = `${id}|${t(L("de", "en"))}`;
    const have = lines.querySelector(":scope > .rv-mp");
    if (have && have.dataset.key === key) return;
    if (pv && pv.board === board && pv.key === key) {
      if (!have && pv.data) drawPreview(lines, key, pv.data);
      return;
    }
    if (asking && asking.board === board && asking.key === key) return;
    asking = { board, key };
    ctx.invoke("preview", { fixtureId: id }).then(
      (data) => {
        asking = null;
        pv = { board, key, data };
        if (board.isConnected) drawPreview(lines, key, data);
      },
      () => {
        asking = null;
        pv = { board, key, data: null };
      }
    );
  }
  /** where the line goes: career-ui's form panel when it draws one, else the game's head lines (when they show) */
  function previewHost(board) {
    const side = board.querySelector(":scope > .cu-mp-form");
    if (side) return side;
    const lines = board.querySelector(".mp-head .mh-lines");
    if (lines && getComputedStyle(lines).display !== "none") return lines;
    return board.querySelector(".mp-head");
  }
  function drawPreview(lines, key, data) {
    const old = lines.querySelector(":scope > .rv-mp");
    if (old) old.remove();
    if (!data || !data.rivals || !data.rivals.length) return;
    const r = data.rivals.find((x) => x.level === "nemesis") || data.rivals[0];
    const text =
      r.level === "nemesis"
        ? t(L("Dein Erzfeind {name} spielt mit · Direktvergleich {w}:{l} · Druck: Kopf {d}", "Your nemesis {name} is playing · head-to-head {w}:{l} · pressure: head {d}"), { name: r.name, w: r.h2h.w, l: r.h2h.l, d: signed(data.effect.before) })
        : t(L("Dein Rivale {name} spielt mit · Direktvergleich {w}:{l} · Druck: Kopf {d}", "Your rival {name} is playing · head-to-head {w}:{l} · pressure: head {d}"), { name: r.name, w: r.h2h.w, l: r.h2h.l, d: signed(data.effect.before) });
    lines.append(h("div", { class: ["rv-mp", r.level], "data-key": key }, h("span", { class: "rv-mp-chip" }, t(LEVEL[r.level])), h("span", { class: "rv-mp-t" }, text)));
  }
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      try {
        previewSync();
      } catch (e) {
        ctx.log.warn("preview: " + (e && e.message));
      }
    });
  };
  const root = document.getElementById("office-root") || document.body;
  new MutationObserver(queue).observe(root, { childList: true, subtree: true });
  ctx.events.on("settings:changed", () => {
    pv = null;
    queue();
  });

  ctx.ui.addStyle(CSS);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.rivals = {
    view: async () => (lastView = await ctx.invoke("view")),
    LEVEL, BLOCK, reasonText, statusText, stateLine, day, signed, answerFlow, challengeFlow, playFlow, simFlow, reactFlow, shown: isPlayer,
  };
};

const CSS = `
.rv-page { display: block; }
.rv-note { color: var(--rlc-text-dim); font-size: 14px; margin: 0; }
.rv-faint { color: var(--rlc-text-faint); font-size: 12.5px; }
/* columns only as tall as their content (DESIGN.md: no long empty boxes) */
.rv-cols { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) minmax(0, .95fr); gap: 22px; align-items: start; }
.rv-cols.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
/* DESIGN.md cards; a long list scrolls inside its card, the page stays still */
.rv-panel { display: flex; flex-direction: column; min-width: 0; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 250px); min-height: 0; padding: 22px 16px 12px 30px; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.rv-panel-h { display: flex; align-items: center; gap: 10px; padding: 0 14px 8px 0; font-size: 19px; font-weight: 700; color: var(--rlc-text); }
.rv-count { min-width: 22px; height: 20px; padding: 0 7px; border-radius: 999px; background: rgba(255,255,255,.07); color: var(--rlc-text-dim); font-size: 12px; letter-spacing: 0; display: inline-flex; align-items: center; justify-content: center; }
.rv-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 0 14px 4px 0; display: flex; flex-direction: column; }
/* an empty part: one faint line */
.rv-empty { margin: 0; padding: 10px 0; color: var(--rlc-text-faint); font-size: 13.5px; line-height: 1.5; }
.rv-empty + .rv-empty { border-top: 1px solid var(--rlc-line); }
.rv-empty + .rv-empty.rv-ended { border-top: 0; padding-top: 0; }
.rv-scroll::-webkit-scrollbar, .rv-hc::-webkit-scrollbar { width: 8px; }
.rv-scroll::-webkit-scrollbar-track, .rv-hc::-webkit-scrollbar-track { background: transparent; }
.rv-scroll::-webkit-scrollbar-thumb, .rv-hc::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }
.rv-scroll::-webkit-scrollbar-button, .rv-hc::-webkit-scrollbar-button { display: none; height: 0; }
.rv-sub { margin: 12px 0 2px; padding-bottom: 6px; border-bottom: 1px solid var(--rlc-line); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); }

.rv-level { flex: none; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 750; letter-spacing: .08em; text-transform: uppercase; border: 1px solid rgba(255,255,255,.18); color: var(--rlc-text-dim); }
.rv-level.nemesis { border-color: rgba(229,180,83,.75); color: var(--rlc-gold); background: var(--rlc-gold-soft); }
.rv-level.rival { border-color: rgba(229,180,83,.35); color: var(--rlc-gold-2, #f0c873); }

.rv-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.rv-who b { font-size: 16px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rv-who small { color: var(--rlc-text-dim); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* entries are rows with a thin line between them, not cards in a card */
.rv-rival, .rv-ch, .rv-show { display: flex; flex-direction: column; gap: 9px; padding: 14px 0; border-top: 1px solid var(--rlc-line); }
.rv-scroll > .rv-rival:first-child, .rv-scroll > .rv-ch:first-child, .rv-scroll > .rv-show:first-child { border-top: 0; padding-top: 6px; }
.rv-rival-top, .rv-ch-top, .rv-show-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.rv-rels { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.rv-rel { display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; gap: 4px 8px; align-items: center; font-size: 12px; color: var(--rlc-text-faint); }
.rv-rel b { grid-row: 1; grid-column: 2; justify-self: end; font-size: 13px; color: var(--rlc-text); }
.rv-rel-bar { grid-column: 1 / -1; position: relative; height: 6px; border-radius: 3px; background: rgba(255,255,255,.07); overflow: hidden; }
.rv-rel-bar i { position: absolute; top: 0; bottom: 0; }
.rv-rel-bar i.neg { background: rgba(232,102,95,.8); border-radius: 3px 0 0 3px; }
.rv-rel-bar i.pos { background: var(--rlc-gold); border-radius: 0 3px 3px 0; }
.rv-rel-bar em { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: rgba(255,255,255,.25); }
.rv-why { display: flex; flex-wrap: wrap; gap: 6px; }
.rv-why span { padding: 3px 9px; border-radius: 999px; background: rgba(255,255,255,.06); color: var(--rlc-text-dim); font-size: 12px; }
.rv-facts { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12.5px; color: var(--rlc-text-faint); }
.rv-facts b { color: var(--rlc-text); font-weight: 650; }
.rv-last { font-size: 13px; color: var(--rlc-text-dim); }
.rv-last b { color: var(--rlc-text-dim); }
.rv-last b.won { color: var(--rlc-gold-2, #f0c873); }
.rv-calm { font-size: 12.5px; color: var(--rlc-gold-2, #f0c873); }
.rv-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }

/* waits for you: the gold line on the left, like your own row in a table */
.rv-ch.act { padding-left: 14px; box-shadow: inset 3px 0 0 var(--rlc-gold); }
.rv-ch-st { font-size: 13px; color: var(--rlc-text-dim); line-height: 1.4; }
.rv-closed { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--rlc-line); font-size: 13px; }
.rv-sub + .rv-closed { border-top: 0; }
.rv-closed span { color: var(--rlc-text-faint); white-space: nowrap; }

.rv-show-score { display: flex; flex-direction: column; align-items: flex-end; gap: 1px; }
.rv-show-score b { font-family: var(--rlc-font-num); font-size: 24px; line-height: 1; }
.rv-show-score small { font-size: 12px; color: var(--rlc-text-faint); }
.rv-show.won .rv-show-score b { color: var(--rlc-gold); }
.rv-show.lost .rv-show-score b { color: var(--rlc-text-dim); }
.rv-games { display: flex; flex-wrap: wrap; gap: 5px; }
.rv-games span { padding: 2px 8px; border-radius: 7px; background: rgba(255,255,255,.05); font-size: 12px; color: var(--rlc-text-faint); font-family: var(--rlc-font-num); }
.rv-games span.w { color: var(--rlc-text); background: rgba(229,180,83,.12); }

.rv-res { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 4px 0 12px; }
.rv-res-score { font-family: var(--rlc-font-num); font-size: 64px; font-weight: 700; line-height: 1; letter-spacing: .02em; }
.rv-res-score.won { color: var(--rlc-gold); }
.rv-res-score.lost { color: var(--rlc-text-dim); }
.rv-res-games { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
.rv-res-games span { padding: 3px 10px; border-radius: 8px; background: rgba(255,255,255,.05); font-size: 13px; color: var(--rlc-text-faint); }
.rv-res-games span.w { color: var(--rlc-text); background: rgba(229,180,83,.12); }
.rv-res-note { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--rlc-text-dim); }
.rv-res-fx { font-size: 14px; color: var(--rlc-text); font-weight: 600; }
.rv-res-ask { margin-top: 6px; font-size: 13px; color: var(--rlc-text-faint); text-transform: uppercase; letter-spacing: .08em; font-weight: 700; }
.rv-res-opts { padding: 0; }

.rv-hc { display: flex; flex-direction: column; gap: 10px; max-height: 340px; overflow: auto; padding: 4px; margin: -4px; } /* room for the focus ring */
.rv-hc-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--rlc-line); }
.rv-hc-riv { display: flex; flex-wrap: wrap; gap: 8px 14px; font-size: 13px; color: var(--rlc-text-dim); }
.rv-hc-riv > span { display: inline-flex; align-items: center; gap: 7px; }
.rv-hc > .rlc-btn { align-self: flex-start; }

@media (max-width: 1700px) {
  .rv-cols { grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr) minmax(0, .9fr); gap: 14px; }
  .rv-cols.two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .rv-rival, .rv-ch, .rv-show { gap: 8px; padding: 11px 0; }
  .rv-ch.act { padding-left: 13px; }
}
`;
