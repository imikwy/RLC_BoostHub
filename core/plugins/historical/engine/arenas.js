"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const arena=(name,upk,when=null)=>({name,upk,when});
const dfh=arena('DFH Stadium','Stadium_P');
const anniversary=arena('DFH Stadium','Stadium_10A_P','10th Anniversary');
const mannfield=arena('Mannfield','EuroStadium_P');
const mannfieldNight=arena('Mannfield','EuroStadium_Night_P','Night');
const mannfieldDusk=arena('Mannfield','EuroStadium_Dusk_P','Dusk');
const urban=arena('Urban Central','TrainStation_P');
const beckwith=arena('Beckwith Park','Park_P');
const utopia=arena('Utopia Coliseum','UtopiaStadium_P');
const utopiaDusk=arena('Utopia Coliseum','UtopiaStadium_Dusk_P','Dusk');
const wasteland=arena('Wasteland','Wasteland_S_P');
const wastelandNight=arena('Wasteland','Wasteland_Night_S_P','Night');
const tokyo=arena('Neo Tokyo','NeoTokyo_Standard_P');
const arc=arena('Starbase ARC','ARC_Standard_P');
const aqua=arena('AquaDome','Underwater_P');
const shallows=arena('AquaDome','Underwater_GRS_P','Salty Shallows');
const champions=arena('Champions Field','CS_P');
const temple=arena('Forbidden Temple','CHN_Stadium_P');
const sovereign=arena('Sovereign Heights','Street_P');
const paris=arena('Parc de Paris','Paname_Dusk_P');
const futura=arena('Futura Garden','UF_Night_P','Night');

function openQualifier(event,fixture,era){
  const key=event.key||'';
  const slot=String(fixture.slotId||'').slice(`E${event.id}`.length);
  if(/^Q\d+P\d+-/.test(slot)||/^[a-z]+-open(?:-\d+)?$/.test(key))return true;
  const stage=event.stages?.[slot.charCodeAt(0)-65]||event;
  if(stage.qualifier&&stage.format==='double-elimination')return true;
  if(!['regional','regional-qualifier','kickoff-qualifier','lcq'].includes(event.type))return false;
  if(era==='2026')return ['double-elimination','swiss','gsl'].includes(stage.format);
  return stage.format==='double-elimination'&&event.stages?.[0]?.teams===null;
}

function earlyPool(season,date){
  const pool=[dfh,season>=5?mannfieldNight:mannfield,urban,season>=5?utopiaDusk:utopia];
  // Match bots require the standard boost pad layout.
  if(date>='2017-09-28')pool.push(wasteland);
  if(season===1)return [...pool,beckwith];
  if(date>='2017-05-10')pool.push(tokyo);
  if(season===2)return pool;
  pool.push(aqua);
  if(season>=5)pool.push(champions);
  else if(date>='2017-09-28')pool.push(arc);
  return pool;
}

function fitRotation(order,length,decider){
  const games=Array.from({length:length-(decider?1:0)},(_,i)=>order[i%order.length]);
  if(decider)games.push(decider);
  return games;
}

function earlyRotation(season,date,fixture,length,makeRand){
  const pool=earlyPool(season,date);
  const opener=season>=5?dfh:null;
  const decider=season>=5&&length>=5?champions:null;
  const remaining=pool.filter(map=>map!==opener&&map!==champions);
  const rng=makeRand(Number(fixture.id)||0);
  for(let i=remaining.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1));
    [remaining[i],remaining[j]]=[remaining[j],remaining[i]];
  }
  return fitRotation(opener?[opener,...remaining]:remaining,length,decider);
}

const modern=(first=mannfieldNight,second=temple,third=dfh,fifth=wastelandNight)=>
  [first,second,third,utopiaDusk,fifth,tokyo];

function modernRotation(era,event,date,length){
  const worlds=event.kind==='worlds'||event.type==='worlds';
  if(era==='2022'&&length===5&&/^fall-regional-1-[a-z-]+-2021$/.test(event.key||''))return modern(dfh,temple,mannfieldNight);
  if(era==='2022')return modern(mannfieldNight,date<'2022-04-22'?temple:aqua);
  if(era==='2023')return modern(mannfieldNight,date<'2023-01-20'?aqua:temple,dfh,worlds?sovereign:wastelandNight);
  if(era==='2024'){
    if(event.key==='open-qualifier-1-eu')return [mannfieldNight,dfh,utopiaDusk,mannfieldNight,dfh,utopiaDusk];
    return modern(mannfieldNight,temple,dfh,date<'2024-03-06'?sovereign:shallows);
  }
  if(era==='2025')return modern(mannfieldNight,temple,worlds?anniversary:dfh,shallows);
  if(era==='2026'){
    if(worlds)return modern(mannfieldDusk,temple,futura,sovereign);
    if(date>='2026-03-13')return modern(paris,temple,mannfieldDusk,sovereign);
    return modern(mannfieldNight,temple,dfh,date<'2025-12-10'?sovereign:paris);
  }
  if(era==='2027'&&event.region==='mena'&&length<7)return modern();
  // The confirmed 2027 Opens rotation also covers the upcoming LAN provisionally.
  return modern(mannfieldDusk,temple,futura,sovereign);
}

function seriesFor(state,fixture,makeRand){
  const era=state?.historical?.activeKey;
  if(!era||!fixture)return;
  const event=state.events?.find(row=>row.id===fixture.eventId)||{};
  const date=fixture.date||state.currentDate;
  const length=fixture.bestOf||5;
  const season=era==='X'?10:Number(era);
  if(season>=5&&openQualifier(event,fixture,era))return [dfh];
  if(season<=10)return earlyRotation(season,date,fixture,length,makeRand);
  return fitRotation(modernRotation(era,event,date,length),length,length>=5?champions:null);
}

module.exports={seriesFor};
