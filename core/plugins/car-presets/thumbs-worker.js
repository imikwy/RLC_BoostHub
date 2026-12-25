"use strict";

/**
 * Car presets: makes the item pictures for the editor inside Rocket League, in a worker thread so the game's
 * window never waits (a picture is a decrypt, an unzip and a scale: a few ms each, thousands of them).
 *
 * workerData: { cookedDir, key (Buffer), outDir, size }
 * in:  { jobs: ["Wheel_Crypt_T_SF", ...], first: bool }   first: put them before what is waiting
 *      { raw: [{ pkg, file, also }] }   pictures Rocket League read itself (thumbs.readRaw): file is made a PNG in
 *                                       outDir and at `also` (the hub's own cache), then removed
 *      { stop: true }
 * out: { pkg, result: "made" | "kept" | "none" | "error", error?, game? }, { idle: true } when nothing waits
 */

const { parentPort, workerData } = require("worker_threads");
const path = require("path");
const thumbs = require("./thumbs");

const { cookedDir, outDir } = workerData;
const key = Buffer.from(workerData.key);
const size = workerData.size || 128;
const queue = [];
const queued = new Set();
const raws = [];
let running = false;
let stopped = false;
let held = false; // a match runs: the processor and the disk are Rocket League's

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  if (running) return;
  running = true;
  while ((queue.length || raws.length) && !stopped) {
    if (raws.length) {
      // what the game read comes first: somebody is waiting for exactly these
      const job = raws.shift();
      let msg;
      try {
        const result = thumbs.writeRawPicture(job.file, [path.join(outDir, job.pkg + ".png"), job.also].filter(Boolean), size);
        msg = { pkg: job.pkg, result, game: true };
      } catch (e) {
        msg = { pkg: job.pkg, result: "error", error: (e && e.message) || String(e), game: true };
      }
      try {
        require("fs").unlinkSync(job.file);
      } catch (e) {
        /* gone already */
      }
      parentPort.postMessage(msg);
      await pause(2);
      continue;
    }
    if (held) {
      await pause(500);
      continue;
    }
    const pkg = queue.shift();
    queued.delete(pkg);
    let msg;
    try {
      const result = thumbs.writePictureFile(cookedDir, key, pkg, path.join(outDir, pkg + ".png"), size);
      msg = { pkg, result };
    } catch (e) {
      msg = { pkg, result: "error", error: (e && e.message) || String(e) };
    }
    parentPort.postMessage(msg);
    // a breath between pictures: the machine also runs Rocket League
    await pause(msg.result === "kept" ? 0 : 6);
  }
  running = false;
  if (!stopped) parentPort.postMessage({ idle: true });
}

parentPort.on("message", (m) => {
  if (!m) return;
  if (m.stop) {
    stopped = true;
    process.exit(0);
  }
  if (typeof m.hold === "boolean") return void (held = m.hold); // the loop looks at it itself
  for (const r of Array.isArray(m.raw) ? m.raw : [])
    if (r && typeof r.pkg === "string" && /^[A-Za-z0-9_\-]+$/.test(r.pkg) && typeof r.file === "string") raws.push({ pkg: r.pkg, file: r.file, also: typeof r.also === "string" ? r.also : null });
  const jobs = (Array.isArray(m.jobs) ? m.jobs : []).filter((p) => typeof p === "string" && /^[A-Za-z0-9_\-]+$/.test(p));
  if (m.first) {
    for (const p of jobs.reverse()) {
      if (queued.has(p)) queue.splice(queue.indexOf(p), 1);
      queue.unshift(p);
      queued.add(p);
    }
  } else
    for (const p of jobs)
      if (!queued.has(p)) {
        queue.push(p);
        queued.add(p);
      }
  run();
});
