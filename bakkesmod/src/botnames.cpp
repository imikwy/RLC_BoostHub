#include "botnames.h"

#include <set>

namespace rlcc {
namespace botnames {

namespace {
// U+00C0..U+00FF and U+0100..U+017F as ASCII ("" drops the character)
const char* const kLatin1[64] = {"A", "A", "A", "A", "A", "A", "AE", "C", "E", "E", "E", "E", "I", "I", "I", "I",
                                 "D", "N", "O", "O", "O", "O", "O", "x", "O", "U", "U", "U", "U", "Y", "Th", "ss",
                                 "a", "a", "a", "a", "a", "a", "ae", "c", "e", "e", "e", "e", "i", "i", "i", "i",
                                 "d", "n", "o", "o", "o", "o", "o", "", "o", "u", "u", "u", "u", "y", "th", "y"};
const char* const kExtA =
    "AaAaAaCcCcCcCcDd"
    "DdEeEeEeEeEeGgGg"
    "GgGgHhHhIiIiIiIi"
    "IiIiJjKkkLlLlLlL"
    "lLlNnNnNnnNnOoOo"
    "OoOoRrRrRrSsSsSs"
    "SsTtTtTtUuUuUuUu"
    "UuUuWwYyYZzZzZzs";

// the next code point of UTF-8 at i (i moves on); a broken byte counts as itself
unsigned nextCp(const std::string& s, size_t& i) {
	const unsigned char c = static_cast<unsigned char>(s[i]);
	int n = c < 0x80 ? 0 : (c >> 5) == 6 ? 1 : (c >> 4) == 14 ? 2 : (c >> 3) == 30 ? 3 : -1;
	if (n <= 0 || i + n >= s.size()) {
		i++;
		return c;
	}
	unsigned cp = n == 1 ? (c & 0x1F) : n == 2 ? (c & 0x0F) : (c & 0x07);
	for (int k = 1; k <= n; k++) {
		const unsigned char d = static_cast<unsigned char>(s[i + k]);
		if ((d & 0xC0) != 0x80) {
			i++;
			return c;
		}
		cp = (cp << 6) | (d & 0x3F);
	}
	i += n + 1;
	return cp;
}

void putUtf8(std::string& out, unsigned cp) {
	if (cp < 0x80) out += static_cast<char>(cp);
	else if (cp < 0x800) {
		out += static_cast<char>(0xC0 | (cp >> 6));
		out += static_cast<char>(0x80 | (cp & 0x3F));
	} else {
		out += static_cast<char>(0xE0 | (cp >> 12));
		out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
		out += static_cast<char>(0x80 | (cp & 0x3F));
	}
}
}  // namespace

std::string plain(const std::string& utf8) {
	std::string raw;
	for (size_t i = 0; i < utf8.size();) {
		const unsigned cp = nextCp(utf8, i);
		if (cp >= 0x20 && cp < 0x7F) raw += static_cast<char>(cp);
		else if (cp >= 0xC0 && cp <= 0xFF) raw += kLatin1[cp - 0xC0];
		else if (cp >= 0x100 && cp <= 0x17F) raw += kExtA[cp - 0x100];
		else if (cp == 0xA0 || cp == '\t') raw += ' ';
	}
	std::string out;
	for (char c : raw) {
		if (c == ' ' && (out.empty() || out.back() == ' ')) continue;
		out += c;
	}
	while (!out.empty() && out.back() == ' ') out.pop_back();
	return out;
}

std::string asGameReads(const std::string& utf8) {
	std::string out;
	for (char ch : utf8) {
		const unsigned char b = static_cast<unsigned char>(ch);
		if (b < 0x80) out += ch;
		else putUtf8(out, 0xFF00u | b);  // the byte widened with its sign: U+FF80..U+FFFF
	}
	return out;
}

std::vector<Rename> plan(const std::vector<Bot>& bots, int myTeam, const std::vector<std::string>& mine, const std::vector<std::string>& theirs) {
	std::vector<Rename> want;  // unordered
	if (myTeam != 0 && myTeam != 1) return want;
	for (int team = 0; team <= 1; team++) {
		const std::vector<std::string>& side = team == myTeam ? mine : theirs;
		std::vector<std::string> names, broken;  // plain names, and how the game shows each set byte by byte
		for (const std::string& n : side) {
			const std::string p = plain(n);
			if (p.empty()) continue;
			names.push_back(p);
			broken.push_back(asGameReads(n));
		}
		if (names.empty()) continue;
		std::vector<bool> taken(names.size(), false);
		std::vector<size_t> rest;
		std::vector<size_t> ours;
		for (size_t i = 0; i < bots.size(); i++)
			if (bots[i].team == team) ours.push_back(i);
		std::vector<bool> settled(bots.size(), false);
		// the right name already
		for (size_t i : ours)
			for (size_t k = 0; k < names.size(); k++)
				if (!taken[k] && bots[i].name == names[k]) {
					taken[k] = true;
					settled[i] = true;
					break;
				}
		// the right name, broken or with its accents: written plain
		for (size_t i : ours) {
			if (settled[i]) continue;
			for (size_t k = 0; k < names.size(); k++)
				if (!taken[k] && (bots[i].name == broken[k] || plain(bots[i].name) == names[k])) {
					taken[k] = true;
					settled[i] = true;
					want.push_back({i, names[k]});
					break;
				}
		}
		// the rest: the next free name of the side
		for (size_t i : ours) {
			if (settled[i]) continue;
			for (size_t k = 0; k < names.size(); k++)
				if (!taken[k]) {
					taken[k] = true;
					want.push_back({i, names[k]});
					break;
				}
		}
	}

	// an order without two equal names at any moment
	std::vector<std::string> now;
	for (const Bot& b : bots) now.push_back(b.name);
	std::vector<Rename> out;
	std::vector<bool> done(want.size(), false);
	size_t left = want.size();
	while (left) {
		bool moved = false;
		for (size_t r = 0; r < want.size(); r++) {
			if (done[r]) continue;
			bool blocked = false;
			for (size_t q = 0; q < want.size(); q++)
				if (!done[q] && q != r && now[want[q].bot] == want[r].name) blocked = true;
			if (blocked) continue;
			out.push_back(want[r]);
			now[want[r].bot] = want[r].name;
			done[r] = true;
			left--;
			moved = true;
		}
		if (moved) continue;
		// a ring (two bots swapping): one of them takes a passing name first
		for (size_t r = 0; r < want.size(); r++) {
			if (done[r]) continue;
			std::string pass = want[r].name + "_";
			while (true) {
				bool used = false;
				for (const std::string& n : now)
					if (n == pass) used = true;
				if (!used) break;
				pass += "_";
			}
			out.push_back({want[r].bot, pass});
			now[want[r].bot] = pass;
			break;
		}
	}
	return out;
}

std::vector<BoardName> boardNames(const Json& cmd) {
	std::vector<BoardName> out;
	if (!cmd["list"].isArray()) return out;
	for (const Json& x : cmd["list"].items()) {
		BoardName b;
		b.name = x["name"].str(""), b.shown = x["shown"].str("");
		if (b.name.empty() || b.name.size() > 96 || b.shown.size() > 160 || b.shown.size() <= b.name.size() || b.shown.front() != '[' ||
		    b.shown.compare(b.shown.size() - b.name.size(), b.name.size(), b.name) != 0) continue;
		out.push_back(b);
		if (out.size() == 8) break;
	}
	return out;
}

const BoardName* boardName(const std::vector<BoardName>& list, const std::string& current) {
	if (current.empty()) return nullptr;
	for (const BoardName& b : list)
		if (current == b.name || current == b.name.substr(0, 32) || current == plain(b.name).substr(0, 32)) return &b;
	return nullptr;
}

const BoardName* boardName(const std::vector<BoardName>& list, const std::string& current, const std::vector<std::pair<std::string, std::string>>& clans) {
	if (const BoardName* b = boardName(list, current)) return b;
	if (current.empty()) return nullptr;
	for (const auto& pair : clans)
		if (current == pair.second || current == pair.second.substr(0, 32) || current == plain(pair.second).substr(0, 32)) return boardName(list, pair.first);
	return nullptr;
}

std::string chatSender(const std::string& sender, const std::vector<std::pair<std::string,std::string>>& names, bool show) {
	const std::string prefix = sender.rfind("[TEAM] ", 0) == 0 ? "[TEAM] " : "";
	const auto current = sender.substr(prefix.size());
	for (const auto& pair : names) {
		const auto& source = show ? pair.first : pair.second;
		if (current == source || current == source.substr(0, 32) || current == plain(source).substr(0, 32))
			return prefix + (show ? pair.second : pair.first);
	}
	return sender;
}

}  // namespace botnames
}  // namespace rlcc
