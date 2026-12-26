// A preset on your own car, live, in freeplay; and your own car back afterwards.
//
// Ways to put a look on the car (cvar rlcc_live_method, so it can be switched without a new build):
//   direct           the look goes to the player (the lists Rocket League builds every car of theirs from), then one
//                    fresh car in the same place. Never Car_TA.SetLoadout on a car that is there: it gives the car all
//                    its parts once more (boost, air control, their effects), which is twice the force and a glowing car.
//   itemmod          BakkesMod's item mod (Rocket League does not take it any more, 2026-12): our code into cl_itemmod_code, cl_itemmod_enabled on. BakkesMod puts
//                    the item mod on the car when it changes in freeplay.
//   itemmod_respawn  the same, then the car is respawned in place, for when the item mod waits for a respawn
//   bot              GameWrapper::SetBotLoadout on your own player (what the hub uses for its bots)
//   force            LoadoutUtilities::ForceSetLoadout (custom RGB colours, documented for replays)
//
// The item mod belongs to you (and to the hub's Locker in career matches). Before the first change its two
// values are kept (memory and restore.json, in case the game crashes) and put back when the preview ends,
// but only while they still hold what we set: if someone else changed them meanwhile, they are theirs.
#include "imgui.h"

#include "plugin.h"

#include <cmath>

#include "bakkesmod/utilities/LoadoutUtilities.h"
#include "bakkesmod/wrappers/includes.h"

#pragma warning(disable : 4996)  // SetBotLoadout is marked experimental

namespace rlcc {

namespace {

const char* kEnabled = "cl_itemmod_enabled";
const char* kCode = "cl_itemmod_code";

/** the swatch (team colour id) nearest to a colour */
int nearestSwatch(const std::vector<pluginsdk::PaintFinishColor>& set, const std::array<uint8_t, 3>& rgb) {
	int best = 0;
	double bestD = 1e18;
	for (auto& c : set) {
		float s = (c.color.R > 1.01f || c.color.G > 1.01f || c.color.B > 1.01f) ? 1.f : 255.f;
		double dr = c.color.R * s - rgb[0], dg = c.color.G * s - rgb[1], db = c.color.B * s - rgb[2];
		double d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
		if (d < bestD) {
			bestD = d;
			best = c.index;
		}
	}
	return best;
}

/** a swatch's colour as the game's own numbers (0..1); false when the set has no such swatch */
bool swatchColor(const std::vector<pluginsdk::PaintFinishColor>& set, int id, float* out) {
	for (auto& c : set) {
		if (c.index != id) continue;
		const float s = (c.color.R > 1.01f || c.color.G > 1.01f || c.color.B > 1.01f) ? 1.f / 255.f : 1.f;
		out[0] = c.color.R * s, out[1] = c.color.G * s, out[2] = c.color.B * s, out[3] = 1.f;
		return true;
	}
	return false;
}

Json restoreJson(const std::string& enabled, const std::string& code, const std::string& set) {
	Json j = envelope("rlcareercore-restore");
	j.set("enabled", enabled);
	j.set("code", code);
	j.set("set", set);
	return j;
}

}  // namespace

std::string RLCareerCore::method() {
	CVarWrapper m = cvarManager->getCvar("rlcc_live_method");
	std::string v = m.IsNull() ? "direct" : m.getStringValue();
	// "itemmod" was the default until the game stopped taking it; it stands in many a config.cfg
	if (v != "itemmod_respawn" && v != "bot" && v != "force") v = directReady() ? "direct" : "itemmod";
	if (v.rfind("itemmod", 0) == 0 && cvarManager->getCvar(kCode).IsNull()) v = "bot";  // no item mod in this BakkesMod
	return v;
}

bool RLCareerCore::canPreview(std::string* why) {
	auto no = [&](const char* de, const char* en) {
		if (why) *why = tr(de, en);
		return false;
	};
	CVarWrapper on = cvarManager->getCvar("rlcc_live");
	if (!on.IsNull() && !on.getBoolValue()) return no("Live-Vorschau ist ausgeschaltet", "Live preview is switched off");
	if (gameWrapper->IsInOnlineGame()) return no("Nicht in Online-Spielen", "Not in online matches");
	if (!gameWrapper->IsInFreeplay()) return no("Live am Auto nur im Freeplay", "Live on the car only in freeplay");
	if (gameWrapper->GetLocalCar().IsNull()) return no("Kein Auto da (Freeplay starten)", "No car (start freeplay)");
	return true;
}

bool RLCareerCore::directReady() {
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!reflect_ || car.IsNull()) return false;
	PriWrapper pri = car.GetPRI();
	if (pri.IsNull()) return false;
	void* p = reinterpret_cast<void*>(pri.memory_address);
	return reflect_->property(p, "FullLoadouts") > 0 && reflect_->property(p, "ClientLoadouts") > 0;
}

