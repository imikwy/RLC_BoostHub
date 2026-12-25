// Co-op in the game (game thread, from tick() and the match-end hook): the host's game becomes the LAN server of the
// match, the friend's game joins it through the hub's tunnel; the pure part is coop.h.
//
// Host:   wait (menu or free play) -> "opening" (the host command ran) -> "listening" (the server is there: the game's
//         own bots never fill it, the humans are kept on blue) -> "playing" (the core's "start": 0:0, the full clock,
//         a fresh kickoff) -> "ended" (the result went to the core as "coop-result"). "failed" with a why.
// Friend: wait (menu or free play) -> "joining" (the join command ran) -> "joined" (in the host's match).
//
// Every step is one log line ("coop: ..."), so a live test can be read from BakkesMod's console.
#include "plugin.h"
#include "util.h"

#include "bakkesmod/wrappers/includes.h"

#include <algorithm>
#include <map>

namespace rlcc {

namespace {
constexpr int64_t kTravelWaitMs = 60 * 1000;   // the game reaches the menu or free play within this
constexpr int64_t kOpenMs = 60 * 1000;         // the hosted map is there within this
constexpr int64_t kJoinMs = 45 * 1000;         // one try to join
constexpr int kJoinTries = 4;                  // then "failed"
constexpr int64_t kGoneMs = 4000;              // the friend's game out of the match this long: left

std::vector<coop::Line> linesOf(ServerWrapper sw) {
	std::vector<coop::Line> out;
	if (sw.IsNull()) return out;
	ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
	for (int i = 0; i < pris.Count(); i++) {
		PriWrapper p = pris.Get(i);
		if (p.IsNull() || p.IsSpectator()) continue;
		const int team = p.GetTeamNum();
		if (team != 0 && team != 1) continue;
		coop::Line l;
		UnrealStringWrapper n = p.GetPlayerName();
		l.name = n.IsNull() ? std::string() : toUtf8(n.ToWideString());
		l.team = team;
		l.bot = p.GetbBot() != 0;
		l.score = p.GetMatchScore();
		l.goals = p.GetMatchGoals();
		l.assists = p.GetMatchAssists();
		l.saves = p.GetMatchSaves();
		l.shots = p.GetMatchShots();
		out.push_back(l);
	}
	return out;
}

PriWrapper priAt(ServerWrapper sw, const std::vector<coop::Line>& lines, int index) {
	// the same walk as linesOf: the index-th PRI that made it into the lines
	ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
	int k = 0;
	for (int i = 0; i < pris.Count(); i++) {
		PriWrapper p = pris.Get(i);
		if (p.IsNull() || p.IsSpectator()) continue;
		const int team = p.GetTeamNum();
		if (team != 0 && team != 1) continue;
		if (k == index) return p;
		k++;
	}
	(void)lines;
	return PriWrapper(0);
}

int teamScore(ServerWrapper sw, int num) {
	ArrayWrapper<TeamWrapper> teams = sw.GetTeams();
	for (int i = 0; i < teams.Count(); i++) {
		TeamWrapper t = teams.Get(i);
		if (!t.IsNull() && t.GetTeamNum() == num) return t.GetScore();
	}
	return 0;
}
}  // namespace

void RLCareerCore::coopPhase(const std::string& phase, const std::string& why) {
	if (phase == coopPhase_ && why == coopWhy_) return;
	if (phase != "listening") coopLobbyRelease();  // a lobby on hold never stays paused: started, failed, stopped
	coopPhase_ = phase;
	coopWhy_ = why;
	coopSince_ = nowMs();
	logLine("coop: " + coopRole_ + " match " + std::to_string(coop_.match) + " -> " + phase + (why.empty() ? "" : " (" + why + ")"));
	writeStatus(true);
}

// Other BakkesMod plugins that host LAN games keep a server password of their own: LanMod's "sv_password" (seen on a
// player's PC). A host with it set asks the friend for that password, not ours ("Cannot join game. Password does not
// match."). For a co-op match it takes the match's password on both sides, and its own value comes back after.
void RLCareerCore::coopPassword(const std::string& pw) {
	CVarWrapper cv = cvarManager->getCvar("sv_password");
	if (cv.IsNull()) return;
	if (!coopPwSaved_) {
		coopPwWas_ = cv.getStringValue();
		coopPwSaved_ = true;
	}
	cv.setValue(pw);
	logLine("coop: sv_password (another plugin's LAN password) set to the match's");
}
void RLCareerCore::coopPasswordBack() {
	coopLogins(false);
	if (!coopPwSaved_) return;
	CVarWrapper cv = cvarManager->getCvar("sv_password");
	if (!cv.IsNull()) cv.setValue(coopPwWas_);
	coopPwSaved_ = false;
	coopPwWas_.clear();
	logLine("coop: sv_password back to its own value");
}

namespace {
const char* kLogin = "Function TAGame.ListenServer_TA.AllowPlayerLogin";
struct GameString {  // Unreal's FString
	wchar_t* text;
	int32_t count, max;
};
/** the text of a string of the game's, "" when it is none (its last character is always a zero) */
std::wstring textOf(const GameString& s) {
	if (!s.text || s.count < 2 || s.count > 1024 || s.max < s.count) return L"";
	std::wstring t(static_cast<size_t>(s.count), L'\1');
	if (!uobj::read(s.text, &t[0], t.size() * sizeof(wchar_t)) || t.find(L'\0') != t.size() - 1) return L"";
	t.pop_back();
	return t;
}
}  // namespace

// The password a friend is asked for is none of the URL's: Rocket League takes the one of the player's own private match
// settings, and whoever once typed one there has it in every lobby (the game's log: "AllowPlayerLogin password mismatch.
// Expected=... Given=..."). So the host looks at a login first: with this match's password it goes on with the one the
// game wants to see, any other one is left for the game to refuse. The saved password stays on this PC.
// The text is changed where it is, never made longer than the game's own memory for it (joinCommand leaves room).
void RLCareerCore::coopLogins(bool on) {
	if (on == coopLoginHook_) return;
	coopLoginHook_ = on;
	if (!on) return gameWrapper->UnhookEvent(kLogin);
	gameWrapper->HookEventWithCaller<ActorWrapper>(kLogin, [this](ActorWrapper, void* params, std::string) {
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		if (!params || coopRole_ != "host" || sw.IsNull() || !uobjReady()) return;
		uint8_t* game = reinterpret_cast<uint8_t*>(sw.memory_address);
		const int at = reflect_->property(game, "MatchSettings");
		constexpr size_t kPassword = 48;  // CustomMatchSettings: tags, map, mode and players, name, password
		GameString s{};
		if (at < 0 || !uobj::get(game, static_cast<size_t>(at) + kPassword, &s)) return;
		const std::wstring wanted = textOf(s);
		if (wanted.empty()) return;  // nothing saved: the game asks for none
		for (size_t off = 0; off < 0x100; off += 8) {
			GameString o{};
			if (!uobj::get(params, off, &o)) return;
			const std::wstring now = textOf(o), then = coop::loginOptions(now, fromUtf8(coop::password(coop_)), wanted);
			if (then.empty()) continue;
			if (then.size() + 1 > static_cast<size_t>(o.max)) return logLine("coop: a friend's login: no room for the lobby's own password");
			const int32_t n = static_cast<int32_t>(then.size() + 1);
			if (uobj::write(o.text, then.c_str(), static_cast<size_t>(n) * sizeof(wchar_t)) && uobj::write(static_cast<uint8_t*>(params) + off + sizeof(wchar_t*), &n, sizeof n))
				logLine("coop: a friend's login: right password, passed on as the one this game has saved");
			return;
		}
	});
}

// A while after a match Rocket League's lobby starts the next game by itself, and takes its rules from the player's own
// saved private match settings, whatever the lobby was opened with. Whoever once saved unlimited jumps there has them in
// that game (found after PaLeRider's report of a cup; the game's log: "ProcessServerTravel: ...?Lan?Listen?GameTags=UnlimitedJumps,PlayerCount2").
// They go out of the address before the game reads it; what is saved on this PC stays as it is. Emptying the lobby's
// own MatchSettings does not help, the game reads the saved ones again (tried 2026-12-25).
void RLCareerCore::initCoop() {
	gameWrapper->HookEventWithCaller<ActorWrapper>("Function Engine.GameInfo.ProcessServerTravel", [this](ActorWrapper, void* params, std::string) {
		// our lobby only: the match running now, or the one that just ended here
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		const uintptr_t at = sw.IsNull() ? 0 : static_cast<uintptr_t>(sw.memory_address);
		if (!params || !(coopRole_ == "host" || (at && at == coopDoneServer_))) return;
		GameString s{};
		if (!uobj::get(params, 0, &s)) return;
		const std::wstring url = textOf(s), then = coop::ownRules(url, fromUtf8(coop_.tags));
		if (url.find(L"?Lan") == std::wstring::npos || then.empty() || then.size() >= url.size()) return;
		const int32_t n = static_cast<int32_t>(then.size() + 1);
		if (uobj::write(s.text, then.c_str(), static_cast<size_t>(n) * sizeof(wchar_t)) && uobj::write(static_cast<uint8_t*>(params) + sizeof(wchar_t*), &n, sizeof n))
			logLine("coop: host: the lobby's next game without this game's saved private match rules: " + toUtf8(then));
	});
}

void RLCareerCore::handleCoop(const Json& c) {
	coop::Order o;
	std::string why;
	if (!coop::parse(c, &o, &why)) {
		logLine("coop: command refused: " + why);
		return;
	}
	const int64_t now = nowMs();
	if (o.action == "stop") {
		if (coopRole_.empty()) return;
		logLine("coop: stop (match " + std::to_string(o.match) + ")");
		// a friend in the host's match: it is the finished one now (the end screen stays, the next lobby is joined from it).
		// Only the co-op match itself: a stop after a join that failed or was called off must never mark another
		// online match (a ranked match of the friend's own) as finished
		if (coopRole_ == "join" && coopPhase_ == "joined" && where_ == Where::Online && coopGuestServer_) {
			ServerWrapper og = gameWrapper->GetOnlineGame();
			if (!og.IsNull() && static_cast<uintptr_t>(og.memory_address) == coopGuestServer_) {
				coopDoneServer_ = coopGuestServer_;
				coopEndedServer_ = coopGuestServer_;
				coopDoneAt_ = nowMs();
				coopDoneWhere_ = Where::Online;
				coopDoneHeld_ = false;
				coopDoneAdopted_ = false;
				coopFreeplayGone_ = false;
				coopDoneMap_ = gameWrapper->GetCurrentMap();
			}
		}
		coopLobbyRelease();  // a lobby on hold is never left paused
		coopPasswordBack();
		// a start given up in the lobby: out of it at once. The host stood in it alone, and the next lobby waited for a
		// menu that never came ("the lobby opens" until the time was over)
		if (coopRole_ == "host" && coopPhase_ == "listening" && where_ == Where::Offline && coopServer_) {
			ServerWrapper mine = gameWrapper->GetGameEventAsServer();
			if (!mine.IsNull() && static_cast<uintptr_t>(mine.memory_address) == coopServer_) {
				logLine("coop: host: the lobby is given up: back to the menu");
				gameWrapper->ExecuteUnrealCommand("disconnect");
			}
		}
		coopRole_.clear();
		coopPhase_ = "idle";
		coopWhy_.clear();
		coopServer_ = 0;
		coopBase_.clear();
		writeStatus(true);
		return;
	}
	if (o.action == "start") {
		if (coopRole_ != "host" || o.match != coop_.match) {
			logLine("coop: start for a match we do not host (" + std::to_string(o.match) + ")");
			return;
		}
		coopStart(o);
		return;
	}
	coop_ = o;
	coopRole_ = o.action == "host" ? "host" : "join";
	coopFreeplayS_ = o.freeplayS;  // kept after the hub's stop: the end of this match counts from it
	coopServer_ = 0;
	coopBase_.clear();
	coopBotsReady_.clear();
	coopHadCar_ = false;
	coopHolding_ = false;
	coopHoldTries_ = 0;
	coopBlueTries_ = 0;
	coopBlueAt_ = 0;
	coopStartedAt_ = 0;
	coopNudges_ = 0;
	coopTries_ = 0;
	coopResultSent_ = false;
	coopDeadline_ = now + kTravelWaitMs;
	coopPhase("wait", "");
}

void RLCareerCore::coopStart(const coop::Order& o) {
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull() || static_cast<uintptr_t>(sw.memory_address) != coopServer_) {
		coopPhase("failed", "no server to start");
		return;
	}
	coopLobbyRelease();
	// RLBot pauses the game while its bots load (wait for agents) and in the LAN lobby it did not let go: the bots
	// stood at kickoff and nobody moved (ikwy and champ; a two-games test showed "LOS!" right after one unpause).
	// The start never leaves it paused.
	if (gamePausedNow()) {
		setGamePaused(false, false);
		setGamePaused(false, true);
		logLine("coop: the game was paused at the start (RLBot's wait for its bots): unpaused");
	}
	// every player's numbers from before the start (the host drove alone while the others came) are not the match's
	coopBase_.clear();
	for (const coop::Line& l : linesOf(sw)) coopBase_[l.name] = l;
	std::string how = o.how;
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	if (how == "reset" && pc.IsNull()) how = "round";
	if (how == "reset") {
		sw.SetScoreAndTime(pc, 0, 0, o.seconds, false, true);
	} else if (how == "round") {
		ArrayWrapper<TeamWrapper> teams = sw.GetTeams();
		for (int i = 0; i < teams.Count(); i++) {
			TeamWrapper t = teams.Get(i);
			if (!t.IsNull()) t.ResetScore();
		}
		sw.SetGameTimeRemaining(static_cast<float>(o.seconds));
		sw.StartNewRound();
	} else {
		sw.StartCountDown();
	}
	coopStartedAt_ = nowMs();
	coopNudges_ = 0;
	coopStartSecs_ = o.seconds;
	coopPhase("playing", how);
}

