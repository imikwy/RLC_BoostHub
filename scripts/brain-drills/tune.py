"""Does the brain play better when an action counts for more or less? Every change of actions.WEIGHT_SOLO (1v1) or
WEIGHT_TEAM (2v2, 3v3) plays the same matches against the unchanged brain.

    python scripts/brain-drills/tune.py --try "ROTATE_BACK=0.7;CHALLENGE=1.2,SHOOT=1.2" --n 32 --size 1 --jobs 8

Both sides have the same rank's hands. "+-" is the standard error of the goal difference: a change is only worth taking
when it is at least twice that. The weights are put into actions.py by hand. `--brain` a copy of the brain, so that
the files can be edited meanwhile.
"""

import argparse
import math
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import match  # noqa: E402
from physics import BRAIN  # noqa: E402


def parse(text):
    return {k.strip(): float(v) for k, v in (x.split("=") for x in text.split(",") if x)}


def game(job):
    folder, weights, tier, size, seconds, seed, swap = job
    new, old = match.load(folder), match.load(folder)
    (new.actions.WEIGHT_TEAM if size > 1 else new.actions.WEIGHT_SOLO).update(weights)
    m = match.Match((old, new) if swap else (new, old), (tier, tier), size, seed)
    for _ in range(int(seconds * 120)):
        m.step()
    a = 1 if swap else 0
    return m.goals[a], m.goals[1 - a], m.shots[a], m.shots[1 - a]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--try", dest="tries", required=True)
    ap.add_argument("--n", type=int, default=32)
    ap.add_argument("--seconds", type=float, default=100.0)
    ap.add_argument("--size", type=int, default=1)
    ap.add_argument("--tier", default="Grand_Champion_1")
    ap.add_argument("--brain", default=BRAIN)
    ap.add_argument("--jobs", type=int, default=8)
    a = ap.parse_args()
    t = time.time()
    tries = [parse(x) for x in a.tries.split(";")]
    with ProcessPoolExecutor(a.jobs) as pool:
        runs = [[pool.submit(game, (a.brain, w, a.tier, a.size, a.seconds, i // 2, i % 2)) for i in range(a.n)]
                for w in tries]
        for w, futures in zip(tries, runs):
            r = [f.result() for f in futures]
            d = [x[0] - x[1] for x in r]
            mean = sum(d) / len(d)
            err = math.sqrt(sum((x - mean) ** 2 for x in d) / max(1, len(d) - 1)) * math.sqrt(len(d))
            g, h, s, u = (sum(x[k] for x in r) for k in range(4))
            print(f"{w}: goals {g}-{h} ({sum(d):+d} +- {err:.1f}), shots {s}-{u}", flush=True)
    print(f"({time.time() - t:.0f} s)")


if __name__ == "__main__":
    main()
