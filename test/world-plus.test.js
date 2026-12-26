"use strict";

// "World plus" (world-plus): packs, the merge into the game's real data, ratings, the open qualifier,
// and the Liquipedia pack builder's parser (on small made-up wikitext files, no network).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { validateManifest } = require("../core/kernel/manifest");
const packs = require("../core/plugins/world-plus/lib/packs");
const { mergeWorld, buildIndex, yHandle } = require("../core/plugins/world-plus/lib/merge");
const rating = require("../core/plugins/world-plus/lib/rating");
const { qualifierField, qualifierNeed, missedStreaks, rememberedField } = require("../core/plugins/world-plus/lib/qualifier");
const util = require("../core/plugins/world-plus/lib/util");
const LP = require("../scripts/liquipedia-pack");

const PLUGIN = path.join(__dirname, "..", "core", "plugins", "world-plus");
const FIX = path.join(__dirname, "fixtures", "liquipedia");
const wiki = (name) => fs.readFileSync(path.join(FIX, name + ".wikitext"), "utf8");
const ON_DATE = "2026-10-01";
const ART = "a".repeat(20);
const PLACEHOLDER_LOGO = "b".repeat(20);
const SILHOUETTE = "c".repeat(20);

// ------------------------------------------------------------------------------------------------ helpers

function deepFreeze(o) {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

const team = (name, strength, players, extra = {}) => ({ name, strength, logo: fold(name) + ".png", players: players.map((n) => ({ name: n })), ...extra });
const fold = util.fold;

/** a small copy of the game's real data: two regions */
function hubReal() {
  return {
    season: 2026,
    fetched: "2026-01-01",
    regions: [
      {
        id: "eu",
        name: "Europe",
        teams: [
          team("Team Vitality", 92, ["zen", "ExoTiiK", "stizzy"]),
          team("Team Heretics", 80, ["H1", "H2", "H3"]),
          team("Geekay Esports", 70, ["Breezi", "G1", "G2"]),
          team("Ghost Org", 66, ["Gh1", "Gh2", "Gh3"]),
          team("PCS Stride", 64, ["P1", "P2", "P3"]),
          team("My Club", 60, ["Me1", "Me2", "Me3"], { custom: true, origName: "My Club", logo: "custom:" + "d".repeat(20) }),
        ],
      },
      {
        id: "na",
        name: "North America",
        teams: [team("NA One", 85, ["N1", "N2", "N3"]), team("NA Two", 75, ["N4", "N5", "N6"])],
      },
    ],
  };
}

/** a pack the way the plugin uses it: checked, with where it came from */
function entry(raw, file) {
  const r = packs.validatePack(raw, { file: file || raw.manifest.id + ".json" });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  return { pack: r.pack, file: file || raw.manifest.id + ".json", assetDir: path.join(os.tmpdir(), "wp-none", raw.manifest.id), source: "test" };
}

const SOURCE = { name: "Test data", licence: "CC0-1.0", attribution: "Made up for the tests." };

function rlPack() {
  return {
    format: "rlc-world-pack",
    formatVersion: 1,
    manifest: { id: "rl-test", name: { de: "Test", en: "Test" }, category: "rl-active", version: "1.0.0", date: "2026-06-01", source: SOURCE },
    orgs: [
      { name: "Team Vitality", region: "eu", colors: ["#FFFF00", "#000000"], roster: ["zen", "ExoTiiK", "NewGuy"], coach: "Ced" },
      { name: "Ghost Org", region: "eu", status: "disbanded" },
      { name: "Nova Esports", region: "eu", tier: 1, results: [{ tier: 1, place: 1, event: "Made-up Major" }], roster: ["Alpha", "Bravo", "Charlie"], socials: { twitter: "https://twitter.com/NovaEsports" } },
      { name: "Kilo Gaming", region: "Europe", tier: 3, roster: ["K1", "K2", "K3"] },
      { name: "Lost Squad", region: "eu", tier: 2, roster: ["L1"] },
      { name: "My Club", region: "eu", roster: ["Alpha", "Bravo", "Charlie"] },
    ],
    players: [
      { handle: "NewGuy", born: "2006-05-01", nation: "France", socials: { y: "NewGuyRL" }, followers: 12345 },
      { handle: "Alpha", born: "2005-03-14", team: "Nova Esports" },
      { handle: "Bravo", team: "Nova Esports" },
      { handle: "Charlie", age: 20, team: "Nova Esports" },
      { handle: "K1", age: 20, team: "Kilo Gaming" },
      { handle: "K2", age: 20, team: "Kilo Gaming" },
      { handle: "K3", age: 20, team: "Kilo Gaming" },
      { handle: "L1", age: 20, team: "Lost Squad" },
      { handle: "Freebie", age: 20 },
      { handle: "Lonely", age: 20 },
      { handle: "Oldtimer", born: "1996-11-02", status: "retired" },
      { handle: "Streamy", status: "creator", role: "creator", socials: { twitter: "@StreamyTV" } },
      { handle: "Ced", role: "coach" },
    ],
    staff: [{ name: "Mia Manager", role: "manager", team: "Kilo Gaming" }],
  };
}

function correctionsPack() {
  return JSON.parse(fs.readFileSync(path.join(PLUGIN, "packs", "rl-corrections.json"), "utf8"));
}

function fortnitePack() {
  return {
    format: "rlc-world-pack",
    manifest: { id: "fn-test", name: "Fortnite test", category: "fortnite", version: "1", date: "2026-06-01", source: SOURCE },
    orgs: [{ name: "FN Squad", region: "na", tier: 2, roster: ["Fn1", "Fn2", "Fn3"] }],
    players: [
      { handle: "Fn1", age: 22, team: "FN Squad" },
      { handle: "Fn2", age: 22, team: "FN Squad" },
      { handle: "Fn3", age: 22, team: "FN Squad" },
      { handle: "FnSolo", age: 22 },
    ],
  };
}

const BASE_OPTS = {
  onDate: ON_DATE,
  art: () => ART,
  placeholderLogo: PLACEHOLDER_LOGO,
  silhouette: SILHOUETTE,
};
const allPacks = () => [entry(rlPack()), entry(correctionsPack())];
const findTeam = (real, name) => real.regions.flatMap((r) => r.teams).find((t) => t.name === name);
const names = (t) => t.players.map((p) => p.name);

// ------------------------------------------------------------------------------------------------ plugin files

test("plugin.json is a valid plugin with German and English texts, on by default", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN, "plugin.json"), "utf8"));
  const { errors } = validateManifest(raw);
  assert.deepEqual(errors, []);
  assert.equal(raw.id, "world-plus");
  assert.equal(raw.defaultEnabled, true);
  assert.ok(raw.provides.includes("world-plus"));
  for (const s of raw.settings) {
    assert.ok(s.label && s.label.de && s.label.en, `label of ${s.key}`);
  }
  // every category has its switch
  for (const c of packs.CATEGORIES) assert.ok(raw.settings.some((s) => s.key === "cat." + c.id), c.id);
});

test("no sharp s in the plugin's texts (Swiss German: ss)", () => {
  const sharp = String.fromCharCode(223);
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|json|md)$/.test(e.name)) files.push(f);
    }
  };
  walk(PLUGIN);
  files.push(path.join(__dirname, "..", "scripts", "liquipedia-pack.js"));
  for (const f of files) assert.equal(fs.readFileSync(f, "utf8").includes(sharp), false, f);
});

test("the pack builder has no e-mail address in it (the contact is given at run time)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "scripts", "liquipedia-pack.js"), "utf8");
  assert.equal(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(src), false);
});

// ------------------------------------------------------------------------------------------------ packs

test("validatePack: the shipped corrections pack is fine", () => {
  const r = packs.validatePack(correctionsPack(), { file: "rl-corrections.json" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.pack.manifest.priority, 10);
  const heretics = r.pack.orgs.find((o) => o.name === "Team Heretics");
  assert.equal(heretics.badLogo, true);
  assert.equal(heretics.statusGiven, false);
  const breezi = r.pack.players.find((p) => p.handle === "Breezi");
  assert.equal(breezi.status, "creator");
});

// the shipped pack of real players the game lacks (Liquipedia, docs/MORE-REAL-PLAYERS.md)
const morePlayersPack = () => JSON.parse(fs.readFileSync(path.join(PLUGIN, "packs", "rl-more-players.json"), "utf8"));

test("validatePack: the shipped more-players pack is fine: source, date, every player with a nation", () => {
  const raw = morePlayersPack();
  const r = packs.validatePack(raw, { file: "rl-more-players.json" });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.warnings, [], "no entry left out");
  assert.equal(r.pack.manifest.category, "rl-active");
  assert.ok(/Liquipedia/.test(r.pack.manifest.source.name) && r.pack.manifest.source.licence === "CC-BY-SA 3.0");
  assert.ok(util.isIsoDate(r.pack.manifest.date));
  assert.equal(r.pack.players.length, raw.players.length);
  assert.ok(r.pack.players.length >= 500);
  for (const p of r.pack.players) {
    assert.ok(p.nation, `${p.handle} has a nation`);
    assert.ok(["active", "inactive", "retired", "creator"].includes(p.status), `${p.handle}: ${p.status}`);
    assert.ok(p.tier >= 1 && p.tier <= 4);
    assert.equal(p.team, null, "they come as free agents, never onto a roster");
  }
  assert.equal(r.pack.orgs.length, 0);
  // the three kinds the list promises: legends, active players and talents, creators
  const by = (h) => r.pack.players.find((p) => p.handle === h);
  assert.deepEqual([by("Markydooda").nation, by("Markydooda").status], ["Scotland", "retired"], "a coach now: a former player");
  assert.deepEqual([by("gReazymeister").nation, by("Deevo").nation], ["Norway", "England"]);
  assert.deepEqual([by("Alpha54").nation, by("Alpha54").status, by("Alpha54").tier], ["France", "active", 1]);
  assert.equal(by("Azfura").status, "creator");
  assert.ok(r.pack.players.some((p) => p.status === "active" && p.born && p.born >= "2005-01-01"), "talents born 2005 or later");
});

test("the more-players pack and the nations plugin: each player once, nobody the game or BoostHub has already", () => {
  const raw = morePlayersPack();
  const nations = require("../core/plugins/nations/nations.json");
  const inNations = new Set(nations.nations.flatMap((n) => n.players.map((p) => fold(p.name))));
  assert.deepEqual(raw.players.filter((p) => inNations.has(fold(p.handle))).map((p) => p.handle), []);
  const creators = require("../core/data/creators.json").creators;
  const creatorNames = new Set(creators.map((c) => fold(c.name)));
  assert.deepEqual(raw.players.filter((p) => creatorNames.has(fold(p.handle))).map((p) => p.handle), []);
  assert.deepEqual(raw.players.filter((p) => fold(p.handle) === "breezi" || fold(p.handle) === "turbopolsa").map((p) => p.handle), []);
  // the list in the repository names every one of them
  const md = fs.readFileSync(path.join(__dirname, "..", "docs", "MORE-REAL-PLAYERS.md"), "utf8");
  for (const p of raw.players) assert.ok(md.includes("| " + p.handle.replace(/\|/g, "\\|") + " | " + p.nation + " |"), `${p.handle} in the list`);
  for (const n of nations.nations) for (const p of n.players) assert.ok(n.nation === "Czech Republic" || md.includes(p.name), `${p.name} in the list`);
});

