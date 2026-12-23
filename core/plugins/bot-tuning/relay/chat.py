"""Bots (BoostHub): quick chat lines, picked like a player would say them.

Pure: given a moment (rules.Moments / Rules.events) it answers with a line or None. Lines are short and
varied, never the same one twice in a row, with a cooldown so a bot does not spam: a player says
"I got it!" when it matters, not at every touch. The relay puts the line into Rocket League's own chat
through our BakkesMod plugin (ingame.py), or sends it as RLBot's MatchComm `display`, which RLBotServer draws
as its own text at the top left.
"""

import random

# Each kind: (how likely it is said when it happens, whether it skips the cooldown)
KINDS = {
    "got_it": (0.6, False),
    "yours": (0.8, False),
    "take_shot": (0.8, False),
    "nice_shot": (0.92, True),
    "great_pass": (0.88, True),
    "what_save": (0.85, True),
    "defending": (0.35, False),
    "centering": (0.8, False),
    "sorry": (0.9, True),
    "thanks": (0.85, True),
    "toxic_save": (1.0, True),
    "toxic_reply": (1.0, True),
}

REACTIVE_KINDS = frozenset({"nice_shot", "great_pass", "what_save", "sorry", "thanks"})

LINES = {
    "got_it": {"en": ["I got it!", "Mine!", "Got it!"], "de": ["Hab ihn!", "Meiner!", "Ich geh!"]},
    "yours": {"en": ["All yours.", "Yours!", "Go!"], "de": ["Gehört dir.", "Deiner!", "Geh du!"]},
    "take_shot": {"en": ["Take the shot!", "Shoot!", "Go for it!"], "de": ["Schiess!", "Hau drauf!", "Mach ihn!"]},
    "nice_shot": {"en": ["Nice shot!", "Nice one!", "What a shot!", "Great shot!"],
                  "de": ["Schöner Schuss!", "Was für ein Schuss!", "Stark!", "Wow!"]},
    "great_pass": {"en": ["Great pass!", "Nice pass!", "What a pass!"],
                   "de": ["Super Pass!", "Schöner Pass!", "Starker Pass!"]},
    "what_save": {"en": ["What a save!", "Nice block!", "Great save!"],
                  "de": ["Was für eine Parade!", "Starker Block!", "Super gehalten!"]},
    "defending": {"en": ["Defending...", "I'll stay back.", "Got your back."],
                  "de": ["Ich verteidige...", "Ich bleib hinten.", "Ich sichere ab."]},
    "centering": {"en": ["Centering!", "Incoming!", "In front!"], "de": ["Flanke!", "Kommt rein!", "Vors Tor!"]},
    "sorry": {"en": ["Sorry!", "My bad.", "Oops!"], "de": ["Sorry!", "Mein Fehler.", "Ups!"]},
    "thanks": {"en": ["Thanks!", "Great pass!", "Nice pass!"], "de": ["Danke!", "Super Pass!", "Schöner Pass!"]},
    "toxic_save": {"en": ["What a save!", "Close one!", "Noooo!"], "de": ["Was für eine Parade!", "Knapp!", "Neeeein!"]},
    "toxic_reply": {"en": ["Wow!", "Okay.", "..."], "de": ["Wow!", "Okay.", "..."]},
}

def delay_for(kind, rng=None):
    """Human-like reaction delay: tactical lines are instant, reactive lines take 0.5-1.0s (rarely 2.0-3.0s)."""
    if kind not in REACTIVE_KINDS:
        return 0.0
    r = rng if rng is not None else random
    if r.random() < 0.12:
        return r.uniform(2.0, 3.0)
    return r.uniform(0.5, 1.0)

# How much a bot talks: (share of its chances it takes, seconds between two of its lines)
AMOUNTS = {"off": (0.0, 1e9), "few": (0.32, 25.0), "normal": (0.88, 10.0), "many": (1.0, 5.0)}
OPP_SHARE = {"off": 0.0, "few": 0.12, "normal": 0.24, "many": 0.55}
URGENT_GAP = 3.0           # even a line that skips the cooldown waits this long after the last one


class Chatter:
    """One car's quick chat."""

    def __init__(self, lang="en", amount="normal", seed=None):
        self.lang = lang if lang in ("de", "en") else "en"
        self.amount = amount if amount in AMOUNTS else "normal"
        self.share, self.cooldown = AMOUNTS[self.amount]
        self.opp_share = OPP_SHARE[self.amount]
        self.rng = random.Random(seed)
        self.last_at = -1e9
        self.last_line = None

    def say(self, kind, now, opponent=False, answer=False):
        """The line for a moment of this kind at game time `now`, or None (not now, not this time).
        answer: the reply that closes an exchange this car began; it does not wait after its own line."""
        eff_share = self.opp_share if opponent else self.share
        if eff_share <= 0.0 or kind not in KINDS:
            return None
        chance, urgent = KINDS[kind]
        gap = now - self.last_at
        if not answer and (gap < URGENT_GAP or (not urgent and gap < self.cooldown)):
            return None
        if self.rng.random() >= chance * eff_share:
            return None
        lines = [line for line in LINES[kind][self.lang] if line != self.last_line] or LINES[kind][self.lang]
        line = self.rng.choice(lines)
        self.last_at, self.last_line = now, line
        return line


def kind_for(event, data=None):
    """A rules event as a chat kind: leaving the ball to the human is "take the shot" in attack."""
    if event == "yours":
        return "take_shot" if data and data.get("attacking") else "yours"
    if event == "near_bump":
        return None                    # avoided: nothing to say
    return event
