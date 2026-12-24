# A career together

One world, many lives. Up to 100 people live in one career, each with a save, a contract, money and a path of their own,
in one calendar, at the same club or against each other. The same club life works for one person with the club's AI players.

Plugin: `core/plugins/together/` · pages: `core/plugins/ingame/ui/p-together.js` · only on with the menu inside Rocket League.

## Why it is built like this

Co-op used to be "the host's career, and a friend who joins its matches". The friend had no career there: no mail, no
manager, no contract, nothing to do between matches, and at another club nothing at all. So a member is not a guest any
more. Their hub holds a **whole career** whose user is their own player. Every page and every plugin works for them as it
is, because to the game it is a normal career.

- **The world is the host's save.** Everybody else's save holds the same world plus their own life.
- **A member's day is lived by their own hub:** the game's own day step runs for them (mail, manager, sponsors,
  objectives), then the host's world is laid over it (`world.js`, `live`).
- **What travels is what changed** (`delta.js`): about 160 KB once, then around 17 to 25 KB a day and person.
- **If the host is away** everybody keeps their save and can look at everything; the world goes on when the host is here.

## A day

1. Everybody does what they want: train, play ranked, answer their mail.
2. **Training:** somebody calls the squad. Everybody at the club is asked, the club's AI players come along. All work for
   one goal: the short exercise, their own drills and free play, or a match of the squad against itself on the pitch.
3. **Match:** everybody plays their own club's match in their own Rocket League. More than one person in a match: the
   career's host starts it when it is their club's, else the one with the lowest player id (`matches.js`, `leadOf`). Two
   friends who do not know each other yet are introduced by the host a few days before. The result goes into the world
   (`put`), and a bracket goes on the same day.
4. **Locker room:** marks, a vote for the player of the match, a word to a mate.
5. **End the day,** or "To the match": your days end by themselves until a match or a decision waits for you. The day passes
   when everybody here is done; a countdown runs once most are. A match that is on, or a result on its way, is waited for.

## What it does to people

Training and playing together lets a **bond** grow (0 to 100, five steps), time apart lets it fade. Players who know each
other get up to +2 rating side by side when the game plays them. What they went through is in "Our story".

## Getting in

One code for the whole career. Whoever enters it works out a secret of their own with the host (`coop/door.js`), so the
others with the same code cannot read along. A newcomer chooses the first club; later they move like any other player.

## Checked

- Two real hubs next to each other: joining by code, first club, training, ready check, own matches at two clubs, a match
  against each other, locker room, five weeks of calendar.
- Without the game's window: 8 people for 20 days, about 67 people for 10 days, five friends at one club taking turns, a
  whole season with a new one after it.
- Two Rocket Leagues on one PC (`BOOSTHUB_TWIN`, see `bakkesmod/src/twin.h`): a best of three with both people in it, the
  result, the locker room, two training matches on the pitch, and the host's game gone in the middle of a match.

## Not checked yet

- Two PCs over the real internet, and many people at once.

## Learned

- After a series the game runs up to 14 days ahead to offer the next one of the event (`nextUserSeries`). That is
  nobody's "I am done" (it ended the day for two people while a result was on its way).
- A message over the direct link has to fit one packet. Ask `fits` (coop/link.js) before; bigger things are parcels.

## Next

- The game's own duels (1v1, 2v2): members are in them, but their matches are simulated by the world. The cups of the
  tournaments plugin everybody plays themselves.
- The career's host can only be one hub. Handing it to somebody else for good.
