// A small, guarded window into the game's own objects (Unreal Engine 3 reflection), for what the BakkesMod SDK
// has no wrapper for: the GFx menus (pause menu, menu stack, the button filter) and the title rows of the HUD.
//
// Nothing here uses addresses of one game build. An object is found by what it is: its class's chain of fields
// (Struct.Children, Field.Next, Struct.SuperField) is walked and a function or a property is matched by name, the
// way Unreal itself finds them. Only the layout of Core's own classes is fixed (Object.Name 0x48, Object.Class
// 0x50, Field.Next 0x60, Struct.SuperField 0x80, Struct.Children 0x88, Property.Offset 0x98, Function.ParmsSize
// 0x146, ProcessEvent at vtable slot 67: RLSDK "Season 25 (v2.80)", 2026-12-15). Those are the engine's and have
// not moved in years; if they ever do, every lookup fails cleanly and the features that use it stay off.
//
// Every read goes through a guard (structured exception handling): a pointer that went stale gives "nothing",
// never a crash of the game. Names come from the game's name table through a resolver the plugin hands in
// (GameWrapper::GetFNameByIndex), so the self test can run the same code on objects it builds itself.
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <unordered_map>
#include <vector>

namespace rlcc {
namespace uobj {

constexpr size_t kName = 0x48;           // Object.Name (FName: index, number)
constexpr size_t kClass = 0x50;          // Object.Class
constexpr size_t kOuter = 0x40;          // Object.Outer
constexpr size_t kNext = 0x60;           // Field.Next
constexpr size_t kSuperField = 0x80;     // Struct.SuperField
constexpr size_t kChildren = 0x88;       // Struct.Children
constexpr size_t kPropOffset = 0x98;     // Property.Offset
constexpr size_t kFuncParmsSize = 0x146; // Function.ParmsSize (uint16)
constexpr size_t kFuncReturn = 0x148;    // Function.ReturnValueOffset (uint16)
constexpr size_t kProcessEventSlot = 67; // UObject::ProcessEvent in the vtable

constexpr size_t kInternalIndex = 0x38;  // Object.ObjectInternalInteger: where the object stands in the list of all objects

constexpr int kMaxChain = 64;            // classes up the SuperField chain, at most
constexpr int kMaxFields = 4096;         // fields of one class, at most (a broken list never loops forever)

struct FName {
	int32_t index = 0;
	int32_t number = 0;
};

/** a name of the game's name table by its index ("" when unknown) */
using NameOf = std::function<std::string(int32_t)>;
/** the index of a name in the game's name table (-1 when the game does not know it) */
using IndexOf = std::function<int32_t(const std::string&)>;
/** how a function is called: ProcessEvent(object, function, params) */
using Invoke = std::function<void(void* obj, void* fn, void* params)>;

/** reads `n` bytes at `at` into `out`; false (and nothing read) when the memory is not readable */
bool read(const void* at, void* out, size_t n);
/** writes `n` bytes; false when the memory is not writable */
bool write(void* at, const void* in, size_t n);

template <typename T>
bool get(const void* base, size_t off, T* out) {
	return base && read(static_cast<const uint8_t*>(base) + off, out, sizeof(T));
}

/** the game's ProcessEvent of this object (slot 67 of its vtable), guarded; false when it could not be called */
bool processEvent(void* obj, void* fn, void* params);

/** Unreal's list of every object alive (GObjects) */
struct ObjectList {
	void** data = nullptr;
	int32_t count = 0;
	/** the object at a place, nullptr when there is none (guarded) */
	void* at(int32_t i) const;
};
/**
 * The list of every object, found in the game's own data without an address of one build: the one array that holds
 * `a` at a's own index and `b` at b's (two objects of the game that are known, say the car and its player).
 */
ObjectList findObjectList(const void* a, const void* b);

class Reflect {
public:
	Reflect(NameOf nameOf, IndexOf indexOf, Invoke invoke = nullptr) : nameOf_(std::move(nameOf)), indexOf_(std::move(indexOf)), invoke_(std::move(invoke)) {}

	/** the object's own name ("GFxData_PRI_TA_12"), "" when unreadable */
	std::string name(const void* obj) const;
	/** the name of the object's class ("GFxData_PRI_TA"), "" when unreadable */
	std::string className(const void* obj) const;
	/** is the object of this class or a class under it? (walks SuperField) */
	bool isA(const void* obj, const std::string& cls) const;

	/** the function of the object's class (or a parent class) with this name; nullptr when none */
	void* function(const void* obj, const std::string& fn);
	/** the byte offset of a property of the object's class (or a parent) with this name; -1 when none */
	int property(const void* obj, const std::string& prop);
	/** an array property of objects (at most 64 of them); empty when none or unreadable */
	std::vector<void*> objects(const void* obj, const std::string& prop);
	/** calls a function of the object by name with the params block (the caller makes it the right size);
	 *  false when the function was not found or the call faulted */
	bool call(void* obj, const std::string& fn, void* params, size_t paramsSize);

	/** a pointer property (an object) of the object; nullptr when none or unreadable */
	void* object(const void* obj, const std::string& prop);
	/** an FString property as UTF-8 ("" when none) */
	std::string string(const void* obj, const std::string& prop);

	/** every object whose class is named `cls` (exactly that class) */
	std::vector<void*> allOf(const ObjectList& list, const std::string& cls) const;

	void forget() { functions_.clear(), properties_.clear(); }

private:
	const void* classOf(const void* obj) const;
	const void* findField(const void* cls, int32_t nameIndex, const char* kind) const;
	bool fieldIsA(const void* field, const char* kindPrefix) const;

	NameOf nameOf_;
	IndexOf indexOf_;
	Invoke invoke_;
	std::unordered_map<std::string, void*> functions_;  // "Class.fn" -> UFunction
	std::unordered_map<std::string, int> properties_;   // "Class.prop" -> offset
};

/** an FString the game can read for the length of one call (our memory: the game copies what it keeps) */
struct TempString {
	explicit TempString(const std::wstring& s) : text(s) {}
	std::wstring text;
	void fill(void* at) const;  // writes { data, count, max } at `at` (16 bytes)
};

}  // namespace uobj
}  // namespace rlcc
