// The game's items as the editor needs them, read from items.json (the file this plugin writes from the
// game's product database). One code path: the dump writes the file, the editor reads the file.
#pragma once

#include <map>
#include <memory>
#include <string>
#include <vector>

#include "json.h"

namespace rlcc {

struct Product {
	int id = 0;
	int slot = -1;            // the product's loadout slot
	std::string list;         // "body", "decal" ... ("" for products no slot of ours takes)
	std::string label;        // the name in the game's language
	std::string fold;         // label for the search
	int quality = 0;
	bool paintable = false;
	bool listed = false;      // shown in the editor (equippable car items, not blueprints, crates ...)
	std::string thumb;        // thumbnail package, e.g. "Wheel_Crypt_T_SF"
	std::vector<int> bodies;  // decals: the bodies it is made for (empty: every car)
};

struct Paint {
	int id = 0;
	std::string label;
	std::string hex;  // first colour of the paint, "#rrggbb"
};

class Catalog {
public:
	static std::shared_ptr<Catalog> fromJson(const Json& items);

	const Product* byId(int id) const;
	/** the items of a list, sorted by name */
	const std::vector<const Product*>& list(const std::string& name) const;
	/** does decal `decal` show on body `body`? (made for every car, or for this body) */
	bool decalFits(int decal, int body) const;
	size_t size() const { return products_.size(); }
	const std::vector<Paint>& paints() const { return paints_; }
	const std::string& build() const { return build_; }

private:
	std::vector<Product> products_;
	std::map<int, size_t> byId_;
	std::map<std::string, std::vector<const Product*>> lists_;
	std::vector<Paint> paints_;
	std::string build_;
};

/** a body or a decal of the game's list, for decalBodies */
struct DecalBodyInput {
	size_t index = 0;         // where the caller keeps it
	int id = 0;
	bool decal = false;       // else a body
	std::string label;        // "Octane", "Octane: Flames"
	std::string asset;        // "Body_Octane", "Skin_Octane_Flames"
	std::vector<int> bodies;  // decals: the bodies Rocket League itself names (its newer decals only)
};

/**
 * The bodies of the decals Rocket League names none for, by `index`. An older decal says its car in its name
 * ("Octane: Flames") and in its package (Skin_Octane_Flames); cars that share their decals (Dominus and its
 * twins) are known from the decals that do name them. A decal for every car is not in the answer.
 */
std::map<size_t, std::vector<int>> decalBodies(const std::vector<DecalBodyInput>& items);

/** RL's item quality as a colour for the editor's tiles, 0xAABBGGRR as ImGui wants it */
unsigned int qualityColor(int quality);

}  // namespace rlcc
