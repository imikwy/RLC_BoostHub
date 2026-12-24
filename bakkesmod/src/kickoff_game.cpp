// Hold the first kickoff (game thread, the notice on the render thread). The core sends "hold-kickoff" before the
// hub's offline match, so the match can't run away while you are still in another window. At that match's first
// kickoff countdown the game is paused with the game's own pause (GameEvent_Soccar_TA.SetPaused, what a private
// match's admin pause uses; if that does not take, the match admin's pause through your player): the world stands
// still, the countdown too, and no car moves, the bots' neither. A notice says "Ready? Press any button" (at the spot
// chosen in the hub, top centre under the scoreboard by default: notices_game.cpp).
//
// It goes on when Rocket League is the window in front (for 0.3 s, so the click or Alt+Tab that brought it there
// does not count) and a key or controller button goes down, or after the timeout. Keys and buttons are only read,
// never taken: the keyboard and XInput controllers through Windows (only while Rocket League is in front), other
// controllers through the game's own input (a hook that only looks). Not counted: mouse buttons, Alt, the Windows
// keys, Esc and BakkesMod's menu keys (F2, F6). The countdown then runs as usual. Only the first kickoff.
//
// The hold is cleared when the match ends, when it is left, when the plugin unloads ("on": false too); a running
// hold is released then (the game is never left paused by us).
//
// The bots: RLBot starts each bot as its own program once the match has loaded, so the bots could still be loading
// when the countdown runs (their cars stand still for a few seconds). Our relay in front of each bot writes
// "bot-start" and, once its bot has loaded, "bot-ready". After the press the kickoff waits until every bot that
// started is ready (the notice says "Bots loading 1/3"), at most kickoff::kBotWaitMs.
#include "imgui.h"

#include "plugin.h"
#include "notice_ui.h"
#include "pads.h"
#include "ui_kit.h"

#include <windows.h>
#include <Xinput.h>

#include <algorithm>
#include <cfloat>
#include <cmath>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using namespace ui;
using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int kCheckMs = 400;  // the pause is checked this long after it was set

bool rocketLeagueInFront() {
	DWORD pid = 0;
	HWND fg = GetForegroundWindow();
	if (fg) GetWindowThreadProcessId(fg, &pid);
	return pid == GetCurrentProcessId();
}

/** shortClock: the match length our "match-length" command set (0 = the game's own), see kickoff::playedSeconds */
float playedOf(ServerWrapper& sw, int shortClock) {
	return kickoff::playedSeconds(sw.GetbUnlimitedTime() != 0, sw.GetTotalGameTimePlayed(), static_cast<float>(sw.GetGameTime()), sw.GetGameTimeRemaining(), shortClock);
}

constexpr int kPads = 4, kPadBits = 18;  // 16 buttons and the two triggers
}  // namespace

void RLCareerCore::handleHoldKickoff(const Json& c) {
	kickoff::Hold h;
	std::string why;
	if (!kickoff::parse(c, &h, &why)) {
		logLine("kickoff: hold-kickoff not read: " + why);
		return;
	}
	if (!why.empty()) logLine("kickoff: " + why);
	if (!h.on) {
		clearKickoffHold("cleared by the core");
		return;
	}
	if (khHolding_) {  // already held: the new timeout counts from the start of the hold
		kh_.match = h.match;
		kh_.timeoutS = h.timeoutS;
		kh_.lang = h.lang;
		logLine("kickoff: hold-kickoff again while held: at most " + std::to_string(h.timeoutS) + " s now");
		return;
	}
	kh_ = h;
	khMatchSeen_ = khCountdown_ = false;
	khBots_.reset(nowMs());
	khPressAt_ = 0;
	// a match running now that is past its first kickoff: the hold is for the next match
	khSkipMatch_ = false;
	ServerWrapper sw = where() == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
	if (!sw.IsNull()) {
		int score[2];
		readScores(sw, score);
		khSkipMatch_ = sw.GetbMatchEnded() || score[0] || score[1] || playedOf(sw, ml_.seconds) >= 2.f;
	}
	logLine("kickoff: hold the first kickoff of match " + std::to_string(h.match) + " (the next offline match" +
	        (khSkipMatch_ ? ", not this one" : "") + "), until a key or button in the game, at most " + std::to_string(h.timeoutS) + " s");
}

