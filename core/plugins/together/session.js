// @ts-check
"use strict";

/**
 * A career together between hubs: the host's side (Host) and a member's (Member). No Electron, no network and no game
 * in here: lines, the career and the engine come in from main.js, or from a test with a hundred of them.
 *
 *   w:hello  { rev, sign, v }          member -> host: here I am, this is the world I have
 *   world / days (parcels)             host -> member: all of it, or what changed since
 *   w:me     { m, self, teamId, now }  member -> host: my own player's progress and decisions, what I am doing
 *   w:did    { ok, why }               host -> member: whether a decision was carried out
 *   match (parcel)                     member -> host: a match of my club that was played in my Rocket League (matches.js)
 *   m:did    { id, ok, why }           host -> member: it is in the world (or not)
 *   w:bye                              member -> host: my hub is on, but I am not in this career any more
 *   d:done   { date, done, owes }          member -> host: my day is over (or not yet)
 *   s:state  { ... }                   host -> all: who is here, what they do, how the day stands, the club's session
 */

const W = require("./world");
const D = require("./delta");
const CLOCK = require("./clock");
const M = require("./matches");

const VERSION = 1;
/** the host keeps the last days' changes: a member who was away gets just these, else the whole world */
const KEEP = 40;
const KEEP_BYTES = 4 * 1024 * 1024;
/** changes of who is here and what they do go out together, this often at most */
const SHARE_MS = 700;
/** people in one message */
const ROWS = 4;

const str = (/** @type {any} */ v, /** @type {number} */ max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);

class Host {
  /**
   * @param {{
   *   state: () => any, tell: (id: string, type: string, body: any) => void, parcel: (id: string, kind: string, data: Buffer, meta: any) => Promise<boolean>,
   *   engine?: any, now?: () => number, log?: any, countdown?: () => number, me: () => { name: string, face?: string },
   *   onReady?: () => void, clubOf?: (pid: number) => any, later?: (fn: () => void, ms: number) => void, onPeople?: () => void, open?: () => Set<number>, move?: (state: any, pid: number, teamId: number) => { ok: boolean, why?: string }
   * }} o
   */
  constructor(o) {
    this.o = o;
    this.now = o.now || Date.now;
    /** @type {Map<string, any>} */ this.people = new Map();
    this.rev = 0;
    this.index = null;
    this.sign = "";
    /** @type {{ rev: number, data: Buffer }[]} */ this.days = [];
    this.mine = { done: false, doneAt: 0, doing: "menu", since: 0 };
    this.sent = "";
    /** @type {Map<string, string>} */ this.rows = new Map();
    this.waiting = false;
  }

  /** the career opened: from here on changes are counted @param {number} [rev] */
  open(rev) {
    this.rev = rev || 1;
    const w = W.worldOf(this.o.state());
    this.index = D.index(w);
    this.sign = D.sign(this.index);
    this.days = [];
  }

  /** @param {{ id: string, name: string, pid: number, face?: string }} p */
  add(p) {
    const old = this.people.get(p.id) || { online: false, done: false, doneAt: 0, doing: "", since: 0, rev: 0, sending: false };
    this.people.set(p.id, { ...old, ...p });
    this.share();
  }
  drop(/** @type {string} */ id) {
    if (this.people.delete(id)) this.share();
  }

  online(/** @type {string} */ id, /** @type {boolean} */ on) {
    const p = this.people.get(id);
    if (!p || p.online === on) return;
    p.online = on;
    if (!on) (p.done = false), (p.doing = "");
    this.share();
    this.check();
  }

  /** the world may have changed (a day, a match, a transfer): everybody here gets what is new */
  changed() {
    const s = this.o.state();
    if (!s || !this.index) return false;
    const w = W.worldOf(s);
    const { delta, index } = D.diff(this.index, w);
    if (!delta) return false;
    this.index = index;
    this.sign = D.sign(index);
    this.rev++;
    this.days.push({ rev: this.rev, data: D.pack(delta) });
    let bytes = this.days.reduce((n, d) => n + d.data.length, 0);
    while (this.days.length > KEEP || (bytes > KEEP_BYTES && this.days.length > 1)) bytes -= /** @type {any} */ (this.days.shift()).data.length;
    for (const p of this.people.values()) if (p.online && p.rev) this.bring(p);
    return true;
  }

