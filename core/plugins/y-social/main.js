"use strict";

const engine = require("./engine");
const logic = require("./logic");
const ai = require("./ai");
const CR = require("./creators");

/**
 * New Y (main process).
 *
 * The game's Y: posts live in state.social.posts (pushPost), players post through playerPost (the game's voice),
 * posts that tag the user carry targetId + mention, the user answers with replyOptions / replyToPost (three fixed
 * tones with four fixed lines each). This plugin keeps that mechanism and its effects, and changes what is said:
 *
 *  - replyOptions: six tones (Nett, Cool, Elegant, Mutig, Kritisch, Feindlich) + Ignorieren, texts from the engine
 *  - replyToPost: the game's effects (followers, the author's morale) through the matching game tone, then our
 *    consequences (relations, fans, coach, mind, followers, timeline) and the thread goes on (answer, fans)
 *  - playerPost: the game's own mentions of the user are written by the engine (situation, relation, personality);
 *    after the user's series, the game's win/loss line of an opponent we let react is left out (ours replaces it;
 *    every other post of the game, the teammates' included, passes through untouched)
 *  - socialAfterMatch / finishEvent / day advance / timeline: our own situations, rate limited
 *  - the scene (day advance, socialTransfer): posts of other pros, clubs, media and fans, not about the user
 *  - answers: the family by what the post is (logic.replyFamily: praise, a declined 1v1, a rumour, ranked, ...)
 *    and marks by how a result went and who wrote it (engine.fits: "[rout]", "[mate]", ...)
 *  - postAsUser: the answer of the player the user called out is written by the engine
 *  - creators of the scene (the core's roster, ctx.career.creators; their words in creators.js): they post about the
 *    user after a ranked game against them (through y-posts), a title, an award or a big ranked milestone; the user
 *    can answer them, and what they think of the user is the relation "creator:<id>"
 *  - pushPost: every post aimed at the user gets the fields the game's window needs to show it (For you,
 *    Notifications, the badge on "Socials"), and a thread hangs on its first post (the window draws one level)
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ used: [], meta: {}, days: [], authors: {}, feuds: {}, teamId: null, lastDay: null, lastNote: {}, seq: 0, stats: {}, heat: [], followNoted: [], sceneDay: null, sceneAuthors: {}, sceneNoted: [], moves: [], creators: {}, creatorDay: null }),
  });
  const META_MAX = 400;

  const writer = ai.createWriter({ log: ctx.log });

  // ------------------------------------------------------------------ game access

  const fn = (name) => {
    const v = ctx.game.get("league", name);
    return typeof v === "function" ? v : null;
  };
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch (e) {
      return undefined;
    }
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      ctx.log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const isOurs = (state) => !!state && Array.isArray(state.players) && state.userPlayerId != null && ctx.game.runsFor(state) && ctx.career.isPlayer(state);

  const player = (state, id) => (id == null ? null : (state.players || []).find((p) => p.id === id) || null);
  const team = (state, id) => (id == null ? null : (state.teams || []).find((t) => t.id === id) || null);
  const user = (state) => player(state, state.userPlayerId);

  function handle(name) {
    const h = fn("handleFor");
    if (h) return h(name);
    const s = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return (s || "player").slice(0, 15);
  }
  const at = (p) => "@" + handle(p.name);

  function findPost(state, id) {
    const f = fn("findPost");
    if (f) return f(state, Number(id));
    const so = state.social || {};
    return (so.posts || []).find((p) => p.id === Number(id)) || (so.archive || []).find((p) => p.id === Number(id)) || null;
  }
  function canReply(state, post) {
    const f = fn("canReplyTo");
    if (f) return !!f(state, post);
    return !!post && !post.mine && !post.answered && post.targetId != null && post.targetId === state.userPlayerId && (post.tone === "callout" || !!post.mention);
  }

  // ------------------------------------------------------------------ the game's feed (Socials › Y)
  //
  // How the game's window shows posts (renderer, xFeedPosts / xNotificationsHtml / threadPosts):
  //  - "For you" keeps a post when it is the user's own, the own club's, by someone followed, aimed at the user
  //    (post.targetKey === "p" + userPlayerId), at most FEED_FRESH_DAYS old, or by a big account; the rest only
  //    by chance (1 in 4). The game itself never sets targetKey.
  //  - "Notifications" lists every post with mention; unseen ones (mention && !seen) are the yellow badge on
  //    "Socials" and are marked seen when that tab opens (social-seen -> markMentionsSeen).
  //  - Threads are drawn one level deep: answers to an answer are lost when the first post is on screen.
  // So: posts aimed at the user get targetKey, answerable ones are mentions, and a thread hangs on its first post.

  const FEED_FRESH_DAYS = 3; // the game's X_FRESH_DAYS
  const meKey = (state) => (state && state.userPlayerId != null ? "p" + state.userPlayerId : null);

  /** the first post of a thread */
  function rootOf(state, post) {
    let p = post;
    for (let n = 0; p && p.replyTo != null && n < 12; n++) {
      const up = findPost(state, p.replyTo);
      if (!up || up === p) break;
      p = up;
    }
    return p;
  }

  /** the fields the game's window needs to show a new post where the user finds it */
  function feedFields(state, post) {
    if (!post || typeof post !== "object") return post;
    if (post.replyTo != null) {
      const parent = findPost(state, post.replyTo);
      if (parent && parent.replyTo != null) {
        const root = rootOf(state, parent);
        if (root && root !== post) post.replyTo = root.id;
      }
    }
    const key = meKey(state);
    if (!post.mine && key && post.targetId != null && post.targetId === state.userPlayerId) {
      if (!post.targetKey) post.targetKey = key;
      if (post.mention == null && post.tone === "callout") {
        post.mention = true;
        if (post.seen == null) post.seen = false;
      }
    }
    return post;
  }

  /** what the game's window shows of a post the user can answer: "home" (For you), "notifications" or null */
  function whereShown(state, post) {
    if (post.targetKey && post.targetKey === meKey(state)) return "home";
    if (logic.daysBetween(post.date, state.currentDate) <= FEED_FRESH_DAYS) return "home";
    if (post.mention) return "notifications";
    return null;
  }

  // ------------------------------------------------------------------ the rivals plugin (optional)

  /** the rivals service when that plugin runs (rivalries, 1v1 challenges), else null */
  function rivalsSvc() {
    const s = ctx.services && typeof ctx.services.get === "function" ? ctx.services.get("rivals") : null;
    return s && typeof s.challenge === "function" ? s : null;
  }
  /** "nemesis", "rival" or null: from the rivals plugin, or from the relation both ways without it */
  function rivalLevel(state, pid) {
    const u = state && state.userPlayerId;
    if (pid == null || u == null || pid === u) return null;
    const r = rivalsSvc();
    if (r && typeof r.rivalry === "function") {
      try {
        const x = r.rivalry(pid);
        return x && (x.level === "nemesis" || x.level === "rival") ? x.level : null;
      } catch (e) {
        return null;
      }
    }
    const a = score(pid, u);
    const b = score(u, pid);
    if (a <= -70 && b <= -70) return "nemesis";
    if (a <= -40 && b <= -40) return "rival";
    return null;
  }
  /** a rival's or nemesis' tone (their posts sound like it) */
  function rivalTone(level, rand, tones) {
    const want = level === "nemesis" ? ["hostile", "salty", "tease"] : ["tease", "salty", "hostile"];
    const list = rand() < 0.35 ? [want[1], want[0], want[2]] : want;
    return list.find((t) => !tones || tones.includes(t)) || null;
  }
  const openChallenges = () => {
    const r = rivalsSvc();
    if (!r || typeof r.open !== "function") return [];
    try {
      return r.open() || [];
    } catch (e) {
      return [];
    }
  };

  /** what a thinks of b, read only (never creates a record) */
  function score(a, b) {
    const c = ctx.career;
    if (typeof c.score === "function") return Number(c.score(a, b)) || 0;
    const r = c.relations({ from: a, to: b }).find((x) => x.from === String(a) && x.to === String(b));
    return r ? Number(r.score) || 0 : 0;
  }

  const postLang = (state) => {
    const v = setting("language", state);
    if (v === "de" || v === "en") return v;
    return ctx.game.language() === "de" ? "de" : "en";
  };
  const uiLang = () => (ctx.game.language() === "de" ? "de" : "en");
  /** a hub text { de, en } in the game's language (ctx.t: other languages through the language packs) */
  const tx = (o, vars) => (typeof ctx.t === "function" ? ctx.t(o, vars) : uiLang() === "de" ? o.de : o.en);
  const spicy = (state) => setting("hostility", state) === "spicy";
  const withConsequences = (state) => setting("consequences", state) !== false;
  const personaOf = (author) => (author && author.id != null && author.id >= 0 ? engine.personaOf(author.id) : engine.PERSONAS[engine.hash32(String(author && author.handle)) % engine.PERSONAS.length]);

  function seasonStart(state) {
    return typeof state.seasonStart === "string" ? state.seasonStart : typeof state.startDate === "string" ? state.startDate : undefined;
  }

  // ------------------------------------------------------------------ our data per career

  function data(state) {
    const d = store.get(state);
    if (!Array.isArray(d.used)) d.used = [];
    if (!d.meta || typeof d.meta !== "object") d.meta = {};
    if (!Array.isArray(d.days)) d.days = [];
    if (!d.authors || typeof d.authors !== "object") d.authors = {};
    if (!d.feuds || typeof d.feuds !== "object") d.feuds = {};
    if (!d.lastNote || typeof d.lastNote !== "object") d.lastNote = {};
    if (!d.stats || typeof d.stats !== "object") d.stats = {};
    if (!Array.isArray(d.heat)) d.heat = [];
    if (!Array.isArray(d.followNoted)) d.followNoted = [];
    if (!d.sceneAuthors || typeof d.sceneAuthors !== "object") d.sceneAuthors = {};
    if (!Array.isArray(d.sceneNoted)) d.sceneNoted = [];
    if (!Array.isArray(d.moves)) d.moves = [];
    if (!d.creators || typeof d.creators !== "object") d.creators = {};
    return d;
  }
  function setMeta(d, id, m) {
    d.meta[id] = m;
    const ids = Object.keys(d.meta);
    if (ids.length > META_MAX) for (const k of ids.map(Number).sort((a, b) => a - b).slice(0, ids.length - META_MAX)) delete d.meta[k];
  }
  const seed = (d, ...parts) => `${parts.join(":")}:${(d.seq = (Number(d.seq) || 0) + 1)}`;

  // ------------------------------------------------------------------ both languages ("Translate post")
  //
  // The game's window offers "Translate post" under a post when it finds its text in the game's own line table
  // (postTranslation / I18.translatePost). Our texts are not in that table, so every post we write carries itself in
  // both languages: ylang (the language it is written in), textEn and textDe. The window (ywin.js, postTextHtml)
  // shows the game's own link and toggle for them. The second text is the same post written again in the other
  // language: same situation, tone, personality, names, seed and try (the part lists follow the same order).

  /** a slot value in both languages: bi((l) => logic.rivalText(l, h2h, feud)) */
  const bi = (f) => ({ de: f("de"), en: f("en") });

  /** the fields for both languages of a text written by an engine writer (o: what it was written with, w: the result) */
  function twin(write, o, w) {
    if (!w || !w.text || w.attempt == null) return {};
    const lang = o.lang === "de" ? "de" : "en";
    const other = engine.otherLang(lang);
    const alt = safe("second language", () => write({ ...o, lang: other, used: undefined, peek: true, strict: true, attempt: w.attempt }), null);
    if (!alt || !alt.text || alt.text === w.text) return {};
    return lang === "de" ? { ylang: "de", textDe: w.text, textEn: alt.text } : { ylang: "en", textEn: w.text, textDe: alt.text };
  }
  /** a post whose text was changed (the AI writer, own words): its second language no longer fits */
  function dropTwin(post) {
    if (!post) return;
    delete post.ylang;
    delete post.textEn;
    delete post.textDe;
  }

  // ------------------------------------------------------------------ heat and the mix of the feed
  //
  // "For you" should be the scene, not only the user: posts about the user are about 1 in 4 of the recent feed at
  // normal heat (fewer when the user is quiet, more after hostile replies, rivalries, streaks, with fame). Our posts
  // about the user wait when the feed is already that full of them; on quiet days the scene posts something else.

  const HEAT_DAYS = 21;
  const MIX_DAYS = 3;

  /** a reply or post of the user that heats things up (or calms them down) */
  function addHeat(state, w) {
    if (!w) return;
    const d = data(state);
    if (!Array.isArray(d.heat)) d.heat = [];
    d.heat.push({ d: state.currentDate, w });
    d.heat = d.heat.filter((e) => logic.daysBetween(e.d, state.currentDate) < HEAT_DAYS).slice(-60);
  }
  let heatMemo = null;
  /** 0..100 (logic.heat) */
  function heatOf(state) {
    const u = user(state);
    if (!u) return 30;
    const d = data(state);
    const key = `${state.currentDate}:${(d.heat || []).length}:${Object.keys(d.feuds).length}`;
    if (heatMemo && heatMemo.state === state && heatMemo.key === key) return heatMemo.v;
    const recent = (Array.isArray(d.heat) ? d.heat : []).reduce((n, e) => {
      const age = logic.daysBetween(e.d, state.currentDate);
      return age >= 0 && age < HEAT_DAYS ? n + (Number(e.w) || 0) * (1 - age / HEAT_DAYS) : n;
    }, 0);
    const rel = ctx.career.relations({ to: u.id }).filter((r) => /^\d+$/.test(String(r.from)));
    const st = logic.streakOf(logic.recentResults(state.fixtures, u.teamId));
    const v = logic.heat({
      recent,
      rivals: rel.filter((r) => r.score <= -40 && r.score > -70).length,
      nemesis: rel.filter((r) => r.score <= -70).length,
      feuds: Object.keys(d.feuds).length,
      streak: st,
      followers: u.followers || 0,
    });
    heatMemo = { state, key, v };
    return v;
  }
  /** the top-level posts of the last days: about the user (not by the user) and the rest */
  function feedMix(state, days) {
    const uid = state.userPlayerId;
    let about = 0;
    let other = 0;
    for (const p of (state.social && state.social.posts) || []) {
      if (!p || p.replyTo != null || p.mine || p.own) continue;
      if (logic.daysBetween(p.date, state.currentDate) > days) continue;
      if (p.targetId === uid || p.aboutId === uid) about++;
      else other++;
    }
    return { about, other };
  }
  /** is there room for one more post about the user in the feed (the cap of logic.mentionCap) */
  function roomForUser(state) {
    const m = feedMix(state, MIX_DAYS);
    if (m.about === 0) return true;
    return (m.about + 1) / (m.about + 1 + m.other) <= logic.mentionCap(heatOf(state));
  }

  // ------------------------------------------------------------------ posting

  function push(state, item) {
    if (!state.social) state.social = { posts: [], prompt: null };
    const pp = fn("pushPost");
    if (pp) return feedFields(state, pp(state, ctx.career.rand(`y:${state.currentDate}:${item.text}`), item));
    ctx.career.post(item, state);
    return feedFields(state, (state.social.posts || [])[0] || null);
  }
  function asPlayer(state, author, text, extra) {
    const t = team(state, author.teamId);
    return push(state, {
      kind: "player",
      authorId: author.id,
      name: author.name,
      handle: handle(author.name),
      club: t ? t.name : "Free agent",
      followers: author.followers || 0,
      verified: (author.followers || 0) >= 50000,
      text,
      ...extra,
    });
  }
  /** an account that is no player: its own name and checkmark when it has them (slipz: "RL Ranked Watch" with its
   *  checkmark posted, its answer came as plain "rlrankedwatch"), else the handle as the name */
  function asAccount(state, acc, text, extra) {
    return push(state, { kind: "fan", authorId: -1, viewer: true, name: acc.name || acc.handle, handle: acc.handle, club: "", followers: acc.followers, verified: !!acc.verified, text, ...extra });
  }

  /** the basic slots about the user */
  function baseSlots(state, lang) {
    const u = user(state);
    const t = u ? team(state, u.teamId) : null;
    return { target: u ? at(u) : "", name: u ? u.name : "", team: t ? t.name : "" };
  }

  /**
   * A post by someone else that tags the user.
   * author: { player } or { account }
   */
  function tag(state, o) {
    const u = user(state);
    if (!u) return null;
    // the feed is the scene, not only the user (o.cap false: an answer to something real, e.g. a 1v1 of the rivals plugin)
    if (o.cap !== false && !roomForUser(state)) return null;
    const d = data(state);
    const lang = postLang(state);
    const author = o.player || o.account;
    const persona = personaOf(author);
    const cond = Array.isArray(o.cond) ? o.cond.filter(Boolean) : [];
    const slots = { ...baseSlots(state, lang), ...(o.slots || {}), ...(cond.length ? { cond } : {}) };
    const wo = { sit: o.sit, tone: o.tone, lang, persona, slots, seed: seed(d, state.currentDate, o.sit, author.id != null ? author.id : author.handle), used: d.used, spicy: spicy(state), mustInclude: slots.target };
    const w = engine.writePost(wo);
    if (!w) return null;
    const replyable = o.replyable !== false;
    const extra = {
      targetId: u.id,
      tone: replyable ? logic.gameToneOf(o.sit, w.tone) : "respect",
      mention: replyable,
      seen: replyable ? false : undefined,
      ...twin(engine.writePost, wo, w),
      ...(o.extra || {}),
    };
    const post = o.player ? asPlayer(state, o.player, w.text, extra) : asAccount(state, o.account, w.text, extra);
    if (!post) return null;
    if (replyable) setMeta(d, post.id, { s: o.sit, t: w.tone, a: o.player ? o.player.id : "fan", d: 0, ...(cond.length ? { c: cond } : {}) });
    if (o.player) d.authors[o.player.id] = state.currentDate;
    received(state, u, o.sit, w.tone, !!o.player);
    if (o.sit === "challenge" && o.player && post.challengeId == null) safe("challenge", () => npcChallenge(state, post, o.player, u));
    if (replyable) announce(state, post, o.sit);
    upgrade(state, post, { sit: o.sit, tone: w.tone, persona, rel: o.player ? score(o.player.id, u.id) : null, slots, author: o.player ? at(o.player) : "@" + author.handle });
    if (o.sit === "challenge" || o.sit === "rival_jab")
      ctx.career.remember({ type: "y:post", text: `${author.name || author.handle}: ${o.sit}`, players: o.player ? [o.player.id, u.id] : [u.id], data: { sit: o.sit, tone: w.tone, postId: post.id, from: o.player ? o.player.id : null } });
    return post;
  }

  // ------------------------------------------------------------------ creators of the scene
  //
  // Who they are comes from the core's roster (ctx.career.creators, core/data/creators.json), how they talk from
  // creators.js. Their posts tag the user and can be answered; what they think of the user is "creator:<id>".

  /** a creator does not post about the user again for this many days */
  const CREATOR_GAP = 10;
  const roster = () => safe("creators", () => (ctx.career && ctx.career.creators) || null, null);

  /** the creator who wrote a post (ours carry creatorId; the game's own creator posts are kind "creator" + its id) */
  function creatorOfPost(state, post) {
    const r = roster();
    if (!r || !post) return null;
    if (post.creatorId != null) return r.get(post.creatorId);
    const m = data(state).meta[post.id];
    if (m && typeof m.a === "string" && m.a.startsWith("creator:")) return r.get(m.a);
    if (post.kind === "creator" && post.authorId != null) return r.get({ gameId: post.authorId });
    return null;
  }

  /** a creator's post: as the game's own creator account when the game knows them (its photo), else as an account */
  function asCreator(state, c, text, extra) {
    const known = c.gameId != null;
    return push(state, {
      kind: known ? "creator" : "fan",
      authorId: known ? c.gameId : -1,
      ...(known ? {} : { viewer: true }),
      name: c.name,
      handle: c.handle,
      club: "",
      followers: c.followers,
      verified: c.followers >= 50000,
      creatorId: c.id,
      text,
      ...extra,
    });
  }

  /**
   * A creator posts about the user (sit: creators.js SITS). o: { slots, mode, cap (false: always, it answers
   * something real), cond (["won"] / ["lost"]: how it went for the user) }. Returns the post or null.
   */
  function creatorTag(state, c, sit, o = {}) {
    const u = user(state);
    if (!u || !c || !c.posts) return null;
    if (o.cap !== false && !roomForUser(state)) return null;
    const d = data(state);
    const lang = postLang(state);
    const slots = { ...baseSlots(state, lang), ...(o.slots || {}) };
    const w = CR.write({ sit, style: c.style, platform: c.platform, mode: o.mode, slots, seed: seed(d, state.currentDate, "creator", sit, c.id), used: d.used, lang });
    if (!w) return null;
    const post = asCreator(state, c, w.text, { targetId: u.id, tone: logic.gameToneOf(sit, w.tone), mention: true, seen: false, ylang: w.ylang, textEn: w.textEn, textDe: w.textDe });
    if (!post) return null;
    engine.remember(d.used, w.text);
    const cond = Array.isArray(o.cond) ? o.cond.filter(Boolean) : [];
    setMeta(d, post.id, { s: "creator:" + sit, t: w.tone, a: c.key, d: 0, f: w.family, ...(cond.length ? { c: cond } : {}) });
    d.creators[c.id] = state.currentDate;
    d.creatorDay = state.currentDate;
    received(state, u, sit, w.tone, true);
    announce(state, post, sit);
    upgrade(state, post, { sit, tone: w.tone, persona: w.persona, rel: score(c.key, u.id), slots, author: "@" + c.handle });
    ctx.career.remember({ type: "y:creator", text: `${c.name}: ${sit}`, players: [u.id], data: { creator: c.id, sit, postId: post.id } });
    return post;
  }

  /** a creator to react to a big moment of the user: rather one who mainly plays RL, one who likes the user, one not heard from lately */
  function pickCreator(state, rand) {
    const r = roster();
    const u = user(state);
    if (!r || !r.size || !u) return null;
    const d = data(state);
    return r.pick(rand, {
      posts: true,
      weight: (c) => {
        const last = d.creators[c.id];
        if (last && logic.daysBetween(last, state.currentDate) < CREATOR_GAP) return 0;
        return (c.focus === "rl" ? 1.6 : 0.7) * Math.max(0.2, 1 + score(c.key, u.id) / 40);
      },
    });
  }

  /** now and then a creator reacts to a big moment (at most one creator post a day; "frequency" scales the chance) */
  function creatorMoment(state, sit, o) {
    if (!isOurs(state)) return null;
    const u = user(state);
    const d = data(state);
    if (!u || d.creatorDay === state.currentDate) return null;
    const rand = engine.rng(`creator-moment:${sit}:${o.key || ""}:${state.currentDate}`);
    const f = { low: 0.6, normal: 1, high: 1.4 }[setting("frequency", state)] || 1;
    if (rand() >= Math.min(0.95, (o.chance || 0.4) * f)) return null;
    const c = pickCreator(state, rand);
    if (!c) return null;
    const post = creatorTag(state, c, sit, { slots: o.slots, mode: o.mode, cap: o.cap });
    if (post && withConsequences(state)) ctx.career.relate(c.key, u.id, 1, `y: ${sit}`);
    return post;
  }

  /** a creator's post asked for through y-posts (e.g. the ranked plugin after a game against them) */
  function creatorServicePost(state, o) {
    const r = roster();
    const c = r ? r.get(o.creator) : null;
    const vars = o.vars || {};
    if (!c || !CR.SIT_KEYS.includes(vars.sit)) return null;
    const mode = Number(vars.mode) || 2;
    const slots = { score: bi((l) => scoreText(vars, null, l)), mode: `${mode}v${mode}` };
    for (const k of ["rank", "pos", "event", "award"]) if (vars[k] != null) slots[k] = vars[k];
    const cond = vars.userWon === true ? ["won"] : vars.userWon === false ? ["lost"] : [];
    const post = creatorTag(state, c, vars.sit, { slots, mode, cap: false, cond });
    return post ? post.id : null;
  }

  /** an NPC's "1v1 me" post: with the rivals plugin a real challenge (the post carries its id) */
  function npcChallenge(state, post, author, u) {
    const r = rivalsSvc();
    if (!r) return null;
    const res = r.challenge({ from: author.id, to: u.id, format: "1v1", via: "y", postId: post.id, text: post.text });
    if (res && res.ok && res.id != null) {
      post.challengeId = res.id;
      return res.id;
    }
    return null;
  }

  /** what a post about the user does to the user's mind */
  function received(state, u, sit, tone, byPro) {
    if (!withConsequences(state)) return;
    let mind = 0;
    if (tone === "hostile") mind = byPro ? -2 : -1.5;
    else if (tone === "salty") mind = -1;
    else if (tone === "warm" && sit !== "transfer" && sit !== "transfer_bye") mind = 1;
    if (mind) ctx.career.nudge(u, { mind }, `y: ${sit} (${tone})`);
  }

  /** tell the window: a post the user can answer */
  function announce(state, post, sit) {
    if (setting("prompts", state) === false) return;
    ctx.ui.push("mention", { id: post.id, name: post.name, handle: post.handle, text: post.text, sit, where: whereShown(state, post) || "notifications", challengeId: post.challengeId != null ? post.challengeId : null });
  }

  // ------------------------------------------------------------------ the AI writer (background, never blocking)

  function upgrade(state, post, info) {
    const cfg = ai.config((k) => setting(k, state));
    if (!cfg || !post) return;
    const lang = postLang(state);
    const facts = {};
    for (const [k, v] of Object.entries(engine.slotsFor(info.slots, lang))) if (v != null && v !== "" && k !== "target" && k !== "name" && k !== "cond") facts[k] = v;
    const context = {
      situation: info.sit,
      tone: info.tone,
      personality: info.persona,
      relation: info.rel,
      author: info.author,
      mustInclude: info.slots && info.slots.target ? info.slots.target : undefined,
      facts,
      example: post.text,
    };
    const original = post.text;
    const id = post.id;
    writer.write(cfg, context, lang).then((text) => {
      if (!text) return;
      safe("ai text", () => {
        const now = ctx.game.state();
        if (now !== state) return;
        const p = findPost(now, id);
        if (!p || p.answered || p.text !== original) return;
        p.text = text;
        // the AI's words: the engine's second language would be another post
        dropTwin(p);
        engine.remember(data(now).used, text);
        ctx.ui.push("updated", { id });
      });
    });
  }

  // ------------------------------------------------------------------ after a series of the user's team

  /** null while no series is being posted about; else the authors whose game lines are left out */
  let series = null;

  function opponents(state, oppTeam, fixture) {
    const lf = fn("lineupFor");
    let ids = [];
    try {
      ids = lf ? lf(state, oppTeam, fixture) || [] : [];
    } catch (e) {
      ids = [];
    }
    if (!ids.length) ids = (oppTeam.lineup && oppTeam.lineup.length ? oppTeam.lineup : oppTeam.playerIds || []).slice(0, 3);
    return ids.map((id) => player(state, id)).filter((p) => p && !p.isUser && !p.retired);
  }

  function planSeries(state, fixture) {
    if (!isOurs(state) || !fixture || fixture.duelId != null) return null;
    const u = user(state);
    if (!u) return null;
    const usf = fn("userSideId");
    let sideId = null;
    try {
      sideId = usf ? usf(state, fixture) : null;
    } catch (e) {
      sideId = null;
    }
    if (sideId == null) sideId = fixture.homeId === state.userTeamId || fixture.awayId === state.userTeamId ? state.userTeamId : null;
    if (sideId == null || (fixture.homeId !== sideId && fixture.awayId !== sideId)) return null;
    const lang = postLang(state);
    const facts = logic.seriesFacts(state, fixture, { teamId: sideId, lang, since: seasonStart(state) });
    if (!facts || !facts.opp) return null;
    const d = data(state);
    const f = logic.freq(setting("frequency", state));
    const rand = engine.rng(`series:${fixture.id}:${state.currentDate}`);
    const posts = [];
    // the words that depend on the language, in both (the second language of the posts)
    const bothScore = bi((l) => logic.scoreline(fixture, l));
    const bothStat = facts.played ? bi((l) => logic.statText(l, facts.lines, facts.mvp)) : "";
    const bothStreak = bi((l) => logic.streakText(l, facts.streak));

    // the other side reacts: the ones with the strongest feelings first
    // a rival or nemesis on the other side always has something to say
    const opp = opponents(state, facts.opp, fixture)
      .map((p) => {
        const level = rivalLevel(state, p.id);
        return { p, level, rel: score(p.id, u.id), k: (level === "nemesis" ? 200 : level ? 100 : 0) + Math.abs(score(p.id, u.id)) + (personaOf(p) === "salty" || personaOf(p) === "cocky" ? 12 : 0) + rand() * 25 };
      })
      .sort((a, b) => b.k - a.k);
    const sit = facts.won ? "lost_to_you" : "beat_you";
    const hostility = setting("hostility", state);
    // on the bench for the whole series: nobody of the other side talks to you about it (slipz: "im on bench yet
    // im getting told ggs & i was better side")
    const rivalsMet = facts.played ? opp.filter((x) => x.level) : [];
    const reactors = facts.played ? opp.slice(0, Math.max(rivalsMet.length, f.series >= 3 || (opp[1] && Math.abs(opp[1].rel) >= 40) ? 2 : 1)) : [];
    for (const r of reactors) {
      const persona = personaOf(r.p);
      // a rival: a GG through gritted teeth or a jab, by how bad it is
      const tone = (r.level && rivalTone(r.level, rand, engine.tonesOf(sit, lang))) || logic.pickTone({ sit, rel: r.rel, persona, rand, hostility, tones: engine.tonesOf(sit, lang) });
      const h2h = facts.h2h;
      const feud = !!d.feuds[r.p.id];
      posts.push({
        prio: (r.level ? 20 : 10) + Math.abs(r.rel) / 10,
        sit,
        tone,
        player: r.p,
        slots: {
          opp: facts.opp.name,
          myteam: facts.opp.name,
          event: facts.event,
          score: bothScore,
          stat: bothStat,
          rivalHistory: r.level || r.rel <= -40 || feud ? bi((l) => logic.rivalText(l, h2h, feud)) : "",
        },
      });
    }
    // the media notice when rivals met
    if (rivalsMet.length) {
      const top = rivalsMet[0];
      posts.push({ prio: 15, sit: "feud_news", tone: "neutral", account: logic.mediaAccount(`rival:${fixture.id}`), slots: { author: "@" + handle(top.p.name), rivalHistory: bi((l) => logic.rivalText(l, facts.h2h, true)) }, replyable: false });
    }

    // teammates: chemistry decides
    const mates = (state.players || []).filter((p) => p.teamId === u.teamId && p.id !== u.id && !p.retired && !p.isUser);
    const goodGame = facts.big || facts.mvp;
    for (const m of mates) {
      const chem = (score(m.id, u.id) + score(u.id, m.id)) / 2;
      if (facts.won && facts.played && goodGame && chem >= 10 && rand() < 0.5 + chem / 100) {
        posts.push({ prio: 6 + chem / 20, sit: "mate_hype", tone: "warm", player: m, slots: { stat: bothStat, streak: bothStreak } });
        break;
      }
      if (!facts.won && facts.played && chem <= -20 && rand() < 0.35 + -chem / 120) {
        posts.push({ prio: 7, sit: "mate_cold", tone: chem <= -45 ? "salty" : "neutral", player: m, slots: {} });
        break;
      }
    }

    // fans and media
    const fansRel = score("fans", u.id);
    if (facts.upset) posts.push({ prio: 9, sit: "upset", tone: rand() < 0.75 ? "warm" : "neutral", account: logic.mediaAccount(`${fixture.id}`), slots: { opp: facts.opp.name, score: bothScore, stat: bothStat } });
    else if (facts.big && facts.played) posts.push({ prio: 8, sit: "big_game", tone: fansRel < -25 && rand() < 0.5 ? "salty" : rand() < 0.8 ? "warm" : "neutral", account: logic.fanAccount(`${fixture.id}:big`), slots: { opp: facts.opp.name, stat: bothStat, streak: bothStreak } });
    if (facts.won && facts.streak.n >= 3 && rand() < 0.5) posts.push({ prio: 5, sit: "fan_praise", tone: "warm", account: logic.fanAccount(`${fixture.id}:praise`), slots: { streak: bothStreak } });
    if (!facts.won && fansRel > -15 && rand() < 0.3) posts.push({ prio: 4, sit: "fan_support", tone: "warm", account: logic.fanAccount(`${fixture.id}:support`), slots: {} });
    if (!facts.won && facts.played && (facts.streak.n >= 2 || fansRel <= -20) && rand() < 0.45 + facts.streak.n * 0.08) {
      const tone = facts.streak.n >= 4 || fansRel <= -40 ? "hostile" : "salty";
      posts.push({ prio: 5 + facts.streak.n, sit: "fan_hate", tone, account: logic.fanAccount(`${fixture.id}:hate`), slots: { streak: bothStreak } });
    }

    // how it went: "we had our chances" is no line after a beating
    const cond = [facts.margin, ...(facts.upset ? ["upset"] : [])];
    for (const p of posts) p.cond = cond;
    posts.sort((a, b) => b.prio - a.prio);
    // how many: the frequency setting scaled by the heat (a quiet career gets one reaction, a loud one more);
    // rivals' posts are not cut
    const count = Math.max(1, Math.round(f.series * Math.min(1.5, logic.heatRate(heatOf(state)))));
    const chosen = posts.slice(0, Math.max(count, posts.filter((x) => x.prio >= 15).length));
    // the other side's own game lines are replaced by ours (the teammates' own lines always stay: the game's scene)
    const suppress = new Set(setting("replaceGame", state) === false ? [] : chosen.filter((x) => x.player && x.player.teamId !== u.teamId && x.sit === sit).map((x) => x.player.id));
    return { facts, posts: chosen, suppress };
  }

  function runSeries(state, fixture, plan) {
    const u = user(state);
    if (!u) return;
    // a rival's word after a series always comes; the rest waits when the feed is full of the user already
    for (const p of plan.posts) tag(state, { sit: p.sit, tone: p.tone, player: p.player, account: p.account, slots: p.slots, cond: p.cond, replyable: p.replyable, cap: p.prio >= 15 ? false : undefined });
    if (withConsequences(state)) {
      const f = plan.facts;
      const fans = (f.won ? 1 : -1) + (f.big ? 1 : 0) + (f.upset ? 2 : 0) + (f.upsetAgainst ? -1 : 0);
      if (fans) ctx.career.relate("fans", u.id, fans, f.won ? "y: series won" : "y: series lost");
    }
  }

  // ------------------------------------------------------------------ titles

  function afterEvent(state, ev) {
    if (!isOurs(state) || !ev || ev.championId == null) return;
    const u = user(state);
    if (!u) return;
    const lang = postLang(state);
    const d = data(state);
    const rand = engine.rng(`event:${ev.id}:${state.currentDate}`);
    const hostility = setting("hostility", state);
    if (ev.championId === u.teamId) {
      // other pros react: the ones who feel strongly about the user first, then a random voice of the scene
      const rel = ctx.career.relations({ to: u.id }).filter((r) => /^\d+$/.test(r.from));
      const strong = rel.map((r) => player(state, Number(r.from))).filter((p) => p && !p.retired && p.teamId !== u.teamId && p.teamId >= 0);
      const pool = (state.players || []).filter((p) => !p.retired && p.teamId >= 0 && p.teamId !== u.teamId && !p.isUser && (p.followers || 0) > 2000);
      const authors = [];
      if (strong.length) authors.push(strong[0]);
      if (pool.length) authors.push(pool[Math.floor(rand() * pool.length)]);
      const limit = logic.freq(setting("frequency", state)).series;
      for (const a of [...new Set(authors)].slice(0, limit)) {
        const r = score(a.id, u.id);
        const tone = logic.pickTone({ sit: "title", rel: r, persona: personaOf(a), rand, hostility, tones: engine.tonesOf("title", lang) });
        const t = team(state, a.teamId);
        tag(state, { sit: "title", tone, player: a, slots: { event: ev.name, myteam: t ? t.name : "", rivalHistory: r <= -40 ? bi((l) => logic.rivalText(l, null, !!d.feuds[a.id])) : "" }, cap: false });
      }
      if (withConsequences(state)) ctx.career.relate("fans", u.id, 6, `y: won ${ev.name}`);
      safe("creator", () => creatorMoment(state, "title", { key: ev.id, chance: 0.55, slots: { event: ev.name }, cap: false }));
      return;
    }
    // lost the final: a rival on the champion's side may rub it in
    const st = ev.standings || [];
    if (st.length > 1 && st[1] && st[1].teamId === u.teamId) {
      const champ = team(state, ev.championId);
      const rival = (champ ? champ.playerIds || [] : []).map((id) => player(state, id)).filter((p) => p && score(p.id, u.id) <= -40)[0];
      if (rival) tag(state, { sit: "beat_you", tone: "hostile", player: rival, slots: { event: ev.name, myteam: champ.name, opp: champ.name, rivalHistory: bi((l) => logic.rivalText(l, null, true)) } });
    }
  }

  // ------------------------------------------------------------------ quiet days, transfers

  function isUnknownRoad(state) {
    try {
      const rtp = ctx.services && ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
      return !!(rtp && typeof rtp.isUnknown === "function" && rtp.isUnknown(state));
    } catch (e) {
      return false;
    }
  }

  function daily(state) {
    if (!isOurs(state)) return;
    const u = user(state);
    if (!u) return;
    const d = data(state), unknown = isUnknownRoad(state), club = team(state, u.teamId);
    const lang = postLang(state);

    // the user changed clubs
    if (d.teamId != null && u.teamId !== d.teamId && u.teamId >= 0 && !unknown && !club?.rlcFreeAgent) transfer(state, u, team(state, d.teamId), club);
    d.teamId = u.teamId;
    if (unknown) return;

    if (d.lastDay === state.currentDate) return;
    d.lastDay = state.currentDate;
    if (u.teamId < 0 || u.retired) return;
    const f = logic.freq(setting("frequency", state));
    d.days = d.days.filter((x) => logic.daysBetween(x, state.currentDate) < 7);
    if (d.days.includes(state.currentDate) || d.days.length >= f.week) return;
    // no extra noise on a day the user played (the series posts did that)
    const played = (state.fixtures || []).some((x) => x.played && x.date === state.currentDate && (x.homeId === u.teamId || x.awayId === u.teamId));
    if (played) return;
    const rand = engine.rng(`day:${state.currentDate}:${u.id}`);
    // a quiet career is talked about less, a controversial one more
    if (rand() > f.day * logic.heatRate(heatOf(state))) return;

    const known = ctx.career.relations({ to: u.id }).filter((r) => /^\d+$/.test(r.from)).map((r) => player(state, Number(r.from)));
    const others = (state.players || []).filter((p) => !p.retired && p.teamId >= 0 && p.teamId !== u.teamId && !p.isUser);
    const sample = [];
    for (let i = 0; i < 20 && others.length; i++) sample.push(others[Math.floor(rand() * others.length)]);
    const pros = [...new Set([...known, ...sample])].filter((p) => p && !p.retired && p.teamId >= 0 && p.teamId !== u.teamId && !p.isUser);
    const mates = (state.players || []).filter((p) => p.teamId === u.teamId && p.id !== u.id && !p.retired && !p.isUser);
    const results = logic.recentResults(state.fixtures, u.teamId);
    const env = {
      user: u,
      pros,
      mates,
      date: state.currentDate,
      score,
      persona: (id) => engine.personaOf(id),
      fansRel: score("fans", u.id),
      streak: logic.streakOf(results),
      recentAuthor: (id) => !!d.authors[id] && logic.daysBetween(d.authors[id], state.currentDate) < f.authorDays,
      rumourClub: windowOpen(state) ? rumourClub(state, u, rand) : null,
    };
    const c = logic.pickWeighted(logic.dailyCandidates(env), rand);
    if (!c) return;
    const hostility = setting("hostility", state);
    const streakText = bi((l) => logic.streakText(l, env.streak));
    let post = null;
    if (c.author === "fan") {
      const tone = c.sit === "fan_hate" ? (env.fansRel <= -40 || env.streak.n >= 4 ? "hostile" : "salty") : "warm";
      const last = results.length ? (state.fixtures || []).filter((x) => x.played && (x.homeId === u.teamId || x.awayId === u.teamId)).sort((a, b) => (String(a.date) < String(b.date) ? 1 : -1))[0] : null;
      post = tag(state, { sit: c.sit, tone, account: logic.fanAccount(`${state.currentDate}:${c.sit}`), slots: { streak: streakText }, cond: c.sit === "fan_support" && last ? [logic.marginOf(last)] : [] });
    } else if (c.author === "media") {
      post = tag(state, { sit: c.sit, tone: rand() < 0.7 ? "neutral" : "tease", account: logic.mediaAccount(`rumour:${state.currentDate}`), slots: { club: env.rumourClub } });
    } else {
      const p = player(state, c.id);
      if (!p) return;
      const r = score(p.id, u.id);
      const tone = c.author === "mate" ? (c.sit === "mate_hype" ? "warm" : r <= -45 ? "salty" : "neutral") : logic.pickTone({ sit: c.sit, rel: r, persona: personaOf(p), rand, hostility, tones: engine.tonesOf(c.sit, lang) });
      const t = team(state, p.teamId);
      const h2h = logic.headToHead(state.fixtures, p.teamId, u.teamId, seasonStart(state));
      post = tag(state, { sit: c.sit, tone, player: p, slots: { myteam: t ? t.name : "", streak: streakText, rivalHistory: bi((l) => logic.rivalText(l, h2h, !!d.feuds[p.id])) } });
    }
    if (post) d.days.push(state.currentDate);
  }

  /** is the transfer window open (the game's own) */
  function windowOpen(state) {
    const tw = fn("transferWindow");
    return !!(tw && safe("transfer window", () => { const w = tw(state); return !!(w && w.open); }, false));
  }
  /** a club that could want the user (a rumour, nothing more) */
  function rumourClub(state, u, rand) {
    const mine = logic.teamLevel(state, team(state, u.teamId));
    const list = (state.teams || []).filter((t) => t && t.id !== u.teamId && (t.playerIds || []).length >= 3 && logic.teamLevel(state, t) >= mine - 2);
    return list.length ? list[Math.floor(rand() * list.length) % list.length].name : null;
  }

  function transfer(state, u, from, to) {
    if (!to) return;
    const rand = engine.rng(`transfer:${u.id}:${state.currentDate}`);
    const slots = { club: to.name, oldclub: from ? from.name : "" };
    tag(state, { sit: "transfer", tone: "warm", account: logic.fanAccount(`${to.id}:welcome`), slots, replyable: true, cap: false });
    if (!from) return;
    // an old teammate says goodbye, the way the chemistry was
    const old = (from.playerIds || []).map((id) => player(state, id)).filter((p) => p && !p.retired && p.id !== u.id);
    if (!old.length) return;
    const m = old.sort((a, b) => Math.abs(score(b.id, u.id)) - Math.abs(score(a.id, u.id)))[0];
    const chem = (score(m.id, u.id) + score(u.id, m.id)) / 2;
    const tone = chem >= 10 ? "warm" : chem <= -15 ? "salty" : rand() < 0.5 ? "neutral" : "warm";
    tag(state, { sit: "transfer_bye", tone, player: m, slots, cap: false });
  }

  // ------------------------------------------------------------------ the scene (posts not about the user)
  //
  // The feed is mostly the game's own posts of the scene (chatter, results, transfers, club news); we never hold
  // those back. On top of them the scene gets more voices, by what happens: results of other teams (players and the
  // media, by how the series went), the next matches, transfers (the new and the old teammates), rumours in the
  // window, ranked (the ranked plugin's ladder when it runs), a teammate who is out, birthdays, scrims, streams,
  // clips, travel, memes, life, fans and clubs. Lively on days with matches, quiet on empty days, never spam
  // (logic.sceneBudget), and an author once in a few days. Real players and clubs: the window shows their picture
  // and opens their profile. Most of it is not about the user at all.

  const CITIES = ["Paris", "Berlin", "Copenhagen", "Madrid", "London", "Stockholm", "Dallas", "Los Angeles", "Montreal", "Riyadh", "Seoul", "Tokyo", "Sydney", "Lisbon", "Amsterdam", "Warsaw"];
  const SCENE_AUTHOR_DAYS = 4;
  /** the persona's own tone first (a salty pro is salty more often), else any tone the situation has */
  const PERSONA_TONE = { salty: "salty", cocky: "tease", funny: "tease", hype: "warm", humble: "warm", pro: "neutral" };

  /** active pros (the better known ones more often), not the user */
  function scenePros(state, u, rand, n, filter) {
    const d = data(state);
    const pool = (state.players || []).filter(
      (p) => p && !p.retired && !p.isUser && p.id !== u.id && p.teamId != null && p.teamId >= 0 && !p.absence && !(d.sceneAuthors[p.id] && logic.daysBetween(d.sceneAuthors[p.id], state.currentDate) < SCENE_AUTHOR_DAYS) && (!filter || filter(p))
    );
    if (!pool.length) return [];
    const out = [];
    const weight = (p) => 1 + Math.log10((p.followers || 0) + 10);
    const total = pool.reduce((s, p) => s + weight(p), 0);
    for (let i = 0; i < n * 4 && out.length < n; i++) {
      let r = rand() * total;
      const p = pool.find((x) => (r -= weight(x)) <= 0) || pool[pool.length - 1];
      if (!out.includes(p)) out.push(p);
    }
    return out;
  }
  const squadOf = (state, t) => (t ? (t.lineup && t.lineup.length ? t.lineup : t.playerIds || []) : []).map((id) => player(state, id)).filter((x) => x && !x.retired && !x.isUser);
  const teamName = (state, id) => (team(state, id) || {}).name || "";

  /**
   * One scene post. who: { player } | { club: team } | { account } (media and fans). Both languages, never a tag
   * of the user. o: { tone, cond }
   */
  function scenePost(state, who, sit, slots, rand, o = {}) {
    const d = data(state);
    const lang = postLang(state);
    const persona = who.player ? personaOf(who.player) : who.club || (who.account && who.account.media) ? "org" : "fan";
    const tones = engine.tonesOf(sit, lang);
    if (!tones.length) return null;
    const own = who.player && PERSONA_TONE[persona];
    const tone = o.tone && tones.includes(o.tone) ? o.tone : own && tones.includes(own) && rand() < 0.4 ? own : tones[Math.floor(rand() * tones.length) % tones.length];
    const key = who.player ? who.player.id : who.club ? "c" + who.club.id : who.account.handle;
    const cond = Array.isArray(o.cond) ? o.cond.filter(Boolean) : [];
    const wo = { sit, tone, lang, persona, slots: { ...slots, ...(cond.length ? { cond } : {}) }, seed: seed(d, "scene", sit, key, state.currentDate), used: d.used, spicy: spicy(state) };
    const w = engine.writePost(wo);
    if (!w) return null;
    const extra = { tone: w.tone === "warm" || w.tone === "neutral" ? "respect" : "cocky", yscene: sit, ...twin(engine.writePost, wo, w) };
    let post = null;
    if (who.player) {
      post = asPlayer(state, who.player, w.text, extra);
      if (post) d.sceneAuthors[who.player.id] = state.currentDate;
    } else if (who.club) {
      const t = who.club;
      post = push(state, { kind: "club", authorId: -1, clubId: t.id, name: t.name, handle: t.handle || handle(t.name), followers: t.followers || 0, verified: true, text: w.text, ...extra });
    } else post = asAccount(state, who.account, w.text, extra);
    return post;
  }

  /** what is going on today: results of other teams, the next matches, the window, transfers, absences, birthdays */
  function sceneDay(state, u) {
    const today = state.currentDate;
    const d = data(state);
    const results = (state.fixtures || []).filter((f) => f && f.played && f.duelId == null && logic.daysBetween(f.date, today) <= 1 && logic.daysBetween(f.date, today) >= 0 && f.homeId !== u.teamId && f.awayId !== u.teamId && !d.sceneNoted.includes("f" + f.id));
    const upcoming = (state.fixtures || []).filter((f) => f && !f.played && f.duelId == null && logic.daysBetween(today, f.date) >= 0 && logic.daysBetween(today, f.date) <= 3);
    const events = (state.events || []).filter((e) => e && e.startDate && logic.daysBetween(today, e.startDate) >= 1 && logic.daysBetween(today, e.startDate) <= 6 && e.championId == null);
    // the game's own posts of today that are not about the user (it was loud already?)
    const gameToday = ((state.social && state.social.posts) || []).filter((p) => p && p.date === today && p.replyTo == null && !p.yscene && !p.mine && p.targetId !== u.id).length;
    return { results, upcoming, events, window: windowOpen(state), gameToday };
  }

  /** a birthday today (a stable day of the year for every player) */
  function birthdayToday(state, p) {
    const t = Date.parse(state.currentDate + "T00:00:00Z");
    if (!isFinite(t)) return false;
    const y = new Date(t).getUTCFullYear();
    const doy = Math.floor((t - Date.UTC(y, 0, 1)) / 86400000);
    return engine.hash32("bday:" + p.id) % 365 === doy;
  }

  /** the ladder of the ranked plugin (read only): [{ p, pos, mode }] of pros, or [] */
  function rankedTop(state, rand) {
    const svc = ctx.services && typeof ctx.services.get === "function" ? safe("ranked service", () => ctx.services.get("ranked"), null) : null;
    if (!svc || typeof svc.top !== "function") return [];
    const mode = [1, 2, 3][Math.floor(rand() * 3) % 3];
    const top = safe("ranked top", () => svc.top(mode, 25), []) || [];
    const out = [];
    top.forEach((e, i) => {
      const m = /^p(\d+)$/.exec(String(e && e.key));
      const p = m ? player(state, Number(m[1])) : null;
      if (p && !p.isUser && !p.retired && p.id !== state.userPlayerId) out.push({ p, pos: i + 1, mode });
    });
    return out;
  }

  /** the scene's candidates for today: [{ weight, run() -> post|null }] */
  function sceneCandidates(state, u, day, rand) {
    const d = data(state);
    const out = [];
    const media = (k) => ({ ...logic.mediaAccount(`scene:${k}:${state.currentDate}`), media: true });
    const fan = (k) => logic.fanAccount(`scene:${k}:${state.currentDate}`);
    const noted = (k) => d.sceneNoted.includes(k);
    const note = (k) => {
      d.sceneNoted.push(k);
      if (d.sceneNoted.length > 300) d.sceneNoted = d.sceneNoted.slice(-300);
    };

    // results of other teams: the winners and the losers talk, the media report (by how it went)
    for (const f of day.results.slice()) {
      out.push({
        weight: 3,
        run: () => {
          note("f" + f.id);
          const homeWon = logic.userWon(f, "home");
          const win = homeWon ? f.homeId : f.awayId;
          const lose = homeWon ? f.awayId : f.homeId;
          const lw = logic.teamLevel(state, team(state, win));
          const ll = logic.teamLevel(state, team(state, lose));
          const cond = [logic.marginOf(f), ...(ll - lw >= 3 ? ["upset"] : [])];
          const score = bi((l) => logic.scoreline(f, l));
          if (rand() < 0.3) return scenePost(state, { account: media("result:" + f.id) }, "media_result", { myteam: teamName(state, win), opp: teamName(state, lose), score }, rand, { cond });
          const side = rand() < 0.62 ? win : lose;
          const squad = squadOf(state, team(state, side)).filter((p) => !(d.sceneAuthors[p.id] && logic.daysBetween(d.sceneAuthors[p.id], state.currentDate) < 1));
          if (!squad.length) return null;
          const p = squad[Math.floor(rand() * squad.length) % squad.length];
          const other = side === win ? lose : win;
          return scenePost(state, { player: p }, side === win ? "scene_win" : "scene_loss", { myteam: teamName(state, side), opp: teamName(state, other), score }, rand, { cond });
        },
      });
    }
    // the next matches: a pro, the club on matchday, the media
    if (day.upcoming.length) {
      const f = day.upcoming[Math.floor(rand() * day.upcoming.length) % day.upcoming.length];
      const side = rand() < 0.5 ? f.homeId : f.awayId;
      const opp = side === f.homeId ? f.awayId : f.homeId;
      const slots = { myteam: teamName(state, side), opp: teamName(state, opp) };
      out.push({
        weight: 2,
        run: () => {
          const r = rand();
          if (r < 0.3 && f.date === state.currentDate && team(state, side) && side !== u.teamId) return scenePost(state, { club: team(state, side) }, "org_matchday", slots, rand);
          if (r < 0.5) {
            const ev = (state.events || []).find((e) => e && e.id === f.eventId);
            return scenePost(state, { account: media("hype:" + f.id) }, "media_hype", { ...slots, event: ev ? ev.name : "" }, rand);
          }
          const p = squadOf(state, team(state, side)).filter((x) => !x.absence)[0];
          return p ? scenePost(state, { player: p }, "scene_hype", slots, rand) : null;
        },
      });
    }
    // travel and bootcamps before an event
    if (day.events.length) {
      const ev = day.events[Math.floor(rand() * day.events.length) % day.events.length];
      out.push({
        weight: 1.2,
        run: () => {
          const p = scenePros(state, u, rand, 1)[0];
          return p ? scenePost(state, { player: p }, "scene_travel", { event: ev.name, city: CITIES[engine.hash32(`city:${ev.id}:${p.teamId}`) % CITIES.length] }, rand) : null;
        },
      });
    }
    // transfers the game made: the new and the old teammates
    for (const m of d.moves.filter((x) => logic.daysBetween(x.date, state.currentDate) <= 3)) {
      out.push({
        weight: 2.5,
        run: () => {
          d.moves = d.moves.filter((x) => x !== m);
          const p = player(state, m.pid);
          if (!p || p.isUser || p.id === u.id) return null;
          const to = team(state, m.to);
          const from = team(state, m.from);
          const goingIn = to && rand() < 0.6;
          const mates = squadOf(state, goingIn ? to : from).filter((x) => x.id !== p.id && !x.absence);
          if (!mates.length) return null;
          const a = mates[Math.floor(rand() * mates.length) % mates.length];
          if (goingIn) return scenePost(state, { player: a }, "scene_move_in", { other: at(p), myteam: to.name }, rand);
          const chem = score(a.id, p.id);
          return scenePost(state, { player: a }, "scene_move_out", { other: at(p), club: to ? to.name : "", oldclub: from ? from.name : "" }, rand, { tone: chem <= -20 ? "salty" : chem >= 20 ? "warm" : undefined });
        },
      });
    }
    // rumours in the window (about others; the user's own rumours are posts about the user)
    if (day.window) {
      out.push({
        weight: 1.3,
        run: () => {
          const p = scenePros(state, u, rand, 1, (x) => (x.followers || 0) >= 2000)[0];
          const clubs = (state.teams || []).filter((t) => t && t.id !== p?.teamId && t.id !== u.teamId && (t.playerIds || []).length >= 3);
          if (!p || !clubs.length) return null;
          const club = clubs[Math.floor(rand() * clubs.length) % clubs.length];
          return scenePost(state, { account: media("rumour:" + p.id) }, "media_rumour", { other: at(p), club: club.name }, rand);
        },
      });
    }
    // a teammate who is out (ill or injured): get well soon
    for (const p of (state.players || []).filter((x) => x && x.absence && !x.isUser && x.teamId >= 0 && (x.absence.cat === "illness" || x.absence.cat === "injury") && logic.daysBetween(x.absence.since, state.currentDate) <= 2)) {
      const k = `abs:${p.id}:${p.absence.since}`;
      if (noted(k)) continue;
      out.push({
        weight: 2.5,
        run: () => {
          note(k);
          const mates = squadOf(state, team(state, p.teamId)).filter((x) => x.id !== p.id && !x.absence);
          if (!mates.length) return null;
          return scenePost(state, { player: mates[Math.floor(rand() * mates.length) % mates.length] }, "scene_getwell", { other: at(p) }, rand);
        },
      });
    }
    // birthdays (the known players)
    for (const p of (state.players || []).filter((x) => x && !x.retired && !x.isUser && x.teamId >= 0 && (x.followers || 0) >= 3000 && birthdayToday(state, x))) {
      const k = `bday:${p.id}:${String(state.currentDate).slice(0, 4)}`;
      if (noted(k)) continue;
      out.push({
        weight: 2,
        run: () => {
          note(k);
          const t = team(state, p.teamId);
          if (t && t.id !== u.teamId && rand() < 0.4) return scenePost(state, { club: t }, "org_birthday", { other: at(p) }, rand);
          const mates = squadOf(state, t).filter((x) => x.id !== p.id);
          return mates.length ? scenePost(state, { player: mates[Math.floor(rand() * mates.length) % mates.length] }, "scene_birthday", { other: at(p) }, rand) : null;
        },
      });
    }
    // ranked: the ladder of the ranked plugin (else the grind without a place)
    out.push({
      weight: 1,
      run: () => {
        const top = rankedTop(state, rand);
        const modeName = (m) => `${m}v${m}`;
        if (top.length) {
          const e = top[Math.floor(rand() * Math.min(top.length, 15)) % Math.min(top.length, 15)];
          const rank = "#" + e.pos;
          if (rand() < 0.35) return scenePost(state, { account: media("ranked:" + e.p.id) }, "media_ranked", { other: at(e.p), rank, mode: modeName(e.mode) }, rand);
          if (!(d.sceneAuthors[e.p.id] && logic.daysBetween(d.sceneAuthors[e.p.id], state.currentDate) < SCENE_AUTHOR_DAYS)) return scenePost(state, { player: e.p }, "scene_ranked", { rank, mode: modeName(e.mode) }, rand, { tone: e.pos <= 10 ? "warm" : undefined });
        }
        const p = scenePros(state, u, rand, 1)[0];
        return p ? scenePost(state, { player: p }, "scene_ranked", { mode: modeName([1, 2, 3][Math.floor(rand() * 3) % 3]) }, rand, { tone: rand() < 0.5 ? "neutral" : "salty" }) : null;
      },
    });
    // the everyday scene
    const pro = (sit, weight, slots) =>
      out.push({
        weight,
        run: () => {
          const p = scenePros(state, u, rand, 1)[0];
          return p ? scenePost(state, { player: p }, sit, slots ? slots(p) : { myteam: teamName(state, p.teamId) }, rand) : null;
        },
      });
    const otherPro = (p) => scenePros(state, u, rand, 3, (x) => x.teamId !== p.teamId).find((x) => x.id !== p.id);
    pro("scene_grind", 1.2);
    pro("scene_life", 1);
    pro("scene_clip", 0.8);
    pro("scene_meme", 0.7);
    pro("scene_stream", 0.8, (p) => {
      const o = otherPro(p);
      return { other: o ? at(o) : "" };
    });
    pro("scene_scrim", 0.9, (p) => {
      const t = team(state, p.teamId);
      const others = (state.teams || []).filter((x) => x && x.id !== p.teamId && x.id !== u.teamId && (!t || !x.region || x.region === t.region) && (x.playerIds || []).length >= 3);
      const o = others.length ? others[Math.floor(rand() * others.length) % others.length] : null;
      return { otherteam: o ? o.name : "", myteam: t ? t.name : "" };
    });
    pro("scene_banter", 1.1, (p) => {
      const o = otherPro(p);
      return o ? { other: at(o), otherteam: teamName(state, o.teamId), myteam: teamName(state, p.teamId) } : {};
    });
    out.push({
      weight: 0.8,
      run: () => {
        const o = scenePros(state, u, rand, 1)[0];
        const f = day.upcoming[0];
        return o ? scenePost(state, { account: fan("fan:" + o.id) }, "fan_scene", { other: at(o), otherteam: teamName(state, o.teamId), myteam: f ? teamName(state, f.homeId) : "", opp: f ? teamName(state, f.awayId) : "" }, rand) : null;
      },
    });
    out.push({
      weight: 0.6,
      run: () => {
        const list = (state.teams || []).filter((t) => t && t.id !== u.teamId && (t.playerIds || []).length >= 3 && (t.followers || 0) > 0);
        const t = list.length ? list[Math.floor(rand() * list.length) % list.length] : null;
        return t ? scenePost(state, { club: t }, "org_news", {}, rand) : null;
      },
    });
    return out;
  }

  function scene(state) {
    if (!isOurs(state)) return;
    const u = user(state);
    if (!u) return;
    const d = data(state);
    if (d.sceneDay === state.currentDate) return;
    d.sceneDay = state.currentDate;
    if (setting("scene", state) === false) return;
    const rand = engine.rng(`scene:${state.currentDate}:${u.id}`);
    const day = sceneDay(state, u);
    const mix = feedMix(state, MIX_DAYS);
    const recent = ((state.social && state.social.posts) || []).filter((p) => p && p.yscene && logic.daysBetween(p.date, state.currentDate) <= 2).length;
    const n = logic.sceneBudget({
      results: day.results.length,
      eventNear: day.upcoming.length > 0 || day.events.length > 0,
      window: day.window,
      gameToday: day.gameToday,
      short: Math.ceil(mix.about * 3) - mix.other,
      scale: logic.SCENE_SCALE[setting("frequency", state)] || 1,
      recent,
      rand,
    });
    // old authors: forgotten after a while
    for (const [k, v] of Object.entries(d.sceneAuthors)) if (logic.daysBetween(v, state.currentDate) > SCENE_AUTHOR_DAYS) delete d.sceneAuthors[k];
    d.moves = d.moves.filter((x) => logic.daysBetween(x.date, state.currentDate) <= 3).slice(-12);
    if (n <= 0) return;
    const cands = sceneCandidates(state, u, day, rand);
    let made = 0;
    for (let tries = 0; made < n && tries < n * 3 && cands.length; tries++) {
      const c = logic.pickWeighted(cands, rand);
      if (!c) break;
      cands.splice(cands.indexOf(c), 1);
      if (safe("scene post", () => c.run(), null)) made++;
    }
  }

  /** a transfer the game made: the teammates react on the next days (the user's own move is daily/transfer) */
  function noteMove(state, p, from, to) {
    if (!isOurs(state) || !p || p.isUser || p.id === state.userPlayerId) return;
    const d = data(state);
    d.moves.push({ pid: p.id, from: from ? from.id : null, to: to ? to.id : null, date: state.currentDate });
    if (d.moves.length > 12) d.moves = d.moves.slice(-12);
  }

  /** a post aimed at the user stays in "For you" for a week; then it is an old post like any other */
  const KEEP_DAYS = 7;
  function tidy(state) {
    if (!isOurs(state)) return;
    const key = meKey(state);
    for (const p of (state.social && state.social.posts) || []) {
      if (p && p.targetKey === key && !p.mine && logic.daysBetween(p.date, state.currentDate) > KEEP_DAYS && !(p.mention && !p.answered && !p.seen)) delete p.targetKey;
    }
  }

  // ------------------------------------------------------------------ new followers (the game's own "followed you")
  //
  // The game notes who follows the user (state.social.followedBy) and lists it under Notifications, by date, among the
  // mentions. A notable one (a known pro, a club, a creator) also gets a notification card, in the same queue as the
  // mentions, so the window does not only ever show players talking.

  /** the game lets a whole roster follow each other when a career starts, and counts the user in: nobody follows himself */
  function notYourself(state) {
    const so = state && state.social;
    if (!so || state.userPlayerId == null || !ctx.career.isPlayer(state)) return;
    const own = "p" + state.userPlayerId;
    for (const k of ["follows", "followedBy"]) {
      if (Array.isArray(so[k])) so[k] = so[k].filter((x) => String(x && typeof x === "object" ? x.key : x) !== own);
    }
  }

  function follows(state) {
    if (!isOurs(state)) return;
    notYourself(state);
    if (isUnknownRoad(state)) return;
    const u = user(state);
    if (!u || setting("prompts", state) === false) return;
    const d = data(state);
    const list = (state.social && state.social.followedBy) || [];
    const fresh = list.filter((f) => f && f.key && !f.seen && logic.daysBetween(f.date, state.currentDate) <= 1 && !d.followNoted.includes(f.key));
    let shown = 0;
    for (const f of fresh) {
      d.followNoted.push(f.key);
      if (shown >= 2) continue;
      const kind = String(f.key).charAt(0);
      const id = Number(String(f.key).slice(1));
      let acc = null;
      if (kind === "p") {
        const p = player(state, id);
        // "cool known players": someone with a following of note (or more than the user)
        if (p && ((p.followers || 0) >= 20000 || (p.followers || 0) > (u.followers || 0))) acc = { name: p.name, handle: handle(p.name), followers: p.followers || 0 };
      } else if (kind === "c") {
        const t = team(state, id);
        if (t) acc = { name: t.name, handle: t.handle || handle(t.name), followers: t.followers || 0 };
      } else if (kind === "k") {
        const cb = fn("creatorById");
        const c = cb ? safe("creator", () => cb(id), null) : null;
        if (c) acc = { name: c.name, handle: c.handle, followers: c.followers || 0 };
      }
      if (!acc) continue;
      shown++;
      ctx.ui.push("follow", { key: f.key, ...acc });
    }
    if (d.followNoted.length > 200) d.followNoted = d.followNoted.slice(-200);
  }

  // ------------------------------------------------------------------ records and awards from the timeline

  function fromTimeline(e) {
    const state = ctx.game.state();
    if (!isOurs(state) || !e || !e.data || !e.data.mine) return;
    if (e.type !== "record" && e.type !== "award") return;
    const u = user(state);
    if (!u || !(e.players || []).includes(u.id)) return;
    const d = data(state);
    if (d.lastNote[e.type] === state.currentDate) return;
    d.lastNote[e.type] = state.currentDate;
    const rand = engine.rng(`${e.type}:${state.currentDate}:${e.text}`);
    if (e.type === "record") {
      const stat = String(e.data.cat || "").split(".").pop();
      const record = bi((l) => {
        const w = engine.words(l);
        const unit = w.records[stat] || (stat === "margin" || stat === "total" ? w.records.goals : "");
        return e.data.v != null && unit ? `${e.data.v} ${unit}` : w.record;
      });
      tag(state, { sit: "record", tone: rand() < 0.7 ? "warm" : "neutral", account: logic.mediaAccount(`rec:${e.text}`), slots: { record } });
      if (withConsequences(state)) ctx.career.relate("fans", u.id, 2, "y: record");
    } else {
      const award = bi((l) => engine.words(l).awards[e.data.cat] || engine.words(l).award);
      const rival = ctx.career.relations({ to: u.id }).filter((r) => /^\d+$/.test(r.from) && r.score <= -40).map((r) => player(state, Number(r.from))).find(Boolean);
      if (rival && rand() < 0.35) tag(state, { sit: "award", tone: "salty", player: rival, slots: { award } });
      else tag(state, { sit: "award", tone: rand() < 0.75 ? "warm" : "neutral", account: logic.mediaAccount(`award:${e.text}`), slots: { award } });
      if (withConsequences(state)) ctx.career.relate("fans", u.id, 3, "y: award");
      safe("creator", () => creatorMoment(state, "award", { key: e.text, chance: 0.3, slots: { award }, cap: false }));
    }
  }

  // ------------------------------------------------------------------ replies

  /** who wrote a post, as the answers see it */
  function whoOf(state, post) {
    const u = user(state);
    const authorP = post && post.kind === "player" && post.authorId >= 0 ? player(state, post.authorId) : null;
    const creator = authorP ? null : creatorOfPost(state, post);
    return { authorP, creator, mate: !!authorP && !!u && authorP.teamId === u.teamId, fan: !authorP && !creator };
  }
  /** the family of answers to a post (what it is: praise, a declined 1v1, a rumour, ...) */
  function familyOf(state, post) {
    const w = whoOf(state, post);
    return logic.replyFamily(data(state).meta[post.id], post, { mate: w.mate, fan: w.fan });
  }
  /** the marks the answers are chosen by: how the result went, who wrote it */
  function replyCond(state, post) {
    const w = whoOf(state, post);
    const m = data(state).meta[post.id];
    const c = m && Array.isArray(m.c) ? m.c.slice() : [];
    c.push(w.mate ? "mate" : w.authorP || w.creator ? "pro" : "fan");
    return c;
  }

  /** the user's reply options for a post: [{ key, label, text }] */
  function optionsFor(state, post) {
    const d = data(state);
    const lang = postLang(state);
    const ui = uiLang();
    const family = familyOf(state, post);
    const u = user(state);
    const authorP = post.kind === "player" && post.authorId >= 0 ? player(state, post.authorId) : null;
    const creator = authorP ? null : creatorOfPost(state, post);
    const rel = authorP ? score(authorP.id, state.userPlayerId) : creator ? score(creator.key, state.userPlayerId) : score("fans", state.userPlayerId);
    const level = authorP ? rivalLevel(state, authorP.id) : null;
    const mate = !!authorP && !!u && authorP.teamId === u.teamId;
    const persona = creator ? CR.PERSONA[creator.style] || "humble" : personaOf(authorP || { handle: post.handle });
    const duel = family === "challenge" || post.challengeId != null;
    const fan = !authorP && !creator;
    const what = { lang: ui, family, rel, rival: level, duel, mate, fan, t: tx };
    const effects = (key) => logic.consequences({ tone: key, family, mate, persona, fan });
    const hint = (key) => logic.effectHint(effects(key), { ...what, tone: key });
    const chips = (key) => logic.effectChips(effects(key), { ...what, tone: key });
    return logic.TONES.map((t) => {
      if (t.key === "ignore") return { key: t.key, label: logic.toneLabel(t.key, ui), text: engine.ignoreText(ui), hint: hint(t.key), chips: [] };
      const w = engine.writeReply(replyWriting(state, post, family, t.key));
      return { key: t.key, label: logic.toneLabel(t.key, ui), text: w ? w.text : "", hint: hint(t.key), chips: chips(t.key) };
    }).filter((o) => o.text);
  }
  /** how the reply in a tone is written (the same again when it is posted: its second language) */
  function replyWriting(state, post, family, key) {
    const d = data(state);
    return { family, tone: key, lang: postLang(state), slots: { cond: replyCond(state, post) }, seed: `opt:${post.id}:${key}:${d.stats.replies || 0}`, used: d.used, peek: true };
  }

  /** while the rivals plugin answers a challenge for us: its posts about it join our thread */
  let answering = null;

  /** the user answered a 1v1 challenge post: through the rivals plugin (when it runs) */
  function duelAnswer(state, post, key, accept, replyId) {
    const ans = logic.challengeAnswer(key, accept);
    const r = rivalsSvc();
    if (!r || !ans) return { ans, via: null };
    let cid = post.challengeId;
    if (cid == null && ans === "accept" && post.kind === "player" && post.authorId >= 0) {
      const c = r.challenge({ from: post.authorId, to: state.userPlayerId, format: "1v1", via: "y", postId: post.id, text: post.text });
      if (c && c.ok && c.id != null) cid = post.challengeId = c.id;
    }
    if (cid == null) return { ans, via: null };
    const out = { ans, via: "rivals", ok: false, error: null, npc: null };
    answering = { postId: post.id, replyId: replyId == null ? null : replyId, out };
    try {
      const x = r.answer(cid, ans);
      out.ok = !!(x && x.ok);
      out.error = (x && x.error) || null;
    } finally {
      answering = null;
    }
    post.duel = ans;
    return out;
  }

  function removePost(state, post) {
    const list = state.social && state.social.posts;
    if (!list || !post) return;
    const i = list.indexOf(post);
    if (i >= 0) list.splice(i, 1);
  }

  /**
   * After the game posted the user's reply: our consequences, the author's answer and the fans.
   * @returns {any} the answer post or null
   */
  function continueThread(state, post, reply, key, family, accept, duel) {
    const u = user(state);
    const d = data(state);
    const lang = postLang(state);
    const meta = d.meta[post.id] || null;
    const depth = meta && meta.d ? meta.d : 0;
    const authorP = post.kind === "player" && post.authorId >= 0 ? player(state, post.authorId) : null;
    // a creator of the scene: a person with an opinion of the user ("creator:<id>"), not the fans as a whole
    const creator = authorP ? null : creatorOfPost(state, post);
    const author = authorP || creator || { handle: post.handle, name: post.name };
    const persona = creator ? CR.PERSONA[creator.style] || "humble" : personaOf(authorP || author);
    const rand = engine.rng(`thread:${post.id}:${key}:${state.currentDate}`);
    const relBefore = authorP ? score(authorP.id, u.id) : creator ? score(creator.key, u.id) : score("fans", u.id);
    const isDuel = family === "challenge" || !!duel;
    const m = logic.answerMood(isDuel ? "challenge" : family, key, persona, relBefore, rand, duel && duel.ans ? duel.ans === "accept" : accept);
    const mate = !!authorP && authorP.teamId === u.teamId;
    const c = logic.consequences({ tone: key, family, mate, mood: m.mood, persona, fan: !authorP && !creator });

    if (withConsequences(state) && c) {
      const why = `y: ${key} reply`;
      if (authorP && c.a) ctx.career.relate(authorP.id, u.id, c.a, why);
      if (authorP && c.u) ctx.career.relate(u.id, authorP.id, c.u, why);
      if (creator && c.a) ctx.career.relate(creator.key, u.id, c.a, why);
      if (creator && c.u) ctx.career.relate(u.id, creator.key, c.u, why);
      if (c.fans) ctx.career.relate("fans", u.id, c.fans, why);
      if (c.coach) ctx.career.relate(`coach:${u.teamId}`, u.id, c.coach, `y: ${key} in public`);
      if (c.mind) ctx.career.nudge(u, { mind: c.mind }, why);
      const bump = fn("bumpFollowers");
      if (bump && c.reach > 0) bump(state, u, c.reach, rand);
      if (reply && c.likes) reply.likes = Math.max(0, Math.round((reply.likes || 0) * c.likes * (1 + logic.clamp(score("fans", u.id), -60, 60) / 200)));
    }

    // the author answers
    let answer = null;
    // the rivals plugin already had the author answer (through our y-posts service)
    if (duel && duel.npc != null) answer = findPost(state, duel.npc);
    else if (m.mood && reply) {
      const ao = { mood: m.mood, lang, persona, seed: seed(d, "answer", post.id, key), used: d.used, spicy: spicy(state), mustInclude: at(u) };
      const w = engine.writeAnswer(ao);
      if (w) {
        const more = logic.continues(m.mood, depth + 1);
        // an answer the user can answer again is a mention: the game counts it (badge) until it is seen
        const extra = { targetId: u.id, tone: more ? "callout" : "respect", mention: more, seen: more ? false : undefined, replyTo: reply.id, ...twin(engine.writeAnswer, ao, w) };
        answer = authorP ? asPlayer(state, authorP, w.text, extra) : creator ? asCreator(state, creator, w.text, extra) : asAccount(state, { name: post.name, handle: post.handle, followers: post.followers || 100, verified: !!post.verified }, w.text, extra);
        if (answer && more) setMeta(d, answer.id, { s: "answer", t: "hostile", a: authorP ? authorP.id : creator ? creator.key : "fan", d: depth + 1, f: logic.MOOD_FAMILY[m.mood] || "attack" });
      }
    }

    // the fans under it
    const fk = reply ? logic.fanReaction(key, score("fans", u.id), rand) : null;
    if (fk) {
      const fo = { kind: fk, lang, slots: { target: at(u) }, seed: seed(d, "fan", post.id), used: d.used };
      const w = engine.writeFan(fo);
      if (w) asAccount(state, logic.fanAccount(`${post.id}:${fk}`), w.text, { targetId: u.id, tone: "respect", mention: false, replyTo: reply.id, ...twin(engine.writeFan, fo, w) });
    }

    // the career's memory
    ctx.career.remember({
      type: "y:reply",
      text: `${u.name} -> ${author.name || author.handle}: ${key}`,
      players: authorP ? [u.id, authorP.id] : [u.id],
      data: { tone: key, family, mood: m.mood || null, postId: post.id, replyId: reply ? reply.id : null, author: authorP ? authorP.id : creator ? creator.key : null },
    });
    // without the rivals plugin our own record of it (rivals reads these once)
    if (isDuel && authorP && !rivalsSvc()) {
      const accepted = key !== "ignore" && !!m.accepted;
      ctx.career.remember({
        type: "y:challenge",
        text: `${authorP.name} vs ${u.name}: 1v1 ${accepted ? "accepted" : "declined"}`,
        players: [authorP.id, u.id],
        data: { from: authorP.id, to: u.id, format: "1v1", accepted, postId: post.id },
      });
    }
    if (authorP) feudCheck(state, u, authorP);
    d.stats.replies = (Number(d.stats.replies) || 0) + 1;
    d.stats[key] = (Number(d.stats[key]) || 0) + 1;
    return { answer, mood: m.mood || null };
  }

  /** both sides at -40 or lower: a feud (the rival feature builds on it) */
  function feudCheck(state, u, p) {
    const d = data(state);
    if (d.feuds[p.id]) return;
    const a = score(p.id, u.id);
    const b = score(u.id, p.id);
    if (a > -40 || b > -40) return;
    d.feuds[p.id] = state.currentDate;
    addHeat(state, 3);
    ctx.career.remember({ type: "y:feud", text: `${p.name} vs ${u.name}`, players: [u.id, p.id], data: { a: p.id, b: u.id, scoreAB: a, scoreBA: b } });
    const h2h = logic.headToHead(state.fixtures, p.teamId, u.teamId, seasonStart(state));
    tag(state, { sit: "feud_news", tone: "neutral", account: logic.mediaAccount(`feud:${p.id}`), slots: { author: at(p), rivalHistory: bi((l) => logic.rivalText(l, h2h, false)) }, replyable: false, cap: false });
  }

  // ------------------------------------------------------------------ hooks into the game's Y

  function hook(kind, id, f) {
    if (!ctx.hooks.has(id)) {
      ctx.log.warn(`game part not found: ${id} (that part of Y neu is off)`);
      return false;
    }
    ctx.hooks[kind](id, f);
    return true;
  }

  // every post of the game (and ours) goes through pushPost: the fields its window needs (see "the game's feed")
  hook("around", "league:pushPost", function (next, state, rand, item) {
    const post = next(state, rand, item);
    if (post && typeof post === "object" && isOurs(state)) safe("feed fields", () => feedFields(state, post));
    return post;
  });

  hook("around", "league:replyOptions", function (next, state, post) {
    if (!isOurs(state) || !post || !canReply(state, post)) return next(state, post);
    // tone: the game matches its own tone by it (and we map it back in replyToPost); the window shows the text and
    // the chips (what it does), not the tone's name
    return safe("reply options", () => optionsFor(state, post).map((o) => ({ tone: o.label, text: o.text, hint: o.hint, chips: o.chips })), null) || next(state, post);
  });

  hook("around", "league:replyToPost", function (next, state, id, text, tone) {
    if (!isOurs(state)) return next(state, id, text, tone);
    const post = findPost(state, Number(id));
    if (!post || !canReply(state, post)) return next(state, id, text, tone);
    const d = data(state);
    const family = familyOf(state, post);
    let key = tone === "y:decline" ? "decline" : logic.toneKey(tone);
    let accept = null;
    if (!key) {
      // written by hand (the game sends its own tone): read what it means
      const c = logic.classify(text);
      key = c.tone;
      accept = c.accept;
    }
    if (key === "ignore") {
      post.answered = true;
      post.seen = true;
      safe("ignore", () => continueThread(state, post, null, "ignore", family, false));
      return { ok: true, gain: 0, post: null, back: null, ignored: true, tone: "ignore" };
    }
    const gameTone = key === "decline" ? "humble" : (logic.TONES.find((t) => t.key === key) || {}).game || "respect";
    const res = next(state, id, text, gameTone);
    if (!res || !res.ok) return res;
    const isDuel = family === "challenge" || post.challengeId != null;
    post.seen = true;
    // the conversation stays in "For you" (also an older post the user found under Notifications)
    for (const p of [post, rootOf(state, post)]) if (p && !p.targetKey && p.targetId === state.userPlayerId) p.targetKey = meKey(state);
    return (
      safe(
        "reply",
        () => {
          // our answer replaces the game's fixed one
          if (res.back) removePost(state, res.back);
          if (res.post && res.post.text) engine.remember(d.used, res.post.text);
          // one of our answers (not own words): the user's reply in both languages too
          if (res.post && res.post.text && key !== "decline" && logic.TONES.some((t) => t.key === key)) {
            const ro = replyWriting(state, post, family, key);
            const rw = engine.writeReply(ro);
            // the game puts the author's @handle in front: the same in both languages
            if (rw && rw.text && res.post.text.endsWith(rw.text)) {
              const lead = res.post.text.slice(0, res.post.text.length - rw.text.length);
              const tw = twin(engine.writeReply, ro, rw);
              if (tw.textEn && tw.textDe) Object.assign(res.post, { ylang: tw.ylang, textEn: lead + tw.textEn, textDe: lead + tw.textDe });
            }
          }
          addHeat(state, logic.HEAT_OF[key] || 0);
          let duel = null;
          if (isDuel) duel = duelAnswer(state, post, key, accept, res.post ? res.post.id : null);
          const t = continueThread(state, post, res.post || null, key, family, accept, duel);
          return { ...res, back: t.answer, tone: key, mood: t.mood, duel: duel ? { answer: duel.ans, ok: duel.via ? duel.ok : null, error: duel.error || null } : null };
        },
        null
      ) || res
    );
  });

  hook("around", "league:playerPost", function (next, state, rand, author, text, opts) {
    // after the user's series: the players we let react do not also post the game's line
    if (series && author && series.suppress.has(author.id) && opts && (opts.ctx === "win" || opts.ctx === "loss")) return null;
    if (!isOurs(state) || !author || !opts || opts.targetId == null || opts.targetId !== state.userPlayerId || opts.replyTo != null) return next(state, rand, author, text, opts);
    if (setting("replaceGame", state) === false) return next(state, rand, author, text, opts);
    // one of the game's own mentions of the user: same moment, our words
    const plan = safe("mention", () => mentionPlan(state, author, opts), null);
    if (!plan) return next(state, rand, author, text, opts);
    const post = next(state, rand, author, plan.text, { ...opts, tone: plan.gameTone, mention: true, seen: false });
    if (post && typeof post === "object") {
      post.text = plan.text; // the game's voice would change casing and emoji
      Object.assign(post, plan.langs || {});
      safe("mention after", () => afterMention(state, post, author, plan));
    }
    return post;
  });

  function mentionPlan(state, author, opts) {
    const u = user(state);
    if (!u) return null;
    const d = data(state);
    const lang = postLang(state);
    const r = score(author.id, u.id);
    const persona = personaOf(author);
    const rand = engine.rng(`mention:${author.id}:${state.currentDate}:${d.seq || 0}`);
    const level = rivalLevel(state, author.id);
    let sit;
    if (level) sit = rand() < 0.65 ? "rival_jab" : "challenge";
    else if (opts.tone === "respect") sit = r <= -40 ? "callout" : "shoutout";
    else if (r <= -40 && rand() < 0.5) sit = "rival_jab";
    else if (r <= -15 || persona === "cocky" ? rand() < 0.45 : rand() < 0.2) sit = "challenge";
    else sit = "callout";
    const tone = (level && rivalTone(level, rand, engine.tonesOf(sit, lang))) || logic.pickTone({ sit, rel: r, persona, rand, hostility: setting("hostility", state), tones: engine.tonesOf(sit, lang) });
    const t = team(state, author.teamId);
    const h2h = logic.headToHead(state.fixtures, author.teamId, u.teamId, seasonStart(state));
    const slots = { ...baseSlots(state, lang), myteam: t ? t.name : "", rivalHistory: level || r <= -40 || d.feuds[author.id] ? bi((l) => logic.rivalText(l, h2h, !!d.feuds[author.id])) : "" };
    const wo = { sit, tone, lang, persona, slots, seed: seed(d, "mention", author.id, state.currentDate), used: d.used, spicy: spicy(state), mustInclude: slots.target };
    const w = engine.writePost(wo);
    if (!w) return null;
    return { sit, tone: w.tone, text: w.text, langs: twin(engine.writePost, wo, w), gameTone: logic.gameToneOf(sit, w.tone), slots, persona, rel: r };
  }

  function afterMention(state, post, author, plan) {
    const u = user(state);
    const d = data(state);
    setMeta(d, post.id, { s: plan.sit, t: plan.tone, a: author.id, d: 0 });
    d.authors[author.id] = state.currentDate;
    // saying it in public shapes what both think
    if (withConsequences(state)) {
      if (plan.tone === "warm") ctx.career.relate(author.id, u.id, 1, `y: ${plan.sit}`);
      else if (plan.tone === "salty" || plan.tone === "hostile") ctx.career.relate(u.id, author.id, -2, `y: ${plan.sit} by ${author.name}`);
    }
    received(state, u, plan.sit, plan.tone, true);
    if (plan.sit === "challenge") safe("challenge", () => npcChallenge(state, post, author, u));
    announce(state, post, plan.sit);
    upgrade(state, post, { sit: plan.sit, tone: plan.tone, persona: plan.persona, rel: plan.rel, slots: plan.slots, author: at(author) });
    if (plan.sit === "challenge") {
      ctx.career.remember({ type: "y:post", text: `${author.name}: challenge`, players: [author.id, u.id], data: { sit: "challenge", tone: plan.tone, postId: post.id, from: author.id } });
    }
  }

  hook("around", "league:socialAfterMatch", function (next, state, rand, fixture) {
    const plan = safe("series plan", () => planSeries(state, fixture), null);
    series = plan ? { suppress: plan.suppress } : null;
    try {
      return next(state, rand, fixture);
    } finally {
      series = null;
      if (plan) safe("series posts", () => runSeries(state, fixture, plan));
    }
  });

  // the game's transfers (any player): the teammates react on the next days (the scene)
  if (ctx.hooks.has("league:socialTransfer"))
    hook("after", "league:socialTransfer", function (result, args) {
      safe("transfer note", () => noteMove(args[0], args[2], args[3], args[4]));
      return undefined;
    });

  hook("after", "league:finishEvent", function (result, args) {
    safe("event posts", () => afterEvent(args[0], args[1]));
    return undefined;
  });

  hook("around", "league:postAsUser", function (next, state, index, rand) {
    const opt = isOurs(state) && state.social && state.social.prompt && Array.isArray(state.social.prompt.options) ? state.social.prompt.options[index] : null;
    const res = next(state, index, rand);
    if (!opt || !res || !res.ok || opt.targetId == null) return res;
    safe("own post", () => {
      const u = user(state);
      const target = player(state, opt.targetId);
      if (!u || !target) return;
      if (opt.tone === "callout") addHeat(state, 2);
      if (withConsequences(state)) {
        if (opt.tone === "callout") {
          ctx.career.relate(target.id, u.id, -6, "y: called out by the user");
          ctx.career.relate(u.id, target.id, -2, "y: called out");
        } else if (opt.tone === "respect") ctx.career.relate(target.id, u.id, 4, "y: praised by the user");
      }
      // the game's fixed answer of the one called out: our words, and the user can answer again
      if (res.reply && setting("replaceGame", state) !== false) {
        const d = data(state);
        const persona = personaOf(target);
        const mood = persona === "humble" || persona === "pro" ? "defend" : persona === "funny" ? "laugh" : "escalate";
        const ao = { mood, lang: postLang(state), persona, seed: seed(d, "own", res.reply.id), used: d.used, spicy: spicy(state), mustInclude: at(u) };
        const w = engine.writeAnswer(ao);
        if (w) {
          res.reply.text = w.text;
          Object.assign(res.reply, twin(engine.writeAnswer, ao, w));
          res.reply.mention = true;
          res.reply.seen = true;
          setMeta(d, res.reply.id, { s: "answer", t: mood === "laugh" ? "tease" : "hostile", a: target.id, d: 1, f: logic.MOOD_FAMILY[mood] || "attack" });
        }
      }
      if (opt.tone === "callout") feudCheck(state, u, target);
    });
    return res;
  });

  const ERR = (error) => ({ ok: false, error });

  // ------------------------------------------------------------------ the user's own posts (composer)

  /** someone the user can write to, for the composer's list */
  function targetRow(state, p, u) {
    const t = team(state, p.teamId);
    return { id: p.id, name: p.name, handle: handle(p.name), team: t ? t.name : "", rel: Math.round(score(p.id, u.id)), level: rivalLevel(state, p.id), mate: p.teamId === u.teamId, followers: p.followers || 0 };
  }

  function composeWhat(state, kind, tone, target, ui) {
    const u = user(state);
    const mate = !!target && !!u && target.teamId === u.teamId;
    const c = logic.composeEffects(kind, tone, { target: !!target, mate });
    const o = { lang: ui || uiLang(), tone, family: kind === "challenge" ? "send" : "post", rel: target ? score(target.id, u.id) : 0, rival: target ? rivalLevel(state, target.id) : null, mate, fan: !target, t: tx };
    return { c, o };
  }
  function composeHint(state, kind, tone, target, ui) {
    const { c, o } = composeWhat(state, kind, tone, target, ui);
    return logic.effectHint(c, o);
  }
  function composeChips(state, kind, tone, target, ui) {
    const { c, o } = composeWhat(state, kind, tone, target, ui);
    return logic.effectChips(c, o);
  }

  /** how an own post is written (the same again when it is posted: its second language) */
  function composeWriting(state, kind, tone, target, n) {
    const d = data(state);
    const u = user(state);
    const t = u ? team(state, u.teamId) : null;
    return { kind, tone, lang: postLang(state), slots: { target: target ? at(target) : "", team: t ? t.name : "" }, seed: `compose:${kind}:${tone}:${target ? target.id : "-"}:${state.currentDate}:${n || 0}`, used: d.used, peek: true, spicy: spicy(state) };
  }
  function composeText(state, kind, tone, target, n) {
    const w = engine.writeCompose(composeWriting(state, kind, tone, target, n));
    return w ? w.text : "";
  }

  /**
   * Post as the user (the game's own postTweet: followers, reach, spam rules), then our effects:
   * relations, fans, coach, mind, a 1v1 through the rivals plugin, the target's answer.
   * o: { kind, tone, target (player id), text (own words, optional), challengeId (the rivals plugin made it already) }
   */
  function composePost(state, o) {
    const u = user(state);
    if (!u) return ERR("career");
    const spec = engine.COMPOSE[o.kind];
    if (!spec) return ERR("kind");
    const tone = spec.tones.includes(o.tone) ? o.tone : spec.tones[0];
    const target = o.target != null && spec.target !== "none" ? player(state, Number(o.target)) : null;
    if (spec.target === "needed" && (!target || target.id === u.id)) return ERR("target");
    const d = data(state);
    let text = String(o.text || "").replace(/\s+/g, " ").trim();
    let langs = {};
    if (!text) {
      // the engine's words (not own words): in both languages
      const wo = composeWriting(state, o.kind, tone, target, o.n);
      const w = engine.writeCompose(wo);
      text = w ? w.text : "";
      if (w) langs = twin(engine.writeCompose, wo, w);
    }
    if (!text) return ERR("text");
    if (target && !text.toLowerCase().includes(at(target).toLowerCase())) {
      text = `${at(target)} ${text}`;
      langs = {};
    }
    const pt = fn("postTweet");
    let post = null;
    let res = null;
    if (pt) {
      res = pt(state, text);
      if (!res || !res.ok) return ERR((res && res.error) || "game");
      post = findPost(state, res.id);
    } else {
      post = push(state, { kind: "player", authorId: u.id, name: u.name, handle: handle(u.name), club: (team(state, u.teamId) || {}).name || "", followers: u.followers || 0, text, mine: true, own: true });
    }
    if (!post) return ERR("game");
    engine.remember(d.used, text);
    // the game may change the text a little (spam rules): then the second language no longer fits
    if (post.text === text) Object.assign(post, langs);
    post.ykind = o.kind;
    post.ytone = tone;
    if (target) post.aboutId = target.id;
    if (!o.fromService) addHeat(state, (o.kind === "critic" || o.kind === "challenge" || (o.kind === "announce" && target) ? 1 : 0) + Math.max(0, logic.HEAT_OF[tone] || 0));
    const out = { ok: true, id: post.id, text: post.text, lost: res && res.lost, duel: null, answer: null };

    // what it does
    const mate = !!target && target.teamId === u.teamId;
    const c = logic.composeEffects(o.kind, tone, { target: !!target, mate });
    if (withConsequences(state) && c && !o.fromService) {
      const why = `y: own post (${o.kind}, ${tone})`;
      if (target && c.a) ctx.career.relate(target.id, u.id, c.a, why);
      if (target && c.u) ctx.career.relate(u.id, target.id, c.u, why);
      if (c.fans) ctx.career.relate("fans", u.id, c.fans, why);
      if (c.coach) ctx.career.relate(`coach:${u.teamId}`, u.id, c.coach, why);
      if (c.mind) ctx.career.nudge(u, { mind: c.mind }, why);
      const bump = fn("bumpFollowers");
      if (bump && c.reach > 0) bump(state, u, c.reach, engine.rng(`compose:${post.id}`));
    }
    ctx.career.remember({ type: "y:post", text: `${u.name}: ${o.kind}${target ? " -> " + target.name : ""}`, players: target ? [u.id, target.id] : [u.id], data: { kind: o.kind, tone, postId: post.id, to: target ? target.id : null, mine: true } });

    // a 1v1: the rivals plugin takes it from here (the other one answers in a few days)
    if (o.kind === "challenge" && target) {
      const r = rivalsSvc();
      if (o.fromService) {
        if (o.challengeId != null) post.challengeId = o.challengeId;
      } else if (r) {
        const x = safe("challenge", () => r.challenge({ from: u.id, to: target.id, format: "1v1", via: "y", postId: post.id, text: post.text }), null);
        out.duel = { ok: !!(x && x.ok), error: (x && x.error) || null };
        if (x && x.ok && x.id != null) post.challengeId = x.id;
      }
      if (!r && !o.fromService) out.answer = composeAnswer(state, post, target, u, "challenge", tone);
    } else if (target && o.kind !== "mood") {
      out.answer = composeAnswer(state, post, target, u, o.kind, tone);
    }
    if (target && c && c.a < 0) feudCheck(state, u, target);
    d.stats.posts = (Number(d.stats.posts) || 0) + 1;
    return out;
  }

  /** the one the user wrote to answers (or not), in their own way */
  function composeAnswer(state, post, target, u, kind, tone) {
    const d = data(state);
    const persona = personaOf(target);
    const rel = score(target.id, u.id);
    const rand = engine.rng(`compose-answer:${post.id}`);
    let mood = null;
    if (kind === "challenge") {
      const yes = rel > -10 || persona === "cocky" || persona === "salty" || persona === "hype" ? rand() < 0.8 : rand() < 0.45;
      mood = yes ? "accept" : "dodge";
    } else if (kind === "praise") mood = rand() < 0.7 ? "warm" : rand() < 0.5 ? "laugh" : null;
    else if (kind === "critic" || (kind === "announce" && tone === "feindlich")) {
      const m = logic.answerMood("attack", tone === "cool" ? "cool" : tone, persona, rel, rand, null);
      mood = m.mood;
    } else if (kind === "announce") mood = rand() < 0.35 ? (tone === "mutig" ? "laugh" : "warm") : null;
    if (!mood) return null;
    const ao = { mood, lang: postLang(state), persona, seed: seed(d, "compose-answer", post.id), used: d.used, spicy: spicy(state), mustInclude: at(u) };
    const w = engine.writeAnswer(ao);
    if (!w) return null;
    const more = mood === "escalate" || mood === "defend" || mood === "dodge";
    const ans = asPlayer(state, target, w.text, { targetId: u.id, tone: more ? "callout" : "respect", mention: true, seen: false, replyTo: post.id, ...twin(engine.writeAnswer, ao, w) });
    if (!ans) return null;
    // what the answer is decides the user's next answers: a dodged 1v1 is no praise, an accepted one no attack
    const COMPOSE_FAMILY = { dodge: "duel_declined", accept: "duel_on", warm: "friendly", laugh: "friendly", escalate: "attack", defend: "attack", retreat: "friendly" };
    setMeta(d, ans.id, { s: "answer", t: more ? "hostile" : "warm", a: target.id, d: 1, f: COMPOSE_FAMILY[mood] || "neutral" });
    if (kind === "challenge" && !rivalsSvc()) {
      ctx.career.remember({ type: "y:challenge", text: `${u.name} vs ${target.name}: 1v1 ${mood === "accept" ? "accepted" : "declined"}`, players: [u.id, target.id], data: { from: u.id, to: target.id, format: "1v1", accepted: mood === "accept", postId: post.id } });
    }
    announce(state, ans, "answer");
    return { id: ans.id, name: ans.name, handle: ans.handle, text: ans.text, mood };
  }

  // ------------------------------------------------------------------ service "y-posts" (the rivals plugin posts through it)

  const SERVICE_SIT = { challenge: "challenge", accept: "duel_accept", accepted: "duel_accept", decline: "duel_decline", declined: "duel_decline", expired: "duel_decline", won: "duel_won", lost: "duel_lost", jab: "rival_jab", rival: "rival_jab", rivalry: "rival_jab", nemesis: "rival_jab", feud: "feud_news" };

  /**
   * The answers to a post in the caller's own words: vars.family when given (one of logic.FAMILIES), else by kind:
   * "ranked" (the ranked plugin), the rivals plugin's own kinds (vars.rivalsKind), else by its tone.
   * vars.userWon (true/false) marks how it went for the user (a ranked game: "free elo, thanks" only after a win).
   */
  const SERVICE_FAMILY = { ranked: "ranked", challenge_dodged: "dodge_taunt", challenge_snub: "duel_declined", showmatch_lost_salty: "sore_loser", rumour: "rumour" };
  function serviceFamily(kind, vars) {
    if (vars.family && logic.FAMILIES.includes(vars.family)) return vars.family;
    const f = SERVICE_FAMILY[vars.rivalsKind] || SERVICE_FAMILY[kind];
    if (f) return f;
    if (vars.tone === "hostile" || vars.tone === "salty") return "attack";
    if (vars.tone === "tease") return "tease";
    if (vars.tone === "warm") return "praise";
    return "neutral";
  }

  function scoreText(vars, authorId, lang) {
    const s = vars.score;
    if (!Array.isArray(s) || s.length !== 2) return typeof s === "string" ? s : "";
    const hi = Math.max(Number(s[0]) || 0, Number(s[1]) || 0);
    const lo = Math.min(Number(s[0]) || 0, Number(s[1]) || 0);
    return lang === "de" ? `${hi}:${lo}` : `${hi}-${lo}`;
  }

  /**
   * post({ author, kind, vars, replyTo, mention }) -> post id or null.
   * A creator of the scene instead of a player: post({ creator: id, vars: { sit, mode, score, userWon, rank, pos,
   * event, award } }), sit one of creators.js SITS (e.g. "lost_to_you" after the user beat them in ranked).
   * author: a player id (the user's own id for the user). kind: challenge, accept, decline, expired, played/result,
   * won, lost, jab, rival, nemesis, feud; any other kind (e.g. "ranked") is posted in the caller's words.
   * vars: { id (the challenge), from, to, score: [a, b], winner, tone, text | textEn + textDe,
   *   family (optional: the user's answers, one of logic.FAMILIES, e.g. "ranked", "praise", "attack", "tease"),
   *   userWon (optional, true/false: how it went for the user, e.g. a ranked game) }.
   */
  function servicePost(o) {
    const state = ctx.game.state();
    if (!isOurs(state) || !o) return null;
    const u = user(state);
    if (!u) return null;
    // a creator of the scene (the core's roster): { creator: id, vars: { sit, mode, score, userWon, ... } }
    if (o.creator != null) return safe("y-posts (creator)", () => creatorServicePost(state, o), null);
    const vars = o.vars || {};
    const authorId = Number(o.author && typeof o.author === "object" ? o.author.id : o.author);
    const replyTo = o.replyTo != null ? Number(o.replyTo) : o.kind !== "challenge" && vars.postId != null ? Number(vars.postId) : null;
    // the user answers a challenge through us right now: that reply exists already
    if (answering && replyTo === answering.postId && authorId === u.id && answering.replyId != null) return answering.replyId;
    if (authorId === u.id) return safe("y-posts (user)", () => userServicePost(state, u, o.kind, vars, replyTo), null);
    const author = player(state, authorId);
    if (!author) return null;
    let kind = String(o.kind || "");
    if (kind === "played" || kind === "result") kind = vars.winner === author.id ? "won" : "lost";
    const lang = postLang(state);
    const challengeId = vars.id != null ? vars.id : vars.challengeId;
    const other = [vars.to, vars.from].map(Number).find((x) => Number.isFinite(x) && x !== author.id);
    const aboutUser = other == null || other === u.id;
    const sit = SERVICE_SIT[kind] || null;
    const extra = {};
    if (replyTo != null && findPost(state, replyTo)) extra.replyTo = replyTo;
    if (kind === "challenge" && challengeId != null) extra.challengeId = challengeId;
    let post = null;
    if (aboutUser && sit) {
      const level = rivalLevel(state, author.id);
      const rand = engine.rng(`svc:${kind}:${author.id}:${state.currentDate}:${challengeId}`);
      const tones = engine.tonesOf(sit, lang);
      let tone = vars.tone && tones.includes(vars.tone) ? vars.tone : null;
      if (!tone && (kind === "nemesis" || kind === "rival" || kind === "jab" || level)) tone = rivalTone(kind === "nemesis" ? "nemesis" : level || "rival", rand, tones);
      if (!tone) tone = logic.pickTone({ sit, rel: score(author.id, u.id), persona: personaOf(author), rand, hostility: setting("hostility", state), tones });
      const h2h = logic.headToHead(state.fixtures, author.teamId, u.teamId, seasonStart(state));
      // a jab can wait when the feed is full of the user; a 1v1 and its answers are real and always come
      const jab = sit === "rival_jab";
      post = tag(state, { sit, tone, player: author, slots: { score: bi((l) => scoreText(vars, author.id, l)), rivalHistory: level ? bi((l) => logic.rivalText(l, h2h, true)) : "" }, extra, replyable: o.mention !== false, cap: jab ? undefined : false });
    } else if (vars.text || vars.textEn || vars.textDe) {
      const target = other != null ? player(state, other) : null;
      const fam = aboutUser ? serviceFamily(kind, vars) : null;
      const gameTone = vars.tone === "warm" || vars.tone === "neutral" || fam === "ranked" || fam === "neutral" ? "respect" : "callout";
      const x = aboutUser ? { targetId: u.id, mention: o.mention !== false, seen: false, tone: gameTone } : target ? { targetId: target.id } : {};
      // the caller's own words; given in both languages (vars.textEn, vars.textDe) the window can translate them
      const en = vars.textEn ? String(vars.textEn) : null;
      const de = vars.textDe ? String(vars.textDe) : null;
      const text = (lang === "de" ? de || en : en || de) || String(vars.text);
      const langs = en && de ? { ylang: lang === "de" ? "de" : "en", textEn: en, textDe: de } : {};
      post = asPlayer(state, author, text, { ...x, ...extra, ...langs });
      if (post && fam && o.mention !== false) {
        const cond = vars.userWon === true ? ["won"] : vars.userWon === false ? ["lost"] : [];
        setMeta(data(state), post.id, { s: "svc:" + (vars.rivalsKind || kind), t: vars.tone || "neutral", a: author.id, d: 0, f: fam, ...(cond.length ? { c: cond } : {}) });
      }
    }
    if (!post) return null;
    if (answering && replyTo === answering.postId && answering.out) answering.out.npc = post.id;
    return post.id;
  }

  /** the rivals plugin posts for the user (e.g. a challenge sent from a DM, an answer given elsewhere) */
  function userServicePost(state, u, kind, vars, replyTo) {
    if (kind === "challenge") {
      const to = Number(vars.to);
      const RT = { hostile: "feindlich", tease: "mutig", salty: "kritisch", warm: "nett", neutral: "cool" };
      const r = composePost(state, { kind: "challenge", tone: RT[vars.tone] || vars.tone || "cool", target: to, text: vars.text, challengeId: vars.id, fromService: true });
      return r && r.ok ? r.id : null;
    }
    if (kind !== "accept" && kind !== "accepted" && kind !== "decline" && kind !== "declined") return null;
    const yes = kind === "accept" || kind === "accepted";
    const parent = replyTo != null ? findPost(state, replyTo) : null;
    const d = data(state);
    const ro = { family: "challenge", tone: yes ? "cool" : "decline", lang: postLang(state), seed: seed(d, "svc-answer", replyTo), used: d.used };
    const w = engine.writeReply(ro);
    if (!w) return null;
    const at0 = parent && parent.handle ? `@${parent.handle} ` : "";
    const text = at0 + w.text;
    const pt = fn("postTweet");
    const res = pt ? pt(state, text) : null;
    const post = res && res.ok ? findPost(state, res.id) : push(state, { kind: "player", authorId: u.id, name: u.name, handle: handle(u.name), text, mine: true, own: true });
    if (!post) return null;
    const tw = twin(engine.writeReply, ro, w);
    if (post.text === text && tw.textEn && tw.textDe) Object.assign(post, { ylang: tw.ylang, textEn: at0 + tw.textEn, textDe: at0 + tw.textDe });
    if (parent) {
      post.replyTo = parent.id;
      feedFields(state, post);
      parent.answered = true;
      parent.seen = true;
    }
    return post.id;
  }

  if (ctx.services && typeof ctx.services.provide === "function") {
    try {
      ctx.services.provide("y-posts", { post: (o) => safe("y-posts", () => servicePost(o), null) });
    } catch (e) {
      ctx.log.warn("y-posts service:", e.message);
    }
  }

  // ------------------------------------------------------------------ ranked milestones: a creator may react
  //
  // The ranked plugin writes its milestones into the career's memory during a game's result (GC or SSL in a mode,
  // top 100 / top 10 / #1). The biggest of them waits for the end of that result ("ranked:game"), so a creator who
  // was in that very game speaks first and the day's one creator post is theirs.

  const RANKED_MOMENTS = { "ranked:no1": { w: 5, chance: 0.8, sit: "ladder" }, "ranked:top10": { w: 4, chance: 0.6, sit: "ladder" }, "ranked:tier:ssl": { w: 3, chance: 0.7, sit: "rank_up" }, "ranked:top100": { w: 2, chance: 0.4, sit: "ladder" }, "ranked:tier:gc": { w: 1, chance: 0.45, sit: "rank_up" } };
  const RANK_NAME = { gc: "Grand Champion", ssl: "Supersonic Legend" };
  let rankedMoment = null;
  function momentKey(e) {
    if (!e || typeof e.type !== "string") return null;
    if (e.type === "ranked:tier") return e.data && (e.data.tier === "gc" || e.data.tier === "ssl") ? `ranked:tier:${e.data.tier}` : null;
    return RANKED_MOMENTS[e.type] ? e.type : null;
  }
  ctx.events.on("career:remember", (e) => {
    const k = momentKey(e);
    if (!k) return;
    if (!rankedMoment || RANKED_MOMENTS[k].w > RANKED_MOMENTS[rankedMoment.k].w) rankedMoment = { k, e };
  });
  ctx.events.on("ranked:game", () => {
    const m = rankedMoment;
    rankedMoment = null;
    if (!m) return;
    const state = ctx.game.state();
    const def = RANKED_MOMENTS[m.k];
    const data0 = m.e.data || {};
    const mode = Number(data0.mode) || 2;
    const slots = { mode: `${mode}v${mode}`, pos: data0.pos != null ? Number(data0.pos).toLocaleString("en-US") : "?", rank: RANK_NAME[data0.tier] || "" };
    safe("creator", () => creatorMoment(state, def.sit, { key: `${m.k}:${mode}:${data0.season || ""}`, chance: def.chance, slots, mode, cap: false }));
  });

  // ------------------------------------------------------------------ events

  ctx.events.on("game:day-advanced", ({ state }) => {
    safe("tidy", () => tidy(state));
    safe("scene", () => scene(state));
    safe("daily", () => daily(state));
    safe("follows", () => follows(state));
  });
  ctx.events.on("career:remember", (e) => safe("timeline", () => fromTimeline(e)));
  ctx.events.on("game:career-loaded", ({ state }) =>
    safe("load", () => {
      if (!isOurs(state)) return;
      notYourself(state);
      const u = user(state);
      const d = data(state);
      if (u && d.teamId == null) d.teamId = u.teamId;
    })
  );

  /** the window's view: open mentions and feuds (home card) */
  ctx.events.on("game:snapshot", ({ state, core }) => {
    if (!core || !isOurs(state)) return;
    safe("snapshot", () => {
      const d = data(state);
      // only what the game's window shows too (an old answer it hides is not listed here either)
      const all = ((state.social && state.social.posts) || [])
        // a mention marked read without an answer ("Mark all as read" in the social panel) waits no longer; it can
        // still be answered on Y
        .filter((p) => canReply(state, p) && !p.skipped)
        .map((p) => ({ p, where: whereShown(state, p) }))
        .filter((x) => x.where);
      // the home card shows three, the social panel (plugin "social") up to eight
      const open = all.slice(0, 8).map(({ p, where }) => ({ id: p.id, name: p.name, handle: p.handle, text: p.text, date: p.date, where, unseen: !!p.mention && !p.seen, authorId: p.authorId != null ? p.authorId : null, kind: p.kind || null }));
      const feuds = Object.keys(d.feuds)
        .map((id) => player(state, Number(id)))
        .filter(Boolean)
        .map((p) => ({ id: p.id, name: p.name }));
      const u = user(state);
      const rivals = (state.players || [])
        .filter((p) => u && p.id !== u.id && !p.retired && (score(p.id, u.id) <= -40 || d.feuds[p.id]))
        .map((p) => ({ p, level: rivalLevel(state, p.id) }))
        .filter((x) => x.level)
        .sort((a, b) => (a.level === "nemesis" ? 0 : 1) - (b.level === "nemesis" ? 0 : 1) || score(a.p.id, u.id) - score(b.p.id, u.id))
        .slice(0, 6)
        .map(({ p, level }) => ({ id: p.id, name: p.name, handle: handle(p.name), team: (team(state, p.teamId) || {}).name || "", level, rel: Math.round(score(p.id, u.id)) }));
      const challenges = openChallenges()
        .filter((c) => u && (c.from === u.id || c.to === u.id))
        .slice(0, 8)
        .map((c) => {
          const other = player(state, c.from === u.id ? c.to : c.from);
          return { id: c.id, status: c.status, incoming: c.to === u.id, postId: c.postId != null ? c.postId : null, when: c.when || null, other: other ? { id: other.id, name: other.name, handle: handle(other.name) } : null };
        });
      core.plugins[ctx.id] = { open, count: all.length, feuds, rivals, challenges, hasRivals: !!rivalsSvc(), replies: Number(d.stats.replies) || 0 };
    });
  });

  // ------------------------------------------------------------------ window actions (notification -> choice)


  ctx.actions.register("options", (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const post = findPost(state, Number(p && p.id));
    if (!post || !canReply(state, post)) return ERR("gone");
    // label: optionsFor keeps it German or English (the game matches its tones by it); the window shows it translated
    return { ok: true, id: post.id, name: post.name, handle: post.handle, text: post.text, options: optionsFor(state, post).map((o) => ({ ...o, label: logic.toneLabel(o.key, uiLang(), tx) })) };
  });

  ctx.actions.register("reply", (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const post = findPost(state, Number(p && p.id));
    if (!post || !canReply(state, post)) return ERR("gone");
    const key = logic.toneKey(p && p.tone);
    if (!key) return ERR("tone");
    const opt = optionsFor(state, post).find((o) => o.key === key);
    const rt = fn("replyToPost");
    if (!rt) {
      ctx.log.warn("reply: the game's replyToPost is missing");
      return ERR("game");
    }
    if (!opt) {
      ctx.log.warn(`reply: no answer of tone ${key} for post ${post.id}`);
      return ERR("tone");
    }
    let res;
    try {
      res = rt(state, post.id, opt.text, opt.label);
    } catch (e) {
      // the game's reply or one of the hooks on it failed: the reason goes to the log and to the window
      ctx.log.error(`reply to post ${post.id} (${key}) failed:`, e);
      return { ok: false, error: "failed", why: String((e && e.message) || e).slice(0, 200) };
    }
    if (!res || !res.ok) {
      ctx.log.warn(`reply to post ${post.id} refused by the game: ${(res && res.error) || "no answer"}`);
      // the game's own reason is a sentence (in the game's language): the window shows it as it is
      return { ok: false, error: "refused", why: String((res && res.error) || "") };
    }
    try {
      ctx.game.save();
    } catch (e) {
      ctx.log.warn("could not save: " + e.message);
    }
    return { ok: true, tone: key, gain: res.gain || 0, back: res.back ? { name: res.back.name, text: res.back.text } : null, mood: res.mood || null, duel: res.duel || null };
  });

  // the composer
  ctx.actions.register("compose.setup", () => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const u = user(state);
    const ui = uiLang();
    const kinds = logic.KINDS.map((k) => ({
      key: k.key,
      label: tx({ de: k.de, en: k.en }),
      target: engine.COMPOSE[k.key].target,
      tones: engine.COMPOSE[k.key].tones.map((t) => ({ key: t, label: logic.toneLabel(t, ui, tx), hint: composeHint(state, k.key, t, null, ui), chips: composeChips(state, k.key, t, null, ui) })),
    }));
    const targets = (state.players || [])
      .filter((p) => p.id !== u.id && !p.retired && p.teamId != null && p.teamId >= 0)
      .map((p) => targetRow(state, p, u))
      .sort((a, b) => (b.level === "nemesis") - (a.level === "nemesis") || (b.level === "rival") - (a.level === "rival") || Math.abs(b.rel) - Math.abs(a.rel) || b.followers - a.followers);
    return { ok: true, kinds, targets, rivals: !!rivalsSvc() };
  });
  ctx.actions.register("compose.preview", async (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const spec = engine.COMPOSE[p && p.kind];
    if (!spec) return ERR("kind");
    const tone = spec.tones.includes(p.tone) ? p.tone : spec.tones[0];
    const target = p.target != null ? player(state, Number(p.target)) : null;
    let text = composeText(state, p.kind, tone, target, p.n);
    const hint = composeHint(state, p.kind, tone, target);
    const chips = composeChips(state, p.kind, tone, target);
    // the AI writer, when it is switched on (falls back to the engine's text)
    const cfg = ai.config((k) => setting(k, state));
    if (cfg && p.ai !== false && text) {
      const u = user(state);
      const better = await writer.write(cfg, { situation: `the player's own post: ${p.kind}`, tone, personality: "user", author: u ? at(u) : "", mustInclude: target ? at(target) : undefined, facts: {}, example: text }, postLang(state)).catch(() => null);
      if (better) text = better;
    }
    return { ok: !!text, text, hint, chips, tone };
  });
  ctx.actions.register("compose.post", (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const r = composePost(state, { kind: p && p.kind, tone: p && p.tone, target: p && p.target, text: p && p.text, n: p && p.n });
    if (r && r.ok) {
      try {
        ctx.game.save();
      } catch (e) {
        ctx.log.warn("could not save: " + e.message);
      }
    }
    return r;
  });

  // Annehmen / Ablehnen on a challenge (on the post, in the notification)
  ctx.actions.register("challenge.answer", (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return ERR("career");
    const yes = p && p.answer === "accept";
    const post = p && p.postId != null ? findPost(state, Number(p.postId)) : null;
    let res = null;
    if (post && canReply(state, post)) {
      // the same path as a reply under the post: the game's replyToPost (our hook does the rest)
      const ui = uiLang();
      const opt = yes ? optionsFor(state, post).find((o) => o.key === "cool") : null;
      const d = data(state);
      const text = yes ? opt && opt.text : (engine.writeReply({ family: "challenge", tone: "decline", lang: postLang(state), seed: `decline:${post.id}`, used: d.used, peek: true }) || {}).text;
      const rt = fn("replyToPost");
      if (!rt || !text) return ERR("game");
      if (post.challengeId == null && p.id != null) post.challengeId = p.id;
      res = rt(state, post.id, text, yes ? logic.toneLabel("cool", ui) : "y:decline");
      if (!res || !res.ok) return ERR((res && res.error) || "game");
    } else {
      const r = rivalsSvc();
      if (!r || p == null || p.id == null) return ERR("gone");
      const x = r.answer(p.id, yes ? "accept" : "decline", { post: true });
      if (!x || !x.ok) return ERR((x && x.error) || "gone");
      res = { ok: true, duel: { answer: yes ? "accept" : "decline", ok: true } };
    }
    try {
      ctx.game.save();
    } catch (e) {
      ctx.log.warn("could not save: " + e.message);
    }
    return { ok: true, answer: yes ? "accept" : "decline", duel: res.duel || null, back: res.back ? { name: res.back.name, text: res.back.text } : null, mood: res.mood || null };
  });

  ctx.actions.register("seen", (p) => {
    const state = ctx.game.state();
    if (!isOurs(state)) return { ok: false };
    const post = findPost(state, Number(p && p.id));
    if (post && post.mention) post.seen = true;
    return { ok: true };
  });

  ctx.log.info(`Y neu ready: ${engine.partCount("en")} English and ${engine.partCount("de")} German parts`);

  // for tests
  return { _internal: { tidy, noteMove, sceneCandidates, whoOf, familyOf, replyCond, planSeries, daily, optionsFor, data, tag, servicePost, composePost, rivalLevel, scene, follows, heatOf, feedMix, roomForUser, addHeat } };
};
