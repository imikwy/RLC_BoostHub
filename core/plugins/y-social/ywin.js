"use strict";

/**
 * New Y (window), the game's Y itself, in the game's own X look:
 *
 *  - Socials page: the feed preview is one big card (✕ opens Y); its posts and buttons take no controller focus
 *    and no clicks, the right stick scrolls it. "Most followers" fits the page (style: career-ui skin.css).
 *  - Y window (the game's xScreen): full screen, the site's own colours, fonts, avatars and icons. The game's rail
 *    re-ordered (For you, Notifications with its count, Profile, its Post button), the game's feed, and in the game's
 *    side column two boxes of ours in its own markup: "Your rivals" and open 1v1 challenges.
 *    On a post the controller stops on the author's name (✕: the profile) and the text (✕ or △/Y answers, □/X likes);
 *    the author's picture opens the profile with the mouse.
 *  - The reply list under a post: just the answers, with small chips for what each does (+Fans, −Coach, Rivalry),
 *    and a × to close it.
 *  - "Translate post" (the game's own link) for our posts too: they carry both languages.
 *  - Challenge posts carry "Annehmen / Ablehnen" as the site's own pill buttons.
 *  - "Posten" opens the composer in the site's own panel (.xm): kind, target, tone, the engine writes the text,
 *    preview, post. The game's free post (own words + GIF) is one row in it.
 *
 * The game's own logic stays: these are its functions (socialsHtml, xRailHtml, xSideHtml, postHtml, replyBoxHtml)
 * with a little added to what they return, drawn with its own classes (xs-nav, xs-post, xs-box, xs-row,
 * xs-follow, xm-*) and its own avatar code (xAvatarHtml / accountFaceHtml: the real player photos).
 */
