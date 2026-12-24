"use strict";

/**
 * The Road to Pro pages in a normal browser, on a made-up career (test/fixtures/road-lab.js) with the real Ranked and
 * Road plugins:
 *
 *   node scripts/road-preview.js [day1|season|club|duo] [port] -> http://localhost:5179
 *
 * day1: the first morning. season (default): a team of three some weeks in, with cups, 6Mans, a trial and a permit to
 * ask for. club: signed. duo: with a friend (test/fixtures/road-duo.js); the friend's own hub is on the next port, and
 * POST /lab {score: [3, 1]} ends the running game in the Rocket League stand-in. /?lang=de|en picks the language. POST /lab {days} advances the career. Data goes to dist/road-preview, never to
 * a real install; Rocket League and the game's own engine are not here, "Play in RL" therefore cannot start.
 */

const http = require("http");
const path = require("path");
const fs = require("fs");
const Lab = require("../test/fixtures/road-lab");
const { buildRendererBundle, coreRendererModules } = require("../core/kernel/bundle");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.argv[3] || process.env.PORT) || 5179;
const SCENE = process.argv[2] || process.env.SCENE || "season";
const OUT = path.join(ROOT, "dist", "road-preview", SCENE);
const MIME = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

/** two hubs: some weeks with a friend, series played together, a suggestion and a chat open */
async function together() {
  const Duo = require("../test/fixtures/road-duo");
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const duo = await Duo.start({ base: OUT, log: true, plugins: ["career-ui"], friendName: "zen", season: undefined });
  const r = duo.scene();
  const lines = [{ nova_rl: { goals: 2, assists: 1, saves: 3, shots: 6, score: 540 }, zen_rl: { goals: 1, assists: 2, saves: 2, shots: 4, score: 480 } }, { nova_rl: { goals: 1, saves: 1, shots: 3, score: 310 }, zen_rl: { goals: 3, assists: 1, saves: 4, shots: 7, score: 690 } }];
  const play = async (scores, n) => {
    await duo.games(scores, lines[n % 2]);
    await duo.wait(150);
  };
  const cup = (await duo.act("view")).scene.events.find((e) => e.mode === 2 && e.state.code === "open" && !e.eligibility && e.start > duo.state().currentDate);
  await duo.act("cup", { type: "register", eventId: cup.id });
  while (duo.state().currentDate < cup.start) duo.advance();
  for (let i = 0; r.entries[cup.id] && i < 2; i++) {
    const en = r.entries[cup.id];
    await duo.act("cup", { type: "play", how: "rl", eventId: cup.id, round: en.rounds.length, stageIdx: en.stageIdx });
    await play(Array.from({ length: Math.ceil((en.bestOf || 3) / 2) }, () => [3, 1]), i);
  }
  for (const scores of [[[0, 1], [1, 2], [3, 1], [2, 1], [4, 3]], [[1, 2], [0, 2], [1, 3]]]) {
    duo.advance();
    await duo.act("sixmans", { type: "queue" });
    await duo.act("sixmans", { type: "play", how: "rl" });
    await play(scores, scores.length);
  }
  await Duo.until(() => duo.road(), "road");
  const pair = (await duo.mate()).id;
  await duo.act("duo", { type: "say", text: "gg, das Halbfinale holen wir uns" });
  await duo.wait(60);
  await duo.coop("roadChat", { pair, text: "zweiter Pfosten war offen lol" });
  await duo.wait(60);
  await duo.coop("roadChat", { pair, text: "bin in 10 min wieder da" });
  const more = await Duo.until(async () => (await duo.road()).cups.find((c) => !c.entered), "a cup");
  await duo.coop("roadVote", { pair, key: "cup:" + more.id, yes: true });
  await duo.coop("roadAsk", { pair, what: r.entries[cup.id] ? "cup" : "six", id: r.entries[cup.id] ? cup.id : "" });
  await duo.wait(1200);
  return duo;
}

