"""BoostHub Brain: one moment of the match as the brain needs it (pure Python, no rlbot).

`from_packet` reads RLBot v5's GamePacket and BallPrediction by attribute names only, so the tests feed it plain
objects. Everything else (who reaches the ball when, where the ball goes) works on these snapshots.
"""

import math

from vec import (BALL_RADIUS, BOOST_PER_SECOND, DRIVE_SPEED, FIELD_X, FIELD_Y, GOAL_HALF_WIDTH, GOAL_HEIGHT, GRAVITY,
                 MAX_SPEED, Orientation, Vec, clamp, side, wrap)

REACH = 130.0              # a car touches the ball with its centre about this far from the ball's
GROUND_REACH_Z = 170.0     # a ball up to this high is hit without jumping
JUMP_REACH_Z = 300.0       # and up to this high with a plain jump
PATH_STEP = 1.0 / 30.0     # seconds between the points of the ball's path we keep (cheap on the CPU)
PATH_HORIZON = 5.0


class Car:
    __slots__ = ("index", "team", "bot", "name", "pos", "vel", "ang", "ori", "boost", "on_ground", "demolished",
                 "jumped", "flipped", "supersonic", "touch", "spawn_id", "still")

    def __init__(self, index, team, pos=None, vel=None, ang=None, rot=(0.0, 0.0, 0.0), boost=33.0, on_ground=True,
                 demolished=False, jumped=False, flipped=False, bot=True, name="", touch=-1.0, spawn_id=0):
        self.index, self.team, self.bot, self.name = index, team, bot, name
        self.pos = pos if pos is not None else Vec(0.0, 0.0, 17.0)
        self.vel = vel if vel is not None else Vec()
        self.ang = ang if ang is not None else Vec()
        self.ori = Orientation(*rot)
        self.boost = float(boost)
        self.on_ground, self.demolished = on_ground, demolished
        self.jumped, self.flipped = jumped, flipped
        self.supersonic = self.vel.length() >= 2200.0
        self.touch = touch
        self.spawn_id = spawn_id
        self.still = 0.0          # seconds it has been standing still (pilot.py)

    @property
    def human(self):
        return not self.bot

    @property
    def speed(self):
        return self.vel.length()

    @property
    def forward_speed(self):
        return self.vel.dot(self.ori.forward)

    def local(self, point):
        return self.ori.local(point - self.pos)

    def angle_to(self, point):
        """Ground angle from the car's nose to a point (+ = to the right)."""
        loc = self.local(point)
        return math.atan2(loc.y, loc.x)


class Ball:
    __slots__ = ("pos", "vel", "ang")

    def __init__(self, pos=None, vel=None, ang=None):
        self.pos = pos if pos is not None else Vec(0.0, 0.0, BALL_RADIUS)
        self.vel = vel if vel is not None else Vec()
        self.ang = ang if ang is not None else Vec()


class Slice:
    __slots__ = ("t", "pos", "vel")

    def __init__(self, t, pos, vel):
        self.t, self.pos, self.vel = t, pos, vel


class Pad:
    __slots__ = ("index", "pos", "big", "active", "timer")

    def __init__(self, index, pos, big, active=True, timer=0.0):
        self.index, self.pos, self.big, self.active, self.timer = index, pos, big, active, timer


