"""BoostHub Brain: kickoffs (pure Python).

Who goes: the team's car nearest the ball (the human counts), on a tie the one on the left as the team looks up
the pitch, as people agree on it ("left goes"). The second "cheats" up a little behind the ball, the rest go back
to goal. Every car of the team works this out from the same positions, so they agree without talking.

How the taker goes depends on the tier (tiers.json "kickoffs"), one kind per player (seeded by the profile):
    slow       throttle first, boost a good moment later, no flip (Bronze, some up to Gold)
    straight   boost from the start, a flip into the ball at the end
    flip       boost, a front flip for speed early on, then the flip into the ball
    speedflip  boost, a diagonal flip with a cancel after SPEEDFLIP_AT, then the flip into the ball (Champion up).
               Right from standing still the flip only costs time (scripts/brain-drills: 2.39 s against 2.15 s)
The start itself comes as late as the profile's reaction: the car sees the countdown end that much later.
"""

from control import Controls, diagonal_flip, dodge, drive
from vec import FIELD_Y, Vec, side

SPEEDFLIP_AT = 0.35
SLOW_BOOST_AT = 0.8


def role(world, me):
    """"go", "cheat" or "back" for car `me` at this kickoff."""
    team = [c for c in world.cars if c.team == me.team and not c.demolished]
    ball = world.ball.pos

    def key(c):
        return (round(c.pos.dist2d(ball) / 60.0), c.pos.x * side(c.team), c.index)
    order = sorted(team, key=key)
    i = next((n for n, c in enumerate(order) if c.index == me.index), 0)
    return "go" if i == 0 else "cheat" if i == 1 else "back"


class Kickoff:
    def __init__(self, profile, seed=0):
        kinds = list(profile.skill("kickoffs", ["straight"])) or ["straight"]
        self.kind = kinds[(seed // 7) % len(kinds)]
        self.role = None
        self.started = None
        self.seq = None
        self.flipped_early = False

    def reset(self):
        self.role = None
        self.started = None
        self.seq = None
        self.flipped_early = False

    def tick(self, me, seen, now):
        """Controls for the kickoff. `seen`: the delayed world (the countdown ends for us when it ends there)."""
        if self.role is None:
            self.role = role(seen, me)
        if seen.phase == "countdown":
            return Controls()
        if self.started is None:
            self.started = now
        t = now - self.started
        if self.seq is not None:
            c = self.seq.tick(me)
            if self.seq.done:
                self.seq = None
            return c
        ball = seen.ball.pos
        if self.role == "go":
            return self._go(me, ball, t)
        if self.role == "cheat":
            spot = Vec(0.0, -side(me.team) * 1900.0, 0.0)
            if me.pos.dist2d(spot) < 250.0:
                c = drive(me, ball, 0.0)
                c.throttle = 0.0
                return c
            return drive(me, spot, 1300.0, boost_ok=False)
        goal = Vec(0.0, -side(me.team) * (FIELD_Y - 600.0), 0.0)
        if me.pos.dist2d(goal) < 300.0:
            c = drive(me, ball, 0.0)
            c.throttle = 0.0
            return c
        return drive(me, goal, 1600.0, boost_ok=me.boost > 40.0)

    def _go(self, me, ball, t):
        speed = max(1.0, me.forward_speed)
        dist = me.pos.dist2d(ball)
        # the last flip into the ball, about a quarter second before contact
        if self.kind != "slow" and dist / speed < 0.28 and dist < 900.0 and me.on_ground:
            self.seq = dodge((1.0, 0.0), jump_time=0.05)
            return self.seq.tick(me)
        if not self.flipped_early and me.on_ground:
            if self.kind == "speedflip" and t > SPEEDFLIP_AT:
                self.flipped_early = True
                self.seq = diagonal_flip(right=me.pos.x * side(me.team) < 0.0)
                return self.seq.tick(me)
            if self.kind == "flip" and speed > 1050.0 and dist > 1800.0:
                self.flipped_early = True
                self.seq = dodge((1.0, 0.0), jump_time=0.05)
                return self.seq.tick(me)
        c = drive(me, ball, 2300.0, boost_ok=not (self.kind == "slow" and t < SLOW_BOOST_AT))
        c.throttle = 1.0
        return c
