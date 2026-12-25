// The hub inside Rocket League, the game's side: the scene behind it (free play, the player's own car on a lit
// platform, a camera that does not move), Rocket League's own interface off, the hub's page over it (ingame.h).
//
// The core's command "ingame": { on, map, scene } switches it; { stats: true } logs how fluent it is.
#include "imgui.h"

#include "plugin.h"
#include "pads.h"
#include "perf.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>

#include <windows.h>
#include <Xinput.h>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
/** a pose from the menu; what is missing stays as in `p` */
scene::Pose readPose(const Json& c, scene::Pose p) {
	const auto num = [&](const char* key, float& to) {
		if (c.has(key)) to = static_cast<float>(c[key].asNumber(to));
	};
	const auto rgb = [&](const char* key, float (&to)[3]) {
		const std::string s = c[key].str("");
		if (s.size() != 7 || s[0] != '#') return;
		const unsigned long v = std::strtoul(s.c_str() + 1, nullptr, 16);
		to[0] = static_cast<float>(v >> 16 & 255), to[1] = static_cast<float>(v >> 8 & 255), to[2] = static_cast<float>(v & 255);
	};
	num("x", p.x), num("y", p.y), num("yaw", p.yaw), num("elevation", p.elevation), num("fov", p.fov), num("zoom", p.zoom), num("far", p.away);
	num("carX", p.carX), num("carY", p.carY), num("front", p.front), num("tint", p.tint), num("orbit", p.orbit), num("sway", p.sway);
	num("ball", p.ball), num("ballX", p.ballX), num("ballB", p.ballB);
	rgb("glow", p.glow), rgb("ink", p.ink);
	return p;
}
constexpr const char* kMatchCard = "rlcareer_match_card";  // the hub's plugin's card over a loading match (on/off)
constexpr int64_t kStandsMs = 9000;  // a match without a car of the user (watched) counts as there after this
constexpr float kNoArrow = 0.01f;  // the ball arrow is shown up to this distance of the ball
}

void RLCareerCore::rlInterface(bool shown) {
	CVarWrapper v = cvarManager->getCvar("cl_rendering_scaleform_disabled");
	if (v) v.setValue(shown ? 0 : 1);
}

void RLCareerCore::handleIngame(const Json& c) {
	if (c["stats"].asBool()) {
		const ingame::Stats s = igView_.takeStats();
		const uint64_t drawn = igDrawn_.exchange(0);
		const int64_t now = nowMs(), took = std::max<int64_t>(1, now - igStatsAt_);
		igStatsAt_ = now;
		char b[300];
		{
			ImGuiIO& io = ImGui::GetIO();
			char m[120];
			std::snprintf(m, sizeof m, "ingame: mouse %.0f %.0f, drawn by ImGui %d, car z %.2f%s", io.MousePos.x, io.MousePos.y, io.MouseDrawCursor ? 1 : 0, igCarZ_.load(), igGround_ ? "" : " in the air");
			logLine(m);
		}
		std::snprintf(b, sizeof b, "ingame: %.1f s, %.0f game fps, %u pictures (%.1f/s), %.1f MB/s, late %.1f ms (worst %.1f), upload %.2f ms", took / 1000.0,
		              drawn * 1000.0 / took, s.frames, s.frames * 1000.0 / took, s.bytes / 1e6 * 1000.0 / took, s.frames ? s.lateMs / s.frames : 0.0, s.worstMs,
		              s.uploads ? s.uploadMs / s.uploads : 0.0);
		logLine(b);
		logLine("ingame: " + perf::take().text);
		return;
	}
	if (c.has("yaw")) {
		// where the scene starts, without a flight
		igPose_ = scene::safe(readPose(c, igPose_));
		igDirector_.start(igPose_);
	}
	if (c.has("still")) {
		const std::string m = c["still"].str("auto");
		igStillMode_ = m == "on" ? still::Always : m == "off" ? still::Never : still::Auto;
		igMoves(600);
	}
	if (c.has("match")) igMatch_ = c["match"].asBool();
	if (c.has("map")) igMap_ = c["map"].str();
	if (c.has("on")) {
		const bool on = c["on"].asBool();
		if (on != igWant_) logLine(std::string("ingame: ") + (on ? "on" : "off") + ", arena " + igMap_);
		igWant_ = on;
		if (on) igView_.start();
		else igFree_ = false, showIngame(false), igView_.stop();
	}
	if (igWant_ && c.has("map") && !igMap_.empty()) {
		bool plain = true;
		for (char ch : igMap_) plain = plain && (std::isalnum(static_cast<unsigned char>(ch)) || ch == '_');
		if (plain) {
			igLoadAt_ = nowMs();
			igMine_ = false;
			showIngame(true);
			gameWrapper->ExecuteUnrealCommand("start " + igMap_ + "?Game=TAGame.GameInfo_Tutorial_TA?GameTags=Freeplay");
		}
	}
}

