"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const assert = require('node:assert/strict');
const archivedQualifiers = require('./pools');

const day = (date, days) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0,10);
const distance = (first,last) => Math.round((Date.parse(last)-Date.parse(first))/86400000);
const distinct = values => [...new Set(values)];
const limit = (value, size) => Number.isInteger(value) ? Math.min(value,size) : size;
const seed = index => ({seed:index});
const winner = id => ({from:id,take:'winner'});
const loser = id => ({from:id,take:'loser'});
const groupPlayoffSeeds = {
  'rlcs-major-1-2026':[0,1,2,3,6,7,4,5],
  'rlcs-paris-major-2-2026':[0,1,2,3,5,6,4,7,10,9,11,8],
  'rlcs-world-championship-2026':[0,1,2,3,7,6,5,4,8,9,10,11],
};

function roundDate(event, rules, round, total) {
  const first = rules.start || event.startDate;
  const last = rules.end || event.endDate;
  const dates=rules.roundDates||rules.roundDays;
  if(dates?.[round])return dates[round];
  if(rules.playingDates?.length){
    return rules.playingDates[Math.round((rules.playingDates.length-1)*round/Math.max(1,total-1))];
  }
  return day(first, Math.round(distance(first,last)*round/Math.max(1,total-1)));
}

function pairRoundRobin(field) {
  const wheel = field.length%2 ? [...field,null] : [...field];
  const rounds = [];
  for (let week=0;week<wheel.length-1;week++) {
    const pairs=[];
    for(let index=0;index<wheel.length/2;index++) {
      const other=wheel.length-1-index;
      if (wheel[index]!=null && wheel[other]!=null) pairs.push([wheel[index],wheel[other]]);
    }
    rounds.push(pairs);
    wheel.splice(1,0,wheel.pop());
  }
  return rounds;
}

function grouped(field, count, seeds, teams) {
  const result = Array.from({length:count},()=>[]);
  field.forEach((id,index)=>{
    const row = Math.floor(index/count);
    const column = index%count;
    result[row%2 ? count-column-1 : column].push(id);
  });
  if(seeds?.length!==count)return result;
  const clubs=new Map(teams.map(team=>[team.id,team]));
  const names=new Map(), regions=new Map();
  const nameKey=name=>name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'');
  for(const id of field){
    const club=clubs.get(id);
    if(!club)continue;
    const name=nameKey(club.name);
    names.set(name,names.has(name)?null:id);
    if(!regions.has(club.region))regions.set(club.region,[]);
    regions.get(club.region).push(id);
  }
  const used=new Set();
  const groups=seeds.map((group,column)=>Array.from({length:Math.max(group.length,result[column].length)},(_,index)=>{
    const label=group[index];
    if(!label)return null;
    const place=label.match(/^([a-z]+):([1-9]\d*)$/i);
    const id=place?regions.get(place[1].toLowerCase())?.[Number(place[2])-1]:names.get(nameKey(label));
    if(id==null||used.has(id))return null;
    used.add(id);
    return id;
  }));
  const remaining=field.filter(id=>!used.has(id));
  let next=0;
  for(let row=0;row<Math.max(...groups.map(group=>group.length));row++){
    for(let column=0;column<count;column++){
      const group=groups[row%2?count-column-1:column];
      if(row<group.length&&group[row]==null&&next<remaining.length)group[row]=remaining[next++];
    }
  }
  return groups.map(group=>group.filter(id=>id!=null));
}

function seedOrder(size) {
  let rows=[0];
  for(let width=2;width<=size;width*=2)rows=rows.flatMap(i=>[i,width-1-i]);
  return rows;
}

function bracket(size, mode, third, reset, positions) {
  const width=positions?.length||2**Math.ceil(Math.log2(size));
  const sources=(positions||seedOrder(width)).map(seed);
  const slots=[];
  const add=(a,b,round,stage,id)=>{
    slots.push({id,stage,round,a,b});
    return id;
  };
  const upper=[];
  let input=sources;
  let round=0;
  while(input.length>1){
    const next=[];
    for(let i=0;i<input.length;i+=2){
      const last=input.length===2;
      const stage=mode==='double-elimination'?'upper':last?'final':input.length===4?'semi':input.length===8?'quarter':'upper';
      next.push(add(input[i],input[i+1],round,stage,last&&mode==='single-elimination'?'final':`upper-${round}-${i/2}`));
    }
    upper.push(next);
    input=next.map(winner);
    round++;
  }
  if(mode==='single-elimination'){
    if(third && upper.length>1){
      const [a,b]=upper.at(-2);
      add(loser(a),loser(b),round-1,'third','third');
    }
    return slots;
  }
  if(upper.length===1){
    add(winner(upper[0][0]),loser(upper[0][0]),1,'final','final');
  }else{
    let lower=[];
    for(let i=0;i<upper[0].length;i+=2) lower.push(add(loser(upper[0][i]),loser(upper[0][i+1]),1,'lower',`lower-0-${i/2}`));
    for(let i=1;i<upper.length;i++){
      const entrants=[...upper[i]].reverse();
      lower=lower.map((id,j)=>add(winner(id),loser(entrants[j]),2*i,'lower',`lower-${2*i-1}-${j}`));
      if(i<upper.length-1){
        const pair=[];
        for(let j=0;j<lower.length;j+=2)pair.push(add(winner(lower[j]),winner(lower[j+1]),2*i+1,'lower',`lower-${2*i}-${j/2}`));
        lower=pair;
      }
    }
    add(winner(upper.at(-1)[0]),winner(lower[0]),2*upper.length-1,'final','final');
  }
  if(reset){
    add(winner('final'),loser('final'),slots.at(-1).round,'final','reset');
    slots.at(-1).reset=true;
  }
  return slots;
}

function openQualificationBracket(size,rule){
  const {fromUpper,fromLower,carryUpperLosers}=rule.advance;
  if(!fromUpper||!fromLower||(!rule.qualificationCut&&!Number.isInteger(Math.log2(size))))return null;
  const slots=bracket(size,'double-elimination',false,false);
  const rounds=new Map();
  for(const slot of slots){
    const key=`${slot.stage}:${slot.round}`;
    if(!rounds.has(key))rounds.set(key,[]);
    rounds.get(key).push(slot);
  }
  const upper=[...rounds.values()].find(group=>group[0].stage==='upper'&&group.length===fromUpper);
  const lower=[...rounds.values()].findLast(group=>group[0].stage==='lower'&&group.length===fromLower&&
    (!rule.qualificationCut||group[0].round<=2*(upper?.[0].round??-1)+1));
  if(!upper||!lower)return null;
  const qualifying=[...upper,...lower].map(slot=>slot.id);
  const required=new Set(qualifying);
  for(const slot of [...slots].reverse()){
    if(!required.has(slot.id))continue;
    for(const input of [slot.a,slot.b])if(input.from)required.add(input.from);
  }
  const carry=carryUpperLosers?[...upper.map(slot=>winner(slot.id)),...upper.map(slot=>loser(slot.id)),...lower.map(slot=>winner(slot.id))]:null;
  return {slots:slots.filter(slot=>required.has(slot.id)),qualifying,carry};
}

function hybrid(size,rule,positions){
  const result=[];
  const add=(id,a,b,round,stage)=>{result.push({id,a,b,round,stage});return id;};
  const seeded=seedOrder(2**Math.ceil(Math.log2(size))).map(seed);
  if(rule.crossover){
    const upper=rule.upperSeeds||Math.floor(size/2);
    const first=[],second=[],qualifiers=[];
    for(let index=0;index<upper/2;index++){
      first.push(add(`u-${index}`,seed(index),seed(upper-1-index),0,'upper'));
      second.push(add(`l-${index}`,seed(upper+index),seed(size-1-index),0,'lower'));
    }
    for(let index=0;index<first.length;index++)qualifiers.push(add(`q-${index}`,loser(first[index]),winner(second.at(-1-index)),1,'quarter'));
    return {slots:result,qualifiers:[...first,...qualifiers]};
  }
  if(size===8||size===12){
    const place=index=>seed(positions?.[index]??index);
    const opponents=positions&&size===12?[10,11,8,9]:[size-1,size-2,9,8];
    const u1=add('upper1',place(0),place(3),0,'upper');
    const u2=add('upper2',place(1),place(2),0,'upper');
    const r1=add('lower1',place(4),place(opponents[0]),0,'lower');
    const r2=add('lower2',place(5),place(opponents[1]),0,'lower');
    let lower1=winner(r1),lower2=winner(r2);
    if(size===12){
      const r3=add('lower3',place(6),place(opponents[2]),0,'lower');
      const r4=add('lower4',place(7),place(opponents[3]),0,'lower');
      lower1=winner(add('playin1',lower1,winner(r4),1,'lower'));
      lower2=winner(add('playin2',lower2,winner(r3),1,'lower'));
    }
    const q1=add('quarter1',loser(u1),lower2,size===12?2:1,'quarter');
    const q2=add('quarter2',loser(u2),lower1,size===12?2:1,'quarter');
    const sf1=add('semi1',winner(u1),winner(q2),size===12?3:2,'semi');
    const sf2=add('semi2',winner(u2),winner(q1),size===12?3:2,'semi');
    add('final',winner(sf1),winner(sf2),size===12?4:3,'final');
    return {slots:result};
  }
  assert(seeded.length>=2);
  return {slots:bracket(size,'double-elimination',false,Boolean(rule.bracketReset))};
}

