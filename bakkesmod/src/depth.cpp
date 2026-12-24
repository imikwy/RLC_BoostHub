// The graphics card's side of depth.h.
#include "depth.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <utility>

#include <windows.h>
#include <d3d11.h>
#include <d3dcommon.h>

#include "imgui.h"

namespace rlcc {
namespace depth {

namespace {

const char kShader[] = R"(
Texture2D<float> depthNow : register(t1);
// plane: the platform's top (1 / distance over the screen) and the camera's height over it; scale: how a depth is read,
// and from which height on something stands there; size: the picture
cbuffer Numbers : register(b0) { float4 plane; float4 scale; float4 size; };
struct In { float4 pos : SV_POSITION; float4 col : COLOR0; float2 uv : TEXCOORD0; };
float covered(float2 p) {
  int2 at = clamp(int2(p * size.xy), int2(0, 0), int2(size.zw) - 1);
  float iz = (depthNow.Load(int3(at, 0)) - scale.x) / scale.y;
  float high = iz <= 1e-9 ? -1e6 : plane.w * (1 - (plane.x * p.x + plane.y * p.y + plane.z) / iz);
  return smoothstep(scale.z, scale.w, high);
}
float4 main(In i) : SV_Target {
  float2 p = i.pos.xy;
  float c = covered(p) * 2 + covered(p + float2(-.7, -.7)) + covered(p + float2(.7, -.7)) + covered(p + float2(-.7, .7)) + covered(p + float2(.7, .7));
  float a = i.col.a * (1 - c / 6);
  if (a <= .002) discard;
  return float4(i.col.rgb, a);
}
)";
struct Numbers {
	float plane[4], scale[4], size[4];
};
// something counts from here on, fully from there: the tyres show down to where they touch the platform
constexpr float kFrom = .3f, kFull = 1.1f;

template <class T>
void drop1(void*& p) {
	if (p) static_cast<T*>(p)->Release();
	p = nullptr;
}

// ---- the game's drawing, looked at: which depth it draws with, and a copy of it at the right moment.
// The game empties its depth again before the picture is finished (what is drawn last ignores the arena), so it is
// copied when the game turns away from it. That happens a few times per picture: which time is the right one is
// found once (Mask::learn). All of this runs on the thread that draws.

constexpr int kSlots = 6;
struct Look {
	void** table = nullptr;                // the context's functions, while ours stands among them
	std::vector<std::pair<ID3D11Texture2D*, int>> seen;  // while searching: every depth and how often
	bool search = false;
	ID3D11Texture2D* tex = nullptr;        // the arena's depth (not ours to release)
	ID3D11Texture2D* copy[kSlots] = {};    // of the 1st, 2nd ... time
	bool fresh[kSlots] = {};
	bool bound = false;
	int turn = 0;
} g;
constexpr int kSetTargets = 33;  // ID3D11DeviceContext::OMSetRenderTargets
using SetTargets = void(STDMETHODCALLTYPE*)(ID3D11DeviceContext*, UINT, ID3D11RenderTargetView* const*, ID3D11DepthStencilView*);
SetTargets g_setTargets = nullptr;

void STDMETHODCALLTYPE onSetTargets(ID3D11DeviceContext* c, UINT n, ID3D11RenderTargetView* const* rt, ID3D11DepthStencilView* ds) {
	ID3D11Texture2D* t = nullptr;
	if (ds) {
		ID3D11Resource* r = nullptr;
		ds->GetResource(&r);
		if (r) {
			r->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&t));
			r->Release();
		}
	}
	if (t && g.search) {
		auto it = std::find_if(g.seen.begin(), g.seen.end(), [t](const std::pair<ID3D11Texture2D*, int>& s) { return s.first == t; });
		if (it != g.seen.end()) it->second++;
		else t->AddRef(), g.seen.push_back({t, 1});  // kept until the picture is over
	}
	g_setTargets(c, n, rt, ds);
	const bool ours = t && t == g.tex;
	if (g.tex && g.bound && !ours) {
		if (g.turn < kSlots && g.copy[g.turn]) c->CopyResource(g.copy[g.turn], g.tex), g.fresh[g.turn] = true;
		g.turn++;
	}
	g.bound = ours;
	if (t) t->Release();
}
bool setEntry(void** table, void* to) {
	DWORD old = 0;
	if (!VirtualProtect(&table[kSetTargets], sizeof(void*), PAGE_READWRITE, &old)) return false;
	InterlockedExchangePointer(&table[kSetTargets], to);
	VirtualProtect(&table[kSetTargets], sizeof(void*), old, &old);
	return true;
}
/** the graphics card's driver may write its own functions again: then ours goes in once more */
bool look(ID3D11DeviceContext* c) {
	void** table = *reinterpret_cast<void***>(c);
	if (table[kSetTargets] == reinterpret_cast<void*>(&onSetTargets)) return true;
	g_setTargets = reinterpret_cast<SetTargets>(table[kSetTargets]);
	if (!setEntry(table, reinterpret_cast<void*>(&onSetTargets))) return false;
	g.table = table;
	return true;
}
void lookAway() {
	if (g.table && g.table[kSetTargets] == reinterpret_cast<void*>(&onSetTargets)) setEntry(g.table, reinterpret_cast<void*>(g_setTargets));
	g.table = nullptr;
}
void forgetSeen() {
	for (auto& s : g.seen) s.first->Release();
	g.seen.clear();
	g.search = false;
}

