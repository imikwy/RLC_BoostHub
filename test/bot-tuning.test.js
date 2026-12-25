"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { spawnSync, execSync } = require("child_process");
const { Kernel } = require("../core/kernel/kernel");
const { Logger } = require("../core/kernel/logger");
const { GameAdapter } = require("../core/game/adapter");
const { validateManifest } = require("../core/kernel/manifest");

const PLUGIN = path.join(__dirname, "..", "core", "plugins", "bot-tuning");
const T = require(path.join(PLUGIN, "tuning.js"));
// the Python the game runs its bots with (where the hub installs it); the Python tests are skipped without it
const HUB_PYTHON = path.join(process.env.LOCALAPPDATA || "", "Programs", "RL Career Hub", "resources", "python", "python.exe");

// ------------------------------------------------------------------ a made-up ladder in the game's shape
// (numbers invented for the test: the game's own data/bot-ladders.json is read below when it is installed)

function packLadder() {
  const rung = (theta, rating, delay, hesitate) => ({ theta, rating, delay, hesitate });
  return {
    name: "Test bot",
    kind: "pack",
    rungs: [
      rung(3.0, 108, 0, 0),
      rung(2.2, 97, 15, 0),
      rung(1.4, 87, 30, 0),
      rung(0.9, 75, 38, 0),
      rung(0.4, 69, 45, 0),
      rung(0.35, 68.5, 45, 0.2),
      rung(-0.3, 63, 45, 0.45),
      rung(-1.2, 52, 45, 0.6),
      rung(-1.25, 51, 45, 0.61), // noise: a hair more hesitating, a hair weaker
      rung(-2.0, 20, 45, 0.8),
      rung(-3.1, -50, 45, 0.95),
    ],
  };
}

function rippleLadder() {
  const rung = (theta, rating, blend, delay, hesitate) => ({ theta, rating, blend, temperature: 1, delay, hesitate });
  return {
    name: "Ripple test",
    kind: "ripple",
    rungs: [
      { theta: 3.4, rating: 112, stock: true },
      rung(2.9, 106, 1, 0, 0),
      rung(2.2, 97, 1, 20, 0),
      rung(1.0, 80, 0.34, 24, 0),
      rung(0.5, 70, 0.25, 24, 0),
      rung(-0.2, 64, 0.25, 24, 0.25),
      rung(-1.4, 40, 0.25, 24, 0.47),
      rung(-3.4, -60, 0.25, 24, 0.9),
    ],
  };
}

/** the game's way, in short: the settings drawn straight between the two rungs around a strength */
function strengthAt(ladder, theta) {
  const rungs = ladder.rungs;
  if (theta >= rungs[0].theta) return rungs[0].stock ? { stock: true } : pick(rungs[0]);
  const lastR = rungs[rungs.length - 1];
  if (theta <= lastR.theta) return pick(lastR);
  let i = 0;
  while (i < rungs.length - 2 && theta < rungs[i + 1].theta) i++;
  const a = rungs[i];
  const b = rungs[i + 1];
  if (a.stock) return pick(b);
  const w = a.theta === b.theta ? 0 : (a.theta - theta) / (a.theta - b.theta);
  const mix = (k, d) => Math.round((a[k] + (b[k] - a[k]) * w) * 10 ** d) / 10 ** d;
  const out = { delay: Math.round(mix("delay", 3)), hesitate: mix("hesitate", 2) };
  if (a.blend != null) Object.assign(out, { blend: mix("blend", 2), temperature: mix("temperature", 2) });
  return out;
}
function pick(r) {
  const out = { delay: r.delay, hesitate: r.hesitate || 0 };
  if (r.blend != null) Object.assign(out, { blend: r.blend, temperature: r.temperature });
  return out;
}

const thetas = () => Array.from({ length: 71 }, (_, i) => 3.2 - i * 0.09);
const held = (x) => (x.hesitate || 0) + (x.hold || 0);

// ------------------------------------------------------------------ the steady transform

test("bot-tuning: a ladder is read the way the game measured it", () => {
  const a = T.analyse(packLadder());
  assert.equal(a.dMax, 45);
  assert.equal(a.cap, 60);
  assert.ok(Math.abs(a.slope - (1.4 - 0.4) / 15) < 1e-9, "slope over the last calibrated stretch (20 ticks)");
  // the cost of hesitating never falls as hesitating grows (the noisy rung is evened out)
  for (let i = 1; i < a.curve.length; i++) assert.ok(a.curve[i][1] >= a.curve[i - 1][1]);
  assert.equal(T.costAt(a.curve, 0), 0);
  assert.ok(Math.abs(T.hesitateFor(a.curve, T.costAt(a.curve, 0.5)) - 0.5) < 1e-9);
  // Ripple: delay stops at 24 in its ladder and may now go on to 60; its slope is the blend-1 stretch (delay alone)
  const r = T.analyse(rippleLadder());
  assert.equal(r.dMax, 24);
  assert.equal(r.cap, 60);
  assert.ok(Math.abs(r.slope - (2.9 - 2.2) / 20) < 1e-9);
});

test("bot-tuning: off is the identity, and so is a bot without randomness", () => {
  const l = packLadder();
  for (const th of thetas()) {
    const st = strengthAt(l, th);
    assert.deepEqual(T.steady(st, l, 0), st);
  }
  const calm = { delay: 38, hesitate: 0 };
  assert.equal(T.steady(calm, l, 1), calm);
  assert.deepEqual(T.steady({ stock: true }, l, 1), { stock: true });
  // a ladder it cannot read: nothing traded, but what hesitated at random is held evenly instead
  assert.deepEqual(T.steady({ delay: 45, hesitate: 0.5 }, null, 1), { delay: 45, hesitate: 0, hold: 0.5 });
  assert.deepEqual(T.steady({ delay: 45, hesitate: 0.5 }, null, 0.4), { delay: 45, hesitate: 0.3, hold: 0.2 });
  // Ripple at its sharpest already: nothing to trade
  const sharp = { blend: 1, temperature: 0.25, delay: 10, hesitate: 0 };
  assert.equal(T.steady(sharp, rippleLadder(), 1), sharp);
  const nexto = { beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 };
  assert.deepEqual(T.steadyNexto(nexto, 0), nexto);
  assert.deepEqual(T.steadyNexto({ beta: 1, delay: 0, tickSkip: 8, commit: 0 }, 1), { beta: 1, delay: 0, tickSkip: 8, commit: 0 });
});

test("bot-tuning: steady strengths stay inside what the Python accepts and never get stronger by the model", () => {
  for (const l of [packLadder(), rippleLadder()]) {
    const a = T.analyse(l);
    for (const amount of [0.3, 0.7, 1]) {
      for (const th of thetas()) {
        const st = strengthAt(l, th);
        const out = T.steady(st, l, amount, { pooled: 0.06 });
        if (st.stock) {
          assert.deepEqual(out, st);
          continue;
        }
        assert.ok(Number.isInteger(out.delay) && out.delay >= 0 && out.delay <= 60, `delay ${out.delay}`);
        assert.ok(out.delay >= st.delay, "delay only grows");
        const h = out.hesitate || 0;
        assert.ok(h >= 0 && h <= 0.98 && h <= st.hesitate, "random hesitating only falls");
        assert.ok(held(out) <= st.hesitate + 0.011, "held and random together: at most what it hesitated");
        assert.ok(Math.abs(h - held(out) * (1 - amount)) < 0.011, "of what is left, the setting's share is held evenly");
        if (out.blend != null) {
          assert.ok(out.blend >= 0 && out.blend <= 1 && out.temperature >= 0.25 && out.temperature <= 4);
          assert.ok(out.temperature <= st.temperature, "sharper, never more random");
        }
        // modelled strength: the extra delay is credited at most its measured worth, the sharper sampling at its full
        // estimated gain; holding evenly counts as hesitating (the same share of held windows)
        const k = a.slope || 0.06;
        const gain = out.temperature != null ? T.samplingGain(1 / st.temperature, 1 / out.temperature) : 0;
        const before = T.costAt(a.curve, st.hesitate);
        const after = T.costAt(a.curve, held(out)) + (out.delay - st.delay) * k - gain;
        assert.ok(after >= before - 0.02, `not stronger: ${JSON.stringify(st)} -> ${JSON.stringify(out)}`);
      }
    }
  }
  // Ripple at full steadiness plays (nearly) its best action: temperature at the Python's floor where the room allows
  const rip = T.steady({ blend: 0.6, temperature: 1, delay: 22, hesitate: 0 }, rippleLadder(), 1);
  assert.equal(rip.temperature, 0.25);
  assert.ok(rip.delay > 22 && rip.delay < 40, JSON.stringify(rip));
  const full = T.steady({ blend: 0.6, temperature: 1, delay: 58, hesitate: 0 }, rippleLadder(), 1);
  assert.ok(full.delay <= 60 && full.temperature < 1 && full.temperature > 0.25, "no room: only as sharp as it can pay for");

  for (const beta of [0.5, 0.64, 0.85, 0.99]) {
    for (const delay of [0, 25, 30, 59, 60]) {
      const out = T.steadyNexto({ beta, delay, tickSkip: 13, commit: 0.5 }, 1);
      assert.ok(out.beta >= beta && out.beta <= 1);
      assert.ok(out.delay >= delay && out.delay <= 60 && Number.isInteger(out.delay));
      assert.ok(out.tickSkip >= 4 && out.tickSkip <= 16 && out.commit >= 0 && out.commit <= 1);
      const gain = T.samplingGain(T.nextoK(beta), T.nextoK(out.beta));
      assert.ok((out.delay - delay) * 0.05 >= gain - 1e-9, `paid for: ${beta} d${delay} -> ${JSON.stringify(out)}`);
      if (delay <= 30) assert.equal(out.beta, 1, "with room: its best action every time");
    }
  }
  // the game's Nexto points: from sampled to deterministic for a few ticks of delay
  const n = T.steadyNexto({ beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 }, 1);
  assert.equal(n.beta, 1);
  assert.ok(n.delay > 25 && n.delay <= 40, JSON.stringify(n));
  // the weakest: measured in RocketSim, its best action every time is worth about 25 ticks (at 9 it won 25:4)
  const weakest = T.steadyNexto({ beta: 0.5, delay: 30, tickSkip: 14, commit: 0.5 }, 1);
  assert.equal(weakest.beta, 1);
  assert.ok(weakest.delay >= 50 && weakest.delay <= 60, JSON.stringify(weakest));
  // from beta 0.7 up (nearly every bot of "Professional") nothing on top: those bots play as before
  assert.equal(T.weakNextoTicks(0.7, 1), 0);
  assert.equal(T.steadyNexto({ beta: 0.724, delay: 18, tickSkip: 11, commit: 0.5 }, 1).delay, 24);
  assert.ok(T.steadyNexto({ beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 }, 0.5).beta < 1, "half the setting: half the way");
  // Nexto's beta and inverse temperature are the same thing (agent.py)
  for (const b of [0.1, 0.5, 0.64, 0.9]) assert.ok(Math.abs(T.nextoBeta(T.nextoK(b)) - b) < 1e-9);
  assert.equal(T.nextoK(0.5), 1);
});