function winterPlayoffs(event,field){
  const slots=[];
  const add=(id,a,b,round,stage,bestOf,reset=false)=>slots.push({id,a,b,round,stage,bestOf,reset});
  const groupSeed=index=>seed(event.qualificationGroups?.length===4?
    field.indexOf(event.qualificationGroups[index%4]?.[Math.floor(index/4)]):index);
  [[5,8],[6,11],[4,9],[7,10]].forEach(([a,b],index)=>{
    add(`lower-open-${index}`,groupSeed(a),groupSeed(b),0,'lower',5);
  });
  add('upper-semi-a',groupSeed(0),groupSeed(3),1,'upper',7);
  add('upper-semi-b',groupSeed(1),groupSeed(2),1,'upper',7);
  add('lower-round2-a',winner('lower-open-0'),winner('lower-open-1'),1,'lower',5);
  add('lower-round2-b',winner('lower-open-2'),winner('lower-open-3'),1,'lower',5);
  add('lower-quarter-a',loser('upper-semi-a'),winner('lower-round2-a'),2,'lower',7);
  add('lower-quarter-b',loser('upper-semi-b'),winner('lower-round2-b'),2,'lower',7);
  add('upper-final',winner('upper-semi-a'),winner('upper-semi-b'),3,'upper',7);
  add('lower-semi',winner('lower-quarter-a'),winner('lower-quarter-b'),3,'lower',7);
  add('lower-final',loser('upper-final'),winner('lower-semi'),4,'lower',7);
  add('final',winner('upper-final'),winner('lower-final'),5,'final',7);
  add('reset',winner('final'),loser('final'),5,'final',7,true);
  return slots;
}

function groupPlayoffPositions(state,rule,field){
  if(!rule.groupSeedPairs?.length)return null;
  const from=rule.entries?.find(entry=>entry.perGroup)?.from;
  const groups=state.events.find(event=>event.key===from)?.qualificationGroups;
  const byes=rule.groupSeedByes||[];
  if(!groups||byes.length&&byes.length!==rule.groupSeedPairs.length)return null;
  const pairs=byes.length?byes.flatMap((bye,index)=>[[bye,null],rule.groupSeedPairs[index]]):rule.groupSeedPairs;
  const positions=[];
  const used=new Set();
  for(const position of pairs.flat()){
    if(position===null){positions.push(-1);continue;}
    const match=/^([A-Z]):([1-9]\d*)$/.exec(position);
    const id=match?groups[match[1].charCodeAt(0)-65]?.[Number(match[2])-1]:undefined;
    const index=field.indexOf(id);
    if(index<0||used.has(index))return null;
    positions.push(index);
    used.add(index);
  }
  return used.size===field.length&&Number.isInteger(Math.log2(positions.length))?positions:null;
}

function page(size,rule,event){
  if(size===4){
    return [
      {id:'upper',a:seed(0),b:seed(1),stage:'upper',round:0},
      {id:'lower',a:seed(2),b:seed(3),stage:'lower',round:0},
      {id:'semi',a:loser('upper'),b:winner('lower'),stage:'semi',round:1},
      {id:'final',a:winner('upper'),b:winner('semi'),stage:'final',round:2},
    ];
  }
  if(size===6&&(rule.semifinalSeeds?.length===2||rule.matchDays||event.pointsPool==='grid'&&event.split==='spring')){
    const slots=[
      {id:'round-1',a:seed(4),b:seed(5),stage:'lower',round:0},
      {id:'quarterfinal-1',a:seed(2),b:seed(3),stage:'upper',round:0},
      {id:'quarterfinal-2',a:loser('quarterfinal-1'),b:winner('round-1'),stage:'quarter',round:1},
      {id:'semifinal-1',a:seed(0),b:winner('quarterfinal-2'),stage:'semi',round:2},
      {id:'semifinal-2',a:seed(1),b:winner('quarterfinal-1'),stage:'semi',round:2},
      {id:'final',a:winner('semifinal-1'),b:winner('semifinal-2'),stage:'final',round:3},
    ];
    if(rule.matchDays)for(const slot of slots)slot.date=rule.matchDays[slot.id==='final'?'grand-final':slot.id];
    return slots;
  }
  if(size===6&&event.region==='sam'&&rule.upperSeeds?.length===2&&rule.lowerSeeds?.length===4){
    return [
      {id:'lower-a',a:seed(2),b:seed(3),stage:'lower',round:0},
      {id:'lower-b',a:seed(4),b:seed(5),stage:'lower',round:0},
      {id:'lower-semi',a:winner('lower-a'),b:winner('lower-b'),stage:'lower',round:1},
      {id:'upper-final',a:seed(0),b:seed(1),stage:'upper',round:1},
      {id:'lower-final',a:loser('upper-final'),b:winner('lower-semi'),stage:'lower',round:2},
      {id:'final',a:winner('upper-final'),b:winner('lower-final'),stage:'final',round:3},
    ];
  }
  if(size===6&&event.region==='sam'&&rule.upperSeeds?.length===3&&rule.lowerSeeds?.length===3){
    return [
      {id:'lower-open',a:seed(4),b:seed(5),stage:'lower',round:0},
      {id:'lower-quarter',a:seed(3),b:winner('lower-open'),stage:'lower',round:1},
      {id:'upper-semi',a:seed(1),b:seed(2),stage:'upper',round:1},
      {id:'upper-final',a:seed(0),b:winner('upper-semi'),stage:'upper',round:2},
      {id:'lower-semi',a:loser('upper-semi'),b:winner('lower-quarter'),stage:'lower',round:2},
      {id:'lower-final',a:loser('upper-final'),b:winner('lower-semi'),stage:'lower',round:3},
      {id:'final',a:winner('upper-final'),b:winner('lower-final'),stage:'final',round:4},
    ];
  }
  return bracket(size,'single-elimination',false,false);
}

function bestOf(rules, stage, round){
  const value=rules.seriesOf || rules.bestOfByRound?.[round] || rules.bestOfByStage?.[stage] || (stage==='final' && (rules.finalBestOf||rules.bestOfByRound?.['grand-final'])) || rules.bestOf;
  return [1,3,5,7,9].includes(Number(value))?Number(value):5;
}

function usesBestOfSet(rule,stage){
  return rule?.bestOfSets===3||(stage==='final'&&rule?.finalBestOfSets===3);
}

function scheduleSlotSeries(state,event,slot,date,native){
  const fixture=native.createFixture(state,event,slot);
  fixture.date=date;
  fixture.round=slot.round;
  if(slot.seriesIds)fixture.setSeries=slot.seriesIds.push(fixture.id);
  return fixture;
}

function addSlot(state,event,stage,id,home,away,round,total,rules,native,date){
  const scheduled=date||roundDate(event,rules,round,total);
  const preset=native.presetBestOf?.(event,stage.phase);
  const slot={id:`E${event.id}${stage.prefix}-${id}`,stage:stage.phase,round:round+1,teamA:home,teamB:away,
    bestOf:preset||rules.bestOfByDay?.[scheduled]||bestOf(rules,stage.phase,round)};
  if(usesBestOfSet(rules,slot.stage))slot.seriesIds=[];
  event.slots.push(slot);
  const fixture=scheduleSlotSeries(state,event,slot,scheduled,native);
  if(rules.seriesOf)fixture.historicalGames=preset||Number(rules.seriesOf);
  return slot;
}

function restoreUnplayedSets(state){
  for(const event of state.events||[]){
    const rule=event.stages?.[event.historicalStage];
    if(event.stage!=='playoffs'||!usesBestOfSet(rule,'final'))continue;
    const prefix=`E${event.id}${event.phase?.prefix}-`;
    for(const slot of event.slots){
      if(!slot.id.startsWith(prefix)||!usesBestOfSet(rule,slot.stage)||slot.seriesIds||slot.winner!=null)continue;
      const fixture=state.fixtures.find(row=>row.id===slot.fixtureId&&row.eventId===event.id);
      // A set can use the existing fixture if the old single series hasn't started.
      if(!fixture||fixture.played||fixture.games?.length||fixture.homeWins||fixture.awayWins||fixture.id===state.pendingMatch)continue;
      if(!state.historical?.useSeriesPreset)fixture.bestOf=slot.bestOf=bestOf(rule,slot.stage,slot.round-1);
      slot.seriesIds=[fixture.id];
      fixture.setSeries=1;
    }
  }
}

