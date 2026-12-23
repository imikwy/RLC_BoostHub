"use strict";

// Editor, clubs: rename, logo, transfers, new clubs and closed ones in the running career. The game's own functions are
// stood in for here (they were tried with the game's real engine over whole seasons).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const C = require("../core/plugins/editor/clubs");

const PLUGINS = path.join(__dirname, "..", "core", "plugins");

/** a small world: `n` clubs in eu (3 players each), 9 in na, some free agents; the user (id 1) plays for club 0 */
function world(n = 10, mode = "player") {
  const state = { mode, currentDate: "2026-04-04", season: 1, userPlayerId: mode === "player" ? 1 : null, userTeamId: 0, regions: [{ id: "eu", name: "Europe" }, { id: "na", name: "North America" }], teams: [], players: [], fixtures: [], events: [], ranking: {}, splitRanking: { 1: {} }, offersIn: [], news: [] };
  let pid = 1;
  const player = (teamId, rating) => {
    const p = { id: pid, name: `P${pid}`, teamId, rating, ratingExact: rating, potential: rating, age: 20, wage: 1000, contractSeasons: 2, isUser: mode === "player" && pid === 1, home: "eu" };
    pid++;
    state.players.push(p);
    return p.id;
  };
  for (let i = 0; i < n + 9; i++) {
    const ids = [player(i, 70 + i), player(i, 70 + i), player(i, 70 + i)];
    state.teams.push({ id: i, name: `Club ${i}`, region: i < n ? "eu" : "na", abbrev: `C${i}`, logo: `c${i}.png`, colors: ["#111111", "#eeeeee"], playerIds: ids, lineup: ids.slice(), budget: 1000 * i, wageBudget: 5000, followers: 100 * i, manager: { name: "M" } });
    state.ranking[i] = state.splitRanking[1][i] = 100 - i;
  }
  for (let i = 0; i < 12; i++) player(-1, 66 + i);
  return state;
}
/** the game's functions, as they behave */
function parts(over = {}) {
  const calls = [];
  return Object.assign(
    {
      calls,
      max: 7,
      transfer(state, p, from, to, seasons, wage) {
        if (from) {
          from.playerIds = from.playerIds.filter((id) => id !== p.id);
          from.lineup = from.lineup.filter((id) => id !== p.id);
        }
        if (to) {
          to.playerIds.push(p.id);
          p.contractSeasons = seasons;
          p.wage = wage;
        }
        p.teamId = to ? to.id : -1;
        calls.push(["transfer", p.id, from && from.id, to && to.id]);
      },
      join(state, offerId) {
        const o = state.freeAgency.offers.find((x) => x.id === offerId);
        const u = state.players.find((p) => p.isUser);
        const [from, to] = [u.teamId, o.clubId].map((id) => state.teams.find((t) => t.id === id));
        from.playerIds = from.playerIds.filter((id) => id !== u.id);
        to.playerIds.push(u.id);
        u.teamId = state.userTeamId = to.id;
        state.freeAgency = null;
        return { ok: true };
      },
      lineup: (state, t) => t.playerIds.slice(0, 3),
      wageFor: (p) => p.rating * 10,
      manager: (state, t, name) => ({ id: 900 + t.id, name: name || "Made Up" }),
      make: (state, o) => ({ id: o.id, name: "x", teamId: o.teamId, age: o.age, rating: o.rating - 3, potential: 50, wage: 1, contractSeasons: 1 }),
      undraw(state, e) {
        calls.push(["undraw", e.id]);
        e.stage = "pending";
        e.field = [];
        state.fixtures = state.fixtures.filter((f) => f.eventId !== e.id);
      },
      redraw: () => calls.push(["redraw"]),
    },
    over
  );
}
const team = (s, id) => s.teams.find((t) => t.id === id);
const player = (s, id) => s.players.find((p) => p.id === id);
/** both sides of every squad agree */
function sound(s) {
  for (const t of s.teams) for (const id of t.playerIds) assert.equal(player(s, id).teamId, t.id, `${t.name} ${id}`);
  for (const p of s.players) if (p.teamId >= 0 && p.rlcCoop == null) assert.ok(team(s, p.teamId).playerIds.includes(p.id), p.name);
}