// after the start: the clock has to run within a few seconds (kickoff countdown, then play). If it stands, say how
// the game stands and push it on: unpause, then the countdown, then a new round (each once, each in the log)
void RLCareerCore::coopStartWatch(ServerWrapper sw, int64_t now) {
	if (!coopStartedAt_ || coopNudges_ >= 3) return;
	const int secs = sw.GetSecondsRemaining();
	// a paused game does not run, whatever its clock shows (it stood at 4:59 and counted as running)
	const bool runs = !gamePausedNow() && (secs < coopStartSecs_ || sw.GetbBallHasBeenHit() != 0 || sw.GetbOverTime() != 0);
	if (runs) {
		if (coopNudges_ < 3) logLine("coop: the match runs (" + std::to_string(secs) + " s left)");
		coopNudges_ = 3;
		return;
	}
	const bool paused = gamePausedNow();
	// a pause after the start is ended at once (RLBot paused the game for its bots right after our kickoff: the clock
	// stood 4 s until this watch came); a clock that stands unpaused gets its first push after 4 s (the countdown)
	const int64_t at[] = {paused ? 300 : 4000, 14000, 24000};
	if (now - coopStartedAt_ < at[coopNudges_]) return;
	logLine("coop: the clock stands at " + std::to_string(secs) + " s (paused " + (paused ? "yes" : "no") + ", countdown " +
	        std::to_string(sw.GetSecondsRemainingCountdown()) + ", humans " + std::to_string(coopCount_.humans) + ", bots " +
	        std::to_string(coopCount_.bots) + ")");
	if (coopNudges_ == 0 && paused) {
		setGamePaused(false, false);
		setGamePaused(false, true);
		logLine("coop: unpaused");
	} else if (coopNudges_ <= 1) {
		sw.StartCountDown();
		logLine("coop: countdown started");
	} else {
		sw.StartNewRound();
		logLine("coop: new round started");
	}
	coopNudges_++;
}

