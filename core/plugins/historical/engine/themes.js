"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

// Blue, orange, trim, frame, finish, and clock treatment.
const looks={
  'historical-2016': ['#236cae','#b45b29','#e7ca76','#101c27','retro','dark'],
  'historical-2017': ['#246da3','#a85a32','#c1d8df','#102235','retro','dark'],
  'historical-s4': ['#13639b','#ac5124','#75c3e9','#0a2032','mesh','dark'],
  'historical-s5': ['#1d58a0','#a9512c','#e6bc5c','#151d2b','steel','dark'],
  'historical-s6': ['#2a6ca4','#b36239','#a1d4e8','#112630','steel','dark'],
  'historical-2019': ['#215e9c','#a45724','#90c9de','#101b29','edge','dark'],
  'historical-s9': ['#26599b','#9c4d31','#9fb2ce','#192434','edge','dark'],
  'historical-rivals': ['#157069','#96562c','#a6dd9b','#0b2425','mesh','dark'],
  'historical-promotion': ['#315c9a','#a45f29','#f0c872','#242230','steel','dark'],
  'historical-grid': ['#1b728f','#854d83','#badf98','#192330','circuit','dark'],
  'historical-x': ['#0957ac','#b4501e','#ffbc57','#0d162b','circuit','dark'],
  'historical-x-finals': ['#0b58b3','#c45b22','#ffc765','#14172b','circuit','dark'],
  'historical-2022': ['#155ea7','#a84a1b','#efbb63','#102234','circuit','dark'],
  'historical-2023': ['#0a6aa8','#b34d23','#8bd1ee','#122231','circuit','dark'],
  'historical-2024': ['#155ea5','#915617','#8acbff','#151c26','block','light'],
  'historical-2024-worlds': ['#154cc7','#8b6718','#8ad3fd','#111820','block','light'],
  'historical-2025': ['#17699a','#ab5622','#cee2e9','#11191f','block','light'],
  'historical-birmingham': ['#076048','#817200','#e1ed75','#102522','block','light'],
  'historical-raleigh': ['#007b9c','#bf4304','#8de1f2','#151c24','block','light'],
  'historical-2025-worlds': ['#185fc3','#95661c','#c6d7ef','#141c29','block','light'],
  'historical-2026': ['#0d72af','#bd4b20','#9de1f7','#0e1824','compact','light'],
  'historical-boston': ['#087799','#b94b12','#e1ed64','#161823','compact','light'],
  'historical-paris': ['#222bbd','#bd374d','#b5bbff','#161524','paris','light'],
  'historical-2026-worlds': ['#2556a6','#a93d45','#c7d6ff','#141a26','compact','light'],
  'historical-clubs': ['#0e78ad','#c74b0e','#a7e5ff','#111c2b','compact','dark'],
};

function themeFor(era,event){
  if(event.division==='rlrs'||/-rlrs(?:-regional)?$/.test(event.key)||event.name?.includes('Rival Series'))return 'historical-rivals';
  if(/-promotion$/.test(event.key))return 'historical-promotion';
  if(era==='1')return 'historical-2016';
  if(era==='2'||era==='3')return 'historical-2017';
  if(['4','5','6','9'].includes(era))return 'historical-s'+era;
  if(era==='7'||era==='8')return 'historical-2019';
  if(era==='X'){
    if(event.pointsPool==='grid')return 'historical-grid';
    return event.startDate>='2021-06-15'?'historical-x-finals':'historical-x';
  }
  if(era==='2022'||era==='2023')return 'historical-'+era;
  if(era==='2027')return 'historical-clubs';
  const name=`${event.key} ${event.name}`.toLowerCase();
  const worlds=event.kind==='worlds'||event.type==='worlds';
  if(era==='2024')return worlds?'historical-2024-worlds':'historical-2024';
  if(era==='2025'){
    if(worlds)return 'historical-2025-worlds';
    if(name.includes('birmingham'))return 'historical-birmingham';
    if(name.includes('raleigh'))return 'historical-raleigh';
    return 'historical-2025';
  }
  if(era==='2026'){
    if(worlds)return 'historical-2026-worlds';
    if(name.includes('paris'))return 'historical-paris';
    if(name.includes('boston'))return 'historical-boston';
    return 'historical-2026';
  }
  return 'regional';
}

function applyThemes(state){
  const era=state.historical.activeKey;
  for(const event of state.events||[]){
    const style=themeFor(era,event);
    if(event.visual?.historicalEra===era&&event.visual.scorebugStyle===style&&event.visual.broadcastVersion===2)continue;
    const visual={...event.visual,historicalEra:era,scorebugStyle:style,broadcastVersion:2};
    const look=looks[style];
    if(look){
      const [blue,,,ground]=look;
      const accent=look[2];
      visual.palette={colors:{ground,panel2:blue,line:accent,accent}};
    }
    event.visual=visual;
  }
}

module.exports={applyThemes,looks};
