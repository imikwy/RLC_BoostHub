"""BoostHub Brain's drills: every play on its own, in hundreds of random situations, on physics.py.

The brain's choice is fixed ("shoot", "aerial" ...), only the execution (plays.Executor, the shipped code) drives. So
a drill answers one question: when the bot has decided to do this, does it manage it? A number that is low here is a
weak controller, not a bad decision.

    python scripts/brain-drills/drills.py                       all drills, 200 situations each, Champion I hands
    python scripts/brain-drills/drills.py aerial --n 600 --tier Diamond_2
    python scripts/brain-drills/drills.py --brain <folder>      the same situations with another copy of the brain

The same seed gives the same situations, so two versions of the brain can be compared directly.
"""

import argparse
import math
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))      # the hub's Python does not do that itself
if "--brain" in sys.argv:            # before anything imports the brain
    sys.path.insert(0, os.path.abspath(sys.argv[sys.argv.index("--brain") + 1]))
    import vec  # noqa: F401

from physics import DT, SimBall, SimCar, collide, path_of  # noqa: E402

import actions as A  # noqa: E402
from decide import Choice  # noqa: E402
from plays import Executor  # noqa: E402
from profile import Profile  # noqa: E402
from vec import BALL_RADIUS, FIELD_Y, Vec  # noqa: E402
from world import Ball, Pad, World, eta, intercept  # noqa: E402

DECIDE = 6                 # ticks between two decision steps (20 a second)
BIG_PADS = [(-3584, 0), (3584, 0), (-3072, -4096), (3072, -4096), (-3072, 4096), (3072, 4096)]


class Drill:
    """One situation: my car (index 0, team 0, attacks +y), the ball, maybe opponents. `keep`: the fixed action."""

    def __init__(self, action, car, ball, profile, opps=(), limit=6.0, aim=0.0, seed=0, kickoff=False):
        self.action, self.me, self.ball, self.profile = action, car, ball, profile
        self.opps = list(opps)               # [(SimCar, policy(sim, car) -> Controls)]
        self.limit = limit
        self.exe = Executor(0, profile, seed=seed)
        self.t, self.n = 0.0, 0
        self.path = None
        self.path_t = -1.0
        self.kickoff = kickoff
        self.first = None                    # my first touch: (time, ball speed after it, ball pos, car speed)
        self.touches = 0
        self.last_touch = -1.0
        self.their_touch = None
        self.scored = None
        self.world = None
        noise = profile.aim_noise            # the rank's aim error, one per action as in decide.py
        aim += max(-2.5 * noise, min(2.5 * noise, random.Random(f"aim-{action}-{seed}").gauss(0.0, noise)))
        self.choice = Choice(action, 1.0, 0.0, {}, aim)
        self.pads = [Pad(i, Vec(x, y, 73.0), True) for i, (x, y) in enumerate(BIG_PADS)]

    def look(self):
        if self.path is None or self.t - self.path_t > 3.0:
            self.path, self.path_t = path_of(self.ball, self.t), self.t
        path = [s for s in self.path if self.t - 1e-6 <= s.t <= self.t + 5.0]
        cars = [self.me.car()] + [o.car() for o, _ in self.opps]
        touch = max(((c.index, c.touch) for c in cars if c.touch >= 0.0), key=lambda x: x[1], default=None)
        return World(time=self.t, cars=cars, ball=Ball(self.ball.pos.copy(), self.ball.vel.copy()), path=path,
                     pads=self.pads, kickoff=self.kickoff, touch=touch)

    def step(self):
        if self.n % DECIDE == 0:
            w = self.world = self.look()
            if not self.kickoff:
                s = A.Situation(w, w.cars[0], self.profile)
                if self.n == 0:
                    if self.action == A.GET_BOOST:
                        self.choice.memo["pad"] = s.pad
                    if self.action == A.DEMO_CHASE:
                        self.choice.memo["target"] = 1
                self.exe.plan(self.choice, s, w)
        c = self.exe.tick(self.me.car(), self.world, self.t)
        self.me.step(c)
        for o, policy in self.opps:
            o.step(policy(self, o))
        if self.scored is None:
            self.scored = self.ball.step()
        self.t += DT
        self.n += 1
        for o in [self.me] + [o for o, _ in self.opps]:
            speed = o.vel.length()
            if self.scored is None and collide(o, self.ball, self.n):
                self.path = None
                self.kickoff = False
                o.touch = self.t
                if o is self.me:
                    if self.t - self.last_touch > 0.15:
                        self.touches += 1
                    self.last_touch = self.t
                    if self.first is None:
                        self.first = (self.t, None, self.ball.pos.copy(), speed)
                elif self.their_touch is None:
                    self.their_touch = self.t
        if self.first is not None and self.first[1] is None and self.t - self.last_touch > 0.04:
            self.first = (self.first[0], self.ball.vel.copy()) + self.first[2:]
        return c

    def run(self, until=None):
        while self.t < self.limit and not (until and until(self)):
            self.step()
        return self


