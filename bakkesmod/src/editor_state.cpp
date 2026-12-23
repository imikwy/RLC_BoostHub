// The editor's workings without the drawing: opening with a preset, the look sent to the car, saving,
// item pictures, fonts and the controller.
#include "imgui.h"

#include "plugin.h"
#include "fonts.h"

#include <windows.h>
#include <Xinput.h>

#include <algorithm>
#include <cmath>

#include "bakkesmod/wrappers/GuiManagerWrapper.h"
#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

// ------------------------------------------------------------------ open / close (game thread)

void RLCareerCore::openEditor(const Json* c, int index, std::optional<bool> orange) {
	if (where() == Where::Online) {
		logLine("BoostHub: the editor does not open during online matches");
		return;
	}
	bool needMenu;
	{
		Lock lk(mx_);
		if (c) {
			ed_.presets.clear();
			for (auto& p : (*c)["presets"].items()) ed_.presets.push_back(Preset::fromJson(p));
			if (ed_.presets.size() > static_cast<size_t>(kMaxPresets)) ed_.presets.resize(kMaxPresets);
			ed_.active = (*c)["active"].asInt();
			ed_.career = (*c)["career"].str();
			ed_.careerName = (*c)["careerName"].str();
			ed_.fromHub = true;
		} else if (!ed_.open) {
			loadPresetsFile();
			ed_.fromHub = false;
		}
		bool resume = !c && !ed_.open && !ed_.work.name.empty() && !(ed_.work == ed_.original);
		if (c || (!ed_.open && !resume)) {
			int n = static_cast<int>(ed_.presets.size());
			int i = index == -2 ? std::max(0, std::min(n - 1, ed_.active)) : index;
			if (i >= n) i = -1;
			ed_.target = i;
			if (c && (*c)["preset"].isObject()) ed_.work = Preset::fromJson((*c)["preset"]);
			else if (i >= 0) ed_.work = ed_.presets[static_cast<size_t>(i)];
			else ed_.work = Preset{};
			if (ed_.work.name.empty()) ed_.work.name = std::string(tr("Auto ", "Car ")) + std::to_string(std::max(1, i >= 0 ? i + 1 : n + 1));
			ed_.original = i >= 0 ? ed_.presets[static_cast<size_t>(i)] : Preset{};
			if (i < 0) ed_.original.name = ed_.work.name;
			ed_.slot = "body";
			ed_.search[0] = 0;
			ed_.focus = 0;
		}
		if (orange) ed_.orange = *orange;
		ed_.open = true;
		ed_.saveOpen = ed_.discardOpen = false;
		ed_.lastSent = Json();
		needMenu = !ed_.menuOpen;
	}
	if (needMenu) cvarManager->executeCommand("togglemenu " + std::string(kMenuName), false);
	// the stage is the editor's look in freeplay; elsewhere it starts once freeplay is ready (tick)
	CVarWrapper sa = cvarManager->getCvar("rlcc_showroom_auto");
	bool stageWanted = sa.IsNull() || sa.getBoolValue();
	{
		Lock lk(mx_);
		if (!showroom_) showroomWant_ = stageWanted;
	}
	if (stageWanted && gameWrapper->IsInFreeplay()) setShowroom(true);
	{
		Lock lk(mx_);
		previewNow();
		if (pending_) pending_->at = 0;  // the preset at once
	}
}

void RLCareerCore::closeEditor(bool saved) {
	bool menu;
	{
		Lock lk(mx_);
		menu = ed_.menuOpen;
		bool was = ed_.open;
		ed_.open = false;
		ed_.saveOpen = ed_.discardOpen = false;
		ed_.hover.reset();
		ed_.hoverPaint.reset();
		ed_.hoverColour.reset();
		if (!saved) ed_.work = ed_.original;  // cancelled: what was saved stays
		pending_.reset();
		showroomWant_ = false;
		reopenInFreeplay_ = false;
		if (was) {
			Json p = Json::object();
			p.set("saved", saved);
			box_.sendEvent("closed", p);
		}
	}
	gameWrapper->Execute([this, menu](GameWrapper*) {
		stopLive("editor closed");
		setShowroom(false);
		if (menu) cvarManager->executeCommand("togglemenu " + std::string(kMenuName), false);
	});
}

// ------------------------------------------------------------------ the look on the car (under mx_)

