# A real career, lived together: how to build it

For the session that builds [the design](README.md). Everything named here was read in `claude/shared-career`
(PR #24, head `4b5bd43`, 2026-12-23) unless it says **assumption** or **live check**. A second, independent pass went through every claim
and ran parts of the code; what it found is worked in. Line numbers move: search the names.

RL Career Hub's own code was not available. What only it can answer is listed in section 10.

## 0. Before the first line

1. **Base:** PR #24 has to be in the branch you start from. Without `core/plugins/together/` nothing here has a place.
2. Read, in this order: `docs/plans/career-together.md`, `together/world.js` (what travels), `together/session.js` (who tells whom),
   `together/club.js` (training, locker, bonds), `together/talk.js` (messages that are not lost), `ingame/PAGES.md` (how a page is written),
   `ingame/ui/p-together.js`.
3. Only on where PR #24 is on: with the menu inside Rocket League (`together` service `active()`).
4. Build the milestones in order (section 7). Each one is a release players can feel. Do not start the next one with the last one unplayed.
5. The rules of the repo stay: `ctx.career` first, logic in pure files with tests, German and English, no game code copied, a setting where
   players could disagree, `CHANGELOG.md` and `FEATURES.md` when players notice it.

## 1. Where a fact lives

Every fact in this plan has exactly one home and one writer. Most bugs of this feature will be a fact in the wrong one.

| | Home | Who writes | Examples |
| --- | --- | --- | --- |
| **The world's** | the host's save, travels to all | only the host | captain, promises and results, front pages, internal table, wall, house rules, the title's holder, bets, dated moves, **the list of real people** |
| **Mine** | my own save, never leaves | only my hub | an offer I kept quiet, my sealed season goal, my head, my mail, what the coach told me |
| **Of the moment** | memory of the host, short messages | host decides | open rooms (section 3), who watches, faces |

Traps in the code as it is:

1. **`news` and `headlines` are the world's.** What a member's hub writes there is gone with the next `settle`. The same goes for every field of `players`:
   `ctx.career.morale(mate, …)` on a member's hub is wiped. Effects on world fields are asked from the host.
2. **`state.rlcCore.world`** (condition, relations, memory) is **mine**. Right for what AI people think of me, wrong for how a real friend is doing.
   And it means: in the host's save the AI mates have an opinion of the *host* and almost none of the members. Anything that asks "whom does this mate
   like" needs each hub's own numbers (section 6.8).
3. **Whatever I change on my own player travels within about three seconds.** `Member.me()` compares `SELF` (wage, contractSeasons, asking, wantsOut, refusing, signedDate) and the
   club with the world and sends every difference; the host writes it and it goes to everybody. **So the game's own contract functions must not
   run before a reveal.** Until then a choice is only an *intent* in my save.
4. **`book` travels as one field.** `delta.js` compares by id only `players, fixtures, teams, events`; everything else is sent whole when it changes. The book holds up to 1,200 story
   entries. New history goes into a list with ids (section 2).

## 2. What you do arrives: the told list

One list for "something happened in somebody's life". `together/told.js` (pure).

```js
{ id: 4711, e: "k3f9", d: "2026-04-04", s: 31, k: "quote", p: 123, c: 10, v: "club", w: 0, x: { to: 145, q: "mate:3", tone: "cocky" } }
//  e: epoch of this world (new when the host opens an older save)   s: the club's series count   k: kind   p: who   c: club
//  v: all | club | two   w: weight 0..100   x: facts, never finished sentences
```

- **Way:** my hub `t:tell` → host cleans (kind known, sender is `p`, fields bounded, at most 30 a day and person) → list → travels with the world. What should show at
  once also goes out as `s:told`; it is *shown* from there and only *kept* from the world, else it vanishes and comes back.
- **A secret is not told with a filter.** It is not told at all until it is public. `v` is for the page, not for safety.
- **Append only.** `apply()` appends and `sign()` ignores the order, so sort by id when reading.
- **Once per entry and hub:** `ctx.events.emit("together:told", entry)`. The marks (epoch + id) are in my save. **Every entry older than 3 series (`s` against `beat`)
  and everything that is there when I join is marked as seen without an event.** Decide by the entry, not by the parcel: somebody away gets single days as long as the gap fits the host's last 40 changes, and all of them would fire.
- Then also `ctx.career.remember({ type: "together.<kind>", … })`, so plugins that read the memory find it without knowing this plan. Not for the ones marked silently.
- **Keep:** 600 entries; at the season's end weight ≥ 50 stays. About 115 bytes each.
- **Older members:** `VERSION` is looked at only in `w:hello`; after the first whole world `bring()` sends days again, and with another `LISTS` the signs differ, so every change would cost a failed parcel and
  a whole world. Keep the version on the person (`p.v`) and give older ones a second set of index, sign and days without the new fields.

- **The way in and out:** `worldOf()` and `settle()` carry only `WORLD`, `WORLD_PLUGINS` and `book`. Everything new that is the world's (captain, title, bets, moves, people, beat, night, house rules …) goes under **one** key `w.life = {…}`, plus the list `told`. Both functions have to know both, or nothing of it ever reaches a save.

| Kind | Told by | Host writes into the world | Friend's hub makes of it |
| --- | --- | --- | --- |
| `promise` | host, from the lines | internal table | caster line, press question, headline |
| `quote` | who was interviewed | – | card (other clubs), next press question |
| `post` | who wrote on Y | – | the post in the friend's feed, author = the person |
| `rumour` | their hub, `p: 0` | headline without a name | press question "do you know who?" |
| `offer` told, `stays`, `moves` | the person, host | news, wall | meeting, signing screen |
| `record`, `streak`, `award`, `rank` | host | news | countdown, tunnel line |
| `captain`, `meeting` | host | news, never who voted what | coach line |
| `top` (Platzhirsch) | host | news | title over the car |
| `down` ("tell the team") | who pressed it | – | card with three real things |
| `rival` | host | news | tunnel, press, Y of the rival's star |

## 3. One mechanism for everything sealed: rooms

Promise, moment, captain, meeting, free evening, contract reveal, awards, trophy, front page, live interview: one thing. `together/rooms.js` (pure, like `club.js`):

```js
room = { id, kind, asked: [pid], sealed, from, until, max, q: {...facts}, options, said: { [pid]: any }, over: null }
open(o)   say(room, pid, a) → bool   tick(room, now) → "wait" | "over"   close(room, …) → result   seen(room, pid) // what one person may see
```

**The line.** `tell()` uses the direct link when it is up, and that is **one packet nobody confirms**. For a chat `talk.js` has an outbox for that reason. Rooms need the same: `r:open`, `r:say`, `r:over` and `t:tell` carry an id, are repeated
every 2 s until confirmed (`r:got`), and are taken once. Without it a lost answer is "said nothing". And the messages have to be let in: `coop:message` in `together/main.js` only takes types that match
`/^[pwdscm]:/`, a member only `s:` and a few more. Add `r:`, `t:`, `f:` on both sides. All must fit one packet (`fits`, 1,100 bytes).

**Sealed means sealed.** Four places leak today or would:

- `seen()` gives *who* has answered, never *what*, also to the host's own page.
- `coop/main.js` pushes every message it does not know to the window with its whole body (`ctx.ui.push("message", …)`). Not for `r:` and `t:`.
- `clubOf()` hands the whole locker object to everybody, `votes` included. Votes and picks move into the room.
- Never log an answer. `core.log` is a file people send around.

**Time.** Each kind has its own `max` (promise 15 s, meeting 20 s, with two people 10 s to talk and 20 s once more, contracts 60 s, trophy 75 s). Over when all who can answer have, or at `until`. No answer is an answer: each kind says which.

- **Who can answer:** here, and not *driving*. `doing` is the wrong sign for that: `now()` in `together/main.js` says `"match"` for the whole series and on the end screen too, so after the final whistle nobody would be asked. Driving = a game runs and is not over (`over !== true`, as
  `coop/party.js` reads it). Promise, pause and time-out are allowed during a series. Career-wide rooms do not open while somebody of the circle is driving.
- **The day waits:** a reason `"room"` in `clock.look()`. That is not enough: with nobody else online the `league:advance` hook in `together/main.js` calls `next()` without looking at the clock. Ask for an open room there too.
- **During a match** `ctx.actions` throw unless registered with `duringMatch: true`, and such an action must not change the career. Register the room actions that way, keep answers in memory, write effects when the match is over.
- Somebody goes offline: their place is empty, the room goes on. The host goes offline: the room is gone, nothing counted.

## 4. Nobody speaks for a real person

```js
ctx.career.isPerson(id)   // core/kernel/career.js: the user, or somebody real who lives in this career
```

**It reads the save, not the connection.** `together.people()` is empty on a member as long as the host has not said `s:state`; on a reconnect the missed days arrive *before* that, and all friends would be AI for those days. The host writes
`people: [pid]` into the world.

Then every place where the game lets a player **act or feel**. A person is never picked there:

| Where | What to change |
| --- | --- |
| `y-social/main.js` | who writes: `mates` in the series reaction and on quiet days, `squadOf()` and all its users, `strong` and `pool` after a title, `others` / `pros`, scene authors. Being *mentioned* is fine. `servicePost` with a person as author: only from a `told` entry. |
| `rivals/main.js` | `npcChallenges` (pool and `queue`), `npcDecides`: a challenge to a person goes to their hub as a real question. With a person only the record is kept (meetings, 1v1), no level from relations. |
| `awards/main.js` | `posts()` → `react()` writes a post in the name of every winner who is not `isUser`. |
| `commentator/main.js` | `answer()` changes what *every* mate thinks of me and their morale. Only AI mates; morale through the host. |
| `wellbeing/main.js` | `tracked()`, the match step, `maybeAbsence`, `burnout`: skip persons who are not me. |
| `ranked/main.js` | mates that ask, get tilted or leave: knows `rlcCoop` in places, not everywhere. Use `isPerson`. |
| `player-staff`, `squad-voice`, `creator-hub` | mates the staff looks after, "is unhappy", collabs: a person is asked, not rolled. |
| `social/main.js` | done (`isReal`), change it to `isPerson`. |

**Unknown:** what the game's own `socialAfterMatch` writes for club mates. Look at a real save after a match together.

**A test keeps it that way:** `test/no-puppets.test.js` lives 60 days with two persons through each plugin (awards and commentator too) and fails when a post, message, challenge, absence, morale or relation change has a person
as its author.

## 5. A match I lived through

`game:match-finished` cannot carry this. It fires when the game's `playMatch` resolves; in a match together the inner start resolves when the match is **on**, not over (`coop/career-play.js`, `playTogether`), and `commentator` marks its match as finished then. So together perhaps nobody is
interviewed at all (**live check**). And in the hub of somebody who *joins* a match nothing starts at all.

Add an event that is worked out from the save, **once per fixture and hub**:

```js
ctx.events.emit("career:match-lived", { state, fixture, date, won, played, ran: "here" | "there" | "sim", catchUp: false })
```

- From: `fixture.played` of my club + a mark per fixture id in my save. Looked for after a result, after a day, after a world.
- In `world.js` `live()` it must come **after the last `settle`**. After the first one, everything a listener writes into `players` is wiped again, and the date is the host's, not the match's: hence `date` in the event.
- More than one at once: all but the newest with `catchUp: true`. Then effects count, but no scene, no interview, no post.
- Move to it: `commentator` (interview), `player-staff` (`afterMatch`). `wellbeing`, `rivals`, `creator-hub`, `lifestyle` also run on `game:day-advanced`, three of them scan the save by fixture: they get it a day later today, moving them is
  nicer, not needed. The rest is about the game itself and stays.

`w:me` gets `body: 0 | 1 | 2` (fit, tired, at the limit). The head never travels.

## 6. The parts, one by one

New files in `core/plugins/together/` are pure and get their own test. `main.js` has 1,273 lines: wire new parts in files of their own (`wire-match.js`, `wire-club.js`, `wire-season.js`), not in it. Pages go into `ingame/ui/p-*.js` with
`ig.own`.

### 6.0 The clock · `beat.js`

```js
series(state, club) → n        // series the club has played in this career, counted by the host
evening(now, last) → bool      // the career was closed for five real hours
```

Everything that waits, repeats or ends uses these two, never `addDays`. Kept in the world: `beat: { [club]: n, evening: n }`.

### 6.1 The stake line · `stakes.js`

- `stakeOf(state, fixture) → { win, lose } | null` as keys with facts: `through`, `out`, `seed`, `points`, `playoffs`, `last-chance`, `title`, `major`, `worlds`; else among people: `rival`, `record`, `streak`, `bet`, `reunion`; else `null`.
- **Assumption:** the event's shape in the save says enough (brackets, groups, Swiss records, `ranking`). `ewc/engine.js`, `tournaments/logic.js` and `road-to-pro/bracket.js` already work with it. When a case is not understood: no line. **A wrong stake is worse than none**, so
  test it by playing the rest of the event both ways with the plugin's own simulation and comparing.
- Also for people without friends. If only one thing of this plan is ever built, build this one.

### 6.2 Promise · `promise.js`

```js
need(avg, games, chance) → n      // the whole number whose Poisson chance is nearest to .5 / .3
cards(state, me, occasion, last) → [{ kind, bold, who? }]
settle(promise, rows, won) → { have, need, state: "full" | "half" | "none" | "broken" }
```

- `avg` from `player.season` (it travels, every hub has it); under 10 games 0.6 goals, 0.4 assists. Goals against: the club's average over its last 15 games.
- `occasion` is worked out by the host, so all see cards at the same match.
- `m:ready` goes to whoever *starts* the match, not to the career's host. And the starter never says it at all (`sayReady()` returns when the match is mine). So a message of its own: every hub, the starter's too, sends `r:near { fixture }` when its match page opens; the first one opens the room. Not through `w:me` `doing`, that is
  overwritten every 3 s. It never holds the kickoff.
- Interrupted, forfeited, or the person did not play all games: the promise is off.

### 6.3 Moments · `moments.js`

- Feed: `bm:match-event` on the hub that runs the match (`commentator/README.md`). **The commentator owns the feed**: with captions off its `syncFeed` sends `caster { on: false }` every 3 s. Give it a service call `want(reason, on)`; the feed is on when captions *or*
  somebody want it.
- **Names:** people stand there under their Rocket League name, not the career's. The map is in `run.names` (`coop/match.js`) and used in `career-play.js` `resultFile`: hand it out.
- **With the result, not beside it:** a second parcel has no order against `match`, and the locker room opens 400 ms after the result. Extend `resultOf` / `put` in `matches.js` with `mo: [...]` (at most 8).
- **Live check:** `caster_game.cpp` sends only for `Where::Offline`. For a co-op host the plugin counts its match as an offline one; nobody has looked whether the feed runs there.
- Without a feed: goals with second from `bm:match-report`; without that the best row.

### 6.4 Locker room · `club.js`

- `vote()` takes only rows with `mark >= best - 1.5`. The question depends on the people: three or more vote, two pick a moment, one none.
- Same pick: `closer(a, b, 1.2)`, and the moment is told with `w` ≥ 60 (that is what the wall shows).

### 6.5 Press, live · `press.js` + `commentator`

- Host: `pick(…) → pid | null` (README 3.6), opens a room `press` for the whole club: one can answer, the others watch. A room can overtake the world on the fast line: **the hub that answers waits until it has lived that fixture**, the room's clock starts then.
- `commentator`: split `maybeInterview` in *is there one* (together: the host's word) and *make it* (the person's hub). The question travels as key and facts, each hub makes the sentence in its language. New pools: `mate`, `promise`, `rumour`, `rival`, `derby`, `reunion`, `captain`, `final`.
- `interviewFor` asks 2 to 3 questions today: one, two after a big match.
- The answer: effects on me local, on AI mates' relations local, on morale through the host.

### 6.6 Front page · `frontpage.js`

`headline(facts, used) → { key, vars, w } | null`, three facts, the second story, the quote **with its question**. Stored as facts (`told`, kind `page`, about 200 bytes), drawn new every time. Picture: `RLC.together.face`, else crest. No Rocket League screenshots.

### 6.7 Trophy, title, bets, watching · `glory.js`, `among.js`, `watch.js`

- **Trophy:** a room. "All hold": each hub sends `hold: true/false`, the host says *up in 800 ms*, as a relative time (PC clocks differ) and four times within 300 ms (a lost packet must not wait for the 2 s repeat), so it goes up together. The scene has one car today (`ingame/scene.js`): the others are faces around it. Several cars in the picture would be a job for `bakkesmod/src/scene.cpp`,
  later. The trophy is drawn (own picture), not Rocket League's.
- **Table:** per person and season `[games, goals, assists, saves, markSum, potm, promises, tips]`, counted by the host once per fixture id.
- **Top dog:** `{ pid, since, defends, stars, by }`. The 1v1 is **not** startable for every pair today:
  - a friend ignores `match:join` unless they sit in that party (`friend.party === id`). `seat()` seats only people of today's match. The challenge has to seat both, and `seat()` has to pause for it;
  - `introduce()` pairs only people of one club or with a match in 5 days: introduce on the challenge;
  - an unknown `kind` becomes `"ranked"` in `party.js` `clean()` and the friend gets the ranked menu. Use `kind: "career"` with a label, as `pitch()` does;
  - mode 1 is in the protocol, nobody has played it from a career together (**live check**).
  - The other kinds: drills have a score in `training`; a head start is a rule for the count, not for the game. Free play counts minutes and touches only: a goal counter there is new work in the BakkesMod plugin, later.
- **The title over the car:** a service call in `titles`: `wear({ text, color, until, src })` lies over the picked title and is gone by itself; `ownLine` / `ownLook` carry it to all. Same call for bets. Off at any time.
- **Watching:** `f:watch` to the host → starter; the starter sends `f:live { id, s, left, ot, ev? }` on change, at most once a second, only while somebody watches.

### 6.8 Captain, meeting, coach, rival · `council.js`, `rival.js`

- Effects of a meeting only through what exists: `squad-voice` (sign; bench only AI for AI), relations of club and coach, `bk.trained`.
- **AI mates' opinions:** when a room needs them, each member's hub sends what its AI mates think of its own person (bounded −100..100). Without it every AI is for the host.
- `rival(state, club) → { team, star, w }` from fixtures: meetings, margin, knockouts, last 2 seasons. Chosen by the host after five series, checked at half time and season's end. The words come from `rivals` / `y-posts` on each hub, the facts from the host.

### 6.9 Storylines · `stories.js` + `stories/*.js`

```js
module.exports = { id: "offer", v: 1, size: "big", scope: "one", again: { person: "window" },
  when: (f) => …,  start: (f, rand) => ({ step: "asked", data }),
  steps: { asked: { series(s, f) {…}, on: { tell(s) {…}, quiet(s) {…}, no(s) {…} } }, … },
  end: { stays: { hook: ["offer.stays"], w: 60 }, goes: { hook: ["offer.goes", "reunion"], w: 100 } } };
```

- **Two directors:** a story about one person runs on **their** hub (private until told); about the club or two people on the host. The host gives out places: `t:slot { size }` → yes / not now. **The free evening and the meeting take a place in the same way**, else three things meet between two matches and README 11 allows one.
- Every step has a way out without an answer. A story whose people are gone ends quietly. Steps move on *series lived* (section 5), so a break of three weeks does not run through a story in one second: with `catchUp` at most one step.
- Hooks: `{ key, facts, series, uses }` in the person's save, used by tunnel, press and headline before anything generic.

**The offer and moving on a date.** This does not exist and must be built first:

1. My decision is an intent in my save, nothing else (section 1, trap 3).
2. **`move()` needs two things for this:** a `terms` argument (today it takes wage and seasons from the record in the host's world), and when the one who moves is the host's *own* user, `state.userTeamId` and `userRegion` (members get them from `settle()`, the host has no settle; whether the game's
   `completeTransfer` sets them is unknown).
3. After the reveal the **host** keeps `moves: [{ pid, to, terms, when: "window" }]` in the world and carries it out itself with `move()` when the window ends and no match is pending, until it worked. Not also in my `pendingDeals`, else it happens twice.
4. **`moveTogether()` in `coop/main.js` takes all friends of the old club along when the host changes clubs** (setting on by default). In a career together a person moves by their own yes only: off while `together` is active.
5. Today a move the host refuses because it is in a match can be lost: `stand()` drops `pending` when 60 s have passed and a newer world came (tried: gone after 72 s). That is a bug of PR #24 for the *normal* transfer too. Fix it there first.
6. **Helping out:** `moves` with `back: eventId`. The player's club changes for the event's days. **Assumption:** the event's fields and lineups take it; if not, the stand-in way of Road to Pro (`stand-ins with their club's permission`) is the model.

### 6.10 The free evening · `evening.js`

Opened by the host when 5 or more days until the next match are ahead and fewer than two happened this real evening. Three offers from facts, the same for all. What it gives is done by each hub for its own person when the room is over, marked with the room's id. The scene is a
`told` entry (`k: "evening"`, who, what, with whom).

### 6.11 Season · `season.js`

- Phases in the world: `first-day → running → half-time → night → summer`. The night is a row of rooms on one page.
- **`awards` in a career together loses the members' prizes today:** it is in `WORLD_PLUGINS` with its `settled` flag, and `settle()` returns at once when the flag is set, but it is also what pays the wallet and sends the mail. Split it: titles and news once by the host; prize, mail and own
  feed per person with a mark in the own save. Then start the ceremony for all.
- **Own goal:** in my save. In the world a hash **with a random salt that stays with me** until the night; there are only four goals, a plain hash is guessed in four tries.
- **Contracts:** offers on my hub; the room carries `stay` or `go` + club + terms; after `r:over` the host carries it out.
- **New season by anybody:** `t:next-season` → host, when all who are here are through the night or 3 min passed. **Assumption:** the host's hub can start it without its window (the menu's `career().nextSeason()` does it today).
- Who was away: `night: { [pid]: false }` → a shorter night of their own.

### 6.12 Career · `chapter.js`, `wall.js`, `farewell.js`

- Chapters are worked out from facts, never stored. The wall is a view of `told` (w ≥ 60), records, titles, engraved lines.
- Farewell: the pitch match of PR #24 (`pitch()`) with other line-ups. `career-guard` keeps the AI from retiring a person: do it on purpose, then a new player of 16 as when joining.
- Own club: `editor/clubs.js` `createClub` + `move` for each founder; each hub reserves its share first, all paid only when all are reserved.

### 6.13 Who are you? (joining)

`ensureFriendPlayer` takes the host's age and nation. New message `w:who { name, nation, age, number, style, face }` before the player is made. The host bounds it: age 16–21, a nation the game knows, name cleaned as today, rating by README 10. `number` and `style` are ours, in the world by pid; the
style is used when a bot plays for them.

**Road to Pro with several people** is not possible today (one user's free-agent team, one user's Discord). Do not offer it. Own plan.

### 6.14 The host is only the host

| Host only today | Way out | When |
| --- | --- | --- |
| starting the season, difficulty | asked by anybody, done by the host's hub | M5 |
| 1v1 / 2v2 duels of the game | a member's entry travels in `duels.sides` with `by: pid`; their hub plays it, `put` takes it | later, own plan |
| the world stands still without them | **handing over:** every member's save holds the world. The new host opens theirs as the world (`role: null`), the others' `link` changes to the pairing they have with that person (introduce all first), the old host gets a member's life. Only with a yes of both, a backup on both sides
  first (`save-backups`), never by itself | M6 |

## 7. Milestones

S: one sitting. M: a few. L: many, split it into pull requests of its own.

| | What players get | Parts | Size | Done when |
| --- | --- | --- | --- | --- |
| **M0 Ground** | **the stake line**, alone too. The game no longer speaks for friends. The vote makes sense. Your own age, nation, number. | §2, §3 with the sure line, §4, §5, 6.0, 6.1, 6.4 vote, 6.13; the lost move and `moveTogether` (6.9) and the lost prizes (6.11) | L | no-puppets green; a room with 30 % lost packets still counts every answer; stake lines right in 200 simulated events |
| **M1 Match day** | press live, promise, tunnel, pause, moments, front page | 6.2–6.6 | L | a Bo5 with two people within the budget; the same answer appears on both screens within 300 ms over the direct link (over the relays it takes longer, and that is fine) |
| **M2 Glory** | the trophy, a lost final, the rival, Platzhirsch over the car, bets, table, watching | 6.7, `rival.js` | L | a title won by three hubs together; the title over the car changes hands after a real 1v1 and shows on both PCs in the next match |
| **M3 Stories** | director, offer, helping out, reunion, quote, leak, record; captain, meeting, coach; the first evening | 6.8, 6.9, README 10 | L | 500 seasons simulated: 4–8 big and 9–15 small (README says about 6 and 12, this is the tolerance), every story ends; the offer played through all ends, one with the host in a match on the day of the move |
| **M4 Between** | free evening, how are you, nudge, welcome back, house rules | 6.10, README 9 | M | never more than one screen between two matches in a simulated season |
| **M5 The season** | first day, half time, season night, the wall, anybody starts the season | 6.11, wall | L | a season's end with three hubs, one away and back a day later |
| **M6 The career** | chapters, last season, farewell, a new player in the same world, handing over, own club | 6.12, 6.14 | L | a handover and back with nothing lost, compared field by field |

**If there is only time for three things:** the stake line, the live interview, the trophy. **If one more:** the title over the car.

## 8. Tests

- **Pure:** every new file, like `test/together-club.test.js`. Randomness is given in.
- **Hubs in one process:** `two()` in `test/together-core.test.js` is the harness; extend it to three members and a line that drops, doubles and reorders. Every room kind with: all answer, nobody answers, one goes offline, the host goes offline, an answer twice, an answer after the end, the host in a match.
- **Sealed:** nothing sent to a member, pushed to a window or logged while a room is open holds another's answer. A signed contract is in no world before the reveal.
- **Budget:** `test/budget.test.js` plays a match day, the days between and a season with everybody pressing on at once and adds up the forced seconds and screens (README 11).
- **Own team:** `test/fair.test.js`: for every promise and bet, a series in which the person passes instead of shooting and the team wins must never cost them anything.
- **Again:** the same world twice, an older save opened by the host (new epoch), three weeks away: no effect twice, no flood.
- **Words:** every key in CONTENT.md has German and English, the same number of variants, all placeholders filled, no "ß", pools at least as big as listed, nothing twice within six evenings in a simulated career (except stake lines, the captain's line, buttons, result labels).
- **Size:** a season with 5 people adds less than 150 KB to a save and less than 6 KB to a day.
- **Live checks** (asked first, short): is anybody interviewed after a co-op match today; the feed in a co-op match; a 1v1 between two hubs, and a Bo3; a pause inside the 45 s before the lobby is left (`LOBBY_MS`).

`test/together-parcel.test.js` in PR #24: Node 22.24 on Linux reports three of its tests as *cancelled* ("Promise resolution is still pending but the event loop has already resolved"). Its timers are `unref`'d and nothing else keeps the process alive. Keep it alive in the test before you add more like it.

## 9. What can go wrong

| Risk | What we do |
| --- | --- |
| Too much between friends and the game | budget test, one screen between two matches, "How much goes on", front page capped |
| People play for a card and not for the team | README rule 1, `fair.test.js` |
| A secret comes out too early | intents instead of contracts, the four leaks of section 3 closed, the sealed test |
| Effects twice, or a flood after a break | marks with epoch and id, `catchUp`, silent marking when joining |
| Two hubs decide the same thing | one writer per fact, places from the host |
| A member with an older version | `caps`: `"together2"`. Not asked in rooms, their own delta lists, everybody else goes on |
| A bad packet from another hub | `clean` per message type as in `coop/party.js`; texts never travel except chat |
| Friends fall out | nothing about a person's place, yes from both, fixed lists, off at any time |
| The same friend wins everything | README 7.2: the challenger picks, five defences, the step beside the number |
| It is only good with three | table in README 13; every milestone is played alone, with two and with three |

## 10. Only the game itself can answer

- When `playMatch` resolves for a series.
- What `socialAfterMatch` writes for club mates who are people.
- Whether a transfer can be dated, and whether a club can field a player for one event.
- How much a save says about an event's rules (who goes through) for the stake line.

## 11. Questions for the owner, with what happens without an answer

1. Leaving friends by an offer: on by default? → **on**, with the protections of README 6.2.
2. Is **Platzhirsch** the right word for you and your friends? → **yes**, one key to change.
3. The titles of a lost bet also in ranked, where only you and your friends see them? → **yes**.
4. Also for the hub in its own window later? → **no**, as PR #24.