test("clubs: name, tag, colours and logo change in place, and go back to the original", () => {
  const s = world();
  const data = { originals: {}, closing: [] };
  const g = parts();
  team(s, 3).handle = "clubthree";
  let r = C.editClub(s, data, { id: 3, name: "  Baguette   United ", tag: "bgu", colors: ["#AABBCC", "#000000"] }, g);
  assert.equal(r.ok, true);
  assert.deepEqual([r.team.name, r.team.abbrev, r.team.colors, r.team.logo], ["Baguette United", "BGU", ["#aabbcc", "#000000"], "c3.png"]);
  assert.deepEqual([r.team.custom, r.team.origName, r.team.handle], [true, "Club 3", undefined], "marked like the game's world editor does it, the Y name follows");
  assert.equal(C.editClub(s, data, { id: 3, logo: "custom:abc" }, g).team.logo, "custom:abc");
  assert.equal(C.editClub(s, data, { id: 3, name: "club 4" }, g).error, "duplicate");
  assert.equal(C.editClub(s, data, { id: 3, tag: "C4" }, g).error, "tag-taken");
  assert.equal(C.editClub(s, data, { id: 3, tag: "?" }, g).error, "tag");
  assert.equal(C.editClub(s, data, { id: 3, name: " " }, g).error, "name");
  assert.equal(C.editClub(s, data, { id: 3, colors: ["red", "#000000"] }, g).error, "colors");
  assert.equal(C.editClub(s, data, { id: 99, name: "x" }, g).error, "team");
  assert.equal(team(s, 3).name, "Baguette United", "a refused change changes nothing");
  // a club with a drawn crest gets it in its new look
  const drawn = parts({ wearsCrest: () => true, crest: (t) => `custom:${t.name}` });
  assert.equal(C.editClub(s, data, { id: 3, name: "Croissant" }, drawn).team.logo, "custom:Croissant");
  r = C.resetClub(s, data, 3);
  assert.deepEqual([r.team.name, r.team.abbrev, r.team.logo, r.team.colors, r.team.handle, r.team.custom, r.team.origName], ["Club 3", "C3", "c3.png", ["#111111", "#eeeeee"], "clubthree", undefined, undefined]);
  assert.equal(C.resetClub(s, data, 3).ok, false, "nothing left to set back");
});

test("clubs: a transfer keeps both squads right, a club never stays under three players", () => {
  const s = world();
  const g = parts();
  s.offersIn = [{ id: 1, playerId: 7 }, { id: 2, playerId: 8 }];
  let r = C.transfer(s, { playerId: 7, to: 5 }, g);
  assert.equal(r.ok, true);
  assert.equal(player(s, 7).teamId, 5);
  assert.deepEqual([player(s, 7).wage, player(s, 7).contractSeasons], [1000, 2], "the contract stays");
  assert.equal(team(s, 2).playerIds.length, 3, "the old club signed a free agent");
  assert.equal(r.signed.length, 1);
  assert.deepEqual(s.offersIn.map((o) => o.id), [2], "offers for him are over");
  // released: he is not the one who is signed back
  r = C.transfer(s, { playerId: 10, to: -1 }, g);
  assert.equal(player(s, 10).teamId, -1);
  assert.ok(!r.signed.includes("P10"));
  // a swap: nobody needs a replacement
  r = C.transfer(s, { playerId: 13, to: 6, swap: 19 }, g);
  assert.deepEqual([player(s, 13).teamId, player(s, 19).teamId, r.signed], [6, 4, []]);
  assert.equal(C.transfer(s, { playerId: 13, to: 6 }, g).error, "same");
  assert.equal(C.transfer(s, { playerId: 13, to: 5, swap: 22 }, g).error, "swap", "the swapped player must be of that club");
  for (let i = 0; i < 3; i++) assert.equal(C.transfer(s, { playerId: 40 + i, to: 5 }, g).ok, true);
  assert.equal(C.transfer(s, { playerId: 50, to: 5 }, g).error, "full");
  assert.equal(C.transfer(s, { playerId: 50, to: 5, swap: 40 }, g).ok, true, "a swap fits into a full squad");
  // a co-op friend's player is not on the game's list: no place taken
  s.players.push({ id: 500, name: "Friend", teamId: 6, rating: 80, rlcCoop: "x" });
  assert.equal(C.squadOf(s, team(s, 6)).length, 3);
  sound(s);
});

