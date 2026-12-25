"""Bots (BoostHub): weaker bots that play like weaker people, as pure logic (test_human.py).

The hub makes a weak bot by holding a strong one back: pauses and freezes (the car keeps its controls, or
does nothing, for a moment). Testers at Gold and Platinum found that unreal: the bots either stood about
("dumb") or, set higher, were still too good. People at those ranks do not freeze. They react later, rarely go
up for high balls, hit the ball less cleanly, waste or save boost at the wrong time and recover slowly.

This module shapes a bot's controls like that, by the rank it should play at (Bronze I .. Champion: from
Champion up nothing changes):

  reaction   what the bot wants comes a little later (people react in 200-300 ms, the bot in one frame);
             a bot that already sees the play that late by its strength gets nothing on top
  aerials    no jump for a ball higher than the rank goes for (Gold: about 500 uu, Diamond: 1000), and no
             boosting up into one in the air
  touches    the steering wanders a little in the last moment before a touch (the ball goes off its line)
  boost      at full speed far from the ball, the boost is let go now and then (people do not ride it all)
  recovery   after landing, a short moment before full throttle again
  kickoff    a later start (no instant reaction to the countdown)

Every effect is a nudge on the bot's own decision: where it drives and what it wants stays the bot's, so it
still rotates, defends and shoots like a sensible player of that rank, only less sharply.

Deterministic for the same seed and frame (the tests), random enough in a match.
"""

import math
import random

# per rank (bot-tuning presets: 0 Bronze I .. 21 Supersonic Legend); from Champion I (15) up nothing changes
CHAMPION = 15

# the highest ball a rank goes up for (uu above the ground, the ball's centre)
AERIAL = [220, 240, 260, 300, 330, 360, 420, 470, 520, 600, 680, 760, 880, 980, 1100]
# reaction, in controller messages (120 a second): about 280 ms at Bronze, 90 ms at Diamond III
DELAY = [34, 32, 30, 28, 26, 24, 22, 20, 18, 17, 16, 14, 13, 12, 11]

NEAR_BALL = 420.0          # uu: "about to touch"
FAR_BALL = 2200.0          # uu: "far from the ball"
SUPERSONIC = 2150.0
LANDED_MS = 260.0          # the slow recovery after a landing, at the weakest (shorter higher up)
KICKOFF_MS = 320.0         # the latest start at the weakest


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


class Profile:
    """What a rank does differently. `rank`: 0..21; None or >= CHAMPION: nothing. `own_delay`: the ticks the bot
    already sees the play late by its strength; the rank's reaction is only filled up from there, never added twice."""

    def __init__(self, rank, own_delay=0):
        r = None if rank is None else int(rank)
        self.on = r is not None and 0 <= r < CHAMPION
        r = r if self.on else CHAMPION - 1
        self.rank = r
        self.weak = (CHAMPION - r) / CHAMPION          # 1 at Bronze I .. ~0.07 at Diamond III
        self.aerial = AERIAL[r]
        self.delay = max(0, DELAY[r] - max(0, int(own_delay)))
        self.aim = 0.12 + 0.33 * self.weak              # steering wander before a touch (max)
        self.boost_drop = 0.08 + 0.45 * self.weak       # share of decisions that let the boost go
        self.landed_ms = LANDED_MS * self.weak
        self.kickoff_ms = KICKOFF_MS * self.weak


class Shaper:
    """One car's shaping. `controls(...)` is called for every controller message of the bot."""

    def __init__(self, profile, seed=0):
        self.p = profile
        self.rng = random.Random(seed)
        self.queue = []            # the bot's last wishes (the reaction)
        self.air_since = None      # in the air since (game seconds)
        self.landed_at = -10.0
        self.kickoff_start = None
        self.kickoff_wait = 0.0
        self.boost_off_until = -1.0
        self.wander = 0.0
        self.wander_at = -1.0

    def controls(self, wanted, me, ball, now, kickoff):
        """`wanted`: the bot's controls (dict); `me`: (x, y, z, vx, vy, vz, grounded); `ball`: (x, y, z);
        `now`: game seconds; `kickoff`: the countdown or the kickoff is on. Returns the controls to use."""
        p = self.p
        if not p.on:
            return wanted
        # the reaction: what the bot wants now is done `delay` messages later
        self.queue.append(dict(wanted))
        if len(self.queue) > p.delay:
            out = self.queue.pop(0)
        else:
            out = dict(self.queue[0])
        x, y, z, vx, vy, vz, grounded = me
        bx, by, bz = ball
        dist = math.hypot(bx - x, by - y)
        speed = math.hypot(vx, vy)

        # the kickoff: a later start, then the bot's own kickoff as it is (no reaction delay, no wander: the bot's
        # kickoff is a practised move, and shaped it missed the ball); the queue starts fresh after it
        if kickoff:
            if self.kickoff_start is None:
                self.kickoff_start = now
                self.kickoff_wait = self.rng.uniform(0.25, 1.0) * p.kickoff_ms / 1000.0
            self.queue.clear()
            if now - self.kickoff_start < self.kickoff_wait:
                held = dict(wanted)
                held["throttle"], held["boost"], held["jump"] = 0.0, False, False
                return held
            return dict(wanted)
        self.kickoff_start = None

        # the air: landing makes a slow moment after it
        if not grounded:
            if self.air_since is None:
                self.air_since = now
        elif self.air_since is not None:
            if now - self.air_since > 0.35:
                self.landed_at = now
            self.air_since = None
        if grounded and now - self.landed_at < p.landed_ms / 1000.0:
            out["throttle"] = clamp(out.get("throttle", 0.0), -0.5, 0.5)
            out["boost"] = False

        # high balls: no jump for them, no boosting up into them
        ball_high = bz - 92.75 > p.aerial
        if ball_high and dist < 1800.0:
            if grounded and out.get("jump"):
                out["jump"] = False
            if not grounded and vz > 0.0 and z > p.aerial * 0.6:
                out["boost"] = False

        # the touch: the steering wanders a little in the last moment (redrawn every 0.25 s)
        if dist < NEAR_BALL:
            if now - self.wander_at > 0.25:
                self.wander_at = now
                self.wander = self.rng.uniform(-p.aim, p.aim)
            out["steer"] = clamp(out.get("steer", 0.0) + self.wander, -1.0, 1.0)

        # boost: at top speed far from the ball, now and then let go (decided every half second)
        if out.get("boost") and speed > SUPERSONIC and dist > FAR_BALL:
            if now >= self.boost_off_until + 0.5:
                if self.rng.random() < p.boost_drop:
                    self.boost_off_until = now + 0.5
            if now < self.boost_off_until:
                out["boost"] = False
        return out


def profile_of(spec):
    """The shaping a bot's spec asks for ({"human": {"rank": 7, "own": 41}}), or a profile that changes nothing."""
    h = (spec or {}).get("human") or {}
    rank = h.get("rank")
    try:
        return Profile(None if rank is None else int(rank), h.get("own") or 0)
    except (TypeError, ValueError):
        return Profile(None)
