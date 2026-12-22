"""BoostHub Brain: which touch of the ball to go for (pure Python, test_hit.py).

A person does not think in lines behind the ball: they drive at it and hit the side of it that sends it the right
way, and take a wider turn only when there is time. So every candidate here is a whole touch: the point of the ball's
path, the way the car really drives there (a turn as tight as its speed allows, then straight), the heading it arrives
with, the part of the car's nose the ball meets, and where the ball goes then. The cheapest one wins, in seconds:
until the touch, plus what its direction costs (a ball that goes in soon costs little, one towards our goal a lot).
"""

import math

from motion import drive_time
from vec import (FIELD_X, FIELD_Y, GOAL_HALF_WIDTH, MAX_SPEED, Vec, clamp, own_goal, side, speed_for, their_goal,
                 turn_radius)
from world import GROUND_REACH_Z, JUMP_REACH_Z

REACH = 158.0                 # car centre to ball centre along the car when the nose meets a ball on the ground
NOSE = 42.0                   # half the width of the nose: further out the ball meets the corner
OFFSETS = (0.0, -25.0, 25.0, -50.0, 50.0, -70.0, 70.0)      # where across the nose the ball is met
FLIP_SPEED = 450.0            # what a flip into the ball adds to the car
SPEEDS = (500.0, 800.0, 1100.0, 1450.0, 1900.0)             # speeds a turn is tried at
SWINGS = (0.35, 0.7, 1.0)     # a wider way: the heading turned by this share towards the wanted direction
STEP = 0.1                    # seconds between the points of the path looked at
LATE = 6.0                    # what a second after the opponent costs
EXACT = 0.12                  # how exact a touch sends the ball (radians)
MISS, MISS_ANGLE = 3.5, 3.0     # a shot that does not go in: seconds, and more the further off it is
ASTRAY = 3.0                  # a clear or challenge that goes the wrong way: seconds per radian
BEYOND = 2.5                  # seconds a wide way may take longer than the ball's path is known
IMPATIENT = 3.0               # seconds on one play without a touch: no more wide ways


def way(me, x, y):
    """The quickest way to the point (x, y): (seconds, heading there (radians), speed there). A turn on the tightest
    circle of a speed, then straight. Off the ground the way starts where the car comes down, going as it flies."""
    return _way(start(me), me.boost, x, y)[:3]


def turn_speed(me, x, y):
    """The speed to take the turn towards (x, y) at (inf: hardly a turn)."""
    s = start(me)
    if (x - s[0]) * s[2] + (y - s[1]) * s[3] > 3.0 * abs(-(x - s[0]) * s[3] + (y - s[1]) * s[2]):
        return math.inf
    return _way(s, me.boost, x, y)[3]


def start(me):
    """Where the driving starts: (x, y, heading x, y, speed, seconds until then)."""
    f, v, p = me.ori.forward, me.vel, me.pos
    n = math.hypot(f.x, f.y)
    if me.on_ground and n > 0.1:
        return p.x, p.y, f.x / n, f.y / n, max(0.0, me.forward_speed), 0.0
    h = max(0.0, p.z - 20.0)
    t = (v.z + math.sqrt(max(0.0, v.z * v.z + 1300.0 * h))) / 650.0
    s = math.hypot(v.x, v.y)
    if s > 300.0 or n <= 0.1:
        fx, fy = (v.x / s, v.y / s) if s > 1.0 else (1.0, 0.0)
    else:
        fx, fy = f.x / n, f.y / n
    return p.x + v.x * t, p.y + v.y * t, fx, fy, s, t


def _way(begin, boost, x, y):
    px, py, fx, fy, v0, wait = begin
    dx, dy = x - px, y - py
    a, b = dx * fx + dy * fy, -dx * fy + dy * fx              # ahead, to the right
    yaw = math.atan2(fy, fx)
    if a > 0.0 and abs(b) < 0.02 * a + 5.0:
        t, v = _run(a, v0, boost)
        return wait + t, yaw + math.atan2(b, a), v, MAX_SPEED
    s = 1.0 if b >= 0.0 else -1.0
    b = abs(b)
    best = None
    for v in (clamp(v0, 400.0, MAX_SPEED),) + SPEEDS:
        if v > v0 + 500.0 and best is not None:
            break
        r = turn_radius(v) * 1.08
        cy = b - r
        dd = a * a + cy * cy - r * r
        if dd <= 0.0:
            continue                                          # inside the circle: too fast to get there
        rest = math.sqrt(dd)
        ang = (math.atan2(cy, a) + math.atan2(r, rest)) % (2.0 * math.pi)
        if ang > 6.0:
            ang = 0.0
        t = r * ang / (v if v <= v0 else 0.5 * (v + max(v0, 200.0)))
        if v < v0:
            t += (v0 - v) / 3500.0 * 0.6
        if ang > 0.7 and not _room(px, py, fx, fy, s, r, ang):
            t += 1.0                                          # the turn does not fit in front of the wall
        t2, v2 = _run(rest, v, boost)
        if best is None or wait + t + t2 < best[0]:
            best = (wait + t + t2, yaw + s * ang, v2, v)
    if best is None:                                          # right beside the car: turn on the spot
        return wait + 1.2, yaw + s * math.atan2(b, a), 500.0, 400.0
    return best