namespace {

/**
 * The player's loadouts in the game (PRI_TA), one of each per team:
 *   FullLoadouts          LoadoutData, 64 bytes: the product of every slot, then the team paint (team, two swatches,
 *                         two finishes). The car takes its colours from here.
 *   ClientLoadouts        the product of every slot once more, 16 bytes: what a new car is built from
 *   ClientLoadoutsOnline  per slot the attributes of its part (paint ...), 16 bytes
 *   FullLoadoutAttributes the same before the game filtered it; never written by us: what the own look is read from
 */
constexpr size_t kLoadoutSize = 64, kListSize = 16;
constexpr int kMaxSlots = 64, kMaxAttrs = 16;
struct IntArray {
	int32_t* data = nullptr;
	int32_t count = 0, max = 0;
};
struct AnyArray {
	void* data = nullptr;
	int32_t count = 0, max = 0;
};
constexpr size_t kPaint = 16, kPaintTeam = 16, kPaintSwatch = 17, kPaintCustom = 18, kPaintFinish = 24, kPaintCustomFinish = 28;  // in LoadoutData
constexpr int kSlotFinish = 7, kSlotCustomFinish = 12;
const char* kPainted = "ProductAttribute_Painted_TA";

/** a list of product ids of the game, read */
bool readIds(const uint8_t* at, std::vector<int32_t>* out) {
	IntArray list;
	if (!uobj::read(at, &list, sizeof list) || list.count < 1 || list.count > kMaxSlots || list.max < list.count) return false;
	out->resize(static_cast<size_t>(list.count));
	return uobj::read(list.data, out->data(), out->size() * sizeof(int32_t));
}

/** ids into a list of the game, in place: as many slots as the game's list has (what we do not name is empty) */
bool writeIds(uint8_t* at, std::vector<int32_t> ids) {
	IntArray list;
	if (!uobj::read(at, &list, sizeof list) || list.count < 1 || list.count > kMaxSlots || list.max < list.count) return false;
	ids.resize(static_cast<size_t>(list.count), 0);
	return uobj::write(list.data, ids.data(), ids.size() * sizeof(int32_t));
}

}  // namespace

/** the attribute objects of one slot in a list of attributes per slot (ClientLoadoutsOnline, FullLoadoutAttributes) */
static std::vector<void*> slotAttributes(const uint8_t* list, int slot) {
	std::vector<void*> out;
	AnyArray slots, attrs;
	if (!uobj::read(list, &slots, sizeof slots) || slot < 0 || slot >= slots.count || slots.count > kMaxSlots) return out;
	if (!uobj::read(static_cast<const uint8_t*>(slots.data) + static_cast<size_t>(slot) * kListSize, &attrs, sizeof attrs) || attrs.count < 1 || attrs.count > kMaxAttrs) return out;
	out.resize(static_cast<size_t>(attrs.count));
	if (!uobj::read(attrs.data, out.data(), out.size() * sizeof(void*))) out.clear();
	return out;
}

/** the player of this PC in the arena: their car's, or (no car yet) their controller's */
PriWrapper RLCareerCore::localPri() {
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!car.IsNull()) return car.GetPRI();
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	return pc.IsNull() ? PriWrapper(0) : pc.GetPRI();
}

/** what the player drives now, before the first look of this arena goes on */
bool RLCareerCore::keepOwnLoadout() {
	PriWrapper pri = localPri();
	if (pri.IsNull()) return false;
	if (liveOwn_.pri == pri.memory_address) return true;
	const uint8_t* p = reinterpret_cast<const uint8_t*>(pri.memory_address);
	const int full = reflect_->property(p, "FullLoadouts"), client = reflect_->property(p, "ClientLoadouts"), attrs = reflect_->property(p, "FullLoadoutAttributes");
	if (full <= 0 || client <= 0) return false;
	OwnLoadout own;
	for (int t = 0; t < 2; t++) {
		const uint8_t* at = p + full + t * kLoadoutSize;
		if (!readIds(at, &own.products[t]) || !uobj::read(at + kPaint, own.rest[t], sizeof own.rest[t])) return false;
		if (!readIds(p + client + t * kListSize, &own.client[t])) return false;
		for (int slot = 0; attrs > 0 && slot < static_cast<int>(own.products[t].size()); slot++)
			for (void* a : slotAttributes(p + attrs + t * kListSize, slot)) {
				int32_t id = 0;
				const int off = reflect_->isA(a, kPainted) ? reflect_->property(a, "PaintID") : -1;
				if (off > 0 && uobj::get(a, static_cast<size_t>(off), &id) && id > 0) own.paint[t][slot] = id;
			}
	}
	if (own.products[0][0] <= 0) return false;  // the loadout is not there yet
	own.pri = pri.memory_address;
	liveOwn_ = std::move(own);
	liveAttrs_[0].clear(), liveAttrs_[1].clear();
	liveSig_.clear();
	return true;
}

/** a paint as the game's own attribute object (ProductAttribute_Painted_TA.CreateInstance); nullptr when it cannot be made */
void* RLCareerCore::paintAttribute(int paint) {
	if (!paintMakerSought_) {
		// the function belongs to the class: any object of it can be asked, the class's own default object is always there
		paintMakerSought_ = true;
		CarWrapper car = gameWrapper->GetLocalCar();
		PriWrapper pri = car.IsNull() ? PriWrapper(0) : car.GetPRI();
		if (car.IsNull() || pri.IsNull()) {
			paintMakerSought_ = false;
			return nullptr;
		}
		const uobj::ObjectList all = uobj::findObjectList(reinterpret_cast<void*>(car.memory_address), reinterpret_cast<void*>(pri.memory_address));
		for (void* o : reflect_->allOf(all, kPainted))
			if (reflect_->name(o).rfind("Default__", 0) == 0) paintMaker_ = o;
		if (!paintMaker_) logLine("BoostHub: this Rocket League gives no way to make a paint: painted parts show unpainted");
	}
	if (!paintMaker_ || paint <= 0) return nullptr;
	uint8_t params[32] = {};  // int32 paint, then the object that comes back
	memcpy(params, &paint, sizeof(int32_t));
	if (!reflect_->call(paintMaker_, "CreateInstance", params, sizeof params)) return nullptr;
	void* made = nullptr;
	memcpy(&made, params + 8, sizeof made);
	return made;
}