void RLCareerCore::clearKickoffHold(const char* why) {
	if (khHolding_) {
		logLine(std::string("kickoff: released, ") + why);
		releaseKickoff("");
	}
	if (kh_.on) logLine(std::string("kickoff: hold cleared (") + why + ")");
	kh_ = kickoff::Hold{};
	khSkipMatch_ = khMatchSeen_ = khCountdown_ = false;
	khBots_.reset(0);
	khPressAt_ = 0;
}

void RLCareerCore::handleBotLoad(const Json& c, bool ready) {
	// a co-op match waits for its bots to have loaded before the kickoff (coop_game.cpp)
	// the relay's process ("relay"; relays before beta.65 wrote it as "pid", which the inbox took for a game's)
	const int pid = c["relay"].asInt(c["pid"].asInt(0));
	if (ready && coopRole_ == "host") coopBotsReady_.insert(pid);
	if (!kh_.on && !khHolding_) return;  // nothing held or armed: the bots start whenever they like
	const int64_t at = static_cast<int64_t>(c["at"].asNumber(0));
	const bool fresh = ready ? khBots_.ready(pid, at) : khBots_.start(pid, at);
	if (!fresh) return;
	logLine(std::string("kickoff: a bot ") + (ready ? "is ready" : "started") + " (" + c["name"].str() + ", relay " + std::to_string(pid) + "): " +
	        std::to_string(khBots_.readyCount()) + "/" + std::to_string(khBots_.started()) + " ready");
	kickoffBotsNotice();
}

void RLCareerCore::kickoffBotsNotice() {
	Lock lk(mx_);
	if (!notice_.on || notice_.kind != Notice::Kickoff) return;
	notice_.botsWaiting = khPressAt_ > 0 && khBots_.pending();
	notice_.botsReady = khBots_.readyCount();
	notice_.botsStarted = khBots_.started();
}

void RLCareerCore::kickoffCountdownStarted() {
	if (!kh_.on || khSkipMatch_ || khHolding_) return;
	khCountdown_ = true;  // the next frame holds it (kickoffTick checks it is the first kickoff)
}

void RLCareerCore::kickoffGamepadKey(void* params) {
	if (!khHolding_ || !params) return;
	// GameViewportClient_TA.HandleKeyPress(int ControllerId, name Key, byte EventType, float AmountDepressed,
	// bool bGamepad): only a press (EventType 0) of a controller (bGamepad); keys come through Windows
	const unsigned char* p = static_cast<const unsigned char*>(params);
	unsigned char type = p[12];
	uint32_t gamepad = *reinterpret_cast<const uint32_t*>(p + 20);
	if (type == 0 && (gamepad & 1)) khPadPress_ = true;
}

bool RLCareerCore::gamePausedNow() {
	if (gameWrapper->IsPaused()) return true;
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	return !sw.IsNull() && !sw.GetPauser().IsNull();
}

bool RLCareerCore::setGamePaused(bool paused, bool adminPath) {
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull()) return false;
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	if (adminPath) {
		if (pc.IsNull()) return false;
		PriWrapper pri = pc.GetPRI();
		if (pri.IsNull()) return false;
		pri.ServerMatchAdminSetPaused(paused ? 1 : 0);
	} else {
		sw.SetPaused(pc, paused ? 1 : 0);
	}
	return true;
}

