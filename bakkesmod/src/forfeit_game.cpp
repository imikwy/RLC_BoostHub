// Bots give up (game thread, the notice on the render thread). The core sends a profile per team before the hub's
// offline match ("forfeit-profile"). In that match (never online, never freeplay) the plugin rolls after every goal
// and every 30 s of game time for each team with a profile that is behind (forfeit.h: the chance and the dice).
//
// When a team gives up: a notice ("nory gibt auf", or the team's vote 1/2 -> 2/2; at the spot chosen in the hub,
// top centre under the scoreboard by default: notices_game.cpp), and ~3 s later the match ends with the score it
// has. The end is the game's own: the clock is set just above zero (0.1 s, so the game itself counts down to 0:00
// and runs its normal "time is up" end) and the ball is dropped on the centre spot from a little height, so it
// lands at once: at 0:00 the game ends when the ball touches the ground, and from the centre spot no goal can fall
// in that moment. Only while the round is running (not during a goal replay or a kickoff countdown); tried again
// every 2 s, given up after 10 s. The match then ends exactly like one whose time ran out (bMatchEnded, the match
// winner, EventMatchEnded), so the hub reads the score as always. If the team that gave up scores back to a draw
// before the end, the forfeit is withdrawn (no overtime by us).
//
// The user may give up too (the profile's "you"): only in the game's pause (RL's own pause menu) and only while
// behind, an offer shows (the same spot): holding Square (X on Xbox) or F for 1.5 s gives up, the same way as a bot
// team (the user's team is blue). The match ends once the pause is closed, as a loss with the score it has.
//
// The profile is cleared when the match ends, when the match is left, and when the plugin unloads.
#include "imgui.h"

#include "plugin.h"
#include "notice_ui.h"
#include "ui_kit.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstdio>
#include <vector>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using namespace ui;
using Lock = std::lock_guard<std::recursive_mutex>;

namespace {
constexpr int kVoteStepMs = 700;     // one vote after the other in the notice
constexpr int kEndRetryMs = 2000;    // the end tried again after this
constexpr int kEndGiveUpMs = 10000;  // and given up after this
constexpr int kNoticeAfterMs = 2500; // the notice stays a moment after the match ended

const char* teamKey(int t) { return t == 1 ? "orange" : "blue"; }

struct Clock {
	float played = 0.f, remaining = 0.f;
	bool overtime = false;
};
Clock clockOf(ServerWrapper& sw) {
	Clock c;
	c.overtime = sw.GetbOverTime() != 0;
	if (sw.GetbUnlimitedTime()) {
		c.played = sw.GetTotalGameTimePlayed();
		c.remaining = 0.f;
	} else {
		c.remaining = std::max(0.f, sw.GetGameTimeRemaining());
		c.played = std::max(0.f, static_cast<float>(sw.GetGameTime()) - c.remaining);
	}
	return c;
}
}  // namespace

bool RLCareerCore::readScores(ServerWrapper& sw, int out[2]) {
	out[0] = out[1] = 0;
	ArrayWrapper<TeamWrapper> teams = sw.GetTeams();
	bool any = false;
	for (int i = 0; i < teams.Count(); i++) {
		TeamWrapper t = teams.Get(i);
		if (t.IsNull()) continue;
		int n = t.GetTeamNum();
		if (n < 0 || n > 1) continue;
		out[n] = t.GetScore();
		any = true;
	}
	return any;
}

void RLCareerCore::handleForfeitProfile(const Json& c) {
	forfeit::Profile p;
	std::string why;
	if (!forfeit::parse(c, &p, &why)) {
		logLine("forfeit: profile not read: " + why);
		return;
	}
	// a clear for another match (a plugin tidying up its own after the next match's profile came) leaves it alone
	if (!p.any() && ff_.any() && ff_.match >= 0 && p.match >= 0 && p.match != ff_.match) {
		logLine("forfeit: a clear for match " + std::to_string(p.match) + " ignored, the profile is for match " + std::to_string(ff_.match));
		return;
	}
	if (ffTeam_ >= 0) {
		logLine("forfeit: a new profile while a team gives up: kept for after this match");
	}
	{
		Lock lk(mx_);
		if (c["lang"].isString()) lang_ = c["lang"].str() == "en" ? "en" : "de";
	}
	ff_ = p;
	ffEvals_[0] = ffEvals_[1] = 0;
	ffTracking_ = false;
	std::string teams;
	for (int i = 0; i < 2; i++)
		if (p.team[i].on) {
			char b[160];
			std::snprintf(b, sizeof b, " %s (tolerance %.2f, perGoal %.3f, timeWeight %.2f, %zu names)", teamKey(i), p.team[i].tolerance, p.team[i].perGoal,
			              p.team[i].timeWeight, p.team[i].names.size());
			teams += b;
		}
	logLine("forfeit: profile for match " + std::to_string(p.match) + (p.any() ? ":" + teams : ": none (cleared)"));
}

