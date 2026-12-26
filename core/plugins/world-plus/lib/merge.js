"use strict";

/**
 * The world of a new career, made from the game's real data plus the installed packs.
 *
 * mergeWorld(real, packs, opts) never changes `real` (the game keeps one shared copy of it): it works on a deep
 * copy and returns that, in the game's own format, so the game's generateLeague makes the career from it as usual.
 *
 * What it does, in this order:
 *   1. orgs of the game that a pack knows: roster, logo, colours, tag and coach from the pack
 *   2. orgs a pack says no longer exist (or never did): replaced by an existing org of the same region from a pack
 *   3. content creators (a pack says so) leave the pro rosters
 *   4. new orgs of the packs join their region (expand mode), up to `maxPerRegion` per region; no new regions
 *   5. every roster ends with at least 3 players: free players of the packs first, else the game makes one up
 *   6. free agents: the packs' players without a club (expand mode)
 *
 * A player the game already has keeps the game's own entry (its photo, rating corrections, titles); when he
 * moves to another club he keeps his rating (his old club's strength goes with him). A player only a pack has
 * becomes one of the game's "custom" players, with the rating from rating.js.
 */

const { fold, regionId, ageOn, yearsBetween, clamp, clone } = require("./util");
const { playerCategory } = require("./packs");
const { deriveRating, teamStrength } = require("./rating");
const { isMine } = require("./mine");

const DEFAULTS = {
  categories: ["rl-active"],
  mode: "expand",
  maxPerRegion: 128,
  freeAgents: true,
  maxFreeAgents: 400,
  maxRoster: 4,
  removeCreators: true,
  dropped: "free",
  photos: true,
  respectCustom: true,
  coaches: true,
  onDate: null,
};
const MIN_SQUAD = 3;
/** orgs in a region at most: room for every org of the packs (Europe has about 105 with the game's own and the legendary teams) */
const MAX_PER_REGION = 128;
const MAX_SQUAD = 7;
const DEFUNCT = new Set(["disbanded", "fake", "inactive"]);

/**
 * @param {any} real the game's real data (never changed)
 * @param {{ pack: any, assetDir?: string, source?: string }[]} packs in order: later packs win
 * @param {any} [options] see DEFAULTS, plus art(entry, rel) -> art key, placeholderLogo, silhouette (art keys),
 *   crest(name, usedTags, look) and portrait(name) (pictures drawn for a club or a player without one),
 *   hubFreeAgents [{ handle, rating }], usedTags (Set), soften(rating), logoExists(file) (the game's logo files)
 */
