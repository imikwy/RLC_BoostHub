"""BoostHub Brain: execution, the chosen action as controls 120 times a second (pure Python, test_plays.py).

Two speeds:
    plan(choice, situation, live)
                              at each decision step (15-30 a second). The choice was made on what the car saw
                              `reaction_delay_ms` ago (situation); the plan is made on the ball as it is now (live):
                              a person decides late, but once they go they watch the real ball. So where and when to
                              meet the ball comes from `live`, the way to send it from the choice (with its aim error,
                              a turn of the direction, never of the contact point).
    tick(me, seen, now)       every tick, on the car's own current state: the controllers of control.py towards that
                              plan; timed sequences (jumps, flips) run to their end once started

Where a play needs the ball every tick (a dribble), it comes from the live path read at the current time.

Tier gates (tiers.json): half-flips, powerslides, dribbles and flicks, air roll, air dribbles and wavedashes only
where the tier uses them; aerials only up to the tier's aerial height (actions.py).
"""

import math
import random

import actions as A
import hit as H
from control import (TICK, AirControl, Controls, aerial, air_dodge, dodge, drive, flick, half_flip, jump, recover,
                     speed_controls, steer_to)
from kickoff import Kickoff
from motion import CONTACT, air_slack, first_aerial, ground_aerial, jumps_for, run_up
from perceive import misread, turn
from vec import (BALL_RADIUS, FIELD_X, FIELD_Y, GOAL_HALF_WIDTH, MAX_SPEED, Vec, ahead, clamp, own_goal, side,
                 their_goal, turn_radius, wrap)
from world import GROUND_REACH_Z, JUMP_REACH_Z, clamp_field, eta, goal_bound, intercept


class Plan:
    __slots__ = ("kind", "t", "ball", "dir", "flip", "pos", "face", "speed", "boost", "target", "soft", "slack",
                 "go", "since", "hit", "made")

    def __init__(self, kind, t=0.0, ball=None, dir=None, flip=False, pos=None, face=None, speed=MAX_SPEED,
                 boost=True, target=None, soft=False):
        self.kind, self.t, self.ball, self.dir, self.flip = kind, t, ball, dir, flip
        self.pos, self.face, self.speed, self.boost, self.target, self.soft = pos, face, speed, boost, target, soft
        self.slack = 0.0          # a strike: seconds to spare (< 0: late)
        self.go = False           # an aerial: up now
        self.made = 0.0           # when it was worked out
        self.hit = None           # a strike: the touch (hit.Hit)
        self.since = None         # the choice it belongs to (its start)

    def __repr__(self):
        return f"Plan({self.kind} t={self.t:.2f} ball={self.ball} pos={self.pos})"


