// Small helpers without game access: files, time, text.
#pragma once

#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>
#include <vector>

namespace rlcc {

namespace fs = std::filesystem;

int64_t nowMs();
std::string isoNow();

std::optional<std::string> readText(const fs::path& file);
/** write next to the target, then rename over it: a reader never sees half a file */
bool writeTextAtomic(const fs::path& file, const std::string& text);
bool removeFile(const fs::path& file);

std::string toUtf8(const std::wstring& w);
std::wstring fromUtf8(const std::string& s);

/** lower case, accents and punctuation away: "Fennec (Away)" -> "fennec away" (for the search) */
std::string foldForSearch(const std::string& utf8);

/** a file name made from a package name: only letters, digits, "_" and "-" */
std::string safeFileStem(const std::string& name);

/** BakkesMod's menu keys from binds.cfg: lines like `bind F6 "togglemenu console2; "` on F1..F12 whose command is
 *  togglemenu. Returns {Windows key code (VK_F1 = 0x70 ...), command}. Without such lines: F2 settings, F6 console. */
struct MenuBind {
	int vk = 0;
	std::string command;
};
std::vector<MenuBind> parseMenuBinds(const std::string& bindsCfg);

/** the settings in BakkesMod's config.cfg whose names start with `prefix` (lines like `rlcareer_photos "1" //...`) */
std::vector<std::string> settingNames(const std::string& configCfg, const std::string& prefix);

}  // namespace rlcc