function mergeWorld(real, packs, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const cats = new Set(opts.categories || []);
  const expand = opts.mode !== "fix";
  const out = clone(real) || {};
  const report = { corrected: [], replaced: [], added: [], defunctKept: [], moved: [], dropped: [], creators: [], fillers: 0, freeAgents: 0, warnings: [] };
  if (!Array.isArray(out.regions)) {
    report.warnings.push("the game's data has no regions: nothing changed");
    return { real: out, report };
  }
  const onDate = opts.onDate || out.fetched || null;
  const art = (entry, rel) => (opts.photos && rel && typeof opts.art === "function" ? opts.art(entry, rel) || null : null);
  packs = addOnlyPacks(packs, out);

  // ---------------------------------------------------------------- what the packs know
  /** fold(handle) -> { p, entry, cat, on } ; on = may be added to the world */
  const P = new Map();
  /** fold(org name / alias / id) -> { o, entry } (only packs whose own category is on) */
  const O = new Map();
  /** fold(org) -> coach name */
  const coachOf = new Map();
  // packs come low priority first: a later pack changes only what it says (a small corrections pack can
  // call someone a creator without wiping the rest of what a big pack knows about him)
  for (const entry of packs || []) {
    const pack = entry && entry.pack;
    if (!pack || !pack.manifest) continue;
    const packOn = cats.has(pack.manifest.category);
    if (packOn) {
      for (const o of pack.orgs || []) {
        const keys = [o.name, o.id, ...(o.aliases || [])].map(fold).filter(Boolean);
        const prev = keys.map((k) => O.get(k)).find(Boolean) || null;
        const rec = combineOrg(prev, { o: { ...o, fill: !!pack.manifest.fill }, entry });
        for (const k of new Set([...keys, fold(rec.o.name), ...(rec.o.aliases || []).map(fold)])) if (k) O.set(k, rec);
        if (o.coach) coachOf.set(fold(o.name), o.coach);
      }
      for (const s of pack.staff || []) if (s.team && s.role === "coach") coachOf.set(fold(resolveOrgName(pack, s.team)), s.name);
    }
    for (const p of pack.players || []) {
      const cat = playerCategory(pack.manifest.category, p);
      const keys = [p.handle, ...(p.aliases || [])].map(fold).filter(Boolean);
      const prev = keys.map((k) => P.get(k)).find(Boolean) || null;
      const rec = combinePlayer(prev, { p, entry, cat, packOn });
      rec.on = cats.has(rec.cat);
      for (const k of new Set([...keys, fold(rec.p.handle)])) P.set(k, rec);
    }
  }
  const isCreator = (name) => {
    const r = P.get(fold(name));
    return !!(r && r.packOn && opts.removeCreators && (r.p.status === "creator" || r.p.role === "creator"));
  };

  // ---------------------------------------------------------------- the game's orgs and players
  const hubFA = new Map((opts.hubFreeAgents || []).filter((f) => f && f.handle).map((f) => [fold(f.handle), f]));
  /** fold(name) -> { raw player entry, team } */
  const hubPlayer = new Map();
  const seats = [];
  for (const region of out.regions) {
    for (const team of region.teams || []) {
      const s = {
        kind: "hub",
        team,
        region: region.id,
        name: team.name,
        locked: !!(opts.respectCustom && team.custom),
        po: null,
        original: (team.players || []).slice(),
        claimed: [],
        strength: Number(team.strength) || 70,
      };
      for (const p of s.original) if (p && p.name && !hubPlayer.has(fold(p.name))) hubPlayer.set(fold(p.name), { raw: p, seat: s });
      if (!s.locked) {
        const m = O.get(fold(team.origName || team.name)) || O.get(fold(team.name));
        s.po = m || null;
      }
      seats.push(s);
    }
  }
  const usedTags = new Set([...(opts.usedTags || [])].map(String));
  for (const s of seats) if (s.team.abbrev) usedTags.add(String(s.team.abbrev));
  const hubOrgKeys = new Set(seats.flatMap((s) => [fold(s.team.name), fold(s.team.origName)]).filter(Boolean));

  /** can this roster name become a player of the world? */
  const resolvable = (h) => {
    const k = fold(h);
    if (!k) return false;
    const rec = P.get(k);
    if (rec) return rec.on || hubPlayer.has(k);
    return hubPlayer.has(k);
  };

  // ---------------------------------------------------------------- claims: one club per player
  /** fold(handle) -> seat */
  const claims = new Map();
  const claim = (s, h) => {
    const k = fold(h);
    if (!k || claims.has(k) || s.claimed.length >= MAX_SQUAD) return false;
    if (isCreator(h)) return false;
    claims.set(k, s);
    s.claimed.push(h);
    return true;
  };
  const release = (s) => {
    for (const h of s.claimed) if (claims.get(fold(h)) === s) claims.delete(fold(h));
    s.claimed = [];
  };

  // 0. clubs of the player's own world (the game's world editor) stay exactly as they are
  for (const s of seats) {
    if (!s.locked) continue;
    for (const p of s.original) if (p && p.name && !claims.has(fold(p.name))) claims.set(fold(p.name), s), s.claimed.push(p.name);
  }

  // your own orgs (World plus → My world) take their players first: a pro you put on your org is not kept by the
  // roster another pack gives his old club
  const ownWanted = new Set();
  for (const { o, entry } of O.values()) if (isMine(entry) && o.status === "active") for (const h of o.roster || []) ownWanted.add(fold(h));

  // 1. the game's orgs whose pack roster is known (an active org of the pack)
  for (const s of seats) {
    if (!s.po || DEFUNCT.has(s.po.o.status)) continue;
    const list = s.po.o.roster.filter(resolvable).filter((h) => !ownWanted.has(fold(h)) || isMine(s.po.entry));
    if (list.length >= 2) {
      for (const h of list) claim(s, h);
      s.packRoster = true;
    }
  }

  // 2. orgs of the packs that the game does not have: candidates for replacements and new places
  const candidates = [];
  const seenOrg = new Set();
  for (const { o, entry } of O.values()) {
    const key = fold(o.name);
    if (seenOrg.has(key)) continue;
    seenOrg.add(key);
    if (o.status !== "active" || !o.region || hubOrgKeys.has(key) || (o.aliases || []).some((a) => hubOrgKeys.has(fold(a)))) continue;
    if (!out.regions.some((r) => r.id === o.region)) continue;
    const c = { kind: "new", o, entry, region: o.region, name: o.name, claimed: [], po: { o, entry }, packRoster: true };
    candidates.push(c);
  }
  // the strongest first: tier, then the ratings the roster would get
  const guessRating = (c) => {
    const rs = c.o.roster.map((h) => P.get(fold(h))).filter((r) => r && r.on).map((r) => ratingFor(r, null, c.o).rating);
    return rs.length ? teamStrength(rs) : 0;
  };
  for (const c of candidates) c.guess = guessRating(c);
  // your own orgs first (they always get a place while the region has room), then the strongest; the orgs of the past
  // (manifest.fill) last: who plays for an org of today stays there
  const isFill = (c) => !!c.o.fill;
  candidates.sort((a, b) => isMine(b.entry) - isMine(a.entry) || isFill(a) - isFill(b) || (a.o.tier || 5) - (b.o.tier || 5) || b.guess - a.guess || a.name.localeCompare(b.name));
  /** @type {any[]} */ const past = [];
  for (const c of candidates) {
    for (const h of c.o.roster.filter(resolvable)) claim(c, h);
    if (c.claimed.length < MIN_SQUAD && c.o.pastRoster) past.push(c);
    else if (c.claimed.length < (isFill(c) ? 1 : MIN_SQUAD)) {
      release(c);
      c.dead = true;
    }
  }
  // after everybody else, as the orgs of the past
  for (const c of past) {
    release(c);
    for (const h of c.o.pastRoster.filter(resolvable)) claim(c, h);
    if (!c.claimed.length) c.dead = true;
  }
  const pool = candidates.filter((c) => !c.dead);
  const takeCandidate = (region, wanted) => {
    let i = wanted ? pool.findIndex((c) => c.region === region && fold(c.o.replaces) === fold(wanted)) : -1;
    // your own orgs come in addition: they never stand in for an org that is gone
    // (nor do the orgs of the past)
    if (i < 0) i = pool.findIndex((c) => c.region === region && !c.o.replaces && !isMine(c.entry) && !isFill(c));
    if (i < 0) i = pool.findIndex((c) => c.region === region && !isMine(c.entry) && !isFill(c));
    return i < 0 ? null : pool.splice(i, 1)[0];
  };

  // 3. orgs that no longer exist: an org of the packs takes the place
  for (const s of seats) {
    if (!s.po || !DEFUNCT.has(s.po.o.status)) continue;
    const c = takeCandidate(s.region, s.team.name);
    if (!c) {
      report.defunctKept.push(s.team.name);
      continue;
    }
    report.replaced.push({ from: s.team.name, to: c.name, region: s.region });
    s.replacedBy = c;
    s.packRoster = true;
    s.claimed = c.claimed;
    for (const h of s.claimed) claims.set(fold(h), s);
    s.po = c.po;
  }
  // pack orgs that name a game org they replace (renames, takeovers), even when the pack does not list the old one
  for (const c of pool.slice()) {
    if (!c.o.replaces) continue;
    const s = seats.find((x) => !x.locked && !x.replacedBy && !x.packRoster && x.region === c.region && fold(x.team.name) === fold(c.o.replaces));
    if (!s) continue;
    pool.splice(pool.indexOf(c), 1);
    report.replaced.push({ from: s.team.name, to: c.name, region: s.region });
    s.replacedBy = c;
    s.packRoster = true;
    s.claimed = c.claimed;
    for (const h of s.claimed) claims.set(fold(h), s);
    s.po = c.po;
  }

  // 4. new orgs: as many as the region has room for (expand mode only)
  const added = [];
  if (expand) {
    const counts = new Map(out.regions.map((r) => [r.id, (r.teams || []).length]));
    const max = clamp(Math.round(Number(opts.maxPerRegion) || 24), 16, MAX_PER_REGION);
    for (const c of pool) {
      if ((counts.get(c.region) || 0) >= max) {
        release(c);
        continue;
      }
      counts.set(c.region, (counts.get(c.region) || 0) + 1);
      added.push(c);
    }
  } else for (const c of pool) release(c);

  // 5. the game's orgs without a pack roster keep their players (not the creators, not the ones who moved)
  for (const s of seats) {
    if (s.packRoster) continue;
    for (const p of s.original) {
      if (!p || !p.name) continue;
      if (isCreator(p.name)) {
        report.creators.push({ name: p.name, from: s.team.name });
        continue;
      }
      const owner = claims.get(fold(p.name));
      if (owner && owner !== s) {
        report.moved.push({ name: p.name, from: s.team.name, to: owner.replacedBy ? owner.replacedBy.name : owner.name });
        continue;
      }
      claim(s, p.name);
    }
  }
  // players of the game's orgs that a pack roster left out
  for (const s of seats) {
    if (!s.packRoster) continue;
    for (const p of s.original) {
      if (!p || !p.name || claims.has(fold(p.name))) continue;
      if (isCreator(p.name)) report.creators.push({ name: p.name, from: s.team.name });
      else report.dropped.push({ name: p.name, from: s.team.name, raw: p, strength: s.strength });
    }
  }
  for (const s of seats) {
    if (!s.packRoster) continue;
    for (const p of s.original) {
      const owner = p && p.name ? claims.get(fold(p.name)) : null;
      if (owner && owner !== s) report.moved.push({ name: p.name, from: s.team.name, to: owner.replacedBy ? owner.replacedBy.name : owner.name });
    }
  }

  // ---------------------------------------------------------------- top up: at least three per roster
  const freePool = [];
  for (const [k, rec] of P) {
    if (!rec.on || claims.has(k) || k !== fold(rec.p.handle)) continue;
    if (rec.p.status !== "active" || rec.p.role === "coach" || rec.cat === "creators") continue;
    if (hubPlayer.has(k)) continue;
    freePool.push(rec);
  }
  const allSeats = [...seats.filter((s) => !s.locked), ...added];
  for (const s of allSeats) {
    if (s.claimed.length >= MIN_SQUAD) continue;
    const strength = s.kind === "hub" && !s.replacedBy ? s.strength : null;
    const region = s.region;
    const cands = freePool
      .filter((rec) => !claims.has(fold(rec.p.handle)))
      .map((rec) => ({ rec, r: ratingFor(rec, null, orgOf(rec)).rating, home: orgRegionOf(rec) === region }))
      .sort((a, b) => b.home - a.home || (strength == null ? b.r - a.r : Math.abs(a.r - strength) - Math.abs(b.r - strength)) || a.rec.p.handle.localeCompare(b.rec.p.handle));
    for (const c of cands) {
      if (s.claimed.length >= MIN_SQUAD) break;
      claim(s, c.rec.p.handle);
    }
  }

  // ---------------------------------------------------------------- the rosters, in the game's format
  const entryFor = (h, seat) => {
    const k = fold(h);
    const hub = hubPlayer.get(k);
    if (hub) {
      const raw = clone(hub.raw);
      // a pro who changes clubs keeps his rating: the game rates him from the club strength it gets
      if (hub.seat !== seat && raw.baseStrength == null && !raw.custom) raw.baseStrength = hub.seat.strength;
      return raw;
    }
    const rec = P.get(k);
    const anchorTeam = seat.kind === "hub" && !seat.replacedBy ? seat.strength : null;
    return customEntry(rec, anchorTeam, seat.po ? seat.po.o : orgOf(rec));
  };
  function customEntry(rec, anchorTeam, org) {
    const p = rec.p;
    const r = ratingFor(rec, anchorTeam, org);
    const key = p.photo ? art(rec.photoEntry || rec.entry, p.photo) : null;
    const photoKey = key || noPhoto(p.handle);
    return {
      name: p.handle,
      age: ageFor(p, rec.entry),
      nation: p.nation || null,
      custom: true,
      customId: `wp:${rec.entry.pack.manifest.id}:${fold(p.handle)}`,
      rating: r.rating,
      potential: r.potential,
      photo: photoKey ? "custom:" + photoKey : null,
    };
  }
  /** a player without a photo: a portrait drawn for him (opts.portrait(name) -> art key), else the silhouette */
  function noPhoto(name) {
    if (!opts.photos) return null;
    return (typeof opts.portrait === "function" && name && opts.portrait(name)) || opts.silhouette || null;
  }
  function ratingFor(rec, anchorTeam, org) {
    const p = rec.p;
    const fa = hubFA.get(fold(p.handle));
    let anchor = null;
    let anchorWhat = "";
    if (fa && Number.isFinite(Number(fa.rating))) {
      anchor = Number(fa.rating);
      anchorWhat = "the game's own rating of this free agent";
    } else if (anchorTeam != null) {
      anchor = anchorTeam;
      anchorWhat = "the game's club strength";
    }
    return deriveRating(
      {
        status: p.status,
        role: p.role,
        age: ageFor(p, rec.entry),
        tier: p.tier || (org && org.tier) || null,
        results: [...(p.results || []), ...((org && org.results) || [])],
        anchor,
        anchorWhat,
        rating: p.rating,
        potential: p.potential,
      },
      { soften: anchor == null ? opts.soften : null }
    );
  }
  function ageFor(p, entry) {
    const born = onDate ? ageOn(p.born, onDate) : null;
    if (born != null) return born;
    if (p.age != null) return Math.round(p.age + (onDate && entry.pack.manifest.date ? yearsBetween(entry.pack.manifest.date, onDate) : 0));
    return 20;
  }
  /** the pack org a player belongs to (its tier and results count for his rating), or null */
  function orgOf(rec) {
    if (!rec || !rec.p.team) return null;
    const m = O.get(fold(rec.p.team));
    return m ? m.o : null;
  }
  function orgRegionOf(rec) {
    const o = orgOf(rec);
    return o ? o.region : null;
  }

  const finish = (s, team) => {
    const players = s.claimed.map((h) => entryFor(h, s));
    while (players.length < MIN_SQUAD) {
      // nobody left in the packs: the game makes up a player, as it does for every club's fourth man
      const strength = Number(team.strength) || 65;
      players.push({ custom: true, customId: "wp:filler", age: 19, nation: null, rating: clamp(Math.round(strength - 6), 45, 90) });
      report.fillers++;
    }
    team.players = players;
  };

  for (const s of seats) {
    if (s.locked) continue;
    const team = s.team;
    const changes = [];
    if (s.replacedBy) {
      const c = s.replacedBy;
      // nothing of the old org stays: logo, colours, tag
      team.logo = null;
      team.colors = null;
      for (const k of ["abbrev", "logoLum", "logoLumLo", "logoLumHi", "logoSolid", "colorSource"]) delete team[k];
      dressTeam(team, c.o, c.entry, changes, true);
      team.name = c.o.name;
      team.custom = true;
      team.origName = null;
      team.major = false;
      delete team.coach;
      finish(s, team);
      team.strength = teamStrength(team.players.map(ratingOfEntry(team)));
    } else {
      if (s.po) dressTeam(team, s.po.o, s.po.entry, changes, false);
      const before = s.original.map((p) => p && p.name).join("|");
      finish(s, team);
      if (team.players.map((p) => p.name || "?").join("|") !== before) changes.push("roster");
    }
    // no logo, a logo file the game does not have, or one a pack calls wrong: a crest, else our placeholder
    const missing = !team.logo || (typeof team.logo === "string" && !team.logo.startsWith("custom:") && typeof opts.logoExists === "function" && !opts.logoExists(team.logo));
    const wrong = !s.replacedBy && s.po && s.po.o.badLogo && !String(team.logo || "").startsWith("custom:");
    if ((missing || wrong) && opts.photos && crestOn(team, !s.replacedBy)) {
      changes.push("crest");
    } else if ((missing || wrong) && opts.photos && opts.placeholderLogo) {
      setLogo(team, opts.placeholderLogo);
      changes.push("placeholder logo");
    }
    if (opts.coaches) {
      const coach = coachOf.get(fold(team.name));
      if (coach && team.coach !== coach) {
        team.coach = coach;
        changes.push("coach");
      }
    }
    if (changes.length && !s.replacedBy) report.corrected.push({ name: team.name, changes });
  }

  for (const c of added) {
    const region = out.regions.find((r) => r.id === c.region);
    const team = { name: c.o.name, seed: (region.teams || []).length + 1, major: false, strength: 0, logo: null, colors: null, players: [], custom: true, origName: null };
    dressTeam(team, c.o, c.entry, [], true);
    const s = { ...c, team };
    // a strength from the pack players first, so a filler fits the club
    team.strength = c.guess || 64;
    finish(s, team);
    team.strength = teamStrength(team.players.map(ratingOfEntry(team)));
    // no logo of its own: a crest drawn for it (its colours and tag with it), else the placeholder
    if (!team.logo && opts.photos && !crestOn(team) && opts.placeholderLogo) setLogo(team, opts.placeholderLogo);
    // no colours in the pack: the game picks them from the name, as for its own clubs
    if (!team.colors) delete team.colors;
    if (opts.coaches && coachOf.get(fold(team.name))) team.coach = coachOf.get(fold(team.name));
    region.teams.push(team);
    report.added.push({ name: team.name, region: c.region, strength: team.strength });
  }

  function dressTeam(team, o, entry, changes, fresh) {
    if (o.logo && opts.photos) {
      const key = art(entry, o.logo);
      if (key) {
        setLogo(team, key);
        changes.push("logo");
      }
    }
    if (o.colors) {
      if (!team.colors || team.colors.join() !== o.colors.join()) changes.push("colours");
      team.colors = o.colors.slice();
      delete team.colorSource;
    }
    if (o.tag && (fresh || team.custom) && !usedTags.has(o.tag)) {
      team.abbrev = o.tag;
      usedTags.add(o.tag);
    }
  }
  /**
   * a club without a logo of its own gets a crest drawn for it (opts.crest(name, usedTags, look) -> { key, colors, tag };
   * look: the club's own tag and colours when the pack has them, so the crest wears them). The crest's colours become
   * the club's and its tag the club's (unless it has some), so the crest, the kit and the scoreboard belong together.
   * keepTag: an org of the game stays with the tag the game gives it. false without opts.crest.
   */
  function crestOn(team, keepTag) {
    if (typeof opts.crest !== "function") return false;
    const c = opts.crest(team.name, usedTags, { abbrev: team.abbrev || null, colors: Array.isArray(team.colors) && team.colors.length >= 2 ? team.colors : null });
    if (!c || !c.key) return false;
    setLogo(team, c.key);
    if (!Array.isArray(team.colors) || !team.colors.length) {
      team.colors = c.colors.slice();
      delete team.colorSource;
    }
    if (!keepTag && !team.abbrev && c.tag && !usedTags.has(c.tag)) {
      team.abbrev = c.tag;
      usedTags.add(c.tag);
    }
    return true;
  }
  function setLogo(team, key) {
    team.logo = "custom:" + key;
    if (!team.custom) {
      team.custom = true;
      team.origName = team.origName || team.name;
    }
    for (const k of ["logoLum", "logoLumLo", "logoLumHi", "logoSolid"]) delete team[k];
  }

  // ---------------------------------------------------------------- three players and a sub
  // a club plays with three and has one sub, as the scene does: more (6 and more in some clubs, SUITRIC) go to the
  // free agents, the weakest first (when a new career is made: the clubs as they start)
  const maxRoster = Math.max(MIN_SQUAD, Math.round(Number(opts.maxRoster) || 0));
  const capped = [];
  if (opts.maxRoster) {
    for (const r of out.regions)
      for (const t of r.teams || []) {
        if (!Array.isArray(t.players) || t.players.length <= maxRoster || t.locked) continue;
        const rate = ratingOfEntry(t);
        const order = t.players.map((p, i) => ({ p, i, r: rate(p) })).sort((a, b) => b.r - a.r || a.i - b.i);
        const keep = new Set(order.slice(0, maxRoster).map((x) => x.i));
        for (const x of order.slice(maxRoster)) if (x.p && x.p.name) capped.push({ ...x.p, custom: true, customId: x.p.customId || "wp:capped:" + fold(x.p.name), rating: Math.round(x.r), potential: Math.max(Math.round(x.r), Number(x.p.potential) || 0) });
        t.players = t.players.filter((_, i) => keep.has(i));
        t.strength = teamStrength(t.players.map(rate));
      }
    report.capped = capped.length;
  }

  // ---------------------------------------------------------------- free agents
  const used = new Set();
  for (const r of out.regions) for (const t of r.teams || []) for (const p of t.players || []) if (p && p.name) used.add(fold(p.name));
  const extra = Array.isArray(out.customFreeAgents) ? out.customFreeAgents : [];
  for (const p of extra) if (p && p.name) used.add(fold(p.name));
  const fas = [];
  if (expand && opts.freeAgents) {
    for (const [k, rec] of P) {
      if (!rec.on || k !== fold(rec.p.handle) || used.has(k) || hubFA.has(k) || hubPlayer.has(k)) continue;
      if (rec.p.role === "coach") continue;
      const e = customEntry(rec, null, orgOf(rec));
      e.freeAgentOf = rec.cat;
      fas.push(e);
    }
  }
  for (const c of capped) if (!used.has(fold(c.name))) fas.push(c);
  if (opts.dropped === "free") {
    for (const d of report.dropped) {
      const k = fold(d.name);
      if (used.has(k) || hubFA.has(k) || fas.some((f) => fold(f.name) === k)) continue;
      const raw = d.raw || {};
      const rating = clamp(Math.round((raw.baseStrength || d.strength || 65) - 2), 45, 92);
      fas.push({ name: d.name, age: raw.born && onDate ? ageOn(raw.born, onDate) || raw.age || 21 : raw.age || 21, nation: raw.nation || null, custom: true, customId: "wp:dropped:" + k, rating, potential: rating, photo: noPhoto(d.name) ? "custom:" + noPhoto(d.name) : null, freeAgentOf: "dropped" });
    }
  }
  fas.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  const cap = Math.max(0, Math.round(Number(opts.maxFreeAgents) || 0));
  const chosen = [];
  for (const f of fas) {
    if (chosen.length >= cap || used.has(fold(f.name))) continue;
    used.add(fold(f.name));
    delete f.freeAgentOf;
    chosen.push(f);
  }
  if (chosen.length || extra.length) out.customFreeAgents = extra.concat(chosen);
  report.freeAgents = chosen.length;
  for (const d of report.dropped) delete d.raw;
  return { real: out, report };
}