class Executor:
    def __init__(self, index, profile, seed=0):
        self.index = index
        self.profile = profile
        self.air = AirControl()
        self.seq = None
        self.plan_ = None
        self.choice = None
        self.live = None
        self.chasing = None            # a ball that rolls the wrong way: "past" it first, then "back" at it
        self.kick = Kickoff(profile, seed)
        self.airborne_since = None
        self.reversing = None          # seconds left of backing away from a wall
        self.jump_t = None             # time since an aerial's takeoff began
        self.jumps = 1                 # and how many jumps it takes
        self.rng = random.Random(seed * 7919 + index)
        self.off, self.off_since = None, None      # how this action misjudges the ball, see misjudge()
        self.recover_s = float(profile.skill("recover_ms", 150)) / 1000.0
        self.share = float(profile.skill("speed_share", 1.0))

    def skill(self, key):
        return bool(self.profile.skill(key, False))

    def misjudge(self, choice):
        """How this action misjudges the ball (uu a second): drawn once when it starts and kept, no jitter."""
        if self.off_since != choice.since:
            self.off_since = choice.since
            sigma = self.profile.misread
            x, y, z = (clamp(self.rng.gauss(0.0, 1.0), -2.0, 2.0) * sigma for _ in range(3))
            self.off = Vec(x, y, z * 0.7) if sigma > 0.0 else None
        return self.off

    # ---- at each decision step
    def plan(self, choice, s, live=None):
        """Work out the plan for `choice`, chosen on the situation `s` (actions.Situation, delayed), against the ball
        as it is now (`live`: the current World; without it the delayed one)."""
        self.choice = choice
        if live is not None and choice is not None and choice.action in A.BALL:
            live = misread(live, self.misjudge(choice))
        self.live = live
        chase = None
        if choice is None:
            self.plan_ = None
            return None
        a = choice.action
        team = s.team
        aerial_play = a in (A.AERIAL, A.AIR_DRIBBLE)
        now_ = live if live is not None else s.world
        it = s.air if aerial_play else s.mine
        shot = s.shot
        if live is not None and a in A.BALL:
            it = intercept(s.me, live, s.aerial_height if aerial_play else JUMP_REACH_Z)
            shot = goal_bound(live.path, team)
        old, p = self.plan_, None
        if self.seq is not None and old is not None and old.kind == "strike" and old.since == choice.since and \
                a in A.BALL and not s.me.on_ground:
            return old                     # in the middle of a flip: the plan it was made for stands
        if a in (A.SHOOT, A.CLEAR, A.SAVE, A.CHALLENGE, A.PASS):
            if a == A.SHOOT:
                d = A.shot_direction(it.pos, team)
            elif a in (A.CLEAR, A.SAVE):
                d = A.clear_direction(it.pos, team)
            elif a == A.PASS:
                d = pass_direction(it.pos, s) or A.shot_direction(it.pos, team)
            else:
                # a 50/50: through the ball, leaning towards their half
                through = (it.pos - s.me.pos).flat().normal(Vec(0.0, side(team), 0.0))
                d = (through * 2.0 + A.shot_direction(it.pos, team)).normal(through)
            d = turn(d, choice.aim)
            p = self.strike(s, now_, choice, shot, old) or Plan("strike", t=it.t, ball=it.pos, dir=d)
            p.flip = a != A.PASS
            late = p.slack < -0.15
            # only when defending or when the ball would roll into our goal, and only without a touch that sends it
            # away from there: any other ball is better met directly
            good = p.hit is not None and p.hit.out is not None and p.hit.out.y * side(team) > 0.0
            chase = live is not None and a != A.CHALLENGE and (shot is not None or a in (A.CLEAR, A.SAVE)) and \
                (not good or self.chasing is not None) and self.chase(s.me, live.ball, d)
            if chase:
                p.kind, p.dir = "chase", d
            if shot is not None and (too_late(s.me, shot, live.time) if chase else
                                     a == A.SAVE and late):
                # no time to hit it well: into its way, wherever on the way in the car is soonest
                p = block(s.me, now_, shot, team)
        elif a in (A.AERIAL, A.AIR_DRIBBLE):
            p = self.up(s, now_, choice, it, old)
        elif a == A.DRIBBLE:
            p = Plan("dribble", target=their_goal(team))
        elif a == A.DEMO_CHASE:
            o = s.world.car(choice.memo.get("target")) if choice.memo.get("target") is not None else None
            p = Plan("demo", target=o.index if o else None, pos=o.pos if o else None, face=o.vel if o else None,
                     t=s.now) if o else Plan("spot", pos=back_post(s), face=s.ball.pos, speed=self.share * 1800.0)
        elif a == A.GET_BOOST:
            pad = choice.memo.get("pad") or s.pad
            p = Plan("boost", pos=pad.pos if pad else back_post(s), speed=MAX_SPEED * self.share)
        elif a == A.ROTATE_BACK:
            p = Plan("spot", pos=back_post(s), face=s.ball.pos, speed=MAX_SPEED * self.share,
                     boost=s.danger > 0.5 or s.me.boost > 60.0)
        elif a == A.SHADOW_DEFEND:
            spot = shadow_spot(s)
            far = s.me.pos.dist2d(spot) > 700.0
            p = Plan("spot", pos=spot, face=s.ball.pos, speed=MAX_SPEED * self.share if far else shadow_speed(s),
                     boost=far or s.danger > 0.6)
        elif a == A.POSITION_PASS:
            p = Plan("spot", pos=support_spot(s), face=s.ball.pos, speed=1600.0 * self.share + 400.0, boost=False)
        elif a == A.KICKOFF:
            p = Plan("kickoff")
        if not chase:
            self.chasing = None
        if p is not None:
            p.since = choice.since
        self.plan_ = p
        return p

    def strike(self, s, world, choice, shot, old):
        """The touch to go for (hit.py): where, when and with which side of the nose. A plan is kept while the ball
        goes where it went and the car can still be there: worked out afresh every time, it would slip away with
        every look."""
        me, a, team = s.me, choice.action, s.team
        kind = {A.SHOOT: "SHOOT", A.PASS: "PASS", A.CHALLENGE: "CHALLENGE"}.get(a, "CLEAR")
        passing = pass_direction(s.mine.pos, s) if a == A.PASS else None
        if a == A.PASS and passing is None:
            kind = "SHOOT"

        def want(point):
            if passing is not None:
                return passing
            if kind == "CHALLENGE":
                # a 50/50: through the ball, leaning towards their half
                through = (point.pos - me.pos).flat().normal(Vec(0.0, side(team), 0.0))
                return (through + A.shot_direction(point.pos, team)).normal(through)
            return A.shot_direction(point.pos, team) if kind == "SHOOT" else A.clear_direction(point.pos, team)

        until = shot.t - 0.05 if shot is not None else math.inf
        rival = min((intercept(o, world, JUMP_REACH_Z).dt + A.asleep(o) for o in s.opps), default=math.inf)
        if a == A.CHALLENGE and rival > s.mine.dt + FREE and s.mine.pos.y * side(team) > 0.0:
            kind = "SHOOT"             # nobody near in time: no 50/50, a shot
        rival = min(rival - 0.1, until - world.time - 0.15)
        if old is not None and old.kind == "strike" and old.hit is not None and old.since == choice.since and me.on_ground:
            left = old.t - world.time
            at = world.ball_at(old.t)
            if left > 0.0 and at.pos.dist(old.ball) < 60.0:
                old.hit.ball = old.ball = at.pos
                slack = left - H.time_to(me, old.hit)
                # somebody else is there first by now: no more time for the wide way
                beaten = old.hit.wide and rival < left - 0.3 and world.time - old.made > 0.25
                if (slack > -0.15 or left < 0.3) and not beaten:
                    old.slack = slack
                    return old
        m = H.best_hit(me, world, kind, team, want, until, rival, flip=self.skill("flip_hit"),
                       waited=world.time - max(choice.since, me.touch))
        if m is None:
            return None
        d = turn(m.out.flat().normal(m.heading) if m.out is not None else m.heading, choice.aim)
        p = Plan("strike", t=m.t, ball=m.ball, dir=d)
        p.hit, p.slack, p.made = m, m.slack, world.time
        return p

    def up(self, s, world, choice, it, old):
        """An aerial: under the ball's path until going up now gets there, then up, and it stays with that point."""
        me, team = s.me, s.team

        def line(point):
            return turn(A.aerial_line(point, team), choice.aim)
        soft = choice.action == A.AIR_DRIBBLE
        flying = not me.on_ground and old is not None and old.kind == "aerial" and old.go
        if flying:
            left = old.t - world.time
            at = world.ball_at(old.t)
            target = at.pos - old.dir * AIR_CONTACT
            if left < 0.12 or air_slack(me, target, left) > -0.3:
                p = Plan("aerial", t=old.t, ball=at.pos, dir=old.dir, soft=soft)
                p.go = True
                return p
        near = old.t if flying else None
        m = first_aerial(me, world, line, s.aerial_height + 150.0, near=near,
                         margin=A.TAKEOFF if me.on_ground else 0.0)
        if m is None and flying:
            m = first_aerial(me, world, line, s.aerial_height + 150.0, low=150.0, near=near)
        if m is not None:
            p = Plan("aerial", t=m.t, ball=m.pos, dir=m.d, soft=soft)
            p.go = True
            return p
        if flying:
            return old
        # not yet: a run-up that has the car going the ball's way when it leaves the ground. That point is kept too
        if old is not None and old.kind == "aerial" and old.since == choice.since and not old.go:
            left = old.t - world.time
            if left > 0.4 and world.ball_at(old.t).pos.dist(old.ball) < 60.0 and run_up(me, old.ball) < left + 0.15:
                target = old.ball - old.dir * AIR_CONTACT
                old.go = air_slack(me, target, left, jumps_for(me, target)) >= A.TAKEOFF
                return old
        m = ground_aerial(me, world, line, s.aerial_height)
        if m is not None:
            return Plan("aerial", t=m.t, ball=m.pos, dir=m.d, soft=soft)
        return Plan("aerial", t=it.t, ball=it.pos, dir=line(world.ball_at(it.t)), soft=soft)

    # ---- every tick
    def tick(self, me, seen, now):
        """Controls for this tick. `me`: the car now; `seen`: the world the brain sees (delayed)."""
        if me is None or me.demolished:
            self.seq = None
            self.kick.reset()
            return Controls()
        if me.on_ground:
            self.airborne_since = None
        elif self.airborne_since is None:
            self.airborne_since = now
        if seen is not None and seen.kickoff:
            return self.kick.tick(me, seen, now).clamped()
        if self.kick.role is not None:
            self.kick.reset()
        if self.seq is not None:
            c = self.seq.tick(me)
            if self.seq.done:
                self.seq = None
            return c
        p = self.plan_
        if p is None:
            return self.fallback(me, seen, now)
        if p.kind == "aerial":
            c = self.do_aerial(me, p, now)
        elif not me.on_ground:
            c = self.in_air(me, now)
        elif p.kind == "strike":
            c = self.do_strike(me, p, now)
        elif p.kind == "chase":
            c = self.do_chase(me, p, now)
        elif p.kind == "block":
            c = self.do_block(me, p, now)
        elif p.kind == "dribble":
            c = self.do_dribble(me, seen, now)
        elif p.kind == "demo":
            c = self.do_demo(me, seen, p, now)
        elif p.kind in ("spot", "boost"):
            c = self.do_spot(me, p)
        else:
            c = self.fallback(me, seen, now)
        return c.clamped()

    # ---- the pieces
    def fallback(self, me, seen, now):
        if not me.on_ground:
            return self.in_air(me, now)
        goal = own_goal(me.team) * 0.85
        return drive(me, goal, 1400.0, boost_ok=False)

    def in_air(self, me, now):
        since = now - self.airborne_since if self.airborne_since is not None else 0.0
        c = recover(me, self.air, since, self.recover_s)
        # a wavedash where the tier does it: a forward dodge the moment before the wheels touch, landing level
        if self.skill("wavedash") and not me.flipped and me.pos.z < 60.0 and me.vel.z < -200.0 and \
                me.ori.up.z > 0.93 and since > self.recover_s:
            self.seq = dodge((1.0, 0.0), jump_time=0.0)
            self.seq.t = 0.05             # straight to the dodge's second press
            return self.seq.tick(me)
        return c

    def turn_round(self, me, target):
        """A half-flip where the tier does it: the target behind, slow, far enough to be worth it."""
        if not self.skill("half_flip") or not me.on_ground:
            return None
        if abs(me.angle_to(target)) > 2.7 and me.forward_speed < 300.0 and me.pos.dist2d(target) > 1200.0:
            self.seq = half_flip()
            return self.seq.tick(me)
        return None

    def flip_on(self, me, target, dist, time_left=math.inf):
        """A front flip for speed on a long straight way (half a second of boost for free), where the tier does it."""
        v = me.forward_speed
        if not self.skill("flip_drive") or not me.on_ground or not 1000.0 < v < 1750.0 or \
                (me.boost > 25.0 and time_left < 9.0):
            return None
        if abs(me.angle_to(target)) > 0.12 or dist < (v + 500.0) * FLIP_LASTS + 300.0 or time_left < FLIP_LASTS + 0.3:
            return None
        self.seq = dodge((1.0, 0.0), jump_time=0.05)
        return self.seq.tick(me)

    def do_spot(self, me, p):
        target = p.pos
        dist = me.pos.dist2d(target)
        c = self.turn_round(me, target)
        if c is None and p.speed > 1300.0:
            c = self.flip_on(me, target, dist - 600.0)
        if c is not None:
            return c
        if dist < 350.0 and p.face is not None:
            # there: face the play, rolling slowly
            c = drive(me, p.face, 250.0, boost_ok=False)
            if abs(me.angle_to(p.face)) < 0.4:
                c.throttle = 0.0 if me.forward_speed > 100.0 else 0.15
            return c
        if p.kind == "boost":
            want, boost_ok = p.speed, me.boost > 30.0 and dist > 1800.0          # through the pad, not up to it
        else:
            want = p.speed if dist > 900.0 else max(700.0, p.speed * dist / 900.0)
            boost_ok = p.boost and me.boost > 12.0 and dist > 1500.0
        steer, ang = steer_to(me, target)
        back = self.off_the_wall(me, ang)
        if back is not None:
            return back
        throttle, boost = speed_controls(me, min(want, H.turn_speed(me, target.x, target.y)), boost_ok, ang)
        c = Controls(throttle=throttle, steer=steer, boost=boost)
        if self.skill("powerslide") and abs(ang) > 1.9 and me.forward_speed > 700.0:
            c.handbrake, c.boost = True, False
        return c

    def do_strike(self, me, p, now):
        hit = p.hit
        if hit is None:
            return drive(me, p.ball, MAX_SPEED, boost_ok=True, powerslide=self.skill("powerslide"))
        left = p.t - now
        seen = (self.live.ball_at(now) if self.live is not None else None)
        ball = seen.pos if seen is not None else p.ball
        off = ball - me.pos
        near = off.flat().length()
        u = off.flat().normal(me.ori.forward)
        closing = (me.vel - (seen.vel if seen is not None else Vec())).flat().dot(u)
        gap = (near - H.REACH) / max(200.0, closing)          # seconds until the nose is at the ball
        loc = me.local(ball)
        now_it = left < max(0.4, gap + 0.3)                    # this is the touch, not the ball on the way there
        ahead_ = now_it and loc.x > 0.0 and abs(loc.y) < 60.0 + 0.35 * loc.x
        # a ball that is too high for the nose: up to it, and into it with the flip
        if p.ball.z > GROUND_REACH_Z and ahead_ and near < 1100.0:
            rise = jump_time(p.ball.z)
            if left <= rise and (near - H.REACH) < max(300.0, closing) * (rise + 0.12):
                self.seq = JumpHit(self, p, self.skill("flip_hit"))
                return self.seq.tick(me)
        # the touch itself: a flip into the ball
        elif p.flip and self.skill("flip_hit") and ahead_ and ball.z < 190.0 and gap < 0.17 and closing > 300.0:
            self.seq = dodge((loc.x, loc.y if abs(loc.y) > 90.0 else 0.0), jump_time=0.04)
            return self.seq.tick(me)
        if hit.wide and not (now_it and near < 420.0):
            return self.swing(me, hit, p, left, ball)
        aim = clamp_field(hit.spot, 60.0)
        if now_it and near < LAST_METRES and loc.x > 0.0:
            aim = self.last_metres(me, hit, p, seen, near, closing)         # at the ball itself
        elif not now_it and seen is not None:
            aim = keep_clear(me, aim, seen)
        dist = me.pos.dist2d(aim)
        c = self.turn_round(me, aim) or self.flip_on(me, aim, dist, left)
        if c is not None:
            return c
        # late or just in time: flat out; time to spare: roll up to it so that it arrives with the ball, with speed
        steer, ang = steer_to(me, aim)
        back = self.off_the_wall(me, ang)
        if back is not None:
            return back
        if p.slack < 0.2 or (now_it and near < 420.0):
            want = MAX_SPEED
        else:
            want = clamp(me.pos.dist2d(hit.spot) / max(0.05, left - 0.05) * 1.1, 700.0, MAX_SPEED)
        want = min(want, H.turn_speed(me, aim.x, aim.y))
        throttle, boost = speed_controls(me, want, True, ang)
        c = Controls(throttle=throttle, steer=steer, boost=boost)
        if self.skill("powerslide") and abs(ang) > 1.9 and me.forward_speed > 700.0:
            c.handbrake, c.boost = True, False
        return c

    def swing(self, me, hit, p, left, ball):
        """Round onto the line of the shot: the turns and the straight of the way as it was planned (hit.route)."""
        at = hit.spot
        t, v, curve, line, _, th, last = H.route(me, at.x, at.y, math.atan2(hit.heading.y, hit.heading.x), hit.speed,
                                                 ball if left > 0.8 else None)
        hit.speed = v
        yaw = math.atan2(me.ori.forward.y, me.ori.forward.x)
        v0 = max(100.0, me.forward_speed)
        if curve:
            steer, want = clamp(curve * turn_radius(v0), -1.0, 1.0), v
            c = self.off_the_wall(me, math.copysign(1.0, curve))
            if c is not None:
                return c
        else:
            ang = wrap(th - yaw)
            aim = me.pos + Vec(math.cos(th), math.sin(th), 0.0) * max(600.0, line)
            c = self.turn_round(me, aim) or (self.flip_on(me, aim, line, left) if abs(ang) < 0.1 else None)
            if c is not None:
                return c
            steer = clamp(3.2 * ang, -1.0, 1.0)
            want = MAX_SPEED if last < 0.1 else min(MAX_SPEED, math.sqrt(v * v + 3000.0 * line))
        if left - t > 0.25:
            want = min(want, max(600.0, v0 * 0.9))           # time to spare: no need to hurry
        throttle, boost = speed_controls(me, want, not curve, 0.0)
        return Controls(throttle=throttle, steer=steer, boost=boost)

    def off_the_wall(self, me, ang):
        """Nose against the wall and the way is behind: reverse out of it, turning, the way a person does."""
        f = me.ori.forward
        x, y = me.pos.x + f.x * 160.0, me.pos.y + f.y * 160.0
        blocked = not H.inside(x, y) and me.speed < 450.0 and abs(ang) > 0.6
        if self.reversing is None and not blocked:
            return None
        if self.reversing is None or self.reversing <= 0.0:
            if not blocked:
                self.reversing = None
                return None
            self.reversing = 0.6
        self.reversing -= TICK
        return Controls(throttle=-1.0, steer=-math.copysign(1.0, ang))

    def last_metres(self, me, hit, p, ball, near, closing):
        """The point to steer at just before the touch: where on the nose the ball must be to leave the way it was
        planned, from the way the car is really coming in now."""
        at = self.live.ball_at(self.live.time + max(0.0, near - H.REACH) / max(300.0, closing)) if self.live else ball
        at = at.pos if at is not None else p.ball
        v = me.vel.flat()
        ang = math.atan2(v.y, v.x) if v.length() > 300.0 else math.atan2(me.ori.forward.y, me.ori.forward.x)
        e = hit.e
        if hit.out is not None:
            goal = math.atan2(hit.out.y, hit.out.x) + self.choice.aim
            speed = min(MAX_SPEED, v.length() + (H.FLIP_SPEED if p.flip and self.skill("flip_hit") else 0.0))
            vel = ball.vel if ball is not None else Vec()
            best = math.inf
            for k in range(-8, 9):
                out = H.after(vel, ang, speed, k * 10.0)
                if out is None:
                    continue
                off = abs(wrap(math.atan2(out.y, out.x) - goal)) + abs(k) * 0.002
                if off < best:
                    best, e = off, k * 10.0
        h = Vec(math.cos(ang), math.sin(ang), 0.0)
        return clamp_field(H.spot(at, h, e) + h * 60.0, 0.0)

    def do_block(self, me, p, now):
        """In the way of a shot that cannot be met properly: flat out to that spot, a jump or a flip into the ball
        when it comes past."""
        left = p.t - now
        ball = self.live.ball_at(now)
        near = me.pos.dist2d(ball.pos)
        closing = (ball.vel - me.vel).dot((me.pos - ball.pos).normal())
        if near < 420.0 and (near - 150.0) < max(300.0, closing) * 0.22:
            loc = me.local(ball.pos)
            self.seq = jump(hold=0.15) if ball.pos.z > 230.0 else dodge((loc.x, loc.y), jump_time=0.04)
            return self.seq.tick(me)
        dist = me.pos.dist2d(p.pos)
        want = MAX_SPEED if dist > 150.0 and dist / max(0.05, left) > 900.0 else dist / max(0.1, left)
        if dist < 120.0:
            c = drive(me, ball.pos, 0.0, boost_ok=False)
            c.throttle = clamp(-me.forward_speed / 200.0, -1.0, 1.0)
            return c
        return drive(me, p.pos, want, boost_ok=True, powerslide=self.skill("powerslide"))

    def chase(self, me, ball, d):
        """Does the ball roll against `d` (towards our goal) with the car not in its way? Then get "past" it first,
        clearly goalside, and from there go "back" at it. None: a strike as any other."""
        speed = ball.vel.flat().length()
        if -ball.vel.flat().dot(d) <= CHASE_SPEED or ball.pos.z >= JUMP_REACH_Z:
            self.chasing = None
            return None
        past = (me.pos - ball.pos).flat().dot(ball.vel.flat().normal())      # how far the car is ahead of the ball
        if past < (chase_room(speed) if self.chasing == "past" else CONTACT * 0.5 if self.chasing else CONTACT):
            self.chasing = "past"
        elif self.chasing:
            self.chasing = "back"
        return self.chasing

    def do_chase(self, me, p, now):
        """Past a ball that rolls towards our goal, on the car's own side of it and faster than it: aiming at the
        meeting point itself would keep the car beside the ball at the ball's own speed, all the way in."""
        ball = self.live.ball_at(now)
        vel = ball.vel.flat()
        speed = vel.length()
        way = vel.normal(Vec(0.0, -side(me.team), 0.0))
        slide = self.skill("powerslide")
        if self.chasing == "back":
            # in the ball's way: brake to turn on the spot, then straight at it
            dist = me.pos.dist2d(ball.pos)
            to = ball.pos + vel * clamp(dist / (speed + 1000.0), 0.0, 0.8) - p.dir * (CONTACT * 0.5)
            turning = abs(me.angle_to(to)) > 0.5
            return drive(me, clamp_field(to, 0.0), 600.0 if turning else MAX_SPEED, boost_ok=not turning,
                         powerslide=slide)
        perp = Vec(-way.y, way.x, 0.0)
        off = (me.pos - ball.pos).flat().dot(perp)
        wide = math.copysign(clamp(abs(off), CHASE_WIDE, CHASE_WIDE + 150.0), off)
        to = ball.pos + vel * 0.4 + perp * wide + way * (chase_room(speed) + 200.0)
        return drive(me, clamp_field(to, 100.0), max(1400.0, speed + 900.0), boost_ok=True, powerslide=slide)

    def do_aerial(self, me, p, now):
        time_left = p.t - now
        target = p.ball - p.dir * AIR_CONTACT
        if time_left < -0.2:
            self.plan_ = None
            self.jump_t = None
            return self.in_air(me, now)
        if me.on_ground and self.jump_t is not None and self.jump_t > 0.3:
            self.jump_t = None                  # down again
        if me.on_ground and self.jump_t is None:
            if p.go and (abs(me.angle_to(target)) < 0.6 or me.pos.dist2d(target) < 500.0):
                self.jump_t = 0.0
                self.jumps = jumps_for(me, target)
                self.air.reset()
            else:
                # the speed that needs no push along the ground's plane any more once it flies
                want = me.pos.dist2d(target) / max(0.2, time_left)
                return drive(me, target, clamp(want, 0.0, MAX_SPEED), boost_ok=me.boost > 30.0,
                             powerslide=self.skill("powerslide"))
        if self.jump_t is not None:
            self.jump_t += 1.0 / 120.0
        if self.skill("flick") and self.jumps == 1 and self.jump_t is not None and 0.3 < self.jump_t < 1.35 and \
                not me.flipped and time_left < 0.14 and not p.soft and me.pos.dist(p.ball) < 330.0:
            to = me.local(p.ball)
            if to.x > abs(to.y) * 0.5:
                self.seq = air_dodge((to.x, to.y))           # the flip still to spare goes into the ball
                return self.seq.tick(me)
        c = aerial(me, target, time_left, self.air, roll_ok=self.skill("air_roll"), soft=p.soft, face=p.ball)
        if self.jump_t is not None and self.jump_t < 0.2:
            c.jump = True                       # hold the first jump for its full height
        elif self.jump_t is not None and 0.24 < self.jump_t < 0.27 and self.jumps == 2:
            c.jump = True                       # the second jump, sticks centred (not a dodge)
            c.pitch = c.yaw = c.roll = 0.0
        if not me.on_ground and self.jump_t is None:
            self.jump_t = 0.3
        return c

    def do_dribble(self, me, seen, now):
        seen = self.live or seen
        ball = seen.ball_at(now).pos if seen is not None else None
        if ball is None:
            return self.fallback(me, seen, now)
        goal = their_goal(me.team)
        loc = me.local(ball)
        on_roof = 80.0 < loc.z < 260.0 and abs(loc.x) < 170.0 and abs(loc.y) < 130.0
        if on_roof:
            near_opp = min((me.pos.dist2d(o.pos) for o in seen.cars if o.team != me.team and not o.demolished),
                           default=9999.0)
            if self.skill("flick") and (near_opp < 1000.0 or ahead(me.team, me.pos.y) > 3000.0):
                g = me.local(goal)
                n = math.hypot(g.x, g.y) or 1.0
                self.seq = flick((g.x / n, g.y / n))
                return self.seq.tick(me)
            c = drive(me, goal, 1100.0, boost_ok=False)
            # keep the ball a little ahead of the roof's middle: speed up when it runs ahead, ease off when behind
            c.throttle = clamp((loc.x - 15.0) / 60.0 + 0.3, -1.0, 1.0)
            c.steer = clamp(c.steer * 0.6 + loc.y / 90.0, -1.0, 1.0)
            return c
        # on the ground in front: a soft push towards their goal from behind the ball
        d = (goal - ball).flat().normal()
        behind = ball - d * 140.0
        speed = clamp(seen.ball_at(now).vel.flat().length() + 300.0, 500.0, 1400.0)
        return drive(me, Vec(behind.x, behind.y, 0.0), speed, boost_ok=False)

    def do_demo(self, me, seen, p, now):
        seen = self.live or seen
        o = seen.car(p.target) if (seen is not None and p.target is not None) else None
        if o is None:
            return self.fallback(me, seen, now)
        lag = max(0.0, now - seen.time)
        pos = o.pos + o.vel * lag
        hit = pos.dist(me.pos) / max(1200.0, me.speed)
        aim = pos + o.vel * hit
        return drive(me, aim, MAX_SPEED, boost_ok=True, brake=False)


