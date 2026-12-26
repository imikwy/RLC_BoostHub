#include "util.h"

#include <chrono>
#include <cstdio>
#include <ctime>
#include <fstream>
#include <sstream>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace rlcc {

int64_t nowMs() {
	using namespace std::chrono;
	return duration_cast<milliseconds>(system_clock::now().time_since_epoch()).count();
}

std::string isoNow() {
	std::time_t t = std::time(nullptr);
	std::tm tm{};
#ifdef _WIN32
	gmtime_s(&tm, &t);
#else
	gmtime_r(&t, &tm);
#endif
	char buf[32];
	std::strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", &tm);
	return buf;
}

std::optional<std::string> readText(const fs::path& file) {
	std::ifstream in(file, std::ios::binary);
	if (!in) return std::nullopt;
	std::ostringstream ss;
	ss << in.rdbuf();
	return ss.str();
}

bool writeTextAtomic(const fs::path& file, const std::string& text) {
	std::error_code ec;
	fs::create_directories(file.parent_path(), ec);
	fs::path tmp = file;
	tmp += L".tmp";
	{
		std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
		if (!out) return false;
		out.write(text.data(), static_cast<std::streamsize>(text.size()));
		if (!out) return false;
	}
	fs::rename(tmp, file, ec);
	if (ec) {
		// another process may hold the target for a moment (a reader): replace it the slow way
		fs::remove(file, ec);
		fs::rename(tmp, file, ec);
		if (ec) {
			fs::remove(tmp, ec);
			return false;
		}
	}
	return true;
}

bool removeFile(const fs::path& file) {
	std::error_code ec;
	return fs::remove(file, ec);
}

std::string toUtf8(const std::wstring& w) {
#ifdef _WIN32
	if (w.empty()) return "";
	int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), nullptr, 0, nullptr, nullptr);
	std::string out(static_cast<size_t>(n), '\0');
	WideCharToMultiByte(CP_UTF8, 0, w.data(), static_cast<int>(w.size()), out.data(), n, nullptr, nullptr);
	return out;
#else
	std::string out;
	for (wchar_t c : w) out += c < 0x80 ? static_cast<char>(c) : '?';
	return out;
#endif
}

std::wstring fromUtf8(const std::string& s) {
#ifdef _WIN32
	if (s.empty()) return L"";
	int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), nullptr, 0);
	std::wstring out(static_cast<size_t>(n), L'\0');
	MultiByteToWideChar(CP_UTF8, 0, s.data(), static_cast<int>(s.size()), out.data(), n);
	return out;
#else
	return std::wstring(s.begin(), s.end());
#endif
}

std::string foldForSearch(const std::string& utf8) {
	std::wstring w = fromUtf8(utf8);
	std::string out;
	bool space = false;
	for (wchar_t c : w) {
		char a = 0;
		if (c >= L'A' && c <= L'Z') a = static_cast<char>(c - L'A' + 'a');
		else if ((c >= L'a' && c <= L'z') || (c >= L'0' && c <= L'9')) a = static_cast<char>(c);
		else if (c >= 0xC0 && c <= 0x17F) {
			// Latin-1 and Latin Extended-A letters without their accents
			static const wchar_t* from = L"àáâãäåèéêëìíîïòóôõöøùúûüýÿñç";
			static const char* to = "aaaaaaeeeeiiiioooooouuuuyync";
			wchar_t lc = (c >= 0xC0 && c <= 0xDE && c != 0xD7) ? static_cast<wchar_t>(c + 0x20) : c;
			for (int k = 0; from[k]; k++)
				if (from[k] == lc) a = to[k];
			if (lc == 0xDF) {
				if (space && !out.empty()) out += ' ';
				out += "ss";
				space = false;
				continue;
			}
		}
		if (a) {
			if (space && !out.empty()) out += ' ';
			space = false;
			out += a;
		} else space = true;
	}
	return out;
}

std::string safeFileStem(const std::string& name) {
	std::string out;
	for (char c : name)
		if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-') out += c;
	return out;
}

std::vector<MenuBind> parseMenuBinds(const std::string& text) {
	std::vector<MenuBind> out;
	size_t at = 0;
	while (at < text.size()) {
		size_t end = text.find('\n', at);
		if (end == std::string::npos) end = text.size();
		std::string line = text.substr(at, end - at);
		at = end + 1;
		// bind <key> "<command>"
		size_t p = line.find_first_not_of(" \t");
		if (p == std::string::npos || line.compare(p, 5, "bind ") != 0) continue;
		p = line.find_first_not_of(" \t", p + 5);
		if (p == std::string::npos) continue;
		size_t q = line.find_first_of(" \t", p);
		if (q == std::string::npos) continue;
		std::string key = line.substr(p, q - p);
		size_t a = line.find('"', q), b = a == std::string::npos ? a : line.rfind('"');
		if (a == std::string::npos || b <= a) continue;
		std::string cmd = line.substr(a + 1, b - a - 1);
		while (!cmd.empty() && (cmd.back() == ' ' || cmd.back() == ';')) cmd.pop_back();
		if (key.size() < 2 || (key[0] != 'F' && key[0] != 'f') || cmd.rfind("togglemenu ", 0) != 0) continue;
		int n = 0;
		for (size_t k = 1; k < key.size(); k++) n = key[k] >= '0' && key[k] <= '9' ? n * 10 + (key[k] - '0') : -1000;
		if (n < 1 || n > 12) continue;
		out.push_back({0x70 + n - 1, cmd});
	}
	if (out.empty()) out = {{0x71, "togglemenu settings"}, {0x75, "togglemenu console2"}};
	return out;
}

std::vector<std::string> settingNames(const std::string& configCfg, const std::string& prefix) {
	std::vector<std::string> out;
	for (size_t at = 0; at < configCfg.size();) {
		size_t end = configCfg.find('\n', at);
		if (end == std::string::npos) end = configCfg.size();
		if (configCfg.compare(at, prefix.size(), prefix) == 0) {
			size_t stop = at;
			while (stop < end && (isalnum(static_cast<unsigned char>(configCfg[stop])) || configCfg[stop] == '_')) stop++;
			if (stop + 1 < end && configCfg[stop] == ' ' && configCfg[stop + 1] == '"') out.push_back(configCfg.substr(at, stop - at));
		}
		at = end + 1;
	}
	return out;
}

}  // namespace rlcc
