#include "gamemenu.h"

#include <algorithm>
#include <cmath>
#include <iterator>

namespace rlcc {
namespace gamemenu {

std::vector<Item> items(Context c, const Profile& p, bool behind, bool searching) {
	std::vector<Item> out;
	if (c == Context::Pause) {
		out.push_back({Action::Resume, true, ""});
		out.push_back({Action::Settings, true, ""});
		out.push_back({Action::Stats, true, ""});
		if (p.canForfeit) out.push_back({Action::Forfeit, behind, behind ? "" : "behind"});
	} else if (c == Context::Post) {
		if (p.canSearch) out.push_back({Action::SearchAgain, !searching, searching ? "searching" : ""});
		out.push_back({Action::ToHub, true, ""});
		out.push_back({Action::Settings, true, ""});
	}
	return out;
}

namespace {
int firstEnabled(const std::vector<Item>& list) {
	for (size_t i = 0; i < list.size(); i++)
		if (list[i].enabled) return static_cast<int>(i);
	return 0;
}
}  // namespace

void open(State& s, Context c, const std::string& top, int64_t now) {
	s.ctx = c;
	s.shown = Shown::Open;
	s.hidden = false;
	s.focus = 0;
	s.page = Page::Result;
	s.stats = false;
	s.who = -1;
	// the menu ours opens over: the pause opens before Rocket League says its pause menu is on top, so a top that is
	// not the pause menu (still "RootMenuMovie" from before the match) is no root: the next top change sets it
	s.root = c == Context::Pause && top.find("MidGame") == std::string::npos ? std::string() : top;
	s.at = now;
	s.holdSince = 0;
	s.searching = false;
	s.own = false;
	s.escUp = s.forfeitUp = false;
}

bool escape(State& s, bool down, bool tapped, int64_t now) {
	if (!s.escUp) {
		if (!down && !tapped && now - s.at >= kFreshMs) s.escUp = true;
		return false;
	}
	if (!down && !tapped) return false;
	s.escUp = false;
	return true;
}

bool forfeitHeld(State& s, bool down) {
	if (!down) s.forfeitUp = true;
	return down && s.forfeitUp;
}

bool pauseUses(const std::string& key) {
	if (key == "Up" || key == "Down" || key == "Enter" || key == "Escape") return true;
	const Btn b = buttonOf(key);
	return b == Btn::Up || b == Btn::Down || b == Btn::A || b == Btn::B || b == Btn::Start;
}

void move(State& s, const std::vector<Item>& list, int dir) {
	if (list.empty() || !dir) return;
	int i = std::max(0, std::min(static_cast<int>(list.size()) - 1, s.focus));
	for (int k = i + dir; k >= 0 && k < static_cast<int>(list.size()); k += dir) {
		if (list[static_cast<size_t>(k)].enabled) {
			s.focus = k;
			s.holdSince = 0;
			return;
		}
	}
}

void page(State& s, int dir) {
	int p = static_cast<int>(s.page) + (dir < 0 ? -1 : 1);
	p = (p % kPages + kPages) % kPages;
	s.page = static_cast<Page>(p);
}

int shownPlayer(const State& s, int count, int me) {
	if (count <= 0) return -1;
	if (s.who >= 0 && s.who < count) return s.who;
	return me >= 0 && me < count ? me : 0;
}

void pickPlayer(State& s, int count, int me, int dir) {
	if (count <= 0 || !dir) return;
	const int at = shownPlayer(s, count, me);
	s.who = ((at + (dir < 0 ? -1 : 1)) % count + count) % count;
}

Action pick(const State& s, const std::vector<Item>& list) {
	if (s.focus < 0 || s.focus >= static_cast<int>(list.size())) return Action::Cancel;
	const Item& it = list[static_cast<size_t>(s.focus)];
	return it.enabled ? it.action : Action::Cancel;
}

bool coversMenu(Context c, const std::string& top) {
	if (c == Context::Pause) return top.find("MidGame") != std::string::npos;
	if (c == Context::Post) return top.find("EndGame") != std::string::npos;
	return false;
}

bool topChanged(State& s, const std::string& top, int64_t now) {
	if (s.shown == Shown::Closed) return false;
	const bool none = top.empty() || top == "None";
	// ours took Rocket League's menu away itself: its stack is empty now, ours stays
	if (none && s.own && s.shown == Shown::Open) return false;
	if (none) {
		// Rocket League's menu went: the game runs again (resumed there, or by us)
		close(s);
		return false;
	}
	if (s.root.empty()) s.root = top;  // opened before the first menu change: the first one is the root
	// back at the root after the settings (not the root put back for them in the same moment)
	if (s.shown == Shown::Away && top == s.root && now - s.at >= 250) {
		s.shown = Shown::Open;
		s.at = now;
		s.escUp = s.forfeitUp = false;  // the Escape that left the settings is no "resume" either
		return true;
	}
	return false;
}

void resuming(State& s, int64_t now) {
	s.shown = Shown::Resuming;
	s.at = now;
	s.holdSince = 0;
}

void away(State& s, int64_t now) {
	s.shown = Shown::Away;
	s.at = now;
	s.holdSince = 0;
}

void close(State& s) {
	s.shown = Shown::Closed;
	s.hidden = false;
	s.ctx = Context::None;
	s.holdSince = 0;
	s.searching = false;
	s.own = false;
	s.root.clear();
}

bool takesInput(const State& s) { return s.shown == Shown::Open && !s.hidden; }

Btn buttonOf(const std::string& n) {
	if (n == "XboxTypeS_DPad_Up" || n == "Gamepad_LeftStick_Up") return Btn::Up;
	if (n == "XboxTypeS_DPad_Down" || n == "Gamepad_LeftStick_Down") return Btn::Down;
	if (n == "XboxTypeS_DPad_Left" || n == "Gamepad_LeftStick_Left") return Btn::Left;
	if (n == "XboxTypeS_DPad_Right" || n == "Gamepad_LeftStick_Right") return Btn::Right;
	if (n == "XboxTypeS_A") return Btn::A;
	if (n == "XboxTypeS_B") return Btn::B;
	if (n == "XboxTypeS_Start") return Btn::Start;
	if (n == "XboxTypeS_LeftShoulder") return Btn::LB;
	if (n == "XboxTypeS_RightShoulder") return Btn::RB;
	if (n == "XboxTypeS_LeftTrigger") return Btn::LT;
	if (n == "XboxTypeS_RightTrigger") return Btn::RT;
	return Btn::None;
}

bool isStick(const std::string& n) { return n.rfind("Gamepad_LeftStick_", 0) == 0; }

float played(int gameTime, int secondsRemaining, bool overtime, float overtimePlayed) {
	const float length = static_cast<float>(std::max(0, gameTime));
	if (overtime) return length + std::max(0.f, overtimePlayed);
	return std::max(0.f, length - static_cast<float>(std::max(0, secondsRemaining)));
}

void scoreGoals(std::vector<Mark>& marks, std::map<std::string, int>& seen, const std::vector<Player>& players, float t) {
	for (const Player& p : players) {
		if (p.name.empty() || (p.team != 0 && p.team != 1)) continue;
		auto it = seen.find(p.name);
		if (it == seen.end()) {
			seen[p.name] = p.goals;
			continue;
		}
		const int before = it->second;
		it->second = p.goals;
		if (p.goals <= before) continue;  // the same, or fewer (a new match under the same names)
		// the game's stat events may have marked the newest one already (only marks from before this look count)
		bool known = false;
		for (const Mark& m : marks)
			if (m.stat == Stat::Goal && m.who == p.name && std::fabs(m.t - t) <= 6.f) known = true;
		for (int k = before; k < p.goals - (known ? 1 : 0); k++) {
			Mark m;
			m.stat = Stat::Goal;
			m.team = p.team;
			m.who = p.name;
			m.t = t;
			addMark(marks, m);
		}
	}
}
bool visible(const State& s) { return s.shown == Shown::Open; }

Stat statOf(const std::string& n) {
	auto has = [&](const char* w) { return n.find(w) != std::string::npos; };
	if (has("OwnGoal") || has("Assist") || has("PoolShot")) return Stat::None;
	if (has("Goal")) return Stat::Goal;
	if (has("Save")) return Stat::Save;
	if (has("Shot")) return Stat::Shot;
	return Stat::None;
}

// Some modes omit stat notifications. Match changes in the scoreboard to nearby native marks.
void scoreDetails(std::vector<Mark>& marks, std::map<std::string,Counts>& seen,
                  const std::vector<Player>& players, float t, int speed) {
    for (auto& m : marks)
        if (m.stat == Stat::Goal && !m.speed && std::fabs(m.t-t) < .3f) m.speed = speed;
    for (const auto& p : players) {
        if (p.name.empty() || (p.team != 0 && p.team != 1)) continue;
        auto [it, first] = seen.emplace(p.name, Counts{p.saves,p.assists});
        if (first) continue;
        const Counts old = it->second;
        it->second = {p.saves,p.assists};
        if (p.saves > old.saves) {
            bool recorded = false;
            for (const auto& m : marks)
                if (m.stat == Stat::Save && m.who == p.name && std::fabs(m.t-t) < .5f) recorded = true;
            if (!recorded) addMark(marks,{Stat::Save,p.team,0,0,p.name,t});
        }
        if (p.assists > old.assists) {
            for (auto m=marks.rbegin();m!=marks.rend();++m)
                if (m->stat==Stat::Goal && m->team==p.team && m->who!=p.name && std::fabs(m->t-t)<=2.f) {
                    m->assist=p.name;
                    break;
                }
        }
    }
}

void addMark(std::vector<Mark>& list, const Mark& m) {
	if (m.stat == Stat::None) return;
	if (m.stat == Stat::Goal) {
		// the shot that scored (same player, a moment before): it becomes the goal
		for (auto it = list.rbegin(); it != list.rend(); ++it) {
			if (m.t - it->t > 3.f) break;
			if (it->stat == Stat::Shot && it->who == m.who && it->team == m.team) {
				list.erase(std::next(it).base());
				break;
			}
		}
	}
	list.push_back(m);
	if (list.size() > kMaxMarks) list.erase(list.begin(), list.begin() + static_cast<long>(list.size() - kMaxMarks));
}

const char* actionKey(Action a) {
	switch (a) {
	case Action::Resume: return "resume";
	case Action::Settings: return "settings";
	case Action::Stats: return "stats";
	case Action::Forfeit: return "forfeit";
	case Action::SearchAgain: return "search";
	case Action::ToHub: return "hub";
	default: return "cancel";
	}
}

const char* pageKey(Page p) {
	switch (p) {
	case Page::Stats: return "stats";
	case Page::Analysis: return "analysis";
	case Page::Highlights: return "highlights";
	default: return "result";
	}
}

std::string label(Action a, bool de) {
	switch (a) {
	case Action::Resume: return de ? "Fortsetzen" : "Resume";
	case Action::Settings: return de ? "Einstellungen" : "Settings";
	case Action::Stats: return de ? "Match-Statistiken" : "Match stats";
	case Action::Forfeit: return de ? "Aufgeben" : "Forfeit";
	case Action::SearchAgain: return de ? "N\xC3\xA4" "chstes Spiel" : "Next match";
	case Action::ToHub: return de ? "Zur\xC3\xBC" "ck zum Hub" : "Back to the hub";
	default: return "";
	}
}

std::string sublabel(Action a, bool de) {
	switch (a) {
	case Action::Resume: return de ? "Zur\xC3\xBC" "ck ins Match" : "Back into the match";
	case Action::Settings: return de ? "Rocket Leagues Einstellungen" : "Rocket League's settings";
	case Action::Stats: return de ? "Aktuelle Spiel\xC3\xBC" "bersicht" : "The match so far";
	case Action::Forfeit: return de ? "Gedr\xC3\xBC" "ckt halten" : "Hold to give up";
	case Action::SearchAgain: return de ? "Gleicher Modus, neue Gegner" : "Same mode, new opponents";
	case Action::ToHub: return de ? "Ergebnis im Hub" : "The result in the hub";
	default: return "";
	}
}

bool goalPoint(int team, float x, float y, float z, float vx, float vy, float vz, bool scored, float& gx, float& gz) {
	const float goalY = team == 1 ? -kGoalY : kGoalY;
	const float dir = team == 1 ? -1.f : 1.f;  // the way to that goal along y
	float px = x, pz = z;
	if (!scored) {
		const float along = vy * dir;
		if (along <= 1.f) return false;  // not towards that goal
		const float t = (goalY - y) * dir / along;
		if (t < 0.f || t > 4.f) return false;
		px = x + vx * t;
		pz = z + vz * t - 0.5f * 650.f * t * t;  // the game's gravity
		if (pz < 93.f) pz = 93.f;                 // it bounced: low
	}
	// seen from the shooter: blue looks towards +y, its left is -x; orange looks towards -y, its left is +x
	gx = team == 1 ? -px : px;
	gz = pz;
	gx = std::max(-kGoalHalfW * 1.6f, std::min(kGoalHalfW * 1.6f, gx));
	gz = std::max(0.f, std::min(kGoalH * 1.6f, gz));
	return true;
}

std::string pageLabel(Page p, bool de) {
	switch (p) {
	case Page::Stats: return de ? "Statistiken" : "Stats";
	case Page::Analysis: return de ? "Analyse" : "Analysis";
	case Page::Highlights: return "Highlights";
	default: return de ? "Ergebnis" : "Result";
	}
}

}  // namespace gamemenu
}  // namespace rlcc
