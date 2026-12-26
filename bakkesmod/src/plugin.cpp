#include "twin.h"
#include "imgui.h"

#include "plugin.h"
#include "freeze.h"
#include "pads.h"
#include "perf.h"

#include <windows.h>
#include <algorithm>
#include <random>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

using Lock = std::lock_guard<std::recursive_mutex>;

const char* whereName(Where w) {
	switch (w) {
	case Where::Menu: return "menu";
	case Where::Freeplay: return "freeplay";
	case Where::Training: return "training";
	case Where::Offline: return "offline-match";
	case Where::Online: return "online";
	case Where::Replay: return "replay";
	default: return "unknown";
	}
}

void RLCareerCore::onLoad() {
	box_.setDir(gameWrapper->GetDataFolder() / (L"rlcareercore" + rlcc::twin()));
	box_.setPid(static_cast<int>(GetCurrentProcessId()));
	std::error_code ec;
	fs::create_directories(box_.inbox(), ec);
	fs::create_directories(box_.outbox(), ec);
	fs::create_directories(box_.thumbs(), ec);
	box_.start();
	freeze::start(box_.dir(), &mx_);

	cvarManager->registerCvar("rlcc_botchat_method", "chatbox",
	                          "BoostHub: how bots' quick chat reaches the chat feed: chatbox (BakkesMod's chat line) or game (the game's own chat call)", true);
	cvarManager->registerCvar("rlcc_live", "1", "BoostHub: show presets live on your car in freeplay", true, true, 0, true, 1);
	cvarManager->registerCvar("rlcc_live_method", "direct",
	                          "BoostHub: how the live look is put on the car: direct, itemmod_respawn, bot or force");
	cvarManager->registerCvar("rlcc_showroom_auto", "1", "BoostHub: the editor puts the car on the showroom stage in freeplay", true, true, 0, true, 1);
	cvarManager->registerCvar("rlcc_showroom_speed", "7", "BoostHub: turntable speed in degrees per second", true, true, 0, true, 45);
	cvarManager->registerCvar("rlcc_showroom_rotate", "1", "BoostHub: the showroom's turntable turns by itself", true, true, 0, true, 1);
	cvarManager->registerCvar("rlcc_showroom_platform", "1", "BoostHub: draw the round platform under the car in the showroom", true, true, 0, true, 1);
	cvarManager->registerCvar("rlcc_showroom_dim", "0.5", "BoostHub: how much the showroom dims the arena around the car (0 = not at all)", true, true, 0, true, 0.9f);
	cvarManager->registerCvar("rlcc_block_input", "1", "BoostHub: the car takes no driving input while the editor is open in freeplay", true, true, 0, true, 1);
	cvarManager->registerCvar("rlcc_ui_scale", "1.0", "BoostHub: size of the editor", true, true, 0.7f, true, 2.0f);

	cvarManager->registerNotifier(
	    "rlcc_editor", [this](std::vector<std::string>) { openEditor(nullptr, -2, std::nullopt); }, "BoostHub: open the car editor", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_dump_items", [this](std::vector<std::string>) { dumpItems(); }, "BoostHub: write the item list (items.json) again", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_poll", [this](std::vector<std::string>) { tick(); }, "BoostHub: read the core's commands now", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_preview_stop", [this](std::vector<std::string>) { stopLive("console"); }, "BoostHub: give your own car back", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_preview_file",
	    [this](std::vector<std::string> args) {
		    if (args.size() < 2) {
			    logLine("usage: rlcc_preview_file <path to a preset .json> [orange]");
			    return;
		    }
		    auto text = readText(fromUtf8(args[1]));
		    std::string err;
		    Json j = text ? Json::parse(*text, &err) : Json();
		    if (!j.isObject()) {
			    logLine("rlcc_preview_file: can't read " + args[1] + " " + err);
			    return;
		    }
		    const Json& p = j.has("preset") ? j["preset"] : j;
		    std::string why;
		    if (!applyLive(Preset::fromJson(p), args.size() > 2 && args[2] == "orange", &why)) logLine("rlcc_preview_file: " + why);
	    },
	    "BoostHub: show a preset file on your car (freeplay)", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_showroom",
	    [this](std::vector<std::string> args) { setShowroomWanted(args.size() > 1 ? args[1] != "0" : !showroom_); },
	    "BoostHub: the showroom stage: car on a turntable left of the editor (freeplay) [0|1]", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_showroom_reset", [this](std::vector<std::string>) { resetView_ = true; }, "BoostHub: the showroom's view back to the start", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_kickoff_release",
	    [this](std::vector<std::string>) {
		    if (khHolding_) releaseKickoff("input");
		    else if (gamePausedNow()) {
			    setGamePaused(false, false);
			    setGamePaused(false, true);
			    logLine("kickoff: unpaused");
		    } else
			    logLine("kickoff: nothing held");
	    },
	    "BoostHub: let a held first kickoff go (and the game run again)", PERMISSION_ALL);
	cvarManager->registerNotifier(
	    "rlcc_status", [this](std::vector<std::string>) { writeStatus(true); logLine(lastStatusText_); }, "BoostHub: show the plugin's state", PERMISSION_ALL);
	// trying our menu without the hub (an exhibition match): it shows as in a hub match; only in offline matches
	cvarManager->registerNotifier(
	    "rlcc_gamemenu_test",
	    [this](std::vector<std::string> args) {
		    const bool on = args.size() < 2 || args[1] != "0";
		    Json c = Json::object();
		    c.set("on", on);
		    c.set("title", std::string(lang_de() ? "TESTSPIEL" : "TEST MATCH"));
		    c.set("kind", std::string("test"));
		    c.set("canSearch", true);
		    handleGameMenu(c);
	    },
	    "BoostHub: our pause and end menu in this offline match, for a test [0|1]", PERMISSION_OFFLINE);
	cvarManager->registerNotifier(
	    "rlcc_gamemenu_pause",
	    [this](std::vector<std::string>) {
		    // Rocket League's own way to its pause (what Escape / Start do): the HUD opens its midgame menu
		    if (!gameWrapper->IsInGame()) return logLine("rlcc_gamemenu_pause: only in an offline match");
		    uint8_t none[64] = {};
		    void* hud = hudNow();
		    if (hud && reflect_->call(hud, "OpenMidgameMenu", none, sizeof none)) return;
		    logLine("rlcc_gamemenu_pause: the HUD was not found: press Escape");
	    },
	    "BoostHub: open the pause as Escape does (to try our menu)", PERMISSION_OFFLINE);
	cvarManager->registerNotifier(
	    "rlcc_gamemenu_endtest",
	    [this](std::vector<std::string>) {
		    if (!gameWrapper->IsInGame()) return logLine("rlcc_gamemenu_endtest: only in an offline match");
		    ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		    if (sw.IsNull()) return;
		    sw.SetGameTimeRemaining(3.f);
		    sw.SetSecondsRemaining(3);
		    logLine("rlcc_gamemenu_endtest: 3 seconds left");
	    },
	    "BoostHub: 3 seconds left in this offline match (to try the end menu)", PERMISSION_OFFLINE);

	loadCatalogFile();
	loadPresetsFile();
	loadMatchBinds();
	loadKeys();

	// one hook drives everything that runs over time (BakkesMod removes it with the plugin, unlike timeouts)
	gameWrapper->HookEvent("Function Engine.GameViewportClient.Tick", [this](std::string) {
		freeze::tick();
		freeze::Step step(freeze::Game, "a frame");
		perf::Scope t(perf::Tick);
		perf::picture();
		int64_t now = nowMs();
		if (showroom_) {
			perf::Scope s(perf::Scene);
			freeze::Step step2(freeze::Game, "the scene");
			showroomTick();
		}
		// hold the first kickoff: its countdown began (start at once), or held (keys and buttons every frame)
		if (khCountdown_ && kh_.on && !khHolding_) kickoffTick();
		if (khHolding_) kickoffFrame();
		teamNamesFrame();  // the hub's team names back in the same frame the game resets them (teamnames_game.cpp)
		gameMenuFrame();   // our pause and end menu: its actions and what it shows (gamemenu_game.cpp)
		chatFrame(now);
		titleFxFrame(now); // animated titles (titlefx_game.cpp)
		if (liveOn_ || freePri_) tintCar();  // a look's colours stay on the car (live.cpp)
		static int64_t last = 0;
		if (now - last >= 200) {
			last = now;
			perf::Scope s(perf::Slow200);
			freeze::Step step2(freeze::Game, "tick");
			tick();
		}
	});
	initCoop();
	// a forfeit ends the match through the game's own end: this says it in the log when it comes
	// (and finishes the forfeit there: the hub may leave the match before the next tick sees its end)
	gameWrapper->HookEventPost("Function TAGame.GameEvent_Soccar_TA.EventMatchEnded", [this](std::string) {
		if (kh_.on || khHolding_) clearKickoffHold("match ended");
		{
			Lock lk(mx_);
			if (boardLive_.ivory) {
				if (!boardLive_.finalAt) boardLive_.finalAt = nowMs();
			} else {
				boardLive_.show = false;  // the podium: no board
			}
		}
		endMatchBinds("full time");
		coopMatchEnded();  // a co-op match this game hosts: its result to the core
		reportMatchEnded();  // the match report (heatmap, every player's numbers) to the core
		if (!qc_.token.empty() && where_ == Where::Offline && !gameWrapper->IsInOnlineGame()) {
			qc_.post = true;
			qc_.group = -1;
			pendingGgs_.clear();
			ServerWrapper swEnd = gameWrapper->GetGameEventAsServer();
			if (!swEnd.IsNull()) {
				ArrayWrapper<PriWrapper> pris = swEnd.GetPRIs();
				for (int i = 0; i < pris.Count(); ++i) {
					PriWrapper p = pris.Get(i);
					if (!p.IsNull() && p.GetbBot() != 0 && !p.IsLocalPlayerPRI()) {
						UnrealStringWrapper n = p.GetPlayerName();
						if (!n.IsNull() && p.GetTeamNum() <= 1) pendingGgs_.push_back({toUtf8(n.ToWideString()), "gg", p.GetTeamNum(), 0});
					}
				}
			}
			static std::mt19937 rng(std::random_device{}());
			std::shuffle(pendingGgs_.begin(), pendingGgs_.end(), rng);
			const int roll = std::uniform_int_distribution<int>(0, 99)(rng);
			if (roll < 2 && pendingGgs_.size() > 2)
				pendingGgs_.resize(std::uniform_int_distribution<int>(1, 2)(rng));
			else if (roll < 15 && pendingGgs_.size() > 3)
				pendingGgs_.pop_back();
			int64_t at = nowMs();
			for (auto& line : pendingGgs_) line.at = at += std::uniform_int_distribution<int>(220, 520)(rng);
		}
		if (ffTeam_ < 0 && !ffTracking_) return;
		logLine("forfeit: the game's EventMatchEnded fired (a normal match end)");
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		if (!sw.IsNull()) forfeitMatchEnded(sw);
	});
	// hold the first kickoff: the game's kickoff countdown begins (the first one is held, kickoff_game.cpp)
	// (and the scoreboard waits for it: before it the hub's match card is up, board_game.cpp)
	gameWrapper->HookEventPost("Function GameEvent_Soccar_TA.Countdown.BeginState", [this](std::string) {
		// (not the new game Rocket League's LAN lobby begins by itself in a finished co-op match)
		if (where_ == Where::Offline && !coopDoneServer_) qc_.kickedOff();
		kickoffCountdownStarted();
		boardCountdown();
	});
	gameWrapper->HookEventWithCaller<ActorWrapper>("Function TAGame.GameViewportClient_TA.HandleKeyPress",
	                                               [this](ActorWrapper, void* params, std::string) {
		                                               chatKey(params);
		                                               ingameTakeKey(params);
	                                               });
	// a controller the game reads itself (not XInput) releases the hold too: only read, nothing taken
	gameWrapper->HookEventWithCallerPost<ActorWrapper>("Function TAGame.GameViewportClient_TA.HandleKeyPress",
	                                                   [this](ActorWrapper, void* params, std::string) {
		                                                   kickoffGamepadKey(params);
		                                                   youKey(params);
	                                                   });
	// the showroom's platform: projected here (game thread), drawn by the editor (render thread)
	gameWrapper->RegisterDrawable([this](CanvasWrapper canvas) {
		perf::Scope t(perf::Canvas);
		drawStageCanvas(canvas);
		drawTrainingCanvas(canvas);
		drawCareerPortrait(canvas);
	});
	gameWrapper->HookEventPost("Function TAGame.GFxData_GameEvent_TA.OnOpenScoreboard", [this](std::string) {
		scoreboardOpen_ = true;
		clanDirty_ = !clanNames_.empty();
		clanRecheckAt_ = clanDirty_ ? nowMs() + 350 : 0;
		refreshClanHud();
		tfxAt_ = 0, tfxChecked_.clear();  // Rocket League puts its own titles back now: ours again in the next frame
		portraitCheckAt_ = 0;
	});
	gameWrapper->HookEvent("Function TAGame.GFxData_GameEvent_TA.OnCloseScoreboard", [this](std::string) {
		scoreboardOpen_ = false;
		portraitBoxX_ = portraitBoxY_ = portraitBoxSide_ = 0;
	});
	gameWrapper->HookEventPost("Function TAGame.GameEvent_Soccar_TA.OnAllTeamsCreated", [this](std::string) { applyCareerName(); });
	gameWrapper->HookEventPost("Function TAGame.GameEvent_Soccar_TA.EventMatchCountdownBegin", [this](std::string) { applyCareerName(); });
	trainingLoad();
	gameMenuHooks();
	for (const char* fn : {"Function TAGame.GFxData_Nameplate_TA.UpdatePlayerName",
	                       "Function TAGame.GFxData_Nameplate_TA.HandlePlayerNameSet",
	                       "Function TAGame.GFxData_Nameplate_TA.SetNameplateComponent"})
		gameWrapper->HookEventWithCallerPost<ActorWrapper>(fn, [this](ActorWrapper caller, void*, std::string) {
			clanHudName(reinterpret_cast<void*>(caller.memory_address), true);
		});
	for (const char* fn : {"Function TAGame.GFxData_PRI_TA.UpdatePlayerName",
	                       "Function TAGame.GFxData_PRI_TA.HandlePlayerNameSet",
	                       "Function TAGame.GFxData_PRI_TA.HandleClubIdChanged",
	                       // RL Career Hub's plugin has the game write the user's own row anew twice a second (its "scoreboard row
	                       // recovery"): put right within the same frame, else the MMR was gone for one picture each time (issue 61)
	                       "Function TAGame.GFxData_PRI_TA.UpdatePRIData"})
		gameWrapper->HookEventWithCallerPost<ActorWrapper>(fn, [this](ActorWrapper caller, void*, std::string) {
			clanHudName(reinterpret_cast<void*>(caller.memory_address), false);
		});
	gameWrapper->HookEventPost("Function TAGame.GFxHUD_TA.UpdatePRIData", [this](std::string) {
		if (boardNamed()) {
			if (scoreboardOpen_) refreshClanHud();
		}
	});
	botChatHooks();  // the bots' chat lines in their team's colour (botchat_game.cpp)
	// the item database is ready a moment after the game starts
	gameWrapper->SetTimeout([this](GameWrapper*) {
		if (unloading_) return;
		if (!recovered_) recoverAfterCrash();
		repairMatchBinds();
		dumpItems();
	}, 4.0f);
	writeStatus(true);
	logLine(std::string("BoostHub ") + kPluginVersion + " loaded. Editor: rlcc_editor (or F2 -> Plugins -> BoostHub)");
}

