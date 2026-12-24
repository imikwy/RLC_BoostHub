#include "protocol.h"

#include <algorithm>
#include <chrono>
#include <cstdio>

namespace rlcc {

std::string queueName(int64_t ms, int counter) {
	char buf[48];
	std::snprintf(buf, sizeof buf, "%013lld-%04d.json", static_cast<long long>(ms), counter % 10000);
	return buf;
}

Json envelope(const std::string& kind) {
	Json j = Json::object();
	j.set("v", kProtocol);
	j.set("kind", kind);
	j.set("at", static_cast<double>(nowMs()));
	return j;
}

bool validCommand(const Json& j, std::string* why) {
	auto no = [&](const char* w) {
		if (why) *why = w;
		return false;
	};
	if (!j.isObject()) return no("not a JSON object");
	if (j["kind"].str() != "rlcareercore-command") return no("not a command");
	int v = j["v"].asInt();
	if (v < 1) return no("no protocol version");
	if (v > kProtocol) return no("a newer protocol than this plugin knows: update the plugin");
	if (j["cmd"].str().empty()) return no("no cmd");
	return true;
}

std::vector<Mailbox::Got> Mailbox::readInbox() {
	std::vector<Got> out;
	std::error_code ec;
	if (dir_.empty() || !fs::is_directory(inbox(), ec)) return out;
	std::vector<fs::path> files;
	for (auto& e : fs::directory_iterator(inbox(), ec)) {
		// the name first: asking what each file is costs more than its name
		if (e.path().extension() != L".json") continue;  // ".tmp": still being written
		if (!e.is_regular_file(ec)) continue;
		files.push_back(e.path());
	}
	std::sort(files.begin(), files.end());
	for (auto& f : files) {
		auto text = readText(f);
		if (!text) continue;  // locked for a moment: next time
		std::string err;
		Json j = Json::parse(*text, &err);
		if (err.empty() && pid_ && j.isObject() && j.has("pid") && j["pid"].asInt(0) != pid_) {
			// another game's: left for it, unless it is old (that game is gone; the bots' relays also wrote their
			// own process as "pid" before beta.65, and 168 of their lines were lying here unread)
			const double at = j["at"].asNumber(0);
			if (at > 0 && static_cast<double>(nowMs()) - at > kForeignMaxMs) removeFile(f);
			continue;
		}
		if (!removeFile(f) && fs::exists(f, ec)) continue;  // held by somebody: it would be done twice
		Got g;
		g.file = f;
		std::string why;
		if (!err.empty()) g.bad = "not JSON (" + err + ")";
		else if (!validCommand(j, &why)) g.bad = why;
		else g.command = std::move(j), g.text = std::move(*text);
		out.push_back(std::move(g));
	}
	return out;
}

std::vector<Json> Mailbox::takeCommands(std::vector<std::string>* bad) {
	std::vector<Got> got;
	if (run_) {
		std::lock_guard<std::mutex> lk(mx_);
		got.swap(got_);
	} else {
		got = readInbox();
	}
	std::vector<Json> out;
	for (Got& g : got) {
		if (g.bad.empty()) out.push_back(std::move(g.command));
		else if (bad) bad->push_back(toUtf8(g.file.filename().wstring()) + ": " + g.bad);
	}
	return out;
}

bool Mailbox::put(fs::path file, std::string text) {
	if (!run_) return writeTextAtomic(file, text);
	{
		std::lock_guard<std::mutex> lk(mx_);
		// a status nobody has written yet is old news: the new one takes its place
		if (!out_.empty() && out_.back().first == file) out_.back().second = std::move(text);
		else out_.emplace_back(std::move(file), std::move(text));
	}
	cv_.notify_one();
	return true;
}

bool Mailbox::sendEvent(const std::string& event, Json payload) {
	if (dir_.empty()) return false;
	Json j = envelope("rlcareercore-event");
	j.set("event", event);
	if (payload.isObject())
		for (auto& kv : payload.entries()) j.set(kv.first, kv.second);
	return put(outbox() / fromUtf8(queueName(nowMs(), counter_++)), j.dump());
}

bool Mailbox::writeStatus(Json status) {
	if (dir_.empty()) return false;
	Json j = envelope("rlcareercore-status");
	if (status.isObject())
		for (auto& kv : status.entries()) j.set(kv.first, kv.second);
	return put(statusFile(), j.dump(2));
}

void Mailbox::start() {
	if (dir_.empty() || run_.exchange(true)) return;
	thread_ = std::thread([this] { loop(); });
}

void Mailbox::stop() {
	if (!run_.exchange(false)) return;
	cv_.notify_all();
	if (thread_.joinable()) thread_.join();
	for (auto& w : out_) writeTextAtomic(w.first, w.second);
	out_.clear();
	for (Got& g : got_)
		if (g.bad.empty()) writeTextAtomic(g.file, g.text);
	got_.clear();
}

void Mailbox::loop() {
	std::unique_lock<std::mutex> lk(mx_);
	while (run_) {
		std::deque<std::pair<fs::path, std::string>> out;
		out.swap(out_);
		lk.unlock();
		for (auto& w : out) writeTextAtomic(w.first, w.second);
		std::vector<Got> got = readInbox();
		lk.lock();
		for (Got& g : got) got_.push_back(std::move(g));
		if (out_.empty()) cv_.wait_for(lk, std::chrono::milliseconds(100), [this] { return !run_ || !out_.empty(); });
	}
}

}  // namespace rlcc
