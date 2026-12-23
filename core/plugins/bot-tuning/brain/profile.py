"""BoostHub Brain: a player's profile (pure Python).

The hub writes one JSON file per career player next to the bot's bot.toml (brain.js profileFor):

    { "player_name": "...", "difficulty_tier": "Diamond_2", "rank": 13, "temperature": 0.45,
      "reaction_delay_ms": 140, "aim_noise_radians": 0.06,
      "traits": { "aggression": 1.6, "ground_mechanics": 1.2, "air_mechanics": 0.8, "boost_greed": 1.4,
                  "defensive_discipline": 0.7, "teamplay": 1.0 } }

Anything missing or out of range falls back to the tier's own values (tiers.json, shared with the hub), so a
broken or hand-edited file still gives a sensible bot. The mechanics a tier uses (aerial height, half-flips,
dribbles, kickoff types ...) always come from tiers.json.
"""

import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
TRAITS = ("aggression", "ground_mechanics", "air_mechanics", "boost_greed", "defensive_discipline", "teamplay")
TRAIT_MIN, TRAIT_MAX = 0.0, 2.0

_TIERS = None


def tiers():
    global _TIERS
    if _TIERS is None:
        with open(os.path.join(HERE, "tiers.json"), encoding="utf-8") as f:
            _TIERS = json.load(f)["tiers"]
    return _TIERS


def tier_row(key):
    """A tier by rank index (0 Bronze I .. 21 SSL) or by name ("Diamond_2"); Diamond II when unknown."""
    rows = tiers()
    if isinstance(key, (int, float)) and not isinstance(key, bool):
        return rows[max(0, min(len(rows) - 1, int(key)))]
    if isinstance(key, str):
        k = key.strip().lower().replace(" ", "_").replace("-", "_")
        for r in rows:
            if r["tier"].lower() == k:
                return r
    return rows[13]


def _num(v, lo, hi, default):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f:   # NaN
        return default
    return max(lo, min(hi, f))


class Profile:
    __slots__ = ("name", "tier", "rank", "temperature", "reaction_delay_ms", "aim_noise", "traits", "skills",
                 "decide_hz", "seed", "yield_margin", "misread")

    def __init__(self, raw=None):
        raw = raw if isinstance(raw, dict) else {}
        row = tier_row(raw["rank"] if isinstance(raw.get("rank"), int) else raw.get("difficulty_tier"))
        self.name = str(raw.get("player_name") or "BoostHub Brain")
        self.tier = row["tier"]
        self.rank = row["rank"]
        self.temperature = _num(raw.get("temperature"), 0.02, 3.0, row["temperature"])
        self.reaction_delay_ms = _num(raw.get("reaction_delay_ms"), 0.0, 600.0, row["reaction_delay_ms"])
        self.aim_noise = _num(raw.get("aim_noise_radians"), 0.0, 0.6, row["aim_noise_radians"])
        # misjudging the ball belongs to the aim error: the plugin's setting for that one (in %) counts for both
        aim = row["aim_noise_radians"]
        self.misread = row.get("misread", 0.0) * (self.aim_noise / aim if aim > 0.0 else 1.0)
        traits = raw.get("traits") if isinstance(raw.get("traits"), dict) else {}
        self.traits = {k: _num(traits.get(k), TRAIT_MIN, TRAIT_MAX, 1.0) for k in TRAITS}
        self.skills = {k: v for k, v in row.items() if k not in ("tier", "rank", "temperature", "reaction_delay_ms",
                                                                 "aim_noise_radians")}
        self.decide_hz = _num(raw.get("decide_hz"), 10.0, 30.0, 20.0)
        self.seed = int(_num(raw.get("seed"), 0, 2 ** 31 - 1, 0))
        # how clearly first the human must be before the bot leaves the ball (the plugin's "Leave the ball from")
        self.yield_margin = _num(raw.get("yield_margin"), 0.0, 1.0, 0.25)

    def skill(self, key, default=None):
        return self.skills.get(key, default)

    @classmethod
    def load(cls, path):
        """The profile in `path`; the defaults (Diamond II) when it cannot be read."""
        try:
            with open(path, encoding="utf-8") as f:
                return cls(json.load(f))
        except (OSError, ValueError):
            return cls({})

    @classmethod
    def for_tier(cls, key, **extra):
        row = tier_row(key)
        return cls({"rank": row["rank"], **extra})