def _room(px, py, fx, fy, s, r, ang):
    """Does the turn stay on the pitch?"""
    for k in (0.35, 0.7, 1.0):
        a, b = r * math.sin(ang * k), s * r * (1.0 - math.cos(ang * k))
        if not inside(px + fx * a - fy * b, py + fy * a + fx * b):
            return False
    return True


def inside(x, y):
    return abs(x) < FIELD_X - 90.0 and (abs(y) < FIELD_Y - 90.0 or abs(x) < GOAL_HALF_WIDTH - 60.0)


def _run(dist, v, boost):
    """Straight ahead, flat out: (seconds, speed at the end)."""
    t = drive_time(dist, v, boost)
    if t <= 0.0:
        return 0.0, v
    acc = 1500.0 if boost > 1.0 else 700.0
    top = MAX_SPEED if boost > 20.0 else max(v, 1410.0)
    return t, min(top, v + acc * t)


def after(vel, ang, speed, e):
    """The ball's velocity after a car heading `ang` at `speed` meets it `e` to the right of its nose's middle.
    The collision itself plus the push the game adds along the line between the centres."""
    hx, hy = math.cos(ang), math.sin(ang)
    rx, ry = -hy, hx
    a, b = vel.x * hx + vel.y * hy - speed, vel.x * rx + vel.y * ry
    nx, ny, nz = 85.0, e - clamp(e, -NOSE, NOSE), 37.0
    n = math.sqrt(nx * nx + ny * ny + nz * nz)
    vn = (a * nx + b * ny + vel.z * nz) / n
    if vn >= 0.0:
        return None                                           # the ball runs away from it
    j = -0.857 * vn / n
    dx, dy, dz = REACH * 0.65, e, 26.0
    d = math.sqrt(dx * dx + dy * dy + dz * dz)
    m = math.sqrt(a * a + b * b + vel.z * vel.z)
    k = m * (0.65 - 0.10 * clamp((m - 500.0) / 1800.0, 0.0, 1.0) - 0.25 * clamp((m - 2300.0) / 2300.0, 0.0, 1.0)) / d
    fa, fb = nx * j + dx * k, ny * j + dy * k
    return Vec(vel.x + hx * fa + rx * fb, vel.y + hy * fa + ry * fb, vel.z + nz * j + dz * k)


def into(pos, vel, up):
    """Does a ball from `pos` with `vel` cross the goal line on the side `up` (+1/-1): (seconds, how far beside the
    goal), or None when it does not get there soon."""
    vy = vel.y * up
    if vy < 200.0:
        return None
    t = (FIELD_Y - pos.y * up) / vy
    if t > 5.0:
        return None
    return t, max(0.0, abs(pos.x + vel.x * t) - (GOAL_HALF_WIDTH - 130.0))


def cost_of(kind, pos, out, team, want):
    """What the ball's way after the touch costs, in seconds."""
    up = side(team)
    bad = into(pos, out, -up)
    cost = 6.0 if bad is not None and bad[1] < 250.0 else 0.0
    speed = math.hypot(out.x, out.y) or 1.0
    if kind == "SHOOT":
        goal = their_goal(team)
        gx, gy = goal.x - pos.x, goal.y - pos.y
        dist = math.hypot(gx, gy) or 1.0
        along = (out.x * gx + out.y * gy) / dist
        miss = MISS + MISS_ANGLE * math.acos(clamp(along / speed, -1.0, 1.0))
        travel = dist / clamp(along, 700.0, 3000.0)
        good = into(pos, out, up)
        if good is None:
            return cost + travel + miss
        # how surely it goes in: the room to the nearer post, next to how exact a touch is
        room = (GOAL_HALF_WIDTH - 100.0 - good[1]) if good[1] > 0.0 else \
            GOAL_HALF_WIDTH - 100.0 - abs(pos.x + out.x * good[0])
        sure = clamp(0.5 + 0.5 * room / (EXACT * dist + 150.0), 0.0, 1.0) if good[1] <= 0.0 else \
            clamp(0.45 - 0.5 * good[1] / (EXACT * dist + 150.0), 0.0, 1.0)
        # beside it another touch is needed, sooner or later
        return cost + travel + (1.0 - sure) * miss
    off = math.acos(clamp((out.x * want.x + out.y * want.y) / speed, -1.0, 1.0))
    free = {"PASS": 0.15, "CHALLENGE": 0.8}.get(kind, 0.7)
    return cost + (2.5 if kind == "PASS" else ASTRAY) * max(0.0, off - free) + 600.0 / max(300.0, speed)


