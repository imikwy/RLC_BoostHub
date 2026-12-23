"""Bots (BoostHub): our relay in front of each bot.

    RLBotServer  <->  this relay  <->  the command the hub wrote (its relay.py, or the bot itself)  <->  bot

The plugin (main.js) rewrites the run_command of each bot.toml the hub generates so RLBotServer starts
this file instead; the hub's own command is kept in the spec and started from here, pointed at our
listener (RLBOT_SERVER_PORT) instead of the server. Everything passes through as it came, in both
directions. Only two things are added:

  - the car's controls, when a rule fires (rules.py: no double commits, no bumping a team-mate, boost
    discipline, centring) or a steady hold applies (rules.held_window);
  - quick chat lines (chat.py): into Rocket League's own chat through our BakkesMod plugin (ingame.py),
    or, without it, as MatchComm messages with a `display` text, which RLBotServer draws as its own text
    at the top left.

One thing is told differently, and only on an arena with other boost pads than the usual 34 (pads.py): the bot
gets the field it knows, because the learned bots end at their start (or play blind) on any other.

The server's messages go on to the bot first and are read afterwards, so the bot never waits for our
thinking. It runs on the hub's bundled Python, for its rlbot package (MIT). Our own code, written for RL
Career Core; the hub's relay is only started, never imported.

On a slow PC (the plugin's "Light bots" setting, spec "perf"), light.py thins what goes on to the bot: one
thread for its maths, no Windows power throttling, the newest game state instead of a backlog, fewer ball
predictions, and at "lightest" the game 60 times a second. Off, everything goes on as it came.

Never in the way: anything that goes wrong in our logic is logged once and from then on this car's
messages pass through untouched; if the relay cannot even start (no rlbot, no socket), the hub's command
is run directly, as if we were not there. A bot must never stand still because of us.

    spec (JSON, written by main.js next to the bot.toml):
      {"v": 1, "cmd": hub's run_command, "cwd": hub's root_dir, "hold": share,
       "rules": {"noBump", "yieldBall", "yieldWhen", "boostDiscipline", "passHelp", "teamwork"},
       "chat": {"amount": off|few|normal|many, "lang": de|en, "opponents": bool,
                "where": game|rlbot, "box": the plugin's link folder (data\\rlcareercore) or null},
       "pads": "own" for a bot that copes with any arena's boost pads (else pads.py tells it the usual ones),
       "log": file for our few lines}
"""

import json
import os
import random
import socket
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import chat as C  # noqa: E402
import human as H  # noqa: E402
import ingame as G  # noqa: E402
import light as L  # noqa: E402
import pads as P  # noqa: E402
import rate as RT  # noqa: E402
import rules as R  # noqa: E402

LOG_FILE = None
DECIDE_EVERY = 4           # ticks between decisions (30 a second): rules change slower than that
MAX_MESSAGE = 65535


def note(msg):
    line = f"[bots relay {os.getpid()}] {msg}"
    print(line, flush=True)
    if LOG_FILE:
        try:
            with open(LOG_FILE, "a", encoding="utf-8") as out:
                out.write(time.strftime("%Y-%m-%d %H:%M:%S ") + line + "\n")
        except OSError:
            pass


def read_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            return None
        buf += chunk
    return bytes(buf)


def read_message(sock):
    head = read_exact(sock, 2)
    if head is None:
        return None
    return read_exact(sock, int.from_bytes(head, "big"))


def framed(body):
    return len(body).to_bytes(2, "big") + body


CONTROL_FIELDS = ("throttle", "steer", "pitch", "yaw", "roll", "jump", "boost", "handbrake", "use_item")


