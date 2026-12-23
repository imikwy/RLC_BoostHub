#include "stage.h"

#include <algorithm>
#include <cmath>

namespace rlcc {
namespace stage {

namespace {
constexpr float kDeg = kPi / 180.f;
float clampf(float v, float lo, float hi) { return std::max(lo, std::min(hi, v)); }
float cross(V2 a, V2 b, V2 p) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }
float segDistance(V2 a, V2 b, V2 p) {
	float dx = b.x - a.x, dy = b.y - a.y;
	float len2 = dx * dx + dy * dy;
	float t = len2 > 0 ? clampf(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0.f, 1.f) : 0.f;
	float qx = a.x + dx * t - p.x, qy = a.y + dy * t - p.y;
	return std::sqrt(qx * qx + qy * qy);
}
}  // namespace

float wrapDeg(float deg) {
	float d = std::fmod(deg, 360.f);
	if (d < 0) d += 360.f;
	return d >= 360.f ? 0.f : d;
}

float clampElevation(float deg) { return clampf(deg, kMinElevation, kMaxElevation); }
float clampZoom(float zoom) { return clampf(zoom, kMinZoom, kMaxZoom); }

int toUnrealAngle(float deg) {
	long a = std::lround(static_cast<double>(deg) * 65536.0 / 360.0);
	a = ((a % 65536) + 65536) % 65536;
	if (a >= 32768) a -= 65536;
	return static_cast<int>(a);
}

V3 hitboxHalf(V3 e) {
	e.x = std::fabs(e.x), e.y = std::fabs(e.y), e.z = std::fabs(e.z);
	if (e.x < 1.f || e.y < 1.f || e.z < 1.f) return {59.f, 42.1f, 18.1f};  // unknown: an Octane
	// the game's extent is the full size (an Octane is about 118 long); a half size is never longer than ~70
	if (e.x > 90.f) e = {e.x * 0.5f, e.y * 0.5f, e.z * 0.5f};
	return {clampf(e.x, 40.f, 80.f), clampf(e.y, 25.f, 55.f), clampf(e.z, 10.f, 40.f)};
}

float platformRadius(V3 half) { return clampf(1.2f * std::hypot(half.x, half.y + 2.f) + 6.f, 70.f, 160.f); }

float freeCenterNdc(float panelLeft) { return clampf(panelLeft, 0.2f, 1.f) - 1.f; }

float framingShift(float targetNdc, float tanHalf) { return std::atan(-targetNdc * clampf(tanHalf, 0.15f, 4.f)); }

float updateTanHalf(float estimate, float shift, float measuredNdc) {
	// pinhole: the point sits -shift off the view's middle, so measured = tan(-shift) / tanHalf
	if (std::fabs(shift) < 0.02f || std::fabs(measuredNdc) < 0.03f || std::fabs(measuredNdc) > 1.5f) return estimate;
	if (measuredNdc * shift >= 0) return estimate;  // on the wrong side: the measurement is from another frame
	float raw = -std::tan(shift) / measuredNdc;
	if (!(raw > 0.15f && raw < 4.f)) return estimate;
	return estimate + (raw - estimate) * 0.25f;
}

float stageDistance(float radius, float height, float tanHalf, float aspect, float freeShare, float zoom) {
	tanHalf = clampf(tanHalf, 0.15f, 4.f);
	freeShare = clampf(freeShare, 0.2f, 1.f);
	aspect = clampf(aspect, 0.2f, 2.f);
	float dW = radius / (tanHalf * kFill * freeShare);
	float dV = (height * 0.5f + radius * 0.3f) / (tanHalf * aspect * 0.62f);
	return clampf(std::max(dW, dV) * clampZoom(zoom), 120.f, 2500.f);
}

V3 orbitPoint(V3 t, float yawDeg, float elevDeg, float dist) {
	float y = yawDeg * kDeg, e = elevDeg * kDeg;
	return {t.x + dist * std::cos(e) * std::cos(y), t.y + dist * std::cos(e) * std::sin(y), t.z + dist * std::sin(e)};
}

void lookAt(V3 from, V3 to, float* pitchDeg, float* yawDeg) {
	float dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
	if (yawDeg) *yawDeg = std::atan2(dy, dx) / kDeg;
	if (pitchDeg) *pitchDeg = std::atan2(dz, std::hypot(dx, dy)) / kDeg;
}

V2 turn(V2 l, float yawDeg) {
	float c = std::cos(yawDeg * kDeg), s = std::sin(yawDeg * kDeg);
	return {l.x * c - l.y * s, l.x * s + l.y * c};
}

std::vector<Wheel> defaultWheels(V3 off, V3 h) {
	// Octane: hubs 51.25 / -33.75 forward, 25.9 / 29.5 out, radius 12.5 / 15 (hitbox half 59.0 x 42.1)
	float fx = off.x + h.x * 0.63f, rx = off.x - h.x * 0.8f, fy = h.y * 0.62f, ry = h.y * 0.7f;
	float fr = h.z * 0.69f, rr = h.z * 0.83f;
	return {{fx, fy, 0, fr}, {fx, -fy, 0, fr}, {rx, ry, 0, rr}, {rx, -ry, 0, rr}};
}

std::vector<V3> carShape(V3 o, float yawDeg, V3 off, V3 half, const std::vector<Wheel>& wheels, float floorZ, std::vector<int>* pieces) {
	if (pieces) pieces->clear();
	std::vector<V3> out;
	auto put = [&](float lx, float ly, float z) {
		V2 w = turn({lx, ly}, yawDeg);
		out.push_back({o.x + w.x, o.y + w.y, z});
	};
	// the wheels: discs standing on the floor, on their outer side
	for (const Wheel& w : wheels) {
		if (w.r <= 1.f) continue;
		float side = w.y >= 0 ? 1.f : -1.f;
		float y = w.y + side * w.r * 0.3f;
		float cz = floorZ + w.r;
		for (int k = 0; k < 12; k++) {
			float a = k * 30.f * kDeg;
			put(w.x + std::cos(a) * w.r, y, cz + std::sin(a) * w.r);
		}
		if (pieces) pieces->push_back(12);
	}
	// the body: rounded rings about the hitbox, from a little under its bottom (never down to the floor: the floor
	// shows under the car) to its top
	const float bottom = std::max(floorZ, o.z + off.z - half.z), top = o.z + off.z + half.z;
	const float rings[3][3] = {{std::max(floorZ + 8.f, bottom + (top - bottom) * kBodyLow), kBodyLowX, kBodyLowY},
	                           {bottom + (top - bottom) * 0.45f, kBodyMidX, kBodyMidY},
	                           {top, kBodyTopX, kBodyTopY}};
	for (auto& r : rings) {
		float ax = half.x * r[1], ay = half.y * r[2];
		const float pts[8][2] = {{ax, ay * 0.6f}, {ax * 0.8f, ay}, {-ax * 0.85f, ay}, {-ax, ay * 0.65f},
		                         {-ax, -ay * 0.65f}, {-ax * 0.85f, -ay}, {ax * 0.8f, -ay}, {ax, -ay * 0.6f}};
		for (auto& p : pts) put(off.x + p[0], off.y + p[1], r[0]);
	}
	if (pieces) pieces->push_back(24);
	return out;
}

V3 ringPoint(V3 c, float r, float angleDeg) {
	return {c.x + r * std::cos(angleDeg * kDeg), c.y + r * std::sin(angleDeg * kDeg), c.z};
}

// ------------------------------------------------------------------ screen space

std::vector<V2> convexHull(std::vector<V2> p) {
	std::sort(p.begin(), p.end(), [](V2 a, V2 b) { return a.x < b.x || (a.x == b.x && a.y < b.y); });
	p.erase(std::unique(p.begin(), p.end(), [](V2 a, V2 b) { return a.x == b.x && a.y == b.y; }), p.end());
	if (p.size() < 3) return p;
	std::vector<V2> h(p.size() * 2);
	size_t k = 0;
	for (size_t i = 0; i < p.size(); i++) {
		while (k >= 2 && cross(h[k - 2], h[k - 1], p[i]) <= 0) k--;
		h[k++] = p[i];
	}
	for (size_t i = p.size() - 1, t = k + 1; i > 0; i--) {
		while (k >= t && cross(h[k - 2], h[k - 1], p[i - 1]) <= 0) k--;
		h[k++] = p[i - 1];
	}
	h.resize(k - 1);
	return h;
}

float hullDistance(const std::vector<V2>& hull, V2 p) {
	size_t n = hull.size();
	if (n < 3) return 1e9f;
	bool inside = true;
	float d = 1e9f;
	for (size_t i = 0; i < n; i++) {
		V2 a = hull[i], b = hull[(i + 1) % n];
		if (cross(a, b, p) < 0) inside = false;
		d = std::min(d, segDistance(a, b, p));
	}
	return inside ? -d : d;
}

float smoothstep(float a, float b, float x) {
	if (b == a) return x < a ? 0.f : 1.f;
	float t = clampf((x - a) / (b - a), 0.f, 1.f);
	return t * t * (3.f - 2.f * t);
}

float vignetteAlpha(float t, float strength) { return clampf(strength, 0.f, 1.f) * smoothstep(0.f, 1.f, t); }

Poly clipHalfPlane(const Poly& in, V2 a, V2 b, bool keepLeft) {
	Poly out;
	size_t n = in.size();
	if (n == 0) return out;
	auto side = [&](V2 p) {
		float s = cross(a, b, p);
		return keepLeft ? s : -s;
	};
	auto mix = [](const CV& u, const CV& v, float t) {
		CV r;
		r.p = {u.p.x + (v.p.x - u.p.x) * t, u.p.y + (v.p.y - u.p.y) * t};
		for (int k = 0; k < 4; k++) r.c[k] = u.c[k] + (v.c[k] - u.c[k]) * t;
		return r;
	};
	for (size_t i = 0; i < n; i++) {
		const CV& cur = in[i];
		const CV& prev = in[(i + n - 1) % n];
		float sc = side(cur.p), sp = side(prev.p);
		if (sc >= 0) {
			if (sp < 0) out.push_back(mix(prev, cur, sp / (sp - sc)));
			out.push_back(cur);
		} else if (sp >= 0) {
			out.push_back(mix(prev, cur, sp / (sp - sc)));
		}
	}
	return out;
}

std::vector<Poly> outsideHulls(const Poly& poly, const std::vector<std::vector<V2>>& hulls) {
	std::vector<Poly> now{poly}, next;
	for (const auto& hull : hulls) {
		if (hull.size() < 3) continue;
		float hx0 = 1e30f, hy0 = 1e30f, hx1 = -1e30f, hy1 = -1e30f;
		for (V2 p : hull) hx0 = std::min(hx0, p.x), hy0 = std::min(hy0, p.y), hx1 = std::max(hx1, p.x), hy1 = std::max(hy1, p.y);
		next.clear();
		for (const Poly& piece : now) {
			float x0 = 1e30f, y0 = 1e30f, x1 = -1e30f, y1 = -1e30f;
			for (const CV& v : piece) x0 = std::min(x0, v.p.x), y0 = std::min(y0, v.p.y), x1 = std::max(x1, v.p.x), y1 = std::max(y1, v.p.y);
			if (x1 < hx0 || x0 > hx1 || y1 < hy0 || y0 > hy1) {
				next.push_back(piece);  // nowhere near this part
				continue;
			}
			for (Poly& rest : outsideHull(piece, hull)) next.push_back(std::move(rest));
		}
		now.swap(next);
		if (now.empty()) break;
	}
	return now;
}

float polyArea(const Poly& poly) {
	double a = 0;
	for (size_t i = 0, n = poly.size(); i < n; i++) {
		const V2& p = poly[i].p;
		const V2& q = poly[(i + 1) % n].p;
		a += static_cast<double>(p.x) * q.y - static_cast<double>(q.x) * p.y;
	}
	return static_cast<float>(std::fabs(a) * 0.5);
}

std::vector<Poly> outsideHull(const Poly& poly, const std::vector<V2>& hull) {
	std::vector<Poly> out;
	size_t n = hull.size();
	if (n < 3 || poly.size() < 3) {
		if (poly.size() >= 3) out.push_back(poly);
		return out;
	}
	// quick answers: no overlap of the bounding boxes, or every corner clearly outside one edge
	float hx0 = 1e9f, hy0 = 1e9f, hx1 = -1e9f, hy1 = -1e9f, px0 = 1e9f, py0 = 1e9f, px1 = -1e9f, py1 = -1e9f;
	for (auto& h : hull) hx0 = std::min(hx0, h.x), hy0 = std::min(hy0, h.y), hx1 = std::max(hx1, h.x), hy1 = std::max(hy1, h.y);
	for (auto& v : poly) px0 = std::min(px0, v.p.x), py0 = std::min(py0, v.p.y), px1 = std::max(px1, v.p.x), py1 = std::max(py1, v.p.y);
	if (px1 <= hx0 || px0 >= hx1 || py1 <= hy0 || py0 >= hy1) {
		out.push_back(poly);
		return out;
	}
	for (size_t i = 0; i < n; i++) {
		bool allOut = true;
		for (auto& v : poly)
			if (cross(hull[i], hull[(i + 1) % n], v.p) > 0) {
				allOut = false;
				break;
			}
		if (allOut) {
			out.push_back(poly);
			return out;
		}
	}
	// outside the hull = the union of (outside edge i, inside every edge before i): disjoint pieces
	for (size_t i = 0; i < n; i++) {
		Poly piece = clipHalfPlane(poly, hull[i], hull[(i + 1) % n], false);
		for (size_t j = 0; j < i && piece.size() >= 3; j++) piece = clipHalfPlane(piece, hull[j], hull[(j + 1) % n], true);
		if (piece.size() >= 3 && polyArea(piece) > 1e-3f) out.push_back(std::move(piece));
	}
	return out;
}

const std::vector<float>& platformRadii() {
	static const std::vector<float> r = {0.14f, 0.28f, 0.42f, 0.55f, 0.66f, 0.715f, 0.725f, 0.79f, 0.86f, 0.93f, kRimInner, 1.f, kGlowOuter};
	return r;
}

std::vector<V3> inFront(const std::vector<V3>& piece, V3 eye, V3 fwd, float near) {
	std::vector<V3> in, out;
	auto depth = [&](const V3& p) { return (p.x - eye.x) * fwd.x + (p.y - eye.y) * fwd.y + (p.z - eye.z) * fwd.z - near; };
	for (const V3& p : piece) (depth(p) >= 0.f ? in : out).push_back(p);
	if (in.empty() || out.empty()) return in;
	std::vector<V3> cut = in;
	for (const V3& a : in)
		for (const V3& b : out) {
			const float t = depth(a) / (depth(a) - depth(b));
			cut.push_back({a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t});
		}
	return cut;
}

}  // namespace stage
}  // namespace rlcc
