void RLCareerCore::configureChat(const Json& config) {
	auto token = config["token"].str();
	if (token == qc_.token) return qc_.repeated();
	qc_ = {};
	pendingGgs_.clear();
	if (token.size() != 32 || token.find_first_not_of("0123456789abcdef") != std::string::npos) return;
	if (config["slots"].items().size() != 16 || config["teams"].items().size() != 4) return;
	int i = 0;
	for (const auto& slot : config["slots"].items()) {
		int id = slot.asInt(-1);
		if (id < 0 || id >= 16) return;
		qc_.slots[i++] = id;
	}
	i = 0;
	for (const auto& team : config["teams"].items()) qc_.teams[i++] = team.asBool(false);
	auto lang = gameWrapper->GetUILanguage();
	qc_.words = quickWords(lang.IsNull() ? "" : lower(toUtf8(lang.ToWideString())));
	i = 0;
	for (auto key : {"One","Two","Three","Four","XboxTypeS_DPad_Up","XboxTypeS_DPad_Left","XboxTypeS_DPad_Down","XboxTypeS_DPad_Right"})
		qc_.keys[i++] = gameWrapper->GetFNameIndexByString(key);
	qc_.file = config["file"].asBool(true);
	qc_.token = token;
}

void RLCareerCore::chatKey(void* params) {
	if (!params || qc_.token.empty() || where_ != Where::Offline || gameWrapper->IsInOnlineGame()) return;
	{
		Lock lk(mx_);
		if (gamemenu::takesInput(gms_) || ed_.open) return;
	}
	auto p = static_cast<unsigned char*>(params);
	const int ctrl = *reinterpret_cast<const int*>(p + 0);
	const int key = *reinterpret_cast<const int*>(p + 4);
	int dir = -1;
	for (int i = 0; i < 8; ++i) if (key > 0 && key == qc_.keys[i]) dir = i % 4;
	if (dir < 0) return;
	const auto type = p[12];
	p[12] = 255;
	if (type != 0) return;
	const auto now = nowMs();
	const auto [id, team, blocked, warn] = qc_.press(dir, now, ctrl);
	if (id < 0) return;
	if (warn) gameWrapper->LogToChatbox("Chat disabled for 3 seconds.", "Quick Chat");
	if (!qc_.post && qc_.file) {
		std::error_code ec;
		auto folder = std::filesystem::temp_directory_path(ec);
		if (!ec) {
			std::ofstream out(folder / ("boosthub-" + qc_.token + ".qc"), std::ios::app);
			out << now << ' ' << id << ' ' << team << ' ' << blocked << '\n';
		}
	}
	if (blocked) return;
	auto pc = gameWrapper->GetPlayerController();
	if (pc.IsNull()) return;
	auto pri = pc.GetPRI();
	if (pri.IsNull()) return;
	auto nick = botnames::chatSender(careerName_, clanNames_, false);
	if (nick.empty()) {
		auto n = pri.GetPlayerName();
		nick = n.IsNull() ? "You" : toUtf8(n.ToWideString());
	}
	nick = quickNick(nick);
	const auto sender = team ? "[TEAM] " + nick : nick;
	bcPending_.push_back({sender, qc_.words[id], pri.GetTeamNum(), now});
	if (bcPending_.size() > 16) bcPending_.erase(bcPending_.begin());
	gameWrapper->LogToChatbox(qc_.words[id], sender);
	coopChatToFriends(pri, qc_.words[id], pri.GetTeamNum(), team);  // co-op host: the friends in the match see it too
}