  /** the world to one member: what they miss, one parcel after the other */
  async bring(/** @type {any} */ p) {
    if (p.sending || !p.online) return;
    p.sending = true;
    try {
      while (p.online && p.rev !== this.rev) {
        const to = this.rev;
        const from = p.rev;
        const steps = from > 0 && from < to ? this.days.filter((d) => d.rev > from && d.rev <= to) : [];
        let ok;
        if (steps.length && steps[0].rev === from + 1) {
          // the days' lengths go in front of them: the head of a parcel has to stay small
          const head = Buffer.alloc(4 + 4 * steps.length);
          head.writeUInt32LE(steps.length, 0);
          steps.forEach((d, i) => head.writeUInt32LE(d.data.length, 4 + 4 * i));
          ok = await this.o.parcel(p.id, "days", Buffer.concat([head, ...steps.map((d) => d.data)]), { from, rev: to, sign: this.sign });
        } else ok = await this.o.parcel(p.id, "world", D.pack(W.worldOf(this.o.state())), { rev: to, sign: this.sign, pid: p.pid });
        if (!ok) break;
        p.rev = to;
      }
    } finally {
      p.sending = false;
    }
  }

  /** a member's message @param {string} id @param {string} type @param {any} b */
  got(id, type, b) {
    const p = this.people.get(id);
    if (!p || !b || typeof b !== "object") return false;
    if (type === "w:hello") {
      p.online = true;
      p.rev = b.v === VERSION && b.sign && Number(b.rev) > 0 && Number(b.rev) <= this.rev ? Number(b.rev) : 0;
      // a revision of another run of this career (the host opened an older save): all of it
      if (p.rev === this.rev && b.sign !== this.sign) p.rev = 0;
      if (p.rev === 0) p.rev = -1;
      p.fresh = true;
      this.bring(p);
      this.share(true); // somebody new sees at once who is here
    } else if (type === "w:bye") this.online(id, false);
    else if (type === "w:me") this.me(p, b);
    else if (type === "d:done") this.done(id, b.done === true && b.date === (this.o.state() || {}).currentDate, b.owes === true);
    else return false;
    return true;
  }

  me(/** @type {any} */ p, /** @type {any} */ b) {
    const s = this.o.state();
    if (b.doing !== undefined && str(b.doing, 16) !== p.doing) {
      p.doing = str(b.doing, 16);
      p.since = this.now();
    }
    if (!s) return;
    const me = W.byId(s.players, p.pid);
    if (!me) return;
    if (b.m) {
      const days = p.metAt ? Math.min(30, Math.round((Date.parse(s.currentDate) - Date.parse(p.metAt)) / 864e5)) : 3;
      W.accept(s, p.pid, b.m, { days: Math.max(0, days) });
      p.metAt = s.currentDate;
    }
    let did = null;
    if (b.self && typeof b.self === "object") {
      for (const k of W.SELF) if (k in b.self) {
        const v = b.self[k];
        if (k === "wage") me.wage = Math.max(0, Math.min(1e6, Number(v) || 0));
        else if (k === "contractSeasons") me.contractSeasons = Math.max(0, Math.min(5, Math.round(Number(v) || 0)));
        else if (v === null || v === undefined) delete me[k];
        else if (typeof v === "boolean" || typeof v === "number") me[k] = v;
        else me[k] = str(v, 32);
      }
      did = { ok: true };
    }
    if (b.teamId != null && Number(b.teamId) !== me.teamId && this.o.move) did = this.o.move(s, p.pid, Number(b.teamId));
    if (did) this.o.tell(p.id, "w:did", { ask: b.ask || 0, ...did });
    this.changed();
    this.share();
    this.check();
  }

