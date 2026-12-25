"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const board = require("../core/plugins/car-presets/board");
const link = require("../core/plugins/car-presets/bm-link");
const manifest = require("../core/plugins/car-presets/plugin.json");

const state = {
  userTeamId: 10,
  leagueName: "RLCS",
  teams: [
    { id: 10, name: "Team Vitality", abbrev: "VIT", logo: "TeamVitality.png", colors: ["#fae100", "#101010"] },
    { id: 13, name: "Karmine Corp", abbrev: "KC", logo: "../x/Karmine Corp.png", colors: ["#00AAFF"] },
    { id: 20, name: "Gentle Mates", logo: "", colors: [] },
  ],
  events: [
    { id: 1002, kind: "open", name: "Open 3" },
    { id: 1003, kind: "major", name: "Major 1", international: true },
  ],
  fixtures: [
    { id: 618, eventId: 1002, stage: "group", homeId: 13, awayId: 10, bestOf: 5, games: [{}, {}], homeWins: 1, awayWins: 1 },
    { id: 700, eventId: 1003, stage: "final", homeId: 10, awayId: 20, bestOf: 7, games: [], homeWins: 0, awayWins: 0 },
    { id: 701, eventId: 999, stage: "semi", homeId: 13, awayId: 20, bestOf: 1, games: [], homeWins: 0, awayWins: 0 },
  ],
};

test("automatic picks the design by the competition", () => {
  assert.equal(board.choose("auto", "major"), "pro");
  assert.equal(board.choose("auto", "worlds"), "pro");
  assert.equal(board.choose("auto", "open"), "cyber");
  assert.equal(board.choose("auto", "lcq"), "cyber");
  assert.equal(board.choose("auto", "league"), "minimal");
  assert.equal(board.choose("auto", undefined), "minimal");
  assert.equal(board.choose("auto", "something", true), "pro");
  assert.equal(board.choose("minimal", "major"), "minimal");
  assert.equal(board.choose("game", "major"), "off");
  assert.equal(board.choose("hub", "major"), "off");
  assert.equal(board.choose("nonsense", "open"), "minimal");
  assert.equal(board.design(undefined), "ivory");
});

test("the user's team is blue, the series is seen from blue", () => {
  const p = board.profile(state, 618, { setting: "auto", lang: "de" });
  assert.equal(p.design, "cyber");
  assert.equal(p.match, 618);
  assert.deepEqual(p.blue, { name: "Team Vitality", tag: "VIT", color: "#fae100", color2: "#101010", logo: "TeamVitality.png" });
  assert.equal(p.orange.name, "Karmine Corp");
  assert.equal(p.orange.color, "#00aaff");
  assert.equal(p.orange.color2, undefined);
  assert.equal(p.orange.logo, "Karmine_Corp.png");
  assert.deepEqual(p.series, { game: 3, bestOf: 5, blue: 1, orange: 1 });
  assert.equal(p.event, "Open 3");
  assert.equal(p.round, "Gruppenphase");
  assert.equal(board.profile(state, 618, { lang: "en" }).round, "Group stage");
});

test("home is blue when the user is home or not playing", () => {
  const p = board.profile(state, 700, { setting: "auto", lang: "en" });
  assert.equal(p.design, "pro");
  assert.equal(p.blue.name, "Team Vitality");
  assert.equal(p.orange.name, "Gentle Mates");
  assert.equal(p.orange.tag, undefined);
  assert.equal(p.orange.logo, undefined);
  assert.deepEqual(p.series, { game: 1, bestOf: 7, blue: 0, orange: 0 });
  assert.equal(p.round, "Grand final");
  const q = board.profile(state, 701, { setting: "pro" });
  assert.equal(q.blue.name, "Karmine Corp");
  assert.equal(q.event, "RLCS");  // no event of its own: the league
});