void RLCareerCore::onUnload() {
	unloading_ = true;
	freeze::stop();
	ingameUnload();  // Rocket League's own interface: back
	clearForfeit("plugin unloaded");
	clearKickoffHold("plugin unloaded");  // a held kickoff: the game runs again
	endMatchBinds("plugin unloaded");     // the keys we changed for a match: back
	if (scorebugHidden_) hubScorebug(false);  // the hub's score line: back
	{
		Lock lk(mx_);
		notice_.on = false;
	}
	stopLive("plugin unloaded", true);
	setShowroom(false);
	picturesStop();
	blockInputNow_ = false;
	updateInputHook();
	gameWrapper->UnregisterDrawables();
	gameWrapper->UnhookEvent("Function Engine.GameViewportClient.Tick");
	Json st = Json::object();
	st.set("plugin", kPluginVersion);
	st.set("where", "unloaded");
	st.set("loaded", false);
	box_.writeStatus(st);
	box_.stop();
	pads::stop();
	// the pictures go without our lock: that waits for the thread that draws, and it for the lock (handleGameMenu)
	std::unique_ptr<ImageWrapper> picture;
	decltype(thumbs_) thumbs;
	{
		Lock lk(mx_);
		scoreboardOpen_ = false;
		careerPortrait_.swap(picture);
		thumbs_.swap(thumbs);
	}
}

