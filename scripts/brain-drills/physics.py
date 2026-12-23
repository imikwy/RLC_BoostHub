"""Rocket League's car and ball, near enough to train and measure single plays without the game (pure Python).

Our own code after the publicly documented numbers of the game's physics (throttle curve, turn curvature, jump and
dodge impulses, air torques, the Octane's hitbox, the ball's bounce and the extra push a car gives it). What is left
out: driving on walls and the ceiling, suspension, bumps between cars. So: good for ground touches, flips, aerials,
dribbles and saves on the open pitch; not for wall play.

The axes are those of ../../core/plugins/bot-tuning/brain/vec.py: steer and yaw +1 to the right, pitch +1 nose up,
roll +1 right side down.
"""

import math
import os
import sys

BRAIN = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "core", "plugins",
                                      "bot-tuning", "brain"))
if "vec" not in sys.modules and BRAIN not in sys.path:      # drills.py --brain: another copy is loaded already
    sys.path.insert(0, BRAIN)

from vec import (BALL_RADIUS, BOOST_ACCEL, FIELD_X, FIELD_Y, GOAL_HALF_WIDTH, GOAL_HEIGHT, GRAVITY, MAX_SPEED,  # noqa: E402
                 WALL_Z, Vec, clamp, throttle_accel, turn_radius)
from world import Car, Slice  # noqa: E402

DT = 1.0 / 120.0
REST_Z = 17.0
HALF = (59.0, 42.1, 18.1)              # the Octane's hitbox, half sizes: along, across, up
OFFSET = (13.9, 0.0, 20.8)             # its middle seen from the car's centre
TORQUE = (12.15, 8.92, 36.08)          # pitch, yaw, roll in the air (rad/s^2)
DRAG = (2.80, 1.89, 4.47)
MAX_SPIN = 5.5
JUMP, JUMP_ACCEL, JUMP_HOLD = 291.67, 1458.33, 0.2
DODGE_WINDOW = 1.25                    # seconds after the jump in which the second press still works
DODGE_TIME = 0.65
DODGE_SPIN = (224.0, 260.0)            # pitch, roll
AIR_BOOST, AIR_THROTTLE = 1058.0, 66.67
BALL_MASS, CAR_MASS = 30.0, 180.0
UP = Vec(0.0, 0.0, 1.0)


def unit(v):
    n = v.length()
    return v * (1.0 / n) if n > 1e-9 else Vec(1.0, 0.0, 0.0)


