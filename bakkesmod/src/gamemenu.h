// Our own menu inside Rocket League: in the pause of a hub match and after it. Pure rules here (what the menu
// offers, how the controller moves through it, what happens when Rocket League's own menus change), so the self
// test can walk through it; the drawing is gamemenu_ui.cpp, the game's side gamemenu_game.cpp.
//
// Two screens. The pause: one glass box where Rocket League's own pause box is (the match stays in sight), its rows
// Resume, Settings, Match stats (the scoreboard in the same box), Forfeit. After the match: the actions on the left
// (Next match, Back to the hub, Settings), a big panel on the right with the score and four pages switched with
// LB / RB (Result, Stats, Analysis: heatmap and where the shots went on goal, Highlights: the goals). Up / down moves
// through the actions, A picks, B and Start resume in the pause (B in the stats view goes back to the rows).
//
// Rocket League's own pause menu stays under ours (it holds the game paused); while ours shows, its buttons are
// kept from it. "Settings" hides ours and lets Rocket League's menu lead to its settings; when Rocket League's menu
// stack is back at the menu ours opened over (the root), ours comes back. If Rocket League's menu closes by itself
// (the match resumed), ours closes too.
#pragma once

#include <cstdint>
#include <map>
#include <string>
#include <vector>

namespace rlcc {
namespace gamemenu {

enum class Context { None, Pause, Post };
enum class Shown { Closed, Open, Away, Resuming };  // Away: Rocket League's menus have the screen (settings)
enum class Action { Resume, Settings, Stats, Forfeit, SearchAgain, ToHub, Cancel };
enum class Page { Result, Stats, Analysis, Highlights };

constexpr int64_t kResumeMs = 1500;   // after asking Rocket League to resume: closed for good after this
constexpr int64_t kForfeitHoldMs = 1200;
constexpr int kPages = 4;

struct Item {
	Action action;
	bool enabled = true;
	std::string why;  // when disabled: why (shown small under it)
};

/** what the hub says about this match ("game-menu" command): may the menu show, what it may offer */
struct Rating {
    std::string name, code, logo;
    bool me = false;
    int team = 0, mmr = 0;
};
struct Moment {
    std::string who, assist;
    int team = 0, speed = 0;
    float at = 0;
    bool goal = false;
};
struct Report {
    std::string id, avatar, rank;
    std::vector<Rating> people;
    std::vector<Moment> moments;
    int lo = 0, hi = 0, delta = 0, today = 0;
    bool ot = false;
};
struct Profile {
	bool on = false;          // a hub match: our menu replaces the look of Rocket League's pause and end screens
	std::string title;        // "RANKED 2V2", "RLCS OPEN 4 · GRAND FINAL"
	std::string kind;         // "ranked", "career", "tournament", "kickoff"
	bool canSearch = false;   // after the match: "Search again" (ranked)
	bool post = true;         // our end screen after the match (off: the menu inside the game shows the result itself)
	bool canForfeit = false;  // the user may give up (forfeit profile "you")
	std::string sub;          // the user's card after the match: "CHAMPION II · 1214 MMR", "SEASON 2 · TEAM VITALITY"
	Report report;
	std::string tag;          // the badge on the card: the club's tag or the rank's short form ("VIT", "C2")
};

struct State {
	Context ctx = Context::None;
	Shown shown = Shown::Closed;
	int focus = 0;            // the action in focus
	Page page = Page::Result;
	bool stats = false;       // the pause shows the scoreboard instead of its rows ("Match stats")
	int who = -1;             // the end screen's player (an index into Snap::players; -1: the user)
	std::string root;         // Rocket League's top menu when ours opened (we come back when it is top again)
	int64_t at = 0;           // when the current shown-state began
	int64_t holdSince = 0;    // the forfeit is held since
	bool searching = false;   // after "Search again": the hub searches (the next-match stages)
	bool hidden = false;      // only the Show UI button remains; Rocket League owns the controls
	bool escUp = false;       // Escape was seen up since ours opened (see escape())
	bool forfeitUp = false;   // the player's forfeit key was seen up since ours opened (see forfeitHeld())
	bool own = false;         // Rocket League's menu was taken off its stack: ours alone is on the screen (and its
	                          // menu stack being empty then does not close ours)
};

/** is `top` the Rocket League menu ours covers in this context (its pause menu, its end-of-match menu) */
bool coversMenu(Context c, const std::string& top);

/** the actions of a context (in order) with what is possible now */
std::vector<Item> items(Context c, const Profile& p, bool behind, bool searching);

/** the menu opens (pause or end); `top` is Rocket League's top menu now */
void open(State& s, Context c, const std::string& top, int64_t now);
/** up (-1) / down (+1): the next enabled action, staying at the ends */
void move(State& s, const std::vector<Item>& list, int dir);
/** LB (-1) / RB (+1): the next page, round */
void page(State& s, int dir);
/** LT (-1) / RT (+1): the next player of the end screen's pages, round (from the user when none is picked yet) */
void pickPlayer(State& s, int count, int me, int dir);
/** the player shown: the one picked, else the user, else the first */
int shownPlayer(const State& s, int count, int me);
/** A on the action in focus: what to do (Cancel when nothing: a disabled one) */
Action pick(const State& s, const std::vector<Item>& list);

/** the presses right after opening are the ones that opened it (or a boost on the mouse), never for the menu */
constexpr int64_t kFreshMs = 150;
/** Escape, once per press. The press that opened the pause is still down when ours shows: it counts only after the key
 *  was up (it once resumed at once, so the pause closed by itself again and again). `down`: the key is down now,
 *  `tapped`: a press came in this frame (it may be up again already). */
bool escape(State& s, bool down, bool tapped, int64_t now);
/** the player's forfeit key (keys.h) is held for ours: only a press that began after ours opened */
bool forfeitHeld(State& s, bool down);
/** the pause needs this key itself (move, pick, resume): it can not be the forfeit's there */
bool pauseUses(const std::string& key);

/** Rocket League's top menu changed. Returns true when ours should show again (back at the root after the
 *  settings). An empty top (no menu) while ours shows or is away: the menu is gone (the game resumed). */
bool topChanged(State& s, const std::string& top, int64_t now);

/** asked to resume: ours goes, Rocket League closes its menu */
void resuming(State& s, int64_t now);
/** the settings: ours steps aside until Rocket League's menu is back at the root */
void away(State& s, int64_t now);
void close(State& s);

/** the buttons ours keeps from Rocket League's menus now */
bool takesInput(const State& s);

// ---- the controller through Rocket League: the buttons it gives its menus (GFxMoviePlayer.FilterButtonInput) while
// ours shows. Every controller Rocket League knows arrives there with Xbox names (a PlayStation controller's Cross is
// "XboxTypeS_A", Options "XboxTypeS_Start"); XInput sees only Xbox controllers.
enum class Btn { None, Up, Down, Left, Right, A, B, Start, LB, RB, LT, RT };
/** a button name of Rocket League's input as ours (None: a key of the keyboard, the mouse, anything else) */
Btn buttonOf(const std::string& name);
/** is it the left stick (Rocket League turns it into up / down / left / right for its menus) */
bool isStick(const std::string& name);
constexpr uint8_t kPressed = 0, kReleased = 1, kRepeat = 2;  // EInputEvent

/** the seconds played: the clock counts down from the match's length, overtime counts on */
float played(int gameTime, int secondsRemaining, bool overtime, float overtimePlayed);
/** is ours on the screen? */
bool visible(const State& s);

// ---- the shots page: where each team shot, scored and saved (from the game's stat events and the ball's place)
enum class Stat { None, Shot, Goal, Save };
/** what a stat event of the game is, by its object's name ("Goal", "AerialGoal", "EpicSave", "Shot", ...; an own
 *  goal, an assist, a demolition and the rest are None) */
Stat statOf(const std::string& statName);

struct Mark {
	Stat stat = Stat::None;
	int team = 0;        // 0 blue, 1 orange
	float x = 0.f, y = 0.f;  // the ball's place on the field (Unreal units: x across, y along; blue's goal at -y)
	std::string who;     // the player's name
	float t = 0.f;       // game seconds played
	bool onGoal = false; // where it went on the goal it was aimed at is known (gx, gz)
	int speed = 0;
    std::string assist;
	float gx = 0.f, gz = 0.f;  // across the goal (-kGoalHalfW..kGoalHalfW, seen from the shooter: left negative) and up
};
constexpr float kGoalHalfW = 892.755f;
constexpr float kGoalH = 642.775f;
constexpr float kGoalY = 5120.f;
/** where on the goal a ball at (x, y, z) moving (vx, vy, vz) crosses the goal line of the goal `team` attacks (blue,
 *  0, attacks +y), under gravity; false when it goes away from that goal or comes down long before. A goal's own
 *  place (the ball in the net) is taken as it is. gx is seen from the shooter (left negative). */
bool goalPoint(int team, float x, float y, float z, float vx, float vy, float vz, bool scored, float& gx, float& gz);
constexpr size_t kMaxMarks = 200;
/** keeps a mark (at most kMaxMarks, the oldest go); a shot that becomes a goal a moment later is kept once, as the
 *  goal */
void addMark(std::vector<Mark>& list, const Mark& m);

struct Player;
/** the goals the score shows that the marks do not have yet (the game's stat events may not come): one goal mark
 *  for each goal a player has more than at the last look. `seen`: each player's goals then (a player seen for the
 *  first time counts from where they are, so a plugin loaded mid-match adds nothing old). A goal the stat events
 *  already marked (same player, within 6 seconds) is not marked again. */
void scoreGoals(std::vector<Mark>& marks, std::map<std::string, int>& seen, const std::vector<Player>& players, float t);

/** what the menu shows (filled on the game thread from the match) */
struct Player {
	std::string name;
	int team = 0, score = 0, goals = 0, assists = 0, saves = 0, shots = 0;
	bool me = false, bot = false;
	// the player's own match (report::Heat of their car): where they drove, kilometres, km/h, boost used, air time
	std::vector<uint32_t> heat;
	int heatSamples = 0;
	float km = 0.f, kmh = 0.f, boostUsed = 0.f, airSecs = 0.f;
};
struct Counts { int saves = 0, assists = 0; };
void scoreDetails(std::vector<Mark>& marks, std::map<std::string,Counts>& seen,
                  const std::vector<Player>& players, float t, int speed);
struct Snap {
	std::vector<Player> players;
	int score[2] = {0, 0};
	int secs = 0;
	bool ot = false, ended = false;
	int myTeam = 0;
	std::vector<Mark> marks;
	std::string names[2];
	uint32_t cols[2] = {0x2f6fe0, 0xf08a24};
};
/** the next ranked match as the menu shows it after the game (next_match.h's stage) */
struct Next {
	int stage = 0;  // 0 off, 1 offer, 2 asked, 3 search, 4 found
	std::string head, sub;
	int64_t since = 0, waitMs = 0;
};

const char* actionKey(Action a);  // "resume", "settings", ... (log, hub events)
const char* pageKey(Page p);
/** the label of an action / a page in the user's language */
std::string label(Action a, bool de);
/** the line under an action (the pause's rows): "Back into the match", ... */
std::string sublabel(Action a, bool de);
std::string pageLabel(Page p, bool de);

}  // namespace gamemenu
}  // namespace rlcc
