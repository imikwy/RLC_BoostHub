// What stands in front of the platform, taken from the game's own picture. The platform is drawn over the finished
// picture (ImGui); with the depth the game kept for every pixel, each of its pixels knows whether something stands
// above the floor there (the car, whatever its shape, or the ball) and stays away from it.
//
// Where the depth is, the game does not say: while the platform shows, every "draw into this" of the graphics card's
// context is looked at (depth.cpp). Without a depth that fits the floor (another graphics setting, a card that hides
// it) the caller keeps its old way: the car's outline guessed from its hitbox.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

struct ImDrawList;
struct ImDrawCmd;

namespace rlcc {
namespace depth {

/** the floor as the camera sees it: 1 / distance is a plane over the screen. a*x + b*y + c, x and y in pixels */
struct Floor {
	bool ok = false;
	float a = 0, b = 0, c = 0;
	float eye = 0;  // the camera's height above the floor
};
/** three points of the floor on the screen, each with 1 / its distance */
struct Point {
	float x = 0, y = 0, inv = 0;
};
Floor floorOf(const Point (&p)[3], float eye);
inline float invAt(const Floor& f, float x, float y) { return f.a * x + f.b * y + f.c; }

/** how the game turns a distance into a depth: depth = zFar + zNear / distance (Windows has "near" and "far" for itself) */
struct Scale {
	bool ok = false;
	float zFar = 0, zNear = 0;
	float share = 0;  // of the samples that agree
};
struct Sample {
	float inv = 0, depth = 0;
};
/** found from floor pixels (the car, the walls and the ball are among the samples: the most that agree win) */
Scale fit(const std::vector<Sample>& s, float eye);
/** how high above the floor something at this depth is */
float heightOf(const Scale& s, float depth, float inv, float eye);

class Mask {
public:
	~Mask() { release(); }
	/** render thread, once per picture: true when the depth can be asked. w, h: the screen; `anyTexture` a texture ImGui
	 *  uses (the graphics card comes from it); floor: the pitch (what the depth is compared with); top: the platform */
	bool ready(void* anyTexture, float w, float h, const Floor& floor, const Floor& top);
	/** around what must stay behind the car */
	void begin(ImDrawList* dl);
	void end(ImDrawList* dl);
	/** something to say, once */
	std::string takeLog();
	void release();

private:
	bool shader();
	void find();
	void check(const Floor& floor);
	void next();
	void lost(float share);
	void drop();
	void bind();
	void unbind();

	void *dev_ = nullptr, *ctx_ = nullptr;             // ID3D11Device, its context
	void *ps_ = nullptr, *cb_ = nullptr;               // our pixel shader and its numbers
	void *tex_ = nullptr, *srv_ = nullptr, *back_ = nullptr;  // the game's depth, our copy as the shader reads it, one the processor can read
	void *oldPs_ = nullptr, *oldSrv_ = nullptr, *oldCb_ = nullptr;
	uint32_t tw_ = 0, th_ = 0;
	float w_ = 0, h_ = 0;
	bool looking_ = false, copying_ = false, noShader_ = false, said_ = false;
	Floor copyFloor_;
	Scale scale_, found_;
	int slot_ = -1, trying_ = 0, foundAt_ = 0, rounds_ = 0, bad_ = 0, lostTimes_ = 0;
	int64_t nextFind_ = 0, nextCheck_ = 0;
	std::string log_;
};

}  // namespace depth
}  // namespace rlcc
