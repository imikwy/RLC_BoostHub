"""Tests of the Brain's controllers on synthetic states, with a toy car (test_toysim.py; no game, no processes)."""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import control as K  # noqa: E402
from test_toysim import ToyCar  # noqa: E402
from vec import Vec  # noqa: E402

DT = 1.0 / 120.0


def run(toy, fn, seconds, stop=None):
    for _ in range(int(seconds * 120)):
        toy.step(fn(toy.car()))
        if stop is not None and stop(toy):
            return True
    return False


class Ground(unittest.TestCase):
    def test_drive_reaches_a_point_behind_and_to_the_side(self):
        toy = ToyCar(0.0, -3000.0, yaw=0.0, speed=500.0)
        target = Vec(-1500.0, 1500.0, 0.0)
        ok = run(toy, lambda c: K.drive(c, target, 2000.0, powerslide=True), 6.0,
                 stop=lambda t: t.pos.dist2d(target) < 150.0)
        self.assertTrue(ok, f"ended at {toy.pos}")

    def test_speed_is_held_without_boost_for_small_gaps(self):
        toy = ToyCar(0.0, 0.0, yaw=math.pi / 2, speed=300.0, boost=50.0)
        far = Vec(0.0, 100000.0, 0.0)
        boosted = []
        def ctl(c):
            out = K.drive(c, far, 1000.0)
            boosted.append(out.boost)
            return out
        run(toy, ctl, 3.0)
        self.assertAlmostEqual(toy.vel.length(), 1000.0, delta=90.0)
        self.assertFalse(any(boosted[200:]), "no boost to hold a throttle speed")
        self.assertEqual(toy.boost, 50.0)

    def test_arrive_is_about_on_time(self):
        for t_goal in (1.6, 2.5, 3.5):
            toy = ToyCar(0.0, 0.0, yaw=math.pi / 2, speed=300.0, boost=100.0)
            target = Vec(0.0, 2500.0, 0.0)
            start = toy.t
            def ctl(c):
                return K.arrive(c, target, t_goal - (toy.t - start))
            run(toy, ctl, 6.0, stop=lambda t: t.pos.y >= target.y - 140.0)
            self.assertAlmostEqual(toy.t - start, t_goal, delta=0.4, msg=f"aimed at {t_goal}s")

    def test_a_sequence_runs_its_steps_and_ends(self):
        s = K.dodge((1.0, 0.0), jump_time=0.08)
        car = ToyCar().car()
        presses = [s.tick(car) for _ in range(120)]
        self.assertTrue(presses[0].jump)
        self.assertFalse(presses[int(0.1 * 120)].jump, "released between the two presses")
        second = presses[int(0.17 * 120)]
        self.assertTrue(second.jump)
        self.assertEqual(second.pitch, -1.0, "forward flip: nose down")
        self.assertTrue(s.done)
        hf = K.half_flip()
        steps = [hf.tick(car) for _ in range(30)]
        self.assertTrue(any(x.jump and x.pitch == 1.0 for x in steps), "a back-flip")
        # that it ends turned round and on its wheels: scripts/brain-drills/test_drills.py, on a car that flips


class Air(unittest.TestCase):
    def settle(self, toy, forward, up=None, seconds=1.5):
        air = K.AirControl()
        errs = []
        for _ in range(int(seconds * 120)):
            c = air.tick(toy.car(), forward, up)
            toy.step(c)
            errs.append(air.errors(toy.car(), forward, up))
        return errs

    def test_nose_up_settles_without_swinging(self):
        toy = ToyCar(z=800.0)
        toy.on_ground = False
        want = Vec(math.cos(0.8), 0.0, math.sin(0.8))
        errs = self.settle(toy, want)
        self.assertLess(abs(errs[-1][0]), 0.05)
        self.assertLess(max(-e[0] for e in errs), 0.25, "no big overshoot")

    def test_yaw_to_the_right_and_left(self):
        for sign in (1.0, -1.0):
            toy = ToyCar(z=800.0)
            toy.on_ground = False
            want = Vec(math.cos(1.0), sign * math.sin(1.0), 0.0)
            errs = self.settle(toy, want)
            self.assertLess(abs(errs[-1][1]), 0.05)

    def test_roll_upright(self):
        toy = ToyCar(z=800.0, roll=1.2)
        toy.on_ground = False
        errs = self.settle(toy, Vec(1.0, 0.0, 0.0), Vec(0.0, 0.0, 1.0))
        self.assertLess(abs(errs[-1][2]), 0.05)
        self.assertLess(abs(toy.rot[2]), 0.06)

    def test_an_aerial_gets_to_the_ball(self):
        toy = ToyCar(0.0, 0.0, yaw=math.pi / 2, speed=1000.0, boost=100.0)
        target = Vec(0.0, 1900.0, 950.0)
        t_hit = 1.9
        air = K.AirControl()
        launched = None
        best = 1e9
        for i in range(int(2.4 * 120)):
            t = i * DT
            car = toy.car()
            left = t_hit - t
            if launched is None and car.on_ground:
                if K.launch_ready(car, target, left):
                    launched = t
                c = K.drive(car, Vec(0.0, 1900.0, 0.0), 1200.0, boost_ok=False)
                if launched is not None:
                    c.jump = True
            else:
                c = K.aerial(car, target, left, air)
                if launched is not None and t - launched < 0.2:
                    c.jump = True
            toy.step(c)
            if abs(left) < 0.15:
                best = min(best, toy.pos.dist(target))
        self.assertIsNotNone(launched, "took off")
        self.assertLess(best, 250.0, "met the ball's point about on time")

    def test_recovery_waits_for_the_reaction_then_lands_wheels_down(self):
        toy = ToyCar(z=900.0, roll=2.0, pitch=0.6)
        toy.on_ground = False
        air = K.AirControl()
        first = K.recover(toy.car(), air, 0.05, 0.2)
        self.assertEqual((first.pitch, first.yaw, first.roll), (0.0, 0.0, 0.0), "not yet: the tier's reaction")
        for i in range(int(1.2 * 120)):
            toy.step(K.recover(toy.car(), air, 0.3 + i * DT, 0.2))
            if toy.on_ground:
                break
        car = toy.car()
        self.assertGreater(car.ori.up.z, 0.9, "upright")


if __name__ == "__main__":
    unittest.main()
