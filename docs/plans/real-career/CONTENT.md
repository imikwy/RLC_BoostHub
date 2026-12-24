# A real career, lived together: the words

The texts for [the design](README.md), German and English. A start, not the end: every pool has a **minimum size**, the builder fills it up in
the same voice. German with "ss".

## 1. The voice

- **Short.** A headline has at most 7 words, a question 14, an answer 12.
- **Dry, not loud.** The scene is funny because it is serious. No exclamation marks except for goals and the fan.
- **Facts first, and only facts the game has:** goals, assists, saves, shots, demos, the clock, overtime, marks, results, standings. Nothing about missed open nets, stolen boost or bad passes:
  nobody counts those. A line whose fact is not known is left out (as in `commentator/lines.js`).
- **Never he or she for a person, and no word that picks a gender.** Names, "du", or a sentence without a pronoun.
- **Teasing goes at what happened on the pitch**, never at a body, a voice, a country, a trait or a life outside the game.
- **The game never puts words into a real person's mouth.** Everything a person "says" is a button they pressed.
- German and English lists are parallel: the same index is the same line.

**One rule against repeats:** nothing twice within six real evenings. When all lines of a pool were used, there is no line. Not for stake lines, the captain's line, buttons and result
labels: they may repeat.

| Pool | At least | Why so many |
| --- | --- | --- |
| stake lines, per case | 3 | facts change by themselves |
| press questions about a mate | 40 | about 2 an evening |
| press questions, per other kind | 10 | |
| headlines, per kind | 6 | at most 2 pages an evening |
| tunnel lines, per kind | 8 | up to 2 a series |
| the coach to the team | 90 | every second series |
| the coach to one person | 60 | |
| AI mates on a promise, per character (6) | 10 | |
| lines of the rival's star | 60 | the voice you should know by heart |
| free evening, scenes per kind | 12 | |

---

## 2. What is at stake

| Case | Deutsch | English |
| --- | --- | --- |
| through | Sieg: sicher in den Playoffs. | Win: safely in the playoffs. |
| out | Niederlage: Das Turnier ist vorbei. | Lose: the tournament is over. |
| pass | Niederlage: {opp} zieht vorbei. | Lose: {opp} go past you. |
| seed | Sieg: Ihr geht {opp2} aus dem Weg. | Win: you avoid {opp2}. |
| points | Sieg: noch {n} Punkte bis zum Major. | Win: {n} points short of the Major. |
| last chance | Es ist die letzte Chance auf {event}. | This is the last chance at {event}. |
| title | Heute geht es um den Pokal. | The trophy is on the line today. |
| rival | {n}-mal gespielt, {m}-mal knapp verloren. Heute wieder {opp}. | Played {n} times, lost {m} by a hair. {opp} again. |
| record | Mit einem Sieg der beste Lauf der Vereinsgeschichte. | A win makes it the best run in the club's history. |

## 3. Promise

| Card | Deutsch | English |
| --- | --- | --- |
| goals | Ich treffe. | I'm scoring. |
| goals, bold | Heute treffe ich. Mehrmals. | I'm scoring today. More than once. |
| assists | Ich lege auf. | I'm setting you up. |
| assists, bold | Ihr müsst nur noch treffen. | You just have to tap it in. |
| goals against | Hinten mach ich dicht. | I'm shutting the door. |
| clean sheet | Einmal zu null. | One clean sheet. |
| two | Wir zwei machen das. | The two of us. |
| behind | Wenn wir hinten liegen, drehen wir das. | If we fall behind, we turn it. |
| after watching them | Ich weiss, wo {opp} Lücken hat. | I know where {opp} leave gaps. |
| nothing | Nichts sagen | Say nothing |

The number under it: *"2 in 3 Spielen · 3 in 5"* / *"2 in 3 games · 3 in 5"*.

