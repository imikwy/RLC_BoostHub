"use strict";

/**
 * How the RLCS was played, season by season, written by hand from the rules of each season: which events a region had,
 * their stages, and who goes where. Dates, prize money, points, line-ups and results come from the event pages (read.js);
 * scripts/rlcs-history.js puts both together.
 *
 * An event: { key, page, region, kind, name, div?, stages, field, slots?, title?, points? }
 *   key     its name inside a season; "{r}" stands for the region
 *   kind    "open" (a regional title), "major", "worlds", "lcq" (a qualifier: no title)
 *   field   who plays, in the order they are seeded:
 *             { from, take, skip }     the places of an earlier event of this season
 *             { last, take, skip }     the places of an event of the season before
 *             { points, take, skip }   the ranking over these events (keys, "*" at the end = all that start like that)
 *             { best: n }              the n strongest clubs of the region that are not in yet
 *             { open: n }              everybody else in the region, up to n clubs in all
 *             { invited: n }           clubs with a place of their own (the partner clubs of 2027)
 *   slots   an international event: { points | from } per region, how many is counted from the event's real line-ups
 *
 * A stage: { t, adv, ... }
 *   t       "rr" (everybody plays everybody), "swiss" (three wins or three losses), "gsl" (groups of 4 or 8),
 *           "se" / "de" (single / double elimination), "page" (the best two wait in the semi-finals),
 *           "hybrid" (the best four may lose once before the semi-finals)
 *   adv     how many go on; groups: how many groups; direct: the best seeds skip this stage
 *   bo      best of; late: from the semi-finals on (double elimination: the last four of each bracket); final
 *   all     every game is played; sets: a match is best of three such series ("all" or "final")
 *   lower   the last seeds start in the lower bracket; reset: the grand final may be played twice; third: a match for it
 */

const rr = (adv, o) => ({ t: "rr", adv, bo: 5, ...o });
const swiss = (adv, o) => ({ t: "swiss", adv, bo: 5, ...o });
const gsl = (adv, o) => ({ t: "gsl", adv, bo: 5, ...o });
const de = (adv, o) => ({ t: "de", adv, bo: 5, ...o });
const se = (o) => ({ t: "se", adv: 1, bo: 7, ...o });
const page = (o) => ({ t: "page", adv: 1, bo: 7, ...o });
const hybrid = (o) => ({ t: "hybrid", adv: 1, bo: 7, ...o });

const FINALS = de(1, { late: 7, reset: true });
const R = { eu: "Europe", na: "North America", oce: "Oceania", sam: "South America", mena: "Middle East and North Africa", apac: "Asia-Pacific", apacn: "Asia-Pacific North", apacs: "Asia-Pacific South", ssa: "Sub-Saharan Africa" };

/** the same event for several regions */
const each = (regions, make) =>
  regions.flatMap((r) =>
    []
      .concat(make(r, R[r]))
      .filter(Boolean)
      .map((e) => JSON.parse(JSON.stringify({ region: r, ...e }).replaceAll("{r}", r)))
  );
const world = (e) => ({ region: "world", ...e });

// ---------------------------------------------------------------- 2016 to 2020: league play

const LEAGUE = (n) => ({ key: "{r}/league", kind: "open", div: "rlcs", name: `RLCS Season ${n}` });
const oceania = (n, o = {}) =>
  each(["oce"], (r, w) => [
    ...(o.two
      ? [1, 2].map((k) => ({ key: `{r}/qualifier-${k}`, page: `${w}/Qualifier ${k}`, kind: "lcq", name: `Oceania Qualifier ${k}`, stages: [de(3, { bo: 3 })], field: [{ open: 32 }] }))
      : [{ key: "{r}/qualifier-1", page: o.q || `${w}/Qualifier`, kind: "lcq", name: "Oceania Qualifier", stages: [de(n === 3 ? 8 : 6, { bo: 5 })], field: [{ open: 16 }] }]),
    {
      key: "{r}/league",
      page: `${w}/League Play`,
      kind: "lcq",
      div: "rlcs",
      name: "Oceania League Play",
      stages: [rr(1)],
      field: n === 3 ? [{ from: "{r}/qualifier-1", take: 8 }] : o.two ? [{ last: "{r}/final", take: 2 }, { from: "{r}/qualifier-1", take: 3 }, { from: "{r}/qualifier-2", take: 3 }] : [{ last: "{r}/final", take: 2 }, { from: "{r}/qualifier-1", take: 6 }],
    },
    { key: "{r}/final", page: w, kind: "open", div: "rlcs", name: `RLCS Season ${n} Oceania`, stages: [de(1, { bo: n < 5 ? 5 : 7, final: 7 })], field: [{ from: "{r}/league", take: 4 }] },
  ]);
