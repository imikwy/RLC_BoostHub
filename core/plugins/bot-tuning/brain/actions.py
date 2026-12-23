"""BoostHub Brain: the macro-actions, what each is worth now (S_base) and whether it is still possible (pure Python).

    U(a) = S_base(a, state) * W_trait(a) + C(a) * W_lock - P_team(a)        (decide.py puts it together)

S_base in [0, 100] comes from the field's geometry, seen from one car: who reaches the ball first (our ETA against
the team-mates' and the opponents'), where the ball is going (into our goal?), the angle to their net, our boost,
whether we are the last one back. W_trait in [0, 2] comes from the profile's traits (TRAIT_OF below).

Committed actions (a touch, a pickup, a demo) start with continuity C = 1 and lose it as they become physically
impossible (`feasible` below). Positional actions (ROTATE_BACK, SHADOW_DEFEND, POSITION_PASS) never hold C: the
bot leaves them at once when the play changes.
"""

import math

from vec import (BOOST_PER_SECOND, FIELD_X, FIELD_Y, GOAL_HALF_WIDTH, GOAL_HEIGHT, Vec, ahead, clamp, clamp01, own_goal, ramp,
                 side, their_goal)
from motion import first_aerial
from world import JUMP_REACH_Z, Intercept, eta, goal_bound, intercept

CHALLENGE = "CHALLENGE"
SHOOT = "SHOOT"
CLEAR = "CLEAR"
SAVE = "SAVE"
PASS = "PASS"
DRIBBLE = "DRIBBLE"
AERIAL = "AERIAL"
AIR_DRIBBLE = "AIR_DRIBBLE"
DEMO_CHASE = "DEMO_CHASE"
GET_BOOST = "GET_BOOST"
ROTATE_BACK = "ROTATE_BACK"
SHADOW_DEFEND = "SHADOW_DEFEND"
POSITION_PASS = "POSITION_PASS"
KICKOFF = "KICKOFF"            # not sampled: the kickoff role is fixed (kickoff.py)

ACTIONS = (CHALLENGE, SHOOT, CLEAR, SAVE, PASS, DRIBBLE, AERIAL, AIR_DRIBBLE, DEMO_CHASE, GET_BOOST, ROTATE_BACK,
           SHADOW_DEFEND, POSITION_PASS)
AIR_HIT = 1900.0              # about how fast a ball leaves an aerial's hit
GROUND_HIT = 2100.0           # and a strike on the ground
TAKEOFF = 0.15                # an aerial starts with this share of the boost's push to spare
POSITIONAL = frozenset((ROTATE_BACK, SHADOW_DEFEND, POSITION_PASS))
# actions that go for the ball: two team-mates must not both hold one (the team blackboard)
BALL = frozenset((CHALLENGE, SHOOT, CLEAR, SAVE, PASS, DRIBBLE, AERIAL, AIR_DRIBBLE))

# which trait scales which action: (trait, share). W = 1 + share * (trait - 1), inside [0, 2]
TRAIT_OF = {
    CHALLENGE: ("aggression", 1.0),
    DEMO_CHASE: ("aggression", 1.0),
    SHOOT: ("aggression", 0.35),
    AERIAL: ("air_mechanics", 1.0),
    AIR_DRIBBLE: ("air_mechanics", 1.0),
    DRIBBLE: ("ground_mechanics", 1.0),
    GET_BOOST: ("boost_greed", 1.0),
    ROTATE_BACK: ("defensive_discipline", 1.0),
    SHADOW_DEFEND: ("defensive_discipline", 1.0),
    CLEAR: ("defensive_discipline", 0.3),
    SAVE: ("defensive_discipline", 0.2),
    PASS: ("teamplay", 1.0),
    POSITION_PASS: ("teamplay", 1.0),
}


def w_trait(action, traits):
    trait, share = TRAIT_OF.get(action, (None, 0.0))
    if trait is None:
        return 1.0
    return clamp(1.0 + share * (float(traits.get(trait, 1.0)) - 1.0), 0.0, 2.0)


