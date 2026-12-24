"use strict";

/**
 * The Discord page: servers, channels, announcements, direct messages, the team's group chat. What people write there
 * is English, as in the real scene; everything around it follows the hub's language.
 */

const MIC = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
const EAR = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.500"/><rect x="17" y="14" width="4" height="6" rx="1.500"/></svg>`;
const GEAR = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/></svg>`;
const say = (de, en) => ({ de, en });
const TOPIC = {
  "g-tier-cups": say("Offene Cups für alle, jede Woche neue", "Open cups for everybody, new ones every week"), "d-tier-events": say("Serien der Region, für Teams", "Regional series, for teams"), "c-tier-events": say("Grosse Drittanbieter-Cups und LANs", "Big third-party cups and LANs"), "b-tier-events": say("Cups, die Profis spielen", "Cups that pros play"), "ewc-news": say("Alles zum Esports World Cup", "Everything about the Esports World Cup"),
  news: say("Ergebnisse, Wechsel, Überraschungen", "Results, transfers, upsets"), general: say("Reden über alles", "Talk about anything"), lft: say("Mitspieler suchen und finden", "Looking for team mates"), scrims: say("Übungsspiele absprechen", "Arrange practice matches"),
  announcements: say("Termine und Regeln", "Dates and rules"), registration: say("Hier meldest du dich an", "Enter here"), brackets: say("Deine Spiele in diesem Cup", "Your matches in this cup"),
};

module.exports = function discordPage(ctx) {
  const road = ctx.road;
  const { h, L, t, X, ICO, svgSpan, coreAsset, avatarEl, renderRichText, tournamentLogoEl, computeBadges, fmtNum, fmtDateShort, fmtDateLong, act, tierTag, roleClassOf, rankLabelOfMmr, rankIconUrlForMmr } = road;
  const T = (de, en) => t(L(de, en));

  // where the reader is: kept while other pages are open
  let activeServer = "hub";
  let activeChannel = "g-tier-cups";
  let activeDm = "__friends__";
  let friendsTab = "all";
  let friendsQuery = "";
  let confirmRemoveFriend = null;
  let dmFreeTalkOpen = false;
  let activeFreeTalkTone = "checkin";
  let replyTarget = null; // { channel, from, text }
  let activeReplyTone = "agree";
  let selectedStackMember = null;
  let confirmKickStack = null;
  let phraseCycleIdx = {};
  let memberQuery = "";
  let groupLimits = {}; // per-group "Load +50 more" count
  let collapsedGroups = {};
  let composeByKey = {};
  let shutCats = {}; // closed channel categories
  let showMembers = true;
  let dock = { mic: true, sound: true };
  let newFrom = {}; // channel -> how many posts were new when it was opened
  let typing = null; // { channel, from, count, until }: the answer waits behind three dots for a moment
  let drawn = new Set(); // posts that were on screen before: only new ones slide in
  const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { officialOf, vanityOf } = ctx.roadHandles;
  const EMOJI = ["🔥", "💀", "👀", "🏆", "❤️"];
  let memberScrollTop = 0;
  let streamScrollTop = -1; // -1: where a channel opens, a talk at its newest message, a list at its top

  function nextFromPool(key, list) {
    if (!Array.isArray(list) || !list.length) return null;
    const idx = (phraseCycleIdx[key] || 0) % list.length;
    phraseCycleIdx[key] = idx + 1;
    return list[idx];
  }

  const composeKey = () => (activeServer === "dm" ? `dm:${activeDm || "none"}` : `${activeServer}:${activeChannel}`);

  function renderDiscord(v) {
    const sc = v.scene;
    if (sc.pro?.active && activeServer === "hub" && ["g-tier-cups", "d-tier-events", "lft"].includes(activeChannel)) activeChannel = "c-tier-events";
    const allMembers = sc.members || [];
    const srvIdList = sc.serverMemberIds?.[activeServer];
    const srvIdSet = Array.isArray(srvIdList) ? new Set(srvIdList) : null;
    const srvMembers = srvIdSet ? allMembers.filter((m) => srvIdSet.has(m.id)) : allMembers;
    const byName = new Map(allMembers.map((m) => [m.name.toLowerCase(), m]));
    const events = sc.events || [];
    const badges = computeBadges(sc);
    const bracketPings = sc.bracketPings || {};
    const joined = sc.servers || [];

    const dmKeys = [...new Set((sc.feed || []).filter((m) => m.channel?.startsWith("@")).map((m) => m.channel))];
    const unreadDmKeys = dmKeys.filter((k) => (badges.channels[k] || 0) > 0);

    const openChannel = (srv, ch) => {
      activeServer = srv;
      activeChannel = ch;
      if (srv === "dm") {
        if (!activeDm) activeDm = "__friends__";
      } else {
        dmFreeTalkOpen = false;
        confirmRemoveFriend = null;
      }
      streamScrollTop = -1;
      const chKey = srv === "hub" ? `hub:${ch}` : srv === "rlcs" ? `rlcs:${ch}` : srv === "dm" ? null : `t:${srv}:${ch}`;
      const hasSoft = Boolean(chKey && sc.softUnreadCh?.[chKey]);
      noteNew(chKey, badges.channels[chKey] || 0);
      if (chKey && ((badges.channels[chKey] || 0) > 0 || hasSoft)) {
        act("discord", { type: "markRead", key: chKey });
      } else {
        ctx.ui.refresh();
      }
    };

    /** the red line stands above what came since the channel was last read, until you leave it */
    const noteNew = (key, count) => {
      newFrom = {};
      if (!key) return;
      const feedKey = key.replace(/^hub:/, ""), last = sc.readTo?.[key];
      const list = (sc.feed || []).filter((m) => m.channel === feedKey);
      const at = last ? list.findIndex((m) => m.id === last) : -1;
      const n = at >= 0 ? at : count;
      if (n > 0 && n < list.length) newFrom[feedKey] = list[n - 1].id;
    };
    const inviteLink = (server, cls = "") => {
      const url = vanityOf(server);
      return h("button", { class: ["rtp-vanity", cls], title: T("Einladungslink kopieren", "Copy the invite link"), onclick: (e) => { e.stopPropagation(); try { navigator.clipboard?.writeText?.("https://" + url)?.catch?.(() => {}); } catch {} ctx.ui.toast(T(`${url} kopiert`, `Copied ${url}`)); } }, url);
    };

    const openFriends = () => {
      activeServer = "dm";
      activeDm = "__friends__";
      dmFreeTalkOpen = false;
      confirmRemoveFriend = null;
      streamScrollTop = -1;
      ctx.ui.refresh();
    };

    const openGroupChat = async () => {
      activeServer = "dm";
      activeDm = "__group__";
      dmFreeTalkOpen = false;
      confirmRemoveFriend = null;
      streamScrollTop = -1;
      if ((badges.channels["group:stack"] || 0) > 0) {
        await act("discord", { type: "markRead", key: "group:stack" });
      } else {
        ctx.ui.refresh();
      }
    };

    const openDm = async (name) => {
      // a friend from co-op: their messages are typed, on the page for the two of you
      if (road.friendOf(name)) return ctx.ui.select(road.TAB.duo);
      activeServer = "dm";
      activeDm = name;
      dmFreeTalkOpen = false;
      confirmRemoveFriend = null;
      streamScrollTop = -1;
      noteNew("@" + name, badges.channels["@" + name] || 0);
      await act("discord", { type: "markRead", key: "@" + name });
    };

    const blocked = (name) => {
      const until = sc.board?.cooldowns?.[String(name).toLowerCase()];
      return until && until > v.date ? until : null;
    };

    const inviteToRankedParty = async (names, mode) => {
      const list = Array.isArray(names) ? names.filter(Boolean) : [names].filter(Boolean);
      if (!list.length) return;
      const m = Number(mode) === 3 ? 3 : 2;
      const r = await act("discord", { type: "partyRanked", names: list, mode: m }, L(`${list.join(" und ")}: in deiner ${m}v${m}-Party.`, `${list.join(" and ")}: in your ${m}v${m} party.`));
      return r;
    };

    const handleRemoveFriend = async (name) => {
      if (confirmRemoveFriend !== name) {
        confirmRemoveFriend = name;
        ctx.ui.refresh();
        return;
      }
      confirmRemoveFriend = null;
      const r = await act("discord", { type: "removeFriend", name }, L(`${name} ist nicht mehr dein Freund.`, `${name} is no longer your friend.`));
      if (r && r.ok !== false) {
        activeServer = "dm";
        activeDm = name;
        ctx.ui.refresh();
      }
    };

    const openMemberPopout = (who) => road.player(typeof who === "string" ? byName.get(who.toLowerCase())?.name : who?.name);

    const softOn = (start) => Object.keys(sc.softUnreadCh || {}).some((k) => k.startsWith(start));
    /** a category of channels that opens and closes */
    const cat = (id, title, ...channels) => {
      const shut = Boolean(shutCats[id]);
      return [
        h("button", { class: ["rtp-cat btn", shut && "shut"], "aria-expanded": String(!shut), "data-focus-key": "rtp/cat/" + id, onclick: () => ((shutCats[id] = !shut), ctx.ui.refresh()) }, h("i", null, "▾"), title),
        shut ? channels.filter((c) => c && (c.classList.contains("on") || c.classList.contains("unread"))) : channels,
      ];
    };
    const srvHead = (title, count, server) => h("div", { class: "rtp-srv-h" }, h("div", { class: "rtp-srv-hn" }, h("span", { class: "rtp-srv-name" }, title), inviteLink(server)), h("span", { class: "rtp-srv-online" }, fmtNum(count)));
    const proMode = Boolean(sc.pro?.active);

    // ---- Column 1: Server Rail (Real BoostHub PNG + Real RLCS PNG + Crisp SVG DM Icon + Centered Red Badges!)
    const bhUrl = coreAsset("boosthub.png");

    const rail = h(
      "div",
      { class: "rtp-rail" },
      h(
        "button",
        {
          class: ["rtp-srv dm", activeServer === "dm" && "on"],
          title: T("Direktnachrichten", "Direct messages"),
          onclick: () => openChannel("dm", null),
        },
        svgSpan(ICO.dm, "rtp-srv-svg"),
        badges.dm > 0 ? h("span", { class: "rtp-badge" }, String(badges.dm)) : null
      ),
      unreadDmKeys.slice(0, 3).map((k) => {
        const nm = k.slice(1);
        const m = byName.get(nm.toLowerCase()) || { name: nm };
        return h(
          "button",
          { class: ["rtp-srv dm-av", activeServer === "dm" && activeDm === nm && "on"], title: T(`Neue Nachricht von ${nm}`, `New message from ${nm}`), onclick: () => openDm(nm) },
          avatarEl(m, 38),
          h("span", { class: "rtp-badge" }, String(badges.channels[k]))
        );
      }),
      h("div", { class: "rtp-rail-sep" }),
      // BoostHub RL server with REAL BoostHub launcher logo!
      h(
        "button",
        { class: ["rtp-srv img-srv", activeServer === "hub" && "on", softOn("hub:") && "unread"], title: `BoostHub RL · ${vanityOf("hub")}`, onclick: () => openChannel("hub", "g-tier-cups") },
        bhUrl ? h("img", { class: "rtp-srv-img", src: bhUrl, alt: "BoostHub" }) : h("span", { class: "rtp-srv-txt" }, "BH"),
        badges.hub > 0 ? h("span", { class: "rtp-badge" }, String(badges.hub)) : null
      ),
      // RLCS Official server with REAL RLCS logo!
      h(
        "button",
        {
          class: ["rtp-srv img-srv rlcs-srv", activeServer === "rlcs" && "on", softOn("rlcs:") && "unread", (bracketPings.rlcs?.count || 0) > 0 && "pinged"],
          title: `RLCS Official · ${vanityOf("rlcs")}`,
          onclick: () => openChannel("rlcs", (bracketPings.rlcs?.count || 0) > 0 ? "brackets" : "announcements"),
        },
        tournamentLogoEl({ kind: "rlcs" }, 38),
        badges.rlcs > 0 ? h("span", { class: "rtp-badge" }, (bracketPings.rlcs?.count || 0) > 0 ? `@${bracketPings.rlcs.count}` : String(badges.rlcs)) : null
      ),
      joined.length ? h("div", { class: "rtp-rail-sep" }) : null,
      // Dynamic Tournament Servers
      joined.map((srvName) => {
        const ev = events.find((e) => e.name === srvName);
        const ping = bracketPings[srvName]?.count || 0;
        const srvB = badges.servers[srvName] || 0;
        return h(
          "button",
          {
            class: ["rtp-srv", activeServer === srvName && "on", ping > 0 && "pinged", softOn(`t:${srvName}:`) && "unread"],
            title: `${srvName} · ${vanityOf(srvName)}`,
            onclick: () => openChannel(srvName, ping > 0 ? "brackets" : "announcements"),
          },
          h("span", { class: "rtp-srv-ic" }, tournamentLogoEl(ev?.logo || ctx.roadEmblems.specOf(srvName, "G"), 36)),
          srvB > 0 ? h("span", { class: "rtp-badge" }, ping > 0 ? `@${ping}` : String(srvB)) : null
        );
      })
    );

    // ---- Column 2: Channel Sidebar with Discord-Accurate Unread Rules
    const chBtn = (srv, id, label, opts = {}) => {
      const chKey = srv === "hub" ? `hub:${id}` : srv === "rlcs" ? `rlcs:${id}` : `t:${srv}:${id}`;
      const chUnread = badges.channels[chKey] || 0;
      const chSoft = Boolean(sc.softUnreadCh?.[chKey]);
      const hasPing = Boolean(opts.isPing && chUnread > 0);
      return h(
        "button",
        {
          class: ["rtp-ch", activeChannel === id && "on", opts.locked && "locked", (chUnread > 0 || chSoft) && "unread"],
          onclick: () => openChannel(srv, id),
        },
        opts.locked ? svgSpan(ICO.lock, "rtp-ch-hash") : h("span", { class: "rtp-ch-hash" }, "#"),
        h("span", { class: "rtp-ch-lbl" }, label),
        chUnread > 0
          ? h("span", { class: "rtp-ch-ping" }, hasPing ? `@${chUnread}` : String(chUnread))
          : chSoft
            ? h("span", { class: "rtp-ch-soft" })
            : opts.count > 0
              ? h("span", { class: "rtp-ch-cnt" }, String(opts.count))
              : null
      );
    };

    let sidebarBody;
    if (activeServer === "dm") {
      const frCount = (sc.friends || []).length;
      const hasStackChat = Boolean((sc.stack && sc.stack.length >= 1) || (sc.feed || []).some((m) => m.channel === "group:stack"));
      const grpUnread = badges.channels["group:stack"] || 0;
      const partySet = new Set(sc.rankedPartyNames || []);
      sidebarBody = [
        h("div", { class: "rtp-srv-h" }, h("span", null, T("Nachrichten", "Messages")), h("span", { class: "rtp-srv-online" }, frCount === 1 ? T("1 Freund", "1 friend") : T(`${frCount} Freunde`, `${frCount} friends`))),
        h(
          "div",
          { class: "rtp-ch-list" },
          h(
            "button",
            { class: ["rtp-dm-nav", activeDm === "__friends__" && "on"], onclick: openFriends },
            svgSpan(ICO.users, "rtp-dm-nav-ic"),
            h("span", { class: "rtp-dm-nm" }, T("Freunde", "Friends")),
            sc.groupProposal
              ? h("span", { class: "rtp-ch-ping" }, "1")
              : frCount > 0
                ? h("span", { class: "rtp-ch-cnt" }, String(frCount))
                : null
          ),
          hasStackChat
            ? [
                h("div", { class: "rtp-cat" }, T("Teamchat", "Team chat")),
                h(
                  "button",
                  { class: ["rtp-dm-row grp", activeDm === "__group__" && "on"], onclick: openGroupChat },
                  h("span", { class: "rtp-grp-av" }, svgSpan(ICO.chat)),
                  h("div", { class: "rtp-dm-col" }, h("span", { class: "rtp-dm-nm" }, sc.teamName || T("Dein Team", "Your team")), h("small", { class: "rtp-dm-sub" }, T(`${(sc.stack?.length || 0) + 1} Mitglieder · Teamchemie ${Math.round(sc.chem || 50)}`, `${(sc.stack?.length || 0) + 1} members · team chemistry ${Math.round(sc.chem || 50)}`))),
                  grpUnread > 0 ? h("span", { class: "rtp-ch-ping" }, String(grpUnread)) : null
                ),
              ]
            : null,
          h("div", { class: "rtp-cat" }, T("Direktnachrichten", "Direct messages")),
          dmKeys.length
            ? dmKeys.map((k) => {
                const nm = k.slice(1);
                const m = byName.get(nm.toLowerCase()) || { name: nm };
                const cnt = badges.channels[k] || 0;
                const isFr = (sc.friends || []).includes(nm);
                const inP = partySet.has(nm);
                return h(
                  "button",
                  { class: ["rtp-dm-row", activeDm === nm && "on"], onclick: () => openDm(nm) },
                  avatarEl(m, 26),
                  h(
                    "div",
                    { class: "rtp-dm-col" },
                    h("span", { class: "rtp-dm-nm" }, nm),
                    inP ? h("small", { class: "rtp-dm-sub party" }, T("In deiner Ranked-Party", "In your Ranked party")) : isFr ? h("small", { class: "rtp-dm-sub" }, m.rank2Short || T("Freund", "Friend")) : null
                  ),
                  cnt > 0 ? h("span", { class: "rtp-ch-ping" }, String(cnt)) : null
                );
              })
            : h("div", { class: "rtp-side-empty" }, T("Noch keine Nachrichten. Schreib in #lft oder klick auf einem Server einen Spieler an.", "No messages yet. Post in #lft or click a player on a server."))
        ),
      ];
    } else if (activeServer === "hub") {
      const hasStack = Boolean(sc.club || (sc.stack && sc.stack.length >= 2) || sc.officialTeam);
      const hasCRec = Boolean(sc.club || (sc.standing?.level || 1) >= 4 || (sc.bestTierIdx || 0) >= 1);
      const hasBRec = Boolean(sc.club || (sc.standing?.level || 1) >= 5 || (sc.bestTierIdx || 0) >= 2);
      sidebarBody = [
        srvHead("BoostHub RL", allMembers.length, "hub"),
        h(
          "div",
          { class: "rtp-ch-list" },
          cat("hub-cups", "TOURNAMENTS",
          proMode ? null : chBtn("hub", "g-tier-cups", "community-tournaments", { count: events.filter((e) => e.tier === "G").length }),
          proMode ? null : chBtn("hub", "d-tier-events", "d-tier-events", { locked: !hasStack, count: events.filter((e) => e.tier === "D").length }),
          chBtn("hub", "c-tier-events", "c-tier-events", { locked: !hasCRec, count: events.filter((e) => e.tier === "C").length }),
          chBtn("hub", "b-tier-events", "b-tier-events", { locked: !hasBRec, count: events.filter((e) => e.tier === "B" && !e.ewc).length }),
          chBtn("hub", "ewc-news", "ewc-news", { count: events.filter((e) => e.ewc).length })),
          cat("hub-talk", "COMMUNITY",
          chBtn("hub", "news", "news"),
          chBtn("hub", "general", "general"),
          proMode ? null : chBtn("hub", "lft", "lft"),
          chBtn("hub", "scrims", "scrims", { locked: !sc.club && (sc.stack?.length || 0) < 2 }))
        ),
      ];
    } else if (activeServer === "rlcs") {
      sidebarBody = [
        srvHead("RLCS Official", srvMembers.length, "rlcs"),
        h(
          "div",
          { class: "rtp-ch-list" },
          cat("rlcs-cups", "RLCS CIRCUIT",
          chBtn("rlcs", "announcements", "announcements"),
          chBtn("rlcs", "registration", "registration"),
          chBtn("rlcs", "brackets", "brackets", { isPing: (bracketPings.rlcs?.count || 0) > 0 })),
          cat("rlcs-talk", "LOUNGE", chBtn("rlcs", "general", "general"))
        ),
      ];
    } else {
      sidebarBody = [
        srvHead(activeServer, srvMembers.length, activeServer),
        h(
          "div",
          { class: "rtp-ch-list" },
          cat("t-cup", "TOURNAMENT",
          chBtn(activeServer, "announcements", "announcements"),
          chBtn(activeServer, "registration", "registration"),
          chBtn(activeServer, "brackets", "brackets", { isPing: (bracketPings[activeServer]?.count || 0) > 0 })),
          cat("t-talk", "CHAT", chBtn(activeServer, "general", "general"))
        ),
      ];
    }

    const userFooter = h(
      "div",
      { class: "rtp-me-bar" },
      avatarEl({ name: sc.name, status: "Online" }, 30, true),
      h("div", { class: "rtp-me-txt" }, h("b", null, sc.name), h("small", null, sc.club ? sc.club : sc.rankInfo ? `${sc.rankInfo.short} · ${fmtNum(sc.mmr)}` : "Free Agent")),
      h("div", { class: "rtp-dock" },
        [["mic", MIC, T("Mikrofon", "Microphone")], ["sound", EAR, T("Ton", "Sound")]].map(([id, svg, tip]) => h("button", { class: ["rtp-dk", !dock[id] && "off"], title: tip, "aria-pressed": String(!dock[id]), "data-focus-key": "rtp/dock/" + id, onclick: (e) => { dock[id] = !dock[id]; e.currentTarget.classList.toggle("off", !dock[id]); } }, svgSpan(svg))),
        h("button", { class: "rtp-dk", title: T("Spieler ansehen", "Open your profile"), "data-focus-key": "rtp/dock/me", onclick: () => road.player(sc.name) }, svgSpan(GEAR)))
    );
    const sidebar = h("div", { class: "rtp-side" }, ...sidebarBody, userFooter);

    // ---- Column 3: Main Chat / Rich Announcements / Brackets / Friends Hub / Group Chat Pane
    const isFriendsView = activeServer === "dm" && activeDm === "__friends__";
    const isGroupView = activeServer === "dm" && activeDm === "__group__";
    const isDirectDm = activeServer === "dm" && Boolean(activeDm) && !isFriendsView && !isGroupView;
    const mainHeaderTitle = isFriendsView
      ? T("Freunde", "Friends")
      : isGroupView
        ? `${sc.teamName || T("Dein Team", "Your team")} · ${T("Teamchat", "team chat")}`
        : isDirectDm
          ? `@ ${activeDm}`
          : activeServer === "dm"
            ? T("Direktnachrichten", "Direct messages")
            : `# ${activeChannel === "g-tier-cups" ? "community-tournaments" : activeChannel}`;
    const main = h("div", { class: "rtp-chat" });
    const headRight = isFriendsView
      ? h(
          "div",
          { class: "rtp-fr-tabs" },
          [
            ["all", T(`Alle (${(sc.friends || []).length})`, `All (${(sc.friends || []).length})`)],
            ["online", "Online"],
            ["stack", T(`Im Team (${(sc.stack || []).length})`, `In the team (${(sc.stack || []).length})`)],
          ].map(([id, lbl]) =>
            h(
              "button",
              {
                class: ["rtp-fr-tab", friendsTab === id && "on"],
                onclick: () => ((friendsTab = id), ctx.ui.refresh()),
              },
              lbl
            )
          )
        )
      : isGroupView
        ? h("span", { class: "rtp-chat-date" }, T(`${(sc.stack?.length || 0) + 1} Mitglieder · Teamchemie ${Math.round(sc.chem || 50)} von 100`, `${(sc.stack?.length || 0) + 1} members · team chemistry ${Math.round(sc.chem || 50)} of 100`))
        : h("span", { class: "rtp-chat-date" }, fmtDateLong(v.date));
    const topic = activeServer === "dm" ? null : TOPIC[activeChannel];
    main.append(
      h("div", { class: "rtp-chat-h" }, h("b", null, mainHeaderTitle), topic ? h("span", { class: "rtp-topic", title: t(topic) }, t(topic)) : null, headRight,
        activeServer !== "dm" ? h("button", { class: ["rtp-dk", showMembers && "on"], title: T("Mitglieder zeigen", "Show members"), "aria-pressed": String(showMembers), "data-focus-key": "rtp/members", onclick: () => ((showMembers = !showMembers), ctx.ui.refresh()) }, svgSpan(ICO.users)) : null)
    );

    const stream = h("div", {
      class: "rtp-stream",
      onscroll: (e) => {
        streamScrollTop = e.target.scrollTop;
      },
    });

    // Rich Discord Markdown Tournament Announcement Card
    const renderRichAnnouncement = (ev, showInvite = true) => {
      const isJoined = joined.includes(ev.name);
      const locked = ev.access && !ev.access.allowed;
      const memberEst = { G: 420, D: 1850, C: 4600, B: 11400, A: 48000, S: 92000 }[ev.tier] || 500;
      const onlineEst = Math.round(memberEst * 0.34);
      const ann = ev.announcement || {
        accent: "#f2cf83",
        badge: `${ev.tier}-TIER EVENT`,
        h1: ev.title,
        h2: `${ev.mode}v${ev.mode} · Bo${ev.bestOf} · $${fmtNum(ev.prize)}`,
        lead: `Starts ${fmtDateShort(ev.start)} · Stages: ${(ev.stages || []).join(" → ")}`,
        bullets: [],
        footer: "",
      };

      return h(
        "div",
        { class: "rtp-msg" },
        avatarEl(ev.ewc ? { name: "EWC Official" } : ev.official ? { name: "RLCS Admin" } : { name: "Bracket Bot", logo: ev.logo }, 34),
        h(
          "div",
          { class: "rtp-msg-b" },
          h(
            "div",
            { class: "rtp-msg-h" },
            h("b", { class: ev.official ? "pro" : "gold" }, ev.ewc ? "EWC Official" : ev.official ? "RLCS Administration" : ev.name),
            appTag(),
            h("span", { class: "rtp-msg-dt" }, fmtDateShort(ev.announceDate || v.date))
          ),
          h(
            "div",
            { class: "rtp-ann-rich", style: { "--ann-accent": ann.accent || "#f2cf83" } },
            h("div", { class: "rtp-ann-top" }, tierTag(ev.tier), h("span", { class: "rtp-ann-badge" }, ann.badge), h("span", { class: "rtp-date-pill" }, T(`Beginn ${fmtDateShort(ev.start)}`, `Starts ${fmtDateShort(ev.start)}`))),
            h("div", { class: "rtp-ann-h1" }, ann.h1),
            h("div", { class: "rtp-ann-h2" }, ann.h2),
            h("p", { class: "rtp-ann-lead" }, renderRichText(ann.lead, sc.name)),
            ann.bullets && ann.bullets.length
              ? h("ul", { class: "rtp-ann-ul" }, ann.bullets.map((b) => h("li", null, renderRichText(b, sc.name))))
              : null,
            ann.footer ? h("div", { class: "rtp-ann-foot" }, renderRichText(ann.footer, sc.name)) : null,
            !showInvite
              ? h("button", { class: "rtp-link-ch", onclick: () => openChannel(activeServer, "registration") }, T("Zu #registration", "Go to #registration"))
              : null
          ),
          showInvite
            ? h(
                "div",
                { class: ["rtp-inv-card", locked && "locked"] },
                h("div", { class: "rtp-inv-ban", style: { background: `linear-gradient(135deg, ${ev.logo?.primary || "#2b3b5e"}, #111520)` } }),
                h(
                  "div",
                  { class: "rtp-inv-body" },
                  h("div", { class: "rtp-inv-logo" }, tournamentLogoEl(ev.logo, 42)),
                  h(
                    "div",
                    { class: "rtp-inv-info" },
                    h("b", null, ev.name),
                    inviteLink(ev.official ? "rlcs" : ev.name),
                    h("small", null, T(`${fmtNum(onlineEst)} online · ${fmtNum(memberEst)} Mitglieder`, `${fmtNum(onlineEst)} online · ${fmtNum(memberEst)} members`)),
                    locked ? h("div", { class: "rtp-inv-lock" }, svgSpan(ICO.lock, "rtp-inline-ico"), " ", X(ev.access.reason)) : null
                  ),
                  locked
                    ? h("button", { class: "rtp-btn-locked", disabled: true }, T("Noch gesperrt", "Still locked"))
                    : h(
                        "button",
                        {
                          class: ["rtp-inv-btn", isJoined && "joined"],
                          onclick: async () => {
                            if (!isJoined) {
                              const r = await act("discord", { type: "joinServer", name: ev.name, eventId: ev.id });
                              if (!r || r.ok === false) return;
                            }
                            openChannel(ev.name, "announcements");
                          },
                        },
                        isJoined ? T("Zum Server", "Go to the server") : T("Beitreten", "Join")
                      )
                )
              )
            : null,
          reactions("ev:" + ev.id, sc.reacts?.["ev:" + ev.id], hype(ev))
        )
      );
    };
    /** the people's reactions to a cup are worked out from the cup, not stored */
    const hype = (ev) => {
      const x = road.hashStr("hype:" + ev.id), size = { G: 9, D: 22, C: 45, B: 90, A: 260, S: 420 }[ev.tier] || 12;
      return { "🔥": 1 + (x % size), "👀": (x >>> 8) % Math.max(2, size >> 1), ...("BAS".includes(ev.tier) ? { "🏆": 1 + ((x >>> 16) % (size >> 1)) } : {}) };
    };
    /** the pills under a post; a click adds or takes back your own */
    const reactions = (id, mine = [], base = {}) => {
      const own = new Set(mine || []), list = EMOJI.filter((e) => (base[e] || 0) + Number(own.has(e)) > 0);
      if (!list.length) return null;
      return h("div", { class: "rtp-reacts" }, list.map((e) => h("button", { class: ["rtp-react", own.has(e) && "mine"], "aria-pressed": String(own.has(e)), "data-focus-key": `rtp/react/${id}/${e}`, onclick: () => act("discord", { type: "react", id, emoji: e }) }, h("span", null, e), h("b", null, String((base[e] || 0) + Number(own.has(e)))))));
    };
    const appTag = () => h("span", { class: "rtp-bot-tag", title: T("Offizielles Konto", "Official account") }, "✓ APP");

    const currentChannelKey = isGroupView
      ? "group:stack"
      : isDirectDm
        ? "@" + activeDm
        : activeServer === "hub"
          ? activeChannel
          : activeServer === "rlcs"
            ? "rlcs:general"
            : `t:${activeServer}:general`;

    const renderFeedList = (items, emptyText) => {
      if (!items.length) {
        stream.append(h("div", { class: "rtp-empty" }, emptyText));
        return;
      }
      let lastDate = null;
      // the answer that just came waits a moment behind three dots
      const wait = typing && typing.channel === currentChannelKey && Date.now() < typing.until ? typing : null;
      const shownItems = wait ? items.filter((m, i) => !(i < wait.count && m.from === wait.from)) : items;
      const fresh = newFrom[currentChannelKey] || null;
      for (const m of [...shownItems].reverse()) {
        const dt = m.date && m.date <= v.date ? m.date : v.date;
        if (dt !== lastDate) {
          lastDate = dt;
          stream.append(h("div", { class: "rtp-date-div" }, h("span", null, fmtDateLong(dt))));
        }
        if (m.id === fresh) stream.append(h("div", { class: "rtp-new" }, h("span", null, T("NEU", "NEW"))));
        if (m.system) {
          stream.append(h("div", { class: "rtp-sys" }, "→ ", m.text));
          continue;
        }
        const author = byName.get(String(m.from || "").toLowerCase());
        const isMe = m.from === sc.name;
        const official = officialOf(m.from);
        const isBot = Boolean(official);
        const clickable = Boolean(author && !isBot && !isMe);
        const canReplyToMsg = !isMe && !isBot && !m.system;
        const slide = drawn.size > 0 && !drawn.has(m.id) && !calm();
        const base = isMe ? {} : official || m.channel === "news" ? { "🔥": 2 + (road.hashStr(m.id + "f") % 24), "👀": road.hashStr(m.id + "e") % 11 } : m.channel?.endsWith("general") && road.hashStr(m.id) % 6 === 0 ? { [EMOJI[road.hashStr(m.id + "x") % 3]]: 1 + (road.hashStr(m.id + "n") % 6) } : {};
        const av = avatarEl(author || { name: m.from, logo: m.eventId ? events.find((e) => e.id === m.eventId)?.logo : null }, 34, isMe);
        if (clickable) {
          av.classList.add("clickable");
          av.onclick = (e) => (e.stopPropagation(), openMemberPopout(author));
        }
        const chooseCand = m.choose2v2Candidate && (sc.stack || []).includes(m.choose2v2Candidate) ? m.choose2v2Candidate : null;
        const isChosenPartner = chooseCand && sc.cup2v2Partner === chooseCand;

        stream.append(
          h(
            "div",
            { class: ["rtp-msg", m.pingUser && "pinged", m.replyTo && "has-reply", slide && "slide"] },
            av,
            h("div", { class: "rtp-hover" },
              EMOJI.map((e) => h("button", { title: T("Reagieren", "React"), tabindex: "-1", onclick: () => act("discord", { type: "react", id: m.id, emoji: e }) }, e)),
              clickable ? h("button", { title: T("Spieler ansehen", "View the profile"), tabindex: "-1", onclick: (e) => (e.stopPropagation(), openMemberPopout(author)) }, svgSpan(ICO.users)) : null),
            h(
              "div",
              { class: "rtp-msg-b" },
              m.replyTo
                ? h(
                    "div",
                    { class: "rtp-reply-ref" },
                    svgSpan(ICO.reply, "rtp-reply-ref-ic"),
                    h("b", null, `@${m.replyTo.from}`),
                    h("span", null, m.replyTo.text)
                  )
                : null,
              h(
                "div",
                { class: "rtp-msg-h" },
                h(
                  "b",
                  {
                    class: [isMe ? "gold" : author ? roleClassOf(author) : "", clickable && "clickable"],
                    onclick: clickable ? (e) => (e.stopPropagation(), openMemberPopout(author)) : null,
                  },
                  m.from
                ),
                author?.clubTag ? h("span", { class: "rtp-ctag org" }, author.clubTag) : author?.stackTag ? h("span", { class: "rtp-ctag" }, author.stackTag) : null,
                isBot ? appTag() : null,
                m.risky ? h("span", { class: "rtp-risky-tag" }, T("Gewagt", "Risky")) : null,
                m.stance && Number.isFinite(Number(m.chemDelta))
                  ? h("span", { class: ["rtp-chem-pill", m.chemDelta >= 0 ? "pos" : "neg"] }, `${road.signed(m.chemDelta)} ${T("Chemie", "chemistry")}`)
                  : null,
                h("span", { class: "rtp-msg-dt" }, fmtDateShort(dt)),
                canReplyToMsg
                  ? h(
                      "button",
                      {
                        class: "rtp-msg-reply",
                        title: T(`@${m.from} antworten`, `Reply to @${m.from}`),
                        onclick: (e) => {
                          e.stopPropagation();
                          const txtStr = String(m.text || "");
                          const isCongrats = Boolean(
                            m.congrats ||
                            /\b(congrats|deserved win|ran the whole|took .* clean|won .* gg|clean series in the final|world champ|major champ|regional champ|lan champ|trophy|ggs @|wp @)\b/i.test(txtStr)
                          );
                          replyTarget = { channel: currentChannelKey, from: m.from, text: txtStr.slice(0, 120), congrats: isCongrats };
                          if (isCongrats && !String(activeReplyTone || "").startsWith("congrats_")) activeReplyTone = "congrats_respect";
                          else if (!isCongrats && String(activeReplyTone || "").startsWith("congrats_")) activeReplyTone = "agree";
                          ctx.ui.refresh();
                        },
                      },
                      svgSpan(ICO.reply),
                      T(" Antworten", " Reply")
                    )
                  : null
              ),
              h("div", { class: "rtp-msg-txt" }, renderRichText(m.text, sc.name, openMemberPopout)),
              reactions(m.id, m.mine, base),
              m.channel === "lft" && clickable
                ? h("div", { class: "rtp-lft-acts" },
                    h("button", { class: "rtp-mini-btn gold", "data-focus-key": "rtp/lft/dm/" + m.id, onclick: () => (sc.club ? openDm(author.name) : road.recruit(author.name)) }, sc.club ? T("Schreiben", "DM") : T("Anschreiben", "DM")),
                    h("button", { class: "rtp-mini-btn", "data-focus-key": "rtp/lft/who/" + m.id, onclick: () => openMemberPopout(author) }, T("Profil", "View profile")))
                : null,
              chooseCand
                ? h(
                    "div",
                    { class: "rtp-choose-row" },
                    h(
                      "button",
                      {
                        class: ["rlc-btn small", isChosenPartner ? "" : "gold"],
                        disabled: Boolean(isChosenPartner),
                        onclick: () => act("discord", { type: "choose2v2Partner", name: chooseCand }, L(`${chooseCand} spielt die 2v2-Cups mit dir.`, `${chooseCand} plays the 2v2 cups with you.`)),
                      },
                      isChosenPartner ? T("Dein Partner für 2v2-Cups", "Your partner for 2v2 cups") : T(`${chooseCand} für 2v2 nehmen`, `Take ${chooseCand} for 2v2`)
                    )
                  )
                : null,
              (() => {
                if (!isDirectDm || isMe) return null;
                const isLftInv = Boolean(
                  m.lftInvite ||
                  m.invitingToTeam ||
                  /\b(down to q 2s|down to q some ranked|down to run a few games|wanna party up|wanna form a stack|need a 3rd)\b/i.test(String(m.text || ""))
                );
                if (!isLftInv) return null;
                // Only show inline accept/decline on the latest unanswered invite in this DM thread
                const mIdx = shownItems.indexOf(m);
                const answeredLater = shownItems.slice(0, mIdx).some((x) => x && x.from === sc.name);
                const inParty = (sc.rankedPartyNames || []).includes(m.from);
                const inStack = (sc.stack || []).includes(m.from);
                if (answeredLater && !inParty) return null;
                const canRecruit = !sc.club && !inStack && (sc.stack?.length || 0) < 2;
                return h(
                  "div",
                  { class: "rtp-choose-row", style: { display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "6px" } },
                  h(
                    "button",
                    {
                      class: ["rlc-btn small", inParty ? "" : "gold"],
                      disabled: inParty,
                      onclick: async () => {
                        await act("discord", { type: "dm", to: m.from, action: "q2s", text: "yeah down! sent u the 2s party inv" });
                        await inviteToRankedParty([m.from], 2);
                      },
                    },
                    inParty ? T("In deiner 2v2-Party", "In your 2v2 party") : T("Annehmen · 2v2 Ranked", "Accept · Queue 2v2")
                  ),
                  canRecruit
                    ? h(
                        "button",
                        {
                          class: "rlc-btn small",
                          onclick: () => act("discord", { type: "dm", to: m.from, action: "recruit", text: "yeah down! wanna team up for cups too?" }),
                        },
                        T("Ins Team einladen", "Invite to Team")
                      )
                    : null,
                  !inParty && !answeredLater
                    ? h(
                        "button",
                        {
                          class: "rlc-btn small",
                          onclick: () => act("discord", { type: "dm", to: m.from, action: "decline", text: "appreciate the dm bro, gonna pass for now — gl!" }),
                        },
                        T("Ablehnen", "Decline")
                      )
                    : null
                );
              })()
            )
          )
        );
      }
      drawn = new Set([...drawn, ...shownItems.map((m) => m.id)].slice(-900));
      if (wait) stream.append(h("div", { class: "rtp-typing" }, h("span", { class: "rtp-dots" }, h("i"), h("i"), h("i")), h("b", null, wait.from), T(" schreibt …", " is typing …")));
    };

    // Route active channel view
    if (activeServer === "dm") {
      if (isFriendsView || !activeDm) {
        const frWrap = h("div", { class: "rtp-friends-wrap" });
        const partySet = new Set(sc.rankedPartyNames || []);
        const allFriends = (sc.friends || []).map((nm) => {
          const m = byName.get(nm.toLowerCase()) || (sc.contacts || []).find((c) => c.name === nm) || { name: nm, mmr: sc.mmr || 1450, mmr2: sc.mmr2 || sc.mmr || 1450 };
          const meta = (sc.friendMeta && sc.friendMeta[nm]) || { chem: 55, talks: 0 };
          return { name: nm, m, meta, inStack: (sc.stack || []).includes(nm), inParty: partySet.has(nm) };
        });

        // 3-Man Stack Proposal Banner (after 6Mans / Ranked 3v3 win!)
        if (sc.groupProposal && Array.isArray(sc.groupProposal.mates) && sc.groupProposal.mates.length) {
          const pMates = sc.groupProposal.mates;
          frWrap.append(
            h(
              "div",
              { class: "rtp-choice gold-box" },
              h("b", null, T(`${pMates.join(" und ")} wollen ein Team mit dir`, `${pMates.join(" and ")} want a team with you`)),
              h("small", null, T("Nach eurem gemeinsamen Sieg schlagen sie ein festes Trio vor. Damit stehen euch Cups der Stufe D und die RLCS Opens offen.", "After your win together they suggest a fixed trio. It opens D-Tier cups and the RLCS Opens to you.")),
              h(
                "div",
                { class: "rtp-choice-row" },
                h(
                  "button",
                  {
                    class: "rlc-btn small gold",
                    onclick: async () => {
                      const r = await act("discord", { type: "resolveGroupProposal", choice: "accept" }, L("Ihr seid jetzt ein Team.", "You are a team now."));
                      if (r && r.ok !== false) openGroupChat();
                    },
                  },
                  T("Annehmen", "Accept")
                ),
                h("button", { class: "rlc-btn small", onclick: () => act("discord", { type: "resolveGroupProposal", choice: "decline" }) }, T("Ablehnen", "Decline"))
              )
            )
          );
        }

        // In-place search box for Friends Hub
        const frListBox = h("div", { class: "rtp-fr-list" });
        const fillFriendsList = () => {
          frListBox.innerHTML = "";
          const q = friendsQuery.trim().toLowerCase();
          const list = allFriends.filter((f) => {
            if (friendsTab === "stack" && !f.inStack) return false;
            if (friendsTab === "online" && String(f.m.status || "Online") === "Offline") return false;
            if (q && !f.name.toLowerCase().includes(q)) return false;
            return true;
          });
          if (!list.length) {
            frListBox.append(
              h(
                "div",
                { class: "rtp-empty-dm" },
                h("b", null, allFriends.length ? T("Kein Treffer", "No match") : T("Noch keine Freunde", "No friends yet")),
                h("p", null, allFriends.length ? T("Lösch die Suche oder wechsle die Ansicht.", "Clear the search or switch the view.") : T("Klick auf einem Server einen Spieler an und füge ihn hinzu. Freunde kannst du in die Ranked-Party holen.", "Click a player on a server and add them. Friends can join your Ranked party."))
              )
            );
            return;
          }
          for (const f of list) {
            const isConfirm = confirmRemoveFriend === f.name;
            const chem = Math.max(0, Math.min(100, Number(f.meta.chem) || 55));
            frListBox.append(
              h(
                "div",
                { class: ["rtp-fr-row", f.inParty && "in-party"] },
                avatarEl(f.m, 38),
                h(
                  "div",
                  { class: "rtp-fr-info" },
                  h(
                    "div",
                    { class: "rtp-fr-top" },
                    h("b", { class: roleClassOf(f.m) }, f.name),
                    f.inParty ? h("span", { class: "rtp-fr-badge party" }, T("In der Party", "In the party")) : null,
                    f.inStack ? h("span", { class: "rtp-fr-badge stack" }, T("In deinem Team", "In your team")) : null,
                    f.m.sixRank ? h("span", { class: "rtp-fr-badge" }, `6Mans ${f.m.sixRank}`) : null
                  ),
                  h("small", { class: "rtp-fr-sub num" }, `2v2: ${f.m.rank2Short || rankLabelOfMmr(f.m.mmr2 || f.m.mmr)} (${fmtNum(f.m.mmr2 || f.m.mmr)}) · 3v3: ${f.m.rank3Short || rankLabelOfMmr(f.m.mmr3 || f.m.mmr)} (${fmtNum(f.m.mmr3 || f.m.mmr)})`),
                  h("div", { class: "rtp-chem-wrap" }, h("span", null, T(`Verständnis ${chem} von 100`, `Chemistry ${chem} of 100`)), h("div", { class: "rtp-chem-bar" }, h("i", { style: { width: `${chem}%` } })))
                ),
                h(
                  "div",
                  { class: "rtp-fr-acts" },
                  h("button", { class: "rlc-btn small gold", onclick: () => openDm(f.name) }, T("Schreiben", "Message")),
                  h(
                    "button",
                    {
                      class: "rlc-btn small",
                      disabled: f.inParty,
                                            onclick: () => inviteToRankedParty([f.name], 2),
                    },
                    f.inParty ? T("In der Party", "In the party") : T("In die Party", "To the party")
                  ),
                  !f.m.club && !f.inStack && !sc.club && (sc.stack?.length || 0) < 2
                    ? h("button", { class: "rlc-btn small", disabled: Boolean(blocked(f.name)), title: blocked(f.name) ? T(`Ab ${road.fmtDay(blocked(f.name))} wieder`, `Again on ${road.fmtDay(blocked(f.name))}`) : "", onclick: () => road.recruit(f.name) }, T("Ins Team", "To the team"))
                    : null,
                  h(
                    "button",
                    {
                      class: ["rtp-danger-btn", isConfirm && "armed"],
                      title: T("Freund entfernen", "Remove friend"),
                      onclick: () => handleRemoveFriend(f.name),
                    },
                    svgSpan(ICO.userMinus),
                    isConfirm ? T(" Wirklich?", " Really?") : ""
                  )
                )
              )
            );
          }
        };
        frWrap.append(
          h("input", {
            class: "rtp-m-search rtp-fr-search",
            value: friendsQuery,
            placeholder: T(`${allFriends.length} Freunde durchsuchen`, `Search ${allFriends.length} friends`),
            oninput: (e) => {
              friendsQuery = e.target.value;
              fillFriendsList();
            },
          }),
          frListBox
        );
        fillFriendsList();
        stream.append(frWrap);
      } else if (isGroupView) {
        const gMsgs = (sc.feed || []).filter((m) => m.channel === "group:stack");
        renderFeedList(gMsgs, T("Hier schreibt ihr als Team. Unten kannst du jemanden für Ranked oder 6Mans anschreiben.", "This is your team chat. Below you can ask somebody for Ranked or 6Mans."));
      } else {
        const msgs = (sc.feed || []).filter((m) => m.channel === "@" + activeDm);
        renderFeedList(msgs, T(`Noch keine Nachrichten mit ${activeDm}. Unten findest du einen Anfang.`, `No messages with ${activeDm} yet. Below is a way to start.`));
        if (sc.board?.tryout?.name === activeDm) stream.append(road.tryoutCard(sc.board.tryout, "dm"));
        if (sc.groupProposal && sc.groupProposal.mates?.[0] === activeDm) {
          stream.append(
            h(
              "div",
              { class: "rtp-choice gold-box" },
              h("b", null, T(`${sc.groupProposal.mates.join(" und ")} wollen ein Team mit dir`, `${sc.groupProposal.mates.join(" and ")} want a team with you`)),
              h("small", null, T("Zu dritt stehen euch Cups der Stufe D und die RLCS Opens offen.", "As three you can enter D-Tier cups and the RLCS Opens.")),
              h(
                "div",
                { class: "rtp-choice-row" },
                h(
                  "button",
                  {
                    class: "rlc-btn small gold",
                    onclick: async () => {
                      const r = await act("discord", { type: "resolveGroupProposal", choice: "accept" }, L("Ihr seid jetzt ein Team.", "You are a team now."));
                      if (r && r.ok !== false) openGroupChat();
                    },
                  },
                  T("Annehmen", "Accept")
                ),
                h("button", { class: "rlc-btn small", onclick: () => act("discord", { type: "resolveGroupProposal", choice: "decline" }) }, T("Ablehnen", "Decline"))
              )
            )
          );
        }
        if (sc.dilemma && sc.dilemma.mate === activeDm) {
          stream.append(
            h(
              "div",
              { class: "rtp-choice" },
              h("b", null, T(`${sc.dilemma.mate} kommt nicht mehr mit`, `${sc.dilemma.mate} cannot keep up`)),
              h("small", null, T(`${fmtNum(sc.dilemma.mateMmr)} gegen deine ${fmtNum(sc.mmr)} MMR. Wie soll es weitergehen?`, `${fmtNum(sc.dilemma.mateMmr)} against your ${fmtNum(sc.mmr)} MMR. How should it go on?`)),
              h(
                "div",
                { class: "rtp-choice-row" },
                h("button", { class: "rlc-btn small gold", onclick: () => act("discord", { type: "resolveOutgrow", choice: "peaceful" }) }, T("In Freundschaft trennen", "Part as friends")),
                h("button", { class: "rlc-btn small", onclick: () => act("discord", { type: "resolveOutgrow", choice: "keep" }) }, T("Zusammenbleiben", "Stay together")),
                h("button", { class: "rlc-btn small", onclick: () => act("discord", { type: "resolveOutgrow", choice: "defer" }) }, T("Nach dem nächsten Cup entscheiden", "Decide after the next cup"))
              )
            )
          );
        }
        if (sc.poach && sc.poach.mate === activeDm) {
          stream.append(
            h(
              "div",
              { class: "rtp-choice" },
              h("b", null, T(`${sc.poach.suitor} will ${sc.poach.mate}`, `${sc.poach.suitor} want ${sc.poach.mate}`)),
              h(
                "div",
                { class: "rtp-choice-row" },
                h("button", { class: "rlc-btn small gold", onclick: () => act("discord", { type: "resolvePoach", choice: "keep" }) }, T("Zum Bleiben überreden", "Talk them into staying")),
                h("button", { class: "rlc-btn small", onclick: () => act("discord", { type: "resolvePoach", choice: "letGo" }) }, T("Ziehen lassen", "Let them go"))
              )
            )
          );
        }
      }
    } else if (activeServer === "hub" && ["g-tier-cups", "d-tier-events", "c-tier-events", "b-tier-events", "ewc-news"].includes(activeChannel)) {
      const filtered =
        activeChannel === "g-tier-cups"
          ? events.filter((e) => e.tier === "G")
          : activeChannel === "d-tier-events"
            ? events.filter((e) => e.tier === "D")
            : activeChannel === "c-tier-events"
              ? events.filter((e) => e.tier === "C")
              : activeChannel === "b-tier-events"
                ? events.filter((e) => e.tier === "B" && !e.ewc)
                : events.filter((e) => e.ewc);
      if (!filtered.length) stream.append(h("div", { class: "rtp-empty" }, T("In dieser Stufe ist gerade kein Cup ausgeschrieben.", "No cup of this tier is announced right now.")));
      else filtered.forEach((ev) => stream.append(renderRichAnnouncement(ev, true)));
    } else if (activeServer === "hub" && ["news", "general", "lft", "scrims"].includes(activeChannel)) {
      const items = (sc.feed || []).filter((m) => m.channel === activeChannel);
      renderFeedList(
        items,
        activeChannel === "lft"
          ? T("Such hier Mitspieler. Wer in deiner Nähe spielt, schreibt dir.", "Look for teammates here. Players near your rating will write to you.")
          : activeChannel === "scrims"
            ? T("Scrims gibt es für Teams zu dritt.", "Scrims are for teams of three.")
            : T("Noch nichts los. Schreib etwas.", "Nothing here yet. Write something.")
      );
    } else if (activeServer === "rlcs") {
      const rlcsEvents = events.filter((e) => e.official && !e.ewc);
      if (activeChannel === "announcements") {
        const annItems = (sc.feed || []).filter((m) => m.channel === "rlcs:announcements");
        if (!rlcsEvents.length && !annItems.length) stream.append(h("div", { class: "rtp-empty" }, T("Der nächste RLCS-Termin wird drei bis vier Wochen vorher angekündigt.", "The next RLCS event is announced three to four weeks ahead.")));
        rlcsEvents.forEach((ev) => stream.append(renderRichAnnouncement(ev, false)));
        if (annItems.length) renderFeedList(annItems, null);
      } else if (activeChannel === "registration") {
        rlcsEvents.forEach((ev) => stream.append(renderRegistrationCard(sc, ev)));
      } else if (activeChannel === "brackets") {
        renderBracketStream(stream, sc, rlcsEvents, "rlcs:brackets", v.date, openMemberPopout);
      } else {
        // Strictly isolated RLCS Official #general
        const items = (sc.feed || []).filter((m) => m.channel === "rlcs:general");
        renderFeedList(items, T("Gerade ist es still hier.", "It is quiet here right now."));
      }
    } else {
      const srvEvents = events.filter((e) => e.name === activeServer);
      if (activeChannel === "announcements") {
        const annItems = (sc.feed || []).filter((m) => m.channel === `t:${activeServer}:announcements`);
        srvEvents.forEach((ev) => stream.append(renderRichAnnouncement(ev, false)));
        if (annItems.length) renderFeedList(annItems, null);
      } else if (activeChannel === "registration") {
        srvEvents.forEach((ev) => stream.append(renderRegistrationCard(sc, ev)));
      } else if (activeChannel === "brackets") {
        renderBracketStream(stream, sc, srvEvents, `t:${activeServer}:brackets`, v.date, openMemberPopout);
      } else if (activeChannel === "general") {
        const items = (sc.feed || []).filter((m) => m.channel === `t:${activeServer}:general`);
        renderFeedList(items, T("Noch hat niemand geschrieben.", "Nobody has written yet."));
      }
    }

    main.append(stream);
    const talk = isDirectDm || isGroupView || ["news", "general", "lft", "scrims"].includes(activeChannel);
    setTimeout(() => {
      if (!stream.isConnected) return;
      const line = streamScrollTop < 0 && talk ? stream.querySelector(".rtp-new") : null;
      stream.scrollTop = streamScrollTop >= 0 ? streamScrollTop : !talk ? 0 : line ? Math.max(0, line.offsetTop - stream.offsetTop - 60) : stream.scrollHeight;
    }, 0);

    // ---- Composer Bar with 25-Phrase Cycling Tones, Dynamic Friend DM Actions, Free Talk 5-Tone Drawer & Group Chat Presets
    const scrimsLocked = activeServer === "hub" && activeChannel === "scrims" && !sc.club && (sc.stack?.length || 0) < 2;
    const canCompose =
      isDirectDm ||
      isGroupView ||
      (activeServer === "hub" && ["lft", "general", "scrims"].includes(activeChannel)) ||
      (activeServer !== "dm" && activeServer !== "hub" && activeChannel === "general");

    if (scrimsLocked) {
      main.append(
        h("div", { class: "rtp-comp locked" }, svgSpan(ICO.lock), h("span", null, T("Scrims kannst du erst mit einem Team zu dritt anfragen.", "You need a team of three to ask for scrims.")))
      );
    } else if (canCompose) {
      const ck = composeKey();
      const val = composeByKey[ck] || "";
      const bar = h("div", { class: "rtp-comp" });
      let inp = null;
      let activeTone = null;
      let previewNote = null;

      // Preview & populate the editable input box (never sends blindly; clicking again cycles 20-25 unique phrases!)
      const applyTemplate = (text, meta = {}) => {
        if (!text) return;
        composeByKey[ck] = text;
        activeTone = meta.tone || null;
        composeByKey[ck + "::meta"] = meta;
        if (inp) {
          inp.value = text;
          inp.focus();
          inp.setSelectionRange(text.length, text.length);
        }
        if (previewNote) {
          previewNote.textContent = T("Vorschlag eingesetzt. Du kannst ihn ändern; noch ein Klick bringt den nächsten.", "Suggestion inserted. You can change it; click again for the next one.");
          previewNote.classList.add("on");
        }
      };

      const dlg = sc.dialogueCatalog || {};
      const activeReply = replyTarget && replyTarget.channel === currentChannelKey ? replyTarget : null;

      // Hover Reply-to-Message Banner + 5 Tones (uses Victory Congrats reply bank when replying to a win congratulations ping!)
      if (activeReply) {
        const repTones = activeReply.congrats && Array.isArray(dlg.congratsReplyTones) && dlg.congratsReplyTones.length
          ? dlg.congratsReplyTones
          : (Array.isArray(dlg.replyTones) ? dlg.replyTones : []);
        bar.append(
          h(
            "div",
            { class: "rtp-reply-bar" },
            h(
              "div",
              { class: "rtp-reply-bar-top" },
              svgSpan(ICO.reply, "rtp-reply-ref-ic"),
              h("span", null, T("Antwort an ", "Reply to ")),
              h("b", { class: "gold" }, `@${activeReply.from}`),
              h("span", { class: "rtp-reply-snip" }, `“${activeReply.text}”`),
              h("button", { class: "rtp-reply-x", title: T("Nicht antworten", "Cancel the reply"), onclick: () => ((replyTarget = null), ctx.ui.refresh()) }, svgSpan(ICO.close))
            ),
            h(
              "div",
              { class: "rtp-ft-bar" },
              h("span", { class: "rtp-ft-lbl" }, T("Ton", "Tone")),
              repTones.map((rt) =>
                h(
                  "button",
                  {
                    class: ["rtp-ft-pill", activeReplyTone === rt.id && "on"],
                                        onclick: () => {
                      activeReplyTone = rt.id;
                      const phrase = nextFromPool(`rep:${rt.id}`, rt.phrases);
                      applyTemplate(phrase, { isReply: true, replyTone: rt.tone, hint: `Replying to @${activeReply.from} (${rt.label} — click again to cycle ${rt.phrases.length} replies)` });
                    },
                  },
                  rt.label,
                  h("span", { class: "rtp-tpl-cnt" }, String(rt.phrases.length))
                )
              )
            )
          )
        );
      }

      if (activeReply) {
        // Reply tone bar already shown above; keep composer focused on the reply!
      } else if (activeServer === "hub" && activeChannel === "lft") {
        bar.append(
          h(
            "div",
            { class: "rtp-tpls" },
            (sc.lftTemplates || []).map((tpl) =>
              h("button", { class: ["rtp-tpl", composeByKey[ck] === tpl.text && "on"], title: tpl.text, onclick: () => applyTemplate(tpl.text, { templateId: tpl.id }) }, tpl.label)
            )
          )
        );
      } else if (activeChannel === "general") {
        const genTones = Array.isArray(dlg.generalTones) && dlg.generalTones.length ? dlg.generalTones : (sc.generalPresets || []).map((p) => ({ id: p.id, tone: p.tone, label: p.label, phrases: [p.text] }));
        bar.append(
          h(
            "div",
            { class: "rtp-tpls" },
            genTones.map((gt) =>
              h(
                "button",
                {
                  class: ["rtp-tpl", `tone-${gt.id}`, (composeByKey[ck + "::meta"]?.tone === gt.tone) && "on"],
                                    onclick: () => {
                    const phrase = nextFromPool(`gen:${gt.id}`, gt.phrases);
                    applyTemplate(phrase, { tone: gt.tone, hint: `${gt.label} (${gt.phrases.length} phrases — click again to cycle) — edit or Send` });
                  },
                },
                gt.label,
                h("span", { class: "rtp-tpl-cnt" }, String(gt.phrases.length))
              )
            )
          )
        );
      } else if (isGroupView) {
        const mates = sc.stack || [];
        const gp = dlg.groupPresets || {};
        const mySix = sc.six?.rank || "C";
        const grpBtns = [];
        for (const mn of mates) {
          grpBtns.push(
            h(
              "button",
              {
                class: "rtp-tpl tone-chill",
                title: T(`${mn} für 2v2 Ranked anschreiben. Sagt ${mn} zu, seid ihr eine Party.`, `Ask ${mn} for 2v2 Ranked. If ${mn} agrees, you are a party.`),
                onclick: () => {
                  const raw = nextFromPool(`grp:q2s:${mn}`, gp.q2s || [`@${mn} down to run some 2v2 ranked right now?`]);
                  applyTemplate(String(raw).replace(/\{mate\}/g, mn), { groupKind: "q2s", target: mn, hint: `2v2 Ranked ping to @${mn} — sends invite & joins your 2v2 Ranked party!` });
                },
              },
              `@${mn} · 2v2 Ranked`
            )
          );
        }
        const regEntries = sc.activeEntries || [];
        const reg3v3 = regEntries.filter((en) => en?.event && Number(en.event.mode) === 3);
        const reg2v2 = regEntries.filter((en) => en?.event && Number(en.event.mode) === 2);
        const richBanter = Array.isArray(gp.banterRich) && gp.banterRich.length ? gp.banterRich : (gp.banter || []).map((t, i) => ({ id: `b${i}`, risky: false, text: t }));
        const curMeta = composeByKey[ck + "::meta"] || {};

        grpBtns.push(
          h(
            "button",
            {
              class: "rtp-tpl tone-grind",
              title: T("Beide für 3v3 Ranked anschreiben", "Ask both for 3v3 Ranked"),
              onclick: () => {
                const raw = nextFromPool("grp:q3s", gp.q3s || [`@everyone down to run 3v3 ranked as a full squad?`]);
                applyTemplate(raw, { groupKind: "q3s", hint: "Full 3v3 Ranked ping — both teammates join your Ranked Party!" });
              },
            },
            "@everyone · 3v3 Ranked"
          ),
          h(
            "button",
            {
              class: "rtp-tpl tone-hype",
              title: T("Beide für 6Mans anschreiben", "Ask both for 6Mans"),
              onclick: () => {
                const raw = nextFromPool("grp:6m", gp.sixmans || [`@everyone anyone down to queue 6mans rank ${mySix} together?`]);
                applyTemplate(raw, { groupKind: "sixmans", hint: `6Mans Rank ${mySix} check with teammates` });
              },
            },
            `@everyone · 6Mans R${mySix}`
          ),
          h(
            "button",
            {
              class: "rtp-tpl tone-hype",
              title: T("Dem Team von einer Anmeldung erzählen", "Tell the team about an entry"),
              onclick: () => {
                const msg = reg3v3.length === 1
                  ? `@everyone yo boys i registered us for ${reg3v3[0].event.title} (${fmtDateShort(reg3v3[0].event.start)})! lock in & warm up`
                  : reg3v3.length > 1
                    ? `@everyone boys i signed us up for ${reg3v3.map((x) => x.event.title).join(" + ")} — check #brackets & lock in!`
                    : `@everyone yo boys check our upcoming 3v3 cups, registering us for the next bracket soon — stay warmed up!`;
                applyTemplate(msg, { groupKind: "announce3v3", hint: reg3v3.length ? `Announcing ${reg3v3.length} registered 3v3 tournament(s)` : "Announce upcoming 3v3 tournament to your stack" });
              },
            },
            reg3v3.length ? T(`3v3-Cup ankündigen (${reg3v3.length})`, `Announce a 3v3 cup (${reg3v3.length})`) : T("3v3-Cup ankündigen", "Announce a 3v3 cup")
          ),
          h(
            "button",
            {
              class: "rtp-tpl tone-chill",
              title: T("Fragen, wer einen 2v2-Cup mit dir spielt", "Ask who plays a 2v2 cup with you"),
              onclick: () => {
                const title2 = reg2v2[0]?.event?.title || null;
                const msg = title2
                  ? `@everyone yo i signed up for ${title2} (2v2) — who wants to run it with me?`
                  : `@everyone yo thinking of entering a 2v2 cup soon — which one of u wants to duo it with me?`;
                applyTemplate(msg, { groupKind: "ask2v2cup", eventTitle: title2, hint: "Both teammates will reply with a 'Choose Him' button (optional for 2v2 cups!)" });
              },
            },
            sc.cup2v2Partner ? T(`2v2-Cup (${sc.cup2v2Partner})`, `2v2 cup (${sc.cup2v2Partner})`) : T("Partner für 2v2-Cup", "Partner for a 2v2 cup")
          ),
          h(
            "button",
            {
              class: ["rtp-tpl tone-ggs", curMeta.risky && "risky-on"],
              title: T("Eine Meinung in die Runde werfen. Gewagte Meinungen können Zusammenhalt kosten.", "Throw in an opinion. Risky ones can cost chemistry."),
              onclick: () => {
                const item = nextFromPool("grp:banterRich", richBanter);
                if (!item) return;
                applyTemplate(item.text, {
                  groupKind: "banter",
                  risky: Boolean(item.risky),
                  hint: item.risky
                    ? "⚠ [RISKY TAKE] — higher chance teammates disagree (-Chem), or big +Chem if they agree! Click again to cycle."
                    : "Team Banter / Ranked Take — teammates mostly agree (+Chem)! Click again to cycle.",
                });
              },
            },
            T("Meinung", "Opinion"),
            h("span", { class: "rtp-tpl-cnt" }, String(richBanter.length)),
            curMeta.risky ? h("span", { class: "rtp-risky-tag" }, T("Gewagt", "Risky")) : null
          )
        );
        bar.append(h("div", { class: "rtp-tpls" }, grpBtns));
      } else if (isDirectDm) {
        const targetMem = byName.get(activeDm.toLowerCase()) || { name: activeDm, pro: false };
        const isFriend = (sc.friends || []).includes(activeDm);
        const inStack = (sc.stack || []).includes(activeDm);
        const dmPools = dlg.dmPools || {};
        const fallbackPool = (k, def) => (Array.isArray(dmPools[k]) && dmPools[k].length ? dmPools[k] : [def]);

        const no = blocked(activeDm);
        const recruitBtn = { key: "recruit", label: no ? T(`Abgelehnt, wieder ab ${road.fmtDay(no)}`, `Declined, ask again on ${road.fmtDay(no)}`) : T("Ins Team holen", "Recruit"), off: Boolean(no) || Boolean(sc.board?.tryout), action: "recruit", pool: dlg.recruit || [] };
        const account = !byName.has(activeDm.toLowerCase()); // a club or a creator: nobody to play with
        const dmBtns = account
          ? [{ key: "respect", label: T("Respekt", "Respect"), action: "", pool: fallbackPool("respect", `yo big fan of ur gameplay bro, gl in the next rlcs open`) }]
          : targetMem.pro
          ? [
              { key: "respect", label: T("Respekt", "Respect"), action: "", pool: fallbackPool("respect", `yo big fan of ur gameplay bro, gl in the next rlcs open`) },
              { key: "q2s", label: T("2v2 Ranked", "2v2 Ranked"), action: "q2s", pool: fallbackPool("q2s", `yo saw u on boosthub rl, ever down to run a few 2s games?`) },
              { key: "scrim", label: T("Scrim anfragen", "Ask for a scrim"), action: "", pool: fallbackPool("scrim", `hey man we got a ${sc.teamName || "3s"} stack grinding quals, down to scrim sometime?`) },
            ]
          : isFriend
            ? [
                { key: "q2s", label: "2v2 Ranked", action: "q2s", pool: fallbackPool("q2s", `yo down to hop in 2v2 ranked party rn?`) },
                { key: "q3s", label: "3v3 Ranked", action: "q3s", pool: fallbackPool("q3s", `hey man down to queue 3v3 ranked?`) },
                { key: "cup2s", label: T("2v2-Cup", "2v2 cup"), action: "cup2s", pool: fallbackPool("cup2s", `yo there's a 2v2 fastcup coming up, wanna run it together?`) },
                ...(inStack
                  ? [{ key: "__open_grp__", label: T("Teamchat", "Team chat"), action: "__open_grp__", pool: [] }]
                  : !sc.club && (sc.stack?.length || 0) < 2
                    ? [recruitBtn]
                    : []),
              ]
            : [
                { key: "q2s", label: "2v2 Ranked", action: "q2s", pool: fallbackPool("q2s", `yo found u on boosthub rl, down to q some 2s ranked?`) },
                { key: "q3s", label: "3v3 Ranked", action: "q3s", pool: fallbackPool("q3s", `hey man tryna grind 3s ranked, u down?`) },
                { key: "cup2s", label: T("2v2-Cup", "2v2 cup"), action: "cup2s", pool: fallbackPool("cup2s", `yo there's a 2v2 fastcup coming up, wanna run it together?`) },
                ...(sc.club || (sc.stack?.length || 0) >= 2 ? [] : [recruitBtn]),
              ];

        const topRow = h(
          "div",
          { class: "rtp-tpls" },
          dmBtns.map((b) =>
            h(
              "button",
              {
                class: ["rtp-tpl", (b.action === "__open_grp__" || b.action === "recruit") && "tone-hype", composeByKey[ck + "::meta"]?.dmKey === b.key && "on"],
                disabled: Boolean(b.off),
                "data-focus-key": "rtp/dm/" + b.key,
                                onclick: () => {
                  if (b.action === "__open_grp__") return openGroupChat();
                  const phrase = nextFromPool(`dm:${activeDm}:${b.key}`, b.pool);
                  applyTemplate(phrase, {
                    dmKey: b.key,
                    dmAction: b.action,
                    hint: `${b.label} (${b.pool.length} phrases — click again to cycle)${b.action === "q2s" || b.action === "q3s" ? " · sending joins Ranked Party!" : ""}`,
                  });
                },
              },
              b.label,
              b.pool.length > 1 && !b.off ? h("span", { class: "rtp-tpl-cnt" }, String(b.pool.length)) : null
            )
          ),
          isFriend
            ? h(
                "button",
                {
                  class: ["rtp-tpl rtp-ft-toggle", dmFreeTalkOpen && "on"],
                                    onclick: () => {
                    dmFreeTalkOpen = !dmFreeTalkOpen;
                    ctx.ui.refresh();
                  },
                },
                svgSpan(ICO.chat),
                T(" Reden", " Talk")
              )
            : null
        );
        bar.append(topRow);

        // Free Talk 5-Tone Drawer (for Friends — 22 prompts per tone × 6 unique replies each!)
        if (isFriend && dmFreeTalkOpen) {
          const ftTones = Array.isArray(dlg.freeTalkTones) ? dlg.freeTalkTones : [];
          const activeToneObj = ftTones.find((t) => t.id === activeFreeTalkTone) || ftTones[0];
          const loadFreeTalkPrompt = (toneObj) => {
            if (!toneObj || !toneObj.items?.length) return;
            activeFreeTalkTone = toneObj.id;
            const item = nextFromPool(`ft:${activeDm}:${toneObj.id}`, toneObj.items);
            if (item) {
              applyTemplate(item.text, {
                freeTalk: true,
                promptId: item.id,
                tone: toneObj.tone,
                hint: `Free Talk · ${toneObj.label} (${toneObj.items.length} prompts — click tone or Next to cycle) — edit or Send!`,
              });
            }
          };
          bar.append(
            h(
              "div",
              { class: "rtp-ft-bar" },
              h("span", { class: "rtp-ft-lbl" }, T("Thema", "Topic")),
              ftTones.map((t) =>
                h(
                  "button",
                  {
                    class: ["rtp-ft-pill", activeFreeTalkTone === t.id && "on"],
                                        onclick: () => loadFreeTalkPrompt(t),
                  },
                  t.label,
                  h("span", { class: "rtp-tpl-cnt" }, String(t.items.length))
                )
              ),
              activeToneObj
                ? h(
                    "button",
                    {
                      class: "rtp-ft-next",
                                            onclick: () => loadFreeTalkPrompt(activeToneObj),
                    },
                    svgSpan(ICO.shuffle),
                    T(" Weiter", " Next")
                  )
                : null
            )
          );
        }
      }

      previewNote = h("div", { class: ["rtp-comp-hint", val && "on"] }, val ? T("Entwurf. Enter schickt ihn ab.", "Draft. Enter sends it.") : T("Die Knöpfe setzen einen Vorschlag ein. Abgeschickt wird erst mit Enter.", "The buttons insert a suggestion. Nothing is sent before you press Enter."));
      bar.append(previewNote);

      inp = h("input", {
        class: "rtp-inp",
        value: val,
        placeholder: isGroupView ? T("Nachricht an dein Team", "Message your team") : isDirectDm ? T(`Nachricht an @${activeDm}`, `Message @${activeDm}`) : T(`Nachricht in #${activeChannel}`, `Message #${activeChannel}`),
        oninput: (e) => {
          composeByKey[ck] = e.target.value;
        },
        onkeydown: (e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendMsg();
          }
        },
      });
      const waitFor = (channel, from) => {
        const mine = (typing = { channel, from, count: 2, until: Date.now() + (calm() ? 0 : 1300) });
        setTimeout(() => { if (typing === mine) (typing = null), ctx.ui.refresh(); }, calm() ? 0 : 1320);
      };
      const sendMsg = async () => {
        const txt = String(composeByKey[ck] || "").trim();
        if (!txt) return;
        const meta = composeByKey[ck + "::meta"] || {};
        composeByKey[ck] = "";
        delete composeByKey[ck + "::meta"];
        streamScrollTop = -1;
        if (activeReply) {
          const rt = activeReply;
          replyTarget = null;
          await act("discord", { type: "replyMsg", channel: currentChannelKey, replyTo: { from: rt.from, text: rt.text }, tone: meta.replyTone || activeReplyTone, text: txt });
        } else if (isGroupView) {
          await act("discord", { type: "groupPost", kind: meta.groupKind || "banter", target: meta.target || null, risky: Boolean(meta.risky), eventTitle: meta.eventTitle || null, text: txt });
        } else if (isDirectDm) {
          if (meta.freeTalk) {
            waitFor(currentChannelKey, activeDm);
            await act("discord", { type: "freeTalk", to: activeDm, promptId: meta.promptId, tone: meta.tone, text: txt });
          } else {
            waitFor(currentChannelKey, activeDm);
            const res = await act("discord", { type: "dm", to: activeDm, action: meta.dmAction || "", text: txt });
            if (!res || res.ok === false) {
              // nothing was sent: the words are still there
              typing = null;
              composeByKey[ck] = txt;
              composeByKey[ck + "::meta"] = meta;
              ctx.ui.refresh();
            }
          }
        } else if (activeServer === "hub" && activeChannel === "lft") {
          await act("discord", { type: "postLft", templateId: meta.templateId, text: txt }, L("Gepostet. Antworten kommen als Direktnachricht.", "Posted. Answers arrive as direct messages."));
        } else {
          const chKey = activeServer === "hub" ? activeChannel : activeServer === "rlcs" ? "rlcs:general" : `t:${activeServer}:general`;
          await act("discord", { type: "generalPost", channel: chKey, tone: activeTone || meta.tone, text: txt });
        }
        // the answer arrived in the channel you are looking at
        const readKey = activeServer === "hub" ? "hub:" + activeChannel : currentChannelKey, now = road.scene();
        if (now?.unreadCh?.[readKey] || now?.softUnreadCh?.[readKey]) await act("discord", { type: "markRead", key: readKey });
      };
      bar.append(h("div", { class: "rtp-comp-row" }, inp, h("button", { class: "rlc-btn small gold", "data-focus-key": "rtp/send", onclick: sendMsg }, T("Senden", "Send"))));
      main.append(bar);
      // a message written for you (Recruit): Enter or Cross sends it, as the line above it says
      if (sendNext === ck && val) {
        const send = bar.querySelector('[data-focus-key="rtp/send"]');
        // (the page is drawn twice on the way in: only the button that is still there counts)
        setTimeout(() => {
          if (!send || !send.isConnected || sendNext !== ck) return;
          sendNext = "";
          if (typeof RLC !== "undefined" && RLC.focus) RLC.focus.mark(send, true);
        }, 120);
      }
    }

    // ---- Column 4: Context-Aware Right Panel
    //   - Friends Hub -> hidden (no-right layout, spacious Friends list)
    //   - Stack Group Chat -> Group Members + Party actions
    //   - 1-on-1 DM -> That user's full Discord Profile Panel (with Ranked Party / Stack / Remove Friend!)
    //   - Any Server -> Tier-Accurate Member List
    let right = null;
    if (isGroupView) {
      const mates = sc.stack || [];
      const partySet = new Set(sc.rankedPartyNames || []);
      right = h(
        "div",
        { class: "rtp-members rtp-dm-prof" },
        h("div", { class: "rtp-grp-rh" }, h("b", null, T(`Mitglieder: ${mates.length + 1}`, `Members: ${mates.length + 1}`)), h("span", { class: "rtp-pan-chip" }, T(`Chemie ${Math.round(sc.chem || 50)}`, `Chemistry ${Math.round(sc.chem || 50)}`))),
        h(
          "div",
          { class: "rtp-grp-mlist" },
          h(
            "div",
            { class: "rtp-grp-mrow me" },
            avatarEl({ name: sc.name, status: "Online" }, 34, true),
            h("div", { class: "rtp-m-info" }, h("b", { class: "gold" }, sc.name), h("small", { class: "num" }, `${sc.rank2Info?.short || ""} · ${fmtNum(sc.mmr2 || sc.mmr)} MMR`))
          ),
          mates.map((mn) => {
            const m = byName.get(mn.toLowerCase()) || { name: mn, mmr: sc.mmr, mmr2: sc.mmr2 || sc.mmr };
            const inP = partySet.has(mn);
            return h(
              "div",
              { class: "rtp-grp-mrow" },
              avatarEl(m, 34),
              h(
                "div",
                { class: "rtp-m-info" },
                h("div", { class: "rtp-m-top" }, h("b", { class: roleClassOf(m) }, mn), m.sixRank ? h("span", { class: "rtp-fr-badge" }, `6Mans ${m.sixRank}`) : null),
                h("small", { class: "num" }, `2v2 ${fmtNum(m.mmr2 || m.mmr)} · 3v3 ${fmtNum(m.mmr3 || m.mmr)}`)
              ),
              h(
                "div",
                { class: "rtp-grp-macts" },
                h("button", { class: "rtp-mini-btn", onclick: () => openDm(mn) }, T("Schreiben", "Message")),
                h("button", { class: ["rtp-mini-btn", inP && "gold"], disabled: inP, onclick: () => inviteToRankedParty([mn], 2) }, inP ? T("In der Party", "In the party") : "2v2")
              )
            );
          })
        ),
        mates.length
          ? h(
              "div",
              { class: "rtp-grp-foot" },
              h("button", { class: "rlc-btn small gold", onclick: () => inviteToRankedParty(mates, 3) }, T("Zu dritt in Ranked", "Ranked as three")),
              h("button", { class: "rlc-btn small", onclick: () => road.go({ tab: "sixmans" }) }, T("Zu 6Mans", "Open 6Mans"))
            )
          : null
      );
    } else if (isDirectDm) {
      const inStack = (sc.stack || []).includes(activeDm);
      const isFriend = (sc.friends || []).includes(activeDm);
      right = h(
        "div",
        { class: "rtp-members rtp-dm-prof" },
        road.profile(activeDm, undefined, true),
        h(
          "div",
          { class: "rp-acts" },
          inStack ? h("button", { class: "rtp-danger-btn full", onclick: async () => (await ctx.ui.kit.confirm({ title: T(`${activeDm} aus dem Team nehmen?`, `Remove ${activeDm} from the team?`), text: T("Laufende Anmeldungen brauchen danach eine neue Aufstellung.", "Open entries then need a new line-up."), yes: T("Entfernen", "Remove"), danger: true })) && act("discord", { type: "removeStack", name: activeDm }) }, T("Aus dem Team nehmen", "Remove from the team")) : null,
          isFriend
            ? h("button", { class: ["rtp-danger-btn full", confirmRemoveFriend === activeDm && "armed"], onclick: () => handleRemoveFriend(activeDm) }, svgSpan(ICO.userMinus), " ", confirmRemoveFriend === activeDm ? T("Wirklich entfernen?", "Really remove?") : T("Freund entfernen", "Remove friend"))
            : null
        )
      );
    } else if (activeServer !== "dm" && showMembers) {
      right = h("div", { class: "rtp-members" });
      const mScroll = h("div", {
        class: "rtp-m-scroll",
        onscroll: (e) => {
          memberScrollTop = e.target.scrollTop;
        },
      });

      function fillMemberList() {
        mScroll.innerHTML = "";
        const q = memberQuery.trim().toLowerCase();
        const filtered = q
          ? srvMembers.filter((m) => m.name.toLowerCase().includes(q) || (m.club || "").toLowerCase().includes(q) || (m.clubTag || "").toLowerCase().includes(q) || (m.stackName || "").toLowerCase().includes(q))
          : srvMembers;

        const groups = [
          { id: "pro", title: T("Profis", "Pros"), cls: "role-pro", list: filtered.filter((m) => m.pro) },
          { id: "ssl", title: "SSL", cls: "role-ssl", list: filtered.filter((m) => !m.pro && (m.semi || m.mmr >= 1860)) },
          { id: "gc", title: "Grand Champion", cls: "role-gc", list: filtered.filter((m) => !m.pro && !m.semi && m.mmr >= 1435 && m.mmr < 1860) },
          { id: "champ", title: "Champion", cls: "role-champ", list: filtered.filter((m) => !m.pro && !m.semi && m.mmr >= 1075 && m.mmr < 1435) },
          { id: "dia", title: "Diamond", cls: "role-dia", list: filtered.filter((m) => !m.pro && !m.semi && m.mmr >= 835 && m.mmr < 1075) },
        ];

        for (const g of groups) {
          if (!g.list.length) continue;
          const isCollapsed = Boolean(collapsedGroups[g.id] && !q);
          mScroll.append(
            h(
              "button",
              {
                class: ["rtp-m-grp", g.cls],
                onclick: () => {
                  collapsedGroups[g.id] = !collapsedGroups[g.id];
                  fillMemberList();
                },
              },
              h("span", null, `${isCollapsed ? "▸" : "▾"} ${g.title} · ${fmtNum(g.list.length)}`)
            )
          );
          if (isCollapsed) continue;
          const limit = q ? 80 : groupLimits[g.id] || 40;
          for (const m of g.list.slice(0, limit)) {
            mScroll.append(
              h(
                "button",
                {
                  class: "rtp-m-row",
                  onclick: (e) => {
                    e.stopPropagation();
                    openMemberPopout(m);
                  },
                },
                avatarEl(m, 30),
                h(
                  "div",
                  { class: "rtp-m-info" },
                  h(
                    "div",
                    { class: "rtp-m-top" },
                    h("span", { class: ["rtp-m-nm", g.cls] }, m.name),
                    m.clubTag ? h("span", { class: "rtp-ctag org" }, m.clubTag) : m.stackTag ? h("span", { class: "rtp-ctag" }, m.stackTag) : null
                  ),
                  h("small", { class: "rtp-m-st" }, m.status || m.rank2Short || "")
                )
              )
            );
          }
          if (g.list.length > limit) {
            mScroll.append(
              h(
                "button",
                {
                  class: "rtp-m-more-btn",
                  onclick: () => {
                    groupLimits[g.id] = limit + 60;
                    fillMemberList();
                  },
                },
                T(`Weitere zeigen (${fmtNum(g.list.length - limit)})`, `Show more (${fmtNum(g.list.length - limit)})`)
              )
            );
          }
        }
        if (!mScroll.children.length) {
          mScroll.append(h("div", { class: "rtp-side-empty" }, T("Kein Spieler passt zu dieser Suche.", "No player matches this search.")));
        }
      }

      right.append(
        h(
          "div",
          { class: "rtp-stack-mini" },
          h("div", { class: "rtp-stack-mh" }, h("span", null, sc.teamName || T("Dein Team", "Your team")), h("span", { class: "num" }, `${(sc.stack?.length || 0) + 1}/3`)),
          h(
            "div",
            { class: "rtp-stack-chips" },
            h("span", { class: "rtp-sc-chip me" }, sc.name),
            (sc.stack || []).map((n) => h("span", { class: "rtp-sc-chip" }, n)),
            Array.from({ length: Math.max(0, 2 - (sc.stack?.length || 0)) }, () => h("span", { class: "rtp-sc-chip open" }, T("frei", "open")))
          )
        ),
        // In-place search input: updates mScroll directly without calling ctx.ui.refresh() -> ZERO focus loss!
        h("input", {
          class: "rtp-m-search",
          value: memberQuery,
          placeholder: T(`${fmtNum(srvMembers.length)} Mitglieder durchsuchen`, `Search ${fmtNum(srvMembers.length)} members`),
          oninput: (e) => {
            memberQuery = e.target.value;
            fillMemberList();
          },
        }),
        mScroll
      );
      fillMemberList();
      setTimeout(() => { if (mScroll.isConnected) mScroll.scrollTop = memberScrollTop; }, 0);
    }

    return h(
      "div",
      { class: ["rtp-discord", !right && "no-right"] },
      rail,
      sidebar,
      main,
      right
    );
  }

  /** one cup with its state in words: the same state the Cups page shows */
  function renderRegistrationCard(sc, ev) {
    const code = ev.state?.code;
    const cup = () => road.go({ tab: "cups", event: ev.id });
    return h(
      "div",
      { class: "rtp-reg-card" },
      h(
        "div",
        { class: "rtp-reg-l" },
        h("div", { class: "rtp-reg-logo" }, tournamentLogoEl(ev.logo, 36)),
        h("div", null, h("div", { class: "rtp-reg-t" }, tierTag(ev.tier), " ", h("b", null, ev.title)), h("small", null, [fmtDateShort(ev.start), `${ev.mode}v${ev.mode}`, `Best of ${ev.bestOf}`, road.money(ev.prize), ev.filter && ev.filter !== "Open" ? ev.filter : null].filter(Boolean).join(" · ")))
      ),
      h(
        "div",
        { class: "rtp-reg-r" },
        code === "entered"
          ? h("button", { class: "rlc-btn small", onclick: cup }, X(ev.status))
          : code === "open" && !ev.eligibility
            ? ev.auto
              ? h("span", { class: "rtp-err-chip calm" }, T("Wird automatisch angemeldet", "Entered automatically"))
              : h("button", { class: "rlc-btn small gold", onclick: () => act("cup", { type: "register", eventId: ev.id }, L(`Angemeldet: ${ev.title}`, `Entered: ${ev.title}`)) }, T("Anmelden", "Enter"))
            : h("span", { class: "rtp-err-chip" }, X(code === "refused" ? ev.state.why : ev.eligibility || ev.status))
      )
    );
  }

  function renderBracketStream(stream, sc, srvEvents, chKey, today, onMentionClick) {
    const pingMsgs = (sc.feed || []).filter((m) => m.channel === chKey).slice(0, 6);
    for (const m of [...pingMsgs].reverse()) {
      stream.append(
        h(
          "div",
          { class: ["rtp-msg", m.pingUser && "pinged"] },
          avatarEl({ name: "Bracket Bot", logo: srvEvents.find((e) => e.id === m.eventId)?.logo || srvEvents[0]?.logo }, 34),
          h(
            "div",
            { class: "rtp-msg-b" },
            h("div", { class: "rtp-msg-h" }, h("b", { class: "gold" }, "Bracket Bot"), h("span", { class: "rtp-bot-tag" }, "✓ APP"), h("span", { class: "rtp-msg-dt" }, fmtDateShort(m.date || today))),
            h("div", { class: "rtp-msg-txt" }, renderRichText(m.text, sc.name, onMentionClick))
          )
        )
      );
    }

    const active = srvEvents.filter((e) => sc.entries && sc.entries[e.id] && sc.entries[e.id].status !== "done");
    if (!active.length) {
      stream.append(h("div", { class: "rtp-empty" }, T("Du spielst hier in keinem laufenden Cup. Anmelden kannst du dich in #registration.", "You are in no running cup here. Enter one in #registration.")));
      return;
    }
    for (const ev of active) {
      const c = sc.board.mine.find((x) => x.id === ev.id);
      if (!c) continue;
      const myLabel = c.mySide?.name || sc.club || sc.teamName || sc.name;
      const oppLabel = c.oppSide?.name || c.opponent || T("noch offen", "to be decided");
      const oppPlayers = c.oppSide?.players || [];
      stream.append(
        h(
          "div",
          { class: ["rtp-brk-card", c.due && "live"] },
          h("div", { class: "rtp-brk-h" }, tierTag(ev.tier), h("b", null, ev.title), h("span", { class: ["rtp-date-pill", c.due && "live"] }, c.due ? T("Heute ist Spieltag", "Match day") : fmtDateShort(ev.start))),
          h("div", { class: "rtp-brk-stage" }, `${X(c.stage)} · ${ev.mode}v${ev.mode} · Best of ${c.bestOf}`),
          h("div", { class: "rtp-brk-vs" }, h("b", null, myLabel), h("span", { class: "vs" }, T("gegen", "vs")), h("b", null, oppLabel)),
          oppPlayers.length
            ? h(
                "div",
                { class: "rtp-brk-opp" },
                oppPlayers.map((p) => {
                  const mem = road.memberOf(p.name) || { name: p.name, playerId: p.playerId, portraitFile: p.portraitFile };
                  const ri = ctx.roadRanks.rankInfo(p.mmr, ev.mode);
                  const tip = p.peakMmr ? `${ri.full} · ${fmtNum(p.mmr)} MMR · Peak ${fmtNum(p.peakMmr)}` : `${ri.full} · ${fmtNum(p.mmr)} MMR`;
                  return h(
                    "div",
                    { class: "rtp-brk-p", title: tip },
                    avatarEl(mem, 20),
                    h("button", { class: "rp-name", onclick: () => road.player(p.name) }, p.name),
                    p.mmr ? h("img", { class: "rk", src: rankIconUrlForMmr(p.mmr, ev.mode), alt: ri.short }) : null,
                    h("span", { class: "num" }, `${ri.short} · ${fmtNum(p.mmr)}`)
                  );
                })
              )
            : null,
          h("div", { class: "rtp-brk-acts" }, h("button", { class: ["rlc-btn small", c.due && "gold"], onclick: () => road.go({ tab: "cups", event: ev.id }) }, c.due ? T("Zum Spiel", "Go to the match") : T("Cup ansehen", "Open the cup")))
        )
      );
    }
  }


  /** opens the client at a place: { server: "hub" | "rlcs" | "dm" | a tournament, channel, dm } */
  function openDiscord({ server, channel, dm } = {}) {
    if (server) activeServer = server;
    if (server === "dm") {
      activeDm = dm || "__friends__";
      const key = dm === "__group__" ? "group:stack" : dm ? "@" + dm : null;
      if (key && road.scene()?.unreadCh?.[key]) act("discord", { type: "markRead", key });
    } else if (server) activeChannel = channel || (server === "hub" ? "g-tier-cups" : "announcements");
    streamScrollTop = -1;
    ctx.ui.select(road.TAB.discord);
    ctx.ui.refresh();
  }

  /** opens the thread with somebody and puts a message for the team into the box. It is sent by you, or not at all */
  let sendNext = ""; // the chat whose draft waits for Send
  function recruit(name) {
    const sc = road.scene(), pool = sc.dialogueCatalog?.recruit || [];
    const key = `dm:${name}`;
    if (!composeByKey[key] && pool.length && sc.board?.tryout?.name !== name) {
      composeByKey[key] = nextFromPool(`dm:${name}:recruit`, pool);
      composeByKey[key + "::meta"] = { dmKey: "recruit", dmAction: "recruit" };
    }
    sendNext = key;
    openDiscord({ server: "dm", dm: name });
  }

  Object.assign(road, { renderDiscord, openDiscord, recruit });
};
