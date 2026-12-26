# BoostHub: Changelog

All changes to BoostHub. At the top is the work currently in progress and what's planned, below that the versions.
The full feature overview is in [FEATURES.md](FEATURES.md).

---

## 🛠️ In Progress

Currently being built as built-in plugins. Each one can be switched off on its own in the settings.

**Profiles that tell a career** (mafe, issue 69) *(released in v0.3.0-beta.26; tests pass; four seasons played with the game's own engine, one of RLCS History; seen in the hub's window and inside Rocket League, there with the controller's buttons too; a career together tried with two hubs on one PC)*
- **Players: season by season** with the club, the overall as the season began, games, goals, assists, saves and MVPs. Below it every move with its day and transfer fee, and the titles and places won with the club they had on that day.
- **Clubs: titles and places** at Worlds, Majors, the LCQ and the cups, the world rank and points of every season, and who came and went for how much.
- **All of it from the start of your career,** nothing from the real world. In a career that is running already, overall and fees begin with the update; clubs, numbers and titles of earlier seasons are there. What you have not scouted stays a "?". Friends in a career together see the same, also when they come in later.
- **Where:** in every player's and club's profile, and in the menu inside Rocket League also as "History" in the squad, the transfers, the world stats and your own stats (new plugin profiles 0.1.0, ingame 0.2.7).

**Fix: Rocket League freezes as a scheduled match starts** (spookems, issue 78) *(released in v0.3.0-beta.26; tests pass; the freeze came in Rocket League with v0.3.0-beta.25 at the first picture, with the fix 150 pictures and the scheduled match went through; not confirmed by the tester)*
- **Your profile picture no longer stops the game.** As a match started, the plugin loaded the picture while it held the lock the drawing waits for, and the loading waited for the drawing: both for good, picture and sound stood still. It is loaded without the lock now, and let go without it when the plugin is unloaded.
- **A freeze says where it is.** When Rocket League stands still for more than 12 seconds, the plugin writes down which part of ours was running (data\rlcareercore\freeze.txt) and where every thread stands (freeze.dmp). The first of them goes into BoostHub's log by itself.
- **No new car while a match starts.** When the car in the menu showed a preset, the start of a match put your own car back and the preset on again right after it. A preview that ends now gives one fresh car at most, and none while a match starts. (Not the cause: with the preset in free play switched off it froze as well.)
- **The log says what a match waits for.** When it has not loaded after 30 and 60 seconds, the log names the bots that are missing, or that Rocket League does not answer (car-presets 0.4.42, keep-rl-open 0.5.6).

**Fix: the search in the settings stayed when you changed the tab** *(released in v0.3.0-beta.26; tests pass; seen in Rocket League)*
- In the menu inside Rocket League, another tab of the settings starts with an empty search and shows its own settings. Until now the text stayed, and every tab showed the same results.

**Move the stream chat in Rocket League** *(released in v0.3.0-beta.26; tests pass; seen in Rocket League, moved to the bottom left in a match; not dragged with the mouse there)*
- **Its place is on your stream's page now,** in the hub's window and in the menu inside Rocket League: drag the chat on a small screen with the mouse, or pick one of eight positions. Until now that was only a setting called "Where", three levels deep.
- **Free placement:** from its position it moves left, right, up and down in steps of one percent, also with a controller. It never leaves the screen.
- In the settings it is called "Position of the stream chat" and is found by searching for "chat". A change shows at once, not after up to three seconds (creator-hub 0.7.4, ingame 0.2.7, new BakkesMod plugin).

**Fix: no way out of a chat with the mouse** *(released in v0.3.0-beta.26; tests pass; tried in the browser preview, and the button in Rocket League)*
- **A Back button at the top of the panel** (Friends, Chats, News). In a conversation it leads to the list, in the list it says "Close". Until now only Esc or B / ○ led out, and after closing the panel the same chat was there again.
- **Clicking the tab you are on** leads from a conversation back to its list too.
- **A chat opened from somewhere else shows that chat.** While a chat with your staff was open, it stayed in front of every other one.
- A staff member's chat is read again when you open it: "again in 1 day" no longer stays there after that day (social 0.1.9).

**Fix: your preset was gone as soon as you left the garage** (Sai6ix and others) *(released in v0.3.0-beta.25; tests pass; seen in Rocket League with a test hub: a new preset in free play and in a drill, a pro's look in a bot match; not confirmed by the testers)*
- **The preset you build is the one you drive.** A new or changed preset stayed in the garage until you pressed "Activate": it was on the car while you built it, and outside the old one, mostly your own car, came back. A new one, a copy, one from a code and every one whose parts or colours you change is active at once now, in the hub's window and in the menu inside Rocket League. Only looking at one changes nothing.
- **Free play:** your active preset is on the car in every arena and however you got there. Until now it was only there while the garage or its menu showed it. New switch under Settings → Car presets, on by default.
- **Drills and Heatseeker** start in their own way and never got the preset. They do now (car-presets 0.4.41, ingame 0.2.6, training 0.2.8).

**Fix: quick chat changed the tactic, and the pause closed by itself** (poggerinho) *(released in v0.3.0-beta.25; both causes found in the code and matched with poggerinho's video; tests pass; tried in Rocket League, all of it works; not confirmed by poggerinho)*
- **1–4 are quick chat only again** when you put tactics and kickoff calls on your own keys. If Rocket League was once closed in the middle of a match, RL Career Hub's commands stayed on 1–4 for good, and every quick chat also changed the tactic or the kickoff. They are taken off now, and stay off after the match.
- **The pause stays open with a keyboard.** The Escape that opened it also counted as "Resume" at once, so it closed after less than a second.
- **Forfeit works with your own key in our pause menu:** hold F (or the key you chose in the settings) while you are behind. Holding the mouse on "Forfeit" works too, and the menu names the keys (car-presets 0.4.41).

**Fix: a career stuck on one day, "This day could not be worked out"** (Kill-You, issue 70) *(released in v0.3.0-beta.24; cause reproduced with the game's own engine, same error in the same place; saves made stuck that way go on with the fix; not confirmed by Kill-You; not seen in the hub)*
- **Road to Pro: who signed with a club stayed entered in cups as a free agent.** That team is gone after the signing, and on the day of its match nobody was there to score. The day broke off, again and again. Another club takes the place in the cup now (road-to-pro 2.1.6, tournaments 0.4.4).
- **A team without players never stops the calendar any more:** the other team wins without a game. Careers that are already stuck go on with the next press.

**When BoostHub closes by itself, the log says so** (mafe, issue 71) *(released in v0.3.0-beta.24; tests pass; tried in a separate hub with a window that was crashed on purpose; the cause of mafe's crash is not known yet)*
- If the window goes empty because Windows or the graphics card ended it, the reason is in `logs\core.log`, and the window loads itself again. The career stays open.
- If the whole app disappeared, the next start notes it in the log.

**Fix: a face stayed in ranked, a profile picture in your club's matches** *(released in v0.3.0-beta.23; found and seen fixed in Rocket League, over three ranked matches in a row; tests pass)*
- **The first picture of a player stayed until Rocket League was closed.** RL Career Hub's plugin keeps every picture it has loaded. Whoever you met in ranked first kept the profile picture in your club's matches, and the other way round.
- **Now it loads its pictures anew** before a match in which somebody needs another one, and only then. Its settings stay as you have them. That takes about two seconds of the loading.
- **The title on the new banners can be read:** a red one had a red glow (ranked 0.5.37, car-presets 0.4.39).
- Good to know: the banner shows in the goal replay. With Rocket League's own "skip goal replays" on, there is none.

**60 legendary teams in every new career** (put together by M8 Poulet) *(released in v0.3.0-beta.23; tests pass; checked with the game's own data for 2026 and 2027; not yet seen in the hub)*
- **FlipSid3 Tactics, iBUYPOWER, Gale Force, Mock-It, Cloud9, Team Liquid and 54 more** play in their regions with their old players, colours and coaches, for everybody, in new careers (world-plus 0.6.3). Careers already running stay as they are.
- **Nobody is taken away from a club of today.** A legend who plays elsewhere now stays there, and a free player takes the place. Teams that still play, such as Dignitas, keep today's roster.
- The teams wear a crest drawn in their colours. A region has room for up to 128 clubs now (it was 96), because Europe has over 100.

**BoostHub in French** (M8 Poulet) *(released in v0.3.0-beta.23; tests pass; about 40 pages seen in a separate hub with a career in French; not read by a native speaker; not seen in the menu inside Rocket League)*
- **BoostHub's menus, settings, messages, mails and news are in French,** more than 11,000 texts. RL Career Hub has French itself, so until now its pages were French and BoostHub's stayed English in between.
- Pick "Français" in the game's settings under Language. The words follow the game's own French (new plugin lang-fr 0.1.0).
- **Still English:** the posts on Y, the messages in Road to Pro's Discord and what BoostHub's plugin writes over a running match, as in every language but German.
- **For every language:** the texts of a new career and the training center now ask the language packs too (about 260 more texts, translated to French; Polish, Portuguese and Russian still show them in English), and dates in the header and in Road to Pro follow the language (career-setup 0.1.3, career-ui 0.1.24, road-to-pro 2.1.5).

**Fix: club mates who were not in the match wrote in the chat of a ranked 3v3** (Sai6ix) *(released in v0.3.0-beta.23; the cause reproduced in a test with a stand-in for an old RL Career Hub, and checked against the real 0.2.0-beta.38; not confirmed by Sai6ix; not seen in Rocket League)*
- **An RL Career Hub older than 0.2.0-beta.38 put your club's team on the pitch,** not the players the queue had found. The scoreboard showed the right names, but the bots were your club mates, so their quick chat came under those names.
- **The players the queue found play now,** in every version of RL Career Hub, also in 6Mans, Road to Pro cups and showmatches (ranked 0.5.37). 1v1 and 2v2 still need 0.2.0-beta.38.

**RLCS History: the off-season can turn out differently** (PaLeRider) *(released in v0.3.0-beta.23; tests pass; careers of up to 16 seasons simulated with the game's engine; the draft seen in the hub; not yet played in Rocket League)*
- **New choice "Rosters" when you start:** as it was (as before), free, or a fantasy draft.
- **Free:** everybody begins where he was. After that players stay, leave and sign between seasons, so a Turbopolsa can end up next to SquishyMuffinz. Everybody is still as strong each season as he really was, and starts and stops when he really did.
- **Fantasy draft:** before the first season the clubs pick their players anew, in three rounds there and back. You pick yours. Free after that.
- A mail says who went where after every off-season.

**Kick Off with clubs of any season** (PaLeRider) *(released in v0.3.0-beta.23; tests pass; seen in the hub and in the menu for Rocket League; a match only set up with the game's engine, not yet played)*
- **Each side has its own season:** FlipSid3 Tactics of Season 1 against Cloud9 of Season 6, or today's clubs against any of them. In the hub's window and in the menu inside Rocket League.
- A player who meets himself gets the season behind his name: "GarrettG (S5)" against "GarrettG (S8)".
- The cars are those of the time, as in RLCS History.

**Your own club logos in RLCS History** (PaLeRider) *(released in v0.3.0-beta.23; tests pass; seen in the hub)*
- **Settings → RLCS History → Your own club logos** opens a folder. Put PNG or JPEG files named after the club into it, or into a season's folder for that season only. "Club names.txt" in the folder lists every name.
- They show in RLCS History and for past seasons in Kick Off. BoostHub still comes with no logos of its own; the folder can be shared.

**Fixes in RLCS History** (PaLeRider) *(released in v0.3.0-beta.23; tests pass; checked in simulated careers of ten seasons)*
- **NRG and Cloud9 were stuck in the open qualifiers.** Clubs with only a few series on record looked nearly as strong as league clubs, so big names went out of a field of 64 too often, and then missed the next season too. Also, the third seed of the Season 4 play-in always landed in the Rival Series.
- **Open qualifiers no longer count for stats and records.** Only your own qualifier matches were played out, so your club's players topped every list. The Grid is left out for the same reason. In careers you already play, the numbers players have stay; single-game records from qualifiers go.
- **Events have their real names:** RLCS, RLRS, Promotion, The Grid, Qualifier and Regional instead of "LCQ" and "Open".
- **Flags for about 600 players** who only had a code as their country.

**Fix: your MMR, clan tag and name flickered on the scoreboard** (Super Shad) *(released in v0.3.0-beta.22; measured and seen in Rocket League in a bot match; tests pass)*
- **RL Career Hub's plugin writes your own row anew twice a second.** Ours put the MMR back a picture later, so it was gone for a moment each time, only in your row. Now it is put right in the same picture ([#61](https://github.com/imikwy/RLC_BoostHub/issues/61)).
- **Your own MMR shows with a clan tag too.** With "Show clan tags in the SCORED! banner" off, the default, it was missing.

**Profile pictures and banners in ranked** (Riesxz) *(released in v0.3.0-beta.22; tests pass; seen in Rocket League after the release: the pictures on the scoreboard, the banner in the goal replay)*
- **Everybody in a ranked match has a profile picture of their own** on Rocket League's scoreboard instead of their face, one of BoostHub's 240 ([#57](https://github.com/imikwy/RLC_BoostHub/issues/57)).
- **And a player banner of their own** behind the name when they score, drawn for BoostHub in eight styles; some keep the standard one, as online. A player looks the same in every match.
- **In your club's matches the faces stay.** A picture you chose for a player yourself stays too. Setting: Ranked → "Profile pictures and banners" (ranked 0.5.36). Matches with friends keep the faces for now.

**The way to our Discord** *(released in v0.3.0-beta.22; tests pass; seen in a separate hub, in the menu for Rocket League and in the hub's window)*
- **A Discord card in the main menu,** top right: new versions, announcements and bug reports are on our server. One press opens the invite in your browser. With a controller or the keyboard, right leads to it and left back to the list.
- The hub's own window has a button for it under the main menu's cards. While a career is open, the game menu (inside Rocket League) and the menu behind your picture (in the window) have "Our Discord".
- The button asks the repository for today's invite, so a new link reaches everybody without an update.
- Codes for special titles are to come there later; they cannot be redeemed yet.
- When a day cannot be worked out, the message now asks for the log on Discord.
- **Fix: the main menu inside Rocket League kept the old language** after you changed it, until you left the screen.
- The game menu's rows are a little lower when all twelve are there, so that "Quit game" stays on the screen.

**Fix: a new career that never asks for the mode** (ale) *(released in v0.3.0-beta.22; tests pass; seen in a separate hub)*
- **"New career" out of a running career asks for the mode too** (Saves → New career). It went straight to the clubs, in every version of RL Career Hub; from the main menu the mode was always asked.
- **An old RL Career Hub says why.** Versions before 0.2.0-beta.34 only know the manager career. BoostHub now says so right there, with a button to the newest version (career-setup 0.1.2).
- The notice at the start about an old RL Career Hub stays for ten minutes, or until you close it.

**Fix: a dark layer over the World Cup, Kick Off and the finances** (Gash) *(released in v0.3.0-beta.21; every page reproduced and fixed in a test hub in French, German and English, the slider with simulated mouse input; not yet on Gash's PC)*
- **The cause: a style of the menu inside Rocket League reached the hub's own window.** Its result screen was called "r", and the game calls away teams and right arrows "r" too. So its dark background lay over whole pages. The menu's styles now stay inside Rocket League, and there they only touch its own result screens (ingame 0.2.5).
- **The finances slider works with the mouse again.** The layer lay over it and took every click; only the arrow keys got through. The wage budget at its right end is back too.
- **World Cup:** every match is one line inside its card again, with the away team on the right and the date unbroken (career-ui 0.1.23).
- **The grey boxes on the right arrows** when you choose a club or region are gone.

**Fix: dates over the names in the season calendar** (Gash) *(released in v0.3.0-beta.21; seen in a test hub in French, wide and small)*
- **The date's column is as wide as the language needs.** "VEN 30 OCT" ran into the event's name. In smaller windows the calendar changes to three columns earlier, so the names have room (tournaments 0.4.3).
- **Scroll bars in our look** in the season calendar, the draft, Road to Pro and the co-op chat, instead of the white ones of Windows (road-to-pro 2.1.4, coop 0.6.2).
- **Smaller things found on the way:** the two letters of a player without a picture sit in the middle again (creator-hub 0.7.3), and in Rocket League on 4:3 screens a long page title no longer runs into the box with your name.

**Fix: "Uninstall RLC BoostHub.bat" cancelled by itself** (Gash) *(released in v0.3.0-beta.21; seen in real console windows with test installs: keep a copy, delete everything, cancel, a wrong key)*
- **The question about your saves was answered with "cancel" before you could press a key,** on every PC: the program that asked cannot read the keyboard in a console window. Now the window itself takes the key: press 1, 2 or 3, no Enter needed.
- **If no answer comes,** it says so and names the other way: Settings → Setup → "Uninstall BoostHub". That button always worked.

**Fix: Rocket League felt slow when BoostHub had opened it** (ale, Riesxz) *(released in v0.3.0-beta.20; measured and seen in Rocket League through Epic; not tried with Steam)*
- **The cause: Rocket League ran without your account.** It then loads a guest's settings instead of yours: at most 60 frames a second, a field of view of 90, the standard camera, sensitivity and keys. Car, ball and clock are exactly as fast as in normal Rocket League (measured side by side), but it feels much slower, and it stayed so until Rocket League was closed.
- **When Epic does not open the game,** BoostHub now tries once more. Before, the first match started it without an account.
- **With Steam** BoostHub waits until you are signed in to Steam before it opens the game.
- **A Rocket League that is open without your account** is no longer taken over: BoostHub opens it again, signed in, when it starts or before a match, never while you are in one.
- **If it still happens, you see it:** a message, and the Rocket League button in the header turns gold; a click opens the game again, signed in. `core.log` says which settings Rocket League loaded (keep-rl-open 0.5.5).

**Fix: silent bots in every tournament match** (Jalon) *(released in v0.3.0-beta.20; the cause reproduced in a test, the lines seen in Rocket League in a short 3v3 bot match; not yet in a whole career match)*
- **Your team-mates talk in the Opens, Majors, LCQ, Worlds and the EWC again.** Since v0.2.0-beta.74 the bots' quick chat was off in all of them, whatever the setting said. In a club career every tournament is one of these.
- **New switch "Also in RLCS and EWC tournaments"** (Settings → Bots → Quick chat), on by default. The Quick Chat box for your own lines stays out of these matches, as before.
- **The setting says who talks:** your team-mates. Opponents only with "Opponents too", so in 1v1 nobody does without it (bots 0.5.4).

**Fix: a friend is "online right now", but going into their career gets no answer** (AlexTweakZz) *(released in v0.3.0-beta.20; both causes reproduced in tests; which one it was for them is not known; not yet seen between two PCs)*
- **A PC whose clock is more than two minutes off** was shown as online, but nothing it said arrived: the servers between the two PCs drop messages that look old. BoostHub now takes the right time from them and goes by it, whatever the PC's clock says, also when it is set while BoostHub runs (coop 0.6.1).
- **The knock at the friend's career was sent only once.** If that one packet got lost, you waited for nothing. It is said again every four seconds, and also the second way over the servers. The host answers at once, before the career itself is on its way (together 0.1.1).
- **The message no longer blames the version:** "Start BoostHub again on both PCs and try once more". `logs\core.log` now says how far it got.

**Fix: replays of career matches were never saved** (Will) *(released in v0.3.0-beta.19; seen in Rocket League: a whole Kick Off match against a community bot, its replay lay in the folder afterwards; tests pass)*
- **RL Career Hub saves every match it starts as a replay,** in Documents → RL Career Replays, a folder per career. It switches that on with two commands before each match, but its setup never put them on BakkesMod's list of allowed commands, so BakkesMod refused them and no file was written.
- **BoostHub adds the two commands to the list** before a match (setup 0.2.6). Nothing to do for you. Matches with friends use a start of their own and are not saved yet.

**Everybody's MMR on the scoreboard** (Jalon) *(released in v0.3.0-beta.18; the names seen in Rocket League in two bot matches, on the scoreboard, at the end and on the podium; not yet in a whole career match, a 6Mans series or co-op)*
- **The MMR stands left of the name,** then the clan tag, as the BakkesMod plugins for it did online: `[1650] [GG] slipz`. On Rocket League's own scoreboard (Tab), with the medals and on the podium. The names over the cars stay as they are.
- **In ranked, 6Mans and the cups of Road to Pro.** In a club's matches nobody has an MMR, and nothing changes. In placement matches yours is not shown.
- **With friends** everybody sees it: the host's BoostHub sends the numbers along.
- **New setting: "MMR on the Tab scoreboard"** (Settings → Rocket League): the MMR, rank and MMR (`[GC2 1650]`), or off (car-presets 0.4.37).

**Rank X in 6Mans** (Jalon) *(released in v0.3.0-beta.18; tests pass; seen in the hub with a running career: crest, table, a simulated series; not yet played in Rocket League)*
- **A new rank between A and S,** as on RL6Mans: A is 1950 to 2099 MMR, X 2100 to 2249, S from 2250 on. You earn it in Rank A lobbies, and S now in Rank X lobbies. It has a crest, a table and a Y post of its own (road-to-pro 2.1.3).
- **In careers you already play** the players who belong there move to Rank X once. You keep the rank you earned.

**Fix: "No result recorded" after a ranked match you had played to the end** (PaLeRider) *(released in v0.3.0-beta.17; reproduced and fixed in tests; not yet seen in Rocket League)*
- **The next match was taken for one you had left, while it was still loading.** Rocket League stands in the last match's arena when the next one starts, and its loading screen looks like the menu. When loading took more than about 4 to 6 seconds, BoostHub stopped recording. The match went on, but nothing of it counted. Now only a match the game itself reports as running can end that way.
- **A result that is already there counts.** Before BoostHub gives a match up, it looks once more for its result.
- **"Match stuck?"** no longer stops a match that is still loading. After two minutes it does.
- Leaving a match for the menu is noticed as before, within seconds. If you leave before every car is there, it takes about half a minute.

**Training loads in fullscreen too** (PaLeRider) *(released in v0.3.0-beta.17; tests pass; seen in Rocket League: saving and rings, in fullscreen, in a small fullscreen and minimised, from the menu in the game and from the hub's window)*
- **Fix: a drill stayed at "Loading the course and getting your car ready"** and gave up after three minutes with "Training did not finish loading". Windows minimises a Rocket League in fullscreen as soon as the drill's loading screen comes over it, and a drill waits for a game it can see. While a drill runs Rocket League is borderless now, and it goes back to your fullscreen and your resolution after it. It could happen in any Rocket League that was open already, and since beta.14 that is the usual case.
- **A minimised Rocket League comes back by itself** while a drill loads, not only once it is ready.
- Why a drill did not start stands in `core.log` now, the log you send us.

**Bots as strong as they should be on the lower difficulties** (reported by SUiTRiC) *(released in v0.3.0-beta.17; the bot tests pass; measured in 3v3 simulations of the bots, not yet played in Rocket League)*
- **Fix: weak opponents defended almost perfectly, on Beginner too, and team-mates hardly touched the ball.** Around Platinum there was a cliff: a bot just below it was far too weak, one just above it far too strong, and the form of the day decided which one you got. On Beginner an opponent rated 1 landed on the strong side in more than one match in four.
- **Below Platinum** a bot got its rank's reaction time twice: once from its strength, once from "Weaker bots play like people". Now it gets it once.
- **From Platinum up to about Diamond** the bots became too strong when "Steady" took their random mistakes away. They now react later for it, as much as was measured. On Professional this only reaches players rated below about 65, by a few hundredths of a second; everybody else there, and every difficulty above, plays as before.
- In ranked, bots below Platinum are stronger than before and those just above a little weaker.

**Everybody's title on the scoreboard** (Super Shad) *(released in v0.3.0-beta.17; seen in Rocket League in bot matches with the reset set off by hand, a drafted match only with the game's engine; not yet in a whole career match)*
- **Fix: only your own title showed on Rocket League's scoreboard,** though a goal's replay had the others' too. Rocket League puts its own titles back when the scoreboard opens. Yours came back at once, a bot's only after up to three seconds, when the scoreboard was closed again. Now all of them are there from the first moment.
- **Fix: players without a title in drafted and small matches** (Mixed Duos, the Captains Draft, ranked, cups, showmatches). BoostHub took the titles of the two clubs' squads, but there a club only lends its name to players of other clubs. It goes by who is on the pitch now.
- **Fix: titles could be missing for a whole match when Rocket League had to restart for it.** They went to the game that was just closing. The new one gets them now.

**The match preview in Rocket League puts everybody on the right side** (Super Shad) *(released in v0.3.0-beta.17; not yet seen in Rocket League)*
- **Fix: pros on the wrong team in Mixed Duos.** The screen before the match sorted the players by their club, so your mate from another club stood with the opponents, and an opponent from your own club stood with you. It now goes by who is entered for which side. The match itself was always right. The same goes for World Cup matches and your own 1v1 or 2v2.

**Ranked without free agents** (1ocal) *(released in v0.3.0-beta.17; tests pass, leaderboard, search and switch seen in the hub; not yet played in Rocket League)*
- **New setting: "Free agents in ranked"** (Settings → General → Ranked; in the menu inside Rocket League under Settings → Ranked & online). Off: only players with a club, and your co-op friends, are on the leaderboards and in your matches. Players without a club are out, the BoostHub crew among them as long as they have none, and so are the unknown grinders. Your team-mates, invites and rivals from ranked follow it too.
- Below the pros' level nameless opponents fill the match, so you never meet only players far above you. The bots play as strong as before at the same MMR.
- With fewer players on the ladder your own place is higher. Nobody is deleted: switched on again, everybody is back with their MMR (ranked 0.5.35).

**Simulated drills with your best result** (PaLeRider) *(released in v0.3.0-beta.17; tested with the hub's own engine, not yet in the window or in Rocket League)*
- **Fix: an A in training, then an F when simulating.** A good run moves you up to the next map, and simulating there drew a grade from your rating alone, as if you had never played the drill. A simulated drill now gets at least the grade you have played in it yourself; on a harder map one grade less per level (an A on easy is a B on medium). It still counts for half.
- **Your own training counts for it too.** A drill played after the club's drill of the week was left out before.
- **Only drills you play open the next map.** A lucky simulated B did that as well, and the harder map then gave worse grades.
- **New setting: "Simulated drills"** (Settings → Training): your best result, or as in the game (training 0.2.7).

**Road to Pro: your overall goes up by winning too** (after PaLeRider's report) *(released in v0.3.0-beta.17; tests pass, not yet played in Rocket League)*
- **Won series raise your overall.** Cups, 6Mans and trials did nothing for it before; without a club, training was the only way up between evaluations. They count now as series in a club do: more with goals and assists, a community tournament less than the RLCS, and at most as much as two full series a week. A loss costs nothing. Series on a friend's road count in your own career the same way.
- **Fix: points from training got lost.** Once you had an official rating but no club, that rating was written over yours, and a point you had just trained was gone. It follows you up now. An evaluation or a scout's estimate no longer takes earned points away either.
- **New setting: "Won series raise your overall"** (Settings → Career → Road to Pro, for each save; road-to-pro 2.1.2).

**RLCS History, built anew: everything our own and everything included** *(released in v0.3.0-beta.16; all 16 seasons simulated in one career, one season played through in the hub, start pages, season, brackets, squad and archive seen there; not yet played in Rocket League)*
- **Nothing to download any more.** The first version was built on the community add-on "RLCS Historical Career" and took its pictures from that add-on's ZIP. Season engine, records and pictures are BoostHub's own now, and the ZIP button is gone.
- **Our own records** from the Liquipedia wiki: every regional event, Major and World Championship since 2016 with its real dates, prize money by place, points, line-ups and number of clubs per region.
- **Strengths from real results.** Every player's rating in every season comes from the results of about 24,000 real series, so Gale Force are the team to beat in 2017 and Karmine Corp in 2025.
- **Transfers of the time.** Between Fall, Winter and Spring (since 2024: between the Majors) the clubs change players as they did. Whoever you signed or sold stays where that put him until the season is over.
- **The arenas each season was really played on,** the usual ones more often: Beckwith Park and Urban Central in 2016, Forbidden Temple from 2020.
- **Cars:** nobody drives a Fennec before the end of 2019, and there are no club decals before Season X. Since 2024 the pros drive the presets the game knows them by.
- **Crests and photos** come from your own game for the clubs and players it knows; BoostHub draws the others in their colours.
- **Clearer season pages:** Fall, Winter and Spring as headings, stages called what they are (open bracket, Swiss, groups, playoffs), and "Places 7–8" where the lower places go on.
- **Page playoffs, the bracket of the last years and finals in sets** are played as they were: the best two wait in the semi-finals, the best four may lose once.
- **Much faster and smaller:** sixteen seasons take a third of the time, and their save is 29 instead of 46 MB.
- **A career started with v0.3.0-beta.15 goes on:** finished seasons stay as they are, the running one begins again from its start.
- **You get older by the calendar.** The early RLCS had two seasons a year, and each made you a year older.

**Playing with a friend, second round** (PaLeRider) *(released in v0.3.0-beta.14; tried with two hubs and a stand-in for Rocket League, not yet with two PCs)*
- **Fix: the next cup started without your friend.** Your friend's BoostHub said "ready" only when that changed. After your own BoostHub had started again (an update is enough), or after a new invite, it waited three minutes for a game that stood there open. It is told before every match now.
- **Fix: no MMR for the one who joins.** The host's matches count from 1 in every career, and your own career took the first ones of a new career for matches it had seen. Every game of ranked counts again.
- **What you play on a friend's Road to Pro counts in your own career too:** your 6Mans points and rank, your share of the prize money, and what clubs have seen of you, so invitations can come from it. Have your own career open when you join; the end of a series says what it brought.
- **Fix: no match together on a PC without IPv6.** The direct connection never opened there. It goes over IPv4 now.
- **Choose how long a series is:** Settings → Career → Road to Pro. Cups outside the RLCS and 6Mans, each Bo1, Bo3 or Bo5. A series under way stays as it is; the RLCS follows the career's own "Series length".

**Training starts in the open Rocket League** (PaLeRider) *(released in v0.3.0-beta.14; seen in Rocket League: a shooting drill from the menu, back in the menu, then a ranked match; Heatseeker not yet)*
- **Fix: "Rocket League is open in normal mode. Close the game"** at every drill, Heatseeker and free play, until you had played a match with bots. The menu inside Rocket League opens the game without the bots' server, which a drill needs. BoostHub starts it first now.
- **After a drill the menu comes back by itself.** Rocket League stays open after it, and you stood in free play without the menu or a key to call it (found by ikwy while testing this version).
- **A match right after a drill starts too.** The bots of that match got nothing of what they need from the server the drill had started, and you stayed a spectator in an empty arena.

**Contracts for the whole team in Road to Pro** *(released in v0.3.0-beta.14; tests pass; not yet with two real PCs)*
- **Fix: a club's offer to you and your friend together could be refused** ("Roster changed or a release is missing", PaLeRider's report led to it). It happened when somebody had left the team and come back, though it was the same people, and when the club had signed somebody since its offer. Now the people count, not their order, and the club lets its weakest reserves go for you. The same for your own contract with a club that is full by now.

**Nobody's private match rules in a match with friends** *(released in v0.3.0-beta.14; seen in Rocket League with one player: ten jumps before, a normal double jump after; not yet with two PCs)*
- **Fix: unlimited jumps in a lobby with a friend** (after PaLeRider's report of a cup). About a minute after a match Rocket League starts the lobby's next game by itself, with the mutators the host once saved for private matches. They stay out now, all of them, not only the jumps. What you saved for your own private matches stays as it is.

**Two new testers** *(released in v0.3.0-beta.14; tests pass)*
- **PaLeRider | Tester** and **Jalon | Tester** join the crew (crew 0.3.10), also in careers you already play. Thanks for testing! Where PaLeRider plays already (World plus has him), that player gets the tag: nobody is added twice.

**Your preset is on your car in every match** *(released in v0.3.0-beta.14; checked in Rocket League in two bot matches in a row, blue and orange; matches with friends not yet)*
- **Fix: a pro's look or another preset did not appear in the match** (champ). It got lost in four places:
  - "Take this look" in the garage of the hub's window only added the look, and you drove on in the old car. Now it is the active one at once, as in the menu inside Rocket League.
  - When the next match was started while the last one was still open and Rocket League went through the menu in between, the look stayed with the old match.
  - In matches with friends (career, ranked, team training) your preset was never sent. The host wears it now; friends who join still drive their own car from Rocket League.
  - When Rocket League had to restart for a match, the look was not sent to the new game.
- A preset with another look on orange follows the team you are put on.

**Your world and your friend's can stay separate** (PaLeRider) *(released in v0.3.0-beta.14; tried with two hubs and a stand-in for Rocket League, not yet with two PCs)*
- **New setting: "Games with friends count here too"** (Settings → Ranked → Playing, for each save). On: ranked, 6Mans and cups in a friend's world count in your own save as well (MMR, 6Mans points, prize money). Off: they only count in your friend's world, where your rank and MMR are kept anyway. In a career together they always count, that save is the friend's world (ranked 0.5.34).

**More frames in the menu, less load in a match** *(released in v0.3.0-beta.13; measured in Rocket League on a PC made slow on purpose: built-in graphics, 4 processor threads; not yet on a user's PC)*
- **The menu on a slow PC: 85 before, 317 frames a second now.** Rocket League drew the whole arena behind the menu all the time. When it runs below 55 frames a second, the arena now stands still as a picture as long as nothing moves in it. When the car or the page changes, it is drawn again. Settings → Menu in the game → "Still background": automatic, always or never.
- **The hub itself takes much less of the processor** on such a PC: 13 % of a core instead of 153 % with the menu resting. Glows and sheens that never ended made a new picture 60 times a second; on a slow PC they rest, and the menu is drawn 30 times a second.
- **Laptops with two graphics cards:** the hub now asks for the fast one, where Rocket League runs. On different cards every picture of the menu has to go through the memory. Not tried on such a laptop yet.
- **The item pictures for the garage wait while a match runs.** The first time these are thousands, and they were made in the middle of a match too.
- **The hub read the whole BakkesMod plugin several times a second** to see whether it was the right one, also in a match. Now only when it changed.
- **Fix: with "Original bots" every game with friends began with a minute that did not count.** BoostHub waited 60 seconds for the bots to say they had loaded, and the original ones never do. Everybody played meanwhile, then it went back to 0:0. Now it is about 15 seconds. Found in a user's log, in all 17 of the evening's games; not yet played in Rocket League.
- **Fix: on some PCs BoostHub asked Rocket League for the same 2733 item pictures every 90 seconds,** all evening and also in a match, without ever getting one. It asks twice at most now, and never in a match.
- **"The menu is slow" in the log** no longer comes from the loading of a map.
- **A game with a friend:** while it runs, the hub goes before other programs, so the game's packets do not wait when a series loads. Whether that was the bad ping in the first minutes of a series is not known yet.

**Updates before the game, not in the middle of it** *(released in v0.3.0-beta.11; a separate install updated itself from GitHub in 7 seconds, not yet with Rocket League behind it)*
- **An update goes in before Rocket League opens.** BoostHub looks for a new version when it starts, loads it and restarts by itself; the title shows how far it is. Before, Rocket League was open already when the update came, and both had to start again. No internet, a slow download or no patience ("Start without the update"): the game opens and the update goes in at the next start.
- **Fix: the cursor jumped while you were writing** in the search of the settings, the market, the world stats, the garage and the editor: "Update" became "ateUpd". It stays where it is now, also in the middle of a word, and a space at the end stays too. No red lines under names any more.

**The World editor works in Rocket League, with every club** *(released in v0.3.0-beta.10; every button used in the hub with mouse and controller, not yet in Rocket League itself)*
- **Fix: "Upload a logo" and "Import a world" did nothing.** Windows' file window opened behind Rocket League, where nobody saw it. The menu now shows the newest pictures and files from Downloads, Desktop, Documents and Pictures itself. The same for profile pictures, player photos and logos in the career editor. An export goes to Downloads.
- **Fix: with a controller the World editor could hardly be used.** The selection jumped between the two columns, the regions and "Your players" could not be reached. "Your worlds" and the World editor are pages like all the others now: L1/R1 for the regions, a search for clubs and players, and a list to choose from for every swap.
- **Every club of World plus is in the World editor,** 239 instead of 16 per region (Europe 76), with crest, faces and free agents. A career from your own world has all of them.
- Worlds you made before stay as they are.

**The editor can change everything, and you find it** *(released in v0.3.0-beta.10; used in a real career in the hub, not yet in Rocket League itself)*
- **Whole regions stronger or weaker in one go** (SUiTRiC, trackscavein.): Editor → Regions, from −30 to +30 for every player of a region, new talents included. At 0 everybody is as strong as before.
- **Every player has more to change:** name, country, contract, wage, role, injury, experience and the stats of this season and the ones before.
- **Create players, remove them and bring them back.** Clubs also have their coach and the wage budget; your career has the coach's trust or the board's warnings.
- **You find the editor now:** Game menu → Editor, first in Settings → Career, and "Change in the editor" on every player's page. It was at the bottom of Settings → BoostHub, beside a second "Editor" with only a switch in it.
- **Choosing a club has a search, a tab for each region and the crests,** in "Change club" and for the team whose players you see.
- **Fix: long lists in a window could not be scrolled** with the mouse, here and everywhere else in the menu.
- The editor in the hub's own window can do all of it too.

**The install says that it copies the bots** *(released in v0.3.0-beta.10; tried with 2.4 GB of bots, cut off in the middle and started again)*
- **Fix: Install.bat looked as if it hung at "Taking over saves and settings"** (jalon). It copied the community bots without a word: over 2 GB in 35,000 files. Your saves come first now, the bots have a line with percent, and a window that was closed goes on where it stopped.

**A day that fails says so** *(released in v0.3.0-beta.10)*
- **"To the match" and "Days" tell you when a day could not be worked out.** (Reported by Plxityyyy.) The buttons jumped back with "Stopped on" and the same date, or "The game did not advance", again and again, and nothing in the log said why. Now the menu says it, and `logs\core.log` has the reason, so we can fix it from there.

**Cups and contracts with a friend** (PaLeRider) *(released in v0.3.0-beta.12; two Rocket Leagues on one PC up to the lobby, a whole series only with a stand-in)*
- **Fix: a cup with a friend said "running in Rocket League", and nothing happened.** When your friend's Rocket League was loading at that moment, BoostHub took it for one that did not open, and never looked again. The host waited three minutes for nothing, then the match started without the friend. It is noticed now as soon as the game is there, and the match starts. This mostly happened with the menu inside Rocket League, which loads an arena after every match.
- **The page says what really happens:** whom it waits for and why, when the lobby opens and when the bots come. "Running" stands there only once the match runs. Do not want to wait? **"Play without ..."** starts at once.
- **A start that fails says why,** in words you can do something with, and you can start again right away.
- **Fix: no club's offer could be accepted** as soon as a friend was in your Road to Pro team ("roster?.includes is not a function").
- **Fix: the days did not go by** with a friend who only stood in the menu inside Rocket League: they counted as "in training".

**Streams stay in their own career**
- **Fix: LIVE was still shown after you opened another save.** A stream belongs to the career it was started in: in another one the sign is gone at once, in the hub and in Rocket League, and a stream there starts with an empty chat. The same sign could also stay after a new day had ended the stream. The number of new things on Y at "Socials" stays in its save too.

**The menu in Rocket League no longer makes the game slow** *(released in v0.3.0-beta.9)*
- **Fix: 3 to 15 frames a second in the whole menu on some PCs.** The menu asked Windows for all four controllers in every single frame, and an empty place can take very long to answer when a driver or a controller program is in between. Rocket League waited for it every time. The controllers are now read on the side, the game never waits.
- **The menu takes far less of your processor.** Its pictures now stay on the graphics card instead of being copied through the processor: about a third of a core instead of almost two. BoostHub tries it by itself and uses it from the second start on. Where it does not work, everything stays as it was.
- **More power for the match.** While you play, the menu behind it is hardly drawn any more. Before, it went on at full speed all the time.
- **No more small hitch five times a second:** files are read and written beside the game, and pictures for the garage are fetched in small bites.
- **When the menu is slow all the same, the log says why** (`logs/core.log`: "the menu in Rocket League is slow"). Please send it along when you report it.

**Crash test of the whole app** *(released in v0.3.0-beta.9; every page walked through from the start in a test hub, not yet inside Rocket League)*
- **Fix: the settings were empty in the main menu.** F10 before a career was open showed a title and nothing below it, so nobody without a career could go back to the hub's own window.
- **Languages have their plain names** in the menu inside Rocket League ("Polski", not "PLPolski").
- **"Menu in Rocket League" in the window's main menu looks like its neighbours,** no longer bright white.
- **Fix: your own team was gone when its name was taken.** The window closed with the message and everything you had typed was lost. It stays open now, two players of the same name are caught, and a click beside a window with something typed in no longer closes it.
- **A new career no longer starts with "9 new titles"** for effects you won long ago in another one, and says "Welcome", not "Welcome back".
- **Starting a career with something missing** leads to the fields that are missing, wherever you pressed.
- **Fix: "Days" did nothing in the menu inside Rocket League.** The same press that started the calendar stopped it again, and the button said "The game did not advance". The days go by now, and "Stop" stops them.
- **Fix: the awards ceremony could not be skipped** with Esc or Circle in the menu inside Rocket League: the pages behind it turned instead.
- **The season's review can be read:** the manager's word on one side, every number in a tile of its own on the other. Before, it was one line of text with all of them stuck together.
- **The match screens no longer give away a rating you have not scouted.** It is a question mark or a range, as everywhere else.
- **RLCS 1v1 and 2v2, World Cup and hosted matches have their name** on the first page and in "Play", and "Their line-up" is gone where both line-ups are there already.
- **Fix: staff, academy and more were lost when the hub was closed.** Hiring a coach, building the academy, taking a talent, answering a tournament's invitation, a video, a title or a career setting only reached the save with the next day. They are saved at once now.
- **Fix: "Ask for more" gave advice that lost you the buyer.** It called +30 to +40 % a good chance, where a career with realism never says yes, and offered more than the club had. It shows the real chance of the sum you set now.
- **An agreed fee leads on to the contract** on the market and in the player's profile, not only under "My bids". While he thinks about your terms, no second bid can go out.
- **"Get an HQ" opens the headquarters** instead of the club's shops, and so does a tier of staff that needs one.
- **A signing fee is asked about before it is paid,** and the candidates for your own staff show what they bring.
- **"Back" from Training leads to the menu you came from,** and a double click no longer closes the window it has just opened.
- **Garage: paint finishes have their pictures** in the menu inside Rocket League; every one was an empty box.
- **Garage: only what your Rocket League has.** The cars and parts of the consoles (Armadillo, Sweet Tooth, Mario NSR and others) could be picked, had no picture and changed nothing on the car.
- **Fix: a preset's new name was lost** when you took a few seconds to type it.
- **Fix: the colour you stand on was painted over in red** in the garage, so nobody saw which one it was.
- **Fix: the Tab key does what stands next to it** ("Orange team", "Region", "Filter", "Next month" ...) instead of always opening your friends. They have E.
- **"Back" leads to where you came from.** The leaderboard opened from Ranked, the headquarters opened from Staff and the like went back to a menu you had never been in.
- **Ranked: a match that still waits stands on the page,** with "To the match". The message said you would find it there, and there was nothing.
- **Ranked: the leaderboard opens in the playlist you chose.**
- **Fix: a long card on the right ran under the bar and out of the picture** (a player you know well in the leaderboard: "Player file" and "Message" could not be reached). It scrolls now, on every page.
- **After a scrim the chemistry reads as what it is now,** not as if you had won that much.
- **No page gives away a rating you have not scouted:** the next opponents in the season, tournament line-ups, national squads, the leaderboard and the world stats did. A question mark or a range now, everywhere.
- **Finished tournaments stand newest first,** and the dates of the World Cup groups no longer run into the flags.
- **Buttons under a card have a little room** instead of being glued to it.
- **Fix: Y told the end of a series in the middle of it.** Simulated game by game, the whole series is worked out before its first kickoff, and "lost to polska gurom" popped up in game 2. Messages wait until it is over now, in the hub's window too.
- **Full time shows the series' score.** "Series lost 1 : 3" was the last game's score; big is 0 : 2 now, and the game you pick stands under it.
- **Black crests can be seen on cards** (SK Gaming, Karmine Corp, Ninjas in Pyjamas): the light edge they have elsewhere was missing there.
- **Fix: "This could not be loaded" lay over an invitation to a trial** (Road to Pro) and over every page that opens on one of its later tabs.
- **Settings lead back to the page you came from** (F10 and Esc), not to the first page of the menu.
- **Road to Pro: Enter sends the message that was written for you,** as the line above it says. "Cancel", "Match stuck?" and "Leave the lobby" are buttons, no longer a tiny underlined word.
- **Road to Pro: your story is a story again.** After every game of a tired week it said the same line about fatigue; it says so once now.
- **6Mans: the last series no longer run under the bar.**
- **Fix: a player can accept sponsors.** Brands wrote to you, but "Accept" always answered "That is the manager's call", in the hub's window and in the menu inside Rocket League. The fee goes into your own wallet now.
- **Wealth → Transactions shows all of your money:** the wage from the club, Y payouts, prize money, contract and MVP bonuses, sponsors, drills and coaches were missing, so the list did not add up to the balance.
- **Condition no longer says "Nothing moves your rating"** while your morale does.
- **"1 day" and "3 days" instead of "day(s)",** everywhere and in every language that wrote it that way.
- **Fix: "Make a video" jumped to "Champion run"** whatever you picked, so hardly any video could be uploaded in the menu inside Rocket League. A video that is not possible right now is no longer uploaded as the one you looked at before.
- **Friends, chats and news: Q and E turn the tabs,** as the panel says beside them. E closed the panel instead. The dates in the news are in your language.
- **Y: a statement "To everyone" is the first choice,** Enter on the finished text posts it (it went back a step), and you no longer follow yourself.
- **Y handles are right from the first moment** after loading a career, fans without a picture have a proper initial, and black club logos are visible on Y.
- **Fix: earlier seasons were missing from the archive and the world stats.** From the second season on, the RLCS events, rankings and clubs of the seasons before were empty and "Season by season" said "No games yet". They are all back, also in careers that are running already.
- **Fix: Space does what the page says it does** ("Space  Season", "Search", "Quick match", "Switch player"). On the keyboard it only pressed the selected button, everywhere.
- **Your titles have their real names** ("1v1 World Champion", "Golden Striker"), not "Rlc1v1 Worlds" and "Awards Striker".
- **Archive: an event only counts as running from its first day,** the last cups of a season stay in it, and a record from a cup says which cup it was.
- **Stats: a page no longer starts in its search field,** a search shows the player of exactly that name first, and dates read "19 Aug" everywhere in English.
- **Fix: closing a club in the editor could stop the career.** A closed partner club still got its place at the RLCS Kick-Off, and with nobody to play there your own next match could no longer be simulated. The next club by ranking plays instead.
- **Editor: an empty number changes nothing.** It counted as 0 and put a rating down to 40.
- **Load career starts on your careers,** not on the Edit button beside them.
- **Polish, Portuguese and Russian: about 300 sentences that always stayed English are translated,** everywhere a name or a number stands in them ("Sell ...?", "Trial with ...", "Rank 5"): Road to Pro, team, academy, setup. A test now finds every text without a translation.
- **Settings: a value you just changed is there at once,** also for the parts of the window that read it right after.
- **Fix: a window with a field opened again when it was sent with Enter.** After a friend's code (also the right one), a number in the editor or any other text, the same press went on to the button behind the window.
- **Career together: the crests of the host's own clubs show at the friends as soon as they arrive,** not as broken pictures until the next restart.
- **Career together: when a hub crashes, the others know within about 90 seconds** instead of up to four minutes, and "The day ends in 0 s" says that the host is not answering.
- **Fix: one damaged save kept the whole hub from opening.** A save with odd contents now counts as unreadable: the hub takes its copy or its last backup, the other careers stay in the list, and Setup names a save nothing can be read of.
- **A career that cannot be saved is said.** When the disk is full or Windows holds the file, a message appears; a file that is only held for a moment is tried again. Settings files survive a power cut, and a damaged one no longer replaces its good copy.
- **Fix: a drill that did not start left the menu in Rocket League half empty** (no name, no training, no friends) and said nothing. Now the reason is on the screen, with "Try again" and "Back".
- **Screens that are not 16:9 (16:10, 4:3, 5:4):** the squad table, the settings, the changelog and the match report no longer lie on top of each other.
- **Without internet, "With friends" says so** instead of showing every friend as offline.
- Messages of the hub no longer cover the button at the bottom, "The interrupted game does not count" goes when the match is started again or simulated, and "Your training is still running" goes with the training.

**The menu inside Rocket League for everybody, and reports of December 24** *(released in v0.3.0-beta.8; tests pass (1458); checked in Rocket League: the menu without a code, ranked 1v1 and 2v2 started from it, a match left in the middle, a Rocket League opened by hand, all car pictures with an empty cache and nine cars on the stage. Not checked: a controller in every screen, a PC with Steam, screens other than 1920×1080; the 1v1/2v2 cups' morale and preview only in the tests)*
- **The menu inside Rocket League is there for everybody.** No code any more: whoever has BakkesMod gets it. The hub's own window stays a choice (Settings → Rocket League & bots → Menu), and it opens by itself when BakkesMod is missing.
- **Fix: Ranked could hang for good.** When a match broke off or did not get started, the screen stayed on "Live in Rocket League" or "Loading the match", over everything, and no other match could be started. Now it says why and offers "Start again" and "Simulate". The same in 6Mans. (Reported by quindub: a ranked game would not start.)
- **Fix: with a Rocket League that BoostHub had not opened, no match started from the menu in it.** It is opened again the right way by itself, and the match goes on.
- **A 1v1, 2v2 or 3v3 that still waits says so** when you search another mode.
- **Fix: a 1v1 or 2v2 cup was announced as 3v3** in the match preview, with an empty third place ("Nobody fit"). (Reported by mafe.)
- **Fix: whoever was not entered in a 1v1 or 2v2 cup lost morale** as if he had been benched, wrote to you and to the board. Only those who play feel the result. (Reported by mafe.)
- **Fix: pictures were missing in the garage again,** for a third of the cars, wheels and decals: Rocket League had read them, but the hub only looked in its own cache.
- **Why a match did not start stands in the log** (`logs\core.log`).

**Testers' reports, December 24** *(released in v0.3.0-beta.7; tests pass (1457); checked in Rocket League and in the hub's own window: the areas of the training with the mouse and with 1 and 3, a team-mate's 1v1 MMR set in the editor and his new rank shown, the button in the window's main menu and on the access card, and the switch from the window to the menu in Rocket League. Not checked: a controller; how the hand-set MMR feels over a season (the days are played through in the tests only))*
- **Fix: from the hub's own window there was no way back to the menu in Rocket League.** Since 0.3.0-beta.4 the window no longer knew that you are a supporter or tester (a question it asks failed without a word), so "Menu in Rocket League" was missing behind your picture. It is back, and it is now also a button in the window's main menu and on the card where "Your code is active" stands. On an older version: Settings (F10) → General → Rocket League & bots → "Menu in the game (supporters)" → Menu → "In Rocket League". (Reported by Super Shad.)
- **Training: inside an area the bar at the top stays.** In Mechanics, Shooting, Defense or Teamplay it lists the four areas, and 1 and 3 (LB and RB) go to the next one. Before, the bar was gone there and you had to go back first. (Reported by Wingzxyy.)
- **Editor: the ranked MMR of every other player,** in 1v1, 2v2 and 3v3, on the player's page (in the window in his card). He plays ranked at that strength from then on: the ladder does not pull him back to what his rating says. His rating in the team stays as it is. (Asked for by Wingzxyy: a friend made as a player who is Champion 3.)

**The garage inside Rocket League works** *(released in v0.3.0-beta.6; tests pass, the plugin's self test 1047; checked in the game, in the menu inside Rocket League: bodies, decals, wheels, paints of single parts and both colours picked one after another, each on the car at once, every change measured (longest picture 18 to 29 ms, once 159 ms when a car's files were read from disk for the first time; the car's parts counted after each); 2676 pictures read by the game and seen in the lists; a pro's look taken, made active and driven in a match the game hosts itself, with the preset's car. Not checked: a match against RLBot bots started by the hub (it did not come up in the test hub), a controller, other screen sizes than 1920x1080, a graphics card of another maker)*
- **Fix: after two changes the game stuttered, the car glowed and boosted twice as hard.** Every look was put on the car that stood there, and Rocket League gave that car all its parts once more each time: six more effect actors a change, twice the boost and twice the force in the air. Now the look goes to you as the player, and one fresh car comes in the same place, built the way Rocket League builds every car.
- **Fix: decals did not show.** They go on the car now, also the ones that move, and with their paint.
- **Paints of single parts show on the car:** a crimson body, white wheels, a lime decal. Before, a part was always shown unpainted.
- **Fix: the car's two colours did nothing.** BakkesMod paints every car in free play grey unless you switched that off there, and it painted over ours. While you look at a car in the garage its colours are the ones you picked, or your own of the team you are editing. When you leave, free play is as you had it.
- **Every item has its picture.** About a third were missing: every newer car, wheel and decal, such as the Aston Martin DB5 or the Nissan Skyline. Rocket League keeps their picture files closed, so it now reads them itself and hands them over (about three minutes, once, while Rocket League is in its menu or in free play). Half of the others were in a format the hub did not read; it does now.
- **A decal list shows the decals of your car,** and no longer those of other cars. Rocket League names the car for a third of its decals only; the rest say it in their name. Cars that share their decals (the Dominus and its twins) get them all.
- **Fix: in a career match your preset's car did not come along.** Decal, wheels and paints did, the car itself stayed your own: a Fennec preset drove as your Octane, and a decal made for the Fennec was gone with it. BakkesMod's item mod no longer swaps the car; the preset now also goes on through BoostHub's own plugin, car included. (Reported by champ.)
- **"Take this look" on a pro's design wears it at once.** It became a preset that was "not active yet", and the next match was played in the old car.
- **Paints are only offered for parts Rocket League can paint.** Picking one for a Dodge Charger changed nothing.
- **The platform fits the car that stands on it,** also after you picked a bigger or smaller one.

**A career together** *(released in v0.3.0-beta.2; only with the menu inside Rocket League, so for supporters and testers first; checked with two hubs and two Rocket Leagues on one PC, joining and chat also over the public relays without a direct connection; not yet with many people)*
- **One world everybody lives in, up to 100 people:** a friend who joins gets a save of their own with their own player, contract, manager, mail, money and path. Before, a friend was a guest in the host's matches.
- **Everybody plays their own club's matches,** at the same club, at another one or against each other. The result goes into the one world, also in the middle of a tournament day.
- **One calendar:** "End the day", or "To the match" and your days end by themselves until something waits for you. The day passes when everybody is done.
- **Clubhouse** in the menu: who is here and what they do, team training everybody is called to, the squad and how well you know each other, and what you went through together. It works alone with the club's players too.
- **Locker room after a match:** marks, a vote for the player of the match, a word to a mate.
- **Somebody whose PC cannot be reached does not stop the match:** you see it before the kickoff, the match waits a moment for the connection and then goes on with a bot for them. Before, the start was given up for everybody.
- **Ready check on match day,** and with more than three friends at a club they take turns.
- **One code for the whole career** instead of one per friend, and "With friends" in the main menu. Newcomers choose their first club.
- **How it goes for the others:** the last result of friends at other clubs in the clubhouse, and a short word when they have just won or lost.
- **Home-made crests and player photos come along** to everybody in the career.
- **Setup inside Rocket League is one page of the menu** and only shows by itself when something is missing.
- **Fix: with many people or after a long break, messages between two hubs could get lost** without a word (too big for one packet).
- **Fix: after a restart of the hub, a co-op lobby that still waited for friends stayed open** in Rocket League.
- **Two full reviews of it, everything found is fixed:** a move or a new contract is never lost when the host is away, a day that did not pass keeps who was done, broken data from another hub never gets into your save, a ranked party is left alone, the countdowns run evenly, and joining can be cancelled with Back.
- **You see whom the day waits for,** and who still has a match. The host's own 1v1 or 2v2 match counts too.
- **Days that go by together stay calm:** no cards over the page and no countdown flashing up; the last ones come when you stop.
- **A real chat:** write to a friend in the career, or to everybody at your club. Whoever is not here gets it the next time. Before, a friend's player was answered by the game.
- **Training on the pitch:** the squad plays three minutes against itself in Rocket League, with everybody who came.
- **Back after a break:** a short card says how many days have passed and how your club did. Or go on alone with a copy of the career.
- **Fix: a match length under 5 minutes did nothing in a match with friends:** the kickoff put the clock back to 5:00. It counts now, also when you change it in the middle of a series.
- **Fix: in a match with friends the bots could have the names of the last career opponents,** and the host the Epic name instead of the career's.
- **Fix: a friend was missing from their club's squad list.** They belonged to the club, but the squad page and the game's own rules did not know it.

**The menu inside Rocket League, for supporters and testers** *(released in v0.3.0-beta.2; off for everybody else; looked at page by page in Rocket League at 1920×1080; ranked and Kick Off matches played from it and back; a real controller in the hands, other screen sizes, a career series and a real co-op match from it not yet)*
- **A menu of its own, right in the game** (plugin "Hub in the game", Settings → Rocket League & bots): Rocket League's menu goes away and ours shows over a lit arena with your car on a platform. It is not the hub's window drawn into the game: every screen is new, glass panels left and right with the car between them.
- **Two clicks to a match:** "Play" slides the menu away and shows what you can play: the next match, ranked, training, with friends. "Quick match" is one key.
- **Free play while you search:** press "Free play" (Square / X) during a ranked search and drive in the arena you stand in. The search runs along on the screen and takes its time for it, the match found brings you back by itself, a key held does it earlier.
- **Small sounds for every step:** moving, selecting, going back, with controller, keyboard and mouse, and a calm one while you search. Volume and both switches are in the settings.
- **Moving around:** no tab lists. Back leads to the menu; holding L2 (Q) brings the whole menu in from the left on any page, R2 (E) the friends from the right, Options (F10) the settings. The key hints follow what you hold: keyboard, Xbox or PlayStation. A controller connected later works in the menu at once, without starting the game again.
- **The car drives, it does not slide:** Press "Play" and your car drives off with its boost and drives in at the kickoff spot; the same when a career opens, a match starts, ranked finds a match or you win. Every menu (career, team, garage ...) has one place of its own in the arena, with its own angle and light; it stays still while you go through the buttons and pages, and between two menus the picture blinks for a moment. The arena changes every time one is loaded, or stays the one you choose. The title screen can be skipped with one key or switched off.
- **The friends' panel has three tabs instead of seven:** Friends (real people first), Chats (every conversation) and News (what waits for you, mail, Y). Co-op and commentary only show when something waits there.
- **Everything is there:** main menu, saved games, new career, club choice, Kick Off, worlds and their editor, setup; career, team, transfers, training, staff, academy, life, socials, tournaments, season, ranked, stats, awards, garage, settings, plugins and system; match preview, simulated series, full time and the ranked result.
- **Settings in eight groups with a search,** the rest by feature one step deeper. "Rocket League's own settings" opens Rocket League's menu over the arena; close it and you are back, nothing is shut down.
- **The garage shows every part on your real car** while you move through the list, and the camera goes to the wheels, the boost or the topper. Paints of single parts are not shown.
- **For supporters and testers, for now:** Settings → Rocket League & bots → "Menu in the game" takes your code. From then on it is the menu; the setting "Menu" (in the game too, it is kept) goes back to the old one in its own window. Without a code nothing changes for anybody.
- **Rocket League opens for the menu even when the community bots are not installed yet;** the setup page says how to get them.
- **One switch between both:** the menu behind your avatar and the game menu change between them too. Nothing else shows on the desktop, and the hub ends when you close Rocket League. Only when Rocket League does not come up, a small window says so and offers the old menu.
- **Road to Pro has its own pages** there: the way, 6Mans with its match screen, your team, cups, the career, and choosing the region at the start.
- **The rest of the hub's windows are pages there now:** backups, World plus, My world with its forms, your ranked matches and seasons, the season's rewards, the ranked party and its invites, scrims, and what a co-op friend sees of the host's search and match.
- **The editor there changes clubs too:** name, tag, colours, logo, transfers, new, deleted and brought back. A logo is picked from your newest pictures without leaving the game.
- **From the menu into the match without a break:** the "match found" screen with both sides stays until the arena is there; the old card over the loading screen is gone. Kick Off and career matches have the same screen. After the match the winners have their moment, then the menu comes back by itself with the result. The match report is behind a button there.
- **Made for a controller:** a keyboard on the screen for every text field, every button reachable with the d-pad (right always goes from a list to its panel, left back), a light vibration and quiet sounds (both can be switched off).
- **Y and Discord keep their own look** in it, like YouTube and Twitch.
- **Fix: on the day of your own 1v1 or 2v2 match the menu named no opponent,** or the next one of your club.
- **Fix: L1/R1 did nothing on some pages, or only sometimes** (Socials): the hub's page under the menu still listened and took the buttons. A page of the menu now hears them first, and a press while it still loads counts.
- **Fix: the right stick scrolls every page of the menu**, and lists with nothing to select (all transactions) scroll with the d-pad and the left stick too.
- **Opening a career takes about a second** (measured 1.3 s instead of 9.3 s with a big save): the game held every stored text against 28,000 text patterns of all languages; now each text only meets the ones that can fit. The result is the same. This helps the hub's own window too.
- **The car stands on its platform to the pixel:** the platform guessed the car's outline from its hitbox and cut into low cars. It now asks the game's own depth picture what stands in front of it. Car and platform stand a little above the pitch, so no grass covers the tyres.
- **Fix: after a change of arena the car was back in Rocket League's own look** instead of your preset.
- **BoostHub's title shows from the first moment** while Rocket League opens, and Rocket League's own menu is left about four seconds sooner. For the last seconds Rocket League's own title still shows.
- **"Quit game" closes Rocket League and the hub** (it did nothing in this menu). The title says BoostHub, with RL Career above it.
- A match, a drill, a co-op game and your own free play keep the game to themselves; the menu comes back afterwards. Offline only, with BakkesMod, like everything of ours in the game.
- **Fix: the car editor's live look did nothing on the car** (also in the hub's own garage). It went through BakkesMod's item mod, which Rocket League did not take in our tests; now it goes through the game's own functions, at once and without a respawn. Your own car comes back when you leave the editor.

**Fixes, December 23** *(released in v0.3.0-beta.2; Node tests pass)*
- **Fix: Rocket League could crash at the start of the first match after an update of BoostHub.** The hub swapped its BakkesMod plugin in the running game, and BakkesMod went on reading a table of letters that had gone with the old one. The plugin now goes in before the game opens, the table stays, and what an older version left behind is repaired (checked in Rocket League with the old plugin and the match that crashed).
- **Fix: generated player names could spell something rude.** Ranked and Road to Pro's Discord put gamer tags together from syllables, and a few came out as words nobody should meet in the queue. They are no longer made, and players in existing careers who have one get another name.
- **Fix: after a second match in a row, the end screen in Rocket League showed the first one's score and players.**
**Co-op: series and clubs, after v0.3.0-beta.1** *(released in v0.3.0-beta.2; all Node tests pass; the club moves tried with RL Career Hub's own engine on copies of real careers, nothing of it in Rocket League yet; only the host needs it)*

**The season calendar: fuller, with other teams and other formats** *(all new tests pass; seasons played through in the tests as player and manager; not yet tried in RL Career Hub or Rocket League; the plan: [docs/plans/calendar.md](docs/plans/calendar.md) section 8)*
- **New page: Competitions → Season calendar.** The whole season on one screen in five acts (Opening, Split 1, Split 2, Summer, Worlds): every event with its date and your place, today's line, and on top the event that counts now, with a countdown and the buttons to accept, draft or view.
- **Special events with other teams** (tournaments 0.4.0): in the **Captains Draft** eight captains pick from the best pros in a snake draft, never a club mate; when you are a captain, you draft. **Mixed Duos** (pick a partner from another club), **All-Star Weekend** (every region's stars), **Nations Showdown**, **Next Gen Cup** (up to 18), **Generations Cup** (one rookie, one veteran), from 2028 the **Legends Cup**. Your matches are real match days with the drafted players. Prize money and titles go to the players.
- **Formats without an upper and lower bracket:** the **gauntlet** (the winner stays on, seed 1 waits in the final), **lives** (a loss costs a life, every round is drawn again) and **region against region** on points (Atlantic Cup, Pacific Cup and others). Gauntlet and lives can be picked for your own tournaments.
- **Midweek Series:** one-evening cups through the season with a points table; the best eight play the Midweek Finals, seeded by points.
- **A fuller year:** 2026 has 34 events (20 before), with "Advanced" 43 (25 before). The new ones go where the calendar was empty: the longest gap shrinks from 36 to 18 days, and the free weeks stay. Running careers get them from today on, with a mail.
- The home calendar and the big calendar show special events as light bars.
- **Fix: your place in the season circuit's events was never kept.** The result mail did not come and the tournament did not show your place.
- One reminder when an answer or a draft of yours is still open four days before the start.

**Road to Pro together, December 23** *(not released; all Node tests pass, 21 new ones, most with two hubs talking to each other; Rocket League itself was a stand-in in them: a series with two PCs still has to be played; host and friend need this version)*
- **Walk the road with a friend, from the first day.** The career setup's "Play with friends" is there for Road to Pro now. Your friend starts beside you without a club, on your rank, in your team: a real player and never a bot. Nobody poaches them, no day simulates games for them, and the scene never writes in their name. A friend who joins later takes the free place, or one you clear for them.
- **You play it together in Rocket League:** cups, 6Mans (always on your side, whatever their rank) and the trial with a club. A start that fails or a crash frees the cup at once and keeps the games already played. When your friend is away, the AI drives their car as before.
- **One contract for each of you.** A club only calls when it has room for all of you, you sign together, and when the contract ends you can walk on together.
- **New page "Together"** (Road to Pro): what you play next, your numbers side by side, the team's chat, your moments (first win, 0–2 turned around, first cup ...) and the last series. After every series both of you see the same recap.
- **Your friend has a say.** Their own hub shows the road, also without a career of their own: the next match, open cups, offers, the chat. They suggest ("let's play", "enter this one", 6Mans, Ranked, next day), you say yes with one click. They vote on cups and offers, and hear of match days, offers and the contract.
- The road reaches the friend over the direct link at once, not after the relays' seconds.
- Fix: co-op switched off again within a moment of being switched on left an error in the log.
- Fix: a co-op match that was called off and started again within two seconds never began.
- Fix: a hub that was closing could open its co-op connection once more and leave it open (found on Windows, where the hub's tests then never ended). A closing hub opens nothing any more, and a port that opens after the stop is closed at once.

**Every club complete, December 23** *(not released yet; all Node tests of World plus pass; the merge tried with the shipped packs on a made-up world of 112 clubs, not yet in RL Career Hub; for new careers)*
- **212 clubs with their current rosters** (World plus) instead of 113. Most kept team pages on Liquipedia leave the roster to Liquipedia's database, so the pack never saw it: those clubs were missing, or had their founders and psychologists as players (FURIA). Rosters now come from the players' own pages, the team page and the line-ups of the RLCS 2026, checked against each other. Per region: Europe 76, North America 41, Middle East 22, Asia-Pacific 21 (4 before), South America 18, Oceania 18 (3), Sub-Saharan Africa 16 (2). Nobody plays for two clubs any more.
  - As before, the clubs RL Career Hub has itself stay exactly as the game has them; the others join them.
  - 36 clubs of the last version are gone: their players have moved on or stopped.
- **Real club colours and short names**: 134 clubs have the colours of their real logo on crest, kit and scoreboard (for the other 78 no logo could be found that is surely theirs), and known short names such as BIG, M80, DIG and SK are the club's tag. Letters on a two-coloured crest stay readable.
- **91 clubs with their real coach** (28 before), and real manager names.
- **Strength from real results**: how far a club came in the RLCS 2026 opens now counts (top 16, top 32, playoffs, winner). Before, every club that took part was rated alike.
- **A portrait for every player without a photo**: a drawn figure without a face, with a jersey, headset and initials, different for each player, instead of the same grey silhouette for everyone (Settings → World plus → "Drawn portraits for players without a photo").
- **Pictures**: every player and club picture on Liquipedia was checked for its licence, also in galleries, and Wikimedia Commons and Wikidata searched. Nearly all are "fair use" or only lent to Liquipedia, so they cannot ship. New are the logos of SK Gaming, FaZe Clan, NRG, Gen.G and Karmine Corp (used where the game does not have the club itself), and photos of Turbopolsa, D3sired and PadS. What is still missing, club by club: `docs/WORLD-GAPS.md`. Your own picture for any player or club: in the player profile, and in Settings → Editor.
- An org of the game whose logo is wrong (PCS Stride, Team Heretics) gets a crest instead of a grey placeholder.
- **Fix: a namesake could take a player's place.** Two players with the same name were mixed up (nation, age, retired or not).

**Co-op, December 23** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; the leaderboards tried between two test hubs, nothing of it in Rocket League yet; host and friends need this version)*
- **Fix: a co-op friend did not see the host on the leaderboards** (ale). A friend plays in a career of their own, and the host was not in it. Every hub now tells its paired friends its own ranked MMR (sealed, like everything in co-op), and the leaderboards show them at it, marked "Friend": in the list, or under it when they are below the top 100. The filter has "Friends" (them and you), and their profile shows their ranks. They take nobody's place, and the last known MMR stays while they are offline. Both hubs need this version.
- **Fix: no Quick Chat box in a ranked 2v2 with a friend** (quindub). A co-op match is started in its own way, and that one never sent the Quick Chat settings to Rocket League. The host now has the same box as in every other ranked match, and the friends in the match see the host's lines.
- **Fix: Quick Chat could be missing after "search again" from the end screen.** The next match's settings arrived while the last match was still up and were cleared with it. They now wait for their match.
- **Co-op: your friends come along when you change clubs**: the ones who played at your club move with you; a full squad lets its weakest other player go. Settings → Co-op → "Friends come along".
- **Fix: the AI team-mate in co-op played far below the opponents.** A ranked match together gave the opponents the +3 of the setting "Opponents' strength", which ranked matches are not supposed to have; now only the MMR counts. In a career match with friends the AI team-mate gets the same steps as the opponents (Settings → Bots → "Co-op: the AI team-mate keeps up"), and when a friend takes a place the weaker of your team-mates sits out, not whoever came last in the list.
- **Fix: a friend in a co-op match did not see their own stream's chat in Rocket League.** Their game calls the match online, where the overlay stays off; a co-op match counts as the hub's now, and the chat reacts to its goals.

**Career and matches, December 23** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; only the double scoreboard was checked in Rocket League)*
- **Offers through your agent** (new plugin, player careers; champ: "my friend and I are trying to sign with a team the agent says wants us"). The agent named clubs that could take you, but whether one ever bid was a separate roll of a few percent a day, and your own club turned most of those bids down. Now his chat has "Get me an offer from ..." for every club he names: its offer comes within three days while the transfer window is open, at a fee close to what your club asks. "Find me a club" brings at least one offer per window. Each part can be switched off (Settings → Offers through your agent).
- **Fix: two scoreboards on top of each other** (Super Shad) with RL Career+'s BakkesMod plugin installed. It drew its own scoreboard under ours, and it turned RL Career Hub's score line on again whenever its own went away. BoostHub now switches RL Career+'s scoreboard off before its own matches, and the hub's score line stays off while ours shows. A player name RL Career+ left behind is cleared too, and Settings → Setup says when its plugin still loads and how to stop it.
- **Fix: a 99-rated player lost simulated games to 85s** (Riesxz).
  - Ranked 3v3: unknown players were measured on another scale than pros, so an 85 counted as better than a 99. In 2v2 it was the other way round.
  - Ranked and scrims: a rating gap counts for more. One on one, a 99 beats an 85 about nine times in ten (before: three in four). Even games stay even.
  - All other simulated games: the better side wins at least as often as the ratings say, and "goals like the RLCS" no longer adds luck.
- **Fix: the one bot on a team with two people played far worse than the opponents** (champ). It left the ball to either person all the time and drove back without boost. With two people it now leaves the ball only to one who is clearly first, and defends when they are on the wrong side of the ball.
- **Fix: bots stood still or played badly on arenas with other boost pads.** The learned bots (Nexto, Ripple, Necto) only start on the usual field of 34 pads and quit on any other. On such an arena they are now told about the field they know, with the pads that are really there. Nothing changes on the usual arenas.

**Clubs in the editor, December 23** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; checked in RL Career Hub, a match with a changed club not yet played in Rocket League)*
- **Clubs in the editor: change the teams of your running career** (idea: mafe). Settings → Editor now also has:
  - **Name, tag, colours and logo** of every club: your own picture (PNG, JPEG, WebP or SVG) or a crest drawn in its colours. "Original" brings back what it was. Matches, tables and records follow; news already written keep the old name.
  - **Transfers**: any player to any club or to the free agents, without a fee and on the same contract, or as a swap when the squad is full. Your own player too (to another region once the running event is over). A club left with fewer than three players signs a free agent of its level.
  - **New club**: name, region, colours, logo, coach and 3 to 5 players; a known name brings that player over, a new one becomes a new player with your rating. It plays from the next event that is not drawn yet, and can go into "My world" for new careers too.
  - **Delete a club**: its players become free agents, past results stay, and "Bring back" undoes it. A club that is still in an event is deleted when that is over. Your own club cannot be deleted, and a region keeps at least 8 clubs.
  - "My world" has **"Into this career"**: one of your orgs joins the career you have loaded.
- **Fix: a new player without a rating in "My world" got 40** instead of the game's estimate.

**Smaller saves, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; checked on copies of real saves: no title lost)*
- **Smaller career saves: the titles no longer take megabytes.** At every ranked season end each pro from Champion up got all their season titles written into the save with the full texts: about 2 MB after the first season, 5 to 8 MB after a year (more than half of the save, written again on every save). Now the save only keeps the season's result per player (rank and places) and the titles are made from it when they are shown: a career with 2 MB of titles has 18 KB. Older saves shrink when the career is opened; every title, pick and tracker colour stays.

**Save backups, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; checked in RL Career Hub on a copy of real saves)*
- **Backups in the menu** (behind your avatar, and next to "Update logs" in the main menu): every backup of every career in one place, with its date in the career and its season.
  - The game itself makes one every 30 minutes and keeps six, but only used them when a save was broken. Now you can pick one.
  - BoostHub adds one at every season start (the last five stay; can be switched off) and "Back up now" for your own, which stay until you delete them.
  - **Restoring always makes a new save.** Nothing is overwritten. A deleted career comes back too, as long as the game's backups of it are there.
- **Fix: the button bar full of "Pick title".** Opening an old career after an update could put the same hint there 14 times, and the button took you to the oldest notice, not the newest. Many titles at once are now one notice.
- **Fix: an error inside RL Career Hub was hidden by BoostHub** and showed up later as another one, with the wrong plugin blamed in the log. The hub now gets its own error as it would without BoostHub.

**Choose your bots: BH_BrainV1 and the original bots, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; short matches in Rocket League)*
- **BH_BrainV1 is a fourth bot system next to V1, V2 and V3.** It is offered wherever the other three are: new career, save editing, Kick Off and Settings → Career settings → Bot system. Every player is then BoostHub Brain, our own bot. It is experimental and suits the lower ranks: in Rocket League it reaches about Gold level at most so far, also when a player's rank is higher. V3 stays the default and you can go back at any time. A later version gets a name of its own, so BH_BrainV1 stays available.
- **New switch "V1 to V3 as in the original"** (Settings → Bots, off by default): the bots play exactly as RL Career Hub makes them, without any of BoostHub's changes (presets, strength, team play rules, quick chat, form, chemistry, community bots, light bots). In ranked your MMR still decides how strong they are.
- The bot presets page says when a preset has no effect because of that switch, and which bot system the career plays on.
- **BoostHub Brain drives and hits much better.** It picks the touch before it goes: which side of the ball, along which way the car can really drive, and where the ball goes then. It no longer circles around slow balls and boost pads, flips into the ball from Bronze III, jumps into bouncing balls, reverses off walls, and lower ranks go for the ball more. It sees when an opponent stands still and attacks instead of falling back. In our drills 62% of the shots go in (40% before, no goalkeeper) and 90% of the challenges are won (78% before).

**BoostHub Brain: plays its actions properly, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; measured on our own model of Rocket League's physics)*
- **Practice ground for the bot** (Mr Figg's idea): `scripts/brain-drills` puts the bot into thousands of situations per action and counts how often it works, and lets two versions of it play whole matches. It showed that most actions hardly worked. At Champion I, before → now:
  - reaches the ball for a shot 57% → 98%, saves a shot 32% → 88%, first at a 50/50 0% → 100%, meets the ball in the air 9% → 88%, kickoff 2.7 → 2.2 seconds.
  - Against its older self: 39:4 goals in 24 matches 1v1, 10:2 in 16 matches 2v2, with more than twice as many touches.
- **What was wrong:** it worked out a new meeting point at every look, so the ball stayed out of reach; it circled round a ball it was too fast for; aerials and half-flips turned the wrong way; a shot it could not meet cleanly was let in.
- **Lower ranks misjudge the ball.** Every rank used to read the ball perfectly. Now a Silver bot expects a moving ball in the wrong place much more often than a Champion one, and corrects on the way (one steady error per action, no freezing). The aim error setting counts for it too.
- **Kickoffs fit the rank:** the speed flip came too early and was the slowest of all, now it is the fastest; low ranks boost late.
- Not solved: ranks far apart are clearly different (SSL beats Silver 40:19), neighbours hardly, and SSL is not better than Champion. It seldom goes for aerials in a match (too little boost), and dribbles stay on the ground.

**Your own row on the scoreboard, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass)*
- **Fix: in some sessions your player was missing from Rocket League's scoreboard**, as if nobody played against the opponent. The hub opens Rocket League twice: through Epic, then again without anti-cheat with the same sign-in code. Epic takes that code only once. When the first start was slow to close, it used the code up, and Rocket League stayed signed out until it was closed. The hub now reads Rocket League's log after every opening and opens it once more in that case, before a match starts.
- **Fix: your own career picture shows on Rocket League's scoreboard again.** Two causes. The hub keeps profile pictures as WebP, which Rocket League cannot load; the file is now a real PNG. And the BakkesMod plugin looked for your row in a copy of the window that stands still, so the picture was missing or landed in an old place; it reads the screen now, and a white goal banner no longer counts as your row.
- **Fix: "open and ready for every match" although Rocket League had closed again** right after it opened: the hub looks once more before it says so.
- **Fix: the Rocket League chip at the top never said "waiting for BakkesMod"** while the hub opened the game (and the log said "undefined").

**Rematches from ranked, December 22** *(released in v0.3.0-beta.1; all Node, Python and plugin self tests pass; the challenge checked in RL Career Hub, no showmatch played)*
- **Ranked duels can end in a showmatch.** After three or more 1v1 duels against the same pro they may challenge you, sooner when they are behind or you don't get on. The notice and the Rivals tab show your record against each other. They ask again only after three more duels.
- **Fix: such challenges ignored the "Pros challenge you" setting** and could come on a match day. Both are respected now.
- **Fix: a challenge on Y came with two notices.** Now there is one, from Rivals.
- **Fix: white scroll bars** on the Archive, Awards, Socials, Editor, Leaderboards, Records and World stats pages. They are thin and dark like everywhere else.
- Polish, Portuguese and Russian: 73 missing texts added (Road to Pro 2.0 and the newest additions still show in English there).

**Road to Pro 2.0** *(slipz, pull request #16; released in v0.2.0-beta.74; tests pass (1243); installed from the ZIP and played in Rocket League: a 6Mans series over two games, cut off by a crash and gone on at 0-1, started with Rocket League closed, a 1v1 cup match; a tryout together and an RLCS Open only simulated)*
- **A page of its own.** Road to Pro is a section in the menu with six pages: Overview (what to do next and why, your day, what is coming), Discord, 6Mans, Team, Cups & RLCS and Career. All in the hub's own look, in German and English. A result opens where it came from: a cup its rounds and payout, a player the series you share, a rival every meeting.
- **From solo queue to a club.** Ranked, 6Mans in six ranks with a monthly table, small cups up to the RLCS, your own team with a market for the third player, trials, contracts, sponsors. Only Ranked changes MMR; 6Mans has its own points.
- **The real RLCS, on the career's own dates** (the official rules of RLCS 2026): Opens 1 to 3, Major 1, Opens 4 to 6, Major 2, the Last Chance Qualifiers and the World Championship. An Open is open to every team of three: open bracket (out after two losses), Swiss, groups, playoffs; the best eight of the split so far start Opens 2, 3, 5 and 6 in the Swiss stage. Points, places per region and prize money are the official ones: a Major takes the 16 best by the points of its three Opens, Worlds 16 by the points of the whole season and the winners of four Last Chance Qualifiers. The table shows every team's points per event, the line and how far you are from it.
- **One season with the clubs.** The clubs' places in the scene are the ones of the career, so both show the same winner; you keep the place you played for. With a contract you play the RLCS with your club, in the career's season. A career that starts in spring finds the Opens played so far.
- **World plus no longer sends the free agent's team into the clubs' own Open qualifier**, so the same Open is not played twice. The 1v1 and 2v2 Opens are the career's own as well: you play them there against the region's players, Road to Pro shows the date and your place.
- **Mates are asked, not clicked.** "DM player" opens the chat with a message you can still change; nothing is sent by itself. A no has a reason and closes the question for 14 days. A yes up to one full rank above you is a tryout: three Ranked games or one 6Mans series, played together or simulated (both ratings move), or a day of watching. You decide. Somebody further above you joins at once.
- **The end of the road:** a contract with a strong club, a pro's rating and MMR, a result against pros and a name in the scene. Then a page sums up the way, the section becomes "Pro Career", and your team plays B-Tier, rarely C-Tier and nothing below.
- **Every team has a place:** the player card shows the team by average rating and by RLCS points, in the world and in the region, and the player's OVR, or an estimate that gets sharper the more you meet.
- **A livelier Discord:** #lft filled from the first day, ranks in the chat that the writers really have, names with spaces as mentions, invite links, reactions, typing, unread marks, a cup's server joined on sign-up. A new rank, a 6Mans promotion or a run is talked about there, and on Y once the scene has a reason to know you.
- **Own emblems** for 20 real series, twelve layouts for the open cups, new crests for the six 6Mans ranks. G-Tier is now the open circuit, with names of its own.
- **Teams without an organisation get signed in every region** and play on under the new name; it used to happen in the home region only.
- **Mates have evenings:** a goal, a number of games and a reason to stop (goal reached, three losses in a row, out of time). A mate prepares in the mode of your next cup.
- **A closed hub does not cost a series:** when it closes at 2-1 in a 6Mans series or a cup, the series goes on from 2-1.
- **After a contract** you can carry on as a free agent in the same career, with your cups, points and friends. The game's own "contract is up" screen has a button for it.
- **Pictures of our own.** 240 profile pictures drawn for BoostHub (`scripts/road-avatars.js`); a player has the same one in the hub and on Rocket League's scoreboard.
- **Checked end to end before the release** (every mechanic of the pull request; each fix has a test that failed before it). What players notice:
  - The calendar stops on the day of your cup, also with "Advance"; it ran past it and the entry was lost.
  - The start MMR you pick in the career setup is your rank in Ranked at once.
  - A finished cup no longer throws an error, and its results post names the team that really won.
  - A Road career from before 2.0 goes on; it stopped at its first new day.
  - "Play in RL" with Rocket League closed starts the match again. A series that was cut off no longer blocks cups and contracts when a mate has left, and a win after the cup's last day counts.
  - Majors, the Last Chance Qualifier and Worlds have the career's field and winner, so a run with your club counts. RLCS points stay with the core that won them. A club abroad takes you to its region.
  - A team is only made by asking: the "Form a team" shortcut is gone, offers of a trio respect contracts, and talking raises the team chemistry by a few points a day at most. A reserve can take an empty place.
  - A new friend from another team no longer deletes that team. Every region keeps 600 different teams, and clubs keep the strength of their players over the seasons.
  - The rating you earned at a club stays when you leave. A lost B-Tier final is no win on the way to the pros, and pros stay in 6Mans rank A or S.
  - "Decline" under an invite declines it.
- Older Road to Pro careers come along: trial, offer and history stay, sessions get their right unit (MMR, points or a place). Regionals of an earlier test version become Opens 1 to 6 with the official points; a cup in progress is finished by the rules it began with.

**After beta.73** *(released in v0.2.0-beta.74; tests pass (1082) and the bot's own 46 Python tests with the hub's Python 3.12 and rlbot; not yet played in Rocket League)*
- **BoostHub Brain: our own bot** (pull request #13; idea and design: Mr Figg [DUCK]), opt-in under Settings → Bots (off by default, every other bot unchanged). A utility AI without machine learning: it plays Bronze to SSL like people of that rank (later reactions, a steady aim error and more human choices lower down; powerslides, half-flips, flicks, air roll and wavedashes as the rank grows), each career player in their own style the same way every match, never double-committing with team-mates, behind our relay so team rules and quick chat keep working.

**After beta.72** *(released in v0.2.0-beta.73; tests pass (1074); the Open qualifier checked with the game's own engine over half a season (won: in the Open, lost: out of it, every Open of the split); the scoreboard and caster fixes not yet in the game)*
- **The Open qualifier is played** (World plus, a region with more than 16 orgs): when your club is not among an Open's 12 seeded teams by RLCS points, it plays the open qualifier in the days before (a knockout, best of 5, two days, the region's unseeded clubs) and is in the Open only when it is among the last 4 standing. Lose and you miss the Open, as in the real RLCS. A mail says when, the qualifier is on the calendar and under Tournaments. Running careers get it from the next Open on; Settings → World plus → "Play the open qualifier" off: your club always plays, as before.
- **Fix: a World Cup match showed the last club match's teams.** After a club match (Vitality against Falcons) the World Cup match (your nation against Brazil) kept Vitality and Falcons on the scoreboard and on Rocket League's own score line, and the casters still talked about them. The national teams were never looked for where the game keeps them; now the scoreboard, the team names and the casters find them, with your nation on blue.
- **Fix: in a co-op series every game read "game 1" on the scoreboard** while the hub was at game 3. The games after the first one start around the game's own start, which sent the scoreboard; now every game sends it, for the host and the friends.
- **Fix: a ranked match together showed Rocket League's own scoreboard** on both PCs. It now gets ranked's scoreboard (the mode, your rank, the rank emblems, the clan names), and the friends get it from the host.

**After beta.71** *(released in v0.2.0-beta.72; tests pass (1068); checked with the game's own data and in the hub's club screen)*
- **Fix: the big orgs had wrong rosters in a new career** (beta.71). The new Liquipedia data also changed the game's own orgs, and for a big org Liquipedia's "active squad" is often its academy or its staff: Gen.G Mobil1 Racing got Stanz, JamaicanCoconut and GirardTV, NRG chellchee, FURIA its founders. Now it only adds: the game's orgs and their players stay exactly as the game has them, no org of the game is replaced, and the new orgs never take a player of the game's rosters. The new clubs with their crests stay.

**After beta.70** *(released in v0.2.0-beta.71; tests pass (1067); checked in the hub: a new career with 187 clubs (Europe 64), every new club with its crest on the club screen, a month played without an error, Europe's first Open with 16 clubs and three new ones qualified)*
- **Every real org of the scene in a new career** (World plus): more clubs per region, as many as the scene has: Europe 64 instead of 16, North America 32, every region more. The orgs, rosters, coaches and Y handles come from Liquipedia (only esports orgs: no national, school or women's teams), the ratings from their level. They feel like the game's own clubs: each one has a **crest of its own** (a shape, its two colours, its tag) that is also its kit colours and its tag on the scoreboard, its players with their nation and age, a board, a budget, stars. The clubs past the region's best 16 play a qualifier for every Open. New careers only; the limit is a setting (World plus → Orgs per region at most, 16 to 96).
- **The scoreboard in Rocket League shows the logos of the world editor** (World plus clubs, their crests, your own clubs): before, those clubs showed only their tag.

**After beta.69** *(released in v0.2.0-beta.70; tests pass (1064), the plugin's self test 988; checked in the game: an offline match with the hub open, the kickoff, a goal, the clock and the end went to the hub, its lines came back as captions; the plugin reloaded inside Rocket League got its feed back within seconds)*
- **Ranked: no made-up opponents at the top.** Above everybody on the leaderboard you met "unknown" players at your own MMR (2390 when the next player on the leaderboard had 1773). Up there everybody is known now: you meet the closest players of the leaderboard, even far below you. Your team is the big favourite then (a win brings little, a loss costs a lot), like the #1 in Rocket League. Unknown players only fill matches below the leaderboard's top 50.
- **Fix: the dark blob in the garage's preset buttons and its "Active" button.** The gold dot of the active preset took the look of the Co-op tab's live box (both were called `cp-live`, and plugin styles reach every page). The Co-op tab's styles have a name of their own now (`coop-`).
- **The ranked match screen never scrolls:** it fits any window. The rank emblems and the search radar shrink with the window's height, the two cards stay side by side down to small windows, and when it still does not fit the whole screen is scaled down to the window (tried at 1920×1080, 1600×900, 1280×720 and 1024×600).
- **The casters in Rocket League:** their lines show as broadcast captions at the bottom of the screen (one line each, the play-by-play caster in gold, the analyst in blue, at most two at once), and our BakkesMod plugin tells the casters every moment of the hub's offline matches: the kickoff, each goal with its scorer and assist (an own goal too), saves and epic saves, demolitions, one minute and 30 seconds left, overtime and the end. Before, the casters only spoke while you streamed, and only in the hub.

**After beta.68** *(released in v0.2.0-beta.69; tests pass (1061), the plugin's self test 968; checked in the game: a friend's own 2v2 from the shared queue hosted on their side with three bots, played to the end and counted in the host's career (MMR 1665 -> 1645); two Rocket League games on one PC, a co-op LAN 1v1, the board on the host's and on the friend's screen; the queue bar above the training tracker and top right with the chosen keys named; with two hubs: the career start with a friend, a stream chat between friends, a friend without a career joining from the main menu, the coach's chat in the panel, the clan-tag page, the garage's new car sheet, the Commentary panel. Not yet played by two friends on two PCs: a match of friends without the host, a party of more than two friends; Quick Chat checked in the game by slipz)*
- **Co-op: your friends see the scoreboard too.** Only the host's Rocket League drew BoostHub's scoreboard (teams, crests, the series, the competition): only the host's hub knows the career. Now the host's hub sends the match's board to the friends' hubs, which hand it to their Rocket League. The crests come from each friend's own game copy (the same pictures; an SVG one is drawn by the friend's hub first), and each friend sees the board in the design of their own "Scoreboard" setting ("Game default" keeps it off for them). Everybody updates for it: an older hub on either side just keeps the old way.
- **Co-op: your friends see the standings.** A friend's "Your path" card (Tab panel → Co-op) now shows the season standings of their club's region from the host's career: the top 8 with points, then their own club and the host's club when they are further down, their club in gold, the host's marked blue, and "place 12". It also works when the friend plays for another club of the career. The card always had a place for it, but the host never filled it. It comes with every day the host plays.
- **Co-op ranked: one shared queue, like Rocket League.** Everybody in a co-op career searches ranked on their own: the host on the Ranked page as always, a friend of the career party with "Queue" under "Ranked in <host>'s career" (mode, a running clock, "Cancel"). Whoever searches the same mode at the same time, close in MMR (the allowed gap widens the longer you wait, as the real queue does), lands in the same match on a random side: a friend takes the seat of a queue player, as your mate or your opponent. Nobody picks "against him" beforehand. The friend sees the match from their side (their team on the left), "match found" and the start come to them as in a party match; if the host leaves the search they search on. Joining the career party no longer turns every search of the host into "Queue with <friend>": the party queue is for an invite to ranked. A friend who finds nobody of the career in time (15 to 40 seconds) gets their own match, like anybody's ranked match: players of the world as mates and opponents, bots in Rocket League. It is played on the friend's own PC (their hub hosts it, their game makes the bots' cars, their RLBot drives them); the result goes back to the host's career, which counts it (their MMR and the world players' in it) and sends them the result screen. Friends of the career who search at the same time, close in MMR, play together without the host too, on random sides: the host's hub pairs them, one friend's game hosts the match (with the bots), the others join it over a direct link of the match's own (the friends need no code between them), and the host's career counts it for all of them, each with their result screen. Many such matches can run at once. Not yet played live by two friends: testers, please try it.
- **Co-op: see when a friend is live, and write in their chat.** Whoever goes live on Twitch in their career tells their co-op friends: a notice, and in the Co-op tab "LIVE" with the title, the viewers and a line to write in. It shows in that stream's chat with your name, in the hub and in Rocket League. Both ways: host or friend.
- **A new career with friends from day one.** The new career's start step has "Play with friends": tick the friends you are paired with, or make a code there for someone new. When the career starts they are players of your team at once and the online ones are invited into the career party (it has room for five). Before, a code could only be made in a career that was already running. Not for Road to Pro (a free agent has no team to share).
- **Keys in Rocket League, your choice** (Settings → Car presets → Keys in Rocket League): the holds of our plugin each on a controller button and a keyboard key you pick: search again after a match (was Square (X) / F), search again in free play (was Touchpad/View / Tab), forfeit in the pause (Square (X) / F). The hub warns when one sits on a Quick Chat key (1-4, the D-pad). The hints in the game name your keys ("Hold Triangle (Y) or G to search again"). The plugin keeps them for its next start too.
- **The queue bar where you want it:** "Queue bar in the game" (next to "Notices in the match") puts "Search again", the running search and "Match found" with the other notices, top right, on the left right above the free play training tracker, or another spot.
- **Co-op: your own search again, right from Rocket League.** A friend searching in the host's shared queue sees it in the game too ("Searching" with its clock, "Match found" with the opponents), and after the match the end screen shows the result and the hold to search again: it starts the next search of their own in the host's career without the hub. Before, a friend's end screen only said "Waiting for the host".
- **Two casters and RLCS-style interviews** (pull request #12, new plugin `commentator`): play-by-play and an analyst call your matches (goals of every kind, overtime, the end, the stakes: finals, rivals, a rank-up), no line twice, then a recap with goal times and the player of the match, in the new Tab panel "Commentary". After a career match, as its best player (or as the coach), you answer 2-3 interview questions humbly, confidently or cockily, and the answers move your fans, coach, team and rivals. Live calls come while you stream; in Rocket League itself the lines come with a coming plugin update.
- **The garage shows the car you really drive** (pull request #11): it opens on the active preset, shows the real body's picture (a clean drawing when there is none), and "What you drive in a match" lists every part with picture, paint, where it comes from and the orange team's difference. The new "All presets" tab shows every setting of every preset at a glance.
- **Quick Chat like Rocket League's** (pull request #10, slipz): 1-4 or the D-pad, two presses, four groups (information, compliments, reactions, apologies), each slot your choice in the settings; the bots answer and use it too. It replaces the old two-key "reply to quick chat" prompt. The tactic and kickoff keys now default to 5-8, so 1-4 stay Quick Chat's.
- **Clan tags** (pull request #10): make your own clan or join your club's, the tag shows before your name in the game, the scoreboard and the hub, with stats of your matches together.
- **Fixes** (pull request #10): the clan tag no longer flickers on the scoreboard while you hold Tab, and the video thumbnails in Socials no longer collapse.
- **Co-op without a career of your own:** the main menu has a Co-op button now. A friend who has no career loaded enters the host's code, picks their name and answers invites there (co-op notifications open it too); until now the Co-op tab was only in a career's side panel.
- **Career parties of up to five friends** (was two): a 3v3 holds six people. Friends at your club fill its line-up, friends at other clubs play when their club meets yours.
- **Fix: the coach's and agent's chat in the social panel** kept saying "Answers are only in the office" after a question while the game was still writing its reply; it looks again for a few seconds now.
- **YouTube feels like the real thing** (pull request #8): comments about what happened in the video (heart, pin, answer them), flops and rare viral hits, collabs with pros and creators of your career, and channel analytics.
- **Every chat in the social panel** (pull request #9): coach and agent with the game's own answers, creator DMs with fitting messages written into the game's DM, Y mentions answered right there; menu music no longer shows "null" under its volume, which now moves in steps of 1 (5 by default).
- **Twitch chat feels like real Twitch** (pull request #3): regulars with their own style and badges, lines for every goal, the series and the match report, pros and creators dropping by, no line said twice; big moments set off chat waves, finals and overtime pull in viewers, famous players start with a crowd, and on Road to Pro your streams help the scouts notice you and YouTube gets trial, offer and signing videos.
- **Social panel: players no longer repeat themselves** (pull request #4): no line twice in a conversation for months, one message a day per player, the same kind only after a pause (new setting), one waiting invite per player, every conversation in one newest-first list, the "no conversations yet" hint after the rows and names no longer cut.

**Uninstall BoostHub** *(released in v0.2.0-beta.69; tests pass (the uninstall's own 11, on folders of their own); a dry run of the real window script with RL Career Hub's runtime on a test install: keep the saves, delete everything, cancel, an install folder with "Ü"; the in-game button waits for an in-game test)*
- Testers asked how to remove BoostHub (one was moving to a new PC and out of disk space) and had to delete folders, the shortcut and the BakkesMod plugin by hand, with the "RL Career Hub" desktop icon left pointing at nothing. Now: **Settings → Setup → "Uninstall BoostHub"**, or **`Uninstall RLC BoostHub.bat`** in the install folder (installs from before get it at their next start).
- It asks first: **keep a copy of the saves** (careers, settings and your own plugins go to `Documents\RLC BoostHub backup <date>`, without the game's caches; `Install.bat --import` takes them into a new install; if the copy fails, for example with no space left, nothing is removed), **delete everything**, or **cancel**. In the game the question is BoostHub's own dialog, from the .bat a question in the window.
- A window shows each step: BoostHub closes, Rocket League too while it holds our BakkesMod plugin. Then the desktop: the **RLC BoostHub** shortcut goes, the **RL Career Hub** icon starts the plain game again (it goes too when the plain game is gone); our BakkesMod plugin (the DLL, its line in `plugins.cfg`, `data\rlcareercore`); BoostHub's folders in `%TEMP%`; the install folder.
- Safe by design: only a folder with BoostHub's `install.json` and its `core\` or `game\` is removed, never a drive, a user folder (Documents, Desktop, AppData ...), RL Career Hub itself or a folder with `.git`; links in it (a developer install) are removed as links, never what they point to. RL Career Hub, its saves, Rocket League, BakkesMod and RLBot are never touched. The window's lines are in `%TEMP%\rlc-boosthub-uninstall.log` (setup 0.2.4, car presets 0.4.25).

**After beta.67** *(released in v0.2.0-beta.68; tests pass, the plugin's self test 927; checked in the game: a Road to Pro trial played in Rocket League from start to offer with goals of both sides, the new setup walked through to a career started as a free agent, the Objectives page at 1920×1080 and 1600×900)*
- **Objectives page fits the window and looks like the rest of BoostHub:** the group list on the left ran out under the hints at the bottom (the last groups half cut off) and could not be scrolled. Now the page takes the room there is, the group list and the objectives each scroll on their own (wheel, the controller's selection, the right stick), and a group picked low in the list stays in view when the game draws the page anew. Groups, objectives and the player card are cards like on every BoostHub page (rounded, the same frame, gold for the picked group and the progress bars), also in the first frame after a career loads. At the top rating the bar under it is full instead of empty. The title challenges' reward column is narrower, so their tasks wrap less.
- **Rocket League froze or crashed at a goal of a team without a logo** (found while testing Road to Pro's trials; most likely the crash a tester had in co-op). The scoreboard's goal animation bounces the crest, and its size goes through zero. Without a logo the crest writes the team's tag and shrinks the font until it fits, and from 8 px down that loop never ended. It ran under the plugin's lock, so the whole game stopped. Now the font shrinks at least a pixel a step and a crest without room is not drawn. Teams with a logo (ranked emblems, clubs) were never hit, teams without one were: co-op sides, the trial's Free Agent side.
- **Showmatches and trials started while Rocket League was still closed never began:** the game reports the match "finished" at once while it opens Rocket League, and the plugin took its match away before the game could load it. A match that was just started now stays a few minutes, a cancelled start still goes at once.
- **Road to Pro: the game's welcome mail of the club you never joined** is gone at the start.
- **Road to Pro: a player career from zero** (new plugin `road-to-pro`), a mode of its own in the career setup:
  - **Mode:** a third tile beside "Manager career" and "Player career". No club to pick first and then a free-agent switch at the end: the tile decides.
  - **Region instead of Team:** the step after it shows the region (arrows, its map and league) and what the road is (play ranked, get seen, trial, sign). Only the clubs of that region scout you, so the region is the one choice there. No club card, no club goals, no "Join ... as a sub". The game still makes a career from a club; it takes the region's weakest, and Road to Pro moves you out of it at once.
  - **Your player:** the start step makes your own player (name, country, pronouns, age). No pros of a club to play as, a start rating of 50 instead of 60 (with its note), the save named "Road to Pro", the old "Career start" select gone.
  - **No invitation before a ranked mode is placed:** the scouts watch the ladder, so with no placement done there is nothing of you on it. The Road to Pro page says so ("Get on the ladder first").
  - The header shows "FA" for the Free Agent side (a club without a logo shows its initials), and the history starts with "Started as a free agent", not the club the game made the career from.
  - You are on a team of your own, "Free Agent", that plays no event. The game's screens need a club, so this stands in for having none. The game's AI does not touch it (no players added or sold), it pays no wage and its contract never runs out.
  - The calendar keeps running. You grind ranked and play the game's open 1v1 and 2v2 events.
  - Clubs of your region notice you by your ranked rank (2v2 and 3v3 count most), your player rating and the region ladder, compared with the bar of their starting spots. Then they invite you to a trial.
  - The trial is one game with two of the club's players against a side of the region, played in Rocket League or simulated. In Rocket League a win helps and a big loss hurts, and nothing counts for the season.
  - A good trial brings an offer: starter or squad player, wage, length. You sign through the game's own free-agent signing (contract, role, the coach's trust, news, the welcome mail). A bid the game makes for you itself is signed the same way.
  - Career › Road to Pro shows how the scouts rate you, the clubs that are watching, invitations, the trial, the offer and the history. Settings: how quickly clubs notice you, and trials in Rocket League on or off.
  - Checked against the game's real engine (two seasons on the road, the AI kept off, signing and a season after it) and in the game (a career copy: the page, a day, an invitation, a simulated trial, the offer, the signing; a trial played in Rocket League from start to result, passed, offer). The new setup walked through in the hub: the tile, the region step (two regions), the player form, the career started as a free agent at 50 with the page saying "Get on the ladder first".
- **Dialogs from the side panel show in front of it:** "End co-op?" (and every other question asked from the Tab panel) opened behind the panel, so it took a second click to reach. The panel now has a layer of its own, still over the game's windows but below the hub's dialogs and the button bar.
- **Mails, news, coach talk and notices in Russian, Polish and Portuguese too:** about 900 texts that plugins write in the main process (training and staff mails, squad voice, tournaments, ranked mails and posts, social messages, creator hub, records, awards and more) now go through the language packs (`ctx.t`, the same lookup as the window), and the packs translate them (5,965 BoostHub texts each, line lists included). German and English stay as they were. Texts shown inside Rocket League stay German or English (its font has Latin letters only), as do the posts the Y generator builds and dates. Dates in the tournament calendar use the chosen language's format.

**After beta.66** *(released in v0.2.0-beta.67; tests pass, the plugin's self test 927; checked in the game: a showmatch Bo1 played in Rocket League with the score line, the held first kickoff and the report title, BoostHub's icon set on the existing shortcuts at the start of an updated install; the desktop script and the installer's checks tried on test folders)*
- **Showmatches (1v1 challenges) look like ranked in Rocket League:** they ran through the game's old Kick Off look. The score line and kick-off card said "KICK OFF" and showed two club crests, sometimes a club that has nothing to do with it (when the pro plays in your club). The menu in Rocket League said "Kick Off", and the game's club cards came after every game. Now:
  - The score line shows the two players' names, "SHOWMATCH 1V1" and "RIVALS" or "NEMESIS" when there is a rivalry.
  - The menu says "Showmatch 1v1".
  - No club cards (the result is in the hub, as for ranked).
  - The first kickoff waits for you (ranked's setting "First kickoff waits for you" covers both).
  - The match report names the winner ("Radosin wins!"), although the report comes a moment after the showmatch has left the career.
- **Match report title in 1v1:** "Zen wins!" instead of "Zen win!".
- **The first kickoff now waits in short games too** (ranked and showmatches with 1 to 4 minutes): such a game is a 5-minute game whose clock is set to the shorter time. Counted from 5:00, it looked 4 minutes old at its first kickoff, and the kickoff was not held.
- **The controller works again when the hub comes back after a match:** the window came to the front, but the page in it had no focus until a mouse click, and the hub reads the controller only then. The match report and the menus reacted only to the mouse. Now the page gets the focus too.
- **Russian, Polish and Portuguese.** Three built-in language packs, picked in the game's settings under Language:
  - **Russian and Polish** for the whole game and BoostHub: 6,156 texts of RL Career Hub and 5,517 of BoostHub and its plugins.
  - **Portuguese (Brazil):** RL Career Hub has it already, so the pack translates BoostHub's 5,517 texts on top of it.
  - The packs were translated by machine with fixed terms per language (ranked, career, showmatch...). Rank names stay English. Every line keeps its `{placeholders}`, which a test checks.
  - Polish and Russian have more than two plural forms. Where the game offers only two ("1 day" / "{n} days"), the plural reads naturally for most numbers, not all.
  - Texts that BoostHub builds while it runs stay English.
  - `scripts/lang-texts.js` finds every translatable text (the menu's "Create language pack" missed the plugins' screens). `scripts/lang-merge.js` adds new translations to a pack.
- **A foolproof install.** Testers kept ending up in the plain game instead of BoostHub. Installs made before get the parts that run at BoostHub's start with the normal update, no new install needed:
  - **The "RL Career Hub" desktop icon starts BoostHub.** BoostHub does this at every start, because an RL Career Hub update may put the icon back. Only shortcuts to the RL Career Hub that BoostHub was installed from are changed, never another mod's copy. The plain game stays in the Start menu. Settings → Setup turns it off and puts the icon back.
  - **BoostHub's own icon** (the RLC BoostHub logo) on its shortcut and in the taskbar. Until now both looked exactly the same as RL Career Hub.
  - **"Run as administrator" on RL Career Hub:** `Install.bat` silently opened the plain game instead of installing. It now takes that tick off for your user and says so. When the tick is set for all users, it explains how to untick it. BoostHub also takes the tick off its own copy of the game, which otherwise could not start the installer for an RL Career Hub update.
  - **Documents in OneDrive:** a new install goes to `%LOCALAPPDATA%\RLC BoostHub` (next to RL Career Hub), so OneDrive does not upload the game copy and the saves. Installs that already exist stay where they are.
  - **A boot that fails says so** in a message box (what to do, where the repair file is) instead of opening the plain game as if nothing was wrong. This reaches existing installs with their next RL Career Hub update, since it is part of the game copy.

**slipz: Socials video thumbnails, ranked retries, more quick chat (pull request #2)** *(released in v0.2.0-beta.67; the plugin built here from the merged source, its self test 927; tests pass)*
- **Video thumbnails in Socials:** previews while a video uploads, Solo, Duo, Trio and Tutorial layouts, a Gameplay preset for player careers, titles in English and German. They show the real players, team logos and rank badges (the usual teammates of your last 5 and 10 matches, the most common lobby rank of the last five ranked games, each player's 3v3 rank on trio thumbnails), tournament line-ups including away matches. Older videos keep working.
- **Ranked:** "Leave match" and "Start again" no longer record a result by mistake, the queue recovers after a failed start, "Rocket League was closed or crashed" says what happened, and the world and region positions are on separate lines.
- **Offline quick chat:** the prompts and replies in English and German, a reply after a team-mate's epic save ("What a save!", "Nice one!"), the bots' "gg" at full time in a random order with human delays, and the scoreboard portrait refreshed less often (lighter on weak PCs).

**After beta.65** *(released in v0.2.0-beta.66; tests pass; the preset editor checked in the preview tool)*
- **Editor: MMR up to 3,000 in every mode** (was 2,400): the top of 2v2 is about 2,700 (Zen), so your own MMR can now go there and beyond.
- **Bot presets easier to understand** (testers kept asking whether a preset overrides the difficulty and what counts in ranked). Nothing changed in how the bots play, only the page:
  - The editor has a **Simple** view (the strength from your save or a fixed rank, stronger or weaker shown in rank divisions, steady or with chance, your team-mates' behaviour as one choice: give you room, balanced, play actively, as in the game, and quick chat) and an **Advanced** view with every setting as before.
  - **"In short":** the preset in plain words (strength, bot, how they play, your team-mates, chat), updated as you change it.
  - **"Where it applies":** career, tournaments and Kick Off take the whole preset; ranked takes the strength from your MMR and the difficulty, and the bot, how they play, team play and chat from the preset. The same card is on the overview, and each side there says what plays now.
- **No black window at the start:** `Start RLC BoostHub.bat` opens BoostHub through its shortcut; started from a console the game printed its log into a window that stayed open (a tester took a log line for an error).

**slipz's pull request #1: a ranked post-match screen, an animated scoreboard, quick-chat replies** *(released in v0.2.0-beta.66; the plugin built here from slipz's source, its self test 921; tests pass, two of them brought up to the new chat lines)*
- **Ranked post-match screen in Rocket League** ("Nexus"): result, stats, analysis and highlights tabs, the players with rank and MMR, "Next match" (the hub comes to the front with the search) and "Back to the hub", a side rail, Hide UI; it stays open while you are away (Rocket League's countdown no longer drops you into an empty private match). The match's goals, saves and assists come from one bot's observer (relay/timeline.py).
- **"Ivory Dark" broadcast scoreboard**, now the default: goal, overtime and match/series winner animations; a short pause before the next game of a series so they finish.
- **Bot quick chat:** reactions ("Nice shot!", "Thanks!") come a human moment later, calls ("Take the shot!", "I got it!") at once; in ranked now and then a bot spams "What a save!" (more in the lower ranks, rare at GC/SSL) and gets an annoyed answer.
- **Answer the bots:** after a compliment, a team-mate's goal, an epic save or at full time a prompt offers a reply on D-pad Up/Left or 1/2 (those keys do nothing else while it shows), and the bot answers back.
- **Your career name and picture** on Rocket League's scoreboard in offline matches; real rank emblems in in-game titles.
- **Ranked in the hub:** the world and region position under each player's MMR on the match screen, the winners' names as the match report's title, leaving a match by hand keeps Rocket League open for "Start again".
- **Hub:** the top bar centred and more compact (money and avatar always fit), team logos no longer clipped, no phantom "Major" card in the news, the news keep their scroll position; accented names (e.g. "Zamué") no longer stop a match on non-UTF-8 Windows.

**Co-op ranked: one strict flow for everyone** *(released in v0.2.0-beta.65; tests pass, the plugin's self test 919; the host's side checked in the game: matches in a row from the end screen and from free play, the lobby's restart held, no crash; the friends' side waits for a test with two PCs)*
- **No restart after a minute** (the owner and two friends): the bots' relays wrote their own process as `pid`, which the plugin's inbox reads as "for another game": every "bot started / loaded" was skipped, so the start waited a full minute while everyone played in the lobby, then reset the match. The relay's field is `relay` now.
- **Nobody is pushed into a new match after the end:** Rocket League's LAN lobby starts the next game by itself about a minute after the podium (seen in the game). Now (the owner's choice) everyone goes to their own free play after the end scene and 10 s of the scoreboard (the friends first, so the host's server never closes under them) and drives while the host searches; the next lobby opens straight from there (checked in the game, three matches in a row). Setting "After the co-op match": free play after 10, 20 or 30 s, or stay on the end screen (then the restart is held, as before). In free play "search again" is held on the scoreboard key (Touchpad/View or Tab): Square/X is the powerslide there.
- **Everyone sees the search and the opponents:** the friends' hubs come to the front with the same match screen as the host (the search's clock, the teams, the chance, the stakes, the countdown, the start's steps), as guests (no buttons that steer it, "hide" only).
- **Everyone is put into the game:** at the kickoff Rocket League comes to the front on every PC.
- **The end menu for everyone:** the friends' game now runs our menu in the co-op match too (it ran in offline matches only), and their end screen says who searches next ("Waiting for ikwy").
- **Search again from the game:** after a co-op match the host can hold to search again, as after a solo match; every hub comes to the front with the search, the game again at the kickoff. A friend on the end screen counts as ready (they were "still in a game"), and joins the next lobby straight from there.
- **A friend no longer shows "in a match" for ever:** a late message of a finished match made a new one on their side; finished matches are remembered now.
- **The other lobby (Rocket League's LAN match) for the whole game** (the way it worked for champ): the setting stays off by default; switched on by the host, every co-op match opens its lobby that way, ranked, career matches and tournaments alike. From the end screen the host first leaves the finished match (the LAN match is made from the menu).
- **Animated titles in co-op:** everybody's title (the hub's, not Rocket League's) is held on every player's screen, effects included: the host's "heartbeat" now animates for the friends too (they saw his Rocket League title before). Each player's look and effect travel with the join and the host's titles.
- **A crash on the end screen fixed:** a menu font that had not loaded closed Rocket League (found in the crash dump: text measured with a missing font); every font has a fallback now.

**After beta.64** *(released in v0.2.0-beta.65; tests pass)*
- **Ranked rewards:** the Top 10 row said "Top 100" with a "100" badge; it reads "Top 10" with a "10" now.
- **slipz in the crew** as a Developer: a real player in every career, "slipz | Developer" in Rocket League.
- **Ranked history shows the MMR you played at** (slipz: "must have"): each recent game has your MMR after it, "Placement" while you are placing.
- **The peak as a rank** (slipz): wherever a peak MMR shows, its rank and division come with it ("1,550 · Grand Champion I · Div II").
- **Ranked: the season of December 2026 ends on 14 December 2026, as Rocket League's did** (slipz; the owner: only for 2026): the season running then ends on the 14th instead of on 1 January 2027, the one starting then runs to the next usual date. Every other season keeps the usual dates (with 4 a year 1 January, April, July, October).
- **Settings by topic** (slipz: "they defo need some sections separation"): BoostHub, Rocket League & bots, Your career, Team & club, Tournaments & world, Ranked & social, each with a line of what is in it; a row on top jumps to a topic, and each plugin is one row that opens (closed at first, a search opens what it finds).
- **Team logos in Rocket League** (slipz: "buggy logos"): 95 teams have an SVG logo, which our plugin cannot read, so their tag showed instead ("M8" for Gentle Mates). The hub now draws each SVG logo once into a PNG for the scoreboard. And every logo keeps its own proportions there (a wide one was squeezed into the square).
- **Y: emoji look the same on every PC** (slipz): Y uses the Twemoji emoji font (Mozilla's Twemoji font, CC BY 4.0 / Apache 2.0, see THIRD_PARTY_NOTICES) for emoji only; Windows drew some emoji flat or not at all.
- **On the bench, no "GGs, you were the better side"** (slipz): after a series you sat out, the other side does not talk to you about it (no reactions, no cold words from team-mates, no fan anger aimed at you).
- **Y: an account keeps its name in its answers** (slipz): "RL Ranked Watch" with its checkmark posted, its answer came as plain "rlrankedwatch"; answers now carry the account's name and checkmark.
- **Co-op party: "Rocket League is closed" when it was open** (the owner, with a new friend): the party only asked our plugin in the friend's game, so a game started by hand (with anti-cheat, BakkesMod cannot load) read as closed. Now it says "Rocket League runs without BoostHub's plugin: close it and open it from the hub".
- **Editor → Ranked:** the rank stands above its slider (it wrapped word by word in the narrow card) and is named in German too ("Platin", "Diamant").

**Fixes from the first round of beta.62 tests** *(released in v0.2.0-beta.64; tests pass, the plugin's self test 890; the menu pictures checked in the preview tool; in Rocket League it waits for the next test)*
- **Our menu in Rocket League with a PlayStation controller:** the menu read the controller through XInput, which sees only Xbox controllers. It now takes the buttons Rocket League gives its own menus, so every controller Rocket League knows works (Cross, Circle, Options, the D-pad, L1/R1, L2/R2), XInput only where they do not come.
- **Only our menu on the screen** (checked in the game, an exhibition match): Rocket League's pause menu and end-of-match menu are taken off its menu stack as soon as they come, so ours is alone (before, Rocket League's showed through and it was unclear where to press). The pause stays; Resume (Escape, B, Start, a click) goes straight back into the match without Rocket League's pause coming back; "Settings" puts Rocket League's pause menu back (its "Settings" leads on) and ours returns when you are back from it. A click reaches our menu through Rocket League's input too, the end screen closes when a new match begins (it stayed over the next team selection), and ours draws its own mouse pointer.
- **"Resume" left Rocket League's pause menu on the screen:** ours remembered the menu it opened over as the main menu ("RootMenuMovie") instead of the pause menu ("MidGameMenuMovie"), so it closed the wrong one. It now takes the pause menu, and when Rocket League's pause menu is still on top after resuming, it closes it the way Escape does. The pause box covers Rocket League's own fully (it shone through).
- **The end screen:** the shot map is gone (it stayed empty); the heatmap has the whole width. The goals of the highlights now come from the score itself (a goal for every goal a player has more), with the right minute: the game's stat events stamped every mark with the match's length.
- **Animated titles did not move in Rocket League:** the titles plugin read your own title through a function the game does not have where it looked (league.js's matchTitleLines is an export, not a top-level function), so it found no title and sent no effect. It now reads the engine's export (with your pick in it). The same fix gives co-op matches their titles.
- **Resume by a click (or A / Enter) in a hub match** brought Rocket League's pause menu back: it still counted its taken-away menu as open. It now resumes the way Rocket League does (Escape, when Rocket League is in front); Escape, Start and B reach it themselves. Checked in a Kick Off match.
- **Ranked season titles** (testers): a pro and the user could both be "#1" of a mode (the pros' places were counted on the ladder without the user); now the user's place counts. And a **TOP 10** title between #1 and the top 100 (white, glowing).
- **Animated titles:** the hub now says in its log why your title has no effect in a match ("your title … has no effect"), e.g. in Kick Off, where you play a pro with his own title.
- **The bots were dumb at "Professional"** (the owner: "yesterday they dribbled and shot, now they are dumb", kickoffs lost). The new shaping of weaker bots like people (later reactions, a wandering touch, late kickoffs) took every bot below Champion, and the career's "Professional" bots stand for Platinum to Diamond on that scale: every bot of the owner's matches was shaped (rank 11 to 14 in the relay's files). It now only shapes bots up to Gold III; from Platinum up a bot plays as it did in beta.61. And in a kickoff the bot plays its own kickoff (only the late start stays, up to Gold).
- **Co-op: the bots never came** (testers' logs: "the lobby is no running match for RLBot after 30s (phase none)"). Beta.61 waited for a game packet before sending the bots, but RLBot sends none to a connection before it started a match itself, so the wait could never end. The co-op bot script now starts RLBot's server reading its output, waits until RLBot has found the lobby's map, and sends the bots on exactly that map (it always said Stadium_P: on another arena RLBot would load a new map over the lobby, champ's old "connection lost"). Checked in the game: a bot came into a running co-op lobby, the lobby stayed. And the kickoff no longer waits on RLBot: it paused the game for its bots right after the hub's kickoff (the clock stood about 4 s); the hub waits for the bots itself, so RLBot's pause is off, and a pause right after the start ends at once. Measured with the hub's own steps: the bot in 2 s after the lobby opened, the clock running at the first touch after the countdown, as in Rocket League.
- **A calmer header:** the held buttons show their key in its ring and a small icon (no "HOLD Navigation" / "PRESS Social" words), Rocket League's state is a small round button with a dot (what happens in a card on hover), and your party's pictures sit a little to the side behind your own picture, which stays the menu button.
- **Bots' quick chat in their team's colour** (testers): BakkesMod's chat line reached Rocket League's chat as a line of team 0, so every bot line was blue, orange bots and team-mates alike. The line now gets its bot's team before the chat shows it (GFxData_Chat_TA.OnChatMessage, checked in the game).
- **The D-pad is always yours** (quick chat on the controller): the hub's plugin put tactics and kickoff calls on it; ours gives it back in every mode, and a career button can no longer go on it. The keyboard's 1-4 stay as the setting says.
- **Titles flickered when the scoreboard opened** (testers): Rocket League put the title equipped in Rocket League back, so the hub's title and the equipped one took turns, in the equipped one's colour. Our plugin now holds every player's hub title in Rocket League's rows, with its colour (setting "Keep the titles in the game", on).
- **Several world titles** read "2-Time World Champion", "3-Time World Champion" … as in Rocket League (its own titles and colours), not "2x RLCS World Champion".
- **Settings in English showed German group names** (testers): every plugin has a name in each language now ("title" in plugin.json), shown on the settings and plugins pages; the search finds both.
- **The numpad for tactics and kickoff calls** (testers): with "My own keys" the four career buttons can go on the number pad (0-9, + − × ÷), so the D-pad and 1-4 keep quick chat.
- **Bots:** the relay writes how fast the game reaches each bot and the bot answers (game states, game ticks and the bot's inputs a second) 20 seconds into a match and every minute, so a "dumb bot today" shows whether the game ran slow.

**Rocket League's state in the header** *(released in v0.2.0-beta.64; tests pass; found by the owner's local test of beta.62)*
- A chip top right, before the date (keep-rl-open 0.5.0): grey "Rocket League closed" (a click opens it the way every match needs it), gold and pulsing while it starts and waits for BakkesMod, green "Rocket League ready" once our BakkesMod plugin answers (menu, free play, training, replay), red in a match. Our plugin's heartbeat says "ready"; the process list is asked only while it does not, without blocking the hub.
- Fixed on the way: when the hub opened Rocket League by itself, "Rocket League is open. Waiting for BakkesMod and the career plugin..." stayed in the hub's match status bar for good, with a Cancel button that closes Rocket League. Those steps now go to the chip and the log.

**Co-op career: a career for every player of the team** *(released in v0.2.0-beta.64; tests pass; the calendar, the party in the header and the party coming back checked with two hubs on one PC; a friend's free play training checked between two hubs in the tests, in Rocket League it waits for BakkesMod's update)*
- **The calendar is the party's:** you advance the days, but not past a friend who is busy. A friend online in your career party is ready, training (free play), in a match, or "not ready yet" (a button in their Co-op tab). Your Advance, "To next event" and "simulate to" wait for them: you see whom it waits for with **Continue anyway**, they get "ikwy wants to go on" with **Ready**. Simulating to a date waits and goes on by itself once everyone is ready. Offline friends never hold the calendar. Setting: Co-op → "The calendar waits for the party" (on).
- **Every player trains themselves:** a friend's free play in their own Rocket League counts as training for their player in your career, by the same rules as yours (5-minute blocks with the ball, the touches, the daily limit, your XP setting), with the game's own numbers for their rating, never lowering their potential. They see "+30 XP for your player in ikwy's career" in Rocket League and their training of the day in their Co-op tab. While in a career party their free play counts there, not in a career of their own.
- **Your party in the header:** next to your own picture, top right, the pictures of your party (each hub sends its own, 64 px), with a ring for ready (green), training (blue), in a match (red) or not ready (gold); a click opens the Co-op tab.

**Co-op: the career's matches together** *(released in v0.2.0-beta.64; tests pass; the hook points checked in the real game; a live match waits for two PCs with a working BakkesMod)*
- When you play a career match and friends of your party are players of your club, the match is played in Rocket League together, like ranked together: your game hosts, your friends join through the hub's link, your PC runs the bots. It counts through the game's own result path, exactly as a match the game tracked itself: the stats of everyone, the series, the standings, the next game.
- **The line-up:** the party's friends always play for the club (you first, then your friends, then the club's best of the rest).
- **Before the start** their Rocket League opens by itself (a career party does not open it when they join). Your match screen says whom it waits for. Whoever is not ready after three minutes plays that game as a bot; nobody ready at all: the game starts the match as usual.
- **A series** stays together: the next game starts the same way (the game's own would have started it without your friends).
- **The career game's arena** for each game, and its length.
- **Your friends** get a notice when you start, and the result with the series ("Series 2:1, best of 5"); their path in your career updates at once.
- **Something goes wrong** (the start fails, Rocket League closes, no result): the game's own "interrupted" path, nothing is recorded, play the match again. Calling the match off in the game stops the co-op match too.
- Ranked keeps to its own matches: a career match together never moves anyone's ranked MMR. And ranked's party of the day no longer ends the career party at midnight (it used to close it through the co-op plugin after the first match day); inviting a career-party friend to ranked takes them in at once.
- Setting: Co-op → "Play the career's matches together with the party" (on). The party card says what happens at the next match.
- **Friends at other clubs, as rivals:** in the Co-op tab you choose the club each friend's player plays for in your career (yours, or any club of your league; a free move on the same contract, at any time). When your club meets theirs, they play against you in Rocket League, on orange, and the result counts for both clubs; their own screen shows it from their side (their score first, their series). Our BakkesMod plugin keeps such a friend on orange (they pick it themselves in the team menu; the host only moves the other humans to blue).
- **Safe with older hubs:** a friend whose hub cannot play career matches together yet (it says what it can when it comes online) is not pulled into one: their player plays as the game's bot until they update.
- **The career party comes back:** who was in your career's party is in it again by themselves next time, as soon as you both are online and the career is open (after your restart, theirs, or a new day of playing), without an invite to click. Leaving the party on purpose, or being sent out, ends that.
- **A friend's player is a person's, not the AI's:** the game's AI no longer sells them, lets them leave on a free when their contract ends (it renews for a season, as for your own player), cuts them from a squad that is too big, retires them, or gives them AI morale drama and transfer requests. Everything else stays as for any player: they age, develop, are paid and picked as before. Done the way the game guards its own player (its "user" checks), only inside those AI steps and never left behind.

**Co-op: the friend's lag** *(released in v0.2.0-beta.64; tests pass; a co-op match over the internet waits for a live test)*
- The direct link between the two hubs (every game packet of a co-op match, 120 a second each way) now runs in a thread of its own. Before, it shared the hub's main process with everything else: a career save, a status read or a window call held every packet back for that long, and the friend (whose game is not the server) stuttered while the host played at 0 ping (champ, 18 Dec). Measured with the main process busy 150 ms every second: the round trip of the slowest packets went from 150 ms down to 2 ms. If the thread cannot start, the link runs in the main process as before.
- The link writes one line to the log every 30 s while a match runs: the round trip, the game packets per second each way, and the stutters (pauses over 120 ms) with the longest. A tester's log now says whether the lag is the internet path or the hub.

**Community bots for the middle ranks** *(released in v0.2.0-beta.64; tests pass; checked live 18 Dec: an RLBot match of Kamael and Necto against Stick and a Psyonix All-Star, all three community bots drove, scored and boosted)*
- The RLBot community's bots now play the middle ranks, between Rocket League's own bots (low) and the game's Nexto and Ripple (high). **Stick** (about Gold I to Platinum I, 1v1 only, by Marvin, MIT), **Kamael** (about Platinum I to Diamond II, by Impossibum) and **Necto** (about Diamond I to Diamond III, by Rolv, Soren and contributors, CC BY-NC-SA). The ranks are estimates.
- Bots page → **Community bots**: install or remove each one. A bot is downloaded only then, onto this PC, from its source at a fixed commit (RLBotPack, NectoFamily); Kamael's Python packages (numba, scipy) go into a folder of its own with pip. Nothing of theirs ships with BoostHub; the card shows who made each bot and its licence.
- In a match a player whose strength stands for one of those ranks plays as an installed bot that fits the rank and the match size, always the same bot for the same player. Rocket League's own bots keep the ranks below their setting. Setting: Bots → "Community bots for the middle ranks" (on; with none installed nothing changes).
- **RLBot v4 bots on RLBot v5:** Stick and Kamael are v4 bots. Our bridge (bot-tuning/v4) gives them v4's names and data (the game packet, field info, ball prediction at v4's 60 a second, the match settings, StandaloneBot, matchcomms) made from v5's, and sends their controls on. Necto (already v5) starts through a small launcher that uses the torch and rlgym_compat the game installed for Nexto.
- Two things the live check found and fixed: RLBotServer runs a bot's command through cmd, which split a command that began with a quoted path holding spaces ("RL Career Hub"): the bots' start files now start with `.\\python.exe` from the Python's folder, as the game's own bots do. And bots hang values of their own on the game data (Kamael does, v4 allowed it): the bridge's data objects allow that.
- Not yet: Botimus Prime and Bumblebee (their RLUtilities is built for Python 3.11, the hub has 3.12), ReliefBot and Wildfire (Java, a port of their own), Seer (in RLBot's 938 MB bot pack only), Diablo (removed by its author, its repository is gone).

**Rocket League's own bots for the lower ranks** *(released in v0.2.0-beta.64; tests pass; in a match it waits for an in-game test)*
- New setting (Bots, and in the career setup): **Rocket League's own bots for the lower ranks** (off, below Gold, below Platinum, below Diamond). A bot whose strength stands for a rank below the chosen one plays as one of the game's own bots, by its rank: Bronze I-II Beginner, Bronze III-Silver II Rookie, Silver III-Gold II Pro, above that All-Star (an estimate). RLBot v5 spawns them itself; the game's match starter and the co-op starter both take them. They drive the game's own cars (no club kit) and write nothing in the chat (bot-tuning 0.4.4).
- Looked at for the middle ranks (the owner's list: Necto, Seer, Botimus Prime, Kamael, ReliefBot, Bumblebee, Diablo, Wildfire, Stick): for RLBot v5, which the hub uses, only Necto and Seer exist (in the official v5 botpack, CC BY-NC-SA: non-commercial). Botimus, Bumblebee, Kamael, ReliefBot and Wildfire are RLBot v4 bots and would need porting; Stick and Diablo are in neither pack. Not used yet.

**Training: arenas and workshop maps** *(released in v0.2.0-beta.64; tests pass; the Training Center checked in the hub; loading a workshop map waits for an in-game test)*
- Free play now starts in the arena you pick (DFH Stadium, Mannfield at night, Champions Field, Neo Tokyo, AquaDome, Forbidden Temple, Starbase ARC and more), right beside "Start free play".
- **Workshop maps** in the Training Center: the community's obstacle courses, ring and dribble maps you downloaded yourself (.udk / .upk, also in sub-folders) are listed with "Load"; your Steam workshop subscriptions are found by themselves, any other folder is set in Settings → Training. Our BakkesMod plugin loads the map into the open Rocket League (BakkesMod's load_workshop; if that does not answer within 6 s, the engine's own start), free play counts there as everywhere. We ship no map files (training 0.2.4).
- The plugin link's command list now has every command the hub sends (title effects, next match, game menu, workshop): before, the title effects' command would have been refused.

**Career setup: step by step, with your own team** *(released in v0.2.0-beta.64; tests pass; checked in the hub: the steps, an own team made and picked, a career started with the settings)*
- A new plugin, **Career setup**, leads through the game's new-career screens: a step bar at the top (Mode, World, Team, Start; a click goes back), and on the club step **"Your own team"**: a name, a tag, two colours and your players with their strength. In a player career your three friends, you join as the fourth; in a manager career three and a sub. The team is saved as an org of "My world" (World plus) and picked at once.
- On the start step, above the start button: **Career settings** with the most important choices at once: money (normal or easy), **start money** (none, 25,000, 100,000 or 250,000 once), the roster lock of the first season, the match length and the weaker bots (like people, or as before). The season calendar is the tournaments plugin's field in the same form. Beside it the line "Opponents here play about like Diamond I to Champion I" for the difficulty picked (bot-tuning's estimate).
- The choices go to the plugins that own them when the game makes the career (tournaments, career settings, bot tuning), once; everything can be changed later in the settings. A career made without the setup changes nothing.

**Bots: what each difficulty means, and weaker bots that play like people** *(released in v0.2.0-beta.64; tests pass (JS and the relay's Python, 69); how the shaped bots feel waits for a test in the game, with Ghost)*
- Settings → Bot presets → **Bots & ranks** has a new card "What the difficulty means": for each difficulty the rank your league's opponents play like (from the weaker ones to the best, the typical one with its rank emblem), and which difficulty you play now. It shows what testers asked about: Beginner plays about like Gold II, Professional like Platinum II to Diamond III, Ultimate like Champion III to Grand Champion III (estimates on the bot scale). For a lower rank, a bot preset with a fixed rank (Bronze, Silver) is the way.
- **Weaker bots play like weaker people** (Ghost: at the lowest level the bots were either dumb or still better than him): below Champion our relay shapes each bot's controls like a player of its rank instead of pausing and freezing it. It reacts a little later (about 280 ms at Bronze, 90 ms at Diamond), does not go up for balls higher than its rank does (Gold: about 500 uu), its steering wanders in the last moment before a touch, it lets go of the boost now and then at top speed far from the ball, it recovers more slowly after landing and starts the kickoff later. Where it drives and what it wants stays the bot's, so it still rotates and defends sensibly. The bot's strength is lifted a little for it (5 steps at Bronze, less higher up; hidden setting "humanLift"), and our own pauses stay off. Setting: Bot presets → "Weaker bots play like people" (on; bot-tuning 0.4.3).

**Animated titles in Rocket League, earned by challenges** *(released in v0.2.0-beta.64; tests pass, the plugin's self test 855; the Objectives group checked in the hub; in the game it waits for an in-game test)*
- Nine **title challenges**, in the game's own Objectives page as one more group ("Title challenges", beside Season-long and the events), each row like the others with its progress; the reward of each is a title, shown in its effect: Heartbeat (5 ranked wins in a row), On Fire (a hat-trick in one match in Rocket League), Ice Cold (3 wins without conceding), High Voltage (3 overtime wins), Glitch in the Matrix (a comeback from two goals down), Out of the Void (a ranked win worth +15 MMR or more), The Chronicler (50 matches with the hub), Eternal (Grand Champion in ranked, or a Major or World title in a career) and Spectrum (all the others). Only matches the hub started count.
- The reward is an ordinary **earned title**: the game's notice when it comes, then in Garage → Title → Earned like every other earned title, picked the same way. The effect comes with it: shown, it moves in the hub and **in Rocket League itself**: our BakkesMod plugin writes the effect's frame (text, colour, glow) into the game's own title row about 30 times a second (the HUD's player rows, GFxDataStore_X.SetStringValue / SetIntValue, found by name). Glitch breaks the letters in short bursts, Fire burns red to yellow, Frost and Void breathe, Electric flashes, Eternal shimmers gold, Spectrum runs through every colour, The Chronicler types itself. Ten failed writes turn it off for that match.
- The challenges are yours across careers: every career you open gets the titles you have earned. The record is signed (HMAC with a key of this PC): unlocks written into the data file by hand do not count and the record starts over. Your own titles may wear the effects you earned (Own titles). Setting: Titles → "Title effects in the game" (titles 0.3.x).

**Our own menu in Rocket League** *(released in v0.2.0-beta.64; the plugin's self test 826, the drawing checked with the preview tool (docs/plans/ingame-menu/); the game's side waits for an in-game test: BakkesMod does not know Rocket League's 2026-12-18 build yet)*
- Two screens in one look (dark glass, gold light on the corners and on what is in focus, the teams' colours), after the owner's reference pictures. **The pause** is one glass box in the middle, exactly where Rocket League's own pause box is: it covers that box and nothing else, the match stays in sight around it. A gold pause sign, "Game paused", the match's name with score and clock, and rows with an icon, a title and a line under it: **Resume**, **Settings** (Rocket League's), **Match stats** (the scoreboard of every player in the same box, B goes back) and **Forfeit** (held, only while behind and when the match allows it). **After the match** the big screen, laid over the match like the pause (only a light shade, the match stays in sight): "FULL TIME" in the winner's colour with who won and the result (with the MMR change after a ranked match), the actions on the left (**Next match** in ranked, **Back to the hub**, **Settings**; no player card of our own, Rocket League shows its own), and on the right a panel with the score as two team tabs and four pages with LB / RB: **Result** (both teams, every player, the MVP, the team totals), **Stats** (a player's score, goals, assists, saves, shots and shooting, each with their share of the team's, beside the teams side by side), **Analysis** (a player's heatmap with the time in each third, and **where their shots went on the goal**: goals in gold, the other shots in white) and **Highlights** (every goal on a timeline and in a list with the time, the scorer and the score after it). **Stats and Analysis are per player:** every player of the match as a chip at the top, LT / RT (or the arrow keys, or a click) picks one, you first; under them that player's match as tiles: kilometres driven, average speed, boost used, time in the air. Every car of the match is sampled for it (5 times a second, as the user's own report). Controller (A, B / Start, LB / RB, the stick), keyboard (arrows, Enter, Escape, Q / E) and mouse.
- Rocket League's own pause menu stays under ours and gets no buttons while ours shows (the game's GFxMoviePlayer.FilterButtonInput). "Settings" lets Rocket League's menu lead to its settings and opens ours again once its menu stack is back at the pause; the settings menu's name is learned the first time and opened directly after that. "Resume" closes Rocket League's pause the way its own "Resume" does (the menu stack, then the pause), with the Escape key as the last way.
- After a ranked match "Search again" queues the same mode from the menu; the search, the match found and the start show in the menu. The shots come from the game's own stat events (PRI_TA.EventStatEvent) with the ball's place at that moment.
- The game's classes are reached by name through their own reflection (bakkesmod/src/uobj.h: the class chain, the function and property names; no addresses of one build); every read is guarded, so a stale pointer gives "nothing", not a crash. Names from the Rocket League SDK of 2026-12-15 (Season 25).
- `bakkesmod/tools/menu_preview.cpp` draws the menu without the game (the same drawing code) into pictures. Setting: Car Presets → "Our own menu in Rocket League" (car presets 0.4.24).

**Roster lock in a career's first season** *(released in v0.2.0-beta.64; tests pass)*
- SUITRIC's idea: a new career starts with the rosters as they are. The game also opened its transfer window before the season's first event; in a career's first season that window now stays shut, and the first one opens after the first split's Major, as in every later season. Settings → This career → "Roster lock in the first season" (off by default: each player switches it on for themselves; career settings 0.2.4).

**Titles in co-op** *(released in v0.2.0-beta.64; tests pass; how the game's plugin picks the file up mid-match waits for an in-game test)*
- In a co-op match everybody sees everybody's title: the host's game shows the host's career titles (the host, the bots who are career players) and each friend's own title under the friend's name; each friend's game gets the same lines from the host (the host under its name) plus the friend's own title over its own car. The lines go over the co-op link with the match (sent again when a friend joins), and each side writes the game's titles file. Before, co-op matches wrote no titles at all (coop 0.4.6).

**Search again from inside Rocket League** *(released in v0.2.0-beta.64; tests pass, the plugin's self test 784; the notice and the key wait for an in-game test)*
- After a ranked match in Rocket League our BakkesMod plugin shows your result under the scoreboard: win or loss, the score, the MMR change and your rank (or the placement). **Hold Square (X) or F** and the hub queues the same mode again: the search, the match found (with the opponents) and the start show in the game too, and the next match loads in the open game. No window switch between matches.
- While that offer shows (2 minutes) or a search from it runs, the hub stays behind the game after the series instead of coming to the front (keep-rl-open 0.4.1). Queuing in the hub, starting any match or leaving the search takes the notice away. A hold the hub cannot serve (a party, the daily limit ...) shows "Could not search: more in the hub". Co-op matches keep the hub's way.
- Setting: Ranked → Playing → "Next match from Rocket League" (ranked 0.5.25).

**Honest drill board** *(released in v0.2.0-beta.64; tests pass; the hook points are found in the hub, the drill itself waits for an in-game test)*
- Your team-mates' times on the drill board now match how strong they play in your matches. The game timed them by career rating, which was flat: a mate who played like Platinum in matches still beat your drill times. Now each mate's match strength (the game's bot strength on your difficulty) gives the rank he plays like (bot-tuning's estimate), and that rank gives his drill pace: close to the pros at the top, about 2.6-3x their time in Platinum, about 6x in Bronze. The game's own drill code still runs the times (mess-ups, the spread between runs); only the rating it reads changes, and only while the board is built. Nothing in the career changes. Setting: Training -> "Team-mates' drill times as in matches" (training 0.2.3).
- Training Center polish: the Teamplay card has a stadium behind its kickoff diagram like the other cards; the week card is titled by its training week; "New week tomorrow" instead of "in 1 days"; quotes as each language writes them; "Weekly Objectives"; the free play line no longer says "Load a player career" in the first seconds after a career loads (the reason is read when the page draws).

**Own titles with effects** *(released in v0.2.0-beta.64; tests pass; the effects checked in the hub)*
- Your own titles (Garage → Title → own titles) get an effect: Pulse, Chrome, Glitch, Frost, Fire, Electric, Void or Eternal: animated lettering wherever the hub shows the title (the title picker, its name plate). In Rocket League itself a title shows in its colour (the game's titles cannot move). Effects stop for players who asked their system for less motion (titles 0.3.7).

**Car designs from a code** *(released in v0.2.0-beta.64; tests pass)*
- Car Presets → Preset → **Paste a code**: a design code from BakkesMod's car designer, a friend or a design site becomes a car of yours (body, decal, wheels, boost … with their paints and the team colours; orange keeps only what differs). Parts the game does not know stay as your own car has them.
- **Browse designs on Modify** opens modifyapp.com in your own browser: "Copy code" there, paste it here. Their pictures are not shown in the hub: the site's terms do not allow it without their permission (docs/research/car-designs-and-maps.md) (car presets 0.4.23).

**Creator cups, and three players plus a sub per club** *(released in v0.2.0-beta.64; tests pass; from SUITRIC's list)*
- **Creator cups** in the season calendar: a small online 2v2 cup and a 1v1 showdown, each hosted by a content creator of the career's own creator roster, another one every season ("{host} 2v2 Cup", "{host} 1v1 Showdown"), open sign-up. One of them is in every season's plan (tournaments).
- **Three players and a sub:** a new career's clubs start with at most four players; the extra ones (some clubs had 6 and more) become free agents, the weakest first (world-plus).

**Match report after every match, with a heatmap** *(released in v0.2.0-beta.64; tests and self test pass; the screen checked in the hub with an example, the in-game part waits for BakkesMod's update)*
- New built-in plugin **Match report**: after every match played in Rocket League (career, ranked, co-op, Kick Off) the hub shows the result big, your heatmap on the field (your goal at the bottom, like a football heatmap: cold to hot where your car was), your numbers (average speed in km/h, supersonic, in the air, average boost, time in defence / midfield / attack) and both teams' scoreboard with the MVP. Setting: open it by itself or only a notice with "View".
- Our BakkesMod plugin samples your car every 0.2 s of a running round (not between rounds, not in replays) and sends the report at full time (car presets 0.4.22).

**Rocket League starts with the hub and stays open; another team size without a restart** *(released in v0.2.0-beta.64; tests pass; not yet checked in the game: Rocket League's update of 2026-12-18 keeps BakkesMod out until BakkesMod has its update)*
- **Start Rocket League with the hub** (Keep RL Open, on by default): as soon as the hub is up it opens Rocket League the way every match needs it (signed in through Epic, RLBot's link, no anti-cheat, BakkesMod in it) and keeps it open; the hub comes back to the front. The first match, a drill or a co-op lobby then starts in it without the launch. A Rocket League that was started for RLBot before (a hub restart while the game stays open) is used as it is; one started by hand is left alone. Only with the community bots installed and BakkesMod set up (keep-rl-open 0.4.0).
- **Another team size without a restart:** a 2v2 after a 3v3 no longer closes and reopens Rocket League; the open game goes back to its menu and the new match starts in it. Only if that fails, the restart as before (hidden setting "sizeRestart" for the old way).
- The map of every place the game starts and closes Rocket League is in docs/plans/rl-launch-map.md.

**After a Rocket League update the hub says so, and the free play panel is new** *(released in v0.2.0-beta.64; tests pass; Rocket League updated on 2026-12-18 to CL-537503, BakkesMod 231 knows CL-537469)*
- When Rocket League is newer than BakkesMod knows, the hub says it once per version: BakkesMod needs its own update first, until then matches from the hub do not start properly (setup 0.2.3). The check reads BakkesMod's list for the player's platform: Epic versions have their own list, so an Epic install was always compared with Steam's numbers before (the setup page warned for everyone on Epic).
- The free play panel in the game: one quiet panel with the block's time big, the ball touches on the right, a bar and the day's XP, instead of three loose lines of text (car presets).

**Co-op: invites in a moment, and the party where you look for it** *(released in v0.2.0-beta.64; tests pass)*
- Party invites, answers and the party's state now also go over the direct link between the two hubs when it is up: they arrive in a moment instead of after the relays' seconds to minutes (ikwy and champ: "3 minutes to invite"). The relays still carry every message; the second copy is dropped (co-op 0.4.5).
- Ranked's "Queue with friends" bar shows the co-op party you are in (who, what the host does, leave) and the career co-op party you host. Before, it showed nobody while you were in a party (ranked).

**Co-op: the bots never replace the lobby** *(released in v0.2.0-beta.61; from ikwy and champ's next try: in the match for a moment, then "Connection to the game lost (Error 42)")*
- RLBot did not yet see the 4-second-old lobby as a running match, so instead of adding its bots it loaded a new map of its own: the lobby was gone and the friend thrown out. The bots now wait until RLBot sees the lobby as a running match (up to 30 s) and never start one over it; if it never does, the start gives up with that reason instead of kicking everyone (co-op 0.4.4).

**Co-op: the frozen match, the shaky link, a party that lost its friend; a backup lobby; the daily limits in the editor** *(released in v0.2.0-beta.60; tests pass; from ikwy and champ's evening: logs of both sides, then checked with two Rocket Leagues on one PC)*
- **The frozen match:** two pauses kept it still. Our lobby pause (beta.58) could stay on, so it is gone again (the match begins with everyone anyway: 0:0, full clock, a fresh kickoff). And RLBot pauses the game while its bots load and in the co-op lobby never let go: the bots stood at kickoff. The start now ends any pause, and a paused game no longer counts as running (it stood at 4:59 and did). **Checked live like a normal match:** the co-op lobby, three bots brought the hub's way, the hub's start: the bots play, the clock runs, the bots' chat shows; the same through the backup lobby below.
- **The shaky link:** every state of the other side punched all its addresses again, so a friend with IPv4 and IPv6 heard the host on both and swapped paths every few seconds (dozens of "now via" a minute, game packets lost). Now punching stops once linked, the friend moves to the other path only after 4 s of silence on its own, and game data comes in on any path the peer has proven.
- **A party that lost its friend:** the sync when the other side comes online sent "closed" to someone who had just said yes (the host saw them in the party, they saw no party). Now only after a real absence (15 s) and never during an open invite.
- **Backup for "Password does not match":** Rocket League's log showed it: the host's game checks the password in its own settings, not the one in our lobby command; a host whose game keeps a private match password of its own (champ: a new random one each time) turns everyone away. A new co-op setting (off by default, for the host) opens the lobby the way Rocket League's own LAN menu does, with the match's password. Checked with two games: a wrong password gets "Password does not match", the right one joins. Bots in such a lobby are not checked yet.
- **Daily limits:** party invites per day is a setting now (Ranked → Playing, 1 to 30; co-op friends never count), and both it and the quick sims per day are in the editor's Ranked card. Quick sims at 0 now means none (it was read as 5) (ranked).

**Co-op: a failed join brings Rocket League's own words into the log** *(released in v0.2.0-beta.59; checked on one PC: a second Rocket League joined the host's lobby with our password, no team menu, the host's game logged the login it allowed)*
- When a friend cannot join, both hubs copy Rocket League's own lines about it (the login request and its options, the host's login check, failures) from Launch.log into their log (co-op 0.4.2). "Password does not match" so far left no trace in our logs; the next report shows what the game checked.

**Ghost | Tester joins the crew** *(released in v0.2.0-beta.59; tests pass)*
- Ghost is a tester now (crew 0.3.9). Thanks for testing!

**Co-op: straight into the match, it starts when everyone is in** *(released in v0.2.0-beta.58; checked live on the host: no team menu, the lobby stands at kickoff with the clock at 5:00, the start lets it go; the friend's side runs the same command, not yet played with two PCs)*
- No "Choose team" menu any more: the host and the friends are put on blue at once (the game's own team command, as clicking the team does), like Rocket League's ranked puts you in your team. Only until your first car, so a demolition or a goal never touches it.
- The lobby waits for everyone: until all friends and bots are in, the match stands still at a kickoff (the game's own pause, the clock does not run, nobody drives around alone). Then 0:0, the full clock and a normal kickoff. A lobby on hold is never left paused (start, stop, failure end it) (car presets 0.4.20).

**Co-op: Wingzxyy's list (orange team, a stuck queue, your own MMR, the bots' chat, forfeits)** *(released in v0.2.0-beta.58; tests pass; the in-game parts are built and self-tested, not yet played with two PCs)*
- **Joining orange:** the host's plugin moved the friend to blue, but their car stayed an orange car (the bots passed to them, the team chat went to orange). The car now respawns on blue right after the move, like leaving and joining blue by hand (car presets 0.4.19).
- **A stuck queue after a restart:** a hub closed while queuing with a co-op friend came back with the friend still in its ranked party, the friend saw nothing and every search failed. Now the friend leaves the party with the restart (invite again, like a Rocket League party after a game restart), and two hubs sort out a party that only one of them remembers as soon as they see each other online (ranked 0.5.23, co-op 0.4.1).
- **Your own MMR:** a co-op ranked game in a friend's party now counts in your own save too (your MMR against the match's sides as the host saw them), once per match.
- **The bots' chat for everyone:** the host's game sends each bot line to the friends' games as well (team lines only to that team), at most one line in 0.6 s (a burst made the friends' game stutter).
- **Forfeits in co-op:** the opponents may give up in a co-op ranked match too, as in every solo ranked match (they never did: 7:1 and they played on).
- Not yet: titles in a co-op match. The game's own plugin shows them only in its own matches; that needs its own work and a test with two PCs.

**An update can no longer leave BoostHub unable to start** *(released in v0.2.0-beta.58; tests pass; from a real case: after the beta.57 update core\package.json and install.json were all zero bytes, the hub started without BoostHub and the repair stopped on "is not valid JSON")*
- Updates and the installer write each file to the disk before it replaces the old one (fsync, then rename), so a PC that goes off right after cannot leave zero bytes behind.
- The game's hook repairs a damaged core\package.json itself: a plain one goes in (version 0.0.0, so the updater brings the right one back) and BoostHub starts. Comes with the next install or repair.
- The installer no longer stops on a damaged core\package.json.

**Co-op works both ways: whoever made the code, either side invites and hosts** *(released in v0.2.0-beta.57; tests pass, two hubs end to end)*
- Before, a pairing went one way: who made the code was always the host, who entered it could never invite (champ's group: "we couldn't invite"). Now either side brings the other into a party, for ranked and for the career's matches, and hosts the match (co-op 0.4.0). Both sides need this version.
- The friend gets a player in the inviter's career at the first invite (the code's own career has it at once, as before); no career gets players before.
- One party at a time: saying yes to someone's invite closes your own party, inviting someone back while you are in their party is refused with a hint.
- The link takes its game role per match (the host's game is the server, whoever made the code).
- Ending co-op works from both sides and the other side forgets the pairing too.
- The Co-op panel shows one **Friends** list (everyone you are paired with) with Party and End on each row, instead of "In your career" and "Friends' careers".

**Co-op: a friend paired with several hosts joins the right one** *(released in v0.2.0-beta.57; tests pass)*
- The friend's game port (127.0.0.1:7777) stayed with the tunnel of the last match's host. Joining another host's match then could not open it. Now joining frees it from the older tunnel first (co-op 0.3.6).

**BoostHub's game plugin updates while Rocket League runs; co-op checks it before every match** *(released in v0.2.0-beta.56; tests pass; checked live: unloaded, swapped and loaded again in a running Rocket League)*
- With Keep RL Open the game never closes, so a new RLCareerCore.dll waited forever ("waiting until Rocket League is closed") and players ran an old plugin after an update. In a co-op party that means host and friends on different plugins (a likely cause of "Password does not match" for one party while others play fine). Now the hub swaps it in the menu: BakkesMod unloads the plugin, the new file goes in, BakkesMod loads it again (car presets 0.4.18). Never during a match; a file that stays locked keeps the old one loaded.
- Co-op checks the plugin right before hosting or joining a match (co-op 0.3.5).
- The host's lobby also carries the password as the server's game password (`GamePassword`), so a password of the host's own (a private match's) cannot stand in the way.

**Co-op: the friends reach the host's match ("no answer from the host" fixed)** *(released in v0.2.0-beta.55; tests pass; from three players' BakkesMod logs: the host's lobby was open, both friends tried four times and got no answer, the hubs' link went "gone" every 20 s)*
- The direct link picked the other side's first address it heard from. With IPv4 and IPv6 on both PCs the two sides could pick different paths (one IPv6, one IPv4); each then dropped the other's packets as "from a wrong address", the link went "gone" every 20 seconds and the game's packets never reached the host. Now a sealed (proven) packet from another of the peer's addresses keeps the link alive, the friend follows the path the host uses, and game data from the proven address goes through (co-op 0.3.4). Checked on one PC with IPv4 one way and IPv6 the other.

**Co-op with LanMod installed: its LAN password no longer blocks the join** *(released in v0.2.0-beta.55; BakkesMod plugin self test passes; from a player's BakkesMod log: the LanMod plugin with its own "sv_password")*
- Another BakkesMod plugin, LanMod, keeps a LAN server password of its own (`sv_password`). A host with it set asked the friend for that password ("Cannot join game. Password does not match."). For a co-op match BoostHub's plugin sets it to the match's password on both sides and puts its own value back afterwards (car-presets 0.4.17). Not seen in a live co-op match yet.

**Co-op: "Open Rocket League" on the friend's Play page** *(released in v0.2.0-beta.55; tests pass; from a player: "my game didn't auto open like my friends … says it needs mine open to start")*
- The friend's hub opens Rocket League when they join the party; when that did not happen (the hub restarted, Rocket League closed, it failed), only the Social panel's Co-op tab had a way to open it again. The friend's Play page now has "Open Rocket League" ("Open Rocket League again" after a failure, with the reason), until their game is ready (ranked 0.5.22, co-op 0.3.3).

**Four new testers** *(released in v0.2.0-beta.55; tests pass)*
- **chvmp1on | Tester**, **me.nezrl | Tester**, **vexxen | Tester** and **shaql | Tester** join the crew (crew 0.3.8). Thanks for testing!

**Co-op: the same LAN password on both sides** *(released in v0.2.0-beta.54; BakkesMod plugin self test passes; from a player: "Cannot join game. Password does not match.")*
- The host's lobby (`open …?Lan?Password=…?Listen`) and the friend's join (`start 127.0.0.1:7777/?Lan?Password=…`) now carry the same password, made from the match's number both hubs know (car-presets 0.4.16). Without one Rocket League could use the last private match's password on one side. Not seen in a live co-op match yet.

**Co-op: getting into a party works again** *(released in v0.2.0-beta.54; tests pass; from a player: "we are struggling to get into a party with each other")*
- Since beta.52 the Ranked page was drawn again on every co-op status change (each relay and link status, many a minute), on the host's side too: the invite list and the answers could hardly be clicked. The co-op plugin now tells ranked only when the friend's party really changed (co-op 0.3.2).

**Installer: no more half installs, and a log to see why** *(released in v0.2.0-beta.54; tests pass; from a player whose install stopped: no shortcut, no start files, and "Check now" said "Developer install: updates come through git")*
- The installer writes everything it shows into `Documents\RL Career Core\logs\install.log` (with the time and the error's details), so a player whose window closed can send it.
- A failing step (saves, plugins) no longer stops the install: it is said and logged, the launcher, the shortcut and `install.json` still come. `install.json` is written before the BakkesMod step and the shortcuts; the shortcut waits at most 30 s for PowerShell.
- An install without `install.json` (an older installer that stopped early) is no longer taken for a developer install: with its own copies of `core`, `game` and `installer` it updates like any install.

**Ranked: your MMR in the editor, the wins per reward level as a setting** *(released in v0.2.0-beta.53; tests pass; from a tester's friends: "my friend accidentally picked Diamond", "season rewards should be 5 games per rank or adjustable")*
- **Settings → Editor → "Ranked MMR"** (editor 0.1.6, ranked 0.5.21): one slider per mode (1v1, 2v2, 3v3) with the rank beside it. The placement matches then count as played and the rank shows at once; opponents and team-mates follow it from the next game.
- **"Wins per reward level"**: 1 to 10 wins at a rank earn its season reward level (Rocket League: 10, the default), per career. Everything ranked sits together in the editor: the Ranked card has the MMR sliders, the wins per reward level and the placement matches (also in Settings → Ranked).

**Co-op ranked fixed, training you can reach, matches with bite, real players by default** *(released in v0.2.0-beta.52; tests pass; from players' reports on the Discord)*
- **Co-op ranked: only the host searches** (ranked 0.5.20, co-op 0.3.1): a friend in a party who pressed "Start matchmaking" in their own hub played a ranked game of their own career, alone with a bot ("he's in a game with a random AI and I didn't get in"). In a friend's party the Play page now shows the host's party instead: every mate with their rank and MMR, what the host is doing ("waiting for the host to start the search", "match found", "Rocket League opens for both of you"), the friend's Rocket League state and "Leave the party". A search of their own is refused while they are in it.
- **The same MMR on both screens**: each hub showed the numbers of its own career. The host's career is the one truth; the party now carries every mate's rank and MMR from the host, so the friend sees exactly what the host sees.
- **Training you can reach** (training 0.2.2): the game picked every drill's map by career rating, so a player at a top club got "Hard" everywhere. Each drill now starts on its easy map and moves up once the level below was played at grade B or better (your record book and the game's drill log); a map you picked yourself stays. Setting "Drill level": "By your results" (default) or "By rating" (the game's way).
- **Matches with bite** (bot-tuning 0.4.2): the strength settings for opponents and team-mates barely did anything where top clubs' bots play (the game's strength scale is almost flat there). They are now steps of the same size at every level, and the opponents' default is +3 (about one rank division): people outplay bots more easily than the bots their strength was measured against. 0 gives exactly the game's strength. Not in ranked (the MMR decides there) and not in matches you only watch. Not yet checked in a real match.
- **Real players by default** (World Plus 0.3.1 on by default): new careers get the real Liquipedia players, corrected rosters and logos, and fuller leaderboards. Careers you already play stay as they are; anyone who switched it off keeps it off.

**The big calendar like the small one, the new tournaments everywhere, no "BLUE / ORANGE" flash** *(released in v0.2.0-beta.52; tests pass; the big calendar checked in a second hub; from the user's and players' feedback)*
- **The big calendar** (Competitions → "Select event") draws the month as the home card does, larger and with a premium look: every event a named bar across its days (up to three at once, "+n" beyond), the free weeks, your match days with the opponent's crest and name, the transfer window as a line, today in gold, a legend and "Next: …". Its clicks stay the game's: a day opens it, a day or a bar of an event picks it on the right, the sim target shows (career-ui).
- **The new tournaments in the archive** (Stats → Archive, archives 1.1.0): the season circuit's cups, LANs and invitationals, the Kick-Off, the Club Championship and your own tournaments are listed with the game's events, in your region or under International: dates, status, champion, final standings with prize money, host, LAN and city, and a button to the tournament.
- **Their wins are titles in your career path** (career-history 0.1.3): a Kick-Off or Club Championship win counts like a Major, the circuit's cups and your own tournaments like the Opens ("only the big titles" leaves those out). The tournaments plugin tells other plugins its finished events (tournaments 0.2.1). The record book's "Most titles" stays RLCS titles.
- **No more "BLUE / ORANGE" for a split second** (car-presets 0.4.15, reported by a player): Rocket League sets its own team names back now and then; BoostHub's BakkesMod plugin put the club names back 200 ms later, so the score line showed "BLUE" and "ORANGE" for a moment. It now puts them back in the same frame. Built and self-tested; not seen in Rocket League yet.

**Team → Training no longer traps you** *(released in v0.2.0-beta.52; tests pass; reported on the Discord: "every time you scroll over team it opens this screen and there is no way to get back to the team menu")*
- Q/E, the controller and the top bar open Team's own first screen again after you visited the Training Center: a tab reached from a section (`remember: false`, core) is no longer what the section opens next time (career-ui 0.1.18).
- Esc or the back button in a Training Center you opened from Team goes back to Team, not to Home (when nothing else was opened in between).

**Co-op: a career together, step 1: your own path, the party beside your friends** *(released in v0.2.0-beta.52; tests pass; checked with two hubs on one PC; the plan: [docs/plans/coop-career.md](docs/plans/coop-career.md))*
- **Your own path in a friend's career** (co-op 0.3.0): the host's hub sends each friend their part of the career (their player, rating and potential, stats, contract, titles, the club with its mates, the next match, the last results) when they come online and after every day. The Co-op tab shows it as "Your path", also while the host is offline; a new result is a notice.
- **A career party**: the host brings friends into the party from the Co-op tab (a "Party" button beside each friend). One party for ranked and the career, at most you and two friends, like a team in Rocket League. Joining a career party does not open Rocket League yet.
- **The party beside your friends**: the Co-op tab shows "Your party" on top, with every mate's Rocket League state and an "Out" button; friends see the host's party with all mates.
- A friend without a career of their own picks the name their player gets in the host's career.
- Next (step 2b): the career's matches played together in Rocket League, as ranked matches together are.

**My world: your own orgs and staff, made in the app** *(released in v0.2.0-beta.52; tests pass; checked in a second hub: an org and a mental coach made, the preview of a new career adds the org and moves the pro; from players' feedback: "add completely new organizations without having to replace existing ones", "custom coaches & advisors")*
- **World plus → My world** (also from Settings → Editor, World plus 0.3.0, editor 0.1.5): make orgs (name, tag, region, colours, coach, 3 to 5 players) and staff in the app. A pro the game knows moves to your org; a new name becomes a new player with the rating you give.
- Your orgs come **in addition**: they never replace an org, they get their region's free places first (up to 32 orgs a region, the opens then play a qualifier), and they take their players before another pack's roster keeps them. A name of one of the game's orgs is refused.
- **Your own staff and advisors**: a coach of one of your orgs is its coach; everyone else is offered first when a club hires staff (manager career) or you hire your own coach, mental coach, physio, analyst or social media manager (player career, player-staff 0.3.2).
- Kept as one pack in your folder (`data\world-plus\my-world.json`): the same reader and merge as every pack. For new careers.

**Fewer goals in simulated games, like the RLCS** *(released in v0.2.0-beta.52; tests pass; checked in a second hub: the game asks the scaled rates; from players' feedback: "in even ovr matchups you rarely see game shutouts, and you'll regularly see games where both teams score 3+ goals each")*
- The game's match model was fitted on the community bots' own matches: about 6.3 goals in five minutes between even sides. Bots score more than pros. Simulated games now play with the RLCS's level, about 2.5 goals a team (the game's rates x0.79, career-settings 0.2.3): between even sides a shutout in about one game of six instead of one of twelve, both teams on 3+ in about one game of five instead of more than one of three. Who wins stays as likely as before; whole simulated games, "Sim the rest" and the win chances use the same rates.
- Settings → This career → "Goals in simulated games": "Like the RLCS" (default) or "As before".

**A full season calendar from day one, like real Rocket League, and a month card you can read** *(released in v0.2.0-beta.51; tests pass; checked in a second hub with a copy of a 2026 save and a new 2027 career; from players' feedback: "the calendar is empty, we start by making our own tournaments"; the plan: [docs/plans/calendar.md](docs/plans/calendar.md))*
- **A season circuit around the game's RLCS** (tournaments 0.2.0): next to the Opens, Majors, LCQ and Worlds the calendar now holds what the real scene has, planned when the season starts and on the calendar at once. **2026**: the RLCS Kick-Off in Copenhagen (5–7 December, the world's 12 best), the Winter Cup, the Spring Clash (a LAN in your region in the March gap), the Solo Showdown (1v1), the Summer Invitational and the Autumn Arena (international LANs). **2027, the new RLCS Club Championship**: the Club Open in November (sign up if your club is no partner: the winner goes to the Kick-Off, the best get Club League places), the **Kick-Off in London** (9–13 December, 20 partner clubs and 4 qualifiers, double elimination), the **Club League** (your region online, one match day a week through January and February, a final day), and the **Club Finale** (16 teams on LAN in the USA in March, Swiss and playoffs; your region's places from the league table).
- **Every season after that is a bit different**: the Kick-Off and the Finale move city every year, the third-party series rotate (some take a year off, formats and host cities change), and from 2028 a new series debuts every season (Duo Masters, Midseason Invitational, Solo Masters, Region Masters).
- **Free weeks stay free**: three or four Monday-to-Sunday weeks a season, marked on the calendar ("free for your tournament"), for your own tournaments. Nothing is ever planned on the game's events or the EWC.
- **Realistic or advanced**: a new "Season calendar" select on the new-career screen (next to series length and difficulty). Realistic is as many events as the real scene has; Advanced is denser (more cups and invitationals, prize pools +25 %, one free week less). Change it later under Tournaments → In this career (also "off"). Running careers get Realistic from today on.
- **Easy to follow**: a season mail lists every event with its date and place and the free weeks; "Qualified", "Invitation" and "Sign-up open" mails say what to do; news when a big field is set and when an event is won. Circuit events are ordinary tournaments: real match days, prize money, titles for the winners, the Tournaments page lists them ("On the season circuit").
- **The home calendar, redrawn** (career-ui 0.1.17): every event is a bar across its days with its name ("Open 4", "Spring Clash", "RLCS Kick-Off London"), two lanes when events run at once, the Club League on its match days, your match days with the opponent's crest, today with the gold ring. The transfer window is one thin line instead of a "⇆" on every day; no more codes overlapping the line. Gold in four strengths tells RLCS LANs, RLCS online, international events and your region's cups apart; a legend under the month names what is on it, next to the next event ("Next: Spring Clash · in 4 days"). Switch: Career UI → "New month calendar on the home screen".

**Setup: BakkesMod's "injection was unsuccessful ... vc_redist" explained** *(released in v0.2.0-beta.51; tests pass)*
- Players kept sending BakkesMod's popup that blames a missing vc_redist.x64.exe. Almost always Rocket League was simply running with its anti-cheat (started normally from Epic or Steam), where BakkesMod cannot get in since April 2026. The setup page's "When a match does not start" step now says so, and what to do (choose "No", start the match from the hub, or start Rocket League without anti-cheat) (setup 0.2.2).
- While Rocket League runs and BakkesMod is not in it, the setup check reads the game's command line (read only) to tell which case it is: started with anti-cheat (start it from the hub instead), or without it and still not in (then the Visual C++ package may really be missing).

**Matches with Rocket League's own bots: the right name on every bot** *(released in v0.2.0-beta.51; tests pass, the BakkesMod plugin's self test too; seen in Rocket League)*
- Without community bots RL Career Hub plays with Rocket League's built-in bots and hands its own plugin one list of names; the bots got them in Rocket League's order, whatever their team: opponents' names on your team, a team-mate on the other side, one bot keeping its own name ("Slider"). BoostHub now sends the names per side before each game, and its BakkesMod plugin puts the right one on every bot of each team (car-presets 0.4.14). With community bots the names are right already: nothing changes.
- Names are set as plain letters ("Kerian", not "K" and two boxes): BakkesMod sets names byte by byte and breaks every accent, as RL Career Hub's own plugin does. A bot that already carries the broken form of its name gets the plain one; two bots never carry the same name, not even for a moment while they swap.
- Whenever the players change (up to a dozen times a match) the plugin's log lists them all with the team sizes.
- **Your own row is back on the scoreboard** (keep-rl-open 0.3.3, setting "Signed in with basic bots", on): without community bots RL Career Hub starts Rocket League offline ("-noeac -EpicPortal"), not signed in to Epic, and such a game leaves your row out (its plugin logs account_ready=0). Before such a match the hub now opens Rocket League the way the community bots get it: through Epic, signed in, then again without anti-cheat with BakkesMod in it; the game then plays in it. If that fails the game starts it its own way, as before. Steam and community bots are not touched. The price, seen in Rocket League: in a signed-in game the teams show Rocket League's blue and orange instead of the clubs' colours (RL Career Hub's plugin still sets them, Rocket League shows its own; putting them back from our plugin had no effect). The setting turns it off.
- **Every bot wears its own title** (titles 0.3.6): RL Career Hub's plugin finds a title by a key made from the name, and "Kerian" (key "kerian") is not "Kérian" (key "krian"), so a renamed bot kept the title of its old name. The title lines now also carry the plain-letter key of such a player.
- Seen in Rocket League (Open 4, GHT-TKS, built-in bots, signed in): your row, all five bots on the right side under the right name, each with its own title.

**The new tester's right name** *(released in v0.2.0-beta.51)*
- The tester added in v0.2.0-beta.50 is **Frantickzz**, not "Wingzxyy" (crew 0.3.7). In a career where he already plays, the same player takes the right name: nothing is added twice.

**Chemistry with each team-mate in the editor** *(released in v0.2.0-beta.51; tests pass; checked in a second hub with a copy of the save; from the user's wish)*
- **Settings → Editor** has a new card "Chemistry with your team-mates" in a player career: one slider per team-mate of your club, from −100 to +100, with its word (Broken, Tense, Neutral, Good, Close) (editor 0.1.4).
- It changes the same thing the career builds from games together: what you think of the mate and what the mate thinks of you. Both sides move by the same amount, so their gap stays, and the average is the value you set. The bots in Rocket League, the squad cards, the condition page, ranked parties and the coach's line-up all read it at once; it is saved with the career.
- The condition page names the reason "Editor: Set by hand" (wellbeing 0.1.4).

**Titles in the ranked lobby, more tournament titles, a new tester** *(released in v0.2.0-beta.50; tests pass; from Frantickzz's feedback; not seen in Rocket League yet)*
- **The other players in ranked wear titles** (titles 0.3.5, ranked 0.5.19): the random players and pros without a title of their own get one that fits their rank, as in Rocket League: the higher the lobby, the more colour. A Bronze lobby is mostly plain (All-Star, Rocketeer, a white tracker), Champions wear tournament wins and their season titles, a Grand Champion lobby is full of red (S10 Grand Champion, S3 {GrandChampion} Tournament Winner, red trackers), Supersonic Legends glow (S8 Supersonic Legend, pink Legend tournament wins), now and then an esports or community title. Each player always wears the same one; players with a title keep theirs. Switch: Titles → "Titles for the players in ranked".
- **Tournaments give more titles** (tournaments 0.1.5): every finished event, hosted by you, an organizer or another club, gives its champion "<NAME> Champion" (gold); events from Invitational size on also the runner-up "<NAME> Finalist"; big ones (Major, Worlds, EWC style) the semi-finalists "<NAME> Semifinalist". Before, only your own hosted events gave a champion's title.
- **Frantickzz | Tester** joins the crew (crew 0.3.6; in v0.2.0-beta.50 still under the wrong name Wingzxyy, renamed in 0.3.7: careers keep the same player under the right name). Thanks for testing!

**Menu music: a small player card, and a sign on the Navigation chip** *(released in v0.2.0-beta.49; tests pass; checked in a second hub; from the user's feedback: the big play button in the main menu)*
- The music player in the main menu showed a huge pause button (its styles never reached the game's page). It is gone; on the start screens a **speaker top right** opens a **small card** like a music app: the track, **back · play/pause · next**, and a **volume slider** under them. A click outside or Esc closes it (menu-music 0.2.0).
- In the career the top bar stays as it is: the **quick navigation (hold L2)** has the same controls at its foot, and while a track plays its chip **"HOLD Navigation" shows three small moving bars** (the track's name in its tip).
- Back starts the track again after its first three seconds, else plays the one before. A press on the player switches the music on when it was off.
- For plugin authors: `ctx.ui.setNavNote({ kind, title })` puts such a live sign on the Navigation chip (`null` takes it away).

**Mark all as read, and the chat list fixed** *(released in v0.2.0-beta.48; tests pass; checked in a second hub with a copy of the saves; from two players' reports)*
- **Mark all as read**: after skipping a week of days twenty messages could wait, each to be opened on its own. The Inbox, Messages and Y tabs of the Social panel (△ / Tab) and the game's own inbox window (next to Inbox and Chats) now have one quiet button "Mark all as read (n)" while something is unread. It reads every mail, every chat (players, your staff, coach, agent, creators) or every Y mention and new follower; nothing is deleted. A Y mention you mark read leaves "Waiting for your answer" but can still be answered on Y (social 0.1.5, y-social 0.1.9).
- **Inbox → Chats: no more giant photos**: the players, staff and friends BoostHub adds to the game's chat list showed a player's photo at its full size and plain section heads, because their styles never reached the game's page. They are round 40px pictures with clean heads now (social's own sheet for the game's page, `office.css`).
- The chat list in the colours of the menu: names in the text colour instead of the game's red, an unread chat's count in gold, the role tags neutral (the coach's gold; no blue agent, no green friend).

**Everything easier to find** *(released in v0.2.0-beta.48; tests pass; checked in a second hub with a copy of the saves)*
- **The top bar names every section**: each icon has its name under it (Home, Career, Wealth, Team, Garage, Competitions, Ranked, Stats), like Rocket League's own top bar. Before, only the section you were in had a name.
- **Ranked is one press from Home**: a Ranked tile next to Training and the inbox, with your ranks on it (1v1, 2v2, 3v3); it opens Ranked → Play (in a manager career the leaderboards).
- **Training has its own tab**: Team → Training opens the Training Center. Before, it was only reachable from a tile on Home or the squad's side card.
- **The quick navigation (hold L2 / 1) lists every page**, Settings included.
- DESIGN.md checked against the running Ranked page (sizes, colours, corners measured at 1920×1080): it was right; the Rewards button, the big ghost button and the Leaderboards head are added, plus a new section "Finding things". The kit's card, switch and rows now use Ranked's exact sizes.

**One look for the whole menu, like the Ranked page** *(released in v0.2.0-beta.48; tests pass; every page of a player and a manager career checked at 1920×1080 in a second hub with a copy of the saves; the plan: [docs/plans/ui-unify.md](docs/plans/ui-unify.md))*
- **Every page starts the same way**: the area as a small gold word, the page's name big, one line with its state, a switch in the middle when the page has views, and at most one button on the right (History, Chat, Host a tournament, Challenge someone). The core draws this head for every page and plugin (`api.head` for plugins); the game's own screens (Objectives, Agency, Squad, Season, Office, Transfers, Game) and the Training Center get the same head.
- **One gold button per page at most**, for what the page is for (Advance, Start matchmaking, Activate). Buy, Rent, Answer, Start training, New preset and the like are quiet buttons now; a list of offers no longer has a gold button on every card.
- **Nothing twice**: Home has Advance and "To next event" once (the Today card shows the day and the week); the round icons that repeated the top bar show only when a plugin has something new; the money is in the top bar only (gone from Staff, Tournaments, Condition, Investments' "In the bank", the Net worth card); the Socials numbers show once; the Objectives line moves into the head.
- **Rows instead of boxes, no card inside a card**: stat boxes became big numbers, details became label/value rows, empty states one quiet line instead of dashed boxes. Sub-tabs and filters are the Ranked switch everywhere (Archive, Awards, Records, World stats, Titles, Car presets, Bot presets, Luxury, Socials).
- **One screen**: every page fits 1920×1080; long lists scroll inside their card (Transactions, bets, records, world stats, plugins, the editor's side column).
- **Gold the only accent**: blue event tags, green "on track" bars, purple stream pictures and random chat colours are gone; green and red stay for results.
- Pages redrawn: Home, Condition, Rivals, Socials (Y, YouTube, Twitch, channel, video, stream), Staff (player and club), Wealth (all five tabs), Club business, Club offers, Academy, Tournaments (list, wizard, event), EWC, Car, Title, Career path, Archive, Awards, Records, World stats, General settings, Bot presets, Plugins, Editor, System. Ranked stays the model.
- For plugin authors: `ctx.ui.kit.button` has the kinds `secondary` (the head button) and `ghost`; `kit.card`, `kit.pills`, `kit.kv`, `kit.stats` and `kit.empty` look like Ranked's parts; a tab can set `kicker`. DESIGN.md and the SDK docs say how.

**Messages: everyone in the chat list** *(released in v0.2.0-beta.47; tests pass; Social 0.1.4, career-ui 0.1.15; reported by the user: Inbox → Chats showed only the club's coach and the agent)*
- Inbox → **Chats** now lists everyone the career has, below the coach and the agent: **your own staff** (personal coach, mental coach, physio, analyst, social media manager), the **creators** you deal with on Y, **every player you write with** (newest first) and your **party and friends** you have not written to yet.
- Nothing new behind it: the same people and the same chats as in the Social panel (△ → Messages). A row opens that chat in the panel, with mouse, keys or controller.
- Each row has its label next to the name (Personal coach, Mental coach, Social media manager, Friend, Team-mate, Rival, Player, Creator).

**Everything connected: the social media manager is staff, one wallet book** *(released in v0.2.0-beta.47; tests pass; Staff (player) 0.3.0, Social Hub 0.6.0, Money & life 0.1.2, Staff 0.2.1; the audit: [docs/plans/connect-audit.md](docs/plans/connect-audit.md))*
- **The social media manager is one of your staff** in a player career: hired, paid, talked to and let go under Team → Staff like your coach, mental coach, physio and analyst (tiers I–III, weekly wage, his opinion of you, the staff chat, back on the list after leaving). Career → Socials no longer hires its own; it shows who works for you, links to the staff and keeps the switches for what he posts. His page in the staff shows his last posts.
- How well he works counts like the others: the staff's effect setting and his opinion of you change how much faster your channels grow.
- A social media manager hired under Socials before moves to the staff by himself (same name, tier and start); from then on he is paid weekly like the others instead of his old monthly fee.
- **All your money in one list**: Wealth → Overview → Transactions now shows every payment of a player career, not only homes, investments, bets and luxury: staff wages and signing fees, YouTube and Twitch payouts, physio and mental sessions, tournament money. The core keeps one wallet book for every plugin (`ctx.career.walletBook`).
- Manager careers: hiring, promoting and letting go of club staff go into the career memory, like the player's own staff.

**Fixes from the testers** *(released in v0.2.0-beta.46; tests pass, the controller checked in a copy of the hub)*
- **Controller and arrow keys in the menu** (core): a press goes only to what really lies that way. Left and right stay in the row (no more jumps from the last card up to the small icons on the home screen); up takes what is straight above, the top bar too, and the nearest when nothing is.
- **Posting in a manager career** (y-social 0.1.8): Y keeps the game's own Post button there (Y's own composer runs in player careers only, so its button said "Posting is not possible right now"); "Create post" on the Socials page opens the game's own.
- **Home: no scrollbars when a small icon is selected** (career-ui): the tip under the icons opens to the left instead of past the window's edge.

**Menu music from your own folder** *(released in v0.2.0-beta.46; tests pass; checked in a copy of the hub)*
- New plugin **Menu music** (menu-music 0.1.0): put music files (MP3, OGG, WAV, M4A, FLAC, OPUS) into `Documents\RL Career Core\music` and the menus play them. BoostHub ships and downloads no music.
- It pauses while you play (a match) and while the hub is in the background, e.g. with Rocket League in front; "Keep listening while playing" and "Keep playing in the background" switch that off. Volume, shuffle and a button that opens the folder are in the settings.
- A small player in the main menu next to **Update logs** (pause/play, next track), and a **Music** row at the foot of the quick navigation (hold L2): the track playing and On/Off, switched with one press.
- For plugins: the quick navigation has a foot for small rows (`ctx.ui.addQuickFoot`).

**Tournaments: organizer events and RLCS prize pools** *(released in v0.2.0-beta.46; tests pass; from a tester's feedback)*
- **An organizer runs it** (tournaments 0.1.3): in the last step of "Host a tournament", next to paying yourself and asking a host, you can add an event an organizer pays for, as in real Rocket League, where organizers fund third-party events. The organizer pays the prize pool and every cost and keeps sponsors and income; your team is in the field and gets its place's prize money. No deposit, no money sheet, no fame as a host; taking it off the calendar costs nothing. At most 3 a season; you can give the organizer a name.
- **RLCS prize pools in the templates**: Open, Major style and Worlds style take the prize pool of the career's own RLCS event from the game's prize table (real money: an Open $27,300 to $82,800 by region, a Major $354,000, Worlds $1,040,000; game money the game's own amounts). The template card says so.

**Update logs in the main menu** *(released in v0.2.0-beta.46; tests pass)*
- New plugin **Update-Logs** (changelog 0.1.0): a button next to **Setup & community bots** opens every BoostHub version (newest first: the list left, the chosen one right), what is in the works, what is planned, and **all features** by area with their marks (✅ done, 🛠️ built and still being tested, 📋 planned, 👤 / 🧠 the career). The release now puts CHANGELOG.md and FEATURES.md into core\, so updates bring them along.
- **Credits** (changelog 0.1.1): a fifth view with the whole crew by role (Developer, RL Career Hub, Modder, Tester, each in its colour), the ideas and thanks, and the parts BoostHub uses (RL Career Hub, BakkesMod, RLBot, Liquipedia, OpenRLApi, Light Bots, Dear ImGui, the rank emblems).
- The dialog keeps one size in every view; the lists scroll inside it.

**Three more testers** *(released in v0.2.0-beta.45)*
- **CN | Tester**, **mafe | Tester** and **mintrivis | Tester** join the crew (crew 0.3.5): real players in every career, with the tester icon in the hub and their role in the name in Rocket League. Thanks for testing!

**Titles: trackers only in colour** *(released in v0.2.0-beta.45; tests pass)*
- The plain white tracker titles are gone: a tracker becomes a title once it has a colour, from its own milestones (e.g. 100 goals) or a ranked season reward (titles 0.3.3). A pick of a white one goes back to automatic.

**Titles: tracker colours as rewards, a reward card on Ranked** *(released in v0.2.0-beta.43; tests pass)*
- **Tracker titles in colour**: "TORE: 1'234" starts in Rocket League's tracker white and gets colours as rewards: its own milestones (e.g. 100, 500, 1,000, 2,500 goals: lime, ice blue, gold, pink) and the ranked season rewards, which colour every tracker (Gold lime, Diamond ice blue, Champion purple, Grand Champion red, Supersonic Legend glowing white, top 100 gold, #1 pink). Each tracker shows the brightest colour it has (titles 0.3.2).
- **A reward card on Ranked → Play**: the season card's "Soft reset after" tag is now a **Rewards** button; its card shows every reward level with its emblem, what it takes, the season title and the tracker colour it gives (on one of your own trackers), top 100 and #1, and what is reached. The line under the season reward is gone (ranked 0.5.16).
- In the title list, coloured titles say so ("Colour", "Colour, glowing") instead of "White lettering".

**Titles: trackers as real in-game titles, the menus as before** *(released in v0.2.0-beta.42; tests pass)*
- **Tracker titles like Rocket League's own**: TORE / GOALS, VORLAGEN / ASSISTS, PARADEN / SAVES, SCHÜSSE AUFS TOR / SHOTS ON TARGET, MVPS, SIEGE / WINS, SPIELE / MATCHES, RANKED-SIEGE / RANKED WINS, e.g. "TORE: 1'234" over the car. Every one can be picked from the start, in Rocket League's tracker look; the number counts career and ranked matches and is current before every match (titles 0.3.1, ranked 0.5.15 keeps the ranked numbers).
- The title page and the ranked card look as they did: no tracker list under the titles, no title box on the ranked card; the next season title is one quiet line under the season reward.
- "Every Rocket League title" and "Your own titles" are on again by default; switch them off if you want earned titles only.

**Titles you earn** *(released in v0.2.0-beta.41; tests pass; not seen in the hub or in Rocket League yet)*
- **Only earned titles by default** (titles 0.3.0): "Every Rocket League title" and "Your own titles" are off unless switched on, as in real Rocket League. A pick of a title you did not earn goes back to automatic.
- **Ranked season rewards**: at a season's end the reward level reached gives **S{n} Champion**, **S{n} Grand Champion** and **S{n} Supersonic Legend** (the last two in Rocket League's own season-title colours); a final **top 100** or **#1** place in a mode gives **S{n} TOP 100 2V2** / **S{n} #1 1V1**, glowing gold and pink. Pros and co-op friends earn them by their final ranks too, and show them over their cars.
- **Tracker titles** like Rocket League's: GOALS, ASSISTS, SAVES, SHOTS ON TARGET, MVPS, WINS, RANKED WINS, TIME PLAYED. Unlocked at a first step, brighter with every step (white, lime, ice blue, gold, pink); the number is current before every match ("GOALS: 1,234"). The title page shows how far each is from its next step.
- **Event wins**: the winners of your own tournaments and of the EWC get "<event> Champion" (the game already gives its RLCS titles).
- **Ranked → Play** shows this season's titles in their colours, the next one to earn big with what it takes; glowing titles shimmer in the hub (in Rocket League they glow as the game draws them). A notice when you earn one, with a button to pick it.

**Co-op: the first match together** *(released in v0.2.0-beta.39; from the live test of 16 Dec 2026: lobby, joining and bots worked, then the host was put to spectate and the clock stood at 5:00)*
- RLBot no longer puts the host to spectate: the host is listed as the human on blue when the bots come in; a human who ends up watching anyway is put back on blue.
- The kickoff waits until every bot has loaded (at most a minute), so nobody starts against bots that stand still.
- After the start the plugin checks that the clock runs; if it stands, it unpauses the game, starts the countdown, then a new round, each step in BakkesMod's console.
- Two relays that refused us (one banned bursts, one takes only known keys) are left out.
- Rocket League stays open on both PCs between matches: the next lobby opens from the last match's end screen, the friend joins again from the menu. A hub restarted while Rocket League runs keeps using it when the game was started the hub's way (`-rlbot`), instead of asking to close it.

**Co-op: ranked together with a real friend** *(released in v0.2.0-beta.36, switched on; the start's crash fixed in v0.2.0-beta.37; tests pass (two hubs over a local relay, the start step by step against a stand-in game, the plugin's self test); not played between two PCs in Rocket League yet)*
- **Once**: Social panel (△) → Co-op → "Mitspieler einladen" gives a code; the friend enters it in their hub. The friend becomes a real player of your career, on your team, with their own ranked MMR (kept by you). From then on you see each other online. No server of ours: public Nostr relays carry only sealed data, the game runs directly from PC to PC.
- **Party**: Ranked → Play → invite → **Co-op friends** are on top of the list (online dot, no daily invite count, no dice). Your friend gets a notice and joins with one click; their hub opens Rocket League the right way by itself (without anti-cheat, BakkesMod and our plugin on). Your party bar shows their game: starting, ready, offline. Matchmaking waits until their game is ready; with a friend there is no quick sim.
- **The match**: your game opens a LAN lobby, your friend's game joins it through the hub's tunnel, your PC brings the bots (the same bots and cars as every ranked match, at their strength), then everyone gets a fresh kickoff at 0:0 with the full clock. The match screen shows the steps (Rocket League, lobby, friend joins, bots, kickoff); a start that hangs can be stopped, and after a failed start you can start again or give it up (nothing counts).
- **The result** counts for both: your MMR and your friend's (as a party), and your friend's hub shows their part (win or loss, score, MMR before and after, their goals).
- **BakkesMod plugin**: the `coop` command (host, join, start, stop), the `coop-result` event, `coop` in status.json ([bakkesmod/README.md](bakkesmod/README.md)). The lobby no longer has the tag that made bots stand still in the RL Duo test.
- The friend is never moved by ranked's AI: no made-up games of their own, never a random mate or opponent, never asks you to play, never leaves after a game by a dice roll.
- The plan: [docs/plans/coop.md](docs/plans/coop.md).

**Ranked: the pros fit the real ones** *(released in v0.2.0-beta.40, ranked 0.5.13)*
- **Every pro plays 1v1, 2v2 and 3v3**, like the real pros: how much each one queues still varies, but no pro skips a mode any more. Before, a roll per career left about a quarter of the pros without a 1v1 rank (Mawkzy, one of the most consistent real 1v1 players, was missing from the 1v1 leaderboard; nass showed "Does not play this mode" in 2v2).
- **1v1 strength from real data only**: a pasted real 1v1 leaderboard (Leaderboards → paste real players) puts a pro at his real 1v1 MMR and keeps him there; without one, what the career knows counts: real 1v1 World Champion titles (nass, Nwpo), the career's own 1v1 titles and its 1v1 series against what the ratings expected. Without any of it a pro's 1v1 is his rating. The random ±70 MMR 1v1 strength and ±35 in 2v2/3v3 per career are gone.
- **Existing careers are corrected when loaded**: a pro without a rank in a mode gets one, seeded like a new pro's; nobody loses MMR they already have, the user's own MMR is never touched, and co-op friends still play no made-up games.
- The made-up ladder players keep their own modes (some of them still skip 1v1).

**Co-op: a match you can leave, and a friend who goes is noticed** *(released in v0.2.0-beta.40, ranked 0.5.13, Co-op 0.2.3)*
- A found co-op match had no way out but starting it, which needs the friend. After Alt+F4 it came back on "Match found" for good, and "Give up" on the error screen only said "No game in the queue".
- **Leave before it is on**: "Match found" with a co-op friend has **Leave the match (does not count)**. Solo matches stay locked once found, like in Rocket League.
- **Noticed by itself**, like Rocket League when a party member leaves: when the friend leaves the party or goes offline (their hub closed) before the match is on, it is called off at once, counts for nobody, and a message says who and why. Pressing start without them does the same instead of an error.
- **After a restart** of the hub a co-op match that was only found is gone (nothing counts); a match that was already being started still offers start again or give up.

**Ranked: a match that ends without a result is noticed; opponents from your region** *(released in v0.2.0-beta.40, ranked 0.5.13; reported by a tester)*
- **Forfeited, back in the menu, the hub stood still**: after giving up in Rocket League the game sometimes recorded no result, and the match screen waited for good with only "Rocket League crashed?", which does nothing while Rocket League runs. Now the hub watches where Rocket League is (our BakkesMod plugin's status): once the match was running, back in the menu for 6 seconds means it is over. A forfeit counts from the plugin's report (a loss with the score when you gave up, a win when the opponents did, the result screen comes); without one nothing counts and the error screen offers start again or simulate. Rocket League gone (closed, crashed) is noticed the same way.
- The button is now **Match stuck?**: it does the same check at once.
- **Matchmaking by region**, like Rocket League's region servers: mates and opponents come from your region (your club's, else your home); players of other regions only fill what your region cannot, before any nameless player.

**Fix: stuck at the end of a season** *(released in v0.2.0-beta.35; tests pass; not seen in the hub yet)*
- At the end of a season the career home's Advance did nothing and said *"Your training is still running: close Rocket League"*, though no training ran: the game stops every advance once the season is over and waits for its own **Start next season**, which our home did not have (career-ui 0.1.13).
- Now the home shows **Season n complete** with the world champion and a **Start next season** button (the game's own call); **To next event** is greyed out until then.
- The note under Advance names the real reason: the season end, a decision waiting, or a training only when the game reports a drill running.

**A clearer menu** *(released in v0.2.0-beta.35; tests pass, the settings checked in the UI preview; the career menu not seen in the hub yet)*
- **Garage** (new section, car icon), like Rocket League's Garage: **Car** (the car presets, before the 9th tab under Career) and **Title** (before under Team). The game's Locker goes there too.
- **Settings leave the bar**: the avatar menu (and F10 / Start outside a career) opens them; their tabs are the same once you are in. L1/R1 and the quick list skip them.
- **Staff moves to Team** (player careers), where the manager's club staff already is. Career keeps Objectives, Condition, Rivals, Socials and Agency.
- **One "My career"**: the history (clubs, titles, RLCS ranking) is now **Stats → Career path**, next to the overview.
- **Your own staff in the chat** (△ Social → Messages, Staff & partners): coach, mental coach, physio and analyst are contacts like the club coach and the agent. Their chat shows everything they said and what you wrote; you write from there too (ask for advice, praise, a hard word, a pay rise, work with a team-mate, the clash with the club coach), with the waiting time and the cost on each line. Without staff a row leads to Team → Staff.
- **Staff who leave are not gone** (player-staff 0.2.0): they stay on the candidates of their role, blocked with the days left (also those let go before this version: rebuilt from the career memory) (let go: 7 days, left on their own: 21 days), then hireable at their old tier and wage. Letting someone go costs opinion, so taking them back starts lower. New candidates never repeat their name.
- The plan: [docs/plans/menu-overhaul.md](docs/plans/menu-overhaul.md).
- **Every page after [DESIGN.md](DESIGN.md)**, one screen each (the audit: [docs/plans/ui-audit.md](docs/plans/ui-audit.md)):
  - **Home**: one Advance and one To next event (no longer twice), no Season overview button, the shortcut tiles only for what waits (training, mail, news), not for what the bar has.
  - **Condition**: what matters now in one sentence, the three values, your rating in a match, help as four rows; the reasons and the team in a **History** dialog; reasons from other features in plain words.
  - **Staff**: one line of money, four even role cards, a Chat button; a role's page shows who they are and the candidates side by side.
  - **My career**: one table (season · career) with the titles beside it instead of the same ten numbers twice.
  - **World stats**: the table scrolls inside its card; the notes behind one link.
  - **Wealth**: no tiles that repeat the tabs; Luxury behind a switch (car, watch, trips, donations); four compact investment cards in a row; moving house in a dialog.
  - **Rivals** and the wealth cards in the same card style.

**Ranked: leaderboards redrawn, season end clearer** *(released in v0.2.0-beta.32; tests pass, checked in the UI preview at 1920×1080 with a stand-in career; not seen in the hub yet)*
- **Ranglisten** redrawn after the user's design (ranked 0.5.10): Competitive · Leaderboards head with a 1v1 / 2v2 / 3v3 switch, region pills (World, EU, NA, SAM, MENA, OCE, APAC, SSA) and a filter menu (all, free agents, pros, unknown, paste real players); a **Your position** banner (emblem, place, rank, MMR); the table with rank emblems, a crown for #1 and silver/bronze marks for 2 and 3, a verified mark for real players, "unknown" for made-up ones, org, region and trend. The page does not scroll; the table scrolls inside its card.
- **Play**: the season moved into the right card with a big countdown (days left, end date, how much of the season is over) above the streak bonus and the season reward; the left card shows the chosen mode's stats; **History** is a clearly visible button.

**A new Ranked page** *(released in v0.2.0-beta.31; tests pass, checked in the UI preview at 1920×1080 with a stand-in career; not seen in the hub yet)*
- **Ranked → Play** is redrawn after the user's design and fits one screen (ranked 0.5.9): the head (Competitive · Ranked) with a **1v1 / 2v2 / 3v3 switch**, in the middle the chosen mode's emblem on a golden arc, its rank, MMR and **Matchmaking starten** (Simulate as a quiet link under it), on the left the **Season** card (season and its end, record, streak, peak, worldwide and region place), on the right the **Streak bonus** card (the next win's bonus and the season reward progress).
- At the bottom **Queue with friends**: invite a mate (+), the party's mates and a friend asking to play as round avatars (click to accept), **Create a group** or **Leave the party**.
- **History** (top right): today's games, sims and fatigue, every mode's numbers, the recent games and the seasons.

**Ranked seasons like Rocket League** *(released in v0.2.0-beta.30; unit tests pass, the settings and the reset button checked in the UI preview, the Ranked screen's season bar checked in the tests' window; not seen in the hub yet)*
- Ranked has **seasons of its own on the career's in-game calendar** (ranked 0.5.7), no longer tied to the career's season. Setting **Ranked seasons**: 1 to 12 a year on fixed dates (default **4 a year, like Rocket League**: 1 January, 1 April, 1 July, 1 October), **every X days** (7–365, setting Season length in days), **with the career season** (as before), or **off** (one season without end).
- At a season end, like in Rocket League: the final ranks go into the season history, everyone (the user and the whole ranked world) gets the **soft reset** of "At a new season" (MMR above Grand Champion I moves towards the middle; or no reset) and plays **placement matches** again; a mail sums the season up.
- **Season reward levels like Rocket League**: once placed, 10 wins at a rank earn its level, Bronze up to Supersonic Legend, wins in every mode together, never higher than the rank the wins came at; placement wins do not count. At the season end the level reached becomes the season's reward (one per season, instead of a reward per mode for the final rank); a final top 100 place stays a reward of its own. A note and the career memory when a level is reached.
- **On the Ranked screen**: a season bar with the season number, when it ends (days and the in-game date) and the season reward with the wins to the next level; the match result shows the progress or the level reached.
- **Reset all ranks now** (button in the settings, asks first): ends the running season at once, with everything a season end does.
- Saves from before keep everything: the ranked world's season number goes on, the new calendar counts from the day the save is loaded.
- Core: a settings button (`"type": "action"`) can ask first with `"confirm": { title, text, yes }`.

**Training that pays off** *(released in v0.2.0-beta.33; unit tests and the plugin's self test pass, the screen checked with the game's own stylesheet; not played in Rocket League yet)*
- New plugin **Training** (training 0.2.0, player careers): the game's own Training screen becomes the **Training Center** (the user's layout), no page of its own. Head, **Weekly progress** (training week, club drill, today's XP against the daily limit, days to the new week), the **coach's recommendation** (your own coach from Staff, else the club coach; worked out from your real results: club drill open, a weak last grade, a drill never played, free play left today), four areas with the game's own drill pictures (**Mechanics**: aerial rings, dribbling, parkour, free play; **Shooting**: shooting, Heatseeker; **Defense**: saving; **Teamplay**: kickoff strats), and on the right **weekly goals**, **personal records** and **recent results**. Start training opens an area with the game's own buttons (start through its map choice, pick a map, simulate, buy) and ours (free play, Heatseeker).
- **Free play counts**: our BakkesMod plugin counts the time really played in free play and the touches of the ball. Every 5 minutes with at least 12 touches give 30 XP (36 with 12+ touches a minute), a little load, and "+30 XP" in the game. Free play and Heatseeker share a daily limit of 180 XP: 30 minutes a day are worth it, more is not. A small training line on the left in free play shows the block, the touches and the day's XP (setting Line in the game).
- **Heatseeker against a bot**: Rocket League's own Heatseeker mode, 5 minutes, you against **BoostHub's own Heatseeker bot** (`rlbot/heatseeker_bot.py`, an RLBot v5 bot made for the mode: it keeps goal where the homing ball will cross its line and meets it in the air with a jump or double jump, challenges low balls further out, takes kickoffs with a flip, collects big boosts on the way home), at three levels (reaction time, jump timing, positioning, boost); each win opens the next. Rocket League's Psyonix bots stood about in RLBot's Heatseeker and the hub's Nexto, trained on normal soccar, got lost in it. Started through the hub's RLBot (`rlbot/training_match.py`, which also starts free play and BakkesMod with it), graded A–F by the score, records per bot, a mail with the result.
- **The drill of the week**: every result goes into a **record book** (best time or score per map, the last runs); a **personal best gives +20 %** XP, the first run on a map +10 %. A result card shows the time against your old best.
- **Drills any day** (setting Drills any day): the first drill of the week is the club's, with the game's own form, trust and squad; every drill after it counts as your own training (35 % of the drill's XP, a personal best more, within the daily limit). Simulating stays once a week, and so do kickoff strats.
- **Drills by playing**: grade A opens the next drill at once, B and C collect points (3 points = a drill), no purchase needed. Buying stays as a shortcut at **a quarter of the price** (setting Drill prices: a quarter, half, as in the game).
- **Three weekly goals** (free play minutes, Heatseeker wins, the drill's grade), 40 XP each, and a **streak** of days with training (+5 % a day from the second, at most +20 %).
- Through the shared career: XP goes through `ctx.career.train` (new in the core), so the personal coach, condition and burnout count for free play and Heatseeker like for the game's drills; load through the condition; first wins and unlocked drills go into the career memory.
- BakkesMod plugin: free play totals in `status.json`, commands `training` and `training-toast`.

**More real players** *(released in v0.2.0-beta.34; the data checked against RL Career Hub's 2027 data in a merge and in the tests; not played in the hub yet)*
- Everyone on **Liquipedia** with a nation who is missing from RL Career Hub's data (2026 and 2027 rosters, free agents, comebacks, national pool) and from BoostHub, as of 2026-12-15. The full list with nation, region, category, rating and a link to each Liquipedia page is in [docs/MORE-REAL-PLAYERS.md](docs/MORE-REAL-PLAYERS.md).
- New built-in **World plus pack** `rl-more-players` (world-plus 0.2.0): **935 players** as free agents of a new career. **445 legends** of the early RLCS years (retired or inactive: among them the world champions Markydooda, gReazymeister, Deevo and torment, plus Gibbs, Shogun, Cole, Kamii and Chicago), **225 former players** since 2020, **263 active players** (the world champions 0ver Zer0, Season 1, and Alpha54, 2022-23, and challenger and semi-pro players; the game already has nearly every young talent, so only 2 were new) and 2 content creators. Legends come only with the switch **RL pros (inactive/legends)**, creators only with **Content creators**; the default cap of 400 free agents takes the best.
- **Ratings are estimates** by the world-plus formula, from a level: world champions tier 1, players of the game's teams or with many RLCS appearances tier 2, and so on, then status and age. A world title gives no extra bonus, so a 2016 champion comes back near the game's own comeback level (Turbopolsa 75).
- **National teams** (nations 0.2.0, on by default): nations with fewer than four players in the game get their Liquipedia players (active or inactive, up to 8), in every career: **Wales, Russia, Croatia, Egypt, Algeria, Jordan, Bangladesh, Afghanistan, Brunei, Kazakhstan, Serbia, Slovenia, Slovakia, South Korea, Uruguay, United Arab Emirates, United Kingdom** (27 players). Croatia, Jordan, Bangladesh, the United Kingdom and Egypt now have enough players for the World Cup ranking (it needs 3), Wales and Russia more depth; the nations that stay short have no other active or inactive player on Liquipedia (listed in the doc).
- Not added: freestylers and ranked-only players (Liquipedia covers competitive players only, and no other source gives a checked nation), and no new entries in the creator list (follower counts and levels could not be checked).

**Your own staff in a player career** *(released in v0.2.0-beta.29; the page checked in a UI preview with a copy of a real save; not played in the hub yet)*
- New plugin **Staff (Spieler)** (player-staff 0.1.0), page **Career → Staff**: hire a **personal coach**, a **mental coach**, a **physio** and an **analyst**, each in three tiers. Three candidates per role, new every 28 days; wages a share of your own wage (setting Wages), one week's wage to sign and to let go, paid every 7 days from your wallet.
- What they do, through the shared career so every feature sees it: the coach adds to your drills' XP (training), the mental coach lifts your head a little every day and takes part of every morale loss away, the physio lowers your load and builds your body every day and shortens your injuries and illness, the analyst mails a report before every series of your club (strength, their best player, your form) and makes you a little sharper on match days (not in ranked). Setting Effect: low, normal, high; all small next to your own play.
- **Talks**: ask for advice (they answer from your condition, form and the next series), praise, a hard word (they focus for three weeks if they like you, else they are only hurt), a pay rise (+10 %), or send them to work with a team-mate for a week's wage: the team-mate recovers or feels better and thinks better of you, the coach builds your chemistry.
- **On their own** (setting Initiative): the physio treats a tired team-mate, the mental coach talks to a low one, the coach runs a session with you and a team-mate; and your coach can clash with the club coach: you side with one, both relations move and the career remembers it.
- **Opinion of you** (relation "staff:<id>"): pay, results, praise and hard words move it; it makes their work 15 % better or worse at most; two missed paydays or a very low opinion and they leave (with a mail). Messages after every series, in German or English like the game.
- **Wellbeing**: with your own physio or mental coach, the physio or sports psychologist booking is free ("Free: <name> does it"; wellbeing 0.1.1). The **social media manager** you hired in the Social Hub shows on the Staff page too (creator-hub 0.5.1, service `socialManager`).

**To next event** *(released in v0.2.0-beta.29; seen in the UI preview with a stand-in home; not run in the hub yet)*
- A second button next to **Advance**, on the career home and on the **Today** card: **To next event** moves the calendar day by day, with the game's own day step (the one its Advance uses), and stops at your **next match** or your **next training** (player career: the new week's drill; manager career: the training ready again). Player and manager careers.
- It also stops wherever the game itself would: a message that needs an answer, a drill still running in Rocket League, the end of the season. After 60 days without any of these it stops by itself and says so.
- A second press (or Advance, or a click on the Today card) stops it; the card says why it stopped. Controller, keyboard and mouse (plugin Career view 0.1.9).

**Bot presets** *(released in v0.2.0-beta.28; the quick test played live twice in Kick Off from the main menu; the lower ranks after that test and the quick test from inside a career not checked live yet)*
- New page **Settings → Bot presets** (plugin Bots, 0.4.0). Assign a preset to **every bot**, **your team** or **the opponents**; a team's own preset goes before the general one, and a side without one plays by the normal bot settings, as before.
- A preset holds everything the bots can change: **the bot** (automatic, or one of the 11 by name: Nexto, Ripple 1.1 and 1.0, GalactusV2, ChronosV2, Megabyte, Dice, SeerV6, Fury, Rain, Ducky), **the strength**, **steadiness**, **handicaps by hand** (reaction time in ms, even pauses, random freezes, random decisions), **team play** and **quick chat**.
- **Ignore the player's strength** (one switch): on, the bot plays a fixed **rank** from Bronze I to Supersonic Legend plus a fine adjustment, and the player's rating, form, chemistry, rival and the difficulty do not count. Off, the strength comes from the career as before, plus an offset, with form, chemistry and rivals as the preset says. In ranked the MMR keeps deciding the strength; only the bot, steadiness, team play and chat apply there.
- **Bots & ranks**: the 11 bots strongest first, with their own level (as RL Career Hub measured them, bot against bot), whether they learned team play, their playstyle, whether they are installed, and the rank each plays at. The ranks are an **estimate** (stock Nexto = Grand Champion I, Bronze I near the bottom of the bots' own handicap ladders, even steps of goal rate between). Below the weakest bot RL Career Hub builds by itself (now about Gold II; in the first live test it was clearly better than real Bronze players) the bot is built from the lower rungs of its own ladder: later reactions and inputs held most of the time. Nexto cannot go that low and is skipped there; the page says so. GalactusV2, the strongest, is about 2.7 times the goal rate of a bot at our SSL level.
- **Quick test**: 1v1, 2v2 or 3v3, the preset for the opponents, your team or both, a length of 1, 2 or 5 minutes (1 and 2 through our BakkesMod plugin, like the career settings), and **Test now** starts a short Kick Off match (Bo1) in Rocket League right away with the preset as it is, saved or not. In a career, it is saved and closed first (Kick Off runs outside careers). The preset only counts for that one match; the work in progress stays as a draft for afterwards.
- Built in: one preset per rank tier (Bronze to SSL, division II) and **As in the game** (RL Career Hub's own bots, without our changes). Open one to adjust it and save it as your own.
- **Sharing**: every preset is a JSON file in `Documents\RL Career Core\bot-presets` (Open folder). Send the file, put the ones you get into the folder; or **Copy code** and **Paste a code** through the clipboard, one word that is safe in any chat. Broken or foreign files are listed, never changed.

**New name: BoostHub** *(done)*
- RL Career Core is now called **BoostHub**, with its own GitHub repository: https://github.com/imikwy/RLC_BoostHub (bugs and ideas as issues).
- Menu, installer and shortcut show the new name, the BakkesMod plugin from its next build on. The install folder `Documents\RL Career Core`, saves and settings stay as they are; the installer replaces old shortcuts.

**Plug and play install** *(built, one full install ran on the dev PC; a fresh PC, a modded hub and a PC without BakkesMod not tested yet)*
- One double-click on `Install.bat`, no questions: it finds RL Career Hub by itself (registry, shortcuts, the usual folders, every drive), waits until the hub is closed, uses a clean backup if another mod changed the hub, takes over your saves, turns every plugin on (new installs only), sets up the BakkesMod plugin (only while Rocket League is closed; without BakkesMod the install still works), starts BoostHub and closes after a countdown. Messages in German or English; the window stays open only on errors.
- Started from inside the ZIP, it says to unpack first. Shortcut, launchers and release ZIP are named **RLC BoostHub** (`RLC-BoostHub-v<version>.zip`).
- Fixed: repair and in-game update of a release install deleted the core; the game did not start after an update.

**Automatic updates** *(built and tested in code, the download tried against GitHub; the first real update comes with the next beta)*
- BoostHub updates itself from the GitHub releases: a little after the start it looks for a newer version, downloads **only the parts that changed** (a single plugin, the pictures, the system), checks every file (SHA-256) and puts them in at the next start, before anything is loaded. If anything goes wrong, everything is put back and BoostHub starts as before.
- Bottom left shows what is going on: looking for updates, downloading with progress, "ready: restart", and after the restart "BoostHub x is installed". Settings → Updates has the same with a controller, plus **Check now**.
- Your choice: **Automatic updates** and **Beta versions too** in the setup (new step "Updates") and under Settings → Updates. Off, BoostHub never asks GitHub by itself. The setup holds the first check until you have decided. Saves and settings are never touched; a developer install never updates itself.

**Career settings and a settings search** *(built, tests pass; not seen in the hub yet)*
- New plugin **Karriere-Einstellungen / Career settings**: change your career's **difficulty**, **series length**, **bot system** and **match length** at any time under Settings, no new career and no editing the save. It uses RL Career Hub's own code for the change (future series get their new length, a series under way stays). Kick Off keeps its own choices.
- **Match length 1, 2, 3, 4, 5, 10 or 20 minutes**, also mid season for the next matches, and if you like separately for **ranked** and for **tournaments** (hosted, EWC). Rocket League's bot matches know only 5, 10 and 20 minutes: shorter ones start as 5 minutes and our BakkesMod plugin sets the clock at kickoff.
- **Search** at the top of the settings page: finds a setting by its name, description, plugin or choices, in German or English, umlauts and case ignored.

**New scoreboard in the match** *(built, self test and tests pass; not seen in a match yet)*
- Three designs for the board at the top of the match: **Esports Pro**, **Minimal Broadcast** and **Cyber Tournament**, with team names, logos and colours from your career, the clock, the series (game 3 of a Bo5, games won) and the competition.
- Car presets settings, section Rocket League → **Scoreboard in the match**: Automatic (Majors and Worlds Pro, opens and cups Cyber, the rest Minimal), one of the three, or the game's own. Needs the BakkesMod plugin; applies from the next match.
- Rocket League's own scorebug cannot be switched off, so the new board is drawn over it.
- Ranked shows Blue against Orange and "RANKED 2V2" (no clubs: it is solo queue); Kick Off shows your two clubs.

**First-run setup** *(built and tested in code; not checked in the hub yet)*
- On the first start a full-screen guide opens over the main menu and explains, step by step and in plain words, what BoostHub needs and why: Rocket League, BakkesMod, RL Career Hub's and BoostHub's parts in BakkesMod, the bots, the plugins and your saves.
- It checks each one itself and repairs or installs with one click where it can (only while Rocket League is closed); "Turn all on" switches on every plugin. For BakkesMod itself it opens the download page.
- Help with **"BakkesMod did not connect to this game"**: BakkesMod not injected, plugins not loaded, RCON off, the RCON port held by another program, a DLL quarantined by the antivirus, BakkesMod out of date for this Rocket League build.
- Ends with what works, what is missing and what that means. Again any time: Settings → Setup → **Run setup again**. Controller: ○/B back, L1/R1 step by step.
- For plugin developers: new setting type `"action"`, a button that calls one of the plugin's actions.

**Your say in the team** 👤 *(built and tested in code; not checked in game yet)*
- **Propose roster changes as a player**, in the coach chat (new "Team" category) and in a teammate's or another club's player profile: start a bench player (instead of whom, or let the coach decide), bench a starter, sign a player, let a player go.
- **The coach decides** by his trust in you, your standing in the squad, the rating gap, your chemistry with both players, their mood, the dressing room and his own style and favourites. Asking too often counts against you. He answers in the chat with the reason that decided it.
- **A yes changes his pick** for two series (or one series as a trial). Afterwards he judges it by the results: you were right (trust up) or not (trust down).
- **The org answers signings and departures** after a few days in the chat and the inbox. A yes is a real transfer (fee from the club budget, or a release to free agency); a shut window, the budget or a thin squad say no.
- **Everyone feels it:** morale of the players in and out, what they think of you (and so your chemistry), their friends in the squad, news, the career timeline and Y posts from the players involved. How open the coach is: Strict / Normal / Open (Plugins → Your say in the team).

**Chat choices as a compact menu** *(built; not checked in game yet)*
- The coach and agent chats no longer show four or five big buttons: a row of categories (Playing time, Team, Goals, Contract & pay, Market, Future, Agent) and slim action rows below it. Left/right on the categories switches at once, down goes into the actions, A / Enter sends; mouse and keyboard work the same. Few choices (an answer he waits for, the reasons for playing time, a player's replies as a manager) are a flat list of the same slim rows.
- Inbox → Chats says who each contact is: a small label next to the name, **Coach** (gold), **Agent** (blue), **Player** in a manager career, in German or English like the rest of the app. Rows whose role is unknown stay as they were; a plugin that adds a contact of its own (team-mate, social media manager, staff) names its role and gets the same label.

**In-game notices** *(built, self test passed; not checked in game yet)*
- The forfeit notice, the forfeit offer in the pause and the kickoff hold are now plain, slightly bolder text with a soft shadow, without the dark box, centred right under the scoreboard by default.
- New setting **Notices in the match** (Plugins → Car presets): top left, top centre, top right, middle left, middle right, bottom left, bottom centre, bottom right. Applies at once, also during a match. (The bots' quick chat at the top left was RLBot's own text and could not be moved; it now goes into Rocket League's own chat, see v0.2.0-beta.6.)

**Kick Off: mode and series right on the screen** *(built and tested in code; mode checked live with a 1v1, series not checked in game yet)*
- The hub plays Kick Off as 1v1 and 2v2 by itself (its "Team size" setting); until now the switch sat only behind "Change" in the match settings. Now **Mode ◀ 3v3 ▶** sits under the clubs above the difficulty, and the match preview has ◀ ▶ on its "Team size" row, with the hub's note that 1v1 and 2v2 need the community bots. Controller, keyboard and mouse.
- **Series length** the same way: **Series ◀ Best of 5 ▶** under the clubs and ◀ ▶ on the preview's "Series length" row: single game, Bo3, Bo5 or Bo7, for every mode. The hub keeps it on the match and plays, counts and shows the series by itself.
- The hub picks the starters: the best-rated players of each club, your own player stays among them. Who plays is changed in Team management as before. 1v1/2v2 run in Rocket League with the hub's community bots (RLBot), with its own result screen and stats.

**Career home fits the window again** *(built; not checked in game yet)*
- The home no longer scrolls: it is exactly one window high, the hero gives up room for the cards, and 1600x900 and 1366x768 get tighter sizes.
- Fixed: loading a career could open a screen by itself: the match simulation on a match day, the calendar. Clicks or Enter given while the save loaded (a double or triple click, Enter once more because the load takes long) piled up and landed on the career's first screen. The core now leaves out clicks, Enter / Space and the controller's ✕ □ △ while a save loads, for a short moment after the screen switches (start menu, career, Kick Off), and every press that began before the switch. Plugins can ask for the same with `ctx.ui.holdInput()`.

**Host a tournament, redesigned** *(built, checked in a browser mock-up at 1366x768 and 1920x1080; not checked in the hub yet)*
- **Templates as a carousel:** big cards side by side, the middle one full size. Each card shows the trophy, prestige stars, the prize pool, teams and team size, LAN with venue or Online, and the format at a glance. Left/right (controller, arrow keys, the round buttons or the dots) moves to the next template; A / Enter or a click on the middle card picks it.
- **The later steps in the same style:** a step rail, a title and one plain sentence per step, large choice tiles with a short hint, Bo1–Bo7 bars, a big prize pool, two columns where there is room, and a sidebar "Your picks" where each line jumps back to its step.
- Fixed: the bracket columns of hosted tournaments and the EWC now get their width (a style variable was never applied).

**Ranked** *(built, one 1v1 played in game; countdown, kickoff hold and forfeits in game not tested yet)*
- **Own ranked** 1v1, 2v2, 3v3 against bots at rank strength, measured against the top of the leaderboard and your difficulty level. Every bot has its **form of the day** per match.
- **Top 100–200 very hard:** a flat curve at the top and "thin air" (less MMR per win, bigger losses).
- **Match found** like the Kick Off screen, with a countdown: Rocket League starts by itself. **The first kickoff waits** until you press a button in game.
- **Own results screen** without team names; in Rocket League, player names are shown instead of clubs.
- **Opponents forfeit** (ranked only): depending on the deficit, time, strength and head; in 2v2/3v3 the team votes.
- **Rare, fitting ranked posts.**

**Creators of the scene** *(built and tested in code; not checked in game yet)*
- **One list of creators for every feature:** about 57 Rocket League creators and variety streamers in one file, `core/data/creators.json` (name, Y handle, Twitch / YouTube / TikTok, followers, style, rank, mainly RL or variety, region). Edit it freely; the core checks every field and skips what it cannot use. Plugins read it as `ctx.career.creators`.
- **Creators in ranked:** now and then a creator whose rank fits your MMR is on the other team, marked CREATOR with their platform and followers. Variety streamers and newcomers turn up in the lower ranks, the Rocket League creators near the top. How often: Off / Rarely / Now and then / Often (Plugins → Ranked).
- **They react on Y:** after a ranked game against them, when you reach Grand Champion or Supersonic Legend, the top 100 / top 10 / #1, win a title or an award. In their own style and platform ("this is going in the next video", "chat saw everything"), in English and German, only friendly banter about the game. At most one creator post a day.
- **Replies have a person behind them:** what a creator thinks of you is their own relationship, it moves with your answers and your games against them.
- **Elsewhere too:** beating a very big creator brings a news item and a few followers; creators who like you can host your tournaments.

**World stats** *(built and tested in code; not checked in game yet)*
- **One leaderboard for every region** (Stats → World stats): goals, assists, saves, shots, MVPs, games and wins; all regions or one; this season or the whole career; totals or per game (from a third of the most games played; wins per game is the share of series won). Retired players are marked, free agents count for their region (from their nationality, with the game's own table).
- **Player search** across the whole world by name, club or nation, also for players without games.
- **A profile per player:** photo (Liquipedia pack or your own picture), club, region, age, rating, every number with per game and the place in the world and the region, every season as a bar, titles grouped by kind with their years, and what the other features know: season awards, places in the record book, ranked MMR in 1v1/2v2/3v3.
- **Fair numbers for the other regions:** the game keeps goals, saves and MVPs only for your region and the international events; the other regions' series are results only (who won, 3-1). World stats estimates a line per player from that real result, the lineup of that season, the players' ratings and the average of the games the game did play. Always the same numbers, marked with ≈, nothing saved, can be turned off (Plugins → World stats). Other plugins read the numbers through the `region-stats` service.
- Controller, keyboard and mouse: every filter, pill and row is reachable; ○ / Esc goes back from a profile to the board.
- Inspired by the community addon *Cross Regional Stats* by Fibby; built from scratch in BoostHub's look.

**Menu** *(built, checked in the hub)*
- **Icon-only tab bar**, the active tab shows its name; a hint on hover.
- **Fast-forward on the home screen** with date and week strip; start and stop with the same button.

**Player Life & Team** *(built, loaded in game; daily routine in game not tested yet)*
- **Player condition.** Body, head and load for you and your teammates, a home screen card and its own page with history.
- **Burnout** from too much load, **get help** (rest day, sports psychologist, physio, short holiday).
- **Your condition affects the team** and **team chemistry** from games played together.

**Y (Twitter)** *(built, tested in game)*
- **Back in the game's X look**, with the real profile pictures. Every post opens its author's profile.
- **Posts without repetition**, put together from the situation, the author's character and their relationship to you (friend, rival, arch-rival).
- **More scene in the feed:** pros and teams post about other matches too. Posts about you depending on how controversial you are.
- **"Translate post"** works again, on our posts too. **"X follows you now"** from well-known pros is back.
- **Simple replies:** just the text, with small hints on the right about what it brings (+fans, +followers, −coach …). ✕ to close.
- **The "Post" window** stands out from the feed like on X; the right column is no longer cut off.
- **AI texts optional** through a local, free AI.
- **The scene is back:** other teams' results, transfers, birthdays, streams, clips, memes, about 1–3 posts a day. Posts about you leave "For you" after 7 days.
- **Replies fit the post** (around 27 situations) and texts fit the outcome (brief, clear, brush-off).

**New bots** *(built and on; a whole match ran in game without errors, the feel is yours to test)*
- **No more randomness:** the bots pick their best action instead of a random one, and there's no more random freezing. A bot gets weaker evenly, by reacting a little later.
- **One bot per player** instead of a different one at every kickoff, and first the bot that plays at the right level by itself.
- **Teammates like in a real team:** no bumping into you, leaving the ball when you're closer, boost discipline, centres and passes towards you when you're up front. Teammates are only bots trained for team play.
- **Quick chat** from teammates (Off / Little / Normal / Lots).
- **Everything adjustable** under Plugins → Bots: every rule on its own, teammate and opponent strength separately, or the old behaviour back.
- **Mates by team chemistry**, and the rival gives everything.

**Money & Life** *(built, loaded in game; weekly routine in game not tested yet)*
- **Own "Wealth" section** with an overview and a home screen card (net worth, week, next salary).
- **Home:** city apartment, house on the outskirts or villa by the lake, rent or buy, furnish rooms (gaming room, gym, bedroom, studio, lounge). Helps only a little and only when you're not doing well.
- **Investments:** savings account, world index fund, startup shares and rental apartments with rent income.
- **Betting** on other matches, with a weekly limit and a break. Never on your own team. Can be switched off.
- **Luxury:** cars, watches, trips and donations.

**New car presets** *(built, tested in game)*
- **New editor:** the car big and in 3D on the left, the parts in a menu on the right, preview as you move onto them.
- **2D pictures of the parts:** in the selection list, on the tiles on the right and as a card next to the car, read straight from your Rocket League's files. About every ninth part already has a picture (867 of 8187): Rocket League stores many parts under different names than in the shop, and some files are encrypted differently.
- **Club stickers right on the car** (84 esports designs), plus colours, paint finish and rim colour.
- **"Your car" on the home screen**, in the match preview and in Kick Off.

**Car editor in Rocket League** *(built; editor and pictures tested in game, live look on the car in freeplay not yet)*
- **Own BakkesMod plugin** "BoostHub", installs itself when Rocket League is closed (can be switched off).
- **Exact pictures of the parts:** the plugin reads the real list from the game (9383 parts) with each part's image name. That gives 4621 parts their real picture instead of 867. The remaining files are encrypted differently and still show the letters.
- **Editor in game:** "Edit in game" in the hub opens the editor in Rocket League, with search, pictures, blue and orange and saving as a preset.
- **Live on the real car:** in freeplay you see the preset in 3D on your car right away, in the showroom with an orbiting camera if you like. Before a career match, your own car comes back.

**Rivals** *(built, tested in game)*
- **Own "Rivals" tab:** rivalries (from −40 mutual, arch-rival from −70), open challenges and showmatches.
- **Challenge to a 1v1** via Y or the tab. Showmatches are simulated with the game's match model and never count for the table or season stats.

**Rocket League & menus** *(menus tested in game; posters and return to the menu can only be checked after a real series)*
- **No more restart for the next series:** the event posters stay up as long as Rocket League stays open. Only a different event poster still needs a restart.
- **Back to the career menu after the series:** as soon as the series card is over, the hub takes the foreground back (can be switched off).
- **Fixed: the game stayed behind the hub when Rocket League had to start first.** Rocket League now also comes to the front once the match is loaded, so the countdown no longer runs (and the bots no longer play) while you are still in the hub. *(tested in code; not checked in game yet)*
- **Fixed: after a series the hub flashed up and was gone again.** The hub's window was only put "on top" for a moment while Rocket League kept the focus; it now also takes the foreground itself, the way the game does at a match start. *(tested in code; not checked in game yet)*
- **Every window has a ✕** to close it with the mouse, and a click next to the window closes it too.
- **Inbox:** the chat list is as wide as the message list, previews show two lines instead of being cut off, and the open chat is marked gold instead of red. The trust display no longer sits under the ✕.
- **Agency:** the "Contract" tile now shows club, salary, length and the season's prize money instead of being empty.
- **Q/E keys** no longer land on a post's like and repost buttons.
- **Kick Off in the career look:** match preview, settings, jerseys, team management, windows and result in dark with gold, all texts readable. **Difficulty and bots** can be changed right in the match preview with ◀ ▶, the difficulty also in team selection; a "Back" at the top left for the mouse.

**New plugin page** *(done)*
- The list on the left, on the right everything the selected plugin brings: functions, where to find it, what it changes in the game, settings.

**Titles & Prestige**
- **Title selection.** Choose for each player which title is shown above the car, with a preview (Team → Titles). *(built, in-game test to follow)*
- **1v1 & 2v2 titles.** Real RL titles for the winners of the 1v1/2v2 events, retroactively too. *(built, in-game test to follow)*
- **Multiple world champions.** "2x RLCS World Champion" and more. *(built, in-game test to follow)*

**History & Stats**
- **Archive.** Every season, region and event with final standings, prize money and series; RLCS rankings; team pages (Stats → Archive). *(built, in-game test to follow)*
- **Records.** 20 records with a top 10 (match, season, career, team); popup and mail on a new record. *(built, in-game test to follow)*
- **Awards gala.** Ceremony at the end of the season with 9 categories (Squad of the Year, Rookie, Regional MVPs, Golden Striker …), gold titles, "Wheel d'Or", "Super Wheel d'Or" and an all-time ranking. *(built, in-game test to follow)*
- **My career.** Clubs, reasons for leaving, titles and ranking season by season, for players and managers. *(built, in-game test to follow)*

**Match & Rocket League**
- **Rocket League stays open.** No more restart after series and training; the next match starts in the already open game. *(built, in-game test to follow)*
- **Sim the rest.** On the match screen, simulate a running match to the end from the real score, with confirmation. *(built, in-game test to follow)*
- **Car presets.** Up to 8 looks of your own, starting from a pro's look, club colours if you like; in Kick Off as "My car". *(built, in-game test to follow)*
- **Play as a pro.** Start the player career as a real pro of your club, with his photo as the profile picture. *(built, in-game test to follow)*

**Manager career**
- **Esports World Cup.** 15 invitations, EWC LCQ, GSL groups, playoffs, $1'000'000 prize money, a board bonus goal; your matches are real match days. *(built, test in a manager career to follow)*
- **1v1 & 2v2 addition.** Staff enters players automatically if you haven't picked anyone; board goals for the Opens. *(built, test in a manager career to follow)*
- **Staff.** 8 roles with 3 tiers (scout, assistant coach, mental coach, physio, media coach, engineer, youth coach, loan manager), auto-training, HQ unlocks. *(built, test in a manager career to follow)*
- **Youth academy.** 5 levels, talent scouting with a focus, hidden potential, development, signing and loans. *(built, test in a manager career to follow)*
- **Club offers.** Poaching depending on reputation over several seasons, a fresh start after being fired. *(built, test in a manager career to follow)*
- **Club business.** Fan shop, stream studio, bootcamp rentals with requests by mail. *(built, test in a manager career to follow)*

---

## 📋 Planned

Everything builds on the shared career system (condition, relationships, memory), so the features interlock: a rival remembers ranked duels, your head affects the team, a reply on Y changes what the coach thinks of you.

**Player Life**
- **Health in detail.** Sleep, wrist and back, jet lag at LANs.
- **Mental health in detail.** Pressure, motivation and tilt.
- **Weekly plan.** Training, ranked, streaming, content, rest, bootcamp or family.

**Coach & Team**
- **Talk to the coach.** Bring in or kick out players, complain, ask for a break; depending on how much weight your word carries.
- **Talk to the team**: teammates remember what you say; **fights and making up** with decisions.

**Ranked & Training**
- **Warm-up before the match** and **freeplay as training**.
- **Rosters from ranked.** Invites to RLCS teams, recommendations to orgs, rosters with friends, free agents to found one.
- **Teammates remember** why you left; rivals after roster changes, reunions; AI players with their own duos and friendships; one bad game never ruins a good relationship.
- **Player profiles, more.** Former teams, match history, teammate chemistry, friends and rivals.

**Rivals & Challenges**
- **More challenges.** 2v2 challenges, money at stake, the opponent in their real car preset.
- **Creator showmatches** with money at stake.
- **Nemesis.** The rival bot adapts to your style.
- **Weekly challenges** and **sponsor goals**, judged on real match stats.
- **Clutch moments.** Pressure scenarios like "0:2, 90 seconds left".
- **Ironman mode.**

**Y, Media & Story**
- **Trends, memes, leaks and rumours** on Y; more creator accounts.
- **Sketchy offers.** Lots of money, but your account can get hacked; 1v1 against the hacker or pay an expert.
- **Event chains with decisions.**
- **Press conferences**, **streaming career**, **fan events & merch**, **transfer deadline day**.

**History & Stats**
- **Achievements with rewards** (Bronze, Silver, Gold), each with a small attribute bonus.
- **World MVP and records over all regions**, from the World stats numbers.
- **Season Wrapped**, **Hall of Fame** with a farewell ceremony, **heatmap & kickoff stats**, **goal of the month**.

**Competitions**
- **Season 2026/27 like the real one.** Club Kickoff instead of Majors, more matches.
- **Real teams, up to date.** Teams from the real Kickoff qualifiers, current logos, the RL logo as a fallback.
- **Invitationals** with hidden conditions, accept or decline, prize money.
- **Tournament builder**, **home advantage**, **meta patches per split**, **Road to Pro**, **historical mode**.

**Match & Rocket League**
- **Timeouts with tactics.** A one-minute countdown, switch the play style, the bots play differently afterwards.
- **Watch instead of play** with a selectable bot play style for your player.
- **Away on Orange** and **quick sim to a date**.
- **Match rating from real games**, **training packs count**, **replay coach**, **new drills**.

**Club & Staff**
- **Small start.** Small clubs start with just one staff member.
- **From player to coach to owner.**

**Menu & Platform**
- **Player cards & better ratings** in the squad and in the match preview.
- **Italian and Polish**, complete and translated by people.
- **Menu themes**, **couch transitions** (the hub comes to the front automatically after the series).
- **Plugin browser** in game.

---

## [0.3.0-beta.26] – No more freeze at the start of a match (2026-12-26)

The most important fix: Rocket League could freeze as a match started. New are detailed player and club profiles, and you can move your stream chat.

**Fix: Rocket League froze as a match started** (spookems)
- BoostHub loads your profile picture for the match. At a bad moment that stopped the whole game, picture and sound. It can no longer happen there.
- If Rocket League ever stands still for more than 12 seconds, BoostHub's log now says where. Please send it to us then.

**Player and club profiles** (idea by mafe)
- **Players:** every season with club, overall, games, goals, assists, saves and MVPs, every move with its transfer fee, and the titles they won.
- **Clubs:** titles and places, world rank and points of every season, and who came and went for how much.
- In a career that is running already, overall and fees begin with this update. Clubs, numbers and titles of earlier seasons are there.

**Your stream chat in Rocket League**
- **Put it where you want:** on your stream's page, drag it on a small screen or pick one of eight positions. It works with a controller too.

**More fixes**
- **Chats have a Back button.** With the mouse there was no way out of a conversation.
- **A chat with your staff no longer covers** the other chats you open.
- **The search in the settings** (menu inside Rocket League) is empty again when you change the tab.

**Good to know**
- Part of this update is the plugin for Rocket League. Close Rocket League, start BoostHub once and then play.
- In a career together, everybody should update, so that all see the same profiles.

---

## [0.3.0-beta.25] – Your preset stays on your car (2026-12-26)

Three bugs you reported are fixed: presets that disappeared, quick chat that changed the tactic, and a pause that closed by itself.

**Car presets** (Sai6ix and others)
- **Fix: your preset was gone as soon as you left the garage.** The preset you build or change is now active at once. Only looking at one changes nothing.
- **Free play:** you drive your active preset in every arena. You can switch this off under Settings → Car presets.
- **Drills and Heatseeker** use your preset too.

**Quick chat and pause** (poggerinho)
- **Fix: quick chat on 1–4 also changed the tactic or the kickoff.** With tactics and kickoff calls on your own keys, 1–4 are only quick chat again.
- **Fix: the pause closed by itself** after less than a second when you opened it with Escape.
- **Fix: holding F to forfeit did nothing.** It works again while you are behind, also with your own key. You can hold the mouse on "Forfeit" too.

**Good to know**
- Part of this update is the plugin for Rocket League. Close Rocket League, start BoostHub once and then play.
- If you join a friend's match, you still drive your own Rocket League car. In Rocket League's custom training packs too.

---

## [0.3.0-beta.24] – Careers stuck on one day go on (2026-12-26)

A small update: a career can no longer get stuck because a team in a cup has no players.

**Career**
- **Fix: "This day could not be worked out", again and again** (Kill-You). Whoever signed with a club in Road to Pro could still be entered in a cup with the old free agent team. That team no longer exists, and on its match day the career stopped.
- **Already stuck? Press "To the match" again.** The team without players loses without a game, and your career goes on.

**When BoostHub closes by itself** (mafe)
- **An empty window loads itself again** after a crash of the window, and your career stays open.
- The reason is now in `logs\core.log`. If BoostHub disappears altogether, the next start notes it there. Please send us that file.

**Good to know**
- mafe's crash itself is not solved yet: the log did not show a reason. This update helps us to find it.

---

## [0.3.0-beta.23] – French, legendary teams, RLCS rosters of your own (2026-12-26)

BoostHub speaks French, 60 famous orgs of the past are back, and RLCS History can turn out differently.

**French** (M8 Poulet)
- **BoostHub is in French:** menus, settings, messages, mails and news, more than 11,000 texts. Pick "Français" in the game's settings under Language.

**60 legendary teams** (put together by M8 Poulet)
- **FlipSid3 Tactics, iBUYPOWER, Gale Force, Mock-It, Cloud9 and 55 more** with their old players, colours and coaches, in every new career. Careers already running stay as they are.
- Nobody is taken away from a club of today, and teams that still play keep today's roster.

**RLCS History** (PaLeRider)
- **Rosters, your choice when you start:** as it was, free (players stay, leave and sign between seasons), or a fantasy draft with three picks of your own.
- **Your own club logos:** Settings → RLCS History → "Your own club logos" opens a folder for your pictures.
- **Fix: NRG and Cloud9 no longer get stuck in the open qualifiers.**
- **Fix: open qualifiers and The Grid no longer count for stats and records.**
- Events have their real names (RLCS, RLRS, Promotion), and about 600 players have their flag.

**Kick Off** (PaLeRider)
- **Clubs of any season, also against each other:** FlipSid3 Tactics of Season 1 against Cloud9 of Season 6.

**Ranked**
- **Fix: a profile picture stayed in your club's matches, or a face in ranked,** until Rocket League was closed.
- **Fix: club mates who were not in the match wrote in the chat of a ranked 3v3** (Sai6ix). It happened with a RL Career Hub older than 0.2.0-beta.38.
- The title on the new player banners can be read on every colour.

**Good to know**
- Player banners show in the goal replay. With Rocket League's own "skip goal replays" on, there is none.
- Not played in Rocket League yet: a Kick Off match with clubs of past seasons, a season with free rosters, and the legendary teams. Tell us how they look.
- The French texts were not read by a native speaker yet. Something sounds odd? Tell us on Discord.

## [0.3.0-beta.22] – Ranked with profile pictures and banners (2026-12-26)

Your own MMR no longer flickers, everybody in ranked has a profile picture and a banner of their own, and our Discord is one press away.

**Scoreboard** (Super Shad)
- **Fix: your MMR, clan tag and name flickered** on Rocket League's scoreboard, twice a second and only in your row.
- **Fix: with a clan tag your own MMR was missing** in the default setting.

**Ranked** (Riesxz)
- **Everybody in a ranked match has a profile picture of their own** on Rocket League's scoreboard instead of their face, one of BoostHub's 240.
- **And a player banner of their own** behind the name when they score. A player looks the same in every match.
- In your club's matches the faces stay, and so does a picture you chose yourself. Matches with friends keep the faces for now.
- Not for you? Settings → Ranked → "Profile pictures and banners".

**Our Discord**
- **A Discord card in the main menu** inside Rocket League, a button in the hub's own window and "Our Discord" in the game menu. One press opens the invite in your browser: new versions, announcements, bug reports.

**New career** (ale)
- **Fix: "New career" out of a running career asks for the mode** (Saves → New career). It went straight to the clubs before.
- **A RL Career Hub that is too old for the modes says so,** with a button to the newest version.

**Smaller things**
- The main menu inside Rocket League changes its language at once.
- When a day cannot be worked out, the message says where to send the log.

## [0.3.0-beta.21] – The dark layer is gone, the uninstall works (2026-12-26)

Four fixes for things Gash told us about: a dark layer over whole pages, a slider the mouse could not move, dates over names, and an uninstall that cancelled itself.

**Pages you can read again** (Gash)
- **Fix: a dark layer lay over the World Cup, Kick Off, the club choice and the finances** in the hub's own window. It came from the menu inside Rocket League and now stays there.
- **World Cup:** every match is one line inside its card again, the away team included.
- **Finances:** the slider works with the mouse again.
- **The grey boxes on the right arrows are gone.**
- **Season calendar:** the date no longer runs into the event's name.

**Uninstall** (Gash)
- **Fix: "Uninstall RLC BoostHub.bat" cancelled by itself** before you could press a key, on every PC. Now press 1, 2 or 3 and it goes on.

**Smaller things**
- Scroll bars in our look in the season calendar, the draft, Road to Pro and the co-op chat.
- The two letters of a player without a picture sit in the middle again.
- In Rocket League on 4:3 screens a long page title no longer runs into the box with your name.

## [0.3.0-beta.20] – Rocket League no longer feels slow, bots write in tournaments (2026-12-26)

Three fixes for things you told us about: Rocket League that felt slow, bots that never wrote in tournaments, and friends who were online but did not answer.

**Rocket League feels like Rocket League again** (ale, Riesxz)
- **Fix: Rocket League could run without your account** when BoostHub had opened it: at most 60 frames a second, a field of view of 90 and the standard camera instead of your settings. Car and ball were as fast as ever, but it felt slow, until Rocket League was closed.
- **BoostHub now opens it with your account:** it tries a second time when Epic does not open the game, waits until Steam is signed in, and opens a Rocket League without your account again, never during a match.
- **If it still happens, you see it:** a message, and a gold dot on the Rocket League button at the top. A click opens the game again.

**Bots**
- **Fix: your team-mates talk in the Opens, Majors, LCQ, Worlds and the EWC again** (Jalon). Their quick chat was off there, whatever you had set.
- **New switch "Also in RLCS and EWC tournaments"** (Settings → Bots → Quick chat), on by default.
- Opponents only write with "Opponents too", so in 1v1 nobody does without it. The setting says so now.

**With friends**
- **Fix: a friend was "online right now", but going into their career got no answer** (AlexTweakZz). A PC clock that was more than two minutes off was enough. BoostHub now takes the right time from the servers, whatever the PC's clock says.
- **BoostHub knocks again** when the first try gets lost, and over a second way.
- Both of you need this version.

## [0.3.0-beta.19] – Replays of your matches (2026-12-25)

One fix, found through a question from Will: replays of your matches are saved now.

**Replays**
- **Fix: replays of career matches were never saved.** RL Career Hub is meant to save every match it starts, but BakkesMod refused its commands for it. BoostHub now sees to that before each match.
- **Where they are:** `Documents\RL Career Replays`, one folder per career, named after the teams.
- **Matches with friends** are not saved yet. Matches you played before this update have no replay.

## [0.3.0-beta.18] – MMR on the scoreboard, Rank X in 6Mans (2026-12-25)

Two wishes from Jalon: everybody's MMR on the scoreboard, and Rank X in 6Mans.

**MMR on the scoreboard**
- **Everybody's MMR stands left of the name:** `[1650] [GG] slipz`. On Rocket League's own scoreboard (Tab), with the medals and on the podium. The names over the cars stay as they are.
- **In ranked, 6Mans and the cups of Road to Pro.** Club matches have no MMR and do not change. In placement matches yours is not shown.
- **With friends** everybody sees it when they have this version too.
- **New setting: "MMR on the Tab scoreboard"**: Settings → Rocket League → Car presets. The MMR (default), rank and MMR (`[GC2 1650]`), or off.

**6Mans in Road to Pro**
- **Rank X, between A and S,** as on RL6Mans: A is 1950 to 2099 MMR, X 2100 to 2249, S from 2250 on. With its own crest and table.
- **In careers you already play** the players who belong there move to Rank X on the next day of your career. You keep the rank you earned.

## [0.3.0-beta.17] – Lost results, training in fullscreen, fairer bots (2026-12-25)

Your reports from the last two days: ranked results that got lost, training in fullscreen, bots on Beginner, titles on the scoreboard, and a better way up on the Road to Pro.

**Ranked**
- **Fix: "No result recorded" after a match you had played to the end** (PaLeRider). When the next match took longer to load, BoostHub took it for one you had left and stopped recording.
- **New setting: "Free agents in ranked"** (1ocal): Settings → General → Ranked, in the menu inside Rocket League under Settings → Ranked & online. Off: only players with a club and your co-op friends are on the leaderboards and in your matches. Where nobody with a club fits your MMR, nameless opponents play. On by default.

**Bots**
- **Fix: opponents on Beginner defended almost perfectly while your team-mates hardly touched the ball** (SUiTRiC). Weak bots now play as strong as their rating says. On Professional weaker players react a little later; in ranked, bots below Platinum are stronger than before and those just above a little weaker.

**Training**
- **Fix: a drill stayed at "Loading the course and getting your car ready"** when Rocket League ran in fullscreen or was minimised (PaLeRider). It is borderless while a drill runs and goes back to your fullscreen after it.
- **Fix: an A in training, then an F when simulating** (PaLeRider). A simulated drill gets at least the grade you have played in it yourself; on a harder map one grade less per level. It still counts for half.

**Road to Pro**
- **Won series raise your overall** (after PaLeRider's report): cups, 6Mans and trials, more with goals and assists, at most as much as two full series a week. A loss costs nothing. You can switch it off: Settings → Career → Road to Pro.
- **Fix: points from training got lost** once you had an official rating but no club.

**Match**
- **Fix: only your own title showed on the scoreboard** (Super Shad). Everybody's is there from the first moment, also in Mixed Duos, the Captains Draft, ranked and cups.
- **Fix: pros on the wrong team in the preview before a Mixed Duos match** (Super Shad). The match itself was always right.

**Good to know**
- It is a beta. All of it passed our tests, and the training fix was seen in Rocket League; most of the rest has not been played there in a whole match yet.
- Something is still wrong? Send us `logs\core.log` in a private message.

**Thank you** to PaLeRider, Super Shad, SUiTRiC and 1ocal for the reports and ideas.

## [0.3.0-beta.16] – RLCS History, now entirely BoostHub (2026-12-25)

Built anew from the ground up: nothing to download, no ZIP, everything is included.

**RLCS History** (New career → RLCS History)
- **Everything included.** The first version needed the ZIP of another add-on for crests and photos and was built on its season engine. Engine, records and pages are BoostHub's own now.
- **The real numbers of every season** since 2016: dates, prize money by place, points, line-ups, and how many clubs each region sent to every Major and World Championship.
- **Ratings from real results.** Worked out from about 24,000 real series: Gale Force are the team to beat in 2017, Karmine Corp in 2025.
- **Clubs change players as they did back then,** between Fall, Winter and Spring or between the Majors. Whoever you sign stays with you.
- **The arenas each season was played on,** and no Fennec before the end of 2019.
- **Real photos and crests** for the pros and clubs your game knows, drawn crests and portraits for the others.
- **Clearer season pages:** headings by split, stages called what they are, and where every place leads.
- **Faster and smaller:** 16 seasons in a third of the time, the save is 29 instead of 46 MB.
- **You get older by the calendar,** not with every season.

**Good to know**
- A career you started in v0.3.0-beta.15 goes on. Its finished seasons stay, the season you are in starts again.
- It is a beta: all 16 seasons were simulated and one was played through in the hub, but nobody has played a season by hand in Rocket League yet.
- Early qualifiers are simplified, and ratings are numbers for a game, not a judgement of real people.
- The records end with the 2027 Kick-Off on December 13, 2026.

**Thank you** to PaLeRider for the idea, to the author of "RLCS Historical Career" who showed how much fun it is and let us start from it, and to the Liquipedia contributors (records under CC-BY-SA 3.0).

## [0.3.0-beta.15] – RLCS History: a career through the real RLCS (2026-12-25)

Start in Season 1 in April 2016, or in any season after it, and play your way to 2027.

**RLCS History** (New career → RLCS History; asked for by PaLeRider)
- **16 real seasons in one career,** from Season 1 to the 2027 Kick-Off, as a player or as the manager. Pick the season, the region and the club.
- **Every season as it was:** clubs, players, regions, calendar, transfer windows and formats. Open qualifiers, League Play, the Rival Series with promotion and relegation, The Grid, Swiss stages, Majors and Worlds.
- **You change history:** your results decide who qualifies. After an event you see who won it back then.
- **Everything BoostHub has works with it:** archive, records, world stats, career history, the RLC Awards, titles with their real names, prize money.
- **Arenas, cars and decals of the time,** and bots that get better from season to season if you want.
- **Crests and photos of the time** from your own "RLCS Historical Career" ZIP: leave it in Downloads and press "Load crests and photos of the time" on the start page. Without it BoostHub draws crests in the clubs' colours.

**Thank you**
- To the author of **RLCS Historical Career** for the permission to build on the season engine and the data, to the **Liquipedia** contributors for the records, and to **PaLeRider** for the idea.

**Good to know**
- It is a beta. All 16 seasons were simulated in one career and one match was watched in Rocket League; nobody has played a season by hand yet.
- The 2027 season ends with the Kick-Off on December 13, 2026. The records end there, your save stays.
- Ratings and prize money of the early years are estimates.

## [0.3.0-beta.14] – Playing with a friend, second round (2026-12-25)

Cups, contracts and rewards with a friend, training in the open Rocket League, and your preset in every match. **You both need this version.**

**Playing with a friend** (reported by PaLeRider)
- **Fix: the next cup started without your friend** after your own BoostHub had been restarted, for example by an update.
- **Fix: a contract for you and your friend together could be refused** ("Roster changed or a release is missing"), or the club said it had no place left.
- **Fix: no MMR for the one who joins** after the host had started a new career.
- **What you play on a friend's Road to Pro counts in your own career too:** 6Mans points and rank, your share of the prize money, and what clubs have seen of you. Have your own career open when you join.
- **Or keep your world and your friend's separate:** Settings → Ranked → Playing → "Games with friends count here too", on by default.
- **Fix: unlimited jumps in a lobby with a friend.** The host's saved private match rules stay out now.
- **Fix: no connection on a PC without IPv6.**

**Road to Pro**
- **Choose how long a series is:** Settings → Career → Road to Pro. Cups outside the RLCS and 6Mans, each Bo1, Bo3 or Bo5. The RLCS follows the career's own "Series length".

**Training**
- **Fix: "Rocket League is open in normal mode"** at every drill, Heatseeker and free play, until you had played a match with bots.
- **The menu comes back by itself after a drill,** and a match right after it starts as usual.

**Garage and streams**
- **Fix: a pro's look or another preset did not appear in the match** (champ). "Take this look" also makes it the active one at once. Friends who join a match still drive their own car from Rocket League.
- **Fix: LIVE stayed on** after you opened another save.

**Thank you**
- **PaLeRider** and **Jalon** join the crew as testers.

**Good to know**
- It is a beta. Matches with friends were tried with a stand-in for Rocket League, not yet with two PCs.
- Something does not work with a friend? Send us `logs\core.log` of **both** of you, in a private message.

## [0.3.0-beta.13] – More frames in the menu, no lost first minute (2026-12-25)

The menu inside Rocket League needs far less of a slow PC, and games with friends no longer start with a minute that does not count.

**Performance**
- **The menu on a slow PC: 85 frames a second before, 317 now** (measured on a PC made slow on purpose). Rocket League drew the whole arena behind the menu all the time. When it runs below 55 frames a second, the arena stands still as a picture until something moves. You choose it yourself in Settings → Menu in the game → **"Still background"**: automatic, always or never.
- **The hub takes much less of the processor** on such a PC: 13 % of a core instead of 153 % while the menu rests.
- **Laptops with two graphics cards:** the hub asks for the fast one now, where Rocket League runs.
- **Less work during a match:** the item pictures for the garage wait until it is over, and the hub no longer reads its plugin file several times a second.
- **Fix: on some PCs BoostHub asked Rocket League for the same 2733 item pictures every 90 seconds,** also in a match.

**Playing with friends**
- **Fix: with "Original bots" on, every game waited a full minute** for bots that never answer, and was then put back to 0:0. It is about 15 seconds now. The host needs this version.
- While a game with friends runs, the hub goes before other programs, so the connection does not wait when your PC is busy.

**Good to know**
- It is a beta. The menu was measured in Rocket League; the shorter wait with "Original bots" and laptops with two graphics cards were not tried in the game yet.
- Still low FPS or a bad connection? Tell us, and send us `logs\core.log` in a private message. With a friend: from **both** of you.

## [0.3.0-beta.12] – Cups and contracts with a friend (2026-12-25)

Cups and contracts with a friend work again, also from the menu inside Rocket League. **You both need this version.**

**Playing with a friend** (reported by PaLeRider)
- **Fix: a cup with a friend said "running in Rocket League", and nobody got in.** When your friend's Rocket League was loading at that moment, BoostHub took it for one that did not open and never looked again. After three minutes the match started without them. Now it starts as soon as your friend's game is there.
- **Fix: no club's offer could be accepted** with a friend in your Road to Pro team ("roster?.includes is not a function"). You sign together now.
- **The page says what really happens:** whom it waits for and why, when the lobby opens and when the bots come. Do not want to wait? **"Play without ..."** starts at once.
- **Fix: the days did not go by** when your friend only stood in the menu inside Rocket League. They counted as "in training".
- **A start that fails says why,** and you can start again right away.

**Good to know**
- It is a beta. Tried with two Rocket Leagues on one PC up to the lobby, not yet with two PCs.
- It still does not start with your friend? Send us `logs\core.log` of **both** of you, in a private message.

## [0.3.0-beta.11] – Updates come before the game (2026-12-24)

**Updates**
- **An update goes in before Rocket League opens.** BoostHub looks for a new version when it starts, loads it and restarts by itself. The title shows how far it is. Before, the update came when you were in the game already, and everything had to start again.
- **You never have to wait for it:** "Start without the update" opens the game at once. Without internet, or when a download stands still, it opens by itself after a moment. The update goes in at the next start.
- This version itself still comes the old way. The one after it is the first that goes in before the game.

**Fix**
- **The cursor no longer jumps while you write** in the search of the settings, the market, the world stats, the garage and the editor. "Update" became "ateUpd". No red lines under names any more.

**Good to know**
- It is a beta. If Rocket League is open already when you start BoostHub, updates work as before.

## [0.3.0-beta.10] – Editors that can do everything, and the World editor with every club (2026-12-24)

Change every player, club and whole regions of your career, and build your own world with all the clubs of World plus.

**The career editor**
- **Whole regions stronger or weaker in one go,** from −30 to +30, new talents included.
- **Every player has more to change:** name, country, contract, wage, role, injury, experience and stats.
- **Create players, remove them and bring them back.** Clubs have their coach and wage budget too.
- **You find it now:** Game menu → Editor, first in Settings → Career, and "Change in the editor" on every player's page.
- **Choosing a club has a search and a tab for each region.**

**The World editor** (main menu → More)
- **Every club of World plus is in it:** 239 instead of 16 per region, with crests, faces and free agents. A career from your own world has all of them.
- **Fix: "Upload a logo" and "Import a world" did nothing inside Rocket League.** The Windows window opened behind the game. The menu shows your newest pictures and files itself now, also for profile pictures and player photos. Exports go to Downloads.
- **Fix: the buttons did not react or jumped around with a controller.** Both pages are new and work like the rest of the menu: L1/R1 for the regions, a search for clubs and players.

**Fixes**
- **Install.bat no longer looks as if it hangs.** Your saves come first, the community bots (over 2 GB) have a line with percent, and a window that was closed goes on where it stopped.
- **A day that cannot be worked out says so,** and `logs\core.log` has the reason. Before, "To the match" and "Days" only jumped back.
- **Long lists in a window can be scrolled with the mouse.**

**Good to know**
- It is a beta. The editors were tried in the hub with mouse and controller, not yet inside Rocket League itself.
- **"To the match" still does not move on for you?** Send us `logs\core.log` from the folder "RL Career Core" in your Documents, and your save.

## [0.3.0-beta.9] – Rocket League runs smoothly behind the menu, and 83 fixes (2026-12-24)

The menu inside Rocket League no longer slows the game down, and the whole app went through a test from the first page to the last: 83 things are fixed.

**Rocket League runs smoothly behind the menu**
- **Fix: Rocket League could drop to 3 to 15 frames a second while the menu was open.** The menu asked Windows for all four controllers in every single frame, and an empty place can take very long to answer when a driver or a controller program is in between. The game waited for it every time. It never waits now.
- **Far less load on your processor:** about a third of a core for the menu instead of almost two. BoostHub tries the faster way by itself and uses it from the second start on.
- **More power for your match.** The menu went on at full speed behind it; now it hardly draws at all while you play.
- **A small hitch five times a second is gone.**

**Careers and saves**
- **A damaged save no longer keeps BoostHub closed.** The career comes back from its copy or a backup, and Setup names the one that is damaged. A career that cannot be saved says so.
- **Staff, academy, titles and settings are saved at once,** not only with the next day.
- **Earlier seasons are back** in the archive and the world stats.
- **A closed club no longer stops the career.**
- **Players can accept sponsors,** and your transactions show all of your money.
- **"Ask for more" shows the real chance** of the sum you set.

**The menu**
- **"Days" works,** the awards ceremony can be skipped, and Space and Tab do what stands next to them.
- **"Back" leads to where you came from.**
- **A drill that did not start says why** instead of leaving the menu half empty.
- **16:10, 4:3 and 5:4 screens:** squad, settings, changelog and match report no longer lie on top of each other.
- **No page gives away a rating you have not scouted.**
- **Many sentences were still English** in Polish, Portuguese and Russian. They are translated.

**Garage and playing together**
- **Paint finishes have their pictures,** and only cars and parts that your Rocket League has can be picked.
- **Friends see the crests of your own clubs at once,** a friend whose BoostHub crashed is noticed soon, and "With friends" says when it is your internet.

**Good to know**
- It is a beta. The slow game was rebuilt here with a slowed-down controller driver, not on the PC it was reported from. Not tried yet: AMD and Intel graphics.
- **Still slow for you?** Send us `logs\core.log` from the folder "RL Career Core" in your Documents: it now says which part takes the time.

## [0.3.0-beta.8] – The menu inside Rocket League, for everybody (2026-12-24)

The new BoostHub opens right inside Rocket League. Until now it was for supporters with a code; from this version on everybody has it. This list is what is new since 0.3.0-beta.2, the last version for everybody. The details of each step are under 0.3.0-beta.3 to 0.3.0-beta.7 below.

**Before you start:** the menu needs **BakkesMod**. After the update BoostHub opens Rocket League by itself and shows up in it; the first time takes about a minute. You prefer the window? Settings → Rocket League & bots → **Menu** → "Own window (old)". Without BakkesMod you get the window as before.

**The menu inside Rocket League**
- **Your car in the arena, the whole career around it.** Made for controller, keyboard and mouse, two clicks to a match.
- **Every page is there:** career, team, transfers, competitions, Road to Pro, stats, money, Y, mail, settings.
- **Free play while you search a ranked match,** and free play from Training in the arena you choose.

**The garage works like in Rocket League**
- **Every car, decal, wheel, paint and colour is on your car at once,** and it drives like it should.
- **Every item has its picture,** and a decal list shows only the decals of your car.
- **Your preset comes along into career matches,** car included.

**A career together**
- **One world for you and your friends:** everybody with their own player, contract and path, at the same club or against each other, with one calendar.
- **Clubhouse, team training, team meeting before a match, a goal you choose together, training camps** and a real chat.
- **Road to Pro with a friend:** cups, 6Mans, trials and the first contract together.

**New**
- **A fuller season:** 1v1 and 2v2 cups, drafted teams and other formats, on one Events page.
- **World plus with 212 clubs** and drawn portraits.
- **Editor: the ranked MMR of every player,** not only yours.
- **PR campaigns** for new followers, and Y in a new look.

**Fixes of this version**
- **Ranked could hang for good** (quindub). When a match broke off or did not get started, the screen stayed on "Live in Rocket League" or "Loading the match" and nothing else could be started. Now it says why and offers "Start again" and "Simulate". The same in 6Mans.
- **With a Rocket League that BoostHub had not opened, no match started from the menu in it.** It is opened again the right way by itself, and the match goes on.
- **1v1 and 2v2 cups in the manager career** (mafe): the match preview said 3v3 and showed an empty third place, and the player who was not entered lost morale as if he had been benched.
- **Pictures were missing in the garage** for a third of the cars, wheels and decals.

**Fixes since 0.3.0-beta.2**
- Rocket League could crash at the start of the first match after an update of BoostHub.
- After a second match in a row the end screen showed the first one's score and players.
- A friend could not get into a co-op match: "Password does not match".
- A match length under 5 minutes did nothing in a match with friends.
- In a career match your preset's car stayed at home.

**Good to know**
- It is a beta. Not tried yet: a Steam PC, screens other than 1920×1080, many people in one career.
- Something is wrong? Send us `logs\core.log` from the folder "RL Career Core" in your Documents: it now also says why a match did not start.

## [0.3.0-beta.7] – Back to the menu in Rocket League, the training's bar, every player's ranked MMR (2026-12-24)

For supporters and testers, like 0.3.0-beta.6: with your access code it comes by itself, otherwise Settings → Updates → **Enter a code**.

**Fixes**
- **From the hub's own window there was no way back to the menu in Rocket League** (Super Shad). Since 0.3.0-beta.4 the window no longer knew that you are a supporter or tester, so "Menu in Rocket League" was missing behind your picture. It is back, and it is now also a button in the window's main menu and on the card where "Your code is active" stands. If you are stuck on an older version: F10 → General → Rocket League & bots → "Menu in the game (supporters)" → Menu → "In Rocket League", then start BoostHub again.
- **Training: inside an area the bar at the top stays** (Wingzxyy). In Mechanics, Shooting, Defense or Teamplay it lists the four areas, and 1 and 3 (LB and RB) go to the next one. Before, the bar was gone there and you had to go back first.

**New**
- **Editor: the ranked MMR of every other player** (Wingzxyy), in 1v1, 2v2 and 3v3, on the player's page. He plays ranked at that strength from then on: the ladder does not pull him back to what his rating says. His rating in the team stays as it is. Good for a friend you made as a player who is Champion 3 in real life.

## [0.3.0-beta.6] – A garage that works, the whole season and the Road to Pro for two, in the menu inside Rocket League (2026-12-24)

For supporters and testers, like 0.3.0-beta.5: with your access code it comes by itself, otherwise Settings → Updates → **Enter a code**.

**The garage inside Rocket League works**
- **Pick a car, a decal, wheels, a paint or a colour, and it is on the car at once.** Before, decals did not show at all, the two colours did nothing, and after two changes the game stuttered, the car glowed and boosted twice as hard. A look now goes to you as the player and one fresh car comes in the same place, built the way Rocket League builds every car. It handles exactly like in Rocket League.
- **Paints of single parts show:** a crimson body, white wheels, a lime decal. They are only offered for parts Rocket League can paint.
- **Every item has its picture,** also every newer car, wheel and decal such as the Aston Martin DB5 or the Nissan Skyline: about a third were missing. Rocket League reads them itself and hands them over, once, in about three minutes while it is in its menu or in free play.
- **A decal list shows the decals of your car,** no longer those of other cars.
- **In a career match your preset's car comes along** (champ). Decal, wheels and paints did, the car itself stayed your own: a Fennec preset drove as your Octane.
- **"Take this look" on a pro's design wears it at once;** before, the next match was played in the old car.
- **The platform fits the car that stands on it.**

**New**
- **Everything of December 23 is in:** the fuller season calendar with drafted teams and other formats, Road to Pro with a friend, World plus with 212 clubs and drawn portraits. The details are under "In Progress" above.
- **The season calendar is part of the Season page.** Competitions → Season → Events lists the whole season in its five acts, with every special event. The selected event says what it is and has its buttons: accept, decline, open the tournament, the Midweek Series table (Square / X). No extra tab, no page in another look.
- **The draft of an event with drafted teams** is a part of the tournament's page: the players left on the left, the teams so far on the right, the big button drafts.
- **Road to Pro together has its pages in the menu:** "Together" with what you play next, the team's chat, your numbers and your series; the friend's part on the overview, cups, 6Mans, team and career pages; the friend's own view of the road. The career setup has "With friends" for it.
- **On the Road to Pro friends walk in your own team; a career together begins with the first contract.** Until then there is no clubhouse, and your friend is offered the road, not a life at a club of their own.
- **Socials open on Y**, where there is always something to read, and a post of today no longer says "today" in every line.

**Fixes**
- **Joining a friend's career could load without end** (champ). When the friend had another career open than the one you share, the menu still offered to go in, and their hub never answered: the loading screen stayed for 90 seconds. The door is closed now and says why, a hub that cannot let you in says so at once, and after 20 seconds of silence you get a clear message. Only tried between stand-in hubs so far.
- **A hub that was closing could open its co-op connection once more and leave it open.**
- Tournaments in the gauntlet, lives and region against region formats showed an empty bracket page before their draw; a drafted team appeared under the name of the club that carries it.
- With the co-op plugins off, a message in the menu could stop later messages from showing.

## [0.3.0-beta.5] – A career you decide together, and a clearer menu (2026-12-23)

For supporters and testers, like 0.3.0-beta.4: with your access code it comes by itself, otherwise Settings → Updates → **Enter a code**.

**A career together: you decide things together now** (host and friends need this version)
- **Team meeting before every match:** everybody says how to play it, press high, keep the ball or counter-attack. Every club has its own way of playing: the right answer makes the whole team stronger, and a team that agrees plays even better. The locker room says whether the plan worked.
- **One goal for all of you:** choose it together (wins, a streak or trainings), see how far you are, and everybody gets a bonus and new followers for it. The next one is bigger.
- **Moving clubs together:** when one of you signs somewhere else, the other one is asked whether they come along.
- **You and your friend:** matches, wins, goals and assists side by side. Round numbers make the news and Y.
- **Training camp:** at the club, by the sea or overseas. Everybody chips in, the squad comes back closer and stronger. If the money does not come together, everybody gets theirs back.
- **Your day together on the home screen:** who is here, what they are doing, and what is still to do today.
- **The career with a friend is always in the main menu:** first when they are in it right now, and with the reason when you cannot go in yet. Before, it was left out without a word, and all you saw was your own career. In a career of your own you are told when a friend is waiting in the shared one.
- **A team-mate's stream chat** shows in your Rocket League while you play together, when you are not live yourself.
- All of it works with the club's other players too when you are on your own.

**New**
- **PR campaigns** (Wealth → Luxury → PR): an agency brings you new followers for some weeks, in three sizes.
- **Y is rebuilt in the menu's own look:** a timeline like on Twitter. Your places on the left, the posts in the middle, search, rivals and open 1v1s on the right.
- **Free play from Training works inside Rocket League:** choose an arena, the menu makes room and you drive. Hold the key and you are back.
- **Every message in one place,** bottom right, in one look.
- **Your own team is taken at once:** make it, and you are on the last step with it.
- **Road to Pro: the start in ranked has a page of its own,** so nothing scrolls out of sight any more.

**Better**
- **You always see what is selected:** one red light, and "Back" leads to the button you pressed.
- **Lists, sliders and colours are the menu's own:** they close when you press beside them, and a slider follows the mouse however fast it is.
- **The keyboard on the screen is off:** you type on your own keyboard. Settings → Rocket League & bots → "Keyboard on the screen" brings it back.
- The window for your own team fits on the screen, the live sign looks like one, and texts stay inside their buttons.

**Fixes**
- **A friend could not get into the match: "Password does not match".** Rocket League asked for the password of a private match the host had made some time before. The host lets a friend of the match in now, whatever Rocket League has saved.
- **After a friend had restarted BoostHub, they stood alone in the shared career:** the host kept talking to their old address, and the next match did not start. The host follows them now, and what got lost on the way is sent again.
- **With a controller, lists to choose from opened behind the menu:** the settings of a new career could not be changed.
- **"Your own team" and a club looked selected at the same time.**
- **The question before the kickoff lay over the old preview;** now Back leads to the match preview.
- **A 1v1 or 2v2 cup showed the whole team** in the match preview.
- **An RL Career Hub that is too old for 1v1 and 2v2:** the message says what to do, and once RL Career Hub is updated, BoostHub offers to move to it right in the menu. "Waiting for BakkesMod and the career plugin" no longer stays on the screen.
- **A friend who joins your career earns what others of their strength earn.** On their first day they had a star's wage, more than the best players of the club.
- **The day waits until everybody has left the locker room.** When all were done already, it went on right after the final whistle and the match was missing from your story.
- **The money at the top** is right at once after you pay for something together.
- **Messages no longer cover the buttons** on the screen before a match, and a rank's emblem stays beside its name.
- **Your own worlds** are a list when you choose a club; before, they ran out of the screen.
- **Steam:** BakkesMod starts together with Rocket League when BoostHub opens it, not 20 seconds later (not tried on a Steam PC yet).

## [0.3.0-beta.4] – Fix: the first start inside Rocket League (2026-12-23)

For supporters and testers, like 0.3.0-beta.3: with your access code it comes by itself, otherwise Settings → Updates → **Enter a code**.

**Fixes**
- **Rocket League was open when BoostHub restarted into its new menu:** nothing appeared, only the music played. Rocket League now starts once more by itself when it is in its menu or in free play. When you could be in a match, BoostHub asks first.
- **The same when Rocket League was opened without BoostHub** (BakkesMod is not in it then): it says so and offers the restart.
- **The music waits** until the menu can be seen in the game.

## [0.3.0-beta.3] – The menu inside Rocket League and a career together, for supporters first (2026-12-23)

This version is for supporters and testers first: enter your access code under Settings → Updates → **Enter a code** (needs 0.3.0-beta.2 or newer), it is then downloaded and goes in at the next start. Friends in co-op need this version too.

**New** (the menu needs BakkesMod; Settings → Rocket League & bots → "Menu" goes back to the window)
- **The menu inside Rocket League:** your car in the arena, the whole career around it, made for a controller. BoostHub opens right in the game.
- **A career together:** one world, everybody with their own player, contract and path, up to 100 people. At the same club or at different ones, with one calendar for all.
- **Clubhouse, team training, locker room:** call the squad to training, play it out on the pitch, get ready on match day, vote for the best after the match.
- **One code for the whole career**, and "With friends" in the main menu to join.
- **A real chat** with the people of your career and with everybody at your club.
- **Friends, Chats, News:** three clear tabs instead of seven.
- **Free play while you search a ranked match,** and small clicks for every step in the menu.
- **One menu, one design:** player and club profiles, mail, talks, offers, the interview, the match report, scrim and showmatch results and the update logs are pages of the new menu too, and two screens never lie over each other.

**Fixes**
- **Fix: Rocket League could crash at the start of the first match after an update of BoostHub.**
- **Fix: after a second match in a row, the end screen showed the first one's score and players.**
- **Fix: a match length under 5 minutes did nothing in a match with friends.**
- **Fix: a friend whose PC cannot be reached no longer stops the match for everybody:** it goes on with a bot, and both read why.
- **Fix: in a match with friends the bots could have the names of the last opponents,** and a series could go on in the wrong match.
- **Fix: a friend no longer drops out of a series** when the relays between the two hubs are away for a while: the direct link counts too.
- **Fix: a ranked match that waits no longer opens over what you are doing:** it says so and stays under Ranked.
- **Fix: a new player in the starting line-up of a career together** was shown on the bench before the match.
- **Fix: generated player names could spell something rude.**
- **Polish, Portuguese and Russian are complete again:** about 2,300 texts each.

**Good to know**
- The career together was played with two hubs and two Rocket Leagues on one PC, and joining, chat and calendar over the internet relays. Many people at once are only simulated so far. Tell us what you see.
- The world of a career together goes on while its host is there. The host's own 1v1 and 2v2 cups are the host's to play.

## [0.3.0-beta.2] – Early versions with an access code (2026-12-23)

Installs with automatic updates on (and **Beta versions too**) get it by themselves, as always: nothing to do by hand. Otherwise Settings → Updates → **Check now**.

**New**
- **Early access:** Settings → Updates → **Enter a code**. Whoever has an access code gets versions that are not there for everybody yet, and from then on they come like any other update. Without a code nothing changes.

## [0.3.0-beta.1] – Club editor, save backups, co-op and bots (2026-12-23)

Installs with automatic updates on (and **Beta versions too**) get it by themselves, as always: nothing to do by hand. Otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

**New**
- **Clubs in the editor:** change the clubs of your running career: name, tag, colours and logo, transfers, new clubs, delete and bring back (Settings → Editor).
- **Save backups in the menu:** every backup of every career in one place, with "Back up now" and restore. Restoring always makes a new save, nothing is overwritten.
- **Offers through your agent:** "Get me an offer from ..." in his chat, for every club he names.
- **BH_BrainV1**, our own bot as a fourth bot system next to V1 to V3 (experimental, for the lower ranks), and a switch for V1 to V3 exactly as in the original.
- **Ranked duels can end in a showmatch:** a pro you met three times or more may challenge you.

**Co-op** (host and friends need this version)
- **Friends are on your leaderboards** with the MMR of their own career, below the top 100 too. New filter: "Friends".
- **Your friends come along when you change clubs** (a setting, on by default).
- **Fix: no Quick Chat box in a ranked 2v2 with a friend**, and sometimes after "search again".
- **Fix: a friend did not see their own stream's chat in Rocket League.**
- **Fix: the AI team-mate played far below the opponents**, and the one bot next to two people left every ball to them.

**Fixes**
- **Much smaller saves:** season titles took megabytes, now a few KB. Old saves shrink by themselves. A save opened with this version shows no ranked season titles in older versions.
- **Two scoreboards on top of each other** when RL Career+'s BakkesMod plugin is still installed.
- **Your player was missing from Rocket League's scoreboard** in some sessions, and your career picture did not show there.
- **A 99-rated player lost simulated games to 85s** too often.
- **Bots stood still or played badly on arenas with other boost pads.**
- One notice instead of fourteen for new titles, dark scroll bars everywhere, more texts in Polish, Portuguese and Russian.

Much of this has not been played in Rocket League yet: please report what goes wrong.

---

## [0.2.0-beta.74] – Road to Pro 2.0 and BoostHub Brain (2026-12-23)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Road to Pro 2.0** (by slipz, pull request #16): the player career from zero has a section of its own with six pages: Overview, Discord, 6Mans, Team, Cups & RLCS and Career. Start it in the career setup with "Road to Pro". Older Road to Pro careers go on.
  - **Find your team in Discord:** write to players, try each other out in three Ranked games or a 6Mans series (played in Rocket League or simulated), then decide.
  - **RL6Mans** in six ranks with points and a monthly table of their own; only Ranked changes your MMR.
  - **Cups from the open circuit to the pros and the real RLCS 2026:** six Opens, two Majors, the Last Chance Qualifier and Worlds, on the career's own dates and with the same winners as the clubs' season.
  - **Become a pro:** a contract, a pro's rating, a result against pros and a name in the scene. After a contract you can go on as a free agent.
  - A series you cut off goes on from the same score.
- **BoostHub Brain: our own bot** (pull request #13, idea and design by Mr Figg [DUCK]), off by default: Settings → Bots. It plays Bronze to SSL like people of that rank.
- **Quick chat:** a controller that reports twice (DS4Windows, Steam Input) no longer sends a line twice, and opponents talk to each other after a good play.
- 6Mans and cups were played in Rocket League, tryouts together and the RLCS so far only simulated: please report what goes wrong there.

---

## [0.2.0-beta.73] – The Open qualifier is played, World Cup and co-op scoreboard fixes (2026-12-21)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **The Open qualifier is played** (careers with more than 16 orgs in a region): is your club not among an Open's 12 seeded teams by RLCS points, it plays the open qualifier first (knockout, best of 5, two days). The last 4 standing are in the Open; lose and you miss it. Running careers get it from their next Open. Settings → World plus → "Play the open qualifier" switches it off.
- **Fix: a World Cup match showed the last club match's teams** on the scoreboard and on Rocket League's score line, and the casters still talked about them. Now your nation and its opponent.
- **Fix: in a co-op series every game read "game 1"** on the scoreboard. Now every game shows its number and the series score.
- **Fix: a ranked match together showed Rocket League's own scoreboard.** Now ranked's scoreboard, for the host and the friends.

---

## [0.2.0-beta.72] – Fix: the big orgs' rosters (2026-12-21)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Fix: the big orgs had wrong rosters in a new career made with beta.71** (Gen.G, Shopify Rebellion, NRG, FURIA and others got academy players or staff). Now the game's orgs and players stay exactly as the game has them; the new clubs only come on top. **A career started with beta.71 keeps its rosters: start a new one to get the right ones.**

---

## [0.2.0-beta.71] – Every real org of the scene, each with its own crest (2026-12-21)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates.

- **Every real org of the scene in a new career:** as many clubs per region as the scene has. Europe 64 instead of 16, North America 32, every region more, with their real rosters, coaches and Y handles from Liquipedia (esports orgs only: no national, school or women's teams).
- **They feel like the game's own clubs:** each new club has a **crest of its own**, and the crest's colours and tag are its kit colours and its tag on the scoreboard; real players with their nation and age, a board, a budget, stars.
- The clubs past a region's best 16 play a **qualifier for every Open**.
- **The scoreboard in Rocket League shows the logos of the world editor** too (these clubs, your own clubs): before, they showed only their tag.
- New careers only. The limit is a setting: World plus → Orgs per region at most (16 to 96, all by default).

---

## [0.2.0-beta.70] – The casters in Rocket League, fair ranked at the top, fixes (2026-12-20)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates.

- **The casters in Rocket League:** their lines show as captions at the bottom of the screen during the hub's matches, and the game tells them every moment: the kickoff, each goal with its scorer and assist, saves, demolitions, the last minute, overtime and the end. Before, they only spoke while you streamed.
- **Ranked at the top is fair:** above the leaderboard's best you no longer meet made-up players at your own MMR. You meet the closest players of the leaderboard, even far below you, and are the big favourite (a win brings little, a loss costs a lot), like the #1 in Rocket League.
- **The ranked match screen never scrolls:** it fits any window (tried from 1024×600 to 1920×1080); the emblems and the radar shrink with the window.
- **Fix:** the dark blob in the garage's preset buttons and on "Active" is gone.

---

## [0.2.0-beta.69] – Co-op for real friends, casters and interviews, Quick Chat, clan tags, the real car in the garage (2026-12-20)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates.

- **Co-op ranked, one shared queue like Rocket League:** everybody in a co-op career searches on their own; who searches the same mode close in MMR lands in your match, as your mate or your opponent, at random. A friend who finds nobody gets their own match on their own PC, and friends can meet each other without the host. Many matches at once; the host's career counts them all.
- **Co-op for everyone:** your friends see the scoreboard and the standings, a friend's stream shows in the Co-op tab with its chat, a new career can start with friends from day one, a career party has room for five friends, and a friend with no career of their own joins from a Co-op button in the main menu.
- **Two casters call your matches** and an **RLCS-style interview** after career matches: your answers move your fans, coach, team and rivals (new Tab panel "Commentary").
- **The garage shows the car you really drive**, every part with its picture, and an "All presets" tab with every setting.
- **Quick Chat like Rocket League's** (slipz): 1-4 or the D-pad, four groups, every slot your choice; the bots use it too. Tactic and kickoff keys now default to 5-8.
- **Clan tags** (slipz): your own clan or your club's, the tag before your name in the game, on the scoreboard and in the hub.
- **Your keys in Rocket League** for search again, free play search and forfeit, and the **queue bar** where you want it (top right, above the training tracker, or another spot).
- **Twitch chat like real Twitch, YouTube like real YouTube:** regulars, chat waves, pros dropping by; comments about the video, flops and viral hits, collabs, analytics.
- **Every chat in the Tab panel** (coach, agent, creators, Y), and players no longer repeat themselves.
- **Uninstall BoostHub** from Settings → Setup or `Uninstall RLC BoostHub.bat`, keeping a copy of your saves if you want.
- Fixes: the clan tag no longer flickers on the scoreboard, video thumbnails show again, menu music shows no "null".

---

## [0.2.0-beta.68] – Road to Pro, no freeze at goals, the Objectives page (2026-12-20)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates.

- **Road to Pro, a player career from zero:** a mode of its own in the career setup, beside manager and player career. Pick your region instead of a club, make your own player, and start as a free agent: play ranked, get seen by your region's clubs, play their trial (in Rocket League or simulated) and sign your first contract.
- **Rocket League no longer freezes or crashes at a goal** of a side without a logo (co-op sides, Road to Pro's trials): the scoreboard's goal animation ran into an endless loop.
- **Showmatches and trials start** when Rocket League was still closed (before, the match never began).
- **Objectives page:** fits the window, the group list and the objectives scroll (mouse, controller, right stick), and everything is in BoostHub's card look.
- **Mails, news and notices in Russian, Polish and Portuguese too** (about 900 more texts), and dialogs from the Tab side panel open in front of it.

---

## [0.2.0-beta.67] – Russian, Polish and Portuguese, a foolproof install, showmatches like ranked (2026-12-20)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). Nobody has to install again.

- **Russian, Polish and Portuguese:** Russian and Polish for the whole game and BoostHub, Portuguese (Brazil) for BoostHub on top of the game's own. Pick them in the game's settings under Language.
- **A foolproof install:** the "RL Career Hub" desktop icon starts BoostHub (Settings → Setup turns it off), BoostHub has its own logo icon, "Run as administrator" no longer makes `Install.bat` open the plain game, new installs stay out of OneDrive, and BoostHub says so when it cannot start.
- **Showmatches (rivalry and challenge matches) look like ranked in Rocket League:** the two players' names on the score line, "SHOWMATCH 1V1", the first kickoff waits for you, no club cards, and the match report names the winner.
- **The controller works again** in the match report and the menus when the hub comes back after a match.
- **The first kickoff waits in 1 to 4 minute games too** (ranked and showmatches).
- **From slipz (pull request #2):** video thumbnails for Socials with real players, logos and ranks; ranked "Leave match" and "Start again" no longer record a result by mistake; quick chat in English and German with a reply after an epic save, and the bots' gg at full time with human delays.

---

## [0.2.0-beta.66] – slipz's ranked post-match screen and scoreboard, simpler bot presets (2026-12-19)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **From slipz (pull request #1):** a new ranked post-match screen in Rocket League with result, stats, analysis and highlights, an animated "Ivory Dark" scoreboard (the new default), bots that react to chat a human moment later and that you can answer (D-pad Up/Left or 1/2), your career name and picture on Rocket League's scoreboard, world and region positions on the ranked match screen, and a tidier top bar in the hub.
- **Bot presets easier to understand:** a Simple and an Advanced view, the preset in plain words, and where it applies (ranked takes the strength from your MMR and the difficulty).
- **Editor:** your MMR up to 3,000 in every mode.
- **No black window** when starting with `Start RLC BoostHub.bat`.

---
## [0.2.0-beta.65] – Co-op as one flow for everyone, and slipz's fixes (2026-12-19)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates.

- **Co-op ranked, one flow for everyone:** no restart after a minute any more, nobody pushed into a new match after the end (everyone goes to their own free play after the scoreboard, a setting); every hub shows the search and the opponents, Rocket League comes to the front on every PC at the kickoff, everyone gets our end menu, and the host searches again straight from the game.
- **The other lobby (Rocket League's LAN match)**, the way it worked for champ: off by default; switched on by the host it holds for every co-op match, ranked, career matches and tournaments.
- **Animated titles in co-op:** everyone sees everyone's hub title, effects included.
- **Ranked:** your MMR in the recent games, the peak with its rank, the season of December 2026 ends on 14 December as in Rocket League, the Top 10 reward named right.
- **Settings by topic**, the editor's ranked rows readable, team logos (SVG) in Rocket League's scoreboard, emoji in Y, no "GGs" to a benched player, Y accounts keep their name.
- **slipz** in the crew as a Developer.

---
## [0.2.0-beta.64] – Career matches together in co-op, community bots, a career setup and our own menu in Rocket League (2026-12-18)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates (a friend on an older hub is left out of career matches together).

**Fixed after the first tests:**
- **The bots play as before at "Professional":** the new shaping of weaker bots took them too and made them slow and clumsy (no dribbling, lost kickoffs). It is now only for bots up to Gold; in a kickoff every bot plays its own.
- **Co-op: the bots come again** (they never came in beta.61), and the kickoff no longer waits on a pause of RLBot's.
- **Our menu in Rocket League:** works with every controller (PlayStation too), Rocket League's own pause and end menus are gone while ours shows, Resume works by key, button and click.
- **Quick chat:** the D-pad is always yours (the career buttons go on keys you choose, the number pad too), and the bots' chat lines are in their team's colour.
- **Titles:** animated in Rocket League, no flicker when the scoreboard opens, "2-Time World Champion" as in Rocket League, a TOP 10 ranked title.
- **A calmer header:** icons instead of words, Rocket League's state as a small dot, your party's pictures behind your own.

- **Co-op: the friend's lag.** The link between the hubs now runs in a thread of its own: a career save or anything else the hub does no longer holds the game's packets back (the slowest packets went from 150 ms to 2 ms in a stress test). The log now says the round trip and the stutters every 30 s.
- **Co-op career, a career for every player:** the calendar waits for the party (whoever is training or playing; "Continue anyway"), every friend trains their own player with free play in their own Rocket League (the same rules and daily limit as yours), and your party's pictures sit next to yours in the header with a ring for what each one is doing.
- **Co-op career: play the career's matches together.** Friends of your party who play for your club stand in the line-up and play your career matches with you in Rocket League; their game opens by itself before the match; the result counts through the game's own path (stats, series, standings). Put a friend at another club in the Co-op tab and you meet as rivals (they play orange). A friend's player is never sold, released, retired or given AI drama by the game's AI. The career party comes back by itself after a restart.
- **Community bots for the middle ranks:** Stick, Kamael and Necto, installed on the Bots page (downloaded only then). They play opponents and team-mates from about Gold to Diamond, each player keeps their bot. Checked in a real match.
- **Rocket League's own bots for the lower ranks** (setting, also in the career setup), and **weaker bots that play like people** instead of a strong bot held back; the Bots page says which rank each difficulty plays like.
- **Career setup:** a step bar through the new-career screens, your **own team** with your friends, and the important choices (money, start money, roster lock, match length, bots) on the start screen.
- **Our own menu in Rocket League:** a pause box over Rocket League's (the match stays in sight) and an end screen with the result, stats, a heatmap and where the shots went on goal **for every player**, highlights, "Next match" right from the game.
- **Animated titles** (fire, glitch, frost …) earned by challenges on the Objectives page, shown in Rocket League too.
- **Training:** pick the arena for free play, and your workshop maps load from the Training Center.
- Also: the roster lock in the first season is off by default, car designs from a code, creator cups, a match report with a heatmap after every match, Rocket League stays open between matches.

---

## [0.2.0-beta.61] – Co-op: the bots never replace the lobby (2026-12-18)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: the host updates at least; Rocket League can stay open.

- **Co-op: no more "Connection to the game lost (Error 42)" right after joining.** RLBot did not yet see the brand-new lobby as a running match and loaded a map of its own, which threw the friends out. The bots now wait until the lobby runs and never start a match over it; if it never does, the start gives up with that reason.

---

## [0.2.0-beta.60] – Co-op: the frozen match fixed, a steady link, a backup lobby (2026-12-18)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates; Rocket League can stay open.

- **Co-op matches no longer freeze:** the bots stood still at kickoff (RLBot's pause while its bots load, and a lobby pause of ours). The start now ends every pause; checked live with bots like a normal match.
- **A steady link:** no more swapping between IPv4 and IPv6 every few seconds; the game's packets come through on any proven path.
- **The party keeps its friend:** a friend who just said yes is no longer thrown out by a sync.
- **Backup for "Password does not match":** Co-op → "Backup: lobby through Rocket League's LAN match" (off by default, for the host). It opens the lobby the way Rocket League's own LAN menu does, with the match's password; checked with bots and a joining game.
- **Daily limits:** party invites per day is a setting now (co-op friends never count), and it and the quick sims per day are in the editor's Ranked card.

---

## [0.2.0-beta.59] – Co-op join diagnosis, a new tester (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Co-op:** when a friend cannot join, both hubs now write Rocket League's own lines about it (the login request, the host's login check, the failure) into their log, so a "Password does not match" can be traced.
- **Ghost** joins the crew as a tester. Thanks!

---

## [0.2.0-beta.58] – Co-op like ranked: straight into the match, Wingzxyy's list, safer updates (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates; Rocket League can stay open (the hub swaps its plugin in the menu).

- **Co-op straight into the match:** no "Choose team" menu, everyone is on blue at once; the lobby stands still at kickoff until all friends and bots are in, then 0:0, the full clock and a kickoff.
- **Co-op fixes (Wingzxyy's list):** a car moved from orange respawns on blue; a party only one hub remembers after a restart is sorted out (no more stuck "queuing together"); a co-op ranked game counts in every player's own save; the bots' chat reaches the friends' games (and comes in calmer); the opponents may give up in co-op too.
- **Safer updates:** files are written to the disk before they replace the old ones, the game's hook repairs a damaged core package file itself, and the installer no longer stops on one.

---

## [0.2.0-beta.57] – Co-op both ways (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates (an invite to an older version does not arrive).

- **Co-op works both ways.** Whoever made the code: either of you invites the other into a party (ranked and the career's matches) and hosts the match. Before, only the one who made the code could invite.
- The friend gets a player in the inviter's career at the first invite; no career gets players before.
- One party at a time: saying yes to an invite closes your own party.
- Ending co-op works from either side, for both.
- The Co-op panel shows one **Friends** list with Party and End on every row.
- A friend paired with several hosts joins the right one (the game port no longer stays with the last host's tunnel).

---

## [0.2.0-beta.56] – The game plugin updates while Rocket League stays open (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). Rocket League can stay open: the hub swaps its game plugin in the menu.

- **BoostHub's game plugin updates while Rocket League runs.** With Keep RL Open the game never closed, so a new plugin waited forever and players kept an old one after an update. Now the hub swaps it in the menu (BakkesMod unloads it, the new one goes in, BakkesMod loads it again), never during a match.
- **Co-op:** the hub checks the plugin right before hosting or joining, so host and friends run the same one. The host's lobby also sets its password as the server's game password.

---

## [0.2.0-beta.55] – Co-op: friends reach the host's match, four new testers (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). For co-op: **everyone** updates, closes Rocket League fully and restarts the hub.

- **Co-op: the friends reach the host's match.** With IPv4 and IPv6 on both PCs the hubs could pick different paths and drop each other's packets ("no answer from the host", the link "gone" every 20 seconds). Both now settle on one path.
- **Co-op with LanMod installed:** its own LAN password (`sv_password`) takes the match's password during a co-op match, so it no longer blocks the join.
- **"Open Rocket League"** on the friend's Play page, until their game is ready (also after a failed start, with the reason).
- **chvmp1on, me.nezrl, vexxen and shaql** join the crew as testers. Thanks!

---

## [0.2.0-beta.54] – Co-op parties work again, an installer that always finishes (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Co-op: getting into a party works again.** Since beta.52 the Ranked page was drawn again on every co-op status change, so inviting and answering could hardly be clicked.
- **Co-op: "Cannot join game. Password does not match." fixed**: the host's lobby and the friend's join now carry the same password for the match; before, Rocket League could put the last private match's password on one side.
- **The installer always finishes**: a failing step no longer stops it (the shortcut, the start files and `install.json` always come), and it writes `Documents\RL Career Core\logs\install.log` to send when something went wrong.
- **"Developer install: updates come through git"** no longer shows for an install whose older installer stopped early: such installs update again. (Installs stuck on beta.51 this way: run the new `Install.bat` once.)

---

## [0.2.0-beta.53] – Ranked in the editor: your MMR, the wins per reward level (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Settings → Editor → Ranked**: set your MMR per mode (1v1, 2v2, 3v3) with the rank beside it, e.g. after picking the wrong start rank; the placement matches then count as played and the opponents follow from the next game.
- **Wins per reward level** (1 to 10, Rocket League's 10 by default) and the **placement matches**, in the same card (and in Settings → Ranked), per career.

---

## [0.2.0-beta.52] – Co-op ranked fixed, a career together, your own orgs, fewer goals in the sim, the big calendar (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Co-op ranked: only the host searches.** A friend in a party who pressed "Start matchmaking" in their own hub played alone with a bot. Their Play page now shows the host's party (every mate's rank and MMR, what the host is doing, Rocket League's state, "Leave the party"), and **both screens show the same MMR** (the host's career counts).
- **A career together, step 1:** each co-op friend sees their own path in the host's career (their player, stats, contract, titles, the club, the next match, the last results); the host brings friends into a career party from the Co-op tab; "Your party" sits on top of the friend list.
- **My world:** make your own orgs (name, tag, region, colours, coach, players: real pros move to you, new names become new players) and your own staff and advisors in the app (World plus → My world, or Settings → Editor). They come in addition for new careers, never in place of an org.
- **Real players by default:** World plus is on by default (new careers get the real Liquipedia players, corrected rosters and logos, fuller leaderboards). Careers you play stay as they are.
- **Fewer goals in simulated games**, like the RLCS (about 2.5 a team; more shutouts, rarely 3+ for both). Who wins stays as likely. Setting under "This career".
- **Training you can reach:** every drill starts on its easy map and moves up with your grades (B or better), instead of "Hard" everywhere for players at top clubs.
- **Matches with bite:** the opponents' strength setting now works at every level and defaults to +3 (about one rank division); 0 gives the game's own strength.
- **The big calendar** ("Select event") looks like the home card, larger: named event bars, free weeks, your opponents, legend, "Next".
- **The new tournaments everywhere:** the season circuit's cups, LANs, the Kick-Off, the Club Championship and your own tournaments are in Stats → Archive, and their wins are titles in your career path.
- **Team → Training no longer traps you:** Q/E and the top bar open the team again, back goes to Team.
- **No "BLUE / ORANGE" flash** on the score line: the club names are put back in the same frame.

---

## [0.2.0-beta.51] – A full season calendar, chemistry in the editor, basic bots on the right side (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **A full season calendar from day one**, around the real RLCS: the Kick-Off, third-party cups and LANs in the gaps (Winter Cup, Spring Clash, Solo Showdown 1v1, Summer Invitational, Autumn Arena), and in **2027 the new RLCS Club Championship** (Club Open, Kick-Off London, a weekly Club League, the Finale). Later seasons rotate cities and formats and bring a new series each year. Three or four weeks a season stay free for your own tournaments.
- **"Realistic" or "Advanced" calendar** when you start a career (Advanced: more events, higher prize pools); existing careers get Realistic, changeable in the settings.
- **A calendar you can read**: every event a named bar across its days, your match days with the opponent's crest, a legend and "Next: … in 4 days".
- **Chemistry with each team-mate** in Settings → Editor: one slider per mate, from −100 to +100.
- **Matches with Rocket League's own bots**: every bot on the right team under the right name and with its own title, names without broken accents ("Kerian"), and **your own row back on the scoreboard** (the hub now opens Rocket League signed in through Epic first; the teams then play in Rocket League's blue and orange, as in normal Rocket League. Keep RL Open → "Signed in with basic bots" turns it off).
- **Setup explains BakkesMod's "injection was unsuccessful … vc_redist" popup**: it almost always means Rocket League was started normally with anti-cheat. Start the match from the hub instead.
- **The new tester's right name**: Frantickzz (was added as Wingzxyy).

---

## [0.2.0-beta.50] – Titles in the ranked lobby, more tournament titles, a new tester (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **The other players in ranked wear titles** that fit their rank, as in Rocket League: low lobbies mostly plain, Grand Champion lobbies full of red season titles and tournament wins, Supersonic Legends glowing. Each player always wears the same one; players with a title keep theirs. Switch: Titles → "Titles for the players in ranked".
- **Tournaments give more titles**: every finished event (yours, an organizer's, a club's) gives "<NAME> Champion"; from Invitational size on also "<NAME> Finalist"; at Major / Worlds / EWC size the semi-finalists "<NAME> Semifinalist".
- **Frantickzz | Tester** joins the crew (in this version still named Wingzxyy by mistake; fixed in the next). Thanks for testing!

---

## [0.2.0-beta.49] – Menu music: a small player card, a sign on the Navigation chip (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **No more huge play button in the main menu**: a speaker top right opens a small card with the track, back · play/pause · next and a volume slider.
- **The same controls in the quick navigation** (hold L2).
- **In the career** the top bar stays as it is: while a track plays, three small bars move on the "HOLD Navigation" chip.

---

## [0.2.0-beta.48] – One look like the Ranked page, everything easier to find, mark all as read (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **One look for the whole menu, like the Ranked page**: every page starts with the same head (the area, the page's name, one line, one button on the right), has one gold button at most, rows instead of boxes, and fits one screen. The game's own screens (Objectives, Agency, Squad, Season, Office, Transfers) and the Training Center get the same head. Gold is the only accent.
- **Nothing twice**: Advance once on Home, the money only in the top bar, the Socials numbers once, no round icons that repeat the top bar.
- **Easier to find**: every section has its name under its icon in the top bar; Ranked and Training are one press from Home (tiles); Training has its own tab under Team; the quick navigation (hold L2) lists every page, Settings too.
- **Mark all as read**: one button in the inbox (next to Inbox and Chats) and in the Social panel's Inbox, Messages and Y tabs. Y mentions you mark read stop waiting for an answer but can still be answered on Y.
- **Inbox → Chats fixed**: no more giant player photos; names in white instead of red, the unread count in gold.
- For plugin authors: `api.head` fills the page head, `kit.button` has `secondary` and `ghost`, home cards can ask for a tile (`tile: { open, art }`). DESIGN.md is checked against the real Ranked page.

---

## [0.2.0-beta.47] – Everyone in the chat list, the social media manager in your staff, all your money in one list (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Everyone in the chat list** (social 0.1.4, career-ui 0.1.15): Inbox → **Chats** now lists, below the coach and the agent, your own staff, the creators you deal with on Y, every player you write with and your party and friends. A row opens that chat in the Social panel.
- **The social media manager is one of your staff** (player-staff 0.3.0, creator-hub 0.6.0): in a player career he is hired, paid weekly, talked to and let go under Team → Staff like your coach, mental coach, physio and analyst, and his opinion of you counts for how fast your channels grow. Career → Socials shows who works for you and keeps the switches for what he posts. One you hired under Socials before moves to the staff by himself.
- **All your money in one list** (lifestyle 0.1.2): Wealth → Overview → Transactions shows every payment of a player career: staff wages and fees, YouTube and Twitch payouts, physio and mental sessions, tournament money.
- **Manager careers**: hiring, promoting and letting go of club staff go into the career memory (staff 0.2.1).

---

## [0.2.0-beta.46] – Menu music, update logs with credits, organizer tournaments (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Menu music from your own folder** (new plugin menu-music): put music files (MP3, OGG, WAV, M4A, FLAC, OPUS) into `Documents\RL Career Core\music` and the menus play them. It pauses while you play and while the hub is in the background (both can be switched off); volume, shuffle and the folder are in the settings. A small player in the main menu and a **Music** on/off row in the hold-L2 menu. BoostHub ships no music.
- **Update logs and credits** (new plugin changelog): a button in the main menu next to **Setup & community bots** opens every BoostHub version, what is in the works, what is planned, all features with their marks, and the **Credits**: the crew, every tester, the thanks and the parts BoostHub uses. The dialog keeps one size in every view.
- **Tournaments: events an organizer pays for** (tournaments 0.1.3): in the last step of "Host a tournament" you can add an event an organizer runs, as with third-party events in real RL. The organizer pays the prize pool and the costs, your team plays and gets its place's prize money; up to 3 a season.
- **RLCS prize pools in the templates**: Open, Major style and Worlds style take the prize pool of the career's own RLCS event (real money: an Open $27,300 to $82,800 by region, a Major $354,000, Worlds $1,040,000).
- **Controller and arrow keys in the menu**: a press goes only to what really lies that way; left and right stay in the row.
- **Posting in a manager career** (y-social 0.1.8): the game's own Post button works there again ("Posting is not possible right now" is gone).
- **Home**: no scrollbars when a small icon is selected; its tip opens to the left.

---

## [0.2.0-beta.45] – Three more testers, tracker titles only in colour (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **CN | Tester**, **mafe | Tester** and **mintrivis | Tester** join the crew (crew 0.3.5): real players in every career, with the tester icon in the hub and their role in the name in Rocket League. Thanks for testing!
- **Tracker titles only in colour** (titles 0.3.3): a tracker becomes a title once it has a colour, from its own milestones (e.g. 100 goals) or a ranked season reward. A pick of a white one goes back to automatic.

---

## [0.2.0-beta.44] – The Rewards button, easier to find (2026-12-17)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Ranked → Play**: the Rewards button is bigger and sits at the top right of the season card (ranked 0.5.17).

---

## [0.2.0-beta.43] – Tracker colours as rewards, a reward card on Ranked (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Tracker titles in colour as rewards**: "TORE: 1'234" starts in Rocket League's tracker white; its own milestones (lime, ice blue, gold, pink) and the ranked season rewards (Gold lime, Diamond ice blue, Champion purple, Grand Champion red, Supersonic Legend glowing white, top 100 gold, #1 pink) colour it. Each tracker shows the brightest colour it has (titles 0.3.2).
- **A Rewards button on Ranked → Play**: a card with every reward level, what it takes, the season title and the tracker colour it gives, shown on one of your own trackers; top 100 and #1; what is reached (ranked 0.5.16).
- Coloured titles are tagged as colour in the title list.

---

## [0.2.0-beta.42] – Tracker titles in the game (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Tracker titles like Rocket League's own**: TORE / GOALS, VORLAGEN / ASSISTS, PARADEN / SAVES, SCHÜSSE AUFS TOR / SHOTS ON TARGET, MVPS, SIEGE / WINS, SPIELE / MATCHES, RANKED-SIEGE / RANKED WINS, e.g. "TORE: 1'234" over your car. Every one can be picked from the start under Garage → Title; the number counts your career and ranked matches and is current before every match (titles 0.3.1, ranked 0.5.15).
- The title page and the ranked card look as before; the next season title is one quiet line under the season reward.
- "Every Rocket League title" and "Your own titles" are on again by default.

---

## [0.2.0-beta.41] – Titles you earn (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Only earned titles by default**, as in real Rocket League: "Every Rocket League title" and "Your own titles" can still be switched on in the settings (titles 0.3.0).
- **Ranked season rewards**: S{n} Champion, S{n} Grand Champion and S{n} Supersonic Legend by the season reward level reached, S{n} TOP 100 and S{n} #1 by the final place in a mode. Pros and co-op friends earn them too (ranked 0.5.14).
- **Tracker titles**: GOALS, ASSISTS, SAVES, SHOTS ON TARGET, MVPS, WINS, RANKED WINS, TIME PLAYED, brighter with every step, the number current before every match.
- **Event wins**: the winners of your own tournaments and of the EWC get "<event> Champion".
- **Ranked → Play** shows this season's titles and what each takes; a notice when you earn one.

---

## [0.2.0-beta.40] – Ranked: real pros in every mode, no more stuck match screens (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Every pro plays 1v1, 2v2 and 3v3**, like the real pros (Mawkzy is back on the 1v1 leaderboard, nass plays 2v2). Existing careers are fixed when loaded; nobody loses MMR, yours is never touched (ranked 0.5.13).
- **1v1 strength from real data only**: a pasted real 1v1 leaderboard, real 1v1 World Champion titles, the career's own 1v1 titles and series; otherwise the rating. No more random per-career bonus.
- **A match that ends without a result is noticed**: after a forfeit (or leaving the match) back in the menu, the hub ends the match screen by itself. Your forfeit counts as a loss with the score; without one nothing counts and you can start again or simulate. The button is now **Match stuck?**.
- **Opponents and mates from your region**, like Rocket League's region servers; other regions only fill what yours cannot.
- **Co-op**: a found match can be left (**Leave the match**, counts for nobody); a friend who leaves the party or goes offline calls it off by itself, with a message; after closing the hub a found co-op match no longer locks the screen (Co-op 0.2.3).

---

## [0.2.0-beta.39] – Co-op: the first match together (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). Close Rocket League once after the update: BoostHub's BakkesMod plugin is put in while the game is closed.

- **The host stays in the match**: when the bots came in, the host was put to spectate. The host is now in play on blue; a player who ends up watching anyway is put back on blue (car presets 0.4.12).
- **The kickoff waits for the bots** until every bot has loaded (at most a minute), so nobody starts against bots that stand still (Co-op 0.2.2).
- **A clock that stands at 5:00 is pushed on**: after the start the game is checked; if the clock does not run, it is unpaused, the countdown started, then a new round.
- **Rocket League stays open on both PCs** between matches; a hub restarted while the game runs keeps using it.
- Two relays that refused co-op contact are left out.

---

## [0.2.0-beta.38] – Co-op: the lobby opens (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay). The host needs it most: the fix is in BoostHub's BakkesMod plugin, which is put in while Rocket League is closed.

- **Fix: a co-op start stood at "Lobby wird geöffnet" while Rocket League stayed in the menu.** The plugin gave the lobby and join commands to BakkesMod's console, which does not know them; they now go to the game's own console (car presets 0.4.11).

---

## [0.2.0-beta.37] – Co-op: Rocket League no longer closes at the start (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Fix: Rocket League closed right after "Matchmaking starten" with a co-op friend.** BoostHub's BakkesMod plugin read your player name in the main menu, where the game has no valid player for it, and the game crashed. It now reads the name only in a match, through your own car (car presets 0.4.10, Co-op 0.2.1).
- If Rocket League closes or crashes while a co-op match starts, the match screen says so within about 10 seconds (nothing counts) instead of waiting for the step to time out (ranked 0.5.12).
- Every step of a co-op start goes into `logs\core.log`, on both PCs.

---

## [0.2.0-beta.36] – Co-op: ranked together, switched on (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Co-op is on** (Co-op 0.2.0): send a friend a code once (Social panel → Co-op), from then on you see each other online and your friend plays as a player of your team.
- **Ranked together**: Ranked → Play → invite → your co-op friends are at the top. They join with one click, their hub opens Rocket League the right way by itself, and matchmaking waits until their game is ready. Your game hosts the match, your friend joins it directly, your PC brings the bots, everyone starts at 0:0 with a fresh kickoff. The result counts for both of you (ranked 0.5.11).
- The match screen shows each step of the start; a start that hangs can be stopped, a failed one started again or given up (nothing counts then).
- BoostHub's BakkesMod plugin: hosting and joining the co-op match, the result back to the hub (car presets 0.4.9).
- New and not yet played between two PCs: tell us how it goes, with `Documents\RL Career Core\logs\core.log` from both of you.

---

## [0.2.0-beta.35] – A clearer menu, the season end fixed (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Fix: stuck at the end of a season.** Advance did nothing and said your training was still running. Now the home shows **Season n complete** with the world champion and a **Start next season** button; the note under Advance names the real reason (career view 0.1.13).
- **A clearer menu**: a **Garage** section (car presets, title, the game's Locker), settings behind the avatar, staff under Team, one **My career** (Stats → Career path).
- **Every page redrawn after one design**: the home with one Advance and one To next event (no Season overview button, shortcut tiles only for what waits), Condition, Staff, My career, World stats, Wealth and Rivals.
- **To next event** gets a setting for what it stops at: training and match, match only, training only (matches simulated) or nothing (everything simulated).
- **Your own staff in the chat** (Social → Messages): coach, mental coach, physio and analyst as contacts. **Staff who leave are not gone**: they come back as candidates after a few days.
- **Co-op** (play your career with a friend) is in, but **switched off** while it is tested: Settings → Plugins → Co-op.

---

## [0.2.0-beta.34] – More real players and small nations (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **935 more real players** (World plus pack `rl-more-players`, world-plus 0.2.0): everyone on Liquipedia with a nation the game does not have, as free agents of a new career. 445 legends of the early RLCS years (Markydooda, gReazymeister, Deevo, torment, Gibbs, Shogun, Kamii ...) come with the switch **RL pros (inactive/legends)**, plus former players since 2020, active players such as 0ver Zer0 and Alpha54, and 2 content creators. Ratings are estimates from their level, status and age.
- **Small nations get their players** (nations 0.2.0): Wales, Russia, Croatia, Egypt, Algeria, Jordan, Bangladesh, Afghanistan, Brunei, Kazakhstan, Serbia, Slovenia, Slovakia, South Korea, Uruguay, United Arab Emirates and the United Kingdom get their real players (up to 8) in every career; five of them now have enough for the World Cup ranking.
- The full list with nations and Liquipedia links: [docs/MORE-REAL-PLAYERS.md](https://github.com/imikwy/RLC_BoostHub/blob/main/docs/MORE-REAL-PLAYERS.md).

---

## [0.2.0-beta.33] – Training that pays off (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Training Center** (new plugin Training 0.2.0, player careers): the game's Training screen redrawn with weekly progress, a coach's recommendation from your real results (your own coach from Staff if you have one), four areas (Mechanics, Shooting, Defense, Teamplay) with the game's drill pictures, weekly goals, personal records and recent results.
- **Free play counts**: every 5 minutes of real free play with enough touches give XP, up to a daily limit of 180 XP shared with Heatseeker.
- **Heatseeker against a bot**: 5 minutes against BoostHub's own Heatseeker bot at three levels; each win opens the next.
- **Drills by playing**: an A opens the next drill, B and C collect points (3 points = a drill); buying stays as a shortcut at a quarter of the price. Drills any day: after the club's weekly drill, more drills count as your own training.
- **Record book**: best times and scores per map, a personal best gives +20 % XP; three weekly goals and a training streak.

---

## [0.2.0-beta.32] – New leaderboards, a clearer season end (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Leaderboards redrawn** (ranked 0.5.10): a 1v1 / 2v2 / 3v3 switch, region pills and a filter menu, a **Your position** banner, and a table with rank emblems, a crown for #1, silver and bronze for 2 and 3, real players marked as verified, org, region and trend. The table scrolls inside its card; the page stays still.
- **Ranked → Play**: the season with a big countdown (days left, end date, how much is over) in the right card; the left card shows the chosen mode's stats; **History** is now a clearly visible button.

---

## [0.2.0-beta.31] – A new Ranked page (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Ranked → Play redrawn** (ranked 0.5.9), one screen, no scrolling: a **1v1 / 2v2 / 3v3 switch**, your rank's emblem on a golden arc with rank, MMR and **Matchmaking starten**; the **Season** card (season end, record, streak, peak, place) and the **Streak bonus** card (next win's bonus, season reward progress) beside it.
- **Queue with friends** at the bottom: invite a mate, your party and friends asking to play as avatars, create a group or leave the party.
- Everything else (today's games, every mode's numbers, recent games, seasons) under **History**.

---

## [0.2.0-beta.30] – Ranked seasons like Rocket League (2026-12-16)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Ranked seasons on the in-game calendar** (ranked 0.5.7): 4 a year by default like Rocket League (1 January, 1 April, 1 July, 1 October); setting **Ranked seasons**: 1 to 12 a year, every X days, with the career season, or off. Each new season: final ranks into the history, a summary mail, a soft reset towards the middle for everyone and new placement matches.
- **Season reward levels like Rocket League**: once placed, 10 wins at a rank earn its level (Bronze to Supersonic Legend); the level reached is the season's reward.
- **On the Ranked screen** a season bar: season number, when it ends, your season reward and the wins to the next level.
- **Reset all ranks now**: a button in the settings (asks first) ends the season at once.
- Your ranked save stays as it is: the season number goes on, the new calendar starts the day you load it.

---

## [0.2.0-beta.29] – Your own staff as a player, and a button to the next event (2026-12-15)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Your own staff in a player career** (new plugin Staff, player-staff 0.1.0): under **Career → Staff** hire a personal coach, a mental coach, a physio and an analyst, each in three tiers and paid weekly from your wallet. They help your training, head, body and match preparation (small extras next to your own play), talk to you, look after your team-mates, can clash with the club coach, and have an opinion of you: treated badly or unpaid, they leave.
- **To next event** (career view 0.1.9): a second button next to **Advance** and on the **Today** card moves the calendar day by day until your next match or training, or until the game stops by itself; press again to stop.
- With your own physio or mental coach, wellbeing's physio and sports psychologist bookings are free (wellbeing 0.1.1); your social media manager from the Social Hub shows on the Staff page (creator-hub 0.5.1).

---

## [0.2.0-beta.28] – Bot presets: build your own bots and test them in a quick match (2026-12-15)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **New page Settings → Bot presets** (bots 0.4.0). Give every bot, your team or the opponents a preset: which of the 11 bots plays, how strong (the player's own strength plus an offset, or a fixed rank from Bronze I to Supersonic Legend with **Ignore the player's strength**), how steady, handicaps by hand (reaction time, pauses, freezes, randomness), team play and quick chat. Without a preset nothing changes.
- **Bots & ranks:** the 11 bots strongest first with the rank each plays at (an estimate) and how the strongest compares with an SSL.
- **Quick test:** 1v1, 2v2 or 3v3, 1, 2 or 5 minutes, a Kick Off match right away with the preset as it is; then save it and assign it (career settings 0.2.2 sets the short clock in Kick Off).
- **Share presets** as files in `Documents\RL Career Core\bot-presets` or as a code through the clipboard. Built in: one preset per rank tier and one "as in the game".

---

## [0.2.0-beta.27] – Bots' quick chat shows in Rocket League (2026-12-15)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **The bots' quick chat shows again.** "I got it!", "Nice shot!" and the rest went to our BakkesMod plugin, which put them in through the game's own chat call, and no line appeared. They now go through BakkesMod's chat line: under the bot's name in the chat feed, team-mates' calls with "[TEAM]" (BakkesMod plugin, car-presets 0.4.7). The old way stays as a choice (`rlcc_botchat_method game`).
- **A missing chat can be followed.** The bots' relay logs where its first line went (Rocket League's chat, RLBot's text, or that the BakkesMod plugin does not answer); the plugin logs the first line it shows and why a line was dropped (late, outside a match), once per match (bots 0.3.2).

---

## [0.2.0-beta.26] – Three more testers in the crew (2026-12-15)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **super_shad | Tester**, **qieson | Tester** and **jdace | Tester** join the crew (crew 0.3.4): real players in every career, with the tester icon in the hub and their role in the name in Rocket League. Thanks for testing!
- Two tests that read the developer's own save no longer fail when that career moves on (between events, every club mate a title winner).
- The feature list (FEATURES.md) is up to date again: hosted tournaments in full, prize places by format, the bracket preview, Czech Republic, the editor's search, the crash way out in ranked, the notice for an old RL Career Hub, and a list of all testers.

---

## [0.2.0-beta.25] – A player search in the editor, the world map stays still (2026-12-15)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- Fixed for real this time (thanks Paskii!): the **World standings** map jumping up and down at 2560x1600 with 150 % Windows scaling. The window is then 1706.67 px wide, exactly where the region row above the map flips between one and two lines; every flip moved the map. The row now always keeps the room of two lines, so the map stays still (career-ui 0.1.8).
- Crew (0.3.3): the tester **rxge 7** is now called **patsoniccc**. In careers that have him already, his player takes the new name (and "patsoniccc | Tester" in Rocket League); nobody is added twice.
- Editor (0.1.2, community request): **search players by name** over every team and the free agents. Case and accents don't matter ("sedou" finds šedou), names that start with what you type come first, each hit shows its team; pick one and edit him as before.

---

## [0.2.0-beta.24] – A clear word when RL Career Hub is too old, the world map stays still (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **RL Career Hub older than 0.2.0-beta.38:** BoostHub now says so at every start, with what to do (update RL Career Hub, then run "Repair or update RLC BoostHub"). Before, it ran as if nothing was wrong, and features that need the newer game failed: answers on Y ("A part of the game is missing"), 1v1 and 2v2 in Rocket League (played as 3v3). Thanks Riptide for the log!
- Fixed (thanks Paskii for the clip): the map of **World standings** jumped up and down on tall windows (16:10, e.g. 2560x1600). The map was about as high as its room, so a scrollbar came and went many times a second; the room for it is now kept (career-ui 0.1.7).
- Ranked (0.5.6): on such an older game, 1v1 and 2v2 are no longer started in Rocket League as a 3v3; the mode card says why and offers the sim.

---

## [0.2.0-beta.23] – Ranked loads the right match, a way out after a crash, the editor's layout (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- Fixed (thanks Riptide and Riesxz): a 1v1 or 2v2 ranked game after a 3v3 series loaded into the old 3v3 lobby with your club's players, while the loading screen showed the new match. Rocket League stays open after a series (keep-rl-open), and an open game keeps the match it has: now, when the next match has another team size, Rocket League and RLBot restart for it first (keep-rl-open 0.3.2).
- Ranked (0.5.5): **"Rocket League crashed?"** on the loading and live screen of a ranked match. Once Rocket League is really gone, the match stops (nothing counts) and you start it again or simulate it. While Rocket League still runs it only says to finish the match, so a lost match is never simply started over.
- Y (0.1.7): an answer that fails no longer just says "A part of the game is missing": the window shows the real reason (the game's own, or what went wrong) and the log keeps it (thanks Riptide).
- Editor (0.1.1): the big numbers (money, followers, budget) no longer run over their labels; their steps sit on their own line.

---

## [0.2.0-beta.22] – The editor, Czech Republic, tournament prize places by format, the bracket before the draw (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- New plugin **Editor** (community request): under **Settings → Editor** change every player of your career (rating, potential, age, form, morale, followers), the teams' budget and followers, and your own money. Pick a team from a list, then a player; values move with left/right on a controller, big numbers have steps and a field for the exact value. Every change counts at once and is saved, inside the game's own limits (rating 40 to 99, form -5 to +5).

- New plugin **National teams** (community request, thanks rxge 7!): **Czech Republic** with real Czech players, syracks, Lauty, Nalmon, šedou, Aiipa, Salatos, 9hunta and Elko (handles as on esportsearnings.com, ratings estimated by their level). They join every career as free agents with their nationality; Czech Republic is registered as a national team, so it plays in your own World Cups (tournament creator) and can qualify for the game's World Cup by its players' strength.

Community suggestions (thanks, Paskii!), tournaments 0.1.1:
- **The prize money follows the format's places.** Swiss + 8-team single elimination pays 1st, 2nd, 3rd–4th, 5th–8th, then the Swiss records **2-3 (9th–11th), 1-3 (12th–14th), 0-3 (15th–16th)**, as in RLCS. A third place match splits 3rd and 4th, double elimination pays 5th–6th and 7th–8th, groups pay by group place, an open qualifier by the round you went out in. The preset splits pay every band, a better record a little more; your own shares get one stepper per band and move along when you change the format (saved tournaments too).
- **Six more testers in the crew** (crew 0.3.2): **Paskii**, **rxge 7**, **axalt**, **riesxzz**, **riptide** and **Mercury**, real players in every career with the tester icon in the hub and "| Tester" in their name in Rocket League. Thanks for testing!
- **The bracket before the draw.** The tournament's Bracket tab shows how every stage will run before it is drawn: the Swiss stage round by round by record (8 series at 0-0, then 1-0 and 0-1 ..., who goes through at 3-0, 3-1, 3-2, who goes out at 0-3, 1-3, 2-3), the playoff tree with its seeds (1 v 8, 4 v 5 ...), the lower bracket's rounds, the groups.

---

## [0.2.0-beta.21] – Whole trust numbers in training mails (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- Fixed: a training mail could show the manager's trust change as "trust +6.400000000000006". The game keeps trust with one decimal and shows it whole; at the 0 or 100 limit a drill (played or simulated) reported the fractional difference. The mail and the drill result now show the whole-number change you see on the trust display (+6), and mails already in your save are rounded when the career loads (career-ui 0.1.6).

---

## [0.2.0-beta.20] – The social panel: friends, messages, invites (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Hold △ (Y on Xbox, Tab on the keyboard): the social panel opens on the right**, the mirror of the quick navigation (hold L2, left). Its tabs are icons and **L1/R1 switch them**; while it is open, L1/R1 do not switch the sections behind it. A short △ press still does what △ always does; △ again or ○ closes it.
- **Both held buttons in the header**: L2 · Navigation on the left, △ · Social on the right, with a **ring around the key that fills while you hold it** (also over the game's windows, at the edge where the panel opens). On narrower windows only the key, its ring and an icon. The △ key carries the badges of all tabs.
- New plugin **Friends & messages** (social 0.1.0), five tabs:
  - **Friends**: everyone you know, grouped into party, friends (you follow each other, you like each other, regular party partners), team, rivals and people you know (followed, met in ranked, wrote with). Each with what he is up to (match today, ranked rank, exhausted, free agent) and where you stand; his card shows what he thinks of you and the other way round, your ranked record together and the way to a message, his player file and his Y profile.
  - **Messages**: coach and agent (the game's chat) and creator DMs at the top, then a conversation with **every player you know**, randoms you met included. You pick from a few fitting messages: an answer to what he wrote, **Up for 2s/3s?**, **Scrim?**, **GG**, **Congrats** or **Chin up** after his team's last series, **Thanks for the support**, small talk, **1v1?**, an apology or trash talk when things are bad. He answers after a moment of typing, by what he thinks of you and his personality (the same one he has on Y); 2s, scrims and 1v1s go through ranked and rivals with their rules. It counts a little (setting), three messages a day per person.
  - **Players write to you**: ranked invites and scrim offers come as a message with **Accept / Decline in it**; a friend congratulates after a won series or comforts after a lost one, a loud rival rubs a loss in, a teammate gets you ready on a match day, your new team says welcome after a transfer, now and then a friend just says hello. A card with **Read** opens the conversation (setting **Players write to you**).
  - **Invites**: everything waiting for an answer in one list (ranked invites, scrim offers, 1v1 challenges) with yes and no right there, plus the agreed scrim and showmatch.
  - **Y**: posts waiting for your answer (answered in the game's Y) and new followers. **Inbox**: the game's mails, one press opens the mail in the inbox.
- Ranked (0.5.4): its player profile has a **Message** button; the service gives the social panel open invites, saying no, scrim offers and asking from a conversation. Y (0.1.6): other plugins can open an answer or a profile.
- For plugin makers: `ctx.ui.addSideTab(...)` adds a tab to the panel (see the SDK's window API).

---

## [0.2.0-beta.19] – Two more testers in the crew (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **vouvent | Tester** and **Mr Figg | Tester** join the crew (crew 0.3.1): real players in every career, with the tester icon in the hub and their role in the name in Rocket League. Thanks for testing!

---

## [0.2.0-beta.18] – The crew's role in Rocket League, icons in the hub (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **In Rocket League the crew carries its role in the name** (crew 0.3.0): their bot is called **ikwy | Developer**, **STA | RL Career Hub**, **Milan | Modder**, **quindub | Tester** (white, as Rocket League draws names; on the scoreboard, above the car, in the feed). The game knows its players by id, so results and stats are untouched. Setting **Role in the name in Rocket League**. Ranked's score line and forfeit notice use the same names.
- **In the hub only the icon** (ranked 0.5.3, Y 0.1.5): on Y and in ranked their role's icon in its colour next to the name, the role as its tooltip ("Developer · Built BoostHub"); no text tag there any more.

---

## [0.2.0-beta.17] – Plain crew tags (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Plain crew tags** (crew 0.2.1): simple and clean instead of made-up names: **| Developer**, **| RL Career Hub**, **| Modder**, **| Tester**, each in its colour next to the name.

---

## [0.2.0-beta.16] – The crew's tag instead of a title (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **The crew carries a tag, not a title** (crew 0.2.0): a title is something anyone can pick, so the crew no longer wears one in Rocket League. Instead their name stays as it is and a tag in their role's colour sits next to it: **ikwy | Developer**, **STA | Hub Creator**, **Milan | Modsmith**, **quindub | Vanguard**. Only the crew list gives it. Shown on Y (posts, account lists) and in ranked (leaderboards, the match screen, profiles with what they did, the invite list). The setting "Crew titles in Rocket League" is gone.

---

## [0.2.0-beta.15] – The BoostHub crew (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **The BoostHub crew** (new plugin, crew 0.1.0): the people behind BoostHub, RL Career Hub and its add-ons, and BoostHub's testers, as real players in every career (free agents at first). So they are wherever players are: the ranked world and its leaderboards, cups and tournaments, Y, transfers, world stats, player profiles, and in your match as bots.
  - **Roles:** BoostHub Founder (ikwy), Hub Architect (STA, Elekid, MaskedDev: RL Career Hub), Modsmith (the add-on makers: Milan, r1nnit, LMDZN, Billy, Axou, Yami, Fibby, Jinxy, Matiyo), Vanguard (the day-one testers: quindub).
  - **In Rocket League:** their title above the car and on the scoreboard, in their role's colour (gold, purple, mint, ice blue). Your own player's title stays yours.
  - **An icon per role** next to their name: on Y (posts and account lists) and in ranked (leaderboards, the match screen, profiles, the invite list).
  - Nobody twice: a player with the same name already in the career is that crew member (your player named "ikwy" shows as the founder). The list is `core/plugins/crew/crew.json`. Settings: **The crew in the world**, **Crew titles in Rocket League**.

---

## [0.2.0-beta.14] – Party rules like Rocket League, the kickoff waits for the bots (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Party rules as in Rocket League** (ranked 0.5.0), from Epic's own help page:
  - **No rank limit in 2v2 and for a full 3-stack.** The old 450 MMR limit is gone. The one rule left is Rocket League's: **two players queueing 3v3** (the third from the queue) must be **at most 3 ranks apart**; the invite list says "3v3 only as a trio" and the 3v3 card says why. Mates are still less keen to queue far from their level.
  - **The party MMR leans more towards the best player from Champion up** (three quarters of the way from the average to the best, below Champion half way).
  - **The lower ranked player earns more for a win and loses less for a loss**, the higher ranked one the other way round: each member's change goes by his side, halfway between his own MMR and the party's. The match screen's win chance and +/- MMR show it.
  - World players' MMR after a ranked game with you is worked out from their own side's view now (the opponents were counted from yours).
- **The first kickoff waits for the bots** (bots 0.3.1, car presets 0.4.6, BakkesMod plugin): RLBot starts the bots only once the match has loaded, so their cars could stand still for a few seconds. Our relay in front of every bot now tells the BakkesMod plugin when its bot starts and when it has loaded; after your key press the held kickoff goes on only once every bot is ready (the notice says "Bots loading … 1/3"), at most 20 seconds. Psyonix bots are not waited for. Setting **Wait for the bots at the first kickoff** (Plugins → Bots → Performance, on by default). The kickoff hold itself is ranked's (setting "Hold the first kickoff").

---

## [0.2.0-beta.13] – Party matchmaking like Rocket League (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **A party searches like in Rocket League** (ranked 0.4.1): with a party MMR weighted towards its strongest player (half the party's average, half its best), no longer with your own MMR. A GC1 queued with an SSL now meets teams near the SSL's level, not GC1 teams; the win chance and the MMR change are worked out from that party MMR too (a random third in 3v3 counts at his own MMR). The 450 MMR limit for a party stays.
- **You see it:** the party card shows what you search with in 2v2 and 3v3 ("2v2: you search at 1,784 MMR (you 1,435)"), the match screen "Party MMR 1,784: the search went by it".

---

## [0.2.0-beta.12] – Win streak bonus in ranked (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Win streak bonus** (ranked 0.4.0): from the third win in a row, every mode (1v1, 2v2, 3v3) gives extra MMR on top of the normal gain: +1 on the 3rd win, +2 on the 4th, +3 on the 5th, +4 from the 6th on. A loss ends the streak; placement matches have none. Setting **Win streak bonus**: Normal (default), Light (+1, +1, then +2) or Off.
- **You see it everywhere:** the mode card ("Next win: +2 MMR streak bonus"), the match found screen (the win's MMR includes it, "incl. +2 streak bonus"), the result ("incl. +3 streak bonus" and what the next win brings), the recent games (the bonus beside the MMR change), the home card ("4 wins in a row · +2 bonus"). Other plugins read it through the "ranked" service (`me(mode).bonus`) and the `ranked:game` event (`bonus`, `streak`).

---

## [0.2.0-beta.11] – Match preview without a scrollbar (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **No scrollbar in the match preview** (career UI 0.1.5): the left column was a little taller than the pitch beside it, so the page scrolled a few pixels and showed a bar on the right. The panels are a little tighter up to 1100 px of height, the compact look starts at 960 px, "3 more to learn" sits on the kickoff calls' title line, and the bar is never shown. Checked at 1366 × 768, 1600 × 900, 1816 × 1025 and 1920 × 1080: nothing scrolls.

---

## [0.2.0-beta.10] – The match preview as a pitch (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Both teams on one pitch** (player cards 0.3.0): the match preview shows the match like your own line-up: one field, the home side on the left as in the header, both teams facing each other in their formation (in 3v3 one at the back, two up front towards the middle), big cards for everyone, your side with its chemistry links, each team's crest, tag and average rating in its corner. 2v2 and 1v1 duels get their own spots. "Our / Their line-up" is gone: both are there.
- **Kickoff calls on the left** (career UI 0.1.4): between Form and Team chemistry, as a panel of its own (the key above its choice; on small screens beside it).
- **No more overlap at the bottom:** the buttons (Back, kit, Play match) always stay above the key hints. When the window is too low for everything, the middle scrolls instead. Smaller windows (1366 × 768) get a lower header and tighter panels, so the pitch keeps its size; checked at 1366 × 768 and 1920 × 1080.

---

## [0.2.0-beta.9] – Hotfix: player cards and player photos (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Player cards and player photos work again in the hub** (player cards 0.2.1, player photos 0.1.1): in beta.8 their part in the game window did not start ("require is not defined" in `logs\core.log`), so there were no cards in the line-up or the match preview and no own pictures. They now share their code the way the game window allows.
- For plugin developers: a test now fails when a plugin's window code uses `require` without a guard (the game window has none: share code through `ctx`, as `records` and `region-stats` do).

---

## [0.2.0-beta.8] – Ranked parties and scrims, player cards in the match preview, player photos (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Ranked party** (ranked 0.3.0): **Invite a mate** on the ranked screen: team-mates, pros who follow you on Y, ranked friends and old partners, with MMR, gap and chemistry. They say yes or no by your relationship, their form, the MMR gap (450 at most) and their own match day; four invites a day. One mate (2v2, or 3v3 with a third from the queue) or two (a **3-stack**, 3v3 only). The party lasts the day; mates leave when tired, on a match day or after a losing run (setting).
- **Chemistry everywhere:** games together build it both ways, the first games of an evening the most. Squad cards, wellbeing, the bots and now the quick sim read it. In the solo queue partners land in your team now and then; in your club's matches the **coach starts a bench player with much better chemistry** next to you (setting **Chemistry in the line-up**).
- **Mates ask on Y** (a mention plus the invite), after a good evening "same time today?". A party mate on a **losing run is tilted**: he plays worse and may leave. **Known duos and trios** of one club or two friends turn up as opponents.
- **Warm-up and the coach's feedback:** one ranked game before an official match earns a little trust and +0.5 match rating; four or more is grinding. The coach writes it to your inbox (warm-up, grind, the week, the line-up, scrims), the first time with the reason (setting **Feedback from the coach**).
- **Scrims:** a friend at another org proposes one on Y (Bo1, Bo3 or Bo5, 3v3 or a 2s scrim), or you ask from his profile. Play it in Rocket League as a series or simulate it: no MMR, no stats, but chemistry, trust with the coach and a better view between the clubs (setting **Scrims**).
- **Recommend a partner to your club:** a free agent you played 8+ games with and get on with; the club decides by its roster and his level.
- **Player cards in the match preview** (player cards 0.2.0): both teams as cards (yours big, theirs as chips, "Their line-up" swaps them), in every fixture with the game's preview and in Kick Off. Switch: Plugins → Player cards.
- **Player photos** (new plugin, player photos 0.1.0): your own picture for any player (profile or a folder), then the game's photo, then BoostHub's free-licence photo pack (empty for now: no free photos of RL pros found yet). Without a photo the cards show an avatar in the club's colours.
- **Only Rocket League's own scoreboard** (car presets 0.4.5): *Game default* now hides RL Career's own score line too; new option **RL Career's score line** to keep it.
- For plugin developers: `ctx.filesDir` (a folder for a plugin's own files); the "ranked" service has `party()` and `pals()`; new memory types `ranked:party`, `ranked:party-first`, `ranked:scrim`, `ranked:lineup`, `ranked:recommend`; the BakkesMod plugin's `board` command has `hubLine`.

---

## [0.2.0-beta.7] – Player cards, light bots for slow PCs, team names on the scoreboard (2026-12-14)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugin choices stay).

- **Player cards in the line-up** (new plugin, player cards 0.1.0): Team → Squad → Line up shows the starters as big trading cards and the bench as compact cards. Overall and playstyle, club crest and flag, the game's own photo where it has one, form and morale as round gauges (the two values that change a bot's strength) and three stats: **SHO, PAS, DEF**, worked out for every player from his goals, shots, assists and saves against the whole league (values from fewer than 10 games are marked "~"). Three tiers: PRO, ELITE (form +3) and SIGNATURE (an award or a big title this season). Chemistry links between the starters, and **Match strength** instead of the big club tile. All starter cards are the same size now (yours was smaller). Each part can be switched off.
- **Light bots for slow PCs** (bots 0.3.0): on weak PCs the bots stood still, drove in circles or ignored the ball. New setting **Plugins → Bots → Performance → Light bots**: Automatic (default, picks by your PC: nothing changes on a strong one) / Off / Light (same strength: one thread per bot, no background throttling, always the newest game state) / Lightest (the bots also see the game 60 instead of 120 times a second). `logs\bots-relay.log` says per bot whether it kept up. Built on r1nnit's Light Bots (MIT).
- **Team names on the Tab scoreboard, as in Rocket League** (car presets 0.4.4): it showed some esports team whose items a bot wore ("FUT Esports"). Now your club and the opponent when you play with your club mates (league, tournaments, Majors, national team, Kick Off), otherwise Blue and Orange. Setting **Team names on the Tab scoreboard** (on by default).
- **Who is who in the chats** (career UI 0.1.3): every conversation in Inbox → Chats shows the contact's role next to the name: Coach, Agent, Player.
- For plugin developers: plugins can read a core setting with `ctx.settings.core(key)`; the BakkesMod plugin has a new command `team-names`.

---

## [0.2.0-beta.6] – Rocket League's rank emblems and divisions, bots in the game's chat (2026-12-13)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugins stay). The rank on the scoreboard and the bots' chat in Rocket League need the BakkesMod plugin of this release.

- **Rocket League's rank emblems** (ranked 0.2.1): ranked shows the game's own emblems now, one for every step (Bronze I to Grand Champion III, Supersonic Legend, Unranked). Our own pictures (with the step I–III as chevrons) stay as a setting: Plugins → Ranked → "Rank emblems" → "BoostHub (our own)".
- **Every rank with its division:** "Champion I · Div III" now also on the player cards before a match (you, your team-mates and the opponents), on the home card and in its short line, besides the mode cards, the result, the leaderboards and the profiles.
- **Your rank in Rocket League:** in a ranked match the scoreboard at the top (BoostHub's scoreboard, car presets) shows "RANKED 2V2 // CHAMPION I · DIV III" above the score, your rank emblem as the blue crest and the opponents' average rank as the orange one (in the emblems you chose). During placements it says "Placement 3/10". The hub's own score line under it shows the division too.
- **Bots write into Rocket League's own chat** (bots 0.2.1): the bots' quick chat ("I got it!", "Take the shot!", "Nice shot!", "What a save!") now shows in the game's own chat feed, under the bot's name, like a real player's message: team-mates' calls with [TEAM], praise to the whole match. Until now it was RLBot's own text at the top left. New setting **Where the chat shows** (Plugins → Bots → Quick chat): *In Rocket League's chat* (default) or *As RLBot's text (top left)*. Without our BakkesMod plugin the bots fall back to RLBot's text by themselves.
- For plugin developers: the BakkesMod plugin has a new command `bot-chat`; a ranked fixture carries `rlcRanked.rank` and `rlcRanked.opp` ({ de, en, icon }).

---

## [0.2.0-beta.5] – Social Hub with YouTube and Twitch, ranked like Rocket League, four staff roles (2026-12-13)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugins stay). The LIVE badge in Rocket League needs the new BakkesMod plugin of this release.

- **Bot system no longer looks wrong:** while Bots → "One bot per player" is on and the career is on V3, the Bot system setting is dimmed with a note beside it: V3 does not switch bots, every player keeps his bot all match (like V2). Switch it off under Bots to change it.
- **Training loading screen in the BoostHub look:** the screen with the drill's name and the bar (in its own window over the game while Rocket League starts) is graphite and gold now, like the rest of the menu, from the first frame.
- **Rocket League comes to the front for the next drill:** a second drill runs in the game that stayed open; once it is ready, the game comes forward instead of staying behind the hub.
- **Staff: four new roles, twelve in all** (manager careers; staff plugin 0.2.0):
  - **Playstyle coach:** pick one of the game's six playstyles (Bruiser, Relentless, Tiki Taka, Anticipate, Technical, Trickster). Players of that style (main or extra) who played improve after every series: 25/35/45 % chance of +0.05/+0.07/+0.10 after a win, half after a defeat, never past their potential. A mail says who improved.
  - **Financial director** (no HQ needed): new negotiations (transfers, renewals, free agents) and content creator DMs start 5/10/15 % lower; from tier II a finance report every month.
  - **Data analyst** (no HQ needed): a monthly report with results, the season's best players and things to watch (injuries, form, morale, contracts); from tier II an opponent report the day before every series (strength, their players, their last series), from tier III with the head-to-head and their playstyles.
  - **Social media manager:** posts for the club on Y and grows the club's YouTube and Twitch (see the Social Hub below).
  - **Mental coach:** a lost series costs form 10/20/30 % less often. **Media trainer:** players are ready for the next media job 1/2/3 days sooner.
  - **Small start:** a new manager career begins with one scout instead of the game's three (setting). Reports by mail can be turned off; the effects stay.
- **Settings from the start screen:** the settings (and every other BoostHub page) opened before a career is loaded showed the start screen's tiles and title through the page. The start screen is hidden under the page now, like the career screens.
- **Plugins bring what they need:** turning a plugin on turns on the plugins it needs, turning one off turns off the plugins that need it (with a note which), and a needed plugin that is off starts with it. Built-in plugins no longer fail on each other's version numbers (the youth academy showed "needs staff ^0.1.0, installed is 0.2.0"; youth academy now asks for staff 0.2).
- **Ranked MMR like in Rocket League** (ranked 0.2.0; Plugins → Ranked → "MMR like Rocket League", per career; community question):
  - **How MMR is given:** "Like Rocket League" (new default): a game gives only what the strength of both teams says, like the real game's Elo-like system. At the very top few players are searching at your level, so the search widens and the opponents are more often weaker: then a win gives little and a loss costs more (the match screen says so). "Thin air" keeps the previous rule (less for a win and more for a loss by your world position, even against equal opponents).
  - **MMR per even game:** 5–20, Rocket League about 9 (more during placements and after a break, as before).
  - **Top of the world:** "Like Rocket League" (new default) gives every mode the real ladder's shape at the top (Season 24, end of 2026): 2v2 high and wide (#1 about 2,650, #10 about 2,550, #100 about 2,300; real 2,680–2,730 / 2,537 / about 2,320), 3v3 narrow (#1 about 2,090, only a few Supersonic Legends; real #1 2,050–2,120, SSL from 1,868), 1v1 as it was (it fits already: ours about 1,830, real 1,808–1,836). "Compact" keeps the previous top (2v2 and 3v3 alike, #1 about 2,340). Further down nothing changes. Switching keeps everyone's place, your own MMR too; the bots play as strong as before.
  - **Real players:** Ranked → Leaderboards → "Real players": copy a leaderboard from a tracker site in your browser and paste it in (per mode). Rank, name and MMR are read from tabs, spaces or one cell per line; the players take over the places of unknown players with a similar MMR, keep playing from then on and are marked "real". Pros of your career with the same name are recognised and moved to their MMR. Nothing is loaded from the internet. Setting "Real players" (on): off gives the made-up names back, the list stays saved.
  - **At a new season:** soft reset (as before) or no reset (only new placements).
  - Placement games moved into the same section.
- **New Socials page: the Social Hub** (new plugin creator-hub 0.5.0):
  - Career › Socials is a page of cards now: switch between **Y, YouTube and Twitch** with L1/R1, your **profile card** with all three numbers, and **All channels**, a ranking of players, clubs and creators by their reach (big view with every channel, by platform).
  - You have a **YouTube channel** (subscribers) and a **Twitch channel** (followers) of your own; they grow with your Y followers. In a manager career they are the club's. Pros, clubs and creators have their own YouTube and Twitch numbers, always the same per person.
  - The Y card and "Create post" open the game's Y (with Y neu: straight into "Post"). Off under Settings: the game's Socials page as before.
  - **YouTube videos:** "Upload video" opens a choice of presets, each needing something that really happened: My latest games (a series in the last 14 days), Champion run (a title in the last 30 days), MVP highlights, Tutorial (pick a mechanic; a better player's tutorial convinces more), Me vs my rival, Ranked grind, Event vlog, Settings & camera, Q&A, or your own title. Managers get club videos (matchday highlights, player portraits, vlogs).
  - Every video has a thumbnail with your face in the middle and the title on it. Views come in day by day (tutorials and settings videos for weeks), with likes, comments and new subscribers; the comments show only under your own videos. One video a day; filming costs a little energy; announcing it on Y brings more views.
  - At the start of a month YouTube pays the last month's views ($3 per 1000) into your wallet or the club budget (setting "YouTube income"). A video passing 100K or a million views makes a mail (and the news).
  - **Twitch streams:** "Start stream" (with your own title or a picked one) goes live. The stream covers every game of your team and your ranked games, until you end it or the day after a game. A streamer view shows your picture with a LIVE badge and the viewers on the left and the chat on the right. The chat goes through each game once it is over, goal by goal: it cheers goals, goes "L" and "push yourself" at 0:10, loses it at a comeback and in overtime; between games it chats, more with more viewers. Games and wins bring followers and subs; now and then a streamer of the scene raids you, and at the end you can raid one yourself (they remember it).
  - While you stream, a red LIVE badge with the viewers sits at the top of the hub. A stream that ends by itself sends a summary by mail; streaming costs a little energy.
  - At the start of a month Twitch pays your subs ($2.50 each) and the ads; without streaming that month many subs run out. The setting "YouTube and Twitch income" (was "YouTube income") turns both payouts off.
  - **Social media manager:** in a player career you hire one in the Social Hub (three candidates a month, tiers I–III, a monthly fee from your wallet; unpaid, he quits); in a manager career he is the new staff role. He posts on Y as you or as the club: every series result, a won final as a title post, MVPs and follower milestones; from tier II he announces your new videos (more views) and streams (more viewers); from tier III he calms the fans after a defeat. Your channels grow 5/10/18 % faster. What he posts can be switched off kind by kind; his last posts show on his page.
  - **LIVE in Rocket League** (needs the BakkesMod plugin; a new build of it): while you stream, the game shows a red LIVE badge, your viewers and the stream's chat. In your career matches the chat reacts to every goal as it happens (a 0:3 brings "L", a comeback makes it lose it), and the game is not gone through again afterwards. Settings under Socials → "LIVE in Rocket League": on/off, the spot (eight, default top left), size, in matches only or also freeplay and training, viewers, title, chat, how many lines and how long they stay. Never in online matches.
- For plugin developers: a setting can be `lockedBy` another plugin's setting (dimmed, with a note); `drillStyles` in plugin.json styles the training loading window; a tab can `replace` another one (e.g. a game screen's tab).
- **Controller starts where you want to go:** the match preview starts on **Play match** (not on a player card, with the kickoff calls in between), the screen after a match on **Continue**, Kick Off on Play. Pages can name their start tile (`data-focus-default`, `ctx.focus.preferStart`).
- **Back from Y lands in the Social Hub:** opening Y from the Social Hub and closing it showed the game's old Socials page; now the Social Hub comes back.
- **Profile picture no longer cut off** on the Social Hub's profile card and channel pages (the banner was drawn over it).
- **LIVE on your avatar:** while you stream, the avatar at the top right gets a red pulsing ring and a LIVE badge, on every screen; it switches the moment you go live or end the stream (the badge no longer stays after a stream ended).
- **Where is the news?** The Social Hub's switch shows a red count on **Y** (new mentions and followers, until you open Y; the Y card then opens Notifications), **YouTube** (views milestones, payouts) and **Twitch** (stream summaries, payouts), until you look at that platform. The Socials tab shows the sum.
- **Typing in a search box:** Q, E and the other menu keys type in the Settings search (and every other text field of BoostHub pages) instead of switching the page.
- **Every Rocket League title** (titles 0.2.0; Team → Titles):
  - **All titles:** besides the titles a player has won, a second list holds all **1,542 titles of Rocket League** (Grand Champion and Supersonic Legend of every season, every RLCS title, tournament, event and Rocket Pass title, community titles …), with a search and groups (Ranked & seasons, RLCS & esports, tournaments, community, events). Every title shows in its real colours (gold, ice blue, red, pink, purple …), in the list and in the preview, and in Rocket League it shows as the game's own title.
  - **Your own titles:** write a title (up to 32 characters) and give it one of the **27 colours** titles have in Rocket League (gold with an orange glow, purple, pink, white with a pink glow, the house colours …). Up to 30 own titles per career, for every player of your club and yourself; change or delete them any time.
  - Both can be switched off (Plugins → Titles: "Every Rocket League title", "Your own titles"). The list of titles comes from OpenRLApi (MIT, see THIRD_PARTY_NOTICES).

---

## [0.2.0-beta.4] – Hotfix: ranked start rank (2026-12-13)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugins stay).

- **Fixed: ranked start rank unreadable.** In a new career, the choice "Where do you start?" on the Ranked page (by my skill, Diamond, Champion, Grand Champion) showed as plain white boxes with unreadable text. It has the menu's own look again (ranked 0.1.2).

---

## [0.2.0-beta.3] – Rocket League stays open, showmatches in Rocket League, forfeits everywhere (2026-12-13)

Installs with automatic updates on (and **Beta versions too**) get it by themselves; otherwise Settings → Updates → **Check now**, or unpack the ZIP and run `Install.bat` once over your install (saves, settings and plugins stay).

- **Bots that stay the same bot.** RL Career Hub's bot system V3 changes which bot plays each player at every kickoff, so a match swings between strong and clueless and back. BoostHub keeps **one bot per player for the whole match** and makes weaker bots *steadily* weaker (they react later instead of whiffing at random). On by default (Bots plugin: "One bot per player", "Steady"); every part can be switched off.
- **Rocket League stays open for the next series**, also in another arena or at another event. RL Career Hub used to restart the game for the new event posters; now the next series starts in the open game (optional setting to restart for the new posters).
- **Showmatches against rivals and friends are played in Rocket League:** a 1v1 against the pro's bot at his own strength, with our scoreboard. Before it starts you pick **one game or best of 3, 5 or 7** and **1 to 10 minutes** a game. It counts for head, fans, followers and the relation, never for the season. **Simulate** is still there.
- **Forfeits in every match:** opponents give up in career series, tournaments, showmatches and Kick Off when they are hopelessly behind (weak and shaky players sooner, pros rarely, everybody at 10:0). You can give up yourself in the pause menu (hold Square, X or F). Two new settings under Career settings → **Forfeits**.
- **Scoreboard:** waits for the kickoff countdown instead of covering the hub's match card; the hub's old score line is hidden while ours shows; both survive a Rocket League restart. The orange side of **Esports Pro** fits again (it had a gap and cut the name short).
- **Menu:** the hub's status messages are a readable card above the button hints; the training tile shows when you can train next.
- **Fixed:** a showmatch decided in Rocket League but cut short (the hub stopped) is counted the next time the career loads instead of being lost.
- Beta: please report bugs as GitHub issues with `Documents\RL Career Core\logs\core.log`.

---

## [0.2.0-beta.2] – Auto updates, new scoreboard, career settings (2026-12-12)

Install it once over beta 1 (unpack, `Install.bat`): saves, settings and plugins stay. From this version on BoostHub updates itself.

- **Automatic updates:** BoostHub finds new versions on GitHub, downloads only the parts that changed and puts them in at the next start; bottom left shows what is going on. On or off in the setup and under Settings → Updates (**Check now** there too).
- **New scoreboard in the match:** three designs (**Esports Pro**, **Minimal Broadcast**, **Cyber Tournament**) with your career's team names, logos and colours, the clock, the series and the competition. "Automatic" picks by competition. Ranked shows Blue vs Orange, Kick Off your two clubs. Settings → Auto-Presets → Rocket League → "Scoreboard in the match". Needs the BakkesMod plugin.
- **Career settings (new plugin):** change **difficulty**, **series length**, **bot system** and **match length** at any time, no new career and no save editing. Match length **1, 2, 3, 4, 5, 10 or 20 minutes**, separately for career, ranked and tournaments if you like.
- **Search** at the top of the settings page.
- **Fixed:** after a series the hub flashed up and fell behind Rocket League again; in 1v1 Rocket League now comes to the front once the match is loaded.
- Beta: please report bugs as GitHub issues with `Documents\RL Career Core\logs\core.log`.

---

## [0.2.0-beta.1] – First public beta (2026-12-12)

The first build to download: everything under "In Progress" above that is marked built or done is in it.

- **Install:** unpack the ZIP and double-click `Install.bat`. No questions; it finds RL Career Hub, takes over your saves, turns every plugin on and starts **RLC BoostHub**.
- **First-run setup:** a guide explains each part in plain words, checks it and fixes what it can; help for "BakkesMod did not connect to this game".
- **Ranked:** play 1v1, 2v2 and 3v3 in Rocket League; you can forfeit when behind (pause, hold Square/X or F); opponents may forfeit.
- **Kick Off:** 1v1 / 2v2 / 3v3 and single game / Bo3 / Bo5 / Bo7.
- **Bots:** steady team-mates who don't bump you and leave you the ball, quick chat, strength sliders.
- **World stats, content creators, team voice, tournament hosting, a new chat menu** and many fixes.
- Beta: please report bugs as GitHub issues with `Documents\RL Career Core\logs\core.log`.

---

## [0.3.0] – One system for all features (not released yet)

### New
- **One career, one system.** All features share:
  - every player's condition (body, head, load);
  - relationships (what players, coach and club think of you, with reasons);
  - a career memory that records and awards already write into.
- Effects of different features on rating, morale and training add up in one place and can be broken down.
- Dialogs, decision prompts and notifications in the menu look; usable with a controller, stackable, ○ closes.
- Home screen cards for features.

### Improved
- Record notifications use the new notifications; △/Y or V opens the record.
- The awards gala gets controller focus through the core, even when a game window is open.
- While a match is running, the core blocks all actions except those built for it. "Sim the rest" no longer needs an exception for that.
- A change to a game function now applies to every call. Before, part of the game could still get the old version.
- "Play as a pro" also works when a manager career was loaded before.

### Fixed
- On the world map, ✕ on a region could cause an error.

### For plugin developers
- `plugin.json`: `features` (a list, also `{ de, en }`), `description` in German and English.
- Settings with `secret: true` (e.g. API keys): a password field, the window never sees the value.
- Home screen cards: `chip` may be a function.
- `ctx.career.score(a, b)` and `peekCondition(player)` read without creating anything.
- `modify("training")` now affects real training (manager training and drills).
- `ctx.career`: `mail`, `news`, `post`, `money`, `morale`, `condition`/`nudge`, `relation`/`relate`, `remember`/`memory`, `modify("rating"|"morale"|"training")`, `explainRating`.
- `ctx.ui.overlay`, `choice`, `notify`, `addHomeCard`, `onAction`; `ctx.focus.pushModal`.
- `ctx.actions.register(name, fn, { duringMatch: true })`; `ctx.game.language()`, `ctx.game.matchRunning()`.
- Window: `ctx.game.refresh()`, `ctx.i18n.language()`, `ctx.i18n.onChange()`.
- Hooks: `engine:x` and `league:x` are one hook point; `{ anyCareer: true }`; `ctx.hooks.canonical(id)`.
- Plugins can reach the names of `kickoff.js`, `season-history.js` and `car3d.js` in the game window.
- Settings sections may be translated (`{ de, en }`).

---

## [0.2.0] – New menu (not released yet)

### New
- New menu in the graphite-and-gold look:
  - player badge on the left;
  - date, money and profile picture on the right;
  - sections and tabs without bar backgrounds.
- Full control with controller, mouse and keyboard on every page; something is always selected.
- L1/R1 and L2/R2 in game windows too, with the buttons right next to the tabs.
- Quick navigation: hold L2.
- Right stick scrolls lists and windows.
- Our own selection list for dropdowns, usable with a controller.
- Lists show their content as soon as you move onto them: inbox, goals, regions, tables, kickoff strategies.
- New match preview: form panel, match details, pitch, gold "Play match" button.
- New Kick Off menu: cards, squad and world at the top, gold "Play" button.
- Inbox across the full width, with sender, date and subject.
- Agency: notifications across the full width and scrollable.
- Training with new cards; our bar at the top instead of the old one.
- The world map highlights the selected region directly.
- The calendar fills its whole tile.
- One background for all pages. Game windows sit directly on it instead of in large cards.

### Improved
- After closing a window, the selection stays where it was; the page no longer jumps.
- To the right of "Squad list", the selection no longer jumps into the bar at the top.
- After a player profile, you land on the same player again.
- Goals switch as you move through them; no second click needed.
- Selection frames in lists no longer cover their neighbours.
- No duplicate buttons in the button bar.

### Fixed
- You couldn't get out of the game settings in the main menu anymore. Now it works with ○ or the new Back button.
- ○ now closes the language menu.
- Kickoff strategies opened again after closing and reopening training.
- Cut-off content: calendar, tables, socials feed, notifications.

### For plugin developers
- Plugins can now also reach the title, event, world and season archive parts of the engine (`titles:`, `events:`, `world:`, `season-history:`).
- `ctx.game.get` / `set` / `scopes`.
- `game.names` checks in the running game which names exist.

---

## [0.1.0] – Base system (not released yet)

### New
- Install with a double-click (`Install.bat`).
  - Carries over the saves.
  - Changes the game only by two appended lines.
  - Also serves to repair and update.
- Plugin system:
  - `plugin.json` with dependencies, conflicts and capabilities (`provides`), so nothing runs twice;
  - settings global or per career;
  - own data in the save with versions and migrations;
  - hooks on game functions, services and actions.
- Broken plugins are skipped, the game keeps running.
- Core menu (F10) with settings, plugin list and system page (found game parts, log, folders).
- Language packs as a plugin, with "Create language pack".
- Core updates from inside the game.
