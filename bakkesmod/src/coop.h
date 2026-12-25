// Co-op (the core's plugin "coop"): a friend plays in the user's match over the hub's own tunnel. The pure part
// (the command, the Unreal commands, the result, who goes to which team), so the self test can check it; the game
// side is coop_game.cpp.
//
// The core sends one command, "coop", with an "action":
//   host   { match, teamSize (1-3), humans (2..teamSize), orangeHumans (0..), map, tags, timeout }
//          make this game the LAN server of the match: once the game is in the menu or free play,
//          "open <map>?Playtest?game=TAGame.GameInfo_Soccar_TA?GameTags=PlayerCount<n>[,<tags>]?...?Lan?Listen".
//          The game's own bots never fill the match (bFillWithAI off as soon as it is there); the bots come from
//          RLBot. The humans are kept together on blue, but for orangeHumans of them: a friend at another club of
//          the career plays against the host (they pick orange themselves; the host only never moves them).
//   join   { match, port, team, timeout }  once in the menu or free play: "start 127.0.0.1:<port>/?Lan" (the hub's
//          tunnel there leads to the host's game); in the team menu onto `team` (0 blue, the default; 1 orange)
//   start  { match, how, seconds }   the host starts the match once everyone is in:
//                                    how = "reset" (default: 0:0, the full clock, a fresh kickoff, the game's own
//                                    SetScoreAndTime) | "round" (scores and clock by hand, StartNewRound) |
//                                    "countdown" (only the countdown)
//   stop   { match }                 forget it (the match was left, cancelled)
// status.json says { coop: { role, match, phase, why, humans, bots, blue, orange, names, seconds, overtime } }.
// When the hosted match ends, the plugin sends the event "coop-result" { match, blue, orange, overtime, players }.
#pragma once

#include <string>
#include <vector>

#include "json.h"

namespace rlcc {
namespace coop {

constexpr int kDefaultPort = 7777;
constexpr int kDefaultTimeoutS = 300;
constexpr int kDefaultSeconds = 300;

struct Order {
	std::string action;  // host | join | start | stop
	int match = -1;
	int teamSize = 2;
	int humans = 2;  // host: the humans the match waits for (the host too)
	int orangeHumans = 0;  // host: of them, the ones who play for orange (friends at the other club)
	int team = 0;    // join: the team we play for (0 blue, 1 orange)
	std::string map = "Stadium_P";
	std::string tags;  // host: more game tags (letters, digits, commas), "" none
	bool lan = false;  // host: Rocket League's own LAN match (its settings carry our password), else the "open" command
	int port = kDefaultPort;
	std::string how = "reset";
	int seconds = kDefaultSeconds;
	int timeoutS = kDefaultTimeoutS;
	// host and join: seconds after the end until this game goes to its own free play (0: it stays on the end screen)
	int freeplayS = 0;
};

/** a map name we may put into an Unreal command: letters, digits and "_" */
bool safeMapName(const std::string& m);

/** reads a "coop" command; false (and why) when it is not one we can run */
bool parse(const Json& cmd, Order* out, std::string* why);

/** the match's LAN password, the same for the host and the friend (from the match number) */
std::string password(const Order& o);

/** the Unreal command that makes this game the LAN server of a soccar match for teamSize v teamSize */
std::string hostCommand(const Order& o);
/** the Unreal command that joins the match through the hub's tunnel on this PC */
std::string joinCommand(const Order& o);
/** a login's options with the password the game wants in place of ours; "" when the login does not have ours (or needs nothing) */
std::wstring loginOptions(const std::wstring& options, const std::wstring& ours, const std::wstring& wanted);

/** the address of the game a lobby starts by itself after a match, without the rules (game tags) the player once saved for
 *  private matches: only the player count and our own tags stay; "" when there is nothing to take out */
std::wstring ownRules(const std::wstring& url, const std::wstring& ours);

/** may the host or join command run now? only in the menu or free play (never in a match or online) */
bool canTravel(const std::string& where);

/** a player's line of the scoreboard */
struct Line {
	std::string name;
	int team = 0;
	bool bot = false;
	int score = 0, goals = 0, assists = 0, saves = 0, shots = 0;
};
/** the event's body when the match ended */
Json result(int match, int blue, int orange, bool overtime, const std::vector<Line>& lines);

/** which humans to move: the indexes of humans on orange while blue has room (the humans play together on blue), but
 *  for the first `orangeHumans` humans on orange (they play there on purpose: a friend at the other club) */
std::vector<int> humansToBlue(const std::vector<Line>& lines, int teamSize, int orangeHumans = 0);

/** the humans and bots in the match: { humans, bots } (spectators are not passed in) */
struct Count {
	int humans = 0, bots = 0;
};
Count count(const std::vector<Line>& lines);

}  // namespace coop
}  // namespace rlcc