class SimCar:
    def __init__(self, pos=None, yaw=0.0, speed=0.0, boost=50.0, index=0, team=0):
        self.pos = pos.copy() if pos is not None else Vec(0.0, 0.0, REST_Z)
        self.f = Vec(math.cos(yaw), math.sin(yaw), 0.0)
        self.r = Vec(-math.sin(yaw), math.cos(yaw), 0.0)
        self.u = Vec(0.0, 0.0, 1.0)
        self.vel = self.f * speed
        self.w = [0.0, 0.0, 0.0]            # pitch, yaw, roll rates
        self.boost, self.index, self.team = float(boost), index, team
        self.on_ground = self.pos.z <= REST_Z + 1.0
        self.jumped = self.dodged = self.doubled = False
        self.jump_t = self.since_jump = 0.0
        self.jumping = self.was_jump = False
        self.dodge_t = None
        self.dodge_dir = (0.0, 0.0)
        self.down_t = 0.0
        self.touch = -1.0
        self.last_hit = -9

    def rot(self):
        return (math.asin(clamp(self.f.z, -1.0, 1.0)), math.atan2(self.f.y, self.f.x), math.atan2(-self.r.z, self.u.z))

    def car(self):
        return Car(self.index, self.team, pos=self.pos.copy(), vel=self.vel.copy(), rot=self.rot(), boost=self.boost,
                   on_ground=self.on_ground, jumped=self.jumped, flipped=self.dodged or self.doubled, touch=self.touch)

    # ---- one tick
    def step(self, c, dt=DT):
        boosting = bool(c.boost) and self.boost > 0.0
        if boosting:
            self.boost = max(0.0, self.boost - 33.3 * dt)
        press = c.jump and not self.was_jump
        self.was_jump = bool(c.jump)
        if self.on_ground:
            self._ground(c, boosting, press, dt)
        else:
            self._air(c, boosting, press, dt)
        n = self.vel.length()
        if n > MAX_SPEED:
            self.vel = self.vel * (MAX_SPEED / n)
        self.pos = self.pos + self.vel * dt
        self._bounds(dt)

    def _ground(self, c, boosting, press, dt):
        v = self.vel.dot(self.f)
        side = self.vel.dot(self.r)
        if boosting or c.throttle > 0.0:
            t = 1.0 if boosting else c.throttle
            a = throttle_accel(v) * t if v >= 0.0 else 3500.0
        elif c.throttle < 0.0:
            a = -3500.0 if v > 0.0 else throttle_accel(-v) * c.throttle
        else:
            a = -525.0 if v > 0.0 else 525.0 if v < 0.0 else 0.0
            if abs(v) < 525.0 * dt:
                a = -v / dt
        if boosting:
            a += BOOST_ACCEL
        v = clamp(v + a * dt, -MAX_SPEED, MAX_SPEED)
        rate = c.steer * v / turn_radius(v) if abs(v) > 1.0 else 0.0
        if c.handbrake:
            rate = clamp(rate * 1.9, -4.5, 4.5)
        # the tyres: they take the sideways speed at once, a powerslide lets it run on
        side *= math.exp(-dt * (2.5 if c.handbrake else 25.0))
        ang = rate * dt
        old = self.f * v + self.r * side
        cs, sn = math.cos(ang), math.sin(ang)
        self.f, self.r = self.f * cs + self.r * sn, self.r * cs - self.f * sn
        if c.handbrake:
            self.vel = old                    # the car turns, its way does not (yet)
        else:
            self.vel = self.f * v + self.r * side
        self.w = [0.0, rate, 0.0]
        if press:
            self.vel = self.vel + self.u * JUMP
            self.on_ground = False
            self.jumped, self.jumping = True, True
            self.dodged = self.doubled = False
            self.dodge_t = None
            self.jump_t = self.since_jump = 0.0

    def _air(self, c, boosting, press, dt):
        a = Vec(0.0, 0.0, -GRAVITY)
        if self.jumping:
            self.jump_t += dt
            if (c.jump or self.jump_t < 0.025) and self.jump_t <= JUMP_HOLD:
                a = a + self.u * JUMP_ACCEL
            else:
                self.jumping = False
        elif self.jumped:
            self.since_jump += dt
        if press and not self.jumping and not self.dodged and not self.doubled and \
                (not self.jumped or self.since_jump < DODGE_WINDOW):
            if abs(c.pitch) + abs(c.yaw) + abs(c.roll) >= 0.5:
                self._dodge(c)
            else:
                self.vel = self.vel + self.u * JUMP
                self.doubled = True
        if boosting:
            a = a + self.f * AIR_BOOST
        a = a + self.f * (AIR_THROTTLE * c.throttle)
        inputs = [c.pitch, c.yaw, c.roll]
        extra = [0.0, 0.0, 0.0]
        if self.dodge_t is not None:
            self.dodge_t += dt
            if self.dodge_t < DODGE_TIME:
                p, r = self.dodge_dir
                spin = p * DODGE_SPIN[0]
                if p * c.pitch < 0.0:             # a flip cancel: the stick against the flip stops its pitch
                    spin *= 1.0 - min(1.0, abs(c.pitch))
                extra = [spin, 0.0, r * DODGE_SPIN[1]]
                inputs[0] = 0.0
                if self.dodge_t >= 0.15 and (self.vel.z < 0.0 or self.dodge_t < 0.21):
                    self.vel = Vec(self.vel.x, self.vel.y, self.vel.z * 0.65 ** (dt * 120.0))
            else:
                self.dodge_t = None
        self.vel = self.vel + a * dt
        w = self.w
        for i in range(3):
            damp = DRAG[i] * (1.0 - abs(inputs[i])) if i < 2 else DRAG[i]
            w[i] += (TORQUE[i] * inputs[i] - damp * w[i] + extra[i]) * dt
        n = math.sqrt(w[0] ** 2 + w[1] ** 2 + w[2] ** 2)
        if n > MAX_SPIN:
            self.w = w = [x * MAX_SPIN / n for x in w]
        f, r, u = self.f, self.r, self.u
        nf = f + (u * w[0] + r * w[1]) * dt
        nu = u + (r * w[2] - f * w[0]) * dt
        self.f = unit(nf)
        self.u = unit(nu - self.f * nu.dot(self.f))
        self.r = self.u.cross(self.f)

    def _dodge(self, c):
        fx, fy = -c.pitch, clamp(c.yaw + c.roll, -1.0, 1.0)
        n = math.hypot(fx, fy) or 1.0
        fx, fy = fx / n, fy / n
        flat = unit(self.f.flat())
        right = Vec(-flat.y, flat.x, 0.0)
        v = self.vel.dot(flat)
        share = abs(v) / MAX_SPEED
        back = fx * v < 0.0 if abs(v) > 100.0 else fx < 0.0
        push = flat * (fx * (533.33 * (1.0 + 1.5 * share) if back else 500.0))
        push = push + right * (fy * 500.0 * (1.0 + 0.9 * share))
        self.vel = self.vel + push
        self.dodged, self.dodge_t = True, 0.0
        self.dodge_dir = (-fx, fy)
        self.jumping = False

    def _bounds(self, dt):
        if not self.on_ground:
            low = self.pos.z + self.u.z * OFFSET[2] + self.f.z * OFFSET[0] - \
                (abs(self.f.z) * HALF[0] + abs(self.r.z) * HALF[1] + abs(self.u.z) * HALF[2])
            wheels = self.u.z > 0.75 and self.pos.z <= REST_Z + 8.0 and self.vel.z <= 0.0
            if low < 0.0 and not wheels and self.vel.z <= 0.0:
                # on its nose, side or roof: it slides, and gets back on its wheels after a while
                self.pos = Vec(self.pos.x, self.pos.y, self.pos.z - low)
                self.vel = Vec(self.vel.x * (1.0 - 1.2 * dt), self.vel.y * (1.0 - 1.2 * dt), 0.0)
                self.down_t += dt
                if self.u.z > 0.0:                # the ground under one end tips it onto its wheels
                    self.w[0] += (-self.f.z * 90.0 - self.w[0] * 3.0) * dt
                    self.w[2] += (self.r.z * 90.0 - self.w[2] * 3.0) * dt
                else:
                    self.w = [x * (1.0 - 6.0 * dt) for x in self.w]
                wheels = self.down_t > 0.7
            if wheels:
                self.f = unit(self.f.flat())
                self.r = Vec(-self.f.y, self.f.x, 0.0)
                self.u = Vec(0.0, 0.0, 1.0)
                self.pos = Vec(self.pos.x, self.pos.y, REST_Z)
                self.vel = self.vel.flat()
                self.w = [0.0, 0.0, 0.0]
                self.on_ground, self.down_t = True, 0.0
                self.jumped = self.dodged = self.doubled = self.jumping = False
                self.dodge_t = None
        x, y = self.pos.x, self.pos.y
        lim_x = FIELD_X - 60.0
        lim_y = FIELD_Y - 60.0 if abs(x) > GOAL_HALF_WIDTH - 40.0 or self.pos.z > GOAL_HEIGHT else FIELD_Y + 800.0
        if abs(x) > lim_x or abs(y) > lim_y:
            vx = 0.0 if abs(x) > lim_x and x * self.vel.x > 0.0 else self.vel.x
            vy = 0.0 if abs(y) > lim_y and y * self.vel.y > 0.0 else self.vel.y
            self.vel = Vec(vx, vy, self.vel.z)
            self.pos = Vec(clamp(x, -lim_x, lim_x), clamp(y, -lim_y, lim_y), self.pos.z)


