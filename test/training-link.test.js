"use strict";
// training: the open Rocket League made ready for RLBot (core/plugins/training/link.js), and the script that starts
// RLBot's server for it (rlbot/server.py, with stand-ins for the hub's modules). No game and no RLBot here.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const makeLink = require("../core/plugins/training/link");

function pc(o = {}) {
  const did = [];
  const pcNow = { game: true, server: false, link: true, starts: true, ...o };
  const link = makeLink({
    running: async (exe) => (exe === "RocketLeague.exe" ? pcNow.game : pcNow.server),
    forUs: async () => pcNow.link,
    relink: o.menu ? async () => (did.push("relink"), (pcNow.link = o.relinks !== false)) : null,
    env: () => ("env" in o ? o.env : { RLCAREER_DEPS: "deps" }),
    start: async (env) => (did.push("server"), (pcNow.env = env), (pcNow.server = pcNow.starts)),
    log: { info() {}, warn() {} },
  });
  return { link, did, now: pcNow };
}

test("training link: a Rocket League the hub opened gets RLBot's server before the drill, once", async () => {
  const x = pc();
  // before: "Rocket League is open in normal mode. Close the game", every time, until the first match with bots
  assert.deepEqual(await Promise.all([x.link.ready(), x.link.ready()]), ["linked", "linked"]);
  assert.deepEqual(x.did, ["server"], "two presses are one");
  assert.equal(await x.link.ready(), "server");
  assert.deepEqual(x.did, ["server"], "it runs: nothing to do");
});

test("training link: the server gets the hub's environment, the bots of the next match live off it", async () => {
  const x = pc();
  await x.link.ready();
  assert.deepEqual(x.now.env, { RLCAREER_DEPS: "deps" }, "without it no bot finds numpy, and the match never starts");
  const none = pc({ env: null });
  assert.equal(await none.link.ready(), "failed");
  assert.deepEqual(none.did, [], "better no drill than a server that breaks every match after it");
});

test("training link: closed, or one that cannot be told, is left to the game", async () => {
  for (const [o, how] of [[{ game: false }, "closed"], [{ game: null }, "closed"], [{ server: true }, "server"], [{ server: null }, "server"]]) {
    const x = pc(o);
    assert.equal(await x.link.ready(), how);
    assert.deepEqual(x.did, []);
  }
});

test("training link: one started by hand is never closed in the window, only where the player cannot do it", async () => {
  const hand = pc({ link: false });
  assert.equal(await hand.link.ready(), "normal");
  assert.deepEqual(hand.did, []);
  const menu = pc({ link: false, menu: true });
  assert.equal(await menu.link.ready(), "linked");
  assert.deepEqual(menu.did, ["relink", "server"]);
  const guess = pc({ link: null, menu: true });
  assert.equal(await guess.link.ready(), "normal");
  assert.deepEqual(guess.did, [], "not on a guess");
  assert.equal(await pc({ link: false, menu: true, relinks: false }).link.ready(), "normal");
  assert.equal(await pc({ starts: false }).link.ready(), "failed");
});

const python = ["python3", "python"].find((p) => spawnSync(p, ["--version"]).status === 0);
test("training link: server.py starts the server on a free port, waits until it listens and leaves a running one alone", { skip: python && process.platform !== "win32" ? false : "needs python3 and a shell" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-tlink-"));
  const put = (f, text) => (fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }), fs.writeFileSync(path.join(dir, f), text), path.join(dir, f));
  put("start_match.py", "import socket\ndef server_listening(port):\n    s = socket.socket()\n    try:\n        s.connect(('127.0.0.1', port)); return True\n    except OSError:\n        return False\n    finally:\n        s.close()\n");
  put("rlbot/__init__.py", "");
  put("rlbot/utils/__init__.py", "");
  put("rlbot/utils/os_detector.py", "RLBOT_SERVER_NAME = 'x'\n");
  put("rlbot/utils/gateway.py", "import os, socket\nPORT = os.environ.get('HAVE')\ndef find_server_process(name):\n    return (object(), int(PORT)) if PORT else (None, 0)\ndef find_open_server_port():\n    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p\n");
  // a server that ends by itself after a moment
  const server = put("server.sh", `#!/bin/sh\necho $$ > "${dir}/pid"\nexec ${python} -c "import socket,sys,time; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', int(sys.argv[1]))); s.listen(9); time.sleep(15)" "$1"\n`);
  fs.chmodSync(server, 0o755);
  const run = (exe, env = {}) => spawnSync(python, [path.join(__dirname, "..", "core", "plugins", "training", "rlbot", "server.py"), dir, exe], { encoding: "utf8", timeout: 20000, env: { ...process.env, TMPDIR: dir, ...env } });
  try {
    const first = run(server);
    assert.equal(first.status, 0, first.stderr);
    const port = /port (\d+)/.exec(first.stdout)[1];
    const again = run(path.join(dir, "missing"), { HAVE: port });
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /already/);
    const broken = run(put("broken.sh", "#!/bin/sh\nexit 3\n"));
    assert.equal(broken.status, 1);
    assert.match(broken.stderr, /server failed/);
  } finally {
    try {
      process.kill(Number(fs.readFileSync(path.join(dir, "pid"), "utf8")));
    } catch (e) {
      /* ended */
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
