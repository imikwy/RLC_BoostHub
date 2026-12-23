// Bots' quick chat in Rocket League's chat feed (game thread, from tick() through handleCommand).
//
// The Bots plugin's relay (core/plugins/bot-tuning/relay) picks a line for a bot ("I got it!", "Nice shot!") and
// writes a "bot-chat" command straight into our inbox: { name, team, text, teamOnly, at }. Here it goes into the
// game's chat feed under the bot's name, team-mates' calls with "[TEAM]" as in Rocket League.
//
// The way in is BakkesMod's chat line (LogToChatbox), which shows in every offline match. The game's own chat call
// (ChatMessage_TA on the local controller with the bot's PRI) is only a choice (rlcc_botchat_method "game"): it
// is a call the server makes to a client, and with it players saw no bot line at all, so it is not the default.
// Only in an offline match (the hub's), never online. A line that waited too long (the game was busy loading) is
// dropped: a late "I got it!" is worse than none. What happens is logged once per match, so a missing chat can be
// followed in bakkesmod.log.
#include "plugin.h"
#include "botnames.h"
#include <algorithm>
#include <map>
#include <fstream>
#include <filesystem>
#include "quick_words.h"
#include "util.h"

#include <windows.h>
#include <xinput.h>
#include <cctype>
#include <cstring>

#include "bakkesmod/wrappers/includes.h"
#include "bakkesmod/wrappers/Engine/EnumWrapper.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int64_t kStaleMs = 4000;    // older lines are dropped
constexpr size_t kTextMax = 120;      // bytes of a line we show (cut at a whole character)
constexpr int64_t kCoopChatGapMs = 600;  // co-op host: at most one bot line in this time

std::string lower(std::string s) {
	for (auto& ch : s) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
	return s;
}

std::string cutUtf8(const std::string& s, size_t max) {
	if (s.size() <= max) return s;
	size_t n = max;
	while (n > 0 && (static_cast<unsigned char>(s[n]) & 0xC0) == 0x80) n--;  // not inside a character
	return s.substr(0, n);
}

/** the game's value for a chat channel by its label ("EChatChannel_Team"), or `def` */
unsigned char channel(const char* label, unsigned char def) {
	try {
		EnumWrapper e = EnumWrapper::GetChatChannels();
		if (!e.IsNull()) return e.GetEnumValue(label);
	} catch (...) {
	}
	return def;
}
}  // namespace

namespace {
std::string quickNick(const std::string& name) {
	if (name.empty() || name.front() != '[') return name;
	auto end = name.find("] ");
	return end != std::string::npos && end + 2 < name.size() ? name.substr(end + 2) : name;
}

struct FStringRaw {
	wchar_t* data;
	int32_t count, max;
};
/** a chat line as Rocket League's HUD gets it (HUDBase_TA.OnChatMessage's FChatMessage, its first fields) */
struct ChatRaw {
	int32_t team;
	int32_t pad;
	FStringRaw name;
	FStringRaw message;
};
// OnChatMessage takes a const FString. Keep its temporary replacement alive
// through the call and restore the game's descriptor before the caller frees it.
struct ChatLabel {
	FStringRaw original;
	uobj::TempString display;
};
thread_local std::map<void*, ChatLabel> chatLabels;

std::string readF(const FStringRaw& s) {
	if (!s.data || s.count <= 0 || s.count > 400) return "";
	std::wstring w(s.count - 1, L'\0');
	if (!w.empty() && !uobj::read(s.data, w.data(), w.size() * sizeof(wchar_t))) return "";
	return toUtf8(w);
}
}  // namespace

/**
 * The team colour of the bots' lines: BakkesMod's chat line (LogToChatbox) reaches Rocket League's chat
 * (GFxData_Chat_TA.OnChatMessage, found in the game: the line of ours went through it, team 0 first, then the name)
 * as a message of team 0, so every bot line was blue (testers: an orange bot's "Nice shot!" in blue). Before the
 * chat shows it, a line that is one of ours (the same sender and text, a moment ago) gets its bot's team. The layout
 * is checked before anything is written (a team of -1..3, two readable texts), and the first lines are logged, so a
 * game build that changed it shows in bakkesmod.log instead of breaking anything.
 */
