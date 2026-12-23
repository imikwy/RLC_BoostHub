#!/usr/bin/env node
// @ts-check
"use strict";

/**
 * Builds the release ZIP that players download: dist/RLC-BoostHub-v<version>.zip
 *
 *   node scripts/make-release.js [--dry-run] [--allow-dirty-dll] [--access]
 *
 * The ZIP holds one folder, RLC-BoostHub-v<version>/, with Install.bat, installer/, core/ and the documents, the
 * same layout as the repository, so Install.bat works from it as it does from a checkout: unpack, double-click
 * Install.bat, play. See docs/RELEASING.md.
 *
 * Before writing, it checks:
 *   - core/package.json and package.json have the same version,
 *   - every built-in plugin accepts that core version (its "core" range),
 *   - CHANGELOG.md mentions the version,
 *   - RLCareerCore.dll is there and newer than the BakkesMod sources (else build it: scripts\build-bakkesmod.cmd),
 *   - everything the one double-click install needs is there (INSTALL_NEEDS).
 * Batch and PowerShell files get Windows line ends (CRLF) in the ZIP, whatever the checkout has.
 * Problems stop the build; --allow-dirty-dll only lets an older DLL through.
 *
 * Next to the ZIP it writes dist/update/: the update manifest (boosthub-update.json) and one package per part
 * (system, assets, installer, one per built-in plugin; core/boot/update-package.js). Upload them to the same GitHub
 * release: installed BoostHubs then fetch only the parts that changed. The ZIP gets core/release-files.json, the
 * list of every file of the release, so a later update can remove files a release no longer has.
 *
 * --access builds a release for people with an access code: dist/access/ holds the same update, sealed
 * (core/boot/access.js) for every code that is on (scripts/access-codes.js). Upload only the files of that folder; the
 * ZIP then goes to dist/private/ and stays with you, an open one would give everything away.
 *
 * No dependencies: the ZIP is written with Node's zlib.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const semver = require(path.join(ROOT, "core", "kernel", "semver.js"));
const DLL = path.join(ROOT, "core", "plugins", "car-presets", "bakkesmod", "RLCareerCore.dll");
const updatePkg = require(path.join(ROOT, "core", "boot", "update-package.js"));

/** files and folders of the release, relative to the repository */
const INCLUDE = ["Install.bat", "LICENSE", "THIRD_PARTY_NOTICES.md", "README.md", "CHANGELOG.md", "FEATURES.md", "installer", "core"];
/** what Install.bat needs to install without asking anything (relative to the repository) */
const INSTALL_NEEDS = [
  "Install.bat",
  "installer/run.cmd",
  "installer/find-hub.ps1",
  "installer/desktop.ps1",
  "installer/install.js",
  "installer/uninstall.js",
  "installer/uninstall.cmd",
  "installer/lib.js",
  "installer/messages.js",
  "installer/asar.js",
  "installer/patch.js",
  "core/package.json",
  "core/boot/main.js",
  "core/assets/boosthub.ico",
  "core/plugins/car-presets/bm-install.js",
  "core/plugins/car-presets/bakkesmod/RLCareerCore.dll",
];
/** files that cmd.exe or PowerShell read: CRLF in the ZIP */
const CRLF = /\.(bat|cmd|ps1)$/i;
/** the folder and file name of the release */
const releaseName = (/** @type {string} */ version) => `RLC-BoostHub-v${version}`;
/** never shipped */
const SKIP = [/(^|\/)__pycache__(\/|$)/, /\.pyc$/, /(^|\/)test_[^/]*\.py$/, /\.log$/, /\.tmp$/, /\.bak$/, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/, /(^|\/)desktop\.ini$/i, /(^|\/)node_modules(\/|$)/, /(^|\/)\./];

function readJson(/** @type {string} */ file) {
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
}

