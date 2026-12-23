"""BoostHub Brain: how long this car really needs (pure Python, test_motion.py).

world.eta compares cars quickly for the decision. Here is what the execution plans with: the way the car will
actually drive (round to the shot's line, then along it) and what it can still reach in the air. A plan made with
these is kept until the ball's path changes or the car cannot make it any more: a meeting point worked out afresh
from the car's present speed at every look moves away as fast as the car comes.
"""

import math

from vec import (AIR_BOOST_ACCEL, BALL_RADIUS, BOOST_PER_SECOND, DRIVE_SPEED, GRAVITY, JUMP_SPEED, MAX_SPEED, Vec,
                 clamp, speed_for)
from world import GROUND_REACH_Z, JUMP_REACH_Z

CONTACT = BALL_RADIUS + 55.0      # the car's centre this far behind the ball's at a touch
TIGHT = 330.0                     # a curve onto the shot's line tighter than this is not driven
TURN_ROOM = 400.0                 # facing away from the ball it needs this much to turn round
RUN_UP = 700.0                    # but from this far behind the ball
AIR_USE = 0.86                    # share of the boost's push an aerial is planned with
DOUBLE_JUMP_Z = 450.0             # an aerial at least this much higher than the car starts with two jumps


def drive_time(dist, speed, boost):
    """Seconds for `dist` straight ahead from forward speed `speed`, flat out, with `boost` (0..100) in the tank."""
    v = max(0.0, speed)
    if dist <= 0.0:
        return 0.0
    t = 0.0
    if boost > 1.0 and v < MAX_SPEED:
        # with boost: about 1700 on top of rolling, less the faster it already is
        acc = 1700.0 if v < 1000.0 else 1300.0
        burn = boost / BOOST_PER_SECOND
        t_acc = min((MAX_SPEED - v) / acc, burn)
        d_acc = v * t_acc + 0.5 * acc * t_acc * t_acc
        if d_acc >= dist:
            return (-v + math.sqrt(v * v + 2.0 * acc * dist)) / acc
        dist -= d_acc
        t += t_acc
        v += acc * t_acc
        return t + dist / max(v, DRIVE_SPEED)
    if v >= DRIVE_SPEED:
        return dist / v                 # rolling: with the throttle held it keeps its speed
    acc = 900.0
    t_acc = (DRIVE_SPEED - v) / acc
    d_acc = v * t_acc + 0.5 * acc * t_acc * t_acc
    if d_acc >= dist:
        return (-v + math.sqrt(v * v + 2.0 * acc * dist)) / acc
    return t_acc + (dist - d_acc) / DRIVE_SPEED


def bend(me, ball, d):
    """The radius of the curve that brings the car onto the line `d` just behind the ball (inf: it is on it)."""
    off = Vec(ball.x - d.x * CONTACT - me.pos.x, ball.y - d.y * CONTACT - me.pos.y, 0.0)
    beside = abs(off.x * d.y - off.y * d.x)
    if beside < 30.0:
        return math.inf
    along = off.dot(d)
    return (beside * beside + max(0.0, along) ** 2) / (2.0 * beside)


def approach(me, ball, d):
    """The way to a touch of the ball at `ball` along `d`: (the point to drive at now, the length of the whole way).
    The point lies behind the ball on the shot's line, closer the nearer and the better lined up the car is."""
    contact = Vec(ball.x - d.x * CONTACT, ball.y - d.y * CONTACT, 0.0)
    off = (contact - me.pos).flat()
    dist = off.length()
    along = off.dot(d)                                        # how far behind the contact the car is, on the line
    beside = abs(off.x * d.y - off.y * d.x)                   # and how far off the line
    tight = (beside * beside + max(0.0, along) ** 2) < 2.0 * beside * TIGHT and dist < 600.0
    if tight or (dist < TURN_ROOM and me.ori.forward.dot(d) < 0.3):
        # no car turns that tightly, or that close to the ball facing away from it: a new run-up from further back
        return contact - d * RUN_UP, me.pos.dist2d(contact - d * RUN_UP) + RUN_UP
    if beside < 40.0 and along > 0.0:
        return contact, dist
    if along > 0.0:
        lead = clamp(min(along * 0.6, beside * 1.1), 0.0, 1100.0)
    else:
        lead = clamp(beside * 0.5 + 250.0, 250.0, 700.0)
    aim = contact - d * lead
    return aim, me.pos.dist2d(aim) + lead


def strike_time(me, ball, d):
    """Seconds until the car touches the ball at `ball` coming along `d`."""
    aim, way = approach(me, ball, d)
    first = abs(me.angle_to(aim)) if me.pos.dist2d(aim) > 60.0 else 0.0
    to = (aim - me.pos).flat().normal(d)
    second = math.acos(clamp(to.dot(d), -1.0, 1.0))
    speed = max(0.0, me.forward_speed)
    turn = first / math.pi * (0.5 + 0.7 * speed / MAX_SPEED) + 0.22 * second
    t = turn + drive_time(way, speed * max(0.0, math.cos(first)), me.boost)
    # a tight curve onto the line is driven slower
    t += (MAX_SPEED - speed_for(max(260.0, bend(me, ball, d)))) / 2600.0 * min(1.0, 900.0 / max(300.0, way))
    if ball.z > GROUND_REACH_Z:
        t += 0.1
    if not me.on_ground:
        t += 0.2 + max(0.0, me.pos.z - 50.0) / 900.0
    return t


