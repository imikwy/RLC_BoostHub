"use strict";

/**
 * What people write in the scene's channels: #general, #lft and the reactions to what happens elsewhere. The rule for
 * all of it: nobody talks about a rank he does not have. A speaker is picked first, the rank in his line is his own,
 * and whoever answers him plays in the same rank. Texts are English, as in the real scene.
 */

const { seeded } = require("./logic");
const { rankShort, rankFull } = require("./ranks");
const SixMans = require("./sixmans");

const mmrOf = (m, mode = 2) => Number(m["mmr" + mode]) || Number(m.mmr2) || Number(m.mmr3) || Number(m.mmr) || 0;
/** does this player hold the rank ("GC1") in one of his playlists? */
const memberHasRank = (m, short) => [1, 2, 3].some((mode) => Number(m?.["mmr" + mode]) > 0 && rankShort(m["mmr" + mode], mode) === short);
const sixOf = (m) => m.sixRank?.id || m.sixRank || null;
/** somebody from the same lobbies as `a`: the same rank in 2v2, or 100 MMR away at most */
const near = (list, a) => list.filter((m) => m.name !== a.name && (rankShort(mmrOf(m), 2) === rankShort(mmrOf(a), 2) || Math.abs(mmrOf(m) - mmrOf(a)) <= 100));
const pickOf = (rand) => (list) => (list.length ? list[Math.floor(rand() * list.length)] : null);

/** the everyday exchanges of #general: each one gets a speaker and finds its own answer. null: nobody fits today */
const EXCHANGES = [
  (a, { pick, voices }) => {
    const b = pick(near(voices, a));
    return b && [[a, `anyone else getting absolute demons in ${rankShort(mmrOf(a), 2)} queues tonight or just me`], [b, `@${a.name} nah same bro literally lost 60 mmr in an hour lmao`]];
  },
  (a, { pick, voices }) => {
    const b = pick(near(voices, a));
    return b && [[a, `lf warm-up scrims around ${Math.round(mmrOf(a, 3) / 10) * 10} mmr before tonight's bracket, dm`], [b, `@${a.name} down in 15 mins if ur 3rd is on`]];
  },
  (a, { pick, voices }) => {
    const six = sixOf(a), b = six && pick(voices.filter((m) => m.name !== a.name && sixOf(m) === six));
    return b && [[a, `6mans rank ${six} lobbies are pure chaos today ngl`], [b, `@${a.name} we just had a 9 minute OT in game 5 my hands are still shaking`]];
  },
  (a, { pick, voices, region }) => {
    const b = pick(near(voices, a));
    return b && [[a, `yo @${b.name} u still lf1 for ${region} d-tier quals this weekend?`], [b, `yeah dm me ur tracker, tryna run a few warm-up scrims tonight`]];
  },
  (a, { pick, voices }) => {
    const b = pick(voices.filter((m) => m.name !== a.name));
    return b && [[a, `just lost a bo3 fastcup final in 7 min ot i might uninstall`], [b, `@${a.name} rip bro run it back next week, bracket looked super stacked today`]];
  },
  (a, { pick, voices, region }) => {
    const b = pick(voices.filter((m) => m.name !== a.name));
    return b && [[a, `ngl half the orgless ${region} stacks rn are better than bottom top-32 orgs`], [b, `@${a.name} facts zero salary and still taking top 16 orgs to game 5`]];
  },
  (a, { pick, voices }) => {
    const b = pick(near(voices, a));
    return b && [[a, `hit ${rankFull(mmrOf(a), 2).replace(" · ", " ")} in 2s again, third time this week i give up`], [b, `@${a.name} the promotion yoyo is real, ur not alone`]];
  },
];

const voicesOf = (r, members, floor = 1100) => {
  const home = String(r.region || "EU").toLowerCase();
  return (members || []).filter((m) => m && m.name && !m.pro && m.region === home && m.name !== r.name && (Number(m.mmr2) || 0) >= floor);
};
/** one exchange for the day, as [{ from, text }] */
function generalExchange(r, members, rand) {
  const voices = voicesOf(r, members), pick = pickOf(rand);
  if (voices.length < 4) return [];
  // people near you talk where you read: half of the time the speaker is from your lobbies
  const mine = voices.filter((m) => Math.abs(m.mmr - (r.mmr || 1450)) <= 250);
  for (let i = 0; i < 6; i++) {
    const a = pick(rand() < 0.5 && mine.length ? mine : voices);
    const lines = EXCHANGES[Math.floor(rand() * EXCHANGES.length)](a, { pick, voices, region: r.region });
    if (lines) return lines.map(([m, text]) => ({ from: m.name, text }));
  }
  return [];
}