void RLCareerCore::logLine(const std::string& s) {
	cvarManager->log(s);
	Lock lk(mx_);
	log_.push_back(s);
	while (log_.size() > 12) log_.pop_front();
}

Where RLCareerCore::where() {
	if (gameWrapper->IsInOnlineGame()) return Where::Online;
	if (gameWrapper->IsInFreeplay()) return Where::Freeplay;
	if (gameWrapper->IsInCustomTraining()) return Where::Training;
	if (gameWrapper->IsInReplay()) return Where::Replay;
	if (gameWrapper->IsInGame()) return Where::Offline;
	return Where::Menu;
}

void RLCareerCore::tick() {
	if (unloading_) return;
	auto step = [](const char* what) { freeze::g_place[freeze::Game].part.store(what, std::memory_order_release); };
	const int64_t now = nowMs();
	const Where before = where_;
	where_ = where();
	if (where_ == Where::Freeplay && before != Where::Freeplay) freeplayAt_ = now;
	if (where_ != Where::Freeplay) resendLook_ = true;
	if (before == Where::Offline && where_ != Where::Offline) {
		botChatMissed_.clear();
		botChatNoted_.clear();
		if (!qc_.keepAfterLeaving()) configureChat(Json{});
	}
	bool hasCar;
	bool editorOpen;
	{
		CarWrapper car = gameWrapper->GetLocalCar();
		hasCar = !car.IsNull();
		int body = car.IsNull() ? 0 : car.GetLoadoutBody();
		auto get = [this](const char* n) { return cvarManager->getCvar(n); };
		CVarWrapper m = get("rlcc_live_method"), sc = get("rlcc_ui_scale"), rot = get("rlcc_showroom_rotate"), plat = get("rlcc_showroom_platform");
		CVarWrapper dim = get("rlcc_showroom_dim"), block = get("rlcc_block_input"), aut = get("rlcc_showroom_auto");
		Lock lk(mx_);
		drivenBody_ = body;
		if (!m.IsNull()) liveMethodSetting_ = m.getStringValue() == "itemmod" ? "direct" : m.getStringValue();
		if (!sc.IsNull()) uiScaleSetting_ = sc.getFloatValue();
		if (!rot.IsNull()) autoRotate_ = rot.getBoolValue();
		if (!plat.IsNull()) platformOn_ = plat.getBoolValue();
		if (!dim.IsNull()) dim_ = dim.getFloatValue();
		if (!block.IsNull()) blockInput_ = block.getBoolValue();
		if (!aut.IsNull()) showroomAuto_ = aut.getBoolValue();
		editorOpen = ed_.open;
	}

	// freeplay is ready a moment after it is reached (the car spawns): the editor's look and stage start there
	bool ready = where_ == Where::Freeplay && hasCar && now - freeplayAt_ >= 900;
	if (ready) {
		bool reopen = false, want = false;
		{
			Lock lk(mx_);
			if (reopenInFreeplay_) {
				reopenInFreeplay_ = false;
				reopen = !ed_.menuOpen;
			}
			if (ed_.open && resendLook_) {
				resendLook_ = false;
				ed_.lastSent = Json();
				previewNow();
				if (pending_) pending_->at = 0;
			}
			want = (ed_.open || reopen) && showroomWant_;
		}
		if (reopen) cvarManager->executeCommand("togglemenu " + std::string(kMenuName), false);
		if (want && !showroom_) setShowroom(true);
	} else if (reopenInFreeplay_ && now - freeplayAskedAt_ > 90000) {
		// freeplay never came: the editor counts as closed
		Lock lk(mx_);
		reopenInFreeplay_ = false;
		showroomWant_ = false;
		Json p = Json::object();
		p.set("saved", false);
		box_.sendEvent("closed", p);
	}
	step("ingameTick"), ingameTick(now, ready);
	// training in free play: the active time (the touches come from their hook)
	step("trainingTick"), trainingTick(now, hasCar, editorOpen);
	// the car takes no driving input while the editor is open in freeplay
	blockInputNow_ = editorOpen && blockInput_ && where_ == Where::Freeplay;
	step("updateInputHook"), updateInputHook();

	std::vector<std::string> bad;
	for (auto& c : box_.takeCommands(&bad)) handleCommand(c);
	step("coopPostTick"), coopPostTick(now);
	for (auto& b : bad) logLine("BoostHub: a command was dropped: " + b);
	step("forfeitTick"), forfeitTick();
	step("kickoffTick"), kickoffTick();
	step("bindsTick"), bindsTick();
	step("matchLengthTick"), matchLengthTick();
	step("boardTick"), boardTick();
	step("streamTick"), streamTick();
	step("casterTick"), casterTick(now);
	step("teamNamesTick"), teamNamesTick();
	step("botNamesTick"), botNamesTick();
	step("coopTick"), coopTick();
	step("reportTick"), reportTick(now);
	step("nextMatchTick"), nextMatchTick(now);
	step("hubPicturesTick"), hubPicturesTick(now);
	step("workshopTick"), workshopTick(now);
	step("picturesTick"), picturesTick(now);
	perfTick(now);

	// a look waiting (the editor waits until the pointer rests a moment, so moving across tiles stays smooth)
	std::optional<LiveRequest> req;
	{
		Lock lk(mx_);
		if (pending_ && nowMs() - pending_->at >= 110) {
			req = pending_;
			pending_.reset();
		}
	}
	step("liveWatch"), liveWatch();
	step("matchLookTick"), matchLookTick(now);
	if (req) {
		std::string why;
		bool ok = applyLive(req->preset, req->orange, &why);
		if (ok) liveWorn(*req);
		Lock lk(mx_);
		liveWhy_ = ok ? "" : why;
	} else {
		step("liveAgain"), liveAgain();
	}
	step("freeLookTick"), freeLookTick(now);

	// a preview only lives in freeplay: anywhere else your own car comes back at once
	step("the end of tick");
	if (liveOn_ && where_ != Where::Freeplay) stopLive(std::string("left freeplay (") + whereName(where_) + ")");
	if (showroom_ && where_ != Where::Freeplay) setShowroom(false);
	// someone else (the hub's Locker before a career match) set the item mod: it is theirs now
	if (liveOn_ && liveMethod_.rfind("itemmod", 0) == 0) {
		CVarWrapper code = cvarManager->getCvar("cl_itemmod_code");
		if (!code.IsNull() && code.getStringValue() != setCode_) {
			logLine("BoostHub: the item mod was changed by someone else; the preview steps aside and leaves it as it is");
			liveOn_ = false;
			setCode_.clear();
			removeFile(box_.restoreFile());
		}
	}
	step("writeStatus"), writeStatus(false);
}

