// The stream overlay in the game (stream.h): while the user streams in the Social Hub, a red LIVE badge, the
// viewers and the chat show at the spot the user chose (the hub's settings under Socials), in freeplay, training
// and the hub's matches (or only in matches). A friend in a co-op match streams too: their game calls that match online,
// but it is the hub's (coopGuestServer_), so their chat shows there as well; in any other online match never. In the
// hub's match the score goes back to the core as "stream-score" whenever it changes, so the chat reacts while it happens.
//
// Drawn like the match notices: text with a soft shadow, the chat on a faint dark panel so it stays readable on a
// bright pitch. Our window is opened for it like for the scoreboard (no input taken).
#include "imgui.h"

#include "plugin.h"
#include "notice_ui.h"
#include "stream.h"
#include "ui_kit.h"
#include "util.h"

#include "bakkesmod/wrappers/includes.h"

#include <algorithm>
#include <cfloat>
#include <cmath>

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int64_t kStaleMs = 20000;        // no "stream" command for this long (the hub was closed): hidden
constexpr int64_t kReopenEveryMs = 1500;   // our window closed (Esc, BakkesMod): opened again
constexpr int kMaxOpens = 6;               // ... but not over and over (something keeps closing it)

/** text with a drop shadow and a faint rim, wrapped at `wrap` pixels (0: one line) */
void shadowText(ImDrawList* dl, ImFont* f, float px, ImVec2 p, ImU32 col, const std::string& t, float wrap, float alpha, float o) {
	if (!f || t.empty() || alpha <= 0.f) return;
	const char* b = t.c_str();
	const char* e = b + t.size();
	dl->AddText(f, px, ImVec2(p.x + o * 0.5f, p.y + o * 1.5f), ui::rgb(0x000000, 0.55f * alpha), b, e, wrap);
	dl->AddText(f, px, ImVec2(p.x - o * 0.5f, p.y), ui::rgb(0x000000, 0.25f * alpha), b, e, wrap);
	dl->AddText(f, px, p, ui::fade(col, alpha), b, e, wrap);
}

uint32_t kindColor(const std::string& kind) {
	if (kind == "follow" || kind == "sub") return 0xB18CFFu;
	if (kind == "raid") return 0xFFB35Cu;
	if (kind == "live" || kind == "end") return 0xFF7A7Au;
	return 0xC8CCD4u;
}
}  // namespace

void RLCareerCore::handleStream(const Json& c) {
	stream::Profile p;
	std::string why;
	if (!stream::parse(c, &p, &why)) {
		logLine("stream: " + why);
		return;
	}
	if (!why.empty()) logLine("stream: " + why);
	const int64_t now = nowMs();
	Lock lk(mx_);
	const bool was = stream_.on;
	const bool moved = was && p.on && (p.pos != stream_.pos || p.dx != stream_.dx || p.dy != stream_.dy);
	if (!p.on) {
		stream_ = stream::Profile{};
		streamSeen_.clear();
		streamShow_ = false;
		if (was) logLine("stream: ended, the overlay is gone");
		return;
	}
	// a line seen before keeps its age; one the core no longer sends is forgotten
	std::map<int, int64_t> seen;
	for (const stream::Line& l : p.lines) {
		auto it = streamSeen_.find(l.id);
		seen[l.id] = it != streamSeen_.end() ? it->second : now;
	}
	streamSeen_.swap(seen);
	stream_ = p;
	streamAt_ = now;
	const std::string spot = std::string(notices::name(p.pos)) + (p.dx || p.dy ? " (" + std::to_string(p.dx) + ", " + std::to_string(p.dy) + ")" : "");
	if (!was) logLine("stream: live \"" + p.title + "\", the overlay shows at " + spot);
	else if (moved) logLine("stream: the overlay moves to " + spot);
}