function score(state,event,ids,slots,rules,declaredOrder){
  const records=new Map(ids.map((id,seed)=>[id,{id,seed,w:0,l:0,gw:0,gl:0,gf:0,ga:0,played:[]} ]));
  const differentials=[];
  const tiedDifferential=declaredOrder&&rules.tableOrder?.includes('tied-game-differential');
  for(const slot of slots){
    if(slot.winner==null)continue;
    const fixture=state.fixtures.find(f=>f.id===slot.fixtureId);
    if(!fixture)continue;
    if(tiedDifferential)differentials.push([slot.teamA,slot.teamB,fixture.homeWins-fixture.awayWins,fixture.homeGoals-fixture.awayGoals]);
    const home=records.get(slot.teamA),away=records.get(slot.teamB);
    for(const [a,b,w,l,gf,ga] of [[home,away,fixture.homeWins,fixture.awayWins,fixture.homeGoals,fixture.awayGoals],[away,home,fixture.awayWins,fixture.homeWins,fixture.awayGoals,fixture.homeGoals]]){
      a.w+=w>l?1:0;a.l+=w<l?1:0;a.gw+=w;a.gl+=l;a.gf+=gf;a.ga+=ga;a.played.push(b.id);
    }
  }
  if(declaredOrder&&rules.tableOrder?.length){
    const criteria=rules.tableOrder;
    const rank=(rows,index)=>{
      if(rows.length<2||index===criteria.length)return rows;
      const metrics={
        'series-wins':row=>row.w,
        'game-differential':row=>row.gw-row.gl,
        'game-win-percentage':row=>row.gw/Math.max(1,row.gw+row.gl),
        'goal-differential':row=>row.gf-row.ga,
      };
      if(criteria[index]==='head-to-head'){
        const tied=new Map(rows.map(row=>[row.id,0]));
        for(const slot of slots){
          if(slot.winner!=null&&tied.has(slot.teamA)&&tied.has(slot.teamB))tied.set(slot.winner,tied.get(slot.winner)+1);
        }
        metrics['head-to-head']=row=>tied.get(row.id);
      }
      if(['tied-game-differential','tied-goal-differential'].includes(criteria[index])){
        const tied=new Map(rows.map(row=>[row.id,0]));
        for(const [a,b,games,goals] of differentials)if(tied.has(a)&&tied.has(b)){
          const diff=criteria[index]==='tied-game-differential'?games:goals;
          tied.set(a,tied.get(a)+diff);
          tied.set(b,tied.get(b)-diff);
        }
        metrics[criteria[index]]=row=>tied.get(row.id);
      }
      const metric=metrics[criteria[index]];
      if(!metric)return rank(rows,index+1);
      const places=new Map();
      for(const row of rows){
        const value=metric(row);
        if(!places.has(value))places.set(value,[]);
        places.get(value).push(row);
      }
      return [...places.keys()].sort((a,b)=>b-a).flatMap(value=>{
        const tied=places.get(value);
        const restart=rules.repeatThreeWayTiebreak&&rows.length===3&&tied.length===2;
        return rank(tied,restart?0:index+1);
      });
    };
    return rank([...records.values()],0);
  }
  const direct=(a,b)=>slots.find(slot=>[slot.teamA,slot.teamB].includes(a.id)&&[slot.teamA,slot.teamB].includes(b.id)&&slot.winner!=null)?.winner;
  const gameOrder=(a,b)=>rules.tableOrder?.includes('game-win-percentage')?b.gw/Math.max(1,b.gw+b.gl)-a.gw/Math.max(1,a.gw+a.gl):(b.gw-b.gl)-(a.gw-a.gl);
  return [...records.values()].sort((a,b)=>b.w-a.w || a.l-b.l || gameOrder(a,b) ||
    (direct(a,b)===a.id?-1:direct(a,b)===b.id?1:0) || (b.gf-b.ga)-(a.gf-a.ga) || a.seed-b.seed);
}

function syncFixtureResults(state,event,native){
  const found=new Map(state.fixtures.filter(f=>f.eventId===event.id&&f.played).map(f=>[f.id,f]));
  for(const slot of event.slots){
    const fixture=found.get(slot.fixtureId);
    if(!fixture||slot.winner!=null)continue;
    let homeWon=fixture.homeWins>fixture.awayWins;
    if(slot.seriesIds){
      const series=slot.seriesIds.map(id=>found.get(id));
      if(series.some(result=>!result))continue;
      const home=series.filter(result=>result.homeWins>result.awayWins).length;
      const away=series.length-home;
      if(home<2&&away<2){
        scheduleSlotSeries(state,event,slot,fixture.date,native);
        continue;
      }
      homeWon=home>away;
    }
    slot.winner=homeWon?slot.teamA:slot.teamB;
    slot.loser=slot.winner===slot.teamA?slot.teamB:slot.teamA;
  }
}

function groupStage(state,event,p,rule,native){
  if(!p.groups){
    const count=rule.groupCount||Math.max(1,Math.ceil(p.field.length/(rule.groupSize||p.field.length)));
    p.groups=grouped(p.field,count,rule.groupSeeds,state.teams);
    p.declaredTableOrder=true;
    p.groups.forEach((ids,index)=>{
      const prefix=p.prefix+String.fromCharCode(65+index);
      event.groups.push({prefix:`E${event.id}${prefix}`,seeds:ids});
      const games=pairRoundRobin(ids);
      games.forEach((round,n)=>round.forEach(([home,away],k)=>addSlot(state,event,{prefix,phase:'group'},`${n}-${k}`,home,away,n,games.length,rule,native)));
    });
  }
  const slots=event.slots.filter(s=>s.id.startsWith(`E${event.id}${p.prefix}`));
  if(event.division){
    event.leagueTable=score(state,event,p.field,slots,rule,p.declaredTableOrder).map(({id,w,l,gw,gl})=>({id,w,l,gw,gl}));
    if(slots.some(slot=>slot.winner==null))return null;
    return event.leagueTable.map(row=>row.id);
  }
  if(slots.some(s=>s.winner==null))return null;
  const winter=p.declaredTableOrder?event.stages?.[event.historicalStage+1]?.groupWinnersStart:null;
  const modern=Object.hasOwn(groupPlayoffSeeds,event.key);
  const standingsRule=winter==='upper'?{...rule,tableOrder:['series-wins','game-differential','tied-game-differential'],repeatThreeWayTiebreak:true}:
    winter==='quarterfinal'?{...rule,tableOrder:['series-wins','tied-game-differential','game-differential'],repeatThreeWayTiebreak:event.type==='regional'}:
    modern?{...rule,tableOrder:['series-wins','head-to-head','tied-game-differential','game-differential','tied-goal-differential','goal-differential']}:rule;
  let pendingTiebreak=false;
  const ranks=p.groups.map((ids,index)=>{
    const prefix=p.prefix+String.fromCharCode(65+index);
    const groupSlots=slots.filter(slot=>slot.id.startsWith(`E${event.id}${prefix}-`));
    const rows=score(state,event,ids,groupSlots.filter(slot=>!slot.id.includes('-tiebreak-')),standingsRule,p.declaredTableOrder);
    if(winter==='upper'&&rows.length===4){
      for(const place of [0,2]){
        if(rows[place].w!==rows[place+1].w)continue;
        const id=`tiebreak-${place}`;
        const tie=groupSlots.find(slot=>slot.id.endsWith(`-${id}`));
        if(!tie){
          addSlot(state,event,{prefix,phase:'group'},id,rows[place].id,rows[place+1].id,3,4,rule,native,state.currentDate);
          pendingTiebreak=true;
        }else if(tie.winner===rows[place+1].id){
          [rows[place],rows[place+1]]=[rows[place+1],rows[place]];
        }
      }
    }
    return rows.map(row=>row.id);
  });
  if(pendingTiebreak)return null;
  p.orderGroups=ranks;
  return Array.from({length:Math.max(...ranks.map(r=>r.length))},(_,i)=>ranks.map(r=>r[i])).flat().filter(id=>id!=null);
}