void RLCareerCore::previewNow() {
	Preset look = ed_.work;
	const bool o = ed_.orange;
	if (ed_.hover) {
		const std::string& slot = ed_.hover->first;
		int id = ed_.hover->second;
		const SlotDef* s = slotByKey(slot);
		auto cur = look.side(o);
		if (id == -1) look.setItem(slot, o, std::nullopt);  // the same as blue
		else if (id == 0) look.setItem(slot, o, o ? std::optional<PresetItem>(PresetItem{0, 0}) : std::nullopt);
		else {
			int paint = s && s->paint && cur.count(slot) ? cur[slot].paint : 0;
			look.setItem(slot, o, PresetItem{id, paint});
		}
	}
	if (ed_.hoverPaint) {
		auto cur = look.side(o);
		auto f = cur.find(ed_.slot);
		if (f != cur.end()) look.setItem(ed_.slot, o, PresetItem{f->second.id, *ed_.hoverPaint});
	}
	if (ed_.hoverColour) {
		if (ed_.hoverColour->second.empty()) look.colors.erase(ed_.hoverColour->first);
		else look.colors[ed_.hoverColour->first] = ed_.hoverColour->second;
	}
	Json j = look.toJson();
	j.set("team", o ? "orange" : "blue");
	if (j.dump() == ed_.lastSent.dump()) return;
	ed_.lastSent = j;
	LiveRequest r;
	r.preset = look;
	r.orange = o;
	r.at = nowMs();
	pending_ = r;
}

void RLCareerCore::choose(const std::string& slot, std::optional<PresetItem> item) {
	ed_.work.setItem(slot, ed_.orange, item);
	ed_.hover.reset();
	previewNow();
	if (pending_) pending_->at = 0;
}

std::string RLCareerCore::itemName(const std::string& list, int id) const {
	if (catalog_)
		if (const Product* p = catalog_->byId(id)) return p->label;
	(void)list;
	return "#" + std::to_string(id);
}

std::vector<const Product*> RLCareerCore::visibleItems() {
	std::vector<const Product*> out;
	if (!catalog_) return out;
	const SlotDef* s = slotByKey(ed_.slot);
	if (!s) return out;
	std::vector<std::string> words;
	std::string q = foldForSearch(ed_.search);
	for (size_t a = 0; a < q.size();) {
		size_t b = q.find(' ', a);
		if (b == std::string::npos) b = q.size();
		if (b > a) words.push_back(q.substr(a, b - a));
		a = b + 1;
	}
	int body = 0;
	if (std::string(s->key) == "decal" && ed_.fitOnly) {
		auto cur = ed_.work.side(ed_.orange);
		body = cur.count("body") ? cur["body"].id : drivenBody_;
	}
	for (const Product* p : catalog_->list(s->list)) {
		if (body > 0 && !catalog_->decalFits(p->id, body)) continue;
		bool ok = true;
		for (auto& w : words)
			if (p->fold.find(w) == std::string::npos) {
				ok = false;
				break;
			}
		if (ok) out.push_back(p);
	}
	return out;
}

// ------------------------------------------------------------------ item pictures (render thread, under mx_)

void* RLCareerCore::thumbTexture(const std::string& pkg) {
	if (pkg.empty()) return nullptr;
	int64_t now = nowMs();
	auto it = thumbs_.find(pkg);
	if (it == thumbs_.end()) {
		Thumb t;
		t.used = now;
		it = thumbs_.emplace(pkg, t).first;
	}
	Thumb& t = it->second;
	t.used = now;
	if (t.img) return t.img->GetImGuiTex();
	if (t.missing && now - t.checkedAt < 4000) return nullptr;
	if (thumbLoadsThisFrame_ >= 6) return nullptr;  // a few per frame: scrolling stays smooth
	thumbLoadsThisFrame_++;
	t.checkedAt = now;
	fs::path file = box_.thumbs() / fromUtf8(safeFileStem(pkg) + ".png");
	std::error_code ec;
	if (!fs::exists(file, ec)) {
		t.missing = true;
		ed_.wantThumbs.insert(pkg);
		return nullptr;
	}
	t.missing = false;
	t.img = std::make_shared<ImageWrapper>(file, false, true);
	// keep the cache bounded: drop pictures not seen for a while
	if (thumbs_.size() > 900) {
		for (auto k = thumbs_.begin(); k != thumbs_.end();) {
			if (now - k->second.used > 20000) k = thumbs_.erase(k);
			else ++k;
		}
	}
	return t.img->GetImGuiTex();
}

void RLCareerCore::requestThumbs() {
	int64_t now = nowMs();
	if (ed_.wantThumbs.empty() || now - ed_.wantAt < 1200) return;
	ed_.wantAt = now;
	Json want = Json::array();
	for (auto& p : ed_.wantThumbs) {
		want.push(p);
		if (want.size() >= 160) break;
	}
	ed_.wantThumbs.clear();
	Json p = Json::object();
	p.set("want", want);
	box_.sendEvent("thumbs", p);
}

// ------------------------------------------------------------------ fonts (render thread)

