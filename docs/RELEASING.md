# Releasing BoostHub

A release is a ZIP on GitHub that players download, unpack and start with one double-click on `Install.bat`. These are the steps, in
order. Run them on a PC with RL Career Hub installed and **the game closed**.

## 1. Pick the version

Versions are `MAJOR.MINOR.PATCH`, with `-beta.N` for test builds: `0.2.0-beta.1`, `0.2.0-beta.2`, ..., `0.2.0`.
The git tag is the version with a `v`: `v0.2.0-beta.1`.

> **The pre-release trap.** A pre-release is *lower* than its release: `0.1.0-beta.3` is lower than `0.1.0`. The
> built-in plugins say `"core": ">=0.1.0"`, so a core version `0.1.0-beta.N` would **stop every built-in plugin**.
> Betas therefore go to the *next* version (`0.2.0-beta.1`), and `scripts/make-release.js` refuses a version that a
> built-in plugin does not accept. When a release really needs newer core APIs, raise the plugins' `core` ranges
> in the same release.

## 2. Bump it

Set the same version in both files:

- `core/package.json` (the one that counts: the installer, the System page and the plugins' `core` ranges read it)
- `package.json`

Built-in plugins have their own versions in `core/plugins/<id>/plugin.json`; raise those that changed.

## 3. Changelog

In [CHANGELOG.md](../CHANGELOG.md) add a section for the version, below the "In progress" part:

```
## v0.2.0-beta.1 (2026-12-20)

- What players notice, short, in English.
```

Move what is finished out of "In progress". Update [FEATURES.md](../FEATURES.md) when features changed.

## 4. Build the BakkesMod plugin

Only needed when `bakkesmod/src` changed since the last build, but always safe:

```
scripts\build-bakkesmod.cmd
```

It builds `RLCareerCore.dll`, runs its self test and copies it to `core/plugins/car-presets/bakkesmod/`. The DLL
is committed, so players do not need Visual Studio. Needs Visual Studio 2022 (C++) and the BakkesMod SDK
(see [bakkesmod/README.md](../bakkesmod/README.md)).

## 5. Test

```
npm test
```

Then install from the repository (`Install.bat`, not the dev install) and play a short round: start the game with
the shortcut, open the menu with F10 and a controller, load a player and a manager career, simulate a day, play
one match. Look at `Documents\RL Career Core\logs\core.log` for errors.

## 6. Build the ZIP

```
node scripts/make-release.js --dry-run     # list what goes in, check everything, write nothing
node scripts/make-release.js
```

It checks that both versions match, that every built-in plugin accepts the version, that the changelog has it,
that the DLL is there and newer than its sources (`--allow-dirty-dll` lets an older DLL through with a warning) and
that every file the one double-click install needs is there (`INSTALL_NEEDS`; `Install.bat`, `installer\run.cmd`
and `installer\find-hub.ps1` must be ASCII only). Then it writes `dist/RLC-BoostHub-v<version>.zip` (`dist/` is not
committed) and prints its SHA-256. Batch and PowerShell files get Windows line ends (CRLF) in the ZIP.

The ZIP holds one folder with the same layout as the repository, so `Install.bat` works from it unchanged:

```
RLC-BoostHub-v0.2.0-beta.1/
  Install.bat           the one double-click: checks the files are unpacked, then hands over to installer\run.cmd
  installer/            run.cmd (finds the hub with find-hub.ps1, runs install.js with RL Career Hub's own Node),
                        install.js, lib.js (its decisions), messages.js (German and English texts), asar.js, patch.js
  core/                 BoostHub itself, built-in plugins and RLCareerCore.dll included
  LICENSE
  THIRD_PARTY_NOTICES.md
  README.md
  CHANGELOG.md
  FEATURES.md
```

Not in it: tests, scripts, the SDK, the BakkesMod sources, docs, media, Python caches and `test_*.py`, logs.

Next to the ZIP, `dist/update/` holds what installed BoostHubs update themselves from: `boosthub-update.json` (every
file of the release with its SHA-256) and one package per part: `bh-system.pkg` (core without plugins and pictures),
`bh-assets.pkg` (pictures), `bh-installer.pkg` and one `bh-plugin-<id>.pkg` per built-in plugin. The updater
(`core/boot/self-update.js`) downloads only the packages in which a file changed. A release without these files
is invisible to the updater.

Unpack the ZIP somewhere new and run its `Install.bat` once before you publish. What a player should see, without
pressing a key or answering anything:

1. RL Career Hub is found (if it is open: a message, then the install goes on by itself once it is closed),
2. the game is copied and patched, saves taken over, every built-in plugin on (new install only), the BakkesMod
   plugin set up (or a note that BoostHub does it later: Rocket League open, or no BakkesMod),
3. the desktop shortcut **RLC BoostHub**, BoostHub starts, and the window closes after a 15 second countdown.

On an error the window stays open with a message in the Windows language (German or English). Also try once:
double-click `Install.bat` inside the ZIP window without unpacking: it must say "unpack first".

Players who download the ZIP from GitHub may get a Windows warning for `Install.bat` ("Windows protected your PC"
or "Open File – Security Warning"); the README tells them to click *Run anyway* or to *Unblock* the ZIP first. The
installer itself is not affected by the download mark: run.cmd loads find-hub.ps1 as text, so PowerShell's
execution policy does not apply.

## 7. Commit, tag, publish

```
git add -A
git commit -m "BoostHub v0.2.0-beta.1"
git tag v0.2.0-beta.1
git push origin main --tags
```

On GitHub: **Releases → Draft a new release**, choose the tag, title `RLC BoostHub v0.2.0-beta.1`, paste the changelog
section and the SHA-256, attach the ZIP **and every file of `dist/update/`**. Do **not** tick *Set as a pre-release*,
betas included: every release goes out as **Latest**, so the repository page, the README's release badge and
"Download the newest version" show it. (The updater does not look at that flag: a version with "-beta" in it
reaches only installs with "Beta versions too" on, either way.) Publish. With the GitHub CLI:

```
gh release create v0.2.0-beta.2 dist/RLC-BoostHub-v0.2.0-beta.2.zip dist/update/* --latest --title "RLC BoostHub v0.2.0-beta.2 (Beta)" --notes-file notes.md
```

## 8. Afterwards

- Installs with **Automatic updates** on (the default, asked in the setup) find the release at their next
  start, download the changed parts and put them in before Rocket League opens (BoostHub starts once more by itself).
  Installs up to v0.3.0-beta.10 still find it a little after the start and put it in at the following one. Betas reach
  only those with **Beta versions too** on. Others press **Settings → Updates → Check now**.
- Installs older than v0.2.0-beta.2 have no updater: they download the new ZIP and run its `Install.bat` once
  (saves, settings and plugin choices stay).
- A developer install (`--dev`, core linked to the repository) never updates itself: it follows git.
- Answer issues about the release; a fix goes into the next `-beta.N`.

## A release for people with an access code

Some versions go to supporters or testers first. They are normal GitHub releases, but sealed: without a code nobody can open the files, and installs without a code do not even offer them (core/boot/access.js).

1. The codes: `node scripts/access-codes.js` lists them, `new <name> [TAG]` makes one for a person or a group, `off <name>` leaves it out of the next sealed release. They live in `Documents/BoostHub-Codes/codes.json` on the owner's PC, never in the repository.
2. Build with `node scripts/make-release.js --access`. Upload **every file of `dist/access` and nothing else**. The open ZIP lands in `dist/private` and stays there.
3. Mark it as a pre-release, not as "latest": the newest open release stays the one new players download.
4. Do not push the source of a sealed version to the public repository before it is meant for everybody: whoever can read the branch does not need the code.

People need an open version with the code card first (0.3.0-beta.2 or newer): Settings → Updates → "Enter a code". New players install that ZIP and enter the code. When the version is meant for everybody, release it once more the normal way, with the next number.
