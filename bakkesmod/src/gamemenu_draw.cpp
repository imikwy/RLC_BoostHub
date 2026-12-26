// Our menu in game: the drawing (gamemenu.h). One function for the plugin (gamemenu_ui.cpp, over Rocket League)
// and the preview tool (tools/menu_preview.cpp, the same pictures without the game).
//
// One look for both screens: dark glass panels with a thin light edge, gold light on the corners and on what is in
// focus, the teams' own colours for the teams, a clean semibold type with a small grey line under each title.
//   The pause: one glass box in the middle, where Rocket League's own pause box is: it covers that box and nothing
//   else, the match stays in sight around it. Its rows have an icon, a title and a line under it; "Match stats"
//   shows the scoreboard in the same box.
//   After the match: the match dims, the big italic "FULL TIME" and the actions on the left, the user's card at the
//   bottom; on the right a panel with the score on top, four tabs (Result, Stats, Analysis, Highlights), the cards of
//   the page, the user's numbers as tiles, and the page dots.
// Everything is sized from the screen's height (1080p as the base), centred on wider screens, and fades in.

#include "gamemenu_draw.h"

#include "board.h"
#include "next_match.h"
#include "report.h"
#include "ui_kit.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstdio>

namespace rlcc {
namespace gamemenu {

using namespace ui;

namespace {

constexpr float kPi = 3.14159265f;

ImU32 col(uint32_t hex, float a) { return rgb(hex, std::max(0.f, std::min(1.f, a))); }

uint32_t mixHex(uint32_t x, uint32_t y, float f) {
	f = std::max(0.f, std::min(1.f, f));
	auto ch = [&](int sh) { return static_cast<uint32_t>(std::lround(((x >> sh) & 0xff) * (1.f - f) + ((y >> sh) & 0xff) * f)) << sh; };
	return ch(16) | ch(8) | ch(0);
}
uint32_t lighten(uint32_t c, float f) { return mixHex(c, 0xffffff, f); }
uint32_t darken(uint32_t c, float f) { return mixHex(c, 0x000000, f); }

ImVec2 V(float x, float y) { return ImVec2(x, y); }
ImVec2 lerp(ImVec2 a, ImVec2 b, float t) { return ImVec2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t); }

float textW(ImFont* f, float px, const std::string& s) { return f && !s.empty() ? f->CalcTextSizeA(px, FLT_MAX, 0.f, s.c_str()).x : 0.f; }
void text(ImDrawList* dl, ImFont* f, float px, ImVec2 p, ImU32 c, const std::string& s) {
	if (f && !s.empty()) dl->AddText(f, px, p, c, s.c_str());
}
void textC(ImDrawList* dl, ImFont* f, float px, float cx, float y, ImU32 c, const std::string& s) { text(dl, f, px, V(cx - textW(f, px, s) * 0.5f, y), c, s); }
void textR(ImDrawList* dl, ImFont* f, float px, float rx, float y, ImU32 c, const std::string& s) { text(dl, f, px, V(rx - textW(f, px, s), y), c, s); }

/** text with a colour running from top to bottom (the big titles): drawn in bands, each clipped */
void gradText(ImDrawList* dl, ImFont* f, float px, ImVec2 p, uint32_t top, uint32_t bottom, float a, const std::string& s) {
	const int bands = 8;
	const float y0 = p.y + px * 0.22f, y1 = p.y + px * 1.08f;
	for (int i = 0; i < bands; i++) {
		const float from = i == 0 ? -1e5f : y0 + (y1 - y0) * i / bands;
		const float to = i == bands - 1 ? 1e5f : y0 + (y1 - y0) * (i + 1) / bands;
		dl->PushClipRect(V(-1e5f, from), V(1e5f, to), true);
		text(dl, f, px, p, col(mixHex(top, bottom, (i + 0.5f) / bands), a), s);
		dl->PopClipRect();
	}
}

std::string numText(int v) {
	char b[16];
	std::snprintf(b, sizeof b, "%d", v);
	return b;
}
std::string clockText(int secs) {
	char b[16];
	std::snprintf(b, sizeof b, "%d:%02d", std::max(0, secs) / 60, std::max(0, secs) % 60);
	return b;
}
/** 4.82 as "4,82" in German */
std::string decimal(float v, int places, bool de) {
	char b[24];
	std::snprintf(b, sizeof b, "%.*f", places, v);
	std::string s = b;
	if (de)
		for (char& c : s)
			if (c == '.') c = ',';
	return s;
}
/** 1240 as "1.240" in German, "1,240" in English */
std::string thousands(int v, bool de) {
	std::string s = numText(v), out;
	int n = 0;
	for (int i = static_cast<int>(s.size()) - 1; i >= 0; i--) {
		out.insert(out.begin(), s[static_cast<size_t>(i)]);
		if (++n % 3 == 0 && i > 0 && s[static_cast<size_t>(i - 1)] != '-') out.insert(out.begin(), de ? '.' : ',');
	}
	return out;
}

// ------------------------------------------------------------------ surfaces

/** a line of light: bright in the middle, fading to both ends, a soft glow around it */
void streak(ImDrawList* dl, ImVec2 a, ImVec2 b, uint32_t hex, float w, float alpha) {
	const int n = 20;
	for (int i = 0; i < n; i++) {
		const float t0 = static_cast<float>(i) / n, t1 = static_cast<float>(i + 1) / n;
		const float k = std::sin(kPi * (t0 + t1) * 0.5f);
		const ImVec2 p0 = lerp(a, b, t0), p1 = lerp(a, b, t1);
		dl->AddLine(p0, p1, col(hex, alpha * 0.16f * k), w * 6.f);
		dl->AddLine(p0, p1, col(hex, alpha * 0.95f * k * k), w);
	}
}

/** a glass panel: a soft shadow, the dark glass, a lighter top, a thin light edge */
void glass(ImDrawList* dl, ImVec2 p0, ImVec2 p1, float r, float s, float a, float fill = 0.9f) {
	for (int i = 3; i >= 1; i--) {
		const float g = i * 7.f * s;
		dl->AddRectFilled(V(p0.x - g * 0.4f, p0.y + g * 0.3f), V(p1.x + g * 0.4f, p1.y + g), col(0x000000, 0.10f * a), r + g);
	}
	dl->AddRectFilled(p0, p1, col(0x0b0e13, fill * a), r);
	const float band = std::min(140.f * s, (p1.y - p0.y) * 0.4f);
	dl->AddRectFilledMultiColor(V(p0.x + r * 0.7f, p0.y + 1.f), V(p1.x - r * 0.7f, p0.y + band), col(0xffffff, 0.045f * a), col(0xffffff, 0.045f * a), col(0xffffff, 0.f), col(0xffffff, 0.f));
	dl->AddRect(p0, p1, col(0xffffff, 0.11f * a), r, ImDrawCornerFlags_All, 1.2f * s);
}

/** the gold light on a panel's corners (top right, bottom right), as on the reference screens */
void cornerLight(ImDrawList* dl, ImVec2 p0, ImVec2 p1, float s, float a) {
	const float x1 = p1.x, y0 = p0.y, y1 = p1.y;
	streak(dl, V(x1 - 300.f * s, y0), V(x1 - 24.f * s, y0), kGold, 1.6f * s, 0.9f * a);
	streak(dl, V(x1 - 150.f * s, y0 + 118.f * s), V(x1 - 52.f * s, y0 + 1.f * s), kGold, 1.4f * s, 0.75f * a);
	streak(dl, V(x1 - 1.f * s, y0 + 20.f * s), V(x1 - 1.f * s, y0 + 150.f * s), kGold, 1.2f * s, 0.45f * a);
	streak(dl, V(x1 - 1.f * s, y1 - 170.f * s), V(x1 - 1.f * s, y1 - 22.f * s), kGold, 1.4f * s, 0.8f * a);
	streak(dl, V(x1 - 175.f * s, y1 - 1.f * s), V(x1 - 40.f * s, y1 - 1.f * s), kGold, 1.4f * s, 0.7f * a);
	streak(dl, V(x1 - 140.f * s, y1 - 2.f * s), V(x1 - 46.f * s, y1 - 92.f * s), kGold, 1.3f * s, 0.6f * a);
}

/** a row in focus: gold edge with a glow, a warm glass under it */
void goldRow(ImDrawList* dl, ImVec2 p0, ImVec2 p1, float r, float s, float a) {
	for (int i = 1; i <= 4; i++) {
		const float g = i * 2.4f * s;
		dl->AddRect(V(p0.x - g, p0.y - g), V(p1.x + g, p1.y + g), col(kGold, 0.10f * a / i), r + g, ImDrawCornerFlags_All, 2.4f * s);
	}
	dl->AddRectFilled(p0, p1, col(0x261f10, 0.92f * a), r);
	dl->AddRectFilledMultiColor(V(p0.x + r, p0.y + 1.f), V(p1.x - r, p1.y - 1.f), col(kGold, 0.13f * a), col(kGold, 0.02f * a), col(kGold, 0.02f * a), col(kGold, 0.09f * a));
	dl->AddRect(p0, p1, col(kGold, a), r, ImDrawCornerFlags_All, 1.8f * s);
	streak(dl, V(p0.x + 40.f * s, p0.y), V(p1.x - 60.f * s, p0.y), kGold2, 1.2f * s, 0.7f * a);
}
/** a row not in focus: a faint glass */
void plainRow(ImDrawList* dl, ImVec2 p0, ImVec2 p1, float r, float s, float a) {
	dl->AddRectFilled(p0, p1, col(0xffffff, 0.035f * a), r);
	dl->AddRect(p0, p1, col(0xffffff, 0.07f * a), r, ImDrawCornerFlags_All, 1.f * s);
}

/** a quadrilateral (clockwise) */
void quad(ImDrawList* dl, ImVec2 a, ImVec2 b, ImVec2 c, ImVec2 d, ImU32 cl) {
	const ImVec2 pts[4] = {a, b, c, d};
	dl->AddConvexPolyFilled(pts, 4, cl);
}

/** a button glyph: a small round badge with its letter (A, B, LB ...) */
void glyph(ImDrawList* dl, ImFont* f, float px, ImVec2 p, const char* t, float a) {
	const float tw = textW(f, px * 0.7f, t);
	const float w = std::max(px * 1.3f, tw + px * 0.75f), h = px * 1.3f;
	dl->AddRectFilled(p, V(p.x + w, p.y + h), col(0xffffff, 0.12f * a), h * 0.5f);
	dl->AddRect(p, V(p.x + w, p.y + h), col(0xffffff, 0.25f * a), h * 0.5f, ImDrawCornerFlags_All, 1.f);
	text(dl, f, px * 0.7f, V(p.x + (w - tw) * 0.5f, p.y + h * 0.16f), col(kText, a), t);
}
float glyphW(ImFont* f, float px, const char* t) { return std::max(px * 1.3f, textW(f, px * 0.7f, t) + px * 0.75f); }

// ------------------------------------------------------------------ icons (drawn, sz = the icon's box)

enum class Icon { Play, Pause, Gear, Bars, Flag, Exit, Home, Next, Car, Gauge, Bolt, Air, Target, Heat, Trophy, Clock };

void icon(ImDrawList* dl, Icon k, ImVec2 c, float sz, ImU32 cl, float s) {
	const float u = sz;
	const float lw = std::max(1.5f, 0.085f * u);
	switch (k) {
	case Icon::Play: {
		const ImVec2 p[3] = {V(c.x - 0.28f * u, c.y - 0.38f * u), V(c.x + 0.38f * u, c.y), V(c.x - 0.28f * u, c.y + 0.38f * u)};
		dl->AddConvexPolyFilled(p, 3, cl);
		break;
	}
	case Icon::Pause:
		dl->AddRectFilled(V(c.x - 0.30f * u, c.y - 0.36f * u), V(c.x - 0.08f * u, c.y + 0.36f * u), cl, 0.05f * u);
		dl->AddRectFilled(V(c.x + 0.08f * u, c.y - 0.36f * u), V(c.x + 0.30f * u, c.y + 0.36f * u), cl, 0.05f * u);
		break;
	case Icon::Gear: {
		for (int i = 0; i < 8; i++) {
			const float an = i * kPi / 4.f, w = 0.12f * u;
			const float ca = std::cos(an), sa = std::sin(an);
			const float r0 = 0.26f * u, r1 = 0.44f * u;
			quad(dl, V(c.x + ca * r0 - sa * w, c.y + sa * r0 + ca * w), V(c.x + ca * r0 + sa * w, c.y + sa * r0 - ca * w), V(c.x + ca * r1 + sa * w * 0.8f, c.y + sa * r1 - ca * w * 0.8f),
			     V(c.x + ca * r1 - sa * w * 0.8f, c.y + sa * r1 + ca * w * 0.8f), cl);
		}
		dl->AddCircle(c, 0.25f * u, cl, 28, 0.17f * u);
		break;
	}
	case Icon::Bars:
		dl->AddRectFilled(V(c.x - 0.36f * u, c.y + 0.02f * u), V(c.x - 0.16f * u, c.y + 0.40f * u), cl, 0.03f * u);
		dl->AddRectFilled(V(c.x - 0.10f * u, c.y - 0.20f * u), V(c.x + 0.10f * u, c.y + 0.40f * u), cl, 0.03f * u);
		dl->AddRectFilled(V(c.x + 0.16f * u, c.y - 0.40f * u), V(c.x + 0.36f * u, c.y + 0.40f * u), cl, 0.03f * u);
		break;
	case Icon::Flag:
		dl->AddLine(V(c.x - 0.30f * u, c.y - 0.42f * u), V(c.x - 0.30f * u, c.y + 0.44f * u), cl, lw * 1.2f);
		quad(dl, V(c.x - 0.28f * u, c.y - 0.40f * u), V(c.x + 0.36f * u, c.y - 0.30f * u), V(c.x + 0.36f * u, c.y + 0.06f * u), V(c.x - 0.28f * u, c.y - 0.02f * u), cl);
		break;
	case Icon::Exit: {
		const ImVec2 br[4] = {V(c.x + 0.05f * u, c.y - 0.40f * u), V(c.x - 0.36f * u, c.y - 0.40f * u), V(c.x - 0.36f * u, c.y + 0.40f * u), V(c.x + 0.05f * u, c.y + 0.40f * u)};
		dl->AddPolyline(br, 4, cl, false, lw);
		dl->AddLine(V(c.x - 0.12f * u, c.y), V(c.x + 0.38f * u, c.y), cl, lw);
		dl->AddLine(V(c.x + 0.22f * u, c.y - 0.16f * u), V(c.x + 0.40f * u, c.y), cl, lw);
		dl->AddLine(V(c.x + 0.22f * u, c.y + 0.16f * u), V(c.x + 0.40f * u, c.y), cl, lw);
		break;
	}
	case Icon::Home: {
		const ImVec2 h[6] = {V(c.x - 0.30f * u, c.y + 0.38f * u), V(c.x - 0.30f * u, c.y - 0.04f * u), V(c.x, c.y - 0.36f * u), V(c.x + 0.30f * u, c.y - 0.04f * u), V(c.x + 0.30f * u, c.y + 0.38f * u), V(c.x - 0.30f * u, c.y + 0.38f * u)};
		dl->AddPolyline(h, 6, cl, false, lw);
		dl->AddRectFilled(V(c.x - 0.08f * u, c.y + 0.12f * u), V(c.x + 0.08f * u, c.y + 0.38f * u), cl);
		break;
	}
	case Icon::Next:
		dl->PathArcTo(c, 0.32f * u, kPi * 0.85f, kPi * 2.35f, 24);
		dl->PathStroke(cl, false, lw);
		{
			const float an = kPi * 2.35f;
			const ImVec2 e(c.x + std::cos(an) * 0.32f * u, c.y + std::sin(an) * 0.32f * u);
			const ImVec2 p[3] = {V(e.x - 0.16f * u, e.y - 0.06f * u), V(e.x + 0.12f * u, e.y - 0.14f * u), V(e.x + 0.02f * u, e.y + 0.16f * u)};
			dl->AddConvexPolyFilled(p, 3, cl);
		}
		break;
	case Icon::Car:
		dl->AddRectFilled(V(c.x - 0.44f * u, c.y - 0.06f * u), V(c.x + 0.44f * u, c.y + 0.20f * u), cl, 0.08f * u);
		quad(dl, V(c.x - 0.24f * u, c.y - 0.06f * u), V(c.x - 0.12f * u, c.y - 0.28f * u), V(c.x + 0.18f * u, c.y - 0.28f * u), V(c.x + 0.30f * u, c.y - 0.06f * u), cl);
		dl->AddCircleFilled(V(c.x - 0.25f * u, c.y + 0.22f * u), 0.12f * u, cl, 16);
		dl->AddCircleFilled(V(c.x + 0.25f * u, c.y + 0.22f * u), 0.12f * u, cl, 16);
		break;
	case Icon::Gauge:
		dl->PathArcTo(V(c.x, c.y + 0.12f * u), 0.40f * u, kPi * 0.95f, kPi * 2.05f, 24);
		dl->PathStroke(cl, false, lw * 1.2f);
		dl->AddLine(V(c.x, c.y + 0.12f * u), V(c.x + 0.22f * u, c.y - 0.14f * u), cl, lw * 1.3f);
		dl->AddCircleFilled(V(c.x, c.y + 0.12f * u), 0.07f * u, cl, 12);
		break;
	case Icon::Bolt:
		quad(dl, V(c.x + 0.08f * u, c.y - 0.44f * u), V(c.x + 0.10f * u, c.y - 0.04f * u), V(c.x - 0.04f * u, c.y + 0.06f * u), V(c.x - 0.30f * u, c.y + 0.04f * u), cl);
		quad(dl, V(c.x + 0.30f * u, c.y - 0.04f * u), V(c.x - 0.08f * u, c.y + 0.44f * u), V(c.x - 0.10f * u, c.y + 0.04f * u), V(c.x + 0.04f * u, c.y - 0.06f * u), cl);
		break;
	case Icon::Air:
		dl->AddBezierCurve(V(c.x - 0.42f * u, c.y + 0.36f * u), V(c.x - 0.30f * u, c.y - 0.40f * u), V(c.x + 0.20f * u, c.y - 0.40f * u), V(c.x + 0.38f * u, c.y + 0.10f * u), cl, lw, 20);
		{
			const ImVec2 p[3] = {V(c.x + 0.24f * u, c.y + 0.02f * u), V(c.x + 0.48f * u, c.y + 0.00f * u), V(c.x + 0.38f * u, c.y + 0.26f * u)};
			dl->AddConvexPolyFilled(p, 3, cl);
		}
		break;
	case Icon::Target:
		dl->AddCircle(c, 0.32f * u, cl, 28, lw);
		dl->AddCircleFilled(c, 0.08f * u, cl, 12);
		dl->AddLine(V(c.x, c.y - 0.46f * u), V(c.x, c.y - 0.20f * u), cl, lw);
		dl->AddLine(V(c.x, c.y + 0.20f * u), V(c.x, c.y + 0.46f * u), cl, lw);
		dl->AddLine(V(c.x - 0.46f * u, c.y), V(c.x - 0.20f * u, c.y), cl, lw);
		dl->AddLine(V(c.x + 0.20f * u, c.y), V(c.x + 0.46f * u, c.y), cl, lw);
		break;
	case Icon::Heat: {
		const ImVec2 p[5] = {V(c.x - 0.42f * u, c.y + 0.30f * u), V(c.x - 0.18f * u, c.y - 0.08f * u), V(c.x + 0.02f * u, c.y + 0.16f * u), V(c.x + 0.22f * u, c.y - 0.34f * u), V(c.x + 0.42f * u, c.y + 0.06f * u)};
		dl->AddPolyline(p, 5, cl, false, lw);
		dl->AddLine(V(c.x - 0.42f * u, c.y + 0.42f * u), V(c.x + 0.42f * u, c.y + 0.42f * u), cl, lw * 0.8f);
		break;
	}
	case Icon::Trophy:
		dl->PathArcTo(V(c.x, c.y - 0.14f * u), 0.26f * u, 0.f, kPi, 16);
		dl->PathLineTo(V(c.x - 0.26f * u, c.y - 0.34f * u));
		dl->PathLineTo(V(c.x + 0.26f * u, c.y - 0.34f * u));
		dl->PathFillConvex(cl);
		dl->AddRectFilled(V(c.x - 0.05f * u, c.y + 0.10f * u), V(c.x + 0.05f * u, c.y + 0.28f * u), cl);
		dl->AddRectFilled(V(c.x - 0.20f * u, c.y + 0.28f * u), V(c.x + 0.20f * u, c.y + 0.38f * u), cl, 0.03f * u);
		break;
	case Icon::Clock:
		dl->AddCircle(c, 0.38f * u, cl, 28, lw);
		dl->AddLine(c, V(c.x, c.y - 0.24f * u), cl, lw);
		dl->AddLine(c, V(c.x + 0.18f * u, c.y + 0.08f * u), cl, lw);
		break;
	}
	(void)s;
}

Icon iconOf(Action a) {
	switch (a) {
	case Action::Resume: return Icon::Play;
	case Action::Settings: return Icon::Gear;
	case Action::Stats: return Icon::Bars;
	case Action::Forfeit: return Icon::Flag;
	case Action::SearchAgain: return Icon::Next;
	case Action::ToHub: return Icon::Home;
	default: return Icon::Exit;
	}
}

// ------------------------------------------------------------------ the field and the heat

/** a heat colour: transparent, deep blue, green, yellow, red (as the hub's match report) */
ImU32 heatColour(float v, float alpha) {
	v = std::max(0.f, std::min(1.f, v));
	struct Stop {
		float at, r, g, b, a;
	};
	static const Stop stops[] = {{0.f, 30, 60, 160, 0.f}, {0.2f, 40, 90, 220, 0.55f}, {0.45f, 40, 200, 140, 0.75f}, {0.7f, 240, 210, 60, 0.85f}, {1.f, 240, 70, 50, 0.95f}};
	for (int i = 1; i < 5; i++) {
		if (v <= stops[i].at) {
			const Stop& a = stops[i - 1];
			const Stop& b = stops[i];
			const float f = (v - a.at) / (b.at - a.at);
			auto mix = [&](float x, float y) { return x + (y - x) * f; };
			return IM_COL32(static_cast<int>(mix(a.r, b.r)), static_cast<int>(mix(a.g, b.g)), static_cast<int>(mix(a.b, b.b)), static_cast<int>(255.f * mix(a.a, b.a) * alpha));
		}
	}
	return IM_COL32(240, 70, 50, static_cast<int>(240 * alpha));
}

/** the field from above, lying: the user's goal on the left, theirs on the right */
void fieldLying(ImDrawList* dl, ImVec2 a, ImVec2 b, float s, float alpha, uint32_t edge) {
	const ImU32 line = col(0xffffff, 0.22f * alpha);
	const float r = 26.f * s;
	dl->AddRectFilled(a, b, col(0x0c1622, 0.9f * alpha), r);
	const float cx = (a.x + b.x) * 0.5f, cy = (a.y + b.y) * 0.5f, h = b.y - a.y;
	dl->AddLine(V(cx, a.y), V(cx, b.y), line, 1.4f * s);
	dl->AddCircle(V(cx, cy), h * 0.17f, line, 40, 1.4f * s);
	dl->AddCircleFilled(V(cx, cy), 2.5f * s, line, 10);
	// the goals: a small box out of each end
	const float gh = h * 0.24f, gd = 12.f * s;
	dl->AddRect(V(a.x - gd, cy - gh * 0.5f), V(a.x + 1.f, cy + gh * 0.5f), line, 3.f * s, ImDrawCornerFlags_Left, 1.4f * s);
	dl->AddRect(V(b.x - 1.f, cy - gh * 0.5f), V(b.x + gd, cy + gh * 0.5f), line, 3.f * s, ImDrawCornerFlags_Right, 1.4f * s);
	// the arcs in front of the goals
	dl->PathArcTo(V(a.x, cy), h * 0.24f, -kPi * 0.5f, kPi * 0.5f, 24);
	dl->PathStroke(line, false, 1.2f * s);
	dl->PathArcTo(V(b.x, cy), h * 0.24f, kPi * 0.5f, kPi * 1.5f, 24);
	dl->PathStroke(line, false, 1.2f * s);
	dl->AddRect(a, b, col(edge, 0.55f * alpha), r, ImDrawCornerFlags_All, 1.6f * s);
}

/** a player's heat on the lying field: smoothed, drawn finer than the grid, the low values fading out */
void heatLying(ImDrawList* dl, const Player& sn, ImVec2 fa, ImVec2 fb, float a) {
	if (sn.heat.size() != static_cast<size_t>(report::kCols * report::kRows)) return;
	const int C = report::kCols, R = report::kRows;
	std::vector<float> sm(static_cast<size_t>(C * R), 0.f);
	static const float k[5] = {1.f, 4.f, 6.f, 4.f, 1.f};
	float peak = 0.f;
	for (int r = 0; r < R; r++)
		for (int c = 0; c < C; c++) {
			float sum = 0.f, wsum = 0.f;
			for (int dr = -2; dr <= 2; dr++)
				for (int dc = -2; dc <= 2; dc++) {
					const int rr = r + dr, cc = c + dc;
					if (rr < 0 || rr >= R || cc < 0 || cc >= C) continue;
					const float w = k[dr + 2] * k[dc + 2];
					sum += w * static_cast<float>(sn.heat[static_cast<size_t>(rr * C + cc)]), wsum += w;
				}
			const float v = wsum > 0.f ? sum / wsum : 0.f;
			sm[static_cast<size_t>(r * C + c)] = v;
			peak = std::max(peak, v);
		}
	if (peak <= 0.f) return;
	auto at = [&](float r, float c) {
		r = std::max(0.f, std::min(R - 1.f, r)), c = std::max(0.f, std::min(C - 1.f, c));
		const int r0 = static_cast<int>(r), c0 = static_cast<int>(c), r1 = std::min(R - 1, r0 + 1), c1 = std::min(C - 1, c0 + 1);
		const float fr = r - r0, fc = c - c0;
		auto g = [&](int rr, int cc) { return sm[static_cast<size_t>(rr * C + cc)]; };
		return (g(r0, c0) * (1 - fc) + g(r0, c1) * fc) * (1 - fr) + (g(r1, c0) * (1 - fc) + g(r1, c1) * fc) * fr;
	};
	const int sub = 4;
	const float cw = (fb.x - fa.x) / (R * sub), ch = (fb.y - fa.y) / (C * sub);
	dl->PushClipRect(V(fa.x + 2.f, fa.y + 2.f), V(fb.x - 2.f, fb.y - 2.f), true);
	for (int r = 0; r < R * sub; r++)
		for (int c = 0; c < C * sub; c++) {
			const float v = at((r + 0.5f) / sub - 0.5f, (c + 0.5f) / sub - 0.5f) / peak;
			if (v < 0.01f) continue;
			const float x0 = std::round(fa.x + r * cw), x1 = std::round(fa.x + (r + 1) * cw);
			const float y0 = std::round(fa.y + c * ch), y1 = std::round(fa.y + (c + 1) * ch);
			dl->AddRectFilled(V(x0, y0), V(x1, y1), heatColour(std::sqrt(v), 0.85f * a * std::min(1.f, v / 0.22f)));
		}
	dl->PopClipRect();
}

/** a card in the panel: glass, a header with an icon and a title */
void card(ImDrawList* dl, ImVec2 p0, ImVec2 p1, float s, float a, ImFont* fSemi, Icon ic, const std::string& title) {
	dl->AddRectFilled(p0, p1, col(0x0f141b, 0.78f * a), 14.f * s);
	dl->AddRect(p0, p1, col(0xffffff, 0.08f * a), 14.f * s, ImDrawCornerFlags_All, 1.f * s);
	if (!title.empty()) {
		icon(dl, ic, V(p0.x + 36.f * s, p0.y + 37.f * s), 30.f * s, col(kText, 0.85f * a), s);
		text(dl, fSemi, 25.f * s, V(p0.x + 64.f * s, p0.y + 20.f * s), col(kText, a), title);
	}
}

// ------------------------------------------------------------------ the pause

void drawPause(ImDrawList* dl, const DrawIn& in, DrawOut& out) {
	const State& st = *in.st;
	const Profile& pr = *in.profile;
	const Snap& sn = *in.snap;
	const float W = in.W, H = in.H, s = H / 1080.f;
	const bool de = in.de;
	const float a = in.anim;
	ImFont* fSemi = in.fonts.semi ? in.fonts.semi : in.fonts.light;
	ImFont* fBody = in.fonts.body;
	ImFont* fBlack = in.fonts.black ? in.fonts.black : fSemi;

	const bool behind = sn.score[1 - sn.myTeam] > sn.score[sn.myTeam];
	const auto list = items(Context::Pause, pr, behind, false);
	int players = 0;
	for (const Player& p : sn.players) players += p.team == 0 || p.team == 1;

	// the box: centred over Rocket League's pause box (wider and higher than it), a little up while it fades in
	const float bw = 780.f * s, pad = 44.f * s, head = 132.f * s, rowH = 76.f * s, gap = 10.f * s, foot = 58.f * s;
	const float rowsH = list.size() * rowH + (list.size() - 1) * gap;
	const float statsH = 56.f * s + 2 * 50.f * s + players * 40.f * s + 16.f * s;
	const float bh = head + std::max(rowsH, st.stats ? statsH : rowsH) + foot + 8.f * s;
	const float bx = std::round((W - bw) * 0.5f), by = std::round(std::max(30.f * s, (H - bh) * 0.5f) + (1.f - a) * 18.f * s);
	const ImVec2 b0(bx, by), b1(bx + bw, by + bh);
	// fully covering: Rocket League's own pause box lies under ours (it keeps the game paused) and must not shine through
	glass(dl, b0, b1, 22.f * s, s, a, 1.f);
	cornerLight(dl, b0, b1, s, a);
	const float L = bx + pad, R = bx + bw - pad;

	// the head: a tile with the pause sign, the title, a line under it; the match and the clock on the right
	const ImVec2 t0(L, by + 34.f * s), t1(L + 66.f * s, by + 100.f * s);
	dl->AddRectFilled(t0, t1, col(0xffffff, 0.045f * a), 12.f * s);
	dl->AddRect(t0, t1, col(0xffffff, 0.12f * a), 12.f * s, ImDrawCornerFlags_All, 1.f * s);
	icon(dl, Icon::Pause, V((t0.x + t1.x) * 0.5f, (t0.y + t1.y) * 0.5f), 34.f * s, col(kGold, a), s);
	const std::string title = st.stats ? board::upper(label(Action::Stats, de)) : (de ? "SPIEL PAUSIERT" : "GAME PAUSED");
	text(dl, fSemi, 34.f * s, V(t1.x + 24.f * s, by + 36.f * s), col(kText, a), title);
	const std::string under = st.stats ? (de ? "Der Stand im Moment" : "The match so far") : (de ? "W\xC3\xA4hle eine Option" : "Choose an option");
	text(dl, fBody, 19.f * s, V(t1.x + 25.f * s, by + 78.f * s), col(kDim, a), under);
	{
		// right: the match's name over the score and the clock
		char sc[48];
		std::snprintf(sc, sizeof sc, "%d - %d   %s%s", sn.score[0], sn.score[1], sn.ot ? "+" : "", clockText(sn.secs).c_str());
		// (left of the corner's light)
		if (!pr.title.empty()) textR(dl, fSemi, 15.f * s, R - 110.f * s, by + 42.f * s, col(kFaint, a), board::upper(pr.title));
		textR(dl, fSemi, 21.f * s, R - 110.f * s, by + 66.f * s, col(sn.ot ? kGold2 : kDim, a), sc);
	}

	float y = by + head;
	if (!st.stats) {
		// the rows: an icon, the title, a line under it; the one in focus in gold
		const float targetY = y + st.focus * (rowH + gap);
		*in.focusY = *in.focusY < 0.f ? targetY : *in.focusY + (targetY - *in.focusY) * std::min(1.f, in.dt * 18.f);
		for (size_t i = 0; i < list.size(); i++) {
			const ImVec2 r0(L, y), r1(R, y + rowH);
			plainRow(dl, r0, r1, 12.f * s, s, a);
			y += rowH + gap;
		}
		goldRow(dl, V(L, *in.focusY), V(R, *in.focusY + rowH), 12.f * s, s, a);
		y = by + head;
		for (size_t i = 0; i < list.size(); i++) {
			const Item& it = list[i];
			const bool focus = static_cast<int>(i) == st.focus;
			if (in.mouse.x >= L && in.mouse.x <= R && in.mouse.y >= y && in.mouse.y <= y + rowH && it.enabled) {
				if (in.mouseMoved || in.click) out.hoverFocus = static_cast<int>(i);
				if (it.action == Action::Forfeit) out.overForfeit = true;
				else if (in.click) out.clicked.push_back(it.action);
			}
			const uint32_t ink = !it.enabled ? kFaint : focus ? kText : 0xe2e4e8;
			const uint32_t ic = !it.enabled ? kFaint : focus ? kGold2 : 0xc9ccd2;
			// the icon in its own column, a thin line after it
			icon(dl, iconOf(it.action), V(L + 50.f * s, y + rowH * 0.5f), 30.f * s, col(ic, a), s);
			dl->AddLine(V(L + 98.f * s, y + 16.f * s), V(L + 98.f * s, y + rowH - 16.f * s), col(0xffffff, (focus ? 0.12f : 0.06f) * a), 1.f);
			text(dl, fSemi, 24.f * s, V(L + 122.f * s, y + 12.f * s), col(ink, a), label(it.action, de));
			std::string sub = sublabel(it.action, de);
			if (it.action == Action::Forfeit && !in.forfeitKeys.empty()) sub += (de ? " (auch " : " (or hold ") + in.forfeitKeys + ")";
			if (it.why == "behind") sub = de ? "Nur im R\xC3\xBC" "ckstand m\xC3\xB6" "glich" : "Only while behind";
			text(dl, fBody, 17.f * s, V(L + 123.f * s, y + 44.f * s), col(it.enabled ? kDim : kFaint, a), sub);
			if (it.action == Action::Forfeit && focus && st.holdSince) {
				const float f = std::min(1.f, (in.now - st.holdSince) / static_cast<float>(kForfeitHoldMs));
				dl->AddRectFilled(V(L + 2.f * s, y + rowH - 5.f * s), V(L + 2.f * s + (R - L - 4.f * s) * f, y + rowH - 2.f * s), col(0xe04848, a), 2.f * s);
			}
			y += rowH + gap;
		}
	} else {
		// the stats: both teams, every player with score, goals, assists, saves, shots
		const char* heads[] = {de ? "PUNKTE" : "SCORE", de ? "T" : "G", de ? "V" : "A", "SV", de ? "SCH" : "SH"};
		const float cols[] = {R - 330.f * s, R - 220.f * s, R - 160.f * s, R - 100.f * s, R - 40.f * s};
		for (int c = 0; c < 5; c++) textC(dl, fSemi, 14.f * s, cols[c], y + 4.f * s, col(kFaint, a), heads[c]);
		y += 34.f * s;
		for (int t = 0; t < 2; t++) {
			dl->AddRectFilled(V(L, y + 6.f * s), V(L + 5.f * s, y + 32.f * s), col(sn.cols[t], a), 2.f * s);
			text(dl, fSemi, 21.f * s, V(L + 18.f * s, y + 5.f * s), col(kText, a), board::upper(sn.names[t]));
			textR(dl, fBlack, 26.f * s, R - 2.f * s, y + 1.f * s, col(lighten(sn.cols[t], 0.35f), a), numText(sn.score[t]));
			y += 46.f * s;
			for (const Player& p : sn.players) {
				if (p.team != t) continue;
				if (p.me) dl->AddRectFilled(V(L, y), V(R, y + 36.f * s), col(kGold, 0.10f * a), 8.f * s);
				else dl->AddRectFilled(V(L, y), V(R, y + 36.f * s), col(0xffffff, 0.03f * a), 8.f * s);
				text(dl, fBody, 19.f * s, V(L + 18.f * s, y + 6.f * s), col(p.me ? kGold2 : kText, a), ellipsize(fBody, 19.f * s, p.name, cols[0] - L - 80.f * s));
				const int v[] = {p.score, p.goals, p.assists, p.saves, p.shots};
				for (int c = 0; c < 5; c++) textC(dl, c == 0 ? fSemi : fBody, 19.f * s, cols[c], y + 6.f * s, col(c == 0 ? kText : kDim, a), numText(v[c]));
				y += 40.f * s;
			}
			y += 10.f * s;
		}
		if (in.click && in.mouse.x >= bx && in.mouse.x <= bx + bw && in.mouse.y >= by && in.mouse.y <= by + bh) out.back = true;
	}

	// the foot: the buttons, faint, at the bottom of the box
	const float fy = by + bh - 44.f * s;
	dl->AddLine(V(L, fy - 14.f * s), V(R, fy - 14.f * s), col(0xffffff, 0.06f * a), 1.f);
	float hx = L;
	auto hint = [&](const char* g, const std::string& t) {
		glyph(dl, fSemi, 19.f * s, V(hx, fy - 2.f * s), g, a);
		hx += glyphW(fSemi, 19.f * s, g) + 10.f * s;
		text(dl, fBody, 16.f * s, V(hx, fy + 0.5f * s), col(kDim, a), t);
		hx += textW(fBody, 16.f * s, t) + 26.f * s;
	};
	if (st.stats) hint("B", de ? "Zur\xC3\xBC" "ck" : "Back");
	else {
		hint("A", de ? "Ausw\xC3\xA4hlen" : "Select");
		hint("B", de ? "Fortsetzen" : "Resume");
	}
}

// ------------------------------------------------------------------ after the match

/** a player's numbers as four tiles (kilometres, speed, boost, air) */
void tiles(ImDrawList* dl, const DrawIn& in, const Player& sn, float x0, float y0, float x1, float h) {
	const float s = in.H / 1080.f, a = in.anim;
	const bool de = in.de;
	ImFont* fSemi = in.fonts.semi ? in.fonts.semi : in.fonts.light;
	ImFont* fBody = in.fonts.body;
	const float gap = 14.f * s, w = (x1 - x0 - 3 * gap) / 4.f;
	const int air = static_cast<int>(std::lround(sn.airSecs));
	char airT[16];
	std::snprintf(airT, sizeof airT, "%02d:%02d", air / 60, air % 60);
	struct T {
		Icon ic;
		std::string v, l;
	} t[4] = {{Icon::Car, decimal(sn.km, 2, de) + " km", de ? "Zur\xC3\xBC" "ckgelegte Strecke" : "Distance driven"},
	          {Icon::Gauge, numText(static_cast<int>(std::lround(sn.kmh))) + " km/h", de ? "\xC3\x98 Geschwindigkeit" : "Average speed"},
	          {Icon::Bolt, thousands(static_cast<int>(std::lround(sn.boostUsed)), de), de ? "Boost verbraucht" : "Boost used"},
	          {Icon::Air, airT, de ? "Zeit in der Luft" : "Time in the air"}};
	for (int i = 0; i < 4; i++) {
		const float x = x0 + i * (w + gap);
		dl->AddRectFilled(V(x, y0), V(x + w, y0 + h), col(0x0f141b, 0.78f * a), 12.f * s);
		dl->AddRect(V(x, y0), V(x + w, y0 + h), col(0xffffff, 0.08f * a), 12.f * s, ImDrawCornerFlags_All, 1.f * s);
		icon(dl, t[i].ic, V(x + 50.f * s, y0 + h * 0.5f), 40.f * s, col(0xc9ccd2, a), s);
		const float tx = x + 96.f * s;
		text(dl, fSemi, 30.f * s, V(tx, y0 + h * 0.5f - 30.f * s), col(kText, a), t[i].v);
		text(dl, fBody, 16.f * s, V(tx + 1.f * s, y0 + h * 0.5f + 8.f * s), col(kDim, a), ellipsize(fBody, 16.f * s, t[i].l, x + w - tx - 12.f * s));
	}
}

/** the players of the match as chips in a row (blue, then orange), the one shown in gold; LT / RT at the ends */
void playerChips(ImDrawList* dl, const DrawIn& in, DrawOut& out, int shown, float x0, float x1, float y, float h) {
	const Snap& sn = *in.snap;
    const bool ranked = !in.profile->report.people.empty();
    const auto selected = ranked ? (in.aero ? 0xd6c6ffu : 0xc8ff36u) : kGold;
    const auto selectedText = ranked ? selected : kGold2;
	const float s = in.H / 1080.f, a = in.anim;
	ImFont* fSemi = in.fonts.semi ? in.fonts.semi : in.fonts.light;
	const float gw = glyphW(fSemi, 19.f * s, "LT");
	glyph(dl, fSemi, 19.f * s, V(x0, y + (h - 19.f * s * 1.3f) * 0.5f), "LT", a);
	glyph(dl, fSemi, 19.f * s, V(x1 - gw, y + (h - 19.f * s * 1.3f) * 0.5f), "RT", a);
	const float lx = x0 + gw + 14.f * s, rx = x1 - gw - 14.f * s;
	const int n = static_cast<int>(sn.players.size());
	if (n <= 0) return;
	const float gap = 10.f * s, w = std::min(220.f * s, (rx - lx - (n - 1) * gap) / n);
	float x = (lx + rx) * 0.5f - (n * w + (n - 1) * gap) * 0.5f;
	for (int i = 0; i < n; i++) {
		const Player& p = sn.players[static_cast<size_t>(i)];
		const bool on = i == shown;
		const uint32_t tc = sn.cols[p.team == 1 ? 1 : 0];
		if (on) {
			for (int e = 1; e <= 3; e++) dl->AddRect(V(x - e * 2.f * s, y - e * 2.f * s), V(x + w + e * 2.f * s, y + h + e * 2.f * s), col(selected, 0.09f * a / e), 10.f * s, ImDrawCornerFlags_All, 2.f * s);
			dl->AddRectFilled(V(x, y), V(x + w, y + h), ranked ? col(selected, 0.11f * a) : col(0x261f10, 0.95f * a), 9.f * s);
			dl->AddRect(V(x, y), V(x + w, y + h), col(selected, a), 9.f * s, ImDrawCornerFlags_All, 1.6f * s);
		} else {
			dl->AddRectFilled(V(x, y), V(x + w, y + h), col(0xffffff, 0.045f * a), 9.f * s);
			dl->AddRect(V(x, y), V(x + w, y + h), col(0xffffff, 0.09f * a), 9.f * s, ImDrawCornerFlags_All, 1.f * s);
		}
		dl->AddRectFilled(V(x + 10.f * s, y + 9.f * s), V(x + 14.f * s, y + h - 9.f * s), col(tc, a), 2.f * s);
		text(dl, fSemi, 18.f * s, V(x + 24.f * s, y + (h - 18.f * s * 1.33f) * 0.5f), col(on ? selectedText : p.me ? kText : 0xc9ccd2, a), ellipsize(fSemi, 18.f * s, p.name, w - 34.f * s));
		if (in.click && in.mouse.x >= x && in.mouse.x <= x + w && in.mouse.y >= y && in.mouse.y <= y + h) out.clickedPlayer = i;
		x += w + gap;
	}
}

void drawPage(ImDrawList* dl, const DrawIn& in, DrawOut& out, float PX, float PY, float PW, float PH, float s) {
    const auto& st = *in.st;
    const auto& sn = *in.snap;
    const bool de = in.de;
    const float a = in.anim;
    const int winner = sn.score[0] == sn.score[1] ? -1 : sn.score[0] > sn.score[1] ? 0 : 1;
    ImFont* fHero = in.fonts.hero ? in.fonts.hero : in.fonts.italic;
    ImFont* fSemi = in.fonts.semi ? in.fonts.semi : in.fonts.light;
    ImFont* fBody = in.fonts.body;
    ImFont* fBlack = in.fonts.black ? in.fonts.black : fSemi;
    const auto accent = in.profile->report.people.empty() ? kGold : in.aero ? 0xd6c6ffu : 0xc8ff36u;
	// the page
	const float cx0 = PX + 24.f * s, cx1 = PX + PW - 24.f * s;
	float cy0 = PY + 132.f * s;
	const float tilesY = PY + PH - 186.f * s, tilesH = 104.f * s, cardsBottom = tilesY - 18.f * s, fullBottom = PY + PH - 64.f * s;
	// the player of the per-player pages (Stats, Analysis): picked with LT / RT, the user at first
	int me = -1;
	for (size_t i = 0; i < sn.players.size(); i++)
		if (sn.players[i].me) me = static_cast<int>(i);
	const int shown = shownPlayer(st, static_cast<int>(sn.players.size()), me);
	static const Player none;
	const Player& P = shown >= 0 ? sn.players[static_cast<size_t>(shown)] : none;
	const uint32_t pc = sn.cols[P.team == 1 ? 1 : 0];
	if (st.page == Page::Analysis || st.page == Page::Stats) {
		playerChips(dl, in, out, shown, cx0, cx1, cy0, 40.f * s);
		cy0 += 56.f * s;
	}
	if (st.page == Page::Analysis) {
		// the heatmap (where the shots went is gone: testers found it empty more often than not), the numbers under it
		const float split = cx1 + 10.f * s;  // the heatmap card over the whole width
		card(dl, V(cx0, cy0), V(split - 10.f * s, cardsBottom), s, a, fSemi, Icon::Heat, "Heatmap");
		textR(dl, fSemi, 18.f * s, split - 34.f * s, cy0 + 24.f * s, col(lighten(pc, 0.35f), a), P.name);
		{
			// the field lying (the own goal left), the time in each third beside it
			const float fx0 = cx0 + 34.f * s, fy0 = cy0 + 70.f * s, fy1 = cardsBottom - 22.f * s;
			const float fh = fy1 - fy0, fw = fh * (2.f * report::kHalfY) / (2.f * report::kHalfX);
			fieldLying(dl, V(fx0, fy0), V(fx0 + fw, fy1), s, a, 0x4a7fd8);
			heatLying(dl, P, V(fx0, fy0), V(fx0 + fw, fy1), a);
			{
				const ImU32 line = col(0xffffff, 0.25f * a);
				const float cx = fx0 + fw * 0.5f, cy = (fy0 + fy1) * 0.5f;
				dl->AddLine(V(cx, fy0), V(cx, fy1), line, 1.4f * s);
				dl->AddCircle(V(cx, cy), fh * 0.17f, line, 40, 1.4f * s);
			}
			int third[3] = {0, 0, 0}, all = 0;
			for (int r = 0; r < report::kRows && static_cast<size_t>(r * report::kCols) < P.heat.size(); r++)
				for (int c = 0; c < report::kCols; c++) {
					const uint32_t v = P.heat[static_cast<size_t>(r * report::kCols + c)];
					third[std::min(2, r * 3 / report::kRows)] += static_cast<int>(v), all += static_cast<int>(v);
				}
			const char* names[3] = {de ? "Defensive" : "Defence", de ? "Mitte" : "Midfield", de ? "Offensive" : "Attack"};
			const float sx = fx0 + fw + 34.f * s, sw = split - 10.f * s - sx - 28.f * s;
			float yy = fy0 + 4.f * s;
			for (int k = 0; k < 3; k++) {
				const float f = all ? static_cast<float>(third[k]) / all : 0.f;
				char v[16];
				std::snprintf(v, sizeof v, "%d %%", static_cast<int>(std::lround(f * 100.f)));
				text(dl, fBody, 17.f * s, V(sx, yy), col(kDim, a), names[k]);
				textR(dl, fSemi, 22.f * s, sx + sw, yy - 3.f * s, col(kText, a), v);
				dl->AddRectFilled(V(sx, yy + 30.f * s), V(sx + sw, yy + 34.f * s), col(0xffffff, 0.08f * a), 2.f * s);
				dl->AddRectFilled(V(sx, yy + 30.f * s), V(sx + sw * f, yy + 34.f * s), col(accent, a), 2.f * s);
				yy += (fy1 - fy0 - 10.f * s) / 3.f;
			}
			if (P.heatSamples < 25) text(dl, fBody, 18.f * s, V(fx0 + 20.f * s, fy0 + 20.f * s), col(kFaint, a), de ? "Noch zu wenig gespielt." : "Not enough played yet.");
		}
		tiles(dl, in, P, cx0, tilesY, cx1, tilesH);
	} else if (st.page == Page::Stats) {
		// left: the player's numbers, big, with their share of the team's; right: the teams side by side
		const float split = cx0 + (cx1 - cx0) * 0.52f;
		int tot[2][5] = {{0, 0, 0, 0, 0}, {0, 0, 0, 0, 0}};
		for (const Player& p : sn.players) {
			if (p.team != 0 && p.team != 1) continue;
			tot[p.team][0] += p.score, tot[p.team][1] += p.goals, tot[p.team][2] += p.shots, tot[p.team][3] += p.saves, tot[p.team][4] += p.assists;
		}
		{
			card(dl, V(cx0, cy0), V(split - 10.f * s, cardsBottom), s, a, fSemi, Icon::Bars, de ? "Spielerwerte" : "Player stats");
			textR(dl, fSemi, 18.f * s, split - 34.f * s, cy0 + 24.f * s, col(lighten(pc, 0.35f), a), P.name);
			const int t = P.team == 1 ? 1 : 0;
			const int quote = P.shots ? static_cast<int>(std::lround(100.f * P.goals / P.shots)) : 0;
			struct Cell {
				const char* name;
				std::string v;
				int of;  // the team's total (the share under it); -1: none
				int mine;
			} cells[6] = {{de ? "Punkte" : "Score", numText(P.score), tot[t][0], P.score},  {de ? "Tore" : "Goals", numText(P.goals), tot[t][1], P.goals},
			              {de ? "Vorlagen" : "Assists", numText(P.assists), tot[t][4], P.assists}, {de ? "Paraden" : "Saves", numText(P.saves), tot[t][3], P.saves},
			              {de ? "Sch\xC3\xBC" "sse" : "Shots", numText(P.shots), tot[t][2], P.shots}, {de ? "Schussquote" : "Shooting", numText(quote) + " %", -1, 0}};
			const float gx0 = cx0 + 24.f * s, gx1 = split - 34.f * s, gy0 = cy0 + 70.f * s, gy1 = cardsBottom - 20.f * s;
			const float cw = (gx1 - gx0 - 2 * 12.f * s) / 3.f, ch = (gy1 - gy0 - 12.f * s) / 2.f;
			for (int i = 0; i < 6; i++) {
				const float x = gx0 + (i % 3) * (cw + 12.f * s), y = gy0 + (i / 3) * (ch + 12.f * s);
				dl->AddRectFilled(V(x, y), V(x + cw, y + ch), col(0xffffff, 0.035f * a), 10.f * s);
				text(dl, fBody, 16.f * s, V(x + 16.f * s, y + 12.f * s), col(kDim, a), cells[i].name);
				text(dl, fHero, 44.f * s, V(x + 14.f * s, y + 30.f * s), col(kText, a), cells[i].v);
				if (cells[i].of >= 0) {
					const float f = cells[i].of > 0 ? static_cast<float>(cells[i].mine) / cells[i].of : 0.f;
					const std::string share = numText(static_cast<int>(std::lround(f * 100.f))) + (de ? " % vom Team" : " % of the team");
					dl->AddRectFilled(V(x + 16.f * s, y + ch - 22.f * s), V(x + cw - 16.f * s, y + ch - 18.f * s), col(0xffffff, 0.08f * a), 2.f * s);
					dl->AddRectFilled(V(x + 16.f * s, y + ch - 22.f * s), V(x + 16.f * s + (cw - 32.f * s) * f, y + ch - 18.f * s), col(lighten(pc, 0.2f), a), 2.f * s);
					textR(dl, fBody, 14.f * s, x + cw - 16.f * s, y + 14.f * s, col(kFaint, a), share);
				}
			}
		}
		{
			card(dl, V(split + 10.f * s, cy0), V(cx1, cardsBottom), s, a, fSemi, Icon::Trophy, de ? "Teamvergleich" : "Team comparison");
			const char* names[6] = {de ? "Punkte" : "Score", de ? "Tore" : "Goals", de ? "Sch\xC3\xBC" "sse" : "Shots", de ? "Paraden" : "Saves", de ? "Vorlagen" : "Assists", de ? "Schussquote" : "Shooting"};
			const float x0 = split + 34.f * s, x1 = cx1 - 24.f * s, cm = (x0 + x1) * 0.5f, half = (x1 - x0) * 0.5f - 18.f * s;
			const float top = cy0 + 74.f * s, rowH = (cardsBottom - 20.f * s - top) / 6.f;
			for (int k = 0; k < 6; k++) {
				const float y = top + k * rowH;
				float v[2];
				std::string vt[2];
				for (int t = 0; t < 2; t++) {
					if (k < 5) v[t] = static_cast<float>(tot[t][k]), vt[t] = numText(tot[t][k]);
					else {
						const float q = tot[t][2] ? 100.f * tot[t][1] / tot[t][2] : 0.f;
						v[t] = q, vt[t] = numText(static_cast<int>(std::lround(q))) + " %";
					}
				}
				const float mx = std::max(1.f, std::max(v[0], v[1]));
				text(dl, fSemi, 20.f * s, V(x0, y - 2.f * s), col(v[0] > v[1] ? kText : kDim, a), vt[0]);
				textC(dl, fBody, 15.f * s, cm, y + 1.f * s, col(kDim, a), names[k]);
				textR(dl, fSemi, 20.f * s, x1, y - 2.f * s, col(v[1] > v[0] ? kText : kDim, a), vt[1]);
				const float barY = y + 28.f * s;
				const float l0 = half * v[0] / mx, l1 = half * v[1] / mx;
				dl->AddRectFilled(V(cm - 6.f * s - half, barY), V(cm + 6.f * s + half, barY + 6.f * s), col(0xffffff, 0.06f * a), 3.f * s);
				dl->AddRectFilledMultiColor(V(cm - 6.f * s - l0, barY), V(cm - 6.f * s, barY + 6.f * s), col(sn.cols[0], 0.5f * a), col(lighten(sn.cols[0], 0.2f), a), col(lighten(sn.cols[0], 0.2f), a), col(sn.cols[0], 0.5f * a));
				dl->AddRectFilledMultiColor(V(cm + 6.f * s, barY), V(cm + 6.f * s + l1, barY + 6.f * s), col(lighten(sn.cols[1], 0.2f), a), col(sn.cols[1], 0.5f * a), col(sn.cols[1], 0.5f * a), col(lighten(sn.cols[1], 0.2f), a));
			}
		}
		tiles(dl, in, P, cx0, tilesY, cx1, tilesH);
	} else if (st.page == Page::Highlights) {
		// the goals: a timeline of the match, then each goal with the time, the scorer and the score after it
		card(dl, V(cx0, cy0), V(cx1, fullBottom), s, a, fSemi, Icon::Trophy, de ? "Die Tore" : "The goals");
		std::vector<const Mark*> goals;
		for (const Mark& m : sn.marks)
			if (m.stat == Stat::Goal) goals.push_back(&m);
		std::stable_sort(goals.begin(), goals.end(), [](const Mark* x, const Mark* y) { return x->t < y->t; });
		float end = 300.f;
		for (const Mark* g : goals) end = std::max(end, g->t + 10.f);
		const float lx0 = cx0 + 60.f * s, lx1 = cx1 - 60.f * s, ly = cy0 + 130.f * s;
		dl->AddLine(V(lx0, ly), V(lx1, ly), col(0xffffff, 0.18f * a), 2.f * s);
		for (int m = 0; m <= static_cast<int>(end / 60.f); m++) {
			const float x = lx0 + (lx1 - lx0) * (m * 60.f / end);
			dl->AddLine(V(x, ly - 6.f * s), V(x, ly + 6.f * s), col(0xffffff, 0.25f * a), 1.4f * s);
			textC(dl, fBody, 14.f * s, x, ly + 12.f * s, col(kFaint, a), numText(m) + "'");
		}
		if (end > 300.f) {
			const float x = lx0 + (lx1 - lx0) * (300.f / end);
			dl->AddRectFilled(V(x, ly - 3.f * s), V(lx1, ly + 3.f * s), col(accent, 0.35f * a), 2.f * s);
			text(dl, fSemi, 14.f * s, V(x + 8.f * s, ly - 30.f * s), col(accent, a), de ? "VERL\xC3\x84NGERUNG" : "OVERTIME");
		}
		for (const Mark* g : goals) {
			const float x = lx0 + (lx1 - lx0) * std::min(1.f, g->t / end);
			const float y = g->team == 0 ? ly - 28.f * s : ly + 28.f * s;
			dl->AddLine(V(x, ly), V(x, y), col(sn.cols[g->team], 0.6f * a), 1.6f * s);
			dl->AddCircleFilled(V(x, y), 11.f * s, col(sn.cols[g->team], 0.25f * a), 20);
			dl->AddCircleFilled(V(x, y), 7.f * s, col(lighten(sn.cols[g->team], 0.25f), a), 20);
		}
		float y = ly + 64.f * s;
		int sc[2] = {0, 0};
		const float rowH = 50.f * s;
		const size_t fit = static_cast<size_t>(std::max(1.f, (fullBottom - 20.f * s - y) / rowH));
		const size_t from = goals.size() > fit ? goals.size() - fit : 0;
		for (size_t i = 0; i < goals.size(); i++) {
			const Mark& g = *goals[i];
			sc[g.team]++;
			if (i < from) continue;
			const bool mine = g.team == sn.myTeam;
			dl->AddRectFilled(V(lx0 - 20.f * s, y), V(lx1 + 20.f * s, y + rowH - 8.f * s), col(mine ? kGold : 0xffffff, (mine ? 0.07f : 0.03f) * a), 8.f * s);
			dl->AddRectFilled(V(lx0 - 20.f * s, y + 8.f * s), V(lx0 - 16.f * s, y + rowH - 16.f * s), col(sn.cols[g.team], a), 2.f * s);
			text(dl, fSemi, 20.f * s, V(lx0, y + 8.f * s), col(kGold2, a), clockText(static_cast<int>(g.t)));
			text(dl, fSemi, 20.f * s, V(lx0 + 90.f * s, y + 8.f * s), col(kText, a), g.who);
			std::string info = board::upper(sn.names[g.team]);
            if (!g.assist.empty()) info += "   /   Assist: " + g.assist;
            if (g.speed) info += "   /   ~" + numText(g.speed) + " km/h";
            text(dl, fBody, 17.f * s, V(lx0 + 90.f * s + textW(fSemi, 20.f * s, g.who) + 16.f * s, y + 10.f * s), col(kDim, a), info);
			char score[16];
			std::snprintf(score, sizeof score, "%d - %d", sc[0], sc[1]);
			textR(dl, fSemi, 22.f * s, lx1, y + 7.f * s, col(kText, a), score);
			y += rowH;
		}
		if (goals.empty()) textC(dl, fBody, 19.f * s, (cx0 + cx1) * 0.5f, ly + 70.f * s, col(kFaint, a), de ? "Keine Tore in diesem Match." : "No goals in this match.");
	} else {
		// the result: each team in its card, every player with score, goals, assists, saves, shots; the MVP
		int mvp = -1, best = -1;
		if (winner >= 0)
			for (size_t i = 0; i < sn.players.size(); i++)
				if (sn.players[i].team == winner && sn.players[i].score > best) best = sn.players[i].score, mvp = static_cast<int>(i);
		const float cw = ((cx1 - cx0) - 20.f * s) * 0.5f;
		for (int t = 0; t < 2; t++) {
			const float x0 = cx0 + t * (cw + 20.f * s), x1 = x0 + cw;
			card(dl, V(x0, cy0), V(x1, fullBottom), s, a, fSemi, Icon::Bars, "");
			dl->AddRectFilledMultiColor(V(x0 + 1.f, cy0 + 1.f), V(x1 - 1.f, cy0 + 70.f * s), col(sn.cols[t], 0.22f * a), col(sn.cols[t], 0.06f * a), col(sn.cols[t], 0.f), col(sn.cols[t], 0.f));
			dl->AddRectFilled(V(x0 + 22.f * s, cy0 + 22.f * s), V(x0 + 27.f * s, cy0 + 50.f * s), col(sn.cols[t], a), 2.f * s);
			text(dl, fSemi, 24.f * s, V(x0 + 40.f * s, cy0 + 20.f * s), col(kText, a), ellipsize(fSemi, 24.f * s, board::upper(sn.names[t]), cw - 150.f * s));
			textR(dl, fHero, 46.f * s, x1 - 24.f * s, cy0 + 2.f * s, col(lighten(sn.cols[t], 0.35f), a), numText(sn.score[t]));
			const char* heads[] = {de ? "PUNKTE" : "SCORE", de ? "T" : "G", de ? "V" : "A", "SV", de ? "SCH" : "SH"};
			const float cols[] = {x1 - 300.f * s, x1 - 210.f * s, x1 - 156.f * s, x1 - 102.f * s, x1 - 48.f * s};
			float y = cy0 + 92.f * s;
			for (int c = 0; c < 5; c++) textC(dl, fSemi, 14.f * s, cols[c], y, col(kFaint, a), heads[c]);
			y += 32.f * s;
			for (size_t i = 0; i < sn.players.size(); i++) {
				const Player& p = sn.players[i];
				if (p.team != t) continue;
				const float rh = 62.f * s;
				dl->AddRectFilled(V(x0 + 16.f * s, y), V(x1 - 16.f * s, y + rh - 8.f * s), col(p.me ? kGold : 0xffffff, (p.me ? 0.10f : 0.035f) * a), 10.f * s);
				if (p.me) dl->AddRect(V(x0 + 16.f * s, y), V(x1 - 16.f * s, y + rh - 8.f * s), col(accent, 0.5f * a), 10.f * s, ImDrawCornerFlags_All, 1.2f * s);
				const float nameMax = cols[0] - x0 - 120.f * s;
				const std::string nm = ellipsize(fSemi, 21.f * s, p.name, nameMax);
				text(dl, fSemi, 21.f * s, V(x0 + 34.f * s, y + 14.f * s), col(p.me ? kGold2 : kText, a), nm);
				if (static_cast<int>(i) == mvp) {
					const float mx = x0 + 34.f * s + textW(fSemi, 21.f * s, nm) + 12.f * s;
					dl->AddRectFilled(V(mx, y + 16.f * s), V(mx + 46.f * s, y + 38.f * s), col(accent, a), 5.f * s);
					textC(dl, fBlack, 14.f * s, mx + 23.f * s, y + 18.f * s, col(kGoldInk, a), "MVP");
				}
				const int v[] = {p.score, p.goals, p.assists, p.saves, p.shots};
				for (int c = 0; c < 5; c++) textC(dl, c == 0 ? fSemi : fBody, (c == 0 ? 22.f : 20.f) * s, cols[c], y + 13.f * s, col(c == 0 ? kText : kDim, a), numText(v[c]));
				y += rh;
			}
			// the team's totals at the foot of its card
			int tot[5] = {0, 0, 0, 0, 0};
			for (const Player& p : sn.players)
				if (p.team == t) tot[0] += p.score, tot[1] += p.goals, tot[2] += p.assists, tot[3] += p.saves, tot[4] += p.shots;
			const float fy = fullBottom - 62.f * s;
			dl->AddLine(V(x0 + 22.f * s, fy - 10.f * s), V(x1 - 22.f * s, fy - 10.f * s), col(0xffffff, 0.07f * a), 1.f);
			text(dl, fSemi, 17.f * s, V(x0 + 34.f * s, fy + 8.f * s), col(kFaint, a), de ? "TEAM GESAMT" : "TEAM TOTAL");
			for (int c = 0; c < 5; c++) textC(dl, fSemi, (c == 0 ? 22.f : 20.f) * s, cols[c], fy + 5.f * s, col(c == 0 ? lighten(sn.cols[t], 0.4f) : kDim, a), numText(tot[c]));
		}
	}

}

#include "ranked_draw.inl"

void drawPost(ImDrawList* dl, const DrawIn& in, DrawOut& out) {
	const State& st = *in.st;
	const Profile& pr = *in.profile;
	const Snap& sn = *in.snap;
	const Next& nx = *in.next;
	const float W = in.W, H = in.H, s = H / 1080.f;
	const bool de = in.de;
	const int64_t now = in.now;
	const float a = in.anim;
	ImFont* fHero = in.fonts.hero ? in.fonts.hero : in.fonts.italic;
	ImFont* fItalic = in.fonts.italic ? in.fonts.italic : in.fonts.black;
	ImFont* fSemi = in.fonts.semi ? in.fonts.semi : in.fonts.light;
	ImFont* fBody = in.fonts.body;
	ImFont* fBlack = in.fonts.black ? in.fonts.black : fSemi;
	const float ox = std::max(0.f, (W - 1920.f * s) * 0.5f);  // wider screens: the layout in the middle
	const float slide = (1.f - a) * 26.f * s;

	// over the match, which stays in sight: only a light shade, a little more on the left behind the title and the
	// actions (the panels carry their own glass)
	dl->AddRectFilled(V(0, 0), V(W, H), col(0x04060a, 0.22f * a));
	dl->AddRectFilledMultiColor(V(0, 0), V(W * 0.36f, H), col(0x000000, 0.42f * a), col(0x000000, 0.f), col(0x000000, 0.f), col(0x000000, 0.42f * a));

	const int winner = sn.score[0] == sn.score[1] ? -1 : sn.score[0] > sn.score[1] ? 0 : 1;
	const uint32_t wc = winner < 0 ? kGold : sn.cols[winner];
	const bool won = winner == sn.myTeam;

	// ---- left: the big title, who won, the verdict
	const float L = ox + 58.f * s - slide;
	gradText(dl, fHero, 92.f * s, V(L, 168.f * s), lighten(wc, 0.62f), lighten(wc, 0.05f), a, de ? "SPIELENDE" : "FULL TIME");
	std::string who = winner < 0 ? (de ? "UNENTSCHIEDEN" : "A DRAW") : board::upper(sn.names[winner]) + (de ? " GEWINNT" : " WIN");
	text(dl, fItalic, 34.f * s, V(L + 6.f * s, 274.f * s), col(lighten(wc, 0.3f), a), ellipsize(fItalic, 34.f * s, who, 470.f * s));
	{
		std::string verdict = won ? (de ? "SIEG" : "WIN") : (de ? "NIEDERLAGE" : "LOSS");
		std::string mmr;
		if (!nx.head.empty() && nx.stage != 0) {
			const size_t dot = nx.head.find("\xC2\xB7");
			mmr = dot == std::string::npos ? "" : nx.head.substr(dot + 2);
			while (!mmr.empty() && mmr[0] == ' ') mmr.erase(0, 1);
		}
		const float vy = 326.f * s;
		dl->AddRectFilled(V(L + 6.f * s, vy + 6.f * s), V(L + 10.f * s, vy + 28.f * s), col(won ? kGold : kFaint, a), 2.f * s);
		text(dl, fSemi, 22.f * s, V(L + 22.f * s, vy + 2.f * s), col(won ? kGold2 : kDim, a), verdict);
		if (!mmr.empty()) text(dl, fSemi, 22.f * s, V(L + 34.f * s + textW(fSemi, 22.f * s, verdict), vy + 2.f * s), col(won ? kGold : kDim, a), mmr);
	}

	// ---- left: the actions
	const bool behind = sn.score[1 - sn.myTeam] > sn.score[sn.myTeam];
	const auto list = items(Context::Post, pr, behind, st.searching);
	const float iw = 430.f * s, ih = 56.f * s, gap = 12.f * s, skew = 14.f * s;
	float iy = 396.f * s;
	const float targetY = iy + st.focus * (ih + gap);
	*in.focusY = *in.focusY < 0.f ? targetY : *in.focusY + (targetY - *in.focusY) * std::min(1.f, in.dt * 18.f);
	for (size_t i = 0; i < list.size(); i++) {
		const float y = iy + i * (ih + gap);
		quad(dl, V(L, y), V(L + iw, y), V(L + iw - skew, y + ih), V(L, y + ih), col(0x0d1117, 0.82f * a));
		const ImVec2 edge[5] = {V(L, y), V(L + iw, y), V(L + iw - skew, y + ih), V(L, y + ih), V(L, y)};
		dl->AddPolyline(edge, 5, col(0xffffff, 0.09f * a), false, 1.f * s);
	}
	{
		// the focus: the team's blue (as the reference), a lighter edge, a glow, a chevron
		const float y = *in.focusY;
		const uint32_t fc = 0x2a6ff0;
		for (int g = 3; g >= 1; g--) {
			const float e = g * 3.f * s;
			quad(dl, V(L - e, y - e), V(L + iw + e, y - e), V(L + iw - skew + e, y + ih + e), V(L - e, y + ih + e), col(fc, 0.07f * a));
		}
		quad(dl, V(L, y), V(L + iw, y), V(L + iw - skew, y + ih), V(L, y + ih), col(darken(fc, 0.35f), 0.96f * a));
		const ImVec2 top[4] = {V(L, y), V(L + iw, y), V(L + iw - skew * 0.5f, y + ih * 0.5f), V(L, y + ih * 0.5f)};
		dl->AddConvexPolyFilled(top, 4, col(lighten(fc, 0.12f), 0.55f * a));
		const ImVec2 edge[5] = {V(L, y), V(L + iw, y), V(L + iw - skew, y + ih), V(L, y + ih), V(L, y)};
		dl->AddPolyline(edge, 5, col(lighten(fc, 0.55f), a), false, 1.6f * s);
		const float cx = L + iw - 40.f * s, cy = y + ih * 0.5f;
		dl->AddLine(V(cx - 5.f * s, cy - 9.f * s), V(cx + 4.f * s, cy), col(kText, a), 2.4f * s);
		dl->AddLine(V(cx + 4.f * s, cy), V(cx - 5.f * s, cy + 9.f * s), col(kText, a), 2.4f * s);
	}
	for (size_t i = 0; i < list.size(); i++) {
		const Item& it = list[i];
		const float y = iy + i * (ih + gap);
		if (in.mouse.x >= L && in.mouse.x <= L + iw && in.mouse.y >= y && in.mouse.y <= y + ih && it.enabled) {
			if (in.mouseMoved) out.hoverFocus = static_cast<int>(i);
			if (in.click) out.clicked.push_back(it.action);
		}
		const bool focus = static_cast<int>(i) == st.focus;
		const uint32_t ink = !it.enabled ? kFaint : focus ? kText : 0xdfe2e7;
		text(dl, fSemi, 23.f * s, V(L + 26.f * s, y + (ih - 23.f * s * 1.33f) * 0.5f + 1.f * s), col(ink, a), board::upper(label(it.action, de)));
		if (it.why == "searching") textR(dl, fBody, 16.f * s, L + iw - 70.f * s, y + 18.f * s, col(kGold2, a), de ? "Suche l\xC3\xA4uft" : "Searching");
	}
	iy += list.size() * (ih + gap);
	// a co-op friend: who searches the next match ("Waiting for ikwy")
	if (!st.searching && nx.stage == 5 && !nx.sub.empty()) text(dl, fSemi, 19.f * s, V(L + 6.f * s, iy + 10.f * s), col(kGold2, a), ellipsize(fSemi, 19.f * s, nx.sub, iw - skew));
	// the search from the end screen: its stage
	if (st.searching) {
		const std::string stage = nx.stage == 4 ? (de ? "Match gefunden" : "Match found")
		                          : nx.stage == 3 ? (de ? "Suche l\xC3\xA4uft  " : "Searching  ") + nextmatch::clock(now - nx.since)
		                                          : (de ? "Suche startet ..." : "Starting the search ...");
		const float y = iy + 10.f * s;
		for (int d = 0; d < 3; d++) {
			const float ph = std::fmod(now / 380.f + d * 0.33f, 1.f);
			dl->AddCircleFilled(V(L + 10.f * s + d * 16.f * s, y + 14.f * s), 4.f * s, col(kGold, (0.3f + 0.7f * std::sin(ph * kPi)) * a), 12);
		}
		text(dl, fSemi, 20.f * s, V(L + 62.f * s, y + 1.f * s), col(kGold2, a), stage);
		if (nx.stage == 4 && !nx.sub.empty()) text(dl, fBody, 17.f * s, V(L + 62.f * s, y + 30.f * s), col(kDim, a), nx.sub);
		if (nx.stage == 3 && nx.waitMs > 0) {
			const float f = std::min(1.f, (now - nx.since) / static_cast<float>(nx.waitMs));
			dl->AddRectFilled(V(L, y + 40.f * s), V(L + iw - skew, y + 44.f * s), col(0xffffff, 0.12f * a), 2.f * s);
			dl->AddRectFilled(V(L, y + 40.f * s), V(L + (iw - skew) * f, y + 44.f * s), col(kGold, a), 2.f * s);
		}
	}

	// ---- right: the panel
	const float PX = ox + 508.f * s + slide, PY = 168.f * s, PW = 1310.f * s, PH = 752.f * s;
	if (PX + PW > W) return;
	const ImVec2 p0(PX, PY), p1(PX + PW, PY + PH);
	glass(dl, p0, p1, 22.f * s, s, a, 0.88f);
	dl->AddRectFilledMultiColor(V(PX + 22.f * s, PY + 1.f), V(PX + PW * 0.5f, PY + 160.f * s), col(sn.cols[0], 0.10f * a), col(sn.cols[0], 0.f), col(sn.cols[0], 0.f), col(sn.cols[0], 0.f));
	dl->AddRectFilledMultiColor(V(PX + PW * 0.5f, PY + 1.f), V(PX + PW - 22.f * s, PY + 160.f * s), col(sn.cols[1], 0.f), col(sn.cols[1], 0.08f * a), col(sn.cols[1], 0.f), col(sn.cols[1], 0.f));
	cornerLight(dl, p0, p1, s, a);
	const float mid = PX + PW * 0.5f;

	// the score on top: two tabs in the teams' colours, over the panel's edge
	{
		const float ty0 = PY - 46.f * s, ty1 = PY + 34.f * s, tw = 236.f * s, sk = 26.f * s, g = 6.f * s;
		for (int t = 0; t < 2; t++) {
			const uint32_t c = sn.cols[t];
			ImVec2 q[4];
			if (t == 0) q[0] = V(mid - tw - g, ty0), q[1] = V(mid + sk * 0.5f - g, ty0), q[2] = V(mid - sk * 0.5f - g, ty1), q[3] = V(mid - tw + sk - g, ty1);
			else q[0] = V(mid + sk * 0.5f + g, ty0), q[1] = V(mid + tw + g, ty0), q[2] = V(mid + tw - sk + g, ty1), q[3] = V(mid - sk * 0.5f + g, ty1);
			for (int e = 3; e >= 1; e--) {
				const float d = e * 3.f * s;
				quad(dl, V(q[0].x - d, q[0].y - d), V(q[1].x + d, q[1].y - d), V(q[2].x + d, q[2].y + d), V(q[3].x - d, q[3].y + d), col(c, 0.07f * a));
			}
			dl->AddConvexPolyFilled(q, 4, col(darken(c, 0.45f), 0.97f * a));
			const ImVec2 hi[4] = {q[0], q[1], lerp(q[1], q[2], 0.5f), lerp(q[0], q[3], 0.5f)};
			dl->AddConvexPolyFilled(hi, 4, col(c, 0.55f * a));
			const ImVec2 edge[5] = {q[0], q[1], q[2], q[3], q[0]};
			dl->AddPolyline(edge, 5, col(lighten(c, 0.45f), a), false, 1.6f * s);
			const float cx = (q[0].x + q[1].x + q[2].x + q[3].x) * 0.25f;
			const std::string n = numText(sn.score[t]);
			textC(dl, fHero, 62.f * s, cx, ty0 - 4.f * s, col(t == winner ? 0xffffff : 0xdde3ec, a), n);
		}
	}

	// the tabs: four, slanted, the one shown in gold
	{
		const float ty = PY + 62.f * s, th = 48.f * s, tw = 226.f * s, sk = 14.f * s, gp = 8.f * s;
		const float total = kPages * tw + (kPages - 1) * gp;
		float tx = mid - total * 0.5f;
		for (int i = 0; i < kPages; i++) {
			const bool on = static_cast<int>(st.page) == i;
			const ImVec2 q[4] = {V(tx + sk, ty), V(tx + tw, ty), V(tx + tw - sk, ty + th), V(tx, ty + th)};
			if (on) {
				for (int e = 3; e >= 1; e--) {
					const float d = e * 3.f * s;
					quad(dl, V(q[0].x - d, q[0].y - d), V(q[1].x + d, q[1].y - d), V(q[2].x + d, q[2].y + d), V(q[3].x - d, q[3].y + d), col(kGold, 0.08f * a));
				}
				dl->AddConvexPolyFilled(q, 4, col(kGold, a));
				const ImVec2 hi[4] = {q[0], q[1], lerp(q[1], q[2], 0.5f), lerp(q[0], q[3], 0.5f)};
				dl->AddConvexPolyFilled(hi, 4, col(kGold2, 0.6f * a));
			} else {
				dl->AddConvexPolyFilled(q, 4, col(0xffffff, 0.05f * a));
				const ImVec2 edge[5] = {q[0], q[1], q[2], q[3], q[0]};
				dl->AddPolyline(edge, 5, col(0xffffff, 0.10f * a), false, 1.f * s);
			}
			const std::string t = board::upper(pageLabel(static_cast<Page>(i), de));
			textC(dl, fSemi, 20.f * s, tx + tw * 0.5f, ty + (th - 20.f * s * 1.33f) * 0.5f, col(on ? kGoldInk : kDim, a), t);
			if (in.click && in.mouse.x >= tx && in.mouse.x <= tx + tw && in.mouse.y >= ty && in.mouse.y <= ty + th) out.clickedPage = i;
			tx += tw + gp;
		}
	}

    drawPage(dl, in, out, PX, PY, PW, PH, s);

	// the page dots, the arrows, LB / RB
	{
		const float py = PY + PH - 34.f * s;
		for (int i = 0; i < kPages; i++) {
			const float x = mid - (kPages - 1) * 9.f * s + i * 18.f * s;
			const bool on = static_cast<int>(st.page) == i;
			dl->AddCircleFilled(V(x, py), (on ? 5.f : 3.5f) * s, col(on ? kGold : 0x8a8e96, (on ? 1.f : 0.6f) * a), 16);
		}
		const float ax = 70.f * s;
		for (int d = -1; d <= 1; d += 2) {
			const float x = mid + d * ax;
			dl->AddLine(V(x - d * 4.f * s, py - 9.f * s), V(x + d * 5.f * s, py), col(kDim, a), 2.2f * s);
			dl->AddLine(V(x + d * 5.f * s, py), V(x - d * 4.f * s, py + 9.f * s), col(kDim, a), 2.2f * s);
			const char* g = d < 0 ? "LB" : "RB";
			const float gw = glyphW(fSemi, 19.f * s, g);
			glyph(dl, fSemi, 19.f * s, V(d < 0 ? x - 26.f * s - gw : x + 26.f * s, py - 12.f * s), g, a);
			if (in.click && std::fabs(in.mouse.x - x) < 24.f * s && std::fabs(in.mouse.y - py) < 20.f * s) out.clickedPage = ((static_cast<int>(st.page) + d) % kPages + kPages) % kPages;
		}
	}

	// the buttons, bottom right
	{
		float hx = W - ox - 40.f * s;
		const float hy = H - 44.f * s;
		auto hintR = [&](const char* g, const std::string& t) {
			const float tw = textW(fBody, 17.f * s, t);
			hx -= tw;
			text(dl, fBody, 17.f * s, V(hx, hy), col(kDim, a), t);
			const float gw = glyphW(fSemi, 19.f * s, g);
			hx -= gw + 10.f * s;
			glyph(dl, fSemi, 19.f * s, V(hx, hy - 3.f * s), g, a);
			hx -= 30.f * s;
		};
		hintR("A", de ? "Ausw\xC3\xA4hlen" : "Select");
	}
}

}  // namespace

void draw(ImDrawList* dl, const DrawIn& in, DrawOut& out) {
	if (in.st->ctx == Context::Pause) drawPause(dl, in, out);
	else if (in.profile->kind == "ranked" && !in.profile->report.people.empty()) drawRanked(dl,in,out);
    else drawPost(dl, in, out);
}

}  // namespace gamemenu
}  // namespace rlcc
