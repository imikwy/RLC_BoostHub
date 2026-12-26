// Rocket League stands still: where? A user can only say "it froze", and their log ends without a word (issue 78). So
// every part of ours leaves its name while it runs, a thread of its own looks whether the game still ticks, and when it
// has not for a while it writes freeze.txt (which part, how long, who holds the lock) and freeze.dmp (where every
// thread stands: call stacks, not the game's memory). The core puts freeze.txt into its log at the next start.
#pragma once

#include <atomic>
#include <cstdint>
#include <filesystem>
#include <functional>
#include <mutex>
#include <string>

namespace rlcc {
namespace freeze {

enum Side { Game, Draw, Sides };  // the game's thread, the one that draws

struct Place {
	std::atomic<const char*> part{nullptr};  // nullptr: not in our code
	std::atomic<uint32_t> thread{0};
	char detail[48] = {};  // the command being handled (written by its thread, read when it stands still)
};
extern Place g_place[Sides];
extern std::atomic<int64_t> g_tickAt;  // the game's last tick (GetTickCount64)

/** names what its block does; `part` has to be a literal */
struct Step {
	Step(Side s, const char* part, const char* detail = nullptr);
	~Step();
	Step(const Step&) = delete;
	Step& operator=(const Step&) = delete;

private:
	Side side_;
	const char* was_;
};

/** the game ticks */
void tick();
/** the thread that watches; `lock`: ours, to say whether somebody holds it; `stillMs`: loading an arena takes a few
 *  seconds at most */
void start(const std::filesystem::path& dir, std::recursive_mutex* lock, int64_t stillMs = 12000);
void stop();

/** what freeze.txt says */
std::string text(double seconds, const char* game, const char* gameDetail, const char* draw, int lockHeld);

}  // namespace freeze
}  // namespace rlcc