/** the menu runs badly on this PC: what took the time goes into the log and to the core (its log is what users send) */
void RLCareerCore::perfTick(int64_t now) {
	if (!igOn_ || !showroom_) {
		perfAt_ = 0;
		return;
	}
	if (!perfAt_) {
		perfAt_ = now;
		perf::take();  // the loading before it does not count
		return;
	}
	if (now - perfAt_ < 10000) return;
	perfAt_ = now;
	const perf::Report r = perf::take();
	const double pad = pads::worst();
	if (r.fps >= 50 || r.seconds < 5) return;
	char b[64];
	std::snprintf(b, sizeof b, "; longest look at a controller %.0f ms", pad);
	Lock lk(mx_);
	if (perfSaid_++ < 20) logLine("ingame: slow: " + r.text + b);
	perfSlow_ = r.text + b;
}

void RLCareerCore::handleCommand(const Json& c) {
	const std::string cmd = c["cmd"].str();
	freeze::Step step(freeze::Game, "a command", cmd.c_str());
	if (c["lang"].isString()) {
		std::string l = c["lang"].str();
		Lock lk(mx_);
		if (l == "de" || l == "en") lang_ = l;
	}
	if (cmd == "hello" || cmd == "ping") {
		writeStatus(true);
	} else if (cmd == "dump") {
		dumpItems();
	} else if (cmd == "preview") {
		if (!cvarManager->getCvar("rlcc_live").getBoolValue()) return;
		LiveRequest r;
		r.preset = Preset::fromJson(c["preset"]);
		r.orange = c["team"].str() == "orange";
		r.at = 0;  // at once
		Lock lk(mx_);
		pending_ = r;
	} else if (cmd == "stop") {
		{
			Lock lk(mx_);
			pending_.reset();
		}
		liveLast_.reset();
		// a match starts now: the arena goes in a moment, and until then nobody gets another car
		if (c["reason"].str() == "career match") freeHold_ = nowMs() + 60000;
		stopLive(c["reason"].str("the core asked"));
		writeStatus(true);
	} else if (cmd == "edit") {
		if (where_ == Where::Online) {
			Json p = Json::object();
			p.set("cmd", "edit");
			p.set("why", "online");
			box_.sendEvent("refused", p);
			return;
		}
		int index = c["index"].isNumber() ? c["index"].asInt() : -2;
		std::optional<bool> team;
		if (c["team"].isString()) team = c["team"].str() == "orange";
		openEditor(&c, index, team);
	} else if (cmd == "close") {
		closeEditor(false);
	} else if (cmd == "presets") {
		loadPresetsFile();
	} else if (cmd == "thumbs") {
		Lock lk(mx_);
		for (auto& kv : thumbs_)
			if (kv.second.missing) kv.second.missing = false, kv.second.used = 0;  // look again
	} else if (cmd == "match-look") {
		matchLook(c);
	} else if (cmd == "free-look") {
		freeLook(c);
		writeStatus(true);
	} else if (cmd == "game-thumbs") {
		picturesWanted(c);
	} else if (cmd == "forfeit-profile") {
		handleForfeitProfile(c);
	} else if (cmd == "hold-kickoff") {
		handleHoldKickoff(c);
	} else if (cmd == "match-binds") {
		handleMatchBinds(c);
	} else if (cmd == "board") {
		handleBoard(c);
	} else if (cmd == "match-length") {
		handleMatchLength(c);
	} else if (cmd == "next-match") {
		handleNextMatch(c);
	} else if (cmd == "game-menu") {
		handleGameMenu(c);
	} else if (cmd == "title-fx") {
		handleTitleFx(c);
	} else if (cmd == "notices") {
		handleNotices(c);
	} else if (cmd == "keys") {
		handleKeys(c);
	} else if (cmd == "stream") {
		handleStream(c);
	} else if (cmd == "ingame") {
		handleIngame(c);
	} else if (cmd == "caster") {
		handleCaster(c);
	} else if (cmd == "bot-chat") {
		handleBotChat(c);
	} else if (cmd == "bot-start" || cmd == "bot-ready") {
		handleBotLoad(c, cmd == "bot-ready");
	} else if (cmd == "team-names") {
		handleTeamNames(c);
	} else if (cmd == "board-names") {
		handleBoardNames(c);
	} else if (cmd == "hub-pictures") {
		handleHubPictures();
	} else if (cmd == "bot-names") {
		handleBotNames(c);
	} else if (cmd == "training") {
		handleTraining(c);
	} else if (cmd == "training-toast") {
		handleTrainingToast(c);
	} else if (cmd == "workshop") {
		handleWorkshop(c);
	} else if (cmd == "coop") {
		handleCoop(c);
	} else if (cmd == "showroom") {
		setShowroomWanted(c["on"].asBool(!showroom_));
	} else {
		logLine("BoostHub: unknown command \"" + cmd + "\" (a newer core?)");
	}
}