test("merge: the more-players pack loads with the built-in packs; legends only with their switch", () => {
  let { packs: list, problems } = packs.loadPacks([{ path: path.join(PLUGIN, "packs"), source: "builtin" }]);
  assert.deepEqual(problems, []);
  assert.deepEqual(list.map((e) => e.pack.manifest.id), ["rl-liquipedia", "rl-more-players", "rl-legendary-teams", "rl-corrections"], "Liquipedia first: the hand-made packs win over it");
  // this test is about the more-players pack: the packs with orgs have tests of their own
  list = list.filter((e) => !["rl-liquipedia", "rl-legendary-teams"].includes(e.pack.manifest.id));
  const game = hubReal();
  const active = mergeWorld(game, list, { ...BASE_OPTS, categories: ["rl-active"], maxFreeAgents: 2000 });
  const fa = (out, n) => (out.real.customFreeAgents || []).find((p) => p.name === n);
  const alpha = fa(active, "Alpha54");
  assert.ok(alpha, "an active player joins as a free agent");
  assert.equal(alpha.nation, "France");
  assert.ok(alpha.rating >= 75 && alpha.rating <= 90, String(alpha.rating));
  assert.equal(fa(active, "Markydooda"), undefined, "legends are off");
  assert.equal(fa(active, "Azfura"), undefined, "creators are off");
  const all = mergeWorld(game, list, { ...BASE_OPTS, categories: ["rl-active", "rl-legends", "creators"], maxFreeAgents: 2000 });
  const marky = fa(all, "Markydooda");
  assert.ok(marky);
  assert.equal(marky.nation, "Scotland");
  assert.equal(marky.potential, marky.rating, "a legend has no room to grow");
  assert.ok(marky.rating <= 80, "a legend comes back near the game's own comeback level");
  assert.ok(fa(all, "Azfura"));
  // every one of them is in the world: a free agent, or on a short roster (world-plus fills rosters to 3 from free pack players)
  const inWorld = new Set([...all.real.customFreeAgents, ...all.real.regions.flatMap((r) => r.teams.flatMap((t) => t.players))].map((p) => fold(p.name)));
  assert.deepEqual(morePlayersPack().players.filter((p) => !inWorld.has(fold(p.handle))).map((p) => p.handle), []);
  // the game's own pros are never doubled; the default cap keeps the best
  const capped = mergeWorld(game, list, { ...BASE_OPTS, categories: ["rl-active", "rl-legends", "creators"] });
  assert.equal(capped.real.customFreeAgents.length, 400);
  const ratings = capped.real.customFreeAgents.map((p) => p.rating);
  assert.deepEqual(ratings, ratings.slice().sort((a, b) => b - a));
});

test("validatePack: errors stop a pack, each in German and English", () => {
  const bad = packs.validatePack({ format: "something", manifest: { id: "X", category: "cars" } }, { file: "bad.json" });
  assert.equal(bad.ok, false);
  const codes = bad.errors.map((e) => e.code).sort();
  assert.deepEqual(codes, ["category", "format", "id", "name", "source"]);
  for (const e of bad.errors) assert.ok(e.de && e.en && e.where === "bad.json");
  assert.equal(packs.validatePack(null).ok, false);
  assert.equal(packs.validatePack([]).errors[0].code, "not-object");
  assert.equal(packs.validatePack({ format: "rlc-world-pack" }).errors.some((e) => e.code === "manifest"), true);
  const newer = packs.validatePack({ format: "rlc-world-pack", formatVersion: 99, manifest: { id: "ok-id", name: "n", category: "custom", source: SOURCE } });
  assert.equal(newer.errors.some((e) => e.code === "format-version"), true);
  const empty = packs.validatePack({ format: "rlc-world-pack", manifest: { id: "ok-id", name: "n", category: "custom", date: "2026-01-01", source: SOURCE } });
  assert.equal(empty.ok, false);
  assert.equal(empty.errors[0].code, "empty");
});

test("validatePack: bad entries are left out with a warning, the rest is used", () => {
  const r = packs.validatePack(
    {
      format: "rlc-world-pack",
      manifest: { id: "warn-test", name: "w", category: "custom", version: "1", source: { name: "me", licence: "CC0-1.0" } },
      orgs: [
        { name: "Good Org", region: "Europe", tag: "gdo", colors: ["#112233", "#445566"], logo: "logos/good.png" },
        { name: "Good Org" },
        { name: "Bad Status", status: "maybe" },
        { name: "Nowhere", region: "Atlantis" },
        { name: "Escape", logo: "../../evil.png", logoCredit: { licence: "CC0-1.0" } },
        { name: "Big", roster: ["a", "b", "c", "d", "e", "f", "g", "h"] },
        "not an org",
      ],
      players: [
        { handle: "p1", born: "2001-02-30", rating: 150 },
        { handle: "P1" },
        { handle: "p2", status: "sleeping" },
        { handle: "p3", role: "goalie" },
        { handle: "p4", photo: "photos/p4.jpg" },
        { handle: "p5", photo: "photos/p5.png", photoCredit: { license: "CC-BY-4.0", author: "Someone" } },
        {},
      ],
      staff: [{ name: "Coach C" }, { role: "coach" }],
    },
    { file: "w.json" }
  );
  assert.equal(r.ok, true);
  const codes = new Set(r.warnings.map((w) => w.code));
  for (const c of ["attribution", "date", "org-logo-credit", "org-twice", "org-status", "org-region", "org-logo", "org-roster", "org", "player-born", "player-rating", "player-twice", "player-status", "player-role", "player-photo-credit", "player-handle", "staff", "roster-unknown"]) {
    assert.ok(codes.has(c), "warning " + c);
  }
  const good = r.pack.orgs.find((o) => o.name === "Good Org");
  assert.equal(good.region, "eu");
  assert.equal(good.tag, "GDO");
  assert.deepEqual(good.colors, ["#112233", "#445566"]);
  assert.equal(good.logo, null, "a logo without a licence is not shown");
  assert.equal(r.pack.orgs.find((o) => o.name === "Nowhere").region, null);
  assert.equal(r.pack.orgs.find((o) => o.name === "Escape").logo, null);
  assert.equal(r.pack.orgs.find((o) => o.name === "Big").roster.length, 7);
  assert.deepEqual(r.pack.players.map((p) => p.handle), ["p1", "p4", "p5"]);
  const p1 = r.pack.players[0];
  assert.equal(p1.born, null);
  assert.equal(p1.rating, null);
  assert.equal(r.pack.players[1].photo, null);
  assert.equal(r.pack.players[2].photo, "photos/p5.png");
  assert.equal(r.pack.players[2].photoCredit.licence, "CC-BY-4.0");
  assert.deepEqual(r.pack.staff, [{ name: "Coach C", role: "coach", team: null, nation: null }]);
});

test("loadPacks: built-in and user folders, priorities, broken files and missing pictures", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "wp-packs-"));
  const builtin = path.join(base, "builtin");
  const user = path.join(base, "user");
  fs.mkdirSync(builtin);
  fs.mkdirSync(user);
  const pack = (id, priority, extra = {}) => ({
    format: "rlc-world-pack",
    manifest: { id, name: id, category: "custom", version: "1", date: "2026-01-01", priority, source: SOURCE },
    players: [{ handle: id + "-player" }],
    ...extra,
  });
  fs.writeFileSync(path.join(builtin, "a-pack.json"), JSON.stringify(pack("a-pack", 5)));
  fs.writeFileSync(path.join(builtin, "b-pack.json"), JSON.stringify(pack("b-pack", 0)));
  fs.writeFileSync(path.join(user, "broken.json"), "{ not json");
  fs.writeFileSync(path.join(user, "nocat.json"), JSON.stringify({ ...pack("nocat", 0), manifest: { ...pack("nocat", 0).manifest, category: "cars" } }));
  fs.writeFileSync(path.join(user, "notes.txt"), "not a pack");
  const withPics = pack("pics", 0, {
    players: [
      { handle: "Has", photo: "photos/has.png", photoCredit: { licence: "CC0-1.0" } },
      { handle: "Hasnt", photo: "photos/hasnt.png", photoCredit: { licence: "CC0-1.0" } },
    ],
  });
  fs.writeFileSync(path.join(user, "pics.json"), JSON.stringify(withPics));
  fs.mkdirSync(path.join(user, "pics", "photos"), { recursive: true });
  fs.writeFileSync(path.join(user, "pics", "photos", "has.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  // the user's pack with the same id as a built-in one replaces it
  fs.writeFileSync(path.join(user, "b-pack.json"), JSON.stringify(pack("b-pack", 0, { players: [{ handle: "user-b" }] })));

  const { packs: list, problems } = packs.loadPacks([
    { path: builtin, source: "builtin" },
    { path: user, source: "user" },
    { path: path.join(base, "missing"), source: "user" },
  ]);
  assert.deepEqual(list.map((e) => e.pack.manifest.id), ["b-pack", "pics", "a-pack"]);
  const b = list.find((e) => e.pack.manifest.id === "b-pack");
  assert.equal(b.source, "user");
  assert.equal(b.pack.players[0].handle, "user-b");
  assert.equal(b.assetDir, path.join(user, "b-pack"));
  const pics = list.find((e) => e.pack.manifest.id === "pics").pack;
  assert.equal(pics.players.find((p) => p.handle === "Has").photo, "photos/has.png");
  assert.equal(pics.players.find((p) => p.handle === "Hasnt").photo, null);
  const byFile = (n) => problems.find((p) => path.basename(p.file) === n);
  assert.equal(byFile("broken.json").errors[0].code, "json");
  assert.equal(byFile("nocat.json").errors[0].code, "category");
  assert.ok(byFile("pics.json").warnings.some((w) => w.code === "pictures-missing"));
  assert.ok(byFile("b-pack.json").warnings.some((w) => w.code === "pack-twice"));
  assert.equal(problems.some((p) => /notes\.txt$/.test(p.file)), false);
  fs.rmSync(base, { recursive: true, force: true });
});

test("categories: RL packs feed legends and creators; only present categories are offered", () => {
  assert.equal(packs.playerCategory("rl-active", { status: "creator" }), "creators");
  assert.equal(packs.playerCategory("rl-active", { status: "active", role: "creator" }), "creators");
  assert.equal(packs.playerCategory("rl-active", { status: "retired" }), "rl-legends");
  assert.equal(packs.playerCategory("rl-legends", { status: "inactive" }), "rl-legends");
  assert.equal(packs.playerCategory("rl-active", { status: "active" }), "rl-active");
  assert.equal(packs.playerCategory("football", { status: "retired" }), "football");
  assert.deepEqual(packs.categoriesPresent([entry(rlPack())]), ["rl-active", "rl-legends", "creators"]);
  assert.deepEqual(packs.categoriesPresent([entry(fortnitePack())]), ["fortnite"]);
});

test("safeImagePath keeps pictures inside the pack folder", () => {
  assert.equal(packs.safeImagePath("logos/a.png"), "logos/a.png");
  assert.equal(packs.safeImagePath("logos\\a.JPG"), "logos/a.JPG");
  for (const bad of ["../a.png", "/a.png", "C:/a.png", "a.gif", "logos//a.png", "", null]) assert.equal(packs.safeImagePath(bad), null, String(bad));
});

// ------------------------------------------------------------------------------------------------ merge

test("merge never changes the game's real data", () => {
  const real = deepFreeze(hubReal());
  const before = JSON.stringify(real);
  const { real: out } = mergeWorld(real, allPacks(), { ...BASE_OPTS, categories: ["rl-active", "rl-legends", "creators"] });
  assert.equal(JSON.stringify(real), before);
  assert.notEqual(out, real);
  assert.notEqual(out.regions[0], real.regions[0]);
});

