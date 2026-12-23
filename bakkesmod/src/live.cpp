// A preset on your own car, live, in freeplay; and your own car back afterwards.
//
// Ways to put a look on the car (cvar rlcc_live_method, so it can be switched without a new build):
//   direct           the game's own functions (PRI_TA.SetTestLoadout, Car_TA.SetLoadout): at once, no respawn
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
	return reflect_->property(p, "FullLoadouts") > 0 && reflect_->function(p, "SetTestLoadout") && reflect_->function(reinterpret_cast<void*>(car.memory_address), "SetLoadout");
}

namespace {

/** the game's LoadoutData: the product of every slot, then the team paint (team, two swatches, two finishes) */
constexpr size_t kLoadoutSize = 64;
constexpr int kMaxSlots = 64;
struct IntArray {
	int32_t* data = nullptr;
	int32_t count = 0, max = 0;
};
constexpr size_t kPaintSwatch = 17, kPaintCustom = 18, kPaintFinish = 24, kPaintCustomFinish = 28;  // in LoadoutData
constexpr int kSlotFinish = 7, kSlotCustomFinish = 12;

}  // namespace

/** what the player drives now, before the first look of this arena goes on */
bool RLCareerCore::keepOwnLoadout() {
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return false;
	PriWrapper pri = car.GetPRI();
	if (pri.IsNull()) return false;
	if (liveOwn_.pri == pri.memory_address) return true;
	const uint8_t* p = reinterpret_cast<const uint8_t*>(pri.memory_address);
	const int at = reflect_->property(p, "FullLoadouts");
	if (at <= 0) return false;
	OwnLoadout own;
	for (int t = 0; t < 2; t++) {
		uint8_t raw[kLoadoutSize];
		IntArray list;
		if (!uobj::read(p + at + t * kLoadoutSize, raw, sizeof raw)) return false;
		memcpy(&list, raw, sizeof list);
		if (list.count < 1 || list.count > kMaxSlots || list.max < list.count) return false;
		own.products[t].resize(static_cast<size_t>(list.count));
		if (!uobj::read(list.data, own.products[t].data(), own.products[t].size() * sizeof(int32_t))) return false;
		memcpy(own.rest[t], raw + sizeof list, sizeof own.rest[t]);
	}
	if (own.products[0][0] <= 0) return false;  // the loadout is not there yet
	own.pri = pri.memory_address;
	liveOwn_ = std::move(own);
	return true;
}

/**
 * The look through the game itself: SetTestLoadout keeps it for the player, SetLoadout puts it on the car, which loads
 * what is missing without a respawn. The lists are ours for the length of the call, the game copies them. Paints of
 * single parts are objects of the inventory: they are not shown.
 */
bool RLCareerCore::putDirect(const CodeTeam* look, bool orange, std::string* why) {
	CarWrapper car = gameWrapper->GetLocalCar();
	if (!keepOwnLoadout()) {
		if (why) *why = tr("Das Auto ist noch nicht bereit", "The car is not ready yet");
		return false;
	}
	std::vector<int32_t> ids = liveOwn_.products[look && orange ? 1 : 0];
	uint8_t raw[kLoadoutSize] = {};
	memcpy(raw + sizeof(IntArray), liveOwn_.rest[look && orange ? 1 : 0], sizeof liveOwn_.rest[0]);
	if (look) {
		// a slot the look leaves out is empty (a decal that does not fit the body)
		for (int slot = 0; slot < static_cast<int>(ids.size()); slot++) {
			auto it = look->items.find(slot);
			if (it != look->items.end()) ids[static_cast<size_t>(slot)] = it->second.id;
			else if (slotByIndex(slot)) ids[static_cast<size_t>(slot)] = 0;
		}
		auto put = [&raw](size_t at, int32_t v) { memcpy(raw + at, &v, sizeof v); };
		if (look->items.count(kSlotFinish)) put(kPaintFinish, look->items.at(kSlotFinish).id);
		if (look->items.count(kSlotCustomFinish)) put(kPaintCustomFinish, look->items.at(kSlotCustomFinish).id);
		if (look->hasColors) {
			raw[kPaintSwatch] = static_cast<uint8_t>(nearestSwatch(orange ? LoadoutUtilities::GetOrangeColorSet() : LoadoutUtilities::GetBlueColorSet(), look->primary));
			raw[kPaintCustom] = static_cast<uint8_t>(nearestSwatch(LoadoutUtilities::GetCustomColorSet(), look->accent));
		}
	}
	IntArray list;
	list.data = ids.data();
	list.count = list.max = static_cast<int32_t>(ids.size());
	memcpy(raw, &list, sizeof list);
	uint8_t again[kLoadoutSize];
	memcpy(again, raw, sizeof raw);
	const bool ok = reflect_->call(reinterpret_cast<void*>(car.GetPRI().memory_address), "SetTestLoadout", raw, sizeof raw) &&
	                reflect_->call(reinterpret_cast<void*>(car.memory_address), "SetLoadout", again, sizeof again);
	if (!ok && why) *why = tr("Rocket League hat das Auto nicht angenommen", "Rocket League did not take the car");
	if (ok) dressedCar_ = car.memory_address;
	return ok;
}

/**
 * Car_TA.SetLoadout gives a car that is there already all its parts once more: two boosts, two air controls, and with
 * them twice the force in the air (measured: 0.208 rad/s a step instead of 0.104). Behind the menu nobody drives it.
 * Whoever does gets a fresh car in the same place; the look comes with it, SetTestLoadout keeps it for the player.
 */
void RLCareerCore::liveDrive() {
	if (!dressedCar_ || showroom_ || igScene_) return;
	if (where_ != Where::Freeplay || !gameWrapper->IsInFreeplay()) {
		dressedCar_ = 0;
		return;
	}
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return;
	if (car.memory_address == dressedCar_) {
		car.RespawnInPlace();
		logLine("BoostHub: a fresh car to drive, in the same look");
	}
	dressedCar_ = 0;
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
			if (ids[static_cast<size_t>(k)] > 0 && slotByIndex(k)) own.items[k] = CodeItem{ids[static_cast<size_t>(k)], 0};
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
	liveCar_ = car.IsNull() ? 0 : car.memory_address;
}

/** behind the hub's menu the car keeps its look: Rocket League brings another car with every arena, in its own look */
void RLCareerCore::liveAgain() {
	if (!liveLast_ || !igScene_ || where_ != Where::Freeplay) return;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull() || (car.memory_address == liveCar_ && freeplayAt_ <= liveLastAt_)) return;
	if (!directReady()) return;  // not complete yet: the next tick
	if (liveOn_ && liveMethod_ == "direct") {
		// what was kept to go back to belongs to the car that is gone
		liveOn_ = false;
		liveOwn_ = OwnLoadout{};
	}
	const LiveRequest r = *liveLast_;
	if (applyLive(r.preset, r.orange, nullptr)) liveWorn(r);
}

void RLCareerCore::stopLive(const std::string& reason) {
	if (!liveOn_) return;
	bool inFreeplay = gameWrapper->IsInFreeplay();
	if (liveMethod_ == "direct") {
		CarWrapper car = gameWrapper->GetLocalCar();
		PriWrapper pri = car.IsNull() ? PriWrapper(0) : car.GetPRI();
		// only on the player it was read from: the next arena starts with the own car anyway
		if (inFreeplay && !pri.IsNull() && pri.memory_address == liveOwn_.pri) putDirect(nullptr, false, nullptr);
		liveOwn_ = OwnLoadout{};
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
