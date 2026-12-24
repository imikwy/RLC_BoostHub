# Co-op, step 2: a career together

Goal (user, 17 Dec 2026): a host shares a career, a few friends play it with them. Every friend has their own path in
it (their own player, rating, stats, contract, titles). First all in the host's org; later in different orgs.
Simple to use, built on what co-op already has (pairing code, online status, the ranked party, the match start).

## What is already there (step 1)

- The pairing: the host makes a code in a career (Social → Co-op → "Invite a player"), the friend enters it once.
  From then on both hubs find each other (Nostr relays, sealed) and link directly (UDP).
- The friend is a real player of the host's career, on the host's club (made once with the game's own makePlayer,
  `rlcCoop` on the player). The host's career is the one truth; only the host's hub writes it.
- The party (ranked): invite, answer, the party's state on every change, the friend's Rocket League state.
- A match together (ranked): the host's Rocket League is the LAN server, the friends join through the tunnel, the
  host's PC runs the bots, our BakkesMod plugin reports the scoreboard (`match.js`, `game.js`, `coop_game.cpp`).

## Step 2a: built (17 Dec 2026)

- **The friend's own path** (`career.js`, message `career:you`): the host's hub sends each friend their part of the
  career when they come online, after every day and when the career is loaded: their player (rating, potential,
  age, form, morale, wage, contract, season and career stats, titles, awards), the club with its mates (the humans
  marked), the next match and the last five results. The friend's hub keeps it with the pairing and shows it in the
  Co-op tab as "Your path", also while the host is offline ("as of …"); a new result is a notice.
- **A career party** (`party:invite` / `party:state` carry `kind`: ranked or career): the host invites a friend from
  the Co-op tab (a "Party" button on the friend's row). The party is one: the same members play ranked and the
  career's matches. At most the host and two friends, like a team in Rocket League. Joining a career party does not
  open Rocket League (a ranked party does: it plays at once).
- **The party beside the friends**: the Co-op tab (first tab of the Social panel) shows "Your party" on top: you
  (host) and every friend in it, with their Rocket League state and an "Out" button; the friend sees the host's
  party card with all mates.
- **A name without a career**: a friend with no career of their own picks the name their player gets in the host's
  career (`setName`); a career's player name is used otherwise.

Checked with two hubs on one PC (setting "This PC only (tests)"): code, online and linked, the friend's player made
on the host's club, career invite, the party on both sides, "Your path" with team and results.

## Step 2b: the career's matches together: built (18 Dec 2026)

`career-play.js`, wired in `main.js`. When the host plays a career match of their club and friends of the party are
players of that club, the match is played in Rocket League together and counts through the game's own result path.

1. **The line-up** (`league:sideLineup`, around): the party's friends always play for the club: the host first, then
   the friends, then the club's best of the rest, the size kept. Only players the club has are put in. Everything that
   asks the game for the line-up (the start, the result, the stats) sees the same one.
2. **The start** (`main:playMatchRlbot`, around): the friends get `match:prepare` (a career party does not open Rocket
   League on joining; this does, the hub's way). The host's match screen says whom it waits for. Once everyone is
   ready, or after three minutes without the missing ones (their players are bots for that game, they hear
   `match:over` "not ready"), the cars are built as the game builds them (`botCarFor`: the club's other players and
   the opponents at their strength, in their cars) and the co-op start runs (`match.js`: the career game's arena, its
   length). Nobody ready at all: the game's own start, once.
3. **The series** (`main:startNextSeriesGame`, around): the next game of a series goes the same way. The game's own
   would load it in an RLBot session of its own, without the friends. A friend gone between games: the next game is
   started afresh as the game's own match (`alone`), never through its "next game", which needs the RLBot match the
   series began with. A finished lobby is left after 45 s while the series waits: Rocket League loads a match of its
   own in it after about 70 s.
4. **The result**: our plugin's scoreboard (`coop:result`) becomes a result file in the game's format (the host, each
   friend and each bot under the name the career knows them by, the host's side blue), handed to the game's result
   read once (`main:readMatchResult`, as sim-rest does) and applied with `tryApplyResultFile`: stats, series, standings
   and the next game are all the game's own. Each friend gets `match:result` (kind career: the label, the lines, the
   series) and their new path (`career:you`).
5. **Failure**: the start given up or the match gone without a result: the game's own "interrupted" path
   (`pauseUnfinishedMatch`: nothing recorded, play the match again). The user calling the match off in the game stops
   the co-op match too.
6. **Ranked** keeps to its own: `coop:result` only for its `rk…` matches, and a friend's ranked never counts a career
   result.

Setting: Co-op → "Play the career's matches together with the party" (on). The host's party card says what happens
at the next match; the friend gets a notice when the host starts one, and the result with the series.

Checked: the flow against a stand-in of the game (test/coop-career-play.test.js: line-up, start, cars, result file,
series of two games, not ready, failed start, no result, the user's cancel, another match's result), and the four
hook points present in the real game (the log line "co-op career: ready (line-up yes, start yes, series yes, result
yes)"). A live match needs two PCs with Rocket League and BakkesMod working (today's Rocket League build is not
supported by BakkesMod yet).

## A friend's player is guarded from the AI (18 Dec 2026)

`career-guard.js`. While the game's own AI steps run (`startNextSeason`, `maybeAiTransfer`, `resolveTransferRequests`,
`processMoraleEscalation`), every co-op player counts as a user, the way the game guards its own player: no retirement,
no free transfer at the end of a contract (renewed for a season), no squad cut, no AI sale, no transfer request, no AI
morale drama. Only in those functions' own code: every function they reach that reads `isUser` (ageing, potential,
ceiling, wages, squad, residency, followers; found by following the game's calls) runs with the marks off, so the
player develops and is paid as before. The marks never stay (finally).

