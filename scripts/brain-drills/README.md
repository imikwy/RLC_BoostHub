# Brain drills

A practice ground for BoostHub Brain (`core/plugins/bot-tuning/brain`), without Rocket League. Idea: Mr Figg [DUCK]:
first make sure that the bot can do what it decides, action by action, in thousands of situations; only then judge the
decisions. Nothing here is installed with BoostHub. Everything runs with the hub's Python 3.12, no packages needed.

| File | What it does |
| --- | --- |
| `physics.py` | A car and a ball after Rocket League's published numbers: throttle, boost, turning, jumps, dodges with cancel, air control, the Octane's hitbox, bounces. Checked against known values (`test_drills.py`). |
| `drills.py` | One action, many random situations: `shoot clear save challenge aerial dribble flick demo rotate boost kickoff`. The decision is fixed, the shipped code drives. The same seed gives the same situations. |
| `match.py` | Two copies of the brain in whole matches, 1v1 to 3v3, sides swapped every other match. |
| `tune.py` | Does it play better when an action counts for more or less? |
| `test_drills.py` | A quick check that every action still works (part of `npm test`). |

```
python scripts/brain-drills/drills.py shoot save --n 300 --tier Champion_1
python scripts/brain-drills/drills.py shoot save --n 300 --brain <folder of an older brain>
python scripts/brain-drills/match.py --old <folder of an older brain> --n 24 --minutes 2 --size 1
```

## Numbers (Champion I, 200 situations, December 22)

| | before | now |
| --- | --- | --- |
| shoot: touch / goal (no goalkeeper) | 57% / 38% | 98% / 40% |
| clear: touch | 80% | 94% |
| save | 32% | 88% |
| challenge: there first / won | 0% / 10% | 100% / 78% |
| aerial: hit in the air / goal | 9% / 0% | 88% / 24% |
| flick: ball faster by | 88 | 216 |
| kickoff, diagonal | 2.68 s | 2.23 s |
| dribble: ball kept close / on the roof | 81% / 0% | 81% / 0% |

The bot plays with its rank's handicaps (aim error, misjudging the ball); an SSL scores from 57% of the shots, a
Silver I from under 30%. 200 situations are good to about 4 points either way. Matches are noisier: a goal difference below twice its standard
error (`tune.py` prints it) says nothing.

## What it is not

Not Rocket League. No demos and no wall play in matches, suspension and side contacts are simplified, and the bot gets
a perfect ball prediction. A change that wins here still has to be played in the game.