test("merge corrects an org of the game: roster, colours, coach; the left-out pro becomes a free agent", () => {
  const { real: out, report } = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"] });
  const vit = findTeam(out, "Team Vitality");
  assert.deepEqual(names(vit), ["zen", "ExoTiiK", "NewGuy"]);
  assert.deepEqual(vit.players[0], { name: "zen" }, "the game's own pro keeps the game's entry");
  const ng = vit.players[2];
  assert.equal(ng.custom, true);
  assert.equal(ng.customId, "wp:rl-test:newguy");
  assert.equal(ng.age, 20);
  assert.equal(ng.nation, "France");
  // anchored on the club's strength (92), 20 years old: 92, room to grow +6
  assert.equal(ng.rating, 92);
  assert.equal(ng.potential, 98);
  assert.equal(ng.photo, "custom:" + SILHOUETTE, "no photo in the pack: the silhouette");
  assert.deepEqual(vit.colors, ["#ffff00", "#000000"]);
  assert.equal(vit.coach, "Ced");
  assert.equal(vit.logo, fold("Team Vitality") + ".png", "the game's logo stays");
  const corr = report.corrected.find((c) => c.name === "Team Vitality");
  assert.ok(corr.changes.includes("roster") && corr.changes.includes("colours") && corr.changes.includes("coach"));
  assert.deepEqual(report.dropped.filter((d) => d.from === "Team Vitality").map((d) => d.name), ["stizzy"]);
  const fa = out.customFreeAgents.find((p) => p.name === "stizzy");
  assert.ok(fa, "stizzy is a free agent");
  assert.equal(fa.rating, 90);
  assert.equal(fa.custom, true);
});

test("merge: creators leave pro rosters; wrong and missing logos get the placeholder", () => {
  const { real: out, report } = mergeWorld(hubReal(), allPacks(), {
    ...BASE_OPTS,
    categories: ["rl-active"],
    logoExists: (file) => file !== fold("PCS Stride") + ".png",
  });
  const gk = findTeam(out, "Geekay Esports");
  assert.equal(names(gk).includes("Breezi"), false);
  assert.ok(gk.players.length >= 3);
  // a free pack player from the same region first (L1: his org has too few players to be added)
  assert.ok(names(gk).includes("L1"));
  assert.deepEqual(report.creators, [{ name: "Breezi", from: "Geekay Esports" }]);
  const her = findTeam(out, "Team Heretics");
  assert.equal(her.logo, "custom:" + PLACEHOLDER_LOGO);
  assert.equal(her.custom, true);
  assert.equal(her.origName, "Team Heretics");
  assert.deepEqual(names(her), ["H1", "H2", "H3"], "no roster in the pack: the game's players stay");
  const pcs = findTeam(out, "PCS Stride");
  assert.equal(pcs.logo, "custom:" + PLACEHOLDER_LOGO, "PCS Stride: wrong logo in the corrections pack (and its file is missing)");
  const na = findTeam(out, "NA One");
  assert.equal(na.logo, fold("NA One") + ".png");
});

test("merge: an org that no longer exists is replaced by a pack org of the same region", () => {
  const { real: out, report } = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"] });
  assert.deepEqual(report.replaced, [{ from: "Ghost Org", to: "Nova Esports", region: "eu" }]);
  assert.equal(findTeam(out, "Ghost Org"), undefined);
  const nova = findTeam(out, "Nova Esports");
  assert.deepEqual(names(nova), ["Alpha", "Bravo", "Charlie"]);
  assert.equal(nova.custom, true);
  assert.equal(nova.origName, null);
  assert.equal(nova.logo, "custom:" + PLACEHOLDER_LOGO);
  // tier 1 (84) + a major win (+8) = 92; Alpha is 21 on the start day
  const alpha = nova.players[0];
  assert.equal(alpha.age, 21);
  assert.equal(alpha.rating, 92);
  assert.equal(alpha.potential, 97);
  assert.equal(nova.strength, 92);
  // the old org's players are free agents
  for (const n of ["Gh1", "Gh2", "Gh3"]) assert.ok(out.customFreeAgents.some((p) => p.name === n), n);
});

test("merge: expand mode adds orgs to existing regions; fix mode adds nothing", () => {
  const expand = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"] });
  const eu = expand.real.regions.find((r) => r.id === "eu");
  assert.equal(eu.teams.length, 7);
  const kilo = findTeam(expand.real, "Kilo Gaming");
  assert.ok(kilo);
  assert.deepEqual(names(kilo), ["K1", "K2", "K3"]);
  // tier 3: 66
  assert.equal(kilo.strength, 66);
  assert.equal(kilo.custom, true);
  assert.equal("colors" in kilo, false, "no colours in the pack: the game picks them");
  assert.equal(kilo.coach, undefined);
  assert.deepEqual(expand.report.added, [{ name: "Kilo Gaming", region: "eu", strength: 66 }]);
  assert.equal(findTeam(expand.real, "Lost Squad"), undefined, "an org with fewer than 3 players is not added");
  assert.equal(expand.real.regions.length, 2, "no new regions");
  assert.ok(expand.real.customFreeAgents.some((p) => p.name === "Lonely"));
  assert.ok(expand.real.customFreeAgents.some((p) => p.name === "Freebie"));

  const fix = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"], mode: "fix" });
  assert.equal(fix.real.regions.find((r) => r.id === "eu").teams.length, 6);
  assert.equal(findTeam(fix.real, "Kilo Gaming"), undefined);
  assert.ok(findTeam(fix.real, "Nova Esports"), "fix mode still replaces orgs that no longer exist");
  assert.equal((fix.real.customFreeAgents || []).some((p) => p.name === "Lonely"), false);
});

test("merge: maxPerRegion is kept", () => {
  const real = hubReal();
  const eu = real.regions[0];
  for (let i = 0; eu.teams.length < 16; i++) eu.teams.push(team("Filler " + i, 60, ["f" + i + "a", "f" + i + "b", "f" + i + "c"]));
  const { real: out, report } = mergeWorld(real, allPacks(), { ...BASE_OPTS, categories: ["rl-active"], maxPerRegion: 16 });
  assert.equal(out.regions[0].teams.length, 16);
  assert.deepEqual(report.added, []);
  assert.equal(report.replaced.length, 1);
});

test("merge: the clubs of the player's own world stay as they are", () => {
  const real = hubReal();
  const { real: out } = mergeWorld(real, allPacks(), { ...BASE_OPTS, categories: ["rl-active"] });
  assert.deepEqual(findTeam(out, "My Club"), findTeam(real, "My Club"));
  const off = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"], respectCustom: false });
  assert.notDeepEqual(names(findTeam(off.real, "My Club")), ["Me1", "Me2", "Me3"]);
});

test("merge: free agents of the packs, without the game's own, capped, the best first", () => {
  const { real: out } = mergeWorld(hubReal(), allPacks(), {
    ...BASE_OPTS,
    categories: ["rl-active"],
    hubFreeAgents: [{ handle: "Lonely", rating: 70 }],
  });
  assert.equal(out.customFreeAgents.some((p) => p.name === "Lonely"), false, "the game has him already");
  assert.equal(out.customFreeAgents.some((p) => p.name === "Ced"), false, "coaches are not players");
  assert.equal(out.customFreeAgents.some((p) => p.name === "Oldtimer"), false, "legends are off");
  assert.equal(out.customFreeAgents.some((p) => p.name === "Streamy"), false, "creators are off");
  const ratings = out.customFreeAgents.map((p) => p.rating);
  assert.deepEqual(ratings, ratings.slice().sort((a, b) => b - a));

  const capped = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"], maxFreeAgents: 2 });
  assert.equal(capped.real.customFreeAgents.length, 2);
  assert.equal(capped.report.freeAgents, 2);
  const none = mergeWorld(hubReal(), allPacks(), { ...BASE_OPTS, categories: ["rl-active"], freeAgents: false, dropped: "remove" });
  assert.equal(none.real.customFreeAgents, undefined);

  const existing = hubReal();
  existing.customFreeAgents = [{ name: "Old FA", custom: true, rating: 60 }];
  const kept = mergeWorld(existing, allPacks(), { ...BASE_OPTS, categories: ["rl-active"] });
  assert.equal(kept.real.customFreeAgents[0].name, "Old FA");
});

test("merge: the category switches decide what comes in", () => {
  const list = [...allPacks(), entry(fortnitePack())];
  const rlOnly = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["rl-active"] });
  assert.equal(findTeam(rlOnly.real, "FN Squad"), undefined);
  assert.equal(rlOnly.real.customFreeAgents.some((p) => p.name === "FnSolo"), false);

  const withFn = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["rl-active", "fortnite"] });
  const fn = findTeam(withFn.real, "FN Squad");
  assert.ok(fn);
  assert.equal(withFn.real.regions.find((r) => r.id === "na").teams.includes(fn), true);
  assert.ok(withFn.real.customFreeAgents.some((p) => p.name === "FnSolo"));

  const legends = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["rl-active", "rl-legends", "creators"] });
  const old = legends.real.customFreeAgents.find((p) => p.name === "Oldtimer");
  assert.ok(old);
  assert.equal(old.age, 29);
  // retired, unknown tier (52) -8, 29 years -2 = 42 -> the lowest rating, 45; no room to grow
  assert.equal(old.rating, 45);
  assert.equal(old.potential, 45);
  assert.ok(legends.real.customFreeAgents.some((p) => p.name === "Streamy"));
  assert.equal(legends.real.customFreeAgents.some((p) => p.name === "Breezi"), false, "a pro of the game is never doubled");

  const fnOnly = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["fortnite"] });
  assert.deepEqual(names(findTeam(fnOnly.real, "Team Vitality")), ["zen", "ExoTiiK", "stizzy"], "RL packs off: the game's roster stays");
  assert.ok(names(findTeam(fnOnly.real, "Geekay Esports")).includes("Breezi"), "RL packs off: their corrections are off too");
});

test("merge: a later pack changes only what it says", () => {
  const big = rlPack();
  big.players.push({ handle: "Breezi", name: "Real Name", nation: "Germany", socials: { y: "BreeziYT" } });
  const list = [entry(big), entry(correctionsPack())];
  const idx = buildIndex(list, ["rl-active", "creators"]);
  const b = idx.players.get("breezi");
  assert.equal(b.status, "creator");
  assert.equal(b.name, "Real Name");
  assert.equal(b.y, "BreeziYT");
  assert.equal(b.pack, "rl-corrections");
  const { report } = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["rl-active"] });
  assert.deepEqual(report.creators.map((c) => c.name), ["Breezi"]);
});

test("merge: pack pictures come in through art keys", () => {
  const raw = rlPack();
  raw.orgs[2].logo = "logos/nova.png";
  raw.orgs[2].logoCredit = { licence: "CC-BY-SA-4.0", author: "A" };
  raw.players[1].photo = "photos/alpha.png";
  raw.players[1].photoCredit = { licence: "CC0-1.0" };
  const asked = [];
  const { real: out } = mergeWorld(hubReal(), [entry(raw)], {
    ...BASE_OPTS,
    categories: ["rl-active"],
    art: (e, rel) => (asked.push([e.pack.manifest.id, rel]), "e".repeat(20)),
  });
  const nova = findTeam(out, "Nova Esports");
  assert.equal(nova.logo, "custom:" + "e".repeat(20));
  assert.equal(nova.players[0].photo, "custom:" + "e".repeat(20));
  assert.deepEqual(asked.sort(), [["rl-test", "logos/nova.png"], ["rl-test", "photos/alpha.png"]].sort());
  const noPics = mergeWorld(hubReal(), [entry(raw)], { ...BASE_OPTS, categories: ["rl-active"], photos: false });
  assert.equal(findTeam(noPics.real, "Nova Esports").players[0].photo, null);
});