/**
 * The attributes of every slot for one team. A part that stays the player's own keeps what it has (special edition,
 * its own colour ...), a painted part of the look gets its paint. The list itself is built by the game
 * (PRI_TA.InitClientLoadoutAttributes, the way it builds the player's own) and takes the place of the one before, which
 * stays where it is: a few bytes, and only when the attributes really change.
 */
bool RLCareerCore::putAttributes(int team, const std::vector<int32_t>* ids, const std::map<int, int>& paints) {
	uint8_t* p = reinterpret_cast<uint8_t*>(liveOwn_.pri);
	const int online = reflect_->property(p, "ClientLoadoutsOnline"), full = reflect_->property(p, "FullLoadoutAttributes");
	if (online <= 0 || full <= 0) return false;
	uint8_t* place = p + online + team * kListSize;
	AnyArray now;
	if (!uobj::read(place, &now, sizeof now) || now.count < 1 || now.count > kMaxSlots) return false;
	const int n = now.count;
	std::vector<std::vector<void*>> keep(static_cast<size_t>(n));
	std::string what = ids ? "look: " : "";
	AnyArray fullList;
	if (!ids && (!uobj::read(p + full + team * kListSize, &fullList, sizeof fullList) || fullList.count != n)) return false;  // nothing to go back to
	for (int slot = 0; slot < n; slot++) {
		const size_t k = static_cast<size_t>(slot);
		const bool own = !ids || (k < ids->size() && k < liveOwn_.products[team].size() && (*ids)[k] == liveOwn_.products[team][k]);
		if (own)
			for (void* a : slotAttributes(p + full + team * kListSize, slot))
				if (!ids || !reflect_->isA(a, kPainted)) keep[k].push_back(a);
		const auto paint = paints.find(slot);
		if (ids && paint != paints.end() && paint->second > 0) what += std::to_string(slot) + "=" + std::to_string(paint->second) + " ";
		if (ids && own && !keep[k].empty()) what += std::to_string(slot) + "+ ";
	}
	if (what == liveAttrs_[team]) return true;  // the lists hold just that
	std::vector<AnyArray> slots(static_cast<size_t>(n));
	for (int slot = 0; slot < n; slot++) {
		const size_t k = static_cast<size_t>(slot);
		const auto paint = paints.find(slot);
		if (ids && paint != paints.end() && paint->second > 0)
			if (void* a = paintAttribute(paint->second)) keep[k].push_back(a);
		if (keep[k].empty()) continue;
		slots[k].data = keep[k].data();
		slots[k].count = slots[k].max = static_cast<int32_t>(keep[k].size());
	}
	// in: our lists, read by the game for the length of the call. out: a list the game makes, ours to place.
	uint8_t params[64] = {};
	AnyArray in;
	in.data = slots.data();
	in.count = in.max = n;
	memcpy(params, &in, sizeof in);
	if (!reflect_->call(p, "InitClientLoadoutAttributes", params, sizeof params)) return false;
	AnyArray out;
	memcpy(&out, params + kListSize, sizeof out);
	if (!out.data || out.count != n || !uobj::write(place, &out, sizeof out)) return false;
	liveAttrs_[team] = what;
	return true;
}

/**
 * The look goes to the player, and one fresh car comes in the same place: Rocket League builds it from the player's
 * lists the way it builds every car, so it has each part once and drives like any other. Both teams get the look
 * (freeplay puts the player on either). With no look the player's own lists come back.
 */
