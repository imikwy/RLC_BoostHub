"""Tests of the relay's decision logic (rules.py), no game needed:

    <hub>\\resources\\python\\python.exe -m unittest discover -s core/plugins/bot-tuning/relay -p "test_*.py"
"""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import rules as R  # noqa: E402

UP = math.pi / 2       # heading +y (team 0 attacks +y)
DOWN = -math.pi / 2


def car(index, team=0, human=False, x=0.0, y=0.0, yaw=UP, speed=0.0, boost=50.0, **kw):
    return R.Car(index, team, human=human, x=x, y=y, vx=math.cos(yaw) * speed, vy=math.sin(yaw) * speed, yaw=yaw,
                 boost=boost, **kw)


def world(cars, ball=(0.0, 0.0, R.BALL_RADIUS, 0.0, 0.0, 0.0), t=10.0, pads=(), **kw):
    return R.World(time=t, frame=int(t * 120), ball=ball, cars=cars, pads=pads, **kw)


class Geometry(unittest.TestCase):
    def test_ball_path_falls_bounces_and_ends_in_a_goal(self):
        path = R.ball_path((0.0, 0.0, 1000.0, 0.0, 0.0, 0.0))
        self.assertAlmostEqual(path[0][3], 1000.0)
        self.assertTrue(all(p[3] >= R.BALL_RADIUS for p in path))
        self.assertLess(min(p[3] for p in path), 200.0, "it reaches the floor")
        into_goal = R.ball_path((0.0, 4500.0, R.BALL_RADIUS, 0.0, 2000.0, 0.0))
        self.assertLess(into_goal[-1][0], 1.0, "the path ends at the goal line")
        off_wall = R.ball_path((3900.0, 0.0, R.BALL_RADIUS, 2000.0, 0.0, 0.0))
        self.assertTrue(all(abs(p[1]) <= R.FIELD_X for p in off_wall))
        self.assertLess(off_wall[-1][1], 3900.0, "back off the side wall")

    def test_eta_prefers_near_facing_fast_and_boosted(self):
        target = (0.0, 2000.0)
        near = car(1, y=1000.0)
        far = car(2, y=-1000.0)
        self.assertLess(R.eta(near, *target), R.eta(far, *target))
        facing = car(3, y=0.0, yaw=UP)
        away = car(4, y=0.0, yaw=DOWN)
        self.assertLess(R.eta(facing, *target), R.eta(away, *target))
        moving = car(5, y=0.0, speed=1800.0)
        self.assertLess(R.eta(moving, *target), R.eta(facing, *target))
        empty = car(6, y=0.0, boost=0.0)
        self.assertLess(R.eta(facing, *target), R.eta(empty, *target))
        high = R.eta(facing, 0.0, 2000.0, 1200.0)
        self.assertGreater(high, R.eta(facing, *target), "a ball in the air takes longer")
        self.assertEqual(R.eta(car(7, demolished=True), *target), math.inf)

    def test_intercept_finds_the_earliest_reachable_point(self):
        path = R.ball_path((0.0, 3000.0, R.BALL_RADIUS, 0.0, -1000.0, 0.0))
        t1, _ = R.intercept(car(1, y=1500.0, speed=1000.0), path)
        t2, _ = R.intercept(car(2, y=-3000.0, speed=1000.0), path)
        self.assertLess(t1, t2)
        self.assertGreater(t1, 0.0)

    def test_closest_approach(self):
        a = car(1, y=0.0, speed=1000.0)
        b = car(2, y=1000.0, yaw=DOWN, speed=1000.0)
        t, d = R.closest_approach(a, b)
        self.assertAlmostEqual(t, 0.5, places=3)
        self.assertLess(d, 1.0)
        c = car(3, x=2000.0, y=0.0, speed=1000.0)
        t, d = R.closest_approach(a, c)
        self.assertGreater(d, 1900.0)

    def test_steering_sign_follows_rlbot(self):
        me = car(1, yaw=UP)
        self.assertLess(R.steer_to(me, 500.0, 1000.0), 0.0, "+x from a car facing +y: smaller yaw")
        self.assertGreater(R.steer_to(me, -500.0, 1000.0), 0.0)
        self.assertEqual(R.steer_to(me, 0.0, -1000.0) in (-1.0, 1.0), True)

    def test_support_spot_is_behind_the_play_and_far_post_near_goal(self):
        x, y = R.support_spot(0, (2000.0, 1000.0))
        self.assertLess(y, 1000.0)
        self.assertLess(x, 0.0, "across from the ball")
        x, y = R.support_spot(0, (2000.0, -4000.0))
        self.assertAlmostEqual(y, -R.FIELD_Y + 300.0)
        self.assertEqual(x, -900.0, "the far post")
        x, y = R.support_spot(1, (-1500.0, 3500.0))
        self.assertGreater(y, 3500.0)
        self.assertEqual(x, 900.0)

    def test_steady_hold_is_spread_evenly(self):
        for share in (0.1, 0.33, 0.5, 0.8):
            held = [R.held_window(f, share) for f in range(0, 8 * 400, 8)]
            self.assertAlmostEqual(sum(held) / len(held), share, delta=0.01)
            runs, run = [], 0
            for h in held:
                run = run + 1 if h else 0
                runs.append(run)
            self.assertLessEqual(max(runs), math.ceil(share / (1 - share)) + 1, "no long freezes")
        self.assertFalse(any(R.held_window(f, 0.0) for f in range(1000)))
        # one window: the same answer for all 8 of its ticks
        self.assertEqual(len({R.held_window(f, 0.5) for f in range(8, 16)}), 1)

    def test_apply(self):
        bot = {"throttle": 1.0, "steer": 0.8, "boost": True, "jump": False}
        self.assertIs(R.apply(bot, None), bot)
        out = R.apply(bot, R.Override("x", {"boost": False}, steer=0.5))
        self.assertEqual(out["steer"], 1.0)
        self.assertFalse(out["boost"])
        self.assertEqual(bot["boost"], True, "the bot's own dict is left alone")


