// A second pair of hub and Rocket League on one PC (co-op tests): both are started with BOOSTHUB_TWIN=<name>, and then
// swap their files and pictures in places of their own. Without it (always, for a player) nothing changes.
#pragma once

#include <cstdlib>
#include <string>

namespace rlcc {
/** "" or "-name" (a to z, 0 to 9, eight at most) */
inline std::wstring twin() {
	static const std::wstring v = [] {
		char* e = nullptr;
		size_t n = 0;
		std::wstring s;
		if (_dupenv_s(&e, &n, "BOOSTHUB_TWIN") == 0 && e) {
			for (const char* p = e; *p && s.size() < 8; ++p)
				if ((*p >= 'a' && *p <= 'z') || (*p >= '0' && *p <= '9')) s += static_cast<wchar_t>(*p);
			free(e);
		}
		return s.empty() ? s : L"-" + s;
	}();
	return v;
}
}  // namespace rlcc
