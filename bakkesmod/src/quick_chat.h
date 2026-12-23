#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace rlcc {
struct QuickChat {
	std::string token;
	int slots[16]{}, keys[8]{}, group = -1, lastGroup = -1, lastDir = -1, lastCtrl = -1;
	bool teams[4]{}, post = false;
	bool file = true;                     // write what is said to the match's file (the hub and the bots read it)
	bool played = false, again = false;  // its match has kicked off; sent once more since then (a series' next game)
	int64_t until = 0, muted = 0, openedAt = 0, closedAt = 0, lastPressAt = 0;
	std::vector<int64_t> recent;
	std::vector<std::string> words;

	struct Choice {
		int id;
		bool team, blocked, warn;
	};

	/** the hub sent the settings of the same match (or series) once more */
	void repeated() { again = played; }

	/** a kickoff: these settings are in use now */
	void kickedOff() {
		if (again && post) {  // the series' next game, loaded without leaving the match in between
			post = false;
			group = -1;
		}
		again = false;
		played = true;
	}

	/**
	 * A match was left. The next match's settings can arrive while the last one is still up ("search again" on its end
	 * screen, a series' next game): those wait for their match. true: they stay; false: the match left was theirs.
	 */
	bool keepAfterLeaving() {
		if (token.empty() || (played && !again)) return false;
		played = again = post = false;
		group = lastGroup = -1;
		until = openedAt = closedAt = muted = 0;
		recent.clear();
		return true;
	}

	Choice press(int dir, int64_t now, int ctrl = -1) {
		// Guard against dual-input virtual controllers (e.g. DualShock 4 + DS4Windows/Steam XInput Xbox 360)
		// firing two Pressed events milliseconds apart for one physical D-pad press, which previously opened
		// the category on event #1 and immediately fired slot #dir on event #2 without showing the menu!
		if (lastPressAt > 0) {
			const int64_t dt = now - lastPressAt;
			if (dt >= 0 && ((ctrl >= 0 && lastCtrl >= 0 && ctrl != lastCtrl && dt < 90) || (dir == lastDir && dt < 55))) {
				return {-1, false, false, false};
			}
		}
		lastPressAt = now;
		lastDir = dir;
		lastCtrl = ctrl;
		if (group < 0 || now >= until) {
			group = post ? 4 : dir;
			lastGroup = group;
			openedAt = now;
			closedAt = 0;
			until = now + 3000;
			return {-1, false, false, false};
		}
		const int g = group;
		group = -1;
		closedAt = now;
		while (!recent.empty() && now - recent.front() >= 3000) recent.erase(recent.begin());
		const bool warn = now >= muted && recent.size() >= 3;
		if (warn) muted = now + 3000;
		if (now >= muted) recent.push_back(now);
		return {g == 4 ? 16 + dir : slots[g * 4 + dir], g < 4 && teams[g], now < muted, warn};
	}
};
}  // namespace rlcc
