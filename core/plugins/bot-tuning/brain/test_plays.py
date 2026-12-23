"""Tests of the Brain's execution: plays on synthetic states (test_toysim.py), kickoffs, and the pilot from RLBot-shaped
packets to controls. No game, no rlbot needed (one test uses rlbot.flat when it is there), no processes."""

import json
import math
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import actions as A  # noqa: E402
import comms  # noqa: E402
import kickoff as KO  # noqa: E402
from decide import Choice  # noqa: E402
from pilot import Pilot  # noqa: E402
from plays import ROTATE_DEPTH, Executor, back_post, shadow_spot  # noqa: E402
from profile import Profile  # noqa: E402
from test_toysim import ToyCar, hit, packet, player  # noqa: E402
from vec import BALL_RADIUS, FIELD_Y, Vec  # noqa: E402
from world import Ball, Car, World  # noqa: E402

UP, DOWN = math.pi / 2, -math.pi / 2


def car(index, team=0, x=0.0, y=0.0, yaw=UP, speed=0.0, boost=50.0, bot=True):
    return Car(index, team, pos=Vec(x, y, 17.0), vel=Vec(math.cos(yaw) * speed, math.sin(yaw) * speed, 0.0),
               rot=(0.0, yaw, 0.0), boost=boost, bot=bot)