class Brain:
    """Watches the game for this relay's cars and works out their overrides and their lines. Shared by
    every connection of one relay (a hivemind may open several)."""

    def __init__(self, spec, flat):
        self.flat = flat
        self.quick = None
        self.quick_tilt = spec.get("quickTilt", False)
        if spec.get("quick"):
            from quick import Quick
            self.quick = Quick(spec["quick"])
        self.timeline = None
        if spec.get("timeline"):
            from timeline import Timeline
            self.timeline = Timeline(spec["timeline"])
        self.cfg = R.Config(spec.get("rules"))
        self.rules = R.Rules(self.cfg)
        self.moments = R.Moments()
        talk = spec.get("chat") or {}
        self.chat_amount = str(talk.get("amount", "off"))
        self.chat_lang = str(talk.get("lang", "en"))
        self.chat_opponents = bool(talk.get("opponents", False))
        self.chat_ranked = bool(talk.get("ranked", bool(spec.get("timeline"))))
        self.chat_tier = int(talk.get("tier", 19)) if talk.get("tier") is not None else 19
        self.chatters = {}
        self.pending_chats = []
        self.last_scores = None
        self.toxic_role = {}       # car index -> ("none"|"opp_always"|"mate_always"|"opp_once"|"mate_once")
        self.toxic_used = set()    # car indices that used their one-off toxic line
        self.chat_rng = random.Random(os.getpid() * 9973 + 17)
        self.chat_noted = set()    # what the log has been told about the chat (once per relay)
        box = talk.get("box")
        self.game_chat = G.GameChat(box) if talk.get("where", "game") == "game" and isinstance(box, str) and box else None
        # the plugin waits at the first kickoff until every bot has loaded: this relay says when its bot has
        load = spec.get("ready") or {}
        self.load = G.BotLoad(load.get("box"), (spec.get("perf") or {}).get("label") or "bot")
        self.hold = max(0.0, min(0.98, float(spec.get("hold") or 0.0)))
        # weaker bots like weaker people (human.py): one shaper per car, fed with the newest world
        self.human = H.profile_of(spec)
        self.shapers = {}
        self.seen = {}             # index -> (me, ball, time, kickoff) of the newest game state read
        self.own = set()
        self.team = None
        self.pads = []             # (pad index, x, y) of the big pads
        self.frame = 0
        self.live = False
        self.kickoff = True
        self.last_decided = None
        self.overrides = {}
        self.held = {}
        self.lock = threading.Lock()
        self.broken = False
        # light bots: decide less often; read only what we use (a message's type from its first bytes)
        self.level = L.level_of(spec)
        self.decide_every = self.level.decide if self.level else DECIDE_EVERY
        self.kinds = L.server_kinds(flat)
        self.any_pads = spec.get("pads") == "own"
        self.since = None          # game states since the last one we read
        # how fast the game reaches the bot and the bot answers (rate.py): a line in the log now and then
        self.rate = RT.Rate()

    def fail(self, where, exc):
        if not self.broken:
            self.broken = True
            note(f"{where}: {exc!r}; this car's messages pass through untouched from now on")

    # ---- server -> bot (read after it has gone on to the bot)
    def server_message(self, body, kind=None):
        """A server message: returns interface messages to send to the server (quick chat), maybe none.
        `kind` (light.Kinds), if the caller knows it: only what we read is unpacked."""
        if self.broken:
            return []
        try:
            if kind is None:
                kind = self.kinds.of(body)
            if kind in ("prediction", "other"):
                return []
            if kind == "packet":
                self.rate.packet()
            if kind == "packet" and not self.due():
                return []
            msg = self.flat.CorePacket.unpack(body).message
            if isinstance(msg, self.flat.ControllableTeamInfo):
                self.own = {c.index for c in msg.controllables}
                self.team = msg.team
            elif isinstance(msg, self.flat.FieldInfo):
                self.pads = [(i, p.location.x, p.location.y) for i, p in enumerate(msg.boost_pads) if p.is_full_boost]
                odd = R.odd_field([(p.location.x, p.location.y, p.is_full_boost) for p in msg.boost_pads],
                                  [(g.location.x, g.location.y) for g in msg.goals])
                if odd:
                    note(f"{self.load.name}: not a standard field ({odd}): a learned bot is told "
                         "the standard boost pads here (pads.py)")
            elif isinstance(msg, self.flat.GamePacket):
                return self.observe(msg)
        except Exception as exc:          # never stop a message over this
            self.fail("reading the game", exc)
        return []

    def due(self):
        """A game state we don't read moves our frame on by one; every `decide_every`th one is read."""
        if not self.own:
            return False
        self.since = self.decide_every if self.since is None else self.since + 1
        if self.since >= self.decide_every:
            self.since = 0
            return True
        self.frame += 1
        return False

    def world_of(self, packet):
        f = self.flat
        info = packet.match_info
        phase = info.match_phase
        if phase in (f.MatchPhase.Countdown, f.MatchPhase.Kickoff):
            self.kickoff = True
        ball = None
        if packet.balls:
            b = packet.balls[0].physics
            ball = (b.location.x, b.location.y, b.location.z, b.velocity.x, b.velocity.y, b.velocity.z)
            # The kickoff is the bots' own (and the hub's kickoff calls) until the ball is touched.
            if self.kickoff and phase == f.MatchPhase.Active and (
                    abs(ball[0]) + abs(ball[1]) > 30.0 or abs(ball[3]) + abs(ball[4]) > 30.0):
                self.kickoff = False
        cars = []
        for i, p in enumerate(packet.players):
            ph = p.physics
            s = p.score_info
            touch = p.latest_touch.game_seconds if p.latest_touch is not None else -1.0
            cars.append(R.Car(i, p.team, human=not p.is_bot, x=ph.location.x, y=ph.location.y, z=ph.location.z,
                              vx=ph.velocity.x, vy=ph.velocity.y, vz=ph.velocity.z, yaw=ph.rotation.yaw,
                              boost=p.boost, grounded=p.air_state == f.AirState.OnGround,
                              demolished=p.demolished_timeout > 0.0, touch=touch, goals=s.goals, saves=s.saves,
                              own_goals=s.own_goals, assists=s.assists, name=p.name))
        states = packet.boost_pads
        pads = [(x, y, states[i].is_active) for i, x, y in self.pads if i < len(states)]
        live = phase == f.MatchPhase.Active and not self.kickoff and ball is not None
        scores = tuple(t.score for t in packet.teams)
        phase_name = str(phase).split(".")[-1].lower()
        return R.World(time=info.seconds_elapsed, frame=info.frame_num, live=live, phase=phase_name,
                       ball=ball or (0.0, 0.0, R.BALL_RADIUS, 0.0, 0.0, 0.0), cars=cars, pads=pads, scores=scores)

    def observe(self, packet):
        frame = packet.match_info.frame_num
        self.frame = frame
        if not self.own:
            return []
        if self.last_decided is not None and 0 <= frame - self.last_decided < self.decide_every:
            return []
        self.last_decided = frame
        said = self.rate.frame(frame, packet.match_info.seconds_elapsed, time.monotonic())
        if said:
            note(f"{self.load.name}: {said}")
        world = self.world_of(packet)
        if self.timeline:
            try:
                self.timeline.observe(packet, world.live)
            except Exception as exc:
                note(f"ranked timeline unavailable: {exc!r}")
                self.timeline = None
        self.live = world.live
        if self.human.on:
            b = world.ball
            for index in self.own:
                me = world.car(index)
                if me is not None:
                    with self.lock:
                        self.seen[index] = ((me.x, me.y, me.z, me.vx, me.vy, me.vz, me.grounded), (b[0], b[1], b[2]),
                                            world.time, world.phase in ("countdown", "kickoff") or self.kickoff)
        path = R.ball_path(world.ball)
        overrides = {}
        if world.live:
            for index in self.own:
                ov = self.rules.decide(world, index, path)
                if ov is not None:
                    overrides[index] = ov
        else:
            for index in self.own:
                self.rules.decide(world, index, path)   # clears its memory
        if self.quick:
            self.quick.update(self, world, path, overrides)
        with self.lock:
            self.overrides = overrides
        return self.lines(world, path)

    def _deliver_chat(self, world, index, name, team, line, team_only, extra=None):
        if self.game_chat is not None:
            if self.game_chat.ready() and self.game_chat.send(name, team, line, team_only, extra):
                self.chat_note("game", f"chat: first line into Rocket League's chat ({name}: {line})")
                return None
            self.chat_note("not-ready", "chat: the BakkesMod plugin does not answer (status.json old or without "
                                        "botChat), lines go to RLBot's text instead")
        else:
            self.chat_note("rlbot", f"chat: first line as RLBot's text ({name}: {line})")
        if line and index is not None:
            comm = self.flat.MatchComm(index=index, team=team, team_only=False, display=line, content=b"")
            return self.flat.InterfacePacket(comm).pack()
        return None

    def lines(self, world, path):
        if self.chat_amount == "off" or world.human() is None:
            self.rules.take_events()
            self.pending_chats.clear()
            return []
        out = []
        # Flush any delayed quick-chat lines whose time has arrived
        if self.pending_chats:
            due = [item for item in self.pending_chats if world.time >= item[0]]
            if due:
                self.pending_chats = [item for item in self.pending_chats if world.time < item[0]]
                for _, idx, nm, tm, ln, to, ex in due:
                    pkt = self._deliver_chat(world, idx, nm, tm, ln, to, ex)
                    if pkt:
                        out.append(pkt)
        # Track goals for rank-scaled sarcastic "What a save!" banter + annoyed reply
        cur_scores = (sum(c.goals for c in world.cars if c.team == 0), sum(c.goals for c in world.cars if c.team == 1))
        if self.last_scores is not None and cur_scores != self.last_scores and self.chat_ranked:
            conceded_team = 1 if cur_scores[0] > self.last_scores[0] else (0 if cur_scores[1] > self.last_scores[1] else -1)
            if conceded_team >= 0:
                bots_own = [c for c in world.cars if c.index in self.own and not c.human]
                # Roll a persistent/one-off toxic persona once per bot per match, scaled by rank tier
                tier = self.chat_tier
                p_toxic = 0.06 if tier <= 14 else (0.025 if tier <= 17 else (0.012 if tier <= 20 else 0.005))
                for c in bots_own:
                    if c.index not in self.toxic_role:
                        if self.chat_rng.random() < p_toxic:
                            target = "opp" if self.chat_rng.random() < 0.65 else "mate"
                            mode = "once" if self.chat_rng.random() < 0.28 else "always"
                            self.toxic_role[c.index] = f"{target}_{mode}"
                        else:
                            self.toxic_role[c.index] = "none"
                for spammer in bots_own:
                    role = self.toxic_role.get(spammer.index, "none")
                    if role == "none":
                        continue
                    if role.endswith("_once") and spammer.index in self.toxic_used:
                        continue
                    target_matches = (role.startswith("opp_") and spammer.team != conceded_team) or (
                        role.startswith("mate_") and spammer.team == conceded_team
                    )
                    if not target_matches:
                        continue
                    if role.endswith("_once"):
                        self.toxic_used.add(spammer.index)
                    t0 = world.time + self.chat_rng.uniform(0.6, 1.1)
                    burst = self.chat_rng.choice((2, 3))
                    save_line = C.LINES["toxic_save"][self.chat_lang][0]
                    for b in range(burst):
                        self.pending_chats.append((t0 + b * self.chat_rng.uniform(0.28, 0.42), spammer.index, spammer.name, spammer.team, save_line, False, {"quickId": 7}))
                    victims = [c for c in bots_own if c.team == conceded_team and c.index != spammer.index]
                    if victims and self.chat_rng.random() < 0.65:
                        victim = self.chat_rng.choice(victims)
                        reply_line = self.chat_rng.choice(C.LINES["toxic_reply"][self.chat_lang])
                        self.pending_chats.append((t0 + burst * 0.35 + self.chat_rng.uniform(0.9, 1.9), victim.index, victim.name, victim.team, reply_line, False, None))
                    break
        self.last_scores = cur_scores

        said = []
        for kind, data in self.rules.take_events():
            k = C.kind_for(kind, data)
            if k:
                said.append((k, data["index"]))
        said += self.moments.update(world, self.own, self.chat_opponents, self.cfg.margin, path)
        human = world.human()
        OPP_BANTER = {
            "opp_nice_shot": ("nice_shot", 0.65, 1.05),
            "opp_great_pass": ("great_pass", 1.45, 2.05),
            "opp_thanks": ("thanks", 1.45, 2.05),
            "opp_thanks_2": ("thanks", 2.35, 3.05),
        }
        for kind, index in said:
            if self.quick and self.quick.order and kind in ("got_it", "take_shot", "yours", "defending"):
                continue
            me = world.car(index)
            if me is None:
                continue
            is_opp = human is not None and me.team != human.team
            banter = OPP_BANTER.get(kind)
            if is_opp and banter is None and kind not in ("nice_shot", "what_save"):
                continue                  # opponents only acknowledge special plays or chat with each other
            chat_kind = banter[0] if banter else kind
            chatter = self.chatters.get(index)
            if chatter is None:
                chatter = self.chatters[index] = C.Chatter(self.chat_lang, self.chat_amount,
                                                           seed=(os.getpid() * 7919 + index))
            line = chatter.say(chat_kind, world.time, opponent=is_opp, answer=kind == "opp_thanks_2")
            if not line:
                continue
            team_only = False if banter else G.team_only(chat_kind, human is not None and me.team == human.team)
            ids = {"got_it": 0, "take_shot": 1, "defending": 2, "yours": 3,
                   "nice_shot": 4, "great_pass": 5, "thanks": 6, "what_save": 7, "sorry": 12}
            extra = {"quickId": ids[chat_kind]} if self.quick and chat_kind in ids else None
            delay = self.chat_rng.uniform(banter[1], banter[2]) if banter else C.delay_for(chat_kind, self.chat_rng)
            if delay > 0.0:
                self.pending_chats.append((world.time + delay, index, me.name, me.team, line, team_only, extra))
            else:
                pkt = self._deliver_chat(world, index, me.name, me.team, line, team_only, extra)
                if pkt:
                    out.append(pkt)
        return out

    def chat_note(self, key, msg):
        if key not in self.chat_noted:
            self.chat_noted.add(key)
            note(msg)

    # ---- bot -> server
    def controls(self, index, wanted):
        """The controls car `index` gets when its bot asks for `wanted` (a ControllerState), or None for
        the bot's own."""
        if self.broken or index not in self.own:
            return None
        if index == min(self.own):
            self.rate.inputs()     # one car's messages (a hivemind sends for each of its cars)
        try:
            with self.lock:
                ov = self.overrides.get(index)
            out = wanted
            if self.hold > 0.0:
                if self.live and index in self.held and R.held_window(self.frame, self.hold):
                    out = self.held[index]
                else:
                    self.held[index] = wanted
            seen = None
            if self.human.on:
                with self.lock:
                    seen = self.seen.get(index)
            if ov is not None or seen is not None:
                values = {k: getattr(out, k) for k in CONTROL_FIELDS}
                if ov is not None:
                    values = R.apply(values, ov)
                if seen is not None and (ov is None or ov.rule != "quick"):
                    shaper = self.shapers.get(index)
                    if shaper is None:
                        shaper = self.shapers[index] = H.Shaper(self.human, seed=os.getpid() * 31 + index)
                    me, ball, now, kickoff = seen
                    values = shaper.controls(values, me, ball, now, kickoff)
                values["jump"], values["boost"] = bool(values["jump"]), bool(values["boost"])
                values["handbrake"], values["use_item"] = bool(values["handbrake"]), bool(values["use_item"])
                out = self.flat.ControllerState(**values)
            return None if out is wanted else out
        except Exception as exc:
            self.fail("changing the controls", exc)
            return None