**AI mates answer**, by character: humble *"Ich halte dir den Rücken frei." / "I've got your back."* · pro *"Gut. Dann verlasse ich mich drauf." / "Good. I'm counting on it."* · funny *"Soll ich das aufschreiben?" / "Should I
write that down?"* · hype *"JA. Genau so." / "YES. That's it."* · cocky *"Sag Bescheid, wenn du Hilfe brauchst." / "Let me know when you need help."* · salty *"Letztes Mal hast du das auch gesagt." / "You said that last time
too."* (only when it is true)

**Settled:** always just ✓ or ✗ and *"4 von 3" / "4 of 3"*. A sentence only for these: twice as much *"{name} hatte {n} versprochen. Es wurden {have}." / "{name} promised {n}. It was {have}."* · one short *"{have} von {n}. Knapp." / "{have} of {n}. Close."* · bold,
broken, zero *"{name} hatte da vorhin etwas gesagt." / "{name} did say something earlier."*

## 4. The tunnel: one line under a name

| Kind | Deutsch | English |
| --- | --- | --- |
| reunion | gegen die alten Farben · zum ersten Mal zurück bei {club} | against the old colours · first time back at {club} |
| rival's star | hat gegen euch {n}-mal in der Verlängerung getroffen | scored {n} overtime winners against you |
| promise | sagt: heute treffe ich · hat den Mund voll genommen | says: I'm scoring today · did some big talking |
| bet | hat eine Wette mit {mate} laufen | has a bet running with {mate} |
| record | noch {n} bis zum Vereinsrekord | {n} away from the club record |
| streak | {n} Matches ohne Niederlage | {n} matches unbeaten |
| together | das {n}. Match zusammen mit {mate} | match number {n} with {mate} |
| top dog | Platzhirsch, {n}-mal verteidigt | top dog, defended {n} times |
| last season | noch {n} Matches bis zum Schluss | {n} matches left |
| back | wieder da | back again |

**The captain's line** (picks one of three): Heute holen wir das. · Ruhig bleiben. · Für letztes Mal. · Die reden, wir spielen. · Zusammen oder gar nicht. / We take this today. · Stay calm. · For last time. · They talk, we play. · Together or not at all.

## 5. The press

Live for the whole club. Order of the three answers: humble, confident, cocky (as in `commentator`). Fourth button: *Kein Kommentar / No comment*. **[A]** can stand alone on the front page; all others are printed with their question.

### About a mate, start of 40

1. **{mate} hatte heute {n} Paraden. Haben Sie sich bedankt?** / *{mate} made {n} saves today. Did you say thank you?*
   - Ohne {mate} verlieren wir das. **[A]** / We lose that without {mate}.
   - Das klären wir intern. Bei einem Essen. / We settle that among ourselves. Over dinner.
   - Ich habe {mate} ja auch genug Arbeit gegeben. / I did give {mate} plenty to do.
2. **{mate} legt auf, Sie treffen. Wessen Idee war das?** / *{mate} sets up, you score. Whose idea was that?*
   - {mate}. Ich stehe nur richtig. / {mate}. I just stand in the right place.
   - Das trainieren wir. / We practise that.
   - Meine. Alles Gute ist meine Idee. / Mine. Everything good is my idea.
3. **{mate} hat mehr Tore als Sie. Stört das?** / *{mate} has more goals than you. Does that bother you?*
   - Solange wir gewinnen, darf {mate} alle machen. **[A]** / As long as we win, {mate} can have them all.
   - Die Saison ist lang. / It's a long season.
   - Wer legt die denn auf? / And who sets them up?
4. **{mate}: {shots} Schüsse, {n} Tore. Was sagt man da?** / *{mate}: {shots} shots, {n} goals. What do you say to that?*
   - Weiter schiessen. / Keep shooting.
   - Der nächste geht rein. **[A]** / The next one goes in.
   - Der Pfosten hatte einen guten Tag. / The post had a good day.
