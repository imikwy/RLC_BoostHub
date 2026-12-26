"use strict";

// Friends & messages: who the user knows, what he can write, how they answer, what they write on their own,
// the invites answered in a message; and the texts (every message in German and English, Swiss "ss").

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const S = require("../core/plugins/social/logic");
const T = require("../core/plugins/social/texts");

const PLUGIN_DIR = path.join(__dirname, "..", "core", "plugins", "social");

test("social: the manifest is valid; every text in German and English with as many variants; no sharp s", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  assert.deepEqual(validateManifest(raw).errors, []);
  for (const f of fs.readdirSync(PLUGIN_DIR)) assert.ok(!fs.readFileSync(path.join(PLUGIN_DIR, f), "utf8").includes("ß"), f);
  const pair = (x, where) => {
    assert.ok(x && x.de && x.en, where);
    if (Array.isArray(x.en)) assert.equal(x.de.length, x.en.length, `${where}: as many German as English variants`);
  };
  for (const [k, s] of Object.entries(T.SAY)) {
    pair(s.label, `SAY.${k}.label`);
    pair(s.hint, `SAY.${k}.hint`);
    pair(s.text, `SAY.${k}.text`);
  }
  for (const [k, moods] of Object.entries(T.ANSWER)) for (const [m, x] of Object.entries(moods)) pair(x, `ANSWER.${k}.${m}`);
  for (const [k, x] of Object.entries(T.WRITE)) pair(x, `WRITE.${k}`);
  for (const [k, x] of Object.entries(T.NOTE)) pair(x, `NOTE.${k}`);
  for (const [k, x] of Object.entries(T.WHY)) pair(x, `WHY.${k}`);
  // every social message has an answer for every mood it can get
  for (const k of ["smalltalk", "gg", "congrats", "chin", "thanks", "re.thanks", "re.yes", "re.hello"]) for (const m of ["warm", "neutral", "cold"]) assert.ok(T.ANSWER[k][m], `${k}:${m}`);
  for (const m of ["hot", "calm", "funny"]) assert.ok(T.ANSWER.trash[m] && T.ANSWER["re.calm"][m], m);
  for (const why of ["yes", "tired", "busy", "rel", "gap", "match", "no"]) assert.ok(T.ANSWER.duo[why], why);
});

test("social: the groups, the moods, the texts in the game's language", () => {
  assert.equal(S.groupOf({ party: true, him: -60 }), "party", "in the party is in the party");
  assert.equal(S.groupOf({ him: -45 }), "rivals");
  assert.equal(S.groupOf({ rival: true, mutual: true }), "rivals", "a rivalry beats a follow");
  assert.equal(S.groupOf({ mutual: true }), "friends");
  assert.equal(S.groupOf({ him: 35, me: 25 }), "friends");
  assert.equal(S.groupOf({ him: 35, me: 5, team: true }), "team", "liked one way only: just a team-mate");
  assert.equal(S.groupOf({ sessions: 2 }), "friends", "regular party partners");
  assert.equal(S.groupOf({}), "known");
  assert.equal(S.moodFor("smalltalk", 40, "pro"), "warm");
  assert.equal(S.moodFor("smalltalk", 0, "pro"), "neutral");
  assert.equal(S.moodFor("smalltalk", -20, "pro"), "cold");
  assert.equal(S.moodFor("sorry", -30, "pro"), "yes");
  assert.equal(S.moodFor("sorry", -60, "pro"), "no", "too late for that");
  assert.equal(S.moodFor("trash", -10, "funny"), "funny");
  assert.equal(S.moodFor("trash", 10, "cocky"), "hot");
  assert.equal(S.moodFor("trash", 10, "humble"), "calm");
  assert.equal(S.effectOf("sorry", "yes"), S.EFFECT.sorryYes);
  assert.equal(S.effectOf("sorry", "no"), 0);
  assert.ok(S.effectOf("trash", "hot") < 0);
  assert.equal(S.effectOf("smalltalk", "cold"), 0, "a cold answer: nothing gained");
  assert.equal(S.partyNo("tired"), "tired");
  assert.equal(S.partyNo("mode"), "no");
  // texts: by key and variant, in German or English
  assert.equal(S.messageText({ by: "me", key: "congrats", v: 0, vars: { opp: "KC" } }, "de"), "Glückwunsch zum Sieg gegen KC! Verdient.");
  assert.equal(S.messageText({ by: "me", key: "congrats", v: 0, vars: { opp: "KC" } }, "en"), "Congrats on the win over KC! Deserved.");
  assert.equal(S.messageText({ by: "them", key: "duo:gap", v: 1 }, "de"), "Unsere Ränge liegen zu weit auseinander.");
  assert.equal(S.messageText({ by: "them", key: "won", v: 0, vars: { opp: "G2" } }, "en-GB"), "Congrats on the win over G2! Played well.");
  assert.match(S.messageText({ by: "note", key: "error", vars: { why: "asks" } }, "de"), /genug Leute gefragt/);
  assert.equal(S.personaOf(7), S.personaOf(7), "the same personality every time");
});

test("social: what the user can write: the fitting answer first, play together, news, limits and pauses", () => {
  const base = { today: "2026-02-10", him: 10 };
  assert.deepEqual(S.presets(base), ["smalltalk"], "a stranger: small talk");
  assert.equal(S.presets({ ...base, lastThem: "won" })[0], "re.thanks", "he congratulated: say thanks first");
  assert.equal(S.presets({ ...base, lastThem: "matchday" })[0], "re.yes");
  assert.equal(S.presets({ ...base, lastThem: "jab" })[0], "re.calm");
  const all = S.presets({ ...base, party: { 2: "ok", 3: "asked" }, canScrim: true, canChallenge: true, recent: { won: "KC", gg: true }, followsMe: true });
  assert.deepEqual(all, ["duo", "scrim", "congrats", "gg", "thanks", "smalltalk", "challenge"]);
  assert.ok(!S.presets({ ...base, recent: { lost: "KC" } }).includes("congrats"));
  assert.ok(S.presets({ ...base, recent: { lost: "KC" } }).includes("chin"));
  // cold: an apology and a jab are there; a warm friend gets neither
  assert.ok(S.presets({ ...base, him: -30 }).includes("sorry"));
  assert.ok(S.presets({ ...base, him: -30 }).includes("trash"));
  assert.ok(!S.presets({ ...base, him: 30 }).includes("sorry"));
  assert.ok(!S.presets({ ...base, him: 30 }).includes("trash"));
  assert.ok(!S.presets({ ...base, him: -5, followsMe: true }).includes("thanks"), "no thanks to someone who dislikes you");
  // pauses: the same thing not again too soon
  assert.ok(!S.presets({ ...base, recent: { gg: true }, used: { gg: "2026-02-09" } }).includes("gg"));
  assert.ok(S.presets({ ...base, recent: { gg: true }, used: { gg: "2026-02-06" } }).includes("gg"));
  assert.ok(!S.presets({ ...base, used: { smalltalk: "2026-02-10" } }).includes("smalltalk"), "small talk once a day");
  assert.ok(!S.presets({ ...base, him: -30, used: { sorry: "2026-02-01" } }).includes("sorry"), "an apology again only after two weeks");
  // enough for today
  assert.deepEqual(S.presets({ ...base, sentToday: S.LIMIT.perDay }), []);
  // conversations stay small
  const list = Array.from({ length: S.LIMIT.keep + 10 }, (_, i) => ({ id: i }));
  assert.equal(S.trim(list).length, S.LIMIT.keep);
  assert.equal(S.trim(list)[0].id, 10, "the oldest go");
  const threads = {};
  for (let i = 0; i < S.LIMIT.threads + 5; i++) threads[i] = { last: `2026-01-${String((i % 28) + 1).padStart(2, "0")}:${i}`, unread: i === 0 ? 1 : 0 };
  S.pruneThreads(threads);
  assert.equal(Object.keys(threads).length, S.LIMIT.threads);
  assert.ok(threads[0], "an unread conversation stays");
});

// ------------------------------------------------------------------ the plugin in a career