bool RLCareerCore::matchOver(ServerWrapper sw, std::string* why) {
	if (sw.IsNull()) return false;
	// not HasWinner(): in the game's script that is "a team leads on the score" (it decides overtime at 0:00), true in
	// the middle of a match at 1:0
	const char* w = sw.GetbMatchEnded() ? "ended" : !sw.GetMatchWinner().IsNull() ? "winner" : sw.IsFinished() ? "finished" : nullptr;
	if (why) *why = w ? w : "";
	return w != nullptr;
}

void RLCareerCore::writeStatus(bool force) {
	int64_t now = nowMs();
	Json st = Json::object();
	st.set("plugin", kPluginVersion);
	st.set("loaded", true);
	st.set("pid", static_cast<double>(GetCurrentProcessId()));
	st.set("ingame", igWant_.load());
	if (igWant_) st.set("still", igStillOn());  // a slow PC: the hub draws its page less often too
	st.set("where", whereName(where_));
	// the match we are in is over (its end screen): a co-op party counts that as ready for the next one (a friend on
	// the end screen was "still in a game", and the host could not search again)
	if (where_ == Where::Offline || where_ == Where::Online) {
		ServerWrapper sw = where_ == Where::Offline ? gameWrapper->GetGameEventAsServer() : gameWrapper->GetOnlineGame();
		std::string why;
		const bool done = coopDone(sw);
		st.set("over", matchOver(sw, &why) || done);
		st.set("overWhy", done && why.empty() ? std::string("co-op over") : why);

	}
	st.set("look", freeLook_);  // the core sends "free-look" when this is not the active preset (a reloaded plugin has none)
	st.set("lookOn", freePri_ != 0);
	trainingStatus(st);
	coopStatus(st);
	Json live = Json::object();
	{
		Lock lk(mx_);
		live.set("on", liveOn_);
		live.set("method", liveOn_ ? liveMethod_ : std::string());
		live.set("why", liveWhy_);
		st.set("live", live);
		Json ed = Json::object();
		ed.set("open", ed_.open);
		ed.set("target", ed_.target);
		ed.set("career", ed_.career);
		st.set("editor", ed);
		Json items = Json::object();
		items.set("count", static_cast<double>(catalog_ ? catalog_->size() : 0));
		items.set("at", static_cast<double>(itemsAt_));
		st.set("items", items);
		st.set("showroom", showroom_.load());
		st.set("lang", lang_);
		Json mb = Json::object();
		mb.set("mode", bdCfg_.mode);
		mb.set("active", bdActive_);
		mb.set("hubHolds", bdHubHeld_);
		st.set("matchBinds", mb);
		st.set("notices", notices::name(noticePos_));
		st.set("queueSpot", nmSpot_);
		st.set("stream", stream_.on);
		// the core sends "caster" only to a plugin that knows it (core plugin commentator)
		st.set("caster", true);
		st.set("casterFeed", casterOn_);  // the moment feed is on (a reloaded plugin starts with it off)
		st.set("botChat", true);  // the bots' relay writes "bot-chat" only when it sees this
		st.set("error", lastError_);
		if (!perfSlow_.empty()) st.set("slow", perfSlow_);
	}
	std::string text = st.dump();
	// rewritten when something changed, and once a second so the core sees the plugin is alive
	if (!force && text == lastStatusText_ && now - lastStatus_ < 1000) return;
	lastStatusText_ = text;
	lastStatus_ = now;
	box_.writeStatus(st);
}

