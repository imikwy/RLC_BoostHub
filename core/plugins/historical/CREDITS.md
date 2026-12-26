# Credits: RLCS History

## Code

All of it is BoostHub's own: the season engine (`season.js`, `stages.js`, `squads.js`, on top of the tournament engine
in `../ewc/engine.js`), the pages, and the tool that builds the records (`scripts/rlcs-history.js`).

The idea of a career through the real RLCS, and much of what it should have, came from the community: **PaLeRider**
asked for it, and the add-on "RLCS Historical Career" showed that it is fun. v0.3.0-beta.15 of BoostHub was still built
on that add-on, with its author's permission. Nothing of it is left.

## Records

`data/rlcs.json.gz` is built from the pages of the
[Liquipedia Rocket League wiki](https://liquipedia.net/rocketleague/Rocket_League_Championship_Series): dates, prize
money, points, line-ups, nations, birthdays, arenas and the results of about 24,000 series. By the Liquipedia Rocket
League contributors, shared with the changes below under
[CC-BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). So the file itself is under CC-BY-SA 3.0 as well.

Changes: how each season was played is written down by hand (`scripts/rlcs-history/plan.js`) and simplified in places;
a region keeps its 72 (Europe, North America) or 40 strongest clubs of a season; North America's first season borrows
clubs of the second, because the qualifiers' line-ups are not on record. The strength of the players is worked out from
the results (an Elo of every player over all series), it is a number for a game and says nothing about a real person.
Ages without a birthday on record are estimates.

## Pictures

None are shipped. Clubs and players the installed RL Career Hub knows wear its own crests and photos, every other club a
crest BoostHub draws in its colours.
Logos the user puts into the plugin's `logos` folder stay on that PC.

Rocket League, RLCS and all club names are trademarks of their owners. BoostHub is not affiliated with them.
