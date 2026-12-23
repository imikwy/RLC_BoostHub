"""Tests: the drills' physics behave like the published numbers, and the brain's actions work on them.

A small number of situations each (fixed ones, always the same), with limits well below what drills.py measures: this
catches a broken action, drills.py measures how good it is. Run by test/bot-tuning.test.js.
"""

import math
import os
import sys
import unittest
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import drills  # noqa: E402
import match  # noqa: E402
from physics import BRAIN, SimBall, SimCar  # noqa: E402

import control as K  # noqa: E402
from vec import Vec  # noqa: E402

UP = math.pi / 2


class Physics(unittest.TestCase):
    def test_a_car_accelerates_and_jumps(self):
        c = SimCar(Vec(0.0, -4000.0, 17.0), UP, 0.0, 100.0)
        t = 0
        while c.vel.length() < 2290.0 and t < 400:
            c.step(K.Controls(throttle=1.0, boost=True))
            t += 1
        self.assertAlmostEqual(t / 120.0, 1.68, delta=0.15)
        c, top = SimCar(Vec(0.0, 0.0, 17.0), UP, 0.0, 0.0), 0.0
        for i in range(220):
            c.step(K.Controls(jump=i < 24))
            top = max(top, c.pos.z)
        self.assertAlmostEqual(top - 17.0, 216.0, delta=30.0)
        self.assertTrue(c.on_ground)

    def test_the_ball_bounces_and_scores(self):
        b = SimBall(Vec(0.0, 0.0, 1000.0))
        zs = []
        for _ in range(360):
            b.step()
            zs.append(b.pos.z)
        low = zs.index(min(zs[:200]))
        self.assertAlmostEqual(max(zs[low:]), 400.0, delta=60.0)
        b = SimBall(Vec(0.0, 4500.0, 93.0), Vec(0.0, 2000.0, 0.0))
        self.assertIn(0, [b.step() for _ in range(120)], "a goal for team 0")


class Flips(unittest.TestCase):
    def ends(self, seq, speed):
        c = SimCar(Vec(0.0, 0.0, 17.0), UP, speed, 50.0)
        for _ in range(240):
            if seq.done:
                break
            c.step(seq.tick(c.car()))
        for _ in range(12):
            c.step(K.Controls(throttle=1.0))
        self.assertTrue(c.on_ground, "on its wheels")
        return c.rot()[1]

    def test_the_half_flip_ends_turned_round_on_its_wheels(self):
        yaw = self.ends(K.half_flip(), -300.0)
        self.assertLess(math.cos(yaw - UP), -0.8)

    def test_the_speed_flip_ends_going_on_on_its_wheels(self):
        for right in (True, False):
            self.assertGreater(math.cos(self.ends(K.diagonal_flip(right), 900.0) - UP), 0.8)


class Actions(unittest.TestCase):
    def rate(self, drill, key, n=24):
        rows = [drills.situation(drill, i, "Champion_1") for i in range(n)]
        have = [r[key] for r in rows if r.get(key) is not None]
        return sum(have) / len(have)

    def test_strikes(self):
        self.assertGreater(self.rate("shoot", "touch"), 0.8)
        self.assertGreater(self.rate("clear", "touch"), 0.75)
        self.assertGreater(self.rate("save", "saved when in reach"), 0.7)

    def test_challenge_and_aerial(self):
        self.assertGreater(self.rate("challenge", "there first"), 0.8)
        self.assertGreater(self.rate("aerial", "hit in the air"), 0.6)


class TeamPlay(unittest.TestCase):
    """A yardstick for how a team plays: 2v2 of Diamond I bots, the mean of eight times 40 seconds (one alone says
    little). The owner's playtest of the first version: the bots waited in their own half and let the ball roll. The
    limits sit between the version before December 22 (the ball slow in midfield 16 to 20% of the time) and this one
    (8 to 15%). Touches a minute say less: 16 to 20 before, 21 to 23 while many of them went anywhere, 18.5 to 19.5
    since the bots choose which way the ball goes (hit.py) and hit it harder."""

    def test_the_bots_go_for_the_ball(self):
        jobs = [((BRAIN, BRAIN), ("Diamond_1", "Diamond_1"), 2, 40.0, seed) for seed in range(8)]
        with ProcessPoolExecutor(4) as pool:
            runs = list(pool.map(match.play, jobs))
        self.assertEqual([r["errors"] for r in runs], [[]] * 8)
        live = sum(r["live"] for r in runs)
        self.assertGreater(sum(sum(r["touches"]) for r in runs) / live * 7200.0, 17.5, "touches a minute")
        self.assertLess(sum(r["own_half"] for r in runs) / live, 0.73, "not camping in the own half")
        self.assertLess(sum(r["slow"] for r in runs) / live, 0.15, "the ball does not lie around")
        self.assertLess(sum(r["alone"] for r in runs) / live, 0.04, "somebody goes for a free ball")


if __name__ == "__main__":
    unittest.main()