class Strike(unittest.TestCase):
    def test_a_shot_meets_the_ball_from_behind_on_time(self):
        prof = Profile({"rank": 13})
        ex = Executor(0, prof)
        toy = ToyCar(800.0, -1500.0, yaw=UP, speed=600.0, boost=100.0)
        ball = Ball(Vec(0.0, 1500.0, BALL_RADIUS), Vec(0.0, 0.0, 0.0))
        w = World(time=0.0, cars=[toy.car(), car(1, team=1, x=-3500.0, y=4500.0, yaw=DOWN)], ball=ball)
        s = A.Situation(w, w.car(0), prof)
        plan = ex.plan(Choice(A.SHOOT, 1.0, 0.0, aim=0.0), s)
        self.assertEqual(plan.kind, "strike")
        closest, when, at = 1e9, None, None
        for i in range(int(4 * 120)):
            t = i / 120.0
            c = ex.tick(toy.car(), w, t)
            toy.step(c)
            d = toy.pos.dist2d(ball.pos)
            if d < closest:
                closest, when, at = d, t, toy.pos.copy()
        self.assertLess(closest, 170.0, "reached the ball")
        self.assertLess(abs(when - plan.t), 0.6, "about when planned")
        # it came from behind the ball (the toy car drives through it), along the shot's line
        self.assertLess(at.y, ball.pos.y + 60.0)

    def test_aim_noise_turns_the_shot(self):
        """The aim error turns the direction the ball is sent, never where the car meets the ball."""
        prof = Profile({"rank": 13})
        me = car(0, x=0.0, y=1000.0, speed=800.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(0.0, 2500.0, BALL_RADIUS)))
        s = A.Situation(w, me, prof)
        straight = Executor(0, prof).plan(Choice(A.SHOOT, 1.0, 0.0, aim=0.0), s)
        off = Executor(0, prof).plan(Choice(A.SHOOT, 1.0, 0.0, aim=0.1), s)
        self.assertAlmostEqual(math.acos(max(-1.0, min(1.0, straight.dir.dot(off.dir)))), 0.1, places=3)
        self.assertEqual((off.ball.x, off.ball.y, off.ball.z), (straight.ball.x, straight.ball.y, straight.ball.z))
        self.assertAlmostEqual(off.t, straight.t, delta=0.1)       # the way onto that line is a little longer

    def strike(self, toy, ball, seconds=5.0, action=A.SHOOT, rank=13):
        """Drive a toy car through a strike, re-planned 20 times a second on the ball as it is (as the pilot does);
        the toy ball's direction after the touch against the planned one (degrees), or None without a touch."""
        prof = Profile({"rank": rank, "aim_noise_radians": 0.0})       # judges the ball right: the way driven is tested
        ex = Executor(0, prof)
        p, v = ball, Vec()
        opp = car(1, team=1, x=0.0, y=5000.0, yaw=DOWN)
        for k in range(int(seconds * 120)):
            t = k / 120.0
            if k % 6 == 0:
                w = World(time=t, cars=[toy.car(), opp], ball=Ball(p, v))
                ex.plan(Choice(action, 1.0, 0.0, aim=0.0), A.Situation(w, w.car(0), prof), w)
            toy.step(ex.tick(toy.car(), w, t))
            p = p + v * (1.0 / 120.0)
            out = hit(toy, p, v)
            if out is not None:
                d = out[1].flat().normal()
                return math.degrees(math.acos(max(-1.0, min(1.0, d.dot(ex.plan_.dir)))))
        return None

    def test_a_car_in_front_of_the_ball_goes_round_it(self):
        """No touch from the wrong side on the way: from in front of the ball, or beside it, the car goes round it
        on its own side and then sends it towards their goal."""
        # (start, how far off the touch may send it): beside the ball it lines up; from right in front it at least
        # never knocks the ball back towards its own goal
        for x, y, yaw, worst in ((400.0, 1100.0, math.pi, 25.0), (800.0, 900.0, UP, 25.0), (0.0, 1800.0, DOWN, 60.0),
                                 (-1200.0, 2200.0, DOWN, 60.0)):
            err = self.strike(ToyCar(x, y, yaw=yaw, speed=500.0), Vec(0.0, 1000.0, BALL_RADIUS))
            self.assertIsNotNone(err, f"from {x, y}: reached the ball")
            self.assertLess(err, worst, f"from {x, y}: sent about where it was aimed")


    def clear(self, x, gap, ball_speed, rank=13):
        """A toy car `gap` upfield of a ball that rolls towards its own goal: "goal", "own" (knocked on towards it),
        "away" or "none" within 8 s. The ball rolls as in the bot's own prediction (world.simple_path)."""
        prof = Profile({"rank": rank, "aim_noise_radians": 0.0})       # judges the ball right: the way driven is tested
        ex, toy = Executor(0, prof), ToyCar(x, gap, yaw=DOWN, speed=1500.0, boost=50.0)
        p, v = Vec(0.0, 0.0, BALL_RADIUS), Vec(0.0, -ball_speed, 0.0)
        opp = car(1, team=1, x=0.0, y=5000.0, yaw=DOWN)
        for k in range(8 * 120):
            t = k / 120.0
            if k % 6 == 0:
                w = World(time=t, cars=[toy.car(), opp], ball=Ball(p, v))
                ex.plan(Choice(A.CLEAR, 1.0, 0.0), A.Situation(w, w.car(0), prof), w)
            toy.step(ex.tick(toy.car(), w, t))
            v = v * (1.0 - 0.15 / 120.0)
            p = p + v * (1.0 / 120.0)
            if p.y < -FIELD_Y:
                return "goal"
            if (p - toy.pos).length() < 163.0:
                return "away" if p.y > toy.pos.y else "own"
        return "none"

    def test_chasing_back_gets_past_the_ball_and_clears_it(self):
        """The ball rolls towards our goal and the car comes from upfield: it overtakes the ball and turns at it,
        it does not drive beside it all the way into the goal."""
        for speed in (900.0, 1300.0):
            for x in (0.0, 400.0, 1200.0):
                for gap in (600.0, 1500.0, 3000.0):
                    self.assertEqual(self.clear(x, gap, speed), "away", f"ball {speed}, car {x, gap}")