test("bot-tuning: monotonic in rating: a better player is never handicapped more", () => {
  for (const l of [packLadder(), rippleLadder()]) {
    let prev = null;
    // from strong to weak
    for (const th of thetas()) {
      const out = T.steady(strengthAt(l, th), l, 1, { pooled: 0.06 });
      if (out.stock) continue;
      if (prev) {
        assert.ok(held(out) >= held(prev), `hesitating at ${th}`);
        assert.ok(out.delay >= prev.delay || held(out) > held(prev), `delay at ${th}`);
      }
      prev = out;
    }
  }
  // steadier with more of the setting
  const l = packLadder();
  const st = strengthAt(l, -0.8);
  const a = T.steady(st, l, 0.3);
  const b = T.steady(st, l, 1);
  assert.ok(b.hesitate <= a.hesitate && a.hesitate <= st.hesitate);
  assert.equal(b.hesitate, 0, "fully steady: nothing random left");
  assert.ok(b.delay >= a.delay);
  // a mid-table bot (a little hesitating) becomes fully steady, without even a hold
  const mid = T.steady({ delay: 45, hesitate: 0.3 }, l, 1);
  assert.equal(mid.hesitate, 0);
  assert.equal(mid.hold, undefined);
});

test("bot-tuning: the game's own ladders, when installed", (t) => {
  const asarFile = path.join(os.homedir(), "Documents", "RL Career Core", "game", "resources", "app.asar.original");
  if (!fs.existsSync(asarFile)) return t.skip("the game is not installed here");
  const asar = require("../installer/asar");
  let data;
  try {
    data = JSON.parse(asar.readFile(asar.readArchive(asarFile), "data/bot-ladders.json").toString("utf8"));
  } catch (e) {
    return t.skip("bot-ladders.json not readable: " + e.message);
  }
  const pooled = T.pooledSlope(data.bots);
  assert.ok(pooled > 0.03 && pooled < 0.12, `pooled slope ${pooled}`);
  for (const [id, l] of Object.entries(data.bots)) {
    const a = T.analyse(l);
    assert.ok(a && a.curve.length > 2, id);
    if (l.kind === "ripple") assert.ok(a.slope > 0.02 && a.slope < 0.06, `${id}: Ripple's own delay slope ${a.slope}`);
    assert.ok(T.nativeLevel(l) > 90, `${id}: its own level`);
    let prev = null;
    for (const th of thetas()) {
      const st = strengthAt(l, th);
      const out = T.steady(st, l, 1, { pooled });
      if (out.stock) continue;
      assert.ok(out.delay >= 0 && out.delay <= 60 && out.hesitate === 0 && held(out) <= Math.min(0.98, st.hesitate) + 0.011, id);
      if (out.temperature != null) assert.ok(out.temperature >= 0.25 && out.temperature <= 1, id);
      if (prev) assert.ok(held(out) >= held(prev) - 0.011, `${id}: hesitating at ${th}`);
      prev = out;
    }
  }
});

// ------------------------------------------------------------------ which bot

test("bot-tuning: native level first picks the bot with the least handicap", () => {
  const bots = [
    { id: "nexto", native: 90 },
    { id: "ripple-1.0", native: 101 },
    { id: "ripple-1.1", native: 112 },
    { id: "galactus", native: 118.6 },
    { id: "fury", native: 98.6 },
  ];
  const nf = (rating, own, teamOnly = false) => T.pickNative(rating, bots, { own, nativeFirst: true, teamOnly });
  assert.equal(nf(70, "ripple-1.1"), "nexto", "a Diamond-ish player: Nexto a little held back, not Ripple held back a lot");
  assert.equal(nf(95, "ripple-1.1"), "fury");
  assert.equal(nf(95, "ripple-1.1", true), "ripple-1.0", "a team-mate: only bots that learned team play");
  assert.equal(nf(100, "ripple-1.1"), "ripple-1.1", "the own bot when it is close enough above");
  assert.equal(nf(108, "galactus"), "galactus");
  assert.equal(nf(108, "galactus", true), "ripple-1.1");
  assert.equal(nf(125, "galactus"), "galactus", "none reaches: the strongest");
  assert.equal(nf(90, null), "nexto");
  // without native first only a bot that may not play is replaced
  assert.equal(T.pickNative(70, bots, { own: "galactus", nativeFirst: false }), "galactus");
  assert.equal(T.pickNative(70, bots, { own: "galactus", nativeFirst: false, teamOnly: true }), "nexto");
  assert.equal(T.pickNative(70, [], { own: "x" }), null);
});