DXGI_FORMAT readable(DXGI_FORMAT f) {
	switch (f) {
	case DXGI_FORMAT_R24G8_TYPELESS: return DXGI_FORMAT_R24_UNORM_X8_TYPELESS;
	case DXGI_FORMAT_R32G8X24_TYPELESS: return DXGI_FORMAT_R32_FLOAT_X8X24_TYPELESS;
	case DXGI_FORMAT_R32_TYPELESS: return DXGI_FORMAT_R32_FLOAT;
	default: return DXGI_FORMAT_UNKNOWN;
	}
}

}  // namespace

bool Mask::shader() {
	if (ps_ && cb_) return true;
	if (noShader_) return false;
	noShader_ = true;  // one try
	// part of Windows since 8.1
	HMODULE lib = LoadLibraryExW(L"d3dcompiler_47.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
	using Compile = HRESULT(WINAPI*)(LPCVOID, SIZE_T, LPCSTR, const D3D_SHADER_MACRO*, ID3DInclude*, LPCSTR, LPCSTR, UINT, UINT, ID3DBlob**, ID3DBlob**);
	auto compile = lib ? reinterpret_cast<Compile>(GetProcAddress(lib, "D3DCompile")) : nullptr;
	auto* dev = static_cast<ID3D11Device*>(dev_);
	ID3DBlob *code = nullptr, *err = nullptr;
	if (compile && SUCCEEDED(compile(kShader, sizeof kShader - 1, nullptr, nullptr, nullptr, "main", "ps_4_0", 0, 0, &code, &err)) && code) {
		ID3D11PixelShader* ps = nullptr;
		if (SUCCEEDED(dev->CreatePixelShader(code->GetBufferPointer(), code->GetBufferSize(), nullptr, &ps))) ps_ = ps;
	} else {
		log_ += "depth: the shader does not compile" + (err ? ": " + std::string(static_cast<const char*>(err->GetBufferPointer())) : std::string()) + "\n";
	}
	if (code) code->Release();
	if (err) err->Release();
	D3D11_BUFFER_DESC d{};
	d.ByteWidth = sizeof(Numbers), d.Usage = D3D11_USAGE_DEFAULT, d.BindFlags = D3D11_BIND_CONSTANT_BUFFER;
	ID3D11Buffer* cb = nullptr;
	if (ps_ && SUCCEEDED(dev->CreateBuffer(&d, nullptr, &cb))) cb_ = cb;
	return ps_ && cb_;
}

/** the first call searches the next picture, the second one takes what was seen */
void Mask::find() {
	const int64_t now = static_cast<int64_t>(GetTickCount64());
	if (!looking_) {
		if (now < nextFind_) return;
		forgetSeen();
		g.search = looking_ = true;
		nextFind_ = now + 2000;
		return;
	}
	looking_ = false;
	ID3D11Texture2D* best = nullptr;
	int most = 0;
	D3D11_TEXTURE2D_DESC is{};
	for (auto& s : g.seen) {
		D3D11_TEXTURE2D_DESC d;
		s.first->GetDesc(&d);
		// as big as the screen (or as the game draws it, in the same shape), one value per pixel, in a form we can read
		const float sx = d.Width / w_, sy = d.Height / h_;
		if (sx < .45f || std::fabs(sx - sy) > .03f || d.SampleDesc.Count != 1 || d.ArraySize != 1 || d.MipLevels != 1 || readable(d.Format) == DXGI_FORMAT_UNKNOWN) continue;
		if (s.second > most) most = s.second, best = s.first, is = d;
	}
	char b[160];
	std::snprintf(b, sizeof b, "depth: %zu seen, %s %ux%u format %d\n", g.seen.size(), best ? "taken" : "none fits", is.Width, is.Height, static_cast<int>(is.Format));
	if (!said_ || !best) log_ += b;
	said_ = true;
	if (best) {
		drop();
		auto* dev = static_cast<ID3D11Device*>(dev_);
		D3D11_TEXTURE2D_DESC c = is;
		c.Usage = D3D11_USAGE_DEFAULT, c.BindFlags = D3D11_BIND_SHADER_RESOURCE, c.CPUAccessFlags = 0, c.MiscFlags = 0;
		bool ok = true;
		for (auto& t : g.copy) ok = ok && SUCCEEDED(dev->CreateTexture2D(&c, nullptr, &t));
		c.Usage = D3D11_USAGE_STAGING, c.BindFlags = 0, c.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
		ID3D11Texture2D* back = nullptr;
		ok = ok && SUCCEEDED(dev->CreateTexture2D(&c, nullptr, &back));
		back_ = back;
		if (ok) {
			best->AddRef();
			tex_ = best, tw_ = is.Width, th_ = is.Height;
			g.tex = best;
			nextCheck_ = 0;
		} else {
			drop();
		}
	}
	forgetSeen();
}

/** compares a copy with where the floor must be. First every one of them (slot_ < 0), then now and then the right one:
 *  a buffer nobody draws in any more is noticed */
void Mask::check(const Floor& floor) {
	auto* ctx = static_cast<ID3D11DeviceContext*>(ctx_);
	auto* back = static_cast<ID3D11Texture2D*>(back_);
	const int64_t now = static_cast<int64_t>(GetTickCount64());
	if (!copying_) {
		if (now < nextCheck_) return;
		const int i = slot_ >= 0 ? slot_ : trying_;
		if (!g.copy[i] || !g.fresh[i]) {
			if (slot_ < 0) next();
			else if (++bad_ > 30) lost(0.f);  // not drawn any more
			return;
		}
		ctx->CopyResource(back, g.copy[i]);
		copying_ = true;
		copyFloor_ = floor;
		return;
	}
	D3D11_MAPPED_SUBRESOURCE m{};
	const HRESULT hr = ctx->Map(back, 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT, &m);
	if (hr == DXGI_ERROR_WAS_STILL_DRAWING) return;
	copying_ = false;
	if (FAILED(hr)) return lost(0.f);
	D3D11_TEXTURE2D_DESC d;
	back->GetDesc(&d);
	const size_t step = d.Format == DXGI_FORMAT_R32G8X24_TYPELESS ? 8 : 4;
	std::vector<Sample> s;
	for (int j = 0; j < 26; j++)
		for (int i = 0; i < 40; i++) {
			const float x = (i + .5f) / 40.f, y = (j + .5f) / 26.f;
			const float inv = invAt(copyFloor_, x * w_, y * h_);
			if (inv < 1.f / 6000.f) continue;  // above the horizon, or too far away to say
			const auto* at = static_cast<const uint8_t*>(m.pData) + static_cast<size_t>(m.RowPitch) * static_cast<uint32_t>(y * th_) + step * static_cast<uint32_t>(x * tw_);
			float v = 0;
			if (d.Format == DXGI_FORMAT_R24G8_TYPELESS) {
				uint32_t raw;
				std::memcpy(&raw, at, 4);
				v = static_cast<float>(static_cast<double>(raw & 0xFFFFFFu) / 16777215.0);
			} else {
				std::memcpy(&v, at, 4);
			}
			s.push_back({inv, v});
		}
	ctx->Unmap(back, 0);
	const Scale c = fit(s, copyFloor_.eye);
	if (slot_ < 0) {
		if (c.ok && c.share >= found_.share) found_ = c, foundAt_ = trying_;  // of two that fit the later one: more of the car is in it
		next();
		return;
	}
	nextCheck_ = now + 1200;
	if (c.ok) scale_ = c, bad_ = 0;
	else if (++bad_ > 3) lost(c.share);
	else nextCheck_ = now + 100;
}

/** the next copy to try; after the last one the best is taken */
void Mask::next() {
	if (++trying_ < kSlots) return;
	trying_ = 0;
	if (!found_.ok) {
		if (++rounds_ > 40) return lost(0.f);
		nextCheck_ = static_cast<int64_t>(GetTickCount64()) + 100;
		return;
	}
	slot_ = foundAt_, scale_ = found_, found_ = Scale{}, rounds_ = 0;
	char b[200];
	std::snprintf(b, sizeof b, "depth: the floor is found in copy %d (%.0f%% of the points), far %.5f near %.3f", slot_ + 1, scale_.share * 100.f, scale_.zFar, scale_.zNear);
	log_ += std::string(b) + "\n";
	for (int i = 0; i < kSlots; i++)
		if (i != slot_ && g.copy[i]) g.copy[i]->Release(), g.copy[i] = nullptr;
	D3D11_SHADER_RESOURCE_VIEW_DESC v{};
	D3D11_TEXTURE2D_DESC d;
	g.copy[slot_]->GetDesc(&d);
	v.Format = readable(d.Format);
	v.ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2D;
	v.Texture2D.MipLevels = 1;
	ID3D11ShaderResourceView* srv = nullptr;
	static_cast<ID3D11Device*>(dev_)->CreateShaderResourceView(g.copy[slot_], &v, &srv);
	srv_ = srv;
}

/** nothing fits (any more): all of it again, a little later */
void Mask::lost(float share) {
	char b[120];
	std::snprintf(b, sizeof b, "depth: does not fit the floor (%.0f%%), looking again\n", share * 100.f);
	if (lostTimes_++ < 5) log_ += b;
	drop();
	nextFind_ = static_cast<int64_t>(GetTickCount64()) + std::min(30000, 500 * lostTimes_);
}

bool Mask::ready(void* anyTexture, float w, float h, const Floor& floor, const Floor& top) {
	if (!anyTexture || w < 64 || h < 64) return false;
	ID3D11Device* dev = nullptr;
	static_cast<ID3D11ShaderResourceView*>(anyTexture)->GetDevice(&dev);
	if (!dev) return false;
	if (dev != dev_) {
		release();
		dev_ = dev;  // keeps the reference
		ID3D11DeviceContext* c = nullptr;
		dev->GetImmediateContext(&c);
		ctx_ = c;
	} else {
		dev->Release();
	}
	if (!ctx_ || !shader()) return false;
	if (w != w_ || h != h_) {
		drop();
		w_ = w, h_ = h, nextFind_ = 0;
	}
	if (!look(static_cast<ID3D11DeviceContext*>(ctx_))) return false;
	g.turn = 0;  // the next picture begins
	if (looking_ || !tex_) find();
	if (!tex_ || !floor.ok || !top.ok) return false;
	check(floor);
	if (!srv_ || !scale_.ok) return false;
	Numbers n{{top.a, top.b, top.c, top.eye}, {scale_.zFar, scale_.zNear, kFrom, kFull}, {tw_ / w_, th_ / h_, static_cast<float>(tw_), static_cast<float>(th_)}};
	static_cast<ID3D11DeviceContext*>(ctx_)->UpdateSubresource(static_cast<ID3D11Buffer*>(cb_), 0, nullptr, &n, 0, 0);
	return true;
}

void Mask::bind() {
	auto* ctx = static_cast<ID3D11DeviceContext*>(ctx_);
	if (!ctx || !srv_ || oldPs_) return;
	ID3D11PixelShader* ps = nullptr;
	ID3D11ShaderResourceView* v = nullptr;
	ID3D11Buffer* b = nullptr;
	ctx->PSGetShader(&ps, nullptr, nullptr);
	ctx->PSGetShaderResources(1, 1, &v);
	ctx->PSGetConstantBuffers(0, 1, &b);
	oldPs_ = ps, oldSrv_ = v, oldCb_ = b;
	auto* mine = static_cast<ID3D11ShaderResourceView*>(srv_);
	auto* cb = static_cast<ID3D11Buffer*>(cb_);
	ctx->PSSetShader(static_cast<ID3D11PixelShader*>(ps_), nullptr, 0);
	ctx->PSSetShaderResources(1, 1, &mine);
	ctx->PSSetConstantBuffers(0, 1, &cb);
}

void Mask::unbind() {
	auto* ctx = static_cast<ID3D11DeviceContext*>(ctx_);
	if (!ctx || !oldPs_) return;
	auto* ps = static_cast<ID3D11PixelShader*>(oldPs_);
	auto* v = static_cast<ID3D11ShaderResourceView*>(oldSrv_);
	auto* b = static_cast<ID3D11Buffer*>(oldCb_);
	ctx->PSSetShader(ps, nullptr, 0);
	ctx->PSSetShaderResources(1, 1, &v);
	ctx->PSSetConstantBuffers(0, 1, &b);
	drop1<ID3D11PixelShader>(oldPs_);
	drop1<ID3D11ShaderResourceView>(oldSrv_);
	drop1<ID3D11Buffer>(oldCb_);
}

void Mask::begin(ImDrawList* dl) {
	dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<Mask*>(c->UserCallbackData)->bind(); }, this);
}
void Mask::end(ImDrawList* dl) {
	dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<Mask*>(c->UserCallbackData)->unbind(); }, this);
}

std::string Mask::takeLog() {
	std::string out;
	out.swap(log_);
	while (!out.empty() && out.back() == '\n') out.pop_back();
	return out;
}

void Mask::drop() {
	g.tex = nullptr;
	g.bound = false;
	for (int i = 0; i < kSlots; i++) {
		if (g.copy[i]) g.copy[i]->Release();
		g.copy[i] = nullptr, g.fresh[i] = false;
	}
	drop1<ID3D11ShaderResourceView>(srv_);
	drop1<ID3D11Texture2D>(back_);
	drop1<ID3D11Texture2D>(tex_);
	copying_ = false;
	slot_ = -1, trying_ = foundAt_ = rounds_ = bad_ = 0;
	scale_ = found_ = Scale{};
}

void Mask::release() {
	if (!dev_) return;
	lookAway();
	Sleep(60);  // a call that is on its way through ours
	forgetSeen();
	looking_ = false;
	drop();
	drop1<ID3D11PixelShader>(ps_);
	drop1<ID3D11Buffer>(cb_);
	drop1<ID3D11DeviceContext>(ctx_);
	drop1<ID3D11Device>(dev_);
	noShader_ = said_ = false;
	nextFind_ = 0;
}

}  // namespace depth
}  // namespace rlcc