/** @returns {{ version: string, problems: string[], warnings: string[] }} */
function preflight(/** @type {{ allowDirtyDll?: boolean }} */ opts = {}) {
  const problems = /** @type {string[]} */ ([]);
  const warnings = /** @type {string[]} */ ([]);
  const version = readJson(path.join(ROOT, "core", "package.json")).version;
  const rootVersion = readJson(path.join(ROOT, "package.json")).version;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) problems.push(`core/package.json: "${version}" is not a version like 0.2.0-beta.1`);
  if (rootVersion !== version) problems.push(`package.json has ${rootVersion}, core/package.json ${version}: bump both`);

  // a pre-release is lower than its release: core 0.1.0-beta.2 does NOT satisfy ">=0.1.0"
  const dir = path.join(ROOT, "core", "plugins");
  for (const id of fs.readdirSync(dir)) {
    const pj = path.join(dir, id, "plugin.json");
    if (!fs.existsSync(pj)) continue;
    const m = readJson(pj);
    if (m.core && !semver.satisfies(version, m.core)) problems.push(`built-in plugin "${id}" needs core ${m.core}; ${version} would stop it`);
    if (/[ßẞ]/.test(fs.readFileSync(pj, "utf8"))) warnings.push(`core/plugins/${id}/plugin.json contains "ß"`);
  }

  const changelog = fs.existsSync(path.join(ROOT, "CHANGELOG.md")) ? fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8") : "";
  if (!changelog.includes(version)) problems.push(`CHANGELOG.md has no section for ${version}`);

  for (const rel of INSTALL_NEEDS) if (!fs.existsSync(path.join(ROOT, rel))) problems.push(`${rel} is missing: Install.bat needs it`);
  for (const rel of ["Install.bat", "installer/run.cmd", "installer/uninstall.cmd", "installer/find-hub.ps1", "installer/desktop.ps1"]) {
    const file = path.join(ROOT, rel);
    // cmd.exe reads batch files in the console's code page: anything but ASCII comes out garbled
    if (fs.existsSync(file) && /[^\x00-\x7f]/.test(fs.readFileSync(file, "latin1"))) problems.push(`${rel} must be ASCII only`);
  }
  for (const f of fs.readdirSync(path.join(ROOT, "installer"))) {
    if (/\.js$/.test(f) && /[ßẞ]/.test(fs.readFileSync(path.join(ROOT, "installer", f), "utf8"))) warnings.push(`installer/${f} contains "ß"`);
  }

  if (!fs.existsSync(DLL)) problems.push(`${path.relative(ROOT, DLL)} is missing: build it with scripts\\build-bakkesmod.cmd`);
  else {
    const dllTime = fs.statSync(DLL).mtimeMs;
    const src = path.join(ROOT, "bakkesmod", "src");
    const newest = fs.existsSync(src) ? Math.max(...fs.readdirSync(src).map((f) => fs.statSync(path.join(src, f)).mtimeMs)) : 0;
    if (newest > dllTime) {
      const msg = "RLCareerCore.dll is older than the BakkesMod sources: build it again (scripts\\build-bakkesmod.cmd)";
      (opts.allowDirtyDll ? warnings : problems).push(msg);
    }
  }
  return { version, problems, warnings };
}

/** every file of the release: [path in the repo, path in the zip] */
function releaseFiles(/** @type {string} */ folder) {
  /** @type {[string, string][]} */
  const out = [];
  const add = (/** @type {string} */ rel) => {
    const unix = rel.split(path.sep).join("/");
    if (SKIP.some((re) => re.test(unix))) return;
    const full = path.join(ROOT, rel);
    const st = fs.statSync(full);
    if (st.isDirectory()) for (const f of fs.readdirSync(full).sort()) add(path.join(rel, f));
    else if (st.isFile()) out.push([full, `${folder}/${unix}`]);
  };
  for (const rel of INCLUDE) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`${rel} is missing`);
    add(rel);
  }
  // the update logs in the main menu (plugin changelog) read these from core\: a copy there, so the updater (which
  // brings core\ and installer\) brings them along too
  for (const doc of ["CHANGELOG.md", "FEATURES.md"]) out.push([path.join(ROOT, doc), `${folder}/core/${doc}`]);
  return out;
}