/** the hub over the game, Rocket League's own interface away; or everything as the game has it */
void RLCareerCore::showIngame(bool on) {
	igAsideAt_ = 0;
	if (on == igOn_ && on == igScene_) return;
	if (!on) setShowroom(false);  // with the scene's own rules still on: it puts the ball back
	igOn_ = on;
	igScene_ = on;
	if (on) igSettle_ = true;
	else igView_.send("{\"t\":\"pad\"}");  // a match: the controller is the game's
	rlInterface(!on);
	if (!on) closeNoticeWindowIfDone();
}

/**
 * Rocket League's own menu (its settings among them), asked for from the hub: the scene stays, the hub's page and its
 * hold on mouse and keys go, the pause menu of free play opens. Closed again, the hub is back.
 */
void RLCareerCore::ingameAside(bool aside) {
	if (aside == (igAsideAt_ != 0)) return;
	igAsideShutAt_ = 0;
	igAsideSeen_ = false;
	if (!aside) {
		igAsideAt_ = 0;
		igSettle_ = true;
		igOn_ = true;
		rlInterface(false);
		showNoticeWindow();
		logLine("ingame: the hub is back in front");
		return;
	}
	if (!igOn_ || !igMine_ || where_ != Where::Freeplay) return logLine("ingame: Rocket League's menu opens only from our arena");
	void* hud = hudNow();
	if (!hud) return logLine("ingame: Rocket League's menu: no HUD yet");
	igAsideAt_ = nowMs();
	igOn_ = false;
	rlInterface(true);
	closeNoticeWindowIfDone();
	igView_.send("{\"t\":\"pad\"}");
	gameWrapper->SetTimeout([this](GameWrapper*) {
		uint8_t none[64] = {};
		void* h = hudNow();
		const bool ok = h && reflect_->call(h, "OpenMidgameMenu", none, sizeof none);
		logLine(std::string("ingame: Rocket League's menu ") + (ok ? "opened" : "did not open"));
	}, 0.15f);
}

/**
 * Free play while the hub looks for a match: the player drives in the arena the menu stood in. The hub's page, its hold
 * on mouse, keys and controller and the stage with the car go; the search shows in the notice of the next match. Back:
 * the key held (byPlayer), or the hub says so (a match was found, the search was called off).
 */
void RLCareerCore::ingameFree(bool on, bool byPlayer) {
	if (on == igFree_) return;
	if (on && (!igOn_ || !igMine_ || where_ != Where::Freeplay)) return logLine("ingame: free play only from our arena");
	igFree_ = on;
	igFreeHold_ = 0;
	if (on) {
		showIngame(false);
		showNoticeWindow();
	} else {
		{
			Lock lk(mx_);
			if (nm_.stage == nextmatch::Stage::Search) nm_ = nextmatch::State{};
		}
		if (where_ == Where::Freeplay && igMine_) showIngame(true), showNoticeWindow();
		if (byPlayer) igView_.send("{\"t\":\"free\"}");
	}
	logLine(std::string("ingame: ") + (on ? "free play while the hub searches" : byPlayer ? "the player is back in the menu" : "the menu is back"));
}

/**
 * A match of the hub loads: the page ("match found" with both sides) stays over Rocket League's loading screen until the
 * user's car is there. Once the match stands it is never covered again (goal replays and the podium have no car of
 * the user either), only while the next game of a series loads.
 */
