"""Tests of the Brain's travel times and meeting points (motion.py): plain numbers, no game."""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import motion as M  # noqa: E402
from vec import BALL_RADIUS, MAX_SPEED, Vec, speed_for, turn_radius  # noqa: E402
from world import Ball, Car, World  # noqa: E402

UP, DOWN = math.pi / 2, -math.pi / 2
FORWARD = Vec(0.0, 1.0, 0.0)


def car(x=0.0, y=0.0, yaw=UP, speed=0.0, boost=50.0):
    return Car(0, 0, pos=Vec(x, y, 17.0), vel=Vec(math.cos(yaw) * speed, math.sin(yaw) * speed, 0.0),
               rot=(0.0, yaw, 0.0), boost=boost)


class Ground(unittest.TestCase):
    def test_speed_for_is_turn_radius_the_other_way_round(self):
        for v in (200.0, 700.0, 1300.0, 1900.0):
            self.assertAlmostEqual(speed_for(turn_radius(v)), v, delta=1.0)
        self.assertEqual(speed_for(5000.0), MAX_SPEED)

    def test_drive_time(self):
        self.assertEqual(M.drive_time(0.0, 500.0, 50.0), 0.0)
        self.assertLess(M.drive_time(3000.0, 0.0, 100.0), M.drive_time(3000.0, 0.0, 0.0), "boost helps")
        self.assertLess(M.drive_time(3000.0, 1400.0, 0.0), M.drive_time(3000.0, 0.0, 0.0), "so does speed")
        self.assertAlmostEqual(M.drive_time(2300.0, MAX_SPEED, 0.0), 1.0, delta=0.05)

    def test_a_car_on_the_line_drives_straight_at_the_ball(self):
        ball = Vec(0.0, 2000.0, BALL_RADIUS)
        aim, way = M.approach(car(), ball, FORWARD)
        self.assertAlmostEqual(aim.y, 2000.0 - M.CONTACT)
        self.assertAlmostEqual(way, 2000.0 - M.CONTACT)

    def test_too_close_to_turn_onto_the_line_takes_a_new_run_up(self):
        ball = Vec(0.0, 1000.0, BALL_RADIUS)
        for me in (car(x=200.0, y=900.0, speed=500.0),                     # beside the ball
                   car(y=750.0, yaw=DOWN, speed=300.0)):                   # behind it, but facing away
            aim, way = M.approach(me, ball, FORWARD)
            self.assertLess(aim.y, 1000.0 - M.RUN_UP, "back first")
            self.assertGreater(way, M.RUN_UP)
            self.assertGreater(M.strike_time(me, ball, FORWARD), 0.6, "and the plan knows that it takes time")

    def test_first_strike(self):
        w = World(time=5.0, cars=[car()], ball=Ball(Vec(0.0, 1500.0, BALL_RADIUS)))
        m = M.first_strike(w.cars[0], w, lambda s: FORWARD)
        self.assertGreaterEqual(m.slack, 0.0)
        self.assertAlmostEqual(m.t - 5.0, M.strike_time(w.cars[0], m.pos, FORWARD), delta=0.1)
        late = M.first_strike(w.cars[0], w, lambda s: FORWARD, until=5.3)
        self.assertLess(late.slack, 0.0, "nothing in time: the least late one, and it says so")


class Air(unittest.TestCase):
    def test_air_slack(self):
        me = Car(0, 0, pos=Vec(0.0, 0.0, 500.0), vel=Vec(0.0, 500.0, 300.0), rot=(0.8, UP, 0.0), boost=60.0,
                 on_ground=False)
        near, far = Vec(0.0, 700.0, 800.0), Vec(0.0, 3500.0, 1800.0)
        self.assertGreater(M.air_slack(me, near, 1.0), 0.0)
        self.assertLess(M.air_slack(me, far, 1.0), 0.0)
        me.boost = 0.0
        self.assertLess(M.air_slack(me, near, 1.0), 0.0, "not without boost")


if __name__ == "__main__":
    unittest.main()