function career() {
  return {
    mode: "player",
    season: 1,
    currentDate: "2026-02-10",
    userPlayerId: 1,
    userTeamId: 10,
    teams: [
      { id: 10, name: "GHT", abbrev: "GHT", playerIds: [1, 2] },
      { id: 20, name: "Karmine Corp", abbrev: "KC", playerIds: [3] },
      { id: 30, name: "G2", abbrev: "G2", playerIds: [4] },
    ],
    players: [
      { id: 1, name: "ikwy", isUser: true, teamId: 10, rating: 74, followers: 5000 },
      { id: 2, name: "Hyderr", teamId: 10, rating: 74, followers: 2000 },
      { id: 3, name: "juicy", teamId: 20, rating: 88, followers: 200000 },
      { id: 4, name: "Rival", teamId: 30, rating: 80, followers: 9000 },
      { id: 5, name: "Stranger", teamId: 30, rating: 70, followers: 100 },
    ],
    fixtures: [
      // yesterday: KC beat G2, the user's GHT lost to G2
      { id: 1, homeId: 20, awayId: 30, date: "2026-02-09", played: true, homeWins: 3, awayWins: 1 },
      { id: 2, homeId: 10, awayId: 30, date: "2026-02-09", played: true, homeWins: 1, awayWins: 3 },
    ],
    social: { follows: ["p3"], followedBy: [{ key: "p3" }, { key: "p5" }], posts: [] },
    inbox: [],
    news: [],
  };
}

function boot(state) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-social-"));
  fs.cpSync(PLUGIN_DIR, path.join(base, "builtin", "social"), { recursive: true });
  const kernel = new Kernel({ coreVersion: "0.2.0-beta.20", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger: new Logger({ console: false }), pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }] });
  let saves = 0;
  kernel.game = { state: () => state, careerType: (s) => (s ? (s.mode === "player" ? "player" : "manager") : null), save: () => (saves++, true), scopeGet: () => undefined, scopeSet: () => {}, scopes: {} };
  kernel.language = () => "de";
  // ranked and rivals as the social plugin sees them (their own rules are tested in their tests)
  const rk = {
    invites: [],
    scrimOffers: [],
    next: null,
    asked: [],
    party: [],
  };
  kernel.services.provide("ranked", "test", {
    pals: () => [],
    party: () => (rk.party.length ? { mates: rk.party.map((id) => ({ id })) } : null),
    of: () => ({ rank: { de: "Champion II", en: "Champion II" } }),
    invites: () => rk.invites.map((x) => ({ ...x, name: (state.players.find((p) => p.id === x.pid) || {}).name })),
    invite: (pid, mode) => {
      rk.asked.push({ pid, mode });
      if (rk.invites.some((x) => x.pid === pid) || pid === 2) {
        rk.invites = rk.invites.filter((x) => x.pid !== pid);
        rk.party.push(pid);
        return { ok: true, yes: true, name: "x" };
      }
      return { ok: true, yes: false, why: "tired" };
    },
    declineInvite: (pid) => ((rk.invites = rk.invites.filter((x) => x.pid !== pid)), { ok: true }),
    partyStatus: (pid) => (rk.party.includes(pid) ? { 3: "inParty" } : { 2: "ok", 3: "ok" }),
    scrims: () => ({ offers: rk.scrimOffers, next: rk.next }),
    canScrim: (pid) => pid === 3 && !rk.next,
    answerScrim: (id, yes) => {
      const o = rk.scrimOffers.find((x) => x.id === id);
      rk.scrimOffers = rk.scrimOffers.filter((x) => x.id !== id);
      if (yes) rk.next = o;
      return { ok: true, yes };
    },
    askScrim: (pid, mode, bestOf) => ({ ok: true, yes: true, name: "juicy", scrim: { date: "2026-02-12", mode, bestOf } }),
  });
  const rv = { open: [], seq: 0 };
  kernel.services.provide("rivals", "test", {
    open: () => rv.open,
    rivalry: (pid) => (pid === 4 ? { level: "rival" } : null),
    challenge: (o) => {
      const c = { id: ++rv.seq, from: o.from, to: o.to, format: "1v1", status: "pending" };
      rv.open.push(c);
      return { ok: true, id: c.id };
    },
    answer: (id, how) => {
      const c = rv.open.find((x) => x.id === id);
      if (!c) return { ok: false, error: "unknown" };
      if (how === "accept") c.status = "scheduled";
      else rv.open = rv.open.filter((x) => x !== c);
      return { ok: true, when: how === "accept" ? "2026-02-11" : undefined };
    },
  });
  kernel.start();
  const p = kernel.plugins.get("social");
  assert.equal(p.status, "active", p.problems.join("; "));
  const pushed = [];
  kernel.events.on("ui:push", (m) => pushed.push(m));
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  const inv = (a, q) => kernel.invoke("social", a, q);
  return { kernel, rk, rv, pushed, inv, saves: () => saves };
}

test("social: the people the user knows, grouped, with what he is up to", async () => {
  const state = career();
  const { kernel, inv } = boot(state);
  kernel.career.relate(4, 1, -50, "test: hates the user");
  kernel.career.relate(5, 1, 3, "test: met in ranked");
  const v = await inv("view");
  assert.equal(v.ok, true);
  const names = (g) => v.people[g].map((p) => p.name);
  assert.deepEqual(names("friends"), ["juicy"], "you follow each other");
  assert.deepEqual(names("team"), ["Hyderr"]);
  assert.deepEqual(names("rivals"), ["Rival"]);
  assert.deepEqual(names("known"), ["Stranger"], "he follows the user and met him");
  const juicy = v.people.friends[0];
  assert.equal(juicy.org, "KC");
  assert.equal(juicy.mutual, true);
  assert.equal(juicy.status, "Ranked 2v2 · Champion II");
  assert.ok(!JSON.stringify(v.people).includes('"name":"ikwy"'), "never the user himself");
  kernel.stop();
});

test("social: a conversation: he answers by what he thinks of the user; it counts a little; enough is enough", async () => {
  const state = career();
  const { kernel, inv } = boot(state);
  kernel.career.relate(3, 1, 30, "test: likes the user");
  let th = await inv("thread", { pid: 3 });
  assert.equal(th.ok, true);
  assert.equal(th.person.name, "juicy");
  assert.equal(th.presets[0].key, "duo", "playing together comes first");
  assert.ok(th.presets.some((p) => p.key === "congrats"), "his team won yesterday");
  assert.ok(th.presets.find((p) => p.key === "congrats").text.includes("G2"), "against whom");
  assert.ok(th.presets.some((p) => p.key === "thanks"), "he follows the user");
  assert.ok(th.presets.every((p) => p.label && p.hint && p.text), "every message explains itself");
  const before = kernel.career.score(3, 1);
  const r = await inv("send", { pid: 3, key: "congrats" });
  assert.equal(r.ok, true);
  assert.equal(r.mood, "warm");
  const msgs = r.thread.messages;
  assert.equal(msgs[msgs.length - 2].by, "me");
  assert.equal(msgs[msgs.length - 1].by, "them");
  assert.ok(T.ANSWER.congrats.warm.de.includes(msgs[msgs.length - 1].text), "a warm answer, in German");
  assert.ok(kernel.career.score(3, 1) > before, "it counts a little");
  assert.ok(!r.thread.presets.some((p) => p.key === "congrats"), "not twice");
  // a message he cannot take: refused
  assert.equal((await inv("send", { pid: 3, key: "trash" })).ok, false);
  // three a day, then no more
  await inv("send", { pid: 3, key: "smalltalk" });
  th = await inv("send", { pid: 3, key: "thanks" });
  assert.equal(th.thread.limit, true);
  assert.deepEqual(th.thread.presets, []);
  assert.equal((await inv("send", { pid: 3, key: "gg" })).error, "spam");
  kernel.stop();
});

test("social: 2s, scrims and 1v1s go through ranked and rivals, the answers come in the conversation", async () => {
  const state = career();
  const { kernel, rk, rv, inv } = boot(state);
  // he is too tired: the no comes with his reason
  let r = await inv("send", { pid: 3, key: "duo" });
  assert.deepEqual(rk.asked[0], { pid: 3, mode: 2 });
  assert.equal(r.no, "tired");
  assert.ok(T.ANSWER.duo.tired.de.includes(r.thread.messages[r.thread.messages.length - 1].text));
  // a team-mate says yes: the party is there
  r = await inv("send", { pid: 2, key: "duo" });
  assert.equal(r.party, true);
  assert.deepEqual(rk.party, [2]);
  assert.match(r.thread.messages[r.thread.messages.length - 1].text, /Hyderr ist in deiner Party \(2v2\)/);
  // a scrim with juicy's team
  r = await inv("send", { pid: 3, key: "scrim" });
  assert.equal(r.scrim, true);
  assert.match(r.thread.messages[r.thread.messages.length - 1].text, /Scrim abgemacht: Do 12\.02\., 3v3 Bo3/);
  // a 1v1: he answers the next day (rivals decides), here the answer arrives once it is scheduled
  r = await inv("send", { pid: 4, key: "challenge" });
  assert.equal(r.challenge, true);
  assert.equal(rv.open.length, 1);
  rv.open[0].status = "scheduled";
  rv.open[0].when = "2026-02-11";
  state.currentDate = "2026-02-11";
  kernel.events.emit("game:day-advanced", { state });
  const th = await inv("thread", { pid: 4 });
  assert.match(th.messages[th.messages.length - 1].text, /heute/, "his yes, with the day");
  kernel.stop();
});

