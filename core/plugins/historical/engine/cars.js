"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const replayPresets=require('./data').cars();
const {fields,paint,bodyAliases,licensedBodies,aliases,kits,kitDates,teamBanners,teamExplosions,explosionDates,items}=
  require('./data').cosmetics();
const stockKeys={'zen:france':'zen','noly:uk':'noly','joreuz:netherlands':'joreuz'};
const fallback={carId:23,decalId:0,wheelsId:386,boostId:63,antennaId:0,hatId:0,engineAudioId:0,
  trailsId:0,goalExplosionId:0,paintFinishId:0,customFinishId:0,bodyPaintId:0,decalPaintId:0,wheelsPaintId:0,
  boostPaintId:0,antennaPaintId:0,hatPaintId:0,trailsPaintId:0,goalExplosionPaintId:0};
const preFennec=new Set(['1','2','3','4','5','6','7']);
const firstObservation=era=>Object.values(replayPresets[era])[0].date;
const eras=Object.keys(replayPresets).sort((a,b)=>firstObservation(a).localeCompare(firstObservation(b)));
const looks=new Map();
const palettes=[
  [[29,63,54],[223,208,171]],
  [[48,51,58],[226,230,233]],
  [[86,42,24],[221,179,103]],
  [[49,39,65],[215,223,216]],
  [[62,59,33],[224,217,196]],
  [[72,26,26],[215,198,168]],
];

function looksFor(era){
  if(!looks.has(era)){
    const styles=new Map();
    for(const replay of Object.values(replayPresets[era])){
      if(['Ranked','Casual'].includes(replay.competition))continue;
      for(const available of [replay.blue,replay.orange]){
        if(!available?.wheelsId||items[available.carId]?.[0]!=='Body')continue;
        // Opposing teams use different primary palettes, and club kits belong to their own teams.
        const {teamColorId,customColorId,...preset}=available;
        if(kitDates[preset.decalId])Object.assign(preset,{decalId:0,decalPaintId:0});
        if(explosionDates[preset.goalExplosionId])Object.assign(preset,{goalExplosionId:0,goalExplosionPaintId:0});
        applyCompatibleItems(preset,replay.date);
        const signature=[preset.carId,preset.decalId,preset.wheelsId,preset.bodyPaintId||0,
          preset.decalPaintId||0,preset.wheelsPaintId||0,preset.boostId].join(':');
        if(!styles.has(signature))styles.set(signature,preset);
      }
    }
    looks.set(era,[...styles.values()]);
  }
  return looks.get(era);
}

function borrowedLook(era,body,seed,fennecAvailable){
  const family=bodyAliases[body]||body;
  for(let i=eras.indexOf(era);i>=0;i--){
    const pool=looksFor(eras[i]).filter(preset=>
      (fennecAvailable||preset.carId!==4284)&&(!body||(bodyAliases[preset.carId]||preset.carId)===family));
    if(!pool.length)continue;
    const decorated=pool.filter(preset=>preset.decalId);
    const available=decorated.length?decorated:pool;
    return available[seed%available.length];
  }
}

