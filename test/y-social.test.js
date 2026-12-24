"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");

const DIR = path.join(__dirname, "..", "core", "plugins", "y-social");
const engine = require(path.join(DIR, "engine.js"));
const logic = require(path.join(DIR, "logic.js"));
const ai = require(path.join(DIR, "ai.js"));

const SLOTS = {
  target: "@ikwy",
  name: "ikwy",
  team: "GHT",
  opp: "Magnifico",
  myteam: "Magnifico",
  event: "Boston Major",
  score: "3-1",
  stat: "6 goals, 2 assists",
  streak: "4 wins in a row",
  rivalHistory: "2-1 in our series this season",
  award: "Player of the Year",
  record: "7 goals",
  club: "Vitality",
  oldclub: "GHT",
  author: "@zen",
  other: "@zen",
  otherteam: "Emerald",
  rank: "#3",
  mode: "3v3",
  city: "Paris",
};

// ---------------------------------------------------------------- the text engine

test("y-social engine: every part set is well formed, both languages", () => {
  const known = new Set(Object.keys(SLOTS));
  for (const lang of ["en", "de"]) {
    const lines = engine.allLines(lang);
    assert.ok(lines.length >= 500, `${lang}: hundreds of parts (${lines.length})`);
    for (const l of lines) {
      for (const s of engine.slotsIn(l)) assert.ok(known.has(s), `${lang}: unknown slot {${s}} in "${l}"`);
      assert.ok(!/ß/.test(l), `${lang}: Swiss spelling, no sharp s: "${l}"`);
    }
    for (const sit of Object.keys(engine.PARTS.en.sits)) assert.ok(engine.PARTS[lang].sits[sit], `${lang} has ${sit}`);
    for (const fam of Object.keys(engine.PARTS.en.reply)) for (const tone of engine.REPLY_TONES) assert.ok(engine.PARTS[lang].reply[fam][tone].length >= 3, `${lang} ${fam}/${tone}`);
  }
  // the player picks the pronouns in the game: posts about the user never use he/she
  for (const lang of ["en"]) {
    for (const [sit, s] of Object.entries(engine.PARTS[lang].sits)) {
      for (const tone of engine.POST_TONES) for (const l of (s[tone] && s[tone].core) || []) assert.ok(!/\b(he|him|his|she|her|hers)\b/i.test(l), `${sit}: "${l}"`);
    }
  }
});

test("y-social engine: tens of thousands of combinations per core situation", () => {
  const core = ["lost_to_you", "beat_you", "title", "challenge", "callout"];
  for (const lang of ["en", "de"]) {
    for (const sit of core) {
      for (const tone of engine.tonesOf(sit, lang)) {
        const n = engine.combinations(sit, tone, lang, "funny");
        assert.ok(n >= 10000, `${lang} ${sit}/${tone}: ${n}`);
      }
    }
  }
});

test("y-social engine: a stable personality per author, all six in use", () => {
  assert.equal(engine.personaOf(156), engine.personaOf(156));
  const seen = new Set();
  for (let i = 0; i < 400; i++) seen.add(engine.personaOf(i));
  assert.deepEqual([...seen].sort(), [...engine.PERSONAS].sort());
});

test("y-social engine: fills slots, tags the user, never repeats a recent text", () => {
  const used = [];
  const texts = new Set();
  for (let i = 0; i < 400; i++) {
    const persona = engine.PERSONAS[i % engine.PERSONAS.length];
    const w = engine.writePost({ sit: "lost_to_you", tone: "warm", persona, lang: "en", slots: SLOTS, seed: `s${i}`, used, mustInclude: "@ikwy" });
    assert.ok(w, "a text");
    assert.ok(!/[{}]/.test(w.text), `filled: ${w.text}`);
    assert.ok(!/\bnull\b|\bundefined\b/.test(w.text), `clean: ${w.text}`);
    assert.ok(w.text.includes("@ikwy"), `tagged: ${w.text}`);
    assert.ok(w.text.length <= 280);
    const key = engine.textKey(w.text);
    assert.ok(!texts.has(key), `no repeat after ${i} posts: ${w.text}`);
    texts.add(key);
  }
  assert.equal(used.length, 400);
});

test("y-social engine: lines with missing slots are skipped, peek does not use up a text", () => {
  const used = [];
  const w = engine.writePost({ sit: "big_game", tone: "warm", lang: "en", slots: { target: "@ikwy" }, seed: 1, used, peek: true });
  assert.equal(w, null, "every big_game line needs {stat}: nothing to say");
  const r = engine.writeReply({ family: "challenge", tone: "mutig", lang: "de", seed: 1, used, peek: true });
  assert.ok(r && r.text);
  assert.equal(used.length, 0);
  // nearest tone: callout has no warm lines
  assert.equal(engine.nearestTone("callout", "warm"), "tease");
  assert.equal(engine.nearestTone("fan_praise", "hostile"), "warm");
});

test("y-social engine: German posts in German", () => {
  const w = engine.writePost({ sit: "challenge", tone: "hostile", lang: "de", persona: "pro", slots: SLOTS, seed: 3, used: [] });
  assert.match(w.text, /1v1|First to/);
  assert.ok(engine.PARTS.de.sits.challenge.tease.core.some((l) => w.text.toLowerCase().includes(l.split("{target}")[1] ? l.split("{target}")[1].slice(0, 10).toLowerCase() : "###")) || /ich|du|dich/i.test(w.text));
});

// ---------------------------------------------------------------- logic

test("y-social logic: tone follows relation, rivalry and the hostility setting", () => {
  const tones = engine.tonesOf("lost_to_you");
  const count = (rel, persona, hostility) => {
    const out = {};
    const rand = engine.rng("t" + rel + persona + hostility);
    for (let i = 0; i < 300; i++) {
      const t = logic.pickTone({ sit: "lost_to_you", rel, persona, rand, hostility, tones });
      out[t] = (out[t] || 0) + 1;
    }
    return out;
  };
  const friend = count(60, "humble", "normal");
  assert.ok((friend.warm || 0) > 250, JSON.stringify(friend));
  const nemesis = count(-80, "pro", "normal");
  assert.deepEqual(Object.keys(nemesis), ["hostile"]);
  const mild = count(-80, "salty", "mild");
  assert.ok(!mild.hostile, "mild never hostile: " + JSON.stringify(mild));
  const salty = count(0, "salty", "normal");
  const humble = count(0, "humble", "normal");
  assert.ok((salty.salty || 0) + (salty.hostile || 0) > (humble.salty || 0) + (humble.hostile || 0), "personality colours the tone");
});

test("y-social logic: reply tones, labels and families", () => {
  assert.equal(logic.toneKey("Feindlich"), "feindlich");
  assert.equal(logic.toneKey("Hostile"), "feindlich");
  assert.equal(logic.toneKey("Ignorieren"), "ignore");
  assert.equal(logic.toneKey("respect"), null, "the game's own tone: read the text instead");
  assert.equal(logic.toneLabel("elegant", "en"), "Classy");
  assert.equal(logic.replyFamily({ s: "challenge", t: "tease" }), "challenge");
  assert.equal(logic.replyFamily({ s: "lost_to_you", t: "warm" }), "gg_won");
  assert.equal(logic.replyFamily({ s: "beat_you", t: "neutral" }), "gg_lost");
  assert.equal(logic.replyFamily({ s: "beat_you", t: "tease" }), "gloat");
  assert.equal(logic.replyFamily({ s: "beat_you", t: "hostile" }), "gloat");
  assert.equal(logic.replyFamily({ s: "shoutout", t: "warm" }), "praise");
  assert.equal(logic.replyFamily(null, { tone: "callout", text: "come 1v1 me" }), "challenge");
  assert.equal(logic.replyFamily(null, { tone: "respect", text: "nice" }), "praise");
});

test("y-social logic: consequences point the right way", () => {
  const nice = logic.consequences({ tone: "nett", family: "attack" });
  const hostile = logic.consequences({ tone: "feindlich", family: "attack", mood: "escalate" });
  assert.ok(nice.a > 0 && nice.fans > 0);
  assert.ok(hostile.a <= -16 && hostile.u <= -12 && hostile.coach < 0 && hostile.mind < 0);
  const rudeToPraise = logic.consequences({ tone: "feindlich", family: "praise" });
  assert.ok(rudeToPraise.fans < hostile.fans + 1 && rudeToPraise.a < -12);
  const mate = logic.consequences({ tone: "feindlich", family: "attack", mate: true });
  assert.ok(mate.coach <= -6, "public fight with a teammate costs the coach's trust");
  assert.equal(logic.consequences({ tone: "ignore", family: "attack" }).a, 0);
  const fan = logic.consequences({ tone: "feindlich", family: "attack", fan: true });
  assert.equal(fan.a, 0);
  // three hostile exchanges with a pro reach rivalry (-40) from zero
  assert.ok(3 * hostile.a <= -40 && 3 * hostile.u <= -36);
});

test("y-social logic: the author's answer depends on personality and tone", () => {
  const rand = engine.rng(1);
  assert.equal(logic.answerMood("challenge", "mutig", "pro", 0, rand).mood, "accept");
  assert.equal(logic.answerMood("challenge", "kritisch", "pro", 0, rand).mood, "dodge");
  assert.equal(logic.answerMood("challenge", "cool", "pro", 0, rand, false).mood, "dodge", "a written 'no' wins");
  assert.equal(logic.answerMood("attack", "feindlich", "humble", 0, rand).mood, "retreat");
  assert.equal(logic.answerMood("attack", "feindlich", "cocky", 0, rand).mood, "escalate");
  assert.equal(logic.answerMood("attack", "ignore", "cocky", 0, rand).mood, null);
  assert.ok(logic.continues("escalate", 1));
  assert.ok(!logic.continues("escalate", 3), "threads end");
  assert.ok(!logic.continues("warm", 1));
});