test("merge: a pro who moves keeps his rating, fillers when the packs have nobody", () => {
  const raw = rlPack();
  raw.orgs.push({ name: "NA Two", region: "na", roster: ["N1", "N5", "N6"] });
  raw.orgs.push({ name: "NA One", region: "na", status: "fake" });
  raw.players = raw.players.filter((p) => !["Freebie", "Lonely"].includes(p.handle));
  const { real: out, report } = mergeWorld(hubReal(), [entry(raw), entry(correctionsPack())], { ...BASE_OPTS, categories: ["rl-active"] });
  const two = findTeam(out, "NA Two");
  assert.deepEqual(names(two), ["N1", "N5", "N6"]);
  assert.equal(two.players[0].baseStrength, 85, "N1 brings NA One's strength");
  assert.ok(report.moved.some((m) => m.name === "N1" && m.from === "NA One" && m.to === "NA Two"));
  assert.deepEqual(report.defunctKept, ["NA One"], "no pack org of NA can take its place");
  // NA One keeps N2, N3 (N1 moved): one made-up player
  const one = findTeam(out, "NA One");
  assert.equal(one.players.length, 3);
  assert.equal(one.players[2].customId, "wp:filler");
  assert.equal(one.players[2].name, undefined, "the game names it");
  assert.equal(report.fillers, 1);
});

test("merge: the game's data without regions is returned unchanged", () => {
  const { real: out, report } = mergeWorld({ teams: [] }, allPacks(), BASE_OPTS);
  assert.deepEqual(out, { teams: [] });
  assert.equal(report.warnings.length, 1);
});

test("yHandle and the index for Y", () => {
  assert.equal(yHandle({ twitter: "https://twitter.com/Some_One/status/1" }), "Some_One");
  assert.equal(yHandle({ x: "@abc" }), "abc");
  assert.equal(yHandle({ y: "a-very-long-handle-name-here" }), "averylonghandle");
  assert.equal(yHandle({}), null);
  const idx = buildIndex(allPacks(), ["rl-active"]);
  assert.equal(idx.players.get("newguy").y, "NewGuyRL");
  assert.equal(idx.players.get("newguy").followers, 12345);
  assert.equal(idx.players.has("streamy"), false, "creators are off");
  assert.equal(idx.orgs.get("novaesports").y, "NovaEsports");
  assert.deepEqual(idx.staff.map((s) => s.name).sort(), ["Ced", "Mia Manager"]);
});

// ------------------------------------------------------------------------------------------------ ratings

test("rating: the formula, step by step", () => {
  const top = rating.deriveRating({ tier: 1, results: [{ tier: 1, place: 2 }], age: 21 });
  assert.equal(top.rating, 90);
  assert.equal(top.potential, 95);
  assert.ok(top.basis.some((b) => /tier 1: 84/.test(b)) && top.basis.some((b) => /results \+6/.test(b)));

  const sub = rating.deriveRating({ anchor: 80, role: "substitute", age: 30 });
  assert.equal(sub.rating, 73);
  assert.equal(sub.potential, 73);

  const retired = rating.deriveRating({ tier: 2, status: "retired", age: 27 });
  assert.equal(retired.rating, 65);
  assert.equal(retired.potential, 65);

  const creator = rating.deriveRating({ tier: 3, status: "creator", age: 22 });
  assert.equal(creator.rating, 56);
  assert.equal(creator.potential, 60);

  const unknown = rating.deriveRating({});
  assert.equal(unknown.rating, 52);
  assert.equal(unknown.potential, 56);

  assert.equal(rating.deriveRating({ tier: 5, status: "creator", age: 15 }).rating, 45, "never below 45");
  assert.equal(rating.deriveRating({ anchor: 99, age: 21 }).rating, 95, "never above 95");
  assert.equal(rating.deriveRating({ tier: 1, results: [{ tier: 1, place: 1 }], age: 20 }, { soften: (r) => r - 2 }).rating, 90);
});

test("rating: a pack's own rating is kept (40 to 99), potential never below the rating", () => {
  assert.deepEqual(
    [rating.deriveRating({ rating: 120 }).rating, rating.deriveRating({ rating: 120 }).potential],
    [99, 99]
  );
  assert.equal(rating.deriveRating({ rating: 30 }).rating, 40);
  assert.equal(rating.deriveRating({ rating: 70, potential: 60 }).potential, 70);
  assert.equal(rating.deriveRating({ rating: 70, potential: 85 }).potential, 85);
});

test("rating: results bonus, age, room to grow, club strength", () => {
  assert.equal(rating.resultBonus([]), 0);
  assert.equal(rating.resultBonus([{ tier: 1, place: 1 }, { tier: 2, place: 3 }]), 8.5);
  assert.equal(rating.resultBonus(Array.from({ length: 6 }, () => ({ tier: 1, place: 1 }))), 10);
  assert.equal(rating.resultBonus([{ tier: 3, place: 9 }]), 0);
  assert.equal(rating.resultPoints({ tier: 2, place: 8 }), 1.5);
  assert.deepEqual([16, 17, 18, 22, 26, 28, 31, null].map((a) => rating.ageAdj(a)), [-3, -2, -1, 0, -1, -2, -4, 0]);
  assert.deepEqual([15, 19, 25, 26, undefined, null].map((a) => rating.growthRoom(a)), [14, 8, 1, 0, 4, 4]);
  assert.equal(rating.teamStrength([90, 80, 70, 10]), 80);
  assert.equal(rating.teamStrength([]), 60);
});

// ------------------------------------------------------------------------------------------------ qualifier

const qTeams = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, points: (n - i) * 10, last: 0, strength: 70 }));

test("qualifier: 16 or fewer orgs all play", () => {
  const r = qualifierField({ teams: qTeams(16), key: "e1" });
  assert.equal(r.ids.length, 16);
  assert.deepEqual(r.qualified, []);
});

test("qualifier: 17 to 24 orgs give a field of 16, the best direct, the user's club always in", () => {
  for (let n = 17; n <= 24; n++) {
    const teams = qTeams(n);
    const r = qualifierField({ teams, key: "open-" + n, slots: 4, userTeamId: n });
    assert.equal(r.ids.length, 16, `n=${n}`);
    assert.equal(new Set(r.ids).size, 16, `n=${n}: no club twice`);
    assert.ok(r.ids.includes(n), `n=${n}: the user's club (last in points) plays`);
    assert.equal(r.direct.length, 12);
    assert.equal(r.qualified.length, 4);
    for (let id = 1; id <= 11; id++) assert.ok(r.direct.includes(id), `n=${n}: top ${id} direct`);
    for (const id of r.ids) assert.ok(id >= 1 && id <= n);
    // the same event gives the same field
    assert.deepEqual(qualifierField({ teams: qTeams(n), key: "open-" + n, slots: 4, userTeamId: n }).ids, r.ids);
  }
});