/**
 * Packs that only add (manifest.addOnly): what they say about the game's own orgs and players is left out before the
 * merge, so the game's curated rosters stay as they are. Out go: their orgs the game has (by name or alias, also the
 * ones they call disbanded: no replacement), the game's rostered players (from their players and from the rosters of
 * their new orgs), and the coaches of the game's orgs. Their new orgs and free agents stay. Other packs are untouched.
 */
function addOnlyPacks(packs, real) {
  const list = packs || [];
  if (!list.some((e) => e && e.pack && e.pack.manifest && e.pack.manifest.addOnly)) return list;
  const orgKeys = new Set();
  const playerKeys = new Set();
  for (const r of real.regions || []) {
    for (const t of r.teams || []) {
      for (const n of [t.name, t.origName]) if (n) orgKeys.add(fold(n));
      for (const p of t.players || []) if (p && p.name) playerKeys.add(fold(p.name));
    }
  }
  const knownOrg = (o) => [o.name, o.id, ...(o.aliases || [])].some((n) => n && orgKeys.has(fold(n)));
  return list.map((e) => {
    if (!e || !e.pack || !e.pack.manifest || !e.pack.manifest.addOnly) return e;
    const p = e.pack;
    const orgs = (p.orgs || []).filter((o) => !knownOrg(o)).map((o) => ({ ...o, roster: (o.roster || []).filter((h) => !playerKeys.has(fold(h))) }));
    const players = (p.players || []).filter((x) => !playerKeys.has(fold(x.handle)) && !(x.aliases || []).some((a) => playerKeys.has(fold(a))));
    const staff = (p.staff || []).filter((s) => !(s.team && orgKeys.has(fold(resolveOrgName(p, s.team)))));
    return { ...e, pack: { ...p, orgs, players, staff } };
  });
}