void RLCareerCore::clearForfeit(const char* why) {
	if (ff_.any() || ffTeam_ >= 0) logLine(std::string("forfeit: profile cleared (") + why + ")");
	youOfferOff();
	ff_ = forfeit::Profile{};
	ffTracking_ = false;
	ffTeam_ = -1;
	ffYou_ = false;
	ffEnding_ = false;
	ffEvals_[0] = ffEvals_[1] = 0;
}

void RLCareerCore::forfeitMatchEnded(ServerWrapper& sw) {
	if (!ffTracking_ && ffTeam_ < 0) return;
	int score[2];
	readScores(sw, score);
	if (ffTeam_ >= 0 && ffEnding_) {
		Json p = Json::object();
		p.set("ev", "forfeit");
		p.set("match", ff_.match);
		p.set("team", teamKey(ffTeam_));
		Json s = Json::array();
		s.push(score[0]);
		s.push(score[1]);
		p.set("score", s);
		p.set("elapsed", static_cast<int>(std::lround(ffElapsed_)));
		if (ffYou_) p.set("you", true);
		box_.sendEvent("forfeit", p);
		logLine("forfeit: match " + std::to_string(ff_.match) + " ended " + std::to_string(score[0]) + ":" + std::to_string(score[1]) + ", " +
		        teamKey(ffTeam_) + " gave up after " + std::to_string(static_cast<int>(ffElapsed_)) + " s (event sent)");
		endNotice(true);
	} else if (ffTeam_ >= 0) {
		logLine("forfeit: the match ended on its own before the forfeit took effect: no forfeit event");
		endNotice(false);
	}
	clearForfeit("match ended");
}

void RLCareerCore::forfeitTick() {
	const int64_t now = nowMs();
	// the notice goes away a moment after it is done
	{
		Lock lk(mx_);
		if (notice_.on && notice_.doneAt && now - notice_.doneAt > kNoticeAfterMs) notice_.on = false;
	}
	closeNoticeWindowIfDone();
	if (!ff_.any() && ffTeam_ < 0) return;

	// only the hub's offline match: never online, never freeplay or training
	ServerWrapper sw = where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : ServerWrapper(0);
	if (sw.IsNull()) {
		if (ffTracking_) {
			if (ffEnding_) logLine("forfeit: the match was left before its end was seen: no forfeit event");
			endNotice(false);
			clearForfeit("left the match");
		}
		return;
	}
	int score[2];
	if (!readScores(sw, score)) return;
	Clock clk = clockOf(sw);

	if (sw.GetbMatchEnded()) {
		forfeitMatchEnded(sw);
		return;
	}

	if (!ffTracking_) {  // the match is here: from now on goals and the clock count
		ffTracking_ = true;
		ffLast_[0] = score[0];
		ffLast_[1] = score[1];
		ffNextEval_ = (std::floor(clk.played / forfeit::kEvalEvery) + 1.f) * forfeit::kEvalEvery;
		logLine("forfeit: watching match " + std::to_string(ff_.match) + " at " + std::to_string(score[0]) + ":" + std::to_string(score[1]));
	}

	if (ffTeam_ >= 0) {
		forfeitEnding(sw, score, now);
		return;
	}
	if (youForfeitCheck(sw, score, clk.played, now)) return;

	// when to roll: after a goal, and every 30 s of game time (not in overtime: nobody is behind there)
	bool goal = score[0] != ffLast_[0] || score[1] != ffLast_[1];
	ffLast_[0] = score[0];
	ffLast_[1] = score[1];
	bool timed = false;
	if (!clk.overtime && clk.played >= ffNextEval_) {
		timed = true;
		while (ffNextEval_ <= clk.played) ffNextEval_ += forfeit::kEvalEvery;
	}
	if (!goal && !timed) return;
	float elapsed = sw.GetbUnlimitedTime() ? 0.f : forfeit::elapsedFraction(clk.played, clk.remaining, clk.overtime);
	for (int i = 0; i < 2; i++) {
		const forfeit::Team& t = ff_.team[i];
		int deficit = score[1 - i] - score[i];
		float p = forfeit::chance(deficit, t, elapsed);
		if (p <= 0.f) continue;
		int n = ffEvals_[i]++;
		double r = forfeit::roll(t.seed, n);
		bool gives = r < p;
		char b[200];
		std::snprintf(b, sizeof b, "forfeit: %s %d:%d (%s, %.0f s played, %d behind): p %.3f, roll #%d %.3f -> %s", teamKey(i), score[0], score[1],
		              goal ? "goal" : "30 s", clk.played, deficit, p, n, r, gives ? "GIVES UP" : "plays on");
		logLine(b);
		if (gives) {
			startForfeit(i, clk.played);
			return;
		}
	}
}