void RLCareerCore::kickoffTick() {
	const int64_t now = nowMs();
	// after a release: the pause is gone (asked again once if not)
	if (khUnpauseTries_ > 0 && now >= khUnpauseCheckAt_) {
		if (!gamePausedNow()) {
			logLine("kickoff: the game runs again");
			khUnpauseTries_ = 0;
		} else if (khUnpauseTries_ >= 2) {
			logLine("kickoff: the game is still paused after the release (Esc and resume, or rlcc_kickoff_release)");
			khUnpauseTries_ = 0;
		} else {
			setGamePaused(false, false);
			setGamePaused(false, true);
			khUnpauseTries_++;
			khUnpauseCheckAt_ = now + 600;
		}
	}
	if (!kh_.on && !khHolding_) return;

	ServerWrapper sw = where() == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
	if (sw.IsNull()) {
		if (khMatchSeen_ || khHolding_) clearKickoffHold("left the match");
		khSkipMatch_ = false;  // the match from before is over: the next one is it
		khCountdown_ = false;
		return;
	}
	if (khSkipMatch_) return;
	if (sw.GetbMatchEnded()) {
		clearKickoffHold("match ended");
		return;
	}
	khMatchSeen_ = true;

	if (khHolding_) {
		if (!khPauseChecked_ && now >= khCheckAt_) {
			if (gamePausedNow()) {
				khPauseChecked_ = true;
				// both signs in the log: which one the game really sets is for the live test to tell
				logLine(std::string("kickoff: the game is paused") + (khAdminPause_ ? " (admin pause)" : "") + " (IsPaused " +
				        (gameWrapper->IsPaused() ? "1" : "0") + ", pauser " + (sw.GetPauser().IsNull() ? "0" : "1") + "), the kickoff waits");
			} else if (!khAdminPause_) {
				logLine("kickoff: the game's pause did not take: trying the match admin's pause");
				khAdminPause_ = true;
				setGamePaused(true, true);
				khCheckAt_ = now + kCheckMs;
			} else {
				logLine("kickoff: the game could not be paused: the kickoff is not held");
				releaseKickoff("failed");
				return;
			}
		}
		if (khFromCountdown_ && sw.GetbRoundActive()) {
			logLine("kickoff: the round started during the hold (the pause did not hold the countdown)");
			releaseKickoff("failed");
			return;
		}
		// pressed: on as soon as the bots are ready (or never later than kBotWaitMs after the press)
		if (khPressAt_ > 0 && kickoff::releaseAfterPress(khBots_, khHoldAt_, khPressAt_, now)) {
			releaseKickoff(khBots_.pending() ? "input, the bots did not all load in time" : khBots_.started() ? "input, bots ready" : "input");
			return;
		}
		if (now - khHoldAt_ >= static_cast<int64_t>(kh_.timeoutS) * 1000) releaseKickoff("timeout");
		return;
	}

	// armed and the match is here: hold its first kickoff (not one after a goal)
	int score[2];
	if (!readScores(sw, score)) return;
	float played = playedOf(sw, ml_.seconds);
	if (score[0] || score[1] || played >= 2.f) {
		char b[120];
		std::snprintf(b, sizeof b, "kickoff: the match is past its first kickoff (%d:%d, %.0f s played): not held", score[0], score[1], played);
		logLine(b);
		clearKickoffHold("missed the first kickoff");
		return;
	}
	if (khCountdown_) startKickoffHold(false);
	else if (sw.GetbRoundActive()) startKickoffHold(true);  // no countdown seen (instant start?): held in play
}

void RLCareerCore::startKickoffHold(bool late) {
	const int64_t now = nowMs();
	khHolding_ = true;
	khFromCountdown_ = !late;
	khAdminPause_ = khPauseChecked_ = false;
	khHoldAt_ = now;
	khCheckAt_ = now + kCheckMs;
	khPadPress_ = false;
	khPressAt_ = 0;
	khWatch_.reset();
	khSkipKeys_ = {VK_ESCAPE, VK_MENU, VK_LMENU, VK_RMENU, VK_LWIN, VK_RWIN};
	{
		auto text = readText(gameWrapper->GetBakkesModPath() / L"cfg" / L"binds.cfg");
		for (const MenuBind& b : parseMenuBinds(text ? *text : std::string())) khSkipKeys_.push_back(b.vk);
	}
	setGamePaused(true, false);
	{
		Lock lk(mx_);
		notice_ = Notice{};
		notice_.kind = Notice::Kickoff;
		notice_.on = true;
		notice_.lang = kh_.lang;
		notice_.at = now;
		notice_.until = now + static_cast<int64_t>(kh_.timeoutS) * 1000;
	}
	showNoticeWindow();
	logLine("kickoff: holding the first kickoff of match " + std::to_string(kh_.match) + (late ? " (late: in play, no countdown seen)" : " (countdown)") +
	        ", until a key or button in the game, at most " + std::to_string(kh_.timeoutS) + " s");
}

