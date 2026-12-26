// Our menu in game, the game's side (gamemenu.h): which of Rocket League's menus is on top, the pause and the end
// of a hub match, the buttons kept from Rocket League's menus while ours shows, the actions (resume, settings,
// forfeit, search again, back to the hub), the shots of the match, and what the menu shows (the snapshot).
//
// Rocket League's parts used (RLSDK Season 25 names, found by name at runtime through uobj.h):
//   Function TAGame.GFxHUD_TA.OpenMidgameMenu              the pause menu opens (the HUD)
//   Function TAGame.PlayerController_TA.OnOpenPauseMenu    the same, from the player
//   Function TAGame.GFxShell_TA.HandleTopMenuChange        the top menu changed (PrevMenu, TopMenu)
//   Function TAGame.GFxData_MenuStack_TA.EventTopMenuChanged  the same, on the menu stack (PushMenu / PopMenu)
//   Function GFxUI.GFxMoviePlayer.FilterButtonInput        a button for a GFx menu: true keeps it from the menu
//   Function TAGame.PRI_TA.EventStatEvent                  a stat (shot, goal, save) of a player
//   GFxShell_X.SetGamePaused(bool)                         the game's pause
// Everything that calls into the game runs on the game thread (hooks and the viewport tick).

#include <windows.h>

#include "plugin.h"
#include "local-portrait.h"
#include <cmath>

#include <algorithm>
#include <cstring>
#include <fstream>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int64_t kPostAfterMs = 9000;      // after the final whistle: the end menu at the latest after this
constexpr int64_t kPostEarliestMs = 4500;   // and never before (the goal and the celebration first)
constexpr int64_t kFallbackMs = 700;        // our resume: Rocket League's pause still on after this, Escape

struct FNameRaw {
	int32_t index, number;
};
struct TopParams {  // HandleTopMenuChange / EventTopMenuChanged
	FNameRaw prev;
	FNameRaw top;
	uint32_t clearing;
};
struct FilterParams {  // GFxMoviePlayer.FilterButtonInput
	int32_t controller;
	FNameRaw button;
	uint8_t event;
	uint8_t pad[3];
	uint32_t ret;
};
struct StatParams {  // PRI_TA.EventStatEvent
	void* pri;
	void* stat;
	int32_t count;
};
}  // namespace

bool RLCareerCore::uobjReady() {
	if (reflect_) return true;
	reflect_ = std::make_unique<uobj::Reflect>(
	    [this](int32_t i) {
		    try {
			    return gameWrapper->GetFNameByIndex(i);
		    } catch (...) {
			    return std::string();
		    }
	    },
	    [this](const std::string& n) {
		    try {
			    return static_cast<int32_t>(gameWrapper->GetFNameIndexByString(n));
		    } catch (...) {
			    return -1;
		    }
	    });
	return true;
}

// ------------------------------------------------------------------ the command

gamemenu::Report RLCareerCore::readRankedReport(const Json& c) {
    gamemenu::Report r;
    auto asset = [](std::string s) {
        return s.size() < 80 && s.rfind("bh-", 0) == 0 && s.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-.") == std::string::npos ? s : std::string();
    };
    r.id = c["id"].str();
    r.avatar = asset(c["avatar"].str());
    r.rank = c["rank"].str();
    r.delta = c["delta"].asInt();
    r.today = c["today"].asInt();
    r.lo = c["lo"].asInt();
    r.hi = c["hi"].asInt();
    r.ot = c["ot"].asBool();
    for (const auto& p : c["people"].items())
        r.people.push_back({p["name"].str(),p["code"].str(),asset(p["logo"].str()),p["me"].asBool(),p["team"].asInt(),p["mmr"].asInt()});
    for (const auto& e : c["moments"].items())
        r.moments.push_back({e["who"].str(),e["assist"].str(),e["team"].asInt()==1 ? 1:0,e["speed"].asInt(),float(e["at"].asNumber()),e["goal"].asBool()});
    return r;
}

