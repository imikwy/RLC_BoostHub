"use strict";

/**
 * The cars of the time. Before the Fennec came out (December 2019) nobody drives one: the bots drive the Octane, some
 * the Dominus. Before the first club decals in Rocket League (Season X) the cars wear the club's colours only. Since 2024 the pros
 * drive the presets the game knows them by.
 */

const R = require("./records");

const OCTANE = 23;
const DOMINUS = 403;
const FENNEC = 4284;
const SINCE = { fennec: "2019-12-01", decals: "2020-08-01", presets: "2024-01-01" };

/** a bot's livery: the game's own, changed to what there was. `next(club, home, kit, player, side)` is the game's. */
function livery(date, player, next, args) {
  const [club, home, kit, , side] = args;
  const known = date >= SINCE.presets && player && player.historyKey;
  const car = next(club, home, date >= SINCE.decals ? kit : null, known ? { ...player, custom: false } : player, side);
  if (!car) return car;
  if (date < SINCE.fennec && car.carId !== OCTANE) {
    car.carId = R.hash(String((player && (player.historyKey || player.name)) || club.name)) % 7 === 0 ? DOMINUS : OCTANE;
    car.decalId = 0;
  }
  if (date < SINCE.decals) car.decalId = 0;
  return car;
}

module.exports = { livery, SINCE, OCTANE, DOMINUS, FENNEC };
