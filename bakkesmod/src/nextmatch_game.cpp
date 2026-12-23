// The next ranked match from inside Rocket League (next_match.h): the core's "next-match" command shows a notice
// after a ranked match (the result, "hold Square (X) or F to search again"); the hold sends the "next-match" event
// and the hub queues the same mode while the player stays in the game. The core sends the search and the match
// found as further stages, and "off" when the next match loads (or the player went back to the hub).
// The command and the hold run on the game thread, the drawing on the render thread under mx_.

#include "imgui.h"

#include "plugin.h"
#include "notice_ui.h"
#include "ui_kit.h"

#include <algorithm>
#include <string>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using namespace ui;
using Lock = std::lock_guard<std::recursive_mutex>;

void RLCareerCore::handleNextMatch(const Json& c) {
	const nextmatch::State st = nextmatch::parse(c);
	bool open = false;
	{
		Lock lk(mx_);
		const bool was = nm_.stage != nextmatch::Stage::Off;
		if (c["report"].isObject()) {
            auto report = readRankedReport(c["report"]);
            if (gm_.kind == "ranked" && (gm_.report.id.empty() || gm_.report.id == report.id))
                gm_.report = std::move(report);
        }
        nm_ = st;
		if (st.stage == nextmatch::Stage::Off || st.stage == nextmatch::Stage::Offer) gms_.searching = false;
		nmAt_ = nowMs();
		nmHoldSince_ = 0;
		nmKeyDown_ = false;
		open = !was && st.stage != nextmatch::Stage::Off;
	}
	logLine(std::string("next match: ") + nextmatch::name(st.stage) + (st.mode ? " (" + std::to_string(st.mode) + "v" + std::to_string(st.mode) + ")" : ""));
	if (open) showNoticeWindow();
	else if (st.stage == nextmatch::Stage::Off) closeNoticeWindowIfDone();
}

void RLCareerCore::nextMatchKey(int key, bool down) {
	(void)key;
	Lock lk(mx_);
	if (nm_.stage == nextmatch::Stage::Offer) nmKeyDown_ = down;
}

/** the player's keys (keys.h): by default Square (X) / F, in free play Touchpad/View / Tab (Square is powerslide) */
void RLCareerCore::searchKeyNames() {
	if (searchKeys_[0] < 0 || freeKeys_[0] < 0) {
		keys::Config k;
		{
			Lock lk(mx_);
			k = keys_;
		}
		searchKeys_[0] = gameWrapper->GetFNameIndexByString(k.pad[keys::Search]);
		searchKeys_[1] = gameWrapper->GetFNameIndexByString(k.kb[keys::Search]);
		freeKeys_[0] = gameWrapper->GetFNameIndexByString(k.pad[keys::SearchFree]);
		freeKeys_[1] = gameWrapper->GetFNameIndexByString(k.kb[keys::SearchFree]);
	}
}

void RLCareerCore::nextMatchTick(int64_t now) {
	bool ask = false, back = false;
	int mode = 0;
	{
		Lock lk(mx_);
		if (nm_.stage == nextmatch::Stage::Off) return;
		// no answer of the hub after the hold (closed, busy): the offer comes back
		if (nm_.stage == nextmatch::Stage::Asked && now - nmAt_ >= nextmatch::kAskedMs) {
			nm_.stage = nextmatch::Stage::Offer;
			nmAt_ = now;
			back = true;
		}
		if (nm_.stage != nextmatch::Stage::Offer) return;
		// a match of the user running again (started from the hub): the offer is not for it
		if (where_ == Where::Offline) {
			ServerWrapper sw = gameWrapper->GetGameEventAsServer();
			if (!sw.IsNull() && !sw.GetbMatchEnded() && sw.GetbRoundActive()) {
				nm_ = nextmatch::State{};
				return;
			}
		}
	}
	searchKeyNames();
	bool held = false;
	for (int k : where_ == Where::Freeplay ? freeKeys_ : searchKeys_)
		if (k > 0 && gameWrapper->IsKeyPressed(k)) held = true;
	{
		Lock lk(mx_);
		if (nmKeyDown_) held = true;
		if (!held) nmHoldSince_ = 0;
		else if (!nmHoldSince_) nmHoldSince_ = now;
		if (nmHoldSince_ && nextmatch::holdFrac(nmHoldSince_, now) >= 1.f) {
			nm_.stage = nextmatch::Stage::Asked;
			nmAt_ = now;
			nmHoldSince_ = 0;
			nmKeyDown_ = false;
			mode = nm_.mode;
			ask = true;
		}
	}
	if (back) logLine("next match: the hub did not answer, the offer shows again");
	if (ask) {
		Json p = Json::object();
		p.set("action", "queue");
		p.set("mode", mode);
		box_.sendEvent("next-match", p);
		logLine("next match: the user asked to search again (" + std::to_string(mode) + "v" + std::to_string(mode) + ")");
	}
}

