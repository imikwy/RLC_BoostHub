"use strict";

/**
 * Friends & messages (window): the tabs of the side panel (hold △, keyboard Tab; L1/R1 switch them).
 *
 *   Friends     party, friends, team, rivals, known: a row each; ✕ opens his card (message, 2s, scrim, 1v1, file, Y)
 *   Messages    one list, newest first, unread marked: own staff, coach and agent (the game's chat), creator DMs
 *               (the game's Y), every player conversation; ✕ opens it here, in the panel, every one of them
 *               (a conversation: the messages, an invite in it with yes/no, the messages the user can send now;
 *               coach and agent: the game's own answers; a creator: a few fitting words, written into the game's DM)
 *   Invites     everything waiting for an answer: ranked invites, scrim offers, 1v1 challenges (yes / no right here)
 *   Y           the posts waiting for an answer (answered right here, with Y's own answers) and new followers
 *   Inbox       the game's mails; ✕ opens the mail in the game's inbox
 *
 * The lists come from the main part (action "view"), the coach, the agent, Y and the mails from the game's own
 * snapshot. Nothing here writes the save but through the main part's actions.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);
  const icon = (name, size) => (ctx.icon ? ctx.icon(name, size || 16) : null);
  const ui = ctx.ui;
  if (typeof ui.addSideTab !== "function") {
    ctx.log.warn("this BoostHub has no side panel: the social panel needs BoostHub 0.2.0-beta.20 or newer");
    return;
  }

  const TABS = { friends: "social.friends", messages: "social.messages", invites: "social.invites", y: "social.y", inbox: "social.inbox", news: "social.news" };

  // ------------------------------------------------------------------ data

  const snap = () => ctx.snapshot() || {};
  const S = () => ctx.game.snapshot() || {};
  const on = () => !!snap().on;
  const plugin = (id) => {
    const s = S();
    return (s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[id]) || null;
  };

  /** the main part's lists, cached; fetched again when older than a moment or marked stale */
  let cache = null;
  let cacheAt = 0;
  let loading = null;
  ctx.events.on("clan-tag:changed", () => {
    cache = null;
    cacheAt = 0;
    loading = null;
    if (ui.sideOpen) ui.refreshSide();
  });
  function load(force) {
    if (loading) return loading;
    if (!force && cache && Date.now() - cacheAt < 1500) return Promise.resolve(cache);
    const request = ctx
      .invoke("view")
      .then((v) => {
        if (loading !== request) return null;
        if (v && v.ok) {
          cache = v;
          cacheAt = Date.now();
        }
        return cache;
      })
      .catch((e) => {
        ctx.log.warn("social view failed:", e && e.message);
        return cache;
      })
      .finally(() => {
        if (loading === request) loading = null;
      });
    loading = request;
    return loading;
  }
  /** draw with what is there, fetch, then draw again (once) */
  function withData(api, draw) {
    const fresh = cache && Date.now() - cacheAt < 1500;
    draw(cache);
    if (!fresh) load().then((v) => v && ui.sideOpen && api.refresh());
  }
  async function refreshGame() {
    try {
      await ctx.game.refresh();
    } catch (e) {
      ctx.game.render();
    }
    ui.update();
  }
  /**
   * "Mark all as read" for a tab of the panel (mail, messages, y): one quiet button, shown while something is unread.
   * Players skip days and find twenty messages waiting; not every one needs an answer.
   */
  function readAllBtn(what, count, api) {
    if (!(count > 0)) return null;
    return h(
      "button",
      {
        class: "sx-btn wide sx-readall",
        "data-focus-key": `${what}/read-all`,
        onclick: async () => {
          try {
            const r = await ctx.invoke("readAll", { what });
            if (r && r.ok) {
              // Y read: the same as opening Y (the Socials tab drops its count of new Y things)
              if (what === "y") ctx.events.emit("y-social:seen", { where: "read-all" });
              cache = null;
              await refreshGame();
              await load();
            }
          } catch (e) {
            ctx.log.warn("read all: " + (e && e.message));
          }
          if (api) api.refresh();
        },
      },
      icon("check", 16),
      t("Alle als gelesen markieren ({n})", "Mark all as read ({n})", { n: count })
    );
  }
  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ui.toast(msg, kind);
  }

  // ------------------------------------------------------------------ the game

  const game = (name) => (ctx.game.has(name) ? ctx.game.get(name) : null);
  /** one of the game's own data-action buttons (its click handler sits on the document) */
  function press(action, attrs) {
    const b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    b.setAttribute("data-action", action);
    for (const [k, v] of Object.entries(attrs || {})) b.setAttribute(k, v);
    (document.getElementById("app") || document.body).appendChild(b);
    b.click();
    b.remove();
  }
  /** out of the panel (and a BoostHub page) to a window of the game */
  function leave() {
    ui.closeSide();
    if (ui.isOpen) ui.close();
  }
  /** the game's office window: the inbox (on a mail) or the chats (coach "manager", agent "agent") */
  function openOffice(tab, opts) {
    const g = ctx.game;
    leave();
    g.set("bigList", null);
    g.set("officeOpen", true);
    g.set("officeTab", tab);
    if (tab === "inbox" && opts && opts.mail != null) g.set("inboxOpenId", Number(opts.mail));
    if (tab === "chat" && opts && opts.with) g.set("ccWith", opts.with);
    g.set("windowJustOpened", true);
    g.render();
  }

  /** a player's picture: the game's photo (player-photos too), else his initials */
  function face(name, pid, size) {
    const s = size || 40;
    let ph = null;
    try {
      const f = game("photoOf");
      ph = typeof f === "function" && pid != null ? f(pid) : null;
    } catch (e) {
      ph = null;
    }
    const box = h("span", { class: "sx-face", style: { width: s + "px", height: s + "px", fontSize: Math.round(s * 0.36) + "px" } });
    const src = ph && (ph.src || (ph.file ? ctx.game.get("photoUrl") && ctx.game.get("photoUrl")(ph.file) : null));
    if (src) {
      const img = h("img", { src, alt: "", draggable: "false", style: { objectPosition: `${ph.x != null ? ph.x : 50}% ${ph.y != null ? ph.y : 30}%` } });
      img.addEventListener("error", () => {
        img.remove();
        box.textContent = initials(name);
      });
      box.append(img);
    } else box.textContent = initials(name);
    return box;
  }
  const initials = (name) =>
    String(name || "?")
      .replace(/[^A-Za-z0-9 ]/g, "")
      .trim()
      .slice(0, 2)
      .toUpperCase() || "?";
  /** the crew's icon next to a name (plugin "crew"), or null */
  function crewIcon(pid) {
    const c = plugin("crew");
    const b = c && c.on && c.pids ? c.pids[pid] : null;
    if (!b || !b.icon) return null;
    const el = h("span", { class: "sx-crew", style: { color: b.color }, title: `${b.tag} · ${ctx.t(L(b.de, b.en))}` });
    el.innerHTML = b.icon;
    return el;
  }
  const nameLine = (name, pid) => h("span", { class: "sx-name" }, h("b", null, name), crewIcon(pid));

  // ------------------------------------------------------------------ styles

  ui.addStyle(`
    .sx { display: flex; flex-direction: column; gap: 14px; }
    .sx-sum { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--rlc-text-dim); font-size: 13px; }
    .sx-sec { display: flex; align-items: center; gap: 8px; margin: 6px 2px -4px; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
    .sx-sec i { font-style: normal; color: var(--rlc-text-dim); letter-spacing: 0; }
    .sx-list { display: flex; flex-direction: column; gap: 4px; }
    .sx-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; width: 100%; padding: 9px 12px; border: 1px solid transparent;
      border-radius: 12px; background: none; color: var(--rlc-text); text-align: left; font: inherit; }
    .sx-row:hover { background: rgba(255,255,255,.04); }
    .sx-row.gp-focus, .sx-row:focus-visible, .sx-btn.gp-focus, .sx-say.gp-focus, .sx-say:focus-visible {
      border-color: rgba(229,180,83,.75) !important; background: linear-gradient(90deg, rgba(229,180,83,.16), rgba(229,180,83,.03)) !important; box-shadow: none !important; }
    .sx-row.unread .sx-line b { color: var(--rlc-gold-2); }
    .sx-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .sx-name { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .sx-name b { flex: 0 0 auto; max-width: 100%; font-size: 15px; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sx-name small { flex: 0 1 auto; min-width: 0; color: var(--rlc-text-faint); font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sx-hint { padding: 10px 12px 4px; color: var(--rlc-text-dim); font-size: 12.5px; line-height: 1.45; }
    .sx-hint b { color: var(--rlc-text); font-weight: 650; }
    .sx-sub { color: var(--rlc-text-dim); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sx-line { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
    .sx-line time { color: var(--rlc-text-faint); font-size: 11.5px; flex: none; }
    .sx-right { display: flex; align-items: center; gap: 6px; }
    .sx-face { position: relative; display: grid; place-items: center; flex: none; border-radius: 50%; overflow: hidden; background: var(--rlc-surface-3);
      border: 1px solid var(--rlc-line-2); color: var(--rlc-text-dim); font-weight: 800; letter-spacing: .02em; }
    .sx-face img { width: 100%; height: 100%; object-fit: cover; }
    .sx-face.staff { background: rgba(229,180,83,.12); color: var(--rlc-gold); border-color: rgba(229,180,83,.35); }
    .sx-crew { display: inline-grid; place-items: center; width: 15px; height: 15px; flex: none; }
    .sx-crew svg { width: 15px; height: 15px; }
    .sx-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700; white-space: nowrap;
      background: rgba(255,255,255,.06); color: var(--rlc-text-dim); border: 1px solid var(--rlc-line); }
    .sx-chip.good { color: #8fe3b0; background: rgba(79,200,131,.1); border-color: rgba(79,200,131,.3); }
    .sx-chip.bad { color: #ff9a94; background: rgba(232,102,95,.1); border-color: rgba(232,102,95,.3); }
    .sx-chip.gold { color: var(--rlc-gold-2); background: var(--rlc-gold-soft); border-color: rgba(229,180,83,.35); }
    .sx-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--rlc-gold); box-shadow: 0 0 8px rgba(229,180,83,.6); }
    .sx-count { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 11.5px; font-weight: 800; }
    .sx-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; padding: 8px 14px; border-radius: 10px; border: 1px solid var(--rlc-line-2);
      background: rgba(255,255,255,.05); color: var(--rlc-text); font: inherit; font-size: 13.5px; font-weight: 650; white-space: nowrap; }
    .sx-btn:hover { background: rgba(255,255,255,.09); }
    .sx-btn.gold { background: linear-gradient(180deg, #f0c773, #dca947); color: var(--rlc-gold-ink); border-color: transparent; }
    .sx-btn.gold.gp-focus { box-shadow: 0 0 0 2px #0d0f14, 0 0 0 4px var(--rlc-gold) !important; background: linear-gradient(180deg, #f7d58c, #e2b155) !important; }
    .sx-btn.bad { color: #ffb0ab; }
    .sx-btn.wide { width: 100%; }
    .sx-btn.sx-readall { margin-top: 8px; background: transparent; color: var(--rlc-text-dim); }
    .sx-btn.sx-readall:hover, .sx-btn.sx-readall.gp-focus { color: var(--rlc-text); }
    .sx-btns { display: flex; gap: 8px; flex-wrap: wrap; }
    .sx-card { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 14px; background: rgba(255,255,255,.03); border: 1px solid var(--rlc-line); }
    .sx-card.hot { border-color: rgba(229,180,83,.4); background: linear-gradient(180deg, rgba(229,180,83,.08), rgba(255,255,255,.02)); }
    .sx-card-head { display: flex; align-items: center; gap: 12px; }
    .sx-card-head .sx-main { flex: 1; }
    .sx-kicker { color: var(--rlc-gold); font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    .sx-quote { color: var(--rlc-text); font-size: 13.5px; line-height: 1.4; }
    .sx-empty { padding: 26px 12px; text-align: center; color: var(--rlc-text-dim); font-size: 13.5px; line-height: 1.5; }
    .sx-empty b { display: block; margin-bottom: 4px; color: var(--rlc-text); font-size: 15px; }
    .sx-tip { padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,.03); border: 1px dashed var(--rlc-line-2); color: var(--rlc-text-dim); font-size: 12.5px; line-height: 1.45; }
    /* his card */
    .sx-profile { display: flex; align-items: center; gap: 14px; }
    .sx-profile .sx-main b { font-size: 19px; }
    .sx-rel { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; font-size: 12.5px; color: var(--rlc-text-dim); }
    .sx-bar { position: relative; height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
    .sx-bar i { position: absolute; top: 0; bottom: 0; border-radius: 3px; }
    .sx-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .sx-stat { padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,.04); }
    .sx-stat b { display: block; font: 700 16px/1.2 var(--rlc-font-num); }
    .sx-stat span { color: var(--rlc-text-faint); font-size: 11.5px; }
    .sx-actions { display: flex; flex-direction: column; gap: 4px; }
    /* a conversation */
    .sx-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--rlc-line); }
    .sx-head .sx-main { flex: 1; }
    .sx-msgs { display: flex; flex-direction: column; gap: 6px; padding: 4px 0; }
    .sx-day { align-self: center; margin: 8px 0 2px; color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
    .sx-msg { max-width: 84%; padding: 9px 13px; border-radius: 16px; font-size: 14px; line-height: 1.38; animation: sx-in .18s ease-out; }
    .sx-msg.them { align-self: flex-start; background: var(--rlc-surface-3); border-bottom-left-radius: 5px; }
    .sx-msg.me { align-self: flex-end; background: linear-gradient(180deg, rgba(229,180,83,.26), rgba(229,180,83,.18)); border: 1px solid rgba(229,180,83,.35); border-bottom-right-radius: 5px; }
    .sx-msg.note { align-self: center; max-width: 92%; padding: 5px 12px; background: none; color: var(--rlc-text-dim); font-size: 12.5px; text-align: center; border: 1px dashed var(--rlc-line-2); border-radius: 999px; }
    .sx-msg.typing { display: inline-flex; gap: 4px; padding: 12px 14px; }
    .sx-msg.typing i { width: 6px; height: 6px; border-radius: 50%; background: var(--rlc-text-dim); animation: sx-dots 1s infinite ease-in-out; }
    .sx-msg.typing i:nth-child(2) { animation-delay: .15s; } .sx-msg.typing i:nth-child(3) { animation-delay: .3s; }
    @keyframes sx-dots { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
    @keyframes sx-in { from { opacity: 0; transform: translateY(4px); } }
    .sx-act { align-self: flex-start; display: flex; gap: 8px; margin: 2px 0 6px; }
    .sx-act .sx-chip { align-self: center; }
    .sx-says { display: flex; flex-direction: column; gap: 5px; padding-top: 12px; border-top: 1px solid var(--rlc-line); }
    .sx-say { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; width: 100%; padding: 9px 12px; border-radius: 12px; border: 1px solid var(--rlc-line);
      background: rgba(255,255,255,.03); color: var(--rlc-text); text-align: left; font: inherit; }
    .sx-say:hover { background: rgba(255,255,255,.06); }
    .sx-say b { font-size: 14px; font-weight: 650; }
    .sx-say span { grid-column: 1; color: var(--rlc-text-dim); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sx-say em { grid-row: 1 / span 2; grid-column: 2; align-self: center; font-style: normal; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 600; text-align: right; max-width: 150px; }
    .sx-say.play { border-color: rgba(229,180,83,.35); }
    .sx-say.play b { color: var(--rlc-gold-2); }
    .sx-say.reply { border-color: rgba(120,190,255,.3); }
    .sx-say.bad b { color: #ffb0ab; }
    .sx-mail { display: grid; grid-template-columns: auto minmax(0,1fr) auto; }
    .sx-mail .sx-ico { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,.05); color: var(--rlc-text-dim); }
    .sx-mail.unread .sx-ico { color: var(--rlc-gold); background: var(--rlc-gold-soft); }
  `);

  // ------------------------------------------------------------------ small parts

  const REL = [
    [50, L("Enger Freund", "Close friend"), "good"],
    [25, L("Mag dich", "Likes you"), "good"],
    [8, L("Freundlich", "Friendly"), ""],
    [-8, L("Neutral", "Neutral"), ""],
    [-25, L("Kühl", "Cool"), ""],
    [-40, L("Angespannt", "Tense"), "bad"],
    [-1000, L("Kann dich nicht ausstehen", "Can't stand you"), "bad"],
  ];
  const relOf = (v) => REL.find(([min]) => (Number(v) || 0) >= min) || REL[REL.length - 1];
  function relChip(v) {
    const [, label, tone] = relOf(v);
    return h("span", { class: ["sx-chip", tone] }, ctx.t(label));
  }
  const GROUP_TITLE = {
    party: L("In deiner Party", "In your party"),
    friends: L("Freunde", "Friends"),
    team: L("Team", "Team"),
    rivals: L("Rivalen", "Rivals"),
    known: L("Bekannte", "People you know"),
  };
  const empty = (title, text) => h("div", { class: "sx-empty" }, h("b", null, title), text);
  const loadingEl = () => h("div", { class: "sx-empty" }, t("Lädt …", "Loading …"));
  const ERR = {
    gone: L("Das ist nicht mehr offen.", "That is not open any more."),
    spam: L("Für heute hast du ihm genug geschrieben.", "You have written enough to him for today."),
    match: L("Nicht während eines Matches.", "Not during a match."),
    queued: L("Du bist gerade in der Suche.", "You are in the queue right now."),
    asks: L("Du hast heute schon genug Leute gefragt.", "You have asked enough people today."),
    scrimBusy: L("Du hast schon einen Scrim abgemacht.", "You have a scrim agreed already."),
  };
  const errText = (code) => ctx.t(ERR[code] || L("Das hat nicht geklappt.", "That did not work."));

  // ------------------------------------------------------------------ Friends

  const view = { friends: { pid: null }, messages: { pid: null, pick: false, reveal: null, staff: null, game: null }, lastRow: {} };

  function personRow(p, onOpen, keyPrefix, quiet) {
    const chips = [];
    if (p.unread) chips.push(h("span", { class: "sx-count" }, String(p.unread)));
    if (p.rival) chips.push(h("span", { class: "sx-chip bad" }, p.rival === "nemesis" ? t("Erzfeind", "Nemesis") : t("Rivale", "Rival")));
    else if (p.group !== "known" && !(quiet && Math.abs(Number(p.him) || 0) <= 8)) chips.push(relChip(p.him)); // "neutral" says nothing
    const fk = `${keyPrefix}/${p.id}`;
    return h(
      "button",
      { class: ["sx-row", quiet && "one", p.unread && "unread"], "data-focus-key": fk, "data-focus-default": view.lastRow[keyPrefix] === p.id ? "" : null, onclick: () => onOpen(p) },
      face(p.name, p.id, quiet ? 34 : 40),
      h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, p.displayName || p.name), crewIcon(p.id), p.org ? h("small", null, p.org) : null), quiet ? null : h("span", { class: "sx-sub" }, p.status || "")),
      h("span", { class: "sx-right" }, chips)
    );
  }

  function drawFriends(el, api) {
    const pid = view.friends.pid;
    if (pid != null) return drawPerson(el, api, pid);
    withData(api, (v) => {
      el.textContent = "";
      if (!v) return el.append(loadingEl());
      const box = h("div", { class: "sx" });
      const total = v.count || 0;
      box.append(
        h(
          "div",
          { class: "sx-sum" },
          t("{n} Spieler, die du kennst", "{n} players you know", { n: total }),
          v.people.party.length ? h("span", { class: "sx-chip gold" }, t("Party aktiv", "Party on")) : null
        )
      );
      if (!total) {
        box.append(empty(t("Noch niemand", "Nobody yet"), t("Folge Spielern auf Y, spiel Ranked mit anderen oder geh zu einem Team: wen du kennst, steht hier.", "Follow players on Y, play ranked with others or join a team: the people you know show up here.")));
      }
      for (const g of ["party", "friends", "team", "rivals", "known"]) {
        const list = v.people[g] || [];
        if (!list.length) continue;
        box.append(h("div", { class: "sx-sec" }, ctx.t(GROUP_TITLE[g]), h("i", null, String(list.length))));
        box.append(
          h(
            "div",
            { class: "sx-list" },
            list.map((p) =>
              personRow(p, (x) => {
                view.lastRow.f = x.id;
                view.friends.pid = x.id;
                api.refresh();
              }, "f")
            )
          )
        );
      }
      el.append(box);
    });
  }

  function findPerson(pid) {
    if (!cache) return null;
    for (const g of Object.values(cache.people || {})) for (const p of g) if (p.id === pid) return p;
    return null;
  }

  function drawPerson(el, api, pid) {
    api.onBack(() => {
      view.friends.pid = null;
      api.refresh();
      return true;
    });
    const p = findPerson(pid);
    el.textContent = "";
    if (!p) {
      view.friends.pid = null;
      return drawFriends(el, api);
    }
    const box = h("div", { class: "sx" });
    box.append(
      h(
        "div",
        { class: "sx-profile" },
        face(p.name, p.id, 64),
        h("span", { class: "sx-main" }, nameLine(p.displayName || p.name, p.id), h("span", { class: "sx-sub" }, [p.orgName || (p.fa ? t("Free Agent", "Free agent") : ""), p.rating ? `${t("Rating", "Rating")} ${p.rating}` : ""].filter(Boolean).join(" · ")), h("span", { class: "sx-sub" }, p.status || ""))
      )
    );
    // what he thinks of the user, and the other way round
    const bar = (v) => {
      const x = Math.max(-100, Math.min(100, Number(v) || 0));
      return h("span", { class: "sx-bar" }, h("i", { style: { left: x >= 0 ? "50%" : `${50 + x / 2}%`, width: `${Math.abs(x) / 2}%`, background: x >= 0 ? "var(--rlc-ok)" : "var(--rlc-bad)" } }));
    };
    box.append(
      h(
        "div",
        { class: "sx-card" },
        h("div", { class: "sx-rel" }, h("span", null, t("Er über dich", "He about you")), bar(p.him), relChip(p.him)),
        h("div", { class: "sx-rel" }, h("span", null, t("Du über ihn", "You about him")), bar(p.me), relChip(p.me)),
        h(
          "div",
          { class: "sx-btns" },
          p.mutual ? h("span", { class: "sx-chip good" }, t("Ihr folgt euch", "You follow each other")) : p.followsMe ? h("span", { class: "sx-chip" }, t("Folgt dir", "Follows you")) : p.iFollow ? h("span", { class: "sx-chip" }, t("Du folgst ihm", "You follow him")) : null,
          p.team ? h("span", { class: "sx-chip gold" }, t("Teamkollege", "Team-mate")) : null,
          p.rank ? h("span", { class: "sx-chip" }, `2v2 · ${p.rank}`) : null
        )
      )
    );
    if (p.pal && p.pal.g) {
      box.append(
        h(
          "div",
          { class: "sx-stats" },
          h("div", { class: "sx-stat" }, h("b", null, String(p.pal.g)), h("span", null, t("Ranked zusammen", "Ranked together"))),
          h("div", { class: "sx-stat" }, h("b", null, `${p.pal.w}-${p.pal.l}`), h("span", null, t("Bilanz", "Record"))),
          h("div", { class: "sx-stat" }, h("b", null, `${p.chem >= 0 ? "+" : ""}${p.chem}`), h("span", null, t("Chemie", "Chemistry")))
        )
      );
    }
    const actions = h("div", { class: "sx-actions" });
    const act = (key, label, sub, run, primary) =>
      h(
        "button",
        { class: "sx-row", "data-focus-key": `person/${key}`, "data-focus-default": primary ? "" : null, onclick: run },
        h("span", { class: "sx-face staff", style: { width: "34px", height: "34px" } }, icon(primary ? "chat" : key === "file" ? "user" : key === "y" ? "globe" : "play", 17)),
        h("span", { class: "sx-main" }, h("b", null, label), sub ? h("span", { class: "sx-sub" }, sub) : null),
        h("span", { class: "sx-right" }, icon("chevron", 16))
      );
    actions.append(
      act("msg", t("Nachricht schreiben", "Write a message"), p.preview ? p.preview.text : t("Noch keine Nachrichten", "No messages yet"), () => openThread(api, p.id), true),
      act("file", t("Spielerakte", "Player file"), t("Werte, Vertrag, Karriere", "Ratings, contract, career"), () => {
        leave();
        press("player-detail", { "data-pid": String(p.id) });
      }),
      act("y", t("Profil auf Y", "Profile on Y"), `@${String(p.name).toLowerCase().replace(/[^a-z0-9_]/g, "")}`, () => {
        leave();
        ctx.events.emit("y-social:profile", { key: "p" + p.id });
      })
    );
    box.append(h("div", { class: "sx-sec" }, t("Aktionen", "Actions")), actions);
    box.append(h("div", { class: "sx-tip" }, t("Party, Scrim und 1v1 fragst du in der Nachricht an: er antwortet dort.", "Ask for a party, a scrim or a 1v1 in a message: he answers there.")));
    el.append(box);
  }

  // ------------------------------------------------------------------ Messages

  /** your own staff (plugin player-staff), coach and agent (the game's chat), the creators' DMs (the game's Y) */
  /** the day of a message or chat when the game or a plugin gives one ("YYYY-MM-DD"), for the newest-first list */
  const dateOf = (x) => {
    const d = x && (x.date || x.lastDate);
    return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
  };
  const OWN_ROLE = { coach: ["Persönlicher Coach", "Personal coach"], mental: ["Mentalcoach", "Mental coach"], physio: ["Physio", "Physio"], analyst: ["Analyst", "Analyst"], social: ["Social-Media-Manager", "Social media manager"] };
  const GC = ctx.socialGameChat || (typeof require === "function" ? require("./gamechat") : null);
  function staffRows() {
    const s = S();
    const cc = s.careerChat;
    const out = [];
    // the people you pay first: their chat opens right here, like everyone else's
    const own = plugin("player-staff");
    for (const p of (own && Array.isArray(own.people) ? own.people : [])) {
      const r = OWN_ROLE[p.role] || [p.role, p.role];
      out.push({
        key: "own-" + p.role,
        own: true,
        name: p.name,
        role: t(r[0], r[1]),
        unread: Number(p.unread) || 0,
        last: p.last || null,
        date: dateOf(p),
        run: (api) => {
          view.messages.staff = p.role;
          if (api) api.refresh();
        },
      });
    }
    // coach and agent: the game's chat (either shape of it: gamechat.js), opened here in the panel
    for (const [kind, who, role] of [["coach", "manager", t("Trainer", "Coach")], ["agent", "agent", t("Berater", "Agent")]]) {
      const th = GC ? GC.careerThread(cc, who) : null;
      if (!th || !th.name) continue;
      const msgs = GC.normalize(th.messages).filter((x) => x.by !== "note");
      const last = msgs[msgs.length - 1];
      out.push({ key: who, game: kind, name: th.name, role, unread: th.unread, last: last ? (last.by === "me" ? t("Du: ", "You: ") : "") + last.text : null, date: last ? last.date : null, run: (api) => openGame(kind, who, api) });
    }
    const so = s.social || {};
    const dms = Array.isArray(so.dms) ? so.dms : [];
    const creators = Array.isArray(so.creators) ? so.creators : [];
    for (const dm of dms) {
      if (!dm || typeof dm !== "object") continue;
      const c = creators.find((x) => x.id === dm.cid);
      let unread = 0;
      try {
        const f = game("xDmUnread");
        unread = typeof f === "function" ? Number(f(dm.cid)) || 0 : Number(dm.unread) || (dm.unread === true ? 1 : 0);
      } catch (e) {
        unread = 0;
      }
      // the last message of the DM (the game's own list), else the deal's stage
      const msgs = GC ? GC.normalize(Array.isArray(dm.msgs) ? dm.msgs : dm.messages).filter((x) => x.by !== "note") : [];
      const last = msgs[msgs.length - 1];
      out.push({
        key: "creator-" + dm.cid,
        game: "creator",
        name: c ? c.name : t("Creator", "Creator"),
        role: t("Creator", "Creator"),
        unread,
        last: last ? (last.by === "me" ? t("Du: ", "You: ") : "") + last.text : dm.stage ? t("Deal: {s}", "Deal: {s}", { s: dm.stage }) : null,
        date: (last && last.date) || dateOf(dm),
        run: (api) => openGame("creator", dm.cid, api),
      });
    }
    return out;
  }
  const staffUnread = () => staffRows().reduce((n, r) => n + (r.unread || 0), 0);

  function clanInvite(x,api) {
    return h("div",{class:"sx-card hot"},
      h("span",{class:"sx-kicker"},t("Clan-Einladung","Clan invitation")),
      h("b",null,x.name),
      x.busy?h("small",null,t("Verlasse zuerst deinen Clan","Leave your current clan first")):null,
      h("div",{class:"sx-btns"},[true,false].map(yes=>h("button",{
        class:yes?"sx-btn gold":"sx-btn",disabled:yes && x.busy,
        "data-focus-key":"inv/clan/"+x.id+"/"+yes,onclick:()=>answerAct(api,x,yes)
      },yes?t("Annehmen","Accept"):t("Ablehnen","Decline")))));
  }

  function drawMessages(el, api) {
    if (view.messages.talk) return drawTalk(el, api, view.messages.talk);
    if (view.messages.staff) return drawStaffChat(el, api, view.messages.staff);
    if (view.messages.game) return drawGameChat(el, api, view.messages.game);
    if (view.messages.pick) return drawPick(el, api);
    if (view.messages.pid != null) return drawThread(el, api, view.messages.pid);
    withData(api, (v) => {
      el.textContent = "";
      const box = h("div", { class: "sx" });
      box.append(
        h(
          "button",
          {
            class: ["sx-btn wide", !lean() && "gold"],
            "data-focus-key": "msg/new",
            "data-focus-default": view.lastRow.m == null ? "" : null,
            onclick: () => {
              view.messages.pick = true;
              api.refresh();
            },
          },
          icon("chat", 16),
          t("Neue Nachricht", "New message")
        )
      );
      if (!lean()) for (const x of v?.open || []) if (x.kind==="clan") box.append(clanInvite(x,api));
      // the real people first
      const own = lean() ? talkRows(api) : [];
      if (own.length) box.append(sec(t("Deine Karriere", "Your career"), 0), h("div", { class: "sx-list" }, own));
      const unreadAll = (Number(snap().unread) || 0) + staffUnread();
      const msgRead = readAllBtn("messages", unreadAll, api);
      if (msgRead) box.append(msgRead);
      const staff = staffRows();
      const ownStaff = plugin("player-staff");
      const hire = !lean() && ownStaff && !(Array.isArray(ownStaff.people) && ownStaff.people.length) ? { key: "own-hire", name: t("Eigener Staff", "Your own staff"), role: t("Coach, Mentalcoach, Physio, Analyst, Social-Media-Manager", "Coach, mental coach, physio, analyst, social media manager"), unread: 0, last: t("Noch niemand eingestellt: Team → Staff", "Nobody hired yet: Team → Staff"), run: () => { leave(); ctx.ui.select("player-staff.staff"); } } : null;
      const staffRow = (r) =>
        h(
          "button",
          { class: ["sx-row", r.unread && "unread"], "data-focus-key": `msg/staff/${r.key}`, "data-focus-default": r.game && view.lastRow.m === `${r.game}/${r.key === "manager" || r.key === "agent" ? r.key : String(r.key).slice(8)}` ? "" : null, onclick: () => r.run(api) },
          h("span", { class: "sx-face staff", style: { width: "40px", height: "40px", fontSize: "14px" } }, initials(r.name)),
          // the name has the line to itself; the role goes under it, with the last message
          h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, r.name))), h("span", { class: "sx-sub" }, [r.role, r.last || t("Im Chat öffnen", "Open in the chat")].filter(Boolean).join(" · "))),
          h("span", { class: "sx-right" }, r.unread ? h("span", { class: "sx-count" }, String(r.unread)) : icon("chevron", 16))
        );
      const playerRow = (th) =>
        h(
          "button",
          {
            class: ["sx-row", th.unread && "unread"],
            "data-focus-key": `msg/p/${th.pid}`,
            "data-focus-default": view.lastRow.m === th.pid ? "" : null,
            onclick: () => openThread(api, th.pid),
          },
          face(th.name, th.pid, 40),
          h(
            "span",
            { class: "sx-main" },
            h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, th.name), crewIcon(th.pid), th.org ? h("small", null, th.org) : null), h("time", null, th.day || "")),
            h("span", { class: "sx-sub" }, th.preview ? (th.preview.by === "me" ? t("Du: ", "You: ") : "") + th.preview.text : "")
          ),
          h("span", { class: "sx-right" }, th.open ? h("span", { class: "sx-chip gold" }, t("Einladung", "Invite")) : null, th.unread ? h("span", { class: "sx-count" }, String(th.unread)) : null)
        );
      // every conversation in one list, newest first: staff, coach, agent, creators and players alike (contacts.js)
      const threads = v ? v.threads.filter((x) => !realOf(x.pid)) : [];
      const today = v ? v.today : (S().career || {}).currentDate;
      // rows first (contacts.js), the hint or "loading" only after all of them, as one small line
      const blocks = C && typeof C.messageBlocks === "function" ? C.messageBlocks({ staff, threads, today, extra: hire, loading: !v }) : staff.map((row) => ({ kind: "staff", row })).concat(threads.map((row) => ({ kind: "player", row })), hire ? [{ kind: "staff", row: hire }] : []);
      const every = blocks.filter((x) => x.kind === "staff" || x.kind === "player");
      const rows = lean() && !all.chats ? every.slice(0, 7) : every;
      const count = staff.length + threads.length;
      box.append(h("div", { class: "sx-sec" }, t("Gespräche", "Conversations"), count ? h("i", null, String(count)) : null));
      if (rows.length) box.append(h("div", { class: "sx-list" }, rows.map((x) => (x.kind === "staff" ? staffRow(x.row) : playerRow(x.row)))));
      if (rows.length < every.length) box.append(more("chats", every.length, api));
      if (blocks.some((x) => x.kind === "loading")) box.append(loadingEl());
      else if (!lean() && blocks.some((x) => x.kind === "hint")) box.append(h("div", { class: "sx-hint" }, h("b", null, t("Noch keine Gespräche mit Spielern.", "No conversations with players yet.")), " ", t("Schreib jemandem mit «Neue Nachricht», oder warte: Spieler melden sich auch selbst.", "Write to someone with \"New message\", or wait: players get in touch too.")));
      el.append(box);
    });
  }

  /** "New message": everyone the user knows, by group */
  function drawPick(el, api) {
    api.onBack(() => {
      view.messages.pick = false;
      api.refresh();
      return true;
    });
    withData(api, (v) => {
      el.textContent = "";
      if (!v) return el.append(loadingEl());
      const box = h("div", { class: "sx" }, h("div", { class: "sx-sum" }, t("An wen?", "To whom?")));
      let first = true;
      for (const g of ["party", "friends", "team", "rivals", "known"]) {
        const list = v.people[g] || [];
        if (!list.length) continue;
        box.append(h("div", { class: "sx-sec" }, ctx.t(GROUP_TITLE[g])));
        box.append(
          h(
            "div",
            { class: "sx-list" },
            list.map((p) => {
              const row = personRow(p, (x) => {
                view.messages.pick = false;
                openThread(api, x.id);
              }, "pick");
              if (first) row.setAttribute("data-focus-default", "");
              first = false;
              return row;
            })
          )
        );
      }
      if (first) box.append(empty(t("Noch niemand", "Nobody yet"), t("Du kennst noch keine Spieler.", "You don't know any players yet.")));
      el.append(box);
    });
  }

  /** a conversation: cached per player, fetched when opened and after every message */
  const threads = new Map();
  function openThread(api, pid) {
    if (realOf(pid)) return openTalk(`p${pid}`, api); // somebody real: they answer themselves
    view.messages.pid = pid;
    view.messages.pick = false;
    view.lastRow.m = pid;
    view.friends.pid = view.friends.pid === pid ? null : view.friends.pid;
    threads.delete(pid);
    if (ui.sideTab !== TABS.messages) api.open(TABS.messages);
    else api.refresh();
  }

  let sending = false;
  function drawThread(el, api, pid) {
    api.onBack(() => {
      view.messages.pid = null;
      view.messages.reveal = null;
      api.refresh();
      return true;
    });
    const th = threads.get(pid);
    if (!th) {
      el.textContent = "";
      el.append(loadingEl());
      ctx
        .invoke("thread", { pid })
        .then((r) => {
          if (!r || !r.ok) {
            view.messages.pid = null;
            return api.refresh();
          }
          threads.set(pid, r);
          if (r.person && r.person.unread) {
            ctx.invoke("read", { pid }).then(() => {
              cacheAt = 0;
              refreshGame();
            });
          }
          api.refresh();
        })
        .catch(() => {
          view.messages.pid = null;
          api.refresh();
        });
      return;
    }
    el.textContent = "";
    // while he types, the head still shows him as he was (his answer tells what changed)
    const typing = view.messages.reveal && view.messages.reveal.pid === pid;
    const p = typing && view.messages.reveal.person ? view.messages.reveal.person : th.person;
    const box = h("div", { class: "sx" });
    box.append(
      h(
        "div",
        { class: "sx-head" },
        face(p.name, p.id, 46),
        h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, p.name), crewIcon(p.id), p.org ? h("small", null, p.org) : null), h("span", { class: "sx-sub" }, p.status || "")),
        relChip(p.him)
      )
    );
    const msgs = h("div", { class: "sx-msgs" });
    let lastDay = null;
    const reveal = view.messages.reveal && view.messages.reveal.pid === pid ? view.messages.reveal.upto : Infinity;
    th.messages.forEach((m, i) => {
      if (i > reveal) return;
      if (m.day !== lastDay) {
        msgs.append(h("div", { class: "sx-day" }, m.day));
        lastDay = m.day;
      }
      msgs.append(h("div", { class: ["sx-msg", m.by] }, m.text));
      if (m.act) msgs.append(actEl(api, pid, m.act));
    });
    if (!th.messages.length) msgs.append(h("div", { class: "sx-empty" }, t("Noch keine Nachrichten. Fang an:", "No messages yet. Start one:")));
    if (reveal !== Infinity) msgs.append(h("div", { class: "sx-msg them typing" }, h("i"), h("i"), h("i")));
    box.append(msgs);
    // what the user can write now
    const says = h("div", { class: "sx-says" });
    if (reveal !== Infinity) {
      // he is typing: nothing to pick meanwhile
    } else if (th.limit) {
      says.append(h("div", { class: "sx-tip" }, t("Für heute hast du ihm genug geschrieben. Morgen wieder.", "You have written enough to him for today. Again tomorrow.")));
    } else if (!th.presets.length) {
      says.append(h("div", { class: "sx-tip" }, t("Gerade gibt es nichts Neues zu sagen.", "Nothing new to say right now.")));
    } else {
      says.append(h("div", { class: "sx-sec" }, t("Schreiben", "Write")));
      th.presets.forEach((s, i) => {
        says.append(
          h(
            "button",
            { class: ["sx-say", s.kind], "data-focus-key": `say/${pid}/${s.key}`, "data-focus-default": i === 0 ? "" : null, disabled: sending || null, onclick: () => sendSay(api, pid, s.key) },
            h("b", null, s.label),
            h("span", null, s.text),
            h("em", null, s.hint)
          )
        );
      });
    }
    box.append(says);
    el.append(box);
    // the latest messages in view
    const scroller = el.closest(".rlc-side-body");
    if (scroller) requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight));
  }

  async function sendSay(api, pid, key) {
    if (sending) return;
    sending = true;
    const before = threads.get(pid);
    const n = before ? before.messages.length : 0;
    try {
      const r = await ctx.invoke("send", { pid, key });
      if (!r || !r.ok) {
        toast(errText(r && r.error), "error");
        threads.delete(pid);
        api.refresh();
        return;
      }
      threads.set(pid, r.thread);
      cacheAt = 0;
      // his answer comes after a moment of typing (when there is one)
      const mine = n; // the user's message is the first new one
      const answered = r.thread.messages.length > n + 1;
      if (answered) {
        view.messages.reveal = { pid, upto: mine, person: before ? before.person : null };
        api.refresh();
        await new Promise((res) => setTimeout(res, 700 + Math.min(900, r.thread.messages[n + 1].text.length * 14)));
        view.messages.reveal = null;
      }
      api.refresh();
      if (r.party) toast(t("Ihr seid jetzt eine Party. Ab in Ranked!", "You are a party now. Off to ranked!"), "ok");
      if (r.scrim) toast(t("Scrim abgemacht.", "Scrim agreed."), "ok");
      refreshGame();
    } catch (e) {
      toast(errText("error"), "error");
    } finally {
      sending = false;
      view.messages.reveal = null;
    }
  }

  // ------------------------------------------------------------------ a chat with your own staff (plugin player-staff)

  const staffChats = new Map(); // role -> the last chat read
  let staffSending = false;
  function drawStaffChat(el, api, role) {
    api.onBack(() => {
      view.messages.staff = null;
      api.refresh();
      return true;
    });
    const c = staffChats.get(role);
    if (!c) {
      el.textContent = "";
      el.append(loadingEl());
      ctx
        .invoke("staffChat", { role })
        .then((r) => {
          if (!r || !r.ok) {
            view.messages.staff = null;
            return api.refresh();
          }
          staffChats.set(role, r);
          if (r.unread) ctx.invoke("staffRead", { role }).then(() => refreshGame(), () => {});
          api.refresh();
        })
        .catch(() => {
          view.messages.staff = null;
          api.refresh();
        });
      return;
    }
    el.textContent = "";
    const p = c.person;
    const box = h("div", { class: "sx" });
    const mood = p.opinion >= 40 ? t("mag dich sehr", "likes you a lot") : p.opinion >= 10 ? t("mag dich", "likes you") : p.opinion > -10 ? t("neutral", "neutral") : p.opinion > -30 ? t("angespannt", "strained") : t("kurz vor dem Absprung", "about to leave");
    box.append(
      h(
        "div",
        { class: "sx-head" },
        h("span", { class: "sx-face staff", style: { width: "46px", height: "46px", fontSize: "15px" } }, initials(p.name)),
        h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, p.name), h("small", null, p.roleName)), h("span", { class: "sx-sub" }, `${t("Dein Staff", "Your staff")} · ${ctx.ui.money(p.wage, { full: true })} ${t("pro Woche", "a week")} · ${mood}`)),
        h("button", { class: "sx-btn", "data-focus-key": `staff/${role}/page`, onclick: () => { leave(); ctx.ui.select("player-staff.staff"); } }, t("Profil", "Profile"))
      )
    );
    const msgs = h("div", { class: "sx-msgs" });
    let lastDay = null;
    for (const m of c.messages) {
      if (m.day !== lastDay) {
        msgs.append(h("div", { class: "sx-day" }, m.day));
        lastDay = m.day;
      }
      msgs.append(h("div", { class: ["sx-msg", m.by] }, m.text));
    }
    if (!c.messages.length) msgs.append(h("div", { class: "sx-empty" }, t("Noch keine Nachrichten. Fang an:", "No messages yet. Start one:")));
    if (staffSending) msgs.append(h("div", { class: "sx-msg them typing" }, h("i"), h("i"), h("i")));
    box.append(msgs);
    const says = h("div", { class: "sx-says" });
    if (!staffSending) {
      says.append(h("div", { class: "sx-sec" }, t("Schreiben", "Write")));
      c.presets.forEach((s, i) => {
        const hint = s.hint || (s.wage != null ? `${ctx.ui.money(s.wage, { full: true })} ${t("pro Woche", "a week")}` : s.cost != null ? `${t("Kostet", "Costs")} ${ctx.ui.money(s.cost, { full: true })}` : "");
        says.append(
          h(
            "button",
            { class: ["sx-say", s.kind === "gold" ? "play" : ""], "data-focus-key": `staffsay/${role}/${s.key}/${s.mate || s.id || ""}`, "data-focus-default": i === 0 ? "" : null, disabled: s.disabled || null, onclick: s.disabled ? null : () => staffSay(api, role, s) },
            h("b", null, s.label),
            h("span", null, s.text),
            h("em", null, hint)
          )
        );
      });
    }
    box.append(says);
    el.append(box);
    const scroller = el.closest(".rlc-side-body");
    if (scroller) requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight));
  }
  async function staffSay(api, role, s) {
    if (staffSending) return;
    staffSending = true;
    api.refresh();
    try {
      const [r] = await Promise.all([ctx.invoke("staffSay", { role, key: s.key, mate: s.mate, id: s.id }), new Promise((res) => setTimeout(res, 900))]);
      if (!r || !r.ok) {
        const msg = r && r.error === "money" ? t("Nicht genug Geld auf dem Konto", "Not enough money in your wallet") : r && r.error === "cooldown" ? t("Noch nicht wieder", "Not yet again") : errText(r && r.error);
        toast(msg, "error");
      } else if (r.chat && r.chat.ok) staffChats.set(role, r.chat);
      else staffChats.delete(role);
      refreshGame();
    } catch (e) {
      toast(errText("error"), "error");
    } finally {
      staffSending = false;
      api.refresh();
    }
  }

  // ------------------------------------------------------------------ the game's own chats: coach, agent, creators

  // The same conversation view as a player's: the game's messages (read from its data each time, main part
  // "gameChat"), then what the user can say. Coach and agent: the game's own answers, lifted from the HTML the game
  // draws for its chat (gamechat.optionsFromHtml) and sent by pressing a copy of the game's button, so the game does
  // what its own chat does. A creator: a few fitting words (main part "creatorSay"), written into the game's DM.
  // A deal itself (its terms, yes or no) and anything the panel cannot offer stay one button away in the game.

  const gameChats = new Map(); // "kind/id" -> the last chat read
  const gameKey = (g) => `${g.kind}/${g.id}`;
  let gameSending = false;

  /** open one of the game's chats in the panel (from the list, the game's chat list or another plugin) */
  function openGame(kind, id, api) {
    view.messages.game = { kind, id };
    view.messages.staff = null;
    view.messages.pid = null;
    view.messages.pick = false;
    view.lastRow.m = `${kind}/${id}`;
    gameChats.delete(gameKey(view.messages.game));
    if (api) return ui.sideTab !== TABS.messages ? api.open(TABS.messages) : api.refresh();
    if (!on()) return;
    if (ui.sideOpen && ui.sideTab === TABS.messages) ui.refreshSide();
    else ui.openSide(TABS.messages);
  }

  /** the game's function that draws the chat with the coach ("manager") or the agent: its HTML has the answers */
  function careerChatHtml(who) {
    let name = who === "manager" ? "ccManagerHtml" : null;
    if (!name) {
      try {
        const names = typeof ctx.game.names === "function" ? ctx.game.names() : [];
        name = names.find((n) => /^cc\w*Agent\w*Html$/.test(n)) || null;
      } catch (e) {
        name = null;
      }
    }
    const f = name ? game(name) : null;
    if (typeof f !== "function") return "";
    try {
      const html = f(S().careerChat || {});
      return typeof html === "string" ? html : "";
    } catch (e) {
      ctx.log.warn(`the game's ${name} failed:`, e && e.message);
      return "";
    }
  }
  /** what the user can answer the coach or agent: the game's own buttons, or none */
  function careerAnswers(who) {
    return GC ? GC.optionsFromHtml(careerChatHtml(who)).filter((o) => !o.disabled) : [];
  }
  /** press a copy of one of the game's answer buttons: the game's own click handling sends it */
  function pressGame(attrs, who) {
    try {
      if (who) ctx.game.set("ccWith", who);
    } catch (e) {
      /* the game reads the button's own data then */
    }
    const b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    for (const [k, v] of Object.entries(attrs || {})) b.setAttribute(k, v);
    (document.getElementById("app") || document.body).appendChild(b);
    b.click();
    b.remove();
  }

  function drawGameChat(el, api, g) {
    api.onBack(() => {
      view.messages.game = null;
      api.refresh();
      return true;
    });
    const key = gameKey(g);
    const c = gameChats.get(key);
    if (!c) {
      el.textContent = "";
      el.append(loadingEl());
      ctx
        .invoke("gameChat", { kind: g.kind, id: g.id })
        .then((r) => {
          if (!r || !r.ok) {
            view.messages.game = null;
            return api.refresh();
          }
          gameChats.set(key, r);
          // opened: read, in the game's own data (its list and badges show the same)
          if (r.unread) ctx.invoke("gameRead", { kind: g.kind, id: g.id }).then(() => refreshGame(), () => {});
          api.refresh();
        })
        .catch(() => {
          view.messages.game = null;
          api.refresh();
        });
      return;
    }
    el.textContent = "";
    // the name the game's chat list shows (its snapshot names coach and agent even when the save's thread does not)
    const shown = g.kind !== "creator" && GC ? GC.careerThread(S().careerChat, g.id) : null;
    const p = { ...(c.person || {}), ...(shown && shown.name ? { name: shown.name } : {}) };
    const box = h("div", { class: "sx" });
    const inGame = () => {
      if (g.kind === "creator") {
        leave();
        press("x-chat-open", { "data-cid": String(g.id) });
      } else openOffice("chat", { with: g.id });
    };
    box.append(
      h(
        "div",
        { class: "sx-head" },
        h("span", { class: "sx-face staff", style: { width: "46px", height: "46px", fontSize: "15px" } }, initials(p.name || "?")),
        h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, p.name || "?"), h("small", null, p.role || "")), h("span", { class: "sx-sub" }, g.kind === "creator" && p.stage ? t("Deal: {s}", "Deal: {s}", { s: p.stage }) : g.kind === "creator" ? "Y" : t("Chat im Büro", "Office chat"))),
        h("button", { class: "sx-btn", "data-focus-key": `game/${key}/open`, onclick: inGame }, g.kind === "creator" ? t("Auf Y", "On Y") : t("Im Büro", "In the office"))
      )
    );
    const msgs = h("div", { class: "sx-msgs" });
    let lastDay = null;
    for (const m of c.messages || []) {
      if (m.day && m.day !== lastDay) {
        msgs.append(h("div", { class: "sx-day" }, m.day));
        lastDay = m.day;
      }
      msgs.append(h("div", { class: ["sx-msg", m.by === "me" ? "me" : m.by === "note" ? "note" : "them"] }, m.text));
    }
    if (!(c.messages || []).length) msgs.append(h("div", { class: "sx-empty" }, t("Noch keine Nachrichten.", "No messages yet.")));
    if (gameSending) msgs.append(h("div", { class: "sx-msg them typing" }, h("i"), h("i"), h("i")));
    box.append(msgs);
    const says = h("div", { class: "sx-says" });
    if (!gameSending) {
      const say = (label, text, hint, fk, i, run) => h("button", { class: "sx-say", "data-focus-key": fk, "data-focus-default": i === 0 ? "" : null, onclick: run }, h("b", null, label), h("span", null, text || ""), h("em", null, hint || ""));
      if (g.kind === "creator") {
        if (c.limit) says.append(h("div", { class: "sx-tip" }, t("Für heute hast du genug geschrieben. Morgen wieder.", "You have written enough for today. Again tomorrow.")));
        else if (c.presets && c.presets.length) {
          says.append(h("div", { class: "sx-sec" }, t("Schreiben", "Write")));
          c.presets.forEach((s, i) => says.append(say(s.label, s.text, s.hint, `gamesay/${key}/${s.key}`, i, () => creatorSay(api, g, s))));
        } else says.append(h("div", { class: "sx-tip" }, t("Gerade gibt es nichts Neues zu sagen.", "Nothing new to say right now.")));
        if (c.deal) says.append(h("div", { class: "sx-tip" }, t("Das Angebot selbst (annehmen, verhandeln, absagen) machst du auf Y.", "The offer itself (accept, negotiate, decline) is on Y.")));
      } else {
        const opts = careerAnswers(g.id);
        if (opts.length) {
          says.append(h("div", { class: "sx-sec" }, c.pending ? t("Er wartet auf deine Antwort", "He is waiting for your answer") : t("Schreiben", "Write")));
          opts.forEach((o, i) => says.append(say(o.label, o.hint, "", `gamesay/${key}/${o.attrs["data-msg"] || o.attrs["data-ask"] || i}`, i, () => careerSay(api, g, o))));
        } else says.append(h("div", { class: "sx-tip" }, t("Antworten gibt es gerade nur im Büro.", "Answers are only in the office right now.")));
      }
    }
    box.append(says);
    el.append(box);
    const scroller = el.closest(".rlc-side-body");
    if (scroller) requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight));
  }

  /** read a game chat again after the game had a moment to write its answer */
  async function reloadGame(api, g, wait) {
    await new Promise((res) => setTimeout(res, wait));
    await refreshGame();
    const r = await ctx.invoke("gameChat", { kind: g.kind, id: g.id }).catch(() => null);
    if (r && r.ok) gameChats.set(gameKey(g), r);
    else gameChats.delete(gameKey(g));
    if (r && r.ok && r.unread) await ctx.invoke("gameRead", { kind: g.kind, id: g.id }).catch(() => null);
  }
  async function careerSay(api, g, o) {
    if (gameSending) return;
    gameSending = true;
    api.refresh();
    try {
      pressGame(o.attrs, g.id);
      await reloadGame(api, g, 900);
      // the game keeps its answers back while the coach (or agent) is still "typing": look again for a few seconds,
      // or the chat would say "only in the office" until it is drawn anew
      for (let i = 0; i < 5 && !careerAnswers(g.id).length; i++) await reloadGame(api, g, 1200);
    } catch (e) {
      toast(errText("error"), "error");
    } finally {
      gameSending = false;
      cacheAt = 0;
      api.refresh();
    }
  }
  async function creatorSay(api, g, s) {
    if (gameSending) return;
    gameSending = true;
    api.refresh();
    try {
      const [r] = await Promise.all([ctx.invoke("creatorSay", { cid: g.id, key: s.key }), new Promise((res) => setTimeout(res, 900))]);
      if (!r || !r.ok) toast(errText(r && r.error), "error");
      else if (r.chat && r.chat.ok) gameChats.set(gameKey(g), r.chat);
      else gameChats.delete(gameKey(g));
      refreshGame();
    } catch (e) {
      toast(errText("error"), "error");
    } finally {
      gameSending = false;
      api.refresh();
    }
  }

  /** an invite or offer inside a message: yes / no while it is open */
  function actEl(api, pid, a) {
    const box = h("div", { class: "sx-act" });
    if (a.state === "open") {
      const yes = a.kind === "party" ? t("Annehmen", "Accept") : t("Zusagen", "Say yes");
      const no = a.kind === "party" ? t("Ablehnen", "Decline") : t("Absagen", "Say no");
      box.append(
        h("button", { class: "sx-btn gold", "data-focus-key": `act/${a.kind}/${a.id || a.pid}/yes`, "data-focus-default": "", onclick: () => answerAct(api, a, true, pid) }, icon("check", 15), yes),
        h("button", { class: "sx-btn", "data-focus-key": `act/${a.kind}/${a.id || a.pid}/no`, onclick: () => answerAct(api, a, false, pid) }, no)
      );
    } else {
      const label = a.state === "yes" ? t("Angenommen", "Accepted") : a.state === "no" ? t("Abgelehnt", "Declined") : t("Abgelaufen", "Expired");
      box.append(h("span", { class: ["sx-chip", a.state === "yes" ? "good" : ""] }, label));
    }
    return box;
  }

  async function answerAct(api, a, yes, pid) {
    try {
      const r = await ctx.invoke("answer", { kind: a.kind, pid: a.pid, id: a.id, yes });
      if (!r || !r.ok) toast(errText(r && r.error), "error");
      else if (a.kind === "party") toast(yes && r.yes ? t("{n} ist in deiner Party.", "{n} joined your party.", { n: r.name }) : yes ? t("{n} kann gerade nicht.", "{n} can't right now.", { n: r.name }) : t("Abgesagt.", "Declined."), yes && r.yes ? "ok" : "");
      else if (a.kind === "scrim") toast(yes ? t("Scrim abgemacht.", "Scrim agreed.") : t("Abgesagt.", "Declined."), yes ? "ok" : "");
      else if (a.kind === "challenge") toast(yes ? (r.when ? t("1v1 angenommen: {d}.", "1v1 accepted: {d}.", { d: r.when }) : t("1v1 angenommen.", "1v1 accepted.")) : t("Abgelehnt.", "Declined."), yes ? "ok" : "");
      if (r && r.thread && pid != null) threads.set(pid, r.thread);
      else if (pid != null) threads.delete(pid);
      cacheAt = 0;
      await Promise.all([load(true), refreshGame()]);
      api.refresh();
    } catch (e) {
      toast(errText("error"), "error");
    }
  }

  // ------------------------------------------------------------------ Invites

  function drawInvites(el, api) {
    withData(api, (v) => {
      el.textContent = "";
      if (!v) return el.append(loadingEl());
      const box = h("div", { class: "sx" });
      const list = v.open || [];
      if (!list.length) {
        box.append(empty(t("Gerade wartet nichts auf dich", "Nothing is waiting for you"), t("Hier erscheinen Clan-Einladungen, Einladungen zu Ranked und Scrims sowie 1v1-Herausforderungen.", "Clan invitations, Ranked invites, scrims and 1v1 challenges appear here.")));
      }
      let first = true;
      const focusFirst = () => {
        const f = first;
        first = false;
        return f ? "" : null;
      };
      for (const x of list) {
        const head = (kicker, title, sub) =>
          h("div", { class: "sx-card-head" }, face(x.name, x.pid, 44), h("span", { class: "sx-main" }, h("span", { class: "sx-kicker" }, kicker), h("span", { class: "sx-name" }, h("b", null, title), crewIcon(x.pid)), sub ? h("span", { class: "sx-sub" }, sub) : null));
        const msgBtn = () => h("button", { class: "sx-btn", "data-focus-key": `inv/${x.kind}/${x.id || x.pid}/msg`, onclick: () => openThread(api, x.pid) }, icon("chat", 15), t("Nachricht", "Message"));
        if (x.kind === "clan") {
          box.append(clanInvite(x,api));
        } else if (x.kind === "party") {
          box.append(
            h(
              "div",
              { class: "sx-card hot" },
              head(x.again ? t("Nochmal zusammen?", "Again together?") : t("Ranked-Einladung", "Ranked invite"), x.name, [x.org, `Ranked ${x.modeName}`, t("bis {d}", "until {d}", { d: x.until })].filter(Boolean).join(" · ")),
              h(
                "div",
                { class: "sx-btns" },
                h("button", { class: "sx-btn gold", "data-focus-key": `inv/party/${x.pid}/yes`, "data-focus-default": focusFirst(), onclick: () => answerAct(api, { kind: "party", pid: x.pid }, true, x.pid) }, icon("check", 15), t("Annehmen", "Accept")),
                h("button", { class: "sx-btn", "data-focus-key": `inv/party/${x.pid}/no`, onclick: () => answerAct(api, { kind: "party", pid: x.pid }, false, x.pid) }, t("Ablehnen", "Decline")),
                msgBtn()
              )
            )
          );
        } else if (x.kind === "scrim") {
          box.append(
            h(
              "div",
              { class: "sx-card hot" },
              head(t("Scrim-Anfrage", "Scrim request"), x.club || x.name, [x.name, `${x.mode} ${x.bo}`, x.day].filter(Boolean).join(" · ")),
              h(
                "div",
                { class: "sx-btns" },
                h("button", { class: "sx-btn gold", "data-focus-key": `inv/scrim/${x.id}/yes`, "data-focus-default": focusFirst(), onclick: () => answerAct(api, { kind: "scrim", id: x.id }, true, x.pid) }, icon("check", 15), t("Zusagen", "Say yes")),
                h("button", { class: "sx-btn", "data-focus-key": `inv/scrim/${x.id}/no`, onclick: () => answerAct(api, { kind: "scrim", id: x.id }, false, x.pid) }, t("Absagen", "Say no")),
                msgBtn()
              )
            )
          );
        } else if (x.kind === "challenge") {
          box.append(
            h(
              "div",
              { class: "sx-card hot" },
              head(t("1v1-Herausforderung", "1v1 challenge"), x.name, x.org),
              x.text ? h("div", { class: "sx-quote" }, `«${x.text}»`) : null,
              h(
                "div",
                { class: "sx-btns" },
                h("button", { class: "sx-btn gold", "data-focus-key": `inv/ch/${x.id}/yes`, "data-focus-default": focusFirst(), onclick: () => answerAct(api, { kind: "challenge", id: x.id }, true, null) }, icon("check", 15), t("Annehmen", "Accept")),
                h("button", { class: "sx-btn", "data-focus-key": `inv/ch/${x.id}/no`, onclick: () => answerAct(api, { kind: "challenge", id: x.id }, false, null) }, t("Ablehnen", "Decline")),
                msgBtn()
              )
            )
          );
        } else {
          const what =
            x.kind === "scrimNext"
              ? [t("Scrim abgemacht", "Scrim agreed"), `${x.club} · ${x.mode} ${x.bo} · ${x.day}`]
              : x.kind === "showmatch"
                ? [t("Showmatch", "Showmatch"), [t("1v1 gegen {n}", "1v1 vs {n}", { n: x.name }), x.when].filter(Boolean).join(" · ")]
                : [t("Wartet auf Antwort", "Waiting for an answer"), t("Dein 1v1 an {n}", "Your 1v1 to {n}", { n: x.name })];
          box.append(h("div", { class: "sx-card" }, head(what[0], x.kind === "scrimNext" ? x.club : x.name, what[1]), h("div", { class: "sx-btns" }, msgBtn())));
        }
      }
      el.append(box);
    });
  }

  // ------------------------------------------------------------------ Y

  function drawY(el, api) {
    el.textContent = "";
    const ys = plugin("y-social");
    const s = S();
    const so = s.social || {};
    const box = h("div", { class: "sx" });
    box.append(
      h(
        "button",
        {
          class: "sx-btn wide",
          "data-focus-key": "y/open",
          onclick: () => {
            leave();
            ctx.events.emit("y-social:open", { where: "notifications" });
          },
        },
        h("span", { class: "rlc-side-glyph", style: { fontSize: "15px" } }, "Y"),
        t("Mitteilungen auf Y öffnen", "Open notifications on Y")
      )
    );
    const yRead = readAllBtn("y", yBadge(), api);
    if (yRead) box.append(yRead);
    const open = ys && Array.isArray(ys.open) ? ys.open : [];
    box.append(h("div", { class: "sx-sec" }, t("Warten auf deine Antwort", "Waiting for your answer"), ys && ys.count ? h("i", null, String(ys.count)) : null));
    if (!open.length) box.append(h("div", { class: "sx-tip" }, t("Niemand wartet gerade auf eine Antwort von dir.", "Nobody is waiting for an answer from you right now.")));
    else
      box.append(
        h(
          "div",
          { class: "sx-list" },
          open.map((m, i) =>
            h(
              "button",
              {
                class: ["sx-row", m.unseen && "unread"],
                "data-focus-key": `y/m/${m.id}`,
                "data-focus-default": i === 0 ? "" : null,
                // answered right here: Y's own answers as a choice over the panel (y-social), not in the game's Y
                onclick: () => ctx.events.emit("y-social:answer", { id: m.id, where: m.where, here: true }),
              },
              face(m.name, m.kind === "player" ? m.authorId : null, 40),
              h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, m.name), m.kind === "player" ? crewIcon(m.authorId) : null, h("small", null, `@${m.handle}`))), h("span", { class: "sx-sub" }, m.text)),
              h("span", { class: "sx-right" }, h("span", { class: "sx-chip gold" }, t("Antworten", "Reply")))
            )
          )
        )
      );
    // new followers (the game's own list, newest first)
    const fol = (Array.isArray(so.followedBy) ? so.followedBy : []).slice(0, 8);
    if (fol.length) {
      box.append(h("div", { class: "sx-sec" }, t("Neue Follower", "New followers")));
      box.append(
        h(
          "div",
          { class: "sx-list" },
          fol.map((f) =>
            h(
              "button",
              {
                class: ["sx-row", !f.seen && "unread"],
                "data-focus-key": `y/f/${f.key}`,
                onclick: () => {
                  leave();
                  ctx.events.emit("y-social:profile", { key: f.key });
                },
              },
              face(f.name, /^p\d+$/.test(f.key) ? Number(f.key.slice(1)) : null, 36),
              h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, f.name), f.verified ? h("span", { class: "sx-chip gold" }, "✓") : null), h("span", { class: "sx-sub" }, [`@${f.handle}`, f.club, f.kind === "creator" ? t("Creator", "Creator") : null].filter(Boolean).join(" · "))),
              h("span", { class: "sx-right" }, !f.seen ? h("span", { class: "sx-dot" }) : icon("chevron", 16))
            )
          )
        )
      );
    }
    el.append(box);
  }
  const yBadge = () => {
    const ys = plugin("y-social");
    const so = S().social || {};
    return (ys ? Number(ys.count) || 0 : 0) + (Number(so.unseenFollows) || 0);
  };

  // ------------------------------------------------------------------ Inbox

  const MAIL_ICON = { training: "dumbbell", career_contract: "briefcase", career_offer: "briefcase", career_move: "briefcase", contract: "briefcase", salary: "coin", sponsor: "coin", money: "coin", welcome: "star", objectives: "target", award: "trophy", ranked: "medal", news: "news" };
  const mails = () => {
    const c = S().career;
    return c && Array.isArray(c.inbox) ? c.inbox : [];
  };
  const unreadMails = () => mails().filter((m) => m && m.unread).length;

  function drawInbox(el, api) {
    el.textContent = "";
    const list = mails()
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.id || 0) - (a.id || 0))
      .slice(0, 40);
    const box = h("div", { class: "sx" });
    box.append(h("button", { class: "sx-btn wide", "data-focus-key": "mail/open", onclick: () => openOffice("inbox") }, icon("inbox", 16), t("Posteingang öffnen", "Open the inbox")));
    const mRead = readAllBtn("mail", unreadMails(), api);
    if (mRead) box.append(mRead);
    if (!list.length) box.append(empty(t("Keine Post", "No mail"), t("Mails von Club, Agent, Sponsoren und BoostHub landen hier.", "Mail from your club, agent, sponsors and BoostHub lands here.")));
    else
      box.append(
        h(
          "div",
          { class: "sx-list" },
          list.map((m, i) =>
            h(
              "button",
              { class: ["sx-row", "sx-mail", m.unread && "unread"], "data-focus-key": `mail/${m.id}`, "data-focus-default": i === 0 ? "" : null, onclick: () => openOffice("inbox", { mail: m.id }) },
              h("span", { class: "sx-ico" }, icon(MAIL_ICON[m.type] || (/contract/.test(m.type) ? "briefcase" : "inbox"), 17)),
              h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("b", { style: { fontSize: "14px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, translate(m.title)), h("time", null, shortDate(m.date))), h("span", { class: "sx-sub" }, translate(m.body || ""))),
              h("span", { class: "sx-right" }, m.unread ? h("span", { class: "sx-dot" }) : null)
            )
          )
        )
      );
    el.append(box);
  }
  /** the game's mails are kept in English: its language pack's text, sentence by sentence (the core knows how) */
  function translate(s) {
    const text = String(s || "");
    try {
      const ht = window.RLC && window.RLC.hubTexts;
      if (!ht || typeof ht.translate !== "function") return text;
      const whole = ht.translate(text);
      if (whole) return whole.replace(/\u00df/g, "ss");
      const parts = text.split(/(?<=[.!?])(\s+)(?=[A-ZÄÖÜ])/);
      for (let i = 0; i < parts.length; i += 2) {
        const de = parts[i] && parts[i].trim() ? ht.translate(parts[i].trim()) : null;
        if (de) parts[i] = de;
      }
      return parts.join("").replace(/\u00df/g, "ss");
    } catch (e) {
      return text;
    }
  }
  const shortDate = (d) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ""));
    if (!m) return "";
    // "25.11." in German, "25 Nov" in English and each other language its own way
    const l = ctx.i18n.language();
    if (l === "de") return `${m[3]}.${m[2]}.`;
    try {
      return new Intl.DateTimeFormat(l === "en" ? "en-GB" : l, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) {
      return `${m[3]}.${m[2]}.`;
    }
  };

  // ------------------------------------------------------------------ the menu inside Rocket League: three tabs
  // Friends (real people first), Chats (every conversation, real ones too) and News (what waits for an answer, Y and
  // mail). The hub's own window keeps its tabs.

  const lean = () => !!(RLC.ingame && RLC.ingame.club);
  /** the career together (plugin "together"), when one is open */
  const TG = () => (RLC.together && RLC.together.v && RLC.together.v.on ? RLC.together : null);
  /** the people in it, without me */
  const real = () => (TG() ? (TG().v.people || []).filter((p) => !p.me) : []);
  const realOf = (pid) => real().find((p) => Number(p.pid) === Number(pid)) || null;
  const talks = () => (TG() && TG().v.talks) || [];
  const talkUnread = () => talks().reduce((n, x) => n + (x.unread || 0), 0);
  const mateHere = () => real().some((p) => TG() && p.team === TG().v.team.id);
  const clubKey = () => `club:${TG().v.team.id}`;
  const all = { friends: false, chats: false };

  const doing = (p) =>
    !p.online ? t("Nicht da", "Not here") : p.doing === "match" ? t("Im Match", "In a match") : p.doing === "training" ? t("Beim Training", "Training") : t("Ist da", "Here");
  const more = (key, n, api) =>
    h("button", { class: "sx-btn wide sx-more", "data-focus-key": `more/${key}`, onclick: () => ((all[key] = true), api.refresh()) }, t("Alle zeigen ({n})", "Show all ({n})", { n }));
  const sec = (title, n) => h("div", { class: "sx-sec" }, title, n ? h("i", null, String(n)) : null);
  const faceOf = (p, size) => {
    const pic = TG() && TG().face(p.pid);
    const f = face(p.name || "?", p.pid, size);
    if (pic) f.replaceChildren(h("img", { src: pic, alt: "", draggable: "false" }));
    f.classList.toggle("here", !!p.online);
    return f;
  };
  const talkOf = (key) => talks().find((x) => x.key === key) || null;
  const lastText = (x) => (x && x.last ? (x.last.by === "me" ? t("Du: ", "You: ") : x.key.startsWith("club:") ? `${x.last.name}: ` : "") + x.last.text : "");

  /** a real person, or everybody at the club */
  function talkRow(key, name, pic, sub, api) {
    const x = talkOf(key);
    return h(
      "button",
      { class: ["sx-row", "real", x && x.unread && "unread"], "data-focus-key": `talk/${key}`, "data-focus-default": view.lastRow.m === key ? "" : null, onclick: () => openTalk(key, api) },
      pic,
      h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, name))), h("span", { class: "sx-sub" }, sub)),
      h("span", { class: "sx-right" }, x && x.unread ? h("span", { class: "sx-count" }, String(x.unread)) : icon("chevron", 16))
    );
  }

  function leanFriends(el, api) {
    if (view.friends.pid != null) return drawPerson(el, api, view.friends.pid);
    withData(api, (v) => {
      el.textContent = "";
      const box = h("div", { class: "sx lean" });
      const mates = real().sort((a, b) => Number(!!b.online) - Number(!!a.online) || String(a.name).localeCompare(String(b.name)));
      // Road to Pro with a friend (co-op): the road of their career is a page of the menu (ingame/ui/p-road.js)
      const roads = (RLC.ingame.roads && RLC.ingame.roads()) || [];
      if (roads.length) {
        box.append(sec("Road to Pro", 0));
        box.append(h("div", { class: "sx-list" }, roads.map((r) => h("button", { class: "sx-row real", "data-focus-key": `road/${r.id}`, onclick: () => (api.close(), r.open()) }, face(r.name || "?", null, 44), h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, r.name))), h("span", { class: "sx-sub" }, r.sub)), h("span", { class: "sx-right" }, icon("chevron", 16))))));
      }
      if (TG()) {
        box.append(sec(t("In deiner Karriere", "In your career"), mates.length));
        if (mates.length)
          box.append(h("div", { class: "sx-list" }, mates.map((p) => talkRow(`p${p.pid}`, p.name, faceOf(p, 44), [doing(p), p.team === TG().v.team.id ? "" : p.club].filter(Boolean).join(" · "), api))));
        box.append(h("button", { class: "sx-btn wide", "data-focus-key": "friends/invite", onclick: () => (api.close(), RLC.ingame.club("invite")) }, icon("plus", 16), t("Freunde einladen", "Invite friends")));
      }
      if (!v) return void el.append(box, loadingEl());
      const ids = new Set(mates.map((p) => Number(p.pid)));
      const seen = new Set();
      const circle = ["party", "rivals", "friends", "team", "known"].flatMap((g) => v.people[g] || []).filter((p) => !ids.has(p.id) && !seen.has(p.id) && seen.add(p.id));
      const list = all.friends ? circle : circle.slice(0, 5);
      if (circle.length) {
        box.append(sec(t("Spieler, die du kennst", "Players you know"), 0));
        box.append(h("div", { class: "sx-list" }, list.map((p) => personRow(p, (x) => ((view.lastRow.f = x.id), (view.friends.pid = x.id), api.refresh()), "f", true))));
        if (circle.length > list.length) box.append(more("friends", circle.length, api));
      } else if (!mates.length) box.append(empty(t("Noch niemand", "Nobody yet"), t("Wer mit dir spielt oder dir auf Y folgt, steht hier.", "Who plays with you or follows you on Y is here.")));
      el.append(box);
    });
  }

  /** the real conversations: the club's first, then people (those who are here, and everybody already written to) */
  function talkRows(api) {
    if (!TG()) return [];
    const out = [];
    if (mateHere()) out.push(talkRow(clubKey(), TG().v.team.name, h("span", { class: "sx-face staff", style: { width: "40px", height: "40px" } }, icon("users", 20)), lastText(talkOf(clubKey())) || t("Alle in deinem Verein", "Everybody at your club"), api));
    const people = real().filter((p) => p.online || talkOf(`p${p.pid}`));
    const at = (p) => ((talkOf(`p${p.pid}`) || {}).last || {}).at || 0;
    for (const p of people.sort((a, b) => at(b) - at(a))) out.push(talkRow(`p${p.pid}`, p.name, faceOf(p, 40), lastText(talkOf(`p${p.pid}`)) || doing(p), api));
    return out;
  }

  // ---- a conversation with real people
  const lines = { key: "", id: "", list: /** @type {any[] | null} */ (null) };
  let draft = "";
  let writing = false;
  function openTalk(key, api) {
    view.messages = { pid: null, pick: false, reveal: null, staff: null, game: null, talk: key };
    view.lastRow.m = key;
    draft = "";
    lines.key = "";
    if (ui.sideOpen && ui.sideTab === TABS.messages) return api ? api.refresh() : ui.refreshSide();
    if (api && api.open) api.open(TABS.messages);
    else ui.openSide(TABS.messages);
  }
  const QUICK = [L("Bereit fürs Match?", "Ready for the match?"), L("Training?", "Training?"), L("Gleich da", "Be right there"), L("GG!", "GG!")];
  function drawTalk(el, api, key) {
    api.onBack(() => {
      view.messages.talk = null;
      api.refresh();
      return true;
    });
    const club = key.startsWith("club:");
    const p = club ? null : realOf(key.slice(1));
    if (!TG() || (!club && !p)) {
      view.messages.talk = null;
      return drawMessages(el, api);
    }
    const now = ((talkOf(key) || {}).last || {}).id || "";
    if (lines.key !== key || lines.id !== now || (talkOf(key) || {}).unread) {
      if (lines.key !== key) lines.list = null;
      lines.key = key;
      lines.id = now;
      TG().talk(key).then((r) => {
        if (lines.key !== key || !r || !r.ok) return;
        lines.list = r.messages;
        if (view.messages.talk === key && ui.sideOpen) api.refresh();
      });
    }
    const at = /** @type {any} */ (el.getRootNode()).activeElement; // the panel is in a tree of its own
    const typing = !!at && at.classList.contains("sx-write");
    const caret = typing ? at.selectionStart : 0;
    el.textContent = "";
    const box = h("div", { class: "sx lean talk" });
    box.append(
      h(
        "div",
        { class: "sx-head" },
        club ? h("span", { class: "sx-face staff", style: { width: "46px", height: "46px" } }, icon("users", 22)) : faceOf(p, 46),
        h("span", { class: "sx-main" }, h("span", { class: "sx-name" }, h("b", null, club ? TG().v.team.name : p.name)), h("span", { class: "sx-sub" }, club ? t("Alle in deinem Verein", "Everybody at your club") : doing(p)))
      )
    );
    const msgs = h("div", { class: "sx-msgs" });
    let who = null;
    for (const m of lines.list || []) {
      if (club && m.by === "them" && who !== m.from) msgs.append(h("div", { class: "sx-from" }, m.name));
      who = m.by === "me" ? null : m.from;
      msgs.append(h("div", { class: ["sx-msg", m.by] }, m.text));
    }
    if (lines.list && !lines.list.length) msgs.append(h("div", { class: "sx-empty" }, club || p.online ? t("Schreib die erste Nachricht.", "Write the first message.") : t("{n} bekommt deine Nachricht beim nächsten Mal.", "{n} gets your message next time.", { n: p.name })));
    const send = async (text) => {
      if (!String(text || "").trim() || writing) return;
      writing = true;
      const r = await TG().say(club ? "club" : p.pid, text).catch(() => null);
      writing = false;
      if (!r || !r.ok) return toast(t("Das ging nicht raus.", "That was not sent."), "error");
      draft = "";
      api.refresh();
    };
    const field = /** @type {any} */ (h("input", { class: "sx-write", type: "text", maxlength: "240", placeholder: t("Nachricht schreiben", "Write a message"), "data-focus-key": "talk/write", "data-focus-default": "" }));
    field.value = draft;
    field.addEventListener("input", () => (draft = field.value));
    field.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      send(field.value);
    });
    box.append(
      msgs,
      h("div", { class: "sx-quick" }, QUICK.map((q, i) => h("button", { class: "sx-chip", "data-focus-key": `talk/q${i}`, onclick: () => send(ctx.t(q)) }, ctx.t(q)))),
      h("div", { class: "sx-writes" }, field, h("button", { class: "sx-btn gold", "data-focus-key": "talk/send", onclick: () => send(draft) }, t("Senden", "Send")))
    );
    el.append(box);
    if (typing) field.focus(), field.setSelectionRange(caret, caret);
    const scroller = el.closest(".rlc-side-body");
    if (scroller) requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight));
  }

  // ---- news: what waits for an answer first, then what is new
  /** a number only for what somebody waits for; new mail and Y are a dot */
  const newsCount = () => Number(snap().open) || ((plugin("y-social") ? yBadge() : 0) + unreadMails() ? "dot" : 0);
  function leanNews(el, api) {
    withData(api, (v) => {
      el.textContent = "";
      const box = h("div", { class: "sx lean" });
      const ys = plugin("y-social");
      const waits = (v && v.open) || [];
      if (waits.length) {
        const cards = h("div");
        drawInvites(cards, api);
        box.append(sec(t("Wartet auf dich", "Waiting for you"), waits.length), cards);
      }
      const row = (key, cls, pic, name, sub, right, run) =>
        h("button", { class: ["sx-row", cls], "data-focus-key": key, onclick: run }, pic, h("span", { class: "sx-main" }, h("span", { class: "sx-line" }, h("span", { class: "sx-name" }, h("b", null, name))), h("span", { class: "sx-sub" }, sub)), h("span", { class: "sx-right" }, right));
      const post = mails().slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.id || 0) - (a.id || 0));
      const fresh = post.filter((m) => m.unread);
      const mail = (fresh.length ? fresh : post).slice(0, fresh.length ? 5 : 3);
      if (mail.length) box.append(sec(t("Post", "Mail"), fresh.length), h("div", { class: "sx-list" }, mail.map((m) => row(`mail/${m.id}`, m.unread && "unread", h("span", { class: "sx-ico" }, icon(MAIL_ICON[m.type] || "inbox", 17)), translate(m.title), shortDate(m.date), m.unread ? h("span", { class: "sx-dot" }) : null, () => openOffice("inbox", { mail: m.id })))));
      const open = (ys && Array.isArray(ys.open) ? ys.open : []).slice(0, 3);
      const follows = ys ? Number((S().social || {}).unseenFollows) || 0 : 0;
      if (open.length || follows) box.append(sec("Y", yBadge()));
      if (open.length) box.append(h("div", { class: "sx-list" }, open.map((m) => row(`y/m/${m.id}`, m.unseen && "unread", face(m.name, m.kind === "player" ? m.authorId : null, 40), m.name, m.text || "", icon("chevron", 16), () => ctx.events.emit("y-social:answer", { id: m.id, where: m.where, here: true })))));
      if (follows) box.append(h("div", { class: "sx-hint" }, follows === 1 ? t("1 neuer Follower", "1 new follower") : t("{n} neue Follower", "{n} new followers", { n: follows })));
      box.append(
        h("div", { class: "sx-two" },
          h("button", { class: "sx-btn", "data-focus-key": "mail/open", onclick: () => openOffice("inbox") }, t("Ganze Post", "All mail")),
          ys ? h("button", { class: "sx-btn", "data-focus-key": "y/open", onclick: () => (leave(), ctx.events.emit("y-social:open", { where: "notifications" })) }, t("Y öffnen", "Open Y")) : null
        )
      );
      const n = unreadMails() + (ys ? yBadge() : 0);
      if (n)
        box.append(
          h("button", { class: "sx-btn wide sx-readall", "data-focus-key": "news/read-all", onclick: async () => {
            for (const what of ["mail", "y"]) await ctx.invoke("readAll", { what }).catch(() => null);
            ctx.events.emit("y-social:seen", { where: "read-all" });
            cache = null;
            await refreshGame();
            api.refresh();
          } }, icon("check", 16), t("Alles gelesen", "Mark all as read"))
        );
      if (!waits.length && !mail.length && !ys) box.append(empty(t("Nichts Neues", "Nothing new"), ""));
      el.append(box);
    });
  }
  ui.addStyle(`
    .sx.lean .sx-row { padding: 11px 14px; }
    .sx.lean .sx-face.here { box-shadow: 0 0 0 2px #7fdcf0; border-color: transparent; }
    .sx-two { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
    .sx.lean .sx-row.one { padding: 8px 14px; }
    .sx .sx-more { background: transparent; color: var(--rlc-text-dim); }
    .sx.lean .sx-ico { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px; background: rgba(255,255,255,.05); color: var(--rlc-text-dim); }
    .sx-from { margin: 6px 0 -2px 6px; color: var(--rlc-text-faint); font-size: 12px; font-weight: 700; }
    .sx-quick { display: flex; flex-wrap: wrap; gap: 8px; }
    .sx-quick .sx-chip { padding: 7px 13px; font: inherit; font-size: 13px; font-weight: 650; color: var(--rlc-text); }
    .sx-writes { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
    .sx-write { min-width: 0; padding: 11px 14px; border-radius: 10px; border: 1px solid var(--rlc-line-2); background: rgba(0,0,0,.25); color: var(--rlc-text); font: inherit; font-size: 14.5px; outline: none; }
    .sx-write:focus, .sx-write.gp-focus { border-color: var(--rlc-gold); }
    .sx.talk .sx-msg { overflow-wrap: anywhere; }
  `);
  // a new message, somebody came or went: the open tab follows; nothing else is drawn again
  let talkSig = "";
  const hearTogether = () => {
    if (!RLC.together || !RLC.together.on) return void setTimeout(hearTogether, 1500);
    RLC.together.on(() => {
      const sig = JSON.stringify([talks().map((x) => [x.key, x.unread, x.last && x.last.id]), real().map((p) => [p.pid, p.online, p.doing, p.team])]);
      if (sig === talkSig) return;
      talkSig = sig;
      ui.update();
      if (ui.sideOpen && lean() && (ui.sideTab === TABS.friends || (ui.sideTab === TABS.messages && !view.messages.pid && !view.messages.staff && !view.messages.game && !view.messages.pick))) ui.refreshSide();
    });
  };
  hearTogether();

  // ------------------------------------------------------------------ the tabs

  const visible = () => on();
  ui.addSideTab({
    id: TABS.friends,
    order: 10,
    icon: "users",
    title: L("Freunde", "Friends"),
    subtitle: () => (lean() ? null : L("Wen du kennst und wie ihr zueinander steht", "Who you know and where you stand")),
    visible,
    render: (el, api) => (lean() ? leanFriends(el, api) : drawFriends(el, api)),
  });
  ui.addSideTab({
    id: TABS.messages,
    order: 20,
    icon: "chat",
    title: () => (lean() ? L("Chats", "Chats") : L("Nachrichten", "Messages")),
    subtitle: () => (lean() ? null : L("Staff, Creator und alle Spieler, die du kennst", "Staff, creators and every player you know")),
    visible,
    badge: () => (Number(snap().unread) || 0) + staffUnread() + (lean() ? talkUnread() : 0),
    render: drawMessages,
  });
  ui.addSideTab({
    id: TABS.news,
    order: 30,
    icon: "inbox",
    title: L("Neues", "News"),
    visible: () => visible() && lean(),
    badge: newsCount,
    render: leanNews,
  });
  ui.addSideTab({
    id: TABS.invites,
    order: 30,
    icon: "calendar",
    title: L("Einladungen", "Invites"),
    subtitle: L("Clan-Einladungen, Ranked, Scrims und 1v1", "Clan invites, Ranked, scrims and 1v1s"),
    visible: () => visible() && !lean(),
    badge: () => Number(snap().open) || 0,
    render: drawInvites,
  });
  ui.addSideTab({
    id: TABS.y,
    order: 40,
    glyph: "Y",
    title: L("Y-Mitteilungen", "Y notifications"),
    subtitle: L("Erwähnungen, Antworten und neue Follower", "Mentions, replies and new followers"),
    visible: () => on() && !lean() && !!plugin("y-social"),
    badge: yBadge,
    render: drawY,
  });
  ui.addSideTab({
    id: TABS.inbox,
    order: 50,
    icon: "inbox",
    title: L("Posteingang", "Inbox"),
    subtitle: L("Mails von Club, Agent und Sponsoren", "Mail from your club, agent and sponsors"),
    visible: () => visible() && !lean(),
    badge: unreadMails,
    render: drawInbox,
  });

  // ------------------------------------------------------------------ from outside

  /** open the panel on a conversation (another plugin: ctx.events.emit("social:open", { pid })) */
  function openFor(pid) {
    if (!on()) return;
    if (realOf(pid)) return openTalk(`p${Number(pid)}`, null);
    view.messages.talk = null;
    view.messages.pid = Number(pid);
    view.messages.pick = false;
    view.lastRow.m = Number(pid);
    threads.delete(Number(pid));
    if (ui.sideOpen && ui.sideTab === TABS.messages) ui.refreshSide();
    else ui.openSide(TABS.messages);
  }
  /** open the panel on a chat with your own staff (plugin player-staff): role "coach", "mental", ... */
  function openStaffFor(role) {
    if (!on()) return;
    view.messages.staff = String(role);
    view.messages.pid = null;
    view.messages.pick = false;
    staffChats.delete(String(role));
    if (ui.sideOpen && ui.sideTab === TABS.messages) ui.refreshSide();
    else ui.openSide(TABS.messages);
  }
  ctx.events.on("social:open", (e) => {
    // real people of the career together: { talk: "p12" | "club:3" }
    if (e && e.talk) return openTalk(String(e.talk), null);
    // your own staff's chat (plugin player-staff): { staff: "coach" }
    if (e && e.staff) return openStaffFor(e.staff);
    // the game's own chats: { game: "coach" | "agent" } or { game: "creator", cid }
    if (e && (e.game === "coach" || e.game === "agent")) return openGame(e.game, e.game === "coach" ? "manager" : "agent", null);
    if (e && e.game === "creator" && e.cid != null) return openGame("creator", e.cid, null);
    if (e && e.pid != null) openFor(e.pid);
    else if (e && e.tab && TABS[e.tab]) ui.openSide(TABS[e.tab]);
  });

  // ------------------------------------------------------------------ the game's chat list (office → Chats)

  /**
   * The game lists only the club's coach and your agent there. Below them come everyone else the career has:
   * your own staff, the creators you deal with, every player you write with and your friends (contacts.js says
   * who, in which order). Their rows look like the game's; a row opens that chat in the panel, the same one as
   * in Messages. career-ui's chat.js puts the role label next to the name (data-role).
   */
  const C = ctx.socialContacts || (typeof require === "function" ? require("./contacts") : null);
  ui.addStyle(`
    #office-root .pc-list .sx-oc-sec { margin: 14px 12px 4px; color: var(--rlc-text-faint); font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
    #office-root .pc-row.sx-oc .sx-face { margin: 0; }
    #office-root .pc-row.sx-oc .sx-face.staff { background: rgba(229,180,83,.12); color: var(--rlc-gold); border-color: rgba(229,180,83,.35); }
  `);
  const OC_SEC = { staff: L("Dein Staff", "Your staff"), creator: L("Creator", "Creators"), player: L("Spieler & Freunde", "Players & friends") };

  /** the contacts for the list, from what the panel already has (staff and creators: the snapshot; players: "view") */
  function officeContacts(v) {
    const own = plugin("player-staff");
    const staff = own && Array.isArray(own.people) ? own.people : [];
    const creators = staffRows()
      .filter((r) => String(r.key).startsWith("creator-"))
      .map((r) => ({ cid: String(r.key).slice(8), name: r.name, unread: r.unread, last: r.last, run: r.run }));
    const list = C.chatContacts({ staff, creators, threads: v ? v.threads : [], people: v ? v.people : {} });
    for (const c of list) if (c.kind === "creator") c.run = (creators.find((x) => x.cid === String(c.cid)) || {}).run;
    return list;
  }
  function openContact(c) {
    if (c.kind === "staff") return openStaffFor(c.staff);
    if (c.kind === "creator") return openGame("creator", c.cid, null);
    if (c.pid != null) openFor(c.pid);
  }
  function contactRow(c) {
    const prev = c.last ? (c.mine ? t("Du: ", "You: ") : "") + c.last : c.status || (c.kind === "staff" ? t("Im Chat öffnen", "Open in the chat") : "");
    const pic = c.kind === "player" ? face(c.name, c.pid, 40) : h("span", { class: "sx-face staff", style: { width: "40px", height: "40px", fontSize: "14px" } }, initials(c.name));
    pic.classList.add("pc-row-face");
    const row = h(
      "div",
      {
        class: ["pc-row", "sx-oc", c.unread ? "unread" : null],
        role: "button",
        tabindex: "0",
        "data-role": c.role || null,
        "data-oc": c.key,
        "data-focus-key": `office-chat/${c.key}`,
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          openContact(c);
        },
        onkeydown: (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          openContact(c);
        },
      },
      pic,
      h(
        "div",
        { class: "pc-row-text" },
        h("div", { class: "pc-row-name" }, c.name, c.unread ? h("span", { class: "nav-badge" }, String(c.unread)) : null),
        h("div", { class: ["pc-row-prev", prev ? null : "quiet"] }, prev)
      ),
      h("div", { class: "pc-row-date" }, c.day || "")
    );
    return row;
  }
  /** what the rows show: drawn again only when it changed (the rows themselves wake the office's observer) */
  const ocSig = (list) => JSON.stringify(list.map((c) => [c.key, c.name, c.unread, c.last, c.status, c.day, c.role, ctx.t(OC_SEC.player)]));
  let ocLoading = false;
  function officeChats() {
    const pane = document.querySelector("#office-root .cc-pane > .pc-list");
    if (!pane || !C) return;
    if (!on()) {
      for (const el of pane.querySelectorAll(".sx-oc, .sx-oc-sec")) el.remove();
      return;
    }
    const fresh = cache && Date.now() - cacheAt < 1500;
    if (!fresh && !ocLoading) {
      ocLoading = true;
      load().finally(() => {
        ocLoading = false;
        officeChats();
      });
    }
    const list = officeContacts(cache);
    const sig = ocSig(list);
    if (pane.dataset.sxOc === sig && pane.querySelector(".sx-oc, .sx-oc-none")) return;
    for (const el of pane.querySelectorAll(".sx-oc, .sx-oc-sec, .sx-oc-none")) el.remove();
    pane.dataset.sxOc = sig;
    if (!list.length) {
      pane.append(h("span", { class: "sx-oc-none", hidden: true }));
      return;
    }
    let sec = null;
    for (const c of list) {
      if (c.kind !== sec) {
        sec = c.kind;
        pane.append(h("div", { class: "sx-oc-sec" }, ctx.t(OC_SEC[sec])));
      }
      pane.append(contactRow(c));
    }
  }
  let ocQueued = false;
  const ocQueue = () => {
    if (ocQueued) return;
    ocQueued = true;
    queueMicrotask(() => {
      ocQueued = false;
      officeChats();
      officeReadAll();
    });
  };

  /**
   * "Mark all as read" in the game's own inbox window too (Inbox and Chats), next to its two tabs: that is where
   * players look when twenty mails and chats pile up after skipping days. The same action as the panel's button.
   */
  let orBusy = false;
  function officeReadAll() {
    const strip = document.querySelector("#office-root .ib-shell > .tabstrip");
    const old = document.querySelector("#office-root .sx-or");
    if (!strip || !on()) {
      if (old) old.remove();
      return;
    }
    const tab = (strip.querySelector(".tabstrip-tab.on") || {}).dataset;
    const what = tab && tab.otab === "chat" ? "messages" : tab && tab.otab === "inbox" ? "mail" : null;
    const n = what === "mail" ? unreadMails() : what === "messages" ? (Number(snap().unread) || 0) + staffUnread() : 0;
    const sig = `${what}:${n}`;
    if (old && old.dataset.sig === sig && old.parentElement === strip) return;
    if (old) old.remove();
    if (!what || !(n > 0)) return;
    strip.append(
      h(
        "button",
        {
          type: "button",
          class: "sx-or",
          "data-sig": sig,
          "data-focus-key": `office/${what}/read-all`,
          disabled: orBusy ? true : null,
          onclick: async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (orBusy) return;
            orBusy = true;
            try {
              const r = await ctx.invoke("readAll", { what });
              if (r && r.ok) {
                cache = null;
                await refreshGame();
              }
            } catch (err) {
              ctx.log.warn("read all: " + (err && err.message));
            }
            orBusy = false;
            ocQueue();
          },
        },
        icon("check", 15),
        t("Alle als gelesen markieren ({n})", "Mark all as read ({n})", { n })
      )
    );
  }
  try {
    ctx.hooks.after("hub:render", () => ocQueue());
  } catch (e) {
    ctx.log.warn("hub:render not found: the chat list gets its contacts when the office changes");
  }
  const ocWatch = () => {
    const office = document.getElementById("office-root");
    if (!office) return false;
    new MutationObserver(ocQueue).observe(office, { childList: true, subtree: true });
    return true;
  };
  if (!ocWatch()) ctx.events.on("core:ui-ready", () => ocWatch());

  // a player wrote: one card per burst ("Lesen" opens his conversation)
  let waiting = [];
  let waitTimer = 0;
  ctx.on("dm", (m) => {
    if (!m || m.pid == null) return;
    cache = null;
    threads.delete(Number(m.pid));
    waiting.push(m);
    clearTimeout(waitTimer);
    waitTimer = setTimeout(() => {
      const list = waiting;
      waiting = [];
      const last = list[list.length - 1];
      ui.notify({
        kicker: list.length > 1 ? t("{n} neue Nachrichten", "{n} new messages", { n: list.length }) : t("Neue Nachricht", "New message"),
        title: last.name,
        text: last.text,
        timeout: 10000,
        action: { label: t("Lesen", "Read"), run: () => openFor(last.pid) },
      });
    }, 1200);
  });

  // fresh lists when the game's state moves on (a new day, a match played)
  let lastDate = null;
  ctx.events.on("core:ui-ready", () => {
    lastDate = null;
  });
  setInterval(() => {
    const c = S().career;
    const d = c ? c.currentDate : null;
    if (d !== lastDate) {
      lastDate = d;
      cache = null;
      threads.clear();
      view.friends.pid = null;
      view.messages.pid = null;
      view.messages.pick = false;
      if (ui.sideOpen) ui.refreshSide();
    }
  }, 2000);
};