/** the first day of #general */
function firstGeneral(r, members) {
  const voices = voicesOf(r, members, 1150), rand = seeded(`hubgen:${r.region}:${r.since || "2026"}`), pick = pickOf(rand);
  if (voices.length < 6) return [];
  const mine = voices.filter((m) => Math.abs(mmrOf(m) - (r.mmr || 1450)) <= 250);
  const a = pick(mine.length ? mine : voices), b = pick(near(voices, a)) || pick(voices);
  const e = pick(voices), out = [
    [a, `yo ${r.region} 2s ranked lobbies are actually wild tonight why is everyone peaking`],
    [b, `@${a.name} bro i literally played 3 ex-ssls in a row at ${Math.round(mmrOf(b) / 10) * 10} mmr send help`],
  ];
  const c = pick(voices.filter((m) => sixOf(m))), d = c && pick(voices.filter((m) => m.name !== c.name && sixOf(m) === sixOf(c)));
  if (d) out.push([c, `anyone queueing 6mans rank ${sixOf(c)} rn? we need 2 more to pop queue`], [d, `@${c.name} hopping in after this freeplay warmup, gimme 2 mins`]);
  out.push([e, `lowkey these weekly community fastcups are way more fun than solo q ranked ngl`], [a, `@${e.name} facts plus half the d-tier stacks literally started from random fastcup lobbies`]);
  return out.map(([m, text]) => ({ from: m.name, text }));
}

// ------------------------------------------------------------------ #lft

const WHEN = ["evenings", "after school", "weekends", "most days after 6pm", "late nights"];
const ROLE = ["3rd man", "1st man", "rotational player", "playmaker"];
const COMMS = ["chill comms", "english comms", "comms on, no tilt", "discord vc required"];
const LFT = [
  (m, x) => `LF1 2v2 ranked · ${rankFull(mmrOf(m), 2)} (${mmrOf(m)}) · ${x(COMMS)}, tryna streak up tonight`,
  (m, x) => `LF2 3v3 ranked / fastcups · ${rankFull(mmrOf(m, 3), 3)} (${mmrOf(m, 3)}) · ${x(COMMS)}, ${x(WHEN)}`,
  (m, x) => `LFT ${mmrOf(m) >= 1575 ? "D-Tier" : "Community"} opens · ${x(ROLE)}, ${rankShort(mmrOf(m), 2)} ${m.region.toUpperCase()}${sixOf(m) ? `, 6mans rank ${sixOf(m)}` : ""} · ${x(WHEN)}, dms open`,
  (m, x) => `LF1 scrims around ${Math.round(mmrOf(m, 3) / 10) * 10} mmr, our 3rd is out tonight · ${x(COMMS)}`,
  (m, x) => `LF1 sub for tonight's bracket (3v3) · ${rankShort(mmrOf(m, 3), 3)} or around, ${x(COMMS)}, check-in in an hour`,
];
const LFT_KEEP = 38;
/** who would post there: nobody with a club, nobody who already has two mates */
const looking = (r, members) => {
  const mates = new Set(r.stack || []);
  return voicesOf(r, members, 835).filter((m) => !m.club && !m.stackName && !mates.has(m.name) && m.available !== false);
};
function lftPosts(r, members, rand, count, wide = false) {
  const free = looking(r, members), at = r.mmr || 1450, pick = pickOf(rand), out = [], used = new Set();
  const close = free.filter((m) => Math.abs(m.mmr - at) <= 250), around = free.filter((m) => Math.abs(m.mmr - at) <= 420);
  for (let i = 0; i < count; i++) {
    const m = pick((wide && i >= count - 2 ? around : close.length >= 6 ? close : around.length ? around : free).filter((x) => !used.has(x.name)));
    if (!m) break;
    used.add(m.name);
    out.push({ from: m.name, text: LFT[(i + Math.floor(rand() * LFT.length)) % LFT.length](m, pick) });
  }
  return out;
}
/** #lft keeps its last posts only */
function trimLft(r) {
  let n = 0;
  r.feed = (r.feed || []).filter((m) => m.channel !== "lft" || ++n <= LFT_KEEP);
}

// ------------------------------------------------------------------ reactions to what you did

/** two or three people react in #general; `lines(name)` are the texts, the first friend writes to you directly */
function buzz(r, members, key, lines, dm = null, floor = 0) {
  const rand = seeded(`buzz:${key}`), pick = pickOf(rand), out = [];
  const voices = voicesOf(r, members).filter((m) => m.mmr >= floor);
  const used = new Set();
  for (const text of lines) {
    const m = pick(voices.filter((x) => !used.has(x.name)));
    if (!m) break;
    used.add(m.name);
    out.push({ channel: "general", from: m.name, text });
  }
  const friend = dm && [...(r.stack || []), ...(r.friends || [])][0];
  if (friend) out.push({ channel: "@" + friend, from: friend, text: dm });
  return out;
}

module.exports = { memberHasRank, generalExchange, firstGeneral, lftPosts, trimLft, buzz, near, sixOf };
