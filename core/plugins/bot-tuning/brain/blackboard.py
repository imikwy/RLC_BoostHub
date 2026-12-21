"""BoostHub Brain: the team blackboard (pure Python).

Who of the team is going for the ball, so two team-mates never both commit (P_team in decide.py).

    claims   each Brain bot posts its own: its action, its continuity C, when it reaches the ball. Brain bots run as
             separate processes, so the claims travel as RLBot match messages to the team only (comms.py) and are
             posted here on arrival; a claim not renewed for TTL seconds is gone.
    estimate the human and any other bot do not post: their claim is read from how they move (heading for the ball
             and about first there), the way our relay's team rules read it (relay/rules.py).

Priority between two claims on the ball (the one with priority plays it, the other leaves it):
    - the human, when going for the ball and not clearly later than us (the user's "leave the ball" margin);
    - else whoever already holds the ball, unless the newcomer is clearly earlier (SWAP margin);
    - two new claims at the same moment: the earlier arrival, then the lower car index (a total order, so the two
      bots always agree).
"""

import math

from actions import BALL
from world import JUMP_REACH_Z, intercept

TTL = 0.6               # seconds a posted claim lives without being renewed
HOLD = 0.5              # a claim counts from this continuity up ("a team-mate already holds C > 0.5")
SWAP = 0.4              # a newcomer must be this much earlier (s) to take the ball from a holder
TIE = 0.05              # arrivals this close are a tie: the lower index plays
P_MAX = 300.0           # the penalty at C = 1 (decide.py: an action this penalised is not chosen at all)
P_BLOCK = 0.5 * P_MAX


class Claim:
    __slots__ = ("index", "team", "action", "c", "eta", "stamp", "human", "estimated", "since")

    def __init__(self, index, team, action, c, eta, stamp, human=False, estimated=False, since=None):
        self.index, self.team, self.action = index, team, action
        self.c, self.eta, self.stamp = float(c), float(eta), float(stamp)
        self.human, self.estimated = human, estimated
        self.since = stamp if since is None else since    # when this claim on the ball began

    @property
    def on_ball(self):
        return self.action in BALL and self.c > HOLD

    def __repr__(self):
        return f"Claim({self.index} {self.action} c={self.c:.2f} eta={self.eta:.2f})"


class Blackboard:
    def __init__(self, human_margin=0.25):
        self.claims = {}            # car index -> Claim (posted)
        self.estimated = {}         # car index -> Claim (read from motion), renewed each evaluation
        self.human_margin = human_margin

    # ---- posting
    def post(self, index, team, action, c, eta, now, human=False):
        old = self.claims.get(index)
        since = old.since if (old is not None and old.on_ball and action in BALL) else now
        self.claims[index] = Claim(index, team, action, c, eta, now, human=human, since=since)

    def forget(self, index):
        self.claims.pop(index, None)

    def estimate(self, world, posting):
        """Claims for the cars that do not post (the human, other bots), from how they move now. `posting`: the
        indexes of the Brain bots (their own claims count)."""
        self.estimated = {}
        for c in world.cars:
            if c.index in posting or c.demolished:
                continue
            it = intercept(c, world, JUMP_REACH_Z)
            to = it.pos - c.pos
            dist = math.hypot(to.x, to.y)
            heading = math.cos(c.angle_to(it.pos)) if dist > 1.0 else 1.0
            closing = (c.vel.x * to.x + c.vel.y * to.y) / dist if dist > 1.0 else 0.0
            going = dist < 450.0 or (heading > 0.8 and closing > 350.0)
            if going and it.dt < 3.0:
                conf = 0.9 if dist < 1200.0 or closing > 900.0 else 0.7
                self.estimated[c.index] = Claim(c.index, c.team, "CHALLENGE", conf, world.time + it.dt, world.time,
                                                human=c.human, estimated=True)

    def live(self, team, now):
        out = [c for c in self.claims.values() if c.team == team and now - c.stamp <= TTL]
        out += [c for c in self.estimated.values() if c.team == team]
        return out

    # ---- who plays the ball
    def has_priority(self, other, me_index, my_eta, my_since, now):
        """Does `other`'s claim on the ball go before mine (my arrival `my_eta`, holding since `my_since`, None =
        not holding)?"""
        if not other.on_ball or other.index == me_index:
            return False
        if other.human:
            return other.eta <= my_eta + self.human_margin
        if other.estimated:
            # another bot that does not post: it goes first only when clearly first
            return other.eta < my_eta - SWAP
        if my_since is not None and my_since < other.since:
            # I held it first: the newcomer takes it only when clearly earlier
            return other.eta < my_eta - SWAP
        if my_since is None or other.since < my_since:
            return not (my_eta < other.eta - SWAP)
        # started at the same moment
        if abs(other.eta - my_eta) <= TIE:
            return other.index < me_index
        return other.eta < my_eta

    def penalty(self, action, me_index, team, my_eta, my_since, now):
        """P_team for one of my actions: how strongly a team-mate's claim on the ball rules it out."""
        if action not in BALL:
            return 0.0
        worst = 0.0
        for other in self.live(team, now):
            if self.has_priority(other, me_index, my_eta, my_since, now):
                worst = max(worst, P_MAX * other.c)
        return worst

    def holder(self, team, now, me_index=None):
        """The team-mate with the strongest claim on the ball (not me), or None."""
        best = None
        for c in self.live(team, now):
            if c.index != me_index and c.on_ball and (best is None or c.c > best.c):
                best = c
        return best
