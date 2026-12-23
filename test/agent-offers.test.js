"use strict";
// Offers from clubs the agent names (core/plugins/agent-offers): the plugin in a kernel on a small engine that rolls
// for bids as the game does (a small chance a day, any club, a fee the own club often refuses).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const logic = require("../core/plugins/agent-offers/logic");

const DIR = path.join(__dirname, "..", "core", "plugins", "agent-offers");
const plain = (x) => JSON.parse(JSON.stringify(x));

function world(over = {}) {
  const teams = [{ id: 1, name: "Home", region: "eu", playerIds: [100, 101, 102], budget: 500000 }];
  for (let i = 2; i <= 6; i++) teams.push({ id: i, name: `Club ${i}`, region: "eu", playerIds: [i * 10, i * 10 + 1, i * 10 + 2], budget: 500000 });
  return {
    mode: "player", season: 1, currentDate: "2026-06-01", userTeamId: 1, userPlayerId: 100,
    players: [{ id: 100, name: "Me", teamId: 1, rating: 75, wage: 1000 }], teams, inbox: [],
    agent: { tier: "pike", search: null }, chat: [], careerMove: { offers: [], lastBidOn: null, nextId: 1 },
    windowOpen: true, roll: 0.5, ...over,
  };
}

const ENGINE = `
  var ROSTER_MAX = 5;
  function playerById(s, id) { return s.players.find(function (p) { return p.id === id; }) || null; }
  function playerValue(s, p) { return 100000; }
  function transferWindow(s) { return { open: s.windowOpen, kind: "off-season", closesOn: "2026-08-01" }; }
  function signedThisWindow(s, p) { return !!s.signed; }
  function agentOf(s) { return s.agent; }
  function agentSearching(s) { return !!(s.agent && s.agent.search); }
  function careerMoves(s) { return s.careerMove; }
  function careerFee(s, p, rand) { return 90000; }
  function careerClubAsk(s, p) { return 125000; }
  function careerAppeal(s, p) { return 0.5; }
  function careerSuitors(s, p, fee) { return s.teams.filter(function (t) { return t.id !== s.userTeamId && t.playerIds.length < ROSTER_MAX && t.budget >= fee; }); }
  function careerCallers(s, p, clubs) { return clubs; }
  function agentMarket(s) { var p = playerById(s, s.userPlayerId); return careerSuitors(s, p, careerFee(s, p, null)).map(function (t) { return { t: t, role: "starter" }; }); }
  function chatSay(s, who, from, text) { s.chat.push([from, text]); }
  function agentSays(s, text, unread) { s.chat.push(["them", text, unread]); }
  function agentMessage(s, msg, arg) {
    if (msg === "market") { agentSays(s, "Clubs that could take you", false); return { ok: true }; }
    if (msg === "find") { s.agent.search = { until: "2026-08-01" }; return { ok: true }; }
    return { ok: false, error: "Your agent does not know what you mean." };
  }
  function processCareerBids(s) {
    var m = careerMoves(s);
    if (!transferWindow(s).open || m.offers.some(function (o) { return o.status === "pending"; })) return;
    if (m.lastBidOn) return;
    var p = playerById(s, s.userPlayerId);
    if (s.roll >= Math.min(0.9, 0.04 * careerAppeal(s, p))) return;
    var fee = careerFee(s, p, null), clubs = careerCallers(s, p, careerSuitors(s, p, fee));
    if (!clubs.length) return;
    m.offers.push({ id: m.nextId++, clubId: clubs[0].id, fee: fee, status: "pending" });
    m.lastBidOn = s.currentDate;
  }
`;

function start(state, settings = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-ao-"));
  fs.cpSync(DIR, path.join(base, "p", "agent-offers"), { recursive: true });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({ coreVersion: "0.1.0", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger, pluginDirs: [{ path: path.join(base, "p"), source: "builtin" }] });
  const scope = (src, extra) => {
    const sandbox = vm.createContext(extra || {});
    vm.runInContext(src, sandbox);
    return (c, value) => ((sandbox.__v = value), vm.runInContext(c, sandbox));
  };
  const league = scope(ENGINE);
  const main = scope("function saveState() {}", { state });
  new GameAdapter({ kernel, scopes: { main, league }, engine: {}, logger: logger.child("game") }).attach();
  kernel.start();
  assert.equal(kernel.plugins.get("agent-offers").status, "active");
  for (const [k, v] of Object.entries(settings)) kernel.settings.set("agent-offers", k, v);
  return {
    kernel,
    say: (msg, arg) => league("agentMessage")(state, msg, arg),
    days(n) {
      for (let i = 0; i < n; i++) {
        state.currentDate = logic.addDays(state.currentDate, 1);
        league("processCareerBids")(state);
      }
      return state.careerMove.offers;
    },
    clubs() {
      const core = { plugins: {} };
      kernel.events.emit("game:snapshot", { state, core });
      return plain(core.plugins["agent-offers"].clubs);
    },
  };
}