const southAmerica = (n) =>
  each(["sam"], (r, w) => [
    ...[1, 2, 3, 4].map((k) => ({ key: `{r}/qualifier-${k}`, page: `${w}/Qualifier ${k}`, kind: "lcq", name: `South America Qualifier ${k}`, stages: [de(4, { bo: 3 })], field: [{ open: 32 }] })),
    { key: "{r}/play-in", page: `${w}/Play-In`, kind: "lcq", name: "South America Play-In", stages: n === 7 ? [rr(8, { groups: 4 })] : [rr(4, { groups: 4 }), de(2)], field: [1, 2, 3, 4].map((k) => ({ from: `{r}/qualifier-${k}`, take: 4 })) },
    {
      key: "{r}/league",
      page: w,
      kind: "open",
      div: "rlcs",
      name: `RLCS Season ${n} South America`,
      stages: n === 7 ? [rr(6), de(1, { bo: 7 })] : [rr(6), de(1, { bo: 7, lower: 4 })],
      field: n === 7 ? [{ from: "{r}/play-in", take: 8 }] : [{ last: "{r}/league", take: 6 }, { from: "{r}/play-in", take: 2 }],
    },
  ]);
/** the league of Europe and North America with the Rival Series under it, Seasons 4 to 9 */
function twoLeagues(n) {
  const big = n >= 8; // ten in the Rival Series, its best two go up at once
  const ten = n === 9; // ten in the RLCS as well
  return each(["eu", "na"], (r, w) => [
    { key: "{r}/play-in", page: `${w}/Play-In`, kind: "lcq", name: `${w} Play-In`, stages: [de(n === 4 ? 16 : big ? 6 : 4, { bo: 5 })], field: [{ open: 64 }] },
    {
      ...LEAGUE(n),
      name: `RLCS Season ${n} ${w}`,
      page: w,
      stages: [rr(6), n < 7 ? { ...se({ third: true }), bo: 7 } : page()],
      field:
        n === 4
          ? [{ last: "{r}/league", take: 2 }, { from: "{r}/play-in", take: 6 }]
          : ten
            ? [{ last: "{r}/league", take: 6 }, { last: "{r}/rivals", take: 2 }, { last: "{r}/promotion", take: 2 }]
            : [{ last: "{r}/league", take: 6 }, { last: "{r}/promotion", take: 2 }],
    },
    {
      key: "{r}/rivals",
      page: `${w}/Rocket League Rival Series`,
      kind: "open",
      div: "rlrs",
      name: `Rival Series Season ${n} ${w}`,
      stages: n === 8 ? [rr(4), page({ adv: 2 })] : [rr(1)],
      field:
        n === 4
          ? [{ from: "{r}/play-in", skip: 6, take: 8 }]
          : n === 9
            ? [{ last: "{r}/promotion", skip: 2, take: 2 }, { last: "{r}/rivals", skip: 4, take: 2 }, { from: "{r}/play-in", take: 6 }]
            : [{ last: "{r}/promotion", skip: 2, take: 2 }, { last: "{r}/rivals", skip: 2, take: 2 }, { from: "{r}/play-in", take: big ? 6 : 4 }],
    },
    {
      key: "{r}/promotion",
      page: `${w}/Promotion Playoffs`,
      kind: "lcq",
      name: `${w} Promotion Playoffs`,
      stages: [de(2, { bo: 7 })],
      field: n === 9 ? [{ from: "{r}/league", skip: 7, take: 2 }, { from: "{r}/rivals", skip: 1, take: 2 }] : [{ from: "{r}/league", skip: 6, take: 2 }, { from: "{r}/rivals", skip: n === 8 ? 2 : 0, take: 2 }],
    },
  ]);
}
const champions = (n, stages, sources) => world({ key: "worlds", page: "", kind: "worlds", name: `RLCS Season ${n} World Championship`, stages, slots: sources });
const LAST_FOUR = { eu: { from: "eu/league" }, na: { from: "na/league" } };

