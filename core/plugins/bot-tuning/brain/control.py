"""BoostHub Brain: low-level controllers, 120 times a second (pure Python, test_control.py).

    drive        steer to a point (P on the angle, a powerslide for sharp turns where the tier uses it) and hold a
                 speed (throttle, brake, boost only when it helps and the nose points the right way)
    arrive       drive so the car is at a point at a given time (the speed the remaining way needs)
    Sequence     timed button sequences: jump, dodge (flip in a direction), half-flip, a speed-flip-like diagonal
                 flip with cancel, a flick from a dribble
    AirControl   point the nose (and the roof) where wanted in the air: a PD controller on the angle errors in the
                 car's frame; the damping uses how fast the error shrinks, so it does not depend on angular velocity
                 sign conventions
    aerial       boost and aim to be at a point at a time: the acceleration still needed, gravity counted
    recover      in the air without a plan: wheels down, nose along the velocity, after the tier's reaction

Controls (Controls below) are plain numbers; bot.py turns them into RLBot's ControllerState.
"""

import math

from vec import (AIR_BOOST_ACCEL, BOOST_ACCEL, DRIVE_SPEED, GRAVITY, JUMP_SPEED, MAX_SPEED, Vec, clamp, speed_for, throttle_accel,
                 wrap)

TICK = 1.0 / 120.0


class Controls:
    __slots__ = ("throttle", "steer", "pitch", "yaw", "roll", "jump", "boost", "handbrake")

    def __init__(self, throttle=0.0, steer=0.0, pitch=0.0, yaw=0.0, roll=0.0, jump=False, boost=False,
                 handbrake=False):
        self.throttle, self.steer, self.pitch, self.yaw, self.roll = throttle, steer, pitch, yaw, roll
        self.jump, self.boost, self.handbrake = jump, boost, handbrake

    def clamped(self):
        self.throttle = clamp(self.throttle, -1.0, 1.0)
        self.steer = clamp(self.steer, -1.0, 1.0)
        self.pitch = clamp(self.pitch, -1.0, 1.0)
        self.yaw = clamp(self.yaw, -1.0, 1.0)
        self.roll = clamp(self.roll, -1.0, 1.0)
        self.jump, self.boost, self.handbrake = bool(self.jump), bool(self.boost), bool(self.handbrake)
        return self

    def as_dict(self):
        return {k: getattr(self, k) for k in self.__slots__}

    def __repr__(self):
        on = [k for k in ("jump", "boost", "handbrake") if getattr(self, k)]
        return (f"Controls(t={self.throttle:.2f} s={self.steer:.2f} p={self.pitch:.2f} y={self.yaw:.2f} "
                f"r={self.roll:.2f} {' '.join(on)})")


# ---------------------------------------------------------------- on the ground


def steer_to(car, target, gain=3.2):
    """Steer and the angle (radians, + = right) to a point."""
    ang = car.angle_to(target)
    return clamp(gain * ang, -1.0, 1.0), ang


def speed_controls(car, want, boost_ok=True, ang=0.0):
    """Throttle and boost to hold forward speed `want` (negative: reverse)."""
    v = car.forward_speed
    throttle, boost = 0.0, False
    if want < 0.0:
        return -1.0, False
    if v < want - 30.0:
        throttle = 1.0
        # boost when throttle alone is too slow, the nose points the way and it is worth it
        if boost_ok and car.boost > 0.0 and abs(ang) < 0.35 and car.on_ground and \
                (want > DRIVE_SPEED - 10.0 or want - v > 900.0) and v < MAX_SPEED - 40.0:
            boost = True
    elif v > want + 120.0:
        throttle = -1.0 if v > want + 450.0 else 0.0     # brake hard or coast
    else:
        # a little throttle to hold the speed against friction
        throttle = clamp((want - v) / 150.0 + 0.04 * (want > 50.0), -0.3, 1.0)
    return throttle, boost


def drive(car, target, want_speed, boost_ok=True, powerslide=False, brake=True):
    """Drive towards `target` at `want_speed`. `brake`: slow down for a curve that leads right to it (not for a target
    that moves out of the way: a demo)."""
    c = Controls()
    c.steer, ang = steer_to(car, target)
    # sharp turn: slow down so the car can make it
    a = abs(ang)
    if a > 0.6:
        want_speed = min(want_speed, max(500.0, MAX_SPEED * (1.0 - a / math.pi) * 1.1))
    if brake and a > 0.15:
        # the curve that leads to the target: faster than it allows, the car circles round it for ever
        dist = car.pos.dist2d(target)
        curve = dist / (2.0 * math.sin(min(a, math.pi / 2.0)))
        if curve < 1200.0:
            want_speed = min(want_speed, max(300.0, speed_for(curve) * 0.95))
    c.throttle, c.boost = speed_controls(car, want_speed, boost_ok, ang)
    if powerslide and a > 1.5 and car.forward_speed > 600.0 and car.on_ground:
        c.handbrake = True
        c.boost = False
    if a > 2.6 and car.forward_speed < 300.0:
        c.throttle = 1.0          # turn around while rolling: no reversing about
    return c.clamped()