void RLCareerCore::handleGameMenu(const Json& c) {
	// a test of the menu without pressing keys (tools, offline matches only): "pause" opens Rocket League's pause as
	// Escape does, "end" leaves 3 seconds on the clock
	const std::string test = c["test"].str("");
	if (!test.empty()) {
		if (!gameWrapper->IsInGame()) return logLine("game menu test: only in an offline match");
		if (test == "pause") {
			uint8_t none[64] = {};
			void* hud = hudNow();
			const bool ok = hud && reflect_->call(hud, "OpenMidgameMenu", none, sizeof none);
			logLine(std::string("game menu test: pause ") + (ok ? "opened" : !hud ? "not opened (no HUD yet)" : "not opened (the HUD " + reflect_->className(hud) + (reflect_->function(hud, "OpenMidgameMenu") ? " refused OpenMidgameMenu)" : " has no OpenMidgameMenu)")));
		} else if (test == "end") {
			ServerWrapper sw = gameWrapper->GetGameEventAsServer();
			if (!sw.IsNull()) sw.SetGameTimeRemaining(3.f), sw.SetSecondsRemaining(3);
			logLine("game menu test: 3 seconds left");
		}
		return;
	}
	gamemenu::Profile p;
	p.report = readRankedReport(c["report"]);
	p.on = c["on"].asBool(false);
	p.title = c["title"].str("").substr(0, 80);
	p.kind = c["matchKind"].str(c["kind"].str("")).substr(0, 20);
	configureChat(p.kind == "ranked" ? c["quick"] : Json{});
	// Keep the native goal announcement independent of the two HUD name columns.
	clanNames_.clear();
	clanScored_ = c["clanScored"].asBool(true);
	clanChat_ = c["clanChat"].asBool(false);
	if (p.kind == "ranked") {
		for (const auto& entry : c["clanNames"].items()) {
			const auto name = entry["name"].str(), tagged = entry["tagged"].str();
			if (name.empty() || tagged.size() > 160 || tagged.size() <= name.size() || tagged.front() != '[' ||
			    tagged.compare(tagged.size() - name.size(), name.size(), name) != 0) continue;
			clanNames_.emplace_back(name, tagged);
			if (clanNames_.size() == 6) break;
		}
	}
	clanDirty_ = !clanNames_.empty();
	p.canSearch = c["canSearch"].asBool(false);
	p.post = c["endMenu"].asBool(true);
	p.sub = c["sub"].str("").substr(0, 80);
	p.tag = c["tag"].str("").substr(0, 8);
	const std::string pName = c["playerName"].str("").substr(0, 32);
	std::string pAvatar = c["playerAvatar"].str("");
	if (!(pAvatar.size() < 80 && pAvatar.rfind("bh-", 0) == 0 && pAvatar.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-.") == std::string::npos))
		pAvatar.clear();
	if (pAvatar.empty() && !p.report.avatar.empty()) pAvatar = p.report.avatar;
	// Your picture: loaded, and the one before let go, without our lock. Both wait for the thread that draws, and that
	// one waits for our lock to draw the hub's menu: with the lock held here each waited for the other for good, and
	// Rocket League stood still with its sound (issue 78). Only this thread changes and draws the picture.
	const bool newPicture = pAvatar != careerAvatar_;
	std::unique_ptr<ImageWrapper> picture;
	if (newPicture && !pAvatar.empty()) {
		const fs::path imgPath = box_.dir() / L"board" / fs::u8path(pAvatar);
		std::error_code ec;
		if (fs::exists(imgPath, ec)) picture = std::make_unique<ImageWrapper>(imgPath.wstring(), true, false);
	}
	{
		Lock lk(mx_);
		gm_ = p;
		gm_.canForfeit = ff_.you;  // the forfeit profile says whether the user may give up (forfeit_game.cpp)
		if (!p.on && gms_.shown != gamemenu::Shown::Closed) gamemenu::close(gms_);
		if (!pName.empty()) careerName_ = pName;
		if (newPicture) {
			careerAvatar_ = pAvatar;
			careerPortrait_.swap(picture);
			portraitBoxX_ = portraitBoxY_ = portraitBoxSide_ = 0;
		}
	}
	picture.reset();
	applyCareerName();
	logLine(std::string("game menu: ") + (p.on ? "on" : "off") + (p.title.empty() ? "" : " (" + p.title + ")") +
	        (pName.empty() ? "" : " [name=" + pName + "]") + (pAvatar.empty() ? "" : " [avatar=" + pAvatar + "]"));
}

void RLCareerCore::applyCareerName() {
	std::string name;
	{
		Lock lk(mx_);
		name = careerName_;
		for (const auto& pair : clanNames_) {
			if (name == pair.first) {
				name = pair.second;
				break;
			}
		}
	}
	if (name.empty() || !gameWrapper->IsInGame() || gameWrapper->IsInOnlineGame()) return;
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	if (pc.IsNull()) return;
	PriWrapper pri = pc.GetPRI();
	if (!pri.IsNull() && !pri.GetbDeleteMe() && pri.IsLocalPlayerPRI()) {
		UnrealStringWrapper cur = pri.GetPlayerName();
		if (cur.IsNull() || toUtf8(cur.ToWideString()) != name) pri.eventSetPlayerName(name);
	}
}

void RLCareerCore::drawCareerPortrait(CanvasWrapper canvas) {
	if (!scoreboardOpen_ || !gameWrapper->IsInGame() || gameWrapper->IsInOnlineGame()) return;
	ImageWrapper* img = nullptr;
	{
		Lock lk(mx_);
		img = careerPortrait_.get();
	}
	if (!img) return;
	const uint64_t now = GetTickCount64();
	if (now >= portraitCheckAt_) {
		portraitCheckAt_ = now + (portraitBoxSide_ ? 1000 : 300);
		const Vector2 size = canvas.GetSize();
		HWND window = GetForegroundWindow();
		DWORD pid = 0;
		GetWindowThreadProcessId(window, &pid);
		RECT client{};
		PortraitBox found{};
		POINT origin{};
		if (window && pid == GetCurrentProcessId() && GetClientRect(window, &client) && ClientToScreen(window, &origin) &&
		    client.right == size.X && client.bottom == size.Y && size.Y >= 360) {
			const int unit = std::min(size.Y, size.X * 9 / 16);
			if (unit >= 360) {
				const int left = size.X / 2 - unit * 54 / 100;
				const int top = size.Y / 2 - unit * 40 / 100;
				const int width = unit * 24 / 100;
				const int height = unit * 80 / 100;
				// the screen, not the window: the window's own DC keeps an old frame for a game that draws with flips
				// (checked 2026-12-22: ten reads in 7 s, all the same picture), so the box was missing or an old one
				HDC dc = GetDC(nullptr);
				if (dc) {
					HDC mem = CreateCompatibleDC(dc);
					BITMAPINFO info{};
					info.bmiHeader = {sizeof(BITMAPINFOHEADER), width, -height, 1, 32, BI_RGB};
					void* bits = nullptr;
					HBITMAP bmp = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
					if (bmp && mem) {
						auto old = SelectObject(mem, bmp);
						if (BitBlt(mem, 0, 0, width, height, dc, origin.x + left, origin.y + top, SRCCOPY)) {
							GdiFlush();
							found = findPortrait(static_cast<uint32_t*>(bits), width, height, unit * 32 / 1000, unit * 59 / 1000);
							if (found.side) {
								found.x += left;
								found.y += top;
							}
						}
						SelectObject(mem, old);
					}
					if (bmp) DeleteObject(bmp);
					if (mem) DeleteDC(mem);
					ReleaseDC(nullptr, dc);
				}
			}
		}
		portraitBoxX_ = found.x;
		portraitBoxY_ = found.y;
		portraitBoxSide_ = found.side;
	}
	if (!portraitBoxSide_ || !img->IsLoadedForCanvas()) return;
	const int w = img->GetSize().X;
	if (w <= 0) return;
	const LinearColor col = canvas.GetColor();
	const Vector2 pos = canvas.GetPosition();
	canvas.SetColor(255, 255, 255, 255);
	canvas.SetPosition(Vector2{portraitBoxX_, portraitBoxY_});
	canvas.DrawTexture(img, static_cast<float>(portraitBoxSide_) / static_cast<float>(w));
	canvas.SetPosition(pos);
	canvas.SetColor(col);
}

// ------------------------------------------------------------------ hooks

/** the match our game menu belongs to: the offline match, or a friend's side of a co-op LAN match (its end screen;
 *  the pause stays offline only: a friend cannot pause the host's game) */
ServerWrapper RLCareerCore::menuServer() {
	if (where_ == Where::Offline) return gameWrapper->GetGameEventAsServer();
	if (where_ == Where::Online && coopGuestServer_) {
		ServerWrapper og = gameWrapper->GetOnlineGame();
		if (!og.IsNull() && static_cast<uintptr_t>(og.memory_address) == coopGuestServer_) return og;
	}
	return ServerWrapper(0);
}

void RLCareerCore::gameMenuHooks() {
	uobjReady();
	// learned once: the name of Rocket League's settings menu (so "Settings" can open it directly next time)
	{
		std::ifstream in(box_.dir() / "menus.json");
		std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
		Json j = Json::parse(text);
		if (j.isObject()) gmSettingsMenu_ = j["settings"].str("");
	}
	auto pauseOpened = [this](void* caller) {
		bool want;
		{
			Lock lk(mx_);
			want = gm_.on && where_ == Where::Offline && gms_.shown == gamemenu::Shown::Closed;
		}
		if (!want) return;
		// the key that resumed from ours (Start, Escape) also reached Rocket League, which opened its pause again: that
		// one is closed again as soon as it shows (gameMenuTop), ours stays closed
		if (gmResumedAt_ && nowMs() - gmResumedAt_ < 900) {
			gmSwallowPause_ = true;
			logLine("game menu: the resume key opened Rocket League's pause again: closed again");
			return;
		}
		if (caller && !gmShell_) {
			// the HUD knows the shell: Rocket League's menus (needed for the pause and the menu stack)
			void* shell = reflect_->object(caller, "Shell");
			if (shell) gmShell_ = shell;
		}
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		if (sw.IsNull() || sw.GetbMatchEnded()) return;  // the end has its own menu
		gameMenuOpen(gamemenu::Context::Pause);
	};
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GFxHUD_TA.OpenMidgameMenu", [this, pauseOpened](ActorWrapper caller, void*, std::string) {
		titleFxHud(reinterpret_cast<void*>(caller.memory_address));
		pauseOpened(reinterpret_cast<void*>(caller.memory_address));
	});
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.PlayerController_TA.OnOpenPauseMenu",
	                                                   [pauseOpened](ActorWrapper, void*, std::string) { pauseOpened(nullptr); });
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GFxShell_TA.HandleTopMenuChange",
	                                                   [this](ActorWrapper caller, void* params, std::string) { gameMenuTop(reinterpret_cast<void*>(caller.memory_address), params, false); });
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GFxData_MenuStack_TA.EventTopMenuChanged",
	                                                   [this](ActorWrapper caller, void* params, std::string) { gameMenuTop(reinterpret_cast<void*>(caller.memory_address), params, true); });
	// while ours shows, Rocket League's menus get no buttons (they would move under ours, or leave the match)
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function GFxUI.GFxMoviePlayer.FilterButtonInput", [this](ActorWrapper, void* params, std::string) {
		if (!params) return;
		FilterParams* f = static_cast<FilterParams*>(params);
		{
			Lock lk(mx_);
			if (!gamemenu::takesInput(gms_)) {
				// Leave native buttons untouched. Only the eye belongs to BoostHub.
				if (gms_.hidden && gmShowHover_ && f->button.index > 0 &&
				    gameWrapper->GetFNameByIndex(f->button.index) == "LeftMouseButton") {
					f->ret = 1;
					if (f->event == gamemenu::kPressed) gmGameClick_ = true;
				}
				return;
			}
		}
		f->ret = 1;
		if (++gmFiltered_ == 1) logLine("game menu: Rocket League's menu buttons are kept while ours shows");
		// the button itself drives ours: every controller Rocket League knows comes here (XInput sees only Xbox ones)
		const std::string name = f->button.index > 0 ? gameWrapper->GetFNameByIndex(f->button.index) : "";
		const gamemenu::Btn b = gamemenu::buttonOf(name);
		if (!name.empty() && gmBtnNames_.size() < 24 && gmBtnNames_.insert(name).second)
			logLine("game menu: Rocket League's button \"" + name + "\"" + (b == gamemenu::Btn::None && name != "LeftMouseButton" ? " (not ours)" : ""));
		// a mouse click: ImGui does not always get it (BakkesMod hands it the mouse only with one of its windows open)
		if (name == "LeftMouseButton" && f->event == gamemenu::kPressed) {
			Lock lk(mx_);
			gmGameClick_ = true;
		}
		if (b == gamemenu::Btn::None || (f->event != gamemenu::kPressed && f->event != gamemenu::kReleased && f->event != gamemenu::kRepeat)) return;
		Lock lk(mx_);
		// the stick is marked by its own kind of event (the menu then leaves XInput's stick alone)
		gmBtns_.push_back({b, static_cast<uint8_t>(f->event | (gamemenu::isStick(name) ? 0x80 : 0))});
		if (gmBtns_.size() > 64) gmBtns_.erase(gmBtns_.begin());
	});
	// the HUD hands itself to these: the animated titles write into its player rows (titlefx_game.cpp)
	for (const char* fn : {"Function TAGame.GFxHUD_TA.UpdateCarData", "Function TAGame.GFxHUD_TA.OpenScoreboard",
	                       "Function TAGame.GFxHUD_TA.UpdatePRIData"})
		gameWrapper->HookEventWithCallerPost<ActorWrapper>(fn, [this](ActorWrapper caller, void*, std::string) { titleFxHud(reinterpret_cast<void*>(caller.memory_address)); });
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GFxHUD_TA.HandleStatTickerMessage",
	    [this](ActorWrapper caller, void* params, std::string) {
		    titleFxHud(reinterpret_cast<void*>(caller.memory_address));
	    });
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.PRI_TA.EventStatEvent",
	                                                   [this](ActorWrapper, void* params, std::string) {
		                                                   gameMenuStat(params);
		                                                   casterStat(params);  // the casters' scorer, assist, saves, demolitions
	                                                   });
}