  /** somebody ends the day; id null: the host */
  done(/** @type {string|null} */ id, /** @type {boolean} */ yes, /** @type {boolean} */ owes = false) {
    const p = id == null ? this.mine : this.people.get(id);
    if (!p) return;
    // a match of theirs is on its way here: the day waits for it
    p.owes = yes && owes ? this.now() : 0;
    if (p.done === yes) return;
    p.done = yes;
    p.doneAt = yes ? this.now() : 0;
    this.share();
    this.check();
  }

  doing(/** @type {string} */ what) {
    if (this.mine.doing === what) return;
    this.mine.doing = what;
    this.mine.since = this.now();
    this.share();
    this.check();
  }

  list() {
    const me = this.o.me();
    const open = this.o.open ? this.o.open() : new Set();
    return [{ id: "host", online: true, host: true, ...this.mine, name: me.name, pid: (this.o.state() || {}).userPlayerId }, ...this.people.values()].map((p) => ({ ...p, match: open.has(Number(p.pid)) }));
  }

  day() {
    return CLOCK.look(this.list(), { now: this.now(), countdown: this.o.countdown ? this.o.countdown() : undefined });
  }

  /** is it time? main.js calls it every second too (the countdown) */
  check() {
    const d = this.day();
    if (!d.go) return false;
    this.mine.done = false;
    for (const p of this.people.values()) p.done = false;
    if (this.o.onReady) this.o.onReady();
    this.changed();
    this.share();
    return true;
  }

  view() {
    const s = this.o.state() || {};
    const d = this.day();
    return {
      date: s.currentDate || "",
      season: s.season || 0,
      rev: this.rev,
      day: { here: d.here, done: d.done, why: d.why, left: d.until ? Math.max(0, d.until - this.now()) : null },
      people: this.list().map((p) => ({ id: p.id, pid: p.pid, name: str(p.name, 32), online: !!p.online, done: !!p.done, doing: str(p.doing, 16), host: !!p.host, match: !!p.match })),
    };
  }

  /**
   * Who is here, how the day stands: to everybody. Several things at once go out together, and only the people who
   * changed: with a hundred of them this is what keeps it small. force: at once.
   */
  share(/** @type {boolean} */ force = false) {
    if (this.o.onPeople) this.o.onPeople();
    if (force) return this.spread();
    if (this.waiting) return;
    this.waiting = true;
    (this.o.later || ((/** @type {any} */ fn, /** @type {number} */ ms) => setTimeout(fn, ms)))(() => this.waiting && this.spread(), SHARE_MS);
  }

  spread() {
    this.waiting = false;
    const { people, ...rest } = this.view();
    // everybody sees what their own club does
    /** @type {Map<any, any>} */ const clubs = new Map();
    for (const p of this.people.values()) if (p.online) clubs.set(p.id, this.o.clubOf ? this.o.clubOf(p.pid) : null);
    const rows = new Map(people.map((p) => [p.id, JSON.stringify(p)]));
    const news = people.filter((p) => this.rows.get(p.id) !== rows.get(p.id));
    const gone = [...this.rows.keys()].filter((id) => !rows.has(id));
    this.rows = rows;
    const key = JSON.stringify({ ...rest, clubs: [...clubs], day: { ...rest.day, left: rest.day.left == null ? null : 1 } });
    const same = key === this.sent && !news.length && !gone.length;
    this.sent = key;
    for (const p of this.people.values()) {
      if (!p.online) continue;
      if (p.fresh) {
        p.fresh = false;
        this.tellState(p.id, { ...rest, club: clubs.get(p.id) }, people, [], true);
      } else if (!same) this.tellState(p.id, { ...rest, club: clubs.get(p.id) }, news, gone, false);
    }
  }

  /** in pieces that fit the line: the day and the first people, the club's own things, the others */
  tellState(/** @type {string} */ id, /** @type {any} */ rest, /** @type {any[]} */ people, /** @type {string[]} */ gone, /** @type {boolean} */ all) {
    const { club, ...day } = rest;
    this.o.tell(id, "s:state", { ...day, gone: gone.slice(0, 20), all, people: people.slice(0, 2) });
    for (let i = 20; i < gone.length; i += 20) this.o.tell(id, "s:state", { gone: gone.slice(i, i + 20), people: [] });
    this.o.tell(id, "s:state", { club: club === undefined ? null : club, people: [] });
    for (let i = 2; i < people.length; i += ROWS) this.o.tell(id, "s:state", { people: people.slice(i, i + ROWS) });
  }
}

