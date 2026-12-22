"use strict";

/**
 * New Y (window).
 *
 *  - Everything happens in the game's own Y (Socials and its big window): the posts are the game's posts, and the
 *    reply list under a post ("Reply") shows the six tones (Nett, Cool, Elegant, Mutig, Kritisch, Feindlich) and
 *    Ignorieren, written by the main part (replyOptions / replyToPost).
 *  - The notification card and the home card are shortcuts: "Antworten" opens Socials › Y on that post and opens
 *    its reply list there, exactly like a click on "Reply" under the post. Where the career screen is not there
 *    (a match, a menu), the same seven answers come as a choice and go through the same game function.
 */
module.exports = function activate(ctx) {
  const { h } = ctx.dom;
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);

  ctx.i18n.add({
    de: { "y-social.sec.posts": "Posts", "y-social.sec.replies": "Antworten", "y-social.sec.ai": "KI-Schreiber (optional)" },
    en: { "y-social.sec.posts": "Posts", "y-social.sec.replies": "Replies", "y-social.sec.ai": "AI writer (optional)" },
  });

  // the emoji font of Y (style.css names it "BH Emoji" first): Twemoji for the emoji code points only, so letters
  // stay the game's and emoji look the same on every Windows (slipz: buggy emojis). Its URL is known only here.
  (function emojiFont() {
    const url = ctx.ui && typeof ctx.ui.asset === "function" ? ctx.ui.asset("fonts/Twemoji.Mozilla.ttf") : "";
    if (!url || typeof document === "undefined" || !document.head || document.getElementById("bh-emoji-font")) return;
    const el = document.createElement("style");
    el.id = "bh-emoji-font";
    el.textContent = `@font-face { font-family: "BH Emoji"; src: url("${url.replace(/"/g, "%22")}") format("truetype"); font-display: swap;
      unicode-range: U+00A9, U+00AE, U+203C, U+2049, U+2122, U+2139, U+2194-2199, U+21A9-21AA, U+231A-231B, U+2328, U+23CF, U+23E9-23F3, U+23F8-23FA, U+24C2, U+25AA-25AB, U+25B6, U+25C0, U+25FB-25FE, U+2600-27BF, U+2934-2935, U+2B05-2B07, U+2B1B-2B1C, U+2B50, U+2B55, U+3030, U+303D, U+3297, U+3299, U+200D, U+20E3, U+FE0F, U+1F000-1FAFF, U+E0020-E007F; }`;
    document.head.appendChild(el);
  })();

  /** what the main part adds to the snapshot: { open: [{ id, handle, text, where, unseen }], count, feuds } */
  const view = () => {
    const s = ctx.game.snapshot();
    return (s && s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id]) || null;
  };

  const ERRORS = {
    gone: L("Auf diesen Post kannst du nicht mehr antworten.", "You can no longer answer this post."),
    career: L("Keine Spieler-Karriere geladen.", "No player career loaded."),
    game: L("Ein Teil des Spiels fehlt (siehe Log).", "A part of the game is missing (see the log)."),
    tone: L("Unbekannter Ton.", "Unknown tone."),
    failed: L("Die Antwort ging schief: {why}", "The answer failed: {why}"),
    refused: L("Das Spiel nimmt die Antwort nicht an: {why}", "The game does not take the answer: {why}"),
  };
  /** the text of an error the main part sent back ({ error, why }) */
  const errorText = (r) => ctx.t(ERRORS[r && r.error] || ERRORS.game, { why: (r && r.why) || "?" });
  const MOODS = {
    warm: L("nimmt es gut auf", "takes it well"),
    laugh: L("lacht darüber", "laughs it off"),
    defend: L("bleibt dabei", "stands by it"),
    escalate: L("legt nach", "hits back"),
    retreat: L("zieht sich zurück", "backs off"),
    accept: L("nimmt das 1v1 an", "accepts the 1v1"),
    dodge: L("spottet über die Absage", "mocks the no"),
  };

  function toast(msg, kind) {
    const st = ctx.game.get("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  }

  async function refresh() {
    try {
      await ctx.game.refresh();
    } catch (e) {
      ctx.game.render();
    }
    ctx.ui.update();
    ctx.ui.refresh();
  }

  // ------------------------------------------------------------------ the game's Y window

  const inHub = () => !!document.querySelector("#app .navrow");
  const replyButton = (id) => document.querySelector(`[data-action="x-reply"][data-id="${Number(id)}"]`);
  const nextFrame = () => new Promise((r) => setTimeout(r, 30));
  async function waitFor(get, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const v = get();
      if (v || Date.now() > end) return v || null;
      await nextFrame();
    }
  }

  /** the game's big Y window on one of its views ("home" = For you, "notifications"), with the game's own names */
  function openY(where) {
    try {
      ctx.ui.select("hub.socials"); // the core's tab for the game's Socials (career-ui); leaves a core page
    } catch (e) {
      /* no such tab: the window opens over the screen there is */
    }
    if (ctx.ui.isOpen) ctx.ui.close();
    const g = ctx.game;
    g.set("xReply", null);
    g.set("xWho", null);
    g.set("xView", where === "notifications" ? "notifications" : "home");
    if (where !== "notifications") g.set("xFeedTab", "foryou");
    g.set("officeOpen", false);
    g.set("bigList", "x");
    g.set("windowJustOpened", true);
    g.render();
    // Notifications the game's own way (its "x-go"): new followers marked "New", the badge cleared
    if (where === "notifications") press("x-go", { "data-view": "notifications" });
    ctx.events.emit("y-social:seen", { where });
  }

  /**
   * Other plugins open Y through an event (the Social Hub of creator-hub): ctx.events.emit("y-social:open",
   * { where: "home"|"notifications", compose: true }) opens the game's window there, compose opens "Posten" too.
   */
  ctx.events.on("y-social:open", (e) => {
    const o = e || {};
    try {
      openY(o.where === "notifications" ? "notifications" : "home");
    } catch (err) {
      ctx.log.warn("could not open the game's Y window:", err.message);
      return;
    }
    if (!o.compose) return;
    // our composer in a player career; in a manager career the game's own Post button ("x-tweet-open")
    waitFor(() => document.querySelector('[data-ys="compose"]') || document.querySelector('[data-action="x-tweet-open"]'), 900).then((b) => {
      if (b) /** @type {HTMLElement} */ (b).click();
    });
  });

  /**
   * The social panel (plugin "social") answers a post and opens a profile through events:
   *   ctx.events.emit("y-social:answer", { id, where })   the post on Y with its reply list open (else the choice)
   *   ctx.events.emit("y-social:answer", { id, here: true })  the same answers as a choice right where the user is
   *                                                        (the social panel: the mention is answered there)
   *   ctx.events.emit("y-social:profile", { key })         an account's profile in the game's Y ("p12", "k3" ...)
   */
  ctx.events.on("y-social:answer", (e) => {
    if (e && e.id != null && e.here) replyHere(Number(e.id));
    else if (e && e.id != null) answer(Number(e.id), e.where === "notifications" ? "notifications" : "home");
  });
  ctx.events.on("y-social:profile", (e) => {
    if (e && e.key) openProfile(String(e.key));
  });

  /** one of the game's own data-action buttons (its click handler sits on the document) */
  function press(action, attrs) {
    if (typeof document === "undefined" || !document.createElement || !document.querySelector) return;
    const b = document.createElement("button");
    b.type = "button";
    b.hidden = true;
    b.setAttribute("data-action", action);
    for (const [k, v] of Object.entries(attrs || {})) b.setAttribute(k, v);
    (document.querySelector("#office-root .xs") || document.getElementById("app") || document.body).appendChild(b);
    b.click();
    b.remove();
  }

  /** an account's profile in the game's Y (a new follower) */
  function openProfile(key) {
    try {
      openY("home");
      press("x-profile", { "data-key": key });
    } catch (e) {
      ctx.log.warn("could not open the profile:", e.message);
    }
  }

  /**
   * Socials › Y on the post, its reply list open (the game's own "Reply": replyOptions, then replyToPost).
   * @returns {Promise<boolean>} false when it could not be shown there
   */
  async function replyInFeed(id, where) {
    if (!inHub()) return false;
    const views = where === "notifications" ? ["notifications"] : ["home", "notifications"];
    for (const v of views) {
      try {
        openY(v);
      } catch (e) {
        ctx.log.warn("could not open the game's Y window:", e.message);
        return false;
      }
      const btn = /** @type {HTMLElement|null} */ (await waitFor(() => replyButton(id), 900));
      if (btn) {
        btn.scrollIntoView({ block: "center" });
        btn.click(); // the game's handler: the seven answers show under the post
        return true;
      }
    }
    return false;
  }

  /** "Antworten" on a shortcut: in the game's Y when possible, else the same answers as a choice */
  async function answer(id, where) {
    if (await replyInFeed(id, where)) return;
    await replyHere(id);
  }

  let busy = false;
  /** the reply choice for one post (same seven answers, same game function: replyToPost) */
  async function replyHere(id) {
    if (busy) return;
    busy = true;
    try {
      const r = await ctx.invoke("options", { id });
      if (!r || !r.ok) {
        toast(errorText(r), "error");
        return;
      }
      const pick = await ctx.ui.choice({
        kicker: `Y · @${r.handle}`,
        title: t("Wie antwortest du?", "How do you answer?"),
        text: r.text,
        options: r.options.map((o) => ({
          label: o.label,
          hint: o.text,
          value: o.key,
          kind: o.key === "feindlich" ? "danger" : o.key === "elegant" || o.key === "nett" ? "primary" : "",
        })),
      });
      if (!pick) return;
      const res = await ctx.invoke("reply", { id, tone: pick });
      if (!res || !res.ok) {
        toast(errorText(res), "error");
        return;
      }
      if (pick === "ignore") toast(t("Ignoriert.", "Ignored."));
      else if (res.back && res.mood) toast(t("Geantwortet. @{name} {mood}.", "Answered. @{name} {mood}.", { name: r.handle, mood: ctx.t(MOODS[res.mood] || MOODS.warm) }), "ok");
      else toast(t("Geantwortet.", "Answered."), "ok");
      await refresh();
    } catch (e) {
      ctx.log.warn("reply failed:", e);
      toast(errorText({ error: "failed", why: String((e && e.message) || e).replace(/^Error:\s*/, "").slice(0, 160) }), "error");
    } finally {
      busy = false;
    }
  }

  // ------------------------------------------------------------------ notifications (collected, one card per burst)

  let waiting = [];
  let timer = 0;
  const queue = (m) => {
    waiting.push(m);
    clearTimeout(timer);
    timer = setTimeout(flush, 1200);
  };
  ctx.on("mention", (m) => {
    if (!m || m.id == null) return;
    // the Social Hub marks Y until you open it (creator-hub listens), with or without the pop-up card
    ctx.events.emit("y-social:news", { count: 1 });
    // a 1v1 challenge (its id comes from the rivals plugin) has that plugin's own notice with the answer: not two
    if (m.challengeId != null || ctx.settings.get("prompts") === false) return;
    queue(m);
  });
  // a notable new follower (the game's own "followed you"), in the same queue: in the order it happened
  ctx.on("follow", (f) => {
    if (!f || !f.key) return;
    ctx.events.emit("y-social:news", { count: 1 });
    if (ctx.settings.get("prompts") === false) return;
    queue({ follow: true, ...f });
  });
  function flush() {
    const list = waiting;
    waiting = [];
    if (!list.length) return;
    const m = list[list.length - 1];
    const more = list.length - 1;
    if (m.follow) {
      ctx.ui.notify({
        kicker: more > 0 ? t("Y · {n} Neuigkeiten", "Y · {n} new", { n: list.length }) : t("Y · Neuer Follower", "Y · New follower"),
        title: m.name,
        text: t("@{h} folgt dir jetzt", "@{h} follows you now", { h: m.handle }),
        timeout: 9000,
        action: { label: t("Profil", "Profile"), run: () => openProfile(m.key) },
      });
      return;
    }
    const follows = list.filter((x) => x.follow).length;
    ctx.ui.notify({
      kicker: more > 0 ? (follows ? t("Y · {n} Neuigkeiten", "Y · {n} new", { n: list.length }) : t("Y · {n} neue Erwähnungen", "Y · {n} new mentions", { n: list.length })) : t("Y · Erwähnung", "Y · Mention"),
      title: `@${m.handle}`,
      text: m.text,
      timeout: 12000,
      action: { label: t("Antworten", "Reply"), run: () => answer(m.id, m.where) },
    });
  }

  // the AI writer changed a text: draw the game's Y again if it is on screen
  ctx.on("updated", () => {
    if (document.querySelector("#app .clip-feed, #app .xs-feed")) ctx.game.refresh().catch(() => {});
  });

  // ------------------------------------------------------------------ home card (a shortcut: icon, badge, popup)

  ctx.ui.addStyle(`
    .y-social-card { display: grid; gap: 8px; max-height: 360px; overflow: auto; }
    .y-social-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: center; padding: 8px 10px;
      border-radius: 10px; background: rgba(255,255,255,.03); border: 1px solid var(--rlc-line, rgba(255,255,255,.08)); }
    .y-social-row.new { border-color: rgba(229,180,83,.45); }
    .y-social-row b { color: var(--rlc-gold); font-weight: 700; }
    .y-social-row span { grid-column: 1; color: var(--rlc-text-dim); font-size: 13px; line-height: 1.35; overflow: hidden;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .y-social-row .rlc-btn { grid-row: 1 / span 2; grid-column: 2; }
    .y-social-foot { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; color: var(--rlc-text-dim); font-size: 13px; }
    .y-social-feuds { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  `);

  const openCount = () => {
    const v = view();
    return v ? Number(v.count) || 0 : 0;
  };

  ctx.ui.addHomeCard({
    id: "y-social.mentions",
    order: 60,
    title: L("Y", "Y"),
    icon: "chat",
    glyph: "Y",
    badge: openCount,
    hint: () => {
      const n = openCount();
      return n ? t("{n} offen", "{n} open", { n }) : "";
    },
    visible: () => {
      const v = view();
      return !!v && (v.open.length > 0 || v.feuds.length > 0);
    },
    render(el, api) {
      const v = view();
      if (!v) return;
      const close = () => api && typeof api.close === "function" && api.close();
      const box = h("div", { class: "y-social-card" });
      for (const p of v.open.slice(0, 3)) {
        box.append(
          h(
            "div",
            { class: ["y-social-row", p.unseen && "new"] },
            h("b", null, `@${p.handle}`),
            h("span", null, p.text),
            h(
              "button",
              {
                class: "rlc-btn gold",
                "data-focus-key": `y-social/reply/${p.id}`,
                onclick: () => {
                  close();
                  answer(p.id, p.where);
                },
              },
              t("Antworten", "Reply")
            )
          )
        );
      }
      const foot = h("div", { class: "y-social-foot" });
      if (v.feuds.length) {
        foot.append(h("div", { class: "y-social-feuds" }, t("Fehden:", "Feuds:"), ...v.feuds.slice(0, 3).map((f) => h("span", { class: "rlc-chip bad" }, f.name))));
      }
      if (inHub()) {
        foot.append(
          h(
            "button",
            {
              class: "rlc-btn",
              "data-focus-key": "y-social/open",
              onclick: () => {
                close();
                try {
                  openY(v.open.length && v.open[0].where === "notifications" ? "notifications" : "home");
                } catch (e) {
                  ctx.log.warn("could not open the game's Y window:", e.message);
                }
              },
            },
            v.count > 3 ? t("Alle {n} auf Y", "All {n} on Y", { n: v.count }) : t("Auf Y öffnen", "Open Y")
          )
        );
      }
      if (foot.childNodes.length) box.append(foot);
      el.append(box);
    },
  });
};