class Situation:
    """What the brain works out once per evaluation, for one car. `world` is what the car sees (delayed)."""

    def __init__(self, world, me, profile, human_margin=0.25):
        self.world, self.me, self.profile = world, me, profile
        self.team = me.team
        self.now = world.time
        self.aerial_height = float(profile.skill("aerial_height", 1000))
        self.mates = world.mates(me)
        self.opps = world.opponents(me)
        self.human_margin = human_margin
        self.eager = float(profile.skill("eager", 0.0))      # 1: goes for every ball (Bronze), 0: waits for its turn
        ball = world.ball
        self.ball = ball
        # where I meet the ball on the ground (or with a plain jump): a bouncing ball is played where it comes down,
        # not ignored while it is up; and where I could meet it in the air (AERIAL)
        self.mine = intercept(me, world, JUMP_REACH_Z)
        self.air = self.aerial_intercept()
        self.my_dt = self.mine.dt if self.mine.slack >= 0.0 else self.mine.dt + 0.3
        self.mate_dt = {c.index: intercept(c, world, JUMP_REACH_Z).dt for c in self.mates}
        self.opp_int = {c.index: intercept(c, world, JUMP_REACH_Z) for c in self.opps}
        self.first_mate = min(self.mate_dt.values(), default=math.inf)
        self.first_opp = min((self.opp_int[c.index].dt + asleep(c) for c in self.opps), default=math.inf)
        self.first_opp_car = min(self.opps, key=lambda c: self.opp_int[c.index].dt + asleep(c), default=None)
        # an aerial is in play: when could the opponents get there in the air
        self.first_opp_air = self.first_opp
        if self.air.pos.z > JUMP_REACH_Z:
            self.first_opp_air = min([self.first_opp] + [intercept(c, world).dt + asleep(c) for c in self.opps])
        # the first man: the one of the team who gets to the ball first (about: a tie counts for both)
        self.first_man = self.my_dt <= self.first_mate + 0.15
        self.shot = goal_bound(world.path, self.team)
        self.their_shot = goal_bound(world.path, 1 - self.team)
        self.ball_up = ahead(self.team, ball.pos.y)
        self.int_up = ahead(self.team, self.mine.pos.y)
        self.me_up = ahead(self.team, me.pos.y)
        team = [me] + self.mates
        self.last_man = all(ahead(self.team, c.pos.y) >= self.me_up - 1.0 for c in team)
        # how far I am past the ball (towards their goal): level with it still counts as goalside
        self.past_ball = self.me_up - self.ball_up
        self.goalside = self.past_ball < 150.0
        # alignment of a shot from where I come: car -> ball -> their goal (1 = straight on)
        to_ball = (self.mine.pos - me.pos).flat().normal()
        self.shot_dir = shot_direction(self.mine.pos, self.team)
        self.align = to_ball.dot(self.shot_dir)
        away = (self.mine.pos - own_goal(self.team)).flat().normal()
        self.clear_align = to_ball.dot(away)
        # who has the ball: > 0 we are first, < 0 they are
        ours = min(self.my_dt, self.first_mate)
        self.possession = clamp((self.first_opp - ours) / 0.6, -1.0, 1.0)
        self.danger = clamp01(max(ramp(self.ball_up, -1500.0, -4500.0) * 0.7 + (0.3 if self.ball_toward_goal() else 0.0),
                                  1.0 if self.shot is not None else 0.0))
        self.human = next((c for c in self.mates if c.human), None)
        self.pad, self.pad_time = best_pad(me, world, self.team)

    def aerial_intercept(self):
        """Where I meet the ball in the air: going up now (or in the air already) by what boost really gives, else
        the quick estimate of driving under it first."""
        me, world = self.me, self.world
        if self.aerial_height <= JUMP_REACH_Z:
            return self.mine
        m = first_aerial(me, world, lambda p: aerial_line(p, self.team), self.aerial_height,
                         low=JUMP_REACH_Z if me.on_ground else 200.0,
                         margin=TAKEOFF if me.on_ground else -0.3) if me.boost > 5.0 or not me.on_ground else None
        if m is not None:
            return Intercept(m.t, m.pos, None, m.t - self.now, m.slack)
        it = intercept(me, world, self.aerial_height)
        if not me.on_ground and it.pos.z > JUMP_REACH_Z:
            return Intercept(it.t, it.pos, it.vel, it.dt, min(it.slack, -0.5))     # driving there is no help now
        return it

    def ball_toward_goal(self):
        vy = ahead(self.team, self.ball.vel.y)
        return vy < -400.0

    def first(self):
        """1 when I am clearly first to the ball, 0 when an opponent clearly is."""
        return ramp(self.my_dt - self.first_opp, 0.5, -0.35)

    def win(self):
        """How surely I win the ball: 1 when I am there well before any opponent (a free ball), 0 when they are."""
        return ramp(self.my_dt - self.first_opp, 0.45, -0.6)


