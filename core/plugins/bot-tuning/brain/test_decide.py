"""Tests of the Brain's decision engine (no game, no rlbot, no processes):

    <hub>\\resources\\python\\python.exe -m unittest discover -s core/plugins/bot-tuning/brain -p "test_*.py"
"""

import json
import math
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import actions as A  # noqa: E402
import blackboard as B  # noqa: E402
import comms  # noqa: E402
from decide import Brain, softmax_pick  # noqa: E402
from perceive import AimNoise, ReactionBuffer, turn  # noqa: E402
from profile import Profile, tier_row, tiers  # noqa: E402
from vec import BALL_RADIUS, Vec  # noqa: E402
from world import Ball, Car, Pad, World  # noqa: E402

UP = math.pi / 2       # heading +y: team 0 attacks +y
DOWN = -math.pi / 2


def car(index, team=0, x=0.0, y=0.0, z=17.0, yaw=UP, speed=0.0, boost=50.0, bot=True, **kw):
    return Car(index, team, pos=Vec(x, y, z), vel=Vec(math.cos(yaw) * speed, math.sin(yaw) * speed, 0.0),
               rot=(0.0, yaw, 0.0), boost=boost, bot=bot, **kw)


def world(cars, ball=(0.0, 0.0, BALL_RADIUS), vel=(0.0, 0.0, 0.0), t=10.0, pads=(), **kw):
    return World(time=t, cars=cars, ball=Ball(Vec(*ball), Vec(*vel)), pads=pads, **kw)


def profile(rank=13, **traits):
    t = {k: 1.0 for k in ("aggression", "ground_mechanics", "air_mechanics", "boost_greed", "defensive_discipline",
                          "teamplay")}
    t.update(traits)
    return Profile({"rank": rank, "traits": t})


class Softmax(unittest.TestCase):
    def test_high_temperature_picks_the_best_action_less_often(self):
        utils = {"best": 80.0, "good": 60.0, "fair": 45.0}
        def share(T):
            rng = random.Random(7)
            return sum(softmax_pick(utils, T, rng)[0] == "best" for _ in range(4000)) / 4000.0
        low, mid, high = share(0.1), share(0.45), share(1.2)
        self.assertGreater(low, 0.95)
        self.assertGreater(low, mid)
        self.assertGreater(mid, high)
        self.assertLess(high, 0.6, "a Bronze brain often does the second best thing")
        self.assertGreater(high, 0.34, "but the best is still the most likely")

    def test_only_sensible_actions_are_drawn(self):
        utils = {"save": 180.0, "boost": 30.0}
        rng = random.Random(1)
        picks = {softmax_pick(utils, 1.2, rng)[0] for _ in range(2000)}
        self.assertEqual(picks, {"save"}, "far worse actions are outside the window, even at a high temperature")


class Profiles(unittest.TestCase):
    def test_tiers_cover_bronze_to_ssl_and_get_sharper(self):
        rows = tiers()
        self.assertEqual(len(rows), 22)
        self.assertEqual(rows[0]["tier"], "Bronze_1")
        self.assertEqual(rows[-1]["tier"], "Supersonic_Legend")
        for a, b in zip(rows, rows[1:]):
            self.assertGreaterEqual(a["temperature"], b["temperature"])
            self.assertGreaterEqual(a["reaction_delay_ms"], b["reaction_delay_ms"])
            self.assertGreaterEqual(a["aim_noise_radians"], b["aim_noise_radians"])
            self.assertLessEqual(a["aerial_height"], b["aerial_height"])
        d2 = tier_row("Diamond_2")
        self.assertEqual((d2["temperature"], d2["reaction_delay_ms"], d2["aim_noise_radians"]), (0.45, 140, 0.06))

    def test_a_profile_is_read_clamped_and_stable(self):
        raw = {"player_name": "Zen", "difficulty_tier": "Diamond_2", "temperature": 9, "reaction_delay_ms": "x",
               "aim_noise_radians": 0.06, "traits": {"aggression": 1.6, "air_mechanics": 7, "boost_greed": -1}}
        p = Profile(raw)
        self.assertEqual(p.tier, "Diamond_2")
        self.assertEqual(p.temperature, 3.0, "clamped")
        self.assertEqual(p.reaction_delay_ms, 140, "the tier's own when unreadable")
        self.assertEqual(p.traits["aggression"], 1.6)
        self.assertEqual(p.traits["air_mechanics"], 2.0)
        self.assertEqual(p.traits["boost_greed"], 0.0)
        self.assertEqual(p.traits["teamplay"], 1.0)
        q = Profile(json.loads(json.dumps(raw)))
        self.assertEqual((p.temperature, p.traits, p.skills), (q.temperature, q.traits, q.skills))
        self.assertEqual(Profile.load("/nowhere/at/all.json").tier, "Diamond_2")

    def test_traits_scale_their_actions(self):
        t = {"aggression": 1.8, "air_mechanics": 0.4, "boost_greed": 1.0, "defensive_discipline": 2.0}
        self.assertAlmostEqual(A.w_trait(A.CHALLENGE, t), 1.8)
        self.assertAlmostEqual(A.w_trait(A.DEMO_CHASE, t), 1.8)
        self.assertAlmostEqual(A.w_trait(A.AERIAL, t), 0.4)
        self.assertAlmostEqual(A.w_trait(A.ROTATE_BACK, t), 2.0)
        self.assertAlmostEqual(A.w_trait(A.GET_BOOST, t), 1.0)
        for a in A.ACTIONS:
            self.assertTrue(0.0 <= A.w_trait(a, {k: 5.0 for k in t}) <= 2.0)


