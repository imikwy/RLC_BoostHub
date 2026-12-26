// The in-game menu without the game: draws gamemenu::draw (the same code as the plugin) into a 1920x1080 picture
// over a background picture, for every page and both contexts, and saves PNG files. For the look; nothing here
// runs in Rocket League.
//
//   rlcc_menu_preview.exe <out folder> [background.jpg|png] [de|en]

#include <windows.h>
#include <d3d11.h>
#include <wincodec.h>

#include <cmath>
#include <cstdio>
#include <string>
#include <utility>
#include <vector>

#include "imgui.h"
#include "imgui_impl_dx11.h"

#include "gamemenu.h"
#include "gamemenu_draw.h"
#include "report.h"

#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "windowscodecs.lib")

using namespace rlcc;

namespace {

ID3D11Device* dev = nullptr;
ID3D11DeviceContext* ctx = nullptr;
IWICImagingFactory* wic = nullptr;

bool loadImage(const std::wstring& file, std::vector<uint8_t>& rgba, UINT& w, UINT& h) {
	IWICBitmapDecoder* dec = nullptr;
	if (FAILED(wic->CreateDecoderFromFilename(file.c_str(), nullptr, GENERIC_READ, WICDecodeMetadataCacheOnLoad, &dec))) return false;
	IWICBitmapFrameDecode* fr = nullptr;
	IWICFormatConverter* cv = nullptr;
	bool ok = SUCCEEDED(dec->GetFrame(0, &fr)) && SUCCEEDED(wic->CreateFormatConverter(&cv)) &&
	          SUCCEEDED(cv->Initialize(fr, GUID_WICPixelFormat32bppRGBA, WICBitmapDitherTypeNone, nullptr, 0.0, WICBitmapPaletteTypeCustom)) && SUCCEEDED(cv->GetSize(&w, &h));
	if (ok) {
		rgba.resize(static_cast<size_t>(w) * h * 4);
		ok = SUCCEEDED(cv->CopyPixels(nullptr, w * 4, static_cast<UINT>(rgba.size()), rgba.data()));
	}
	if (cv) cv->Release();
	if (fr) fr->Release();
	dec->Release();
	return ok;
}

bool savePng(const std::wstring& file, const uint8_t* rgba, UINT w, UINT h, UINT pitch) {
	IWICStream* st = nullptr;
	IWICBitmapEncoder* enc = nullptr;
	IWICBitmapFrameEncode* fr = nullptr;
	bool ok = SUCCEEDED(wic->CreateStream(&st)) && SUCCEEDED(st->InitializeFromFilename(file.c_str(), GENERIC_WRITE)) &&
	          SUCCEEDED(wic->CreateEncoder(GUID_ContainerFormatPng, nullptr, &enc)) && SUCCEEDED(enc->Initialize(st, WICBitmapEncoderNoCache)) &&
	          SUCCEEDED(enc->CreateNewFrame(&fr, nullptr)) && SUCCEEDED(fr->Initialize(nullptr)) && SUCCEEDED(fr->SetSize(w, h));
	WICPixelFormatGUID fmt = GUID_WICPixelFormat32bppRGBA;
	ok = ok && SUCCEEDED(fr->SetPixelFormat(&fmt)) && SUCCEEDED(fr->WritePixels(h, pitch, pitch * h, const_cast<uint8_t*>(rgba))) && SUCCEEDED(fr->Commit()) && SUCCEEDED(enc->Commit());
	if (fr) fr->Release();
	if (enc) enc->Release();
	if (st) st->Release();
	return ok;
}

ID3D11ShaderResourceView* texture(const std::vector<uint8_t>& rgba, UINT w, UINT h) {
	D3D11_TEXTURE2D_DESC d{};
	d.Width = w, d.Height = h, d.MipLevels = 1, d.ArraySize = 1, d.Format = DXGI_FORMAT_R8G8B8A8_UNORM, d.SampleDesc.Count = 1;
	d.Usage = D3D11_USAGE_DEFAULT, d.BindFlags = D3D11_BIND_SHADER_RESOURCE;
	D3D11_SUBRESOURCE_DATA sd{rgba.data(), w * 4, 0};
	ID3D11Texture2D* t = nullptr;
	if (FAILED(dev->CreateTexture2D(&d, &sd, &t))) return nullptr;
	ID3D11ShaderResourceView* v = nullptr;
	dev->CreateShaderResourceView(t, nullptr, &v);
	t->Release();
	return v;
}

/** a match as it could be: 2v2, the user on blue, shots, goals, saves, a heatmap */
gamemenu::Snap sampleSnap(bool ended) {
	gamemenu::Snap s;
	s.score[0] = 3, s.score[1] = 2;
	s.secs = ended ? 0 : 134;
	s.ended = ended;
	s.names[0] = "Team Vitality", s.names[1] = "Karmine Corp";
	s.cols[0] = 0x2f6fe0, s.cols[1] = 0xf08a24;
	s.players = {{"ikwy", 0, 642, 2, 1, 2, 5, true, false}, {"zen", 0, 455, 1, 1, 1, 3, false, true},
	             {"Atow.", 1, 512, 1, 0, 3, 4, false, true}, {"vatira", 1, 388, 1, 1, 0, 2, false, true}};
	// every player's own match: a heatmap of their own (a blob where they mostly were) and their numbers
	const float spots[4][2] = {{-0.2f, -0.35f}, {0.3f, 0.2f}, {0.1f, -0.1f}, {-0.4f, 0.45f}};
	const float nums[4][4] = {{4.82f, 105.f, 1240.f, 48.f}, {4.31f, 98.f, 1060.f, 31.f}, {5.02f, 112.f, 1390.f, 55.f}, {3.96f, 91.f, 870.f, 22.f}};
	for (size_t k = 0; k < s.players.size(); k++) {
		gamemenu::Player& p = s.players[k];
		p.heat.assign(report::kCols * report::kRows, 0);
		for (int r = 0; r < report::kRows; r++)
			for (int c = 0; c < report::kCols; c++) {
				const float x = (c - 11.5f) / 12.f - spots[k][0], y = (r - 15.5f) / 16.f - spots[k][1];
				const float v = 60.f * std::exp(-(x * x * 3.f + y * y * 4.f)) + 20.f * std::exp(-((x - 0.4f) * (x - 0.4f) * 8.f + (y - 0.6f) * (y - 0.6f) * 6.f));
				p.heat[static_cast<size_t>(r * report::kCols + c)] = static_cast<uint32_t>(v);
			}
		p.heatSamples = 600;
		p.km = nums[k][0], p.kmh = nums[k][1], p.boostUsed = nums[k][2], p.airSecs = nums[k][3];
	}
	// each mark with the ball's place and speed, as the game gives them (goalPoint: where on the goal)
	auto mark = [&](gamemenu::Stat st, int team, float x, float y, float z, float vx, float vy, float vz, const char* who, float t) {
		gamemenu::Mark m{st, team, x, y, who, t};
		if (st != gamemenu::Stat::Save) m.onGoal = gamemenu::goalPoint(team, x, y, z, vx, vy, vz, st == gamemenu::Stat::Goal, m.gx, m.gz);
		gamemenu::addMark(s.marks, m);
	};
	mark(gamemenu::Stat::Shot, 0, 400.f, 3600.f, 300.f, -150.f, 2200.f, 120.f, "ikwy", 20.f);
	mark(gamemenu::Stat::Goal, 0, -620.f, 5150.f, 480.f, 0, 0, 0, "ikwy", 45.f);
	mark(gamemenu::Stat::Shot, 0, -1500.f, 2900.f, 120.f, 600.f, 1900.f, 250.f, "zen", 60.f);
	mark(gamemenu::Stat::Save, 0, 200.f, -4900.f, 200.f, 0, 0, 0, "zen", 70.f);
	mark(gamemenu::Stat::Shot, 1, 800.f, -3300.f, 200.f, 0, -2000.f, 200.f, "Atow.", 80.f);
	mark(gamemenu::Stat::Goal, 1, 100.f, -5100.f, 140.f, 0, 0, 0, "Atow.", 95.f);
	mark(gamemenu::Stat::Shot, 1, -900.f, -2600.f, 200.f, 0, -2000.f, 200.f, "vatira", 120.f);
	mark(gamemenu::Stat::Goal, 0, 640.f, 5150.f, 150.f, 0, 0, 0, "zen", 150.f);
	mark(gamemenu::Stat::Save, 1, -100.f, 4950.f, 300.f, 0, 0, 0, "vatira", 170.f);
	mark(gamemenu::Stat::Shot, 0, 1200.f, 4200.f, 500.f, -900.f, 1700.f, -100.f, "ikwy", 200.f);
	mark(gamemenu::Stat::Shot, 0, 100.f, 3900.f, 200.f, 50.f, 2400.f, 380.f, "ikwy", 240.f);
	mark(gamemenu::Stat::Goal, 0, 300.f, 5150.f, 560.f, 0, 0, 0, "ikwy", 286.f);
	mark(gamemenu::Stat::Goal, 1, -400.f, -5150.f, 300.f, 0, 0, 0, "vatira", 266.f);
	return s;
}

}  // namespace