test("clubs: your own player moves the game's way, a manager keeps his own squad", () => {
  const s = world();
  const g = parts();
  let r = C.transfer(s, { playerId: 1, to: 4 }, g);
  assert.deepEqual([r.ok, r.own, s.userTeamId, player(s, 1).teamId], [true, true, 4, 4]);
  assert.equal(team(s, 0).playerIds.length, 3, "the old club found a replacement");
  assert.equal(C.transfer(s, { playerId: 1, to: -1 }, g).error, "own-free");
  s.events = [{ id: 1, name: "Open 5", stage: "groups", opened: true, field: [] }];
  assert.equal(C.transfer(s, { playerId: 1, to: 12 }, g).error, "event", "another region: after the running event");
  assert.equal(C.transfer(s, { playerId: 1, to: 5 }, g).ok, true, "inside the region at any time");
  // the game says no: nothing is left behind
  s.events = [];
  r = C.transfer(s, { playerId: 1, to: 6 }, parts({ join: () => ({ ok: false }) }));
  assert.deepEqual([r.error, s.freeAgency, s.userTeamId], ["game", null, 5]);
  sound(s);

  const m = world(10, "manager");
  assert.equal(C.transfer(m, { playerId: 1, to: 4 }, parts()).error, "own-squad", "nobody signs players for a manager");
  assert.equal(C.transfer(m, { playerId: 1, to: 4, swap: 13 }, parts()).ok, true);
  team(m, 0).lineup = [2, 3, 13];
  assert.equal(C.transfer(m, { playerId: 16, to: 0 }, parts()).ok, true);
  assert.deepEqual(team(m, 0).lineup, [2, 3, 13], "his line-up is his");
});

test("clubs: a new club with known and new players", () => {
  const s = world();
  const g = parts();
  const q = { name: "Test United", region: "eu", colors: ["#112233", "bad"], coach: "Boss", roster: [{ handle: "p20" }, { handle: "Newbie", rating: 91 }, { handle: "Fresh" }, { handle: "" }] };
  const r = C.createClub(s, q, g);
  assert.equal(r.ok, true, JSON.stringify(r));
  const t = r.team;
  assert.deepEqual([t.id, t.abbrev, t.region, t.colors, t.manager.name, t.playerIds.length, t.lineup.length], [19, "TU", "eu", ["#112233", "#f2c14e"], "Boss", 3, 3]);
  assert.equal(player(s, 20).teamId, 19, "a known name brings that player over");
  assert.equal(team(s, 6).playerIds.length, 3, "and his club finds a replacement");
  const fresh = s.players.find((p) => p.name === "Newbie");
  assert.deepEqual([fresh.rating, fresh.ratingExact, fresh.potential, fresh.wage], [91, 91, 91, 910], "exactly the rating that was asked for");
  assert.deepEqual(r.fresh, ["Newbie", "Fresh"]);
  assert.equal(t.budget, 5000, "a middle club's budget");
  sound(s);
  const no = (over) => C.createClub(s, { ...q, name: "Another", ...over }, g).error;
  const before = s.teams.length;
  assert.equal(no({ name: "Test united" }), "duplicate");
  assert.equal(no({ region: "xx" }), "region");
  assert.equal(no({ roster: q.roster.slice(0, 2) }), "roster");
  assert.equal(no({ roster: [{ handle: "P21" }, { handle: "p21" }, { handle: "A" }] }), "roster-twice");
  assert.equal(no({ roster: [{ handle: "P1" }, { handle: "A" }, { handle: "B" }] }), "roster-own");
  assert.equal(s.teams.length, before);
  // ids of national teams (from 90000) are not where clubs go on
  s.teams.push({ id: 90001, name: "France", national: true, playerIds: [], lineup: [] });
  assert.equal(C.createClub(s, { ...q, name: "Next", roster: [{ handle: "A1" }, { handle: "A2" }, { handle: "A3" }] }, g).team.id, 20);
  // a region with 16 clubs or more: without World plus' qualifier the new one takes the last place of an Open
  const big = world(16);
  assert.equal(C.createClub(big, { ...q, roster: [{ handle: "A1" }, { handle: "A2" }, { handle: "A3" }] }, g).team.id in big.ranking, true);
  const wp = world(16);
  assert.equal(C.createClub(wp, { ...q, roster: [{ handle: "A1" }, { handle: "A2" }, { handle: "A3" }] }, parts({ qualifier: true })).team.id in wp.ranking, false);
});

