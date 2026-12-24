// The scoreboard at the top of a career match (board.h): the "board" command, the live score and clock (game
// thread, from tick()), and the drawing of the three designs (render thread, under mx_).
//
// It shows only in the hub's offline match it was sent for: from the first kickoff countdown of that match (before
// it the hub's match card is up) until its end (the podium shows no board), never online, in freeplay or in a match
// of your own. A co-op friend's Rocket League draws it in the host's match too (menuServer: the host's hub shares
// its board through the friend's hub). Our window is opened for it the way it is for the notices (no input taken, the match goes on under
// it). Rocket League's own scorebug stays underneath: the board's middle is opaque and covers it (board.h kNativeW
// / kNativeH). The hub's plugin draws its own broadcast score line there too (rlcareer_scorebug): while our board
// is on that one is switched off, and switched back on after it (also after a crash, at the next start).
#include "imgui.h"
#include "imgui_internal.h"

#include "plugin.h"
#include "fonts.h"
#include "board.h"
#include "notice_ui.h"
#include "ui_kit.h"
#include "util.h"

#include <windows.h>

#include "bakkesmod/wrappers/GuiManagerWrapper.h"
#include "bakkesmod/wrappers/includes.h"

#include <algorithm>
#include <cfloat>
#include <cmath>

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;
namespace fs = std::filesystem;
using ui::rgb;

namespace {
constexpr int64_t kForgetAfterLeftMs = 8000;           // the match was left: the profile goes
constexpr int64_t kForgetUnusedMs = 20 * 60 * 1000;    // sent, but no match came
constexpr int64_t kReopenEveryMs = 1500;               // our window closed (Esc, BakkesMod): opened again
constexpr int kMaxOpens = 6;                           // ... but not over and over (something keeps closing it)
constexpr const char* kHubScorebug = "rlcareer_scorebug";  // the hub's plugin's broadcast score line (on/off)

uint32_t fromLinear(const LinearColor& c, uint32_t fallback) {
	auto ch = [](float v) { return static_cast<uint32_t>(std::lround(std::max(0.f, std::min(1.f, v)) * 255.f)); };
	if (c.R < 0.f || c.G < 0.f || c.B < 0.f) return fallback;
	const uint32_t out = (ch(c.R) << 16) | (ch(c.G) << 8) | ch(c.B);
	return out ? out : fallback;
}

float lum(uint32_t c) { return (0.2126f * ((c >> 16) & 255) + 0.7152f * ((c >> 8) & 255) + 0.0722f * (c & 255)) / 255.f; }

// ---------------------------------------------------------------- drawing helpers

/** a filled quad with a colour per corner (a, b, c, d clockwise) */
void quadGrad(ImDrawList* dl, ImVec2 a, ImVec2 b, ImVec2 c, ImVec2 d, ImU32 ca, ImU32 cb, ImU32 cc, ImU32 cd) {
	const ImVec2 uv = dl->_Data->TexUvWhitePixel;
	dl->PrimReserve(6, 4);
	const ImDrawIdx i = static_cast<ImDrawIdx>(dl->_VtxCurrentIdx);
	dl->PrimWriteIdx(i);
	dl->PrimWriteIdx(static_cast<ImDrawIdx>(i + 1));
	dl->PrimWriteIdx(static_cast<ImDrawIdx>(i + 2));
	dl->PrimWriteIdx(i);
	dl->PrimWriteIdx(static_cast<ImDrawIdx>(i + 2));
	dl->PrimWriteIdx(static_cast<ImDrawIdx>(i + 3));
	dl->PrimWriteVtx(a, uv, ca);
	dl->PrimWriteVtx(b, uv, cb);
	dl->PrimWriteVtx(c, uv, cc);
	dl->PrimWriteVtx(d, uv, cd);
}
/** a parallelogram from x0 to x1 (at its top), slanted by `k` px (top edge moved right by k against the bottom) */
void slab(ImDrawList* dl, float x0, float x1, float y0, float y1, float k, ImU32 left, ImU32 right) {
	quadGrad(dl, ImVec2(x0 + k, y0), ImVec2(x1 + k, y0), ImVec2(x1, y1), ImVec2(x0, y1), left, right, right, left);
}
/** a trapezoid: wider at the top (`k` > 0) or at the bottom (`k` < 0) by k on each side */
void trap(ImDrawList* dl, float x0, float x1, float y0, float y1, float k, ImU32 col) {
	dl->AddQuadFilled(ImVec2(x0, y0), ImVec2(x1, y0), ImVec2(x1 - k, y1), ImVec2(x0 + k, y1), col);
}
void trapLine(ImDrawList* dl, float x0, float x1, float y0, float y1, float k, ImU32 col, float t) {
	dl->AddQuad(ImVec2(x0, y0), ImVec2(x1, y0), ImVec2(x1 - k, y1), ImVec2(x0 + k, y1), col, t);
}

struct Text {
	ImFont* font = nullptr;
	float px = 16.f;
	float spacing = 0.f;  // extra px between letters
	ImVec2 size(const std::string& s) const {
		if (!font || s.empty()) return ImVec2(0, 0);
		ImVec2 z = font->CalcTextSizeA(px, FLT_MAX, 0.f, s.c_str());
		if (spacing > 0.f) z.x += spacing * static_cast<float>(utf8Count(s) - 1);
		return z;
	}
	static size_t utf8Count(const std::string& s) {
		size_t n = 0;
		for (unsigned char c : s)
			if ((c & 0xC0) != 0x80) n++;
		return std::max<size_t>(1, n);
	}
	/** drawn with its left at x, its middle at cy */
	void draw(ImDrawList* dl, float x, float cy, const std::string& s, ImU32 col, bool shadow = true) const {
		if (!font || s.empty()) return;
		const float y = std::round(cy - size(s).y * 0.5f);
		auto put = [&](float ox, float oy, ImU32 c) {
			if (spacing <= 0.f) {
				dl->AddText(font, px, ImVec2(std::round(x + ox), y + oy), c, s.c_str());
				return;
			}
			float cx = x + ox;
			for (size_t i = 0; i < s.size();) {
				size_t n = 1;
				const unsigned char c0 = static_cast<unsigned char>(s[i]);
				if (c0 >= 0xF0) n = 4;
				else if (c0 >= 0xE0) n = 3;
				else if (c0 >= 0xC0) n = 2;
				const std::string ch = s.substr(i, n);
				dl->AddText(font, px, ImVec2(std::round(cx), y + oy), c, ch.c_str());
				cx += font->CalcTextSizeA(px, FLT_MAX, 0.f, ch.c_str()).x + spacing;
				i += n;
			}
		};
		if (shadow) put(0.f, std::max(1.f, std::round(px * 0.05f)), rgb(0x000000, 0.45f * (((col >> IM_COL32_A_SHIFT) & 255) / 255.f)));
		put(0.f, 0.f, col);
	}
	void centre(ImDrawList* dl, float cx, float cy, const std::string& s, ImU32 col, bool shadow = true) const {
		draw(dl, cx - size(s).x * 0.5f, cy, s, col, shadow);
	}
	void right(ImDrawList* dl, float rx, float cy, const std::string& s, ImU32 col, bool shadow = true) const {
		draw(dl, rx - size(s).x, cy, s, col, shadow);
	}
	/** the same font, smaller until `s` fits `w` (down to 62 %), then cut with "…" */
	std::string fit(std::string s, float w, Text* out) const {
		*out = *this;
		// no room at all (a crest's radius swings below zero in the goal animation): nothing to write
		if (!(w > 1.f)) return std::string();
		// at least a pixel a step: round(px * 0.94) stays at 8 px from 8 px down, and this loop never ended (Rocket League
		// froze or crashed at the goal of a team without a logo: co-op, Road to Pro's trials; 2026-12-20)
		while (out->size(s).x > w && out->px > px * 0.62f && out->px > 1.f) out->px = std::min(out->px - 1.f, std::round(out->px * 0.94f));
		if (out->size(s).x <= w || !font) return s;
		while (!s.empty() && out->size(s + "\xE2\x80\xA6").x > w) {
			size_t cut = s.size() - 1;
			while (cut > 0 && (static_cast<unsigned char>(s[cut]) & 0xC0) == 0x80) cut--;
			s.erase(cut);
			while (!s.empty() && s.back() == ' ') s.pop_back();
		}
		return s.empty() ? s : s + "\xE2\x80\xA6";
	}
};
}  // namespace

