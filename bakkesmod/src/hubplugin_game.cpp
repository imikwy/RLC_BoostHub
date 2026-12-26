// RL Career Hub's plugin once more (game thread): it keeps every picture it has loaded (the scoreboard's photos, the
// banners of the goal replay) by the player's name until Rocket League closes. In ranked everybody has a profile
// picture, in a club's match their face: whoever was seen with one kept it in the other (seen 2026-12-26). Its pictures
// go only with the plugin itself, so the core asks for "hub-pictures" before a match in which somebody needs another
// one than last time, and the plugin is loaded anew.
//
// Loaded anew it starts with its settings at their defaults, not with the player's (checked: rlcareer_scorebug,
// rlcareer_match_card, rlcareer_titles ... went back). So every rlcareer_ setting of BakkesMod's config.cfg is read
// before, and put back once it is there again.
#include "plugin.h"
#include "util.h"

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

namespace {
constexpr const char* kProbe = "rlcareer_photos";  // there while the plugin is loaded
constexpr int64_t kBackMs = 400, kGiveUpMs = 8000;
}  // namespace

void RLCareerCore::handleHubPictures() {
	if (hubAgainAt_) return;  // on its way already
	if (cvarManager->getCvar(kProbe).IsNull()) return logLine("hub pictures: RL Career Hub's plugin is not loaded");
	const auto config = readText(gameWrapper->GetBakkesModPath() / L"cfg" / L"config.cfg");
	hubSettings_.clear();
	for (const std::string& name : settingNames(config ? *config : std::string(), "rlcareer_")) {
		CVarWrapper c = cvarManager->getCvar(name);
		if (!c.IsNull()) hubSettings_.emplace_back(name, c.getStringValue());
	}
	if (hubSettings_.empty()) return logLine("hub pictures: its settings could not be read, left as it is");
	hubAgainAt_ = nowMs();
	cvarManager->executeCommand("plugin reload rlcareermode", false);
}

/** the settings go back as soon as the plugin has made them again */
void RLCareerCore::hubPicturesTick(int64_t now) {
	if (!hubAgainAt_ || now - hubAgainAt_ < kBackMs) return;
	if (cvarManager->getCvar(kProbe).IsNull()) {
		if (now - hubAgainAt_ > kGiveUpMs) hubAgainAt_ = 0, logLine("hub pictures: RL Career Hub's plugin did not come back");
		return;
	}
	int put = 0;
	for (const auto& s : hubSettings_) {
		CVarWrapper c = cvarManager->getCvar(s.first);
		if (!c.IsNull() && c.getStringValue() != s.second) c.setValue(s.second), put++;
	}
	logLine("hub pictures: RL Career Hub's plugin loaded anew, " + std::to_string(put) + " of " + std::to_string(hubSettings_.size()) + " settings put back");
	hubAgainAt_ = 0;
	hubSettings_.clear();
}

}  // namespace rlcc
