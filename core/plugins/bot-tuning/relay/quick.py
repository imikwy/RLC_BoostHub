"""Ranked quick chat. All relays see the same calls, only one records judgements."""
import math
import time
import rules as R


class Quick:
    def __init__(self, file):
        self.file = str(file)
        self.offset = self.poll = 0
        self.order = self.prev = None
        self.events = {}
        self.near = {}
        self.kickoff = False

    def track(self, world, now):
        for c in world.cars:
            old = self.prev and self.prev.car(c.index)
            if not old:
                continue
            for stat in ("goals", "saves", "assists", "own_goals"):
                if getattr(c, stat) > getattr(old, stat):
                    self.events[stat] = (now, c)
            # A close, fast approach followed by separation without a touch.
            dist = math.dist(world.ball[:3], (c.x, c.y, c.z))
            if not world.live or c.demolished or c.touch != old.touch:
                self.near.pop(c.index, None)
            elif dist < 260 and R.toward(c, *world.ball[:2]) > 800:
                self.near[c.index] = now
            elif dist > 420 and now - self.near.pop(c.index, 0) < 650:
                self.events["miss"] = (now, c)
        self.prev = world

    def classify(self, at, phrase, team, human):
        events = {k: (t, c) for k, (t, c) in self.events.items() if -100 <= at-t <= 5000}
        good = {4: ("goals", "saves"), 5: ("assists",), 7: ("saves",)}.get(phrase, ())
        for kind in good:
            if kind in events:
                t, c = events[kind]
                if kind == "saves" and "goals" in events and events["goals"][0] > t:
                    continue
                if not c.human and (not team or c.team == human.team):
                    return t, c.index
        if phrase in (4, 7, 11):
            for kind in ("goals", "miss", "own_goals"):
                if kind in events:
                    _, c = events[kind]
                    victim = 1-c.team if kind == "goals" else c.team
                    if (not team or victim == human.team) and (kind == "goals" or not c.human):
                        return -1, victim
        return 0, None

    def commands(self, now):
        if now < self.poll:
            return
        self.poll = now + 40
        try:
            with open(self.file, "rb") as f:
                f.seek(self.offset)
                for line in f:
                    if not line.endswith(b"\n"):
                        break
                    self.offset += len(line)
                    at, phrase, team, blocked = map(int, line.split())
                    if 0 <= phrase < 16 and -100 <= now-at < 4000:
                        yield at, phrase, team, blocked
        except (OSError, ValueError):
            return

    def update(self, brain, world, path, overrides):
        now = int(time.time()*1000)
        human = next((c for c in world.cars if c.human), None)
        bots = [c for c in world.cars if not c.human]
        if not human or not bots:
            return
        self.track(world, now)
        mates = [c for c in bots if c.team == human.team and not c.demolished]
        touch = max(c.touch for c in world.cars)
        starting = brain.kickoff and not self.kickoff
        calls = list(self.commands(now))
        if not (starting or calls or self.order):
            self.kickoff = brain.kickoff
            return
        leader = min(mates, key=lambda c: (R.intercept(c, path)[0], c.index), default=None)
        rng = brain.chat_rng
        if starting and leader and leader.index in brain.own and not self.order and not calls:
            if R.eta(leader, 0, 0) < R.eta(human, 0, 0):
                self.reply(brain, world, leader, 0, True)
        self.kickoff = brain.kickoff
        for at, phrase, team, blocked in calls:
            verdict, target = self.classify(at, phrase, team, human)
            if bots[0].index in brain.own:
                try:
                    with open(self.file + ".results", "a", encoding="ascii") as f:
                        print(at, phrase, verdict, blocked, file=f)
                except OSError:
                    pass
            if blocked:
                continue
            if phrase < 4:
                self.order = (phrase, at+4000, touch)
                if phrase == 0:
                    brain.pending_chats[:] = [msg for msg in brain.pending_chats if (msg[-1] or {}).get("quickId") != 0]
            elif phrase in (4, 5, 7) and verdict >= 0:
                bot = world.car(target) if target is not None else leader
                if bot and bot.index in brain.own:
                    # In 1v1 opponents stay quiet on normal compliments most of the time
                    if bot.team != human.team and not mates:
                        if phrase == 4 and rng.random() < 0.35:
                            self.reply(brain, world, bot, 6, False)
                    else:
                        self.reply(brain, world, bot, rng.choice([6]*8 + [13, 4]), team)
            elif phrase in (4, 7, 11) and verdict < 0 and not team and target is not None and target != human.team:
                # Human is being toxic toward an opponent (e.g. scoring and spamming "What a save!"): opponent reacts!
                opps_own = [c for c in bots if c.team != human.team and c.index in brain.own and not c.demolished]
                if opps_own and rng.random() < 0.75:
                    opp_bot = rng.choice(opps_own)
                    self.reply(brain, world, opp_bot, rng.choice([10, 11, -1]), False)
            elif phrase in (12, 15) and leader and leader.index in brain.own:
                tilted = brain.quick_tilt or world.scores[1-human.team] > world.scores[human.team]+1
                answer = rng.choice([11, -1, None]) if tilted else 13
                if answer is not None:
                    self.reply(brain, world, leader, answer, team)
        if not self.order:
            return
        phrase, until, initial = self.order
        if touch != initial or (not brain.kickoff and now >= until):
            self.order = None
            return
        if not world.live and not brain.kickoff:
            return
        for c in mates:
            if c.index not in brain.own:
                continue
            attack = phrase != 0 and c is leader
            x, y = R.intercept(c, path)[1][:2] if attack else R.support_spot(c.team, world.ball)
            steer = R.steer_to(c, x, y)
            dist = math.hypot(x-c.x, y-c.y)
            controls = dict(throttle=1.0 if dist > 200 else 0.0, steer=steer,
                            boost=attack and abs(steer) < .4 and dist > 500, handbrake=abs(steer) > .95)
            if not attack:
                controls["jump"] = False
                if math.dist(world.ball[:2], (c.x, c.y)) < 700 and R.toward(c, *world.ball[:2]) > 0:
                    controls.update(throttle=-1.0, handbrake=False)
            overrides[c.index] = R.Override("quick", controls)

    @staticmethod
    def reply(brain, world, bot, phrase, team):
        en = {0: "I got it!", 4: "Nice one!", 6: "Thanks!", 10: "Wow!", 11: "Okay.", 13: "No problem.", -1: "..."}
        line = {0: "Ich hab ihn!", 4: "Sehr schön!", 6: "Danke!", 10: "Wow!", 13: "Kein Problem."}.get(phrase, en[phrase]) if brain.chat_lang == "de" else en[phrase]
        brain.pending_chats.append((world.time + brain.chat_rng.uniform(.6, 1.5), bot.index, bot.name,
                                    bot.team, line, bool(team), {"quickId": phrase}))