// ------------------------------------------------------------------ the notice (render thread, under mx_)

void RLCareerCore::renderNextMatch() {
	if (nm_.stage == nextmatch::Stage::Off) return;
	const int64_t now = nowMs();
	const bool de = lang_de();
	const float alpha = std::min(1.f, (now - nmAt_) / 220.f);
	NoticeBlock b(noticeStyle(), alpha);
	b.title(nm_.title.empty() ? (de ? "RANKED" : "RANKED") : nm_.title, rgb(kGold), rgb(kBlue));
	b.gap(4.f);
	switch (nm_.stage) {
	case nextmatch::Stage::Offer:
		if (!nm_.head.empty()) b.headline(nm_.head, rgb(kText));
		if (!nm_.sub.empty()) {
			b.gap(6.f);
			b.sub(nm_.sub, rgb(kText, 0.85f));
		}
		b.gap(10.f);
		b.sub(nextmatch::holdLine(de, where_ == Where::Freeplay, keys::label(keys_, where_ == Where::Freeplay ? keys::SearchFree : keys::Search, de)), rgb(kGold2));
		b.gap(10.f);
		b.bar(nextmatch::holdFrac(nmHoldSince_, now), rgb(kGold));
		break;
	case nextmatch::Stage::Asked:
		b.headline(de ? "Suche startet ..." : "Starting the search ...", rgb(kText));
		break;
	case nextmatch::Stage::Wait:
		// a co-op friend: the result, and who searches the next match (no hold: the host does)
		if (!nm_.head.empty()) b.headline(nm_.head, rgb(kText));
		if (!nm_.sub.empty()) {
			b.gap(6.f);
			b.sub(nm_.sub, rgb(kGold2));
		}
		break;
	case nextmatch::Stage::Search: {
		const bool drive = igFree_ && igFreeDrive_;
		b.headline(drive ? nm_.sub : (de ? "Suche läuft  " : "Searching  ") + nextmatch::clock(now - nmAt_), rgb(kText));
		if (!drive && !nm_.sub.empty()) {
			b.gap(6.f);
			b.sub(nm_.sub, rgb(kText, 0.85f));
		}
		if (igFree_) {
			// free play meanwhile: how the menu comes back, and the key as it is held
			std::string back = igFreeBack_;
			const size_t at = back.find("{keys}");
			if (at != std::string::npos) back.replace(at, 6, keys::label(keys_, keys::SearchFree, de));
			b.gap(8.f);
			b.sub(back, rgb(kGold2));
			b.gap(10.f);
			b.bar(nextmatch::holdFrac(igFreeHold_, now), rgb(kGold));
			break;
		}
		b.gap(10.f);
		const float frac = nm_.waitMs > 0 ? std::min(1.f, static_cast<float>(now - nmAt_) / static_cast<float>(nm_.waitMs)) : 0.f;
		b.bar(frac, rgb(kBlue));
		break;
	}
	case nextmatch::Stage::Found:
		b.headline(nm_.head.empty() ? (de ? "Match gefunden" : "Match found") : nm_.head, rgb(kGold2));
		if (!nm_.sub.empty()) {
			b.gap(6.f);
			b.sub(nm_.sub, rgb(kText, 0.85f));
		}
		break;
	default: break;
	}
	drawNoticeSpot(b, nmSpot_);
}

}  // namespace rlcc