void RLCareerCore::loadPresetsFile() {
	auto text = readText(box_.presetsFile());
	if (!text) return;
	Json j = Json::parse(*text);
	if (!j.isObject() || j["kind"].str() != "rlcareercore-presets" || j["v"].asInt() > kProtocol) return;
	Lock lk(mx_);
	std::string l = j["lang"].str();
	if (l == "de" || l == "en") lang_ = l;
	if (ed_.open) return;  // the open editor keeps what it was opened with
	ed_.presets.clear();
	for (auto& p : j["presets"].items()) ed_.presets.push_back(Preset::fromJson(p));
	if (ed_.presets.size() > static_cast<size_t>(kMaxPresets)) ed_.presets.resize(kMaxPresets);
	ed_.active = j["active"].asInt();
	ed_.career = j["career"].str();
	ed_.careerName = j["careerName"].str();
}

void RLCareerCore::SetImGuiContext(uintptr_t ctx) { ImGui::SetCurrentContext(reinterpret_cast<ImGuiContext*>(ctx)); }

bool RLCareerCore::ShouldBlockInput() {
	// mouse and keys belong to the editor while it is open: typing in the search never reaches the game. BakkesMod
	// does not hold back a controller (XInput); for that the car's driving input is cleared on every physics step
	// while the editor is open in freeplay (rlcc_block_input, showroom.cpp onVehicleInput). BakkesMod's own keys
	// (F2 settings, F6 console) are held back too, so the editor runs those binds itself (forwardMenuKeys). The
	// window open for a notice alone (a bot gives up in a match) takes nothing: the match goes on under it.
	return ed_.open || igOn_;
}

