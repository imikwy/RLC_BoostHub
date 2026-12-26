// Our menu in game: the drawing, one function for the plugin and the preview tool (gamemenu_draw.cpp).
#pragma once

#include "imgui.h"

#include <cstdint>
#include <vector>

#include "gamemenu.h"

namespace rlcc {
namespace gamemenu {

struct Fonts {
	ImFont* black = nullptr;   // the score and the labels (Segoe UI Black)
	ImFont* italic = nullptr;  // the big score (Segoe UI Black Italic)
	ImFont* body = nullptr;    // text (Segoe UI)
	ImFont* light = nullptr;   // small text (Segoe UI Semibold)
	ImFont* semi = nullptr;    // titles and rows (Segoe UI Semibold, big enough for 34 px)
	ImFont* hero = nullptr;    // the end screen's big title and the score (Segoe UI Black Italic, 92 px)
};

struct DrawIn {
	const State* st = nullptr;
	const Profile* profile = nullptr;
	const Snap* snap = nullptr;
	const Next* next = nullptr;
	bool de = true;
	int64_t now = 0;
	float W = 1920.f, H = 1080.f;  // the screen
	float anim = 1.f;              // 0..1 as the menu fades in
	float dt = 0.016f;             // the frame's seconds (the focus bar glides)
	float* focusY = nullptr;       // where the focus bar is (kept between frames)
	Fonts fonts;
    bool aero = false, hidden = false, sideOpen = false;
    void* nexus = nullptr;
    ImFont *design = nullptr, *mono = nullptr, *display = nullptr;
    void *avatar = nullptr, *arena = nullptr;
    std::vector<void*> logos;
	ImVec2 mouse = ImVec2(-1.f, -1.f);
	bool mouseMoved = false, click = false;
	std::string forfeitKeys;       // the player's keys to give up ("Square (X) or F"), "" = not in this menu
};

struct DrawOut {
	std::vector<Action> clicked;  // actions clicked with the mouse
	int hoverFocus = -1;          // the action under the moving mouse
	bool overForfeit = false;     // the mouse is on the pause's forfeit (and it is possible): held there gives up
	int clickedPage = -1;         // a page tab clicked
	bool showHover = false, toggleDesign = false, toggleHide = false, toggleSide = false;
	bool back = false;            // the pause's stats view clicked: back to the rows
	int clickedPlayer = -1;       // a player chip of the end screen clicked
};

void draw(ImDrawList* dl, const DrawIn& in, DrawOut& out);

}  // namespace gamemenu
}  // namespace rlcc