async function career() {
  const plugins = ["ranked", "road-to-pro", "career-ui"];
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const lab = await Lab.start({ base: OUT, plugins, log: path.join(OUT, "core.log") });
  if (SCENE === "day1") return lab;
  lab.advance(4);
  Lab.team(lab, ["mirow", "tessel"]);
  lab.advance();
  const r = lab.scene();
  const play = async (id) => {
    for (let i = 0; r.entries[id] && i < 15; i++) {
      const en = r.entries[id];
      const x = await lab.act("cup", { type: "play", eventId: id, how: "sim", round: en.rounds.length, stageIdx: en.stageIdx });
      if (!x.ok) break;
    }
  };
  for (let day = 0; day < (SCENE === "club" ? 60 : 47); day++) {
    const v = await lab.view();
    for (const e of v.scene.events) if (e.mode === 3 && e.state.code === "open" && !e.eligibility && e.start > v.date) await lab.act("cup", { type: "register", eventId: e.id });
    for (const en of Object.values(r.entries)) if (en.event.start <= v.date) await play(en.event.id);
    if (day % 2 === 0 && !r.six.lobby) {
      await lab.act("sixmans", { type: "queue" });
      await lab.act("sixmans", { type: "play", how: "sim" });
    }
    lab.advance();
  }
  // a mate under contract elsewhere: the release has to be asked for
  const s = lab.state();
  const v = await lab.view();
  if (SCENE === "club" && !r.club) {
    const d = lab.data();
    const club = s.teams.find((t) => t.name === "Kestrel");
    d.offer = { id: 900, clubId: club.id, club: club.name, role: "squad", wage: 900, seasons: 2, expires: "2099-01-01", evalOvr: 72 };
    for (const k of Object.keys(r.entries)) delete r.entries[k];
    await lab.act("sign");
    lab.advance(3);
  }
  const id = v.scene.events.find((e) => e.mode === 3 && e.state.code === "open" && !e.eligibility)?.id;
  if (id) await lab.act("cup", { type: "register", eventId: id });
  return lab;
}