class SimBall:
    __slots__ = ("pos", "vel", "w")

    def __init__(self, pos=None, vel=None, w=None):
        self.pos = pos.copy() if pos is not None else Vec(0.0, 0.0, BALL_RADIUS)
        self.vel = vel.copy() if vel is not None else Vec()
        self.w = w.copy() if w is not None else Vec()

    def copy(self):
        return SimBall(self.pos, self.vel, self.w)

    def bounce(self, n):
        """Off a surface with normal n: 0.6 of the speed into it comes back, the rest rubs and gives it spin."""
        vn = self.vel.dot(n)
        if vn >= 0.0:
            return
        perp = n * vn
        slip = self.vel - perp + n.cross(self.w) * BALL_RADIUS
        s = slip.length()
        rub = slip * (-min(1.0, 2.0 * abs(vn) / s) * 0.285) if s > 1e-6 else Vec()
        self.vel = self.vel - perp * (1.6 if vn < -20.0 else 1.0) + rub
        self.w = self.w + rub.cross(n) * (0.0003 * BALL_RADIUS)

    def step(self, dt=DT):
        """One tick. Returns the team that scored (0 or 1) or None."""
        self.vel = self.vel * (1.0 - 0.0305 * dt) + Vec(0.0, 0.0, -GRAVITY * dt)
        self.pos = p = self.pos + self.vel * dt
        if p.z < BALL_RADIUS:
            p.z = BALL_RADIUS
            self.bounce(UP)
        elif p.z > WALL_Z - BALL_RADIUS:
            p.z = WALL_Z - BALL_RADIUS
            self.bounce(Vec(0.0, 0.0, -1.0))
        if abs(p.x) > FIELD_X - BALL_RADIUS:
            s = math.copysign(1.0, p.x)
            p.x = s * (FIELD_X - BALL_RADIUS)
            self.bounce(Vec(-s, 0.0, 0.0))
        if abs(p.y) > FIELD_Y - BALL_RADIUS:
            if abs(p.x) < GOAL_HALF_WIDTH - BALL_RADIUS * 0.5 and p.z < GOAL_HEIGHT - BALL_RADIUS * 0.5:
                if abs(p.y) > FIELD_Y + BALL_RADIUS:
                    return 0 if p.y > 0.0 else 1
            else:
                s = math.copysign(1.0, p.y)
                p.y = s * (FIELD_Y - BALL_RADIUS)
                self.bounce(Vec(0.0, -s, 0.0))
        return None