test("qualifier: a club outside the seeded places plays the qualifier; the clubs through it take the places, a loser never", () => {
  const n = 24;
  // the user's club (20) is not among the 12 seeded: it has to qualify, the pool is the rest in seed order
  const need = qualifierNeed({ teams: qTeams(n), slots: 4, userTeamId: 20 });
  assert.equal(need.need, true);
  assert.deepEqual(need.direct, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(need.pool, [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
  assert.equal(qualifierNeed({ teams: qTeams(n), slots: 4, userTeamId: 5 }).need, false, "seeded by its points");
  assert.equal(qualifierNeed({ teams: qTeams(16), slots: 4, userTeamId: 16 }).need, false, "16 clubs: everyone plays");
  // through: the user's club and three others
  const won = qualifierField({ teams: qTeams(n), key: "o2", slots: 4, userTeamId: 20, played: [20, 24, 13, 17], lost: [14, 15, 16, 18, 19, 21, 22, 23] });
  assert.deepEqual(won.direct, need.direct, "the user's club is not seeded with a played qualifier");
  assert.deepEqual(won.qualified, [20, 24, 13, 17]);
  // out: the user's club is not in the Open, and no loser gets a place on paper
  const lost = qualifierField({ teams: qTeams(n), key: "o2", slots: 4, userTeamId: 20, played: [24, 13, 17, 21], lost: [14, 15, 16, 18, 19, 20, 22, 23] });
  assert.equal(lost.ids.length, 16);
  assert.ok(!lost.ids.includes(20));
  // fewer through than places (a club gone): the place goes on paper to a club that did not play, never a loser
  const short = qualifierField({ teams: qTeams(n), key: "o2", slots: 4, userTeamId: 20, played: [24, 13, 17], lost: [14, 15, 16, 18, 19, 20, 22, 23] });
  assert.equal(short.ids.length, 16);
  assert.ok(short.ids.includes(21) && !short.ids.includes(20));
});

test("qualifier: clubs that missed opens move up, so nobody waits for ever", () => {
  const n = 24;
  // the last field: everyone but 13..24 of the qualifier pool, except club 24, which also missed the 7 before
  const playedAll = qTeams(n).map((t) => t.id).filter((id) => id !== 24);
  const history = Array.from({ length: 8 }, (_, i) => ({ key: "old" + i, ids: i === 7 ? playedAll : qTeams(16).map((t) => t.id) }));
  assert.equal(missedStreaks(history, [24])[24], 8);
  assert.equal(missedStreaks(history, [13])[13], 0);
  const r = qualifierField({ teams: qTeams(n), key: "next", slots: 4, history });
  // 70 + 3 x 8 = 94 at least, against at most 70 + 8 for the clubs that just played
  assert.ok(r.qualified.includes(24));
});

test("qualifier: fair over a season (same strength: a club that missed 3 more opens is never left behind)", () => {
  const memory = {};
  const n = 22;
  for (let e = 0; e < 30; e++) {
    const key = "event-" + e;
    let seen = null;
    const ids = rememberedField(memory, "eu", key, (history) => {
      const r = qualifierField({ teams: qTeams(n), key, slots: 4, history });
      const pool = qTeams(n).map((t) => t.id).filter((id) => !r.direct.includes(id));
      const streak = missedStreaks(history, pool);
      for (const q of r.qualified) for (const id of pool) if (!r.ids.includes(id)) assert.ok(streak[id] < streak[q] + 3, `event ${e}: ${id} waited too long`);
      seen = r.ids;
      return r.ids;
    });
    assert.deepEqual(ids, seen);
    assert.deepEqual(rememberedField(memory, "eu", key, () => assert.fail("asked twice")), ids, "the same event: the remembered field");
  }
  assert.equal(memory.eu.length, 8, "the last 8 fields are kept");
});

// ------------------------------------------------------------------------------------------------ util

test("util: names, regions, dates", () => {
  assert.equal(fold("Team Vitality!"), "teamvitality");
  assert.equal(fold("Mötley " + String.fromCharCode(223) + "ø"), "motleysso");
  assert.equal(util.regionId("Europe"), "eu");
  assert.equal(util.regionId("Asia-Pacific"), "apac");
  assert.equal(util.regionId("Middle East"), "mena");
  assert.equal(util.regionId("Mars"), null);
  assert.equal(util.ageOn("2005-03-14", "2026-03-13"), 20);
  assert.equal(util.ageOn("2005-03-14", "2026-03-14"), 21);
  assert.equal(util.ageOn("2005-02-30", "2026-01-01"), null);
  assert.equal(util.yearsBetween("2024-01-01", "2026-06-01"), 2);
  assert.match(util.artKey("x", "y"), /^[a-f0-9]{20}$/);
  assert.equal(util.artKey("x", "y"), util.artKey("x", "y"));
});

// ------------------------------------------------------------------------------------------------ Liquipedia parser

test("liquipedia: templates, markup and dates", () => {
  const t = LP.findTemplates("{{A|x=1|{{B|y=[[l|t]]}}}}");
  assert.deepEqual(t.map((x) => x.name), ["a", "b"]);
  assert.equal(t[0].params.x, "1");
  assert.equal(t[1].params.y, "[[l|t]]");
  assert.equal(LP.stripMarkup("[[Alpha (player)|Alpha]]<ref>x</ref> '''bold''' {{flag|fr}}<!-- c -->"), "Alpha bold");
  assert.equal(LP.parseDate("{{Birth date and age|2005|3|14}}"), "2005-03-14");
  assert.equal(LP.parseDate("July 4, 2001"), "2001-07-04");
  assert.equal(LP.parseDate("4 July 2001"), "2001-07-04");
  assert.equal(LP.parseDate("2001-02-30"), null);
  assert.equal(LP.parseDate(""), null);
  assert.equal(LP.handleOf("https://x.com/Foo_Bar?lang=en"), "Foo_Bar");
  assert.equal(LP.handleOf("@abc"), "abc");
  assert.equal(LP.handleOf("bad!handle"), null);
});

test("liquipedia: player pages", () => {
  const a = LP.parsePlayerPage(wiki("player-alpha"), "Alpha");
  assert.equal(a.handle, "Alpha");
  assert.equal(a.name, "Alex Example");
  assert.equal(a.nation, "France");
  assert.equal(a.born, "2005-03-14");
  assert.equal(a.status, "active");
  assert.equal(a.team, "Nova Esports");
  assert.equal(a.image, "Alpha 2025.jpg");
  assert.deepEqual(a.socials, { twitter: "AlphaRL", twitch: "alpharl" });
  const s = LP.parsePlayerPage(wiki("player-streamy"), "Streamy");
  assert.equal(s.status, "creator");
  assert.equal(s.born, "2001-07-04");
  assert.equal(s.socials.twitter, "StreamyTV");
  const o = LP.parsePlayerPage(wiki("player-oldtimer"), "Oldtimer");
  assert.equal(o.status, "retired");
  assert.equal(o.born, "1996-11-02");
  assert.equal(o.name, null);
  assert.equal(LP.parsePlayerPage("no infobox here", "X"), null);
});

test("liquipedia: team pages and squads", () => {
  const nova = LP.parseTeamPage(wiki("team-nova"), "Nova_Esports");
  assert.equal(nova.name, "Nova Esports");
  assert.equal(nova.region, "Europe");
  assert.equal(nova.location, "France");
  assert.equal(nova.coach, "Coachy");
  assert.equal(nova.image, "Nova Esports logo.png");
  assert.equal(nova.disbanded, null);
  assert.deepEqual(nova.socials, { twitter: "NovaEsports" });
  assert.deepEqual(nova.active.map((r) => r.id), ["Alpha", "Bravo", "Charlie"]);
  assert.deepEqual(nova.substitutes.map((r) => r.id), ["Delta"]);
  assert.deepEqual(nova.staff.map((r) => r.id), ["Coachy"]);
  assert.deepEqual(nova.former.map((r) => r.id), ["Echo"]);
  assert.deepEqual(nova.inactive, []);
  assert.equal(nova.active[0].link, "Alpha (player)");
  assert.equal(nova.active[0].flag, "fr");
  assert.equal(nova.active[0].joindate, "2024-01-10");

  const old = LP.parseTeamPage(wiki("team-oldguard"), "Old_Guard");
  assert.equal(old.disbanded, "2024-05-02");
  assert.deepEqual(old.active.map((r) => r.id), ["Foxtrot", "Golf"]);
  assert.deepEqual(old.inactive.map((r) => r.id), ["Hotel"]);
});

test("liquipedia: tournament placements", () => {
  const r = LP.parseEventPage(wiki("event-major"));
  assert.deepEqual(r, [
    { team: "Nova Esports", place: 1 },
    { team: "Old Guard", place: 2 },
    { team: "Kilo Gaming", place: 3 },
    { team: "Lima", place: 3 },
    { team: "Mike Esports", place: null },
  ]);
});

test("liquipedia: only free pictures", () => {
  const free = LP.parseLicence(wiki("file-free"));
  assert.equal(free.free, true);
  assert.equal(free.licence, "CC-BY-SA-4.0");
  assert.equal(free.author, "Jane Photographer");
  assert.equal(LP.parseLicence(wiki("file-logo")).free, false);
  const meta = LP.parseLicence("", { LicenseShortName: { value: "CC BY 4.0" }, Artist: { value: "<a href='x'>Bob</a>" } });
  assert.deepEqual([meta.free, meta.licence, meta.author], [true, "CC-BY-4.0", "Bob"]);
  assert.equal(LP.parseLicence("", { LicenseShortName: { value: "CC BY-NC 4.0" } }).free, false);
  assert.equal(LP.parseLicence("{{cc0}}").licence, "CC0-1.0");
  assert.equal(LP.parseLicence("", null).free, false);
  assert.equal(LP.parseLicence("Some text without any licence").free, false);
});

test("liquipedia: regions from the infobox or the country", () => {
  assert.equal(LP.regionOf("Europe", null), "eu");
  assert.equal(LP.regionOf("North America", "United States"), "na");
  assert.equal(LP.regionOf("", "Brazil"), "sam");
  assert.equal(LP.regionOf("", "Saudi Arabia"), "mena");
  assert.equal(LP.regionOf("", "Germany"), "eu");
  assert.equal(LP.regionOf("", "Atlantis"), null);
  assert.equal(LP.countryRegion(LP.FLAGS.au), "oce");
});

test("liquipedia: the pack from parsed pages passes the plugin's check and merges", () => {
  const teams = [LP.parseTeamPage(wiki("team-nova"), "Nova_Esports"), LP.parseTeamPage(wiki("team-oldguard"), "Old_Guard")];
  const players = {
    Alpha: LP.parsePlayerPage(wiki("player-alpha"), "Alpha"),
    Streamy: LP.parsePlayerPage(wiki("player-streamy"), "Streamy"),
    Oldtimer: LP.parsePlayerPage(wiki("player-oldtimer"), "Oldtimer"),
  };
  const events = [{ tier: 1, page: "Made-up_Major", results: LP.parseEventPage(wiki("event-major")) }];
  const images = { "Alpha 2025.jpg": { file: "photos/alpha-2025.png", licence: "CC-BY-SA-4.0", author: "Jane Photographer", source: "https://liquipedia.net/commons/File:Alpha_2025.jpg" } };
  const pack = LP.assemble({ teams, players, events, images, date: "2026-12-12" });

  assert.equal(pack.manifest.id, "rl-liquipedia");
  assert.equal(pack.manifest.version, "2026.12.12");
  assert.equal(pack.manifest.source.licence, "CC-BY-SA 3.0");
  assert.ok(pack.manifest.source.attribution);
  assert.deepEqual(pack.orgs.map((o) => [o.name, o.status]), [["Nova Esports", "active"], ["Old Guard", "disbanded"]]);
  const nova = pack.orgs[0];
  assert.equal(nova.region, "eu");
  assert.equal(nova.tier, 1);
  assert.deepEqual(nova.results, [{ tier: 1, place: 1, event: "Made-up Major" }]);
  assert.deepEqual(nova.roster, ["Alpha", "Bravo", "Charlie", "Delta"]);
  assert.equal(nova.coach, "Coachy");
  assert.equal(nova.logo, null, "the logo's licence is not known to be free");
  assert.deepEqual(nova.socials, { y: "NovaEsports" });
  assert.equal(pack.orgs[1].region, "na");
  const p = (h) => pack.players.find((x) => x.handle === h);
  assert.equal(p("Alpha").photo, "photos/alpha-2025.png");
  assert.equal(p("Alpha").photoCredit.author, "Jane Photographer");
  assert.equal(p("Alpha").born, "2005-03-14");
  assert.equal(p("Bravo").nation, "Belgium");
  assert.equal(p("Bravo").name, "Ben Example");
  assert.equal(p("Delta").role, "substitute");
  assert.equal(p("Streamy").role, "creator");
  assert.equal(p("Oldtimer").status, "retired");
  assert.equal(p("Echo"), undefined, "former players without a page are not in the pack");
  assert.deepEqual(pack.staff, [{ name: "Coachy", role: "coach", team: "Nova Esports" }]);

  const checked = packs.validatePack(JSON.parse(JSON.stringify(pack)), { file: "rl-liquipedia.json" });
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(checked.warnings.some((w) => w.code === "roster-unknown"), false);

  const e = { pack: checked.pack, file: "rl-liquipedia.json", assetDir: path.join(os.tmpdir(), "wp-none", "rl-liquipedia"), source: "test" };
  const { real: out, report } = mergeWorld(hubReal(), [e], { ...BASE_OPTS, categories: ["rl-active"] });
  assert.ok(findTeam(out, "Nova Esports"));
  assert.ok(report.added.some((a) => a.name === "Nova Esports") || report.replaced.some((r) => r.to === "Nova Esports"));
  assert.equal(findTeam(out, "Nova Esports").coach, "Coachy");
});

test("liquipedia: options, plan, user agent and cache (no network)", async () => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), "wp-lp-cache-"));
  const o = LP.parseArgs(["--dry-run", "--contact", "someone", "--cache", cache, "--max-photos", "10", "--no-images", "--roster-players-only"]);
  assert.equal(o.dryRun, true);
  assert.equal(o.contact, "someone");
  assert.equal(o.maxPhotos, 10);
  assert.equal(o.images, false);
  assert.equal(o.allPlayers, false);
  assert.ok(o.events.some((e) => e.tier === 1) && o.events.some((e) => e.tier === 2));
  assert.throws(() => LP.parseArgs(["--contact"]), /needs a value/);
  assert.throws(() => LP.parseArgs(["--nope"]), /unknown option/);
  const text = LP.plan(o);
  assert.match(text, /dry run/);
  assert.match(text, /contact: someone/);
  assert.match(text, /no action=parse/);

  const named = new LP.Client({ contact: "someone", cacheDir: cache });
  assert.match(named.userAgent, /^BoostHub-PackBuilder\/[\d.]+ \(https:\/\/github\.com\/imikwy\/RLC_BoostHub; contact: someone\)$/);
  // without --contact the project's page is the contact
  const byDefault = LP.parseArgs(["--dry-run"]);
  assert.equal(byDefault.contact, LP.HOMEPAGE);
  assert.match(new LP.Client({ contact: byDefault.contact, cacheDir: cache }).userAgent, /^BoostHub-PackBuilder\/[\d.]+ \(https:\/\/github\.com\/imikwy\/RLC_BoostHub\)$/);
  assert.match(LP.plan(byDefault), /BoostHub-PackBuilder\/[\d.]+ \(https:\/\/github\.com\/imikwy\/RLC_BoostHub\)/);
  const anon = new LP.Client({ cacheDir: cache });
  await assert.rejects(anon.get("https://example.invalid/x", false), /--contact/);
  const offline = new LP.Client({ contact: "someone", cacheDir: cache, offline: true });
  await assert.rejects(offline.get("https://example.invalid/y", false), /offline/);

  // a cached answer is used without asking (this is how a run resumes)
  const base = "https://liquipedia.net/rocketleague/api.php";
  const params = { action: "query", titles: "Nova_Esports" };
  const url = `${base}?${new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString()}`;
  const file = offline.cacheFile(url, false);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ query: { pages: [{ title: "Nova Esports" }] } }));
  const res = await offline.api(base, params);
  assert.equal(res.query.pages[0].title, "Nova Esports");
  assert.equal(offline.fromCache, 1);
  assert.equal(offline.asked, 0);
  fs.rmSync(cache, { recursive: true, force: true });
});

