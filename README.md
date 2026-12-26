<p align="center">
  <img src="docs/images/banner.jpg" alt="BoostHub for RL Career Hub" width="100%">
</p>

<p align="center">
  <b>More career for <a href="https://github.com/Elekid123/RLCareerHub-releases">RL Career Hub</a>:</b> your career opens inside Rocket League,
  alone or with friends, with ranked, a broadcast scoreboard and a growing set of features that all share one career.
</p>

<p align="center">
  <a href="https://github.com/imikwy/RLC_BoostHub/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/imikwy/RLC_BoostHub?include_prereleases&label=release&color=e5b453"></a>
  <a href="https://github.com/imikwy/RLC_BoostHub/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/imikwy/RLC_BoostHub/total?color=e5b453"></a>
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-1f2229">
  <img alt="Languages" src="https://img.shields.io/badge/UI-English%20%7C%20Deutsch-1f2229">
</p>

<p align="center">
  <a href="https://github.com/imikwy/RLC_BoostHub/releases/latest"><b>⬇ Download the newest version</b></a>
  &nbsp;·&nbsp; <a href="#install">Install</a> &nbsp;·&nbsp; <a href="FEATURES.md">All features</a>
  &nbsp;·&nbsp; <a href="https://discord.gg/sRb9Y9nbd">Discord</a>
  &nbsp;·&nbsp; <a href="https://github.com/imikwy/RLC_BoostHub/issues/new?template=bug_report.yml">Report a bug</a>
</p>

> BoostHub is an unofficial, fan-made add-on for RL Career Hub (by STA & Elekid). It is not affiliated with,
> endorsed or sponsored by Psyonix or Epic Games.

## Install

<p align="center"><img src="docs/images/install.jpg" alt="Install in three steps" width="100%"></p>

