// Item pictures out of the game itself, for the picture packages the hub cannot read.
//
// About a third of Rocket League's picture packages (every newer car, wheel and decal) are closed with keys the game
// keeps to itself. The game opens them, of course: its own loader for item pictures (ProductAssetLoader_TA) is asked
// for the item, a moment later the picture is there as a texture. Its pixels live on the graphics card only, so they
// are copied back from there, on the thread that draws, and written as they are into thumbs-raw\<pkg>.raw. The hub
// makes the small PNG of it, the way it does for the packages it reads itself, and takes the raw file away.
//
//   to-game  { cmd: "game-thumbs", want: [{ id, pkg }, ...] }     pkg: the name the hub keeps the picture under
//   to-core  { event: "game-thumbs", made: [pkg, ...], none: [pkg, ...] }
//   thumbs-raw\<pkg>.raw   "RLT1", uint32 width, height, kind (0 BGRA, 1 DXT1, 2 RGBA, 3 DXT3, 5 DXT5), then the pixels
//
// Only in the main menu and in freeplay: a match is never made to wait for a picture.
#include "imgui.h"

#include "plugin.h"
#include "perf.h"

#include <algorithm>
#include <atomic>
#include <cstring>
#include <fstream>
#include <mutex>

#include "bakkesmod/wrappers/includes.h"

// after our own headers: the Windows headers define words of their own ("small")
#include <windows.h>
#include <d3d11.h>