def asleep(car):
    """What an opponent who stands still needs longer (seconds): after a second nobody expects a flying start."""
    return clamp(1.5 * (car.still - 0.6), 0.0, 3.0)


def shot_direction(ball_pos, team):
    """Where a shot from ball_pos should go: towards their goal, at the near side of the far post."""
    goal = their_goal(team)
    x = clamp(ball_pos.x * 0.15, -GOAL_HALF_WIDTH + 250.0, GOAL_HALF_WIDTH - 250.0)
    return (Vec(x, goal.y, 0.0) - ball_pos).flat().normal()


def aerial_direction(ball_pos, team):
    """An aerial goes at their goal, deep in our own half away from ours."""
    return shot_direction(ball_pos, team) if ahead(team, ball_pos.y) > -1500.0 else clear_direction(ball_pos, team)


def push(want, vel, speed):
    """Where to hit a moving ball so that it leaves along `want`: the hit adds to the way it already has."""
    return (want * speed - vel).normal(want)


def aerial_line(point, team):
    """The direction of an aerial's hit for a point of the ball's path."""
    want = aerial_direction(point.pos, team)
    goal = GOAL_HEIGHT * 0.5 - point.pos.z if ahead(team, point.pos.y) > -1500.0 else 300.0
    dist = max(800.0, (their_goal(team) - point.pos).flat().length())
    return push(Vec(want.x, want.y, clamp(goal / dist, -0.5, 0.3)).normal(want), point.vel, AIR_HIT)


def clear_direction(ball_pos, team):
    """Away from our goal: up the pitch and out to the wing the ball is on."""
    x = math.copysign(FIELD_X * 0.8, ball_pos.x if abs(ball_pos.x) > 1.0 else 1.0)
    return (Vec(x, side(team) * FIELD_Y * 0.6, 0.0) - ball_pos).flat().normal()


def best_pad(me, world, team):
    """The big pad (or a small one nearby) worth driving to: (pad, eta) or (None, inf)."""
    best, best_t = None, math.inf
    for p in world.pads:
        if not p.active and p.timer > 1.5:
            continue
        t = eta(me, p.pos, boost_ok=False)
        if not p.big:
            if t > 0.6:
                continue
            t += 0.25          # a small pad is worth less
        # going forward for boost costs a last man more: count the way back
        t += max(0.0, ahead(team, p.pos.y) - ahead(team, me.pos.y)) / 4000.0
        if not p.active:
            t = max(t, p.timer)
        if t < best_t:
            best, best_t = p, t
    return best, best_t


# ---------------------------------------------------------------- S_base


def s_base(action, s):
    """The tactical value of an action now, 0..100."""
    f = SCORERS.get(action)
    return clamp(f(s), 0.0, 100.0) if f else 0.0


def _ground_reach(s):
    z = s.mine.pos.z
    return 1.0 if z <= JUMP_REACH_Z else 0.0


