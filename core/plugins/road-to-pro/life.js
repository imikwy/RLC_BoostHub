"use strict";
const { seeded, addDays, daysBetween } = require("./logic");
const Career = require("./career");
const Circuit = require("./circuit");
const roles = ["Pressure", "Support", "Anchor"];
const slots = ["Morning", "Afternoon", "Evening"];
const key = (p) => (p.id != null ? "p" + p.id : "n:" + p.name);
const clamp = (n) => Math.max(0, Math.min(100, n));
function init(r) {
  return (r.life ||= {
    energy: 100,
    tilt: 0,
    role: "Support",
    links: {},
    units: {},
    notes: [],
    scouts: [],
    rivals: {},
    slots: [],
    market: [],
    ledger: [],
    portfolio: [],
    version: 0,
  });
}
function style(name) {
  const rand = seeded("style:" + name);
  return {
    role: roles[Math.floor(rand() * 3)],
    slot: slots[Math.floor(rand() * 3)],
    goal: rand() < 0.5 ? "Top 100 in doubles" : "Find a consistent trio",
  };
}
/** what a player is after, from his real place on the ladder: `door` = the doubles ratings of places 100 and 150 */
function goalOf(m, door) {
  const two = m.mmr2 || m.mmr || 0;
  if (door && two < door.in && two >= door.near) return "Top 100 in doubles";
  if ((m.mmr1 || 0) >= two * 0.85) return "Climb in duels";
  return "Find a consistent trio";
}
function doorOf(members) {
  const all = members.map((m) => m.mmr2 || m.mmr || 0).sort((a, b) => b - a);
  return all.length > 150 ? { in: all[99], near: all[149] } : null;
}
/** who is looking for a team today: free players around your rating, five of them */
function fillMarket(r, members, date, door = doorOf(members)) {
  const l = init(r);
  l.marketDay = date;
  const local = members.filter(
    (m) =>
      m.region === r.region.toLowerCase() &&
      !m.club &&
      !m.stackName &&
      m.name !== r.name &&
      !r.stack.includes(m.name) &&
      !r.humans?.includes(m.name) &&
      Math.abs(m.mmr - r.mmr) < 280,
  );
  // the ones around your own rating first: the window below moves through these, not through the whole region
  const far = (m) => Math.abs((m.mmr2 || m.mmr) - (r.mmr2 || r.mmr));
  local.sort((a, b) => far(a) - far(b) || (a.name < b.name ? -1 : 1));
  local.length = Math.min(local.length, 48);
  const rng = seeded("market:" + date + r.region);
  const start = Math.floor(rng() * local.length);
  l.market = local
    .slice(start)
    .concat(local.slice(0, start))
    .slice(0, 12)
    .map((m) => ({ name: m.name, playerId: m.playerId, mmr: m.mmr, mmr2: m.mmr2, mmr3: m.mmr3, mmr1: m.mmr1, ...style(m.name), goal: goalOf(m, door) }))
    .sort(
      (a, b) =>
        Number(b.role === l.listing?.role) - Number(a.role === l.listing?.role) ||
        Math.abs(a.mmr - r.mmr) - Math.abs(b.mmr - r.mmr),
    )
    .slice(0, 5);
}
function unit(players) {
  return players.map(key).sort().join("/");
}
function note(r, text, ref = null) {
  const l = init(r);
  l.notes.unshift({ date: r.day, text, ref });
  l.notes.splice(60);
}
function credit(r, id, amount, reason) {
  const l = init(r);
  if (l.ledger.some((x) => x.id === id)) return;
  r.cash = (r.cash || 0) + amount;
  l.ledger.unshift({ id, date: r.day, amount, reason });
  l.ledger.splice(100);
}
function training(r, players, won, weight = 1) {
  const l = init(r);
  const names = new Set(players.map((x) => x.name));
  for (const p of players) {
    const link = (l.links[key(p)] ||= { name: p.name, played: 0, wins: 0, trust: 50 });
    if (!weight) continue;
    if(weight===1){link.played++;link.wins += Number(won);}
    else link.practices=(link.practices||0)+1;
    link.last = r.day;
    link.trust = clamp(link.trust + (won ? 2 : 1) * weight);
  }
  if (names.size === 2) {
    const k = unit(players);
    l.units[k] = Math.min(20, cohesion(l,k,r.day) + weight);
    (l.lastTogether ||= {})[k]=r.day;
  }
  if (r.stack.length && r.stack.every((n) => names.has(n))) r.chem = clamp((r.chem ?? 50) + (won ? 2 : 1));
}
function cohesion(l,k,day){
  const ago=l.lastTogether?.[k]?Math.max(0,daysBetween(l.lastTogether[k],day)):0;
  return (l.units[k] || 0)*Math.max(.25,1-Math.max(0,ago-14)/90);
}
function performance(r, players, opponent) {
  const l = init(r);
  const roleSet = new Set([l.role, ...players.map((x) => style(x.name).role)]);
  const chemistry = players.reduce((n, x) => n + Math.min(7, (l.links[key(x)]?.played || 0) / 2), 0);
  return Math.round(
    chemistry +
      cohesion(l,unit(players),r.day) +
      (roleSet.size - players.length - 1) * 12 -
      Math.max(0, 40 - l.energy) -
      l.tilt * 4 -
      (l.rust || 0) * 4 +
      (l.prepared?.name === opponent && l.prepared.until >= r.day ? 22 : 0),
  );
}
function played(r, kind, won, players = [], ref) {
  const l = init(r);
  l.energy = clamp(l.energy - ({ Ranked: 6, RLCS: 7 }[kind] || 14));
  l.tilt = won ? Math.max(0, l.tilt - 2) : Math.min(5, l.tilt + 1);
  l.rust = Math.max(0, (l.rust || 0) - 1);
  l.last = r.day;
  training(r, players, won);
  // said once, when it begins: after every game of a tired week the story was nothing but this line
  const tired = l.energy <= 30 || l.tilt >= 3;
  if (tired && !l.tired) note(r, "Fatigue or tilt is affecting simulated form. A break is available.", ref);
  l.tired = tired;
}
function finish(r, en, champion, placement) {
  const e = en.event,
    l = init(r);
  const id = e.id;
  const core = unit(en.roster || []);
  l.scouts.unshift({
    id,
    core,
    title: e.title,
    date: r.day,
    placement,
    mode: e.mode,
    wins: en.rounds.filter((x) => x.won).length,
    games: en.rounds.length,
  });
  l.scouts.splice(24);
  note(r, e.title + " · " + (champion ? "Champion" : "Top " + placement), id);
  if (l.referral && en.roster?.some((x) => x.name === l.referral.name)) l.referral.wins += en.rounds.filter((x) => x.won).length;
  if (r.club) l.clubForm = clamp((l.clubForm ?? 50) + (champion ? 12 : placement <= 4 ? 6 : -4));
  const org = r.orgSigned;
  if (
    org &&
    !org.paid &&
    e.mode === 3 &&
    (!org.until || org.until >= r.day) &&
    (!org.core || org.core === core) &&
    (org.level === "entry"
      ? e.tier !== "G" && placement <= 32
      : e.kind === "open" && placement <= ({ mid: 32, high: 16, top: 8 }[org.level] || 8))
  ) {
    credit(r, "bonus:" + org.id + ":" + org.date, Number(org.bonus) || 0, org.name + " · " + org.goal);
    org.paid = id;
    note(r, org.name + " paid the performance bonus", id);
  }
  if (l.sponsor && !l.sponsor.paid && l.sponsor.until >= r.day && e.mode === 3) {
    l.sponsor.paid = id;
    credit(r, "partner:" + id, 200, "Independent partner appearance");
  }
}
function day(r, state, members, events) {
  const l = init(r),
    date = r.day;
  if (l.day === date) return;
  l.day = date;
  l.slots = [];
  for(const [id,window] of Object.entries(r.permitDates||{})) if(window.end<date && !r.entries[id]){
    for(const pid of r.permits[id]||[]) delete r.permitParents[id+"|"+pid];
    delete r.permits[id];delete r.permitDates[id];
  }
  l.energy = clamp(l.energy + 38);
  l.tilt = Math.max(0, l.tilt - 3);
  if (l.last && daysBetween(l.last, date) >= 14) l.rust = Math.min(6, (l.rust || 0) + 1);
  if (l.rumor?.until < date) {
    note(r, "Interest expired · " + l.rumor.text);
    l.rumor = null;
  }
  if (l.captain && !r.stack.includes(l.captain)) l.captain = null;
  if (l.charter && l.charter.deadline <= date) {
    if (l.charter.done < l.charter.sessions) {
      r.chem = clamp(r.chem - 5);
      note(r, "Missed weekly practice commitment · chemistry −5");
    }
    l.charter.done = 0;
    l.charter.deadline = addDays(date, 7);
  }
  if (r.dilemma?.expires < date) r.dilemma = null;
  if (r.poach?.expires < date || (r.poach && !r.stack.includes(r.poach.mate))) r.poach = null;
  if (l.review?.until < date) l.review = null;
  if (
    l.review &&
    state.players.some((p) => p.name === l.review.person.name && p.teamId !== -1 && p.teamId !== state.userTeamId)
  ) {
    note(r, l.review.person.name + " took another offer");
    l.review = null;
  }
  if (l.sponsor?.until < date) l.sponsor = null;
  if (l.arrangement?.until < date) l.arrangement = null;
  if (r.orgSigned?.until < date) {
    note(r, r.orgSigned.name + " contract ended · " + (r.orgSigned.paid ? "goal met" : "goal missed"));
    r.teamName = r.orgSigned.previousName || "Independent";
    r.crest = r.orgSigned.previousCrest || null;
    r.orgSigned = null;
    r.orglessRuns = null;
  }
  if (l.listing?.until < date) l.listing = null;
  if (l.booking && !r.stack.includes(l.booking.name)) {
    l.booking = null;
    l.promise = null;
  }
  if (l.booking && l.booking.day <= date) {
    const name = l.booking.name;
    l.arrangement = { name, until: date };
    note(r, name + " is booked for today. Confirm the session before advancing.");
    l.booking = null;
  }
  if (l.promise && l.promise.date < date) {
    const link = l.links[l.promise.key];
    if (link && l.promise.fulfilled !== true) {
      link.trust = clamp(link.trust - 12);
      note(r, "Missed practice with " + link.name + " · trust −12");
    }
    l.promise = null;
  }
  l.busy = [];
  const lock = Object.values(r.entries).filter((x) => x.event.start <= date && x.event.end >= date);
  for (const entry of lock)
    for (const p of entry.roster || []) {
      const m = members.find((x) => x.playerId === p.id);
      l.busy.push(p.id);
      if (m) m.available = false;
    }
  const door = doorOf(members);
  l.goals = {};
  for (const n of r.stack) {
    const m = members.find((x) => x.name === n);
    if (m) l.goals[n] = goalOf(m, door);
  }
  fillMarket(r, members, date, door);
  if (l.listing && !l.review && l.market[0]?.role === l.listing.role && !l.listing.reply) {
    l.listing.reply = l.market[0].name;
    note(r, l.listing.reply + " replied to your " + l.listing.role + " listing");
  }
  if (l.referral && l.referral.until < date) {
    const success = l.referral.wins >= 2;
    r.standing.buzz = clamp((r.standing.buzz || 0) + (success ? 8 : -2));
    note(r, l.referral.name + (success ? " earned a scout follow-up" : " needs more verified results"));
    if (success && !r.poach && !r.humans?.includes(l.referral.name) && r.stack.includes(l.referral.name) && r.poachingEnabled)
      r.poach = { mate: l.referral.name, suitor: "Academy Select", date, expires: addDays(date, 7) };
    l.referral = null;
  }
  if (l.lead && l.lead.until < date) l.lead = null;
  if (l.transfer && l.transfer.date <= date) {
    const { name, suitor } = l.transfer;
    if (r.stack.includes(name) && !Object.values(r.entries).some((en) => en.roster?.some((p) => p.name === name))) {
      r.stack = r.stack.filter((n) => n !== name);
      note(r, name + " left for a trial with " + suitor);
      l.transfer = null;
    } else if (!r.stack.includes(name)) l.transfer = null;
  }
  if (r.club) {
    const team = state.teams.find((x) => x.id === state.userTeamId);
    if (team && team.name !== r.club && !team.rlcFreeAgent) {
      r.club = team.name;
      l.clubForm = 50;
      l.appearances = null;
      note(r, "Moved to " + team.name);
    }
    if (team?.rlcFreeAgent) {
      r.club = null;
      r.officialTeam = false;
      note(r, "Back on the free agent market");
    }
    if (team && !team.rlcFreeAgent) {
      const inLineup = team.lineup?.includes(state.userPlayerId);
      l.rotation = inLineup ? "Starter" : (l.clubForm || 50) >= 65 ? "First reserve" : "Reserve";
      l.clubDays = (l.clubDays || 0) + 1;
      // once a week the coach says where you stand, against the week before
      if (l.clubDays % 7 === 1) l.coach = { date, role: l.rotation, form: l.clubForm ?? 50, change: l.coach ? Math.round((l.clubForm ?? 50) - l.coach.form) : null };
      if (l.appearances?.deadline < date) {
        note(r, l.appearances.count >= 2 ? "Two appearances delivered" : "Minutes promise missed · open to a move");
        if (l.appearances.count < 2) l.openToMove = true;
        l.appearances = null;
      }
    }
  }
  l.version++;
}
function rosterNames(r, state) {
  return r.stack.map((n) => Career.findPlayer(state, r, n) || { name: n });
}
function desk(r, state, events) {
  const l = init(r),
    rows = [];
  const row = (section, text, ...buttons) => rows.push({ section, text, buttons: buttons.filter(Boolean) });
  const btn = (title, type, id) => ({ title, type, id });
  const players = rosterNames(r, state);
  const former = (r.formerStack || []).map((name) => Career.findPlayer(state, r, name)).filter(Boolean);
  for (const p of former)
    row(
      "Chronicle",
      p.name +
        " · " +
        (state.teams.find((t) => t.id === p.teamId)?.name || "Free agent") +
        " · " +
        (l.links[key(p)]?.played || 0) +
        " shared series",
      !l.thanked?.includes(p.id) && btn("Thank teammate", "thanks", p.id),
    );
  const entries = Object.values(r.entries);
  row(
    "Today",
    "Energy " +
      l.energy +
      " · Tilt " +
      l.tilt +
      "/5 · Rust " +
      (l.rust || 0) +
      "/6 · " +
      (3 - l.slots.length) +
      " planning slots",
    btn("Take a break", "rest"),
    btn("Practice", "practice"),
    btn("Change role · " + l.role, "role"),
  );
  row("Today", l.slots.join(" · ") || "Plan your morning, afternoon and evening. Official series take priority.");
  if (l.rust)
    row("Today", "Returning after a break · " + l.rust + " sessions to full sharpness. Choose practice, a mix or a trial.");
  for (const entry of entries.filter((x) => x.event.start <= r.day && x.event.end >= r.day))
    row("Today", entry.event.title + " · " + entry.event.stages[entry.stageIdx] + " · ends " + entry.event.end);
  if (l.booking) row("Today", l.booking.day + " · Ranked with " + l.booking.name);
  if (l.arrangement) row("Today", l.arrangement.name + " is waiting for your session", btn("Join Ranked duo", "confirm"));
  for (const p of players) {
    const link = l.links[key(p)] || {},
      styleInfo = style(p.name);
    const contract = state.teams.find((x) => x.id === p.teamId && x.id !== state.userTeamId);
    if (l.protege === p.id)
      row(
        "Team",
        "Mentoring " + p.name + " · " + (l.mentored || 0) + "/3 training sessions",
        l.mentored >= 3 && !l.referral && btn("Recommend", "recommend", p.name),
      );
    row(
      "Team",
      p.name +
        " · " +
        styleInfo.role +
        " · " +
        styleInfo.slot +
        " · " +
        (l.goals?.[p.name] || styleInfo.goal) +
        " · Trust " +
        (link.trust ?? 50) +
        " · " +
        (link.played || 0) +
        " together" +
        (contract ? " · " + contract.name : ""),
      btn("Book tomorrow", "book", p.name),
      btn("Captain", "captain", p.name),
      btn("Mentor", "mentor", p.name),
    );
    if (contract)
      for (const e of events.filter((e) => e.mode > 1 && !r.permits?.[e.id]?.includes(p.id) && !r.entries[e.id]).slice(0, 6))
        row("Permissions", p.name + " · " + e.title + " · " + e.start, btn("Request release", "permit", e.id + "|" + p.id));
  }
  if (!r.club) {
    row(
      "Team",
      "Captain: " +
        (l.captain || r.name) +
        " · " +
        (l.charter?.label || "Equal shares") +
        " · " +
        (l.charter?.sessions || 1) +
        " practice(s)/week",
      btn("Equal shares", "equal"),
      btn("40/30/30 · 2 practices", "strict"),
    );
    row("Market", "Preferred practice slot · " + (l.preferred || "Evening"), ...slots.map((x) => btn(x, "slot", x)));
    row(
      "Market",
      l.listing ? "Looking for " + l.listing.role + " until " + l.listing.until : "Publish a 7-day listing",
      ...roles.map((role) => btn(role, "list", role)),
    );
    for (const m of l.market)
      row(
        "Market",
        m.name + " · " + m.mmr + " · " + m.role + " · " + m.slot + " · " + m.goal,
      );
    if (l.review) {
      const t = l.review;
      row(
        "Market",
        t.person.name +
          " · " +
          t.results.length +
          "/3 · " +
          t.results.join(" / ") +
          " · " +
          (t.answer || "Open play → role swap → defense"),
        !t.answer && btn("Play scrim", "scrim"),
        !t.answer && t.results.length > 0 && btn("Ask early", "ask"),
        t.answer === "Interested" && r.stack.length < 2 && btn("Invite", "invite"),
        t.answer === "Interested" && btn("Reserve", "reserve"),
        btn("Pass", "pass"),
      );
    }
    if (l.tryout) row("Market", l.tryout.name + " · tryout until " + l.tryout.until);
    if (l.reserve) row("Team", "Reserve · " + l.reserve.name, ...r.stack.map((n) => btn("Replace " + n, "replace", n)), r.stack.length < 2 && btn("Bring in " + l.reserve.name, "replace", ""));
    if (r.poach) row("Team", r.poach.suitor + " wants " + r.poach.mate, btn("Finish current commitments", "delay"));
    if (!r.orgSigned && !l.sponsor && r.stack.length === 2 && r.archive.some((a) => a.mode === 3))
      row(
        "Deals",
        "Independent partner · +$200 for a 3v3 appearance in 14 days. Orgless eligibility retained.",
        btn("Agree", "sponsor"),
      );
  } else {
    const current = state.teams.find((x) => x.id === state.userTeamId);
    for (const id of current?.playerIds || []) {
      const mate = state.players.find((p) => p.id === id);
      if (mate && id !== state.userPlayerId)
        row("Club", mate.name + " · " + (current.lineup?.includes(id) ? "Starter" : "Reserve") + " · " + mate.rating + " OVR");
    }
    row(
      "Club",
      r.club + " · " + (l.rotation || "Review pending") + " · coach confidence " + (l.clubForm ?? 50) + "/100",
      btn("Train with starters", "clubTrain"),
      !l.appearances && btn("Discuss minutes", "minutes"),
    );
    if (l.appearances) row("Club", "Target: " + l.appearances.count + "/2 cup series by " + l.appearances.deadline);
    if (l.openToMove) row("Club", "Open to a move · consult the club transfer screen");
  }
  if (l.sponsor) row("Deals", l.sponsor.paid ? "Appearance paid" : "Play 3v3 by " + l.sponsor.until + " · $200");
  if (l.transfer) row("Team", l.transfer.name + " · expected to leave for " + l.transfer.suitor + " after " + l.transfer.date);
  if (r.orgSigned)
    row(
      "Deals",
      r.orgSigned.name + " · " + r.orgSigned.goal + " · bonus $" + r.orgSigned.bonus + (r.orgSigned.paid ? " paid" : " pending"),
    );
  for (const en of entries) {
    const opp = en.opponent || { name: "TBD" },
      vs = l.rivals["team:" + opp.name];
    const clash = entries.find((x) => x !== en && x.event.start <= en.event.end && en.event.start <= x.event.end);
    if (clash) row("Schedule", "Possible overlap: " + en.event.title + " / " + clash.event.title);
    const ahead = en.draw ? Circuit.possible(en.draw) : [];
    if (ahead.length)
      row(
        "Schedule",
        "Next possible opponent · " + ahead.map((x) => x.name).join(" or "),
        ...ahead.map((x) => btn("Prepare for " + x.name, "study", x.name)),
      );
    if (!en.rounds.length && r.day < en.event.start && !en.fixtureId && !en.resume)
      row(
        "Schedule",
        "Roster: " + (en.roster || []).map((x) => x.name).join(" / "),
        btn("Update before lock", "amend", en.event.id),
      );
    row(
      "Schedule",
      en.event.start +
        "–" +
        en.event.end +
        " · " +
        en.event.title +
        " vs " +
        opp.name +
        " · " +
        (vs ? vs.w + "W " + vs.l + "L" : "First meeting"),
      btn("Study film", "film", en.event.id),
      btn("Private scrim", "prep", en.event.id),
      !en.rounds.length && !en.fixtureId && !en.resume && btn("Withdraw", "withdraw", en.event.id),
    );
  }
  for (const [name, v] of Object.entries(l.rivals)
    .filter(([, v]) => v.w + v.l >= 2)
    .slice(-8))
    {
    row("Rivalries", name.slice(5) + " · " + v.w + "W " + v.l + "L · " + v.last, l.challenge!==name && btn("Call out", "challenge", name));
    for (const x of v.meetings||[]) row("Rivalries", x.date+" · "+x.title+" · "+x.stage+" · "+x.score);
    }
  for (const x of l.scouts.slice(0, 5))
    row(
      "Portfolio",
      x.title + " · " + x.wins + "/" + x.games + " series · " + (l.portfolio.includes(x.id) ? "Public" : "Private"),
      !l.portfolio.includes(x.id) && btn("Publish", "publish", x.id),
      btn("Send to scouts", "show", x.id),
    );
  for (const x of (r.archive || []).filter((x) => x.won || x.tier === "S").slice(0, 6))
    row(
      "Chronicle",
      x.date + " · " + x.title + " · " + x.placement + " · " + [x.playerName||r.name, ...(x.roster || []).map((p) => p.name)].join(" / "),
    );
  if (l.rumor) row("Media", "Unconfirmed · "+(l.rumor.source||"Agent")+" · until "+l.rumor.until+" · "+l.rumor.text, btn("Confirm", "confirmNews"), btn("Decline comment", "silence"),btn("Correct report","correctNews"));
  for (const x of l.ledger.slice(0, 12)) {
    const run=r.archive.find(a=>a.eventId===x.id);
    row("Deals", x.date + " · $" + x.amount + " · " + x.reason+
     (run?.distribution ? " · "+run.shares+" · "+run.distribution.map(a=>a.name+" $"+a.amount).join(" / "):""));
  }
  for (const x of l.notes.slice(0, 16)) row("Chronicle", x.date + " · " + x.text);
  return rows;
}
function decide(r, state, events, q) {
  const l = init(r),
    id = q.id;
  const fail = (message) => ({ ok: false, message });
  if (q.version !== l.version || !desk(r, state, events).some((x) => x.buttons.some((b) => b.type === q.type && b.id === id)))
    return fail("Choice expired. Refresh the team page.");
  const players = rosterNames(r, state);
  const use = ["rest", "practice", "scrim", "film", "prep", "clubTrain", "confirm", "mentor", "study"].includes(q.type);
  if (use && l.slots.length >= 3) return fail("No planning slots left today.");
  const entry = r.entries[id];
  const t = l.review;
  const until = (n) => addDays(r.day, n);
  const person = players.find((p) => p.name === id);
  let text;
  switch (q.type) {
    case "thanks":
      (l.thanked ||= []).push(id);
      text = "Thanked " + state.players.find((p) => p.id === id).name + " for the shared run";
      break;
    case "recommend":
      l.referral = { name: id, until: until(7), wins: 0 };
      text = "Recommended " + id + " · scouts will watch the next 7 days";
      break;
    case "rest":
      l.energy = clamp(l.energy + 18);
      l.tilt = Math.max(0, l.tilt - 2);
      text = "Break taken";
      break;
    case "role":
      l.role = roles[(roles.indexOf(l.role) + 1) % 3];
      text = "Role: " + l.role;
      break;
    case "confirm":
      if (l.promise) l.promise.fulfilled = true;
      l.arrangement = null;
      text = "Ranked duo ready";
      break;
    case "practice":
    case "clubTrain":
    case "mentor":
      const partners=r.club ? Career.lineup(state,r,{mode:3})||[] : person ? [person] : players;
      training(r, partners, true, 0.5);
      l.energy = clamp(l.energy - 8);
      l.rust = Math.max(0, (l.rust || 0) - 1);
      if (q.type === "mentor") {
        if (l.protege !== person.id) {
          l.protege = person.id;
          l.mentored = 0;
        }
        l.mentored++;
      }
      if (q.type === "clubTrain") l.clubForm = clamp((l.clubForm ?? 50) + 5);

      if (l.charter) l.charter.done++;
      text = person ? "Mentored " + person.name : "Practice complete";
      break;
    case "minutes":
      l.appearances = { deadline: until(14), count: 0 };
      text = "Coach will review your next two cup appearances";
      break;
    case "captain":
      l.captain = id;
      text = id + " takes the armband";
      break;
    case "book":
      if (l.booking || l.arrangement) return fail("Existing booking pending.");
      training(r, [person], false, 0);
      l.booking = { day: until(1), name: id };
      l.promise = { key: key(person), date: until(1) };
      text = "Tomorrow: session with " + id;
      break;
    case "permit": {
      const split = id.lastIndexOf("|"),
        event = id.slice(0, split),
        pid = Number(id.slice(split + 1));
      const ev = events.find((e) => e.id === event),
        p = players.find((p) => p.id === pid);
      if (!p || !ev) return fail("Roster changed.");
      if (
        state.fixtures.some((f) => !f.played && [f.homeId, f.awayId].includes(p.teamId) && f.date >= ev.start && f.date <= ev.end)
      )
        return fail("Parent club has a fixture in this window.");
      r.permits ||= {};
      r.permitDates ||= {};
      if(Object.entries(r.permitDates).some(([k,w])=>k!==event && r.permits[k]?.includes(pid) && w.start<=ev.end && w.end>=ev.start))
        return fail("Player already cleared for an overlapping cup.");
      r.permitDates[event]={start:ev.start,end:ev.end};
      (r.permitParents ||= {})[event+"|"+pid]=p.teamId;
      (r.permits[event] ||= []).push(pid);
      text = p.name + " cleared only for " + ev.title;
      break;
    }
    case "equal":
    case "strict": {
      const strict = q.type === "strict";
      if (strict && (players.length!==2 || players.some((p) => (l.links[key(p)]?.trust ?? 50) < 60)))
        return fail("Both teammates must trust you at 60+.");
      l.charter = { label: strict ? "40/30/30" : "Equal shares", sessions: strict ? 2 : 1, done: 0, deadline: until(7), strict };
      text = "Roster agreed to " + l.charter.label;
      break;
    }
    case "slot":
      l.preferred = id;
      text = "Available: " + id;
      break;
    case "list":
      l.listing = { role: id, slot: l.preferred || "Evening", until: until(7) };
      text = "Looking for " + id;
      break;
    case "scrim": {
      const chance = Math.max(0.2, Math.min(0.8, 0.5 + (t.person.mmr - r.mmr) / 900 + (l.role !== t.person.role ? 0.06 : -0.06)));
      t.results.push(seeded(t.person.name + t.until + t.results.length)() < chance ? "W" : "L");
      l.energy = clamp(l.energy - 9);
      text = "Private test " + t.results.length + " · " + t.results.at(-1);
      if (t.results.length < 3) break;
    }
    case "ask":
      // the reason is kept with the answer: the page says it
      t.why =
        t.person.slot !== l.listing?.slot && l.listing?.slot && t.results.length < 3
          ? "slot"
          : t.person.goal === "Top 100 in doubles" && t.results.filter((x) => x === "W").length < 2
            ? "goal"
            : t.results.includes("W")
              ? "won"
              : t.results.length >= 2 && t.person.role === l.listing?.role
                ? "role"
                : "lost";
      t.answer = t.why === "won" || t.why === "role" ? "Interested" : "Declined";
      text = t.person.name + " · " + t.answer;
      break;
    case "reserve":
      l.reserve = t.person;
      text = "Reserve: " + t.person.name;
      l.review = null;
      break;
    case "invite":
    case "replace": {
      const p = q.type === "invite" ? t.person : l.reserve;
      if (r.stack.includes(p.name)) return fail("Already in the team.");
      if (state.players.some((x) => x.name === p.name && x.teamId !== -1 && x.teamId !== state.userTeamId))
        return fail("Player now under contract.");
      if (!r.contacts.some((c) => c.name === p.name)) r.contacts.push({ ...p, type: "quiet", pro: false });
      // a new face: what the others have built up does not cover him yet
      r.chem = r.stack.length > (id ? 1 : 0) ? Math.round(((r.chem ?? 50) + 50) / 2) : 50;
      if (q.type === "replace") {
        // an empty place is simply taken
        if (id) r.stack[r.stack.indexOf(id)] = p.name;
        else r.stack.push(p.name);
        l.reserve = null;
      } else {
        r.stack.push(p.name);
        l.review = null;
      }
      l.listing = null;
      text = p.name + " joined your stack";
      break;
    }
    case "pass":
      l.review = null;
      text = "Trial closed";
      break;
    case "delay":
      l.transfer = { name: r.poach.mate, suitor: r.poach.suitor, date: until(7) };
      r.poach = null;
      text = "Move delayed until fixtures are complete";
      break;
    case "study":
      l.prepared = { name: id, until: until(3) };
      text = "Three-day plan prepared against " + id;
      break;
    case "film":
    case "prep": {
      const name = entry.opponent.name,
        prior = l.rivals["team:" + name];
      if (q.type === "film" && !prior) return fail("No head-to-head film yet. Try a private scrim.");
      l.prepared = { name, until: until(3) };
      if (q.type === "prep") l.energy = clamp(l.energy - 12);
      text =
        name +
        " · " +
        (prior ? prior.w + " wins, " + prior.l + " losses · last " + prior.score : "Private practice") +
        " · prepared for 3 days";
      break;
    }
    case "amend": {
      const lineup = Career.lineup(state, r, entry.event);
      if (!lineup) return fail("Players are unavailable or lack permission.");
      if (entry.event.tier === "S" && entry.event.mode > 1 && !lineup.some((p) => entry.roster?.some((x) => x.id === p.id)))
        return fail("Keep the qualifying core.");
      entry.roster = lineup;
      if (entry.draw) entry.draw.teams.find((x) => x.key === "user").core = lineup.map((x) => x.id);
      text = "Updated roster · " + entry.event.title;
      break;
    }
    case "withdraw":
      delete r.entries[id];
      r.completed[id] = r.day;
      text = "Registration withdrawn · " + entry.event.title;
      break;
    case "sponsor":
      l.sponsor = { until: until(14) };
      text = "Independent partner deal accepted";
      break;
    case "challenge":
      l.challenge = id;
      l.tilt = Math.min(5, l.tilt + 1);
      r.standing.buzz = clamp(r.standing.buzz + 5);
      text = "Rematch requested: " + id.slice(5);
      break;
    case "publish":
      l.portfolio.unshift(id);
      l.portfolio.splice(5);
      text = "Shared: " + l.scouts.find((x) => x.id === id).title;
      break;
    case "show":
      l.lead = { id, until: until(7) };
      text = "Verified series sent for review";
      break;
    case "confirmNews":
      r.standing.buzz = clamp(r.standing.buzz + 8);
      text = l.rumor.text + " · confirmed";
      l.rumor = null;
      break;
    case "correctNews":
      text = "Clarification: no deal signed. "+l.rumor.text;
      l.rumor=null;
      break;
    case "silence":
      l.rumor = null;
      text = "No comment";
      break;
    default:
      return fail("Unavailable");
  }
  if (use) l.slots.push(slots[l.slots.length] + " · " + text);
  note(r, text, id);
  l.version++;
  return { ok: true, text };
}
module.exports = { init, fillMarket, style, played, day, desk, decide, performance, finish, credit, note, unit };
