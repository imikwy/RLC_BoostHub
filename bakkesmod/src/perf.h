// Where the time of a picture goes: every part of ours that runs in each frame is timed, and the log says it once in
// a while (always when the game runs badly). A user's bakkesmod.log then shows what is slow on their PC.
#pragma once

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <string>

#include <windows.h>

namespace rlcc {
namespace perf {

enum Part { Tick, Scene, Input, Camera, Canvas, Slow200, Render, Stage, Depth, Page, Pad, Lock, Parts };
constexpr const char* kNames[Parts] = {"tick", "scene", "input hook", "camera", "canvas", "5x/s", "render", "stage", "depth", "page", "controller", "waiting"};

struct Sum {
	std::atomic<int64_t> all{0}, worst{0};
	std::atomic<uint32_t> times{0};
};
inline Sum g_sum[Parts];
inline std::atomic<int64_t> g_last{0}, g_since{0}, g_worstGap{0}, g_stood{0};
inline std::atomic<uint32_t> g_pictures{0};

inline int64_t ticks() {
	LARGE_INTEGER v;
	QueryPerformanceCounter(&v);
	return v.QuadPart;
}
inline double ms(int64_t t) {
	static const double k = [] {
		LARGE_INTEGER f;
		QueryPerformanceFrequency(&f);
		return 1000.0 / static_cast<double>(f.QuadPart);
	}();
	return static_cast<double>(t) * k;
}
inline void most(std::atomic<int64_t>& a, int64_t v) {
	int64_t was = a.load(std::memory_order_relaxed);
	while (was < v && !a.compare_exchange_weak(was, v, std::memory_order_relaxed)) {
	}
}

/** times what stands in its block */
class Scope {
public:
	explicit Scope(Part p) : p_(p), at_(ticks()) {}
	~Scope() {
		const int64_t t = ticks() - at_;
		g_sum[p_].all.fetch_add(t, std::memory_order_relaxed);
		g_sum[p_].times.fetch_add(1, std::memory_order_relaxed);
		most(g_sum[p_].worst, t);
	}
	Scope(const Scope&) = delete;
	Scope& operator=(const Scope&) = delete;

private:
	Part p_;
	int64_t at_;
};

/** once per picture of the game */
inline void picture() {
	const int64_t now = ticks(), was = g_last.exchange(now);
	if (!g_since.load()) g_since = now;
	if (was) most(g_worstGap, now - was);
	if (was && ms(now - was) >= 1000.0) g_stood += now - was;  // a map loads: no pictures, but not a slow PC either
	g_pictures++;
}

struct Report {
	double fps = 0, seconds = 0;
	std::string text;
};
/** everything since the last call: pictures per second, and per part its milliseconds in one picture (and the worst call) */
inline Report take() {
	Report r;
	const int64_t now = ticks(), since = g_since.exchange(now);
	const uint32_t n = g_pictures.exchange(0);
	const double gap = ms(g_worstGap.exchange(0));
	r.seconds = since ? ms(now - since) / 1000.0 : 0;
	const double stood = ms(g_stood.exchange(0)) / 1000.0, ran = r.seconds - stood;
	r.fps = ran > 0.5 ? n / ran : 0;
	if (ran <= 0.5) r.seconds = 0;  // nothing to say about it
	char b[96];
	std::snprintf(b, sizeof b, "%.0f fps (longest wait %.0f ms), ms per picture:", r.fps, gap);
	r.text = b;
	for (int i = 0; i < Parts; i++) {
		const double all = ms(g_sum[i].all.exchange(0)), worst = ms(g_sum[i].worst.exchange(0));
		g_sum[i].times = 0;
		if (!n || all / n < .005) continue;
		std::snprintf(b, sizeof b, " %s %.2f (%.1f)", kNames[i], all / n, worst);
		r.text += b;
	}
	return r;
}

}  // namespace perf
}  // namespace rlcc