bool RLCareerCore::ingameCurtain(int64_t now) {
	if (where_ != Where::Offline) {
		igStands_ = false;
		igOfflineAt_ = 0;
		return false;
	}
	if (!igOfflineAt_) igOfflineAt_ = now;
	if (!igMatch_) return false;
	if (!igStands_) {
		CarWrapper car = gameWrapper->GetLocalCar();
		igStands_ = !car.IsNull() || now - igOfflineAt_ > kStandsMs;
	}
	return !igStands_;
}

/** the hub's plugin has a card of its own for a loading match: off while this menu runs, as the player had it after */
void RLCareerCore::hubMatchCard(bool hide) {
	if (cardChecked_ && hide == cardHidden_) return;
	CVarWrapper cv = cvarManager->getCvar(kMatchCard);
	if (cv.IsNull()) return;  // the hub's plugin is not (yet) loaded
	const fs::path keep = box_.dir() / L"matchcard-was.txt";
	if (!cardChecked_) {
		// Rocket League closed while it was off: BakkesMod saved it so
		cardChecked_ = true;
		if (auto was = readText(keep)) {
			if (!was->empty() && cv.getStringValue() == "0") cv.setValue(*was);
			removeFile(keep);
		}
	}
	if (hide == cardHidden_) return;
	if (hide) {
		const std::string was = cv.getStringValue();
		cardHidden_ = true;
		if (was == "0") return;  // the player's own choice, nothing to give back
		cardWas_ = was;
		writeTextAtomic(keep, was);
		cv.setValue(std::string("0"));
		logLine("ingame: the hub's match card is off, our own screen stays while a match loads");
		return;
	}
	cardHidden_ = false;
	if (cardWas_.empty()) return;
	if (cv.getStringValue() == "0") cv.setValue(cardWas_);
	cardWas_.clear();
	removeFile(keep);
	logLine("ingame: the hub's match card is back");
}

void RLCareerCore::ingameTick(int64_t now, bool ready) {
	if (igRumbleTill_ && now > igRumbleTill_) ingameRumble(0.f, 0.f, 0);  // the picture stopped while it shook
	hubMatchCard(igWant_);
	// the hub draws its page only as often as somebody sees it: in a match the processor is the game's
	if (igWant_ && (igShownSent_ != (igOn_ ? 1 : 0) || now - igShownAt_ > 3000)) {
		igShownSent_ = igOn_ ? 1 : 0;
		igShownAt_ = now;
		igView_.send(igOn_ ? "{\"t\":\"shown\",\"on\":true}" : "{\"t\":\"shown\",\"on\":false}");
	}
	const bool curtain = ingameCurtain(now);
	if (!igWant_) return;
	// free play counts as ours only when it is the arena we asked for: training there belongs to the player
	if (where_ == Where::Freeplay) {
		// from free play to free play the game may never say anything else in between: then the arena's name tells
		if (igLoadAt_ && (freeplayAt_ > igLoadAt_ || (ready && now - igLoadAt_ > 4000 && _stricmp(gameWrapper->GetCurrentMap().c_str(), igMap_.c_str()) == 0))) {
			igMine_ = true;
			igLoadAt_ = 0;
			igEvent_ = 0;
		}
		// another free play than the one we loaded (the player went training from here): theirs
		if (igMine_ && ready) {
			ServerWrapper sw = gameWrapper->GetGameEventAsServer();
			const uintptr_t event = sw.IsNull() ? 0 : sw.memory_address;
			if (!igEvent_) igEvent_ = event;
			else if (event && event != igEvent_) igMine_ = false;
		}
	} else {
		igMine_ = false;
		if (igLoadAt_ && now - igLoadAt_ > 60000) igLoadAt_ = 0;
	}
	// a match, a replay, the player's own training: the game is theirs, without anything of the hub
	const bool ours = where_ == Where::Menu || (where_ == Where::Freeplay && (igMine_ || igLoadAt_)) || curtain;
	if (!igFree_ && igFreeAsk_ >= 0) {
		const bool on = igFreeAsk_ == 1;
		igFreeAsk_ = -1;
		if (on) return ingameFree(true);
	}
	if (igFree_) {
		if (!ours || where_ != Where::Freeplay || !igMine_) {
			ingameFree(false);  // the match loads, or the player went somewhere else
		} else {
			ingameCommands(now);  // the scene, which reads them otherwise, is off
			if (igFreeAsk_ == 0) {
				igFreeAsk_ = -1;
				return ingameFree(false);
			}
			searchKeyNames();
			bool held = false;
			for (int k : freeKeys_)
				if (k > 0 && gameWrapper->IsKeyPressed(k)) held = true;
			if (!held) igFreeHold_ = 0;
			else if (!igFreeHold_) igFreeHold_ = now;
			if (igFreeHold_ && nextmatch::holdFrac(igFreeHold_, now) >= 1.f) ingameFree(false, true);
			return;
		}
	}
	if (igAsideAt_ && ours && where_ == Where::Freeplay && igMine_) {
		ingameCommands(now);  // the scene, which reads them otherwise, is off
		if (!igAsideAt_) return;
		// from its pause menu into its settings the game has no menu for a moment: closed is closed for a while
		if (!gmTop_.empty()) igAsideSeen_ = true, igAsideShutAt_ = 0;
		else if (!igAsideShutAt_) igAsideShutAt_ = now;
		if (igAsideShutAt_ && now - igAsideShutAt_ > (igAsideSeen_ ? 350 : 3500)) ingameAside(false);
		return;
	}
	showIngame(ours);
	if (!ours) return;
	if (ready && igMine_ && !showroom_) {
		igSceneAt_ = now;
		igSlow_.restart(now);
		igMoves(3500);  // the car settles, the arena's last pictures come
		setShowroom(true);
	}
	bool open;
	{
		Lock lk(mx_);
		open = ed_.menuOpen;
	}
	// loading an arena closes BakkesMod's windows: ours comes back
	if (!open && now - igOpenAt_ > 700) {
		igOpenAt_ = now;
		showNoticeWindow();
	}
}