class Yield(unittest.TestCase):
    def scene(self, human_y=1500.0, mate_y=-500.0, margin="normal"):
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        human = car(0, human=True, y=human_y, speed=1400.0)
        mate = car(1, x=300.0, y=mate_y, speed=1400.0)
        opp = car(3, team=1, x=0.0, y=5000.0, yaw=DOWN)
        rules = R.Rules(R.Config({"yieldWhen": margin}))
        return rules, ball, [human, mate, opp]

    def test_a_mate_leaves_the_ball_to_a_human_who_is_clearly_first(self):
        rules, ball, cars = self.scene()
        ov = rules.decide(world(cars, ball), 1)
        self.assertIsNotNone(ov)
        self.assertEqual(ov.rule, "yield")
        self.assertFalse(ov.set["boost"])
        self.assertFalse(ov.set["jump"])
        events = rules.take_events()
        self.assertEqual(events[0][0], "yours")
        self.assertTrue(events[0][1]["attacking"], "ball up the pitch: take the shot")

    def test_the_first_car_never_yields_and_nobody_yields_without_a_contest(self):
        rules, ball, cars = self.scene(human_y=-2000.0, mate_y=1500.0)
        self.assertIsNone(rules.decide(world(cars, ball), 1), "the mate is first: it goes")
        rules, ball, cars = self.scene()
        cars[1] = car(1, x=300.0, y=-500.0, yaw=DOWN, speed=1200.0)   # driving away from the ball
        self.assertIsNone(rules.decide(world(cars, ball), 1))

    def test_how_early_is_the_users_setting(self):
        # a human only a little ahead: the early setting yields, the late one does not
        cars_at = lambda: [car(0, human=True, y=900.0, speed=1400.0), car(1, x=300.0, y=500.0, speed=1400.0)]
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        early = R.Rules(R.Config({"yieldWhen": "early"})).decide(world(cars_at(), ball), 1)
        late = R.Rules(R.Config({"yieldWhen": "late"})).decide(world(cars_at(), ball), 1)
        self.assertIsNotNone(early)
        self.assertIsNone(late)

    def test_switched_off(self):
        rules, ball, cars = self.scene()
        rules = R.Rules(R.Config({"yieldBall": False, "teamwork": False}))
        self.assertIsNone(rules.decide(world(cars, ball), 1))

    def test_it_holds_a_moment_and_lets_go_after_the_touch(self):
        rules, ball, cars = self.scene()
        self.assertIsNotNone(rules.decide(world(cars, ball, t=10.0), 1))
        # rotating back, the mate no longer drives at the ball: it keeps rotating (no flicker back)
        cars[1] = car(1, x=300.0, y=-500.0, yaw=DOWN, speed=1000.0)
        self.assertIsNotNone(rules.decide(world(cars, ball, t=10.1), 1))
        self.assertIsNotNone(rules.decide(world(cars, ball, t=10.4), 1))
        # once the least time is up and the reason has gone a moment, the bot drives itself again
        self.assertIsNone(rules.decide(world(cars, ball, t=10.7), 1))
        # the human touched the ball: the mate is free again at once
        rules, ball, cars = self.scene()
        self.assertIsNotNone(rules.decide(world(cars, ball, t=10.0), 1))
        cars[0] = car(0, human=True, y=1500.0, speed=1400.0, touch=10.05)
        cars[1] = car(1, x=300.0, y=-500.0, yaw=DOWN, speed=1000.0)
        self.assertIsNone(rules.decide(world(cars, ball, t=10.1), 1))
        # and if the human turns away, the mate is first after all and goes
        rules, ball, cars = self.scene()
        self.assertIsNotNone(rules.decide(world(cars, ball, t=10.0), 1))
        cars[0] = car(0, human=True, y=1500.0, speed=0.0, yaw=DOWN)
        self.assertIsNone(rules.decide(world(cars, ball, t=10.1), 1))

    def test_bots_do_not_double_commit_and_agree_who_goes(self):
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        a = car(1, team=1, x=0.0, y=4000.0, yaw=DOWN, speed=1400.0)
        b = car(2, team=1, x=300.0, y=5000.0, yaw=DOWN, speed=1400.0)
        w = world([car(0, human=True, y=-4000.0), a, b], ball)
        # each car's relay decides for itself, from the same packet
        self.assertIsNone(R.Rules().decide(w, 1), "the first bot goes")
        ov = R.Rules().decide(w, 2)
        self.assertIsNotNone(ov, "the second yields")
        self.assertIsNone(R.Rules(R.Config({"teamwork": False})).decide(w, 2))
        self.assertEqual(R.Rules().take_events(), [], "no line to a bot")

    def test_not_in_the_air_nor_at_a_kickoff(self):
        rules, ball, cars = self.scene()
        cars[1].grounded = False
        self.assertIsNone(rules.decide(world(cars, ball), 1))
        rules, ball, cars = self.scene()
        self.assertIsNone(rules.decide(world(cars, ball, live=False), 1))


