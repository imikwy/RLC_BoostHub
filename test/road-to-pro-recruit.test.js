"use strict";
// Finding a mate: the message, his answer, the tryout in three ways, your decision, 14 days of pause. The career is the
// made-up one of test/fixtures/road-lab.js with the real Ranked plugin.

const test = require("node:test");
const assert = require("node:assert/strict");
const Lab = require("./fixtures/road-lab");
const road = (n) => require("../core/plugins/road-to-pro/" + n);
const Recruit = road("recruit"), SixMans = road("sixmans"), Handles = road("handles");
const { addDays } = road("logic");
const Life = road("life");

const good = (res, what) => (assert.equal(res.ok, true, what + ": " + JSON.stringify(res)), res);
/** a scene of its own for the rules without a career */
const bare = (over = {}) => {
  const r = { since: "2026-10-01", day: "2026-10-10", region: "EU", name: "me", mmr: 1500, mmr2: 1500, stack: [], friends: [], friendMeta: {}, contacts: [], six: { rank: "C" }, standing: { level: 3 }, ...over };
  Life.init(r);
  return r;
};
/** looks for somebody of the community with this answer; writes to him the way the composer does */
async function ask(lab, outcome, test = () => true) {
  const r = lab.scene();
  const people = (await lab.view()).scene.members.filter((m) => !m.pro && !m.club && m.region === "eu" && !r.stack.includes(m.name) && test(m));
  for (const m of people) {
    const keep = JSON.stringify([r.stackAskCooldowns || {}]);
    const res = await lab.act("discord", { type: "dm", to: m.name, action: "recruit", text: "wanna join?" });
    if (!res.ok) continue;
    if (res.outcome === outcome) return { m, res };
    // not the one we look for: as if never asked
    r.life.tryout = null;
    if (res.outcome === "join") r.stack = r.stack.filter((n) => n !== m.name);
    r.stackAskCooldowns = JSON.parse(keep)[0];
  }
  assert.fail("nobody answered with " + outcome);
}
const near = (m) => Math.abs((m.mmr2 || 0) - 1540) < 60;

test("Recruit • a no has its reason and closes the question for 14 days", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene(), { m, res } = await ask(lab, "declined", near);
  const until = addDays(r.day, 14);
  assert.equal(res.until, until);
  assert.equal(r.feed.filter((x) => x.channel === "@" + m.name).length, 2, "the message and the answer");
  const again = await lab.act("discord", { type: "dm", to: m.name, action: "recruit", text: "pls" });
  assert.equal(again.ok, false);
  assert.match(again.message, new RegExp(until));
  assert.equal(r.feed.filter((x) => x.channel === "@" + m.name).length, 2, "nothing was sent");
  r.day = addDays(until, -1);
  assert.equal(Recruit.canAsk(r, m).ok, false);
  r.day = until;
  assert.equal(Recruit.canAsk(r, m).ok, true, "on the 14th day");
  lab.stop();
});

test("Recruit • up to one full rank above you it is a tryout, further up he joins at once", () => {
  for (const [mine, his, want] of [[1435, 1575, "tryout"], [1435, 1435, "tryout"], [1435, 1200, "tryout"], [1435, 1612, "join"], [1435, 1900, "join"]]) {
    let seen = 0;
    for (let i = 0; i < 400; i++) {
      const res = Recruit.ask(bare({ mmr: mine, mmr2: mine }), { name: "p" + i, mmr2: his, mmr: his });
      if (res.outcome === "declined") continue;
      seen++;
      assert.equal(res.outcome, want, `${mine} asks ${his}`);
    }
    assert.ok(seen > 0, `${mine} asks ${his}: somebody says yes`);
  }
  assert.equal(Handles.steps(1575) - Handles.steps(1435), 4, "GC1 Div 1 to GC2 Div 1 is one full rank");
  assert.equal(Recruit.ask(bare(), { name: "x", mmr2: 1500, club: "Kestrel" }).why, "club");
});

test("Recruit • simulated Ranked games move both ratings; you decide, and the second of two has the team chat", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene(), { m } = await ask(lab, "tryout", near);
  assert.equal(r.stack.length, 0, "a yes is not a team yet");
  const pid = r.life.tryout.playerId, rk = lab.kernel.services.get("ranked"), before = [r.mmr2, rk.ratingOf(lab.state(), pid, 2)], points = r.six.points;
  assert.equal((await lab.act("tryout", { type: "decide", choice: "accept" })).ok, false, "not before it is played");
  good(await lab.act("tryout", { type: "choose", how: "sim", what: "ranked" }), "choose");
  for (let i = 0; i < 3; i++) good(await lab.act("tryout", { type: "play" }), "game " + i);
  const t = r.life.tryout;
  assert.equal(t.done, true);
  assert.equal(t.games.length, 3);
  assert.notEqual(r.mmr2, before[0]);
  assert.notEqual(rk.ratingOf(lab.state(), pid, 2), before[1], "his rating moved too");
  assert.equal(t.hisMmr, rk.ratingOf(lab.state(), pid, 2) - before[1]);
  assert.equal(r.six.points, points, "Ranked is not 6Mans");
  assert.equal((await lab.view()).scene.board.tryout.actions[0].payload.choice, "accept");
  good(await lab.act("tryout", { type: "decide", choice: "accept" }), "accept");
  assert.deepEqual([...r.stack], [m.name]);
  assert.equal(r.life.tryout, null);
  const chat = r.feed.filter((x) => x.channel === "group:stack");
  assert.ok(chat.some((x) => x.system) && chat.some((x) => x.from === m.name), "joined the team chat as the second player");
  assert.equal(lab.state().players.find((p) => p.id === pid).teamId, lab.state().userTeamId);
  lab.stop();
});