test("social: Quick Chat invitation arrives once at full time and accepts from Chats", async () => {
  const state = career();
  const { kernel, rk, inv } = boot(state);
  try {
    rk.invites.push({ pid: 3, mode: 2, why: "quick", until: "2026-02-12", at: state.currentDate });
    kernel.events.emit("ranked:game", {});
    kernel.events.emit("ranked:game", {});
    assert.equal((await inv("view")).threads.find(x => x.pid === 3).unread, 1);
    assert.equal((await inv("answer", { kind: "party", pid: 3, yes: true })).yes, true);
    assert.deepEqual(rk.party, [3]);
  } finally {
    kernel.stop();
  }
});

test("social: invites and offers come as messages with the answer in them; the open list; answered there too", async () => {
  const state = career();
  const { kernel, rk, rv, inv, pushed } = boot(state);
  rk.invites.push({ pid: 3, mode: 2, why: "friend", until: "2026-02-12", at: "2026-02-10" });
  rk.scrimOffers.push({ id: 7, from: 3, name: "juicy", club: "Karmine Corp", clubTag: "KC", mode: 3, bestOf: 5, date: "2026-02-13", until: "2026-02-12" });
  rv.open.push({ id: 9, from: 4, to: 1, format: "1v1", status: "pending", text: "1v1 me" });
  state.currentDate = "2026-02-10";
  kernel.events.emit("game:day-advanced", { state });
  const v = await inv("view");
  assert.deepEqual(v.open.map((x) => x.kind), ["party", "scrim", "challenge"]);
  const t3 = v.threads.find((x) => x.pid === 3);
  assert.equal(t3.unread, 2, "his invite and his scrim offer");
  assert.equal(t3.open, true);
  let th = await inv("thread", { pid: 3 });
  const acts = th.messages.filter((m) => m.act);
  assert.deepEqual(acts.map((m) => [m.act.kind, m.act.state]), [["party", "open"], ["scrim", "open"]]);
  assert.match(acts[1].text, /Bo5/);
  assert.equal(pushed.filter((m) => m.name === "social:dm").length, 0, "ranked has its own card for invites");
  // yes in the message
  let r = await inv("answer", { kind: "party", pid: 3, yes: true });
  assert.equal(r.yes, true);
  assert.deepEqual(rk.party, [3]);
  r = await inv("answer", { kind: "scrim", id: 7, yes: false });
  assert.equal(r.yes, false);
  th = await inv("thread", { pid: 3 });
  assert.deepEqual(th.messages.filter((m) => m.act).map((m) => m.act.state), ["yes", "no"], "answered, shown as answered");
  // the challenge in the list
  r = await inv("answer", { kind: "challenge", id: 9, yes: true });
  assert.equal(r.ok, true);
  assert.equal(r.when, "morgen");
  const v2 = await inv("view");
  assert.deepEqual(v2.open.map((x) => x.kind), ["showmatch"], "now a showmatch on the calendar");
  // the same invite is never a second message
  kernel.events.emit("game:career-loaded", { state, type: "player" });
  assert.equal((await inv("thread", { pid: 3 })).messages.filter((m) => m.act).length, 2);
  kernel.stop();
});

test("social: players write on their own: a rival's jab after a loss, a welcome at a new team; read; a card for the window", async () => {
  const state = career();
  const { kernel, inv, pushed } = boot(state);
  kernel.career.relate(4, 1, -60, "test: hates the user");
  // find a day on which the loud rival writes (his chance is fixed per day)
  let wrote = null;
  for (let day = 10; day <= 28 && !wrote; day++) {
    state.currentDate = `2026-02-${day}`;
    state.fixtures.push({ id: 100 + day, homeId: 10, awayId: 30, date: `2026-02-${day - 1}`, played: true, homeWins: 0, awayWins: 3 });
    kernel.events.emit("game:day-advanced", { state });
    wrote = pushed.find((m) => m.name === "social:dm" && m.data.pid === 4);
  }
  assert.ok(wrote, "a rival rubs it in sooner or later");
  assert.equal(wrote.data.kind, "jab");
  assert.ok(T.WRITE.jab.de.includes(wrote.data.text), "in German, his words");
  // a transfer: the new team-mates say welcome
  state.players.push({ id: 6, name: "NewMate", teamId: 20, rating: 80, followers: 50000 });
  state.players.find((p) => p.id === 1).teamId = 20;
  state.userTeamId = 20;
  state.currentDate = "2026-03-01";
  kernel.events.emit("game:day-advanced", { state });
  const welcome = pushed.filter((m) => m.name === "social:dm" && m.data.kind === "welcome");
  assert.ok(welcome.length >= 1 && welcome.length <= 2, "one or two of them");
  assert.match(welcome[0].data.text, /Karmine Corp|selben Team/);
  const v = await inv("view");
  const t = v.threads.find((x) => x.pid === welcome[0].data.pid);
  assert.equal(t.unread, 1);
  // the user reads it; the answer to a welcome is a thank-you
  await inv("read", { pid: t.pid });
  const th = await inv("thread", { pid: t.pid });
  assert.equal(th.person.unread, 0);
  assert.equal(th.presets[0].key, "re.thanks");
  // the window's small view: unread, open answers
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state, snapshot: {}, core });
  assert.equal(core.plugins.social.on, true);
  assert.equal(typeof core.plugins.social.unread, "number");
  kernel.stop();
});

test("social: off in the settings: no panel data; no messages from players when they are off", async () => {
  const state = career();
  const { kernel, pushed } = boot(state);
  kernel.settings.set("social", "dms", false);
  kernel.career.relate(4, 1, -60, "test");
  for (let day = 10; day <= 20; day++) {
    state.currentDate = `2026-02-${day}`;
    state.fixtures.push({ id: 200 + day, homeId: 10, awayId: 30, date: `2026-02-${day - 1}`, played: true, homeWins: 0, awayWins: 3 });
    kernel.events.emit("game:day-advanced", { state });
  }
  assert.equal(pushed.filter((m) => m.name === "social:dm").length, 0);
  kernel.settings.set("social", "enabled", false);
  const core = { plugins: {} };
  kernel.events.emit("game:snapshot", { state, snapshot: {}, core });
  assert.equal(core.plugins.social.on, false);
  await assert.rejects(() => kernel.invoke("social", "view"), /social:career/);
  kernel.stop();
});

test("social: the game's chat list gets everyone else: own staff, creators, conversations, then friends without one", () => {
  const C = require("../core/plugins/social/contacts");
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  assert.deepEqual(raw.renderer, ["contacts.js", "gamechat.js", "ui.js"], "contacts.js and gamechat.js load before ui.js in the game window");
  const list = C.chatContacts({
    staff: [
      { role: "coach", name: "Kim Coach", unread: 2, last: "Train tomorrow" },
      { role: "mental", name: "Mia Mind" },
      { role: "physio" }, // no name: left out
      { role: "social", name: "Sam Socials" },
    ],
    creators: [{ cid: 7, name: "Lethamyr", unread: 1, last: "Deal: offer" }],
    threads: [
      { pid: 11, name: "Zen", unread: 1, preview: { by: "them", text: "gg" }, day: "Today", open: true },
      { pid: 12, name: "Rival Rob", preview: { by: "me", text: "rematch?" } },
      { pid: 13, name: "Stranger" },
      { pid: 11, name: "Zen again" }, // twice: once
    ],
    people: {
      party: [{ id: 20, name: "Party Pal", status: "In your party" }],
      friends: [{ id: 11, name: "Zen" }, { id: 21, name: "Fiona", status: "Free agent" }],
      team: [{ id: 22, name: "Mate" }],
      rivals: [{ id: 12, name: "Rival Rob" }],
      known: [{ id: 13, name: "Stranger" }],
    },
  });
  assert.deepEqual(
    list.map((c) => [c.kind, c.key, c.role]),
    [
      ["staff", "staff/coach", "personal_coach"],
      ["staff", "staff/mental", "mental_coach"],
      ["staff", "staff/social", "social_media"],
      ["creator", "creator/7", "creator"],
      ["player", "p/11", "friend"],
      ["player", "p/12", "rival"],
      ["player", "p/13", "player"],
      ["player", "p/20", "friend"],
      ["player", "p/21", "friend"],
    ]
  );
  assert.equal(list[0].unread, 2);
  assert.equal(list[0].staff, "coach", "opens the player-staff chat by its role");
  assert.equal(list[4].last, "gg");
  assert.equal(list[5].mine, true, "the user's own last message says so");
  assert.equal(list[8].status, "Free agent");
  assert.ok(!list.some((c) => c.pid === 22), "team-mates without a conversation are in Friends, not in the chat list");
  assert.deepEqual(C.chatContacts({}), []);
  assert.deepEqual(C.chatContacts(/** @type {any} */ (undefined)), []);
});

