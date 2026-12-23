#!/usr/bin/env node
// @ts-check
"use strict";

/**
 * The access codes for sealed releases (core/boot/access.js). They are kept outside the repository, in
 * <home>/Documents/BoostHub-Codes/codes.json (or where BOOSTHUB_CODES points), and are never committed or uploaded.
 *
 *   node scripts/access-codes.js                    the codes there are
 *   node scripts/access-codes.js new <name> [TAG]   a new code for a person or a group (BH-<TAG>-XXXX-XXXX-XXXX-XXXX)
 *   node scripts/access-codes.js add <name> <code>  a code that was handed out already
 *   node scripts/access-codes.js off <name>         no slot in the next sealed release any more
 *   node scripts/access-codes.js on <name>          back in
 *
 * Every code that is on opens every sealed release built afterwards. Switching one off does not take back what it
 * opened before.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const access = require("../core/boot/access");

const FILE = process.env.BOOSTHUB_CODES || path.join(os.homedir(), "Documents", "BoostHub-Codes", "codes.json");

/** @returns {{ name: string, code: string, made: string, off?: boolean }[]} */
function load(file = FILE) {
  if (!fs.existsSync(file)) return [];
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(list)) throw new Error(`${file} is not a list of codes`);
  return list;
}
function save(/** @type {any[]} */ list, file = FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2));
}
/** the codes that get a slot */
const active = (file = FILE) => load(file).filter((c) => !c.off).map((c) => c.code);

function main() {
  const [what, name, extra] = process.argv.slice(2);
  const list = load();
  const at = list.findIndex((c) => c.name.toLowerCase() === String(name || "").toLowerCase());
  if (what === "new" || what === "add") {
    if (!name) throw new Error("a name is needed");
    if (at >= 0) throw new Error(`there is a code for "${name}" already`);
    const code = what === "new" ? access.create(extra) : access.clean(extra);
    if (!access.looksRight(code)) throw new Error("that is no BoostHub code (BH-...)");
    list.push({ name, code, made: new Date().toISOString().slice(0, 10) });
    save(list);
    console.log(`${name}: ${code}`);
  } else if (what === "off" || what === "on") {
    if (at < 0) throw new Error(`no code for "${name}"`);
    if (what === "off") list[at].off = true;
    else delete list[at].off;
    save(list);
    console.log(`${list[at].name}: ${what}`);
  } else {
    for (const c of list) console.log(`${c.off ? "off" : "on "}  ${c.code.padEnd(30)}  ${c.name}  (${c.made})`);
    console.log(`${list.length} code(s) in ${FILE}`);
  }
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.log(String((e && /** @type {any} */ (e).message) || e));
    process.exit(1);
  }
}

module.exports = { load, save, active, FILE };