void RLCareerCore::kickoffFrame() {
	if (!khHolding_) return;
	const int64_t now = nowMs();
	const bool front = rocketLeagueInFront();
	// every key and button in one row (the same order every frame); read only while Rocket League is in front
	std::vector<bool> down(256 + kPads * kPadBits, false);
	if (front) {
		for (int vk = 0x08; vk < 0xFF; vk++) {
			if (std::find(khSkipKeys_.begin(), khSkipKeys_.end(), vk) != khSkipKeys_.end()) continue;
			down[static_cast<size_t>(vk)] = (GetAsyncKeyState(vk) & 0x8000) != 0;
		}
		{
			const pads::Now all = pads::read();
			if (!all.known) return;  // looked at for the first time: what is held down already is no press
			for (int i = 0; i < kPads; i++) {
				if (!all.pad[i].here) continue;
				const XINPUT_GAMEPAD& g = all.pad[i].state.Gamepad;
				const size_t at = static_cast<size_t>(256 + i * kPadBits);
				for (size_t b = 0; b < 16; b++) down[at + b] = (g.wButtons >> b) & 1;
				down[at + 16] = g.bLeftTrigger > 100;
				down[at + 17] = g.bRightTrigger > 100;
			}
		}
	}
	bool pressed = khWatch_.update(front, now, down);
	if (khPadPress_) {  // a controller the game reads itself (not XInput)
		khPadPress_ = false;
		if (front && khWatch_.settled(now)) pressed = true;
	}
	if (!pressed || khPressAt_ > 0) return;
	khPressAt_ = now;
	if (kickoff::releaseAfterPress(khBots_, khHoldAt_, khPressAt_, now)) {
		releaseKickoff(khBots_.started() ? "input, bots ready" : "input");
		return;
	}
	logLine("kickoff: pressed, waiting for the bots (" + std::to_string(khBots_.readyCount()) + "/" + std::to_string(khBots_.started()) + " ready)");
	kickoffBotsNotice();
}

void RLCareerCore::releaseKickoff(const char* how) {
	if (!khHolding_) return;
	khHolding_ = false;
	setGamePaused(false, false);
	if (khAdminPause_) setGamePaused(false, true);
	khUnpauseTries_ = 1;
	khUnpauseCheckAt_ = nowMs() + 500;
	const int64_t held = nowMs() - khHoldAt_;
	if (*how) {
		logLine("kickoff: released (" + std::string(how) + ") after " + std::to_string(held / 1000) + " s: the countdown runs");
		Json p = Json::object();
		p.set("ev", "kickoff-released");
		p.set("match", kh_.match);
		p.set("how", how);
		p.set("held", static_cast<double>(held) / 1000.0);
		box_.sendEvent("kickoff-released", p);
	}
	kh_.on = false;  // only the first kickoff
	khCountdown_ = false;
	khPressAt_ = 0;
	Lock lk(mx_);
	if (notice_.on && notice_.kind == Notice::Kickoff) notice_.on = false;  // away at once: the countdown is to be seen
}

// ------------------------------------------------------------------ the notice (render thread, under mx_)

void RLCareerCore::renderKickoffNotice() {
	const int64_t now = nowMs(), t = now - notice_.at;
	const bool de = notice_.lang < 0 ? lang_de() : notice_.lang == 1;
	const float alpha = std::min(1.f, t / 250.f);
	if (alpha <= 0.f) return;
	const int left = static_cast<int>(std::max<int64_t>(0, (notice_.until - now + 999) / 1000));
	const std::string sub = std::string(de ? "Das Spiel ist angehalten  ·  " : "The match is paused  ·  ") + kickoff::startsInLine(left, de);
	// "ANSTOSS" with a dot that breathes (waiting for you), "Ready? Press any button", the time until it starts by itself
	const float breathe = 0.55f + 0.45f * std::sin(t / 1000.f * 3.1416f * 1.2f);
	const float total = static_cast<float>(std::max<int64_t>(1, notice_.until - notice_.at));
	NoticeBlock b(noticeStyle(), alpha);
	b.title(de ? "ANSTOSS" : "KICKOFF", rgb(kGold), rgb(kGold, breathe));
	b.gap(4.f);
	// pressed while the bots still load: say so (it goes on by itself once they are ready)
	b.headline(notice_.botsWaiting ? kickoff::botsLine(notice_.botsReady, notice_.botsStarted, de) : kickoff::readyLine(de), rgb(kText));
	b.gap(8.f);
	b.sub(sub, rgb(kText, 0.85f));
	b.gap(12.f);
	b.bar(std::max(0.f, std::min(1.f, (notice_.until - now) / total)), rgb(kGold));
	drawNotice(b);
}

}  // namespace rlcc
