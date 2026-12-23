"""BoostHub: an RLGym bot made for RLBot v5 (Necto), on the hub's Python.

    python rlgym_run.py <the bot's bot.py>

The game installed torch, numpy and rlgym_compat for its own Nexto and Ripple (RLCAREER_TORCH, RLCAREER_DEPS in the
environment RLBotServer passes on); they are put on the path, then the bot's file runs as its own __main__, from its
folder, as `python bot.py` would. Our own code (MIT); the bot keeps its own licence and credits.

These bots run without our relay, so the boost pads of an unusual arena are put right here (relay/pads.py): without
that their start-up check ends them there and the car stands still.
"""

import os
import runpy
import sys


def usual_pads():
    """Every message RLBot's Python interface hands to the bot goes through pads.py first."""
    sys.path.append(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "relay"))
    try:
        import pads
        import rlbot.flat as flat
        from rlbot.interface import SocketRelay

        handle = SocketRelay.handle_incoming_message
        note = lambda msg: print(f"[community bot] {msg}", flush=True)  # noqa: E731

        def handle_usual(self, incoming):
            p = self.__dict__.setdefault("_boosthub_pads", pads.Pads(flat, note))
            try:
                incoming = p.message(incoming)
            except Exception as exc:  # noqa: BLE001
                note(f"boost pads: {exc!r}")
            return handle(self, incoming)

        SocketRelay.handle_incoming_message = handle_usual
    except Exception as exc:  # noqa: BLE001
        print(f"[community bot] the arena's own boost pads go to the bot: {exc!r}", flush=True)
    finally:
        sys.path.pop()


def main(argv):
    if len(argv) < 2:
        print("usage: rlgym_run.py <bot.py>", file=sys.stderr)
        return 2
    entry = os.path.abspath(argv[1])
    root = os.path.dirname(entry)
    extra = [root]
    deps = root + ".deps"  # packages installed for this bot alone come first
    if os.path.isdir(deps):
        extra.append(deps)
    for var in ("RLCAREER_DEPS", "RLCAREER_TORCH"):
        d = os.environ.get(var)
        if d and os.path.isdir(d):
            extra.append(d)
    for d in reversed(extra):
        if d not in sys.path:
            sys.path.insert(0, d)
    usual_pads()
    os.chdir(root)
    sys.argv = [entry] + argv[2:]
    runpy.run_path(entry, run_name="__main__")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
