"use strict";

/**
 * Road to Pro 2.0 — Authentic Playable RL6Mans Ladder (Rank E / D / C / B / A / X / S).
 *
 * - Strictly same-rank matchmaking (Rank C plays Rank C teams, Rank B plays Rank B, Rank X the bubble, Rank S the RLCS pros).
 * - Daily match cap (3/day realistic, 6/day fast track) to mirror real 6Mans pacing.
 * - Monthly Leaderboard Reset on the 1st of each month with countdown & monthly top-3 recognition rewards.
 * - Simulated bot lobbies + S-Tier / A-Tier upset news when an underdog beats a pro stack.
 * - Full Rank + Division & real playerId preserved for every lobby player so real photos & rank badges display.
 */

const { seeded } = require("./logic");

const SIX_RANKS = Object.freeze([
  { id: "E", name: "Rank E", minMmr: 835, maxMmr: 1194, label: "Diamond – Champ I", color: "#7cc4ff", glow: "#3b82f6" },
  { id: "D", name: "Rank D", minMmr: 1195, maxMmr: 1434, label: "Champ II – Champ III", color: "#c084fc", glow: "#8b5cf6" },
  { id: "C", name: "Rank C", minMmr: 1435, maxMmr: 1714, label: "GC I – GC II", color: "#fb7185", glow: "#e11d48" },
  { id: "B", name: "Rank B", minMmr: 1715, maxMmr: 1949, label: "GC III – Low SSL", color: "#fbbf24", glow: "#d97706" },
  { id: "A", name: "Rank A", minMmr: 1950, maxMmr: 2099, label: "High SSL", color: "#34d399", glow: "#059669" },
  // as on RL6Mans: under the RLCS pros of Rank S, over Rank A
  { id: "X", name: "Rank X", minMmr: 2100, maxMmr: 2249, label: "Top SSL / Bubble", color: "#f472d0", glow: "#c0268a" },
  { id: "S", name: "Rank S", minMmr: 2250, maxMmr: 3000, label: "RLCS Pros", color: "#f8fafc", glow: "#efbd59" },
]);

const RANK_INDEX = Object.fromEntries(SIX_RANKS.map((x, i) => [x.id, i]));
const DAILY_CAP_REALISTIC = 3;
const DAILY_CAP_FAST = 8;

function rankForMmr(mmr) {
  const m = Number(mmr) || 1000;
  for (let i = SIX_RANKS.length - 1; i >= 0; i--) {
    if (m >= SIX_RANKS[i].minMmr) return SIX_RANKS[i];
  }
  return SIX_RANKS[0];
}

/** Deterministic 6Mans rank for any community member (~70% play 6Mans; ~30% return null => "—") */
function sixRankForMember(member) {
  if (!member || !member.name) return null;
  if (member.pro) return member.mmr >= 1950 ? rankForMmr(member.mmr).id : "A";
  const rand = seeded("6m:plays:" + member.name);
  if (member.mmr < 950 && rand() < 0.65) return null;
  if (rand() < 0.28) return null; // ~28% of ranked grinders don't play 6Mans
  return rankForMmr(member.mmr).id;
}

function monthKeyOf(iso) {
  return String(iso || "2026-10-01").slice(0, 7);
}

function daysLeftInMonth(iso) {
  const s = String(iso || "2026-10-01");
  const y = Number(s.slice(0, 4)) || 2026;
  const m = Number(s.slice(5, 7)) || 10;
  const d = Number(s.slice(8, 10)) || 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endIso = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { left: Math.max(0, lastDay - d), total: lastDay, day: d, endDate: endIso };
}

function createSixMansState(startMmr = 1450, date = "2026-10-01") {
  const tier = rankForMmr(startMmr);
  return {
    rank: tier.id,
    points: 1000,
    wins: 0,
    losses: 0,
    streak: 0,
    peakRank: tier.id,
    peakPoints: 1000,
    playedToday: 0,
    lastPlayDate: null,
    lobby: null,
    history: [],
    monthKey: monthKeyOf(date),
    monthsArchive: [],
    lastUpsetDate: null,
    withX: true,
  };
}

/**
 * Rank X came later: a save from before knows only A and S. Once, whoever stands there but plays at Rank X moves (with a
 * new row in its table); without it Rank X would be empty for weeks. The user keeps the rank they earned.
 */
