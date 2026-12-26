"use strict";

/**
 * Creator hub (window): Career › Socials, the Social Hub. It takes the place of the game's own Socials tab
 * (`replaces: "hub.socials"`): the game's Y window still opens from here (its card, "Create post").
 *
 *   head   the channel switch Y · YouTube · Twitch in the middle (L1/R1), the channel's one-line state under the
 *          title, its main action (Create post, Upload video, Start stream) as the one button on the right
 *   left   the chosen channel: Y's feed, your videos, your streams, and the platform's biggest channels
 *   right  you (your three channels as rows, the social media manager as one row) and "All channels"
 *
 * Every number is shown once (DESIGN.md). Sub-pages put their name and Back into the head (kit.subpages). The
 * numbers come from the main part (action "view"); nothing here writes the save.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const kit = ctx.ui.kit;
  const t = (de, en, vars) => ctx.t({ de, en }, vars);
  const L = (de, en) => ({ de, en });
  const TAB = "creator-hub.hub";

  const PLATFORMS = [
    { id: "y", name: "Y", mark: "Y" },
    { id: "youtube", name: "YouTube", mark: "▶" },
    { id: "twitch", name: "Twitch", mark: "●" },
  ];
  const RANKS = [
    { id: "players", title: L("Spieler", "Players") },
    { id: "clubs", title: L("Clubs", "Clubs") },
    { id: "creators", title: L("Creator", "Creators") },
  ];

  let platform = "y";
  let rankKind = "players";
  let cache = null;
  /**
   * Are you live? The page's own view knows it right after "Go live" / "End stream"; the snapshot (what the header
   * reads) only with the game's next redraw. So the view's answer counts for the snapshot it was given with and no
   * longer: every newer one knows better (a new day ended the stream, another career is open now).
   */
  /** @type {{ snap: any, live: any } | null} */
  let liveSeen = null;
  const snapNow = () => (typeof ctx.snapshot === "function" ? ctx.snapshot() : null);
  const liveNow = () => {
    const snap = snapNow();
    return liveSeen && liveSeen.snap === snap ? liveSeen.live : (snap && snap.live) || null;
  };
  function setCache(v) {
    cache = v;
    const was = JSON.stringify(liveNow());
    const l = v && v.twitch && v.twitch.live;
    liveSeen = { snap: snapNow(), live: l ? { title: l.title, viewers: Math.round(Number(l.viewers) || 0) } : null };
    if (JSON.stringify(liveNow()) !== was) {
      if (typeof ctx.ui.update === "function") ctx.ui.update();
      // and a fresh snapshot, so every other screen knows it too (the header reads it after this page is gone)
      if (ctx.game && typeof ctx.game.refresh === "function") Promise.resolve(ctx.game.refresh()).catch(() => {});
    }
  }
  let host = null;
  /** the upload form while it is being filled (kept across the collab page) */
  let uploadForm = null;
  // another career: nothing of the last one's channels, stream or half-filled video stays on the page
  ctx.events.on("game:career-loaded", () => {
    cache = null;
    liveSeen = null;
    uploadForm = null;
    yNews = 0;
    for (const id of Object.keys(cleared)) delete cleared[id];
  });

  // ------------------------------------------------------------------ what is new on each platform

  // Y: mentions and followers y-social reports (until you open Y); YouTube and Twitch: the count of the main
  // process (views milestones, payouts, stream summaries), kept in the career until you look at the platform
  let yNews = 0;
  const cleared = {};
  function newsCount(id) {
    if (id === "y") return yNews;
    const snap = typeof ctx.snapshot === "function" ? ctx.snapshot() : null;
    const fromSnap = Number(snap && snap.news && snap.news[id]) || 0;
    const fromView = Number(cache && cache.news && cache.news[id]) || 0;
    const n = Math.max(fromSnap, fromView);
    if (!n) delete cleared[id];
    return n && !(cleared[id] >= n) ? n : 0;
  }
  const newsTotal = () => PLATFORMS.reduce((a, p) => a + newsCount(p.id), 0);
  function markSeen(id) {
    if (id === "y") {
      if (!yNews) return;
      yNews = 0;
    } else {
      const n = newsCount(id);
      if (!n) return;
      cleared[id] = n;
      if (cache && cache.news) cache.news[id] = 0;
      ctx.invoke("seen", { platform: id }).catch(() => {});
    }
    if (typeof ctx.ui.update === "function") ctx.ui.update();
  }
  ctx.events.on("y-social:news", (e) => {
    yNews = Math.min(99, yNews + Math.max(1, Number(e && e.count) || 1));
    if (typeof ctx.ui.update === "function") ctx.ui.update();
    // the Social Hub open on Y: the marker shows at once
    if (host && host.isConnected && !nav.depth) redraw();
  });
  ctx.events.on("y-social:seen", () => {
    if (!yNews) return;
    yNews = 0;
    if (typeof ctx.ui.update === "function") ctx.ui.update();
  });
  /** the marker on a platform switch: the kit's small count (like every switch's badge) */
  const newsDot = (id) => {
    const n = newsCount(id);
    return n ? h("span", { class: "badge", title: t("{n} neu", "{n} new", { n }) }, n > 9 ? "9+" : String(n)) : null;
  };

  // ------------------------------------------------------------------ helpers

  const ensureFocus = () => ctx.focus && typeof ctx.focus.ensure === "function" && ctx.focus.ensure();

  const enabled = () => {
    try {
      return ctx.settings.get("replaceSocials") !== false;
    } catch (e) {
      return true;
    }
  };
  const inCareer = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career);
  };

  /** 35000 -> "35K", 1234567 -> "1.2M" (the same as model.compact) */
  function compact(n) {
    const v = Math.round(Number(n) || 0);
    const abs = Math.abs(v);
    const cut = (x, unit) => (x >= 100 ? String(Math.round(x)) : (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "")) + unit;
    if (abs >= 1e9) return cut(v / 1e9, "B");
    if (abs >= 1e6) return cut(v / 1e6, "M");
    if (abs >= 1e3) return cut(v / 1e3, "K");
    return String(v);
  }
  const initials = (name) =>
    String(name || "?")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || "?";

  /** a face: the game's photo of a player, a club's logo, else the initials */
  function face(r, cls) {
    const box = h("span", { class: ["shb-face", cls] });
    let html = "";
    if (r && r.kind === "player" && r.id != null) {
      const f = ctx.game.get("xAvatarHtml") || ctx.game.get("accountFaceHtml");
      try {
        html = typeof f === "function" ? String(f({ kind: "player", id: r.id, name: r.name, handle: r.handle || "", key: "p" + r.id }, "shb-face-in") || "") : "";
      } catch (e) {
        html = "";
      }
    } else if (r && (r.kind === "club" || r.logo) && r.logo) {
      const ls = ctx.game.get("logoSrc");
      let src = "";
      try {
        src = typeof ls === "function" ? String(ls(r.logo) || "") : "";
      } catch (e) {
        src = "";
      }
      if (src) box.append(h("img", { src, alt: "" }));
    }
    if (html) box.innerHTML = html;
    if (!box.firstChild) box.append(h("span", { class: "shb-initials" }, initials(r && r.name)));
    return box;
  }
  const check = (on) => (on ? h("span", { class: "shb-check", title: t("Verifiziert", "Verified") }, "✔") : null);
  const mark = (id) => h("span", { class: ["shb-mark", `shb-${id}`] }, (PLATFORMS.find((p) => p.id === id) || {}).mark || "");

  function ago(date) {
    if (!date || !cache || !cache.date) return "";
    const d = Math.round((Date.parse(cache.date) - Date.parse(date)) / 86400000);
    if (!(d >= 0)) return "";
    if (d === 0) return t("heute", "today");
    if (d === 1) return t("gestern", "yesterday");
    return t("vor {n} T.", "{n}d ago", { n: d });
  }

  // ------------------------------------------------------------------ the game's Y (through y-social when it runs)

  const ySocial = () => typeof window !== "undefined" && !!(window.RLC && window.RLC.plugins && window.RLC.plugins.has("y-social"));
  function openY(compose) {
    if (ySocial()) ctx.events.emit("y-social:open", { where: !compose && yNews ? "notifications" : "home", compose: !!compose });
    else ctx.ui.select("hub.socials");
  }

  // ------------------------------------------------------------------ data

  async function load(params) {
    try {
      // ten per ranking: "All channels" scrolls inside its card
      const v = await ctx.invoke("view", params || { limit: 10 });
      return v && v.ok ? v : null;
    } catch (e) {
      ctx.log.warn("social hub view failed:", e);
      return null;
    }
  }

  // ------------------------------------------------------------------ the page head (api.head)

  /** the page's api (render's second argument): the head takes the switch, the state line and the one button */
  let pageApi = null;
  /** fill the page head: { sub (a text), center (the switch), action (one secondary button) }; only keys given change */
  function head(api, def) {
    if (api && typeof api.head === "function") api.head(def);
  }

  // ------------------------------------------------------------------ the home view

  function switchPlatform(step) {
    const i = PLATFORMS.findIndex((p) => p.id === platform);
    platform = PLATFORMS[(i + step + PLATFORMS.length) % PLATFORMS.length].id;
    if (platform !== "y") markSeen(platform);
    redraw();
  }
  function choosePlatform(id) {
    platform = id;
    if (platform !== "y") markSeen(platform);
    redraw();
  }
  function redraw() {
    if (host && host.isConnected && cache && !nav.depth) {
      ctx.dom.keepFocus(host, () => {
        host.textContent = "";
        home(host);
      });
      hints();
    }
  }

  /** the main action of the channel: post on Y, a video on YouTube, a stream on Twitch */
  function mainAction() {
    if (platform === "y") return { label: L("Beitrag erstellen", "Create post"), icon: "chat", run: () => openY(true) };
    if (platform === "youtube") return { label: L("Video hochladen", "Upload video"), icon: "play", run: () => nav.open("upload", {}) };
    if (cache && cache.twitch && cache.twitch.live) return { label: L("Zum Stream", "To the stream"), icon: "pulse", run: () => nav.open("stream", {}) };
    return { label: L("Stream starten", "Start stream"), icon: "pulse", run: () => nav.open("golive", {}) };
  }

  /** "Earned $5K" with "(+$300 this month)" while a payout is open */
  const earnedText = (earned, unpaid) => t("{n} verdient", "{n} earned", { n: dollars(earned) }) + (unpaid ? ` (+${dollars(unpaid)} ${t("diesen Monat", "this month")})` : "");

  /** the chosen channel's one line under the title (the followers stand once, in your card on the right) */
  function stateLine(v) {
    if (platform === "y") return t("{n} Beiträge auf Y. Für dich, Mitteilungen und Profil öffnest du in Y.", "{n} posts on Y. For you, notifications and your profile open in Y.", { n: compact(v.y.posts) });
    if (platform === "youtube") {
      const yt = v.youtube;
      return [t("{n} Videos", "{n} videos", { n: compact(yt.videos) }), t("{n} Aufrufe", "{n} views", { n: compact(yt.views) }), earnedText(yt.earned, yt.unpaid)].join(" · ");
    }
    const tw = v.twitch;
    if (tw.live) return t("Live: {t} · {n} Zuschauer", "Live: {t} · {n} viewers", { t: tw.live.title, n: compact(tw.live.viewers) });
    return [t("{n} Streams", "{n} streams", { n: compact(tw.streams) }), t("{n} Abos", "{n} subs", { n: compact(tw.subs) }), earnedText(tw.earned, tw.unpaid)].join(" · ");
  }

  /** the channel switch for the head: the Ranked switch, with the brands' small marks and a count of what is new */
  function switcher() {
    return h(
      "div",
      { class: "rlc-pills shb-switch", role: "tablist" },
      PLATFORMS.map((p) =>
        h(
          "button",
          {
            class: ["rlc-pill", p.id === platform && "active"],
            role: "tab",
            "aria-selected": String(p.id === platform),
            "data-focus-key": `${TAB}/switch/${p.id}`,
            onclick: () => choosePlatform(p.id),
          },
          mark(p.id),
          h("span", null, p.name),
          newsDot(p.id)
        )
      )
    );
  }

  function home(el) {
    const v = cache;
    const act = mainAction();
    const action = kit.button(act.label, { kind: "secondary", className: "big", icon: act.icon, key: `${TAB}/main`, onClick: act.run });
    if (!v) {
      head(pageApi, { center: switcher(), action });
      el.append(kit.empty({ text: t("Lädt …", "Loading …"), size: "inline" }));
      return;
    }
    head(pageApi, { sub: stateLine(v), center: switcher(), action });
    el.append(
      h(
        "div",
        { class: ["shb-root", `shb-on-${platform}`] },
        h("div", { class: "shb-col shb-main" }, platform === "y" ? yCards(v) : platform === "youtube" ? youtubeCards(v) : twitchCards(v)),
        h("div", { class: "shb-col shb-side" }, profileCard(v), rankingCard(v))
      )
    );
  }

  /** a card's head: the brand's mark, the title, one quiet thing on the right */
  function cardHead(id, title, right) {
    return h("div", { class: "shb-card-h" }, id ? mark(id) : null, h("h3", null, ctx.t(title)), right || null);
  }
  const inline = (de, en) => kit.empty({ text: t(de, en), size: "inline" });

  // ---- Y

  function postTile(p) {
    return h(
      "button",
      { class: ["shb-post", p.mine && "mine"], "data-focus-key": `${TAB}/post/${p.id}`, onclick: () => openY(false) },
      h(
        "div",
        { class: "shb-post-head" },
        face(p.kind === "club" ? { kind: "club", name: p.name, logo: p.logo } : { kind: p.authorId != null && p.authorId >= 0 ? "player" : "fan", id: p.authorId, name: p.name, handle: p.handle }, "sm"),
        h("b", null, p.name),
        check(p.verified),
        h("span", { class: "shb-dim shb-handle" }, `@${p.handle}`),
        h("span", { class: "shb-faint shb-right" }, ago(p.date))
      ),
      h("div", { class: "shb-post-text" }, p.text),
      h(
        "div",
        { class: "shb-post-foot num" },
        h("span", null, ctx.icon ? ctx.icon("chat", 14) : null, compact(p.replies)),
        h("span", null, "⟲ ", compact(p.reposts)),
        h("span", null, "♥ ", compact(p.likes)),
        h("span", null, t("{n} Aufrufe", "{n} views", { n: compact(p.views) }))
      )
    );
  }

  function yCards(v) {
    const posts = v.y.feed.slice(0, 8);
    return kit.card({
      className: "shb-fill",
      body: [
        cardHead("y", L("Neu auf Y", "New on Y"), kit.button(L("Y öffnen", "Open Y"), { small: true, key: `${TAB}/channel/y`, onClick: () => openY(false) })),
        posts.length ? h("div", { class: "shb-feed shb-scroll" }, posts.map(postTile)) : inline("Noch keine Beiträge.", "No posts yet."),
      ],
    });
  }

  // ---- YouTube

  function youtubeCards(v) {
    return [videosCard(v, 4), topCard(v, "youtube", L("Grösste Kanäle", "Biggest channels"))];
  }

  // ---- videos: thumbnails

  const dollars = (n) => "$" + compact(n);
  const meFace = (v, cls) => face(v.me.kind === "club" ? { kind: "club", name: v.me.name, logo: v.me.logo } : { kind: "player", id: v.me.id, name: v.me.name, handle: v.me.handle }, cls);

  let nickMetrics;
  const headlineFont = ctx.ui.asset?.("fonts/Montserrat-ExtraBold.ttf");
  const headlineStyle = '800 100px "Socials Montserrat", Arial, sans-serif';
  let titleMetrics;
  function fitHeadline(label, title) {
    const text = (title || "").trim().replace(/\s+/g, " ").toUpperCase();
    label.textContent = text;
    if (!text) return;
    if (!titleMetrics) {
      titleMetrics = label.ownerDocument.createElement("canvas").getContext("2d");
      titleMetrics.font = headlineStyle;
    }
    const fonts = label.ownerDocument.fonts;
    if (headlineFont && fonts && !fonts.check(headlineStyle)) {
      fonts.load(headlineStyle).then(() => {
        if (label.isConnected && fonts.check(headlineStyle)) fitHeadline(label, label.textContent);
      }, () => {}); // Keep the measured Arial fallback if the font is unavailable.
    }
    // Measure in em so one layout scales from channel cards to the upload dialog.
    const height = label.classList.contains("with-logo") ? 12 : 18;
    const words = text.split(" ").map((word) => titleMetrics.measureText(word).width / 100);
    const space = titleMetrics.measureText(" ").width / 100;
    for (let size = 12; size >= 1; size -= 0.25) {
      let lines = 1;
      let used = 0;
      const limit = 83 / size;
      for (const width of words) {
        if (used && used + space + width > limit) {
          lines++;
          used = 0;
        }
        lines += Math.ceil(width / limit) - 1;
        used = width > limit ? limit : used + (used ? space : 0) + width;
      }
      if (lines * size <= height) {
        label.style.fontSize = size + "cqw";
        break;
      }
    }
  }

  function artwork(cover, title) {
    const art = h("div", { class: "shb-art" }, ctx.ui.picture("socials/" + cover.image + ".jpg"));
    const names = cover.names || [];
    const logoSrc = cover.logo && ctx.game.get("logoSrc");
    if (typeof logoSrc === "function") {
      const src = logoSrc(cover.logo);
      if (src) art.append(h("img", { class: "shb-emblem", src, alt: "" }));
    }
    if (cover.rankIcon) {
      const badge = ctx.ui.picture("ranks/rl/" + cover.rankIcon + ".png", { className: "shb-lobby-badge rank-" + names.length });
      if (badge) art.append(names.length === 2 ? h("div", { class: "shb-duo-layer" }, badge) : badge);
    }
    const headline = h("div", { class: "shb-headline" + (cover.logo || cover.rankIcons || (cover.rankIcon && names.length === 3) ? " with-logo" : "") });
    fitHeadline(headline, title);
    art.append(headline);
    // Plate centres measured on the supplied 16:9 templates.
    const plates = [null, [57.2, 38, 50], [50, 25, 31.8, 68.2], [51.5, 23, 20.5, 50, 79.5]];
    names.forEach((nickname, i) => {
      const name = nickname.toUpperCase();
      const [top, width, ...centres] = plates[names.length];
      if (cover.rankIcons?.[i]) {
        const badge = ctx.ui.picture("ranks/rl/" + cover.rankIcons[i] + ".png", { className: "shb-lobby-badge shb-personal-rank" });
        if (badge) {
          badge.style.left = centres[i] + "%";
          art.append(badge);
        }
      }
      const label = h("span", { class: "shb-nick" }, name);
      label.style.left = centres[i] + "%";
      label.style.top = top + "%";
      label.style.maxWidth = width + "%";
      if (!nickMetrics) {
        nickMetrics = label.ownerDocument.createElement("canvas").getContext("2d");
        nickMetrics.font = "800 100px Arial, sans-serif";
      }
      const em = nickMetrics.measureText(name).width / 100;
      label.style.fontSize = Math.min(names.length === 1 ? 5 : 3.8, (width - 1) / em) + "cqw";
      art.append(label);
    });
    return art;
  }

  function thumb(v, video, big) {
    return h(
      "div",
      { class: ["shb-thumb", `shb-cat-${video.cat || "gameplay"}`, big && "big"] },
      video.cover && ctx.ui.picture ? artwork(video.cover, video.title) : h("div", { class: "shb-thumb-glow" }, meFace(v, "xl"), h("div", { class: "shb-thumb-title" }, video.title || "")),
      video.duration ? h("span", { class: "shb-thumb-time" }, video.duration) : null,
      video.trending ? h("span", { class: "shb-thumb-new shb-thumb-trend" }, t("TRENDS", "TRENDING")) : video.fresh ? h("span", { class: "shb-thumb-new" }, t("NEU", "NEW")) : null
    );
  }
  function videoTile(v, video) {
    return h(
      "button",
      { class: "shb-vid", "data-focus-key": `${TAB}/video/${video.id}`, onclick: () => nav.open("video", { id: video.id }) },
      thumb(v, video),
      h("b", { class: "shb-vid-title" }, video.title),
      h("span", { class: "shb-dim" }, t("{n} Aufrufe", "{n} views", { n: compact(video.views) }), " · ", ago(video.date))
    );
  }
  /** your videos: on the home view one row (limit) with "Show all", on the channel page all of them (own) */
  function videosCard(v, limit, own) {
    const all = v.youtube.list || [];
    const list = limit ? all.slice(0, limit) : all;
    const right = own
      ? kit.button(L("Video hochladen", "Upload video"), { small: true, icon: "play", key: `${TAB}/upload-first`, onClick: () => nav.open("upload", {}) })
      : limit && all.length > limit
        ? kit.button(L("Alle anzeigen", "Show all"), { small: true, key: `${TAB}/videos/all`, onClick: () => nav.open("channel", { id: "youtube" }) })
        : null;
    return kit.card({
      className: own ? "shb-videos shb-fill" : "shb-videos",
      body: [
        cardHead("youtube", L("Deine Videos", "Your videos"), right),
        list.length
          ? h("div", { class: ["shb-vids", own && "shb-scroll"] }, list.map((x) => videoTile(v, x)))
          : inline("Noch keine Videos. Lade dein erstes hoch: deine letzten Games, ein Tutorial oder dein eigenes.", "No videos yet. Upload your first one: your latest games, a tutorial or your own."),
      ],
    });
  }

  // ---- Twitch: the stream picture, the live card, past streams

  function twitchCards(v) {
    return [v.twitch.live ? liveCard(v) : streamsCard(v, 4), topCard(v, "twitch", L("Grösste Streamer", "Biggest streamers"))];
  }

  function stage(v, live, big) {
    return h(
      "div",
      { class: ["shb-stage", big && "big"] },
      h("div", { class: "shb-stage-arena" }),
      meFace(v, "xl"),
      live ? h("span", { class: "shb-live-badge" }, h("i", null), "LIVE") : h("span", { class: "shb-live-badge off" }, t("OFFLINE", "OFFLINE")),
      live ? h("span", { class: "shb-stage-viewers", "data-live": "viewers" }, t("{n} Zuschauer", "{n} viewers", { n: compact(live.viewers) })) : null,
      live && live.games ? h("span", { class: "shb-stage-score" }, t("{n} Spiele · {w} Siege", "{n} games · {w} wins", { n: live.games, w: live.wins })) : null
    );
  }
  function liveCard(v) {
    const live = v.twitch.live;
    return kit.card({
      className: "shb-livecard",
      key: `${TAB}/livecard`,
      onClick: () => nav.open("stream", {}),
      body: [
        stage(v, live),
        h(
          "div",
          { class: "shb-livecard-text" },
          h("b", null, live.title),
          h("span", { class: "shb-dim" }, t("{n} Zuschauer · +{f} Follower · +{s} Abos", "{n} viewers · +{f} followers · +{s} subs", { n: compact(live.viewers), f: live.follows, s: live.subs }))
        ),
      ],
    });
  }
  function streamRow(x) {
    return h(
      "div",
      { class: "shb-stream-row" },
      h("div", { class: "shb-rank-name" }, h("b", null, x.title), h("span", { class: "shb-dim" }, ago(x.date), " · ", t("{n} Spiele, {w} Siege", "{n} games, {w} wins", { n: x.games, w: x.wins }), x.raided ? ` · ${t("Raid zu {n}", "raided {n}", { n: x.raided.name })}` : "")),
      h("span", { class: "shb-dim" }, t("Spitze {n}", "peak {n}", { n: compact(x.peak) })),
      h("b", { class: "num" }, "+" + compact(x.follows))
    );
  }
  /** your last streams: a few on the home view (limit), more on the channel page (own) */
  function streamsCard(v, limit, own) {
    const all = v.twitch.last || [];
    const list = all.slice(0, limit || 10);
    const live = !!v.twitch.live;
    const right = own
      ? kit.button(live ? L("Zum Stream", "To the stream") : L("Stream starten", "Start stream"), { small: true, icon: "pulse", key: `${TAB}/golive-first`, onClick: () => nav.open(live ? "stream" : "golive", {}) })
      : all.length > list.length
        ? kit.button(L("Alle anzeigen", "Show all"), { small: true, key: `${TAB}/streams/all`, onClick: () => nav.open("channel", { id: "twitch" }) })
        : null;
    return kit.card({
      className: own ? "shb-fill" : "",
      body: [
        cardHead("twitch", L("Letzte Streams", "Last streams"), right),
        list.length
          ? h("div", { class: "shb-scroll" }, list.map(streamRow))
          : inline("Noch keine Streams. Geh live, bevor du spielst: der Chat schaut deine Spiele mit und reagiert auf jedes Tor.", "No streams yet. Go live before you play: the chat watches your games and reacts to every goal."),
      ],
    });
  }

  /** the biggest channels of one platform */
  function topCard(v, id, title) {
    const rows = (v.top && v.top[id]) || [];
    return kit.card({
      className: "shb-fill",
      body: [cardHead(id, title), rows.length ? h("div", { class: "shb-scroll" }, rows.map((r) => rankLine(r, id))) : inline("Noch niemand auf dieser Plattform.", "Nobody on this platform yet.")],
    });
  }

  // ---- you: your face, your three channels as rows, the social media manager as one row

  function profileCard(v) {
    const me = v.me;
    const onY = platform === "y";
    return kit.card({
      className: "shb-profile",
      body: [
        h(
          "button",
          { class: "shb-profile-id", "data-focus-key": `${TAB}/profile`, onclick: () => (onY ? openY(false) : nav.open("channel", { id: platform })) },
          meFace(v, "lg"),
          h(
            "div",
            { class: "shb-profile-name" },
            h("b", null, me.name, check(me.verified)),
            h("span", { class: "shb-dim" }, [`@${me.handle}`, me.club && me.kind === "player" ? me.club : null].filter(Boolean).join(" · "))
          ),
          ctx.icon ? h("span", { class: "shb-go" }, ctx.icon("chevron", 18)) : null
        ),
        h(
          "div",
          { class: "shb-reach" },
          reachRow("y", me.reach.y, L("Follower", "Followers")),
          reachRow("youtube", me.reach.youtube, L("Abonnenten", "Subscribers")),
          reachRow("twitch", me.reach.twitch, L("Follower", "Followers"))
        ),
        prRow(v),
      ],
    });
  }
  function reachRow(id, n, label) {
    return h(
      "div",
      { class: ["shb-reach-row", id === platform && "on"] },
      mark(id),
      h("span", { class: "shb-reach-l" }, (PLATFORMS.find((p) => p.id === id) || {}).name, h("small", null, ctx.t(label))),
      h("b", { class: "num" }, compact(n))
    );
  }

  // ---- All channels

  /** one ranked channel: place, face, name, its reach (by one platform, or all together) */
  function rankLine(r, by) {
    const sub = r.kind === "player" ? r.team || t("Ohne Team", "Free agent") : r.kind === "creator" ? `@${r.handle || ""}` : t("Club", "Club");
    return h(
      "div",
      { class: ["shb-rank", r.me && "me"] },
      h("span", { class: "shb-rank-n num" }, String(r.rank)),
      face(r, "sm"),
      h("div", { class: "shb-rank-name" }, h("b", null, r.name, check(r.verified)), h("span", { class: "shb-dim" }, sub)),
      h("b", { class: "shb-rank-num num" }, compact(by && by !== "total" ? r.reach[by] : r.total))
    );
  }

  function rankingCard(v) {
    const set = v.ranking[rankKind] || { rows: [] };
    return kit.card({
      className: "shb-ranking shb-fill",
      body: [
        cardHead(null, L("Alle Kanäle", "All channels"), kit.button(L("Alle anzeigen", "Show all"), { small: true, key: `${TAB}/ranking/all`, onClick: () => nav.open("ranking", { kind: rankKind }) })),
        kit.pills({
          items: RANKS,
          value: rankKind,
          key: `${TAB}/ranks`,
          onSelect: (id) => {
            rankKind = id;
            redraw();
          },
        }),
        h("div", { class: "shb-scroll" }, set.rows.length ? set.rows.map((r) => rankLine(r, "total")) : inline("Keine Einträge.", "No entries.")),
        set.mine ? h("div", { class: "shb-mine" }, rankLine(set.mine, "total")) : null,
      ],
    });
  }

  // ---- the social media manager: one row in your card; his posts on a page of their own

  const TIER_NAMES = ["I", "II", "III"];
  /** one system: he is hired, paid and let go in the staff (the club's or your own) */
  const toStaff = (v) => (v.career === "manager" ? ctx.ui.select("staff.overview") : ctx.events.emit("player-staff:open", { role: "social" }));
  const staffOff = (v) =>
    v.career === "manager" ? t("Dafür muss das Plugin Staff eingeschaltet sein.", "The Staff plugin needs to be on for that.") : t("Dafür muss das Plugin Staff (Spieler) eingeschaltet sein.", "The Staff (player) plugin needs to be on for that.");

  function prRow(v) {
    const pr = v.pr;
    if (!pr) return null;
    const who = pr.who;
    const title = L("Social-Media-Manager", "Social media manager");
    if (who) {
      const last = pr.log[0] ? pr.log[0].text : t("postet, sobald etwas passiert", "posts once something happens");
      return kit.row({ title, text: `${who.name} · ${t("Stufe", "Tier")} ${TIER_NAMES[who.tier - 1]} · ${last}`, key: `${TAB}/pr`, className: "shb-pr-row", onClick: () => nav.open("pr", {}) });
    }
    const none = v.career === "manager" ? t("Keiner im Staff. Stell einen im Staff an.", "None on the staff. Hire one in the staff.") : t("Keiner in deinem Staff. Stell einen unter Team → Staff an.", "None on your staff. Hire one under Team → Staff.");
    return pr.staff
      ? kit.row({ title, text: none, key: `${TAB}/pr`, className: "shb-pr-row", onClick: () => toStaff(v) })
      : kit.row({ title, text: `${none} ${staffOff(v)}`, className: "shb-pr-row" });
  }

  function bigPr(body) {
    const v = cache;
    if (!v || !v.pr) return;
    const pr = v.pr;
    const who = pr.who;
    const tierText = (e) =>
      [
        t("Postet Ergebnisse, Titel, MVPs und Meilensteine", "Posts results, titles, MVPs and milestones"),
        t("Kanäle wachsen {n} % schneller", "Channels grow {n} % faster", { n: Math.round(e.reach * 100) }),
        e.announce ? t("kündigt Videos und Streams an (mehr Aufrufe und Zuschauer)", "announces videos and streams (more views and viewers)") : null,
        e.calm ? t("beruhigt die Fans nach Niederlagen", "calms the fans after defeats") : null,
      ].filter(Boolean);
    const staffButton = (label, gold) =>
      pr.staff ? kit.button(label, { kind: gold ? "gold" : undefined, small: !gold, key: `${TAB}/to-staff`, onClick: () => toStaff(v) }) : h("p", { class: "shb-dim" }, staffOff(v));

    const left = h("div", { class: "shb-col" });
    const right = h("div", { class: "shb-col" });
    body.append(h("div", { class: "shb-root shb-prpage" }, left, right));
    if (who) {
      left.append(
        kit.card({
          title: `${who.name} · ${t("Stufe", "Tier")} ${TIER_NAMES[who.tier - 1]}`,
          body: [
            h("ul", { class: "shb-pr-list" }, tierText({ reach: who.reach, announce: who.tier >= 2, calm: who.tier >= 3 }).map((x) => h("li", null, x))),
            h(
              "p",
              { class: "shb-dim" },
              v.career === "manager"
                ? t("Ein Mitglied deines Staffs; Lohn und Stufe verwaltest du im Staff.", "A member of your staff; wage and tier are managed in the staff.")
                : t("Ein Mitglied deines Staffs: Lohn ({w} pro Woche), Gespräche und Entlassen unter Team → Staff.", "A member of your staff: wage ({w} a week), talks and letting go under Team → Staff.", { w: dollars(who.wage || 0) })
            ),
            staffButton(L("Im Staff ansehen", "View in the staff"), false),
          ],
        })
      );
    } else {
      left.append(
        kit.card({
          title: L("Kein Social-Media-Manager", "No social media manager"),
          body: [
            h(
              "p",
              { class: "shb-dim" },
              v.career === "manager"
                ? t("Stell im Staff einen Social-Media-Manager an. Er postet für den Club auf Y und lässt YouTube und Twitch des Clubs wachsen.", "Hire a social media manager in the staff. He posts for the club on Y and grows the club's YouTube and Twitch.")
                : t("Stell unter Team → Staff einen Social-Media-Manager an, wie deinen Coach oder Physio. Er postet für dich auf Y und lässt deine Kanäle wachsen.", "Hire a social media manager under Team → Staff, like your coach or physio. He posts for you on Y and grows your channels.")
            ),
            (pr.tiers || []).length ? h("ul", { class: "shb-pr-list" }, pr.tiers.map((e, i) => h("li", null, `${t("Stufe", "Tier")} ${TIER_NAMES[i]}: ${tierText(e).slice(1).join(", ")}`))) : null,
            staffButton(L("Zum Staff", "To the staff"), true),
          ],
        })
      );
    }
    if ((pr.kinds || []).length) {
      left.append(
        kit.card({
          title: L("Was er postet", "What he posts"),
          body: pr.kinds.map((k) =>
            h(
              "div",
              { class: ["shb-pr-kind", !k.works && "off"] },
              kit.toggle({ value: k.on, key: `${TAB}/pr-kind/${k.id}`, label: k.name, onChange: (on) => void ctx.invoke("pr.prefs", { id: k.id, on }).then(() => load().then((f) => f && (cache = f))) }),
              h("span", null, k.name),
              !k.works ? h("span", { class: "shb-faint" }, t("ab Stufe {n}", "from tier {n}", { n: TIER_NAMES[k.tier - 1] })) : null
            )
          ),
        })
      );
    }
    right.append(
      kit.card({
        className: "shb-fill",
        body: [
          cardHead(null, L("Seine letzten Posts", "His last posts")),
          pr.log.length
            ? h("div", { class: "shb-scroll" }, pr.log.map((x) => h("div", { class: "shb-stream-row" }, h("div", { class: "shb-rank-name" }, h("span", null, x.text), h("span", { class: "shb-dim" }, ago(x.date))))))
            : inline("Noch keine Posts. Er postet, sobald etwas passiert.", "No posts yet. He posts once something happens."),
        ],
      })
    );
  }

  // ------------------------------------------------------------------ the big views (sub-pages)

  async function bigRanking(body, params, api) {
    let kind = params.kind || "players";
    let by = "total";
    const box = h("div", { class: "shb-big" });
    body.append(box);
    const draw = async () => {
      const v = await load({ limit: 50, by });
      if (!box.isConnected) return;
      ctx.dom.keepFocus(box, () => {
        box.textContent = "";
        if (!v) {
          box.append(inline("Gerade nicht verfügbar.", "Not available right now."));
          return;
        }
        const set = v.ranking[kind] || { rows: [] };
        // players / clubs / creators: the page's switch, in the head like Ranked's modes; the platform filter below
        head(api, {
          center: kit.pills({ items: RANKS, value: kind, key: `${TAB}/big/kind`, className: "shb-switch", onSelect: (id) => ((kind = id), draw()) }),
          sub: t("{n} Kanäle", "{n} channels", { n: set.count }),
        });
        box.append(
          kit.pills({
            items: [{ id: "total", title: L("Gesamt", "Total") }].concat(PLATFORMS.map((p) => ({ id: p.id, title: p.name }))),
            value: by,
            key: `${TAB}/big/by`,
            onSelect: (id) => ((by = id), draw()),
          }),
          kit.card({
            className: "shb-list shb-biglist",
            body: [
              h("div", { class: "shb-scroll" }, set.rows.length ? set.rows.map((r) => rankLine(r, by)) : inline("Keine Einträge.", "No entries.")),
              set.mine ? h("div", { class: "shb-mine" }, rankLine(set.mine, by)) : null,
            ],
          })
        );
      });
      ensureFocus();
    };
    await draw();
  }

  function bigChannel(body, params, api) {
    const v = cache;
    const id = params.id === "twitch" ? "twitch" : "youtube";
    if (!v) return;
    head(api, { sub: [`@${v.me.handle}`, v.me.club && v.me.kind === "player" ? v.me.club : null].filter(Boolean).join(" · ") });
    const rows =
      id === "youtube"
        ? [
            [L("Abonnenten", "Subscribers"), compact(v.youtube.subs)],
            [L("Aufrufe", "Views"), compact(v.youtube.views)],
            [L("Videos", "Videos"), compact(v.youtube.videos)],
            [L("Verdient", "Earned"), dollars(v.youtube.earned)],
            v.youtube.unpaid ? [L("Diesen Monat", "This month"), "+" + dollars(v.youtube.unpaid)] : null,
          ]
        : [
            [L("Follower", "Followers"), compact(v.twitch.followers)],
            [L("Abos", "Subs"), compact(v.twitch.subs)],
            [L("Streams", "Streams"), compact(v.twitch.streams)],
            [L("Verdient", "Earned"), dollars(v.twitch.earned)],
            v.twitch.unpaid ? [L("Diesen Monat", "This month"), "+" + dollars(v.twitch.unpaid)] : null,
          ];
    body.append(
      h(
        "div",
        { class: "shb-root" },
        h("div", { class: "shb-col" }, id === "youtube" ? videosCard(v, 0, true) : streamsCard(v, 10, true)),
        h(
          "div",
          { class: "shb-col" },
          kit.card({ body: [cardHead(id, L("Dein Kanal", "Your channel")), kit.kv(rows)] }),
          id === "youtube" ? analyticsCard(v) : null,
          topCard(v, id, id === "youtube" ? L("Grösste Kanäle", "Biggest channels") : L("Grösste Streamer", "Biggest streamers"))
        )
      )
    );
  }

  /** m:ss from seconds */
  const clock = (sec) => `${Math.floor((Number(sec) || 0) / 60)}:${String(Math.round(Number(sec) || 0) % 60).padStart(2, "0")}`;
  /** 0.054 -> "5.4%" (a point in German too: Swiss style) */
  const percent = (x, digits = 1) => `${Math.round((Number(x) || 0) * 100 * 10 ** digits) / 10 ** digits}%`;

  /** YouTube's analytics, simple: the channel's numbers and the views of the newest videos as bars */
  function analyticsCard(v) {
    const a = v.youtube.analytics;
    if (!a || !a.rows || !a.rows.length) return kit.card({ body: [cardHead(null, L("Analytics", "Analytics")), inline("Die Zahlen kommen mit deinem ersten Video.", "The numbers come with your first video.")] });
    const top = Math.max(1, ...a.rows.map((r) => r.views));
    return kit.card({
      className: "shb-analytics",
      body: [
        cardHead(null, L("Analytics", "Analytics")),
        kit.kv([
          [L("Ø Wiedergabedauer", "Avg. view duration"), clock(a.avd)],
          [L("Klickrate", "Click rate"), percent(a.ctr)],
          [L("Impressionen", "Impressions"), compact(a.impressions)],
          [L("Gewonnene Abos", "Subscribers gained"), "+" + compact(a.subs)],
          [L("Like-Anteil", "Like ratio"), percent(a.likeRatio, 0)],
          a.best ? [L("Bestes Video", "Best video"), h("span", { class: "shb-best", title: a.best.title }, `${a.best.title} · ${compact(a.best.views)}`)] : null,
        ].filter(Boolean)),
        kit.title(L("Aufrufe pro Video", "Views per video")),
        h(
          "div",
          { class: "shb-bars" },
          a.rows.map((r) =>
            h(
              "div",
              { class: "shb-bar-row", "data-focus-key": `${TAB}/stat/${r.id}`, onclick: () => nav.open("video", { id: r.id }) },
              h("span", { class: "shb-bar-title" }, r.title),
              h("span", { class: "shb-bar" }, h("i", { style: `width:${Math.max(2, Math.round((r.views / top) * 100))}%` })),
              h("span", { class: "shb-faint num" }, compact(r.views))
            )
          )
        ),
      ],
    });
  }

  // ---- collabs: ask someone of the career for a video together

  const KIND_NAME = { pro: L("Pro", "Pro"), creator: L("Creator", "Creator") };
  const CHANCE = { likely: L("sagt wohl zu", "likely yes"), maybe: L("vielleicht", "maybe"), unlikely: L("eher nicht", "unlikely") };
  async function bigCollab(body, api) {
    const box = h("div", { class: "shb-big" });
    body.append(box);
    head(api, { sub: t("Ein Video zusammen bringt beide Publikum. Wer zusagt, hängt von eurer Beziehung und seiner Grösse ab.", "A video together brings both audiences. Who says yes depends on your relation and their size.") });
    let busy = false;
    async function draw() {
      let r = null;
      try {
        r = await ctx.invoke("yt.collabs", {});
      } catch (e) {
        r = null;
      }
      if (!box.isConnected) return;
      ctx.dom.keepFocus(box, () => {
        box.textContent = "";
        if (!r || !r.ok || !r.list.length) {
          box.append(kit.empty({ size: "inline", text: t("Gerade niemand verfügbar.", "Nobody available right now.") }));
          return;
        }
        const row = (x) =>
          kit.row({
            key: `${TAB}/collab/${x.key}`,
            title: x.name,
            text: [t(KIND_NAME[x.kind].de, KIND_NAME[x.kind].en), x.mate ? t("Teamkollege", "Team-mate") : x.team, t("{n} Abos", "{n} subs", { n: compact(x.size) }), x.relation ? t("Beziehung {n}", "Relation {n}", { n: x.relation > 0 ? "+" + x.relation : x.relation }) : null].filter(Boolean).join(" · "),
            right: x.accepted
              ? kit.chip(t("Zugesagt", "Said yes"), "ok")
              : x.wait
                ? kit.chip(t("Abgesagt · {n} T.", "Said no · {n} d", { n: x.wait }), "bad")
                : h("span", { class: "shb-collab-right" }, kit.chip(t(CHANCE[x.word].de, CHANCE[x.word].en), x.word === "likely" ? "ok" : x.word === "maybe" ? "warn" : "bad"), kit.button(L("Anfragen", "Ask"), { small: true, key: `${TAB}/ask/${x.key}`, onClick: () => void ask(x) })),
          });
        const pros = r.list.filter((x) => x.kind === "pro");
        const creators = r.list.filter((x) => x.kind === "creator");
        if (pros.length) box.append(kit.list(pros.map(row), { title: L("Pros", "Pros") }));
        if (creators.length) box.append(kit.list(creators.map(row), { title: L("Creator", "Creators") }));
      });
      ensureFocus();
    }
    async function ask(x) {
      if (busy) return;
      busy = true;
      try {
        const r = await ctx.invoke("yt.ask", { key: x.key });
        if (!r || !r.ok) ctx.ui.toast((r && r.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
        else if (r.yes) {
          ctx.ui.toast(t("{name} ist dabei! Das nächste Video macht ihr zusammen.", "{name} is in! You make the next video together.", { name: r.name }));
          const fresh = await load();
          if (fresh) setCache(fresh);
          nav.back();
          return;
        } else ctx.ui.toast(t("{name} hat abgesagt.", "{name} said no.", { name: r.name }));
        await draw();
      } catch (e) {
        ctx.ui.toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
      } finally {
        busy = false;
      }
    }
    await draw();
  }

  // ---- upload

  async function reloadGame() {
    try {
      const api = window.hub;
      if (api && typeof api.getState === "function") ctx.game.set("S", await api.getState());
      ctx.game.render();
    } catch (e) {
      ctx.log.warn("could not refresh the game state:", e);
    }
  }

  function bigUpload(body, api) {
    const v = cache;
    if (!v) return;
    const yt = v.youtube;
    // the form outlives a visit to the collab page (it is dropped after an upload)
    if (!uploadForm || !(yt.presets || []).some((p) => p.id === uploadForm.preset && p.ok)) {
      uploadForm = { preset: null, pick: null, title: "", cat: "gameplay", background: null, announce: true };
      const first = (yt.presets || []).find((p) => p.ok && p.id !== "custom");
      if (first) uploadForm.preset = first.id;
    }
    const form = uploadForm;
    let previewTitle = "";
    let busy = false;
    const box = h("div", { class: "shb-big shb-upload" });
    body.append(box);

    const preset = () => (yt.presets || []).find((p) => p.id === form.preset) || null;
    async function preview() {
      const p = preset();
      if (!p) return;
      if (p.id === "custom") previewTitle = form.title;
      else {
        try {
          const r = await ctx.invoke("yt.preview", { preset: p.id, pick: form.pick });
          previewTitle = (r && r.ok && r.title) || "";
        } catch (e) {
          previewTitle = "";
        }
      }
      draw();
    }
    function choose(id) {
      form.preset = id;
      const p = preset();
      form.pick = p && p.options && p.options.length ? String(p.options[0].id) : null;
      void preview();
    }
    async function send() {
      if (busy) return;
      busy = true;
      try {
        const r = await ctx.invoke("yt.upload", { preset: form.preset, pick: form.pick, title: form.title, cat: form.cat, background: form.background, announce: form.announce });
        if (!r || !r.ok) {
          ctx.ui.toast((r && r.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
          return;
        }
        uploadForm = null;
        ctx.ui.toast(t("Video ist online: {t}", "Video is up: {t}", { t: r.video.title }));
        const fresh = await load();
        if (fresh) setCache(fresh);
        void reloadGame();
        nav.back();
        nav.open("video", { id: r.video.id });
      } catch (e) {
        ctx.ui.toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
      } finally {
        busy = false;
      }
    }

    async function dropCollab() {
      try {
        await ctx.invoke("yt.uncollab", {});
        const fresh = await load();
        if (fresh) setCache(fresh);
        yt.collab = null;
        void preview();
      } catch (e) {
        ctx.ui.toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
      }
    }
    function draw() {
      if (!box.isConnected) return;
      const p = preset();
      ctx.dom.keepFocus(box, () => {
        box.textContent = "";
        // the page's state, one line in the head
        head(api, { sub: yt.canUpload ? t("Ein Video pro Tag. Drehen und Schneiden kosten etwas Energie.", "One video a day. Filming and editing cost a little energy.") : t("Heute ist schon ein Video online. Morgen kannst du das nächste hochladen.", "A video went up today already. You can upload the next one tomorrow.") });
        box.append(
          kit.title(L("1. Was für ein Video?", "1. What kind of video?")),
          h(
            "div",
            { class: "shb-presets" },
            (yt.presets || []).map((x) =>
              h(
                "button",
                {
                  class: ["shb-preset", x.id === form.preset && "active", !x.ok && "locked"],
                  "data-focus-key": `${TAB}/preset/${x.id}`,
                  disabled: x.ok ? null : true,
                  title: x.need || null,
                  onclick: () => x.ok && choose(x.id),
                },
                ctx.icon(x.icon || "play"),
                h("b", null, x.name),
                x.ok ? null : h("small", null, x.need)
              )
            )
          )
        );
        if (p && p.options && p.options.length) {
          box.append(
            kit.title(p.pick === "mechanic" ? L("2. Welche Technik?", "2. Which mechanic?") : p.pick === "rival" ? L("2. Welcher Rivale?", "2. Which rival?") : L("2. Welcher Spieler?", "2. Which player?")),
            kit.pills({ items: p.options.map((o) => ({ id: String(o.id), title: o.name })), value: form.pick, key: `${TAB}/pick`, onSelect: (id) => ((form.pick = id), void preview()) })
          );
        }
        if (p && p.id === "custom") {
          box.append(
            kit.title(L("2. Titel und Art", "2. Title and kind")),
            kit.input({ value: form.title, placeholder: L("Titel deines Videos", "Your video's title"), maxLength: 80, key: `${TAB}/title`, onInput: (val) => {
              form.title = val;
              const headline = box.querySelector(".shb-headline");
              if (headline) fitHeadline(headline, val);
            }, onChange: () => void preview() }),
            kit.pills({
              items: [
                { id: "gameplay", title: L("Gameplay", "Gameplay") },
                { id: "tutorial", title: L("Tutorial", "Tutorial") },
                { id: "vlog", title: L("Vlog", "Vlog") },
                { id: "question", title: L("Talk", "Talk") },
              ],
              value: form.cat,
              key: `${TAB}/cat`,
              onSelect: (id) => ((form.cat = id), (form.background = null), draw()),
            })
          );
        }
        const canSwitch = p?.id === "custom" && ["vlog", "question"].includes(form.cat);
        const background = form.background || form.cat;
        const shown = { cover: p?.id === "custom" ? yt.customCovers?.[background] : p?.cover, title: p?.id === "custom" ? form.title : previewTitle, cat: p ? (p.id === "custom" ? form.cat : p.cat) : "gameplay", duration: "", fresh: false };
        box.append(
          kit.title(L("Vorschau", "Preview")),
          h(
            "div",
            { class: "shb-upload-row" },
            thumb(v, shown, true),
            h(
              "div",
              { class: "shb-upload-side" },
              h("b", { class: "shb-upload-title" }, shown.title || t("Wähle oben ein Video.", "Pick a video above.")),
              canSwitch ? kit.button(
                background === "vlog" ? L("Naturfoto wählen", "Use real-life photo") : L("Rocket-League-Arena wählen", "Use Rocket League arena"),
                { small: true, key: `${TAB}/background`, onClick: () => {
                  form.background = background === "vlog" ? "question" : "vlog";
                  draw();
                } }
              ) : null,
              yt.collab
                ? h(
                    "div",
                    { class: "shb-collab-now" },
                    h("span", null, t("Collab mit {name}", "Collab with {name}", { name: yt.collab.name })),
                    kit.button(L("Entfernen", "Remove"), { small: true, kind: "ghost", key: `${TAB}/uncollab`, onClick: () => void dropCollab() })
                  )
                : kit.button(L("Collab-Partner suchen", "Find a collab partner"), { small: true, icon: "users", key: `${TAB}/collab`, onClick: () => nav.open("collab", {}) }),
              h(
                "label",
                { class: "shb-announce" },
                kit.toggle({ value: form.announce, key: `${TAB}/announce`, label: L("Auf Y ankündigen", "Announce on Y"), onChange: (on) => (form.announce = on) }),
                h("span", null, t("Auf Y ankündigen (mehr Aufrufe)", "Announce on Y (more views)"))
              ),
              kit.button(L("Hochladen", "Upload"), { kind: "gold", icon: "play", key: `${TAB}/send`, disabled: !yt.canUpload || !p || !p.ok, onClick: () => void send() })
            )
          )
        );
      });
      ensureFocus();
    }
    draw();
    void preview();
  }

  // ---- Twitch: go live

  function bigGoLive(body) {
    const v = cache;
    if (!v) return;
    if (v.twitch.live) {
      body.append(h("div", { class: "shb-upload-side" }, inline("Du bist schon live.", "You are live already."), kit.button(L("Zum Stream", "To the stream"), { kind: "gold", key: `${TAB}/to-stream`, onClick: () => (nav.back(), nav.open("stream", {})) })));
      return;
    }
    const form = { title: "" };
    let busy = false;
    async function go() {
      if (busy) return;
      busy = true;
      try {
        const r = await ctx.invoke("tw.live", { title: form.title });
        if (!r || !r.ok) {
          ctx.ui.toast((r && r.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
          return;
        }
        const fresh = await load();
        if (fresh) setCache(fresh);
        ctx.ui.update();
        nav.back();
        nav.open("stream", {});
      } finally {
        busy = false;
      }
    }
    body.append(
      h(
        "div",
        { class: "shb-big shb-upload" },
        h(
          "div",
          { class: "shb-upload-row" },
          stage(v, null, true),
          h(
            "div",
            { class: "shb-upload-side" },
            h("b", { class: "shb-upload-title" }, t("Live gehen", "Go live")),
            kit.input({ value: "", placeholder: L("Titel des Streams (leer: einer wird gewählt)", "Stream title (empty: one is picked)"), maxLength: 80, key: `${TAB}/stream-title`, onInput: (val) => (form.title = val) }),
            h(
              "span",
              { class: "shb-dim" },
              t(
                "Der Stream läuft, bis du ihn beendest, sonst bis zum Tag nach einem Spiel. Der Chat schaut jedes Spiel deines Teams und deine Ranked-Spiele mit und reagiert darauf: Tore, Rückstände, Comebacks, Verlängerung. Mehr Zuschauer, mehr Chat. Streamen kostet etwas Energie.",
                "The stream runs until you end it, else until the day after a game. The chat watches every game of your team and your ranked games and reacts: goals, deficits, comebacks, overtime. More viewers, more chat. Streaming costs a little energy."
              )
            ),
            kit.button(L("Live gehen", "Go live"), { kind: "gold", icon: "pulse", key: `${TAB}/go`, onClick: () => void go() })
          )
        )
      )
    );
  }

  // ---- Twitch: the streamer view (the picture left, the chat right)

  /** the name colours of the chat, the same as in Rocket League (our BakkesMod plugin picks them by name too) */
  const NAME_COLORS = ["#ff7a7a", "#ffb35c", "#f5d76e", "#7ee07e", "#5cd6c9", "#6fb3ff", "#b18cff", "#ff8fd1"];
  function nameColor(name) {
    const bytes = new TextEncoder().encode(String(name || ""));
    let x = 0;
    for (const c of bytes) x = (Math.imul(x, 31) + c) >>> 0;
    return NAME_COLORS[x % NAME_COLORS.length];
  }
  const BADGE = {
    verified: { mark: "✓", title: () => t("Verifiziert", "Verified") },
    mod: { mark: "M", title: () => t("Moderator", "Moderator") },
    vip: { mark: "◆", title: () => "VIP" },
    sub: { mark: "★", title: () => t("Abonnent", "Subscriber") },
  };
  function chatLine(l) {
    if (!l.name) return h("div", { class: ["shb-chat-line", "sys", `k-${l.kind}`] }, l.text);
    const badges = (Array.isArray(l.badges) ? l.badges : []).filter((b) => BADGE[b]);
    return h(
      "div",
      { class: "shb-chat-line" },
      ...badges.map((b) => h("i", { class: ["shb-badge", `b-${b}`], title: BADGE[b].title() }, BADGE[b].mark)),
      h("b", { style: { color: nameColor(l.name) } }, l.name),
      ": ",
      h("span", null, l.text)
    );
  }

  // ---- where the chat stands in Rocket League (also for the menu inside Rocket League, RLC.creatorHub.spot)

  const SPOT = ctx.creatorHubSpot || (typeof require === "function" ? require("./spot") : null);
  const SPOT_NAME = {
    "top-left": L("Oben links", "Top left"),
    "top-center": L("Oben Mitte", "Top centre"),
    "top-right": L("Oben rechts", "Top right"),
    "middle-left": L("Mitte links", "Middle left"),
    "middle-right": L("Mitte rechts", "Middle right"),
    "bottom-left": L("Unten links", "Bottom left"),
    "bottom-center": L("Unten Mitte", "Bottom centre"),
    "bottom-right": L("Unten rechts", "Bottom right"),
  };
  /** what was just chosen, until the window's settings know it too */
  let spotSet = null;
  const spotNow = () => spotSet || SPOT.clean({ position: ctx.settings.get("overlayPosition"), x: ctx.settings.get("overlayX"), y: ctx.settings.get("overlayY") });
  async function moveSpot(to) {
    const mine = (spotSet = SPOT.clean({ ...spotNow(), ...to }));
    try {
      await ctx.invoke("overlay.move", mine);
      if (typeof RLC !== "undefined") await RLC.settings.describe();
    } catch (e) {
      ctx.log.warn("moving the stream chat failed:", e);
      ctx.ui.toast(t("Das hat nicht geklappt.", "That did not work."), "error");
    }
    if (spotSet === mine) spotSet = null;
  }
  /** the small screen while the mouse holds the chat: the page may be drawn again meanwhile, and takes this one back in */
  let held = null;
  /** a small Rocket League screen with the chat on it, to drag with the mouse; `moved` after each drop */
  function spotScreen(moved) {
    if (held) return held;
    const size = { small: 0.85, large: 1.2 }[ctx.settings.get("overlaySize")] || 1;
    const w = 0.23 * size;
    const hi = 0.24 * size;
    const chat = h("div", { class: "shb-spot-chat", style: { width: w * 100 + "%", height: hi * 100 + "%" } }, h("b", null, "LIVE"), h("i"), h("i"), h("i"));
    let from = null;
    let pos = null;
    const show = (p) => {
      pos = p;
      chat.style.left = p.x * 100 + "%";
      chat.style.top = p.y * 100 + "%";
    };
    const mouse = (e) => {
      const r = screen.getBoundingClientRect();
      return { x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1) };
    };
    const inside = (n, max) => Math.max(0, Math.min(max, n));
    const drag = (e) => {
      const m = mouse(e);
      show({ x: inside(m.x - from.x, 1 - w), y: inside(m.y - from.y, 1 - hi) });
    };
    const drop = () => {
      window.removeEventListener("pointermove", drag);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
      held = null;
      screen.classList.remove("drag");
      const to = SPOT.at(pos.x, pos.y, w, hi);
      show(SPOT.place(to, w, hi));
      void moveSpot(to);
      if (moved) moved();
    };
    const screen = h(
      "div",
      {
        class: "shb-spot",
        onpointerdown: (e) => {
          if (held || e.button) return;
          const m = mouse(e);
          // beside the chat: it comes to the mouse
          const on = m.x >= pos.x && m.x <= pos.x + w && m.y >= pos.y && m.y <= pos.y + hi;
          from = on ? { x: m.x - pos.x, y: m.y - pos.y } : { x: w / 2, y: hi / 2 };
          screen.classList.add("drag");
          held = screen;
          // on the window: the way of the mouse goes on outside the picture and while the page is drawn again
          window.addEventListener("pointermove", drag);
          window.addEventListener("pointerup", drop);
          window.addEventListener("pointercancel", drop);
          drag(e);
          e.preventDefault();
        },
      },
      chat
    );
    show(SPOT.place(spotNow(), w, hi));
    return screen;
  }
  function spotCard() {
    const inner = h("div", { class: "shb-spot-card" });
    const draw = () => {
      inner.textContent = "";
      inner.append(
        spotScreen(() => ctx.dom.keepFocus(inner, draw)),
        kit.pills({
          items: SPOT.POSITIONS.map((id) => ({ id, title: SPOT_NAME[id] })),
          value: spotNow().position,
          key: `${TAB}/spot`,
          onSelect: (id) => {
            void moveSpot({ position: id, x: 0, y: 0 });
            ctx.dom.keepFocus(inner, draw);
          },
        })
      );
    };
    draw();
    return kit.card({ title: L("Chat in Rocket League verschieben", "Move the chat in Rocket League"), body: [h("span", { class: "shb-dim" }, t("Zieh den Chat mit der Maus an seinen Platz oder wähl eine Stelle. Gilt sofort.", "Drag the chat to its place with the mouse or pick a position. Applies at once.")), inner] });
  }

  function bigStream(body) {
    const v = cache;
    if (!v) return;
    const box = h("div", { class: "shb-big" });
    body.append(box);
    let live = v.twitch.live;
    let since = 0;
    let raid = null;
    let timer = null;
    let ended = null;
    const chatBox = h("div", { class: "shb-chat-lines" });
    const stats = h("div", { class: "shb-stream-stats" });
    const picture = h("div", { class: "shb-stream-pic" });

    function drawStats() {
      if (!live) return;
      stats.textContent = "";
      stats.append(
        kit.stats([
          { label: L("Zuschauer", "Viewers"), value: compact(live.viewers) },
          { label: L("Spitze", "Peak"), value: compact(live.peak) },
          { label: L("Neue Follower", "New followers"), value: "+" + compact(live.follows) },
          { label: L("Neue Abos", "New subs"), value: "+" + compact(live.subs) },
        ])
      );
      picture.textContent = "";
      picture.append(stage(v, live, true), h("h2", { class: "shb-video-title" }, live.title));
    }
    function addLines(lines) {
      const atBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 40;
      for (const l of lines || []) {
        chatBox.append(chatLine(l));
        since = Math.max(since, l.id || 0);
      }
      while (chatBox.childNodes.length > 150) chatBox.removeChild(chatBox.firstChild);
      if (atBottom || !chatBox.scrollTop) chatBox.scrollTop = chatBox.scrollHeight;
    }
    async function poll() {
      if (!box.isConnected) return stop();
      try {
        const r = await ctx.invoke("tw.tick", { since });
        if (!box.isConnected) return stop();
        if (r && r.ok && r.live) {
          live = r.live;
          addLines(r.live.chat);
          drawStats();
        } else if (r && r.ok && !r.live && !ended) {
          stop();
          const fresh = await load();
          if (fresh) setCache(fresh);
          nav.back();
        }
      } catch (e) {
        ctx.log.warn("stream tick failed:", e);
      }
    }
    function stop() {
      if (timer) clearInterval(timer);
      timer = null;
    }
    async function end() {
      const r = await ctx.invoke("tw.end", { raid });
      if (!r || !r.ok) {
        ctx.ui.toast((r && r.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
        return;
      }
      stop();
      ended = r.summary;
      const fresh = await load();
      if (fresh) setCache(fresh);
      ctx.ui.update();
      drawEnded();
    }
    function drawEnded() {
      const s = ended;
      ctx.dom.keepFocus(box, () => {
        box.textContent = "";
        box.append(
          kit.card({
            title: t("Stream beendet: {t}", "Stream ended: {t}", { t: s.title }),
            body: [
              kit.stats([
                { label: L("Spiele", "Games"), value: `${s.games} (${s.wins} ${t("Siege", "wins")})` },
                { label: L("Spitze", "Peak"), value: compact(s.peak) },
                { label: L("Schnitt", "Average"), value: compact(s.avg) },
                { label: L("Neue Follower", "New followers"), value: "+" + compact(s.follows) },
                { label: L("Neue Abos", "New subs"), value: "+" + compact(s.subs) },
                { label: L("Einnahmen", "Revenue"), value: dollars(s.revenue) },
              ]),
              s.raided ? h("p", { class: "shb-dim" }, t("Raid zu {n} mit {v} Zuschauern.", "Raided {n} with {v} viewers.", { n: s.raided.name, v: compact(s.raided.viewers) })) : null,
              kit.button(L("Zurück zu Twitch", "Back to Twitch"), { key: `${TAB}/ended-back`, onClick: () => nav.back() }),
            ],
          })
        );
      });
      ensureFocus();
    }

    if (!live) {
      box.append(inline("Du bist gerade nicht live.", "You are not live right now."));
      return;
    }
    const targets = v.twitch.raidTargets || [];
    box.append(
      h(
        "div",
        { class: "shb-streamer" },
        h(
          "div",
          { class: "shb-streamer-main" },
          picture,
          stats,
          kit.card({
            title: L("Stream beenden", "End stream"),
            body: [
              targets.length ? h("span", { class: "shb-dim" }, t("Zum Schluss einen anderen Streamer raiden? Er merkt es sich.", "Raid another streamer at the end? They will remember it.")) : null,
              targets.length
                ? kit.pills({
                    items: [{ id: "", title: L("Kein Raid", "No raid") }].concat(targets.map((x) => ({ id: x.id, title: x.name }))),
                    value: "",
                    key: `${TAB}/raid`,
                    onSelect: (id) => {
                      raid = id || null;
                      for (const b of box.querySelectorAll(".shb-raid .rlc-pill")) b.classList.toggle("active", (b.getAttribute("data-focus-key") || "").endsWith("/" + (id || "")));
                    },
                  })
                : null,
              kit.button(L("Stream beenden", "End stream"), { kind: "gold", icon: "exit", key: `${TAB}/end`, onClick: () => void end() }),
            ],
            className: "shb-raid",
          }),
          spotCard()
        ),
        h("div", { class: "shb-chat" }, h("div", { class: "shb-chat-head" }, t("Stream-Chat", "Stream chat")), chatBox)
      )
    );
    drawStats();
    addLines(live.chat);
    timer = setInterval(() => void poll(), 2500);
    void poll();
    return stop;
  }

  // ---- one video: big, its numbers, its comments

  async function bigVideo(body, params) {
    const box = h("div", { class: "shb-big" });
    body.append(box);
    let r = null;
    try {
      r = await ctx.invoke("yt.video", { id: params.id });
    } catch (e) {
      r = null;
    }
    if (!box.isConnected) return;
    if (!r || !r.ok) {
      box.append(kit.empty({ size: "inline", text: (r && r.error) || t("Gerade nicht verfügbar.", "Not available right now.") }));
      return;
    }
    const v = cache;
    const x = r.video;
    let comments = r.comments;
    let open = null; // the comment whose answers are shown
    let busy = false;
    const list = h("div", { class: "shb-scroll" });
    async function act(c, what, answer) {
      if (busy) return;
      busy = true;
      try {
        const res = await ctx.invoke("yt.comment", { id: x.id, comment: c.id, act: what, answer });
        if (!res || !res.ok) ctx.ui.toast((res && res.error) || t("Das hat nicht geklappt.", "That did not work."), "error");
        else {
          comments = res.comments;
          open = null;
          if (res.fans > 0) ctx.ui.toast(t("Deine Fans mögen das.", "Your fans like that."));
          else if (res.fans < 0) ctx.ui.toast(t("Nicht alle Fans finden das gut.", "Not every fan likes that."));
          drawComments();
        }
      } catch (e) {
        ctx.ui.toast(t("Fehler: {msg}", "Error: {msg}", { msg: e.message }), "error");
      } finally {
        busy = false;
      }
    }
    /** one comment: name, text, likes; heart, pin and answer it (the creator's heart and answer show under it) */
    function comment(c) {
      const k = `${TAB}/comment/${c.id}`;
      return h(
        "div",
        { class: ["shb-comment", c.pinned && "pinned"] },
        h("span", { class: "shb-face sm" }, h("span", { class: "shb-initials" }, c.name.slice(0, 1).toUpperCase())),
        h(
          "div",
          { class: "shb-comment-body" },
          c.pinned ? h("span", { class: "shb-faint shb-pin" }, "📌 ", t("Angepinnt von dir", "Pinned by you")) : null,
          h("b", null, "@" + c.name),
          h("p", null, c.text),
          h(
            "div",
            { class: "shb-comment-acts" },
            h("span", { class: "shb-faint num" }, "👍 ", compact(c.likes)),
            c.hearted ? h("span", { class: "shb-hearted", title: t("Von dir mit Herz markiert", "Hearted by you") }, "❤") : kit.button("♡", { small: true, kind: "ghost", key: `${k}/heart`, title: t("Herz geben", "Heart"), onClick: () => void act(c, "heart") }),
            c.pinned ? null : kit.button(L("Anpinnen", "Pin"), { small: true, kind: "ghost", key: `${k}/pin`, onClick: () => void act(c, "pin") }),
            c.answers && c.answers.length ? kit.button(L("Antworten", "Reply"), { small: true, kind: "ghost", key: `${k}/reply`, onClick: () => ((open = open === c.id ? null : c.id), drawComments()) }) : null
          ),
          open === c.id ? h("div", { class: "shb-answers" }, c.answers.map((a) => kit.button(a.text, { small: true, key: `${k}/answer/${a.id}`, onClick: () => void act(c, "reply", a.id) }))) : null,
          c.reply ? h("div", { class: "shb-reply" }, h("b", null, "@" + ((v && v.me.handle) || "you")), " ", c.reply.text) : null
        )
      );
    }
    function drawComments() {
      if (!box.isConnected) return;
      ctx.dom.keepFocus(list, () => {
        list.textContent = "";
        list.append(...comments.map(comment));
      });
      ensureFocus();
    }
    const total = (Number(x.likes) || 0) + (Number(x.dislikes) || 0);
    box.append(
      h(
        "div",
        { class: "shb-video" },
        h(
          "div",
          { class: "shb-video-main" },
          v ? thumb(v, x, true) : null,
          h("h2", { class: "shb-video-title" }, x.title),
          h(
            "span",
            { class: "shb-dim" },
            ago(x.date),
            x.duration ? ` · ${x.duration}` : "",
            x.announced ? ` · ${t("auf Y angekündigt", "announced on Y")}` : "",
            x.collab ? ` · ${t("Collab mit {name}", "collab with {name}", { name: x.collab.name })}` : "",
            x.trending ? ` · ${t("in den Trends", "trending")}` : ""
          ),
          // its numbers big, without a box (the views stand here once)
          kit.stats([
            { label: L("Aufrufe", "Views"), value: compact(x.views) },
            { label: L("Likes", "Likes"), value: compact(x.likes), sub: total ? t("{p} positiv", "{p} positive", { p: percent(x.likes / total, 0) }) : null },
            { label: L("Dislikes", "Dislikes"), value: compact(x.dislikes) },
            { label: L("Kommentare", "Comments"), value: compact(x.comments) },
            { label: L("Neue Abos", "New subs"), value: "+" + compact(x.subs) },
            { label: L("Ø Wiedergabe", "Avg. view"), value: clock(x.avd) },
            { label: L("Klickrate", "Click rate"), value: percent(x.ctr) },
            { label: L("Einnahmen", "Revenue"), value: dollars(x.earned) },
          ])
        ),
        kit.card({
          className: "shb-comments shb-fill",
          body: [cardHead(null, t("Kommentare", "Comments")), comments.length ? list : inline("Noch keine Kommentare. Gib dem Video einen Tag.", "No comments yet. Give the video a day.")],
        })
      )
    );
    drawComments();
    ensureFocus();
  }

  const nav = kit.subpages({
    tab: TAB,
    home: (el, n, api) => {
      pageApi = api;
      home(el);
    },
    pages: {
      ranking: { title: L("Alle Kanäle", "All channels"), render: (body, params, n, api) => void bigRanking(body, params, api) },
      channel: { title: (p) => (p && p.id === "twitch" ? "Twitch" : "YouTube"), render: (body, params, n, api) => bigChannel(body, params, api) },
      upload: { title: L("Video hochladen", "Upload video"), render: (body, params, n, api) => bigUpload(body, api) },
      collab: { title: L("Collab", "Collab"), render: (body, params, n, api) => void bigCollab(body, api) },
      pr: { title: L("Social-Media-Manager", "Social media manager"), render: (body) => bigPr(body) },
      golive: { title: L("Stream starten", "Start stream"), render: (body) => bigGoLive(body) },
      stream: { title: L("Dein Stream", "Your stream"), render: (body) => bigStream(body) },
      video: { title: L("Video", "Video"), render: (body, params) => void bigVideo(body, params) },
    },
  });

  // other plugins open a page here (the staff: the social media manager's posts): { page: "pr" }
  ctx.events.on("creator-hub:open", (e) => {
    const page = e && e.page === "pr" ? "pr" : null;
    void load().then((f) => {
      if (f) setCache(f);
      if (page && cache) nav.open(page, {});
      else ctx.ui.select(TAB);
    });
  });

  // ------------------------------------------------------------------ buttons

  function hints() {
    if (ctx.ui.page !== TAB || nav.depth) {
      ctx.ui.setContextHints(TAB, []);
      return;
    }
    const act = mainAction();
    ctx.ui.setContextHints(TAB, [
      { action: "sections", label: L("Kanal wechseln", "Switch channel"), run: () => switchPlatform(1) },
      { action: "aux", label: act.label, run: act.run },
    ]);
  }
  // L1/R1 (Q/E) switch the channel on the home view; inside a big view they do what they always do
  if (typeof ctx.ui.onAction === "function") ctx.ui.onAction((action) => {
    if (ctx.ui.page !== TAB || nav.depth || !host || !host.isConnected) return false;
    if (action === "prev" || action === "next") {
      switchPlatform(action === "next" ? 1 : -1);
      return true;
    }
    return false;
  });

  // ------------------------------------------------------------------ LIVE in the header while streaming

  if (typeof ctx.ui.addHeaderItem === "function") {
    ctx.ui.addHeaderItem({
      id: "creator-hub.live",
      order: 5,
      render: () => {
        const live = liveNow();
        if (!live || !enabled()) return null;
        return h(
          "button",
          { class: "shb-head-live", title: live.title, tabindex: "-1", onclick: () => (ctx.ui.select(TAB), nav.open("stream", {})) },
          h("i", null),
          "LIVE",
          h("span", null, compact(live.viewers))
        );
      },
    });
    ctx.ui.addStyle(`
      .shb-head-live { display: inline-flex; align-items: center; gap: 7px; padding: 5px 11px; border-radius: 999px; border: 1px solid rgba(232,102,95,.55); background: rgba(232,102,95,.14); color: #fff; font: inherit; font-weight: 800; font-size: 13px; letter-spacing: .04em; cursor: pointer; }
      .shb-head-live i { width: 8px; height: 8px; border-radius: 50%; background: var(--rlc-bad); box-shadow: 0 0 8px var(--rlc-bad); animation: shb-pulse 1.4s ease-in-out infinite; }
      .shb-head-live span { color: var(--rlc-text-dim); font-weight: 700; letter-spacing: 0; }
      @keyframes shb-pulse { 50% { opacity: .35; } }
    `);
  }
  // and on the avatar at the top right, where it is seen on every screen
  if (typeof ctx.ui.addAvatarBadge === "function") {
    ctx.ui.addAvatarBadge({
      id: "creator-hub.live",
      order: 10,
      render: () => {
        const live = liveNow();
        if (!live || !enabled()) return null;
        return { text: "LIVE", tone: "live", title: t("Live auf Twitch: {n} Zuschauer", "Live on Twitch: {n} viewers", { n: compact(live.viewers) }) };
      },
    });
  }

  // ------------------------------------------------------------------ the tab

  ctx.ui.addTab({
    id: TAB,
    section: "career",
    title: L("Socials", "Socials"),
    subtitle: L("Y, YouTube und Twitch an einem Ort.", "Y, YouTube and Twitch in one place."),
    replaces: "hub.socials",
    order: 40,
    badge: () => newsTotal(),
    visible: () => enabled() && inCareer(),
    render(el, api) {
      host = el;
      const before = JSON.stringify(cache);
      const off = nav.render(el, api);
      hints();
      if (!nav.depth) {
        load().then((v) => {
          if (!el.isConnected || nav.depth) return;
          if (!v) {
            if (!cache) {
              el.textContent = "";
              el.append(inline("Der Social Hub ist gerade nicht verfügbar.", "The Social Hub is not available right now."));
            }
            return;
          }
          setCache(v);
          if (JSON.stringify(v) === before) return;
          ctx.dom.keepFocus(el, () => {
            el.textContent = "";
            home(el);
          });
          ensureFocus();
        });
      }
      return () => {
        if (typeof off === "function") off();
        if (ctx.ui.page !== TAB) ctx.ui.setContextHints(TAB, []);
      };
    },
  });

  // ------------------------------------------------------------------ looks

  ctx.ui.addStyle(`
    /* the page (DESIGN.md): two columns as tall as their content, the long lists scroll inside their card */
    .shb-root { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(360px, 1fr); gap: 26px; align-items: start; }
    .shb-col { display: flex; flex-direction: column; gap: 22px; min-width: 0; min-height: 0; max-height: max(460px, calc(100vh - 424px)); }
    .shb-col > .rlc-card { flex: none; margin: 0; }
    .shb-col > .rlc-card.shb-fill { flex: 0 1 auto; min-height: 150px; display: flex; flex-direction: column; }
    .shb-fill > .shb-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; margin-right: -12px; padding-right: 12px; }
    .shb-card-h { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
    .shb-card-h h3 { flex: 1; min-width: 0; margin: 0; font-size: 19px; font-weight: 700; }

    /* the channel switch in the head: the Ranked switch, the brands keep their colour only as small marks */
    .shb-switch.rlc-pills { margin: 0; padding: 5px; }
    .shb-switch .rlc-pill { display: inline-flex; align-items: center; justify-content: center; gap: 9px; min-width: 124px; height: 52px; padding: 0 22px; font-size: 18px; }
    .shb-switch .rlc-pill .badge { margin-left: 0; }
    .shb-mark { display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; font-size: 12px; font-weight: 900; color: #101216; background: var(--rlc-text); flex: none; }
    .shb-mark.shb-youtube { background: #e5484d; color: #fff; }
    .shb-mark.shb-twitch { background: #9d6bff; color: #fff; }
    .shb-dim { color: var(--rlc-text-dim); font-size: 13px; }
    .shb-faint { color: var(--rlc-text-faint); font-size: 12.5px; }
    .shb-right { margin-left: auto; }
    .shb-note { color: var(--rlc-text-dim); padding: 6px 0; }
    .shb-check { color: var(--rlc-gold); font-size: 12px; margin-left: 6px; }

    .shb-face { display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; overflow: hidden; background: var(--rlc-surface-3); flex: none; }
    .shb-face.sm { width: 34px; height: 34px; }
    .shb-face.lg { width: 64px; height: 64px; border: 2px solid rgba(255,255,255,.12); }
    .shb-face img, .shb-face > * { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
    /* no picture: the game's face box holds two letters, its own styles do not reach this page */
    .shb-face-in:not(img) { display: grid; place-items: center; font-weight: 800; color: var(--rlc-text-dim); font-size: 13px; }
    .shb-face.lg .shb-face-in:not(img) { font-size: 20px; }
    .shb-face img[src*="logos/"] { object-fit: contain; border-radius: 0; padding: 4px; box-sizing: border-box; }
    .shb-initials { display: grid !important; place-items: center; font-weight: 800; color: var(--rlc-text-dim); font-size: 13px; }

    /* Y: the feed as a calm two-column list, lines between the posts, your own with the gold line */
    .shb-feed { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 18px; align-content: start; }
    .shb-post { display: flex; flex-direction: column; gap: 8px; min-width: 0; text-align: left; padding: 14px 14px 12px; border: 0; border-top: 1px solid var(--rlc-line); border-radius: 0; background: transparent; color: var(--rlc-text); font: inherit; cursor: pointer; transition: background var(--rlc-speed); }
    .shb-post:nth-child(-n+2) { border-top: 0; }
    .shb-post:hover, .shb-post.gp-focus { background: var(--rlc-gold-soft); border-radius: 12px; }
    .shb-post.mine { box-shadow: inset 3px 0 0 var(--rlc-gold); background: rgba(229,180,83,.06); }
    .shb-post-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .shb-post-head b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .shb-handle { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
    .shb-post-text { line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .shb-post-foot { display: flex; align-items: center; gap: 16px; color: var(--rlc-text-faint); font-size: 13px; }
    .shb-post-foot span { display: inline-flex; align-items: center; gap: 5px; }

    /* you: face and name, your three channels as rows, the social media manager as one row */
    .shb-profile-id { display: flex; align-items: center; gap: 16px; width: calc(100% + 20px); margin: -6px -10px 8px; padding: 6px 10px; border: 0; border-radius: 14px; background: transparent; color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; transition: background var(--rlc-speed); }
    .shb-profile-id:hover, .shb-profile-id.gp-focus { background: var(--rlc-gold-soft); }
    .shb-profile-name { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
    .shb-profile-name b { font-size: 22px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .shb-go { display: inline-flex; color: var(--rlc-text-faint); }
    .shb-reach-row { display: flex; align-items: center; gap: 12px; padding: 11px 0; border-top: 1px solid var(--rlc-line); }
    .shb-reach-row .shb-mark { width: 20px; height: 20px; font-size: 11px; border-radius: 5px; }
    .shb-reach-l { flex: 1; min-width: 0; color: var(--rlc-text-dim); font-size: 16px; }
    .shb-reach-l small { margin-left: 8px; color: var(--rlc-text-faint); font-size: 13px; }
    .shb-reach-row.on .shb-reach-l { color: var(--rlc-text); }
    .shb-reach-row b { font-size: 18px; font-weight: 700; }
    .shb-pr-row .label span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .shb-profile .shb-pr-row { border-top: 1px solid var(--rlc-line); }

    /* rankings: rows with thin lines, your own row gold like Ranked's */
    .shb-ranking .rlc-pills { align-self: flex-start; margin-bottom: 10px; }
    .shb-rank { display: flex; align-items: center; gap: 12px; padding: 8px 6px; border-top: 1px solid rgba(255,255,255,.05); }
    .shb-scroll > .shb-rank:first-child { border-top: 0; }
    .shb-rank.me { background: rgba(229,180,83,.12); box-shadow: inset 3px 0 0 var(--rlc-gold); border-radius: 8px; }
    .shb-rank-n { width: 28px; text-align: center; color: var(--rlc-text-faint); font-weight: 700; }
    .shb-rank-name { display: flex; flex-direction: column; min-width: 0; flex: 1; }
    .shb-rank-name b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .shb-rank-num { font-size: 16px; }
    .shb-mine { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--rlc-line); }
    .shb-mine .shb-rank { border-top: 0; }
    .shb-big > .rlc-pills { margin-bottom: 18px; }
    .shb-biglist { display: flex; flex-direction: column; }
    .shb-biglist > .shb-scroll { max-height: max(320px, calc(100vh - 470px)); overflow-y: auto; }

    /* videos: thumbnails in one calm look (your face, the title on it) */
    .shb-vids { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; align-content: start; }
    .shb-vid { display: flex; flex-direction: column; align-items: stretch; gap: 6px; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; border-radius: 12px; }
    .shb-vid:hover .shb-thumb, .shb-vid.gp-focus .shb-thumb { outline: 2px solid var(--rlc-gold); outline-offset: 2px; }
    .shb-vid-title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; }
    .shb-thumb { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; display: grid; place-items: center; background: radial-gradient(circle at 50% 120%, rgba(240,199,104,.16), transparent 62%), linear-gradient(160deg, var(--rlc-surface-3), var(--rlc-bg)); border: 1px solid rgba(255,255,255,.08); }
    .shb-thumb.big { border-radius: 16px; width: 100%; max-width: min(620px, calc((100vh - 470px) * 16 / 9)); }
    .shb-art { position: absolute; inset: 0; container-type: inline-size; }
    .shb-art > .rlc-pic { width: 100%; height: 100%; object-fit: cover; }
    ${headlineFont ? `@font-face { font-family: "Socials Montserrat"; src: url("${headlineFont}") format("truetype"); font-weight: 800; font-display: swap; }` : ""}
    .shb-headline { position: absolute; top: 20%; transform: translateY(-50%); left: 7%; width: 86%; text-align: center; text-wrap: balance; overflow-wrap: anywhere; white-space: normal; font: 800 10cqw/1 "Socials Montserrat", Arial, sans-serif; letter-spacing: -.035em; color: white; text-shadow: 0 .65cqw 3.8cqw rgba(0, 8, 24, .85); }
    .shb-headline.with-logo { top: 14%; }
    .shb-art .shb-lobby-badge { position: absolute; width: 20%; height: 35%; left: 75%; top: 38%; object-fit: contain; transform: rotate(12deg); filter: drop-shadow(0 .65cqw 1.9cqw rgba(0, 8, 24, .85)); }
    /* Trace the baked-in plates and rooflines in duopreview, keeping the badge behind them. */
    .shb-duo-layer { position: absolute; inset: 0; clip-path: polygon(
      0 0, 100% 0, 100% 44.6%, 56% 44.6%, 53.9% 50%, 56% 55%, 100% 55%,
      100% 57.5%, 60% 57.5%, 57% 59%, 55.8% 60.5%, 54.5% 60.5%, 54.8% 62%,
      53.6% 66.5%, 52% 68.5%, 51.8% 71%, 50.8% 73%, 50.5% 80%, 49.8% 80%,
      49% 73%, 48.1% 71%, 47.8% 68.5%, 46.5% 66.5%, 45.4% 62%, 45.8% 60.5%,
      44.6% 60.5%, 43% 59%, 40% 57.5%, 0 57.5%, 0 55%, 44% 55%, 46.3% 50%, 44% 44.6%, 0 44.6%); }
    .shb-duo-layer > .rank-2 { left: 37%; top: 27%; width: 26%; height: 46%; }
    .shb-art:has(.shb-duo-layer) .shb-emblem { left: 23%; }
    .shb-art > .rank-3 { left: 40%; top: 18%; width: 20%; height: 31%; transform: none; }
    .shb-art > .shb-personal-rank { top: 19%; width: 18%; height: 29%; transform: translateX(-50%); }
    .shb-art:has(.shb-personal-rank) .shb-emblem { left: 30%; }
    .shb-emblem + .rank-3 { left: 48%; }
    .shb-art:has(.rank-3) .shb-emblem { left: 33%; }
    .shb-emblem { position: absolute; left: 45%; width: 10%; top: 26%; height: 17%; object-fit: contain; opacity: .88; }
    .shb-nick { font-family: Arial, sans-serif; letter-spacing: normal; position: absolute; transform: translate(-50%, -50%); white-space: nowrap; overflow: hidden; color: white; font-weight: 800; line-height: 1.15; text-shadow: 0 0 .4em #1589ff; }
    .shb-thumb-glow { display: grid; place-items: center; position: absolute; inset: 0; background: radial-gradient(circle at 50% 48%, rgba(255,255,255,.12), transparent 55%); }
    .shb-thumb .shb-face.xl { width: 38%; height: auto; aspect-ratio: 1; border: 3px solid rgba(255,255,255,.85); box-shadow: 0 8px 24px rgba(0,0,0,.45); z-index: 1; }
    .shb-thumb-title { position: absolute; left: 10px; right: 10px; top: 8px; z-index: 2; font-weight: 900; text-transform: uppercase; font-size: 12px; line-height: 1.15; color: #fff; text-shadow: 0 2px 6px rgba(0,0,0,.8); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .shb-thumb.big .shb-thumb-title { font-size: 22px; left: 18px; right: 18px; top: 14px; }
    .shb-thumb-time { position: absolute; right: 8px; bottom: 8px; z-index: 2; padding: 1px 6px; border-radius: 6px; background: rgba(0,0,0,.8); color: #fff; font-size: 12px; font-weight: 700; }
    .shb-thumb-new { position: absolute; left: 8px; bottom: 8px; z-index: 2; padding: 1px 8px; border-radius: 999px; background: rgba(12,14,20,.85); border: 1px solid rgba(229,180,83,.7); color: var(--rlc-gold-2); font-size: 11px; font-weight: 700; letter-spacing: .06em; }

    /* upload: options (gold when chosen), a preview and the one gold button */
    .shb-upload .rlc-section-title { margin: 14px 0 10px; }
    .shb-upload .rlc-section-title:first-child { margin-top: 0; }
    .shb-presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
    .shb-preset { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 12px 16px; border: 1px solid var(--rlc-line-2); border-radius: 14px; background: rgba(12,14,20,.55); color: var(--rlc-text); font: inherit; text-align: left; cursor: pointer; transition: border-color var(--rlc-speed), background var(--rlc-speed); }
    .shb-preset > .rlc-icon { color: var(--rlc-gold); }
    .shb-preset:hover:not([disabled]), .shb-preset.gp-focus { border-color: var(--rlc-gold); background: var(--rlc-gold-soft); }
    .shb-preset.active { border-color: var(--rlc-gold); box-shadow: inset 0 0 0 1px var(--rlc-gold); }
    .shb-preset.locked { opacity: .45; cursor: default; }
    .shb-preset small { color: var(--rlc-text-dim); font-size: 12px; line-height: 1.3; }
    .shb-upload .rlc-pills { margin-bottom: 0; }
    .shb-upload .rlc-input { margin-bottom: 12px; display: block; width: min(520px, 100%); }
    .shb-upload-row { display: grid; grid-template-columns: minmax(0, 620px) minmax(260px, 1fr); gap: 30px; align-items: start; }
    .shb-upload-side { display: flex; flex-direction: column; gap: 14px; align-items: flex-start; max-width: 560px; }
    .shb-upload-side .shb-dim { font-size: 14px; line-height: 1.5; }
    .shb-upload-title { font-size: 22px; line-height: 1.3; }
    .shb-announce { display: flex; align-items: center; gap: 10px; cursor: pointer; }

    /* one video: the picture, its numbers big, the comments scrolling in their card */
    .shb-video { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(320px, 1fr); gap: 26px; align-items: start; }
    .shb-video-main { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
    .shb-video-main .rlc-stats { margin-top: 10px; }
    .shb-video-title { margin: 6px 0 0; font-size: 24px; }
    .shb-video > .shb-comments { margin: 0; display: flex; flex-direction: column; max-height: max(360px, calc(100vh - 400px)); }
    .shb-comment { display: flex; gap: 12px; padding: 12px 0; border-top: 1px solid var(--rlc-line); }
    .shb-scroll > .shb-comment:first-child { border-top: 0; }
    .shb-comment p { margin: 4px 0; line-height: 1.4; }
    .shb-comment.pinned { background: rgba(240,199,104,.06); border-radius: 10px; padding: 12px 8px; }
    .shb-comment-body { min-width: 0; flex: 1; }
    .shb-pin { display: block; font-size: 12px; margin-bottom: 2px; }
    .shb-comment-acts { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .shb-hearted { color: var(--rlc-bad); font-size: 15px; padding: 0 6px; }
    .shb-answers { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    .shb-reply { margin-top: 8px; padding-left: 10px; border-left: 2px solid var(--rlc-line); font-size: 14px; line-height: 1.4; }
    .shb-thumb-new.shb-thumb-trend { background: var(--rlc-bad); color: #fff; }
    .shb-collab-now { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .shb-collab-right { display: inline-flex; align-items: center; gap: 8px; }
    .shb-bars { display: flex; flex-direction: column; gap: 6px; }
    .shb-bar-row { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) auto; gap: 10px; align-items: center; cursor: pointer; font-size: 13px; }
    .shb-bar-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .shb-bar { height: 8px; border-radius: 4px; background: var(--rlc-surface-3); overflow: hidden; }
    .shb-bar > i { display: block; height: 100%; background: #e5484d; border-radius: 4px; }
    .shb-best { display: inline-block; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
    @media (max-width: 1100px) { .shb-upload-row, .shb-video { grid-template-columns: 1fr; } }

    /* Twitch: the stream picture (neutral, the LIVE light is the one red), the stream page with its chat */
    .shb-stage { position: relative; aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden; display: grid; place-items: center; background: radial-gradient(circle at 50% 120%, rgba(240,199,104,.16), transparent 60%), linear-gradient(160deg, var(--rlc-surface-3), var(--rlc-bg) 75%); border: 1px solid rgba(255,255,255,.08); }
    .shb-stage.big { width: 100%; max-width: min(620px, calc((100vh - 470px) * 16 / 9)); }
    .shb-stage-arena { position: absolute; inset: 0; background: repeating-linear-gradient(90deg, rgba(255,255,255,.03) 0 2px, transparent 2px 60px), radial-gradient(ellipse at 50% 100%, rgba(255,255,255,.06), transparent 55%); }
    .shb-stage .shb-face.xl { width: 26%; height: auto; aspect-ratio: 1; border: 3px solid rgba(255,255,255,.85); box-shadow: 0 8px 24px rgba(0,0,0,.45); z-index: 1; }
    .shb-live-badge { position: absolute; left: 12px; top: 12px; z-index: 2; display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 6px; background: var(--rlc-bad); color: #fff; font-weight: 800; font-size: 12px; letter-spacing: .06em; }
    .shb-live-badge i { width: 7px; height: 7px; border-radius: 50%; background: #fff; animation: shb-pulse 1.4s ease-in-out infinite; }
    .shb-live-badge.off { background: rgba(0,0,0,.6); color: var(--rlc-text-dim); }
    .shb-stage-viewers, .shb-stage-score { position: absolute; bottom: 12px; z-index: 2; padding: 3px 9px; border-radius: 6px; background: rgba(0,0,0,.65); color: #fff; font-weight: 700; font-size: 12.5px; }
    .shb-stage-viewers { left: 12px; }
    .shb-stage-score { right: 12px; }
    .shb-stage.big .shb-live-badge { font-size: 14px; padding: 5px 12px; }
    @keyframes shb-pulse { 50% { opacity: .35; } }
    .shb-livecard { display: grid; grid-template-columns: minmax(220px, 300px) 1fr; gap: 20px; align-items: center; }
    .shb-livecard-text { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
    .shb-livecard-text b { font-size: 18px; }
    .shb-stream-row { display: flex; align-items: center; gap: 14px; padding: 10px 0; border-top: 1px solid var(--rlc-line); }
    .shb-scroll > .shb-stream-row:first-child { border-top: 0; }
    .shb-streamer { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(320px, 1fr); gap: 26px; align-items: start; }
    .shb-streamer-main { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
    .shb-stream-pic { display: flex; flex-direction: column; gap: 8px; }
    .shb-streamer-main > .rlc-card { margin: 0; }
    .shb-spot-card { display: flex; flex-direction: column; gap: 14px; margin-top: 10px; }
    .shb-spot { position: relative; width: 100%; max-width: 460px; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; cursor: grab; touch-action: none; user-select: none; border: 1px solid rgba(255,255,255,.16); background: radial-gradient(ellipse at 50% 100%, rgba(255,255,255,.1), transparent 60%), var(--rlc-surface-3); }
    .shb-spot.drag { cursor: grabbing; }
    .shb-spot-chat { position: absolute; box-sizing: border-box; padding: 5px 6px; display: flex; flex-direction: column; gap: 5px; border-radius: 6px; background: rgba(0,0,0,.6); border: 1px solid rgba(255,255,255,.35); pointer-events: none; }
    .shb-spot-chat b { align-self: flex-start; padding: 1px 5px; border-radius: 3px; background: var(--rlc-bad); color: #fff; font-size: 9px; line-height: 1.3; }
    .shb-spot-chat i { height: 4px; border-radius: 2px; background: rgba(255,255,255,.5); }
    .shb-spot-chat i:nth-of-type(2) { width: 70%; }
    .shb-raid .rlc-pills { margin: 8px 0 14px; }
    .shb-chat { display: flex; flex-direction: column; height: max(360px, calc(100vh - 400px)); overflow: hidden; border-radius: 22px; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
    .shb-chat-head { padding: 16px 22px 12px; border-bottom: 1px solid var(--rlc-line); font-weight: 650; letter-spacing: .06em; text-transform: uppercase; font-size: 12.5px; color: var(--rlc-text-dim); }
    .shb-chat-lines { flex: 1; overflow-y: auto; padding: 10px 22px; display: flex; flex-direction: column; gap: 6px; font-size: 14px; line-height: 1.35; }
    .shb-chat-line { word-break: break-word; color: var(--rlc-text-dim); }
    .shb-chat-line > b { color: var(--rlc-text); }
    .shb-badge { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin-right: 4px; border-radius: 4px; font-style: normal; font-size: 10.5px; font-weight: 800; line-height: 1; vertical-align: -2px; color: #fff; }
    .shb-badge.b-verified { background: #9147ff; border-radius: 50%; }
    .shb-badge.b-mod { background: #00ad03; }
    .shb-badge.b-vip { background: #e005b9; }
    .shb-badge.b-sub { background: #6441a5; }
    .shb-chat-line.sys { color: var(--rlc-text-faint); font-style: italic; font-size: 13px; }
    .shb-chat-line.k-sub, .shb-chat-line.k-follow { color: var(--rlc-gold); }
    .shb-chat-line.k-raid { color: var(--rlc-gold-2); font-weight: 700; font-style: normal; }
    .shb-chat-line.k-live { color: var(--rlc-text); font-style: normal; font-weight: 700; }
    @media (max-width: 1100px) { .shb-streamer, .shb-livecard { grid-template-columns: 1fr; } }

    /* the social media manager's page */
    .shb-pr-list { margin: 6px 0 10px; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
    .shb-pr-kind { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--rlc-line); }
    .shb-pr-kind:first-of-type { border-top: 0; }
    .shb-pr-kind.off { opacity: .45; }

    @media (max-width: 1100px) { .shb-root { grid-template-columns: 1fr; } .shb-col { max-height: none; } }
  `);

  // the menu inside Rocket League draws this page its own way: data, words and steps come from here
  if (typeof RLC !== "undefined") RLC.creatorHub = {
    view: async (/** @type {any} */ params) => {
      const v = await load(params);
      if (v) setCache(v);
      return v;
    },
    invoke: (/** @type {string} */ name, /** @type {any} */ data) => ctx.invoke(name, data),
    spot: { POSITIONS: SPOT.POSITIONS, MAX: SPOT.MAX, NAME: SPOT_NAME, now: spotNow, move: moveSpot, screen: spotScreen },
    openY, reloadGame, toStaff, staffOff, thumb, face, meFace, newsCount, markSeen, compact, dollars, ago, clock, percent, nameColor, KIND_NAME, CHANCE, TIER_NAMES, shown: inCareer,
  };
};