void RLCareerCore::gameMenuTop(void* caller, void* params, bool stack) {
	if (!params) return;
	TopParams t{};
	if (!uobj::read(params, &t, sizeof t)) return;
	if (stack) gmStack_ = caller;
	else gmShell_ = caller;
	const std::string prev = t.prev.index > 0 ? gameWrapper->GetFNameByIndex(t.prev.index) : "";
	const std::string top = t.top.index > 0 ? gameWrapper->GetFNameByIndex(t.top.index) : "";
	if (stack) return;  // the shell says the same: handled once
	gmTop_ = top;
	if (!top.empty() && gmSeenMenus_.insert(top).second && gmSeenMenus_.size() < 60) logLine("game menu: Rocket League's menu \"" + top + "\" (after \"" + prev + "\")");
	bool reopen = false, wasAway = false;
	std::string root;
	{
		Lock lk(mx_);
		wasAway = gms_.shown == gamemenu::Shown::Away;
		root = gms_.root;
		reopen = gamemenu::topChanged(gms_, top, nowMs());
	}
	// the settings menu, seen for the first time from ours: kept, so "Settings" opens it directly next time
	if (wasAway && !reopen && !top.empty() && top != root && gmSettingsMenu_.empty() &&
	    (top.find("Settings") != std::string::npos || top.find("Options") != std::string::npos)) {
		gmSettingsMenu_ = top;
		Json j = Json::object();
		j.set("settings", top);
		std::ofstream out(box_.dir() / "menus.json", std::ios::trunc);
		out << j.dump();
		logLine("game menu: Rocket League's settings menu is \"" + top + "\" (kept)");
	}
	if (reopen) logLine("game menu: back from Rocket League's menus");
	// after the final whistle: Rocket League's end menu comes up: ours over it
	if (gmEndedAt_ && !gmPostDone_ && !top.empty() && nowMs() - gmEndedAt_ >= kPostEarliestMs) gameMenuOpen(gamemenu::Context::Post);

	// the pause the resume key reopened: closed again (its menu off the stack, the game running)
	if (gmSwallowPause_ && top.find("MidGame") != std::string::npos) {
		gmSwallowPause_ = false;
		const std::string menu = top;
		gameWrapper->SetTimeout(
		    [this, menu](GameWrapper*) {
			    gameMenuPop(menu);
			    uint32_t paused = 0;
			    if (!(gmShell_ && reflect_->call(gmShell_, "SetGamePaused", &paused, sizeof paused))) setGamePaused(false, false);
		    },
		    0.f);
		return;
	}
	// Rocket League's own menu under ours (its pause menu, its end menu): off its stack, ours alone on the screen
	bool cover;
	{
		Lock lk(mx_);
		cover = gamemenu::takesInput(gms_) && gamemenu::coversMenu(gms_.ctx, top);
	}
	if (cover) {
		const std::string menu = top;
		gameWrapper->SetTimeout([this, menu](GameWrapper*) { gameMenuTakeRlMenu(menu); }, 0.f);
	}
}

