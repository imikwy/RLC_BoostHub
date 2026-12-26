// The editor window (ImGui, render thread). Dark graphite with gold, like BoostHub in the hub:
//
//   +-------------------------------------------------------------------------------------+
//   | BOOSTHUB · CAR EDITOR                         [● Blue] [● Orange]  Showroom  ✕ |
//   | Preset name ●                                      ● Live on your car                |
//   |-------------------+-----------------------------------------------------------------|
//   | Body         pic  | [ search …                       ]   [x] Only for Octane  312   |
//   | Decal        pic  | +------+ +------+ +------+ +------+ +------+                    |
//   | Wheels       pic  | | pic  | | pic  | | pic  | | pic  | | pic  |   ...              |
//   | ...               | | name | | name | | name | | name | | name |                    |
//   | Colours           | +------+ +------+ ...                                           |
//   |                   | Paint: ( ) ( ) ( ) ( ) ...                                      |
//   |-------------------+-----------------------------------------------------------------|
//   | LB/RB category · A pick · X team · Y save                      [Cancel] [Save …]    |
//   +-------------------------------------------------------------------------------------+
//
// The window sits on the right; in the showroom the camera keeps the car on the left half of the screen.
// Moving over a tile shows it on the car, clicking (or A) puts it on the preset.
#include "imgui.h"
#include "imgui_internal.h"

#include "plugin.h"
#include "freeze.h"
#include "perf.h"
#include "fonts.h"
#include "ui_kit.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;
using namespace ui;

namespace {

struct Swatch {
	const char* hex;
	const char* de;
	const char* en;
};
// body colours (the hub's own palette, look.js SWATCHES): presets look the same in the hub and here
const Swatch kSwatches[] = {
    {"#1d3f9e", "Königsblau", "Royal blue"}, {"#2f6fe0", "Blau", "Blue"},        {"#57b5f0", "Himmelblau", "Sky blue"},  {"#1fa7a0", "Türkis", "Teal"},
    {"#2e8b57", "Grün", "Green"},            {"#8ee53f", "Limette", "Lime"},      {"#f3d33b", "Gelb", "Yellow"},          {"#f0a020", "Bernstein", "Amber"},
    {"#f08a24", "Orange", "Orange"},         {"#e2571e", "Rotorange", "Red orange"}, {"#c41e2a", "Rot", "Red"},           {"#7a1430", "Bordeaux", "Burgundy"},
    {"#f07ab5", "Pink", "Pink"},             {"#8d4fc4", "Violett", "Purple"},    {"#3b2a6b", "Indigo", "Indigo"},        {"#8a3b1c", "Braun", "Brown"},
    {"#d9c08c", "Sand", "Sand"},             {"#f2f2f0", "Weiss", "White"},       {"#c8ccd2", "Silber", "Silver"},        {"#8b8d91", "Grau", "Grey"},
    {"#3a3d42", "Anthrazit", "Charcoal"},    {"#161616", "Schwarz", "Black"},
};
// item paints 1..18 (RL's order), swatch colours as in the hub (look.js PAINTS)
const Swatch kPaints[] = {
    {"#c41e2a", "Karminrot", "Crimson"},     {"#8ee53f", "Limette", "Lime"},        {"#161616", "Schwarz", "Black"},      {"#5ec8f2", "Himmelblau", "Sky Blue"},
    {"#3557c9", "Kobalt", "Cobalt"},         {"#8a3b1c", "Siena", "Burnt Sienna"},  {"#2f7a3a", "Waldgrün", "Forest Green"}, {"#8d4fc4", "Violett", "Purple"},
    {"#f07ab5", "Pink", "Pink"},             {"#f08a24", "Orange", "Orange"},       {"#8b8d91", "Grau", "Grey"},          {"#f2f2f0", "Titanweiss", "Titanium White"},
    {"#f3d33b", "Safran", "Saffron"},        {"#d9ad3c", "Gold", "Gold"},           {"#e3a698", "Roségold", "Rose Gold"}, {"#ece3c4", "Weissgold", "White Gold"},
    {"#2b2b2f", "Onyx", "Onyx"},             {"#c8ccd2", "Platin", "Platinum"},
};

uint32_t hexOf(const std::string& h) {
	auto c = hexToRgb(h);
	return c ? (static_cast<uint32_t>((*c)[0]) << 16) | ((*c)[1] << 8) | (*c)[2] : 0x808080;
}

}  // namespace

// ------------------------------------------------------------------ frame

void RLCareerCore::Render() {
	freeze::Step step(freeze::Draw, "our drawing");
	perf::Scope t(perf::Render);
	std::unique_lock<std::recursive_mutex> lk(mx_, std::defer_lock);
	{
		perf::Scope w(perf::Lock);
		freeze::Step wait(freeze::Draw, "our drawing (waiting for the lock)");
		lk.lock();
	}
	const int64_t now = nowMs();
	const bool chatOn = where_ == Where::Offline &&
		((qc_.group >= 0 && qc_.until + 180 > now) || (qc_.closedAt > 0 && now - qc_.closedAt < 180));
	if (!ed_.open && !igOn_ && !notice_.on && !chatOn && nm_.stage == nextmatch::Stage::Off && gms_.shown == gamemenu::Shown::Closed && !(board_.on && boardLive_.show) && !(stream_.on && streamShow_) && !(casterOn_ && casterShow_)) return;
	float screen = ImGui::GetIO().DisplaySize.y > 0 ? ImGui::GetIO().DisplaySize.y / 1080.f : 1.f;
	uiScale_ = std::max(0.75f, std::min(2.2f, screen)) * std::max(0.7f, std::min(2.f, uiScaleSetting_));
	if (!fontsHealed_) {
		fontsHealed_ = true;
		if (const int n = healFonts()) logLine("fonts: " + std::to_string(n) + " of an older version of the plugin repaired");
	}
	loadFonts();
	if (igOn_ && !ed_.open) return renderIngame();  // the hub over the game: everything else is part of its page
	noticeStacked_ = 0.f;  // the notices of this frame stack from their spot on
	renderBoard();         // the scoreboard (board_game.cpp): the notices at the top centre go under it
	renderStream();        // LIVE, viewers and chat while the user streams (stream_game.cpp), at its own spot
	renderCaster();        // the casters' captions at the bottom centre (caster_game.cpp)
	renderNotice();  // the match notices (forfeit_game.cpp, kickoff_game.cpp): over everything, also without the editor
	renderChat();    // quick chat overlay (quick_chat.inl)
	if (gamemenu::visible(gms_)) {
		renderGameMenu();  // our pause and end menu (gamemenu_ui.cpp): over everything, the notices under it go
		return;
	}
	renderNextMatch();  // the next ranked match from in game (nextmatch_game.cpp)
	if (!ed_.open) return;
	thumbLoadsThisFrame_ = 0;
	forwardMenuKeys();
	pollPad();
	pushTheme();
	const bool stageOn = showroom_;
	if (stageOn) {
		stageMouse();
		renderStage();
	}
	renderEditor();
	if (stageOn && ed_.open) renderStageBar();
	popTheme();
	requestThumbs();
}

