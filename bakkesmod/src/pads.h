// The Xbox controllers, read on a thread of their own. Asking Windows for a controller that is not there can take very
// long: a driver or a controller program in between answers after 80 ms and more, for each of the four places. Asked
// while the picture is drawn, Rocket League waited for it in every frame (2026-12-24: 3 pictures a second in the
// menu). Here nobody waits: what the thread read last is what there is.
#pragma once

#include <cstdint>

#include <windows.h>
#include <Xinput.h>

#include "pads_plan.h"

namespace rlcc {
namespace pads {

struct Pad {
	bool here = false;
	XINPUT_STATE state{};
};
struct Now {
	bool known = false;  // every place was looked at once
	Pad pad[kPlaces];
	/** the first one there is, -1: none */
	int first() const {
		for (int i = 0; i < kPlaces; i++)
			if (pad[i].here) return i;
		return -1;
	}
};

/** what the controllers do now; never waits. The thread reads as long as somebody asks */
Now read();
/** a knock; both 0: still */
void rumble(int place, uint16_t big, uint16_t small);
/** the plugin goes: the thread ends before its code does */
void stop();
/** the longest a look at one place took since the last call, in ms (for the log) */
double worst();

}  // namespace pads
}  // namespace rlcc