bool RLCareerCore::rlInFront() {
	HWND fg = GetForegroundWindow();
	DWORD pid = 0;
	if (fg) GetWindowThreadProcessId(fg, &pid);
	return pid != 0 && pid == GetCurrentProcessId();
}

bool RLCareerCore::gameMenuPop(const std::string& menu) {
	if (!gmStack_ || menu.empty()) return false;
	struct {
		FNameRaw name;
		uint32_t clearing;
	} pop{{gameWrapper->GetFNameIndexByString(menu), 0}, 0};
	return pop.name.index > 0 && reflect_->call(gmStack_, "PopMenu", &pop, sizeof pop);
}

bool RLCareerCore::gameMenuPush(const std::string& menu) {
	if (!gmStack_ || menu.empty()) return false;
	FNameRaw n{gameWrapper->GetFNameIndexByString(menu), 0};
	return n.index > 0 && reflect_->call(gmStack_, "PushMenu", &n, sizeof n);
}

void RLCareerCore::gameMenuTakeRlMenu(const std::string& menu) {
	{
		Lock lk(mx_);
		if (!gamemenu::takesInput(gms_) || !gamemenu::coversMenu(gms_.ctx, menu)) return;
	}
	const bool paused = gamePausedNow();
	// marked first: the pop tells the menu change (an empty stack) right away, and that must not close ours
	{
		Lock lk(mx_);
		gms_.own = true;
	}
	if (!gameMenuPop(menu)) {
		{
			Lock lk(mx_);
			gms_.own = false;
		}
		if (++gmTakeFails_ <= 2) logLine("game menu: Rocket League's menu \"" + menu + "\" could not be taken away: it stays under ours");
		return;
	}
	gmTaken_ = menu;
	if (++gmTakenSaid_ <= 4) logLine("game menu: Rocket League's \"" + menu + "\" taken away, ours alone on the screen" + (paused ? " (the game stays paused)" : ""));
	// the pause is the game's own (its menu only showed it): it stays; should taking the menu away have ended it, again
	if (paused)
		gameWrapper->SetTimeout(
		    [this](GameWrapper*) {
			    bool open;
			    {
				    Lock lk(mx_);
				    open = gms_.shown == gamemenu::Shown::Open && gms_.ctx == gamemenu::Context::Pause;
			    }
			    if (open && !gamePausedNow()) {
				    setGamePaused(true, false);
				    logLine("game menu: the pause went with Rocket League's menu: paused again");
			    }
		    },
		    0.1f);
}

