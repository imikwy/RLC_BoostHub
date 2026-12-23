"use strict";
/**
 * Match report (window): the screen after a match. The result big, the user's heatmap on the field (own goal at the
 * bottom, like a football heatmap), the user's numbers, and the scoreboard of both teams with the MVP.
 */
module.exports = function activate(ctx) {
  const ui = ctx.ui;
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);

  ui.addStyle(`
    .mr { display: grid; grid-template-columns: minmax(250px, 300px) 1fr; gap: 22px; align-items: start; }
    .mr-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 18px; padding: 4px 2px 10px; border-bottom: 1px solid var(--rlc-line-1); }
    .mr-res { font: 900 40px/1 var(--rlc-font-num); letter-spacing: .04em; }
    .mr-res.win { color: var(--rlc-ok); } .mr-res.loss { color: var(--rlc-bad); } .mr-res.draw { color: var(--rlc-text-dim); }
    .mr-score { display: flex; align-items: center; gap: 10px; font: 800 34px/1 var(--rlc-font-num); margin-left: auto; }
    .mr-score .b { color: #4aa3ff; } .mr-score .o { color: #ff9a3c; } .mr-score .sep { color: var(--rlc-text-faint); font-weight: 600; }
    .mr-ot { font: 700 12px var(--rlc-font-num); padding: 3px 8px; border-radius: 999px; background: rgba(229,180,83,.16); color: var(--rlc-gold-2); letter-spacing: .08em; }
    .mr-field { position: relative; border-radius: 16px; overflow: hidden; background: linear-gradient(180deg, #0f2a1c, #0b2016); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08), 0 10px 30px rgba(0,0,0,.35); }
    .mr-field canvas { display: block; width: 100%; height: auto; }
    .mr-field .lab { position: absolute; left: 0; right: 0; text-align: center; font: 700 10.5px var(--rlc-font-num); letter-spacing: .14em; color: rgba(255,255,255,.55); text-transform: uppercase; }
    .mr-field .lab.top { top: 8px; } .mr-field .lab.bot { bottom: 8px; }
    .mr-side { display: flex; flex-direction: column; gap: 16px; }
    .mr-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
    .mr-tile { padding: 12px 14px; border-radius: 14px; background: rgba(255,255,255,.04); border: 1px solid var(--rlc-line-1); }
    .mr-tile b { display: block; font: 800 24px/1.1 var(--rlc-font-num); color: var(--rlc-text); }
    .mr-tile small { display: block; margin-top: 4px; font-size: 11.5px; color: var(--rlc-text-dim); letter-spacing: .02em; }
    .mr-thirds { display: flex; height: 26px; border-radius: 999px; overflow: hidden; background: rgba(255,255,255,.05); }
    .mr-thirds span { display: flex; align-items: center; justify-content: center; font: 700 11px var(--rlc-font-num); color: rgba(0,0,0,.75); min-width: 0; white-space: nowrap; overflow: hidden; }
    .mr-thirds .d { background: #4aa3ff; } .mr-thirds .m { background: #c9cfd8; } .mr-thirds .a { background: var(--rlc-gold); }
    .mr-thirds-l { display: flex; justify-content: space-between; margin-top: 6px; font-size: 11.5px; color: var(--rlc-text-dim); }
    .mr-board { display: grid; gap: 12px; }
    .mr-team { border-radius: 14px; overflow: hidden; border: 1px solid var(--rlc-line-1); }
    .mr-team.b { box-shadow: inset 4px 0 0 #4aa3ff; } .mr-team.o { box-shadow: inset 4px 0 0 #ff9a3c; }
    .mr-row { display: grid; grid-template-columns: 1fr repeat(5, 54px); align-items: center; padding: 8px 14px 8px 18px; font-size: 13.5px; }
    .mr-row.hd { font: 700 10.5px var(--rlc-font-num); letter-spacing: .1em; color: var(--rlc-text-faint); text-transform: uppercase; background: rgba(255,255,255,.03); }
    .mr-row > span:not(:first-child) { text-align: right; font-family: var(--rlc-font-num); font-weight: 700; }
    .mr-row.you { background: rgba(229,180,83,.10); }
    .mr-row .nm { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .mr-row .nm b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mr-tag { font: 700 9.5px var(--rlc-font-num); letter-spacing: .08em; padding: 2px 6px; border-radius: 6px; background: rgba(255,255,255,.08); color: var(--rlc-text-dim); }
    .mr-tag.mvp { background: var(--rlc-gold); color: #1a1206; }
    .mr-tag.you { background: rgba(229,180,83,.25); color: var(--rlc-gold-2); }
    @keyframes mr-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    .mr > * { animation: mr-in .35s ease both; } .mr > *:nth-child(2) { animation-delay: .06s; } .mr > *:nth-child(3) { animation-delay: .12s; }
  `);

  const kmh = (uu) => Math.round(Number(uu || 0) * 0.036);

  /** the field and the heat on it: own goal at the bottom */
  function heatField(heat) {
    const W = 300, H = 400;
    const c = h("canvas", { width: W * 2, height: H * 2 });
    const g = c.getContext("2d");
    if (!g) return h("div", { class: "mr-field" }, c);
    g.scale(2, 2);
    // the pitch lines
    g.strokeStyle = "rgba(255,255,255,.22)";
    g.lineWidth = 1.5;
    const pad = 14;
    g.strokeRect(pad, pad, W - 2 * pad, H - 2 * pad);
    g.beginPath();
    g.moveTo(pad, H / 2);
    g.lineTo(W - pad, H / 2);
    g.stroke();
    g.beginPath();
    g.arc(W / 2, H / 2, 38, 0, Math.PI * 2);
    g.stroke();
    // the goals and their boxes
    const gw = 86, gb = 40;
    g.strokeRect(W / 2 - gw, pad, gw * 2, gb);
    g.strokeRect(W / 2 - gw, H - pad - gb, gw * 2, gb);
    g.fillStyle = "rgba(255,154,60,.35)";
    g.fillRect(W / 2 - 46, pad - 6, 92, 6);
    g.fillStyle = "rgba(74,163,255,.35)";
    g.fillRect(W / 2 - 46, H - pad, 92, 6);
    // the heat: the grid smoothed, coloured cold to hot (only where the car really was), drawn soft onto the field
    const cols = heat.cols || 24, rows = heat.rows || 32, grid = heat.grid || [];
    let v = grid.slice();
    for (let pass = 0; pass < 2; pass++) {
      const out = new Array(v.length).fill(0);
      for (let r = 0; r < rows; r++)
        for (let col = 0; col < cols; col++) {
          let sum = 0, wsum = 0;
          for (let dr = -1; dr <= 1; dr++)
            for (let dc = -1; dc <= 1; dc++) {
              const rr = r + dr, cc = col + dc;
              if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
              const w = dr === 0 && dc === 0 ? 4 : dr === 0 || dc === 0 ? 2 : 1;
              sum += (v[rr * cols + cc] || 0) * w;
              wsum += w;
            }
          out[r * cols + col] = sum / wsum;
        }
      v = out;
    }
    const max = Math.max(1e-6, ...v);
    const stops = [[0, [40, 90, 255]], [0.35, [40, 220, 160]], [0.6, [255, 225, 60]], [0.85, [255, 120, 40]], [1, [255, 40, 40]]];
    const colour = (k) => {
      for (let i = 1; i < stops.length; i++)
        if (k <= stops[i][0]) {
          const [a, ca] = stops[i - 1], [b, cb] = stops[i];
          const f = (k - a) / (b - a);
          return ca.map((x, n) => Math.round(x + (cb[n] - x) * f));
        }
      return stops[stops.length - 1][1];
    };
    const off = document.createElement("canvas");
    off.width = cols;
    off.height = rows;
    const og = off.getContext("2d");
    if (og) {
      const img = og.createImageData(cols, rows);
      for (let r = 0; r < rows; r++)
        for (let col = 0; col < cols; col++) {
          const k = v[r * cols + col] / max;
          const y = rows - 1 - r; // row 0 (own goal) at the bottom
          const o = (y * cols + col) * 4;
          if (k < 0.06) continue; // barely there: the pitch shows
          const [cr, cg, cb] = colour(k);
          img.data[o] = cr;
          img.data[o + 1] = cg;
          img.data[o + 2] = cb;
          img.data[o + 3] = Math.round(255 * Math.min(0.85, 0.18 + 0.75 * k));
        }
      og.putImageData(img, 0, 0);
      g.save();
      g.imageSmoothingEnabled = true;
      g.filter = "blur(7px)";
      g.drawImage(off, pad, pad, W - 2 * pad, H - 2 * pad);
      g.restore();
    }
    // the lines once more over the heat, faint
    g.strokeStyle = "rgba(255,255,255,.18)";
    g.strokeRect(pad, pad, W - 2 * pad, H - 2 * pad);
    g.beginPath();
    g.moveTo(pad, H / 2);
    g.lineTo(W - pad, H / 2);
    g.stroke();
    return h("div", { class: "mr-field" }, c, h("div", { class: "lab top" }, t("Ihr Tor", "Their goal")), h("div", { class: "lab bot" }, t("Dein Tor", "Your goal")));
  }

  function tile(value, label) {
    return h("div", { class: "mr-tile" }, h("b", null, value), h("small", null, label));
  }

  function board(rep) {
    const ps = rep.players || [];
    const won = rep.score[0] > rep.score[1] ? 0 : rep.score[1] > rep.score[0] ? 1 : -1;
    const winners = ps.filter((p) => p.team === won);
    const mvp = winners.length ? winners.reduce((a, b) => (b.score > a.score ? b : a)) : null;
    const team = (n) => {
      const rows = ps.filter((p) => p.team === n).sort((a, b) => b.score - a.score);
      return h(
        "div",
        { class: ["mr-team", n === 0 ? "b" : "o"] },
        h("div", { class: "mr-row hd" }, h("span", null, n === 0 ? t("Blau", "Blue") : t("Orange", "Orange")), h("span", null, t("Pkt", "Pts")), h("span", null, t("Tore", "G")), h("span", null, t("Vorl.", "A")), h("span", null, t("Par.", "Sv")), h("span", null, t("Sch.", "Sh"))),
        rows.map((p) =>
          h(
            "div",
            { class: ["mr-row", p.you ? "you" : ""] },
            h("span", { class: "nm" }, h("b", null, p.name || "?"), p === mvp ? h("span", { class: "mr-tag mvp" }, "MVP") : null, p.you ? h("span", { class: "mr-tag you" }, t("DU", "YOU")) : null, p.bot ? h("span", { class: "mr-tag" }, "BOT") : null),
            h("span", null, String(p.score)),
            h("span", null, String(p.goals)),
            h("span", null, String(p.assists)),
            h("span", null, String(p.saves)),
            h("span", null, String(p.shots))
          )
        )
      );
    };
    return h("div", { class: "mr-board" }, team(0), team(1));
  }

  function render(body, rep) {
    const mine = rep.team === 1 ? rep.score[1] - rep.score[0] : rep.score[0] - rep.score[1];
    const res = mine > 0 ? ["win", t("SIEG", "WIN")] : mine < 0 ? ["loss", t("NIEDERLAGE", "LOSS")] : ["draw", t("UNENTSCHIEDEN", "DRAW")];
    const heat = rep.heat || {};
    const th = heat.thirds && heat.thirds.length === 3 ? heat.thirds : [0, 0, 0];
    body.append(
      h(
        "div",
        { class: "mr" },
        h(
          "div",
          { class: "mr-head" },
          h("span", { class: ["mr-res", res[0]] }, res[1]),
          rep.overtime ? h("span", { class: "mr-ot" }, t("VERLÄNGERUNG", "OVERTIME")) : null,
          h("span", { class: "mr-score" }, h("span", { class: "b" }, String(rep.score[0])), h("span", { class: "sep" }, ":"), h("span", { class: "o" }, String(rep.score[1])))
        ),
        heatField(heat),
        h(
          "div",
          { class: "mr-side" },
          h(
            "div",
            { class: "mr-tiles" },
            tile(`${kmh(heat.avgSpeed)}`, t("Ø km/h", "avg km/h")),
            tile(`${heat.supersonicPct || 0}%`, t("Überschall", "Supersonic")),
            tile(`${heat.airPct || 0}%`, t("in der Luft", "in the air")),
            tile(heat.boostAvg == null ? "–" : `${heat.boostAvg}`, t("Ø Boost", "avg boost"))
          ),
          h(
            "div",
            null,
            h("div", { class: "mr-thirds" }, h("span", { class: "d", style: { width: `${th[0]}%` } }, th[0] >= 12 ? `${th[0]}%` : ""), h("span", { class: "m", style: { width: `${th[1]}%` } }, th[1] >= 12 ? `${th[1]}%` : ""), h("span", { class: "a", style: { width: `${th[2]}%` } }, th[2] >= 12 ? `${th[2]}%` : "")),
            h("div", { class: "mr-thirds-l" }, h("span", null, t("Abwehr", "Defence")), h("span", null, t("Mitte", "Midfield")), h("span", null, t("Angriff", "Attack")))
          ),
          board(rep)
        )
      )
    );
  }

  let shown = null;
  async function open(id, again) {
    const rep = await ctx.invoke(id ? "get" : "last", id ? { id } : undefined).catch(() => null);
    if (!rep || (shown === rep.id && !again)) return;
    shown = rep.id;
    const heat = rep.heat || {};
    if (typeof RLC !== "undefined" && RLC.ingame && RLC.ingame.report)
      return RLC.ingame.report(rep, {
        field: heatField(heat),
        numbers: [
          { label: t("Ø km/h", "avg km/h"), value: kmh(heat.avgSpeed) },
          { label: t("Überschall", "Supersonic"), value: `${heat.supersonicPct || 0}%` },
          { label: t("in der Luft", "in the air"), value: `${heat.airPct || 0}%` },
          { label: t("Ø Boost", "avg boost"), value: heat.boostAvg == null ? "–" : String(heat.boostAvg) },
        ],
        thirds: heat.thirds && heat.thirds.length === 3 ? heat.thirds : [0, 0, 0],
      });
    ui.overlay({ kind: "wide", kicker: L("Match-Bericht", "Match report"), title: rep.career && rep.career.team ? rep.career.team : L("Dein Spiel", "Your match"), dismiss: true, render: (body) => render(body, rep) });
  }

  // the menu inside Rocket League has a result screen of its own with a button for this (ingame/ui/result.js, match.js)
  RLC.matchReport = { at: 0, id: null, open: () => open(RLC.matchReport.id, true) };

  ctx.on("report", (m) => {
    RLC.matchReport.at = Date.now();
    RLC.matchReport.id = m && m.id;
    if (RLC.ingame) return;
    if (m && m.auto) return open(m.id);
    if (ui.notify) ui.notify({ kicker: L("Match-Bericht", "Match report"), title: L("Dein Spiel ist ausgewertet", "Your match is ready"), action: { label: L("Ansehen", "View"), run: () => open(m && m.id) }, timeout: 15000 });
  });
  // other plugins (ranked's result, the career's match screen) can open the last one
  if (ctx.services && typeof ctx.services.provide === "function") ctx.services.provide("match-report", { open: (id) => open(id) });
};