/**
 * After a co-op match: Rocket League's LAN lobby starts the next game by itself a while after the podium (the clock
 * back at 5:00, everyone on the field again: the owner and his friends were "taken out after a minute and pushed into
 * a new match", and then could not search, being "in a match"). The host holds that restart (paused) and the match
 * stays the finished one for us (its end screen, "over" in the status) until the next co-op match or until it is left.
 * Runs whatever the co-op role is: the hub stops the role at the result.
 */
void RLCareerCore::coopPostTick(int64_t now) {
	const bool inMatch = where_ == Where::Offline || where_ == Where::Online;
	ServerWrapper sw = where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : where_ == Where::Online ? gameWrapper->GetOnlineGame() : ServerWrapper(0);
	const uintptr_t addr = sw.IsNull() ? 0 : static_cast<uintptr_t>(sw.memory_address);
	if (coopDoneServer_) {
		if (!inMatch) {
			// left for the menu or free play: nothing of the finished match stays
			coopDoneServer_ = 0, coopEndedServer_ = 0, coopDoneHeld_ = false, coopGuestServer_ = 0;
			return;
		}
		if (!addr) return;  // a moment without a game event (the podium, a restart): no news
		// on its way to our free play: its game event (same map, still "offline" for a moment) is no restart to hold
		if (coopFreeplayGone_) return;
		if (addr != coopDoneServer_) {
			// The lobby's restart is a new game event in the same match (seen in the game: 68 s after the end). It
			// stays the finished match for us, unless a new co-op match of ours is on its way (then that one counts).
			const bool ours = !coopRole_.empty() && coopPhase_ != "ended" && coopPhase_ != "idle" && coopPhase_ != "left" && coopPhase_ != "failed";
			// Strict, so a new match loaded straight from the end screen is never taken for it: once only, on the same
			// map, within 3 minutes of the end (it came 68 s after), without leaving for the menu, no co-op match of ours
			const bool restart = !ours && !coopDoneAdopted_ && now - coopDoneAt_ < 3 * 60 * 1000 && where_ == coopDoneWhere_ && gameWrapper->GetCurrentMap() == coopDoneMap_;
			if (!restart) {
				coopDoneServer_ = 0, coopEndedServer_ = 0, coopDoneHeld_ = false;
			} else {
				coopDoneServer_ = addr;
				coopDoneHeld_ = false;
				coopDoneAdopted_ = true;
				if (where_ == Where::Online && coopGuestServer_) coopGuestServer_ = addr;  // the end screen goes on there
				logLine("coop: the lobby began a new game in the finished match: it stays finished for us");
			}
		}
	}
	if (coopGuestServer_ && (where_ != Where::Online || (addr && addr != coopGuestServer_ && addr != coopDoneServer_))) coopGuestServer_ = 0;
	if (!coopDoneServer_ || addr != coopDoneServer_) return;
	// The owner: a little after the end scene and the scoreboard, everyone into their own free play (they drive while
	// the host searches; the search and the next lobby start from there). The friends go first: when the host's
	// server closes under them, they would land in the menu with "connection lost". Not when a co-op match of ours is
	// already on its way.
	if (coopFreeplayS_ > 0 && !coopFreeplayGone_) {
		const bool next = !coopRole_.empty() && coopPhase_ != "ended" && coopPhase_ != "idle" && coopPhase_ != "left" && coopPhase_ != "failed";
		// counted from the scoreboard (about 10 s of end scene first, seen in the game: the end screen opened 9 s after
		// the end); the host 6 s after the friends (their stop comes with the result over the link, a second or two late)
		const int64_t after = 10000 + static_cast<int64_t>(coopFreeplayS_) * 1000 + (coopDoneWhere_ == Where::Offline ? 6000 : 0);
		if (!next && now - coopDoneAt_ >= after) {
			coopFreeplayGone_ = true;
			const std::string map = coop::safeMapName(coopDoneMap_) ? coopDoneMap_ : std::string("Stadium_P");
			logLine("coop: the match is over: into our own free play (" + map + ")");
			gameWrapper->ExecuteUnrealCommand("start " + map + "?Game=TAGame.GameInfo_Tutorial_TA?GameTags=Freeplay");
			return;
		}
	}
	// the host: the lobby began a new game in the finished match (no end flag, no winner any more): held at once
	if (where_ == Where::Offline && !coopDoneHeld_ && !matchOver(sw) && !gamePausedNow()) {
		setGamePaused(true, true);
		coopDoneHeld_ = true;
		logLine("coop: Rocket League's lobby restarted the finished match by itself: held until the next co-op match");
	}
}