class JumpHit:
    """Up to a ball that bounces too high for the nose, and a flip into it when it is there."""

    def __init__(self, exe, plan, flip):
        self.exe, self.plan, self.flip = exe, plan, flip
        self.t = 0.0
        self.pressed = None
        self.done = False

    def tick(self, me):
        t, self.t = self.t, self.t + TICK
        c = Controls(throttle=1.0)
        if self.pressed is not None:
            c.pitch, c.yaw = self.dir
            c.jump = t - self.pressed < 0.05
            self.done = t - self.pressed > 0.6 or (me.on_ground and t - self.pressed > 0.2)
            return c
        if t < 0.2:
            c.jump = me.pos.z < self.plan.ball.z - 70.0
            self.up = c.jump
            return c
        world = self.exe.live
        ball = world.ball_at(world.time + 0.0) if world is not None else None
        if t > 0.24 and self.flip and ball is not None:
            off = ball.pos - me.pos
            closing = (me.vel - ball.vel).dot(off.normal())
            if off.length() < 175.0 + max(0.0, closing) * 0.07:
                loc = me.local(ball.pos)
                n = math.hypot(loc.x, loc.y) or 1.0
                self.dir = (-loc.x / n, loc.y / n)
                self.pressed = t
                c.pitch, c.yaw = self.dir
                c.jump = True
                return c
        self.done = t > 1.0 or (me.on_ground and t > 0.3)
        return c


