"use strict";

/**
 * What follows a match, as screens of this menu: the report of a match, the interview, and the result of a match that
 * is neither ranked nor the career's (a scrim, a showmatch). Each one stands alone over whatever is there, like the
 * found match and the ranked result; the plugin it belongs to says what happened and what a press does.
 */
module.exports = function activate(ctx) {
  const ig = ctx.ig;
  if (!ig || !ig.clear) return;
  const { h, L, t, text } = ig;

  /** a whole screen in a window of its own; draw(el, close) fills it, again on redraw() */
  function screen(o) {
    /** @type {any} */ let el = null;
    const fill = () => {
      el.replaceChildren();
      o.draw(el, (v) => ov.close(v == null ? null : v));
    };
    const ov = ctx.ui.overlay({
      kind: "full",
      title: "",
      dismiss: true,
      render: (body) => {
        ig.clear(body);
        el = h("div", { class: ["ig-lay ig-screen", o.cls] });
        body.append(el);
        // drawn once the handle is there: a button may close at once
        Promise.resolve().then(fill);
      },
      onClose: o.onClose,
    });
    if (o.shot) ig.shot(o.shot, o.shot === "won" ? { in: true } : null);
    return { close: (v) => ov.close(v), redraw: () => (el.classList.add("still"), fill(), ctx.input.pointer || ctx.focus.ensure()) };
  }

  // ------------------------------------------------------------------ a scrim, a showmatch

  /** @param {{ kicker: any, won: boolean, mine?: string, theirs: string, score: any[], games: any[][], lines?: any[], ask?: any,
   *   options?: { value: string, label: any, hint?: any }[], done?: (value: any) => void }} o */
  function duel(o) {
    ig.feel(o.won ? "won" : "lost");
    const games = (o.games || []).map((g, i) => h("div", { class: g[0] > g[1] ? "w" : "l" }, h("small", null, t(L("Spiel {n}", "Game {n}"), { n: i + 1 })), h("b", null, `${g[0]}:${g[1]}`), g[2] ? h("em", null, t(L("n.V.", "OT"))) : null));
    screen({
      shot: o.won ? "won" : "lost",
      cls: ["r a-duel", o.won ? "won" : "lost"],
      onClose: (v) => o.done && o.done(v),
      draw(el, close) {
        el.append(
          h(
            "div",
            { class: "r-top" },
            h("span", null, text(o.kicker)),
            h("h1", null, t(o.won ? L("Sieg", "Victory") : L("Niederlage", "Defeat"))),
            h("div", { class: "r-score" }, h("span", null, o.mine || t(L("Du", "You"))), h("b", { class: "blue" }, String(o.score[0])), h("i", null, "–"), h("b", { class: "orange" }, String(o.score[1])), h("span", null, o.theirs))
          ),
          h("div", { class: "a-mid" }, games.length > 1 ? h("div", { class: "a-games" }, games) : null, (o.lines || []).filter(Boolean).length ? h("div", { class: "g-panel g-glass" }, o.lines.filter(Boolean).map((x) => ig.line(x))) : null),
          h(
            "div",
            { class: "a-end" },
            o.ask ? h("b", null, text(o.ask)) : null,
            h("div", null, (o.options || [{ value: "", label: L("Weiter", "Continue") }]).map((x, i) => h("button", { class: "g-card g-glass a-opt", "data-focus-key": "after/" + (x.value || "go"), "data-focus-default": i ? null : "1", onclick: () => close(x.value) }, h("b", null, text(x.label)), x.hint ? h("small", null, text(x.hint)) : null)))
          )
        );
      },
    });
  }

  // ------------------------------------------------------------------ the interview

  /** @param {{ title: any, intro: string, questions: { text: string, answers: { tone: string, text: string }[] }[], tone: (x: string) => string,
   *   send: (tones: string[]) => Promise<any>, skip: () => void, rows: (r: any) => any[][] }} o */
  function interview(o) {
    const tones = /** @type {string[]} */ ([]);
    let end = /** @type {any} */ (null);
    let busy = false;
    let over = false;
    const s = screen({
      shot: "page",
      cls: "a-talk",
      // closed without an answer: asked again from the panel, "no interview" is a button
      draw(el, close) {
        el.append(ig.head(L("Interview", "Interview"), text(o.title), () => close(null), end ? L("Fertig", "Done") : L("Später", "Later")));
        if (end) {
          const rows = o.rows(end);
          el.append(
            h("div", { class: "g-left" }, ig.panel(L("Das Zitat, das hängen bleibt", "The quote that sticks"), h("p", { class: "a-quote" }, `«${end.quote}»`)), end.post ? ig.panel("Y", ig.line(end.post)) : null, ig.btn2("after/done", "check", L("Weiter", "Continue"), () => close(null))),
            rows.length ? h("div", { class: "g-right" }, ig.panel(L("Wie es ankam", "How it went down"), ig.kv(rows))) : null
          );
          return;
        }
        const i = tones.length;
        const q = o.questions[i];
        el.append(
          h(
            "div",
            { class: "g-left" },
            ig.panel(t(L("Frage {i} von {n}", "Question {i} of {n}"), { i: i + 1, n: o.questions.length }), h("p", { class: "a-quote" }, q.text)),
            h("div", { class: "g-cards g-rows" }, q.answers.map((a, k) => h("button", { class: "g-row a-say", style: { "--i": k }, "data-focus-key": `after/${i}/${a.tone}`, "data-focus-default": k ? null : "1", onclick: () => pick(a.tone) }, h("span", { class: "g-txt" }, h("small", null, o.tone(a.tone)), h("b", null, `«${a.text}»`)))))
          ),
          h("div", { class: "g-right" }, ig.panel(null, ig.line(o.intro)), ig.btn2("after/skip", "close", L("Kein Interview", "No interview"), () => (o.skip(), close(null))))
        );
      },
      onClose: () => (over = true),
    });
    async function pick(tone) {
      if (busy || end) return;
      tones.push(tone);
      if (tones.length < o.questions.length) return s.redraw();
      busy = true;
      const r = await o.send(tones).catch(() => null);
      busy = false;
      if (over) return;
      if (!r || !r.ok) {
        ctx.ui.toast((r && r.error) || t(L("Das hat nicht geklappt.", "That did not work.")), "error");
        return s.close(null);
      }
      end = r;
      s.redraw();
    }
  }

  // ------------------------------------------------------------------ the report of a match

  /** @param {any} rep @param {{ field: any, numbers: { value: any, label: any }[], thirds: number[] }} x */
  function report(rep, x) {
    const [a, b] = rep.team === 1 ? [rep.score[1], rep.score[0]] : rep.score;
    const word = a > b ? L("Sieg", "Win") : a < b ? L("Niederlage", "Loss") : L("Unentschieden", "Draw");
    const won = rep.score[0] === rep.score[1] ? -1 : rep.score[0] > rep.score[1] ? 0 : 1;
    const best = (rep.players || []).filter((p) => p.team === won).sort((p, q) => q.score - p.score)[0];
    const mine = rep.team === 1 ? 1 : 0;
    const col = (l, w) => ({ label: l, w: w || "62px" });
    const team = (n) =>
      ig.panel(
        n === mine ? L("Dein Team", "Your team") : L("Gegner", "Opponents"),
        ig.table(
          [{ label: L("Spieler", "Player"), left: true }, col(L("Pkt", "Pts"), "74px"), col(L("Tore", "G")), col(L("Vorl.", "A")), col(L("Par.", "Sv")), col(L("Sch.", "Sh"))],
          (rep.players || []).filter((p) => p.team === n).sort((p, q) => q.score - p.score).map((p) => ({ me: p.you, cells: [h("span", { class: "a-name" }, p.name || "?", p === best ? ig.tag("MVP") : null), p.score, p.goals, p.assists, p.saves, p.shots].map((c) => (typeof c === "number" ? String(c) : c)) }))
        )
      );
    const names = [L("Abwehr", "Defence"), L("Mitte", "Midfield"), L("Angriff", "Attack")];
    screen({
      shot: "page",
      cls: "a-rep",
      draw(el, close) {
        el.append(
          ig.head(L("Match-Bericht", "Match report"), `${(rep.career && rep.career.team) || t(L("Dein Spiel", "Your match"))}  ·  ${t(word)} ${a}:${b}${rep.overtime ? " " + t(L("n.V.", "OT")) : ""}`, () => close(null), L("Zurück", "Back")),
          h("div", { class: "g-left a-field" }, x.field ? h("div", { class: "g-panel g-glass" }, h("span", { class: "g-k" }, t(L("Wo du warst", "Where you were"))), x.field) : null),
          h(
            "div",
            { class: "a-nums" },
            ig.panel(null, ig.big(x.numbers)),
            ig.panel(null, x.thirds.map((v, i) => ig.meter(names[i], v / 100, null))),
          ),
          h("div", { class: "g-right a-board" }, team(mine), team(1 - mine), ig.btn2("after/done", "check", L("Fertig", "Done"), () => close(null)))
        );
      },
    });
  }

  RLC.ingame = Object.assign(RLC.ingame || {}, { duel, interview, report });
};
