// The showroom stage (game thread): in freeplay the car stands on a turntable in a fixed spot, the camera looks at
// it from a little above (3/4 front view) and keeps it in the middle of the screen part left of the editor.
// Everything comes back when it ends: the car's place, speed and turn, the ball's too.
//
// Holding the car: the SDK has no "freeze this car" that is known to work with a turning car, so the plugin sets the
// car's place, turn and speed itself, on every physics step (Car_TA.SetVehicleInput, 120 times a second, before
// the step) and once more every frame. Only the height is left to the game, so the wheels stand on the floor at the
// car's own ride height. The same hook clears the driving input, so a controller can not drive the car away while
// the editor is open (keyboard and mouse are kept from the game by ShouldBlockInput).
//
// The camera: Rocket League's camera computes its view every frame and stores it in Camera.CameraCache through
// Engine.Camera.FillCameraCache; the renderer draws what is in that cache. SetPOV (and GetPOV) work on the camera's
// ViewTarget.POV instead, which is only the input of the next update, so it changes nothing on screen (tested:
// SetPOV/SetLocation/SetViewTarget/shake offsets after every camera function, and the function's parameters, which
// are empty for this native call). So after FillCameraCache the plugin writes its view straight into CameraCache.POV.
// The cache's place in the camera object is not in the SDK: it is found once per camera object, as the copy of the
// game's POV that sits 0x4c bytes before ViewTarget.POV (UE3: CameraCache, LastFrameCameraCache, ViewTarget{Target,
// Controller, POV}). Reads and writes are guarded; if the layout is not found the showroom keeps the game's camera.
// How far the view turns so the car lands left of the editor is measured every frame (the canvas projects the car's
// middle with the view that was drawn) and corrected, so it works with any FOV rule, aspect ratio and UI scale.
//
// The platform, the dim and the light are drawn by the render thread (showroom_ui.cpp) from points projected here.
#include "imgui.h"

#include "plugin.h"
#include "perf.h"

#include <cmath>
#include <cstring>

#include <windows.h>

#include "bakkesmod/wrappers/includes.h"