def _challenge(s):
    """A contested ball: an opponent gets there about when I do. Go and meet it (a person of Platinum and up does not
    wait for it to come to them)."""
    if s.first_opp == math.inf or s.mine.pos.z > JUMP_REACH_Z:
        return 0.0
    opp_close = ramp(s.first_opp, 2.5, 0.4)
    # contested: about level (from 0.8 s before them to 1 s after); clearly first is a shot, not a 50/50
    behind = s.my_dt - s.first_opp - 0.1
    even = 1.0 - ramp(abs(behind), 0.3, 0.9 + (1.2 * s.eager if behind > 0.0 else 0.0))
    if s.last_man and s.mates:
        role = 0.5 if not s.goalside else 0.75      # the last man challenges only when he must
    else:
        role = 1.15 if s.first_man else 0.8         # the first man meets it, his mate covers
    return 90.0 * opp_close * even * role


def _shoot(s):
    """Take the ball forward: a shot when it lines up, a push up the pitch when it does not. Worth the most where it
    matters most, but a free ball in midfield is worth taking too (nobody near it: the first man goes)."""
    if not _ground_reach(s):
        return 0.0
    attack = ramp(s.int_up, -4000.0, 1500.0)
    align = ramp(s.align, -0.5, 0.75)
    near = ramp(s.my_dt, 4.0, 0.6)
    return 100.0 * s.win() ** 0.7 * (0.55 + 0.45 * align) * (0.55 + 0.45 * attack) * (0.65 + 0.35 * near)


def _clear(s):
    if not _ground_reach(s) or s.shot is not None:      # a shot on target is a SAVE
        return 0.0
    zone = ramp(s.int_up, 500.0, -4000.0)
    align = ramp(s.clear_align, -0.4, 0.7)
    contest = max(s.first(), 0.5 * ramp(s.my_dt - s.first_opp, 0.6, 0.0))
    return 100.0 * zone * contest * (0.45 + 0.55 * align)


def _save(s):
    if s.shot is None:
        return 0.0
    # can I get between: my time to the ball's path before it crosses the line
    t_left = s.shot.t - s.now
    t_me = eta(s.me, s.shot.pos)
    reach = ramp(t_me - t_left, 1.2, -0.2)
    return 70.0 + 30.0 * reach


def _pass(s):
    """A centre to a team-mate who is open in front of their goal and further up than the ball (never backwards)."""
    if not _ground_reach(s) or not s.mates:
        return 0.0
    wide = ramp(abs(s.mine.pos.x), 900.0, 2200.0)
    deep = ramp(s.int_up, 1000.0, 3200.0)
    best = 0.0
    for m in s.mates:
        m_up = ahead(s.team, m.pos.y)
        if m_up < s.int_up - 300.0 or abs(m.pos.x) > 1800.0 or m_up < 1500.0:
            continue
        open_ = min((math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y) for o in s.opps), default=5000.0)
        score = ramp(open_, 500.0, 1300.0) * (1.25 if m.human else 1.0)
        best = max(best, score)
    return 85.0 * min(1.0, best) * wide * deep * s.first()


def _dribble(s):
    if not s.profile.skill("dribble", False):
        return 0.0
    me, ball = s.me, s.ball
    rel = ball.pos - me.pos
    near = ramp(rel.flat().length(), 700.0, 150.0)
    low = ramp(ball.pos.z, 260.0, 120.0)
    calm = ramp((ball.vel - me.vel).length(), 900.0, 250.0)
    free = ramp(s.first_opp - s.my_dt, 0.4, 1.4)
    on_roof = 1.0 if (rel.flat().length() < 140.0 and 120.0 < rel.z < 220.0) else 0.0
    base = 70.0 * near * low * calm * free * ramp(s.align, -0.2, 0.6)
    return max(base, 90.0 * on_roof * ramp(s.first_opp - s.my_dt, 0.0, 0.8))


def _aerial(s):
    it = s.air
    z = it.pos.z
    if z <= JUMP_REACH_Z or z > s.aerial_height or it.slack < 0.0:
        return 0.0
    need = aerial_boost_need(s.me, it)
    fuel = ramp(s.me.boost - need, -5.0, 15.0)
    toward = 1.0 if ahead(s.team, it.pos.y) > -2000.0 else 0.8
    defend = 1.2 if (s.shot is not None or s.danger > 0.6) else 1.0
    first = ramp(it.dt - s.first_opp_air, 0.5, -0.35)
    sooner = ramp(it.dt - s.my_dt, 0.0, -0.6)       # worth more the longer the ground ball would take
    return 90.0 * first * fuel * toward * defend * (0.6 + 0.4 * sooner)


