# Season calendar: a full, real-feeling season from day one

Status: implemented (tournaments 0.2.0, career-ui 0.1.17); version 2 with special events, other formats, the
Midweek Series and the season page: tournaments 0.4.0, career-ui 0.1.20 (section 8). Code:
`core/plugins/tournaments/circuit.js` (plan and fields), `mixed.js` (drafted rosters), `season.js` and `season-ui.js`
(the season page), `main.js` (per season, per day, mails), `core/plugins/ewc/engine.js` (the formats),
`core/plugins/career-ui/calendar.js` (the month card). Tests: `test/tournaments-circuit.test.js`,
`test/tournaments-specials.test.js`, `test/career-ui-calendar.test.js`, the in-game test in `test/tournaments.test.js`.

## 1. The complaint

Players say the calendar is empty from the start and that the first thing they do is create tournaments of their
own. The home calendar also looks poor: almost every day shows a "⇆" sign, and an event is a two-letter code ("O4")
squeezed onto a gold line it overlaps. They want what football careers have (league, cup, international), seasons
that feel different for ten years, not two or three, and no system that real Rocket League does not have.

## 2. What fills a season today

The game (RL Career Hub, `engine/league.js`) schedules the RLCS backbone itself, the same every season. Only the
look of the Majors rotates (`season-styles.js`: original, Birmingham/Raleigh, Copenhagen/London). The user's save
(season 1, 2026) has:

| When (2025/26) | Event (game) |
| --- | --- |
| 15–17 Nov | Open 1 |
| 17–19 Jan, 31 Jan–2 Feb | Open 2, Open 3 |
| 20–24 Feb | Boston Major |
| 28 Mar – 27 Apr | Open 4, 5, 6 (every other weekend) |
| 21–25 May | Paris Major |
| 13–15 Jun, 11–13 Jul | RLCS 1v1 Open, RLCS 2v2 Open (per region) |
| 8–10 Aug | Last Chance Qualifier |
| 16–21 Sep | World Championship (+ 1v1/2v2 finals) |
| 7–14 Oct | World Cup (nations) |

The plugins add: the EWC in August (ewc plugin, manager careers), the user's own tournaments (tournaments), and
small cups of other orgs (tournaments, setting "Other orgs host small tournaments", off by default).

Empty stretches: October–mid November (6 weeks), all of December, early January, March (5 weeks), June, July and
late September. That is why players start by hosting their own events.

## 3. The real calendar (research, December 2026)