def on_target(ball, team=0, seconds=5.0):
    """Does the ball, left alone, go into the goal `team` attacks (True), or how far beside it does it end (uu)?"""
    b = ball.copy()
    for _ in range(int(seconds * 120)):
        r = b.step()
        if r is not None:
            return r == team
    return False


def drive_at_ball(sim, car):
    """A plain opponent: straight at the ball."""
    from control import drive
    c = car.car()
    lead = min(1.0, c.pos.dist2d(sim.ball.pos) / 1600.0)
    return drive(c, sim.ball.pos + sim.ball.vel * lead, 1500.0, boost_ok=False)


# ---------------------------------------------------------------- the drills: (rng, profile, seed) -> {measure: value}


def _spread(rng, lo, hi):
    return rng.uniform(lo, hi) * rng.choice((-1.0, 1.0))


def _behind(rng, ball, lo, hi, wide=1.0):
    """A car somewhere on its own side of the ball, looking roughly at it."""
    a = -math.pi / 2 + rng.uniform(-wide, wide)
    d = rng.uniform(lo, hi)
    p = Vec(max(-3700.0, min(3700.0, ball.x + math.cos(a) * d)), max(-4900.0, ball.y + math.sin(a) * d), 17.0)
    yaw = math.atan2(ball.y - p.y, ball.x - p.x) + rng.uniform(-0.6, 0.6)
    return p, yaw


def shoot(rng, prof, seed):
    ball = SimBall(Vec(_spread(rng, 0, 2200), rng.uniform(-500, 3200), BALL_RADIUS),
                   Vec(_spread(rng, 0, 700), rng.uniform(-500, 700), rng.choice((0.0, rng.uniform(200, 700)))))
    p, yaw = _behind(rng, ball.pos, 900, 3000)
    d = Drill(A.SHOOT, SimCar(p, yaw, rng.uniform(0, 1500), rng.uniform(20, 80)), ball, prof, limit=6.0, seed=seed)
    plan = intercept(d.me.car(), d.look()).dt
    d.run(lambda s: s.first and s.first[1])
    if not d.first or not d.first[1]:
        return {"touch": 0.0, "goal": 0.0}
    v = d.first[1]
    aim = A.shot_direction(d.first[2], 0)
    return {"touch": 1.0, "goal": float(on_target(d.ball)), "ball speed": v.length(), "late": d.first[0] - plan,
            "angle off": math.degrees(math.acos(max(-1.0, min(1.0, v.flat().normal().dot(aim)))))}


def _incoming(rng):
    """A shot at our goal and a car that is somewhere between midfield and the goal."""
    y = rng.uniform(-2200, 1500)
    start = Vec(_spread(rng, 0, 2500), y, rng.uniform(BALL_RADIUS, 300))
    goal = Vec(_spread(rng, 0, 650), -FIELD_Y - 100, 0)
    speed = rng.uniform(900, 2000)
    way = (goal - start).flat()
    t = way.length() / speed
    vz = rng.uniform(0, 0.9) * 325.0 * t * 0.5
    v = way * (1.0 / t) + Vec(0, 0, vz)
    return SimBall(start, v), t