void RLCareerCore::startForfeit(int team, float played, bool you) {
	ffTeam_ = team;
	ffYou_ = you;
	ffAt_ = nowMs();
	ffEnding_ = false;
	ffElapsed_ = played;
	const forfeit::Team& t = ff_.team[team];
	const std::vector<std::string>& names = you ? ff_.youNames : t.names;
	const std::string line = you ? forfeit::youLine(names.size(), lang_de()) : forfeit::giveUpLine(t, team, lang_de());
	{
		Lock lk(mx_);
		notice_ = Notice{};
		notice_.on = true;
		notice_.team = team;
		notice_.names = names;
		notice_.at = ffAt_;
		notice_.line = line;
	}
	logLine("forfeit: " + (you ? forfeit::youLine(names.size(), false) : forfeit::giveUpLine(t, team, false)) + " (match " + std::to_string(ff_.match) + "), the match ends in " +
	        std::to_string(forfeit::kNoticeMs / 1000) + " s");
	showNoticeWindow();
}

void RLCareerCore::showNoticeWindow() {
	// the notice needs our window open (no editor in it, no input taken)
	bool open;
	{
		Lock lk(mx_);
		open = ed_.menuOpen;
		if (!open) noticeWindow_ = true;
	}
	if (!open) cvarManager->executeCommand("togglemenu " + std::string(kMenuName), false);
}

void RLCareerCore::forfeitEnding(ServerWrapper& sw, const int score[2], int64_t now) {
	// the game is paused (the user gave up in the pause menu): the match ends once the pause is closed
	const bool paused = gamePausedNow();
	{
		Lock lk(mx_);
		notice_.waitPause = paused && ffYou_;
	}
	if (paused) {
		if (ffEnding_) ffEndAt_ = now;  // the time to give up on the end starts again after the pause
		if (now - ffAt_ >= forfeit::kNoticeMs) ffAt_ = now - forfeit::kNoticeMs;
		return;
	}
	if (!ffEnding_) {
		if (now - ffAt_ < forfeit::kNoticeMs) return;
		if (score[1 - ffTeam_] - score[ffTeam_] < 1) {  // they scored back meanwhile: no forfeit (and no overtime)
			logLine("forfeit: withdrawn, " + std::string(teamKey(ffTeam_)) + " is no longer behind");
			endNotice(false);
			ffTeam_ = -1;
			return;
		}
		if (!sw.GetbRoundActive()) return;  // a goal replay or a kickoff countdown: wait for play
		ffEnding_ = true;
		ffEndAt_ = now;
		ffEndTry_ = 0;
	}
	if (now - ffEndAt_ > kEndGiveUpMs) {
		logLine("forfeit: the match did not end (" + std::to_string(score[0]) + ":" + std::to_string(score[1]) + "), given up; it plays on");
		endNotice(false);
		ffTeam_ = -1;
		ffEnding_ = false;
		return;
	}
	if (ffEndTry_ > 0 && now - ffLastTry_ < kEndRetryMs) return;
	if (!sw.GetbRoundActive()) return;
	ffLastTry_ = now;
	ffEndTry_++;
	// the game counts down to 0:00 itself (its own "time is up"), the ball lands on the centre spot at once
	sw.SetGameTimeRemaining(0.1f);
	sw.SetSecondsRemaining(1);
	BallWrapper ball = sw.GetBall();
	if (!ball.IsNull()) {
		ball.SetLocation(Vector(0.f, 0.f, 112.f));
		ball.SetVelocity(Vector(0.f, 0.f, 0.f));
		ball.SetAngularVelocity(Vector(0.f, 0.f, 0.f), false);
	}
	logLine("forfeit: ending the match at " + std::to_string(score[0]) + ":" + std::to_string(score[1]) + " (try " + std::to_string(ffEndTry_) + ")");
}