namespace rlcc {

namespace {
// copy without crashing on memory that can not be read
bool safeRead(const void* from, void* to, size_t n) {
	__try {
		std::memcpy(to, from, n);
		return true;
	} __except (EXCEPTION_EXECUTE_HANDLER) {
		return false;
	}
}
bool safeWrite(void* to, const void* from, size_t n) {
	__try {
		std::memcpy(to, from, n);
		return true;
	} __except (EXCEPTION_EXECUTE_HANDLER) {
		return false;
	}
}
bool samePov(const unsigned char* m, const POV& p) {
	float f[3];
	int r[2];
	std::memcpy(f, m, 12);
	std::memcpy(r, m + 12, 8);
	return std::fabs(f[0] - p.location.X) < 0.5f && std::fabs(f[1] - p.location.Y) < 0.5f && std::fabs(f[2] - p.location.Z) < 0.5f && r[0] == p.rotation.Pitch &&
	       r[1] == p.rotation.Yaw;
}
// the floor under the car's middle: on the blue half, the camera looks from the middle of the pitch towards the blue
// goal, so the ball (parked on the centre spot) is behind the camera
const stage::V3 kSpotStage{0.f, -2300.f, 0.f};
constexpr float kCamYaw = 90.f;     // direction from the car to the camera
constexpr float kFov = 55.f;        // a little long, like a garage photo
constexpr float kLift = 12.f;       // the hub's scene: this far above the pitch (grass is up to 10 high)
constexpr float kTravel = 12.f;     // never more than this is taken from a wheel's springs
constexpr float kRestZ = 22.f;      // dropped from here when placed; the suspension finds the ride height
const Vector kBallPark(0.f, 0.f, 93.f);
const char* kInputHook = "Function TAGame.Car_TA.SetVehicleInput";
// the camera's last step every frame: it stores the view that is drawn in CameraCache
const char* kCameraHook = "Function Engine.Camera.FillCameraCache";
constexpr size_t kCacheToViewTarget = 0x4c;  // CameraCache.POV -> ViewTarget.POV (UE3 Camera layout)
constexpr size_t kScanBytes = 0x1000;

Vector vec(stage::V3 v) { return Vector(v.x, v.y, v.z); }
}  // namespace

stage::V3 RLCareerCore::spot() const { return igScene_ ? stage::V3{igPose_.x, igPose_.y, 0.f} : kSpotStage; }
float RLCareerCore::carYaw() const { return kCamYaw + (igScene_ ? igPose_.yaw : 0.f) - stage::kFrontAngle + spin_; }

void RLCareerCore::setShowroom(bool on) {
	if (on && !gameWrapper->IsInFreeplay()) {
		std::lock_guard<std::recursive_mutex> lk(mx_);
		liveWhy_ = tr("Showroom nur im Freeplay", "Showroom only in freeplay");
		return;
	}
	if (on == showroom_) return;
	if (on) {
		CarWrapper car = gameWrapper->GetLocalCar();
		if (car.IsNull()) return;  // tick() tries again while the editor wants it
		// keep what is put back at the end
		savedCar_ = Saved{};
		savedCar_.ok = true;
		savedCar_.who = car.memory_address;
		savedCar_.loc = car.GetLocation();
		savedCar_.rot = car.GetRotation();
		savedCar_.vel = car.GetVelocity();
		savedCar_.ang = car.GetAngularVelocity();
		savedBall_ = Saved{};
		ServerWrapper sw = gameWrapper->GetGameEventAsServer();
		if (!sw.IsNull()) {
			BallWrapper ball = sw.GetBall();
			if (!ball.IsNull()) {
				savedBall_.ok = true;
				savedBall_.who = ball.memory_address;
				savedBall_.loc = ball.GetLocation();
				savedBall_.rot = ball.GetRotation();
				savedBall_.vel = ball.GetVelocity();
				savedBall_.ang = ball.GetAngularVelocity();
			}
		}
		fitStage(car);
		dist_ = 0.f;  // jump to the right distance at once
		tanHalf_ = 0.f;
		showroom_ = true;
		showroomLast_ = nowMs();
		{
			std::lock_guard<std::recursive_mutex> lk(mx_);
			if (liveWhy_ == tr("Showroom nur im Freeplay", "Showroom only in freeplay")) liveWhy_.clear();
		}
		car.SetLocation(Vector(spot().x, spot().y, kRestZ));
		car.SetVelocity(Vector(0.f, 0.f, 0.f));
		holdCar(car);
		if (!cameraHooked_) {
			gameWrapper->HookEventPost(kCameraHook, [this](std::string) { writeCameraCache(); });
			cameraHooked_ = true;
		}
	} else {
		showroom_ = false;
		if (igScene_ && gameWrapper->IsInFreeplay()) {
			CarWrapper stiff = gameWrapper->GetLocalCar();
			if (!stiff.IsNull()) stiffWheels(stiff, true);
		}
		if (cameraHooked_) {
			gameWrapper->UnhookEventPost(kCameraHook);
			cameraHooked_ = false;
		}
		if (gameWrapper->IsInFreeplay()) {
			CarWrapper car = gameWrapper->GetLocalCar();
			if (!car.IsNull()) {
				car.ForceBoost(false);
				if (igScene_) hideBallArrow(car, false);
				if (savedCar_.ok && savedCar_.who == car.memory_address) {
					car.SetLocation(savedCar_.loc);
					car.SetRotation(savedCar_.rot);
					car.SetVelocity(savedCar_.vel);
					car.SetAngularVelocity(savedCar_.ang, false);
				}
			}
			ServerWrapper sw = gameWrapper->GetGameEventAsServer();
			BallWrapper ball = sw.IsNull() ? BallWrapper(0) : sw.GetBall();
			if (!ball.IsNull() && savedBall_.ok && savedBall_.who == ball.memory_address) {
				ball.SetLocation(savedBall_.loc);
				ball.SetRotation(savedBall_.rot);
				ball.SetVelocity(savedBall_.vel);
				ball.SetAngularVelocity(savedBall_.ang, false);
			}
		}
		savedCar_ = Saved{};
		savedBall_ = Saved{};
		showroomBoost_ = false;
		std::lock_guard<std::mutex> lk(stageMx_);
		stageShot_.valid = false;
	}
	updateInputHook();
}

/** the car's size and wheels: the platform, the outline over it and the camera fit them */
void RLCareerCore::fitStage(CarWrapper& car) {
	Vector e = car.GetLocalCollisionExtent(), o = car.GetLocalCollisionOffset();
	stageCar_ = car.memory_address;
	stageExtent_ = e;
	half_ = stage::hitboxHalf({e.X, e.Y, e.Z});
	offset_ = (std::fabs(o.X) + std::fabs(o.Z) > 0.5f) ? stage::V3{o.X, o.Y, o.Z} : stage::V3{13.9f, 0.f, 20.8f};
	radius_ = stage::platformRadius(half_);
	// the wheels (for the car's outline over the platform); an Octane's layout if the game gives none
	wheels_.clear();
	VehicleSimWrapper sim = car.GetVehicleSim();
	if (!sim.IsNull()) {
		ArrayWrapper<WheelWrapper> ws = sim.GetWheels();
		for (int i = 0; i < ws.Count(); i++) {
			WheelWrapper w = ws.Get(i);
			if (w.IsNull()) continue;
			Vector p = w.GetLocalRestPosition();
			float r = w.GetWheelRadius();
			if (r > 2.f && r < 60.f && std::fabs(p.X) < 200.f && std::fabs(p.Y) < 200.f) wheels_.push_back({p.X, p.Y, p.Z, igScene_ ? r * .92f : r});
		}
	}
	if (wheels_.size() < 3) wheels_ = stage::defaultWheels(offset_, half_);
}

void RLCareerCore::toggleShowroom() {
	bool on = !showroom_;
	showroomWant_ = on;  // outside freeplay: it starts when freeplay is ready
	gameWrapper->Execute([this, on](GameWrapper*) { setShowroom(on); });
}

void RLCareerCore::setShowroomWanted(bool on) {
	{
		std::lock_guard<std::recursive_mutex> lk(mx_);
		showroomWant_ = on;
	}
	setShowroom(on);
}

void RLCareerCore::updateInputHook() {
	bool want = !unloading_ && gameWrapper->IsInFreeplay() && (showroom_ || blockInputNow_);
	if (want == inputHooked_) return;
	if (want)
		gameWrapper->HookEventWithCaller<CarWrapper>(kInputHook, [this](CarWrapper car, void* params, std::string) { onVehicleInput(car, params); });
	else
		gameWrapper->UnhookEvent(kInputHook);
	inputHooked_ = want;
}

void RLCareerCore::onVehicleInput(CarWrapper car, void* params) {
	perf::Scope t(perf::Input);
	if (!params || car.IsNull() || !(showroom_ || blockInputNow_)) return;
	CarWrapper me = gameWrapper->GetLocalCar();
	if (me.IsNull() || me.memory_address != car.memory_address) return;
	// the call's first parameter is the car's input for this step: nothing pressed (boost when asked for flames)
	ControllerInput* in = static_cast<ControllerInput*>(params);
	std::memset(in, 0, sizeof(ControllerInput));
	if (showroom_ && showroomBoost_) {
		in->ActivateBoost = 1;
		in->HoldingBoost = 1;
	}
	if (showroom_ && igScene_) in->Throttle = igMove_.throttle;
	if (showroom_) holdCar(car);
}

/**
 * In the hub's scene car and platform stand a little above the pitch: the blades of grass would reach over the platform
 * and cover the tyres. Hanging in the air a car's wheels drop out of it by its springs' travel, so that is taken
 * away: every wheel keeps to where all of them stand on one level. Given back when the scene ends (loose), each wheel
 * what it had: a car on other springs than its own drives and lands differently.
 * @returns how high the car's origin is over the level its wheels stand on
 */
float RLCareerCore::stiffWheels(CarWrapper& car, bool loose) {
	float low = 0.f;
	VehicleSimWrapper sim = car.GetVehicleSim();
	if (sim.IsNull()) return 0.f;
	ArrayWrapper<WheelWrapper> ws = sim.GetWheels();
	const int n = std::min(ws.Count(), 8);
	auto reach = [](WheelWrapper& w) { return w.GetWheelRadius() - w.GetLocalRestPosition().Z; };  // from the origin down to where it touches
	for (int i = 0; i < n; i++) {
		WheelWrapper w = ws.Get(i);
		if (!w.IsNull() && reach(w) > 4.f && reach(w) < 80.f) low = std::max(low, reach(w));
	}
	for (int i = 0; i < n; i++) {
		WheelWrapper w = ws.Get(i);
		if (w.IsNull()) continue;
		const auto own = wheelTravel_.find(w.memory_address);
		if (loose) {
			if (own != wheelTravel_.end()) w.SetSuspensionTravel(own->second);
			continue;
		}
		if (own == wheelTravel_.end()) wheelTravel_[w.memory_address] = w.GetSuspensionTravel();
		const float want = std::max(0.f, std::min(kTravel, low - reach(w)));
		if (std::fabs(w.GetSuspensionTravel() - want) > .001f) w.SetSuspensionTravel(want);
	}
	if (loose) wheelTravel_.clear();
	return low;
}

void RLCareerCore::holdCar(CarWrapper& car) {
	float yaw = carYaw();
	// the hitbox's middle stays over the spot while the car turns (the car turns about its origin)
	stage::V2 off = stage::turn({offset_.x, offset_.y}, yaw);
	Vector loc = car.GetLocation();
	igCarZ_ = loc.Z;
	float z = (loc.Z < 4.f || loc.Z > 80.f) ? kRestZ : loc.Z;
	const float ride = igScene_ ? stiffWheels(car, false) : 0.f;
	const bool up = ride > 0.f;
	if (up) z = kLift + ride;
	// on its way in or out: that far along its nose, as fast as it is there, so the wheels turn
	const stage::V2 nose = stage::turn({1.f, 0.f}, yaw);
	const float along = igScene_ ? igMove_.along : 0.f, speed = igScene_ ? igMove_.speed : 0.f;
	car.SetLocation(Vector(spot().x - off.x + nose.x * along, spot().y - off.y + nose.y * along, z));
	car.SetRotation(Rotator(0, stage::toUnrealAngle(yaw), 0));
	Vector v = car.GetVelocity();
	float down = std::max(-500.f, std::min(60.f, v.Z));
	// the hub's scene starts right after loading, the car may still hang in the air asleep: push it onto its wheels
	igGround_ = car.GetbOnGround() != 0;
	if (up) down = 0.f;
	else if (igScene_ && (nowMs() - igSceneAt_ < 2500 || !igGround_)) down = std::min(down, -120.f);
	if (igScene_) hideBallArrow(car, true);
	car.SetVelocity(Vector(nose.x * speed, nose.y * speed, down));
	car.SetAngularVelocity(Vector(0.f, 0.f, 0.f), false);
	if (showroomBoost_) car.ForceBoost(true);

	ServerWrapper sw = gameWrapper->GetGameEventAsServer();
	if (sw.IsNull()) return;
	BallWrapper ball = sw.GetBall();
	if (ball.IsNull()) return;
	Vector ballAt = kBallPark;
	if (igScene_) {
		// not part of the picture: behind the camera
		const float d = (kCamYaw + igPose_.yaw + igOrbit_) * stage::kPi / 180.f, r = dist_ + 1400.f;
		ballAt = Vector(std::max(-3700.f, std::min(3700.f, spot().x + std::cos(d) * r)), std::max(-4700.f, std::min(4700.f, spot().y + std::sin(d) * r)), 93.f);
	}
	if (igScene_ && igPose_.ball > .01f) {
		// beside the car, as the camera sees it: rolled in from further out
		const float d = (kCamYaw + igPose_.yaw) * stage::kPi / 180.f, out = 1.f + (1.f - igPose_.ball) * 5.f;
		const float cx = std::cos(d), cy = std::sin(d);  // towards the camera
		ballAt = Vector(spot().x + (cy * igPose_.ballX) * out - cx * igPose_.ballB, spot().y + (-cx * igPose_.ballX) * out - cy * igPose_.ballB, 93.f);
	}
	ball.SetLocation(ballAt);
	ball.SetVelocity(Vector(0.f, 0.f, 0.f));
	ball.SetAngularVelocity(Vector(0.f, 0.f, 0.f), false);
}

void RLCareerCore::showroomTick() {
	if (!gameWrapper->IsInFreeplay()) return;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return;
	int64_t now = nowMs();
	float dt = std::max(0.f, std::min(0.1f, (now - showroomLast_) / 1000.f));
	showroomLast_ = now;

	// a look brings a fresh car, and its body a moment later: the stage fits the car that stands on it
	{
		const Vector e = car.GetLocalCollisionExtent();
		const bool sized = e.X > 10.f && e.Y > 10.f;
		if (sized && (car.memory_address != stageCar_ || std::fabs(e.X - stageExtent_.X) + std::fabs(e.Y - stageExtent_.Y) + std::fabs(e.Z - stageExtent_.Z) > .5f)) fitStage(car);
	}
	if (igScene_) sceneTick(now, dt);
	// the view: turns by hand (mouse, controller), the turntable, zoom
	auto take = [](std::atomic<float>& a) { return a.exchange(0.f); };
	if (resetView_.exchange(false)) {
		spin_ = 0.f;
		elev_ = stage::kDefaultElevation;
		zoom_ = 1.f;
		userAt_ = 0;
	}
	float py = padYaw_.load(), pe = padElev_.load(), pz = padZoom_.load();
	spin_ += take(userSpin_) + py * 90.f * dt;
	elev_ = stage::clampElevation(elev_ + take(userElev_) + pe * 30.f * dt);
	zoom_ = stage::clampZoom(zoom_ * std::exp(take(userZoom_) + pz * 0.9f * dt));
	bool byHand = userHolding_ || py != 0.f || pe != 0.f || now - userAt_.load() < 2500;
	if (autoRotate_ && !byHand && !igScene_) {
		CVarWrapper sp = cvarManager->getCvar("rlcc_showroom_speed");
		spin_ += (sp.IsNull() ? 7.f : sp.getFloatValue()) * dt;
	}
	spin_ = stage::wrapDeg(spin_);

	// framing: the car in the middle of what the editor leaves free
	float left = editorLeft_.load();
	if (tanHalf_ <= 0.f) tanHalf_ = std::tan((igScene_ ? igPose_.fov : kFov) * 0.5f * stage::kPi / 180.f);
	if (igScene_) left = 0.62f;  // the hub's menu stands on the left, the car right of the middle
	shift_ = stage::framingShift(igScene_ ? igPose_.carX : stage::freeCenterNdc(left), tanHalf_);
	float height = offset_.z + half_.z + kRestZ;
	float want = stage::stageDistance(radius_, height, tanHalf_, aspect_, std::max(0.2f, left), zoom_);
	if (igScene_) want *= igPose_.away;
	dist_ = dist_ <= 0.f || igScene_ ? want : dist_ + (want - dist_) * std::min(1.f, dt * 8.f);

	holdCar(car);  // also here, in case the physics hook does not run
}

void RLCareerCore::writeCameraCache() {
	perf::Scope t(perf::Camera);
	if (!showroom_ || dist_ <= 0.f || !gameWrapper->IsInFreeplay()) return;
	CameraWrapper cam = gameWrapper->GetCamera();
	if (cam.IsNull()) return;
	unsigned char* base = reinterpret_cast<unsigned char*>(cam.memory_address);
	if (camWho_ != cam.memory_address) {
		// a new camera object: find its cache while it still holds the game's own view (before the first write)
		int64_t now = nowMs();
		if (now - camScanAt_ < 500) return;
		camScanAt_ = now;
		camCacheOff_ = 0;
		POV p = cam.GetPOV();
		std::vector<unsigned char> mem(kScanBytes);
		if (safeRead(base, mem.data(), mem.size()))
			for (size_t o = 0x100; o + kCacheToViewTarget + sizeof(POV) <= mem.size(); o += 4)
				if (samePov(&mem[o], p) && samePov(&mem[o + kCacheToViewTarget], p)) {
					camCacheOff_ = o;
					break;
				}
		if (!camCacheOff_) {
			logLine("showroom: camera view not found, keeping the game's camera");
			return;
		}
		camWho_ = cam.memory_address;
	}
	if (!camCacheOff_) return;
	float fov = 0.f;  // still a view there? (a camera object of another layout would not pass)
	if (!safeRead(base + camCacheOff_ + 24, &fov, 4) || !(fov > 1.f && fov < 179.f)) return;

	stage::V3 target = stageTarget();
	stage::V3 eye = stage::orbitPoint(target, kCamYaw + (igScene_ ? camYawNow() : 0.f), elev_, dist_);
	float pitch = 0, yaw = 0;
	stage::lookAt(eye, target, &pitch, &yaw);
	yaw += shift_ * 180.f / stage::kPi;  // turned right: the car moves left
	if (igScene_) pitch += std::atan(igPose_.carY * tanHalf_ * aspect_) * 180.f / stage::kPi;  // up: the car stands lower
	{
		const float a = pitch * stage::kPi / 180.f, b = yaw * stage::kPi / 180.f;
		igEye_ = eye;
		igFwd_ = {std::cos(a) * std::cos(b), std::cos(a) * std::sin(b), std::sin(a)};
	}
	POV pov;
	pov.location = vec(eye);
	pov.rotation = Rotator(stage::toUnrealAngle(pitch), stage::toUnrealAngle(yaw), 0);
	pov.FOV = igScene_ ? igPose_.fov : kFov;
	if (igScene_ && igAway_) {
		// the background stands still as a picture: the game looks at nothing, far under the arena
		pov.location = Vector(0.f, 0.f, -30000.f), pov.rotation = Rotator(-16384, 0, 0), pov.FOV = 5.f;
		safeWrite(base + camCacheOff_, &pov, sizeof(POV));
		return;
	}
	if (safeWrite(base + camCacheOff_, &pov, sizeof(POV))) {
		appliedShift_ = shift_;
		camWrittenAt_ = nowMs();
	}
}

stage::V3 RLCareerCore::stageTarget() const { return {spot().x, spot().y, (offset_.z + half_.z + kRestZ) * 0.45f + stageLift()}; }
float RLCareerCore::stageLift() const { return igScene_ ? kLift : 0.f; }

void RLCareerCore::drawStageCanvas(CanvasWrapper canvas) {
	if (!showroom_ || dist_ <= 0.f || (igScene_ && igAway_)) return;
	CarWrapper car = gameWrapper->GetLocalCar();
	if (car.IsNull()) return;
	Vector2 size = canvas.GetSize();
	if (size.X <= 0 || size.Y <= 0) return;
	aspect_ = static_cast<float>(size.Y) / static_cast<float>(size.X);
	auto P = [&](stage::V3 p) {
		Vector2F s = canvas.ProjectF(vec(p));
		return stage::V2{s.X, s.Y};
	};

	stage::Shot shot;
	shot.valid = true;
	shot.at = nowMs();
	shot.cw = static_cast<float>(size.X);
	shot.ch = static_cast<float>(size.Y);
	stage::V3 target = stageTarget();
	shot.target = P(target);
	// where the car really landed: corrects the framing for the game's FOV rule (only with our view on screen)
	if (shot.at - camWrittenAt_.load() < 250) tanHalf_ = stage::updateTanHalf(tanHalf_, appliedShift_, shot.target.x / shot.cw * 2.f - 1.f);

	float yaw = carYaw();
	Vector cl = car.GetLocation();
	const float top = spot().z + stageLift();
	if (!igScene_ || igMove_.along == 0.f) {
		for (auto& c : stage::carShape({cl.X, cl.Y, cl.Z}, yaw, offset_, half_, wheels_, top, &shot.pieces)) shot.box.push_back(P(c));
		shot.rest = shot.box;
	} else {
		// on its way: it comes past the camera, and a point behind the camera has no place on the screen
		std::vector<int> pieces;
		const std::vector<stage::V3> body = stage::carShape({cl.X, cl.Y, cl.Z}, yaw, offset_, half_, wheels_, top, &pieces);
		size_t at = 0;
		for (int n : pieces) {
			if (n <= 0 || at + static_cast<size_t>(n) > body.size()) break;
			const auto part = stage::inFront(std::vector<stage::V3>(body.begin() + at, body.begin() + at + n), igEye_, igFwd_, 12.f);
			at += static_cast<size_t>(n);
			if (part.size() < 3) continue;
			for (auto& c : part) shot.box.push_back(P(c));
			shot.pieces.push_back(static_cast<int>(part.size()));
		}
		const stage::V2 off = stage::turn({offset_.x, offset_.y}, yaw);
		std::vector<int> none;
		for (auto& c : stage::carShape({spot().x - off.x, spot().y - off.y, cl.Z}, yaw, offset_, half_, wheels_, top, &none)) shot.rest.push_back(P(c));
	}

	const float R = radius_;
	const int segs = 72;
	// the hub's scene: a rounded square under the car, turned with it (a superellipse); otherwise the round turntable
	auto side = [&](float deg) {
		if (!igScene_) return 1.f;
		const float a = (deg - yaw) * stage::kPi / 180.f;
		return 1.02f / std::pow(std::pow(std::fabs(std::cos(a)), 9.f) + std::pow(std::fabs(std::sin(a)), 9.f), 1.f / 9.f);
	};
	shot.segs = segs;
	stage::V3 c = spot();
	c.z = top;
	shot.center = P(c);
	for (float r : stage::platformRadii())
		for (int k = 0; k < segs; k++) shot.rings.push_back(P(stage::ringPoint(c, R * r * side(k * 360.f / segs), k * 360.f / segs)));
	stage::V3 eye = stage::orbitPoint(target, kCamYaw + (igScene_ ? camYawNow() : 0.f), elev_, dist_);
	{
		// three points of a level around the car, and how far away each is: enough to know its depth everywhere
		auto level = [&](float z) {
		depth::Point pt[3];
		bool seen = true;
		for (int i = 0; i < 3 && seen; i++) {
			const stage::V3 p = stage::ringPoint({c.x, c.y, z}, R * .8f, kCamYaw + (igScene_ ? camYawNow() : 0.f) + 30.f + i * 120.f);
			const float away = (p.x - igEye_.x) * igFwd_.x + (p.y - igEye_.y) * igFwd_.y + (p.z - igEye_.z) * igFwd_.z;
			const stage::V2 s = P(p);
			seen = away > 20.f;
			pt[i] = {s.x, s.y, 1.f / std::max(1.f, away)};
		}
		return seen ? depth::floorOf(pt, igEye_.z - z) : depth::Floor{};
		};
		shot.floor = level(spot().z), shot.top = level(c.z);
	}
	stage::V3 low{c.x, c.y, igScene_ ? spot().z : c.z - stage::kLipDepth};
	for (int k = 0; k < segs; k++) {
		shot.lip.push_back(P(stage::ringPoint(low, R * side(k * 360.f / segs), k * 360.f / segs)));
		float mid = (k + 0.5f) * 360.f / segs * stage::kPi / 180.f;
		shot.facing.push_back(igScene_ || std::cos(mid) * (eye.x - c.x) + std::sin(mid) * (eye.y - c.y) > 0 ? 1 : 0);
	}
	// tick marks around the rim turn with the car: a turntable
	for (int k = 0; k < 36 && !igScene_; k++) {
		float a = yaw + k * 10.f;
		bool major = k % 3 == 0;
		float r0 = R * (major ? 0.84f : 0.875f), r1 = R * 0.93f, w = major ? 0.55f : 0.35f;
		shot.ticks.push_back(P(stage::ringPoint(c, r0, a - w)));
		shot.ticks.push_back(P(stage::ringPoint(c, r1, a - w)));
		shot.ticks.push_back(P(stage::ringPoint(c, r1, a + w)));
		shot.ticks.push_back(P(stage::ringPoint(c, r0, a + w)));
		shot.major.push_back(major ? 1 : 0);
	}
	std::lock_guard<std::mutex> lk(stageMx_);
	stageShot_ = std::move(shot);
}

}  // namespace rlcc
