// When pads.cpp looks at which controller again. No Windows here: the self test runs it.
#pragma once

#include <cstdint>

namespace rlcc {
namespace pads {

constexpr int kPlaces = 4;

/** when the places are looked at again: one that is there always, the empty ones now and then, seldom when slow */
struct Plan {
	int64_t next[kPlaces] = {};
	bool due(int place, bool here, int64_t now) const { return here || now >= next[place]; }
	void looked(int place, bool here, double tookMs, int64_t now) {
		if (here) return;
		// a quick answer costs nothing: a controller switched on is there within two seconds
		next[place] = now + (tookMs > 20 ? 15000 : tookMs > 2 ? 6000 : 2000);
	}
};

}  // namespace pads
}  // namespace rlcc