void RLCareerCore::loadFonts() {
	if (!fontsQueued_) {
		fontsQueued_ = true;
		// Segoe UI from Windows, copied next to our data once (BakkesMod loads fonts from its data folder)
		fs::path dir = box_.dir() / L"fonts";
		std::error_code ec;
		fs::create_directories(dir, ec);
		wchar_t win[MAX_PATH] = {0};
		GetWindowsDirectoryW(win, MAX_PATH);
		for (const wchar_t* f : {L"segoeui.ttf", L"seguisb.ttf"}) {
			fs::path src = fs::path(win) / L"Fonts" / f, dst = dir / f;
			if (!fs::exists(dst, ec) && fs::exists(src, ec)) fs::copy_file(src, dst, ec);
		}
		fontScale_ = uiScale_;  // the notices size their text from it (notice_ui.h)
		float px = std::round(21.f * uiScale_);
		static const ImWchar* const ranges = keepRanges({0x0020, 0x00FF, 0x0100, 0x017F, 0x2010, 0x205E, 0x2122, 0x2122, 0x2190, 0x21FF, 0x25A0, 0x25FF, 0x2713, 0x2717});
		GuiManagerWrapper gui = gameWrapper->GetGUIManager();
		if (gui.memory_address) {
			if (fs::exists(dir / L"segoeui.ttf", ec)) {
				auto [r1, f1] = gui.LoadFont("rlcc_body", "../rlcareercore/fonts/segoeui.ttf", static_cast<int>(px), nullptr, ranges);
				auto [r3, f3] = gui.LoadFont("rlcc_small", "../rlcareercore/fonts/segoeui.ttf", static_cast<int>(std::round(px * 0.8f)), nullptr, ranges);
				if (r1 == 2) fontBody_ = f1;
				if (r3 == 2) fontSmall_ = f3;
			}
			const char* big = fs::exists(dir / L"seguisb.ttf", ec) ? "../rlcareercore/fonts/seguisb.ttf" : "../rlcareercore/fonts/segoeui.ttf";
			auto [r2, f2] = gui.LoadFont("rlcc_big", big, static_cast<int>(std::round(px * 1.45f)), nullptr, ranges);
			if (r2 == 2) fontBig_ = f2;
		}
		return;
	}
	if (fontBody_ && fontBig_ && fontSmall_) return;
	GuiManagerWrapper gui = gameWrapper->GetGUIManager();
	if (!gui.memory_address) return;
	if (!fontBody_) fontBody_ = gui.GetFont("rlcc_body");
	if (!fontBig_) fontBig_ = gui.GetFont("rlcc_big");
	if (!fontSmall_) fontSmall_ = gui.GetFont("rlcc_small");
}

// ------------------------------------------------------------------ the controller (render thread, under mx_)