def jump_time(z):
    """Seconds from the jump until the car's nose is level with a ball at height `z`."""
    rise = max(0.0, z - 110.0)
    if rise <= 74.0:
        return 0.05 + rise / 370.0
    return 0.2 + (rise - 74.0) / 380.0 if rise < 160.0 else 0.45 + (rise - 160.0) / 200.0


# ---------------------------------------------------------------- where to stand


LAST_METRES = 600.0               # this close to the ball the steering is for the touch itself
AIR_CONTACT = BALL_RADIUS + 25.0  # an aerial aims the car's centre this far behind the ball's
FLIP_LASTS = 1.35                 # seconds from the jump of a front flip until the car drives again


def keep_clear(me, aim, ball):
    """The same way without running into the ball: past it on the side the car is on already."""
    way = (aim - me.pos).flat()
    n = way.length()
    if n < 1.0 or ball.pos.z > 330.0:
        return aim
    u = way * (1.0 / n)
    speed = max(500.0, me.vel.flat().length())
    rel, vel = (ball.pos - me.pos).flat(), ball.vel.flat() - u * speed
    t = clamp(-rel.dot(vel) / max(1.0, vel.dot(vel)), 0.0, min(1.0, n / speed))       # when they are closest
    at = rel + vel * t
    if at.length() > CLEAR_OF or rel.dot(u) < -50.0:
        return aim
    side_ = Vec(-u.y, u.x, 0.0)
    past = 1.0 if at.dot(side_) < 0.0 else -1.0
    return clamp_field(me.pos.flat() + rel + ball.vel.flat() * t + side_ * (past * (CLEAR_OF + 60.0)), 60.0)