function swissPool(state,event,p,rule,native){
  const slots=event.slots.filter(s=>s.id.startsWith(`E${event.id}${p.prefix}-`));
  if(slots.some(s=>s.winner==null))return null;
  const ranks=score(state,event,p.field,slots,rule);
  for(const row of ranks)row.w+=p.byes?.[row.id]||0;
  ranks.sort((a,b)=>b.w-a.w||a.l-b.l||b.gw-b.gl-a.gw+a.gl||a.seed-b.seed);
  const cutoff=rule.fixedRounds?Infinity:rule.winTarget||3;
  const active=ranks.filter(r=>r.w<cutoff&&r.l<cutoff);
  const rounds=rule.rounds||cutoff*2-1;
  const played=p.round||0;
  if(active.length<2||played===rounds)return ranks.map(r=>r.id);
  let index=0;
  while(active.length>=2){
    const home=active.shift();
    const candidates=active.filter(r=>r.w===home.w&&r.l===home.l&&!home.played.includes(r.id));
    const away=candidates.at(-1)||active.find(r=>!home.played.includes(r.id))||active.at(-1);
    active.splice(active.indexOf(away),1);
    addSlot(state,event,{prefix:p.prefix,phase:'group'},`${played}-${index++}`,home.id,away.id,played,rounds,rule,native);
  }
  if(active.length===1){
    p.byes ||= {};
    const id=active[0].id;
    p.byes[id]=(p.byes[id]||0)+1;
  }
  p.round=played+1;
  return null;
}

function swissStage(state,event,p,rule,native){
  if((rule.groupCount||1)===1)return swissPool(state,event,p,rule,native);
  if(!p.pools){
    p.pools=grouped(p.field,rule.groupCount,rule.groupSeeds,state.teams).map((ids,i)=>({prefix:p.prefix+String.fromCharCode(65+i),field:ids}));
    event.groups.push(...p.pools.map(group=>({prefix:`E${event.id}${group.prefix}`,seeds:group.field})));
  }
  const results=p.pools.map(pool=>pool.field.length<2?pool.field:swissPool(state,event,pool,rule,native));
  if(results.some(value=>value==null))return null;
  p.orderGroups=results;
  return Array.from({length:Math.max(...results.map(group=>group.length))},(_,index)=>results.map(group=>group[index])).flat().filter(id=>id!=null);
}

function elimination(state,event,p,rule,native){
  if(!p.tree){
    const cutoff=typeof rule.advance==='object'?rule.advance.take:rule.advance;
    const minimum=rule.advance?.passDirect?cutoff-rule.advance.passDirect:cutoff;
    if(rule.qualifier&&Number.isInteger(minimum)&&p.field.length<=minimum)return p.field;
    const opening=(event.qualifierFieldLimit||rule.qualificationCut)&&typeof rule.advance==='object'?openQualificationBracket(p.field.length,rule):null;
    if(opening){
      p.tree=opening.slots;
      p.qualifiers=opening.qualifying;
      if(opening.carry)p.qualifierOrder=opening.carry;
    }else if(rule.groupWinnersStart==='upper'&&rule.upperSeeds===4&&p.field.length>=4&&p.field.length<=12){
      p.tree=winterPlayoffs(event,p.field);
    }else if(rule.seededQualifier&&p.field.length===16){
      const {lowerRound2,lowerFinals}=rule.seededQualifier;
      const upper=Array.from({length:4},(_,i)=>({id:`u${i}`,a:seed(i*2),b:seed(i*2+1),round:0,stage:'upper'}));
      const lower=upper.map((_,i)=>({id:`l${i}`,a:seed(i*2+8),b:seed(i*2+9),round:0,stage:'lower'}));
      const crossover=lowerRound2.map(([u,l],i)=>({id:`c${i}`,a:loser(`u${u}`),b:winner(`l${l}`),round:1,stage:'lower'}));
      const finals=lowerFinals.map(([a,b],i)=>({id:`q${i}`,a:winner(`c${a}`),b:winner(`c${b}`),round:2,stage:'lower'}));
      p.tree=[...upper,...lower,...crossover,...finals];
      p.qualifiers=[...upper,...finals].map(slot=>slot.id);
    }else if(p.field.length===4&&event.key.endsWith('-promotion')){
      p.tree=[
        {id:'opening-a',a:seed(0),b:seed(3),round:0,stage:'upper'},
        {id:'opening-b',a:seed(1),b:seed(2),round:0,stage:'upper'},
        {id:'upper-qualify',a:winner('opening-a'),b:winner('opening-b'),round:1,stage:'upper'},
        {id:'lower-open',a:loser('opening-a'),b:loser('opening-b'),round:1,stage:'lower'},
        {id:'lower-qualify',a:loser('upper-qualify'),b:winner('lower-open'),round:2,stage:'lower'},
      ];
      p.qualifiers=['upper-qualify','lower-qualify'];
    }else if(p.field.length===4&&event.key.endsWith('-rlrs-regional')){
      p.tree=[
        {id:'upper-qualify',a:seed(0),b:seed(1),round:0,stage:'upper'},
        {id:'lower-open',a:seed(2),b:seed(3),round:0,stage:'lower'},
        {id:'lower-qualify',a:loser('upper-qualify'),b:winner('lower-open'),round:1,stage:'lower'},
      ];
      p.qualifiers=['upper-qualify','lower-qualify'];
    }else if(rule.format==='hybrid'){
      const positions=groupPlayoffSeeds[event.key];
      const graph=hybrid(p.field.length,rule,positions?.length===p.field.length?positions:null);
      p.tree=graph.slots;
      p.qualifiers=graph.qualifiers;
    }else if(rule.asymmetric&&p.field.length===8){
      p.tree=[
        {id:'open-a',a:seed(2),b:seed(7),round:0,stage:'upper'},
        {id:'open-b',a:seed(6),b:seed(3),round:0,stage:'upper'},
        {id:'quarter-a',a:seed(5),b:winner('open-a'),round:1,stage:'quarter'},
        {id:'quarter-b',a:seed(1),b:winner('open-b'),round:1,stage:'quarter'},
        {id:'semi-a',a:seed(0),b:winner('quarter-a'),round:2,stage:'semi'},
        {id:'semi-b',a:seed(4),b:winner('quarter-b'),round:2,stage:'semi'},
        {id:'final',a:winner('semi-a'),b:winner('semi-b'),round:3,stage:'final'},
      ];
    }else if(rule.format==='page-playoff')p.tree=page(p.field.length,rule,event);
    else{
      const winterPositions=rule.groupWinnersStart==='quarterfinal'&&p.field.length===12?
        [0,-1,5,11,3,-1,6,8,1,-1,4,10,2,-1,7,9]:null;
      const positions=rule.bracketPositions||groupPlayoffPositions(state,rule,p.field)||winterPositions;
      p.tree=bracket(p.field.length,rule.format,rule.third||false,rule.bracketReset||false,positions);
      const quarterLength=rule.bestOfByRound?.quarterfinal||(rule.groupWinnersStart==='quarterfinal'?rule.lateBestOf:null);
      if(quarterLength)for(const slot of p.tree)if(slot.stage==='quarter')slot.bestOf=quarterLength;
    }
  }
  const tree=p.tree;
  const live=()=>new Map(event.slots.filter(s=>s.id.startsWith(`E${event.id}${p.prefix}-`)).map(s=>[s.id.slice(`E${event.id}${p.prefix}-`.length),s]));
  const active=live();
  const completed=new Map();
  const rounds=Math.max(...tree.map(s=>s.round))+1;
  for(const slot of tree){
    const played=active.get(slot.id);
    if(played?.winner!=null){completed.set(slot.id,[played.winner,played.loser]);continue;}
    const resolve=ref=>ref.seed!=null?p.field[ref.seed]??null:completed.get(ref.from)?.[ref.take==='winner'?0:1];
    const a=resolve(slot.a),b=resolve(slot.b);
    if(a===undefined||b===undefined)continue;
    if(slot.reset&&a===completed.get('final')?.[0]&&active.get('final')?.teamA===a){completed.set(slot.id,[a,b]);continue;}
    if(a==null||b==null){completed.set(slot.id,[a??b,null]);continue;}
    if(played)continue;
    const grandFinal=slot.id==='final'?'grand-final':slot.id==='reset'?'bracket-reset':slot.stage==='upper'&&slot.id===tree.findLast(r=>r.stage==='upper')?.id?'upper-final':slot.stage==='lower'&&slot.id===tree.findLast(r=>r.stage==='lower')?.id?'lower-final':null;
    const named=rule.bestOfByRound?.[grandFinal];
    const late=rule.lateBestOf&&['semi','final'].includes(slot.stage)?rule.lateBestOf:null;
    const qualifying=rule.qualificationCut&&p.qualifiers?.includes(slot.id)?rule.qualifyingBestOf:null;
    const length=named||slot.bestOf||qualifying||late;
    const entry=length?{...rule,bestOf:length,finalBestOf:length}:rule;
    addSlot(state,event,{prefix:p.prefix,phase:slot.stage},slot.id,a,b,slot.round,rounds,entry,native,slot.date);
  }
  if(completed.size<tree.length)return null;
  const finals=completed.get('reset')||completed.get('final')||p.qualifierOrder?.map(ref=>completed.get(ref.from)[ref.take==='winner'?0:1])||
    p.qualifiers?.map(id=>completed.get(id)[0])||[];
  const third=completed.get('third')||[];
  if(!third.length&&rule.thirdBy?.endsWith('-league')&&completed.has('semifinal-1')&&completed.has('semifinal-2')){
    third.push(completed.get('semifinal-1')[1],completed.get('semifinal-2')[1]);
    third.sort((a,b)=>p.field.indexOf(a)-p.field.indexOf(b));
  }
  return distinct([...finals,...third,...tree.slice().reverse().flatMap(s=>completed.get(s.id).slice(1)),...p.field]).filter(id=>id!=null);
}