def arrive(car, target, time_left, boost_ok=True, powerslide=False, max_share=1.0, early=0.0):
    """Drive so the car reaches `target` in `time_left` seconds (`early`: plan to be there that much sooner)."""
    dist = car.pos.dist2d(target)
    t = max(0.05, time_left - early)
    want = dist / t
    # the speed is reached by accelerating: ask a little more early on
    want = clamp(want * 1.05, 0.0, MAX_SPEED * max_share)
    return drive(car, target, want, boost_ok, powerslide)


# ---------------------------------------------------------------- timed sequences


class Sequence:
    """Buttons over time. `steps`: [(until_seconds, {control: value})]; anything not named is 0. `air`: an
    AirControl-style callback (car, t) -> Controls used after the steps run out, until `length`."""

    def __init__(self, name, steps, length=None, after=None):
        self.name = name
        self.steps = steps
        self.length = steps[-1][0] if length is None else length
        self.after = after
        self.t = 0.0

    @property
    def done(self):
        return self.t >= self.length

    def tick(self, car, dt=TICK):
        t = self.t
        self.t += dt
        if t == 0.0 and self.after is not None and hasattr(self.after, "nose"):
            ahead = car.ori.forward.flat().normal()
            self.after.nose = -ahead if self.after.turned else ahead
        if t > 0.35 and car.on_ground:
            self.t = max(self.t, self.length)       # back on its wheels: the rest is for the air
            return Controls(throttle=1.0)
        for until, values in self.steps:
            if t < until:
                c = Controls(**values)
                return c.clamped()
        if self.after is not None:
            return self.after(car, t)
        return Controls()


def dodge(direction=(1.0, 0.0), jump_time=0.08, throttle=1.0):
    """Jump, then flip towards `direction` (car-local (forward, right)): front flip (1, 0), side flip (0, +-1)."""
    fx, fy = direction
    n = math.hypot(fx, fy) or 1.0
    fx, fy = fx / n, fy / n
    return Sequence("dodge", [
        (jump_time, {"jump": True, "throttle": throttle}),
        (jump_time + 0.05, {"throttle": throttle}),
        (jump_time + 0.12, {"jump": True, "pitch": -fx, "yaw": fy, "throttle": throttle}),
        # the stick stays with the flip: let go of it, the car stops short and lands on its tail
        (jump_time + 0.75, {"pitch": -fx, "throttle": throttle}),
    ])


def air_dodge(direction=(1.0, 0.0)):
    """The flip into a ball in the air."""
    n = math.hypot(*direction) or 1.0
    fx, fy = direction[0] / n, direction[1] / n
    return Sequence("air dodge", [(0.05, {"jump": True, "pitch": -fx, "yaw": fy, "throttle": 1.0}),
                                  (0.5, {"pitch": -fx, "throttle": 1.0})])


def jump(hold=0.2):
    return Sequence("jump", [(hold, {"jump": True}), (hold + 0.1, {})])


def level(turned=False, boost=False):
    """For the end of a flip: wheels down and the nose where the car looked before it (`turned`: the other way), until
    it lands. (car, t) -> Controls."""
    air = AirControl()

    def tick(car, _t):
        c = air.tick(car, tick.nose, Vec(0.0, 0.0, 1.0))
        c.throttle, c.boost = 1.0, boost
        return c.clamped()
    tick.nose = None
    tick.turned = turned
    return tick


def half_flip():
    """Back-flip, stop it on its back and roll upright: the car turns round fast without driving a circle."""
    return Sequence("half-flip", [
        (0.06, {"jump": True, "throttle": -1.0}),
        (0.10, {"throttle": -1.0}),
        (0.13, {"jump": True, "pitch": 1.0, "throttle": -1.0}),
        (0.30, {"pitch": 1.0, "throttle": -1.0}),
    ], length=1.5, after=level(turned=True))


def diagonal_flip(right=True):
    """A diagonal flip with a cancel, the kickoff's fast start (a speed flip)."""
    s = 1.0 if right else -1.0
    return Sequence("speedflip", [
        (0.05, {"jump": True, "throttle": 1.0, "boost": True}),
        (0.08, {"throttle": 1.0, "boost": True}),
        (0.11, {"jump": True, "pitch": -1.0, "yaw": s, "throttle": 1.0, "boost": True}),
        (0.74, {"pitch": 1.0, "throttle": 1.0, "boost": True}),
    ], length=1.4, after=level(boost=True))