class Misjudging(unittest.TestCase):
    def plan(self, rank, since, speed=1500.0, **extra):
        me = car(0, x=0.0, y=-2500.0, speed=800.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(-1500.0, 1000.0, BALL_RADIUS), Vec(speed, 0.0, 0.0)))
        prof = Profile({"rank": rank, "seed": 4, **extra})
        ex = Executor(0, prof, seed=4)
        ex.plan(Choice(A.SHOOT, 1.0, since, aim=0.0), A.Situation(w, me, prof), w)
        at = w.ball_at(w.time + 1.0).pos
        return ex.off, ex.live.ball_at(1.0).pos.dist(at), ex.live.ball_at(0.0).pos.dist(w.ball_at(0.0).pos)

    def test_lower_ranks_misjudge_a_moving_ball_more_and_never_where_it_is_now(self):
        def off(rank, **kw):
            return self.plan(rank, 1.0, **kw)[1]
        silver, champion = off(3), off(15)
        self.assertGreater(silver, champion * 3.0)
        self.assertLess(off(3, speed=0.0), silver * 0.2, "a ball that lies still is easy")
        self.assertAlmostEqual(self.plan(3, 1.0)[2], 0.0)
        self.assertEqual(off(3, aim_noise_radians=0.0), 0.0, "the aim error's setting counts for it")

    def test_it_stays_the_same_for_the_whole_action(self):
        me = car(0, y=-2500.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(-1500.0, 1000.0, BALL_RADIUS), Vec(1500.0, 0.0, 0.0)))
        prof = Profile({"rank": 3})
        ex, s = Executor(0, prof), A.Situation(w, me, prof)
        offs = []
        for since in (1.0, 1.0, 2.0):
            ex.plan(Choice(A.SHOOT, 1.0, since, aim=0.0), s, w)
            offs.append(ex.off)
        self.assertIs(offs[0], offs[1])
        self.assertIsNot(offs[1], offs[2])


class Positions(unittest.TestCase):
    def test_rotating_goes_back_post_and_wide_of_the_ball(self):
        me = car(0, x=800.0, y=2000.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(1500.0, 1000.0, BALL_RADIUS)))
        s = A.Situation(w, me, Profile({"rank": 13}))
        p = back_post(s)
        self.assertLess(p.x, -1000.0, "away from the ball's side")
        self.assertLess(p.y, me.pos.y)
        behind = car(0, x=0.0, y=-2500.0)
        w2 = World(time=0.0, cars=[behind], ball=Ball(Vec(1500.0, 1000.0, BALL_RADIUS)))
        p2 = back_post(A.Situation(w2, behind, Profile({"rank": 13})))
        self.assertLess(p2.x, 0.0, "the far side")
        self.assertAlmostEqual(p2.y, 1000.0 - ROTATE_DEPTH, delta=1.0, msg="the ball up the pitch: only so far back")
        w3 = World(time=0.0, cars=[behind], ball=Ball(Vec(1500.0, -2000.0, BALL_RADIUS)))
        p3 = back_post(A.Situation(w3, behind, Profile({"rank": 13})))
        self.assertLess(p3.x, 0.0, "the far post")
        self.assertLess(p3.y, -FIELD_Y + 600.0, "the ball in our half: back to the post")

    def test_shadowing_stays_between_ball_and_goal(self):
        me = car(0, x=0.0, y=-1000.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(500.0, 1500.0, BALL_RADIUS), Vec(0.0, -1200.0, 0.0)))
        p = shadow_spot(A.Situation(w, me, Profile({"rank": 13})))
        self.assertLess(p.y, 1500.0 - 1000.0)
        self.assertGreater(p.y, -FIELD_Y)

    def test_a_half_flip_turns_round_where_the_tier_does_it(self):
        me = car(0, x=0.0, y=0.0, yaw=UP, speed=0.0)
        w = World(time=0.0, cars=[me], ball=Ball(Vec(0.0, 4000.0, BALL_RADIUS)))
        for rank, expect in ((13, True), (3, False)):
            ex = Executor(0, Profile({"rank": rank}))
            from plays import Plan
            ex.plan_ = Plan("spot", pos=Vec(0.0, -3000.0, 0.0), face=w.ball.pos)
            ex.tick(me, w, 0.0)
            self.assertEqual(ex.seq is not None and ex.seq.name == "half-flip", expect, f"rank {rank}")


