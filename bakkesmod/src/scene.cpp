#include "scene.h"

#include <algorithm>
#include <cmath>

namespace rlcc {
namespace scene {

namespace {
float lerp(float a, float b, float t) { return a + (b - a) * t; }
float clamp(float v, float lo, float hi) { return std::isfinite(v) ? std::max(lo, std::min(hi, v)) : lo; }
}  // namespace

float turnTo(float from, float to, float t) {
	float d = std::fmod(to - from, 360.f);
	if (d > 180.f) d -= 360.f;
	if (d < -180.f) d += 360.f;
	return from + d * t;
}

float ease(float t) {
	t = clamp(t, 0.f, 1.f);
	return t < .5f ? 4.f * t * t * t : 1.f - std::pow(-2.f * t + 2.f, 3.f) / 2.f;
}

Pose mix(const Pose& a, const Pose& b, float t) {
	if (t >= 1.f) return b;
	Pose p;
	p.x = lerp(a.x, b.x, t), p.y = lerp(a.y, b.y, t);
	p.yaw = turnTo(a.yaw, b.yaw, t), p.elevation = lerp(a.elevation, b.elevation, t);
	p.fov = lerp(a.fov, b.fov, t), p.zoom = lerp(a.zoom, b.zoom, t), p.away = lerp(a.away, b.away, t);
	p.carX = lerp(a.carX, b.carX, t), p.carY = lerp(a.carY, b.carY, t);
	p.front = turnTo(a.front, b.front, t), p.tint = lerp(a.tint, b.tint, t);
	for (int i = 0; i < 3; i++) p.ink[i] = lerp(a.ink[i], b.ink[i], t), p.glow[i] = lerp(a.glow[i], b.glow[i], t);
	p.orbit = lerp(a.orbit, b.orbit, t), p.sway = lerp(a.sway, b.sway, t);
	p.ball = lerp(a.ball, b.ball, t), p.ballX = lerp(a.ballX, b.ballX, t), p.ballB = lerp(a.ballB, b.ballB, t);
	return p;
}

void Flight::go(const Pose& now, const Pose& next, int64_t at, int took) {
	from = now;
	to = safe(next);
	start = at;
	ms = std::max(0, std::min(6000, took));
}

Pose Flight::at(int64_t now) const { return ms <= 0 ? to : mix(from, to, ease(static_cast<float>(now - start) / static_cast<float>(ms))); }

bool sameSpot(const Pose& a, const Pose& b) {
	return std::fabs(a.x - b.x) < 1.f && std::fabs(a.y - b.y) < 1.f && std::fabs(turnTo(0.f, a.yaw + a.front - b.yaw - b.front, 1.f)) < 1.f;
}

Move leave(int ms) {
	const float t = clamp(static_cast<float>(ms), 0.f, 4000.f) / 1000.f;
	return {.5f * 2300.f * t * t, std::min(2300.f, 2300.f * t), 1.f, ms > 60};
}

Move arrive(int ms, float far) {
	const float T = kArriveMs / 1000.f, u = clamp(static_cast<float>(ms) / kArriveMs, 0.f, 1.f);
	const float left = (1.f - u) * (1.f - u);
	return {-far * left, 2.f * far * (1.f - u) / T, u < .3f ? 1.f : u < 1.f ? -1.f : 0.f, u < .3f};
}

float runUp(const Pose& p) {
	const float a = (90.f + p.yaw + p.front) * 3.14159265f / 180.f, cx = std::cos(a), cy = std::sin(a);
	float far = std::cos(p.front * 3.14159265f / 180.f) < 0.f ? 480.f : 800.f;  // seen from behind it comes past the camera: sooner
	// the walls stand at 4096 and 5120, their curve begins earlier
	if (std::fabs(cx) > .01f) far = std::min(far, ((cx > 0 ? p.x + 3600.f : 3600.f - p.x) / std::fabs(cx)));
	if (std::fabs(cy) > .01f) far = std::min(far, ((cy > 0 ? p.y + 4650.f : 4650.f - p.y) / std::fabs(cy)));
	return std::max(0.f, far);
}

void Director::start(const Pose& p) {
	flight_.go(p, p, 0, 0);
	phase_ = Idle;
	has_ = false;
	last_ = Move{};
}

void Director::shot(const Pose& pose, int64_t now, int ms, bool in) {
	const Pose next = safe(pose);
	if (has_) {
		drive_ = in || (drive_ && (phase_ == Leave || sameSpot(next_, next)));
		next_ = next;
	} else if (phase_ == Leave || phase_ == Gone) {
		next_ = next, has_ = true, drive_ = true;
		if (phase_ == Gone) phase_ = Out, since_ = now;
	} else if (!in && sameSpot(flight_.to, next)) {
		flight_.go(flight_.at(now), next, now, ms);
	} else {
		next_ = next, has_ = true, drive_ = in;
		phase_ = Out, since_ = now;
	}
}

void Director::go(int64_t now) {
	if (phase_ != Idle && phase_ != In) return;
	phase_ = Leave;
	since_ = now;
}

void Director::land(int64_t now, bool drive) {
	const Pose p = has_ ? next_ : flight_.to;
	flight_.go(p, p, now, 0);
	has_ = false;
	far_ = runUp(p);
	phase_ = drive ? Arrive : In;
	since_ = now;
}

Director::Frame Director::at(int64_t now) {
	Frame f;
	int t = static_cast<int>(std::max<int64_t>(0, std::min<int64_t>(100000, now - since_)));
	if ((phase_ == Leave && t >= kLeaveMs && has_) || (phase_ == Out && t >= kBlinkOutMs) || (phase_ == Gone && t >= kGoneMs)) {
		if (phase_ == Gone && !has_) {
			phase_ = Out, since_ = now, t = 0, drive_ = true;  // nothing came of it: back, after the same blink
		} else {
			land(now, drive_);
			f.cut = true;
			t = 0;
		}
	} else if (phase_ == Leave && t >= kLeaveMs) {
		phase_ = Gone, since_ = now, t = 0;
		last_ = leave(kLeaveMs);
		last_.speed = 0, last_.throttle = 0, last_.boost = false;
	}
	if ((phase_ == In && t >= kBlinkInMs) || (phase_ == Arrive && t >= kArriveMs)) phase_ = Idle, last_ = Move{};
	f.pose = flight_.at(now);
	if (phase_ == Leave) {
		last_ = f.move = leave(t);
		if (has_) f.dip = clamp(1.f - static_cast<float>(kLeaveMs - t) / kBlinkOutMs, 0.f, 1.f);
	} else if (phase_ == Arrive) {
		last_ = f.move = arrive(t, far_);
		f.dip = clamp(1.f - static_cast<float>(t) / kBlinkInMs, 0.f, 1.f);
		f.pose.ball *= 1.f - (1.f - static_cast<float>(t) / kArriveMs) * (1.f - static_cast<float>(t) / kArriveMs);
	} else if (phase_ == Out) {
		// on its way when the next place was asked for: it keeps rolling into the dark
		f.move = last_;
		f.move.along += last_.speed * static_cast<float>(t) / 1000.f;
		f.dip = clamp(static_cast<float>(t) / kBlinkOutMs, 0.f, 1.f);
	} else if (phase_ == Gone) {
		f.move = last_;
	} else if (phase_ == In) {
		last_ = Move{};
		f.dip = clamp(1.f - static_cast<float>(t) / kBlinkInMs, 0.f, 1.f);
	}
	return f;
}

Pose safe(Pose p) {
	p.x = clamp(p.x, -3300.f, 3300.f), p.y = clamp(p.y, -4300.f, 4300.f);
	p.yaw = clamp(p.yaw, -720.f, 720.f), p.front = clamp(p.front, -720.f, 720.f);
	p.elevation = clamp(p.elevation, 2.f, 40.f);
	p.fov = clamp(p.fov, 30.f, 100.f), p.zoom = clamp(p.zoom, .55f, 1.9f), p.away = clamp(p.away, 1.f, 5.f);
	p.carX = clamp(p.carX, -.9f, .9f), p.carY = clamp(p.carY, -.9f, .9f), p.tint = clamp(p.tint, 0.f, .92f);
	for (int i = 0; i < 3; i++) p.ink[i] = clamp(p.ink[i], 0.f, 255.f), p.glow[i] = clamp(p.glow[i], 0.f, 255.f);
	p.orbit = clamp(p.orbit, -30.f, 30.f), p.sway = clamp(p.sway, 0.f, 4.f);
	p.ball = clamp(p.ball, 0.f, 1.f), p.ballX = clamp(p.ballX, -1500.f, 1500.f), p.ballB = clamp(p.ballB, -1500.f, 1500.f);
	return p;
}

}  // namespace scene
}  // namespace rlcc