test("y-social logic: a hand-written reply is understood", () => {
  assert.equal(logic.classify("you are trash lol").tone, "feindlich");
  assert.equal(logic.classify("gg wp, well played").tone, "nett");
  assert.equal(logic.classify("congrats, deserved").tone, "elegant");
  assert.deepEqual(logic.classify("1v1 me anytime"), { tone: "mutig", accept: true });
  assert.equal(logic.classify("no, not worth my time").accept, false);
  assert.equal(logic.classify("Klar, jederzeit! Nenn den Tag").accept, true);
  assert.equal(logic.classify("look at the book").tone, "cool", "whole words only");
});

test("y-social logic: series facts from the game's fixture", () => {
  const state = {
    userTeamId: 10,
    userPlayerId: 3,
    teams: [
      { id: 10, name: "GHT", lineup: [3, 41, 42] },
      { id: 15, name: "Magnifico", lineup: [60, 61, 62] },
    ],
    players: [
      { id: 3, rating: 70 }, { id: 41, rating: 70 }, { id: 42, rating: 70 },
      { id: 60, rating: 76 }, { id: 61, rating: 76 }, { id: 62, rating: 76 },
    ],
    events: [{ id: 1001, name: "Open 2", kind: "open" }],
    fixtures: [],
  };
  const fx = {
    id: 295, eventId: 1001, stage: "group", homeId: 10, awayId: 15, date: "2026-01-17", played: true, homeWins: 2, awayWins: 0, mvpId: 3,
    games: [
      { homeLines: [{ id: 3, goals: 3, assists: 2, saves: 1, shots: 5 }], awayLines: [] },
      { homeLines: [{ id: 3, goals: 1, assists: 0, saves: 1, shots: 4 }], awayLines: [] },
    ],
  };
  state.fixtures.push(fx, { id: 200, homeId: 15, awayId: 10, date: "2026-01-02", played: true, homeWins: 3, awayWins: 1 });
  const f = logic.seriesFacts(state, fx, { lang: "en" });
  assert.equal(f.won, true);
  assert.equal(f.score, "2-0");
  assert.equal(f.opp.name, "Magnifico");
  assert.equal(f.event, "Open 2");
  assert.equal(f.stat, "4 goals, 2 assists, MVP");
  assert.ok(f.big && f.mvp && f.upset);
  assert.deepEqual(f.h2h, { meetings: 2, a: 1, b: 1 });
  assert.equal(logic.seriesFacts(state, fx, { lang: "de" }).score, "2:0");
  assert.equal(logic.rivalText("en", f.h2h), "1-1 in our series this season");
});

test("y-social logic: quiet-day candidates follow relations and form", () => {
  const u = { id: 1, rating: 70 };
  const rel = { "5>1": -55, "6>1": 40, "7>1": 25, "1>7": 25 };
  const env = {
    user: u,
    pros: [{ id: 5, rating: 72 }, { id: 6, rating: 68 }],
    mates: [{ id: 7 }],
    date: "2026-01-20",
    score: (a, b) => rel[`${a}>${b}`] || 0,
    persona: () => "pro",
    fansRel: -30,
    streak: { won: false, n: 3 },
    recentAuthor: () => false,
  };
  const c = logic.dailyCandidates(env);
  const sits = c.map((x) => x.sit);
  for (const s of ["rival_jab", "challenge", "shoutout", "mate_hype", "fan_praise", "fan_hate"]) assert.ok(sits.includes(s), s);
  const hate = c.find((x) => x.sit === "fan_hate").weight;
  const praise = c.find((x) => x.sit === "fan_praise").weight;
  assert.ok(hate > praise, "losing and an angry public: more hate than praise");
});

// ---------------------------------------------------------------- AI writer

test("y-social ai: requests, answers, cleaning", () => {
  const get = (m) => (k) => m[k];
  assert.equal(ai.config(get({ aiProvider: "off" })), null);
  const ol = ai.config(get({ aiProvider: "ollama", aiUrl: "http://localhost:11434/", aiModel: "llama3.2" }));
  const r1 = ai.buildRequest(ol, { situation: "challenge" }, "en");
  assert.equal(r1.url, "http://localhost:11434/api/chat");
  assert.equal(JSON.parse(r1.init.body).stream, false);
  const oa = ai.config(get({ aiProvider: "openai", aiUrl: "https://example.test/v1", aiModel: "m", aiKey: "sk-secret" }));
  const r2 = ai.buildRequest(oa, { situation: "x" }, "de");
  assert.equal(r2.url, "https://example.test/v1/chat/completions");
  assert.equal(r2.init.headers.Authorization, "Bearer sk-secret");
  assert.ok(!r2.init.body.includes("sk-secret"), "the key only in the header");
  assert.match(JSON.parse(r2.init.body).messages[0].content, /German/);
  assert.equal(ai.parseResponse("ollama", { message: { content: "hi" } }), "hi");
  assert.equal(ai.parseResponse("openai", { choices: [{ message: { content: "yo" } }] }), "yo");
  assert.equal(ai.clean('"gg @ikwy, see you"\nsecond line', "@ikwy"), "gg @ikwy, see you");
  assert.equal(ai.clean("gg wp", "@ikwy"), "@ikwy gg wp", "the tag is added");
  assert.equal(ai.clean("x".repeat(240)), null, "too long");
  assert.equal(ai.clean(""), null);
  assert.equal(ai.clean("check https://spam.example"), null);
  assert.equal(ai.clean("Grosse Worte, weißt du", null, "de"), "Grosse Worte, weisst du");
});

test("y-social ai: timeouts and errors fall back silently and never log the key", async () => {
  const logs = [];
  const log = { debug: (m) => logs.push(m), warn: (m) => logs.push(m) };
  const cfg = { provider: "openai", url: "https://example.test/v1", model: "m", key: "sk-secret" };
  const slow = ai.createWriter({ fetch: () => new Promise(() => {}), log, timeoutMs: 30 });
  assert.equal(await slow.write(cfg, { situation: "x" }, "en"), null);
  const broken = ai.createWriter({ fetch: async () => ({ ok: false, status: 401 }), log, timeoutMs: 30 });
  assert.equal(await broken.write(cfg, {}, "en"), null);
  const long = ai.createWriter({ fetch: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "y".repeat(300) } }] }) }), log });
  assert.equal(await long.write(cfg, {}, "en"), null);
  const good = ai.createWriter({ fetch: async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "1v1 me @ikwy, first to 5" } }] }) }), log });
  assert.equal(await good.write(cfg, { mustInclude: "@ikwy" }, "en"), "1v1 me @ikwy, first to 5");
  assert.ok(logs.length >= 3);
  assert.ok(logs.every((l) => !String(l).includes("sk-secret")), "the key is never logged");
});

// ---------------------------------------------------------------- in the core, against a small game

/** a tiny league scope that works like the game's Y functions */
function fakeLeague() {
  const sandbox = vm.createContext({});
  vm.runInContext(
    `
    var state = {
      mode: "player", currentDate: "2026-01-17", startDate: "2025-10-01", nextId: 1000, userTeamId: 10, userPlayerId: 3, pendingMatch: null,
      wallet: { balance: 0 }, inbox: [], news: [],
      teams: [
        { id: 10, name: "GHT", playerIds: [3, 41, 42], lineup: [3, 41, 42], followers: 9000 },
        { id: 15, name: "Magnifico", playerIds: [60, 61, 62], lineup: [60, 61, 62], followers: 7000 },
        { id: 20, name: "Emerald", playerIds: [156, 157, 158], lineup: [156, 157, 158], followers: 8000 },
      ],
      players: [
        { id: 3, name: "ikwy", teamId: 10, rating: 69, isUser: true, followers: 8000, morale: 70 },
        { id: 41, name: "Hyderr", teamId: 10, rating: 70, followers: 3000, morale: 70 },
        { id: 42, name: "Gramma", teamId: 10, rating: 70, followers: 3000, morale: 70 },
        { id: 60, name: "Toxiic", teamId: 15, rating: 76, followers: 4000, morale: 70 },
        { id: 61, name: "Mikeboy", teamId: 15, rating: 76, followers: 4000, morale: 70 },
        { id: 62, name: "Smokez", teamId: 15, rating: 76, followers: 4000, morale: 70 },
        { id: 156, name: "nachosky", teamId: 20, rating: 72, followers: 10000, morale: 70 },
        { id: 157, name: "Zen", teamId: 20, rating: 80, followers: 90000, morale: 70 },
        { id: 158, name: "Rizz", teamId: 20, rating: 71, followers: 5000, morale: 70 },
      ],
      events: [{ id: 1001, name: "Open 2", kind: "open", standings: [] }],
      fixtures: [],
      social: { posts: [], prompt: null },
    };
    var calls = { gameLines: 0 };
    function isPlayerCareer(s) { return s.mode === "player"; }
    function playerById(s, id) { return s.players.find((p) => p.id === id) || null; }
    function teamById(s, id) { return s.teams.find((t) => t.id === id) || null; }
    function handleFor(n) { return String(n).toLowerCase().replace(/[^a-z0-9]/g, ""); }
    function adjustMorale(p, d) { p.morale += d; }
    function bumpFollowers(s, p, amount, rand) { const g = Math.round(amount * 20); p.followers += g; return g; }
    function pushPost(s, rand, item) {
      s.social.posts.unshift({ id: s.nextId++, date: s.currentDate, likes: 100, reposts: 0, replies: 0, views: 1000, ...item });
      return s.social.posts[0];
    }
    function speak(p, text) { return String(text).toUpperCase(); }
    function playerPost(s, rand, p, text, opts) {
      return pushPost(s, rand, { kind: "player", authorId: p.id, name: p.name, handle: handleFor(p.name), club: "", followers: p.followers, text: speak(p, text), ...(opts || {}) });
    }
    function findPost(s, id) { return s.social.posts.find((p) => p.id === id) || null; }
    function canReplyTo(s, p) { return !!p && !p.mine && !p.answered && p.targetId != null && p.targetId === s.userPlayerId && (p.tone === "callout" || p.mention); }
    var REPLY_LINES = { respect: ["{target} all love"], callout: ["{target} check the scoreboard"], humble: ["{target} fair"] };
    function replyOptions(s, post) { return ["respect", "callout", "humble"].map((t) => ({ tone: t, text: REPLY_LINES[t][0].split("{target}").join("@" + post.handle) })); }
    function replyToPost(s, id, text, tone) {
      const post = findPost(s, Number(id));
      if (!canReplyTo(s, post)) return { ok: false, error: "nothing to answer" };
      const me = playerById(s, s.userPlayerId);
      let t = String(text || "").trim();
      if (!t) return { ok: false, error: "Say something first." };
      if (t.toLowerCase().indexOf("@" + post.handle) === -1) t = "@" + post.handle + " " + t;
      const tn = REPLY_LINES[tone] ? tone : "respect";
      const mine = pushPost(s, null, { kind: "player", authorId: me.id, name: me.name, handle: handleFor(me.name), text: t, mine: true, own: true, tone: tn, replyTo: post.id });
      post.answered = true;
      const gain = bumpFollowers(s, me, tn === "callout" ? 3 : 2);
      let back = null;
      const author = post.kind === "player" ? playerById(s, post.authorId) : null;
      if (author && tn === "callout") { adjustMorale(author, -3); back = playerPost(s, null, author, "@ikwy keep my name out of your posts", { targetId: me.id, tone: "callout", replyTo: mine.id }); }
      return { ok: true, gain, post: mine, back };
    }
    function lineupFor(s, team, fx) { return team.lineup.slice(); }
    function userSideId(s, fx) { return fx.homeId === s.userTeamId || fx.awayId === s.userTeamId ? s.userTeamId : null; }
    function socialAfterMatch(s, rand, fx) {
      for (const tid of [fx.homeId, fx.awayId]) for (const pid of teamById(s, tid).lineup) {
        const p = playerById(s, pid);
        if (p.isUser) continue;
        calls.gameLines++;
        playerPost(s, rand, p, "game line", { ctx: tid === fx.homeId ? "win" : "loss" });
      }
    }
    function chatter(s, authorId, tone) {
      const a = playerById(s, authorId);
      return playerPost(s, null, a, "still waiting for {target} to win something".replace("{target}", "@ikwy"), { targetId: s.userPlayerId, tone, mention: true, seen: false });
    }
    function finishEvent(s, ev, rand) { ev.championId = ev.winner; }
  `,
    sandbox
  );
  const run = (c, v) => {
    sandbox.__v = v;
    return vm.runInContext(c, sandbox);
  };
  return { sandbox, run };
}

