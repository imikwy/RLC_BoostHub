// The hub's picture in Rocket League: the pipes and the texture (see ingame.h).
#include "ingame.h"
#include "twin.h"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstring>

#include <windows.h>
#include <d3d11_1.h>

namespace rlcc {
namespace ingame {

namespace {
double epochMs() {
	return std::chrono::duration<double, std::milli>(std::chrono::system_clock::now().time_since_epoch()).count();
}
HANDLE openPipe(const wchar_t* name, DWORD access) {
	HANDLE h = CreateFileW(name, access, 0, nullptr, OPEN_EXISTING, SECURITY_SQOS_PRESENT | SECURITY_ANONYMOUS, nullptr);
	return h == INVALID_HANDLE_VALUE ? nullptr : h;
}
bool readAll(HANDLE h, void* to, size_t n) {
	auto* p = static_cast<uint8_t*>(to);
	while (n) {
		DWORD got = 0;
		if (!ReadFile(h, p, static_cast<DWORD>(std::min<size_t>(n, 1u << 20)), &got, nullptr) || !got) return false;
		p += got;
		n -= got;
	}
	return true;
}
}  // namespace

void View::start() {
	if (run_.exchange(true)) return;
	reader_ = std::thread([this] { readLoop(); });
	writer_ = std::thread([this] { writeLoop(); });
}

void View::stop() {
	if (!run_.exchange(false)) return;
	outCv_.notify_all();
	// a thread waiting in the pipe is woken until it is gone
	for (std::thread* t : {&reader_, &writer_}) {
		while (t->joinable()) {
			CancelSynchronousIo(t->native_handle());
			if (WaitForSingleObject(t->native_handle(), 20) == WAIT_OBJECT_0) t->join();
		}
	}
	old_ = true;  // the texture itself stays: the picture that is being drawn right now may still use it
	std::lock_guard<std::mutex> lk(mx_);
	if (shared_.handle) CloseHandle(shared_.handle);  // the hub sees the pipe closed and takes its picture back itself
	shared_ = Shared{};
	page_.clear();
	w_ = h_ = dx1_ = 0;
}

void View::readLoop() {
	std::vector<uint8_t> buf;
	while (run_) {
		HANDLE h = openPipe((L"\\\\.\\pipe\\boosthub-ingame-view" + twin()).c_str(), GENERIC_READ);
		if (!h) {
			std::this_thread::sleep_for(std::chrono::milliseconds(300));
			continue;
		}
		connected_ = true;
		FrameHead f;
		while (run_ && readAll(h, &f, sizeof f)) {
			if (f.magic == kCommand) {
				if (!f.x || f.x > kMaxCommand) break;
				std::string line(f.x, '\0');
				if (!readAll(h, &line[0], line.size())) break;
				std::lock_guard<std::mutex> lk(mx_);
				if (commands_.size() < 64) commands_.push_back(std::move(line));
				continue;
			}
			if (!validHead(f)) break;
			if (f.magic != kMagic) {
				uint64_t handle = 0;
				if (!readAll(h, &handle, sizeof handle) || !takeShared(h, f, handle)) break;
				continue;
			}
			const size_t bytes = static_cast<size_t>(f.w) * f.h * 4;
			if (buf.size() < bytes) buf.resize(bytes);
			if (!readAll(h, buf.data(), bytes)) break;
			std::lock_guard<std::mutex> lk(mx_);
			if (w_ != f.pageW || h_ != f.pageH) {
				w_ = f.pageW, h_ = f.pageH;
				page_.assign(static_cast<size_t>(w_) * h_ * 4, 0);
				dx0_ = dy0_ = 0, dx1_ = w_, dy1_ = h_;
			}
			for (uint32_t r = 0; r < f.h; r++)
				std::memcpy(&page_[(static_cast<size_t>(f.y + r) * w_ + f.x) * 4], &buf[static_cast<size_t>(r) * f.w * 4], static_cast<size_t>(f.w) * 4);
			if (!dx1_) {
				dx0_ = f.x, dy0_ = f.y, dx1_ = f.x + f.w, dy1_ = f.y + f.h;
			} else {
				dx0_ = std::min(dx0_, f.x), dy0_ = std::min(dy0_, f.y);
				dx1_ = std::max(dx1_, f.x + f.w), dy1_ = std::max(dy1_, f.y + f.h);
			}
			const double late = epochMs() - f.sentAt;
			stats_.frames++;
			stats_.bytes += static_cast<double>(bytes);
			stats_.lateMs += late;
			stats_.worstMs = std::max(stats_.worstMs, late);
		}
		connected_ = false;
		CloseHandle(h);
		if (hub_) CloseHandle(hub_);
		hub_ = nullptr;
		std::this_thread::sleep_for(std::chrono::milliseconds(300));
	}
}

void View::drop(Shared& s) {
	if (s.handle) CloseHandle(s.handle);
	if (s.handle && !s.probe) send("{\"t\":\"done\",\"n\":" + std::to_string(s.seq) + "}");
	s = Shared{};
}

/** the hub's handle means nothing in this process: ours is made from it. The newest picture takes the place of one that
 *  was never drawn */
bool View::takeShared(void* pipe, const FrameHead& f, uint64_t handle) {
	if (!hub_) {
		ULONG pid = 0;
		if (GetNamedPipeServerProcessId(pipe, &pid)) hub_ = OpenProcess(PROCESS_DUP_HANDLE, FALSE, pid);
	}
	Shared s;
	s.seq = f.seq, s.w = f.pageW, s.h = f.pageH, s.probe = f.magic == kProbe;
	HANDLE mine = nullptr;
	if (!hub_ || !DuplicateHandle(hub_, reinterpret_cast<HANDLE>(handle), GetCurrentProcess(), &mine, 0, FALSE, DUPLICATE_SAME_ACCESS)) {
		send(std::string("{\"t\":\"share\",\"ok\":false,\"why\":\"") + (hub_ ? "handle " : "process ") + std::to_string(GetLastError()) + "\"}");
		if (!s.probe) send("{\"t\":\"done\",\"n\":" + std::to_string(s.seq) + "}");
		return true;
	}
	s.handle = mine;
	const double late = epochMs() - f.sentAt;
	std::lock_guard<std::mutex> lk(mx_);
	drop(shared_);
	shared_ = s;
	if (!s.probe) stats_.frames++, stats_.lateMs += late, stats_.worstMs = std::max(stats_.worstMs, late);
	return true;
}

bool View::ownTexture(void* device, uint32_t w, uint32_t h) {
	if (srv_ && texW_ == w && texH_ == h) return true;
	releaseTexture();
	auto* dev = static_cast<ID3D11Device*>(device);
	D3D11_TEXTURE2D_DESC d{};
	d.Width = w, d.Height = h, d.MipLevels = 1, d.ArraySize = 1;
	d.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
	d.SampleDesc.Count = 1;
	d.BindFlags = D3D11_BIND_SHADER_RESOURCE;
	ID3D11Texture2D* t = nullptr;
	ID3D11ShaderResourceView* v = nullptr;
	if (SUCCEEDED(dev->CreateTexture2D(&d, nullptr, &t)) && SUCCEEDED(dev->CreateShaderResourceView(t, nullptr, &v))) {
		tex_ = t, srv_ = v, texW_ = w, texH_ = h;
		return true;
	}
	if (t) t->Release();
	return false;
}

bool View::copyShared(void* device, const Shared& s, std::string* why) {
	auto* dev = static_cast<ID3D11Device*>(device);
	char b[80];
	const auto no = [&](const char* what, HRESULT hr) {
		std::snprintf(b, sizeof b, "%s %08lx", what, static_cast<unsigned long>(hr));
		*why = b;
		return true;
	};
	ID3D11Device1* dev1 = nullptr;
	HRESULT hr = dev->QueryInterface(__uuidof(ID3D11Device1), reinterpret_cast<void**>(&dev1));
	if (FAILED(hr)) return no("device", hr);
	ID3D11Texture2D* from = nullptr;
	hr = dev1->OpenSharedResource1(static_cast<HANDLE>(s.handle), __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&from));
	dev1->Release();
	if (FAILED(hr)) return no("open", hr);  // the hub draws on another graphics card, as a rule
	D3D11_TEXTURE2D_DESC d{};
	from->GetDesc(&d);
	bool done = true;
	if (d.Format != DXGI_FORMAT_B8G8R8A8_UNORM || d.SampleDesc.Count != 1 || d.Width < s.w || d.Height < s.h) {
		no("format", static_cast<HRESULT>(d.Format));
	} else {
		IDXGIKeyedMutex* mutex = nullptr;
		from->QueryInterface(__uuidof(IDXGIKeyedMutex), reinterpret_cast<void**>(&mutex));
		hr = mutex ? mutex->AcquireSync(0, 0) : S_OK;
		if (hr == static_cast<HRESULT>(WAIT_TIMEOUT)) {
			done = false;
		} else if (FAILED(hr) || hr == static_cast<HRESULT>(WAIT_ABANDONED)) {
			no("mutex", hr);
		} else {
			if (!s.probe) {
				ID3D11DeviceContext* ctx = nullptr;
				dev->GetImmediateContext(&ctx);
				if (ownTexture(dev, s.w, s.h)) {
					const D3D11_BOX box{0, 0, 0, s.w, s.h, 1};
					ctx->CopySubresourceRegion(static_cast<ID3D11Texture2D*>(tex_), 0, 0, 0, 0, from, 0, &box);
					old_ = false;
				}
				if (!mutex) ctx->Flush();
				ctx->Release();
			}
			if (mutex) mutex->ReleaseSync(0);
		}
		if (mutex) mutex->Release();
	}
	from->Release();
	return done;
}

void View::blend(bool on) {
	if (!srv_) return;
	ID3D11Device* dev = nullptr;
	static_cast<ID3D11ShaderResourceView*>(srv_)->GetDevice(&dev);
	if (!dev) return;
	ID3D11DeviceContext* ctx = nullptr;
	dev->GetImmediateContext(&ctx);
	if (on && !blend_) {
		D3D11_BLEND_DESC d{};
		auto& t = d.RenderTarget[0];
		t.BlendEnable = TRUE;
		t.SrcBlend = D3D11_BLEND_ONE, t.DestBlend = D3D11_BLEND_INV_SRC_ALPHA, t.BlendOp = D3D11_BLEND_OP_ADD;
		t.SrcBlendAlpha = D3D11_BLEND_INV_SRC_ALPHA, t.DestBlendAlpha = D3D11_BLEND_ZERO, t.BlendOpAlpha = D3D11_BLEND_OP_ADD;  // as ImGui has it
		t.RenderTargetWriteMask = D3D11_COLOR_WRITE_ENABLE_ALL;
		ID3D11BlendState* made = nullptr;
		if (SUCCEEDED(dev->CreateBlendState(&d, &made))) blend_ = made;
	}
	if (on && blend_ && !blending_) {
		ID3D11BlendState* old = nullptr;
		UINT mask = 0;
		ctx->OMGetBlendState(&old, oldFactor_, &mask);
		oldBlend_ = old, oldMask_ = mask, blending_ = true;
		const float none[4] = {};
		ctx->OMSetBlendState(static_cast<ID3D11BlendState*>(blend_), none, 0xFFFFFFFFu);
	} else if (!on && blending_) {
		ctx->OMSetBlendState(static_cast<ID3D11BlendState*>(oldBlend_), oldFactor_, oldMask_);
		if (oldBlend_) static_cast<ID3D11BlendState*>(oldBlend_)->Release();
		oldBlend_ = nullptr;
		blending_ = false;
	}
	ctx->Release();
	dev->Release();
}

std::vector<std::string> View::takeCommands() {
	std::lock_guard<std::mutex> lk(mx_);
	std::vector<std::string> out;
	out.swap(commands_);
	return out;
}

void View::send(std::string line) {
	{
		std::lock_guard<std::mutex> lk(outMx_);
		if (out_.size() > 400) return;  // nobody reads: the hub is gone
		out_.push_back(std::move(line));
	}
	outCv_.notify_one();
}

void View::writeLoop() {
	HANDLE h = nullptr;
	while (run_) {
		std::string all;
		{
			std::unique_lock<std::mutex> lk(outMx_);
			outCv_.wait_for(lk, std::chrono::milliseconds(500), [this] { return !run_ || !out_.empty(); });
			for (auto& l : out_) all += l + "\n";
			out_.clear();
		}
		if (all.empty()) continue;
		if (!h) h = openPipe((L"\\\\.\\pipe\\boosthub-ingame-input" + twin()).c_str(), GENERIC_WRITE);
		DWORD done = 0;
		if (h && !WriteFile(h, all.data(), static_cast<DWORD>(all.size()), &done, nullptr)) {
			CloseHandle(h);
			h = nullptr;
		}
	}
	if (h) CloseHandle(h);
}

void View::releaseTexture() {
	if (srv_) static_cast<ID3D11ShaderResourceView*>(srv_)->Release();
	if (tex_) static_cast<ID3D11Texture2D*>(tex_)->Release();
	if (blend_) static_cast<ID3D11BlendState*>(blend_)->Release();
	srv_ = tex_ = blend_ = nullptr;
	texW_ = texH_ = 0;
}

void* View::texture(void* anyTexture) {
	Shared now;
	{
		std::lock_guard<std::mutex> lk(mx_);
		std::swap(now, shared_);
	}
	if (now.handle) {
		ID3D11Device* dev = nullptr;
		if (anyTexture) static_cast<ID3D11ShaderResourceView*>(anyTexture)->GetDevice(&dev);
		std::string why;
		LARGE_INTEGER a, b, fr;
		QueryPerformanceCounter(&a);
		const bool through = dev && copyShared(dev, now, &why);
		QueryPerformanceCounter(&b);
		QueryPerformanceFrequency(&fr);
		if (dev) dev->Release();
		std::lock_guard<std::mutex> lk(mx_);
		if (!through) {
			if (shared_.handle) drop(now);  // a newer one is there
			else shared_ = now;
		} else {
			stats_.uploads++;
			stats_.uploadMs += (b.QuadPart - a.QuadPart) * 1000.0 / fr.QuadPart;
			if (now.probe || !why.empty()) send(std::string("{\"t\":\"share\",\"ok\":") + (why.empty() ? "true" : "false") + ",\"why\":\"" + why + "\"}");
			drop(now);
		}
	}
	std::lock_guard<std::mutex> lk(mx_);
	if (!w_ || page_.empty()) return old_ ? nullptr : srv_;  // the pictures come as textures (or none came yet)
	if (!dx1_ && srv_) return srv_;
	if (!anyTexture) return srv_;
	ID3D11Device* dev = nullptr;
	static_cast<ID3D11ShaderResourceView*>(anyTexture)->GetDevice(&dev);
	if (!dev) return srv_;
	if (!srv_ || texW_ != w_ || texH_ != h_) {
		if (ownTexture(dev, w_, h_)) dx0_ = dy0_ = 0, dx1_ = w_, dy1_ = h_;
	}
	if (srv_ && dx1_) {
		LARGE_INTEGER a, b, fr;
		QueryPerformanceCounter(&a);
		ID3D11DeviceContext* ctx = nullptr;
		dev->GetImmediateContext(&ctx);
		D3D11_BOX box{dx0_, dy0_, 0, dx1_, dy1_, 1};
		ctx->UpdateSubresource(static_cast<ID3D11Texture2D*>(tex_), 0, &box, &page_[(static_cast<size_t>(dy0_) * w_ + dx0_) * 4], w_ * 4, 0);
		ctx->Release();
		dx1_ = 0;
		old_ = false;
		QueryPerformanceCounter(&b);
		QueryPerformanceFrequency(&fr);
		stats_.uploads++;
		stats_.uploadMs += (b.QuadPart - a.QuadPart) * 1000.0 / fr.QuadPart;
	}
	dev->Release();
	return srv_;
}

Stats View::takeStats() {
	std::lock_guard<std::mutex> lk(mx_);
	Stats s = stats_;
	stats_ = Stats{};
	stats_.since = static_cast<int64_t>(epochMs());
	return s;
}

}  // namespace ingame
}  // namespace rlcc
