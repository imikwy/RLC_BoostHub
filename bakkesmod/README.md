# RLCareerCore — BoostHub's BakkesMod plugin

Our own BakkesMod plugin, under the [BoostHub License](../LICENSE) like the rest of BoostHub (the ImGui it is
built with is MIT: see [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)). It is the part of the car editor that lives
inside Rocket League:

- **Item list**: writes every product of the game (id, names, slot, quality, paintable, packages, the bodies a
  decal is made for, the paints) to `data\rlcareercore\items.json`. The core uses it for exact item pictures and
  for items the hub's own list does not know.
- **Live look**: shows a preset on your own car in freeplay, through the item mod (`cl_itemmod_code`). Your own
  values are kept and put back when the preview ends. Never during an online match.
- **Editor in the game**: an ImGui window on the right of the screen. It has the slots and a searchable picture
  grid, plus paints, team colours and Save / Cancel. It works with a controller too.
- **Showroom stage**: in freeplay the car stands on a round, lit turntable on the left of the screen while you
  edit it on the right (see [Showroom](#showroom)).
- **Bots give up**: in the hub's offline match a bot team that is far behind may forfeit, by a profile the core
  sends (see [Bots give up](#bots-give-up)).
- **Hold the first kickoff**: the hub's offline match waits at its first kickoff until you press a key or
  button in Rocket League (see [Hold the first kickoff](#hold-the-first-kickoff)).
- **Keys in career matches**: the hub's own plugin puts tactics and kickoff calls on the D-pad and 1–4 for every
  career match; this gives those keys back and puts the four buttons on keys you choose (see
  [Keys in career matches](#keys-in-career-matches)).
- **Notices in the match**: the forfeit, the forfeit offer and the held kickoff show as plain text without a box,
  by default centred under the game's scoreboard, or at one of seven other spots (see
  [Notices in the match](#notices-in-the-match)).
- **LIVE while streaming**: while the user streams in the hub's Social Hub, a red LIVE badge, the viewers and
  the stream's chat show in the game, and the score of the hub's match goes back so the chat reacts to every goal
  (see [LIVE while streaming](#live-while-streaming)).
- **Training in free play**: counts the time really played in free play and the ball touches for the core's
  Training plugin, and shows a small training line with "+30 XP" after every 5-minute block (see
  [Training in free play](#training-in-free-play)).
- **Bots in the game's chat**: the quick chat lines of the hub's bots ("I got it!", "Nice shot!") show in
  Rocket League's own chat feed under the bot's name, like a real player's message (see
  [Bots in the game's chat](#bots-in-the-games-chat)).

The plugin knows nothing about careers itself. The core (the `car-presets` plugin) sends it the presets and
takes back what was saved.

## Build

You need Visual Studio 2022 with "Desktop development with C++" (it brings CMake and Ninja), and BakkesMod
installed (its SDK is in `%APPDATA%\bakkesmod\bakkesmod\bakkesmodsdk`).

```
scripts\build-bakkesmod.cmd
```

This configures and builds Release in `bakkesmod\build`, runs the self test (`rlcc_selftest.exe`: the item mod
encoder, JSON, presets, the protocol, the showroom's framing and platform math, where the notices go), and copies `RLCareerCore.dll` to `core\plugins\car-presets\bakkesmod\`.
ImGui comes from the SDK's `imgui_bm.zip` and is unpacked into `bakkesmod\third_party` at configure time.

By hand:

```
cmake -S bakkesmod -B bakkesmod\build -G Ninja -DCMAKE_BUILD_TYPE=Release [-DBAKKESMOD_SDK=<sdk folder>]
cmake --build bakkesmod\build
bakkesmod\build\rlcc_selftest.exe
```

## Install

The hub does it itself. While Rocket League is closed, the car-presets plugin copies the DLL to
`<BakkesMod>\plugins\RLCareerCore.dll` and adds `plugin load rlcareercore` to `<BakkesMod>\cfg\plugins.cfg`.
If the setting "Editor in Rocket League" is off, both are removed again. By hand:

```
node scripts\bakkesmod-plugin.js state
node scripts\bakkesmod-plugin.js install
node scripts\bakkesmod-plugin.js uninstall
```

Both refuse while `RocketLeague.exe` runs. Running them again changes nothing. Uninstall also deletes the
pictures in `data\rlcareercore\thumbs`.

## In the game

| | |
|---|---|
| F2 → Plugins → BoostHub | settings and help |
| `rlcc_editor` | open / close the editor (the active preset of the last career) |
| `rlcc_dump_items` | write `items.json` again now |
| `rlcc_status` | print what the plugin does |
| `rlcc_preview_file <path> [orange]` | show a preset from a JSON file (core preset shape) on your car |
| `rlcc_preview_stop` | end the live look, your own values come back |
| `rlcc_showroom [0\|1]` | showroom stage on / off (freeplay) |
| `rlcc_showroom_reset` | the showroom's view back to the start (3/4 front view) |
| `rlcc_poll` | read the inbox now (otherwise every 200 ms) |

Cvars:

| cvar | default | meaning |
|---|---|---|
| `rlcc_live` | 1 | live look allowed |
| `rlcc_live_method` | `direct` | `direct` (the look goes to the player, one fresh car), `itemmod_respawn`, `bot` (SetBotLoadout) or `force` (ForceSetLoadout). An old `itemmod` counts as `direct` |
| `rlcc_showroom_auto` | 1 | the editor opens with the showroom stage in freeplay (also after "Start freeplay") |
| `rlcc_showroom_rotate` | 1 | the turntable turns by itself |
| `rlcc_showroom_speed` | 7 | turntable degrees per second (0–45) |
| `rlcc_showroom_platform` | 1 | draw the platform under the car |
| `rlcc_showroom_dim` | 0.5 | how much the arena around the car is dimmed (0 = off, at most 0.9) |
| `rlcc_block_input` | 1 | the car takes no driving input while the editor is open in freeplay |
| `rlcc_ui_scale` | 1.0 | size of the editor |

Controller in the editor:

- LB / RB: slot
- D-pad or left stick: move
- A: choose
- B: back / cancel
- X: blue / orange
- Y: save
- R3 (right stick click): showroom on / off
- L3 (left stick click): reset the showroom's view
- Back: boost flames in the showroom
- Right stick: turn the car (left / right), camera height (up / down)
- Triggers: zoom (left out, right in)

Start is left to the game (its pause menu).

## Showroom

What it looks like: the car stands still on a round platform in the left part of the screen, the part the editor
leaves free, seen from a little above at a 3/4 front angle with its nose towards the editor. The platform is dark
graphite with a soft light in the middle, a glowing gold rim, a fine inner ring and turntable marks that turn
with the car. The arena around it is dimmed with a soft vignette. A small bar at the top of the free part (the game's HUD
is at the bottom; the SDK has no safe way to hide it) has "Turntable"
(on / off) and "Reset view".

- **Mouse**: drag left of the editor to turn the car (and up / down for the camera's height), wheel to zoom,
  double click to reset. The turntable pauses while you turn it and goes on 2.5 s later.
- **Starts by itself** when the editor opens in freeplay (`rlcc_showroom_auto`). Opened in the main menu, the
  editor shows "Start freeplay"; once freeplay has loaded (and the car is there) the look goes on the car and
  the stage starts. If loading closes the editor window, it opens again in freeplay.
- **Off again** (the Showroom button, closing the editor, leaving freeplay, unloading the plugin): the car and
  the ball go back to where they were, with their speed and turn.

How it works:

- **The car held still**: the SDK has no "freeze" known to work with a turning car, so the plugin sets the car's
  place (its hitbox's middle over a spot on the blue half, x 0, y -2300), turn and speed itself on every physics
  step (`TAGame.Car_TA.SetVehicleInput`, before the step) and every frame. Only the height is left to the game,
  so the car stands on its wheels at its own ride height. The ball is parked on the centre spot, behind the
  camera.
- **No driving while the editor is open**: keyboard and mouse never reach the game while the editor window is
  open (`ShouldBlockInput`). A controller is not held back by BakkesMod, so the same hook clears the car's
  driving input while the editor is open in freeplay (`rlcc_block_input`). BakkesMod's own menu keys are binds
  that would be held back too, so the editor runs them itself: every F1-F12 bind in `cfg\binds.cfg` whose
  command is `togglemenu ...` (by default F2 settings, F6 console) works while the editor is open. The keys are
  read with `GetAsyncKeyState` while the game is the window in front (a press shorter than a frame never shows
  in ImGui); the log says "editor: F6 -> togglemenu console2" for each.
- **The camera**: Rocket League's camera computes its view every frame and stores it in the camera's
  `CameraCache` (`Engine.Camera.FillCameraCache`); the renderer draws what is in that cache. `SetPOV` / `GetPOV`
  work on the camera's `ViewTarget.POV`, which is only the input of the next update, so they change nothing on
  screen (tested in freeplay: `SetPOV`, `SetLocation`/`SetRotation`/`SetFOV`, `SetViewTarget` and shake offsets
  after every camera function that runs there; `TAGame.Camera_TA.UpdateCamera` does not exist and
  `Engine.Camera.UpdateCamera` is never called). So after every `FillCameraCache` the plugin writes its own view
  (FOV 55, from the middle of the pitch, a little above the car) straight into `CameraCache.POV`. Its place in
  the camera object is not in the SDK: it is found once per camera object as the copy of the game's view that
  lies 0x4c bytes before `ViewTarget.POV` (the UE3 layout `CameraCache`, `LastFrameCameraCache`,
  `ViewTarget{Target, Controller, POV}`; 0x43c in the build tested). Reads and writes are guarded; if the layout
  is not found the log says "camera view not found" and the game's camera stays. The view is turned right so
  the car lands in the middle of the free part: the editor's real left edge on screen decides where that is.
  The plugin measures every frame where the car really landed (canvas projection, only while its view is on
  screen) and corrects its idea of the game's field of view, so the car stays in place at 16:9, 16:10, 21:9
  and any UI scale. The distance is chosen so the platform fills about 68 % of the free width and the car fits
  the screen's height.
- **The platform and the dim** are drawn with ImGui behind every window: a canvas drawable projects the
  platform's rings, the turntable marks and the car's shape every frame, and the editor draws them. Every piece
  of the platform is clipped against the car's outline on screen, made of convex parts: each wheel (from the
  game, `VehicleSim.GetWheels()`: rest position and radius; an Octane's layout scaled to the hitbox if none) as a
  disc standing on the floor, and the body as rounded rings about the hitbox (`GetLocalCollisionExtent`) from a
  little under its bottom to its top, never down to the floor. The platform is hidden only inside these parts,
  so it shows in front of the bumpers and under the car between the wheels, and the car stays in front of it. The platform's size follows the car's hitbox. The dim leaves an ellipse around the car and the
  platform clear and reaches its full strength (`rlcc_showroom_dim`) three quarters of the way to the farthest
  corner of the screen.

## Protocol (version 1)

Everything is a file in `%APPDATA%\bakkesmod\bakkesmod\data\rlcareercore\`. Both sides write a file under a
temporary name (`*.tmp`) and rename it, so a reader never sees half a file. Every JSON has these two fields:

- `"v"`: the protocol version. A reader takes `1 ≤ v ≤ its own` and ignores the rest.
- `"kind"`: one of the kinds below.

Times (`at`) are milliseconds since 1970.

No RCON is needed. The plugin reads its inbox every 200 ms; `rlcc_poll` (for example over RCON, once it is in
`data\rcon_commands.cfg`) only makes that happen at once.

### Files

| file | writer | kind | |
|---|---|---|---|
| `items.json` | plugin | `rlcareercore-items` | the game's products; rewritten only when they change |
| `status.json` | plugin | `rlcareercore-status` | what the plugin does; `at` renewed at least once a second |
| `presets.json` | core | `rlcareercore-presets` | the loaded career's presets, for `rlcc_editor` |
| `restore.json` | plugin | – | the user's item mod values while a live look is on (crash safety) |
| `to-game\<ms13>-<n4>.json` | core | `rlcareercore-command` | one command per file, done in name order, then deleted |
| `to-core\<ms13>-<n4>.json` | plugin | `rlcareercore-event` | one event per file; the core deletes it after reading |
| `thumbs\<package>.png` | core | – | item pictures (about 128 px) for the editor, named by thumbnail package |
| `thumbs-raw\<package>.raw` | plugin | – | a picture the game read itself: `RLT1`, width, height, kind (0 BGRA, 1 DXT1, 2 RGBA, 3 DXT3, 5 DXT5), pixels. The core makes the PNG and deletes it |

### items.json

```json
{ "v": 1, "kind": "rlcareercore-items", "at": 0, "plugin": "1.0.0", "build": "<psy build id>",
  "lang": "de", "hash": "<fnv of the content>", "count": 0,
  "bakkesmod": 95, "written": "<iso time>",
  "slots": [ { "index": 0, "label": "...", "online": "..." } ],
  "paints": [ { "id": 1, "label": "Crimson", "hex": "#...", "visible": true } ],
  "products": [ { "id": 376, "slot": 2, "label": "...", "ascii": "...", "quality": 3, "paintable": true,
                  "blueprint": false, "container": false, "currency": false, "schematic": false,
                  "licensed": false, "asset": "<asset package>", "thumb": "Wheel_..._T_SF", "thumbAsset": "...",
                  "bodies": [23] } ] }
```

`bodies`: the bodies a decal (or wheel, ...) is made for. An empty list means it fits every car.

### status.json

```json
{ "v": 1, "kind": "rlcareercore-status", "at": 0, "plugin": "1.0.0", "loaded": true, "pid": 0,
  "where": "menu|freeplay|training|offline-match|online|replay|unknown|unloaded",
  "live": { "on": false, "method": "itemmod", "why": "" },
  "editor": { "open": false, "target": -1, "career": "" },
  "items": { "count": 0, "at": 0 }, "showroom": false, "lang": "de",
  "matchBinds": { "mode": "hub", "active": false, "hubHolds": false }, "notices": "top-center", "stream": false,
  "botChat": true, "freeplay": { "touches": 0, "activeMs": 0 }, "error": "" }
```

`freeplay` holds running totals since the plugin loaded (see [Training in free play](#training-in-free-play)).

The core treats the plugin as running when `at` is less than 5 s old and `loaded` is not false. On unload the
plugin writes `loaded: false`.

### presets.json

```json
{ "v": 1, "kind": "rlcareercore-presets", "at": 0, "career": "<save id>", "careerName": "...",
  "lang": "de", "active": 0, "presets": [ <preset>, ... ] }
```

A preset has the core's shape:

```json
{ "name": "...", "items": { "<slot key>": { "id": 0, "paint": 0 } },
  "orange": { "<slot key>": { "id": 0, "paint": 0 } } | null,
  "colors": { "blue": "#rrggbb", "orange": "#rrggbb", "accent": "#rrggbb" } }
```

- Slot keys: `body decal wheels boost antenna topper finish accent engine trail goal anthem`.
- `orange` lists only the slots that differ from blue. `id: 0` there means "your own item".
- Paint ids are the game's (1 Crimson … 18 Platinum).

### Commands (core → plugin)

`{ "v": 1, "kind": "rlcareercore-command", "at": 0, "cmd": "<name>", ... }`. Any command may also carry
`"lang": "de"|"en"`.

| cmd | fields | does |
|---|---|---|
| `hello` | – | writes `status.json` at once |
| `dump` | – | writes `items.json` (only if the products changed) |
| `preview` | `preset`, `team` (`blue`/`orange`) | shows the preset on your car (freeplay only, `rlcc_live` on); the newest wins |
| `stop` | `reason` | ends the live look; your own item mod values come back |
| `match-look` | `code` (an item mod code, `""` for none) | the preset of the coming career match. BakkesMod's item mod (the base game's locker) puts decal, wheels and paints on, but no longer the car's body; the plugin writes the same code into the player's lists in the offline match, body included. Sent once for every game of a series; ignored when it was sent more than 10 minutes ago. A look that comes while a match is still open is also for the match after it, through the menu or straight on; it ends with the match it was worn to the end in, or 5 minutes after it came when no match follows |
| `free-look` | `code` (an item mod code, `""` for the own car) | the active preset for free play: every player object of every free play wears it until another code comes. `status.json` says which one the plugin has (`look`) and whether it is on the car now (`lookOn`); the core sends it whenever `look` is not the active preset. A `preview` goes on top of it |
| `edit` | `career`, `careerName`, `active`, `index` (-1 new, -2 active), `team`, `presets`, optional `preset` | opens the editor; refused online (event `refused`) |
| `close` | – | closes the editor without saving |
| `presets` | – | reads `presets.json` again |
| `thumbs` | – | looks again for pictures that were missing |
| `game-thumbs` | `want: [{ id, pkg }, ...]` | item pictures the core cannot read from Rocket League's files (packages only the game opens): the game's own loader reads them, the pixels come back from the graphics card (`src/pictures_game.cpp`). Main menu and freeplay only |
| `showroom` | `on` | showroom on / off (freeplay) |
| `forfeit-profile` | `match`, `teams: { blue, orange }` (each null or `{ names, tolerance, perGoal, timeWeight, seed }`), optional `you: { names }` (the user may give up), optional `lang` | who may give up in the coming offline match; `teams: {}` clears it (see [Bots give up](#bots-give-up)) |
| `match-binds` | `mode` (`hub`, `own`, `off`), `keys: { tacticUp, tacticDown, kickoffLeft, kickoffRight }` (BakkesMod key names, `""` none) | what happens to the hub plugin's match keys; kept in `binds.json` (see [Keys in career matches](#keys-in-career-matches)) |
| `hold-kickoff` | `match`, `on` (required), `release` (`"focus+input"`), `timeout` (seconds, 5..3600, default 300), optional `lang` | `on: true`: hold the first kickoff of the next offline match; `on: false` clears it (see [Hold the first kickoff](#hold-the-first-kickoff)) |
| `board` | `design` (`pro`, `minimal`, `cyber`; `off` or anything else: none), `match`, `blue` / `orange` (`name`, `tag`, `color`, `color2` as `#rrggbb`, `logo`: a file in `data\rlcareercore\board\`), `series` (`game`, `bestOf`, `blue`, `orange`: games won before this one), `event`, `round`, `hubLine` (off only: `false` turns RL Career Hub's own score line off too, until a board command says otherwise) | the scoreboard for the next match (see [The scoreboard](#the-scoreboard)) |
| `match-length` | `seconds` (30 to 299; anything else: the game's own), `match` | the hub's matches under 5 minutes (core plugin `career-settings`): they start as 5-minute matches and the clock is set at the start of each game (`matchlen_game.cpp`); never once a game is under way, in overtime or over. Forgotten after 5 minutes without a match |
| `stream` | `on` (required), `title`, `viewers`, `lines: [{ id, name, text, kind }]` (the last ones, at most 30; `name` `""` for the stream's own lines), `overlay: { position (as for notices; default top-left), x, y (moved from there, percent of the screen, -50..50; default 0), size (small, medium, large), where (all, matches), viewers, title, chat (booleans), lines (2..10), seconds (5..60) }` | the stream overlay (core plugin `creator-hub`): sent every few seconds while the user streams and Rocket League runs, `on: false` once when it ends. Without a `stream` command for 20 s it hides (see [LIVE while streaming](#live-while-streaming)); `status.json` says `stream` |
| `bot-chat` | `name`, `text` (required), `team` (0 blue, 1 orange), `teamOnly`, `at` (ms, when it was said) | one quick chat line of a bot in the game's own chat; written straight into `to-game\` by the Bots plugin's relay, not by the core. Dropped when older than 4 s, outside an offline match, or when no player has that name (said once in the log). `status.json` says `botChat: true` when the plugin takes it (see [Bots in the game's chat](#bots-in-the-games-chat)) |
| `team-names` | `blue`, `orange` (names, at most 32 bytes), `match` | the team names on Rocket League's own scoreboard (Tab): put on both teams of the hub's offline match and put back whenever the game changes them; never online. The core (car-presets `board.js` `teamNames`) sends the two clubs for a club fixture and "Blue" / "Orange" for ranked and showmatches, as Rocket League does. Forgotten 5 minutes after the last offline match (`teamnames_game.cpp`) |
| `board-names` | `list: [{ name, shown }]` (at most 8; `shown` starts with `[` and ends with `name`), `match` | what Rocket League's own scoreboard, medals and podium show for a player: `[1650] [GG] slipz`. Only the drawn name changes, not the player's (results, chat and the name over the car stay). An empty list: the game's own names. The core sends it for every match (car-presets `board.js` `boardNames`, setting "MMR on the Tab scoreboard"). Rank emblems of the game's own do not work offline: it takes `SkillTier` and `SkillMMR` but draws them only in its ranked playlists (`titlefx_game.cpp`) |
| `hub-pictures` | none | loads RL Career Hub's plugin anew, so that it shows the pictures that are on the disk now (it keeps every one it has loaded by the player's name); its settings are kept |
| `training` | `on`, `lang`, `blockMs`, `baseActiveMs`, `baseTouches` (where the current block began in the plugin's totals), `today`, `cap` (the day's XP), `full` | the training line in free play (see [Training in free play](#training-in-free-play)); `on: false` hides it. Sent again by the core every 30 s while the plugin runs |
| `training-toast` | `title`, `line` | "+30 XP" and a line under it, over the training line for 4.5 s |
| `coop` | `action` (`host`, `join`, `start`, `stop`), `match` (a whole number); host: `teamSize` (1–3), `humans`, optional `map`, `tags` (more game tags), `timeout` (s); join: `port` (default 7777); start: `how` (`reset` default, `round`, `countdown`), `seconds` (default 300) | co-op (core plugin `coop`): see [Co-op](#co-op) |
| `notices` | `position`: `top-left`, `top-center`, `top-right`, `middle-left`, `middle-right`, `bottom-left`, `bottom-center`, `bottom-right` (missing or unknown: `top-center`) | where the match notices show, at once (see [Notices in the match](#notices-in-the-match)); `status.json` says it as `notices` |

### Events (plugin → core)

`{ "v": 1, "kind": "rlcareercore-event", "at": 0, "event": "<name>", ... }`

The event's name is the field `event`; read that one. The match events (`forfeit`, `kickoff-released`) carry
the same name as `ev` too, an alias kept for the first spec.

| event | fields | meaning |
|---|---|---|
| `saved` | `career`, `careerName`, `index` (-1: new), `replaces`, `preset` | a preset was saved in the editor. The core puts it into that career; if another career is loaded, it waits for it |
| `closed` | `saved` | the editor was closed |
| `items` | `count`, `hash` | `items.json` was rewritten |
| `thumbs` | `want: ["<package>", ...]` | pictures the editor shows but does not have yet (at most 160, every ~1.2 s) |
| `game-thumbs` | `made: ["<pkg>", ...]`, `none: [...]`, `left`; or `off: true` | pictures written to `thumbs-raw\`, and the ones the game has none for; `off`: this Rocket League gives no way to them |
| `refused` | `cmd`, `why` | a command could not be done (`online`) |
| `forfeit` | `match`, `team` (`blue`/`orange`), `score: [blue, orange]`, `elapsed` (game seconds) | a team gave up and the match has ended with that score. The core's `car-presets` plugin passes it on as `bm:forfeit` on the event bus |
| `stream-score` | `my`, `their` (the user's team first), `ot`, `ended`, `start` (a new match), `guest` (a friend in a co-op match) | the score of the hub's offline match (or of the co-op match joined as a friend) while a stream overlay is on, on every change; never in another online match. Passed on as `bm:stream-score` |
| `coop-result` | `match`, `blue`, `orange`, `overtime`, `players: [{ name, team, bot, score, goals, assists, saves, shots }]` | the co-op match this game hosted has ended. Passed on as `bm:coop-result` |
| `kickoff-released` | `match`, `how` (`input`, `timeout`; `failed` when the game could not be paused), `held` (seconds) | the held first kickoff goes on: its countdown runs. Passed on as `bm:kickoff-released` (`{ match, how }`) |

### Bots give up

The core decides who may give up and sends a `forfeit-profile` before the hub's offline match (the RLBot
exhibition). The plugin acts only in an offline match: never online, never in freeplay or training.

- **When it rolls**: after every goal and every 30 s of game time, for each team with a profile. A team
  `deficit` goals behind gives up with the chance
  `clamp((deficit - tolerance + 1) * perGoal * (1 + timeWeight * played / (played + remaining)), 0, 0.9)`
  (overtime counts as all played, but nobody is behind there). Only when the chance is above 0. The dice are
  fixed by the team's `seed` and the number of the roll (splitmix64), so the same match rolls the same way.
  Every roll is one log line (`forfeit: orange 4:1 (goal, 212 s played, 3 behind): p 0.270, roll #2 0.531 ->
  plays on`).
- **The notice** (see [Notices in the match](#notices-in-the-match)), with the team's colour: one player
  "nory gibt auf" / "nory forfeits"; a team of several votes first, one after the other ("Team Orange:
  Aufgabe 1/2" / "Team Orange: forfeit 1/2" → "2/2"), then "Team Orange gibt auf" / "Team Orange forfeits". A bar shows the 3 s until the end. The plugin opens its
  window for it without the editor; that window takes no mouse and no keys, so the match goes on under it.
- **The end**: 3 s later, as soon as the ball is in play (not during a goal replay or a kickoff countdown),
  the clock is set to 0.1 s and the ball is put on the centre spot a little above the floor. The game counts
  down to 0:00 itself and ends the match the normal way when the ball touches the floor, so the match ends
  with the current score exactly like one whose time ran out (`bMatchEnded`, the match winner,
  `EventMatchEnded`). The hub reads the result as always. Tried again every 2 s, given up after 10 s (log).
  If the team that gave up scores back to a draw first, the forfeit is withdrawn (no overtime caused by us).
  The `forfeit` event goes to the core when the match has ended, with the final score.
- **The user gives up** (only with `you` in the profile): in the game's own pause and only while the user's team
  (blue) is behind, an offer shows (the same spot as the notice): "Viereck (X) oder F halten" / "Hold Square (X) or F". Holding
  `XboxTypeS_X` or `F` for 1.5 s (read from the game's own input, menus included, and `IsKeyPressed`) gives up
  for blue: the same notice ("Du gibst auf" / "You forfeit", a team votes), then the same end once the pause
  is closed (the notice says so meanwhile). The `forfeit` event then has `team: "blue"` and `you: true`.
  With our own pause menu on, the same keys work in it from every row (held 1.2 s), and so does the mouse held on
  "Forfeit"; a key the menu needs itself (A, B, Start, up, down) does not.
- **Cleared**: when the match ends, when it is left, when the plugin unloads, and by a new profile.

### Hold the first kickoff

The core sends `hold-kickoff` (`on: true`) before the hub's offline match, so the match can't run away while you
are still in another window. Only the first kickoff of the next offline match (never online, freeplay or
training; a match already past its first kickoff when the command comes is not it).

- **The hold**: when that match's first kickoff countdown begins (`GameEvent_Soccar_TA.Countdown.BeginState`),
  the game is paused with its own pause (`GameEvent_Soccar_TA.SetPaused`, the private match admin's pause; if
  that does not take within 0.4 s, the admin pause through your player). The world stands still: the countdown,
  the ball and every car, the bots' too. Without a countdown seen (an instant start) it is paused in the first
  2 s of play instead (log: "late").
- **The notice** (see [Notices in the match](#notices-in-the-match)): "Bereit? Drück eine Taste" / "Ready? Press
  any button", with the time until it starts by itself. The window opened for it takes no mouse and no keys.
- **Going on**: when Rocket League is the window in front (for 0.3 s: the click or Alt+Tab that brought it there
  does not count) and a key or controller button goes down, or after `timeout` seconds. Keys and buttons are only
  read, never taken: the keyboard and XInput controllers through Windows, only while Rocket League is in front;
  other controllers through the game's own input (`GameViewportClient_TA.HandleKeyPress`, only looked at). Mouse
  buttons, Alt, the Windows keys, Esc and BakkesMod's menu keys (F2, F6) do not count. The pause is lifted, the
  countdown runs as usual, and `kickoff-released` goes to the core. `rlcc_kickoff_release` in the console lets
  it go by hand.
- **Cleared**: by `on: false`, when the match ends, when it is left, when the plugin unloads. A running hold is
  let go first; the game is never left paused by the plugin (checked after the release, asked once more).

### Notices in the match

The plugin's notices during a match: a team gives up (forfeit), the offer to give up in the pause, and the held
first kickoff. They are drawn with ImGui over the game (`notices_game.cpp`, `notice_ui.h`), one way for all:

- **The look**: plain lines with no box, no background and no border: a small gold caption ("AUFGABE",
  "ANSTOSS", with a dot in the team's colour), the main line in Segoe UI Semibold, a line under it and a thin
  progress bar. The text is drawn twice a pixel apart (a little bolder) with a soft dark outline and a drop
  shadow, so it stays readable on a bright pitch.
- **The size** follows the screen's height (1080p, 1440p and 4K look the same); the fonts are the editor's.
- **The spot**: the core's setting ("Notices in the match", `car-presets`, `noticePosition`) comes as the
  `notices` command, applied at once and sent again when Rocket League restarted. `top-center` (the default)
  is centred, its top at 11.5 % of the screen's height, just under the game's scoreboard and clock. The other
  spots keep 3.5 % of the height from the edges; `bottom-right` sits above the boost meter (30 % of the height
  from the bottom). The lines line up with their side (left, centred, right).
- **Two at once** stack: the second under the first (at the bottom, above it), with a small gap.

### LIVE while streaming

While the user streams on Twitch in the hub's Social Hub (core plugin `creator-hub`), the core sends the
`stream` command every few seconds, but only while Rocket League runs, so nothing piles up in the inbox
(`stream.h`, `stream_game.cpp`):

- **What shows**: a red LIVE badge with a pulsing dot, the viewers ("1'234 Zuschauer"), the stream's title if
  wanted, and the newest chat lines on a faint dark panel. A chatter's name has its own colour, always the same
  for a name; the stream's own lines (follows, subs, raids) are coloured by kind. A line fades out after the
  chosen seconds; at most the chosen number of lines show at once. Emoji are left out by the core (the fonts
  have none).
- **Where and when**: at one of the eight notice spots (default top left), small, medium or large; in the hub's
  offline matches, freeplay and training, or only in matches; a friend in a co-op match (their game calls it online)
  sees their own stream's chat there too. Never in another online match, never in the menu.
- **The score**: in the hub's offline match the plugin sends `stream-score` on every change (the user's team is
  the local car's). The core's chat reacts at once (a goal, a big deficit, a comeback, overtime, the end) and
  does not go through that game again when the result comes in.
- **Off**: `on: false` when the stream ends; without a command for 20 s (the hub was closed) it hides by itself.

### Bots in the game's chat

The Bots plugin (`core/plugins/bot-tuning`) runs a relay in front of every bot that picks its quick chat lines.
With its setting "Where the chat shows" on "In Rocket League's chat" (the default), the relay writes each line as
a `bot-chat` command straight into `to-game\` (`relay/ingame.py`; many a second would be too much for the core
in between), but only while `status.json` is fresh and says `botChat: true`. Without the plugin, the line goes
to RLBot as before, which draws it as its own text at the top left.

The plugin (`botchat_game.cpp`) finds the bot's PRI by its name (as RLBot named it; the same name in other case
next; the same team where given) and calls the game's own `ChatMessage_TA` on the local player's controller
with that PRI as the sender: the line shows in the game's chat feed like a real player's message, as quick chats
do. Team-mates' calls ("I got it!", "Defending...", "Centering!") go on the team channel (`[TEAM]`); praise
("Nice shot!", "What a save!") and opponents' lines on the match channel. The channel values come from the game's
own `EChatChannel` enum. Only in an offline match, never online. Where the chat feed sits is the game's own.

The player's own Quick Chat (`quick_chat.h`, `quick_chat.inl`: 1-4 or the D-pad) needs the `quick` part of a ranked
match's `game-menu` command: `token` (32 hex digits, one per match or series), `slots` (16 phrase ids), `teams` (four
groups, true: team only) and `file` (false: what is said is not written to the match's file; co-op). The settings go
when their match is left. Settings that arrive while the last match is still up stay for the next one. In co-op the
host gets them (its match is an offline one here) and the friends get the host's lines through `ChatMessage_TA`.

## Co-op

A friend plays in the user's ranked match (core plugin `coop`; the pure part is `coop.h`, the game side
`coop_game.cpp`). The hub's own tunnel carries the game between the two PCs; the plugin only drives the game:

- **Host** (`coop` `host`): once the game is in the menu or free play, it runs
  `open Stadium_P?Playtest?game=TAGame.GameInfo_Soccar_TA?GameTags=PlayerCount<2×teamSize>?NumPublicConnections=…?Lan?Listen`
  (no `BotsNone`: that tag makes bots stand still). When the new server is there, the game's own bots are switched off
  (`bFillWithAI`, again on every tick) and the humans are kept together on blue (`ServerChangeTeam`). The bots come
  from RLBot (`ContinueAndSpawn`). `start` gives everyone a fresh kickoff at 0:0 with the full clock
  (`SetScoreAndTime`; `round`: scores reset, clock set, `StartNewRound`; `countdown`: only the countdown). At the
  match end the `coop-result` event goes to the core, with every player's numbers since the start.
- **Friend** (`coop` `join`): once in the menu or free play, `start 127.0.0.1:<port>/?Lan` (the tunnel's local port);
  tried up to four times, 45 s each.
- **status.json** says `coop: { role (host, join), match, phase, why, since, me (this game's player name) }`, the host
  also `humans`, `bots`, `blue`, `orange`, `seconds`, `overtime`, `names` (the humans). Phases: host `wait`,
  `opening`, `listening`, `playing`, `ended`; friend `wait`, `joining`, `joined`, `left`; both `failed` with a `why`.
- Every step is one line in BakkesMod's console (`coop: …`).

## Training in free play

The core's plugin **Training** turns free play into training: every 5 minutes of real play with the ball give a
little XP (`core/plugins/training`). The plugin only counts and shows; the core decides (`training_game.cpp`):

- **Counted** (every 0.2 s, only in free play, with a car, the editor and the showroom closed): the time the user
  really plays (the car faster than 500 uu/s, or a touch of the ball in the last 4 s) and the user's touches of
  the ball (`TAGame.Car_TA.OnHitBall` of the local car, two reports within 60 ms are one). Both are running totals
  since the plugin loaded, written to `status.json` as `freeplay`. A smaller total than before means the plugin
  started again; the core starts the block again from there.
- **Shown**: a small line on the left of the screen, drawn on the game's canvas (no window, so nothing takes the
  keyboard or the controller): TRAINING, the block's bar, its time and touches, the day's XP. "+30 XP" for a few
  seconds when a block is done (`training-toast`). Hidden while the editor is open and outside free play.
- Never online, never in a match. A hub drill runs in free play too: the core does not count it (it knows when
  a drill runs) and hides the line.

## The scoreboard

The core sends `board` before each of the hub's matches (`core/plugins/car-presets/board.js`, setting
"Scoreboard in the match", `scoreboard`): one of three designs, *Esports Pro*, *Minimal Broadcast* and *Cyber
Tournament* (`board.h`, `board.cpp`, drawn in `board_game.cpp`), with the teams' names, colours and logos from
the career, the series and the competition. "Automatic" is decided in the core (Majors and Worlds: Pro, opens and
cups: Cyber, the rest: Minimal); "Game default" sends `off` with `hubLine: false`: no board, and RL Career Hub's own
score line (`rlcareer_scorebug`) off too, so only Rocket League's scorebug is left. "RL Career's score line" sends
`off` with `hubLine: true` and leaves the hub's line on.

- **Rocket League's own scorebug cannot be hidden** from a plugin: it is the game's Flash HUD, and the SDK has no
  call for it. The board is drawn over it with ImGui (which draws above the game's HUD): its middle (scores and
  clock) is opaque and at least as wide and high as the game's own at 100 % HUD scale
  (`board::kNativeW` / `kNativeH`, shares of the screen height). A HUD scaled above 100 % can show at the edges.
- **Live**: score, clock (`+m:ss` in overtime) and the game's team names and colours come from the server every
  200 ms (`boardTick`). The hub's names, colours and logos win; without them (ranked, Kick Off) the game's.
- **The hub's score line stays off** while the board shows, also when another plugin turns `rlcareer_scorebug` on again
  (RL Career+'s does when its own HUD goes off or it is unloaded). The core switches RL Career+'s own HUD off in its
  `cp_broadcast\meta.json` before each board (`bm.js` `quietCareerPlus`).
- **When**: only in the offline match the profile was sent for, from its start until the match ends (the
  podium shows no board), never online, in freeplay or training. A profile no match came for goes after 20
  minutes; leaving the match drops it after 8 s. Our window is opened for it like for the notices (no input taken).
- **Logos**: the core copies the team's PNG/JPEG from the game's logo folder to `data\rlcareercore\board\` once;
  without one the board shows the team's tag in a badge of its colours.
- **Fonts**: Segoe UI Black Italic (names in Pro and Cyber), Segoe UI Black (scores, clock) and Bahnschrift (the
  small lines, Minimal's names), copied from Windows like the editor's.
- The notices at the top centre move under the board.

Not ours (only read): the bots' quick chat ("Hab ihn!", "Nice shot!") is RLBot's MatchComm `display`, shown in
the game's own quick chat feed at the top left; the hub's own plugin (`rlcareermode.dll`) draws its own texts
(its team talk, toasts). Neither follows this setting.

### Keys in career matches

The hub's own BakkesMod plugin (`rlcareermode.dll`, not ours, only read) takes 8 keys for every career match: when
the hub arms it (`rlcareer_arm`, before the match loads) it binds them to its commands, logging "`<key>` now also
shifts the bots up", "… calls the kickoff on the left" and "8 keys carry only the career's buttons this match".
At full time it puts the binds back ("your binds are back on the career's keys (full time)").

| key | the hub's command | what it is |
|---|---|---|
| D-pad up, `One` | `rlcareer_tactic up` | the team's tactic one step more attacking |
| D-pad down, `Two` | `rlcareer_tactic down` | one step more defensive |
| D-pad left, `Three` | `rlcareer_kickoff left` (+ `rlcareer_talk next` / `motivate`) | the first of your two kickoff calls ("3 / D-pad Left" in the hub) |
| D-pad right, `Four` | `rlcareer_kickoff right` (+ `rlcareer_talk motivate` / `next`) | the second one ("4 / D-pad Right") |

So quick chat on the D-pad (and 1–4) is gone for the match. The core's setting (`car-presets`, "Tactic and
kickoff keys in career matches") comes as `match-binds`:

- `hub`: nothing is touched (the default).
- `own`: when the hub has taken its keys, they get back what you had on them, and the keys you chose carry the
  career's commands, copied from what the hub put on its D-pad (so its team talk comes along). Two buttons on one
  key: both.
- `off`: the 8 keys get back what you had on them, nothing else (tactics only in the hub).

How: the 8 keys are read every 200 ms (`getBindStringForKey`). While none carries a career command, what is on
them is yours and remembered (`binds-user.json`, for a plugin loaded during a match). When the hub takes them, the
plan (`binds.cpp`, self-tested) is applied with `setBind` / `removeBind`. If the hub sets its keys again during the
match, ours are put again. After the match (`EventMatchEnded`, leaving the match, or no match within 3 minutes of
the hub taking its keys) and when the plugin unloads, every key we changed gets back what it had, unless it was
bound again meanwhile. `binds-active.json` keeps the record while a match runs; after a crash it is put back 4 s
after the next start. Log lines start with `binds:`.

What was on the keys may not be known: Rocket League was closed in a match before our plugin saw the keys free, and
BakkesMod kept the hub's commands in `binds.cfg`. The hub's commands then go off the D-pad and 1–4, what is beside
them stays (`default_up; rlcareer_tactic up` → `default_up`), and they do not come back after the match.

### The live look and the user's own item mod

The default way (`direct`) does not touch the item mod. The look goes to the player (`PRI_TA`): the product lists
Rocket League builds every car of theirs from (`FullLoadouts`, `ClientLoadouts`, both teams, written in place) and
the attributes of the parts (`ClientLoadoutsOnline`). A paint is the game's own object
(`ProductAttribute_Painted_TA.CreateInstance`), the list around it is built by the game
(`PRI_TA.InitClientLoadoutAttributes`). Then one fresh car comes in the same place (`RespawnInPlace`); it is built the
way every car is and has each part once. The player's own lists are put back the same way.

Never `Car_TA.SetLoadout` on a car that is there: it runs the car's setup again and gives it every component a
second time (measured: six more effect actors a call, twice the force in the air and of the boost, a car that
glows, a game that stutters after a few changes).

The car's two colours are a colour override on its mesh while a look is on: the look's own, or the player's of the
team being edited (freeplay may put the car on the other team, whose swatches cannot show them). BakkesMod paints
every freeplay car grey unless `cl_freeplay_carcolor` is on, the same way; ours is set again when it changes. With
the look gone the car is BakkesMod's and the game's again.

The rest of this section is about `itemmod_respawn` (Rocket League of December 2026 did not take the item mod in our
tests, with or without it).

1. Before the first change, the plugin keeps `cl_itemmod_enabled` and `cl_itemmod_code`, in memory and in
   `restore.json`.
2. It sets its own code and records which code it set.
3. When the look ends (stop, leaving freeplay, editor closed, plugin unloaded), the plugin puts the user's
   values back, but only if the code is still the one it set. If someone else (the hub's Locker) changed
   it meanwhile, it steps aside and restores nothing.
4. After a crash, `restore.json` is applied at the next start under the same condition.
5. Before a career match, the core sends `stop` and waits until `status.live.on` is false.

The item mod code is our own encoder (`src/loadout_code.cpp`): base64 of an LSB-first bit stream, version 4.
The self test pins two codes that another, independent encoder of this format writes the same.