CLEAR_OF = 230.0          # a car that only passes the ball keeps its centre this far from it
FREE = 0.7                    # seconds ahead of every opponent: the ball is free
CHASE_WIDE = 520.0        # it passes the ball this far to the side: the turn back then ends on the ball's line
CHASE_SPEED = 250.0       # a ball rolling the wrong way at least this fast is chased, a slower one is gone round


def chase_room(speed):
    """How far past the ball the car turns back: room to turn before a ball rolling at `speed` is there."""
    return clamp(100.0 + speed * 0.6, 400.0, 1300.0)


def block(me, world, shot, team):
    """The point of a shot's way into our goal the car reaches with the most time to spare."""
    best, at = -math.inf, shot
    for i in range(0, len(world.path), 3):
        p = world.path[i]
        if p.t > shot.t:
            break
        if p.pos.z > JUMP_REACH_Z + 60.0 or p.t <= world.time:
            continue
        spare = p.t - world.time - eta(me, p.pos)
        if spare > best:
            best, at = spare, p
    goal = own_goal(team)
    spot = at.pos.flat() + (goal - at.pos).flat().normal() * 60.0
    return Plan("block", t=at.t, pos=Vec(spot.x, clamp(spot.y, -FIELD_Y - 60.0, FIELD_Y + 60.0), 0.0), ball=at.pos)