void RLCareerCore::pushTheme() {
	ImGuiStyle& st = ImGui::GetStyle();
	(void)st;
	const float s = uiScale_;
	ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_ChildRounding, 10.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_FrameRounding, 8.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_PopupRounding, 10.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(20.f * s, 16.f * s));
	ImGui::PushStyleVar(ImGuiStyleVar_FramePadding, ImVec2(12.f * s, 9.f * s));
	ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing, ImVec2(10.f * s, 10.f * s));
	ImGui::PushStyleVar(ImGuiStyleVar_ScrollbarSize, 12.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_ScrollbarRounding, 6.f * s);
	ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.f);
	ImGui::PushStyleVar(ImGuiStyleVar_ChildBorderSize, 0.f);
	ImGui::PushStyleVar(ImGuiStyleVar_FrameBorderSize, 1.f);
	ImGui::PushStyleColor(ImGuiCol_WindowBg, rgbv(kBg, 0.97f));
	ImGui::PushStyleColor(ImGuiCol_ChildBg, rgbv(kSurface, 0.f));
	ImGui::PushStyleColor(ImGuiCol_PopupBg, rgbv(kSurface, 0.99f));
	ImGui::PushStyleColor(ImGuiCol_Border, rgbv(kLine));
	ImGui::PushStyleColor(ImGuiCol_Text, rgbv(kText));
	ImGui::PushStyleColor(ImGuiCol_TextDisabled, rgbv(kFaint));
	ImGui::PushStyleColor(ImGuiCol_FrameBg, rgbv(kSurface2));
	ImGui::PushStyleColor(ImGuiCol_FrameBgHovered, rgbv(kSurface3));
	ImGui::PushStyleColor(ImGuiCol_FrameBgActive, rgbv(kSurface3));
	ImGui::PushStyleColor(ImGuiCol_Button, rgbv(kSurface2));
	ImGui::PushStyleColor(ImGuiCol_ButtonHovered, rgbv(kSurface3));
	ImGui::PushStyleColor(ImGuiCol_ButtonActive, rgbv(kGold, 0.35f));
	ImGui::PushStyleColor(ImGuiCol_Header, rgbv(kGold, 0.16f));
	ImGui::PushStyleColor(ImGuiCol_HeaderHovered, rgbv(kSurface3));
	ImGui::PushStyleColor(ImGuiCol_HeaderActive, rgbv(kGold, 0.25f));
	ImGui::PushStyleColor(ImGuiCol_CheckMark, rgbv(kGold));
	ImGui::PushStyleColor(ImGuiCol_SliderGrab, rgbv(kGold));
	ImGui::PushStyleColor(ImGuiCol_SliderGrabActive, rgbv(kGold2));
	ImGui::PushStyleColor(ImGuiCol_ScrollbarBg, rgbv(kBg, 0.f));
	ImGui::PushStyleColor(ImGuiCol_ScrollbarGrab, rgbv(kSurface3));
	ImGui::PushStyleColor(ImGuiCol_ScrollbarGrabHovered, rgbv(kLine));
	ImGui::PushStyleColor(ImGuiCol_ScrollbarGrabActive, rgbv(kGold, 0.6f));
	ImGui::PushStyleColor(ImGuiCol_ModalWindowDimBg, rgbv(0x000000, 0.55f));
	ImGui::PushStyleColor(ImGuiCol_NavHighlight, rgbv(kGold));
	ImGui::PushStyleColor(ImGuiCol_TextSelectedBg, rgbv(kGold, 0.35f));
	ImGui::PushStyleColor(ImGuiCol_Separator, rgbv(kLine));
	if (fontBody_) ImGui::PushFont(fontBody_);
}

void RLCareerCore::popTheme() {
	if (fontBody_) ImGui::PopFont();
	ImGui::PopStyleColor(26);
	ImGui::PopStyleVar(12);
}

void RLCareerCore::renderEditor() {
	ImGuiIO& io = ImGui::GetIO();
	const float s = uiScale_;
	ImVec2 size(std::min(io.DisplaySize.x * 0.56f, 1180.f * s), std::min(io.DisplaySize.y * 0.9f, 860.f * s));
	size.x = std::max(size.x, std::min(io.DisplaySize.x - 40.f, 760.f * s));
	ImGui::SetNextWindowSize(size, ImGuiCond_Appearing);
	ImGui::SetNextWindowPos(ImVec2(io.DisplaySize.x - 28.f * s, io.DisplaySize.y * 0.5f), ImGuiCond_Appearing, ImVec2(1.f, 0.5f));
	ImGui::SetNextWindowSizeConstraints(ImVec2(700.f * s, 520.f * s), ImVec2(io.DisplaySize.x, io.DisplaySize.y));
	bool keep = true;
	if (!ImGui::Begin("BoostHub###rlcc_editor", &keep, ImGuiWindowFlags_NoCollapse | ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse)) {
		editorLeft_ = 1.f;
		ImGui::End();
		return;
	}
	if (io.DisplaySize.x > 0) editorLeft_ = std::max(0.3f, std::min(1.f, ImGui::GetWindowPos().x / io.DisplaySize.x));
	if (!fontBody_) ImGui::SetWindowFontScale(1.3f * s);

	float w = ImGui::GetContentRegionAvail().x;
	renderHeader(w);
	float footer = 58.f * s;
	float bodyH = ImGui::GetContentRegionAvail().y - footer - ImGui::GetStyle().ItemSpacing.y;
	float slotsW = std::max(230.f * s, std::min(300.f * s, w * 0.27f));
	ImGui::BeginChild("slots", ImVec2(slotsW, bodyH), false, ImGuiWindowFlags_NoScrollbar);
	renderSlots(slotsW, bodyH);
	ImGui::EndChild();
	ImGui::SameLine(0, 14.f * s);
	ImGui::BeginChild("right", ImVec2(0, bodyH), false, ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_NoScrollWithMouse);
	float rw = ImGui::GetContentRegionAvail().x;
	if (ed_.slot == "colors") renderColours(rw, bodyH);
	else renderItems(rw, bodyH);
	ImGui::EndChild();
	renderFooter(w);
	renderSaveDialog();
	renderDiscardDialog();
	ImGui::End();

	if (!keep || padCancel_) {
		padCancel_ = false;
		if (ed_.work == ed_.original) closeEditor(false);
		else ed_.discardOpen = true;
	}
}

// ------------------------------------------------------------------ header