test("a match without a fixture (ranked, Kick Off) gets the design only", () => {
  const p = board.profile(state, 9999, { setting: "minimal" });
  assert.deepEqual(p, { design: "minimal", match: 9999, event: "RLCS" });
  assert.deepEqual(board.profile(null, undefined, {}), { design: "minimal", ivory: true });
  // "Game default": only Rocket League's own, the hub's score line off too; "RL Career's score line": it stays
  assert.deepEqual(board.profile(state, 618, { setting: "game" }), { design: "off", match: 618, hubLine: false });
  assert.deepEqual(board.profile(state, 618, { setting: "hub" }), { design: "off", match: 618, hubLine: true });
});

test("colours and logo names are checked", () => {
  assert.equal(board.color("#ABC"), "#abc");
  assert.equal(board.color("abc"), null);
  assert.equal(board.color("#12345"), null);
  assert.equal(board.logoName("..\\..\\evil.png"), "evil.png");
  assert.equal(board.logoName("Team Liquid.webp"), "Team_Liquid.png");
  assert.equal(board.logoName(""), null);
  assert.equal(board.logoName(".hidden"), null);
});

test("the command and the setting are known", () => {
  assert.ok(link.COMMANDS.includes("board"));
  const cmd = link.command("board", board.profile(state, 618, {}), 1);
  assert.equal(cmd.cmd, "board");
  assert.equal(cmd.kind, "rlcareercore-command");
  const s = manifest.settings.find((x) => x.key === board.SETTING);
  assert.ok(s, "plugin.json has the setting");
  assert.equal(s.default, board.DEFAULT);
  assert.deepEqual(s.options.map((o) => o.value).sort(), [...board.DESIGNS].sort());
});

test("a Kick Off match: its two clubs, its series, no competition of its own", () => {
  // as the hub's Kick Off builds it: one fixture (stage "kickoff", no event), your club at home
  const ko = {
    kickoff: { kits: {} },
    leagueName: "Anstoss",
    userTeamId: 10,
    teams: state.teams,
    events: [],
    fixtures: [{ id: 2000123, kickoff: true, stage: "kickoff", homeId: 10, awayId: 13, bestOf: 5, games: [{}], homeWins: 0, awayWins: 1 }],
  };
  const p = board.profile(ko, 2000123, { setting: "auto", lang: "de" });
  assert.equal(p.design, "minimal");
  assert.equal(p.blue.name, "Team Vitality");
  assert.equal(p.orange.name, "Karmine Corp");
  assert.deepEqual(p.series, { game: 2, bestOf: 5, blue: 0, orange: 1 });
  assert.equal(p.event, "Anstoss");
  assert.equal(p.round, undefined);
  assert.equal(board.profile(ko, 2000123, { setting: "pro" }).design, "pro");
});

test("a ranked match: Blue against Orange, no clubs, the mode on top", () => {
  const st = { ...state, fixtures: [...state.fixtures, { id: 7000, rlcRanked: true, kickoff: true, teamSize: 2, homeId: 10, awayId: 13, bestOf: 1, games: [], homeWins: 0, awayWins: 0 }] };
  const p = board.profile(st, 7000, { setting: "auto", lang: "de" });
  assert.equal(p.design, "minimal");
  assert.equal(p.blue.name, "Blau");
  assert.equal(p.orange.name, "Orange");
  assert.equal(p.blue.logo, undefined);
  assert.equal(p.event, "Ranked 2v2");
  assert.equal(p.series, undefined);
  assert.equal(board.profile(st, 7000, { setting: "cyber", lang: "en" }).blue.name, "Blue");
});