test("bot-tuning: the relay goes in front of the game's command, and only once", () => {
  const toml = [
    "#:schema https://rlbot.org/schemas/agent.json",
    "[settings]",
    'name = "Nexto"',
    'root_dir = "C:/Hub/resources/python"',
    `run_command = ${JSON.stringify('.\\python.exe -c "import base64;exec(base64.b64decode(\'abc\'))"')}`,
    'agent_id = "rlcareer/nexto-s1000"',
    "",
  ].join("\n");
  assert.equal(T.tomlString(toml, "root_dir"), "C:/Hub/resources/python");
  assert.equal(T.tomlString("run_command = 'a \"b\"'", "run_command"), 'a "b"');
  const boot = T.pythonBoot("C:\\Hub\\resources\\python\\python.exe", "C:\\My Path\\relay", "C:\\x\\nexto.bots.json");
  assert.equal(boot.rootDir, "C:\\Hub\\resources\\python");
  const out = T.chainToml(toml, boot);
  assert.equal(out.cmd, '.\\python.exe -c "import base64;exec(base64.b64decode(\'abc\'))"');
  assert.equal(out.cwd, "C:/Hub/resources/python");
  assert.equal(T.tomlString(out.text, "run_command"), boot.command);
  assert.match(out.text, /agent_id = "rlcareer\/nexto-s1000"/, "the rest stays");
  assert.equal(T.chainToml(out.text, boot), null, "never two relays in a row");
  // the command: the relay's folder and the spec reach Python whatever characters they have
  const code = Buffer.from(/b64decode\('([^']+)'\)/.exec(boot.command)[1], "base64").toString("utf8");
  const args = JSON.parse(Buffer.from(/b64decode\('([^']+)'\)\)/.exec(code)[1], "base64").toString("utf8"));
  assert.deepEqual(args, ["C:\\My Path\\relay", "C:\\x\\nexto.bots.json"]);
  assert.match(code, /except Exception/, "if the relay cannot start, the game's command runs as it is");
  assert.equal(T.chatLanguage("game", "de-CH"), "de");
  assert.equal(T.chatLanguage("game", "fr"), "en");
  assert.equal(T.chatLanguage("en", "de"), "en");
});

test("bot-tuning: the relay's boot command starts the game's command through cmd.exe", (t) => {
  if (process.platform !== "win32" || !fs.existsSync(HUB_PYTHON)) return t.skip("needs the hub's Python on Windows");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-boot-"));
  const mark = path.join(dir, "ran.txt");
  const script = path.join(dir, "bot.py");
  fs.writeFileSync(script, `import os\nopen(${JSON.stringify(mark)}, "w").write(os.environ.get("RLBOT_SERVER_PORT", ""))\n`);
  const spec = path.join(dir, "bot.bots.json");
  fs.writeFileSync(spec, JSON.stringify({ v: 1, cmd: `"${HUB_PYTHON}" "${script}"`, cwd: dir, hold: 0, rules: {}, chat: { amount: "off" } }));
  const boot = T.pythonBoot(HUB_PYTHON, path.join(PLUGIN, "relay"), spec);
  execSync(boot.command, { cwd: boot.rootDir, env: { ...process.env, RLBOT_SERVER_PORT: "23299" }, timeout: 60000, stdio: "ignore" });
  const port = fs.readFileSync(mark, "utf8");
  assert.ok(/^\d+$/.test(port) && port !== "23299", `the bot talks to our relay's port, not the server's (${port})`);
});

test("bot-tuning: the relay's Python tests (rules, chat, sockets)", (t) => {
  if (!fs.existsSync(HUB_PYTHON)) return t.skip("the hub's Python is not installed here");
  const r = spawnSync(HUB_PYTHON, ["-B", "-m", "unittest", "discover", "-s", path.join(PLUGIN, "relay"), "-p", "test_*.py"], {
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /OK/);
});

// ------------------------------------------------------------------ chemistry

test("bot-tuning: chemistry is the mean of both views; words; rivals", () => {
  assert.equal(T.chemistry(40, 60), 50);
  assert.equal(T.chemistry(undefined, -30), -15);
  assert.equal(T.chemistry(150, 150), 100);
  assert.deepEqual([80, 30, 0, -30, -80].map(T.chemTier), ["close", "good", "neutral", "tense", "broken"]);
  assert.equal(T.isRival(-40, -45), true);
  assert.equal(T.isRival(-40, -39), false);
  assert.equal(T.isRival(undefined, -80), false);
});

test("bot-tuning: chemistry and condition move a team-mate in small, steady steps", () => {
  const fresh = { mind: 70, fatigue: 0 };
  assert.deepEqual(T.mateEffect({ chem: 0, ...fresh }, 1), { rating: 0, steady: 0 });
  assert.deepEqual(T.mateEffect({ chem: 8, ...fresh }, 1), { rating: 0, steady: 0 }, "a little chemistry does nothing");
  let prev = null;
  for (let chem = -100; chem <= 100; chem += 5) {
    const e = T.mateEffect({ chem, ...fresh }, 1);
    assert.ok(Math.abs(e.rating) <= 3 && Math.abs(e.steady) <= 0.5);
    assert.equal(e.rating * 2, Math.round(e.rating * 2), "half points");
    if (prev) assert.ok(e.rating >= prev.rating && e.steady >= prev.steady, `monotonic at ${chem}`);
    prev = e;
  }
  const good = T.mateEffect({ chem: 80, ...fresh }, 1);
  assert.ok(good.rating > 0 && good.steady > 0, "high chemistry: sharper and steadier");
  const bad = T.mateEffect({ chem: -80, ...fresh }, 1);
  assert.ok(bad.rating < 0 && bad.steady < 0, "low chemistry: later and more erratic");
  const tired = T.mateEffect({ chem: 0, mind: 35, fatigue: 90 }, 1);
  assert.ok(tired.rating < 0 && tired.steady < 0, "a poor mind and heavy legs cost a little");
  assert.deepEqual(T.mateEffect({ chem: 100, mind: 100, fatigue: 0 }, 0), { rating: 0, steady: 0 }, "strength 0 = off");
  const half = T.mateEffect({ chem: 100, ...fresh }, 0.5);
  assert.ok(half.rating > 0 && half.rating < T.mateEffect({ chem: 100, ...fresh }, 1).rating);
});

test("bot-tuning: the manifest is valid", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN, "plugin.json"), "utf8"));
  const { errors } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.equal(raw.defaultEnabled, true);
  const texts = JSON.stringify(raw) + fs.readFileSync(path.join(PLUGIN, "ui.js"), "utf8") + fs.readFileSync(path.join(PLUGIN, "presets-ui.js"), "utf8") + fs.readFileSync(path.join(PLUGIN, "relay", "chat.py"), "utf8");
  assert.ok(!texts.includes("ß"), "Swiss spelling");
  for (const s of raw.settings) {
    assert.ok(s.label && s.label.de && s.label.en, `${s.key}: label in both languages`);
    assert.ok(s.section && s.section.de && s.section.en, `${s.key}: section in both languages`);
  }
  assert.ok(raw.features.length >= 5 && raw.features.length <= 10);
  for (const f of raw.features) assert.ok(f.de && f.en);
});

// ------------------------------------------------------------------ the plugin in a fake game

/** values from the game's sandbox (another realm) as plain data */
const plainOf = (v) => JSON.parse(JSON.stringify(v));

function fakeGame(ladder, opts = {}) {
  const original = {};
  const team = { id: "team", kind: "ripple", name: "Team bot", variant: "v1.0", rungs: [{ theta: 2.5, rating: 101, stock: true }, ...rippleLadder().rungs.slice(1)] };
  const bots = { test: ladder, "ripple-1.0": team };
  const pb = {
    load: () => ({ ladders: { floor: 40, bots } }),
    playerStrength: (player, rating) => ({
      id: "test",
      ladder,
      strength: strengthAt(ladder, (rating - 69) / 8),
      form: strengthAt(ladder, (rating + 10 - 69) / 8),
      worse: strengthAt(ladder, (rating - 20 - 69) / 8),
    }),
    switchStrengths: (player, rating) => [pb.playerStrength(player, rating)],
    strengthOn: (l, rating) => strengthAt(l, (rating - 69) / 8),
    formOn: (l, rating) => strengthAt(l, (rating + 10 - 69) / 8),
    worseOn: (l, rating) => strengthAt(l, (rating - 20 - 69) / 8),
    reaches: (l, rating) => rating <= l.rungs[0].rating + 1,
    switchGroup: (id) => [id],
  };
  Object.assign(original, pb);
  const make = (src, extra = {}) => {
    const sandbox = vm.createContext(extra);
    vm.runInContext(src, sandbox);
    return {
      sandbox,
      run: (c, value) => {
        sandbox.__v = value;
        return vm.runInContext(c, sandbox);
      },
    };
  };
  const league = make(`
    function isPlayerCareer(s) { return s.mode === "player"; }
    function userSideId(s, fx) { return s.userTeamId; }
    function teamById(s, id) { return s.teams.find(function (t) { return t.id === id; }) || null; }
    function lineupFor(s, team, fx) { return team ? team.lineup.slice() : []; }
    function sideLineup(s, fx) { return teamById(s, s.userTeamId).lineup.slice(); }
    function botRating(r, difficulty) { return r; }
    const BOT_SYSTEMS = [{ id: "classic", name: "V1" }, { id: "players", name: "V2" }, { id: "switching", name: "V3" }];
    function botSystemOf(s) { return BOT_SYSTEMS.find(function (b) { return b.id === (s && s.botSystem); }) || BOT_SYSTEMS[2]; }
  `);
  // the engine's exports: the same functions as the league file's top level
  const engine = { botRating: league.run("botRating") };
  // botTomlFor writes a toml the way the game does, when the test gives it a folder
  const writeToml = (slot) => {
    if (!opts.tomlDir) return "toml-" + slot;
    const file = path.join(opts.tomlDir, `bot-${slot}.bot.toml`);
    fs.writeFileSync(file, `[settings]\nname = "Test"\nroot_dir = "C:/Hub/python"\nrun_command = ${JSON.stringify(`.\\python.exe hub_bot.py ${slot}`)}\nagent_id = "rlcareer/${slot}"\n`);
    return file;
  };
  const main = make(
    `
    var machine = ${JSON.stringify(opts.python ? { python: { exe: opts.python } } : null)};
    var state = {
      mode: "player", userPlayerId: 1, userTeamId: 10, pendingMatch: 5, currentDate: "2027-01-10",
      fixtures: [{ id: 5, homeId: 10, awayId: 20 }],
      teams: [{ id: 10, lineup: [1, 2, 3] }, { id: 20, lineup: [4, 5, 6] }],
      players: [
        { id: 1, name: "Me", teamId: 10, rating: 70, form: 0 },
        { id: 2, name: "Pal", teamId: 10, rating: 60, form: 0 },
        { id: 3, name: "Grump", teamId: 10, rating: 60, form: 0 },
        { id: 4, name: "Nemesis", teamId: 20, rating: 60, form: 0 },
        { id: 5, name: "Opp B", teamId: 20, rating: 60, form: 0 },
        { id: 6, name: "Opp C", teamId: 20, rating: 60, form: 0 }
      ]
    };
    var calls = [];
    function botReady(ladder) { return true; }
    function strengthForRating(r, x) { return { beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 }; }
    function botTomlFor(player, points, difficulty, slot) {
      var pb = require("./setup/player-bots");
      var rating = engine.botRating(player.rating + (Number(points) || 0), difficulty);
      calls.push({ name: player.name, points: rating - player.rating, slot: slot, system: difficulty && difficulty.botSystem, own: pb.playerStrength(player, rating), standIn: pb.strengthOn(pb.load().ladders.bots.test, rating), nexto: strengthForRating(rating, 0) });
      return writeToml(slot);
    }
    function botCarFor(player, team, points, club, isHome, difficulty, seat) {
      return { type: "rlbot", team: team, name: player.name, pid: player.id, points: points, seat: seat || 0, botToml: botTomlFor(player, points, difficulty, "t" + team + "s" + (seat || 0)) };
    }
  `,
    { require: (p) => (p === "./setup/player-bots" ? pb : null), engine, writeToml }
  );
  return { league, main, pb, original, engine };
}