class World:
    """`time`: game seconds. `path`: where the ball goes (absolute times), from RLBot's ball prediction when there
    is one. `kickoff`: from the countdown until the ball is first touched."""

    __slots__ = ("time", "frame", "cars", "ball", "path", "pads", "kickoff", "phase", "scores", "touch", "cache")

    def __init__(self, time=0.0, cars=(), ball=None, path=None, pads=(), kickoff=False, phase="active", frame=0,
                 scores=(0, 0), touch=None):
        self.time, self.frame = time, frame
        self.cars = list(cars)
        self.ball = ball if ball is not None else Ball()
        self.path = path if path is not None else simple_path(self.ball, time)
        self.pads = list(pads)
        self.kickoff, self.phase = kickoff, phase
        self.scores = scores
        self.touch = touch            # (car index, game seconds) of the newest touch, or None
        self.cache = {}               # intercepts already worked out for this moment

    def car(self, index):
        for c in self.cars:
            if c.index == index:
                return c
        return None

    def mates(self, me):
        return [c for c in self.cars if c.team == me.team and c.index != me.index and not c.demolished]

    def opponents(self, me):
        return [c for c in self.cars if c.team != me.team and not c.demolished]

    def ball_at(self, t):
        """The ball's path point at (absolute) time t, or the last one."""
        path = self.path
        if not path:
            return Slice(t, self.ball.pos, self.ball.vel)
        if t <= path[0].t:
            return path[0]
        i = int((t - path[0].t) / max(1e-6, (path[-1].t - path[0].t) / max(1, len(path) - 1)))
        i = max(0, min(len(path) - 1, i))
        while i + 1 < len(path) and path[i + 1].t <= t:
            i += 1
        while i > 0 and path[i].t > t:
            i -= 1
        return path[i]


# ---------------------------------------------------------------- the ball's path


def simple_path(ball, now, horizon=PATH_HORIZON, step=PATH_STEP):
    """Where the ball goes if nobody touches it, roughly (gravity, floor, walls, no spin): for the tests and for a
    moment without RLBot's prediction."""
    x, y, z = ball.pos.x, ball.pos.y, ball.pos.z
    vx, vy, vz = ball.vel.x, ball.vel.y, ball.vel.z
    out = [Slice(now, Vec(x, y, z), Vec(vx, vy, vz))]
    t = 0.0
    for _ in range(int(round(horizon / step))):
        t += step
        x += vx * step
        y += vy * step
        z += vz * step - 0.5 * GRAVITY * step * step
        vz -= GRAVITY * step
        if z < BALL_RADIUS:
            z = BALL_RADIUS
            if abs(vz) > 120.0:
                vz = -vz * 0.6
                vx *= 0.9          # a bounce takes some of the speed
                vy *= 0.9
            else:
                vz = 0.0
                vx *= 1.0 - 0.15 * step   # rolling
                vy *= 1.0 - 0.15 * step
        if abs(x) > FIELD_X - BALL_RADIUS:
            x = math.copysign(FIELD_X - BALL_RADIUS, x)
            vx = -vx * 0.6
        if abs(y) > FIELD_Y - BALL_RADIUS:
            if abs(x) < GOAL_HALF_WIDTH and z < GOAL_HEIGHT:
                out.append(Slice(now + t, Vec(x, y, z), Vec(vx, vy, vz)))
                break
            y = math.copysign(FIELD_Y - BALL_RADIUS, y)
            vy = -vy * 0.6
        out.append(Slice(now + t, Vec(x, y, z), Vec(vx, vy, vz)))
    return out


def path_from_prediction(prediction, every=4, horizon=PATH_HORIZON):
    """RLBot's BallPrediction (120 slices a second) thinned to every `every`th slice: the brain looks at the ball's
    path 15-30 times a second, so a point every 1/30 s is plenty and costs a quarter."""
    slices = getattr(prediction, "slices", None)
    if not slices:
        return None
    out = []
    t0 = None
    for i in range(0, len(slices), every):
        s = slices[i]
        if t0 is None:
            t0 = s.game_seconds
        elif s.game_seconds - t0 > horizon:
            break
        p, v = s.physics.location, s.physics.velocity
        out.append(Slice(s.game_seconds, Vec(p.x, p.y, p.z), Vec(v.x, v.y, v.z)))
    return out or None


