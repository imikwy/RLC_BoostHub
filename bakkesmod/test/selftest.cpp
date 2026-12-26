// Self test of the plugin's parts that need no game: the item mod code, presets, JSON, the file protocol,
// the item list, the showroom stage's math, where the match notices go. Run by scripts\build-bakkesmod.cmd after every build; exits with 1 when something fails.
//
//   rlcc_selftest                 run the checks
//   rlcc_selftest --print-codes   print the codes of the fixed setups below (to check them with another decoder)
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <chrono>
#include <string>
#include <thread>
#include <vector>

#include "catalog.h"
#include "forfeit.h"
#include "kickoff.h"
#include "notices.h"
#include "board.h"
#include "botnames.h"
#include "stream.h"
#include "match_length.h"
#include "coop.h"
#include "report.h"
#include "next_match.h"
#include "uobj.h"
#include "gamemenu.h"
#include "quick_chat.h"
#include "quick_words.h"
#include "titlefx.h"
#include "binds.h"
#include "json.h"
#include "loadout_code.h"
#include "local-portrait.h"
#include "keys.h"
#include "caster.h"
#include "ingame.h"
#include "pads_plan.h"
#include "preset.h"
#include "protocol.h"
#include "scene.h"
#include "still_rule.h"
#include "stage.h"
#include "depth.h"
#include "util.h"
#include "freeze.h"

using namespace rlcc;

static int failed = 0, passed = 0;
#define CHECK(cond)                                                              \
	do {                                                                         \
		if (cond) passed++;                                                      \
		else {                                                                   \
			failed++;                                                            \
			std::printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond);          \
		}                                                                        \
	} while (0)

// fixed setups; their codes were checked against an independent decoder of the same format
static LoadoutCode sampleSame() {
	LoadoutCode c;
	c.blue.items[0] = {23, 0};     // Octane
	c.blue.items[1] = {1924, 0};   // a decal
	c.blue.items[2] = {376, 12};   // wheels, Titanium White
	c.blue.items[3] = {32, 0};     // boost
	c.blue.items[7] = {266, 0};    // paint finish
	c.blue.items[12] = {541, 0};   // accent finish
	return c;
}
static LoadoutCode sampleTeams() {
	LoadoutCode c = sampleSame();
	c.blue.hasColors = true;
	c.blue.primary = {0x24, 0x63, 0xc9};
	c.blue.accent = {229, 180, 83};
	CodeTeam o = c.blue;
	o.items[3] = {4773, 10};
	o.primary = {0xe8, 0x76, 0x1e};
	o.wheelTeam = 5;
	c.orange = o;
	return c;
}

// the codes of the samples: the same bytes another, independent encoder of this format writes for them
static const char* kSameCode = "hAU1DVwACIQHBF5AZoAAOAoBWIcAAA==";
static const char* kTeamsCode = "hA3CDFwACIQHBF5AZoAAOAoBWIeAJGPJ5bRTgIELAIHwgMALyIxSicpRCMA6BES38yinnSoA";

static void testCode() {
	std::vector<uint8_t> bytes = {0, 1, 2, 250, 251, 255, 7};
	for (size_t n = 0; n <= bytes.size(); n++) {
		std::vector<uint8_t> b(bytes.begin(), bytes.begin() + static_cast<long>(n));
		auto back = base64Decode(base64Encode(b));
		CHECK(back && *back == b);
	}
	CHECK(base64Encode({'M', 'a', 'n'}) == "TWFu");

	for (const LoadoutCode& c : {sampleSame(), sampleTeams()}) {
		std::string code = encodeLoadout(c);
		CHECK(!code.empty());
		auto d = decodeLoadout(code);
		CHECK(d.has_value());
		if (!d) continue;
		CHECK(d->version == kCodeVersion);
		CHECK(d->blue == c.blue);
		CHECK(d->orange.has_value() == c.orange.has_value());
		if (d->orange && c.orange) CHECK(*d->orange == *c.orange);
		// one changed byte: the check byte catches it
		auto raw = *base64Decode(code);
		raw[raw.size() - 1] ^= 0x10;
		CHECK(!decodeLoadout(base64Encode(raw)).has_value());
	}
	if (std::strlen(kSameCode)) CHECK(encodeLoadout(sampleSame()) == kSameCode);
	if (std::strlen(kTeamsCode)) CHECK(encodeLoadout(sampleTeams()) == kTeamsCode);

	// at most 15 items; ids up to 65535
	LoadoutCode many;
	for (int k = 0; k < 15; k++) many.blue.items[k] = {100 + k, 0};
	CHECK(!encodeLoadout(many).empty());
	many.blue.items[20] = {9, 0};
	CHECK(encodeLoadout(many).empty());
	LoadoutCode big;
	big.blue.items[2] = {65535, 18};
	auto d = decodeLoadout(encodeLoadout(big));
	CHECK(d && d->blue.items[2].id == 65535 && d->blue.items[2].paint == 18);
	CHECK(!decodeLoadout("not a code").has_value());
	CHECK(!decodeLoadout("").has_value());
}

static void testJson() {
	std::string err;
	Json j = Json::parse(u8"{\"a\":[1,2.5,-3e2,true,null],\"s\":\"R\\u00e4der \\\"x\\\"\\n\",\"o\":{}}", &err);
	CHECK(err.empty());
	CHECK(j["a"].size() == 5 && j["a"][1].asNumber() == 2.5 && j["a"][2].asInt() == -300 && j["a"][3].asBool() && j["a"][4].isNull());
	CHECK(j["s"].str() == u8"Räder \"x\"\n");
	CHECK(Json::parse(j.dump()).dump() == j.dump());
	CHECK(Json::parse("{\"a\":1,}").isNull());
	CHECK(Json::parse("\xEF\xBB\xBF{\"bom\":1}")["bom"].asInt() == 1);
	Json o = Json::object();
	o.set("z", 1);
	o.set("a", 2);
	CHECK(o.dump() == "{\"z\":1,\"a\":2}");
}

static void testPreset() {
	const char* raw = R"({"name":"  Mein   Auto  ","items":{"body":{"id":23,"paint":0},"wheels":{"id":376,"paint":12},"finish":{"id":266,"paint":5},
		"decal":{"id":500,"paint":0}},"orange":{"wheels":{"id":376,"paint":12},"boost":{"id":0},"engine":{"id":0},"decal":{"id":0}},
		"colors":{"blue":"#2463C9","accent":"nope"}})";
	Preset p = Preset::fromJson(Json::parse(raw));
	CHECK(p.name == "Mein Auto");
	CHECK(p.items.size() == 4 && p.items["finish"].paint == 0);  // finishes are not painted
	CHECK(p.orange.size() == 1 && p.orange.count("decal") && p.orange["decal"].id == 0);  // same-as-blue and own-without-blue dropped
	CHECK(p.colors.size() == 1 && p.colors["blue"] == "#2463c9");
	CHECK(Preset::fromJson(p.toJson()) == p);
	auto orangeSide = p.side(true);
	CHECK(!orangeSide.count("decal") && orangeSide.count("wheels"));

	Preset q;
	q.setItem("boost", false, PresetItem{32, 0});
	q.setItem("boost", true, PresetItem{4773, 3});
	CHECK(q.side(true)["boost"].id == 4773 && q.side(false)["boost"].id == 32);
	q.setItem("boost", true, PresetItem{32, 0});  // the same as blue: no orange change left
	CHECK(q.orange.empty());

	// the look on a team: own items stay where the preset leaves a slot free; decals that do not fit go
	CodeTeam own;
	own.items[1] = {700, 0};  // own decal, for every car
	own.items[4] = {11, 0};   // own antenna
	DecalFits fits = [](int decal, int body) { return decal == 700 || (decal == 500 && body == 23); };
	CodeTeam t = teamLook(p, false, own, 403, fits);
	CHECK(t.items[0].id == 23 && t.items[1].id == 500 && t.items[4].id == 11 && t.items[2].paint == 12);
	CHECK(t.hasColors && t.primary[0] == 0x24 && t.accent[0] == 229);
	Preset noBody = p;
	noBody.items.erase("body");
	CodeTeam t2 = teamLook(noBody, false, own, 403, fits);  // a Dominus: the Octane decal does not fit, own one stays
	CHECK(t2.items[1].id == 700);
	CodeTeam t3 = teamLook(p, true, own, 403, fits);  // orange: "your own" decal
	CHECK(t3.items[1].id == 700 && !t3.hasColors);  // orange: no orange colour and no accent, so your own colours
	CodeTeam full;
	for (int k = 0; k < 19; k++) full.items[k] = {900 + k, 0};
	CodeTeam t4 = teamLook(p, false, full, 0, nullptr);
	CHECK(t4.items.size() == 15 && t4.items[0].id == 23 && t4.items[2].id == 376);
	CHECK(!encodeLoadout(LoadoutCode{4, t4, std::nullopt}).empty());
}

static void testDecalBodies() {
	auto body = [](size_t i, int id, const char* label, const char* asset) {
		DecalBodyInput x;
		x.index = i, x.id = id, x.label = label, x.asset = asset;
		return x;
	};
	auto decal = [](size_t i, int id, const char* label, const char* asset, std::vector<int> bodies = {}) {
		DecalBodyInput x;
		x.index = i, x.id = id, x.decal = true, x.label = label, x.asset = asset, x.bodies = std::move(bodies);
		return x;
	};
	std::vector<DecalBodyInput> all = {
	    body(0, 23, "Octane", "Body_Octane"),
	    body(1, 403, "Dominus", "Body_MuscleCar"),
	    body(2, 4770, "Dominus", "Body_MuscleCar"),
	    body(3, 11336, "Dominus: Neon", "body_musclecar_neon"),
	    body(4, 402, "Takumi", "Body_Import"),
	    decal(5, 302, "Octane: Flammen", "Skin_Octane_Flames"),                // the name and the package
	    decal(6, 1047, "Takumi: Anubis", "body_import_premium_skins"),         // the name alone
	    decal(7, 7860, "Sweat Vet", "skin_musclecar_gamez"),                   // the package alone
	    decal(8, 6287, "Dominus: Green Bay Packers", "skin_musclecar_gb", {403, 4770, 11336}),  // the game says it
	    decal(9, 1684, "20XX", "skin_quantize"),                               // every car
	    decal(10, 9760, "Fire God: Multichrom", "skin_charred"),               // a colon, but no car of that name
	    decal(11, 504, "Dominus: Flammen", "Skin_MuscleCar_Flames"),
	};
	auto got = decalBodies(all);
	CHECK(got.size() == 4);
	CHECK(got[5] == std::vector<int>{23});
	CHECK(got[6] == std::vector<int>{402});
	CHECK((got[7] == std::vector<int>{403, 4770, 11336}));   // the twins that share the Dominus' decals
	CHECK((got[11] == std::vector<int>{403, 4770, 11336}));
	CHECK(!got.count(8) && !got.count(9) && !got.count(10));
}

static void testProtocol() {
	CHECK(queueName(1700000000123LL, 7) == "1700000000123-0007.json");
	CHECK(queueName(5, 1) < queueName(10, 0));
	Json c = Json::parse(R"({"v":1,"kind":"rlcareercore-command","cmd":"preview","preset":{}})");
	std::string why;
	CHECK(validCommand(c, &why));
	CHECK(!validCommand(Json::parse(R"({"v":99,"kind":"rlcareercore-command","cmd":"x"})"), &why) && why.find("newer") != std::string::npos);
	CHECK(!validCommand(Json::parse(R"({"v":1,"kind":"other","cmd":"x"})"), &why));

	fs::path dir = fs::temp_directory_path() / ("rlcc-selftest-" + std::to_string(nowMs()));
	Mailbox box(dir);
	fs::create_directories(box.inbox());
	writeTextAtomic(box.inbox() / L"0000000000002-0000.json", R"({"v":1,"kind":"rlcareercore-command","cmd":"second"})");
	writeTextAtomic(box.inbox() / L"0000000000001-0000.json", R"({"v":1,"kind":"rlcareercore-command","cmd":"first"})");
	writeTextAtomic(box.inbox() / L"0000000000003-0000.json", "{broken");
	{
		std::ofstream half(box.inbox() / L"0000000000000-0000.json.tmp");
		half << "{";
	}
	std::vector<std::string> bad;
	auto cmds = box.takeCommands(&bad);
	CHECK(cmds.size() == 2 && cmds[0]["cmd"].str() == "first" && cmds[1]["cmd"].str() == "second");
	CHECK(bad.size() == 1);
	CHECK(box.takeCommands().empty());
	// two games on one PC: a command for another process stays for it, one for ours (or for none) is taken
	box.setPid(1111);
	writeTextAtomic(box.inbox() / L"0000000000004-0000.json", R"({"v":1,"kind":"rlcareercore-command","cmd":"theirs","pid":2222})");
	writeTextAtomic(box.inbox() / L"0000000000005-0000.json", R"({"v":1,"kind":"rlcareercore-command","cmd":"ours","pid":1111})");
	{
		auto mine = box.takeCommands();
		CHECK(mine.size() == 1 && mine[0]["cmd"].str() == "ours");
		CHECK(fs::exists(box.inbox() / L"0000000000004-0000.json"));
		box.setPid(2222);
		auto theirs = box.takeCommands();
		CHECK(theirs.size() == 1 && theirs[0]["cmd"].str() == "theirs");
		// another game's command from long ago: that game is gone, it does not lie there for ever
		box.setPid(1111);
		const std::string old = std::to_string(static_cast<long long>(nowMs() - kForeignMaxMs - 1000));
		writeTextAtomic(box.inbox() / L"0000000000006-0000.json", "{\"v\":1,\"kind\":\"rlcareercore-command\",\"cmd\":\"stale\",\"pid\":3333,\"at\":" + old + "}");
		writeTextAtomic(box.inbox() / L"0000000000007-0000.json", "{\"v\":1,\"kind\":\"rlcareercore-command\",\"cmd\":\"fresh\",\"pid\":3333,\"at\":" + std::to_string(static_cast<long long>(nowMs())) + "}");
		CHECK(box.takeCommands().empty());
		CHECK(!fs::exists(box.inbox() / L"0000000000006-0000.json"));
		CHECK(fs::exists(box.inbox() / L"0000000000007-0000.json"));
		removeFile(box.inbox() / L"0000000000007-0000.json");
	}
	{  // on its own thread: the same commands in the same order, written files whole, and nothing lost at the end
		box.start();
		for (int i = 0; i < 20; i++)
			writeTextAtomic(box.inbox() / fromUtf8("00000000001" + std::to_string(10 + i) + "-0000.json"), "{\"v\":1,\"kind\":\"rlcareercore-command\",\"cmd\":\"c" + std::to_string(i) + "\"}");
		std::vector<std::string> seen;
		for (int k = 0; k < 200 && seen.size() < 20; k++) {
			for (const Json& c : box.takeCommands()) seen.push_back(c["cmd"].str());
			std::this_thread::sleep_for(std::chrono::milliseconds(10));
		}
		bool order = seen.size() == 20;
		for (size_t i = 0; order && i < seen.size(); i++) order = seen[i] == "c" + std::to_string(i);
		CHECK(order);
		for (int i = 0; i < 50; i++) CHECK(box.writeStatus(Json::parse("{\"n\":" + std::to_string(i) + "}")));
		writeTextAtomic(box.inbox() / L"0000000000200-0000.json", R"({"v":1,"kind":"rlcareercore-command","cmd":"late"})");
		std::this_thread::sleep_for(std::chrono::milliseconds(400));  // read by the thread, taken by nobody
		box.stop();
		auto text = readText(box.statusFile());
		CHECK(text && Json::parse(*text)["n"].asInt() == 49);
		auto left = box.takeCommands();
		CHECK(left.size() == 1 && left[0]["cmd"].str() == "late");
	}
	{  // empty places for controllers: looked at again soon when that is quick, seldom when it takes long
		pads::Plan p;
		CHECK(p.due(0, false, 1000));
		p.looked(0, false, 0.02, 1000);
		CHECK(!p.due(0, false, 2900) && p.due(0, false, 3000) && p.due(0, true, 1001));
		p.looked(1, false, 85, 1000);
		CHECK(!p.due(1, false, 15000) && p.due(1, false, 16000));
	}
	CHECK(box.sendEvent("saved", Json::parse(R"({"index":2})")));
	int events = 0;
	for (auto& e : fs::directory_iterator(box.outbox())) {
		Json j = Json::parse(*readText(e.path()));
		CHECK(j["kind"].str() == "rlcareercore-event" && j["event"].str() == "saved" && j["index"].asInt() == 2 && j["v"].asInt() == kProtocol);
		events++;
	}
	CHECK(events == 1);
	std::error_code ec;
	fs::remove_all(dir, ec);
}

