// The menu's background as a picture (still_rule.h says when): the graphics card's side.
#pragma once

#include <cstdint>
#include <string>

struct ImDrawList;
struct ImVec2;

namespace rlcc {
namespace still {

class Picture {
public:
	~Picture() = default;  // the texture is left to the game, the way the page's is (ingame.h)
	/** render thread: what is on the screen when ImGui comes to this place of the list is kept */
	void take(ImDrawList* dl, void* anyTexture);
	/** render thread: the kept picture over the whole screen, nothing shows through */
	void draw(ImDrawList* dl, const ImVec2& size);
	/** a picture of this size; after another resolution there is none */
	bool have(const ImVec2& size) const;

private:
	void copy();
	void solid(bool on);
	void *dev_ = nullptr, *tex_ = nullptr, *srv_ = nullptr, *old_ = nullptr;
	float factor_[4] = {};
	uint32_t w_ = 0, h_ = 0, mask_ = 0;
	int format_ = 0;
	bool ok_ = false, solid_ = false;
};

}  // namespace still
}  // namespace rlcc
