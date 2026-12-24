// The game's item list, written for BoostHub (items.json) and read back for the editor.
#include "imgui.h"

#include "plugin.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

namespace {

std::string text(UnrealStringWrapper s) {
	if (s.IsNull()) return "";
	return toUtf8(s.ToWideString());
}

std::string colourHex(const LinearColor& c) {
	// paint colours come as 0..1 in some builds and 0..255 in others
	float scale = (c.R > 1.01f || c.G > 1.01f || c.B > 1.01f) ? 1.f : 255.f;
	auto ch = [&](float v) { return static_cast<int>(std::lround(std::max(0.f, std::min(255.f, v * scale)))); };
	char buf[8];
	std::snprintf(buf, sizeof buf, "#%02x%02x%02x", ch(c.R), ch(c.G), ch(c.B));
	return buf;
}

uint32_t fnv(const std::string& s) {
	uint32_t h = 2166136261u;
	for (unsigned char c : s) h = (h ^ c) * 16777619u;
	return h;
}

}  // namespace

bool RLCareerCore::dumpItems() {
	ItemsWrapper iw = gameWrapper->GetItemsWrapper();
	if (iw.IsNull()) {
		logLine("BoostHub: the game's item database is not there yet");
		return false;
	}
	int64_t t0 = nowMs();
	std::vector<Json> found;
	std::vector<DecalBodyInput> known;  // bodies and decals, for the decals Rocket League names no body for
	ArrayWrapper<ProductWrapper> all = iw.GetAllProducts();
	int n = all.Count();
	for (int i = 0; i < n; i++) {
		ProductWrapper p = all.Get(i);
		if (p.IsNull()) continue;
		int id = p.GetID();
		if (id <= 0) continue;
		Json x = Json::object();
		x.set("id", id);
		ProductSlotWrapper slot = p.GetSlot();
		int si = slot.IsNull() ? -1 : slot.GetSlotIndex();
		x.set("slot", si);
		x.set("label", text(p.GetLongLabel()));
		x.set("ascii", text(p.GetAsciiLabel()));
		x.set("quality", static_cast<int>(p.GetQuality()));
		x.set("paintable", p.IsPaintable());
		x.set("asset", p.GetAssetPackageName());
		x.set("thumb", p.GetThumbnailPackageName());
		x.set("thumbAsset", p.GetThumbnailAssetName());
		if (p.IsBlueprint()) x.set("blueprint", true);
		if (p.IsContainer()) x.set("container", true);
		if (p.IsCurrency()) x.set("currency", true);
		if (p.IsSchematic()) x.set("schematic", true);
		if (p.IsLicensed()) x.set("licensed", true);
		// which bodies an item is made for (decals; RL keeps it as an attribute of the product)
		if (si >= 0 && si <= 18) {
			ArrayWrapper<ProductAttributeWrapper> attrs = p.GetAttributes();
			int na = attrs.Count();
			for (int k = 0; k < na; k++) {
				ProductAttributeWrapper a = attrs.Get(k);
				if (a.IsNull()) continue;
				std::string type = a.GetAttributeType();
				if (type.find("BodyCompatibility") == std::string::npos) continue;
				ProductAttribute_BodyCompatibilityWrapper bc(a.memory_address);
				ArrayWrapper<ProductWrapper> bodies = bc.GetCompatibleBodies();
				Json list = Json::array();
				int nb = bodies.Count();
				for (int b = 0; b < nb; b++) {
					ProductWrapper body = bodies.Get(b);
					if (!body.IsNull()) list.push(body.GetID());
				}
				if (list.size()) x.set("bodies", list);
			}
		}
		if (si == 0 || si == 1) {
			DecalBodyInput in;
			in.index = found.size();
			in.id = id;
			in.decal = si == 1;
			in.label = x["label"].str();
			in.asset = x["asset"].str();
			for (auto& b : x["bodies"].items()) in.bodies.push_back(b.asInt());
			known.push_back(std::move(in));
		}
		found.push_back(std::move(x));
	}
	// Rocket League only names the bodies of its newer decals. The older ones say it in their name
	// ("Octane: Flames") and their package (Skin_Octane_Flames): told here, so a decal is only offered for its car.
	for (auto& kv : decalBodies(known)) {
		Json list = Json::array();
		for (int b : kv.second) list.push(b);
		found[kv.first].set("bodies", list);
		found[kv.first].set("bodiesFrom", "name");
	}
	Json products = Json::array();
	for (auto& x : found) products.push(std::move(x));

	Json slots = Json::array();
	ArrayWrapper<ProductSlotWrapper> allSlots = iw.GetAllProductSlots();
	for (int i = 0; i < allSlots.Count(); i++) {
		ProductSlotWrapper s = allSlots.Get(i);
		if (s.IsNull()) continue;
		Json x = Json::object();
		x.set("index", s.GetSlotIndex());
		x.set("label", text(s.GetLabel()));
		x.set("online", text(s.GetOnlineLabel()));
		slots.push(x);
	}

	Json paints = Json::array();
	PaintDatabaseWrapper pdb = iw.GetPaintDB();
	if (!pdb.IsNull()) {
		ArrayWrapper<ProductPaintWrapper> list = pdb.GetPaints();
		for (int i = 0; i < list.Count(); i++) {
			ProductPaintWrapper pp = list.Get(i);
			if (pp.IsNull()) continue;
			Json x = Json::object();
			x.set("id", pp.GetId());
			x.set("label", pp.GetLabel());
			std::vector<LinearColor> cols = pp.GetColors();
			if (!cols.empty()) x.set("hex", colourHex(cols[0]));
			x.set("visible", pp.GetbVisible());
			paints.push(x);
		}
	}

	std::string body = products.dump() + slots.dump() + paints.dump();
	char hash[16];
	std::snprintf(hash, sizeof hash, "%08x", fnv(body));

	Json j = envelope("rlcareercore-items");
	j.set("plugin", kPluginVersion);
	j.set("build", gameWrapper->GetPsyBuildID());
	j.set("bakkesmod", gameWrapper->GetBakkesModVersion());
	j.set("lang", text(gameWrapper->GetUILanguage()));
	j.set("written", isoNow());
	j.set("hash", std::string(hash));
	j.set("count", static_cast<double>(products.size()));
	j.set("slots", slots);
	j.set("paints", paints);
	j.set("products", products);

	// only rewritten when the list changed (the core watches the file)
	bool same = false;
	if (auto old = readText(box_.itemsFile())) {
		Json prev = Json::parse(*old);
		same = prev["hash"].str() == hash && prev["plugin"].str() == kPluginVersion;
	}
	bool ok = same || writeTextAtomic(box_.itemsFile(), j.dump());
	auto cat = Catalog::fromJson(j);
	{
		std::lock_guard<std::recursive_mutex> lk(mx_);
		catalog_ = cat;
		itemsAt_ = nowMs();
		if (!ok) lastError_ = "items.json could not be written";
	}
	logLine("BoostHub: " + std::to_string(products.size()) + " items " + (same ? "unchanged" : ok ? "written to items.json" : "NOT written") +
	        " (" + std::to_string(nowMs() - t0) + " ms)");
	if (!same && ok) {
		Json p = Json::object();
		p.set("count", static_cast<double>(products.size()));
		p.set("hash", std::string(hash));
		std::lock_guard<std::recursive_mutex> lk(mx_);
		box_.sendEvent("items", p);
	}
	return ok;
}

void RLCareerCore::loadCatalogFile() {
	auto text = readText(box_.itemsFile());
	if (!text) return;
	Json j = Json::parse(*text);
	if (!j.isObject() || j["kind"].str() != "rlcareercore-items") return;
	auto cat = Catalog::fromJson(j);
	std::lock_guard<std::recursive_mutex> lk(mx_);
	catalog_ = cat;
}

}  // namespace rlcc
