"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const {resolveRegistrations}=require('./identity');
const innerKey = value => String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const registrationAccounts = values => [...new Set((values||[]).filter(Number.isInteger))];
const activeIds = draw => [...new Set(draw.entries.filter(entry=>!entry.ineligible).map(entry=>entry.teamId).filter(Number.isInteger))];
const random = seed => ((Math.imul(seed^(seed>>>16),0x45d9f3b)>>>0)%10000)/10000;
// These public entrant handles were verified in the Season 1 Start.gg draws.
const seasonOneHandles={1626722:'Kronovi',125868:'Kyle Masc',116605:'GarrettG'};
const recoveredRanks=new WeakMap();

function seedRating(rank){
  return Math.max(49,76-4*Math.log2(Math.max(1,rank)));
}

function poolRanks(archive){
  if(!archive)return null;
  if(!recoveredRanks.has(archive)){
    const ranks=new Map();
    for(const pool of archive.pools){
      for(const [id,rank,localSeed,,accounts] of pool.teams){
        // Reconstructed archives enumerate registrations pool by pool. Use their recorded seed within the pool.
        if(id===rank&&!accounts?.length&&localSeed>0)ranks.set(id,(localSeed-1)*archive.pools.length+1);
      }
    }
    recoveredRanks.set(archive,ranks);
  }
  return recoveredRanks.get(archive);
}

function registrationKey(event,entry){
  const accounts=registrationAccounts(entry.accounts).sort((a,b)=>a-b);
  if(accounts.length>=2)return accounts.join('.');
  return `${event.key}:${entry.registrationId??entry.seed}`;
}

