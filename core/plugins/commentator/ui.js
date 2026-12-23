"use strict";

/**
 * Commentator (window part): the casters' lines in the side panel ("Commentary": the live match, then the last
 * one with its recap) and the interview after a match: a notice "Post-match interview" opens the interview on
 * stage, one question after the other, three answers each; at the end what it did.
 * Without a side panel (an older BoostHub) the same view is a page under Career.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const ui = ctx.ui;
  const t = (de, en, vars) => ctx.t({ de, en }, vars);
  const L = (de, en) => ({ de, en });
  const TAB = "commentator.feed";
  const TONE = { humble: L("Bescheiden", "Humble"), confident: L("Selbstbewusst", "Confident"), cocky: L("Grossspurig", "Cocky") };

  let host = null; // the drawn panel (live lines are added to it)
  let view = null;

  async function load() {
    try {
      const r = await ctx.invoke("view", {});
      view = r && r.ok ? r : null;
    } catch (e) {
      view = null;
    }
    return view;
  }

  /** one caster line: who speaks (play-by-play or the analyst), what */
  const lineEl = (l) => h("div", { class: ["cmt-line", `cmt-${l.who}`, l.kind === "recap" && "cmt-recap"] }, h("span", { class: "cmt-who" }, l.name), h("span", { class: "cmt-text" }, l.text));

  function interviewCard(p) {
    return kit.card({
      className: "cmt-iv-card",
      kicker: t("Interview", "Interview"),
      title: p.title ? t("Auf der Bühne nach dem Titel", "On stage after the title") : t("Interview nach dem Spiel", "Post-match interview"),
      body: [h("p", { class: "cmt-dim" }, `${p.opp} · ${p.score} · ${p.intro}`)],
      actions: [kit.button(L("Antworten", "Answer"), { kind: "gold", key: `${TAB}/answer`, onClick: () => openInterview(p) })],
    });
  }

  async function draw(el) {
    host = el;
    el.textContent = "";
    const box = h("div", { class: "cmt-root" }, h("div", { class: "cmt-dim" }, t("Wird geladen …", "Loading …")));
    el.append(box);
    const v = await load();
    if (!box.isConnected) return;
    box.textContent = "";
    if (!v) {
      box.append(kit.empty({ size: "inline", text: t("Keine Karriere geladen.", "No career loaded.") }));
      return;
    }
    if (v.pending) box.append(interviewCard(v.pending));
    const feed = v.live || v.last;
    if (!v.on) box.append(h("p", { class: "cmt-dim" }, t("Der Kommentar ist in den Einstellungen aus.", "The commentary is off in the settings.")));
    if (feed && feed.lines.length) {
      box.append(
        h("div", { class: "cmt-head" }, h("b", null, feed.title), v.live ? h("span", { class: "cmt-live" }, "LIVE") : h("span", { class: "cmt-dim" }, t("Letztes Spiel", "Last match"))),
        h("div", { class: "cmt-lines" }, feed.lines.map(lineEl))
      );
    } else if (v.on) {
      box.append(kit.empty({ size: "inline", text: t("Der Kommentar beginnt mit deinem nächsten Spiel in Rocket League.", "The commentary starts with your next match in Rocket League.") }));
    }
    if (v.on && !v.inGame) box.append(h("p", { class: "cmt-dim cmt-note" }, t("In Rocket League selbst zeigt unser BakkesMod-Plugin den Kommentar mit einem kommenden Update; bis dahin steht er hier.", "In Rocket League itself our BakkesMod plugin shows the commentary with a coming update; until then it is here.")));
  }

  // new lines while the panel is open: added at once
  ctx.on("lines", (p) => {
    const list = host && host.isConnected ? host.querySelector(".cmt-lines") : null;
    if (list && p && Array.isArray(p.lines)) {
      list.append(...p.lines.map(lineEl));
      list.scrollTop = list.scrollHeight;
    } else if (host && host.isConnected) void draw(host);
    if (typeof ui.update === "function") ui.update();
  });

  // ------------------------------------------------------------------ the interview

  function openInterview(p) {
    const title = p.title ? t("{event}: auf der Bühne", "{event}: on stage", { event: p.title }) : t("Nach dem Spiel gegen {opp}", "After the game against {opp}", { opp: p.opp });
    const redrawn = (x) => (host && host.isConnected && void draw(host), x);
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.interview)
      return RLC.ingame.interview({
        title,
        intro: p.intro,
        questions: p.questions,
        tone: (x) => t(TONE[x].de, TONE[x].en),
        send: (tones) => ctx.invoke("answer", { id: p.id, tones }).then(redrawn),
        skip: () => void ctx.invoke("skip", { id: p.id }).then(redrawn),
        rows: (r) => rowsOf(r.effects || {}),
      });
    const tones = [];
    let result = null;
    let busy = false;
    const o = ui.overlay({
      kind: "wide",
      kicker: t("Interview", "Interview"),
      title,
      render(body) {
        body.textContent = "";
        body.append(h("p", { class: "cmt-dim" }, p.intro));
        if (result) {
          body.append(resultEl(result));
          return;
        }
        const i = tones.length;
        const q = p.questions[i];
        body.append(
          h("div", { class: "cmt-step cmt-dim" }, t("Frage {i} von {n}", "Question {i} of {n}", { i: i + 1, n: p.questions.length })),
          h("h3", { class: "cmt-q" }, q.text),
          h(
            "div",
            { class: "cmt-answers" },
            q.answers.map((a) =>
              h(
                "button",
                { class: ["cmt-answer", `cmt-${a.tone}`], "data-focus-key": `${TAB}/iv/${i}/${a.tone}`, onclick: () => void pick(a.tone, body) },
                h("small", null, t(TONE[a.tone].de, TONE[a.tone].en)),
                h("span", null, `«${a.text}»`)
              )
            )
          )
        );
      },
      buttons: [{ label: L("Kein Interview", "No interview"), onClick: () => void ctx.invoke("skip", { id: p.id }).then(() => host && host.isConnected && draw(host)) }],
    });
    async function pick(tone, body) {
      if (busy) return;
      tones.push(tone);
      if (tones.length < p.questions.length) {
        o.update ? o.update() : o.def && o.def.render(body);
        return;
      }
      busy = true;
      try {
        const r = await ctx.invoke("answer", { id: p.id, tones });
        if (!r || !r.ok) {
          ui.toast((r && r.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
          if (o.close) o.close();
          return;
        }
        result = r;
        if (o.update) o.update();
        else {
          body.textContent = "";
          body.append(resultEl(r));
        }
        if (host && host.isConnected) void draw(host);
      } finally {
        busy = false;
      }
    }
    return o;
  }

  /** what the interview did, in plain words */
  function rowsOf(fx) {
    const word = (n) => (n > 0 ? t("besser", "better") : t("schlechter", "worse"));
    const rows = [];
    if (fx.fans) rows.push([L("Fans", "Fans"), `${fx.fans > 0 ? "+" : ""}${fx.fans} (${word(fx.fans)})`]);
    if (fx.team) rows.push([L("Team-Stimmung", "Team mood"), `${fx.team > 0 ? "+" : ""}${fx.team}`]);
    if (fx.coach) rows.push([L("Coach / Vorstand", "Coach / board"), `${fx.coach > 0 ? "+" : ""}${fx.coach}`]);
    if (fx.rival) rows.push([L("Gegner", "Opponents"), `${fx.rival > 0 ? "+" : ""}${fx.rival}`]);
    return rows;
  }
  function resultEl(r) {
    const rows = rowsOf(r.effects || {});
    return h(
      "div",
      { class: "cmt-result" },
      h("p", null, t("Das Zitat, das hängen bleibt:", "The quote that sticks:"), " ", h("b", null, `«${r.quote}»`)),
      rows.length ? kit.kv(rows) : null,
      r.post ? h("p", { class: "cmt-post" }, h("span", { class: "cmt-dim" }, "Y · "), r.post) : null
    );
  }

  ctx.on("interview", (p) => {
    if (!p || !p.questions) return;
    ui.notify({
      kicker: t("Interview", "Interview"),
      title: p.title ? t("Auf die Bühne: {event}", "On stage: {event}", { event: p.title }) : t("Interview nach dem Spiel", "Post-match interview"),
      text: `${p.opp} · ${p.score}`,
      action: { label: L("Antworten", "Answer"), run: () => openInterview(p) },
    });
    if (host && host.isConnected) void draw(host);
    if (typeof ui.update === "function") ui.update();
  });

  // ------------------------------------------------------------------ where it lives

  const snap = () => (typeof ctx.snapshot === "function" ? ctx.snapshot() : null) || {};
  const def = {
    id: TAB,
    order: 60,
    icon: "chat",
    title: L("Kommentar", "Commentary"),
    subtitle: L("Die Caster live und das Interview nach dem Spiel", "The casters live and the post-match interview"),
    // in the menu inside Rocket League only while an interview waits
    visible: () => !(RLC.ingame && RLC.ingame.club) || !!snap().pending || ui.sideTab === TAB,
    badge: () => (snap().pending ? 1 : 0),
    render: (el) => void draw(el),
  };
  if (typeof ui.addSideTab === "function") ui.addSideTab(def);
  else ui.addTab({ ...def, section: "career" });

  ui.addStyle(`
    .cmt-root { display: flex; flex-direction: column; gap: 12px; }
    .cmt-dim { color: var(--rlc-dim); }
    .cmt-note { font-size: 12px; }
    .cmt-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .cmt-live { background: var(--rlc-bad); color: #fff; font-weight: 800; font-size: 11px; letter-spacing: .06em; padding: 2px 8px; border-radius: 6px; }
    .cmt-lines { display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 320px); overflow: auto; }
    .cmt-line { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 10px; background: var(--rlc-surface-2); border-left: 3px solid var(--rlc-gold); }
    .cmt-line.cmt-color { border-left-color: var(--rlc-line); }
    .cmt-line.cmt-recap { opacity: .85; }
    .cmt-who { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--rlc-dim); }
    .cmt-text { line-height: 1.4; }
    .cmt-q { margin: 8px 0 14px; font-size: 22px; line-height: 1.3; }
    .cmt-answers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .cmt-answer { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 14px; border-radius: 12px; border: 1px solid var(--rlc-line); background: var(--rlc-surface-2); color: inherit; cursor: pointer; font: inherit; line-height: 1.4; }
    .cmt-answer:hover, .cmt-answer:focus-visible { border-color: var(--rlc-gold); }
    .cmt-answer small { text-transform: uppercase; letter-spacing: .06em; color: var(--rlc-dim); font-size: 11px; }
    .cmt-answer.cmt-cocky small { color: var(--rlc-bad); }
    .cmt-answer.cmt-humble small { color: var(--rlc-ok); }
    .cmt-result { display: flex; flex-direction: column; gap: 10px; }
    .cmt-post { padding: 10px 12px; border-radius: 10px; background: var(--rlc-surface-2); }
    @media (max-width: 900px) { .cmt-answers { grid-template-columns: 1fr; } }
  `);
};
