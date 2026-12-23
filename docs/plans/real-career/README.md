# A real career, lived together: the game design

Status: **plan only, nothing built.** Written 2026-12-23 for the session that builds it.
Builds on [PR #24](https://github.com/imikwy/RLC_BoostHub/pull/24) (branch `claude/shared-career`, plugin
`core/plugins/together/`), not on `main`: read `docs/plans/career-together.md` there first.

| File | What is in it |
| --- | --- |
| **README.md** (this one) | what players feel, see and do, and every rule with its numbers |
| [BUILD.md](BUILD.md) | how it is built: data, messages, files, milestones, tests, what can go wrong |
| [CONTENT.md](CONTENT.md) | the words: storylines, press questions, headlines, German and English |
| [mockups/](mockups) | seven key screens in the look of the menu inside Rocket League |

---

## Kurz auf Deutsch

PR #24 gibt jedem Freund eine **eigene Karriere in derselben Welt**. Das Fundament steht. Was noch fehlt: Diese
Karrieren **berühren sich nicht**. Dein Interview, dein Streit mit dem Coach, dein Angebot von einem anderen Verein,
dein schlechter Tag: Davon merkt dein Freund nichts. Ihr spielt im selben Verein, aber jeder für sich.

Dieser Plan macht daraus eine Karriere, die man **zusammen erlebt**:

1. **Der Spieltag wird ein Ereignis.** Ihr wisst, worum es heute geht. Wer will, sagt etwas an. Danach steht einer live vor
   der Kamera und wird nach dem anderen gefragt, und alle schauen zu. Am Ende gibt es eine Titelseite.
2. **Ein Titel fühlt sich wie ein Titel an.** Drei Autos, ein Pokal, alle heben ihn zusammen hoch.
3. **Was du tust, kommt beim anderen an.** Zitate, Gerüchte, Transfers, Rekorde, schlechte Phasen.
4. **Echte Entscheidungen, geheim getroffen und zusammen aufgedeckt.** Kapitän, Vertrag, bleiben oder gehen.
5. **Freunde bleiben Konkurrenten.** Interne Tabelle, Wetten, und der Titel PLATZHIRSCH über dem Auto, bis ihn dir einer
   abnimmt.
6. **Ein Gegner, den ihr nicht leiden könnt.** Ein Team kommt immer wieder, und es vergisst nichts.
7. **Eine Saison hat einen Anfang und ein Ende,** und ein Karriereende gibt es auch: mit Abschiedsspiel.

Alles funktioniert auch allein, nichts davon macht dich im Match stärker, und niemand wird je gegen seinen Willen von
seinen Freunden getrennt.

---

## 1. What is wrong today

PR #24 solved the hard part: a friend is no longer a guest, everybody has a save, a contract, a manager and money of
their own, in one calendar. I read that code and ran parts of it. This is what keeps it from *feeling* like one career:

| # | What a player notices | Why (checked in `claude/shared-career`) |
| --- | --- | --- |
| 1 | **A friend who joins a match is never interviewed.** Perhaps nobody is. | The interview starts on `game:match-finished` for a match this hub started (`commentator/main.js`, `onFinished`). Whoever *joins* that match gets the result with the world, not that event. And in a match together it comes when the match is *on*, not over (BUILD 5). |
| 2 | **My friend has no idea what I am going through.** | Mind, load, relations and the career's memory live in `state.rlcCore.world`. That is not in `WORLD` or `WORLD_PLUGINS` (`together/world.js`), so it never travels. Every hub makes up its own condition for the same friend. |
| 3 | **What I say in public disappears.** | `news` and `headlines` belong to the world. What a member's hub writes there is replaced with the next day (tested: gone after one `settle`). |
| 4 | **The game speaks for my real friend.** | Y picks a warm or cold "team-mate post" from everybody at the club who is not `isUser` (`y-social/main.js`). A friend at another club can "challenge" me or turn my 1v1 down by dice (`rivals/main.js`, `npcChallenges`, `npcDecides`). The chat already knows who is real, ranked in places, the others do not. |
| 5 | **With two people the vote for the player of the match means nothing.** | Nobody may vote for themselves. Two friends who vote for each other cancel out and the mark decides. When neither votes for the best one, one vote each is enough: marks 9.0 / 7.4 / 7.2, the 7.4 wins (tested). |
| 6 | **My player is a copy of the host.** | A newcomer gets the host's age and nation and the rating of their own career, or the host's (`coop/main.js`, `ensureFriendPlayer`). Only the name is theirs. |
| 7 | **Nobody tells us what tonight is about.** | A match has an opponent and an event. What a win or a defeat means is left to you to work out. |
| 8 | **The big moments happen alone.** | Trophy, awards gala, new season, contract, transfer: each on their own screen, some only on the host's. |

