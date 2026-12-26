"use strict";

const { randomUUID } = require("crypto");
const M = require("./model");
const X = require("./texts");
const V = require("./videos");
const S = require("./streams");
const PR = require("./pr");
const SPOT = require("./spot");

/**
 * Creator hub (main part): the user's YouTube and Twitch channels next to the game's Y, and the numbers the
 * Social Hub page shows.
 *
 *  - The channels belong to the user's player (player career) or to the club (manager career) and live in this
 *    plugin's part of the save. They start from the user's Y followers (model.startChannels) and follow them every
 *    day (model.organic).
 *  - YouTube videos (videos.js): made from presets that need something that really happened (a series, a title,
 *    an MVP, a rival …) or with an own title, one a day. Their views come in day by day and bring likes, comments
 *    and subscribers; on the 1st of a month the views of the month are paid out (wallet or club budget). A video can
 *    flop or go viral (setting "videoLuck"); its comments fit what happened in it, the user can heart, pin and answer
 *    them (the fans notice). Collabs: someone of the career (a team-mate, a pro, a creator) says yes or no by what
 *    they think of the user and their size; the video then has both audiences and moves the relation. The channel
 *    page shows the analytics (views, average view duration, click rate, subscribers, the best video).
 *  - Twitch streams (streams.js): the user goes live, the stream covers the team's games and ranked games until it
 *    is ended (or the day after it covered a game). The chat reacts to each game once it is over, in the order of
 *    its goals, and to where a series stands; before a match it looks at the opponent ("game:match-starting"), after
 *    a match in Rocket League at the report (MVP, hat trick, saves: "bm:match-report"); between games it chats.
 *    The chat is the channel's regulars (seeded by the owner, so the same people come back), passers-by and now and
 *    then a pro or creator with a verified badge (setting "chatVisitors"); no line comes twice in a stream.
 *    The chat itself lives only in memory (not in the save); the stream's numbers are saved. Subs pay every month, ads per stream; a raid sends the viewers to another streamer.
 *  - LIVE in Rocket League: while live, the stream (title, viewers, the last chat lines, the overlay settings) goes to
 *    our BakkesMod plugin every few seconds ("stream"); in the hub's match it sends the score back on every change
 *    ("bm:stream-score", car-presets) and the chat reacts at once. A game seen live is not gone through again when
 *    its result comes in (the live games are kept in memory: rlDone).
 *  - The social media manager (pr.js): a member of the user's staff, hired, paid and let go there like everybody
 *    else: the club staff in a manager career (staff role "social_media"), the user's own staff in a player career
 *    (player-staff role "social"). This plugin only does his work: he posts on Y for the user (results, titles,
 *    MVPs, milestones, from tier II videos and streams), makes the channels grow faster and from tier III calms the
 *    fans after a defeat. What he posts is switched here. A manager hired here before 0.3.0 (pr.own) moves to the
 *    player staff once.
 *  - Y stays the game's: followers and posts are read, never written here (y-social makes Y alive).
 *  - Everybody else's YouTube and Twitch are derived, fixed per person (model.playerReach / clubReach /
 *    creatorReach), so "All channels" can rank players, clubs and the scene's creators.
 *  - Other plugins get the numbers through the service "creator-hub".
 */