test("Recruit • without a starting rank the game says so and opens Ranked, it does not talk of a daily limit", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  await ask(lab, "tryout", near);
  const box = lab.state().rlcCore.plugins.ranked, me = (box.data || box).me, start = me.start;
  me.start = null;
  good(await lab.act("tryout", { type: "choose", how: "sim", what: "ranked" }), "choose");
  const no = await lab.act("tryout", { type: "play" });
  assert.deepEqual([no.ok, no.why, no.open], [false, "start", "ranked"]);
  assert.ok(road("words").known(no.message), "in German as well");
  me.start = start;
  good(await lab.act("tryout", { type: "play" }), "with a rank");
  lab.stop();
});

test("Recruit • a 6Mans tryout counts in 6Mans only, both on one side; a no after it closes for 14 days", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene(), { m } = await ask(lab, "tryout", (x) => near(x) && x.sixRank === r.six.rank);
  const mmr = [r.mmr1, r.mmr2, r.mmr3], played = r.six.totalPlayed || 0;
  good(await lab.act("tryout", { type: "choose", how: "sim", what: "sixmans" }), "choose");
  good(await lab.act("tryout", { type: "play" }), "series");
  assert.deepEqual([r.mmr1, r.mmr2, r.mmr3], mmr, "MMR stays");
  assert.equal(r.six.totalPlayed, played + 1);
  assert.equal(r.six.history[0].players.find((p) => p.name === m.name).side, "blue");
  assert.equal(r.life.tryout.done, true);
  const res = good(await lab.act("tryout", { type: "decide", choice: "decline" }), "decline");
  assert.equal(res.until, addDays(r.day, 14));
  assert.equal(r.stack.length, 0);
  assert.equal(r.feed.filter((x) => x.channel === "@" + m.name).slice(0, 2).map((x) => x.from).join(), [m.name, r.name].join(), "a word from both");
  assert.equal(Recruit.canAsk(r, m).ok, false);
  lab.stop();
});

test("Recruit • watching costs you nothing and shows what he really played", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene();
  await ask(lab, "tryout", near);
  const pid = r.life.tryout.playerId, mine = [r.mmr1, r.mmr2, r.mmr3, r.six.points];
  good(await lab.act("tryout", { type: "choose", how: "watch" }), "choose");
  for (let i = 0; i < 6 && r.life.tryout && !r.life.tryout.done; i++) lab.advance();
  const t = r.life.tryout;
  assert.ok(t?.report, "a day with games");
  assert.deepEqual([r.mmr1, r.mmr2, r.mmr3, r.six.points], mine);
  const own = lab.kernel.services.get("ranked").roadSessions(lab.state(), pid).reduce((n, s) => n + Number(s.delta || 0), 0);
  assert.equal(t.report.mmr, Math.round(own), "the change is the one of his sessions");
  lab.stop();
});

test("Recruit • together: Ranked games with the party and a lobby with him count by themselves", async () => {
  const lab = await Lab.start();
  lab.advance(2);
  const r = lab.scene(), { m } = await ask(lab, "tryout", near);
  good(await lab.act("tryout", { type: "choose", how: "party", what: "ranked" }), "choose");
  assert.equal(good(await lab.act("tryout", { type: "play" }), "party").open, "ranked");
  const svc = lab.road;
  svc.onRankedMatch(lab.state(), { mode: 2, won: true, delta: 9, mates: [{ name: "somebody", mmr: 1500, playerId: null }] });
  assert.equal(r.life.tryout.games.length, 0, "a game without him is no tryout game");
  for (let i = 0; i < 3; i++) svc.onRankedMatch(lab.state(), { mode: 2, won: i > 0, delta: 9, mates: [{ name: m.name, mmr: 1500, playerId: r.life.tryout.playerId }] });
  assert.equal(r.life.tryout.done, true);
  lab.stop();
});

test("Recruit • the old instant trial is gone from the market, and drafts fit the team", async () => {
  const lab = await Lab.start();
  assert.equal((await lab.view()).scene.board.market.people.length, 5, "somebody to write to on the very first day");
  lab.advance(3);
  const r = lab.scene();
  assert.equal(Life.desk(r, lab.state(), []).some((x) => x.buttons.some((b) => b.type === "review")), false);
  const solo = Recruit.drafts(r), known = Recruit.drafts({ ...r, stack: ["a"], standing: { level: 5 }, teamName: "Mine" });
  assert.ok(solo.length >= 6 && known.length === 8);
  assert.match(solo[0], /looking for a player in my stack/);
  assert.ok(known.some((x) => /me and my duo/.test(x)));
  assert.ok(SixMans.SIX_RANKS.length === 7);
  lab.stop();
});