class Link:
    """One connection of the bot side (the hub's relay or the bot), and ours on to the server."""

    def __init__(self, bot, server, brain, flat):
        self.bot, self.server, self.brain, self.flat = bot, server, brain, flat
        self.closed = False
        self.up_lock = threading.Lock()
        # light bots: the server is read as fast as it comes and the bot gets what light.Gate lets on
        self.gate = L.Gate(brain.level) if brain.level else None
        self.bot_kinds = L.bot_kinds(flat)
        self.pads = None if brain.any_pads else P.Pads(flat, lambda msg: note(f"{brain.load.name}: {msg}"))
        for s in (bot, server):
            s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        threading.Thread(target=self.upstream, daemon=True).start()
        threading.Thread(target=self.downstream, daemon=True).start()
        if self.gate is not None:
            threading.Thread(target=self.to_bot, daemon=True).start()

    def close(self):
        self.closed = True
        if self.gate is not None:
            self.gate.close()
        for s in (self.bot, self.server):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                s.close()
            except OSError:
                pass

    def is_init(self, body):
        try:
            return isinstance(self.flat.InterfacePacket.unpack(body).message, getattr(self.flat, "InitComplete", ()))
        except Exception:
            return False

    def send_up(self, body):
        with self.up_lock:
            self.server.sendall(framed(body))

    def upstream(self):
        """Bot -> server: as it came, but for the controls of a car a rule or the hold changes."""
        try:
            while True:
                body = read_message(self.bot)
                if body is None:
                    break
                kind = self.bot_kinds.of(body)
                if not self.brain.load.ready and (kind == "init" or (kind is None and self.is_init(body))):
                    # the bot has loaded (RLBot's InitComplete, sent once after the bot's initialize)
                    if self.brain.load.loaded():
                        note(f"{self.brain.load.name}: loaded, told the plugin")
                if kind == "input" and self.gate is not None:
                    self.gate.answered()
                if kind in ("input", None) and not self.brain.broken and self.brain.own:
                    try:
                        msg = self.flat.InterfacePacket.unpack(body).message
                        if isinstance(msg, self.flat.PlayerInput):
                            new = self.brain.controls(msg.player_index, msg.controller_state)
                            if new is not None:
                                body = self.flat.InterfacePacket(
                                    self.flat.PlayerInput(player_index=msg.player_index, controller_state=new)).pack()
                    except Exception as exc:
                        self.brain.fail("reading the bot", exc)
                self.send_up(body)
        except OSError:
            pass
        self.close()

    def for_bot(self, body, kind):
        """A server message as the bot gets it: as it came, but for the boost pads of an unusual arena."""
        if self.pads is None:
            return body
        try:
            return self.pads.message(body, kind)
        except Exception as exc:
            self.pads = None
            note(f"{self.brain.load.name}: the boost pads: {exc!r}; the arena's own go to the bot")
            return body

    def downstream(self):
        """Server -> bot: as it came (for_bot); read after it has gone on (light bots: handed to the gate first)."""
        try:
            while True:
                body = read_message(self.server)
                if body is None:
                    break
                kind = self.brain.kinds.of(body)
                ours = framed(self.for_bot(body, kind))
                if self.gate is None:
                    self.bot.sendall(ours)
                else:
                    self.gate.put(kind if kind in ("packet", "prediction") else "other", ours)
                for extra in self.brain.server_message(body, kind):
                    if len(extra) <= MAX_MESSAGE:
                        self.send_up(extra)
        except OSError:
            pass
        self.close()

    def to_bot(self):
        """Light bots: here -> bot, what the gate lets on, as fast as the bot takes it."""
        try:
            while True:
                item = self.gate.take()
                if item is None:
                    break
                self.bot.sendall(item[1])
        except OSError:
            pass
        self.close()


