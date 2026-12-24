// @ts-check
"use strict";

/**
 * BoostHub's own updates, from the GitHub releases.
 *
 *   check     asks GitHub for the releases, takes the newest one above this version (betas too, if the player
 *             wants them) that has an update manifest, and works out which files differ from this install
 *   download  fetches only the packages with changes (a plugin, the pictures, the system ...), checks each one
 *             and each file in it (SHA-256 from the manifest), and stages them in <data>/rlc-core/updates/staged
 *   apply     at the next start, before anything is loaded (apply-update.js); "Restart now" starts it at once
 *   first     at every start, before Rocket League is opened: is there an update, it is loaded and put in place at once
 *             (BoostHub starts once more by itself). So nobody is in the game already when it comes. Without an answer
 *             from GitHub, or when the player does not want to wait, Rocket League opens and the update goes in later
 *
 * With "Automatic updates" on (core setting autoUpdate) it checks at the start and every few hours,
 * and downloads by itself. Off: nothing goes to the network unless the player presses "Check now".
 * The setup wizard holds the first check until it is closed, so the player decides before anything is fetched.
 * Never on a developer install (updates come from git there).
 *
 * Some releases are for people with an access code only: they are sealed (access.js). A player enters the code once
 * (settings, "Early access"; kept in <data>/rlc-core/updates/access.json), and from then on the updater takes these
 * releases too when they are newer than the public one. Without a code they do not exist for it.
 *
 * The window hears every change as the push "core:selfUpdate" (the state below) and asks with "selfUpdate.state".
 */

const fs = require("fs");
const path = require("path");
const pkg = require("./update-package");
const access = require("./access");
const semver = require("../kernel/semver");
const { devInstall } = require("./apply-update");

const REPO = "imikwy/RLC_BoostHub";
const RELEASES_URL = `https://api.github.com/repos/${REPO}/releases?per_page=20`;
const FIRST_CHECK_MS = 20 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;
/** Rocket League waits this long for GitHub's answer, and for the next piece of a download that stands still */
const ANSWER_MS = 8 * 1000;
const STALL_MS = 20 * 1000;

/**
 * @typedef {{
 *   phase: "idle"|"off"|"dev"|"checking"|"none"|"available"|"downloading"|"ready"|"error",
 *   current: string, version: string|null, name: string|null, notes: string|null, url: string|null,
 *   parts: string[], bytes: number, done: number, files: number, error: string|null, checkedAt: string|null,
 *   auto: boolean, applied: any, sealed: boolean
 * }} UpdateState
 */

class SelfUpdater {
  /**
   * @param {{
   *   kernel: any, installRoot: string, updatesDir: string, logger: any,
   *   get?: (url: string, opts?: { json?: boolean, onProgress?: (n: number) => void }) => Promise<any>,
   *   restart?: () => void, timers?: { setTimeout: Function, clearTimeout: Function }
   * }} o
   */
  constructor(o) {
    this.kernel = o.kernel;
    this.installRoot = o.installRoot;
    this.dir = o.updatesDir;
    this.log = o.logger;
    this.get = o.get || httpGet;
    this.restartApp = o.restart || (() => {});
    this.timers = o.timers || { setTimeout, clearTimeout };
    this.dev = devInstall(this.installRoot);
    /** the setup wizard is open: no automatic check until it closes */
    this.held = false;
    /** Rocket League waits for the updater (first) */
    this.waiting = false;
    this.skipped = false;
    /** @type {Promise<"go" | "restart"> | null} */ this.firstRun = null;
    this.timer = null;
    this.busy = null;
    /** the release the last check found: { release, manifest, plan, key }; key: only for a sealed one */
    this.found = null;
    /** the player's access code: { code, ok, at }; ok null: there was no release yet to try it on */
    this.code = readJson(path.join(this.dir, "access.json"));
    if (!this.code || !access.looksRight(this.code.code)) this.code = null;
    /** @type {UpdateState} */
    this.state = {
      phase: "idle",
      current: this.kernel.version,
      version: null,
      name: null,
      notes: null,
      url: null,
      parts: [],
      bytes: 0,
      done: 0,
      files: 0,
      error: null,
      checkedAt: null,
      auto: this.auto(),
      applied: null,
      sealed: false,
    };
  }

