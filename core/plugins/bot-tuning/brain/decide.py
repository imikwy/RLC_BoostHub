"""BoostHub Brain: the decision brain, a utility AI (pure Python, test_decide.py).

At every evaluation step (15-30 a second, not every tick) each macro-action a gets

    U(a) = S_base(a, state) * W_trait(a) + C(a) * W_lock - P_team(a)

    S_base   actions.s_base: its tactical value now, 0..100
    W_trait  actions.w_trait: from the profile's traits, 0..2
    C        the continuity of the action being executed (0 for every other one): 1 when a committed action starts,
             falling as it becomes physically impossible (actions.feasible). At 0 the lock is gone and the bot lets
             go and recovers naturally. Positional actions always have C = 0.
    P_team   blackboard.penalty: a team-mate already holds the ball (no double commits; the human counts)

and one is chosen by softmax with the profile's temperature T:

    P(a) = exp(U(a) / (50 T)) / sum_b exp(U(b) / (50 T))

High T (1.2, Bronze) plays more like a person who does not always do the best thing (the corner boost instead of
rotating, a late challenge); low T (0.1, SSL) is methodical. Only sensible actions are drawn from: those within
WINDOW utility of the best and not ruled out by a team-mate, so a high T never picks something absurd.

The choice is only drawn again when it should be (no flicker): the action is done or became impossible, its C fell
past one half, or the play changed (a touch, a turnover, a demo, a kickoff) while on a positional action, or a
positional action is clearly worse than another one for a while. Two more rules keep it decisive:
    - my own touch is judged when the brain sees where the ball went (it is felt at once, the ball is seen late;
      until then the play goes on). With the ball still ours (and me still the first man) it does not end a shot, a dribble or a won
      challenge: the play goes on to the next touch (up to MAX_FOLLOW), as a person follows up their own touch;
    - from one positional action to another (rotate back, shadow, support) only when it is clearly better
      (POS_SWITCH): the temperature makes a weaker player pick a worse play now and then, never wander between spots.
"""

import math
import random

import actions as A
from blackboard import P_BLOCK, Blackboard

U_SCALE = 50.0          # utility points per unit of temperature: at T 0.45 an action 20 points better is about
                        # 2.4 times as likely, at T 0.1 about 55 times, at T 1.2 1.4 times
W_LOCK = 45.0           # what full continuity is worth
WINDOW = 70.0           # only actions this close to the best utility are drawn from
MIN_S = 5.0             # an action worth less than this is not considered
C_DROP = 0.5            # continuity falling past this: choose again
C_GONE = 0.05           # below this the action is abandoned
DECAY_TAU = 0.12        # seconds: how fast C follows a fall in feasibility
MIN_DWELL = 0.3         # a positional action is kept at least this long (unless the play changes)
MAX_DWELL = 1.5         # and looked at again after this long
HYSTERESIS = 25.0       # a better positional choice must be worth this much more
MAX_COMMIT = 6.0        # no committed action lasts longer than this
POS_SWITCH = 30.0       # going from one positional action to another must be worth this much more (no flicking
                        # between two spots that are worth about the same); a ball action needs only HYSTERESIS
FOLLOW = frozenset((A.SHOOT, A.DRIBBLE, A.CHALLENGE))   # my touch with the ball still ours: play on (no new draw)
MAX_FOLLOW = 3          # touches in a row before the brain looks again from scratch
SAME_TOUCH = 0.2        # contacts closer together than this are one touch (pushing or carrying the ball)
SEEN_AFTER = 0.03       # a touch is judged once the brain sees the ball this long after it


def softmax_pick(utilities, temperature, rng, window=WINDOW):
    """Draw one key of `utilities` ({key: U}) by softmax at `temperature`; only keys within `window` of the best.
    Returns (key, probabilities)."""
    if not utilities:
        return None, {}
    best = max(utilities.values())
    pool = {k: u for k, u in utilities.items() if u >= best - window}
    t = max(0.02, float(temperature)) * U_SCALE
    weights = {k: math.exp((u - best) / t) for k, u in pool.items()}
    total = sum(weights.values())
    probs = {k: w / total for k, w in weights.items()}
    r = rng.random() * total
    acc = 0.0
    keys = sorted(pool, key=lambda k: -pool[k])
    for k in keys:
        acc += weights[k]
        if r <= acc:
            return k, probs
    return keys[-1], probs


class Choice:
    """The action being executed and what it needs."""

    __slots__ = ("action", "c", "since", "memo", "aim", "utility", "reason")

    def __init__(self, action, c, since, memo=None, aim=0.0, utility=0.0, reason=""):
        self.action, self.c, self.since = action, c, since
        self.memo = memo or {}
        self.aim = aim
        self.utility = utility
        self.reason = reason

    def __repr__(self):
        return f"Choice({self.action} c={self.c:.2f} {self.reason})"