void RLCareerCore::pollPad() {
	XINPUT_STATE xs;
	bool found = false;
	for (DWORD i = 0; i < 4 && !found; i++) {
		ZeroMemory(&xs, sizeof xs);
		if (XInputGetState(i, &xs) == ERROR_SUCCESS) found = true;
	}
	pad_.connected = found;
	if (!found) {
		padYaw_ = 0.f, padElev_ = 0.f, padZoom_ = 0.f;
		return;
	}
	auto axis = [](SHORT v) {
		float f = v / 32767.f;
		return std::fabs(f) < 0.25f ? 0.f : std::max(-1.f, std::min(1.f, f));
	};
	pad_.prev = pad_.buttons;
	pad_.buttons = xs.Gamepad.wButtons;
	pad_.lx = axis(xs.Gamepad.sThumbLX);
	pad_.ly = axis(xs.Gamepad.sThumbLY);
	pad_.rx = axis(xs.Gamepad.sThumbRX);
	pad_.ry = axis(xs.Gamepad.sThumbRY);
	pad_.lt = xs.Gamepad.bLeftTrigger / 255.f;
	pad_.rt = xs.Gamepad.bRightTrigger / 255.f;
	if (!ed_.open) {
		padYaw_ = 0.f, padElev_ = 0.f, padZoom_ = 0.f;
		return;
	}
	// right stick: turn the car and the camera's height; triggers: zoom (left out, right in)
	padYaw_ = -pad_.rx;
	padElev_ = pad_.ry;
	padZoom_ = (pad_.lt > 0.1f ? pad_.lt : 0.f) - (pad_.rt > 0.1f ? pad_.rt : 0.f);

	auto pressed = [&](WORD b) { return (pad_.buttons & b) && !(pad_.prev & b); };
	int64_t now = nowMs();
	int dir = 0;
	if ((pad_.buttons & XINPUT_GAMEPAD_DPAD_UP) || pad_.ly > 0.6f) dir = 1;
	else if ((pad_.buttons & XINPUT_GAMEPAD_DPAD_DOWN) || pad_.ly < -0.6f) dir = 2;
	else if ((pad_.buttons & XINPUT_GAMEPAD_DPAD_LEFT) || pad_.lx < -0.6f) dir = 3;
	else if ((pad_.buttons & XINPUT_GAMEPAD_DPAD_RIGHT) || pad_.lx > 0.6f) dir = 4;
	int step = 0;
	if (dir && dir != pad_.lastDir) {
		step = dir;
		pad_.repeatAt = now + 380;
	} else if (dir && now >= pad_.repeatAt) {
		step = dir;
		pad_.repeatAt = now + 110;
	}
	pad_.lastDir = dir;
	if (pad_.buttons || dir) padUsedAt_ = now;

	// the save dialog has its own little list
	if (ed_.saveOpen) {
		int n = static_cast<int>(ed_.presets.size());
		bool canNew = n < kMaxPresets;
		if (step == 1 || step == 2) {
			std::vector<int> opts;
			if (canNew) opts.push_back(-1);
			for (int i = 0; i < n; i++) opts.push_back(i);
			auto at = std::find(opts.begin(), opts.end(), ed_.saveTarget);
			int k = at == opts.end() ? 0 : static_cast<int>(at - opts.begin());
			k = std::max(0, std::min(static_cast<int>(opts.size()) - 1, k + (step == 2 ? 1 : -1)));
			if (!opts.empty()) ed_.saveTarget = opts[static_cast<size_t>(k)];
			if (ed_.saveTarget >= 0) snprintf(ed_.saveName, sizeof ed_.saveName, "%s", ed_.presets[static_cast<size_t>(ed_.saveTarget)].name.c_str());
		}
		if (pressed(XINPUT_GAMEPAD_A)) padSave_ = true;
		if (pressed(XINPUT_GAMEPAD_B)) ed_.saveOpen = false;
		return;
	}
	if (ed_.discardOpen) {
		if (pressed(XINPUT_GAMEPAD_A)) padDiscard_ = true;
		if (pressed(XINPUT_GAMEPAD_B)) ed_.discardOpen = false;
		return;
	}

	// LB / RB: the slots
	int nslots = static_cast<int>(slotDefs().size()) + 1;  // + colours
	auto slotIndex = [&]() {
		if (ed_.slot == "colors") return nslots - 1;
		for (int i = 0; i < nslots - 1; i++)
			if (ed_.slot == slotDefs()[static_cast<size_t>(i)].key) return i;
		return 0;
	};
	auto goSlot = [&](int i) {
		i = (i + nslots) % nslots;
		ed_.slot = i == nslots - 1 ? "colors" : slotDefs()[static_cast<size_t>(i)].key;
		ed_.focus = 0;
		ed_.search[0] = 0;
		ed_.hover.reset();
		ed_.scrollToFocus = true;
	};
	if (pressed(XINPUT_GAMEPAD_LEFT_SHOULDER)) goSlot(slotIndex() - 1);
	if (pressed(XINPUT_GAMEPAD_RIGHT_SHOULDER)) goSlot(slotIndex() + 1);
	if (pressed(XINPUT_GAMEPAD_X)) {
		ed_.orange = !ed_.orange;
		ed_.hover.reset();
		previewNow();
		if (pending_) pending_->at = 0;
	}
	if (pressed(XINPUT_GAMEPAD_Y)) openSaveDialog();
	if (pressed(XINPUT_GAMEPAD_B)) padCancel_ = true;
	// Start stays the game's (its pause menu); the stage is on the stick buttons
	if (pressed(XINPUT_GAMEPAD_RIGHT_THUMB)) toggleShowroom();
	if (pressed(XINPUT_GAMEPAD_LEFT_THUMB)) resetView_ = true;
	if (pressed(XINPUT_GAMEPAD_BACK)) showroomBoost_ = !showroomBoost_;

	int count = ed_.slot == "colors" ? static_cast<int>(colourCells_.size()) : static_cast<int>(tiles_.size());
	if (step && count > 0) {
		int cols = std::max(1, ed_.slot == "colors" ? colourCols_ : cols_);
		int f = ed_.focus;
		if (step == 3) f -= 1;
		if (step == 4) f += 1;
		if (step == 1) f -= cols;
		if (step == 2) f += cols;
		ed_.focus = std::max(0, std::min(count - 1, f));
		ed_.scrollToFocus = true;
		padHover_ = true;
	}
	if (pressed(XINPUT_GAMEPAD_A) && count > 0) padChoose_ = true;
}

}  // namespace rlcc