One sentence: **we live in the same world, but our lives do not touch.** Everything below is about making them touch.

## 2. What it should feel like

> After one evening each of you can tell a story in which **you** are the main character, and your friends are in it.

"We won 3:1" is a result. "I had promised to score, had seven shots and one goal, he saved us in the last second and then said
on camera that he is used to it" is a career.

### Ten rules

When a detail is missing, decide by these.

1. **The car decides.** Nothing here makes a person better or worse on the pitch, and **nothing rewards playing against your own team**.
   Rewards are fans, trust, money, titles and stories.
2. **Real people feel for themselves.** The game never says what one person thinks of another, never writes, posts, votes or
   answers in a person's name. It gives you something to say; you press the button.
3. **What you do arrives somewhere.** Every decision shows up in at least one other person's career, the same evening.
4. **Only you can separate you.** No dice, no AI, no vote of friends and no contract end takes a person off their team or their place in it.
5. **Sealed, then opened together.** What is secret is decided at the same time and shown to all at the same time.
6. **One thing at a time, and fast.** Section 11 has a budget in seconds.
7. **The game remembers.** A line that refers back beats two new lines.
8. **You are talking to each other already.** Friends are on voice chat. A screen gives them something to talk *about*. It never makes them press
   what they just said.
9. **Nobody waits with empty hands, and nobody is punished for a life outside** (section 9).
10. **Alone it works too.** Not as a smaller copy with AI votes, but in its own way (section 13).

And the project's own rules: plain names, no invented systems, only things real Rocket League has, German with "ss".

### The clock: count in matches and evenings, never in days

The calendar is fast: about **45 series of your own in a season, 8 to 12 evenings, some 30 game days in one evening**. (An estimate: 30 minutes a series,
four or five an evening. Measure it in M0.) A thing that "takes seven days" is over in 40 minutes. So everything a person should *feel*
is counted in **your club's series** or in **real evenings**. A new evening begins when the career opens again after five real hours.

| | You play for | Lasts | Section |
| --- | --- | --- | --- |
| **Match day** | what is at stake, and what you said an hour ago | 35 min | 3 |
| **Between matches** | an evening off, a friend's match, a story | 1–5 min | 4 |
| **The season** | the club's goal, your own goal, captain, one team you want to beat | 8–12 evenings | 5–7 |
| **The career** | who you were when it is over | months | 8 |

---

## 3. Match day

The heart. The same length as today plus about two minutes, and it is about people.

```
ready ─ what is at stake ─ (promise) ─ tunnel ─ MATCH ─ pause ─ MATCH … ─ podium ─ locker room ─ press, live ─ (front page) ─ on
              3 s             15 s       8 s             ≤ 40 s                      30 s           25 s          6 s
```

### 3.1 What is at stake  ·  *Worum es geht*

**One line, from the real standings, before every match**, on the ready screen and in the tunnel, the same for all:

> Sieg: sicher in den Playoffs. Niederlage: Harbor zieht vorbei.

It is worked out by looking at the event: what happens to the club after a win, after a defeat (through, out, seed, points, last chance), and, when nothing depends on it, what
is at stake among people (the rival, a record, a streak, a bet). When there is truly nothing: no line. This is the cheapest and
most important thing in the whole plan. A league match without it is five minutes of Rocket League.

### 3.2 The promise  ·  *Die Ansage*

![Promise](mockups/1-promise.jpg)

**Only when there is an occasion**, about every second series: the rival, the match after a defeat, a decider, a knockout, a reunion, a record near, a friend who
asks *"Sagst du was an?"*. Then everybody gets **two cards and silence**: a normal one, and a bold one made for today.

| Card | Counts |
| --- | --- |
| "Ich treffe." / "I'm scoring." | your goals |
| "Ich lege auf." / "I'm setting you up." | your assists |
| "Hinten mach ich dicht." / "I'm shutting the door." | goals **against the team**, at most |
| "Einmal zu null." / "One clean sheet." | the team, one game of the series |
| "Wir zwei machen das." / "The two of us." | goals + assists of you and one friend, who says yes or no |
| "Wenn wir hinten liegen, drehen wir das." / "If we fall behind, we turn it." | the team: behind in the series at some point, won = kept, lost = broken; off when you are never behind |
| "Ich weiss, wo {opp} Lücken hat." / "I know where {opp} leave gaps." | your goals + assists; only after watching them (4.1), stands in for the bold card |