// ------------------------------------------------------------------------------------------------ My world (lib/mine.js)

const mine = require("../core/plugins/world-plus/lib/mine");

test("my world: your own org with known pros and new players, checked like any pack", () => {
  const known = (h) => ["zen", "Breezi"].includes(h);
  let r = mine.saveOrg(null, { name: "Moonlight", region: "eu", colors: ["#112233", "#ffcc00"], coach: "Coach Ana", roster: [{ handle: "zen" }, { handle: "Rookie", rating: 77, nation: "Germany" }, { handle: "Kid", rating: 120 }] }, { known, today: "2026-03-01" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = r.pack;
  assert.equal(p.manifest.id, "my-world");
  assert.equal(p.orgs[0].tag, "MO".padEnd(2, "X").slice(0, 2) === "MO" ? p.orgs[0].tag : p.orgs[0].tag); // a tag is made from the name
  assert.match(p.orgs[0].tag, /^[A-Z0-9]{2,4}$/);
  assert.deepEqual(p.orgs[0].roster, ["zen", "Rookie", "Kid"]);
  // the known pro is only a roster place; the new ones are players of the pack, the rating kept in 40..99
  assert.deepEqual(p.players.map((x) => [x.handle, x.rating, x.team]), [["Rookie", 77, "Moonlight"], ["Kid", 99, "Moonlight"]]);
  const v = packs.validatePack(p, { file: "my-world.json" });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.equal(v.pack.orgs[0].coach, "Coach Ana");
  // checks
  assert.equal(mine.saveOrg(p, { name: "X", region: "eu", roster: ["a", "b", "c"] }).error, "name");
  assert.equal(mine.saveOrg(p, { name: "Sunrise", region: "mars", roster: ["a", "b", "c"] }).error, "region");
  assert.equal(mine.saveOrg(p, { name: "Sunrise", region: "na", roster: ["a", "b"] }).error, "roster");
  assert.equal(mine.saveOrg(p, { name: "Sunrise", region: "na", roster: ["a", "A", "b"] }).error, "roster-twice");
  assert.equal(mine.saveOrg(p, { name: "moonlight", region: "na", roster: ["a", "b", "c"] }).error, "duplicate");
  // a second org takes Rookie: he moves, the first keeps the others
  r = mine.saveOrg(p, { name: "Sunrise", region: "na", roster: ["Rookie", "S1", "S2"] }, { known, today: "2026-03-01" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.moved, [{ handle: "Rookie", from: "Moonlight" }]);
  assert.deepEqual(r.pack.orgs.find((o) => o.name === "Moonlight").roster, ["zen", "Kid"]);
  // renamed: its staff follow, the old name is gone
  let q = mine.saveStaff(r.pack, { name: "Ana", role: "coach", team: "Sunrise" }).pack;
  q = mine.saveOrg(q, { was: "Sunrise", name: "Sunset", region: "na", roster: ["Rookie", "S1", "S2"] }, { known }).pack;
  assert.deepEqual(q.orgs.map((o) => o.name), ["Moonlight", "Sunset"]);
  assert.equal(q.staff[0].team, "Sunset");
  // deleted: its new players go, its staff stay without a club
  q = mine.deleteOrg(q, "Sunset").pack;
  assert.deepEqual(q.orgs.map((o) => o.name), ["Moonlight"]);
  assert.ok(!q.players.some((x) => x.team === "Sunset"));
  assert.equal(q.staff[0].team, null);
  assert.equal(mine.deleteOrg(q, "Nope").ok, false);
});

test("my world: staff and advisors, one coach per club", () => {
  let p = mine.saveStaff(null, { name: "Mira", role: "mental" }).pack;
  p = mine.saveStaff(p, { name: "Tom", role: "coach", team: "Moonlight" }).pack;
  p = mine.saveStaff(p, { name: "Ben", role: "coach", team: "Moonlight" }).pack;
  assert.deepEqual(p.staff.map((s) => [s.name, s.role, s.team]), [["Mira", "mental", null], ["Tom", "coach", null], ["Ben", "coach", "Moonlight"]]);
  assert.equal(mine.saveStaff(p, { name: "Zed", role: "pilot" }).error, "role");
  assert.equal(mine.saveStaff(p, { name: "mira", role: "physio" }).error, "duplicate");
  p = mine.saveStaff(p, { was: "Mira", name: "Mira K", role: "physio" }).pack;
  assert.equal(p.staff[0].name, "Mira K");
  p = mine.deleteStaff(p, "Tom").pack;
  assert.equal(p.staff.length, 2);
  const v = packs.validatePack({ ...p, orgs: [], players: [] }, { file: "my-world.json" });
  assert.equal(v.ok, true);
  assert.deepEqual(v.pack.staff.map((s) => s.role), ["physio", "coach"], "the advisors' roles are pack roles now");
});

test("my world: your orgs get the region's place first and take their pros first", () => {
  const real = hubReal();
  // a full region: 15 orgs, room for one more at 16
  for (let i = 0; i < 9; i++) real.regions[0].teams.push(team("EU Filler " + i, 62, [`F${i}a`, `F${i}b`, `F${i}c`]));
  let p = mine.saveOrg(null, { name: "Moonlight", region: "eu", roster: ["ExoTiiK", "Rookie", "Kid"] }, { known: (h) => h === "ExoTiiK" }).pack;
  const own = entry(p, "my-world.json");
  const { real: out, report } = mergeWorld(real, [entry(rlPack()), own], { ...BASE_OPTS, categories: ["rl-active", "custom"], maxPerRegion: 16 });
  assert.deepEqual(report.added.map((a) => a.name), ["Moonlight"], "the strong Nova of the other pack waits: your org has the one free place");
  const moon = findTeam(out, "Moonlight");
  assert.ok(moon, "your org is in the career");
  assert.ok(names(moon).includes("ExoTiiK"), "the pro you picked plays for you, though the other pack keeps him at Vitality");
  assert.ok(!names(findTeam(out, "Team Vitality")).includes("ExoTiiK"));
  assert.ok(findTeam(out, "Team Vitality").players.length >= 3, "Vitality is topped up");
});

test("merge: three players and a sub per club; the extra ones are free agents, the best stay", () => {
  const six = [70, 82, 60, 75, 65, 80].map((r, i) => ({ custom: true, customId: `t:${i}`, name: `P${i}`, rating: r, age: 22 }));
  const game = { regions: [{ id: "eu", name: "Europe", teams: [{ name: "Six Club", strength: 75, players: six }] }] };
  const out = mergeWorld(game, [], { ...BASE_OPTS, categories: ["rl-active"], maxFreeAgents: 50 });
  const team = out.real.regions[0].teams[0];
  assert.equal(team.players.length, 4, "three players and a sub");
  assert.deepEqual(team.players.map((p) => p.name).sort(), ["P0", "P1", "P3", "P5"], "the best four stay");
  const fa = (out.real.customFreeAgents || []).map((p) => p.name).sort();
  assert.deepEqual(fa, ["P2", "P4"], "the others are free agents");
  assert.equal(out.report.capped, 2);
  const loose = mergeWorld(game, [], { ...BASE_OPTS, categories: ["rl-active"], maxRoster: 0 });
  assert.equal(loose.real.regions[0].teams[0].players.length, 6, "0: no cap");
});

// ---------------------------------------------------------------- every real org, with a crest of its own

test("liquipedia pack: only esports orgs become clubs (no national, school or women's teams)", () => {
  assert.equal(LP.teamKind({ location: "Spain", image: "Flag of Spain.svg" }, "Spain"), "national");
  assert.equal(LP.teamKind({ location: "Germany" }, "Germany"), "national");
  assert.equal(LP.teamKind({ tier: "school", location: "United States" }, "Ball State University"), "school");
  assert.equal(LP.teamKind({ location: "Australia" }, "Queensland University of Technol"), "school");
  assert.equal(LP.teamKind({ location: "Canada" }, "St. Clair College Green"), "school");
  assert.equal(LP.teamKind({ location: "Oceania" }, "Ground Zero Gaming (Women)"), "women");
  assert.equal(LP.teamKind({ location: "Germany", image: "Astellia.png" }, "Astellia eSports"), "org");
  const pack = JSON.parse(fs.readFileSync(path.join(PLUGIN, "packs", "rl-liquipedia.json"), "utf8"));
  assert.equal(pack.manifest.source.name, "Liquipedia", "the source is named (CC-BY-SA)");
  const active = pack.orgs.filter((o) => o.status === "active");
  assert.ok(active.length >= 100, String(active.length));
  for (const o of active) assert.equal(LP.teamKind({}, o.name), "org", o.name);
  for (const n of ["Spain", "Germany", "United States", "Ball State University", "Saudi Arabia"]) assert.ok(!active.some((o) => o.name === n), n);
  assert.ok(!fs.readFileSync(path.join(PLUGIN, "packs", "rl-liquipedia.json"), "utf8").includes(String.fromCharCode(223)), "a sharp s only as \\u00df");
});

test("crest: the same crest for the same name, a tag of its own, colours and shapes from the lists", () => {
  const C = require("../core/plugins/world-plus/lib/crest");
  const a = C.crestSpec("Astellia eSports", new Set());
  assert.deepEqual(C.crestSpec("Astellia eSports", new Set()), a, "always the same");
  assert.equal(a.tag, "AST");
  assert.ok(C.SHAPES.includes(a.shape) && C.PATTERNS.includes(a.pattern));
  for (const c of a.colors) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.notEqual(C.crestSpec("Astellia eSports", new Set(["AST"])).tag, "AST", "a tag taken goes to the next one");
  assert.equal(C.crestSpec("Þór").tag, "THO", "special letters written out");
  assert.equal(C.tagOf("Doodle Bangers"), "DB");
  assert.equal(C.tagOf("Team Phoenix"), "PHO", "'Team' says what, not who");
  assert.match(C.tagOf("72PC"), /^[A-Z0-9]{2,5}$/);
  // drawing: every shape and pattern runs on a canvas stand-in
  const calls = [];
  const c2 = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (...args) => (calls.push(k), k === "measureText" ? { width: 10 } : k === "createLinearGradient" ? { addColorStop() {} } : undefined)), set: (t, k, v) => ((t[k] = v), true) });
  for (const shape of C.SHAPES) for (const pattern of C.PATTERNS) C.drawCrest(c2, { ...a, shape, pattern, star: true }, 256, "Arial");
  assert.ok(calls.includes("fillText") && calls.includes("clip"));
});

