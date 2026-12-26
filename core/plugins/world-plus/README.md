# World plus (world-plus)

Brings the whole scene into a new career: complete orgs, players with pictures and Y handles, corrected
rosters and logos, from **world packs** (data files). On by default; it acts on new careers only.

## What it does

When a career is made (and on the new-career screen, so both show the same world), the game's real data is
**copied** and the packs are merged into the copy. The game's own shared data object is never changed.

1. Orgs of the game a pack knows: roster, logo, colours, tag and coach from the pack.
2. Orgs a pack calls `disbanded`, `inactive` or `fake`: replaced by an existing pack org of the same region.
3. Content creators (a pack says so) leave pro rosters.
4. Expand mode: new orgs join their region, up to `maxPerRegion` (16 to 128, every org of the packs by default). No new regions.
5. Every roster ends with at least 3 players: free pack players first (same region first), else the game
   makes one up, as it does for every club's fourth man.
6. Expand mode: the packs' players without a club become free agents (the best first, capped).

A pro the game already has keeps the game's own entry (photo, titles); when he moves he keeps his rating.
Clubs of your own world (the game's world editor) stay exactly as they are (setting "respectWorlds").

Loaded careers are not changed: packs act on **new** careers. "Preview a new career" in the dialog shows
what a new career would get (corrections, replacements, new orgs, creators, moves).

## My world: your own orgs and staff

"My world" (menu → My world, the packs dialog, or Settings → Editor → "Open my world") makes orgs and staff in the
app and keeps them as one pack in your folder: `my-world.json` (`lib/mine.js`; category `custom`, priority 50). It is
an ordinary pack, read and merged like any other, so one truth:

- an org needs a new name (not one of the game's orgs), a region, 3 to 5 players; tag and colours are optional
- a player name the game or a pack knows is that pro: he moves to your org in a new career (`merge.js`: your orgs
  take their players before another pack's roster keeps them); a new name becomes a player of the pack with the
  rating you give (40 to 99)
- your orgs come in addition: they never stand in for an org that is gone, and they take the region's free
  places first (`maxPerRegion`)
- staff: `coach`, `manager`, `analyst`, `staff`, and the player's own staff `mental`, `physio`, `social`, `scout`; a
  coach with one of your orgs is its coach, everyone else is offered first when a club hires (`staffName`) or you
  hire your own staff in a player career (`ownStaff`, player-staff's market)

Loaded careers stay as they are: My world, like every pack, is for new careers.

## Portraits

A pack player without a photo gets a portrait (`lib/portrait.js`): a figure without a face in a jersey with a headset
and his initials, always the same for the same name. It never pretends to show the real person. It is made the way crests
are (registered in the `ArtBank`, drawn by the window, 160 px). Setting "Drawn portraits for players without a photo"
off: the same silhouette for everyone.

## Categories

Every pack has one category; the settings show a switch only for categories that have a pack.

| id | label |
|---|---|
| `rl-active` | Echte RL-Pros (aktiv) |
| `rl-legends` | RL-Pros (inaktiv/Legenden) |
| `creators` | Content Creator |
| `fortnite` | Fortnite-Pros |
| `football` | Fussballer |
| `custom` | Eigene Packs |

In `rl-active` / `rl-legends` packs, players with status `creator` count as `creators` and `retired` /
`inactive` players as `rl-legends`, so one Liquipedia pack feeds three switches.

## Where packs go

- built in: `core/plugins/world-plus/packs/<id>.json`
- yours: `<install>\data\world-plus\<id>.json` ("Open folder" in the dialog; env `RLC_WORLD_PLUS_DIR` overrides)

Pictures sit in a folder named like the pack: `<id>/logos/...`, `<id>/photos/...` (PNG or JPEG; JPEGs are
turned into PNG and shrunk to 256 px). A pack in your folder with the id of a built-in one replaces it.
Built in: `rl-corrections` (community reports) and `rl-more-players` (935 real players on Liquipedia the game lacks,
as of 2026-12-15; the list with nation and category: [docs/MORE-REAL-PLAYERS.md](../../../docs/MORE-REAL-PLAYERS.md)).
`rl-liquipedia` (built with `scripts/liquipedia-pack.js`, as of 2026-12-23): the 212 active orgs of the scene with a
current roster of three or more, with coach, colours, tag and Y handle, and the disbanded ones. Only esports orgs become
clubs: national, school and women's teams are left out (their players stay free agents). Hardly any team logo has a free
licence (five do, from Wikimedia Commons), so the others wear a crest drawn for them in their own colours. The pictures'
authors and licences: `packs/rl-liquipedia/CREDITS.md`.
`rl-legendary-teams`: 60 famous orgs of the past with their players (FlipSid3 Tactics, iBUYPOWER, Gale Force ...), put
together by M8 Poulet. Its manifest says `addOnly` and `fill`: orgs with `fill` take their players after every other org, an
org that still plays keeps today's roster, and places whose player is elsewhere go to free players. What is still missing, club by club: [docs/WORLD-GAPS.md](../../../docs/WORLD-GAPS.md).

## Crests

A club without a logo of its own (a new org, one that replaces a disbanded org, or an org of the game whose logo is
missing or wrong) gets a crest (`lib/crest.js`): a
shape, the club's two colours (the pack's when it has them) with a pattern, and its tag, always the same for the same name. The crest's colours become
the club's and its tag the club's tag, so crest, kit and scoreboard belong together like a club of the game. The main
part asks (`ArtBank.registerCrest`, `deps.draw`), the game window draws it on a canvas in the hub's Montserrat and sends
it back as a PNG (`crestDrawn`), and it is written like every world-editor picture ("custom:<key>"), so the game shows
it everywhere, and our BakkesMod plugin's scoreboard too. A missing picture is drawn again when a career loads.

Packs are applied by `manifest.priority` (low first, default 0): a later pack changes only the fields it
fills (the shipped `rl-corrections` pack has priority 10).

Problems are shown in the dialog and in the "What the packs do" setting, in German and English. Errors
(the pack is not used): not JSON, wrong `format`, unknown category, no `source`. Warnings (the entry is left
out): bad region, duplicate names, picture without licence, picture path outside the folder, and so on.

## Pack format

```json
{
  "format": "rlc-world-pack",
  "formatVersion": 1,
  "manifest": {
    "id": "my-pack", "name": { "de": "Mein Pack", "en": "My pack" }, "category": "custom",
    "version": "1.0.0", "date": "2026-12-12", "priority": 0,
    "source": { "name": "Who made the data", "url": "https://...", "licence": "CC-BY-SA 3.0",
                "attribution": "Shown in the dialog and the settings" }
  },
  "orgs": [
    { "name": "Nova Esports", "aliases": ["Nova"], "tag": "NOVA", "region": "eu", "status": "active",
      "colors": ["#112233", "#ffcc00"], "logo": "logos/nova.png",
      "logoCredit": { "licence": "CC-BY-SA-4.0", "author": "...", "source": "https://..." },
      "badLogo": false, "roster": ["Alpha", "Bravo", "Charlie"], "coach": "Coachy", "tier": 2,
      "results": [{ "tier": 1, "place": 3, "event": "..." }], "socials": { "y": "NovaEsports" },
      "followers": 120000, "replaces": "Old Name" }
  ],
  "players": [
    { "handle": "Alpha", "name": "Alex Example", "nation": "France", "born": "2005-03-14",
      "role": "player", "status": "active", "team": "Nova Esports", "tier": 2, "rating": null,
      "potential": null, "photo": "photos/alpha.png", "photoCredit": { "licence": "CC0-1.0" },
      "socials": { "y": "AlphaRL" }, "followers": 5000 }
  ],
  "staff": [{ "name": "Mia", "role": "manager", "team": "Nova Esports" }]
}
```

- regions: `eu`, `na`, `sam`, `oce`, `mena`, `apac`, `ssa` (also "Europe", "North America", ...)
- org status: `active`, `inactive`, `disbanded`, `fake`; `badLogo: true` = the game's logo is wrong
  (placeholder unless the pack has a logo); `replaces` = this org takes the place of that game org
- player role: `player`, `substitute`, `coach`, `creator`; status: `active`, `inactive`, `retired`, `creator`
- `born` (YYYY-MM-DD) or `age` (at `manifest.date`); ages move on to the career's start day
- pictures need a licence (`logoCredit` / `photoCredit`), else they are not shown

## Ratings

On the game's scale (its clubs 59 to 95, its pros club strength plus or minus 3). Every step is written into
`basis` (lib/rating.js):

1. anchor: the strength of the game's club the player joins, or the game's own rating of that free agent.
   Without one: tier base (1: 84, 2: 74, 3: 66, 4: 58, unknown: 52) plus results (best one; tier-1 event
   1st +8, 2nd +6, top 4 +4, top 8 +2; tier 2: 5 / 4 / 3 / 1.5; tier 3: 1st +2, top 4 +1; each further
   top-4 +0.5; at most +10). The game's top-end softening is applied as for its own pros.
2. substitute -3, inactive -5, retired -8, creator -10
3. age: under 17 -3, 17 -2, 18 -1, 19 to 25 0, 26-27 -1, 28-29 -2, 30+ -4
4. 45 to 95; a `rating` the pack sets is kept (40 to 99)

Potential: rating + room by age (16: +14, 17: +12, 18: +10, 19: +8, 20: +6, 21: +5, 22: +4, 23: +3,
24: +2, 25: +1, older 0; none for inactive or retired), at most 99.

## Opens with more than 16 orgs

The game plays every open with 16 and takes the region's best 16 by ranking points: with more orgs, the
rest would never play. Here the field stays 16: your club always plays, the best (16 - `qualifierSlots`) by
points are in, and the other places go to a qualifier among the rest: strength (best three ratings) + 3 for
every open missed in a row + a draw from 0 to 8 (the same for the same event). A field once made is kept in
the career data (last 8 per region). Switching the plugin off gives the game's own rule back.

## Game parts used

Hooks (all undone when the plugin stops): `engine:clubPreview`, `engine:generateLeague`,
`league:knownFollowers`, `league:newClubManager`, `league:eventField`, `league:handleFor`.
Read only: `main worlds()` (picture store: `materialize`, `artFile`), `main realFor`, `main LOGO_SRC`,
`league freeAgentList`, `REAL_ABBREV`, `softenTop`, `careerStartFor`, `rankingPoints`, `managerNamesInUse`,
`EVENT_FIELD`.

Service `world-plus` (for other plugins): `staffName(used, rand)` (the staff plugin uses it for new staff
names; your own staff first), `ownStaff(role, used)` (player-staff's market), `profileOf(name)`, `orgProfile(name)`, `packs()`, `report(state)`, `yHandle(socials)`.

## The Liquipedia pack

`scripts/liquipedia-pack.js` builds `packs/rl-liquipedia.json` (and its pictures) from the Liquipedia
Rocket League wiki. From the repository folder:

```
node scripts/liquipedia-pack.js --dry-run       # plan only, no requests
node scripts/liquipedia-pack.js                 # build (contact: the project page)
node scripts/liquipedia-pack.js --contact "<your e-mail address or web page>"   # build with your own contact
```

Liquipedia's API terms ask every tool for a way to reach its author, in the User-Agent. By default that is the
project's page: `BoostHub-PackBuilder/0.1 (https://github.com/imikwy/RLC_BoostHub)`. With `--contact` your own
contact is added (`...; contact: <yours>`), for your own builds and forks; it is never written into a file.
The script follows the terms: one request every 2 seconds, gzip, `action=query` only (no `action=parse`),
50 pages per request, every answer cached in `.liquipedia-cache/` (an interrupted run resumes; `--offline`
uses the cache only, `--refresh` asks again). See the script's header for every option.

**Rosters.** Most kept team pages only say `{{ActiveSquadAuto}}`: their roster is in Liquipedia's database, not in the
page's text. `resolveRosters` puts it together from (1) the club each player's own page names, (2) the squad on the team
page and (3) the club's last line-up in the season's RLCS tournaments (starters, substitutes, coach). A player whose own
page names another club, or says he stopped, is on no other roster; nobody is on two. `type=staff` squads are staff.

**Levels.** Places come from the participant tabs of a tournament page ("Top 16", "Places 17-32") and its playoff
bracket. An open counts as tier 2 for its first 16, one tier less for each step below, and one tier less in Oceania,
Asia-Pacific and Sub-Saharan Africa. A club without an open or a major this season is tier 4.

**Colours and tags.** The two club colours are read off the logo (`scripts/logo-colors.js`: a small thumbnail is looked
at, the logo itself is not kept). Where the page names no logo, `logoFiles` looks for it in Liquipedia's picture archive; tags are the short names that lead to the club's page ("KC", "SSG").

Licences: Liquipedia's text is CC-BY-SA 3.0; the pack says so in its manifest and the plugin shows the
attribution. Logos and photos are only downloaded when their file page shows a free licence (CC-BY, CC-BY-SA,
CC0, public domain; not NC/ND, fair use or "copyright"), with licence, author and source stored for each.
Most team logos are not free: those clubs get a crest. The few free pictures on Wikimedia Commons are named one by one in
the script (`WIKIMEDIA`), as most esports people there with a player's name are somebody else; black logos are turned
white for the dark menu.