// ------------------------------------------------------------------ the command and the live state (game thread)

void RLCareerCore::handleBoard(const Json& c) {
	board::Profile p;
	std::string why;
	if (!board::parse(c, &p, &why)) {
		logLine("board: not read: " + why);
		return;
	}
	if (!why.empty()) logLine("board: " + why);
	{
		Lock lk(mx_);
		board_ = p;
		boardSince_ = nowMs();
		boardLive_ = BoardLive{};
		// a logo that was not there before may be now (a co-op host's crest drawn by the hub after its first board)
		for (auto it = boardLogos_.begin(); it != boardLogos_.end();) it = it->second ? std::next(it) : boardLogos_.erase(it);
		boardLive_.ivory = c["ivory"].asBool(false);
	}
	if (!p.on) {
		hubLineOff_ = !p.hubLine;
		logLine(hubLineOff_ ? "board: off, only Rocket League's own scoreboard (the hub's score line off too)" : "board: off (the hub's score line stays)");
		closeNoticeWindowIfDone();
		return;
	}
	logLine(std::string("board: ") + board::name(p.design) + " for match " + std::to_string(p.match) + " (" + p.team[0].name + " - " + p.team[1].name +
	        (p.bestOf > 1 ? ", game " + std::to_string(p.game) + " of BO" + std::to_string(p.bestOf) : "") + ")");
}

void RLCareerCore::endBoard(const std::string& why) {
	bool was;
	{
		Lock lk(mx_);
		was = board_.on;
		board_ = board::Profile{};
		boardLive_ = BoardLive{};
	}
	if (was) logLine("board: " + why);
	closeNoticeWindowIfDone();
}

void RLCareerCore::boardCountdown() {
	ServerWrapper sw = menuServer();
	if (sw.IsNull()) return;
	Lock lk(mx_);
	if (board_.on) boardLive_.countdownOn = static_cast<uintptr_t>(sw.memory_address);
}