5. **Sie spielen seit {n} Matches zusammen. Was hat sich geändert?** / *You have played {n} matches together. What has changed?*
   - Ich muss nicht mehr hinschauen. / I don't have to look any more.
   - Wir verlieren weniger. **[A]** / We lose less.
   - {mate} hört inzwischen auf mich. / {mate} listens to me now.
6. **Wer sagt bei Ihnen den Kickoff an?** / *Who calls the kickoff with you?*
   - Wer gerade richtig steht. / Whoever is in the right spot.
   - {mate}. Meistens richtig. / {mate}. Mostly right.
   - Ich. Manchmal hört jemand zu. / Me. Sometimes somebody listens.
7. **Wen würden Sie aufstellen: sich oder {mate}?** / *Who would you start: yourself or {mate}?*
   - Zum Glück entscheidet das der Coach. / Luckily the coach decides that.
   - Beide. **[A]** / Both.
   - Meinen Sie die Frage ernst? / Are you serious?
8. **{mate} war heute nicht dabei. Hat man es gemerkt?** / *{mate} wasn't in the team today. Could you tell?*
   - In jeder Minute. **[A]** / Every minute.
   - Wir haben es gut gelöst. / We dealt with it.
   - Fragen Sie mich nach dem nächsten Match. / Ask me after the next match.

### Promise

- kept: **Sie hatten es angesagt und geliefert. Woher wussten Sie das?** / *You called it and delivered. How did you know?*
  - Ein bisschen Glück war dabei. / There was some luck in it. · Weil wir dafür trainieren. / Because we train for it. · Ich weiss es immer. **[A]** / I always know.
- broken: **Vor dem Match klang das noch anders.** / *That sounded different before the match.*
  - Stimmt. Das war zu wenig. **[A]** / True. That wasn't enough. · Nächstes Mal wieder. / Again next time. · Ich habe nicht gesagt, in welcher Saison. / I didn't say which season.
- a mate's: **{mate} hatte etwas versprochen. Enttäuscht?** / *{mate} made a promise. Disappointed?*
  - Mut gehört dazu. / It takes courage. · Wir haben darüber geredet. / We talked about it. · Ich zähle noch. / I'm still counting.

### Rumour, no name known

- **Jemand aus Ihrem Team soll mit einem anderen Verein reden. Wissen Sie, wer?** / *Somebody on your team is said to be talking to another club. Do you know who?*
  - Bei uns redet jeder mit jedem. **[A]** / We all talk to each other. · Fragen Sie uns nach dem nächsten Match. / Ask us after the next match. · Ich bin es nicht. Glaube ich. / Not me. I think.
- **Haben Sie heute anders auf Ihr Team geschaut?** / *Did you look at your team-mates differently today?*
  - Nein. / No. · Nur auf den Ball. / Only at the ball. · Bei jemandem schon, ja. / At somebody, yes.

(All of you watch this live. One of you knows more.)

### The rival

- **{star} hat vor dem Match gesagt, Sie seien «kein Thema». Und jetzt?** (only after such a post) / *{star} said before the match you were "not a topic". And now?*
  - Ein gutes Team, trotzdem. / A good team, all the same. · Seit heute schon. **[A]** / Since today we are. · Haben {opp} heute auch gespielt? / Did {opp} play today too?
- after a defeat: **Zum {n}. Mal gegen {opp} verloren. Was fehlt?** / *Lost to {opp} for time number {n}. What is missing?*
  - Ein Tor. / One goal. · Nicht mehr viel. / Not much any more. · Ein anderer Gegner. / A different opponent.

### Derby and reunion

- **Drüben spielt {friend}. Schreiben Sie sich heute noch?** / *{friend} plays for the other side. Will you text each other tonight?*
  - Haben wir vorher schon. / We did before. · Nach dem Sieg, ja. / After the win, yes. · Ein Bild vom Ergebnis. **[A]** / A picture of the score.
- **Das erste Mal gegen Ihren alten Verein. Haben Sie gejubelt?** / *First time against your old club. Did you celebrate?*
  - Leise. / Quietly. · Ein Tor ist ein Tor. **[A]** / A goal is a goal. · In die Kamera. / Into the camera.