## Different clubs: friends as rivals (18 Dec 2026)

- The host picks the club of each friend's player in the Co-op tab (`friendClub`: the game's completeTransfer, a free
  move on the same contract, any time). The guard (career-guard.js) protects them at any club.
- When the host's club meets a friend's club, `league:lineupFor` (around) puts the friend in their club's line-up and
  the start plays them against the host: `match:join` carries `team: 1`, the friend's plugin picks orange in the team
  menu, the host's plugin keeps `orangeHumans` humans on orange (coop.cpp humansToBlue). The result file has their
  line on the opposing side; their `match:result` is told from their side.
- Hubs say what they can (`caps` in the published state); a friend without "career-match" is left out of career
  matches together (their player is a bot), so an older hub never counts one as ranked.
- Ranked's party of the day no longer closes a career party (the service's remove ignores ranked's "closed" for it).

Still needs a live check with two PCs: the orange pick in the LAN lobby's team menu.

## Step 3: a career for every player of the team (18 Dec 2026, owner: "each player still has their own career, all play
for the same team; think of the calendar and how the players train themselves from the start")

The host's career stays the one truth (one world, one calendar, one club); inside it every friend runs a career of
their own: their player, their training, their progress, their path. What each one does:

- **The calendar is the party's.** The host advances the days, but not past a friend who is busy: a friend online in
  the career party is *ready* (in the menu), *training* (in free play: counting for their player), *in a match*, or
  *not ready* (they said so). The host's Advance (a day, to the next event, simulate to a date) waits for them: the
  game's own advance is held with the reason the game already knows ("drill": auto-advance stops, simulate-to waits
  and tries again by itself), the host's screen says whom it waits for with "Continue anyway", and the friends get a
  "the host wants to go on" notice with "Ready". Offline friends never hold the calendar.
- **Every player trains themselves.** A friend's free play in their own Rocket League counts for their player in the
  host's career, by the same rules as the host's own (training/model.js: 5-minute blocks with the ball, the
  touches, the daily limit): the friend's hub counts the blocks and sends them, the host's hub gives the XP to the
  friend's player with the game's numbers (xpBar: the XP to the next point, the rating's cap), never lowering their
  potential, within their own daily limit. The friend sees "+30 XP for your player in ikwy's career" in Rocket League
  and their progress in their path.
- **Their own path** (career:you) carries the training: today's XP and its limit, the progress to the next point.
- **The party in the header:** next to your own picture, top right, the pictures of the party (each hub sends its own
  picture once, 64 px), with a ring for ready, training, in a match or away; a click opens the Co-op tab.

## Later

The friend's own inbox and offers in the host's world (the friend choosing their club and contract themselves), more
than three humans in a club (rotation), matches between two friends' clubs (both away from the host).
