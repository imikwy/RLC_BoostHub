"""human.py: weaker bots shaped like weaker people."""

import unittest

import human as H

GROUND = (0.0, -2000.0, 17.0, 0.0, 0.0, 0.0, True)


def want(**kw):
    c = {"throttle": 1.0, "steer": 0.0, "pitch": 0.0, "yaw": 0.0, "roll": 0.0, "jump": False, "boost": False,
         "handbrake": False, "use_item": False}
    c.update(kw)
    return c


class HumanTest(unittest.TestCase):
    def test_champion_and_up_change_nothing(self):
        for rank in (None, 15, 18, 21):
            s = H.Shaper(H.Profile(rank))
            w = want(jump=True, boost=True)
            self.assertIs(s.controls(w, GROUND, (0.0, -1800.0, 1500.0), 10.0, False), w)

    def test_ranks_get_stronger_upwards(self):
        gold, dia = H.Profile(7), H.Profile(13)
        self.assertLess(gold.aerial, dia.aerial)
        self.assertGreater(gold.delay, dia.delay)
        self.assertGreater(gold.aim, dia.aim)
        self.assertGreater(gold.boost_drop, dia.boost_drop)

    def test_reaction_comes_later(self):
        p = H.Profile(7)
        s = H.Shaper(p, seed=1)
        ball = (3000.0, 3000.0, 93.0)
        outs = [s.controls(want(steer=0.0), GROUND, ball, 10.0 + i / 120.0, False) for i in range(p.delay)]
        # the bot turns hard now: it shows only after the reaction time
        first = s.controls(want(steer=1.0), GROUND, ball, 10.5, False)
        self.assertEqual(first["steer"], 0.0)
        for i in range(p.delay):
            last = s.controls(want(steer=1.0), GROUND, ball, 10.5 + i / 120.0, False)
        self.assertEqual(last["steer"], 1.0)
        self.assertEqual(len(outs), p.delay)

    def test_a_bot_that_is_late_already_gets_no_second_reaction(self):
        full = H.Profile(8).delay
        self.assertEqual(H.Profile(8, 41).delay, 0)
        self.assertEqual(H.Profile(8, full - 5).delay, 5)          # only filled up to the rank's
        self.assertEqual(H.profile_of({"human": {"rank": 8, "own": 41}}).delay, 0)
        self.assertEqual(H.profile_of({"human": {"rank": 8}}).delay, full)
        s = H.Shaper(H.Profile(8, 41), seed=1)
        ball = (3000.0, 3000.0, 93.0)
        s.controls(want(steer=0.0), GROUND, ball, 10.0, False)
        self.assertEqual(s.controls(want(steer=1.0), GROUND, ball, 10.01, False)["steer"], 1.0)
        # the rest of the rank stays
        self.assertEqual(H.Profile(8, 41).aerial, H.Profile(8).aerial)

    def test_no_jump_for_a_ball_too_high(self):
        p = H.Profile(7)              # Gold II: about 470 uu
        s = H.Shaper(p, seed=2)
        low = (0.0, -1500.0, 92.75 + 300.0)
        high = (0.0, -1500.0, 92.75 + 1200.0)
        for _ in range(p.delay + 1):
            out = s.controls(want(jump=True), GROUND, high, 20.0, False)
        self.assertFalse(out["jump"])
        s2 = H.Shaper(p, seed=2)
        for _ in range(p.delay + 1):
            out = s2.controls(want(jump=True), GROUND, low, 20.0, False)
        self.assertTrue(out["jump"])

    def test_touches_wander_and_boost_is_let_go_far_away(self):
        p = H.Profile(3)
        s = H.Shaper(p, seed=3)
        near = (0.0, -1800.0, 93.0)
        steers = set()
        for i in range(400):
            out = s.controls(want(steer=0.0), GROUND, near, 30.0 + i / 120.0, False)
            steers.add(round(out["steer"], 3))
        self.assertGreater(len(steers), 2)
        self.assertTrue(all(abs(v) <= p.aim + 1e-9 for v in steers))
        fast = (0.0, -4000.0, 17.0, 0.0, 2250.0, 0.0, True)
        far = (0.0, 3000.0, 93.0)
        s2 = H.Shaper(p, seed=4)
        dropped = 0
        for i in range(1200):
            out = s2.controls(want(boost=True), fast, far, 40.0 + i / 120.0, False)
            dropped += 0 if out["boost"] else 1
        self.assertGreater(dropped, 0)
        self.assertLess(dropped, 1200)

    def test_kickoff_is_the_bots_own_after_the_late_start(self):
        # no reaction delay and no wander in a kickoff: the bot's kickoff as it is, once the late start is over
        s = H.Shaper(H.Profile(0), seed=5)
        first = want(throttle=1.0, boost=True, steer=0.3)
        s.controls(first, GROUND, (0.0, 0.0, 93.0), 0.0, True)
        flip = want(throttle=1.0, boost=True, jump=True, pitch=-1.0)
        self.assertEqual(s.controls(flip, GROUND, (0.0, 200.0, 93.0), 5.0, True), flip)
        # after the kickoff the queue starts fresh: nothing from the kickoff comes back late
        after = want(throttle=-1.0)
        out = s.controls(after, GROUND, (3000.0, 3000.0, 93.0), 6.0, False)
        self.assertEqual(out["throttle"], -1.0)

    def test_kickoff_starts_later_and_landing_is_slow(self):
        p = H.Profile(0)
        s = H.Shaper(p, seed=5)
        out = s.controls(want(throttle=1.0, boost=True), GROUND, (0.0, 0.0, 93.0), 0.0, True)
        self.assertEqual(out["throttle"], 0.0)
        self.assertFalse(out["boost"])
        # in the air for a while, then landed: no full throttle for a moment
        s2 = H.Shaper(p, seed=6)
        air = (0.0, 0.0, 300.0, 0.0, 0.0, 0.0, False)
        for i in range(p.delay + 60):
            s2.controls(want(), air, (2000.0, 2000.0, 93.0), 50.0 + i / 120.0, False)
        out = s2.controls(want(throttle=1.0, boost=True), GROUND, (2000.0, 2000.0, 93.0), 51.0, False)
        self.assertLessEqual(out["throttle"], 0.5)

    def test_profile_from_the_spec(self):
        self.assertTrue(H.profile_of({"human": {"rank": 9}}).on)
        self.assertFalse(H.profile_of({"human": {"rank": 16}}).on)
        self.assertFalse(H.profile_of({}).on)
        self.assertFalse(H.profile_of({"human": {"rank": "x"}}).on)


if __name__ == "__main__":
    unittest.main()