test("clubs: a club closes at once, or when its running event is over; it can come back", () => {
  const s = world();
  const g = parts();
  const data = { originals: {}, closing: [] };
  s.events = [{ id: 7, name: "Open 6", stage: "groups", opened: false, field: [0, 1, 2, 3] }];
  s.fixtures = [{ id: 1, eventId: 7, homeId: 2, awayId: 3, played: false }];
  s.careerMove = { offers: [{ id: 1, clubId: 2, status: "open" }, { id: 2, clubId: 3, status: "open" }] };
  // drawn, not started: closed now, the event is drawn again without it
  let r = C.closeClub(s, data, 2, g);
  assert.equal(r.closed, true);
  const t = team(s, 2);
  assert.deepEqual([t.name, t.region, t.playerIds, t.rlcClosed.region], ["Club 2", null, [], "eu"], "it stays in the save for the history");
  assert.deepEqual(g.calls.filter((c) => c[0] !== "transfer"), [["undraw", 7], ["redraw"]]);
  assert.ok(!(2 in s.ranking) && !(2 in s.splitRanking[1]), "its points hold no place any more");
  assert.deepEqual(s.careerMove.offers.map((o) => o.clubId), [3]);
  assert.equal(player(s, 7).teamId, -1);
  assert.equal(C.editClub(s, data, { id: 2, name: "x y" }, g).ok, false);
  assert.equal(C.transfer(s, { playerId: 10, to: 2 }, g).ok, false);
  // in a running event: later
  s.events = [{ id: 7, name: "Open 6", stage: "playoffs", opened: true, field: [0, 1, 4, 3] }];
  r = C.closeClub(s, data, 4, g);
  assert.deepEqual([r.ok, r.closed, r.waits, data.closing.length], [true, undefined, "Open 6", 1]);
  assert.deepEqual(C.closeDue(s, data, g), []);
  assert.equal(C.keepClub(s, data, 4).ok, true);
  C.closeClub(s, data, 4, g);
  s.events[0].stage = "done";
  // a cup of the tournaments plugin, then a single match, hold it too
  assert.deepEqual(C.closeDue(s, data, parts({ busy: () => "Spring Clash" })), []);
  assert.equal(data.closing[0].waits, "Spring Clash");
  s.fixtures = [{ id: 2, homeId: 4, awayId: 1, played: false }];
  assert.deepEqual(C.closeDue(s, data, g), []);
  s.fixtures[0].played = true;
  assert.deepEqual(C.closeDue(s, data, g).map((x) => x.id), [4]);
  assert.deepEqual(data.closing, []);
  // what cannot be closed
  assert.equal(C.closeClub(s, data, 0, g).error, "own");
  assert.equal(C.closeClub(s, data, 3, g).error, "region", "eu has 8 clubs left");
  s.players.push({ id: 500, name: "Friend", teamId: 12, rating: 80, rlcCoop: "x" });
  assert.equal(C.closeClub(s, data, 12, g).error, "coop");
  // back again: its players who are still free, the rest from the free agents
  C.transfer(s, { playerId: 7, to: 5 }, g);
  r = C.reopenClub(s, 2, g);
  assert.deepEqual([r.ok, r.team.region, r.team.playerIds.length, r.back, r.signed.length], [true, "eu", 3, ["P8", "P9"], 1]);
  assert.equal(r.team.rlcClosed, undefined);
  sound(s);
});