function start(game, settings = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-"));
  const builtin = path.join(base, "builtin");
  fs.cpSync(PLUGIN, path.join(builtin, "bot-tuning"), { recursive: true });
  const logger = new Logger({ console: false });
  const kernel = new Kernel({
    coreVersion: "0.1.0",
    gameVersion: "0.2.0-beta.38",
    dataDir: path.join(base, "data"),
    logger,
    pluginDirs: [{ path: builtin, source: "builtin" }],
  });
  new GameAdapter({ kernel, scopes: { main: game.main.run, league: game.league.run }, engine: game.engine, logger: logger.child("game") }).attach();
  kernel.start();
  for (const [k, v] of Object.entries(settings)) kernel.settings.set("bot-tuning", k, v);
  return kernel;
}

// the steady transform on its own: the bot picks and the strength left to the game
const GAME_PICKS = { nativeFirst: false, teamBots: false, dayForm: "off", strengthOpponents: 0 };

test("bot-tuning: the player-bots module is wrapped while the plugin runs, and given back on stop", async () => {
  const game = fakeGame(packLadder());
  const originalBotToml = game.main.run("botTomlFor");
  const originalBotRating = game.engine.botRating;
  const kernel = start(game, GAME_PICKS);
  assert.equal(kernel.plugins.get("bot-tuning").status, "active", "on by default");
  for (const name of ["playerStrength", "switchStrengths", "strengthOn", "formOn", "worseOn"]) {
    assert.notEqual(game.pb[name], game.original[name], `${name} wrapped`);
  }
  // outside a bot being built (the game's screens): untouched
  assert.equal(game.engine.botRating(61.5, {}), 61.5);
  const plain = game.pb.playerStrength({ name: "x" }, 52);
  assert.deepEqual(plain, game.original.playerStrength({ name: "x" }, 52));

  // relations: Pal and the user get on; Grump and the user do not; the user and Nemesis are rivals
  const c = kernel.career;
  c.relate(2, 1, 70, "test");
  c.relate(1, 2, 60, "test");
  c.relate(3, 1, -70, "test");
  c.relate(1, 3, -50, "test");
  c.relate(1, 4, -60, "test");
  c.relate(4, 1, -55, "test");

  const run = (code) => game.main.run(code);
  run("calls.length = 0");
  run(`botTomlFor(state.players[1], 0, {}, "t0s0")`); // Pal
  run(`botTomlFor(state.players[2], 0, {}, "t0s1")`); // Grump
  run(`botTomlFor(state.players[4], 0, {}, "t1s1")`); // Opp B, on the rival's team
  run(`botTomlFor(state.players[3], 0, {}, "t1s0")`); // the rival
  const calls = run("calls");
  const by = Object.fromEntries(calls.map((x) => [x.name, x]));
  assert.ok(by.Pal.points > 0, "good chemistry: sharper");
  assert.ok(by.Grump.points < 0, "bad chemistry: later");
  assert.equal(by["Opp B"].points, 0);
  assert.equal(by.Nemesis.points, T.RIVAL_POINTS);
  const raw = (name) => game.original.playerStrength(null, 60 + by[name].points).strength;
  // no relay here (no Python in the fake game): what would be held evenly hesitates as the game does, so the
  // strength stays honest
  assert.ok(by.Pal.own.strength.hesitate < raw("Pal").hesitate, "steadier than the game's");
  assert.equal(by.Pal.own.strength.hold, undefined);
  assert.ok(by.Pal.own.strength.delay > raw("Pal").delay);
  assert.ok(by.Pal.standIn.hesitate < raw("Pal").hesitate, "the Ripple stand-in too");
  assert.ok(by.Pal.nexto.beta === 1 && by.Pal.nexto.delay > 25, "and Nexto: its best action, a little later");
  assert.ok(by.Grump.own.strength.hesitate <= raw("Grump").hesitate);
  assert.ok(by.Grump.own.strength.hesitate > by.Pal.own.strength.hesitate, "low chemistry keeps more of the randomness");
  assert.ok(by.Nemesis.own.strength.hesitate <= raw("Nemesis").hesitate);

  // one log line for the match
  await new Promise((r) => setTimeout(r, 10));
  const last = await kernel.invoke("bot-tuning", "last");
  assert.equal(last.length, 4);
  assert.match(last.join("|"), /Pal \(t0s0\): chem \+65; \+\d(\.5)? pts; Test bot d45 h\d+ -> d\d+.*stand-in Test bot .*Nexto n0\.64 d25 k13 -> n1 d\d+ k13/);

  // the window's panel (before the match: the game locks plugin actions while one is pending)
  game.main.run("state.pendingMatch = null");
  const pv = await kernel.invoke("bot-tuning", "preview", { fixtureId: 5 });
  assert.equal(pv.show, true);
  assert.deepEqual(plainOf(pv.mates.map((m) => [m.name, m.tier])), [["Pal", "close"], ["Grump", "broken"]]);
  assert.deepEqual(plainOf(pv.rival), { id: 4, name: "Nemesis" });

  // switched off: the game's values
  kernel.settings.set("bot-tuning", "consistent", false);
  kernel.settings.set("bot-tuning", "chemistry", false);
  kernel.settings.set("bot-tuning", "rival", false);
  run("calls.length = 0");
  run(`botTomlFor(state.players[1], 0, {}, "t0s0")`);
  const off = run("calls")[0];
  assert.equal(off.points, 0);
  assert.deepEqual(plainOf(off.own), plainOf(game.original.playerStrength(null, 60)));
  assert.deepEqual(plainOf(off.nexto), { beta: 0.64, delay: 25, tickSkip: 13, commit: 0.5 });

  kernel.stop();
  for (const name of ["playerStrength", "switchStrengths", "strengthOn", "formOn", "worseOn"]) {
    assert.equal(game.pb[name], game.original[name], `${name} given back`);
  }
  assert.equal(game.main.run("botTomlFor"), originalBotToml, "the game's botTomlFor is back");
  assert.equal(game.engine.botRating, originalBotRating, "and its botRating");
  assert.equal(game.league.run("botRating"), originalBotRating);
});

test("bot-tuning: a manager career only gets steadier bots, no chemistry", () => {
  const game = fakeGame(packLadder());
  game.main.run(`state.mode = "manager"; state.userPlayerId = null;`);
  const kernel = start(game, GAME_PICKS);
  game.main.run(`botTomlFor(state.players[1], 0, {}, "t0s0")`);
  const call = game.main.run("calls")[0];
  assert.equal(call.points, 0);
  assert.ok(call.own.strength.hesitate < game.original.playerStrength(null, 60).strength.hesitate);
  kernel.stop();
});

test("bot-tuning: co-op: a ranked match together has no strength settings, a career match lifts the AI team-mate to the opponents' steps", () => {
  const game = fakeGame(packLadder());
  const kernel = start(game, { chemistry: false, rival: false, dayForm: "off", nativeFirst: false, teamBots: false });
  const points = (diff, i, slot) => game.main.run(`calls.length = 0; botTomlFor(state.players[${i}], 0, ${JSON.stringify(diff)}, "${slot}"); calls[0].points`);
  // the defaults (team-mates 0, opponents +3) in the user's own match
  assert.equal(points({}, 1, "t0s0"), 0);
  assert.equal(points({}, 3, "t1s0"), 3);
  // a ranked match together: no fixture of the career is pending, only the mark says what it is
  game.main.run("state.pendingMatch = null");
  assert.equal(points({}, 3, "t1s0"), 3, "without the mark it looked like a career match");
  assert.equal(points({ rlcRanked: true }, 3, "t1s0"), 0, "the MMR decides alone");
  assert.equal(points({ rlcRanked: true }, 1, "t0s0"), 0);
  game.main.run("state.pendingMatch = 5");
  // a career match with a friend: the one AI beside two people
  assert.equal(points({ rlcCoop: true }, 1, "t0s0"), 3);
  assert.equal(points({ rlcCoop: true }, 3, "t1s0"), 3);
  kernel.settings.set("bot-tuning", "strengthMates", 5);
  assert.equal(points({ rlcCoop: true }, 1, "t0s0"), 5, "more of its own stays");
  kernel.settings.set("bot-tuning", "strengthMates", 0);
  kernel.settings.set("bot-tuning", "coopMates", false);
  assert.equal(points({ rlcCoop: true }, 1, "t0s0"), 0, "the setting off: as before");
  kernel.stop();
});