  auto() {
    return this.kernel.settings.get("core", "autoUpdate") !== false;
  }
  betas() {
    return this.kernel.settings.get("core", "updateBetas") !== false;
  }

  /** Register the actions, read what the last start did, plan the first check. */
  start() {
    const k = this.kernel;
    k.registerAction("core", "selfUpdate.state", () => this.view(), { duringMatch: true });
    k.registerAction("core", "selfUpdate.check", async () => {
      const s = await this.check({ manual: true });
      return { toast: toastFor(s) };
    });
    k.registerAction("core", "selfUpdate.download", () => this.download());
    k.registerAction("core", "selfUpdate.restart", () => this.restart());
    k.registerAction("core", "selfUpdate.code", (p) => this.setCode(p && p.code));
    k.registerAction("core", "selfUpdate.forget", () => this.forgetCode());
    k.registerAction("core", "selfUpdate.hold", (p) => this.hold(!!(p && p.on)), { duringMatch: true });
    k.registerAction("core", "selfUpdate.seen", () => this.seen(), { duringMatch: true });

    this.state.applied = readJson(path.join(this.dir, "result.json"));
    if (this.dev) this.set({ phase: "dev" });
    else {
      const ready = readJson(path.join(this.dir, "staged", "ready.json"));
      if (ready && ready.version && (semver.compare(ready.version, k.version) > 0)) {
        this.set({ phase: "ready", version: ready.version, name: ready.name || null, parts: ready.parts || [], files: (ready.write || []).length });
      } else if (!this.auto()) this.set({ phase: "off" });
    }
    k.events.on("settings:changed:core", (/** @type {any} */ e) => {
      if (!e || (e.key !== "autoUpdate" && e.key !== "updateBetas")) return;
      this.state.auto = this.auto();
      if (e.key === "autoUpdate" && !this.auto() && ["idle", "none", "available", "error"].includes(this.state.phase)) this.set({ phase: "off" });
      else if (e.key === "autoUpdate" && this.auto() && this.state.phase === "off") this.set({ phase: "idle" });
      this.schedule(3000);
    });
    this.schedule(FIRST_CHECK_MS);
    // the plugins are up by then
    if (this.hasAccess()) this.timers.setTimeout(() => this.kernel.events.emit("core:access", { ok: this.hasAccess() }), 3000);
  }

  /**
   * Before Rocket League opens. "go": it may; "restart": an update goes in, BoostHub starts once more and this run opens
   * nothing. Always the same answer for everybody who asks in this run.
   * @param {{ open?: () => Promise<boolean | null>, setUp?: () => Promise<boolean>, free?: () => boolean, now?: () => number, sleep?: (ms: number) => Promise<any> }} [o]
   *   open: Rocket League runs already; setUp: the wizard of the first start is through; free: nothing would be lost by a restart
   * @returns {Promise<"go" | "restart">}
   */
  first(o = {}) {
    if (!this.firstRun)
      this.firstRun = this.runFirst(o)
        .catch((e) => {
          this.log.warn("updates: before Rocket League:", e);
          return /** @type {"go"} */ ("go");
        })
        .then((r) => {
          this.waiting = false;
          return r;
        });
    return this.firstRun;
  }

  /** the player does not want to wait: Rocket League opens, the update goes in at the next start */
  skip() {
    this.skipped = true;
  }

