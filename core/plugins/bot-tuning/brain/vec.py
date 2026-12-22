"""BoostHub Brain: small 3D vector maths and the field's numbers (pure Python, no rlbot).

Coordinates as RLBot gives them: x across the pitch (+-4096), y along it (+-5120), z up. Team 0 defends -y.
A car's orientation: forward, right and up vectors from its rotator (pitch, yaw, roll), as in RLBot's own examples:
steer +1 turns towards `right`, pitch +1 lifts the nose, yaw +1 turns the nose towards `right`, roll +1 drops the
right side.
"""

import math

FIELD_X = 4096.0
FIELD_Y = 5120.0
WALL_Z = 2044.0
GOAL_HALF_WIDTH = 893.0
GOAL_HEIGHT = 642.0
BALL_RADIUS = 92.75
GRAVITY = 650.0

MAX_SPEED = 2300.0
DRIVE_SPEED = 1410.0
SUPERSONIC = 2200.0
BOOST_ACCEL = 991.7           # uu/s^2 from boost alone
AIR_BOOST_ACCEL = 1058.0      # boost in the air, gravity not counted
THROTTLE_ACCEL = 1600.0       # from standstill, falls to 160 at 1400 uu/s
BOOST_PER_SECOND = 33.3       # boost used per second of boosting
JUMP_SPEED = 291.7            # first jump's impulse
JUMP_HOLD_ACCEL = 1458.3      # while the jump is held (up to 0.2 s)


class Vec:
    __slots__ = ("x", "y", "z")

    def __init__(self, x=0.0, y=0.0, z=0.0):
        self.x, self.y, self.z = float(x), float(y), float(z)

    def __add__(self, o):
        return Vec(self.x + o.x, self.y + o.y, self.z + o.z)

    def __sub__(self, o):
        return Vec(self.x - o.x, self.y - o.y, self.z - o.z)

    def __mul__(self, k):
        return Vec(self.x * k, self.y * k, self.z * k)

    __rmul__ = __mul__

    def __truediv__(self, k):
        return Vec(self.x / k, self.y / k, self.z / k)

    def __neg__(self):
        return Vec(-self.x, -self.y, -self.z)

    def __iter__(self):
        yield self.x
        yield self.y
        yield self.z

    def __repr__(self):
        return f"Vec({self.x:.1f}, {self.y:.1f}, {self.z:.1f})"

    def dot(self, o):
        return self.x * o.x + self.y * o.y + self.z * o.z

    def cross(self, o):
        return Vec(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)

    def length(self):
        return math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z)

    def flat(self):
        return Vec(self.x, self.y, 0.0)

    def dist(self, o):
        return (self - o).length()

    def dist2d(self, o):
        return math.hypot(self.x - o.x, self.y - o.y)

    def normal(self, fallback=None):
        n = self.length()
        if n < 1e-9:
            return fallback if fallback is not None else Vec(1.0, 0.0, 0.0)
        return Vec(self.x / n, self.y / n, self.z / n)

    def copy(self):
        return Vec(self.x, self.y, self.z)


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def clamp01(v):
    return clamp(v, 0.0, 1.0)


def wrap(a):
    """An angle into -pi..pi."""
    return (a + math.pi) % (2.0 * math.pi) - math.pi


def lerp(a, b, w):
    return a + (b - a) * w


def ramp(v, lo, hi):
    """0 at or below lo, 1 at or above hi, straight between (lo > hi turns it around)."""
    if hi == lo:
        return 1.0 if v >= hi else 0.0
    return clamp01((v - lo) / (hi - lo))


class Orientation:
    """forward, right, up of a rotator (radians)."""

    __slots__ = ("forward", "right", "up")

    def __init__(self, pitch=0.0, yaw=0.0, roll=0.0):
        cp, sp = math.cos(pitch), math.sin(pitch)
        cy, sy = math.cos(yaw), math.sin(yaw)
        cr, sr = math.cos(roll), math.sin(roll)
        self.forward = Vec(cp * cy, cp * sy, sp)
        self.right = Vec(cy * sp * sr - cr * sy, sy * sp * sr + cr * cy, -cp * sr)
        self.up = Vec(-cr * cy * sp - sr * sy, -cr * sy * sp + sr * cy, cp * cr)

    def local(self, v):
        """A world vector in the car's frame: (along forward, along right, along up)."""
        return Vec(v.dot(self.forward), v.dot(self.right), v.dot(self.up))

    def world(self, v):
        return self.forward * v.x + self.right * v.y + self.up * v.z


def side(team):
    """+1 for team 0 (attacks +y), -1 for team 1."""
    return 1.0 if team == 0 else -1.0


def own_goal(team):
    return Vec(0.0, -side(team) * FIELD_Y, 0.0)


def their_goal(team):
    return Vec(0.0, side(team) * FIELD_Y, 0.0)


def ahead(team, y):
    """How far up the pitch y is for that team (+ = towards the goal it attacks)."""
    return y * side(team)


def throttle_accel(speed):
    """Acceleration from full throttle at a forward speed (RL's curve, roughly)."""
    if speed < 1400.0:
        return 1600.0 - speed * (1440.0 / 1400.0)
    if speed < 1410.0:
        return 160.0 * (1410.0 - speed) / 10.0
    return 0.0


# RL's steering: (speed, the tightest curvature at it)
TURNS = ((0.0, 0.0069), (500.0, 0.00398), (1000.0, 0.00235), (1500.0, 0.001375), (1750.0, 0.0011), (2300.0, 0.00088))


def turn_radius(speed):
    """The tightest turn at a speed."""
    speed = clamp(abs(speed), 0.0, MAX_SPEED)
    for (s0, k0), (s1, k1) in zip(TURNS, TURNS[1:]):
        if speed <= s1:
            return 1.0 / lerp(k0, k1, (speed - s0) / (s1 - s0))
    return 1.0 / TURNS[-1][1]


def speed_for(radius):
    """The fastest a car still turns on a circle of that radius (turn_radius the other way round)."""
    k = 1.0 / max(1.0, radius)
    if k <= TURNS[-1][1]:
        return MAX_SPEED
    for (s0, k0), (s1, k1) in zip(TURNS, TURNS[1:]):
        if k >= k1:
            return s0 + max(0.0, (k0 - k) / (k0 - k1)) * (s1 - s0)
    return MAX_SPEED
