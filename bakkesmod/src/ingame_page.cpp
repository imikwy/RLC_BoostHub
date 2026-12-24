// The hub inside Rocket League: what needs no Windows and no graphics card (the self test runs it).
#include "ingame.h"

namespace rlcc {
namespace ingame {

bool validHead(const FrameHead& f) {
	return (f.magic == kMagic || f.magic == kTexture || f.magic == kProbe) && f.pageW && f.pageH && f.pageW <= kMaxSide && f.pageH <= kMaxSide && f.w && f.h && f.w <= f.pageW && f.h <= f.pageH &&
	       f.x <= f.pageW - f.w && f.y <= f.pageH - f.h;
}

}  // namespace ingame
}  // namespace rlcc