static void testCatalog() {
	const char* raw = R"({"kind":"rlcareercore-items","build":"b1","products":[
		{"id":23,"slot":0,"label":"Octane","quality":1,"thumb":"Body_Octane_T_SF"},
		{"id":403,"slot":0,"label":"Dominus"},
		{"id":500,"slot":1,"label":"Flames","bodies":[23]},
		{"id":700,"slot":1,"label":"Stripes"},
		{"id":701,"slot":1,"label":"(Alpha Reward) Gold Stripes"},
		{"id":801,"slot":7,"label":"Matte"},
		{"id":802,"slot":12,"label":"Pearlescent"},
		{"id":999,"slot":1,"label":"Blueprint","blueprint":true},
		{"id":1000,"slot":30,"label":"A banner"}],
		"paints":[{"id":1,"label":"Crimson","hex":"#c41e2a"}]})";
	auto c = Catalog::fromJson(Json::parse(raw));
	CHECK(c->size() == 9);
	CHECK(c->list("decal").size() == 3);  // not the blueprint
	CHECK(c->list("decal")[0]->label == "Flames" && c->list("decal")[1]->label.find("Gold") != std::string::npos);  // "(Alpha Reward)" sorts under G
	CHECK(c->list("finish").size() == 2);
	CHECK(c->decalFits(500, 23) && !c->decalFits(500, 403) && c->decalFits(700, 403) && !c->decalFits(500, 0));
	CHECK(c->byId(23)->thumb == "Body_Octane_T_SF");
	CHECK(c->paints().size() == 1);
	CHECK(foldForSearch(u8"Fennec (Away) Räder ß") == "fennec away rader ss");
	CHECK(safeFileStem("Wheel_Crypt_T_SF/../x") == "Wheel_Crypt_T_SFx");
	CHECK(listOfProductSlot(12) == "finish" && listOfProductSlot(30).empty());
}

static bool approx(float a, float b, float eps = 1e-3f) { return std::fabs(a - b) <= eps; }

static void testStage() {
	using namespace stage;
	// angles and limits
	CHECK(approx(wrapDeg(-30.f), 330.f) && approx(wrapDeg(725.f), 5.f) && wrapDeg(360.f) == 0.f);
	CHECK(toUnrealAngle(90.f) == 16384 && toUnrealAngle(-90.f) == -16384 && toUnrealAngle(180.f) == -32768 && toUnrealAngle(450.f) == 16384);
	CHECK(clampElevation(-5.f) == kMinElevation && clampElevation(90.f) == kMaxElevation && clampElevation(12.f) == 12.f);
	CHECK(clampZoom(0.1f) == kMinZoom && clampZoom(9.f) == kMaxZoom && clampZoom(1.f) == 1.f);

	// the hitbox: the game's full size is halved, a half size stays, nothing known = an Octane
	V3 oct = hitboxHalf({118.f, 84.2f, 36.2f});
	CHECK(approx(oct.x, 59.f, 0.01f) && approx(oct.y, 42.1f, 0.01f) && approx(oct.z, 18.1f, 0.01f));
	CHECK(approx(hitboxHalf({64.4f, 42.f, 14.7f}).x, 64.4f));
	CHECK(approx(hitboxHalf({0.f, 0.f, 0.f}).x, 59.f));
	// the platform holds the turning box with room to spare; a bigger car gets a bigger one
	float r = platformRadius(oct);
	CHECK(r > std::hypot(oct.x, oct.y + 2.f) * 1.1f && r < 140.f);
	CHECK(platformRadius({65.f, 44.f, 18.f}) > r);
	const auto& rr = platformRadii();
	CHECK(std::is_sorted(rr.begin(), rr.end()) && rr.back() == kGlowOuter);
	for (float want : {kRimInner, 1.f, 0.715f, 0.725f, 0.93f})
		CHECK(std::find(rr.begin(), rr.end(), want) != rr.end());

	// framing: no panel = the middle; a panel from 56 % on: the middle of the 44 % left of it
	CHECK(approx(freeCenterNdc(1.f), 0.f));
	CHECK(approx(freeCenterNdc(0.44f), -0.56f));
	const float T = std::tan(27.5f * kPi / 180.f);
	float sh = framingShift(freeCenterNdc(0.44f), T);
	CHECK(sh > 0.f);                                // turned right: the car moves left
	CHECK(approx(std::tan(-sh) / T, -0.56f));        // and lands where it should (pinhole)
	// whatever the game's FOV rule is, the measured spot leads to it (here an ultrawide's wider view)
	float est = T;
	for (int i = 0; i < 80; i++) {
		float s2 = framingShift(-0.56f, est);
		est = updateTanHalf(est, s2, std::tan(-s2) / 0.75f);
	}
	CHECK(approx(est, 0.75f, 0.01f));
	CHECK(updateTanHalf(0.5f, 0.f, -0.5f) == 0.5f && updateTanHalf(0.5f, 0.3f, 0.4f) == 0.5f && updateTanHalf(0.5f, 0.3f, -9.f) == 0.5f);

	// distance: the platform takes kFill of the free width; zoom and less room move the camera
	float d = stageDistance(95.f, 60.f, T, 9.f / 16.f, 0.44f, 1.f);
	CHECK(approx(95.f / (d * T), kFill * 0.44f, 0.005f));
	CHECK(stageDistance(95.f, 60.f, T, 9.f / 16.f, 0.44f, 1.5f) > d && stageDistance(95.f, 60.f, T, 9.f / 16.f, 0.44f, 0.6f) < d);
	CHECK(stageDistance(95.f, 60.f, T, 9.f / 16.f, 0.30f, 1.f) > d);
	CHECK(stageDistance(95.f, 60.f, T, 10.f / 16.f, 0.42f, 1.f) > 0.f);  // 16:10
	float ultra = stageDistance(95.f, 60.f, T, 1440.f / 3440.f, 0.53f, 1.f);  // 21:9: the height decides
	CHECK(ultra * T * (1440.f / 3440.f) * 0.62f >= 60.f * 0.5f + 95.f * 0.3f - 0.01f);
	CHECK(95.f / (ultra * T) <= kFill * 0.53f + 1e-4f);

	// the camera: from the middle of the pitch, above the car, looking at it
	V3 t{0.f, -2300.f, 25.f};
	V3 eye = orbitPoint(t, 90.f, 9.f, 500.f);
	CHECK(approx(eye.x, 0.f, 0.01f) && approx(eye.y, -2300.f + 500.f * std::cos(9.f * kPi / 180.f), 0.05f) && eye.z > t.z);
	float pitch = 0, yaw = 0;
	lookAt(eye, t, &pitch, &yaw);
	CHECK(approx(pitch, -9.f, 0.01f) && approx(wrapDeg(yaw), 270.f, 0.01f));
	V2 tv = turn({10.f, 0.f}, 90.f);
	CHECK(approx(tv.x, 0.f) && approx(tv.y, 10.f));

	// the car's shape: wheels standing on the floor, the body inside the hitbox and never down to the floor
	auto wheels = defaultWheels({13.9f, 0.f, 20.8f}, oct);
	CHECK(wheels.size() == 4 && approx(wheels[0].x, 51.1f, 0.5f) && approx(wheels[2].x, -33.3f, 0.5f));
	auto box = carShape({0.f, 0.f, 17.f}, 0.f, {13.9f, 0.f, 20.8f}, oct, wheels, 0.f);
	CHECK(box.size() == 4 * 12 + 3 * 8);
	std::vector<int> parts;
	carShape({0.f, 0.f, 17.f}, 0.f, {13.9f, 0.f, 20.8f}, oct, wheels, 0.f, &parts);
	CHECK(parts == std::vector<int>({12, 12, 12, 12, 24}));
	float x0 = 1e9f, x1 = -1e9f, z0 = 1e9f, z1 = -1e9f, y1 = -1e9f;
	for (auto& c : box) x0 = std::min(x0, c.x), x1 = std::max(x1, c.x), z0 = std::min(z0, c.z), z1 = std::max(z1, c.z), y1 = std::max(y1, c.y);
	CHECK(approx(z0, 0.f, 0.01f) && approx(z1, 17.f + 20.8f + 18.1f, 0.01f));  // the wheels touch the floor
	CHECK(x1 < 13.9f + 59.f * 1.04f && x0 > 13.9f - 59.f * 1.04f - 4.f && y1 < 42.1f + 0.01f);  // about the hitbox
	for (auto& c : box)                                                                         // near the floor: only the tyres
		if (c.z < 8.f) CHECK(c.x < 51.1f + 12.6f && c.x > -33.3f - 15.1f);
	auto turned = carShape({0.f, 0.f, 17.f}, 90.f, {13.9f, 0.f, 20.8f}, oct, wheels, 0.f);
	float ty = -1e9f;
	for (auto& c : turned) ty = std::max(ty, c.y);
	CHECK(ty > 60.f && ty < 13.9f + 59.f * 1.04f);  // turned right: the nose points to +y

	// the car's outline on screen, and what is outside it
	auto hull = convexHull({{0, 0}, {10, 0}, {10, 10}, {0, 10}, {5, 5}, {2, 8}});
	CHECK(hull.size() == 4);
	CHECK(approx(hullDistance(hull, {5, 5}), -5.f) && approx(hullDistance(hull, {15, 5}), 5.f) && approx(hullDistance(hull, {13, 14}), 5.f));
	auto poly = [](std::initializer_list<V2> pts) {
		Poly p;
		for (V2 q : pts) {
			CV v;
			v.p = q;
			v.c[3] = 1.f;
			p.push_back(v);
		}
		return p;
	};
	float total = 0;
	for (auto& piece : outsideHull(poly({{-10, -10}, {30, -10}, {30, 30}, {-10, 30}}), hull)) total += polyArea(piece);
	CHECK(approx(total, 1600.f - 100.f, 0.05f));  // the car's square cut out of a bigger one, nothing lost or doubled
	CHECK(outsideHull(poly({{2, 2}, {8, 2}, {5, 8}}), hull).empty());  // behind the car: hidden
	{  // two parts (a wheel, the body): what lies between them stays
		std::vector<std::vector<V2>> parts{hull, convexHull({{20, 0}, {30, 0}, {30, 10}, {20, 10}})};
		float sum = 0;
		for (auto& piece : outsideHulls(poly({{0, 0}, {30, 0}, {30, 10}, {0, 10}}), parts)) sum += polyArea(piece);
		CHECK(approx(sum, 100.f, 0.01f));  // 300 minus the two 10 x 10 parts
		CHECK(outsideHulls(poly({{50, 50}, {60, 50}, {55, 60}}), parts).size() == 1);
	}
	auto far = outsideHull(poly({{50, 50}, {60, 50}, {55, 60}}), hull);
	CHECK(far.size() == 1 && approx(polyArea(far[0]), 50.f));
	total = 0;
	for (auto& piece : outsideHull(poly({{5, 2}, {15, 2}, {15, 8}, {5, 8}}), hull)) total += polyArea(piece);
	CHECK(approx(total, 30.f, 0.01f));  // half of it in front of the car's edge
	// colours run on along a cut
	Poly band = poly({{0, 0}, {10, 0}, {10, 1}, {0, 1}});
	band[1].c[0] = band[2].c[0] = 1.f;
	Poly right = clipHalfPlane(band, {5, -1}, {5, 5}, false);  // keeps x >= 5
	CHECK(right.size() == 4 && approx(polyArea(right), 5.f));
	bool half = false;
	for (auto& v : right)
		if (approx(v.p.x, 5.f)) half = approx(v.c[0], 0.5f);
	CHECK(half);

	// the dim: clear in the middle, full strength outside, soft between
	CHECK(vignetteAlpha(0.f, 0.5f) == 0.f && approx(vignetteAlpha(1.f, 0.5f), 0.5f) && vignetteAlpha(0.5f, 0.5f) > 0.f && vignetteAlpha(0.5f, 0.5f) < 0.5f);
	CHECK(vignetteAlpha(2.f, 0.5f) == vignetteAlpha(1.f, 0.5f) && vignetteAlpha(1.f, 3.f) == 1.f);
}

// what stands in front of the platform: the floor's plane, the game's depth numbers found among other things
static void testDepth() {
	using namespace depth;
	const Point three[3] = {{100, 700, .001f}, {1500, 720, .0011f}, {800, 1000, .004f}};
	const Floor fl = floorOf(three, 150.f);
	CHECK(fl.ok);
	for (const Point& p : three) CHECK(std::fabs(invAt(fl, p.x, p.y) - p.inv) < 1e-6f);
	const Point line[3] = {{0, 0, .001f}, {100, 100, .002f}, {200, 200, .003f}};
	CHECK(!floorOf(line, 150.f).ok);
	CHECK(!floorOf(three, 0.f).ok);
	// Rocket League's own: 0.999 - 9.99 / distance
	auto deep = [](float inv) { return .999f - 9.99f * inv; };
	auto at = [&](float inv, float high) { return deep(inv / (1.f - high / 150.f)); };  // the same ray meets something `high` above the floor
	std::vector<Sample> flat, grass, none;
	for (int i = 0; i < 400; i++) {
		const float inv = .0009f + .000012f * i;
		flat.push_back({inv, at(inv, i % 5 == 0 ? 20.f + i % 60 : 0.f)});  // every fifth: the car
		grass.push_back({inv, at(inv, i % 7 == 0 ? 30.f : (i * 37 % 100) / 100.f * 6.f)});
		none.push_back({inv, 1.f});
	}
	const Scale s = fit(flat, 150.f);
	CHECK(s.ok && std::fabs(s.zFar - .999f) < 1e-4f && std::fabs(s.zNear + 9.99f) < .05f && s.share > .75f);
	CHECK(std::fabs(heightOf(s, at(.003f, 12.f), .003f, 150.f) - 12.f) < .3f);
	CHECK(heightOf(s, 1.f, .003f, 150.f) < 0.f);  // the sky
	const Scale g = fit(grass, 150.f);  // blades everywhere: still the same numbers
	CHECK(!g.ok || (g.zFar == .999f && g.zNear == -9.99f));
	CHECK(!fit(none, 150.f).ok);  // an emptied buffer
	CHECK(!fit({}, 150.f).ok);
}

