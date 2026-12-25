"use strict";
// training: a Rocket League in fullscreen made borderless for a drill, and back (core/plugins/training/display.js).
// No game here: a file stands in for its settings, and "setres" is what the engine would hear.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const makeDisplay = require("../core/plugins/training/display");
const { readMode, withMode, borderlessSize } = makeDisplay;

const ini = (o = {}) => {
  const m = { full: "True", border: "True", w: 1920, h: 1080, ...o };
  return ["[Configuration]", "Fullscreen=False", "", "[SystemSettings]", "Bloom=True", `Fullscreen=${m.full}`, `ResX=${m.w}`, `ResY=${m.h}`, `Borderless=${m.border}`, "", "[SystemSettingsMobile]", "Fullscreen=True", "ResX=1280", ""].join("\r\n");
};

function pc(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-display-"));
  const file = path.join(dir, "TASystemSettings.ini");
  const marker = path.join(dir, "drill-display.json");
  fs.writeFileSync(file, ini(o));
  const x = { file, marker, sent: [], open: true, busy: false, deaf: false, at: 1e6, text: () => fs.readFileSync(file, "utf8") };
  x.display = makeDisplay({
    ini: () => file,
    marker: () => marker,
    screens: () => o.screens || [{ w: 1920, h: 1080 }],
    send: async (cmd) => {
      if (x.deaf) throw new Error("not heard");
      x.sent.push(cmd);
      const m = /^setres (\d+)x(\d+)([bf])$/.exec(cmd);
      fs.writeFileSync(file, withMode(x.text(), { fullscreen: m[3] === "f", borderless: true, w: +m[1], h: +m[2] }));
    },
    running: async () => x.open,
    busy: () => x.busy,
    log: { info() {}, warn() {} },
    wait: async () => {},
    now: () => x.at,
  });
  x.look = async (ms = 1000) => ((x.at += ms), x.display.look());
  return x;
}

test("training display: fullscreen goes borderless for the drill, and comes back after it", async () => {
  const x = pc();
  const before = x.text();
  assert.equal(await x.display.prepare(), true);
  assert.deepEqual(x.sent, ["setres 1920x1080b"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(x.marker, "utf8")), { fullscreen: true, borderless: true }, "the hub's own note, should it end now");
  x.busy = true;
  await x.look(60000);
  assert.equal(x.sent.length, 1, "nothing while the drill runs");
  x.busy = false;
  await x.look();
  assert.deepEqual(x.sent, ["setres 1920x1080b", "setres 1920x1080f"]);
  assert.equal(x.text(), before);
  assert.equal(fs.existsSync(x.marker), false);
  await x.look();
  assert.equal(x.sent.length, 2, "once");
});

test("training display: a game that is borderless or in a window is left alone", async () => {
  for (const border of ["True", "False"]) {
    const x = pc({ full: "False", border });
    assert.equal(await x.display.prepare(), false);
    await x.look(60000);
    assert.deepEqual(x.sent, []);
    assert.equal(fs.existsSync(x.marker), false);
  }
  const none = pc();
  fs.rmSync(none.file);
  assert.equal(await none.display.prepare(), false, "no settings file: the drill starts as before");
});

test("training display: a small fullscreen fills the screen without its frame, and gets its own size back", async () => {
  const x = pc({ w: 1280, h: 960, screens: [{ w: 2560, h: 1440 }, { w: 1920, h: 1080 }] });
  await x.display.prepare();
  x.busy = true;
  await x.look();
  x.busy = false;
  await x.look();
  assert.deepEqual(x.sent, ["setres 2560x1440b", "setres 1280x960f"]);
  assert.deepEqual(borderlessSize({ w: 1920, h: 1080 }, [{ w: 2560, h: 1440 }, { w: 1920, h: 1080 }]), { w: 1920, h: 1080 }, "the size of the second monitor: it runs there");
  assert.deepEqual(borderlessSize({ w: 1280, h: 960 }, []), { w: 1280, h: 960 });
});

test("training display: a drill that is refused, and one right after another", async () => {
  const x = pc();
  await x.display.prepare();
  await x.look(3000);
  assert.equal(x.sent.length, 1, "it may still be about to start");
  assert.equal(await x.display.prepare(), false, "the next one finds it borderless");
  await x.look(8000);
  assert.equal(x.sent.length, 1);
  await x.look(3000);
  assert.equal(x.sent[1], "setres 1920x1080f", "it never came: back");
});

test("training display: Rocket League does not hear it", async () => {
  const x = pc();
  x.deaf = true;
  assert.equal(await x.display.prepare(), false);
  assert.equal(fs.existsSync(x.marker), false, "nothing was changed, nothing to put back");
  assert.equal(x.display.switched(), false);

  // on the way back: asked again, and never forgotten
  x.deaf = false;
  await x.display.prepare();
  x.busy = true;
  await x.look();
  x.busy = false;
  x.deaf = true;
  await x.look();
  await x.look();
  assert.equal(x.display.switched(), true);
  assert.equal(fs.existsSync(x.marker), true);
  x.deaf = false;
  await x.look(5000);
  assert.equal(x.sent.at(-1), "setres 1920x1080f");
  assert.equal(x.display.switched(), false);
});

test("training display: Rocket League was closed during the drill: fullscreen goes into its settings", async () => {
  const x = pc({ w: 1280, h: 720 });
  const before = x.text();
  await x.display.prepare();
  x.busy = true;
  await x.look();
  x.busy = false;
  x.open = false;
  await x.look();
  assert.equal(x.sent.length, 1);
  assert.equal(x.text(), before);
  assert.equal(fs.existsSync(x.marker), false);
});

test("training display: only the part the game runs by is read and written", () => {
  assert.deepEqual(readMode(ini()), { fullscreen: true, borderless: true, w: 1920, h: 1080 });
  assert.equal(readMode("[Other]\nFullscreen=True"), null);
  const t = withMode(ini(), { fullscreen: false, borderless: true, w: 800, h: 600 });
  assert.match(t, /\[SystemSettings\]\r\nBloom=True\r\nFullscreen=False\r\nResX=800\r\nResY=600\r\nBorderless=True\r\n/);
  assert.match(t, /\[SystemSettingsMobile\]\r\nFullscreen=True\r\nResX=1280\r\n$/);
});