def _air_dribble(s):
    if not s.profile.skill("air_dribble", False):
        return 0.0
    me, ball = s.me, s.ball
    rel = ball.pos - me.pos
    above = ramp(rel.z, 80.0, 250.0) * ramp(rel.flat().length(), 400.0, 150.0)
    calm = ramp((ball.vel - me.vel).length(), 700.0, 200.0)
    up = ramp(s.ball_up, -500.0, 1500.0)
    return 80.0 * above * calm * up * ramp(me.boost, 30.0, 60.0) * ramp(s.first_opp - s.my_dt, 0.3, 1.0)


def _demo(s):
    if s.last_man or s.danger > 0.4 or s.me.boost < 25.0:
        return 0.0
    best = 0.0
    for o in s.opps:
        if o.demolished or not o.on_ground:
            continue
        d = s.me.pos.dist2d(o.pos)
        reach = ramp(d, 2800.0, 900.0)
        facing = ramp(math.cos(s.me.angle_to(o.pos)), 0.3, 0.9)
        on_ball = 1.3 if s.first_opp_car is o else 1.0
        best = max(best, reach * facing * on_ball)
    return 45.0 * min(1.0, best) * ramp(s.me.boost, 25.0, 70.0)


def _boost(s):
    if s.pad is None:
        return 0.0
    need = ramp(s.me.boost, 60.0, 8.0)
    near = ramp(s.pad_time, 4.0, 0.8)
    calm = 1.0 - 0.8 * s.danger
    not_mine = ramp(s.my_dt - min(s.first_mate, s.first_opp), -0.2, 0.6)
    return 85.0 * need * near * calm * (0.4 + 0.6 * not_mine)


def _rotate(s):
    v = 22.0
    v += 38.0 * (1.0 - 0.6 * s.eager) * ramp(s.past_ball, 0.0, 900.0)      # past the ball: out of the play
    if s.first_mate + 0.25 < s.my_dt:
        v += 20.0                                   # a team-mate plays it: back to cover
    if s.danger > 0.5 and s.my_dt > 1.2:
        v += 15.0
    if s.goalside and s.me_up < -3800.0:
        v -= 20.0                                   # already back
    if s.first_man and s.goalside and s.win() > 0.5:
        v -= 12.0                                   # my ball: no reason to leave it
    return v


def _shadow(s):
    """An opponent has the ball and I cannot meet it in time: the first man faces him a little in front of the ball
    (pressure in their half, shadowing in ours), the last man falls back in front of him."""
    if s.first_opp == math.inf:
        return 0.0
    theirs = ramp(s.my_dt - s.first_opp, 0.3, 0.9)
    near_them = ramp(s.first_opp, 1.8, 0.3)
    goalside = 1.0 if s.goalside else 0.55
    role = 1.0 if (s.last_man or not s.mates) else 0.6 if s.first_man else 0.45
    return 80.0 * theirs * near_them * goalside * role


def _support(s):
    if not s.mates:
        return 0.0
    ours = ramp(s.my_dt - s.first_mate, 0.2, 0.8) * ramp(s.possession, -0.2, 0.4)
    up = ramp(s.ball_up, -1500.0, 1500.0)
    cover = 0.45 if s.last_man else 1.0
    return 70.0 * ours * up * cover


SCORERS = {
    CHALLENGE: _challenge, SHOOT: _shoot, CLEAR: _clear, SAVE: _save, PASS: _pass, DRIBBLE: _dribble,
    AERIAL: _aerial, AIR_DRIBBLE: _air_dribble, DEMO_CHASE: _demo, GET_BOOST: _boost, ROTATE_BACK: _rotate,
    SHADOW_DEFEND: _shadow, POSITION_PASS: _support,
}


