// See pads.h.
#include "pads.h"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>

#include "perf.h"

namespace rlcc {
namespace pads {

namespace {
constexpr int64_t kAskedMs = 3000;  // nobody asked for this long: the thread sleeps

struct Knock {
	bool on = false;
	XINPUT_VIBRATION v{};
};
struct State {
	std::mutex mx;
	std::condition_variable cv;
	std::thread thread;
	bool run = false;
	Now now;
	Knock knock[kPlaces];
};
// Never destroyed: Rocket League closes without unloading its plugins, and a thread that is destroyed while it runs
// ends the whole program with an error
State& g = *new State;
std::atomic<int64_t> g_asked{0};
std::atomic<int64_t> g_worst{0};

int64_t clockMs() { return static_cast<int64_t>(GetTickCount64()); }

void loop() {
	Plan plan;
	Now have;
	std::unique_lock<std::mutex> lk(g.mx);
	while (g.run) {
		Knock knock[kPlaces];
		for (int i = 0; i < kPlaces; i++) std::swap(knock[i], g.knock[i]);
		lk.unlock();
		for (int i = 0; i < kPlaces; i++)
			if (knock[i].on) XInputSetState(static_cast<DWORD>(i), &knock[i].v);
		for (int i = 0; i < kPlaces; i++) {
			if (!plan.due(i, have.pad[i].here, clockMs())) continue;
			XINPUT_STATE s{};
			const int64_t at = perf::ticks();
			const bool here = XInputGetState(static_cast<DWORD>(i), &s) == ERROR_SUCCESS;
			const int64_t took = perf::ticks() - at;
			perf::most(g_worst, took);
			plan.looked(i, here, perf::ms(took), clockMs());
			have.pad[i].here = here;
			have.pad[i].state = here ? s : XINPUT_STATE{};
		}
		have.known = true;
		lk.lock();
		g.now = have;
		if (!g.run) break;
		if (clockMs() - g_asked > kAskedMs) {
			g.cv.wait(lk, [] { return !g.run || clockMs() - g_asked <= kAskedMs; });
			continue;
		}
		g.cv.wait_for(lk, std::chrono::milliseconds(have.first() >= 0 ? 4 : 100), [] { return !g.run; });
	}
}
}  // namespace

Now read() {
	const int64_t now = clockMs();
	const bool slept = now - g_asked.exchange(now) > kAskedMs;
	std::lock_guard<std::mutex> lk(g.mx);
	if (!g.run) {
		g.run = true;
		g.thread = std::thread(loop);
	} else if (slept) {
		g.cv.notify_all();
	}
	return g.now;
}

void rumble(int place, uint16_t big, uint16_t small) {
	if (place < 0 || place >= kPlaces) return;
	std::lock_guard<std::mutex> lk(g.mx);
	if (!g.run || !g.now.pad[place].here) return;
	g.knock[place].on = true;
	g.knock[place].v.wLeftMotorSpeed = big;
	g.knock[place].v.wRightMotorSpeed = small;
}

void stop() {
	{
		std::lock_guard<std::mutex> lk(g.mx);
		if (!g.run) return;
		g.run = false;
	}
	g.cv.notify_all();
	if (g.thread.joinable()) g.thread.join();
	g.now = Now{};
}

double worst() { return perf::ms(g_worst.exchange(0)); }

}  // namespace pads
}  // namespace rlcc