- to those who stayed: **{friend} trägt jetzt andere Farben. Fehlt etwas?** / *{friend} wears different colours now. Is something missing?*
  - Ja. **[A]** / Yes. · Wir haben uns umgestellt. / We have adapted. · Ein paar Tore. / A few goals.

### Captain, after a lost final

- **Was sagen Sie Ihrem Team?** / *What do you tell your team?*
  - Dass wir hier waren. **[A]** / That we were here. · Dass wir wiederkommen. / That we'll be back. · Das sage ich zuerst dem Team. / I'll tell the team first.

## 6. Headlines

{three} is the number of your people as a word; alone the second form is used.

| Kind | Deutsch | English |
| --- | --- | --- |
| title | {club} holt den Titel | {club} take the title |
| | {three} Autos, ein Pokal | {three} cars, one trophy |
| reunion, scored | {name} trifft gegen die alten Farben | {name} scores against the old colours |
| reunion, won | Kein Geschenk für {oldclub} | No gift for {oldclub} |
| reunion, lost | {oldclub} lacht zuletzt | {oldclub} have the last laugh |
| comeback | {club} war schon geschlagen | {club} were already beaten |
| | 0:{n} gedreht | 0:{n}, turned around |
| moment | {left} Sekunden vor Schluss | {left} seconds from the end |
| | {name} rettet {club} | {name} saves {club} |
| streak | {n} Siege. Wer hält {club} auf? | {n} wins. Who stops {club}? |
| rival beaten | Endlich {opp} | {opp}, at last |
| | {star} wird heute nichts posten | {star} won't be posting tonight |
| rival, lost | Schon wieder {opp} | {opp} again |
| lost streak | {club} findet nicht in die Spur | {club} can't find their way |
| derby | Freunde bis zum Anstoss | Friends until kickoff |
| | {a} gewinnt, {b} zahlt das Essen | {a} wins, {b} pays for dinner |
| promise kept, bold | Gesagt, getan: {name} liefert | Said and done: {name} delivers |
| | {name} hatte gewarnt | {name} did warn them |
| promise broken, bold | {n} angesagt, {have} geliefert | {n} promised, {have} delivered |
| mark ≥ 9 | {name} macht den Unterschied | {name} makes the difference |
| signing | {three} neue Namen für {club} | {three} new names for {club} |
| | alone: Ein neuer Name bei {club} | A new name at {club} |
| moves · stays | {name} geht · {name} bleibt | {name} leaves · {name} stays |
| top dog | Neuer Platzhirsch: {name} | New top dog: {name} |
| last season | {name} kündigt die letzte Saison an | {name} announces a last season |
| farewell | Danke, {name} | Thank you, {name} |

Under it always the score. Small second stories: *"{friend} gewinnt mit {club} {score}" · "Als Nächstes wartet {opp}" · "{mate} jetzt mit {n} Toren vorne" · "Der Fan bringt schon wieder das Schild mit"* / *"{friend} wins {score} with {club}" · "{opp} are up
next" · "{mate} now leads with {n} goals" · "The fan brings the sign again"*.

## 7. The trophy

- While you hold: *"Alle zusammen."* / *"All together."* · alone: *"Deiner."* / *"Yours."*
- The way here, three pictures: *"{date}: fast raus gegen {opp}" · "{name}, {left} Sekunden vor Schluss" · "Und heute."* / *"{date}: nearly out against {opp}" · "{name}, {left} seconds from the end" · "And today."*
- The line that is engraved: *War klar. · Für die, die nicht daran geglaubt haben. · Nie wieder um diese Uhrzeit. · Das war der Boost. · Danke, {mate}. · Noch einer. · Ich war dabei.* / *Knew it. · For those who didn't believe it. · Never again at this hour. · It was the
  boost. · Thank you, {mate}. · One more. · I was there.*