// ------------------------------------------------------------------ a small ZIP writer (deflate, UTF-8 names)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** The bytes of a file as they go into the ZIP: batch and PowerShell files with CRLF. @param {string} name @param {Buffer} data */
function zipData(name, data) {
  if (!CRLF.test(name)) return data;
  return Buffer.from(data.toString("latin1").replace(/\r?\n/g, "\r\n"), "latin1");
}

/** @param {Buffer} buf */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** @param {Date} d */
function dosTime(d) {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * @param {[string, string][]} files [source, name in the zip]
 * @param {string} target
 */
function writeZip(files, target) {
  if (files.length > 0xffff) throw new Error("too many files for a plain ZIP");
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [src, name] of files) {
    const data = zipData(name, fs.readFileSync(src));
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const store = packed.length >= data.length;
    const body = store ? data : packed;
    const crc = crc32(data);
    const { time, date } = dosTime(fs.statSync(src).mtime);
    const nameBuf = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(body.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  if (offset + centralSize > 0xffffffff) throw new Error("the release is too big for a plain ZIP");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, Buffer.concat([...parts, ...central, end]));
  fs.renameSync(tmp, target);
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const { version, problems, warnings } = preflight({ allowDirtyDll: args.includes("--allow-dirty-dll") });
  for (const w of warnings) console.log(`! ${w}`);
  if (problems.length) {
    for (const p of problems) console.log(`x ${p}`);
    console.log("\nNo release built. Fix the points above (docs/RELEASING.md).");
    process.exit(1);
  }
  const tag = `v${version}`;
  const folder = releaseName(version);
  const files = releaseFiles(folder);
  if (dry) {
    for (const [, name] of files) console.log(name);
    console.log(`\n${files.length} files (dry run, nothing written)`);
    return;
  }
  const target = path.join(ROOT, "dist", `${folder}.zip`);
  // the release's own file list goes into the ZIP and the system package
  const listFile = path.join(ROOT, "dist", "build", "release-files.json");
  fs.mkdirSync(path.dirname(listFile), { recursive: true });
  fs.writeFileSync(listFile, JSON.stringify(releaseFileList(version, files, folder), null, 1));
  files.push([listFile, `${folder}/${updatePkg.RELEASE_FILES}`]);
  writeZip(files, target);
  const upd = writeUpdate(version, files, folder, path.join(ROOT, "dist", "update"));
  const sha = crypto.createHash("sha256").update(fs.readFileSync(target)).digest("hex");
  const mb = (fs.statSync(target).size / 1048576).toFixed(1);
  console.log(`Built ${path.relative(ROOT, target)} (${files.length} files, ${mb} MB)`);
  console.log(`SHA-256 ${sha}`);
  console.log(`Update: ${upd.packages} package(s) and ${updatePkg.MANIFEST_NAME} in dist/update (${(upd.bytes / 1048576).toFixed(1)} MB)`);
  if (args.includes("--access")) {
    const codes = require("./access-codes").active();
    if (!codes.length) {
      console.log("x no access code is on (node scripts/access-codes.js new <name>)");
      process.exit(1);
    }
    const out = path.join(ROOT, "dist", "access");
    const n = await sealUpdate(version, path.join(ROOT, "dist", "update"), out, codes);
    fs.rmSync(path.join(ROOT, "dist", "update"), { recursive: true, force: true });
    const priv = path.join(ROOT, "dist", "private", path.basename(target));
    fs.mkdirSync(path.dirname(priv), { recursive: true });
    fs.renameSync(target, priv);
    console.log(`Sealed: ${n} file(s) in dist/access, for ${codes.length} code(s). The open ZIP is in dist/private: do not upload it.`);
    console.log(`Tag: ${tag}   (attach every file of dist/access to the GitHub release, nothing else)`);
    return;
  }
  console.log(`Tag: ${tag}   (git tag ${tag} && git push origin ${tag}, then attach the ZIP and every file of dist/update to the GitHub release)`);
}

// ------------------------------------------------------------------ update packages

/** the install paths of the release (core/ and installer/, what the updater manages) @param {string} version @param {[string, string][]} files @param {string} folder */
function releaseFileList(version, files, folder) {
  const list = files.map(([, name]) => name.slice(folder.length + 1)).filter((rel) => updatePkg.packageOf(rel) !== null);
  return { version, files: list.sort() };
}

/**
 * dist/update: one package per part and the manifest naming every file with its SHA-256.
 * @param {string} version @param {[string, string][]} files @param {string} folder @param {string} dir
 */
function writeUpdate(version, files, folder, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  /** @type {Map<string, { path: string, data: Buffer }[]>} */
  const groups = new Map();
  for (const [src, name] of files) {
    const rel = name.slice(folder.length + 1);
    const id = updatePkg.packageOf(rel);
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(/** @type {string} */ (id)).push({ path: rel, data: zipData(name, fs.readFileSync(src)) });
  }
  const packages = [];
  let bytes = 0;
  for (const id of [...groups.keys()].sort()) {
    const { buffer, files: list } = updatePkg.pack(id, /** @type {any} */ (groups.get(id)));
    const file = updatePkg.packageFile(id);
    fs.writeFileSync(path.join(dir, file), buffer);
    bytes += buffer.length;
    let name = id === "system" ? "System" : id === "assets" ? "Pictures" : id === "installer" ? "Installer" : id;
    let partVersion = null;
    const m = /^plugin:(.+)$/.exec(id);
    if (m) {
      try {
        const pj = readJson(path.join(ROOT, "core", "plugins", m[1], "plugin.json"));
        name = typeof pj.name === "string" ? pj.name : m[1];
        partVersion = pj.version || null;
      } catch (e) {
        name = m[1];
      }
    }
    packages.push({ id, name, version: partVersion, file, size: buffer.length, sha256: updatePkg.sha256(buffer), files: list });
  }
  const manifest = { format: updatePkg.FORMAT, version, date: new Date().toISOString().slice(0, 10), packages };
  fs.writeFileSync(path.join(dir, updatePkg.MANIFEST_NAME), JSON.stringify(manifest, null, 1));
  return { packages: packages.length, bytes };
}

/**
 * The update of `from`, sealed into `to` for these codes. The packages' names say nothing about what is in them.
 * @param {string} version @param {string} from @param {string} to @param {string[]} codes @returns {Promise<number>} files written
 */
async function sealUpdate(version, from, to, codes) {
  const access = require("../core/boot/access");
  const key = crypto.randomBytes(32);
  const manifest = readJson(path.join(from, updatePkg.MANIFEST_NAME));
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  let n = 0;
  for (const p of manifest.packages) {
    const file = `access-${String(++n).padStart(2, "0")}.bin`;
    const sealed = access.seal(key, fs.readFileSync(path.join(from, p.file)), `${version}/${file}`);
    fs.writeFileSync(path.join(to, file), sealed);
    p.file = file;
    p.size = sealed.length; // what is downloaded; sha256 stays the open package's
  }
  fs.writeFileSync(path.join(to, access.MANIFEST_BIN), access.seal(key, Buffer.from(JSON.stringify(manifest), "utf8"), `${version}/${access.MANIFEST_BIN}`));
  fs.writeFileSync(path.join(to, access.HEADER_NAME), JSON.stringify(await access.header(version, key, codes), null, 1));
  return n + 2;
}

if (require.main === module)
  main().catch((e) => {
    console.log(e);
    process.exit(1);
  });

module.exports = { preflight, releaseFiles, writeZip, crc32, zipData, releaseName, releaseFileList, writeUpdate, sealUpdate, INSTALL_NEEDS };
