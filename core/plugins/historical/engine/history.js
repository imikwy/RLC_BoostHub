"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const assert = require('node:assert/strict');
const tournaments = require('./tournaments');
const broadcast = require('./themes');
const historicalTitles = require('./titles');
const {registrationKey} = require('./pools');
const pictures = require('./pictures');
const defaultData = () => require('./data').history();
const endMessage = 'You have reached the end of the recorded RLCS timeline. You can still review your results and squad in this save.';
const crestIndexes = new WeakMap();
const placeholderIndexes = new WeakMap();

function placeholderIds(artwork){
  if(!placeholderIndexes.has(artwork))placeholderIndexes.set(artwork,new Set(artwork.placeholders));
  return placeholderIndexes.get(artwork);
}

function clubCrest(artwork,era,region,identity,name){
  const table=artwork.teams?.[era];
  if(!table)return;
  const label=token(name);
  const exact=table[`${identity}|${label}`];
  if(exact)return exact;
  // Registrations from different events can have different historical keys.
  if(!crestIndexes.has(table)){
    const index=new Map();
    for(const [key,crest] of Object.entries(table)){
      if(key.includes(':archive:'))continue;
      const byName=key.split(':',1)[0]+key.slice(key.indexOf('|'));
      index.set(byName,index.has(byName)&&index.get(byName)?.id!==crest.id?null:crest);
    }
    crestIndexes.set(table,index);
  }
  return crestIndexes.get(table).get(`${region}|${label}`);
}
const CLAMP = (v,low,high)=>Math.max(low,Math.min(high,v));
const REGIONS={eu:['Europe','EU'],na:['North America','NA'],oce:['Oceania','OCE'],sam:['South America','SAM'],mena:['Middle East & North Africa','MENA'],apac:['Asia-Pacific','APAC'],apacn:['Asia-Pacific North','APAC N'],apacs:['Asia-Pacific South','APAC S'],ssa:['Sub-Saharan Africa','SSA']};
const token = value => String(value||'').replace(/ \(20\d{2}\)$/,'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const nationKey = value => ['england','scotland','wales','northernireland','unitedkingdom','greatbritain','uk'].includes(token(value))?'uk':token(value);
const spanAge = (player,delta) => player.historyAge==null?player.age:CLAMP(player.historyAge+delta,15,40);
const managedClubId = state => state.mode==='player'?null:state.userTeamId;

function regionRecord(id){
  const [name,short]=REGIONS[id]||[id,id.toUpperCase()];
  return {id,name,short};
}

function setClubCrest(club,logo,lum){
  if(club.logo!==logo)delete club.logoLumHi;
  club.logo=logo;
  club.logoLum=lum||0;
}

function applyBrand(team,row,state){
  const artwork=defaultData().artwork;
  const crest=row.logo&&!placeholderIds(artwork).has(row.logo)&&pictures.has(row.logo)?{id:row.logo,lum:row.logoLum}:null;
  if(team.name!==row.name||!crest||team.logo!==`custom:${crest.id}`){
    team.name=row.name;
    team.abbrev=row.tag||team.abbrev;
    team.colors=row.colors||team.colors;
    setClubCrest(team,crest?`custom:${crest.id}`:pictures.crest(team),crest?.lum);
  }
  if(state.userTeamId===team.id)state.userRegion=row.region;
  team.region=row.region;
  team.historySeed=row.seed||999;
}

function addClub(state,row,native){
  const id=Math.max(0,...state.teams.map(t=>t.id),...(state.historical.inactive||[]).map(t=>t.id))+1;
  const baseline=Math.round(row.starters.reduce((n,p)=>n+p.rating,0)/Math.max(1,row.starters.length));
  const team={id,name:row.name,region:row.region,abbrev:row.tag,colors:row.colors,logo:null,logoLum:0,
    playerIds:[],lineup:[],budget:native.budget(baseline,state.economy==='real'),wageBudget:2800,custom:true,
    origName:row.name,followers:Math.max(250,250+Math.pow(baseline-55,2)*5),historyKey:row.key};
  applyBrand(team,row,state);
  state.teams.push(team);
  return team;
}

function addPlayer(state,row,owner,native){
  const id=state.players.reduce((next,p)=>Math.max(next,p.id+1),state.nextId||1);
  state.nextId=id+1;
  const p=native.makeCustomPlayer({...row,photo:pictures.photo(row.photo),nation:row.nation||row.country},{id,teamId:owner?.id??-1});
  if(state.economy==='real'){
    p.wage=native.wageFor(p,state);
    p.econ='real';
  }
  p.historyKey=row.key;
  p.historyBaseline=row.rating;
  p.historyAge=p.age;
  p.historyOwner=owner?.id??null;
  if(row.home)p.home=row.home;
  p.freeAgent=!owner;
  p.contractSeasons=owner?3:0;
  state.players.push(p);
  return p;
}

function archiveTeam(state,team){
  state.historical.inactive.push(team);
  for(const p of state.players){
    if(p.teamId!==team.id)continue;
    p.teamId=p.archivalSlot?-2:-1;
    p.retired=Boolean(p.archivalSlot)||p.retired;
    p.freeAgent=!p.archivalSlot;
    p.contractSeasons=0;
  }
}

function transferWindows(state,data=defaultData()){
  return (data.eras[state.season-1]?.transferWindows||[]).filter(window=>
    !window.regions||window.regions.includes(state.userRegion));
}

function transferWindow(state,date=state.currentDate,data=defaultData()){
  const windows=transferWindows(state,data);
  const active=windows.find(w=>w.from<=date&&date<=w.to);
  if(active)return {open:true,kind:active.kind,closesOn:active.to,opensOn:active.from};
  const next=windows.find(w=>date<w.from)||data.eras[state.season]?.transferWindows?.[0];
  return {open:false,kind:'closed',nextOpens:next?.from??null};
}

function transferWindowKey(state,date){
  const window=transferWindow(state,date);
  return window.open?`${state.season}:${window.opensOn}`:null;
}

function applyDatedCrests(clubs,date,data){
  const timelines=data.artwork?.datedTeams;
  if(!timelines)return;
  for(const club of clubs){
    const identity=club.historyKey||`${club.region}:${token(club.name)}`;
    const track=timelines[identity];
    const crest=track?.versions.findLast(row=>row.from<=date);
    if(!crest||!pictures.has(crest.id))continue;
    const current=club.logo?.replace(/^custom:/,'');
    if(current===crest.id&&club.logoLum===crest.lum)continue;
    if(current&&!pictures.isDrawn(club)&&!placeholderIds(data.artwork).has(current)&&!track.replaces.includes(current)&&!track.versions.some(row=>row.id===current))continue;
    setClubCrest(club,`custom:${crest.id}`,crest.lum);
  }
}

function applyArtwork(state,data){
  const artwork=data.artwork;
  if(!artwork?.players||!artwork.teams)return;
  const placeholders=placeholderIds(artwork);
  function canApply(record,key){
    const id=key?.replace(/^custom:/,'');
    return record&&(!id||placeholders.has(id)||record.replaces?.includes(id));
  }
  const photos=artwork.players[state.historical.activeKey];
  for(const player of state.players){
    const photo=photos&&Object.hasOwn(photos,player.historyKey)?photos[player.historyKey]:null;
    if(player.custom&&!player.isUser&&player.historicalAliasOf==null&&canApply(photo,player.customPhoto)&&pictures.has(photo.id))player.customPhoto=photo.id;
  }
  function addCrests(clubs,year){
    for(const club of clubs){
      const record=clubCrest(artwork,year,club.region,club.historyKey,club.name);
      const crest=record&&!placeholders.has(record.id)&&pictures.has(record.id)?record:null;
      if(crest&&(pictures.isDrawn(club)||canApply(crest,club.logo)))setClubCrest(club,`custom:${crest.id}`,crest.lum);
      else if(!club.logo)setClubCrest(club,pictures.crest(club),0);
    }
  }
  addCrests(state.teams,state.historical.activeKey);
  applyDatedCrests(state.teams,state.currentDate,data);
  for(const season of state.seasonHistory||[]){
    const era=data.eras[season.season-1];
    addCrests(season.teams||[],era?.key);
    if(era)applyDatedCrests(season.teams||[],era.end,data);
  }
}

function prepareLoad(state,data=defaultData(),native){
  if(!state.historical)return;
  if(state.mode==='player'){
    const club=state.teams.find(team=>team.id===state.userTeamId);
    if(club)state.userRegion=club.region;
  }
  tournaments.restoreUnplayedSets(state);
  const era=data.eras[state.season-1];
  if(era?.key===state.historical.activeKey&&!state.historical.transferCalendarVersion){
    const preseason=era.transferWindows?.find(w=>w.kind==='pre-season');
    // Older saves could land directly on the opener before getting a chance to sign anyone.
    if(preseason&&state.currentDate===era.start&&state.lastProcessedDate===era.start&&
        !state.pendingMatch&&!state.fixtures?.length&&state.events?.length&&state.events.every(event=>event.stage==='pending')&&
        !state.pendingDeals?.length&&!state.pendingReplies?.length&&
        !state.offersOut?.some(offer=>['pending','fee_accepted'].includes(offer.status))&&
        !state.players.some(player=>player.signedDate>=preseason.from)){
      state.currentDate=state.lastProcessedDate=preseason.from;
    }
    state.historical.transferCalendarVersion=1;
  }
  broadcast.applyThemes(state);
  const audit=data.playerIdentities;
  if(native){
    datedBrands(state,native,data);
    restoreLimitlessRegistrations(state,data);
  }
  if(!audit||state.historical.playerIdentityVersion===audit.version){
    if(native)datedSignings(state,native,data);
    applyArtwork(state,data);
    historicalTitles.restore(state,data);
    return;
  }
  const clubs=new Map([...state.teams,...(state.historical.inactive||[])].map(club=>[club.id,club]));
  const entries=new Map();
  const transfers=new Set(state.historical.userTransfers||[]);
  for(const player of state.players){
    if(player.isUser||player.historicalAliasOf!=null)continue;
    const existing=player.historyKey;
    const owner=clubs.get(player.historyOwner)||clubs.get(player.teamId);
    const key=existing?audit.contexts[existing]?.[owner?.region]||audit.aliases[existing]||existing:
      (player.custom||player.real)&&audit.handles[`${token(player.name)}:${nationKey(player.nation)}`];
    if(!key)continue;
    player.historyKey=key;
    if(!entries.has(key))entries.set(key,[]);
    entries.get(key).push(player);
  }
  const spare=new Set();
  function priority(player){
    return [Number(player.teamId===state.userTeamId),Number(transfers.has(player.id)),Number(!player.retired&&player.teamId>=0),
      (player.season?.games||0)+(player.career?.games||0),-player.id];
  }
  for(const players of entries.values()){
    if(players.length<2)continue;
    players.sort((a,b)=>{
      const left=priority(a),right=priority(b);
      return right.map((value,i)=>value-left[i]).find(Boolean)||0;
    });
    const [keep,...copies]=players;
    for(const duplicate of copies){
      // Keep old match and transfer references addressable while retiring the duplicate registration.
      duplicate.historicalAliasOf=keep.id;
      delete duplicate.historyKey;
      duplicate.teamId=-2;
      duplicate.retired=true;
      duplicate.freeAgent=false;
      spare.add(duplicate.id);
    }
  }
  if(spare.size){
    for(const club of state.teams){
      if(!club.playerIds.some(id=>spare.has(id)))continue;
      club.playerIds=club.playerIds.filter(id=>!spare.has(id));
      club.lineup=[...new Set([...club.lineup.filter(id=>!spare.has(id)),...club.playerIds])].slice(0,3);
    }
  }
  state.historical.playerIdentityVersion=audit.version;
  if(native)datedSignings(state,native,data);
  applyArtwork(state,data);
  historicalTitles.restore(state,data);
}

function updateAgeAndRating(player,row,difference){
  player.name=row.name;
  if(row.nation)player.nation=row.nation;
  if(row.age!=null)player.age=row.age;
  else player.age=spanAge(player,difference);
  if(row.rating!=null){
    const gained=(player.ratingExact??player.rating)-(player.historyBaseline??player.rating);
    player.ratingExact=CLAMP(row.rating+gained,40,99);
    player.rating=Math.floor(player.ratingExact);
    if(row.potential!=null)player.potential=CLAMP(Math.max(player.rating,row.potential+Math.max(0,gained)),40,99);
    player.historyBaseline=row.rating;
  }
  player.historyAge=player.age;
  if(pictures.has(row.photo))player.customPhoto=row.photo;
}

function teamsAndPlayers(state,era,rosters,native,initial=false){
  const progress=state.historical;
  const managed=managedClubId(state);
  const oldEra=progress.activeKey;
  const oldYear=oldEra?Number(rosters[oldEra].snapshotDate.slice(0,4)):Number(era.start.slice(0,4));
  const year=Number(era.start.slice(0,4));
  const yearDelta=initial?0:Math.max(0,year-Number(progress.startDate?.slice(0,4)||oldYear));
  const newDataset=rosters[era.key];
  assert(newDataset,`Missing rosters for ${era.key}`);
  const newTeams=newDataset.teams;
  const aliveByKey=new Map(state.teams.map(t=>[t.historyKey||`${t.region}:${token(t.name)}`,t]));
  const inactiveByKey=new Map(progress.inactive.map(t=>[t.historyKey,t]));
  const unarchive=team=>{
    if(!team)return null;
    progress.inactive=progress.inactive.filter(t=>t.id!==team.id);
    state.teams.push(team);
    return team;
  };
  const playersByKey=new Map(state.players.filter(p=>!p.isUser&&p.historicalAliasOf==null&&(p.historyKey||p.custom)&&!p.name.startsWith('Open Bench'))
    .map(p=>[p.historyKey||token(p.name),p]));
  const oldLineups=new Map(state.teams.map(t=>[t.id,[...t.lineup]]));
  const nextClubs=[];
  const assignments=new Map();
  const startersByTeam=new Map();
  for(const club of newTeams){
    const priorKeys=[club.key,...(club.previousKeys||[])];
    const team=priorKeys.map(key=>aliveByKey.get(key)).find(Boolean)||unarchive(inactiveByKey.get(club.key))||addClub(state,club,native);
    if(nextClubs.includes(team))throw new Error(`Ambiguous historical club: ${club.name}`);
    team.historyKey=club.key;
    applyBrand(team,club,state);
    nextClubs.push(team);
    startersByTeam.set(team.id,club.starters.map(row=>row.key));
    for(const row of [...club.starters,...(club.substitutes||[])]){
      if(!assignments.has(row.key))assignments.set(row.key,{row,team});
    }
  }
  const retained=new Set();
  const candidates=new Set(nextClubs.map(t=>t.id));
  for(const event of era.events.filter(e=>e.division||e.circuitInvites)){
    for(const rule of (event.entries||[]).filter(r=>r.from==='prior-season')){
      for(const id of tournaments.priorPlacement(state,rule)){
        const club=state.teams.find(t=>t.id===id&&t.region===event.region);
        if(!club||candidates.has(id))continue;
        const core=progress.priorEvents[rule.stage]?.cores?.[id]||oldLineups.get(id)||[];
        const remaining=state.players.filter(p=>core.includes(p.id)&&p.teamId===id&&!p.retired&&!assignments.has(p.historyKey));
        if(remaining.length<(rule.minReturningStarters||2))continue;
        retained.add(id);
        candidates.add(id);
        nextClubs.push(club);
      }
    }
  }
  const owned=native.teamById(state,state.userTeamId);
  if(owned&&!nextClubs.includes(owned)){
    owned.historySeed=999;
    nextClubs.push(owned);
  }
  const nextIds=new Set(nextClubs.map(t=>t.id));
  const preservedTransfers=new Set(progress.userTransfers||[]);
  const existingPlayers=new Set(state.players.map(p=>p.id));
  for(const [key,{row,team}] of assignments){
    let player=playersByKey.get(key);
    if(!player)player=addPlayer(state,row,team,native);
    else {
      player.historyKey=key;
      updateAgeAndRating(player,row,yearDelta);
      if(player.retired){player.retired=false;player.teamId=-1;player.freeAgent=true;}
      if(player.teamId!==team.id&&!preservedTransfers.has(player.id)&&
          player.teamId!==managed&&team.id!==managed){
        player.teamId=team.id;
        player.freeAgent=false;
        player.contractSeasons=Math.max(2,player.contractSeasons||0);
      }
    }
    player.historyOwner=team.id;
  }
  const marketKeys=new Set((newDataset.freeAgents||[]).map(row=>row.key));
  for(const row of newDataset.freeAgents||[]){
    if(assignments.has(row.key))continue;
    const player=playersByKey.get(row.key);
    if(player){
      updateAgeAndRating(player,row,yearDelta);
      if(player.teamId<0){player.retired=false;player.teamId=-1;player.freeAgent=true;}
    }
    else addPlayer(state,row,null,native);
  }
  for(const p of state.players){
    if(existingPlayers.has(p.id)&&p.historyKey&&!assignments.has(p.historyKey)&&!marketKeys.has(p.historyKey)){
      p.age=spanAge(p,yearDelta);
      p.historyAge=p.age;
    }
    if(p.historyKey&&!assignments.has(p.historyKey)&&p.teamId>=0&&p.teamId!==managed&&!retained.has(p.teamId)&&!preservedTransfers.has(p.id)){
      p.teamId=-1;
      p.freeAgent=true;
      p.contractSeasons=0;
    }
  }
  const outgoing=state.teams.filter(t=>!nextIds.has(t.id));
  for(const club of outgoing)archiveTeam(state,club);
  state.teams=nextClubs;
  const activePlayers=state.players.filter(p=>!p.retired&&!p.isUser);
  for(const team of state.teams){
    let current=activePlayers.filter(p=>p.teamId===team.id);
    if(current.length<3){
      const recommendations=[...assignments.values()].filter(a=>a.team===team).map(a=>state.players.find(p=>p.historyKey===a.row.key&&!p.retired)).filter(Boolean);
      for(const p of recommendations.filter(p=>p.teamId<0&&!preservedTransfers.has(p.id))){
        if(current.length>=3)break;
        p.teamId=team.id;p.freeAgent=false;p.contractSeasons=2;
        current.push(p);
      }
    }
    if(current.length<3){
      const pool=activePlayers.filter(p=>p.teamId<0&&!preservedTransfers.has(p.id)&&p.historyKey&&p.age>=15)
        .sort((a,b)=>Number(b.home===team.region)-Number(a.home===team.region)||b.rating-a.rating);
      for(const p of pool.slice(0,3-current.length)){
        p.teamId=team.id;p.freeAgent=false;p.contractSeasons=2;
        current.push(p);
      }
    }
    assert(current.length>=3,`Insufficient historical player pool for ${team.name}`);
    const valid=new Set(current.map(p=>p.id));
    const user=state.players.find(p=>p.isUser&&p.teamId===team.id);
    if(user)valid.add(user.id);
    team.playerIds=[...valid];
    const old=(oldLineups.get(team.id)||[]).filter(p=>valid.has(p));
    const seeded=(startersByTeam.get(team.id)||[]).map(key=>current.find(p=>p.historyKey===key)?.id).filter(Number.isInteger);
    const ordered=!initial&&team.id===managed?[...old,...seeded]:[...seeded,...old];
    team.lineup=[...new Set([...ordered,...team.playerIds])].slice(0,3);
    team.playerIds=[...new Set([...team.lineup,...team.playerIds])];
    team.wageBudget=Math.max(team.wageBudget||0, Math.ceil(current.reduce((sum,p)=>sum+(p.wage||0),0)*1.1));
  }
  for(const p of state.players){
    if(p.teamId!==-1||!p.historyKey||assignments.has(p.historyKey)||marketKeys.has(p.historyKey)||preservedTransfers.has(p.id))continue;
    p.teamId=-2;
    p.freeAgent=false;
    p.retired=true;
  }
  state.regions=[...new Set([...era.regions,...state.teams.map(t=>t.region)])].map(regionRecord);
  const activeIds=new Set(state.teams.map(t=>t.id));
  for(const collection of ['offersIn','offersOut','pendingDeals','pendingReplies']){
    // Keep completed transaction records and close only pending links to departed clubs.
    for(const item of state[collection]||[]){
      if(item.status!=='pending')continue;
      if(['teamId','fromId','toId','buyerId','sellerId'].some(key=>Number.isInteger(item[key])&&item[key]>0&&!activeIds.has(item[key])))item.status='expired';
    }
  }
  if(state.mode==='player'){
    for(const offer of state.careerMove?.offers||[]){
      if(['pending','countered','agreed'].includes(offer.status)&&!activeIds.has(offer.clubId))offer.status='expired';
    }
  }
  progress.activeKey=era.key;
  progress.startDate=era.start;
}

function recordTransfer(state,player,from,to){
  if(!state.historical||!player)return;
  player.freeAgent=!to&&!player.archivalSlot;
  if(!to&&player.archivalSlot)player.retired=true;
  if(state.mode==='player'){
    if(player.id!==state.userPlayerId)return;
    if(to?.region)state.userRegion=to.region;
  }else if(from?.id!==state.userTeamId&&to?.id!==state.userTeamId)return;
  const saved=state.historical.userTransfers||(state.historical.userTransfers=[]);
  if(!saved.includes(player.id))saved.push(player.id);
}

function releasePlayer(state,id,rng,native){
  const player=native.playerById(state,id);
  const club=native.teamById(state,state.userTeamId);
  if(!club||!player||player.retired||player.isUser||player.teamId!==club.id||!club.playerIds.includes(id)){
    return {ok:false,error:'Choose a player from your own squad.'};
  }
  if(state.pendingMatch!=null)return {ok:false,error:'Finish the current match before releasing a player.'};
  if(state.pendingDeals?.some(deal=>deal.playerId===id)){
    return {ok:false,error:'This player already has a transfer in progress.'};
  }
  const remaining=club.playerIds.filter(other=>{
    const teammate=native.playerById(state,other);
    return other!==id&&teammate&&!teammate.isUser&&!teammate.retired;
  });
  if(remaining.length<3)return {ok:false,error:'Sign a replacement first. Your squad needs at least three players.'};

  const lineup=[...club.lineup];
  native.refuseAllOffersFor(state,id);
  state.pendingReplies=(state.pendingReplies||[]).filter(reply=>reply.data?.playerId!==id);
  for(const kind of ['free','renew'])delete state.negotiations?.[`${kind}:${id}:${state.season}`];
  delete player.noOffersUntil;
  delete player.historyMarketUntil;
  delete player.historyRegistrationEligible;
  native.completeTransfer(state,player,club,null,0,0,0,rng);
  club.lineup=historicalLineup({lineup},remaining);
  native.pushInbox(state,{type:'transfer_done',title:`${player.name} released`,
    body:`${player.name} is now a free agent.`,link:'squad'});
  return {ok:true};
}

function historicalLineup(team,available){
  const allowed=new Set(available);
  return [...new Set([...team.lineup.filter(id=>allowed.has(id)),...available])].slice(0,3);
}

function restoreQualificationRoutes(state,era){
  const updates=era.events.filter(rule=>rule.seasonXRoute||rule.qualificationUpdate);
  if(!updates.length)return;
  const known=new Map(state.events.map(event=>[event.key,event]));
  const linked=new Set((state.fixtures||[]).map(fixture=>fixture.eventId));
  const undrawn=live=>live.stage==='pending'&&!live.archivedDraw&&!live.phase&&!live.field?.length&&!live.slots?.length&&!linked.has(live.id);
  const useLCQRoutes=!state.events.some(e=>e.type==='lcq'&&!e.lcqMajors&&!undrawn(e))&&
    updates.filter(e=>e.type==='lcq').every(e=>known.has(e.id)||e.start>=state.currentDate);
  let nextId=Math.max(999,...state.events.map(event=>event.id))+1;
  const originalCount=state.events.length;
  for(const rule of updates){
    if((rule.lcqMajors||rule.tiebreakFor)&&!useLCQRoutes)continue;
    const live=known.get(rule.id);
    if(live?.seasonXRoute||live?.qualificationUpdate||live&&!undrawn(live))continue;
    const needed=[rule.after,rule.invitesFrom,rule.qualificationInvites?.from,rule.qualificationInvites?.tieFrom,rule.pointSources,
      rule.type==='worlds'?rule.from:[],rule.qualificationTiebreaker,(rule.entries||[]).map(entry=>entry.from)].flat().filter(Boolean);
    if(needed.some(key=>!known.has(key)))continue;
    if(!live){
      if(!rule.addedQualifier||rule.start<state.currentDate)continue;
      const [event]=tournaments.createEvents({events:[rule]},nextId++);
      event.index=state.events.length+1;
      state.events.push(event);
      known.set(rule.id,event);
      continue;
    }
    if(rule.qualificationUpdate){
      for(const key of ['qualificationUpdate','qualificationInvites','pointSources','stages','from','placementSources','lcqMajors',
        'worldsEvent','tiebreakFor','qualificationTiebreaker'])if(Object.hasOwn(rule,key))live[key]=rule[key];
    }
    for(const key of ['seasonXRoute','entries','invitesFrom','after','gridQualification','gridWildcard']){
      if(Object.hasOwn(rule,key))live[key]=rule[key];
    }
  }
  if(state.events.length>originalCount)broadcast.applyThemes(state);
}

function restoreUndrawnQualifiers(state,native,data=defaultData()){
  const era=data.eras[state.season-1];
  if(!era||era.key!==state.historical.activeKey)return;
  restoreQualificationRoutes(state,era);
  if(!state.historical.qualifierCalendarVersion){
    const known=new Map(state.events.map(event=>[event.key,event]));
    const pack=era.events.filter(event=>event.addedQualifier&&!event.seasonXRoute&&!event.qualificationUpdate);
    const additions=new Map(pack.map(event=>[event.id,event]));
    let nextId=Math.max(999,...state.events.map(event=>event.id))+1;
    const originalCount=state.events.length;
    for(const rule of era.events){
      const live=known.get(rule.id);
      if(!live||live.stage!=='pending'||live.field?.length||live.slots?.length||state.fixtures.some(fx=>fx.eventId===live.id))continue;
      if(rule.seededQualifier&&rule.start>=state.currentDate){
        Object.assign(live,{name:rule.name,start:rule.start,end:rule.end,startDate:rule.start,endDate:rule.end,
          playingDates:rule.playingDates,seededQualifier:rule.seededQualifier});
      }
      const required=[...(rule.entries||[]).map(entry=>entry.from),...(rule.pointSources||[])].filter(id=>additions.has(id));
      if(!required.length||required.some(id=>!known.has(id)&&additions.get(id).start<state.currentDate))continue;
      for(const id of required){
        if(known.has(id))continue;
        const [event]=tournaments.createEvents({events:[additions.get(id)]},nextId++);
        event.index=state.events.length+1;
        state.events.push(event);
        known.set(id,event);
      }
      for(const key of ['entries','pointSources','fillInvites','priorInvites','inviteRankings','invitedNames','groupSeeds']){
        if(Object.hasOwn(rule,key))live[key]=rule[key];
      }
    }
    state.historical.qualifierCalendarVersion=1;
    if(state.events.length>originalCount)broadcast.applyThemes(state);
  }
  const expanded=new Map(era.events.filter(e=>e.qualifierFieldLimit).map(e=>[e.id,e.qualifierFieldLimit]));
  const pending=state.events.filter(e=>e.stage==='pending'&&!e.qualifierFieldLimit&&expanded.has(e.key));
  if(!pending.length)return;
  const regions=new Set(pending.map(e=>e.region));
  const clubKeys=new Set(state.teams.map(t=>t.historyKey));
  const players=new Map(state.players.filter(p=>p.historyKey&&p.historicalAliasOf==null).map(p=>[p.historyKey,p]));
  const protectedIds=new Set([...(state.historical.userTransfers||[]),
    ...(state.pendingReplies||[]).map(reply=>reply.data?.playerId)]);
  const available=row=>{
    const player=players.get(row.key);
    return !player||(!player.isUser&&player.teamId<0&&!protectedIds.has(player.id));
  };
  for(const row of data.rosters[era.key].teams){
    if(row.level!=='qualifier'||!regions.has(row.region)||clubKeys.has(row.key)||!row.starters.every(available))continue;
    const archived=state.historical.inactive.find(t=>t.historyKey===row.key);
    const club=archived||addClub(state,row,native);
    if(archived){
      state.historical.inactive=state.historical.inactive.filter(t=>t.id!==club.id);
      applyBrand(club,row,state);
      state.teams.push(club);
    }
    const members=[...row.starters,...row.substitutes.filter(available)].map(record=>{
      const player=players.get(record.key)||addPlayer(state,record,club,native);
      updateAgeAndRating(player,record,0);
      player.teamId=player.historyOwner=club.id;
      player.freeAgent=player.retired=false;
      player.contractSeasons=Math.max(player.contractSeasons||0,1);
      players.set(record.key,player);
      return player;
    });
    club.playerIds=members.map(p=>p.id);
    club.lineup=club.playerIds.slice(0,3);
    club.wageBudget=Math.max(club.wageBudget,Math.ceil(members.reduce((sum,p)=>sum+(p.wage||0),0)*1.1));
    clubKeys.add(club.historyKey);
  }
  for(const event of pending)event.qualifierFieldLimit=expanded.get(event.key);
  for(const event of state.events){
    if(event.stage==='pending'&&event.divisionPlayIn&&regions.has(event.region))event.expandedQualifier=true;
  }
}

// Beta 1 omitted the accounts from these four NA draws. Keep existing player IDs,
// transfers and completed match results when opening one of those saves.
function restoreLimitlessRegistrations(state,data){
  const era=state.historical.activeKey;
  if(!['2022','2023'].includes(era)||state.historical.limitlessRegistrationEra===era)return;
  const draws=data.qualifierDraws[era];
  const lineage=new Set(['na:teamdvs','na:nxtesports','na:shinemediaorgless','na:limitless']);
  const team=state.teams.find(club=>club.historyKey==='na:limitless'||era==='2022'&&lineage.has(club.historyKey));
  const players=new Map(state.players.filter(p=>!p.isUser&&p.historicalAliasOf==null).map(p=>[p.historyKey,p]));
  for(const event of state.events||[]){
    if(event.region!=='na')continue;
    const saved=[event.archivedDraw,...Object.values(event.archivedExtraDraws||{})].filter(Boolean);
    if(!saved.length)continue;
    const registration=draws[event.key]?.pools.flatMap(pool=>pool.teams).find(row=>token(row[3])==='limitless');
    if(!registration?.[4]?.length)continue;
    for(const draw of saved){
      const entry=draw.entries.find(row=>token(row.name)==='limitless');
      if(!entry)continue;
      entry.accounts=[...registration[4]];
      const club=state.teams.find(row=>row.id===entry.teamId);
      if(team&&team!==club&&!entry.ineligible&&event.stage!=='done'&&!draw.entries.some(row=>row.teamId===team.id)){
        if(!club)entry.teamId=team.id;
        else if(club.historyKey?.startsWith('na:archive:limitless:')&&club.id!==state.userTeamId
          &&club.playerIds.every(id=>state.players.find(p=>p.id===id)?.archivalSlot)
          &&!(event.historicalStage>0)&&!state.fixtures.some(f=>f.eventId===event.id&&f.played&&(f.homeId===club.id||f.awayId===club.id))){
          // A Beta 1 draw could already have a fixture for a team made of empty slots.
          // Rebind the opening draw before it plays, retaining its slot and fixture IDs.
          const replace=id=>id===club.id?team.id:id;
          for(const group of [event.field,event.phase?.field,event.phase?.reserved]){
            if(Array.isArray(group))group.forEach((id,index)=>{group[index]=replace(id);});
          }
          for(const slot of event.slots||[]){
            slot.teamA=replace(slot.teamA);
            slot.teamB=replace(slot.teamB);
          }
          for(const f of state.fixtures.filter(f=>f.eventId===event.id)){
            f.homeId=replace(f.homeId);
            f.awayId=replace(f.awayId);
          }
          entry.teamId=team.id;
        }
      }
      if(!club?.historyKey?.startsWith('na:archive:limitless:'))continue;
      club.archiveAccounts=[...entry.accounts];
      for(const account of entry.accounts){
        const [name,nation]=data.qualifierProfiles[account];
        const key=data.playerIdentities.handles[`${token(name)}:${nationKey(nation)}`];
        const known=players.get(key);
        if(known?.teamId===club.id)continue;
        const members=club.playerIds.map(id=>state.players.find(p=>p.id===id));
        if(members.some(p=>p?.historicalRegisteredPlayer===key))continue;
        const slot=members.find(p=>p?.archivalSlot&&!p.historicalRegisteredPlayer);
        if(!slot)continue;
        if(entry.teamId!==club.id||known&&(known.teamId>=0||state.historical.userTransfers?.includes(known.id))){
          // A completed draw can retain its old team ID alongside the real club.
          // Credit its registered players without duplicating their contracts or statistics.
          Object.assign(slot,{name,nation,historicalRegisteredPlayer:key});
          const photo=data.artwork.players[era]?.[key]?.id;
          if(pictures.has(photo))slot.customPhoto=photo;
          continue;
        }
        const player=known||slot;
        if(known){
          club.playerIds=club.playerIds.map(id=>id===slot.id?known.id:id);
          club.lineup=club.lineup.map(id=>id===slot.id?known.id:id);
          Object.assign(slot,{teamId:-2,retired:true,freeAgent:false,contractSeasons:0});
        }
        Object.assign(player,{historyKey:key,name,nation,archivalSlot:false,retired:false,freeAgent:false,
          teamId:club.id,historyOwner:club.id,contractSeasons:Math.max(1,player.contractSeasons||0)});
        players.set(key,player);
      }
    }
  }
  for(const [key,name] of [['beeyu','Beeyu'],['nitrous','Nitrous'],['skillz','Skillz.']]){
    const player=players.get(key);
    if(player&&token(player.name)===key)player.name=name;
  }
  state.historical.limitlessRegistrationEra=era;
}

function materializeQualifierTeam(state,event,entry,native,profiles,identities,artwork){
  if(entry.teamId!=null)return entry.teamId;
  const key=`${event.region}:archive:${token(entry.name)||entry.seed}:${registrationKey(event,entry)}`;
  const existing=state.teams.find(team=>team.historyKey===key);
  if(existing){
    entry.teamId=existing.id;
    return existing.id;
  }
  const squad=[];
  for(const account of entry.accounts){
    const [name,nation]=profiles[account]||[];
    if(!name)continue;
    const playerKey=identities?.handles?.[`${token(name)}:${nationKey(nation)}`]||`startgg:${account}`;
    if(squad.some(player=>player.key===playerKey))continue;
    const known=state.players.find(player=>player.historyKey===playerKey);
    if(known&&(known.teamId>=0||state.historical.userTransfers?.includes(known.id)))continue;
    squad.push({key:playerKey,name,nation,home:event.region,age:known?.age||20,rating:known?.rating||entry.strength,known,
      photo:artwork?.players?.[state.historical.activeKey]?.[playerKey]?.id});
    if(squad.length===3)break;
  }
  const crest=artwork&&clubCrest(artwork,state.historical.activeKey,event.region,key,entry.name);
  const row={key,name:entry.name,region:event.region,tag:token(entry.name).slice(0,4).toUpperCase()||'OPEN',logo:crest?.id,logoLum:crest?.lum,
    colors:['#567ba6','#121a2b'],starters:squad.length?squad:[{rating:entry.strength}],seed:entry.seed||999};
  const club=addClub(state,row,native);
  club.archiveAccounts=[...(entry.accounts||[])];
  while(squad.length<3){
    const slot=squad.length+1;
    squad.push({key:`qualifier-slot:${club.id}:${slot}`,name:`${entry.name} (slot ${slot})`,
      home:event.region,age:20,rating:entry.strength,archivalSlot:true});
  }
  club.playerIds=squad.map(record=>{
    const player=record.known||addPlayer(state,record,club,native);
    if(pictures.has(record.photo)&&!player.customPhoto)player.customPhoto=record.photo;
    player.teamId=player.historyOwner=club.id;
    player.freeAgent=player.retired=false;
    player.contractSeasons=Math.max(1,player.contractSeasons||0);
    if(record.archivalSlot)player.archivalSlot=true;
    return player.id;
  });
  club.lineup=[...club.playerIds];
  entry.teamId=club.id;
  return club.id;
}

function replacementForSale(state,seller,outgoing,residencyBlock,homeOf){
  const remaining={...seller,playerIds:seller.playerIds.filter(id=>id!==outgoing.id)};
  if(seller.id===state.userTeamId||remaining.playerIds.length!==2)return null;
  let best=null;
  let home=false;
  let gap=Infinity;
  for(const player of state.players){
    if(player.teamId!==-1||player.retired||player.isUser||!player.historyKey||
        residencyBlock(state,remaining,player))continue;
    const sameRegion=homeOf(state,player)===seller.region;
    const difference=Math.abs(player.rating-outgoing.rating);
    if(!best||(sameRegion&&!home)||(sameRegion===home&&difference<gap)){
      best=player;
      home=sameRegion;
      gap=difference;
    }
  }
  return best;
}

function archiveQualification(state){
  state.historical.priorEvents=Object.fromEntries(state.events.filter(e=>e.stage==='done').map(e=>[e.key,{
    standings:e.standings,qualificationGroups:e.qualificationGroups,cores:e.historicalCores,
  }]));
}

function datedBrands(state, native, data){
  const history=state.historical;
  const handled=history.identityChanges||(history.identityChanges=[]);
  const todays=(data.identityChanges||[]).filter(e=>e.era===history.activeKey&&e.date<=state.currentDate)
    .sort((a,b)=>a.date.localeCompare(b.date));
  for(const event of todays){
    const stamp=`${event.date}:${event.from}:${event.to}`;
    if(handled.includes(stamp))continue;
    const team=state.teams.find(t=>t.historyKey===event.from);
    const conflict=state.teams.some(t=>t!==team&&t.historyKey===event.to);
    if(!team||conflict){handled.push(stamp);continue;}
    if(event.roster?.length){
      const current=new Set(team.playerIds.map(id=>token(state.players.find(p=>p.id===id)?.name)));
      const shared=event.roster.filter(name=>current.has(token(name))).length;
      if(shared<2){handled.push(stamp);continue;}
    }
    const matches=t=>t.key===event.to&&t.name===event.displayName;
    const roster=data.rosters[history.activeKey];
    const known=roster?.teams.find(matches)||roster?.eventRosters?.find(matches)||
      Object.values(data.rosters).flatMap(r=>r.teams).find(matches);
    const brand=known||{name:event.displayName,region:team.region,tag:event.tag||team.abbrev,colors:event.colors||team.colors,seed:team.historySeed};
    const crest=data.artwork?.teams?.[history.activeKey]?.[`${event.to}|${token(event.displayName)}`];
    const logo=crest?.providedBy?crest.id:event.logo||brand.logo||crest?.id;
    const logoLum=logo===crest?.id?crest?.lum:logo===brand.logo?brand.logoLum:event.logoLum;
    applyBrand(team,{...brand,logo,logoLum},state);
    team.historyKey=event.to;
    handled.push(stamp);
  }
}

function datedLineups(state,native,data){
  const history=state.historical;
  const managed=managedClubId(state);
  const applied=history.lineupChanges||(history.lineupChanges=[]);
  const protectedPlayers=new Set(history.userTransfers);
  for(const row of data.rosters[history.activeKey]?.eventRosters||[]){
    if(row.basis!=='later-event'||row.evidenceDate>state.currentDate)continue;
    const stamp=`${row.key}:${row.evidenceDate}`;
    if(applied.includes(stamp))continue;
    applied.push(stamp);
    const club=state.teams.find(t=>t.historyKey===row.key);
    if(!club||club.id===managed)continue;
    const starters=[];
    for(const item of row.starters){
      const existing=state.players.find(p=>p.historyKey===item.key);
      if(existing&&(existing.teamId===managed||protectedPlayers.has(existing.id)))continue;
      // Preserve the originating club's playable roster when it diverged in this save.
      const owner=native.teamById(state,existing?.teamId);
      if(owner&&owner!==club&&owner.playerIds.filter(id=>id!==state.userPlayerId).length<=3)continue;
      const player=existing||addPlayer(state,item,club,native);
      if(existing)updateAgeAndRating(player,item,0);
      if(owner&&owner!==club){
        owner.playerIds=owner.playerIds.filter(id=>id!==player.id);
        owner.lineup=[...new Set([...owner.lineup.filter(id=>id!==player.id),...owner.playerIds])].slice(0,3);
      }
      player.teamId=club.id;
      player.retired=false;
      player.historyOwner=club.id;
      player.freeAgent=false;
      player.contractSeasons=Math.max(2,player.contractSeasons||0);
      starters.push(player.id);
    }
    club.playerIds=[...new Set([...starters,...club.playerIds])];
    club.lineup=[...new Set([...starters,...club.lineup,...club.playerIds])].slice(0,3);
  }
}

function datedSignings(state,native,data){
  const history=state.historical;
  const roster=data.rosters[history.activeKey];
  if(!roster?.signings)return;
  if(state.pendingMatch!=null&&state.fixtures?.find(fixture=>fixture.id===state.pendingMatch)?.games?.length)return;
  const date=state.currentDate;
  const moves=history.lineupChanges||(history.lineupChanges=[]);
  for(const signing of roster.signings){
    if(date<signing.signedOn)continue;
    const startStamp=`${signing.key}:${signing.starterFrom}:starter`;
    if(moves.includes(startStamp))continue;
    const club=state.teams.find(team=>team.historyKey===signing.club);
    if(!club)continue;
    let player=state.players.find(player=>player.historyKey===signing.key);
    if(player&&(history.userTransfers?.includes(player.id)||player.teamId>=0&&player.teamId!==club.id))continue;

    const row=roster.eventRosters.find(row=>row.key===signing.club&&row.stage===signing.rosterStage);
    const profile=row.starters.find(row=>row.key===signing.key);
    const signedStamp=`${signing.key}:${signing.signedOn}:signed`;
    if(!moves.includes(signedStamp)){
      if(!club.playerIds.includes(player?.id)){
        if(club.playerIds.length>=native.rosterMax)continue;
        const record=date<signing.birthday?{...profile,age:profile.age-1}:profile;
        if(player)updateAgeAndRating(player,record,0);
        else player=addPlayer(state,record,club,native);
        Object.assign(player,{teamId:club.id,historyOwner:club.id,retired:false,freeAgent:false,
          contractSeasons:Math.max(2,player.contractSeasons||0)});
        club.playerIds.push(player.id);
      }
      if(date<signing.starterFrom)player.historicalRosterAbsence={until:native.addDays(signing.starterFrom,-1),
        reason:'On reserve until the Spring Split'};
      moves.push(signedStamp);
    }
    if(player?.teamId!==club.id||!club.playerIds.includes(player.id))continue;
    if(player.age===profile.age-1&&date>=signing.birthday)player.age=player.historyAge=profile.age;
    if(date<signing.starterFrom)continue;

    const outgoing=state.players.find(player=>player.historyKey===signing.replaces&&player.teamId===club.id);
    if(outgoing&&club.playerIds.includes(outgoing.id)&&!history.userTransfers?.includes(outgoing.id)){
      const replaceStarter=ids=>ids.filter(id=>id!==player.id).map(id=>id===outgoing.id?player.id:id);
      if(!club.lineup.includes(player.id))club.lineup=replaceStarter(club.lineup);
      if(!club.playerIds.slice(0,3).includes(player.id))club.playerIds=[...replaceStarter(club.playerIds),outgoing.id];
    }
    delete player.historicalRosterAbsence;
    moves.push(startStamp);
  }
}

function datedMarket(state,native,data){
  const records=data.rosters[state.historical.activeKey]?.market||[];
  const managed=managedClubId(state);
  for(const row of records){
    if(row.availableFrom>state.currentDate)continue;
    let player=state.players.find(p=>p.historyKey===row.key);
    if(state.currentDate>=row.availableUntil){
      if(player?.teamId===-1&&player.historyMarketUntil===row.availableUntil){
        player.teamId=-2;
        player.freeAgent=false;
        player.retired=true;
      }
      continue;
    }
    if(player?.historyMarketUntil===row.availableUntil||state.historical.userTransfers?.includes(player?.id))continue;
    const club=native.teamById(state,player?.teamId);
    if(club){
      const previous=club.historyKey===row.previousClubKey||token(club.name)===token(row.previousClub);
      if(!previous||club.id===managed||club.playerIds.filter(id=>id!==state.userPlayerId).length<=3)continue;
      club.playerIds=club.playerIds.filter(id=>id!==player.id);
      club.lineup=[...new Set([...club.lineup.filter(id=>id!==player.id),...club.playerIds])].slice(0,3);
    }
    if(!player)player=addPlayer(state,row,null,native);
    else updateAgeAndRating(player,row,0);
    player.teamId=-1;
    player.freeAgent=true;
    player.retired=false;
    player.contractSeasons=0;
    player.historyMarketUntil=row.availableUntil;
    player.historyRegistrationEligible=row.seasonRegistrationEligible;
  }
}

function startSeason(state,offset,native,data=defaultData()){
  const chronology=state.historical;
  const era=data.eras[state.season-1];
  assert(era&&era.events.length,`Historical calendar is unavailable for career season ${state.season}.`);
  prepareLoad(state,data);
  if(chronology.activeKey!==era.key)teamsAndPlayers(state,era,data.rosters,native,!chronology.activeKey);
  state.historical.label=era.label;
  state.historical.endDate=era.end;
  state.historical.divisions={};
  state.historical.rulesVersion=2;
  state.historical.qualifierCalendarVersion=1;
  state.historical.transferCalendarVersion=1;
  state.leagueName=`RLCS History • ${era.label}`;
  state.currentDate=state.lastProcessedDate=era.transferWindows?.find(w=>w.kind==='pre-season')?.from||era.start;
  state.events=tournaments.createEvents(era,offset);
  datedBrands(state,native,data);
  applyArtwork(state,data);
  broadcast.applyThemes(state);
  state.lastRanking={...(state.ranking||{})};
  state.ranking={};
  state.splitRanking={};
  state.regionResults={};
  datedMarket(state,native,data);
  historicalTitles.seedOpening(state,data);
  return state.events;
}

function progress(state,native){
  const data=defaultData();
  if(state.historical.rulesVersion!==2){
    const era=data.eras[state.season-1];
    for(const event of state.events.filter(e=>e.stage==='pending')){
      const rule=era?.events.find(x=>x.id===event.key);
      if(!rule||!(rule.division||rule.divisionPlayIn||rule.circuitInvites))continue;
      if(rule.circuitInvites==='main'&&rule.entries.some(r=>r.from!=='prior-season'&&!state.events.some(e=>e.key===r.from)))continue;
      for(const key of ['division','divisionPlayIn','circuitInvites','entries'])if(rule[key])event[key]=rule[key];
      if(rule.start>=state.currentDate){event.startDate=rule.start;event.endDate=rule.end;}
    }
    state.historical.rulesVersion=2;
  }
  datedBrands(state,native,data);
  applyDatedCrests(state.teams,state.currentDate,data);
  datedSignings(state,native,data);
  datedLineups(state,native,data);
  datedMarket(state,native,data);
  const draws=data.qualifierDraws?.[state.historical.activeKey];
  const preset=state.historical.useSeriesPreset?state.seriesLength:null;
  return tournaments.progress(state,{...native,
    ...(preset?{presetBestOf:(event,stage)=>native.ev.bestOfFor(event.kind,stage,preset)}:{}),
    awardTitle:(career,event)=>historicalTitles.award(career,data.eras[career.season-1],event),
    materializeQualifierTeam:(career,event,entry)=>materializeQualifierTeam(career,event,entry,native,data.qualifierProfiles||{},data.playerIdentities,data.artwork)
  },draws);
}

function nextAvailable(state,data=defaultData()){
  return Boolean(data.eras[state.season]?.events?.length);
}

function nextSeasonWithFreeAgentReplies(state,rng,startNextSeason,pushInbox){
  const season=state.season;
  const replies=(state.pendingReplies||[]).filter(reply=>reply.kind==='contract'&&reply.data?.contractKind==='free');
  const negotiations=state.negotiations||{};
  const result=startNextSeason(state,rng);
  if(state.season===season)return result;
  for(const reply of replies){
    const player=state.players.find(p=>p.id===reply.data.playerId);
    if(!player||player.teamId!==-1||player.retired){
      pushInbox(state,{type:'transfer_failed',title:`Deal for ${player?.name||'free agent'} has ended`,
        body:'The player is no longer a free agent this season.'});
      continue;
    }
    const key=`free:${player.id}:${state.season}`;
    const terms=negotiations[reply.data.negKey];
    if(terms)state.negotiations[key]=terms;
    reply.data.negKey=key;
    reply.resolveDate=state.currentDate;
    state.pendingReplies.push(reply);
  }
  return result;
}

module.exports={applyArtwork,endMessage,startSeason,progress,recordTransfer,releasePlayer,nextAvailable,teamsAndPlayers,archiveQualification,historicalLineup,replacementForSale,prepareLoad,restoreUndrawnQualifiers,transferWindow,transferWindows,transferWindowKey,nextSeasonWithFreeAgentReplies};