static void testForfeit() {
	using namespace forfeit;
	// the command as the core sends it
	std::string err;
	Json c = Json::parse(R"({"v":1,"kind":"rlcareercore-command","at":1,"cmd":"forfeit-profile","match":7,
		"teams":{"orange":{"names":["nory","Kai"],"tolerance":2,"perGoal":0.2,"timeWeight":0.5,"seed":123456789012},"blue":null}})", &err);
	CHECK(err.empty() && validCommand(c, nullptr));
	Profile p;
	std::string why;
	CHECK(parse(c, &p, &why));
	CHECK(p.match == 7 && !p.team[0].on && p.team[1].on && p.any());
	CHECK(p.team[1].names.size() == 2 && p.team[1].names[0] == "nory");
	CHECK(approx(p.team[1].tolerance, 2.f) && approx(p.team[1].perGoal, 0.2f) && approx(p.team[1].timeWeight, 0.5f) && p.team[1].seed == 123456789012ull);
	Profile cleared;
	CHECK(parse(Json::parse(R"({"cmd":"forfeit-profile","match":7,"teams":{}})"), &cleared, nullptr) && !cleared.any());
	CHECK(parse(Json::parse(R"({"cmd":"forfeit-profile","teams":{"blue":{"perGoal":5,"timeWeight":-1}}})"), &cleared, nullptr));
	CHECK(cleared.team[0].on && cleared.team[0].perGoal == 1.f && cleared.team[0].timeWeight == 0.f && cleared.match == -1);
	CHECK(!parse(Json::parse(R"({"cmd":"forfeit-profile"})"), &cleared, &why) && !why.empty());
	CHECK(!parse(Json::parse(R"({"cmd":"forfeit-profile","teams":{"orange":"yes"}})"), &cleared, nullptr));
	// the user may give up: "you" with the names (the user first), no dice for blue
	Profile you;
	CHECK(parse(Json::parse(R"({"cmd":"forfeit-profile","match":9,"teams":{"orange":null},"you":{"names":["Me","Mate"]}})"), &you, nullptr));
	CHECK(you.you && you.any() && !you.team[0].on && you.youNames.size() == 2 && you.youNames[0] == "Me");
	CHECK(chance(5, you.team[0], 1.f) == 0.f);
	CHECK(youLine(1, true) == "Du gibst auf" && youLine(2, false) == "Your team forfeits" && !offerLine(true).empty());
	CHECK(!p.you);  // no "you": the user can not give up

	// how much of the match is played
	CHECK(approx(elapsedFraction(150.f, 150.f, false), 0.5f) && elapsedFraction(300.f, 0.f, true) == 1.f && elapsedFraction(0.f, 0.f, false) == 0.f);
	// the chance: from `tolerance` goals behind, more per goal and later
	const Team& o = p.team[1];
	CHECK(chance(0, o, 1.f) == 0.f && chance(-2, o, 1.f) == 0.f);   // not behind
	CHECK(chance(1, o, 1.f) == 0.f);                                 // (1 - 2 + 1) = 0: not yet
	CHECK(approx(chance(2, o, 0.f), 0.2f) && approx(chance(2, o, 0.5f), 0.25f) && approx(chance(3, o, 1.f), 0.6f));
	CHECK(chance(9, o, 1.f) == kMaxChance);                          // never certain
	CHECK(chance(5, p.team[0], 1.f) == 0.f);                         // no profile: never
	// the dice: the same for the same seed and roll, in [0, 1), about even
	CHECK(roll(42, 0) == roll(42, 0) && roll(42, 0) != roll(42, 1) && roll(42, 0) != roll(43, 0));
	double sum = 0, lo = 1, hi = 0;
	for (int i = 0; i < 20000; i++) {
		double r = roll(o.seed, i);
		sum += r, lo = std::min(lo, r), hi = std::max(hi, r);
	}
	CHECK(lo >= 0.0 && hi < 1.0 && std::fabs(sum / 20000 - 0.5) < 0.01);
	int under = 0;  // a chance of 0.25 comes up about a quarter of the time
	for (int i = 0; i < 20000; i++) under += roll(99, i) < 0.25 ? 1 : 0;
	CHECK(std::abs(under - 5000) < 300);
	// the notice's words
	Team one;
	one.names = {"nory"};
	CHECK(giveUpLine(one, 1, true) == "nory gibt auf" && giveUpLine(one, 1, false) == "nory forfeits");
	CHECK(giveUpLine(o, 1, true) == "Team Orange gibt auf" && giveUpLine(o, 0, false) == "Team Blue forfeits");
	CHECK(voteLine(1, 1, 2, true) == "Team Orange: Aufgabe 1/2" && voteLine(0, 2, 3, false) == "Team Blue: forfeit 2/3");
}

static void testKickoff() {
	using namespace kickoff;
	std::string err, why;
	Json c = Json::parse(R"({"v":1,"kind":"rlcareercore-command","at":1,"cmd":"hold-kickoff","match":12,"on":true,"release":"focus+input","timeout":300})", &err);
	CHECK(err.empty() && validCommand(c, nullptr));
	Hold h;
	CHECK(parse(c, &h, &why) && why.empty());
	CHECK(h.on && h.match == 12 && h.release == "focus+input" && h.timeoutS == 300 && h.lang == -1);
	CHECK(parse(Json::parse(R"({"cmd":"hold-kickoff","match":12,"on":false})"), &h, &why) && !h.on && h.match == 12);
	CHECK(!parse(Json::parse(R"({"cmd":"hold-kickoff","match":12})"), &h, &why) && !why.empty());  // on is required
	why.clear();
	CHECK(parse(Json::parse(R"({"cmd":"hold-kickoff","on":true,"timeout":1,"release":"input","lang":"en"})"), &h, &why));
	CHECK(h.timeoutS == kMinTimeoutS && h.release == "focus+input" && !why.empty() && h.lang == 0 && h.match == -1);
	CHECK(parse(Json::parse(R"({"cmd":"hold-kickoff","on":true,"timeout":99999,"lang":"de"})"), &h, &why) && h.timeoutS == kMaxTimeoutS && h.lang == 1);
	CHECK(parse(Json::parse(R"({"cmd":"hold-kickoff","on":true})"), &h, &why) && h.timeoutS == kDefaultTimeoutS);
	// the words (German with "ss", never the sharp s)
	CHECK(readyLine(true) == "Bereit? Drück eine Taste" && readyLine(false) == "Ready? Press any button");
	CHECK(startsInLine(272, true) == "Startet von selbst in 4:32" && startsInLine(5, false) == "Starts by itself in 0:05");
	CHECK(startsInLine(-3, false) == "Starts by itself in 0:00");
	// when a press counts
	{
		// the bots: a press waits until every started bot is ready, at least the grace, at most kBotWaitMs
		BotWait b;
		b.reset(100000);
		CHECK(!b.pending() && b.started() == 0);
		CHECK(!b.start(7, 100000 - kBotStaleMs - 1));  // from before the hold: another match
		CHECK(b.start(7, 101000) && !b.start(7, 101200));
		CHECK(b.start(8, 101100) && b.started() == 2 && b.pending());
		CHECK(!releaseAfterPress(b, 100000, 0, 110000));                 // no press yet
		CHECK(!releaseAfterPress(b, 100000, 102000, 103000));            // pressed, bots loading
		CHECK(b.ready(7, 104000) && !b.ready(7, 104100) && b.pending());
		CHECK(b.ready(8, 105000) && !b.pending() && b.readyCount() == 2);
		CHECK(releaseAfterPress(b, 100000, 102000, 105100));             // all ready: go
		BotWait none;
		none.reset(100000);
		CHECK(!releaseAfterPress(none, 100000, 100200, 100500));         // no relay yet: the grace first
		CHECK(releaseAfterPress(none, 100000, 100200, 100000 + kBotGraceMs));  // Psyonix bots: nothing to wait for
		BotWait stuck;
		stuck.reset(100000);
		stuck.start(9, 100500);
		CHECK(!releaseAfterPress(stuck, 100000, 102000, 102000 + kBotWaitMs - 1));
		CHECK(releaseAfterPress(stuck, 100000, 102000, 102000 + kBotWaitMs));  // never longer than that
		BotWait late;
		late.reset(100000);
		CHECK(late.ready(4, 103000) && late.started() == 1 && !late.pending());  // a ready without its start counts
		CHECK(botsLine(1, 3, false) == "Bots loading \xe2\x80\xa6 1/3");
		CHECK(botsLine(2, 2, true) == "Bots laden \xe2\x80\xa6 2/2");
		// a 1-minute game is a 5-minute one with its clock set to 1:00: at its first kickoff it has not been played
		CHECK(playedSeconds(false, 0.f, 300.f, 60.f, 60) == 0.f);
		CHECK(playedSeconds(false, 0.f, 300.f, 45.f, 60) == 15.f);
		CHECK(playedSeconds(false, 0.f, 300.f, 300.f, 60) == 0.f);   // the clock not set yet
		CHECK(playedSeconds(false, 0.f, 300.f, 60.f, 0) == 240.f);   // the game's own 5 minutes, 4 played
		CHECK(playedSeconds(false, 0.f, 300.f, 290.f, 600) == 10.f); // a longer want is not a short clock
		CHECK(playedSeconds(true, 33.f, 300.f, 0.f, 60) == 33.f);    // unlimited time: the game's own count
	}
	PressWatch w;
	std::vector<bool> none(8, false), alt = none, key = none, both = none;
	alt[0] = true;
	key[3] = true;
	both[0] = both[3] = true;
	CHECK(!w.update(false, 0, key));      // not in front: nothing counts
	CHECK(!w.update(true, 100, alt));     // Alt+Tab brought it in front, Alt still held
	CHECK(!w.update(true, 200, both));    // a press in the first 0.3 s: the click or the switch
	CHECK(!w.settled(399) && w.settled(400));
	CHECK(!w.update(true, 450, both));    // held from before: no new press
	CHECK(!w.update(true, 500, none));
	CHECK(w.update(true, 550, key));      // down now: ready
	CHECK(!w.update(true, 600, key));     // still held: once
	CHECK(!w.update(false, 700, none) && !w.settled(700));
	CHECK(!w.update(true, 800, none) && !w.update(true, 900, key));  // back in front: settles again first
	CHECK(!w.update(true, 1150, none) && w.update(true, 1200, key));
	w.reset();
	CHECK(!w.update(true, 5000, key) && !w.update(true, 5400, key));  // first frame only reads
}

static void testBotNames() {
	using namespace botnames;
	const std::vector<std::pair<std::string,std::string>> clan = {{"slipz","[AGG] slipz"}};
	CHECK(chatSender("[AGG] slipz", clan, false) == "slipz");
	CHECK(chatSender("[TEAM] [AGG] slipz", clan, false) == "[TEAM] slipz");
	CHECK(chatSender("[TEAM] slipz", clan, true) == "[TEAM] [AGG] slipz");
	CHECK(chatSender("[AGG] slipz", clan, true) == "[AGG] slipz");
	CHECK(chatSender("[ABC] other", clan, false) == "[ABC] other");
	// the lines with the MMR: found by the name in the game, only sound ones taken
	const auto lines = boardNames(Json::parse("{\"list\":[{\"name\":\"slipz\",\"shown\":\"[1650] [GG] slipz\"},"
	                                          "{\"name\":\"K\xC3\xA9rian\",\"shown\":\"[2103] K\xC3\xA9rian\"},"
	                                          "{\"name\":\"other\",\"shown\":\"[1] somebody\"},{\"name\":\"x\",\"shown\":\"x\"},{\"name\":\"\",\"shown\":\"[1] \"}]}"));
	CHECK(lines.size() == 2);
	CHECK(boardName(lines, "slipz") && boardName(lines, "slipz")->shown == "[1650] [GG] slipz");
	CHECK(boardName(lines, "Kerian") == &lines[1]);  // as the game has it: plain letters
	CHECK(!boardName(lines, "[1650] [GG] slipz") && !boardName(lines, "") && !boardName(lines, "nobody"));
	CHECK(boardNames(Json::parse("{\"list\":[]}")).empty() && boardNames(Json::parse("{}")).empty());
	// the user's row carries the clan tag in the game, the list has the name without it
	const std::vector<std::pair<std::string, std::string>> clans = {{"slipz", "[GG] slipz"}, {"Zen", "[XX] Zen"}};
	CHECK(boardName(lines, "[GG] slipz", clans) == &lines[0] && boardName(lines, "slipz", clans) == &lines[0]);
	CHECK(!boardName(lines, "[GG] slipz", {}) && !boardName(lines, "[XX] Zen", clans) && !boardName(lines, "", clans));
	// the settings of RL Career Hub's plugin in BakkesMod's config
	const auto cfg = settingNames("cl_x \"1\" //a\r\nrlcareer_photos \"1\" //Career players' photos\nrlcareer_match_args \"?a b\"\nxrlcareer_no \"1\"\nrlcareer_broken\n", "rlcareer_");
	CHECK(cfg.size() == 2 && cfg[0] == "rlcareer_photos" && cfg[1] == "rlcareer_match_args");
	CHECK(settingNames("", "rlcareer_").empty());
	// accents to ASCII, other characters out, spaces tidied
	CHECK(plain("K\xC3\xA9rian") == "Kerian");
	CHECK(plain("Stra\xC3\x9F" "e") == "Strasse");
	CHECK(plain("\xC5\x81ukasz \xC5\xBB") == "Lukasz Z");
	CHECK(plain("  a\xE2\x98\x85  b ") == "a b");
	CHECK(plain("\xE6\x97\xA5\xE6\x9C\xAC").empty());
	CHECK(plain("snuckon") == "snuckon");
	// how the game shows "Kérian" set byte by byte: U+FFC3 U+FFA9
	CHECK(asGameReads("K\xC3\xA9rian") == "K\xEF\xBF\x83\xEF\xBE\xA9rian");
	CHECK(asGameReads("abc") == "abc");

	const std::vector<std::string> mine = {"Hyderr", "Gramma"};
	const std::vector<std::string> theirs = {"snuckon", "K\xC3\xA9rian", "Thyyder"};
	// the test match: mates and opponents mixed up, a broken name, one bot with Rocket League's own name
	std::vector<Bot> bots = {{0, "snuckon"}, {0, "Gramma"}, {1, "Hyderr"}, {1, asGameReads("K\xC3\xA9rian")}, {1, "Slider"}};
	std::vector<Rename> r = plan(bots, 0, mine, theirs);
	std::vector<std::string> now;
	for (const Bot& b : bots) now.push_back(b.name);
	bool clash = false;
	for (const Rename& x : r) {
		now[x.bot] = x.name;
		for (size_t i = 0; i < now.size(); i++)
			for (size_t k = i + 1; k < now.size(); k++)
				if (now[i] == now[k]) clash = true;
	}
	CHECK(!clash);  // never two bots with one name, not even for a moment
	CHECK(now[0] == "Hyderr" && now[1] == "Gramma");
	CHECK(now[3] == "Kerian");
	CHECK((now[2] == "snuckon" && now[4] == "Thyyder") || (now[2] == "Thyyder" && now[4] == "snuckon"));
	// right already: nothing to do
	std::vector<Bot> fine = {{0, "Hyderr"}, {0, "Gramma"}, {1, "snuckon"}, {1, "Kerian"}, {1, "Thyyder"}};
	CHECK(plan(fine, 0, mine, theirs).empty());
	// the user on orange: the sides turn
	std::vector<Bot> flip = {{1, "Hyderr"}, {1, "Gramma"}, {0, "snuckon"}, {0, "Kerian"}, {0, "Thyyder"}};
	CHECK(plan(flip, 1, mine, theirs).empty());
	// a straight swap between two bots goes over a passing name
	std::vector<Bot> ring = {{0, "snuckon"}, {1, "Hyderr"}};
	std::vector<Rename> rr = plan(ring, 0, {"Hyderr"}, {"snuckon"});
	std::vector<std::string> rn = {"snuckon", "Hyderr"};
	bool rclash = false;
	for (const Rename& x : rr) {
		rn[x.bot] = x.name;
		if (rn[0] == rn[1]) rclash = true;
	}
	CHECK(!rclash && rn[0] == "Hyderr" && rn[1] == "snuckon" && rr.size() == 3);
	// more bots than names: the rest keep theirs; no team of the user: nothing
	CHECK(plan({{0, "A"}, {0, "B"}}, 0, {"Hyderr"}, {}).size() == 1);
	CHECK(plan(bots, -1, mine, theirs).empty());
}

