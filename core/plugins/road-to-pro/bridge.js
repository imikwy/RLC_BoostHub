"use strict";

/**
 * What one system tells the others: a promotion in 6Mans, a rank in Ranked, a run in a cup, a signing. Discord always
 * hears it (talk.js picks people who fit); Y only when the scene has a reason to know you. An unknown player on his
 * first day is no news for media and pros.
 */

const { seeded } = require("./logic");
const { rankShort } = require("./ranks");
const Talk = require("./talk");
const Discord = require("./discord");

/** known well enough for strangers on Y: a prospect, a signed player, somebody who made it before */
const famous = (r) => Boolean(r.club || r.proGraduated || (Number(r.standing?.level) || 1) >= 4 || r.officialTeam);

const Y_TEXT = {
  upset: [["{me} and {team} just sent {opp} home. Orgless. Remember the name.", "{me} und {team} haben gerade {opp} rausgeworfen. Ohne Organisation. Den Namen merken."], ["{opp} out against {team}?? The scene is healthy, folks.", "{opp} raus gegen {team}?? Der Szene geht es gut, Leute."]],
  top16: [["Top {place} at {event} for {team}. {me} is for real.", "Top {place} bei {event} für {team}. {me} meint es ernst."], ["Did not have {team} in the top {place} of {event}. Respect, {me}.", "{team} in den Top {place} bei {event} hatte ich nicht auf dem Zettel. Respekt, {me}."]],
  title: [["{team} win {event}! What a run by {me}.", "{team} gewinnen {event}! Was für ein Lauf von {me}."]],
  sixX: [["{me} is Rank X in 6Mans now. One step from the pros' lobbies.", "{me} ist jetzt Rang X in 6Mans. Noch ein Schritt bis zu den Lobbys der Profis."]],
  sixS: [["{me} made Rank S in 6Mans. Those lobbies are no joke.", "{me} hat Rang S in 6Mans erreicht. Diese Lobbys sind kein Spass."]],
  signed: [["{club} sign {me}. Smart pickup.", "{club} verpflichten {me}. Kluger Griff."], ["Been waiting for somebody to sign {me}. {club} did it.", "Ich habe darauf gewartet, dass jemand {me} holt. {club} hat es getan."]],
  pro: [["From fastcups to {club}: {me} is officially one of us now.", "Von Fastcups zu {club}: {me} ist jetzt offiziell einer von uns."]],
};
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