function boot(league, settings = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ysocial-"));
  const dir = path.join(base, "builtin");
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(DIR, path.join(dir, "y-social"), { recursive: true });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: dir, source: "builtin" }] });
  new GameAdapter({ kernel, scopes: { main: league.run, league: league.run }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  for (const [k, v] of Object.entries(settings)) kernel.settings.set("y-social", k, v);
  return kernel;
}

const rel = (kernel, a, b) => (typeof kernel.career.score === "function" ? kernel.career.score(a, b) : kernel.career.relation(a, b).score);

test("y-social in the core: a series of the user's team -> reactions that tag the user, the game's lines of those players left out", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  assert.equal(kernel.plugins.get("y-social").status, "active", kernel.plugins.get("y-social").problems.join("; "));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  const state = league.sandbox.state;
  const fx = { id: 295, eventId: 1001, stage: "group", homeId: 10, awayId: 15, date: "2026-01-17", played: true, homeWins: 2, awayWins: 0, mvpId: 3,
    games: [{ homeLines: [{ id: 3, goals: 4, assists: 2, saves: 1, shots: 6 }], awayLines: [{ id: 60, goals: 0 }] }, { homeLines: [{ id: 3, goals: 2, assists: 1, saves: 0, shots: 3 }], awayLines: [] }] };
  state.fixtures.push(fx);
  league.run("socialAfterMatch(state, Math.random, __v)", fx);
  const tagged = state.social.posts.filter((p) => p.targetId === 3 && p.mention);
  assert.ok(tagged.length >= 1 && tagged.length <= 2, `rate limited: ${tagged.length}`);
  for (const p of tagged) {
    assert.ok(p.text.includes("@ikwy"), p.text);
    assert.notEqual(p.text, p.text.toUpperCase(), "our words, not the game's voice");
  }
  const opp = tagged.find((p) => [60, 61, 62].includes(p.authorId));
  assert.ok(opp, "a player of the losing side reacts");
  const gameLinesOfReactor = state.social.posts.filter((p) => p.authorId === opp.authorId && p.text === "GAME LINE");
  assert.equal(gameLinesOfReactor.length, 0, "the reactor does not also post the game's fixed line");
  assert.ok(state.social.posts.some((p) => p.text === "GAME LINE"), "the other players still post the game's lines");
  assert.ok(pushed.some((m) => m.name === "y-social:mention"), "the window is told");
  assert.ok(rel(kernel, "fans", 3) > 0, "a win pleases the public");
  kernel.stop();
});

test("y-social in the core: on the bench for a whole series, the other side does not talk to you about it (slipz)", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  // the user (id 3) has no line in any game: he sat on the bench
  const fx = { id: 296, eventId: 1001, stage: "group", homeId: 10, awayId: 15, date: "2026-01-17", played: true, homeWins: 2, awayWins: 0, mvpId: 5,
    games: [{ homeLines: [{ id: 5, goals: 4 }], awayLines: [{ id: 60, goals: 0 }] }, { homeLines: [{ id: 5, goals: 2 }], awayLines: [] }] };
  state.fixtures.push(fx);
  league.run("socialAfterMatch(state, Math.random, __v)", fx);
  const fromOpponents = state.social.posts.filter((p) => p.targetId === 3 && p.mention && [60, 61, 62].includes(p.authorId));
  assert.equal(fromOpponents.length, 0, `no "GGs, you were the better side" to a benched player: ${fromOpponents.map((p) => p.text).join(" | ")}`);
  kernel.stop();
});

test("y-social in the core: the game's mentions get our words, replies in six tones with consequences", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const post = league.run("chatter(state, 156, 'callout')");
  assert.ok(post.text.includes("@ikwy"));
  assert.ok(!/STILL WAITING FOR @IKWY TO WIN SOMETHING$/.test(post.text), "rewritten: " + post.text);
  assert.ok(post.mention && post.seen === false);

  // the game's reply list now has our seven answers
  const opts = league.run("replyOptions(state, __v)", post);
  assert.equal(opts.length, 7);
  assert.deepEqual(opts.map((o) => o.tone), ["Nice", "Cool", "Classy", "Bold", "Critical", "Hostile", "Ignore"]);
  assert.ok(opts.every((o) => o.text && !/[{}]/.test(o.text)));

  // hostile answer through the game's own path (what the Socials screen sends)
  const hostile = opts.find((o) => o.tone === "Hostile");
  const before = state.players.find((p) => p.id === 156).morale;
  const res = league.run("replyToPost(state, __v.id, __v.text, 'Hostile')", { id: post.id, text: hostile.text });
  assert.equal(res.ok, true);
  assert.equal(res.tone, "feindlich");
  assert.ok(res.post.text.startsWith("@nachosky"), "the game puts the handle in front");
  assert.equal(state.players.find((p) => p.id === 156).morale, before - 3, "the game's own effect of a callout is kept");
  assert.ok(!state.social.posts.some((p) => /KEEP MY NAME OUT/.test(p.text)), "the game's fixed answer is replaced");
  assert.ok(rel(kernel, 156, 3) <= -12, "he thinks less of the user");
  assert.ok(rel(kernel, "coach:10", 3) < 0, "the coach did not like that in public");
  const mem = kernel.career.memory({ type: "y:reply" });
  assert.equal(mem.length, 1);
  assert.equal(mem[0].data.tone, "feindlich");
  assert.deepEqual(mem[0].players, [3, 156]);
  assert.equal(post.targetKey, "p3", "aimed at the user: the game's For you keeps it");
  assert.equal(res.post.replyTo, post.id);
  if (res.back) {
    assert.equal(res.back.replyTo, post.id, "the thread hangs on its first post (the window draws one level)");
    assert.equal(res.back.targetKey, "p3");
    assert.ok(res.back.text.includes("@ikwy"));
  }
  kernel.stop();
});

test("y-social in the core: hostile exchanges turn into a feud; a 1v1 answer lands on the timeline", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  for (let i = 0; i < 4; i++) {
    state.currentDate = `2026-01-${20 + i}`;
    const p = league.run("chatter(state, 157, 'callout')");
    league.run("replyToPost(state, __v, 'you are trash, who asked', 'respect')", p.id); // written by hand
  }
  assert.ok(rel(kernel, 157, 3) <= -40 && rel(kernel, 3, 157) <= -40, `rivals: ${rel(kernel, 157, 3)} / ${rel(kernel, 3, 157)}`);
  const feud = kernel.career.memory({ type: "y:feud" });
  assert.equal(feud.length, 1, "one feud entry");
  assert.deepEqual([...feud[0].players].sort((a, b) => a - b), [3, 157]);
  assert.ok(state.social.posts.some((p) => p.kind === "fan" && /zen/i.test(p.text) && p.mention === false), "the media notice");

  // a challenge post from him and the user's bold answer via the notification path
  const inst = kernel.plugins.get("y-social").instance;
  const ch = inst._internal.tag(state, { sit: "challenge", tone: "hostile", player: state.players.find((p) => p.id === 157), slots: {}, cap: false });
  assert.ok(/1v1/i.test(ch.text), ch.text);
  const opts = kernel.invoke("y-social", "options", { id: ch.id });
  return opts.then(async (o) => {
    assert.equal(o.ok, true);
    const r = await kernel.invoke("y-social", "reply", { id: ch.id, tone: "mutig" });
    assert.equal(r.ok, true);
    assert.equal(r.mood, "accept");
    const c = kernel.career.memory({ type: "y:challenge" }).filter((e) => e.data.postId === ch.id);
    assert.equal(c.length, 1);
    assert.deepEqual(c[0].data, { from: 157, to: 3, format: "1v1", accepted: true, postId: ch.id });
    assert.deepEqual(c[0].players, [157, 3]);
    kernel.stop();
  });
});

