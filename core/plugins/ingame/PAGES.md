# Pages of the menu inside Rocket League

The hub drawn inside Rocket League does not show the hub's pages. It has pages of its own: built for a TV-size picture,
few things at once, the player's car and the lit arena in the open middle. This file is how to write one.

**Not a recolour.** Read the hub page for its data and its functions, then forget its layout. Ask: what does the player
want here first? That is the left column. What explains the selected thing? That is the right panel. What do they do
with it? That is the button at the bottom. Everything else is one step deeper (`page.open`) or in a part (L1/R1).
Nothing the hub page can do may be missing, but it may be hidden one press away.

## The look

- 1920 x 1080 always (the window scales itself). Free middle: roughly x 745-1247. Car and platform stand there.
- `left` is 672 wide, `right` 600, both from y 289 (302 with parts). A bar at the bottom sits at y 924-1030.
- `wide: true`: left 1100, right 600 (brackets, tables, line-ups). `full`: the whole width, for the rare page that needs it.
- Columns must not run off the picture: put long content in `ig.scroll(id, ...)`. The page itself never scrolls.
- Colours only through the variables in css/look.css: `--glass --glass-2 --edge --edge-2 --text --dim --faint --coral
  --cyan --green --amber --cta`. Coral = selected or the main button. Orange = the opponent. Amber = stars, medals,
  money. Blue bars = progress. No other accent colours, no gradients of your own behind text, no solid dark boxes.
- Type: titles are set by `ig.head`/`ig.sec`. Text 18-22 px, never under 16. Weight 400-550, 600 for the big thing.
- Plain names, no invented systems, no filler text, no explanations of the obvious. Short lines.
- Texts through `L("Deutsch", "English")`; German with "ss", never the sharp s. Numbers and dates through the helpers
  the hub page uses.
- Motion comes with the blocks (`mv`, rows, cards slide in from their side). Add small ones where something changes:
  a number that counts up, a bar that fills. Everything must stand still under `html.rlc-lite`.

## A page

```js
ig.own("stats.me", {
  place: "stats",                  // the car's place in the arena (scene.js, PLACES) or (v, part) => name
  mid: true,                       // two columns: the car keeps to the gap (default for left + right)
  title: L("Deine Statistik", "Your stats"),   // left out: the tab's name
  sub: (v, part) => "...",         // the grey line under the title
  load: async () => data,          // anything; asked again every 6 s (every: ms) and after page.do
  sig: (v, part) => [...],         // what makes the page draw again (default: the whole of v as JSON)
  parts: (v) => [{ id: "season", title: L("Saison", "Season") }, ...],   // L1/R1; left out: one page
  view: (v, part, page) => ({
    left: { title: L("Matches", "Matches"), nodes: [...] },
    right: { title: ..., nodes: [...] },
    bar: { say: [[t(L("Form: ", "Form: ")), h("strong", null, "7.4")]], cta: { key, title, sub, icon, run, off, busy }, more: [ig.btn2(...)] },
    // or: full: [...], wide: true, title / sub for a page inside the page, tools (right of the parts)
  }),
  action: (a, page) => false,      // "aux" (Square / X / Space), "aux2" (Triangle / Y / Tab)
  hints: (v, part) => [["aux", L("Suchen", "Search")]],
});
```

`page.open(x)` shows a page inside the page (`page.sub === x` in view; Back returns), `page.go(part)`,
`page.do(fn, okText)` runs an action, says what went wrong and loads again, `page.draw()`.

What the hub shows in a window of its own (backups, My world, the ranked party) is a page over whatever is there:
`ig.own("over.name", { over: true, ... })`, opened with `page.show()`; Back returns to where it was opened. Its hub
window hands over when `RLC.ingame.<opener>` is there (see world-plus/ui.js). Forms are lists of values:
`ig.tools.values(id, [{ type: "text" | "num" | "pick" | "color" | "switch" | "go", ... }])` with `ig.tools.turn` as the
page's `action` (ui/p-tools.js, ui/p-world.js).

`tab/<id>` screens that are not built with `ig.own` (ui/ranked.js) use the same blocks directly.

## Blocks

From ui/page.js: `ig.head sec card tag stats track btn2 bar`. From ui/own.js: `row tile grid table kv panel inset line
big meter empty seg photo scroll listDetail`. From ui/base.js: `h t L safe facts team logo crest date when rank act
press shot car career`. Read those three files first, they are short.

- `ig.listDetail({ id, items, key, row, detail, run, card })` returns `{ list, detail }`: list left, panel right that
  follows the selection. This is the normal shape of a page.
- Every button needs a `data-focus-key` that is unique and stays the same between draws (the blocks take `key`).
  `first: true` on the one thing that is selected when the page opens.
- The controller must reach everything: up/down inside a column, left/right between columns. No hover-only things.
- `ig.act({ action, ...data })` presses one of the game's own buttons without it being on screen.
- `ctx.ui.choice({ title, text, options })` asks; `ctx.ui.toast(text, kind)` says.

## The scene

A menu has one place in the arena for its list and all its pages (`PLACE` in ui/home.js); `place:` counts only for pages
outside of those menus and in Play. Selecting something never moves the scene. The car never slides: another place comes
after a blink, `ig.car("go")` lets it drive off and in at the next shot, `{ in: true }` lets it drive in.

## Data of another plugin

A plugin's `ctx.invoke` only reaches its own main side. A page here gets another plugin's data through a small object
that plugin's ui.js puts on `RLC` (like `RLC.ranked`): `RLC.<camelCaseId> = { view: () => ctx.invoke("view"), ... }`.
Export what exists, do not move or rewrite the plugin's logic, and do not change what its hub page shows. Look the
object up when it is needed, never at load time: plugins start in any order. If it is missing, `when: () => !!RLC.x`
keeps the hub's own page.

The game's own data is in `ig.career()` (the snapshot's career) and `ctx.game.snapshot()`.

## A page of the hub that is a part of another page here

The hub may get a page this menu already has a place for (the season calendar: its events are the part "Events" of the
Season page). Then the hub's tab gets no page here at all: put it in `INSTEAD` (ui/frame.js) with the page and the part
it belongs to. It is never listed, its badge counts for that page, and whatever opens it (a mail, a card,
`ig.openPage`, `ctx.ui.select`) lands on that part. The hub's own window keeps its page.
