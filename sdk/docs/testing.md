# Testing your plugin

You can test most of a plugin without starting the game: Node's own test runner (`node --test`, Node 20+) and the
fake contexts in [`sdk/testing`](../testing). They run your `main.js` and `ui.js` with a `ctx` that records what
your plugin registers and asks for, and they use the core's real manifest check, save store, settings validation
and UI kit, so what passes here behaves the same in the game.

## Set up

Keep the BoostHub repository somewhere on your PC (it has the core the helpers use) and point to it:

```js
// my-plugin/test/my-plugin.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { loadMain, loadWindow, byKey, text } = require("C:/dev/RLC_BoostHub/sdk/testing");

const DIR = path.join(__dirname, "..");
```

If the helpers are copied out of the repository, set `BOOSTHUB_CORE` (or `opts.core`) to the repository's `core`
folder. Run with `node --test`.

## The main part

```js
test("counts finished matches", async () => {
  const main = loadMain(DIR);                 // runs main.js; throws if plugin.json is invalid
  const state = main.newCareer();             // a small fake career (sends game:career-loaded)
  main.emit("game:match-finished", { state, ok: true });
  main.emit("game:match-finished", { state, ok: false, error: "quit" });
  assert.equal(main.snapshot(state).matches, 1);           // what ctx.ui.snapshot gives the window
  assert.deepEqual(await main.invoke("reset"), true);      // an action, like the window calls it
  assert.equal(main.ctx.store.get(state).matches, 0);
});
```

`loadMain(dir, { careerType, language, state })` returns:

| | |
| --- | --- |
| `ctx` | the fake context your plugin got |
| `newCareer(extra?)` | a fake career (`mode`, `currentDate`, `userTeamId`, `userPlayerId`, two teams, three players, `wallet`, `inbox`, `news`); `extra` overrides fields |
| `emit(name, payload)` | send an event (errors are thrown, so the test sees them) |
| `invoke(action, payload)` | call an action; the result is copied like between processes |
| `snapshot(state)` | your part of the snapshot, or `null` outside your careers |
| `hook(id, original, ...args)` | run your hooks on `id` around a fake game function `original` |
| `career` | what your plugin wrote through `ctx.career`: `{ mail, news, post, money, remember, modify }` |
| `hooks`, `pushed`, `logs`, `services`, `actions()`, `settings` | what it registered, pushed and logged |

```js
test("tired players play worse", () => {
  const main = loadMain(DIR);
  const state = main.newCareer();
  const me = main.ctx.career.player(state);
  main.ctx.career.nudge(me, { fatigue: 90 });
  const [mod] = main.career.modify.filter((m) => m.kind === "rating");
  assert.equal(mod.fn(me, state), -2);
});

test("hooks the team strength", () => {
  const main = loadMain(DIR);
  main.newCareer();
  assert.equal(main.hook("league:teamStrength", () => 70, { id: 1 }), 71);
});
```

## The window part

```js
test("the overview shows the count and goes to a team page", async () => {
  const main = loadMain(DIR);
  const state = main.newCareer();
  const win = loadWindow(DIR, { snapshot: main.snapshot(state), invoke: (a, p) => main.invoke(a, p), language: "en" });
  try {
    assert.ok(win.tabs.has("my-plugin.overview"));
    const page = win.render("my-plugin.overview");          // draws the tab, returns its element
    assert.match(text(page), /Progress/);
    win.click(byKey(page, "my-plugin.overview/watched")[0]); // a pill of kit.views
    const card = win.renderCard("my-plugin.card");
    assert.equal(byKey(card, "home/my-plugin").length, 1);
  } finally {
    win.restore();                                           // removes the fake DOM globals
  }
});
```

`loadWindow(dir, { snapshot, invoke, language, settings, choose })` installs a small fake DOM and returns:

| | |
| --- | --- |
| `sections`, `tabs`, `cards`, `headerItems` | what your plugin added (Maps by id) |
| `render(tabId)` | draw a tab like the menu does (runs the last page's cleanup first); returns the element |
| `leave()` | leave the open tab (runs its cleanup) |
| `renderCard(id)` | draw a home card's popup |
| `back()` | press ○ / Esc: `true` when your plugin used it (e.g. a sub-page went back) |
| `click(el)`, `byKey(el, prefix)`, `text(el)` | click, find by `data-focus-key` prefix, read the text |
| `page` | the open tab id (after `ctx.ui.select`, a sub-page `open`, ...) |
| `setSnapshot(data)` | change what `ctx.snapshot()` gives |
| `toasts`, `overlays`, `notes`, `logs` | what your plugin showed |
| `emit(name, data)` | send an event your plugin hears with `ctx.events.on(name)`, e.g. `game:career-loaded` |
| `push(name, data)` | send the window what the main part pushes (`ctx.ui.push`) to `ctx.on(name)` |
| `restore()` | always call it at the end |

`ctx.ui.choice` and `kit.confirm` answer with the first option, or with `opts.choose(def)`.

The fake DOM covers what pages normally use (elements, classes, attributes, events, `textContent`, a subset of
`querySelectorAll`); it has no layout and no CSS. Check looks in the game.

## In the game

The last check is always the real game:

1. `node scripts/check-plugin.js my-plugin`
2. Copy the folder into `Documents\RL Career Core\plugins` and restart the game.
3. The **Plugins** page: active, no problems, the description and features read well in both languages.
4. Use it with a mouse **and** a controller; go back with ○ from every page.
5. Turn on *Performance mode* and look again.
6. Load a player career and a manager career, and the game's main menu without a career.
7. Look at `Documents\RL Career Core\logs\core.log` for lines with your plugin id.
8. Turn your plugin off, restart, load the same career: it must still load and play.
