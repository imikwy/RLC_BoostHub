"use strict";

/**
 * What opens over a page: a player, a rival, a played cup, a 6Mans series. The page underneath keeps its place, so
 * closing one of them returns to exactly where it was opened.
 */

module.exports = function person(ctx) {
  const road = ctx.road;
  const { h, L, t, kit, X, fmtNum, money, fmtDay, fmtDateShort, signed, avatarEl, roleClassOf, rankLabelOfMmr, rankIconUrlForMmr, act, nameBtn, tierTag } = road;

  const open = (kicker, title, render, wide = false) => ctx.ui.overlay({ kind: wide ? "wide" : "popup", className: "rp-ov", kicker: X(kicker), title: X(title), render: (body) => body.append(h("div", { class: "rp-ov-b" }, render())), buttons: [{ label: L("Schliessen", "Close"), kind: "secondary" }] });

  const UNIT = { pts: L("Punkte", "pts"), MMR: "MMR" };
  const RESULT = { 1: ["up", L("gut", "good")], 0: ["", L("gleich", "even")], "-1": ["down", L("schlecht", "bad")] };
  /** one line per session: the number always with its unit, and why the evening ended */
  function sessionRows(list, limit = 6) {
    if (!list?.length) return [road.note(L("Noch keine Spiele. Nach dem nächsten Tag steht hier, was gespielt wurde.", "No games yet. After the next day this shows what was played."))];
    return list.slice(0, limit).map((s) => {
      const what = String(s.kind || "").replace(/^RL6Mans/, "6Mans");
      return h(
        "div",
        { class: "rp-sess" },
        h("span", { class: "num dim" }, fmtDay(s.date)),
        h("div", null, h("b", null, X(what)), h("small", null, s.why ? X(s.why) : s.stage ? X(s.stage) : s.note || "")),
        h("span", { class: "num" }, s.result ? X(String(s.result).replace(/^(\d+)W-(\d+)L$/, "$1–$2").replace("-", "–")) : ""),
        s.delta != null ? h("b", { class: ["num", RESULT[Math.sign(s.delta)][0]] }, `${signed(s.delta)} ${X(UNIT[s.unit] || s.unit || "")}`) : h("b", { class: ["num", RESULT[s.good]?.[0]] }, s.place ? t(L(`Platz ${s.place}`, `Place ${s.place}`)) : X(s.good > 0 ? L("Gewonnen", "Won") : L("Ausgeschieden", "Knocked out")))
      );
    });
  }

  // ------------------------------------------------------------------ a player

  /** everything the career knows about somebody, from the same places the pages read */
  function facts(name) {
    const sc = road.scene(), b = road.board();
    const me = name === sc.name;
    const mate = b.team.mates.find((x) => x.name === name) || null;
    const m = road.memberOf(name) || (sc.contacts || []).find((c) => c.name === name) || { name };
    const series = (sc.six?.history || []).filter((g) => g.players?.some((p) => p.name === name)).map((g) => {
      const mine = g.players.find((p) => p.isUser)?.side;
      return { ...g, with: g.players.find((p) => p.name === name)?.side === mine };
    });
    return {
      me, mate, m, series, cups: b.runs.filter((x) => x.roster.includes(name)), friend: (sc.friends || []).includes(name), party: (sc.rankedPartyNames || []).includes(name),
      chem: sc.friendMeta?.[name]?.chem ?? null, inTeam: (sc.stack || []).includes(name), clubMate: b.club?.mates.find((x) => x.name === name) || null,
    };
  }

  const ratings = (m, regFallback) => {
    const reg = String(m.region || regFallback || "").toUpperCase();
    return h(
      "div",
      { class: "rp-ratings" },
      [1, 2, 3].map((mode) => {
        const v = m["mmr" + mode] || null;
        const info = v ? ctx.roadRanks.rankInfo(v, mode) : null;
        const rk = v && info?.family === "ssl" ? m["rk" + mode] : null;
        return h(
          "div",
          null,
          h("small", null, `${mode}v${mode}`),
          v ? h("img", { src: rankIconUrlForMmr(v, mode), alt: "" }) : null,
          h("b", { class: "num" }, v ? fmtNum(v) : "–"),
          h("span", null, v ? rankLabelOfMmr(v, mode) : t(L("Ohne Rang", "Unranked"))),
          rk && rk[0] ? h("small", { class: "rp-lb-pos num" }, t(L(`#${fmtNum(rk[0])} Welt · #${fmtNum(rk[1])} ${reg || "Region"}`, `#${fmtNum(rk[0])} World · #${fmtNum(rk[1])} ${reg || "Region"}`))) : null
        );
      })
    );
  };

  /** the player's team in the world: by rating and by RLCS points of the season */
  function teamStanding(team, region) {
    const sc = road.scene(), x = team ? sc.teamRanks?.of?.[`${String(region || sc.region).toUpperCase()}:${String(team).toLowerCase()}`] : null;
    if (!x) return null;
    const reg = (w, r) => t(L(`#${fmtNum(w)} Welt · #${fmtNum(r)} Region`, `#${fmtNum(w)} world · #${fmtNum(r)} region`));
    return h("div", { class: "rp-tstand" },
      h("div", { title: t(L(`Durchschnitt der besten drei: ${x[4]}`, `Average of the best three: ${x[4]}`)) }, h("small", null, t(L("Stärke", "Power"))), h("b", { class: "num" }, reg(x[0], x[1]))),
      h("div", null, h("small", null, t(L("RLCS-Punkte", "RLCS points"))), h("b", { class: "num" }, x[2] ? reg(x[2], x[3]) : t(L("Nicht gelistet", "Unranked")))));
  }
  /** the rating: the game's own, or what results and MMR say about somebody without one */
  function ratingTag(m, met) {
    const x = ctx.roadHandles.rating(m, met);
    if (!x) return null;
    if (x.official) return h("span", { class: "rp-rate" }, `OVR ${x.ovr}`);
    return h("span", { class: ["rp-rate est", x.sure && "sure"], title: t(L("Geschätzt aus Ranked-MMR und 6Mans. Spiel mit oder gegen den Spieler, dann wird es genauer.", "Estimated from Ranked MMR and 6Mans. Play with or against them and it gets more precise.")) }, x.sure ? t(L(`Eval. OVR ${x.ovr}`, `Eval. OVR ${x.ovr}`)) : t(L(`Gesch. OVR ~${x.ovr} (${x.low}–${x.high})`, `Est. OVR ~${x.ovr} (${x.low}–${x.high})`)));
  }

  /** the way into your team is a message, and a no closes it for a while */
  function teamButton(name, key, close) {
    const b = road.board(), until = b.cooldowns?.[name.toLowerCase()], shut = until && until > road.view.date;
    if (b.tryout) return null;
    return kit.button(shut ? L(`Abgelehnt, wieder ab ${fmtDay(until)}`, `Declined, ask again on ${fmtDay(until)}`) : L("Für dein Team anschreiben", "Message about your team"), { small: true, disabled: Boolean(shut), key: key + "/team", onClick: () => (close(), road.recruit(name)) });
  }

  /** the body of a player's profile: used by the dialog and by the column beside a direct message */
  function profile(name, close = () => {}, inChat = false) {
    const f = facts(name), { m, mate } = f, sc = road.scene();
    const key = "rp/player/" + name;
    const team = m.club || m.stackName || (f.me || f.inTeam ? sc.club || sc.teamName : null) || null;
    const together = [
      mate ? [L("Vertrauen", "Trust"), `${mate.trust} / 100`] : f.friend && f.chem != null ? [L("Verständnis", "Chemistry"), `${Math.round(f.chem)} / 100`] : null,
      mate ? [L("Zusammen gespielt", "Played together"), t(L(`${mate.played} Serien, ${mate.wins} gewonnen`, `${mate.played} series, ${mate.wins} won`))] : null,
      f.series.length ? [L("6Mans mit dir", "6Mans with you"), record(f.series.filter((x) => x.with))] : null,
      f.series.some((x) => !x.with) ? [L("6Mans gegen dich", "6Mans against you"), record(f.series.filter((x) => !x.with))] : null,
      f.cups.length ? [L("Gemeinsame Cups", "Cups together"), String(f.cups.length)] : null,
    ].filter(Boolean);
    const run = (fn) => async () => { await fn(); close(); };
    const acts = f.me ? [] : [
      inChat ? null : kit.button(L("Nachricht schreiben", "Send a message"), { kind: "gold", key: key + "/dm", onClick: () => (close(), road.go({ tab: "discord", server: "dm", dm: name })) }),
      f.friend
        ? kit.button(f.party ? L("In deiner Ranked-Party", "In your Ranked party") : L("In die Ranked-Party", "To the Ranked party"), { small: true, disabled: f.party, key: key + "/party", onClick: run(() => act("discord", { type: "partyRanked", names: [name], mode: 2 }, L(`${name} ist in deiner 2v2-Party.`, `${name} is in your 2v2 party.`))) })
        : kit.button(L("Als Freund hinzufügen", "Add as a friend"), { small: true, key: key + "/friend", onClick: run(() => act("discord", { type: "addFriend", name }, L(`${name} ist jetzt dein Freund.`, `${name} is your friend now.`))) }),
      !f.inTeam && !m.club && !sc.club && (sc.stack || []).length < 2 ? teamButton(name, key, close) : null,
    ].filter(Boolean);
    return h(
      "div",
      { class: "rp-person" },
      h(
        "div",
        { class: "rp-person-h" },
        avatarEl(f.me ? { name, status: "Online" } : m, 72, f.me),
        h("div", null, h("b", { class: roleClassOf(m) }, name), f.me ? null : ratingTag(m, sc.met?.[name] || 0), h("span", null, [team || t(L("Ohne Team", "No team")), m.region ? String(m.region).toUpperCase() : null, m.sixRank ? t(L(`6Mans Rang ${m.sixRank}`, `6Mans rank ${m.sixRank}`)) : null].filter(Boolean).join(" · ")), mate ? h("span", null, `${X(mate.role)} · ${X(mate.slot)} · ${X(mate.goal)}`) : m.status ? h("span", { class: "dim" }, X(m.status)) : null)
      ),
      teamStanding(team, f.me || f.inTeam ? sc.region : m.region),
      acts.length ? h("div", { class: "rp-acts" }, acts) : null,
      ratings(f.me ? { ...sc, rk1: sc.rankedRanks?.[1] || null, rk2: sc.rankedRanks?.[2] || null, rk3: sc.rankedRanks?.[3] || null } : mate ? { ...m, mmr1: mate.mmr1 || m.mmr1, mmr2: mate.mmr2 || m.mmr2, mmr3: mate.mmr3 || m.mmr3 } : m, sc.region),
      m.teamRoster?.length > 1 ? h("div", { class: "rp-person-t" }, h("small", null, team), h("div", null, m.teamRoster.filter((x) => x.name !== name).map((x) => h("span", null, h("b", null, x.name), " ", h("i", { class: "num" }, fmtNum(x.mmr)))))) : null,
      together.length ? h("div", null, together.map(([a, b]) => road.kv(a, b))) : null,
      mate?.sessions.length ? h("div", { class: "rp-list" }, h("h4", null, t(L("Letzte Spiele", "Recent games"))), sessionRows(mate.sessions, 5)) : null,
      f.series.length ? h("div", { class: "rp-list" }, h("h4", null, t(L("Eure 6Mans-Serien", "Your 6Mans series"))), f.series.slice(0, 5).map((g) => seriesRow(g, key))) : null
    );
  }
  const record = (list) => (list.length ? t(L(`${list.filter((x) => x.won).length} Siege, ${list.filter((x) => !x.won).length} Niederlagen`, `${list.filter((x) => x.won).length} won, ${list.filter((x) => !x.won).length} lost`)) : "–");

  const seriesRow = (g, key) =>
    h(
      "button",
      { class: "rp-line", "data-focus-key": `${key}/six/${g.id || g.date}`, onclick: () => road.series(g) },
      h("span", { class: "num dim" }, fmtDay(g.date)),
      h("b", { class: "num" }, g.score),
      h("span", null, g.with == null ? t(L(`Rang ${g.rank}`, `Rank ${g.rank}`)) : t(g.with ? L("im selben Team", "same team") : L("gegeneinander", "opponents"))),
      h("b", { class: ["num", g.won ? "up" : "down"] }, `${signed(g.delta)} ${t(UNIT.pts)}`)
    );

  road.player = (name) => {
    if (!name || !road.scene()) return null;
    const o = open(L("Spieler", "Player"), name, () => profile(name, () => o.close(null)));
    return o;
  };

  // ------------------------------------------------------------------ a 6Mans series, a cup, a rival

  road.series = (g) => {
    const side = (s) => (g.players || []).filter((p) => p.side === s);
    const col = (s, title) => h("div", { class: ["rp-side", s] }, h("small", null, t(title)), side(s).map((p) => h("div", null, p.isUser ? h("b", { class: "gold" }, p.name) : nameBtn(p.name, "series"), h("span", { class: "num" }, fmtNum(p.mmr)))));
    open(L("6Mans-Serie", "6Mans series"), `${g.score}`, () => [
        h("p", { class: "rp-note" }, `${fmtDateShort(g.date)} · ${t(L(`Rang ${g.rank}, Best of ${g.bestOf || 5}`, `Rank ${g.rank}, best of ${g.bestOf || 5}`))}`),
        g.players ? h("div", { class: "rp-sides" }, col("blue", L("Blau", "Blue")), col("orange", L("Orange", "Orange"))) : road.note(L("Von dieser alten Serie ist nur das Ergebnis gespeichert.", "Only the result of this old series was kept.")),
        g.delta != null ? road.kv(L("Deine Punkte", "Your points"), signed(g.delta), g.won ? "up" : "down") : null
      ]
    );
  };

  /** a played cup: the way through it, the money for each player, the points and the winner's way */
  road.run = (id) => {
    const x = road.board()?.runs.find((r) => r.id === id);
    if (!x) return ctx.ui.toast(t(L("Dieser Cup ist nicht mehr im Archiv.", "This cup is no longer in the archive.")));
    open(x.kind ? "RLCS" : L("Gespielter Cup", "Played cup"), x.title, () => [
        h("div", { class: "rp-run-h" }, tierTag(x.tier), h("span", null, `${fmtDateShort(x.date)} · ${x.mode}v${x.mode} · ${x.team || x.roster[0]}`), h("b", { class: x.won ? "gold" : "" }, x.won ? t(L("Gewonnen", "Won")) : x.place ? t(L(`Top ${x.place}`, `Top ${x.place}`)) : X(x.stage))),
        h("div", { class: "rp-person-t" }, h("small", null, t(L("Aufstellung", "Line-up"))), h("div", null, x.roster.map((n) => nameBtn(n, "run")))),
        x.rounds.length ? h("div", { class: "rp-list" }, x.rounds.map((r) => {
          const rMode = Number(r.mode || x.mode) || 3;
          const players = Array.isArray(r.oppPlayers) && r.oppPlayers.length ? r.oppPlayers : null;
          const isSoloRound = rMode === 1 || (!players || players.length <= 1);
          const soloMmr = players?.[0]?.mmr ?? r.mmr;
          const soloLabel = players?.[0]?.rankLabel || r.oppRankLabel || (soloMmr != null ? rankLabelOfMmr(soloMmr, rMode) : null);
          const soloIcon = soloMmr != null ? rankIconUrlForMmr(soloMmr, rMode) : null;
          const rankChip = (ic, lbl, mmr) => h(
            "span",
            { style: { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", color: "#b6c0d2", fontWeight: "600", marginLeft: "6px" } },
            ic ? h("img", { src: ic, alt: lbl || "", style: { width: "16px", height: "16px", objectFit: "contain" } }) : null,
            lbl ? h("span", null, lbl) : null,
            mmr != null ? h("span", { class: "num dim" }, `(${fmtNum(mmr)})`) : null
          );
          const oppCell = isSoloRound
            ? h("div", { style: { display: "inline-flex", alignItems: "center", flexWrap: "wrap", gap: "2px" } }, h("b", null, r.opponent || "–"), soloLabel ? rankChip(soloIcon, soloLabel, soloMmr) : null)
            : h(
                "div",
                { style: { display: "grid", gap: "3px" } },
                h("b", null, r.opponent || "–"),
                h(
                  "div",
                  { style: { display: "flex", flexWrap: "wrap", gap: "4px 10px" } },
                  players.map((p) => {
                    const pIc = p.mmr != null ? rankIconUrlForMmr(p.mmr, rMode) : null;
                    const pLbl = p.rankLabel || (p.mmr != null ? rankLabelOfMmr(p.mmr, rMode) : "");
                    return h(
                      "span",
                      { style: { display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", color: "#b6c0d2" } },
                      pIc ? h("img", { src: pIc, alt: pLbl, style: { width: "15px", height: "15px", objectFit: "contain" } }) : null,
                      h("span", { style: { color: "#e5e9f2", fontWeight: "600" } }, p.name),
                      pLbl ? h("span", null, pLbl) : null,
                      p.mmr != null ? h("span", { class: "num dim" }, `(${fmtNum(p.mmr)})`) : null
                    );
                  })
                )
              );
          return h("div", { class: "rp-line" }, h("span", null, X(r.stage)), oppCell, h("span", { class: "num" }, String(r.score || "").replace("-", "–")), h("b", { class: r.won ? "up" : "down" }, t(r.won ? L("Sieg", "Win") : L("Niederlage", "Loss"))));
        })) : road.note(L("Hier wurde kein Spiel ausgetragen.", "No match was played here.")),
        x.points != null ? road.kv(L("RLCS-Punkte", "RLCS points"), fmtNum(x.points), "gold") : null,
        x.shares.some((s) => s.amount) ? h("div", null, x.shares.map((s) => road.kv(L(`Preisgeld ${s.name}`, `Prize money ${s.name}`), money(s.amount)))) : x.money ? road.kv(L("Dein Preisgeld", "Your prize money"), money(x.money)) : null,
        x.champion && !x.won ? h("div", { class: "rp-list" }, h("h4", null, t(L(`${x.champion} hat gewonnen`, `${x.champion} won it`))), x.way.map((w, i) => h("div", { class: "rp-line" }, h("span", { class: "num dim" }, String(i + 1)), h("b", null, w.opponent), h("span", null, ""), h("b", { class: w.won ? "up" : "down" }, t(w.won ? L("Sieg", "Win") : L("Niederlage", "Loss")))))) : null
      ],
      true
    );
  };

  /** an opponent you have met more than once: every meeting, each one opens its cup */
  road.rival = (name) => {
    const x = road.board()?.rivals.find((r) => r.name === name);
    if (!x) return null;
    return open(L("Rivale", "Rival"), name, () => [
        h("div", { class: "rp-versus" }, h("b", { class: "num up" }, String(x.w)), h("span", null, t(L("deine Siege und ihre Siege", "your wins and theirs"))), h("b", { class: "num down" }, String(x.l))),
        x.meetings.length
          ? h("div", { class: "rp-list" }, x.meetings.map((m, i) => h(m.run ? "button" : "div", { class: "rp-line", ...(m.run ? { "data-focus-key": `rp/rival/${i}`, onclick: () => road.run(m.run) } : {}) }, h("span", { class: "num dim" }, fmtDay(m.date)), h("b", null, m.title), h("span", null, X(m.stage)), h("b", { class: "num" }, String(m.score).replace("-", "–")))))
          : road.note(L("Die Treffen von früher sind nur noch als Bilanz gespeichert.", "Earlier meetings are kept as a record only.")),
        x.call ? h("div", { class: "rp-acts" }, road.offerButton({ ...x.call, label: L("Öffentlich herausfordern", "Challenge in public"), hint: L("Bringt Aufmerksamkeit, kostet Ruhe: Frust +1", "Brings attention, costs calm: tilt +1") }, "rp/rival/call")) : x.called ? road.note(L("Du hast sie öffentlich herausgefordert.", "You challenged them in public.")) : null
      ]
    );
  };

  Object.assign(road, { sessionRows, seriesRow, profile });
};