No card counts saves: whoever wants saves needs shots against.

**A promise must never make you play worse.** Two rules do that:

- The target belongs to the **number of games really played**: the whole number whose chance is nearest to **50 %** (normal) or **30 %** (bold), from your own
  season average. A quick 3:0 asks for less than a long 3:2, and the pause card shows today's number.
- **A won series never breaks a promise.** Kept and won is the full reward, kept and lost half, not kept and won: nothing happens. Only not kept *and* lost
  is broken. The pass to the free friend is always right.

Simulated, 60,000 series per case (the averages are assumed, not measured in real careers):

| Average per game | Best of | normal: target by games played | kept | broken | bold: kept | broken |
| --- | --- | --- | --- | --- | --- | --- |
| 0.4 | 5 | 2 · 2 · 2 (after 3 · 4 · 5 games) | 49 % | 26 % | 29 % | 35 % |
| 0.75 | 5 | 3 · 3 · 4 | 51 % | 25 % | 35 % | 32 % |
| 1.4 | 5 | 5 · 6 · 7 | 50 % | 25 % | 30 % | 35 % |
| 0.75 | 3 | 2 · 3 (after 2 · 3 games) | 42 % | 29 % | 30 % | 35 % |

| | Kept, won | Kept, lost | Broken | Silence |
| --- | --- | --- | --- | --- |
| normal | fans +2 | fans +1 | fans −1 | nothing |
| bold | fans +6 | fans +3 | fans −1, and it is remembered | nothing |

Bold pays on purpose. What it costs is not a number: everybody heard you.

### 3.3 The tunnel  ·  *Der Einlauf*

The existing versus screen (`ingame/ui/versus.js`) while Rocket League loads, the same on every PC, with the stake line on top and **one line of story under
a name**, the best one that is true today, for at most two people:

> *ale* · gegen den alten Verein  ·  *ikwy* · sagt: heute treffe ich  ·  *Vexo (Harbor)* · hat euch zuletzt 3:0 geschlagen

Order: reunion, rival, open bold promise, bet, record within reach, streak, a round number of matches together. Before a promise match or a big one the **captain picks one of three lines** that
stands under the club's crest ("Heute holen wir das." · "Ruhig bleiben." · "Für letztes Mal.").

### 3.4 The pause between two games  ·  *Pause*

One shared card while the next game is prepared: the series, promises that are open, faces of the friends who are watching. It goes on when all are ready, at the latest after 40 s. **One
time-out per club and series**, called by the captain, adds 60 s.

### 3.5 The locker room  ·  *Kabine* (exists, gets shorter and better)

- Rows and marks as today. Promises get ✓ or ✗ and the number, "4 von 3". A sentence only when there is something to say.
- **Three or more people:** the vote for the player of the match stays. A vote counts only for somebody whose mark is within 1.5 of the best one.
- **Two people:** no vote. **The moment of the match**: up to four moments, each picks one, sealed, 10 s. The same pick: *"Da wart ihr euch einig"*, it goes on
  the wall of the clubhouse. Different picks: you have something to argue about.
- **Alone:** the game picks the moment.
- The word to a mate stays for AI mates and for friends at other clubs.

Moments come from the match feed (goals, saves, clock, overtime). Weight: overtime winner 10, equaliser under 30 s 9, save in the last 10 s when level or one goal ahead 9, save under 60 s with one goal between you 8, the goal that
turns the match 7, third goal of one person 7, opener in a decider 5, any goal 3. Without a feed: the best line of the scoreboard.

### 3.6 The press, live  ·  *Vor der Kamera*

![Press](mockups/2-press.jpg)

The best idea of the plan costs almost nothing: **everybody watches**. One person per club stands in front of the camera. All of you see the question and the three
answers. The others do not see where the cursor is. The answer lands on every screen at the same moment, large. Waiting for a friend becomes the show.

- **When:** big match (final, LAN, playoffs, the rival): always. Else 40 %, as today.
- **Who:** the player of the match when it is a person, else the best mark; but **everybody once an evening before anybody twice**. After a lost final or three defeats
  the captain.
- **What:** one question, two after a big match. **At least one is about somebody**: a friend, the promise, a rumour, the rival. Answers humble, confident, cocky, effects as
  today (`engine.TONE`). 20 s, then "Kein Kommentar", which is an answer too.
- Friends at other clubs get the quote as a card and can answer.
- A cocky line about a friend comes back: as the question *that friend* gets next.