namespace rlcc {

namespace {

constexpr uint32_t kNoKind = 0xFFFFFFFFu;
constexpr int kBatch = 16;             // pictures asked of the game at a time
constexpr int64_t kBatchMs = 4000;     // what is not there by then has no picture
constexpr int kFilesPerTick = 8;
constexpr double kBudgetMs = 5.0;      // of the game's time, five times a second: opening a picture's file waits for the disk
constexpr int kTries = 5;              // looked for at least so often before it counts as missing

struct Shot {
	ID3D11Texture2D* tex = nullptr;  // holds a reference
	std::string pkg;
};
struct Done {
	std::string pkg;
	uint32_t w = 0, h = 0, kind = kNoKind;
	std::vector<uint8_t> bytes;
};
std::mutex g_mx;
std::deque<Shot> g_shots;  // game thread -> the thread that draws
std::deque<Done> g_done;   // and back
std::atomic<int> g_waiting{0};

// ---- on the thread that draws: one of the context's functions the game calls many times a picture is ours for as
// long as pictures wait (the way depth.cpp looks at the game's drawing)
constexpr int kViewports = 44;  // ID3D11DeviceContext::RSSetViewports
using SetViewports = void(STDMETHODCALLTYPE*)(ID3D11DeviceContext*, UINT, const D3D11_VIEWPORT*);
SetViewports g_setViewports = nullptr;
void** g_table = nullptr;
ID3D11DeviceContext* g_ctx = nullptr;  // the game's own context (holds a reference)
ULONGLONG g_lastRead = 0;

uint32_t kindOf(DXGI_FORMAT f) {
	switch (f) {
	case DXGI_FORMAT_B8G8R8A8_UNORM:
	case DXGI_FORMAT_B8G8R8A8_UNORM_SRGB:
	case DXGI_FORMAT_B8G8R8A8_TYPELESS:
	case DXGI_FORMAT_B8G8R8X8_UNORM:
	case DXGI_FORMAT_B8G8R8X8_UNORM_SRGB: return 0;
	case DXGI_FORMAT_BC1_UNORM:
	case DXGI_FORMAT_BC1_UNORM_SRGB:
	case DXGI_FORMAT_BC1_TYPELESS: return 1;
	case DXGI_FORMAT_R8G8B8A8_UNORM:
	case DXGI_FORMAT_R8G8B8A8_UNORM_SRGB:
	case DXGI_FORMAT_R8G8B8A8_TYPELESS: return 2;
	case DXGI_FORMAT_BC2_UNORM:
	case DXGI_FORMAT_BC2_UNORM_SRGB:
	case DXGI_FORMAT_BC2_TYPELESS: return 3;
	case DXGI_FORMAT_BC3_UNORM:
	case DXGI_FORMAT_BC3_UNORM_SRGB:
	case DXGI_FORMAT_BC3_TYPELESS: return 5;
	default: return kNoKind;
	}
}

/** the biggest picture of a texture, copied to where the processor reads it */
Done readBack(ID3D11DeviceContext* c, const Shot& s) {
	Done d;
	d.pkg = s.pkg;
	D3D11_TEXTURE2D_DESC desc{};
	s.tex->GetDesc(&desc);
	const uint32_t kind = kindOf(desc.Format);
	if (kind == kNoKind || desc.Width < 4 || desc.Height < 4 || desc.Width > 1024 || desc.Height > 1024 || desc.SampleDesc.Count != 1) return d;
	ID3D11Device* dev = nullptr;
	s.tex->GetDevice(&dev);
	if (!dev) return d;
	D3D11_TEXTURE2D_DESC st = desc;
	st.MipLevels = 1;
	st.ArraySize = 1;
	st.Usage = D3D11_USAGE_STAGING;
	st.BindFlags = 0;
	st.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
	st.MiscFlags = 0;
	ID3D11Texture2D* copy = nullptr;
	if (SUCCEEDED(dev->CreateTexture2D(&st, nullptr, &copy)) && copy) {
		c->CopySubresourceRegion(copy, 0, 0, 0, 0, s.tex, 0, nullptr);
		D3D11_MAPPED_SUBRESOURCE m{};
		if (SUCCEEDED(c->Map(copy, 0, D3D11_MAP_READ, 0, &m)) && m.pData) {
			const bool blocks = kind == 1 || kind == 3 || kind == 5;
			const size_t rows = blocks ? (desc.Height + 3) / 4 : desc.Height;
			const size_t rowBytes = blocks ? static_cast<size_t>((desc.Width + 3) / 4) * (kind == 1 ? 8 : 16) : static_cast<size_t>(desc.Width) * 4;
			if (m.RowPitch >= rowBytes) {
				d.bytes.resize(rows * rowBytes);
				for (size_t r = 0; r < rows; r++) memcpy(d.bytes.data() + r * rowBytes, static_cast<const uint8_t*>(m.pData) + r * m.RowPitch, rowBytes);
				d.w = desc.Width, d.h = desc.Height, d.kind = kind;
			}
			c->Unmap(copy, 0);
		}
		copy->Release();
	}
	dev->Release();
	return d;
}

void STDMETHODCALLTYPE onViewports(ID3D11DeviceContext* c, UINT n, const D3D11_VIEWPORT* v) {
	g_setViewports(c, n, v);
	if (g_waiting.load(std::memory_order_relaxed) <= 0 || c != g_ctx) return;
	// reading back waits for the graphics card: one at a time, not more often than the game draws
	const ULONGLONG now = GetTickCount64();
	if (now - g_lastRead < 6) return;
	g_lastRead = now;
	Shot s;
	{
		std::lock_guard<std::mutex> lk(g_mx);
		if (g_shots.empty()) return;
		s = g_shots.front();
		g_shots.pop_front();
	}
	g_waiting.fetch_sub(1);
	Done d = readBack(c, s);
	s.tex->Release();
	std::lock_guard<std::mutex> lk(g_mx);
	g_done.push_back(std::move(d));
}

bool setEntry(void** table, void* to) {
	DWORD old = 0;
	if (!VirtualProtect(&table[kViewports], sizeof(void*), PAGE_READWRITE, &old)) return false;
	InterlockedExchangePointer(&table[kViewports], to);
	VirtualProtect(&table[kViewports], sizeof(void*), old, &old);
	return true;
}
/** ours among the context's functions (the graphics driver may write its own again: then ours goes in once more) */
bool look(ID3D11DeviceContext* c) {
	void** table = *reinterpret_cast<void***>(c);
	if (table[kViewports] == reinterpret_cast<void*>(&onViewports)) return true;
	g_setViewports = reinterpret_cast<SetViewports>(table[kViewports]);
	if (!setEntry(table, reinterpret_cast<void*>(&onViewports))) return false;
	g_table = table;
	return true;
}
void lookAway() {
	if (g_table && g_table[kViewports] == reinterpret_cast<void*>(&onViewports)) setEntry(g_table, reinterpret_cast<void*>(g_setViewports));
	g_table = nullptr;
}

// ---- on the game thread: the Direct3D texture behind one of the game's textures, found by what it is. The game's
// texture has a resource (UTexture.Resource), which holds the game's own wrapper of the texture on the graphics
// card, which holds the Direct3D object. Neither layout is ours to know: every pointer in the first is followed one
// step, and a Direct3D object shows itself by its functions lying in d3d11.dll. Where it was found is kept.

bool inD3D(const void* p) {
	static uintptr_t lo = 0, hi = 0;
	if (!lo) {
		const HMODULE m = GetModuleHandleW(L"d3d11.dll");
		if (!m) return false;
		const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(m);
		const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS*>(reinterpret_cast<const uint8_t*>(m) + dos->e_lfanew);
		lo = reinterpret_cast<uintptr_t>(m);
		hi = lo + nt->OptionalHeader.SizeOfImage;
	}
	const uintptr_t v = reinterpret_cast<uintptr_t>(p);
	return v >= lo && v < hi;
}

/** a Direct3D object as its texture (a view of a texture: the texture it shows); with a reference, or nullptr */
ID3D11Texture2D* asTexture(void* object) {
	__try {
		IUnknown* u = static_cast<IUnknown*>(object);
		ID3D11Texture2D* t = nullptr;
		if (SUCCEEDED(u->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&t))) && t) return t;
		ID3D11View* view = nullptr;
		if (SUCCEEDED(u->QueryInterface(__uuidof(ID3D11View), reinterpret_cast<void**>(&view))) && view) {
			ID3D11Resource* r = nullptr;
			view->GetResource(&r);
			view->Release();
			if (r) {
				r->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&t));
				r->Release();
			}
			return t;
		}
	} __except (EXCEPTION_EXECUTE_HANDLER) {
	}
	return nullptr;
}