test("social: every role the chat list uses has a label in career-ui", () => {
  const C = require("../core/plugins/social/contacts");
  const { ROLES } = require("../core/plugins/career-ui/chat.js");
  for (const r of [...Object.values(C.STAFF_ROLE), ...Object.values(C.GROUP_ROLE), "creator"]) assert.ok(ROLES[r] && ROLES[r].de && ROLES[r].en, r);
  const ui = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8");
  assert.match(ui, /#office-root \.cc-pane > \.pc-list/, "the rows go into the game's chat list");
  assert.match(ui, /data-role/, "the rows name their role for career-ui's label");
});

test("social: mark all as read: mail, every chat and the Y mentions; a mention leaves the waiting list but stays answerable", async () => {
  const state = career();
  state.inbox = [
    { id: 1, date: "2026-02-08", unread: true, title: "Salary" },
    { id: 2, date: "2026-02-09", unread: true, title: "Training" },
    { id: 3, date: "2026-02-01", unread: false, title: "Old" },
  ];
  state.careerChat = { agentUnread: 2, threads: { manager: { unread: 3, messages: [] } } };
  state.social.dms = [{ cid: 7, unread: true, msgs: [] }];
  state.social.followedBy = [{ key: "p3", seen: false }, { key: "p5" }];
  state.social.posts = [
    { id: 11, name: "crn", targetId: 1, mention: true, seen: false, text: "@ikwy passed me" },
    { id: 12, name: "fan", targetId: 1, tone: "callout", text: "@ikwy 1v1?" },
    { id: 13, name: "me", targetId: 1, mine: true, mention: true, text: "mine" },
    { id: 14, name: "other", targetId: 2, mention: true, text: "@Hyderr" },
    { id: 15, name: "done", targetId: 1, mention: true, answered: true, text: "answered" },
  ];
  const { kernel, inv, saves } = boot(state);
  const before = saves();

  const mail = await inv("readAll", { what: "mail" });
  assert.equal(mail.ok, true);
  assert.equal(mail.read.mail, 2);
  assert.ok(state.inbox.every((m) => !m.unread), "every mail read, none deleted");
  assert.equal(state.inbox.length, 3);
  assert.equal(state.careerChat.threads.manager.unread, 3, "only the inbox");

  const msg = await inv("readAll", { what: "messages" });
  assert.equal(msg.ok, true);
  assert.equal(state.careerChat.threads.manager.unread, 0, "the coach's chat");
  assert.equal(state.careerChat.agentUnread, 0, "the agent's chat");
  assert.equal(state.social.dms[0].unread, false, "the creators' DMs");
  assert.ok(msg.read.messages >= 6);

  const y = await inv("readAll", { what: "y" });
  assert.equal(y.ok, true);
  const post = (id) => state.social.posts.find((p) => p.id === id);
  assert.ok(post(11).seen && post(11).skipped, "a mention: read, no longer waiting");
  assert.ok(post(12).seen && post(12).skipped, "a callout too");
  assert.ok(!post(13).skipped && !post(14).skipped && !post(15).skipped, "own posts, others' mentions and answered ones stay as they are");
  assert.ok(!post(11).answered, "still answerable on Y");
  assert.ok(state.social.followedBy.every((f) => f.seen), "new followers seen");
  assert.ok(saves() > before, "saved");
  kernel.stop();
});

// ------------------------------------------------------------------ no repeats (testers: "messages repeat all the time")

const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
/** the messages of a conversation as the window gets them */
const msgsOf = async (inv, pid) => (await inv("thread", { pid })).messages;

test("no repeats: a line is not said twice in a conversation within the window; a player stays quiet rather than repeat", () => {
  const entry = T.WRITE.jab;
  const n = entry.en.length;
  const lines = {};
  const seen = new Set();
  // every fresh line once, whatever the seed
  for (let i = 0; i < n; i++) {
    const v = S.pickLine({ by: "them", entry, lines, today: "2026-02-10", seed: 7, must: false });
    assert.ok(v >= 0, "a fresh line left");
    assert.ok(!seen.has(v), "never the same line twice");
    seen.add(v);
    lines[S.lineId("them", entry, v)] = "2026-02-10";
  }
  assert.equal(S.pickLine({ by: "them", entry, lines, today: "2026-02-11", seed: 7, must: false }), -1, "all said: he writes nothing");
  // an answer the user asked for still comes: the line used longest ago
  lines[S.lineId("them", entry, 3)] = "2026-01-01";
  assert.equal(S.pickLine({ by: "them", entry, lines, today: "2026-02-11", seed: 7, must: true }), 3);
  // after the window a line is fresh again, and the memory forgets it
  assert.ok(S.pickLine({ by: "them", entry, lines, today: addDays("2026-02-10", S.LIMIT.lines), seed: 1, must: false }) >= 0);
  S.pruneLines(lines, addDays("2026-02-10", S.LIMIT.lines));
  assert.deepEqual(lines, {});
  // the same seed, the same pick (the button shows what is sent)
  assert.equal(S.pickLine({ by: "me", entry: T.SAY.gg.text, lines: {}, today: "2026-02-10", seed: 42 }), S.pickLine({ by: "me", entry: T.SAY.gg.text, lines: {}, today: "2026-02-10", seed: 42 }));
  // the same text under two keys is the same line ("Ok." as a cold answer to thanks and to a hello)
  assert.equal(S.lineId("them", T.ANSWER["re.thanks"].cold, 0), S.lineId("them", T.ANSWER["re.hello"].cold, 0));
  assert.notEqual(S.lineId("them", T.ANSWER.thanks.cold, 0), S.lineId("me", T.ANSWER.thanks.cold, 0), "his words are not the user's");
  // a conversation from before the memory: its messages fill it
  const old = S.linesFrom([{ by: "them", key: "jab", v: 2, date: "2026-02-01" }, { by: "note", key: "read" }, { by: "me", key: "gg", v: 1, date: "2026-02-02" }], S.entryOf);
  assert.equal(old[S.lineId("them", T.WRITE.jab, 2)], "2026-02-01");
  assert.equal(old[S.lineId("me", T.SAY.gg.text, 1)], "2026-02-02");
  assert.equal(Object.keys(old).length, 2);
});

test("no repeats: a player writes on his own at most once a day, the same kind only after the pause, a welcome once per team", () => {
  assert.equal(S.mayWrite({}, "won", "2026-02-10", 7), true);
  assert.equal(S.mayWrite({ day: "2026-02-10" }, "hello", "2026-02-10", 7), false, "one message of his own a day");
  assert.equal(S.mayWrite({ won: "2026-02-05", day: "2026-02-05" }, "won", "2026-02-10", 7), false, "the same kind: not within the pause");
  assert.equal(S.mayWrite({ won: "2026-02-03", day: "2026-02-03" }, "won", "2026-02-10", 7), true, "after the pause");
  assert.equal(S.mayWrite({ won: "2026-02-05" }, "lost", "2026-02-10", 7), true, "another kind is fine");
  assert.equal(S.mayWrite({ won: "2026-02-08" }, "won", "2026-02-10", 2), true, "the pause is the player's setting");
  assert.equal(S.mayWrite({ "welcome:20": "2026-02-01" }, "welcome:20", "2026-06-01", 7), false, "a welcome to the same team: not again");
  assert.equal(S.mayWrite({ "welcome:20": "2026-02-01" }, "welcome:30", "2026-02-10", 7), true, "a new team: a new welcome");
  // the order in which players are asked: each one once, the same for the same seed
  const order = S.seededOrder([1, 2, 3, 4, 5], () => 0.3);
  assert.deepEqual([...order].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(order, S.seededOrder([1, 2, 3, 4, 5], () => 0.3));
  // the setting is declared with a sane range
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, "plugin.json"), "utf8"));
  const pause = raw.settings.find((s) => s.key === "dmPause");
  assert.ok(pause && pause.type === "number" && pause.default === S.LIMIT.pause && pause.min >= 1 && pause.max > pause.min);
});