def kill_tree(proc):
    if proc is None or proc.poll() is not None:
        return
    try:
        import psutil
        for child in psutil.Process(proc.pid).children(recursive=True):
            try:
                child.kill()
            except psutil.Error:
                pass
    except Exception:
        pass
    try:
        proc.kill()
    except OSError:
        pass


def run_plain(spec):
    """The hub's command as if we were not there: same environment, so it talks to the server itself."""
    note("running the bot without our relay")
    return subprocess.call(spec["cmd"], cwd=spec.get("cwd") or None, shell=True)


def serve(spec, flat, listener, server, brain, child_env=None):
    """Runs the hub's command behind `listener` until it and the server are done with each other."""
    port = listener.getsockname()[1]
    env = dict(child_env if child_env is not None else os.environ,
               RLBOT_SERVER_IP="127.0.0.1", RLBOT_SERVER_PORT=str(port))
    child = subprocess.Popen(spec["cmd"], cwd=spec.get("cwd") or None, env=env, shell=True)
    links = []
    level, label = brain.level, str((spec.get("perf") or {}).get("label") or "bot")
    stop = threading.Event()
    if level is not None:
        tree = L.Tree(child.pid)
        threading.Thread(target=L.watch, args=(tree, note, label, stop), daemon=True).start()
    try:
        while True:
            if child.poll() is not None and all(l.closed for l in links):
                break
            try:
                bot, _ = listener.accept()
            except socket.timeout:
                if links and all(l.closed for l in links):
                    # The server has hung up on every link: the match is over.
                    end = time.time() + 3.0
                    while child.poll() is None and time.time() < end:
                        time.sleep(0.1)
                    break
                continue
            try:
                up = socket.create_connection(server)
            except OSError as exc:
                note(f"no server at {server[1]}: {exc!r}")
                bot.close()
                continue
            links.append(Link(bot, up, brain, flat))
    finally:
        stop.set()
        if level is not None:
            for l in links:
                note(f"{label}: game over ({level.name}) - {l.gate.summary()}")
        kill_tree(child)
        for l in links:
            l.close()
    code = child.poll()
    return 0 if links else (code or 0)


