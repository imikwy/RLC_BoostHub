// The camera of the hub's scene inside Rocket League: every part of the menu has its own place in the arena, its own
// view and light. The car never slides: at the same place only the camera moves, another place comes after a short
// blink, and when the menu starts something the car drives off with its boost and drives in at the next place. Pure
// math, for the self test.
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

/** the same place with the car turned the same way: only the camera has to move */
bool sameSpot(const Pose& a, const Pose& b);

/** where the car is on its way: units from its place along its nose (behind: negative), and what its pedals do */
struct Move {
	float along = 0, speed = 0, throttle = 0;
	bool boost = false;
};
constexpr int kLeaveMs = 950, kArriveMs = 1150, kBlinkOutMs = 170, kBlinkInMs = 320, kGoneMs = 3500;
/** full throttle and boost from standing */
Move leave(int ms);
/** in from `far` units behind the place, braking until it stands there */
Move arrive(int ms, float far);
/** how far behind its place the car can start: never in a wall */
float runUp(const Pose& p);

/** what the menu asked for, one thing after the other */
class Director {
public:
	struct Frame {
		Pose pose;
		Move move;
		float dip = 0;     // how black the picture is (0..1)
		bool cut = false;  // another place since the last frame
	};
	void start(const Pose& p);
	/** the next place; in: the car drives in there */
	void shot(const Pose& next, int64_t now, int ms, bool in);
	/** the car drives off; it comes back at the next place, or here when none is asked for */
	void go(int64_t now);
	Frame at(int64_t now);
	/** nothing moves since `ms` */
	bool still(int64_t now, int ms) const { return phase_ == Idle && flight_.done(now - ms); }

private:
	enum Phase { Idle, Leave, Gone, Out, In, Arrive };
	void land(int64_t now, bool drive);
	Flight flight_;
	Pose next_;
	Move last_;
	Phase phase_ = Idle;
	int64_t since_ = 0;
	float far_ = 0;
	bool has_ = false, drive_ = false;
};

/** the pose with anything a view cannot have cut off (the arena's walls, a camera under the floor) */
Pose safe(Pose p);

}  // namespace scene
}  // namespace rlcc
