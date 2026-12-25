#include "titlefx.h"

#include <algorithm>
#include <cctype>
#include <cmath>

namespace rlcc {
namespace titlefx {

namespace {

constexpr float kPi = 3.14159265f;

uint32_t hexColor(const std::string& s, uint32_t def) {
	std::string h = s;
	if (!h.empty() && h[0] == '#') h = h.substr(1);
	if (h.size() != 6) return def;
	uint32_t v = 0;
	for (char c : h) {
		v <<= 4;
		if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
		else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(c - 'a' + 10);
		else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(c - 'A' + 10);
		else return def;
	}
	return v;
}

/** a mix of two colours, f 0..1 */
uint32_t mix(uint32_t a, uint32_t b, float f) {
	f = std::max(0.f, std::min(1.f, f));
	auto ch = [&](int sh) {
		const float x = static_cast<float>((a >> sh) & 255), y = static_cast<float>((b >> sh) & 255);
		return static_cast<uint32_t>(std::lround(x + (y - x) * f)) << sh;
	};
	return ch(16) | ch(8) | ch(0);
}

uint32_t hsv(float h, float s, float v) {
	h = h - std::floor(h);
	const float c = v * s, x = c * (1.f - std::fabs(std::fmod(h * 6.f, 2.f) - 1.f)), m = v - c;
	float r = 0, g = 0, b = 0;
	const int i = static_cast<int>(h * 6.f) % 6;
	if (i == 0) r = c, g = x;
	else if (i == 1) r = x, g = c;
	else if (i == 2) g = c, b = x;
	else if (i == 3) g = x, b = c;
	else if (i == 4) r = x, b = c;
	else r = c, b = x;
	auto to = [&](float f) { return static_cast<uint32_t>(std::lround((f + m) * 255.f)); };
	return (to(r) << 16) | (to(g) << 8) | to(b);
}

/** a small hash: the same moment and seed give the same "random" number 0..1 */
float noise(uint32_t a, uint32_t b) {
	uint32_t x = a * 0x9E3779B1u ^ (b + 0x7F4A7C15u);
	x ^= x >> 15, x *= 0x2C1B3C6Du, x ^= x >> 12, x *= 0x297A2D39u, x ^= x >> 15;
	return (x & 0xFFFFFF) / static_cast<float>(0x1000000);
}

/** a letter swapped for one that looks broken (ASCII only: the game's title font has those for sure) */
char glitchOf(char c, float r) {
	static const char look[] = "4 3 1 0 5 7 # / _ \\ | X Z";
	switch (std::toupper(static_cast<unsigned char>(c))) {
	case 'A': return r < 0.5f ? '4' : '@';
	case 'E': return '3';
	case 'I': return r < 0.5f ? '1' : '|';
	case 'O': return '0';
	case 'S': return r < 0.5f ? '5' : '$';
	case 'T': return '7';
	case 'B': return '8';
	case ' ': return r < 0.3f ? '_' : ' ';
	default: break;
	}
	const char pool[] = "#/\\|X%";
	(void)look;
	return r < 0.35f ? pool[static_cast<int>(r * 100) % 6] : c;
}

}  // namespace

Effect effectOf(const std::string& n) {
	if (n == "pulse") return Effect::Pulse;
	if (n == "fire") return Effect::Fire;
	if (n == "frost") return Effect::Frost;
	if (n == "electric") return Effect::Electric;
	if (n == "glitch") return Effect::Glitch;
	if (n == "void") return Effect::Void;
	if (n == "eternal") return Effect::Eternal;
	if (n == "rainbow") return Effect::Rainbow;
	if (n == "typewriter") return Effect::Typewriter;
	return Effect::None;
}

const char* effectName(Effect e) {
	switch (e) {
	case Effect::Pulse: return "pulse";
	case Effect::Fire: return "fire";
	case Effect::Frost: return "frost";
	case Effect::Electric: return "electric";
	case Effect::Glitch: return "glitch";
	case Effect::Void: return "void";
	case Effect::Eternal: return "eternal";
	case Effect::Rainbow: return "rainbow";
	case Effect::Typewriter: return "typewriter";
	default: return "none";
	}
}

std::vector<Wear> parse(const Json& cmd) {
	std::vector<Wear> out;
	if (!cmd.isObject() || !cmd["on"].asBool(true)) return out;
	const Json& list = cmd["list"];
	for (size_t i = 0; i < list.size() && out.size() < 16; i++) {
		const Json& x = list[i];
		Wear w;
		w.key = x["key"].str("");
		w.text = x["text"].str("").substr(0, 60);
		const std::string fx = x["fx"].str("");
		w.fx = effectOf(fx);
		w.color = hexColor(x["color"].str(""), 0xffffff);
		w.glow = hexColor(x["glow"].str(""), 0);
		// "hold": no effect, the title only held in place (Rocket League puts its own back, e.g. with the scoreboard)
		if (w.key.empty() || w.text.empty() || (w.fx == Effect::None && fx != "hold")) continue;
		if (w.key != "@you") w.key = keyOf(w.key);
		out.push_back(w);
	}
	return out;
}

Frame frame(const Wear& w, int64_t ms, uint32_t seed) {
	Frame f;
	f.text = w.text;
	f.color = w.color;
	f.glow = w.glow;
	const float t = static_cast<float>((ms + static_cast<int64_t>(seed % 9973) * 37) % 600000) / 1000.f;  // seconds
	const float wave = 0.5f + 0.5f * std::sin(t * 2.f * kPi / 1.6f);
	switch (w.fx) {
	case Effect::Pulse:
		// the title's own colour breathes towards white, its glow with it
		f.color = mix(w.color, 0xffffff, wave * 0.55f);
		f.glow = mix(w.glow ? w.glow : w.color, 0x000000, 1.f - wave);
		break;
	case Effect::Fire: {
		// red, orange, yellow; a flicker on top
		const float flick = noise(static_cast<uint32_t>(ms / 70), seed);
		const float h = 0.02f + 0.1f * (0.5f + 0.5f * std::sin(t * 2.f * kPi / 0.9f)) + 0.03f * flick;
		f.color = hsv(h, 0.95f, 1.f);
		f.glow = hsv(0.03f, 1.f, 0.55f + 0.45f * flick);
		break;
	}
	case Effect::Frost:
		f.color = mix(0xd8f3ff, 0x7fd3ff, wave);
		f.glow = mix(0x2a9fd6, 0xbfefff, wave);
		break;
	case Effect::Electric: {
		// white-blue, with flashes and a crackle in the text now and then
		const uint32_t tick = static_cast<uint32_t>(ms / 60);
		const float r = noise(tick, seed);
		const bool flash = r > 0.86f;
		f.color = flash ? 0xffffff : 0xbfefff;
		f.glow = flash ? 0x5fd7ff : 0x1f7fb0;
		if (r > 0.97f && !f.text.empty()) {
			const size_t i = static_cast<size_t>(noise(tick, seed + 7) * f.text.size()) % f.text.size();
			f.text[i] = '/';
		}
		break;
	}
	case Effect::Glitch: {
		// mostly calm; every 2.4 s a short burst: letters break, the colour jumps to cyan and magenta
		const int64_t cycle = (ms + seed * 131) % 2400;
		if (cycle < 260) {
			const uint32_t tick = static_cast<uint32_t>(ms / 45);
			for (size_t i = 0; i < f.text.size(); i++) {
				const float r = noise(tick * 31 + static_cast<uint32_t>(i), seed);
				if (r < 0.28f) f.text[i] = glitchOf(f.text[i], noise(tick, static_cast<uint32_t>(i)));
			}
			f.color = (ms / 45) % 2 ? 0xff2e63 : 0x08d9d6;
			f.glow = (ms / 45) % 2 ? 0x08d9d6 : 0xff2e63;
		}
		break;
	}
	case Effect::Void:
		f.color = mix(0x8a2be2, 0xc9a6ff, wave);
		f.glow = mix(0x1a0630, 0x5b1a8a, wave);
		break;
	case Effect::Eternal: {
		// gold that shimmers: a light moving through warm gold
		const float sh = 0.5f + 0.5f * std::sin(t * 2.f * kPi / 2.2f);
		f.color = mix(0xe5b453, 0xfff3c4, sh * sh);
		f.glow = mix(0x8a5a10, 0xffd678, sh);
		break;
	}
	case Effect::Rainbow:
		f.color = hsv(t / 4.f, 0.75f, 1.f);
		f.glow = hsv(t / 4.f + 0.5f, 0.8f, 0.6f);
		break;
	case Effect::Typewriter: {
		// the text types itself (with a cursor), stays, and starts again: every 7 s
		const int64_t cycle = (ms + seed * 97) % 7000;
		const size_t n = f.text.size();
		if (cycle < 2000 && n) {
			const size_t k = std::min(n, static_cast<size_t>(cycle * static_cast<int64_t>(n) / 1800));
			f.text = f.text.substr(0, k) + ((cycle / 250) % 2 ? "_" : " ");
		}
		break;
	}
	default: break;
	}
	return f;
}

std::string keyOf(const std::string& name) {
	std::string out;
	for (char c : name) {
		const unsigned char u = static_cast<unsigned char>(c);
		if (std::isalnum(u)) out += static_cast<char>(std::tolower(u));
	}
	return out;
}

bool again(const std::string& want, const std::string& shown, int64_t since, bool held, bool board) {
	return (board && held) || (!shown.empty() && shown != want) || since >= (held ? 3000 : 1000);
}

int32_t gameColor(uint32_t rgb) { return static_cast<int32_t>(rgb & 0xFFFFFF); }

}  // namespace titlefx
}  // namespace rlcc
