"""BoostHub Brain: one car, from RLBot's packets to controls (pure Python: packets are read by attribute names, so
the tests drive it with plain objects; bot.py is the RLBot side).

Every tick (120 a second):
    the packet (and the newest ball prediction) goes into the reaction FIFO;
    at each decision step (profile.decide_hz, 15-30 a second) the brain looks at the FIFO's packet of
    `reaction_delay_ms` ago, with its own car as it is now (a person feels their own car at once), decides
    (decide.Brain) and plans (plays.Executor.plan); the claim goes to the team-mates;
    the plan (where to meet the ball) is made on the packet of now: the choice is late, the eyes are not;
    the executor turns the plan into controls on the car's current state.

Nothing here ever stops the car: an error is logged once and the car drives on with the last good controls.
"""

import traceback

import comms
from blackboard import Blackboard
from control import Controls
from decide import Brain
from perceive import ReactionBuffer
from plays import Executor
from world import car_of, from_packet

LIVE = ("active", "kickoff", "countdown")
STILL = 150.0              # slower than this (uu/s): the car stands


class Pilot:
    def __init__(self, index, team, profile, field_pads=None, log=print):
        self.index, self.team, self.profile = index, team, profile
        self.board = Blackboard(profile.yield_margin)
        seed = profile.seed * 31 + index
        self.brain = Brain(index, profile, self.board, seed=seed, human_margin=profile.yield_margin)
        self.exe = Executor(index, profile, seed=profile.seed)
        self.fifo = ReactionBuffer(profile.reaction_delay_ms / 1000.0)
        self.pads = field_pads or []
        self.sender = comms.Sender()
        self.every = max(1, int(round(120.0 / profile.decide_hz)))
        self.tick_n = 0
        self.seen = None
        self.kickoff = True
        self.log = log
        self.failed = set()
        self.stood = {}                # car index -> since when it stands still
        self.last = Controls()

    def fail(self, where, exc):
        if where not in self.failed:
            self.failed.add(where)
            self.log(f"BoostHub Brain {self.profile.name}: {where}: {exc!r}\n{traceback.format_exc()}")

    def kickoff_now(self, packet):
        """The kickoff lasts from the countdown until the ball leaves the centre (the first touch)."""
        phase = str(packet.match_info.match_phase).split(".")[-1].lower()
        if phase in ("countdown", "kickoff", "goalscored", "replay", "inactive"):
            self.kickoff = True
        elif phase == "active" and self.kickoff and packet.balls:
            b = packet.balls[0].physics
            if abs(b.location.x) + abs(b.location.y) > 30.0 or abs(b.velocity.x) + abs(b.velocity.y) > 30.0:
                self.kickoff = False
        return phase

    def standing(self, world):
        """How long every car has been standing still: a person sees that nobody is coming."""
        for c in world.cars:
            if world.kickoff or c.speed > STILL or not c.on_ground:
                self.stood.pop(c.index, None)
                c.still = 0.0
            else:
                c.still = max(0.0, world.time - self.stood.setdefault(c.index, world.time))

    def message(self, index, team, content):
        """A team-mate's match message (its claim on the blackboard)."""
        d = comms.decode(content)
        if d is None or team != self.team or index == self.index:
            return
        i, action, c, eta, t = d
        self.board.post(i, team, action, c, eta, t)

    def step(self, packet, prediction=None):
        """Controls for this packet, and the match message to send (bytes) or None."""
        out_msg = None
        try:
            phase = self.kickoff_now(packet)
            now = packet.match_info.seconds_elapsed
            if self.index >= len(packet.players):
                return Controls(), None
            self.fifo.push(now, (packet, prediction, self.kickoff))
            me = car_of(self.index, packet.players[self.index])
            if phase not in LIVE:
                self.brain.current = None
                self.exe.plan(None, None)
                self.seen = None
                return Controls(), None
            if self.tick_n % self.every == 0 or self.seen is None:
                old, pred, kick = self.fifo.get(now)
                seen = from_packet(old, self.pads, pred, kick)
                # my own car as it is now
                seen.cars = [me if c.index == self.index else c for c in seen.cars]
                if self.index >= len(seen.cars):
                    seen.cars.append(me)
                # my own touch I feel at once, the others' I see late
                if me.touch >= 0.0 and (seen.touch is None or me.touch > seen.touch[1]):
                    seen.touch = (self.index, me.touch)
                self.standing(seen)
                self.seen = seen
                choice = self.brain.step(seen, now=now)
                if choice is not None and self.brain.situation is not None and not seen.kickoff:
                    live = seen if old is packet else from_packet(packet, self.pads, prediction, self.kickoff)
                    for c in live.cars:
                        c.still = next((o.still for o in seen.cars if o.index == c.index), 0.0) if c.speed <= STILL else 0.0
                    self.exe.plan(choice, self.brain.situation, live)
                if choice is not None and self.sender.due(choice.action, choice.c, now):
                    hold = choice.c if choice.action not in ("ROTATE_BACK", "SHADOW_DEFEND", "POSITION_PASS") else 0.0
                    sit = self.brain.situation
                    eta = (sit.now + sit.my_dt) if sit is not None else now + 9.0
                    out_msg = comms.encode(self.index, choice.action, hold, eta, now)
            self.tick_n += 1
            c = self.exe.tick(me, self.seen, now)
            self.last = c
            return c, out_msg
        except Exception as exc:  # noqa: BLE001 - never stop the car
            self.fail("step", exc)
            return self.last, None