void RLCareerCore::renderHeader(float w) {
	const float s = uiScale_;
	ImFont* body = ImGui::GetFont();
	ImFont* big = fontBig_ ? fontBig_ : body;
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImDrawList* dl = ImGui::GetWindowDrawList();
	ImVec2 p = ImGui::GetCursorScreenPos();

	dl->AddText(small, small->FontSize, p, rgb(kGold), tr("BOOSTHUB  ·  AUTO-EDITOR", "BOOSTHUB  ·  CAR EDITOR"));
	std::string name = ed_.work.name;
	bool dirty = !(ed_.work == ed_.original);
	float nameY = p.y + small->FontSize + 4.f * s;
	dl->AddText(big, big->FontSize, ImVec2(p.x, nameY), rgb(kText), ellipsize(big, big->FontSize, name, w * 0.42f).c_str());
	float nx = p.x + std::min(w * 0.42f, big->CalcTextSizeA(big->FontSize, FLT_MAX, 0.f, name.c_str()).x) + 10.f * s;
	if (dirty) dl->AddCircleFilled(ImVec2(nx + 5.f * s, nameY + big->FontSize * 0.55f), 5.f * s, rgb(kGold));
	if (ed_.target < 0) dl->AddText(small, small->FontSize, ImVec2(nx + (dirty ? 18.f * s : 0.f), nameY + big->FontSize * 0.3f), rgb(kFaint), tr("neu", "new"));

	// right: the teams, the showroom, close
	float h = 38.f * s;
	float right = p.x + w;
	ImFont* f = body;
	std::string lb = tr("Blau", "Blue"), lo = tr("Orange", "Orange"), ls = tr("Showroom", "Showroom");
	auto pillW = [&](const std::string& l, bool dot) { return f->CalcTextSizeA(f->FontSize, FLT_MAX, 0.f, l.c_str()).x + h * (dot ? 1.25f : 0.8f); };
	float xClose = right - h;
	float xShow = xClose - 12.f * s - pillW(ls, false);
	float xOrange = xShow - 18.f * s - pillW(lo, true);
	float xBlue = xOrange - 8.f * s - pillW(lb, true);
	float y = p.y + 4.f * s;
	ImGui::SetCursorScreenPos(ImVec2(xBlue, y));
	if (pill("team_blue", lb, !ed_.orange, rgb(kBlue), h, f) && ed_.orange) {
		ed_.orange = false;
		ed_.hover.reset();
		previewNow();
		if (pending_) pending_->at = 0;
	}
	ImGui::SetCursorScreenPos(ImVec2(xOrange, y));
	if (pill("team_orange", lo, ed_.orange, rgb(kOrange), h, f) && !ed_.orange) {
		ed_.orange = true;
		ed_.hover.reset();
		previewNow();
		if (pending_) pending_->at = 0;
	}
	ImGui::SetCursorScreenPos(ImVec2(xShow, y));
	if (pill("showroom", ls, showroom_, 0, h, f)) toggleShowroom();
	if (ImGui::IsItemHovered())
		ImGui::SetTooltip("%s", tr("Das Auto steht auf einer Drehbühne links neben dem Editor (nur im Freeplay)",
		                           "The car stands on a turntable left of the editor (freeplay only)"));
	ImGui::SetCursorScreenPos(ImVec2(xClose, y));
	{
		ImVec2 c = ImGui::GetCursorScreenPos();
		bool hit = ImGui::InvisibleButton("close", ImVec2(h, h));
		bool hov = ImGui::IsItemHovered();
		dl->AddCircleFilled(ImVec2(c.x + h * 0.5f, c.y + h * 0.5f), h * 0.5f, hov ? rgb(kSurface3) : rgb(kSurface2));
		float k = h * 0.18f;
		ImVec2 m(c.x + h * 0.5f, c.y + h * 0.5f);
		dl->AddLine(ImVec2(m.x - k, m.y - k), ImVec2(m.x + k, m.y + k), rgb(kText), 2.f * s);
		dl->AddLine(ImVec2(m.x - k, m.y + k), ImVec2(m.x + k, m.y - k), rgb(kText), 2.f * s);
		if (hit) padCancel_ = true;
	}

	// the live state, under the teams
	std::string live;
	ImU32 liveCol = rgb(kDim);
	if (liveOn_ && liveWhy_.empty()) {
		live = tr("Live am Auto", "Live on your car");
		liveCol = rgb(kGold);
	} else if (!liveWhy_.empty()) live = liveWhy_;
	else if (where_ == Where::Freeplay) live = tr("Bereit: zeig mit der Maus auf ein Teil", "Ready: point at a part");
	else live = tr("Live am Auto nur im Freeplay", "Live on the car only in freeplay");
	float ly = y + h + 8.f * s;
	float lw = small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, live.c_str()).x;
	float lx = right - lw;
	if (where_ == Where::Menu) {
		std::string go = tr("Freeplay starten", "Start freeplay");
		float bw = small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, go.c_str()).x + 24.f * s;
		ImGui::SetCursorScreenPos(ImVec2(right - bw, ly - 4.f * s));
		ImGui::PushFont(small);
		if (button("freeplay", go, false, small->FontSize + 10.f * s, small)) {
			// the stage opens there by itself; if loading closes this window, it comes back in freeplay
			freeplayAskedAt_ = nowMs();
			if (showroomAuto_) showroomWant_ = true;
			gameWrapper->Execute([this](GameWrapper*) { cvarManager->executeCommand("load_freeplay", false); });
		}
		ImGui::PopFont();
		lx = right - bw - 12.f * s - lw;
	}
	if (liveOn_ && liveWhy_.empty()) dl->AddCircleFilled(ImVec2(lx - 10.f * s, ly + small->FontSize * 0.55f), 4.f * s, rgb(kGold));
	dl->AddText(small, small->FontSize, ImVec2(lx, ly), liveCol, live.c_str());

	float used = std::max(nameY + big->FontSize, ly + small->FontSize) - p.y + 14.f * s;
	ImGui::SetCursorScreenPos(ImVec2(p.x, p.y + used));
	dl->AddLine(ImVec2(p.x, p.y + used - 7.f * s), ImVec2(p.x + w, p.y + used - 7.f * s), rgb(kLine));
	ImGui::Dummy(ImVec2(0, 0));
}

// ------------------------------------------------------------------ left: the slots

void RLCareerCore::renderSlots(float w, float h) {
	const float s = uiScale_;
	ImFont* body = ImGui::GetFont();
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImDrawList* dl = ImGui::GetWindowDrawList();
	auto cur = ed_.work.side(ed_.orange);
	int n = static_cast<int>(slotDefs().size()) + 1;
	float rowH = std::max(44.f * s, std::min(62.f * s, (h - 4.f * s) / n - 4.f * s));
	for (int i = 0; i < n; i++) {
		bool colours = i == n - 1;
		const SlotDef* sd = colours ? nullptr : &slotDefs()[static_cast<size_t>(i)];
		std::string key = colours ? "colors" : sd->key;
		bool sel = ed_.slot == key;
		ImVec2 p = ImGui::GetCursorScreenPos();
		ImGui::PushID(i);
		bool hit = ImGui::InvisibleButton("slot", ImVec2(w, rowH));
		bool hov = ImGui::IsItemHovered();
		ImGui::PopID();
		if (hit && !sel) {
			ed_.slot = key;
			ed_.search[0] = 0;
			ed_.focus = 0;
			ed_.hover.reset();
		}
		dl->AddRectFilled(p, ImVec2(p.x + w, p.y + rowH), sel ? rgb(kSurface3) : hov ? rgb(kSurface2) : rgb(kSurface), 9.f * s);
		if (sel) dl->AddRectFilled(p, ImVec2(p.x + 4.f * s, p.y + rowH), rgb(kGold), 2.f * s);
		float pic = rowH - 12.f * s;
		float tx = p.x + 14.f * s;
		std::string label = colours ? tr("Farben", "Colours") : tr(sd->de, sd->en);
		std::string value;
		void* tex = nullptr;
		if (colours) {
			// three dots: blue team, orange team, accent
			float r = pic * 0.2f;
			float cx = p.x + w - 12.f * s - r;
			const char* fields[] = {"accent", "orange", "blue"};
			uint32_t def[] = {0xe6e6e6, 0xe8761e, 0x2463c9};
			for (int k = 0; k < 3; k++) {
				auto f = ed_.work.colors.find(fields[k]);
				uint32_t c = f != ed_.work.colors.end() ? hexOf(f->second) : def[k];
				dl->AddCircleFilled(ImVec2(cx, p.y + rowH * 0.5f), r, rgb(c));
				dl->AddCircle(ImVec2(cx, p.y + rowH * 0.5f), r, rgb(kLine), 20, 1.f);
				cx -= r * 2.3f;
			}
			value = ed_.work.colors.empty() ? tr("Deine eigenen", "Your own") : tr("Eigene Farben", "Custom colours");
		} else {
			auto f = cur.find(key);
			bool orangeOwn = ed_.orange && ed_.work.orange.count(key) && ed_.work.orange.at(key).id == 0;
			if (f != cur.end()) {
				value = itemName(sd->list, f->second.id);
				if (catalog_)
					if (const Product* pr = catalog_->byId(f->second.id)) tex = thumbTexture(pr->thumb);
			} else value = orangeOwn ? tr("Dein eigenes", "Your own") : std::string(key == "body" ? tr("Dein Garage-Auto", "Your garage car") : tr("Dein eigenes", "Your own"));
			if (tex) dl->AddImage(tex, ImVec2(p.x + w - 8.f * s - pic, p.y + 6.f * s), ImVec2(p.x + w - 8.f * s, p.y + 6.f * s + pic));
		}
		float textW = w - 14.f * s - pic - 18.f * s;
		float ty = p.y + (rowH - small->FontSize - body->FontSize - 2.f * s) * 0.5f;
		dl->AddText(small, small->FontSize, ImVec2(tx, ty), sel ? rgb(kGold) : rgb(kFaint), label.c_str());
		dl->AddText(body, body->FontSize, ImVec2(tx, ty + small->FontSize + 2.f * s), rgb(kText), ellipsize(body, body->FontSize, value, textW).c_str());
		ImGui::SetCursorScreenPos(ImVec2(p.x, p.y + rowH + 4.f * s));
	}
	ImGui::Dummy(ImVec2(0, 0));
}