class Hit:
    """The touch to go for. `t`: when; `ball`: the ball then; `heading`: the car's direction (unit); `e`: how far to
    the right of its nose's middle the ball is; `wide`: come in along `heading` from further back; `out`: the ball's
    velocity then; `slack` < 0: that much too late."""
    __slots__ = ("t", "ball", "heading", "e", "wide", "out", "slack", "cost", "speed")

    def __init__(self, t, ball, ang, e, wide, out, slack, cost):
        self.t, self.ball, self.e, self.wide, self.out, self.slack, self.cost = t, ball, e, wide, out, slack, cost
        self.heading = Vec(math.cos(ang), math.sin(ang), 0.0)
        self.speed = None         # a wide way: the speed of its turns, kept

    @property
    def spot(self):
        """Where the car's centre is at the touch."""
        return spot(self.ball, self.heading, self.e)


def spot(ball, h, e):
    return Vec(ball.x - h.x * REACH + h.y * e, ball.y - h.y * REACH - h.x * e, 0.0)


RUN_IN = 300.0                # the last bit before the ball is straight
SWING_SPEEDS = (700.0, 1000.0, 1400.0)


def _curves(px, py, a, qx, qy, b, r):
    """The ways from (px, py) heading `a` to (qx, qy) heading `b`: a turn, straight, a turn, both turns of radius `r`.
    Yields (side of the first turn, its angle, straight, side of the second, its angle, heading of the straight)."""
    two = 2.0 * math.pi
    na, nb = (-math.sin(a), math.cos(a)), (-math.sin(b), math.cos(b))
    for s1 in (1.0, -1.0):
        ax, ay = px + r * s1 * na[0], py + r * s1 * na[1]
        for s2 in (1.0, -1.0):
            dx, dy = qx + r * s2 * nb[0] - ax, qy + r * s2 * nb[1] - ay
            d = math.hypot(dx, dy)
            if s1 == s2:
                line, th = d, math.atan2(dy, dx) if d > 1.0 else a
            else:
                if d < 2.0 * r:
                    continue
                line = math.sqrt(d * d - 4.0 * r * r)
                th = math.atan2(dy, dx) + s1 * math.atan2(2.0 * r, line)
            t1, t2 = (s1 * (th - a)) % two, (s2 * (b - th)) % two
            yield s1, 0.0 if t1 > 6.2 else t1, line, s2, 0.0 if t2 > 6.2 else t2, th


def route(me, sx, sy, ang, keep=None, ball=None):
    """The way to the point (sx, sy) arriving with the heading `ang`: (seconds, speed of its turns, curve now
    (1/radius, + right), straight left before the last turn, speed at the end, the way's heading once it is
    straight). `keep`: a speed to stay with unless another one is clearly quicker; `ball`: keep off it."""
    px, py, fx, fy, v0, wait = start(me)
    a = math.atan2(fy, fx)
    cx, cy = math.cos(ang), math.sin(ang)
    qx, qy = sx - cx * RUN_IN, sy - cy * RUN_IN
    best = None
    speeds = (clamp(v0, 500.0, 1700.0),) + SWING_SPEEDS
    if ball is not None and math.hypot(ball.x - px, ball.y - py) < 700.0:
        speeds += (450.0,)                                    # right beside it: tightly round
    for v in speeds:
        r = turn_radius(v) * 1.1
        for s1, t1, line, s2, t2, th in _curves(px, py, a, qx, qy, ang, r):
            t = wait + r * (t1 + t2) / v + line / min(MAX_SPEED, v + 0.35 * line) + RUN_IN / (v + 150.0)
            t += (v0 - v) / 5000.0 if v0 > v else (v - v0) / 3500.0
            if keep is not None and v == keep:
                t *= 0.93
            if best is not None and t >= best[0]:
                continue
            # where the turns end and begin: on the pitch, and not through the ball
            bx, by = qx + r * s2 * -cy, qy + r * s2 * cx          # the last turn's middle
            bx, by = bx + r * s2 * math.sin(th), by - r * s2 * math.cos(th)
            ex, ey = bx - math.cos(th) * line, by - math.sin(th) * line
            if t1 > 0.5 and not _room(px, py, fx, fy, s1, r, t1) or t2 > 0.5 and not inside(bx, by):
                t += 1.0
            if ball is not None:
                # the first turn's middle, then its end: two straight pieces are near enough
                mx, my = r * math.sin(t1 * 0.5), s1 * r * (1.0 - math.cos(t1 * 0.5))
                mx, my = px + fx * mx - fy * my, py + fy * mx + fx * my
                if _near(px, py, mx, my, ball) or _near(mx, my, ex, ey, ball) or _near(ex, ey, bx, by, ball):
                    t += 2.5
            if best is None or t < best[0]:
                if t1 > 0.03:
                    curve = s1 / r
                elif line > max(20.0, v0 * 0.03):
                    curve = 0.0
                else:
                    curve = s2 / r if t2 > 0.03 else 0.0
                best = (t, v, curve, line if t1 <= 0.03 else 0.0, min(MAX_SPEED, v + 150.0), th, t2)
    return best