def boot(spec_path):
    """What the bot.toml's run_command calls."""
    global LOG_FILE
    with open(spec_path, encoding="utf-8") as f:
        spec = json.load(f)
    LOG_FILE = spec.get("log") or None
    level = L.level_of(spec)
    if level is not None:
        # before anything starts: the bot, the hub's relay and run_plain all inherit it
        L.cap_threads(os.environ)
        L.no_throttle(os.getpid())
    try:
        import rlbot.flat as flat
        listener = socket.create_server(("127.0.0.1", 0))
        listener.settimeout(0.5)
        server = (os.environ.get("RLBOT_SERVER_IP", "127.0.0.1"), int(os.environ.get("RLBOT_SERVER_PORT", "23234")))
        brain = Brain(spec, flat)
    except Exception as exc:
        note(f"could not start: {exc!r}")
        return run_plain(spec)
    if brain.load.start():
        note(f"{brain.load.name}: started, told the plugin (the first kickoff waits until it has loaded)")
    rules = spec.get("rules") or {}
    on = [k for k, v in rules.items() if v is True]
    note(f"in front of the bot (hold {float(spec.get('hold') or 0):g}, rules {', '.join(on) or 'none'}, "
         f"light bots {level.name if level else 'off'}, "
         f"chat {(spec.get('chat') or {}).get('amount', 'off')}"
         f"{' in the game chat' if brain.game_chat is not None else ''})")
    try:
        return serve(spec, flat, listener, server, brain)
    finally:
        listener.close()


if __name__ == "__main__":
    sys.exit(boot(sys.argv[1]))