// ------------------------------------------------------------------ right: the items of a slot

void RLCareerCore::renderItems(float w, float h) {
	const float s = uiScale_;
	const SlotDef* sd = slotByKey(ed_.slot);
	if (!sd) return;
	ImFont* body = ImGui::GetFont();
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImDrawList* dl = ImGui::GetWindowDrawList();
	const std::string key = sd->key;
	const bool o = ed_.orange;
	auto cur = ed_.work.side(o);
	std::optional<PresetItem> chosen;
	if (cur.count(key)) chosen = cur[key];
	bool sameAsBlue = o && !ed_.work.orange.count(key);
	bool orangeOwn = o && ed_.work.orange.count(key) && ed_.work.orange.at(key).id == 0;

	if (!catalog_) {
		ImGui::TextWrapped("%s", tr("Die Item-Liste wird gerade gelesen …", "Reading the item list …"));
		return;
	}

	// search line
	float searchW = w * 0.55f;
	ImGui::SetNextItemWidth(searchW);
	ImGui::InputTextWithHint("##search", tr("Suchen …", "Search …"), ed_.search, sizeof ed_.search);
	if (ImGui::IsItemEdited()) ed_.focus = 0;
	if (key == "decal") {
		ImGui::SameLine(0, 16.f * s);
		int body = cur.count("body") ? cur["body"].id : drivenBody_;
		std::string fit = body > 0 ? std::string(tr("Nur für ", "Only for ")) + itemName("body", body) : tr("Nur passende", "Only fitting");
		ImGui::Checkbox(fit.c_str(), &ed_.fitOnly);
	}
	std::vector<const Product*> items = visibleItems();
	tiles_.clear();
	if (o) tiles_.push_back({2, nullptr});
	tiles_.push_back({1, nullptr});
	for (auto* p : items) tiles_.push_back({0, p});
	{
		char buf[32];
		std::snprintf(buf, sizeof buf, "%d", static_cast<int>(items.size()));
		float cw = small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, buf).x;
		ImVec2 c = ImGui::GetCursorScreenPos();
		ImGui::SameLine();
		ImVec2 e = ImGui::GetCursorScreenPos();
		dl->AddText(small, small->FontSize, ImVec2(c.x + w - cw, e.y + 8.f * s), rgb(kFaint), buf);
		ImGui::NewLine();
	}

	// the paint row, when the chosen item can be painted
	bool paintRow = sd->paint && chosen && chosen->id > 0;
	float paintH = paintRow ? 64.f * s : 0.f;
	float gridH = ImGui::GetContentRegionAvail().y - paintH;

	// the grid
	float sp = 10.f * s;
	float tileW = 128.f * s;
	int cols = std::max(1, static_cast<int>((w - 14.f * s + sp) / (tileW + sp)));
	tileW = std::floor((w - 14.f * s - sp * (cols - 1)) / cols);
	float picH = tileW - 16.f * s;
	float tileH = picH + 16.f * s + small->FontSize * 2.4f;
	cols_ = cols;
	int count = static_cast<int>(tiles_.size());
	int rows = (count + cols - 1) / cols;
	if (ed_.focus >= count) ed_.focus = std::max(0, count - 1);

	ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing, ImVec2(sp, sp));
	ImGui::BeginChild(("grid_" + key).c_str(), ImVec2(w, gridH), false);
	if (ed_.scrollToFocus) {
		ed_.scrollToFocus = false;
		float y = (ed_.focus / cols) * (tileH + sp);
		float top = ImGui::GetScrollY(), viewH = ImGui::GetWindowHeight();
		if (y < top) ImGui::SetScrollY(y);
		else if (y + tileH > top + viewH) ImGui::SetScrollY(y + tileH - viewH + sp);
	}
	std::optional<std::pair<std::string, int>> hovered;
	bool padLook = pad_.connected && nowMs() - padUsedAt_ < 6000;
	ImDrawList* gdl = ImGui::GetWindowDrawList();
	ImGuiListClipper clipper(rows, tileH + sp);
	while (clipper.Step()) {
		for (int r = clipper.DisplayStart; r < clipper.DisplayEnd; r++) {
			for (int c = 0; c < cols; c++) {
				int idx = r * cols + c;
				if (idx >= count) break;
				if (c) ImGui::SameLine();
				const Tile& t = tiles_[static_cast<size_t>(idx)];
				int id = t.kind == 0 ? t.p->id : t.kind == 1 ? 0 : -1;
				bool sel = t.kind == 2 ? sameAsBlue : t.kind == 1 ? (o ? orangeOwn : !chosen) : (!sameAsBlue && chosen && chosen->id == id);
				ImVec2 p = ImGui::GetCursorScreenPos();
				ImGui::PushID(idx);
				bool hit = ImGui::InvisibleButton("t", ImVec2(tileW, tileH));
				bool hov = ImGui::IsItemHovered();
				ImGui::PopID();
				bool focus = padLook && ed_.focus == idx;
				if (hov) hovered = std::make_pair(key, id);
				if (hit || (focus && padChoose_)) {
					if (t.kind == 2) choose(key, std::nullopt);
					else if (t.kind == 1) choose(key, o ? std::optional<PresetItem>(PresetItem{0, 0}) : std::nullopt);
					else choose(key, PresetItem{id, sd->paint && chosen ? chosen->paint : 0});
					ed_.focus = idx;
				}
				// the tile
				ImVec2 q(p.x + tileW, p.y + tileH);
				gdl->AddRectFilled(p, q, hov || focus ? rgb(kSurface3) : rgb(kSurface2), 10.f * s);
				ImVec2 pa(p.x + 8.f * s, p.y + 8.f * s), pb(p.x + tileW - 8.f * s, p.y + 8.f * s + picH);
				if (t.kind == 0) {
					void* tex = thumbTexture(t.p->thumb);
					if (tex) gdl->AddImage(tex, pa, pb);
					else {
						gdl->AddRectFilled(pa, pb, rgb(kSurface), 8.f * s);
						std::string ini = t.p->label.substr(0, std::min<size_t>(2, t.p->label.size()));
						float fs2 = body->FontSize * 1.6f;
						ImVec2 ts = body->CalcTextSizeA(fs2, FLT_MAX, 0.f, ini.c_str());
						gdl->AddText(body, fs2, ImVec2((pa.x + pb.x - ts.x) * 0.5f, (pa.y + pb.y - ts.y) * 0.5f), rgb(kFaint), ini.c_str());
					}
					ImU32 qc = qualityColor(t.p->quality);
					if (qc) gdl->AddRectFilled(ImVec2(pa.x, pb.y - 3.f * s), ImVec2(pb.x, pb.y), qc);
					text2(gdl, small, small->FontSize, ImVec2(p.x + 9.f * s, pb.y + 6.f * s), tileW - 18.f * s, sel ? rgb(kGold2) : rgb(kText), t.p->label);
				} else {
					gdl->AddRectFilled(pa, pb, rgb(kSurface), 8.f * s);
					// a car outline for "your own", a link for "same as blue"
					ImVec2 m((pa.x + pb.x) * 0.5f, (pa.y + pb.y) * 0.5f);
					float r = picH * 0.22f;
					if (t.kind == 1) {
						gdl->AddCircle(m, r, rgb(kDim), 32, 2.f * s);
						gdl->AddLine(ImVec2(m.x - r * 0.45f, m.y), ImVec2(m.x - r * 0.1f, m.y + r * 0.4f), rgb(kDim), 2.f * s);
						gdl->AddLine(ImVec2(m.x - r * 0.1f, m.y + r * 0.4f), ImVec2(m.x + r * 0.5f, m.y - r * 0.4f), rgb(kDim), 2.f * s);
					} else {
						gdl->AddCircleFilled(ImVec2(m.x - r * 0.45f, m.y), r * 0.55f, rgb(kBlue));
						gdl->AddCircleFilled(ImVec2(m.x + r * 0.45f, m.y), r * 0.55f, rgb(kBlue, 0.6f));
					}
					std::string l = t.kind == 2 ? tr("Wie im blauen Team", "Same as blue team")
					                            : key == "body" ? tr("Dein Garage-Auto", "Your garage car") : tr("Dein eigenes", "Your own");
					text2(gdl, small, small->FontSize, ImVec2(p.x + 9.f * s, pb.y + 6.f * s), tileW - 18.f * s, sel ? rgb(kGold2) : rgb(kDim), l);
				}
				if (sel) {
					gdl->AddRect(p, q, rgb(kGold), 10.f * s, ImDrawCornerFlags_All, 2.5f * s);
					ImVec2 b(q.x - 16.f * s, p.y + 16.f * s);
					gdl->AddCircleFilled(b, 10.f * s, rgb(kGold));
					gdl->AddLine(ImVec2(b.x - 4.5f * s, b.y), ImVec2(b.x - 1.f * s, b.y + 3.5f * s), rgb(kGoldInk), 2.f * s);
					gdl->AddLine(ImVec2(b.x - 1.f * s, b.y + 3.5f * s), ImVec2(b.x + 5.f * s, b.y - 3.5f * s), rgb(kGoldInk), 2.f * s);
				} else if (focus) gdl->AddRect(p, q, rgb(kText, 0.8f), 10.f * s, ImDrawCornerFlags_All, 2.f * s);
			}
		}
	}
	if (count <= (o ? 2 : 1))
		ImGui::TextColored(rgbv(kDim), "%s", ed_.search[0] ? tr("Nichts gefunden.", "Nothing found.") : tr("Keine Teile in dieser Liste.", "No parts in this list."));
	ImGui::EndChild();
	ImGui::PopStyleVar();

	// what is pointed at (mouse) or in focus (controller) shows on the car
	if (padHover_ && ed_.focus < count) {
		const Tile& t = tiles_[static_cast<size_t>(ed_.focus)];
		hovered = std::make_pair(key, t.kind == 0 ? t.p->id : t.kind == 1 ? 0 : -1);
	} else if (padLook && !hovered && !ImGui::IsWindowHovered(ImGuiHoveredFlags_AnyWindow) && ed_.focus < count) {
		const Tile& t = tiles_[static_cast<size_t>(ed_.focus)];
		hovered = std::make_pair(key, t.kind == 0 ? t.p->id : t.kind == 1 ? 0 : -1);
	}
	padHover_ = false;
	padChoose_ = false;
	if (hovered != ed_.hover) {
		ed_.hover = hovered;
		previewNow();
	}

	// paints
	std::optional<int> hp;
	if (paintRow) {
		ImVec2 p = ImGui::GetCursorScreenPos();
		p.y += 8.f * s;
		dl->AddText(small, small->FontSize, ImVec2(p.x, p.y + 14.f * s), rgb(kFaint), tr("Farbe", "Paint"));
		float d = 30.f * s;
		float x = p.x + small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, tr("Farbe", "Paint")).x + 16.f * s;
		float gap = std::max(3.f * s, std::min(8.f * s, (p.x + w - x - 19 * d) / 18.f));
		for (int i = 0; i <= kPaintMax; i++) {
			ImVec2 c(x + d * 0.5f, p.y + 22.f * s);
			ImGui::SetCursorScreenPos(ImVec2(x, c.y - d * 0.5f));
			ImGui::PushID(1000 + i);
			bool hit = ImGui::InvisibleButton("paint", ImVec2(d, d));
			bool hov = ImGui::IsItemHovered();
			ImGui::PopID();
			bool on = chosen->paint == i;
			if (i == 0) {
				dl->AddCircleFilled(c, d * 0.42f, rgb(kSurface2));
				dl->AddCircle(c, d * 0.42f, rgb(kDim), 24, 1.5f);
				dl->AddLine(ImVec2(c.x - d * 0.28f, c.y + d * 0.28f), ImVec2(c.x + d * 0.28f, c.y - d * 0.28f), rgb(kDim), 1.5f);
			} else dl->AddCircleFilled(c, d * 0.42f, rgb(hexOf(kPaints[i - 1].hex)));
			if (on) dl->AddCircle(c, d * 0.5f + 1.f, rgb(kGold), 28, 2.5f * s);
			else if (hov) dl->AddCircle(c, d * 0.5f, rgb(kText, 0.7f), 28, 1.5f * s);
			if (hov) {
				hp = i;
				ImGui::SetTooltip("%s", i == 0 ? tr("Unlackiert", "Unpainted") : tr(kPaints[i - 1].de, kPaints[i - 1].en));
			}
			if (hit) {
				PresetItem it = *chosen;
				it.paint = i;
				ed_.work.setItem(key, o, it);
				ed_.hoverPaint.reset();
				previewNow();
				if (pending_) pending_->at = 0;
			}
			x += d + gap;
		}
	}
	if (hp != ed_.hoverPaint) {
		ed_.hoverPaint = hp;
		previewNow();
	}
	(void)h;
}