test("bot-tuning: one bot per player, native level first, team players as team-mates, strength offsets", () => {
  const game = fakeGame(packLadder());
  const kernel = start(game, { chemistry: false, rival: false, strengthMates: 3, strengthOpponents: -2, dayForm: "off" });
  const run = (code) => game.main.run(code);
  // Pal (60 + 3): the own bot (native 108) would be held back a lot; Nexto (90) is closest above
  run(`botTomlFor(state.players[1], 0, { botSystem: "switching" }, "t0s0")`);
  // a strong opponent (94 - 2): Nexto does not reach; the Ripple 1.0 ladder (101) is closest above, the own bot (108)
  // 16 points too far
  run(`state.players[4].rating = 94; botTomlFor(state.players[4], 0, { botSystem: "switching" }, "t1s1")`);
  // a strong team-mate (100): the own bot is close enough, but it did not learn team play
  run(`state.players[2].rating = 97; botTomlFor(state.players[2], 0, {}, "t0s1")`);
  const [pal, opp, mate] = plainOf(run("calls"));
  assert.equal(pal.system, "players", "no switching at every kickoff");
  assert.equal(pal.points, 3, "team-mates' strength");
  assert.equal(pal.own, null, "Nexto: main.js falls back to it");
  assert.equal(opp.points, -2, "opponents' strength");
  assert.equal(opp.own.id, "ripple-1.0");
  assert.equal(opp.own.ladder.name, "Team bot", "played on its own ladder");
  assert.equal(mate.own.id, "ripple-1.0", "a team-mate gets a bot that learned team play");
  kernel.settings.set("bot-tuning", "oneBot", false);
  kernel.settings.set("bot-tuning", "nativeFirst", false);
  kernel.settings.set("bot-tuning", "teamBots", false);
  kernel.settings.set("bot-tuning", "lightBots", "off"); // light bots keep one bot per player too
  run("calls.length = 0");
  run(`botTomlFor(state.players[4], 0, { botSystem: "switching" }, "t1s1")`);
  const free = plainOf(run("calls"))[0];
  assert.equal(free.system, "switching");
  assert.equal(free.own.id, "test", "the game's pick");
  kernel.stop();
});

