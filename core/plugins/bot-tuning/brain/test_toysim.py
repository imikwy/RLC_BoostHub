"""BoostHub Brain, tests only: a toy model of a car, to check the controllers on synthetic states.

Not Rocket League: ground driving along the heading with RL's throttle curve, boost and turn radius; jumps and
gravity; in the air each axis (pitch, yaw, roll) turns on its own with RL's torque and damping per axis. Good enough
to see that a controller steers the right way, settles without swinging and gets to a point about on time.
"""

import math
from types import SimpleNamespace as NS

from vec import BOOST_ACCEL, GRAVITY, JUMP_SPEED, MAX_SPEED, Vec, throttle_accel, turn_radius, wrap
from world import Car

TORQUE = (12.46, 9.11, 38.34)      # pitch, yaw, roll (rad/s^2 at full input)
DRAG = (2.80, 1.89, 4.47)
AIR_BOOST = 1058.0


class ToyCar:
    def __init__(self, x=0.0, y=0.0, z=17.0, yaw=0.0, speed=0.0, boost=100.0, pitch=0.0, roll=0.0, index=0, team=0):
        self.pos = Vec(x, y, z)
        self.vel = Vec(math.cos(yaw) * speed, math.sin(yaw) * speed, 0.0)
        self.rot = [pitch, yaw, roll]
        self.w = [0.0, 0.0, 0.0]
        self.boost = boost
        self.on_ground = z < 20.0
        self.index, self.team = index, team
        self.jump_held = 0.0
        self.jumped = False
        self.t = 0.0

    def car(self):
        return Car(self.index, self.team, pos=self.pos.copy(), vel=self.vel.copy(), rot=tuple(self.rot),
                   boost=self.boost, on_ground=self.on_ground, jumped=self.jumped)

    def step(self, c, dt=1.0 / 120.0):
        self.t += dt
        boosting = c.boost and self.boost > 0.0
        if boosting:
            self.boost = max(0.0, self.boost - 33.3 * dt)
        if self.on_ground:
            yaw = self.rot[1]
            fwd = Vec(math.cos(yaw), math.sin(yaw), 0.0)
            v = self.vel.dot(fwd)
            if c.throttle > 0.0:
                a = throttle_accel(v) * c.throttle if v >= 0.0 else 3500.0
            elif c.throttle < 0.0:
                a = -3500.0 if v > 0.0 else throttle_accel(-v) * c.throttle
            else:
                a = -525.0 * (1 if v > 0 else -1 if v < 0 else 0)
            if boosting:
                a += BOOST_ACCEL
            v = max(-MAX_SPEED, min(MAX_SPEED, v + a * dt))
            if abs(v) > 1e-6:
                rate = c.steer * abs(v) / turn_radius(v) * (1.0 if v > 0 else -1.0)
                if c.handbrake:
                    rate *= 1.6
                self.rot[1] = wrap(self.rot[1] + rate * dt)
            yaw = self.rot[1]
            self.vel = Vec(math.cos(yaw) * v, math.sin(yaw) * v, 0.0)
            if c.jump and not self.jumped:
                self.vel = self.vel + Vec(0.0, 0.0, JUMP_SPEED)
                self.on_ground = False
                self.jumped = True
                self.jump_held = 0.0
        else:
            if c.jump and self.jump_held < 0.2 and self.vel.z > 0:
                self.vel = self.vel + Vec(0.0, 0.0, 1458.3 * dt)
                self.jump_held += dt
            inputs = (c.pitch, c.yaw, c.roll)
            for i in range(3):
                self.w[i] += (TORQUE[i] * inputs[i] - DRAG[i] * self.w[i]) * dt
                self.rot[i] = wrap(self.rot[i] + self.w[i] * dt)
            if boosting:
                p, y = self.rot[0], self.rot[1]
                fwd = Vec(math.cos(p) * math.cos(y), math.cos(p) * math.sin(y), math.sin(p))
                self.vel = self.vel + fwd * (AIR_BOOST * dt)
            self.vel = self.vel + Vec(0.0, 0.0, -GRAVITY * dt)
        self.pos = self.pos + self.vel * dt
        if not self.on_ground and self.pos.z <= 17.0 and self.vel.z <= 0.0:
            self.pos = Vec(self.pos.x, self.pos.y, 17.0)
            self.vel = Vec(self.vel.x, self.vel.y, 0.0)
            self.on_ground = True
            self.jumped = False
            self.rot[0] = self.rot[2] = 0.0
            self.w = [0.0, 0.0, 0.0]


# ---------------------------------------------------------------- a toy match, for the play tests


def v3(x=0.0, y=0.0, z=0.0):
    return NS(x=x, y=y, z=z)


