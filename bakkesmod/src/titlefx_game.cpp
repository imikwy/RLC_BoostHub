// Animated titles in Rocket League, the game's side (titlefx.h): the frames go into the game's title rows.
//
// Rocket League keeps what its scoreboard and the name plates show in a GFx data store: one row per player
// (GFxData_PRI_TA, in the HUD's PRIData list), with the columns XPTitle (the text), TitleColor and TitleGlowColor.
// About 30 times a second, for every player who wears an effect, the frame of that moment is written there with
// the store's own SetStringValue / SetIntValue (found by name: uobj.h). Only what changed is written.
//
// The HUD (GFxHUD_TA) is taken from its own calls (they hand us the object); its player list is read fresh every
// time, so a row that went away is never used. Ten failed writes in a row turn the effects off until the next
// "title-fx" command (and say so in the log): a game build that changed never gets more than that.

#include "plugin.h"
#include "botnames.h"

#include <cstring>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int64_t kFrameMs = 33;
constexpr int64_t kHeldMs = 250;  // a held title (no effect): looked at four times a second
constexpr int kMaxFails = 10;

struct FNameRaw {
	int32_t index, number;
};
struct StrParams {  // GFxDataStore_X.SetStringValue
	FNameRaw table;
	int32_t row;
	FNameRaw column;
	uint8_t pad[4];
	uint8_t value[16];  // FString
};
struct IntParams {  // GFxDataStore_X.SetIntValue
	FNameRaw table;
	int32_t row;
	FNameRaw column;
	int32_t value;
};
struct TArrayRaw {
	void** data;
	int32_t count, max;
};
}  // namespace

// The scoreboard and the plates have separate GFx rows. Only change the
// rendered column, never the PRI or the player name used for match results.
void RLCareerCore::clanHudName(void* row, bool plate) {
	if ((plate ? clanNames_.empty() : !boardNamed()) || !row || !gameWrapper->IsInGame() ||
	    (gameWrapper->IsInOnlineGame() && !coopGuestServer_) || !uobjReady()) return;
	if (!reflect_->isA(row, plate ? "GFxData_Nameplate_TA" : "GFxData_PRI_TA")) return;
	const auto shown = reflect_->string(row, "PlayerName");
	if (shown.empty()) return;
	// what the row is to show: on the scoreboard the line with the MMR (the clan tag is in it), else the clan's name
	const std::string* want = nullptr;
	if (!plate)
		if (const botnames::BoardName* b = botnames::boardName(boardNames_, shown, clanNames_)) want = &b->shown;
	if (!want && (plate || !clanScored_))
		for (const auto& pair : clanNames_) {
			const auto& source = plate ? pair.second : pair.first;
			if (shown != source && shown != source.substr(0, 32) && shown != botnames::plain(source).substr(0, 32)) continue;
			want = plate ? &pair.first : &pair.second;
			break;
		}
	if (want) {
		void* shell = reflect_->object(row, "Shell");
		void* store = shell ? reflect_->object(shell, "DataStore") : nullptr;
		const int t = reflect_->property(row, "TableName"), r = reflect_->property(row, "RowIndex");
		StrParams sp{};
		if (!store || t < 0 || r < 0 || !uobj::get(row, t, &sp.table) || !uobj::get(row, r, &sp.row) || sp.row < 0) return;
		static const int col = gameWrapper->GetFNameIndexByString("PlayerName");
		if (col <= 0) return;
		sp.column = {col, 0};
		uobj::TempString text(fromUtf8(*want));
		text.fill(sp.value);
		reflect_->call(store, "SetStringValue", &sp, sizeof sp);
	}
}

void RLCareerCore::handleBoardNames(const Json& c) {
	boardNames_ = botnames::boardNames(c);
	std::string line;
	for (const auto& b : boardNames_) line += " " + b.shown + ";";
	logLine("scoreboard names: " + (boardNames_.empty() ? std::string("the game's own") : std::to_string(boardNames_.size()) + " with MMR:" + line));
}

void RLCareerCore::handleTitleFx(const Json& c) {
	std::vector<titlefx::Wear> list = titlefx::parse(c);
	tfxWear_ = list;
	tfxFails_ = 0;
	tfxLast_.clear();
	tfxWrote_.clear();
	tfxChecked_.clear();
	tfxHeldSaid_ = 0;
	logLine("title effects: " + std::to_string(list.size()) + " player(s)");
}

void RLCareerCore::titleFxHud(void* caller) {
	if (!caller || !uobjReady()) return;
	if (caller != tfxHud_ && reflect_->isA(caller, "GFxHUD_TA")) tfxHud_ = caller;
}