class Member {
  /**
   * @param {{
   *   state: () => any, tell: (type: string, body: any) => void, parcel?: (kind: string, data: Buffer, meta: any) => any, engine: any, league?: any, rand: any, now?: () => number, log?: (m: string, e?: any) => void,
   *   day?: (state: any) => any, newSeason?: (state: any) => any, onWorld?: (r: any) => void, onShared?: (v: any) => void
   * }} o
   */
  constructor(o) {
    this.o = o;
    this.now = o.now || Date.now;
    this.rev = 0;
    this.sign = "";
    /** @type {any} */ this.world = null;
    this.pid = 0;
    /** @type {any} */ this.shared = null;
    this.sharedAt = 0;
    this.told = "";
    this.doing = "menu";
    this.ask = 0;
    /** decisions the host has not carried out yet: they stay on the member's player until then */
    /** @type {any} */ this.pending = null;
    /** matches of mine the world does not know yet: id -> the played match */
    /** @type {Map<number, any>} */ this.played = new Map();
    /** a world that came while my match runs: lived through after it */
    this.late = false;
  }

  /** what is kept with the save, to go on from there */
  keep() {
    return { rev: this.rev, sign: this.sign, pid: this.pid, played: [...this.played.values()] };
  }
  /** the career opened again: the world is what it holds */
  resume(/** @type {any} */ k) {
    this.pid = Number(k && k.pid) || 0;
    this.rev = Number(k && k.rev) || 0;
    this.sign = String((k && k.sign) || "");
    for (const f of (k && k.played) || []) if (f && f.id != null) this.played.set(f.id, f);
    const s = this.o.state();
    this.world = s ? structuredClone(W.worldOf(s)) : null;
  }

  hello() {
    this.o.tell("w:hello", { v: VERSION, rev: this.world ? this.rev : 0, sign: this.sign });
    for (const f of this.played.values()) this.sendResult(M.resultOf(f));
  }

  /** a parcel of the host @param {string} kind @param {Buffer} data @param {any} meta @returns {any} what passed, null when it could not be used */
  parcel(kind, data, meta) {
    if (!meta || typeof meta !== "object") return null;
    if (kind === "world") {
      const w = D.unpack(data);
      if (!w || !Array.isArray(w.players)) return null;
      this.world = w;
      if (meta.pid) this.pid = Number(meta.pid);
    } else if (kind === "days") {
      const count = data.length >= 4 ? data.readUInt32LE(0) : 0;
      if (!this.world || meta.from !== this.rev || !count || count > 1000 || data.length < 4 + 4 * count) return void this.again();
      const w = structuredClone(this.world);
      let at = 4 + 4 * count;
      for (let i = 0; i < count; i++) {
        const n = data.readUInt32LE(4 + 4 * i);
        const d = D.unpack(data.subarray(at, at + n));
        if (!d) return void this.again();
        D.apply(w, d);
        at += n;
      }
      if (D.sign(D.index(w)) !== meta.sign) return void this.again();
      this.world = w;
    } else return null;
    this.rev = Number(meta.rev) || 0;
    this.sign = String(meta.sign || "");
    return this.live();
  }

  /** what passed in the world, into my career; not while a match of mine runs (the game holds on to it) */
  live() {
    const s = this.o.state();
    if (!s || !this.world) return null;
    if (s.pendingMatch != null) return void (this.late = true);
    this.late = false;
    const r = W.live(s, this.world, { pid: this.pid, engine: this.o.engine, league: this.o.league, rand: this.o.rand, day: this.o.day, newSeason: this.o.newSeason, log: this.o.log });
    this.stand(s);
    this.lay(s);
    if (this.o.onWorld) this.o.onWorld(r);
    return r;
  }

  /** the worlds went apart: all of it, please */
  again() {
    this.world = null;
    this.rev = 0;
    this.sign = "";
    this.hello();
    return null;
  }