test("y-social in the core: ignore marks it answered, posts nothing; settings switch things off", () => {
  const league = fakeLeague();
  const kernel = boot(league, { replaceGame: false, consequences: false });
  const state = league.sandbox.state;
  const p = league.run("chatter(state, 156, 'callout')");
  assert.equal(p.text, "STILL WAITING FOR @IKWY TO WIN SOMETHING", "replaceGame off: the game's own line");
  const n = state.social.posts.length;
  const r = league.run("replyToPost(state, __v, '(nicht antworten)', 'Ignorieren')", p.id);
  assert.equal(r.ok, true);
  assert.equal(r.ignored, true);
  assert.equal(p.answered, true);
  assert.equal(state.social.posts.length, n, "nothing posted");
  assert.equal(rel(kernel, 156, 3), 0, "consequences off");
  kernel.stop();
});

test("y-social in the core: quiet days stay within the weekly limit and never repeat", () => {
  const league = fakeLeague();
  const kernel = boot(league, { frequency: "high" });
  const state = league.sandbox.state;
  kernel.career.relate(157, 3, -60, "test");
  kernel.career.relate(41, 3, 40, "test");
  kernel.career.relate(3, 41, 40, "test");
  const days = 70;
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(2026, 1, 1 + i)).toISOString().slice(0, 10);
    state.currentDate = d;
    kernel.events.emit("game:day-advanced", { state });
  }
  const ours = state.social.posts.filter((p) => p.targetId === 3);
  assert.ok(ours.length >= 5, `something happens: ${ours.length}`);
  assert.ok(ours.length <= Math.ceil(days / 7) * 7, "weekly limit");
  const keys = ours.map((p) => engine.textKey(p.text));
  assert.equal(new Set(keys).size, keys.length, "no text twice");
  kernel.stop();
});

/**
 * The game's window, as decoded from RL Career Hub 0.2.0-beta.38 (renderer/app.js): what "For you" keeps
 * (xFeedPosts), what Notifications lists (xNotificationsHtml), how threads are drawn (threadPosts, one level)
 * and the badge on "Socials" (unseenMentions).
 */
const gameWindow = {
  forYou(state) {
    const me = "p" + state.userPlayerId;
    const key = (p) => (p.kind === "club" ? "c" + p.clubId : p.kind === "creator" ? "k" + p.authorId : "p" + p.authorId);
    const days = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
    return state.social.posts.filter((p) => {
      if (p.mine || p.own) return true;
      if (p.kind === "club" && p.clubId === state.userTeamId) return true;
      if ((state.social.follows || []).includes(key(p))) return true;
      if (p.targetKey === me) return true;
      if (days(p.date, state.currentDate) <= 3) return true;
      return false; // (+ big accounts and 1 in 4 by chance: left out here)
    });
  },
  notifications: (state) => state.social.posts.filter((p) => p.mention),
  threads(list) {
    const byId = new Map(list.map((p) => [p.id, p]));
    const kids = new Map();
    for (const p of list) {
      if (p.replyTo == null || !byId.has(p.replyTo)) continue;
      if (!kids.has(p.replyTo)) kids.set(p.replyTo, []);
      kids.get(p.replyTo).push(p);
    }
    const out = [];
    for (const p of list) {
      if (p.replyTo != null && byId.has(p.replyTo)) continue;
      out.push(p);
      for (const c of (kids.get(p.id) || []).slice().reverse()) out.push({ ...c, isReply: true });
    }
    return out;
  },
  badge: (state) => state.social.posts.filter((p) => p.mention && !p.seen).length,
  markSeen(state) {
    for (const p of state.social.posts) if (p.mention) p.seen = true;
  },
};

test("y-social and the game's Y: every post is in the feed, threads stay whole, the badge counts and clears", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const view = () => {
    const core = { plugins: {} };
    kernel.events.emit("game:snapshot", { snapshot: {}, state, core });
    return core.plugins["y-social"];
  };

  // an old answer of the game from before (like "@dvo: keep my name out of your posts"): the window hides it, so do we
  state.social.posts.push({ id: 344, date: "2025-12-05", kind: "player", authorId: 156, name: "nachosky", handle: "nachosky", text: "@ikwy would be decent if he passed", targetId: 3, tone: "callout", mention: true, seen: true, answered: true });
  state.social.posts.unshift({ id: 345, date: "2025-12-05", kind: "player", authorId: 3, handle: "ikwy", text: "@nachosky bold words", tone: "callout", replyTo: 344, mine: true, own: true });
  state.social.posts.unshift({ id: 346, date: "2025-12-05", kind: "player", authorId: 156, handle: "nachosky", text: "@ikwy keep my name out of your posts", targetId: 3, tone: "callout", replyTo: 345 });
  assert.equal(view().open.length, 0, "not listed: the game's window does not show it");

  // a mention now: in For you and Notifications, counted by the game's badge, listed on the card
  const ch = league.run("chatter(state, 157, 'callout')");
  assert.equal(ch.targetKey, "p3");
  assert.ok(gameWindow.forYou(state).includes(ch) && gameWindow.notifications(state).includes(ch));
  assert.equal(gameWindow.badge(state), 1);
  let v = view();
  assert.equal(JSON.stringify(v.open.map((p) => [p.id, p.where, p.unseen])), JSON.stringify([[ch.id, "home", true]]));
  assert.equal(v.count, 1);

  // the game's answer to one of the user's own posts (not a mention by the game): answerable, so it is one now
  const back = league.run("pushPost(state, null, { kind: 'player', authorId: 60, name: 'Toxiic', handle: 'toxiic', text: '@ikwy who?', targetId: 3, tone: 'callout' })");
  assert.equal(back.mention, true);
  assert.equal(back.seen, false);
  assert.equal(back.targetKey, "p3");

  // weeks later the thread with Zen goes on: reply, his answer, the user again - all drawn in the window
  state.currentDate = "2026-02-20";
  const opts = league.run("replyOptions(state, __v)", ch);
  const r1 = league.run("replyToPost(state, __v.id, __v.text, 'Hostile')", { id: ch.id, text: opts.find((o) => o.tone === "Hostile").text });
  assert.equal(r1.ok, true);
  const thread = () => state.social.posts.filter((p) => p.id === ch.id || p.replyTo === ch.id);
  for (const p of thread()) if (p.id !== ch.id) assert.equal(p.replyTo, ch.id, "one level: " + p.text);
  const drawn = gameWindow.threads(gameWindow.forYou(state)).map((p) => p.id);
  for (const p of thread()) assert.ok(drawn.includes(p.id), "in the window: " + p.text);
  // an author who answers back: the user answers again, still one thread in the window
  let deep = null;
  for (const who of [60, 61, 62, 156, 157, 41, 42]) {
    state.currentDate = "2026-02-2" + (deep ? 0 : 1);
    const m = league.run("chatter(state, __v, 'callout')", who);
    const o = league.run("replyOptions(state, __v)", m);
    const r = league.run("replyToPost(state, __v.id, __v.text, 'Hostile')", { id: m.id, text: o[5].text });
    if (r.back && league.run("canReplyTo(state, __v)", r.back)) {
      deep = { m, back: r.back };
      break;
    }
  }
  assert.ok(deep, "someone answers back");
  assert.equal(deep.back.mention, true);
  assert.equal(deep.back.seen, false, "an answer the user can answer again counts on the badge");
  const opts2 = league.run("replyOptions(state, __v)", deep.back);
  assert.equal(opts2.length, 7, "the seven tones under the answer too");
  const r2 = league.run("replyToPost(state, __v.id, __v.text, 'Kritisch')", { id: deep.back.id, text: opts2[4].text });
  assert.equal(r2.ok, true);
  assert.equal(r2.post.replyTo, deep.m.id, "the user's second reply hangs on the first post too");
  const drawn2 = gameWindow.threads(gameWindow.forYou(state)).map((p) => p.id);
  for (const p of state.social.posts.filter((x) => x.id === deep.m.id || x.replyTo === deep.m.id)) assert.ok(drawn2.includes(p.id), "in the window: " + p.text);
  assert.ok(drawn2.includes(r2.post.id) && (!r2.back || drawn2.includes(r2.back.id)));

  // seen the game's way (Notifications opened): the badge is gone, the open answers stay on the card
  gameWindow.markSeen(state);
  assert.equal(gameWindow.badge(state), 0);
  v = view();
  assert.ok(v.open.every((p) => !p.unseen));
  assert.ok(v.count >= v.open.length && v.open.length <= 3);
  kernel.stop();
});