void* RLCareerCore::hudNow() {
	if (tfxHud_ && uobjReady() && reflect_->isA(tfxHud_, "GFxHUD_TA")) return tfxHud_;
	// none of the HUD's own calls came yet (the plugin loaded mid-match): from the player's controller, its HUD actor,
	// that one's GFx HUD
	if (!uobjReady()) return nullptr;
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	if (pc.IsNull()) {
		if (!tfxHudSaid_) tfxHudSaid_ = true, logLine("HUD: no player controller yet");
		return nullptr;
	}
	void* ctrl = reinterpret_cast<void*>(pc.memory_address);
	void* hud = nullptr;
	for (const char* n : {"myHUD", "MyHUD", "HUD"})
		if (!hud) hud = reflect_->object(ctrl, n);
	if (!hud) {
		if (!tfxHudSaid_)
			tfxHudSaid_ = true, logLine("HUD: the player's controller (" + reflect_->className(ctrl) + ", myHUD at " + std::to_string(reflect_->property(ctrl, "myHUD")) +
			                            ") has no HUD yet: found at its first own call");
		return nullptr;
	}
	if (!tfxHudSaid_) logLine("HUD: the player's HUD is " + reflect_->className(hud));
	// the HUD actor's movie (RLSDK names differ between seasons: the first that is a GFxHUD_TA)
	void* gfx = nullptr;
	std::string found;
	for (const char* n : {"HUDMovie", "GFxHUD", "GFxHUDMovie", "HudMovie", "Movie", "GFxMovie", "HUDGFx"}) {
		void* m = reflect_->object(hud, n);
		if (m && reflect_->isA(m, "GFxHUD_TA")) {
			gfx = m, found = n;
			break;
		}
	}
	if (!gfx) {
		if (!tfxHudSaid_) tfxHudSaid_ = true, logLine("HUD: the player's HUD has no GFx HUD under the names tried: found at its first own call");
		return nullptr;
	}
	if (!tfxHudSaid_) tfxHudSaid_ = true, logLine("HUD: found through the player's HUD (" + found + ")");
	tfxHud_ = gfx;
	return tfxHud_;
}

void RLCareerCore::refreshClanHud() {
	// the plates once when something changed; an open scoreboard every time (Rocket League puts its own names back)
	const bool plates = clanDirty_ && clanScored_ && !clanNames_.empty(), board = scoreboardOpen_ && boardNamed();
	if ((!plates && !board) || !menuHere()) return;
	void* hud = hudNow();
	if (!hud) return;
	auto refresh = [this](void* owner, const char* field, bool plate) {
		if (!owner) return false;
		const int off = reflect_->property(owner, field);
		TArrayRaw rows{};
		if (off < 0 || !uobj::get(owner, off, &rows) || !rows.data || rows.count <= 0 || rows.count > 16) return false;
		for (int i = 0; i < rows.count; ++i) {
			void* row = nullptr;
			if (uobj::read(rows.data + i, &row, sizeof row)) clanHudName(row, plate);
		}
		return true;
	};
	if (plates && refresh(reflect_->object(hud, "NameplatesManager"), "NameplateRows", true)) clanDirty_ = false;
	if (board) refresh(hud, "PRIData", false);
}