def goal_bound(path, team):
    """The first point of the path inside the goal `team` defends, or None: a shot on target."""
    for s in path or ():
        if -side(team) * s.pos.y > FIELD_Y - BALL_RADIUS - 20.0 and abs(s.pos.x) < GOAL_HALF_WIDTH + 60.0 and \
                s.pos.z < GOAL_HEIGHT + 40.0:
            return s
    return None


# ---------------------------------------------------------------- reaching things


def eta(car, target, boost_ok=True):
    """Seconds the car needs to drive to `target` on the ground: a turn, then driving as fast as it can. A human
    estimate (no paths around the ball); used to compare cars and to pick an intercept."""
    if car.demolished:
        return math.inf
    off = target - car.pos
    dist = math.hypot(off.x, off.y)
    d = max(0.0, dist - REACH)
    ang = abs(car.angle_to(target)) if dist > 1.0 else 0.0
    speed = max(0.0, car.forward_speed)
    turn = ang / math.pi * (0.55 + speed / MAX_SPEED * 0.6)
    v0 = speed * max(0.0, math.cos(ang))
    boosted = boost_ok and car.boost > 1.0
    top = MAX_SPEED if boosted else DRIVE_SPEED
    acc = 1700.0 if boosted else 950.0
    # boost runs out: past what the tank gives, the throttle's top speed
    reach_boosted = car.boost / BOOST_PER_SECOND * top if boosted else math.inf
    v0 = min(v0, top)
    t_acc = (top - v0) / acc
    d_acc = (v0 + top) / 2.0 * t_acc
    if d <= d_acc:
        drive = (-v0 + math.sqrt(v0 * v0 + 2.0 * acc * d)) / acc
    else:
        rest = d - d_acc
        if rest > reach_boosted:
            drive = t_acc + reach_boosted / top + (rest - reach_boosted) / DRIVE_SPEED
        else:
            drive = t_acc + rest / top
    t = turn + drive
    if not car.on_ground:
        t += 0.25 + max(0.0, car.pos.z - 50.0) / 1200.0
    return t


def reach_time(car, s_pos, aerial_height=2000.0):
    """Seconds the car needs to touch a ball at `s_pos`: driving there, plus getting up to it."""
    t = eta(car, s_pos)
    z = s_pos.z
    if z > GROUND_REACH_Z:
        if z > aerial_height:
            return math.inf
        if z <= JUMP_REACH_Z:
            t += 0.15
        else:
            if car.boost < 15.0:
                return math.inf
            t += 0.25 + (z - JUMP_REACH_Z) / 900.0
    return t


class Intercept:
    __slots__ = ("t", "pos", "vel", "dt", "slack")

    def __init__(self, t, pos, vel, dt, slack):
        self.t, self.pos, self.vel = t, pos, vel
        self.dt = dt          # seconds from now
        self.slack = slack    # seconds the car would be early (>= 0)


def intercept(car, world, aerial_height=2000.0, now=None):
    """The first point of the ball's path the car can be at in time, or the point it is late for least. Looked at
    every third point first (0.1 s), then refined; remembered for this moment of the world (cheap on the CPU)."""
    now = world.time if now is None else now
    key = (car.index, aerial_height, now, car.pos.x, car.pos.y)
    hit = world.cache.get(key)
    if hit is not None:
        return hit
    path = world.path
    out = None
    best = None
    prev = -1
    n = len(path)
    i = 0
    while i < n:
        s = path[i]
        dt = s.t - now
        if dt >= 0.0:
            need = reach_time(car, s.pos, aerial_height)
            if need <= dt:
                # refine between the last coarse point and this one
                for j in range(max(prev + 1, 0), i):
                    sj = path[j]
                    dtj = sj.t - now
                    if dtj < 0.0:
                        continue
                    nj = reach_time(car, sj.pos, aerial_height)
                    if nj <= dtj:
                        s, dt, need = sj, dtj, nj
                        break
                out = Intercept(s.t, s.pos, s.vel, dt, dt - need)
                break
            if need == math.inf:
                # too high for this car: how late it would be under it, plus the height it cannot reach (finite, so
                # a ball high in the air still has an order of who is nearest)
                need = eta(car, s.pos) + max(0.0, s.pos.z - min(aerial_height, 2000.0)) / 300.0
            if best is None or need - dt < best[0]:
                best = (need - dt, s)
            prev = i
        i += 3 if i + 3 < n or i == n - 1 else n - 1 - i
    if out is None:
        if best is None:
            b = world.ball
            late = min(30.0, eta(car, b.pos) + max(0.0, b.pos.z - JUMP_REACH_Z) / 300.0)
            out = Intercept(now + late, b.pos, b.vel, late, -late)
        else:
            late, s = best
            out = Intercept(s.t + late, s.pos, s.vel, s.t - now + late, -late)
    world.cache[key] = out
    return out