function gslStage(state,event,p,rule,native){
  if(!p.groups){
    const count=rule.groupCount||Math.max(1,Math.ceil(p.field.length/(rule.groupSize||4)));
    p.groups=grouped(p.field,count,rule.groupSeeds,state.teams);
    p.groups.forEach((ids,index)=>{
      assert(ids.length<=8,`${event.name} cannot seed more than 8 teams into a GSL group.`);
      const prefix=`E${event.id}${p.prefix}${String.fromCharCode(65+index)}`;
      event.groups.push({prefix,seeds:ids});
      const wide=(rule.groupSize||Math.ceil((rule.teams||p.field.length)/count))>4;
      const length=native.presetBestOf?.(event,'group')||bestOf(rule,'group',0);
      event.slots.push(...(wide||ids.length>4?native.ev.buildGsl8:native.ev.buildGsl)(prefix,length));
    });
  }
  const groupData=event.groups.filter(group=>group.prefix.startsWith(`E${event.id}${p.prefix}`));
  for(const group of groupData){
    const slots=event.slots.filter(slot=>slot.id.startsWith(group.prefix+'-'));
    const depth=native.ev.maxDepth(slots)+1;
    const seen=new Map();
    for(const slot of slots){
      if(slot.winner!=null||slot.historicalBye){seen.set(slot.id,slot);continue;}
      const resolve=ref=>ref.seed!=null?group.seeds[ref.seed]??null:seen.get(ref.from)?.[ref.take];
      const a=resolve(slot.a),b=resolve(slot.b);
      if(a===undefined||b===undefined)continue;
      slot.teamA=a;slot.teamB=b;
      if(a==null||b==null){
        slot.historicalBye=true;slot.winner=a??b;slot.loser=null;seen.set(slot.id,slot);continue;
      }
      if(slot.fixtureId)continue;
      const fixture=native.createFixture(state,event,slot);
      fixture.date=roundDate(event,rule,native.ev.slotDepth(slots,slot.id),depth);
    }
  }
  const slots=event.slots.filter(slot=>slot.id.startsWith(`E${event.id}${p.prefix}`));
  if(slots.some(slot=>slot.winner==null&&!slot.historicalBye))return null;
  const groups=groupData.map(group=>{
    const own=slots.filter(slot=>slot.id.startsWith(group.prefix+'-'));
    return distinct([...own.filter(slot=>slot.qualifies&&slot.winner!=null).map(slot=>slot.winner),...score(state,event,group.seeds,own,rule).map(r=>r.id)]);
  });
  p.orderGroups=groups;
  return Array.from({length:Math.max(...groups.map(g=>g.length))},(_,index)=>groups.map(g=>g[index])).flat().filter(id=>id!=null);
}

function eliminationGroups(state,event,p,rule,native){
  if(!p.pools){
    p.pools=grouped(p.field,rule.groupCount||rule.groups||2,rule.groupSeeds,state.teams).map((ids,index)=>({prefix:p.prefix+String.fromCharCode(65+index),field:ids}));
    event.groups.push(...p.pools.map(g=>({prefix:`E${event.id}${g.prefix}`,seeds:g.field})));
    if(rule.groupOpeningPairs?.length===2&&rule.groupOpeningByes?.length===2){
      const [openA,openB]=rule.groupOpeningPairs.map(pair=>pair.map(place=>seed(place-1)));
      const [byeA,byeB]=rule.groupOpeningByes.map(place=>seed(place-1));
      for(const pool of p.pools){
        if(pool.field.length!==6)continue;
        pool.tree=[
          {id:'opening-a',a:openA[0],b:openA[1],stage:'upper',round:0,date:rule.start},
          {id:'opening-b',a:openB[0],b:openB[1],stage:'upper',round:0,date:rule.start},
          {id:'upper-a',a:byeA,b:winner('opening-a'),stage:'upper',round:1,date:rule.start},
          {id:'upper-b',a:byeB,b:winner('opening-b'),stage:'upper',round:1,date:rule.start},
          {id:'lower-a',a:loser('opening-a'),b:loser('upper-b'),stage:'lower',round:2,date:rule.end},
          {id:'lower-b',a:loser('opening-b'),b:loser('upper-a'),stage:'lower',round:2,date:rule.end},
          {id:'final',a:winner('upper-a'),b:winner('upper-b'),stage:'upper',round:3,date:rule.end},
          {id:'third',a:winner('lower-a'),b:winner('lower-b'),stage:'lower',round:3,date:rule.end},
        ];
      }
    }
  }
  const results=p.pools.map(group=>group.field.length<2?group.field:elimination(state,event,group,{...rule,format:'double-elimination'},native));
  if(results.some(value=>value==null))return null;
  p.orderGroups=results;
  return Array.from({length:Math.max(...results.map(g=>g.length))},(_,i)=>results.map(g=>g[i])).flat().filter(id=>id!=null);
}

function priorPlacement(state,rule){
  const match=state.historical.priorEvents?.[rule.stage];
  const rows=match?.standings||[];
  return rows.slice(rule.skip||0,(rule.skip||0)+limit(rule.take,rows.length)).map(row=>row.teamId);
}

function priorBerths(state,rules,region){
  const clubs=new Map(state.teams.filter(team=>team.region===region).map(team=>[team.id,team]));
  return distinct((rules||[]).filter(rule=>rule.from==='prior-season').flatMap(rule=>priorPlacement(state,rule).filter(id=>{
    const club=clubs.get(id);
    if(!club)return false;
    const core=state.historical.priorEvents[rule.stage].cores?.[id];
    return !Array.isArray(core)||!rule.minReturningStarters||core.filter(pid=>club.playerIds.includes(pid)).length>=rule.minReturningStarters;
  })));
}

function divisionFields(state,region,events){
  const main=events.get(`${region}-league`), rival=events.get(`${region}-rlrs`);
  if(!main||!rival)return null;
  const saved=state.historical.divisions||(state.historical.divisions={});
  if(saved[region])return saved[region];
  const open=events.get(`${region}-play-in`);
  const mainInvites=main.field.length?main.field:priorBerths(state,main.entries,region);
  const rivalInvites=rival.field.length?rival.field:priorBerths(state,rival.entries,region).filter(id=>!mainInvites.includes(id));
  const seeds=distinct([...(open?.standings||[]).map(row=>row.teamId),...state.teams.filter(t=>t.region===region).map(t=>t.id)]);
  const rlcs=main.field.length?main.field:distinct([...mainInvites,...seeds.filter(id=>!rivalInvites.includes(id))]).slice(0,main.historicalField);
  const rlrs=rival.field.length?rival.field:distinct([...rivalInvites,...seeds]).filter(id=>!rlcs.includes(id)).slice(0,rival.historicalField);
  return saved[region]={rlcs,rlrs};
}

function gridGroupPoints(event){
  const perWin=event.pointsPool==='grid'&&event.stages?.[0]?.winPoints;
  const points=new Map();
  if(perWin)for(const slot of event.slots){
    if(slot.stage==='group'&&slot.winner!=null)points.set(slot.winner,(points.get(slot.winner)||0)+perWin);
  }
  return points;
}

function majorRegions(sources,events,regions){
  const totals=new Map(), finishes=new Map();
  for(const source of sources){
    const event=events.get(source), local=new Map();
    for(const row of event.standings){
      const region=regions.get(row.teamId);
      if(!region)continue;
      const total=totals.get(region)||{points:0,entries:0,best:0};
      total.points+=row.points||0;
      total.entries++;
      totals.set(region,total);
      if(!local.has(region))local.set(region,[]);
      local.get(region).push({place:row.placement,seed:event.field.indexOf(row.teamId)+1,points:row.points||0});
    }
    for(const [region,outcomes] of local){
      if(!finishes.has(region))finishes.set(region,[]);
      finishes.get(region).push(outcomes);
      totals.get(region).best+=Math.max(...outcomes.map(row=>row.points));
    }
  }
  const ranked=[...totals.keys()].sort((a,b)=>{
    const left=totals.get(a),right=totals.get(b);
    const last=region=>finishes.get(region).at(-1)[0];
    return right.points/right.entries-left.points/left.entries||right.best-left.best||last(a).place-last(b).place||last(a).seed-last(b).seed;
  });
  return {ranked,finishes};
}

