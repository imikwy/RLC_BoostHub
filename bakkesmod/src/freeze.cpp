#include "freeze.h"

#include <windows.h>
#include <dbghelp.h>

#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <thread>

namespace rlcc {
namespace freeze {

Place g_place[Sides];
std::atomic<int64_t> g_tickAt{0};

namespace {
constexpr int kPerGame = 2;  // files per start of the game

std::thread g_thread;
std::mutex g_mx;
std::condition_variable g_cv;
bool g_stop = false;

/** ours, held by somebody for good? 1 yes, 0 no */
int held(std::recursive_mutex* m) {
	if (!m) return 0;
	for (int i = 0; i < 20; i++) {
		if (m->try_lock()) {
			m->unlock();
			return 0;
		}
		Sleep(25);
	}
	return 1;
}

void dump(const std::filesystem::path& file) {
	// part of Windows; loaded only now
	HMODULE lib = LoadLibraryExW(L"dbghelp.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
	using Write = BOOL(WINAPI*)(HANDLE, DWORD, HANDLE, MINIDUMP_TYPE, PMINIDUMP_EXCEPTION_INFORMATION, PMINIDUMP_USER_STREAM_INFORMATION, PMINIDUMP_CALLBACK_INFORMATION);
	auto write = lib ? reinterpret_cast<Write>(GetProcAddress(lib, "MiniDumpWriteDump")) : nullptr;
	if (!write) return;
	HANDLE f = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
	if (f == INVALID_HANDLE_VALUE) return;
	write(GetCurrentProcess(), GetCurrentProcessId(), f, static_cast<MINIDUMP_TYPE>(MiniDumpNormal | MiniDumpWithThreadInfo | MiniDumpWithUnloadedModules), nullptr, nullptr, nullptr);
	CloseHandle(f);
}

void put(const std::filesystem::path& file, const std::string& s, bool more) {
	std::ofstream o(file, more ? std::ios::app : std::ios::trunc);
	o << s << "\n";
}

void watch(std::filesystem::path dir, std::recursive_mutex* lock, int64_t stillMs) {
	int written = 0;
	bool still = false;
	int64_t since = 0;
	std::unique_lock<std::mutex> lk(g_mx);
	while (!g_cv.wait_for(lk, std::chrono::milliseconds(stillMs / 12), [] { return g_stop; })) {
		const int64_t at = g_tickAt.load(), now = static_cast<int64_t>(GetTickCount64());
		if (!at) continue;
		if (still && at != since) {
			still = false;
			put(dir / L"freeze.txt", "it went on after " + std::to_string((at - since) / 1000) + " s", true);
		}
		if (still || now - at < stillMs || written >= kPerGame) continue;
		still = true;
		since = at;
		written++;
		const char* game = g_place[Game].part.load();
		const char* draw = g_place[Draw].part.load();
		char detail[sizeof g_place[Game].detail];
		std::memcpy(detail, g_place[Game].detail, sizeof detail);
		detail[sizeof detail - 1] = 0;
		put(dir / L"freeze.txt", text((now - at) / 1000.0, game, detail, draw, held(lock)) + ", threads " + std::to_string(g_place[Game].thread.load()) + " and " +
		                             std::to_string(g_place[Draw].thread.load()), false);  // first: the picture of the threads may fail
		dump(dir / L"freeze.dmp");
	}
}
}  // namespace

Step::Step(Side s, const char* part, const char* detail) : side_(s), was_(g_place[s].part.load(std::memory_order_relaxed)) {
	Place& p = g_place[s];
	p.thread.store(GetCurrentThreadId(), std::memory_order_relaxed);
	if (detail) std::snprintf(p.detail, sizeof p.detail, "%s", detail);
	p.part.store(part, std::memory_order_release);
}
Step::~Step() { g_place[side_].part.store(was_, std::memory_order_release); }

void tick() { g_tickAt.store(static_cast<int64_t>(GetTickCount64()), std::memory_order_relaxed); }

std::string text(double seconds, const char* game, const char* gameDetail, const char* draw, int lockHeld) {
	char b[320];
	std::snprintf(b, sizeof b, "Rocket League has stood still for %.0f s: the game in %s%s%s, drawing in %s, our lock %s", seconds, game ? game : "its own code",
	              gameDetail && *gameDetail ? ", last command " : "", gameDetail && *gameDetail ? gameDetail : "", draw ? draw : "its own code", lockHeld ? "held" : "free");
	return b;
}

void start(const std::filesystem::path& dir, std::recursive_mutex* lock, int64_t stillMs) {
	stop();
	g_stop = false;
	g_tickAt = 0;
	g_thread = std::thread(watch, dir, lock, stillMs);
}

void stop() {
	{
		std::lock_guard<std::mutex> lk(g_mx);
		g_stop = true;
	}
	g_cv.notify_all();
	if (g_thread.joinable()) g_thread.join();
}

}  // namespace freeze
}  // namespace rlcc