// ---------------------------------------------------------------- 2020/21: Season X

const SPLIT = ["fall", "winter", "spring"];
const NAME = { fall: "Fall", winter: "Winter", spring: "Spring" };
function seasonX() {
  const big = ["eu", "na"];
  const out = [];
  for (const [i, s] of SPLIT.entries()) {
    const S = NAME[s];
    const before = i ? SPLIT.slice(0, i).map((x) => `{r}/${x}*`) : null;
    for (const k of [1, 2, 3])
      out.push(
        ...each(["eu", "na", "oce", ...(s === "fall" || k < 3 ? ["sam"] : [])], (r, w) => {
          if (r === "sam" && k === 3) return null;
          const key = `{r}/${s}-${k}`;
          const main = { key, page: `${S}/${w}/${k}`, kind: "open", name: `${S} Regional ${k} ${w}`, points: true };
          const held = k > 1 ? [{ points: [`{r}/${s}*`], take: 0 }] : before ? [{ points: before, take: 0 }] : null;
          if (big.includes(r)) {
            const q = { key: `{r}/${s}-${k}-q`, page: `${S}/${w}/${k}/Closed Qualifier`, kind: "lcq", name: `${S} Regional ${k} ${w} Qualifier`, stages: [de(s === "winter" ? 12 : 8)], field: [{ open: 64 }] };
            if (s === "fall")
              return [q, { ...main, stages: [swiss(16, { groups: 2 }), swiss(8), se({ bo: 5, late: 7 })], field: [...(k > 1 ? [{ from: `{r}/${s}-${k - 1}`, take: 24 }] : [{ last: "{r}/league", take: 10 }, { last: "{r}/rivals", take: 6 }, { best: 8 }]), { from: q.key, take: 8 }] }];
            const n = s === "winter" ? 12 : 12;
            return [q, { ...main, stages: s === "winter" ? [de(1, { late: 7, reset: true })] : [rr(16, { groups: 4 }), de(8, { lower: 8 }), se()], field: [{ ...held[0], take: n }, { from: q.key, take: s === "winter" ? 12 : 8 }] }];
          }
          if (r === "oce") {
            const q = { key: `{r}/${s}-${k}-q`, page: `${S}/${w}/${k}/Open Qualifier`, kind: "lcq", name: `${S} Regional ${k} ${w} Qualifier`, stages: [de(s === "spring" ? 8 : 24, { bo: 3 })], field: [{ open: 40 }] };
            const stages = s === "fall" ? [de(16, { groups: 8 }), swiss(8), se({ bo: 5, late: 7 })] : s === "winter" ? [rr(16, { groups: 4 }), swiss(8), se()] : [rr(16, { groups: 4 }), de(8, { lower: 8 }), se()];
            return [q, { ...main, stages, field: [held ? { ...held[0], take: s === "spring" ? 12 : 8 } : { best: 8 }, { from: q.key, take: s === "spring" ? 8 : 24 }] }];
          }
          const stages = s === "fall" ? [swiss(8), se({ bo: 5, late: 7 })] : s === "winter" ? [rr(8, { groups: 4 }), se()] : [rr(12, { groups: 4 }), de(1, { bo: 7, lower: 8 })];
          return [{ ...main, stages, field: [...(held ? [{ ...held[0], take: 8 }] : [{ best: 4 }]), { open: 16 }] }];
        })
      );
    out.push(
      ...each(["eu", "na", "oce", "sam"], (r, w) => ({
        key: `{r}/${s}-major`,
        page: `${S}/${w}`,
        kind: "major",
        name: `${S} Major ${w}`,
        points: true,
        stages: s === "fall" ? [swiss(8), se({ bo: 5, late: 7 })] : s === "winter" ? [de(1, { late: 7, reset: true })] : [rr(8, { groups: 2 }), se()],
        field: [{ points: [`{r}/${s}*`, ...(r === "eu" || r === "na" ? [`{r}/grid-${s}*`] : [])], take: s === "fall" ? 16 : s === "winter" ? 12 : 10 }],
      }))
    );
  }
  // The Grid: weekly in autumn, four times in winter, a league in spring
  const grid = (s, k, extra) => each(big, (r, w) => ({ key: `{r}/grid-${s}${k ? "-" + k : ""}`, kind: "lcq", name: `The Grid ${NAME[s]}${k ? " Week " + k : ""} ${w}`, page: `${NAME[s]}/${w}/The Grid${k ? "/Week " + k : ""}`, points: true, ...extra }));
  for (let k = 1; k <= 9; k++) out.push(...grid("fall", k, { stages: [de(8, { groups: 4 }), se({ bo: 5, late: 7 })], field: [k > 1 ? { points: ["{r}/fall*", "{r}/grid-fall*"], take: 12 } : { best: 12 }, { open: 16 }] }));
  for (let k = 1; k <= 4; k++) out.push(...grid("winter", k, { stages: [rr(16, { groups: 4 }), se({ bo: 5, late: 7 })], field: [{ points: ["{r}/fall*", "{r}/winter*", "{r}/grid*"], take: 12 }, { open: 16 }] }));
  out.push(...grid("spring", 0, { stages: [rr(6), page()], field: [{ points: ["{r}/winter*", "{r}/grid-winter*"], take: 12 }, { open: 16 }] }));
  out.push(...each(["eu", "na"], (r, w) => ({ key: "{r}/championship", page: `Championships/${w}`, kind: "worlds", name: `Season X Championship ${w}`, stages: [page({ bo: 5, late: 7, sets: "all" })], field: [{ points: ["{r}/*"], take: 6 }] })));
  out.push(...each(["oce", "sam"], (r, w) => ({ key: "{r}/championship", page: `Championships/${w}`, kind: "worlds", name: `Season X Championship ${w}`, stages: [se({ sets: "final" })], field: [{ points: ["{r}/*"], take: 2 }] })));
  return out;
}