- A lost final: ▸ *Nächstes Jahr* / *Next year* ▸ *Noch nicht reden* / *Not talking yet* · before the next final: *"Letztes Mal habt ihr gesagt: nächstes Jahr. Es ist nächstes Jahr."* / *"Last time you said: next year. It is next year."*

---

## 8. Storylines

Format: **step** → who sees it → words → what follows. `▸` is a button. All waiting is counted in series.

### 8.1 The offer · *Das Angebot* (rules in README 6.2)

1. **Only you, agent.** «Setz dich kurz. {club} will dich. Stammplatz, {wage} im Monat, {n} Saisons. Du hast vier Matches Zeit. Und mindestens eine Nacht. Und nein, ich habe noch mit niemandem geredet.» / *"Sit down for a second. {club} want you. A starting place, {wage} a month, {n} seasons. You
   have four matches. And at least one night. And no, I haven't told anybody."*
   ▸ Dem Team sagen / Tell the team ▸ Für mich behalten / Keep it to myself ▸ Kein Interesse / Not interested
2. **Quiet, a series later, only you, agent.** «Sie fragen nach. Ich habe gesagt, du denkst nach. Denkst du nach?» / *"They are asking. I said you are thinking. Are you thinking?"*
3. **The leak, everybody, Y.** «Bei {team} soll jemand aus der Startaufstellung Gespräche führen. Mehr sage ich nicht.» / *"Somebody in {team}'s starting line-up is said to be in talks. That's all I'm saying."* · «Wird bei {team} im Sommer ein Platz frei? Man hört so
   einiges.» / *"Is a place opening up at {team} in summer? One hears things."* → the one it is about: ▸ Es dem Team sagen / Tell the team ▸ Nichts sagen / Say nothing
4. **Told, the friends.** «{name} hat ein Angebot von {club}. Noch {n} Matches.» / *"{name} has an offer from {club}. {n} matches left."* → meeting: *Was machen wir?* / *What do we do?*
   ▸ Wir kämpfen um dich. *Dafür kommt niemand Neues.* / We fight for you. *Then nobody new comes.* ▸ Deine Entscheidung / Your decision. Apart from the vote, for each friend, held: ▸ Ich komme mit / I'm coming along
5. **The board**, when the club fights: «Wir haben noch einmal gerechnet. {wage}, das Gleiche wie dort. Mehr geht nicht, und eine Verstärkung geht dann auch nicht.» / *"We did the numbers again. {wage}, the same as there. There is no more, and no new signing either."*
6. **The last evening, only you.** Two crests. *{team}: mit {mates} · {matches} Matches zusammen* / *{club}: {what is better}*. Hold to decide.
7. **Everybody at once.** «{name} bleibt.» / «{name} wechselt zu {club}.»
8. **Goes, the farewell.** Everybody picks one word that stays: *Danke. · Bis bald auf dem Platz. · Das verzeihe ich dir. Im Herbst. · Viel Glück. · Komm zurück. · Dein Platz bleibt leer. · Wir schlagen euch. · Pass auf dich auf.* / *Thanks. · See you on the pitch. · I'll
   forgive you. In autumn. · Good luck. · Come back. · Your place stays empty. · We'll beat you. · Take care.*
9. **Much later.** Stayed, coach: «Du hättest gehen können. Schaust du manchmal zurück?» / *"You could have gone. Do you ever look back?"* · went, agent, after a defeat at the new club: «{team} hat gestern gewonnen. Ich erwähne es nur.» / *"{team} won yesterday. Just mentioning it."*

**Helping out:** agent «{club} braucht für {event} jemanden. Ein Turnier, dann bist du wieder hier. Deine Leute wissen es schon, wenn du es ihnen sagst.» / *"{club} need somebody for {event}. One tournament, then you are back here. Your people know as soon as you tell them."* ▸ Bin dabei / I'm in ▸ Diesmal nicht /
Not this time. Coming home, coach: «Und? Was machen die anders?» / *"So? What do they do differently?"* ▸ Alles schneller / Everything faster ▸ Weniger reden / Less talking ▸ Nichts / Nothing (that answer becomes a line for the whole team).