module.exports = function activate(ctx) {
  const L = (de, en) => ({ de, en });
  const t = (de, en, vars) => ctx.t(L(de, en), vars);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const g = (name) => ctx.game.get(name);

  const view = () => {
    const s = ctx.game.snapshot();
    return (s && s.rlcCore && s.rlcCore.plugins && s.rlcCore.plugins[ctx.id]) || null;
  };
  const social = () => {
    const s = ctx.game.snapshot();
    return (s && s.social) || {};
  };
  const toast = (msg, kind) => {
    const st = g("showToast");
    if (typeof st === "function") st(msg, kind);
    else ctx.ui.toast(msg, kind);
  };
  async function refresh() {
    try {
      await ctx.game.refresh();
    } catch (e) {
      ctx.game.render();
    }
  }

  /** a player career is open: only there this plugin runs (plugin.json "careers"), so only there it changes Y */
  const ours = () => {
    const s = ctx.game.snapshot();
    return !!(s && s.career && s.career.mode === "player");
  };

  /**
   * a game function of the window, wrapped; quietly skipped when this game version lacks it. In a manager career
   * the game's own Y stays as it is (its own Post button too): our composer and replies need this plugin's main
   * part, which runs in player careers only.
   */
  function wrap(name, fn) {
    try {
      ctx.hooks.around(`hub:${name}`, (next, ...args) => (ours() ? fn(next, ...args) : next(...args)));
      return true;
    } catch (e) {
      ctx.log.warn(`game window part not found: ${name}`);
      return false;
    }
  }
  const safeHtml = (what, html, fn) => {
    try {
      return fn(html);
    } catch (e) {
      ctx.log.warn(`${what}:`, e);
      return html;
    }
  };
  /** press one of the game's own data-action buttons (its click handler sits on the document) */
  function gameAction(action, attrs, where) {
    const go = document.createElement("button");
    go.type = "button";
    go.hidden = true;
    go.setAttribute("data-action", action);
    for (const [k, v] of Object.entries(attrs || {})) go.setAttribute(k, v);
    (where || document.querySelector("#office-root .xs") || document.getElementById("app") || document.body).appendChild(go);
    go.click();
    go.remove();
  }

  // ------------------------------------------------------------------ Socials page: one card, a preview to scroll

  wrap("socialsHtml", (next, ...args) =>
    safeHtml("socials page", next(...args), (html) =>
      html
        .replace('<div class="clip clip-feed">', '<div class="clip clip-feed rlc-no-focus ys-preview" aria-hidden="true">')
        // where the controller starts on this page (the focus takes the first "picked" element when nothing is
        // focused yet; without it, it took the "Players" pill of Most followers)
        .replace(/<div class="panel clickable"( data-action="see-all" data-key="x")/, '<div class="panel clickable picked ys-card" data-focus-key="y-social/card"$1')
        // "Most followers": the card itself takes no controller focus (it held the Players / Clubs pills inside
        // it out of reach); a mouse click on it still opens the list in Y (our listener below)
        .replace(/<div class="card fifa clickable follow-card" data-action="x-top"( data-tab="[a-z]*")? role="button" tabindex="0">/, (m, tab) => `<div class="card fifa follow-card ys-follow" data-ys="top"${tab || ""}>`)
    )
  );

  // ------------------------------------------------------------------ Y window: the rail

  // The game's own rail, re-ordered: For you (its Home), Notifications (with its own count), Profile, then its Post
  // button (it opens our composer now; the game's free post with a GIF is one row in there), then the rest.
  wrap("xRailHtml", (next, ...args) =>
    safeHtml("y nav", next(...args), (html) => {
      const btns = {};
      html.replace(/<button class="xs-nav[^"]*" data-action="x-go" data-view="(\w+)">[\s\S]*?<\/button>/g, (m, v) => {
        btns[v] = m;
        return m;
      });
      if (!btns.home) return html;
      const logo = (html.match(/<div class="xs-logo"[\s\S]*?<\/div>/) || [""])[0];
      const forYou = btns.home.replace(/<span>[^<]*<\/span>/, `<span>${esc(t("Für dich", "For you"))}</span>`);
      const first = ["home", "notifications", "profile"];
      const main = [forYou, btns.notifications, btns.profile].filter(Boolean).join("");
      const rest = Object.keys(btns)
        .filter((k) => !first.includes(k))
        .map((k) => btns[k])
        .join("");
      const post = `<button class="xs-post" data-ys="compose" data-focus-key="y-social/compose">${esc(t("Posten", "Post"))}</button>`;
      return `<nav class="xs-rail">${logo}${main}${post}${rest ? `<div class="ys-rail-more">${rest}</div>` : ""}</nav>`;
    })
  );

  // ------------------------------------------------------------------ Y window: rivals and challenges on the right

  const LEVEL = { nemesis: L("Erzfeind", "Nemesis"), rival: L("Rivale", "Rival") };
  const STATUS = { pending: L("wartet", "pending"), accepted: L("angenommen", "accepted"), scheduled: L("angesetzt", "scheduled") };

  /** a player as the site's own row data, so its own avatar code draws the real photo (or its own fallback) */
  function accountRow(p) {
    const rowFor = g("xRowFor");
    let row = null;
    try {
      row = typeof rowFor === "function" ? rowFor("p" + p.id) : null;
    } catch (e) {
      row = null;
    }
    return row || { kind: "player", key: "p" + p.id, id: p.id, name: p.name, handle: p.handle, followers: 0, verified: false };
  }
  /** the game's own avatar: its photo of the player, else its own fallback */
  function avatarHtml(row, cls) {
    const f = g("xAvatarHtml") || g("accountFaceHtml");
    if (typeof f !== "function" || !row) return "";
    try {
      return f({ kind: "player", id: row.id, name: row.name, handle: row.handle, key: row.key }, cls);
    } catch (e) {
      return "";
    }
  }
  /** a BoostHub crew member's icon (his role's, in its colour; the crew plugin's badge, by player id), else nothing */
  const crewIcon = (row) => {
    if (!row || row.kind !== "player" || row.id == null) return "";
    const S = ctx.game.snapshot();
    const c = S && S.rlcCore && S.rlcCore.plugins && S.rlcCore.plugins.crew;
    const b = c && c.on && c.pids ? c.pids[row.id] : null;
    if (!b || !b.icon) return "";
    const de = ctx.i18n && typeof ctx.i18n.language === "function" && ctx.i18n.language() === "de";
    return `<span class="crew-badge crew-${esc(b.role)}" style="color:${esc(b.color)}" title="${esc(`${b.tag} · ${de ? b.de : b.en}`)}">${b.icon}</span>`;
  };
  const check = (row) => (row.verified ? `<span class="xs-check" title="${esc(t("Verifiziert", "Verified"))}">&#10004;</span>` : "") + crewIcon(row);
  const duelBtns = (cid, postId) =>
    `<button class="xs-follow sm" data-ys="duel" data-answer="accept" data-cid="${esc(cid)}" data-post="${postId == null ? "" : postId}">${esc(t("Annehmen", "Accept"))}</button>` +
    `<button class="xs-follow ghost sm" data-ys="duel" data-answer="decline" data-cid="${esc(cid)}" data-post="${postId == null ? "" : postId}">${esc(t("Ablehnen", "Decline"))}</button>`;

  /** the side column's boxes of ours, in the site's own box and row markup */
  function rivalsBoxHtml() {
    const v = view();
    if (!v) return "";
    const rivals = v.rivals || [];
    const ch = v.challenges || [];
    const rows = rivals
      .map((r) => {
        const row = accountRow(r);
        return (
          `<div class="xs-row" data-action="x-profile" data-key="p${r.id}" role="button" tabindex="0">` +
          avatarHtml(row, "xs-row-face") +
          `<div class="xs-row-text"><div class="xs-row-name">${esc(row.name)}${check(row)}</div>` +
          `<div class="xs-row-handle"><span class="ys-lvl ${r.level}">${esc(ctx.t(LEVEL[r.level] || LEVEL.rival))}</span>${r.team ? ` · ${esc(r.team)}` : ""}</div></div>` +
          `</div>`
        );
      })
      .join("");
    const duels = ch
      .filter((c) => c.other)
      .map((c) => {
        const row = accountRow(c.other);
        const open = c.incoming && c.status === "pending";
        const line = open
          ? t("fordert dich zum 1v1", "challenges you to a 1v1")
          : `${c.incoming ? t("1v1 gegen dich", "1v1 against you") : t("dein 1v1", "your 1v1")} · ${ctx.t(STATUS[c.status] || STATUS.pending)}`;
        return (
          // not a target itself when it holds buttons: the controller has to reach them
          `<div class="xs-row${open ? " ys-static" : ""}"${open ? "" : ` data-action="x-profile" data-key="p${row.id}" role="button" tabindex="0"`}>` +
          avatarHtml(row, "xs-row-face") +
          `<div class="xs-row-text"><div class="xs-row-name">${esc(row.name)}${check(row)}</div><div class="xs-row-handle">${esc(line)}</div></div>` +
          `</div>` +
          (open ? `<div class="ys-duel ys-duel-side">${duelBtns(c.id, c.postId)}</div>` : "")
        );
      })
      .join("");
    return (
      `<section class="xs-box ys-box">` +
      `<h2 class="xs-box-h">${esc(t("Deine Rivalen", "Your rivals"))}</h2>` +
      (rows || `<p class="ys-empty">${esc(t("Noch keine. Harte Wortgefechte auf Y können eine Rivalität starten.", "None yet. Heated exchanges on Y can start a rivalry."))}</p>`) +
      `</section>` +
      `<section class="xs-box ys-box">` +
      `<h2 class="xs-box-h">${esc(t("Offene Herausforderungen", "Open challenges"))}</h2>` +
      (duels || `<p class="ys-empty">${esc(v.hasRivals ? t("Keine offenen 1v1.", "No open 1v1s.") : t("1v1-Herausforderungen kommen mit dem Rivalen-Plugin.", "1v1 challenges come with the rivals plugin."))}</p>`) +
      `<button class="xs-box-more" data-ys="compose" data-kind="challenge">${esc(t("Zum 1v1 herausfordern", "Challenge to a 1v1"))}</button>` +
      `</section>`
    );
  }
  // the game's own side column (search, suggestions, most followed) with our two boxes under the search
  wrap("xSideHtml", (next, ...args) =>
    safeHtml("y side", next(...args), (html) => {
      const ours = rivalsBoxHtml();
      if (!ours) return html;
      const i = html.indexOf('<div class="xs-search">');
      const end = i >= 0 ? html.indexOf("</div>", i) : -1;
      if (end >= 0) return html.slice(0, end + 6) + ours + html.slice(end + 6);
      return html.replace('<aside class="xs-side">', () => `<aside class="xs-side">${ours}`);
    })
  );

  // ------------------------------------------------------------------ posts: focusable, challenge buttons

  function duelBarHtml(post) {
    const v = view();
    if (!v || post.challengeId == null) return "";
    const c = (v.challenges || []).find((x) => String(x.id) === String(post.challengeId));
    if (c && c.incoming && c.status === "pending")
      return `<div class="ys-duel">${duelBtns(c.id, post.id)}<span class="ys-note">${esc(t("1v1-Herausforderung", "1v1 challenge"))}</span></div>`;
    if (c) return `<div class="ys-duel"><span class="ys-note">1v1 · <b>${esc(ctx.t(STATUS[c.status] || STATUS.pending))}</b></span></div>`;
    if (post.duel) return `<div class="ys-duel"><span class="ys-note">1v1 · <b>${esc(post.duel === "accept" ? t("angenommen", "accepted") : t("abgelehnt", "declined"))}</b></span></div>`;
    return "";
  }
  // The game draws the post (its avatar with the real photo, its icons, its like and repost colours, the author's
  // name that opens the profile); we only add the focus attributes and, on a challenge, the pill buttons.
  wrap("postHtml", (next, post, ...rest) =>
    safeHtml("post", next(post, ...rest), (html) => {
      if (!post || post.id == null) return html;
      const bar = duelBarHtml(post);
      const xr = g("xReply");
      const open = !!(xr && xr.id === post.id);
      // The controller's stops on a post: the author's name (the game's own profile link, ✕ opens the profile) and
      // the text (✕ answers, △ answers, □ likes). They sit side by side, so the focus also reaches the translate
      // link, the reply list and Annehmen / Ablehnen under the text (it never moves into the element it is on).
      // With the reply list open its first answer takes the post's key: the controller lands there.
      const hasText = html.includes('<div class="x-text">');
      const key = open ? "" : ` data-focus-key="ypost/${post.id}"`;
      const prof = /class="x-name pname" data-action="x-profile"/.test(html);
      let out = html.replace('<article class="x-post', `<article ${hasText || open ? "" : `tabindex="0"${key} `}data-post-id="${post.id}"${prof ? " data-prof" : ""} class="ys-post x-post`);
      if (hasText) out = out.replace('<div class="x-text">', `<div class="x-text ys-focus" tabindex="0"${key}>`);
      out = out.replace('<div class="x-actions">', '<div class="x-actions rlc-no-focus">');
      if (bar) {
        // inside the post's body (its last </div>), under the actions and the reply list
        const end = out.lastIndexOf("</article>");
        const i = end >= 0 ? out.lastIndexOf("</div>", end) : -1;
        if (i >= 0) out = out.slice(0, i) + bar + out.slice(i);
      }
      return out;
    })
  );

  /** what an answer or an own post does, as small chips: + in the site's green, − in its red, the rest grey */
  const chipsHtml = (chips) =>
    Array.isArray(chips) && chips.length
      ? `<span class="ys-chips">${chips.map((c) => `<span class="ys-chip${c.s === "+" ? " up" : c.s === "-" ? " down" : ""}">${esc(c.t)}</span>`).join("")}</span>`
      : "";

  // The reply list: each answer is just its text, on the right small chips for what it does (no tone names);
  // "Ignorieren" a plain last row. A × on top closes it (the game's own Cancel), for the mouse.
  wrap("replyBoxHtml", (next, post, ...rest) =>
    safeHtml("reply box", next(post, ...rest), (html) => {
      const xr = g("xReply");
      const opts = (xr && xr.options) || [];
      const ours = opts.some((o) => o && Array.isArray(o.chips));
      let out = html.replace(/(<button class="x-reply-opt[^"]*" data-action="x-reply-pick" data-i="(\d+)")(>)([\s\S]*?)(<\/button>)/g, (m, open, i, gt, body, close) => {
        const o = opts[Number(i)];
        // the first answer carries the post's focus key: the controller lands on it when the list opens
        const key = Number(i) === 0 && post && post.id != null ? ` data-focus-key="ypost/${post.id}"` : "";
        if (!ours) return `${open}${key}${gt}${body}${close}`;
        // the tone's name (<b>) stays out: the game still gets the tone with the pick
        const text = body.replace(/^\s*<b>[\s\S]*?<\/b>\s*/, "");
        return `${open.replace('class="x-reply-opt', 'class="x-reply-opt ys-opt')}${key}${gt}<span class="ys-opt-text">${text}</span>${chipsHtml(o && o.chips)}${close}`;
      });
      // the header with the × goes right above the first answer (whatever the list's own wrapper is called)
      if (ours) {
        const at = out.search(/<button class="x-reply-opt/);
        const head = `<div class="ys-rbox-h"><span>${esc(t("Antworten", "Reply"))}</span><button type="button" class="ys-rbox-x rlc-no-focus" data-action="x-reply-cancel" aria-label="${esc(t("Schliessen", "Close"))}" title="${esc(t("Schliessen", "Close"))}">&times;</button></div>`;
        if (at >= 0) out = out.slice(0, at) + head + out.slice(at);
      }
      return out;
    })
  );

  // ------------------------------------------------------------------ "Translate post" for our posts
  //
  // The game offers it when it finds a post's text in its own line table. Ours carry both languages (main.js:
  // ylang, textEn, textDe), so here the game's own link and toggle (data-action "x-translate", its xTranslated set)
  // come for them too, in the game's words. The game's own posts are left as the game draws them.
  const uiLanguage = () => {
    try {
      // the game's own (a top-level name of its window script, set from window.I18N)
      const I = g("I18") || (typeof window !== "undefined" && (window.I18N || window.I18));
      if (I && typeof I.getLanguage === "function") return I.getLanguage();
    } catch (e) {
      /* the core's language below */
    }
    return ctx.i18n && typeof ctx.i18n.language === "function" ? ctx.i18n.language() : "en";
  };
  function otherText(post) {
    if (!post || !post.ylang || !post.textEn || !post.textDe) return null;
    // the text it shows now must still be the one written (the AI writer or the game may have changed it)
    if (post.text !== (post.ylang === "de" ? post.textDe : post.textEn)) return null;
    const ui = uiLanguage();
    if (ui === "de" && post.ylang !== "de") return { text: post.textDe, from: "en" };
    if (ui === "en" && post.ylang === "de") return { text: post.textEn, from: "de" };
    return null;
  }
  wrap("postTextHtml", (next, post, ...rest) =>
    safeHtml("post text", next(post, ...rest), (html) => {
      if (!post || post.id == null || html.includes('class="x-translate"')) return html;
      const alt = otherText(post);
      if (!alt) return html;
      const set = g("xTranslated");
      // the game's click handler keeps the id from data-id (a number or the attribute's text)
      const on = !!(set && typeof set.has === "function" && (set.has(post.id) || set.has(String(post.id)) || set.has(Number(post.id))));
      const tl = g("tl");
      const tr = (s) => (typeof tl === "function" ? tl(s) : s);
      const link = g("linkifyPost");
      const body = (s) => (typeof link === "function" ? link(s) : esc(s));
      const btn = (s) => `<button data-action="x-translate" data-id="${post.id}">${s}</button>`;
      const from = alt.from === "en" ? tr("Translated from English") : t("Aus dem Deutschen übersetzt", "Translated from German");
      return `<div class="x-text">${body(on ? alt.text : post.text)}</div><div class="x-translate">${on ? `${esc(from)} &middot; ${btn(esc(tr("Show original")))}` : btn(esc(tr("Translate post")))}</div>`;
    })
  );

  // ------------------------------------------------------------------ the controller on a post (Y window)

  const inY = (el) => !!(el && el.closest && el.closest(".xs"));
  let hinted = false;
  const clearHints = () => {
    if (!hinted) return;
    hinted = false;
    ctx.ui.setContextHints("y-social.post", []);
  };
  const press = (sel) => {
    const b = document.querySelector(sel);
    if (b) b.click();
    return !!b;
  };
  if (ctx.focus && typeof ctx.focus.onMark === "function") {
    ctx.focus.onMark((el) => {
      // on a post, or on Annehmen / Ablehnen in it (not in its open reply list: there ✕ picks the answer)
      const post = el && el.closest && inY(el) && !el.closest(".x-reply-box") ? el.closest("article.ys-post") : null;
      if (!post) return clearHints();
      const id = post.getAttribute("data-post-id");
      const hints = [];
      if (post.querySelector('[data-action="x-reply"]')) hints.push({ action: "aux2", key: "Y", label: t("Antworten", "Reply"), run: () => press(`article[data-post-id="${id}"] [data-action="x-reply"]`) });
      if (post.querySelector('[data-action="x-like"]')) hints.push({ action: "aux", key: "X", label: t("Gefällt mir", "Like"), run: () => press(`article[data-post-id="${id}"] [data-action="x-like"]`) });
      hinted = true;
      ctx.ui.setContextHints("y-social.post", hints);
    });
  }
  // ✕ on a focused post's text (a click without a mouse): open its replies
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target;
      if (!el || !el.matches || !el.matches("article.ys-post, article.ys-post .ys-focus") || e.detail !== 0 || !inY(el)) return;
      const post = el.closest("article.ys-post");
      const r = post && post.querySelector('[data-action="x-reply"]');
      if (r) r.click();
    },
    true
  );
  // the author's picture opens the profile too, like the name (the game's own link on the name)
  document.addEventListener("click", (e) => {
    const el = e.target && e.target.closest ? e.target : null;
    const post = el ? el.closest("article.ys-post[data-prof]") : null;
    // the picture column: anything of the post outside its body (the game's avatar markup varies by account kind)
    if (!post || !inY(post) || el === post || el.closest(".x-body") || el.closest("[data-action]")) return;
    const name = post.querySelector('.x-name.pname[data-action="x-profile"]');
    if (name) name.click();
  });

  // our own buttons in the game's window
  document.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-ys]") : null;
    if (!b || b.disabled) return;
    const what = b.getAttribute("data-ys");
    if (what === "top") {
      // the game's own "x-top" (Most followed in Y), unless a pill inside was clicked
      if (e.target.closest("[data-action]")) return;
      gameAction("x-top", { "data-tab": b.getAttribute("data-tab") || "players" }, b);
    } else if (what === "compose") {
      e.preventDefault();
      composer({ kind: b.getAttribute("data-kind") || null });
    } else if (what === "duel") {
      e.preventDefault();
      duel(b.getAttribute("data-cid"), b.getAttribute("data-post"), b.getAttribute("data-answer"));
    }
  });

  // ------------------------------------------------------------------ 1v1: Annehmen / Ablehnen

  const DUEL_ERR = {
    gone: L("Diese Herausforderung ist nicht mehr offen.", "This challenge is no longer open."),
    career: L("Keine Spieler-Karriere geladen.", "No player career loaded."),
    game: L("Das ging nicht (siehe Log).", "That did not work (see the log)."),
  };
  let duelBusy = false;
  async function duel(cid, postId, answer) {
    if (duelBusy) return;
    duelBusy = true;
    try {
      const id = cid === "" || cid == null ? null : isNaN(Number(cid)) ? cid : Number(cid);
      const r = await ctx.invoke("challenge.answer", { id, postId: postId ? Number(postId) : null, answer });
      if (!r || !r.ok) return toast(ctx.t(DUEL_ERR[r && r.error] || L(String((r && r.error) || "?"), String((r && r.error) || "?"))), "error");
      if (r.duel && r.duel.ok === false && r.duel.error) toast(String(r.duel.error), "error");
      else toast(answer === "accept" ? t("1v1 angenommen.", "1v1 accepted.") : t("1v1 abgelehnt.", "1v1 declined."), "ok");
      await refresh();
    } catch (e) {
      ctx.log.warn("duel:", e);
      toast(ctx.t(DUEL_ERR.game), "error");
    } finally {
      duelBusy = false;
    }
  }

  // ------------------------------------------------------------------ the composer ("Posten"): the site's own panel

  const KIND_DESC = {
    announce: L("Eine Ansage an alle, optional mit @", "A statement to everyone, @ optional"),
    challenge: L("Fordere jemanden zum 1v1 heraus", "Challenge someone to a 1v1"),
    praise: L("Lob für einen Spieler", "Praise a player"),
    critic: L("Kritik an einem Spieler", "Criticise a player"),
    mood: L("Wie es dir gerade geht", "How you feel right now"),
  };
  const SEARCH_ICON = '<svg class="xs-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5.5 12.5L21 21"/></svg>';
  const MAX = 280;

  let comp = null; // the open composer
  let loading = false;

  async function composer(start) {
    if (comp || loading) return;
    loading = true;
    let setup = null;
    try {
      setup = await ctx.invoke("compose.setup", {});
    } catch (e) {
      setup = null;
    }
    loading = false;
    if (!setup || !setup.ok) return toast(t("Posten geht gerade nicht.", "Posting is not possible right now."), "error");

    const st = { step: "kind", kind: null, target: null, tone: null, text: "", hint: "", own: false, n: 0, query: "", more: false, busy: false };
    const kindOf = (k) => setup.kinds.find((x) => x.key === k);
    if (start && start.kind && kindOf(start.kind)) {
      st.kind = start.kind;
      st.step = kindOf(start.kind).target === "none" ? "tone" : "target";
    }
    const so = social();
    const prompt = so.prompt && Array.isArray(so.prompt.options) && so.prompt.options.length ? so.prompt : null;
    const me = so.me || {};
    let dark = false;
    try {
      const f = g("xSiteDark");
      dark = typeof f === "function" && !!f();
    } catch (e) {
      dark = false;
    }

    // the game's own modal shell (xModalShell): .xm-wrap > .xm-back + .xm > .xm-bar
    const host = document.createElement("div");
    host.className = `xm-wrap ys-xm${dark ? " dark" : ""}`;
    document.body.appendChild(host);
    const popModal = ctx.focus && typeof ctx.focus.pushModal === "function" ? ctx.focus.pushModal(host) : null;
    let lastBack = 0;
    const offBack = typeof ctx.ui.onBack === "function" ? ctx.ui.onBack(() => (comp ? (back(), true) : false)) : null;
    const onKey = (e) => {
      if (e.key !== "Escape" || !comp) return;
      e.preventDefault();
      e.stopPropagation(); // not on to the game: it would close Y under the panel
      back();
    };
    window.addEventListener("keydown", onKey, true);
    comp = { host, close };

    function close() {
      if (!comp) return;
      comp = null;
      clearTimeout(st.qt);
      window.removeEventListener("keydown", onKey, true);
      if (typeof offBack === "function") offBack();
      host.remove();
      if (popModal) popModal();
      // the button that opened it is the place to go on from, not the X of the whole site
      const from = ctx.focus && document.querySelector('[data-focus-key="y-social/compose"]');
      if (from) setTimeout(() => from.isConnected && ctx.focus.mark(from), 0);
    }
    function back() {
      // the core's "back" and the Esc key can both come for one press
      const now = Date.now();
      if (now - lastBack < 120) return;
      lastBack = now;
      if (st.busy) return;
      if (st.step === "preview") go({ step: "tone", own: false });
      else if (st.step === "tone") go({ step: kindOf(st.kind).target === "none" ? "kind" : "target" });
      else if (st.step === "target") go({ step: "kind", query: "", more: false });
      else close();
    }
    function go(patch) {
      Object.assign(st, patch);
      paint(true);
    }

    // ---- markup: the site's rows (.xs-row), search (.xs-search), writing area (.xm-write) and buttons
    const row = (attrs, face, name, sub, first, right) =>
      `<button type="button" class="xs-row${first ? " picked" : ""}" ${attrs}>${face || ""}<div class="xs-row-text"><div class="xs-row-name">${name}</div>${sub ? `<div class="xs-row-handle">${sub}</div>` : ""}</div>${right || ""}</button>`;

    function targetsHtml() {
      const q = st.query.trim().toLowerCase();
      let list = setup.targets;
      if (q) list = list.filter((p) => p.name.toLowerCase().includes(q) || p.handle.includes(q) || String(p.team || "").toLowerCase().includes(q));
      const shown = list.slice(0, st.more || q ? 60 : 12);
      // a statement needs nobody: that comes first, not in a button below the whole list
      const everyone = !q && kindOf(st.kind).target === "optional" ? row(`data-ysc="notarget" data-focus-key="ys-comp/target/none"`, "", esc(t("An alle", "To everyone")), esc(t("Ohne @ posten", "Post without @")), true) : "";
      const rows = shown
        .map((p, i) => {
          const r = accountRow(p);
          const tag = p.level ? `<span class="ys-lvl ${p.level}">${esc(ctx.t(LEVEL[p.level]))}</span> · ` : p.mate ? `${esc(t("Mitspieler", "Teammate"))} · ` : "";
          return row(`data-ysc="target" data-v="${p.id}" data-focus-key="ys-comp/target/${p.id}"`, avatarHtml(r, "xs-row-face"), `${esc(r.name)}${check(r)}`, `${tag}@${esc(p.handle)}${p.team ? ` · ${esc(p.team)}` : ""}`, i === 0 && !q && !everyone);
        })
        .join("");
      const more = !st.more && !q && list.length > shown.length ? `<button type="button" class="xs-box-more" data-ysc="more">${esc(t("Mehr anzeigen", "Show more"))}</button>` : "";
      return everyone + (rows || `<p class="ys-sub">${esc(t("Niemand mit diesem Namen.", "Nobody by that name."))}</p>`) + more;
    }

    function bodyHtml() {
      const k = st.kind ? kindOf(st.kind) : null;
      if (st.step === "kind") {
        let out = `<div class="ys-list">`;
        out += setup.kinds.map((x, i) => row(`data-ysc="kind" data-v="${x.key}" data-focus-key="ys-comp/kind/${x.key}"`, "", esc(x.label), esc(ctx.t(KIND_DESC[x.key])), i === 0)).join("");
        out += row(`data-ysc="free"`, "", esc(t("Freier Post", "Free post")), esc(t("Eigene Worte, mit GIF", "Your own words, with a GIF")), false);
        out += `</div>`;
        if (prompt) {
          out += `<p class="ys-sub">${esc(t("Vorschläge vom Spiel", "Suggestions from the game"))}</p><div class="ys-list">`;
          out += prompt.options.map((p, i) => row(`data-ysc="prompt" data-v="${i}"`, "", esc(String(p.text || "")), "", false)).join("");
          out += `</div>`;
        }
        return { title: t("Posten", "Post"), sub: t("Was willst du posten?", "What do you want to post?"), body: out, foot: "" };
      }
      if (st.step === "target") {
        const body =
          `<div class="xs-search">${SEARCH_ICON}<input id="ys-search" type="search" placeholder="${esc(t("Spieler suchen", "Search a player"))}" value="${esc(st.query)}"></div>` +
          `<div class="ys-list" id="ys-targets">${targetsHtml()}</div>`;
        return { title: k.label, sub: t("An wen?", "To whom?"), body, foot: "" };
      }
      if (st.step === "tone") {
        // each tone with what it does, as the same chips as under a post
        const body = `<div class="ys-list">${k.tones
          .map((x, i) => {
            const chips = Array.isArray(x.chips) ? chipsHtml(x.chips) : "";
            return row(`data-ysc="tone" data-v="${x.key}" data-focus-key="ys-comp/tone/${x.key}"`, "", esc(x.label), chips ? "" : esc(x.hint), i === 0, chips);
          })
          .join("")}</div>`;
        return { title: k.label, sub: st.target ? `@${st.target.handle} · ${t("Welcher Ton?", "Which tone?")}` : t("Welcher Ton?", "Which tone?"), body, foot: "" };
      }
      // preview: the site's own writing area, with the user's own face
      const face = (() => {
        const f = g("accountFaceHtml");
        try {
          return typeof f === "function" ? f({ kind: "player", id: me.id, name: me.name, handle: me.handle }, "xm-face") : "";
        } catch (e) {
          return "";
        }
      })();
      const text = st.own
        ? `<textarea id="ys-text" class="xm-input" maxlength="${MAX}" rows="4" placeholder="${esc(t("Was gibt’s Neues?", "What’s happening?"))}">${esc(st.text)}</textarea>`
        : `<div class="xm-input ys-ro">${st.busy ? esc(t("Schreibt …", "Writing …")) : esc(st.text || "…")}</div>`;
      const effect = st.chips && st.chips.length ? `<div class="ys-effect">${chipsHtml(st.chips)}</div>` : st.hint ? `<div class="ys-effect">${esc(t("Wirkung", "Effect"))}: ${esc(st.hint)}</div>` : "";
      const body = `<div class="xm-write">${face}<div class="xm-col">${text}</div></div>` + effect;
      const can = !st.busy && st.text.trim().length > 0;
      const foot =
        `<div class="xm-foot">` +
        (st.own ? "" : `<button type="button" class="xs-follow ghost sm" data-ysc="again"${st.busy ? " disabled" : ""}>${esc(t("Neu schreiben", "Write again"))}</button><button type="button" class="xs-follow ghost sm" data-ysc="own">${esc(t("Eigener Text", "Own words"))}</button>`) +
        `<span class="xm-count" id="ys-count">${st.text.length}/${MAX}</span>` +
        `<button type="button" class="xm-post" data-ysc="post" data-focus-key="ys-comp/post"${can ? (st.own ? "" : ` data-focus-default="1"`) : " disabled"}>${esc(t("Posten", "Post"))}</button>` +
        `</div>`;
      return { title: k.label, sub: st.target ? `@${st.target.handle} · ${(k.tones.find((x) => x.key === st.tone) || {}).label || ""}` : (k.tones.find((x) => x.key === st.tone) || {}).label || "", body, foot };
    }

    function paint(moved) {
      if (!comp) return;
      const v = bodyHtml();
      const first = st.step === "kind" || (start && start.kind && st.step === "target" && st.kind === start.kind && !st.target);
      const xBtn = first
        ? `<button type="button" class="xm-x" data-ysc="close" aria-label="${esc(t("Schliessen", "Close"))}">&times;</button>`
        : `<button type="button" class="xm-x" data-ysc="back" aria-label="${esc(t("Zurück", "Back"))}">&larr;</button>`;
      host.innerHTML =
        `<div class="xm-back" data-ysc="close"></div>` +
        `<div class="xm" role="dialog" aria-label="${esc(v.title)}">` +
        `<div class="xm-bar">${xBtn}<div class="xm-title">${esc(v.title)}${v.sub ? `<small>${esc(v.sub)}</small>` : ""}</div></div>` +
        v.body +
        v.foot +
        `</div>`;
      if (moved && ctx.focus) {
        // a new step: the controller starts on its first row (marked "picked")
        setTimeout(() => {
          try {
            ctx.focus.unmark();
            ctx.focus.ensure();
          } catch (e) {
            /* the mouse is fine without */
          }
        }, 0);
      }
    }

    async function preview() {
      st.busy = true;
      st.step = "preview";
      paint(true);
      let r = null;
      try {
        r = await ctx.invoke("compose.preview", { kind: st.kind, tone: st.tone, target: st.target ? st.target.id : null, n: st.n });
      } catch (e) {
        r = null;
      }
      st.busy = false;
      st.text = r && r.ok ? r.text : "";
      st.hint = (r && r.hint) || "";
      st.chips = (r && Array.isArray(r.chips) && r.chips) || null;
      paint(true);
    }

    async function post() {
      if (st.busy || !st.text.trim()) return;
      st.busy = true;
      paint(false);
      let r = null;
      try {
        r = await ctx.invoke("compose.post", { kind: st.kind, tone: st.tone, target: st.target ? st.target.id : null, text: st.own ? st.text : "", n: st.n });
      } catch (e) {
        r = { ok: false, error: e.message };
      }
      st.busy = false;
      if (!r || !r.ok) {
        paint(false);
        return toast(t("Nicht gepostet: {e}", "Not posted: {e}", { e: (r && r.error) || "?" }), "error");
      }
      close();
      if (r.duel && r.duel.ok === false) toast(t("Gepostet. 1v1 nicht möglich: {e}", "Posted. No 1v1: {e}", { e: r.duel.error || "?" }));
      else if (r.answer) toast(t("Gepostet. @{h} antwortet schon.", "Posted. @{h} answers already.", { h: r.answer.handle }), "ok");
      else if (st.kind === "challenge") toast(t("Gepostet. Die Antwort kommt in den nächsten Tagen.", "Posted. The answer comes in the next days."), "ok");
      else toast(t("Gepostet.", "Posted."), "ok");
      await refresh();
    }

    async function promptPost(i) {
      const hub = window.hub;
      if (!hub || typeof hub.socialPost !== "function") return;
      const r = await hub.socialPost(i);
      if (!r || r.ok === false) return toast((r && r.error) || t("Nicht gepostet.", "Not posted."), "error");
      close();
      ctx.game.set("S", r);
      ctx.game.render();
      toast(t("Gepostet.", "Posted."), "ok");
    }

    host.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("[data-ysc]") : null;
      if (!b || b.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      const a = b.getAttribute("data-ysc");
      const v = b.getAttribute("data-v");
      if (a === "close") close();
      else if (a === "back") back();
      else if (a === "kind") {
        const k = kindOf(v);
        if (k) go({ kind: v, step: k.target === "none" ? "tone" : "target", target: null, tone: null, query: "", more: false });
      } else if (a === "free") {
        // the game's own Post window: free words and a GIF
        close();
        gameAction("x-tweet-open");
      } else if (a === "prompt") promptPost(Number(v));
      else if (a === "target") {
        const p = setup.targets.find((x) => String(x.id) === v);
        if (p) go({ target: p, step: "tone" });
      } else if (a === "more") go({ more: true });
      else if (a === "notarget") go({ target: null, step: "tone" });
      else if (a === "tone") {
        st.tone = v;
        st.n = 0;
        st.own = false;
        preview();
      } else if (a === "again") {
        st.n += 1;
        preview();
      } else if (a === "own") go({ own: true });
      else if (a === "post") post();
    });
    host.addEventListener("input", (e) => {
      const el = e.target;
      if (el && el.id === "ys-search") {
        st.query = el.value;
        clearTimeout(st.qt);
        // only the list is drawn again: the field keeps its caret
        st.qt = setTimeout(() => {
          const box = host.querySelector("#ys-targets");
          if (box) box.innerHTML = targetsHtml();
        }, 200);
      } else if (el && el.id === "ys-text") {
        st.text = el.value;
        const c = host.querySelector("#ys-count");
        if (c) c.textContent = `${st.text.length}/${MAX}`;
        const p = host.querySelector('[data-ysc="post"]');
        if (p) p.disabled = !st.text.trim();
      }
    });

    paint(true);
  }

  // other parts of the plugin open the composer too (the home card, the notification)
  ctx.ysocial = Object.assign(ctx.ysocial || {}, { composer, duel });
};