// ---------------------------------------------------------------- 2021/22 and 2022/23: three splits, three Majors

const SPLIT_STAGES = {
  fall: (sets) => [swiss(8), se(sets ? { sets: "final" } : {})],
  winter: [rr(12, { groups: 4 }), de(1, { bo: 7, lower: 8, reset: true })],
  spring: [de(1, { late: 7, reset: true })],
};
const WORLDS_24 = [swiss(8, { bo: 7, direct: 8 }), de(8, { bo: 7, groups: 2 }), se()];
function season2022() {
  const four = ["eu", "na", "oce", "sam"];
  const all = [...four, "mena", "apacn", "apacs", "ssa"];
  const out = [];
  SPLIT.forEach((s, i) => {
    const S = NAME[s];
    const stages = s === "fall" ? SPLIT_STAGES.fall(true) : SPLIT_STAGES[s];
    for (const k of [1, 2, 3])
      out.push(
        ...each(all, (r, w) => {
          const first = s === "fall" && k === 1;
          const invite = first && four.includes(r);
          const q = { key: `{r}/${s}-${k}-q`, page: `${S}/${w}/${k}/Closed Qualifier`, kind: "lcq", name: `${S} Regional ${k} ${w} Qualifier` };
          const prev = k > 1 ? { from: `{r}/${s}-${k - 1}`, take: 8 } : first ? { best: 8 } : { points: [`{r}/${SPLIT[i - 1]}*`], take: 8 };
          const lost = k > 1 ? { from: `{r}/${s}-${k - 1}`, skip: 8, take: 8 } : first ? null : { points: [`{r}/${SPLIT[i - 1]}*`], skip: 8, take: 8 };
          const closed = first && !invite ? { ...q, stages: [de(16)], field: [{ open: 32 }] } : { ...q, stages: [de(lost ? 8 : 16, lost ? { direct: 8, bo: 3 } : { bo: 3 }), swiss(8)], field: [lost, { open: 48 }].filter(Boolean) };
          return [
            invite ? { key: "{r}/fall-1-i", page: `${S}/${w}/1/Invitational Qualifier`, kind: "lcq", name: `Fall Regional 1 ${w} Invitational Qualifier`, stages: [swiss(8)], field: [{ best: 16 }] } : null,
            closed,
            { key: `{r}/${s}-${k}`, page: `${S}/${w}/${k}`, kind: "open", name: `${S} Regional ${k} ${w}`, points: true, stages, field: [first ? (invite ? { from: "{r}/fall-1-i", take: 8 } : { from: q.key, take: 16 }) : prev, first && !invite ? null : { from: q.key, take: 8 }].filter(Boolean) },
          ];
        })
      );
    out.push({ key: `apac/${s}-q`, page: `${S}/Asia-Pacific Qualifier`, region: "apac", kind: "lcq", name: `${S} Major Asia-Pacific Qualifier`, stages: [de(1, { bo: s === "spring" ? 7 : 5 })], field: [{ points: [`apacn/${s}*`], take: 2 }, { points: [`apacs/${s}*`], take: 2 }] });
    out.push(world({ key: `${s}-major`, page: S, kind: "major", name: `${S} Major`, points: true, stages, slots: { ...Object.fromEntries([...four, "mena", "ssa"].map((r) => [r, { points: [`${r}/${s}*`] }])), apac: { from: `apac/${s}-q` } } }));
  });
  out.push(world({ key: "worlds", page: "", kind: "worlds", name: "RLCS 2021/22 World Championship", stages: WORLDS_24, slots: Object.fromEntries([...four, "mena", "apacn", "apacs", "ssa"].map((r) => [r, { points: [`${r}/*`, "*-major"] }])) }));
  return out;
}
function season2023() {
  const all = ["eu", "na", "oce", "sam", "mena", "apac", "ssa"];
  const out = [];
  const winter = [rr(12, { groups: 4 }), se({ bo: 5, late: 7 })];
  SPLIT.forEach((s, i) => {
    const S = NAME[s];
    const stages = s === "fall" ? SPLIT_STAGES.fall(false) : s === "winter" ? winter : SPLIT_STAGES.spring;
    out.push(
      ...each(all, (r, w) => {
        const P = `${S}/${w}`;
        const top = i ? { points: [`{r}/${SPLIT[i - 1]}*`], take: 8 } : { from: "{r}/fall-top", take: 8 };
        const next = i ? { points: [`{r}/${SPLIT[i - 1]}*`], skip: 8, take: 8 } : { from: "{r}/fall-top", skip: 8, take: 8 };
        const ev = (id, word, prev, rest) => [
          { key: `{r}/${s}-${id}-oq`, page: `${P}/${word}/Open Qualifier`, kind: "lcq", name: `${S} ${word} ${w} Open Qualifier`, stages: [de(8)], field: [{ open: 32 }] },
          { key: `{r}/${s}-${id}-q`, page: `${P}/${word}/Closed Qualifier`, kind: "lcq", name: `${S} ${word} ${w} Closed Qualifier`, stages: [swiss(8)], field: [rest, { from: `{r}/${s}-${id}-oq`, take: 8 }] },
          { key: `{r}/${s}-${id}`, page: `${P}/${word}`, kind: "open", name: `${S} ${word} ${w}`, points: true, stages, field: [prev, { from: `{r}/${s}-${id}-q`, take: 8 }] },
        ];
        return [
          i ? null : { key: "{r}/fall-top", page: `${P}/Open/Top 16 Qualifier`, kind: "lcq", name: `Fall Open ${w} Top 16 Qualifier`, stages: [swiss(8)], field: [{ best: 16 }] },
          ...ev("open", "Open", top, next),
          ...ev("cup", "Cup", { from: `{r}/${s}-open`, take: 8 }, { from: `{r}/${s}-open`, skip: 8, take: 8 }),
          { key: `{r}/${s}-inv`, page: `${P}/Invitational`, kind: "open", name: `${S} Invitational ${w}`, points: true, stages, field: [{ points: [`{r}/${s}*`], take: 16 }] },
        ];
      })
    );
    out.push(world({ key: `${s}-major`, page: S, kind: "major", name: `${S} Major`, points: true, stages, slots: Object.fromEntries(all.map((r) => [r, { points: [`${r}/${s}*`] }])) }));
  });
  out.push(world({ key: "worlds", page: "", kind: "worlds", name: "RLCS 2022/23 World Championship", stages: WORLDS_24, slots: Object.fromEntries(all.map((r) => [r, { points: [`${r}/*`, "*-major"] }])) }));
  return out;
}