test("board: a showmatch (rivals) shows the two players in their clubs' colours, the series and the rivalry", () => {
  const state = {
    userTeamId: 10,
    userPlayerId: 1,
    teams: [
      { id: 10, name: "Club", abbrev: "CLB", colors: ["#112233", "#445566"] },
      { id: 20, name: "Other", abbrev: "OTH", colors: ["#aa0000", "#330000"] },
    ],
    players: [
      { id: 1, name: "ikwy", teamId: 10 },
      { id: 9, name: "Zed.", teamId: 20 },
      { id: 2, name: "Ana", teamId: 10 },
    ],
    fixtures: [{ id: 300, kickoff: true, teamSize: 1, homeId: 10, awayId: 20, bestOf: 5, games: [{}, {}], homeWins: 1, awayWins: 1, rlcShow: { uid: 1, pid: 9, level: "rival" } }],
  };
  const p = board.profile(state, 300, { setting: "auto", lang: "de" });
  assert.equal(p.design, "minimal");
  assert.equal(p.match, 300);
  assert.equal(p.blue.name, "ikwy");
  assert.equal(p.blue.tag, "IKWY");
  assert.equal(p.blue.color, "#112233");
  assert.equal(p.orange.name, "Zed.");
  assert.equal(p.orange.tag, "ZED");
  assert.equal(p.orange.color, "#aa0000");
  assert.equal(p.event, "Showmatch 1v1");
  assert.equal(p.round, "Rivale");
  assert.deepEqual(p.series, { game: 3, bestOf: 5, blue: 1, orange: 1 });
  // a teammate: orange in plain orange, not the same club colours
  state.fixtures[0].rlcShow.pid = 2;
  const q = board.profile(state, 300, { setting: "auto", lang: "en" });
  assert.equal(q.orange.name, "Ana");
  assert.equal(q.orange.color, "#f08a24");
  assert.equal(q.round, "Rival");
});

test("team names on Rocket League's scoreboard: clubs in a club fixture, else Blue and Orange", () => {
  assert.ok(link.COMMANDS.includes("team-names") && link.COMMANDS.includes("board-names"));
  // the user's club against another (an Open): the user's club is blue
  assert.deepEqual(board.teamNames(state, 618, { lang: "en" }), { match: 618, blue: "Team Vitality", orange: "Karmine Corp" });
  // a match the user only watches: home is blue
  assert.deepEqual(board.teamNames(state, 701, { lang: "de" }), { match: 701, blue: "Karmine Corp", orange: "Gentle Mates" });
  // ranked (random mates) and a showmatch (two players): plain sides, in the hub's language
  const st = {
    ...state,
    fixtures: [...state.fixtures, { id: 7000, rlcRanked: true, homeId: 10, awayId: 13 }, { id: 7001, rlcShow: { pid: 1 }, homeId: 10, awayId: 13 }],
  };
  assert.deepEqual(board.teamNames(st, 7000, { lang: "de" }), { match: 7000, blue: "Blau", orange: "Orange" });
  assert.deepEqual(board.teamNames(st, 7001, { lang: "en" }), { match: 7001, blue: "Blue", orange: "Orange" });
  // no fixture, or a club that is not known: plain sides
  assert.deepEqual(board.teamNames(state, undefined, { lang: "en" }), { blue: "Blue", orange: "Orange" });
  const gone = { ...state, fixtures: [{ id: 5, homeId: 10, awayId: 99 }] };
  assert.deepEqual(board.teamNames(gone, 5, { lang: "en" }), { match: 5, blue: "Blue", orange: "Orange" });
  // the setting exists and is on by default
  const s = manifest.settings.find((x) => x.key === "teamNames");
  assert.ok(s && s.type === "boolean" && s.default === true);
});

test("board: a ranked match shows your rank with its division and the rank emblems as crests", () => {
  const fx = {
    id: 7100,
    teamSize: 2,
    bestOf: 1,
    games: [],
    rlcRanked: {
      rank: { de: "Champion I · Div III", en: "Champion I · Div III", icon: "rl/champion-1" },
      opp: { de: "Diamant III · Div II", en: "Diamond III · Div II", icon: "rl/diamond-3" },
    },
  };
  const p = board.profile({ fixtures: [fx] }, 7100, { setting: "auto", lang: "en" });
  assert.equal(p.event, "Ranked 2v2");
  assert.equal(p.round, "Champion I · Div III");
  assert.equal(p.blue.logo, "rank_rl_champion-1.png");
  assert.equal(p.blue.rankIcon, "rl/champion-1", "bm.js copies the picture and takes this out");
  assert.equal(p.orange.logo, "rank_rl_diamond-3.png");
  // our own emblems (the setting "BoostHub") and placements
  fx.rlcRanked.rank = { de: "Platzierung 3/10", en: "Placement 3/10", icon: "unranked" };
  const q = board.profile({ fixtures: [fx] }, 7100, { lang: "de" });
  assert.equal(q.round, "Platzierung 3/10");
  assert.equal(q.blue.logo, "rank_unranked.png");
  // a picture name that leaves the folder is not taken
  fx.rlcRanked.rank.icon = "../../secret";
  assert.equal(board.profile({ fixtures: [fx] }, 7100, {}).blue.logo, undefined);
});