test("y-social window: the home card is a shortcut (badge = open mentions), Antworten opens the post in the game's Y", async () => {
  const calls = { set: {}, render: 0, clicked: 0, invoked: [], closed: 0, selected: [] };
  const button = { scrollIntoView() {}, click() { calls.clicked++; } };
  const oldDoc = global.document;
  global.document = {
    querySelector(sel) {
      if (sel === "#app .navrow") return {};
      if (sel === '[data-action="x-reply"][data-id="1000"]') return calls.set.bigList === "x" ? button : null;
      return null;
    },
  };
  const snap = { rlcCore: { plugins: { "y-social": { open: [{ id: 1000, handle: "zen", text: "@ikwy 1v1?", where: "home", unseen: true }], count: 4, feuds: [] } } } };
  let card = null;
  const h = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat(), childNodes: kids.flat().filter(Boolean), append(...k) { this.kids.push(...k); this.childNodes.push(...k); } });
  const ctx = {
    id: "y-social",
    dom: { h },
    t: (x, vars) => String(x.en || x).replace(/\{(\w+)\}/g, (_, k) => (vars || {})[k]),
    i18n: { add() {} },
    game: { snapshot: () => snap, get: () => undefined, set: (k, v) => (calls.set[k] = v), render: () => calls.render++, refresh: async () => {} },
    ui: { addStyle() {}, addHomeCard: (d) => (card = d), notify() {}, choice: async () => null, select: (id) => calls.selected.push(id), isOpen: false, close() {}, toast() {}, update() {}, refresh() {} },
    settings: { get: () => undefined },
    on() {},
    events: { on() {}, emit() {} },
    invoke: async (a, p) => (calls.invoked.push(a), { ok: false, error: "gone" }),
    log: { warn() {}, info() {}, error() {} },
  };
  try {
    require(path.join(DIR, "ui.js"))(ctx);
    assert.ok(card && typeof card.badge === "function");
    assert.equal(card.badge(), 4, "the badge: every open mention, not only the three shown");
    assert.equal(card.visible(), true);
    const el = h("div");
    card.render(el, { close: () => calls.closed++ });
    const box = el.kids[0];
    const row = box.kids[0];
    const btn = row.kids.find((k) => k && k.tag === "button");
    btn.attrs.onclick();
    for (let i = 0; i < 20 && !calls.clicked; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls.closed, 1, "the popup closes");
    assert.deepEqual(calls.selected, ["hub.socials"]);
    assert.equal(calls.set.bigList, "x");
    assert.equal(calls.set.xView, "home");
    assert.equal(calls.set.xFeedTab, "foryou");
    assert.equal(calls.clicked, 1, "the game's own Reply under the post");
    assert.equal(calls.invoked.length, 0, "no dialog of our own when the game's Y can show it");
  } finally {
    global.document = oldDoc;
  }
});

// ---------------------------------------------------------------- phase 5: composer, 1v1 through the rivals plugin, "y-posts"

test("y-social composer: every kind and tone writes a post (en/de), the target is in it; hints and duel answers", () => {
  for (const lang of ["en", "de"]) {
    for (const [kind, spec] of Object.entries(engine.COMPOSE)) {
      assert.ok(logic.KINDS.some((k) => k.key === kind), `a label for ${kind}`);
      for (const tone of spec.tones) {
        const w = engine.writeCompose({ kind, tone, lang, slots: { target: "@zen", team: "GHT" }, seed: `t:${kind}:${tone}`, used: [], peek: true });
        assert.ok(w && w.text, `${lang} ${kind} ${tone}`);
        assert.ok(!/[{}]/.test(w.text), w.text);
        if (spec.target === "needed") assert.ok(w.text.toLowerCase().includes("@zen"), `${kind}/${tone}: ${w.text}`);
      }
    }
  }
  assert.equal(logic.challengeAnswer("mutig", null), "accept");
  assert.equal(logic.challengeAnswer("feindlich", null), "accept");
  assert.equal(logic.challengeAnswer("kritisch", null), "decline");
  assert.equal(logic.challengeAnswer("decline", null), "decline");
  assert.equal(logic.challengeAnswer("ignore", null), null);
  assert.ok(logic.composeEffects("praise", "nett", { target: true }).a > 0, "praise pleases");
  assert.ok(logic.composeEffects("critic", "feindlich", { target: true }).a < 0, "a hostile critic hurts");

  const c = logic.consequences({ tone: "feindlich", family: "attack", mate: false, persona: "cocky", fan: false });
  for (const lang of ["de", "en"]) {
    const s = logic.effectHint(c, { lang, family: "attack", tone: "feindlich", rel: -30, rival: null });
    assert.ok(s && s.split(", ").length <= 4, s);
    if (lang === "de") assert.ok(!/ß/.test(s), "Swiss spelling");
  }
  assert.match(logic.effectHint(c, { lang: "de", family: "challenge", tone: "mutig", duel: true }), /^nimmt das 1v1 an/);
  assert.match(logic.effectHint(c, { lang: "de", family: "challenge", tone: "kritisch", duel: true }), /^lehnt das 1v1 ab/);
  assert.match(logic.effectHint(c, { lang: "de", family: "send", tone: "mutig" }), /^1v1-Anfrage/);
  assert.match(logic.effectHint(null, { lang: "de", tone: "ignore", duel: true }), /1v1 verfällt/);
});

/** a stand-in for the rivals plugin's service (the contract of phase 5) */
function fakeRivals(kernel) {
  const f = { created: [], answered: [], seq: 0, list: [] };
  f.impl = {
    challenge(o) {
      const id = "c" + ++f.seq;
      f.created.push({ ...o, id });
      f.list.push({ id, from: o.from, to: o.to, format: "1v1", status: "pending", when: null, postId: o.postId == null ? null : o.postId, text: o.text || "" });
      return { ok: true, id };
    },
    answer(id, how, opts) {
      f.answered.push([id, how, opts || null]);
      const c = f.list.find((x) => x.id === id);
      if (!c) return { ok: false, error: "unknown" };
      c.status = how === "accept" ? "scheduled" : "declined";
      const y = kernel.services.get("y-posts");
      // like the real plugin: the user's own words only when asked (opts.post), a big mouth answers a decline
      if (opts && opts.post) y.post({ author: c.to, kind: how, vars: { id, from: c.from, to: c.to }, replyTo: c.postId });
      if (how === "decline") f.dodge = y.post({ author: c.from, kind: "challenge_dodged", vars: { id, from: c.from, to: c.to, text: "@ikwy scared? thought so" }, replyTo: c.postId, mention: true });
      return { ok: true };
    },
    open: () => f.list.filter((c) => c.status === "pending" || c.status === "scheduled"),
    rivalry: (pid) => (f.rival && f.rival[pid] ? { level: f.rival[pid], since: "2026-01-01", why: [], h2h: { w: 0, l: 0 }, last: null } : null),
  };
  kernel.services.provide("rivals", "rivals-fake", f.impl);
  return f;
}

test("y-social + rivals: an NPC's 1v1 post becomes a challenge, the reply answers it there, the thread stays one", async () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const fake = fakeRivals(kernel);
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;
  const zen = state.players.find((p) => p.id === 157);

  const ch = inst._internal.tag(state, { sit: "challenge", tone: "hostile", player: zen, slots: {}, cap: false });
  assert.equal(fake.created.length, 1, "the rivals plugin got the challenge");
  assert.deepEqual([fake.created[0].from, fake.created[0].to, fake.created[0].via, fake.created[0].postId], [157, 3, "y", ch.id]);
  assert.equal(ch.challengeId, "c1");

  const r = await kernel.invoke("y-social", "reply", { id: ch.id, tone: "mutig" });
  assert.equal(r.ok, true);
  assert.equal(r.mood, "accept");
  assert.deepEqual(fake.answered[0].slice(0, 2), ["c1", "accept"]);
  assert.equal(r.duel && r.duel.answer, "accept");
  assert.equal(ch.duel, "accept");
  const mine = state.social.posts.filter((p) => p.mine && p.replyTo === ch.id);
  assert.equal(mine.length, 1, "one reply of the user");
  assert.equal(kernel.career.memory({ type: "y:challenge" }).length, 0, "the rivals plugin writes the timeline, not us");

  // Ablehnen on a second one: the game's reply path, the rivals plugin's dodge post is the author's answer
  state.currentDate = "2026-01-18";
  const ch2 = inst._internal.tag(state, { sit: "challenge", tone: "hostile", player: state.players.find((p) => p.id === 156), slots: {}, cap: false });
  const n = await kernel.invoke("y-social", "challenge.answer", { id: ch2.challengeId, postId: ch2.id, answer: "decline" });
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.equal(n.answer, "decline");
  assert.deepEqual(fake.answered[1].slice(0, 2), [ch2.challengeId, "decline"]);
  assert.equal(ch2.duel, "decline");
  assert.equal(ch2.answered, true);
  const dodge = state.social.posts.find((p) => p.id === fake.dodge);
  assert.ok(dodge && dodge.replyTo === ch2.id && dodge.authorId === 156, "the dodge hangs under the challenge");
  const npc = state.social.posts.filter((p) => p.authorId === 156 && p.replyTo != null && p.replyTo !== ch2.id);
  assert.equal(npc.length, 0, "no second answer of our own on top of it");

  // the window's data
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { snapshot: {}, state, core });
  const v = core.plugins["y-social"];
  assert.equal(v.hasRivals, true);
  assert.ok(v.challenges.some((c) => c.id === "c1" && c.incoming && c.other && c.other.handle === "zen"));
  kernel.stop();
});

test("y-social + rivals: the composer posts as the user, a 1v1 goes to the rivals plugin, praise warms a teammate", async () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const fake = fakeRivals(kernel);
  const state = league.sandbox.state;

  const setup = await kernel.invoke("y-social", "compose.setup", {});
  assert.equal(setup.ok, true);
  assert.deepEqual(setup.kinds.map((k) => k.key), ["announce", "challenge", "praise", "critic", "mood"]);
  assert.ok(setup.kinds.every((k) => k.tones.every((t) => t.label && t.hint)));
  assert.ok(!setup.targets.some((p) => p.id === 3), "not the user");
  fake.rival = { 60: "nemesis" };
  const s2 = await kernel.invoke("y-social", "compose.setup", {});
  assert.equal(s2.targets[0].id, 60, "a nemesis first");
  assert.equal(s2.targets[0].level, "nemesis");

  const pv = await kernel.invoke("y-social", "compose.preview", { kind: "challenge", tone: "mutig", target: 157 });
  assert.equal(pv.ok, true);
  assert.ok(pv.text.toLowerCase().includes("@zen"), pv.text);
  assert.match(pv.hint, /1v1/);

  const r = await kernel.invoke("y-social", "compose.post", { kind: "challenge", tone: "mutig", target: 157 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const post = state.social.posts.find((p) => p.id === r.id);
  assert.ok(post && post.mine && post.text.toLowerCase().includes("@zen"));
  assert.equal(fake.created.length, 1);
  assert.deepEqual([fake.created[0].from, fake.created[0].to, fake.created[0].postId], [3, 157, r.id]);
  assert.equal(post.challengeId, "c1");
  assert.equal(r.answer, null, "with the rivals plugin he answers later, through it");

  const own = await kernel.invoke("y-social", "compose.post", { kind: "praise", tone: "nett", target: 41, text: "best teammate there is" });
  assert.equal(own.ok, true);
  assert.ok(state.social.posts.find((p) => p.id === own.id).text.includes("@hyderr"), "the target is put in front of own words");
  assert.ok(rel(kernel, 41, 3) > 0, "praise warms him");

  const bad = await kernel.invoke("y-social", "compose.post", { kind: "challenge", tone: "mutig" });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "target");
  kernel.stop();
});