void RLCareerCore::coopTick() {
	if (coopRole_.empty()) return;
	const int64_t now = nowMs();
	const std::string where = whereName(where_);
	// our own name, only in a match and only through our own car: in the menu the player controller's PRI is no valid
	// object, and reading its name there closed Rocket League (beta.36)
	if (where_ == Where::Online || where_ == Where::Offline) {
		// the host goes by the career's name from the lobby on (a match without our scoreboard kept the Epic one)
		if (coopRole_ == "host" && where_ == Where::Offline) applyCareerName();
		CarWrapper car = gameWrapper->GetLocalCar();
		PriWrapper pri = car.IsNull() ? PriWrapper(0) : car.GetPRI();
		if (!pri.IsNull()) {
			UnrealStringWrapper n = pri.GetPlayerName();
			if (!n.IsNull()) coopMe_ = toUtf8(n.ToWideString());
		}
	}

	if (coopRole_ == "join") {
		if (coopPhase_ == "wait") {
			// the menu or free play, or the end screen of a match that is over (the last co-op match: the next lobby is
			// joined straight from it, as the host opens it straight from there; it waited for the menu before)
			ServerWrapper cur = where_ == Where::Online ? gameWrapper->GetOnlineGame() : where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
			const bool over = matchOver(cur) || coopDone(cur);
			if (coop::canTravel(where) || over) {
				coopTries_++;
				const std::string cmd = coop::joinCommand(coop_);
				coopPassword(coop::password(coop_));
				logLine("coop: join try " + std::to_string(coopTries_) + ": " + cmd);
				// the match we leave (an end screen): "joined" only counts in another one
				coopPrev_ = cur.IsNull() ? 0 : static_cast<uintptr_t>(cur.memory_address);
				gameWrapper->ExecuteUnrealCommand(cmd);  // the game's own console: BakkesMod's does not know "start"
				coopDeadline_ = now + kJoinMs;
				coopPhase("joining", "");
			} else if (now > coopDeadline_) {
				coopPhase("failed", "busy (" + where + ")");
			}
		} else if (coopPhase_ == "joining") {
			ServerWrapper og = where_ == Where::Online ? gameWrapper->GetOnlineGame() : ServerWrapper(0);
			const uintptr_t at = og.IsNull() ? 0 : static_cast<uintptr_t>(og.memory_address);
			// another match than the one left, or one that is not over (the game may reuse an object's address)
			if (at && (at != coopPrev_ || (!matchOver(og) && !coopDone(og)))) {
				coopGuestServer_ = at;  // our game menu runs in this match (the end screen for the friends too)
				coopPhase("joined", "");
			}
			else if (now > coopDeadline_) {
				if (coopTries_ >= kJoinTries) coopPhase("failed", "no answer from the host");
				else {
					coopDeadline_ = now + kTravelWaitMs;
					coopPhase("wait", "again");
				}
			}
		} else if (coopPhase_ == "joined") {
			coopTakeBlue(now);
			if (where_ == Where::Online) coopGoneAt_ = 0;
			else if (!coopGoneAt_) coopGoneAt_ = now;
			else if (now - coopGoneAt_ > kGoneMs) coopPhase("left", where);
		}
		return;
	}

	// ---- host
	if (coopPhase_ == "wait") {
		// the menu or free play, or a match that is over (the last co-op match's end screen: the next one follows)
		ServerWrapper cur = where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
		const bool over = matchOver(cur) || coopDone(cur);
		// Rocket League's LAN match is made from the menu (its matchmaking): from the end screen of the last match the
		// host first leaves it (once; the friends on it follow to the new lobby), then opens the next one from the menu
		if (coop_.lan && over && !coop::canTravel(where)) {
			if (coopTries_ == 0) {
				coopTries_ = 1;
				logLine("coop: host: leaving the finished match for the menu (the LAN match is made from there)");
				gameWrapper->ExecuteUnrealCommand("disconnect");
			}
			if (now > coopDeadline_) coopPhase("failed", "busy (" + where + ")");
			return;
		}
		if (coop::canTravel(where) || over) {
			ServerWrapper before = gameWrapper->GetGameEventAsServer();
			coopPrev_ = before.IsNull() ? 0 : static_cast<uintptr_t>(before.memory_address);
			coopPassword(coop::password(coop_));
			MatchmakingWrapper mm = coop_.lan ? gameWrapper->GetMatchmakingWrapper() : MatchmakingWrapper(0);
			if (!mm.IsNull()) {
				// Rocket League's own LAN match, as its menu makes one: the password in its settings is the lobby's.
				// With "open ...?Password=" a host whose game keeps a private match password of its own (Epic
				// accounts get a new random one) had that one as the lobby's: "Password does not match" (champ).
				CustomMatchSettings cs;
				cs.GameTags = coop_.tags;
				cs.MapName = coop_.map;
				cs.ServerName = "BoostHub";
				cs.Password = coop::password(coop_);
				cs.GameMode = 0;
				cs.MaxPlayerCount = coop_.teamSize * 2;
				cs.bPartyMembersOnly = false;
				cs.bClubServer = false;
				logLine("coop: host: Rocket League's LAN match (" + coop_.map + ", " + std::to_string(cs.MaxPlayerCount) + " players, our password)");
				mm.CreateLanMatch(Region::EU, cs);
			} else {
				const std::string cmd = coop::hostCommand(coop_);
				logLine("coop: host: " + cmd);
				gameWrapper->ExecuteUnrealCommand(cmd);  // the game's own console: BakkesMod's does not know "open"
			}
			coopDeadline_ = now + kOpenMs;
			coopPhase("opening", "");
		} else if (now > coopDeadline_) {
			coopPhase("failed", "busy (" + where + ")");
		}
		return;
	}
	if (coopPhase_ == "opening") {
		ServerWrapper sw = where_ == Where::Online ? ServerWrapper(0) : gameWrapper->GetGameEventAsServer();
		const uintptr_t addr = sw.IsNull() ? 0 : static_cast<uintptr_t>(sw.memory_address);
		if (addr && addr != coopPrev_) {
			coopServer_ = addr;
			sw.SetbFillWithAI(0);
			coopLogins(true);
			// nobody drives around alone in the lobby: the cars stand at kickoff until everyone is in (coopHoldLobby)
			coopDeadline_ = now + static_cast<int64_t>(coop_.timeoutS) * 1000;
			coopPhase("listening", "");
		} else if (now > coopDeadline_) {
			coopPhase("failed", "the match did not open");
		}
		return;
	}
	if (coopPhase_ != "listening" && coopPhase_ != "playing") return;
	coopTakeBlue(now);
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull() || static_cast<uintptr_t>(sw.memory_address) != coopServer_) {
		coopPhase(coopPhase_ == "playing" ? "left" : "failed", "the match is gone");
		return;
	}
	if (sw.GetbFillWithAI()) sw.SetbFillWithAI(0);  // the game may put it back on a new round
	std::vector<coop::Line> lines = linesOf(sw);
	coopCount_ = coop::count(lines);
	coopHoldLobby(sw);
	coopScore_[0] = teamScore(sw, 0);
	coopScore_[1] = teamScore(sw, 1);
	coopSeconds_ = sw.GetSecondsRemaining();
	coopOvertime_ = sw.GetbOverTime() != 0;
	coopNames_.clear();
	for (const coop::Line& l : lines)
		if (!l.bot) coopNames_.push_back(l.name);
	// a human watching (RLBot or the team menu put them there) plays: to blue while blue's humans are not all there,
	// else to orange while the friends of the other club are not (a friend there picks orange; this only catches one
	// left watching)
	{
		int blueHumans = 0, orangeHumans = 0;
		for (const coop::Line& l : lines)
			if (!l.bot) (l.team == 0 ? blueHumans : orangeHumans)++;
		const int blueWanted = std::min(coop_.teamSize, coop_.humans - coop_.orangeHumans);
		ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
		for (int i = 0; i < pris.Count(); i++) {
			PriWrapper p = pris.Get(i);
			if (p.IsNull() || p.GetbBot() || !p.IsSpectator()) continue;
			const int to = blueHumans < blueWanted ? 0 : orangeHumans < coop_.orangeHumans ? 1 : -1;
			if (to < 0) break;
			if (now - coopSpecAt_ < 3000) break;  // once every 3 s: the change takes a moment
			coopSpecAt_ = now;
			UnrealStringWrapper n = p.GetPlayerName();
			logLine("coop: " + (n.IsNull() ? std::string("?") : toUtf8(n.ToWideString())) + " was watching: to " + (to == 0 ? "blue" : "orange"));
			p.ServerChangeTeam(to);
			(to == 0 ? blueHumans : orangeHumans)++;
		}
	}
	if (coopPhase_ == "playing") coopStartWatch(sw, now);
	// the humans play together on blue (the game puts a joining player on the team with room)
	for (int i : coop::humansToBlue(lines, coop_.teamSize, coop_.orangeHumans)) {
		PriWrapper p = priAt(sw, lines, i);
		if (p.IsNull()) continue;
		logLine("coop: " + lines[static_cast<size_t>(i)].name + " to blue");
		p.ServerChangeTeam(0);
		// the car they drove for orange stays an orange car until it respawns (the bots, the team chat and the boost
		// colour still saw them as orange: Wingzxyy's report). A demolition respawns it on blue, like leaving and
		// joining blue by hand did.
		CarWrapper car = p.GetCar();
		if (!car.IsNull()) car.Demolish();
	}
	if (coopPhase_ == "listening" && now > coopDeadline_) coopPhase("failed", "not everyone came");
}

