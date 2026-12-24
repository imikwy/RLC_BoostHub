// How this plugin and BoostHub talk: JSON files in BakkesMod's data folder (data\rlcareercore\).
// Both sides write a file under a temporary name and rename it, so nobody reads half a file. Every file has
// "v" (the protocol version) and "kind". The full description is in bakkesmod/README.md.
//
//   items.json          game -> core   every product of the game (written on load and on "dump")
//   status.json         game -> core   what the plugin is doing, rewritten about once a second ("at")
//   presets.json        core -> game   the presets of the loaded career (for the editor opened in game)
//   to-game\*.json      core -> game   commands, one per file, done in name order, then deleted
//   to-core\*.json      game -> core   events (a preset saved in game ...), deleted by the core
//   thumbs\<pkg>.png    core -> game   item pictures, named after the item's thumbnail package
//   thumbs-raw\<pkg>.raw game -> core  a picture the game read itself (pictures_game.cpp), made a PNG by the core
#pragma once

#include <atomic>

#include <condition_variable>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "json.h"
#include "util.h"

namespace rlcc {

constexpr int kProtocol = 1;
/** a command for another game (its "pid") older than this is removed from the inbox: that game is not coming */
constexpr int64_t kForeignMaxMs = 10 * 60 * 1000;

class Mailbox {
public:
	explicit Mailbox(fs::path dir = {}) : dir_(std::move(dir)) {}
	~Mailbox() {
		// stop() was not called: the game closes without unloading us, Windows has ended the thread already
		if (thread_.joinable()) thread_.detach();
	}
	Mailbox(const Mailbox&) = delete;
	Mailbox& operator=(const Mailbox&) = delete;

	/** from now on the files are read and written on a thread of their own: a slow disk or a virus scanner that looks at
	 *  every file never holds a picture of the game. Nothing else changes for the callers */
	void start();
	/** everything written still gets to the disk; commands nobody took lie in the inbox again */
	void stop();
	void setDir(fs::path dir) { dir_ = std::move(dir); }
	/** this game's process id: a command with a "pid" of another process is left for that one (two Rocket Leagues
	 *  on one PC share the folder: the two-games test); without "pid" every command is ours, as always */
	void setPid(int pid) { pid_ = pid; }
	const fs::path& dir() const { return dir_; }

	fs::path itemsFile() const { return dir_ / L"items.json"; }
	fs::path statusFile() const { return dir_ / L"status.json"; }
	fs::path presetsFile() const { return dir_ / L"presets.json"; }
	fs::path restoreFile() const { return dir_ / L"restore.json"; }
	fs::path inbox() const { return dir_ / L"to-game"; }
	fs::path outbox() const { return dir_ / L"to-core"; }
	fs::path thumbs() const { return dir_ / L"thumbs"; }
	fs::path thumbsRaw() const { return dir_ / L"thumbs-raw"; }

	/** the commands waiting, oldest first; each file is deleted once read (a bad one too, with `bad` told why) */
	std::vector<Json> takeCommands(std::vector<std::string>* bad = nullptr);
	/** an event for the core: { v, kind: "rlcareercore-event", at, event, ... } */
	bool sendEvent(const std::string& event, Json payload);
	bool writeStatus(Json status);

private:
	struct Got {
		fs::path file;
		std::string text;
		Json command;
		std::string bad;  // why it is none
	};
	std::vector<Got> readInbox();
	bool put(fs::path file, std::string text);
	void loop();

	fs::path dir_;
	std::atomic<int> counter_{0};
	std::atomic<int> pid_{0};

	std::mutex mx_;
	std::condition_variable cv_;
	std::thread thread_;
	std::atomic<bool> run_{false};
	std::vector<Got> got_;
	std::deque<std::pair<fs::path, std::string>> out_;
};

/** a file name that sorts by time: "<13 digit ms>-<4 digit counter>.json" */
std::string queueName(int64_t ms, int counter);

/** the envelope every file carries */
Json envelope(const std::string& kind);

/** is this a command we can read (right kind, a version we know, a "cmd")? `why` says what is wrong */
bool validCommand(const Json& j, std::string* why);

}  // namespace rlcc