// ------------------------------------------------------------------ right: colours

void RLCareerCore::renderColours(float w, float h) {
	const float s = uiScale_;
	ImFont* body = ImGui::GetFont();
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImGui::BeginChild("colours", ImVec2(w, h), false);
	ImDrawList* dl = ImGui::GetWindowDrawList();
	struct Field {
		const char* key;
		const char* de;
		const char* en;
		uint32_t def;
	};
	const Field fields[] = {{"blue", "Hauptfarbe im blauen Team", "Primary colour, blue team", 0x2463c9},
	                        {"orange", "Hauptfarbe im orangen Team", "Primary colour, orange team", 0xe8761e},
	                        {"accent", "Akzentfarbe (beide Teams)", "Accent colour (both teams)", 0xe6e6e6}};
	float d = 40.f * s, gap = 9.f * s;
	int perRow = std::max(6, static_cast<int>((w - 20.f * s + gap) / (d + gap)));
	colourCols_ = perRow;
	colourCells_.clear();
	std::optional<std::pair<std::string, std::string>> hov;
	bool padLook = pad_.connected && nowMs() - padUsedAt_ < 6000;
	int cell = 0;
	for (auto& f : fields) {
		ImGui::Dummy(ImVec2(0, 2.f * s));
		ImVec2 tp = ImGui::GetCursorScreenPos();
		dl->AddText(small, small->FontSize, tp, rgb(kGold), tr(f.de, f.en));
		ImGui::Dummy(ImVec2(0, small->FontSize));
		auto curIt = ed_.work.colors.find(f.key);
		std::string cur = curIt != ed_.work.colors.end() ? curIt->second : "";
		int n = 1 + static_cast<int>(sizeof kSwatches / sizeof kSwatches[0]);
		// pad: every field starts on a new row of cells, so up/down moves between fields cleanly
		while (static_cast<int>(colourCells_.size()) % perRow) colourCells_.push_back({"", "#skip"});
		for (int k = 0; k < n; k++) {
			std::string hex = k == 0 ? "" : kSwatches[k - 1].hex;
			colourCells_.push_back({f.key, hex});
			int myCell = static_cast<int>(colourCells_.size()) - 1;
			if (k % perRow) ImGui::SameLine(0, gap);
			ImVec2 p = ImGui::GetCursorScreenPos();
			ImGui::PushID(cell++);
			bool hit = ImGui::InvisibleButton("sw", ImVec2(d, d));
			bool hv = ImGui::IsItemHovered();
			ImGui::PopID();
			bool focus = padLook && ed_.focus == myCell;
			ImVec2 c(p.x + d * 0.5f, p.y + d * 0.5f);
			if (k == 0) {
				dl->AddCircleFilled(c, d * 0.42f, rgb(f.def));
				dl->AddText(small, small->FontSize, ImVec2(c.x - small->FontSize * 0.28f, c.y - small->FontSize * 0.55f), rgb(0xffffff, 0.85f), "\xE2\x86\xBA");
			} else dl->AddCircleFilled(c, d * 0.42f, rgb(hexOf(hex)));
			bool on = cur == hex;
			if (on) dl->AddCircle(c, d * 0.5f + 1.f, rgb(kGold), 32, 3.f * s);
			else if (hv || focus) dl->AddCircle(c, d * 0.5f, rgb(kText, 0.75f), 32, 1.5f * s);
			if (hv) {
				hov = std::make_pair(std::string(f.key), hex);
				ImGui::SetTooltip("%s", k == 0 ? tr("Deine eigene Farbe", "Your own colour") : tr(kSwatches[k - 1].de, kSwatches[k - 1].en));
			}
			if (focus && padHover_) hov = std::make_pair(std::string(f.key), hex);
			if (hit || (focus && padChoose_)) {
				if (hex.empty()) ed_.work.colors.erase(f.key);
				else ed_.work.colors[f.key] = hex;
				ed_.hoverColour.reset();
				ed_.focus = myCell;
				previewNow();
				if (pending_) pending_->at = 0;
			}
		}
		// any colour: RL's item mod takes every colour, not only the swatches
		ImGui::SameLine(0, gap * 2.f);
		float col[3] = {0.5f, 0.5f, 0.5f};
		if (auto c = hexToRgb(cur.empty() ? "#808080" : cur)) col[0] = (*c)[0] / 255.f, col[1] = (*c)[1] / 255.f, col[2] = (*c)[2] / 255.f;
		ImGui::PushID(f.key);
		if (ImGui::ColorEdit3("##any", col, ImGuiColorEditFlags_NoInputs | ImGuiColorEditFlags_NoLabel | ImGuiColorEditFlags_PickerHueWheel)) {
			std::array<uint8_t, 3> v{static_cast<uint8_t>(std::lround(col[0] * 255)), static_cast<uint8_t>(std::lround(col[1] * 255)), static_cast<uint8_t>(std::lround(col[2] * 255))};
			ed_.work.colors[f.key] = rgbToHex(v);
			previewNow();
		}
		if (ImGui::IsItemHovered()) ImGui::SetTooltip("%s", tr("Eigene Farbe wählen", "Pick any colour"));
		ImGui::PopID();
		ImGui::Dummy(ImVec2(0, 10.f * s));
	}
	ImGui::TextColored(rgbv(kFaint), "%s",
	                   tr("Lackierung und Akzent-Finish sind eigene Kategorien links.", "Paint finish and accent finish are their own categories on the left."));
	ImGui::EndChild();
	if (ed_.focus >= static_cast<int>(colourCells_.size())) ed_.focus = 0;
	padHover_ = false;
	padChoose_ = false;
	if (hov && hov->second == "#skip") hov.reset();
	if (hov != ed_.hoverColour) {
		ed_.hoverColour = hov;
		previewNow();
	}
}