void RLCareerCore::hubScorebug(bool hide) {
	if (hide == scorebugHidden_ && scorebugChecked_ && !hide) return;
	CVarWrapper cv = cvarManager->getCvar(kHubScorebug);
	if (cv.IsNull()) return;  // the hub's plugin is not (yet) loaded
	if (hide && scorebugHidden_ && scorebugChecked_) {
		// another plugin turned it on again under our board (RL Career+ does when its own HUD goes off or it is
		// unloaded): two score lines at once, so off it goes
		if (cv.getStringValue() != "0") {
			cv.setValue(std::string("0"));
			logLine("board: another plugin turned the hub's score line on again, it is off");
		}
		return;
	}
	const fs::path keep = box_.dir() / L"scorebug-was.txt";
	if (!scorebugChecked_) {
		// Rocket League closed while our board was on: BakkesMod saved the score line as off, put it back
		scorebugChecked_ = true;
		if (!scorebugHidden_) {
			if (auto was = readText(keep)) {
				if (!was->empty() && cv.getStringValue() == "0") cv.setValue(*was);
				removeFile(keep);
				logLine("board: the hub's score line is back as it was (" + *was + ")");
			}
		}
	}
	if (hide == scorebugHidden_) return;
	if (hide) {
		const std::string was = cv.getStringValue();
		if (was == "0") return;  // already off: the player's own choice, nothing to give back
		scorebugWas_ = was;
		scorebugHidden_ = true;
		writeTextAtomic(keep, was);
		cv.setValue(std::string("0"));
		logLine("board: the hub's score line is off while our board shows");
		return;
	}
	scorebugHidden_ = false;
	if (cv.getStringValue() == "0") cv.setValue(scorebugWas_.empty() ? std::string("1") : scorebugWas_);
	removeFile(keep);
	logLine("board: the hub's score line is back");
}

void RLCareerCore::boardTick() {
	const int64_t now = nowMs();
	bool on;
	int64_t since, seen;
	{
		Lock lk(mx_);
		on = board_.on;
		since = boardSince_;
		seen = boardLive_.seenAt;
	}
	// our board takes the place of the hub's score line (rlcareer_scorebug): both at once overlap; "Game default"
	// wants it off too (a standing choice: the next board command says otherwise, and a restart gives it back first)
	hubScorebug(on || hubLineOff_);
	if (!on) return;
	// only the hub's offline match, or a friend's side of a co-op match (the host's hub sent its board here): never
	// online, never freeplay or training
	ServerWrapper sw = menuServer();
	if (sw.IsNull()) {
		{
			Lock lk(mx_);
			boardLive_.show = false;
		}
		// Keep a freshly received board profile alive during a disconnect/map-change transition (e.g. 2v2 -> 3v3)
		if (seen && now - seen > kForgetAfterLeftMs && now - since > 25000) endBoard("the match was left");
		else if (!seen && now - since > kForgetUnusedMs) endBoard("no match came for it");
		else closeNoticeWindowIfDone();
		return;
	}
	applyCareerName();
	int score[2] = {0, 0};
	readScores(sw, score);
	const bool ot = sw.GetbOverTime() != 0;
	const float played = sw.GetTotalGameTimePlayed();
	int secs = sw.GetSecondsRemaining();
	const bool ended = sw.GetbMatchEnded() != 0;
	std::string names[2];
	uint32_t cols[2] = {ui::kBlue, ui::kOrange};
	ArrayWrapper<TeamWrapper> teams = sw.GetTeams();
	for (int i = 0; i < teams.Count(); i++) {
		TeamWrapper t = teams.Get(i);
		if (t.IsNull()) continue;
		const int n = t.GetTeamNum();
		if (n < 0 || n > 1) continue;
		UnrealStringWrapper cn = t.GetCustomTeamName();
		if (!cn.IsNull()) names[n] = cn.ToString();
		cols[n] = fromLinear(t.GetPrimaryColor(), cols[n]);
	}
	bool wantWindow = false;
	{
		Lock lk(mx_);
		BoardLive& b = boardLive_;
		if (b.seenAt && !ended) {
			if (score[0] > b.score[0]) b.goal = 0, b.goalAt = now;
			else if (score[1] > b.score[1]) b.goal = 1, b.goalAt = now;
			if (ot && !b.ot) b.otAt = now;
		}
		if (!ended || score[0] != 0 || score[1] != 0 || (b.score[0] == 0 && b.score[1] == 0)) {
			b.score[0] = score[0];
			b.score[1] = score[1];
		}
		if (!ot) b.otBase = -1.f;
		else if (b.otBase < 0.f) b.otBase = played;
		b.secs = ot ? static_cast<int>(std::max(0.f, played - b.otBase)) : secs;
		b.ot = ot;
		b.names[0] = names[0];
		b.names[1] = names[1];
		b.gameCol[0] = cols[0];
		b.gameCol[1] = cols[1];
		b.seenAt = now;
		// not before the first kickoff countdown: until then the hub's match card (teams, game of the series) is up
		const uintptr_t addr = static_cast<uintptr_t>(sw.memory_address);
		if (ended) {
			if (b.ivory && !b.finalAt) b.finalAt = now;
			b.countdownOn = 0;
		} else {
			b.finalAt = 0;
			if (b.countdownOn != addr && (sw.GetbRoundActive() != 0 || played > 0.5f)) b.countdownOn = addr;
		}
		const bool holdFinal = b.ivory && ended && b.finalAt && (now - b.finalAt < 4200);
		b.show = (!ended && b.countdownOn == addr) || holdFinal;
		wantWindow = b.show && !ed_.menuOpen && b.opens < kMaxOpens && now - boardOpenAsked_ > kReopenEveryMs;
		if (wantWindow) {
			boardOpenAsked_ = now;
			b.opens++;
		}
	}
	if (wantWindow) showNoticeWindow();
	if (ended && !boardLive_.show) closeNoticeWindowIfDone();
}