### 3.7 The front page  ·  *Die Titelseite*

![Front page](mockups/3-frontpage.jpg)

Six seconds, the same page for everybody of the club: headline, the score, a face, three facts, a quote with its question, one small story about **another** friend. It is
kept in "Unser Weg" / "Our story".

Picked by weight from what is true: title 100 · farewell, somebody moves, the first signing 90 · reunion 85 · comeback 80 · moment ≥ 9, last season announced 75 · streak ≥ 5, derby 70 · bold promise kept, somebody stays 65 · mark ≥ 9, rival
beaten, a new Platzhirsch 60 · lost to the rival 50 · lost streak 45 · bold promise broken 45 (only after a defeat, never the same person twice in ten pages). Below 60 only the first match of an evening gets one. **At most two an evening.** A page after every match is a
receipt.

### 3.8 The trophy  ·  *Der Pokal*

![Trophy](mockups/7-trophy.jpg)

What everybody plays for needs the best minute of the game. When your club wins an event:

1. The arena goes quiet. The trophy of the event stands where your car stands. **Everybody holds one button. When all hold it, it goes up**, on all screens at once: light, sound,
   vibration. After 10 s it goes up with those who hold; whoever comes later is added to the picture and still picks a line.
2. **The way here** in three pictures from this event and season: the match you nearly lost, the one who saved it, the promise.
3. **Everybody picks one line that is engraved** beside their name. It stands on the wall for good.
4. The captain passes the trophy on: who holds it is in the picture on the front page.

About 75 seconds, once per title. A **lost final** has its own moment: the score, nobody says anything, one button: *Nächstes Jahr* or *Noch nicht reden*. The game remembers which, and
brings it back before the next final.

---

## 4. Between matches

### 4.1 The free evening  ·  *Der freie Abend*

![Free evening](mockups/4-evening.jpg)

Not a planner. **One evening, three things to do**, picked from what is true right now, for all of you at once, 20 seconds, sealed, then opened. At most **twice per real
evening** and only when there are five or more days until the match. Who does nothing rests.

| When | An offer could be | What comes of it |
| --- | --- | --- |
| the rival is next | watch Harbor's last match | one true fact about them, and a promise card made for it |
| an AI mate is unhappy | take Kestrel out for food | what Kestrel thinks of you, and one sentence you did not know |
| you have four matches behind you | stay at home | body and head, and the fan who meets you at the bakery |
| the sponsor asks | a day of filming | money and followers; the picture turns up on Y |
| the academy plays | watch the kids | the talent (6.1) |
| nothing is planned | drive together | free play in one arena, for real |

You do not have to agree. Finding out that you both stayed at home after a 0:3, or that somebody went out with the one you do not get on with, is the point. The result is **a scene of one or two
sentences**, with small effects behind it (at most 30 XP, load ±10, a relation ±4). Ranked and training you play for real are counted by themselves, they are never a card.

### 4.2 How are you?  ·  *Wie geht's dir?*

Every person's **body** (fit, tired, at the limit) shows in the clubhouse, from their own hub. The **head** is private: only you see it. When it is low your own screen
offers, at most once in three evenings: *"Sag es dem Team."* If you do, your friends get three real things: *take the next interview for you*, *stay at home with you*, *leave you alone*. The game
never tells your friends by itself.

### 4.3 The friend's match  ·  *Mitfiebern*

When a friend at another club plays and you do not, you see it live: score, clock, scorer, and three buttons. Your face lands on their pause card. Before it starts you can **tip** the result;
right tips count in the internal table.

---

## 5. Your voice in the club

### 5.1 The captain  ·  *Kapitän*

Voted at the start of a season and at half time, sealed, not for yourself. A tie: the coach names one of the tied and says why. Two people: the coach names one.

It is an honour, not a job: the captain picks the line in the tunnel (3.3), calls the time-out, lifts and passes the trophy, breaks ties of three or more, speaks after a lost final, and wears **(C)** beside
the name in the hub and on our scoreboard. Not here: the person here with the most matches for the club stands in.

### 5.2 The team meeting  ·  *Besprechung*

![Meeting](mockups/5-meeting.jpg)

One question, three answers, 20 s, **sealed**. Then all faces move to their answer at the same moment. At most one an evening, only with a reason:

| Reason | Question | What it does (through what exists) |
| --- | --- | --- |
| 3 series lost in a row | What do we change? | a session for all · a free day · talk to the coach (coach +3, the next public line answers it) |
| the coach is in trouble | Do we stand behind the coach? | the club's view of the coach ±, news |
| a place in the squad is free | Whom do we want? | three real candidates; the org answers later, as today |
| a friend has an offer and told you | What do we do? | section 6.2 |
| before the season | What do we play for? | the club goal (7.1) |

**A meeting is never about the place of a person.** "{AI mate} soll auf die Bank" can be an answer when an AI holds a starting place and another AI would take it. What the majority wanted is news; **who voted
what stays in the room**. Two people have no majority: you must land on the same answer. Different answers: ten seconds to talk, once more, then the coach decides and says so.

### 5.3 The coach

After every second series one line for **the team**, in the locker room. A person is only criticised **in private**, in their own chat; in front of others a person is only praised. Telling the others is up to you.

---

## 6. Storylines

A small chain of true things with one or two decisions in it. It never starts from nothing: a fact in the career sets it off. The words are in [CONTENT.md](CONTENT.md).

**The pace, in your club's series:** at most one big and one small at a time. A big one again after 6 series, a small one after 2. Simulated over 45 series: about **6 big and 12 small** a
season, so a small one every evening and a big one every second. Never two decisions in a row for the same person without a match between them.

### 6.1 The list

| | Name | Set off by | Who is in it |
| --- | --- | --- | --- |
| **All season** | **The rival (6.3)** | the team you meet most and lose to most narrowly | everybody |
| **Big** | The offer (6.2) | your form and rating, an open window | one person, then all |
| | The reunion | the first match against a former club or friend | both sides |
| | The slump | 3 marks in a row 0.8 under your average | one person, the club can help |
| | The new one | the club signs a strong AI player | the AI mate whose place it is, and you, who know both |
| | The big match | the first final, LAN or Worlds of the club | everybody |
| | Last season | your own decision (8.3), or an old AI mate's | everybody |
| **Small** | The quote | a cocky answer about a mate or the rival | two people |
| | The bet | a derby, or two of you close in something | two people |
| | The leak | something secret kept for two series | the club; nobody knows who |
| | The talent | an academy player looks up to one of you | one person, for a whole season |
| | The superstition | 3 wins in a row with the same thing | one person |
| | The record | you are close to a club or season record | one person, everybody sees the countdown |
| | The fan | the same fan writes for the third time | one person |
| | Helping out | a better club needs a stand-in for one cup | one person, for one event (6.2) |

### 6.2 The offer  ·  *Das Angebot* (written out, the model for the others)

![Offer](mockups/6-offer.jpg)

The strongest story a career with friends has, because the question is real: **do I leave my friends?** Most groups will say no most times. So the story has to be good *because* you stay, and there has to
be a small version you can say yes to.

1. **Only you.** Your agent: a club, a starting place, two seasons. **Decided after four series or at the first match of the next evening, whichever is later**, so everybody sleeps on it once. Two buttons: *Dem Team sagen* / *Für mich behalten*. Or no at once:
   then only you will ever know.
2. **Kept quiet:** from the second series on 12 % each that it leaks (about one in three comes out). *"Bei Nova soll jemand aus der Startaufstellung Gespräche führen."* **No name.** Everybody knows it is one
   of you, and the next interview is live.
3. **Told:** a meeting of the **others**; the person with the offer does not vote. It decides what the *club* does, never what you do. One friend alone decides alone.
   - *Wir kämpfen um dich:* the club matches the money, never more, and **cannot sign anybody else in this window**. Your friends pay for it.
   - *Deine Entscheidung:* nothing, honestly.
   - Apart from the vote, each friend has a button of their own, held for two seconds: *Ich komme mit* (only while the other club has room). All who pressed it, or nobody: 60 %, minus 10 for each after the first.
4. **The last evening, only you.** One screen, two crests, **hold for two seconds**. Then on every PC at once: *"{Name} bleibt"* or *"{Name} wechselt zu {Verein}"*.
5. **Stays:** the promise of the club is kept or broken in public later ("Wir bauen ein Team um euch": one wish for the next signing). Months later somebody asks if you ever looked back.
6. **Goes:** you play until the window's end. A farewell in the locker room: one word from everybody, they stay for good. The first match against each other is a *reunion*. A **way back** for the
   next two windows.

**The offer is better *or* pays more, never both:** stronger by 3 to 6 at your wage, or your strength at 1.3 to 1.5 times the wage.

**Helping out** (*Aushelfen*): one cup, one event, at a stronger club, then back by itself. Your friends watch your matches live (4.3) or play a cup of their own. You come home with a story, a prize and
something to say about how the others do it. This is the version people will really take.