class Brain:
    """One car's decisions. `profile`: profile.Profile. `board`: the team blackboard (shared when several Brain bots
    run in one process, as in the tests; else fed with the team-mates' match messages)."""

    def __init__(self, index, profile, board=None, seed=None, human_margin=0.25):
        self.index = index
        self.profile = profile
        self.board = board if board is not None else Blackboard(human_margin)
        self.human_margin = human_margin
        seed = (profile.seed * 1000003 + index) if seed is None else seed
        self.rng = random.Random(seed)
        self.aim_rng = random.Random(seed ^ 0x5F3759DF)
        self.current = None
        self.last_eval = None
        self.last_touch = None
        self.last_possession = None
        self.was_demolished = False
        self.last = {}            # the newest utilities, for the log and the tests
        self.situation = None

    # ---- the pieces of U
    def utilities(self, s, now):
        cur = self.current
        my_eta = s.now + s.my_dt
        since = self._my_since(cur)
        out = {}
        parts = {}
        for a in A.ACTIONS:
            base = min(100.0, A.s_base(a, s) * A.weight(a, s))
            if base < MIN_S and not (cur is not None and cur.action == a):
                continue
            w = A.w_trait(a, self.profile.traits)
            c = cur.c if (cur is not None and cur.action == a) else 0.0
            p = self.board.penalty(a, self.index, s.team, my_eta, since, now)
            u = base * w + c * W_LOCK - p
            out[a] = u
            parts[a] = (base, w, c, p)
        return out, parts

    # ---- one evaluation step
    def step(self, world, now=None):
        """Decide for this moment. `world`: what the car sees (delayed); `now`: the game's clock now (the claims,
        dwell times and decays run on it, so all team-mates share one clock), the world's time when not given.
        Returns the Choice to execute."""
        now = world.time if now is None else now
        me = world.car(self.index)
        dt = 0.0 if self.last_eval is None else max(0.0, min(0.5, now - self.last_eval))
        self.last_eval = now
        if me is None:
            return self.current
        if me.demolished:
            self.was_demolished = True
            self.current = None
            self.board.forget(self.index)
            return None
        if world.kickoff:
            if self.current is None or self.current.action != A.KICKOFF:
                self.current = Choice(A.KICKOFF, 1.0, now, reason="kickoff")
            self.last_touch = world.touch
            return self.current
        s = A.Situation(world, me, self.profile, self.human_margin)
        self.situation = s
        posting = {c.index for c in self.board.claims.values()} | {self.index}
        self.board.estimate(world, posting)

        event = self._event(world, s)
        cur = self.current
        if cur is not None and cur.action == A.KICKOFF:
            cur = self.current = None             # the kickoff is over: choose freely
        reason = None
        if cur is None:
            reason = "start"
        else:
            before = cur.c
            if cur.action in A.POSITIONAL:
                cur.c = 0.0
            else:
                f = A.feasible(cur.action, s, cur.memo)
                if self._team_feasible(cur, s, now) <= 0.0:
                    f = cur.c = 0.0             # a team-mate with priority has the ball: hand it over at once
                if f < cur.c:
                    cur.c = f + (cur.c - f) * math.exp(-dt / DECAY_TAU) if dt > 0.0 else cur.c
                    if f <= 0.0 and cur.c < 0.3:
                        cur.c = 0.0
                if cur.c < C_GONE:
                    cur.c = 0.0
            done = self._done(cur, world, s, now)
            if done:
                reason = done
            elif cur.action not in A.POSITIONAL and cur.c <= 0.0:
                reason = "infeasible"
            elif cur.action not in A.POSITIONAL and before > C_DROP >= cur.c:
                reason = "c-drop"
            elif cur.action in A.POSITIONAL:
                dwell = now - cur.since
                if event:
                    reason = event
                elif dwell >= MIN_DWELL:
                    # a better positional choice must be clearly better; after MAX_DWELL a little better is enough
                    u, _ = self.utilities(s, now)
                    held = u.get(cur.action, -math.inf)
                    margin = HYSTERESIS if dwell < MAX_DWELL else HYSTERESIS * 0.4
                    best = max((v - (POS_SWITCH if a in A.POSITIONAL else 0.0) for a, v in u.items()
                                if a != cur.action), default=-math.inf)
                    if best - held > margin:
                        reason = "better" if dwell < MAX_DWELL else "refresh"
        utils, parts = self.utilities(s, now)
        self.last = parts
        if reason is not None:
            self._choose(s, utils, now, reason)
        cur = self.current
        if cur is not None:
            cur.utility = utils.get(cur.action, 0.0)
            hold = cur.c if cur.action not in A.POSITIONAL else 0.0
            self.board.post(self.index, s.team, cur.action, hold, s.now + s.my_dt, now)
        return cur

    def _choose(self, s, utils, now, reason):
        pool = {a: u for a, u in utils.items() if self.board.penalty(a, self.index, s.team, s.now + s.my_dt, None, now)
                < P_BLOCK}
        pool = {a: u for a, u in pool.items() if u > 0.0} or {A.ROTATE_BACK: 1.0}
        held = self.current.action if self.current is not None else None
        a, _ = softmax_pick(pool, self.profile.temperature, self.rng)
        if held in A.POSITIONAL and a in A.POSITIONAL:
            # from one spot to another only when it is clearly better: the temperature makes a person choose a worse
            # play now and then, not wander between two spots
            if a != held and utils.get(a, 0.0) - utils.get(held, -math.inf) <= POS_SWITCH:
                a = held
            if a == held:
                self.current.reason = reason
                return
        committed = a not in A.POSITIONAL
        memo = {}
        if a == A.GET_BOOST and s.pad is not None:
            memo["pad"] = s.pad
        if a == A.DEMO_CHASE:
            memo["target"] = A.demo_target(s)
        if a in A.BALL:
            memo["ball_since"] = now
            memo["touch"] = s.world.touch
        memo["boost"] = s.me.boost
        aim = 0.0
        if committed and self.profile.aim_noise > 0.0:
            sigma = self.profile.aim_noise
            aim = max(-2.5 * sigma, min(2.5 * sigma, self.aim_rng.gauss(0.0, sigma)))
        self.current = Choice(a, 1.0 if committed else 0.0, now, memo, aim, utils.get(a, 0.0), reason)

    def _event(self, world, s):
        """A change of play that makes a positional action stale at once: a touch, a turnover, my respawn."""
        ev = None
        if world.touch is not None and world.touch != self.last_touch:
            ev = "touch"
        self.last_touch = world.touch
        owner = 1 if s.possession > 0.3 else -1 if s.possession < -0.3 else 0
        if self.last_possession is not None and owner != 0 and owner != self.last_possession:
            ev = ev or "turnover"
        if owner != 0:
            self.last_possession = owner
        if self.was_demolished:
            self.was_demolished = False
            ev = "respawn"
        return ev

    def _my_since(self, cur):
        """Since when I hold the ball, as my team-mates see it (the blackboard's record), or None."""
        if cur is None or cur.action not in A.BALL or cur.c <= 0.5:
            return None
        mine = self.board.claims.get(self.index)
        if mine is not None and mine.on_ball:
            return mine.since
        return cur.memo.get("ball_since")

    def _team_feasible(self, cur, s, now):
        """A ball action I hold loses its point when a team-mate with priority goes for it too."""
        if cur.action not in A.BALL:
            return 1.0
        my_eta = s.now + s.my_dt
        since = self._my_since(cur)
        for other in self.board.live(s.team, now):
            if self.board.has_priority(other, self.index, my_eta, since, now):
                return 0.0
        return 1.0

    def _follow(self, cur, s):
        """After my own touch, while the ball is still ours and I am still the one on it, the play goes on: follow the
        ball for the next touch or the shot (a person does not stop after a touch to think again). A won challenge
        becomes a shot."""
        n = cur.memo.get("touches", 0)
        if cur.action not in FOLLOW or n + 1 >= MAX_FOLLOW:
            return False
        if s.possession <= 0.0 or not s.first_man or s.mine.pos.z > A.JUMP_REACH_Z:
            return False
        cur.memo["touches"] = n + 1
        if cur.action == A.CHALLENGE:
            cur.action = A.SHOOT
        cur.c = 1.0
        cur.reason = "follow-up"
        return True

    def _done(self, cur, world, s, now):
        if now - cur.since > MAX_COMMIT and cur.action not in A.POSITIONAL:
            return "too long"
        if cur.action in A.BALL:
            t = world.touch
            if t is not None and t != cur.memo.get("touch"):
                if t[0] == self.index:
                    last = cur.memo.get("contact")
                    if last is None or t[1] - last > SAME_TOUCH:
                        cur.memo.setdefault("judge", t[1])
                    cur.memo["contact"] = t[1]
                    cur.memo["touch"] = t
                elif cur.action not in (A.SAVE, A.CHALLENGE):
                    return "touched by another"
            judge = cur.memo.get("judge")
            if judge is not None and world.time >= judge + SEEN_AFTER:
                del cur.memo["judge"]
                if not self._follow(cur, s):
                    return "touched"
        if cur.action == A.GET_BOOST:
            if s.me.boost > cur.memo.get("boost", 100.0) + 5.0:
                return "picked up"
        return None