test("clubs: the editor's actions change the career, save it and keep the AI away from closed clubs", async () => {
  const state = world();
  const g = parts();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-editor-clubs-"));
  for (const id of ["editor", "world-plus"]) fs.cpSync(path.join(PLUGINS, id), path.join(base, "builtin", id), { recursive: true, filter: (f) => !/[\\/]packs([\\/]|$)/.test(f) });
  // only the editor is a plugin here, World plus' helpers are files it reads
  fs.rmSync(path.join(base, "builtin", "world-plus", "plugin.json"));
  const kernel = new Kernel({ coreVersion: "0.2.0-beta.22", gameVersion: "0.2.0-beta.38", dataDir: path.join(base, "data"), logger: new Logger({ console: false }), pluginDirs: [{ path: path.join(base, "builtin"), source: "builtin" }] });
  let saves = 0;
  const written = {};
  const league = {
    completeTransfer: (s, p, from, to, fee, seasons, wage) => (assert.equal(fee, 0), g.transfer(s, p, from, to, seasons, wage)),
    joinFreeAgentClub: g.join,
    autoLineup: g.lineup,
    wageFor: g.wageFor,
    newClubManager: g.manager,
    makePlayer: (rand, used, o) => g.make(null, o),
    usedNamesSet: () => new Set(),
    nationPool: () => ["France"],
    undrawEvent: g.undraw,
    drawDueEvents: g.redraw,
    ROSTER_MAX: 7,
    aiManages: () => true,
  };
  const scopes = { league, main: { worlds: () => ({ materialize: (o) => Object.assign(written, o) }) } };
  kernel.addHookResolver("league", (name) => (typeof league[name] === "function" ? { label: name, get: () => league[name], set: (fn) => (league[name] = fn) } : null));
  kernel.game = { state: () => state, careerType: (s) => (s ? s.mode : null), save: () => (saves++, true), scopeGet: (scope, name) => (scopes[scope] || {})[name], scopeSet: () => {}, scopes: {} };
  kernel.start();
  try {
    assert.equal(kernel.plugins.get("editor").status, "active", kernel.plugins.get("editor").problems.join("; "));
    const inv = (a, q) => kernel.invoke("editor", a, q);
    assert.equal((await inv("club.edit", { id: 3, name: "Baguette", tag: "BAG" })).ok, true);
    let v = await inv("teams");
    assert.deepEqual([v.teams.find((t) => t.id === 3).name, v.teams.find((t) => t.id === 3).changed, v.maxSquad], ["Baguette", true, 7]);
    const url = "data:image/png;base64,iVBORw0KGgo=";
    assert.equal((await inv("club.logo", { id: 3, url })).ok, true);
    const key = team(state, 3).logo.slice(7);
    assert.match(key, /^[a-f0-9]{20}$/, "the key the game's world editor uses");
    assert.equal(written[key], url);
    assert.equal((await inv("club.logo", { id: 3, url: "data:text/html;base64,AAAA" })).error, "picture");
    assert.equal((await inv("club.transfer", { playerId: 7, to: 5 })).to, "Club 5");
    const made = await inv("club.create", { name: "Test United", region: "na", colors: [], roster: [{ handle: "A1" }, { handle: "A2" }, { handle: "A3" }] });
    assert.deepEqual([made.ok, made.fresh], [true, ["A1", "A2", "A3"]]);
    assert.equal((await inv("club.squad", { id: made.teamId })).players.length, 3);
    // "My world" puts an org into the career through the same door
    const svc = kernel.services.get("editor");
    assert.equal(svc.ready(), true);
    assert.equal(svc.addClub({ name: "Test United", region: "na", roster: [] }).error, "duplicate");
    // closed later, on the day its event is over
    state.events = [{ id: 7, name: "Open 6", stage: "playoffs", opened: true, field: [4] }];
    assert.equal((await inv("club.close", { id: 4 })).waits, "Open 6");
    assert.deepEqual((await inv("teams")).teams.find((t) => t.id === 4).closing, { event: "Open 6" });
    state.events[0].stage = "done";
    kernel.events.emit("game:day-advanced", { state });
    v = await inv("teams");
    assert.equal(v.teams.some((t) => t.id === 4), false);
    assert.deepEqual(v.closed.map((c) => c.name), ["Club 4"]);
    assert.equal(league.aiManages(state, team(state, 4)), false, "nobody signs players for it");
    assert.equal(league.aiManages(state, team(state, 5)), true);
    assert.equal((await inv("set", { kind: "team", id: 4, field: "budget", value: 5 })).ok, false);
    assert.equal((await inv("club.reopen", { id: 4 })).ok, true);
    assert.equal(saves, 6, "every change saved");
    sound(state);
  } finally {
    kernel.stop();
  }
});

test("my world: a new player without a rating is left to the game, not set to 40", () => {
  const M = require("../core/plugins/world-plus/lib/mine");
  const r = M.saveOrg(null, { name: "Zeta Force", region: "na", roster: [{ handle: "A1", rating: null }, { handle: "A2", rating: "" }, { handle: "A3", rating: 81 }] });
  assert.deepEqual(r.pack.players.map((p) => p.rating), [null, null, 81]);
});

test("clubs: cups and the EWC hold a club, a closed one leaves the cups to come", () => {
  const T = require("../core/plugins/tournaments/logic");
  const EWC = require("../core/plugins/ewc/ewc");
  const data = { list: [{ name: "Running", status: "running", event: { field: [1, 2] } }, { name: "Soon", status: "announced", reserve: [1, 9], invites: [{ teamId: 1, status: "accepted" }, { teamId: 2, status: "pending" }] }] };
  assert.equal(T.clubBusy(data, 1), "Running");
  assert.equal(T.clubBusy(data, 9), null);
  T.clubGone({ currentDate: "2026-04-04" }, data, 1);
  assert.deepEqual([data.list[1].reserve, data.list[1].invites.map((r) => r.status)], [[9], ["declined", "pending"]]);
  const ewc = { invites: [{ teamId: 1 }], lcqField: [2], events: [{ key: "lcq", name: "LCQ", stage: "done", field: [2] }, { key: "ewc", name: "EWC", stage: "pending", field: [] }] };
  assert.deepEqual([EWC.clubBusy(ewc, 1), EWC.clubBusy(ewc, 2), EWC.clubBusy(EWC.newData(), 1)], ["EWC", null, null]);
});
