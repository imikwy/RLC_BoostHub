# Credits: RLCS History

## Season engine and records

From **RLCS Historical Career** (Community Beta 28 for RL Career Hub 0.2.0-beta.36), a community add-on shared on the
RL Career Hub Discord, used with its author's permission:

- `engine/history.js`, `tournaments.js`, `pools.js`, `identity.js`, `titles.js`, `arenas.js`, `cars.js`, `themes.js`,
  and the career starter that `start.js` is based on. Changed for BoostHub: they reach the game through BoostHub's
  hooks instead of patched game files, keep other regions the way the game stores them, and only show pictures that
  are there.
- `data/history.json.gz`, `data/cars.json.gz`, `data/cosmetics.json.gz`: the records, packed, otherwise unchanged.

New in BoostHub: `main.js`, `hooks.js`, `regions.js`, `slim.js`, `art.js`, `zip.js`, `view.js`, `ui.js`.

## Sources of the records

The records are a transformed compilation of calendars, formats, rosters and qualifier draws, with ratings and club
mappings added. Text and data derived from Liquipedia are by the
[Liquipedia Rocket League contributors](https://liquipedia.net/rocketleague/) and shared, with the changes, under
[CC-BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The links of every event and roster are inside
`data/history.json.gz` (`source`, `sources`). Further sources: Rocket League Esports / Psyonix, BLAST, start.gg,
Battlefy and Sheep Esports.

Cars: replay files of RLCS matches (ballchasing.com, the public RLCS replay archives by Rolv-Arild and DJ Sterling on
Kaggle) and Hodge's RLCS car designs; each entry names its replay. Item release dates: rocketleague.com.

Ratings are gameplay estimates and say nothing about a real person. Prize money of the early seasons is an estimate.

## Pictures

None are shipped. Crests, photos and profile pictures belong to the clubs, photographers and players. A player who has
the "RLCS Historical Career" ZIP can bring them into their own copy; they stay on their PC.

Rocket League, RLCS and all club names are trademarks of their owners. BoostHub is not affiliated with them.