void RLCareerCore::streamTick() {
	const int64_t now = nowMs();
	bool on, show = false;
	stream::Where wh;
	{
		Lock lk(mx_);
		if (stream_.on && now - streamAt_ > kStaleMs) {
			logLine("stream: no word from the hub for a while, the overlay hides");
			stream_ = stream::Profile{};
			streamSeen_.clear();
		}
		on = stream_.on;
		wh = stream_.where;
	}
	if (on) show = stream::shows(wh, menuHere(), where_ == Where::Freeplay || where_ == Where::Training);

	// the score of the hub's match, back to the core on every change (online only in the co-op match we joined)
	ServerWrapper sw = on ? menuServer() : ServerWrapper(0);
	if (sw.IsNull()) {
		streamMatch_ = 0;
	} else {
		CarWrapper car = gameWrapper->GetLocalCar();
		if (!car.IsNull()) {
			const int t = car.GetTeamNum2();
			if (t == 0 || t == 1) streamTeam_ = t;
		}
		int score[2] = {0, 0};
		if (streamTeam_ >= 0 && readScores(sw, score)) {
			stream::Score s;
			s.my = score[streamTeam_];
			s.their = score[1 - streamTeam_];
			s.ot = sw.GetbOverTime() != 0;
			s.ended = sw.GetbMatchEnded() != 0;
			s.guest = where_ == Where::Online;
			const uintptr_t addr = static_cast<uintptr_t>(sw.memory_address);
			const bool start = addr != streamMatch_;
			if (start || s != streamScore_) {
				// a match joined at its end (a replay of the result screen) is no new game for the chat
				if (!(start && s.ended)) box_.sendEvent("stream-score", stream::scoreEvent(s, start));
				streamMatch_ = addr;
				streamScore_ = s;
			}
		}
	}

	bool wantWindow = false;
	{
		Lock lk(mx_);
		streamShow_ = show;
		if (!show) streamOpens_ = 0;
		wantWindow = show && !ed_.menuOpen && streamOpens_ < kMaxOpens && now - streamOpenAsked_ > kReopenEveryMs;
		if (wantWindow) {
			streamOpenAsked_ = now;
			streamOpens_++;
		}
	}
	if (wantWindow) showNoticeWindow();
	else if (!show) closeNoticeWindowIfDone();
}

// ------------------------------------------------------------------ the overlay (render thread, under mx_)