void RLCareerCore::renderChat() {
	if (where_ != Where::Offline) return;
	const int64_t now = nowMs();
	constexpr float kFadeInMs = 135.f;
	constexpr float kFadeOutMs = 165.f;

	int g = qc_.group;
	float anim = 0.f;
	float slide = 0.f;
	int64_t left = 0;

	if (g >= 0 && now < qc_.until) {
		left = qc_.until - now;
		const float inT = std::min(1.f, std::max(0.f, static_cast<float>(now - qc_.openedAt) / kFadeInMs));
		const float easeIn = 1.f - (1.f - inT) * (1.f - inT);
		anim = easeIn;
		slide = (1.f - easeIn) * -18.f;
	} else {
		const int64_t endAt = (g >= 0) ? qc_.until : qc_.closedAt;
		if (endAt <= 0 || qc_.lastGroup < 0) return;
		const float outT = static_cast<float>(now - endAt) / kFadeOutMs;
		if (outT >= 1.f) {
			qc_.group = -1;
			qc_.closedAt = 0;
			return;
		}
		g = qc_.lastGroup;
		const float easeOut = 1.f - outT * outT;
		anim = std::max(0.f, easeOut);
		slide = outT * outT * -14.f;
	}

	ImGuiIO& io = ImGui::GetIO();
	if (io.DisplaySize.y <= 0.f) return;
	const float s = io.DisplaySize.y / 1080.f;
	ImDrawList* dl = ImGui::GetBackgroundDrawList();
	if (!dl) return;

	loadBoardFonts(s);
	// Bahnschrift (boardFont_[2]) is a geometric condensed sans-serif close to Rocket League's Bourgeois UI font.
	ImFont* rlFont = boardFont_[2] ? boardFont_[2] : (fontBig_ ? fontBig_ : ImGui::GetFont());

	auto colA = [&](int r, int gr, int b, int a) -> ImU32 {
		return IM_COL32(r, gr, b, static_cast<int>(a * anim));
	};

	const float x0 = (28.f + slide) * s;
	const float y0 = 376.f * s;
	const float panelW = 360.f * s;
	const float panelH = 232.f * s;
	const float solidW = 195.f * s;

	// Silky-smooth hardware-accelerated gradient (zero stripes)
	const ImU32 bgDark = colA(6, 9, 15, 200);
	const ImU32 bgZero = colA(6, 9, 15, 0);
	dl->AddRectFilledMultiColor(ImVec2(x0 - 12.f * s, y0), ImVec2(x0, y0 + panelH), bgZero, bgDark, bgDark, bgZero);
	dl->AddRectFilled(ImVec2(x0, y0), ImVec2(x0 + solidW, y0 + panelH), bgDark);
	dl->AddRectFilledMultiColor(ImVec2(x0 + solidW, y0), ImVec2(x0 + panelW, y0 + panelH), bgDark, bgZero, bgZero, bgDark);

	auto drawText = [&](ImFont* f, float sz, float x, float y, ImU32 col, const std::string& txt) {
		dl->AddText(f, sz, ImVec2(x + 1.5f * s, y + 1.5f * s), colA(0, 0, 0, 170), txt.c_str());
		dl->AddText(f, sz, ImVec2(x, y), col, txt.c_str());
	};

	// Top label: QUICK CHAT (+ [TEAM])
	const bool isTeam = (g < 4 && qc_.teams[g]);
	drawText(rlFont, 15.5f * s, x0 + 18.f * s, y0 + 12.f * s, colA(115, 190, 255, 240),
	         isTeam ? "QUICK CHAT  [TEAM]" : "QUICK CHAT");

	// Category title in crisp uppercase white
	std::string cat = qc_.words[20 + g];
	for (char& ch : cat) {
		if (ch >= 'a' && ch <= 'z') ch = static_cast<char>(ch - 'a' + 'A');
	}
	drawText(rlFont, 27.f * s, x0 + 18.f * s, y0 + 29.f * s, colA(246, 250, 255, 255), cat);

	// Smooth fading horizontal divider
	dl->AddRectFilledMultiColor(
		ImVec2(x0 + 18.f * s, y0 + 64.f * s),
		ImVec2(x0 + 300.f * s, y0 + 65.5f * s),
		colA(175, 215, 255, 130), colA(175, 215, 255, 0),
		colA(175, 215, 255, 0), colA(175, 215, 255, 130));

	// 4 rows: crisp D-pad icon + subtle 1-4 + Rocket League sky-blue text
	// dir order: 0=Up, 1=Left, 2=Down, 3=Right
	for (int i = 0; i < 4; ++i) {
		const float rowY = y0 + (78.f + 35.f * static_cast<float>(i)) * s;
		const float cx = x0 + 30.f * s;
		const float cy = rowY + 12.f * s;
		const float half = 3.2f * s;
		const float arm = 6.2f * s;
		const ImU32 dim = colA(100, 110, 122, 195);
		const ImU32 lit = colA(250, 253, 255, 255);

		// Center & 4 arms
		dl->AddRectFilled(ImVec2(cx - half, cy - half), ImVec2(cx + half, cy + half), dim);
		dl->AddRectFilled(ImVec2(cx - half, cy - half - arm), ImVec2(cx + half, cy - half), i == 0 ? lit : dim);
		dl->AddRectFilled(ImVec2(cx - half - arm, cy - half), ImVec2(cx - half, cy + half), i == 1 ? lit : dim);
		dl->AddRectFilled(ImVec2(cx - half, cy + half), ImVec2(cx + half, cy + half + arm), i == 2 ? lit : dim);
		dl->AddRectFilled(ImVec2(cx + half, cy - half), ImVec2(cx + half + arm, cy + half), i == 3 ? lit : dim);

		// Crisp directional triangle tip on active arm
		const float tip = 4.2f * s;
		if (i == 0)
			dl->AddTriangleFilled(ImVec2(cx, cy - half - arm - tip), ImVec2(cx - half, cy - half - arm - 1.f * s), ImVec2(cx + half, cy - half - arm - 1.f * s), lit);
		else if (i == 1)
			dl->AddTriangleFilled(ImVec2(cx - half - arm - tip, cy), ImVec2(cx - half - arm - 1.f * s, cy - half), ImVec2(cx - half - arm - 1.f * s, cy + half), lit);
		else if (i == 2)
			dl->AddTriangleFilled(ImVec2(cx, cy + half + arm + tip), ImVec2(cx - half, cy + half + arm + 1.f * s), ImVec2(cx + half, cy + half + arm + 1.f * s), lit);
		else if (i == 3)
			dl->AddTriangleFilled(ImVec2(cx + half + arm + tip, cy), ImVec2(cx + half + arm + 1.f * s, cy - half), ImVec2(cx + half + arm + 1.f * s, cy + half), lit);

		// Subtle 1-4 key label
		drawText(rlFont, 15.f * s, x0 + 49.f * s, rowY + 3.f * s, colA(175, 195, 220, 170), std::to_string(i + 1));

		// Quick chat phrase in Rocket League sky-blue
		drawText(rlFont, 21.5f * s, x0 + 68.f * s, rowY, colA(115, 190, 255, 255),
		         qc_.words[g == 4 ? 16 + i : qc_.slots[4 * g + i]]);
	}

	// Thin smooth timeout bar
	if (left > 0) {
		const float barW = 240.f * s * static_cast<float>(left) / 3000.f;
		dl->AddRectFilled(ImVec2(x0 + 18.f * s, y0 + panelH - 5.f * s), ImVec2(x0 + 18.f * s + barW, y0 + panelH - 3.f * s), colA(115, 190, 255, 160));
	}
}