void RLCareerCore::ingameCommands(int64_t now) {
	for (const std::string& line : igView_.takeCommands()) {
		std::string err;
		const Json c = Json::parse(line, &err);
		const std::string t = c["t"].str("");
		if (t == "shot") {
			// every shot says all it needs: what it leaves out is the scene's normal
			// a slow PC goes there at once: a flight is the whole arena again, for two seconds each time
			if (igStillOn()) igDirector_.start(scene::safe(readPose(c, scene::Pose{})));
			else igDirector_.shot(readPose(c, scene::Pose{}), now, static_cast<int>(c["ms"].asNumber(1200)), c["in"].asNumber(0) > 0);
			igMoves(450);
		} else if (t == "car" && c["what"].str("") == "go") {
			igDirector_.go(now);
			igMoves(1500);
		} else if (t == "car" && c["what"].str("") == "boost") {
			igBoostTill_ = now + 700;
			igMoves(1200);
		} else if (t == "rumble") {
			ingameRumble(c["big"].asNumber(0), c["small"].asNumber(0), static_cast<int>(c["ms"].asNumber(0)));
		} else if (t == "free") {
			const bool on = c["on"].asBool(false);
			if (on) {
				Lock lk(mx_);
				Json n = Json::object();
				n.set("stage", "search");
				n.set("title", c["title"].str(""));
				n.set("sub", c["sub"].str(""));
				n.set("mode", static_cast<int>(c["mode"].asNumber(0)));
				nm_ = nextmatch::parse(n);
				nmAt_ = now - static_cast<int64_t>(std::max(0.0, std::min(3.6e6, c["since"].asNumber(0))));
				igFreeBack_ = c["back"].str("").substr(0, 120);
				igFreeDrive_ = c["drive"].asBool(false);
			}
			igFreeAsk_ = on ? 1 : 0;
		} else if (t == "rlmenu") {
			// closed from the hub: the tick sees it gone, as when the player closes it
			if (!c["on"].asBool(true)) {
				uint32_t paused = 0;
				gameMenuPop(gmTop_);
				if (!(gmShell_ && reflect_->call(gmShell_, "SetGamePaused", &paused, sizeof paused))) setGamePaused(false, false);
			} else {
				ingameAside(true);
			}
		}
	}
}

