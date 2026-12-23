"""Bots (BoostHub): arenas whose boost pads are not where the bots learned them.

The learned bots (Nexto, Ripple, Necto and their kind) know one field: 34 boost pads at fixed places. On an arena with
other pads their start-up check fails ("Boost pad at location ... doesn't match any in the standard map"), the bot's
process ends and its car stands still for the whole match; bots without the check read every pad's state as another
one's and play far below themselves. That is what a player saw on the odd maps (a snow day map, older or special
arenas).

So on such an arena the bot is told about the field it knows: its field info has the 34 pads, and in every game state
each of them has the state of the arena's own pad at that place. A pad the arena does not have there counts as taken,
so no bot drives for boost that is not there. On an arena with the usual pads (all of RLCS's) not one byte changes.

Used by our relay (bots_relay.py) and by the community bots that run without it (v4/rlgym_run.py). Needs the rlbot
package only through `flat`, which is handed in.
"""

# x, y, big: the standard field, ordered by y then x (as RLBot orders them)
STANDARD = (
    (0.0, -4240.0, False), (-1792.0, -4184.0, False), (1792.0, -4184.0, False), (-3072.0, -4096.0, True),
    (3072.0, -4096.0, True), (-940.0, -3308.0, False), (940.0, -3308.0, False), (0.0, -2816.0, False),
    (-3584.0, -2484.0, False), (3584.0, -2484.0, False), (-1788.0, -2300.0, False), (1788.0, -2300.0, False),
    (-2048.0, -1036.0, False), (0.0, -1024.0, False), (2048.0, -1036.0, False), (-3584.0, 0.0, True),
    (-1024.0, 0.0, False), (1024.0, 0.0, False), (3584.0, 0.0, True), (-2048.0, 1036.0, False),
    (0.0, 1024.0, False), (2048.0, 1036.0, False), (-1788.0, 2300.0, False), (1788.0, 2300.0, False),
    (-3584.0, 2484.0, False), (3584.0, 2484.0, False), (0.0, 2816.0, False), (-940.0, 3308.0, False),
    (940.0, 3308.0, False), (-3072.0, 4096.0, True), (3072.0, 4096.0, True), (-1792.0, 4184.0, False),
    (1792.0, 4184.0, False), (0.0, 4240.0, False),
)
EXACT = 2.0        # uu: the bots' own tolerance (rlgym_compat checks each axis with it)
NEAR = 160.0       # a pad this close to a standard place is picked up by driving over that place
TAKEN = 10.0       # the timer of a pad that is not there: never "just about back"


def usual(pads):
    """Whether these pads ((x, y), ...) are the standard field's, each at a place of its own."""
    if len(pads) != len(STANDARD):
        return False
    left = list(STANDARD)
    for x, y in pads:
        # the bots' list has one pad at 3310 instead of 3308: within the tolerance either way
        hit = next((s for s in left if abs(s[0] - x) <= EXACT and abs(s[1] - y) <= EXACT), None)
        if hit is None:
            return False
        left.remove(hit)
    return True


def match(pads):
    """For each standard pad the index of the arena's pad ((x, y), ...) at that place, or None."""
    out = []
    for sx, sy, _ in STANDARD:
        best = None
        for i, (x, y) in enumerate(pads):
            d = (x - sx) ** 2 + (y - sy) ** 2
            if d <= NEAR * NEAR and (best is None or d < best[0]):
                best = (d, i)
        out.append(None if best is None else best[1])
    return out


def with_pads(msg, pads):
    """The message with other boost pads (RLBot's messages can't be changed: a new one with the same parts)."""
    parts = {name: getattr(msg, name) for name in type(msg).__match_args__}
    parts["boost_pads"] = pads
    return type(msg)(**parts)


class Pads:
    """The server's messages as the bot can read them. One per connection, fed with every message in order."""

    def __init__(self, flat, note=None):
        self.flat = flat
        self.note = note or (lambda msg: None)
        self.order = None          # None: the usual pads, everything goes on as it came
        self.said = False

    def message(self, body, kind=None):
        """A server message (its bytes) as it goes on to the bot. `kind` (light.Kinds): "setup" is the one with the
        field, "packet" a game state; None when the caller does not know."""
        if kind not in ("setup", "packet", None) or (kind == "packet" and self.order is None):
            return body
        msg = self.flat.CorePacket.unpack(body).message
        if isinstance(msg, self.flat.FieldInfo):
            return self.field(msg, body)
        if self.order is not None and isinstance(msg, self.flat.GamePacket):
            return self.packet(msg)
        return body

    def field(self, msg, body):
        pads = [(p.location.x, p.location.y) for p in msg.boost_pads]
        if usual(pads):
            self.order = None
            return body
        self.order = match(pads)
        if not self.said:
            self.said = True
            there = sum(1 for i in self.order if i is not None)
            self.note(f"an arena with its own boost pads ({len(pads)}): the bot gets the usual field, {there} of its "
                      f"{len(STANDARD)} pads are there")
        f = self.flat
        known = [f.BoostPad(location=f.Vector3(x, y, 73.0 if big else 70.0), is_full_boost=big) for x, y, big in STANDARD]
        return f.CorePacket(with_pads(msg, known)).pack()

    def packet(self, msg):
        f = self.flat
        states = list(msg.boost_pads)
        gone = f.BoostPadState(is_active=False, timer=TAKEN)
        known = [states[i] if i is not None and i < len(states) else gone for i in self.order]
        return f.CorePacket(with_pads(msg, known)).pack()
