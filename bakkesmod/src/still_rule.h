// When the menu's background stands still as a picture. No game here: the self test runs it.
//
// Rocket League draws the whole arena behind the menu, and a slow graphics card feels that: on a built-in chip the menu
// ran at 90 pictures a second where plain free play had 159 (2026-12-25). Nothing in it moves while the camera rests, so
// on a slow PC the finished picture is kept and the game's camera looks at nothing meanwhile (229 and more).
#pragma once

#include <cstdint>

namespace rlcc {
namespace still {

enum Mode { Auto = 0, Always = 1, Never = 2 };

/** is this PC slow? Two looks in a row under the limit, the first seconds of an arena (it still loads) never count */
class Slow {
public:
	static constexpr int64_t kSettleMs = 10000, kLookMs = 4000;
	static constexpr double kLimit = 55.0;
	/** a new arena stands, or something else moves the numbers (another window in front, a picture stands still) */
	void restart(int64_t now) { from_ = now + kSettleMs, frames_ = 0, low_ = 0; }
	void pause(int64_t now) { from_ = now > from_ ? now : from_, frames_ = 0; }
	/** every picture of the game; true once it is known to be slow */
	bool frame(int64_t now) {
		if (now - last_ >= 1000) pause(now);  // the game stood (a map loads): that says nothing about its pictures
		last_ = now;
		if (slow_ || now < from_) return slow_;
		frames_++;
		if (now - from_ < kLookMs) return false;
		const double fps = frames_ * 1000.0 / static_cast<double>(now - from_);
		low_ = fps < kLimit ? low_ + 1 : 0;
		from_ = now, frames_ = 0;
		return slow_ = low_ >= 2;
	}
	bool slow() const { return slow_; }

private:
	int64_t from_ = 0, last_ = 0;
	int frames_ = 0, low_ = 0;
	bool slow_ = false;
};

inline bool on(Mode m, bool slow) { return m == Always || (m == Auto && slow); }

/** the way of one picture: live, taken, shown, and live again only once the game has drawn the arena anew */
class Stage {
public:
	static constexpr int kWakeFrames = 4;  // pictures on their way through the game and the graphics card
	enum State { Live, Take, Held, Wake };
	/** what the drawing does in this picture; want: nothing moves and the background may stand still */
	State draw(bool want, bool have) {
		switch (s_) {
		case Live:
			if (want) s_ = Held, held_ = 0;
			return want ? Take : Live;
		case Held:
			if (!have) return s_ = Live;  // the picture could not be taken: as always
			if (!want) s_ = Wake, held_ = kWakeFrames;
			return Held;
		default:  // what changed must be seen once before it can stand still again
			if (!have || --held_ <= 0) s_ = Live;
			return s_ == Live ? Live : Held;
		}
	}
	/** may the game's camera look away? */
	bool away() const { return s_ == Held; }
	void reset() { s_ = Live; }

private:
	State s_ = Live;
	int held_ = 0;
};

}  // namespace still
}  // namespace rlcc
