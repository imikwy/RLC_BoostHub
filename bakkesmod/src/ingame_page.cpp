// The hub inside Rocket League: what needs no Windows and no graphics card (the self test runs it).
#include "ingame.h"

#include <algorithm>
#include <cstring>

namespace rlcc {
namespace ingame {

bool validHead(const FrameHead& f) {
	return f.magic == kMagic && f.pageW && f.pageH && f.pageW <= kMaxSide && f.pageH <= kMaxSide && f.w && f.h && f.w <= f.pageW && f.h <= f.pageH &&
	       f.x <= f.pageW - f.w && f.y <= f.pageH - f.h;
}

void plainAlpha(const uint8_t* from, uint8_t* to, size_t pixels) {
	for (size_t i = 0; i < pixels; i++, from += 4, to += 4) {
		const uint32_t a = from[3];
		if (a == 255 || a == 0) {
			std::memcpy(to, from, 4);
			continue;
		}
		for (int c = 0; c < 3; c++) to[c] = static_cast<uint8_t>(std::min<uint32_t>(255, (from[c] * 255u + a / 2) / a));
		to[3] = static_cast<uint8_t>(a);
	}
}

}  // namespace ingame
}  // namespace rlcc