Protections: one offer per person and window; never two people at once; never in the last three series before playoffs, a LAN or a final; house rule *"Wir bleiben zusammen"* (9.3) leaves only *all together* and
helping out; a contract that runs out can always be renewed: *sicher* and *mutig* at the safe wage, *kurz* at 0.85 of it (10).

### 6.3 The rival  ·  *Der Rivale*

A real career has one team you cannot stand. After the first five or six series the game picks it: the AI club you met most, weighted by close defeats and knockouts. **One name** speaks for them, the player who hurt you
most. From then on:

- they remember: *"Vexo hat gegen euch fünfmal in der Verlängerung getroffen"*; the record between you stands in the tunnel;
- they talk before and after, on Y and in the press, about what really happened, also about one of you by name;
- the draw is never touched. But when you meet, it is the match of the evening: press always, promise always, commentary knows;
- they live on: they win things, sign players, slump. Their star can leave, end, or **come to your club**. Then you decide in a meeting whether you want that;
- it ends when a season passes without a match that mattered, or when you beat them in a final. Then the game says it once, and looks for the next one.

It uses the rivalry that `rivals` keeps for one person, for the whole club.

### 6.4 A story has a memory

Every storyline ends in one sentence in "Our story" and one *hook*: a question, a tunnel line or a headline that may use it later. Once or twice, not within 8 series, best on another evening. That is where "he still asks
me about the transfer" comes from.

---

## 7. The season

### 7.1 The first day  ·  *Saisonauftakt* (4 minutes, everybody together)

1. **The squad photo:** who is new, who left.
2. **Captain** (5.1).
3. **The club goal:** the board names what it expects; a meeting may set it higher.
4. **Your own goal, sealed:** one of four that do not hurt the team: *Platzhirsch am Saisonende · MVP in einem Finale · sechs Siege am Stück · fünf Ansagen gehalten und gewonnen*. Nobody sees
   it until the last night.

In a career's first season this day opens the **second** evening; the first one belongs to section 10.

### 7.2 Among friends  ·  *Unter uns*

**The internal table**, all season, for everybody in the career, also at different clubs. Per game, from five matches on. The best of you will lead most columns, so each line shows two things: the number, and **the step against your own last
season or month** ("+0,3"). Signs beside the name go to the leader *and* to the biggest step.

**PLATZHIRSCH / TOP DOG.** One title for the whole group, worn over the car in Rocket League in every match. Whoever holds it can be challenged.

- One title match a real evening, **one game**, the others watch it live with tips. Bo3 only for the fifth defence. A drill: one try each.
- First defence 1v1. From the second one on **the challenger picks the kind**, so the best 1v1 player does not keep it for ever: 1v1 · 1v1 with a goal head start · the best run in a drill
  (later also: most goals in free play in three minutes).
- Five defences: the holder keeps a star beside the name for good, and the title is open again.
- Nobody loses it by not being here. After an evening without the holder the others play for the *Vertretung* (stand-in); when the holder is back, the first title match is between those two.
- Alone: AI mates and the rival's star.

Titles over the car already travel in co-op (`match:titles`). It is seen by everybody at every kickoff, and it is the cheapest great feature here.

**The bet.** Two people, one question, one stake from a fixed list, both must say yes. **Team-mates never bet on goals or anything that touches a pass.** They bet on: the next title match, who tips better this month, whose bold
promise holds first in a won series, who says "Kein Kommentar" first. Opponents in a derby may bet on the result.

| Stake | For |
| --- | --- |
| the loser wears a title the winner picks: HOLT DAS WASSER, SAMMELT DIE BÄLLE, FÄHRT DEN BUS, NUMMER 2 | 5 matches |
| the loser posts what the winner chose from three texts on Y | once |
| the winner chooses the loser's goal explosion | 5 matches |
| in-game money, at most a week's wage | once |

Never real money. A person can end a title early in the settings.

### 7.3 Half time  ·  *Halbzeit*

After the first split, two minutes: the table, the club goal, captain, and the **difficulty check**, when the share of won series is over 70 % or under 35 % (at least 12 series):

> Ihr habt 81 % eurer Serien gewonnen. Soll die Liga nachziehen?  `Lassen` · `Eine Stufe` · `Zwei Stufen`

One step of the existing opponent strength, decided like a meeting. **Never hidden:** a bot that secretly gets worse makes every win worth less.

### 7.4 The season night  ·  *Saisonabend* (about 12 minutes, everybody together)

One shared show. The next part starts when all are there (20 s at most):

