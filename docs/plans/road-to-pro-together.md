# Road to Pro together (co-op)

Goal (user, 23 Dec 2026): Road to Pro should feel like playing a Rocket League career with a friend. Before, a co-op
friend could not be part of it at all: the setup left them out, Road matches started without them, and the scene treated
every mate as one of its own characters.

## Who owns what

- The host's career is the one truth. The friend is a player of it (`rlcCoop`, made by the coop plugin) on the free
  agent's side, and one of the names in `scene.stack`.
- `road-to-pro/duo.js`: the rules (series, moments, numbers in `scene.duo`), joining, suggestions, votes, chat, the
  friend's view. `road-to-pro/duo-ui.js`: the page "Together" and what the other pages show of the friend.
- `coop/road.js`: the messages (cleaned, bounded, codes instead of sentences), the parts for the direct link.
  `coop/road-ui.js`: the road in the friend's hub.
- `coop/career-play.js` plays Road series (`rlcRoadCup`, `rlcSixMans`, `rlcTrial`) like career matches together. Their
  line-ups stand in the fixture: nobody is swapped in, the friend plays when road-to-pro put them there.
- `ingame/ui/p-road.js`: the same in the menu inside Rocket League, built from that menu's own blocks: the page
  "Together" (`road-to-pro.duo`), the friend on the other road pages, the recap (`over.road-recap`) and the friend's
  own view (`over.road`). It takes the words and steps from `road.duo` (duo-ui.js) and `RLC.coop` (coop/ui.js);
  the hub's dialogs hand over through `RLC.ingame.coopRoad` / `coopRecap` and `road.duoRecap`. The setup's friends
  are a part of the last step (`ingame/ui/start.js`).

## Rules

1. **A person speaks for themselves.** `scene.humans` holds the friends' names; `Discord.post()` drops every line the
   scene writes in such a name unless it is `real`. New scene texts are safe without knowing about co-op.
2. **Nothing happens to a person while they are away:** no poaching, no dilemma, no market, no simulated 6Mans, no
   trust as with bots. Their MMR only moves in games they play.
3. **Same start.** Until somebody has played, the friend has the user's ratings. Later their rating follows their MMR
   up, never down (their free play training stays).
4. **Only the user's click changes the career.** The friend suggests (`road:ask`) and votes (`road:vote`).
5. **No dead ends.** A start that is given up emits `coop:road-ended`; road-to-pro takes the fixture back at once and
   keeps the score by games.
6. **Friends move together:** `sign()` takes them along (a full club lets its weakest reserve go), `goFree()` brings
   them back onto the road.
7. **The friend's own career gets their part** (creditGuest in road-to-pro/main.js, on the friend's hub, from the
   recap). The host's career stays the truth of the series: bracket, team, trials and contracts are only there. In the
   career the friend has open count their 6Mans points, their share of the prize money and their standing with the
   scene, each series once (`scene.guest`). Not in a career they live in together: there it counts already.
8. **"Ready" is said whenever the host may not know it** (sayGame in coop/main.js), not only when it changes.

## Try it

`node scripts/road-preview.js duo` starts both hubs: the host on port 5179, the friend on 5180.
`test/road-to-pro-duo.test.js` and `test/road-to-pro-duo-ui.test.js` run the same two hubs.

## Still open

- A series with two PCs and Rocket League (the join, the result file, the next game) has not been played yet.
- The friend's hub shows the road read-only apart from suggestions; a discussion about the line-up (who sits out with
  three people and a bot) is done in the chat.