void* pointerAt(const void* base, int off) {
	void* p = nullptr;
	if (!base || !uobj::read(static_cast<const uint8_t*>(base) + off, &p, sizeof p)) return nullptr;
	const uintptr_t v = reinterpret_cast<uintptr_t>(p);
	return v > 0x10000 && (v >> 47) == 0 && (v & 7) == 0 ? p : nullptr;
}

ID3D11Texture2D* textureIf(void* p, uint32_t w, uint32_t h) {
	void* functions = nullptr;
	if (!p || !uobj::read(p, &functions, sizeof functions) || !inD3D(functions)) return nullptr;
	ID3D11Texture2D* t = asTexture(p);
	if (!t) return nullptr;
	D3D11_TEXTURE2D_DESC d{};
	t->GetDesc(&d);
	if (d.Width == w && d.Height == h) return t;
	t->Release();
	return nullptr;
}

/**
 * Where the Direct3D texture lies is learned from the game: the first place a texture of the right size is found at
 * counts once a second picture has another texture at the very same place. From then on only that place is read: a
 * picture that is not on the graphics card yet has nothing there, and is looked at again a tick later (a search
 * would find some other picture's texture through it).
 */
ID3D11Texture2D* d3dTexture(void* resource, uint32_t w, uint32_t h) {
	static int first = -1, second = -1;
	static bool sure = false;
	static uintptr_t seen = 0;
	if (sure) return textureIf(pointerAt(pointerAt(resource, first), second), w, h);
	for (int a = 8; a < 0x200; a += 8) {
		void* wrapper = pointerAt(resource, a);
		for (int b = 8; wrapper && b < 0x100; b += 8) {
			ID3D11Texture2D* t = textureIf(pointerAt(wrapper, b), w, h);
			if (!t) continue;
			if (a == first && b == second && reinterpret_cast<uintptr_t>(t) != seen) {
				sure = true;
				return t;
			}
			first = a, second = b, seen = reinterpret_cast<uintptr_t>(t);
			t->Release();
			return nullptr;
		}
	}
	return nullptr;
}

bool writeRaw(const fs::path& file, const Done& d) {
	const fs::path tmp = fs::path(file).concat(L".tmp");
	{
		std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
		if (!out) return false;
		const uint32_t head[3] = {d.w, d.h, d.kind};
		out.write("RLT1", 4);
		out.write(reinterpret_cast<const char*>(head), sizeof head);
		out.write(reinterpret_cast<const char*>(d.bytes.data()), static_cast<std::streamsize>(d.bytes.size()));
		if (!out) return false;
	}
	std::error_code ec;
	fs::rename(tmp, file, ec);
	return !ec;
}

}  // namespace

void RLCareerCore::picturesWanted(const Json& c) {
	const Json& want = c["want"];
	if (!want.isArray()) return;
	for (size_t i = 0; i < want.size() && picQueue_.size() < 6000; i++) {
		PicJob j;
		j.id = want[i]["id"].asInt();
		j.pkg = safeFileStem(want[i]["pkg"].str());
		if (j.id > 0 && !j.pkg.empty()) picQueue_.push_back(std::move(j));
	}
}