  /** @param {any} o @returns {Promise<"go" | "restart">} */
  async runFirst(o) {
    const now = o.now || Date.now;
    const sleep = o.sleep || ((/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms)));
    if (this.dev || !this.auto() || this.state.phase === "ready") return "go";
    this.waiting = true;
    // the first start of all: the player decides in the wizard before anything is fetched
    if (o.setUp && !(await o.setUp().catch(() => true))) return "go";
    if (o.open && (await o.open().catch(() => null)) === true) return "go";
    if (this.held) return "go";
    this.stop();
    let over = false;
    const run = this.check({ manual: false }).catch(() => {}).finally(() => (over = true));
    let moved = now();
    let done = -1;
    while (!over && !this.skipped && !this.held) {
      await Promise.race([run, sleep(200)]);
      if (this.state.phase === "downloading" && this.state.done !== done) (done = this.state.done), (moved = now());
      if (!over && now() - moved > (this.state.phase === "downloading" ? STALL_MS : ANSWER_MS)) {
        this.log.info("updates: no answer for a while: Rocket League opens without waiting");
        break;
      }
    }
    // no answer (offline): once more a little later, as before
    run.then(() => this.schedule(this.state.phase === "error" ? FIRST_CHECK_MS : EVERY_MS));
    if (!over || this.skipped || this.held || this.state.phase !== "ready") return "go";
    if (o.free && !o.free()) return "go";
    // once for each version: an update that cannot be put in place must not start BoostHub again and again
    const file = path.join(this.dir, "first.json");
    const was = readJson(file);
    if (was && was.version === this.state.version && was.from === this.kernel.version) {
      this.log.warn(`updates: BoostHub ${this.state.version} did not go in at the last start: Rocket League opens without it`);
      return "go";
    }
    fs.writeFileSync(file, JSON.stringify({ version: this.state.version, from: this.kernel.version, at: new Date().toISOString() }));
    this.log.info(`updates: BoostHub ${this.state.version} goes in now, before Rocket League opens`);
    await sleep(900); // "is put in place" can be read
    this.restartApp();
    return "restart";
  }

  stop() {
    if (this.timer) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }

  /** the next automatic check, if it is on @param {number} ms */
  schedule(ms) {
    this.stop();
    if (this.dev || !this.auto()) return;
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      if (this.held) return; // hold(false) plans it again
      this.check({ manual: false })
        .catch(() => {})
        .finally(() => this.schedule(EVERY_MS));
    }, ms);
  }

  /** the setup wizard opens (on) or closes (off) @param {boolean} on */
  hold(on) {
    const was = this.held;
    this.held = on;
    if (was && !on) this.schedule(3000);
    return this.view();
  }

  /** the window showed "updated to x": not again @returns {any} */
  seen() {
    try {
      fs.rmSync(path.join(this.dir, "result.json"), { force: true });
    } catch (e) {
      /* fine */
    }
    this.state.applied = null;
    return this.view();
  }

  view() {
    return { ...this.state, auto: this.auto(), betas: this.betas(), access: this.code ? { code: access.masked(this.code.code), ok: this.code.ok } : null };
  }

  /** does this install have a code that opened a release (other parts of BoostHub may ask) */
  hasAccess() {
    return !!(this.code && this.code.ok);
  }

  /** @param {any} code @param {boolean | null} ok */
  keepCode(code, ok) {
    this.code = { code: access.clean(code), ok, at: new Date().toISOString() };
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, "access.json"), JSON.stringify(this.code, null, 1));
  }

  /**
   * The player enters a code: tried on the newest sealed releases, kept when it opens one (or when there is none yet),
   * and its update is fetched at once.
   * @param {any} code @returns {Promise<{ ok: boolean, why: ""|"format"|"wrong"|"none"|"net", state: any }>}
   */
  async setCode(code) {
    const say = (/** @type {boolean} */ ok, /** @type {any} */ why) => ({ ok, why, state: this.view() });
    if (!access.looksRight(code)) return say(false, "format");
    let list;
    try {
      list = sealedReleases(await this.get(RELEASES_URL, { json: true }), null).slice(0, 5);
      let opened = false;
      for (const r of list) {
        if (await access.open(await this.header(r), code)) {
          opened = true;
          break;
        }
      }
      if (list.length && !opened) return say(false, "wrong");
    } catch (e) {
      this.log.warn(`updates: the access code could not be tried: ${(e && /** @type {any} */ (e).message) || e}`);
      return say(false, "net");
    }
    this.keepCode(code, list.length ? true : null);
    this.log.info(`updates: access code kept${list.length ? "" : " (no release to try it on yet)"}`);
    this.kernel.events.emit("core:access", { ok: this.hasAccess() });
    if (list.length && !this.dev) {
      // fetched right away, also with automatic updates off: that is what the player asked for
      this.check({ manual: true })
        .then(() => (this.state.phase === "available" ? this.download() : null))
        .catch(() => {});
    } else this.set({});
    return say(true, list.length ? "" : "none");
  }

  /** the code is taken out again: only public releases from now on, what is installed stays */
  forgetCode() {
    this.code = null;
    fs.rmSync(path.join(this.dir, "access.json"), { force: true });
    this.kernel.events.emit("core:access", { ok: false });
    this.set({});
    return this.view();
  }

  /** a sealed release's readable header, which has to be about that release @param {any} r */
  async header(r) {
    const head = await this.get(r.headerUrl, { json: true });
    return head && head.version === r.version ? head : null;
  }

  /** The newest sealed release above `floor` that the player's code opens; null: none. @param {any} releases @param {string} floor */
  async pickSealed(releases, floor) {
    if (!this.code) return null;
    for (const r of sealedReleases(releases, floor).slice(0, 5)) {
      const key = await access.open(await this.header(r), this.code.code);
      if (!key) continue;
      const url = r.assets[access.MANIFEST_BIN];
      const raw = url && access.unseal(key, await this.get(url), `${r.version}/${access.MANIFEST_BIN}`);
      if (!raw) throw new Error("the release's sealed manifest does not open");
      if (!this.code.ok) this.keepCode(this.code.code, true);
      return { release: r, manifest: JSON.parse(raw.toString("utf8")), key };
    }
    return null;
  }

  /** @param {Partial<UpdateState>} patch */
  set(patch) {
    Object.assign(this.state, patch);
    this.kernel.push("core:selfUpdate", this.view());
  }

  /**
   * Ask GitHub. manual: the player pressed "Check now" (works with automatic updates off too).
   * @param {{ manual: boolean }} o @returns {Promise<any>}
   */
  async check(o) {
    if (this.dev) {
      this.set({ phase: "dev" });
      return this.view();
    }
    if (!o.manual && !this.auto()) return this.view();
    if (this.busy) return this.busy;
    if (this.state.phase === "ready" || this.state.phase === "downloading") return this.view();
    this.busy = (async () => {
      this.set({ phase: "checking", error: null });
      try {
        const releases = await this.get(RELEASES_URL, { json: true });
        const open = pickRelease(releases, this.kernel.version, this.betas());
        // a sealed release that does not load must not keep a public one away
        const sealed = await this.pickSealed(releases, open ? open.version : this.kernel.version).catch((e) => {
          if (!open) throw e;
          this.log.warn(`updates: the release for the access code: ${(e && e.message) || e}`);
          return null;
        });
        const pick = sealed ? sealed.release : open;
        if (!pick) {
          this.found = null;
          this.set({ phase: "none", version: null, checkedAt: new Date().toISOString() });
          this.log.info(`updates: BoostHub ${this.kernel.version} is the newest`);
          return this.view();
        }
        const manifest = sealed ? sealed.manifest : await this.get(pick.manifestUrl, { json: true });
        if (!manifest || manifest.version !== pick.version || !Array.isArray(manifest.packages)) throw new Error("the release's update manifest does not fit");
        const installed = readJson(path.join(this.installRoot, pkg.RELEASE_FILES));
        const plan = pkg.plan(manifest, (rel) => this.localSha(rel), installed && Array.isArray(installed.files) ? installed.files : null);
        this.found = { release: pick, manifest, plan, key: sealed ? sealed.key : null };
        const parts = plan.packages.map((p) => p.name || p.id);
        if (!plan.write.length && !plan.remove.length) {
          // the files are already those of that release (e.g. installed from its ZIP under another version number)
          this.set({ phase: "none", version: null, checkedAt: new Date().toISOString() });
          return this.view();
        }
        this.set({
          phase: "available",
          version: pick.version,
          sealed: !!sealed,
          name: pick.name,
          notes: pick.notes,
          url: pick.url,
          parts,
          bytes: plan.bytes,
          done: 0,
          files: plan.write.length + plan.remove.length,
          checkedAt: new Date().toISOString(),
        });
        this.log.info(`updates: BoostHub ${pick.version} is out; ${plan.write.length} file(s) in ${parts.length} part(s) changed (${parts.join(", ")}), ${plan.remove.length} to remove`);
        if (this.auto()) {
          this.busy = null;
          return await this.download();
        }
        return this.view();
      } catch (e) {
        const msg = String((e && /** @type {any} */ (e).message) || e);
        this.log.warn(`updates: check failed: ${msg}`);
        this.set({ phase: "error", error: msg, checkedAt: new Date().toISOString() });
        return this.view();
      } finally {
        this.busy = null;
      }
    })();
    return this.busy;
  }

  /** Fetch, check and stage what the last check found. @returns {Promise<any>} */
  async download() {
    if (this.dev) throw new Error("developer install: updates come from git");
    if (!this.found) throw new Error("no update found: check first");
    if (this.busy) return this.busy;
    const { release, manifest, plan, key } = this.found;
    this.busy = (async () => {
      const staged = path.join(this.dir, "staged");
      try {
        fs.rmSync(staged, { recursive: true, force: true });
        fs.mkdirSync(path.join(staged, "files"), { recursive: true });
        this.set({ phase: "downloading", done: 0, error: null });
        let before = 0;
        const wanted = new Map(plan.write.map((f) => [f.path, f]));
        for (const p of plan.packages) {
          const url = release.assets[p.file];
          if (!url) throw new Error(`the release has no ${p.file}`);
          const raw = await this.get(url, {
            onProgress: (n) => {
              const done = before + n;
              if (done - this.state.done > 64 * 1024 || done >= plan.bytes) this.set({ done: Math.min(done, plan.bytes) });
            },
          });
          const buf = key ? access.unseal(key, raw, `${manifest.version}/${p.file}`) : raw;
          if (!buf || pkg.sha256(buf) !== p.sha256) throw new Error(`${p.file} arrived damaged`);
          const unpacked = pkg.unpack(buf);
          for (const f of unpacked.files) {
            const w = wanted.get(f.path);
            if (!w) continue;
            if (f.sha256 !== w.sha256) throw new Error(`${f.path} does not match the manifest`);
            const dest = path.join(staged, "files", f.path);
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, f.data);
            wanted.delete(f.path);
          }
          before += Number(p.size) || raw.length;
          this.set({ done: Math.min(before, plan.bytes) });
        }
        if (wanted.size) throw new Error(`missing in the packages: ${[...wanted.keys()].slice(0, 3).join(", ")}`);
        const parts = plan.packages.map((/** @type {any} */ p) => p.name || p.id);
        fs.writeFileSync(
          path.join(staged, "ready.json"),
          JSON.stringify(
            {
              version: manifest.version,
              from: this.kernel.version,
              name: release.name,
              parts,
              write: plan.write.map((/** @type {any} */ f) => ({ path: f.path, sha256: f.sha256 })),
              remove: plan.remove,
              at: new Date().toISOString(),
            },
            null,
            2
          )
        );
        this.set({ phase: "ready", done: plan.bytes });
        this.log.info(`updates: BoostHub ${manifest.version} is downloaded and checked; it goes in at the next start`);
        return this.view();
      } catch (e) {
        const msg = String((e && /** @type {any} */ (e).message) || e);
        fs.rmSync(staged, { recursive: true, force: true });
        this.log.warn(`updates: download failed: ${msg}`);
        this.set({ phase: "error", error: msg });
        return this.view();
      } finally {
        this.busy = null;
      }
    })();
    return this.busy;
  }

  /** Restart now, so the downloaded update goes in. Not during a match. */
  restart() {
    if (this.state.phase !== "ready") throw new Error("no update ready");
    if (this.kernel.matchRunning()) throw new Error("locked: a match is running");
    this.log.info(`updates: restart to put BoostHub ${this.state.version} in place`);
    this.restartApp();
    return true;
  }

  /** @param {string} rel */
  localSha(rel) {
    try {
      return pkg.sha256(fs.readFileSync(path.join(this.installRoot, rel)));
    } catch (e) {
      return null;
    }
  }
}