/** an org known to two packs: the later one changes the fields it fills */
function combineOrg(prev, next) {
  if (!prev) return next;
  const a = prev.o;
  const b = next.o;
  // an org of the past that still plays today (Dignitas): today's roster stays, the old one is only for a world where
  // today's players are all elsewhere
  if (b.fill && !a.fill && a.status === "active" && (a.roster || []).length) return { ...prev, o: { ...a, pastRoster: (b.roster || []).slice() } };
  const o = { ...a };
  for (const k of ["tag", "region", "colors", "coach", "tier", "socials", "followers", "replaces"]) if (b[k] != null) o[k] = b[k];
  // the roster decides whether it is an org of the past (manifest.fill)
  if (b.roster && b.roster.length) Object.assign(o, { roster: b.roster.slice(), fill: b.fill });
  if (b.results && b.results.length) o.results = b.results.slice();
  if (b.statusGiven) o.status = b.status;
  o.badLogo = !!(a.badLogo || b.badLogo);
  o.aliases = [...new Set([...(a.aliases || []), ...(b.aliases || [])])];
  let entry = prev.entry;
  if (b.logo) {
    o.logo = b.logo;
    o.logoCredit = b.logoCredit;
    entry = next.entry;
  }
  return { o, entry };
}

/**
 * Two RL packs with the same handle can mean two people ("James" of WWLC, and a James who stopped years ago): one who
 * plays for a club now is not replaced by one without a club who stopped or comes from another country. Your own packs
 * always change what they say.
 */