void RLCareerCore::botChatHooks() {
	gameWrapper->HookEventWithCaller<ActorWrapper>("Function TAGame.GFxData_Chat_TA.OnChatMessage", [this](ActorWrapper, void* params, std::string) {
		const bool clan = !clanNames_.empty() && menuHere();
		if (!params || (bcPending_.empty() && !clan)) return;
		ChatRaw m{};
		std::memcpy(&m, params, sizeof m);
		if (m.team < -1 || m.team > 3) {
			botChatNote("layout-team", "the game's chat line does not start with a team (" + std::to_string(m.team) + "): bot lines keep BakkesMod's colour");
			return;
		}
		const std::string name = readF(m.name);
		const std::string text = bcPending_.empty() ? "" : readF(m.message);
		const bool quick = !qc_.token.empty() && std::any_of(bcPending_.begin(), bcPending_.end(), [&](const BcLine& line) {
			return line.sender == name && line.text == text && nowMs() - line.at <= 3000;
		});
		if (clan && !name.empty()) {
			const auto display = botnames::chatSender(name, clanNames_, clanChat_ && !quick);
			if (display != name) {
				auto entry = chatLabels.emplace(params, ChatLabel{m.name, uobj::TempString(fromUtf8(display))});
				if (entry.second) entry.first->second.display.fill(&static_cast<ChatRaw*>(params)->name);
			}
		}
		if (bcPending_.empty()) return;
		if (bcSeen_ < 3) bcSeen_++, logLine("bot chat: the game's chat line: team " + std::to_string(m.team) + ", \"" + name + "\": \"" + text + "\"");
		if (name.empty() || text.empty()) return;
		const int64_t now = nowMs();
		for (auto it = bcPending_.begin(); it != bcPending_.end(); ++it) {
			if (now - it->at > 3000) continue;
			if (it->sender != name || it->text != text) continue;
			if (m.team != it->team) {
				static_cast<ChatRaw*>(params)->team = it->team;
				botChatNote("colour", "bot lines get their team's colour (" + name + ": team " + std::to_string(it->team) + ")");
			}
			bcPending_.erase(it);
			break;
		}
	});
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GFxData_Chat_TA.OnChatMessage", [](ActorWrapper, void* params, std::string) {
		auto it = chatLabels.find(params);
		if (it == chatLabels.end()) return;
		static_cast<ChatRaw*>(params)->name = it->second.original;
		chatLabels.erase(it);
	});
}

void RLCareerCore::botChatNote(const std::string& key, const std::string& line) {
	if (botChatNoted_.insert(key).second) logLine("bot chat: " + line);
}

void RLCareerCore::handleBotChat(const Json& c) {
	const std::string name = c["name"].str();
	const int id = c["quickId"].asInt(-1);
	const std::string text = !qc_.token.empty() && id >= 0 && id < 20 ? qc_.words[id] : cutUtf8(c["text"].str(), kTextMax);
	if (name.empty() || text.empty()) return;
	const double at = c["at"].asNumber(0);
	if (at > 0 && nowMs() - static_cast<int64_t>(at) > kStaleMs) {
		botChatNote("stale", "a line came " + std::to_string(nowMs() - static_cast<int64_t>(at)) + " ms late and was dropped");
		return;
	}
	if (gameWrapper->IsInOnlineGame()) return;
	if (where_ != Where::Offline) {
		botChatNote("where", std::string("a line came outside a match (") + whereName(where_) + "), dropped");
		return;
	}
	const bool teamOnly = c["teamOnly"].asBool(false);
	const int team = c["team"].asInt(-1);

	std::string method = "chatbox";
	try {
		CVarWrapper cv = cvarManager->getCvar("rlcc_botchat_method");
		if (!cv.IsNull()) method = cv.getStringValue();
	} catch (...) {
	}

	if (method == "game" && qc_.token.empty()) {
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		PlayerControllerWrapper pc = gameWrapper->GetPlayerController();
		if (!sw.IsNull() && !pc.IsNull()) {
			// the bot's PRI: its exact name (as RLBot gave it), else the same name in other case; same team where known
			PriWrapper found(0);
			ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
			const std::string want = lower(name);
			for (int pass = 0; pass < 2 && found.IsNull(); pass++) {
				for (int i = 0; i < pris.Count(); i++) {
					PriWrapper p = pris.Get(i);
					if (p.IsNull()) continue;
					UnrealStringWrapper n = p.GetPlayerName();
					if (n.IsNull()) continue;
					std::string have = toUtf8(n.ToWideString());
					if (pass == 0 ? have != name : lower(have) != want) continue;
					if (team >= 0 && p.GetTeamNum() != team) continue;
					found = p;
					break;
				}
			}
			if (!found.IsNull()) {
				const unsigned char ch = teamOnly ? channel("EChatChannel_Team", 1) : channel("EChatChannel_Match", 0);
				pc.ChatMessage_TA(found, text, ch, 0);
				botChatNote("first", "first line through the game's chat call (" + name + ": " + text + ")");
				return;
			}
			if (botChatMissed_.insert(name).second)
				logLine("bot chat: no player \"" + name + "\" in this match, its lines go through the chat line");
		}
	}
	// co-op host: the friends' games see the line too (Wingzxyy: only the host saw the bots' chat). And not more
	// than one line in kCoopChatGapMs: a burst of lines on top of the match's traffic made the friends' game stutter.
	const bool coopHost = coopRole_ == "host" && (coopPhase_ == "playing" || coopPhase_ == "listening");
	if (coopHost) {
		const int64_t now = nowMs();
		if (now - coopChatAt_ < kCoopChatGapMs) {
			botChatNote("coop-gap", "co-op: lines closer than " + std::to_string(kCoopChatGapMs) + " ms are dropped (no burst over the network)");
			return;
		}
		coopChatAt_ = now;
	}
	// its team for the chat's colour (OnChatMessage below gives it to the line: BakkesMod's chat line is always blue)
	const auto nick = qc_.token.empty() ? name : quickNick(botnames::chatSender(name, clanNames_, false));
	const std::string sender = teamOnly ? "[TEAM] " + nick : nick;
	if (team == 0 || team == 1) {
		bcPending_.push_back({sender, text, team, nowMs()});
		if (bcPending_.size() > 16) bcPending_.erase(bcPending_.begin());
	}
	gameWrapper->LogToChatbox(text, sender);
	botChatNote("first", "first line in the chat feed (" + name + ": " + text + ")");
	if (coopHost) coopChatToFriends(name, text, team, teamOnly);

}