1. **The year in five pictures:** the five heaviest moments and pages.
2. **The goals are opened:** the club's, then everybody's sealed one.
3. **Your awards:** *Moment des Jahres, Pechvogel des Jahres* (most shots without a goal in one match), *Ansage des Jahres*. One sealed vote each, nominated from true events.
4. **The gala** that exists (`awards`), at the same time for everybody.
5. **Contracts.** Whose contract ends sees two or three offers, private, 60 s. Then **bleiben oder gehen**, sealed, everybody at the same moment. The scene: the squad photo from the first day, and who leaves walks out of
   it.
6. **Your year on one card** to keep.

Who is not here gets it as their own evening when they come back; they stay at the club until they decide. Any person can start the new season once all here are done, not only the host.

---

## 8. The career

### 8.1 Five chapters

Not a level system: a name for where you are, from facts, with one thing that opens. Shown as a chapter of "Our story", never as a bar.

| Chapter | When (any two) | What opens |
| --- | --- | --- |
| **Talent** | the start | |
| **Stammplatz / Starter** | 25 matches · starter for a split · 10,000 followers | captain · offers |
| **Star** | a regional title · in the region's top 10 · an award | your wish for a signing counts more · a talent looks up to you |
| **Legende / Legend** | Major or Worlds · 120 matches for one club · 3 awards | a wall of your own · a club of your own |
| **Abschied / Farewell** | your own decision, from season 4 | the last season (8.3) |

### 8.2 The clubhouse remembers  ·  *Vereinsheim*

One more part in the clubhouse of PR #24, **Die Wand / The wall**: trophies with the lines you engraved, club records with their holder, the squad photos, moments you agreed on, numbers that are no longer given out. Everything on
it happened. It is the same for everybody, and when you come back to a former club your things are still there.

### 8.3 The last season  ·  *Die letzte Saison*

You announce it yourself, on the first day of a season. Then everybody knows it: the rival says something decent for once, the casters count the matches, the fan writes. At the end a **farewell match**: your friends and former mates against each
other, Bo3, for nothing. Your number goes on the wall. Then a choice:

- **a new player in the same world**, 16 years old, at any club, with your old one as a name others mention;
- **the end**, with the career on one page.

### 8.4 A club of your own  ·  *Unser Verein* (late, optional)

When two or more of you are Star or higher, your agent mentions it. You found one together: name, colours, crest (the editor's `createClub`). The price is 40 % of what the founders have earned in this career, with a floor
from the economy, and everybody pays a share. It starts as the weakest club of the region. The owners decide goal, signings and sponsors in meetings. The second career inside the first, for groups that have won everything.

---

## 9. When not everybody is there, or not at the same club

### 9.1 Nobody waits with empty hands

| You wait for | You do |
| --- | --- |
| a friend's interview | watch it live (3.6) |
| a friend's match at another club, or a title match | *Mitfiebern* (4.3) |
| a friend in training or ranked | free play in the arena you stand in |
| the lobby to load | the tunnel (3.3) |
| the last one to end the day | what they are doing, by name, and *Anstupsen* (one nudge a minute, a small sound) |
| a decision of somebody alone | nothing: it never stops your day |

Goal: never more than **20 seconds** on a screen that has nothing to do or to watch.

### 9.2 Somebody is missing

- Their player plays as the game's, as today. Marks and goals count; promises, bets and the title pause.
- **Important matches can wait:** finals, LAN and playoffs ask *"Ohne {Name} spielen?"* when somebody of the club is missing who was here on one of the last three evenings. The day stands still until everybody here
  says yes, or they come.
- Decisions wait for them: an offer only counts the series they are here for. Away for more than ten series it is gone, never a yes.
- **Welcome back** is a story, not a number: up to four pictures, *what the others did to your life* first: "ale hat dich im Interview verteidigt", "du trägst jetzt die Binde".

### 9.3 House rules  ·  *Hausregeln*

One screen with good defaults, after the first match, changeable by everybody together:

| Rule | Default | Else |
| --- | --- | --- |
| Offers | everybody decides for themselves | we stay together |
| Important matches | wait for everybody | go on |
| How much goes on | normal | quiet: match day and season only · lively |
| Difficulty | the one of the career | |
| Titles from bets | on | off |

### 9.4 Different clubs

- **Derby:** two of you at clubs that meet. A bet is offered, tips open, the press asks each about the other.
- Table, Platzhirsch, season night and Mitfiebern are for everybody in the career.
- With many people (the plugin allows 100): shared shows are per **circle**: the people of your club plus those you played with in the last three evenings, at most 8.

### 9.5 The host is only the host

The world runs on one PC, that is technology. No decision is the host's because they are the host. What is host-only today (new season, the game's own duels, difficulty) and how it goes away is in BUILD.md. The last step hands the
career to somebody else for good, so it does not end because one person stops playing.