def _near(ax, ay, bx, by, ball):
    dx, dy = bx - ax, by - ay
    n = dx * dx + dy * dy
    k = clamp(((ball.x - ax) * dx + (ball.y - ay) * dy) / n, 0.0, 1.0) if n > 1.0 else 0.0
    return math.hypot(ax + dx * k - ball.x, ay + dy * k - ball.y) < 185.0


def swing(me, sx, sy, ang, ball=None):
    r = route(me, sx, sy, ang, None, ball)
    return r[0], r[4]


def _wrap(a):
    return (a + math.pi) % (2.0 * math.pi) - math.pi


def best_hit(me, world, kind, team, want, until=math.inf, rival=math.inf, flip=True, waited=0.0, top=JUMP_REACH_Z):
    """The best touch, or the one it is least late for when none is in time; None without a ball in reach. `want`: a
    function (point) -> the direction the ball should go; `rival`: seconds until an opponent has it."""
    now = world.time
    best, late = None, None
    last, end = -1.0, world.path[-1] if world.path else None
    for s in world.path:
        dt = s.t - now
        if dt < 0.0 or (s.t - last < STEP and s is not end):
            continue
        if s.t > until or (best is not None and dt > best.cost):
            break
        last = s.t
        if s.pos.z > top:
            continue
        p, d = s.pos, want(s)
        straight = math.atan2(p.y - me.pos.y, p.x - me.pos.x)
        t, ang, v = way(me, p.x - math.cos(straight) * REACH, p.y - math.sin(straight) * REACH)
        ways = [(t, ang, v, False)]
        turn = _wrap(math.atan2(d.y, d.x) - ang)
        if abs(turn) > 0.2 and waited < IMPATIENT:
            for share in SWINGS:
                a = ang + turn * share
                t, v = swing(me, p.x - math.cos(a) * REACH, p.y - math.sin(a) * REACH, a, world.ball.pos if dt > 0.8 else None)
                ways.append((t, a, v, True))
        high = p.z > GROUND_REACH_Z
        for t, a, v, wide in ways:
            if not inside(p.x - math.cos(a) * REACH, p.y - math.sin(a) * REACH):
                t += 1.0                                      # no room behind the ball
            slack = dt - t - (0.1 if high else 0.0)
            # the path ends before the car is round the ball: still better than sending it the wrong way now
            beyond = wide and s is end and -BEYOND < slack < 0.0 and s.vel.flat().length() < 1000.0
            if slack < 0.0 and not beyond:
                if best is None and (late is None or slack > late.slack):
                    late = Hit(s.t, p, a, 0.0, wide, None, slack, 99.0)
                continue
            v = v if slack < 0.3 else v * 0.85
            if flip:
                v = min(MAX_SPEED, v + FLIP_SPEED)
            for e in OFFSETS:
                out = after(s.vel, a, v, e)
                if out is None:
                    continue
                there = max(dt, t)
                c = there + cost_of(kind, p, out, team, d) + LATE * max(0.0, there - rival) + abs(e) * 0.004
                if best is None or c < best.cost:
                    best = Hit(s.t, p, a, e, wide, out, slack, c)
    m = best or late
    return m


def time_to(me, hit, ball=None):
    """Seconds the car still needs to the touch as it is planned."""
    at = hit.spot
    if hit.wide:
        return route(me, at.x, at.y, math.atan2(hit.heading.y, hit.heading.x), hit.speed, ball)[0]
    return way(me, at.x, at.y)[0]
