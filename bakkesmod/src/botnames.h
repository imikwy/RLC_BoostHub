// The right name on every bot of the hub's match, per team: the pure rules (botnames_game.cpp applies them in the
// game, the self test checks them).
//
// BakkesMod sets a player's name from a std::string one byte per character: every byte above 0x7F becomes a
// broken character, so "Kérian" shows as "K" + two boxes + "rian" (RL Career Hub's own plugin has the same
// problem). The names we set are therefore plain ASCII ("Kerian"), and a bot that already carries the broken form
// of a wanted name counts as that name and gets the plain one.
#pragma once

#include <string>
#include <vector>
#include <utility>

#include "json.h"

namespace rlcc {
namespace botnames {

/** the name as plain ASCII: Latin letters with accents become the letter ("é" -> "e", "ß" -> "ss"), other
 *  characters that are not ASCII go, spaces are tidied; can be empty */
std::string plain(const std::string& utf8);

/** how the game reads a name back that was set byte by byte (each byte above 0x7F one broken character) */
std::string asGameReads(const std::string& utf8);

// Match only labels supplied by the hub; a bracketed nickname is not a clan.
std::string chatSender(const std::string& sender, const std::vector<std::pair<std::string,std::string>>& names, bool show);

/** a player's line on Rocket League's own scoreboard: the name in the game, and what the line shows for it
 *  ("[1650] [GG] slipz": the MMR, then the name with the clan tag) */
struct BoardName {
	std::string name, shown;
};
/** reads the "board-names" command { list: [{ name, shown }] }: at most 8, only lines that end with the name */
std::vector<BoardName> boardNames(const Json& cmd);
/** the line for the player the game calls `current` (its 32 characters, or the plain form of the name); null: none */
const BoardName* boardName(const std::vector<BoardName>& list, const std::string& current);
/** the same where the game may call them by the name with the clan tag (the user always, applyCareerName), while the list
 *  has the one without: clans are the pairs { ordinary, tagged } */
const BoardName* boardName(const std::vector<BoardName>& list, const std::string& current, const std::vector<std::pair<std::string, std::string>>& clans);

struct Bot {
	int team = -1;      // 0 or 1
	std::string name;   // as the game has it now (UTF-8)
};
struct Rename {
	size_t bot = 0;     // index into the bots
	std::string name;   // the new name (ASCII)
};

/**
 * What to rename: every bot whose name does not belong to its side takes the next free name of its side; a bot with
 * the broken form of a wanted name keeps it, written plain. mine: the user's team-mates (the team myTeam), theirs:
 * the other team. In an order in which two bots never carry the same name (a swap goes over a passing name).
 */
std::vector<Rename> plan(const std::vector<Bot>& bots, int myTeam, const std::vector<std::string>& mine, const std::vector<std::string>& theirs);

}  // namespace botnames
}  // namespace rlcc