def flick(direction=(1.0, 0.0)):
    """From a dribble: a full jump that lifts the ball, then at once the flip into it."""
    fx, fy = direction
    return Sequence("flick", [
        (0.2, {"jump": True, "throttle": 1.0}),
        (0.22, {"throttle": 1.0}),
        (0.27, {"jump": True, "pitch": -fx, "yaw": fy}),
        (0.92, {"pitch": -fx}),
    ])


# ---------------------------------------------------------------- in the air


class AirControl:
    """PD on the car-frame angles to a wanted nose (and roof) direction."""

    def __init__(self, kp=3.6, kd=0.4, roll_kp=2.8, roll_kd=0.25):
        self.kp, self.kd, self.roll_kp, self.roll_kd = kp, kd, roll_kp, roll_kd
        self.prev = None

    def reset(self):
        self.prev = None

    def errors(self, car, forward, up=None):
        f = car.ori.local(forward)
        e_pitch = math.atan2(f.z, math.hypot(f.x, f.y) if f.x >= 0.0 else -math.hypot(f.x, f.y))
        e_yaw = math.atan2(f.y, f.x)
        e_roll = 0.0
        if up is not None:
            u = car.ori.local(up)
            e_roll = math.atan2(u.y, u.z)
        return wrap(e_pitch), wrap(e_yaw), wrap(e_roll)

    def tick(self, car, forward, up=None, dt=TICK):
        e = self.errors(car, forward, up)
        if self.prev is None:
            de = (0.0, 0.0, 0.0)
        else:
            de = tuple(wrap(a - b) / dt for a, b in zip(e, self.prev))
        self.prev = e
        c = Controls()
        c.pitch = clamp(self.kp * e[0] + self.kd * de[0], -1.0, 1.0)
        c.yaw = clamp(self.kp * e[1] + self.kd * de[1], -1.0, 1.0)
        c.roll = clamp(self.roll_kp * e[2] + self.roll_kd * de[2], -1.0, 1.0) if up is not None else 0.0
        return c


def aerial_need(car, target, time_left):
    """The average acceleration (vector) the car still needs to be at `target` in `time_left`, gravity counted."""
    t = max(0.05, time_left)
    gravity = Vec(0.0, 0.0, -GRAVITY)
    drift = car.pos + car.vel * t + gravity * (0.5 * t * t)
    return (target - drift) * (2.0 / (t * t))


def aerial(car, target, time_left, air, roll_ok=False, soft=False, face=None):
    """Controls in the air towards `target` at `time_left`: nose along the acceleration needed, boost while the nose
    points there and more push is needed. `soft`: a light touch (an air dribble), less boost near the ball. `face`: the
    ball: while no push is needed, and at the touch, the nose points at it (it is hit with the nose, not the roof)."""
    need = aerial_need(car, target, time_left)
    mag = need.length()
    if mag < 1.0:
        direction = (target - car.pos).normal(car.ori.forward)
    else:
        direction = need / mag
    nose = direction
    if face is not None and (mag < 260.0 or time_left < 0.25 or (time_left < 0.5 and mag < 700.0)):
        nose = (face - car.pos).normal(direction)
    c = air.tick(car, nose, Vec(0.0, 0.0, 1.0) if roll_ok else None)
    facing = car.ori.forward.dot(direction)
    limit = 120.0 if soft else 60.0
    c.boost = facing > 0.85 and mag > limit and car.boost > 0.0
    c.throttle = 1.0
    return c.clamped()


def launch_ready(car, target, time_left):
    """Would a jump now (then boost) get the car to `target` in time? The acceleration needed against what boost
    gives (with some margin)."""
    if time_left <= 0.2:
        return False
    v0 = car.vel + Vec(0.0, 0.0, JUMP_SPEED + 200.0)
    t = time_left
    drift = car.pos + v0 * t + Vec(0.0, 0.0, -GRAVITY) * (0.5 * t * t)
    need = (target - drift) * (2.0 / (t * t))
    return need.length() < AIR_BOOST_ACCEL * 0.8


def recover(car, air, since_airborne, recover_s):
    """Wheels down and nose along the velocity, once the tier's reaction has passed."""
    if since_airborne < recover_s:
        return Controls(throttle=1.0)
    flat = car.vel.flat()
    forward = flat.normal(car.ori.forward.flat().normal(Vec(1.0, 0.0, 0.0)))
    c = air.tick(car, forward, Vec(0.0, 0.0, 1.0))
    c.throttle = 1.0
    return c.clamped()


# ---------------------------------------------------------------- estimates for the plays


def time_to_speed(v0, v1, boost):
    """Seconds to go from forward speed v0 to v1 (rough, throttle curve plus boost)."""
    t, v = 0.0, v0
    while v < v1 and t < 4.0:
        a = throttle_accel(v) + (BOOST_ACCEL if boost else 0.0)
        if a <= 0.0:
            return math.inf
        v += a * 0.05
        t += 0.05
    return t
