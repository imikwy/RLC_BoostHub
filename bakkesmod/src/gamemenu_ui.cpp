// Our menu in game, the drawing and the controller (render thread, under mx_). gamemenu.h has the rules,
// gamemenu_game.cpp the game's side.
//
// The look is gamemenu_draw.cpp's. Controller: up / down the actions, A picks (Forfeit: hold), B / Start resume (in
// the pause's stats view B goes back to the rows), LB / RB the end screen's pages, LT / RT its player. The buttons
// come through Rocket League (its menus' input, so every controller it knows works, PlayStation ones too), XInput
// only where they do not. Keyboard: arrow keys, Enter, Escape, Q / E. Mouse: hover and click (Forfeit: hold). The
// player's own forfeit keys (keys.h) give up from every row of the pause.

#include <windows.h>
#include <Xinput.h>

#include "imgui.h"

#include "plugin.h"
#include "fonts.h"
#include "pads.h"
#include "bakkesmod/wrappers/includes.h"
#include "bakkesmod/wrappers/GuiManagerWrapper.h"
#include "gamemenu_draw.h"
#include "ui_kit.h"


#include <algorithm>
#include <cmath>
#include <cstdio>
#include <filesystem>

namespace fs = std::filesystem;

namespace rlcc {

using namespace ui;


// ------------------------------------------------------------------ input (render thread, under mx_)

void RLCareerCore::gameMenuInput() {
	using namespace gamemenu;
	if (!takesInput(gms_)) {
		gmPad_ = GmPad{};
		gmBtns_.clear();
		return;
	}
	const int64_t now = nowMs();
	const bool behind = gmSnap_.score[1 - gmSnap_.myTeam] > gmSnap_.score[gmSnap_.myTeam];
	const auto list = items(gms_.ctx, gm_, behind, gms_.searching);

	// the controller through Rocket League (every controller it knows: PlayStation too), gathered by the game
	// thread's FilterButtonInput hook; the presses right after opening are the ones that opened it
	bool tapped[12] = {};
	int stickStep = 0;
	{
		std::vector<std::pair<Btn, uint8_t>> got;
		got.swap(gmBtns_);
		const bool fresh = now - gms_.at < kFreshMs;
		for (auto& e : got) {
			const bool stick = (e.second & 0x80) != 0;
			const uint8_t ev = static_cast<uint8_t>(e.second & 0x7f);
			gmGameButtons_ = true;
			if (stick) gmGameStick_ = true;
			if (e.first == Btn::A) gmPad_.aHeld = ev != kReleased;
			if (fresh || ev == kReleased) continue;
			if (ev == kRepeat && e.first != Btn::Up && e.first != Btn::Down) continue;
			if (e.first == Btn::Up) stickStep = -1;
			else if (e.first == Btn::Down) stickStep = 1;
			else tapped[static_cast<int>(e.first)] = true;
		}
		if (fresh) gmPad_.aHeld = false;
	}

	// XInput: an Xbox controller where Rocket League's buttons do not come (and the stick where they do not)
	const pads::Now all = pads::read();
	const bool found = all.first() >= 0;
	const XINPUT_STATE xs = found ? all.pad[all.first()].state : XINPUT_STATE{};
	gmPad_.prev = gmPad_.buttons;
	gmPad_.buttons = found && !gmGameButtons_ ? xs.Gamepad.wButtons : 0;
	const float ly = found && !gmGameStick_ ? xs.Gamepad.sThumbLY / 32767.f : 0.f;
	// the first frame takes what is held already (the Start that opened the pause is no "resume")
	if (now - gms_.at < kFreshMs) gmPad_.prev = gmPad_.buttons;
	auto pressedX = [&](WORD b) { return (gmPad_.buttons & b) && !(gmPad_.prev & b); };
	auto pressed = [&](Btn b, WORD x) { return tapped[static_cast<int>(b)] || pressedX(x); };
	auto key = [&](ImGuiKey_ k) { return ImGui::IsKeyPressed(ImGui::GetKeyIndex(k), false); };

	// Escape as the keyboard has it, not only as ImGui saw it: it gets the press that opened the pause a moment later
	const bool esc = escape(gms_, rlInFront() && (GetAsyncKeyState(VK_ESCAPE) & 0x8000), key(ImGuiKey_Escape), now);

	// the pause's stats view: B, A or Escape back to the rows; nothing else
	if (gms_.ctx == Context::Pause && gms_.stats) {
		if (pressed(Btn::B, XINPUT_GAMEPAD_B) || pressed(Btn::A, XINPUT_GAMEPAD_A) || esc || key(ImGuiKey_Enter)) gms_.stats = false;
		if (pressed(Btn::Start, XINPUT_GAMEPAD_START)) gmQueue_.push_back(Action::Resume);
		return;
	}

	int dir = 0;
	if ((gmPad_.buttons & XINPUT_GAMEPAD_DPAD_UP) || ly > 0.6f) dir = -1;
	else if ((gmPad_.buttons & XINPUT_GAMEPAD_DPAD_DOWN) || ly < -0.6f) dir = 1;
	int step = 0;
	if (dir && dir != gmPad_.lastDir) step = dir, gmPad_.repeatAt = now + 380;
	else if (dir && now >= gmPad_.repeatAt) step = dir, gmPad_.repeatAt = now + 120;
	gmPad_.lastDir = dir;
	if (stickStep) step = stickStep;  // Rocket League repeats a held direction itself
	if (key(ImGuiKey_UpArrow)) step = -1;
	if (key(ImGuiKey_DownArrow)) step = 1;
	if (step) move(gms_, list, step);

	// the pages (result, stats, analysis, highlights) are the end screen's; the pause is one small box
	if (gms_.ctx == Context::Post && (pressed(Btn::LB, XINPUT_GAMEPAD_LEFT_SHOULDER) || ImGui::IsKeyPressed('Q', false))) page(gms_, -1);
	if (gms_.ctx == Context::Post && (pressed(Btn::RB, XINPUT_GAMEPAD_RIGHT_SHOULDER) || ImGui::IsKeyPressed('E', false))) page(gms_, 1);
	// the player of the per-player pages: LT / RT, left / right on the D-pad, the arrow keys
	if (gms_.ctx == Context::Post) {
		const bool lt = found && !gmGameButtons_ && xs.Gamepad.bLeftTrigger > 120, rt = found && !gmGameButtons_ && xs.Gamepad.bRightTrigger > 120;
		int pdir = 0;
		if ((lt && !gmPad_.lt) || tapped[static_cast<int>(Btn::LT)]) pdir = -1;
		if ((rt && !gmPad_.rt) || tapped[static_cast<int>(Btn::RT)]) pdir = 1;
		gmPad_.lt = lt, gmPad_.rt = rt;
		if (key(ImGuiKey_LeftArrow) || pressed(Btn::Left, XINPUT_GAMEPAD_DPAD_LEFT)) pdir = -1;
		if (key(ImGuiKey_RightArrow) || pressed(Btn::Right, XINPUT_GAMEPAD_DPAD_RIGHT)) pdir = 1;
		if (pdir) {
			int me = -1;
			for (size_t i = 0; i < gmSnap_.players.size(); i++)
				if (gmSnap_.players[i].me) me = static_cast<int>(i);
			pickPlayer(gms_, static_cast<int>(gmSnap_.players.size()), me, pdir);
		}
	}

	// the player's forfeit key, or the mouse held on the forfeit: that row, held
	bool forfeitHold = false;
	if (gms_.ctx == Context::Pause && (gmForfeitKey_ || gmForfeitMouse_))
		for (size_t i = 0; i < list.size(); i++)
			if (list[i].action == Action::Forfeit && list[i].enabled) gms_.focus = static_cast<int>(i), forfeitHold = true;

	const Action a = pick(gms_, list);
	const bool aPressed = pressed(Btn::A, XINPUT_GAMEPAD_A) || key(ImGuiKey_Enter);
	const bool aDown = forfeitHold || (gmPad_.buttons & XINPUT_GAMEPAD_A) || gmPad_.aHeld || ImGui::IsKeyDown(ImGui::GetKeyIndex(ImGuiKey_Enter));
	if (a != Action::Forfeit) gms_.holdSince = 0;
	if (a == Action::Forfeit) {
		// giving up is held, never a tap
		if (aDown && !gms_.holdSince) gms_.holdSince = now;
		if (!aDown) gms_.holdSince = 0;
		if (gms_.holdSince && now - gms_.holdSince >= kForfeitHoldMs) {
			gms_.holdSince = 0;
			gmQueue_.push_back(Action::Forfeit);
		}
	} else if (aPressed && a == Action::Stats) {
		gms_.stats = true;  // shown in the box at once, nothing for the game to do
	} else if (aPressed && a != Action::Cancel) {
		if (a == Action::Resume) gmResumeKeyed_ = false;  // A / Enter: Rocket League does not resume by itself
		gmQueue_.push_back(a);
	}
	if (gms_.ctx == Context::Pause && (pressed(Btn::B, XINPUT_GAMEPAD_B) || pressed(Btn::Start, XINPUT_GAMEPAD_START) || esc)) {
		gmResumeKeyed_ = true;  // Rocket League got the same key: it resumes its own pause itself
		gmQueue_.push_back(Action::Resume);
	}
}

// ------------------------------------------------------------------ fonts (render thread)

void RLCareerCore::loadMenuFonts(float s) {
	GuiManagerWrapper gui = gameWrapper->GetGUIManager();
	if (!gui.memory_address) return;
	const char* names[3] = {"rlcc_menu_semi", "rlcc_menu_body", "rlcc_menu_hero"};
	if (menuFontsQueued_) {
		for (int i = 0; i < 3; i++)
			if (!menuFont_[i]) menuFont_[i] = gui.GetFont(names[i]);
		return;
	}
	menuFontsQueued_ = true;
	// the same Windows fonts the notices and the scoreboard copy next to our data (loadFonts, loadBoardFonts), at the
	// sizes the menu draws them, so the big titles stay sharp
	fs::path dir = box_.dir() / L"fonts";
	std::error_code ec;
	static const ImWchar* const ranges = keepRanges({0x0020, 0x00FF, 0x0100, 0x017F, 0x2010, 0x205E});
	const wchar_t* files[3] = {L"seguisb.ttf", L"segoeui.ttf", L"seguibli.ttf"};
	const char* paths[3] = {"../rlcareercore/fonts/seguisb.ttf", "../rlcareercore/fonts/segoeui.ttf", "../rlcareercore/fonts/seguibli.ttf"};
	const float px[3] = {34.f, 22.f, 92.f};
	for (int i = 0; i < 3; i++) {
		if (!fs::exists(dir / files[i], ec)) continue;
		auto [r, f] = gui.LoadFont(names[i], paths[i], static_cast<int>(std::round(px[i] * s)), nullptr, ranges);
		if (r == 2) menuFont_[i] = f;
	}
}

// ------------------------------------------------------------------ drawing (render thread, under mx_)

void RLCareerCore::renderGameMenu() {
	using namespace gamemenu;
	ImGuiIO& io = ImGui::GetIO();
	// Rocket League's menu taken away: its mouse pointer may go with it, ours is drawn while our menu is alone
	const bool cursor = takesInput(gms_) && gms_.own;
	if (cursor != gmCursor_) {
		io.MouseDrawCursor = cursor;
		gmCursor_ = cursor;
	}
	if (!visible(gms_)) {
		gmShowHover_ = false;
		gmSideOpen_ = false;
		gmForfeitMouse_ = false;
        gmAnim_ = 0.f, gmFocusY_ = -1.f;
		return;
	}
	gameMenuInput();
	if (!visible(gms_)) return;
	if (io.DisplaySize.x <= 0.f || io.DisplaySize.y <= 0.f) return;
	const float W = io.DisplaySize.x, H = io.DisplaySize.y, s = H / 1080.f;
	const bool de = lang_de();
	const int64_t now = nowMs();
	gmAnim_ = std::min(1.f, (now - gms_.at) / 220.f);
	ImDrawList* dl = ImGui::GetForegroundDrawList();
	loadBoardFonts(s);
	loadMenuFonts(s);
	ImFont* fBlack = boardFont_[1] ? boardFont_[1] : fontBig_;
	ImFont* fItalic = boardFont_[0] ? boardFont_[0] : fBlack;
	ImFont* fBody = fontBody_ ? fontBody_ : ImGui::GetFont();
	ImFont* fSmall = fontSmall_ ? fontSmall_ : fBody;

	gamemenu::DrawIn in;
	in.st = &gms_;
	in.profile = &gm_;
	in.snap = &gmSnap_;
	gamemenu::Next nx;
	nx.stage = nm_.stage == nextmatch::Stage::Offer ? 1 : nm_.stage == nextmatch::Stage::Asked ? 2 : nm_.stage == nextmatch::Stage::Search ? 3 : nm_.stage == nextmatch::Stage::Found ? 4 : nm_.stage == nextmatch::Stage::Wait ? 5 : 0;
	nx.head = nm_.head, nx.sub = nm_.sub, nx.since = nmAt_, nx.waitMs = nm_.waitMs;
	in.next = &nx;
	in.de = de;
	in.now = now;
	in.W = W, in.H = H;
	in.anim = gmAnim_;
	in.dt = io.DeltaTime;
	in.focusY = &gmFocusY_;
	// every font has a fallback: a font that did not load (seen after a plugin reload) measured text as null and
	// closed Rocket League on the end screen (ImFont::CalcTextSizeA from ellipsize)
	in.fonts = {fBlack ? fBlack : fBody, fItalic ? fItalic : fBody, menuFont_[1] ? menuFont_[1] : fBody, fSmall, menuFont_[0] ? menuFont_[0] : fBody, menuFont_[2] ? menuFont_[2] : fBody};
	if (gm_.kind == "ranked" && gms_.ctx == Context::Post && !gm_.report.people.empty()) {
        auto gui = gameWrapper->GetGUIManager();
        if (gui.memory_address) {
            static const char* names[] = {"space-grotesk", "manrope", "unbounded", "ibm-plex-mono"};
            static const ImWchar* const ranges = keepRanges({0x0020,0x00ff,0x2010,0x205e});
            for (int i=0; i<4; ++i) {
                std::string key = std::string("bh-") + names[i];
                if (!gmDesignQueued_) {
                    std::string path = "../rlcareercore/board/" + key + ".ttf";
                    auto [result, font] = gui.LoadFont(key.c_str(), path.c_str(), i==2 ? 68 : i==3 ? 22 : 42, nullptr, ranges);
                    if (result == 2) gmDesignFonts_[i] = font;
                } else if (!gmDesignFonts_[i]) gmDesignFonts_[i] = gui.GetFont(key.c_str());
            }
            gmDesignQueued_ = true;
        }
        in.aero = false;
        in.design = gmDesignFonts_[0];
        in.display = gmDesignFonts_[0];
        in.mono = gmDesignFonts_[3];
        in.avatar = boardLogo(gm_.report.avatar);
        in.nexus = boardLogo("bh-nexus-v2.png");
        in.hidden = gms_.hidden;
        in.sideOpen = gmSideOpen_;
        for (auto& p : gm_.report.people) in.logos.push_back(boardLogo(p.logo));
    }
    in.mouse = io.MousePos;
	in.mouseMoved = io.MouseDelta.x != 0.f || io.MouseDelta.y != 0.f;
	in.click = (ImGui::IsMouseClicked(0) || gmGameClick_) && now - gms_.at >= kFreshMs;  // or the click Rocket League gave its menus
	if (gms_.ctx == Context::Pause && !pauseUses(keys_.pad[keys::Forfeit]) && !pauseUses(keys_.kb[keys::Forfeit])) in.forfeitKeys = keys::label(keys_, keys::Forfeit, de);
	gmGameClick_ = false;
	gamemenu::DrawOut out;
	gamemenu::draw(dl, in, out);
	gmShowHover_ = out.showHover;
	// the mouse on the forfeit: pressed there and still down (ImGui does not always get the button, Windows knows it)
	const int left = GetSystemMetrics(SM_SWAPBUTTON) ? VK_RBUTTON : VK_LBUTTON;
	if (in.click && out.overForfeit) gmForfeitMouse_ = true;
	if (!out.overForfeit || !(GetAsyncKeyState(left) & 0x8000)) gmForfeitMouse_ = false;
	if (out.toggleHide && in.now - gmHideAt_ >= 300) {
		gms_.hidden = !gms_.hidden;
		gms_.holdSince = 0;
		gmBtns_.clear();
		gmPad_ = GmPad{};
		gmShowHover_ = false;
		if (!gms_.hidden) gms_.at = in.now;
		gmHideAt_ = in.now;
	}
	if (out.toggleSide && in.now - gmSideAt_ >= 300) {
		gmSideOpen_ = !gmSideOpen_;
		gmSideAt_ = in.now;
	}
	if (out.hoverFocus >= 0) gms_.focus = out.hoverFocus;
	if (out.clickedPage >= 0) gms_.page = static_cast<gamemenu::Page>(out.clickedPage);
	if (out.back) gms_.stats = false;
	if (out.clickedPlayer >= 0) gms_.who = out.clickedPlayer;
	for (auto a2 : out.clicked) {
		if (a2 == Action::Stats) gms_.stats = true;
		else {
			if (a2 == Action::Resume) gmResumeKeyed_ = false;  // a click: Rocket League does not resume by itself
			gmQueue_.push_back(a2);
		}
	}
}

}  // namespace rlcc