def save(rng, prof, seed):
    """Only shots that go in when nobody touches them."""
    while True:
        ball, t = _incoming(rng)
        if on_target(ball, team=1):
            break
    p = Vec(_spread(rng, 0, 2000), rng.uniform(-4600, min(-1500, ball.pos.y + 800)), 17.0)
    yaw = rng.uniform(-math.pi, math.pi)
    d = Drill(A.SAVE, SimCar(p, yaw, rng.uniform(0, 1200), rng.uniform(10, 70)), ball, prof, limit=t * 1.8 + 1.0,
              seed=seed)
    it = intercept(d.me.car(), d.look(), 300.0)
    d.run(lambda s: s.scored is not None or (s.first and s.first[1] and s.t > s.first[0] + 1.5))
    out = {"saved": float(d.scored is None and not on_target(d.ball, team=1)), "touch": float(d.first is not None)}
    if it.slack >= 0.0:
        out["saved when in reach"] = out["saved"]
    if d.first and d.first[1]:
        out["sent away"] = float(d.first[1].y > 0.0)
    return out


def clear(rng, prof, seed):
    ball = SimBall(Vec(_spread(rng, 0, 3000), rng.uniform(-4600, -2500), BALL_RADIUS),
                   Vec(_spread(rng, 0, 600), rng.uniform(-300, 300), rng.choice((0.0, rng.uniform(200, 800)))))
    p = Vec(_spread(rng, 0, 1500), rng.uniform(-4900, -3000), 17.0)
    d = Drill(A.CLEAR, SimCar(p, rng.uniform(-math.pi, math.pi), rng.uniform(0, 1000), rng.uniform(10, 60)), ball,
              prof, limit=6.0, seed=seed)
    d.run(lambda s: s.scored is not None or (s.first and s.first[1] and s.t > s.first[0] + 2.0))
    return {"touch": float(d.first is not None), "own goal": float(d.scored == 1),
            "out of the third": float(d.scored != 1 and d.first is not None and d.ball.pos.y > -2000.0),
            "seconds": d.first[0] if d.first else d.limit}


def challenge(rng, prof, seed):
    ball = SimBall(Vec(_spread(rng, 0, 2500), rng.uniform(-1500, 1500), BALL_RADIUS))
    dist = rng.uniform(900, 2200)
    p, yaw = _behind(rng, ball.pos, dist, dist, 0.7)
    a = math.pi / 2 + rng.uniform(-0.7, 0.7)
    q = Vec(max(-3800, min(3800, ball.pos.x + math.cos(a) * dist)), ball.pos.y + math.sin(a) * dist, 17.0)
    opp = SimCar(q, math.atan2(ball.pos.y - q.y, ball.pos.x - q.x), 900.0, 0.0, index=1, team=1)
    d = Drill(A.CHALLENGE, SimCar(p, yaw, 900.0, rng.uniform(20, 60)), ball, prof, [(opp, drive_at_ball)], limit=4.5,
              seed=seed)
    y0 = ball.pos.y
    d.run(lambda s: s.scored is not None or (s.first and s.t > s.first[0] + 1.0))
    first = d.first is not None and (d.their_touch is None or d.first[0] <= d.their_touch + 0.02)
    return {"there first": float(first), "won": float(d.first is not None and (d.scored == 0 or d.ball.pos.y > y0 + 200))}


def aerial(rng, prof, seed):
    top = float(prof.skill("aerial_height", 1000))
    while True:
        ball = SimBall(Vec(_spread(rng, 0, 2000), rng.uniform(-1500, 3000), rng.uniform(300, 1000)),
                       Vec(_spread(rng, 0, 500), rng.uniform(-400, 600), rng.uniform(300, 1100)))
        p, yaw = _behind(rng, ball.pos, 700, 2600, 0.7)
        d = Drill(A.AERIAL, SimCar(p, yaw, rng.uniform(300, 1500), rng.uniform(45, 100)), ball, prof, limit=5.0,
                  seed=seed)
        w = d.look()
        it = A.Situation(w, w.cars[0], prof).air
        if it.slack >= 0.0 and 330.0 < it.pos.z < top:
            break
    d.run(lambda s: (s.first and s.first[1]) or s.t > it.dt + 1.5)
    hit = d.first is not None and d.first[2].z > 280.0
    out = {"hit in the air": float(hit), "goal": 0.0}
    if hit and d.first[1]:
        v = d.first[1]
        aim = A.shot_direction(d.first[2], 0)
        out.update({"goal": float(on_target(d.ball)), "ball speed": v.length(),
                    "angle off": math.degrees(math.acos(max(-1.0, min(1.0, v.flat().normal().dot(aim)))))})
    # lands on its wheels again, how long after the touch
    if hit:
        t0 = d.t
        d.action = d.choice.action = A.ROTATE_BACK
        d.limit = d.t + 4.0
        d.run(lambda s: s.me.on_ground)
        out["landing"] = d.t - t0
    return out


