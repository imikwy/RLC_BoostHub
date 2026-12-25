// Animated titles in Rocket League: a title's text, colour and glow change over time (pulse, fire, frost,
// electric, glitch, void, eternal gold, rainbow, typewriter). Pure frames here: what the title shows at a moment,
// for the self test; titlefx_game.cpp writes the frames into the game's title rows (GFxData_PRI_TA: XPTitle,
// TitleColor, TitleGlowColor through the GFx data store), about 30 times a second.
//
// The hub sends which players wear which effect ("title-fx" command); the effects are earned in the hub (titles
// plugin: challenges), so a title only moves when its wearer earned the effect.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "json.h"

namespace rlcc {
namespace titlefx {

enum class Effect { None, Pulse, Fire, Frost, Electric, Glitch, Void, Eternal, Rainbow, Typewriter };

struct Wear {
	std::string key;     // "@you" (the user) or a player's name key (lower case letters and digits)
	std::string text;    // the title's text ("RLCS WORLD CHAMPION")
	Effect fx = Effect::None;
	uint32_t color = 0xffffff;  // the title's own colour (0xRRGGBB): the effect starts from it
	uint32_t glow = 0;          // its glow (0: none)
};

struct Frame {
	std::string text;
	uint32_t color = 0xffffff;
	uint32_t glow = 0;
};

/** reads the command { on, list: [{ key, text, fx, color: "#rrggbb", glow: "#rrggbb" }] }; at most 16 */
std::vector<Wear> parse(const Json& cmd);
Effect effectOf(const std::string& name);
const char* effectName(Effect e);

/** the frame at `ms` (milliseconds, any clock); `seed` makes players with the same effect move apart */
Frame frame(const Wear& w, int64_t ms, uint32_t seed = 0);

/**
 * Is a title we wrote already to be written again? `shown`: the title of the row's player as Rocket League has it (its
 * own copy: our writing does not change it), `since`: milliseconds since we wrote it, `board`: the scoreboard is open.
 * Rocket League puts its own title back when the scoreboard opens. For the user that is the one equipped there, so
 * `shown` differs from ours. For a bot it is none at all, and an empty `shown` says nothing (it is always empty): the
 * bots stood on the scoreboard without a title for up to three seconds. So an open scoreboard gets them every time.
 */
bool again(const std::string& want, const std::string& shown, int64_t since, bool held, bool board);

/** the key of a player's name, as the titles file has it: lower case letters and digits only */
std::string keyOf(const std::string& name);

/** the colour as the game's title rows take it (0xRRGGBB, as an int) */
int32_t gameColor(uint32_t rgb);

}  // namespace titlefx
}  // namespace rlcc
