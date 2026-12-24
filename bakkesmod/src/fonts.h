#pragma once
// Fonts of BakkesMod's ImGui that outlive this DLL.
//
// BakkesMod keeps one font atlas for all plugins and builds it again whenever somebody loads a font. ImGui only keeps
// the POINTER to the glyph ranges given with a font ("the array data needs to persist as long as the font is alive"),
// and the fonts stay when our plugin is unloaded. A table inside the DLL was gone after the hub had swapped the plugin
// while Rocket League ran: the next font that was loaded (the scoreboard, at the start of a match) crashed the game.
#include <windows.h>

#include <algorithm>
#include <initializer_list>

#include "imgui.h"

namespace rlcc {

/** glyph ranges in the process's own memory: never freed, valid after the plugin is gone (a few bytes per load) */
inline const ImWchar* keepRanges(std::initializer_list<ImWchar> list) {
	auto* p = static_cast<ImWchar*>(HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, (list.size() + 1) * sizeof(ImWchar)));
	if (p) std::copy(list.begin(), list.end(), p);
	return p;  // nullptr: ImGui's default (Latin)
}

/** fonts of an older version of this plugin (0.3.0-beta.1 and before) whose table went with its DLL: they get one that stays */
inline int healFonts() {
	ImFontAtlas* atlas = ImGui::GetIO().Fonts;
	if (!atlas) return 0;
	int healed = 0;
	for (ImFontConfig& c : atlas->ConfigData) {
		if (!c.GlyphRanges) continue;
		MEMORY_BASIC_INFORMATION m{};
		const bool there = VirtualQuery(c.GlyphRanges, &m, sizeof m) && m.State == MEM_COMMIT && !(m.Protect & (PAGE_NOACCESS | PAGE_GUARD));
		if (there) continue;
		c.GlyphRanges = keepRanges({0x0020, 0x00FF, 0x0100, 0x017F, 0x2010, 0x205E, 0x2122, 0x2122, 0x2190, 0x21FF, 0x25A0, 0x25FF, 0x2713, 0x2717});
		healed++;
	}
	return healed;
}

}  // namespace rlcc