test("y-social service y-posts: the rivals plugin's posts in our voice; the user's reply is not posted twice", async () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const fake = fakeRivals(kernel);
  const state = league.sandbox.state;
  const y = kernel.services.get("y-posts");
  assert.ok(y && typeof y.post === "function");

  // a pro challenges the user (the rivals plugin made it already: no second challenge)
  const id = y.post({ author: 157, kind: "challenge", vars: { id: "r7", from: 157, to: 3, tone: "tease" }, mention: true });
  const p = state.social.posts.find((x) => x.id === id);
  assert.ok(p && p.challengeId === "r7" && p.targetId === 3 && p.mention, JSON.stringify(p));
  assert.ok(p.text.includes("@ikwy"), p.text);
  assert.equal(fake.created.length, 0);

  // the result after the showmatch, under the challenge
  const won = y.post({ author: 157, kind: "played", vars: { id: "r7", from: 157, to: 3, score: [3, 1], winner: 157 }, replyTo: id });
  const wp = state.social.posts.find((x) => x.id === won);
  assert.ok(wp && wp.replyTo === id && wp.authorId === 157 && wp.text, wp && wp.text);

  // a jab waits while the feed is full of the user (about 1 in 4); with the scene talking, it comes
  for (let i = 0; i < 10; i++) league.run("playerPost(state, null, playerById(state, 61), 'scrims today', {})");
  assert.ok(y.post({ author: 60, kind: "jab", vars: {} }) != null);
  const said = y.post({ author: 60, kind: "challenge_dodged", vars: { text: "@ikwy ran away" } });
  assert.equal(state.social.posts.find((x) => x.id === said).text, "@ikwy ran away");
  assert.equal(y.post({ author: 60, kind: "something_else", vars: {} }), null, "nothing to say: null, the plugin posts its own line");

  // the user's own challenge, made on the rivals page: posted by us, effects left to the rivals plugin
  const before = rel(kernel, 156, 3);
  const uc = y.post({ author: 3, kind: "challenge", vars: { id: "r8", from: 3, to: 156, tone: "hostile" } });
  const up = state.social.posts.find((x) => x.id === uc);
  assert.ok(up && up.mine && up.challengeId === "r8" && up.text.toLowerCase().includes("@nachosky"));
  assert.equal(rel(kernel, 156, 3), before);
  assert.equal(fake.created.length, 0);

  // the user accepts on Y; the rivals plugin asks for the user's post (opts.post): it gets the reply that is there
  fake.list.push({ id: "r7", from: 157, to: 3, format: "1v1", status: "pending", when: null, postId: id, text: "" });
  const orig = fake.impl.answer;
  fake.impl.answer = (cid, how) => orig(cid, how, { post: true });
  const n = state.social.posts.length;
  const r = await kernel.invoke("y-social", "reply", { id, tone: "cool" });
  assert.equal(r.ok, true);
  const mine = state.social.posts.filter((x) => x.mine && x.replyTo === id);
  assert.equal(mine.length, 1, "one reply, not two");
  assert.ok(state.social.posts.length - n <= 3, "reply + answer + maybe a fan");
  kernel.stop();
});

test("y-social without the rivals plugin: a 1v1 from the composer is answered at once, the timeline has it", async () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const setup = await kernel.invoke("y-social", "compose.setup", {});
  assert.equal(setup.rivals, false);
  const r = await kernel.invoke("y-social", "compose.post", { kind: "challenge", tone: "cool", target: 157 });
  assert.equal(r.ok, true);
  assert.ok(r.answer && r.answer.handle === "zen" && /accept|dodge/.test(r.answer.mood), JSON.stringify(r.answer));
  const ans = state.social.posts.find((p) => p.id === r.answer.id);
  assert.equal(ans.replyTo, r.id);
  const m = kernel.career.memory({ type: "y:challenge" });
  assert.equal(m.length, 1);
  assert.equal(m[0].data.from, 3);
  assert.equal(m[0].data.to, 157);
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { snapshot: {}, state, core });
  assert.equal(core.plugins["y-social"].hasRivals, false);
  assert.deepEqual(core.plugins["y-social"].challenges, []);
  kernel.stop();
});

// ---------------------------------------------------------------- round 3: chips, both languages, the scene, followers

test("y-social chips and heat: short chips coloured by sign; the heat sets how much of the feed is about the user", () => {
  const c = logic.consequences({ tone: "feindlich", family: "attack", mate: false, persona: "cocky", fan: false });
  const chips = logic.effectChips(c, { lang: "de", family: "attack", tone: "feindlich", rel: -10, rival: null });
  assert.ok(chips.length >= 2 && chips.length <= 5, JSON.stringify(chips));
  assert.ok(chips.every((x) => x.t.length <= 12 && ["+", "-", ""].includes(x.s)), JSON.stringify(chips));
  assert.ok(chips.some((x) => x.t === "Rivalität" && x.s === ""), "a rivalry is grey");
  assert.ok(chips.some((x) => x.t === "−Coach" && x.s === "-"));
  assert.ok(chips.some((x) => x.t === "+Follower" && x.s === "+"));
  const mate = logic.effectChips(logic.consequences({ tone: "nett", family: "praise", mate: true }), { lang: "de", family: "praise", tone: "nett", mate: true });
  assert.ok(mate.some((x) => x.t === "+Team"), JSON.stringify(mate));
  assert.deepEqual(logic.effectChips(logic.consequences({ tone: "ignore", family: "attack" }), { lang: "de", tone: "ignore" }), [], "Ignorieren is a plain row");
  assert.equal(logic.effectChips(c, { lang: "en", family: "challenge", tone: "mutig", duel: true })[0].t, "1v1 ✓");
  for (const x of logic.effectChips(c, { lang: "de", tone: "feindlich", family: "attack" })) assert.ok(!/ß/.test(x.t));

  const quiet = logic.heat({ followers: 5000 });
  const loud = logic.heat({ recent: 9, rivals: 1, nemesis: 1, followers: 200000 });
  assert.ok(quiet >= 20 && quiet <= 35, `quiet ${quiet}`);
  assert.ok(loud > 60, `loud ${loud}`);
  assert.ok(Math.abs(logic.mentionCap(30) - 0.25) < 0.01, "about 1 in 4 at normal heat");
  assert.ok(logic.mentionCap(0) < logic.mentionCap(30) && logic.mentionCap(30) < logic.mentionCap(90));
  assert.ok(logic.heatRate(10) < logic.heatRate(30) && logic.heatRate(30) < logic.heatRate(80));
});

test("y-social engine: the same try in the other language is the post's second language", () => {
  const o = { sit: "lost_to_you", tone: "warm", lang: "en", persona: "pro", slots: { ...SLOTS, rivalHistory: { en: "2-1 in our series this season", de: "2:1 in unserer Serie diese Saison" } }, seed: "tw1", used: [], mustInclude: "@ikwy" };
  const w = engine.writePost(o);
  assert.ok(w && Number.isInteger(w.attempt), JSON.stringify(w));
  const again = engine.writePost({ ...o, used: undefined, peek: true, attempt: w.attempt });
  assert.equal(again.text, w.text, "the same try gives the same text");
  const de = engine.writePost({ ...o, lang: "de", used: undefined, peek: true, strict: true, attempt: w.attempt });
  assert.ok(de && de.text && de.text !== w.text && de.text.includes("@ikwy"), de && de.text);
  assert.ok(!/in our series/.test(de.text), "slot values in the post's own language");
  for (const lang of ["en", "de"]) for (const sit of ["scene_win", "scene_loss", "scene_grind", "scene_hype", "scene_banter"]) assert.ok(engine.tonesOf(sit, lang).length >= 2, `${lang} ${sit}`);
});