def facing(car, point):
    return math.cos(car.angle_to(point))


# ---------------------------------------------------------------- from RLBot's packet


def _vec(v):
    return Vec(v.x, v.y, v.z)


def car_of(i, p):
    """One car of the packet (PlayerInfo) as a Car."""
    ph = p.physics
    r = ph.rotation
    t = p.latest_touch.game_seconds if getattr(p, "latest_touch", None) is not None else -1.0
    air = str(p.air_state).split(".")[-1].lower()
    return Car(i, p.team, pos=_vec(ph.location), vel=_vec(ph.velocity), ang=_vec(ph.angular_velocity),
               rot=(r.pitch, r.yaw, r.roll), boost=p.boost, on_ground=air == "onground",
               demolished=p.demolished_timeout > 0.0, jumped=bool(p.has_jumped),
               flipped=bool(p.has_dodged or p.has_double_jumped), bot=bool(p.is_bot), name=p.name, touch=t,
               spawn_id=getattr(p, "player_id", 0))


def from_packet(packet, field_pads=None, prediction=None, kickoff_hint=None, every=4):
    """A World from RLBot v5's GamePacket. `field_pads`: [(location Vec, is_full_boost)] of FieldInfo.
    `kickoff_hint`: the caller's memory of whether the kickoff is still on (it ends at the first touch)."""
    info = packet.match_info
    phase = str(info.match_phase).split(".")[-1].lower()
    ball = Ball()
    if packet.balls:
        b = packet.balls[0].physics
        ball = Ball(_vec(b.location), _vec(b.velocity), _vec(b.angular_velocity))
    cars = []
    touch = None
    for i, p in enumerate(packet.players):
        c = car_of(i, p)
        cars.append(c)
        t = c.touch
        if t >= 0.0 and (touch is None or t > touch[1]):
            touch = (i, t)
    pads = []
    if field_pads:
        states = packet.boost_pads
        for i, (loc, big) in enumerate(field_pads):
            if i < len(states):
                pads.append(Pad(i, loc, big, bool(states[i].is_active), float(states[i].timer)))
    kickoff = phase in ("countdown", "kickoff")
    if kickoff_hint is not None and phase == "active":
        kickoff = kickoff_hint
    now = info.seconds_elapsed
    path = path_from_prediction(prediction, every) if prediction is not None else None
    if path and path[-1].t < now:
        path = None              # an old prediction (a kickoff reset): our own until a new one comes
    return World(time=now, frame=info.frame_num, cars=cars, ball=ball, path=path, pads=pads, kickoff=kickoff,
                 phase=phase, scores=tuple(t.score for t in packet.teams), touch=touch)


def pads_from_field(field_info):
    return [(_vec(p.location), bool(p.is_full_boost)) for p in field_info.boost_pads]


def heading_error(car, target):
    return abs(wrap(car.angle_to(target)))


def clamp_field(p, margin=150.0):
    return Vec(clamp(p.x, -FIELD_X + margin, FIELD_X - margin), clamp(p.y, -FIELD_Y + margin, FIELD_Y - margin), p.z)