function fieldFor(state,event,spec,events,archive=false){
  const region=spec.region==='world'?null:spec.region;
  const invitedKeys=new Set((spec.excludeInvitedClubs||[]).map(t=>typeof t==='string'?t:t.key||t.name));
  const clubIds=state.teams.filter(t=>(!region||t.region===region)&&!invitedKeys.has(t.historyKey)&&!invitedKeys.has(t.name)).map(t=>t.id);
  const allowed=new Set(clubIds);
  const quota=spec.regionSlots||spec.allocations;
  const idsOf=rule=>{
    if(rule.from==='region')return state.teams.filter(t=>allowed.has(t.id)&&t.region===(rule.region||region)).map(t=>t.id);
    const prior=rule.from==='prior-season';
    if(prior)return priorBerths(state,[rule],region).filter(id=>allowed.has(id));
    const match=events.get(typeof rule==='string'?rule:rule.id||rule.from);
    assert(match,`Missing qualifier ${JSON.stringify(rule)}`);
    const order=(match.standings||[]).map(x=>x.teamId).filter(id=>allowed.has(id));
    if(rule.perGroup&&match.qualificationGroups){
      return match.qualificationGroups.flatMap(group=>group.filter(id=>allowed.has(id)).slice(rule.groupSkip||0,(rule.groupSkip||0)+rule.perGroup));
    }
    return order.slice(rule.skip||0,(rule.skip||0)+limit(Math.min(rule.take??Infinity,match.simulatedAdvance??Infinity),order.length));
  };
  function pointTotals(sources){
    const points=new Map();
    for(const key of sources){
      const match=events.get(typeof key==='string'?key:key.id||key.from);
      const groupPoints=match.gridGroupPointsRecorded?null:gridGroupPoints(match);
      for(const row of match.standings||[]){
        if(allowed.has(row.teamId))points.set(row.teamId,(points.get(row.teamId)||0)+(row.points||0)+(groupPoints?.get(row.teamId)||0));
      }
    }
    return points;
  }
  function byPoints(rules,tiebreak=[]){
    const sources=[rules].flat();
    const eligible=distinct(sources.flatMap(idsOf));
    const points=pointTotals(sources);
    const tie=tiebreak.length?pointTotals(tiebreak):null;
    const seed=new Map(clubIds.map((id,index)=>[id,index]));
    return eligible.sort((a,b)=>(points.get(b)||0)-(points.get(a)||0)||(tie?.get(b)||0)-(tie?.get(a)||0)||seed.get(a)-seed.get(b));
  }
  if(spec.qualificationInvites){
    const {from,mode,places,tieFrom}=spec.qualificationInvites;
    const ranked=mode==='placement'?distinct(from.flatMap(idsOf)):byPoints(from,tieFrom);
    event.stageInvites=Object.fromEntries(places.map(({stage,skip,take})=>[stage,ranked.slice(skip,skip+take)]));
    const invited=new Set(Object.values(event.stageInvites).flat());
    return clubIds.filter(id=>!invited.has(id));
  }
  if(spec.gridQualification){
    const {grid,regionals,open,closed}=spec.gridQualification;
    const ranked=byPoints(grid);
    if(closed)return distinct([...ranked.slice(0,10),...idsOf({from:closed,take:6})]);
    const challengers=byPoints(regionals).filter(id=>!ranked.includes(id)).slice(0,6);
    if(open)return distinct([...ranked.slice(10,16),...challengers,...idsOf({from:open,take:4})]);
    return clubIds.filter(id=>!ranked.includes(id)&&!challengers.includes(id));
  }
  const clubRegions=new Map(state.teams.map(team=>[team.id,team.region]));
  function allocatedSlots(rule){
    const slots={...(rule.regionSlots||rule.allocations)};
    const extra=clubRegions.get(events.get(rule.extraSlotFrom)?.championId);
    if(extra)slots[extra]=(slots[extra]||0)+1;
    return slots;
  }
  function worldsSlots(rule,ranked,qualificationTiebreaker=rule.qualificationTiebreaker){
    const winner=events.get(qualificationTiebreaker)?.championId;
    return Object.entries(allocatedSlots(rule)).flatMap(([local,take])=>{
      const order=ranked.filter(team=>clubRegions.get(team)===local);
      if(!order.length||clubRegions.get(winner)!==local)return order.slice(0,take);
      return distinct([...order.slice(0,take-1),winner,...order]).slice(0,take);
    });
  }
  if(spec.carry?.allocations){
    const pools=new Map(spec.carry.allocations.map(({region,from,take})=>[region,byPoints(from).filter(id=>state.teams.find(t=>t.id===id)?.region===region).slice(0,take)]));
    const getSeed=value=>{const [id,position]=value.split(':');return pools.get(id)?.[Number(position)-1];};
    if(spec.seedPairs){
      const seeds=seedOrder(2**Math.ceil(Math.log2(spec.seedPairs.flat().length)));
      const ordered=[];
      spec.seedPairs.flat().forEach((value,index)=>{ordered[seeds[index]]=getSeed(value);});
      if(ordered.every(Number.isInteger))return ordered;
    }
    return [...pools.values()].flat();
  }
  const pointSources=spec.pointSources||spec.pointsFrom;
  if(pointSources?.length&&!spec.finishOrder){
    const ranked=byPoints(pointSources);
    if(spec.tiebreakFor){
      const cut=allocatedSlots(events.get(spec.tiebreakFor))[region];
      const totals=pointTotals(pointSources);
      if(!cut||ranked.length<=cut||totals.get(ranked[cut-1])!==totals.get(ranked[cut]))return [];
      return ranked.filter(team=>totals.get(team)===totals.get(ranked[cut]));
    }
    const wildcard=spec.type==='worlds-wildcard'?spec:spec.placementSources?.map(x=>events.get(x.id||x.from||x)).find(e=>e?.type==='worlds-wildcard');
    if(wildcard){
      const regionSeeds=new Map();
      for(const key of pointSources){
        const major=events.get(key);
        if(major?.type!=='major')continue;
        const counts=new Map();
        for(const row of major.standings){
          const local=clubRegions.get(row.teamId);
          const index=counts.get(local)||0;
          counts.set(local,index+1);
          if(!regionSeeds.has(local))regionSeeds.set(local,[]);
          const seeds=regionSeeds.get(local);
          seeds[index]=(seeds[index]||0)+(row.points||0);
        }
      }
      const auto=Object.entries(Object.fromEntries(regionSeeds)).flatMap(([id,seeds])=>seeds.map((points,index)=>({id,index,points})))
        .sort((a,b)=>b.points-a.points||a.index-b.index).slice(0,8)
        .map(({id,index})=>ranked.filter(team=>clubRegions.get(team)===id)[index]).filter(Number.isInteger);
      if(spec===wildcard)return Object.entries(quota).flatMap(([id,take])=>ranked.filter(team=>clubRegions.get(team)===id&&!auto.includes(team)).slice(0,take));
      return distinct([...auto,...idsOf({from:wildcard.key,take:8})]);
    }
    if(spec.type==='lcq'){
      const worlds=events.get(spec.worldsEvent)||[...events.values()].find(e=>e.type==='worlds'&&e.from?.includes(event.key));
      if(spec.lcqMajors&&!majorRegions(spec.lcqMajors,events,clubRegions).ranked.slice(0,4).includes(region))return [];
      const eligible=worlds?worldsSlots(worlds,ranked,spec.qualificationTiebreaker):[];
      return distinct([...ranked,...clubIds]).filter(id=>!eligible.includes(id));
    }
    if(quota){
      const apacDecider=(spec.from||[]).find(id=>/major-apac-qualifier/.test(id));
      const kickoff=events.get(spec.extraSlotFrom);
      const seeds=kickoff?.winnerAutoQualifies===event.key?distinct([kickoff.championId,...ranked]):ranked;
      if(spec.type==='worlds'&&spec.lcqMajors){
        const {ranked:regionalOrder,finishes}=majorRegions(spec.lcqMajors,events,clubRegions);
        const base=worldsSlots(spec,seeds);
        const slots=new Map(), order=new Map();
        for(const id of base){
          const local=clubRegions.get(id);
          const index=slots.get(local)||0;
          const results=(finishes.get(local)||[]).map(rows=>rows[index]?.place??17);
          slots.set(local,index+1);
          order.set(id,{score:results.length?results.reduce((a,b)=>a+b,0)/results.length:17,last:results.at(-1)??17});
        }
        base.sort((a,b)=>order.get(a).score-order.get(b).score||order.get(a).last-order.get(b).last||seeds.indexOf(a)-seeds.indexOf(b));
        const qualifiers=spec.placementSources.slice().sort((a,b)=>regionalOrder.indexOf(events.get(a.id).region)-regionalOrder.indexOf(events.get(b.id).region));
        return distinct([...base,...qualifiers.flatMap(idsOf)]);
      }
      const base=Object.entries(allocatedSlots(spec)).flatMap(([id,take])=>id==='apac'&&apacDecider?idsOf({from:apacDecider,take}):seeds.filter(t=>clubRegions.get(t)===id).slice(0,take));
      const addFrom=(spec.from||[]).filter(x=>/(wildcard|lcq|last-chance)/i.test(x));
      const add=spec.lcqPlaces?addFrom.flatMap(id=>idsOf({from:id,take:1})):[];
      return distinct([...base,...add]);
    }
    if(spec.autoQualifierCount&&spec.placementSources?.length){
      const playIn=spec.placementSources.flatMap(rule=>idsOf({from:typeof rule==='string'?rule:rule.from||rule.id,take:spec.take||8}));
      return distinct([...ranked.filter(team=>!playIn.includes(team)).slice(0,spec.autoQualifierCount),...playIn]);
    }
    const count=limit(spec.historicalField||spec.teams,ranked.length);
    if(spec.gridWildcard){
      const {from,take,qualificationMode,eligibleCount}=spec.gridWildcard;
      const seed=(qualificationMode==='points'?byPoints(from):distinct(from.flatMap(idsOf))).slice(0,eligibleCount??Infinity);
      const wildcard=seed.slice(0,take);
      if(/outside/.test(spec.gridWildcard.eligibility||'')){
        const cut=ranked.slice(0,count-take);
        return distinct([...cut,...seed.filter(id=>!cut.includes(id)).slice(0,take),...ranked]).slice(0,count);
      }
      return distinct([...ranked.slice(0,count-take),...wildcard,...ranked]).slice(0,count);
    }
    return ranked.slice(0,count);
  }
  const from=[spec.entries||spec.from].flat().filter(Boolean).map(rule=>typeof rule==='string'&&Number.isInteger(spec.take)&&!quota?{from:rule,take:spec.take}:rule);
  if(spec.division)return divisionFields(state,region,events)[spec.division];
  let field=from.length?distinct(from.flatMap(idsOf)):clubIds;
  if(spec.invitesFrom){
    return distinct([...(events.get(spec.invitesFrom).directInvites||[]).filter(id=>allowed.has(id)),...field]);
  }
  if(spec.seededQualifier){
    const key=name=>name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
    const excluded=new Set([spec.excluded||spec.excludeFrom].flat().filter(Boolean).flatMap(idsOf));
    const names=new Map(state.teams.filter(club=>allowed.has(club.id)&&!excluded.has(club.id)).map(club=>[key(club.name),club.id]));
    const published=[...spec.seededQualifier.upper,...spec.seededQualifier.lower].flat().map(name=>names.get(key(name)));
    const add=field.filter(id=>!published.includes(id)&&!excluded.has(id));
    return published.map(id=>id??add.shift()).filter(Number.isInteger);
  }
  if(spec.excludeInvites||spec.fillInvites){
    let invites=priorBerths(state,spec.priorInvites||[],region);
    for(const rank of spec.inviteRankings||[]){
      invites=distinct([...invites,...byPoints(rank.from).filter(id=>!invites.includes(id)).slice(0,rank.take)]);
    }
    const named=(spec.invitedNames||[]).map(name=>state.teams.find(club=>club.region===region&&club.name.toLowerCase()===name.toLowerCase())?.id).filter(Number.isInteger);
    const limit=spec.excludeInvites||spec.fillInvites;
    invites=distinct([...invites,...named,...clubIds]).filter(id=>spec.excludeInvites||!field.includes(id)).slice(0,limit);
    if(!spec.excludeInvites)return [...invites,...field];
    const open=field.filter(id=>!invites.includes(id));
    if(!spec.closedSeeds)return open;
    const {prior,from,take}=spec.closedSeeds;
    const seeded=distinct([...priorBerths(state,prior,region),...byPoints(from),...open])
      .filter(id=>open.includes(id)).slice(0,take);
    event.directInvites=invites;
    event.invitedSeedCount=seeded.length;
    return [...seeded,...open.filter(id=>!seeded.includes(id))];
  }
  if(spec.circuitInvites==='grid')return distinct([...field,...clubIds]).slice(0,spec.historicalField);
  if(spec.circuitInvites==='qualifier'){
    const main=priorBerths(state,spec.excluded,region);
    const closed=field.filter(id=>!main.includes(id));
    event.invitedSeedCount=closed.length;
    event.qualifyingPlaces=32-main.length;
    return distinct([...closed,...clubIds]).filter(id=>!main.includes(id));
  }
  if(spec.divisionPlayIn){
    const direct=[events.get(`${region}-league`),events.get(`${region}-rlrs`)].flatMap(league=>priorBerths(state,league.entries,region));
    if(!spec.expandedQualifier)field=distinct([...field,...clubIds]);
    field=field.filter(id=>!direct.includes(id));
  }
  if(spec.excluded||spec.excludeFrom){
    const excluded=new Set([spec.excluded||spec.excludeFrom].flat().flatMap(idsOf));
    field=field.filter(id=>!excluded.has(id));
  }
  if(spec.maxStartsPerClub&&Number.isInteger(spec.advance?.take)){
    const siblings=[...events.values()].filter(e=>e.region===region&&e.maxStartsPerClub);
    const starts=id=>siblings.filter(e=>e.field.includes(id)).length;
    const remaining=siblings.filter(e=>e.startDate>=event.startDate).length;
    field=field.filter(id=>starts(id)<spec.maxStartsPerClub);
    if(archive)return field;
    const balanced=2*Math.max(1,Math.floor(field.length/(remaining+1)));
    if(spec.qualifierFieldLimit){
      const selected=new Set(field.sort((a,b)=>Number(b===state.userTeamId)-Number(a===state.userTeamId)||starts(a)-starts(b))
        .slice(0,Math.min(spec.qualifierFieldLimit,balanced)));
      field=clubIds.filter(id=>selected.has(id));
      event.simulatedAdvance=Math.min(spec.advance.take,Math.floor(field.length/2));
      return field;
    }
    field=field.sort((a,b)=>starts(a)-starts(b));
    // shortcut: distribute smaller documented open fields across dates, until complete registration lists are available.
    const carry=Math.min(spec.advance.take,balanced/2);
    event.simulatedAdvance=carry;
    field=field.slice(0,2*carry);
  }
  if(spec.addRegionalPool){
    field=distinct([...field,...clubIds]);
  }
  if(spec.invitedClubs?.length){
    const invited=spec.invitedClubs.map(row=>state.teams.find(t=>t.historyKey===row.key||t.name===row.name&&t.region===row.region)?.id).filter(Number.isInteger);
    field=distinct([...invited,...field]);
  }
  if(from.some(rule=>rule.from==='prior-season')&&Number.isInteger(spec.historicalField)&&field.length<spec.historicalField){
    field=distinct([...field,...clubIds]);
  }
  if(quota)field=Object.entries(quota).flatMap(([id,take])=>field.filter(t=>state.teams.find(c=>c.id===t)?.region===id).slice(0,take));
  return field.slice(0,limit(spec.historicalField||spec.teams,field.length));
}