function addRankX(six, pool) {
  if (!six || six.withX) return 0;
  six.withX = true;
  const busy = new Set([...(six.lobby?.blue || []), ...(six.lobby?.orange || [])].map(key));
  let moved = 0;
  for (const p of pool || []) {
    const id = key(p), was = six.ranks?.[id];
    if (!["A", "S"].includes(was) || busy.has(id) || rankForMmr(p.mmr).id !== "X") continue;
    six.ranks[id] = "X";
    delete six.table?.[was]?.[id];
    moved++;
  }
  return moved;
}

function dailyLimit(six, currentDate, isFast = false) {
  const cap = isFast ? DAILY_CAP_FAST : DAILY_CAP_REALISTIC;
  const played = six && six.lastPlayDate === currentDate ? Number(six.playedToday) || 0 : 0;
  const remaining = Math.max(0, cap - played);
  return { cap, played, remaining, ok: remaining > 0 };
}

/** Check and perform Monthly 6Mans Leaderboard Reset on month rollover */
function checkMonthlyReset(six, currentDate, pool, userName) {
  if (!six || !currentDate) return null;
  if(six.lobby?.fixtureId!=null || six.lobby?.resume) return null;
  const nextMonth = monthKeyOf(currentDate);
  if (!six.monthKey) {
    six.monthKey = nextMonth;
    return null;
  }
  if (six.monthKey === nextMonth) return null;

  const prevMonth = six.monthKey;
  const lb = buildLeaderboard(six, pool, userName);
  const myRow = lb.find((x) => x.isUser);
  const summary = {
    month: prevMonth,
    rank: six.rank,
    pos: myRow ? myRow.pos : null,
    points: six.points,
    wins: six.wins,
    losses: six.losses,
    top3: Boolean(myRow && myRow.pos <= 3 && six.wins + six.losses >= 8 && lb.filter(x=>x.wins+x.losses>=3).length>=6),
  };
  six.monthsArchive ||= [];
  six.monthsArchive.unshift(summary);
  if (six.monthsArchive.length > 24) six.monthsArchive.length = 24;

  // Monthly leaderboard reset: points & W/L reset to 1000; Top-3 monthly finish promotes 1 rank!
  let promoted = null;
  if (summary.top3) {
    const curIdx = RANK_INDEX[six.rank] ?? 2;
    if (curIdx < SIX_RANKS.length - 1) {
      six.rank = SIX_RANKS[curIdx + 1].id;
      promoted = six.rank;
      if ((RANK_INDEX[six.rank] ?? 0) > (RANK_INDEX[six.peakRank] ?? 0)) six.peakRank = six.rank;
    }
  }
  summary.promoted = promoted;
  six.monthKey = nextMonth;
  six.table={};
  six.points = 1000;
  six.wins = 0;
  six.losses = 0;
  six.streak = 0;
  six.lobby = null;
  return summary;
}

/** Build a monthly 6Mans leaderboard for the chosen rank strictly from players in that rank */
function buildLeaderboard(six, pool, userName, viewRank = null) {
  const rankId = viewRank && RANK_INDEX[viewRank] != null ? viewRank : six.rank;
  const tier = SIX_RANKS[RANK_INDEX[rankId] ?? 2];
  const rows=Object.values(six.table?.[rankId]||{}).map(x=>({...x}));
  if (rankId === six.rank) {
    rows.push({
      id: "user",
      playerId: null,
      name: userName || "You",
      pro: false,
      clubTag: null,
      mmr: null,
      sixRank: six.rank,
      wins: six.wins,
      losses: six.losses,
      points: six.points,
      isUser: true,
    });
  }

  rows.sort((a,b)=>Number(b.wins+b.losses>=3)-Number(a.wins+a.losses>=3)||b.points-a.points||b.wins-a.wins||a.name.localeCompare(b.name));
  return rows.map((row, idx) => ({ ...row, pos: idx + 1 }));
}

/**
 * Draft a balanced 3v3 Bo5 6Mans lobby from players in your current 6Mans Rank.
 * Fixes #2 & #3:
 *  - NEVER slices only the top-30 highest-MMR players of the sorted pool (which previously put a 1462 GC1 user
 *    into a 1702–1714 MMR lobby of near-identical clones!).
 *  - Instead samples across the ENTIRE rank band centered near `userInfo.mmr` with genuine organic MMR variance
 *    (e.g., ~1405–1585 for a 1462 GC1 user, or ~1600 / 1650 / 1750 in higher lobbies) while still balancing Blue vs Orange!
 */