function drawPools(state,event,archive,clubs,excluded){
  const seasonOne=state.historical?.activeKey==='1';
  const regionalClubs=clubs.filter(club=>club.region===event.region);
  const names=new Map();
  for(const club of regionalClubs){
    const key=innerKey(club.name);
    if(!names.has(key))names.set(key,[]);
    names.get(key).push(club);
  }
  const usedNames=new Set(), repeatedNames=new Set();
  for(const row of archive.pools.flatMap(pool=>pool.teams)){
    const key=innerKey(row[3]);
    if(usedNames.has(key))repeatedNames.add(key);
    usedNames.add(key);
  }
  const players=new Map((state.players||[]).map(player=>[player.id,player]));
  const data=require('./data').history();
  const profiles=data.qualifierProfiles||{};
  const profileKey=account=>innerKey(profiles[account]?.[0]||(seasonOne&&seasonOneHandles[account]));
  const archivedAccounts=seasonOne?new Set(regionalClubs.flatMap(club=>club.archiveAccounts||[])):null;
  function registeredClub(name,accounts){
    let candidates=names.get(name)||[];
    const [only]=candidates;
    if(candidates.length===1&&!repeatedNames.has(name)&&!only.archiveAccounts?.length)return only;
    if(accounts.length<2||(!candidates.length&&!seasonOne))return null;
    const handles=new Map(accounts.map(account=>[account,profileKey(account)]));
    if(!candidates.length&&seasonOne&&name&&
        accounts.filter(account=>handles.get(account)||archivedAccounts.has(account)).length>=2)candidates=regionalClubs;
    const matches=candidates.map(club=>{
      const registered=new Set(club.archiveAccounts||[]);
      const roster=club.playerIds.map(id=>players.get(id)).filter(Boolean);
      const score=accounts.filter(account=>registered.has(account)||roster.some(player=>
        player.historyKey===`startgg:${account}`||((!seasonOne||handles.get(account))&&innerKey(player.name)===handles.get(account)))).length;
      return {club,score};
    }).filter(match=>match.score>=2).sort((a,b)=>b.score-a.score);
    return matches[0]&&matches[0].score!==matches[1]?.score?matches[0].club:null;
  }
  const presented=new Set();
  const entries=[];
  const vacated=[];
  const claims=seasonOne?null:resolveRegistrations(state,event,archive,regionalClubs,data);
  const ranks=seasonOne?null:poolRanks(archive);
  const pools=archive.pools.map((pool,index)=>{
    const seeds=pool.teams.map(row=>{
      const sourceName=row[3]||null;
      const name=sourceName||`Archived entrant ${row[1]||entries.length+1}`;
      const accounts=registrationAccounts(row[4]);
      const claim=claims?.get(row);
      const club=seasonOne?registeredClub(innerKey(sourceName),accounts):claim?.club;
      const allowed=club&&!claim?.duplicate&&!row[6]&&!excluded.has(club.id)&&!presented.has(club.id);
      if(allowed)presented.add(club.id);
      const skipped=(club&&!allowed)||claim?.duplicate||row[6];
      const strength=seedRating(ranks?.get(row[0])??(row[1]||entries.length+1));
      const entry={name,seed:row[1],registrationId:row[0],accounts,strength,teamId:allowed?club.id:null,ineligible:!!skipped};
      entries.push(entry);
      if(event.stageInvites&&club&&excluded.has(club.id)&&!claim?.duplicate&&!row[6])vacated.push(entry);
      return entries.length-1;
    });
    return {name:pool.label||pool.name||String(index+1),advance:pool.advance,
      upper:pool.upper,lower:pool.lower,seeds,...(pool.positions?{positions:pool.positions}:{}),
      ...(pool.bestOfByRound?{bestOfByRound:pool.bestOfByRound}:{}),matches:{}};
  });
  const unnamed=entries.filter(row=>row.teamId==null&&!row.ineligible&&/^Archived entrant /.test(row.name));
  const absent=regionalClubs.filter(club=>!excluded.has(club.id)&&!presented.has(club.id)&&
    !/^Archived entrant /.test(club.name))
    .sort((a,b)=>Number(b.id===state.userTeamId)-Number(a.id===state.userTeamId)||(a.historySeed||999)-(b.historySeed||999));
  for(const club of absent){
    const available=unnamed.shift()||vacated.shift()||(club.id===state.userTeamId?entries.findLast(row=>row.teamId==null&&!row.ineligible):null);
    if(!available)continue;
    Object.assign(available,{name:club.name,teamId:club.id,ineligible:false,accounts:[]});
    presented.add(club.id);
  }
  const draw={source:archive.source,entries,pools,phase:0};
  event.archivedDraw=draw;
  event.field=activeIds(draw);
}

function drawNextPools(state,event,archive,following){
  const clubs=new Map(state.teams.map(team=>[team.id,team]));
  const entries=event.phase.archivedAdvancers||event.phase.field.map((id,index)=>({
    teamId:id,name:clubs.get(id)?.name||`Archived entrant ${index+1}`,strength:65,
  }));
  const byName=new Map();
  entries.forEach((entry,index)=>{
    const key=innerKey(entry.name);
    if(!byName.has(key))byName.set(key,[]);
    byName.get(key).push(index);
  });
  const used=new Set();
  const pools=following.map(raw=>{
    const seeds=Array(raw.size).fill(null);
    for(const [seed,name] of raw.teams||[]){
      const matching=(byName.get(innerKey(name))||[]).filter(index=>!used.has(index));
      const [index]=matching;
      if(matching.length===1&&seed>=1&&seed<=seeds.length){
        seeds[seed-1]=index;
        used.add(index);
      }
    }
    return {name:raw.label,advance:raw.advance,seeds,matches:{}};
  });
  const leftovers=entries.map((_,index)=>index).filter(index=>!used.has(index));
  let next=0;
  const seasonOne=state.historical?.activeKey==='1';
  if(!seasonOne||(pools.length>1&&following.every(raw=>!raw.teams?.length))){
    const ranks=seasonOne?null:poolRanks(archive);
    const seed=index=>ranks?.get(entries[index].registrationId)??(entries[index].seed>0?entries[index].seed:Number.MAX_SAFE_INTEGER);
    leftovers.sort((a,b)=>seed(a)-seed(b)||a-b);
    const slots=Math.max(...pools.map(pool=>pool.seeds.length));
    for(let slot=0;slot<slots;slot++){
      for(const pool of pools)if(slot<pool.seeds.length&&pool.seeds[slot]==null)pool.seeds[slot]=leftovers[next++];
    }
    for(const pool of pools)pool.seeds=pool.seeds.filter(id=>id!=null);
  }else{
    for(const pool of pools)pool.seeds=pool.seeds.map(id=>id??leftovers[next++]).filter(id=>id!=null);
  }
  const draws=event.archivedExtraDraws||(event.archivedExtraDraws={});
  draws[event.historicalStage]={source:archive.source,entries,pools,phase:event.historicalStage};
}

