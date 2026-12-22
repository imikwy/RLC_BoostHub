"""BoostHub Brain, tests: which touch of the ball it goes for (hit.py). No game, no server."""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hit as H
from vec import BALL_RADIUS, FIELD_Y, Vec, their_goal
from world import Ball, Car, World

UP = math.pi / 2


def car(x=0.0, y=-2000.0, yaw=UP, speed=1000.0, boost=50.0, z=17.0, vz=0.0, ground=True):
    return Car(0, 0, pos=Vec(x, y, z), vel=Vec(math.cos(yaw) * speed, math.sin(yaw) * speed, vz), rot=(0.0, yaw, 0.0),
               boost=boost, on_ground=ground)


def world(me, x=0.0, y=0.0, vel=None):
    return World(time=0.0, cars=[me], ball=Ball(Vec(x, y, BALL_RADIUS), vel or Vec()))


def goalwards(s):
    return (their_goal(0) - s.pos).flat().normal()


def shoot(me, w, **kw):
    return H.best_hit(me, w, "SHOOT", 0, goalwards, **kw)


class Way(unittest.TestCase):
    def test_straight_ahead_is_quicker_than_behind(self):
        me = car(0.0, 0.0)
        ahead, ang, _ = H.way(me, 0.0, 2000.0)
        self.assertLess(ahead, H.way(me, 0.0, -2000.0)[0])
        self.assertAlmostEqual(ang, UP, places=2)

    def test_both_sides_are_the_same(self):
        me = car(0.0, 0.0)
        left, right = H.way(me, -900.0, 900.0), H.way(me, 900.0, 900.0)
        self.assertAlmostEqual(left[0], right[0], places=6)
        self.assertAlmostEqual(left[1] - UP, UP - right[1], places=6)

    def test_a_car_in_the_air_starts_where_it_lands(self):
        x, y, fx, fy, v, t = H.start(car(0.0, 0.0, yaw=0.0, speed=1000.0, z=320.0, ground=False))
        self.assertGreater(t, 0.5)
        self.assertAlmostEqual(x, 1000.0 * t, delta=1.0)
        self.assertEqual((round(y), round(fx), round(fy), round(v)), (0, 1, 0, 1000))


class Route(unittest.TestCase):
    def test_a_way_round_the_ball_takes_longer(self):
        me, ball = car(0.0, 600.0, yaw=-UP, speed=600.0), Vec(0.0, 0.0, BALL_RADIUS)
        free = H.route(me, 0.0, -H.REACH, UP)
        self.assertGreaterEqual(H.route(me, 0.0, -H.REACH, UP, None, ball)[0], free[0])

    def test_straight_onto_the_line_needs_no_turn(self):
        r = H.route(car(0.0, -2000.0), 0.0, -H.REACH, UP)
        self.assertEqual(r[2], 0.0)


class Touch(unittest.TestCase):
    def test_a_ball_met_in_the_middle_goes_where_the_car_goes(self):
        out = H.after(Vec(), UP, 1400.0, 0.0)
        self.assertAlmostEqual(out.x, 0.0, places=3)
        self.assertGreater(out.y, 1400.0)

    def test_the_side_of_the_nose_turns_it(self):
        # e > 0: the ball is to the right of the nose's middle and goes further right (heading +y: towards -x)
        right, left = H.after(Vec(), UP, 1400.0, 60.0), H.after(Vec(), UP, 1400.0, -60.0)
        self.assertLess(right.x, -50.0)
        self.assertAlmostEqual(right.x, -left.x, places=3)

    def test_a_ball_running_away_is_not_touched(self):
        self.assertIsNone(H.after(Vec(0.0, 2500.0, 0.0), UP, 1000.0, 0.0))

    def test_into_the_goal_or_beside_it(self):
        t, off = H.into(Vec(0.0, 3000.0, 93.0), Vec(0.0, 2000.0, 0.0), 1.0)
        self.assertAlmostEqual(t, (FIELD_Y - 3000.0) / 2000.0, places=3)
        self.assertEqual(off, 0.0)
        self.assertGreater(H.into(Vec(3000.0, 3000.0, 93.0), Vec(0.0, 2000.0, 0.0), 1.0)[1], 1000.0)
        self.assertIsNone(H.into(Vec(0.0, 3000.0, 93.0), Vec(0.0, -2000.0, 0.0), 1.0))

    def test_towards_our_goal_costs_most(self):
        p, want = Vec(0.0, -2000.0, 93.0), Vec(0.0, 1.0, 0.0)
        for kind in ("SHOOT", "CLEAR", "CHALLENGE", "PASS"):
            good = H.cost_of(kind, p, Vec(0.0, 1800.0, 0.0), 0, want)
            own = H.cost_of(kind, p, Vec(0.0, -1800.0, 0.0), 0, want)
            self.assertGreater(own, good + 5.0, kind)


class Best(unittest.TestCase):
    def test_a_ball_ahead_is_shot_straight_in(self):
        me = car(0.0, 1000.0)
        h = shoot(me, world(me, 0.0, 3000.0))
        self.assertGreaterEqual(h.slack, 0.0)
        self.assertGreater(h.out.y, 1000.0)
        self.assertEqual(H.into(h.ball, h.out, 1.0)[1], 0.0)

    def test_it_never_picks_an_own_goal_when_there_is_time(self):
        for x, y, yaw in ((0.0, -1500.0, -UP), (900.0, -2600.0, math.pi), (-700.0, -3000.0, 0.0)):
            me = car(x, y, yaw=yaw, speed=700.0)
            h = shoot(me, world(me, 0.0, -2800.0))
            own = H.into(h.ball, h.out, -1.0) if h.out is not None else None
            self.assertFalse(own is not None and own[1] < 250.0, f"from {x, y}")

    def test_an_opponent_on_the_way_makes_it_hurry(self):
        me = car(1200.0, 1500.0, yaw=math.pi)
        w = world(me, 0.0, 1500.0)
        self.assertLessEqual(shoot(me, w, rival=0.8).t, shoot(me, w).t)

    def test_long_on_it_without_a_touch_no_more_wide_ways(self):
        me = car(400.0, 1100.0, yaw=math.pi, speed=500.0)
        w = world(me, 0.0, 1000.0)
        self.assertFalse(shoot(me, w, waited=H.IMPATIENT + 0.1).wide)

    def test_with_time_it_goes_round_instead_of_pushing_the_ball_back(self):
        """Behind a ball that rolls away towards our half, the known path too short to get round it in time."""
        me = car(-3765.0, 2222.0, yaw=-1.0, speed=600.0, boost=0.0)
        w = world(me, -3665.0, 2090.0, Vec(197.0, -415.0, 0.0))
        h = shoot(me, w, rival=6.5)
        self.assertTrue(h.wide)
        self.assertGreater(h.out.y, 0.0)

    def test_where_the_car_is_at_the_touch(self):
        me = car(0.0, 1000.0)
        h = shoot(me, world(me, 0.0, 3000.0))
        self.assertAlmostEqual(math.hypot(h.spot.x - h.ball.x, h.spot.y - h.ball.y), math.hypot(H.REACH, h.e), places=3)
        self.assertLess(H.time_to(me, h), h.t + 0.1)


if __name__ == "__main__":
    unittest.main()
