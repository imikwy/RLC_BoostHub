# BoostHub Brain

Our own Rocket League bot for the Bots plugin. A utility AI: no machine learning, no GPU, no downloads. It runs on
the hub's bundled Python with the `rlbot` package that is already there. Idea and design by **Mr Figg [DUCK]**.

It is opt-in (Settings → Bots → BoostHub Brain, default off) and does not change any of the other bots.

## How it plays

Three layers, each in its own file:

1. **Decide** (`decide.py`, `actions.py`, `blackboard.py`): 20 times a second (12 to 20 on slow PCs) every action
   gets a utility

   `U(a) = S_base(a) · W_trait(a) + C · W_lock − P_team(a)`

   - `S_base` (0..100) scores the play from the field: intercept times, who is goalside, shots on target, boost.
     A free ball the bot reaches well before any opponent is worth taking anywhere (the first man goes, also in
     midfield); a contested one is a challenge for the first man while his mate covers; an opponent with the ball is
     pressed in their half and shadowed in ours. A bouncing ball is played where it comes down (ground intercept),
     an aerial looks at where it can be met in the air.
   - `W_trait` comes from the player's traits (aggression, ground and air mechanics, boost greed, defensive
     discipline, teamplay).
   - `C` is continuity: 1 for the action the bot is doing, it falls with the action's feasibility (time constant
     0.12 s). An aerial is kept while the bot can still reach the ball with its boost, and dropped at once when not.
     Positional actions (rotate back, shadow, get boost, support) are looked at again whenever the play changes.
   - `P_team` is the team blackboard: every Brain posts its claim (action, eta) to its team through RLBot's match
     messages; for team-mates that do not post (humans, other bots) the claim is estimated from how they move. One
     total priority order decides who goes, so two bots never both commit to the ball (a human team-mate who is about
     as close goes first).

   A new action is drawn only when the current one ends, becomes infeasible or `C` drops, from a softmax over the
   actions within 70 points of the best: `P(a) ∝ exp(U(a) / (50 · T))`. A low temperature `T` (SSL 0.1) nearly always
   picks the best play; a high one (Bronze 1.2) takes the second-best one often, the way people do. The bot's own
   touch with the ball still its team's does not end a shot or dribble: it follows up (judged once it sees where the
   ball went; pushing the ball is one touch). Between two positional plays
   it changes only when the other is clearly better, at every rank.

2. **Execute** (`plays.py`, `control.py`, `kickoff.py`): turns the chosen action into controls 120 times a second:
   driving with powerslides, approach and shot with flips, clears, saves, aerials with a PD air controller, recoveries,
   half-flips, wavedashes, dribbles and flicks, kickoffs. A ball rolling towards the own goal
   with the car upfield of it is overtaken first and then met from the goal side (`do_chase`), not escorted in.
   What a rank can do comes from `tiers.json`.

   `motion.py` says how long this car really needs: round onto the shot's line and along it, or up into the air with
   the boost it has. A meeting point is worked out with that and then **kept** while the ball goes where it went and
   the car can still make it. Worked out afresh at every look it moved away as fast as the car came. Near the ball the
   car never drives faster than the curve to its target allows, and when no curve fits it takes a new run-up. A shot
   that cannot be met properly any more is blocked (`do_block`): into its way, wherever the car is soonest.

3. **Handicaps** (`perceive.py`), all steady, never random freezes:
   - reaction delay: the bot decides on what it saw `reaction_delay_ms` ago (its own car and its own touches always
     current); where and when it meets the ball is then planned on the ball as it is now: late to decide, but once it
     goes it watches the real ball,
   - aim noise: one Gaussian error per committed action (capped at 2.5 σ), a turn of the direction the ball is sent
     (never of where the car meets it), so a shot is a little off the whole way, not jittery,
   - misjudging the ball: how far off it expects the ball to be, per second ahead, drawn once per committed action.
     In full for a fast ball, hardly any for one that lies still, gone when the ball is there, so a lower rank comes a
     little wrong or late and corrects on the way. The plugin's setting for the aim error (in %) counts for this too.
   - temperature, see above.

`pilot.py` puts the layers together, `bot.py` is the RLBot entry (`python bot.py <profile.json>`).

## Profiles

Each bot gets a profile JSON (see `profile.example.json`), written by `../brain.js` for every bot slot:

- `difficulty_tier` from the rank the plugin already uses for the match (`Bronze_1` … `Supersonic_Legend`),
- `temperature`, `reaction_delay_ms`, `aim_noise_radians` from that tier, times the settings in %,
- `traits` from the career player's playstyle and a hash of the player id: the same player plays the same way every
  match.

## Tier values

`tiers.json` is shared by the plugin and the bot. The values are hand-tuned, not measured:

| | Bronze I | Gold I | Diamond II | Champion I | Grand Champion I | SSL |
| --- | --- | --- | --- | --- | --- | --- |
| temperature | 1.2 | 0.85 | 0.45 | 0.36 | 0.22 | 0.1 |
| reaction (ms) | 330 | 230 | 140 | 120 | 95 | 70 |
| aim noise (rad) | 0.22 | 0.13 | 0.06 | 0.048 | 0.03 | 0.015 |
| misjudging (uu/s) | 615 | 360 | 140 | 90 | 40 | 10 |

Mechanics unlock by rank: powerslide and flips for speed from Gold I, half-flip from Platinum I, dribbles from Platinum II, flicks from
Diamond II, air roll from Champion I, wavedash from Champion II, air dribbles from Grand Champion I. Replay calibration (phase 4) is not done yet.

## CPU

Six bots have to run next to Rocket League on a mid-range PC. Decisions run at 20 Hz (15 or 12 with the relay's
light mode), the 120 Hz part is a few vector operations. The ball path is read every 4th prediction slice and
intercepts are searched coarse-to-fine and cached per decision. In the tests a tick costs well under 4 ms of Python
on one core; in a 2v2 on `scripts/brain-drills` it was 0.13 ms per bot per tick, 99% under 1.8 ms.

## Tests

From the repository root (they start no game, no RLBotServer and no hub):

```
python -m unittest discover -s core/plugins/bot-tuning/brain -p "test_*.py"
```

The actions are checked one by one in `scripts/brain-drills` (its README has the numbers), on a better model of the
game's physics: thousands of situations per action, whole matches against an older copy of the brain, and
`test_drills.py`.

`test_toysim.py` is a tiny car model used by the tests, not a test itself. One test needs the `rlbot` package (the
hub's Python has it) and is skipped without it.

## Known limits

- Tried once in Rocket League (2v2, Diamond I-Platinum II): it ran without errors but played far below its rank. The
  work since then is measured on our own physics only; the next playtest decides.
- Ranks far apart are clearly different (SSL against Silver I 40:19 in 40 matches), neighbours hardly: Champion I
  against Platinum I is even in goals, SSL is not better than Champion I. What differs is mostly how well a rank hits,
  hardly how well it decides.
- Aerials work in the drills, but in a match the bot rarely goes up (about one touch in twenty): two times out of three
  it has too little boost for it.
- Dribbles push the ball along the ground, it does not carry it on the roof. No flip resets, no wall play.
- A team hand-over (one bot backs off, the other goes) can overlap for one decision step while the message is on its
  way.
- No replay calibration yet; tier values are estimates.

## Licence

All code here is our own. No code from other bots (RLBotPack or elsewhere) is copied in.