### 8.2 The rival · *Der Rivale*, start of 60

- **First time:** *"{opp}. Schon wieder. Ihr trefft euch öfter, als euch lieb ist."* / *"{opp}. Again. You meet more often than you would like."*
- **{star} before:** «{team}? Gutes Team. Für die Gruppenphase.» · «Ich freue mich auf {name}. {name} macht mir immer Platz.» · «Wir haben {n} Matches gespielt und {m} gewonnen. Ich zähle nur zur Sicherheit.» / *"{team}? Good team. For the group stage."* · *"Looking forward to {name}. {name} always makes room for
  me."* · *"We played {n} matches and won {m}. I only count to be safe."*
- **{star} after winning:** «Knapp war es nur auf der Anzeigetafel.» / *"It was only close on the scoreboard."* · **after losing:** «Heute waren sie besser. Schreibt das auf, das sage ich nicht oft.» / *"They were better today. Write that down, I don't say it often."*
- **The end, {star}:** «Ohne euch wird das nächste Jahr langweilig.» / *"Next year will be boring without you."*
- **{star} wants to join you**, meeting: *"{star} ist zu haben. Wollt ihr das?"* / *"{star} is available. Do you want that?"* ▸ Ja / Yes ▸ Nur wenn {star} sich entschuldigt / Only with an apology ▸ Niemals / Never

### 8.3 The reunion · *Das Wiedersehen*
The series before, both: «Als Nächstes geht es gegen {friend}.» ▸ Wette anbieten / Offer a bet ▸ Einfach spielen / Just play. After: a press question on both sides. The winner gets three buttons for one message: *Gutes Spiel. · Nächstes Mal gewinnst du. ·* (only for the one who
left) *Mein Platz ist hoffentlich noch frei.* / *Good game. · You'll win the next one. · I hope my place is still free.*

### 8.4 The slump · *Das Tief*
**Only you, coach:** «Ich sehe es auch. Was brauchst du?» / *"I see it too. What do you need?"* ▸ Einen freien Abend / An evening off (head +10, no training today) ▸ Mehr Training / More training ▸ Lass mich spielen / Let me play (the coach says nothing for three series). And: ▸ Dem Team sagen / Tell the team.
**Out of it** with a mark above your average: *"{name} ist wieder da." / "{name} is back."* (Friends see it only if the person had told them.) After five series it is over in any case. Never a match on the bench, never a punishment.

### 8.5 The new one · *Der Neue* (about AI mates; a person's place is never touched)
**Coach, to all:** «Ich habe {new} geholt. {mate} weiss es noch nicht.» / *"I signed {new}. {mate} doesn't know yet."* ▸ Ich sage es {mate} / I'll tell {mate} ▸ Sag du es / You tell {mate}. Then {mate}, by character, and for a while both on one card. Whoever told {mate} is remembered for it.

### 8.6 The big match · *Das grosse Spiel*
Over the last two series before it: board «Das ganze Büro schaut zu.» / *"The whole office is watching."*, the fan, a former mate, the rival. **The evening before,** a shared card without a question: the way here in five lines, last line *"Morgen."* / *"Tomorrow."*

### 8.7 Small ones

