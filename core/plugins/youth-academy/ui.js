"use strict";

/**
 * Youth academy (window): Team › Academy. Like Ranked's stage: the academy itself left, the prospects as list and
 * detail in the middle, talent search and loans right; the squad and wage room in the page head.
 * Manager careers only: the tab hides itself in player careers.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const t = (de, en, vars) => ctx.t({ de, en }, vars);

  ctx.i18n.add({
    de: { "academy.section.difficulty": "Talente", "academy.section.costs": "Kosten und Mails" },
    en: { "academy.section.difficulty": "Prospects", "academy.section.costs": "Costs and mails" },
  });

  const isManager = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career && Array.isArray(s.career.teams) && s.career.mode !== "player");
  };

  let cache = null;
  let filter = "academy";
  let pick = null;
  let focus = "balanced";
  let confirm = null;
  let busy = false;
  /** scroll position of the prospect list per filter, kept over redraws */
  const scrollMem = {};
  /** after an action: focus keys to try on the next draw (the same button on the next prospect, else its row) */
  let want = null;

  async function load() {
    try {
      const v = await ctx.invoke("view");
      cache = v && v.manager ? v : null;
    } catch (e) {
      ctx.log.warn("academy view failed:", e);
    }
    return cache;
  }
  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  }
  /** @param {(res: any) => void} [after] runs when the action worked, before the page is drawn again */
  async function run(action, payload, ok, after) {
    if (busy) return;
    busy = true;
    let res = null;
    try {
      res = await ctx.invoke(action, payload);
      if (res && res.ok) {
        toast(ok(res));
        if (after) after(res);
      } else toast((res && res.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
    } catch (e) {
      toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
    }
    busy = false;
    confirm = null;
    try {
      const api = window.hub;
      if (api && typeof api.getState === "function") ctx.game.set("S", await api.getState());
    } catch (e) {
      ctx.log.warn("could not refresh the game state:", e);
    }
    ctx.game.render();
    ctx.ui.update();
    await load();
    ctx.ui.refresh();
    return res;
  }

  // ------------------------------------------------------------------ page

  ctx.ui.addTab({
    id: "youth-academy.main",
    section: "team",
    title: { de: "Akademie", en: "Academy" },
    pageTitle: { de: "Nachwuchs-Akademie", en: "Youth academy" },
    subtitle: { de: "Talente finden, ausbilden, unter Vertrag nehmen und verleihen.", en: "Find, develop, sign and loan out young talent." },
    order: 31,
    visible: isManager,
    badge: () => (cache ? cache.prospects.filter((p) => p.status === "report").length : 0),
    render(el, api) {
      const root = h("div", { class: "ya-root" });
      el.append(root);
      if (cache) {
        draw(root, cache, api);
        settle(root);
      } else root.append(kit.empty({ size: "inline", text: { de: "Lädt …", en: "Loading …" } }));
      const before = JSON.stringify(cache);
      load().then((v) => {
        if (!root.isConnected) return;
        if (!v) {
          root.textContent = "";
          root.append(kit.empty({ size: "inline", text: { de: "Nur in einer Manager-Karriere.", en: "Only in a manager career." } }));
          return;
        }
        if (JSON.stringify(v) === before) return;
        ctx.dom.keepFocus(root, () => {
          root.textContent = "";
          draw(root, v, api);
        });
        settle(root);
        ctx.focus.ensure();
      });
    },
  });

  /**
   * After a draw: the prospect list scrolls back to where it was, and after an action the focus goes to the
   * next prospect (same button if it can be pressed, else its row), so going through a list never jumps to the top.
   */
  function settle(root) {
    const list = root.querySelector(".ya-list");
    if (list && scrollMem[filter] != null) list.scrollTop = scrollMem[filter];
    if (!want) return;
    const keys = want;
    want = null;
    const all = [...root.querySelectorAll("[data-focus-key]")];
    for (const key of keys) {
      const el = all.find((x) => x.getAttribute("data-focus-key") === key);
      if (!el || el.disabled) continue;
      el.focus({ preventScroll: true });
      break;
    }
    // keep the picked row visible inside the list (only the list scrolls, not the page)
    const row = list && pick ? list.querySelector(`[data-key="${pick}"]`) : null;
    if (row) {
      const top = row.offsetTop - list.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight;
      scrollMem[filter] = list.scrollTop;
    }
  }

  /**
   * Before an action that takes a prospect out of the shown list: pick its neighbour (the next one, else the
   * one before) and ask for the focus on the same button there.
   */
  function moveOn(list, key, button) {
    const keys = list.map((x) => (x.playerId != null ? "g" + x.playerId : "p" + x.id));
    const i = keys.indexOf(key);
    const next = i < 0 ? null : keys[i + 1] || keys[i - 1] || null;
    return () => {
      pick = next;
      confirm = null;
      want = next ? [button ? `${button}/${next.slice(1)}` : null, "ya/item/" + next].filter(Boolean) : ["ya/filter/" + filter];
    };
  }

  /** the page's state in one line in the head: the squad, the wage room, what waits */
  function headLine(v) {
    if (!v.level) return t("Noch keine Akademie. Einmal gebaut, findet und entwickelt sie jede Saison neue Talente.", "No academy yet. Once built, it finds and develops new talent every season.");
    const reports = v.prospects.filter((p) => p.status === "report").length;
    return h(
      "span",
      { class: "ya-meta" },
      `${t("Kader", "Squad")} `,
      h("b", null, `${v.squad}/${v.rosterMax}`),
      ` · ${t("Spielraum Löhne", "wage room")} `,
      h("b", { class: v.wageRoom < 0 ? "ya-bad" : null }, money(v.wageRoom)),
      reports ? [" · ", h("b", null, String(reports)), ` ${reports === 1 ? t("neuer Bericht", "new report") : t("neue Berichte", "new reports")}`] : null
    );
  }

  /**
   * Built: three columns like Ranked's stage: the academy itself (left), the prospects as list and detail
   * (middle, the page's subject), talent search and loans (right). Not built yet: one card to build it.
   */
  function draw(root, v, api) {
    if (api && api.head) api.head({ sub: headLine(v) });
    if (!v.level) {
      root.append(buildCard(v));
      return;
    }
    root.append(h("div", { class: "ya-stage" }, levelCard(v), prospects(v), h("div", { class: "ya-side" }, searchCard(v), loanCard(v))));
  }

  // ------------------------------------------------------------------ cards

  /** a card with an icon and a title in its head, a faint note on the right */
  function card(icon, title, note, cls) {
    return h("div", { class: ["ya-card", cls] }, h("div", { class: "ya-card-h" }, icon ? ctx.icon(icon, 18) : null, h("b", null, title), note ? h("small", null, note) : null));
  }

  function buildCard(v) {
    const lv = v.levels[0];
    const c = card("star", t("Eine eigene Nachwuchs-Akademie", "A youth academy of your own"), null, "ya-build");
    c.append(
      h(
        "p",
        { class: "ya-text" },
        t(
          "An {n} Sichtungstagen pro Saison bringen deine Scouts 15- und 16-Jährige aus deiner Region. Die besten nimmst du in die Akademie auf, wo sie jede Woche besser werden. Wenn sie so weit sind, bekommen sie einen Profivertrag. Mit einem Leihmanager sammeln Absolventen Spielpraxis bei anderen Clubs und entwickeln sich dort schneller. Plätze kaufst du so viele dazu, wie dein Budget hergibt.",
          "On {n} intake days a season your scouts bring 15 and 16 year olds from your region. You take the best into the academy, where they improve every week. When they are ready, they get a pro contract. With a loan manager, graduates get game time at other clubs and grow faster there. Buy as many places as your budget allows.",
          { n: v.intakeCount }
        )
      ),
      kit.kv([
        [t("Plätze", "Places"), t("{n} · weitere ab {money}", "{n} · more from {money}", { n: lv.places, money: money(v.placeFrom) })],
        [t("Unterhalt", "Upkeep"), t("{money} pro Woche + {per} pro Talent", "{money} a week + {per} per prospect", { money: money(lv.upkeep), per: money(v.prospectUpkeep) })],
        [t("Entwicklung", "Development"), t("{chance} Chance pro Woche · im Schnitt +{exp} pro Monat", "{chance} weekly chance · about +{exp} a month", { chance: pct(lv.chance), exp: (v.expectedWeek * 4).toFixed(2) })],
        v.discount ? [t("Ingenieur", "Engineer"), "−" + pct(v.discount)] : null,
      ]),
      h(
        "div",
        { class: "ya-act" },
        // building it is what this page is for, so it is the page's one gold button
        kit.button(v.budget >= v.nextPrice ? t("Für {money} bauen", "Build for {money}", { money: money(v.nextPrice) }) : t("Zu wenig Geld ({money})", "Not enough money ({money})", { money: money(v.nextPrice) }), {
          kind: v.budget >= v.nextPrice ? "gold" : "",
          key: "ya/build",
          disabled: busy || v.budget < v.nextPrice,
          onClick: () => run("build", {}, () => t("Die Akademie ist gebaut", "The academy is built")),
        })
      )
    );
    return c;
  }

  function levelCard(v) {
    const next = v.level < v.maxLevel ? v.levels[v.level] : null;
    const enrolled = v.prospects.filter((p) => p.status === "academy").length;
    const c = card("star", t("Akademie", "Academy"), t("Stufe {n} von {max}", "Level {n} of {max}", { n: v.level, max: v.maxLevel }));
    c.append(
      kit.kv([
        [t("Plätze", "Places"), t("{a} / {b} belegt", "{a} / {b} taken", { a: enrolled, b: v.places })],
        [t("Entwicklung", "Development"), t("+{exp} pro Monat", "+{exp} a month", { exp: (v.expectedWeek * 4).toFixed(2) })],
        [t("Chance pro Woche", "Weekly chance"), t("{chance} auf bis +{gain}", "{chance} of up to +{gain}", { chance: pct(v.chance), gain: v.gain.toFixed(2) })],
        [t("Beste Funde", "Best finds"), t("Potenzial bis {cap}", "Potential up to {cap}", { cap: v.potentialCap })],
        [t("Unterhalt", "Upkeep"), t("{money} pro Woche", "{money} a week", { money: money(v.upkeep.total) })],
      ]),
      h(
        "p",
        { class: "ya-hint" },
        t("Anlage {f} · Plätze {p} · Talente {k}", "Facility {f} · places {p} · prospects {k}", { f: money(v.upkeep.facility), p: money(v.upkeep.places), k: money(v.upkeep.prospects) }) +
          (v.extraPlaces ? t(" · gekaufte Plätze: {n}", " · places bought: {n}", { n: v.extraPlaces }) : "") +
          (v.coach ? t(" · mit Nachwuchstrainer", " · with youth coach") : "") +
          t(" · beste Funde mit Scout III", " · best finds with a tier III scout")
      ),
      h(
        "div",
        { class: "ya-act" },
        next
          ? kit.button(t("Stufe {n} · {money}", "Level {n} · {money}", { n: v.level + 1, money: money(v.nextPrice) }), {
              key: "ya/upgrade",
              disabled: busy || v.budget < v.nextPrice,
              onClick: () => run("build", {}, (r) => t("Akademie auf Stufe {n} ausgebaut", "Academy upgraded to level {n}", { n: r.level })),
            })
          : h("span", { class: "rlc-chip gold" }, t("Voll ausgebaut", "Fully built")),
        v.placePrice != null
          ? kit.button(t("+1 Platz · {money}", "+1 place · {money}", { money: money(v.placePrice) }), {
              key: "ya/place",
              disabled: busy || v.budget < v.placePrice,
              onClick: () => run("addPlace", {}, (r) => t("Jetzt {n} Plätze", "Now {n} places", { n: r.places })),
            })
          : null
      ),
      h(
        "p",
        { class: "ya-hint" },
        next
          ? t("Stufe {n}: {places} Plätze, {chance} Chance, im Schnitt +{exp} pro Monat, Unterhalt {upkeep} pro Woche. Jeder gekaufte Platz kostet {per} pro Woche.", "Level {n}: {places} places, {chance} chance, about +{exp} a month, upkeep {upkeep} a week. Every bought place costs {per} a week.", {
              n: v.level + 1,
              places: next.places,
              chance: pct(next.chance),
              exp: ((v.expectedNext || 0) * 4).toFixed(2),
              upkeep: money(next.upkeep),
              per: money(v.upkeep.perPlace),
            })
          : t("Jeder gekaufte Platz kostet {per} pro Woche, jedes Talent {k}.", "Every bought place costs {per} a week, every prospect {k}.", { per: money(v.upkeep.perPlace), k: money(v.upkeep.perProspect) })
      )
    );
    return c;
  }

  function searchCard(v) {
    const open = !!(v.plan && v.plan.open);
    const c = card("target", t("Talentsuche", "Talent search"), t("{money} pro Suche", "{money} a search", { money: money(v.searchFee) }));
    const pills = kit.pills({
      key: "ya/focus",
      className: "ya-pills",
      value: focus,
      items: v.focus.map((f) => ({ id: f.key, title: f.name })),
      onSelect: (id) => {
        focus = id;
        for (const b of pills.children) {
          const on = b.getAttribute("data-focus-key") === "ya/focus/" + id;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        }
      },
    });
    c.append(pills);
    if (!v.scouts.length) c.append(h("p", { class: "ya-line" }, t("Du hast keine Scouts. Stelle unter Team › Staff welche ein.", "You have no scouts. Hire some under Team › Staff.")));
    else
      c.append(
        h(
          "div",
          { class: "ya-rows" },
          v.scouts.map((s) =>
            h(
              "div",
              { class: "ya-row" },
              h("span", { class: "ya-tier num" }, ["I", "II", "III"][s.tier - 1]),
              h("div", { class: "ya-row-text" }, h("b", null, s.name), h("span", { class: s.search ? "ya-busy" : null }, scoutState(s))),
              s.search
                ? kit.button(t("Abbrechen", "Cancel"), { small: true, kind: "ghost", key: "ya/cancel/" + s.search.id, disabled: busy, onClick: () => run("cancelSearch", { id: s.search.id }, () => t("Suche abgebrochen", "Search cancelled")) })
                : kit.button(t("Suchen", "Search"), {
                    small: true,
                    key: "ya/search/" + s.id,
                    disabled: busy || !!s.busy || !open,
                    onClick: () => run("search", { scoutId: s.id, focus }, (r) => t("{name} sucht bis zur Sichtung am {date}", "{name} searches until the intake on {date}", { name: s.name, date: fmtDate(r.search.endDate) })),
                  })
            )
          )
        )
      );
    c.append(h("p", { class: "ya-hint" }, intakeText(v)));
    return c;
  }
  /** the season's intake days and what the scouts can do now */
  function intakeText(v) {
    const days = (v.intakes || []).map((x) => (x.past ? "✓ " : "") + fmtDate(x.date)).join(" · ");
    const head = t("Sichtungen dieser Saison: {days}.", "Intakes this season: {days}.", { days: days || "–" });
    const tail = t(" Wer früh losgeht, findet eher zwei Talente; bessere Scouts schätzen genauer.", " Scouts sent early find two prospects more often; better scouts judge more precisely.");
    const p = v.plan;
    if (!p) return head + " " + t("Die nächste kommt in der neuen Saison.", "The next one comes next season.") + tail;
    if (p.open) return head + " " + t("Scouts können jetzt für die Sichtung am {date} los (noch {n} Tage).", "Scouts can go now for the intake on {date} ({n} days left).", { date: fmtDate(p.intake), n: p.days }) + tail;
    return head + " " + t("Nächste Sichtung am {date}: Scouts können ab dem {from} los.", "Next intake on {date}: scouts can go from {from}.", { date: fmtDate(p.intake), from: fmtDate(p.opens) }) + tail;
  }
  function scoutState(s) {
    if (s.search) return t("Talentsuche bis zur Sichtung am {date}", "Talent search until the intake on {date}", { date: fmtDate(s.search.endDate) });
    if (s.busy === "job") return s.watching ? t("Beobachtet {name}", "Watching {name}", { name: s.watching }) : t("Unterwegs", "Away");
    if (s.busy) return t("Beschäftigt", "Busy");
    return t("Frei · schätzt auf ±{n}", "Free · estimates within ±{n}", { n: s.academy });
  }

  function loanCard(v) {
    const lm = v.loanManager;
    const c = card("briefcase", t("Leihen", "Loans"), lm ? `${v.loans.length} / ${lm.capacity}` : null);
    if (!lm) {
      c.append(h("p", { class: "ya-line" }, t("Ohne Leihmanager keine Leihen. Stelle unter Team › Staff einen ein.", "No loans without a loan manager. Hire one under Team › Staff.")));
      return c;
    }
    c.append(
      h(
        "p",
        { class: "ya-hint" },
        t("Leihmanager Stufe {tier}: {n} gleichzeitig, {chance} Chance pro Spiel. Mit Spielpraxis wachsen sie schneller als in der Akademie.", "Loan manager tier {tier}: {n} at once, {chance} chance per game. With game time they grow faster than in the academy.", {
          tier: ["I", "II", "III"][lm.tier - 1],
          n: lm.capacity,
          chance: pct(lm.chance),
        })
      )
    );
    if (!v.loans.length) c.append(h("p", { class: "ya-line" }, t("Niemand verliehen. Wähle bei den Absolventen einen aus.", "Nobody on loan. Pick one among the graduates.")));
    else
      c.append(
        h(
          "div",
          { class: "ya-rows ya-loans" },
          v.loans.map((l) =>
            h(
              "div",
              { class: "ya-row" },
              h("div", { class: "ya-row-text" }, h("b", null, `${l.name} → ${l.hostName}`), h("span", null, t("bis {date} · {g} Spiele · +{gain}", "until {date} · {g} games · +{gain}", { date: fmtDate(l.endDate), g: l.games, gain: l.gained.toFixed(2) }))),
              kit.button(t("Zurückholen", "Recall"), { small: true, key: "ya/recall/" + l.playerId, disabled: busy, onClick: () => run("recall", { playerId: l.playerId }, () => t("{name} ist zurück", "{name} is back", { name: l.name })) })
            )
          )
        )
      );
    return c;
  }

  // ------------------------------------------------------------------ prospects: list and detail in one card

  function prospects(v) {
    const groups = {
      academy: v.prospects.filter((p) => p.status === "academy"),
      report: v.prospects.filter((p) => p.status === "report"),
      graduates: v.graduates.filter((g) => g.here).reverse(),
    };
    const keyOf = (x) => (x.playerId != null ? "g" + x.playerId : "p" + x.id);
    const listEl = h("div", { class: "ya-list", onscroll: () => (scrollMem[filter] = listEl.scrollTop) });
    const detail = h("div", { class: "ya-detail" });
    const items = [];
    const select = (key) => {
      if (pick === key && detail.firstChild) return;
      pick = key;
      confirm = null;
      for (const b of items) b.classList.toggle("active", b.dataset.key === key);
      detail.textContent = "";
      detail.append(...detailOf(v, groups, key));
      detail.scrollTop = 0;
    };
    const fill = () => {
      listEl.textContent = "";
      items.length = 0;
      const list = groups[filter];
      if (!list.length) {
        listEl.append(h("p", { class: "ya-line ya-empty" }, emptyText()));
        detail.textContent = "";
        pick = null;
        return;
      }
      if (!list.some((x) => keyOf(x) === pick)) pick = keyOf(list[0]);
      for (const x of list) {
        const key = keyOf(x);
        const btn = h(
          "button",
          { class: ["ya-item", key === pick && "active"], "data-key": key, "data-focus-key": "ya/item/" + key, onclick: () => select(key), onfocus: () => select(key) },
          h("div", { class: "ya-item-text" }, h("b", null, x.name), h("span", null, itemLine(x))),
          itemChip(x)
        );
        items.push(btn);
        listEl.append(btn);
      }
      detail.textContent = "";
      detail.append(...detailOf(v, groups, pick));
    };
    const tabs = kit.pills({
      key: "ya/filter",
      className: "ya-pills",
      value: filter,
      items: [
        ["academy", t("Akademie", "Academy")],
        ["report", t("Berichte", "Reports")],
        ["graduates", t("Absolventen", "Graduates")],
      ].map(([id, label]) => ({ id, title: `${label} · ${groups[id].length}` })),
      onSelect: (id) => {
        filter = id;
        for (const b of tabs.children) {
          const on = b.getAttribute("data-focus-key") === "ya/filter/" + id;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        }
        fill();
        listEl.scrollTop = scrollMem[filter] || 0;
      },
    });
    fill();
    return h("div", { class: "ya-card ya-prospects" }, h("div", { class: "ya-card-h" }, ctx.icon("users", 18), h("b", null, t("Talente", "Prospects")), tabs), h("div", { class: "ya-split" }, listEl, detail));
  }

  function emptyText() {
    if (filter === "report") return t("Keine offenen Berichte. Starte rechts eine Talentsuche.", "No open reports. Start a talent search on the right.");
    if (filter === "graduates") return t("Noch keine Absolventen im Kader.", "No graduates in the squad yet.");
    return t("Die Akademie ist leer. Nimm Talente aus den Berichten auf.", "The academy is empty. Take prospects from the reports.");
  }
  function itemLine(x) {
    if (x.playerId != null) return x.loan ? t("Verliehen an {club}", "On loan at {club}", { club: x.loan.hostName }) : t("{age} Jahre · Rating {r}", "Age {age} · rating {r}", { age: x.age, r: fmtRating(x.rating) });
    if (x.status === "report") return t("{age} Jahre · Rating {a}–{b}", "Age {age} · rating {a}–{b}", { age: x.age, a: x.ratingLo, b: x.ratingHi });
    return t("{age} Jahre · Rating {r}", "Age {age} · rating {r}", { age: x.age, r: fmtRating(x.rating) });
  }
  function itemChip(x) {
    if (x.playerId != null) return x.loan ? h("span", { class: "rlc-chip warn" }, t("Leihe", "Loan")) : h("span", { class: "rlc-chip" }, t("Profi", "Pro"));
    return h("span", { class: "ya-est num" }, `${x.estLo}–${x.estHi}`);
  }

  /** the head of the detail: the name and what they are */
  const detailHead = (name, what) => h("div", { class: "ya-d-head" }, h("b", null, name), h("span", null, what));

  function detailOf(v, groups, key) {
    if (!key) return [];
    if (key[0] === "g") {
      const g = groups.graduates.find((x) => "g" + x.playerId === key);
      return g ? graduateDetail(v, g) : [];
    }
    const p = v.prospects.find((x) => "p" + x.id === key);
    if (!p) return [];
    const rows = [];
    const row = (k, val) => rows.push([k, val]);
    row(t("Alter", "Age"), t("{n} Jahre · verlässt die Akademie mit {max}", "{n} · leaves the academy at {max}", { n: p.age, max: v.leaveAge }));
    if (p.nation) row(t("Nation", "Nation"), String(p.nation));
    row(t("Rating", "Rating"), p.status === "report" ? `${p.ratingLo}–${p.ratingHi}` : fmtRating(p.rating));
    row(t("Potenzial (Schätzung)", "Potential (estimate)"), `${p.estLo}–${p.estHi}`);
    row(t("Gefunden von", "Found by"), `${p.scoutName || "–"} · ${fmtDate(p.foundOn)}`);
    if (p.status === "academy") {
      row(t("In der Akademie", "In the academy"), t("{n} Wochen · seit {date}", "{n} weeks · since {date}", { n: p.week || 0, date: fmtDate(p.joinedOn) }));
      row(t("Fortschritt", "Progress"), `+${(p.gained || 0).toFixed(2)}` + (p.lastGain ? t(" · letzte Woche +{g}", " · last week +{g}", { g: p.lastGain.toFixed(2) }) : ""));
    }
    if (p.expectedWeek != null) {
      row(t("Erwartet", "Expected"), t("im Schnitt +{m} pro Monat · +{s} in einem halben Jahr", "about +{m} a month · +{s} in half a year", { m: (p.expectedWeek * 4).toFixed(2), s: (p.expectedWeek * 26).toFixed(1) }));
    }
    if (p.status === "academy") {
      if (p.wage != null) row(t("Lohn als Profi", "Wage as a pro"), money(p.wage));
    } else if (v.upkeep) row(t("Kosten in der Akademie", "Cost in the academy"), t("{money} pro Woche", "{money} a week", { money: money(v.upkeep.perProspect) }));
    const out = [detailHead(p.name, p.status === "report" ? t("Scout-Bericht", "Scout report") : t("In der Akademie", "In the academy")), kit.kv(rows)];
    const act = h("div", { class: "ya-act" });
    // the one gold button of the page: the step for the prospect on screen (take in, or a pro contract)
    if (p.status === "report") {
      const full = groups.academy.length >= v.places;
      act.append(
        kit.button(full ? t("Akademie voll", "Academy full") : t("Aufnehmen", "Take in"), {
          kind: full ? "" : "gold",
          key: "ya/enroll/" + p.id,
          disabled: busy || full,
          onClick: () => run("enroll", { id: p.id }, () => t("{name} ist in der Akademie", "{name} joined the academy", { name: p.name }), moveOn(groups.report, key, "ya/enroll")),
        }),
        kit.button(t("Ablehnen", "Dismiss"), { kind: "ghost", key: "ya/reject/" + p.id, disabled: busy, onClick: () => run("release", { id: p.id }, () => t("Bericht abgelegt", "Report dismissed"), moveOn(groups.report, key, "ya/reject")) })
      );
    } else {
      const full = v.squad >= v.rosterMax;
      act.append(
        kit.button(full ? t("Kader voll", "Squad full") : t("Profivertrag", "Pro contract"), {
          kind: full ? "" : "gold",
          key: "ya/sign/" + p.id,
          disabled: busy || full,
          onClick: () => run("sign", { id: p.id }, (r) => t("{name} hat einen Profivertrag", "{name} signed a pro contract", { name: r.name }), moveOn(groups.academy, key, "ya/sign")),
        }),
        kit.button(t("Entlassen", "Release"), {
          kind: "ghost",
          key: "ya/release/" + p.id,
          disabled: busy,
          onClick: async () => {
            const ok = await kit.confirm({
              title: t("{name} entlassen?", "Release {name}?", { name: p.name }),
              text: t("{name} verlässt die Akademie für immer.", "{name} leaves the academy for good.", { name: p.name }),
              yes: { de: "Entlassen", en: "Release" },
              danger: true,
            });
            if (ok) run("release", { id: p.id }, () => t("{name} hat die Akademie verlassen", "{name} left the academy", { name: p.name }), moveOn(groups.academy, key, "ya/release"));
          },
        })
      );
    }
    out.push(act);
    return out;
  }

  function graduateDetail(v, g) {
    const rows = [[t("Alter", "Age"), String(g.age)], [t("Rating", "Rating"), `${fmtRating(g.rating)} · ${t("aus der Akademie mit {r}", "left the academy at {r}", { r: fmtRating(g.fromRating) })}`]];
    if (g.wage != null) rows.push([t("Lohn", "Wage"), money(g.wage)]);
    rows.push([t("Profi seit", "Pro since"), fmtDate(g.signedOn)]);
    const out = [detailHead(g.name, t("Absolvent", "Graduate")), kit.kv(rows), h("div", { class: "ya-sec" }, t("Leihe", "Loan"))];
    if (g.loan) {
      const l = g.loan;
      out.push(
        kit.kv([
          [t("Club", "Club"), `${l.hostName} · ${ctx.t((v.loans.find((x) => x.playerId === l.playerId) || {}).playtimeName || { de: "", en: "" })}`],
          [t("Zeitraum", "Period"), `${fmtDate(l.startDate)} – ${fmtDate(l.endDate)}`],
          [t("Spiele", "Games"), t("{g} · {w} Siege", "{g} · {w} wins", { g: l.games, w: l.wins })],
          [t("Entwicklung", "Development"), "+" + l.gained.toFixed(2)],
        ]),
        h("div", { class: "ya-act" }, kit.button(t("Zurückholen", "Recall"), { key: "ya/recall/" + g.playerId, disabled: busy, onClick: () => run("recall", { playerId: g.playerId }, () => t("{name} ist zurück", "{name} is back", { name: g.name })) }))
      );
    } else if (!g.canLoan) {
      out.push(h("p", { class: "ya-line" }, g.loanBlock || t("Gerade keine Leihe möglich.", "No loan possible right now.")));
    } else {
      out.push(
        h(
          "p",
          { class: "ya-hint" },
          t(
            "Angebote dieser Woche. Er bleibt bei dir unter Vertrag, fehlt aber im Kader. Er entwickelt sich jede Woche mit Spielpraxis und dazu mit jedem Spiel des Gastclubs, schneller als in der Akademie.",
            "This week's offers. He stays under contract with you but is out of the squad. He develops every week with game time and with every game of the host club, faster than in the academy."
          )
        ),
        h(
          "div",
          { class: "ya-rows" },
          g.offers.map((o) =>
            h(
              "div",
              { class: "ya-row" },
              h(
                "div",
                { class: "ya-row-text" },
                h("b", null, o.hostName),
                h("span", null, t("{w} Wochen · {role} · {g} Spiele geplant · erwartet +{exp}", "{w} weeks · {role} · {g} games scheduled · expected +{exp}", { w: o.weeks, role: ctx.t(o.playtimeName), g: o.games || 0, exp: (o.expected || 0).toFixed(2) }))
              ),
              // a list of offers: quiet pills, no gold per row
              kit.button(t("Verleihen", "Loan out"), {
                small: true,
                key: `ya/loan/${g.playerId}/${o.hostId}`,
                disabled: busy,
                onClick: () => run("loan", { playerId: g.playerId, hostId: o.hostId, weeks: o.weeks }, () => t("{name} geht für {w} Wochen zu {club}", "{name} joins {club} for {w} weeks", { name: g.name, w: o.weeks, club: o.hostName })),
              })
            )
          )
        )
      );
    }
    const past = v.history.filter((x) => x.name === g.name);
    if (past.length) {
      out.push(
        h("div", { class: "ya-sec" }, t("Frühere Leihen", "Past loans")),
        h(
          "div",
          { class: "ya-rows" },
          past.map((x) => h("div", { class: "ya-row" }, h("div", { class: "ya-row-text" }, h("b", null, x.hostName), h("span", null, `${fmtDate(x.startDate)} – ${fmtDate(x.endDate)} · ${t("{g} Spiele", "{g} games", { g: x.games })} · ${x.from.toFixed(2)} → ${x.to.toFixed(2)}`))))
        )
      );
    }
    return out;
  }

  // ------------------------------------------------------------------ helpers

  const pct = (x) => Math.round((x || 0) * 100) + " %";
  const fmtRating = (r) => (r == null ? "–" : Number(r).toFixed(2));
  function money(v) {
    return ctx.ui.money(v || 0);
  }
  function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    if (!m) return iso || "–";
    const lang = typeof RLC !== "undefined" && RLC.i18n ? RLC.i18n.language : "en";
    try {
      return new Intl.DateTimeFormat(lang === "de" ? "de-CH" : lang === "en" ? "en-GB" : lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) {
      return iso.slice(0, 10);
    }
  }

  ctx.ui.addStyle(CSS);
  // the menu inside Rocket League draws the academy its own way
  if (typeof RLC !== "undefined") RLC.youthAcademy = { view: () => ctx.invoke("view"), invoke: (name, payload) => ctx.invoke(name, payload) };
};

const CSS = `
.ya-meta b { color: var(--rlc-text); font-family: var(--rlc-font-num); font-weight: 700; }
.ya-meta b.ya-bad { color: var(--rlc-bad); }

.ya-stage { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr) minmax(320px, 410px); gap: 22px; align-items: start; }
.ya-side { display: flex; flex-direction: column; gap: 22px; min-width: 0; }
.ya-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 20px 26px 18px; border-radius: 22px;
  background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.ya-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; min-width: 0; }
.ya-card-h .rlc-icon { color: var(--rlc-gold); flex: none; }
.ya-card-h b { font-size: 19px; font-weight: 700; white-space: nowrap; }
.ya-card-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 13px; white-space: nowrap; }
.ya-card-h .rlc-pills { margin: 0 0 0 auto; }
.ya-card .rlc-kv { font-size: 14.5px; }
.ya-card .rlc-kv dt, .ya-card .rlc-kv dd { padding: 9px 0; }
.ya-card .rlc-kv dd { font-size: 15px; padding-left: 14px; }
.ya-pills.rlc-pills { margin: 2px 0 6px; align-self: flex-start; }
.ya-pills .rlc-pill { min-width: 0; height: 34px; padding: 0 14px; font-size: 13.5px; }
.ya-text { margin: 0 0 6px; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.5; }
.ya-line { margin: 4px 0; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.45; }
.ya-hint { margin: 6px 0 0; color: var(--rlc-text-faint); font-size: 12.5px; line-height: 1.45; }
.ya-sec { margin: 14px 0 2px; color: var(--rlc-text-dim); font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; }
.ya-act { margin-top: 12px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ya-build { max-width: 980px; }

.ya-rows { display: flex; flex-direction: column; max-height: 200px; overflow: auto; }
.ya-loans { max-height: 150px; }
.ya-row { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-top: 1px solid var(--rlc-line); }
.ya-row:first-child { border-top: 0; }
.ya-row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ya-row-text b { font-weight: 650; font-size: 14.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ya-row-text span { color: var(--rlc-text-dim); font-size: 12.5px; }
.ya-busy { color: var(--rlc-gold) !important; }
.ya-tier { flex: none; min-width: 32px; height: 22px; display: inline-grid; place-items: center; border-radius: 999px; border: 1px solid rgba(229,180,83,.55); color: var(--rlc-gold-2); font-size: 12px; font-weight: 750; }

.ya-prospects { height: max(420px, calc(100vh - 400px)); }
.ya-split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); margin-top: 4px; }
.ya-list, .ya-detail { min-height: 0; overflow: auto; }
.ya-list { display: flex; flex-direction: column; padding-right: 14px; border-right: 1px solid var(--rlc-line); }
.ya-detail { padding: 0 2px 4px 24px; }
.ya-list::-webkit-scrollbar, .ya-detail::-webkit-scrollbar, .ya-rows::-webkit-scrollbar { width: 8px; }
.ya-list::-webkit-scrollbar-thumb, .ya-detail::-webkit-scrollbar-thumb, .ya-rows::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 4px; }
.ya-empty { padding: 10px 0; color: var(--rlc-text-faint); }
.ya-item { flex: none; display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px; border: 0; border-top: 1px solid var(--rlc-line); border-radius: 10px; text-align: left; background: none; color: var(--rlc-text); font: inherit; }
.ya-item:first-child { border-top-color: transparent; }
.ya-item:hover, .ya-item.gp-focus, .ya-item:focus-visible { background: var(--rlc-gold-soft); }
.ya-item.active { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); }
.ya-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ya-item-text b { font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ya-item-text span { font-size: 12.5px; color: var(--rlc-text-dim); }
.ya-est { flex: none; color: var(--rlc-gold); font-size: 14px; font-weight: 700; }
.ya-d-head { display: flex; flex-direction: column; gap: 2px; margin: 4px 0 8px; }
.ya-d-head b { font-size: 26px; font-weight: 800; letter-spacing: -.01em; }
.ya-d-head span { color: var(--rlc-text-dim); font-size: 13.5px; }
@media (max-width: 1500px) { .ya-stage { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .ya-prospects { grid-column: 1 / -1; grid-row: 1; } }
@media (max-width: 1100px) { .ya-stage { grid-template-columns: 1fr; } }
`;