function teamKey(club){
  const name=String(club||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
  return aliases[name]||name;
}

function kitsFor(club){
  return Object.entries(kits[teamKey(club)]||{});
}

function teamArtDate(club,date){
  // Soniqs joined the circuit before their first shop kit came out.
  return teamKey(club)==='susquehannasoniqs'&&date>='2020-01-28'&&date<'2020-12-09'?'2020-12-09':date;
}

function bannerChoicesFor(club,date){
  const artDate=teamArtDate(club,date);
  return (teamBanners[teamKey(club)]||[]).filter(([,from])=>from<=artDate).map(([name])=>name).reverse();
}

function optionsFor(club,date){
  const options=[];
  const artDate=teamArtDate(club,date);
  for(const [key,kit] of kitsFor(club)){
    const bodies=Object.values(kit.bodies);
    const sides=['home','away'].filter(side=>bodies.some(body=>body[side]?.[1]<=artDate));
    for(const side of sides){
      const latest=bodies.map(body=>body[side]?.[1]).filter(when=>when<=artDate).sort().at(-1);
      const label=kit.label+(sides.length>1?' '+side:'')+(latest>date?' (early kit)':'');
      options.push({key:key+':'+side,label,season:Number(latest.slice(0,4)),latest});
    }
  }
  return options.sort((a,b)=>b.latest.localeCompare(a.latest)).map(({latest,...option})=>option);
}

function kitOnBody(versions,car,bodyPaintId,date,home){
  const sibling=bodyAliases[car];
  let latest=null;
  for(const [,kit] of versions){
    const bodies=[kit.bodies[car],!bodyPaintId||items[sibling]?.[1]?kit.bodies[sibling]:null,
      licensedBodies.includes(car)?null:kit.bodies[0]].filter(Boolean);
    for(const body of bodies){
      const variants=home?[body.home,body.away]:[body.away,body.home];
      const selected=variants.find(row=>row&&row[1]<=date);
      if(selected&&(!latest||selected[1]>latest[1]))latest=selected;
    }
  }
  return latest?.[0];
}

function kitFor(club,date,gear,home,choice,fennecAvailable){
  const versions=kitsFor(club);
  if(!versions.length)return;
  const [wanted,side]=String(choice||'').split(':');
  const useHome=wanted&&side?side!=='away':home;
  const preferred=versions.filter(([key])=>key===wanted);
  const cars=new Set([gear.carId,23,4770,4284]);
  for(const [,kit] of versions)for(const id of Object.keys(kit.bodies))cars.add(Number(id));
  for(const available of preferred.length?[preferred,versions]:[versions]){
    for(const carId of cars){
      if(items[carId]?.[0]!=='Body'||(carId===4284&&!fennecAvailable))continue;
      const decalId=kitOnBody(available,carId,gear.bodyPaintId,date,useHome);
      if(decalId)return {carId,decalId};
    }
  }
}

function applyCompatibleItems(gear,date,decalDate=date){
  for(const [field,slot] of Object.entries(fields)){
    const paintField=paint[field];
    const item=items[gear[field]];
    if(item?.[0]!==slot)gear[field]=fallback[field];
    if(paintField&&(!item?.[1]||!Number.isInteger(gear[paintField])||gear[paintField]<0||gear[paintField]>18)){
      gear[paintField]=0;
    }
  }
  if(kitDates[gear.decalId]>decalDate)Object.assign(gear,{decalId:0,decalPaintId:0});
  if(explosionDates[gear.goalExplosionId]>date)Object.assign(gear,{goalExplosionId:0,goalExplosionPaintId:0});
  const parents=items[gear.decalId]?.[2];
  if(gear.decalId&&(parents?!parents.includes(gear.carId):licensedBodies.includes(gear.carId))){
    const sibling=bodyAliases[gear.carId];
    // Some older replay IDs are the same car under a different inventory entry.
    if(parents?.includes(sibling)&&(!gear.bodyPaintId||items[sibling]?.[1]))gear.carId=sibling;
    else Object.assign(gear,{decalId:0,decalPaintId:0});
  }
}

function dress(livery,player,side,state,stock,home=side!==1,choice=null){
  const era=state.historical.activeKey;
  const key=player?.historyKey;
  const entry=key?replayPresets[era]?.[key]:null;
  const available=key?stock.players()[stockKeys[key]||key]?.presets:null;
  const replayGear={...stock.sideOf(entry,side)};
  if(entry&&!entry[side===1?'orange':'blue']){
    delete replayGear.teamColorId;
    delete replayGear.customColorId;
  }
  const preset=replayGear.wheelsId?null:available?.find(row=>row.posted&&row.posted<=state.currentDate&&
    (!replayGear.carId||stock.sideOf(row,side).carId===replayGear.carId));
  const documented={...stock.sideOf(preset,side),...replayGear};
  const fennecAvailable=!preFennec.has(era)&&state.currentDate>='2019-07-01';
  const verified=documented.carId===4284&&!fennecAvailable?{}:documented;
  let hash=2166136261;
  for(const char of era+'|'+(key||player?.id||player?.name||side))hash=Math.imul(hash^char.codePointAt(0),16777619);
  const seed=hash>>>0;
  const borrowed=verified.wheelsId?null:borrowedLook(era,verified.carId,seed,fennecAvailable);
  const gear={...fallback,...borrowed,...verified};
  const kitDate=teamArtDate(livery.club,state.currentDate);
  const kit=kitFor(livery.club,kitDate,gear,home,choice,fennecAvailable);
  if(kit&&(kit.carId!==gear.carId||kit.decalId!==gear.decalId)){
    Object.assign(gear,kit);
    gear.decalPaintId=0;
    delete gear.teamColorId;
    delete gear.customColorId;
  }
  if(['2022','2023'].includes(era)){
    const goal=teamExplosions[teamKey(livery.club)]?.findLast(([,from])=>from<=state.currentDate)?.[0];
    if(goal&&!licensedBodies.includes(gear.carId))Object.assign(gear,{goalExplosionId:goal,goalExplosionPaintId:0});
  }
  applyCompatibleItems(gear,state.currentDate,kit?kitDate:state.currentDate);
  const [primary,secondary]=palettes[seed%palettes.length];
  return Object.assign(livery,{primary,secondary},gear);
}

module.exports={dress,optionsFor,bannerChoicesFor};