// ------------------------------------------------------------------ footer

void RLCareerCore::renderFooter(float w) {
	const float s = uiScale_;
	ImFont* body = ImGui::GetFont();
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImDrawList* dl = ImGui::GetWindowDrawList();
	ImVec2 p = ImGui::GetCursorScreenPos();
	dl->AddLine(ImVec2(p.x, p.y), ImVec2(p.x + w, p.y), rgb(kLine));
	float h = 42.f * s;
	float y = p.y + 12.f * s;
	std::string save = tr("Speichern …", "Save …"), cancel = tr("Abbrechen", "Cancel");
	float sw = std::max(150.f * s, body->CalcTextSizeA(body->FontSize, FLT_MAX, 0.f, save.c_str()).x + h * 1.2f);
	float cw = body->CalcTextSizeA(body->FontSize, FLT_MAX, 0.f, cancel.c_str()).x + h * 1.2f;
	ImGui::SetCursorScreenPos(ImVec2(p.x + w - sw, y));
	if (button("save", save, true, h, body, sw)) openSaveDialog();
	ImGui::SetCursorScreenPos(ImVec2(p.x + w - sw - 10.f * s - cw, y));
	if (button("cancel", cancel, false, h, body)) padCancel_ = true;

	std::string hint;
	int64_t now = nowMs();
	if (!ed_.toast.empty() && now - ed_.toastAt < 3500) hint = ed_.toast;
	else if (pad_.connected)
		hint = tr("LB/RB Kategorie  ·  A wählen  ·  X Team  ·  Y Speichern  ·  B Schliessen  ·  R3 Showroom  ·  R-Stick drehen",
		          "LB/RB category  ·  A pick  ·  X team  ·  Y save  ·  B close  ·  R3 showroom  ·  R-stick turn");
	else hint = tr("Zeig auf ein Teil: es erscheint am Auto. Klick setzt es.", "Point at a part: it shows on the car. Click sets it.");
	float hw = w - sw - cw - 40.f * s;
	dl->AddText(small, small->FontSize, ImVec2(p.x, y + (h - small->FontSize) * 0.5f), ed_.toast.empty() || now - ed_.toastAt >= 3500 ? rgb(kFaint) : rgb(kGold),
	            ellipsize(small, small->FontSize, hint, hw).c_str());
	ImGui::SetCursorScreenPos(ImVec2(p.x, p.y + h + 14.f * s));
	ImGui::Dummy(ImVec2(0, 0));
}