def dribble(rng, prof, seed):
    """The ball rolls slowly in front of the car, nobody near: carry it towards their goal."""
    ball = SimBall(Vec(_spread(rng, 0, 1500), rng.uniform(-2500, 0), BALL_RADIUS))
    p, yaw = _behind(rng, ball.pos, 400, 900, 0.3)
    ball.vel = Vec(_spread(rng, 0, 100), rng.uniform(300, 700), rng.uniform(0, 300))
    d = Drill(A.DRIBBLE, SimCar(p, yaw, rng.uniform(400, 800), 40.0), ball, prof, limit=6.0, seed=seed)
    near = roof = 0
    y0 = ball.pos.y
    while d.t < d.limit and d.scored is None:
        d.step()
        gap = d.me.pos.dist2d(ball.pos)
        near += gap < 350.0
        roof += gap < 150.0 and 110.0 < ball.pos.z < 220.0
    return {"ball kept close": near * DT / d.t, "on the roof": roof * DT / d.t, "metres won": (ball.pos.y - y0) / 100.0,
            "goal": float(d.scored == 0)}


def flick(rng, prof, seed):
    """The ball already on the roof, an opponent close: flick it past."""
    v = rng.uniform(700, 1300)
    me = SimCar(Vec(_spread(rng, 0, 1200), rng.uniform(500, 2500), 17.0), math.pi / 2 + rng.uniform(-0.2, 0.2), v, 40.0)
    ball = SimBall(me.pos + me.f * rng.uniform(0, 35) + me.r * rng.uniform(-20, 20) + Vec(0, 0, 135.0), me.vel.copy())
    opp = SimCar(me.pos + Vec(0, 950, 0), -math.pi / 2, 0.0, 0.0, index=1, team=1)
    d = Drill(A.DRIBBLE, me, ball, prof, [(opp, lambda s, c: _still())], limit=1.1, seed=seed)
    d.run()
    v1 = ball.vel
    return {"faster by": v1.length() - v, "over the opponent": float(ball.pos.z > 180.0 or ball.pos.y > opp.pos.y),
            "goal": float(d.scored == 0 or (d.scored is None and on_target(ball)))}


def _still():
    from control import Controls
    return Controls()


def demo(rng, prof, seed):
    me = SimCar(Vec(_spread(rng, 0, 2500), rng.uniform(-3000, 1000), 17.0), rng.uniform(0.4, 2.7), rng.uniform(800, 1800),
                rng.uniform(40, 100))
    a = rng.uniform(0.2, 2.9)
    dist = rng.uniform(1200, 2600)
    q = me.pos + Vec(math.cos(a) * dist, math.sin(a) * dist, 0.0)
    q = Vec(max(-3300, min(3300, q.x)), q.y, 17.0)
    opp = SimCar(q, rng.uniform(-math.pi, math.pi), 1200.0, 0.0, index=1, team=1)
    from control import Controls
    bend = rng.uniform(-0.25, 0.25)
    d = Drill(A.DEMO_CHASE, me, SimBall(Vec(-3900, -4900, BALL_RADIUS)), prof,
              [(opp, lambda s, c: Controls(throttle=1.0, steer=bend))], limit=4.0, seed=seed)
    d.run(lambda s: s.me.pos.dist(opp.pos) < 120.0)
    hit = me.pos.dist(opp.pos) < 120.0
    return {"bumped": float(hit), "demolished": float(hit and me.vel.length() > 2190.0)}