void RLCareerCore::gameMenuStat(void* params) {
	if (!params || !menuHere()) return;
	StatParams p{};
	if (!uobj::read(params, &p, sizeof p) || !p.pri || !p.stat) return;
	const std::string statName = reflect_->name(p.stat);
	const gamemenu::Stat st = gamemenu::statOf(statName);
	if (st == gamemenu::Stat::None) return;
	ServerWrapper sw = menuServer();
	if (sw.IsNull()) return;
	BallWrapper ball = sw.GetBall();
	PriWrapper pri(reinterpret_cast<uintptr_t>(p.pri));
	if (ball.IsNull() || pri.IsNull()) return;
	if (gmMarksServer_ != sw.memory_address) gmMarks_.clear(), gmGoalSeen_.clear(), gmCounts_.clear(), gmLastSpeed_=0, gmMarksServer_ = sw.memory_address;
	gamemenu::Mark m;
	m.stat = st;
	m.team = pri.GetTeamNum() == 1 ? 1 : 0;
	const Vector at = ball.GetLocation();
	m.x = at.X, m.y = at.Y;
	// where on the goal it went (shots and goals; a save is the other team's shot, already marked)
	if (st != gamemenu::Stat::Save) {
		const Vector v = ball.GetVelocity();
		m.speed = int(std::sqrt(v.X*v.X + v.Y*v.Y + v.Z*v.Z)*0.036f + 0.5f);
		m.onGoal = gamemenu::goalPoint(m.team, at.X, at.Y, at.Z, v.X, v.Y, v.Z, st == gamemenu::Stat::Goal, m.gx, m.gz);
	}
	UnrealStringWrapper n = pri.GetPlayerName();
	m.who = n.IsNull() ? "" : n.ToString();
	// the seconds played (GetGameTime is the match's length, the same for every mark)
	m.t = gamemenu::played(sw.GetGameTime(), sw.GetSecondsRemaining(), sw.GetbOverTime() != 0, sw.GetOvertimeTimePlayed());
	gamemenu::addMark(gmMarks_, m);
	if (++gmStatsSeen_ <= 3) logLine(std::string("game menu: the game's stat \"") + reflect_->name(p.stat) + "\" of " + m.who);
}

// ------------------------------------------------------------------ open, actions