bool RLCareerCore::putDirect(const CodeTeam* look, bool orange, std::string* why, bool keepRest) {
	auto no = [&](const char* de, const char* en) {
		if (why) *why = tr(de, en);
		return false;
	};
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!keepOwnLoadout()) return no("Das Auto ist noch nicht bereit", "The car is not ready yet");
	uint8_t* p = reinterpret_cast<uint8_t*>(liveOwn_.pri);
	const int full = reflect_->property(p, "FullLoadouts"), client = reflect_->property(p, "ClientLoadouts");
	const int from = look && orange ? 1 : 0;

	// what both teams get, and the car's two colours
	std::vector<int32_t> ids[2];
	uint8_t paint[2][16];
	std::map<int, int> paints[2];
	for (int t = 0; t < 2; t++) {
		ids[t] = liveOwn_.products[look ? from : t];
		memcpy(paint[t], liveOwn_.rest[t], sizeof paint[t]);  // a car takes its swatches from its own team's colours
		if (!look) continue;
		// a slot the look leaves out is empty (a decal that does not fit the body); with keepRest the player's own
		// part stays there (a look that only names what it changes: the code for a match)
		for (int slot = 0; slot < static_cast<int>(ids[t].size()); slot++) {
			auto it = look->items.find(slot);
			if (it != look->items.end()) {
				ids[t][static_cast<size_t>(slot)] = it->second.id;
				if (it->second.paint > 0) paints[t][slot] = it->second.paint;
			} else if (keepRest) {
				const auto own = liveOwn_.paint[from].find(slot);
				if (own != liveOwn_.paint[from].end()) paints[t][slot] = own->second;
			} else if (slotByIndex(slot)) ids[t][static_cast<size_t>(slot)] = 0;
		}
		auto put = [&](size_t at, int32_t v) { memcpy(paint[t] + at - kPaint, &v, sizeof v); };
		if (ids[t].size() > static_cast<size_t>(kSlotFinish)) put(kPaintFinish, ids[t][kSlotFinish]);
		if (ids[t].size() > static_cast<size_t>(kSlotCustomFinish)) put(kPaintCustomFinish, ids[t][kSlotCustomFinish]);
		if (look->hasColors) {
			paint[t][kPaintSwatch - kPaint] = static_cast<uint8_t>(nearestSwatch(t == 1 ? LoadoutUtilities::GetOrangeColorSet() : LoadoutUtilities::GetBlueColorSet(), look->primary));
			paint[t][kPaintCustom - kPaint] = static_cast<uint8_t>(nearestSwatch(LoadoutUtilities::GetCustomColorSet(), look->accent));
		}
	}
	Tint tint;  // the fresh car gets its colours by tintCar()
	if (look && look->hasColors) {
		tint.on = true;
		for (int k = 0; k < 3; k++) tint.team[k] = look->primary[static_cast<size_t>(k)] / 255.f, tint.custom[k] = look->accent[static_cast<size_t>(k)] / 255.f;
	} else if (look && !keepRest) {
		// no colours of its own: the player's, of the team being edited (the car may stand on the other one)
		const uint8_t* own = liveOwn_.rest[from];
		tint.on = swatchColor(from == 1 ? LoadoutUtilities::GetOrangeColorSet() : LoadoutUtilities::GetBlueColorSet(), own[kPaintSwatch - kPaint], tint.team) &&
		          swatchColor(LoadoutUtilities::GetCustomColorSet(), own[kPaintCustom - kPaint], tint.custom);
	}

	// the same look as the player wears already: nothing to do, the car stays
	std::string sig = look ? "look" : "";
	for (int t = 0; look && t < 2; t++) {
		sig += "|";
		for (int32_t id : ids[t]) sig += std::to_string(id) + ",";
		sig += "/" + std::string(reinterpret_cast<const char*>(paint[t]), sizeof paint[t]) + "/";
		for (auto& kv : paints[t]) sig += std::to_string(kv.first) + "=" + std::to_string(kv.second) + ",";
	}
	if (tint.on) sig += "|" + std::string(reinterpret_cast<const char*>(tint.team), sizeof tint.team) + std::string(reinterpret_cast<const char*>(tint.custom), sizeof tint.custom);
	if (sig == liveSig_ && !car.IsNull()) return true;

	bool ok = true;
	for (int t = 0; t < 2; t++) {
		uint8_t* at = p + full + t * kLoadoutSize;
		ok = writeIds(at, ids[t]) && uobj::write(at + kPaint, paint[t], sizeof paint[t]) && writeIds(p + client + t * kListSize, look ? ids[t] : liveOwn_.client[t]) && ok;
		putAttributes(t, look ? &ids[t] : nullptr, paints[t]);  // without it the parts are there, unpainted
	}
	if (!ok) return no("Rocket League hat das Auto nicht angenommen", "Rocket League did not take the car");
	liveSig_ = sig;
	liveTint_ = tint;
	if (!car.IsNull()) {
		const uintptr_t old = car.memory_address;
		car.RespawnInPlace();
		// the stage puts back the car it took: that is the fresh one now
		CarWrapper fresh = gameWrapper->GetLocalCar();
		if (savedCar_.ok && savedCar_.who == old && !fresh.IsNull()) savedCar_.who = fresh.memory_address;
	}
	if (look) tintCar();  // the own car back: its colours are nobody's but the game's and BakkesMod's again
	return true;
}

/**
 * The car's two colours while a look is on. BakkesMod paints every car in freeplay in its own grey unless the player
 * switched that off (cl_freeplay_carcolor), by a colour override on the car's mesh: a look would never show its
 * colours. So the override is ours for as long as the look is on: the look's own colours, exactly (the swatches a car
 * takes from its team's colours cannot show the other team's), or none at all, which leaves the car the colours of
 * its loadout. Looked at every tick, set again only when somebody changed it; a car that keeps being changed is left
 * alone after a while.
 */
