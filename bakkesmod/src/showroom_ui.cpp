// The showroom stage, drawn (render thread): the background dimmed around the car, a round platform under it with a
// glowing rim and turntable marks, and a small bar at the top of the free part (turntable on/off, reset view). The points come
// projected from the game thread (showroom.cpp, drawStageCanvas); everything is drawn on ImGui's background list,
// so it is behind every window but over the game picture. The car stands in front of the platform: every piece of
// the platform is clipped against the car's outline on screen: the convex hull of its shape (stage::carShape: the
// wheels standing on the floor, the rounded body above them). Only the floor behind the car is hidden: a ray that
// meets the floor there has passed through the car first.
#include "imgui.h"

#include "plugin.h"
#include "perf.h"
#include "ui_kit.h"

#include <cmath>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using namespace ui;
using stage::CV;
using stage::Poly;
using stage::V2;

namespace {

ImU32 toCol(const float c[4]) {
	auto b = [](float v) { return static_cast<int>(std::lround(std::max(0.f, std::min(1.f, v)) * 255.f)); };
	return IM_COL32(b(c[0]), b(c[1]), b(c[2]), b(c[3]));
}

CV cv(V2 p, uint32_t hex, float a) {
	CV v;
	v.p = p;
	v.c[0] = ((hex >> 16) & 255) / 255.f;
	v.c[1] = ((hex >> 8) & 255) / 255.f;
	v.c[2] = (hex & 255) / 255.f;
	v.c[3] = a;
	return v;
}

CV shade(CV v, float k) {
	for (int i = 0; i < 3; i++) v.c[i] *= k;
	return v;
}

/** convex polygons with a colour per corner, straight into a draw list */
struct Mesh {
	ImDrawList* dl;
	ImVec2 uv;
	const std::vector<std::vector<V2>>* hulls = nullptr;  // clip against these (the car's parts), when set

	void raw(const Poly& p) {
		int n = static_cast<int>(p.size());
		if (n < 3) return;
		dl->PrimReserve((n - 2) * 3, n);
		unsigned int base = dl->_VtxCurrentIdx;
		for (auto& v : p) dl->PrimWriteVtx(ImVec2(v.p.x, v.p.y), uv, toCol(v.c));
		for (int k = 1; k < n - 1; k++) {
			dl->PrimWriteIdx(static_cast<ImDrawIdx>(base));
			dl->PrimWriteIdx(static_cast<ImDrawIdx>(base + k));
			dl->PrimWriteIdx(static_cast<ImDrawIdx>(base + k + 1));
		}
	}
	void poly(const Poly& p) {
		if (!hulls) return raw(p);
		for (auto& piece : stage::outsideHulls(p, *hulls)) raw(piece);
	}
	void quad(CV a, CV b, CV c, CV d) { poly(Poly{a, b, c, d}); }
	void tri(CV a, CV b, CV c) { poly(Poly{a, b, c}); }
};

/**
 * The foot of every wheel goes dark, down to the platform: on grass the blades of the pitch stand in front of it,
 * inside the wheel's outline where the platform is not drawn. A wheel behind the car stays behind it.
 */
void wheelShadows(Mesh& m, const std::vector<std::vector<V2>>& parts, const std::vector<int>& pieces) {
	struct Foot {
		size_t part;
		float top, bottom;
	};
	std::vector<Foot> feet;
	for (size_t i = 0; i < parts.size() && i < pieces.size(); i++) {
		if (pieces[i] != 12 || parts[i].size() < 3) continue;  // a wheel (stage::carShape)
		Foot f{i, 1e9f, -1e9f};
		for (const V2& p : parts[i]) f.top = std::min(f.top, p.y), f.bottom = std::max(f.bottom, p.y);
		if (f.bottom - f.top > 4.f) feet.push_back(f);
	}
	std::sort(feet.begin(), feet.end(), [](const Foot& a, const Foot& b) { return a.bottom > b.bottom; });
	const auto* before = m.hulls;
	std::vector<std::vector<V2>> front;
	for (size_t i = 0; i < parts.size() && i < pieces.size(); i++)
		if (pieces[i] != 12) front.push_back(parts[i]);
	for (size_t n = 0; n < feet.size(); n++) {
		const std::vector<V2>& hull = parts[feet[n].part];
		auto across = [&hull](float y, float* l, float* r) {
			*l = 1e9f, *r = -1e9f;
			for (size_t k = 0; k < hull.size(); k++) {
				const V2 a = hull[k], b = hull[(k + 1) % hull.size()];
				if ((a.y < y && b.y < y) || (a.y > y && b.y > y)) continue;
				const float t = std::fabs(b.y - a.y) < 1e-3f ? 0.f : (y - a.y) / (b.y - a.y);
				for (float x : {a.x + (b.x - a.x) * t, std::fabs(b.y - a.y) < 1e-3f ? b.x : a.x + (b.x - a.x) * t}) *l = std::min(*l, x), *r = std::max(*r, x);
			}
			return *r > *l;
		};
		m.hulls = n < 2 ? nullptr : &front;
		const float h = feet[n].bottom - feet[n].top, from = feet[n].bottom - h * 0.46f;
		constexpr int kSteps = 9;
		auto dark = [](float t) { return 0.97f * stage::smoothstep(0.f, 0.5f, t); };
		for (int k = 0; k < kSteps; k++) {
			const float t0 = static_cast<float>(k) / kSteps, t1 = static_cast<float>(k + 1) / kSteps;
			const float y0 = from + (feet[n].bottom - from) * t0, y1 = from + (feet[n].bottom - from) * t1 - (k + 1 == kSteps ? 0.05f : 0.f);
			float l0, r0, l1, r1;
			if (!across(y0, &l0, &r0) || !across(y1, &l1, &r1)) continue;
			m.quad(cv({l0, y0}, 0x090b0f, dark(t0)), cv({r0, y0}, 0x090b0f, dark(t0)), cv({r1, y1}, 0x090b0f, dark(t1)), cv({l1, y1}, 0x090b0f, dark(t1)));
		}
		if (n < 2) front.push_back(hull);
	}
	m.hulls = before;
}

void addTo(std::atomic<float>& a, float d) {
	float o = a.load();
	while (!a.compare_exchange_weak(o, o + d)) {
	}
}

}  // namespace