// ------------------------------------------------------------------ save

void RLCareerCore::openSaveDialog() {
	ed_.saveOpen = true;
	int n = static_cast<int>(ed_.presets.size());
	ed_.saveTarget = ed_.target >= 0 && ed_.target < n ? ed_.target : (n < kMaxPresets ? -1 : 0);
	std::snprintf(ed_.saveName, sizeof ed_.saveName, "%s", ed_.work.name.c_str());
}

void RLCareerCore::renderSaveDialog() {
	const float s = uiScale_;
	if (ed_.saveOpen && !ImGui::IsPopupOpen("##save")) ImGui::OpenPopup("##save");
	ImGuiIO& io = ImGui::GetIO();
	ImGui::SetNextWindowPos(ImVec2(io.DisplaySize.x * 0.5f, io.DisplaySize.y * 0.5f), ImGuiCond_Appearing, ImVec2(0.5f, 0.5f));
	ImGui::SetNextWindowSize(ImVec2(560.f * s, 0), ImGuiCond_Appearing);
	if (!ImGui::BeginPopupModal("##save", nullptr, ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_AlwaysAutoResize)) return;
	if (!ed_.saveOpen) {
		ImGui::CloseCurrentPopup();
		ImGui::EndPopup();
		return;
	}
	ImFont* body = ImGui::GetFont();
	ImFont* big = fontBig_ ? fontBig_ : body;
	ImFont* small = fontSmall_ ? fontSmall_ : body;
	ImGui::PushFont(big);
	ImGui::TextUnformatted(tr("Als Preset speichern", "Save as a preset"));
	ImGui::PopFont();
	if (!ed_.careerName.empty()) {
		ImGui::PushFont(small);
		ImGui::TextColored(rgbv(kFaint), "%s %s", tr("Karriere:", "Career:"), ed_.careerName.c_str());
		ImGui::PopFont();
	}
	ImGui::Dummy(ImVec2(0, 4.f * s));
	int n = static_cast<int>(ed_.presets.size());
	float rowH = 44.f * s;
	ImDrawList* dl = ImGui::GetWindowDrawList();
	float w = 520.f * s;
	auto row = [&](int index, const std::string& title, const std::string& sub) {
		ImVec2 p = ImGui::GetCursorScreenPos();
		ImGui::PushID(index + 10);
		bool hit = ImGui::InvisibleButton("row", ImVec2(w, rowH));
		bool hov = ImGui::IsItemHovered();
		ImGui::PopID();
		bool on = ed_.saveTarget == index;
		dl->AddRectFilled(p, ImVec2(p.x + w, p.y + rowH), on ? rgb(kGold, 0.16f) : hov ? rgb(kSurface3) : rgb(kSurface2), 9.f * s);
		if (on) dl->AddRect(p, ImVec2(p.x + w, p.y + rowH), rgb(kGold), 9.f * s, ImDrawCornerFlags_All, 2.f * s);
		dl->AddText(body, body->FontSize, ImVec2(p.x + 14.f * s, p.y + (rowH - body->FontSize) * 0.5f), rgb(kText), ellipsize(body, body->FontSize, title, w * 0.62f).c_str());
		float sw2 = small->CalcTextSizeA(small->FontSize, FLT_MAX, 0.f, sub.c_str()).x;
		dl->AddText(small, small->FontSize, ImVec2(p.x + w - 14.f * s - sw2, p.y + (rowH - small->FontSize) * 0.5f), on ? rgb(kGold) : rgb(kFaint), sub.c_str());
		if (hit) {
			ed_.saveTarget = index;
			if (index >= 0) std::snprintf(ed_.saveName, sizeof ed_.saveName, "%s", ed_.presets[static_cast<size_t>(index)].name.c_str());
		}
	};
	if (n < kMaxPresets) row(-1, tr("+  Neues Preset", "+  New preset"), std::to_string(n) + " / " + std::to_string(kMaxPresets));
	for (int i = 0; i < n; i++)
		row(i, ed_.presets[static_cast<size_t>(i)].name, i == ed_.active ? tr("aktiv · überschreiben", "active · overwrite") : tr("überschreiben", "overwrite"));
	if (ed_.presets.empty() && ed_.career.empty()) {
		ImGui::PushFont(small);
		ImGui::TextWrapped("%s", tr("Noch keine Karriere-Presets bekannt: das Preset wird übernommen, sobald BoostHub mit deiner Karriere läuft.",
		                            "No career presets known yet: the preset is taken over once BoostHub runs with your career."));
		ImGui::PopFont();
	}
	ImGui::Dummy(ImVec2(0, 4.f * s));
	ImGui::PushFont(small);
	ImGui::TextColored(rgbv(kFaint), "%s", tr("Name", "Name"));
	ImGui::PopFont();
	ImGui::SetNextItemWidth(w);
	if (ImGui::IsWindowAppearing()) ImGui::SetKeyboardFocusHere();
	bool enter = ImGui::InputText("##name", ed_.saveName, sizeof ed_.saveName, ImGuiInputTextFlags_EnterReturnsTrue);
	ImGui::Dummy(ImVec2(0, 8.f * s));
	float h = 42.f * s;
	std::string ok = tr("Speichern", "Save"), back = tr("Zurück", "Back");
	float bw = 160.f * s;
	ImGui::SetCursorPosX(ImGui::GetCursorPosX() + w - bw * 2 - 10.f * s);
	bool cancel = button("back", back, false, h, body, bw);
	ImGui::SameLine(0, 10.f * s);
	bool save = button("ok", ok, true, h, body, bw) || enter || padSave_;
	padSave_ = false;
	if (cancel || ImGui::IsKeyPressed(ImGui::GetKeyIndex(ImGuiKey_Escape))) {
		ed_.saveOpen = false;
		ImGui::CloseCurrentPopup();
	} else if (save) {
		Preset out = ed_.work;
		Json named = out.toJson();
		named.set("name", std::string(ed_.saveName));
		out = Preset::fromJson(named);
		if (out.name.empty()) out.name = ed_.work.name.empty() ? std::string(tr("Auto", "Car")) : ed_.work.name;
		int index = ed_.saveTarget;
		if (index >= n) index = -1;
		if (index < 0 && n >= kMaxPresets) index = 0;
		Json p = Json::object();
		p.set("career", ed_.career);
		p.set("careerName", ed_.careerName);
		p.set("index", index);
		p.set("replaces", index >= 0 ? Json(ed_.presets[static_cast<size_t>(index)].name) : Json());
		p.set("preset", out.toJson());
		bool sent = box_.sendEvent("saved", p);
		if (index >= 0) ed_.presets[static_cast<size_t>(index)] = out;
		else {
			ed_.presets.push_back(out);
			index = static_cast<int>(ed_.presets.size()) - 1;
		}
		ed_.target = index;
		ed_.work = out;
		ed_.original = out;
		ed_.toast = sent ? std::string(tr("Gespeichert: ", "Saved: ")) + out.name + tr(" (erscheint im Hub)", " (shows in the hub)")
		                 : std::string(tr("Konnte nicht speichern: kein Zugriff auf den Datenordner", "Could not save: the data folder can't be written"));
		ed_.toastAt = nowMs();
		ed_.saveOpen = false;
		ImGui::CloseCurrentPopup();
	}
	ImGui::EndPopup();
}