function poolGraph(bracket,size,take,upper,lower,positions){
  const slots=bracket(size,'double-elimination',false,false,positions);
  if(!upper||!lower||take>=size)return {slots};
  const rounds=new Map();
  const upperDepth=new Map();
  for(const slot of slots){
    const key=`${slot.stage}:${slot.round}`;
    if(!rounds.has(key))rounds.set(key,[]);
    rounds.get(key).push(slot.id);
    const inherited=Math.max(upperDepth.get(slot.a.from)??-1,upperDepth.get(slot.b.from)??-1);
    upperDepth.set(slot.id,slot.stage==='upper'?slot.round:inherited);
  }
  const groups=[...rounds.entries()];
  const fromUpper=groups.find(([key,ids])=>key.startsWith('upper:')&&ids.length===upper);
  if(!fromUpper)return {slots};
  const lastUpper=upperDepth.get(fromUpper[1][0]);
  const fromLower=groups.findLast(([key,ids])=>key.startsWith('lower:')&&ids.length===lower&&
    ids.every(id=>upperDepth.get(id)<=lastUpper));
  if(!fromLower)return {slots};
  const qualifying=[...fromUpper[1],...fromLower[1]];
  const keep=new Set(qualifying);
  for(let i=slots.length-1;i>=0;i--){
    const slot=slots[i];
    if(!keep.has(slot.id))continue;
    for(const ref of [slot.a,slot.b])if(ref.from)keep.add(ref.from);
  }
  return {slots:slots.filter(slot=>keep.has(slot.id)),qualifying};
}