// ------------------------------------------------------------------ mouse: drag to turn, wheel to zoom

void RLCareerCore::stageMouse() {
	ImGuiIO& io = ImGui::GetIO();
	float panelX = editorLeft_.load() * io.DisplaySize.x;
	// ImGui does not want the mouse when it is over no window (and a press there stays ours while it is held)
	bool free = !io.WantCaptureMouse && io.MousePos.x >= 0 && io.MousePos.y >= 0 && io.MousePos.x < panelX;
	int64_t now = nowMs();
	if (free && ImGui::IsMouseClicked(0)) stageDrag_ = true;
	if (!io.MouseDown[0]) stageDrag_ = false;
	userHolding_ = stageDrag_;
	if (stageDrag_ && (io.MouseDelta.x != 0.f || io.MouseDelta.y != 0.f)) {
		float freeW = std::max(240.f, panelX);
		addTo(userSpin_, -io.MouseDelta.x * 200.f / freeW);  // across the free part: a bit more than half a turn
		addTo(userElev_, io.MouseDelta.y * 45.f / std::max(240.f, io.DisplaySize.y));
		userAt_ = now;
	}
	if (free && io.MouseWheel != 0.f) {
		addTo(userZoom_, -io.MouseWheel * 0.1f);
		userAt_ = now;
	}
	if (free && ImGui::IsMouseDoubleClicked(0)) resetView_ = true;
}

// ------------------------------------------------------------------ the stage behind the windows