void RLCareerCore::renderStream() {
	if (!stream_.on || !streamShow_) return;
	ImGuiIO& io = ImGui::GetIO();
	if (io.DisplaySize.x <= 0.f || io.DisplaySize.y <= 0.f) return;
	const ui::NoticeStyle st = noticeStyle();
	const float k = stream_.scale;
	const float s = st.s * k;
	const float o = std::max(1.f, std::round(s));
	ImFont* fBadge = st.title;
	const float pxBadge = std::round(st.titlePx * k * 1.1f);
	ImFont* fChat = st.sub;
	const float pxChat = std::round(st.subPx * k * 0.9f);
	if (!fBadge || !fChat) return;
	const float wrap = std::round(430.f * s);
	const float pad = std::round(10.f * s);
	const float rowGap = std::round(5.f * s);
	const int64_t now = nowMs();

	// the badge row: [● LIVE]  1'234 Zuschauer
	const std::string live = "LIVE";
	const ImVec2 liveSize = fBadge->CalcTextSizeA(pxBadge, FLT_MAX, 0.f, live.c_str());
	const float dotR = std::round(4.f * s);
	const float badgeW = std::round(liveSize.x + dotR * 2.f + 22.f * s);
	const float badgeH = std::round(liveSize.y + 8.f * s);
	std::string viewers;
	if (stream_.showViewers) viewers = stream::viewersText(stream_.viewers, lang_de()) + (lang_de() ? " Zuschauer" : " viewers");
	const ImVec2 viewSize = viewers.empty() ? ImVec2(0.f, 0.f) : fChat->CalcTextSizeA(pxChat, FLT_MAX, 0.f, viewers.c_str());
	const float rowW = badgeW + (viewers.empty() ? 0.f : std::round(10.f * s) + viewSize.x);
	float total = badgeH;
	std::string title;
	ImVec2 titleSize(0.f, 0.f);
	if (stream_.showTitle && !stream_.title.empty()) {
		title = stream_.title;
		titleSize = fChat->CalcTextSizeA(pxChat, FLT_MAX, wrap, title.c_str());
		total += rowGap + titleSize.y;
	}

	// the chat: the newest lines still alive, oldest at the top
	struct Row {
		std::string full, name;
		uint32_t col;
		float alpha;
		ImVec2 size;
	};
	std::vector<Row> rows;
	if (stream_.showChat) {
		for (auto it = stream_.lines.rbegin(); it != stream_.lines.rend() && static_cast<int>(rows.size()) < stream_.maxLines; ++it) {
			auto seen = streamSeen_.find(it->id);
			const float a = stream::lineAlpha(seen != streamSeen_.end() ? now - seen->second : 0, stream_.lineSeconds);
			if (a <= 0.f) continue;
			Row r;
			r.name = it->name;
			r.full = it->name.empty() ? it->text : it->name + ": " + it->text;
			r.col = it->name.empty() ? kindColor(it->kind) : stream::nameColor(it->name);
			r.alpha = a;
			r.size = fChat->CalcTextSizeA(pxChat, FLT_MAX, wrap, r.full.c_str());
			rows.push_back(r);
		}
		std::reverse(rows.begin(), rows.end());
	}
	float chatW = 0.f, chatH = 0.f;
	for (const Row& r : rows) {
		chatW = std::max(chatW, r.size.x);
		chatH += r.size.y + rowGap;
	}
	if (!rows.empty()) total += rowGap * 2.f + chatH - rowGap + pad * 2.f;
	const float width = std::ceil(std::max(rowW, rows.empty() ? 0.f : chatW + pad * 2.f));

	const notices::Spot at = stream::place(stream_, io.DisplaySize.x, io.DisplaySize.y, width, total);
	const int align = notices::align(stream_.pos);
	auto xFor = [&](float w) { return align < 0 ? at.x : align > 0 ? at.x + width - w : at.x + std::round((width - w) * 0.5f); };
	ImDrawList* dl = ImGui::GetForegroundDrawList();
	float y = at.y;

	// the badge: red, a white dot that pulses
	{
		const float x = xFor(rowW);
		dl->AddRectFilled(ImVec2(x + o * 0.5f, y + o * 1.5f), ImVec2(x + badgeW + o * 0.5f, y + badgeH + o * 1.5f), ui::rgb(0x000000, 0.45f), 4.f * s);
		dl->AddRectFilled(ImVec2(x, y), ImVec2(x + badgeW, y + badgeH), ui::rgb(0xE5484D), 4.f * s);
		const float pulse = 0.55f + 0.45f * std::cos(static_cast<float>(now % 1400) / 1400.f * 6.2832f);
		dl->AddCircleFilled(ImVec2(x + std::round(9.f * s) + dotR, y + badgeH * 0.5f), dotR, ui::rgb(0xFFFFFF, pulse), 12);
		dl->AddText(fBadge, pxBadge, ImVec2(x + std::round(9.f * s) + dotR * 2.f + std::round(6.f * s), y + std::round((badgeH - liveSize.y) * 0.5f)), ui::rgb(0xFFFFFF), live.c_str());
		dl->AddText(fBadge, pxBadge, ImVec2(x + std::round(9.f * s) + dotR * 2.f + std::round(6.f * s) + o * 0.6f, y + std::round((badgeH - liveSize.y) * 0.5f)), ui::rgb(0xFFFFFF), live.c_str());
		if (!viewers.empty())
			shadowText(dl, fChat, pxChat, ImVec2(x + badgeW + std::round(10.f * s), y + std::round((badgeH - viewSize.y) * 0.5f)), ui::rgb(0xFFFFFF), viewers, 0.f, 1.f, o);
		y += badgeH;
	}
	if (!title.empty()) {
		y += rowGap;
		shadowText(dl, fChat, pxChat, ImVec2(xFor(titleSize.x), y), ui::rgb(0xE6E8EE), title, wrap, 0.9f, o);
		y += titleSize.y;
	}
	if (!rows.empty()) {
		y += rowGap * 2.f;
		const float px0 = xFor(chatW + pad * 2.f);
		dl->AddRectFilled(ImVec2(px0, y), ImVec2(px0 + chatW + pad * 2.f, y + chatH - rowGap + pad * 2.f), ui::rgb(0x0B0D12, 0.42f), 8.f * s);
		float ly = y + pad;
		for (const Row& r : rows) {
			const ImVec2 p(px0 + pad, ly);
			if (r.name.empty()) {
				shadowText(dl, fChat, pxChat, p, ui::rgb(r.col), r.full, wrap, r.alpha, o);
			} else {
				// the whole line in white, then the name over it in its colour (the same glyphs, so it lines up)
				shadowText(dl, fChat, pxChat, p, ui::rgb(0xF2F3F6), r.full, wrap, r.alpha, o);
				dl->AddText(fChat, pxChat, p, ui::rgb(r.col, r.alpha), r.name.c_str());
				dl->AddText(fChat, pxChat, ImVec2(p.x + o * 0.6f, p.y), ui::rgb(r.col, r.alpha), r.name.c_str());
			}
			ly += r.size.y + rowGap;
		}
	}
}

}  // namespace rlcc