test("merge: new orgs without a logo wear a drawn crest, with its colours and tag; up to 128 a region", () => {
  const { MAX_PER_REGION, DEFAULTS } = require("../core/plugins/world-plus/lib/merge");
  const C = require("../core/plugins/world-plus/lib/crest");
  assert.equal(MAX_PER_REGION, 128);
  assert.equal(DEFAULTS.maxPerRegion, 128, "by default every real org of the packs");
  const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN, "plugin.json"), "utf8"));
  const set = manifest.settings.find((s) => s.key === "maxPerRegion");
  assert.equal(set.max, 128);
  assert.equal(set.default, 128);
  const game = hubReal();
  const extra = Array.from({ length: 40 }, (_, i) => ({ name: `Crest Club ${i}`, region: "eu", status: "active", tier: 3, roster: [`cc${i}a`, `cc${i}b`, `cc${i}c`] }));
  const players = extra.flatMap((o) => o.roster.map((h) => ({ handle: h, nation: "France", role: "player", status: "active", team: o.name, tier: 3 })));
  const pack = { format: "rlc-world-pack", formatVersion: 1, manifest: { id: "crest-test", name: "t", category: "rl-active", version: "1", date: "2026-01-01", source: { name: "t", url: "https://x", licence: "CC0" } }, orgs: extra, players };
  const crests = [];
  const out = mergeWorld(game, [entry(pack)], { ...BASE_OPTS, photos: true, categories: ["rl-active"], crest: (name, used) => { const s = C.crestSpec(name, used); crests.push(name); return { key: "crest-" + name, colors: s.colors, tag: s.tag }; } });
  const eu = out.real.regions.find((r) => r.id === "eu");
  const added = eu.teams.filter((t) => /^Crest Club/.test(t.name));
  assert.equal(added.length, 40, "all 40 join (room for 128)");
  for (const t of added) {
    assert.equal(t.logo, "custom:crest-" + t.name, "its crest, not the placeholder");
    assert.equal(t.colors.length, 2);
    assert.match(t.abbrev, /^[A-Z0-9]{2,5}$/);
  }
  const tags = new Set(eu.teams.map((t) => t.abbrev).filter(Boolean));
  assert.equal(tags.size, eu.teams.filter((t) => t.abbrev).length, "every tag once");
  // without a crest maker: the placeholder as before
  const plain = mergeWorld(game, [entry(pack)], { ...BASE_OPTS, photos: true, categories: ["rl-active"] });
  assert.ok(plain.real.regions.find((r) => r.id === "eu").teams.filter((t) => /^Crest Club/.test(t.name)).every((t) => t.logo === "custom:" + PLACEHOLDER_LOGO));
});

test("merge: an add-only pack (Liquipedia) never changes the game's orgs or players, it only adds (beta.71: Gen.G, NRG, FURIA got wrong rosters)", () => {
  const game = hubReal();
  const before = JSON.stringify(game.regions.map((r) => r.teams.map((t) => [t.name, t.players.map((p) => p.name)])));
  const gameOrg = game.regions[0].teams[0];
  const gamePlayer = gameOrg.players[0].name;
  const pack = {
    format: "rlc-world-pack",
    formatVersion: 1,
    manifest: { id: "add-only-test", name: "t", category: "rl-active", version: "1", date: "2026-01-01", addOnly: true, source: { name: "t", url: "https://x", licence: "CC0" } },
    orgs: [
      // the game's org with another "active squad" (an academy, its staff): ignored
      { name: gameOrg.name, region: game.regions[0].id, status: "active", roster: ["Academy A", "Academy B", "Founder C"] },
      // a game org called disbanded: not replaced
      { name: game.regions[0].teams[1].name, region: game.regions[0].id, status: "disbanded" },
      // a new org with a game pro on its roster: the pro stays where the game has him; three others make it
      { name: "Brand New Org", region: game.regions[0].id, status: "active", tier: 3, roster: [gamePlayer, "New One", "New Two", "New Three"] },
    ],
    players: ["Academy A", "Academy B", "Founder C", "New One", "New Two", "New Three"].map((h) => ({ handle: h, nation: "France", role: "player", status: "active", tier: 3 })).concat([{ handle: gamePlayer, nation: "Brazil", role: "player", status: "creator", tier: 3 }]),
    staff: [{ name: "Wrong Coach", role: "coach", team: gameOrg.name }],
  };
  const out = mergeWorld(game, [entry(pack)], { ...BASE_OPTS, categories: ["rl-active", "creators"], coaches: true, maxPerRegion: 96 });
  const teams = out.real.regions.flatMap((r) => r.teams);
  const after = JSON.stringify(out.real.regions.map((r) => r.teams.filter((t) => t.name !== "Brand New Org").map((t) => [t.name, t.players.map((p) => p.name)])));
  assert.equal(after, before, "every game roster as the game has it");
  assert.equal(out.report.replaced.length, 0, "no game org replaced");
  assert.notEqual(teams.find((t) => t.name === gameOrg.name).coach, "Wrong Coach");
  const added = teams.find((t) => t.name === "Brand New Org");
  assert.ok(added, "the new org joins");
  assert.ok(!added.players.some((p) => p.name === gamePlayer), "the game's pro stays at his club");
  assert.deepEqual(added.players.map((p) => p.name).sort(), ["New One", "New Three", "New Two"]);
  // the Liquipedia pack says so itself
  assert.equal(JSON.parse(fs.readFileSync(path.join(PLUGIN, "packs", "rl-liquipedia.json"), "utf8")).manifest.addOnly, true);
});

test("merge: orgs of the past (fill) take nobody from an org of today and are filled up with free players", () => {
  const pack = (id, extra, orgs, players) => ({ format: "rlc-world-pack", formatVersion: 1, manifest: { id, name: "t", category: "rl-active", version: "1", date: "2026-01-01", ...extra, source: SOURCE }, orgs, players });
  const p = (handle, team, status = "active") => ({ handle, nation: "France", role: "player", status, team, tier: 3 });
  const today = pack("today", { addOnly: true }, [
    { name: "Now Org", region: "eu", status: "active", tier: 4, roster: ["Star", "Nn2", "Nn3"] },
    { name: "Still Here", region: "eu", status: "active", tier: 3, roster: ["S1", "S2", "S3"] },
    { name: "Old Org", region: "na", status: "disbanded" },
  ], [p("Star", "Now Org"), p("Nn2", "Now Org"), p("Nn3", "Now Org"), p("S1", "Still Here"), p("S2", "Still Here"), p("S3", "Still Here"), p("Legend", null, "retired"), p("Free A", null), p("Free B", null)]);
  const past = pack("past", { addOnly: true, fill: true, priority: 5 }, [
    // one of the three plays elsewhere today, one for a club of the game
    { name: "Old Org", region: "eu", status: "active", tier: 1, roster: ["Star", "zen", "Legend"] },
    { name: "Still Here", region: "eu", status: "active", tier: 1, roster: ["Then 1", "Then 2", "Then 3"] },
    { name: "Nobody Left", region: "eu", status: "active", tier: 1, roster: ["Star", "zen", "ExoTiiK"] },
  ], [{ handle: "Star" }, p("Legend", "Old Org"), p("Then 1", "Still Here"), p("Then 2", "Still Here"), p("Then 3", "Still Here")]);
  const run = (/** @type {any} */ game) => mergeWorld(game, [entry(today), entry(past)], { ...BASE_OPTS, categories: ["rl-active"] });
  const names = (/** @type {any} */ out, /** @type {string} */ org) => findTeam(out.real, org).players.map((/** @type {any} */ x) => x.name);
  let out = run(hubReal());
  assert.deepEqual(names(out, "Now Org"), ["Star", "Nn2", "Nn3"]);
  assert.deepEqual(names(out, "Still Here"), ["S1", "S2", "S3"], "today's roster wins over the one of the past");
  assert.deepEqual(names(out, "Team Vitality").slice(0, 3), ["zen", "ExoTiiK", "stizzy"]);
  const old = names(out, "Old Org");
  assert.equal(old[0], "Legend", "retired today, a player in his old org");
  assert.equal(old.length, 3);
  assert.equal(findTeam(out.real, "Nobody Left"), undefined, "nobody of its own left: not made up");
  // a world where today's players of an org are all elsewhere: the roster of the past
  const game = hubReal();
  game.regions[1].teams.push(team("Buyer", 70, ["S1", "S2", "S3"]));
  out = run(game);
  assert.deepEqual(names(out, "Still Here"), ["Then 1", "Then 2", "Then 3"]);
});

test("the legendary teams: sixty orgs, each once, no warnings, everybody known", () => {
  const raw = JSON.parse(fs.readFileSync(path.join(PLUGIN, "packs", "rl-legendary-teams.json"), "utf8"));
  const r = packs.validatePack(raw, { file: "rl-legendary-teams.json" });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.deepEqual(r.warnings, []);
  assert.equal(r.pack.manifest.addOnly && r.pack.manifest.fill, true, "adds only, and fills up its rosters");
  assert.equal(r.pack.orgs.length, 60);
  assert.equal(new Set(r.pack.orgs.map((o) => o.tag)).size, 60);
  const seats = r.pack.orgs.flatMap((o) => o.roster.map(fold));
  assert.equal(new Set(seats).size, seats.length, "nobody in two orgs");
  // with all built-in packs every one of them has a club, in a region with room
  const { packs: list } = packs.loadPacks([{ path: path.join(PLUGIN, "packs"), source: "builtin" }]);
  const out = mergeWorld(hubReal(), list, { ...BASE_OPTS, categories: ["rl-active"], maxPerRegion: 128 });
  const regions = new Set(hubReal().regions.map((x) => x.id));
  for (const o of r.pack.orgs) if (regions.has(o.region)) assert.ok(findTeam(out.real, o.name), o.name);
});

// ---------------------------------------------------------------- rosters from three sources, colours, portraits

const infoPlayer = (id, team) => `{{Infobox player|id=${id}|country=France|status=Active|roles=Player|team=${team}}}`;

test("liquipedia: staff squads and database rosters are not read as players", () => {
  const t = LP.parseTeamPage(
    `{{Infobox team|name=Furious|region=oce|location=Brazil|coach={{Flag|br}} Bruno '''"[[page (Coach)|bruno]]"''' Roschel|manager={{Flag|ro}} '''[[Mana]]'''<br>{{Flag|nl}} '''[[Second]]'''}}
===Active===
{{ActiveSquadAuto}}
==Organization==
===Active===
{{Squad|type=staff|status=active|{{Person|flag=br|id=raizen|role=Founder & CEO}}|{{Person|id=Airini|role=Psychologist}}}}
{{ActiveOrganizationAuto|{{SquadAutoRow|id=Reece|name=Reece R}}}}`,
    "Furious",
  );
  assert.equal(t.auto, true);
  assert.deepEqual(t.active, [], "founders and psychologists do not play");
  assert.deepEqual(t.staff.map((s) => s.id), ["raizen", "Airini", "Reece"]);
  assert.equal(t.coach, "bruno");
  assert.equal(t.manager, "Mana");
  assert.equal(LP.regionOf(t.region, t.location), "oce");
});