#include "quick_chat.inl"

void RLCareerCore::chatFrame(int64_t now) {
	if (now >= qc_.until || where_ != Where::Offline) qc_.group = -1;
	if (!pendingGgs_.empty()) {
		if (where_ != Where::Offline || gameWrapper->IsInOnlineGame() || now > pendingGgs_.front().at + 5000) {
			pendingGgs_.clear();
		} else if (now >= pendingGgs_.front().at) {
			auto line = pendingGgs_.front();
			pendingGgs_.erase(pendingGgs_.begin());
			line.at = now;
			line.sender = quickNick(botnames::chatSender(line.sender, clanNames_, false));
			bcPending_.push_back(line);
			if (bcPending_.size() > 16) bcPending_.erase(bcPending_.begin());
			gameWrapper->LogToChatbox(line.text, line.sender);
		}
	}
}

/**
 * Co-op host: a bot's line to the friends in the match. The game's chat call on a friend's own controller is a call
 * from the server to that friend's game, which shows it in their chat feed under the bot's name (only the host's own
 * controller does not show it: there the chat line above does). Team lines only to that team.
 */
void RLCareerCore::coopChatToFriends(const std::string& name, const std::string& text, int team, bool teamOnly) {
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull()) return;
	ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
	PriWrapper bot(0);
	const std::string want = lower(name);
	for (int i = 0; i < pris.Count() && bot.IsNull(); i++) {
		PriWrapper p = pris.Get(i);
		if (p.IsNull()) continue;
		UnrealStringWrapper n = p.GetPlayerName();
		if (n.IsNull() || lower(toUtf8(n.ToWideString())) != want) continue;
		if (team >= 0 && p.GetTeamNum() != team) continue;
		bot = p;
	}
	if (bot.IsNull()) {
		botChatNote("coop-nobot", "co-op: no player \"" + name + "\" in the match: the friends do not get its lines");
		return;
	}
	const int sent = coopChatToFriends(bot, text, team, teamOnly);
	if (sent) botChatNote("coop-first", "co-op: first bot line to " + std::to_string(sent) + " friend(s) (" + name + ": " + text + ")");
}

/** the same for a player already found (the host's own quick chat); how many friends got it (none in a match without) */
int RLCareerCore::coopChatToFriends(PriWrapper sender, const std::string& text, int team, bool teamOnly) {
	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull() || sender.IsNull()) return 0;
	ArrayWrapper<PriWrapper> pris = sw.GetPRIs();
	const unsigned char ch = teamOnly ? channel("EChatChannel_Team", 1) : channel("EChatChannel_Match", 0);
	int sent = 0;
	for (int i = 0; i < pris.Count(); i++) {
		PriWrapper p = pris.Get(i);
		if (p.IsNull() || p.GetbBot() || p.IsLocalPlayerPRI()) continue;
		if (teamOnly && p.GetTeamNum() != team) continue;
		CarWrapper car = p.GetCar();
		if (car.IsNull()) continue;
		PlayerControllerWrapper pc = car.GetPlayerController();
		if (pc.IsNull()) continue;
		pc.ChatMessage_TA(sender, text, ch, 0);
		sent++;
	}
	return sent;
}

}  // namespace rlcc