/** every frame: the scene on its way to the next place, and its breath */
void RLCareerCore::sceneTick(int64_t now, float dt) {
	ingameCommands(now);
	const scene::Director::Frame f = igDirector_.at(now);
	if (igAway_ || !igFront_) igSlow_.pause(now);
	else if (igSlow_.frame(now) && !igSlowSaid_) igSlowSaid_ = true, logLine("ingame: the arena is slow on this PC: the menu's background stands still while nothing moves in it");
	igStillWant_ = igStillOn() && now >= igStillFrom_ && igDirector_.still(now, 250) && now >= igBoostTill_;
	igPose_ = f.pose;
	igMove_ = f.move;
	igDip_ = f.dip;
	if (f.cut) igOrbit_ = 0.f;
	// the game's rule for the screen's width is measured where the car is off the middle and the camera rests; it is
	// the same share for every angle
	const float plain = std::tan(igPose_.fov * .5f * stage::kPi / 180.f);
	if (tanHalf_ > 0.f && igDirector_.still(now, 400) && std::fabs(igPose_.carX) > .1f) igWide_ = std::max(.4f, std::min(2.5f, tanHalf_ / plain));
	tanHalf_ = plain * igWide_;
	spin_ = stage::kFrontAngle + igPose_.front;
	const float s = static_cast<float>(now % 1000000) / 1000.f;
	if (std::fabs(igPose_.orbit) > .01f) igOrbit_ = stage::wrapDeg(igOrbit_ + igPose_.orbit * dt);
	else igOrbit_ = stage::wrapDeg(scene::turnTo(igOrbit_, 0.f, std::min(1.f, dt * 2.5f)));
	igLift_ = std::sin(s * .53f) * .55f * igPose_.sway;
	elev_ = stage::clampElevation(igPose_.elevation + igLift_);
	zoom_ = igPose_.zoom;
	igTint_ = igPose_.tint;
	const auto pack = [](const float (&c)[3]) { return static_cast<uint32_t>(c[0]) << 16 | static_cast<uint32_t>(c[1]) << 8 | static_cast<uint32_t>(c[2]); };
	igGlow_ = pack(igPose_.glow), igInk_ = pack(igPose_.ink);
	const bool boost = now < igBoostTill_ || f.move.boost;
	if (boost != showroomBoost_) {
		showroomBoost_ = boost;
		CarWrapper car = gameWrapper->GetLocalCar();
		if (!boost && !car.IsNull()) car.ForceBoost(false);
	}
}

float RLCareerCore::camYawNow() const {
	const float s = static_cast<float>(nowMs() % 1000000) / 1000.f;
	return igPose_.yaw + igOrbit_ + std::sin(s * .37f) * 1.1f * igPose_.sway;
}

void RLCareerCore::hideBallArrow(CarWrapper& car, bool hidden) {
	// The arrow that points at the ball belongs to the car (its "target indicators"). It has a distance from which on
	// it is not shown: that is set to nothing. Hiding it does not last (the game shows it again in the same frame),
	// and taking its target away leaves it in a state the game never has.
	if (!uobjReady()) return;
	for (void* o : reflect_->objects(reinterpret_cast<void*>(car.memory_address), "TargetIndicators")) {
		const int off = reflect_->property(o, "MaxDisplayDistance");
		float at = 0.f;
		if (off < 0 || !uobj::get(o, static_cast<size_t>(off), &at)) continue;
		if (hidden && at != kNoArrow) {
			igArrowMax_ = at;
			uobj::write(static_cast<uint8_t*>(o) + off, &kNoArrow, sizeof kNoArrow);
		} else if (!hidden && at == kNoArrow) {
			uobj::write(static_cast<uint8_t*>(o) + off, &igArrowMax_, sizeof igArrowMax_);
		}
	}
}

