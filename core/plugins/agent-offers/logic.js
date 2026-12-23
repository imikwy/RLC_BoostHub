"use strict";

/**
 * Agent offers: a club your agent names can be asked for an offer (player careers).
 *
 * The game's agent answers "How is the market looking?" with clubs that could take you, but whether one of them ever
 * bids is a separate roll of a few percent a day, from any club. And a bid is often one your own club turns down: a
 * starter's price is above what most clubs open with. So players heard "they want you" and could not sign there.
 *
 *  - the clubs the agent names (market, or "find me a club") are kept for three weeks; each can be asked for
 *  - asked for: that club's offer comes within one to three days while the window is open and it has room and money
 *  - "find me a club": the agent keeps his word, one of the clubs he counted bids within a week of the window
 *  - such a bid opens near what your club asks for you, as far as the buyer's budget goes; your club still decides
 *
 * The offer itself is the game's own (processCareerBids: wage, length, role, mail, counter, your club's decision). Only
 * who calls, when, and the fee are steered (main.js). Pure logic on the career; the game's parts come as `g`.
 *
 * data (in the save):
 *   named   { on, clubs: [ids] }            the clubs the agent named last
 *   want    { clubId, due, auto }           the offer on its way (auto: the agent's own word, nobody asked for a club)
 *   asked   { [clubId]: windowKey }         asked for in that window (once per window and club)
 *   auto    windowKey the agent's own word was given for
 */

const NAMED_DAYS = 21; // what the agent said about the market is old after this
const NAMED_MAX = 5;
const GIVE_UP_DAYS = 10; // past due and still no offer: it fell through
const FAIR = 1.25; // times what your club asks: it says yes about nine times in ten

const defaults = () => ({ named: null, want: null, asked: {}, auto: null });

function dayNo(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : 0;
}
const addDays = (iso, n) => new Date((dayNo(iso) + n) * 864e5).toISOString().slice(0, 10);

const teamOf = (s, id) => (s && Array.isArray(s.teams) ? s.teams.find((t) => t && t.id === id) : null) || null;
const LIVE = new Set(["pending", "countered", "agreed"]);
const liveOffer = (g, s) => g.offers(s).find((o) => o && LIVE.has(o.status)) || null;
/** one transfer window of one season */
const keyOf = (s, w) => `${s.season}:${w.kind || "open"}`;

/** can this club take him at all: it exists, is another one (not a team without an org, Road to Pro), has a place */
function hasRoom(s, g, t) {
  return !!t && !t.national && !t.rlcFreeAgent && t.id !== s.userTeamId && (t.playerIds || []).length < g.rosterMax();
}

/** no club now: the game's free agency, or a free agent's own team (Road to Pro finds clubs its own way) */
const noClub = (s) => !!s.freeAgency || !!(teamOf(s, s.userTeamId) || {}).rlcFreeAgent;

/** the agent named these clubs just now */
function name(s, data, ids) {
  data.named = { on: s.currentDate, clubs: ids.slice(0, NAMED_MAX) };
}

/** the clubs the user can ask for now: [{ clubId, name, region }] (cheap: read on every snapshot) */
function options(s, data, g) {
  if (!g.agent(s) || noClub(s) || !data.named || dayNo(s.currentDate) - dayNo(data.named.on) > NAMED_DAYS) return [];
  const w = g.window(s);
  if (!w || !w.open || liveOffer(g, s) || g.signed(s) || (data.want && !data.want.auto)) return [];
  const key = keyOf(s, w);
  return data.named.clubs
    .map((id) => teamOf(s, id))
    .filter((t) => hasRoom(s, g, t) && data.asked[t.id] !== key)
    .map((t) => ({ clubId: t.id, name: t.name, region: t.region || null }));
}

/** "Get me an offer from that club." Returns what the game's chat expects: { ok, error? } */
function ask(s, data, g, clubId) {
  const t = teamOf(s, Number(clubId));
  if (!options(s, data, g).some((o) => o.clubId === Number(clubId))) return { ok: false, error: g.text("gone") };
  const vars = { club: t.name };
  g.say(s, "me", "ask", vars);
  data.asked[t.id] = keyOf(s, g.window(s));
  if (g.budget(s, t) < g.lowest(s)) {
    g.say(s, "them", "noMoney", vars);
    return { ok: true };
  }
  data.want = { clubId: t.id, due: addDays(s.currentDate, 1 + Math.floor(g.rand(`ask:${s.currentDate}:${t.id}`)() * 3)), auto: false };
  g.say(s, "them", "onIt", vars);
  return { ok: true };
}

/** the agent looks for a club ("Find me a club"): in every window he looks in, one of the clubs he counts bids */
function keepWord(s, data, g, w) {
  if (data.want || !g.searching(s) || data.auto === keyOf(s, w)) return;
  data.auto = keyOf(s, w);
  const clubs = g.market(s).filter((id) => hasRoom(s, g, teamOf(s, id))).slice(0, NAMED_MAX);
  if (!clubs.length) return;
  const rand = g.rand(`word:${s.currentDate}`);
  data.want = { clubId: clubs[Math.floor(rand() * clubs.length) % clubs.length], due: addDays(s.currentDate, 3 + Math.floor(rand() * 4)), auto: true };
}

/**
 * Once a day, around the game's own look for bids. `bid(clubId)` runs it with that club calling and returns the new
 * offer or null; `plain()` runs it as it is, `plain(true)` without a new bid (one more would shut the asked club out:
 * the game takes one offer at a time).
 */
function day(s, data, g, plain, bid, opts = {}) {
  const w = g.window(s);
  if (!w || !w.open || noClub(s) || !g.agent(s)) {
    if (data.want && !data.want.auto && g.agent(s) && !noClub(s)) g.say(s, "them", "shut", { club: (teamOf(s, data.want.clubId) || {}).name || "?" }, true);
    data.want = null;
    return plain();
  }
  if (g.signed(s)) {
    data.want = null;
    return plain();
  }
  if (opts.keepWord !== false && !liveOffer(g, s)) keepWord(s, data, g, w);
  const want = data.want;
  if (!want || want.due > s.currentDate || liveOffer(g, s)) return plain(!!want && !want.auto);
  const t = teamOf(s, want.clubId);
  const drop = (text) => {
    data.want = null;
    if (!want.auto) g.say(s, "them", text, { club: t ? t.name : "?" }, true);
    return plain();
  };
  if (!hasRoom(s, g, t)) return drop("noRoom");
  if (g.budget(s, t) < g.lowest(s)) return drop("noMoney");
  if (dayNo(s.currentDate) - dayNo(want.due) > GIVE_UP_DAYS) return drop("noRoom");
  const offer = bid(t.id);
  if (!offer) return undefined; // the game rolled against it today (it always keeps a rest of chance): tomorrow again
  data.want = null;
  g.say(s, "them", "sent", { club: t.name }, true);
  return undefined;
}

/** the fee of a bid the agent brings: near what the user's club asks for him, inside the buyer's budget */
function fairFee(base, asks, budget) {
  const want = Math.max(base, Math.round((asks * FAIR) / 1000) * 1000);
  return Math.max(1000, Math.min(want, Math.floor(budget / 1000) * 1000));
}

module.exports = { defaults, options, ask, day, name, fairFee, keyOf, addDays, NAMED_DAYS, GIVE_UP_DAYS, FAIR };