def _travel(action):
    def run(rng, prof, seed):
        ball = SimBall(Vec(_spread(rng, 500, 3000), rng.uniform(1000, 4000), BALL_RADIUS))
        p = Vec(_spread(rng, 0, 3500), rng.uniform(-1000, 4000), 17.0)
        d = Drill(action, SimCar(p, rng.uniform(-math.pi, math.pi), rng.uniform(0, 1800), rng.uniform(0, 60)), ball, prof,
                  limit=8.0, seed=seed)
        d.step()
        plan = eta(d.me.car(), d.exe.plan_.pos, boost_ok=False)
        r = 200.0 if action == A.GET_BOOST else 500.0
        d.run(lambda s: s.exe.plan_.pos is not None and s.me.pos.dist2d(s.exe.plan_.pos) < r)
        return {"arrived": float(d.t < d.limit), "seconds": d.t, "slower than planned": d.t - plan}
    return run


SPAWNS = ((-2048.0, -2560.0, math.pi / 4), (2048.0, -2560.0, 3 * math.pi / 4), (-256.0, -3840.0, math.pi / 2),
          (256.0, -3840.0, math.pi / 2), (0.0, -4608.0, math.pi / 2))


def kickoff(rng, prof, seed):
    x, y, yaw = SPAWNS[seed % 5]
    d = Drill(A.KICKOFF, SimCar(Vec(x, y, 17.0), yaw, 0.0, 33.0), SimBall(), prof, limit=5.0, seed=(seed // 5) * 7,
              kickoff=True)
    d.run(lambda s: s.first is not None)
    name = "diagonal" if abs(x) > 1000 else "back corner" if abs(x) > 100 else "far back"
    return {"touch": float(d.first is not None), name + " (s)": d.t, "speed at the ball": d.first[3] if d.first else 0.0}


DRILLS = {"shoot": shoot, "clear": clear, "save": save, "challenge": challenge, "aerial": aerial, "dribble": dribble,
          "flick": flick, "demo": demo, "rotate": _travel(A.ROTATE_BACK), "boost": _travel(A.GET_BOOST),
          "kickoff": kickoff}


def situation(name, i, tier):
    """Situation number i of a drill (the same for every version of the brain)."""
    return DRILLS[name](random.Random(f"{name}-{i}"), Profile.for_tier(tier), i)


def _chunk(job):
    name, a, b, tier = job
    return name, [situation(name, i, tier) for i in range(a, b)]


def measure(names, n=200, tier="Champion_1", jobs=None):
    """{drill: {measure: average}} over n situations each, on several processes."""
    todo = [(name, a, min(n, a + 25), tier) for name in names for a in range(0, n, 25)]
    jobs = jobs or max(1, min(8, (os.cpu_count() or 2) // 2))
    rows = {name: [] for name in names}
    if jobs == 1:
        for job in todo:
            rows[job[0]] += _chunk(job)[1]
    else:
        from concurrent.futures import ProcessPoolExecutor
        with ProcessPoolExecutor(jobs) as pool:
            for name, part in pool.map(_chunk, todo):
                rows[name] += part
    out = {}
    for name, rs in rows.items():
        keys = []
        for r in rs:
            keys += [k for k in r if k not in keys]
        out[name] = {k: sum(r[k] for r in rs if k in r) / sum(1 for r in rs if k in r) for k in keys}
    return out


def show(res):
    for name, m in res.items():
        print(f"{name:10}", "  ".join(f"{k} {v:.0%}" if 0.0 <= v <= 1.0 and k not in ("late", "landing")
                                      and "(s)" not in k and "slower" not in k
                                      else f"{k} {v:.2f}" if abs(v) < 20 else f"{k} {v:.0f}" for k, v in m.items()))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("drills", nargs="*", help=", ".join(DRILLS))
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--tier", default="Champion_1")
    ap.add_argument("--jobs", type=int, default=None)
    ap.add_argument("--brain", help="folder of another copy of the brain")
    a = ap.parse_args()
    t = time.time()
    show(measure(a.drills or list(DRILLS), a.n, a.tier, a.jobs))
    print(f"({time.time() - t:.0f} s)")


if __name__ == "__main__":
    main()