/**
 * Straight onto blue, no team menu (Rocket League's ranked puts you in a team; the LAN lobby shows "Choose team"
 * first): while our game has no car of its own yet, the game's own team command for us (as clicking the first team
 * does). Only until our first car: later a missing car is a demolition or a goal, not the menu. Checked live: the
 * host's menu closes and the car is on blue.
 */
/**
 * The lobby is not paused while the others come: a paused lobby could stay paused (RLBot then gets nothing from the
 * game, the bots never come, nobody moves: beta.58, ikwy and champ; and a two-games test where neither the friend's
 * arrival nor a stop ended it). The match only begins with everyone anyway: the core's "start" (all humans and bots
 * in) gives 0:0, the full clock and a fresh kickoff. What stays: a pause of ours from an older plugin ends here.
 */
void RLCareerCore::coopHoldLobby(ServerWrapper) {
	if (coopHolding_) coopLobbyRelease();
}

/** the lobby's hold ends (the start, the match gone, a stop): never left paused by us */
void RLCareerCore::coopLobbyRelease() {
	if (!coopHolding_) return;
	coopHolding_ = false;
	if (gamePausedNow()) {
		setGamePaused(false, false);
		setGamePaused(false, true);
	}
	logLine("coop: the lobby's hold ends");
}

void RLCareerCore::coopTakeBlue(int64_t now) {
	if (coopHadCar_ || !(where_ == Where::Online || where_ == Where::Offline)) return;
	// in a match the controller's player info is valid (only in the menu it is not: beta.36)
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	if (pc.IsNull()) return;
	PriWrapper pri = pc.GetPRI();
	if (pri.IsNull()) return;
	const int team = pri.GetTeamNum();
	const bool picking = pri.IsSpectator() || (team != 0 && team != 1);
	if (!picking) {
		if (!gameWrapper->GetLocalCar().IsNull()) coopHadCar_ = true;  // on a team with a car: done
		return;
	}
	if (coopBlueTries_ >= 8 || now - coopBlueAt_ < 1500) return;
	coopBlueAt_ = now;
	coopBlueTries_++;
	// our team: blue, or orange for a friend at the other club (the join command's team)
	const int mine = coopRole_ == "join" && coop_.team == 1 ? 1 : 0;
	if (coopBlueTries_ == 1) logLine(std::string("coop: in the team menu: onto ") + (mine ? "orange" : "blue"));
	gameWrapper->ExecuteUnrealCommand(mine ? "ChangeTeam 1" : "ChangeTeam 0");
}