def too_late(me, shot, now):
    """No time left to get past the ball and turn: straight to the goal line, in the way of the shot."""
    return eta(me, shot.pos) + 0.6 > shot.t - now


ROTATE_DEPTH = 3800.0     # rotating back ends this far behind the ball (towards our goal), not always at our post


def back_post(s):
    """Rotating back: towards the far post as the ball sits, along the side away from the ball; with the ball deep in
    their half, only back to a point ROTATE_DEPTH behind it (in our half or midfield), not to our own goal line."""
    team = s.team
    depth = max(-(FIELD_Y - 350.0), ahead(team, s.ball.pos.y) - ROTATE_DEPTH)
    goal_y = side(team) * depth
    deep = clamp((depth + FIELD_Y - 350.0) / 3000.0, 0.0, 1.0)     # 0 at our goal line, 1 well up the pitch
    x = -math.copysign(GOAL_HALF_WIDTH - 50.0 + 900.0 * deep, s.ball.pos.x if abs(s.ball.pos.x) > 50.0 else 1.0)
    # still far up: aim first at a point on the way, wide of the ball
    if ahead(team, s.me.pos.y) > ahead(team, s.ball.pos.y) - 500.0 and abs(s.me.pos.x - s.ball.pos.x) < 1200.0:
        wide = -math.copysign(2600.0, s.ball.pos.x if abs(s.ball.pos.x) > 50.0 else -s.me.pos.x or 1.0)
        return Vec(wide, (s.me.pos.y + goal_y) * 0.5, 0.0)
    return Vec(x, goal_y, 0.0)