class TwoPeople(unittest.TestCase):
    """Co-op: two people and one bot on a team."""

    def cars(self, a_y, b_y, me_y, me_speed=1400.0, yaw=UP):
        return [car(0, human=True, x=-200.0, y=a_y, yaw=yaw, speed=1400.0),
                car(1, human=True, x=1500.0, y=b_y, yaw=yaw, speed=1400.0),
                car(2, x=300.0, y=me_y, yaw=yaw, speed=me_speed)]

    def test_a_person_only_a_little_ahead_does_not_take_the_ball_from_the_bot(self):
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        two = self.cars(900.0, -3000.0, 400.0)
        times = {c.index: R.intercept(c, R.ball_path(ball))[0] for c in two}
        lead = times[2] - times[0]
        self.assertTrue(0.25 < lead < 0.25 + R.CROWD_MARGIN, f"the scene: {lead}")
        self.assertIsNotNone(R.Rules().decide(world([two[0], two[2]], ball), 2), "one person: as before")
        self.assertIsNone(R.Rules().decide(world(two, ball), 2))

    def test_a_person_clearly_first_still_gets_the_ball(self):
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        self.assertIsNotNone(R.Rules().decide(world(self.cars(1700.0, -3000.0, -500.0), ball), 2))

    def test_the_bot_defends_when_the_people_are_on_the_wrong_side_of_the_ball(self):
        ball = (0.0, -3500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        cars = self.cars(-2800.0, 1000.0, -5000.0)
        cars[0] = car(0, human=True, y=-2800.0, yaw=DOWN, speed=1400.0)
        self.assertIsNone(R.Rules().decide(world(cars, ball), 2))


class Field(unittest.TestCase):
    PADS = [(0.0, 0.0, i < 6) for i in range(34)]

    def test_the_standard_field_and_an_empty_answer_say_nothing(self):
        self.assertEqual(R.odd_field(self.PADS, [(0.0, -5120.0), (0.0, 5120.0)]), "")
        self.assertEqual(R.odd_field([], []), "")

    def test_other_pads_or_goals_are_named(self):
        self.assertIn("20 boost pads", R.odd_field(self.PADS[:20], []))
        self.assertIn("goals", R.odd_field(self.PADS, [(0.0, -4200.0), (0.0, 4200.0)]))


class NoBump(unittest.TestCase):
    def test_steers_away_from_a_mate_it_would_hit(self):
        me = car(1, y=0.0, speed=1500.0)
        human = car(0, human=True, x=60.0, y=600.0, yaw=DOWN, speed=800.0)
        rules = R.Rules()
        ov = rules.decide(world([me, human], ball=(3000.0, -3000.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)), 1)
        self.assertIsNotNone(ov)
        self.assertEqual(ov.rule, "bump")
        self.assertFalse(ov.set["boost"])
        self.assertLess(ov.set["throttle"], 1.0)
        self.assertGreater(ov.set["steer"], 0.0, "the human is a little to +x (my left, as RL is left-handed): steer towards -x")
        self.assertEqual(rules.take_events()[0][0], "near_bump")

    def test_no_bump_rule_for_cars_that_pass_or_opponents(self):
        me = car(1, y=0.0, speed=1500.0)
        beside = car(0, human=True, x=1500.0, y=0.0, speed=1500.0)
        ball = (3000.0, -3000.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        self.assertIsNone(R.Rules().decide(world([me, beside], ball), 1))
        opp = car(2, team=1, x=60.0, y=600.0, yaw=DOWN, speed=800.0)
        self.assertIsNone(R.Rules().decide(world([me, opp], ball), 1), "bumping opponents is the game")
        human = car(0, human=True, x=60.0, y=600.0, yaw=DOWN, speed=800.0)
        self.assertIsNone(R.Rules(R.Config({"noBump": False})).decide(world([me, human], ball), 1))


class Boost(unittest.TestCase):
    def scene(self, my_boost=80.0, human_boost=10.0):
        pad = (0.0, 1500.0, True)
        me = car(1, y=0.0, speed=1400.0, boost=my_boost)
        human = car(0, human=True, x=-900.0, y=1800.0, yaw=0.0, speed=1000.0, boost=human_boost)
        ball = (3000.0, -3000.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        return world([me, human], ball, pads=[pad])

    def test_leaves_a_big_pad_to_a_human_low_on_boost(self):
        ov = R.Rules().decide(self.scene(), 1)
        self.assertIsNotNone(ov)
        self.assertEqual(ov.rule, "boost")
        self.assertNotEqual(ov.steer, 0.0)

    def test_not_when_the_human_has_boost_or_i_need_it(self):
        self.assertIsNone(R.Rules().decide(self.scene(human_boost=80.0), 1))
        self.assertIsNone(R.Rules().decide(self.scene(my_boost=20.0), 1))
        self.assertIsNone(R.Rules(R.Config({"boostDiscipline": False})).decide(self.scene(), 1))


class Centre(unittest.TestCase):
    def scene(self, opp_near=False):
        ball = (2500.0, 3500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        me = car(1, x=2500.0, y=3100.0, speed=1500.0)
        human = car(0, human=True, x=0.0, y=3000.0, yaw=UP, speed=300.0)
        cars = [me, human, car(3, team=1, x=-3000.0, y=-2000.0)]
        if opp_near:
            cars.append(car(4, team=1, x=200.0, y=3200.0))
        return world(cars, ball)

    def test_aims_at_the_balls_outer_side_for_an_open_human(self):
        rules = R.Rules()
        ov = rules.decide(self.scene(), 1)
        self.assertIsNotNone(ov)
        self.assertEqual(ov.rule, "centre")
        self.assertLess(ov.steer, 0.0, "towards +x: the ball goes to the middle")
        self.assertLessEqual(abs(ov.steer), R.CENTRE_STEER)
        self.assertEqual(rules.take_events(), [("centering", {"index": 1})])

    def test_not_when_the_human_is_marked_or_it_is_off(self):
        self.assertIsNone(R.Rules().decide(self.scene(opp_near=True), 1))
        self.assertIsNone(R.Rules(R.Config({"passHelp": False})).decide(self.scene(), 1))


class Moments(unittest.TestCase):
    def test_one_mate_says_nice_shot_after_the_humans_goal(self):
        before = world([car(0, human=True), car(1), car(2), car(3, team=1)], live=False)
        after = world([car(0, human=True, goals=1), car(1), car(2), car(3, team=1)], live=False, t=10.5)
        said = []
        for mine in ({1}, {2}):
            m = R.Moments()
            m.update(before, mine)
            said += m.update(after, mine)
        self.assertEqual(len(said), 1, "exactly one of the two relays speaks")
        self.assertEqual(said[0][0], "nice_shot")
        # Regular ground goal: opponent stays quiet
        m = R.Moments()
        m.update(before, {3}, opponents_talk=True)
        self.assertEqual(m.update(after, {3}, opponents_talk=True), [], "opponents ignore ordinary goals")
        # Special goal (aerial touch): opponent acknowledges with nice_shot
        aerial_before = world([car(0, human=True, z=320.0, grounded=False, touch=10.1), car(1), car(2), car(3, team=1)], live=False)
        aerial_after = world([car(0, human=True, z=320.0, grounded=False, touch=10.1, goals=1), car(1), car(2), car(3, team=1)], live=False, t=10.5)
        m = R.Moments()
        m.update(aerial_before, {3}, opponents_talk=True)
        self.assertEqual(m.update(aerial_after, {3}, opponents_talk=True), [("nice_shot", 3)])
        m = R.Moments()
        m.update(aerial_before, {3})
        self.assertEqual(m.update(aerial_after, {3}), [], "opponents only when wanted")
        # Opponent-to-opponent 2v2 goal with assist triggers banter chain
        o_before = world([car(0, human=True), car(1), car(2, team=1), car(3, team=1)], live=False)
        o_after = world([car(0, human=True), car(1), car(2, team=1, assists=1), car(3, team=1, goals=1)], live=False, t=10.5)
        m = R.Moments()
        m.update(o_before, {2, 3}, opponents_talk=True)
        self.assertEqual(m.update(o_after, {2, 3}, opponents_talk=True), [("opp_nice_shot", 2), ("opp_great_pass", 3), ("opp_thanks_2", 2)])

    def test_own_goal_and_thanks(self):
        before = world([car(0, human=True), car(1)], live=False)
        after = world([car(0, human=True, assists=1), car(1, goals=1, own_goals=1)], live=False)
        m = R.Moments()
        m.update(before, {1})
        self.assertEqual(sorted(k for k, _ in m.update(after, {1})), ["sorry", "thanks"])

    def test_i_got_it_once_per_play(self):
        ball = (0.0, 2500.0, R.BALL_RADIUS, 0.0, 0.0, 0.0)
        cars = lambda: [car(0, human=True, y=-1500.0, speed=900.0), car(1, y=1500.0, speed=1400.0)]
        m = R.Moments()
        m.update(world(cars(), ball), {1})
        self.assertEqual(m.update(world(cars(), ball, t=10.1), {1}), [("got_it", 1)])
        self.assertEqual(m.update(world(cars(), ball, t=10.2), {1}), [], "not again in the same play")

    def test_defending_when_last_back(self):
        ball = (0.0, -2000.0, R.BALL_RADIUS, 0.0, -1500.0, 0.0)
        cars = [car(0, human=True, y=0.0), car(1, y=-4500.0), car(3, team=1, y=-1500.0, yaw=DOWN)]
        m = R.Moments()
        m.update(world(cars, ball), {1})
        self.assertEqual(m.update(world(cars, ball, t=10.1), {1}), [("defending", 1)])

    def test_speaker_is_the_same_everywhere(self):
        self.assertEqual(R.speaker([4, 2, 3], "k"), R.speaker([3, 2, 4], "k"))
        self.assertIsNone(R.speaker([], "k"))


if __name__ == "__main__":
    unittest.main()