test("bot-tuning: the toml the game writes is chained through our relay, with a spec next to it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-toml-"));
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const kernel = start(game, { chatLanguage: "de", chatAmount: "few", yieldWhen: "early", passHelp: false, chemistry: false, rival: false });
  const file = game.main.run(`botTomlFor(state.players[1], 0, {}, "t0s0")`);
  const text = fs.readFileSync(file, "utf8");
  assert.match(T.tomlString(text, "run_command"), /^\.\\python\.exe -c ".*#bots_relay"$/);
  assert.equal(T.tomlString(text, "root_dir"), path.dirname(process.execPath).replace(/\\/g, "/"));
  assert.match(text, /agent_id = "rlcareer\/t0s0"/);
  const spec = JSON.parse(fs.readFileSync(file.replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
  assert.equal(spec.cmd, ".\\python.exe hub_bot.py t0s0");
  assert.equal(spec.cwd, "C:/Hub/python");
  assert.deepEqual(spec.chat, { amount: "few", lang: "de", opponents: false, where: "game", box: null, ranked: false, tier: 19 }, "no BakkesMod plugin: RLBot's text (not ranked: no banter)");
  // with our BakkesMod plugin: its link folder goes to the relay, for the lines in Rocket League's own chat
  const specOf = () => JSON.parse(fs.readFileSync(game.main.run(`botTomlFor(state.players[1], 0, {}, "t0s0")`).replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
  kernel.services.provide("bm-plugin", "car-presets", { linkDir: () => "C:/BM/data/rlcareercore" });
  assert.equal(specOf().chat.box, "C:/BM/data/rlcareercore");
  kernel.settings.set("bot-tuning", "chatWhere", "rlbot");
  assert.deepEqual([specOf().chat.where, specOf().chat.box], ["rlbot", null], "RLBot's text when chosen");
  assert.equal(spec.rules.yieldWhen, "early");
  assert.equal(spec.rules.passHelp, false);
  assert.equal(spec.rules.noBump, true);
  assert.ok(spec.hold >= 0 && spec.hold < 1);
  assert.equal(spec.timeline, undefined);
  const token = "c".repeat(32);
  game.main.run(`Object.assign(state.fixtures[0], {rlcRanked:{timeline:"${token}"}, lineups:{20:[4,5]}})`);
  const opponent = game.main.run(`botTomlFor(state.players[3], 0, {}, "t1s0")`);
  const observer = JSON.parse(fs.readFileSync(opponent.replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
  assert.equal(observer.timeline, path.join(os.tmpdir(), "boosthub-" + token + ".json"));
  assert.equal(specOf().timeline, undefined);
  kernel.stop();
});

test("bot-tuning: the team-mates' quick chat follows the setting in tournaments too (Jalon: silent bots at \"A lot\")", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-chat-"));
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const kernel = start(game, { chatAmount: "many", chatOpponents: true, chemistry: false, rival: false });
  kernel.services.provide("bm-plugin", "car-presets", { linkDir: () => "C:/BM/data/rlcareercore" });
  const spec = () => JSON.parse(fs.readFileSync(game.main.run(`botTomlFor(state.players[1], 0, {}, "t0s0")`).replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
  const chat = () => {
    const c = spec().chat;
    return [c.amount, c.opponents, c.box, c.ranked];
  };
  const talks = ["many", true, "C:/BM/data/rlcareercore", false];
  const silent = ["off", false, null, false];
  // every event of a club career is one of these
  for (const kind of ["open", "major", "lcq", "worlds", "ewc", "qualifier"]) {
    game.main.run(`state.events = [{ id: 77, kind: "${kind}" }]; state.fixtures[0].eventId = 77`);
    assert.deepEqual(chat(), talks, kind);
    kernel.settings.set("bot-tuning", "chatPro", false);
    assert.deepEqual(chat(), silent, `${kind}, switched off there`);
    kernel.settings.set("bot-tuning", "chatPro", true);
  }
  // a big Road to Pro cup: the lines come, the user's Quick Chat box and the banter stay out
  game.main.run(`state.events = []; Object.assign(state.fixtures[0], { rlcRoadCup: { tier: "S", timeline: "${"d".repeat(32)}" }, lineups: { 20: [4, 5] } })`);
  assert.deepEqual(chat(), talks);
  assert.equal(spec().quick, undefined);
  // off is off everywhere
  kernel.settings.set("bot-tuning", "chatAmount", "off");
  assert.equal(chat()[0], "off");
  kernel.stop();
});

// ------------------------------------------------------------------ light bots

test("bot-tuning: light bots: the setting wins, auto goes by the PC and the menu's performance mode", () => {
  assert.equal(T.lightLevel("off", { threads: 2, memGB: 4 }), "off");
  assert.equal(T.lightLevel("lightest", { threads: 32, memGB: 64 }), "lightest");
  assert.equal(T.lightLevel("auto", { threads: 20, memGB: 31 }), "off", "a strong PC: as before");
  assert.equal(T.lightLevel("auto", { threads: 20, memGB: 31, menuLite: true }), "light", "the menu's performance mode");
  assert.equal(T.lightLevel("auto", { threads: 8, memGB: 16 }), "light");
  assert.equal(T.lightLevel("auto", { threads: 12, memGB: 12 }), "light", "little memory");
  assert.equal(T.lightLevel("auto", { threads: 4, memGB: 16 }), "lightest", "four threads");
  assert.equal(T.lightLevel("auto", { threads: 16, memGB: 8 }), "lightest", "8 GB");
  assert.equal(T.lightLevel("auto", {}), "off", "nothing known: as before");
  assert.equal(T.lightLevel(undefined, { threads: 4 }), "lightest", "no setting is auto");
  // more of the PC never makes the bots heavier... less never lighter
  const order = ["off", ...T.LIGHT_LEVELS.slice(1)];
  for (const memGB of [4, 8, 12, 16, 32]) {
    let prev = 3;
    for (const threads of [2, 4, 6, 8, 12, 16, 32]) {
      const at = order.indexOf(T.lightLevel("auto", { threads, memGB }));
      assert.ok(at <= prev, `${threads} threads, ${memGB} GB`);
      prev = at;
    }
  }
});

test("bot-tuning: light bots: our relay in front of every bot, the level in its spec, one bot per player", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-light-"));
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  // everything the relay does otherwise is off: only light bots puts it there
  const nothing = { consistent: false, noBump: false, yieldBall: false, boostDiscipline: false, passHelp: false, teamwork: false, chatAmount: "off", oneBot: false, chemistry: false, rival: false, dayForm: "off", humanBots: false };
  const kernel = start(game, { ...nothing, lightBots: "off" });
  const build = () => {
    const file = game.main.run(`botTomlFor(state.players[4], 0, { botSystem: "switching" }, "t1s1")`);
    const specFile = file.replace(/\.bot\.toml$/, ".bots.json");
    const chained = T.tomlString(fs.readFileSync(file, "utf8"), "run_command").includes(T.RELAY_MARK);
    const spec = chained ? JSON.parse(fs.readFileSync(specFile, "utf8")) : null;
    const call = plainOf(game.main.run("calls")).pop();
    return { chained, spec, system: call.system };
  };
  const off = build();
  assert.equal(off.chained, false, "off and nothing else: the bot as the game makes it");
  assert.equal(off.system, "switching");
  kernel.settings.set("bot-tuning", "lightBots", "lightest");
  const lightest = build();
  assert.equal(lightest.chained, true, "light bots: our relay in front");
  assert.deepEqual(lightest.spec.perf, { level: "lightest", label: "Opp B (t1s1)" });
  assert.equal(lightest.system, "players", "no idle bots of a switching group in memory");
  kernel.settings.set("bot-tuning", "lightBots", "light");
  assert.equal(build().spec.perf.level, "light");
  // auto with the menu's performance mode: at least light, whatever the PC
  kernel.settings.set("bot-tuning", "lightBots", "auto");
  kernel.settings.set("core", "lite", true);
  assert.ok(["light", "lightest"].includes(build().spec.perf.level));
  kernel.stop();
});

test("bot-tuning: light bots: a plugin reads a core setting, and has no way to change it", () => {
  const game = fakeGame(packLadder());
  const kernel = start(game);
  const ctx = kernel.createContext(kernel.plugins.records.get("bot-tuning"));
  assert.equal(ctx.settings.core("lite"), false, "the menu's performance mode, off by default");
  kernel.settings.set("core", "lite", true);
  assert.equal(ctx.settings.core("lite"), true);
  assert.equal(ctx.settings.set.length, 3, "set is the plugin's own (key, value, state): no owner to name");
  assert.throws(() => ctx.settings.set("lite", false), "the core's key is not one of the plugin's");
  kernel.stop();
});

// ------------------------------------------------------------------ the form of the day

// the game's bot scale (data/bot-ladders.json "scale": rating -> theta), as of 0.2.0-beta.38
const BOT_SCALE = [[40, -1.3998], [50, -1.2108], [60, -0.7364], [68, 0.2426], [75, 1.0486], [82, 1.0645], [90, 1.7028], [112, 3.38]];

test("bot-tuning: the form of the day is fixed per match and player, mostly small, sometimes a bad or a great day", () => {
  assert.equal(T.dayForm("5:2", {}, "normal"), T.dayForm("5:2", {}, "normal"), "the same match, the same form");
  assert.equal(T.dayForm("5:2", {}, "off"), 0);
  const n = 4000;
  const list = [];
  for (let i = 0; i < n; i++) list.push(T.dayForm(`m${i}:7`, { mind: 70, fatigue: 20 }, "normal"));
  const mean = list.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const bad = list.filter((f) => T.formWord(f) === "bad day").length / n;
  const great = list.filter((f) => T.formWord(f) === "great day").length / n;
  assert.ok(Math.abs(mean) < 0.03, `about even on average (${mean})`);
  assert.ok(sd > 0.12 && sd < 0.25, `a few points either way (${sd})`);
  assert.ok(bad > 0.03 && bad < 0.12, `bad days now and then (${bad})`);
  assert.ok(great > 0.02 && great < 0.1, `great days now and then (${great})`);
  assert.ok(list.every((f) => Math.abs(f) <= T.FORM.max), "never more than the cap");
  // the head and the legs
  const avg = (cond) => {
    let s = 0;
    for (let i = 0; i < 500; i++) s += T.dayForm(`c${i}`, cond, "normal");
    return s / 500;
  };
  assert.ok(avg({ mind: 90, fatigue: 10 }) > avg({ mind: 70, fatigue: 10 }) + 0.05, "a clear head helps");
  assert.ok(avg({ mind: 70, fatigue: 95 }) < avg({ mind: 70, fatigue: 10 }) - 0.1, "heavy legs cost");
  // the setting scales it
  const spread = (k) => Math.max(...[...Array(300).keys()].map((i) => Math.abs(T.dayForm(`s${i}`, {}, k))));
  assert.ok(spread("light") < spread("normal") && spread("normal") < spread("strong"));
});

test("bot-tuning: the form moves a bot along the ladder's own strength, inside the scale", () => {
  // where the scale is steep, a little; where it is level (75-82), a lot of rating for the same strength
  const steep = T.withForm(65, 0.14, BOT_SCALE) - 65;
  const level = T.withForm(78, 0.14, BOT_SCALE) - 78;
  assert.ok(steep > 0.5 && steep < 3, `${steep}`);
  assert.ok(level > steep, "the same strength is more rating where the scale is level");
  for (const r of [40, 55, 70, 78, 85, 100, 112]) {
    for (const f of [-0.7, -0.2, 0.2, 0.7]) {
      const out = T.withForm(r, f, BOT_SCALE);
      assert.ok(out >= 40 && out <= 112, "inside the scale");
      if (f > 0) assert.ok(out >= r);
      else assert.ok(out <= r);
      // the strength moved is the form (unless an end of the scale stopped it)
      if (out > 40 && out < 112) assert.ok(Math.abs(T.thetaOn(BOT_SCALE, out) - T.thetaOn(BOT_SCALE, r) - f) < 1e-3);
    }
  }
  assert.equal(T.withForm(70, 0, BOT_SCALE), 70);
  assert.equal(T.withForm(70, 0.25, null), 70 + 0.25 * T.FORM_POINTS, "no scale at hand: bot-scale points");
  assert.ok(Math.abs(T.ratingOn(BOT_SCALE, T.thetaOn(BOT_SCALE, 86.5)) - 86.5) < 1e-9);
});

test("bot-tuning: every bot plays its form all match, it is in the log, a ranked match brings its own", async () => {
  const game = fakeGame(packLadder());
  const kernel = start(game, { nativeFirst: false, teamBots: false, chemistry: false, rival: false, dayForm: "strong", strengthOpponents: 0 });
  const run = (code) => game.main.run(code);
  run(`botTomlFor(state.players[1], 0, {}, "t0s0"); botTomlFor(state.players[4], 0, {}, "t1s1"); botTomlFor(state.players[5], 0, {}, "t1s2")`);
  // the next kickoff / game of the series: the bots are built again
  run(`botTomlFor(state.players[1], 0, {}, "t0s0"); botTomlFor(state.players[4], 0, {}, "t1s1"); botTomlFor(state.players[5], 0, {}, "t1s2")`);
  const calls = plainOf(run("calls"));
  const first = calls.slice(0, 3).map((c) => c.points);
  assert.deepEqual(calls.slice(3).map((c) => c.points), first, "constant within the match");
  assert.ok(first.some((x) => x !== 0), "a form at all");
  assert.equal(new Set(first).size, 3, "each bot its own");
  for (const [i, pid] of [[0, 2], [1, 5], [2, 6]]) {
    assert.ok(Math.abs(first[i] - T.dayForm(`5:${pid}`, { mind: 70, fatigue: 0 }, "strong") * T.FORM_POINTS) < 0.01);
  }
  await new Promise((r) => setTimeout(r, 10));
  const last = await kernel.invoke("bot-tuning", "last");
  assert.match(last.join("|"), /Pal \(t0s0\): form [+-]\d\.\d\d/);
  // a new match: a new form
  run(`calls.length = 0; state.fixtures.push({ id: 6, homeId: 10, awayId: 20 }); state.pendingMatch = 6; botTomlFor(state.players[1], 0, {}, "t0s0")`);
  assert.notEqual(plainOf(run("calls"))[0].points, first[0]);
  // ranked (plugin "ranked") rolls its own form into the points it hands over: nothing on top
  run(`calls.length = 0; state.fixtures[1].rlcRanked = { id: "rk1" }; botTomlFor(state.players[1], 0, {}, "t0s0")`);
  assert.equal(plainOf(run("calls"))[0].points, 0);
  kernel.stop();
});

test("bot-tuning: the strength settings move a bot the same at every level; opponents +3 by default, not in ranked or a watched match", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN, "plugin.json"), "utf8"));
  assert.equal(raw.settings.find((s) => s.key === "strengthOpponents").default, 3, "matches a real challenge out of the box");
  assert.equal(raw.settings.find((s) => s.key === "strengthMates").default, 0);
  // along the ladders' own strength: STEP_THETA a step, where the scale is steep and where it is level alike
  for (const r of [55, 63, 70, 74.5, 77, 80, 95]) {
    for (const steps of [-3, 3]) {
      const out = T.withSteps(r, steps, BOT_SCALE);
      assert.ok(Math.abs(T.thetaOn(BOT_SCALE, out) - T.thetaOn(BOT_SCALE, r) - steps * T.STEP_THETA) < 1e-3, `${r} ${steps}`);
    }
  }
  // the old bot-scale points did next to nothing between 75 and 82 (0.016 theta for the whole stretch)
  assert.ok(T.thetaOn(BOT_SCALE, 77 + 3) - T.thetaOn(BOT_SCALE, 77) < 0.01);
  assert.ok(T.withSteps(77, 3, BOT_SCALE) > 82, "3 steps there: out of the level stretch");
  assert.ok(Math.abs(T.withSteps(64, 1, BOT_SCALE) - 65) < 0.05, "where the scale is steep, a step is about a point, as before");
  assert.equal(T.withSteps(70, 0, BOT_SCALE), 70);
  assert.equal(T.withSteps(70, 3, null), 73, "no scale at hand: bot-scale points");
  assert.equal(T.withSteps(111, 3, BOT_SCALE), 112, "inside the scale's ends");
  assert.equal(T.withSteps(45, -3, BOT_SCALE), 40);

  const game = fakeGame(packLadder());
  const load = game.pb.load;
  game.pb.load = () => {
    const d = load();
    d.ladders.scale = BOT_SCALE;
    return d;
  };
  const kernel = start(game, { chemistry: false, rival: false, dayForm: "off" }); // the strengths as they come
  const run = (code) => game.main.run(code);
  const opp = () => {
    run(`calls.length = 0; botTomlFor(state.players[4], 0, {}, "t1s1")`);
    return plainOf(run("calls"))[0].points;
  };
  run(`botTomlFor(state.players[1], 0, {}, "t0s0")`);
  assert.equal(plainOf(run("calls"))[0].points, 0, "team-mates: the game's strength");
  assert.ok(Math.abs(opp() - (T.withSteps(60, 3, BOT_SCALE) - 60)) < 0.01, "opponents: 3 steps up the ladder");
  // a ranked match: the MMR decides; a match of two other clubs the user watches: neither side
  run(`state.fixtures[0].rlcRanked = { id: "rk1" }`);
  assert.equal(opp(), 0, "not in ranked");
  run(`delete state.fixtures[0].rlcRanked; state.fixtures[0].spectating = true`);
  assert.equal(opp(), 0, "not in a watched match");
  run(`delete state.fixtures[0].spectating`);
  kernel.settings.set("bot-tuning", "strengthOpponents", 0);
  assert.equal(opp(), 0, "0: exactly the game's strength");
  kernel.stop();
});