void RLCareerCore::forwardMenuKeys() {
	if (menuBinds_.empty()) {
		auto file = gameWrapper->GetBakkesModPath() / L"cfg" / L"binds.cfg";
		auto text = readText(file);
		menuBinds_ = parseMenuBinds(text ? *text : std::string());
		std::string list;
		for (const MenuBind& b : menuBinds_) list += " F" + std::to_string(b.vk - 0x70 + 1) + "=\"" + b.command + "\"";
		logLine(std::string("editor: menu keys") + (text ? "" : " (binds.cfg not read, defaults)") + ":" + list);
	}
	// the key's own state, not ImGui's: a press shorter than a frame never shows in ImGui (and only while the game
	// is the window in front, so a key pressed in another program does nothing here)
	if (!menuKeysPrimed_) {  // first frame after opening: only read the keys (a press from before must not count)
		menuKeysPrimed_ = true;
		for (MenuBind& b : menuBinds_)
			if (b.vk > 0 && b.vk < 256) menuKeyDown_[b.vk] = (GetAsyncKeyState(b.vk) & 0x8000) != 0;
		return;
	}
	DWORD pid = 0;
	HWND fg = GetForegroundWindow();
	if (fg) GetWindowThreadProcessId(fg, &pid);
	bool front = pid == GetCurrentProcessId();
	for (MenuBind& b : menuBinds_) {
		if (b.vk <= 0 || b.vk >= 256) continue;
		SHORT st = GetAsyncKeyState(b.vk);
		bool down = (st & 0x8000) != 0;
		bool pressed = front && (((st & 1) != 0) || (down && !menuKeyDown_[b.vk]));
		menuKeyDown_[b.vk] = down;
		if (!pressed) continue;
		std::string cmd = b.command;
		logLine("editor: F" + std::to_string(b.vk - 0x70 + 1) + " -> " + cmd);
		gameWrapper->Execute([this, cmd](GameWrapper*) { cvarManager->executeCommand(cmd, false); });
	}
}

