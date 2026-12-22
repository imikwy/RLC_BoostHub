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
