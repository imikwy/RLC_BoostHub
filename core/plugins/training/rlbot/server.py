"""BoostHub training: RLBot's server beside a Rocket League that is open already (see core/plugins/training/link.js).

    python.exe server.py <rlbot folder> <RLBotServer.exe>

Run with RL Career Hub's own Python. One that runs and listens is left as it is. Exit code 0 once a server listens,
1 on any trouble (the reason on stderr). It starts no match, and never opens or closes Rocket League.
"""

import subprocess
import sys
import tempfile
import time
from pathlib import Path


def main():
    rlbot_dir, server = str(Path(sys.argv[1]).resolve()), Path(sys.argv[2])
    if rlbot_dir not in sys.path:
        sys.path.insert(0, rlbot_dir)
    import start_match as sm  # the hub's: is a server listening
    from rlbot.utils.gateway import find_open_server_port, find_server_process
    from rlbot.utils.os_detector import RLBOT_SERVER_NAME

    existing, port = find_server_process(RLBOT_SERVER_NAME)
    if existing is not None and sm.server_listening(port):
        print(f"[training] RLBotServer listens on port {port} already", flush=True)
        return 0

    port = find_open_server_port()
    # its output into a file: a pipe would break when this script ends, and the server goes on
    log_dir = Path(tempfile.gettempdir()) / "boosthub-training"
    log_dir.mkdir(parents=True, exist_ok=True)
    with open(log_dir / "rlbotserver.log", "w", encoding="utf-8", errors="replace") as out:
        process = subprocess.Popen(
            [str(server), str(port)],
            cwd=str(server.parent),
            shell=False,
            stdout=out,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
        )
    for _ in range(40):
        if process.poll() is not None:
            raise RuntimeError(f"RLBotServer exited before opening port {port} (code {process.returncode})")
        if sm.server_listening(port):
            print(f"[training] RLBotServer listens on port {port}", flush=True)
            return 0
        time.sleep(0.25)
    raise RuntimeError(f"RLBotServer did not open port {port}")


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001
        print(f"[training] server failed: {exc!r}", file=sys.stderr, flush=True)
        sys.exit(1)