void RLCareerCore::ingameUnload() {
	igMask_.release();  // also the car editor's stage uses it
	if (cardHidden_) hubMatchCard(false);
	if (!igWant_) return;
	igWant_ = false;
	showIngame(false);
	igView_.stop();
}

/** the menu is in front: the controller's buttons are its own, else Options opens the game's pause menu behind it */
void RLCareerCore::ingameTakeKey(void* params) {
	if (!igOn_ || !params) return;
	// HandleKeyPress(int ControllerId, name Key, byte EventType, float AmountDepressed, bool bGamepad)
	unsigned char* p = static_cast<unsigned char*>(params);
	if (!(*reinterpret_cast<const uint32_t*>(p + 20) & 1)) return;
	if (p[12] == 1) return;  // let go: the game must hear it when it was pressed before the menu came
	std::memset(p + 4, 0, 8);  // the name "None": no key
}

/** a knock in the hands (an Xbox controller; the hub shakes the others itself); never longer than a second */
void RLCareerCore::ingameRumble(float big, float small, int ms) {
	const auto motor = [](float v) { return static_cast<WORD>(std::max(0.f, std::min(1.f, v)) * 65535.f); };
	pads::rumble(igRumblePad_.load(), ms > 0 ? motor(big) : 0, ms > 0 ? motor(small) : 0);
	igRumbleTill_ = ms > 0 ? nowMs() + std::min(ms, 1000) : 0;
}

void RLCareerCore::ingameInput() {
	ImGuiIO& io = ImGui::GetIO();
	const float W = std::max(1.f, io.DisplaySize.x), H = std::max(1.f, io.DisplaySize.y);
	char b[160];
	if (igSettle_.exchange(false)) {
		for (int k = 0; k < 256; k++) igKeys_[k] = io.KeysDown[k];
		for (int i = 0; i < 3; i++) igMouse_[i] = io.MouseDown[i];
		igPadHeld_ = true;
		igPadMode_ = -1;
	}
	const int size = static_cast<int>(W) * 10000 + static_cast<int>(H);
	const int64_t now = nowMs();
	if (size != igSize_ || now - igSizeAt_ > 3000) {  // again now and then: the hub may have come later
		igSize_ = size;
		igSizeAt_ = now;
		if (igPadMode_ == 2) igPadMode_ = -1;
		std::snprintf(b, sizeof b, "{\"t\":\"size\",\"w\":%d,\"h\":%d}", static_cast<int>(W), static_cast<int>(H));
		igView_.send(b);
	}
	// places as a share of the screen: the page may be drawn smaller
	const float mx = io.MousePos.x / W, my = io.MousePos.y / H;
	const bool inside = mx >= 0 && my >= 0 && mx <= 1 && my <= 1;
	if (inside && (mx != igMx_ || my != igMy_)) {
		igMx_ = mx, igMy_ = my;
		std::snprintf(b, sizeof b, "{\"t\":\"move\",\"x\":%.5f,\"y\":%.5f}", mx, my);
		igView_.send(b);
	}
	for (int i = 0; i < 3; i++) {
		if (io.MouseDown[i] == igMouse_[i] || (!inside && io.MouseDown[i])) continue;
		igMouse_[i] = io.MouseDown[i];
		std::snprintf(b, sizeof b, "{\"t\":\"button\",\"b\":%d,\"down\":%s,\"n\":%d,\"x\":%.5f,\"y\":%.5f}", i, igMouse_[i] ? "true" : "false",
		              ImGui::IsMouseDoubleClicked(i) ? 2 : 1, mx, my);
		igView_.send(b);
	}
	if (io.MouseWheel != 0.f) {
		std::snprintf(b, sizeof b, "{\"t\":\"wheel\",\"d\":%.2f,\"x\":%.5f,\"y\":%.5f}", io.MouseWheel, mx, my);
		igView_.send(b);
	}
	for (int k = 8; k < 256; k++) {
		const bool down = io.KeysDown[k];
		if (down == igKeys_[k]) continue;
		igKeys_[k] = down;
		std::snprintf(b, sizeof b, "{\"t\":\"key\",\"k\":%d,\"down\":%s,\"shift\":%s,\"ctrl\":%s}", k, down ? "true" : "false", io.KeyShift ? "true" : "false",
		              io.KeyCtrl ? "true" : "false");
		igView_.send(b);
	}
	for (ImWchar ch : io.InputQueueCharacters) {
		if (ch < 32 || ch == 127) continue;
		std::snprintf(b, sizeof b, "{\"t\":\"char\",\"c\":%d}", static_cast<int>(ch));
		igView_.send(b);
	}
	// the controller as it is; the hub's own controller code does the rest
	DWORD pid = 0;
	if (HWND fg = GetForegroundWindow()) GetWindowThreadProcessId(fg, &pid);
	const bool front = pid == GetCurrentProcessId();
	igFront_ = front;
	perf::Scope padTime(perf::Pad);
	XINPUT_STATE xs{};
	bool found = false;
	if (front) {
		const pads::Now all = pads::read();
		if (!all.known) return;  // a moment after the start: not looked at yet
		const int at = all.first();
		found = at >= 0;
		if (found) xs = all.pad[at].state, igRumblePad_ = at;
	}
	if (igPadHeld_ && (!found || !xs.Gamepad.wButtons)) igPadHeld_ = false;
	if (igPadHeld_) return;
	// 1: an Xbox controller, read here; 2: none, the hub reads the others (PlayStation, Switch) itself; 0: not in front
	const int mode = found ? 1 : front ? 2 : 0;
	if (found && (igPadMode_ != 1 || xs.dwPacketNumber != igPadPacket_)) {
		const XINPUT_GAMEPAD& g = xs.Gamepad;
		std::snprintf(b, sizeof b, "{\"t\":\"pad\",\"b\":%u,\"lt\":%.2f,\"rt\":%.2f,\"a\":[%.3f,%.3f,%.3f,%.3f]}", g.wButtons, g.bLeftTrigger / 255.f, g.bRightTrigger / 255.f,
		              g.sThumbLX / 32768.f, -g.sThumbLY / 32768.f, g.sThumbRX / 32768.f, -g.sThumbRY / 32768.f);
		igView_.send(b);
	} else if (!found && mode != igPadMode_) {
		igView_.send(mode == 2 ? "{\"t\":\"pad\",\"own\":true}" : "{\"t\":\"pad\"}");
	}
	igPadMode_ = mode;
	igPadPacket_ = xs.dwPacketNumber;
}