def shadow_spot(s):
    """Between the ball and our goal, a distance in front of the ball that grows with its speed."""
    goal = own_goal(s.team) * 0.95
    ball = s.ball.pos.flat()
    # closer in their half (pressure), further in ours (time to react)
    base = 800.0 if ahead(s.team, s.ball.pos.y) > 0.0 else 1100.0
    gap = clamp(base + s.ball.vel.flat().length() * 0.5, base, 2600.0)
    d = (goal - ball).normal()
    spot = ball + d * min(gap, (goal - ball).length() * 0.8)
    return clamp_field(spot, 300.0)


def shadow_speed(s):
    toward = -ahead(s.team, s.ball.vel.y)
    return clamp(toward + 500.0, 600.0, MAX_SPEED)


def support_spot(s):
    """Behind the play and on the other side of the ball's lane: ready for a pass or a second touch."""
    team = s.team
    x = clamp(-s.ball.pos.x * 0.6, -2200.0, 2200.0)
    y = s.ball.pos.y - side(team) * 2200.0
    y = clamp(y, -FIELD_Y + 1200.0, FIELD_Y - 1800.0)
    return Vec(x, y, 0.0)


def pass_direction(ball_pos, s):
    """Towards the best open team-mate further up (a centre); None when there is none."""
    best, best_v = None, -1.0
    for m in s.mates:
        if ahead(s.team, m.pos.y) < ahead(s.team, ball_pos.y) - 300.0:
            continue
        open_ = min((m.pos.dist2d(o.pos) for o in s.opps), default=5000.0)
        v = open_ + (800.0 if m.human else 0.0)
        if v > best_v:
            best, best_v = m, v
    if best is None:
        return None
    # in front of the receiver, towards the goal: where the ball meets him
    spot = best.pos + Vec(0.0, side(s.team) * 450.0, 0.0)
    spot = Vec(clamp(spot.x, -FIELD_X + 600.0, FIELD_X - 600.0), spot.y, 0.0)
    return (spot - ball_pos).flat().normal()