function queueLobby(six, pool, userInfo, seedKey) {
  const tier = SIX_RANKS[RANK_INDEX[six.rank] ?? 2];
  const rand = seeded(`6m:q:${seedKey}:${tier.id}`);
  const userMmr = Math.round(Number(userInfo.mmr) || Math.round((tier.minMmr + Math.min(tier.maxMmr, tier.minMmr + 240)) / 2));

  const sameRank = (pool || []).filter((p) => {
    if (!p || !p.name || p.name === userInfo.name || p.available===false) return false;
    const sr = memberRank(six,p);
    return sr === tier.id;
  });

  // Prefer peers within realistic window around userMmr inside the same rank (e.g. ±175 MMR),
  // falling back to the full same-rank pool if fewer than 12 peers are inside that window.
  sameRank.sort((a,b)=>key(a).localeCompare(key(b)));
  const localBand = sameRank.filter((p) => Math.abs((p.mmr || userMmr) - userMmr) <= 175);
  const candidates=localBand.length>=12?localBand:sameRank;
  const bandCenter = Math.max(tier.minMmr + 40, Math.min(Math.min(tier.maxMmr, 2400) - 40, userMmr));
  const targetOffsets = [-95, -40, 15, 65, 115];
  // Shuffle target offsets deterministically
  for (let i = targetOffsets.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [targetOffsets[i], targetOffsets[j]] = [targetOffsets[j], targetOffsets[i]];
  }

  const picked = [];
  const used = new Set([String(userInfo.name || "").toLowerCase()]);
  const priority=(six.priority?.rank===tier.id && six.priority.day===userInfo.day ? six.priority.people : [])
    .map(id=>sameRank.find(p=>key(p)===id)).filter(Boolean);
  // somebody who queues with you plays on your side
  const partner=userInfo.partner ? sameRank.find(p=>p.name===userInfo.partner) : null;
  if(partner) {
    // after leaving a lobby he is in the list already
    const at=priority.indexOf(partner);
    if(at>=0) priority.splice(at,1);
    priority.unshift(partner);
  }
  delete six.priority;
  // friends from co-op: always on your side, whatever rank their player has
  const along=(userInfo.along||[]).slice(0,2);
  for(const p of along) {
    used.add(p.name.toLowerCase());
    const at=priority.findIndex(x=>x.name===p.name);
    if(at>=0) priority.splice(at,1);
    picked.push({portraitFile:null,pro:false,club:null,clubTag:null,orgless:false,...p,human:true,sixRank:tier.id});
  }

  for (const off of targetOffsets) {
    if (picked.length >= 5) break;
    const targetMmr = Math.max(tier.minMmr, Math.min(tier.maxMmr, bandCenter + off + Math.round((rand() - 0.5) * 45)));
    // Find closest unused candidates within ±65 MMR of this slot's targetMmr, pick randomly among top 12
    const near = candidates
      .filter((p) => p && !used.has(p.name.toLowerCase()))
      .sort((a, b) => Math.abs((a.mmr || userMmr) - targetMmr) - Math.abs((b.mmr || userMmr) - targetMmr));
    if (!near.length) continue;
    const windowSize = Math.min(near.length, 10);
    const chosen = priority.shift() || near[Math.floor(rand() * windowSize)];
    if (!chosen) continue;
    used.add(chosen.name.toLowerCase());
    // Ensure small organic jitter if exact same MMR already picked so lobbies never look copy-pasted
    let mmr = Math.round(chosen.mmr || targetMmr);
    picked.push({
      id: chosen.id || `6m:${chosen.name}`,
      playerId: chosen.playerId ?? null,
      portraitFile: chosen.portraitFile || null,
      name: chosen.name,
      mmr,
      peakMmr: Math.round(Math.max(mmr, chosen.peakMmr || mmr + Math.round(35 + rand() * 110))),
      pro: Boolean(chosen.pro),
      club: chosen.club || null,
      clubTag: chosen.clubTag || null,
      orgless: Boolean(chosen.orgless),
      sixRank: tier.id,
    });
  }

  const fallbackNames = Array.from({length:6+Object.keys(six.ranks||{}).length},(_,i)=>"Reserve_"+tier.id+"_"+(i+1));
  for (const fn of fallbackNames) {
    if (picked.length >= 5) break;
    if (used.has(fn.toLowerCase()) || (six.ranks?.[key({name:fn})]||tier.id)!==tier.id) continue;
    used.add(fn.toLowerCase());
    const mmr = Math.max(tier.minMmr, Math.min(tier.maxMmr, Math.round(bandCenter + (rand() - 0.5) * 190)));
    picked.push({
      id: `6m:${fn}`,
      playerId: null,
      portraitFile: null,
      name: fn,
      mmr,
      peakMmr: mmr + Math.round(45 + rand() * 110),
      pro: tier.id === "S",
      club: null,
      clubTag: null,
      orgless: false,
      sixRank: tier.id,
    });
  }

  // Balance Blue Team vs Orange Team averages while preserving individual MMR variety!
  const me = {
    id: userInfo.id ?? "user",
    playerId: userInfo.playerId ?? null,
    portraitFile: null,
    name: userInfo.name || "You",
    mmr: userMmr,
    peakMmr: Math.round(Math.max(userMmr, userInfo.peakMmr || userMmr)),
    pro: false,
    club: userInfo.club || null,
    clubTag: userInfo.clubTag || null,
    sixRank: tier.id,
    isUser: true,
  };
  // Try all 10 possible 2-of-5 teammate splits and pick the most balanced Blue vs Orange average!
  let bestPair = [1, 3];
  let bestDiff = Infinity;
  for (let i = 0; i < picked.length; i++) {
    for (let j = i + 1; j < picked.length; j++) {
      if (partner && picked[i].name !== partner.name && picked[j].name !== partner.name) continue;
      if (along.some((p) => p.name !== picked[i].name && p.name !== picked[j].name)) continue;
      const bSum = me.mmr + picked[i].mmr + picked[j].mmr;
      const oSum = picked.reduce((s, x, idx) => (idx === i || idx === j ? s : s + x.mmr), 0);
      const diff = Math.abs(bSum - oSum);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestPair = [i, j];
      }
    }
  }
  const blue = [me, picked[bestPair[0]], picked[bestPair[1]]];
  const orange = picked.filter((_, idx) => idx !== bestPair[0] && idx !== bestPair[1]);
  const notablePros = orange.filter((x) => x.pro).map((x) => x.name);

  six.lobby = {
    id: "6m-"+six.monthKey+"-"+(six.seq=(six.seq||0)+1),
    rank: tier.id,
    teamRankLabel: `Rank ${tier.id}`,
    blue,
    orange,
    captain:picked.filter(p=>!p.human).sort((a,b)=>Math.abs(a.mmr-me.mmr)-Math.abs(b.mmr-me.mmr))[0].name,
    bestOf: six.bestOf || 5,
    notablePros,
    // two who came together are not split up by a draft
    ...(partner || along.length ? { partner: (partner || along[0]).name, drafted: true } : {}),
    isStacks: false,
    fixtureId: null,
  };
  return six.lobby;
}