/** the game's loader for item pictures and the class every object is of, found once among all objects */
bool RLCareerCore::picturesReady() {
	if (picLoader_ && picObjectClass_) return true;
	if (picSought_ || !uobjReady()) return false;
	picSought_ = true;
	ItemsWrapper iw = gameWrapper->GetItemsWrapper();
	if (iw.IsNull()) return picSought_ = false;
	ArrayWrapper<ProductWrapper> all = iw.GetAllProducts();
	void *a = nullptr, *b = nullptr;
	for (int i = 0; i < all.Count() && !b; i++) {
		ProductWrapper p = all.Get(i);
		if (p.IsNull()) continue;
		(a ? b : a) = reinterpret_cast<void*>(p.memory_address);
	}
	if (!b) return picSought_ = false;
	const uobj::ObjectList list = uobj::findObjectList(a, b);
	for (void* k : reflect_->allOf(list, "Class"))
		if (reflect_->name(k) == "Object") picObjectClass_ = k;
	void* loader = nullptr;
	for (void* o : reflect_->allOf(list, "ProductAssetLoader_TA")) loader = o;
	uint8_t ret[16] = {};
	if (loader && reflect_->call(loader, "GetInstance", ret, sizeof ret)) memcpy(&picLoader_, ret, sizeof picLoader_);
	picAnyObject_ = a;
	if (!picLoader_ || !picObjectClass_ || !reflect_->function(a, "DynamicLoadObject") || !reflect_->function(picLoader_, "LoadThumbnailAssetAsync")) {
		picLoader_ = picObjectClass_ = nullptr;
		logLine("BoostHub: this Rocket League gives no way to its item pictures: the hub shows the ones it can read itself");
	}
	return picLoader_ && picObjectClass_;
}

