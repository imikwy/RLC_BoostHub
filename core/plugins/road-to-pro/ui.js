"use strict";

/**
 * Road to Pro in the hub: its own section with seven pages, the card on the home page, the match day sign in the
 * header, and what the pages do when the career moves on. The pages themselves are in the files before this one.
 */

module.exports = function roadToPro(ctx) {
  const road = ctx.road;
  const { h, L, t, X, TAB, svgSpan, ICO, isPlayerCareer, computeBadges, roadFixtures, loadView } = road;
  const refresh = () => ctx.ui.refresh();
  const shown = () => isPlayerCareer() && Boolean(road.scene());
  const waiting = () => (road.scene() ? computeBadges(road.scene()).total : 0);

  // ------------------------------------------------------------------ the pages

  const SECTION = "road-to-pro";
  // after the road is done the same section is the pro's career
  const TITLE = { de: "Road to Pro", en: "Road to Pro" };
  const rename = () => {
    const pro = Boolean(road.scene()?.pro?.active);
    Object.assign(TITLE, pro ? { de: "Pro-Karriere", en: "Pro Career" } : { de: "Road to Pro", en: "Road to Pro" });
    road.proScreen(true);
  };
  ctx.ui.addSection({ id: SECTION, title: TITLE, icon: "target", order: 12, visible: shown });

  const page = (def, draw) =>
    ctx.ui.addTab({
      section: SECTION,
      visible: shown,
      ...def,
      render: (el, api) => {
        if (!road.scene()) {
          loadView().then(refresh);
          el.append(h("div", { class: "rlc-empty" }, t(L("Wird geladen", "Loading"))));
          return;
        }
        const asks = def.id === TAB.discord ? null : road.duoAsks();
        if (asks) el.append(asks);
        draw(el, api);
        return road.settle();
      },
    });

  page({ id: TAB.home, title: L("Übersicht", "Overview"), order: 1, banner: "career" }, road.renderOverview);
  // the road with a friend (co-op): there as soon as the co-op plugin is
  page({ id: TAB.duo, title: L("Zu zweit", "Together"), order: 1.5, visible: () => shown() && Boolean(road.scene()?.duo), badge: () => (road.scene()?.duo?.asks?.length || 0) + (road.scene()?.duo?.unread || 0), banner: "team" }, road.renderDuo);
  page({ id: TAB.discord, title: "Discord", order: 2, badge: waiting, banner: "career" }, (el, api) => {
    const n = waiting();
    api.head({ sub: n ? t(L(n === 1 ? "Eine ungelesene Nachricht." : `${n} ungelesene Nachrichten.`, n === 1 ? "One unread message." : `${n} unread messages.`)) : t(L("Mitspieler finden, Cups ankündigen, mit deinem Team reden.", "Find teammates, follow cups, talk to your team.")) });
    el.append(road.renderDiscord(road.view));
  });
  page({ id: TAB.sixmans, title: "6Mans", order: 3, badge: () => (road.scene()?.six?.lobby ? 1 : 0), banner: "ranked" }, road.renderSixMans);
  page({ id: TAB.team, title: L("Team", "Team"), order: 4, badge: () => (road.board()?.market?.review?.answer || road.board()?.tryout?.done || road.board()?.team.poach ? 1 : 0), banner: "team" }, road.renderTeam);
  page({ id: TAB.cups, title: L("Cups & RLCS", "Cups & RLCS"), order: 5, badge: () => road.board()?.mine.filter((x) => x.due).length || 0, banner: "competitions" }, road.renderCups);
  page({ id: TAB.career, title: L("Karriere", "Career"), order: 6, badge: () => (road.view?.offer || road.view?.invite || road.scene()?.orgPickupOffers?.length ? 1 : 0), banner: "career" }, road.renderCareer);

  // ------------------------------------------------------------------ home page and header

  const status = () => {
    const x = road.board()?.next[0];
    return x ? X(x.title) : "";
  };
  ctx.ui.addHomeCard({
    id: "road-to-pro.home",
    order: 35,
    icon: "target",
    title: TITLE,
    visible: shown,
    hint: status,
    badge: () => (road.scene()?.matchDay ? t(L("Spieltag", "Match day")) : waiting() || 0),
    tile: { replacesInbox: true, open: () => ctx.ui.select(TAB.home) },
    render: (el) => {
      if (!road.scene()) return;
      el.append(h("div", { class: "rp-home" }, h("b", null, status()), ctx.ui.kit.button(L("Öffnen", "Open"), { small: true, kind: "gold", key: "rp/home/open", onClick: () => ctx.ui.select(TAB.home) })));
    },
  });

  ctx.ui.addHeaderItem({
    id: "road-to-pro.matchday",
    order: 5,
    render: () => {
      const due = isPlayerCareer() ? road.board()?.mine.find((x) => x.due) : null;
      return due ? h("button", { class: "rp-head-day", "data-focus-key": "rp/head/day", title: due.title, onclick: () => road.go({ tab: "cups", event: due.id }) }, svgSpan(ICO.trophy), t(L("Spieltag", "Match day"))) : null;
    },
  });

  // ------------------------------------------------------------------ the game's own screens

  // the game's own full-time screen ("There is no result to show.") stays away from Road to Pro series
  function clearGameFullTime(fid) {
    try {
      const big = ctx.game.has("bigList") ? ctx.game.get("bigList") : null;
      const ft = ctx.game.has("ftFx") ? Number(ctx.game.get("ftFx")) : null;
      if (big === "fulltime" && (fid == null || ft === Number(fid) || roadFixtures.has(ft))) {
        ctx.game.set("bigList", null);
        ctx.game.set("ftFx", null);
        if (typeof ctx.game.render === "function") ctx.game.render();
      }
    } catch {
      /* optional in tests */
    }
  }
  try {
    ctx.hooks.around("hub:openFullTime", (next, id, ...rest) => {
      const fid = Number(id);
      const sc = road.scene();
      const isRoad = roadFixtures.has(fid) || Boolean(sc?.liveSixMans?.fixtureId === fid) || Boolean(sc?.activeEntries?.some((en) => Number(en?.fixtureId) === fid));
      if (isRoad) {
        clearGameFullTime(fid);
        return undefined;
      }
      return next(id, ...rest);
    });
  } catch (e) {
    ctx.log.warn("the game's full-time screen was not found:", e?.message || e);
  }

  // when a contract is up the game only asks for the next club; Road to Pro adds the way back to the open market
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  try {
    ctx.hooks.after("hub:freeAgentHtml", (html) => {
      if (typeof html !== "string" || !isPlayerCareer()) return html;
      const block =
        '<div class="road-free" style="display:flex;align-items:center;gap:18px;max-width:900px;margin:18px auto;padding:16px 20px;border:1px solid rgba(255,255,255,.12);border-radius:14px">' +
        `<div style="flex:1"><b>${esc(t(L("Ohne Verein weitermachen", "Carry on without a club")))}</b><div style="opacity:.75;font-size:14px;margin-top:4px">${esc(t(L("Deine Karriere läuft weiter: Freunde, 6Mans, Archiv und Bekanntheit bleiben. Du suchst dir wieder selbst ein Team.", "Your career goes on: friends, 6Mans, archive and name stay. You find a team yourself again.")))}</div></div>` +
        `<button class="btn" data-action="road-go-free" data-focus-key="road/free">${esc(t(L("Ohne Verein weiter", "Stay without a club")))}</button></div>`;
      const end = html.lastIndexOf("</div>");
      return end < 0 ? html + block : html.slice(0, end) + block + html.slice(end);
    });
    document.addEventListener(
      "click",
      async (e) => {
        if (!e.target?.closest?.('[data-action="road-go-free"]')) return;
        e.preventDefault();
        e.stopPropagation();
        const res = await road.act("goFree", undefined, L("Du bist wieder ohne Verein.", "You are a free agent again."));
        if (res?.ok) (rename(), ctx.ui.select(TAB.home));
      },
      true
    );
  } catch (e) {
    ctx.log.warn("the game's free agent screen was not found:", e?.message || e);
  }

  // ------------------------------------------------------------------ the career moves on

  const resume = () => {
    const live = road.scene()?.liveSixMans;
    if (live) road.openSixOverlay("loading", { lobby: live, rank: live.rank });
  };
  for (const ev of ["sceneDay", "invite", "offer", "signed", "proDone"]) ctx.on(ev, () => loadView().then(() => (rename(), refresh())));
  ctx.on("roadMatchGame", (p) => {
    if (!p) return;
    if (p.fixtureId != null) {
      roadFixtures.add(Number(p.fixtureId));
      clearGameFullTime(p.fixtureId);
    }
    loadView().then(() => {
      if (p.kind === "sixmans" && road.sixOverlayOpen()) road.openSixOverlay("loading", { gameNo: p.gameNo || 1, homeWins: p.homeWins || 0, awayWins: p.awayWins || 0 });
      refresh();
    });
  });
  ctx.on("roadMatchDone", (p) => {
    if (p?.fixtureId != null) {
      roadFixtures.add(Number(p.fixtureId));
      clearGameFullTime(p.fixtureId);
    }
    loadView().then(() => {
      if (p?.kind === "sixmans" && p.sixMans) road.openSixOverlay("result", { result: p.sixMans, rank: p.sixMans.rank });
      else if (road.sixOverlayOpen()) road.closeSixOverlay();
      refresh();
      // back from Rocket League with the cup over: its report
      if (p?.kind === "cup" && !road.board()?.mine.some((x) => x.id === p.eventId) && road.board()?.runs.some((x) => x.id === p.eventId)) road.run(p.eventId);
    });
  });
  ctx.on("roadMatchFailed", (p) =>
    loadView().then(() => {
      if (p && (p.refused || p.why)) ctx.ui.toast(p.why || t(L("Rocket League hat das Match nicht angenommen. Nichts wurde gewertet.", "Rocket League did not take the match. Nothing counted.")), "error");
      if (road.sixOverlayOpen()) road.openSixOverlay("error", { err: t(L("Rocket League wurde vor dem Ende der Serie geschlossen. Nichts wurde gewertet.", "Rocket League closed before the series was over. Nothing counted.")) });
      refresh();
    })
  );
  ctx.on("roadMatchCancelled", () => {
    road.closeSixOverlay();
    loadView().then(refresh);
  });
  ctx.events.on("game:career-loaded", () => {
    road.clearPhotos();
    roadFixtures.clear();
    road.closeSixOverlay();
    loadView().then(() => (rename(), resume(), refresh()));
  });
  loadView().then(() => (rename(), resume(), refresh()));

  // the menu inside Rocket League draws these pages its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.road = road;
};