void RLCareerCore::titleFxFrame(int64_t now) {
	// Refresh clan HUD rows when dirty, or while the scoreboard is open (so RL never drops the local player's tag).
	// (and everybody's MMR in front of the names: handleBoardNames)
	refreshClanHud();
	if (tfxWear_.empty() || tfxFails_ >= kMaxFails) return;
	// an effect moves about 30 times a second; held titles only need a look four times a second (every frame for
	// every player cost frames: testers saw their frame rate drop)
	bool moving = false;
	for (const auto& x : tfxWear_) moving = moving || x.fx != titlefx::Effect::None;
	if (now - tfxAt_ < (moving ? kFrameMs : kHeldMs)) return;
	tfxAt_ = now;
	if (!hudNow()) {
		tfxHud_ = nullptr;
		return;
	}
	const int off = reflect_->property(tfxHud_, "PRIData");
	TArrayRaw rows{};
	if (off < 0 || !uobj::get(tfxHud_, static_cast<size_t>(off), &rows) || !rows.data || rows.count <= 0 || rows.count > 16) {
		if (!tfxRowsSaid_) {
			tfxRowsSaid_ = true;
			logLine("title effects: the HUD's player rows are not there yet (PRIData at " + std::to_string(off) + ", " + std::to_string(rows.count) + " rows)");
		}
		return;
	}
	// the user's own player (its PRI): "@you"
	void* myPri = nullptr;
	{
		PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
		if (!pc.IsNull()) {
			PriWrapper pri = pc.GetPRI();
			if (!pri.IsNull()) myPri = reinterpret_cast<void*>(pri.memory_address);
		}
	}
	// the column names once (looking a name up is a search through all of the game's names)
	if (!tfxCols_[0]) {
		tfxCols_[0] = gameWrapper->GetFNameIndexByString("XPTitle");
		tfxCols_[1] = gameWrapper->GetFNameIndexByString("TitleColor");
		tfxCols_[2] = gameWrapper->GetFNameIndexByString("TitleGlowColor");
	}
	const int32_t colText = tfxCols_[0], colColor = tfxCols_[1], colGlow = tfxCols_[2];
	for (int i = 0; i < rows.count; i++) {
		void* row = nullptr;
		if (!uobj::read(rows.data + i, &row, sizeof row) || !row) continue;
		void* pri = reflect_->object(row, "PRI");
		const std::string key = pri && pri == myPri ? "@you" : titlefx::keyOf(reflect_->string(row, "PlayerName"));
		const titlefx::Wear* w = nullptr;
		for (const auto& x : tfxWear_)
			if (x.key == key || (key == "@you" && x.key == "@you")) w = &x;
		if (!w) continue;
		const bool held = w->fx == titlefx::Effect::None;
		auto& checked = tfxChecked_[row];
		if (held && now - checked < kHeldMs) continue;  // a held title among moving ones: four looks a second too
		checked = now;
		const titlefx::Frame f = titlefx::frame(*w, now, static_cast<uint32_t>(i * 7919));
		const std::string sig = f.text + "|" + std::to_string(f.color) + "|" + std::to_string(f.glow);
		auto& last = tfxLast_[row];
		auto& wrote = tfxWrote_[row];
		// written again when the frame changed, when Rocket League put its own title back (opening the scoreboard
		// does: the titles flickered between ours and the one equipped in Rocket League), and now and then anyway
		// (its colour can go back alone)
		// (held titles come by here four times a second: that often an open scoreboard gets them, see titlefx::again)
		if (last == sig && !titlefx::again(f.text, reflect_->string(row, "XPTitle"), now - wrote, held, scoreboardOpen_)) continue;
		wrote = now;
		// the row's table, its index, and the store
		void* shell = reflect_->object(row, "Shell");
		void* store = shell ? reflect_->object(shell, "DataStore") : nullptr;
		const int tOff = reflect_->property(row, "TableName"), rOff = reflect_->property(row, "RowIndex");
		FNameRaw table{};
		int32_t index = -1;
		if (!store || tOff < 0 || rOff < 0 || !uobj::get(row, static_cast<size_t>(tOff), &table) || !uobj::get(row, static_cast<size_t>(rOff), &index) || index < 0) {
			if (++tfxFails_ >= kMaxFails) logLine("title effects: the game's title rows could not be reached: off");
			continue;
		}
		bool ok = true;
		StrParams sp{};
		sp.table = table, sp.row = index, sp.column = {colText, 0};
		uobj::TempString text(fromUtf8(f.text));
		text.fill(sp.value);
		ok = reflect_->call(store, "SetStringValue", &sp, sizeof sp) && ok;
		IntParams ip{};
		ip.table = table, ip.row = index, ip.column = {colColor, 0}, ip.value = titlefx::gameColor(f.color);
		ok = reflect_->call(store, "SetIntValue", &ip, sizeof ip) && ok;
		ip.column = {colGlow, 0}, ip.value = titlefx::gameColor(f.glow);
		ok = reflect_->call(store, "SetIntValue", &ip, sizeof ip) && ok;
		if (!ok) {
			if (++tfxFails_ >= kMaxFails) logLine("title effects: the game's data store refused the titles: off");
			continue;
		}
		tfxFails_ = 0;
		if (last.empty() && (w->fx != titlefx::Effect::None || ++tfxHeldSaid_ <= 2))
			logLine(std::string("title effects: ") + (w->fx == titlefx::Effect::None ? "held" : titlefx::effectName(w->fx)) + " on " + (key == "@you" ? "you" : key));
		last = sig;
	}
	if (tfxLast_.size() > 64) tfxLast_.clear(), tfxWrote_.clear(), tfxChecked_.clear();
}

}  // namespace rlcc
