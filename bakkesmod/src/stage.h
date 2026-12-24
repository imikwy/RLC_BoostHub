// The showroom stage without the game: where the camera goes so the car sits left of the editor, the size of the
// round platform under the car, the car's box, and the screen-space clipping that keeps the platform from being
// drawn over the car. Pure math (no SDK, no ImGui), so the self test can check it.
//
// Units are Unreal units and degrees. Unreal is left-handed: X forward, Y right, Z up; a yaw turns from +X towards
// +Y. Screen points are pixels with y pointing down.
#pragma once

#include <cstdint>
#include <vector>

#include "depth.h"

namespace rlcc {
namespace stage {

struct V2 {
	float x = 0, y = 0;
};
struct V3 {
	float x = 0, y = 0, z = 0;
};

constexpr float kPi = 3.14159265f;

// the view: the camera stands kFrontAngle degrees to the right of the car's nose (a 3/4 front view, the nose points
// to the right of the screen, towards the editor), a little above the car
constexpr float kFrontAngle = 35.f;
constexpr float kDefaultElevation = 13.f;
constexpr float kMinElevation = 2.f, kMaxElevation = 40.f;
constexpr float kMinZoom = 0.55f, kMaxZoom = 1.9f;
constexpr float kFill = 0.68f;  // share of the free width the platform takes at zoom 1

float wrapDeg(float deg);  // -> [0, 360)
float clampElevation(float deg);
float clampZoom(float zoom);
int toUnrealAngle(float deg);  // 65536 per turn, wrapped to -32768..32767

/** half extents of the car's hitbox from VehicleWrapper::GetLocalCollisionExtent (full or half size; 0 = unknown,
 *  then an Octane's) */
V3 hitboxHalf(V3 extent);
/** the platform's radius for a hitbox turning about its middle: the corners well inside the rim */
float platformRadius(V3 half);

/** NDC x (-1 left .. 1 right) of the middle of the screen part left of the panel (panelLeft: its left edge as a share
 *  of the screen width; 1 = no panel) */
float freeCenterNdc(float panelLeft);
/** radians the camera turns right so the point it looks at lands at NDC x `targetNdc` (tanHalf: tan of half the
 *  horizontal field of view) */
float framingShift(float targetNdc, float tanHalf);
/** a better tanHalf from where the looked-at point really landed (measuredNdc) while the camera was turned by
 *  `shift`: corrects for any FOV / aspect ratio rule of the game; unchanged when the measurement says nothing */
float updateTanHalf(float estimate, float shift, float measuredNdc);
/** camera distance so the platform (radius) fills kFill of the free width and the car (height) fits the screen
 *  height, times zoom. aspect = height / width of the screen */
float stageDistance(float radius, float height, float tanHalf, float aspect, float freeShare, float zoom);

/** the point at `dist` from target, in the direction yawDeg (seen from the target), elevDeg above it */
V3 orbitPoint(V3 target, float yawDeg, float elevDeg, float dist);
/** pitch (up positive) and yaw in degrees to look from `from` at `to` */
void lookAt(V3 from, V3 to, float* pitchDeg, float* yawDeg);
/** an offset given in the car's frame (x forward, y right) turned by yawDeg into the world */
V2 turn(V2 local, float yawDeg);

// the body's rings (share of the hitbox's height above its bottom, share of its half length, half width)
// (the low ring a little under the hitbox: sills and bumpers reach below it; ends a little past it: bumpers)
constexpr float kBodyLow = -0.12f, kBodyLowX = 1.0f, kBodyLowY = 0.95f, kBodyMidX = 1.03f, kBodyMidY = 0.98f, kBodyTopX = 0.62f,
                kBodyTopY = 0.74f;
/** a wheel in the car's frame (x forward, y right, from the car's origin) and its radius */
struct Wheel {
	float x = 0, y = 0, z = 0, r = 0;
};
/** wheels from the hitbox when the game gives none (an Octane's layout, scaled) */
std::vector<Wheel> defaultWheels(V3 offset, V3 half);
/** the car's shape for hiding what lies behind it on the floor, as points in the world (their convex hull on screen
 *  is the car's outline). Only what the car really covers: each wheel as a disc standing on the floor (down to its
 *  contact patch), and the body as three rounded rings (octagons) from a little above the hitbox's bottom to its
 *  top, slightly inside the hitbox (the body's corners are round, the hitbox's are not). `o` is the car's origin. */
std::vector<V3> carShape(V3 o, float yawDeg, V3 offset, V3 half, const std::vector<Wheel>& wheels, float floorZ,
                         std::vector<int>* pieces = nullptr);  // pieces: how many points each part has (wheels, body)
/** a point on a ring around c (flat, at c.z) */
V3 ringPoint(V3 c, float r, float angleDeg);

// ------------------------------------------------------------------ screen space

/** convex hull, counter-clockwise in the algebraic sense (cross(b-a, c-b) > 0); fewer than 3 points stay as they are */
std::vector<V2> convexHull(std::vector<V2> pts);
/** signed distance to a convex hull from convexHull(): < 0 inside */
float hullDistance(const std::vector<V2>& hull, V2 p);
float smoothstep(float a, float b, float x);
/** the background dim at t (0 = the clear middle around the car, 1 = the outer edge and beyond) */
float vignetteAlpha(float t, float strength);

/** a vertex with a colour (r g b a, 0..1) for the clipped meshes */
struct CV {
	V2 p;
	float c[4] = {0, 0, 0, 0};
};
using Poly = std::vector<CV>;

/** keeps the part of a convex polygon on one side of the line a->b (left: cross(b-a, p-a) >= 0); colours are
 *  interpolated along cut edges */
Poly clipHalfPlane(const Poly& in, V2 a, V2 b, bool keepLeft);
/** the parts of a convex polygon outside a convex hull, as disjoint convex polygons (the car stands in front of
 *  everything inside its outline) */
std::vector<Poly> outsideHull(const Poly& poly, const std::vector<V2>& hull);
float polyArea(const Poly& poly);  // absolute
/** the parts of a polygon outside all of the hulls (outside their union: the car is not convex, the floor shows
 *  under it between the wheels) */
std::vector<Poly> outsideHulls(const Poly& poly, const std::vector<std::vector<V2>>& hulls);

/** where the platform's rings are, as shares of its radius (inner to outer; the last one is the glow's outer edge) */
const std::vector<float>& platformRadii();
constexpr float kRimInner = 0.985f;  // the rim band: from here to 1
constexpr float kGlowOuter = 1.08f;
constexpr float kLipDepth = 9.f;  // the platform's edge, below the floor (drawn on the side facing the camera)

/** what the game thread measured for one frame, for the render thread to draw */
struct Shot {
	bool valid = false;
	int64_t at = 0;
	float cw = 0, ch = 0;  // canvas size
	V2 target;            // the point the camera looks at (the car's middle)
	V2 center;            // the platform's middle
	std::vector<V2> box;  // the car's shape (carShape), projected
	std::vector<V2> rest;  // the same where the car stands when it is not on its way: the light around it stays calm
	std::vector<int> pieces;  // its parts: point counts (each is convex: a wheel, the body)
	int segs = 0;
	std::vector<V2> rings;  // platformRadii().size() rings of `segs` points, inner first
	std::vector<V2> lip;    // `segs` points: the rim, kLipDepth lower
	std::vector<uint8_t> facing;  // per segment: its outside faces the camera
	std::vector<V2> ticks;        // 4 points per tick mark
	std::vector<uint8_t> major;   // per tick mark
	depth::Floor floor, top;      // the pitch and the platform's top as this view sees them, in canvas pixels (depth.h)
};

/** the part of a convex piece at least `near` in front of the eye (fwd: where it looks, length 1); empty: none of it */
std::vector<V3> inFront(const std::vector<V3>& piece, V3 eye, V3 fwd, float near);

}  // namespace stage
}  // namespace rlcc