/** the wins a series needs */
const need = (x) => Math.ceil((Number(x?.bestOf) || 5) / 2);

function leave(six,id,day) {
  const lobby=six.lobby;
  if(!lobby || lobby.id!==id || lobby.fixtureId!=null || lobby.resume) return false;
  six.priority={rank:lobby.rank,day,people:[...lobby.blue,...lobby.orange].filter(x=>!x.isUser).map(key)};
  six.lobby=null;
  return true;
}
function draft(lobby,id,name) {
  if(!lobby || lobby.id!==id || lobby.fixtureId!=null || lobby.resume || lobby.drafted) return false;
  const [me,...all]=[...lobby.blue,...lobby.orange];
  const captain=all.find(x=>x.name===lobby.captain);
  if(!captain) return false;
  const pick=all.find(p=>p.name===name && p!==captain);
  if(!pick) return false;
  const others=all.filter(p=>p!==captain && p!==pick).sort((a,b)=>b.mmr-a.mmr);
  lobby.blue=[me,pick,others[2]];
  lobby.orange=[captain,others[0],others[1]];
  lobby.notablePros=lobby.orange.filter(p=>p.pro).map(p=>p.name);
  lobby.drafted=true;
  return true;
}
/** what a series does to your points, your record and your rank */
function score(six, won, multiplier = 1) {
  const mult = Math.max(1, Math.min(3, Number(multiplier) || 1));
  const delta = Math.round((won ? 26 : -22) * mult);
  six.points = Math.max(600, (six.points || 1000) + delta);
  six.peakPoints = Math.max(six.peakPoints || 1000, six.points);

  if (won) {
    six.wins++;
    six.streak = six.streak > 0 ? six.streak + 1 : 1;
  } else {
    six.losses++;
    six.streak = six.streak < 0 ? six.streak - 1 : -1;
  }

  let promoted = null;
  let demoted = null;
  const idx = RANK_INDEX[six.rank] ?? 2;
  if (six.points >= 1150 && idx < SIX_RANKS.length - 1) {
    six.rank = SIX_RANKS[idx + 1].id;
    six.points = 1000;
    promoted = six.rank;
    if (RANK_INDEX[six.rank] > (RANK_INDEX[six.peakRank] ?? 0)) six.peakRank = six.rank;
  } else if (six.points <= 850 && idx > (RANK_INDEX[six.floor] ?? 0)) {
    six.rank = SIX_RANKS[idx - 1].id;
    six.points = 1000;
    demoted = six.rank;
  }

  // a new rank starts with a clean record
  if (promoted || demoted) six.wins = six.losses = six.streak = 0;
  return { delta, promoted, demoted };
}

