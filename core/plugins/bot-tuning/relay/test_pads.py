"""An arena with other boost pads: what the bot is told (pads.py), alone and through the relay's sockets."""

import os
import socket
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

try:
    import rlbot.flat as flat
except ImportError:          # not the hub's Python
    flat = None

import pads as P  # noqa: E402

USUAL = [(x, y) for x, y, _ in P.STANDARD]
# made up: 20 pads in two rings, six of them at (or right beside) a usual place
ODD = [(0.0, -4240.0), (0.0, 4240.0), (-3584.0, 0.0), (3584.0, 0.0), (100.0, 1024.0), (0.0, -1100.0)] + \
      [(x, y) for x in (-2900.0, -2400.0, 2400.0, 2900.0) for y in (-3000.0, -500.0, 500.0)] + [(-500.0, 0.0), (500.0, 0.0)]


class Match(unittest.TestCase):
    def test_the_usual_field_in_any_order_is_usual(self):
        self.assertEqual(len(P.STANDARD), 34)
        self.assertEqual(sum(1 for p in P.STANDARD if p[2]), 6)
        self.assertTrue(P.usual(USUAL))
        self.assertTrue(P.usual(list(reversed(USUAL))))
        self.assertTrue(P.usual([(x + 1.5, y - 1.5) for x, y in USUAL]), "within the bots' own tolerance")

    def test_another_field_is_not(self):
        self.assertFalse(P.usual([]))
        self.assertFalse(P.usual(USUAL[:-1]))
        self.assertFalse(P.usual([(x, y + 60.0) for x, y in USUAL]))
        self.assertFalse(P.usual([USUAL[0]] * 34), "each pad at a place of its own")

    def test_each_usual_place_gets_the_arenas_pad_there(self):
        order = P.match(ODD)
        found = {USUAL[i]: ODD[j] for i, j in enumerate(order) if j is not None}
        self.assertEqual(found, {(0.0, -4240.0): (0.0, -4240.0), (0.0, 4240.0): (0.0, 4240.0), (-3584.0, 0.0): (-3584.0, 0.0),
                                 (3584.0, 0.0): (3584.0, 0.0), (0.0, 1024.0): (100.0, 1024.0), (0.0, -1024.0): (0.0, -1100.0)})
        self.assertEqual(P.match([]), [None] * 34)


def field(pads):
    return flat.CorePacket(flat.FieldInfo(boost_pads=[flat.BoostPad(location=flat.Vector3(x, y, 8.0), is_full_boost=False) for x, y in pads],
                                          goals=[flat.GoalInfo(team_num=0), flat.GoalInfo(team_num=1)])).pack()


def state(active):
    return flat.CorePacket(flat.GamePacket(boost_pads=[flat.BoostPadState(is_active=a, timer=0.0 if a else 3.0) for a in active],
                                           players=[flat.PlayerInfo(name="me", boost=42.0)],
                                           match_info=flat.MatchInfo(frame_num=77))).pack()


@unittest.skipIf(flat is None, "needs the rlbot package (run with the hub's bundled Python)")
class Messages(unittest.TestCase):
    def test_nothing_changes_on_the_usual_field(self):
        said = []
        p = P.Pads(flat, said.append)
        f, s = field(USUAL), state([True] * 34)
        self.assertIs(p.message(f, "setup"), f)
        self.assertIs(p.message(s, "packet"), s)
        self.assertIs(p.message(b"anything", "other"), b"anything")
        self.assertEqual(said, [])

    def test_on_another_field_the_bot_sees_the_one_it_knows(self):
        said = []
        p = P.Pads(flat, said.append)
        f = flat.CorePacket.unpack(p.message(field(ODD), "setup")).message
        self.assertTrue(P.usual([(b.location.x, b.location.y) for b in f.boost_pads]))
        self.assertEqual([b.is_full_boost for b in f.boost_pads], [s[2] for s in P.STANDARD])
        self.assertEqual(len(f.goals), 2, "the goals stay")
        active = [True] * len(ODD)
        active[1] = False                          # the one at (0, 4240) was just picked up
        g = flat.CorePacket.unpack(p.message(state(active), "packet")).message
        self.assertEqual(len(g.boost_pads), 34)
        by_place = {USUAL[i]: b for i, b in enumerate(g.boost_pads)}
        self.assertTrue(by_place[(0.0, -4240.0)].is_active)
        self.assertFalse(by_place[(0.0, 4240.0)].is_active)
        self.assertAlmostEqual(by_place[(0.0, 4240.0)].timer, 3.0)
        self.assertFalse(by_place[(-1024.0, 0.0)].is_active, "a pad the arena does not have is never there")
        self.assertGreater(by_place[(-1024.0, 0.0)].timer, 0.0)
        self.assertEqual((g.players[0].name, g.players[0].boost, g.match_info.frame_num), ("me", 42.0, 77), "the rest as it came")
        self.assertEqual(len(said), 1, "one line in the log")
        # the next match on the usual field: untouched again
        f = field(USUAL)
        self.assertIs(p.message(f, None), f)
        s = state([True] * 34)
        self.assertIs(p.message(s, None), s)

    def test_through_the_relay_and_only_for_bots_that_need_it(self):
        import bots_relay as B
        for own in (False, True):
            brain = B.Brain({"rules": {}, "pads": "own" if own else "usual"}, flat)
            game, server = socket.socketpair()
            bot, us = socket.socketpair()
            link = B.Link(us, server, brain, flat)
            try:
                bot.settimeout(10.0)
                game.sendall(B.framed(field(ODD)))
                game.sendall(B.framed(state([True] * len(ODD))))
                f = flat.CorePacket.unpack(B.read_message(bot)).message
                g = flat.CorePacket.unpack(B.read_message(bot)).message
                want = len(ODD) if own else 34
                self.assertEqual((len(f.boost_pads), len(g.boost_pads)), (want, want))
                self.assertFalse(brain.broken)
            finally:
                link.close()
                game.close()
                bot.close()


if __name__ == "__main__":
    unittest.main()