test("bot-tuning: weaker bots like weaker people: below Champion the relay shapes them, no pauses, the strength lifted", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-human-"));
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const nothing = { consistent: false, noBump: false, yieldBall: false, boostDiscipline: false, passHelp: false, teamwork: false, chatAmount: "off", oneBot: false, chemistry: false, rival: false, dayForm: "off", lightBots: "off" };
  const kernel = start(game, { ...nothing, humanBots: true });
  // a weak player (the shaping is for bots up to Gold III; the fake career's players stand higher)
  game.main.run("state.players[4].rating = 30");
  const build = () => {
    const file = game.main.run(`botTomlFor(state.players[4], 0, { botSystem: "players" }, "t1s1")`);
    const specFile = file.replace(/\.bot\.toml$/, ".bots.json");
    const chained = T.tomlString(fs.readFileSync(file, "utf8"), "run_command").includes(T.RELAY_MARK);
    return chained ? JSON.parse(fs.readFileSync(specFile, "utf8")) : null;
  };
  const spec = build();
  assert.ok(spec, "the relay is in front");
  const rank = spec.human ? spec.human.rank : null;
  assert.ok(rank != null, "a weak bot is shaped (the fake career is far below Champion)");
  // the fake career's players are weak on the game's scale: their bots get a rank below Champion, shaped like people
  if (rank != null) {
    assert.ok(rank >= 0 && rank < 9, `a rank up to Gold III (from Platinum up the bots play as they are): ${rank}`);
    assert.equal(spec.hold, 0, "no pauses of our own while shaped");
    assert.ok(Number.isFinite(spec.human.own), "the relay knows how late the bot sees the play already");
  }
  // a bot of the career's "Professional" players (Platinum and up): plays as it is (the owner: "they were dumb")
  game.main.run("state.players[4].rating = 90");
  const strong = build();
  assert.ok(!strong || !strong.human, `from Platinum up: no shaping (${strong && JSON.stringify(strong.human)})`);
  game.main.run("state.players[4].rating = 30");
  kernel.settings.set("bot-tuning", "humanBots", false);
  const off = build();
  assert.ok(!off || !off.human, "off: no shaping");
  kernel.stop();
});