// ------------------------------------------------------------------ fonts and logos (render thread)

void RLCareerCore::loadBoardFonts(float s) {
	if (boardFontsQueued_) {
		GuiManagerWrapper gui = gameWrapper->GetGUIManager();
		if (!gui.memory_address) return;
		if (!boardFont_[0]) boardFont_[0] = gui.GetFont("rlcc_board_italic");
		if (!boardFont_[1]) boardFont_[1] = gui.GetFont("rlcc_board_black");
		if (!boardFont_[2]) boardFont_[2] = gui.GetFont("rlcc_board_din");
		return;
	}
	boardFontsQueued_ = true;
	boardFontScale_ = s;
	// fonts that come with Windows, copied next to our data once (BakkesMod loads fonts from its data folder)
	fs::path dir = box_.dir() / L"fonts";
	std::error_code ec;
	fs::create_directories(dir, ec);
	wchar_t win[MAX_PATH] = {0};
	GetWindowsDirectoryW(win, MAX_PATH);
	const wchar_t* files[3] = {L"seguibli.ttf", L"seguibl.ttf", L"bahnschrift.ttf"};
	for (const wchar_t* f : files) {
		fs::path src = fs::path(win) / L"Fonts" / f, dst = dir / f;
		if (!fs::exists(dst, ec) && fs::exists(src, ec)) fs::copy_file(src, dst, ec);
	}
	static const ImWchar* const ranges = keepRanges({0x0020, 0x00FF, 0x0100, 0x017F, 0x2010, 0x205E});
	GuiManagerWrapper gui = gameWrapper->GetGUIManager();
	if (!gui.memory_address) return;
	const char* names[3] = {"rlcc_board_italic", "rlcc_board_black", "rlcc_board_din"};
	const char* paths[3] = {"../rlcareercore/fonts/seguibli.ttf", "../rlcareercore/fonts/seguibl.ttf", "../rlcareercore/fonts/bahnschrift.ttf"};
	const float px[3] = {36.f, 60.f, 30.f};
	for (int i = 0; i < 3; i++) {
		if (!fs::exists(dir / files[i], ec)) continue;
		auto [r, f] = gui.LoadFont(names[i], paths[i], static_cast<int>(std::round(px[i] * s)), nullptr, ranges);
		if (r == 2) boardFont_[i] = f;
	}
}

void* RLCareerCore::boardLogo(const std::string& file) {
	if (file.empty()) return nullptr;
	auto it = boardLogos_.find(file);
	if (it == boardLogos_.end()) {
		fs::path p = box_.dir() / L"board" / fromUtf8(file);
		std::error_code ec;
		if (!fs::exists(p, ec)) {
			boardLogos_[file] = nullptr;
			return nullptr;
		}
		it = boardLogos_.emplace(file, std::make_shared<ImageWrapper>(p, false, true)).first;
	}
	return it->second ? it->second->GetImGuiTex() : nullptr;
}

// ------------------------------------------------------------------ drawing (render thread, under mx_)

namespace {
struct Side {
	std::string name, tag;
	uint32_t col = 0, col2 = 0;
	void* logo = nullptr;
	float lw = 0.f, lh = 0.f;  // the logo's size in pixels (its proportions), 0 when not known
	int score = 0, wins = 0;
};

/** a team's logo, or its tag in a badge of its colours, fitted into the square at c with half side r */
void crest(ImDrawList* dl, const Side& t, ImVec2 c, float r, const Text& font) {
	if (!(r >= 2.f)) return;  // the goal animation's bounce takes the radius through zero and below
	if (t.logo) {
		float fx = 1.f, fy = 1.f;
		board::fitAspect(t.lw, t.lh, &fx, &fy);
		dl->AddImage(t.logo, ImVec2(c.x - r * fx, c.y - r * fy), ImVec2(c.x + r * fx, c.y + r * fy));
		return;
	}
	const float k = std::round(r * 0.16f);
	dl->AddRectFilled(ImVec2(c.x - r, c.y - r), ImVec2(c.x + r, c.y + r), rgb(board::shade(t.col, -0.55f), 0.95f), k);
	dl->AddRect(ImVec2(c.x - r, c.y - r), ImVec2(c.x + r, c.y + r), rgb(t.col), k, ImDrawCornerFlags_All, std::max(1.f, std::round(r * 0.08f)));
	Text f = font;
	std::string tag = f.fit(t.tag, r * 1.6f, &f);
	f.centre(dl, c.x, c.y, tag, rgb(0xffffff));
}

/** series dots: `need` circles, the first `wins` filled */
void dots(ImDrawList* dl, float x, float cy, float r, float gap, int need, int wins, uint32_t col, bool rightToLeft) {
	for (int i = 0; i < need; i++) {
		const int k = rightToLeft ? need - 1 - i : i;
		const ImVec2 c(x + static_cast<float>(i) * (2.f * r + gap) + r, cy);
		if (k < wins) {
			dl->AddCircleFilled(c, r * 1.6f, rgb(col, 0.18f), 20);
			dl->AddCircleFilled(c, r, rgb(col), 20);
		} else {
			dl->AddCircle(c, r - 0.5f, rgb(0xffffff, 0.75f), 20, std::max(1.f, r * 0.22f));
		}
	}
}

/** striped bars (Cyber): `need` slanted bars, the first `wins` lit */
void stripes(ImDrawList* dl, float x, float y, float h, float w, float gap, int need, int wins, uint32_t col, bool rightToLeft) {
	const float k = h * 0.6f;
	for (int i = 0; i < need; i++) {
		const int idx = rightToLeft ? need - 1 - i : i;
		const float x0 = x + static_cast<float>(i) * (w + gap);
		const bool lit = idx < wins;
		dl->AddQuadFilled(ImVec2(x0 + k, y), ImVec2(x0 + w + k, y), ImVec2(x0 + w, y + h), ImVec2(x0, y + h), lit ? rgb(col) : rgb(col, 0.22f));
	}
}
}  // namespace

