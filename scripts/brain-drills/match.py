"""Two copies of the brain against each other, whole matches on physics.py (1v1 to 3v3, no demos, no wall play).

    python scripts/brain-drills/match.py --old <folder of the other brain> [--n 12] [--minutes 3] [--size 1]
                                          [--tier Champion_1] [--old-tier ...]

Every pair of matches is played twice with the sides swapped. The other brain runs in its own process module space
(its files are loaded under other names), so both really play with their own code.
"""

import argparse
import importlib
import math
import os
import random
import sys
import time
from types import SimpleNamespace as NS

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from physics import BRAIN, DT, SimBall, SimCar, collide, path_of  # noqa: E402

MODULES = ("vec", "world", "motion", "hit", "perceive", "profile", "control", "blackboard", "comms", "actions", "decide",
           "kickoff", "plays", "pilot")
SMALL = [(0, -4240), (-1792, -4184), (1792, -4184), (-940, -3308), (940, -3308), (0, -2816), (-3584, -2484),
         (3584, -2484), (-1788, -2300), (1788, -2300), (-2048, -1036), (0, -1024), (2048, -1036), (-1024, 0), (1024, 0)]
BIG = [(-3584, 0), (3584, 0), (-3072, -4096), (3072, -4096), (-3072, 4096), (3072, 4096)]
SPAWNS = [(-2048, -2560, 0.25), (2048, -2560, 0.75), (-256, -3840, 0.5), (256, -3840, 0.5), (0, -4608, 0.5)]


def load(folder):
    """The brain in `folder` as a set of modules of its own."""
    saved = {m: sys.modules.pop(m) for m in MODULES if m in sys.modules}
    sys.path.insert(0, os.path.abspath(folder))
    try:
        importlib.invalidate_caches()
        out = {}
        for m in MODULES:
            if os.path.exists(os.path.join(folder, m + ".py")):
                out[m] = importlib.import_module(m)
        return NS(**out)
    finally:
        sys.path.pop(0)
        for m in MODULES:
            sys.modules.pop(m, None)
        sys.modules.update(saved)


def v3(v):
    return NS(x=v.x, y=v.y, z=v.z)


class Match:
    def __init__(self, brains, tiers, size, seed):
        self.rng = random.Random(seed)
        self.cars, self.pilots = [], []
        self.pads = [(x, y, True) for x, y in BIG] + [(x, y, False) for x, y in SMALL] + \
            [(x, -y, False) for x, y in SMALL if y]
        self.pad_t = [0.0] * len(self.pads)
        vec = sys.modules["vec"]
        for i in range(size * 2):
            team = i // size
            b = brains[team]
            field = [(b.vec.Vec(x, y, 73.0), big) for x, y, big in self.pads]
            prof = b.profile.Profile.for_tier(tiers[team], seed=self.rng.randrange(1 << 30))
            self.cars.append(SimCar(vec.Vec(0, 0, 17), index=i, team=team))
            self.pilots.append(b.pilot.Pilot(i, team, prof, field, log=print))
        self.t, self.n = 0.0, 0
        self.goals = [0, 0]
        self.touches = [0, 0]
        self.air = [0, 0]
        self.shots = [0, 0]
        self.saves = [0, 0]
        self.live = 0                   # ticks the ball is in play
        self.own_half = 0               # car ticks of those in the car's own half
        self.slow = self.alone = 0      # ticks the ball is slow in midfield; and nobody is within 1500 of it
        self.threat = None
        self.reset()

    def reset(self):
        vec = sys.modules["vec"]
        size = len(self.cars) // 2
        picks = self.rng.sample(range(5), size)
        for i, c in enumerate(self.cars):
            x, y, a = SPAWNS[picks[i % size]]
            if c.team:
                x, y, a = -x, -y, a + 1.0
            was = c.boost
            c.__init__(vec.Vec(x, y, 17.0), a * math.pi, 0.0, 33.0, c.index, c.team)
            del was
        self.ball = SimBall()
        self.phase, self.wait = "Kickoff", None
        self.pred = None

    def prediction(self):
        if self.pred is None or self.t - self.pred[0].game_seconds > 2.0:
            self.pred = [NS(game_seconds=s.t, physics=NS(location=v3(s.pos), velocity=v3(s.vel)))
                         for s in path_of(self.ball, self.t, 7.0)]
        i = max(0, int((self.t - self.pred[0].game_seconds) * 30.0))
        # the pilot thins 120 slices a second to every 4th; these are thinned already
        out = []
        for s in self.pred[i:i + 160]:
            out += [s, s, s, s]
        return NS(slices=out)

    def packet(self):
        players = []
        for c in self.cars:
            p, y, r = c.rot()
            players.append(NS(team=c.team, is_bot=True, name=str(c.index), boost=c.boost, demolished_timeout=-1.0,
                              has_jumped=c.jumped, has_dodged=c.dodged, has_double_jumped=c.doubled,
                              air_state="AirState.OnGround" if c.on_ground else "AirState.InAir",
                              latest_touch=NS(game_seconds=c.touch) if c.touch >= 0 else None, player_id=c.index,
                              physics=NS(location=v3(c.pos), velocity=v3(c.vel), angular_velocity=NS(x=0., y=0., z=0.),
                                         rotation=NS(pitch=p, yaw=y, roll=r))))
        b = self.ball
        return NS(match_info=NS(seconds_elapsed=self.t, frame_num=self.n, match_phase="MatchPhase." + self.phase),
                  balls=[NS(physics=NS(location=v3(b.pos), velocity=v3(b.vel), angular_velocity=v3(b.w)))],
                  players=players, boost_pads=[NS(is_active=t <= self.t, timer=max(0.0, t - self.t)) for t in self.pad_t],
                  teams=[NS(score=g) for g in self.goals])

    def step(self):
        pk = self.packet()
        pred = self.prediction() if self.n % 6 == 0 else self.last_pred
        self.last_pred = pred
        for i, pilot in enumerate(self.pilots):
            c, msg = pilot.step(pk, pred)
            if msg:
                for j, other in enumerate(self.pilots):
                    if j != i and self.cars[j].team == self.cars[i].team:
                        other.message(i, self.cars[i].team, msg)
            self.cars[i].step(c)
        self.t += DT
        self.n += 1
        for i, (x, y, big) in enumerate(self.pads):
            if self.pad_t[i] <= self.t:
                for c in self.cars:
                    if c.boost < 100.0 and abs(c.pos.x - x) < 200 and math.hypot(c.pos.x - x, c.pos.y - y) < (208 if big else 144) \
                            and c.pos.z < 180:
                        c.boost = min(100.0, c.boost + (100 if big else 12))
                        self.pad_t[i] = self.t + (10.0 if big else 4.0)
                        break
        if self.phase == "GoalScored":
            if self.t > self.wait:
                self.reset()
            return
        if self.phase == "Active":
            self.live += 1
            self.own_half += sum((c.pos.y < 0.0) == (c.team == 0) for c in self.cars)
            if abs(self.ball.pos.y) < 3000.0 and self.ball.vel.length() < 600.0:
                self.slow += 1
                self.alone += min(c.pos.dist2d(self.ball.pos) for c in self.cars) > 1500.0
        scored = self.ball.step()
        if scored is not None:
            self.goals[scored] += 1
            self.phase, self.wait = "GoalScored", self.t + 0.5
            self.pred = None
            self.threat = None
            return
        for c in self.cars:
            if collide(c, self.ball, self.n):
                self.pred = None
                self.phase = "Active"
                if self.t - c.touch > 0.2:
                    self.touches[c.team] += 1
                    self.air[c.team] += self.ball.pos.z > 330.0
                    if self.threat is not None and self.threat != c.team:
                        self.saves[c.team] += 1
                    self.threat = None
                    b = self.ball.copy()
                    for _ in range(300):
                        r = b.step()
                        if r is not None:
                            if r == c.team:
                                self.shots[c.team] += 1
                                self.threat = c.team
                            break
                c.touch = self.t


