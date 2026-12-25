# Where Rocket League is started and closed (2026-12-18)

A map for "Rocket League starts with the hub and stays open". It is read from the game's decoded code: G: means
`scratchpad/rlmap` (split copies of the game's main.js and setup modules, one statement per line). Plugin paths are
under `core/plugins/`.

## Starts

| Where | What it does |
|---|---|
| `openGameInMenu` (G:main.js:943-1000) | Kills RLBotServer first (:947). **Epic** (G:game-launch.js:214-247): opens `com.epicgames.launcher://apps/…Sugar?action=launch&silent=true`, reads Epic's command line from Launch.log (`-AUTH_PASSWORD=<exchange code>` …), kills Epic's copy, then spawns `RocketLeague.exe -rlbot RLBot_ControllerURL=127.0.0.1:23233 RLBot_PacketSendRate=240 -nomovie -unattended <Epic args>`: signed in, EAC off. Then starts BakkesMod and waits up to 90 s for RCON. **Steam**: `steam.exe -silent`, then the same exe with `-rlbot …` and `SteamAppId=252950`. |
| Basic bots, RL closed (G:main.js:1584-1605) | `RocketLeague.exe -noeac -EpicPortal` (offline, not signed in). On Steam: `-noeac`. |
| RLBot's own launch | Used when `openGameInMenu` fails (spec `launcher: Epic/Steam`, G:main.js:1752-1756). |

Callers of `openGameInMenu`: `playMatchRlbot` when RL is closed (G:main.js:1771), the drills' `openGame` (:3992),
keep-rl-open's `prepareCareerLaunch` (basic bots, Epic), training (training/main.js:398-404), and co-op `prepare`
(coop/game.js:129-133).

## Closes and restarts

| Where | Why | Today |
|---|---|---|
| `closeGameAfterSeries` (G:main.js:1856-1881) | End of a series | Replaced by keep-rl-open (keep-rl-open/main.js:121-135): RL, RLBot and `rlbotSession` survive |
| `cancelPlay` (G:main.js:1829-1853) | Cancel, `stopUntrackedMatch` | Kills RL |
| Arena posters (G:main.js:1713-1722) | Changed posters | Suppressed by keep-rl-open unless `posterRestart` |
| keep-rl-open team-size change (keep-rl-open/main.js:172-191) | RLBot's Restart keeps the old lobby size | Kills RL and RLBotServer |
| Drill close (G:drills.js:55, :97-104, :277) | End of a drill | keep-rl-open wraps the watcher (keep-rl-open/main.js:398-415), only when it loads before `drills.create` |
| Hub quit (G:main.js:4083-4092) | — | RL and RLBotServer stay running |

## How each match reaches the game

| Match | Path | Needs |
|---|---|---|
| Career, community bots | `playMatch` → `playMatchRlbot` → `start_match.py` (Restart) | RL with `-rlbot`. An open RL is refused unless `rlbotSession` is set or RLBotServer runs (G:main.js:1667-1671) |
| Career, basic bots (3v3) | RCON `rlcareer_set_bots/set_teams/arm/start_match` | Any open RL with BakkesMod and the career plugin |
| Ranked | fixture → `playMatch` → `playMatchRlbot` | Same as career (1v1/2v2 RLBot only) |
| Kick Off | `kickoff-start` → `playMatch` | Same as career |
| Drills | `start_drill.py` | An open RL needs RLBotServer running (training/link.js starts it before the drill); new drill maps need a restart |
| Training plugin | `training_match.py` | An open RL needs RLBot's link; training/link.js starts RLBotServer for it |
| Co-op | `coop_bots.py` (ContinueAndSpawn, NoLaunch) | Plugin alive, plus `openedByUs`, RLBotServer, or `-rlbot` on the command line |

## Window switches

`hubBack` (G:main.js:1338-1345) restores, focuses and briefly puts the hub on top. keep-rl-open brings the hub to the
front after a series (several tries) and the game to the front on `game:match-starting` and for drills (PowerShell
`SetForegroundWindow` plus an Alt press). The curtain is an in-game card the game draws offscreen.

## Risks for "start with the hub, never close"

1. `rlbotSession` resets on every hub start (G:main.js:154). An RL opened before is refused unless RLBotServer is running, and `openGameInMenu` kills RLBotServer, so the pre-start has to leave a listening RLBotServer behind. `start_match.py` reuses a listening one.
2. Epic exchange codes work once: every restart repeats the Epic dance.
3. An RL the user starts by hand has EAC on: BakkesMod stays out. The hub-start check has to tell (setup reads `-noeac`).
4. A team-size change still restarts. A disconnect-then-load route is untested.
5. Steam has no sign-in step. Whether EAC is off on a direct Steam exe start is not verified.
6. New drill maps need a restart.
7. `rlcareermode.dll` (the game's plugin) has no hot swap. Ours does.
8. Nothing relaunches RL between matches after a crash.
9. Tests: every `taskkill /IM RocketLeague.exe` kills all instances. Keep new launch and kill code inert under `node --test`.