test("bot names per side: the user's mates and the other club's line-up, as the game names its bots", () => {
  assert.ok(link.COMMANDS.includes("bot-names"));
  const st = {
    userPlayerId: 1,
    userTeamId: 10,
    players: [
      { id: 1, name: "ikwy" },
      { id: 2, name: "Hyderr" },
      { id: 3, name: 'Gram;ma"' },
      { id: 4, name: "snuckon" },
      { id: 5, name: "Kérian" },
      { id: 6, name: "Thyyder" },
    ],
    teams: [
      { id: 10, name: "GHT", playerIds: [1, 2, 3] },
      { id: 20, name: "TKS", playerIds: [4, 5, 6] },
    ],
    fixtures: [{ id: 1158, homeId: 10, awayId: 20 }],
  };
  const g = {
    playerById: (s, id) => s.players.find((p) => p.id === id) || null,
    userSideId: () => 10,
    sideLineup: () => [1, 2, 3],
    teamById: (s, id) => s.teams.find((t) => t.id === id) || null,
    lineupFor: (s, t) => t.playerIds,
  };
  assert.deepEqual(board.botNames(st, 1158, g), { match: 1158, mine: ["Hyderr", "Gram ma"], theirs: ["snuckon", "Kérian", "Thyyder"] });
  assert.equal(board.botNames(st, 999, g), null, "no such match");
  assert.equal(board.botNames(st, 1158, {}), null, "without the game's functions: nothing");
  assert.equal(board.botNames(st, 1158, { ...g, userSideId: () => null }), null, "not the user's match");
});

test("co-op: the host shares the board as automatic draws it, each crest with its source", () => {
  const sh = board.shareable(state, 618, { lang: "en" });
  assert.equal(sh.profile.design, "cyber"); // an open, whatever the host's own setting
  assert.equal(sh.profile.blue.name, "Team Vitality");
  assert.deepEqual(sh.logos, [
    { name: "TeamVitality.png", file: "TeamVitality.png" },
    { name: "Karmine_Corp.png", file: "Karmine Corp.png" },
  ]);
  // a ranked match: the rank emblems as crests, the icon in place of a file
  const ranked = {
    ...state,
    fixtures: [{ id: 900, rlcRanked: true, rlcRankedSize: 2, homeId: 10, awayId: 13, rlcRank: { de: "Gold", en: "Gold", icon: "rl/gold-2" }, rlcOppRank: { de: "Gold", en: "Gold", icon: "rl/gold-3" } }],
  };
  const rk = board.shareable(ranked, 900, { lang: "en" });
  if (rk) for (const l of rk.logos) assert.ok(l.rank && !l.file && !("rankIcon" in (rk.profile.blue || {})));
  assert.equal(board.shareable(state, 99999, { lang: "en" }), null); // no fixture: nothing to share
});