void RLCareerCore::tintCar() {
	if (!((liveOn_ && liveMethod_ == "direct") || freePri_) || !liveOwn_.pri) return;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return;
	uint8_t* mesh = static_cast<uint8_t*>(reflect_->object(reinterpret_cast<void*>(car.memory_address), "CarMesh"));
	if (!mesh) return;
	if (car.memory_address != liveTint_.car) {
		liveTint_.car = car.memory_address;
		liveTint_.tries = 0;
		liveTint_.cleared = false;
	}
	const int teamAt = reflect_->property(mesh, "TeamColorOverride"), customAt = reflect_->property(mesh, "CustomColorOverride");
	float now[8] = {};
	if (teamAt <= 0 || customAt <= 0 || !uobj::read(mesh + teamAt, now, 16) || !uobj::read(mesh + customAt, now + 4, 16)) return;
	const bool right = liveTint_.on ? memcmp(now, liveTint_.team, 16) == 0 && memcmp(now + 4, liveTint_.custom, 16) == 0 : liveTint_.cleared && memcmp(now, liveTint_.none, sizeof now) == 0;
	if (right || liveTint_.tries >= 40) return;
	liveTint_.tries++;
	if (liveTint_.on) {
		uint8_t a[32] = {}, b[32] = {};  // a LinearColor each
		memcpy(a, liveTint_.team, sizeof liveTint_.team);
		memcpy(b, liveTint_.custom, sizeof liveTint_.custom);
		reflect_->call(mesh, "SetTeamColorOverride", a, sizeof a);
		reflect_->call(mesh, "SetCustomColorOverride", b, sizeof b);
	} else {
		uint8_t nothing[16] = {};
		if (!reflect_->call(mesh, "ClearColorOverrides", nothing, sizeof nothing)) return;
		// what "no override" looks like in the mesh, to see when somebody sets one again
		liveTint_.cleared = uobj::read(mesh + teamAt, liveTint_.none, 16) && uobj::read(mesh + customAt, liveTint_.none + 4, 16);
	}
}

/**
 * The preset in a career match. The hub's item mod code goes on through BakkesMod's item mod (the base game's
 * "rlcareer_locker"), which puts decal, wheels and paints on but, on Rocket League of December 2026, no longer the
 * car's body: a Fennec preset drove as the player's own Octane, and the Fennec's decals did not fit that. So the
 * same code also goes to the player here, the way a look does in freeplay: the lists the car is built from, before
 * the car comes or with one fresh car right at the start. Only in a match this PC runs itself (never online, never
 * as somebody's guest), once for every player object (each game of a series has its own).
 */
void RLCareerCore::matchLook(const Json& c) {
	const std::string code = c["code"].str();
	// sent for a match that never came, read at a later start of the game: not for whatever is played now
	const double sent = c["at"].asNumber(0);
	if (code.empty() || !decodeLoadout(code) || (sent > 0 && static_cast<double>(nowMs()) - sent > 10 * 60 * 1000.0)) {
		matchLook_.reset();
		return;
	}
	MatchLook m;
	m.code = code;
	m.at = nowMs();
	ServerWrapper sw = where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
	m.before = sw.IsNull() ? 0 : sw.memory_address;
	matchLook_ = m;
}

/**
 * The code comes before the match it is for, and often while the match before it is still open: the next game of a
 * series, "next match" on the end screen, a match the hub starts a second time. Then it was worn in the old match, and
 * dropped when Rocket League passed the menu on its way to the new one. So leaving a match alone does not end it: it
 * goes with the match it was worn to the end in, or when no match came for a while.
 */
void RLCareerCore::matchLookTick(int64_t now) {
	if (!matchLook_) return;
	MatchLook& m = *matchLook_;
	if (where_ != Where::Offline) {
		m.pri = m.server = m.before = 0;  // the next arena brings other objects, maybe at the same addresses
		if (m.done || now - m.at > 5 * 60 * 1000) matchLook_.reset();
		return;
	}
	if (!uobjReady() || gameWrapper->IsInOnlineGame()) return;
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull()) return;
	if (sw.memory_address != m.server) {  // from one match right into the next, without the menu in between
		m.server = sw.memory_address;
		m.pri = 0;
	}
	PriWrapper pri = localPri();
	if (pri.IsNull()) return;
	if (matchOver(sw)) {
		// worn in this one: its work is done. No fresh car on an end screen, and a match that was open already when the
		// look came may be the one before (given up, so not over yet): the look is still for the match to come
		if (pri.memory_address == m.pri && m.server != m.before) m.done = true;
		return;
	}
	const int team = pri.GetTeamNum();
	if (team != 0 && team != 1) return;  // no team yet
	if (pri.memory_address == m.pri && team == m.team) return;
	const auto code = decodeLoadout(m.code);
	if (!code) return matchLook_.reset();
	const CodeTeam look = team == 1 && code->orange ? *code->orange : code->blue;
	if (!putDirect(&look, team == 1, nullptr, true)) return;  // the player's own lists are not there yet: the next tick
	m.pri = pri.memory_address;
	m.team = team;
	logLine("BoostHub: your preset is on your car for this match");
}

/**
 * The active preset in free play. A preview (the garage, the editor) lives only while somebody looks at it, and the
 * match look only in a career match: a player who had built a car and drove off into free play sat in their own again.
 * This one stays: the core says which look it is ("" for the own car), and every player object of every free play
 * wears it. A preview goes on top and, when it ends, this comes back.
 */
void RLCareerCore::freeLook(const Json& c) {
	const std::string code = c["code"].str();
	freeLook_ = !code.empty() && decodeLoadout(code) ? code : std::string();
	freeTries_ = 0;
}