void RLCareerCore::renderIngame() {
	igDrawn_++;
	if (igRumbleTill_ && nowMs() >= igRumbleTill_) ingameRumble(0.f, 0.f, 0);
	ImGuiIO& io = ImGui::GetIO();
	ImDrawList* dl = ImGui::GetBackgroundDrawList();
	const still::Stage::State how = showroom_ ? igStill_.draw(igStillWant_, igPicture_.have(io.DisplaySize)) : (igStill_.reset(), still::Stage::Live);
	igAway_ = showroom_ && igStill_.away();
	if (showroom_ && how == still::Stage::Held) {
		igPicture_.draw(dl, io.DisplaySize);
	} else if (showroom_) {
		renderStage();
		if (how == still::Stage::Take) igPicture_.take(dl, io.Fonts->TexID);
	} else {
		// an arena is loading (or the main menu is behind us): our own ground instead
		dl->AddRectFilled(ImVec2(0, 0), io.DisplaySize, IM_COL32(8, 11, 18, 255));
	}
	if (showroom_ && how == still::Stage::Live && igDip_ > .004f) dl->AddRectFilled(ImVec2(0, 0), io.DisplaySize, IM_COL32(8, 11, 18, static_cast<int>(igDip_ * 255.f)));
	{
		perf::Scope p(perf::Page);
		if (void* t = igView_.texture(io.Fonts->TexID)) {
			// Chromium's colours are multiplied by their alpha: the graphics card adds them as they are
			dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<ingame::View*>(c->UserCallbackData)->blend(true); }, &igView_);
			dl->AddImage(t, ImVec2(0, 0), io.DisplaySize);
			dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<ingame::View*>(c->UserCallbackData)->blend(false); }, &igView_);
		}
	}
	ingameInput();
}

}  // namespace rlcc
