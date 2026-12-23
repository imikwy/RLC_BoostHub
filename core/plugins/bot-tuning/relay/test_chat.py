"""Tests of the quick chat (chat.py), no game needed."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import chat as C  # noqa: E402


class Chat(unittest.TestCase):
    def test_off_says_nothing(self):
        c = C.Chatter("de", "off", seed=1)
        self.assertTrue(all(c.say(k, t * 100.0) is None for t, k in enumerate(C.KINDS)))

    def test_lines_in_the_chosen_language(self):
        c = C.Chatter("de", "many", seed=3)
        said = [c.say("nice_shot", t * 10.0) for t in range(40)]
        said = [s for s in said if s]
        self.assertTrue(said)
        self.assertTrue(all(s in C.LINES["nice_shot"]["de"] for s in said))
        c = C.Chatter("fr", "many", seed=3)
        self.assertEqual(c.lang, "en", "a language without lines falls back to English")

    def test_cooldown_and_no_repeats(self):
        c = C.Chatter("en", "normal", seed=5)
        first = None
        t = 0.0
        while first is None:
            first = c.say("got_it", t)
            t += 30.0
        self.assertIsNone(c.say("got_it", t - 30.0 + 1.0), "within the cooldown")
        self.assertIsNone(c.say("nice_shot", t - 30.0 + 1.0), "nothing at all within 3 s")
        last = first
        for i in range(30):
            s = c.say("got_it", t + i * 30.0)
            if s:
                self.assertNotEqual(s, last, "never the same line twice in a row")
                last = s

    def test_urgent_lines_skip_the_cooldown(self):
        c = C.Chatter("en", "few", seed=7)
        c.last_at = 0.0
        self.assertIsNone(c.say("defending", 5.0), "few: 25 s between ordinary lines")
        hits = sum(1 for i in range(200) if C.Chatter("en", "few", seed=i).say("nice_shot", 5.0))
        self.assertGreater(hits, 40)
        self.assertLess(hits, 120, "few: well under half the chances")

    def test_more_talk_with_many(self):
        count = lambda amount: sum(1 for i in range(300) if C.Chatter("en", amount, seed=i).say("got_it", 100.0))
        self.assertLess(count("few"), count("normal"))
        self.assertLess(count("normal"), count("many"))

    def test_kind_for(self):
        self.assertEqual(C.kind_for("yours", {"attacking": True}), "take_shot")
        self.assertEqual(C.kind_for("yours", {"attacking": False}), "yours")
        self.assertIsNone(C.kind_for("near_bump", {}))

    def test_every_kind_has_short_lines_in_both_languages_swiss_spelling(self):
        for kind in C.KINDS:
            for lang in ("de", "en"):
                lines = C.LINES[kind][lang]
                self.assertGreaterEqual(len(lines), 3, f"{kind}/{lang}: variety")
                for line in lines:
                    self.assertLessEqual(len(line), 24, line)
                    self.assertNotIn("ß", line)


    def test_answer_closes_the_exchange(self):
        """The one who said "nice shot" may say thanks right after it; any other second line still waits."""
        said = answered = 0
        for seed in range(400):
            c = C.Chatter("en", "many", seed=seed)
            if c.say("nice_shot", 100.0, opponent=True) is None:
                continue
            said += 1
            self.assertIsNone(c.say("thanks", 100.0, opponent=True))
            answered += c.say("thanks", 100.0, opponent=True, answer=True) is not None
        self.assertGreater(said, 50)
        self.assertGreater(answered, 20)


if __name__ == "__main__":
    unittest.main()