function isNamesake(prev, next) {
  const rl = (/** @type {any} */ e) => /^rl-/.test(e.entry.pack.manifest.category);
  const a = prev.p;
  const b = next.p;
  if (!rl(prev) || !rl(next) || a.status !== "active" || !a.team || b.team) return false;
  return b.status === "inactive" || b.status === "retired" || !!(a.nation && b.nation && fold(a.nation) !== fold(b.nation));
}

/** a player known to two packs: the same way; his category follows the status he ends up with */
function combinePlayer(prev, next) {
  if (!prev) return { ...next, photoEntry: next.p.photo ? next.entry : null };
  const a = prev.p;
  const b = next.p;
  if (isNamesake(prev, next)) return prev;
  const p = { ...a };
  for (const k of ["name", "nation", "born", "age", "team", "tier", "rating", "potential", "socials", "followers"]) if (b[k] != null) p[k] = b[k];
  if (b.results && b.results.length) p.results = b.results.slice();
  if (b.statusGiven) {
    p.status = b.status;
    p.role = b.role;
  }
  let photoEntry = prev.photoEntry || null;
  if (b.photo) {
    p.photo = b.photo;
    p.photoCredit = b.photoCredit;
    photoEntry = next.entry;
  }
  const packOn = prev.packOn || next.packOn;
  // the category comes from the pack that knows him best: the later pack's, with the status he has now
  const cat = playerCategory(next.entry.pack.manifest.category, p);
  return { p, entry: next.entry, photoEntry, cat, packOn };
}