test("no repeats: more lines per kind, old variant numbers keep their text (saves store key + variant)", () => {
  for (const [k, x] of Object.entries(T.WRITE)) assert.ok(x.en.length >= 8, `WRITE.${k}: at least 8 lines`);
  for (const [k, moods] of Object.entries(T.ANSWER)) for (const [m, x] of Object.entries(moods)) assert.ok(x.en.length >= 4, `ANSWER.${k}.${m}: at least 4 lines`);
  for (const [k, s] of Object.entries(T.SAY)) assert.ok(s.text.en.length >= 4, `SAY.${k}: at least 4 lines`);
  // no list says the same thing twice
  const lists = [...Object.values(T.WRITE), ...Object.values(T.ANSWER).flatMap((m) => Object.values(m)), ...Object.values(T.SAY).map((s) => s.text)];
  for (const x of lists) for (const lang of ["de", "en"]) assert.equal(new Set(x[lang]).size, x[lang].length, `no double line in ${x.en[0]} (${lang})`);
  // the first lines stayed where they were
  assert.equal(T.WRITE.jab.en[0], "Played well... for you.");
  assert.equal(T.WRITE.invite.en[1], "Hey, {mode}? I've got time right now.");
  assert.equal(T.ANSWER.duo.gap.de[1], "Unsere Ränge liegen zu weit auseinander.");
});

test("no repeats: a rival after every loss: not the same player every day, never the same jab twice", async () => {
  const state = career();
  const { kernel, inv } = boot(state);
  kernel.career.relate(4, 1, -60, "test: hates the user");
  let day = "2026-02-10";
  for (let i = 0; i < 60; i++) {
    day = addDays(day, 1);
    state.currentDate = day;
    state.fixtures.push({ id: 1000 + i, homeId: 10, awayId: 30, date: addDays(day, -1), played: true, homeWins: 0, awayWins: 3 });
    kernel.events.emit("game:day-advanced", { state });
  }
  const jabs = (await msgsOf(inv, 4)).filter((m) => m.by === "them");
  assert.ok(jabs.length >= 2, "he does write now and then");
  assert.equal(new Set(jabs.map((m) => m.text)).size, jabs.length, "every jab a different one");
  for (let i = 1; i < jabs.length; i++) assert.ok(S.daysBetween(jabs[i - 1].date, jabs[i].date) >= S.LIMIT.pause, `a pause between ${jabs[i - 1].date} and ${jabs[i].date}`);
  kernel.stop();
});

test("no repeats: a team-mate on match day and congratulations come back only after the pause, in new words", async () => {
  const state = career();
  const { kernel, inv } = boot(state);
  kernel.settings.set("social", "dmPause", 5);
  kernel.career.relate(3, 1, 30, "test: a friend");
  let day = "2026-02-10";
  for (let i = 0; i < 50; i++) {
    day = addDays(day, 1);
    state.currentDate = day;
    // every day a match today and a won series yesterday
    state.fixtures.push({ id: 2000 + i, homeId: 10, awayId: 20, date: day, played: false });
    state.fixtures.push({ id: 3000 + i, homeId: 10, awayId: 30, date: addDays(day, -1), played: true, homeWins: 3, awayWins: 0 });
    kernel.events.emit("game:day-advanced", { state });
    state.fixtures.find((f) => f.id === 2000 + i).played = true;
  }
  for (const pid of [2, 3]) {
    const mine = (await msgsOf(inv, pid)).filter((m) => m.by === "them");
    assert.ok(mine.length >= 2, `player ${pid} writes`);
    assert.equal(new Set(mine.map((m) => m.text)).size, mine.length, `player ${pid}: never the same text`);
    for (let i = 1; i < mine.length; i++) assert.ok(S.daysBetween(mine[i - 1].date, mine[i].date) >= 5, `player ${pid}: the pause of the setting`);
  }
  kernel.stop();
});

test("no repeats: the same invite renewed day after day is one message; a new one after an answer, in other words", async () => {
  const state = career();
  const { kernel, rk, inv } = boot(state);
  let day = "2026-02-10";
  for (let i = 0; i < 6; i++) {
    day = addDays(day, 1);
    state.currentDate = day;
    // a mate of a good evening asks again, every day a new invite from ranked
    rk.invites = [{ pid: 3, mode: 2, why: "again", at: day, until: addDays(day, 2) }];
    kernel.events.emit("game:day-advanced", { state });
  }
  let invites = (await msgsOf(inv, 3)).filter((m) => m.act);
  assert.equal(invites.length, 1, "one waiting invite, not six");
  assert.equal(invites[0].act.state, "open");
  assert.equal(invites[0].date, day, "the latest one");
  assert.equal((await inv("view")).threads.find((t) => t.pid === 3).unread, 1);
  // answered: the next one is a new message, with a new line
  await inv("answer", { kind: "party", pid: 3, yes: false });
  day = addDays(day, 1);
  state.currentDate = day;
  rk.invites = [{ pid: 3, mode: 2, why: "again", at: day, until: addDays(day, 2) }];
  kernel.events.emit("game:day-advanced", { state });
  invites = (await msgsOf(inv, 3)).filter((m) => m.act);
  assert.deepEqual(invites.map((m) => m.act.state), ["no", "open"]);
  assert.notEqual(invites[0].text, invites[1].text, "in other words");
  kernel.stop();
});

test("no repeats: one message per event, also when the day comes twice, the hub restarts or a save is loaded again", async () => {
  const state = career();
  const first = boot(state);
  first.kernel.career.relate(4, 1, -60, "test");
  first.kernel.career.relate(3, 1, 30, "test");
  first.rk.invites.push({ pid: 3, mode: 2, why: "friend", at: "2026-02-10", until: "2026-02-12" });
  first.rk.scrimOffers.push({ id: 7, from: 3, name: "juicy", club: "Karmine Corp", clubTag: "KC", mode: 3, bestOf: 3, date: "2026-02-13", until: "2026-02-12" });
  // find a day on which someone writes after the loss
  let day = "2026-02-10";
  const count = (s) => Object.values(s.rlcCore.plugins.social.data.threads).reduce((n, th) => n + th.m.length, 0);
  for (let i = 0; i < 20 && count(state) < 4; i++) {
    day = addDays(day, 1);
    state.currentDate = day;
    state.fixtures.push({ id: 4000 + i, homeId: 10, awayId: 30, date: addDays(day, -1), played: true, homeWins: 0, awayWins: 3 });
    first.kernel.events.emit("game:day-advanced", { state });
  }
  const before = count(state);
  assert.ok(before >= 3, "an invite, a scrim offer and a message after a loss");
  const saved = JSON.parse(JSON.stringify(state));
  // the same day once more, and the career loaded again: nothing new
  first.kernel.events.emit("game:day-advanced", { state });
  first.kernel.events.emit("game:career-loaded", { state, type: "player" });
  assert.equal(count(state), before, "the same day twice: no second message");
  first.kernel.stop();
  // the hub restarts with the save (ranked still has the same invite and offer open)
  const again = boot(saved);
  again.rk.invites.push({ pid: 3, mode: 2, why: "friend", at: "2026-02-10", until: "2026-02-12" });
  again.rk.scrimOffers.push({ id: 7, from: 3, name: "juicy", club: "Karmine Corp", clubTag: "KC", mode: 3, bestOf: 3, date: "2026-02-13", until: "2026-02-12" });
  again.kernel.events.emit("game:career-loaded", { state: saved, type: "player" });
  again.kernel.events.emit("game:day-advanced", { state: saved });
  assert.equal(count(saved), before, "after a restart: the same messages, none twice");
  again.kernel.stop();
  // an older save loaded and the day played again: the same messages as the first time, not more
  const older = JSON.parse(JSON.stringify(saved));
  const box = older.rlcCore.plugins.social.data;
  const lastDay = older.currentDate;
  for (const th of Object.values(box.threads)) th.m = th.m.filter((m) => m.date !== lastDay);
  const run = boot(older);
  run.kernel.career.relate(4, 1, -60, "test");
  run.kernel.career.relate(3, 1, 30, "test");
  run.rk.invites.push({ pid: 3, mode: 2, why: "friend", at: "2026-02-10", until: "2026-02-12" });
  run.kernel.events.emit("game:day-advanced", { state: older });
  const texts = (s) => Object.values(s.rlcCore.plugins.social.data.threads).flatMap((th) => th.m.map((m) => `${m.by}:${m.key}:${m.date}`));
  for (const k of new Set(texts(older))) assert.ok(texts(older).filter((x) => x === k).length <= texts(saved).filter((x) => x === k).length, `${k}: not more often than the first time`);
  run.kernel.stop();
});