// ---------------------------------------------------------------- since 2024: six Opens, two Majors

const ALL = ["eu", "na", "mena", "sam", "oce", "apac", "ssa"];
const OPEN_2025 = (r, k) => [de(k === 1 ? 32 : 24, { bo: 3, ...(k === 1 ? {} : { direct: 8 }) }), swiss(16, { groups: 2 }), gsl(8, { groups: 2 }), hybrid()];
function twoMajors(year, majors) {
  const out = [];
  majors.forEach(([id, dir], m) => {
    for (const k of [1, 2, 3]) {
      const n = m * 3 + k;
      out.push(
        ...each(ALL, (r, w) => ({
          key: `{r}/open-${n}`,
          page: year === 2024 ? `${dir}/${w}/Open Qualifier ${n}` : `${dir}/${w}/Open ${n}`,
          kind: "open",
          name: year === 2024 ? `Open Qualifier ${n} ${w}` : `Open ${n} ${w}`,
          points: true,
          split: m + 1,
          stages: year === 2024 ? [de(16, { bo: 3 }), swiss(8), se()] : OPEN_2025(r, k),
          field: [year !== 2024 && k > 1 ? { points: opens(m, k - 1), take: 8 } : null, { open: 64 }].filter(Boolean),
        }))
      );
    }
    out.push(
      world({
        key: id,
        page: dir,
        kind: "major",
        name: `${dir}${year === 2024 ? "" : ""}`,
        points: true,
        split: m + 1,
        stages: year === 2024 ? [swiss(8), se()] : year === 2025 ? [swiss(8), hybrid()] : m === 0 ? [rr(8, { groups: 4 }), hybrid()] : [rr(12, { groups: 4 }), hybrid({ size: 12 })],
        slots: { ...Object.fromEntries(ALL.map((r) => [r, { points: [1, 2, 3].map((k) => `${r}/open-${m * 3 + k}`) }])), ...(year === 2026 && m === 0 ? { "*": { from: "kick-off", take: 1 } } : {}) },
      })
    );
  });
  const lcq = ["eu", "na", "mena", "sam"];
  if (year !== 2024) out.push(...each(lcq, (r, w) => ({ key: "{r}/lcq", page: `Last Chance Qualifier/${w}`, kind: "lcq", name: `Last Chance Qualifier ${w}`, stages: OPEN_2025(r, 1), field: [{ open: 64 }] })));
  if (year === 2026) {
    const place = (r, skip) => ({ from: `${r}/open-1`, skip, take: 1 });
    out.push(world({ key: "kick-off", page: "Kick-Off Weekend", kind: "lcq", name: "Kick-Off Weekend", stages: [{ ...se({ adv: 2, bo: 5 }), direct: 4 }, { ...se({ adv: 2, bo: 5 }), direct: 2 }, se()], field: [place("na", 0), place("eu", 0), place("na", 1), place("eu", 1), place("mena", 0), place("sam", 0), place("oce", 0), place("apac", 0)] }));
  }
  const table = Object.fromEntries(ALL.map((r) => [r, { points: [`${r}/open*`, ...majors.map((x) => x[0])], ...(year !== 2024 && lcq.includes(r) ? { and: { from: `${r}/lcq`, take: 1 } } : {}) }]));
  const playoffs = year === 2024 ? [swiss(8), hybrid()] : year === 2025 ? [gsl(4, { direct: 12 }), gsl(8, { groups: 2 }), hybrid()] : [gsl(4, { direct: 12 }), rr(12, { groups: 4 }), hybrid({ size: 12 })];
  out.push(world({ key: "worlds", page: "", kind: "worlds", name: `RLCS ${year} World Championship`, stages: playoffs, slots: table }));
  return out;
}
const opens = (m, upTo) => Array.from({ length: upTo }, (_, i) => `{r}/open-${m * 3 + i + 1}`);