test("bot-tuning: no cliff at Platinum: a weak Nexto is not given its rank's reaction on top of its own delay", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-bt-cliff-"));
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const load = game.pb.load;
  game.pb.load = () => {
    const d = load();
    d.ladders.scale = BOT_SCALE;
    return d;
  };
  const kernel = start(game, { chemistry: false, rival: false, dayForm: "off", strengthOpponents: 0, lightBots: "off" });
  game.main.run("state.players[4].rating = 45");
  const file = game.main.run(`calls.length = 0; botTomlFor(state.players[4], 0, { botSystem: "players" }, "t1s1")`);
  const spec = JSON.parse(fs.readFileSync(file.replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
  assert.ok(spec.human && spec.human.rank < 9, "still shaped like its rank");
  assert.ok(spec.human.own > 0, `its own delay goes along: ${JSON.stringify(spec.human)}`);
  kernel.stop();
});

test("bot-tuning: Rocket League's own bots for the lower ranks: below the chosen rank a car becomes the game's bot of its rank", () => {
  const game = fakeGame(packLadder());
  const kernel = start(game, { rlBots: "off" });
  const car = (points) => game.main.run(`botCarFor({ id: 9, name: "Low", rating: 0 }, 1, ${points}, null, false, { id: "professional" }, 0)`);
  assert.equal(car(30).type, "rlbot", "off: the hub's bot");
  kernel.settings.set("bot-tuning", "rlBots", "diamond");
  const low = car(30);
  assert.equal(low.type, "psyonix");
  assert.equal(low.name, "Low");
  assert.equal(low.team, 1);
  assert.ok(["Beginner", "Rookie", "Pro", "AllStar"].includes(low.skill));
  assert.equal(car(110).type, "rlbot", "a strong bot stays the hub's");
  kernel.settings.set("bot-tuning", "rlBots", "gold");
  assert.equal(car(70).type, "rlbot", "below Gold only");
  kernel.stop();
});

test("bot-tuning: community bots: an installed one plays the middle ranks, with its own bot.toml; Rocket League's bots keep the lower ranks", () => {
  const game = fakeGame(packLadder());
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-cb-"));
  const before = process.env.APPDATA;
  process.env.APPDATA = appData; // the plugin's folder for them (no Electron in the test)
  const kernel = start(game, { rlBots: "off" });
  try {
    game.main.run(`machine = { python: { exe: ${JSON.stringify(process.execPath)} } }`);
    const car = (points, size) => {
      game.main.run(`fixtures = [{ id: 5, teamSize: ${size} }]; state.pendingMatch = 5;`);
      return game.main.run(`botCarFor({ id: 9, name: "Mid", rating: 0 }, 1, ${points}, null, false, { id: "professional" }, 0)`);
    };
    const dir = path.join(appData, "rl-career-hub", "rlbot", "boosthub-community");
    // nothing installed: the game's bot
    const none = game.main.run(`botCarFor({ id: 9, name: "Mid", rating: 0 }, 1, 70, null, false, { id: "professional" }, 0)`);
    assert.ok(!none.community);
    // Kamael installed (its files and its packages)
    fs.mkdirSync(path.join(dir, "kamael"), { recursive: true });
    fs.writeFileSync(path.join(dir, "kamael", "boosthub-source.json"), "{}");
    fs.mkdirSync(path.join(dir, "kamael.deps"), { recursive: true });
    fs.writeFileSync(path.join(dir, "kamael.deps", "boosthub-deps.json"), "{}");
    // a strength around Platinum / Diamond: Kamael, whatever the exact rank (the scale decides)
    let k = null;
    for (let p = 40; p <= 160 && !k; p += 5) {
      const c = car(p, 3);
      if (c.community === "kamael") k = c;
    }
    assert.ok(k, "some strength of the middle ranks gets Kamael");
    assert.equal(k.type, "rlbot");
    assert.equal(k.name, "Mid");
    const toml = fs.readFileSync(k.botToml, "utf8");
    assert.match(toml, /v4run\.py/);
    assert.match(toml, /Kamael\.cfg/);
    assert.match(toml, /name = "Mid"/);
    // switched off: the game's bot again
    kernel.settings.set("bot-tuning", "communityBots", false);
    assert.ok(!game.main.run(`botCarFor({ id: 9, name: "Mid", rating: 0 }, 1, 70, null, false, { id: "professional" }, 0)`).community);
    // Rocket League's own bots below Diamond take the lower ranks first
    kernel.settings.set("bot-tuning", "communityBots", true);
    kernel.settings.set("bot-tuning", "rlBots", "diamond");
    assert.equal(car(30, 3).type, "psyonix");
  } finally {
    kernel.stop();
    if (before === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = before;
    fs.rmSync(appData, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ BoostHub Brain (brain.js, brain/)

test("bot-tuning: BoostHub Brain is off by default; switched on it plays its side behind our relay, with a profile per player", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-brain-"));
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-brain-app-"));
  const before = process.env.APPDATA;
  process.env.APPDATA = appData; // the plugin's folder for the Brain's files (no Electron in the test)
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const kernel = start(game, { rlBots: "off", communityBots: false, chatAmount: "few", yieldWhen: "late" });
  try {
    const car = (i, team, seat = 0) => game.main.run(`botCarFor(state.players[${i}], ${team}, 0, null, false, { id: "professional" }, ${seat})`);
    // off (the default): the game's bots, nothing of the Brain
    assert.equal(kernel.settings.get("bot-tuning", "brainBot"), "off");
    assert.ok(!car(4, 1).brain);
    assert.ok(!car(1, 0).brain);

    // the opponents: their cars play the Brain, the team-mates stay the game's
    kernel.settings.set("bot-tuning", "brainBot", "opponents");
    const opp = car(4, 1, 1);
    assert.equal(opp.brain, true);
    assert.equal(opp.type, "rlbot");
    assert.equal(opp.name, "Opp B");
    assert.ok(!car(1, 0).brain, "team-mates are not the Brain's here");
    const brainDir = path.join(appData, "rl-career-hub", "rlbot", "boosthub-brain");
    assert.equal(path.dirname(opp.botToml), brainDir);
    // our relay in front of it (team rules, quick chat), without a hold or the human shaping: the Brain has its own
    const text = fs.readFileSync(opp.botToml, "utf8");
    assert.match(T.tomlString(text, "run_command"), /#bots_relay"$/);
    const spec = JSON.parse(fs.readFileSync(opp.botToml.replace(/\.bot\.toml$/, ".bots.json"), "utf8"));
    assert.match(spec.cmd, /brain[\\/]bot\.py" ".*t1s1\.profile\.json"$/);
    assert.equal(spec.hold, 0);
    assert.equal(spec.human, null);
    assert.equal(spec.chat.amount, "few");
    assert.equal(spec.rules.yieldWhen, "late");
    // the profile: the player's, the same every match
    const profilePath = path.join(brainDir, "t1s1.profile.json");
    const prof = JSON.parse(fs.readFileSync(profilePath, "utf8"));
    assert.equal(prof.player_name, "Opp B");
    assert.equal(prof.player_id, 5);
    assert.ok(/_/.test(prof.difficulty_tier) || prof.difficulty_tier === "Supersonic_Legend");
    assert.equal(prof.yield_margin, 0.45, "the user's \"leave the ball\" setting");
    car(4, 1, 1);
    assert.deepEqual(JSON.parse(fs.readFileSync(profilePath, "utf8")), prof, "stable per player");
    // the settings reach the profile
    kernel.settings.set("bot-tuning", "brainReaction", 200);
    kernel.settings.set("bot-tuning", "brainStyles", false);
    car(4, 1, 1);
    const scaled = JSON.parse(fs.readFileSync(profilePath, "utf8"));
    assert.equal(scaled.reaction_delay_ms, prof.reaction_delay_ms * 2);
    assert.ok(Object.values(scaled.traits).every((v) => v === 1));

    // everybody
    kernel.settings.set("bot-tuning", "brainBot", "all");
    assert.equal(car(1, 0).brain, true);

    // only where a preset picks it
    kernel.settings.set("bot-tuning", "brainBot", "presets");
    assert.ok(!car(4, 1).brain, "no preset: the game's bot");
    game.main.run("state.pendingMatch = null");
    const id = (await kernel.invoke("bot-tuning", "presets.save", { preset: { name: "Brain opps", bot: "brain", rank: "gold-2" } })).id;
    await kernel.invoke("bot-tuning", "presets.assign", { target: "opponents", id });
    game.main.run("state.pendingMatch = 5");
    const byPreset = car(4, 1);
    assert.equal(byPreset.brain, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(brainDir, "t1s0.profile.json"), "utf8")).difficulty_tier, "Gold_2", "the preset's rank");
    assert.ok(!car(1, 0).brain, "the team-mates have no preset");
    // off wins over a preset (some players do not want it at all)
    kernel.settings.set("bot-tuning", "brainBot", "off");
    assert.ok(!car(4, 1).brain);
  } finally {
    kernel.stop();
    if (before === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = before;
    fs.rmSync(appData, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bot-tuning: BH_BrainV1 is a fourth bot system in the hub's list: every bot is the Brain, taken back on stop", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-brain-"));
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-brain-app-"));
  const before = process.env.APPDATA;
  process.env.APPDATA = appData;
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const kernel = start(game, { rlBots: "off", communityBots: false });
  const ids = () => plainOf(game.league.run("BOT_SYSTEMS.map(function (b) { return b.id; })"));
  try {
    assert.deepEqual(ids(), ["classic", "players", "switching", "bh-brain-v1"], "V1 to V3 as they were, ours behind them");
    const entry = game.league.run("BOT_SYSTEMS[3]");
    assert.equal(entry.name, "BH_BrainV1");
    assert.match(entry.blurb, /^Experiment/);
    const car = (i, team, system, seat = 0) => game.main.run(`botCarFor(state.players[${i}], ${team}, 0, null, false, { id: "professional", botSystem: "${system}" }, ${seat})`);
    // the Brain's own setting stays off: the career's bot system alone decides, for both sides
    assert.equal(kernel.settings.get("bot-tuning", "brainBot"), "off");
    assert.equal(car(4, 1, "bh-brain-v1").brain, true);
    assert.equal(car(1, 0, "bh-brain-v1").brain, true);
    assert.equal(game.main.run("calls").at(-1).system, "players", "the hub gets a system it knows for the stand-in");
    for (const s of ["classic", "players", "switching"]) assert.ok(!car(4, 1, s).brain, `${s} stays the hub's`);
    // original bots are about V1 to V3: the Brain still plays its career
    kernel.settings.set("bot-tuning", "originalBots", true);
    assert.equal(car(4, 1, "bh-brain-v1").brain, true);
    kernel.settings.set("bot-tuning", "originalBots", false);
    // a preset with a rank sets the Brain's strength; one that names another bot gets that bot
    game.main.run("state.pendingMatch = null");
    const ranked = (await kernel.invoke("bot-tuning", "presets.save", { preset: { name: "Gold", rank: "gold-2" } })).id;
    const named = (await kernel.invoke("bot-tuning", "presets.save", { preset: { name: "Nexto", bot: "nexto" } })).id;
    await kernel.invoke("bot-tuning", "presets.assign", { target: "opponents", id: ranked });
    await kernel.invoke("bot-tuning", "presets.assign", { target: "mates", id: named });
    // the page knows it from the career's own bot system
    game.main.run('state.botSystem = "bh-brain-v1"');
    assert.equal((await kernel.invoke("bot-tuning", "presets.state")).brain.system, "BH_BrainV1");
    game.main.run('state.botSystem = "switching"');
    assert.equal((await kernel.invoke("bot-tuning", "presets.state")).brain.system, null);
    game.main.run("state.pendingMatch = 5");
    const opp = car(4, 1, "bh-brain-v1");
    assert.equal(opp.brain, true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(opp.botToml), "t1s0.profile.json"), "utf8")).difficulty_tier, "Gold_2");
    assert.ok(!car(1, 0, "bh-brain-v1").brain, "the preset's own bot");
  } finally {
    kernel.stop();
    if (before === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = before;
    fs.rmSync(appData, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(ids(), ["classic", "players", "switching"], "the hub's list as it was");
  assert.equal(game.league.run('botSystemOf({ botSystem: "bh-brain-v1" }).id'), "switching", "a career on it plays V3 without the plugin");
});

test("bot-tuning: original bots: V1 to V3 exactly as without the plugin, whatever else is set", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-orig-"));
  const build = `
    calls.length = 0;
    ["classic", "players", "switching"].map(function (s) {
      return state.players.slice(1).map(function (p, i) { return botCarFor(p, i < 2 ? 0 : 1, 4, null, false, { id: "professional", botSystem: s }, i); });
    })`;
  const read = () => fs.readdirSync(dir).filter((f) => f.endsWith(".toml")).sort().map((f) => fs.readFileSync(path.join(dir, f), "utf8"));
  // the hub alone
  const plain = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const want = { cars: plainOf(plain.main.run(build)), calls: plainOf(plain.main.run("calls")), tomls: read() };
  // with the plugin, everything that changes a bot switched on
  const game = fakeGame(packLadder(), { tomlDir: dir, python: process.execPath });
  const kernel = start(game, { originalBots: true, brainBot: "all", rlBots: "diamond", communityBots: true, strengthMates: 5, strengthOpponents: 5, lightBots: "lightest", chatAmount: "many", dayForm: "strong" });
  try {
    kernel.settings.set("bot-tuning", "presetAll", "builtin:ssl");
    kernel.career.relate(2, 1, 70, "test");
    kernel.career.relate(1, 4, -60, "test");
    const got = { cars: plainOf(game.main.run(build)), calls: plainOf(game.main.run("calls")), tomls: read() };
    assert.deepEqual(got, want);
    assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith(".bots.json")), "no relay of ours");

    // ranked reads the match through its one marked opponent: that relay only watches
    game.main.run(`state.fixtures[0].rlcRanked = { timeline: "${"ab".repeat(16)}" }; state.fixtures[0].lineups = { 10: [1, 2, 3], 20: [4, 5, 6] };`);
    game.main.run(build);
    const specs = fs.readdirSync(dir).filter((f) => f.endsWith(".bots.json"));
    assert.equal(specs.length, 1, "one watcher");
    const spec = JSON.parse(fs.readFileSync(path.join(dir, specs[0]), "utf8"));
    assert.ok(spec.timeline);
    assert.deepEqual([spec.hold, spec.human, spec.chat.amount, spec.perf.level, spec.ready.box, spec.quick], [0, null, "off", "off", null, undefined]);
    for (const k of ["noBump", "yieldBall", "boostDiscipline", "passHelp", "teamwork"]) assert.equal(spec.rules[k], false, k);

    // switched off again: BoostHub's bots
    kernel.settings.set("bot-tuning", "originalBots", false);
    assert.notDeepEqual(plainOf(game.main.run(build)), want.cars);
  } finally {
    kernel.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bot-tuning: BoostHub Brain's Python tests (decisions, controllers, pilot)", (t) => {
  if (!fs.existsSync(HUB_PYTHON)) return t.skip("the hub's Python is not installed here");
  const r = spawnSync(HUB_PYTHON, ["-B", "-m", "unittest", "discover", "-s", path.join(PLUGIN, "brain"), "-p", "test_*.py"], {
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /OK/);
});

test("bot-tuning: BoostHub Brain's actions work on the drills' physics", (t) => {
  if (!fs.existsSync(HUB_PYTHON)) return t.skip("the hub's Python is not installed here");
  const r = spawnSync(HUB_PYTHON, ["-B", "-m", "unittest", "discover", "-s", path.join(__dirname, "..", "scripts", "brain-drills"), "-p", "test_*.py"], {
    encoding: "utf8",
    timeout: 120000,
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stderr, /OK/);
});