void RLCareerCore::freeLookTick(int64_t now) {
	if (where_ != Where::Freeplay || gameWrapper->IsInOnlineGame()) {
		freePri_ = 0;
		freeTries_ = 0;
		freeHold_ = 0;
		return;
	}
	if (now < freeHold_) return;
	if (liveOn_) {  // the preview's: it gives the car back as it was in the arena, so this goes on anew after it
		freePri_ = 0;
		return;
	}
	if (now - freeplayAt_ < 300 || !uobjReady() || !directReady()) return;
	PriWrapper pri = localPri();
	if (pri.IsNull()) return;
	const int team = pri.GetTeamNum() == 1 ? 1 : 0;
	if (freePri_ == pri.memory_address && freeTeam_ == team && freeCode_ == freeLook_) return;
	if (freeLook_.empty()) {
		if (freePri_ == pri.memory_address && liveOwn_.pri == freePri_) {
			putDirect(nullptr, false, nullptr);
			liveOwn_ = OwnLoadout{};  // read anew before the next look: they may change their car in the meantime
			liveTint_ = Tint{};
			logLine("BoostHub: your own car is back");
		}
		freePri_ = 0;
		return;
	}
	if (freeTries_ >= 25) return;  // this Rocket League does not take it: no fresh car five times a second for ever
	const auto code = decodeLoadout(freeLook_);
	if (!code) return;
	const CodeTeam look = team == 1 && code->orange ? *code->orange : code->blue;
	igMoves(3000);
	freePri_ = pri.memory_address;  // before the car comes: its colours are set right there
	if (!putDirect(&look, team == 1, nullptr, true)) {
		freePri_ = 0;
		if (++freeTries_ == 25) logLine("BoostHub: Rocket League did not take your preset in free play");
		return;
	}
	freeTries_ = 0;
	freeTeam_ = team;
	freeCode_ = freeLook_;
	logLine("BoostHub: your preset is on your car in free play");
}

/** the player object we read is gone (another arena): nothing of it is ours any more */
void RLCareerCore::liveWatch() {
	if (!liveOwn_.pri) return;
	PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
	PriWrapper pri = pc.IsNull() ? PriWrapper(0) : pc.GetPRI();
	if (!pri.IsNull() && pri.memory_address == liveOwn_.pri) return tintCar();
	liveOwn_ = OwnLoadout{};
	liveTint_ = Tint{};
	liveAttrs_[0].clear(), liveAttrs_[1].clear();
	livePri_ = 0;
	freePri_ = 0;
	if (liveOn_ && liveMethod_ == "direct") liveOn_ = false;
}

CodeTeam RLCareerCore::ownLook(bool orange, int* drivenBody) {
	CodeTeam own;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (drivenBody) *drivenBody = car.IsNull() ? 0 : car.GetLoadoutBody();
	if (liveMethod_ == "direct" && liveOwn_.pri) {
		// what the game had before the look: the car on the pitch wears the look by now
		if (drivenBody) *drivenBody = liveOwn_.products[0][0];
		const std::vector<int32_t>& ids = liveOwn_.products[orange ? 1 : 0];
		for (int k = 0; k < static_cast<int>(ids.size()); k++)
			if (ids[static_cast<size_t>(k)] > 0 && slotByIndex(k)) {
				const auto paint = liveOwn_.paint[orange ? 1 : 0].find(k);
				own.items[k] = CodeItem{ids[static_cast<size_t>(k)], paint == liveOwn_.paint[orange ? 1 : 0].end() ? 0 : paint->second};
			}
		return own;
	}

	// your item mod is your look when it is on (the values from before the preview)
	std::string enabled = liveOn_ ? savedEnabled_ : cvarManager->getCvar(kEnabled).IsNull() ? "0" : cvarManager->getCvar(kEnabled).getStringValue();
	std::string code = liveOn_ ? savedCode_ : cvarManager->getCvar(kCode).IsNull() ? "" : cvarManager->getCvar(kCode).getStringValue();
	if (enabled == "1" && !code.empty()) {
		if (auto d = decodeLoadout(code)) return orange && d->orange ? *d->orange : d->blue;
	}
	// else your real garage loadout
	ItemsWrapper iw = gameWrapper->GetItemsWrapper();
	if (iw.IsNull()) return own;
	LoadoutWrapper lw = iw.GetCurrentLoadout(orange ? 1 : 0);
	if (lw.IsNull()) return own;
	ArrayWrapper<int> ids = lw.GetLoadout();
	std::vector<ProductInstanceID> inst = lw.GetOnlineLoadoutV2();
	for (int k = 0; k < ids.Count(); k++) {
		int id = ids.Get(k);
		if (id <= 0 || !slotByIndex(k)) continue;
		CodeItem it{id, 0};
		if (k < static_cast<int>(inst.size()) && ItemsWrapper::IsOnlineID(inst[static_cast<size_t>(k)])) {
			OnlineProductWrapper op = iw.GetOnlineProduct(inst[static_cast<size_t>(k)]);
			if (!op.IsNull()) {
				ArrayWrapper<ProductAttributeWrapper> attrs = op.GetAttributes();
				for (int a = 0; a < attrs.Count(); a++) {
					ProductAttributeWrapper at = attrs.Get(a);
					if (at.IsNull() || at.GetAttributeType().find("Painted") == std::string::npos) continue;
					it.paint = ProductAttribute_PaintedWrapper(at.memory_address).GetPaintID();
				}
			}
		}
		own.items[k] = it;
	}
	return own;
}