function returningCores(state,event,events){
  const clubs=new Map(state.teams.map(team=>[team.id,team]));
  const matches=event.division?state.fixtures.filter(f=>f.eventId===event.id&&f.played):[];
  return Object.fromEntries(event.field.map(id=>{
    const leagueCore=events.get(`${event.region}-league`)?.historicalCores?.[id]??events.get(`${event.region}-rlrs`)?.historicalCores?.[id];
    if(!event.division&&Array.isArray(leagueCore))return [id,leagueCore];
    const starts=new Map();
    for(const f of matches){
      const lines=f.homeId===id?f.games?.[0]?.homeLines:f.awayId===id?f.games?.[0]?.awayLines:null;
      for(const row of lines||[])if(Number.isInteger(row.id))starts.set(row.id,(starts.get(row.id)||0)+1);
    }
    const lineup=clubs.get(id)?.lineup||[];
    const core=starts.size?[...starts].sort((a,b)=>b[1]-a[1]||Number(lineup.includes(b[0]))-Number(lineup.includes(a[0]))).slice(0,3).map(([player])=>player):[...lineup];
    return [id,core];
  }));
}

/** the kind the game knows an event by; a qualifier is no "open": winning one is no title and the board asks for none */
function kindOf(spec){
  if(spec.kind)return spec.kind;
  if(spec.id==='finals'||spec.type==='worlds')return 'worlds';
  const league=spec.division==='rlcs'||spec.division==='rlrs';
  if(!league&&(spec.qualifier||/qualifier|wildcard/.test(spec.type||'')||/-(play-in|promotion|groups|q\d-group)$|^world-groups$/.test(spec.id)))return 'lcq';
  return spec.region&&spec.region!=='world'?'open':'major';
}