/**
 * A series you played in the lobby of a friend's career (duo.js): your points here, against your own rank. It takes
 * nothing from the day's limit, that is for lobbies of this career.
 */
function guestSeries(six, { id, won, myGames, oppGames, bestOf = 5, multiplier = 1, date, mates = [], opps = [] }) {
  const rank = six.rank;
  six.calibrated = true;
  six.totalPlayed = (six.totalPlayed || 0) + 1;
  const { delta, promoted, demoted } = score(six, won, multiplier);
  const rec = { id, date, rank, bestOf, won: Boolean(won), score: `${myGames}-${oppGames}`, delta, promoted, demoted, upset: false, beatPros: [], mates, opps, guest: true };
  six.history.unshift(rec);
  if (six.history.length > 30) six.history.length = 30;
  return rec;
}

/** Resolve a 6Mans series (from live RL match or simulation) */
function resolveLobby(six, { won, myGames = 3, oppGames = 1, multiplier = 1, date }) {
  const lobby = six.lobby;
  if (!lobby) return null;
  six.calibrated=true;
  six.totalPlayed=(six.totalPlayed||0)+1;
  const players=recordSeries(six,lobby,won,myGames,oppGames,date);
  if (six.lastPlayDate !== date) {
    six.lastPlayDate = date;
    six.playedToday = 0;
  }
  six.playedToday++;
  const { delta, promoted, demoted } = score(six, won, multiplier);
  // Detect high-tier 6Mans upset (beating pros in Rank A, X or S!)
  const upset = Boolean(won && ["A", "X", "S"].includes(lobby.rank) && (lobby.notablePros || []).length >= 1);

  const rec = {
    id:lobby.id,players,date,
    rank: lobby.rank,
    bestOf: lobby.bestOf || 5,
    won: Boolean(won),
    score: `${myGames}-${oppGames}`,
    delta,
    promoted,
    demoted,
    upset,
    beatPros: upset ? lobby.notablePros : [],
    mates: lobby.blue.filter((x) => !x.isUser).map((x) => x.name),
    opps: lobby.orange.map((x) => x.name),
  };
  six.history.unshift(rec);
  if (six.history.length > 30) six.history.length = 30;
  six.lobby = null;
  return rec;
}

/** Simulate a drafted 6Mans series */
function simulateLobby(six, multiplier, date, seedKey) {
  const lobby = six.lobby;
  if (!lobby) return null;
  const rand = seeded(`6m:sim:${seedKey}:${lobby.id}`);
  const blueAvg = lobby.blue.reduce((s, p) => s + (p.mmr || 1500), 0) / 3;
  const orgAvg = lobby.orange.reduce((s, p) => s + (p.mmr || 1500), 0) / 3;
  const pWin = 1 / (1 + Math.pow(10, (orgAvg - blueAvg - (lobby.form||0)) / 380));
  let bw = lobby.resume?.homeWins||0;
  let ow = lobby.resume?.awayWins||0;
  while (bw < need(lobby) && ow < need(lobby)) {
    if (rand() < pWin) bw++;
    else ow++;
  }
  return resolveLobby(six, { won: bw > ow, myGames: bw, oppGames: ow, multiplier, date });
}