test("no repeats: a conversation from an older save keeps its memory: old lines and old messages count", async () => {
  const state = career();
  // an old save: a rival's conversation with all but one of the jabs, no memory fields yet
  const n = T.WRITE.jab.en.length;
  const m = [];
  for (let v = 0; v < n - 1; v++) m.push({ id: v + 1, by: "them", key: "jab", v, date: "2026-02-0" + ((v % 9) + 1) });
  state.rlcCore = { v: 1, settings: {}, plugins: { social: { v: 1, data: { threads: { 4: { m, unread: 0, last: "2026-02-09:00000009", used: {}, sent: { date: null, n: 0 } } }, seq: n, day: { date: null, inbound: 0 }, done: {}, team: 10, chals: {} } } } };
  const { kernel, inv } = boot(state);
  kernel.career.relate(4, 1, -60, "test");
  let day = "2026-02-10";
  for (let i = 0; i < 40; i++) {
    day = addDays(day, 1);
    state.currentDate = day;
    state.fixtures.push({ id: 5000 + i, homeId: 10, awayId: 30, date: addDays(day, -1), played: true, homeWins: 0, awayWins: 3 });
    kernel.events.emit("game:day-advanced", { state });
  }
  const jabs = (await msgsOf(inv, 4)).filter((x) => x.by === "them");
  assert.ok(jabs.length <= n, "at most the one line he had not said yet");
  assert.equal(new Set(jabs.map((x) => x.text)).size, jabs.length, "no jab twice");
  const th = state.rlcCore.plugins.social.data.threads[4];
  assert.ok(th.lines && th.got && th.got.jab, "the memory is there now");
  kernel.stop();
});

test("no repeats: what the user sends is the text on the button; his answers to the same message change", async () => {
  const state = career();
  const { kernel, inv } = boot(state);
  kernel.career.relate(3, 1, 40, "test: likes the user");
  const answers = [];
  let day = "2026-02-10";
  for (let i = 0; i < T.ANSWER.smalltalk.warm.en.length; i++) {
    state.currentDate = day;
    const th = await inv("thread", { pid: 3 });
    const btn = th.presets.find((p) => p.key === "smalltalk");
    assert.ok(btn, "small talk once a day");
    const r = await inv("send", { pid: 3, key: "smalltalk" });
    const msgs = r.thread.messages;
    assert.equal(msgs[msgs.length - 2].text, btn.text, "sent what the button showed");
    answers.push(msgs[msgs.length - 1].text);
    day = addDays(day, 1);
  }
  assert.equal(new Set(answers).size, answers.length, "a different answer every time");
  const mine = (await msgsOf(inv, 3)).filter((m) => m.by === "me").map((m) => m.text);
  assert.equal(new Set(mine).size, Math.min(mine.length, T.SAY.smalltalk.text.en.length), "the user's own lines change too");
  kernel.stop();
});

test("no repeats: a welcome once per team, also when the team flickers; a 1v1 is not declined when rivals cannot answer", async () => {
  const state = career();
  const { kernel, rv, inv } = boot(state);
  const u = state.players.find((p) => p.id === 1);
  const welcomes = async () => (await msgsOf(inv, 3)).filter((m) => m.by === "them" && T.WRITE.welcome.de.some((x) => m.text === x.replace("{club}", "Karmine Corp")));
  // to KC: juicy says welcome
  u.teamId = 20;
  state.currentDate = "2026-02-11";
  kernel.events.emit("game:day-advanced", { state });
  assert.equal((await welcomes()).length, 1);
  // a day without a team, then back at KC: no second welcome
  u.teamId = -1;
  state.currentDate = "2026-02-12";
  kernel.events.emit("game:day-advanced", { state });
  u.teamId = 20;
  state.currentDate = "2026-02-13";
  kernel.events.emit("game:day-advanced", { state });
  assert.equal((await welcomes()).length, 1, "the same team: welcomed already");
  // a 1v1 sent; rivals fails for a day: no false "declined"
  u.teamId = 10;
  await inv("send", { pid: 4, key: "challenge" });
  const open = rv.open;
  rv.open = null; // the service throws (null.some / iterating null)
  kernel.services.get("rivals").open = () => {
    throw new Error("down");
  };
  state.currentDate = "2026-02-14";
  kernel.events.emit("game:day-advanced", { state });
  const th = await msgsOf(inv, 4);
  assert.ok(!th.some((m) => T.ANSWER.challenge.declined.de.includes(m.text)), "not declined while rivals is down");
  rv.open = open;
  kernel.stop();
});