class Meet:
    """Where and when: the ball at `pos` at time `t`, struck along `d`; `slack` < 0: that much too late."""
    __slots__ = ("t", "pos", "d", "slack")

    def __init__(self, t, pos, d, slack):
        self.t, self.pos, self.d, self.slack = t, pos, d, slack


def first_strike(me, world, direction, until=math.inf, top=JUMP_REACH_Z):
    """The first point of the ball's path the car can strike along `direction(point of the path)`; the one it is least
    late for when there is none. Looked at every other point, then the one between."""
    path, now = world.path, world.time
    best = None
    prev = None
    for i in range(0, len(path), 2):
        s = path[i]
        dt = s.t - now
        if dt < 0.0:
            continue
        if s.t > until:
            break
        if s.pos.z > top:
            prev = None
            continue
        d = direction(s)
        slack = dt - strike_time(me, s.pos, d)
        if slack >= 0.0:
            if prev is not None:
                m = path[i - 1]
                if m.pos.z <= top:
                    dm = direction(m)
                    sm = m.t - now - strike_time(me, m.pos, dm)
                    if sm >= 0.0:
                        return Meet(m.t, m.pos, dm, sm)
            return Meet(s.t, s.pos, d, slack)
        if best is None or slack > best.slack:
            best = Meet(s.t, s.pos, d, slack)
        prev = i
    return best


# ---------------------------------------------------------------- in the air


def air_need(me, target, t, jump=0):
    """The push (vector, uu/s^2) the car needs from now on to be at `target` in `t` seconds. `jump`: 1 or 2 jumps
    still to come first (from the ground)."""
    t = max(0.05, t)
    v = me.vel
    rise = 0.0
    if jump:
        v = v + me.ori.up * (JUMP_SPEED + 240.0)      # the first jump held for its full 0.2 s
        rise = -24.0
        if jump == 2:
            v = v + me.ori.up * JUMP_SPEED
            rise -= 65.0                              # the second one comes a little later
    drift = Vec(me.pos.x + v.x * t, me.pos.y + v.y * t, me.pos.z + v.z * t + rise - 0.5 * GRAVITY * t * t)
    return (target - drift) * (2.0 / (t * t))


def air_slack(me, target, t, jump=0):
    """How comfortably the car reaches `target` in `t` seconds by boosting: 1 = without boost, 0 = just, < 0 = not."""
    if t <= 0.05:
        return 1.0 if me.pos.dist(target) < 160.0 else -1.0
    need = air_need(me, target, t, jump)
    push = need.length()
    if push < 1.0:
        return 1.0
    # the nose has to come round first: that time gives no push
    cos = clamp(me.ori.forward.dot(need) / push, -1.0, 1.0)
    if jump and cos < 0.1 and push > 250.0:
        return -1.0                 # it would have to turn against its own way first: drive on
    turn = (0.12 if jump else 0.0) + math.acos(cos) * 0.33
    left = t - turn
    if left <= 0.05:
        return -1.0 if push * t * t > 200.0 else 0.2
    # the same way covered in the time that is left once the nose is there
    push = push * (t * t) / (left * (2.0 * t - left))
    burn = push / AIR_BOOST_ACCEL * left * BOOST_PER_SECOND
    if burn > me.boost:
        return min(-0.01, 1.0 - burn / max(1.0, me.boost))
    return 1.0 - push / (AIR_BOOST_ACCEL * AIR_USE)


def run_up(me, pos):
    """Seconds an aerial to `pos` takes from the ground with a run-up: the way there on the ground, and at least the
    time the climb takes."""
    off = pos - me.pos
    dist = math.hypot(off.x, off.y)
    ang = abs(me.angle_to(pos)) if dist > 100.0 else 0.0
    speed = max(0.0, me.forward_speed)
    drive = ang / math.pi * (0.5 + 0.7 * speed / MAX_SPEED) + \
        drive_time(dist - 100.0, speed * max(0.0, math.cos(ang)), max(0.0, me.boost - 40.0))
    return max(drive + 0.15, 0.45 + pos.z / 800.0)


def ground_aerial(me, world, direction, top):
    """The first point of the ball's path the car can go up to after a run-up: Meet, or None."""
    now = world.time
    for i in range(0, len(world.path), 2):
        s = world.path[i]
        dt = s.t - now
        if dt < 0.4 or not JUMP_REACH_Z < s.pos.z <= top:
            continue
        slack = dt - run_up(me, s.pos)
        if slack >= 0.0:
            return Meet(s.t, s.pos, direction(s), slack)
    return None


def jumps_for(me, target):
    return 2 if target.z - me.pos.z > DOUBLE_JUMP_Z else 1


def first_aerial(me, world, direction, top, low=JUMP_REACH_Z, near=None, margin=0.0):
    """The first point of the ball's path (above `low`, up to `top`) the car reaches when it goes up now, or in the
    air already: Meet, or None. `near`: a time to stay close to (the plan it is flying). `margin`: only with that much
    push to spare."""
    path, now = world.path, world.time
    best = None
    for i in range(0, len(path), 2):
        s = path[i]
        dt = s.t - now
        if dt < 0.1:
            continue
        if dt > 3.0:
            break
        if s.pos.z > top or s.pos.z < low:
            continue
        d = direction(s)
        target = s.pos - d * (BALL_RADIUS * 1.1)
        slack = air_slack(me, target, dt, jumps_for(me, target) if me.on_ground else 0)
        if slack < margin:
            continue
        if near is None:
            return Meet(s.t, s.pos, d, slack)
        if best is None or abs(s.t - near) < abs(best.t - near):
            best = Meet(s.t, s.pos, d, slack)
    return best
