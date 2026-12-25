"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const regionNames={eu:'Europe',na:'North America',oce:'Oceania',sam:'South America',mena:'MENA',apac:'APAC',
  apacn:'APAC North',apacs:'APAC South',ssa:'Sub-Saharan Africa'};
const titleTypes={regional:'regional_champion','regional-major':'major_champion','regional-championship':'season_champion',
  major:'major_champion',worlds:'worlds_champion','regional-grid':'regional_champion',kickoff:'major_champion',
  'prime-series':'regional_champion'};
const worldsTags={'2022':'21_22','2023':'22_23'};

function titleFor(era,event){
  if(!era||event.qualificationSkipped||event.skipped||event.status==='cancelled'||event.qualifier||event.exhibition)return null;
  const key=event.key||event.id;
  const rival=event.division==='rlrs'||/-rlrs(?:-regional)?$/.test(key);
  const k=key==='finals'?'worlds_champion':titleTypes[event.type]||
    ((rival||/(?:-regional|-q[12]-playoff)$/.test(key))?'regional_champion':null);
  const date=event.endDate||event.end;
  if(!k||!date)return null;
  const region=regionNames[event.region];
  const season=era.key==='X'?'RLCS X':`RLCS ${era.label}`;
  const name=event.name.trim().replace(/^(?:RLCS |Season X )/,'')
    .replace(/(?:^|\s)20\d\d(?=\s|$)/g,'').trim().replace(/(\bMajor) [12]$/,'$1');
  let label=`${season} ${name} Champion`;
  if(k==='worlds_champion')label=`${season} World Champion`;
  if(k==='season_champion')label=`${season} ${region} Champion`;
  if(event.type==='regional-major')label=`${season} ${region} ${name} Champion`;
  if(event.type==='regional-grid')label=`${season} ${region} ${name} Winner`;
  if(key.endsWith('-regional')&&!event.type&&!rival)label=`${season} ${region} Regional Champion`;
  if(rival)label=`RLRS ${era.label} ${region} ${key.endsWith('-rlrs')?'League Winner':'Champion'}`;
  const result={id:`historical:${era.key}:${key}`,k,y:Number(date.slice(0,4)),date,label};
  if(k==='worlds_champion')result.gameId=`RLCS_${worldsTags[era.key]||era.key.padStart(2,'0')}_World_Champion`;
  if(k==='season_champion')result.gameId='RLCS_X_Champion';
  return result;
}

function grant(player,title,careerPlayerId){
  if(!player||player.archivalSlot||(player.isUser&&player.id!==careerPlayerId))return;
  const records=player.titles||(player.titles=[]);
  if(!records.some(record=>record.id===title.id))records.push(title);
}

function matchPlayers(event,fixtures){
  const players=new Set();
  for(const fixture of fixtures){
    if(!fixture.played)continue;
    const side=fixture.homeId===event.championId?'home':fixture.awayId===event.championId?'away':null;
    if(!side)continue;
    for(const game of fixture.games||[]){
      for(const line of game[`${side}Lines`]||[])if(Number.isInteger(line.id))players.add(line.id);
    }
  }
  if(!players.size&&fixtures.some(f=>f.played&&(f.homeId===event.championId||f.awayId===event.championId))){
    for(const id of event.historicalCores?.[event.championId]||[])players.add(id);
  }
  return players;
}

function award(state,era,event){
  const title=titleFor(era,event);
  if(!title||event.championId==null)return;
  const fixtures=state.fixtures.filter(f=>f.eventId===event.id&&f.played&&
    (f.homeId===event.championId||f.awayId===event.championId));
  if(!fixtures.length)return;
  const ids=matchPlayers(event,fixtures);
  const winner=state.teams.find(team=>team.id===event.championId);
  for(const id of winner?.playerIds||[])ids.add(id);
  const players=new Map(state.players.map(player=>[player.id,player]));
  const careerPlayerId=state.mode==='player'?state.userPlayerId:undefined;
  for(const id of ids){
    const entrant=players.get(id);
    grant(players.get(entrant?.historicalAliasOf)??entrant,title,careerPlayerId);
  }
}

function seedOpening(state,data){
  const season=state.historical.titleStartSeason;
  const era=data.eras[season-1];
  if(!era||season===1)return;
  const cutoff=era.transferWindows?.find(window=>window.kind==='pre-season')?.from||era.start;
  const profiles=new Map(state.players.filter(player=>player.historyKey).map(player=>[player.historyKey,player]));
  for(const [eraKey,eventKey,roster] of data.championArchive||[]){
    const prior=data.eras.find(row=>row.key===eraKey);
    const event=prior?.events.find(row=>row.id===eventKey);
    if(!event||event.end>=cutoff)continue;
    const title=titleFor(prior,event);
    if(!title)continue;
    for(const key of roster)grant(profiles.get(key),title);
  }
}

function restore(state,data){
  const history=state.historical;
  if(history.titlesVersion===1)return;
  const archives=state.seasonHistory||[];
  history.titleStartSeason=Math.min(state.season,...archives.map(record=>record.season).filter(Number.isInteger));
  seedOpening(state,data);
  const players=new Map(state.players.map(player=>[player.id,player]));
  const careerPlayerId=state.mode==='player'?state.userPlayerId:undefined;
  for(const calendar of [...archives,state]){
    const era=data.eras[calendar.season-1];
    const completed=new Map();
    for(const event of calendar.events||[]){
      if(event.stage!=='done'||event.championId==null)continue;
      const title=titleFor(era,event);
      if(title)completed.set(event.id,{event,title,fixtures:[]});
    }
    for(const fixture of calendar.fixtures||[])completed.get(fixture.eventId)?.fixtures.push(fixture);
    for(const {event,title,fixtures} of completed.values()){
      // shortcut: Old saves can recover match participants and saved cores, add registered substitutes if the archive gains event rosters.
      for(const id of matchPlayers(event,fixtures)){
        const entrant=players.get(id);
        grant(players.get(entrant?.historicalAliasOf)??entrant,title,careerPlayerId);
      }
    }
  }
  history.titlesVersion=1;
}

module.exports={award,restore,seedOpening,titleFor};
