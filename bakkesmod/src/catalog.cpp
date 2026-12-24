#include "catalog.h"

#include <algorithm>

#include "preset.h"
#include "util.h"

namespace rlcc {

namespace {
const std::vector<const Product*> kNone;

/** "(Alpha Reward) Gold Rush" sorts under G, like in the hub */
std::string sortKey(const std::string& label) {
	std::string s = label;
	if (!s.empty() && s[0] == '(') {
		size_t close = s.find(')');
		if (close != std::string::npos) s = s.substr(close + 1);
	}
	return foldForSearch(s);
}
}  // namespace

std::shared_ptr<Catalog> Catalog::fromJson(const Json& j) {
	auto c = std::make_shared<Catalog>();
	c->build_ = j["build"].str();
	const Json& list = j["products"];
	c->products_.reserve(list.size());
	for (auto& p : list.items()) {
		Product x;
		x.id = p["id"].asInt();
		if (x.id <= 0) continue;
		x.slot = p["slot"].asInt(-1);
		x.list = listOfProductSlot(x.slot);
		x.label = p["label"].str();
		if (x.label.empty()) x.label = p["ascii"].str();
		x.fold = foldForSearch(x.label);
		x.quality = p["quality"].asInt();
		x.paintable = p["paintable"].asBool();
		x.thumb = p["thumb"].str();
		for (auto& b : p["bodies"].items())
			if (b.asInt() > 0) x.bodies.push_back(b.asInt());
		bool hidden = p["blueprint"].asBool() || p["container"].asBool() || p["currency"].asBool() || p["schematic"].asBool();
		x.listed = !x.list.empty() && !hidden && !x.label.empty();
		c->products_.push_back(std::move(x));
	}
	for (size_t k = 0; k < c->products_.size(); k++) c->byId_[c->products_[k].id] = k;
	std::map<const Product*, std::string> keys;
	for (auto& x : c->products_) {
		if (!x.listed) continue;
		c->lists_[x.list].push_back(&x);
		keys[&x] = sortKey(x.label);
	}
	for (auto& kv : c->lists_)
		std::stable_sort(kv.second.begin(), kv.second.end(), [&](const Product* a, const Product* b) {
			const std::string& ka = keys[a];
			const std::string& kb = keys[b];
			return ka != kb ? ka < kb : a->id < b->id;
		});
	for (auto& p : j["paints"].items()) {
		Paint x;
		x.id = p["id"].asInt();
		x.label = p["label"].str();
		x.hex = p["hex"].str();
		if (x.id > 0) c->paints_.push_back(x);
	}
	return c;
}

const Product* Catalog::byId(int id) const {
	auto f = byId_.find(id);
	return f == byId_.end() ? nullptr : &products_[f->second];
}

const std::vector<const Product*>& Catalog::list(const std::string& name) const {
	auto f = lists_.find(name);
	return f == lists_.end() ? kNone : f->second;
}

bool Catalog::decalFits(int decal, int body) const {
	const Product* d = byId(decal);
	if (!d) return true;  // unknown here: let the game decide
	if (d->bodies.empty()) return true;
	if (body <= 0) return false;
	return std::find(d->bodies.begin(), d->bodies.end(), body) != d->bodies.end();
}

std::map<size_t, std::vector<int>> decalBodies(const std::vector<DecalBodyInput>& items) {
	auto lower = [](std::string s) {
		for (char& c : s)
			if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
		return s;
	};
	std::map<std::string, std::vector<int>> byLabel, byKey;
	std::map<int, std::vector<int>> family;  // a body -> the bodies that share its decals
	for (auto& x : items) {
		if (x.decal) {
			if (x.bodies.size() > 1)
				for (int a : x.bodies)
					for (int b : x.bodies)
						if (std::find(family[a].begin(), family[a].end(), b) == family[a].end()) family[a].push_back(b);
			continue;
		}
		if (!x.label.empty()) byLabel[foldForSearch(x.label)].push_back(x.id);
		const std::string a = lower(x.asset);
		if (a.rfind("body_", 0) == 0 && a.size() > 5) byKey[a.substr(5)].push_back(x.id);
	}
	std::map<size_t, std::vector<int>> out;
	for (auto& x : items) {
		if (!x.decal || !x.bodies.empty()) continue;
		std::vector<int> ids;
		auto add = [&ids](const std::vector<int>& more) {
			for (int b : more)
				if (std::find(ids.begin(), ids.end(), b) == ids.end()) ids.push_back(b);
		};
		const size_t colon = x.label.find(':');
		if (colon != std::string::npos && colon > 0) {
			auto f = byLabel.find(foldForSearch(x.label.substr(0, colon)));
			if (f != byLabel.end()) add(f->second);
		}
		// skin_<body>_<name>: the longest start that is a body's package
		const std::string a = lower(x.asset);
		if (a.rfind("skin_", 0) == 0) {
			std::string key = a.substr(5);
			for (size_t cut = key.rfind('_'); cut != std::string::npos && cut > 0; cut = key.rfind('_')) {
				key.resize(cut);
				auto f = byKey.find(key);
				if (f != byKey.end()) {
					add(f->second);
					break;
				}
			}
		}
		if (ids.empty()) continue;
		const std::vector<int> own = ids;
		for (int b : own) {
			auto f = family.find(b);
			if (f != family.end()) add(f->second);
		}
		out[x.index] = std::move(ids);
	}
	return out;
}

unsigned int qualityColor(int q) {
	switch (q) {
	case 1: return 0xFFB0B0B0;  // uncommon
	case 2: return 0xFFFF9877;  // rare
	case 3: return 0xFFFF7BA2;  // very rare
	case 4: return 0xFF5A5AE2;  // import
	case 5: return 0xFF4BD7F2;  // exotic
	case 6: return 0xFFBD48E1;  // black market
	case 7: return 0xFFA5DA6C;  // premium
	case 8: return 0xFF3C7AEC;  // limited
	case 9: return 0xFF6EA9C8;  // legacy
	default: return 0x00000000;  // common: no mark
	}
}

}  // namespace rlcc