# How much each action counts next to the others, alone (1v1) and with team-mates; 1 where nothing is named. Tried with
# scripts/brain-drills/tune.py (40 matches each, 1v1): challenging, shooting or saving more, rotating or getting boost
# less. None was clearly better, so nothing is named yet.
WEIGHT_SOLO = {}
WEIGHT_TEAM = {}


def weight(action, s):
    return (WEIGHT_TEAM if s.mates else WEIGHT_SOLO).get(action, 1.0)


# ---------------------------------------------------------------- feasibility (for the continuity C)


def aerial_boost_need(me, it):
    """Boost (0..100) an aerial to the intercept needs: the delta-v to lift there in time, at the air boost's rate."""
    t = max(0.25, it.dt)
    rise = max(0.0, it.pos.z - me.pos.z)
    # average upward acceleration needed against gravity, then how long boost must push for it
    a_up = 2.0 * rise / (t * t) + 650.0
    share = clamp(a_up / 1058.0, 0.0, 1.5)
    return BOOST_PER_SECOND * t * share + 4.0


def feasible(action, s, memo):
    """How possible the committed action still is, 0..1 (1 = as planned). `memo`: what the action remembered when it
    started (the pad, the demo's target ...)."""
    if action == AERIAL and not s.me.on_ground:
        # on its way up: only whether it still gets there (a late change of mind helps nobody)
        return ramp(s.air.slack, -0.6, -0.3)
    if action == AERIAL or action == AIR_DRIBBLE:
        if s.air.pos.z <= JUMP_REACH_Z * 0.7 and s.me.on_ground:
            return 0.0                              # the ball came down: a ground touch, choose again
        fuel = ramp(s.me.boost - aerial_boost_need(s.me, s.air), -8.0, 4.0)
        lead = ramp(s.air.dt - s.first_opp_air, 0.35, -0.05)  # an opponent reaches the intercept first
        late = ramp(s.air.slack, -0.35, 0.0)
        return min(fuel, lead, late)
    if action in (SHOOT, DRIBBLE, PASS):
        lead = ramp(s.my_dt - s.first_opp, 0.45, -0.05)
        late = ramp(s.mine.slack, -0.5, 0.0)
        high = 1.0 if s.mine.pos.z <= JUMP_REACH_Z + 80.0 else 0.0
        return min(lead, late, high)
    if action == CHALLENGE:
        late = ramp(s.my_dt - s.first_opp, 1.0 + 1.2 * s.eager, 0.4 + 1.2 * s.eager)     # beaten by far: no point
        high = 1.0 if s.mine.pos.z <= JUMP_REACH_Z + 80.0 else 0.0
        return min(late, high)
    if action == CLEAR:
        late = ramp(s.mine.slack, -0.6, 0.0)
        return min(late, 1.0 if s.mine.pos.z <= JUMP_REACH_Z + 80.0 else 0.0)
    if action == SAVE:
        if s.shot is None and s.danger < 0.5:
            return 0.0                              # no longer on target
        return 1.0
    if action == GET_BOOST:
        pad = memo.get("pad")
        if pad is None:
            return 0.0
        live = next((p for p in s.world.pads if p.index == pad.index), None)
        if live is None or (not live.active and live.timer > 1.0):
            return 0.0
        if s.me.boost >= 95.0:
            return 0.0
        return 1.0 - 0.9 * ramp(s.danger, 0.4, 0.9)
    if action == DEMO_CHASE:
        target = memo.get("target")
        o = s.world.car(target) if target is not None else None
        if o is None or o.demolished or s.me.boost < 5.0:
            return 0.0
        d = s.me.pos.dist2d(o.pos)
        return min(ramp(d, 3500.0, 2500.0), 1.0 - ramp(s.danger, 0.3, 0.7))
    return 0.0


def demo_target(s):
    best, best_v = None, 0.0
    for o in s.opps:
        if o.demolished or not o.on_ground:
            continue
        v = ramp(s.me.pos.dist2d(o.pos), 2800.0, 900.0) * (1.3 if s.first_opp_car is o else 1.0)
        if v > best_v:
            best, best_v = o.index, v
    return best