/**
 * The newest release above `current` that has an update manifest; null: none.
 * @param {any} releases GitHub's list @param {string} current @param {boolean} betas
 */
function pickRelease(releases, current, betas) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const version = String(r.tag_name || "").replace(/^v/, "");
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) continue;
    if (!betas && (r.prerelease || /-/.test(version))) continue;
    if (!(semver.compare(version, current) > 0)) continue;
    const assets = {};
    for (const a of r.assets || []) if (a && a.name && a.browser_download_url) assets[a.name] = a.browser_download_url;
    if (!assets[pkg.MANIFEST_NAME]) continue;
    if (best && !(semver.compare(version, best.version) > 0)) continue;
    best = { version, name: r.name || `v${version}`, notes: typeof r.body === "string" ? r.body.slice(0, 4000) : null, url: r.html_url || null, assets, manifestUrl: assets[pkg.MANIFEST_NAME] };
  }
  return best;
}

/**
 * The sealed releases above `floor` (null: all of them), newest first. Betas or not: whoever has a code wants them.
 * @param {any} releases GitHub's list @param {string | null} floor
 */
function sealedReleases(releases, floor) {
  const out = [];
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const version = String(r.tag_name || "").replace(/^v/, "");
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) continue;
    if (floor && !(semver.compare(version, floor) > 0)) continue;
    const assets = {};
    for (const a of r.assets || []) if (a && a.name && a.browser_download_url) assets[a.name] = a.browser_download_url;
    if (!assets[access.HEADER_NAME] || !assets[access.MANIFEST_BIN]) continue;
    out.push({ version, name: r.name || `v${version}`, notes: typeof r.body === "string" ? r.body.slice(0, 4000) : null, url: r.html_url || null, assets, headerUrl: assets[access.HEADER_NAME] });
  }
  return out.sort((a, b) => semver.compare(b.version, a.version));
}