test("y-social in the core: both languages on our posts, the scene talks, posts about the user are capped, new followers", () => {
  const league = fakeLeague();
  const kernel = boot(league, { language: "en" });
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;

  // a mention of the game, in our words: English, with its German second language
  const m = league.run("chatter(state, 156, 'callout')");
  assert.equal(m.ylang, "en");
  assert.ok(m.textEn === m.text && m.textDe && m.textDe !== m.text, JSON.stringify(m));
  // the reply list: chips, Ignorieren plain
  const opts = league.run("replyOptions(state, __v)", m);
  assert.ok(opts.every((o) => Array.isArray(o.chips)));
  assert.deepEqual(opts[6].chips, [], "Ignorieren: a plain row");
  assert.ok(opts[5].chips.length > 0, "Feindlich shows what it does");
  // the user's reply (one of our answers): both languages, the game's @handle in front of both
  const r = league.run("replyToPost(state, __v.id, __v.text, 'Cool')", { id: m.id, text: opts[1].text });
  assert.equal(r.ok, true);
  assert.ok(r.post.textDe && r.post.textDe.startsWith("@nachosky") && r.post.textEn === r.post.text, JSON.stringify(r.post));

  // the cap: a feed full of the user takes no more of our posts about the user (a 1v1 or a rival still comes)
  state.currentDate = "2026-01-18";
  const zen = state.players.find((p) => p.id === 157);
  for (let i = 0; i < 3; i++) inst._internal.tag(state, { sit: "callout", tone: "tease", player: zen, slots: {}, cap: false });
  assert.equal(inst._internal.roomForUser(state), false);
  assert.equal(inst._internal.tag(state, { sit: "shoutout", tone: "warm", player: zen, slots: {} }), null, "it waits");

  // a quiet day of the scene: pros of other teams post about themselves (real players: the window shows the photo
  // and opens the profile), not about the user
  state.currentDate = "2026-01-19";
  const n0 = state.social.posts.length;
  inst._internal.scene(state);
  const scene = state.social.posts.slice(0, state.social.posts.length - n0);
  assert.ok(scene.length >= 1 && scene.length <= 4, `scene posts: ${scene.length}`);
  for (const p of scene) {
    assert.ok(["player", "club", "fan"].includes(p.kind), p.kind);
    assert.ok(p.yscene, "a scene post");
    if (p.kind === "player") assert.ok(p.authorId >= 0 && p.authorId !== 3, "a pro, not the user");
    assert.equal(p.targetId, undefined);
    assert.ok(!p.text.includes("@ikwy"), p.text);
    assert.ok(p.textEn && p.textDe, "both languages");
  }
  inst._internal.scene(state);
  assert.equal(state.social.posts.length, n0 + scene.length, "once a day");

  // a known pro follows the user: one card (a small account only in the game's own list)
  state.social.followedBy = [
    { key: "p157", date: state.currentDate, seen: false, seq: 1 },
    { key: "p61", date: state.currentDate, seen: false, seq: 2 },
  ];
  inst._internal.follows(state);
  inst._internal.follows(state);
  const f = pushed.filter((x) => x.name === "y-social:follow");
  assert.equal(f.length, 1, "Zen (90k followers) yes, once; a small account no");
  assert.equal(f[0].data.key, "p157");
  assert.equal(f[0].data.handle, "zen");
  kernel.stop();
});

test("y-social window: Translate post for our posts, the reply list shows chips instead of tone names, × closes it", () => {
  const hooks = {};
  const set = new Set();
  const words = { "Translate post": "Post übersetzen", "Show original": "Original anzeigen", "Translated from English": "Aus dem Englischen übersetzt" };
  const game = {
    xTranslated: set,
    I18: { getLanguage: () => "de" },
    tl: (s) => words[s] || s,
    linkifyPost: (s) => s,
    xReply: { id: 7, options: [{ tone: "Nett", text: "gg", chips: [{ t: "+Fans", s: "+" }, { t: "−Coach", s: "-" }] }, { tone: "Ignorieren", text: "Ignorieren", chips: [] }] },
  };
  let snap = { career: { mode: "player" } };
  const oldDoc = global.document;
  const oldWin = global.window;
  global.document = { addEventListener() {}, querySelector: () => null };
  global.window = {};
  const ctx = {
    id: "y-social",
    t: (x) => x.de,
    game: { get: (n) => game[n], snapshot: () => snap, render() {}, refresh: async () => {} },
    hooks: { around: (id, fn) => (hooks[id] = fn) },
    ui: { setContextHints() {}, toast() {} },
    i18n: { language: () => "de" },
    invoke: async () => ({ ok: false }),
    log: { warn() {}, info() {}, error() {} },
  };
  try {
    require(path.join(DIR, "ywin.js"))(ctx);
    const post = { id: 7, text: "gg @ikwy", ylang: "en", textEn: "gg @ikwy", textDe: "gg @ikwy, verdient" };
    const gameText = (p) => `<div class="x-text">${p.text}</div>`;
    // a manager career: the game's own Y as it is (this plugin runs in player careers only; its Post button needs it)
    snap = { career: { mode: "manager" } };
    const rail = '<nav class="xs-rail"><button class="xs-post" data-action="x-tweet-open">Post</button></nav>';
    assert.equal(hooks["hub:xRailHtml"](() => rail), rail, "the game's own Post button stays");
    assert.equal(hooks["hub:postTextHtml"](gameText, post), '<div class="x-text">gg @ikwy</div>');
    snap = { career: { mode: "player" } };
    let html = hooks["hub:postTextHtml"](gameText, post);
    assert.match(html, /<button data-action="x-translate" data-id="7">Post übersetzen<\/button>/);
    set.add(7); // the game's own toggle (its click handler)
    html = hooks["hub:postTextHtml"](gameText, post);
    assert.ok(html.includes("gg @ikwy, verdient") && html.includes("Original anzeigen") && html.includes("Aus dem Englischen übersetzt"), html);
    // the game's own posts: as the game draws them
    const own = '<div class="x-text">hi</div><div class="x-translate"><button data-action="x-translate" data-id="9">Post übersetzen</button></div>';
    assert.equal(hooks["hub:postTextHtml"](() => own, { id: 9, text: "hi" }), own);
    // another text now (the AI writer): no translation of something else
    assert.equal(hooks["hub:postTextHtml"](gameText, { ...post, id: 8, text: "something else" }), '<div class="x-text">something else</div>');

    const box =
      '<div class="x-reply-box"><button class="x-reply-opt t-Nett" data-action="x-reply-pick" data-i="0"><b>Nett</b> gg</button>' +
      '<button class="x-reply-opt t-Ignorieren" data-action="x-reply-pick" data-i="1"><b>Ignorieren</b> Ignorieren</button><div class="x-reply-own"></div></div>';
    const out = hooks["hub:replyBoxHtml"](() => box, { id: 7 });
    assert.ok(!/<b>Nett<\/b>/.test(out) && !/<b>Ignorieren<\/b>/.test(out), "no tone names: " + out);
    assert.match(out, /class="ys-chip up">\+Fans</);
    assert.match(out, /class="ys-chip down">−Coach</);
    assert.match(out, /data-action="x-reply-cancel"/, "a × for the mouse");
    assert.match(out, /data-i="0" data-focus-key="ypost\/7"/, "the controller lands on the first answer");

    // a post: the name (profile) and the text are the controller's stops
    const article = '<article class="x-post">\n <div class="x-face"></div><div class="x-body"><div class="x-head"><span class="x-name pname" data-action="x-profile" data-key="p157">Zen</span></div><div class="x-text">hi</div><div class="x-actions"></div></div></article>';
    game.xReply = null;
    const a = hooks["hub:postHtml"](() => article, { id: 12 });
    assert.match(a, /<div class="x-text ys-focus" tabindex="0" data-focus-key="ypost\/12">/);
    assert.ok(!/x-head rlc-no-focus/.test(a), "the name stays reachable");
    assert.match(a, /data-prof/);
  } finally {
    global.document = oldDoc;
    global.window = oldWin;
  }
});

// ---------------------------------------------------------------- the real save (a copy)

const SAVE = path.join(os.homedir(), "Documents", "RL Career Core", "data", "saves", "team-vitality.json");
const needSave = { skip: !fs.existsSync(SAVE) && "no player save on this machine" };

test("y-social on a copy of the real save: series posts for the last series, 60 quiet days", needSave, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ysocial-save-"));
  const copy = path.join(tmp, "save.json");
  fs.copyFileSync(SAVE, copy);
  const real = JSON.parse(fs.readFileSync(copy, "utf8")).state;
  const league = fakeLeague();
  league.run("state = __v", real);
  const kernel = boot(league);
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;
  const mine = state.fixtures.filter((f) => f.played && (f.homeId === state.userTeamId || f.awayId === state.userTeamId));
  assert.ok(mine.length > 0);
  const fx = mine[mine.length - 1];
  const plan = inst._internal.planSeries(state, fx);
  assert.ok(plan && plan.posts.length >= 1, "something to say about the last series");
  assert.ok(plan.facts.opp && plan.facts.score);
  const before = state.social.posts.length;
  const room = inst._internal.roomForUser(state);
  league.run("socialAfterMatch(state, Math.random, __v)", fx);
  const fresh = state.social.posts.slice(0, state.social.posts.length - before);
  const handleUser = "@" + state.players.find((p) => p.id === state.userPlayerId).name.toLowerCase().replace(/[^a-z0-9]/g, "");
  // a reaction comes when the feed has room for the user (about 1 in 4 at normal heat) or a rival is involved
  if (room || plan.posts.some((p) => p.prio >= 15)) assert.ok(fresh.some((p) => p.targetId === state.userPlayerId && p.text.includes(handleUser)), fresh.map((p) => p.text).join(" | "));
  for (let i = 0; i < 60; i++) {
    state.currentDate = new Date(Date.UTC(2026, 1, 1 + i)).toISOString().slice(0, 10);
    kernel.events.emit("game:day-advanced", { state });
  }
  const ours = state.social.posts.filter((p) => p.targetId === state.userPlayerId && typeof p.text === "string");
  const keys = ours.map((p) => engine.textKey(p.text));
  assert.equal(new Set(keys).size, keys.length, "nothing repeats");
  const box = state.rlcCore.plugins["y-social"].data;
  assert.ok(box.used.length <= engine.USED_MAX);
  assert.ok(JSON.stringify(box).length < 60000, "the store stays small");
  kernel.stop();
});

// ---------------------------------------------------------------- the scene, the game's own posts, fitting answers

const nextDay = (date, n = 1) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
/** every line of a reply family (without marks), lower case */
const familyLines = (fam) => Object.values(engine.PARTS.en.reply[fam]).flat().map((l) => engine.bare(l).toLowerCase());

