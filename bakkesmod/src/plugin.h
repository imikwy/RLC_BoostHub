// BoostHub's own BakkesMod plugin: the car editor inside Rocket League.
//
//   - writes the game's item list (items.json) for the core: exact pictures and names for every item
//   - shows a preset on your own car in freeplay ("live"), and gives your own car back afterwards
//   - an editor window: pick parts with their pictures, see them on the real car, save to a preset
//   - talks to BoostHub through files in data\rlcareercore\ (protocol.h, README.md)
//
// Threads: BakkesMod calls Render() on the render thread; everything that touches the game runs on the game
// thread (notifiers, timeouts, hooks). Shared state is behind `mx_`; the render thread asks the game thread
// for game work through gameWrapper->Execute or the pending fields below.
#pragma once

#include <atomic>
#include <deque>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include "imgui.h"

#include "bakkesmod/plugin/bakkesmodplugin.h"
#include "bakkesmod/plugin/pluginwindow.h"
#include "bakkesmod/plugin/PluginSettingsWindow.h"
#include "bakkesmod/wrappers/wrapperstructs.h"

#include "catalog.h"
#include "json.h"
#include "loadout_code.h"
#include "preset.h"
#include "protocol.h"
#include "report.h"
#include "next_match.h"
#include "gamemenu.h"
#include "quick_chat.h"
#include "uobj.h"
#include "titlefx.h"
#include "botnames.h"
#include "forfeit.h"
#include "kickoff.h"
#include "binds.h"
#include "notices.h"
#include "keys.h"
#include "board.h"
#include "match_length.h"
#include "stage.h"
#include "stream.h"
#include "caster.h"
#include "depth.h"
#include "ingame.h"
#include "scene.h"
#include "still.h"
#include "still_rule.h"
#include "coop.h"

class ImageWrapper;
class CarWrapper;
class CanvasWrapper;
class ServerWrapper;