function simulatePool(state,event,draw,pool,index,rule,native,bracket,addSlot,fixtures,ratingFor){
  const {entries}=draw;
  const seeds=pool.seeds.map(id=>entries[id].ineligible?null:id);
  const entrants=seeds.filter(id=>id!=null);
  const take=Math.min(pool.advance,entrants.length);
  if(take===entrants.length||entrants.length<2)return entrants;
  const graph=poolGraph(bracket,seeds.length,take,pool.upper??Math.ceil(take/2),pool.lower??Math.floor(take/2),pool.positions);
  const graphResults=new Map();
  const prefix=`Q${draw.phase+1}P${index+1}`;
  const played=new Map(event.slots.filter(slot=>slot.id.startsWith(`E${event.id}${prefix}-`)).map(slot=>[slot.id,slot]));
  const total=Math.max(...graph.slots.map(slot=>slot.round))+1;
  const finalRound=graph.slots.findLast(slot=>slot.stage==='upper').round+2;
  const resolve=ref=>ref.seed!=null?seeds[ref.seed]??null:graphResults.get(ref.from)?.[ref.take==='winner'?0:1];
  for(const slot of graph.slots){
    const a=resolve(slot.a),b=resolve(slot.b);
    if(a===undefined||b===undefined)continue;
    if(a===null||b===null){
      graphResults.set(slot.id,[a??b,null]);
      continue;
    }
    let match=pool.matches[slot.id];
    if(!match){
      const sourceRound=slot.stage==='upper'?slot.round+1:slot.stage==='lower'?-slot.round:finalRound;
      const bestOf=pool.bestOfByRound?.[sourceRound]||(graph.qualifying?.includes(slot.id)?rule.qualifyingBestOf:undefined);
      const matchRule=bestOf?{...rule,bestOf}:rule;
      const home=entries[a],away=entries[b];
      if(home.teamId===state.userTeamId||away.teamId===state.userTeamId){
        const liveHome=native.materializeQualifierTeam(state,event,home);
        const liveAway=native.materializeQualifierTeam(state,event,away);
        if(!played.has(`E${event.id}${prefix}-${slot.id}`)){
          const created=addSlot(state,event,{prefix,phase:slot.stage},slot.id,liveHome,liveAway,slot.round,total,matchRule,native);
          played.set(created.id,created);
          created.pool=index;
        }
        const fx=played.get(`E${event.id}${prefix}-${slot.id}`);
        if(fx.winner==null)continue;
        const fixture=fixtures.get(fx.fixtureId);
        match=[a,b,fx.winner===liveHome?a:b,fixture.homeWins,fixture.awayWins,slot.stage,slot.round+1];
      }else{
        const seed=(event.id+1)*287017+(a+1)*31337+(b+1)*17749+slot.round*251;
        const wins=(Number(native.presetBestOf?.(event,slot.stage)||matchRule.bestOf||5)+1)/2;
        const chance=1/(1+10**((ratingFor(away)-ratingFor(home))/28));
        let homeWins=0,awayWins=0;
        for(let game=1;homeWins<wins&&awayWins<wins;game++){
          if(random(Math.imul(seed^game,0x9e3779b1))<chance)homeWins++;
          else awayWins++;
        }
        match=[a,b,homeWins===wins?a:b,homeWins,awayWins,slot.stage,slot.round+1];
      }
      pool.matches[slot.id]=match;
    }
    graphResults.set(slot.id,[match[2],match[2]===a?b:a]);
  }
  if(graphResults.size!==graph.slots.length)return null;
  const winners=graph.qualifying?.map(id=>graphResults.get(id)[0])||graphResults.get('final')||[];
  return [...new Set([...winners,...[...graph.slots].reverse().map(slot=>graphResults.get(slot.id)[1]),...seeds])]
    .filter(id=>id!=null).slice(0,Math.max(take,rule.rankThrough||0));
}

function playPools(state,event,draw,rule,native,bracket,addSlot,carry,archive){
  const fixtures=new Map(state.fixtures.filter(f=>f.eventId===event.id&&f.played).map(f=>[f.id,f]));
  const seasonOne=state.historical?.activeKey==='1';
  const ratings=new Map(state.players.filter(player=>seasonOne||!player.archivalSlot).map(player=>[player.id,player.rating]));
  const lineups=new Map();
  for(const club of state.teams){
    const lineup=(club.lineup?.length>=3?club.lineup:club.playerIds).slice(0,3).map(id=>ratings.get(id));
    if(lineup.length===3&&lineup.every(Number.isFinite))lineups.set(club.id,(lineup[0]+lineup[1]+lineup[2])/3);
  }
  const ranks=seasonOne?null:poolRanks(archive);
  const ratingFor=entry=>{
    const rank=ranks?.get(entry.registrationId);
    return lineups.get(entry.teamId)??(rank==null?(entry.strength??seedRating(entry.seed||1)):seedRating(rank));
  };
  const results=draw.pools.map((pool,index)=>{
    if(!pool.qualified)pool.qualified=simulatePool(state,event,draw,pool,index,rule,native,bracket,addSlot,fixtures,ratingFor);
    return pool.qualified;
  });
  if(draw.phase===0)event.field=activeIds(draw);
  if(results.some(x=>x==null))return null;
  const advancing=results.flatMap(group=>group.map(index=>draw.entries[index]));
  if(carry)return advancing;
  const order=advancing.map(entry=>native.materializeQualifierTeam(state,event,entry));
  event.field=[...new Set([...event.field,...activeIds(draw)])];
  return [...new Set(order)];
}

module.exports={drawPools,drawNextPools,playPools,registrationKey};