void RLCareerCore::renderStage() {
	perf::Scope t(perf::Stage);
	stage::Shot s;
	{
		std::lock_guard<std::mutex> lk(stageMx_);
		if (!stageShot_.valid) return;
		s = stageShot_;
	}
	if (nowMs() - s.at > 400 || s.cw <= 0 || s.ch <= 0 || s.segs < 3 || s.rest.size() < 8) return;
	ImGuiIO& io = ImGui::GetIO();
	const float sx = io.DisplaySize.x / s.cw, sy = io.DisplaySize.y / s.ch;
	auto S = [&](V2& p) { p.x *= sx, p.y *= sy; };
	S(s.target), S(s.center);
	for (auto* list : {&s.box, &s.rest, &s.rings, &s.lip, &s.ticks})
		for (auto& p : *list) S(p);
	const std::vector<V2> hull = stage::convexHull(s.box), rest = stage::convexHull(s.rest);
	const float u = uiScale_;
	Mesh m{ImGui::GetBackgroundDrawList(), ImGui::GetFontTexUvWhitePixel()};

	// 1) the arena dims away from the car: an ellipse around the car and its platform stays clear, the dark
	// grows from there to its full strength three quarters of the way to the farthest corner of the screen
	const bool scene = igScene_;  // the hub's background: cool light instead of gold, the arena stays bright
	const uint32_t kGold = scene ? igGlow_.load() : ui::kGold;
	// the rim's bright middle: the light's colour, nearly white
	const auto pale = [](uint32_t c) {
		uint32_t out = 0;
		for (int sh : {16, 8, 0}) out |= (255u - (255u - (c >> sh & 255u)) / 6u) << sh;
		return out;
	};
	const uint32_t kGold2 = scene ? pale(kGold) : ui::kGold2;
	const float dimNow = scene ? igTint_.load() : dim_;
	if (dimNow > 0.01f) {
		V2 c = s.target;
		const float wide = 1.35f;
		auto metric = [&](V2 p) { return std::hypot((p.x - c.x) / wide, p.y - c.y); };
		float k = 0;
		for (auto& p : rest) k = std::max(k, metric(p));
		if (platformOn_)
			for (size_t i = s.rings.size() - static_cast<size_t>(s.segs); i < s.rings.size(); i++) k = std::max(k, metric(s.rings[i]));
		float ry0 = k * 1.04f + 10.f * u;
		float corner = 0;
		for (V2 p : {V2{0, 0}, V2{io.DisplaySize.x, 0}, V2{0, io.DisplaySize.y}, V2{io.DisplaySize.x, io.DisplaySize.y}}) corner = std::max(corner, metric(p));
		float spread = std::max((corner - ry0) * 0.75f, 80.f * u);  // full strength a little before the corner
		const float ts[] = {0.f, 0.12f, 0.25f, 0.4f, 0.55f, 0.7f, 0.85f, 1.f};
		const int n = 64;
		auto at = [&](float ry, int i) {
			float a = i * 2.f * stage::kPi / n;
			return V2{c.x + std::cos(a) * ry * wide, c.y + std::sin(a) * ry};
		};
		const uint32_t ink = scene ? igInk_.load() : 0x05070a;  // the scene: evening blue
		float strength = std::min(0.92f, dimNow);
		for (size_t r = 0; r + 1 < sizeof ts / sizeof ts[0]; r++) {
			float r0 = ry0 + spread * ts[r], r1 = ry0 + spread * ts[r + 1];
			float a0 = stage::vignetteAlpha(ts[r], strength), a1 = stage::vignetteAlpha(ts[r + 1], strength);
			for (int i = 0; i < n; i++)
				m.raw(Poly{cv(at(r0, i), ink, a0), cv(at(r1, i), ink, a1), cv(at(r1, i + 1), ink, a1), cv(at(r0, i + 1), ink, a0)});
		}
		// and everything further out (the clip rectangle ends it at the screen's edge)
		float rIn = ry0 + spread, rOut = rIn + std::max(io.DisplaySize.x, io.DisplaySize.y) * 3.f;
		for (int i = 0; i < n; i++)
			m.raw(Poly{cv(at(rIn, i), ink, strength), cv(at(rOut, i), ink, strength), cv(at(rOut, i + 1), ink, strength), cv(at(rIn, i + 1), ink, strength)});
	}
	if (!platformOn_ && !scene) return;
	// 2) the platform. Ring r, point k: rings[r * segs + k]
	const auto& radii = stage::platformRadii();
	const int segs = s.segs, nr = static_cast<int>(radii.size());
	if (static_cast<int>(s.rings.size()) != nr * segs || static_cast<int>(s.lip.size()) != segs) return;
	auto ringIndex = [&](float r) {
		for (int i = 0; i < nr; i++)
			if (std::fabs(radii[static_cast<size_t>(i)] - r) < 1e-4f) return i;
		return -1;
	};
	const int iRimIn = ringIndex(stage::kRimInner), iRim = ringIndex(1.f), iGlow = nr - 1;
	const int iBand0 = ringIndex(0.715f), iBand1 = ringIndex(0.725f), iGlowIn = ringIndex(0.93f);
	if (iRimIn < 0 || iRim < 0 || iBand0 < 0 || iBand1 < 0 || iGlowIn < 0) return;
	auto P = [&](int r, int k) { return s.rings[static_cast<size_t>(r * segs + (k % segs))]; };
	// the car's parts, each convex: the floor between the wheels under the car stays visible
	std::vector<std::vector<V2>> parts;
	size_t at = 0;
	for (int n : s.pieces) {
		if (n <= 0 || at + static_cast<size_t>(n) > s.box.size()) break;
		parts.push_back(stage::convexHull(std::vector<V2>(s.box.begin() + at, s.box.begin() + at + n)));
		at += static_cast<size_t>(n);
	}
	if (at != s.box.size()) parts = {hull};
	// what stands in front of the platform: from the game's own depth, to the pixel; else the car's guessed outline
	for (depth::Floor* f : {&s.floor, &s.top}) f->a /= sx, f->b /= sy;
	bool exact;
	{
		perf::Scope d(perf::Depth);
		exact = igMask_.ready(io.Fonts->TexID, io.DisplaySize.x, io.DisplaySize.y, s.floor, s.top);
	}
	const std::string said = igMask_.takeLog();
	if (!said.empty()) logLine(said);
	if (exact) igMask_.begin(m.dl);
	else m.hulls = &parts;

	// a little darker right around the car: it stands on the platform
	auto disc = [&](V2 p, float r) {
		float t = stage::smoothstep(0.f, 1.f, r);
		const uint32_t mid = 0x2c313b, edge = 0x14171d;
		CV v = cv(p, mid, 0.96f);
		CV e = cv(p, edge, 0.96f);
		for (int i = 0; i < 3; i++) v.c[i] += (e.c[i] - v.c[i]) * t;
		float d = hull.size() < 3 ? 1e6f : stage::hullDistance(hull, p);
		return shade(v, 0.55f + 0.45f * stage::smoothstep(0.f, 34.f * u, d));
	};

	// the edge, on the side facing the camera
	for (int k = 0; k < segs; k++) {
		if (!s.facing[static_cast<size_t>(k)]) continue;
		int k1 = (k + 1) % segs;
		m.quad(cv(P(iRim, k), 0x1b1f26, 0.97f), cv(P(iRim, k1), 0x1b1f26, 0.97f), cv(s.lip[static_cast<size_t>(k1)], 0x08090c, 0.97f),
		       cv(s.lip[static_cast<size_t>(k)], 0x08090c, 0.97f));
	}
	// the disc, up to the rim
	for (int k = 0; k < segs; k++) m.tri(disc(s.center, 0.f), disc(P(0, k), radii[0]), disc(P(0, k + 1), radii[0]));
	for (int r = 0; r < iRimIn; r++)
		for (int k = 0; k < segs; k++)
			m.quad(disc(P(r, k), radii[static_cast<size_t>(r)]), disc(P(r + 1, k), radii[static_cast<size_t>(r + 1)]),
			       disc(P(r + 1, k + 1), radii[static_cast<size_t>(r + 1)]), disc(P(r, k + 1), radii[static_cast<size_t>(r)]));
	if (scene && !exact) wheelShadows(m, parts, s.pieces);
	// a fine inner ring, the light along the rim, the turntable marks, the rim, its glow on the floor
	for (int k = 0; k < segs; k++)
		m.quad(cv(P(iBand0, k), kGold, 0.3f), cv(P(iBand1, k), kGold, 0.3f), cv(P(iBand1, k + 1), kGold, 0.3f), cv(P(iBand0, k + 1), kGold, 0.3f));
	for (int k = 0; k < segs; k++)
		m.quad(cv(P(iGlowIn, k), kGold, 0.f), cv(P(iRimIn, k), kGold, 0.32f), cv(P(iRimIn, k + 1), kGold, 0.32f), cv(P(iGlowIn, k + 1), kGold, 0.f));
	for (size_t t = 0; t + 3 < s.ticks.size() && t / 4 < s.major.size(); t += 4) {
		float a = s.major[t / 4] ? 0.8f : 0.38f;
		m.quad(cv(s.ticks[t], kGold2, a), cv(s.ticks[t + 1], kGold2, a), cv(s.ticks[t + 2], kGold2, a), cv(s.ticks[t + 3], kGold2, a));
	}
	for (int k = 0; k < segs; k++)
		m.quad(cv(P(iRimIn, k), kGold2, 0.95f), cv(P(iRim, k), kGold, 0.95f), cv(P(iRim, k + 1), kGold, 0.95f), cv(P(iRimIn, k + 1), kGold2, 0.95f));
	for (int k = 0; k < segs; k++)
		m.quad(cv(P(iRim, k), kGold, 0.45f), cv(P(iGlow, k), kGold, 0.f), cv(P(iGlow, k + 1), kGold, 0.f), cv(P(iRim, k + 1), kGold, 0.45f));
	if (exact) igMask_.end(m.dl);
}