  /** a match of mine was played: the world hears of it @param {any} f */
  report(f) {
    const r = M.resultOf(f);
    this.played.set(r.id, structuredClone(f));
    this.sendResult(r);
  }
  sendResult(/** @type {any} */ r) {
    if (this.o.parcel) this.o.parcel("match", D.pack(r), { id: r.id });
  }
  /** my played matches stay played until the world has them */
  lay(/** @type {any} */ s) {
    for (const [id, f] of [...this.played]) {
      const i = (s.fixtures || []).findIndex((/** @type {any} */ x) => x && x.id === id);
      if (i < 0 || s.fixtures[i].played) this.played.delete(id);
      else s.fixtures[i] = structuredClone(f);
    }
  }

  /** a decision that is still on its way stays visible */
  stand(/** @type {any} */ s) {
    if (!this.pending) return;
    const me = W.byId(s.players, this.pid);
    const w = this.world && W.byId(this.world.players, this.pid);
    if (!me || !w || this.now() - this.pending.at > 60000) return void (this.pending = null);
    const open = Object.keys(this.pending.self).some((k) => JSON.stringify(w[k]) !== JSON.stringify(this.pending.self[k])) || (this.pending.teamId != null && w.teamId !== this.pending.teamId);
    if (!open) return void (this.pending = null);
    Object.assign(me, this.pending.self);
  }

  /** to another club: the host carries it out, the world that comes back has me there */
  go(/** @type {number} */ teamId) {
    this.o.tell("w:me", { doing: this.doing, teamId, ask: ++this.ask });
  }

  /** my player's progress, and what I decided since the last time (compared with the world) */
  me(/** @type {string} */ doing) {
    if (doing !== undefined) this.doing = doing;
    const s = this.o.state();
    const me = s && W.byId(s.players, this.pid);
    const w = this.world && W.byId(this.world.players, this.pid);
    /** @type {any} */ const b = { doing: this.doing };
    if (me && w) {
      const m = W.mine(s);
      if (JSON.stringify(m) !== JSON.stringify(W.mine({ players: [{ ...w }], userPlayerId: w.id }))) b.m = m;
      /** @type {any} */ const self = {};
      for (const k of W.SELF) if (JSON.stringify(me[k]) !== JSON.stringify(w[k])) self[k] = me[k] === undefined ? null : me[k];
      if (Object.keys(self).length) b.self = self;
      if (me.teamId !== w.teamId) b.teamId = me.teamId;
      if (b.self || b.teamId != null) {
        b.ask = ++this.ask;
        this.pending = { self: { ...self }, teamId: b.teamId, at: this.now(), ask: b.ask };
      }
    }
    const key = JSON.stringify({ ...b, ask: 0 });
    if (key === this.told) return false;
    this.told = key;
    this.o.tell("w:me", b);
    return true;
  }

  done(/** @type {boolean} */ yes) {
    const s = this.o.state();
    if (s) this.o.tell("d:done", { date: s.currentDate, done: yes, owes: this.played.size > 0 });
  }

  got(/** @type {string} */ type, /** @type {any} */ b) {
    if (type === "s:state" && b && typeof b === "object" && Array.isArray(b.people)) {
      const people = b.all ? new Map() : new Map(((this.shared && this.shared.people) || []).map((/** @type {any} */ p) => [p.id, p]));
      for (const id of b.gone || []) people.delete(id);
      for (const p of b.people) if (p && p.id != null) people.set(p.id, p);
      const { all, gone, ...rest } = b;
      this.shared = { ...(this.shared || {}), ...rest, people: [...people.values()] };
      if (b.day) this.sharedAt = this.now();
      if (this.o.onShared) this.o.onShared(this.shared);
      return true;
    }
    if (type === "m:did") {
      // not taken: the world's word counts (it was played there already)
      if (b && b.ok === false && this.played.delete(Number(b.id))) this.live();
      return true;
    }
    if (type === "w:did") {
      if (b && b.ok === false) this.pending = null;
      if (b && b.ok === false && this.world && this.o.state()) W.settle(this.o.state(), this.world, this.pid);
      return true;
    }
    return false;
  }
}

module.exports = { Host, Member, VERSION };