---

## 10. The first evening

The first 40 minutes decide if there is a second evening.

1. **Who are you?** (2 min) Each on their own PC, at the same time: name, nation, age (16–21), number, playstyle, picture. You see the others appear. The rating is the same for all newcomers in a new career; in a running one it is
   your club's average minus 3.
2. **How do you start?** Together at one of the four weakest clubs of the region, or everybody at a club of their own as opponents. Joining a running career: the newcomer picks as today.
3. **The trial** (10 min): one real game, you against the club's second team. No menus before it.
4. **The contract table** (2 min), private: *sicher* (two seasons, normal wage), *mutig* (two seasons, less wage, money per win and title), *kurz* (one season, 1.2 times the wage, then the club may offer less). Sealed, then all
   shown: who signed what.
5. **The first front page**, with your faces. This is the picture they will send in their group chat.
6. **The first match**, with a stake line.

House rules come after it. Everything else introduces itself when it happens the first time, in one sentence, never as a tutorial.

---

## 11. The budget

Good systems die from too many of them. These numbers are part of the design; a test checks them (BUILD.md).

| Between | Required | Can take |
| --- | --- | --- |
| "ready" and kickoff | 20 s | 30 s with a promise |
| two games of a series | 0 s | 40 s, time-out 100 s |
| the last whistle and the next thing you want | **45 s** when all press on (locker 15, press 20, page 5) | 90 s |
| two match days | 0 s | 60 s with a free evening or a meeting |
| a title | 75 s, once | |
| a season's end and the next first day | 12 min, once | |

- Between two matches **at most one** screen that needs you: a free evening *or* a meeting *or* a storyline.
- While days run by ("To the match"), only a decision on its last evening stops them.
- Every shared screen can be left with one button. Leaving never leaves the others hanging.
- **One rule for all texts:** nothing twice within **six real evenings**. When every line of a pool was used, there is no line. Silence is better than an echo. Not for
  stake lines, the captain's line, buttons and result labels: they may repeat, their facts change.

## 12. What stays out

Decided against, so nobody builds it by accident:

- **Friendship points between real people that do something to them.** The bond of PR #24 stays what it is: a memory, and a help for AI mates.
- **Skill boosts for people, hidden or shown.** Also no hidden help for the losing side.
- **Anything that pays for goals, saves or shots of one person against the team's interest.** (The first draft had it. It turned friends into ball chasers.)
- **A week planner** with slots and boni. (The first draft had it. It is homework by the third evening.)
- **Votes about a real friend's place**, and AI votes that overrule the only person in a career.
- **Traitor mechanics.** The leak never names a person, because nobody did it.
- **Daily rewards, streak pressure, loot, real money. More currencies or levels.**
- **Free text written by an AI in a person's name.**

## 13. How many of you

| | Alone | Two | Three | More at one club | Different clubs |
| --- | --- | --- | --- | --- | --- |
| Promise | an AI mate reacts | + "the two of us" | same | only who starts | everybody their own |
| After the match | the game picks the moment | pick the moment, agree or not | vote | vote | per club |
| Press | you, when you were key | live, in turn | live, in turn | live, in turn | one per club, the others get the quote |
| Meeting | AI mates **argue**, one line each; you decide | the same answer, or the coach decides | vote | vote | per club |
| Captain | the coach asks if you want it | the coach names one | vote | vote | per club |
| Platzhirsch | AI mates, the rival's star | 1v1 and more | challenge | challenge | the whole career |
| Trophy | you lift it, AI mates around you | both hold | all hold | all hold | who watches sees it |
| Season night | shorter | yes | yes | circle of 8 | together |

## 14. How we know that it works

Not by feature count. Play two evenings with friends, then ask each person **alone**:

1. "Tell me about your career." Do they tell a story or read numbers? Is a friend in it?
2. "What will happen next?" Is there something they are waiting for?
3. "Whom do you want to beat?" There is a name.
4. "What did you skip?" More than one names the same thing: cut or shorten it.
5. "Whose career is it?" The right answer is "ours", not the host's name.

And from the log (local, never sent): median seconds from the last whistle to the next step (≤ 60), shared screens left within 2 s (≤ 25 %), screens that needed somebody between two matches (≤ 1).