// ------------------------------------------------------------------ the bar over the car

void RLCareerCore::renderStageBar() {
	ImGuiIO& io = ImGui::GetIO();
	const float s = uiScale_;
	float panelX = editorLeft_.load() * io.DisplaySize.x;
	// at the top of the free part: the game's own HUD (camera hint bottom left, boost meter bottom right) is at the
	// bottom, and the SDK has no safe way to hide it
	ImGui::SetNextWindowPos(ImVec2(std::max(10.f * s, panelX * 0.5f), 24.f * s), ImGuiCond_Always, ImVec2(0.5f, 0.f));
	ImGui::SetNextWindowBgAlpha(0.78f);
	ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(10.f * s, 8.f * s));
	ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 24.f * s);
	const ImGuiWindowFlags flags = ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoSavedSettings |
	                               ImGuiWindowFlags_NoFocusOnAppearing | ImGuiWindowFlags_NoNav | ImGuiWindowFlags_NoMove;
	if (ImGui::Begin("##rlcc_stage", nullptr, flags)) {
		ImFont* body = ImGui::GetFont();
		ImFont* small = fontSmall_ ? fontSmall_ : body;
		float h = 34.f * s;
		if (pill("stage_turn", tr("Drehteller", "Turntable"), autoRotate_, autoRotate_ ? rgb(kGold) : rgb(kFaint), h, body)) {
			autoRotate_ = !autoRotate_;
			std::string v = autoRotate_ ? "1" : "0";
			gameWrapper->Execute([this, v](GameWrapper*) { cvarManager->getCvar("rlcc_showroom_rotate").setValue(v); });
		}
		if (ImGui::IsItemHovered()) ImGui::SetTooltip("%s", tr("Das Auto dreht sich langsam", "The car turns slowly"));
		ImGui::SameLine(0, 8.f * s);
		if (button("stage_reset", tr("Ansicht zurücksetzen", "Reset view"), false, h, body)) resetView_ = true;
		ImGui::SameLine(0, 14.f * s);
		std::string hint = pad_.connected ? tr("R-Stick drehen  ·  Trigger zoomen  ·  L3 zurück", "R-stick turn  ·  triggers zoom  ·  L3 reset")
		                                  : tr("Ziehen: drehen  ·  Mausrad: zoomen", "Drag: turn  ·  wheel: zoom");
		ImVec2 p = ImGui::GetCursorScreenPos();
		ImVec2 ts = small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, hint.c_str());
		ImGui::GetWindowDrawList()->AddText(small, small->FontSize, ImVec2(p.x, p.y + (h - ts.y) * 0.5f), rgb(kDim), hint.c_str());
		ImGui::Dummy(ImVec2(ts.x + 6.f * s, h));
	}
	ImGui::End();
	ImGui::PopStyleVar(2);
}

}  // namespace rlcc
