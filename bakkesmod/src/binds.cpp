#include "binds.h"

#include <algorithm>

namespace rlcc {
namespace binds {

namespace {
std::string get(const Binds& b, const std::string& k) {
	auto it = b.find(k);
	return it == b.end() ? std::string() : it->second;
}
}  // namespace

const std::vector<std::string>& hubKeys() {
	static const std::vector<std::string> keys = {"XboxTypeS_DPad_Up", "XboxTypeS_DPad_Down", "XboxTypeS_DPad_Left", "XboxTypeS_DPad_Right",
	                                              "One",               "Two",                 "Three",               "Four"};
	return keys;
}

bool isHubKey(const std::string& key) {
	const auto& k = hubKeys();
	return std::find(k.begin(), k.end(), key) != k.end();
}

bool isCareerBind(const std::string& bind) {
	return bind.find("rlcareer_tactic") != std::string::npos || bind.find("rlcareer_kickoff") != std::string::npos ||
	       bind.find("rlcareer_talk") != std::string::npos;
}

std::string withoutCareer(const std::string& bind) {
	if (!isCareerBind(bind)) return bind;
	std::string out;
	for (size_t at = 0; at <= bind.size();) {
		size_t end = bind.find(';', at);
		if (end == std::string::npos) end = bind.size();
		std::string part = bind.substr(at, end - at);
		at = end + 1;
		const size_t first = part.find_first_not_of(' ');
		if (first == std::string::npos || isCareerBind(part)) continue;
		part = part.substr(first, part.find_last_not_of(' ') - first + 1);
		out += (out.empty() ? "" : "; ") + part;
	}
	return out;
}

bool hubHolds(const Binds& now) {
	for (const std::string& k : hubKeys())
		if (isCareerBind(get(now, k))) return true;
	return false;
}

const char* actionKey(int a) {
	static const char* k[kActions] = {"tacticUp", "tacticDown", "kickoffLeft", "kickoffRight"};
	return a >= 0 && a < kActions ? k[a] : "";
}

const char* actionHubKey(int a) {
	static const char* k[kActions] = {"XboxTypeS_DPad_Up", "XboxTypeS_DPad_Down", "XboxTypeS_DPad_Left", "XboxTypeS_DPad_Right"};
	return a >= 0 && a < kActions ? k[a] : "";
}

std::string actionCommand(int a, const Binds& now) {
	static const char* plain[kActions] = {"rlcareer_tactic up", "rlcareer_tactic down", "rlcareer_kickoff left", "rlcareer_kickoff right"};
	if (a < 0 || a >= kActions) return "";
	std::string hub = get(now, actionHubKey(a));
	// the hub's own bind for it, if it is one and carries this action's command
	const std::string want = a <= TacticDown ? "rlcareer_tactic" : "rlcareer_kickoff";
	if (isCareerBind(hub) && hub.find(want) != std::string::npos) {
		while (!hub.empty() && (hub.back() == ' ' || hub.back() == ';')) hub.pop_back();
		return hub;
	}
	return plain[a];
}

bool validKey(const std::string& k) {
	if (k.size() > 40) return false;
	for (char c : k)
		if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_')) return false;
	return true;
}

bool parse(const Json& j, Config* out, std::string* why) {
	auto no = [&](const std::string& w) {
		if (why) *why = w;
		return false;
	};
	if (!j.isObject()) return no("not an object");
	Config c;
	c.mode = j["mode"].str();
	if (c.mode != "hub" && c.mode != "own" && c.mode != "off") return no("mode \"" + c.mode + "\" unknown (hub, own, off)");
	const Json& keys = j["keys"];
	for (int a = 0; a < kActions; a++) {
		const Json& k = keys[actionKey(a)];
		std::string name = k.isString() ? k.str() : "";
		if (!validKey(name)) return no(std::string("key for ") + actionKey(a) + " is not a key name");
		c.key[a] = name;
	}
	*out = c;
	return true;
}

Json toJson(const Config& c) {
	Json j = Json::object();
	j.set("mode", c.mode);
	Json k = Json::object();
	for (int a = 0; a < kActions; a++) k.set(actionKey(a), c.key[a]);
	j.set("keys", k);
	return j;
}

bool isPadKey(const std::string& key) { return key.rfind("XboxTypeS_DPad_", 0) == 0; }

Plan planMatch(const Config& c, const Binds& user, const Binds& now, const Binds& keep) {
	Plan p;
	const bool all = c.mode == "own" || c.mode == "off";
	// the D-pad is always the player's (quick chat), in every mode; the keyboard's 1..4 with "own" and "off". Your
	// binds from before the match back on them; not known: what is on them without the hub's commands (they once stayed
	// on 1..4 then: every quick chat also changed the tactic, and they came back after the match, so it never ended)
	for (const std::string& k : hubKeys()) {
		if (!all && !isPadKey(k)) continue;
		if (!user.empty()) p.ours[k] = get(user, k);
		else if (isPadKey(k) || isCareerBind(get(now, k))) p.ours[k] = withoutCareer(get(now, k));
	}
	if (user.empty() && all) p.notes.push_back("your binds from before the match are not known: the hub's commands go off the D-pad and 1..4, the rest stays");
	// your keys carry the career's commands (two actions on one key: both); never the D-pad
	if (c.mode == "own") {
		Binds byAction;
		for (int a = 0; a < kActions; a++) {
			const std::string& k = c.key[a];
			if (k.empty()) continue;
			if (isPadKey(k)) {
				p.notes.push_back(k + " stays yours (quick chat): " + actionKey(a) + " has no key this match");
				continue;
			}
			std::string cmd = actionCommand(a, now);
			auto it = byAction.find(k);
			if (it != byAction.end()) {
				it->second += "; " + cmd;
				p.notes.push_back(k + " carries more than one career button");
			} else {
				byAction[k] = cmd;
			}
		}
		for (auto& kv : byAction) {
			if (isHubKey(kv.first)) p.notes.push_back(kv.first + " is one of the hub's keys: it carries only the career button this match");
			p.ours[kv.first] = kv.second;
		}
	}
	for (auto& kv : p.ours) {
		const std::string& k = kv.first;
		auto kept = keep.find(k);
		if (kept != keep.end()) p.restore[k] = kept->second;
		else if (isHubKey(k) && !user.empty()) p.restore[k] = get(user, k);  // what the hub puts back at full time too
		else if (isHubKey(k)) p.restore[k] = withoutCareer(get(now, k));  // yours not known: never the hub's buttons back on it
		else p.restore[k] = get(now, k);
		if (get(now, k) != kv.second) p.set.push_back({k, kv.second});
	}
	return p;
}

std::vector<std::pair<std::string, std::string>> planRestore(const Binds& restore, const Binds& ours, const Binds& now,
                                                             std::vector<std::string>* notes) {
	std::vector<std::pair<std::string, std::string>> out;
	for (auto& kv : restore) {
		const std::string& k = kv.first;
		std::string cur = get(now, k);
		if (cur == kv.second) continue;
		if (cur == get(ours, k) || isCareerBind(cur)) {
			out.push_back({k, kv.second});
		} else if (notes) {
			notes->push_back(k + " was bound again meanwhile (\"" + cur + "\"): left as it is");
		}
	}
	return out;
}

}  // namespace binds
}  // namespace rlcc