// ------------------------------------------------------------------ the user gives up (game thread)

void RLCareerCore::youKey(void* params) {
	if (!params) return;
	// GameViewportClient_TA.HandleKeyPress(int ControllerId, name Key, byte EventType, ...): EventType 0 press, 1 release
	const unsigned char* p = static_cast<const unsigned char*>(params);
	int key = *reinterpret_cast<const int*>(p + 4);
	unsigned char type = p[12];
	if (key <= 0) return;
	// the next ranked match (nextmatch_game.cpp): in free play by the scoreboard key (Square/X is the powerslide there)
	const bool free = where_ == Where::Freeplay;
	const bool nextKey = free ? (key == freeKeys_[0] || key == freeKeys_[1]) : (key == searchKeys_[0] || key == searchKeys_[1]);
	if (nextKey && (type == 0 || type == 1)) nextMatchKey(key, type == 0);
	if (key != youKeys_[0] && key != youKeys_[1]) return;
	if (!youOffer_ && !youWatch_) return;
	if (type == 0) youKeyDown_ = true;
	else if (type == 1) youKeyDown_ = false;
}

void RLCareerCore::youKeysFind() {
	if (youKeys_[0] >= 0) return;
	// the player's keys to give up (keys.h; by default Square (X) on a PlayStation controller and F)
	keys::Config k;
	{
		Lock lk(mx_);
		k = keys_;
	}
	youKeys_[0] = gameWrapper->GetFNameIndexByString(k.pad[keys::Forfeit]);
	youKeys_[1] = gameWrapper->GetFNameIndexByString(k.kb[keys::Forfeit]);
}

bool RLCareerCore::youForfeitCheck(ServerWrapper& sw, const int score[2], float played, int64_t now) {
	// only in the game's pause, only while behind, never while we hold the first kickoff
	bool menu;
	{
		Lock lk(mx_);
		menu = gm_.on;  // our menu has the forfeit in its pause, with the same keys (gamemenu_ui.cpp): no notice of its own then
	}
	const bool can = ff_.you && !menu && !khHolding_ && score[1] - score[0] >= 1 && gamePausedNow();
	if (!can) {
		youOfferOff();
		return false;
	}
	youKeysFind();
	if (!youOffer_) {
		youOffer_ = true;
		youKeyDown_ = false;
		youHoldSince_ = 0;
		{
			Lock lk(mx_);
			notice_ = Notice{};
			notice_.kind = Notice::Offer;
			notice_.on = true;
			notice_.team = 0;
			notice_.at = now;
		}
		showNoticeWindow();
		logLine("forfeit: the offer shows (paused, " + std::to_string(score[0]) + ":" + std::to_string(score[1]) + ")");
	}
	bool held = youKeyDown_;
	for (int k : youKeys_)
		if (k > 0 && gameWrapper->IsKeyPressed(k)) held = true;
	if (!held) youHoldSince_ = 0;
	else if (!youHoldSince_) youHoldSince_ = now;
	{
		Lock lk(mx_);
		notice_.holdSince = youHoldSince_;
	}
	if (youHoldSince_ && now - youHoldSince_ >= forfeit::kYouHoldMs) {
		youOffer_ = false;
		youHoldSince_ = 0;
		youKeyDown_ = false;
		startForfeit(0, played, true);
		return true;
	}
	return false;
}

void RLCareerCore::youOfferOff() {
	if (!youOffer_) return;
	youOffer_ = false;
	youHoldSince_ = 0;
	youKeyDown_ = false;
	Lock lk(mx_);
	if (notice_.on && notice_.kind == Notice::Offer) notice_.on = false;
}

void RLCareerCore::endNotice(bool ended) {
	Lock lk(mx_);
	if (!notice_.on) return;
	notice_.doneAt = nowMs();
	notice_.ended = ended;
	if (!ended) notice_.on = false;  // withdrawn or failed: away at once
}

