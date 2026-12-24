// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");

/**
 * Builds the one script that is run inside the game window.
 *
 * The game window only runs scripts that ship with the game (its Content-Security-Policy blocks
 * everything else, eval included). Code run by the main process with webContents.executeJavaScript
 * is not blocked, so the core puts everything into one script and runs it that way:
 *
 *   - a tiny CommonJS loader (so renderer code can `require` like Node code),
 *   - modules shared with the main process (events, hooks, ...),
 *   - the core's renderer modules,
 *   - accessors for the game window's own globals (S, render, homeHtml, ...). They are written out
 *     as plain code, because looking a global up by name at runtime would need eval,
 *   - each plugin's renderer files and styles.
 */

/**
 * @typedef {{ id: string, file: string }} BundleModule  id like "kernel/events"
 * @typedef {{ id: string, info: any, files: { name: string, code: string }[], styles: string[] }} BundlePlugin
 */

/**
 * @param {{
 *   modules: BundleModule[],
 *   entry: string,
 *   boot: any,
 *   globals?: string[],
 *   plugins?: BundlePlugin[],
 * }} opts
 * @returns {string}
 */
function buildRendererBundle(opts) {
  const parts = [];
  parts.push(`(function () {
"use strict";
if (window.RLC && window.RLC.__loaded) { return; }
var __defs = Object.create(null), __cache = Object.create(null);
function __resolve(from, req) {
  if (req.charAt(0) !== ".") return req;
  var base = from.split("/"); base.pop();
  req.split("/").forEach(function (p) { if (p === "..") base.pop(); else if (p !== ".") base.push(p); });
  return base.join("/").replace(/\\.js$/, "");
}
function __require(from, req) {
  var id = __resolve(from, req);
  if (__cache[id]) return __cache[id].exports;
  var def = __defs[id];
  if (!def) throw new Error("[rlc-core] module not found: " + id + " (from " + from + ")");
  var module = { exports: {} };
  __cache[id] = module;
  def(module, module.exports, function (r) { return __require(id, r); });
  return module.exports;
}
`);

  for (const mod of opts.modules) {
    const code = fs.readFileSync(mod.file, "utf8");
    parts.push(`__defs[${JSON.stringify(mod.id)}] = function (module, exports, require) {\n${stripCheck(code)}\n};\n`);
  }

  parts.push(`var __globals = ${globalsTable(opts.globals || [])};\n`);
  parts.push(`var __plugins = [\n${(opts.plugins || []).map(pluginEntry).join(",\n")}\n];\n`);
  parts.push(`try {
  __require("", ${JSON.stringify(opts.entry)}).start(${JSON.stringify(opts.boot)}, __globals, __plugins);
} catch (e) {
  console.error("[rlc-core] the game window part failed to start", e);
}
})();
//# sourceURL=rlc-core-renderer.js
`);
  return parts.join("\n");
}

/** @param {BundlePlugin} p */
function pluginEntry(p) {
  const files = p.files
    .map(
      (f) => `{ name: ${JSON.stringify(f.name)}, run: function (module, exports, ctx, RLC) {\n${f.code}\n} }`
    )
    .join(",\n");
  return `{ id: ${JSON.stringify(p.id)}, info: ${JSON.stringify(p.info)}, styles: ${JSON.stringify(p.styles)}, files: [${files}] }`;
}

/**
 * A get/set pair per global name. typeof keeps a missing name from throwing.
 * @param {string[]} names
 */
function globalsTable(names) {
  const safe = [...new Set(names)].filter((n) => /^[A-Za-z_$][\w$]*$/.test(n) && !RESERVED.has(n));
  const rows = safe.map(
    (n) =>
      `${JSON.stringify(n)}: { get: function () { return typeof ${n} === "undefined" ? undefined : ${n}; }, set: function (v) { ${n} = v; } }`
  );
  return `{\n${rows.join(",\n")}\n}`;
}

const RESERVED = new Set(
  ("break case catch class const continue debugger default delete do else enum export extends false finally for function " +
    "if import in instanceof new null return super switch this throw true try typeof var void while with yield let static " +
    "implements interface package private protected public await arguments eval undefined NaN Infinity window document")
    .split(" ")
);

/** Drop the "// @ts-check" line so line numbers stay readable. @param {string} code */
function stripCheck(code) {
  return code.replace(/^\/\/ @ts-check\s*\n/, "");
}

/**
 * Top-level function and variable names of a game script, so the core can offer accessors for them.
 * Good enough for minified game code: it reads `function name(` and `let|const|var name =` at statement starts.
 * @param {string} source
 */
function topLevelNames(source) {
  const names = new Set();
  const fnRe = /(?:^|[;}\s])(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  const varRe = /(?:^|[;}])\s*(?:let|const|var)\s+(?=[A-Za-z_$])/g;
  let m;
  while ((m = fnRe.exec(source))) if (!m[1].startsWith("_0x")) names.add(m[1]);
  // every name of a declaration: "let S=null,tab=f(1),trainPick=null;" gives S, tab and trainPick
  while ((m = varRe.exec(source))) for (const n of declaredNames(source, m.index + m[0].length)) if (!n.startsWith("_0x")) names.add(n);
  return [...names];
}

/** the names of one let/const/var statement starting at i (the first name); stops at the ";" that ends it */
function declaredNames(source, i) {
  const out = [];
  const id = /^[A-Za-z_$][\w$]*/;
  let expectName = true;
  let depth = 0;
  for (let n = 0; i < source.length && n < 200000; n++) {
    if (expectName) {
      while (/\s/.test(source[i])) i++;
      const m = id.exec(source.slice(i, i + 80));
      if (!m) break;
      out.push(m[0]);
      i += m[0].length;
      expectName = false;
      continue;
    }
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") {
      // skip a string (template parts are skipped as plain text)
      i++;
      while (i < source.length && source[i] !== c) i += source[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && c === ",") expectName = true;
    else if (depth === 0 && c === ";") break;
    i++;
  }
  return out;
}

/**
 * The renderer modules of the core, in a stable order.
 * @param {string} coreDir
 * @returns {BundleModule[]}
 */
function coreRendererModules(coreDir) {
  const list = [];
  for (const shared of ["kernel/events", "kernel/fill", "kernel/hooks", "kernel/patterns", "kernel/semver"]) {
    list.push({ id: shared, file: path.join(coreDir, shared + ".js") });
  }
  const dir = path.join(coreDir, "renderer");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js")).sort()) {
    list.push({ id: "renderer/" + f.replace(/\.js$/, ""), file: path.join(dir, f) });
  }
  return list;
}

module.exports = { buildRendererBundle, topLevelNames, coreRendererModules, globalsTable };