You need **[RL Career Hub](https://github.com/Elekid123/RLCareerHub-releases)** installed and started once.
**[BakkesMod](https://bakkesmod.com)** is strongly recommended: BoostHub's menu lives right inside Rocket League and
needs it. Without BakkesMod BoostHub opens in a window of its own, as before.

1. Close RL Career Hub and Rocket League.
2. Download **`RLC-BoostHub-v….zip`** from the [newest release](https://github.com/imikwy/RLC_BoostHub/releases/latest).
   Only the ZIP; the other files there are for the automatic updates.
3. **Unpack** it: right-click the ZIP → *Extract All…*
4. Double-click **`Install.bat`** in the unpacked folder. If Windows says *"Windows protected your PC"*, click
   *More info* → *Run anyway*.
5. Done. It starts **RLC BoostHub** by itself. From now on, start the game with the **RLC BoostHub** shortcut on
   your desktop: with BakkesMod it opens Rocket League and shows up in it. `F10` (or `Start` on a controller) opens the
   settings; Settings → Rocket League & bots → **Menu** goes back to the window.

Your saves come along, and the normal RL Career Hub stays untouched. Installed beta 1? Install the new version over
it the same way. From v0.2.0-beta.2 on, BoostHub updates itself.

<details>
<summary><b>More about the install</b> (what it does, problems, options)</summary>

<br>

The installer finds RL Career Hub by itself (also in other folders and on other drives), waits if RL Career Hub
is still open until you close it, copies the game, takes over your newest saves, turns every built-in plugin on,
sets up the BakkesMod plugin when BakkesMod is installed and Rocket League is closed (otherwise BoostHub does that
by itself later), creates the desktop shortcut **RLC BoostHub** and starts the game. The window closes by itself
after a short countdown; it stays open only when something went wrong, with a message that says what to do.
Messages are in German on a German Windows, in English otherwise. The unpacked download folder is not needed
afterwards.

- **Windows warns about the downloaded file** ("Windows protected your PC" or "Open File – Security Warning"):
  click *More info* → *Run anyway* (or *Run*). To avoid it, right-click the ZIP → *Properties* → tick *Unblock* →
  *OK* before unpacking.
- **Started `Install.bat` inside the ZIP window?** It says so: unpack the ZIP first, then start it from the folder.
- **RL Career Hub in an unusual place** that is not found: `Install.bat --hub "D:\Folder\RL Career Hub"`.
- A hub changed by another mod (e.g. RLC Hub Addon Manager) is fine when that mod kept an untouched backup;
  otherwise the installer asks you to reinstall RL Career Hub.
- No Node.js or anything else is needed: the installer uses the runtime that comes with RL Career Hub.
- Options for `Install.bat`: `--no-start` (do not start the game), `--no-shortcuts`, `--root <folder>`,
  `--import <folder>|none`, `--reimport`, `--dev` (developers: link the core to this repository).

| Folder (in `Documents\RL Career Core`, see below) | What is in it |
| --- | --- |
| `game\` | a copy of RL Career Hub with two added lines that start BoostHub |
| `core\` | BoostHub itself |
| `plugins\` | **your plugins**: one folder per plugin |
| `data\` | saves and settings of this copy (taken over once from your newest saves) |
| `logs\core.log` | what BoostHub did, for bug reports |

The folder keeps its earlier name `RL Career Core`, so existing installs and saves carry on unchanged. When your
Documents folder is in OneDrive, a new install goes to `%LOCALAPPDATA%\RLC BoostHub` instead (next to RL Career
Hub itself), so OneDrive does not upload the game copy and the saves; an install that is there stays where it is.

Things the installer and BoostHub take care of, so a click on the desktop opens BoostHub:
- **"Run as administrator" on RL Career Hub** (its Compatibility tab) made `Install.bat` open the plain game
  instead of installing. `Install.bat` now takes that tick off for your user and says so; when it is set for all
  users, it explains how to untick it.
- **The "RL Career Hub" desktop icon starts BoostHub.** BoostHub's shortcut has its own icon, and the plain game's
  desktop icon starts BoostHub too (BoostHub checks it at every start, as an RL Career Hub update may put it back).
  The plain RL Career Hub stays in the Start menu. To turn this off: Settings → Setup.
- **BoostHub could not start?** You get a message box saying so, with what to do, instead of the plain game as if
  nothing was wrong.
Run `Install.bat` again at any time (or `Repair or update RLC BoostHub.bat` in that folder): it repairs the
install and keeps your saves, settings and plugin choices. When RL Career Hub gets an update, the BoostHub menu
offers to update its copy with one click.

**Updates:** with **Automatic updates** on (you choose in the setup, and any time under Settings → Updates)
BoostHub looks for a new version when it starts, downloads only the parts that changed and puts them in **before
Rocket League opens**. You see how far it is and can start without the update. Saves and settings stay.

</details>

### Uninstall

**Settings → Setup → Uninstall BoostHub**, or double-click **`Uninstall RLC BoostHub.bat`** in the install folder.
It asks first what happens to your BoostHub saves:

1. **Keep a copy:** your careers, settings and own plugins go to `Documents\RLC BoostHub backup <date>`
   (without the game's caches). A new install takes them with `Install.bat --import "<that folder>\data"`.
   If the copy fails (no space), nothing is removed.
2. **Delete everything.**
3. **Cancel:** nothing is touched.

Then a window shows each step. BoostHub closes first; while our BakkesMod plugin is in use, it waits for Rocket
League to close. What goes:

- the install folder (`Documents\RL Career Core` or `%LOCALAPPDATA%\RLC BoostHub`): the game copy, BoostHub,
  plugins, settings, BoostHub saves, logs
- the **RLC BoostHub** shortcut on the desktop; the **RL Career Hub** icon starts the plain game again (if the plain
  game is gone too, that icon goes)
- our BakkesMod plugin: `plugins\RLCareerCore.dll`, the line `plugin load rlcareercore` in `cfg\plugins.cfg` and
  `data\rlcareercore`
- BoostHub's scratch folders in `%TEMP%`

Never touched: RL Career Hub itself and its own saves, Rocket League, BakkesMod, RLBot. A developer install's linked
`core\` and `installer\` are removed as links only; a folder with `.git` is never removed. What the window said is
in `%TEMP%\rlc-boosthub-uninstall.log`.

## Screenshots

<p align="center"><img src="docs/images/ingame-main.jpg" alt="BoostHub's main menu inside Rocket League: the car on its platform in the arena" width="100%"><br>
<sub><b>The menu inside Rocket League.</b> Your car in the arena, your whole career around it. Controller, keyboard or mouse.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/ingame-home.jpg" alt="Career home inside Rocket League"><br><sub><b>Career home.</b> Play, clubhouse, team, garage, competitions, money, socials and stats, one press away.</sub></td>
    <td width="50%"><img src="docs/images/ingame-play.jpg" alt="Play: next match, ranked, training, with friends"><br><sub><b>Play.</b> Your next match, ranked, training or a career with friends.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-clubhouse.jpg" alt="Clubhouse: team training, next match, goal, training camp"><br><sub><b>Clubhouse.</b> Team training, a goal you set together and training camps, alone or with friends in one career.</sub></td>
    <td width="50%"><img src="docs/images/ingame-ranked.jpg" alt="Ranked: 1v1, 2v2 and 3v3 playlists"><br><sub><b>Ranked.</b> 1v1, 2v2 and 3v3 with placements, MMR, rewards and a party queue.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-season.jpg" alt="Season: every event of the year"><br><sub><b>Season.</b> Every event of the year in one list: Opens, Majors, cups, Midweek Series and drafted teams.</sub></td>
    <td width="50%"><img src="docs/images/ingame-garage.jpg" alt="Garage: a decal picked from the list is on the car"><br><sub><b>Garage.</b> Pick a decal and it is on your car at once. Every item has its picture.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-garage-car.jpg" alt="Garage: the parts of a car preset"><br><sub><b>Car presets.</b> Body, decal, wheels, paints and colours. Your preset drives in your career matches.</sub></td>
    <td width="50%"><img src="docs/images/ingame-condition.jpg" alt="Condition: body, head and load"><br><sub><b>Condition.</b> Body, head and load, and what they do to your rating.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-career.jpg" alt="Career: contract, transfer, manager, agent, sponsors"><br><sub><b>Career.</b> Contract, transfers, your manager's trust, your agent and sponsors.</sub></td>
    <td width="50%"><img src="docs/images/ingame-life.jpg" alt="Home: a flat, a house or a villa"><br><sub><b>A life off the pitch.</b> Rent or buy a home, invest your money, treat yourself.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-training.jpg" alt="Training: mechanics, shooting, defense, teamplay"><br><sub><b>Training.</b> Mechanics, shooting, defense and teamplay as drills in Rocket League.</sub></td>
    <td width="50%"><img src="docs/images/ingame-records.jpg" alt="Records: single game, matches, season, career"><br><sub><b>Records.</b> Best games, seasons and careers, with a top 10.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-new-career.jpg" alt="New career: manager, player or Road to Pro"><br><sub><b>Four ways to start.</b> Run a club, play for one, take the Road to Pro from the bottom, or play through the real RLCS from Season 1 in 2016 (RLCS History).</sub></td>
    <td width="50%"><img src="docs/images/ingame-kickoff.jpg" alt="Kick Off: any club against any other"><br><sub><b>Kick Off.</b> Any club against any other, in 1v1, 2v2 or 3v3.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/ingame-settings.jpg" alt="Settings with sections and search"><br><sub><b>Settings.</b> One page for everything, with search.</sub></td>
    <td width="50%"><img src="docs/images/scoreboard.jpg" alt="The three scoreboard designs"><br><sub><b>Scoreboard.</b> Esports Pro, Minimal Broadcast or Cyber Tournament on top of the match.</sub></td>
  </tr>
</table>

<sub>Taken inside Rocket League, from a real career. Clubs, logos and the career pictures come from RL Career Hub and its
world data. Without BakkesMod BoostHub opens in a window of its own, in dark graphite and gold.</sub>

## What it adds

Every feature is a plugin you can turn on and off on its own, and all of them read and write **one career**:
what one system changes, the others see. The full list is in [FEATURES.md](FEATURES.md).

<table>
  <tr>
    <td width="33%"><img src="docs/images/add-together.jpg" alt="A career with friends"><br><b>Play it together</b><br><sub>One career for you and your friends, ranked with a friend and the Road to Pro for two.</sub></td>
    <td width="33%"><img src="docs/images/add-ranked.jpg" alt="Ranked leaderboard"><br><b>Ranked</b><br><sub>1v1, 2v2, 3v3 in Rocket League against bots, with MMR, ranks and a living ladder.</sub></td>
    <td width="33%"><img src="docs/images/add-life.jpg" alt="Player life"><br><b>Player life</b><br><sub>Body, mind and load, money, a home, burnout and recovery.</sub></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/images/add-social.jpg" alt="Y social feed"><br><b>The scene talks back</b><br><sub>The Y feed reacts to your results, transfers and rivalries.</sub></td>
    <td width="33%"><img src="docs/images/add-glory.jpg" alt="Awards and titles"><br><b>Win it all</b><br><sub>Awards, titles, records, rivals, tournaments and the Esports World Cup.</sub></td>
    <td width="33%"><img src="docs/images/add-world.jpg" alt="World packs"><br><b>Every team, every region</b><br><sub>World packs with real orgs and players from community data.</sub></td>
  </tr>
</table>

- **A menu inside Rocket League** (needs BakkesMod), with mouse, keyboard and full controller support. The hub's own
  window in dark graphite and gold stays a choice in the settings.
- **In the match**: a broadcast scoreboard, steadier bots, car presets and a garage that works like Rocket League's.
- **Career settings** at any time: difficulty, series length, bot system and match length (1 to 20 minutes).
- **Career depth**: records and history, awards, titles, rivals, tournaments, staff, youth academy, club business.
- **Your own plugins and language packs** on the same API the built-in ones use.

The normal game stays untouched: BoostHub runs on its own copy of RL Career Hub.

## Install a plugin

Put the plugin's folder into `Documents\RL Career Core\plugins` and restart the game.
Turn plugins on and off on the **Plugins** page of the BoostHub menu.

## Community packs

World packs bring real orgs, players, logos and photos into a new career. They are plain JSON files plus
pictures, so anyone can make one: format, categories, ratings and where packs go are described in
[core/plugins/world-plus/README.md](core/plugins/world-plus/README.md).

Want your pack shipped with BoostHub? Open a
[pack submission](https://github.com/imikwy/RLC_BoostHub/issues/new?template=pack_submission.yml).
Every picture needs a free licence (CC0, CC-BY, CC-BY-SA, public domain) with author and source.

## Bugs and ideas

Come to [our Discord](https://discord.gg/sRb9Y9nbd): new versions, announcements, bug reports and ideas are all there,
and others see what is known already. Please no private messages, they get lost.

Or use [GitHub Issues](https://github.com/imikwy/RLC_BoostHub/issues):
[report a bug](https://github.com/imikwy/RLC_BoostHub/issues/new?template=bug_report.yml) (attach
`Documents\RL Career Core\logs\core.log`) or
[suggest a feature](https://github.com/imikwy/RLC_BoostHub/issues/new?template=feature_request.yml).
English or German, both are fine.

## Build a plugin

Add your own sections, tabs, home cards and game logic with the **[plugin SDK](sdk/README.md)**: docs, typings,
templates and test helpers. `node scripts/new-plugin.js my-plugin --template section` makes a working plugin to
start from; `node scripts/check-plugin.js my-plugin` checks it before you share it. Plugins you build are yours.
How BoostHub works inside: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md).

## Develop

```
npm test                 # unit tests (Node 20+)
npm run install:dev      # install with core\ linked to this repository
```

In dev mode, changes to `core\` apply after a game restart, without installing again.

## Credits

- **RL Career Hub** by **STA & Elekid**: the game BoostHub builds on. BoostHub ships none of its code; the
  installer copies your own installed game.
- Many feature ideas come from the community's add-ons and suggestions; they are built new here. The full list of
  thanks is at the end of [FEATURES.md](FEATURES.md).
- World pack data from Liquipedia is CC-BY-SA 3.0 and credited in each pack.

## Licence

BoostHub is **source-available**, not open source: [BoostHub License](LICENSE). You may use it, read the code,
report bugs, send pull requests, and build and share your own plugins. You may not redistribute BoostHub, publish
changed versions, present it as your own or copy its code into other projects without written permission.
The plugin SDK in [`sdk/`](sdk) is MIT. Third-party parts: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Disclaimer

BoostHub is an unofficial fan project. It is not affiliated with, endorsed, sponsored or approved by Psyonix,
Epic Games or the makers of RL Career Hub. Rocket League is a trademark of Psyonix LLC; all other names and
trademarks belong to their owners. Use at your own risk; back up your saves.
