// The camera of the hub's scene inside Rocket League: every part of the menu has its own place in the arena, its own
// view and light, and the stage (car, platform, camera) glides from one to the next. Pure math, for the self test.
#pragma once

#include <cstdint>

namespace rlcc {
namespace scene {

/** one place of the menu. Angles in degrees; carX, carY: where the car stands on the screen (-1..1 from the middle) */
struct Pose {
	float x = 600, y = -2400;        // the car's place on the pitch
	float yaw = -42, elevation = 6;  // where the camera stands, seen from the car
	float fov = 80, zoom = 1, away = 1;  // away: how many times the normal distance (a view over the whole arena)
	float carX = .24f, carY = .24f;
	float front = 35;                // the car's nose, turned away from the camera
	float tint = .3f;                // how dark the arena gets away from the car
	float ink[3] = {10, 18, 54};     // the colour of that darkness (0..255)
	float glow[3] = {89, 200, 255};  // the platform's light
	float orbit = 0, sway = 1;       // degrees per second around the car; how much the view breathes
	float ball = 0, ballX = 0, ballB = 0;  // the ball beside the car (0..1), units to the screen's right and behind
};

/** the short way between two angles, `t` of it */
float turnTo(float from, float to, float t);
/** slow start, slow end */
float ease(float t);
Pose mix(const Pose& a, const Pose& b, float t);

/** a flight from where the view is now to a new pose */
struct Flight {
	Pose from, to;
	int64_t start = 0;
	int ms = 0;
	void go(const Pose& now, const Pose& next, int64_t at, int took);
	Pose at(int64_t now) const;
	bool done(int64_t now) const { return now - start >= ms; }
};

/** the pose with anything a view cannot have cut off (the arena's walls, a camera under the floor) */
Pose safe(Pose p);

}  // namespace scene
}  // namespace rlcc