static void testMatchLength() {
	using namespace matchlen;
	Want w = parse(Json::parse(R"({"cmd":"match-length","seconds":120,"match":614})"));
	CHECK(w.seconds == 120 && w.match == 614);
	CHECK(parse(Json::parse(R"({"seconds":0})")).seconds == 0);
	CHECK(parse(Json::parse(R"({"seconds":10})")).seconds == 0);    // too short: off
	CHECK(parse(Json::parse(R"({"seconds":300})")).seconds == 0);   // 5 minutes is the game's own
	CHECK(parse(Json::parse("[1]")).seconds == 0);
	// only at the start of a game
	CHECK(shouldApply(120, 300, 300, false, false));
	CHECK(shouldApply(60, 296, 300, false, false));        // the countdown has begun: still the start
	CHECK(!shouldApply(120, 250, 300, false, false));      // under way
	CHECK(!shouldApply(120, 120, 300, false, false));      // set already
	CHECK(!shouldApply(120, 300, 300, true, false));       // overtime
	CHECK(!shouldApply(120, 300, 300, false, true));       // over
	CHECK(!shouldApply(0, 300, 300, false, false));        // off
}

static void testStream() {
	using namespace stream;
	std::string err, why;
	Json c = Json::parse(R"({"cmd":"stream","on":true,"title":"Ranked mit Chat","viewers":1234,"lines":[{"id":1,"name":"zenFan","text":"LETS GO","kind":"goalFor"},{"id":2,"name":"","text":"x folgt jetzt","kind":"follow"},{"id":3,"name":"a","text":"","kind":"chat"}],"overlay":{"position":"middle-right","size":"large","viewers":false,"chat":true,"lines":40,"seconds":2,"where":"matches"}})", &err);
	CHECK(err.empty());
	Profile p;
	CHECK(parse(c, &p, &why) && why.empty());
	CHECK(p.on && p.title == "Ranked mit Chat" && p.viewers == 1234);
	CHECK(p.lines.size() == 2 && p.lines[0].id == 1 && p.lines[0].name == "zenFan" && p.lines[1].kind == "follow");  // an empty line is dropped
	CHECK(p.pos == notices::Pos::MiddleRight && p.scale == 1.2f && !p.showViewers && p.showChat);
	CHECK(p.maxLines == 10 && p.lineSeconds == 5 && p.where == Where::Matches);  // held inside their limits
	CHECK(parse(Json::parse(R"({"cmd":"stream","on":false,"title":"x"})"), &p, &why) && !p.on && p.title.empty());
	CHECK(!parse(Json::parse("[1]"), &p, &why));
	why.clear();
	CHECK(parse(Json::parse(R"({"on":true,"overlay":{"position":"nowhere"}})"), &p, &why) && p.on && p.pos == notices::Pos::TopLeft && !why.empty());
	// moved from its spot: held inside the limits, never off the screen
	CHECK(parse(Json::parse(R"({"on":true,"overlay":{"position":"bottom-left","x":10,"y":-20}})"), &p, &why) && p.dx == 10 && p.dy == -20);
	{
		const notices::Spot from = notices::place(p.pos, 1920.f, 1080.f, 400.f, 200.f);
		const notices::Spot to = place(p, 1920.f, 1080.f, 400.f, 200.f);
		CHECK(to.x == from.x + 192.f && to.y == from.y - 216.f);
		p.dx = -50;
		p.dy = 50;
		const notices::Spot edge = place(p, 1920.f, 1080.f, 400.f, 200.f);
		CHECK(edge.x == 0.f && edge.y == 880.f);
	}
	CHECK(parse(Json::parse(R"({"on":true,"overlay":{"x":900,"y":-900}})"), &p, &why) && p.dx == 50 && p.dy == -50);
	CHECK(parse(Json::parse(R"({"on":true,"overlay":{"position":"top-right"}})"), &p, &why) && p.dx == 0 && p.dy == 0);
	// texts and colours
	CHECK(viewersText(950, true) == "950" && viewersText(1234, true) == "1'234" && viewersText(1234, false) == "1,234");
	CHECK(viewersText(12345, false) == "12.3K" && viewersText(10000, false) == "10K" && viewersText(2500000, false) == "2.5M" && viewersText(-5, false) == "0");
	CHECK(nameColor("ikwy") == nameColor("ikwy"));
	CHECK(scaleOf("small") == 0.85f && scaleOf("medium") == 1.f && scaleOf("?") == 1.f);
	CHECK(lineAlpha(0, 10) == 1.f && lineAlpha(9000, 10) > 0.f && lineAlpha(9000, 10) < 1.f && lineAlpha(10000, 10) == 0.f && lineAlpha(-1, 10) == 1.f);
	CHECK(cut("abc", 5) == "abc" && cut("abcdef", 3) == "abc\xE2\x80\xA6" && cut("a\xC3\xA4" "b", 2) == "a\xE2\x80\xA6");  // never inside the ä
	// the score event
	Score sc;
	sc.my = 2;
	sc.their = 1;
	sc.ot = true;
	Json e = scoreEvent(sc, true);
	CHECK(e["my"].asInt() == 2 && e["their"].asInt() == 1 && e["ot"].asBool() && e["start"].asBool() && !e.has("ended") && !e.has("guest"));
	sc.guest = true;
	CHECK(scoreEvent(sc, true)["guest"].asBool());
	sc.guest = false;
	// where it shows: the hub's matches (a co-op match joined as a friend counts as one), free play and training unless only matches
	CHECK(shows(Where::All, true, false) && shows(Where::Matches, true, false));
	CHECK(shows(Where::All, false, true) && !shows(Where::Matches, false, true));
	CHECK(!shows(Where::All, false, false) && !shows(Where::Matches, false, false));  // another online match, the menu
	Score other = sc;
	other.ended = true;
	CHECK(other != sc && sc == sc);
}

