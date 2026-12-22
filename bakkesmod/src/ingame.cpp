// The hub's picture in Rocket League: the pipes and the texture (see ingame.h).
#include "ingame.h"

#include <algorithm>
#include <chrono>
#include <cstring>

#include <windows.h>
#include <d3d11.h>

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

bool validHead(const FrameHead& f) {
	return f.magic == kMagic && f.pageW && f.pageH && f.pageW <= kMaxSide && f.pageH <= kMaxSide && f.w && f.h && f.w <= f.pageW && f.h <= f.pageH &&
	       f.x <= f.pageW - f.w && f.y <= f.pageH - f.h;
}

void plainAlpha(const uint8_t* from, uint8_t* to, size_t pixels) {
	for (size_t i = 0; i < pixels; i++, from += 4, to += 4) {
		const uint32_t a = from[3];
		if (a == 255 || a == 0) {
			std::memcpy(to, from, 4);
			continue;
		}
		for (int c = 0; c < 3; c++) to[c] = static_cast<uint8_t>(std::min<uint32_t>(255, (from[c] * 255u + a / 2) / a));
		to[3] = static_cast<uint8_t>(a);
	}
}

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
	releaseTexture();
	std::lock_guard<std::mutex> lk(mx_);
	page_.clear();
	w_ = h_ = dx1_ = 0;
}

void View::readLoop() {
	std::vector<uint8_t> buf;
	while (run_) {
		HANDLE h = openPipe(L"\\\\.\\pipe\\boosthub-ingame-view", GENERIC_READ);
		if (!h) {
			std::this_thread::sleep_for(std::chrono::milliseconds(300));
			continue;
		}
		connected_ = true;
		FrameHead f;
		while (run_ && readAll(h, &f, sizeof f) && validHead(f)) {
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
				plainAlpha(&buf[static_cast<size_t>(r) * f.w * 4], &page_[(static_cast<size_t>(f.y + r) * w_ + f.x) * 4], f.w);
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
		std::this_thread::sleep_for(std::chrono::milliseconds(300));
	}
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
		if (!h) h = openPipe(L"\\\\.\\pipe\\boosthub-ingame-input", GENERIC_WRITE);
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
	srv_ = tex_ = nullptr;
	texW_ = texH_ = 0;
}

void* View::texture(void* anyTexture) {
	std::lock_guard<std::mutex> lk(mx_);
	if (!w_ || page_.empty()) return nullptr;
	if (!dx1_ && srv_) return srv_;
	if (!anyTexture) return srv_;
	ID3D11Device* dev = nullptr;
	static_cast<ID3D11ShaderResourceView*>(anyTexture)->GetDevice(&dev);
	if (!dev) return srv_;
	if (srv_ && (texW_ != w_ || texH_ != h_)) releaseTexture();
	if (!srv_) {
		D3D11_TEXTURE2D_DESC d{};
		d.Width = w_, d.Height = h_, d.MipLevels = 1, d.ArraySize = 1;
		d.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
		d.SampleDesc.Count = 1;
		d.BindFlags = D3D11_BIND_SHADER_RESOURCE;
		ID3D11Texture2D* t = nullptr;
		ID3D11ShaderResourceView* v = nullptr;
		if (SUCCEEDED(dev->CreateTexture2D(&d, nullptr, &t)) && SUCCEEDED(dev->CreateShaderResourceView(t, nullptr, &v))) {
			tex_ = t, srv_ = v, texW_ = w_, texH_ = h_;
			dx0_ = dy0_ = 0, dx1_ = w_, dy1_ = h_;
		} else if (t) {
			t->Release();
		}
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