bool RLCareerCore::applyLive(const Preset& p, bool orange, std::string* why) {
	igMoves(3000);  // the fresh car, its parts and colours come one after the other
	if (!canPreview(why)) return false;
	if (!recovered_) recoverAfterCrash();
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!liveOn_) {
		liveMethod_ = method();
		CVarWrapper en = cvarManager->getCvar(kEnabled), code = cvarManager->getCvar(kCode);
		savedEnabled_ = en.IsNull() ? "0" : en.getStringValue();
		savedCode_ = code.IsNull() ? "" : code.getStringValue();
		setCode_.clear();
		if (liveMethod_ == "direct") {
			if (!keepOwnLoadout()) {
				if (why) *why = tr("Das Auto ist noch nicht bereit", "The car is not ready yet");
				return false;
			}
		} else {
			writeTextAtomic(box_.restoreFile(), restoreJson(savedEnabled_, savedCode_, "").dump(2));
		}
		liveOn_ = true;
	}
	int body = 0;
	CodeTeam own = ownLook(orange, &body);
	std::shared_ptr<Catalog> cat;
	{
		std::lock_guard<std::recursive_mutex> lk(mx_);
		cat = catalog_;
	}
	DecalFits fits = [cat](int decal, int b) { return !cat || cat->decalFits(decal, b); };
	CodeTeam look = teamLook(p, orange, own, body, fits);

	if (liveMethod_ == "direct") return putDirect(&look, orange, why);
	if (liveMethod_.rfind("itemmod", 0) == 0) {
		LoadoutCode lc;
		lc.blue = look;  // freeplay drives on blue: the team being edited goes on both
		std::string code = encodeLoadout(lc);
		if (code.empty()) {
			if (why) *why = tr("Dieses Preset passt nicht in einen Item-Mod-Code", "This preset does not fit an item mod code");
			return false;
		}
		CVarWrapper en = cvarManager->getCvar(kEnabled), cv = cvarManager->getCvar(kCode);
		setCode_ = code;
		writeTextAtomic(box_.restoreFile(), restoreJson(savedEnabled_, savedCode_, setCode_).dump(2));
		cv.setValue(code);
		if (en.getStringValue() != "1") en.setValue("1");
		if (liveMethod_ == "itemmod_respawn") refreshCar();
	} else if (liveMethod_ == "bot") {
		BotLoadoutData d;
		for (auto& kv : look.items) {
			d.products[kv.first] = kv.second.id;
			if (kv.second.paint > 0) d.product_attributes[kv.first].push_back({BotLoadoutData::Attribute::Type::PAINT, kv.second.paint});
		}
		d.team = orange ? 1 : 0;
		if (look.items.count(7)) d.team_finish_id = look.items[7].id;
		if (look.items.count(12)) d.custom_finish_id = look.items[12].id;
		if (look.hasColors) {
			d.team_color_id = static_cast<unsigned char>(nearestSwatch(orange ? LoadoutUtilities::GetOrangeColorSet() : LoadoutUtilities::GetBlueColorSet(), look.primary));
			d.custom_color_id = static_cast<unsigned char>(nearestSwatch(LoadoutUtilities::GetCustomColorSet(), look.accent));
		}
		PriWrapper pri = car.GetPRI();
		if (pri.IsNull()) {
			if (why) *why = "no player";
			return false;
		}
		gameWrapper->SetBotLoadout(pri, d);
	} else {  // force
		pluginsdk::Loadout lo;
		for (auto& kv : look.items) {
			pluginsdk::ItemData item;
			item.slot = static_cast<pluginsdk::Equipslot>(kv.first);
			item.product_id = kv.second.id;
			if (kv.second.paint > 0) {
				pluginsdk::ItemAttribute a;
				a.type = pluginsdk::ItemAttribute::AttributeType::PAINT;
				a.value = kv.second.paint;
				item.attributes.push_back(a);
			}
			lo.items[item.slot] = item;
		}
		if (look.hasColors) {
			pluginsdk::TeamPaint tp;
			tp.team = orange ? 1 : 0;
			lo.paint_finish.team_paint = tp;
			lo.paint_finish.team_color_override = LinearColor(look.primary[0] / 255.f, look.primary[1] / 255.f, look.primary[2] / 255.f, 1.f);
			lo.paint_finish.custom_color_override = LinearColor(look.accent[0] / 255.f, look.accent[1] / 255.f, look.accent[2] / 255.f, 1.f);
		}
		PriWrapper pri = car.GetPRI();
		if (pri.IsNull()) {
			if (why) *why = "no player";
			return false;
		}
		LoadoutUtilities::ForceSetLoadout(pri, lo);
	}
	return true;
}

/** this look is on this car now */
void RLCareerCore::liveWorn(const LiveRequest& r) {
	liveLast_ = r;
	liveLastAt_ = nowMs();
	CarWrapper car = gameWrapper->GetLocalCar();
	PriWrapper pri = car.IsNull() ? PriWrapper(0) : car.GetPRI();
	livePri_ = pri.IsNull() ? 0 : pri.memory_address;
}

/**
 * Behind the hub's menu the car keeps its look: Rocket League brings another player with every arena, in their own
 * look. Within one arena the look is the player's: every car of theirs comes in it by itself.
 */