namespace rlcc {

namespace ui {
struct NoticeStyle;
class NoticeBlock;
}  // namespace ui

constexpr const char* kPluginVersion = "1.0.0";
constexpr const char* kMenuName = "rlcareercore";

/** what the game is doing, for live previews and the status file */
enum class Where { Menu, Freeplay, Training, Offline, Online, Replay, Unknown };
const char* whereName(Where w);

class RLCareerCore : public BakkesMod::Plugin::BakkesModPlugin,
                     public BakkesMod::Plugin::PluginWindow,
                     public BakkesMod::Plugin::PluginSettingsWindow {
public:
	void onLoad() override;
	void onUnload() override;

	// PluginWindow: the editor
	void Render() override;
	std::string GetMenuName() override { return kMenuName; }
	std::string GetMenuTitle() override { return "BoostHub"; }
	void SetImGuiContext(uintptr_t ctx) override;
	bool ShouldBlockInput() override;
	void forwardMenuKeys();  // F2/F6 & co. while the editor holds the keys (render thread)
	// a notice alone (forfeit) takes no mouse; without this the game holds the mouse in the middle of the screen
	bool IsActiveOverlay() override { return ed_.open || igOn_; }
	void OnOpen() override;
	void OnClose() override;

	// PluginSettingsWindow: the tab under F2 -> Plugins
	void RenderSettings() override;
	std::string GetPluginName() override { return "BoostHub"; }

private:
	// ------------------------------------------------------------ plugin.cpp: files, commands, status
	void tick();                       // every 0.2 s on the game thread
	void handleCommand(const Json& c);
	void writeStatus(bool force);
	Where where();
	bool lang_de() const { return lang_ == "de"; }
	const char* tr(const char* de, const char* en) const { return lang_ == "de" ? de : en; }
	void loadPresetsFile();
	void logLine(const std::string& s);

	// ------------------------------------------------------------ dump.cpp: the item list
	bool dumpItems();  // game thread
	void loadCatalogFile();

	// ------------------------------------------------------------ live.cpp: the preset on your own car
	struct LiveRequest {
		Preset preset;
		bool orange = false;
		int64_t at = 0;
	};
	bool canPreview(std::string* why);
	bool applyLive(const Preset& p, bool orange, std::string* why);  // game thread
	void stopLive(const std::string& reason, bool ownNow = false);                        // game thread
	void liveWorn(const LiveRequest& r);
	void liveAgain();                                                // game thread, every tick
	void liveWatch();                                                // game thread, every tick: is the player still the one we know?
	void recoverAfterCrash();
	CodeTeam ownLook(bool orange, int* drivenBody);
	void refreshCar();
	std::string method();

	// ------------------------------------------------------------ showroom.cpp: the stage (game thread)
	void showroomTick();                         // every frame while it is on
	void writeCameraCache();                     // after the game's camera update: our view where the renderer reads it
	stage::V3 stageTarget() const;  // the point the camera looks at
	float stageLift() const;
	float stiffWheels(CarWrapper& car, bool loose);  // game thread
	std::map<uintptr_t, float> wheelTravel_;         // game thread: a wheel's own spring travel, before the scene took it away
	void setShowroom(bool on);
	void toggleShowroom();                       // the editor's Showroom button (any thread, under mx_)
	void setShowroomWanted(bool on);             // console / core: on or off, and stays so while the editor is open
	void holdCar(CarWrapper& car);               // the car on the turntable, the ball out of the way
	void onVehicleInput(CarWrapper car, void* params);  // every physics step: no driving input, the car held
	void updateInputHook();                      // hooked only while needed
	void drawStageCanvas(CanvasWrapper canvas);  // projects the stage for the render thread
	float carYaw() const;
	stage::V3 spot() const;  // where the car stands

	// ------------------------------------------------------------ showroom_ui.cpp: the stage (render thread)
	void renderStage();     // dim and platform, behind every window
	void renderStageBar();  // turntable on/off, reset, hint; at the top of the free part
	void stageMouse();      // drag to turn, wheel to zoom, double click to reset

	// ------------------------------------------------------------ editor.cpp
	void openEditor(const Json* presets, int index, std::optional<bool> orange);
	void closeEditor(bool saved);
	void renderEditor();
	void renderSlots(float w, float h);
	void renderItems(float w, float h);
	void renderColours(float w, float h);
	void openSaveDialog();
	void renderSaveDialog();
	void renderDiscardDialog();
	void renderHeader(float w);
	void renderFooter(float w);
	void pushTheme();
	void popTheme();
	void previewNow();  // the look being edited, with what is hovered on top, to the car
	void choose(const std::string& slot, std::optional<PresetItem> item);
	void* thumbTexture(const std::string& pkg);
	void pollPad();
	void requestThumbs();
	std::string itemName(const std::string& list, int id) const;
	std::vector<const Product*> visibleItems();
	void loadFonts();

	// ------------------------------------------------------------ state
	std::recursive_mutex mx_;
	Mailbox box_;
	std::string lang_ = "de";
	std::vector<MenuBind> menuBinds_;  // BakkesMod's menu keys (binds.cfg), read when first needed
	bool menuKeyDown_[256] = {};       // their state last frame (render thread)
	bool menuKeysPrimed_ = false;      // read once since the window opened
	std::atomic<bool> unloading_{false};
	std::shared_ptr<Catalog> catalog_;  // swapped under mx_
	int64_t itemsAt_ = 0;
	int64_t lastStatus_ = 0;
	std::string lastStatusText_;
	std::string lastError_;
	std::deque<std::string> log_;

	// live preview (game thread, read by the editor under mx_)
	bool liveOn_ = false;
	std::optional<LiveRequest> liveLast_;  // what the menu's car wears, for the next car
	uintptr_t livePri_ = 0;                // the player that wears it: every car of theirs comes in that look
	int64_t liveLastAt_ = 0;
	std::string liveMethod_;
	/** the loadouts the game had for the player before the look went on (direct) */
	struct OwnLoadout {
		uintptr_t pri = 0;                    // of this player object: the next arena has another one
		std::vector<int32_t> products[2];
		uint8_t rest[2][48] = {};             // the team paint behind the product list
		std::vector<int32_t> client[2];       // the lists a new car is built from
		std::map<int, int> paint[2];          // slot -> the paint of the own part
	} liveOwn_;
	struct Tint {                             // the colour override of the car's mesh while a look is on
		bool on = false;                      // the look has colours of its own (else: no override at all)
		float team[4] = {0.f, 0.f, 0.f, 1.f}, custom[4] = {0.f, 0.f, 0.f, 1.f};
		uintptr_t car = 0;                    // the car we look at
		int tries = 0;                        // how often it was set on that car
		bool cleared = false;
		float none[8] = {};                   // what the mesh holds with no override
	} liveTint_;
	void tintCar();
	std::string liveAttrs_[2];                // which attributes the player's lists hold now ("" = the game's own)
	std::string liveSig_;                     // everything the player wears now, to see when nothing changes ("" = their own)
	void* paintMaker_ = nullptr;              // the game's object that makes paint attributes
	bool paintMakerSought_ = false;
	bool directReady();                       // the game's own lists for it are there
	bool keepOwnLoadout();
	bool putDirect(const CodeTeam* look, bool orange, std::string* why, bool keepRest = false);  // nullptr: the own one back
	PriWrapper localPri();
	struct MatchLook {                        // the preset for a career match (the hub's item mod code)
		std::string code;
		int64_t at = 0;                       // when the hub sent it
		uintptr_t before = 0;                 // the match that was open when it came, if any
		uintptr_t server = 0;                 // the match we are in
		uintptr_t pri = 0;                    // the player that wears it
		int team = -1;                        // on this team (a preset can differ on orange)
		bool done = false;                    // worn in a match that is over
	};
	std::optional<MatchLook> matchLook_;
	void matchLook(const Json& c);            // game thread
	void matchLookTick(int64_t now);          // game thread, every tick
	std::string freeLook_;                    // the active preset for free play (item mod code, "" = the own car)
	std::string freeCode_;                    // the code that is on the car now
	int64_t freeHold_ = 0;                    // a match is about to start: no other car until then
	uintptr_t freePri_ = 0;                   // the player that wears it
	int freeTeam_ = -1;
	int freeTries_ = 0;                       // how often in a row Rocket League did not take it
	void freeLook(const Json& c);             // game thread
	void freeLookTick(int64_t now);           // game thread, every tick
	void* paintAttribute(int paint);
	bool putAttributes(int team, const std::vector<int32_t>* ids, const std::map<int, int>& paints);  // nullptr: the own ones back
	std::string savedEnabled_, savedCode_, setCode_;  // item mod values before the preview, and ours
	std::optional<LiveRequest> pending_;           // from the editor or a command, applied by tick()
	std::string liveWhy_;                          // why the car does not show the look now ("" = it does)
	Where where_ = Where::Unknown;
	int drivenBody_ = 0;              // the body of your car now (game thread writes, the editor reads)
	std::string liveMethodSetting_ = "itemmod";
	bool recovered_ = false;

	// ------------------------------------------------------------ pictures_game.cpp: item pictures out of the game itself
	struct PicJob {
		int id = 0;          // the product
		std::string pkg;     // the name the hub keeps its picture under
		int64_t askedAt = 0;
		int tries = 0;
	};
	std::deque<PicJob> picQueue_, picBatch_;   // waiting, and asked of the game
	std::vector<std::string> picMade_, picNone_;
	void *picLoader_ = nullptr, *picObjectClass_ = nullptr, *picAnyObject_ = nullptr;
	bool picSought_ = false;
	int picCount_ = 0;
	int64_t picLastAt_ = 0;
	int64_t picStuckAt_ = 0;
	int picStuck_ = 0;
	void picturesWanted(const Json& c);        // game thread
	bool picturesReady();
	void picturesTick(int64_t now);            // game thread, every tick
	void picturesStop();

	// ------------------------------------------------------------ forfeit_game.cpp: bots give up (game thread)
	void handleForfeitProfile(const Json& c);
	void clearForfeit(const char* why);
	void forfeitTick();  // from tick(), every 200 ms
	void forfeitMatchEnded(ServerWrapper& sw);  // the match is over: the event to the core, the profile cleared
	void startForfeit(int team, float played, bool you = false);
	bool youForfeitCheck(ServerWrapper& sw, const int score[2], float played, int64_t now);  // the user gives up
	void youOfferOff();
	void renderOfferNotice();     // render thread, under mx_
	bool youOffer_ = false;       // the offer shows (paused, behind)
	bool ffYou_ = false;          // the team giving up is the user's
	int64_t youHoldSince_ = 0;    // the key is held since (0: not held)
	int youKeys_[2] = {-1, -1};      // the hold to give up (keys.h Forfeit)
	int searchKeys_[2] = {-1, -1};   // the hold to search again after a match (keys.h Search)
	keys::Config keys_ = keys::defaults();  // the player's keys (the "keys" command, keys.json); under mx_
	int freeKeys_[2] = {-1, -1};  // the hold to search again in free play: the scoreboard keys (View, Tab)   // the game's names of the keys (Square/X, F)
	bool youKeyDown_ = false;     // one of them is down (from the game's own input, menus included)
	bool youWatch_ = false;       // our pause menu is up and wants to know them
	void youKeysFind();           // the game's names of the keys (once, again after a change)
	void youKey(void* params);    // the game's key input (only read)
	void forfeitEnding(ServerWrapper& sw, const int score[2], int64_t now);
	bool readScores(ServerWrapper& sw, int out[2]);
	void endNotice(bool ended);
	void closeNoticeWindowIfDone();
	void renderNotice();  // render thread, under mx_
	forfeit::Profile ff_;
	bool ffTracking_ = false;     // the match is running and watched
	int ffEvals_[2] = {0, 0};     // rolls so far per team (the dice's number)
	int ffLast_[2] = {0, 0};      // the score last time (a goal: roll)
	float ffNextEval_ = forfeit::kEvalEvery;  // game time of the next timed roll
	int ffTeam_ = -1;             // the team giving up now (0 blue, 1 orange)
	int64_t ffAt_ = 0, ffEndAt_ = 0, ffLastTry_ = 0;
	int ffEndTry_ = 0;
	bool ffEnding_ = false;       // the clock was set: the match is ending
	float ffElapsed_ = 0.f;       // game seconds played when they gave up
	struct Notice {               // under mx_
		enum Kind { Forfeit, Kickoff, Offer } kind = Forfeit;
		int64_t holdSince = 0;    // offer: the key is held since (0: not held)
		bool waitPause = false;   // the user gave up in the pause: the match ends once the pause is closed
		bool on = false, ended = false;
		int team = 0;
		int lang = -1;            // -1 the plugin's language, 0 English, 1 German
		int64_t until = 0;        // kickoff: when the hold ends by itself
		bool botsWaiting = false;  // kickoff: pressed, the bots are still loading
		int botsReady = 0, botsStarted = 0;
		std::vector<std::string> names;
		std::string line;
		int64_t at = 0, doneAt = 0;
	} notice_;
	bool noticeWindow_ = false;   // our window was opened for the notice only (under mx_)

	// ------------------------------------------------------------ gamemenu_game.cpp / gamemenu_ui.cpp: our menu in game
	// (the pause of a hub match and its end; gamemenu.h). Game thread: hooks, actions, the snapshot; render thread:
	// the drawing and the controller (under mx_).
	void handleGameMenu(const Json& c);        // the core's "game-menu" command (game thread)
	void gameMenuHooks();                      // the game's menu and stat hooks (onLoad)
	void gameMenuFrame();                      // every frame (game thread): queued actions, the snapshot
	void gameMenuOpen(gamemenu::Context c);    // game thread
	void gameMenuTop(void* caller, void* params, bool stack);  // Rocket League's top menu changed (game thread)
	void gameMenuStat(void* params);           // a stat of the game (shot, goal, save) (game thread)
	void gameMenuDo(gamemenu::Action a);       // runs an action (game thread)
	void gameMenuResumeFallback(int64_t now);  // Rocket League's menu still up after our resume (game thread)
	void renderGameMenu();                     // render thread, under mx_
	void gameMenuInput();                      // render thread, under mx_: controller, keys, mouse
	bool uobjReady();                          // game thread: the reflection is there
	std::unique_ptr<uobj::Reflect> reflect_;   // game thread
	gamemenu::Profile gm_;                     // under mx_
	gamemenu::State gms_;                      // under mx_
	std::vector<gamemenu::Action> gmQueue_;    // actions picked on the render thread (under mx_)
	static gamemenu::Report readRankedReport(const Json& c);
    bool gmAero_ = false, gmShowHover_ = false, gmSideOpen_ = false;
    int64_t gmHideAt_ = 0, gmSideAt_ = 0;
    ImFont* gmDesignFonts_[4] = {};
    bool gmDesignQueued_ = false;
    gamemenu::Snap gmSnap_;                    // under mx_ (filled on the game thread)
	std::vector<gamemenu::Mark> gmMarks_;      // game thread: this match's shots, goals, saves
	uintptr_t gmMarksServer_ = 0;              // game thread: the match they belong to
	void* gmShell_ = nullptr;                  // game thread: Rocket League's menu shell (GFxShell_TA)
	void* gmStack_ = nullptr;                  // game thread: its menu stack (GFxData_MenuStack_TA)
	std::string gmTop_;                        // game thread: Rocket League's top menu now
	// career nickname & local scoreboard avatar override (offline matches only)
	std::string careerName_;
	std::vector<std::pair<std::string, std::string>> clanNames_; // ordinary, tagged
	bool clanScored_ = true, clanChat_ = false;
	bool clanDirty_ = false;
	int64_t clanRecheckAt_ = 0;
	void clanHudName(void* row, bool plate);
	void refreshClanHud();
	// the lines of Rocket League's own scoreboard with everybody's MMR (the core's "board-names" command)
	std::vector<botnames::BoardName> boardNames_;  // game thread
	void handleBoardNames(const Json& c);
	// RL Career Hub's plugin loaded anew for other pictures (hubplugin_game.cpp), game thread
	int64_t hubAgainAt_ = 0;
	std::vector<std::pair<std::string, std::string>> hubSettings_;
	void handleHubPictures();
	void hubPicturesTick(int64_t now);
	/** does an open scoreboard show other names than the game has? */
	bool boardNamed() const { return !boardNames_.empty() || (!clanNames_.empty() && !clanScored_); }
	std::string careerAvatar_;
	bool scoreboardOpen_ = false;
	std::unique_ptr<ImageWrapper> careerPortrait_;
	int portraitBoxX_ = 0, portraitBoxY_ = 0, portraitBoxSide_ = 0;
	uint64_t portraitCheckAt_ = 0;
	void applyCareerName();
	void drawCareerPortrait(CanvasWrapper canvas);
	QuickChat qc_;
	void configureChat(const Json& config);
	void chatKey(void* params);
	void chatFrame(int64_t now);
	void renderChat();
	std::string gmSettingsMenu_;               // the name of Rocket League's settings menu, once seen (menus.json)
	std::set<std::string> gmSeenMenus_;        // menu names said in the log once
	int64_t gmEndedAt_ = 0;                    // game thread: the match ended (the end menu opens after the podium)
	bool gmPostDone_ = false;                  // game thread: the end menu opened for this match
	int64_t gmResumeAt_ = 0;                   // game thread: our resume went out (the fallback looks after it)
	std::string gmResumeRoot_;                 // game thread: Rocket League's pause menu we asked to close
	int gmFiltered_ = 0;                       // buttons kept from Rocket League's menus (log)
	std::vector<std::pair<gamemenu::Btn, uint8_t>> gmBtns_;  // under mx_: the controller's buttons through Rocket League
	std::set<std::string> gmBtnNames_;         // game thread: button names said in the log once
	bool gmGameButtons_ = false;               // render thread: the controller comes through Rocket League (not XInput)
	bool gmGameStick_ = false;                 // render thread: its left stick too
	std::map<std::string, gamemenu::Counts> gmCounts_;
    int gmLastSpeed_ = 0;
    std::map<std::string, int> gmGoalSeen_;    // game thread: each player's goals at the last look (scoreGoals)
	int64_t gmGoalsAt_ = 0;                    // game thread: that look
	int gmStatsSeen_ = 0;                      // game thread: the game's stat events (the first few in the log)
	int gmGoalsSaid_ = 0;                      // game thread: goals from the score (the first few in the log)
	void gameMenuTakeRlMenu(const std::string& menu);  // game thread: Rocket League's menu under ours off its stack
	bool gameMenuPop(const std::string& menu);         // game thread: PopMenu on Rocket League's menu stack
	bool gameMenuPush(const std::string& menu);        // game thread: PushMenu
	std::string gmTaken_;                      // game thread: the menu of Rocket League's ours took away
	int gmTakeFails_ = 0, gmTakenSaid_ = 0;    // game thread: the log, a few times
	uintptr_t gmPostServer_ = 0;               // game thread: the match the end screen opened for
	int64_t gmResumedAt_ = 0;                  // game thread: our last resume (the resume key may reopen the pause)
	bool gmSwallowPause_ = false;              // game thread: that reopened pause is closed again when it shows
	bool gmCursor_ = false;                    // render thread: ImGui draws the mouse cursor for our menu
	bool gmGameClick_ = false;                 // under mx_: a left click Rocket League gave its menus (our menu's click)
	bool gmForfeitKey_ = false;                // under mx_: the player's forfeit key is held in our pause (game thread sets it)
	bool gmForfeitMouse_ = false;              // render thread: the mouse is held on the pause's forfeit
	void gameMenuForfeitKey();                 // game thread, every frame: that key
	bool gmResumeKeyed_ = false;               // under mx_: the resume came with a key Rocket League got too (Escape, Start, B)
	bool gmResumeViaEsc_ = false;              // game thread: our resume pressed Escape for Rocket League (the fallback knows)
	bool rlInFront();                          // is Rocket League's window the one in front (keys we send reach it)
	struct GmPad {                             // render thread
		uint16_t buttons = 0, prev = 0;
		int lastDir = 0;
		int64_t repeatAt = 0;
		bool aHeld = false;
		bool lt = false, rt = false;           // the triggers (the end screen's player)
	} gmPad_;
	float gmAnim_ = 0.f;                       // render thread: 0..1 as the menu fades in
	float gmFocusY_ = -1.f;                    // render thread: the focus bar glides to its item

	// ------------------------------------------------------------ titlefx_game.cpp: animated titles in game
	void handleTitleFx(const Json& c);         // the core's "title-fx" command (game thread)
	void titleFxHud(void* caller);             // the HUD handed itself to a hook (game thread)
	void* hudNow();                            // game thread: the GFx HUD (from a hook, else from the player's controller)
	bool tfxHudSaid_ = false;                  // game thread: the log said how the HUD was found
	bool tfxRowsSaid_ = false;                 // game thread: the log said the HUD's player rows were missing
	void titleFxFrame(int64_t now);            // every frame (game thread): the frames into the title rows
	std::vector<titlefx::Wear> tfxWear_;       // game thread
	void* tfxHud_ = nullptr;                   // game thread: the GFxHUD_TA
	int64_t tfxAt_ = 0;                        // game thread: the last frame written
	int tfxFails_ = 0;                         // game thread: writes that failed in a row
	std::map<void*, std::string> tfxLast_;     // game thread: row -> the frame last written
	std::map<void*, int64_t> tfxWrote_;        // game thread: row -> when it was last written
	std::map<void*, int64_t> tfxChecked_;      // game thread: row -> when a held title was last looked at
	int32_t tfxCols_[3] = {0, 0, 0};           // game thread: the name indices of XPTitle, TitleColor, TitleGlowColor
	int tfxHeldSaid_ = 0;                      // game thread: held titles said in the log (the first few)

	// ------------------------------------------------------------ nextmatch_game.cpp: the next ranked match from in game
	void handleNextMatch(const Json& c);  // the core's "next-match" command (game thread)
	void nextMatchTick(int64_t now);      // from tick(): the hold of the offer (game thread)
	void nextMatchKey(int key, bool down);  // the game's key input, while the offer shows
	void renderNextMatch();               // render thread, under mx_
	nextmatch::State nm_;                 // under mx_
	int64_t nmAt_ = 0;                    // the stage began (under mx_)
	int64_t nmHoldSince_ = 0;             // the key is held since (0: not held; under mx_)
	bool nmKeyDown_ = false;              // Square/X or F is down (from the game's own input)
	void showNoticeWindow();      // opens our window for the notice (game thread)
	// where the notices go (the core's "notices" command; notices.h) and how they look (notice_ui.h): one place
	// for all of them (notices_game.cpp; the command on the game thread, the drawing on the render thread under mx_)
	void handleNotices(const Json& c);
	void handleKeys(const Json& c);          // the player's keys (keys.h), kept in keys.json
	void loadKeys();                          // onLoad: keys.json
	std::string nmSpot_;                      // the queue bar's own spot ("" with the notices, a notices name, "tracker")
	ui::NoticeStyle noticeStyle();             // the fonts and sizes for this frame
	void drawNotice(const ui::NoticeBlock& b);
	void drawNoticeSpot(const ui::NoticeBlock& b, const std::string& spot);  // at a spot of its own ("": drawNotice)  // puts a notice at the chosen spot, under the ones drawn before
	notices::Pos noticePos_ = notices::kDefault;  // under mx_
	float noticeStacked_ = 0.f;   // the height of the notices drawn this frame (the next one goes under them)

	// ------------------------------------------------------------ board_game.cpp: the scoreboard at the top of the match
	void handleBoard(const Json& c);           // the core's "board" command (game thread)
	void boardTick();                         // from tick(): score, clock, whether it shows (game thread)
	void endBoard(const std::string& why);    // the profile goes (game thread)
	void renderBoard();                       // render thread, under mx_
	void boardCountdown();                    // the game's kickoff countdown began (game thread)
	void hubScorebug(bool hide);              // the hub's own score line off while our board is on (game thread)
	void loadBoardFonts(float scale);         // render thread
	void loadMenuFonts(float scale);          // render thread
	void* boardLogo(const std::string& file); // render thread: a logo from data\rlcareercore\board\ (null: none)
	struct BoardLive {                        // under mx_
		bool show = false;
		int score[2] = {0, 0};
		int secs = 300;
		bool ot = false;
		std::string names[2];
		uint32_t gameCol[2] = {0x2f6fe0, 0xf08a24};
		int64_t seenAt = 0;
		float otBase = -1.f;      // the game time played when overtime began (the overtime clock counts from it)
		int opens = 0;            // how often our window was opened for this profile (a few times at most)
		uintptr_t countdownOn = 0;  // the match (server) whose first kickoff countdown began: the board shows from then
		bool ivory = false;
		int goal = -1;
		int64_t goalAt = 0, otAt = 0, finalAt = 0;
	} boardLive_;
	bool scorebugHidden_ = false;             // game thread: we turned rlcareer_scorebug off
	bool hubLineOff_ = false;                 // game thread: the setting "Game default" wants the hub's score line off too
	bool scorebugChecked_ = false;            // game thread: a value left from a crash was looked for
	std::string scorebugWas_;                 // game thread: its value before
	board::Profile board_;                    // under mx_
	int64_t boardSince_ = 0;                  // under mx_
	int64_t boardOpenAsked_ = 0;              // under mx_
	float boardBottom_ = 0.f;                 // render thread: where the board ends this frame
	ImFont* boardFont_[3] = {nullptr, nullptr, nullptr};  // Segoe UI Black Italic, Segoe UI Black, Bahnschrift
	ImFont* menuFont_[3] = {nullptr, nullptr, nullptr};   // the game menu: Segoe UI Semibold, Segoe UI, Black Italic (big)
	bool menuFontsQueued_ = false;
	bool boardFontsQueued_ = false;
	float boardFontScale_ = 1.f;
	std::map<std::string, std::shared_ptr<ImageWrapper>> boardLogos_;

	// ------------------------------------------------------------ stream_game.cpp: LIVE, viewers and chat (Social Hub)
	void handleStream(const Json& c);         // the core's "stream" command (game thread)
	void streamTick();                        // from tick(): where it shows, the score of the hub's match (game thread)
	void renderStream();                      // render thread, under mx_
	stream::Profile stream_;                  // under mx_
	std::map<int, int64_t> streamSeen_;       // chat line id -> when it came (under mx_)
	int64_t streamAt_ = 0;                    // the last "stream" command (under mx_): without one for long, it hides
	bool streamShow_ = false;                 // under mx_

	// the casters (caster_game.cpp): captions in the hub's offline match, its moments back to the core
	// the hub inside Rocket League (ingame_game.cpp)
	void handleIngame(const Json& c);         // the core's "ingame" command (game thread)
	void ingameTick(int64_t now, bool ready); // game thread
	void ingameUnload();                      // game thread
	void renderIngame();                      // render thread, under mx_
	bool ingameCurtain(int64_t now);          // a match of the hub is loading: our page stays over it
	void hubMatchCard(bool hide);             // the hub's own card over a loading match (rlcareer_match_card)
	void ingameInput();                       // render thread
	void ingameTakeKey(void* params);         // game thread, before the game sees a key
	void rlInterface(bool shown);             // Rocket League's own menus and HUD
	ingame::View igView_;
	depth::Mask igMask_;                      // render thread: what stands in front of the platform
	std::atomic<bool> igWant_{false};         // the core wants the hub in the game
	std::atomic<int64_t> igRumbleTill_{0};    // the Xbox controller shakes until then
	std::atomic<int> igRumblePad_{0};         // the one that is read
	void ingameRumble(float big, float small, int ms);
	bool igMatch_ = false;                    // the hub plays a match (or a series) here
	bool igStands_ = false;                   // its game stands: the user's car is in it (stays so until another map)
	int64_t igOfflineAt_ = 0;                 // in its map since
	bool cardHidden_ = false, cardChecked_ = false;
	std::string cardWas_;                     // rlcareer_match_card before we switched it off
	std::atomic<bool> igOn_{false};           // it is shown right now (not in a match, not in someone's own free play)
	int64_t igLoadAt_ = 0;                    // our arena was asked for (0: the next free play is not ours)
	bool igMine_ = false;                     // the free play we are in is our arena
	uintptr_t igEvent_ = 0;                   // its game event
	float igArrowMax_ = 0.f;                  // the ball arrow's own distance, put back at the end
	void showIngame(bool on);
	void ingameAside(bool aside);             // Rocket League's own menu over the scene, the hub waits (game thread)
	int64_t igAsideAt_ = 0;                   // since when (0: the hub is in front)
	int64_t igAsideShutAt_ = 0;               // Rocket League's menu is closed since
	bool igAsideSeen_ = false;                // its menu came up
	// free play while the hub searches a match: the stage goes, the arena is the player's, the search runs in a notice
	void ingameFree(bool on, bool byPlayer = false);  // game thread
	void searchKeyNames();                    // searchKeys_ / freeKeys_ from the player's keys (nextmatch_game.cpp)
	std::atomic<bool> igFree_{false};
	int igFreeAsk_ = -1;                      // asked for by the hub (1 on, 0 off): done in ingameTick, never inside the stage's own tick
	int64_t igFreeHold_ = 0;                  // the key that brings the menu back is held since
	bool igFreeDrive_ = false;                // under mx_: free play from Training: nothing is searched, the arena is the line
	std::string igFreeBack_;                  // under mx_: "Hold {keys} for the menu", in the hub's language
	std::atomic<bool> igSettle_{false};       // back in front: what is still held down belongs to the menu just closed
	void hideBallArrow(CarWrapper& car, bool hidden);
	std::atomic<bool> igScene_{false};        // the showroom is the hub's background: still camera, lit platform
	scene::Pose igPose_;                      // game thread: the scene as it is now (scene.h)
	scene::Director igDirector_;
	// the background as a picture on a slow PC (still_rule.h)
	still::Slow igSlow_;                      // game thread
	still::Stage igStill_;                    // render thread
	still::Picture igPicture_;                // render thread
	still::Mode igStillMode_ = still::Auto;
	int64_t igStillFrom_ = 0;                 // nothing stands still before
	std::atomic<bool> igStillWant_{false}, igAway_{false}, igFront_{true};
	bool igStillOn() const { return still::on(igStillMode_, igSlow_.slow()); }
	/** something in the scene changes now: it is drawn live for so long */
	void igMoves(int64_t ms) { igStillFrom_ = std::max(igStillFrom_, nowMs() + ms); }
	stage::V3 igEye_{}, igFwd_{};              // game thread: the view that was written last
	scene::Move igMove_;                      // game thread: the car on its way (standing: all zero)
	std::atomic<float> igDip_{0.f};           // the blink between two places (render thread draws it)
	float igOrbit_ = 0.f, igLift_ = 0.f;      // game thread: the camera's own turn and lift (the car stands still)
	int64_t igBoostTill_ = 0;
	float igWide_ = 1.f;                      // the screen really shows this much of the angle asked for (measured)
	std::atomic<uint32_t> igGlow_{0x59c8ff}, igInk_{0x0a1236};  // the render thread's colours
	std::atomic<float> igTint_{0.3f};
	void ingameCommands(int64_t now);         // game thread: what the menu asked of the scene
	void sceneTick(int64_t now, float dt);    // game thread, every frame: flies
	float camYawNow() const;
	std::atomic<float> igCarZ_{0.f};
	std::atomic<bool> igGround_{false};
	int64_t igSceneAt_ = 0;
	bool igSlowSaid_ = false;
	std::string igMap_;
	int64_t igOpenAt_ = 0, igStatsAt_ = 0, igSizeAt_ = 0;
	std::atomic<uint32_t> igDrawn_{0};
	void perfTick(int64_t now);
	int64_t perfAt_ = 0;
	int perfSaid_ = 0;
	std::string perfSlow_;
	int igShownSent_ = -1;  // what the hub was told last: is its page on the screen
	int64_t igShownAt_ = 0;
	float igMx_ = -1.f, igMy_ = -1.f;
	bool igMouse_[3] = {}, igKeys_[256] = {}, igPadHeld_ = false;
	int igPadMode_ = -1;  // what the hub was told last (ingameInput), -1: nothing yet
	unsigned long igPadPacket_ = 0;
	int igSize_ = 0;
	void handleCaster(const Json& c);         // the core's "caster" command (game thread)
	void casterTick(int64_t now);             // from tick(): the match's moments, the captions' time (game thread)
	void casterStat(void* params);            // a stat of a player (PRI_TA.EventStatEvent, game thread)
	void casterSend(const Json& ev);          // one "match-event" to the core
	void renderCaster();                      // render thread, under mx_
	struct CasterGoal {
		int team;
		int64_t at;
		int left;
		bool ot;
		int my, their;
	};
	caster::Captions cap_;                    // under mx_
	bool casterOn_ = false;                   // under mx_
	bool casterShow_ = false;                 // under mx_
	int64_t casterOpenAsked_ = 0;             // under mx_
	int casterOpens_ = 0;                     // under mx_
	uintptr_t casterMatch_ = 0;               // the rest: game thread only
	int casterTeam_ = -1;
	int casterScore_[2] = {-1, -1};
	bool casterKick_ = false, casterOt_ = false, casterEnd_ = false;
	int casterSent_ = 0;
	caster::Clock casterClock_;
	caster::Credit casterScorer_[2], casterAssist_[2];
	std::vector<CasterGoal> casterGoals_;
	int64_t streamOpenAsked_ = 0;             // game thread
	int streamOpens_ = 0;                     // game thread
	uintptr_t streamMatch_ = 0;               // the hub match (server) whose score is followed (game thread)
	stream::Score streamScore_;               // its score as last sent (game thread)
	int streamTeam_ = -1;                     // the user's team in it, 0 blue / 1 orange (game thread)

	// ------------------------------------------------------------ teamnames_game.cpp: team names on RL's own scoreboard
	void handleTeamNames(const Json& c);      // the core's "team-names" command (game thread)
	void teamNamesTick();                     // from tick(): puts them on both teams of the hub's offline match
	bool tnOn_ = false;                       // game thread
	std::string tnName_[2];                   // 0 blue, 1 orange (game thread)
	int64_t tnSince_ = 0;                     // the command or the last tick with a match (game thread)
	uintptr_t tnSaid_ = 0;                    // the match (server) the log line was written for (game thread)
	void teamNamesFrame();                    // every frame: a name the game set back is ours again at once
	bool tnSetting_ = false;                  // our own SetCustomTeamName runs (game thread)
	int tnCaught_ = 0;                        // names put back in the frame (game thread)
	uintptr_t tnCaughtSaid_ = 0;              // the match that was logged for (game thread)
	void handleBotNames(const Json& c);       // the core's "bot-names" command (game thread)
	void botNamesTick();                      // from tick(): the right name on every bot, per team (botnames_game.cpp)
	bool bnOn_ = false;                       // game thread
	std::vector<std::string> bnSide_[2];      // 0 the user's team-mates, 1 the opponents (game thread)
	int64_t bnSince_ = 0;                     // the command or the last tick with a match (game thread)
	uintptr_t bnSaid_ = 0;                    // the match the renames were logged for (game thread)
	uintptr_t bnListMatch_ = 0;               // the match the player lists below belong to (game thread)
	std::string bnListSig_;                   // the last player list written to the log (game thread)
	int bnLists_ = 0;                         // player lists written for this match (game thread)

	// ------------------------------------------------------------ coop_game.cpp: a friend in the user's match (core plugin "coop")
	void handleCoop(const Json& c);                      // the core's "coop" command (game thread)
	void coopTick();                                     // from tick(): host or join, step by step
	void coopStart(const coop::Order& o);                // the core's "start": 0:0, the full clock, a fresh kickoff
	void coopMatchEnded();                               // EventMatchEnded: the hosted match's result to the core
	void coopStatus(Json& st);                           // "coop" in status.json
	void coopPhase(const std::string& phase, const std::string& why);
	coop::Order coop_;                                   // the order running (game thread, as all below)
	std::string coopRole_;                               // "" none, "host", "join"
	void coopPassword(const std::string& pw);            // another plugin's LAN password (LanMod's sv_password) for the match
	void coopPasswordBack();                             // ... and its own value again after
	void coopLogins(bool on);                             // game thread: friends get into our lobby whatever password the game has saved
	bool coopLoginHook_ = false;
	void initCoop();                                      // the hook for the game a lobby starts by itself after a match
	bool coopPwSaved_ = false;
	bool coopHadCar_ = false;                            // our game had a car in this co-op match (no team menu any more)
	int coopBlueTries_ = 0;                              // "ChangeTeam 0" sent while the team menu was up
	int64_t coopBlueAt_ = 0;
	void coopTakeBlue(int64_t now);
	bool coopHolding_ = false;                           // the lobby's cars stand at kickoff until everyone is in
	int64_t coopHoldAt_ = 0;
	int coopHoldTries_ = 0;
	void coopHoldLobby(ServerWrapper sw);
	void coopLobbyRelease();
	std::string coopPwWas_;
	std::string coopPhase_ = "idle";
	std::string coopWhy_;
	int64_t coopSince_ = 0, coopDeadline_ = 0, coopGoneAt_ = 0;
	int coopTries_ = 0;
	uintptr_t coopServer_ = 0, coopPrev_ = 0;            // the hosted match's server; the one before the host command
	bool coopResultSent_ = false;
	std::map<std::string, coop::Line> coopBase_;         // every player's numbers at the start (taken off the result)
	coop::Count coopCount_;
	int coopScore_[2] = {0, 0};
	int coopSeconds_ = 0;
	bool coopOvertime_ = false;
	std::vector<std::string> coopNames_;                 // the humans in the hosted match
	std::string coopMe_;                                 // our own player name, read in a match through our car
	std::set<int> coopBotsReady_;                        // the bots' relays that said "loaded" (bot-ready), by relay pid
	int64_t coopStartedAt_ = 0, coopSpecAt_ = 0;         // the start; the last spectator moved to blue
	int coopNudges_ = 0, coopStartSecs_ = 300;           // pushes after a start whose clock stood (at most 3)
	void coopStartWatch(ServerWrapper sw, int64_t now);  // after the start: does the clock run?

	// ------------------------------------------------------------ training_game.cpp: training in free play (core plugin "training")
	void trainingLoad();                                          // the touch hook (onLoad)
	void trainingTick(int64_t now, bool hasCar, bool editorOpen);  // active time in free play (game thread)
	void trainingStatus(Json& st);                                // "freeplay": { touches, activeMs } in status.json
	void handleTraining(const Json& c);                           // the core's "training" command
	void handleTrainingToast(const Json& c);                      // the core's "training-toast" command
	void handleWorkshop(const Json& c);                           // the core's "workshop" command: a workshop map
	std::string workshopFile_;                                    // game thread: the map asked for
	int64_t workshopAt_ = 0;                                      // game thread: when (the fallback looks after it)
	void workshopTick(int64_t now);                               // from tick(): the fallback start
	void drawTrainingCanvas(CanvasWrapper canvas);                // the line on the screen (render thread)
	std::atomic<int64_t> fpTouches_{0}, fpActiveMs_{0}, fpLastTouch_{0};  // running totals since the plugin loaded
	int64_t fpLastTick_ = 0;
	struct TrainingHud {          // under mx_
		bool on = false, de = true, full = false;
		int64_t blockMs = 300000, baseActive = 0, baseTouches = 0;
		int today = 0, cap = 0;
		std::string toastTitle, toastLine;
		int64_t toastAt = 0;
	} tr_;

	// ------------------------------------------------------------ botchat_game.cpp: bots' lines in the game's own chat
	void handleBotChat(const Json& c);        // the relay's "bot-chat" command (game thread)
	std::set<std::string> botChatMissed_;     // names not found in the match, said once (game thread)
	std::set<std::string> botChatNoted_;      // log lines said once per match: first line shown, why one was dropped
	void botChatNote(const std::string& key, const std::string& line);
	void botChatHooks();                      // the bots' lines in their team's colour (game thread)
	struct BcLine {
		std::string sender, text;
		int team = 0;
		int64_t at = 0;
	};
	std::vector<BcLine> pendingGgs_;
	std::vector<BcLine> bcPending_;           // our lines on their way to the chat feed (game thread)
	int bcSeen_ = 0;                          // the game's chat lines logged (the first few)
	void coopChatToFriends(const std::string& name, const std::string& text, int team, bool teamOnly);  // co-op host
	int coopChatToFriends(PriWrapper sender, const std::string& text, int team, bool teamOnly);

	// ------------------------------------------------------------ report_game.cpp: the match report (heatmap, stats)
	void reportTick(int64_t now);  // a sample of the user's car every 0.2 s of a running round
	void reportMatchEnded();       // full time: the report to the core ("match-report")
	report::Heat heat_;
	std::map<std::string, report::Heat> heats_;  // every player of the match by name (the end screen's per-player pages)
	uintptr_t heatServer_ = 0;
	int heatTeam_ = 0;
	int64_t heatAt_ = 0;
	bool heatSent_ = false;
	int64_t coopChatAt_ = 0;                  // the last bot line in a co-op match (one per kCoopChatGapMs)

	// ------------------------------------------------------------ matchlen_game.cpp: matches shorter than 5 minutes
	void handleMatchLength(const Json& c);    // the core's "match-length" command (game thread)
	void matchLengthTick();                   // from tick(): sets the clock at the start of each game
	matchlen::Want ml_;                       // game thread
	uintptr_t mlDone_ = 0;                    // the game (server) whose clock was set
	int64_t mlGoneSince_ = 0;                 // no match since (the want goes after a while)

	// ------------------------------------------------------------ kickoff_game.cpp: hold the first kickoff (game thread)
	void handleHoldKickoff(const Json& c);
	void handleBotLoad(const Json& c, bool ready);  // a bot relay's "bot-start" / "bot-ready" (game thread)
	void kickoffBotsNotice();                 // the notice's bot count (game thread, takes mx_)
	void kickoffTick();                       // from tick(), every 200 ms
	void kickoffFrame();                      // every frame while held: the keys and buttons
	void kickoffCountdownStarted();           // the game's kickoff countdown began
	void kickoffGamepadKey(void* params);     // the game's own key/button input (only read)
	void startKickoffHold(bool late);
	void releaseKickoff(const char* how);     // "input", "timeout", "failed", "" (cleared: no event)
	void clearKickoffHold(const char* why);   // disarm; a running hold is released first (no event)
	bool setGamePaused(bool paused, bool adminPath);
	bool gamePausedNow();
	/** the match of this game event is over: its end flag, a winner set, or the event finished (after the podium the
	 *  end flag alone was found false again on the end screen: a co-op host could not open the next lobby from it) */
	static bool matchOver(ServerWrapper sw, std::string* why = nullptr);
	/** this game event is the co-op match that just ended here (Rocket League's LAN lobby restarts it by itself after
	 *  the podium: still "over" for us, until the next co-op match) */
	bool coopDone(ServerWrapper sw) const { return coopDoneServer_ && !sw.IsNull() && static_cast<uintptr_t>(sw.memory_address) == coopDoneServer_; }
	/** the match our game menu belongs to: the offline match, or a friend's side of a co-op LAN match */
	ServerWrapper menuServer();
	bool menuHere() const { return where_ == Where::Offline || (where_ == Where::Online && coopGuestServer_ != 0); }
	void coopPostTick(int64_t now);  // the finished co-op match: its restart held, the marks cleared when it is left
	uintptr_t coopDoneServer_ = 0;   // the co-op match that ended here (host: its server; friend: the online game)
	uintptr_t coopGuestServer_ = 0;  // a friend: the online game of the co-op match it joined (the game menu runs there)
	bool coopDoneHeld_ = false;      // its restart was paused by us
	int64_t coopDoneAt_ = 0;         // when it ended
	uintptr_t coopEndedServer_ = 0;  // the game event that really ended (the restart is another one): its end screen data
	std::string coopDoneMap_;        // the map it ended on (the lobby's restart keeps it)
	bool coopDoneAdopted_ = false;   // the lobby's restart was taken as the finished match (once only)
	int coopFreeplayS_ = 0;          // from the last co-op order: seconds after the end until our own free play (0: stay)
	bool coopFreeplayGone_ = false;  // the finished match was left for free play
	/** this game event is the finished co-op match's restart, not the match that ended (its data is 0:0, 5:00) */
	bool coopRestarted(ServerWrapper sw) const { return coopDone(sw) && coopEndedServer_ && static_cast<uintptr_t>(sw.memory_address) != coopEndedServer_; }
	Where coopDoneWhere_ = Where::Menu;  // host (Offline) or friend (Online)
	void renderKickoffNotice();               // render thread, under mx_
	kickoff::Hold kh_;                        // kh_.on: armed for the next offline match
	bool khSkipMatch_ = false;    // the command came during a match past its first kickoff: wait for the next one
	bool khMatchSeen_ = false;    // the match it is for is running
	bool khCountdown_ = false;    // its first countdown began (hook)
	bool khHolding_ = false;      // the game is paused by us now
	bool khFromCountdown_ = false;  // held in the countdown (not late, in play)
	bool khAdminPause_ = false;   // the pause went the match admin's way (the second try)
	bool khPauseChecked_ = false;
	int64_t khHoldAt_ = 0, khCheckAt_ = 0;
	int khUnpauseTries_ = 0;      // after the release: the pause is checked to be gone
	int64_t khUnpauseCheckAt_ = 0;
	bool khPadPress_ = false;     // a controller button came through the game's input (hook)
	kickoff::PressWatch khWatch_;
	kickoff::BotWait khBots_;     // the bots of the held match: started and ready (their relays tell us)
	int64_t khPressAt_ = 0;       // the user pressed (0: not yet); the release waits for the bots
	std::vector<int> khSkipKeys_;  // keys that never count (BakkesMod's menu keys)

	// ------------------------------------------------------------ binds_game.cpp: the hub's match keys (game thread)
	void loadMatchBinds();                    // onLoad: the setting and your binds
	void repairMatchBinds();                  // a few seconds later (binds.cfg is read then): after a crash
	void handleMatchBinds(const Json& c);
	void bindsTick();                         // from tick(), every 200 ms
	void endMatchBinds(const char* why);      // every key we changed gets back what it had
	binds::Binds readBinds(const std::vector<std::string>& keys);
	void applyBinds(const std::vector<std::pair<std::string, std::string>>& set);
	void saveBindsRecord();
	binds::Config bdCfg_;         // from the core ("hub": nothing is touched)
	binds::Binds bdUser_;         // the hub's keys as you have them (while the hub does not hold them)
	bool bdReady_ = false;        // binds.cfg has surely been read (the keys are watched from then on)
	bool bdActive_ = false;       // our keys are on for a match
	bool bdHubHeld_ = false;      // the hub holds its keys (seen, logged)
	bool bdSawMatch_ = false;     // the match has been seen since
	int64_t bdSince_ = 0;
	int bdAgain_ = 0;             // the hub set its keys again this many times
	binds::Binds bdOurs_, bdRestore_;  // what we set, what goes back after the match

	// showroom (game thread, unless atomic)
	std::atomic<bool> showroom_{false};
	std::atomic<bool> showroomBoost_{false};
	bool showroomWant_ = false;  // the editor wants the stage: it starts as soon as freeplay is ready (under mx_)
	float spin_ = 0.f;           // turntable, degrees (0: the 3/4 front view)
	float elev_ = stage::kDefaultElevation;
	float zoom_ = 1.f;
	float dist_ = 0.f;           // camera distance now (eases towards the wanted one)
	float shift_ = 0.f;          // radians the camera turns right so the car sits left of the editor
	float appliedShift_ = 0.f;   // the shift of the view the game drew last
	float tanHalf_ = 0.f;        // tan of half the horizontal FOV as measured (0: not yet)
	float aspect_ = 9.f / 16.f;  // screen height / width (from the canvas)
	stage::V3 half_{59.f, 42.1f, 18.1f}, offset_{13.9f, 0.f, 20.8f};  // the car's hitbox
	float radius_ = 95.f;        // the platform's
	std::vector<stage::Wheel> wheels_;  // the car's wheels (its outline over the platform)
	uintptr_t stageCar_ = 0;     // the car the stage was fitted to
	Vector stageExtent_{0.f, 0.f, 0.f};
	void fitStage(CarWrapper& car);
	int64_t showroomLast_ = 0;
	bool cameraHooked_ = false, inputHooked_ = false;
	uintptr_t camWho_ = 0;       // the camera object whose CameraCache was found
	size_t camCacheOff_ = 0;     // where CameraCache.POV is in it (0: not found)
	int64_t camScanAt_ = 0;
	std::atomic<int64_t> camWrittenAt_{0};  // last time our view went into the cache (the canvas reads it)
	bool blockInputNow_ = false;  // the editor is open in freeplay and rlcc_block_input is on
	struct Saved {
		bool ok = false;
		uintptr_t who = 0;
		Vector loc, vel, ang;
		Rotator rot;
	} savedCar_, savedBall_;
	// left edge of the editor window as a share of the screen width (1 = no window): the showroom camera puts the
	// car in the middle of what the window leaves free. Written by the render thread, read by the game thread.
	std::atomic<float> editorLeft_{1.f};
	// render thread -> game thread: the controller's sticks and triggers, the mouse's turns since the last frame
	std::atomic<float> padYaw_{0.f}, padElev_{0.f}, padZoom_{0.f};
	std::atomic<float> userSpin_{0.f}, userElev_{0.f}, userZoom_{0.f};  // degrees, degrees, log zoom
	std::atomic<int64_t> userAt_{0};   // last turn by hand: the turntable waits a moment
	std::atomic<bool> userHolding_{false}, resetView_{false};
	bool stageDrag_ = false;  // render thread: a drag that started left of the editor
	// game thread -> render thread: the stage of the last frame, projected
	std::mutex stageMx_;
	stage::Shot stageShot_;
	// settings, read in tick() (game thread), used by both (under mx_)
	std::atomic<bool> autoRotate_{true};
	bool platformOn_ = true, showroomAuto_ = true, blockInput_ = true;
	float dim_ = 0.5f;
	// "Freeplay starten" in the editor: if loading closes the window, it comes back in freeplay
	int64_t freeplayAskedAt_ = 0;
	bool reopenInFreeplay_ = false;
	int64_t freeplayAt_ = 0;     // when freeplay was reached (the car needs a moment)
	bool resendLook_ = true;     // the look goes to the car again when freeplay is ready

	// the editor (under mx_)
	struct Editor {
		bool open = false;
		bool menuOpen = false;  // BakkesMod's window state
		std::vector<Preset> presets;
		int active = 0;
		int target = -1;         // the preset being edited (-1: a new one)
		Preset work, original;
		bool orange = false;     // team shown and edited
		std::string slot = "body";  // or "colors"
		char search[96] = {0};
		bool fitOnly = true;     // decals: only those for the body
		std::optional<std::pair<std::string, int>> hover;  // slot, id (0 = your own) under the mouse / pad
		std::optional<int> hoverPaint;
		std::optional<std::pair<std::string, std::string>> hoverColour;  // field, hex
		int64_t hoverAt = 0;
		std::string career, careerName;
		bool fromHub = false;
		bool saveOpen = false, discardOpen = false;
		int saveTarget = -1;
		char saveName[96] = {0};
		std::string toast;
		int64_t toastAt = 0;
		int focus = 0;           // pad: tile in focus
		int slotFocus = 0;
		bool scrollToFocus = false;
		std::set<std::string> wantThumbs;
		int64_t wantAt = 0;
		Json lastSent;           // the last look sent to the car
	} ed_;

	// pictures (render thread)
	struct Thumb {
		std::shared_ptr<ImageWrapper> img;
		int64_t used = 0;
		int64_t checkedAt = 0;
		bool missing = false;
	};
	struct Tile {
		int kind = 0;  // 0 an item, 1 your own, 2 the same as blue
		const Product* p = nullptr;
	};
	struct ColourCell {
		std::string field;
		std::string hex;  // "" = your own colour
	};
	std::vector<Tile> tiles_;  // the grid as drawn last frame (the controller moves over it)
	int cols_ = 1;
	std::vector<ColourCell> colourCells_;
	int colourCols_ = 1;
	int64_t padUsedAt_ = 0;
	bool padSave_ = false, padDiscard_ = false, padCancel_ = false, padChoose_ = false, padHover_ = false;
	std::map<std::string, Thumb> thumbs_;
	int thumbLoadsThisFrame_ = 0;
	std::set<std::string> thumbFiles_;  // known files in thumbs\ (refreshed now and then)
	int64_t thumbFilesAt_ = 0;

	// fonts and pad (render thread)
	ImFont* fontBody_ = nullptr;
	ImFont* fontBig_ = nullptr;
	ImFont* fontSmall_ = nullptr;
	bool fontsQueued_ = false;
	bool fontsHealed_ = false;  // fonts.h: once per load, before the first font of ours
	struct Pad {
		bool connected = false;
		unsigned short buttons = 0, prev = 0;
		float lx = 0, ly = 0, rx = 0, ry = 0, lt = 0, rt = 0;
		int64_t repeatAt = 0;
		int lastDir = 0;
	} pad_;
	float uiScale_ = 1.f;         // screen height / 1080 times rlcc_ui_scale
	float fontScale_ = 1.f;       // uiScale_ when the fonts were loaded (their sizes are 21 px etc. times this)
	float uiScaleSetting_ = 1.f;
};

}  // namespace rlcc
