// @ts-check
"use strict";

/**
 * Real messages between the people of a career: to one of them, or to everybody at the own club.
 *
 *   key of a conversation: "p<player id>" or "club:<club id>"
 *   { id, by: "me" | "them", from, name, text, at, date }     date: the career's day
 *
 * The way is always member -> host -> the others (c:say, s:say). A short message over the link can get lost, so each one
 * stays in the outbox of its sender (and of the host, per person) until the other side has said "got it" (s:got, w:got).
 * That is also how somebody who is not here gets it: the next time they are.
 */

const MAX_TEXT = 240;
const KEEP = 100;
const CHATS = 120;
/** waiting messages per person, the oldest go */
const WAIT = 40;
/** one person, at most this many in ten seconds */
const FAST = 8;

const book = () => ({ chats: /** @type {any} */ ({}), out: /** @type {any[]} */ ([]), post: /** @type {any} */ ({}) });

/** what somebody typed, as one clean line @param {any} v */
const clean = (v) =>
  [...String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim()].slice(0, MAX_TEXT).join("");

const keyOf = (/** @type {any} */ to, /** @type {number} */ team) => (to === "club" ? `club:${team}` : `p${Number(to)}`);

/** into a conversation, once; false: it is there already @param {any} b @param {string} key @param {any} m */
function add(b, key, m) {
  const c = b.chats[key] || (b.chats[key] = { m: [], unread: 0, seen: [] });
  if (c.m.some((/** @type {any} */ x) => x.id === m.id)) return false;
  c.m.push(m);
  if (c.m.length > KEEP) c.m.splice(0, c.m.length - KEEP);
  if (m.by === "them") c.unread = Math.min(99, (c.unread || 0) + 1);
  const all = Object.entries(b.chats);
  if (all.length > CHATS) {
    const last = (/** @type {any} */ x) => (x.m.length ? x.m[x.m.length - 1].at : 0);
    const [old] = all.sort((/** @type {any} */ p, /** @type {any} */ q) => last(p[1]) - last(q[1]))[0];
    delete b.chats[old];
  }
  return true;
}

function read(/** @type {any} */ b, /** @type {string} */ key) {
  const c = b.chats[key];
  if (!c || !c.unread) return false;
  c.unread = 0;
  return true;
}

/** every conversation in short, the newest first @param {any} b */
const list = (b) =>
  Object.entries(b.chats)
    .map(([key, c]) => ({ key, unread: c.unread || 0, last: c.m[c.m.length - 1] || null }))
    .filter((x) => x.last)
    .sort((x, y) => y.last.at - x.last.at);

/** the host keeps a message for somebody until their hub has it @param {any} b @param {number} pid @param {any} m */
function keep(b, pid, m) {
  const q = b.post[pid] || (b.post[pid] = []);
  if (!q.some((/** @type {any} */ x) => x.id === m.id)) q.push(m);
  if (q.length > WAIT) q.splice(0, q.length - WAIT);
}
function got(/** @type {any} */ b, /** @type {number} */ pid, /** @type {string} */ id) {
  const q = b.post[pid];
  if (!q) return;
  b.post[pid] = q.filter((/** @type {any} */ x) => x.id !== id);
  if (!b.post[pid].length) delete b.post[pid];
}

/**
 * Who a message goes to. people: the humans of the career { pid, team }. Only somebody who lives here, never oneself.
 * @param {any} to @param {number} from @param {{ pid: number, team: number }[]} people @returns {number[]}
 */
function targets(to, from, people) {
  const me = people.find((p) => Number(p.pid) === Number(from));
  if (!me) return [];
  if (to === "club") return people.filter((p) => p !== me && p.team === me.team).map((p) => Number(p.pid));
  return people.filter((p) => p !== me && Number(p.pid) === Number(to)).map((p) => Number(p.pid));
}

/** not too much at once @param {Map<number, number[]>} seen @param {number} pid @param {number} now */
function allowed(seen, pid, now) {
  const t = (seen.get(pid) || []).filter((x) => now - x < 10000);
  if (t.length >= FAST) return seen.set(pid, t), false;
  t.push(now);
  seen.set(pid, t);
  return true;
}

module.exports = { book, clean, keyOf, add, read, list, keep, got, targets, allowed, MAX_TEXT, KEEP, WAIT };