function createEvents(era,offset){
  let next=offset||1000;
  return (era.events||[]).filter(event=>event.status!=='cancelled'&&event.status!=='unannounced').map((spec,index)=>({
    ...structuredClone(spec),key:spec.id,id:next++,name:spec.name,index:index+1,kind:kindOf(spec),historicalField:spec.stages?.[0]?.teams===null?null:spec.field,
    international:!spec.region||spec.region==='world',regionId:spec.region&&spec.region!=='world'?spec.region:null,
    startDate:spec.start,endDate:spec.end,stage:'pending',field:[],groups:[],slots:[],standings:[],
    groupBestOf:spec.bestOf||5,playoffBestOf:spec.bestOf||5,finalBestOf:spec.finalBestOf||spec.bestOf||5,historicalStage:0,
  }));
}

function progress(state, native, archives){
  const events=new Map(state.events.map(event=>[event.key,event]));
  let advanced;
  do{
  advanced=false;
  for(const event of state.events){
    if(event.stage==='done'||state.currentDate<event.startDate)continue;
    if(event.stage==='pending'){
      const dependencies=[event.from,event.entries,event.pointsFrom,event.pointSources,event.excluded||event.excludeFrom,event.after,event.gridWildcard?.from,
        event.qualificationInvites?.from,event.qualificationInvites?.tieFrom,
        event.qualificationTiebreaker,event.invitesFrom,event.closedSeeds?.from,event.division?`${event.region}-play-in`:null,...(event.carry?.allocations||[]).map(a=>a.from),
        ...(event.inviteRankings||[]).map(a=>a.from)].flat().filter(Boolean);
      if(dependencies.some(rule=>{
        const id=typeof rule==='string'?rule:rule.id||rule.from;
        return id!=='region'&&id!=='prior-season'&&id!==event.key&&events.get(id)?.stage!=='done';
      }))continue;
      const archive=archives?.[event.key];
      event.field=fieldFor(state,event,event,events,!!archive);
      if((event.tiebreakFor||event.type==='lcq'&&event.lcqMajors)&&!event.field.length){
        event.stage='done';
        event.qualificationSkipped=true;
        advanced=true;
        continue;
      }
      const reserve=event.invitedSeedCount||event.stages?.[0]?.seededTop||0;
      event.phase={prefix:'A',field:event.field.slice(reserve),reserved:event.field.slice(0,reserve)};
      if(archive){
        if(archive.openingStages){
          const separatePlayIn=['2','3'].includes(state.historical.activeKey)&&/^(na|eu)-open$/.test(event.key)&&events.has(`${event.region}-play-in`);
          event.stages=separatePlayIn?archive.openingStages.slice(0,1):archive.openingStages;
        }
        const allowed=new Set(event.phase.field);
        const excluded=new Set(state.teams.filter(club=>!allowed.has(club.id)).map(club=>club.id));
        archivedQualifiers.drawPools(state,event,archive,state.teams,excluded);
        if((event.stages?.[0]?.format||event.format)==='swiss'){
          event.field=event.archivedDraw.entries.filter(entry=>!entry.ineligible)
            .map(entry=>native.materializeQualifierTeam(state,event,entry));
        }
        event.phase.field=event.field;
      }
      event.stage='groups';
    }
    syncFixtureResults(state,event,native);
    const rules=event.stages?.length?event.stages:[event];
    const p=event.phase;
    const originalRule=rules[event.historicalStage];
    const finalQualifier=event.qualifyingPlaces&&event.historicalStage===rules.length-1;
    const adjusted=event.simulatedAdvance||(finalQualifier?event.qualifyingPlaces:0);
    const rule=adjusted?{...originalRule,advance:typeof originalRule.advance==='object'?
      {...originalRule.advance,take:adjusted}:adjusted}:originalRule;
    if(rule.start && state.currentDate<rule.start)continue;
    let order;
    const archive=archives?.[event.key];
    const nextArchive=event.archivedDraw&&event.historicalStage>0&&archive?.following?.[event.historicalStage-1];
    if(nextArchive?.length&&!event.archivedExtraDraws?.[event.historicalStage])archivedQualifiers.drawNextPools(state,event,archive,nextArchive);
    const poolDraw=event.historicalStage===0&&rule.format==='double-elimination'?event.archivedDraw:
      event.archivedExtraDraws?.[event.historicalStage];
    if(poolDraw){
      event.stage='playoffs';
      const carry=event.historicalStage+1<rules.length&&archive?.following?.[event.historicalStage];
      order=archivedQualifiers.playPools(state,event,poolDraw,rule,native,bracket,addSlot,carry,archive);
      if(carry&&order){
        event.historicalStage++;
        event.phase={...p,prefix:String.fromCharCode(65+event.historicalStage),archivedAdvancers:order};
        advanced=true;
        continue;
      }
      if(order&&!event.stages?.length)event.simulatedAdvance=Math.min(order.length,
        typeof rule.advance==='object'?rule.advance.take:rule.advance??order.length);
    }
    else if(p.field.length<2)order=p.field;
    else if(rule.format==='round-robin'||rule.format==='series-of')order=groupStage(state,event,p,rule,native);
    else if(rule.format==='double-elimination-groups')order=eliminationGroups(state,event,p,rule,native);
    else if(rule.format==='swiss')order=swissStage(state,event,p,rule,native);
    else if(rule.format==='gsl')order=gslStage(state,event,p,rule,native);
    else if(['single-elimination','double-elimination','hybrid','page-playoff'].includes(rule.format)){
      event.stage='playoffs';
      order=elimination(state,event,p,rule,native);
    }else throw new Error(`Unsupported historical stage ${event.name} (${rule.format}).`);
    if(!order)continue;
    if(p.orderGroups)event.qualificationGroups=p.orderGroups;
    event.ordered=distinct([...(event.earlyQualifiers||[]),...order,...(event.ordered||event.field)]);
    event.phase=null;
    event.historicalStage++;
    advanced=true;
    if(event.historicalStage<rules.length){
      const next=rules[event.historicalStage];
      const direct=rule.advance?.passDirect||0;
      if(direct)event.earlyQualifiers=order.slice(0,direct);
      const qualified=order.slice(direct,limit(rule.advance?.take??rule.advance,order.length));
      const holding=event.invitedSeedCount&&!next.invitePhase&&p.reserved?.length;
      const reserves=holding?[]:p.reserved||[];
      const additions=next.invited||next.mainFieldInvites||0;
      const invites=event.stageInvites?.[event.historicalStage];
      const fill=!invites&&additions?event.field.filter(id=>!qualified.includes(id)).slice(0,additions):[];
      if(invites)event.field=distinct([...event.field,...invites]);
      const field=distinct([...reserves,...(invites||[]),...qualified,...fill]);
      event.phase={prefix:String.fromCharCode(65+event.historicalStage),field:field.slice(0,limit(next.teams,field.length)),reserved:holding?p.reserved:[]};
      continue;
    }
    event.stage='done';
    if(event.finishOrder){
      event.ordered=distinct(event.finishOrder.flatMap(rule=>{
        const source=rule.from===event.key?event.ordered:(events.get(rule.from)?.standings||[]).map(x=>x.teamId);
        return source.slice(rule.skip||0,(rule.skip||0)+limit(rule.take,source.length));
      }));
    }
    const groupPoints=gridGroupPoints(event);
    if(groupPoints.size)event.gridGroupPointsRecorded=true;
    event.standings=event.ordered.map((teamId,index)=>({teamId,placement:index+1,points:(event.points?.[index]||0)+(groupPoints.get(teamId)||0),prize:0}));
    if(event.division||event.key==='finals'||/(?:-promotion|-rlrs-regional|-regional)$/.test(event.key)){
      event.historicalCores=returningCores(state,event,events);
    }
    event.championId=event.standings[0]?.teamId??null;
    native.awardTitle?.(state,event);
    for(const row of event.standings){
      if(row.points&&!['grid','prime'].includes(event.pointsPool))state.ranking[row.teamId]=(state.ranking[row.teamId]||0)+row.points;
    }
  }
  }while(advanced);
}

module.exports={createEvents,progress,pairRoundRobin,bracket,roundDate,fieldFor,priorPlacement,priorBerths,restoreUnplayedSets};