def player(team, x, y, yaw, bot=True, name="p", boost=33.0):
    return NS(team=team, is_bot=bot, name=name, boost=boost, demolished_timeout=-1.0, has_jumped=False,
              has_dodged=False, has_double_jumped=False, air_state="AirState.OnGround", latest_touch=None,
              player_id=0, physics=NS(location=v3(x, y, 17.0), velocity=v3(), angular_velocity=v3(),
                                      rotation=NS(pitch=0.0, yaw=yaw, roll=0.0)))


def packet(t, phase="Active", ball=(0.0, 0.0, 92.75), players=None):
    players = players if players is not None else [player(0, -2048, -2560, math.pi / 2),
                                                   player(1, 2048, 2560, -math.pi / 2)]
    return NS(match_info=NS(seconds_elapsed=t, frame_num=int(t * 120), match_phase=f"MatchPhase.{phase}"),
              balls=[NS(physics=NS(location=v3(*ball), velocity=v3(), angular_velocity=v3()))],
              players=players, boost_pads=[NS(is_active=True, timer=0.0) for _ in range(34)],
              teams=[NS(score=0), NS(score=0)])


PADS = [(Vec(x, y, 73.0), True) for x, y in ((-3584, 0), (3584, 0), (-3072, -4096), (3072, -4096), (-3072, 4096),
                                             (3072, 4096))]
SPAWNS_2V2 = ((-2048, -2560, math.pi / 2), (0, -4608, math.pi / 2), (2048, 2560, -math.pi / 2),
              (0, 4608, -math.pi / 2))


def hit(c, p, v):
    """A toy car `c` (ToyCar) touching the toy ball at p with velocity v: the ball's new (p, v), or None. A ground hit
    sends the ball along the line from the car's centre, mostly flat, a little up (as RL's hits from a car's nose)."""
    d = p - c.pos
    if d.length() >= 92.75 + 70.0:
        return None
    n = Vec(d.x, d.y, d.z * 0.35).normal()
    rel = (c.vel - v).dot(n)
    if rel <= -50.0:
        return None
    v = v + n * (max(rel, 0.0) * 1.4 + 300.0)
    p = c.pos + n * (92.75 + 71.0)
    return Vec(p.x, p.y, max(92.75, p.z)), Vec(v.x, v.y, min(v.z, 900.0))