/** what "Check now" says @param {any} s */
function toastFor(s) {
  if (s.phase === "dev") return { de: "Entwickler-Installation: Updates kommen über git.", en: "Developer install: updates come through git." };
  if (s.phase === "none") return { de: `BoostHub ${s.current} ist aktuell.`, en: `BoostHub ${s.current} is up to date.` };
  if (s.phase === "error") return { de: `Updates: ${s.error}`, en: `Updates: ${s.error}` };
  if (s.phase === "ready") return { de: `BoostHub ${s.version} ist geladen: es kommt beim nächsten Start.`, en: `BoostHub ${s.version} is downloaded: it goes in at the next start.` };
  if (s.phase === "downloading") return { de: `BoostHub ${s.version} wird geladen …`, en: `Downloading BoostHub ${s.version} …` };
  if (s.phase === "available") return { de: `BoostHub ${s.version} ist da: unten links laden.`, en: `BoostHub ${s.version} is out: download it bottom left.` };
  return { de: "Updates geprüft.", en: "Updates checked." };
}

/**
 * GET over HTTPS, following GitHub's redirects to its download servers.
 * @param {string} url @param {{ json?: boolean, onProgress?: (n: number) => void }} [o] @returns {Promise<any>}
 */
function httpGet(url, o = {}) {
  const https = require("https");
  return new Promise((resolve, reject) => {
    const go = (/** @type {string} */ u, /** @type {number} */ hops) => {
      if (!/^https:\/\//.test(u)) return reject(new Error("only https"));
      const req = https.get(
        u,
        { headers: { "User-Agent": "RLC-BoostHub-Updater", Accept: o.json ? "application/vnd.github+json" : "application/octet-stream" }, timeout: 30000 },
        (res) => {
          const code = res.statusCode || 0;
          if (code >= 300 && code < 400 && res.headers.location) {
            res.resume();
            if (hops > 5) return reject(new Error("too many redirects"));
            return go(new URL(res.headers.location, u).toString(), hops + 1);
          }
          if (code !== 200) {
            res.resume();
            return reject(new Error(code === 403 ? "GitHub says: try again later (HTTP 403)" : `HTTP ${code}`));
          }
          /** @type {Buffer[]} */
          const chunks = [];
          let n = 0;
          res.on("data", (c) => {
            chunks.push(c);
            n += c.length;
            if (o.onProgress) o.onProgress(n);
          });
          res.on("end", () => {
            const buf = Buffer.concat(chunks);
            if (!o.json) return resolve(buf);
            try {
              resolve(JSON.parse(buf.toString("utf8")));
            } catch (e) {
              reject(new Error("answer is not JSON"));
            }
          });
          res.on("error", reject);
        }
      );
      req.on("timeout", () => req.destroy(new Error("no answer (timeout)")));
      req.on("error", (e) => reject(new Error(e && e.message ? `no connection: ${e.message}` : "no connection")));
    };
    go(url, 0);
  });
}

/** @param {string} file */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return null;
  }
}

module.exports = { SelfUpdater, pickRelease, sealedReleases, toastFor, httpGet, RELEASES_URL };