module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ ch: null, pr: null }),
  });

  const fn = (name) => {
    const v = ctx.game.get("league", name);
    return typeof v === "function" ? v : null;
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const isPlayer = (state) => ctx.game.careerType(state) === "player";
  const teamOf = (state, id) => (state.teams || []).find((t) => t && t.id === id) || null;
  const playerOf = (state, id) => (state.players || []).find((p) => p && p.id === id) || null;

  function handleOf(name) {
    const h = fn("handleFor");
    if (h) {
      try {
        return String(h(name));
      } catch (e) {
        /* our own below */
      }
    }
    const s = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return (s || "player").slice(0, 15);
  }

  /** who the channels belong to: the user's player, or the club in a manager career */
  function owner(state) {
    if (!state) return null;
    if (isPlayer(state)) {
      const p = playerOf(state, state.userPlayerId);
      return p ? { kind: "player", id: p.id, name: p.name, followers: Number(p.followers) || 0, age: p.age, teamId: p.teamId } : null;
    }
    const t = teamOf(state, state.userTeamId);
    return t ? { kind: "club", id: t.id, name: t.name, followers: Number(t.followers) || 0, teamId: t.id } : null;
  }

  /** the user's channels, made on first use */
  function channels(state) {
    const me = owner(state);
    if (!me) return null;
    const d = store.get(state);
    if (!d.ch || d.ch.owner !== `${me.kind}:${me.id}`) {
      // a new career, or the save now belongs to someone else (a manager moved club): fresh channels
      const base = me.kind === "club" ? M.clubReach({ id: me.id, followers: me.followers }) : M.playerReach(me);
      d.ch = M.startChannels({ id: me.id, followers: me.followers, age: me.age }, state.currentDate);
      if (me.kind === "club") {
        d.ch.youtube.subs = Math.max(d.ch.youtube.subs, Math.round(base.youtube * 0.8));
        d.ch.twitch.followers = Math.max(d.ch.twitch.followers, Math.round(base.twitch * 0.8));
      }
      d.ch.owner = `${me.kind}:${me.id}`;
    }
    const yt = d.ch.youtube;
    if (!Array.isArray(yt.videos)) yt.videos = [];
    if (yt.seq == null) yt.seq = 0;
    if (yt.count == null) yt.count = yt.videos.length;
    if (yt.unpaid == null) yt.unpaid = 0;
    if (yt.earned == null) yt.earned = 0;
    if (yt.paidMonth == null) yt.paidMonth = String(state.currentDate || "").slice(0, 7);
    const tw = d.ch.twitch;
    if (!Array.isArray(tw.streams)) tw.streams = [];
    if (tw.count == null) tw.count = tw.streams.length;
    if (tw.subs == null) tw.subs = 0;
    if (tw.unpaid == null) tw.unpaid = 0;
    if (tw.earned == null) tw.earned = 0;
    if (tw.seq == null) tw.seq = 0;
    if (tw.live === undefined) tw.live = null;
    if (tw.paidMonth == null) tw.paidMonth = String(state.currentDate || "").slice(0, 7);
    return d.ch;
  }
  const reachOf = (state) => {
    const me = owner(state);
    const ch = me ? channels(state) : null;
    return me && ch ? { y: me.followers, youtube: Number(ch.youtube.subs) || 0, twitch: Number(ch.twitch.followers) || 0 } : null;
  };

  const lang = () => {
    try {
      return X.langOf(ctx.game.language());
    } catch (e) {
      return "en";
    }
  };
  /** a text for the hub in the game's language (ctx.t: other languages through the language packs), {name} from vars */
  const tr = (de, en, vars) =>
    typeof ctx.t === "function" ? ctx.t({ de, en }, vars) : X.fill(lang() === "de" ? de : en, vars || {});
  /** a { de, en } object through ctx.t (the presets, the kinds) */
  const tObj = (o) => (typeof ctx.t === "function" ? ctx.t(o) : o[lang()] ?? o.en);
  /** German or English only: Y posts (written in de/en like the whole feed) and the stream chat (it goes to our
   *  BakkesMod plugin's overlay, whose font has only Latin letters) */
  const deEn = (de, en) => (lang() === "de" ? de : en);
  /** a number written the de/en way (Swiss for German) */
  const numText = (n) => Number(n).toLocaleString(lang() === "de" ? "de-CH" : "en-US");
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch (e) {
      return undefined;
    }
  };
  const money = (n) => `$${Math.round(n).toLocaleString("en-US")}`;

  // ------------------------------------------------------------------ YouTube: what really happened (the facts)

  const FAMILY = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Champion", "Grand Champion"];
  const ROMAN = ["I", "II", "III"];
  function recentLobby(tiers = []) {
    const counts = new Map();
    for (const tier of tiers) counts.set(tier, (counts.get(tier) || 0) + 1);
    const most = Math.max(...counts.values());
    const leaders = [...counts.keys()].filter((tier) => counts.get(tier) === most);
    return leaders.length === 1 ? leaders[0] : tiers[0];
  }

  function rankIcon(tier) {
    if (!Number.isInteger(tier) || tier < 0 || tier > 21) return null;
    if (tier === 21) return "supersonic-legend";
    return FAMILY[Math.floor(tier / 3)].toLowerCase().replace(" ", "-") + "-" + (tier % 3 + 1);
  }

  function trioRanks(ids) {
    const ranked = ctx.services.get("ranked");
    const mine = ranked?.userMmrs?.()?.modes;
    return ids.map((id, i) => {
      if (id == null) return "unranked";
      const tier = (mode) => {
        const entry = i === 0 ? mine?.[mode] : ranked?.of?.(id, mode);
        return entry && entry.placed !== false && rankIcon(entry.tier) ? entry.tier : -1;
      };
      return rankIcon(tier(3)) || rankIcon(Math.max(tier(1), tier(2))) || "unranked";
    });
  }

  function rankName(tier) {
    if (tier == null || tier < 0) return null;
    if (tier >= 21) return "Supersonic Legend";
    return `${FAMILY[Math.floor(tier / 3)] || "Bronze"} ${ROMAN[tier % 3]}`;
  }

  /** the rivals plugin's rivals of the user (read only), with names */
  function rivalsOf(state) {
    const svc = ctx.services.get("rivals");
    const raw = (((state.rlcCore || {}).plugins || {}).rivals || {}).data;
    const ids = raw && raw.rivals ? Object.keys(raw.rivals).map(Number) : [];
    const out = [];
    for (const id of ids) {
      let level = raw.rivals[id] && raw.rivals[id].level;
      if (svc && typeof svc.rivalry === "function") {
        const r = safe("rivalry", () => svc.rivalry(id), null);
        level = r ? r.level : null;
      }
      const p = playerOf(state, id);
      if (p && (level === "rival" || level === "nemesis")) out.push({ id: p.id, name: p.name, level });
    }
    return out;
  }

  /** the best-known player of a team in a fixture (its lineup when it has one, else the roster): { name, followers } or null */
  function starOf(state, f, teamId) {
    const ids = f && f.lineups && Array.isArray(f.lineups[teamId]) ? f.lineups[teamId] : null;
    const people = (state.players || []).filter((p) => p && p.name && (ids ? ids.includes(p.id) : p.teamId === teamId && !p.retired));
    const best = people.sort((a, b) => (Number(b.followers) || 0) - (Number(a.followers) || 0))[0];
    return best ? { name: best.name, followers: Number(best.followers) || 0 } : null;
  }

  /** everything the presets need, from the save (read only) */
  function groupOf(state, ids, team, fixture = false) {
    const players = ids.map((id) => playerOf(state, id));
    if (new Set(ids).size !== ids.length || players.some((p) => !p?.name)) return null;
    const sameTeam = team && (fixture || players.every((p) => p.teamId === team.id));
    return { key: ids.slice().sort().join(","), names: players.map((p) => p.name), logo: sameTeam ? team.logo : null };
  }

  function facts(state) {
    const me = owner(state);
    const club = me.kind === "club";
    const teamId = me.teamId;
    const team = teamOf(state, teamId);
    const events = new Map((state.events || []).map((e) => [e.id, e]));
    const recent = [];
    const titles = [];
    for (const f of state.fixtures || []) {
      if (!f || !f.played || (f.homeId !== teamId && f.awayId !== teamId)) continue;
      if (V.daysBetween(f.date, state.currentDate) > 31 || V.daysBetween(f.date, state.currentDate) < 0) continue;
      const home = f.homeId === teamId;
      const mine = Number(home ? f.homeWins : f.awayWins) || 0;
      const theirs = Number(home ? f.awayWins : f.homeWins) || 0;
      const opp = teamOf(state, home ? f.awayId : f.homeId);
      const won = mine > theirs;
      const lines = (f.games || []).map((g) => g && (home ? g.homeLines : g.awayLines)).filter(Array.isArray);
      const played = lines.reverse().find((side) => club || side.some((l) => l && l.id === me.id));
      if (!played && lines.length) continue;
      const ids = (played || []).filter(Boolean).map((l) => l.id);
      if (!club) ids.sort((a, b) => Number(b === me.id) - Number(a === me.id));
      const group = ids.length === 3 ? groupOf(state, ids, team, true) : null;
      // the last game went to overtime; the best-known player across the table (the comments and the viral chance)
      const games = Array.isArray(f.games) ? f.games.filter(Boolean) : [];
      const ot = !!(games.length && games[games.length - 1].overtime);
      const star = starOf(state, f, home ? f.awayId : f.homeId);
      recent.push({ group, opp: opp ? opp.name : "?", won, score: `${mine}:${theirs}`, date: f.date, ot, star });
      const ev = f.rlcEvent?.owner === "tournaments" ? f.rlcEvent : events.get(f.eventId);
      if (won && (ev?.stage || f.stage) === "final" && ev) titles.push({ group, event: ev.name, kind: ev.kind, date: f.date, opp: opp ? opp.name : "?", score: `${mine}:${theirs}`, won, ot, star });
    }
    const p = club ? null : playerOf(state, me.id);
    const mvps = p && Array.isArray(p.awards) ? p.awards.filter((a) => a && a.kind === "mvp" && a.date).map((a) => ({ event: a.event || "", date: a.date })) : [];
    const evNow = [];
    for (const e of state.events || []) {
      if (!e || !e.startDate || !Array.isArray(e.slots)) continue;
      if (!e.slots.some((x) => x && (x.teamA === teamId || x.teamB === teamId))) continue;
      if (String(e.startDate) > String(state.currentDate)) continue;
      const end = e.endDate && String(e.endDate) < String(state.currentDate) ? e.endDate : state.currentDate;
      evNow.push({ name: e.name, kind: e.kind, date: end });
    }
    let tier = null;
    if (!club) {
      const r = ctx.services.get("ranked");
      const m = r && typeof r.me === "function" ? safe("ranked", () => r.me(2), null) : null;
      tier = recentLobby(channels(state).youtube.lobbies) ?? (m && m.placed !== false ? m.tier : null);
    }
    const roster = club && team ? (team.playerIds || []).map((id) => playerOf(state, id)).filter(Boolean).map((x) => ({ id: x.id, name: x.name })) : [];
    const ratings = club && team ? roster.map((x) => Number((playerOf(state, x.id) || {}).rating) || 0) : [];
    return {
      career: club ? "manager" : "player",
      date: state.currentDate,
      me: { name: me.name, rating: club ? (ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 60) : Number(p && p.rating) || 60 },
      team: team ? team.name : me.name,
      games: channels(state).youtube.games,
      // Older party records only kept sorted IDs. Match a plate only within that party.
      legacyRanks: (group) => {
        const players = group.key.split(",").map((id) => playerOf(state, Number(id)));
        const ids = group.names.slice(1).map((name) => {
          const matches = players.filter((p) => p && p.id !== me.id && p.name === name);
          return matches.length === 1 ? matches[0].id : null;
        });
        return trioRanks([me.id, ...ids]);
      },
      nextVideo: channels(state).youtube.seq + 1,
      subs: channels(state).youtube.subs,
      recent,
      titles,
      mvps,
      rivals: club ? [] : rivalsOf(state),
      rank: rankName(tier),
      rankIcon: rankIcon(tier),
      events: evNow,
      roster,
      road: club ? null : roadFacts(state),
    };
  }
  /** Road to Pro for the YouTube presets: { on, history } (road-to-pro's service), null without the plugin */
  function roadFacts(state) {
    const r = ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
    if (!r || typeof r.history !== "function") return null;
    const history = safe("road history", () => r.history(state), []);
    const on = typeof r.onRoad === "function" ? !!safe("onRoad", () => r.onRoad(state), false) : false;
    return on || (Array.isArray(history) && history.length) ? { on, history: Array.isArray(history) ? history : [] } : null;
  }

  // ------------------------------------------------------------------ YouTube: upload

  const VIDEOS_KEPT = 40;
  const ERR = (error) => ({ ok: false, error });

  function upload(state, o) {
    const me = owner(state);
    if (!me) return ERR(tr("Keine Karriere geladen.", "No career loaded."));
    const ch = channels(state);
    const yt = ch.youtube;
    if (yt.lastUpload === state.currentDate) return ERR(tr("Heute ist schon ein Video online. Morgen wieder.", "A video went up today already. Again tomorrow."));
    const f = facts(state);
    const preset = V.presetsFor(f, lang(), tObj).find((x) => x.id === (o && o.preset));
    if (!preset) return ERR(tr("Dieses Video gibt es nicht.", "There is no such video."));
    if (!preset.ok) return ERR(preset.need || tr("Gerade nicht möglich.", "Not possible right now."));
    const pick = o && o.pick != null ? String(o.pick) : null;
    if (preset.pick && preset.options && preset.options.length && !preset.options.some((x) => String(x.id) === pick)) return ERR(tr("Bitte wähle zuerst aus.", "Please choose first."));
    yt.seq += 1;
    const id = yt.seq;
    const rand = ctx.career.rand(`yt:${me.kind}:${me.id}:${state.currentDate}:${preset.id}:${id}`);
    const base = V.titleFor(preset.id, f, { pick, title: o && o.title }, lang(), rand, tObj);
    if (!base) return ERR(tr("Gib dem Video einen Titel.", "Give the video a title."));
    // a collab partner who said yes (unless the user leaves them out of this video)
    const partner = o && o.collab === false ? null : collabNow(state);
    const title = withPartner(base, partner);
    const same = yt.videos.find((x) => x.preset === preset.id);
    const moment = V.momentOf(preset.id, f, pick);
    const video = V.makeVideo(
      {
        id,
        preset: preset.id,
        cat: o && o.cat,
        title,
        date: state.currentDate,
        subs: yt.subs,
        y: me.followers,
        moment,
        announced: !!(o && o.announce) || prDoes(state, "videos"),
        sameKindDays: same ? V.daysBetween(same.date, state.currentDate) : null,
        rating: f.me.rating,
        pick,
        collab: partner,
        luck: setting("videoLuck", state) || "normal",
        about: V.aboutOf(preset.id, moment, f),
      },
      rand
    );
    if (partner) {
      yt.collab = null;
      // a video together: they think better of the user, and the user of them
      safe("collab relation", () => ctx.career.relate(partner.rel, relTo(me), 4, "creator-hub: made a YouTube video together"), null);
      if (me.kind === "player") safe("collab relation", () => ctx.career.relate(me.id, partner.rel, 2, "creator-hub: made a YouTube video together"), null);
    }
    const backgrounds = ["vlog", "question"];
    const override = preset.id === "custom" && backgrounds.includes(video.cat) && backgrounds.includes(o.background);
    video.cover = V.cover(preset.id, f, override ? o.background : video.cat);
    video.owner = me.name;
    yt.videos.unshift(video);
    if (yt.videos.length > VIDEOS_KEPT) yt.videos.length = VIDEOS_KEPT;
    yt.count = (Number(yt.count) || 0) + 1;
    yt.lastUpload = state.currentDate;
    take(yt, video);
    if (o && o.announce) announce(state, me, video);
    else if (video.announced) prPost(state, me, "video", { title: video.title });
    // filming and editing take time: a little fatigue for the player
    if (me.kind === "player") safe("fatigue", () => ctx.career.nudge(playerOf(state, me.id), { fatigue: 3 }, "creator-hub: filmed a video", ctx.id), null);
    log.info(`video "${title}" (${preset.id}) is up: about ${video.total} views expected`);
    return { ok: true, video: videoOut(video) };
  }

  // ------------------------------------------------------------------ YouTube: collabs

  /** an accepted collab waits this many days for the video; after a no, the same person can be asked again after DECLINE_DAYS */
  const COLLAB_DAYS = 7;
  const DECLINE_DAYS = 14;
  /** who the other side's relation points at: the user's player, or the club */
  const relTo = (me) => (me.kind === "player" ? me.id : `club:${me.id}`);
  const withPartner = (title, partner) => {
    if (!partner) return title;
    const t2 = tr("{title} (mit {name})", "{title} (ft. {name})", { title, name: partner.name });
    return t2.length <= 100 ? t2 : title;
  };

  /**
   * Who the user can make a video with: people who exist in the career. The team-mates (player career), the
   * best-known pros of other teams, the scene's creators (ctx.career.creators). key: "player:<id>" or "creator:<id>";
   * rel: their relation id (the player id, or the creator's relation key).
   */
  function collabPeople(state, me) {
    const mine = (p) => p.teamId != null && p.teamId === me.teamId;
    const pros = (state.players || [])
      .filter((p) => p && p.name && !p.retired && p.id !== me.id && p.teamId != null && !(me.kind === "club" && mine(p)))
      .map((p) => ({ p, size: M.playerReach(p).youtube, mate: me.kind === "player" && mine(p) }));
    const bySize = (a, b) => b.size - a.size;
    const picked = pros.filter((x) => x.mate).sort(bySize).slice(0, 3).concat(pros.filter((x) => !x.mate).sort(bySize).slice(0, 10));
    const out = picked.map((x) => ({ key: `player:${x.p.id}`, rel: x.p.id, name: x.p.name, kind: "pro", size: x.size, team: (teamOf(state, x.p.teamId) || {}).name || null, mate: x.mate }));
    for (const c of creatorsList().slice(0, 12)) {
      if (!c || !c.id || !c.name) continue;
      const key = c.key || `creator:${c.id}`;
      out.push({ key, rel: key, name: c.name, kind: "creator", size: M.creatorReach(c).youtube, team: null, mate: false });
    }
    return out;
  }
  const collabNow = (state) => {
    const yt = channels(state).youtube;
    return yt.collab && V.daysBetween(yt.collab.date, state.currentDate) <= COLLAB_DAYS ? yt.collab : null;
  };
  /** the people with their chance to say yes and where the asking stands */
  function collabList(state) {
    const me = owner(state);
    const yt = channels(state).youtube;
    const asks = yt.asks || {};
    const now = collabNow(state);
    return collabPeople(state, me).map((x) => {
      const relation = safe("score", () => (typeof ctx.career.score === "function" ? ctx.career.score(x.rel, relTo(me)) : ctx.career.relation(x.rel, relTo(me)).score), 0) || 0;
      const chance = V.collabChance({ relation, size: x.size, mySize: yt.subs, mate: x.mate });
      const a = asks[x.key];
      const wait = a && !a.yes ? DECLINE_DAYS - V.daysBetween(a.date, state.currentDate) : 0;
      return { key: x.key, name: x.name, kind: x.kind, team: x.team, mate: x.mate, size: x.size, relation: Math.round(relation), chance, word: V.chanceWord(chance), accepted: !!(now && now.key === x.key), wait: wait > 0 ? wait : 0 };
    });
  }
  /** ask someone for a collab: they say yes or no (the same answer all day); a no blocks them for a while */
  function askCollab(state, p) {
    const me = owner(state);
    if (!me) return ERR(tr("Keine Karriere geladen.", "No career loaded."));
    const yt = channels(state).youtube;
    const x = collabList(state).find((c) => c.key === (p && p.key));
    if (!x) return ERR(tr("Diese Person gibt es in deiner Karriere nicht.", "That person is not in your career."));
    if (x.accepted) return { ok: true, yes: true, name: x.name };
    if (x.wait) return ERR(tr("{name} hat vor Kurzem abgesagt. Frag in {n} Tagen wieder.", "{name} said no lately. Ask again in {n} days.", { name: x.name, n: x.wait }));
    const yes = ctx.career.rand(`yt-collab:${me.kind}:${me.id}:${x.key}:${state.currentDate}`)() < x.chance;
    if (!yt.asks || typeof yt.asks !== "object") yt.asks = {};
    yt.asks[x.key] = { date: state.currentDate, yes };
    for (const [k, a] of Object.entries(yt.asks)) if (!a || V.daysBetween(a.date, state.currentDate) > 60) delete yt.asks[k];
    const person = collabPeople(state, me).find((c) => c.key === x.key);
    if (yes) yt.collab = { key: x.key, rel: person.rel, name: x.name, kind: x.kind, size: x.size, date: state.currentDate };
    log.info(`collab: ${x.name} said ${yes ? "yes" : "no"} (chance ${x.chance})`);
    return { ok: true, yes, name: x.name };
  }
  ctx.actions.register("yt.collabs", () => safe("collabs", () => (owner(ctx.game.state()) ? { ok: true, list: collabList(ctx.game.state()) } : { ok: false }), { ok: false }));
  ctx.actions.register("yt.ask", (p) => safe("collab ask", () => askCollab(ctx.game.state(), p || {}), ERR("error")), { saves: true });
  ctx.actions.register("yt.uncollab", () =>
    safe(
      "collab off",
      () => {
        const state = ctx.game.state();
        if (!owner(state)) return { ok: false };
        channels(state).youtube.collab = null;
        return { ok: true };
      },
      { ok: false }
    ),
    { saves: true }
  );

  /** one day of a video counted into the channel */
  function take(yt, video) {
    const before = video.views;
    const add = V.grow(video);
    yt.subs = Math.max(0, (Number(yt.subs) || 0) + add.subs);
    yt.views = (Number(yt.views) || 0) + add.views;
    yt.unpaid = (Number(yt.unpaid) || 0) + add.views;
    return { before, add };
  }

  /** the new video on Y, as the user (or the club) */
  function announce(state, me, video) {
    postAs(state, me, deEn(`Neues Video ist online ▶ «${video.title}»`, `New video is up ▶ "${video.title}"`));
  }
  /** a Y post as the user (player career) or as the club (manager career) */
  function postAs(state, me, text) {
    if (me.kind === "player") {
      const p = playerOf(state, me.id);
      const t = teamOf(state, me.teamId);
      ctx.career.post({ kind: "player", authorId: me.id, name: me.name, handle: handleOf(me.name), club: t ? t.name : "Free agent", followers: (p && p.followers) || 0, verified: ((p && p.followers) || 0) >= 50000, mine: true, text }, state);
    } else {
      const t = teamOf(state, me.id);
      ctx.career.post({ kind: "club", authorId: -1, clubId: me.id, name: me.name, handle: (t && t.handle) || handleOf(me.name), followers: me.followers, verified: true, text }, state);
    }
  }

  // ------------------------------------------------------------------ the day

  const MILESTONES = [100000, 1000000];

  /** something new on YouTube or Twitch (a mail went out): the Social Hub marks the platform until you look */
  function bumpNews(state, platform) {
    const ch = channels(state);
    if (!ch) return;
    if (!ch.news || typeof ch.news !== "object") ch.news = {};
    ch.news[platform] = Math.min(99, (Number(ch.news[platform]) || 0) + 1);
  }
  function newsOf(state) {
    const ch = channels(state);
    const n = (ch && ch.news) || {};
    return { youtube: Number(n.youtube) || 0, twitch: Number(n.twitch) || 0 };
  }

  function daily(state) {
    const me = owner(state);
    if (!me) return;
    const ch = channels(state);
    const pe = prEffect(state);
    const moved = M.organic(ch, me.followers, pe ? pe.reach : 0);
    if (moved.youtube || moved.twitch) log.debug(`channels follow Y: YouTube ${moved.youtube >= 0 ? "+" : ""}${moved.youtube}, Twitch ${moved.twitch >= 0 ? "+" : ""}${moved.twitch}`);
    const yt = ch.youtube;
    for (const v of yt.videos) {
      if (v.date === state.currentDate) continue; // the upload day counted already
      const { before } = take(yt, v);
      // a viral video: YouTube pushes it after a couple of days (once a mail)
      if (v.fate === "viral" && !v.trending && v.age >= 2) {
        v.trending = true;
        ctx.career.mail({ title: tr("YouTube: dein Video geht viral", "YouTube: your video is going viral"), body: tr("«{title}» ist in den Trends. Die Aufrufe gehen gerade durch die Decke.", '"{title}" is trending. The views are going through the roof.', { title: v.title }) }, state);
        bumpNews(state, "youtube");
      }
      for (const m of MILESTONES) {
        if (before < m && v.views >= m) {
          const n = m >= 1e6 ? "1M" : "100K";
          ctx.career.mail({ title: tr("YouTube: {n} Aufrufe", "YouTube: {n} views", { n }), body: tr("«{title}» hat {n} Aufrufe erreicht.", '"{title}" reached {n} views.', { title: v.title, n }) }, state);
          bumpNews(state, "youtube");
          if (m >= 1e6) ctx.career.news({ headline: tr("{name}: Video knackt eine Million Aufrufe", "{name}'s video passes a million views", { name: me.name }), body: v.title, category: "club", teamId: me.teamId }, state);
        }
      }
    }
    payMonth(state, me, yt);
    twitchDaily(state, me, ch.twitch);
    prDaily(state, me);
  }

  /** on the first day of a new month: the last month's views are paid */
  function payMonth(state, me, yt) {
    const month = String(state.currentDate || "").slice(0, 7);
    if (!month || yt.paidMonth === month) return;
    const views = Number(yt.unpaid) || 0;
    yt.paidMonth = month;
    yt.unpaid = 0;
    if (setting("income", state) === false) return;
    const amount = V.payout(views);
    if (amount <= 0) return;
    if (ctx.career.money(amount, "YouTube", state)) {
      yt.earned = (Number(yt.earned) || 0) + amount;
      bumpNews(state, "youtube");
      ctx.career.mail(
        {
          title: tr("YouTube-Auszahlung: {money}", "YouTube payout: {money}", { money: money(amount) }),
          body:
            tr("{views} Aufrufe im letzten Monat, {rpm} $ pro 1000 Aufrufe.", "{views} views last month, ${rpm} per 1000 views.", { views: numText(views), rpm: V.RPM }) +
            " " +
            (me.kind === "club" ? tr("Das Geld geht ins Clubbudget.", "The money goes to the club budget.") : tr("Das Geld ist auf deinem Konto.", "The money is in your wallet.")),
        },
        state
      );
    }
  }
  ctx.events.on("game:day-advanced", ({ state }) => safe("daily", () => daily(state), null));

  // ------------------------------------------------------------------ the social media manager

  const PR_LOG_KEPT = 12;
  const staffSvc = () => safe("staff", () => ctx.services.get("staff"), null);
  const playerStaff = () => safe("player-staff", () => ctx.services.get("player-staff"), null);
  /** the manager's data in the save: what he posts, what he did (and `own`, a manager hired here before 0.3.0) */
  function prData(state) {
    const d = store.get(state);
    if (!d.pr || typeof d.pr !== "object") d.pr = {};
    const pr = d.pr;
    if (!pr.prefs || typeof pr.prefs !== "object") pr.prefs = {};
    if (!Array.isArray(pr.log)) pr.log = [];
    if (!Array.isArray(pr.done)) pr.done = [];
    if (pr.own === undefined) pr.own = null;
    return pr;
  }
  /** who does the job: { name, tier, kind: "staff"|"own", reach } or null */
  function prWho(state) {
    const me = owner(state);
    if (!me) return null;
    if (me.kind === "club") {
      const st = staffSvc();
      const m = st && typeof st.members === "function" ? st.members(state, "social_media")[0] : null;
      if (!m || !m.tier) return null;
      const e = typeof st.effect === "function" ? st.effect(state, "social_media") : null;
      return { name: m.name, tier: m.tier, kind: "staff", reach: e && Number.isFinite(e.reach) ? e.reach : PR.TIERS[m.tier - 1].reach };
    }
    const ps = playerStaff();
    if (!ps || typeof ps.member !== "function") return null;
    moveOwn(state, ps);
    const m = ps.member("social", state);
    if (!m || !m.tier) return null;
    const reach = typeof ps.effect === "function" ? Number(ps.effect("social", "reach", state)) : NaN;
    return { name: m.name, tier: m.tier, kind: "staff", reach: Number.isFinite(reach) && reach > 0 ? reach : PR.TIERS[m.tier - 1].reach, wage: m.wage };
  }
  /** a manager the player hired here before 0.3.0: he joins the player's staff (once; kept while it cannot) */
  function moveOwn(state, ps) {
    const pr = prData(state);
    const own = pr.own;
    if (!own || !own.tier || typeof ps.adopt !== "function") return;
    if (ps.adopt({ role: "social", name: own.name, tier: own.tier, since: own.since }, state)) {
      pr.own = null;
      log.info(`social media manager ${own.name} moved to the player staff`);
    }
  }
  function prEffect(state) {
    const who = prWho(state);
    if (!who) return null;
    const e = PR.effectOf(who.tier, prData(state).prefs);
    e.reach = who.reach;
    return e;
  }
  const prDoes = (state, kind) => {
    const e = state ? prEffect(state) : null;
    return !!(e && e.kinds[kind]);
  };

  /** a post as the user (player) or the club, written by the manager */
  function prPost(state, me, kind, vars) {
    const rand = ctx.career.rand(`pr:${me.kind}:${me.id}:${state.currentDate}:${kind}:${prData(state).log.length}:${JSON.stringify(vars || {})}`);
    const text = PR.postText(kind, lang(), rand, { name: me.name, ...vars });
    if (!text) return null;
    postAs(state, me, text);
    const pr = prData(state);
    pr.log.unshift({ date: state.currentDate, kind, text });
    if (pr.log.length > PR_LOG_KEPT) pr.log.length = PR_LOG_KEPT;
    return text;
  }

  /** a fixture or award posted once only (kept short: the last 80) */
  function prOnce(pr, key) {
    if (pr.done.includes(key)) return false;
    pr.done.push(key);
    if (pr.done.length > 80) pr.done.splice(0, pr.done.length - 80);
    return true;
  }

  /** the series of the user's team since the manager started, not posted yet */
  function prResults(state, me, e, pr) {
    if (!e.kinds.results && !e.kinds.titles) return;
    for (const f of state.fixtures || []) {
      if (!f || !f.played || (f.homeId !== me.teamId && f.awayId !== me.teamId) || !f.date || f.date < pr.since) continue;
      if (!prOnce(pr, `fx:${f.id}`)) continue;
      const home = f.homeId === me.teamId;
      const my = Number(home ? f.homeWins : f.awayWins) || 0;
      const their = Number(home ? f.awayWins : f.homeWins) || 0;
      const opp = teamOf(state, home ? f.awayId : f.homeId);
      const won = my > their;
      const ev = (state.events || []).find((x) => x && x.id === f.eventId);
      if (won && f.stage === "final" && e.kinds.titles) prPost(state, me, "title", { event: ev ? ev.name : deEn("das Turnier", "the event") });
      else if (e.kinds.results) prPost(state, me, won ? "win" : "loss", { opp: opp ? opp.name : "?", score: `${my}:${their}` });
      // tier III: the fans hear a word after a defeat (y-social reads this relation)
      if (!won && e.calm && me.kind === "player") {
        safe("calm", () => ctx.career.relate("fans", me.id, 1, "creator-hub: the social media manager calmed the fans"), null);
        if (their - my >= 2) prPost(state, me, "calm", {});
      }
    }
  }
  /** MVP awards since the manager started: the user's own, or the club's players' */
  function prAwards(state, me, e, pr) {
    if (!e.kinds.titles) return;
    const people = me.kind === "player" ? [playerOf(state, me.id)] : (state.players || []).filter((p) => p && p.teamId === me.teamId);
    for (const p of people) {
      for (const a of (p && Array.isArray(p.awards) ? p.awards : [])) {
        if (!a || a.kind !== "mvp" || !a.date || a.date < pr.since) continue;
        if (!prOnce(pr, `mvp:${p.id}:${a.eventId != null ? a.eventId : a.date}`)) continue;
        prPost(state, me, "mvp", { event: a.event || deEn("dem Turnier", "the event"), name: p.name });
      }
    }
  }

  function prDaily(state, me) {
    const pr = prData(state);
    const who = prWho(state);
    if (!who) {
      pr.since = null;
      return;
    }
    if (!pr.since) pr.since = state.currentDate; // a manager hired in the staff: from today on
    const e = prEffect(state);
    prResults(state, me, e, pr);
    prAwards(state, me, e, pr);
    if (pr.lastFollowers == null) pr.lastFollowers = me.followers;
    const hit = PR.milestonePassed(Number(pr.lastFollowers) || 0, me.followers);
    pr.lastFollowers = me.followers;
    if (hit && e.kinds.milestones) prPost(state, me, "milestone", { n: compactNum(hit) });
    // his wage, his mood and his leaving are the staff's (staff / player-staff)
  }
  ctx.events.on("game:match-finished", () =>
    safe(
      "pr results",
      () => {
        const state = ctx.game.state();
        const me = owner(state);
        const e = me && prEffect(state);
        const pr = e ? prData(state) : null;
        if (e && pr.since) prResults(state, me, e, pr);
      },
      null
    )
  );

  const compactNum = (n) => (n >= 1e6 ? `${Math.round(n / 1e5) / 10}M`.replace(".0M", "M") : n >= 1000 ? `${Math.round(n / 100) / 10}K`.replace(".0K", "K") : String(n));

  function prView(state) {
    const me = owner(state);
    const pr = prData(state);
    const who = prWho(state);
    return {
      who: who ? { name: who.name, tier: who.tier, kind: who.kind, wage: who.wage || 0, reach: who.reach } : null,
      kinds: PR.KINDS.map((k) => ({ id: k.id, name: tObj(k.name), tier: k.tier, on: pr.prefs[k.id] !== false, works: !!(who && who.tier >= k.tier) })),
      log: pr.log.slice(0, 8),
      tiers: PR.TIERS.map((x, i) => PR.effectOf(i + 1, {})),
      // he is hired in the staff: the club's (manager) or the player's own (Team → Staff); false when it is off
      staff: me.kind === "club" ? !!staffSvc() : !!playerStaff(),
    };
  }

  function prPrefs(state, p) {
    const k = PR.KINDS.find((x) => x.id === (p && p.id));
    if (!k) return ERR("unknown kind");
    prData(state).prefs[k.id] = !!(p && p.on);
    return { ok: true };
  }
  ctx.actions.register("pr.prefs", (p) => safe("pr prefs", () => prPrefs(ctx.game.state(), p || {}), ERR("error")), { saves: true });

  // ------------------------------------------------------------------ Twitch: the stream

  const CHAT_KEPT = 300; // a wave alone can bring 60 lines (150 when wild)
  const STREAMS_KEPT = 20;
  /**
   * The chat of the running stream: memory only (a restarted hub starts an empty chat). `used`: every line said in
   * this stream (none comes twice); `visitors`: the pros and creators who came in; `fixture`: the hub's match being
   * played in Rocket League right now; `announced`: fixtures the chat talked about before they started.
   */
  const newChat = (key) => ({ streamKey: key, lines: [], seq: 0, recent: new Set(), used: new Set(), cast: null, visitors: [], fixture: null, announced: new Set(), match: null, lastMatch: null, tuned: new Set(), waves: [], signed: new Set(), teamId: null, drift: 1, rl: null, rlDone: [] });
  let chat = newChat(null);
  /** which stream it is: the number alone starts at 1 in every career (streams from before the uid have only that) */
  const keyOf = (stream) => stream.uid || `${stream.id}:${stream.date}:${stream.title}`;
  function chatOf(stream) {
    if (!stream) return null;
    if (chat.streamKey !== keyOf(stream)) chat = newChat(keyOf(stream));
    return chat;
  }
  /** the channel's regulars: the same people every stream (seeded by the channel's owner), more on a bigger channel */
  function castOf(state, me, stream) {
    const c = chatOf(stream);
    if (!c.cast) c.cast = S.regulars(ctx.career.rand(`tw:regulars:${me.kind}:${me.id}`), Number(channels(state).twitch.followers) || 0);
    return c.cast;
  }
  let randSeq = 0;
  const randFor = (stream, what) => ctx.career.rand(`tw:${stream.id}:${what}:${++randSeq}`);
  function say(stream, line) {
    const c = chatOf(stream);
    c.seq += 1;
    c.lines.push({ id: c.seq, ...line });
    if (c.lines.length > CHAT_KEPT) c.lines.splice(0, c.lines.length - CHAT_KEPT);
  }
  const sys = (stream, text, kind) => say(stream, { name: "", text, kind: kind || "system" });

  /** every game the user's team has played, as { fixture, index, my, their, overtime, opp, bestOf, seriesMy, seriesTheir } */
  function teamGames(state, teamId) {
    const out = [];
    for (const f of state.fixtures || []) {
      if (!f || !Array.isArray(f.games) || !f.games.length || (f.homeId !== teamId && f.awayId !== teamId)) continue;
      const home = f.homeId === teamId;
      const opp = teamOf(state, home ? f.awayId : f.homeId);
      let sm = 0;
      let st = 0;
      f.games.forEach((g, i) => {
        if (!g) return;
        const my = Number(home ? g.homeGoals : g.awayGoals) || 0;
        const their = Number(home ? g.awayGoals : g.homeGoals) || 0;
        if (my > their) sm++;
        else if (their > my) st++;
        out.push({ fixture: f.id, index: i, my, their, overtime: !!g.overtime, opp: opp ? opp.name : "?", bestOf: Number(f.bestOf) || 0, seriesMy: sm, seriesTheir: st });
      });
    }
    return out;
  }
  const fixtureOf = (state, id) => (id == null ? null : (state.fixtures || []).find((f) => f && f.id === id) || null);
  /**
   * The names the chat can use for a match of the user's team: the opposing team, their best-known player, a
   * team-mate (the lineups when the fixture has them, else the rosters).
   */
  function matchVars(state, me, f, rand) {
    if (!f || (f.homeId !== me.teamId && f.awayId !== me.teamId)) return {};
    const oppId = f.homeId === me.teamId ? f.awayId : f.homeId;
    const opp = teamOf(state, oppId);
    const people = (teamId) => {
      const ids = f.lineups && Array.isArray(f.lineups[teamId]) ? f.lineups[teamId] : null;
      return (state.players || []).filter((p) => p && p.name && !p.retired && (ids ? ids.includes(p.id) : p.teamId === teamId));
    };
    const fame = (p) => (Number(p.followers) || 0) * 10 + (Number(p.rating) || 0);
    const star = people(oppId).sort((a, b) => fame(b) - fame(a))[0];
    const mates = people(me.teamId).filter((p) => me.kind !== "player" || p.id !== me.id);
    const mate = mates.length ? mates[Math.floor(rand() * mates.length) % mates.length] : null;
    return { opp: opp ? opp.name : undefined, oppStar: star ? star.name : undefined, mate: me.kind === "player" && mate ? mate.name : undefined };
  }
  /** what the stream knows already: games per fixture */
  function markSeen(state, stream, teamId) {
    stream.seen = {};
    for (const g of teamGames(state, teamId)) stream.seen[g.fixture] = Math.max(stream.seen[g.fixture] || 0, g.index + 1);
  }

  function goLive(state, o) {
    const me = owner(state);
    if (!me) return ERR(tr("Keine Karriere geladen.", "No career loaded."));
    const tw = channels(state).twitch;
    if (tw.live) return ERR(tr("Du bist schon live.", "You are live already."));
    tw.seq += 1;
    const rand = ctx.career.rand(`tw:${me.kind}:${me.id}:${state.currentDate}:${tw.seq}`);
    const f = facts(state);
    const prLive = prDoes(state, "streams");
    const hype = 1 + (f.titles.some((x) => V.daysBetween(x.date, state.currentDate) <= 14) ? 0.3 : 0) + (f.rivals.length ? 0.05 : 0) + (prLive ? 0.1 : 0);
    // fame, not only the channel: a known pro of a big club draws a crowd from the first minute
    const club = me.kind === "player" ? teamOf(state, me.teamId) : null;
    const p = me.kind === "player" ? playerOf(state, me.id) : null;
    const viewers = S.startViewers({ followers: tw.followers, y: me.followers, rating: p ? Number(p.rating) || 0 : 0, club: club ? Number(club.followers) || 0 : 0, hype }, rand);
    const title = String((o && o.title) || "").replace(/\s+/g, " ").trim().slice(0, 80) || S.defaultTitle(lang(), rand); // de/en: the title shows in the BakkesMod overlay
    const stream = { id: tw.seq, uid: randomUUID(), title, date: state.currentDate, viewers, floor: Math.max(3, Math.round(viewers * 0.35)), peak: viewers, sumViewers: viewers, samples: 1, games: 0, wins: 0, follows: 0, subs: 0, raids: 0, ranked: 0, seen: {} };
    markSeen(state, stream, me.teamId);
    tw.live = stream;
    chatOf(stream).teamId = me.teamId;
    castOf(state, me, stream);
    sys(stream, deEn(`${me.name} ist live: ${title}`, `${me.name} is live: ${title}`), "live");
    if (prLive) prPost(state, me, "live", { title });
    moment(state, me, stream, "start", {});
    log.info(`live on Twitch: "${title}" with ${viewers} viewers`);
    return { ok: true, live: liveOut(state, stream, 0) };
  }

  const QUIET = new Set(["start", "kickoff", "idle", "matchup"]);
  /** one moment on stream: chat lines, the viewers move, a game's end brings follows and subs */
  function moment(state, me, stream, trigger, vars, opts) {
    const rand = randFor(stream, trigger);
    const c = chatOf(stream);
    const stakes = c.match ? c.match.stakes : 0;
    // overtime: people flood in, the most in a final
    if (trigger === "overtime") surge(stream, S.otSurge(stakes, setting("stakesEffect", state)));
    const lines = S.chatFor({ trigger, viewers: stream.viewers, lang: lang(), vars: { name: me.name, ...vars }, recent: c.recent, used: c.used, cast: castOf(state, me, stream), visitors: c.visitors, stakes }, rand);
    for (const l of lines) say(stream, l);
    queueWave(state, me, stream, trigger, opts);
    if (!QUIET.has(trigger)) {
      stream.viewers = S.moveViewers(stream.viewers, trigger, rand, stream.floor);
      stream.peak = Math.max(stream.peak, stream.viewers);
      stream.sumViewers += stream.viewers;
      stream.samples += 1;
    }
    const base = X.baseOf(trigger);
    // a series result comes after the game's own result: the gains came with that one
    if (!trigger.startsWith("series") && (base === "win" || base === "loss" || base === "comeback" || base === "raid")) grant(state, stream, S.gains(trigger, stream.viewers, rand), rand);
  }
  // ---- stakes: what a match is worth, the people it brings, the chat spam of its big moments

  const roadSvc = () => safe("road-to-pro", () => (ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null), null);
  /** the user is on Road to Pro (no club yet): streams matter more, the chat talks about getting signed */
  const onRoad = (state) => {
    const r = roadSvc();
    return !!(r && typeof r.onRoad === "function" && safe("onRoad", () => r.onRoad(state), false));
  };
  /**
   * What a fixture of the team is worth: { fixture, stakes, decider, final, star, show, trial, ranked }.
   * decider: the game about to start (or being played) decides the series.
   */
  function matchOf(state, me, f) {
    const out = { fixture: f ? f.id : null, stakes: 0.5, decider: false, final: false, star: null, show: false, trial: null, ranked: false };
    if (!f) return out;
    const road = onRoad(state);
    const bo = Number(f.bestOf) || 1;
    const home = f.homeId === me.teamId;
    let sm = 0;
    let st = 0;
    for (const g of Array.isArray(f.games) ? f.games : []) {
      if (!g) continue;
      const a = Number(home ? g.homeGoals : g.awayGoals) || 0;
      const b = Number(home ? g.awayGoals : g.homeGoals) || 0;
      if (a > b) sm++;
      else if (b > a) st++;
    }
    const need = Math.floor(bo / 2) + 1;
    out.decider = bo > 1 && sm === need - 1 && st === need - 1;
    if (f.rlcRanked) {
      const vs = Array.isArray(f.rlcRanked.vs) ? f.rlcRanked.vs : [];
      out.star = vs.find((x) => x && x.kind === "p") || vs[0] || null;
      out.ranked = true;
      out.stakes = S.stakesOf({ ranked: true, road, star: !!out.star });
      return out;
    }
    if (f.rlcShow) {
      const pro = playerOf(state, f.rlcShow.pid);
      out.show = true;
      out.star = pro ? { kind: "p", name: pro.name } : null;
      out.stakes = S.stakesOf({ showmatch: true, rival: f.rlcShow.level === "rival", nemesis: f.rlcShow.level === "nemesis", star: !!pro, decider: out.decider });
      return out;
    }
    if (f.rlcTrial) {
      out.trial = f.rlcTrial.club || null;
      out.stakes = S.stakesOf({ trial: true });
      return out;
    }
    if (f.rlcSixMans) {
      out.ranked = true;
      out.stakes = S.stakesOf({ ranked: true, road, decider: out.decider });
      return out;
    }
    if (f.rlcRoadCup) {
      const round = String(f.rlcRoadCup.stage || "").toLowerCase();
      const stage = /quarter/.test(round) ? "quarter" : /semi/.test(round) ? "semi" : /final/.test(round) ? "final" : round;
      out.final = stage === "final";
      const rival = me.kind === "player" && facts(state).rivals.some((r) => r.name === f.rlcRoadCup.oppTeam);
      out.stakes = S.stakesOf({ kind: f.rlcRoadCup.tier === "A" ? "open" : f.rlcRoadCup.tier === "S" ? "major" : "cup", stage, decider: out.decider, rival });
      return out;
    }
    const ev = f.rlcEvent && f.rlcEvent.owner === "tournaments" ? f.rlcEvent : (state.events || []).find((e) => e && e.id === f.eventId) || null;
    const stage = f.stage || (ev && ev.stage) || "";
    const opp = teamOf(state, home ? f.awayId : f.homeId);
    const rival = !!opp && me.kind === "player" && facts(state).rivals.some((r) => r.name === opp.name);
    out.final = stage === "final";
    out.stakes = S.stakesOf({ kind: ev && ev.kind, stage, international: ev && ev.international, decider: out.decider, rival });
    return out;
  }
  /** more people at once (the match starts, overtime): they count as come for the match and leave after it */
  function surge(stream, factor) {
    const extra = Math.round(stream.viewers * (Number(factor) - 1));
    if (!(extra > 0)) return 0;
    stream.viewers += extra;
    stream.tuned = (Number(stream.tuned) || 0) + extra;
    stream.peak = Math.max(stream.peak, stream.viewers);
    stream.sumViewers += stream.viewers;
    stream.samples += 1;
    return extra;
  }
  /** a match of the team starts on stream: its stakes, the people who tune in (once per fixture), the chat's look */
  function startMatch(state, me, stream, f, vars) {
    const c = chatOf(stream);
    const m = matchOf(state, me, f);
    c.match = m;
    c.lastMatch = m;
    stream.cooling = false;
    if (f && !c.tuned.has(f.id)) {
      c.tuned.add(f.id);
      surge(stream, S.tuneIn(m.stakes, setting("stakesEffect", state)));
    }
    if (f && !c.announced.has(f.id)) {
      c.announced.add(f.id);
      const star = m.star ? { star: m.star.name } : {};
      if (m.trial) moment(state, me, stream, "trial", { ...vars, club: m.trial });
      else if (m.show) moment(state, me, stream, "showmatch", { ...vars, ...star });
      else if (m.star) moment(state, me, stream, m.star.kind === "c" ? "vsCreator" : "vsPro", { ...vars, ...star });
      else if (!m.ranked) moment(state, me, stream, facts(state).rivals.some((r) => r.name === vars.opp) ? "rival" : "matchup", vars);
      if (m.ranked && onRoad(state)) moment(state, me, stream, "road", vars);
    }
    return m;
  }
  /** a game of the match kicks off: a decider brings more people, a final or a decider its own lines */
  function gameStart(state, me, stream, m, vars, first) {
    if (!m) return;
    if (m.decider) surge(stream, S.deciderSurge(m.stakes, setting("stakesEffect", state)));
    if (m.decider || (first && m.stakes >= 4)) moment(state, me, stream, "bigKickoff", vars);
  }
  /** the match is over: the people who came for it drift off over the next beats */
  function endMatch(state, me, stream, m, won, vars) {
    if (m && m.final && won) moment(state, me, stream, "title", vars);
    stream.cooling = true;
    chatOf(stream).match = null;
  }
  /** a big moment: a wave of chat spam, spread over the next seconds (the wave pump) */
  function queueWave(state, me, stream, trigger, opts) {
    const c = chatOf(stream);
    const m = c.match || c.lastMatch;
    const w = S.waveFor({ trigger, stakes: m ? m.stakes : 0, viewers: stream.viewers, decider: !!(m && m.decider), rank: opts && opts.rank, level: setting("chatWaves", state) || "normal" });
    if (!w) return null;
    const wave = { kind: w.kind, left: w.size, beats: w.beats };
    c.waves.push(wave);
    if (c.waves.length > 3) c.waves.shift();
    pumpWaves();
    return wave;
  }
  /** one beat of every running wave (about every second): its lines go to the hub and to Rocket League at once */
  function pumpWaves() {
    const state = ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (!stream) return 0;
    const c = chatOf(stream);
    if (!c.waves.length) return 0;
    const rand = randFor(stream, "wave");
    let n = 0;
    for (const w of c.waves) {
      for (const l of S.waveLines(w, { cast: c.cast, lang: lang(), name: me.name }, rand)) {
        say(stream, l);
        n++;
      }
    }
    c.waves = c.waves.filter((w) => w.left > 0);
    if (n) pushOverlay(true);
    return n;
  }
  const waveTimer = setInterval(() => safe("chat wave", pumpWaves, 0), 1000);
  if (waveTimer && typeof waveTimer.unref === "function") waveTimer.unref();

  /** where the series stands after a game, if it is one */
  function seriesMoment(state, me, stream, sm, st, bestOf, vars) {
    const k = S.seriesTrigger(sm, st, bestOf);
    if (k) moment(state, me, stream, k, { ...vars, series: `${sm}:${st}` });
  }

  /** the pros and creators who might drop by: the scene's creators and the best-known players outside the team */
  function visitorPool(state, me) {
    const out = [];
    for (const c of safe("creators", () => (ctx.career.creators ? ctx.career.creators.list({}) : []), [])) {
      if (c && c.id && c.name) out.push({ id: `creator:${c.id}`, name: c.name, kind: "creator", reach: M.creatorReach(c).twitch + (Number(c.followers) || 0) * 0.2 });
    }
    const pros = (state.players || [])
      .filter((p) => p && p.name && !p.retired && p.teamId != null && p.teamId !== me.teamId && p.id !== me.id)
      .map((p) => ({ id: `player:${p.id}`, name: p.name, kind: "pro", reach: M.playerReach(p).y + M.playerReach(p).twitch }))
      .sort((a, b) => b.reach - a.reach)
      .slice(0, 40);
    return out.concat(pros);
  }
  /** now and then a pro or creator comes into the chat (a verified badge): more with more viewers, a bigger name */
  function maybeVisit(state, me, stream, rand, boost) {
    const c = chatOf(stream);
    const level = setting("chatVisitors", state) || "normal";
    const fame = (Number(channels(state).twitch.followers) || 0) + (Number(me.followers) || 0);
    if (rand() >= S.visitChance({ viewers: stream.viewers, fame, level, boost, here: c.visitors.length })) return null;
    const v = S.pickVisitor(visitorPool(state, me), rand, { fame, seen: c.visitors.map((x) => x.id) });
    if (!v) return null;
    const vis = { id: v.id, name: v.name, kind: v.kind, badges: ["verified"], left: 1 + Math.floor(rand() * 3) };
    c.visitors.push(vis);
    const hello = X.pick(X.VISIT, v.kind === "pro" ? "arrivePro" : "arriveCreator", lang(), rand, { vars: { name: me.name }, used: c.used });
    if (hello) say(stream, { name: vis.name, text: hello, kind: "visitor", badges: vis.badges.slice() });
    moment(state, me, stream, "visitor", { visitor: v.name });
    return vis;
  }
  /** new followers and subs: on the channel at once, a few named in the chat */
  function grant(state, stream, g, rand) {
    const tw = channels(state).twitch;
    tw.followers = (Number(tw.followers) || 0) + g.follows;
    tw.subs = (Number(tw.subs) || 0) + g.subs;
    stream.follows += g.follows;
    stream.subs += g.subs;
    for (let i = 0; i < Math.min(2, g.follows); i++) sys(stream, deEn(`${X.chatName(rand)} folgt jetzt`, `${X.chatName(rand)} is now following`), "follow");
    for (let i = 0; i < Math.min(2, g.subs); i++) sys(stream, deEn(`${X.chatName(rand)} hat abonniert 💜`, `${X.chatName(rand)} subscribed 💜`), "sub");
  }

  /** games that ended since the last look: the chat goes through each, in order */
  function scan(state) {
    const me = owner(state);
    const tw = me ? channels(state).twitch : null;
    const stream = tw && tw.live;
    if (!stream) return 0;
    let n = 0;
    for (const g of teamGames(state, me.teamId)) {
      if (g.index < (stream.seen[g.fixture] || 0)) continue;
      stream.seen[g.fixture] = g.index + 1;
      n++;
      const rand = randFor(stream, `game:${g.fixture}:${g.index}`);
      // seen live in Rocket League: the chat went through it already (counted there too)
      const c = chatOf(stream);
      const live = c.rlDone.findIndex((x) => x.my === g.my && x.their === g.their);
      if (live >= 0) {
        c.rlDone.splice(live, 1);
        continue;
      }
      const f = fixtureOf(state, g.fixture);
      const vars = matchVars(state, me, f, rand);
      // the match as it stood before this game: a decider is one where both were one win short
      const before = f ? { ...f, games: (f.games || []).slice(0, g.index) } : null;
      const m = startMatch(state, me, stream, before, vars);
      m.fixture = g.fixture;
      gameStart(state, me, stream, m, vars, g.index === 0);
      for (const x of S.gameMoments(g, rand)) moment(state, me, stream, x.trigger, { ...vars, score: `${x.my}:${x.their}` });
      seriesMoment(state, me, stream, g.seriesMy, g.seriesTheir, g.bestOf, vars);
      stream.games += 1;
      if (g.my > g.their) stream.wins += 1;
      const bo = Number(g.bestOf) || 1;
      const need = Math.floor(bo / 2) + 1;
      if (bo <= 1 || g.seriesMy >= need || g.seriesTheir >= need) endMatch(state, me, stream, m, bo <= 1 ? g.my > g.their : g.seriesMy >= need, vars);
      maybeRaid(state, me, stream, rand);
      maybeVisit(state, me, stream, rand, 6);
    }
    return n;
  }

  /** now and then a streamer of the scene raids the user's stream */
  function maybeRaid(state, me, stream, rand) {
    if (rand() > 0.07) return;
    const list = safe("creators", () => (ctx.career.creators ? ctx.career.creators.list({ platform: "twitch" }) : []), []);
    if (!list.length) return;
    const c = list[Math.floor(rand() * list.length) % list.length];
    const size = Math.max(5, Math.min(20000, Math.round(M.creatorReach(c).twitch * (0.002 + rand() * 0.004))));
    sys(stream, deEn(`${c.name} raidet mit ${size.toLocaleString("de-CH")} Zuschauern!`, `${c.name} is raiding with ${size.toLocaleString("en-US")} viewers!`), "raid");
    stream.viewers += size;
    stream.peak = Math.max(stream.peak, stream.viewers);
    stream.raids += 1;
    moment(state, me, stream, "raid", { opp: c.name });
    // the raiders drift off again over the next moments
    stream.floor = Math.max(stream.floor, Math.round((stream.viewers - size) * 0.35));
  }

  /** a ranked game on stream (the ranked plugin): the result, follows and subs */
  ctx.events.on("ranked:game", (e) =>
    safe(
      "ranked game",
      () => {
        const state = ctx.game.state();
        const me = owner(state);
        if (me?.kind === "player") {
          const yt = channels(state).youtube;
          const party = e?.party;
          const full = Array.isArray(party) && (e.mode === 2 || e.mode === 3) && party.length === e.mode - 1;
          const group = full ? groupOf(state, [me.id, ...party], teamOf(state, me.teamId)) : null;
          // Preserve plate order: the party key is sorted for counting, not for rendering.
          if (group && e.mode === 3) group.rankIcons = trioRanks([me.id, ...party]);
          if (Number.isInteger(e?.lobbyTier) && e.lobbyTier >= 0 && e.lobbyTier <= 21) {
            yt.lobbies = [e.lobbyTier, ...(yt.lobbies || []).slice(0, 4)];
          }
          yt.games = [group, ...(yt.games || []).slice(0, 9)];
        }
        const stream = me && channels(state).twitch.live;
        if (!stream) return;
        stream.ranked += 1;
        // a ranked game played in Rocket League was seen live (counted, the chat reacted)
        const c = chatOf(stream);
        const live = c.rlDone.findIndex((x) => x.my > x.their === !!(e && e.won) && Date.now() - x.at < 15 * 60000);
        if (live >= 0) c.rlDone.splice(live, 1);
        else {
          // a ranked game the stream did not see as it happened: who was in the lobby, the result
          const vs = e && Array.isArray(e.vs) ? e.vs : [];
          const star = vs.find((x) => x && x.kind === "p") || vs[0] || null;
          const m = { fixture: null, stakes: S.stakesOf({ ranked: true, road: onRoad(state), star: !!star }), decider: false, final: false, star, ranked: true };
          c.match = m;
          c.lastMatch = m;
          surge(stream, S.tuneIn(m.stakes, setting("stakesEffect", state)));
          if (star) moment(state, me, stream, star.kind === "c" ? "vsCreator" : "vsPro", { star: star.name });
          stream.games += 1;
          if (e && e.won) stream.wins += 1;
          moment(state, me, stream, e && e.won ? "win" : "loss", {});
          if (onRoad(state)) moment(state, me, stream, "road", {});
          endMatch(state, me, stream, m, !!(e && e.won), {});
        }
        rankedMoments(state, me, stream, e || {});
      },
      null
    )
  );
  /** after every ranked game, seen live or not: the end of the placements, a new rank, a streak */
  function rankedMoments(state, me, stream, e) {
    const before = Number.isInteger(e.rankBefore) ? e.rankBefore : null;
    const after = Number.isInteger(e.rankAfter) ? e.rankAfter : null;
    if (e.placedNow && after != null) moment(state, me, stream, "placementDone", { rank: rankName(after) }, { rank: after });
    else if (e.placed && before != null && after != null && after !== before) moment(state, me, stream, after > before ? "rankUp" : "rankDown", { rank: rankName(after) }, { rank: after });
    const k = Number(e.streak) || 0;
    if (e.won && (k === 3 || (k > 3 && k % 5 === 0))) moment(state, me, stream, "winStreak", { streak: k });
    if (!e.won && (k === -3 || (k < -3 && k % 5 === 0))) moment(state, me, stream, "lossStreak", { streak: -k });
  }

  /** the user signed with a club (Road to Pro, a transfer): the chat celebrates, once per club and stream */
  function onSigned(state, clubId) {
    const me = owner(state);
    const stream = me && me.kind === "player" && channels(state).twitch.live;
    if (!stream) return;
    const c = chatOf(stream);
    const club = teamOf(state, clubId);
    if (!club || club.rlcFreeAgent || c.signed.has(club.id)) return;
    c.signed.add(club.id);
    c.teamId = club.id;
    moment(state, me, stream, "signing", { club: club.name });
  }
  ctx.events.on("career:remember", (item) =>
    safe(
      "stream signing",
      () => {
        if (!item || !/signed|transfer/.test(String(item.type || ""))) return;
        const state = ctx.game.state();
        if (!state || !Array.isArray(item.players) || !item.players.includes(state.userPlayerId)) return;
        const teamId = Array.isArray(item.teams) && item.teams.length ? item.teams[0] : (playerOf(state, state.userPlayerId) || {}).teamId;
        onSigned(state, teamId);
      },
      null
    )
  );

  ctx.events.on("game:match-finished", () => safe("stream scan", () => scan(ctx.game.state()), null));

  /** a match of the team is about to start: the chat looks at the opponent (once per fixture) */
  function onMatchStarting(e) {
    const state = (e && e.state) || ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (!stream) return;
    const f = fixtureOf(state, e && Array.isArray(e.args) ? e.args[0] : undefined);
    if (!f || (f.homeId !== me.teamId && f.awayId !== me.teamId)) return;
    const c = chatOf(stream);
    c.fixture = f.id;
    const rand = randFor(stream, `matchup:${f.id}`);
    startMatch(state, me, stream, f, matchVars(state, me, f, rand));
  }
  ctx.events.on("game:match-starting", (e) => safe("stream matchup", () => onMatchStarting(e), null));

  /** the match report from Rocket League (not online): the MVP, a hat trick, a lot of saves */
  function onReport(r) {
    if (!r || r.online) return;
    const state = ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (!stream) return;
    const c = chatOf(stream);
    // the clock of the match: the fixture's own length (career-settings), else five minutes
    const f = c.lastMatch ? fixtureOf(state, c.lastMatch.fixture) : null;
    const length = (Number(f && f.matchLength) || 5) * 60;
    for (const m of S.lateMoments(r, length)) moment(state, me, stream, m.trigger, m.vars);
    for (const m of S.reportMoments(r)) moment(state, me, stream, m.trigger, m.vars);
    pushOverlay(true);
  }
  ctx.events.on("bm:match-report", (r) => safe("stream report", () => onReport(r), null));

  function endStream(state, o) {
    const me = owner(state);
    const tw = me ? channels(state).twitch : null;
    const stream = tw && tw.live;
    if (!stream) return ERR(tr("Du bist nicht live.", "You are not live."));
    scan(state);
    stream.ended = state.currentDate;
    let raided = null;
    if (o && o.raid) {
      const c = safe("creators", () => (ctx.career.creators ? ctx.career.creators.get(o.raid) : null), null);
      if (c) {
        raided = { id: c.id, name: c.name, viewers: stream.viewers };
        sys(stream, deEn(`Raid zu ${c.name} mit ${stream.viewers} Zuschauern 🚀`, `Raiding ${c.name} with ${stream.viewers} viewers 🚀`), "raid");
        // the creator remembers it (y-social reads this relation for their posts and answers)
        if (me.kind === "player") safe("raid relation", () => ctx.career.relate(c.key || `creator:${c.id}`, me.id, 4, "creator-hub: raided their stream", ctx.id), null);
      }
    }
    const sum = S.summary(stream);
    sum.raided = raided;
    tw.streams.unshift(sum);
    if (tw.streams.length > STREAMS_KEPT) tw.streams.length = STREAMS_KEPT;
    tw.count = (Number(tw.count) || 0) + 1;
    tw.unpaid = (Number(tw.unpaid) || 0) + Math.round(sum.hours * sum.avg * 0.02);
    tw.streamedMonth = String(state.currentDate || "").slice(0, 7);
    tw.live = null;
    sys(stream, deEn("Stream beendet. Danke fürs Zuschauen!", "Stream ended. Thanks for watching!"), "end");
    safe("overlay off", () => pushOverlay(true), null);
    if (me.kind === "player") safe("fatigue", () => ctx.career.nudge(playerOf(state, me.id), { fatigue: Math.min(8, 3 + sum.games) }, "creator-hub: streamed", ctx.id), null);
    log.info(`stream ended: ${sum.games} games, peak ${sum.peak}, +${sum.follows} followers, +${sum.subs} subs`);
    return { ok: true, summary: sum };
  }

  /** the day goes on: a stream that covered a game ends (with a mail); one that waited two days for a game too */
  function twitchDaily(state, me, tw) {
    const stream = tw.live;
    if (stream) {
      scan(state);
      if (stream.games > 0 || V.daysBetween(stream.date, state.currentDate) >= 2) {
        const r = endStream(state, {});
        if (r.ok) {
          const s = r.summary;
          bumpNews(state, "twitch");
          ctx.career.mail(
            {
              title: tr("Stream-Zusammenfassung: {title}", "Stream summary: {title}", { title: s.title }),
              body: tr(
                "{games} Spiele ({wins} Siege), bis zu {peak} Zuschauer, im Schnitt {avg}. +{follows} Follower, +{subs} Abos.",
                "{games} games ({wins} wins), up to {peak} viewers, {avg} on average. +{follows} followers, +{subs} subs.",
                { games: s.games, wins: s.wins, peak: s.peak, avg: s.avg, follows: s.follows, subs: s.subs }
              ),
            },
            state
          );
        }
      }
    }
    // the 1st of a month: subs and ads are paid; some subs end (more when nobody streamed)
    const month = String(state.currentDate || "").slice(0, 7);
    if (!month || tw.paidMonth === month) return;
    const streamed = tw.streamedMonth === tw.paidMonth;
    tw.paidMonth = month;
    const subs = Number(tw.subs) || 0;
    const amount = Math.round(subs * S.SUB_DOLLARS + (Number(tw.unpaid) || 0));
    tw.unpaid = 0;
    tw.subs = Math.round(subs * (streamed ? 0.85 : 0.6));
    if (setting("income", state) === false || amount <= 0) return;
    if (ctx.career.money(amount, "Twitch", state)) {
      tw.earned = (Number(tw.earned) || 0) + amount;
      bumpNews(state, "twitch");
      ctx.career.mail(
        {
          title: tr("Twitch-Auszahlung: {money}", "Twitch payout: {money}", { money: money(amount) }),
          body:
            tr("{subs} Abos und Werbung im letzten Monat.", "{subs} subs and ads last month.", { subs }) +
            (streamed ? "" : " " + tr("Du hast nicht gestreamt: viele Abos laufen aus.", "You did not stream: many subs ran out.")),
        },
        state
      );
    }
  }

  function liveOut(state, stream, since) {
    const c = chatOf(stream);
    return {
      id: stream.id,
      title: stream.title,
      date: stream.date,
      viewers: Math.max(1, Math.round(stream.viewers * c.drift)),
      peak: stream.peak,
      games: stream.games,
      wins: stream.wins,
      follows: stream.follows,
      subs: stream.subs,
      raids: stream.raids,
      chat: c.lines.filter((l) => l.id > (Number(since) || 0)).slice(-40),
      seq: c.seq,
    };
  }

  /** the stream page asks every few seconds: new games, chatter, the viewers drift a little */
  function tick(p) {
    const state = ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (!stream) return { ok: true, live: null };
    scan(state);
    return { ok: true, live: liveOut(state, stream, p && p.since) };
  }

  // ------------------------------------------------------------------ the stream's beat and LIVE in Rocket League

  /** a goal, overtime or the end in the hub's match, as it happens (our BakkesMod plugin) */
  function onScore(e) {
    const state = ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (!stream || !e) return;
    const c = chatOf(stream);
    const my = Number(e.my) || 0;
    const their = Number(e.their) || 0;
    // the hub's match being played (set when it started): its names and its series
    // (a friend in a co-op match plays in the host's career: no match of this one, whatever was on here before)
    const f = e.guest ? null : fixtureOf(state, c.fixture);
    if (e.guest && e.start) c.match = null;
    if (e.start || !c.rl) {
      c.rl = { my, their, ot: !!e.ot, behind: false, ended: false, vars: matchVars(state, me, f, randFor(stream, "live-vars")) };
      if (e.start) {
        const first = !f || !Array.isArray(f.games) || f.games.length === 0;
        const m = f ? startMatch(state, me, stream, f, c.rl.vars) : c.match;
        moment(state, me, stream, "kickoff", c.rl.vars);
        gameStart(state, me, stream, m, c.rl.vars, first);
      }
    }
    const rl = c.rl;
    const score = `${my}:${their}`;
    // the goals since the last word, one by one (ours first, then theirs: a word comes on every change)
    for (let m = rl.my + 1; m <= my; m++) {
      // an overtime goal ends it: a goal that only levels the score came before overtime
      const k = S.goalTrigger(true, m, rl.their, { wasBehind: rl.behind, ot: rl.ot || (!!e.ot && m !== rl.their) });
      if (k === "comeback") rl.behind = false;
      moment(state, me, stream, k, { ...rl.vars, score: `${m}:${rl.their}` });
    }
    for (let t = rl.their + 1; t <= their; t++) {
      moment(state, me, stream, S.goalTrigger(false, my, t, { ot: rl.ot || (!!e.ot && t !== my) }), { ...rl.vars, score: `${my}:${t}` });
      if (t - my >= 2) rl.behind = true;
    }
    if (e.ot && !rl.ot && my === their) moment(state, me, stream, "overtime", { ...rl.vars, score });
    rl.my = my;
    rl.their = their;
    rl.ot = rl.ot || !!e.ot;
    if (e.ended && !rl.ended) {
      rl.ended = true;
      stream.games += 1;
      if (my > their) stream.wins += 1;
      moment(state, me, stream, S.resultTrigger(my, their), { ...rl.vars, score });
      // a series: the games already in the fixture and this one
      if (f && Number(f.bestOf) > 1) {
        const home = f.homeId === me.teamId;
        let sm = my > their ? 1 : 0;
        let st = their > my ? 1 : 0;
        for (const g of Array.isArray(f.games) ? f.games : []) {
          if (!g) continue;
          const a = Number(home ? g.homeGoals : g.awayGoals) || 0;
          const b = Number(home ? g.awayGoals : g.homeGoals) || 0;
          if (a > b) sm++;
          else if (b > a) st++;
        }
        seriesMoment(state, me, stream, sm, st, f.bestOf, rl.vars);
        const need = Math.floor(Number(f.bestOf) / 2) + 1;
        if (sm >= need || st >= need) endMatch(state, me, stream, c.match, sm >= need, rl.vars);
      } else endMatch(state, me, stream, c.match, my > their, rl.vars);
      c.rlDone.push({ my, their, at: Date.now() });
      if (c.rlDone.length > 10) c.rlDone.shift();
      c.rl = null;
      maybeVisit(state, me, stream, randFor(stream, "visit-after"), 6);
    }
    pushOverlay(true);
  }
  ctx.events.on("bm:stream-score", (e) => safe("live score", () => onScore(e), null));

  /** emoji are not in the game's fonts: left out of the overlay */
  const plain = (t) =>
    String(t || "")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]/gu, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  /** the overlay has no badge pictures: the most important badge as a text marker before the name ("[Mod] name") */
  const badgeName = (l, marks) => {
    const name = l.name || "";
    const mark = marks && name ? X.badgeMark(l.badges) : "";
    return mark ? `${mark} ${name}` : name;
  };
  const bmSvc = () => safe("bm", () => ctx.services.get("bm-plugin"), null);
  let overlaySentOn = false;
  let overlayLast = "";
  let overlayAt = 0;
  /** the stream of a friend we play with, as their hub told us a moment ago: { name, title, viewers, lines, at } */
  /** @type {any} */ let mate = null;
  /** the "stream" command for our BakkesMod plugin; only while Rocket League runs (else nothing piles up) */
  function overlayPayload(state) {
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (setting("overlay", state) === false) return { on: false };
    const theirs = !stream && setting("overlayMates", state) !== false && mate && Date.now() - mate.at < 15000 ? mate : null;
    if (!stream && !theirs) return { on: false };
    const look = {
      ...SPOT.clean({ position: setting("overlayPosition", state), x: setting("overlayX", state), y: setting("overlayY", state) }),
      size: setting("overlaySize", state) || "medium",
      where: setting("overlayWhere", state) || "all",
      viewers: setting("overlayViewers", state) !== false,
      title: setting("overlayTitle", state) === true,
      chat: setting("overlayChat", state) !== false,
      lines: Number(setting("overlayLines", state)) || 5,
      seconds: Number(setting("overlaySeconds", state)) || 15,
    };
    if (theirs) return { on: true, lang: lang(), title: plain(`${theirs.name}: ${theirs.title}`), viewers: Math.max(1, theirs.viewers), lines: theirs.lines.map((/** @type {any} */ l) => ({ id: l.id, name: l.name, text: plain(l.text), kind: "chat" })).filter((/** @type {any} */ l) => l.text), overlay: look };
    const c = chatOf(stream);
    const marks = setting("overlayBadges", state) !== false;
    return {
      on: true,
      lang: lang(),
      title: plain(stream.title),
      viewers: Math.max(1, Math.round(stream.viewers * c.drift)),
      lines: c.lines
        .slice(-12)
        .map((l) => ({ id: l.id, name: badgeName(l, marks), text: plain(l.text), kind: l.kind || "chat" }))
        .filter((l) => l.text),
      overlay: look,
    };
  }
  function pushOverlay(force) {
    const bm = bmSvc();
    if (!bm || typeof bm.send !== "function") return false;
    const p = overlayPayload(ctx.game.state());
    if (!p.on) {
      if (overlaySentOn) {
        bm.send("stream", { on: false });
        overlaySentOn = false;
        overlayLast = "";
      }
      return false;
    }
    const st = typeof bm.state === "function" ? bm.state() : null;
    if (!st || !st.alive) return false;
    const text = JSON.stringify(p);
    // the plugin hides the overlay after 20 s without word: at least every 8 s, else only on a change
    if (!force && text === overlayLast && Date.now() - overlayAt < 8000) return false;
    if (!bm.send("stream", p)) return false;
    overlaySentOn = true;
    overlayLast = text;
    overlayAt = Date.now();
    return true;
  }

  // the look of the overlay changes: at once in Rocket League. A new spot starts unmoved: what was left of the way from
  // the old one would only put it somewhere else again
  let placing = false;
  ctx.settings.onChange((/** @type {any} */ e) => {
    if (placing || !/^overlay/.test(e.key)) return;
    if (e.key === "overlayPosition") moveOverlay({ position: e.value });
    else safe("overlay look", () => pushOverlay(true), null);
  });
  function moveOverlay(to) {
    const p = SPOT.clean(to);
    placing = true;
    try {
      ctx.settings.set("overlayPosition", p.position);
      ctx.settings.set("overlayX", p.x);
      ctx.settings.set("overlayY", p.y);
    } finally {
      placing = false;
    }
    safe("overlay look", () => pushOverlay(true), null);
    return p;
  }
  /** the stream page's small screen: { position, x, y } in one go */
  ctx.actions.register("overlay.move", (p) => ({ ok: true, ...moveOverlay(p) }));

  /** every few seconds while live: new games, chatter (more with more viewers), the viewers drift; then the overlay */
  function beat() {
    const state = ctx.game.state();
    const me = owner(state);
    const stream = me && channels(state).twitch.live;
    if (stream) {
      scan(state);
      const rand = randFor(stream, "idle");
      const c = chatOf(stream);
      c.drift = Math.max(0.92, Math.min(1.08, c.drift * (0.985 + rand() * 0.03)));
      moment(state, me, stream, "idle", {});
      maybeVisit(state, me, stream, rand, 1);
      // after a match the people who came for it leave again, a few every beat
      if (stream.cooling && stream.tuned > 0) {
        const drop = Math.max(1, Math.ceil(stream.tuned * S.COOL_RATE));
        stream.tuned -= drop;
        stream.viewers = Math.max(stream.floor || 3, stream.viewers - drop);
        if (stream.tuned <= 0) ((stream.tuned = 0), (stream.cooling = false));
      }
      if (onRoad(state) && rand() < 0.04) moment(state, me, stream, "road", {});
      // a new club since the stream started (a transfer the timeline did not tell us about)
      if (me.kind === "player" && c.teamId != null && me.teamId !== c.teamId) onSigned(state, me.teamId);
    }
    pushOverlay(false);
  }
  const beatTimer = setInterval(() => safe("stream beat", beat, null), 3000);
  if (beatTimer && typeof beatTimer.unref === "function") beatTimer.unref();
  // another career or none: its own stream, or the overlay goes off at once
  for (const name of ["game:career-loaded", "game:career-closed"]) ctx.events.on(name, () => safe("overlay of this career", () => pushOverlay(true), null));

  function visibilityOf(state) {
    const me = owner(state);
    if (!me) return 0;
    const ch = channels(state);
    return S.visibility({ date: state.currentDate, streams: ch.twitch.streams, videos: ch.youtube.videos });
  }

  ctx.actions.register("tw.live", (p) => safe("go live", () => goLive(ctx.game.state(), p || {}), ERR("error")), { saves: true });
  ctx.actions.register("tw.end", (p) => safe("end stream", () => endStream(ctx.game.state(), p || {}), ERR("error")), { saves: true });
  ctx.actions.register("tw.tick", (p) => safe("stream tick", () => tick(p || {}), { ok: false }));

  // ------------------------------------------------------------------ the page

  function creatorsList() {
    return safe("creators", () => (ctx.career.creators ? ctx.career.creators.list() : []), []);
  }

  /** the latest Y posts for the hub's Y card: the scene and the user, newest first, no replies */
  function feed(state, limit) {
    const posts = (state.social && Array.isArray(state.social.posts) ? state.social.posts : []).filter((p) => p && p.replyTo == null && p.text);
    return posts.slice(0, limit).map((p) => ({
      id: p.id,
      kind: p.kind || "fan",
      authorId: p.authorId == null ? null : p.authorId,
      clubId: p.clubId == null ? null : p.clubId,
      logo: p.clubId != null ? (teamOf(state, p.clubId) || {}).logo || null : null,
      name: String(p.name || ""),
      handle: String(p.handle || ""),
      verified: !!p.verified,
      text: String(p.text),
      date: p.date || null,
      likes: Number(p.likes) || 0,
      reposts: Number(p.reposts) || 0,
      replies: Number(p.replies) || 0,
      views: Number(p.views) || 0,
      mine: !!p.mine || (p.kind === "player" && p.authorId != null && p.authorId === state.userPlayerId),
    }));
  }

  /** the five biggest channels of one platform: players and creators together */
  function topOf(state, by, creators, mine) {
    const a = M.rankings(state, "players", { limit: 5, by, mine }).rows;
    const b = M.rankings(state, "creators", { limit: 5, by, creators }).rows;
    return a
      .concat(b)
      .sort((x, y) => y.score - x.score)
      .slice(0, 5)
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }

  function videoOut(v) {
    return {
      id: v.id,
      preset: v.preset,
      // Legacy uploads have only the original owner, never infer a party from today's games.
      cover: v.cover || (v.owner && V.cover(v.preset, { me: { name: v.owner }, nextVideo: v.id }, v.cat)),
      cat: v.cat,
      title: v.title,
      date: v.date,
      views: v.views,
      likes: v.likes,
      dislikes: Number(v.dislikes) || 0,
      comments: v.comments,
      subs: v.subs,
      duration: `${v.minutes}:${String(v.seconds).padStart(2, "0")}`,
      fresh: v.age <= 2,
      trending: !!v.trending && v.age <= 14,
      collab: v.collab ? { name: v.collab.name, kind: v.collab.kind } : null,
    };
  }
  function youtubeOut(state, ch) {
    const yt = ch.youtube;
    const f = facts(state);
    return {
      subs: Number(yt.subs) || 0,
      views: Number(yt.views) || 0,
      videos: Number(yt.count) || 0,
      earned: Number(yt.earned) || 0,
      unpaid: V.payout(yt.unpaid),
      canUpload: yt.lastUpload !== state.currentDate,
      list: yt.videos.slice(0, 24).map(videoOut),
      presets: V.presetsFor(f, lang(), tObj).map((p) => ({ ...p, cover: V.cover(p.id, f) })),
      customCovers: Object.fromEntries(["gameplay", "tutorial", "vlog", "question"].map((cat) => [cat, V.cover("custom", f, cat)])),
      analytics: analyticsOut(yt),
      collab: collabNow(state) ? { name: collabNow(state).name, kind: collabNow(state).kind } : null,
    };
  }
  /** the channel's analytics (the newest twelve videos per video, the totals over every video kept) */
  function analyticsOut(yt) {
    const a = V.analyticsOf(yt.videos);
    return { ...a, rows: a.rows.slice(0, 12) };
  }

  function twitchOut(state, ch) {
    const tw = ch.twitch;
    const raidTargets = safe("creators", () => (ctx.career.creators ? ctx.career.creators.list({ platform: "twitch" }) : []), [])
      .slice(0, 6)
      .map((c) => ({ id: c.id, name: c.name, handle: c.handle, gameId: c.gameId == null ? null : c.gameId }));
    return {
      followers: Number(tw.followers) || 0,
      subs: Number(tw.subs) || 0,
      streams: Number(tw.count) || 0,
      earned: Number(tw.earned) || 0,
      unpaid: Math.round((Number(tw.subs) || 0) * S.SUB_DOLLARS + (Number(tw.unpaid) || 0)),
      live: tw.live ? liveOut(state, tw.live, 0) : null,
      last: tw.streams.slice(0, 10),
      raidTargets,
    };
  }

  function videoDetail(p) {
    const state = ctx.game.state();
    if (!owner(state)) return { ok: false };
    const v = channels(state).youtube.videos.find((x) => x.id === Number(p && p.id));
    if (!v) return { ok: false, error: tr("Dieses Video gibt es nicht mehr.", "That video is gone.") };
    const a = V.analyticsOf([v]).rows[0] || null;
    return {
      ok: true,
      video: { ...videoOut(v), total: v.total, quality: v.quality, announced: v.announced, earned: V.payout(v.views), avd: a ? a.avd : 0, ctr: a ? a.ctr : 0 },
      comments: commentsFor(v),
    };
  }
  const COMMENTS_SHOWN = 12;
  const commentsFor = (v) => V.commentsOf(v, lang(), (k) => ctx.career.rand(k), COMMENTS_SHOWN, tObj);

  /** heart, pin or answer a comment under one of the user's videos; the fans notice (player career) */
  function engage(state, p) {
    const me = owner(state);
    if (!me) return ERR(tr("Keine Karriere geladen.", "No career loaded."));
    const v = channels(state).youtube.videos.find((x) => x.id === Number(p && p.id));
    if (!v) return ERR(tr("Dieses Video gibt es nicht mehr.", "That video is gone."));
    const r = V.engageComment(v, { comment: Number(p.comment), act: p.act, answer: p.answer }, commentsFor(v));
    if (!r.ok) return ERR(r.error === "done" ? tr("Schon erledigt.", "Done already.") : tr("Das geht nicht.", "That does not work."));
    if (r.fans && me.kind === "player") {
      const why = p.act === "reply" ? "answered a YouTube comment" : p.act === "pin" ? "pinned a YouTube comment" : "hearted a YouTube comment";
      safe("fans", () => ctx.career.relate("fans", me.id, r.fans, `creator-hub: ${why}`), null);
    }
    return { ok: true, fans: r.fans, comments: commentsFor(v) };
  }
  ctx.actions.register("yt.upload", (p) => safe("upload", () => upload(ctx.game.state(), p || {}), ERR("error")), { saves: true });
  ctx.actions.register("yt.video", (p) => safe("video", () => videoDetail(p), { ok: false }));
  ctx.actions.register("yt.comment", (p) => safe("comment", () => engage(ctx.game.state(), p || {}), ERR("error")), { saves: true });
  ctx.actions.register("yt.preview", (p) =>
    safe(
      "preview",
      () => {
        const state = ctx.game.state();
        if (!owner(state)) return { ok: false };
        const f = facts(state);
        const yt = channels(state).youtube;
        // the title as it would be: the same seed as the upload
        const rand = ctx.career.rand(`yt:${owner(state).kind}:${owner(state).id}:${state.currentDate}:${p && p.preset}:${yt.seq + 1}`);
        const title = V.titleFor(String(p && p.preset), f, { pick: p && p.pick, title: p && p.title }, lang(), rand, tObj);
        return { ok: true, title: title && withPartner(title, p && p.collab === false ? null : collabNow(state)) };
      },
      { ok: false }
    )
  );

  function view(p) {
    const state = ctx.game.state();
    const me = owner(state);
    if (!me) return { ok: false };
    const ch = channels(state);
    const reach = reachOf(state);
    const team = teamOf(state, me.teamId);
    const posts = state.social && Array.isArray(state.social.posts) ? state.social.posts : [];
    const mine = posts.filter((x) => x && (x.mine || (x.kind === "player" && x.authorId === state.userPlayerId)));
    const limit = Math.max(5, Math.min(100, Number(p && p.limit) || 10));
    const by = p && M.PLATFORMS.includes(p.by) ? p.by : "total";
    const creators = creatorsList();
    const mineReach = me.kind === "player" ? reach : null;
    return {
      ok: true,
      career: me.kind === "club" ? "manager" : "player",
      date: state.currentDate,
      me: {
        kind: me.kind,
        id: me.id,
        name: me.name,
        handle: handleOf(me.name),
        club: team ? team.name : null,
        clubId: team ? team.id : null,
        logo: team ? team.logo || null : null,
        verified: M.total(reach) >= 50000 || me.kind === "club",
        reach,
        total: M.total(reach),
      },
      y: { followers: reach.y, posts: mine.length, feed: feed(state, 30) },
      youtube: youtubeOut(state, ch),
      twitch: twitchOut(state, ch),
      news: newsOf(state),
      pr: prView(state),
      ranking: {
        players: M.rankings(state, "players", { limit, by, mine: mineReach }),
        clubs: M.rankings(state, "clubs", { limit, by }),
        creators: M.rankings(state, "creators", { limit, by, creators }),
      },
      // the top channels of each platform (the platform's own card)
      top: {
        youtube: topOf(state, "youtube", creators, mineReach),
        twitch: topOf(state, "twitch", creators, mineReach),
      },
    };
  }
  ctx.actions.register("view", (p) => safe("view", () => view(p), { ok: false }));
  /** you looked at a platform: its marker goes ({ platform: "youtube" | "twitch" }) */
  ctx.actions.register("seen", (p) =>
    safe(
      "seen",
      () => {
        const ch = channels(ctx.game.state());
        const id = p && p.platform;
        if (!ch || (id !== "youtube" && id !== "twitch")) return { ok: false };
        if (ch.news && ch.news[id]) ch.news[id] = 0;
        return { ok: true };
      },
      { ok: false }
    )
  );

  // the hub's badge and the profile card: small, with every snapshot
  ctx.ui.snapshot((state) =>
    safe(
      "snapshot",
      () => {
        const r = reachOf(state);
        if (!r) return null;
        const s = channels(state).twitch.live;
        return { reach: r, live: s ? { title: s.title, viewers: Math.round(s.viewers) } : null, news: newsOf(state) };
      },
      null
    )
  );

  // ------------------------------------------------------------------ for other plugins

  ctx.services.provide("creator-hub", {
    version: 1,
    /** how visible the user is from streams and videos of the last 30 days, 0..1 (Road to Pro reads it) */
    visibility: (state) => safe("visibility", () => visibilityOf(state || ctx.game.state()), 0),
    /** the user's reach on the three platforms, { y, youtube, twitch }, or null */
    reach: (state) => safe("reach", () => reachOf(state || ctx.game.state()), null),
    /** anybody's: a player, a club ({ kind: "club" }) or a creator */
    reachOf: (x) =>
      safe(
        "reachOf",
        () => (x && x.kind === "club" ? M.clubReach(x) : x && x.platform ? M.creatorReach(x) : M.playerReach(x)),
        null
      ),
    /** the social media manager working for the user ({ name, tier, reach, log }: his last posts, newest first), or
     *  null; the staff pages show his posts */
    socialManager: (state) =>
      safe(
        "socialManager",
        () => {
          const st = state || ctx.game.state();
          const w = prWho(st);
          return w ? { name: w.name, tier: w.tier, reach: w.reach, log: prData(st).log.slice(0, 8).map((x) => ({ date: x.date, text: x.text })) } : null;
        },
        null
      ),
    /** the chat lines of one match for the BakkesMod plugin (later: streams) */
    chatPack: (lang, vars) => X.chatPack(lang, vars),
    /** the running stream for the LIVE indicator ({ title, viewers }), or null */
    live: (state) =>
      safe(
        "live",
        () => {
          const st = state || ctx.game.state();
          const me = owner(st);
          const s = me && channels(st).twitch.live;
          return s ? { title: s.title, viewers: Math.round(s.viewers), since: s.date } : null;
        },
        null
      ),
    /** the last lines of the running stream, for a friend we play with; null when nobody is live */
    lines: (/** @type {number} */ n) =>
      safe(
        "lines",
        () => {
          const p = overlayPayload(ctx.game.state());
          return p.on && !(mate && p.title.startsWith(mate.name + ": ")) ? { title: p.title, viewers: p.viewers, lines: p.lines.slice(-n).map((/** @type {any} */ l) => ({ id: l.id, name: l.name, text: l.text })) } : null;
        },
        null
      ),
    /** a friend we play with is live: their chat shows in our Rocket League while we are not live ourselves */
    mateStream: (/** @type {string} */ name, /** @type {any} */ x) =>
      safe(
        "mateStream",
        () => {
          const had = mate && mate.name === name ? mate.lines : [];
          const last = had.length ? had[had.length - 1].id : 0;
          mate = { name, title: x.title, viewers: x.viewers, at: Date.now(), lines: [...had, ...x.lines.filter((/** @type {any} */ l) => l.id > last)].slice(-12) };
          pushOverlay(false);
          return true;
        },
        false
      ),
    /** a real person writes in the running stream's chat (a co-op friend, from their hub): the hub's chat and the one
     *  in Rocket League; false when nobody is live */
    guestChat: (name, text) =>
      safe(
        "guestChat",
        () => {
          const st = ctx.game.state();
          const me = owner(st);
          const s = me && channels(st).twitch.live;
          const t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 120);
          if (!s || !t) return false;
          say(s, { name: String(name || "Friend").replace(/\s+/g, " ").trim().slice(0, 24) || "Friend", text: t, kind: "friend" });
          pushOverlay(true);
          return true;
        },
        false
      ),
  });

  return {
    owner,
    channels,
    daily,
    view,
    facts,
    upload,
    goLive,
    endStream,
    scan,
    tick,
    beat,
    onScore,
    overlayPayload,
    prWho,
    prEffect,
    pumpWaves,
    /** the chat of the running stream as kept in memory (the tests read it whole) */
    chatLog: () => chat.lines.slice(),
    deactivate() {
      clearInterval(beatTimer);
      clearInterval(waveTimer);
      safe("overlay off", () => pushOverlay(true), null);
    },
  };
};
