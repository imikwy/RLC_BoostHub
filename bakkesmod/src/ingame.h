// The hub inside Rocket League: BoostHub's window is drawn by the hub without a window of its own ("off-screen"),
// comes here picture by picture, and is drawn over the game. Mouse, keys and controller go back to the hub.
//
// Two named pipes, both opened by the hub (core/boot/ingame.js), so nothing leaves the PC:
//   \\.\pipe\boosthub-ingame-view    hub -> game   what changed on the page: a FrameHead, then the pixels (BGRA)
//                                                 or (kTexture) the whole page as a texture on the graphics card: a
//                                                 FrameHead, then its handle in the hub (8 bytes). The pixels never
//                                                 leave the graphics card; the hub gets it back with {"t":"done"}
//   \\.\pipe\boosthub-ingame-input   game -> hub   one JSON line per event
#pragma once

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace rlcc {
namespace ingame {

constexpr uint32_t kMagic = 0x47494842;  // "BHIG"
constexpr uint32_t kCommand = 0x43494842;  // "BHIC": the same head, then `x` bytes of JSON (camera, car)
constexpr uint32_t kTexture = 0x54494842;  // "BHIT": the page as a shared texture
constexpr uint32_t kProbe = 0x50494842;    // "BHIP": can this game open the hub's textures? The answer: {"t":"share","ok":...}
constexpr uint32_t kMaxCommand = 16384;
constexpr uint32_t kMaxSide = 4096;

#pragma pack(push, 1)
struct FrameHead {
	uint32_t magic, x, y, w, h, pageW, pageH, seq;
	double sentAt;  // ms since 1970, the hub's clock
};
#pragma pack(pop)

/** a head that fits its page (the pipe's other end is never trusted with our memory) */
bool validHead(const FrameHead& f);

struct Stats {
	uint32_t frames = 0;    // pictures received
	uint32_t uploads = 0;   // pictures put on the graphics card
	double bytes = 0;
	double lateMs = 0, worstMs = 0;  // from the hub's paint until here
	double uploadMs = 0;    // the render thread's time for all uploads
	int64_t since = 0;
};

class View {
public:
	/** the texture is left to the game: the picture on the screen right now may still use it */
	~View() { stop(); }
	void start();
	void stop();
	bool running() const { return run_; }
	bool connected() const { return connected_; }

	/** render thread: put what changed on the graphics card; the page as an ImGui texture, null while there is none.
	 *  `anyTexture` is a texture ImGui already uses (its font): the device comes from it */
	void* texture(void* anyTexture);
	/** a line for the hub (queued, never waits) */
	void send(std::string line);
	/** render thread, in ImGui's drawing: the page's colours are multiplied by their alpha already (Chromium), so they are
	 *  put over the game as they are; off: ImGui's own way again */
	void blend(bool on);
	Stats takeStats();
	/** what the menu asked of the scene since the last call (JSON) */
	std::vector<std::string> takeCommands();

private:
	void readLoop();
	void writeLoop();
	void releaseTexture();
	/** a picture on the hub's graphics card, on its way to the game's */
	struct Shared {
		void* handle = nullptr;  // ours (duplicated)
		uint32_t seq = 0, w = 0, h = 0;
		bool probe = false;
	};
	void drop(Shared& s);
	bool takeShared(void* pipe, const FrameHead& f, uint64_t handle);
	/** the shared picture into our own texture; false: the graphics card is not through with it, once more later */
	bool copyShared(void* device, const Shared& s, std::string* why);
	bool ownTexture(void* device, uint32_t w, uint32_t h);

	std::atomic<bool> run_{false}, connected_{false};
	std::thread reader_, writer_;
	std::atomic<void*> viewPipe_{nullptr}, inputPipe_{nullptr};

	std::mutex mx_;  // the page and what of it changed
	std::vector<uint8_t> page_;
	uint32_t w_ = 0, h_ = 0;
	uint32_t dx0_ = 0, dy0_ = 0, dx1_ = 0, dy1_ = 0;  // changed since the last upload (empty: dx1_ == 0)
	Stats stats_;
	std::vector<std::string> commands_;

	std::mutex outMx_;
	std::condition_variable outCv_;
	std::deque<std::string> out_;

	void* tex_ = nullptr;  // ID3D11Texture2D, render thread
	void* srv_ = nullptr;  // ID3D11ShaderResourceView
	uint32_t texW_ = 0, texH_ = 0;
	Shared shared_;  // the newest one that is not drawn yet (under mx_)
	void* hub_ = nullptr;  // the hub's process, to take a handle over (reader thread)
	void *blend_ = nullptr, *oldBlend_ = nullptr;  // ID3D11BlendState, render thread
	bool blending_ = false;
	std::atomic<bool> old_{false};  // what the texture shows is from before the last stop()
	float oldFactor_[4] = {};
	uint32_t oldMask_ = 0;
};

}  // namespace ingame
}  // namespace rlcc
