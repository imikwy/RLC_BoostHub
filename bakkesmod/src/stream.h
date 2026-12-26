// The stream overlay: while the user streams in the Social Hub (core plugin creator-hub), Rocket League shows a
// red LIVE badge, the viewers and the stream's chat at one spot of the screen. The core sends the "stream" command
// every few seconds while the stream runs (title, viewers, the last chat lines, the user's choices from the hub's
// settings) and once with `on: false` when it ends. In the hub's offline match the plugin sends the score back as
// the "stream-score" event whenever it changes, so the chat reacts to a goal while it happens.
//
// Pure logic here (the command, the texts, the colours, the fading), so the self test can check it; the drawing and
// the score are stream_game.cpp.
#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "json.h"
#include "notices.h"

namespace rlcc {
namespace stream {

struct Line {
	int id = 0;            // the core's running number: a line seen before keeps its age
	std::string name;      // "" for a line of the stream itself (a follow, a sub, a raid)
	std::string text;
	std::string kind;      // "chat", "follow", "sub", "raid", "live", "end", or the moment ("goalFor", ...)
};

/** where the overlay shows (in a co-op match a friend joined too: their game calls it online, it is the hub's) */
enum class Where { All, Matches };

struct Profile {
	bool on = false;
	std::string title;
	int viewers = 0;
	std::vector<Line> lines;        // oldest first, at most kMaxLines
	notices::Pos pos = notices::Pos::TopLeft;
	int dx = 0, dy = 0;             // moved from that spot, in percent of the screen (-50 .. 50; right and down: more)
	float scale = 1.f;              // "small" 0.85, "medium" 1, "large" 1.2
	bool showViewers = true;
	bool showTitle = false;
	bool showChat = true;
	int maxLines = 6;               // chat lines shown at once (2 .. 10)
	int lineSeconds = 14;           // a chat line fades out after this long (5 .. 60)
	Where where = Where::All;
};

constexpr int kMaxLines = 30;
constexpr int kTextMax = 160;  // bytes of a chat line the plugin keeps (cut at a whole character)

/** does the overlay show here? `match`: in a match of the hub's (offline, or a co-op match joined as a friend, which
 *  Rocket League calls online); `practice`: in free play or training. Any other online match: neither */
bool shows(Where w, bool match, bool practice);

/** reads a "stream" command; `on: false` (or none) gives a profile that is off. false and `why` when it is not an
 *  object at all; unknown values fall back to the defaults (and `why` says which). */
bool parse(const Json& cmd, Profile* out, std::string* why);

/** where the overlay of w x h goes on a screen of sw x sh: its spot, moved by dx and dy, never off the screen */
notices::Spot place(const Profile& p, float sw, float sh, float w, float h);

/** "small" | "medium" | "large" -> 0.85 | 1 | 1.2 (anything else: 1) */
float scaleOf(const std::string& size);

/** "1,234" / "1.234" under 10'000, then "12.3K", "1.2M" */
std::string viewersText(int n, bool german);

/** a colour for a chatter's name, always the same for a name (eight readable colours) */
uint32_t nameColor(const std::string& name);

/** how visible a line `ageMs` old is with a life of `lifeSeconds`: 1, then fading over the last 1.5 s, then 0 */
float lineAlpha(int64_t ageMs, int lifeSeconds);

/** a UTF-8 text cut to at most `maxBytes`, never inside a character ("…" appended when cut) */
std::string cut(const std::string& utf8, size_t maxBytes);

/** the score of the hub's match as the user sees it: their own team first */
struct Score {
	int my = 0, their = 0;
	bool ot = false, ended = false;
	bool guest = false;  // a friend in a co-op match: no match of their own career
	bool operator==(const Score& o) const { return my == o.my && their == o.their && ot == o.ot && ended == o.ended && guest == o.guest; }
	bool operator!=(const Score& o) const { return !(*this == o); }
};
/** the "stream-score" event's payload */
Json scoreEvent(const Score& s, bool start);

}  // namespace stream
}  // namespace rlcc