test("no repeats: the Messages tab is one list, newest first, unread marked", () => {
  const C = require("../core/plugins/social/contacts");
  const list = C.messageList({
    today: "2026-02-10",
    staff: [
      { key: "manager", name: "Coach", unread: 0, date: "2026-02-08" },
      { key: "agent", name: "Agent", unread: 2 }, // no day, unread: new
      { key: "own-mental", name: "Mia", unread: 0 }, // no day, read: at the end
      { key: "creator-7", name: "Creator", unread: 0, date: "2026-02-10" },
    ],
    threads: [
      { pid: 3, name: "juicy", unread: 1, last: "2026-02-10:00000012" },
      { pid: 4, name: "Rival", unread: 0, last: "2026-02-09:00000010" },
      { pid: 5, name: "Old", unread: 0, last: "2026-01-02:00000001" },
    ],
  });
  assert.deepEqual(
    list.map((x) => x.row.key || x.row.pid),
    ["agent", 3, "creator-7", 4, "manager", 5, "own-mental"]
  );
  assert.equal(list.find((x) => x.row.pid === 3).unread, 1, "unread stays marked");
  assert.deepEqual(C.messageList({}), []);
  const ui = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8");
  assert.match(ui, /C\.messageBlocks\(/, "the tab draws the one list (messageBlocks: messageList, then the hint)");
});

test("Messages tab: every row first, the hint after all of them and only without a player conversation; the name keeps its room", () => {
  const C = require("../core/plugins/social/contacts");
  const coach = { key: "manager", name: "Coach", unread: 0, date: "2026-02-08" };
  const hire = { key: "own-hire", name: "Your own staff", role: "Coach, mental coach, physio, analyst, social media manager" };
  const order = (blocks) => blocks.map((b) => (b.row ? b.row.key || b.row.pid : b.kind));
  // what testers saw: only the coach, nobody hired, no player conversation yet
  assert.deepEqual(order(C.messageBlocks({ today: "2026-02-10", staff: [coach], threads: [], extra: hire })), ["manager", "own-hire", "hint"], "the hint after every row, never between them");
  // a player conversation: no hint any more, the rows newest first, the extra row last
  const juicy = { pid: 3, name: "juicy", unread: 1, last: "2026-02-10:00000004" };
  assert.deepEqual(order(C.messageBlocks({ today: "2026-02-10", staff: [coach], threads: [juicy], extra: hire })), [3, "manager", "own-hire"]);
  // still loading the player conversations: "loading" after the rows, no hint yet
  assert.deepEqual(order(C.messageBlocks({ today: "2026-02-10", staff: [coach], threads: [], loading: true })), ["manager", "loading"]);
  // nothing at all: just the hint
  assert.deepEqual(order(C.messageBlocks({})), ["hint"]);
  assert.equal(C.messageBlocks({ threads: [juicy] }).filter((b) => b.kind === "hint").length, 0);
  // the window draws it that way: the hint and "loading" only after the list of rows
  const ui = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8");
  const draw = ui.slice(ui.indexOf("function drawMessages"), ui.indexOf("function drawPick"));
  assert.match(draw, /C\.messageBlocks\(/);
  assert.ok(draw.indexOf('class: "sx-list"') < draw.indexOf('class: "sx-hint"'), "the hint is drawn after the list");
  assert.ok(!/staffRow\(hire\)/.test(draw), "the extra row is part of the one list, not a list of its own after the hint");
  // the name: the role of a staff row goes under it; side text shrinks before the name does
  assert.ok(!/h\("b", null, r\.name\), h\("small"/.test(draw), "no long side text next to a staff row's name");
  assert.match(ui, /\.sx-name b \{ flex: 0 0 auto; max-width: 100%;/, "the name does not shrink for the side text");
  assert.match(ui, /\.sx-name small \{ flex: 0 1 auto; min-width: 0;[^}]*text-overflow: ellipsis/, "the side text is the one cut");
});

// ------------------------------------------------------------------ every chat in the panel: coach, agent, creators

test("all chats: the game's messages read as they are, either shape of the coach and agent chat", () => {
  const G = require("../core/plugins/social/gamechat");
  assert.equal(G.sideOf({ from: "me", text: "x" }), "me");
  assert.equal(G.sideOf({ from: "manager", text: "x" }), "them");
  assert.equal(G.sideOf({ from: "note", text: "x" }), "note");
  assert.equal(G.sideOf({ mine: true, body: "x" }), "me");
  assert.deepEqual(G.normalize([{ from: "me", text: "Hi", date: "2026-02-09" }, { from: "agent", text: " Hello ", name: "Ali" }, { from: "them", text: "" }, "plain", null]), [
    { by: "me", text: "Hi", date: "2026-02-09", name: null },
    { by: "them", text: "Hello", date: null, name: "Ali" },
    { by: "them", text: "plain", date: null, name: null },
  ]);
  // the save: careerChat.threads
  const save = { threads: { manager: { messages: [{ from: "manager", text: "Train!" }], unread: 2, pending: { id: "playtime" } }, agent: { messages: [], unread: 0 } } };
  const coach = G.careerThread(save, "manager");
  assert.equal(coach.unread, 2);
  assert.equal(coach.messages.length, 1);
  assert.ok(coach.pending);
  // the window's snapshot: careerChat.manager, careerChat.agent with agentMessages and agentUnread beside it
  const snap = { manager: { name: "Coach Carl", messages: [{ from: "me", text: "Can I play?" }], unread: 1 }, agent: { name: "Ali Agent" }, agentMessages: [{ from: "agent", text: "New offer" }], agentUnread: 3 };
  assert.equal(G.careerThread(snap, "manager").name, "Coach Carl");
  const agent = G.careerThread(snap, "agent");
  assert.equal(agent.name, "Ali Agent");
  assert.equal(agent.unread, 3);
  assert.equal(agent.messages[0].text, "New offer");
  assert.equal(agent.holder, snap, "its unread counter sits beside it");
  assert.equal(G.careerThread({}, "agent"), null);
  assert.equal(G.careerThread(null, "manager"), null);
  // marked read: only the counters, the messages stay
  assert.equal(G.markRead(snap, /^agentUnread$/), 3);
  assert.equal(snap.agentUnread, 0);
  assert.equal(snap.manager.unread, 1, "the coach's counter is another chat");
  assert.equal(snap.agentMessages.length, 1);
});

test("all chats: a new message in the shape of the game's own messages, or none", () => {
  const G = require("../core/plugins/social/gamechat");
  const dm = [{ from: "creator", text: "Want to collab?", date: "2026-02-08", name: "Lethamyr" }];
  assert.deepEqual(G.mirror(dm, "me", "Sounds interesting.", "2026-02-10"), { from: "me", text: "Sounds interesting.", date: "2026-02-10" });
  assert.deepEqual(G.mirror(dm, "them", "Cool!", "2026-02-10", "Lethamyr"), { from: "creator", text: "Cool!", date: "2026-02-10", name: "Lethamyr" });
  // the game's word for the user, learned from its own messages
  assert.deepEqual(G.mirror([{ who: "creator", body: "hey" }, { who: "player", body: "yo" }], "me", "x", "2026-02-10"), { who: "player", body: "x" });
  // a flag instead of a word
  assert.deepEqual(G.mirror([{ mine: false, text: "hey", day: "2026-02-01" }], "me", "x", "2026-02-10"), { mine: true, text: "x", day: "2026-02-10" });
  // nothing to learn from: nothing is written
  assert.equal(G.mirror([], "me", "x", "2026-02-10"), null);
  assert.equal(G.mirror(undefined, "me", "x", "2026-02-10"), null);
  assert.equal(G.mirror([{ from: "me", text: "only mine" }], "them", "x", "2026-02-10"), null, "the other side's word is unknown");
});

test("all chats: the coach's and the agent's answers are the game's own buttons, with what its click handling reads", () => {
  const G = require("../core/plugins/social/gamechat");
  const html =
    '<div class="pc-pane"><div class="pc-msgs"><div class="pc-msg">Hi</div></div>' +
    '<button class="pc-close" data-action="office-close">x</button>' +
    '<div class="pc-opts">' +
    '<button type="button" class="pc-opt" data-action="cc-say" data-msg="playtime" data-focus-key="cc/1"><span class="pc-opt-label">More playing time</span><span class="pc-opt-detail">Ask for &quot;more&quot; minutes</span></button>' +
    '<button type="button" class="pc-opt" data-action="cc-say" data-msg="payrise" disabled><span class="pc-opt-label">Pay rise</span><span class="pc-opt-detail">Not yet</span></button>' +
    '<button type="button" class="pc-opt sv-opt" data-sv="start" data-cat="team"><span class="pc-opt-label">Suggest a player to start</span></button>' +
    '<div class="cc-ask"><button class="btn" data-action="cc-answer" data-ask="playtime" data-v=\'yes\'>Yes, coach</button></div>' +
    "</div></div>";
  const o = G.optionsFromHtml(html);
  assert.deepEqual(
    o.map((x) => [x.label, x.disabled]),
    [
      ["More playing time", false],
      ["Pay rise", true],
      ["Suggest a player to start", false],
      ["Yes, coach", false],
    ],
    "the answers, not the window's own buttons"
  );
  assert.equal(o[0].hint, 'Ask for "more" minutes');
  assert.deepEqual(o[0].attrs, { class: "pc-opt", "data-action": "cc-say", "data-msg": "playtime" });
  assert.equal(o[2].attrs["data-sv"], "start", "other plugins' answers in the game's chat come along");
  assert.deepEqual(o[3].attrs, { class: "btn", "data-action": "cc-answer", "data-ask": "playtime", "data-v": "yes" });
  assert.deepEqual(G.optionsFromHtml(""), []);
  assert.deepEqual(G.optionsFromHtml(/** @type {any} */ (null)), []);
});

test("all chats: coach and agent open in the panel from the game's data, read there", async () => {
  const state = career();
  state.careerChat = {
    threads: {
      manager: { messages: [{ from: "manager", text: "Training at ten.", date: "2026-02-09", name: "Carl" }, { from: "me", text: "On my way.", date: "2026-02-10" }, { from: "note", text: "Trust +2" }], unread: 1, pending: null },
      agent: { messages: [{ from: "agent", text: "Club X is interested.", date: "2026-02-10" }], unread: 2 },
    },
  };
  const { kernel, inv } = boot(state);
  const coach = await inv("gameChat", { kind: "coach" });
  assert.equal(coach.ok, true);
  assert.deepEqual(coach.messages.map((m) => [m.by, m.text]), [["them", "Training at ten."], ["me", "On my way."], ["note", "Trust +2"]]);
  assert.equal(coach.messages[1].day, "heute");
  assert.equal(coach.unread, 1);
  assert.deepEqual(coach.presets, [], "coach and agent answer with the game's own buttons (the window)");
  const agent = await inv("gameChat", { kind: "agent" });
  assert.equal(agent.unread, 2);
  const r = await inv("gameRead", { kind: "agent" });
  assert.equal(r.ok, true);
  assert.equal(state.careerChat.threads.agent.unread, 0, "read in the game's own data");
  assert.equal(state.careerChat.threads.manager.unread, 1, "only that chat");
  assert.equal(state.careerChat.threads.agent.messages.length, 1, "nothing else changes");
  assert.equal((await inv("gameChat", { kind: "coach" })).messages.length, 3);
  // the game's data is the only copy: the panel holds no message of these chats
  assert.ok(!JSON.stringify(state.rlcCore || {}).includes("Training at ten."));
  // an older save: the agent's counter beside the chat
  state.careerChat = { agent: { name: "Ali" }, agentMessages: [{ from: "agent", text: "Hi" }], agentUnread: 4 };
  assert.equal((await inv("gameChat", { kind: "agent" })).person.name, "Ali");
  await inv("gameRead", { kind: "agent" });
  assert.equal(state.careerChat.agentUnread, 0);
  assert.equal((await inv("gameChat", { kind: "coach" })).ok, false, "no coach chat in this save");
  kernel.stop();
});

test("all chats: a creator's DM in the panel: read it, answer with fitting words written into the game's DM", async () => {
  const state = career();
  state.social.creators = [{ id: 7, name: "Lethamyr" }];
  state.social.dms = [{ cid: 7, stage: "offer", unread: true, msgs: [{ from: "creator", text: "Want to do a video together?", date: "2026-02-09" }] }];
  const { kernel, inv, saves } = boot(state);
  let c = await inv("gameChat", { kind: "creator", id: 7 });
  assert.equal(c.ok, true);
  assert.equal(c.person.name, "Lethamyr");
  assert.equal(c.deal, true);
  assert.equal(c.unread, 1);
  assert.deepEqual(c.messages.map((m) => [m.by, m.text]), [["them", "Want to do a video together?"]]);
  assert.deepEqual(c.presets.map((p) => p.key), ["c.thanks", "c.details", "c.content", "c.later"], "fitting: he wrote, a deal is open");
  assert.ok(c.presets.every((p) => p.label && p.hint && p.text));
  await inv("gameRead", { kind: "creator", id: 7 });
  assert.equal(state.social.dms[0].unread, false, "read in the game's DM");

  const pick = c.presets.find((p) => p.key === "c.details");
  const before = saves();
  const r = await inv("creatorSay", { cid: 7, key: "c.details" });
  assert.equal(r.ok, true);
  assert.ok(saves() > before, "saved");
  const msgs = state.social.dms[0].msgs;
  assert.deepEqual(msgs[1], { from: "me", text: pick.text, date: "2026-02-10" }, "the text on the button, in the shape of the game's messages");
  assert.equal(msgs[2].from, "creator", "his answer, as the game writes his messages");
  assert.ok(T.CREATOR.answer["c.details"].de.includes(msgs[2].text), "in German, the game's language");
  assert.deepEqual(r.chat.messages.map((m) => m.by), ["them", "me", "them"], "the panel shows the game's DM");
  // the game's DM is the only copy: the plugin keeps the anti-repeat memory, not the messages
  const memo = JSON.stringify(state.rlcCore.plugins.social.data.creators);
  assert.ok(!memo.includes(pick.text) && !memo.includes(msgs[2].text), memo);
  // one message a day to a creator
  assert.equal(r.chat.limit, true);
  assert.deepEqual(r.chat.presets, []);
  assert.equal((await inv("creatorSay", { cid: 7, key: "c.content" })).error, "spam");
  assert.equal(state.social.dms[0].msgs.length, 3);
  // the next day: something else; the same kind only after the pause, then in new words
  state.currentDate = "2026-02-11";
  c = await inv("gameChat", { kind: "creator", id: 7 });
  assert.ok(!c.presets.some((p) => p.key === "c.details"), "not the same kind again so soon");
  state.currentDate = "2026-02-20";
  c = await inv("gameChat", { kind: "creator", id: 7 });
  const again = c.presets.find((p) => p.key === "c.details");
  assert.ok(again, "after the pause");
  assert.notEqual(again.text, pick.text, "a line not said in this DM yet");
  // a DM without a message to learn the game's shape from: nothing is written, the game's Y is one button away
  state.social.dms.push({ cid: 8, stage: "offer", msgs: [] });
  c = await inv("gameChat", { kind: "creator", id: 8 });
  assert.equal(c.ok, true);
  assert.equal(c.writable, false);
  assert.deepEqual(c.presets, []);
  assert.equal((await inv("creatorSay", { cid: 8, key: "c.content" })).ok, false);
  assert.deepEqual(state.social.dms[1].msgs, []);
  assert.equal((await inv("gameChat", { kind: "creator", id: 99 })).ok, false);
  kernel.stop();
});

test("all chats: the rules for creators: one a day, a pause per kind, fitting to the DM", () => {
  const base = { today: "2026-02-10" };
  assert.deepEqual(S.creatorPresets(base), ["c.content"], "no deal, he did not write last: a compliment");
  assert.deepEqual(S.creatorPresets({ ...base, lastThem: true }), ["c.thanks", "c.content"]);
  assert.deepEqual(S.creatorPresets({ ...base, deal: true }), ["c.details", "c.content", "c.later"]);
  assert.deepEqual(S.creatorPresets({ ...base, deal: true, sentToday: 1 }), [], "one a day");
  assert.ok(!S.creatorPresets({ ...base, used: { "c.content": "2026-02-05" } }).includes("c.content"));
  assert.ok(S.creatorPresets({ ...base, used: { "c.content": "2026-02-03" } }).includes("c.content"));
  for (const [k, x] of Object.entries(T.CREATOR.say)) {
    for (const part of ["label", "hint", "text"]) assert.ok(x[part].de && x[part].en, `${k}.${part}`);
    assert.equal(x.text.de.length, x.text.en.length);
    assert.ok(T.CREATOR.answer[k] && T.CREATOR.answer[k].de.length === T.CREATOR.answer[k].en.length, k);
  }
});

test("all chats: every conversation opens in the panel; Y mentions are answered there too", () => {
  const ui = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8");
  const rows = ui.slice(ui.indexOf("function staffRows"), ui.indexOf("const staffUnread"));
  assert.doesNotMatch(rows, /openOffice\(/, "coach and agent no longer leave for the office");
  assert.doesNotMatch(rows, /x-chat-open/, "creators no longer leave for the game's Y chat");
  assert.match(rows, /openGame\(kind, who, api\)/);
  assert.match(rows, /openGame\("creator", dm\.cid, api\)/);
  const draw = ui.slice(ui.indexOf("function drawMessages"), ui.indexOf("function drawPick"));
  assert.match(draw, /drawGameChat\(el, api, view\.messages\.game\)/);
  assert.match(draw, /C\.messageBlocks\(/, "still one list, newest first");
  const chat = ui.slice(ui.indexOf("function drawGameChat"), ui.indexOf("async function reloadGame"));
  assert.match(chat, /invoke\("gameChat"/);
  assert.match(chat, /invoke\("gameRead"/, "opened: read in the game's data");
  assert.match(chat, /careerAnswers\(g\.id\)/, "coach and agent: the game's own answers");
  assert.match(ui, /optionsFromHtml\(careerChatHtml\(who\)\)/);
  // the game's chat list (office): a creator opens in the panel as well
  assert.match(ui, /if \(c\.kind === "creator"\) return openGame\("creator", c\.cid, null\);/);
  // Y: answered right in the panel with Y's own answers
  const y = ui.slice(ui.indexOf("function drawY"), ui.indexOf("New followers"));
  assert.match(y, /"y-social:answer", \{ id: m\.id, where: m\.where, here: true \}/);
  const yui = fs.readFileSync(path.join(__dirname, "..", "core", "plugins", "y-social", "ui.js"), "utf8");
  assert.match(yui, /e\.here\) replyHere\(Number\(e\.id\)\)/);
  // no game code: the panel learns the game's answers from the game at run time
  const gc = fs.readFileSync(path.join(PLUGIN_DIR, "gamechat.js"), "utf8");
  assert.ok(!/ß/.test(gc + ui));
});

test("one conversation at a time: every way into a chat closes the one before", () => {
  const ui = fs.readFileSync(path.join(PLUGIN_DIR, "ui.js"), "utf8");
  // a chat left open would stay in front of the new one, and "back" would lead into it instead of the list
  assert.match(ui, /const show = \(open\) => \(view\.messages = \{ pid: null, pick: false, reveal: null, staff: null, game: null, talk: null, \.\.\.open \}\);/);
  assert.doesNotMatch(ui, /view\.messages\.(staff|game|talk) = (?!null)/, "opened only through show()");
  assert.doesNotMatch(ui, /view\.messages\.pid = (?!null)/, "opened only through show()");
});