| | Words | Decision | Ends with |
| --- | --- | --- | --- |
| The quote | «{name} hat vor der Kamera etwas über dich gesagt.» / "{name} said something about you on camera." | none: you both saw it | your next question is about it |
| The leak | «Wer hat das erzählt?» / "Who told them?" | the club never finds out | a sentence in Our story |
| The bet | «Ihr seid gleichauf.» / "You two are level." | Wette? / Bet? | the stake of README 7.2 |
| The talent | «{kid} aus der Akademie fährt jetzt dein Preset.» / "{kid} from the academy drives your preset now." | three things over a season: Boost · Ruhe · Mut / boost · calm · courage | {kid} plays like that; signs with you, or beats you one day |
| The superstition | «Drei Siege, dreimal derselbe Titel über dem Auto.» / "Three wins, the same title over the car each time." | Nichts ändern · Extra etwas anderes nehmen / Change nothing · Take another one on purpose | first defeat: «Es lag am Titel.» / "It was the title." |
| The record | «Noch drei Tore bis zum Vereinsrekord von {holder}.» / "Three goals to {holder}'s club record." | – | the old holder writes (AI) or is told (a person) |
| The fan | the same name on Y for the third time | Antworten · Trikot schicken · Weiterscrollen / reply · send a jersey · scroll on | comes back in finals, always with the sign |

## 9. The free evening

*"Heute ist frei. Was machst du?"* / *"You are free tonight. What do you do?"*

| | Card | What comes of it (start of 12 each) |
| --- | --- | --- |
| watch | {opp} ansehen / Watch {opp} | «{opp}: {n} von {m} Toren macht {star}. Wenn {star} nicht trifft, trifft kaum jemand.» / "{opp}: {star} scores {n} of {m} goals. When {star} doesn't score, hardly anybody does." (from their real numbers) |
| out | Mit {mate} essen gehen / Dinner with {mate} | «{mate} redet zwei Stunden über den Kickoff gegen {opp}. Du sagst nichts. Das war richtig.» / "{mate} talks about the kickoff against {opp} for two hours. You say nothing. That was right." |
| home | Zuhause bleiben / Stay at home | «In der Bäckerei fragt dich jemand nach einem Foto. Du hast Mehl am Ärmel.» / "Somebody at the bakery asks for a photo. There is flour on your sleeve." |
| film | Drehtag beim Sponsor / A day of filming | «Vierzehnmal dieselbe Dose. Beim fünfzehnten Mal war das Licht gut.» / "The same can fourteen times. On the fifteenth the light was good." |
| kids | Bei der Akademie zuschauen / Watch the academy | «{kid} trifft nichts und hört nicht auf. Der Coach schreibt mit.» / "{kid} hits nothing and does not stop. The coach takes notes." |
| together | Zusammen fahren / Drive together | free play in one arena, for real |

Opened: the same card twice *"{a} und {b}, dieselbe Idee."* / *"{a} and {b}, the same idea."* · all at home *"Niemand geht ans Telefon."* / *"Nobody picks up the phone."*

## 10. The meeting

| Question | Answers |
| --- | --- |
| Drei Niederlagen. Was ändern wir? / Three defeats. What do we change? | Mehr Training · Einen Tag frei · Wir reden mit dem Coach / More training · A day off · We talk to the coach |
| Der Coach wackelt. Stehen wir zum Coach? / The coach is in trouble. Do we stand by the coach? | Ja · Wir halten uns raus · Zeit für etwas Neues / Yes · We stay out of it · Time for something new |
| Ein Platz ist frei. Wen wollen wir? / A place is free. Whom do we want? | three real candidates with club, rating and who knows them |
| Der Vorstand erwartet Platz {n}. Und wir? / The board expects place {n}. And us? | Platz {n} · Zwei besser · Den Titel / Place {n} · Two better · The title |

Opened: unanimous *"Alle für …" / "All for …"* · tie of three or more *"{captain} entscheidet." / "{captain} decides."* · two, different *"Nicht einig. Noch einmal." / "Not agreed. Once more."* then *"Dann entscheidet der Coach." / "Then the coach decides."*

**Alone** the AI mates argue, one line each by character: *"Mehr Training. Ich sage es ungern." · "Ein Tag frei hat noch keinem geschadet."* / *"More training. I hate to say it." · "A day off never hurt anybody."* You decide.

## 11. The coach