class Values(unittest.TestCase):
    def test_a_shot_on_our_goal_makes_save_the_top_action(self):
        me = car(0, x=0.0, y=-4300.0)
        w = world([me, car(1, team=1, x=0.0, y=1000.0, yaw=DOWN)], ball=(200.0, -2500.0, BALL_RADIUS),
                  vel=(0.0, -2000.0, 0.0))
        s = A.Situation(w, me, profile())
        self.assertIsNotNone(s.shot)
        scores = {a: A.s_base(a, s) for a in A.ACTIONS}
        self.assertEqual(max(scores, key=scores.get), A.SAVE)

    def test_first_to_a_ball_in_front_of_their_goal_shoots(self):
        me = car(0, x=0.0, y=2500.0, speed=800.0)
        w = world([me, car(1, team=1, x=3000.0, y=-2000.0, yaw=UP)], ball=(0.0, 3200.0, BALL_RADIUS))
        s = A.Situation(w, me, profile())
        scores = {a: A.s_base(a, s) for a in A.ACTIONS}
        self.assertEqual(max(scores, key=scores.get), A.SHOOT)
        self.assertGreater(scores[A.SHOOT], 60.0)

    def test_a_pass_goes_forward_to_the_open_mate_never_backwards(self):
        me = car(0, x=2600.0, y=3000.0, speed=1200.0)
        ball = (2700.0, 3500.0, BALL_RADIUS)
        ahead_human = car(1, x=0.0, y=4000.0, bot=False)
        behind_human = car(1, x=0.0, y=0.0, bot=False)
        opp = car(2, team=1, x=-3000.0, y=-3000.0, yaw=UP)
        fwd = A.s_base(A.PASS, A.Situation(world([me, ahead_human, opp], ball=ball), me, profile()))
        back = A.s_base(A.PASS, A.Situation(world([me, behind_human, opp], ball=ball), me, profile()))
        self.assertGreater(fwd, 40.0)
        self.assertEqual(back, 0.0)

    def test_low_boost_and_a_quiet_moment_make_boost_worth_it(self):
        me = car(0, x=-2500.0, y=-500.0, boost=5.0)
        pad = Pad(3, Vec(-3584.0, 0.0, 73.0), True)
        w = world([me, car(1, x=0.0, y=-200.0), car(2, team=1, x=0.0, y=800.0, yaw=DOWN)], pads=[pad])
        s = A.Situation(w, me, profile())
        self.assertIs(s.pad, pad)
        self.assertGreater(A.s_base(A.GET_BOOST, s), 40.0)
        full = car(0, x=-2500.0, y=-500.0, boost=100.0)
        self.assertEqual(A.s_base(A.GET_BOOST, A.Situation(world([full], pads=[pad]), full, profile())), 0.0)