void RLCareerCore::OnOpen() {
	Lock lk(mx_);
	ed_.menuOpen = true;
	if (noticeWindow_ && !ed_.open) return;  // opened for the forfeit notice only: no editor
	menuKeysPrimed_ = false;
	if (!ed_.open) {
		// opened from BakkesMod's own menu (or again after loading freeplay): the stage comes with it
		ed_.open = true;
		if (!reopenInFreeplay_) showroomWant_ = showroomAuto_;
		reopenInFreeplay_ = false;
		if (ed_.work.name.empty()) {
			int i = ed_.presets.empty() ? -1 : std::max(0, std::min(static_cast<int>(ed_.presets.size()) - 1, ed_.active));
			ed_.target = i;
			ed_.work = i >= 0 ? ed_.presets[static_cast<size_t>(i)] : Preset{};
			if (ed_.work.name.empty()) ed_.work.name = lang_ == "de" ? "Auto 1" : "Car 1";
			ed_.original = ed_.work;
		}
	}
}

void RLCareerCore::OnClose() {
	editorLeft_ = 1.f;
	bool wasOpen;
	{
		Lock lk(mx_);
		ed_.menuOpen = false;
		wasOpen = ed_.open;
		ed_.open = false;
		ed_.hover.reset();
		ed_.saveOpen = ed_.discardOpen = false;
		stageDrag_ = false;
		userHolding_ = false;
		// "Freeplay starten" was pressed and the window closed before freeplay: loading closed it, it comes back
		if (wasOpen && freeplayAskedAt_ && nowMs() - freeplayAskedAt_ < 60000 && where_ != Where::Freeplay) {
			reopenInFreeplay_ = true;
			return;
		}
		showroomWant_ = false;
	}
	// Esc or BakkesMod closed the window: your own car comes back, the edit stays for the next opening. Not while
	// the plugin unloads (BakkesMod closes the window then): onUnload has done it, and a queued call would run after
	// the DLL is gone (that crashed the game)
	if (!unloading_)
		gameWrapper->Execute([this](GameWrapper*) {
			stopLive("editor closed");
			setShowroom(false);
		});
	if (wasOpen) {
		Json p = Json::object();
		p.set("saved", false);
		Lock lk(mx_);
		box_.sendEvent("closed", p);
	}
}

}  // namespace rlcc

// BakkesMod finds the plugin through these exports (outside our namespace, so its class name stays plain)
using rlcc::RLCareerCore;
BAKKESMOD_PLUGIN(RLCareerCore, "BoostHub", rlcc::kPluginVersion, PLUGINTYPE_FREEPLAY)