void RLCareerCore::renderBoard() {
	boardBottom_ = 0.f;
	if (!board_.on || !boardLive_.show) return;
	ImGuiIO& io = ImGui::GetIO();
	const float sw = io.DisplaySize.x, sh = io.DisplaySize.y;
	if (sw <= 0.f || sh <= 0.f) return;
	const float u = sh / 1080.f;
	loadBoardFonts(u);
	ImFont* fallback = ImGui::GetFont();
	auto font = [&](int i, float px1080) {
		Text t;
		t.font = boardFont_[i] ? boardFont_[i] : (fontBig_ ? fontBig_ : fallback);
		t.px = std::round(px1080 * u);
		return t;
	};

	const board::Profile& p = board_;
	const BoardLive& live = boardLive_;
	const bool de = lang_de();
	// the two teams: the hub's names and colours, else the game's
	Side side[2];
	for (int i = 0; i < 2; i++) {
		const board::Team& t = p.team[i];
		Side& s = side[i];
		s.name = board::upper(!t.name.empty() ? t.name : !live.names[i].empty() ? live.names[i] : (i == 0 ? (de ? "Blau" : "Blue") : "Orange"));
		s.tag = !t.tag.empty() ? t.tag : board::tagOf(s.name, "");
		s.col = t.hasColor ? t.color : live.gameCol[i];
		s.col2 = t.hasColor ? t.color2 : board::shade(s.col, -0.55f);
		// a team colour that is almost black reads as nothing on the dark board: its second colour, else the side's
		if (lum(s.col) < 0.12f) s.col = lum(s.col2) >= 0.12f ? s.col2 : (i == 0 ? ui::kBlue : ui::kOrange);
		s.logo = boardLogo(t.logo);
		if (s.logo) {
			auto it = boardLogos_.find(t.logo);
			if (it != boardLogos_.end() && it->second) {
				const Vector2 z = it->second->GetSize();
				s.lw = static_cast<float>(z.X);
				s.lh = static_cast<float>(z.Y);
			}
		}
		s.score = live.score[i];
		s.wins = p.wins[i];
	}
	// two teams in (almost) the same colour: orange keeps the game's orange
	if (board::distance(side[0].col, side[1].col) < 90.f) side[1].col = board::distance(side[0].col, ui::kOrange) >= 90.f ? ui::kOrange : ui::kBlue;

	const std::string evLine = board::eventLine(p);
	const std::string gmLine = board::gameLine(p.game, p.bestOf, de);
	const int need = board::winsNeeded(p.bestOf);
	const board::Size z = board::size(p.design, sw, sh, !evLine.empty(), !gmLine.empty());
	const float W = z.width, x0 = std::round((sw - W) * 0.5f), cx = std::round(sw * 0.5f);
	const float mt = z.mainTop, mh = z.mainH, my = mt + mh * 0.5f;
	const float cw = z.centreW;
	const std::string clockText = board::clock(live.secs, live.ot);
	ImDrawList* dl = ImGui::GetBackgroundDrawList();

	if (live.ivory) {
#include "ivory.inl"
	} else if (p.design == board::Design::Pro) {
		const float k = std::round(mh * 0.32f);
		const float scoreW = std::round(cw * 0.25f), clockW = cw - 2.f * scoreW;
		const float c0 = cx - cw * 0.5f, c1 = cx + cw * 0.5f;
		const float logoW = std::round(mh * 1.3f);
		// the opaque backing over the game's scorebug, from the top of the screen
		dl->AddRectFilled(ImVec2(c0 + k * 0.5f, 0.f), ImVec2(c1 - k * 0.5f, mt + mh), rgb(0x0e1014, 0.96f));
		// the line above: competition, round, best of
		if (!evLine.empty()) {
			Text f = font(2, 17.f);
			f.spacing = std::round(1.6f * u);
			const float tw = std::max(cw * 1.35f, f.size(evLine).x + 80.f * u);
			trap(dl, cx - tw * 0.5f - mt * 0.6f, cx + tw * 0.5f + mt * 0.6f, 0.f, mt, mt * 0.6f, rgb(0x14171d, 0.94f));
			dl->AddLine(ImVec2(cx - tw * 0.5f, mt - 1.f), ImVec2(cx + tw * 0.5f, mt - 1.f), rgb(0xffffff, 0.10f), 1.f);
			f.centre(dl, cx, mt * 0.52f, evLine, rgb(0xffffff, 0.92f));
		}
		for (int i = 0; i < 2; i++) {
			const Side& t = side[i];
			const bool L = i == 0;
			const uint32_t dark = board::shade(t.col, -0.62f), mid = board::shade(t.col, -0.25f);
			// the name plate: from the edge to the score box, dark into the team colour (both score boxes sit inside
			// the centre, c0..c1: the plates meet them there, on either side)
			const float a = L ? x0 + logoW * 0.55f : c1, b = L ? c0 : x0 + W - logoW * 0.55f;
			if (L) slab(dl, a, b, mt, mt + mh, k, rgb(dark, 0.96f), rgb(mid, 0.98f));
			else slab(dl, a, b, mt, mt + mh, k, rgb(mid, 0.98f), rgb(dark, 0.96f));
			// the logo block at the outer end, with a bright edge stripe
			const float la = L ? x0 : x0 + W - logoW, lb = la + logoW;
			slab(dl, la, lb, mt, mt + mh, k, rgb(0x0c0d11, 0.97f), rgb(0x16181e, 0.97f));
			const float st = std::round(mh * 0.10f);
			if (L) slab(dl, la - st, la + st * 0.4f, mt, mt + mh, k, rgb(board::shade(t.col, 0.15f)), rgb(t.col));
			else slab(dl, lb - st * 0.4f, lb + st, mt, mt + mh, k, rgb(t.col), rgb(board::shade(t.col, 0.15f)));
			crest(dl, t, ImVec2(std::round((la + lb) * 0.5f + k * 0.5f), my), std::round(mh * 0.34f), font(1, 22.f));
			// the name
			Text nf;
			const float nameW = (L ? c0 - lb : la - c1) - k * 2.2f;
			const std::string nm = font(0, 36.f).fit(t.name, nameW, &nf);
			const float ncx = L ? (lb + c0) * 0.5f + k * 0.3f : (c1 + la) * 0.5f + k * 0.3f;
			nf.centre(dl, ncx, my, nm, rgb(0xffffff));
			// the score box
			const float sa = L ? c0 : c1 - scoreW, sb = sa + scoreW;
			slab(dl, sa, sb, mt, mt + mh, k, rgb(board::shade(t.col, -0.08f)), rgb(board::shade(t.col, 0.08f)));
			font(1, 60.f).centre(dl, (sa + sb) * 0.5f + k * 0.5f, my, std::to_string(t.score), rgb(board::textOn(t.col)), false);
		}
		// the clock: white, the darker the closer to the end
		slab(dl, c0 + scoreW, c1 - scoreW, mt, mt + mh, k, rgb(0xf4f5f7), rgb(0xdfe2e7));
		font(1, 54.f).centre(dl, cx + k * 0.5f, my, clockText, rgb(live.ot ? 0xb3261e : 0x14161b), false);
		// under it: game n of the series, and the dots
		if (!gmLine.empty()) {
			Text f = font(2, 17.f);
			f.spacing = std::round(1.4f * u);
			const float bh = z.height - (mt + mh), gw = std::max(clockW * 1.25f, f.size(gmLine).x + 40.f * u);
			trap(dl, cx - gw * 0.5f, cx + gw * 0.5f, mt + mh, z.height, bh * 0.3f, rgb(0x14171d, 0.94f));
			f.centre(dl, cx, mt + mh + bh * 0.5f, gmLine, rgb(0xffffff, 0.92f));
			const float r = std::round(6.5f * u), gap = std::round(9.f * u), dw = need * 2.f * r + (need - 1) * gap;
			const float plate = dw + 2.f * r + 24.f * u;
			trap(dl, cx - gw * 0.5f - plate, cx - gw * 0.5f, mt + mh, z.height, 0.f, rgb(0x0e1014, 0.88f));
			trap(dl, cx + gw * 0.5f, cx + gw * 0.5f + plate, mt + mh, z.height, 0.f, rgb(0x0e1014, 0.88f));
			dots(dl, cx - gw * 0.5f - plate + (plate - dw) * 0.5f, mt + mh + bh * 0.5f, r, gap, need, side[0].wins, side[0].col, false);
			dots(dl, cx + gw * 0.5f + (plate - dw) * 0.5f, mt + mh + bh * 0.5f, r, gap, need, side[1].wins, side[1].col, false);
		}
	} else if (p.design == board::Design::Minimal) {
		const float k = std::round(mh * 0.34f);
		const float r = std::round(mh * 0.5f);
		const float c0 = cx - cw * 0.5f, c1 = cx + cw * 0.5f;
		const float scoreW = std::round(cw * 0.25f);
		// the bar: one dark pill
		dl->AddRectFilled(ImVec2(c0, 0.f), ImVec2(c1, mt + mh), rgb(0x0f1116, 0.97f));
		dl->AddRectFilled(ImVec2(x0, mt), ImVec2(x0 + W, mt + mh), rgb(0x0f1116, 0.90f), r);
		dl->AddRect(ImVec2(x0, mt), ImVec2(x0 + W, mt + mh), rgb(0xffffff, 0.07f), r, ImDrawCornerFlags_All, 1.f);
		// a glowing line under each half in the team colour, fading to the middle
		const float lt = std::max(2.f, std::round(3.f * u)), ly = mt + mh - lt;
		for (int i = 0; i < 2; i++) {
			const uint32_t col = side[i].col;
			const float a = i == 0 ? x0 + r : c1, b = i == 0 ? c0 : x0 + W - r;
			const ImU32 strong = rgb(col, 0.95f), faint = rgb(col, 0.f);
			dl->AddRectFilledMultiColor(ImVec2(a, ly), ImVec2(b, ly + lt), i == 0 ? faint : strong, i == 0 ? strong : faint, i == 0 ? strong : faint, i == 0 ? faint : strong);
			dl->AddRectFilledMultiColor(ImVec2(a, ly - 6.f * u), ImVec2(b, ly), i == 0 ? rgb(col, 0.f) : rgb(col, 0.14f), i == 0 ? rgb(col, 0.14f) : rgb(col, 0.f),
			                            i == 0 ? rgb(col, 0.14f) : rgb(col, 0.f), i == 0 ? rgb(col, 0.f) : rgb(col, 0.14f));
		}
		for (int i = 0; i < 2; i++) {
			const Side& t = side[i];
			const bool L = i == 0;
			const float lr = std::round(mh * 0.30f);
			const float lcx = L ? x0 + r + lr * 0.6f : x0 + W - r - lr * 0.6f;
			crest(dl, t, ImVec2(lcx, my), lr, font(2, 20.f));
			Text nf, base = font(2, 30.f);
			base.spacing = std::round(4.f * u);
			const float from = L ? lcx + lr + 26.f * u : c1 + 26.f * u, to = L ? c0 - 26.f * u : lcx - lr - 26.f * u;
			const std::string nm = base.fit(t.name, to - from, &nf);
			if (L) nf.draw(dl, from, my, nm, rgb(0xffffff, 0.96f));
			else nf.right(dl, to, my, nm, rgb(0xffffff, 0.96f));
			// the score: an angled grey box with the team colour on its outer edge
			const float sa = L ? c0 : c1 - scoreW, sb = sa + scoreW;
			// the outer edge slants inwards towards the bottom; the inner edge meets the clock straight
			if (L) quadGrad(dl, ImVec2(sa, mt), ImVec2(sb, mt), ImVec2(sb, mt + mh), ImVec2(sa + k, mt + mh), rgb(0x3a3e47), rgb(0x2a2d34), rgb(0x24272d), rgb(0x30333b));
			else quadGrad(dl, ImVec2(sa, mt), ImVec2(sb, mt), ImVec2(sb - k, mt + mh), ImVec2(sa, mt + mh), rgb(0x2a2d34), rgb(0x3a3e47), rgb(0x30333b), rgb(0x24272d));
			const float lw = std::max(2.f, std::round(2.5f * u));
			if (L) dl->AddLine(ImVec2(sa, mt + 1.f), ImVec2(sa + k, mt + mh - 1.f), rgb(t.col), lw);
			else dl->AddLine(ImVec2(sb, mt + 1.f), ImVec2(sb - k, mt + mh - 1.f), rgb(t.col), lw);
			font(1, 58.f).centre(dl, (sa + sb) * 0.5f + (L ? k * 0.3f : -k * 0.3f), my, std::to_string(t.score), rgb(0xffffff), false);
		}
		dl->AddRectFilled(ImVec2(c0 + scoreW, mt), ImVec2(c1 - scoreW, mt + mh), rgb(0x16181e, 0.99f));
		font(1, 50.f).centre(dl, cx, my, clockText, rgb(live.ot ? 0xff8a7a : 0xffffff), false);
		if (!gmLine.empty()) {
			Text f = font(2, 17.f);
			f.spacing = std::round(2.2f * u);
			const float bh = z.height - (mt + mh), gw = f.size(gmLine).x + 44.f * u;
			trap(dl, cx - gw * 0.5f, cx + gw * 0.5f, mt + mh, z.height, bh * 0.35f, rgb(0x16181e, 0.95f));
			f.centre(dl, cx, mt + mh + bh * 0.45f, gmLine, rgb(0xffffff, 0.88f));
		}
	} else if (p.design == board::Design::Cyber) {
		const float k = std::round(mh * 0.34f);
		const float c0 = cx - cw * 0.5f, c1 = cx + cw * 0.5f;
		const float scoreW = std::round(cw * 0.27f);
		const float cut = std::round(mh * 0.22f);
		const ImU32 frame = rgb(0x9cc2ea, 0.55f), fill = rgb(0x0b0f16, 0.90f);
		dl->AddRectFilled(ImVec2(c0, 0.f), ImVec2(c1, mt + mh), rgb(0x0b0f16, 0.97f));
		// the frame: a long plate with cut corners, a thin light edge and small marks
		const ImVec2 poly[8] = {ImVec2(x0 + cut, mt), ImVec2(x0 + W - cut, mt), ImVec2(x0 + W, mt + cut), ImVec2(x0 + W, mt + mh - cut),
		                        ImVec2(x0 + W - cut, mt + mh), ImVec2(x0 + cut, mt + mh), ImVec2(x0, mt + mh - cut), ImVec2(x0, mt + cut)};
		dl->AddConvexPolyFilled(poly, 8, fill);
		dl->AddPolyline(poly, 8, frame, true, std::max(1.f, std::round(1.4f * u)));
		const float pm = std::round(5.f * u);
		for (float px : {x0 + cut * 1.4f, x0 + W - cut * 1.4f})
			for (float py : {mt + cut * 1.5f, mt + mh - cut * 1.5f}) {
				dl->AddLine(ImVec2(px - pm, py), ImVec2(px + pm, py), rgb(0x9cc2ea, 0.5f), 1.f);
				dl->AddLine(ImVec2(px, py - pm), ImVec2(px, py + pm), rgb(0x9cc2ea, 0.5f), 1.f);
			}
		// the line above
		if (!evLine.empty()) {
			Text f = font(2, 17.f);
			f.spacing = std::round(2.f * u);
			const float tw = f.size(evLine).x + 64.f * u;
			trap(dl, cx - tw * 0.5f - mt * 0.5f, cx + tw * 0.5f + mt * 0.5f, 0.f, mt - 3.f * u, mt * 0.5f, rgb(0x0b0f16, 0.94f));
			trapLine(dl, cx - tw * 0.5f - mt * 0.5f, cx + tw * 0.5f + mt * 0.5f, 0.f, mt - 3.f * u, mt * 0.5f, frame, 1.2f * u);
			const float ly = std::round(mt * 0.55f);
			dl->AddLine(ImVec2(cx - tw * 0.5f - mt * 0.5f - 120.f * u, ly), ImVec2(cx - tw * 0.5f - mt * 0.4f, ly), rgb(0x9cc2ea, 0.35f), 1.f);
			dl->AddLine(ImVec2(cx + tw * 0.5f + mt * 0.4f, ly), ImVec2(cx + tw * 0.5f + mt * 0.5f + 120.f * u, ly), rgb(0x9cc2ea, 0.35f), 1.f);
			f.centre(dl, cx, mt * 0.48f, evLine, rgb(0xffffff, 0.92f));
		}
		for (int i = 0; i < 2; i++) {
			const Side& t = side[i];
			const bool L = i == 0;
			const float lr = std::round(mh * 0.31f);
			const float lcx = L ? x0 + cut + lr + 18.f * u : x0 + W - cut - lr - 18.f * u;
			crest(dl, t, ImVec2(lcx, my), lr, font(2, 20.f));
			Text nf;
			const float from = L ? lcx + lr + 20.f * u : c1 + k + 18.f * u, to = L ? c0 - k - 18.f * u : lcx - lr - 20.f * u;
			const std::string nm = font(0, 32.f).fit(t.name, to - from, &nf);
			if (L) nf.draw(dl, from, my, nm, rgb(0xffffff));
			else nf.right(dl, to, my, nm, rgb(0xffffff));
			// the score: a glowing angled box in the team colour
			const float sa = L ? c0 : c1 - scoreW, sb = sa + scoreW;
			const uint32_t hi = board::shade(t.col, 0.22f), lo = board::shade(t.col, -0.35f);
			for (int g = 3; g >= 1; g--) {
				const float e = g * 3.f * u;
				if (L) slab(dl, sa - e, sb + e, mt - e * 0.5f, mt + mh + e * 0.5f, -k, rgb(t.col, 0.06f), rgb(t.col, 0.06f));
				else slab(dl, sa - e, sb + e, mt - e * 0.5f, mt + mh + e * 0.5f, k, rgb(t.col, 0.06f), rgb(t.col, 0.06f));
			}
			if (L) quadGrad(dl, ImVec2(sa - k, mt), ImVec2(sb, mt), ImVec2(sb + k, mt + mh), ImVec2(sa, mt + mh), rgb(hi), rgb(t.col), rgb(lo), rgb(t.col));
			else quadGrad(dl, ImVec2(sa, mt), ImVec2(sb + k, mt), ImVec2(sb, mt + mh), ImVec2(sa - k, mt + mh), rgb(t.col), rgb(hi), rgb(t.col), rgb(lo));
			font(1, 58.f).centre(dl, (sa + sb) * 0.5f, my, std::to_string(t.score), rgb(board::textOn(t.col)), false);
			// stripes under the name: the series
			if (need > 0) {
				const float sh2 = std::round(9.f * u), swd = std::round(22.f * u), gap = std::round(6.f * u);
				const float total = need * swd + (need - 1) * gap;
				const float sx = L ? c0 - k - 40.f * u - total : c1 + k + 40.f * u;
				stripes(dl, sx, mt + mh + std::round(8.f * u), sh2, swd, gap, need, t.wins, t.col, !L);
			}
		}
		dl->AddRectFilled(ImVec2(c0 + scoreW, mt), ImVec2(c1 - scoreW, mt + mh), rgb(0x0b0f16, 0.98f));
		font(1, 54.f).centre(dl, cx, my, clockText, rgb(live.ot ? 0xff8a7a : 0xffffff), false);
		if (!gmLine.empty()) {
			Text f = font(2, 17.f);
			f.spacing = std::round(2.f * u);
			const float bh = z.height - (mt + mh), gw = f.size(gmLine).x + 56.f * u;
			trap(dl, cx - gw * 0.5f - bh * 0.5f, cx + gw * 0.5f + bh * 0.5f, mt + mh, z.height, bh * 0.5f, rgb(0x0b0f16, 0.94f));
			trapLine(dl, cx - gw * 0.5f - bh * 0.5f, cx + gw * 0.5f + bh * 0.5f, mt + mh, z.height, bh * 0.5f, frame, 1.2f * u);
			f.centre(dl, cx, mt + mh + bh * 0.5f, gmLine, rgb(0xffffff, 0.9f));
		}
	}
	boardBottom_ = z.height;
	// the notices at the top centre go under the board
	if (noticePos_ == notices::Pos::TopCenter) noticeStacked_ = std::max(noticeStacked_, boardBottom_ + notices::gap(sh) - std::round(sh * notices::kUnderScoreboard));
}

}  // namespace rlcc