class Kickoffs(unittest.TestCase):
    def spawn(self):
        # RL's 3v3 kickoff spots for team 0, and the mirror for team 1
        spots = [(-2048, -2560), (2048, -2560), (0, -4608)]
        cars = [car(i, team=0, x=x, y=y) for i, (x, y) in enumerate(spots)]
        cars += [car(3 + i, team=1, x=-x, y=-y, yaw=DOWN) for i, (x, y) in enumerate(spots)]
        return World(time=0.0, cars=cars, ball=Ball(), kickoff=True, phase="kickoff")

    def test_one_car_per_team_goes_left_goes_on_a_tie(self):
        w = self.spawn()
        roles = {c.index: KO.role(w, c) for c in w.cars}
        for team in (0, 1):
            mine = [roles[c.index] for c in w.cars if c.team == team]
            self.assertEqual(sorted(mine), ["back", "cheat", "go"])
        self.assertEqual(roles[0], "go", "team 0: the left diagonal (x < 0)")
        self.assertEqual(roles[3], "go", "team 1 looks the other way: its left is x > 0")

    def test_the_human_counts(self):
        w = self.spawn()
        w.cars[0] = car(0, team=0, x=-2048, y=-2560, bot=False)
        self.assertEqual(KO.role(w, w.cars[1]), "cheat", "the human goes, the bot cheats")

    def test_the_start_waits_for_the_countdown_the_car_sees(self):
        prof = Profile({"rank": 13})
        k = KO.Kickoff(prof)
        w = self.spawn()
        w.phase = "countdown"
        c = k.tick(w.cars[0], w, 0.0)
        self.assertEqual(c.throttle, 0.0)
        w.phase = "kickoff"
        c = k.tick(w.cars[0], w, 0.15)
        self.assertEqual(c.throttle, 1.0)

    def test_kickoff_kinds_follow_the_tier(self):
        self.assertEqual(KO.Kickoff(Profile({"rank": 0})).kind, "slow")
        self.assertIn(KO.Kickoff(Profile({"rank": 20}), seed=3).kind, ("flip", "speedflip"))


# ---------------------------------------------------------------- the pilot, from packets