def aerial_world(boost, t=10.0, opp_y=-3000.0, me_y=1000.0):
    me = car(0, x=0.0, y=me_y, boost=boost, speed=900.0)
    opp = car(1, team=1, x=0.0, y=opp_y, yaw=DOWN if opp_y < 0 else UP)
    # a ball hanging high in front of me: slowly falling from 1100
    return world([me, opp], ball=(0.0, 2400.0, 1100.0), vel=(0.0, 0.0, 250.0), t=t)


class Continuity(unittest.TestCase):
    def brain(self, **kw):
        b = Brain(0, profile(rank=17, air_mechanics=2.0, **kw), seed=3)
        return b

    def test_an_aerial_is_kept_while_feasible_and_dropped_when_boost_runs_out(self):
        b = self.brain()
        w = aerial_world(boost=100.0)
        s = A.Situation(w, w.car(0), b.profile)
        self.assertGreater(A.s_base(A.AERIAL, s), 30.0, "an aerial is worth something here")
        # commit to it (as if drawn) and run a second of evaluations: C stays at 1
        b.step(w)
        b._choose(s, {A.AERIAL: 100.0}, w.time, "test")
        self.assertEqual(b.current.action, A.AERIAL)
        for i in range(1, 15):
            c = b.step(aerial_world(boost=100.0, t=10.0 + i * 0.05))
            self.assertEqual(c.action, A.AERIAL)
            self.assertEqual(c.c, 1.0)
        # the boost is gone: C decays and the aerial is abandoned, then the brain chooses again
        dropped = None
        for i in range(15, 40):
            c = b.step(aerial_world(boost=0.0, t=10.0 + i * 0.05))
            if c.action != A.AERIAL:
                dropped = i
                break
        self.assertIsNotNone(dropped, "the aerial was given up")
        self.assertLess(dropped, 25, "within half a second")

    def test_an_opponent_first_at_the_intercept_ends_the_aerial(self):
        b = self.brain()
        w = aerial_world(boost=100.0)
        b.step(w)
        b._choose(A.Situation(w, w.car(0), b.profile), {A.AERIAL: 100.0}, w.time, "test")
        gone = False
        for i in range(1, 30):
            c = b.step(aerial_world(boost=100.0, t=10.0 + i * 0.05, opp_y=2400.0, me_y=200.0))
            if c.action != A.AERIAL:
                gone = True
                break
        self.assertTrue(gone)

    def test_positional_actions_hold_no_lock_and_are_left_at_once(self):
        b = Brain(0, profile(), seed=5)
        me = car(0, x=0.0, y=-4000.0)
        w = world([me, car(1, team=1, x=0.0, y=3000.0, yaw=DOWN)], ball=(0.0, 1500.0, BALL_RADIUS))
        b.step(w)
        b._choose(A.Situation(w, me, b.profile), {A.ROTATE_BACK: 50.0}, w.time, "test")
        c = b.step(world(w.cars, ball=(0.0, 1500.0, BALL_RADIUS), t=10.05))
        self.assertEqual(c.action, A.ROTATE_BACK)
        self.assertEqual(c.c, 0.0, "never any continuity")
        # a touch (a turnover): chosen again on the very next step, before any dwell time
        nxt = b.step(world(w.cars, ball=(0.0, 1500.0, BALL_RADIUS), t=10.1, touch=(1, 10.09)))
        self.assertEqual(nxt.reason, "touch", "looked at again at once")

    def test_a_committed_action_does_not_flicker(self):
        b = Brain(0, Profile({"rank": 0}), seed=11)      # Bronze: T = 1.2
        me = car(0, x=0.0, y=2400.0, speed=900.0)
        changes = 0
        last = None
        for i in range(60):
            w = world([me, car(1, team=1, x=0.0, y=-2000.0, yaw=UP)], ball=(0.0, 3200.0, BALL_RADIUS), t=10 + i * 0.05)
            c = b.step(w)
            if last is not None and c.action != last:
                changes += 1
            last = c.action
        self.assertLessEqual(changes, 2, "three seconds of a calm play: at most a change or two, not every step")