module.exports = function bridge(ctx) {
  const y = () => (ctx.services.has("y-posts") ? ctx.services.get("y-posts") : null);

  /** a pro of the region writes about you. `always`: news in itself, whoever you are. Returns the post's id or null */
  function yPost(state, r, kind, vars, always = false) {
    if (!always && !famous(r)) return null;
    const svc = y();
    if (!svc?.post) return null; // the Y plugin is off: nothing happens
    const key = `${kind}:${vars.key || r.day}`;
    if ((r.yTold ||= []).includes(key)) return null;
    const rand = seeded("ytold:" + key), home = String(r.region).toLowerCase(), region = new Map((state.teams || []).map((t) => [t.id, t]));
    const pros = (state.players || []).filter((p) => p && !p.isUser && !p.retired && p.id !== state.userPlayerId && p.rating >= 74 && region.get(p.teamId)?.region === home && p.teamId !== state.userTeamId);
    if (!pros.length) return null;
    const by = pros[Math.floor(rand() * Math.min(pros.length, 40))], [en, de] = Y_TEXT[kind][Math.floor(rand() * Y_TEXT[kind].length)];
    const all = { me: r.name, team: r.club || r.teamName || r.name, club: r.club, ...vars };
    let id = null;
    try {
      id = svc.post({ kind: "road", author: by.id, vars: { to: state.userPlayerId, tone: "warm", text: fill(en, all), textEn: fill(en, all), textDe: fill(de, all) } });
    } catch (e) {
      ctx.log.debug("road-to-pro: y post: " + e.message);
    }
    if (id == null) return null;
    r.yTold.push(key);
    r.yTold.splice(0, Math.max(0, r.yTold.length - 60));
    return { id, by: by.name };
  }

  const tell = (r, posts) => posts.forEach((x) => Discord.post(r, x.channel, x.text, x.from));

  /** a finished 6Mans series */
  function six(state, r, rec, members) {
    if (rec.promoted) {
      const high = ["A", "X", "S"].includes(rec.promoted);
      // only people of that rank know what it takes
      const peers = members.filter((m) => Talk.sixOf(m) === rec.promoted);
      tell(r, Talk.buzz(r, peers.length >= 3 ? peers : members, `six:${rec.id}`, high ? [`yo @${r.name} rank ${rec.promoted}, welcome to the real lobbies`, `gg @${r.name}, that climb was fast`] : [`gg on rank ${rec.promoted} @${r.name}`], `YOO rank ${rec.promoted}?? well deserved bro`));
      if (["X", "S"].includes(rec.promoted)) yPost(state, r, "six" + rec.promoted, { key: rec.id }, true);
    } else if (rec.won && r.six.streak === 5) tell(r, Talk.buzz(r, members, `streak:${rec.id}`, [`somebody stop @${r.name} in rank ${rec.rank} lobbies, 5 in a row now`], `5 6mans in a row, ur on one today`));
  }

  /** a finished Ranked game: a new rank for the first time, a streak */
  function ranked(state, r, info, members) {
    const mode = Number(info.mode) || 2, now = rankShort(r["mmr" + mode], mode);
    const seen = (r.rankSeen ||= {}), order = ["GC1", "GC2", "GC3", "SSL"], at = order.indexOf(now);
    if (seen[mode] == null) seen[mode] = at; // the rank the career began with is nothing to celebrate
    else if (at > seen[mode]) {
      seen[mode] = at;
      const peers = members.filter((m) => rankShort(m["mmr" + mode], mode) === now);
      tell(r, Talk.buzz(r, peers, `rank:${mode}:${now}`, [`@${r.name} ${now} in ${mode}s, gg. took me ages to get here`, `another one in ${now} lobbies lol, gl up here @${r.name}`], now === "SSL" ? `SSL???? BRO. we're celebrating this one` : `${now} in ${mode}s!! knew u had it`));
    }
    if (info.won && r.rankedStreak === 7) tell(r, Talk.buzz(r, members, `rstreak:${r.day}`, [], `7 wins in a row wtf, let me in the party next time`));
    const top = r.rankedRegionRank != null && r.rankedRegionRank <= 100;
    if (top && !r.top100Told) {
      r.top100Told = r.day;
      tell(r, Talk.buzz(r, members, `top100:${r.day}`, [`wait @${r.name} is top 100 ${r.region} now??`], `top 100 in ${r.region} man, that's actually insane`, 1700));
    }
  }

  /** a finished cup */
  function cup(state, r, e, { champion, place, upset }, members) {
    if (upset) yPost(state, r, "upset", { opp: upset, key: e.id }, Boolean(e.kind));
    if (champion && e.tier !== "G") {
      tell(r, Talk.buzz(r, members, `cup:${e.id}`, [`${r.teamName || r.name} really won ${e.title}, gg @${r.name}`, `watched the final, that was clean @${r.name}`]));
      if (e.kind || ["B", "S"].includes(e.tier)) yPost(state, r, "title", { event: e.title, key: e.id }, true);
    } else if (e.kind && e.mode === 3 && place <= 16) {
      tell(r, Talk.buzz(r, members, `cup:${e.id}`, [`top ${place} at ${e.title} for ${r.teamName || r.name}, that's big @${r.name}`]));
      yPost(state, r, "top16", { event: e.title, place, key: e.id }, !r.club);
    }
  }

  /** something a pro wrote about you on Y is talked about in Discord, now and then */
  function echo(state, r, members) {
    const posts = (state.social?.posts || []).slice(0, 80).filter((p) => p && p.date === r.day && p.targetId === state.userPlayerId && !p.mine && p.authorId != null && p.id !== r.yEcho);
    if (!posts.length || seeded(`yecho:${r.day}`)() > 0.4) return;
    const p = posts[0], who = p.name || p.handle || "somebody";
    r.yEcho = p.id;
    const friend = [...(r.stack || []), ...(r.friends || [])][0];
    if (friend) Discord.post(r, "@" + friend, `yo did u see what ${who} posted about u on Y??`, friend);
    else tell(r, Talk.buzz(r, members, `echo:${p.id}`, [`${who} posting about @${r.name} on Y now, he's getting known`]));
  }

  return { six, ranked, cup, echo, yPost, famous };
};