class ToyMatch:
    """A toy 2v2 of Pilots: toy cars, a toy ball (gravity, bounces, walls, goals, a hit pushes it along the line from
    the car's centre), packets shaped like RLBot's. Not Rocket League: a yardstick for how a team plays (how often it
    goes for the ball and shoots, where it stands), not for mechanics. `profiles`: one per car (team 0, 0, 1, 1)."""

    GOAL_Y = 5120.0
    GOAL_X = 893.0

    def __init__(self, profiles, pilot_cls, dt=1.0 / 120.0):
        self.toys = [ToyCar(x, y, yaw=yaw, index=i, team=i // 2) for i, (x, y, yaw) in enumerate(SPAWNS_2V2)]
        self.pilots = [pilot_cls(i, t.team, p, PADS, log=print) for i, (t, p) in enumerate(zip(self.toys, profiles))]
        self.dt = dt
        self.t = 0.0
        self.ball = Vec(0.0, 0.0, 92.75)
        self.bvel = Vec()
        self.touch = [None] * 4
        self.phase = "Kickoff"
        self.reset_at = None
        self.goals = [0, 0]
        self.shots = [0, 0]
        self.touches = [0, 0, 0, 0]
        self.own_half = [0, 0, 0, 0]
        self.ticks = 0
        self.live_ticks = 0
        self.free_wait = 0          # ticks the ball lies free (no car within 2000) in midfield
        self.free_ticks = 0
        self.last_toucher = None
        self.errors = []

    def packet(self):
        pl = []
        for i, c in enumerate(self.toys):
            p = player(c.team, c.pos.x, c.pos.y, c.rot[1], boost=c.boost)
            p.physics.location = v3(c.pos.x, c.pos.y, c.pos.z)
            p.physics.velocity = v3(c.vel.x, c.vel.y, c.vel.z)
            p.physics.rotation = NS(pitch=c.rot[0], yaw=c.rot[1], roll=c.rot[2])
            p.air_state = "AirState.OnGround" if c.on_ground else "AirState.InAir"
            p.latest_touch = NS(game_seconds=self.touch[i]) if self.touch[i] is not None else None
            pl.append(p)
        pk = packet(self.t, phase=self.phase, ball=(self.ball.x, self.ball.y, self.ball.z), players=pl)
        pk.balls[0].physics.velocity = v3(self.bvel.x, self.bvel.y, self.bvel.z)
        return pk

    def kickoff(self):
        for c, (x, y, yaw) in zip(self.toys, SPAWNS_2V2):
            c.pos, c.vel, c.rot, c.w = Vec(x, y, 17.0), Vec(), [0.0, yaw, 0.0], [0.0, 0.0, 0.0]
            c.on_ground, c.jumped, c.boost = True, False, 33.0
        self.ball, self.bvel = Vec(0.0, 0.0, 92.75), Vec()
        self.phase = "Kickoff"

    def run(self, seconds):
        for _ in range(int(seconds / self.dt)):
            self.step()
        return self

    def step(self):
        pk = self.packet()
        for i, p in enumerate(self.pilots):
            c, m = p.step(pk, None)
            if m:
                for j, q in enumerate(self.pilots):
                    if j != i:
                        q.message(i, self.toys[i].team, m)
            self.toys[i].step(c, self.dt)
        self.ball_step()
        self.ticks += 1
        if self.phase == "Active":
            self.live_ticks += 1
            for i, c in enumerate(self.toys):
                if (c.pos.y < 0.0) == (c.team == 0):
                    self.own_half[i] += 1
            near = min(c.pos.dist2d(self.ball) for c in self.toys)
            if abs(self.ball.y) < 3000.0 and self.bvel.length() < 600.0:
                self.free_ticks += 1
                if near > 1500.0:
                    self.free_wait += 1
        if self.phase == "GoalScored" and self.t - self.reset_at > 1.0:
            self.kickoff()
        for c in self.toys:
            for pos, _ in PADS:
                if c.pos.dist2d(pos) < 200.0:
                    c.boost = 100.0
        self.t += self.dt

    def ball_step(self):
        dt = self.dt
        if self.phase == "GoalScored":
            return
        v = self.bvel + Vec(0.0, 0.0, -650.0 * dt)
        p = self.ball + v * dt
        if p.z < 92.75:
            p = Vec(p.x, p.y, 92.75)
            v = Vec(v.x * 0.98, v.y * 0.98, -v.z * 0.6 if v.z < -50.0 else 0.0)
        if p.z > 1950.0:
            p, v = Vec(p.x, p.y, 1950.0), Vec(v.x, v.y, -abs(v.z) * 0.6)
        if abs(p.x) > 3990.0:
            p, v = Vec(math.copysign(3990.0, p.x), p.y, p.z), Vec(-v.x * 0.6, v.y, v.z)
        if abs(p.y) > self.GOAL_Y - 100.0:
            if abs(p.x) < self.GOAL_X - 92.0 and p.z < 642.0:
                if abs(p.y) > self.GOAL_Y + 92.0:
                    self.goals[0 if p.y > 0.0 else 1] += 1
                    self.phase, self.reset_at = "GoalScored", self.t
            else:
                p, v = Vec(p.x, math.copysign(self.GOAL_Y - 100.0, p.y), p.z), Vec(v.x, -v.y * 0.6, v.z)
        # rolling resistance
        flat = Vec(v.x, v.y, 0.0)
        if p.z < 95.0 and flat.length() > 1.0:
            v = v - flat.normal() * min(flat.length(), 230.0 * dt)
        for i, c in enumerate(self.toys):
            out = hit(c, p, v)
            if out is not None:
                p, v = out
                again = self.touch[i] is not None and self.t - self.touch[i] < 0.15    # the same contact
                self.touch[i] = self.t
                if self.phase == "Kickoff":
                    self.phase = "Active"
                if not again:
                    self.touches[i] += 1
                    self.count_shot(c.team, p, v)
        self.ball, self.bvel = p, v

    def count_shot(self, team, p, v):
        """A touch that sends the ball on target: in a straight line to their goal mouth."""
        dirn = 1.0 if team == 0 else -1.0
        if v.y * dirn < 300.0:
            return
        t = (dirn * self.GOAL_Y - p.y) / v.y
        if 0.0 < t < 4.0 and abs(p.x + v.x * t) < self.GOAL_X + 60.0:
            self.shots[team] += 1

    def report(self):
        mins = max(1e-6, self.live_ticks * self.dt / 60.0)
        return {
            "minutes": round(mins, 2),
            "goals": list(self.goals),
            "shots_per_min": round(sum(self.shots) / mins, 2),
            "touches_per_min": round(sum(self.touches) / mins, 2),
            "own_half": [round(h / max(1, self.live_ticks), 2) for h in self.own_half],
            "free_wait": round(self.free_wait / max(1, self.free_ticks), 2),
            "errors": [sorted(p.failed) for p in self.pilots],
        }