void RLCareerCore::liveAgain() {
	if (!liveLast_ || !igScene_ || where_ != Where::Freeplay) return;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return;
	PriWrapper pri = car.GetPRI();
	if (pri.IsNull() || (pri.memory_address == livePri_ && freeplayAt_ <= liveLastAt_)) return;
	if (!directReady()) return;  // not complete yet: the next tick
	if (liveOn_ && liveMethod_ == "direct" && liveOwn_.pri != pri.memory_address) {
		// what was kept to go back to belongs to the player that is gone
		liveOn_ = false;
		liveOwn_ = OwnLoadout{};
	}
	const LiveRequest r = *liveLast_;
	if (applyLive(r.preset, r.orange, nullptr)) liveWorn(r);
}

/**
 * The preview ends. What the player drives then (the active preset or their own car) is freeLookTick's to put on: it
 * takes over here, with what the player had. Both used to do it in the same tick, the own car and then the preset:
 * two fresh cars at once, as a match was starting, and a tester's Rocket League stood still there every time (issue
 * 78). Now it is one fresh car, none when the preview showed that very look, and none at all while a match starts.
 * `ownNow`: the plugin goes, the own car has to be back before that.
 */
void RLCareerCore::stopLive(const std::string& reason, bool ownNow) {
	if (!liveOn_) return;
	igMoves(3000);
	bool inFreeplay = gameWrapper->IsInFreeplay();
	if (liveMethod_ == "direct") {
		CarWrapper car = gameWrapper->GetLocalCar();
		PriWrapper pri = car.IsNull() ? PriWrapper(0) : car.GetPRI();
		// only on the player it was read from: the next arena starts with the own car anyway
		const bool same = inFreeplay && !pri.IsNull() && pri.memory_address == liveOwn_.pri;
		if (same && !ownNow) {
			liveOn_ = false;
			livePri_ = 0;
			setCode_.clear();
			freePri_ = liveOwn_.pri;
			freeCode_ = "?";  // no code: whatever is due counts as a change
			freeTries_ = 0;
			logLine("BoostHub: the preview is over (" + reason + ")");
			return;
		}
		if (same) putDirect(nullptr, false, nullptr);
		liveOwn_ = OwnLoadout{};
		liveTint_ = Tint{};
		livePri_ = 0;
	} else if (liveMethod_.rfind("itemmod", 0) == 0) {
		CVarWrapper en = cvarManager->getCvar(kEnabled), cv = cvarManager->getCvar(kCode);
		if (!cv.IsNull() && cv.getStringValue() == setCode_) {
			cv.setValue(savedCode_);
			if (!en.IsNull()) en.setValue(savedEnabled_);
		} else if (!cv.IsNull()) {
			logLine("BoostHub: the item mod was changed meanwhile, it stays as it is");
		}
		if (inFreeplay && liveMethod_ == "itemmod_respawn") refreshCar();
	} else if (inFreeplay) {
		// bot / force changed the player's loadout itself: put your real garage loadout back the same way
		CarWrapper car = gameWrapper->GetLocalCar();
		ItemsWrapper iw = gameWrapper->GetItemsWrapper();
		if (!car.IsNull() && !iw.IsNull()) {
			PriWrapper pri = car.GetPRI();
			int team = pri.IsNull() ? 0 : pri.GetTeamNum();
			LoadoutWrapper lw = iw.GetCurrentLoadout(team == 1 ? 1 : 0);
			if (!pri.IsNull() && !lw.IsNull()) {
				BotLoadoutData d;
				ArrayWrapper<int> ids = lw.GetLoadout();
				for (int k = 0; k < ids.Count(); k++)
					if (ids.Get(k) > 0) d.products[k] = ids.Get(k);
				d.team = static_cast<unsigned char>(team == 1 ? 1 : 0);
				d.team_finish_id = lw.GetPrimaryFinishId();
				d.custom_finish_id = lw.GetAccentFinishId();
				d.team_color_id = lw.GetPrimaryPaintColorId();
				d.custom_color_id = lw.GetAccentPaintColorId();
				gameWrapper->SetBotLoadout(pri, d);
			}
		}
	}
	liveOn_ = false;
	setCode_.clear();
	removeFile(box_.restoreFile());
	logLine("BoostHub: your own car is back (" + reason + ")");
}

void RLCareerCore::recoverAfterCrash() {
	recovered_ = true;
	auto text = readText(box_.restoreFile());
	if (!text) return;
	Json j = Json::parse(*text);
	removeFile(box_.restoreFile());
	if (!j.isObject() || j["kind"].str() != "rlcareercore-restore") return;
	std::string set = j["set"].str();
	CVarWrapper en = cvarManager->getCvar(kEnabled), cv = cvarManager->getCvar(kCode);
	if (set.empty() || cv.IsNull()) return;
	if (cv.getStringValue() == set) {
		cv.setValue(j["code"].str());
		if (!en.IsNull()) en.setValue(j["enabled"].str("0"));
		logLine("BoostHub: a preview was still on from last time; your item mod settings are back");
	}
}

void RLCareerCore::refreshCar() {
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!car.IsNull() && gameWrapper->IsInFreeplay()) car.RespawnInPlace();
}

}  // namespace rlcc
