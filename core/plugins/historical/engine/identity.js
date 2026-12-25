"use strict";

// From "RLCS Historical Career" (community beta 28), used with its author's permission and changed for BoostHub: see ../CREDITS.md

const key=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const usableHandle=value=>{
  const handle=key(value);
  return handle&&!/^(?:deleteduser|archivedslot|unknownplayer)\d*$/.test(handle)?handle:null;
};

function accountlessAlias(era,region,name){
  if(['2024','2025','2026'].includes(era)){
    if(name==='spacestationgaming')return 'na:spacestationgaming';
    if(name==='teamvitality')return 'eu:teamvitality';
  }
  if((era==='2025'||era==='2026')&&name==='nrgesports')return 'na:nrg';
  if(era==='2027'&&name==='m80gg')return 'na:m80';
  if(['2024','2025','2026','2027'].includes(era)&&region==='apac'&&name==='kinotrope')return 'apac:kinotropegaming';
  if(era==='2022'&&region==='apacn'&&name==='tokyoverdy')return 'apac:tokyoverdyesports';
  if(era==='2023'&&region==='ssa'&&name==='bird')return 'ssa:bird';
  return null;
}

function resolveRegistrations(state,event,archive,clubs,data){
  const era=state.historical?.activeKey;
  const regional=clubs.filter(club=>club.region===event.region);
  const dated=data.rosters?.[era];
  const day=event.startDate||event.start||state.currentDate||'';
  const rosterRows=new Map((dated?.teams||[]).map(row=>[row.key,row]));
  for(const row of dated?.eventRosters||[]){
    if(row.evidenceDate&&row.evidenceDate>day)continue;
    const previous=rosterRows.get(row.key);
    if(!previous||row.evidenceDate&&row.evidenceDate>(previous.evidenceDate||'')){
      rosterRows.set(row.key,row);
    }
  }
  const playersById=new Map((state.players||[]).map(player=>[player.id,player]));
  const byHandle=new Map(),byAccount=new Map(),byName=new Map(),byKey=new Map();
  const profiles=data.qualifierProfiles||{};
  function add(index,identifier,club,member){
    if(identifier==null||identifier==='')return;
    if(!index.has(identifier))index.set(identifier,new Map());
    index.get(identifier).set(club,member);
  }
  for(const club of regional){
    add(byName,key(club.name),club,true);
    add(byKey,club.historyKey,club,true);
    const row=rosterRows.get(club.historyKey);
    const members=row?[...row.starters,...(row.substitutes||[])]:club.playerIds.map(id=>playersById.get(id)).filter(Boolean);
    for(const person of members){
      const handle=usableHandle(person.name);
      const account=(person.key||person.historyKey||'').match(/^startgg:(\d+)$/)?.[1];
      const member=handle||'startgg:'+account;
      add(byHandle,handle,club,member);
      if(account)add(byAccount,Number(account),club,member);
    }
    for(const account of club.archiveAccounts||[]){
      if(byAccount.get(account)?.has(club))continue;
      add(byAccount,account,club,usableHandle(profiles[account]?.[0])||'startgg:'+account);
    }
  }

  const rows=archive.pools.flatMap(pool=>pool.teams).filter(row=>!row[6]);
  const occurrences=new Map();
  for(const row of rows){
    const name=key(row[3]);
    occurrences.set(name,(occurrences.get(name)||0)+1);
  }
  const candidates=new Map();
  for(const row of rows){
    const name=key(row[3]);
    const accounts=[...new Set((row[4]||[]).filter(Number.isInteger))];
    const evidence=new Map();
    const identities=new Set();
    for(const account of accounts){
      const handle=usableHandle(profiles[account]?.[0]);
      identities.add(handle||'startgg:'+account);
      const matches=new Map(byHandle.get(handle)||[]);
      for(const [club,member] of byAccount.get(account)||[])matches.set(club,member);
      for(const [club,member] of matches){
        if(!evidence.has(club))evidence.set(club,new Set());
        evidence.get(club).add(member);
      }
    }
    const ranked=[...evidence].filter(([,members])=>members.size>=2).sort(([,a],[,b])=>b.size-a.size);
    const [winner,runnerUp]=ranked;
    const exact=byName.get(name);
    const datedName=data.identityChanges?.find(change=>change.era===era&&change.region===event.region&&
      (key(change.displayName)===name&&byKey.has(change.from)||key(change.previousName)===name&&byKey.has(change.to)));
    const lineage=datedName&&(byKey.has(datedName.from)?datedName.from:datedName.to);
    const alias=!exact&&accounts.length===0?byKey.get(lineage||accountlessAlias(era,event.region,name)):null;
    let club=null,score=0;
    if(winner&&winner[1].size!==runnerUp?.[1].size){
      [club]=winner;
      score=2+winner[1].size;
    }else if(!winner&&alias?.size===1){
      [club]=alias.keys();
      score=2;
    }else if(!winner&&exact?.size===1&&occurrences.get(name)===1){
      const [only]=exact.keys();
      if(!only.archiveAccounts?.length){
        club=only;
        score=1;
      }
    }
    if(!club)continue;
    if(!candidates.has(club))candidates.set(club,[]);
    candidates.get(club).push({row,score,identities,exact:name===key(club.name)});
  }

  const matched=new Map();
  for(const [club,options] of candidates){
    options.sort((a,b)=>b.score-a.score||Number(b.exact)-Number(a.exact)||(a.row[1]||Infinity)-(b.row[1]||Infinity));
    const [best,...others]=options;
    const aliasOfBest=candidate=>[...candidate.identities].filter(id=>best.identities.has(id)).length>=2||
      !best.identities.size&&!candidate.identities.size&&(best.score===2||candidate.score===2);
    if(others.some(candidate=>best.score===candidate.score&&best.exact===candidate.exact&&!aliasOfBest(candidate)))continue;
    matched.set(best.row,{club,duplicate:false});
    for(const candidate of others){
      if(aliasOfBest(candidate)){
        matched.set(candidate.row,{club,duplicate:true});
      }
    }
  }
  return matched;
}

module.exports={resolveRegistrations};
