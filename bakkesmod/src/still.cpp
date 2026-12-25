// See still.h.
#include "still.h"

#include <windows.h>
#include <d3d11.h>

#include "imgui.h"

namespace rlcc {
namespace still {

void Picture::take(ImDrawList* dl, void* anyTexture) {
	ok_ = false;
	if (!anyTexture) return;
	ID3D11Device* dev = nullptr;
	static_cast<ID3D11ShaderResourceView*>(anyTexture)->GetDevice(&dev);
	if (!dev) return;
	if (dev_) static_cast<ID3D11Device*>(dev_)->Release();
	dev_ = dev;  // keeps the reference
	dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<Picture*>(c->UserCallbackData)->copy(); }, this);
}

void Picture::copy() {
	auto* dev = static_cast<ID3D11Device*>(dev_);
	if (!dev) return;
	ID3D11DeviceContext* ctx = nullptr;
	dev->GetImmediateContext(&ctx);
	ID3D11RenderTargetView* rt = nullptr;
	ctx->OMGetRenderTargets(1, &rt, nullptr);
	ID3D11Resource* res = nullptr;
	ID3D11Texture2D* from = nullptr;
	if (rt) {
		rt->GetResource(&res);
		if (res) res->QueryInterface(__uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&from));
	}
	if (from) {
		D3D11_TEXTURE2D_DESC d{};
		from->GetDesc(&d);
		D3D11_RENDER_TARGET_VIEW_DESC v{};
		rt->GetDesc(&v);
		if (!srv_ || w_ != d.Width || h_ != d.Height || format_ != static_cast<int>(v.Format)) {
			// the old one goes with its last use: the graphics card keeps what it still draws with
			if (srv_) static_cast<ID3D11ShaderResourceView*>(srv_)->Release();
			if (tex_) static_cast<ID3D11Texture2D*>(tex_)->Release();
			srv_ = tex_ = nullptr;
			D3D11_TEXTURE2D_DESC c{};
			c.Width = d.Width, c.Height = d.Height, c.MipLevels = 1, c.ArraySize = 1;
			c.Format = d.Format;
			c.SampleDesc.Count = 1;
			c.BindFlags = D3D11_BIND_SHADER_RESOURCE;
			D3D11_SHADER_RESOURCE_VIEW_DESC s{};
			s.Format = v.Format;
			s.ViewDimension = D3D11_SRV_DIMENSION_TEXTURE2D;
			s.Texture2D.MipLevels = 1;
			ID3D11Texture2D* t = nullptr;
			ID3D11ShaderResourceView* r = nullptr;
			if (SUCCEEDED(dev->CreateTexture2D(&c, nullptr, &t)) && SUCCEEDED(dev->CreateShaderResourceView(t, &s, &r))) tex_ = t, srv_ = r, w_ = d.Width, h_ = d.Height, format_ = static_cast<int>(v.Format);
			else if (t) t->Release();
		}
		if (tex_) {
			if (d.SampleDesc.Count > 1) ctx->ResolveSubresource(static_cast<ID3D11Texture2D*>(tex_), 0, from, 0, v.Format);
			else ctx->CopySubresourceRegion(static_cast<ID3D11Texture2D*>(tex_), 0, 0, 0, 0, from, 0, nullptr);
			ok_ = true;
		}
		from->Release();
	}
	if (res) res->Release();
	if (rt) rt->Release();
	ctx->Release();
}

bool Picture::have(const ImVec2& size) const {
	return srv_ && ok_ && w_ == static_cast<uint32_t>(size.x + .5f) && h_ == static_cast<uint32_t>(size.y + .5f);
}

void Picture::draw(ImDrawList* dl, const ImVec2& size) {
	if (!have(size)) return;
	// without the blending: what the game leaves in the picture's alpha means nothing
	dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<Picture*>(c->UserCallbackData)->solid(true); }, this);
	dl->AddImage(srv_, ImVec2(0, 0), size);
	dl->AddCallback([](const ImDrawList*, const ImDrawCmd* c) { static_cast<Picture*>(c->UserCallbackData)->solid(false); }, this);
}

void Picture::solid(bool on) {
	auto* dev = static_cast<ID3D11Device*>(dev_);
	if (!dev || on == solid_) return;
	ID3D11DeviceContext* ctx = nullptr;
	dev->GetImmediateContext(&ctx);
	if (on) {
		ID3D11BlendState* was = nullptr;
		UINT mask = 0;
		ctx->OMGetBlendState(&was, factor_, &mask);
		old_ = was, mask_ = mask;
		ctx->OMSetBlendState(nullptr, nullptr, 0xFFFFFFFFu);
	} else {
		ctx->OMSetBlendState(static_cast<ID3D11BlendState*>(old_), factor_, mask_);
		if (old_) static_cast<ID3D11BlendState*>(old_)->Release();
		old_ = nullptr;
	}
	solid_ = on;
	ctx->Release();
}

}  // namespace still
}  // namespace rlcc