test("y-social and the game's own posts: ambient posts pass through untouched, teammates keep their own lines", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  // a post of the game's scene (no tag): exactly what the game wrote
  const zen = league.run("playerPost(state, null, playerById(state, 157), 'we cooked, simple as', { ctx: 'grind' })");
  assert.equal(zen.text, "WE COOKED, SIMPLE AS");
  assert.equal(zen.targetKey, undefined);
  assert.equal(zen.ylang, undefined);
  assert.ok(state.social.posts.includes(zen));
  // a club post and a fan post of the game: kept as they are
  const club = league.run("pushPost(state, null, { kind: 'club', authorId: -1, clubId: 20, name: 'Emerald', handle: 'emerald', text: 'Team news: Rizz is away' })");
  assert.equal(club.text, "Team news: Rizz is away");
  // after a series of the user: only the other side's reactors lose their game line, the teammates post theirs
  kernel.career.relate(41, 3, 70, "test");
  kernel.career.relate(3, 41, 70, "test");
  const fx = { id: 296, eventId: 1001, stage: "group", homeId: 10, awayId: 15, date: "2026-01-17", played: true, homeWins: 2, awayWins: 0, mvpId: 3,
    games: [{ homeGoals: 6, awayGoals: 1, homeLines: [{ id: 3, goals: 4, assists: 2, saves: 1, shots: 6 }], awayLines: [] }, { homeGoals: 5, awayGoals: 0, homeLines: [{ id: 3, goals: 3, assists: 1, saves: 0, shots: 3 }], awayLines: [] }] };
  state.fixtures.push(fx);
  league.run("socialAfterMatch(state, Math.random, __v)", fx);
  for (const id of [41, 42]) assert.equal(state.social.posts.filter((p) => p.authorId === id && p.text === "GAME LINE").length, 1, `teammate ${id} keeps the game's line`);
  kernel.stop();
});

test("y-social scene: lively on match days, quiet on empty days, never spam", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;
  const perDay = (days, active) => {
    const counts = [];
    for (let i = 0; i < days; i++) {
      state.currentDate = nextDay(state.currentDate);
      if (active) {
        state.fixtures.push({ id: 5000 + i * 2, homeId: 15, awayId: 20, date: state.currentDate, played: true, homeWins: i % 2 ? 3 : 1, awayWins: i % 2 ? 0 : 3, games: [] });
        state.fixtures.push({ id: 5001 + i * 2, homeId: 20, awayId: 15, date: nextDay(state.currentDate, 2), played: false });
      }
      const before = state.social.posts.length;
      inst._internal.scene(state);
      const made = state.social.posts.slice(0, state.social.posts.length - before);
      for (const p of made) {
        assert.ok(p.yscene, "a scene post");
        assert.ok(!String(p.text).includes("@ikwy"), "not about the user: " + p.text);
        assert.equal(p.targetId, undefined);
        assert.ok(p.textEn && p.textDe, "both languages: " + p.text);
      }
      counts.push(made.length);
    }
    return counts;
  };
  const quiet = perDay(40, false);
  const busy = perDay(40, true);
  for (const c of [...quiet, ...busy]) assert.ok(c <= logic.SCENE_MAX, `at most ${logic.SCENE_MAX} a day (${c})`);
  const all = [...quiet, ...busy];
  for (let i = 2; i < all.length; i++) assert.ok(all[i] + all[i - 1] + all[i - 2] <= logic.SCENE_3DAYS, "never spam over three days");
  const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  assert.ok(avg(quiet) > 0.2 && avg(quiet) < 1.6, `quiet days: ${avg(quiet)}`);
  assert.ok(avg(busy) > avg(quiet) + 0.4, `match days are livelier: ${avg(busy)} vs ${avg(quiet)}`);
  // the kinds of the scene: more than training
  const kinds = new Set(state.social.posts.filter((p) => p.yscene).map((p) => p.yscene));
  assert.ok(kinds.size >= 8, [...kinds].join(", "));
  assert.ok(kinds.has("scene_win") || kinds.has("scene_loss") || kinds.has("media_result"), "results of other teams");
  kernel.stop();
});

test("y-social scene: budget by the day (logic)", () => {
  const r = () => 0.5;
  assert.equal(logic.sceneBudget({ results: 0, rand: r, gameToday: 30 }), 0, "the game was loud and nothing happened");
  assert.ok(logic.sceneBudget({ results: 6, eventNear: true, window: true, rand: r }) >= 2);
  assert.ok(logic.sceneBudget({ results: 20, window: true, short: 40, rand: r }) <= logic.SCENE_MAX);
  assert.equal(logic.sceneBudget({ results: 6, rand: r, recent: logic.SCENE_3DAYS }), 0, "three days full");
});

test("y-social replies: the options fit the post (a declined 1v1 is no praise), effects make sense", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;
  const hyderr = state.players.find((p) => p.id === 41);
  const praise = [...familyLines("praise"), ...familyLines("mate_praise"), ...familyLines("fan_praise")];
  const noPraise = (opts, what) => {
    for (const o of opts) for (const l of praise) assert.ok(!o.text.toLowerCase().includes(l), `${what}: "${o.text}" is a thank-you for praise`);
  };

  // a teammate turns the user's 1v1 down: "not now. team comes first"
  const no = inst._internal.tag(state, { sit: "duel_decline", tone: "neutral", player: hyderr, slots: {}, cap: false });
  assert.ok(no, "posted");
  assert.equal(inst._internal.familyOf(state, no), "duel_declined");
  assert.ok(inst._internal.replyCond(state, no).includes("mate"));
  const opts = league.run("replyOptions(state, __v)", no);
  assert.equal(opts.length, 7);
  noPraise(opts, "declined 1v1");
  const fits = familyLines("duel_declined");
  assert.ok(opts.slice(0, 6).every((o) => fits.some((l) => o.text.toLowerCase().includes(l))), opts.map((o) => o.text).join(" | "));
  // mocking a teammate costs the team, a fair "offer stands" does not
  const hostile = opts.find((o) => o.tone === "Hostile");
  assert.ok(hostile.chips.some((c) => c.t === "−Team"), JSON.stringify(hostile.chips));
  const nice = opts.find((o) => o.tone === "Nice");
  assert.ok(!nice.chips.some((c) => c.t === "−Team"), JSON.stringify(nice.chips));

  // a game post nobody knows (no meta, a plain tone): neutral answers, never a thank-you
  const odd = league.run("pushPost(state, null, { kind: 'player', authorId: 61, name: 'Mikeboy', handle: 'mikeboy', text: '@ikwy what do you think about the new patch', targetId: 3, tone: 'humble', mention: true, seen: false })");
  assert.equal(inst._internal.familyOf(state, odd), "neutral");
  noPraise(league.run("replyOptions(state, __v)", odd), "unknown post");

  // a ranked post (the ranked plugin through y-posts): ranked answers, no 1v1 buttons
  const svc = kernel.services.get("y-posts");
  const id = svc.post({ author: 157, kind: "ranked", vars: { textEn: "@ikwy queued into you in 1v1 ranked, gg", textDe: "@ikwy im 1v1 Ranked gegen dich, gg", to: 3, userWon: true }, mention: true });
  const rp = state.social.posts.find((p) => p.id === id);
  assert.equal(inst._internal.familyOf(state, rp), "ranked");
  const ro = league.run("replyOptions(state, __v)", rp);
  assert.ok(ro.every((o) => !o.chips.some((c) => /1v1/.test(c.t))), "no 1v1 accept/decline on a ranked post");
  kernel.stop();
});

test("y-social replies: result-aware lines (no 'we had our chances' after a beating)", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  const inst = kernel.plugins.get("y-social").instance;
  const toxiic = state.players.find((p) => p.id === 60);
  const rout = { homeId: 10, awayId: 15, homeWins: 3, awayWins: 0, games: [{ homeGoals: 9, awayGoals: 2 }, { homeGoals: 7, awayGoals: 1 }, { homeGoals: 11, awayGoals: 1 }] };
  assert.equal(logic.marginOf(rout), "rout");
  assert.equal(logic.marginOf({ homeWins: 3, awayWins: 2, games: [] }), "close");
  assert.equal(logic.marginOf({ homeWins: 1, awayWins: 0, games: [{ homeGoals: 3, awayGoals: 2 }] }), "close");
  const notAfterRout = engine.PARTS.en.sits.lost_to_you.neutral.core.filter((l) => /^\[-rout\]/.test(l)).map((l) => engine.bare(l).split("{target}")[0].toLowerCase());
  assert.ok(notAfterRout.length >= 1);
  for (let i = 0; i < 60; i++) {
    state.currentDate = nextDay(state.currentDate);
    for (const tone of ["warm", "neutral", "salty"]) {
      const p = inst._internal.tag(state, { sit: "lost_to_you", tone, player: toxiic, slots: { opp: "Magnifico", score: "3-0" }, cond: ["rout"], cap: false });
      if (!p) continue;
      assert.ok(!/had our chances|hatten unsere chancen/i.test(p.text), p.text);
      assert.ok(!/had our chances|hatten unsere chancen/i.test(p.textDe || ""), p.textDe);
    }
  }
  // the scene's results too: a 3-0 by many goals is no "not our day"
  const lines = engine.PARTS.en.sits.scene_loss.neutral.core.filter((l) => engine.fits(l, ["rout"])).map(engine.bare);
  assert.ok(!lines.includes("not our day. gg {opp}"), lines.join(" | "));
  kernel.stop();
});

test("y-social: nobody follows himself (the game counts the user into his own roster)", () => {
  const league = fakeLeague();
  const kernel = boot(league);
  const state = league.sandbox.state;
  league.run("state.social.follows = ['c10', 'p3', 'p41']; state.social.followedBy = [{ key: 'p3', date: '2026-01-17' }, { key: 'p41', date: '2026-01-17' }, 'p3']");
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  assert.deepEqual([...state.social.follows], ["c10", "p41"]);
  assert.deepEqual([...state.social.followedBy].map((x) => x.key), ["p41"]);
  kernel.stop();
});

test("y-social composer: a statement to everyone comes first, Enter on the finished text posts it", () => {
  const src = fs.readFileSync(path.join(DIR, "ywin.js"), "utf8");
  assert.match(src, /return everyone \+ \(rows/, "in the list, not in a button below it");
  assert.match(src, /data-focus-key="ys-comp\/post"\$\{can \? \(st\.own \? "" : ` data-focus-default="1"`\)/);
});
