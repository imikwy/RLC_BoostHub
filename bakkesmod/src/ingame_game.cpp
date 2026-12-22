// The hub inside Rocket League, the game's side: the scene behind it (free play, the player's own car on a lit
// platform, a camera that does not move), Rocket League's own interface off, the hub's page over it (ingame.h).
//
// The core's command "ingame": { on, map, scene } switches it; { stats: true } logs how fluent it is.
#include "imgui.h"

#include "plugin.h"

#include <cmath>
#include <cstdio>

#include <windows.h>
#include <Xinput.h>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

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
			std::snprintf(m, sizeof m, "ingame: mouse %.0f %.0f, drawn by ImGui %d, car z %.2f", io.MousePos.x, io.MousePos.y, io.MouseDrawCursor ? 1 : 0, igCarZ_.load());
			logLine(m);
		}
		std::snprintf(b, sizeof b, "ingame: %.1f s, %.0f game fps, %u pictures (%.1f/s), %.1f MB/s, late %.1f ms (worst %.1f), upload %.2f ms", took / 1000.0,
		              drawn * 1000.0 / took, s.frames, s.frames * 1000.0 / took, s.bytes / 1e6 * 1000.0 / took, s.frames ? s.lateMs / s.frames : 0.0, s.worstMs,
		              s.uploads ? s.uploadMs / s.uploads : 0.0);
		logLine(b);
		return;
	}
	if (c.has("frontAngle")) igAngle_ = static_cast<float>(c["frontAngle"].asNumber(45));
	if (c.has("elevation")) elev_ = stage::clampElevation(static_cast<float>(c["elevation"].asNumber(11)));
	if (c.has("zoom")) zoom_ = stage::clampZoom(static_cast<float>(c["zoom"].asNumber(1)));
	if (c.has("carX")) igCarX_ = static_cast<float>(c["carX"].asNumber(0.2));
	if (c.has("carY")) igCarY_ = static_cast<float>(c["carY"].asNumber(0.1));
	if (c.has("yaw")) igYaw_ = static_cast<float>(c["yaw"].asNumber());
	if (c.has("tint")) igTint_ = static_cast<float>(c["tint"].asNumber());
	if (c.has("x")) igX_ = static_cast<float>(c["x"].asNumber());
	if (c.has("y")) igY_ = static_cast<float>(c["y"].asNumber());
	if (c.has("fov")) {
		igFov_ = std::max(30.f, std::min(100.f, static_cast<float>(c["fov"].asNumber(55))));
		tanHalf_ = 0.f;  // measured again
	}
	if (c.has("map")) igMap_ = c["map"].str();
	if (c.has("on")) {
		const bool on = c["on"].asBool();
		logLine(std::string("ingame: ") + (on ? "on" : "off") + ", arena " + igMap_);
		igOn_ = on;
		igScene_ = on;
		if (on) {
			igView_.start();
			rlInterface(false);
		} else {
			igView_.stop();
			setShowroom(false);
			rlInterface(true);
		}
	}
	if (igOn_ && c.has("map") && !igMap_.empty()) {
		bool plain = true;
		for (char ch : igMap_) plain = plain && (std::isalnum(static_cast<unsigned char>(ch)) || ch == '_');
		if (plain) gameWrapper->ExecuteUnrealCommand("start " + igMap_ + "?Game=TAGame.GameInfo_Tutorial_TA?GameTags=Freeplay");
	}
}

void RLCareerCore::ingameTick(int64_t now, bool ready) {
	if (!igOn_) return;
	if (ready && !showroom_) {
		spin_ = stage::kFrontAngle + igAngle_;  // the nose to the left, towards the camera
		igSceneAt_ = now;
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

void RLCareerCore::ingameUnload() {
	if (!igOn_) return;
	igOn_ = false;
	igScene_ = false;
	igView_.stop();
	rlInterface(true);
}

void RLCareerCore::ingameInput() {
	ImGuiIO& io = ImGui::GetIO();
	const float W = std::max(1.f, io.DisplaySize.x), H = std::max(1.f, io.DisplaySize.y);
	char b[160];
	const int size = static_cast<int>(W) * 10000 + static_cast<int>(H);
	const int64_t now = nowMs();
	if (size != igSize_ || now - igSizeAt_ > 3000) {  // again now and then: the hub may have come later
		igSize_ = size;
		igSizeAt_ = now;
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
	XINPUT_STATE xs{};
	bool found = false;
	for (DWORD i = 0; i < 4 && !found && pid == GetCurrentProcessId(); i++) {
		xs = XINPUT_STATE{};
		found = XInputGetState(i, &xs) == ERROR_SUCCESS;
	}
	if (found && (!igPadOn_ || xs.dwPacketNumber != igPadPacket_)) {
		const XINPUT_GAMEPAD& g = xs.Gamepad;
		std::snprintf(b, sizeof b, "{\"t\":\"pad\",\"b\":%u,\"lt\":%.2f,\"rt\":%.2f,\"a\":[%.3f,%.3f,%.3f,%.3f]}", g.wButtons, g.bLeftTrigger / 255.f, g.bRightTrigger / 255.f,
		              g.sThumbLX / 32768.f, -g.sThumbLY / 32768.f, g.sThumbRX / 32768.f, -g.sThumbRY / 32768.f);
		igView_.send(b);
	} else if (!found && igPadOn_) {
		igView_.send("{\"t\":\"pad\"}");
	}
	igPadOn_ = found;
	igPadPacket_ = xs.dwPacketNumber;
}

void RLCareerCore::renderIngame() {
	igDrawn_++;
	ImGuiIO& io = ImGui::GetIO();
	ImDrawList* dl = ImGui::GetBackgroundDrawList();
	if (showroom_) {
		renderStage();
	} else {
		// an arena is loading (or the main menu is behind us): our own ground instead
		dl->AddRectFilled(ImVec2(0, 0), io.DisplaySize, IM_COL32(8, 11, 18, 255));
	}
	if (void* t = igView_.texture(io.Fonts->TexID)) dl->AddImage(t, ImVec2(0, 0), io.DisplaySize);
	ingameInput();
}

}  // namespace rlcc