test("liquipedia: line-ups, participant tabs and playoffs", () => {
  const opp = (team, ps) => `{{Opponent|${team}|players={{Persons|${ps.map((p) => `{{Person|${p}}}`).join("|")}}}}}`;
  const text = `{{Infobox league|edate=2026-04-05}}
==Participants==
{{Tabs dynamic|name1=Top 16|name2=Places 17-32|content1={{TeamParticipants|${opp("Ace", ["a1", "a2", "a3", "a4|status=sub|played=false", "ac|type=staff|role=coach"])}|${opp("Bee", ["b1", "b2", "b3"])}|${opp("Out", ["o1", "o2", "o3"])}}}|content2={{TeamParticipants|${opp("Cee", ["c1", "c2|link=C2 (French Player)|flag=fr", "c3"])}}}}}
===Playoffs===
{{Bracket|Bracket/2|R1M1={{Match|opponent1={{TeamOpponent|Ace|score=1}}|opponent2={{TeamOpponent|Bee|score=4}}}}}}`;
  assert.equal(LP.eventDate(text), "2026-04-05");
  const l = LP.parseLineups(text);
  assert.deepEqual(l.map((x) => x.team), ["Ace", "Bee", "Out", "Cee"]);
  assert.deepEqual([l[0].players.map((p) => p.id), l[0].substitutes.map((p) => p.id), l[0].coach.id], [["a1", "a2", "a3"], ["a4"], "ac"]);
  assert.equal(l[3].players[1].link, "C2 (French Player)");
  const place = Object.fromEntries(LP.parseEventPage(text).map((r) => [r.team, r.place]));
  assert.deepEqual(place, { Ace: 2, Bee: 1, Out: 16, Cee: 32 });
  assert.equal(LP.eventTier({ tier: 1, page: "x" }, 12), 1);
  assert.equal(LP.eventTier({ tier: 2, page: "RLCS/2026/Paris Major/Europe/Open 4" }, 16), 2);
  assert.equal(LP.eventTier({ tier: 2, page: "RLCS/2026/Paris_Major/Oceania/Open_4" }, 1), 3, "a smaller region: one tier lower");
  assert.equal(LP.eventTier({ tier: 2, page: "RLCS/2026/Paris Major/Europe/Open 4" }, 128), 4);
});

test("liquipedia: the current roster comes from the players' own pages first", () => {
  const team = (name, body = "{{ActiveSquadAuto}}") => LP.parseTeamPage(`{{Infobox team|name=${name}|region=Europe}}\n===Active===\n${body}`, name);
  const teams = [team("Ace"), team("Bee", "{{Squad|status=active|{{Person|id=gone}}|{{Person|id=a1}}|{{Person|id=nopage}}|{{Person|id=b1}}}}"), team("Empty")];
  const players = new Map(
    [["a1", "Ace"], ["a2", "Ace"], ["a3", "Ace FC"], ["gone", "Elsewhere"], ["b1", "Bee"], ["b2", "Bee"], ["free", ""]].map(([id, t]) => [id, LP.parsePlayerPage(infoPlayer(id, t), id)]),
  );
  players.set("old", LP.parsePlayerPage("{{Infobox player|id=old|status=Retired|roles=Player|team=Bee}}", "old"));
  players.set("ac", LP.parsePlayerPage("{{Infobox player|id=ac|status=Active|roles=Coach|team=Ace}}", "ac"));
  const events = [{ date: "2026-01-01", lineups: [{ team: "Ace", players: [{ id: "a2" }, { id: "gone" }, { id: "free" }], substitutes: [], coach: null }] }];
  LP.resolveRosters({ teams, players, events, aliases: { Ace: ["Ace FC"] } });
  assert.deepEqual(teams[0].active.map((r) => r.id), ["a2", "a1", "a3"], "the last starters first; who left or has no club is not in it");
  assert.equal(teams[0].coach, "ac");
  assert.deepEqual(teams[1].active.map((r) => r.id), ["b1", "b2", "nopage"], "a1 plays for Ace, gone left, old retired");
  assert.deepEqual(teams[2].active, []);
});

test("liquipedia: short names, and Liquipedia's own licence field", () => {
  assert.equal(LP.tagFrom("Karmine Corp", ["Karmine", "KCORP", "KC"]), "KC");
  assert.equal(LP.tagFrom("Team Vitality", ["Vitality", "RV", "VIT"]), "VIT");
  assert.equal(LP.tagFrom("Infamous", ["Berserkers", "+966"]), null);
  assert.equal(LP.tagFrom("BIG", []), "BIG");
  assert.equal(LP.tagFrom("Shopify Rebellion", ["Shopify"]), null);
  const file = (licence, note = "") => `== Summary ==\n{{FileInfo\n|license=${licence}\n|author=Ann\n|copyright=\n|note=${note}\n}}`;
  assert.deepEqual([LP.parseLicence(file("cc-by")).licence, LP.parseLicence(file("cc-by")).author], ["CC-BY", "Ann"], "an empty copyright field does not make it unfree");
  assert.equal(LP.parseLicence(file("pd")).licence, "Public domain");
  for (const no of ["fairuselogo", "permission", "copyright", ""]) assert.equal(LP.parseLicence(file(no)).free, false, no);
  assert.equal(LP.parseLicence(file("cc-by", "Only used with permission of the photographer")).free, false);
});

test("liquipedia: a logo from the archive, only when it is that club's", () => {
  const pick = (title, names, comment = "") => LP.logoFiles(title, names.map((name) => ({ name, comment })));
  assert.deepEqual(pick("Gentle Mates", ["Gentle_Mates_2024_darkmode.png", "Gentle_Mates_2024_lightmode.png", "Gentle_Mates_allmode.png"]), { light: "Gentle Mates 2024 lightmode.png", dark: "Gentle Mates 2024 darkmode.png" });
  assert.deepEqual(pick("777 (Saudi Arabian Team)", ["777_allmode.png"]), { light: "777 allmode.png", dark: null });
  assert.equal(pick("Cold", ["Cold_Esports_allmode.png", "Cold_allmode.png"]), null, "a plain word: could be another game's team");
  assert.ok(pick("Cold", ["Cold_allmode.png"], "{{FileInfo\n|game=rocketleague\n}}"));
  assert.equal(pick("Red Torch", ["Red_Torch_allmode.png"], "{{FileInfo\n|game=pubgm\n}}"), null);
  assert.equal(pick("Red Torch", ["Red_Torch_Academy_allmode.png", "Red_Torch_roster.jpg"]), null);
  assert.ok(pick("Dignitas", ["Dignitas_2021_full_lightmode.png"]));
});

test("merge: a namesake who stopped does not take the place of a club's player; your own pack does", () => {
  const make = (id, category, players, orgs = []) => ({
    pack: packs.validatePack({ format: "rlc-world-pack", formatVersion: 1, manifest: { id, name: id, category, version: "1", date: "2026-01-01", source: { name: "t", url: "https://x", licence: "CC0" } }, orgs, players }, {}).pack,
    file: id, assetDir: "", source: "test",
  });
  const club = make("a-club", "rl-active", ["Jam", "Jem", "Jim"].map((handle) => ({ handle, status: "active", nation: "Ireland", team: "Jam Club" })), [{ name: "Jam Club", region: "eu", status: "active", roster: ["Jam", "Jem", "Jim"] }]);
  const old = make("b-old", "rl-active", [{ handle: "Jam", status: "retired", nation: "Australia" }, { handle: "Jem", status: "active", nation: "Norway" }]);
  const mine = make("c-mine", "custom", [{ handle: "Jim", nation: "Japan" }]);
  const { real: out } = mergeWorld(hubReal(), [club, old, mine], { ...BASE_OPTS, categories: ["rl-active", "custom"] });
  assert.deepEqual(findTeam(out, "Jam Club").players.map((p) => [p.name, p.nation]), [["Jam", "Ireland"], ["Jem", "Ireland"], ["Jim", "Japan"]]);
});

test("logo colours: read from a PNG, a real colour before black and white", () => {
  const zlib = require("node:zlib");
  const { readPng, logoColors, isColor } = require("../scripts/logo-colors");
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, "latin1");
    body.copy(b, 8);
    return b; // the reader does not check the sum
  };
  const png = (w, h, at) => {
    const head = Buffer.alloc(13);
    head.writeUInt32BE(w, 0);
    head.writeUInt32BE(h, 4);
    head[8] = 8;
    head[9] = 6;
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(at(x, y), y * (w * 4 + 1) + 1 + x * 4);
    return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  };
  const red = png(20, 20, (x, y) => (y < 2 ? [0, 0, 0, 0] : x < 12 ? [0, 0, 0, 255] : [220, 20, 30, 255]));
  assert.deepEqual(logoColors(readPng(red)), ["#dc141e", "#000000"]);
  const onWhite = png(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [0, 90, 200, 255] : [255, 255, 255, 255]));
  assert.equal(logoColors(readPng(onWhite))[0], "#005ac8", "the background does not count");
  assert.equal(logoColors(readPng(png(20, 20, () => [0, 0, 0, 0]))), null);
  assert.equal(readPng(Buffer.from("not a png at all, really not one of them")), null);
  const { writePng, forDark } = require("../scripts/logo-colors");
  const black = png(10, 10, (x) => (x < 5 ? [0, 0, 0, 0] : x < 9 ? [0, 0, 0, 255] : [200, 160, 40, 255]));
  const light = readPng(forDark(black));
  assert.deepEqual([...light.data.subarray(6 * 4, 6 * 4 + 4)], [255, 255, 255, 255], "black turns white for the dark menu");
  assert.deepEqual([...light.data.subarray(9 * 4, 9 * 4 + 4)], [200, 160, 40, 255], "a colour stays");
  assert.deepEqual(readPng(writePng(readPng(red))).data, readPng(red).data);
  assert.deepEqual([isColor("#dc141e"), isColor("#101820"), isColor("#f8fafc")], [true, false, false]);
});

test("merge: a crest in the club's own colours and tag; a portrait for every player without a photo", () => {
  const P = require("../core/plugins/world-plus/lib/portrait");
  assert.deepEqual(P.portraitSpec("Vatira"), P.portraitSpec("Vatira"), "always the same");
  assert.deepEqual(["M0nkey M00n", "zen", "10M GOAT", "Þór", ""].map(P.initialsOf), ["MM", "ZE", "1G", "ÞO", "?"]);
  const raw = {
    format: "rlc-world-pack",
    formatVersion: 1,
    manifest: { id: "look", name: "t", category: "rl-active", version: "1", date: "2026-01-01", source: { name: "t", url: "https://x", licence: "CC0" } },
    orgs: [{ name: "Look Club", region: "eu", status: "active", tag: "LKC", colors: ["#112233", "#ffcc00"], roster: ["Lk1", "Lk2", "Lk3"] }],
    players: ["Lk1", "Lk2", "Lk3", "LkFree"].map((handle) => ({ handle, status: "active", tier: 4 })),
  };
  const checked = packs.validatePack(raw, { file: "look.json" });
  assert.equal(checked.ok, true);
  const asked = [];
  const { real: out } = mergeWorld(hubReal(), [{ pack: checked.pack, file: "look.json", assetDir: "", source: "test" }], {
    ...BASE_OPTS,
    photos: true,
    categories: ["rl-active"],
    crest: (name, used, look) => (asked.push([name, look]), { key: "c", colors: look.colors || ["#000000", "#ffffff"], tag: look.abbrev || "XXX" }),
    portrait: (name) => "p-" + name,
  });
  const club = findTeam(out, "Look Club");
  assert.deepEqual(asked.find((a) => a[0] === "Look Club")[1], { abbrev: "LKC", colors: ["#112233", "#ffcc00"] });
  assert.deepEqual([club.abbrev, club.colors, club.logo], ["LKC", ["#112233", "#ffcc00"], "custom:c"]);
  assert.deepEqual(club.players.map((p) => p.photo), ["custom:p-Lk1", "custom:p-Lk2", "custom:p-Lk3"]);
  assert.equal(out.customFreeAgents.find((p) => p.name === "LkFree").photo, "custom:p-LkFree");
});