class PilotTests(unittest.TestCase):
    def pilot(self, rank=13, **raw):
        prof = Profile({"rank": rank, **raw})
        pads = [(Vec(-3584.0, 0.0, 73.0), True), (Vec(3584.0, 0.0, 73.0), True)]
        return Pilot(0, 0, prof, pads, log=lambda *_: None)

    def test_the_kickoff_starts_as_late_as_the_reaction(self):
        p = self.pilot(reaction_delay_ms=200)
        t = 10.0
        for i in range(60):
            p.step(packet(t + i / 120.0, phase="Countdown"))
        go = None
        for i in range(60):
            now = t + 0.5 + i / 120.0
            c, _ = p.step(packet(now, phase="Kickoff"))
            if c.throttle > 0.5 and go is None:
                go = now - (t + 0.5)
        self.assertIsNotNone(go)
        self.assertAlmostEqual(go, 0.2, delta=0.04, msg="sees the countdown end 200 ms late")

    def test_decisions_are_made_at_the_decision_rate_and_claims_are_sent(self):
        p = self.pilot(decide_hz=20)
        steps = []
        orig = p.brain.step
        p.brain.step = lambda w, now=None: steps.append(now) or orig(w, now)
        msgs = []
        for i in range(120):
            c, m = p.step(packet(20.0 + i / 120.0, ball=(0.0, -1000.0, BALL_RADIUS)))
            if m:
                msgs.append(comms.decode(m))
            self.assertTrue(-1.0 <= c.steer <= 1.0)
        self.assertEqual(len(steps), 20, "20 decisions a second, not 120")
        self.assertTrue(msgs, "the team-mates hear its claim")
        self.assertEqual(msgs[0][0], 0)

    def test_a_team_mates_message_reaches_the_blackboard_and_others_do_not(self):
        p = self.pilot()
        p.message(1, 0, comms.encode(1, A.SHOOT, 1.0, 22.0, 21.0))
        p.message(2, 1, comms.encode(2, A.SHOOT, 1.0, 22.0, 21.0))
        p.message(3, 0, b"some other bot's bytes")
        self.assertEqual(sorted(p.board.claims), [1])

    def test_the_choice_is_late_but_the_plan_follows_the_ball_as_it_is(self):
        """The reaction delay is in the decisions only: the brain sees the ball 300 ms late, the strike goes for the
        ball as it is now (a person reacts late but then watches the real ball)."""
        p = self.pilot(reaction_delay_ms=300)
        me = lambda: [player(0, 0.0, -2500.0, UP), player(1, 2500.0, 4800.0, DOWN)]  # noqa: E731
        t = 60.0
        for i in range(120):
            p.step(packet(t + i / 120.0, ball=(0.0, -1200.0, BALL_RADIUS), players=me()))
        self.assertIn(p.brain.current.action, A.BALL, "it went for the free ball")
        # the ball is suddenly somewhere else (a touch by someone): 100 ms later the brain still sees the old place,
        # the plan is already on the new one
        for i in range(12):
            p.step(packet(t + 1.0 + i / 120.0, ball=(1200.0, -1000.0, BALL_RADIUS), players=me()))
        self.assertLess(p.seen.ball.pos.x, 1.0, "the brain sees the ball late")
        self.assertEqual(p.exe.plan_.kind, "strike")
        self.assertGreater(p.exe.plan_.ball.x, 1000.0, "the plan is on the ball as it is")

    def test_between_goals_the_car_does_nothing(self):
        p = self.pilot()
        c, m = p.step(packet(30.0, phase="GoalScored"))
        self.assertEqual((c.throttle, c.steer, c.jump, c.boost), (0.0, 0.0, False, False))
        self.assertIsNone(m)

    def test_an_error_never_stops_the_car(self):
        p = self.pilot()
        good, _ = p.step(packet(40.0, ball=(0.0, -1000.0, BALL_RADIUS)))
        bad = packet(40.01)
        bad.players[0].physics = None
        c, _ = p.step(bad)
        self.assertIs(c, p.last)

    def test_light_on_the_cpu(self):
        """Six of these run beside Rocket League: a tick must cost well under a millisecond on average."""
        players = [player(0, -2048, -2560, UP), player(0, 0, -4000, UP), player(0, 2000, -1000, UP, bot=False),
                   player(1, 2048, 2560, DOWN), player(1, 0, 4000, DOWN), player(1, -2000, 1000, DOWN)]
        p = self.pilot()
        n = 600
        t0 = time.perf_counter()
        for i in range(n):
            p.step(packet(50.0 + i / 120.0, ball=(300.0, -800.0 + i, 300.0), players=players))
        per_tick = (time.perf_counter() - t0) / n
        self.assertLess(per_tick, 0.004, f"{per_tick * 1000:.2f} ms a tick")

    def test_real_rlbot_packets_when_rlbot_is_there(self):
        try:
            from rlbot import flat
        except ImportError:
            self.skipTest("no rlbot here (the hub's Python has it)")
        phys = lambda x, y, z, yaw=0.0: flat.Physics(flat.Vector3(x, y, z), flat.Rotator(0.0, yaw, 0.0),  # noqa: E731
                                                       flat.Vector3(), flat.Vector3())
        pl = flat.PlayerInfo(physics=phys(-2048, -2560, 17, UP), team=0, is_bot=True, name="Brain",
                             air_state=flat.AirState.OnGround, boost=33)
        op = flat.PlayerInfo(physics=phys(2048, 2560, 17, DOWN), team=1, is_bot=True, name="Opp",
                             air_state=flat.AirState.OnGround, boost=33)
        pk = flat.GamePacket(players=[pl, op], balls=[flat.BallInfo(physics=phys(0, -1000, 93))],
                             match_info=flat.MatchInfo(seconds_elapsed=12.0, match_phase=flat.MatchPhase.Active),
                             teams=[flat.TeamInfo(0, 0), flat.TeamInfo(1, 0)],
                             boost_pads=[flat.BoostPadState(True, 0.0)] * 34)
        p = self.pilot()
        c, _ = p.step(pk)
        self.assertEqual(p.failed, set())
        self.assertTrue(-1.0 <= c.steer <= 1.0)


class Example(unittest.TestCase):
    def test_the_example_profile_reads(self):
        here = os.path.dirname(os.path.abspath(__file__))
        with open(os.path.join(here, "profile.example.json"), encoding="utf-8") as f:
            raw = json.load(f)
        p = Profile(raw)
        self.assertEqual(p.tier, raw["difficulty_tier"])
        self.assertEqual(p.traits["aggression"], raw["traits"]["aggression"])


if __name__ == "__main__":
    unittest.main()