void RLCareerCore::picturesTick(int64_t now) {
	// what came back from the graphics card: into files, a few a tick
	std::vector<Done> done;
	{
		std::lock_guard<std::mutex> lk(g_mx);
		for (int k = 0; k < kFilesPerTick && !g_done.empty(); k++) {
			done.push_back(std::move(g_done.front()));
			g_done.pop_front();
		}
	}
	if (!done.empty()) {
		std::error_code ec;
		fs::create_directories(box_.thumbsRaw(), ec);
	}
	for (const Done& d : done) {
		const bool ok = d.kind != kNoKind && !d.bytes.empty() && writeRaw(box_.thumbsRaw() / fromUtf8(d.pkg + ".raw"), d);
		(ok ? picMade_ : picNone_).push_back(d.pkg);
	}
	const bool idle = picQueue_.empty() && picBatch_.empty() && g_waiting.load() <= 0;
	if ((!picMade_.empty() || !picNone_.empty()) && (idle || picMade_.size() + picNone_.size() >= 24)) {
		Json p = Json::object(), made = Json::array(), none = Json::array();
		for (const std::string& s : picMade_) made.push(s);
		for (const std::string& s : picNone_) none.push(s);
		p.set("made", made);
		p.set("none", none);
		p.set("left", static_cast<int>(picQueue_.size() + picBatch_.size()));
		box_.sendEvent("game-thumbs", p);
		picCount_ += static_cast<int>(picMade_.size());
		picMade_.clear(), picNone_.clear();
		if (idle && picCount_) {
			logLine("BoostHub: " + std::to_string(picCount_) + " item pictures taken from the game itself");
			picCount_ = 0;
		}
	}
	if (idle) {
		if (g_table && now - picLastAt_ > 3000) picturesStop();  // nothing waits: the game's drawing is its own again
		return;
	}
	picLastAt_ = now;
	// pictures handed to the graphics card's side that never come back (another overlay sits in the same place of the
	// game's drawing): without this the queue stood still for good and the hub asked again every 90 seconds
	const int waiting = g_waiting.load();
	const bool quiet = where_ == Where::Menu || where_ == Where::Freeplay;
	if (waiting != picStuck_ || waiting <= 0 || !quiet) picStuck_ = waiting, picStuckAt_ = now;
	if (waiting > 0 && now - picStuckAt_ > 20000) {
		picQueue_.clear(), picBatch_.clear();
		picturesStop();
		logLine("BoostHub: item pictures: the game's drawing hands none over here: given up until the next start");
		Json p = Json::object();
		p.set("made", Json::array());
		p.set("none", Json::array());
		p.set("off", true);
		box_.sendEvent("game-thumbs", p);
		return;
	}
	if (where_ != Where::Menu && where_ != Where::Freeplay) return;
	if (!picturesReady()) {
		if (!picSought_) return;  // the game is not that far yet
		picQueue_.clear();        // no way to them here: the hub is told, and asks no more
		Json p = Json::object();
		p.set("made", Json::array());
		p.set("none", Json::array());
		p.set("off", true);
		box_.sendEvent("game-thumbs", p);
		return;
	}
	ItemsWrapper iw = gameWrapper->GetItemsWrapper();
	if (iw.IsNull()) return;

	// the pictures asked for: are they there?
	const int64_t from = perf::ticks();
	const auto spent = [&] { return perf::ms(perf::ticks() - from) > kBudgetMs; };
	size_t looked = 0;
	for (auto it = picBatch_.begin(); it != picBatch_.end() && !spent();) {
		bool gone = now - it->askedAt > kBatchMs && ++it->tries > kTries;
		ID3D11Texture2D* tex = nullptr;
		ProductWrapper p = iw.GetProduct(it->id);
		if (!p.IsNull()) {
			uint8_t params[64] = {};  // a string (the object's path), the class, "may fail"; then the object
			uobj::TempString path(p.GetThumbnailAssetPath().ToWideString());
			path.fill(params);
			memcpy(params + 16, &picObjectClass_, sizeof picObjectClass_);
			const uint32_t mayFail = 1;
			memcpy(params + 24, &mayFail, sizeof mayFail);
			void* asset = nullptr;
			if (reflect_->call(picAnyObject_, "DynamicLoadObject", params, sizeof params)) memcpy(&asset, params + 32, sizeof asset);
			void* texture = asset ? reflect_->object(asset, "Thumbnail") : nullptr;
			void* resource = texture ? reflect_->object(texture, "Resource") : nullptr;
			int32_t w = 0, h = 0;
			const int wo = texture ? reflect_->property(texture, "SizeX") : -1, ho = texture ? reflect_->property(texture, "SizeY") : -1;
			if (resource && wo > 0 && ho > 0 && uobj::get(texture, static_cast<size_t>(wo), &w) && uobj::get(texture, static_cast<size_t>(ho), &h) && w >= 4 && h >= 4)
				tex = d3dTexture(resource, static_cast<uint32_t>(w), static_cast<uint32_t>(h));
		} else {
			gone = true;
		}
		if (tex) {
			if (!g_ctx) {
				ID3D11Device* dev = nullptr;
				tex->GetDevice(&dev);
				if (dev) {
					dev->GetImmediateContext(&g_ctx);
					dev->Release();
				}
			}
			if (g_ctx && look(g_ctx)) {
				std::lock_guard<std::mutex> lk(g_mx);
				g_shots.push_back(Shot{tex, it->pkg});
				g_waiting.fetch_add(1);
			} else {
				tex->Release();
				picNone_.push_back(it->pkg);
			}
			it = picBatch_.erase(it);
		} else if (gone) {
			picNone_.push_back(it->pkg);
			it = picBatch_.erase(it);
		} else {
			++it, ++looked;
		}
	}
	// where the time ended the next look begins
	std::rotate(picBatch_.begin(), picBatch_.begin() + static_cast<std::ptrdiff_t>(std::min(looked, picBatch_.size())), picBatch_.end());
	// the next ones, once the graphics card has nearly caught up
	while (static_cast<int>(picBatch_.size()) < kBatch && !picQueue_.empty() && g_waiting.load() < kBatch && !spent()) {
		PicJob j = std::move(picQueue_.front());
		picQueue_.pop_front();
		uint8_t params[64] = {};  // the product's id, then a callback: none
		memcpy(params, &j.id, sizeof(int32_t));
		if (!reflect_->call(picLoader_, "LoadThumbnailAssetAsync", params, sizeof params)) {
			picNone_.push_back(j.pkg);
			continue;
		}
		j.askedAt = now;
		picBatch_.push_back(std::move(j));
	}
}

/** nothing of ours stays in the game's drawing (the plugin unloads, or no picture waits) */
void RLCareerCore::picturesStop() {
	if (g_table) {
		lookAway();
		Sleep(60);  // a call that is on its way through ours
	}
	std::lock_guard<std::mutex> lk(g_mx);
	for (Shot& s : g_shots) s.tex->Release();
	g_shots.clear();
	g_waiting.store(0);
	if (unloading_) {
		g_done.clear();
		if (g_ctx) g_ctx->Release();
		g_ctx = nullptr;
	}
}

}  // namespace rlcc