void RLCareerCore::coopMatchEnded() {
	if (coopRole_ != "host" || coopPhase_ != "playing" || coopResultSent_) return;
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull() || static_cast<uintptr_t>(sw.memory_address) != coopServer_) return;
	std::vector<coop::Line> lines = linesOf(sw);
	for (coop::Line& l : lines) {
		auto it = coopBase_.find(l.name);
		if (it == coopBase_.end()) continue;
		const coop::Line& b = it->second;
		l.score = std::max(0, l.score - b.score);
		l.goals = std::max(0, l.goals - b.goals);
		l.assists = std::max(0, l.assists - b.assists);
		l.saves = std::max(0, l.saves - b.saves);
		l.shots = std::max(0, l.shots - b.shots);
	}
	const int blue = teamScore(sw, 0), orange = teamScore(sw, 1);
	const bool ot = sw.GetbOverTime() != 0;
	coopResultSent_ = true;
	box_.sendEvent("coop-result", coop::result(coop_.match, blue, orange, ot, lines));
	logLine("coop: result " + std::to_string(blue) + ":" + std::to_string(orange) + (ot ? " OT" : "") + " sent");
	coopPhase("ended", "");
	// this match stays the finished one (its end screen, its restart held) until the next co-op match
	coopDoneServer_ = coopServer_;
	coopEndedServer_ = coopServer_;
	coopDoneHeld_ = false;
	coopDoneAdopted_ = false;
	coopFreeplayGone_ = false;
	coopDoneAt_ = nowMs();
	coopDoneWhere_ = Where::Offline;
	coopDoneMap_ = gameWrapper->GetCurrentMap();
}

void RLCareerCore::coopStatus(Json& st) {
	if (coopRole_.empty()) return;
	Json c = Json::object();
	c.set("role", coopRole_);
	c.set("match", coop_.match);
	c.set("phase", coopPhase_);
	c.set("why", coopWhy_);
	c.set("since", static_cast<double>(coopSince_));
	// this game's own player name in Rocket League (the hub matches the scoreboard's humans by it), read in coopTick
	c.set("me", coopMe_);
	if (coopRole_ == "host") {
		c.set("humans", coopCount_.humans);
		c.set("bots", coopCount_.bots);
		c.set("botsReady", static_cast<int>(coopBotsReady_.size()));
		c.set("blue", coopScore_[0]);
		c.set("orange", coopScore_[1]);
		c.set("seconds", coopSeconds_);
		c.set("overtime", coopOvertime_);
		Json names = Json::array();
		for (const std::string& n : coopNames_) names.push(n);
		c.set("names", names);
	}
	st.set("coop", c);
}

}  // namespace rlcc
