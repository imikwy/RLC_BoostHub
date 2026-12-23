"""BoostHub Brain: human imperfection, steady (pure Python).

    ReactionBuffer  a FIFO of what the game looked like: the brain decides on the state of `reaction_delay_ms` ago
                    (people see the play a little late), never on random freezes. Its own car it feels at once
                    (the controls act on the current car).
    AimNoise        a Gaussian aim error of `aim_noise_radians`, drawn ONCE per committed action and held for it:
                    a shot goes a little off its line, the way a person's does, without the aim shaking.

Both are steady handicaps: the same profile plays the same way every match, only later and less precise.
"""

import math
import random
from collections import deque

from vec import BALL_RADIUS, Vec, clamp
from world import Slice, World


class ReactionBuffer:
    """What was pushed `delay` seconds ago (by game time). Holds at most `cap` items (a second at 120 a second)."""

    def __init__(self, delay_s, cap=150):
        self.delay = max(0.0, float(delay_s))
        self.items = deque(maxlen=cap)

    def push(self, t, item):
        if self.items and t < self.items[-1][0]:
            self.items.clear()           # time went back (a kickoff reset, a replay): start over
        self.items.append((t, item))

    def get(self, now):
        """The newest item at least `delay` old; the oldest one while the buffer is still filling."""
        if not self.items:
            return None
        cut = now - self.delay
        found = self.items[0][1]
        # newest first: stop at the first old-enough item
        for t, item in reversed(self.items):
            if t <= cut + 1e-9:
                found = item
                break
        # drop what nobody will ask for again (keep the one returned)
        while len(self.items) > 1 and self.items[1][0] <= cut:
            self.items.popleft()
        return found

    def clear(self):
        self.items.clear()


class AimNoise:
    def __init__(self, sigma, seed=0):
        self.sigma = max(0.0, float(sigma))
        self.rng = random.Random(seed)

    def draw(self):
        """One aim error (radians), capped at 2.5 sigma: off the line, never wild."""
        if self.sigma <= 0.0:
            return 0.0
        v = self.rng.gauss(0.0, self.sigma)
        cap = 2.5 * self.sigma
        return max(-cap, min(cap, v))


def misread(world, off):
    """The world as somebody sees it who misjudges the ball: `off` (Vec, uu a second) further off the longer ahead,
    nothing off right now. So the error goes away as the ball comes, the way it does for a person. In full for a fast
    ball (1200 and more), hardly any for one that lies still."""
    if off is None:
        return world
    off = off * clamp(world.ball.vel.length() / 1200.0, 0.1, 1.0)
    now = world.time
    path = []
    for s in world.path:
        dt = max(0.0, s.t - now)
        z = s.pos.z + off.z * dt if s.pos.z > 150.0 else s.pos.z          # a rolling ball stays on the ground
        path.append(Slice(s.t, Vec(s.pos.x + off.x * dt, s.pos.y + off.y * dt, max(BALL_RADIUS, z)), s.vel))
    return World(time=now, cars=world.cars, ball=world.ball, path=path, pads=world.pads, kickoff=world.kickoff,
                 phase=world.phase, frame=world.frame, scores=world.scores, touch=world.touch)


def turn(direction, angle):
    """A ground direction turned by `angle` (radians, around z)."""
    c, s = math.cos(angle), math.sin(angle)
    return Vec(direction.x * c - direction.y * s, direction.x * s + direction.y * c, direction.z)