**RLCS 2026** (the game's season 1): two splits with three online Opens each, each split ends in a Major (Boston,
February; Paris, Paris La Défense Arena, May), then 1v1/2v2 events in June/July, regional LCQs July/August, and the
World Championship in September (Fort Worth). The season began with a **Kick-Off LAN of 12 teams in Copenhagen,
5–7 December 2025**, which the game does not have. Next to the RLCS: the **Esports World Cup** in Paris, 12–16 August
2026 (16 teams, $1,000,000), and the new **Esports Nations Cup** in Riyadh, November 2026 (national teams; the
game's World Cup plays that role).

**RLCS 2027: the new thing.** Epic restructured the season into the **RLCS Club Championship**, in three acts:
1. Regional **Club Opens** in November (online; four of them send their winner to the Kick-Off: Europe, North
   America, MENA, South America), then the **Kick-Off in London, 9–13 December 2026** (Copper Box Arena): 20
   partner clubs plus 4 qualifiers, one double-elimination bracket, the top 8 seeds start in upper round 2, a
   $300,000 pool (Liquipedia) next to a separate partner-club pool.
2. The **Club League**: online, from early January through February, 64 clubs in seven regions (12 in Europe and
   North America, 8 elsewhere), in groups; the Kick-Off teams are in automatically, the other places come from the
   Club Opens.
3. The **Club Finale**: 16 teams on LAN, in the United States, around March; Swiss stage, then an 8-team bracket.
   City and prize pool are not announced yet.

What happens in 2027 after March was not announced when this was written. The game keeps its own Opens, Majors and
Worlds every season, so they stay the backbone, and the Club Championship is added in the months where they leave
room (November–March).

Sources:
- [RLCS 2026 season announcement (rocketleague.com)](https://www.rocketleague.com/en/news/rocket-league-championship-series-2026-season)
- [All you need to know about the RLCS 2026 season (Strafe)](https://www.strafe.com/news/read/all-you-need-to-know-about-the-rlcs-2026-season-key-changes-and-dates/)
- [BLAST LAN list (Kick-Off Copenhagen, Boston, Paris, EWC Paris, Fort Worth, Kick-Off London)](https://rocketleague.blast.tv/tournaments?type=LAN)
- [EWC 2026 Rocket League survival guide (esportsworldcup.com)](https://esportsworldcup.com/en/news/ewc26-rocket-league-survival-guide)
- [Esports Nations Cup 2026 (Liquipedia)](https://liquipedia.net/rocketleague/Esports_Nations_Cup/2026)
- [RLCS Club Championship format: the 2027 season in three acts (Spown)](https://spown.gg/en/news/rlcs-club-championship-format)
- [RLCS 2027 Kick-Off in London opens with 24 teams (The Loadout)](https://theloadout.com/rlcs-2027-kick-off-london-24-teams)
- [RLCS Club Championship 2027 (Liquipedia)](https://liquipedia.net/rocketleague/Rocket_League_Championship_Series/Club_Championship/2027)

Sources disagree on some prize pools (Kick-Off: $300,000 on Liquipedia, "$2.5 million" in one article, a $1.3–1.5M
partner pool). Where a number is not known the plan uses an estimate and marks the event `estimate: true`.

## 4. The design: a season circuit around the game's RLCS

Football has league, cup and international play. Real Rocket League has the same three layers, and the circuit
fills them with what the scene really has:

| Layer | Football | Rocket League (in the career) |
| --- | --- | --- |
| League | the league | the game's Opens (2026), the **Club League** (2027 on: weekly match days, a table) |
| Cup | the cup | third-party cups and regional LANs (Winter Cup, Spring Clash, 2v2 and 1v1 cups) |
| International | Europe | Majors, Worlds (game), Kick-Off, Club Finale, EWC, invitational LANs |

Rules:
- **Only kinds of events RL has**: RLCS stages, third-party online cups, regional LANs, international invitationals,
  1v1 and 2v2 events. No invented ladders, no made-up leagues. Third-party series have plain made-up names (the real
  third-party scene is small and changes every year); RLCS events have their real names.
- **Around the game, never on it**: nothing is planned on a game event (or a plugin's, like the EWC); a LAN keeps two
  days to the next event, an online event one. The Club League only needs its match days free.
- **Free weeks**: a few Monday-to-Sunday weeks stay empty on purpose (realistic 4, advanced 3), in the natural gaps
  (before Open 1, between Open 3 and Major 1, before Major 2, summer). They are marked on the calendar: "free for
  your tournament".
- **One truth**: a planned event becomes an ordinary tournament of the tournaments plugin a few weeks before it
  starts (an "ai" tournament run by its organizer). Invitations, real match days, the prize money (club ledger or
  the player's prize share), titles (`tournament:placings` with the event's prestige), news, posts and memory are
  the plugin's existing ones. Nothing is duplicated.

### 4.1 2026 (realistic)

| When | Event | Field | Prize |
| --- | --- | --- | --- |
| 5–7 Dec 2025 | **RLCS Kick-Off 2026**, Copenhagen LAN | world top 12, double elimination | $150,000 (estimate) |
| mid Dec | Winter Cup (online) | region's 16 best, by invitation | $20,000 |
| March gap | Spring Clash (regional LAN) | region's 16 best | $60,000 |
| April/May | Solo Showdown (1v1, online) | open sign-up | $5,000 |
| late May/June | Summer Invitational (international LAN) | world top 8 | $200,000 |
| after Worlds | Autumn Arena (international LAN) | world top 12 | $120,000 |

### 4.2 2027 (realistic): the Club Championship

| When | Event | Field |
| --- | --- | --- |
| ~20 Nov 2026 | **RLCS Club Open** (online, 32) | the region's clubs that are not partners; the user's club signs up or not |
| 9–13 Dec 2026 | **RLCS Kick-Off London** (24, double elimination) | the 20 partner clubs (best 20 by ranking when the season's plan is made) + the Club Open winners of EU, NA, MENA, SAM |
| Jan–Feb 2027 | **RLCS Club League** (online) | 12 (EU, NA) or 8 clubs of the user's region: its partners, then the Club Open's best; two groups, one match day a week (Wednesday), the four best play the region's final day a week later |
| March 2027 | **RLCS Club Finale** (USA, 16, Swiss + playoffs) | Europe 4, North America 4, MENA 2, SAM 2, APAC 2, OCE 1, SSA 1: the user's region from the league table, the others by ranking |

Plus Winter Cup, Spring Clash (moves to April: March is the Finale's), Summer Invitational, Duo Series (2v2) and
Autumn Arena. The game's Opens, Majors, LCQ and Worlds run as before.

Only the user's region plays its Club League as matches (seven leagues would be hundreds of simulated fixtures a
week); the other regions' places at the Finale go by ranking, as their leagues would most likely end.

### 4.3 2028 and later: rotation

- The Club Championship goes on (the assumption: the announced structure stays). The Kick-Off city rotates through
  London, Copenhagen, Paris, Stockholm, Lyon, Madrid; the Finale through US cities.
- The third-party series rotate: each season picks 5 (realistic) or 9 (advanced) from the pool; a series that ran
  last season is more likely to take a year off; always at least one international LAN and one 1v1/2v2 event.
- A series keeps its name and changes its format by year (double elimination, Swiss, GSL groups ...); LAN host cities
  rotate (international: the scene's big cities; regional: cities of the user's region).
- A new series debuts every season from 2028: Duo Masters (2v2 LAN, 2028), Midseason Invitational (2029), Solo
  Masters (1v1 LAN, 2030), Region Masters (2031). The season mail says "New this season".
- The same career always gets the same plan (seeded by the career), another career a different one.

### 4.4 The switch: realistic or advanced

Picked on the new-career screen ("Season calendar", next to series length, difficulty and bots), changeable later in
the settings (Tournaments → In this career; "off" only there):
- **Realistic** (default): as many events as the real scene has (2026: 6 events next to the game's RLCS; 2027: 9,
  four of them the Club Championship), 4 free weeks.
- **Advanced**: a denser circuit: a New Year 2v2 Cup, a Summer Cup (open 32), the Duo Series, the Champions
  Invitational before the season, the Solo Showdown in 2027; later seasons pick 9 series instead of 5; prize pools
  +25 %; 3 free weeks. Still nothing the real scene does not have, just more of it.

Existing careers get "realistic" and their plan from the current day on (nothing in the past).

## 5. Easy to understand

- **The month card** (career-ui `calendar.js`): every event is a bar across its days with its name ("Open 4",
  "Spring Clash", "RLCS Kick-Off London"), in two lanes when events run at once ("+1" when a third does), the Club
  League only on its match days, free weeks as a dashed bar, the user's match days with the opponent's crest, today
  with the gold ring, the transfer window as one thin line at the top of its days instead of a sign on every day.
- **One colour, four strengths** (DESIGN.md: gold is the only accent): RLCS LANs solid gold, RLCS online soft gold,
  international events of others gold outline, regional cups neutral, the user's own tournaments a light outline,
  free weeks dashed. A dot in front of the name: the user's club plays in it.
- **A legend** under the month names only the kinds the month has, and **the next event** sits next to it ("Next:
  Spring Clash · in 4 days", "Now: Boston Major").
- **The season mail** at the start of every season lists every circuit event with its date and place, the free
  weeks, and the debut series.
- **Mails when it matters**: "Qualified: RLCS Kick-Off London" (in the field, nothing to do), "Invitation: Winter
  Cup 2027" (accept or decline under Competitions → Tournaments), "Sign-up open: RLCS Club Open 2027" (with what is
  at stake: Kick-Off place, Club League places). News when a big field is set and when an event is won.
- **The Tournaments page** shows them: "Invitations to your team", "On the season circuit" (announced), running and
  finished like every tournament; the card says what it is ("RLCS", "International LAN · London", "Event in your
  region").
- The game's big calendar lists the planned events too ("Announced, field to come"), without an "Open" button until
  they are tournaments.

## 6. How it interlocks

- **tournaments**: runs every circuit event (fields, match days, prize money, archive); the user's own tournaments
  see the circuit in the clash check and the free weeks on the calendar.
- **ranked**: untouched (its seasons are Rocket League's ranked seasons, not the esports calendar).
- **titles**: placings of circuit events go through `tournament:placings` with the event's prestige (Kick-Off 1.2,
  Club Finale 1.3, invitationals 1.1–1.2, cups 0.7–0.85): champions, finalists and at big events semi-finalists get
  the event's title.
- **social**: news on big fields and on winners; the winners of RLCS and international circuit events post.
- **finances**: prize money goes through the game's ledger (manager) or the player's prize share, like any
  tournament; organizers pay their own costs.
- **ewc**: the EWC stays its own plugin in August; the circuit plans around it.

## 7. Limits and follow-ups

- The game's own RLCS stays the 2026 format every season (Opens, Majors, LCQ, Worlds). Real 2027 may replace parts of
  it; changing the game's own schedule is a bigger step (the engine's qualification and points depend on it).
- After March 2027 the real calendar was not announced; the second half of 2027 follows the 2026 pattern.
- Other regions' Club Leagues are not played as matches (see 4.2).
- Prize pools of the Club Championship are estimates until Epic/BLAST publish them; `circuit.js` keeps them in one
  place.

## 8. Version 2: special events, other formats, the season page

Players wanted a calendar that stays realistic but is fuller, with events that are not the same clubs in the same
upper and lower bracket again.

### 8.1 What is new on the calendar

| Event | Rosters | Format (rotates) | When |
| --- | --- | --- | --- |
| **Mixed Duos** (2v2, region) | captains pick a partner from another club | lives, GSL groups | late October |
| **Captains Draft** (3v3, LAN) | 8 captains, a snake draft, no club mates | gauntlet, lives | early January |
| **Nations Showdown** (3v3, LAN) | the 8 strongest nations' best three | groups + gauntlet, gauntlet | March |
| **Next Gen Cup** (3v3, region) | a draft among players up to 18 | lives, groups + gauntlet | April/May |
| **All-Star Weekend** (3v3, LAN) | every region's three stars (level and fans), one per club, and Team World | gauntlet, groups + gauntlet | late June |
| **Generations Cup** (3v3) | every captain drafts one rookie and one veteran | groups + gauntlet, lives | June/July |
| **Atlantic Cup** and its sisters (LAN) | the clubs, four per region | region against region on points | late August |
| **Last Club Standing** (3v3, region) | the clubs | two or three lives | November |
| **Legends Cup** (from 2028) | a draft among players from 23 | gauntlet, groups + gauntlet | September |
| **Midweek Series** (region) | the clubs, 3v3, 2v2 and 1v1 in turn | one-evening knockout, points 10/7/5/3/1; the best eight play a gauntlet seeded by points | 7 or 9 nights, finals in August |

Four of them are in every season (Captains Draft, All-Star Weekend, the clash, Mixed Duos), the others rotate:
6 a season in realistic, 8 in advanced. A 2026 season has 34 events in realistic (20 before) and 43 in advanced (25); its longest gap shrinks from 36 to 18 days.

Models in the real scene: Twitch Rivals' Rocket League Showdown (captains draft mixed teams in snake order), the
showmatches of creators such as Feer and Wiiz (pros from different clubs, 1v1 and 2v2), the World Cup of nations. The
names are ours, as for the other third-party series.

### 8.2 The formats

- **Gauntlet** (`ladder`): the two lowest seeds open, the winner stays on and meets the next better seed, seed 1 waits
  in the final. Seeding is worth something, and every series is a bigger one than the last.
- **Lives** (`lives`): no bracket. A lost series costs a life, every round is drawn again (same record first, no
  rematch while another pairing exists), the last one standing wins.
- **Region against region** (`clash`): two camps, everybody plays everybody of the other side, a series won is a point.
  Level: the best of both sides play the decider. The whole camp wins, titles included.

The gauntlet and the lives can be picked for your own tournaments too.

### 8.3 How drafted teams are played

The game plays matches between clubs. A drafted team is therefore **carried** by the club of one of its players; the
hooks the 1v1/2v2 tournaments already use put the drafted players in the line-ups (`lineupFor`, `sideLineup`). The
user's team is always carried by the user's own club, and no other team is, so his matches are real match days with
his drafted mates. Everything we draw shows the team's own name. Prize money is split per player (the user's share goes
to his wallet, the others' to their clubs), titles go to the players and not to the carrying club, club histories do
not count these events for clubs that only carried a team.

The user gets in when he is good enough, when he is a crowd favourite (the fans' wild card), or always in the events of
his region. As captain he drafts himself; a manager drafts for his star. A no, or no answer, gives the place to the next
best player.

### 8.4 Filling the year

Specials and nights are placed where they fill the widest gap their window reaches (a little different per career),
never on a game event, a free week or each other. The test plays through 2026 to 2034 in both modes and all seven
regions: nothing is dropped, no gap of more than 24 days (realistic) or 21 (advanced), the winter and free weeks
included.

A running career gets the new events from the current day on, with a mail; what has been played or announced stays.

### 8.5 The season page

Competitions → **Season calendar**: the season as five acts (Opening, Split 1, Split 2, Summer, Worlds) next to each
other on one screen, every event a row with its date, kind and the user's place. On top the event that counts now (a
decision that waits, then what runs, then what comes next) with a countdown, what is special about it, and the buttons:
accept, draft, view. A row puts its event in focus, a second press opens it.

In the menu inside Rocket League there is no such page: the same events are the part "Events" of Competitions →
**Season** (`core/plugins/ingame/ui/p-comp.js`), in the rows that page always had, under the five acts as section
heads. The panel on the right says what the event is and holds the buttons (accept, decline, to the draft, view, the
Midweek Series table, host in a free week); the draft is a part of the tournament's page. Whatever opens
`tournaments.season` there lands on that part.

### 8.6 Limits

- Drafted line-ups and the new formats were tested with simulated games of a stand-in for the hub, not in RL Career Hub
  or Rocket League itself. In the hub's own match screens the carrying clubs' crests show.
- Reports from December 2026 say the RLCS may pause in spring 2027 for a move to Unreal Engine 6. That was not
  official when this was written, so the plan does not have it.