**To the team, start of 90, never about one person:** «Gut. Morgen dasselbe, nur schneller.» · «Das zweite Gegentor. Genau das üben wir seit Wochen.» · «Ich sage heute nichts. Das ist ein Kompliment.» · «Heute haben nicht alle verteidigt. Ihr habt es gemerkt.» · «{n} Paraden als Team. Weniger wären mir
lieber.» / *"Good. The same tomorrow, only faster."* · *"The second one we let in. That is what we have been practising for weeks."* · *"I'm not saying anything today. That is a compliment."* · *"Not everybody defended today. You noticed."* · *"{n} saves as a team. I would rather have fewer."*

**Praise by name:** «{name}. Mehr muss ich nicht sagen.» / *"{name}. I don't need to say more."*

**To one person, start of 60:** «Heute war niemand besser als du.» · «Du gehst auf jeden Ball. Lass einen für {mate}.» · «Du spielst gegen {opp}. Von Anfang an.» · «Was du vor der Kamera gesagt hast: Sag es nächstes Mal zuerst mir.» / *"Nobody was better than you today."* · *"You go for every ball. Leave one for {mate}."* · *"You
play against {opp}. From the start."* · *"What you said on camera: tell me first next time."*

Never: a line in which the coach reports what a real friend feels or said in private.

## 12. The season night

- Opening: *"Eine Saison. {matches} Matches, {goals} Tore, {n} Versprechen."* / *"One season. {matches} matches, {goals} goals, {n} promises."*
- A sealed goal opens: *"{name} wollte: {goal}."* / *"{name} wanted: {goal}."* then ✓ *"Hat geklappt." / "Done."* or ✗ *"Nächstes Jahr." / "Next year."*
- Your awards: Moment des Jahres / Moment of the year · Pechvogel des Jahres / Unlucky star of the year (*{shots} Schüsse gegen {opp}, kein Tor / {shots} shots against {opp}, no goal*) · Ansage des Jahres / Promise of the year.
- Stay or go: *"Alle haben unterschrieben. Aufdecken?"* / *"Everybody has signed. Open them?"* · all stay: *"Dieselben Autos. Nächstes Jahr."* / *"The same cars. Next year."*
- The last card: *"Bis zur nächsten Saison."* / *"See you next season."*

## 13. The first evening

- *"Wer bist du?"* / *"Who are you?"* · others appear: *"{name} ist da."* / *"{name} is here."*
- *"Zusammen, ganz unten · Jeder für sich, als Gegner"* / *"Together, at the bottom · Each on your own, as opponents"*
- The trial, coach: «Fünf Minuten gegen unsere Zweite. Ich schaue nicht auf das Ergebnis. Doch, eigentlich schon.» / *"Five minutes against our second team. I don't look at the score. Well, I do."*
- The contracts: *Sicher: zwei Saisons, {wage} · Mutig: zwei Saisons, {wage}, {bonus} pro Sieg, {bonus2} pro Titel · Kurz: eine Saison, {wage}, danach wird neu geredet* / *Safe: two seasons, {wage} · Brave: two seasons, {wage}, {bonus} per win, {bonus2} per title · Short: one season, {wage}, then we talk again*

## 14. Small words

- Nudge: *"{name} wartet auf dich."* / *"{name} is waiting for you."*
- Welcome back: *"Das hast du verpasst."* / *"This is what you missed."* · *"Du trägst jetzt die Binde. Das wurde ohne dich entschieden."* / *"You are captain. It was decided without you."*
- Difficulty: *"Ihr habt {p} % eurer Serien gewonnen. Soll die Liga nachziehen?"* / *"You won {p} % of your series. Should the league catch up?"* · losing: *"Es läuft nicht. Sollen die Gegner eine Stufe runter?"* / *"It isn't going well. Should the opponents go down a step?"*
- The title: PLATZHIRSCH / TOP DOG
- Titles of a lost bet: HOLT DAS WASSER · SAMMELT DIE BÄLLE · FÄHRT DEN BUS · NUMMER 2 / FETCHES THE WATER · PICKS UP THE BALLS · DRIVES THE BUS · NUMBER 2