void RLCareerCore::gameMenuOpen(gamemenu::Context c) {
	{
		Lock lk(mx_);
		if (!gm_.on) return;
		if (c == gamemenu::Context::Post) {
			// the match before this one had its own end screen: its numbers were kept there and must not show again
			gmSnap_ = {};
			if (!gm_.post) {
				gmPostDone_ = true;
				return;
			}
		}
		gamemenu::open(gms_, c, gmTop_, nowMs());
		gm_.canForfeit = ff_.you;
	}
	if (c == gamemenu::Context::Post) {
		gmPostDone_ = true;
		ServerWrapper sw = menuServer();
		gmPostServer_ = sw.IsNull() ? 0 : sw.memory_address;
	}
	gameMenuFrame();  // the snapshot at once
	showNoticeWindow();
	logLine(std::string("game menu: open (") + (c == gamemenu::Context::Pause ? "pause" : "end of the match") + ")");
}

void RLCareerCore::gameMenuDo(gamemenu::Action a) {
	using gamemenu::Action;
	logLine(std::string("game menu: ") + gamemenu::actionKey(a));
	switch (a) {
	case Action::Resume: {
		std::string root;
		bool own, keyed;
		{
			Lock lk(mx_);
			root = gms_.root;
			own = gms_.own;
			keyed = gmResumeKeyed_;
			gmResumeKeyed_ = false;
			gamemenu::resuming(gms_, nowMs());
		}
		if (root.empty() && gmTop_.find("MidGame") != std::string::npos) root = gmTop_;
		gmResumedAt_ = nowMs();
		// Rocket League's menu taken away, the resume a click / A / Enter: Rocket League still counts its pause menu as
		// open (a resume by code alone brought it back in hub matches, tried in the game), so it resumes its own way,
		// the Escape key, as when the player presses it (Escape / Start / B reach it themselves)
		gmResumeViaEsc_ = false;
		if (own && !keyed && rlInFront()) {
			gmResumeViaEsc_ = true;
			gmResumeRoot_.clear();
			gmResumeAt_ = nowMs();
			INPUT in[2] = {};
			in[0].type = in[1].type = INPUT_KEYBOARD;
			in[0].ki.wVk = in[1].ki.wVk = VK_ESCAPE;
			in[1].ki.dwFlags = KEYEVENTF_KEYUP;
			SendInput(2, in, sizeof(INPUT));
			logLine("game menu: resumed the way Rocket League does (Escape)");
			break;
		}
		bool done = false;
		// the menu stack: Rocket League's pause menu off (as its own "Resume" does; taken away already: only if it came
		// back, the resume key may have opened it), then the pause itself
		const bool rlMenuUp = !root.empty() && (!own || gmTop_ == root);
		gmResumeRoot_ = rlMenuUp ? root : "";
		if (rlMenuUp) done = gameMenuPop(root);
		if (gmShell_) {
			uint32_t paused = 0;
			done = reflect_->call(gmShell_, "SetGamePaused", &paused, sizeof paused) || done;
		}
		if (!done) setGamePaused(false, false);
		gmResumeAt_ = nowMs();
		break;
	}
	case Action::Settings: {
		bool own;
		std::string root;
		{
			Lock lk(mx_);
			own = gms_.own;
			root = gms_.root;
			gamemenu::away(gms_, nowMs());
			gms_.own = false;
		}
		// taken away: Rocket League's menu back first (the settings come back to it, and ours with it)
		const std::string back = !gmTaken_.empty() ? gmTaken_ : root;
		if (own && !back.empty() && !gameMenuPush(back)) logLine("game menu: Rocket League's \"" + back + "\" could not be put back for the settings");
		// Rocket League's own menu has the screen, its "Settings" leads on. Pushing its settings menu ourselves puts it
		// on the stack without showing it (tried in the game: an invisible top menu), so that is not done.
		break;
	}
	case Action::Forfeit: {
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		if (sw.IsNull()) break;
		const float played = static_cast<float>(std::max(0, sw.GetGameTime()));
		startForfeit(0, played, true);
		{
			Lock lk(mx_);
			gamemenu::resuming(gms_, nowMs());
		}
		// the forfeit ends the match through the game's own end: the pause goes first
		gameMenuDo(Action::Resume);
		break;
	}
	case Action::SearchAgain: {
		int mode;
		{
			Lock lk(mx_);
			gms_.searching = true;
			mode = nm_.mode;
			nm_.stage = nextmatch::Stage::Asked;
			nmAt_ = nowMs();
		}
		Json p = Json::object();
		p.set("action", "queue");
		p.set("mode", mode);
		p.set("from", "menu");
		box_.sendEvent("next-match", p);
		break;
	}
	case Action::ToHub: {
		Json p = Json::object();
		p.set("action", "hub");
		box_.sendEvent("game-menu", p);
		break;
	}
	default: break;
	}
}

void RLCareerCore::gameMenuResumeFallback(int64_t now) {
	if (!gmResumeAt_ || now - gmResumeAt_ < kFallbackMs) return;
	gmResumeAt_ = 0;
	// still paused, or the game runs on but Rocket League's pause menu is still on top (it stays on the screen)
	const bool menuUp = !gmResumeRoot_.empty() && gmTop_ == gmResumeRoot_;
	const bool paused = gamePausedNow();
	gmResumeRoot_.clear();
	if (gmResumeViaEsc_) {
		// our Escape did not resume it: the pause off by code (the game must not stay paused with nothing shown)
		gmResumeViaEsc_ = false;
		if (!paused) return;
		uint32_t off = 0;
		if (!(gmShell_ && reflect_->call(gmShell_, "SetGamePaused", &off, sizeof off))) setGamePaused(false, false);
		logLine("game menu: still paused after Escape: the pause off by code");
		return;
	}
	if (!paused && !menuUp) return;
	// Rocket League's pause menu did not go by our call: its own way, the Escape key (the menu's "Resume")
	logLine(std::string("game menu: Rocket League's pause ") + (paused ? "still on" : "menu still shown") + " after our resume: Escape");
	INPUT in[2] = {};
	in[0].type = in[1].type = INPUT_KEYBOARD;
	in[0].ki.wVk = in[1].ki.wVk = VK_ESCAPE;
	in[1].ki.dwFlags = KEYEVENTF_KEYUP;
	SendInput(2, in, sizeof(INPUT));
}