class Pressing(unittest.TestCase):
    """The owner's playtest: Diamond bots waited in their half for the ball, let it roll after a touch and dithered."""

    def two_v_two(self, ball=(0.0, 300.0, BALL_RADIUS), vel=(0.0, 0.0, 0.0), t=10.0, touch=None, me_at=(500.0, -1500.0),
                  me_speed=0.0, opp_y=4800.0):
        cars = [car(0, x=me_at[0], y=me_at[1], speed=me_speed), car(1, x=0.0, y=-4500.0),
                car(2, team=1, x=-2500.0, y=opp_y, yaw=DOWN), car(3, team=1, x=2500.0, y=opp_y, yaw=DOWN)]
        return world(cars, ball=ball, vel=vel, t=t, touch=touch)

    def test_the_first_man_takes_a_free_ball_in_midfield(self):
        for rank in (9, 12, 13, 21):
            ours, mate_on_ball = 0, 0
            for seed in range(40):
                board = B.Blackboard()
                me = Brain(0, profile(rank), board, seed=seed)
                mate = Brain(1, profile(rank), board, seed=seed + 1000)
                w = self.two_v_two()
                a = me.step(w).action
                b = mate.step(w).action
                ours += a in A.BALL
                mate_on_ball += b in A.BALL
            self.assertGreaterEqual(ours, 36, f"rank {rank}: the first man goes for the free ball")
            self.assertEqual(mate_on_ball, 0, f"rank {rank}: his mate covers")

    def test_a_bouncing_ball_is_played_where_it_comes_down(self):
        w = self.two_v_two(ball=(0.0, 300.0, 700.0), vel=(0.0, 200.0, 300.0))
        s = A.Situation(w, w.car(0), profile(12))
        self.assertLessEqual(s.mine.pos.z, 300.0, "the ground intercept is where it comes down")
        self.assertGreater(A.s_base(A.SHOOT, s), 40.0, "not ignored while it is up")
        self.assertIn(Brain(0, profile(12), seed=3).step(w).action, A.BALL)

    def test_after_my_touch_with_the_ball_still_ours_the_play_goes_on(self):
        b = Brain(0, profile(12), seed=2)
        w = self.two_v_two(ball=(0.0, -1000.0, BALL_RADIUS), me_at=(0.0, -1600.0), me_speed=1200.0)
        b.step(w)
        b._choose(A.Situation(w, w.car(0), b.profile), {A.SHOOT: 100.0}, w.time, "test")
        first = b.current
        # I touched it: it rolls on up the pitch, nobody near, I am behind it
        after = self.two_v_two(ball=(0.0, -700.0, BALL_RADIUS), vel=(0.0, 900.0, 0.0), t=10.3, touch=(0, 10.25),
                               me_at=(0.0, -1050.0), me_speed=1200.0)
        c = b.step(after)
        self.assertIs(c, first, "the same play, no new draw")
        self.assertEqual(c.action, A.SHOOT)
        self.assertEqual(c.c, 1.0)
        self.assertEqual(c.reason, "follow-up")
        # but a touch that gives the ball to an opponent right on it ends the play
        b2 = Brain(0, profile(12), seed=2)
        b2.step(w)
        b2._choose(A.Situation(w, w.car(0), b2.profile), {A.SHOOT: 100.0}, w.time, "test")
        lost = self.two_v_two(ball=(0.0, -700.0, BALL_RADIUS), vel=(0.0, -300.0, 0.0), t=10.3, touch=(0, 10.25),
                              me_at=(0.0, -1050.0), opp_y=-500.0)
        lost.cars[2] = car(2, team=1, x=0.0, y=-450.0, yaw=DOWN, speed=800.0)
        self.assertNotEqual(b2.step(lost).reason, "follow-up")

    def test_a_touch_is_judged_on_where_the_ball_went(self):
        """My touch is felt at once, the ball is seen late: no follow-up on the ball as it was before the touch."""
        w = self.two_v_two(ball=(0.0, -1000.0, BALL_RADIUS), me_at=(0.0, -1160.0), me_speed=1000.0)
        b = Brain(0, profile(12), seed=2)
        b.step(w)
        b._choose(A.Situation(w, w.car(0), b.profile), {A.SHOOT: 100.0}, w.time, "test")
        before = self.two_v_two(ball=(0.0, -1000.0, BALL_RADIUS), t=10.0, touch=(0, 10.15), me_at=(0.0, -1160.0))
        c = b.step(before, now=10.15)
        self.assertEqual((c.action, c.reason), (A.SHOOT, "test"), "not judged yet, the play goes on")
        lost = self.two_v_two(ball=(0.0, -1300.0, BALL_RADIUS), vel=(0.0, -1500.0, 0.0), t=10.2, touch=(0, 10.15),
                              me_at=(0.0, -1160.0))
        lost.cars[2] = car(2, team=1, x=0.0, y=-1000.0, yaw=DOWN, speed=1800.0)
        self.assertNotEqual(b.step(lost, now=10.35).reason, "follow-up", "the ball is theirs")

    def test_a_long_contact_is_one_touch(self):
        """Pushing the ball touches it on every tick: that is one touch, not the whole follow-up budget."""
        b = Brain(0, profile(12), seed=2)
        w = self.two_v_two(ball=(0.0, -1000.0, BALL_RADIUS), me_at=(0.0, -1160.0), me_speed=900.0)
        b.step(w)
        b._choose(A.Situation(w, w.car(0), b.profile), {A.SHOOT: 100.0}, w.time, "test")
        first = b.current
        for i in range(1, 21):
            t = 10.0 + i * 0.05
            y = -1000.0 + 900.0 * i * 0.05
            c = b.step(self.two_v_two(ball=(0.0, y, BALL_RADIUS), vel=(0.0, 900.0, 0.0), t=t, touch=(0, t),
                                      me_at=(0.0, y - 160.0), me_speed=900.0))
            self.assertIs(c, first, f"still the same play at {t:.2f}")
        self.assertEqual(c.memo["touches"], 1)

    def test_positional_play_does_not_dither(self):
        """The second man behind an opponent's dribble: touches come and go, his spot stays (no flicking between
        rotating and shadowing), at every rank."""
        for rank in (3, 12, 21):
            b = Brain(1, profile(rank), seed=9)
            changes, last = 0, None
            for i in range(80):
                t = 10.0 + i * 0.05
                y = 2500.0 - i * 15.0
                cars = [car(0, x=-1500.0, y=-500.0), car(1, x=0.0, y=-3500.0),
                        car(2, team=1, x=0.0, y=y + 120.0, yaw=DOWN, speed=300.0),
                        car(3, team=1, x=1500.0, y=4000.0, yaw=DOWN)]
                touch = (2, 10.0 + (i // 10) * 0.5)
                a = b.step(world(cars, ball=(0.0, y, 160.0), vel=(0.0, -300.0, 0.0), t=t, touch=touch)).action
                if last is not None and a != last:
                    changes += 1
                last = a
            self.assertLessEqual(changes, 1, f"rank {rank}")


class Team(unittest.TestCase):
    def test_two_bots_never_both_commit_to_the_ball(self):
        for seed in range(40):
            board = B.Blackboard()
            rng = random.Random(seed)
            a = Brain(0, profile(aggression=2.0), board=board, seed=seed)
            b = Brain(1, profile(aggression=2.0), board=board, seed=seed + 100)
            xa, xb = rng.uniform(-900, 900), rng.uniform(-900, 900)
            for i in range(30):
                t = 10.0 + i * 0.05
                cars = [car(0, x=xa, y=-1500.0 + i * 20, speed=1000.0), car(1, x=xb, y=-1400.0 + i * 20, speed=1000.0),
                        car(2, team=1, x=0.0, y=2500.0, yaw=DOWN, speed=600.0)]
                w = world(cars, ball=(0.0, 300.0, BALL_RADIUS), t=t)
                order = (a, b) if (seed + i) % 2 else (b, a)
                for brain in order:
                    brain.step(w)
                on_ball = [x for x in (a, b) if x.current is not None and x.current.action in A.BALL and x.current.c > 0.5]
                self.assertLessEqual(len(on_ball), 1, f"seed {seed} step {i}: {a.current} {b.current}")

    def test_the_human_going_for_the_ball_is_left_alone(self):
        board = B.Blackboard()
        bot = Brain(0, profile(aggression=2.0), board=board, seed=1)
        for i in range(10):
            t = 10.0 + i * 0.05
            human = car(1, x=0.0, y=-800.0 + i * 60, speed=1400.0, bot=False)
            me = car(0, x=600.0, y=-1100.0, speed=1000.0)
            w = world([me, human, car(2, team=1, x=0.0, y=3000.0, yaw=DOWN)], ball=(0.0, 0.0, BALL_RADIUS), t=t)
            c = bot.step(w)
            if i > 1:
                self.assertNotIn(c.action, A.BALL, "the human is clearly going for it")

    def test_priority_is_a_total_order_between_two_new_claims(self):
        board = B.Blackboard()
        board.post(0, 0, A.SHOOT, 1.0, 12.0, 10.0)
        board.post(1, 0, A.SHOOT, 1.0, 12.02, 10.0)
        c0, c1 = board.claims[0], board.claims[1]
        self.assertNotEqual(board.has_priority(c1, 0, 12.0, 10.0, 10.0), board.has_priority(c0, 1, 12.02, 10.0, 10.0))

    def test_claims_travel_as_match_messages(self):
        raw = comms.encode(2, A.AERIAL, 0.83, 12.5, 11.0)
        self.assertTrue(raw.startswith(b"BHB1"))
        self.assertEqual(comms.decode(raw), (2, A.AERIAL, 0.83, 12.5, 11.0))
        self.assertIsNone(comms.decode(b"hello"))
        self.assertIsNone(comms.decode(b"BHB1{broken"))
        s = comms.Sender()
        self.assertTrue(s.due(A.SHOOT, 1.0, 10.0))
        self.assertFalse(s.due(A.SHOOT, 0.9, 10.05))
        self.assertTrue(s.due(A.SHOOT, 0.3, 10.06), "a drop below one half goes out at once")
        self.assertTrue(s.due(A.SHOOT, 0.3, 10.3))


class Perception(unittest.TestCase):
    def test_the_reaction_buffer_shows_the_game_late_steadily(self):
        buf = ReactionBuffer(0.14)
        for i in range(120):
            buf.push(i / 120.0, i)
        self.assertEqual(buf.get(119 / 120.0), 119 - 17, "140 ms = 17 ticks behind, every time")
        self.assertEqual(buf.get(119 / 120.0), 102)
        buf2 = ReactionBuffer(0.2)
        buf2.push(0.0, "first")
        self.assertEqual(buf2.get(0.0), "first", "while filling: the oldest there is")
        buf2.push(-5.0, "reset")
        self.assertEqual(buf2.get(-5.0), "reset", "time went back: starts over")
        self.assertEqual(ReactionBuffer(0.0).get(1.0), None)

    def test_aim_noise_is_gaussian_capped_and_seeded(self):
        a, b = AimNoise(0.06, seed=4), AimNoise(0.06, seed=4)
        xs = [a.draw() for _ in range(3000)]
        self.assertEqual(xs[:20], [b.draw() for _ in range(20)])
        self.assertTrue(all(abs(x) <= 0.15 + 1e-9 for x in xs))
        mean = sum(xs) / len(xs)
        sd = math.sqrt(sum((x - mean) ** 2 for x in xs) / len(xs))
        self.assertLess(abs(mean), 0.006)
        self.assertAlmostEqual(sd, 0.06, delta=0.008)
        self.assertEqual(AimNoise(0.0).draw(), 0.0)
        d = turn(Vec(1.0, 0.0, 0.0), math.pi / 2)
        self.assertAlmostEqual(d.y, 1.0)

    def test_aim_noise_is_held_for_the_whole_action(self):
        b = Brain(0, profile(), seed=9)
        me = car(0, x=0.0, y=2400.0, speed=900.0)
        w = world([me, car(1, team=1, x=3000.0, y=-2000.0)], ball=(0.0, 3200.0, BALL_RADIUS))
        first = b.step(w)
        aims = {b.step(world(w.cars, ball=(0.0, 3200.0, BALL_RADIUS), t=10 + i * 0.05)).aim for i in range(1, 10)}
        self.assertEqual(len(aims), 1)
        self.assertEqual(aims.pop(), first.aim)



class Asleep(unittest.TestCase):
    def test_an_opponent_who_stands_still_is_no_hurry(self):
        o = Car(1, 1)
        self.assertEqual(A.asleep(o), 0.0)
        o.still = 0.5
        self.assertEqual(A.asleep(o), 0.0, "a moment is nothing")
        o.still = 30.0
        self.assertEqual(A.asleep(o), 3.0, "it may still wake up")


if __name__ == "__main__":
    unittest.main()