test("co-op: the friend draws the host's board in its own design, and checks every part of it", () => {
  const sh = board.shareable(state, 700, { lang: "en" });
  assert.equal(board.forFriend(sh, "game"), null);
  assert.equal(board.forFriend(sh, "hub"), null);
  assert.equal(board.forFriend(sh, "auto").profile.design, "pro");
  const iv = board.forFriend(sh, "ivory");
  assert.equal(iv.profile.design, "minimal");
  assert.equal(iv.profile.ivory, true);
  assert.equal(board.forFriend(sh, "cyber").profile.design, "cyber");
  assert.deepEqual(iv.profile.series, { game: 1, bestOf: 7, blue: 0, orange: 0 });
  // a crest whose name is not the one its source gives is dropped: a peer can never name another file
  const bad = board.forFriend(
    {
      profile: { design: "pro", blue: { name: "A", logo: "evil.png", color: "red" }, orange: { name: "B", logo: "rank_rl_gold-1.png" }, event: "x".repeat(200) },
      logos: [
        { name: "evil.png", file: "../../secret.png" },
        { name: "rank_rl_gold-1.png", rank: "rl/gold-1" },
      ],
    },
    "auto"
  );
  assert.equal(bad.profile.blue.logo, undefined);
  assert.equal(bad.profile.blue.color, undefined);
  assert.equal(bad.profile.orange.logo, "rank_rl_gold-1.png");
  assert.deepEqual(bad.logos, [{ name: "rank_rl_gold-1.png", rank: "rl/gold-1" }]);
  assert.equal(bad.profile.event.length, 60);
  assert.equal(board.forFriend({ profile: { design: "pro" } }, "auto"), null);
  assert.equal(board.forFriend(null, "auto"), null);
});

test("a World Cup match: the national teams from state.intl.nations, the user's nation blue (not the club's last names)", () => {
  const st = {
    ...state,
    userPlayerId: 77,
    intl: {
      nations: [
        { id: 90003, national: true, name: "Brazil", abbrev: "BRA", colors: ["#009c3b", "#ffdf00"], lineup: [] },
        { id: 90010, national: true, name: "Germany", abbrev: "GER", colors: ["#000000", "#dd0000"], lineup: [77] },
      ],
    },
    events: [...state.events, { id: 1100, kind: "world-cup", name: "World Cup 2026", international: true }],
    fixtures: [...state.fixtures, { id: 900, eventId: 1100, wcId: 1, stage: "group", homeId: 90003, awayId: 90010, bestOf: 3, games: [{}], homeWins: 1, awayWins: 0 }],
  };
  // the user's nation away: blue all the same, from the squad (without the game's userSideId)
  assert.deepEqual(board.teamNames(st, 900, { lang: "en" }), { match: 900, blue: "Germany", orange: "Brazil" });
  const p = board.profile(st, 900, { setting: "auto", lang: "en" });
  assert.equal(p.design, "pro");
  assert.equal(p.blue.name, "Germany");
  assert.equal(p.blue.tag, "GER");
  assert.equal(p.orange.name, "Brazil");
  assert.deepEqual(p.series, { game: 2, bestOf: 3, blue: 0, orange: 1 });
  // the game's own userSideId wins when it is handed over
  const q = board.teamNames(st, 900, { lang: "en", userSideId: () => 90003 });
  assert.deepEqual(q, { match: 900, blue: "Brazil", orange: "Germany" });
  // a duel's sides are found too
  const duel = { ...state, duels: { sides: [{ id: 80001, name: "Side A" }, { id: 80002, name: "Side B" }] }, fixtures: [{ id: 5, homeId: 80001, awayId: 80002 }] };
  assert.deepEqual(board.teamNames(duel, 5, { lang: "en" }), { match: 5, blue: "Side A", orange: "Side B" });
});

test("board: the MMR in front of the names on the Tab scoreboard, as a setting says", () => {
  const list = [{ name: "slipz", show: "[GG] slipz", mmr: 1650.2, i: 19 }, { name: "new", mmr: null }, { name: "zen", show: "not him", mmr: 2650, i: 21 }, null, { name: "" , mmr: 5 }];
  assert.deepEqual(board.boardNames(list, "mmr"), [{ name: "slipz", shown: "[1650] [GG] slipz" }, { name: "zen", shown: "[2650] zen" }]);
  assert.deepEqual(board.boardNames(list, "rank").map((x) => x.shown), ["[GC2 1650] [GG] slipz", "[SSL 2650] zen"]);
  assert.deepEqual(board.boardNames(list, "off"), []);
  assert.deepEqual(board.boardNames([{ name: "a", mmr: 800, i: -1 }], "rank").map((x) => x.shown), ["[800] a"]);
  assert.deepEqual([0, 5, 12, 20, 21, -1].map(board.rankShort), ["B1", "S3", "D1", "GC3", "SSL", ""]);
  assert.deepEqual(board.boardNames(undefined, "mmr"), []);
});
