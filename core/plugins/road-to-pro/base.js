"use strict";

/**
 * What all Road to Pro pages share (window code): texts and dates, pictures, the page data, actions, small parts.
 * Order of the files: words.js, ranks.js, base.js, person.js, discord-ui.js, sixmans-ui.js, pages.js, duo-ui.js, ui.js. Each one
 * hangs what it offers on ctx.road.
 */

module.exports = function base(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (x, vars) => ctx.t(x, vars);
  const kit = ctx.ui.kit;
  const Words = ctx.roadWords;
  const Ranks = ctx.roadRanks;
  const Handles = ctx.roadHandles;
  const Emblems = ctx.roadEmblems;

  const TAB = { home: "road-to-pro.page", duo: "road-to-pro.duo", discord: "road-to-pro.discord", sixmans: "road-to-pro.sixmans", team: "road-to-pro.stack", cups: "road-to-pro.cups", career: "road-to-pro.career" };

  // ------------------------------------------------------------------ icons

  const ICO = {
    dm: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>`,
    lock: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    userPlus: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
    check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    close: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    globe: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
    trophy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    users: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    userMinus: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
    chat: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    shuffle: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>`,
    gamepad: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="3"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15" cy="11" r="1"/><circle cx="18" cy="13" r="1"/></svg>`,
    reply: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>`,
  };
  const svgSpan = (svg, cls = "rtp-ico") => {
    const el = h("span", { class: cls });
    el.innerHTML = svg;
    return el;
  };

  // ------------------------------------------------------------------ the game: career, pictures

  const snap = () => ctx.game.snapshot() || {};
  const gameFn = (name) => {
    try {
      const f = ctx.game.has(name) ? ctx.game.get(name) : null;
      return typeof f === "function" ? f : null;
    } catch {
      return null;
    }
  };
  const isPlayerCareer = () => {
    const c = snap().career;
    return !!c && c.mode === "player";
  };
  const pluginAsset = (rel) => {
    try {
      return typeof ctx.asset === "function" ? ctx.asset(rel) : "";
    } catch {
      return "";
    }
  };
  const coreAsset = (rel) => {
    try {
      return typeof ctx.ui.asset === "function" ? ctx.ui.asset(rel) : "";
    } catch {
      return "";
    }
  };

  function hashStr(str) {
    let v = 2166136261;
    for (let i = 0; i < String(str || "").length; i++) {
      v = Math.imul(v ^ String(str).charCodeAt(i), 16777619);
    }
    return v >>> 0;
  }

  /** Resolve real RL Career Hub + player-photos portrait */
  const photoCache = new Map();
  function resolvePhoto(member) {
    if (!member) return null;
    if (member.playerId != null) {
      const key = String(member.playerId);
      if (photoCache.has(key)) return photoCache.get(key);
      let res = null;
      try {
        const faceHtml = gameFn("faceHtml");
        if (faceHtml) {
          const html = String(faceHtml(member.name || "", Number(member.playerId), "") || "");
          const m = /<img[^>]+src="([^"]+)"(?:[^>]*style="object-position:([^"]+)")?/.exec(html);
          if (m && m[1] && /has-photo/.test(html)) {
            res = { src: m[1], pos: m[2] || "50% 28%" };
          }
        }
        if (!res) {
          const photoOf = gameFn("photoOf");
          if (photoOf) {
            const ph = photoOf(Number(member.playerId));
            if (typeof ph === "string") res = { src: ph, pos: "50% 28%" };
            else if (ph && ph.src) res = { src: ph.src, pos: `${ph.x ?? 50}% ${ph.y ?? 28}%` };
          }
        }
      } catch {
        res = null;
      }
      if (res) {
        photoCache.set(key, res);
        return res;
      }
    }
    return null;
  }

  function resolveUserPhoto() {
    const c = snap().career;
    if (c?.profile?.avatar && typeof c.profile.avatar === "string") {
      return { src: c.profile.avatar, pos: "50% 28%" };
    }
    if (c?.userPlayerId != null) return resolvePhoto({ playerId: c.userPlayerId, name: c.profile?.name || "" });
    return null;
  }

  /** some people never set a picture: a plain figure on one of six colours */
  const DISCORD_DEFAULT_COLORS = ["#5865f2", "#3ba55c", "#faa61a", "#ed4245", "#eb459e", "#747f8d"];
  const FIGURE_SVG = '<svg viewBox="0 0 24 24" width="64%" height="64%" fill="#fff"><circle cx="12" cy="8.500" r="4.500"/><path d="M3.500 21c0-5 3.800-7.500 8.500-7.500s8.500 2.500 8.500 7.500z"/></svg>';

  function wantsDefaultDiscordAvatar(member) {
    // his picture stays the same when somebody of the community becomes a player of the save
    if (!member || member.pro || member.portraitFile || viewCache?.scene?.duo?.mates?.some((m) => m.name === member.name) || (member.playerId != null && !member.community)) return false;
    return hashStr("defav:" + member.name) % 100 < 17;
  }

  const botAvatarUrl = (name) => coreAsset(Handles.avatarFile(name));

  /** the picture of an official account: never one of the people's avatars. `logo`: the cup a bracket bot speaks for */
  function officialAvatar(kind, size, logo) {
    const wrap = h("div", { class: ["rtp-av official", kind], style: { width: `${size}px`, height: `${size}px` } });
    const src = kind === "boosthub" ? coreAsset("boosthub.png") : "";
    if (kind === "bracket" && logo) wrap.append(tournamentLogoEl(logo, Math.round(size * 0.82)));
    else if (src) wrap.append(h("img", { src, alt: "", draggable: "false" }));
    else wrap.innerHTML = kind === "rlcs" ? Emblems.logoSvg({ kind: "rlcs" }, size) : Emblems.officialSvg(kind, size);
    return wrap;
  }

  function avatarEl(member, size = 34, isUser = false) {
    const official = isUser ? null : Handles.officialOf(member?.name);
    if (official) return officialAvatar(official, size, member.logo);
    // a friend from co-op: the picture their own hub sent
    const friend = isUser ? null : (viewCache?.scene?.duo?.mates || []).find((m) => m.name === member?.name);
    const photo = isUser ? resolveUserPhoto() : friend?.face ? { src: friend.face, pos: "50% 50%" } : resolvePhoto(member);
    const useDefault = !isUser && !photo && wantsDefaultDiscordAvatar(member);
    const botSrc = !photo && !useDefault ? botAvatarUrl(member?.name || "RL") : null;
    const status = friend ? (friend.online ? "online" : "off") : member?.status === "Idle" ? "idle" : member?.pro && hashStr(member.name) % 3 === 0 ? "dnd" : "online";
    const wrap = h("div", { class: "rtp-av", style: { width: `${size}px`, height: `${size}px` } });

    if (useDefault) {
      const bg = DISCORD_DEFAULT_COLORS[hashStr("defc:" + (member?.name || "")) % DISCORD_DEFAULT_COLORS.length];
      wrap.style.background = bg;
      const clyde = h("span", { class: "rtp-av-clyde" });
      clyde.innerHTML = FIGURE_SVG;
      wrap.append(clyde);
    } else {
      const src = photo ? photo.src : botSrc;
      if (src) {
        const img = h("img", {
          src,
          alt: member?.name || "",
          draggable: "false",
          style: photo?.pos ? { objectPosition: photo.pos } : null,
        });
        img.onerror = () => {
          img.remove();
          wrap.prepend(h("span", { class: "rtp-av-init" }, String(member?.name || "RL").slice(0, 2).toUpperCase()));
        };
        wrap.append(img);
      } else {
        wrap.append(h("span", { class: "rtp-av-init" }, String(member?.name || "RL").slice(0, 2).toUpperCase()));
      }
    }
    if (size >= 26) wrap.append(h("span", { class: `rtp-dot ${status}` }));
    return wrap;
  }

  // ------------------------------------------------------------------ texts, numbers, dates

  const isDe = () => t(L("de", "en")) === "de";
  const loc = () => (isDe() ? "de-DE" : "en-US");
  const fmtNum = (n) => (n == null || !Number.isFinite(Number(n)) ? "–" : Math.round(Number(n)).toLocaleString(loc()));
  const money = (n) => "$" + fmtNum(n);
  const dateOf = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
  };
  const written = (iso, o) => {
    const d = dateOf(iso);
    const code = ctx.i18n && typeof ctx.i18n.language === "function" ? String(ctx.i18n.language() || "en") : "en";
    return d ? d.toLocaleDateString(isDe() ? "de-DE" : code === "en" ? "en-GB" : [code, "en-GB"], { timeZone: "UTC", ...o }) : String(iso || "");
  };
  const fmtDateShort = (iso) => written(iso, { day: "numeric", month: "short", year: "numeric" });
  const fmtDateLong = (iso) => written(iso, { day: "numeric", month: "long", year: "numeric" });
  /** a day of the running season: the year would only be noise */
  const fmtDay = (iso) => written(iso, { day: "numeric", month: "short" });
  const daysTo = (iso, from = viewCache?.date) => (dateOf(iso) && dateOf(from) ? Math.round((dateOf(iso) - dateOf(from)) / 864e5) : null);
  const inDays = (n) => (n == null ? "" : n < 0 ? t(L("vorbei", "over")) : n === 0 ? t(L("heute", "today")) : n === 1 ? t(L("morgen", "tomorrow")) : t(L(`in ${n} Tagen`, `in ${n} days`)));
  /** a text of the page data ({ de, en } or a line of the rules) in the reader's language, its dates and sums written out */
  const X = (x) => {
    if (x == null) return "";
    const said = typeof x === "string" && Words ? Words.say(x) : x;
    return String(typeof said === "string" ? said : t(said))
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => fmtDay(d))
      .replace(/\$(\d{4,})/g, (m, n) => money(n));
  };
  const pts = (n) => (n === 1 ? t(L("1 Punkt", "1 point")) : t(L(`${fmtNum(n)} Punkte`, `${fmtNum(n)} points`)));
  const signed = (n) => (Number(n) > 0 ? "+" : Number(n) < 0 ? "−" : "±") + fmtNum(Math.abs(Number(n) || 0));
  /** Render inline Discord Markdown (**bold**, *italic*, @mentions) */
  function renderRichText(text, myName, onMentionClick) {
    const tokens = String(text || "").split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return tokens.flatMap((tok) => {
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) return h("strong", null, tok.slice(2, -2));
      if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) return h("em", null, tok.slice(1, -1));
      return Handles.mentions(tok, known()).map((x) => {
        if (!x.name) return x.text;
        const low = x.name.toLowerCase();
        const isMe = (myName && low === String(myName).toLowerCase()) || low === "everyone" || low === "here";
        return h("span", { class: ["rtp-mention", isMe && "me"], onclick: onMentionClick && !isMe ? (e) => (e.stopPropagation(), onMentionClick(x.name)) : null }, x.text);
      });
    });
  }
  /** everybody a text can mention; worked out once per load of the page data */
  let knownFor = null, knownNames = null;
  function known() {
    const sc = viewCache?.scene;
    if (!sc) return null;
    if (knownFor !== sc) {
      knownFor = sc;
      knownNames = Handles.directory([sc.name, ...(sc.members || []).map((m) => m.name), ...(sc.contacts || []).map((c) => c.name), ...(sc.stack || [])]);
    }
    return knownNames;
  }

  // ------------------------------------------------------------------ Tournament Logos & 6Mans Crest

  function tournamentLogoEl(logo, size = 40) {
    const px = { width: `${size}px`, height: `${size}px` };
    const box = h("span", { class: "rtp-logo-svg", style: px });
    box.innerHTML = Emblems.logoSvg(logo, size);
    return box;
  }
  const sixMansCrestSvg = Emblems.crestSvg;

  function computeBadges(sc) {
    if (!sc) return { total: 0, dm: 0, hub: 0, rlcs: 0, servers: {}, channels: {} };
    const chMap = sc.unreadCh || {};
    const pings = sc.bracketPings || {};
    const joined = sc.servers || [];
    const channels = {};

    const hubChs = ["g-tier-cups", "d-tier-events", "c-tier-events", "b-tier-events", "ewc-news", "news", "general", "lft", "scrims"].filter((c) => !sc.pro?.active || !["g-tier-cups", "d-tier-events", "lft"].includes(c));
    let hub = 0;
    for (const c of hubChs) {
      const k = `hub:${c}`;
      const n = Number(chMap[k]) || 0;
      if (n > 0) { channels[k] = n; hub += n; }
    }

    const rlcsChs = ["announcements", "registration", "brackets", "general"];
    let rlcs = 0;
    for (const c of rlcsChs) {
      const k = `rlcs:${c}`;
      const n = (Number(chMap[k]) || 0) + (c === "brackets" ? Number(pings.rlcs?.count) || 0 : 0);
      if (n > 0) { channels[k] = n; rlcs += n; }
    }

    const servers = {};
    let srvTotal = 0;
    for (const srv of joined) {
      let sSum = 0;
      for (const c of ["announcements", "registration", "brackets", "general"]) {
        const k = `t:${srv}:${c}`;
        const n = (Number(chMap[k]) || 0) + (c === "brackets" ? Number(pings[srv]?.count) || 0 : 0);
        if (n > 0) { channels[k] = n; sSum += n; }
      }
      if (sSum > 0) { servers[srv] = sSum; srvTotal += sSum; }
    }

    let dm = 0;
    for (const [k, v] of Object.entries(chMap)) {
      if ((k.startsWith("@") || k === "group:stack") && Number(v) > 0) {
        channels[k] = Number(v);
        dm += Number(v);
      }
    }
    if (sc.groupProposal) dm += 1;

    return { total: hub + rlcs + srvTotal + dm, dm, hub, rlcs, servers, channels };
  }

  // ------------------------------------------------------------------ the page data and actions

  let viewCache = null;
  let loading = null;
  const loadView = () =>
    (loading ||= (async () => {
      try {
        const v = await ctx.invoke("view");
        const sc = v && v.scene;
        if (sc) Ranks.grow(sc.members || [], { name: sc.name, mmr: sc.mmr2 || sc.mmr, stackName: sc.teamName || "Your Stack" });
        viewCache = v;
      } catch (e) {
        ctx.log?.warn?.("road-to-pro view:", e?.message || e);
        viewCache = null;
      } finally {
        loading = null;
      }
      trackFixtures(viewCache);
      return viewCache;
    })());

  // the game's own Career Full-Time screen stays away from the series Road to Pro plays (they have their own ending)
  const roadFixtures = new Set();
  function trackFixtures(v) {
    for (const id of v?.scene?.roadFixtureIds || []) if (Number.isFinite(Number(id))) roadFixtures.add(Number(id));
  }

  const WHY = {
    match: L("Es läuft noch ein Match.", "A match is still running."), road: L("Das geht nur ohne Verein.", "That only works without a club."),
    offer: L("Das Angebot gilt nicht mehr.", "The offer is no longer open."), invite: L("Die Einladung gilt nicht mehr.", "The invitation is no longer open."), club: L("Der Verein hat keinen Platz mehr.", "The club has no place left."),
    daily: L("Für heute ist Schluss.", "That is it for today."), invalid: L("Das geht gerade nicht.", "That is not possible right now."),
  };
  /** runs an action of the plugin, says what came out of it and draws the page again */
  async function act(action, payload, done = null) {
    const res = await ctx.invoke(action, payload).catch((e) => ({ ok: false, message: e?.message }));
    if (res && res.fixtureId != null) roadFixtures.add(Number(res.fixtureId));
    if (!res || res.ok === false) ctx.ui.toast(X(res?.message || WHY[res?.why] || L("Das geht gerade nicht.", "That is not possible right now.")), "error");
    else if (done) ctx.ui.toast(X(done));
    else if (action === "plan" && res.text) ctx.ui.toast(X(res.text));
    await loadView();
    ctx.ui.refresh();
    return res;
  }
  /** does what an item of the page data offers: { action, payload, label, ask?, done? } */
  async function perform(x) {
    if (x.ask && !(await kit.confirm({ title: X(x.askTitle || x.label), text: X(x.askText || L("Das lässt sich nicht zurücknehmen.", "This cannot be undone.")), yes: X(x.label), danger: Boolean(x.danger) }))) return null;
    return act(x.action, x.payload || {}, x.done);
  }
  const offerButton = (x, key, o = {}) =>
    kit.button(X(x.label), { kind: x.main ? "gold" : x.danger ? "danger" : "", small: true, disabled: Boolean(x.off), title: x.hint ? X(x.hint) : undefined, key, onClick: () => perform(x), ...o });

  /** opens what an item points at: { tab, event?, view?, server?, dm? } */
  function go(to) {
    if (!to) return;
    // a friend from co-op reads your messages on the page for the two of you
    if (to.tab === "discord" && road.friendOf?.(to.dm || to.recruit)) ctx.ui.select(TAB.duo);
    else if (to.tab === "discord" && to.recruit) road.recruit(to.recruit);
    else if (to.tab === "discord") road.openDiscord({ server: to.server, channel: to.channel, dm: to.dm });
    else {
      if (to.tab === "cups") road.showCup(to.event || null, to.view || null);
      else if (to.view) road.pageView[to.tab] = to.view;
      ctx.ui.select(TAB[to.tab] || TAB.home);
    }
  }

  // ------------------------------------------------------------------ small parts

  const TIER = { G: L("Community", "Community"), D: L("Stufe D", "D-Tier"), C: L("Stufe C", "C-Tier"), B: L("Stufe B", "B-Tier"), A: "RLCS", S: L("Stufe S", "S-Tier") };
  const tierTag = (tier) => h("span", { class: `rtp-tier t-${String(tier || "G").toLowerCase()}` }, X(TIER[tier] || tier));
  function roleClassOf(m) {
    if (!m) return "role-dim";
    const mmr = m.mmr2 || m.mmr || 0;
    return m.pro ? "role-pro" : m.semi || mmr >= 1860 ? "role-ssl" : mmr >= 1435 ? "role-gc" : mmr >= 1075 ? "role-champ" : "role-dia";
  }
  const rankLabelOfMmr = (mmr, mode = 2) => Ranks.rankInfo(mmr, mode).short.replace("Unranked", t(L("Ohne Rang", "Unranked")));
  const rankIconUrlForMmr = (mmr, mode = 2) => coreAsset(Ranks.rankIcon(mmr, mode));

  const scene = () => viewCache?.scene || null;
  const board = () => scene()?.board || null;
  const memberOf = (name) => (scene()?.members || []).find((m) => m.name.toLowerCase() === String(name || "").toLowerCase()) || null;

  /** a page's card: a heading, something on its right, then rows */
  const card = (title, right, ...body) => h("section", { class: "rp-card" }, title ? h("div", { class: "rp-card-h" }, h("h3", null, X(title)), right ? h("div", { class: "rp-card-r" }, typeof right === "string" || right.de ? h("small", null, X(right)) : right) : null) : null, ...body);
  const kv = (label, value, cls = "") => h("div", { class: "rp-kv" }, h("span", null, X(label)), h("b", { class: ["num", cls] }, value != null && typeof value === "object" && value.de ? X(value) : value));
  const bar = (part, cls = "") => h("div", { class: ["rp-bar", cls] }, h("i", { style: { width: `${Math.max(0, Math.min(100, Math.round(part * 100)))}%` } }));
  const note = (text) => h("p", { class: "rp-note" }, X(text));
  const empty = (text, ...actions) => h("div", { class: "rp-empty" }, h("p", null, X(text)), actions.length ? h("div", { class: "rp-acts" }, ...actions) : null);
  /** a name that opens the player */
  const nameBtn = (name, key, cls = "") => h("button", { class: ["rp-name", cls], "data-focus-key": `rp/who/${key}/${name}`, onclick: (e) => (e.stopPropagation(), road.player(name)) }, name);
  /** a list that scrolls inside its card; it stands where it was when the page is drawn again or opened again */
  const places = new Map();
  let lists = new Map();
  const scroller = (id, cls, ...rows) => {
    const el = h("div", { class: ["rp-scroll", cls] }, ...rows);
    lists.set(id, el);
    return el;
  };
  /** after a page is drawn: every list back to its place; the function it gives keeps the places before the next draw */
  const settle = () => {
    const shown = lists;
    lists = new Map();
    for (const [id, el] of shown) if (places.get(id)) el.scrollTop = places.get(id);
    return () => {
      for (const [id, el] of shown) if (el.isConnected) places.set(id, el.scrollTop);
    };
  };

  const road = (ctx.road = {
    h, L, t, kit, TAB, ICO, svgSpan, snap, gameFn, isPlayerCareer, coreAsset, hashStr, avatarEl, renderRichText, tournamentLogoEl, sixMansCrestSvg, computeBadges,
    isDe, fmtNum, money, fmtDateShort, fmtDateLong, fmtDay, daysTo, inDays, X, pts, signed, loadView, act, perform, offerButton, go, tierTag, roleClassOf, rankLabelOfMmr, rankIconUrlForMmr,
    scene, board, memberOf, card, kv, bar, note, empty, nameBtn, scroller, settle, roadFixtures, clearPhotos: () => photoCache.clear(),
    /** the open part of a page with a switch, by tab */
    pageView: {},
    get view() { return viewCache; },
  });
};