test("agent offers: a club the agent named can be asked for, its offer comes within three days at a fee the own club takes", () => {
  const s = world();
  const g = start(s);
  assert.deepEqual(g.clubs(), [], "nobody named yet");
  assert.equal(g.say("rlc-offer", "4").ok, false, "only clubs he named");
  g.say("market");
  assert.deepEqual(g.clubs().map((c) => c.clubId), [2, 3, 4], "the three of his answer");
  assert.deepEqual(plain(g.say("rlc-offer", "4")), { ok: true });
  assert.deepEqual(s.chat.slice(-2).map((m) => m[0]), ["me", "them"]);
  assert.match(s.chat.at(-2)[1], /Club 4/);
  assert.deepEqual(g.clubs(), [], "one request at a time");
  const offers = g.days(3);
  assert.deepEqual(offers.map((o) => [o.clubId, o.status]), [[4, "pending"]]);
  assert.equal(offers[0].fee, Math.round((125000 * logic.FAIR) / 1000) * 1000, "near what the club asks, not the opening 90'000");
  assert.match(s.chat.at(-1)[1], /Club 4/);
  assert.equal(s.chat.at(-1)[2], true, "unread: he writes when it is there");
  // turned down: the others can still be asked for, the same club not again in this window
  offers[0].status = "declined";
  assert.deepEqual(g.clubs().map((c) => c.clubId), [2, 3]);
  g.kernel.stop();
});

test("agent offers: no team without an org is on offer, and none of it while the user has no club (Road to Pro)", () => {
  const s = world();
  s.teams[1].rlcFreeAgent = true;
  const g = start(s);
  g.say("market");
  assert.deepEqual(g.clubs().map((c) => c.clubId), [3, 4]);
  s.teams[0].rlcFreeAgent = true;
  assert.deepEqual(g.clubs(), []);
  g.say("find");
  assert.equal(g.days(10).length, 0);
  g.kernel.stop();
});

test("agent offers: no other bid gets in the way of the club asked for", () => {
  const s = world({ roll: 0 }); // the game would bid every day, from the first club
  const g = start(s);
  g.say("market");
  g.say("rlc-offer", "3");
  assert.deepEqual(g.days(3).map((o) => o.clubId), [3]);
  g.kernel.stop();
});

test("agent offers: 'find me a club' brings one offer in the window, two weeks between bids or not", () => {
  const s = world();
  s.careerMove.lastBidOn = "2026-05-30";
  const g = start(s);
  g.say("find");
  assert.equal(g.clubs().length, 5, "the clubs he counted can be asked for as well");
  const offers = g.days(8);
  assert.equal(offers.length, 1);
  offers[0].status = "declined";
  s.careerMove.lastBidOn = null;
  assert.equal(g.days(20).length, 1, "his word holds once a window; more come by chance as ever");
  g.kernel.stop();
  // the setting off: by chance alone
  const off = world();
  const g2 = start(off, { keepWord: false });
  g2.say("find");
  assert.equal(g2.days(20).length, 0);
  g2.kernel.stop();
});

test("agent offers: he says so when it falls through: no money, no place, the window shut", () => {
  const poor = world();
  poor.teams[1].budget = 95000;
  const g = start(poor);
  g.say("market");
  poor.teams[1].budget = 1000;
  g.say("rlc-offer", "2");
  assert.match(poor.chat.at(-1)[1], /afford/);
  assert.equal(g.days(5).length, 0);
  g.say("rlc-offer", "3");
  poor.teams[2].playerIds = [1, 2, 3, 4, 5];
  assert.equal(g.days(5).length, 0);
  assert.match(poor.chat.at(-1)[1], /no place/);
  g.say("rlc-offer", "4");
  poor.windowOpen = false;
  g.days(1);
  assert.match(poor.chat.at(-1)[1], /shut/);
  assert.deepEqual(g.clubs(), []);
  g.kernel.stop();
});

test("agent offers: the fee stays inside the buyer's budget; the fair fee and the plugin can be switched off", () => {
  assert.equal(logic.fairFee(90000, 125000, 120500), 120000);
  assert.equal(logic.fairFee(90000, 0, 500000), 90000);
  const s = world();
  const g = start(s, { fairFee: false });
  g.say("market");
  g.say("rlc-offer", "2");
  assert.equal(g.days(3)[0].fee, 90000, "the game's own fee");
  g.kernel.settings.set("agent-offers", "enabled", false);
  assert.deepEqual(g.clubs(), []);
  assert.equal(g.say("rlc-offer", "3").error, "Your agent does not know what you mean.", "the game's own answer");
  g.kernel.stop();
});

test("agent offers: the answers in the agent's chat, after the market question, none while he types", () => {
  let hook = null;
  let clubs = [{ clubId: 4, name: "A & <b>" }];
  const ctx = {
    id: "agent-offers",
    game: { snapshot: () => ({ rlcCore: { plugins: { "agent-offers": { clubs } } } }) },
    t: (x, v) => x.en.replace(/\{(\w+)\}/g, (_, k) => v[k]),
    hooks: { after: (id, fn) => (assert.equal(id, "hub:ccAgentHtml"), (hook = fn)) },
    log: { warn() {} },
  };
  require("../core/plugins/agent-offers/ui")(ctx);
  const html = '<div class="pc-opts"><button data-msg="find">a</button><button data-msg="market">b</button><button data-msg="renew">c</button></div>';
  const out = hook(html);
  assert.ok(out.indexOf('data-msg="market"') < out.indexOf('data-msg="rlc-offer"') && out.indexOf('data-msg="rlc-offer"') < out.indexOf('data-msg="renew"'));
  assert.match(out, /data-arg="4"/);
  assert.match(out, /Get me an offer from A &amp; &lt;b&gt;/);
  const { optionsFromHtml } = require("../core/plugins/social/gamechat");
  assert.equal(optionsFromHtml(out).find((o) => o.attrs["data-msg"] === "rlc-offer").attrs["data-arg"], "4", "the social panel shows it too");
  assert.equal(hook('<div class="pc-note">typing</div>'), '<div class="pc-note">typing</div>');
  clubs = [];
  assert.equal(hook(html), html);
});