int wmain(int argc, wchar_t** argv) {
	const std::wstring out = argc > 1 ? argv[1] : L".";
	const std::wstring bg = argc > 2 ? argv[2] : L"";
	const bool de = argc > 3 ? std::wstring(argv[3]) != L"en" : true;
	CoInitializeEx(nullptr, COINIT_MULTITHREADED);
	CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&wic));
	if (!wic || FAILED(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &dev, nullptr, &ctx))) {
		std::fprintf(stderr, "no D3D11 device\n");
		return 1;
	}
	const UINT W = argc>6 ? 1600 : 1920, H = W*9/16;
	D3D11_TEXTURE2D_DESC td{};
	td.Width = W, td.Height = H, td.MipLevels = 1, td.ArraySize = 1, td.Format = DXGI_FORMAT_R8G8B8A8_UNORM, td.SampleDesc.Count = 1;
	td.Usage = D3D11_USAGE_DEFAULT, td.BindFlags = D3D11_BIND_RENDER_TARGET;
	ID3D11Texture2D* rt = nullptr;
	dev->CreateTexture2D(&td, nullptr, &rt);
	ID3D11RenderTargetView* rtv = nullptr;
	dev->CreateRenderTargetView(rt, nullptr, &rtv);
	td.Usage = D3D11_USAGE_STAGING, td.BindFlags = 0, td.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
	ID3D11Texture2D* staging = nullptr;
	dev->CreateTexture2D(&td, nullptr, &staging);

	ImGui::CreateContext();
	ImGuiIO& io = ImGui::GetIO();
	io.DisplaySize = ImVec2(static_cast<float>(W), static_cast<float>(H));
	io.IniFilename = nullptr;
	// the plugin's fonts: Segoe UI Black (Italic) for the score and labels, Segoe UI for text
	ImFont* black = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\seguibl.ttf", 44.f);
	ImFont* italic = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\seguibli.ttf", 88.f);
	ImFont* body = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\segoeui.ttf", 30.f, nullptr, io.Fonts->GetGlyphRangesDefault());
	ImFont* light = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\seguisb.ttf", 24.f);
	ImFont* semi = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\seguisb.ttf", 34.f);
	ImFont* hero = io.Fonts->AddFontFromFileTTF("C:\\Windows\\Fonts\\seguibli.ttf", 92.f);
	if (!black || !body) io.Fonts->AddFontDefault();
	ImFont *grotesk=nullptr, *manrope=nullptr, *wide=nullptr, *mono=nullptr;
    ID3D11ShaderResourceView *arena=nullptr, *rank=nullptr, *portrait=nullptr, *nexus=nullptr;
    if(argc>4){
        std::wstring assets=argv[4];
        auto font=[&](const char* name,int size){
            const auto file=std::string("../core/assets/ranked/postmatch/")+name+".ttf";
            return io.Fonts->AddFontFromFileTTF(file.c_str(),float(size));
        };
        grotesk=font("space-grotesk",42);manrope=font("manrope",42);
        wide=font("unbounded",68);mono=font("ibm-plex-mono",22);
        std::vector<uint8_t> pixels;
        UINT w=0,h=0;
        if(loadImage(assets+L"/ranked/postmatch/nexus.png",pixels,w,h)) nexus=texture(pixels,w,h);
        if(argc>5 && loadImage(argv[5],pixels,w,h)) portrait=texture(pixels,w,h);
        if(loadImage(assets+L"/ranked/postmatch/arena.jpg",pixels,w,h)) arena=texture(pixels,w,h);
        if(loadImage(assets+L"/ranks/rl/grand-champion-3.png",pixels,w,h)) rank=texture(pixels,w,h);
    }
    ImGui_ImplDX11_Init(dev, ctx);

	ID3D11ShaderResourceView* bgTex = nullptr;
	if (!bg.empty()) {
		std::vector<uint8_t> px;
		UINT bw = 0, bh = 0;
		if (loadImage(bg, px, bw, bh)) bgTex = texture(px, bw, bh);
	}

	struct Scene {
		const wchar_t* name;
		gamemenu::Context c;
		gamemenu::Page page;
		int focus;
		int next;  // the next-match stage
	};
	const Scene scenes[] = {{L"pause", gamemenu::Context::Pause, gamemenu::Page::Result, 0, 0},
	                        {L"pause-stats", gamemenu::Context::Pause, gamemenu::Page::Result, 2, -1},
	                        {L"post-aero", gamemenu::Context::Post, gamemenu::Page::Result, 0, 1},
                            {L"post-result", gamemenu::Context::Post, gamemenu::Page::Result, 0, 1},
	                        {L"post-stats", gamemenu::Context::Post, gamemenu::Page::Stats, 0, 1},
	                        {L"post-analysis", gamemenu::Context::Post, gamemenu::Page::Analysis, 0, 1},
	                        {L"post-highlights", gamemenu::Context::Post, gamemenu::Page::Highlights, 1, 1},
	                        {L"post-searching", gamemenu::Context::Post, gamemenu::Page::Analysis, 1, 3},
	                        {L"post-analysis-other", gamemenu::Context::Post, gamemenu::Page::Analysis, 0, -2},
	                        {L"post-stats-other", gamemenu::Context::Post, gamemenu::Page::Stats, 0, -2}};
	for (const Scene& sc : scenes) {
		gamemenu::Profile pr;
		pr.on = true, pr.title = "Ranked 2v2", pr.kind = "ranked", pr.canSearch = true, pr.canForfeit = true;
		gamemenu::State st;
		gamemenu::open(st, sc.c, "Pause", 0);
		st.page = sc.page, st.focus = sc.focus;
		if (sc.next == 3) st.searching = true;
		if (sc.next == -1) st.stats = true;
		if (sc.next == -2) st.who = 2;  // another player picked (LT / RT)
		gamemenu::Snap sn = sampleSnap(sc.c == gamemenu::Context::Post);
		if (sc.c == gamemenu::Context::Pause) sn.score[0] = 1, sn.score[1] = 2;  // behind: the forfeit is open
		pr.report.moments.push_back({"slipz","zen",0,102,45.f,true});
        pr.report.rank = "Grand Champion III · Div IV";
        pr.report.lo = 1715; pr.report.hi = 1860; pr.report.delta = 11;
        for (const auto& p : sn.players) pr.report.people.push_back({p.me ? "slipz":p.name,"GC3 DIV4","",p.me,p.team,1834});
        gamemenu::Next nx;
		nx.stage = sc.next < 0 ? 0 : sc.next;
		nx.head = de ? "SIEG 3:2  \xC2\xB7  +11 MMR" : "WIN 3:2  \xC2\xB7  +11 MMR";
		nx.sub = "Champion II  \xC2\xB7  Div III  \xC2\xB7  1214 MMR";
		nx.since = 0, nx.waitMs = 9000;
		float focusY = -1.f;
		for (int frame = 0; frame < 3; frame++) {  // the focus bar settles
			ImGui_ImplDX11_NewFrame();
			io.DeltaTime = 1.f / 60.f;
			ImGui::NewFrame();
			ImDrawList* dl = ImGui::GetForegroundDrawList();
			if (bgTex) dl->AddImage(bgTex, ImVec2(0, 0), ImVec2(static_cast<float>(W), static_cast<float>(H)));
			else {
				// a stand-in for the match behind: a stadium at night, blue stands on the left, orange on the right, the
				// pitch in perspective, the car and the score at the top
				const float fw = static_cast<float>(W), fh = static_cast<float>(H);
				dl->AddRectFilledMultiColor(ImVec2(0, 0), ImVec2(fw, fh * 0.5f), IM_COL32(14, 20, 34, 255), IM_COL32(26, 18, 14, 255), IM_COL32(22, 28, 40, 255), IM_COL32(34, 24, 18, 255));
				dl->AddRectFilledMultiColor(ImVec2(0, fh * 0.36f), ImVec2(fw * 0.5f, fh * 0.52f), IM_COL32(30, 80, 200, 120), IM_COL32(30, 80, 200, 0), IM_COL32(30, 80, 200, 0), IM_COL32(30, 80, 200, 120));
				dl->AddRectFilledMultiColor(ImVec2(fw * 0.5f, fh * 0.36f), ImVec2(fw, fh * 0.52f), IM_COL32(230, 120, 30, 0), IM_COL32(230, 120, 30, 120), IM_COL32(230, 120, 30, 120), IM_COL32(230, 120, 30, 0));
				for (int i = 0; i < 14; i++) {
					const float x = fw * (i / 13.f);
					dl->AddRectFilled(ImVec2(x - 3.f, fh * 0.08f), ImVec2(x + 3.f, fh * 0.1f), i < 7 ? IM_COL32(120, 170, 255, 160) : IM_COL32(255, 180, 110, 160));
				}
				dl->AddRectFilledMultiColor(ImVec2(0, fh * 0.5f), ImVec2(fw, fh), IM_COL32(18, 44, 26, 255), IM_COL32(18, 44, 26, 255), IM_COL32(10, 28, 16, 255), IM_COL32(10, 28, 16, 255));
				for (int i = 0; i < 10; i++) {
					const float y = fh * (0.5f + 0.5f * (i / 10.f) * (i / 10.f));
					dl->AddLine(ImVec2(0, y), ImVec2(fw, y), IM_COL32(255, 255, 255, 10), 2.f);
				}
				dl->AddLine(ImVec2(0, fh * 0.58f), ImVec2(fw * 0.5f, fh * 0.5f), IM_COL32(60, 120, 255, 90), 3.f);
				dl->AddLine(ImVec2(fw, fh * 0.58f), ImVec2(fw * 0.5f, fh * 0.5f), IM_COL32(255, 140, 50, 90), 3.f);
				dl->AddRectFilled(ImVec2(fw * 0.46f, fh * 0.78f), ImVec2(fw * 0.54f, fh * 0.86f), IM_COL32(30, 32, 38, 255), 10.f);
				dl->AddRectFilled(ImVec2(fw * 0.465f, fh * 0.835f), ImVec2(fw * 0.48f, fh * 0.845f), IM_COL32(220, 40, 40, 255), 2.f);
				dl->AddRectFilled(ImVec2(fw * 0.52f, fh * 0.835f), ImVec2(fw * 0.535f, fh * 0.845f), IM_COL32(220, 40, 40, 255), 2.f);
				dl->AddRectFilled(ImVec2(fw * 0.41f, 0), ImVec2(fw * 0.47f, fh * 0.065f), IM_COL32(40, 90, 200, 230), 4.f);
				dl->AddRectFilled(ImVec2(fw * 0.53f, 0), ImVec2(fw * 0.59f, fh * 0.065f), IM_COL32(220, 120, 40, 230), 4.f);
			}
			gamemenu::DrawIn in;
			in.aero = std::wstring(sc.name) == L"post-aero";
            in.design=in.aero?manrope:grotesk;in.display=in.aero?wide:grotesk;in.mono=mono;
            in.nexus=nexus;in.arena=arena;in.avatar=portrait;
            if(rank) in.logos.assign(sn.players.size(),rank);
            in.st = &st, in.profile = &pr, in.snap = &sn, in.next = &nx;
			in.de = de, in.now = 4200, in.W = static_cast<float>(W), in.H = static_cast<float>(H), in.anim = 1.f, in.dt = 1.f, in.focusY = &focusY;
			in.forfeitKeys = de ? "Viereck (X) oder F" : "Square (X) or F";
			in.fonts = {black, italic, body, light, semi, hero};
			gamemenu::DrawOut o;
			gamemenu::draw(dl, in, o);
			ImGui::Render();
			const float clear[4] = {0, 0, 0, 1};
			ctx->OMSetRenderTargets(1, &rtv, nullptr);
			ctx->ClearRenderTargetView(rtv, clear);
			D3D11_VIEWPORT vp{0, 0, static_cast<float>(W), static_cast<float>(H), 0, 1};
			ctx->RSSetViewports(1, &vp);
			ImGui_ImplDX11_RenderDrawData(ImGui::GetDrawData());
		}
		ctx->CopyResource(staging, rt);
		D3D11_MAPPED_SUBRESOURCE m{};
		if (SUCCEEDED(ctx->Map(staging, 0, D3D11_MAP_READ, 0, &m))) {
			std::vector<uint8_t> px(static_cast<size_t>(W) * H * 4);
			for (UINT y = 0; y < H; y++) memcpy(&px[static_cast<size_t>(y) * W * 4], static_cast<uint8_t*>(m.pData) + y * m.RowPitch, W * 4);
			ctx->Unmap(staging, 0);
			// the plugin's colours come out right in the game (its renderer is BakkesMod's); here red and blue swap
			for (size_t i = 0; i + 3 < px.size(); i += 4) std::swap(px[i], px[i + 2]), px[i + 3] = 255;
			const std::wstring file = out + L"\\menu-" + sc.name + L".png";
			std::fwprintf(stdout, L"%ls %ls\n", savePng(file, px.data(), W, H, W * 4) ? L"saved" : L"FAILED", file.c_str());
		}
	}
	if(nexus) nexus->Release();
    if(portrait) portrait->Release();
    if(arena) arena->Release();
    if(rank) rank->Release();
    ImGui_ImplDX11_Shutdown();
	ImGui::DestroyContext();
	return 0;
}