void RLCareerCore::renderDiscardDialog() {
	const float s = uiScale_;
	if (ed_.discardOpen && !ImGui::IsPopupOpen("##discard")) ImGui::OpenPopup("##discard");
	ImGuiIO& io = ImGui::GetIO();
	ImGui::SetNextWindowPos(ImVec2(io.DisplaySize.x * 0.5f, io.DisplaySize.y * 0.5f), ImGuiCond_Appearing, ImVec2(0.5f, 0.5f));
	if (!ImGui::BeginPopupModal("##discard", nullptr, ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize | ImGuiWindowFlags_AlwaysAutoResize)) return;
	if (!ed_.discardOpen) {
		ImGui::CloseCurrentPopup();
		ImGui::EndPopup();
		return;
	}
	ImFont* body = ImGui::GetFont();
	ImFont* big = fontBig_ ? fontBig_ : body;
	ImGui::PushFont(big);
	ImGui::TextUnformatted(tr("Änderungen verwerfen?", "Discard your changes?"));
	ImGui::PopFont();
	ImGui::TextColored(rgbv(kDim), "%s", tr("Was du nicht gespeichert hast, geht verloren.", "What you have not saved is lost."));
	ImGui::Dummy(ImVec2(0, 8.f * s));
	float h = 42.f * s, bw = 200.f * s;
	bool keep = button("keep", tr("Weiter bearbeiten", "Keep editing"), false, h, body, bw);
	ImGui::SameLine(0, 10.f * s);
	bool drop = button("drop", tr("Verwerfen", "Discard"), true, h, body, bw) || padDiscard_;
	padDiscard_ = false;
	if (keep || ImGui::IsKeyPressed(ImGui::GetKeyIndex(ImGuiKey_Escape))) {
		ed_.discardOpen = false;
		ImGui::CloseCurrentPopup();
	} else if (drop) {
		ed_.discardOpen = false;
		ImGui::CloseCurrentPopup();
		ImGui::EndPopup();
		closeEditor(false);
		return;
	}
	ImGui::EndPopup();
}

// ------------------------------------------------------------------ BakkesMod's settings tab (F2 -> Plugins)

void RLCareerCore::RenderSettings() {
	Lock lk(mx_);
	ImGui::TextUnformatted("BoostHub");
	ImGui::TextDisabled("%s %s", tr("Version", "Version"), kPluginVersion);
	ImGui::Separator();
	if (ImGui::Button(tr("Auto-Editor öffnen", "Open the car editor"), ImVec2(260, 34)))
		gameWrapper->Execute([this](GameWrapper*) { openEditor(nullptr, -2, std::nullopt); });
	ImGui::SameLine();
	if (ImGui::Button(tr("Item-Liste neu schreiben", "Write the item list again"), ImVec2(260, 34)))
		gameWrapper->Execute([this](GameWrapper*) { dumpItems(); });
	ImGui::Text("%s %d", tr("Items:", "Items:"), static_cast<int>(catalog_ ? catalog_->size() : 0));
	ImGui::Text("%s %s", tr("Wo:", "Where:"), whereName(where_));
	ImGui::Text("%s %s", tr("Live-Vorschau:", "Live preview:"), liveOn_ ? (std::string(tr("an (", "on (")) + liveMethod_ + ")").c_str() : tr("aus", "off"));
	if (!liveWhy_.empty()) ImGui::TextDisabled("%s", liveWhy_.c_str());
	ImGui::Separator();
	ImGui::TextUnformatted(tr("Wie der Look ans Auto kommt", "How the look gets on the car"));
	static const char* methods[] = {"direct", "itemmod_respawn", "bot", "force"};
	for (const char* m : methods) {
		bool on = liveMethodSetting_ == m;
		if (ImGui::RadioButton(m, on)) {
			std::string v = m;
			gameWrapper->Execute([this, v](GameWrapper*) { cvarManager->getCvar("rlcc_live_method").setValue(v); });
		}
		ImGui::SameLine();
	}
	ImGui::NewLine();
	ImGui::TextDisabled("%s", tr("direct: über das Spiel selbst (Standard). itemmod_respawn: BakkesMods Item-Mod, danach neu spawnen. bot / force: über das SDK.",
	                             "direct: through the game itself (default). itemmod_respawn: BakkesMod's item mod, then a respawn. bot / force: through the SDK."));
	ImGui::Separator();
	ImGui::TextUnformatted(tr("Showroom", "Showroom"));
	auto cvarBox = [this](const char* name, const char* label, auto& value) {
		bool v = value;
		if (ImGui::Checkbox(label, &v)) {
			value = v;  // tick() reads the cvar again
			std::string n = name, val = v ? "1" : "0";
			gameWrapper->Execute([this, n, val](GameWrapper*) { cvarManager->getCvar(n).setValue(val); });
		}
	};
	cvarBox("rlcc_showroom_auto", tr("Showroom startet mit dem Editor (Freeplay)", "The showroom starts with the editor (freeplay)"), showroomAuto_);
	cvarBox("rlcc_showroom_rotate", tr("Drehteller dreht sich", "The turntable turns"), autoRotate_);
	cvarBox("rlcc_showroom_platform", tr("Plattform unter dem Auto", "Platform under the car"), platformOn_);
	cvarBox("rlcc_block_input", tr("Auto nimmt keine Eingaben an, solange der Editor offen ist", "The car takes no input while the editor is open"), blockInput_);
	float dim = dim_;
	ImGui::SetNextItemWidth(260);
	if (ImGui::SliderFloat(tr("Hintergrund abdunkeln", "Dim the background"), &dim, 0.f, 0.9f, "%.2f")) {
		dim_ = dim;
		std::string val = std::to_string(dim);
		gameWrapper->Execute([this, val](GameWrapper*) { cvarManager->getCvar("rlcc_showroom_dim").setValue(val); });
	}
	ImGui::Separator();
	ImGui::TextUnformatted(tr("Konsole", "Console"));
	ImGui::TextDisabled("rlcc_editor · rlcc_dump_items · rlcc_preview_file <file> · rlcc_preview_stop · rlcc_showroom · rlcc_showroom_reset · rlcc_status");
	ImGui::TextDisabled("%s", tr("Taste belegen: bind F7 rlcc_editor", "Bind a key: bind F7 rlcc_editor"));
	for (auto& l : log_) ImGui::TextDisabled("%s", l.c_str());
}

}  // namespace rlcc