/** the rating an entry of the game's data will get (custom: its own; real: the club's strength) */
function ratingOfEntry(team) {
  return (p) => (p && p.custom && Number.isFinite(Number(p.rating)) ? Number(p.rating) : Number(p && p.baseStrength) || Number(team.strength) || 65);
}

/** an org name a staff entry gives (an org id of the pack, or the name itself) */
function resolveOrgName(pack, ref) {
  const k = fold(ref);
  const o = (pack.orgs || []).find((x) => fold(x.id) === k || fold(x.name) === k);
  return o ? o.name : ref;
}

/**
 * What the packs say about people and orgs, for Y and for names: handles, followers, staff names.
 * @param {{ pack: any }[]} packs @param {string[]} categories
 */
function buildIndex(packs, categories) {
  const cats = new Set(categories || []);
  const players = new Map();
  const orgs = new Map();
  const staff = [];
  const seenStaff = new Set();
  const addStaff = (name, role) => {
    if (!name || seenStaff.has(fold(name))) return;
    seenStaff.add(fold(name));
    staff.push({ name, role });
  };
  for (const entry of packs || []) {
    const pack = entry && entry.pack;
    if (!pack) continue;
    const packOn = cats.has(pack.manifest.category);
    for (const p of pack.players || []) {
      const cat = playerCategory(pack.manifest.category, p);
      if (!cats.has(cat)) continue;
      const s = p.socials || {};
      const next = { handle: p.handle, name: p.name || null, y: yHandle(s), followers: p.followers || null, status: p.status, category: cat, pack: pack.manifest.id };
      const prev = players.get(fold(p.handle));
      // a later pack changes what it knows, the rest stays
      if (prev) for (const k of Object.keys(next)) if (next[k] == null) next[k] = prev[k];
      players.set(fold(p.handle), next);
      if (p.role === "coach") addStaff(p.handle, "coach");
    }
    if (!packOn) continue;
    for (const o of pack.orgs || []) {
      orgs.set(fold(o.name), { name: o.name, y: yHandle(o.socials || {}), followers: o.followers || null, region: o.region || null, pack: pack.manifest.id });
      if (o.coach) addStaff(o.coach, "coach");
    }
    for (const s of pack.staff || []) addStaff(s.name, s.role);
  }
  return { players, orgs, staff };
}

/** the Y handle from a pack's socials: y, else x, else twitter; letters, digits and "_" only, at most 15 */
function yHandle(s) {
  const raw = s && (s.y || s.x || s.twitter);
  if (!raw) return null;
  const h = String(raw)
    .replace(/^https?:\/\/(www\.)?(twitter|x)\.com\//i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0]
    .replace(/[^A-Za-z0-9_]/g, "")
    .slice(0, 15);
  return h || null;
}

module.exports = { mergeWorld, buildIndex, yHandle, DEFAULTS, MIN_SQUAD, MAX_PER_REGION, regionId };
