#include "stream.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

namespace rlcc {
namespace stream {

namespace {
constexpr int kMaxMove = 50;  // percent of the screen, as in the core (creator-hub/spot.js)

int clampInt(int v, int lo, int hi) { return std::max(lo, std::min(hi, v)); }

bool flag(const Json& o, const char* key, bool def) {
	const Json& v = o[key];
	return v.isBool() ? v.asBool() : def;
}
}  // namespace

bool shows(Where w, bool match, bool practice) { return match || (practice && w == Where::All); }

notices::Spot place(const Profile& p, float sw, float sh, float w, float h) {
	notices::Spot s = notices::place(p.pos, sw, sh, w, h);
	s.x = std::round(std::max(0.f, std::min(s.x + sw * p.dx / 100.f, sw - w)));
	s.y = std::round(std::max(0.f, std::min(s.y + sh * p.dy / 100.f, sh - h)));
	return s;
}

float scaleOf(const std::string& size) {
	if (size == "small") return 0.85f;
	if (size == "large") return 1.2f;
	return 1.f;
}

std::string cut(const std::string& s, size_t maxBytes) {
	if (s.size() <= maxBytes) return s;
	size_t end = maxBytes;
	// back to the start of a character (UTF-8 continuation bytes are 10xxxxxx)
	while (end > 0 && (static_cast<unsigned char>(s[end]) & 0xC0) == 0x80) end--;
	return s.substr(0, end) + "\xE2\x80\xA6";
}

bool parse(const Json& cmd, Profile* out, std::string* why) {
	if (!cmd.isObject()) {
		if (why) *why = "not an object";
		return false;
	}
	Profile p;
	p.on = flag(cmd, "on", false);
	if (!p.on) {
		*out = p;
		return true;
	}
	p.title = cut(cmd["title"].str(), 120);
	p.viewers = std::max(0, cmd["viewers"].asInt(0));
	const Json& lines = cmd["lines"];
	if (lines.isArray()) {
		const auto& all = lines.items();
		const size_t from = all.size() > static_cast<size_t>(kMaxLines) ? all.size() - kMaxLines : 0;
		for (size_t i = from; i < all.size(); i++) {
			const Json& l = all[i];
			if (!l.isObject()) continue;
			Line line;
			line.id = l["id"].asInt(0);
			line.name = cut(l["name"].str(), 40);
			line.text = cut(l["text"].str(), kTextMax);
			line.kind = cut(l["kind"].str("chat"), 20);
			if (line.text.empty()) continue;
			p.lines.push_back(line);
		}
	}
	const Json& o = cmd["overlay"];
	if (o.isObject()) {
		if (o["position"].isString() && !notices::fromName(o["position"].str(), &p.pos) && why) *why = "position \"" + o["position"].str() + "\" unknown: top-left";
		p.dx = clampInt(o["x"].asInt(0), -kMaxMove, kMaxMove);
		p.dy = clampInt(o["y"].asInt(0), -kMaxMove, kMaxMove);
		p.scale = scaleOf(o["size"].str("medium"));
		p.showViewers = flag(o, "viewers", true);
		p.showTitle = flag(o, "title", false);
		p.showChat = flag(o, "chat", true);
		p.maxLines = clampInt(o["lines"].asInt(6), 2, 10);
		p.lineSeconds = clampInt(o["seconds"].asInt(14), 5, 60);
		p.where = o["where"].str() == "matches" ? Where::Matches : Where::All;
	}
	*out = p;
	return true;
}

std::string viewersText(int n, bool german) {
	n = std::max(0, n);
	char buf[32];
	if (n >= 1000000) {
		std::snprintf(buf, sizeof buf, "%.1fM", n / 1000000.0);
	} else if (n >= 10000) {
		std::snprintf(buf, sizeof buf, "%.1fK", n / 1000.0);
	} else if (n >= 1000) {
		std::snprintf(buf, sizeof buf, "%d%c%03d", n / 1000, german ? '\'' : ',', n % 1000);
		return buf;
	} else {
		std::snprintf(buf, sizeof buf, "%d", n);
		return buf;
	}
	std::string s = buf;
	const size_t dot = s.find(".0");
	if (dot != std::string::npos && dot + 2 < s.size() && (s[dot + 2] == 'K' || s[dot + 2] == 'M')) s.erase(dot, 2);
	return s;
}

uint32_t nameColor(const std::string& name) {
	static const uint32_t kColors[8] = {0xFF7A7Au, 0xFFB35Cu, 0xF5D76Eu, 0x7EE07Eu, 0x5CD6C9u, 0x6FB3FFu, 0xB18CFFu, 0xFF8FD1u};
	uint32_t x = 0;
	for (unsigned char c : name) x = x * 31u + c;
	return kColors[x % 8u];
}

float lineAlpha(int64_t ageMs, int lifeSeconds) {
	const double life = std::max(1, lifeSeconds) * 1000.0;
	const double fade = 1500.0;
	if (ageMs < 0) return 1.f;
	if (ageMs >= life) return 0.f;
	if (ageMs <= life - fade) return 1.f;
	return static_cast<float>((life - ageMs) / fade);
}

Json scoreEvent(const Score& s, bool start) {
	Json p = Json::object();
	p.set("my", s.my);
	p.set("their", s.their);
	if (s.ot) p.set("ot", true);
	if (s.ended) p.set("ended", true);
	if (start) p.set("start", true);
	if (s.guest) p.set("guest", true);
	return p;
}

}  // namespace stream
}  // namespace rlcc