/** Simulate daily background 6Mans news/upsets in Rank S so the ladder feels alive */
function key(p) { return p.playerId!=null?"p:"+p.playerId:"n:"+p.name.toLowerCase(); }
function linkPlayer(six,name,id){
  const before=key({name}),after=key({playerId:id});
  if(six.ranks?.[before]){
    six.ranks[after] ||= six.ranks[before];
    delete six.ranks[before];
  }
  for(const rows of Object.values(six.table||{})){
    if(rows[before]&&!rows[after]){
      rows[after]={...rows[before],id:after,playerId:id};
      delete rows[before];
    } else if(rows[before]) delete rows[before]; // one person, one row
  }
  for(const p of [...(six.lobby?.blue||[]),...(six.lobby?.orange||[])])
    if(!p.isUser && p.name===name && p.playerId==null) p.playerId=id;
}
function memberRank(six,p) {
  return six.ranks?.[key(p)] ?? (p.sixRank===undefined?sixRankForMember(p):p.sixRank?.id||p.sixRank);
}
function recordSeries(six,lobby,won,bw,ow,date) {
  const players=[];
  six.table ||= {};
  six.ranks ||= {};
  const rank=lobby.rank, rows=(six.table[rank] ||= {});
  for(const side of ["blue","orange"]) for(const p of lobby[side]) {
    const win=side==="blue"?won:!won;
    const id=key(p);
    const person={side,name:p.name,playerId:p.playerId,mmr:p.mmr,isUser:!!p.isUser,win};
    players.push(person);
    if(p.isUser) continue;
    const row=(rows[id] ||= {id,name:p.name,playerId:p.playerId,clubTag:p.clubTag,pro:p.pro,
      sixRank:rank,wins:0,losses:0,points:1000});
    row.mmr=p.mmr;
    row[win?"wins":"losses"]++;
    row.points=Math.max(600,row.points+(win?26:-22));
    six.ranks[id]=rank;
    const next=RANK_INDEX[rank]+(row.points>=1150?1:row.points<=850?-1:0);
    if(SIX_RANKS[next] && next!==RANK_INDEX[rank]) {
      six.ranks[id]=SIX_RANKS[next].id;
      delete rows[id];
    }
  }
  six.results ||= [];
  six.results.unshift({id:lobby.id,date,rank,players,score:bw+"-"+ow,bestOf:lobby.bestOf||5});
  six.results.splice(80);
  return players;
}

function dailyBotTick(six,pool,date) {
  addRankX(six,pool);
  if(!six || six.lastBotDay===date || monthKeyOf(date)!==six.monthKey) return null;
  const rand=seeded("six:"+date);
  six.todaySeries=[];
  const groups={};
  const busy=new Set([...(six.lobby?.blue||[]),...(six.lobby?.orange||[])].map(key));
  for(const p of [...(pool||[])].sort((a,b)=>key(a).localeCompare(key(b)))) {
    const rank=memberRank(six,p);
    if(!rank || busy.has(key(p)) || p.available===false || rand()>0.52) continue;
    busy.add(key(p));
    (groups[rank] ||= []).push(p);
  }
  let news=null;
  for(const [rank,list] of Object.entries(groups)) {
    for(let i=list.length-1;i>0;i--) {
      const j=Math.floor(rand()*(i+1));
      [list[i],list[j]]=[list[j],list[i]];
    }
    for(let i=0;i+5<list.length;i+=6) {
      const blue=list.slice(i,i+3),orange=list.slice(i+3,i+6);
      const avg=t=>t.reduce((n,x)=>n+x.mmr,0)/3;
      const chance=1/(1+10**((avg(orange)-avg(blue))/380));
      let a=0,b=0;
      while(a<need(six) && b<need(six)) rand()<chance?a++:b++;
      const id=[date,rank,i].join("/");
      recordSeries(six,{blue,orange,rank,id,bestOf:six.bestOf||5},a>b,a,b,date);
      six.todaySeries.push(six.results[0]);
      if(rank==="S" && (a>b?chance:1-chance)<0.35)
        news="Rank S upset · "+(a>b?blue:orange).map(p=>p.name).join(" / ")+" won "+Math.max(a,b)+"-"+Math.min(a,b);
    }
  }
  six.lastBotDay=date;
  return news;
}

module.exports = {
  memberRank,draft,linkPlayer,leave,
  SIX_RANKS,
  RANK_INDEX,
  DAILY_CAP_REALISTIC,
  DAILY_CAP_FAST,
  rankForMmr,
  sixRankForMember,
  addRankX,
  monthKeyOf,
  daysLeftInMonth,
  dailyLimit,
  createSixMansState,
  checkMonthlyReset,
  buildLeaderboard,
  queueLobby,
  resolveLobby,
  guestSeries,
  simulateLobby,
  dailyBotTick,
};
