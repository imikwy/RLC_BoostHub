"use strict";

/**
 * A career together, the window's side: what the pages need (RLC.together), and the game's own window kept up to date
 * when the world moved on. The pages are the menu's (ingame/ui/p-together.js).
 */
module.exports = function activate(ctx) {
  const L = (de, en) => ({ de, en });
  let v = { on: false, careers: [] };
  let at = 0;
  const heard = new Set();
  const say = () => {
    for (const fn of heard) {
      try {
        fn(v);
      } catch (e) {
        ctx.log.warn("together: a page:", e);
      }
    }
  };
  const take = (x) => {
    if (!x) return v;
    // another career, or nobody else here any more: my days do not go on ending by themselves
    if (ahead && (!x.on || x.run !== v.run || !(x.people || []).some((p) => p.online && !p.me))) ahead = false;
    results(v, x);
    back(x);
    v = x;
    at = Date.now();
    pictures();
    say();
    return v;
  };
  /** the world went on without me: what I missed, in one card */
  let told = 0;
  function back(x) {
    const n = x.news;
    if (!n || n.at === told) return;
    told = n.at;
    if (!(n.days >= 3)) return;
    ctx.ui.notify({
      kicker: x.host ? ctx.t(L("Karriere mit {n}", "Career with {n}"), { n: x.host }) : L("Gemeinsame Karriere", "Career together"),
      title: ctx.t(L("{n} Tage sind vergangen", "{n} days have passed"), { n: n.days }),
      text: n.won + n.lost ? `${n.club}: ${n.won === 1 ? ctx.t(L("1 Sieg", "1 win")) : ctx.t(L("{n} Siege", "{n} wins"), { n: n.won })}, ${n.lost === 1 ? ctx.t(L("1 Niederlage", "1 loss")) : ctx.t(L("{n} Niederlagen", "{n} losses"), { n: n.lost })}` : L("Dein Verein hatte kein Match", "Your club had no match"),
      timeout: 14000,
      action: RLC.ingame && RLC.ingame.club ? { label: L("Vereinsheim", "Clubhouse"), run: () => RLC.ingame.club() } : undefined,
    });
  }

  /** a friend at another club has just played: a word about it (only what happens while we look, not what we missed) */
  function results(was, now) {
    if (!was.on || !now.on || was.date !== now.date || !was.people) return;
    for (const p of now.people || []) {
      const old = was.people.find((o) => o.id === p.id);
      if (!p.last || !p.online || p.me || !old || old.team !== p.team || (old.last && old.last.id === p.last.id)) continue;
      ctx.ui.toast(ctx.t(p.last.us > p.last.them ? L("{n} gewinnt {a}:{b} gegen {o}", "{n} wins {a}:{b} against {o}") : L("{n} verliert {a}:{b} gegen {o}", "{n} loses {a}:{b} against {o}"), { n: p.name, a: p.last.us, b: p.last.them, o: p.last.opp }));
    }
  }

  /** the people's pictures, asked for when somebody came */
  let faces = {};
  let facesFor = "";
  function pictures() {
    const key = (v.people || []).map((p) => p.pid + (p.online ? "+" : "")).join();
    if (key === facesFor) return;
    facesFor = key;
    const ask = () => ctx.invoke("faces").then((x) => ((faces = x || {}), say()), () => {});
    ask();
    // a picture comes a few seconds after its person
    setTimeout(ask, 6000);
  }
  const load = () => ctx.invoke("view").then(take, () => v);

  /** the game's window with the state as it is now */
  async function refresh() {
    try {
      const api = window.hub;
      if (api && typeof api.getState === "function") ctx.game.set("S", await api.getState());
      ctx.game.render();
    } catch (e) {
      ctx.log.warn("together: the window:", e);
    }
  }

  // ------------------------------------------------------------------ on to the next match, everybody together

  /** I end every day at once until something waits for me: my match, a decision */
  let ahead = false;
  let asked = new Set();
  let lastDay = "";
  const wants = () => {
    const f = ctx.game.get("decisionIds");
    try {
      return typeof f === "function" ? f() : [];
    } catch (e) {
      return [];
    }
  };
  const matchToday = () => {
    try {
      const d = RLC.career.home();
      return !!((d && d.choices && d.choices.length) || RLC.career.seasonOver());
    } catch (e) {
      return false;
    }
  };
  function goAhead(on) {
    ahead = !!on;
    asked = new Set(wants());
    lastDay = "";
    if (ahead) step();
    else ctx.invoke("done", { yes: false });
    say();
  }
  /** a new day is on the screen */
  function step() {
    if (!ahead) return;
    const day = RLC.career && RLC.career.date ? RLC.career.date() : "";
    if (day && day === lastDay) return;
    if (matchToday() || wants().some((id) => !asked.has(id))) {
      ahead = false;
      return say();
    }
    lastDay = day;
    ctx.invoke("done", { yes: true });
  }

  ctx.on("view", take);
  ctx.on("world", () => refresh().then(() => setTimeout(step, 350)));
  // everybody is done: the day passes the game's own way (what it stops at shows as always)
  // a crest that was not here yet when the page drew it stays a broken picture until somebody asks for it again
  ctx.on("pictures", (m) => {
    const keys = new Set((m && m.keys) || []);
    const again = () => {
      const roots = [document, ...[...document.querySelectorAll("*")].map((e) => e.shadowRoot).filter(Boolean)];
      for (const r of roots)
        for (const img of r.querySelectorAll("img")) {
          const k = /([a-f0-9]{20})\.png/.exec(img.src || "");
          if (!k || !keys.has(k[1]) || img.naturalWidth) continue;
          const src = img.src;
          img.src = "";
          img.src = src;
        }
    };
    again();
    setTimeout(again, 900); // what was being drawn just then
  });
  ctx.on("go", () => {
    const next = ctx.game.get("advanceStep");
    if (typeof next === "function") Promise.resolve(next()).then(() => setTimeout(step, 350));
  });
  // somebody wrote: a card with an answer, unless their conversation is open
  /** @type {Map<string, any[]>} */ const saidCards = new Map();
  ctx.on("said", (m) => {
    if (!m || RLC.shell.sideOpen) return; // the panel shows it itself
    // one card per conversation: the newest line
    for (const c of saidCards.get(m.key) || []) c.close();
    saidCards.set(m.key, [ctx.ui.notify({ kicker: m.club ? v.team && v.team.name : L("Nachricht", "Message"), title: m.name, text: m.text, timeout: 9000, action: { label: L("Antworten", "Answer"), run: () => ctx.events.emit("social:open", { talk: m.key }) } })].filter(Boolean));
  });
  ctx.on("prize", (r) => r && ctx.ui.toast(ctx.t(L("Prämie: {m} und {f} neue Follower", "Bonus: {m} and {f} new followers"), { m: ctx.ui.money(r.money, { full: true }), f: Number(r.fans).toLocaleString(ctx.i18n.locale()) }), "success"));
  ctx.on("pitch", () => ctx.ui.toast(L("Das Spiel kam nicht zustande.", "The match did not come about."), "error"));
  ctx.on("trained", (r) => {
    // the session's own page says it
    if (r && r.xp > 0 && !document.querySelector('.ig-screen[data-screen="tab/over.training"]')) ctx.ui.toast(ctx.t(L("Gemeinsames Training: +{n} XP", "Training together: +{n} XP"), { n: r.xp }), "success");
  });

  // the window's own line-up is the coach's; on a day the people play together it is the one the match really has:
  // the preview shows them and says "play", not "watch"
  try {
    ctx.hooks.around("hub:squadStartingIds", (next, team, ...rest) => {
      const ids = next(team, ...rest);
      const v = RLC.together && RLC.together.v;
      const c = (ctx.game.snapshot() || {}).career;
      if (!v || !v.on || (v.match && v.match.cup) || !c || !team || team.id !== c.userTeamId || !Array.isArray(ids)) return ids;
      // no match today: the line-up as it would be now, the squad page says the same as the match day
      const line = (v.match ? v.match.starts || [] : (v.squad || []).filter((p) => p.starts).map((p) => p.id)).filter((id) => (team.playerIds || []).includes(id));
      return line.length ? [...line, ...ids.filter((id) => !line.includes(id))].slice(0, ids.length) : ids;
    });
  } catch (e) {
    ctx.log.warn("the preview's line-up was not found:", e);
  }
  RLC.together = {
    get v() {
      return v;
    },
    /** a person's own picture, "" without one */
    face: (pid) => faces[pid] || "",
    /** when this view came (its countdowns run from here) */
    get at() {
      return at;
    },
    load,
    /** hear of every change @returns {() => void} */
    on: (fn) => (heard.add(fn), () => heard.delete(fn)),
    do: (b) => ctx.invoke("do", b),
    done: (yes) => ctx.invoke("done", { yes }),
    join: (id) => ctx.invoke("join", { id }),
    ready: () => ctx.invoke("ready"),
    clip: (text) => ctx.invoke("clip", text == null ? {} : { text }),
    alone: () => ctx.invoke("alone"),
    begin: (team) => ctx.invoke("begin", { team }),
    /** a real message: to a player's human (their player's id) or to "club" */
    say: (to, text) => ctx.invoke("say", { to, text }),
    /** a conversation ("p12", "club:3"), read by opening it */
    talk: (key) => {
      for (const c of saidCards.get(key) || []) c.close();
      saidCards.delete(key);
      return ctx.invoke("talk", { key });
    },
    coop: (what, q) => ctx.invoke("coop", { ...(q || {}), what }),
    get ahead() {
      return ahead;
    },
    goAhead,
    /** somebody else is in this career now */
    company: () => !!(v.on && v.people && v.people.filter((p) => p.online).length > 1),
  };
  load();
};
