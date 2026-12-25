"use strict";

/**
 * Training (game window): the game's own Training screen becomes the Training Center. No page of its own.
 *
 * The game draws its screen with drillCardsHtml; we keep its top bar and its back button and put our page in the
 * middle (the user's layout, 2026-12-15):
 *  - head: Player Career · Training Center;
 *  - Weekly progress (the game's drill week, the club drill, today's XP against the daily limit) and the coach's
 *    recommendation (the user's own coach from player-staff, else the club coach; worked out from real results);
 *  - four areas with the game's own drill pictures: Mechanics (aerial rings, dribbling, parkour, free play),
 *    Shooting (shooting, Heatseeker), Defense (saving), Teamplay (the kickoff strats); "Start training" opens the
 *    area with the game's own buttons (begin through its map choice, simulate, buy) and ours (free play, Heatseeker);
 *  - on the right: the weekly goals, personal records, recent results.
 * Only real data: a part that has nothing to show says so plainly or stays away.
 * The game's buttons keep their data-action (the game handles them); ours are data-action="rtr-...".
 */
module.exports = function activate(ctx) {
  const t = ctx.t;
  const L = (de, en) => ({ de, en });
  const snap = () => ctx.snapshot();
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tx = (de, en, vars) => esc(t(L(de, en), vars));

  /** the open area (null: the overview) and the Heatseeker level picked */
  let area = null;
  let level = null;

  const LEVELS = ["easy", "medium", "hard"];
  const LEVEL = { easy: L("Leicht", "Easy"), medium: L("Mittel", "Medium"), hard: L("Schwer", "Hard") };
  const DIFF = { Easy: L("Leicht", "Easy"), Medium: L("Mittel", "Medium"), Hard: L("Schwer", "Hard") };
  const AREAS = {
    mechanics: { title: L("Mechanik", "Mechanics"), text: L("Autokontrolle, Aerials, Dribblings und Landungen.", "Car control, aerials, dribbles and recoveries."), drills: ["rings", "dribbling", "parkour"], freeplay: true },
    shooting: { title: L("Schiessen", "Shooting"), text: L("Genauigkeit, Härte und verschiedene Schusssituationen.", "Accuracy, power and different shot situations."), drills: ["shooting"], heat: true },
    defense: { title: L("Verteidigung", "Defense"), text: L("Paraden aus jeder Lage, nah und aus der Distanz.", "Saves from every angle, close and from range."), drills: ["saving"] },
    teamplay: { title: L("Teamplay", "Teamplay"), text: L("Kickoffs mit deinem Team: Strats lernen und im Match nutzen.", "Kickoffs with your team: learn strats and use them in matches."), drills: [], kickoff: true },
  };
  const ORDER = ["mechanics", "shooting", "defense", "teamplay"];
  const AREA_OF = { rings: "mechanics", dribbling: "mechanics", parkour: "mechanics", shooting: "shooting", saving: "defense" };
  const WHY = {
    off: L("Freeplay-Training ist in den Einstellungen aus.", "Free play training is off in the settings."),
    career: L("Lade eine Spielerkarriere.", "Load a player career."),
    plugin: L("Zählt, sobald du Freeplay hier startest.", "Counts once you start free play here."),
    where: L("Zählt nicht: du bist in Rocket League nicht im Freeplay.", "Not counting: you are not in free play in Rocket League."),
    match: L("Pause: erst das Match fertig spielen.", "Paused: finish the match first."),
    drill: L("Pause: ein Drill läuft.", "Paused: a drill is running."),
    heat: L("Pause: ein Heatseeker-Match läuft.", "Paused: a Heatseeker match is running."),
    editor: L("Pause: der Auto-Editor ist offen.", "Paused: the car editor is open."),
    old: L("Das BakkesMod-Plugin ist veraltet: schliesse Rocket League einmal.", "The BakkesMod plugin is out of date: close Rocket League once."),
    coop: L("Zählt für deinen Spieler in der Co-op-Karriere deiner Party.", "Counts for your player in your party's co-op career."),
  };

  const ICON = {
    mechanics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
    shooting: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>',
    defense: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/></svg>',
    teamplay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2.5 19c.8-3.3 3-5 5.5-5s4.7 1.7 5.5 5M14 14.5c2.6-.6 5.6.6 6.5 4.5"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
    trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 01-10 0z"/><path d="M7 6H4v1a3 3 0 003 3M17 6h3v1a3 3 0 01-3 3M12 14v4M8 21h8M9 18h6"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>',
    bars: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="14" width="3" height="6" rx="1"/><rect x="10.5" y="10" width="3" height="10" rx="1"/><rect x="17" y="6" width="3" height="14" rx="1"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H6M11 6l-6 6 6 6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
    ball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="8.5"/><path d="M12 7l4 3-1.5 4.5h-5L8 10z"/></svg>',
    fire: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3c1 3.5 5 5 5 10a5 5 0 01-10 0c0-2.2 1-3.6 2-4.5.2 1.8 1 2.8 2 3.2-.5-3 .3-5.8 1-8.7z"/></svg>',
  };

  // ------------------------------------------------------------------ small helpers

  const clock = (ms) => {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const secs = (v) => {
    if (v == null) return "–";
    const m = Math.floor(v / 60);
    return m ? `${m}:${(v - m * 60).toFixed(1).padStart(4, "0")}` : `${(+v).toFixed(1)} s`;
  };
  const resultText = (e) => (!e ? "–" : e.score != null ? `${e.score}${e.total != null ? ` / ${e.total}` : ""}` : secs(e.seconds));
  const pct = (f) => `${Math.round(Math.max(0, Math.min(1, Number(f) || 0)) * 100)}%`;
  const bar = (f, id) => `<div class="rtr-bar"${id ? ` id="${id}"` : ""}><i style="width:${pct(f)}"></i></div>`;
  const daysAgo = (today, date) => {
    if (!today || !date) return "";
    const d = Math.round((Date.parse(today.slice(0, 10)) - Date.parse(date.slice(0, 10))) / 86400000);
    return d <= 0 ? t(L("Heute", "Today")) : d === 1 ? t(L("Gestern", "Yesterday")) : t(L("vor {n} Tagen", "{n} days ago"), { n: d });
  };
  const money = (v) => {
    const f = ctx.game.has("fmtMoney") ? ctx.game.get("fmtMoney") : null;
    try {
      return typeof f === "function" ? f(v) : `$${Math.round(v / 1000)}K`;
    } catch (e) {
      return `$${Math.round(v / 1000)}K`;
    }
  };
  const highestOpen = (s) => ["hard", "medium", "easy"].find((l) => s.heat[l] && s.heat[l].open) || "easy";
  const pickedLevel = (s) => (level && s.heat[level] && s.heat[level].open ? level : highestOpen(s));
  const drillOf = (tr, kind) => ((tr && tr.drills) || []).find((d) => d.kind === kind) || null;
  const mapOf = (tr, id) => ((tr && tr.maps) || []).find((m) => m.id === id) || null;
  const picture = (img, cls) => `<div class="${cls}">${img ? `<img src="${esc(img)}" alt="" onerror="this.remove()">` : ""}</div>`;

  /** the picture of an area: the map picture of its first drill, the kickoff diagram for teamplay */
  function areaPicture(tr, id, kickoffSvg) {
    const a = AREAS[id];
    if (a.kickoff) {
      // the kickoff diagram on a stadium like the other cards have (a map picture of another drill, darker)
      const stadium = ((tr && tr.maps) || []).find((m) => m && m.image && /sav|shoot|defen/i.test(String(m.kind || m.id || ""))) || ((tr && tr.maps) || []).find((m) => m && m.image);
      if (!kickoffSvg) return picture(stadium && stadium.image, "rtr-area-pic");
      return `<div class="rtr-area-pic ko">${stadium ? `<img src="${esc(stadium.image)}" alt="" onerror="this.remove()">` : ""}<div class="rtr-ko-svg">${kickoffSvg}</div></div>`;
    }
    for (const k of a.drills) {
      const d = drillOf(tr, k);
      const m = d && mapOf(tr, d.map);
      if (m && m.image) return picture(m.image, "rtr-area-pic");
    }
    return picture(null, "rtr-area-pic");
  }

  // ------------------------------------------------------------------ the coach's recommendation (from real results)

  function recommendation(s, tr) {
    const last = {};
    for (const e of s.recent || []) if (e.kind === "drill" && !last[e.drill]) last[e.drill] = e;
    const owned = ((tr && tr.drills) || []).filter((d) => d.owned && !d.closed);
    const gain = (d) => (d && d.growth && d.growth.xp && d.growth.xp.gain) || null;
    if (s.club && !s.club.done && owned.length) {
      const d = owned[owned.length - 1];
      return { quote: L("Spiel diese Woche deinen Club-Drill.", "Play your club drill this week."), why: L("Der erste Drill der Woche bringt Form und das Vertrauen des Trainers. Weitere Drills zählen danach als eigenes Training.", "The first drill of the week brings form and the coach's trust. More drills count as your own training after it."), area: AREA_OF[d.kind] || "mechanics", badge: gain(d) ? { k: t(L("Bis zu", "Up to")), v: `+${gain(d)} XP` } : null };
    }
    const weak = owned.map((d) => ({ d, e: last[d.kind] })).filter((x) => x.e && "DF".includes(x.e.grade))[0];
    if (weak) {
      return { quote: t(L("Arbeite diese Woche an {d}.", "Work on {d} this week."), { d: weak.d.name }), why: t(L("Dein letzter Lauf dort war eine {g}. Spiel ihn noch einmal und hol dir einen Rekord.", "Your last run there was a {g}. Play it again and set a record."), { g: weak.e.grade }), area: AREA_OF[weak.d.kind] || "mechanics", badge: { k: t(L("Letzte Note", "Last grade")), v: weak.e.grade } };
    }
    const fresh = owned.find((d) => !Object.values(s.records).some((r) => r.kind === d.kind));
    if (fresh) {
      return { quote: t(L("Probier {d} aus.", "Give {d} a try."), { d: fresh.name }), why: L("Den hast du noch nie gespielt. Der erste Lauf auf einer Map gibt etwas mehr XP.", "You have never played it. The first run on a map gives a little more XP."), area: AREA_OF[fresh.kind] || "mechanics", badge: gain(fresh) ? { k: t(L("Bis zu", "Up to")), v: `+${gain(fresh)} XP` } : null };
    }
    if (s.xp < s.cap) {
      return { quote: L("Hol dir heute noch dein Freeplay.", "Get your free play in today."), why: t(L("Noch {n} XP sind heute im Freeplay und im Heatseeker drin.", "{n} more XP are in free play and Heatseeker today."), { n: s.cap - s.xp }), area: "mechanics", badge: { k: t(L("Heute", "Today")), v: `${s.xp} / ${s.cap}` } };
    }
    return { quote: L("Gute Woche. Ruh dich auch mal aus.", "Good week. Rest a little too."), why: L("Dein Tageslimit ist voll. Morgen zählt Training wieder.", "Your daily limit is full. Training counts again tomorrow."), area: null, badge: null };
  }

  const initials = (name) =>
    String(name || "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("");

  // ------------------------------------------------------------------ the overview

  function headHtml() {
    return (
      `<div class="rtr-head"><div class="rtr-kicker">${tx("Spielerkarriere", "Player Career")}</div>` +
      `<div class="rtr-title">${tx("Trainingszentrum", "Training Center")}</div>` +
      `<p>${tx("Verbessere dein Spiel, schaff deine Wochenziele und wachse als Spieler.", "Improve your skills, complete weekly goals and grow as a player.")}</p></div>`
    );
  }

  function weekCard(s, tr) {
    const week = tr && tr.week;
    const club = s.club && s.club.done ? tx("Club-Drill erledigt · Note {g}", "Club drill done · grade {g}", { g: s.club.grade || "–" }) : tx("Club-Drill diese Woche offen", "Club drill open this week");
    return (
      `<div class="rtr-card rtr-week-card"><div class="rtr-icon-box">${ICON.calendar}</div><div class="rtr-grow">` +
      `<b class="rtr-h">${week && week.index != null ? tx("Trainingswoche {n}", "Training week {n}", { n: week.index + 1 }) : tx("Wochenfortschritt", "Weekly Progress")}</b>` +
      `<div class="rtr-sub">${club}</div>` +
      `<div class="rtr-big">${s.xp}<small>/ ${s.cap} XP ${tx("heute", "today")}</small></div>` +
      bar(s.cap ? s.xp / s.cap : 0) +
      `<div class="rtr-sub">${ICON.clock}${week && week.daysLeft ? (week.daysLeft === 1 ? tx("Neue Woche morgen", "New week tomorrow") : tx("Neue Woche in {n} Tagen", "New week in {n} days", { n: week.daysLeft })) : ""}${s.streak > 1 ? ` · ${tx("{n} Tage in Folge (+{p} % XP)", "{n} days in a row (+{p} % XP)", { n: s.streak, p: Math.round(s.streakBonus * 100) })}` : ""}</div>` +
      `</div></div>`
    );
  }

  function coachCard(s, tr) {
    const r = recommendation(s, tr);
    const who = s.coach ? esc(s.coach.name) : tx("Club-Trainer", "Club coach");
    const role = s.coach ? tx("Dein Coach", "Your coach") : tx("Empfehlung", "Recommendation");
    return (
      `<div class="rtr-card rtr-coach"${r.area ? ` data-action="rtr-area" data-area="${r.area}" role="button" tabindex="0"` : ""}>` +
      `<div class="rtr-avatar">${s.coach ? esc(initials(s.coach.name)) : ICON.teamplay}</div>` +
      `<div class="rtr-grow"><div class="rtr-kicker">${role} · ${who}</div>` +
      `<div class="rtr-quote">${tx("„", "\u201C")}${esc(t(r.quote))}${tx("“", "\u201D")}</div><div class="rtr-sub">${esc(t(r.why))}</div></div>` +
      (r.badge ? `<div class="rtr-badge">${ICON.bars}<small>${esc(r.badge.k)}</small><b>${esc(r.badge.v)}</b></div>` : "") +
      `</div>`
    );
  }

  function areaCard(s, tr, id, kickoffSvg, hasKickoff) {
    const a = AREAS[id];
    if (a.kickoff && !hasKickoff) return "";
    const ds = a.drills.map((k) => drillOf(tr, k)).filter(Boolean);
    const owned = ds.filter((d) => d.owned && !d.closed);
    let diff = "";
    const first = owned[0] && mapOf(tr, owned[0].map);
    if (first && first.difficulty) diff = `${ICON.bars}${tx("Schwierigkeit", "Difficulty")}: <b>${esc(t(DIFF[first.difficulty] || L(first.difficulty, first.difficulty)))}</b>`;
    else if (a.kickoff) diff = `${ICON.bars}${tx("Kickoff-Strats", "Kickoff strats")}`;
    else if (!owned.length && ds.length) diff = `${ICON.lock}${tx("Noch gesperrt", "Still locked")}`;
    const extra = [a.freeplay ? tx("Freeplay", "Free play") : "", a.heat ? "Heatseeker" : ""].filter(Boolean).join(" · ");
    return (
      `<div class="rtr-area" data-action="rtr-area" data-area="${id}" role="button" tabindex="0">` +
      areaPicture(tr, id, kickoffSvg) +
      `<div class="rtr-area-body"><div class="rtr-area-title">${ICON[id]}<span>${esc(t(a.title))}</span></div>` +
      `<p>${esc(t(a.text))}${extra ? ` <em>+ ${extra}</em>` : ""}</p>` +
      `<div class="rtr-area-foot"><span class="rtr-diff">${diff}</span><span class="rtr-go">${tx("Training starten", "Start training")}${ICON.arrow}</span></div></div></div>`
    );
  }

  function sideHtml(s, tr) {
    const goals = s.goals || [];
    const done = goals.filter((g) => g.claimed).length;
    const goalName = (g) =>
      g.id === "freeplay"
        ? tx("{n} Minuten Freeplay", "{n} minutes of free play", { n: g.target })
        : g.id === "heat"
          ? g.target === 1
            ? tx("1 Heatseeker-Sieg", "1 Heatseeker win")
            : tx("{n} Heatseeker-Siege", "{n} Heatseeker wins", { n: g.target })
          : tx("Club-Drill mit Note {g} oder besser", "Club drill at grade {g} or better", { g: g.target });
    const objective =
      `<div class="rtr-card rtr-side-card"><div class="rtr-side-h">${ICON.target}<b>${tx("Wochenziele", "Weekly Objectives")}</b></div>` +
      `<div class="rtr-row-between"><span>${tx("Bis Sonntag schaffen", "Complete by Sunday")}</span><b>${done} / ${goals.length}</b></div>${bar(goals.length ? done / goals.length : 0)}` +
      goals
        .map(
          (g) =>
            `<div class="rtr-check${g.claimed ? " done" : ""}"><i>${g.claimed ? ICON.check : ""}</i><span>${goalName(g)}${g.claimed || g.id === "drill" ? "" : ` <small>${g.now} / ${g.of}</small>`}</span><b>+${s.goalXp} XP</b></div>`
        )
        .join("") +
      `</div>`;

    // personal records: the drill maps first (their pictures), then Heatseeker's best match
    const recs = Object.entries(s.records || {})
      .filter(([, r]) => r.best)
      .map(([id, r]) => {
        const m = mapOf(tr, id);
        const d = drillOf(tr, r.kind);
        return `<div class="rtr-list-row">${picture(m && m.image, "rtr-thumb")}<div class="rtr-grow"><b>${esc((d && d.name) || r.kind)}</b><small>${esc((m && m.name) || id)}</small></div><span class="rtr-val">${esc(resultText(r.best))}</span></div>`;
      });
    const bestHeat = LEVELS.slice()
      .reverse()
      .map((l) => ({ l, r: s.heat[l] }))
      .find((x) => x.r && x.r.best);
    if (bestHeat)
      recs.push(
        `<div class="rtr-list-row"><div class="rtr-thumb icon">${ICON.fire}</div><div class="rtr-grow"><b>Heatseeker</b><small>${tx("Bestes Spiel · {l}", "Best match · {l}", { l: t(LEVEL[bestHeat.l]) })}</small></div><span class="rtr-val">${bestHeat.r.best.for} : ${bestHeat.r.best.against}</span></div>`
      );
    const records =
      `<div class="rtr-card rtr-side-card"><div class="rtr-side-h">${ICON.trophy}<b>${tx("Rekorde", "Personal Records")}</b></div>` +
      (recs.length ? recs.slice(0, 3).join("") : `<div class="rtr-empty">${tx("Noch keine Rekorde. Jeder gespielte Drill landet hier.", "No records yet. Every drill you play ends up here.")}</div>`) +
      `</div>`;

    const rows = (s.recent || [])
      .filter((e) => e.kind !== "goal")
      .slice(0, 3)
      .map((e) => {
        let badge, title, sub;
        const when = daysAgo(s.today, e.date);
        if (e.kind === "drill") {
          const d = drillOf(tr, e.drill);
          const m = mapOf(tr, e.map);
          badge = `<span class="rtr-grade g${esc(e.grade)}">${esc(e.grade)}</span>`;
          title = `${esc((d && d.name) || e.drill)}${m ? ` · ${esc(m.name)}` : ""}`;
          sub = `${esc(when)} · ${esc(resultText(e))}${e.pb ? ` · ${tx("Rekord", "Record")}` : ""}`;
        } else if (e.kind === "heat") {
          badge = e.left ? `<span class="rtr-grade gF">–</span>` : `<span class="rtr-grade g${esc(e.grade)}">${esc(e.grade)}</span>`;
          title = `Heatseeker · ${esc(t(LEVEL[e.level] || L(e.level, e.level)))}`;
          sub = e.left ? `${esc(when)} · ${tx("abgebrochen", "left early")}` : `${esc(when)} · ${e.for} : ${e.against}`;
        } else {
          badge = `<span class="rtr-grade fp">FP</span>`;
          title = tx("Freeplay", "Free play");
          sub = `${esc(when)} · ${tx("{m} Min., {n} Ballkontakte", "{m} min, {n} touches", { m: e.minutes, n: e.touches })}`;
        }
        return `<div class="rtr-list-row">${badge}<div class="rtr-grow"><b>${title}</b><small>${sub}</small></div><span class="rtr-xp">${e.xp ? `+${e.xp} XP` : ""}</span></div>`;
      });
    const recent =
      `<div class="rtr-card rtr-side-card"><div class="rtr-side-h">${ICON.clock}<b>${tx("Letzte Ergebnisse", "Recent Results")}</b></div>` +
      (rows.length ? rows.join("") : `<div class="rtr-empty">${tx("Noch nichts gespielt.", "Nothing played yet.")}</div>`) +
      `</div>`;
    return `<aside class="rtr-side">${objective}${records}${recent}</aside>`;
  }

  // ------------------------------------------------------------------ an area: what you can play there

  function drillRow(s, tr, kind) {
    const d = drillOf(tr, kind);
    if (!d) return "";
    const m = mapOf(tr, d.map);
    const rec = (d.map && s.records[d.map]) || null;
    const sim = s.club && s.club.done;
    let actions;
    let state;
    if (d.closed) {
      state = tx("Kommt bald", "Coming soon");
      actions = "";
    } else if (d.owned) {
      state = `${m ? `${esc(m.name)} · ${esc(t(DIFF[m.difficulty] || L(m.difficulty || "", m.difficulty || "")))}` : ""}${rec && rec.best ? ` · ${tx("Rekord {r}", "Record {r}", { r: resultText(rec.best) })}` : ""}`;
      actions =
        `<button class="rtr-btn gold" data-action="drill-begin" data-drill="${esc(kind)}">${tx("Starten", "Start")}${ICON.arrow}</button>` +
        `<button class="rtr-btn" data-action="drill-maps" data-drill="${esc(kind)}">${tx("Map wählen", "Pick a map")}</button>` +
        `<button class="rtr-btn" data-action="drill-sim" data-drill="${esc(kind)}" data-map="${esc(d.map || "")}"${sim ? ` disabled title="${tx("Simulieren geht einmal pro Woche, für den Club-Drill", "Simulating is once a week, for the club drill")}"` : ""}>${tx("Simulieren", "Simulate")}</button>`;
    } else {
      const earn = s.unlock && s.unlock.next === kind ? tx("Gratis freispielen: {p} von {of} Punkten (A = 3, B = 2, C = 1)", "Earn it free: {p} of {of} points (A = 3, B = 2, C = 1)", { p: s.unlock.points, of: s.unlock.of }) : tx("Zuerst die Drills davor freispielen.", "Unlock the drills before it first.");
      state = `${ICON.lock}${earn}`;
      actions = d.next && d.affordable ? `<button class="rtr-btn" data-action="drill-buy" data-drill="${esc(kind)}">${tx("Kaufen · {m}", "Buy · {m}", { m: money(d.price) })}</button>` : d.price ? `<button class="rtr-btn" disabled>${esc(money(d.price))}</button>` : "";
    }
    return (
      `<div class="rtr-item${d.owned ? "" : " locked"}">${picture(m && m.image, "rtr-item-pic")}` +
      `<div class="rtr-grow"><b>${esc(d.name)}</b><small>${state}</small></div><div class="rtr-item-act">${actions}</div></div>`
    );
  }

  // ---- maps for free play: the arena (Rocket League's own) and the workshop maps the player has
  let maps = null;
  let mapsAsked = false;
  function loadMaps() {
    if (mapsAsked) return;
    mapsAsked = true;
    ctx
      .invoke("maps")
      .then((r) => {
        if (r && r.ok) {
          maps = r;
          redraw();
        }
      })
      .catch(() => {});
  }
  function arenaPick() {
    if (!maps || !Array.isArray(maps.arenas)) return "";
    return (
      `<label class="rtr-arena"><span>${tx("Arena", "Arena")}</span><select data-rtr-arena="1">` +
      maps.arenas.map((a) => `<option value="${esc(a.id)}"${a.id === maps.map ? " selected" : ""}>${esc(a.name)}</option>`).join("") +
      `</select></label>`
    );
  }
  function workshopRows() {
    if (!maps) return "";
    const list = maps.workshop || [];
    if (!list.length) {
      return (
        `<div class="rtr-item"><div class="rtr-item-pic icon">${ICON.ball}</div><div class="rtr-grow"><b>${tx("Workshop-Maps", "Workshop maps")}</b>` +
        `<small>${tx("Parkours, Ringe, Dribbel-Maps der Community: lege heruntergeladene Maps (.udk/.upk) in einen Ordner und wähle ihn unter Einstellungen → Training. Deine Steam-Workshop-Abos findet der Hub von selbst.", "The community's obstacle courses, rings and dribble maps: put maps you downloaded (.udk/.upk) in a folder and pick it in Settings → Training. Your Steam workshop subscriptions the hub finds by itself.")}</small></div></div>`
      );
    }
    return (
      `<div class="rtr-ws"><div class="rtr-ws-h"><b>${tx("Workshop-Maps", "Workshop maps")}</b><small>${tx("{n} Maps · Freeplay zählt auch dort", "{n} maps · free play counts there too", { n: list.length })}</small></div>` +
      list
        .slice(0, 12)
        .map(
          (m) =>
            `<div class="rtr-ws-row"><span class="rtr-ws-name">${esc(m.name)}</span><span class="rtr-ws-size">${Math.round(m.size / (1024 * 1024))} MB</span>` +
            `<button class="rtr-btn" data-action="rtr-ws-start" data-file="${esc(m.file)}">${tx("Laden", "Load")}${ICON.arrow}</button></div>`
        )
        .join("") +
      (list.length > 12 ? `<small class="rtr-ws-more">${tx("und {n} weitere", "and {n} more", { n: list.length - 12 })}</small>` : "") +
      `</div>`
    );
  }

  function freeplayRow(s) {
    loadMaps();
    const fp = s.freeplay;
    const full = s.xp >= s.cap;
    const busy = !!s.launching;
    const inFp = fp.counting || fp.why === "editor";
    const status = full ? tx("Tageslimit erreicht: morgen zählt Freeplay wieder.", "Daily limit reached: free play counts again tomorrow.") : fp.counting ? tx("Zählt gerade: {a} / 5:00 · {n} Ballkontakte", "Counting: {a} / 5:00 · {n} touches", { a: clock(fp.activeMs), n: fp.touches }) : esc(t(WHY[fp.why] || WHY.where));
    const dis = busy ? tx("Startet gerade …", "Starting …") : inFp ? tx("Du bist im Freeplay", "You are in free play") : !fp.on ? esc(t(WHY.off)) : "";
    return (
      `<div class="rtr-item"><div class="rtr-item-pic icon">${ICON.ball}</div>` +
      `<div class="rtr-grow"><b>${tx("Freeplay", "Free play")}</b><small id="rtr-fp-line">${status}</small>` +
      `<small>${tx("{xp} XP für alle 5 Minuten mit mindestens {n} Ballkontakten, bis {cap} XP am Tag.", "{xp} XP for every 5 minutes with at least {n} touches, up to {cap} XP a day.", { n: fp.blockTouches, xp: s.blockXp, cap: s.cap })}</small>${bar(fp.activeMs / fp.blockMs, "rtr-fp-bar")}</div>` +
      `<div class="rtr-item-act">${arenaPick()}<button class="rtr-btn gold" data-action="rtr-fp-start"${dis ? ` disabled title="${dis}"` : ""}>${dis || tx("Freeplay starten", "Start free play")}${dis ? "" : ICON.arrow}</button></div></div>` +
      workshopRows()
    );
  }

  function heatRow(s) {
    const lv = pickedLevel(s);
    const busy = !!s.launching;
    const live = busy && s.launching.mode === "heatseeker" ? s.launching.live || {} : null;
    const pills = LEVELS.map((l) => {
      const r = s.heat[l];
      return `<button class="rtr-pill${l === lv ? " on" : ""}" data-action="rtr-heat-level" data-level="${l}"${r.open ? "" : ` disabled title="${tx("Gewinne zuerst auf der Stufe davor", "Win on the level before first")}"`}>${r.open ? "" : ICON.lock}${esc(t(LEVEL[l]))}${r.wins ? ` · ${r.wins}` : ""}</button>`;
    }).join("");
    const r = s.heat[lv];
    const record = r.played ? tx("{w} Siege, {d} Remis, {l} Niederlagen", "{w} wins, {d} draws, {l} losses", { w: r.wins, d: r.draws, l: r.losses }) : tx("Auf dieser Stufe noch nicht gespielt.", "Not played on this level yet.");
    const status = live ? (live.stage === "running" ? `${tx("Läuft", "Live")}: ${live.for || 0} : ${live.against || 0}` : `${tx("Startet …", "Starting …")}${live.msg ? ` ${esc(live.msg)}` : ""}`) : record;
    return (
      `<div class="rtr-item"><div class="rtr-item-pic icon">${ICON.fire}</div>` +
      `<div class="rtr-grow"><b>Heatseeker</b><small>${tx("1 gegen 1 gegen BoostHubs Heatseeker-Bot, 5 Minuten. Nach jeder Berührung fliegt der Ball aufs andere Tor. Ein Sieg öffnet die nächste Stufe.", "1v1 against BoostHub's Heatseeker bot, 5 minutes. After every touch the ball flies at the other goal. A win opens the next level.")}</small>` +
      `<div class="rtr-pills">${pills}</div><small>${status}</small></div>` +
      `<div class="rtr-item-act"><button class="rtr-btn gold" data-action="rtr-heat-start" data-level="${lv}"${busy ? ` disabled title="${tx("Läuft gerade", "Running")}"` : ""}>${busy ? tx("Läuft …", "Running …") : tx("Spielen", "Play")}${busy ? "" : ICON.arrow}</button></div></div>`
    );
  }

  function kickoffRow() {
    return (
      `<div class="rtr-item"><div class="rtr-item-pic icon">${ICON.teamplay}</div>` +
      `<div class="rtr-grow"><b>${tx("Kickoff-Strats", "Kickoff strats")}</b><small>${tx("Lass den Trainer eine Woche lang eine Kickoff-Strat mit dem Team üben. Das ersetzt den Club-Drill dieser Woche.", "Have the coach spend a week on a kickoff strat with the team. It takes the place of this week's club drill.")}</small></div>` +
      `<div class="rtr-item-act"><button class="rtr-btn gold" data-action="drill-pick" data-drill="kickoff">${tx("Öffnen", "Open")}${ICON.arrow}</button></div></div>`
    );
  }

  function areaView(s, tr, id, hasKickoff) {
    const a = AREAS[id];
    const rows = [
      ...a.drills.map((k) => drillRow(s, tr, k)),
      a.freeplay ? freeplayRow(s) : "",
      a.heat ? heatRow(s) : "",
      a.kickoff && hasKickoff ? kickoffRow() : "",
    ].filter(Boolean);
    return (
      `<div class="rtr-area-view">` +
      `<button class="rtr-back" data-action="rtr-area" data-area="">${ICON.back}${tx("Alle Bereiche", "All areas")}</button>` +
      `<div class="rtr-area-title big">${ICON[id]}<span>${esc(t(a.title))}</span></div><p class="rtr-sub">${esc(t(a.text))}</p>` +
      `<div class="rtr-items">${rows.join("") || `<div class="rtr-empty">${tx("Hier gibt es gerade nichts zu spielen.", "Nothing to play here right now.")}</div>`}</div></div>`
    );
  }

  // ------------------------------------------------------------------ into the game's HTML

  /** the end of the <div> that starts at `start`, counting nested divs; -1 if not found */
  function divEnd(html, start) {
    const re = /<div\b|<\/div>/g;
    re.lastIndex = start;
    let depth = 0;
    let m;
    while ((m = re.exec(html))) {
      depth += m[0] === "</div>" ? -1 : 1;
      if (depth === 0) return m.index + 6;
    }
    return -1;
  }

  function transform(html, training) {
    const s = snap();
    if (!s || typeof html !== "string" || !html.includes('class="ftr-cards')) return html;
    const head = '<div class="ftr-main">';
    const mainAt = html.indexOf(head);
    const mainEnd = mainAt >= 0 ? divEnd(html, mainAt) : -1;
    if (mainEnd < 0) return html;
    const hasKickoff = html.includes('data-drill="kickoff"');
    let kickoffSvg = null;
    if (hasKickoff && ctx.game.has("kickDiagramSvg")) {
      try {
        kickoffSvg = ctx.game.get("kickDiagramSvg")("cheat");
      } catch (e) {
        kickoffSvg = null;
      }
    }
    if (area && !AREAS[area]) area = null;
    if (area === "teamplay" && !hasKickoff) area = null;
    const main = area
      ? areaView(s, training, area, hasKickoff)
      : `<div class="rtr-top">${weekCard(s, training)}${coachCard(s, training)}</div>` +
        `<div class="rtr-areas">${ORDER.map((id) => areaCard(s, training, id, kickoffSvg, hasKickoff)).join("")}</div>`;
    const page = `<div class="rtr-center"><div class="rtr-maincol">${headHtml()}${main}</div>${sideHtml(s, training)}</div>`;
    return html.slice(0, mainAt) + `<div class="ftr-main rtr-main">${page}</div>` + html.slice(mainEnd);
  }

  if (ctx.game.has("drillCardsHtml")) {
    ctx.hooks.after("hub:drillCardsHtml", (html, args) => {
      try {
        return transform(html, args && args[0]);
      } catch (e) {
        ctx.log.error("training screen:", e);
        return html;
      }
    });
  } else ctx.log.warn("the game's training screen (drillCardsHtml) was not found: training shows nowhere");

  // a drill in a Rocket League that is open already: RLBot's server beside it first, else the game refuses the drill
  // (link.js). The hub's own page and the menu inside Rocket League both start it here
  if (ctx.game.has("startTrainingDrill")) {
    ctx.hooks.around("hub:startTrainingDrill", async (next, ...args) => {
      const slow = setTimeout(() => ctx.ui.toast(L("Rocket League wird für das Training bereit gemacht …", "Getting Rocket League ready for the training …")), 1200);
      try {
        await ctx.invoke("drill-ready");
      } catch (e) {
        ctx.log.warn("before the drill:", e);
      } finally {
        clearTimeout(slow);
      }
      return next(...args);
    });
  } else ctx.log.warn("the game's drill start (startTrainingDrill) was not found: a drill in an open Rocket League may be refused");

  // ------------------------------------------------------------------ clicks

  const redraw = () => {
    try {
      ctx.game.render();
    } catch (e) {
      // the game draws again on its own
    }
  };
  async function run(action, payload, okText) {
    try {
      const r = await ctx.invoke(action, payload);
      if (r && r.ok === false) {
        ctx.ui.toast(r.text || L("Das hat nicht geklappt", "That did not work"), "error");
        return;
      }
      if (okText) ctx.ui.toast(okText);
      await ctx.game.refresh();
    } catch (e) {
      const msg = String((e && e.message) || e || "");
      ctx.ui.toast(msg.startsWith("locked:") ? L("Nicht während eines Matches", "Not during a match") : L("Das hat nicht geklappt", "That did not work"), "error");
    }
  }

  document.addEventListener(
    "click",
    (ev) => {
      const target = ev.target && ev.target.closest ? ev.target : null;
      const el = target ? target.closest('[data-action^="rtr-"]') : null;
      if (!el || el.hasAttribute("disabled")) return;
      ev.preventDefault();
      ev.stopPropagation();
      const a = el.getAttribute("data-action");
      if (a === "rtr-area") {
        area = el.getAttribute("data-area") || null;
        redraw();
      } else if (a === "rtr-heat-level") {
        level = el.getAttribute("data-level");
        redraw();
      } else if (a === "rtr-heat-start") {
        run("heat-start", { level: el.getAttribute("data-level") }, L("Heatseeker startet: Rocket League kommt gleich", "Heatseeker is starting: Rocket League is coming up"));
      } else if (a === "rtr-fp-start") {
        run("freeplay-start", null, L("Freeplay startet: Rocket League kommt gleich", "Free play is starting: Rocket League is coming up"));
      } else if (a === "rtr-ws-start") {
        run("workshop-start", { file: el.getAttribute("data-file") }, L("Die Map lädt in Rocket League", "The map is loading in Rocket League"));
      }
    },
    true
  );

  // the arena for free play: kept in the main part until the hub closes
  document.addEventListener("change", (ev) => {
    const el = ev.target;
    if (!el || !el.getAttribute || !el.getAttribute("data-rtr-arena")) return;
    ctx.invoke("freeplay-map", { map: el.value }).then((r) => {
      if (maps && r && r.ok) maps.map = r.map;
    }).catch(() => {});
  });

  // ------------------------------------------------------------------ live: free play in place, results with a note

  let lastCounting = null;
  ctx.on("fp", (fp) => {
    if (!fp) return;
    if (lastCounting !== null && lastCounting !== !!fp.counting) ctx.game.refresh().catch(() => {});
    lastCounting = !!fp.counting;
    const s = snap();
    const blockMs = (s && s.freeplay.blockMs) || 300000;
    const line = document.getElementById("rtr-fp-line");
    if (line && s && s.xp < s.cap) line.textContent = fp.counting ? t(L("Zählt gerade: {a} / 5:00 · {n} Ballkontakte", "Counting: {a} / 5:00 · {n} touches"), { a: clock(fp.activeMs), n: fp.touches }) : t(WHY[fp.why] || WHY.where);
    const el = document.querySelector("#rtr-fp-bar i");
    if (el) el.style.width = pct(fp.activeMs / blockMs);
  });

  const refresh = () => ctx.game.refresh().catch(() => {});
  ctx.on("block", refresh);
  ctx.on("freeplay", (m) => {
    refresh();
    if (m && m.stage === "failed") ctx.ui.toast(L("Freeplay ist nicht gestartet", "Free play did not start"), "error");
  });
  ctx.on("heat", (m) => {
    refresh();
    if (!m) return;
    if (m.stage === "done" && m.result) {
      const r = m.result;
      ctx.ui.notify({ kicker: "Heatseeker", title: `${r.for} : ${r.against} · ${t(L("Note", "Grade"))} ${r.grade}`, text: `+${r.xp} XP` });
    } else if (m.stage === "failed") ctx.ui.toast(L("Heatseeker ist ohne Ergebnis zu Ende gegangen", "Heatseeker ended without a result"), "error");
  });
  ctx.on("drill", (r) => {
    refresh();
    if (r && (r.pb || r.openedName)) {
      ctx.ui.notify({
        kicker: t(L("Training", "Training")),
        title: r.openedName ? t(L("Freigespielt: {d}", "Earned: {d}"), { d: r.openedName }) : t(L("Neuer Rekord", "New record")),
        text: [r.drillName, r.mapName].filter(Boolean).join(" · "),
      });
    }
  });
  ctx.on("goal", (m) => {
    refresh();
    if (m) ctx.ui.notify({ kicker: t(L("Training", "Training")), title: t(L("Wochenziel geschafft", "Weekly goal done")), text: `+${m.xp} XP` });
  });

  // the menu inside Rocket League draws the training its own way: the numbers and the steps come from here
  if (typeof RLC !== "undefined") RLC.training = {
    view: snap,
    recommendation,
    areas: AREAS,
    areaOf: AREA_OF,
    levels: LEVELS,
    levelName: LEVEL,
    why: WHY,
    run,
    maps: () => ctx.invoke("maps"),
    setMap: (map) => ctx.invoke("freeplay-map", { map }),
  };
};