(async () => {
  if (SCENE === "duo") {
    const duo = await together();
    serve({ kernel: duo.host, state: duo.state, advance: duo.advance, duo }, PORT);
    serve({ kernel: duo.friend, state: () => null, duo }, PORT + 1);
    return;
  }
  serve(await career(), PORT);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

function serve(lab, port) {
  const { kernel } = lab;
  const clients = new Set();
  const send = (name, data) => {
    for (const c of clients) c.write(`data: ${JSON.stringify({ name, data })}\n\n`);
  };
  kernel.events.on("ui:push", ({ name, data }) => send(name, data));
  kernel.events.on("settings:changed", (d) => send("settings:changed", d));

  const snapshot = () => ({ career: JSON.parse(JSON.stringify(lab.state())), player: { week: {} } });
  const BRIDGE = `window.RLCBridge = {
    version: 1,
    invoke: (target, action, payload) => fetch("/invoke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target, action, payload }) }).then((r) => r.json()),
    subscribe: (fn) => { const es = new EventSource("/events"); es.onmessage = (e) => fn(JSON.parse(e.data)); return () => es.close(); },
  };`;
  const page = (lang) => `<!doctype html><html><head><meta charset="utf-8"><title>Road to Pro – preview</title>
<style>body{margin:0;font:14px system-ui;background:#0b0d14;color:#ccd}</style></head><body><div id="app"><div class="topbar"><div class="ident"><span class="ident-name">nova</span><span class="ident-club">Free Agent</span></div></div>
<div class="navrow"><div class="nav">${["home:Home", "squad:Squad", "season:Season", "calendar:Calendar", "stats:Stats"].map((x) => x.split(":")).map(([id, l]) => `<button data-action="tab" data-tab="${id}"${id === "home" ? ' class="active"' : ""}>${l}</button>`).join("")}</div></div>
<div class="grid-home"></div></div>
<script>let S = ${JSON.stringify(snapshot()).replace(/</g, "\\u003c")}; function render() {}
// the two screens of the game that Road to Pro adds to
function openFullTime() {}
function langButtonHtml() { return ""; }
function freeAgentHtml() { return '<div class="fa"><h1>Your contract is up</h1><p>Choose a club</p></div>'; }</script>
<script src="/bridge.js"></script><script src="/bundle.js?lang=${lang}"></script></body></html>`;

  function bundle(lang) {
    const plugins = kernel.plugins.active().filter((r) => fs.existsSync(path.join(Lab.PLUGINS, r.id))).map((r) => {
      const dir = path.join(Lab.PLUGINS, r.id); // the repo's own file, so a reload shows changes
      const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
      return { id: r.id, info: { name: r.manifest.name, version: r.manifest.version, careers: r.manifest.careers, base: `/plugin/${r.id}` }, files: r.manifest.renderer.map((f) => ({ name: f, code: read(f) })), styles: r.manifest.styles.map(read) };
    });
    for (const k of Object.keys(require.cache)) if (k.includes(`${path.sep}core${path.sep}renderer${path.sep}`)) delete require.cache[k];
    return buildRendererBundle({
      modules: coreRendererModules(path.join(ROOT, "core")),
      entry: "renderer/main",
      boot: { version: kernel.version, gameVersion: kernel.gameVersion, language: lang, languages: { list: [], active: lang, pack: null }, settings: kernel.settings.describe(), assets: "/assets" },
      globals: ["S", "render", "openFullTime", "freeAgentHtml", "langButtonHtml"],
      plugins,
    });
  }
  const file = (res, base, rel) => {
    const f = path.resolve(base, decodeURIComponent(rel));
    if (!f.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(f)) return reply(res, 404, "text/plain", "not found");
    res.writeHead(200, { "content-type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  };

  http
    .createServer(async (req, res) => {
      try {
        const url = req.url.split("?")[0];
        const lang = /[?&]lang=de\b/.test(req.url) ? "de" : "en";
        if (url === "/") return reply(res, 200, "text/html", page(lang));
        if (url === "/sweep.js") return reply(res, 200, "text/javascript", fs.readFileSync(path.join(__dirname, "road-sweep.js"), "utf8"));
        if (url === "/bridge.js") return reply(res, 200, "text/javascript", BRIDGE);
        if (url === "/bundle.js") return reply(res, 200, "text/javascript", bundle(lang));
        if (url.startsWith("/assets/")) return file(res, path.join(ROOT, "core", "assets"), url.slice(8));
        const own = /^\/plugin\/([a-z-]+)\/(.+)$/.exec(url);
        if (own) return file(res, path.join(Lab.PLUGINS, own[1]), own[2]);
        if (url === "/events") {
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
          res.write(": hi\n\n");
          clients.add(res);
          req.on("close", () => clients.delete(res));
          return;
        }
        let body = "";
        for await (const chunk of req) body += chunk;
        const q = body ? JSON.parse(body) : {};
        if (url === "/lab" && req.method === "POST") {
          if (q.score && lab.duo) await lab.duo.games([q.score], q.lines);
          else lab.advance(Math.max(1, Math.min(60, Number(q.days) || 1)));
          return reply(res, 200, "application/json", JSON.stringify({ date: lab.state().currentDate }));
        }
        if (url === "/invoke" && req.method === "POST") {
          try {
            const result = await kernel.invoke(q.target, q.action, q.payload);
            return reply(res, 200, "application/json", JSON.stringify({ ok: true, result: result === undefined ? null : result }));
          } catch (e) {
            return reply(res, 200, "application/json", JSON.stringify({ ok: false, error: e.message }));
          }
        }
        reply(res, 404, "text/plain", "not found");
      } catch (e) {
        reply(res, 500, "text/plain", String(e && e.stack));
      }
    })
    .listen(port, "127.0.0.1", () => console.log(`Road to Pro preview (${SCENE}, ${lab.state()?.currentDate || "the friend's hub"}): http://localhost:${port}`));
}

function reply(res, code, type, body) {
  res.writeHead(code, { "content-type": type + "; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}
