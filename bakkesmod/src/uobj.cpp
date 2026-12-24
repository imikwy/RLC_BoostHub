#include "uobj.h"

#include <cstddef>
#include <cstring>

#ifdef _WIN32
#include <windows.h>
#endif

namespace rlcc {
namespace uobj {

// ------------------------------------------------------------------ guarded memory (no C++ objects in these: SEH)

bool read(const void* at, void* out, size_t n) {
	if (!at || !out || !n) return false;
#ifdef _MSC_VER
	__try {
		std::memcpy(out, at, n);
		return true;
	} __except (EXCEPTION_EXECUTE_HANDLER) {
		return false;
	}
#else
	std::memcpy(out, at, n);
	return true;
#endif
}

bool write(void* at, const void* in, size_t n) {
	if (!at || !in || !n) return false;
#ifdef _MSC_VER
	__try {
		std::memcpy(at, in, n);
		return true;
	} __except (EXCEPTION_EXECUTE_HANDLER) {
		return false;
	}
#else
	std::memcpy(at, in, n);
	return true;
#endif
}

namespace {
using PE = void (*)(void*, void*, void*);
bool callGuarded(PE f, void* obj, void* fn, void* params) {
#ifdef _MSC_VER
	__try {
		f(obj, fn, params);
		return true;
	} __except (EXCEPTION_EXECUTE_HANDLER) {
		return false;
	}
#else
	f(obj, fn, params);
	return true;
#endif
}
}  // namespace

bool processEvent(void* obj, void* fn, void* params) {
	if (!obj || !fn) return false;
	void** vtable = nullptr;
	if (!read(obj, &vtable, sizeof vtable) || !vtable) return false;
	PE f = nullptr;
	if (!read(vtable + kProcessEventSlot, &f, sizeof f) || !f) return false;
	return callGuarded(f, obj, fn, params);
}

// ------------------------------------------------------------------ the list of every object

void* ObjectList::at(int32_t i) const {
	void* o = nullptr;
	return data && i >= 0 && i < count && read(data + i, &o, sizeof o) ? o : nullptr;
}

ObjectList findObjectList(const void* a, const void* b) {
	ObjectList none;
#ifdef _WIN32
	int32_t ia = -1, ib = -1;
	if (!get(a, kInternalIndex, &ia) || !get(b, kInternalIndex, &ib) || ia < 0 || ib < 0 || ia == ib) return none;
	const uint8_t* base = reinterpret_cast<const uint8_t*>(GetModuleHandleW(nullptr));
	IMAGE_DOS_HEADER dos;
	IMAGE_NT_HEADERS64 nt;
	if (!base || !read(base, &dos, sizeof dos) || dos.e_magic != IMAGE_DOS_SIGNATURE) return none;
	if (!read(base + dos.e_lfanew, &nt, sizeof nt) || nt.Signature != IMAGE_NT_SIGNATURE) return none;
	const uint8_t* first = base + dos.e_lfanew + offsetof(IMAGE_NT_HEADERS64, OptionalHeader) + nt.FileHeader.SizeOfOptionalHeader;
	struct Raw {
		void** data;
		int32_t count, max;
	};
	const int32_t need = (ia > ib ? ia : ib) + 1;
	std::vector<uint8_t> page(4096 + sizeof(Raw));
	for (int k = 0; k < nt.FileHeader.NumberOfSections && k < 96; k++) {
		IMAGE_SECTION_HEADER sec;
		if (!read(first + k * sizeof sec, &sec, sizeof sec)) break;
		if (!(sec.Characteristics & IMAGE_SCN_MEM_WRITE)) continue;  // the engine's own variables
		const uint8_t* at = base + sec.VirtualAddress;
		const size_t size = sec.Misc.VirtualSize;
		for (size_t off = 0; off + sizeof(Raw) <= size; off += 4096) {
			const size_t n = (size - off < page.size()) ? size - off : page.size();
			if (!read(at + off, page.data(), n)) continue;
			for (size_t i = 0; i + sizeof(Raw) <= n && i < 4096; i += 8) {
				Raw t;
				std::memcpy(&t, page.data() + i, sizeof t);
				if (t.count < need || t.count > 16000000 || t.max < t.count || t.max > 32000000) continue;
				if (!t.data || (reinterpret_cast<uintptr_t>(t.data) & 7)) continue;
				void* x = nullptr;
				if (!read(t.data + ia, &x, sizeof x) || x != a) continue;
				if (!read(t.data + ib, &x, sizeof x) || x != b) continue;
				ObjectList found;
				found.data = t.data;
				found.count = t.count;
				return found;
			}
		}
	}
#else
	(void)a, (void)b;
#endif
	return none;
}

// ------------------------------------------------------------------ reflection

std::vector<void*> Reflect::allOf(const ObjectList& list, const std::string& cls) const {
	std::vector<void*> out;
	const int32_t want = indexOf_ ? indexOf_(cls) : -1;
	if (want < 0) return out;
	const void* last = nullptr;
	bool lastIs = false;
	for (int32_t i = 0; i < list.count; i++) {
		void* o = list.at(i);
		const void* c = nullptr;
		if (!o || !get(o, kClass, &c) || !c) continue;
		if (c != last) {  // objects of one class stand together often
			FName n;
			last = c;
			lastIs = get(c, kName, &n) && n.index == want;
		}
		if (lastIs) out.push_back(o);
	}
	return out;
}

const void* Reflect::classOf(const void* obj) const {
	const void* cls = nullptr;
	return get(obj, kClass, &cls) ? cls : nullptr;
}

std::string Reflect::name(const void* obj) const {
	FName n;
	if (!get(obj, kName, &n) || n.index < 0 || !nameOf_) return "";
	std::string s = nameOf_(n.index);
	if (!s.empty() && n.number > 0) s += "_" + std::to_string(n.number - 1);
	return s;
}

std::string Reflect::className(const void* obj) const {
	const void* cls = classOf(obj);
	if (!cls || !nameOf_) return "";
	FName n;
	return get(cls, kName, &n) && n.index >= 0 ? nameOf_(n.index) : "";
}

bool Reflect::isA(const void* obj, const std::string& want) const {
	const void* cls = classOf(obj);
	for (int i = 0; cls && i < kMaxChain; i++) {
		FName n;
		if (!get(cls, kName, &n)) return false;
		if (nameOf_ && nameOf_(n.index) == want) return true;
		const void* up = nullptr;
		if (!get(cls, kSuperField, &up)) return false;
		cls = up;
	}
	return false;
}

bool Reflect::fieldIsA(const void* field, const char* kind) const {
	// a field's own class says what it is: "Function", or "IntProperty", "StrProperty", "ObjectProperty" ...
	const std::string c = className(field);
	if (std::strcmp(kind, "Function") == 0) return c == "Function";
	const size_t n = std::strlen(kind);
	return c.size() >= n && c.compare(c.size() - n, n, kind) == 0;
}

const void* Reflect::findField(const void* cls, int32_t idx, const char* kind) const {
	for (int depth = 0; cls && depth < kMaxChain; depth++) {
		const void* f = nullptr;
		if (!get(cls, kChildren, &f)) return nullptr;
		for (int i = 0; f && i < kMaxFields; i++) {
			FName n;
			if (!get(f, kName, &n)) return nullptr;
			if (n.index == idx && fieldIsA(f, kind)) return f;
			const void* next = nullptr;
			if (!get(f, kNext, &next)) return nullptr;
			f = next;
		}
		const void* up = nullptr;
		if (!get(cls, kSuperField, &up)) return nullptr;
		cls = up;
	}
	return nullptr;
}

void* Reflect::function(const void* obj, const std::string& fn) {
	const void* cls = classOf(obj);
	if (!cls || !indexOf_) return nullptr;
	const std::string key = className(obj) + "." + fn;
	auto it = functions_.find(key);
	if (it != functions_.end()) return it->second;
	const int32_t idx = indexOf_(fn);
	void* f = idx >= 0 ? const_cast<void*>(findField(cls, idx, "Function")) : nullptr;
	functions_[key] = f;
	return f;
}

int Reflect::property(const void* obj, const std::string& prop) {
	const void* cls = classOf(obj);
	if (!cls || !indexOf_) return -1;
	const std::string key = className(obj) + "." + prop;
	auto it = properties_.find(key);
	if (it != properties_.end()) return it->second;
	const int32_t idx = indexOf_(prop);
	const void* p = idx >= 0 ? findField(cls, idx, "Property") : nullptr;
	int32_t off = -1;
	if (p && !get(p, kPropOffset, &off)) off = -1;
	if (off < 0 || off > 0x100000) off = -1;  // nothing sensible
	properties_[key] = off;
	return off;
}

std::vector<void*> Reflect::objects(const void* obj, const std::string& prop) {
	std::vector<void*> out;
	const int off = property(obj, prop);
	struct Raw {
		void** data;
		int32_t count, max;
	} raw{};
	if (off < 0 || !get(obj, static_cast<size_t>(off), &raw) || !raw.data || raw.count <= 0 || raw.count > 64 || raw.max < raw.count) return out;
	for (int32_t i = 0; i < raw.count; i++) {
		void* o = nullptr;
		if (read(raw.data + i, &o, sizeof o) && o) out.push_back(o);
	}
	return out;
}

bool Reflect::call(void* obj, const std::string& fn, void* params, size_t paramsSize) {
	void* f = function(obj, fn);
	if (!f) return false;
	uint16_t size = 0;
	// the block must be at least as big as the function's parameters (else the game reads past it)
	if (!get(f, kFuncParmsSize, &size) || size > paramsSize) return false;
	if (invoke_) {
		invoke_(obj, f, params);
		return true;
	}
	return processEvent(obj, f, params);
}

void* Reflect::object(const void* obj, const std::string& prop) {
	const int off = property(obj, prop);
	void* p = nullptr;
	return off >= 0 && get(obj, static_cast<size_t>(off), &p) ? p : nullptr;
}

std::string Reflect::string(const void* obj, const std::string& prop) {
	const int off = property(obj, prop);
	if (off < 0) return "";
	struct Raw {
		wchar_t* data;
		int32_t count, max;
	} raw{};
	if (!get(obj, static_cast<size_t>(off), &raw) || !raw.data || raw.count <= 0 || raw.count > 4096) return "";
	std::wstring w(static_cast<size_t>(raw.count), L'\0');
	if (!read(raw.data, &w[0], static_cast<size_t>(raw.count) * sizeof(wchar_t))) return "";
	while (!w.empty() && w.back() == L'\0') w.pop_back();
	std::string out;
	out.reserve(w.size());
	for (wchar_t c : w) {  // UTF-8 by hand (no Windows calls: the self test runs this too)
		const uint32_t u = static_cast<uint32_t>(c);
		if (u < 0x80) out += static_cast<char>(u);
		else if (u < 0x800) out += static_cast<char>(0xC0 | (u >> 6)), out += static_cast<char>(0x80 | (u & 0x3F));
		else out += static_cast<char>(0xE0 | (u >> 12)), out += static_cast<char>(0x80 | ((u >> 6) & 0x3F)), out += static_cast<char>(0x80 | (u & 0x3F));
	}
	return out;
}

void TempString::fill(void* at) const {
	struct Raw {
		const wchar_t* data;
		int32_t count, max;
	} raw{text.c_str(), static_cast<int32_t>(text.size() + 1), static_cast<int32_t>(text.size() + 1)};
	std::memcpy(at, &raw, sizeof raw);
}

}  // namespace uobj
}  // namespace rlcc