def play(job):
    folders, tiers, size, seconds, seed = job
    brains = [load(f) for f in folders]
    m = Match(brains, tiers, size, seed)
    for _ in range(int(seconds * 120)):
        m.step()
    return {"goals": m.goals, "shots": m.shots, "saves": m.saves, "touches": m.touches, "air": m.air,
            "live": m.live, "own_half": m.own_half / len(m.cars), "slow": m.slow, "alone": m.alone,
            "errors": sorted({x for p in m.pilots for x in p.failed})}


def compare(new, old, n=12, minutes=3.0, size=1, tier="Champion_1", old_tier=None, jobs=8):
    """Totals of `new` against `old` over n matches: {measure: [new, old]}."""
    old_tier = old_tier or tier
    todo = []
    for i in range(n):
        swap = i % 2
        todo.append(((old, new) if swap else (new, old), (old_tier, tier) if swap else (tier, old_tier), size,
                     minutes * 60.0, i // 2))
    from concurrent.futures import ProcessPoolExecutor
    out = {k: [0, 0] for k in ("goals", "shots", "saves", "touches", "air")}
    wins, errors = [0, 0, 0], set()
    with ProcessPoolExecutor(jobs) as pool:
        for i, r in enumerate(pool.map(play, todo)):
            a = i % 2
            for k in out:
                out[k][0] += r[k][a]
                out[k][1] += r[k][1 - a]
            g = r["goals"]
            wins[0 if g[a] > g[1 - a] else 1 if g[a] < g[1 - a] else 2] += 1
            errors |= set(r["errors"])
    out["wins, losses, draws"] = wins
    if errors:
        out["errors"] = sorted(errors)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--old", required=True)
    ap.add_argument("--new", default=BRAIN)
    ap.add_argument("--n", type=int, default=12)
    ap.add_argument("--minutes", type=float, default=3.0)
    ap.add_argument("--size", type=int, default=1)
    ap.add_argument("--tier", default="Champion_1")
    ap.add_argument("--old-tier", default=None)
    ap.add_argument("--jobs", type=int, default=8)
    a = ap.parse_args()
    t = time.time()
    for k, v in compare(a.new, a.old, a.n, a.minutes, a.size, a.tier, a.old_tier, a.jobs).items():
        print(f"{k:20} {v}")
    print(f"({time.time() - t:.0f} s)")


if __name__ == "__main__":
    main()