def push_scale(dv):
    """How strongly the game adds to a touch, by the speed the two meet at."""
    if dv <= 500.0:
        return 0.65
    if dv <= 2300.0:
        return 0.65 - 0.10 * (dv - 500.0) / 1800.0
    return max(0.30, 0.55 - 0.25 * (dv - 2300.0) / 2300.0)


def collide(car, ball, tick):
    """The car's box against the ball. True on contact (both get their new speeds)."""
    d = ball.pos - car.pos
    if d.length() > 200.0:
        return False
    local = (d.dot(car.f) - OFFSET[0], d.dot(car.r) - OFFSET[1], d.dot(car.u) - OFFSET[2])
    near = [clamp(x, -h, h) for x, h in zip(local, HALF)]
    gap = Vec(*(x - n for x, n in zip(local, near)))
    dist = gap.length()
    if dist >= BALL_RADIUS:
        return False
    if dist < 1e-6:
        gap, dist = Vec(0.0, 0.0, 1.0), 1.0
    g = gap * (1.0 / dist)
    n = car.f * g.x + car.r * g.y + car.u * g.z
    rel = ball.vel - car.vel
    ball.pos = ball.pos + n * (BALL_RADIUS - dist)
    if ball.pos.z < BALL_RADIUS:
        ball.pos.z = BALL_RADIUS
    vn = rel.dot(n)
    dv = Vec()
    if vn < 0.0:
        jn = -vn / (1.0 / BALL_MASS + 1.0 / CAR_MASS)
        dv = n * (jn / BALL_MASS)
        slip = rel - n * vn + n.cross(ball.w) * BALL_RADIUS
        s = slip.length()
        if s > 1e-6:
            jt = min(2.0 * jn, s * BALL_MASS / 3.5)
            rub = slip * (-jt / s / BALL_MASS)
            dv = dv + rub
            ball.w = ball.w + rub.cross(n) * (2.5 / BALL_RADIUS)
            if ball.w.length() > 6.0:
                ball.w = unit(ball.w) * 6.0
    if tick - car.last_hit > 1:
        # the game's own push on top: along the line between the centres, flattened
        h = Vec(d.x, d.y, d.z * 0.35)
        h = unit(h)
        h = unit(h - car.f * (0.35 * h.dot(car.f)))
        speed = min(rel.length(), 4600.0)
        ball.vel = ball.vel + h * (speed * push_scale(speed))
    car.last_hit = tick
    ball.vel = ball.vel + dv
    if not car.on_ground:
        car.vel = car.vel - dv * (BALL_MASS / CAR_MASS)
    v = ball.vel.length()
    if v > 6000.0:
        ball.vel = ball.vel * (6000.0 / v)
    return True


def path_of(ball, now, seconds=8.0, every=4):
    """Where the ball goes untouched, as RLBot's prediction gives it: a Slice every `every` ticks."""
    b = ball.copy()
    out = [Slice(now, b.pos.copy(), b.vel.copy())]
    for i in range(1, int(seconds * 120) + 1):
        scored = b.step()
        if i % every == 0 or scored is not None:
            out.append(Slice(now + i * DT, b.pos.copy(), b.vel.copy()))
        if scored is not None:
            break
    return out
