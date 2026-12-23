"use strict";

/**
 * Where a team stands: by the average rating of its best three (power) and by its RLCS points of the season. One
 * calculation for all of them: the career's clubs, the imported teams, the generated ones of every region, the stacks
 * of the community and yours.
 */

const Circuit = require("./circuit");
const { ovrOfMmr } = require("./handles");

/** two regions can have a stack with the same name */
const keyOf = (region, name) => String(region || "").toUpperCase() + ":" + String(name || "").toLowerCase();
const memberOvr = (m) => (Number(m.ovr) > 0 ? Number(m.ovr) : ovrOfMmr(Math.max(Number(m.mmr2) || 0, Number(m.mmr3) || 0) || m.mmr));

/** every team once: Map "EU:karmine corp" -> { name, region, ovr } */
function collect(r, members) {
  const rosters = new Map(), out = new Map();
  for (const m of members) {
    const name = m.club || m.stackName;
    if (!name) continue;
    const region = String(m.region || r.region).toUpperCase(), key = keyOf(region, name);
    if (!rosters.has(key)) rosters.set(key, { name, region, list: [] });
    rosters.get(key).list.push(memberOvr(m));
  }
  const own = keyOf(r.region, r.teamName);
  if (r.teamName && !r.club && r.stack?.length) {
    if (!rosters.has(own)) rosters.set(own, { name: r.teamName, region: r.region, list: [] });
    rosters.get(own).list.push(Number(r.officialOvr) || ovrOfMmr(r.mmr));
  }
  for (const [key, t] of rosters) {
    const best = t.list.sort((a, b) => b - a).slice(0, 3);
    out.set(key, { name: t.name, region: t.region, ovr: best.reduce((n, x) => n + x, 0) / best.length });
  }
  for (const [region, w] of Object.entries(r.world || {})) {
    if (!w?.slots) continue;
    for (let i = 0; i < w.slots.length; i++) {
      const key = keyOf(region, w.names[i]);
      if (!out.has(key)) out.set(key, { name: w.names[i], region, ovr: ovrOfMmr(w.slots[i][0]) });
    }
  }
  return out;
}

/** { "EU:karmine corp": [world, region, points world | null, points region | null, average] } for the teams people play in */
function ranks(r, members) {
  const teams = collect(r, members);
  const order = [...teams.entries()].sort((a, b) => b[1].ovr - a[1].ovr || (a[0] < b[0] ? -1 : 1));
  const seen = {}, place = new Map();
  order.forEach(([key, t], i) => place.set(key, [i + 1, (seen[t.region] = (seen[t.region] || 0) + 1)]));
  const points = new Map(), seenPts = {};
  let n = 0;
  for (const x of Circuit.standings(r, { kind: "worlds", mode: 3, season: Circuit.plan(r).season })) {
    if (!(x.points > 0)) continue;
    points.set(keyOf(x.region, x.name), [++n, (seenPts[x.region] = (seenPts[x.region] || 0) + 1)]);
  }
  const out = {}, wanted = new Set(members.filter((m) => m.club || m.stackName).map((m) => keyOf(m.region || r.region, m.club || m.stackName)));
  if (r.club || r.teamName) wanted.add(keyOf(r.region, r.club || r.teamName));
  for (const key of wanted) {
    const p = place.get(key);
    if (!p) continue;
    const pts = points.get(key) || [null, null];
    out[key] = [p[0], p[1], pts[0], pts[1], Math.round(teams.get(key).ovr)];
  }
  return { teams: order.length, of: out };
}

module.exports = { ranks, collect, keyOf };
