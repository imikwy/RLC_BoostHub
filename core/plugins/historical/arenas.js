"use strict";

/**
 * The arenas of the time: a series is played on arenas its season was really played on, the usual ones more often (the
 * records count them, scripts/rlcs-history.js). The same series always gets the same arenas.
 */

const R = require("./records");

const UPK = {
  "DFH Stadium": "Stadium_P",
  "DFH Stadium (Stormy)": "Stadium_Foggy_P",
  "DFH Stadium (Day)": "Stadium_Day_P",
  Mannfield: "EuroStadium_P",
  "Mannfield (Stormy)": "EuroStadium_Rainy_P",
  "Mannfield (Night)": "EuroStadium_Night_P",
  "Mannfield (Dusk)": "EuroStadium_Dusk_P",
  "Beckwith Park": "Park_P",
  "Beckwith Park (Stormy)": "Park_Rainy_P",
  "Beckwith Park (Midnight)": "Park_Night_P",
  "Urban Central": "TrainStation_P",
  "Urban Central (Night)": "TrainStation_Night_P",
  "Urban Central (Dawn)": "TrainStation_Dawn_P",
  "Utopia Coliseum": "UtopiaStadium_P",
  "Utopia Coliseum (Dusk)": "UtopiaStadium_Dusk_P",
  Wasteland: "Wasteland_S_P",
  "Wasteland (Night)": "Wasteland_Night_S_P",
  "Neo Tokyo": "NeoTokyo_Standard_P",
  AquaDome: "Underwater_P",
  "AquaDome (Salty Shallows)": "Underwater_GRS_P",
  "Champions Field": "CS_P",
  "Champions Field (Day)": "CS_Day_P",
  "Deadeye Canyon (Oasis)": "Outlaw_Oasis_P",
  "Forbidden Temple": "CHN_Stadium_P",
  "Parc de Paris": "Paname_Dusk_P",
  "Sovereign Heights": "Street_P",
  "Futura Garden (Night)": "UF_Night_P",
};

/** the arenas of a season: [{ name, when, upk, n }] */
function arenasOf(season) {
  const era = R.read().eras[season - 1];
  return Object.entries((era && era.arenas) || {})
    .filter(([name]) => UPK[name])
    .map(([name, n]) => {
      const m = /^(.*?)(?: \((.*)\))?$/.exec(name);
      return { name: m[1], when: m[2] || null, upk: UPK[name], n };
    });
}

/** the arenas of a series, game by game */
function seriesFor(state, fixture, makeRand) {
  const pool = arenasOf(state.season);
  const rand = makeRand(R.hash(`${state.season}/${fixture.id}/${fixture.eventId}`));
  const out = [];
  while (pool.length && out.length < Math.max(7, fixture.bestOf || 5)) {
    let at = rand() * pool.reduce((n, a) => n + a.n, 0);
    const i = Math.max(0, pool.findIndex((a) => (at -= a.n) < 0));
    const [a] = pool.splice(i, 1);
    // (one place once: no Mannfield by night after Mannfield)
    for (let k = pool.length - 1; k >= 0; k--) if (pool[k].name === a.name && pool.length + out.length > (fixture.bestOf || 5)) pool.splice(k, 1);
    out.push({ name: a.name, when: a.when, upk: a.upk, decider: false });
  }
  return out;
}

module.exports = { UPK, arenasOf, seriesFor };