const PLAN = {
  1: () => [
    ...each(["eu", "na"], (r, w) => [
      { key: "{r}/open-1", page: `${w}/Qualifier 1/Open`, kind: "lcq", name: `${w} Open Qualifier 1`, stages: [de(8, { bo: 3 })], field: [{ open: 64 }] },
      { key: "{r}/qualifier-1", page: `${w}/Qualifier 1`, kind: "open", name: `RLCS Season 1 ${w} Qualifier 1`, points: true, stages: [rr(4, { all: true }), se()], field: [{ from: "{r}/open-1", take: 8 }] },
      { key: "{r}/open-2", page: `${w}/Qualifier 2/Open`, kind: "lcq", name: `${w} Open Qualifier 2`, stages: [de(6, { bo: 3 })], field: [{ open: 64 }] },
      { key: "{r}/qualifier-2", page: `${w}/Qualifier 2`, kind: "open", name: `RLCS Season 1 ${w} Qualifier 2`, points: true, stages: [rr(4, { all: true }), se()], field: [{ from: "{r}/qualifier-1", take: 2 }, { from: "{r}/open-2", take: 6 }] },
    ]),
    champions(1, [FINALS], { eu: { points: ["eu/*"] }, na: { points: ["na/*"] } }),
  ],
  2: () => [
    ...each(["eu", "na"], (r, w) => [
      { key: "{r}/qualifier", page: `${w}/Qualifier`, kind: "lcq", name: `${w} Open Qualifier`, stages: [de(8, { bo: 3 })], field: [{ open: 64 }] },
      { ...LEAGUE(2), name: `RLCS Season 2 ${w}`, page: w, stages: [rr(6), de(2, { direct: 2 }), se()], field: [{ from: "{r}/qualifier", take: 8 }] },
    ]),
    champions(2, [FINALS], LAST_FOUR),
  ],
  3: () => [
    ...each(["eu", "na"], (r, w) => [
      { key: "{r}/qualifier", page: `${w}/Qualifier`, kind: "lcq", name: `${w} Open Qualifier`, stages: [de(8, { bo: 3 })], field: [{ open: 64 }] },
      { ...LEAGUE(3), name: `RLCS Season 3 ${w}`, page: w, stages: [rr(6), de(2, { direct: 2 }), se()], field: [{ from: "{r}/qualifier", take: 8 }] },
    ]),
    ...oceania(3),
    // (two American guest teams of the finals weekend were not in the bracket)
    champions(3, [FINALS], { eu: { from: "eu/league", take: 4 }, na: { from: "na/league", take: 4 }, oce: { from: "oce/final", take: 2 } }),
  ],
  4: () => [...twoLeagues(4), ...oceania(4), champions(4, [FINALS], { ...LAST_FOUR, oce: { from: "oce/final" } })],
  5: () => [...twoLeagues(5), ...oceania(5), champions(5, [FINALS], { ...LAST_FOUR, oce: { from: "oce/final" } })],
  6: () => [...twoLeagues(6), ...oceania(6, { q: "Oceania/Qualifier/Play-In" }), champions(6, [FINALS], { ...LAST_FOUR, oce: { from: "oce/final" } })],
  7: () => [...twoLeagues(7), ...oceania(7, { two: true }), ...southAmerica(7), champions(7, [rr(8, { groups: 4 }), se({ bo: 5, late: 7 })], { ...LAST_FOUR, oce: { from: "oce/final" }, sam: { from: "sam/league" } })],
  8: () => [...twoLeagues(8), ...oceania(8, { two: true }), ...southAmerica(8), champions(8, [de(6, { groups: 2 }), se()], { ...LAST_FOUR, oce: { from: "oce/final" }, sam: { from: "sam/league" } })],
  // (the World Championship of Season 9 was called off in March 2020)
  9: () => [...twoLeagues(9), ...oceania(9, { two: true }), ...southAmerica(9)],
  X: seasonX,
  2022: season2022,
  2023: season2023,
  2024: () => twoMajors(2024, [["major-1", "Major 1"], ["major-2", "Major 2"]]),
  2025: () => twoMajors(2025, [["birmingham", "Birmingham Major"], ["raleigh", "Raleigh Major"]]),
  2026: () => twoMajors(2026, [["boston", "Boston Major"], ["paris", "Paris Major"]]),
  2027: () => [
    ...each(["eu", "na", "mena", "sam"], (r, w) => ({ key: "{r}/kick-off", page: `Kick-Off/${w}`, kind: "lcq", name: `Kick-Off Open Qualifier ${w}`, stages: OPEN_2025(r, 1), field: [{ open: 64 }] })),
    world({ key: "kick-off", page: "Kick-Off", kind: "major", name: "Club Championship Kick-Off", points: true, stages: [de(1, { late: 7 })], field: [{ invited: 20 }, ...["eu", "na", "mena", "sam"].map((r) => ({ from: `${r}/kick-off`, take: 1 }))] }),
  ],
};

module.exports = { PLAN, REGION_NAMES: R };