// ------------------------------------------------------------------ every frame (game thread)

/** the player's keys to give up (keys.h) work in our pause too: is one held, pressed after the pause opened */
void RLCareerCore::gameMenuForfeitKey() {
	bool want, use[2];
	{
		Lock lk(mx_);
		want = gamemenu::takesInput(gms_) && gms_.ctx == gamemenu::Context::Pause && !gms_.stats && gm_.canForfeit;
		use[0] = !gamemenu::pauseUses(keys_.pad[keys::Forfeit]);
		use[1] = !gamemenu::pauseUses(keys_.kb[keys::Forfeit]);
		if (!want) gmForfeitKey_ = false;
	}
	if (want != youWatch_) youKeyDown_ = false;
	youWatch_ = want;
	if (!want) return;
	youKeysFind();
	bool down = false;
	if (rlInFront()) {
		down = youKeyDown_ && use[0] && use[1];
		for (int i = 0; i < 2; i++)
			if (use[i] && youKeys_[i] > 0 && gameWrapper->IsKeyPressed(youKeys_[i])) down = true;
	} else youKeyDown_ = false;  // its release goes to another window
	Lock lk(mx_);
	gmForfeitKey_ = gamemenu::forfeitHeld(gms_, down);
}

void RLCareerCore::gameMenuFrame() {
	const int64_t now = nowMs();
	gameMenuForfeitKey();
	std::vector<gamemenu::Action> todo;
	bool shown;
	std::string restore;
	{
		Lock lk(mx_);
		todo.swap(gmQueue_);
		if (gms_.hidden) {
			todo.clear();
			if (gms_.own && menuHere()) {
				restore = gmTaken_.empty() ? gms_.root : gmTaken_;
				gms_.own = false;
			}
		}
		shown = gms_.shown != gamemenu::Shown::Closed;
		// back in the main menu (or freeplay): nothing of the last match stays
		if (!menuHere() && shown) gamemenu::close(gms_), shown = false;
		// our resume went through: closed
		if (gms_.shown == gamemenu::Shown::Resuming && now - gms_.at > gamemenu::kResumeMs) gamemenu::close(gms_), shown = false;
	}
	if (!restore.empty() && gmTop_ != restore && !gameMenuPush(restore))
		logLine("game menu: failed to restore " + restore + " for Hide UI");
	for (auto a : todo) gameMenuDo(a);
	gameMenuResumeFallback(now);

	coopPostTick(now);  // a co-op lobby's restart is known before the end screen looks at the match
	ServerWrapper sw = menuServer();
	if (sw.IsNull() || !menuHere()) {
		gmEndedAt_ = 0, gmPostDone_ = false;
		return;
	}
	// a finished co-op match stays ended for its end screen when the lobby restarts it by itself (coopPostTick)
	const bool ended = sw.GetbMatchEnded() != 0 || coopDone(sw);
	if (!ended) gmEndedAt_ = 0, gmPostDone_ = false;
	else if (!gmEndedAt_) gmEndedAt_ = now;
	// Keep the ranked post-match screen open while AFK by preventing Rocket League's post-match countdown
	// from reaching 0 and dumping the player into an empty private match.
	{
		bool holdPost = false;
		{
			Lock lk(mx_);
			holdPost = ended && gms_.ctx == gamemenu::Context::Post && gamemenu::takesInput(gms_) && gm_.kind == "ranked";
		}
		if (holdPost && !coopDone(sw)) {
			const int gsRem = sw.GetGameStateTimeRemaining();
			if (gsRem > 0 && gsRem < 55) {
				sw.SetGameStateTimeRemaining(60);
				sw.SetReplicatedGameStateTimeRemaining(60);
			}
			const int wRem = sw.GetWaitTimeRemaining();
			if (wRem > 0 && wRem < 55) sw.SetWaitTimeRemaining(60);
			const int lRem = sw.GetLobbyEndCountdown();
			if (lRem > 0 && lRem < 55) sw.SetLobbyEndCountdown(60);
		}
	}
	// the end screen belongs to the match that ended: a new one (a new map, the team selection, a restart) closes it
	{
		Lock lk(mx_);
		// the finished co-op match restarted by its lobby (a new game event, coopDone): the same end screen goes on
		if (coopDone(sw) && gmPostServer_ && gmPostServer_ != sw.memory_address) gmPostServer_ = sw.memory_address;
		if (gms_.ctx == gamemenu::Context::Post && gms_.shown != gamemenu::Shown::Closed && (!ended || (gmPostServer_ && gmPostServer_ != sw.memory_address))) {
			gamemenu::close(gms_);
			shown = false;
			logLine("game menu: a new match began: the end screen closed");
		}
	}
	// the goals from the score (5 times a second): the end screen's highlights even when the game's stat events do
	// not come (gameMenuStat)
	// (not from the lobby's restart of a finished co-op match: its 0:0 would wipe the highlights)
	if (!coopRestarted(sw) && now - gmGoalsAt_ >= 200) {
		gmGoalsAt_ = now;
		if (gmMarksServer_ != sw.memory_address) gmMarks_.clear(), gmGoalSeen_.clear(), gmCounts_.clear(), gmLastSpeed_=0, gmMarksServer_ = sw.memory_address;
		std::vector<gamemenu::Player> goals;
		ArrayWrapper<PriWrapper> all = sw.GetPRIs();
		for (int i = 0; i < all.Count(); i++) {
			PriWrapper p = all.Get(i);
			if (p.IsNull()) continue;
			gamemenu::Player g;
			UnrealStringWrapper n = p.GetPlayerName();
			g.name = n.IsNull() ? "" : n.ToString();
			g.team = p.GetTeamNum();
			g.goals = p.GetMatchGoals();
            g.saves = p.GetMatchSaves();
            g.assists = p.GetMatchAssists();
			goals.push_back(g);
		}
		const size_t before = gmMarks_.size();
		const float played = gamemenu::played(sw.GetGameTime(), sw.GetSecondsRemaining(), sw.GetbOverTime() != 0, sw.GetOvertimeTimePlayed());
        gamemenu::scoreGoals(gmMarks_, gmGoalSeen_, goals, played);
        gamemenu::scoreDetails(gmMarks_, gmCounts_, goals, played, gmLastSpeed_);
        BallWrapper ball = sw.GetBall();
        if (!ball.IsNull()) {
            const Vector v = ball.GetVelocity();
            gmLastSpeed_ = int(std::sqrt(v.X*v.X + v.Y*v.Y + v.Z*v.Z)*0.036f + 0.5f);
        }
		if (gmMarks_.size() > before && ++gmGoalsSaid_ <= 3) logLine("game menu: an event from the score (" + gmMarks_.back().who + ")");
	}
	// the end menu: when Rocket League's end menu came (gameMenuTop), else at the latest after the podium
	bool on;
	{
		Lock lk(mx_);
		on = gm_.on;
	}
	if (on && ended && !gmPostDone_ && now - gmEndedAt_ >= kPostAfterMs) gameMenuOpen(gamemenu::Context::Post);
	if (!shown) return;
	// the lobby restarted the finished co-op match: the end screen keeps what it showed (the restart is 0:0 and 5:00)
	if (coopRestarted(sw)) return;
	// Once the post-match snapshot is captured with players and heatmap, keep it frozen until the next match
	{
		Lock lk(mx_);
		if (gms_.ctx == gamemenu::Context::Post && gmSnap_.ended && !gmSnap_.players.empty() && gmSnap_.myTeam >= 0 &&
		    gmSnap_.players[0].heatSamples > 0)
			return;
	}

	// the snapshot: the score, the clock, every player, the heatmap, the shots
	gamemenu::Snap snap;
	readScores(sw, snap.score);
	snap.secs = std::max(0, sw.GetSecondsRemaining());
	snap.ot = sw.GetbOverTime() != 0;
	snap.ended = ended;
	ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
	for (int i = 0; i < pris.Count(); i++) {
		PriWrapper p = pris.Get(i);
		if (p.IsNull()) continue;
		const int team = p.GetTeamNum();
		if (team != 0 && team != 1) continue;  // spectators
		gamemenu::Player g;
		UnrealStringWrapper n = p.GetPlayerName();
		g.name = n.IsNull() ? "" : n.ToString();
		g.team = team;
		g.score = p.GetMatchScore(), g.goals = p.GetMatchGoals(), g.assists = p.GetMatchAssists();
		g.saves = p.GetMatchSaves(), g.shots = p.GetMatchShots();
		g.me = p.IsLocalPlayerPRI();
		g.bot = p.GetbBot() != 0;
		if (g.me) snap.myTeam = team;
		// the player's own match: their car's samples (report_game.cpp), the user's own from the report's
		const report::Heat* h = g.me && heat_.samples() ? &heat_ : nullptr;
		if (!h) {
			auto it = heats_.find(g.name);
			if (it != heats_.end()) h = &it->second;
		}
		if (h) {
			g.heat = h->grid();
			g.heatSamples = h->samples();
			g.km = h->km(), g.kmh = h->kmh(), g.boostUsed = h->boostUsed(), g.airSecs = h->airSecs();
		}
		snap.players.push_back(g);
	}
	std::sort(snap.players.begin(), snap.players.end(), [](const gamemenu::Player& a, const gamemenu::Player& b) { return a.team != b.team ? a.team < b.team : a.score > b.score; });
	if (gmMarksServer_ == sw.memory_address) snap.marks = gmMarks_;
	{
		Lock lk(mx_);
		for (int t = 0; t < 2; t++) {
			snap.names[t] = board_.on && !board_.team[t].name.empty() ? board_.team[t].name : (t == 0 ? (lang_de() ? "Blau" : "Blue") : "Orange");
			snap.cols[t] = boardLive_.gameCol[t];
		}
		gmSnap_ = std::move(snap);
	}
}

}  // namespace rlcc