void RLCareerCore::closeNoticeWindowIfDone() {
	bool close = false;
	{
		Lock lk(mx_);
		if (noticeWindow_ && !igOn_ && !notice_.on && nm_.stage == nextmatch::Stage::Off && gms_.shown == gamemenu::Shown::Closed && !(board_.on && boardLive_.show) && !(stream_.on && streamShow_) && !(casterOn_ && casterShow_)) {
			noticeWindow_ = false;
			close = ed_.menuOpen && !ed_.open;
		}
	}
	if (close) cvarManager->executeCommand("togglemenu " + std::string(kMenuName), false);
}

// ------------------------------------------------------------------ the notice (render thread, under mx_)

void RLCareerCore::renderNotice() {
	if (!notice_.on) return;
	if (notice_.kind == Notice::Kickoff) {  // hold the first kickoff (kickoff_game.cpp)
		renderKickoffNotice();
		return;
	}
	if (notice_.kind == Notice::Offer) {
		renderOfferNotice();
		return;
	}
	const int64_t t = nowMs() - notice_.at;
	const bool de = lang_de();
	const int of = static_cast<int>(notice_.names.size());
	const bool vote = of >= 2;
	const int votes = vote ? std::min(of, 1 + static_cast<int>(t / kVoteStepMs)) : 0;
	const bool decided = !vote || votes >= of;
	const ImU32 team = notice_.team == 1 ? rgb(kOrange) : rgb(kBlue);

	// fade in, and out once it is done
	float alpha = std::min(1.f, t / 250.f);
	if (notice_.doneAt) alpha *= std::max(0.f, 1.f - (nowMs() - notice_.doneAt - (kNoticeAfterMs - 400)) / 400.f);
	if (alpha <= 0.f) return;

	const std::string title = de ? "AUFGABE" : "FORFEIT";
	const std::string main = decided ? notice_.line : forfeit::voteLine(notice_.team, votes, of, de);
	const std::string sub = notice_.ended       ? (de ? "Spiel beendet" : "Match over")
	                        : notice_.waitPause ? (de ? "Pause schliessen, dann endet das Spiel" : "Close the pause and the match ends")
	                                            : (de ? "Das Spiel endet mit dem aktuellen Stand" : "The match ends with the current score");
	// "AUFGABE" with the team's dot, the line, the votes, the names (or what happens), the time until the end
	NoticeBlock b(noticeStyle(), alpha);
	b.title(title, rgb(kGold), team);
	b.gap(4.f);
	b.headline(main, rgb(kText));
	if (vote) {  // one pip per player, filling up as they vote
		std::vector<float> fill;
		for (int i = 0; i < of; i++) fill.push_back(i < votes ? std::min(1.f, (t - i * kVoteStepMs) / 250.f) : 0.f);
		b.gap(12.f);
		b.pips(fill, team);
	}
	std::string names;
	for (int i = 0; i < of; i++) names += (i ? "  ·  " : "") + notice_.names[static_cast<size_t>(i)];
	b.gap(8.f);
	b.sub(vote ? names : sub, rgb(kText, 0.85f));
	b.gap(12.f);
	b.bar(notice_.doneAt ? 0.f : std::max(0.f, 1.f - t / static_cast<float>(forfeit::kNoticeMs)), rgb(kGold));
	drawNotice(b);
}

void RLCareerCore::renderOfferNotice() {
	const int64_t now = nowMs();
	const bool de = lang_de();
	const float alpha = std::min(1.f, (now - notice_.at) / 200.f);
	const float hold = notice_.holdSince ? std::min(1.f, (now - notice_.holdSince) / static_cast<float>(forfeit::kYouHoldMs)) : 0.f;
	// "AUFGEBEN", "Hold Square (X) or F", what it means, and a bar that fills while the key is held
	NoticeBlock b(noticeStyle(), alpha);
	b.title(de ? "AUFGEBEN" : "FORFEIT", rgb(kGold), rgb(kBlue));
	b.gap(4.f);
	b.headline(forfeit::offerLine(de, keys::label(keys_, keys::Forfeit, de)), rgb(kText));
	b.gap(8.f);
	b.sub(de ? "Zählt als Niederlage mit dem aktuellen Stand" : "Counts as a loss with the current score", rgb(kText, 0.85f));
	b.gap(12.f);
	b.bar(hold, rgb(kBlue));
	drawNotice(b);
}

}  // namespace rlcc
