#include "coop.h"

#include <algorithm>
#include <cctype>

namespace rlcc {
namespace coop {

namespace {
bool safeMap(const std::string& m) {
	if (m.empty() || m.size() > 64) return false;
	return std::all_of(m.begin(), m.end(), [](unsigned char c) { return std::isalnum(c) || c == '_'; });
}
// game tags go into the URL: letters, digits and commas only (no "?" that would start another option)
bool safeTags(const std::string& t) {
	if (t.size() > 128) return false;
	return std::all_of(t.begin(), t.end(), [](unsigned char c) { return std::isalnum(c) || c == ','; });
}
}  // namespace

bool safeMapName(const std::string& m) { return safeMap(m); }

bool parse(const Json& cmd, Order* out, std::string* why) {
	auto fail = [&](const char* w) {
		if (why) *why = w;
		return false;
	};
	if (!cmd.isObject()) return fail("not an object");
	Order o;
	o.action = cmd["action"].str();
	if (o.action != "host" && o.action != "join" && o.action != "start" && o.action != "stop") return fail("unknown action");
	o.match = cmd["match"].asInt(-1);
	o.timeoutS = std::max(30, std::min(3600, cmd["timeout"].asInt(kDefaultTimeoutS)));
	o.freeplayS = std::max(0, std::min(300, cmd["freeplay"].asInt(0)));
	if (o.action == "host") {
		o.teamSize = cmd["teamSize"].asInt(2);
		if (o.teamSize < 1 || o.teamSize > 3) return fail("teamSize must be 1-3");
		// the friends at the other club (orange): at most a team; the humans: at most a team on blue plus them
		o.orangeHumans = std::max(0, std::min(o.teamSize, cmd["orangeHumans"].asInt(0)));
		o.humans = std::max(1, std::min(o.teamSize + o.orangeHumans, cmd["humans"].asInt(2)));
		o.orangeHumans = std::min(o.orangeHumans, o.humans - 1);  // the host is never one of them
		if (cmd.has("map")) o.map = cmd["map"].str();
		if (!safeMap(o.map)) return fail("bad map name");
		o.tags = cmd["tags"].str();
		if (!safeTags(o.tags)) return fail("bad game tags");
		o.lan = cmd["lan"].asBool(false);
	}
	if (o.action == "join") {
		o.port = cmd["port"].asInt(kDefaultPort);
		if (o.port < 1024 || o.port > 65535) return fail("bad port");
		o.team = cmd["team"].asInt(0) == 1 ? 1 : 0;
	}
	if (o.action == "start") {
		o.how = cmd["how"].str("reset");
		if (o.how != "reset" && o.how != "round" && o.how != "countdown") o.how = "reset";
		o.seconds = std::max(30, std::min(1200, cmd["seconds"].asInt(kDefaultSeconds)));
	}
	*out = o;
	return true;
}

// the match's password, the same on both sides (from the match number both hubs have): without one in the URLs,
// Rocket League put a password of its own on one side (the last private match's) and the friend got "Cannot join
// game. Password does not match." (a player's report)
std::string password(const Order& o) { return "boosthub" + std::to_string(o.match < 0 ? 0 : o.match); }

std::string hostCommand(const Order& o) {
	const int n = o.teamSize * 2;
	const std::string count = std::to_string(n);
	std::string tags = "PlayerCount" + count;
	if (!o.tags.empty()) tags += "," + o.tags;
	return "open " + o.map + "?Playtest?game=TAGame.GameInfo_Soccar_TA?GameTags=" + tags + "?NumPublicConnections=" + count +
	       "?NumOpenPublicConnections=" + count + "?Lan?Password=" + password(o) + "?GamePassword=" + password(o) + "?Listen";
}

// "BoostHub=...": nothing but room, the host may have to put a longer password in its place (loginOptions)
std::string joinCommand(const Order& o) { return "start 127.0.0.1:" + std::to_string(o.port) + "/?Lan?Password=" + password(o) + "?BoostHub=" + std::string(64, '0'); }

std::wstring loginOptions(const std::wstring& options, const std::wstring& ours, const std::wstring& wanted) {
	const std::wstring key = L"?Password=", room = L"?BoostHub=";
	const size_t at = options.find(key);
	if (at == std::wstring::npos || ours.empty() || wanted.empty() || wanted.find(L'?') != std::wstring::npos) return L"";
	const size_t from = at + key.size(), end = std::min(options.find(L'?', from), options.size());
	if (options.compare(from, end - from, ours) != 0 || ours == wanted) return L"";
	std::wstring t = options.substr(0, from) + wanted + options.substr(end);
	const size_t pad = t.find(room);
	if (pad != std::wstring::npos) t.erase(pad, std::min(t.find(L'?', pad + 1), t.size()) - pad);
	return t;
}

std::wstring ownRules(const std::wstring& url, const std::wstring& ours) {
	const std::wstring key = L"?GameTags=";
	const size_t at = url.find(key);
	if (at == std::wstring::npos) return L"";
	const size_t from = at + key.size(), end = std::min(url.find(L'?', from), url.size());
	std::wstring kept;
	for (size_t i = from; i < end;) {
		const size_t next = std::min(url.find(L',', i), end);
		const std::wstring tag = url.substr(i, next - i);
		if (tag.rfind(L"PlayerCount", 0) == 0 || (!tag.empty() && (L"," + ours + L",").find(L"," + tag + L",") != std::wstring::npos)) kept += (kept.empty() ? L"" : L",") + tag;
		i = next + 1;
	}
	std::wstring t = url.substr(0, from) + kept + url.substr(end);
	return t == url ? L"" : t;
}

bool canTravel(const std::string& where) { return where == "menu" || where == "freeplay"; }

Json result(int match, int blue, int orange, bool overtime, const std::vector<Line>& lines) {
	Json r = Json::object();
	r.set("match", match);
	r.set("blue", blue);
	r.set("orange", orange);
	r.set("overtime", overtime);
	Json ps = Json::array();
	for (const auto& l : lines) {
		Json p = Json::object();
		p.set("name", l.name);
		p.set("team", l.team);
		p.set("bot", l.bot);
		p.set("score", l.score);
		p.set("goals", l.goals);
		p.set("assists", l.assists);
		p.set("saves", l.saves);
		p.set("shots", l.shots);
		ps.push(p);
	}
	r.set("players", ps);
	return r;
}

std::vector<int> humansToBlue(const std::vector<Line>& lines, int teamSize, int orangeHumans) {
	int blueHumans = 0;
	for (const auto& l : lines)
		if (l.team == 0 && !l.bot) blueHumans++;
	std::vector<int> out;
	int keep = std::max(0, orangeHumans);  // the first ones on orange stay there (they are meant to)
	for (int i = 0; i < static_cast<int>(lines.size()) && blueHumans < teamSize; i++) {
		if (lines[i].bot || lines[i].team != 1) continue;
		if (keep > 0) {
			keep--;
			continue;
		}
		out.push_back(i);
		blueHumans++;
	}
	return out;
}

Count count(const std::vector<Line>& lines) {
	Count c;
	for (const auto& l : lines) (l.bot ? c.bots : c.humans)++;
	return c;
}

}  // namespace coop
}  // namespace rlcc