static void testBoard() {
	using namespace board;
	// the command: design, teams, series, competition
	std::string err, why;
	Json c = Json::parse(R"({"cmd":"board","design":"pro","match":614,"blue":{"name":"Team Vitality","tag":"VIT","color":"#fae100","color2":"#101010","logo":"TeamVitality.png"},"orange":{"name":"Karmine Corp","color":"#0af","logo":"../evil.png"},"series":{"game":3,"bestOf":5,"blue":2,"orange":0},"event":"Open 3","round":"Gruppenphase"})", &err);
	CHECK(err.empty());
	Profile p;
	CHECK(parse(c, &p, &why) && why.empty());
	CHECK(p.on && p.design == Design::Pro && p.match == 614);
	CHECK(p.team[0].name == "Team Vitality" && p.team[0].tag == "VIT" && p.team[0].hasColor && p.team[0].color == 0xFAE100u && p.team[0].color2 == 0x101010u);
	CHECK(p.team[0].logo == "TeamVitality.png");
	CHECK(p.team[1].logo.empty());  // a path that leaves the folder is not opened
	CHECK(p.team[1].tag == "KC" && p.team[1].color == 0x00AAFFu);
	CHECK(p.game == 3 && p.bestOf == 5 && p.wins[0] == 2 && p.wins[1] == 0);
	CHECK(eventLine(p) == "OPEN 3  //  GRUPPENPHASE  //  BO5");
	// off, unknown and broken
	CHECK(parse(Json::parse(R"({"cmd":"board","design":"off"})"), &p, &why) && !p.on && p.hubLine);
	CHECK(parse(Json::parse(R"({"cmd":"board","design":"off","hubLine":false})"), &p, &why) && !p.on && !p.hubLine);
	why.clear();
	CHECK(parse(Json::parse(R"({"cmd":"board","design":"fancy"})"), &p, &why) && !p.on && !why.empty());
	CHECK(!parse(Json::parse("[1]"), &p, &why));
	// a series score that cannot be: held inside the series
	CHECK(parse(Json::parse(R"({"design":"cyber","series":{"game":9,"bestOf":3,"blue":5,"orange":-1}})"), &p, &why));
	CHECK(p.game == 3 && p.wins[0] == 1 && p.wins[1] == 0 && p.design == Design::Cyber);
	Design d;
	CHECK(fromName("minimal", &d) && d == Design::Minimal && std::string(name(Design::Cyber)) == "cyber" && !fromName("x", &d));
	// texts
	CHECK(clock(202, false) == "3:22" && clock(5, false) == "0:05" && clock(65, true) == "+1:05" && clock(-3, false) == "0:00");
	CHECK(gameLine(4, 7, false) == "GAME 4 / BO7" && gameLine(1, 3, true) == "SPIEL 1 / BO3" && gameLine(1, 1, false).empty());
	CHECK(winsNeeded(7) == 4 && winsNeeded(5) == 3 && winsNeeded(3) == 2 && winsNeeded(1) == 0);
	CHECK(upper("Gruppenphase \xC3\xA4\xC3\xB6\xC3\xBC") == "GRUPPENPHASE \xC3\x84\xC3\x96\xC3\x9C");
	CHECK(tagOf("Team Vitality", "") == "TV" && tagOf("Gentle Mates", "m8") == "M8" && tagOf("Furia", "") == "FUR" && tagOf("x", "TOOLONGTAG") == "TOOLO");
	Profile q;
	q.event = "RLCS";
	CHECK(eventLine(q) == "RLCS");
	uint32_t col = 0;
	CHECK(parseColor("#FAE100", &col) && col == 0xFAE100u && !parseColor("fae100", &col) && !parseColor("#ggg", &col));
	CHECK(textOn(0xFAE100u) == 0x111317u && textOn(0x101010u) == 0xFFFFFFu);
	{
		float fx = 0.f, fy = 0.f;
		fitAspect(200.f, 100.f, &fx, &fy);
		CHECK(fx == 1.f && fy == 0.5f);
		fitAspect(50.f, 100.f, &fx, &fy);
		CHECK(fx == 0.5f && fy == 1.f);
		fitAspect(0.f, 0.f, &fx, &fy);
		CHECK(fx == 1.f && fy == 1.f);
	}
	CHECK(shade(0x808080u, 1.f) == 0xFFFFFFu && shade(0x808080u, -1.f) == 0u && shade(0x123456u, 0.f) == 0x123456u);
	CHECK(distance(0x000000u, 0x000000u) == 0.f && distance(0xFF0000u, 0x00FF00u) > 300.f);
	// sizes: on the screen at 16:9, 21:9, 4:3; the opaque middle covers the game's own scorebug at every size
	for (Design dd : {Design::Pro, Design::Minimal, Design::Cyber})
		for (float sh : {720.f, 1080.f, 1440.f, 2160.f})
			for (float ar : {16.f / 9.f, 21.f / 9.f, 4.f / 3.f, 16.f / 10.f})
				for (int ev = 0; ev < 2; ev++) {
					const float sw = std::round(sh * ar);
					Size z = size(dd, sw, sh, ev == 1, ev == 1);
					CHECK(z.width > 0.f && z.width <= sw);
					CHECK(z.centreW >= kNativeW * sh - 1.f && z.centreW < z.width);
					CHECK(z.mainTop + z.mainH >= kNativeH * sh);
					CHECK(z.height < 0.16f * sh);
				}
	CHECK(size(Design::Off, 1920.f, 1080.f, true, true).width == 0.f);
}

static void testNotices() {
	using namespace notices;
	// the command: one of eight spots, an unknown or missing one is top centre (and said)
	std::string err, why;
	Json c = Json::parse(R"({"v":1,"kind":"rlcareercore-command","at":1,"cmd":"notices","position":"bottom-right"})", &err);
	CHECK(err.empty() && validCommand(c, nullptr));
	CHECK(parse(c, &why) == Pos::BottomRight && why.empty());
	CHECK(parse(Json::parse(R"({"cmd":"notices","position":"top-center"})"), &why) == Pos::TopCenter && why.empty());
	CHECK(parse(Json::parse(R"({"cmd":"notices","position":"middle-center"})"), &why) == kDefault && !why.empty());
	why.clear();
	CHECK(parse(Json::parse(R"({"cmd":"notices","position":3})"), &why) == Pos::TopCenter && !why.empty());
	why.clear();
	CHECK(parse(Json::parse(R"({"cmd":"notices"})"), &why) == Pos::TopCenter && !why.empty());
	CHECK(kDefault == Pos::TopCenter && std::string(name(kDefault)) == "top-center");
	const char* all[] = {"top-left", "top-center", "top-right", "middle-left", "middle-right", "bottom-left", "bottom-center", "bottom-right"};
	for (int i = 0; i < kPositions; i++) {
		Pos p = Pos::TopCenter;
		CHECK(fromName(all[i], &p) && static_cast<int>(p) == i && std::string(name(p)) == all[i]);
	}
	Pos keep = Pos::BottomLeft;
	CHECK(!fromName("center", &keep) && !fromName("", &keep) && !fromName("Top-Left", &keep) && keep == Pos::BottomLeft);
	CHECK(align(Pos::TopLeft) == -1 && align(Pos::MiddleLeft) == -1 && align(Pos::BottomLeft) == -1);
	CHECK(align(Pos::TopRight) == 1 && align(Pos::MiddleRight) == 1 && align(Pos::BottomRight) == 1);
	CHECK(align(Pos::TopCenter) == 0 && align(Pos::BottomCenter) == 0);

	// top centre: centred, just under the scoreboard, the same share of the height at 1080p, 1440p and 4K
	Spot s = place(Pos::TopCenter, 1920, 1080, 400, 120);
	CHECK(s.x == 760 && s.y == 124);
	const float heights[] = {1080.f, 1440.f, 2160.f};
	for (float h : heights) {
		const float w = h * 16.f / 9.f;
		Spot t = place(Pos::TopCenter, w, h, 400.f * h / 1080.f, 120.f * h / 1080.f);
		CHECK(t.y == std::round(h * kUnderScoreboard) && t.y / h > 0.1f && t.y / h < 0.13f);
		CHECK(std::fabs(t.x + 200.f * h / 1080.f - w * 0.5f) <= 1.f);
	}
	CHECK(place(Pos::TopCenter, 2560, 1080, 400, 120).x == 1080);  // 21:9: still the middle
	// the other spots: a little off the edges; bottom right above the boost meter
	s = place(Pos::TopLeft, 1920, 1080, 400, 120);
	CHECK(s.x == 38 && s.y == 38);
	s = place(Pos::TopRight, 1920, 1080, 400, 120);
	CHECK(s.x == 1482 && s.y == 38);
	s = place(Pos::MiddleLeft, 1920, 1080, 400, 120);
	CHECK(s.x == 38 && s.y == 480);
	s = place(Pos::MiddleRight, 1920, 1080, 400, 120);
	CHECK(s.x == 1482 && s.y == 480);
	s = place(Pos::BottomLeft, 1920, 1080, 400, 120);
	CHECK(s.x == 38 && s.y == 922);
	s = place(Pos::BottomCenter, 1920, 1080, 400, 120);
	CHECK(s.x == 760 && s.y == 922);
	s = place(Pos::BottomRight, 1920, 1080, 400, 120);
	CHECK(s.x == 1482 && s.y == 636 && s.y + 120 <= 1080 * (1.f - kAboveBoost) + 1);
	// two at once: the second under the first (above it at the bottom)
	CHECK(gap(1080) == 13);
	CHECK(place(Pos::TopCenter, 1920, 1080, 400, 120, 133).y == 257);
	CHECK(place(Pos::BottomCenter, 1920, 1080, 400, 120, 133).y == 789);
	CHECK(place(Pos::MiddleRight, 1920, 1080, 400, 120, 133).y == 613);
	// never off the screen
	s = place(Pos::TopRight, 300, 200, 400, 50);
	CHECK(s.x == 0 && s.y >= 0);
	s = place(Pos::BottomCenter, 1920, 1080, 400, 120, 5000);
	CHECK(s.y == 0);
	s = place(Pos::TopCenter, 1920, 1080, 400, 120, 5000);
	CHECK(s.y == 960);
	s = place(Pos::TopLeft, 0, 0, 0, 0);
	CHECK(s.x == 0 && s.y == 0);
}

static void testBinds() {
	using namespace binds;
	// what is on the 8 keys before the hub takes them (as in a real binds.cfg) and what the hub puts there
	Binds user = {{"XboxTypeS_DPad_Up", "default_up"},     {"XboxTypeS_DPad_Down", "default_down"}, {"XboxTypeS_DPad_Left", "default_left;"},
	              {"XboxTypeS_DPad_Right", "default_right;"}, {"One", "default_down"},                {"Two", "default_left"},
	              {"Three", "default_right"},                  {"Four", "default_up"}};
	Binds hub = {{"XboxTypeS_DPad_Up", "rlcareer_tactic up"},
	             {"XboxTypeS_DPad_Down", "rlcareer_tactic down"},
	             {"XboxTypeS_DPad_Left", "rlcareer_talk next; rlcareer_kickoff left"},
	             {"XboxTypeS_DPad_Right", "rlcareer_talk motivate; rlcareer_kickoff right;"},
	             {"One", "rlcareer_tactic up"},
	             {"Two", "rlcareer_tactic down"},
	             {"Three", "rlcareer_talk motivate; rlcareer_kickoff left"},
	             {"Four", "rlcareer_talk next; rlcareer_kickoff right"}};
	CHECK(hubKeys().size() == 8 && isHubKey("One") && !isHubKey("F5"));
	CHECK(!hubHolds(user) && hubHolds(hub));
	CHECK(isCareerBind("rlcareer_kickoff left") && !isCareerBind("togglemenu rlcareermode") && !isCareerBind(""));
	// an action takes the hub's D-pad bind (with its team talk), else the plain command
	CHECK(actionCommand(TacticUp, hub) == "rlcareer_tactic up");
	CHECK(actionCommand(KickoffRight, hub) == "rlcareer_talk motivate; rlcareer_kickoff right");
	CHECK(actionCommand(KickoffLeft, user) == "rlcareer_kickoff left" && actionCommand(TacticDown, {}) == "rlcareer_tactic down");

	// the command from the core
	std::string why;
	Config c;
	CHECK(parse(Json::parse(R"({"cmd":"match-binds","mode":"own","keys":{"tacticUp":"XboxTypeS_LeftThumbStick","tacticDown":"F5","kickoffLeft":"","kickoffRight":"Six"}})"), &c, &why));
	CHECK(c.mode == "own" && c.key[TacticUp] == "XboxTypeS_LeftThumbStick" && c.key[TacticDown] == "F5" && c.key[KickoffLeft].empty() && c.key[KickoffRight] == "Six");
	Config back;
	CHECK(parse(toJson(c), &back, &why) && back.key[KickoffRight] == "Six");
	CHECK(!parse(Json::parse(R"({"mode":"mine","keys":{}})"), &c, &why) && !why.empty());
	CHECK(!parse(Json::parse(R"({"mode":"own","keys":{"tacticUp":"F5; quit"}})"), &c, &why));
	CHECK(parse(Json::parse(R"({"mode":"off"})"), &c, &why) && c.mode == "off" && c.key[0].empty());

	// "hub": the keyboard's 1..4 stay the hub's; the D-pad is always yours (quick chat: testers)
	Config hubMode;
	{
		Plan hp = planMatch(hubMode, user, hub);
		CHECK(hp.set.size() == 4 && !hp.ours.count("One") && hp.ours["XboxTypeS_DPad_Up"] == user["XboxTypeS_DPad_Up"]);
		for (auto& kv : hp.set) CHECK(kv.first.rfind("XboxTypeS_DPad_", 0) == 0);
		// your binds not known: the D-pad unbound (Rocket League's own quick chat)
		Plan hu = planMatch(hubMode, {}, hub);
		CHECK(hu.ours.size() == 4 && hu.ours["XboxTypeS_DPad_Left"].empty() && !hu.ours.count("Three"));
	}

	// "off": the 8 keys back to yours, nothing else; after the match nothing more to do (the hub puts back the same)
	Config off;
	off.mode = "off";
	Plan p = planMatch(off, user, hub);
	CHECK(p.set.size() == 8 && p.ours == user && p.restore == user);
	Binds after = hub;
	for (auto& kv : p.set) after[kv.first] = kv.second;
	CHECK(after == user && !hubHolds(after));
	CHECK(planRestore(p.restore, p.ours, after).empty());

	// "own": your keys carry the career's commands, the 8 keys yours again
	Config own;
	own.mode = "own";
	own.key[TacticUp] = "XboxTypeS_LeftThumbStick";
	own.key[TacticDown] = "F5";
	own.key[KickoffLeft] = "F7";
	own.key[KickoffRight] = "F7";  // two on one key: both
	Binds now = hub;
	now["XboxTypeS_LeftThumbStick"] = "";
	now["F5"] = "my_macro";
	now["F7"] = "";
	p = planMatch(own, user, now);
	CHECK(p.set.size() == 8 + 3);
	CHECK(p.ours["XboxTypeS_LeftThumbStick"] == "rlcareer_tactic up" && p.ours["F5"] == "rlcareer_tactic down");
	CHECK(p.ours["F7"] == "rlcareer_talk next; rlcareer_kickoff left; rlcareer_talk motivate; rlcareer_kickoff right");
	CHECK(p.restore["F5"] == "my_macro" && p.restore["XboxTypeS_LeftThumbStick"].empty() && p.restore["One"] == "default_down");
	CHECK(!p.notes.empty());  // F7 carries two
	for (auto& kv : p.set) now[kv.first] = kv.second;
	// the hub sets its keys again mid-match: only those change again, the first "before" stays
	Binds again = now;
	for (auto& kv : hub) again[kv.first] = kv.second;
	Plan p2 = planMatch(own, user, again, p.restore);
	CHECK(p2.set.size() == 8 && p2.restore["F5"] == "my_macro");
	// full time: the hub put its keys back itself; ours go back, the unbound one is unbound again
	Binds end = now;
	for (auto& kv : user) end[kv.first] = kv.second;
	auto r = planRestore(p.restore, p.ours, end);
	CHECK(r.size() == 3);
	Binds done = end;
	for (auto& kv : r) done[kv.first] = kv.second;
	CHECK(done["F5"] == "my_macro" && done["XboxTypeS_LeftThumbStick"].empty() && done["F7"].empty() && done["One"] == "default_down");
	// a key you bound again yourself during the match stays as you made it
	end["F5"] = "something_new";
	std::vector<std::string> notes;
	r = planRestore(p.restore, p.ours, end, &notes);
	CHECK(r.size() == 2 && notes.size() == 1);
	// the hub never put its keys back (a crash): they get yours
	Binds crashed = now;
	for (auto& kv : hub) crashed[kv.first] = kv.second;
	r = planRestore(p.restore, p.ours, crashed);
	CHECK(r.size() == 8 + 3);

	// a hub key chosen for an action: it carries only that
	Config onHub;
	onHub.mode = "own";
	onHub.key[TacticUp] = "One";
	p = planMatch(onHub, user, hub);
	CHECK(p.ours["One"] == "rlcareer_tactic up" && p.restore["One"] == "default_down" && p.set.size() == 7);
	// your binds from before are not known (Rocket League was closed in a match, the hub's stayed in binds.cfg): the hub's
	// commands go off 1..4 and the D-pad, what was beside them stays, and they do not come back after the match either
	// (every quick chat on 1..4 also changed the tactic: poggerinho)
	CHECK(withoutCareer("rlcareer_tactic up").empty() && withoutCareer("default_up; rlcareer_talk next; rlcareer_kickoff right;") == "default_up");
	CHECK(withoutCareer("default_left;") == "default_left;" && withoutCareer("").empty());
	{
		Binds stuck = hub;
		stuck["Four"] = "default_up; rlcareer_talk next; rlcareer_kickoff right";
		stuck["XboxTypeS_LeftThumbStick"] = "", stuck["F5"] = "my_macro", stuck["F7"] = "";
		p = planMatch(own, {}, stuck);
		CHECK(p.ours.count("One") && p.ours["One"].empty() && p.ours["Four"] == "default_up" && p.ours["XboxTypeS_DPad_Down"].empty() && !p.notes.empty());
		CHECK(p.ours["F5"] == "rlcareer_tactic down" && p.restore["F5"] == "my_macro");
		for (auto& kv : p.set) stuck[kv.first] = kv.second;
		CHECK(!hubHolds(stuck));
		for (auto& kv : planRestore(p.restore, p.ours, stuck)) stuck[kv.first] = kv.second;
		CHECK(!hubHolds(stuck) && stuck["F5"] == "my_macro" && stuck["Four"] == "default_up");  // from now on they are known
		// a key without the hub's commands is left alone
		p = planMatch(own, {}, now);
		CHECK(!p.ours.count("One") && p.ours.count("F5"));
	}
	// a D-pad key chosen for an action (an older setting): it stays yours, the action has no key
	Config onPad;
	onPad.mode = "own";
	onPad.key[TacticUp] = "XboxTypeS_DPad_Up";
	p = planMatch(onPad, user, hub);
	CHECK(p.ours["XboxTypeS_DPad_Up"] == user["XboxTypeS_DPad_Up"] && !p.notes.empty());
}


static void testCoop() {
	using namespace coop;
	Order o;
	std::string why;
	CHECK(parse(Json::parse(R"({"cmd":"coop","action":"host","match":7,"teamSize":2,"humans":2})"), &o, &why));
	CHECK(o.action == "host" && o.match == 7 && o.teamSize == 2 && o.humans == 2 && o.map == "Stadium_P");
	CHECK(hostCommand(o) == "open Stadium_P?Playtest?game=TAGame.GameInfo_Soccar_TA?GameTags=PlayerCount4?NumPublicConnections=4?NumOpenPublicConnections=4?Lan?Password=" + password(o) + "?GamePassword=" + password(o) + "?Listen");
	CHECK(hostCommand(o).find("BotsNone") == std::string::npos);  // that tag makes bots stand still
	CHECK(parse(Json::parse(R"({"action":"host","teamSize":3,"humans":9,"tags":"BotsHard"})"), &o, &why) && o.humans == 3);
	CHECK(hostCommand(o).find("GameTags=PlayerCount6,BotsHard?") != std::string::npos);
	CHECK(!parse(Json::parse(R"({"action":"host","tags":"A?Listen"})"), &o, &why));  // no second option smuggled in
	CHECK(!parse(Json::parse(R"({"action":"host","map":"Stadium_P?x"})"), &o, &why));
	CHECK(!parse(Json::parse(R"({"action":"host","teamSize":4})"), &o, &why));
	// after the end: into our own free play (seconds), 0 stays, at most 5 minutes; the map name kept to a safe one
	CHECK(parse(Json::parse(R"({"action":"host","freeplay":10})"), &o, &why) && o.freeplayS == 10);
	CHECK(parse(Json::parse(R"({"action":"join","freeplay":9999})"), &o, &why) && o.freeplayS == 300);
	CHECK(parse(Json::parse(R"({"action":"join","freeplay":-3})"), &o, &why) && o.freeplayS == 0);
	CHECK(parse(Json::parse(R"({"action":"host"})"), &o, &why) && o.freeplayS == 0);
	CHECK(safeMapName("Stadium_P") && !safeMapName("Stadium_P?Game=x") && !safeMapName(""));
	CHECK(!parse(Json::parse(R"({"action":"dance"})"), &o, &why) && why == "unknown action");
	CHECK(parse(Json::parse(R"({"action":"join","port":7777})"), &o, &why) && joinCommand(o).rfind("start 127.0.0.1:7777/?Lan?Password=boosthub0?BoostHub=", 0) == 0);
	// the game wants the password it has saved: ours is exchanged for it, a wrong one never is
	CHECK(loginOptions(L"?Lan?Password=boosthub42?BoostHub=0000?Name=Player", L"boosthub42", L"my own one") == L"?Lan?Password=my own one?Name=Player");
	CHECK(loginOptions(L"?Lan?Password=boosthub42", L"boosthub42", L"abc") == L"?Lan?Password=abc");
	CHECK(loginOptions(L"?Lan?Password=boosthub421?Name=P", L"boosthub42", L"abc").empty());
	CHECK(loginOptions(L"?Lan?Name=P", L"boosthub42", L"abc").empty() && loginOptions(L"?Lan?Password=boosthub42", L"boosthub42", L"").empty());
	CHECK(loginOptions(L"?Lan?Password=boosthub42", L"boosthub42", L"a?b").empty());
	// the lobby's own next game: none of the rules the player saved for private matches
	CHECK(ownRules(L"Stadium_P?Game=X?Lan?Listen?GameTags=UnlimitedJumps,PlayerCount2", L"") == L"Stadium_P?Game=X?Lan?Listen?GameTags=PlayerCount2");
	CHECK(ownRules(L"M?Lan?GameTags=Max1,PlayerCount4,UnlimitedBooster?Listen", L"") == L"M?Lan?GameTags=PlayerCount4?Listen");
	CHECK(ownRules(L"M?Lan?GameTags=BotsHard,Max1,PlayerCount4", L"BotsHard,Foo") == L"M?Lan?GameTags=BotsHard,PlayerCount4");
	CHECK(ownRules(L"M?Lan?GameTags=Max1?Listen", L"") == L"M?Lan?GameTags=?Listen");
	CHECK(ownRules(L"M?Lan?GameTags=PlayerCount4?Listen", L"").empty() && ownRules(L"M?Lan?Listen", L"").empty() && ownRules(L"", L"").empty());
	{
		// host and friend: the same password from the same match
		Order h, j;
		CHECK(parse(Json::parse(R"({"action":"host","match":42,"teamSize":3})"), &h, &why));
		CHECK(parse(Json::parse(R"({"action":"join","match":42,"port":7777})"), &j, &why));
		CHECK(hostCommand(h).find("?Password=boosthub42?") != std::string::npos && joinCommand(j).find("?Password=boosthub42") != std::string::npos);
	}
	CHECK(!parse(Json::parse(R"({"action":"join","port":80})"), &o, &why));
	CHECK(parse(Json::parse(R"({"action":"start","match":7,"how":"nonsense","seconds":10})"), &o, &why) && o.how == "reset" && o.seconds == 30);
	CHECK(parse(Json::parse(R"({"action":"start","how":"round"})"), &o, &why) && o.how == "round" && o.seconds == 300);
	CHECK(canTravel("menu") && canTravel("freeplay") && !canTravel("online") && !canTravel("offline-match"));
	// the humans go to blue while it has room; bots stay where RLBot put them
	std::vector<Line> ls = {{"ikwy", 0, false}, {"quin", 1, false}, {"Nexto", 1, true}};
	auto mv = humansToBlue(ls, 2);
	CHECK(mv.size() == 1 && mv[0] == 1);
	ls[1].team = 0;
	CHECK(humansToBlue(ls, 2).empty());
	std::vector<Line> three = {{"a", 1, false}, {"b", 1, false}, {"c", 1, false}};
	CHECK(humansToBlue(three, 2).size() == 2);
	// a friend at the other club plays orange on purpose: the first orange human stays, a second one goes to blue
	std::vector<Line> rivals = {{"host", 0, false}, {"rival", 1, false}, {"mate", 1, false}, {"Bot", 1, true}};
	auto mr = humansToBlue(rivals, 3, 1);
	CHECK(mr.size() == 1 && mr[0] == 2);
	CHECK(humansToBlue(rivals, 3, 2).empty());
	{
		Order h, j;
		CHECK(parse(Json::parse(R"({"action":"host","match":5,"teamSize":3,"humans":3,"orangeHumans":1})"), &h, &why) && h.orangeHumans == 1 && h.humans == 3);
		CHECK(parse(Json::parse(R"({"action":"host","teamSize":2,"humans":2,"orangeHumans":5})"), &h, &why) && h.orangeHumans == 1);  // never the host
		CHECK(parse(Json::parse(R"({"action":"host","teamSize":2,"humans":4,"orangeHumans":1})"), &h, &why) && h.humans == 3);  // 2 on blue + 1
		CHECK(parse(Json::parse(R"({"action":"join","port":7777,"team":1})"), &j, &why) && j.team == 1);
		CHECK(parse(Json::parse(R"({"action":"join","port":7777,"team":7})"), &j, &why) && j.team == 0);
	}
	Count c = count(ls);
	CHECK(c.humans == 2 && c.bots == 1);
	Json r = result(7, 3, 2, true, ls);
	CHECK(r["match"].asInt() == 7 && r["blue"].asInt() == 3 && r["orange"].asInt() == 2 && r["overtime"].asBool());
	CHECK(r["players"].size() == 3 && r["players"][size_t(2)]["bot"].asBool() && r["players"][size_t(0)]["name"].str() == "ikwy");
}

static void testReport() {
	using namespace report;
	// blue at its own goal (y -5000) is row 0; orange at its own goal (y +5000) is row 0 too (the field turned)
	CHECK(Heat::cell(0.f, -5000.f, 0) / kCols == 0);
	CHECK(Heat::cell(0.f, 5000.f, 1) / kCols == 0);
	CHECK(Heat::cell(0.f, 5000.f, 0) / kCols == kRows - 1);
	CHECK(Heat::cell(-4096.f, 0.f, 0) % kCols == 0 && Heat::cell(4095.f, 0.f, 0) % kCols == kCols - 1);
	CHECK(Heat::cell(99999.f, -99999.f, 0) == kCols - 1);  // off the field: the nearest cell
	Heat h;
	Sample a;
	a.x = 0.f;
	a.y = -4000.f;
	a.speed = 2300.f;
	a.ground = false;
	a.boost = 50.f;
	Sample b;
	b.x = 0.f;
	b.y = 4000.f;
	b.speed = 1000.f;
	b.ground = true;
	b.boost = 100.f;
	h.add(a, 0);
	h.add(b, 0);
	Json j = h.toJson();
	CHECK(j["samples"].asInt() == 2 && j["avgSpeed"].asInt() == 1650 && j["supersonicPct"].asInt() == 50 && j["airPct"].asInt() == 50);
	CHECK(j["boostAvg"].asInt() == 75 && j["thirds"][static_cast<size_t>(0)].asInt() == 50 && j["thirds"][static_cast<size_t>(2)].asInt() == 50);
	CHECK(j["grid"].size() == static_cast<size_t>(kCols * kRows));
	h.clear();
	CHECK(h.samples() == 0 && h.toJson()["boostAvg"].asInt() == -1);
}

static void testNextMatch() {
	using namespace nextmatch;
	State st = parse(Json::parse(R"({"cmd":"next-match","stage":"offer","title":"RANKED 2V2","head":"WIN 3:1 · +9 MMR","sub":"Champion II","mode":2})"));
	CHECK(st.stage == Stage::Offer && st.mode == 2 && st.title == "RANKED 2V2" && st.head == "WIN 3:1 · +9 MMR");
	CHECK(parse(Json::parse(R"({"stage":"search","waitMs":7000,"mode":3})")).waitMs == 7000);
	CHECK(parse(Json::parse(R"({"stage":"search","waitMs":-5})")).waitMs == 0);
	CHECK(parse(Json::parse(R"({"stage":"found","mode":9})")).mode == 0);   // no such mode
	// a co-op friend's notice: the result and "waiting for the host", no hold
	CHECK(parse(Json::parse(R"({"stage":"wait","head":"WIN 3:1","sub":"Waiting for ikwy","mode":2})")).stage == Stage::Wait);
	CHECK(std::string(name(Stage::Wait)) == "wait");
	CHECK(parse(Json::parse(R"({"stage":"nope","title":"x"})")).stage == Stage::Off);
	CHECK(parse(Json::parse(R"({"stage":"off"})")).title.empty());
	CHECK(parse(Json::parse("[1]")).stage == Stage::Off);
	// long texts are cut, never inside a UTF-8 character
	std::string longText(78, 'a');
	longText += "\xc3\xa4\xc3\xa4";  // "ää": 4 bytes, the cut falls inside the second one
	State cut = parse(Json::parse(std::string(R"({"stage":"offer","head":")") + longText + "\"}"));
	CHECK(cut.head.size() == 80 && cut.head.substr(78) == "\xc3\xa4");
	// the hold
	CHECK(holdFrac(0, 5000) == 0.f && holdFrac(1000, 900) == 0.f);
	CHECK(holdFrac(1000, 1000 + kHoldMs / 2) > 0.49f && holdFrac(1000, 1000 + kHoldMs / 2) < 0.51f);
	CHECK(holdFrac(1000, 1000 + kHoldMs * 3) == 1.f);
	CHECK(clock(0) == "0:00" && clock(7400) == "0:07" && clock(65000) == "1:05" && clock(-3) == "0:00");
	CHECK(std::string(name(Stage::Asked)) == "asked" && holdLine(true).find("F") != std::string::npos);
	// in free play another key: Square/X is the powerslide there
	CHECK(holdLine(true, true).find("Tab") != std::string::npos && holdLine(false, true).find("Square") == std::string::npos);
	// the keys the player chose name themselves
	CHECK(holdLine(false, false, "Triangle (Y) or G") == "Hold Triangle (Y) or G to search again");
	CHECK(holdLine(true, false, "") == holdLine(true));
}

static void testCaster() {
	using namespace caster;
	bool on = false;
	std::vector<Line> lines;
	std::string why;
	CHECK(parse(Json::parse(R"({"on":true,"lines":[{"id":3,"who":"pbp","name":"Kommentar","text":"F\u00fchrung!\nJa"},{"id":4,"who":"color","name":"Experte","text":"Stark."},{"id":0,"text":"x"},{"id":5,"text":""}]})"), &on, &lines, &why));
	CHECK(on && lines.size() == 2 && lines[0].text == "F\xc3\xbchrung! Ja" && !lines[0].color && lines[1].color && !why.empty());
	CHECK(!parse(Json::parse("[1]"), &on, &lines, &why));
	// a long text is cut at a whole letter
	std::string longText(170, 'a');
	longText += "\xc3\xbc\xc3\xbc\xc3\xbc\xc3\xbc\xc3\xbc\xc3\xbc";
	Json j = Json::object();
	Json arr = Json::array();
	Json l = Json::object();
	l.set("id", 9);
	l.set("text", longText);
	arr.push(l);
	j.set("on", true);
	j.set("lines", arr);
	CHECK(parse(j, &on, &lines, &why) && lines.size() == 1 && lines[0].text.size() <= kTextMax && (static_cast<unsigned char>(lines[0].text.back()) & 0xC0) != 0xC0);
	// the queue: two at once, the third waits and starts when one is over; a number seen before is skipped
	Captions c;
	std::vector<Line> in(3);
	for (int i = 0; i < 3; i++) in[i].id = i + 1, in[i].text = "Line " + std::to_string(i + 1);
	in[1].text = "Line 2, a longer one";  // it stays when the first is over
	add(c, in);
	tick(c, 1000);
	CHECK(c.shown.size() == 2 && c.waiting.size() == 1 && c.shown[0].id == 1 && c.shown[0].until == 1000 + durationMs("Line 1"));
	add(c, std::vector<Line>{in[1]});
	CHECK(c.waiting.size() == 1);
	tick(c, 1000 + durationMs("Line 1"));
	CHECK(c.shown.size() == 2 && c.shown[1].id == 3 && c.waiting.empty());
	CHECK(alpha(c.shown[1], c.shown[1].from) == 0.f && alpha(c.shown[1], c.shown[1].from + 150) > 0.4f && alpha(c.shown[1], c.shown[1].from + 1000) == 1.f);
	CHECK(durationMs(std::string(1000, 'x')) == 9000 && durationMs("") == 4000);
	clear(c);
	CHECK(c.shown.empty() && c.waiting.empty());
	// the clock: 60 and 30 once, never in overtime, nothing before the first look
	Clock k;
	CHECK(clockMark(k, 75, false) == 0 && clockMark(k, 61, false) == 0 && clockMark(k, 60, false) == 60 && clockMark(k, 59, false) == 0);
	CHECK(clockMark(k, 31, false) == 0 && clockMark(k, 30, false) == 30 && clockMark(k, 10, false) == 0 && clockMark(k, 70, false) == 0 && clockMark(k, 50, false) == 0);
	Clock k2;
	k2.last = 45;
	CHECK(clockMark(k2, 29, false) == 30 && clockMark(k2, 0, false) == 0);
	Clock k3;
	k3.last = 90;
	CHECK(clockMark(k3, 50, true) == 0);
	// credits within 3 s
	CHECK(creditFor({"ikwy", 1000}, 3500) == "ikwy" && creditFor({"ikwy", 1000}, 4500).empty() && creditFor({}, 10).empty());
	// the events
	Json g = goalEvent(true, "ikwy", "Mate", 74, false, 2, 1);
	CHECK(g["type"].str() == "goal" && g["my"].asBool(false) && g["player"].str() == "ikwy" && g["assister"].str() == "Mate" && g["left"].asInt(0) == 74 && g["score"][size_t(0)].asInt(-1) == 2 && g["score"][size_t(1)].asInt(-1) == 1);
	Json g2 = goalEvent(false, "", "x", -1, true, 0, 3);
	CHECK(!g2.has("player") && g2["assister"].str() == "x" && !g2.has("left") && g2["ot"].asBool(false));
	CHECK(!goalEvent(true, "a", "a", 3, false, 1, 0).has("assister"));
	CHECK(playerEvent("epic-save", false, "Bot")["my"].asBool(true) == false && clockEvent(30)["left"].asInt(0) == 30 && endEvent(true, 3, 2)["ot"].asBool(false));
	CHECK(statKind("StatEvent_Goal_TA") == "goal" && statKind("AerialGoal") == "goal" && statKind("OwnGoal").empty() && statKind("Assist") == "assist" &&
	      statKind("EpicSave") == "epic-save" && statKind("Save") == "save" && statKind("Demolish") == "demo" && statKind("Shot").empty());
}

static void testKeys() {
	using namespace keys;
	const Config d = defaults();
	CHECK(d.pad[Search] == "XboxTypeS_X" && d.kb[Search] == "F" && d.pad[SearchFree] == "XboxTypeS_Back" && d.kb[SearchFree] == "Tab");
	CHECK(d.kb[Forfeit] == "F" && label(d, Forfeit, false) == "Square (X) or F");
	Config c;
	std::string why;
	CHECK(parse(Json::parse(R"({"pad":{"search":"XboxTypeS_Y","forfeit":"bad name!"},"kb":{"search":"G"},"label":{"en":{"search":"Triangle (Y) or G"},"de":{"search":"x\ny"}}})"), &c, &why));
	CHECK(c.pad[Search] == "XboxTypeS_Y" && c.kb[Search] == "G" && c.pad[Forfeit] == "XboxTypeS_X");
	CHECK(label(c, Search, false) == "Triangle (Y) or G" && label(c, Search, true) == d.labelDe[Search]);
	CHECK(!why.empty());
	CHECK(!parse(Json::parse("[1]"), &c, &why));
	Config back;
	CHECK(parse(toJson(c), &back, &why) && toJson(back).dump() == toJson(c).dump());
	CHECK(validKey("NumPadOne") && !validKey("") && !validKey("a b") && !validKey(std::string(41, 'A')));
	CHECK(forfeit::offerLine(false, "Circle (B) or H") == "Hold Circle (B) or H" && forfeit::offerLine(true, "") == forfeit::offerLine(true));
}

static void testUObj() {
	using namespace uobj;
	// the game's name table, in small: index -> name
	std::vector<std::string> names = {"None", "Class", "Function", "IntProperty", "StrProperty", "GFxShell_TA", "GFxShell_X",
	                                  "SetGamePaused", "DataStore", "HandleTopMenuChange", "Thing", "Title"};
	auto nameOf = [&](int32_t i) { return i >= 0 && i < static_cast<int32_t>(names.size()) ? names[static_cast<size_t>(i)] : std::string(); };
	auto indexOf = [&](const std::string& n) {
		for (size_t i = 0; i < names.size(); i++)
			if (names[i] == n) return static_cast<int32_t>(i);
		return -1;
	};
	// objects as the engine lays them out (only the bytes that matter)
	struct Blob {
		alignas(8) uint8_t b[0x200] = {};
		void name(int32_t i) { std::memcpy(b + kName, &i, 4); }
		void cls(const Blob* c) { std::memcpy(b + kClass, &c, 8); }
		void next(const Blob* n) { std::memcpy(b + kNext, &n, 8); }
		void super(const Blob* s) { std::memcpy(b + kSuperField, &s, 8); }
		void children(const Blob* c) { std::memcpy(b + kChildren, &c, 8); }
		void offset(int32_t o) { std::memcpy(b + kPropOffset, &o, 4); }
		void parms(uint16_t n) { std::memcpy(b + kFuncParmsSize, &n, 2); }
	};
	static Blob fnClass, intProp, strProp, parent, child, fSet, pStore, fTop, obj;
	fnClass.name(2), intProp.name(3), strProp.name(4);
	// parent class GFxShell_X: SetGamePaused (function), DataStore (property at 0xD0)
	parent.name(6);
	fSet.name(7), fSet.cls(&fnClass), fSet.parms(4);
	pStore.name(8), pStore.cls(&intProp), pStore.offset(0xD0);
	fSet.next(&pStore);
	parent.children(&fSet);
	// child class GFxShell_TA: HandleTopMenuChange, then up to the parent
	child.name(5), child.super(&parent);
	fTop.name(9), fTop.cls(&fnClass), fTop.parms(0x18);
	child.children(&fTop);
	obj.name(10), obj.cls(&child);
	int calls = 0;
	void* lastFn = nullptr;
	Reflect r(nameOf, indexOf, [&](void*, void* fn, void*) { calls++, lastFn = fn; });
	CHECK(r.className(&obj) == "GFxShell_TA");
	CHECK(r.isA(&obj, "GFxShell_X") && r.isA(&obj, "GFxShell_TA") && !r.isA(&obj, "Thing"));
	CHECK(r.function(&obj, "HandleTopMenuChange") == &fTop);
	CHECK(r.function(&obj, "SetGamePaused") == &fSet);  // from the parent class
	CHECK(r.function(&obj, "DataStore") == nullptr);    // a property is no function
	CHECK(r.function(&obj, "Title") == nullptr && r.function(&obj, "NoSuchName") == nullptr);
	CHECK(r.property(&obj, "DataStore") == 0xD0 && r.property(&obj, "SetGamePaused") == -1);
	uint8_t params[0x20] = {};
	CHECK(r.call(&obj, "SetGamePaused", params, 4) && calls == 1 && lastFn == &fSet);
	CHECK(!r.call(&obj, "HandleTopMenuChange", params, 8));  // the block is smaller than the function's parameters
	CHECK(!r.call(&obj, "Nope", params, sizeof params) && calls == 1);
	// a pointer property and an FString property
	void* store = &parent;
	std::memcpy(obj.b + 0xD0, &store, 8);
	CHECK(r.object(&obj, "DataStore") == &parent);
	// broken memory: no crash, nothing found
	CHECK(r.className(reinterpret_cast<void*>(0x10)).empty());
	CHECK(!r.isA(nullptr, "GFxShell_TA") && r.function(reinterpret_cast<void*>(0x20), "SetGamePaused") == nullptr);
	uint32_t v = 0;
	CHECK(!read(reinterpret_cast<void*>(0x30), &v, 4));
	// a string for one call
	TempString ts(L"PAUSE");
	uint8_t raw[16];
	ts.fill(raw);
	int32_t count = 0;
	std::memcpy(&count, raw + 8, 4);
	CHECK(count == 6);
}

static void testGameMenu() {
	using namespace gamemenu;
	Profile ranked;
	ranked.on = true, ranked.canSearch = true, ranked.canForfeit = true;
	// the pause: forfeit only while behind
	auto pause = items(Context::Pause, ranked, false, false);
	CHECK(pause.size() == 4 && pause[0].action == Action::Resume && pause[2].action == Action::Stats && pause[3].action == Action::Forfeit && !pause[3].enabled);
	CHECK(items(Context::Pause, ranked, true, false)[3].enabled);
	Profile career;
	career.on = true;
	CHECK(items(Context::Pause, career, true, false).size() == 3);  // no forfeit without the profile's yes
	// after the match: search again (ranked), hub, settings
	auto post = items(Context::Post, ranked, false, false);
	CHECK(post.size() == 3 && post[0].action == Action::SearchAgain && post[1].action == Action::ToHub);
	CHECK(!items(Context::Post, ranked, false, true)[0].enabled);  // searching: not twice
	CHECK(items(Context::Post, career, false, false)[0].action == Action::ToHub);

	State s;
	// the pause opens before Rocket League says its pause menu is on top: the menu before ("RootMenuMovie", from the
	// main menu) is no root, the next top change sets it (Rocket League's names, from a tester's log)
	open(s, Context::Pause, "RootMenuMovie", 900);
	CHECK(visible(s) && s.root.empty());
	topChanged(s, "MidGameMenuMovie", 950);
	CHECK(s.root == "MidGameMenuMovie" && visible(s));
	open(s, Context::Pause, "MidGameMenuMovie", 1000);
	CHECK(visible(s) && takesInput(s) && s.root == "MidGameMenuMovie" && s.page == Page::Result && !s.stats);
	move(s, pause, 1), move(s, pause, 1);
	CHECK(s.focus == 2 && pick(s, pause) == Action::Stats);
	move(s, pause, 1);  // the forfeit is disabled: stays on the stats
	CHECK(s.focus == 2);
	move(s, pause, -1), move(s, pause, -1), move(s, pause, -1);
	CHECK(s.focus == 0 && pick(s, pause) == Action::Resume);
	page(s, 1), page(s, 1);
	CHECK(s.page == Page::Analysis);
	page(s, 1), page(s, 1);
	CHECK(s.page == Page::Result);
	page(s, -1);
	CHECK(s.page == Page::Highlights);
	s.stats = true;
	open(s, Context::Pause, "MidGameMenuMovie", 1500);  // opened again: the rows, not the stats
	CHECK(!s.stats && s.page == Page::Result);
	// the end screen's player: the user first, LT / RT round
	CHECK(shownPlayer(s, 4, 2) == 2 && shownPlayer(s, 4, -1) == 0 && shownPlayer(s, 0, 0) == -1);
	pickPlayer(s, 4, 2, 1);
	CHECK(s.who == 3);
	pickPlayer(s, 4, 2, 1);
	CHECK(s.who == 0);
	pickPlayer(s, 4, 2, -1);
	CHECK(s.who == 3 && shownPlayer(s, 4, 2) == 3);
	CHECK(shownPlayer(s, 2, 0) == 0);  // a player gone (fewer now): the user again
	open(s, Context::Post, "", 1600);
	s.hidden = true;
	CHECK(visible(s) && !takesInput(s));
	topChanged(s, "OptionsMenuMovie", 1610);
	topChanged(s, "EndGameMenuMovie", 1650);
	CHECK(!takesInput(s));
	s.hidden = false;
	CHECK(takesInput(s));
	s.hidden = true;
	open(s, Context::Post, "", 1600);
	CHECK(!s.hidden && takesInput(s));
	CHECK(s.who == -1);
	open(s, Context::Pause, "MidGameMenuMovie", 1700);
	// settings: ours steps aside, Rocket League's menus have the screen, back at the root: ours again
	away(s, 2000);
	CHECK(!visible(s) && !takesInput(s));
	CHECK(!topChanged(s, "SettingsMenu", 2100) && !visible(s));
	CHECK(!topChanged(s, "VideoSettings", 2200));
	CHECK(topChanged(s, "MidGameMenuMovie", 2300) && visible(s));
	// Rocket League's menu closes (resumed there): ours closes
	topChanged(s, "None", 2400);
	CHECK(s.shown == Shown::Closed && s.ctx == Context::None);
	// opened before any menu change: the first top is the root
	open(s, Context::Post, "", 5000);
	topChanged(s, "PostGameMenu", 5100);
	CHECK(s.root == "PostGameMenu" && visible(s));
	resuming(s, 6000);
	CHECK(!takesInput(s));
	// Rocket League's own menu taken away: ours stays when its stack goes empty; the settings put it back, and ours
	// comes back with it (not in the same moment it is put back)
	CHECK(coversMenu(Context::Pause, "MidGameMenuMovie") && coversMenu(Context::Post, "EndGameMenuMovie"));
	CHECK(!coversMenu(Context::Pause, "EndGameMenuMovie") && !coversMenu(Context::Post, "MidGameMenuMovie") && !coversMenu(Context::Pause, "OptionsMenuMovie"));
	{
		State o;
		open(o, Context::Pause, "MidGameMenuMovie", 10000);
		o.own = true;
		CHECK(!topChanged(o, "None", 10010) && visible(o));  // ours took it away: stays
		away(o, 10100);
		o.own = false;
		CHECK(!topChanged(o, "MidGameMenuMovie", 10110) && !visible(o));  // put back for the settings: not yet ours
		CHECK(!topChanged(o, "OptionsMenuMovie", 10500));
		CHECK(topChanged(o, "MidGameMenuMovie", 11000) && visible(o));  // back from the settings: ours again
		topChanged(o, "None", 11500);  // resumed in Rocket League's own menu: ours closes
		CHECK(o.shown == Shown::Closed && !o.own);
	}
	{
		// the Escape that opened the pause is no "resume" (it closed by itself again and again: poggerinho), however long
		// it is held and whenever ImGui hears of it; the next press is, once
		State o;
		open(o, Context::Pause, "MidGameMenuMovie", 1000);
		CHECK(!escape(o, true, true, 1000) && !escape(o, true, false, 1016) && !escape(o, true, true, 1600));
		CHECK(!escape(o, false, false, 1700) && escape(o, true, true, 1800));
		CHECK(!escape(o, true, false, 1816));
		// a tap already up again, heard a frame late
		open(o, Context::Pause, "MidGameMenuMovie", 3000);
		CHECK(!escape(o, false, false, 3000) && !escape(o, false, true, 3040) && !escape(o, false, false, 3200) && escape(o, false, true, 3300));
		// back from the settings with Escape: ours stays
		away(o, 4000);
		CHECK(topChanged(o, "MidGameMenuMovie", 5000) && !escape(o, true, true, 5010) && !escape(o, false, false, 5200) && escape(o, true, true, 5300));
		// the forfeit key: only a press that began in the pause
		open(o, Context::Pause, "MidGameMenuMovie", 6000);
		CHECK(!forfeitHeld(o, true) && !forfeitHeld(o, true) && !forfeitHeld(o, false) && forfeitHeld(o, true) && forfeitHeld(o, true));
		CHECK(pauseUses("XboxTypeS_A") && pauseUses("XboxTypeS_Start") && pauseUses("Up") && !pauseUses("XboxTypeS_X") && !pauseUses("F") && !pauseUses("XboxTypeS_LeftShoulder"));
	}
	// the controller through Rocket League: Xbox names for every controller (a PlayStation Cross is "XboxTypeS_A")
	CHECK(buttonOf("XboxTypeS_A") == Btn::A && buttonOf("XboxTypeS_B") == Btn::B && buttonOf("XboxTypeS_Start") == Btn::Start);
	CHECK(buttonOf("XboxTypeS_DPad_Up") == Btn::Up && buttonOf("Gamepad_LeftStick_Down") == Btn::Down && buttonOf("XboxTypeS_DPad_Right") == Btn::Right);
	CHECK(buttonOf("XboxTypeS_LeftShoulder") == Btn::LB && buttonOf("XboxTypeS_RightTrigger") == Btn::RT);
	CHECK(buttonOf("Escape") == Btn::None && buttonOf("Enter") == Btn::None && buttonOf("LeftMouseButton") == Btn::None && buttonOf("") == Btn::None);
	CHECK(isStick("Gamepad_LeftStick_Up") && !isStick("XboxTypeS_DPad_Up"));
	// the seconds played: the clock counts down, overtime on
	CHECK(played(300, 300, false, 0.f) == 0.f && played(300, 75, false, 0.f) == 225.f && played(300, 0, true, 42.f) == 342.f && played(300, 400, false, 0.f) == 0.f);
	{
		// the goals from the score: one mark per goal more than before, none for what was there at the first look
		std::vector<Mark> gm;
		std::map<std::string, int> seen;
		std::vector<Player> ps(2);
		ps[0].name = "ikwy", ps[0].team = 0, ps[0].goals = 1;  // a goal before the plugin looked
		ps[1].name = "Sypical", ps[1].team = 1, ps[1].goals = 0;
		std::map<std::string, Counts> counts;
        std::vector<Mark> moments;
        scoreDetails(moments,counts,ps,10.f,0);
        addMark(moments,{Stat::Goal,0,0,0,"Alex",25.f});
        ps[0].assists=1;
        ps[1].saves=1;
        scoreDetails(moments,counts,ps,25.f,104);
        scoreDetails(moments,counts,ps,25.2f,0);
        CHECK(moments.size()==2 && moments[0].speed==104 && moments[0].assist=="ikwy");
        CHECK(moments[1].stat==Stat::Save && moments[1].who=="Sypical");
        scoreGoals(gm, seen, ps, 30.f);
		CHECK(gm.empty());
		ps[0].goals = 2;
		scoreGoals(gm, seen, ps, 61.f);
		CHECK(gm.size() == 1 && gm[0].stat == Stat::Goal && gm[0].who == "ikwy" && gm[0].team == 0 && gm[0].t == 61.f);
		scoreGoals(gm, seen, ps, 62.f);
		CHECK(gm.size() == 1);  // the same score: nothing new
		// the game's stat event marked it already (same player, a moment before): not twice
		addMark(gm, {Stat::Goal, 1, 0.f, -5100.f, "Sypical", 120.f});
		ps[1].goals = 1;
		scoreGoals(gm, seen, ps, 121.f);
		CHECK(gm.size() == 2);
		// two goals between two looks: both
		ps[1].goals = 3;
		scoreGoals(gm, seen, ps, 200.f);
		CHECK(gm.size() == 4 && gm[3].who == "Sypical");
		// a new match under the same names (fewer goals): counted from there
		ps[0].goals = 0, ps[1].goals = 0;
		scoreGoals(gm, seen, ps, 5.f);
		CHECK(gm.size() == 4 && seen["ikwy"] == 0);
	}
	// stat events
	CHECK(statOf("Goal") == Stat::Goal && statOf("AerialGoal") == Stat::Goal && statOf("OwnGoal") == Stat::None);
	CHECK(statOf("EpicSave") == Stat::Save && statOf("Shot") == Stat::Shot && statOf("Assist") == Stat::None && statOf("Demolish") == Stat::None);
	std::vector<Mark> marks;
	addMark(marks, {Stat::Shot, 0, 100.f, 2000.f, "ikwy", 30.f});
	addMark(marks, {Stat::Shot, 1, -50.f, -1500.f, "jstn", 31.f});
	addMark(marks, {Stat::Goal, 0, 120.f, 5100.f, "ikwy", 31.5f});  // the shot before it becomes the goal
	CHECK(marks.size() == 2 && marks[0].who == "jstn" && marks[1].stat == Stat::Goal);
	addMark(marks, {Stat::Goal, 1, 0.f, -5100.f, "jstn", 90.f});  // a goal long after the shot: both stay
	CHECK(marks.size() == 3);
	addMark(marks, {Stat::None, 0, 0.f, 0.f, "x", 1.f});
	CHECK(marks.size() == 3);
	for (int i = 0; i < 300; i++) addMark(marks, {Stat::Save, 0, 0.f, 0.f, "k", 100.f + i});
	CHECK(marks.size() == kMaxMarks);
	CHECK(label(Action::SearchAgain, false) == "Next match" && pageLabel(Page::Analysis, false) == "Analysis" && pageLabel(Page::Result, true) == "Ergebnis");
	CHECK(!sublabel(Action::Stats, true).empty() && !sublabel(Action::Resume, false).empty());
	// where on the goal: a blue shot straight at orange's goal from the middle, a ball going away, a goal as it is
	float gx = 0.f, gz = 0.f;
	CHECK(goalPoint(0, 0.f, 3000.f, 200.f, 0.f, 2000.f, 600.f, false, gx, gz) && std::fabs(gx) < 1.f && gz > 400.f && gz < 550.f);
	CHECK(!goalPoint(0, 0.f, 3000.f, 200.f, 0.f, -2000.f, 0.f, false, gx, gz));
	CHECK(goalPoint(1, 400.f, -3000.f, 100.f, 0.f, -2500.f, 0.f, false, gx, gz) && gx < -390.f);  // orange's left is +x
	CHECK(goalPoint(0, -500.f, 5150.f, 300.f, 0.f, 0.f, 0.f, true, gx, gz) && gx == -500.f && gz == 300.f);
	// the user's numbers from the samples (every 0.2 s): kilometres, km/h, boost used, air time
	report::Heat h;
	report::Sample a1;
	a1.speed = 1000.f, a1.boost = 100.f, a1.ground = true;
	h.add(a1, 0);
	a1.boost = 93.f, a1.ground = false;
	h.add(a1, 0);
	a1.boost = 100.f;  // a pad: no use
	h.add(a1, 0);
	a1.boost = 33.f;   // a reset: no use either
	h.add(a1, 0);
	a1.boost = 30.f, a1.ground = true;
	h.add(a1, 0);
	CHECK(std::fabs(h.boostUsed() - 10.f) < 0.01f && std::fabs(h.airSecs() - 0.6f) < 0.01f);
	CHECK(std::fabs(h.kmh() - 36.f) < 0.01f && std::fabs(h.km() - 0.01f) < 0.0001f);
}

static void testStill() {
	using namespace still;
	const auto run = [](Slow& s, int64_t from, int64_t ms, int fps) {
		bool slow = s.slow();
		for (int64_t t = 0; t < ms; t += 1000 / fps) slow = s.frame(from + t);
		return slow;
	};
	Slow fast, slow, once, away;
	fast.restart(0), slow.restart(0), once.restart(0), away.restart(0);
	CHECK(!run(fast, 0, 60000, 62));
	CHECK(!run(slow, 0, 13000, 15) && run(slow, 13000, 8000, 15));
	CHECK(run(slow, 30000, 9000, 200));  // known once, it stays: with the picture it is fast
	CHECK(!run(once, 0, 9000, 4) && !run(once, 9000, 40000, 62));  // the arena still loads
	for (int64_t t = 10000; t < 60000; t += 100) {
		away.pause(t);
		CHECK(!away.slow());
	}
	// 5 s of loading in between, twice, and 110 pictures a second otherwise (a user's log): not slow
	Slow loads;
	loads.restart(0);
	for (int k = 0; k < 4; k++) CHECK(!run(loads, 10000 + k * 9000, 4000, 110));
	CHECK(on(Always, false) && !on(Never, true) && on(Auto, true) && !on(Auto, false));

	Stage st;
	CHECK(st.draw(false, false) == Stage::Live && !st.away());
	CHECK(st.draw(true, false) == Stage::Take && st.away());
	CHECK(st.draw(true, true) == Stage::Held && st.away());
	// something moves: the camera is back first, the picture goes when the arena is on the screen again
	CHECK(st.draw(false, true) == Stage::Held && !st.away());
	int held = 0;
	while (held < 20 && st.draw(false, true) == Stage::Held) held++;
	CHECK(held == Stage::kWakeFrames - 1 && !st.away());
	CHECK(st.draw(true, true) == Stage::Take);
	// the picture could not be taken, or has another size now
	CHECK(st.draw(true, false) == Stage::Live && !st.away());
	st.draw(true, false), st.reset();
	CHECK(!st.away());
}

static void testTitleFx() {
	using namespace titlefx;
	auto list = parse(Json::parse(R"({"cmd":"title-fx","list":[{"key":"@you","text":"RLCS WORLD CHAMPION","fx":"glitch","color":"#e5b453","glow":"#8a5a10"},
	  {"key":"Atow.","text":"Grand Champion","fx":"fire"},{"key":"x","text":"t","fx":"nope"},{"key":"y","text":"","fx":"pulse"}]})"));
	CHECK(list.size() == 2 && list[0].key == "@you" && list[0].fx == Effect::Glitch && list[0].color == 0xe5b453 && list[0].glow == 0x8a5a10);
	CHECK(list[1].key == "atow" && list[1].color == 0xffffff);  // the name as a key
	CHECK(parse(Json::parse(R"({"on":false,"list":[{"key":"@you","text":"a","fx":"fire"}]})")).empty());
	// "hold": a title without an effect, only held in place (its own text and colour every frame)
	auto held = parse(Json::parse(R"({"list":[{"key":"zen","text":"RLCS 2026 PARIS MAJOR CHAMPION","fx":"hold","color":"#e5b453"},{"key":"x","text":"t"}]})"));
	CHECK(held.size() == 1 && held[0].fx == Effect::None && held[0].key == "zen");
	CHECK(frame(held[0], 0).text == "RLCS 2026 PARIS MAJOR CHAMPION" && frame(held[0], 777).color == 0xe5b453 && frame(held[0], 1234).text == frame(held[0], 0).text);
	// glitch: calm most of the time, broken letters in its burst
	Wear g = list[0];
	CHECK(frame(g, 1000, 0).text == g.text && frame(g, 1000, 0).color == g.color);
	bool broke = false;
	for (int64_t ms = 0; ms < 260; ms += 15) broke = broke || frame(g, ms, 0).text != g.text;
	CHECK(broke);
	for (int64_t ms = 0; ms < 260; ms += 15) CHECK(frame(g, ms, 0).text.size() == g.text.size());  // the length stays
	// fire, frost, rainbow: the colour moves, the text stays
	Wear f{"@you", "ON FIRE", Effect::Fire, 0xffffff, 0};
	CHECK(frame(f, 0).color != frame(f, 450).color && frame(f, 300).text == "ON FIRE");
	Wear r{"@you", "RGB", Effect::Rainbow, 0xffffff, 0};
	CHECK(frame(r, 0).color != frame(r, 1000).color);
	// the typewriter types and then shows it whole
	Wear tw{"@you", "CHAMPION", Effect::Typewriter, 0xffffff, 0};
	CHECK(frame(tw, 100).text.size() < 5 && frame(tw, 5000).text == "CHAMPION");
	// pulse: its own colour towards white and back
	Wear p{"@you", "X", Effect::Pulse, 0x2f6fe0, 0};
	CHECK(frame(p, 0).color != frame(p, 400).color);
	CHECK(keyOf("Atow. #1") == "atow1" && gameColor(0xe5b453) == 0xe5b453);
	CHECK(std::string(effectName(effectOf("eternal"))) == "eternal");
	// a title written already: again when Rocket League put its own back
	const std::string want = "RLCS 2026 WORLD CHAMPIONSHIP CONTENDER";
	CHECK(again(want, "SEASON 1 VETERAN", 100, true, false));                          // the user's: the one equipped there
	CHECK(!again(want, "", 2900, true, false) && again(want, "", 3000, true, false));  // a bot's (none): now and then
	CHECK(again(want, "", 250, true, true));                                          // but at once on an open scoreboard
	CHECK(!again(want, want, 900, false, true) && again(want, want, 1000, false, true));  // an effect moves by itself
}

int main(int argc, char** argv) {
	if (argc > 1 && std::string(argv[1]) == "--print-codes") {
		std::printf("%s\n%s\n", encodeLoadout(sampleSame()).c_str(), encodeLoadout(sampleTeams()).c_str());
		return 0;
	}
	testCode();
	testJson();
	testPreset();
	testDecalBodies();
	testProtocol();
	testCatalog();
	testStage();
	testForfeit();
	testKickoff();
	testNotices();
	testBoard();
	testStream();
	testMatchLength();
	testBotNames();
	{
		for (auto code : {"int","rus","deu","fra","esn","ita","ptb","pol","jpn","kor","trk"})
			CHECK(quickWords(code).size() == 25);
		CHECK(quickWords("int")[6] == "Thanks!");
		rlcc::QuickChat q;
		q.slots[6] = 6;
		q.teams[0] = true;
		CHECK(q.press(0, 0).id == -1);
		CHECK(q.press(1, 3000).id == -1);
		CHECK(q.press(2, 3100).id == 6);
		q.press(0, 3200);
		CHECK(q.press(2, 3300).team);
		q.press(1, 3400);
		CHECK(!q.press(1, 3500).blocked);
		q.press(1, 3600);
		CHECK(q.press(1, 3700).warn);
		q.press(1, 6600);
		CHECK(q.press(1, 6699).blocked);
		q.post = true;
		q.press(0, 6700);
		auto gg = q.press(0, 6800);
		CHECK(gg.id == 16 && !gg.blocked && !gg.team);
	}
	{  // when a match's quick chat settings go, and when they wait for their match
		rlcc::QuickChat q;
		CHECK(!q.keepAfterLeaving());  // none
		q.token = "a";
		q.kickedOff();
		q.kickedOff();                 // after a goal
		CHECK(!q.keepAfterLeaving());  // the match left was theirs
		q = {};
		q.token = "b";                 // "search again": sent on the last match's end screen
		q.press(1, 1000);
		CHECK(q.keepAfterLeaving() && q.group == -1 && q.token == "b");
		q.kickedOff();
		CHECK(!q.keepAfterLeaving());
		q = {};
		q.token = "c";                 // a series: the same token again after its first game
		q.repeated();                  // twice before the kickoff changes nothing
		q.kickedOff();
		q.post = true;
		q.repeated();
		CHECK(q.keepAfterLeaving() && !q.post);
		q.kickedOff();
		CHECK(!q.keepAfterLeaving());
		q = {};
		q.token = "d";                 // the next game came without the menu in between
		q.kickedOff();
		q.post = true;
		q.repeated();
		q.kickedOff();
		CHECK(!q.post && !q.keepAfterLeaving());
	}
	testBinds();
	testCoop();
	testReport();
	testNextMatch();
	testKeys();
	testCaster();
	testUObj();
	testGameMenu();
	testTitleFx();
	testStill();
	{  // the scene behind the menu: the car stands, drives off or drives in, and never slides
		using namespace scene;
		Pose a, side = a, b;
		side.yaw -= 40, side.front += 40;  // the camera goes around the same car
		b.x = 0, b.y = 1500;
		CHECK(sameSpot(a, side) && !sameSpot(a, b));
		Director d;
		d.start(a);
		CHECK(d.at(1000).move.along == 0 && d.at(1000).dip == 0);
		d.shot(side, 1000, 1000, false);
		auto f = d.at(1500);
		CHECK(!f.cut && f.dip == 0 && f.move.along == 0 && f.pose.yaw < a.yaw && f.pose.yaw > side.yaw);
		// another place: not one step of the way between them, and only seen in the dark
		d.shot(b, 3000, 1000, false);
		bool cut = false, between = false;
		for (int t = 3000; t < 3700; t += 7) {
			f = d.at(t);
			if (f.cut) {
				cut = true;
				CHECK(f.dip > .9f);
			}
			between = between || !(f.pose.y == a.y || f.pose.y == b.y) || f.move.along != 0;
		}
		CHECK(cut && !between && f.dip == 0 && f.pose.y == b.y);
		// Play: off with the boost, in at the next place, there without a jump
		d.go(5000);
		d.shot(a, 5010, 1000, false);
		float along = 0;
		bool jump = false, boost = false;
		cut = false;
		for (int t = 5000; t < 7300; t += 8) {
			f = d.at(t);
			if (f.cut) {
				cut = true, along = f.move.along;
				CHECK(along < -400 && f.dip > .9f);
			}
			jump = jump || f.move.along < along - .01f || f.move.along - along > 30;
			boost = boost || f.move.boost;
			along = f.move.along;
		}
		CHECK(cut && boost && !jump && f.move.along == 0 && f.move.speed == 0 && !f.move.boost && f.dip == 0 && f.pose.y == a.y);
		// off and nothing follows: it comes back on its own
		d.go(9000);
		CHECK(d.at(9500).move.along > 100 && d.at(10500).move.along > 900 && d.at(10500).dip == 0);
		for (int t = 10500; t < 16000; t += 50) f = d.at(t);
		CHECK(f.move.along == 0 && f.dip == 0 && f.pose.y == a.y);
		// a second wish in the dark counts, the first is forgotten
		d.shot(b, 20000, 1000, true);
		d.shot(side, 20050, 1000, false);
		for (int t = 20050; t < 21000; t += 10) f = d.at(t);
		CHECK(f.pose.y == side.y && f.move.along == 0);
		Pose wall;
		wall.x = 0, wall.y = -4200, wall.yaw = 0, wall.front = 0;  // nose to the middle, its back to the goal
		const std::vector<stage::V3> bar{{-50, -10, 0}, {-50, 10, 0}, {150, -10, 0}, {150, 10, 0}};
		const auto seen = stage::inFront(bar, {0, 0, 0}, {1, 0, 0}, 10);
		bool front = seen.size() > 3;
		for (auto& p : seen) front = front && p.x > 9.99f && p.x < 150.01f;
		CHECK(front && stage::inFront(bar, {200, 0, 0}, {1, 0, 0}, 10).empty() && stage::inFront(bar, {-99, 0, 0}, {1, 0, 0}, 10).size() == 4);
		CHECK(runUp(wall) > 300 && runUp(wall) < 500 && runUp(a) <= 1000);
	}
	{  // the hub inside Rocket League: a picture part that does not fit its page is never taken
		ingame::FrameHead f{ingame::kMagic, 0, 0, 1920, 1080, 1920, 1080, 1, 0.0};
		CHECK(sizeof f == 40 && ingame::validHead(f));
		auto bad = [&](auto change) {
			ingame::FrameHead g = f;
			change(g);
			return !ingame::validHead(g);
		};
		CHECK(bad([](auto& g) { g.magic = 1; }));
		CHECK(bad([](auto& g) { g.x = 1; }));
		CHECK(bad([](auto& g) { g.h = 0; }));
		CHECK(bad([](auto& g) { g.w = g.pageW = 5000; }));
		CHECK(bad([](auto& g) { g.w = 10, g.x = 0xFFFFFFFFu; }));
		f.magic = ingame::kTexture;
		CHECK(ingame::validHead(f));
	}
	{
		auto b = parseMenuBinds("bind F2 \"togglemenu settings\"\n  bind F6 \"togglemenu console2; \"\r\nbind W \"togglemenu x\"\nbind F3 \"say hi\"\nbind F13 \"togglemenu y\"\n");
		CHECK(b.size() == 2 && b[0].vk == 0x71 && b[0].command == "togglemenu settings" && b[1].vk == 0x75 && b[1].command == "togglemenu console2");
		CHECK(parseMenuBinds("").size() == 2);  // no file: BakkesMod's defaults
	}
	{
		// your picture on the scoreboard: only in the white frame of your row, never on a white banner
		const int w = 260, h = 864;
		std::vector<uint32_t> px;
		auto fill = [&](int x0, int y0, int x1, int y1, uint32_t col) {
			for (int y = y0; y < y1; ++y)
				for (int x = x0; x < x1; ++x) px[y * w + x] = col;
		};
		auto find = [&] { return findPortrait(px.data(), w, h, 34, 63); };
		px.assign(w * h, 0xFF101010);
		CHECK(find().side == 0);
		fill(200, 0, 246, 44, 0xFFEEEAE6);  // the goal banner's white part at the top
		CHECK(find().side == 0);
		fill(83, 495, 128, 540, 0xFFF07030);  // the opponent's row: an orange frame
		CHECK(find().side == 0);
		fill(83, 373, 128, 418, 0xFFFFFFFF);  // your row
		fill(86, 376, 125, 415, 0xFF102080);
		const PortraitBox b = find();
		CHECK(b.side >= 38 && b.side <= 42 && b.x >= 83 && b.x <= 87 && b.y == 375);
		fill(b.x, b.y, b.x + b.side, b.y + b.side, 0xFF806040);  // the picture is drawn: the frame is still found there
		CHECK(find().x == b.x && find().y == b.y);
	}
	testDepth();
	{
		// the game stands still: which part of ours it was in, and a picture of its threads
		namespace fz = rlcc::freeze;
		CHECK(fz::text(14.2, nullptr, "", nullptr, 0) == "Rocket League has stood still for 14 s: the game in its own code, drawing in its own code, our lock free");
		CHECK(fz::text(12, "a command", "board", "our drawing", 1) == "Rocket League has stood still for 12 s: the game in a command, last command board, drawing in our drawing, our lock held");
		const auto dir = std::filesystem::temp_directory_path() / ("rlcc-freeze-" + std::to_string(std::rand()));
		std::filesystem::create_directories(dir);
		std::recursive_mutex mx;
		auto read = [&] { return rlcc::readText(dir / L"freeze.txt").value_or(""); };
		auto wait = [&](const char* what) {
			for (int i = 0; i < 100 && read().find(what) == std::string::npos; i++) std::this_thread::sleep_for(std::chrono::milliseconds(50));
			return read().find(what) != std::string::npos;
		};
		fz::start(dir, &mx, 240);
		std::this_thread::sleep_for(std::chrono::milliseconds(500));
		CHECK(read().empty());  // no tick yet: the game is not there, nothing stands still
		fz::tick();
		{
			fz::Step a(fz::Game, "tick");
			fz::Step b(fz::Game, "a command", "board");
			std::lock_guard<std::recursive_mutex> lk(mx);
			CHECK(wait("the game in a command, last command board, drawing in its own code, our lock held"));
		}
		CHECK(fz::g_place[fz::Game].part.load() == nullptr);
		fz::tick();
		CHECK(wait("it went on after"));
		fz::stop();
		std::error_code ec;
		CHECK(std::filesystem::file_size(dir / L"freeze.dmp", ec) > 10000);
		std::filesystem::remove_all(dir, ec);
	}
	std::printf("rlcc_selftest: %d passed, %d failed\n", passed, failed);
	return failed ? 1 : 0;
}
