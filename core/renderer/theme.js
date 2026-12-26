"use strict";

/**
 * The look of the core UI: dark graphite, one gold accent, light buttons, calm type.
 * Everything is a token (CSS variable). The career skin (plugin career-ui) maps the game's own
 * tokens onto these, so the game's screens and the core's screens share one look.
 */
const TOKENS = `
:host {
  --rlc-font: "Segoe UI Variable Display", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
  --rlc-font-num: "Bahnschrift", "Segoe UI Variable Display", "Segoe UI", sans-serif;

  --rlc-bg: #0b0d11;
  --rlc-bg-2: #101318;
  --rlc-surface: rgba(21, 24, 30, 0.9);
  --rlc-surface-solid: #15181e;
  --rlc-surface-2: #1c2027;
  --rlc-surface-3: #252a32;
  --rlc-line: rgba(255, 255, 255, 0.07);
  --rlc-line-2: rgba(255, 255, 255, 0.13);
  --rlc-text: #f3f3f5;
  --rlc-text-dim: #a3a6ad;
  --rlc-text-faint: #6d7179;

  --rlc-gold: #e5b453;
  --rlc-gold-2: #f2cf83;
  --rlc-gold-ink: #1c1406;
  --rlc-gold-soft: rgba(229, 180, 83, 0.14);
  --rlc-light: #e8e8eb;
  --rlc-light-ink: #111216;
  --rlc-ok: #4fc883;
  --rlc-warn: #e5b453;
  --rlc-bad: #e8665f;

  --rlc-radius: 20px;
  --rlc-radius-sm: 12px;
  --rlc-gap: 18px;
  --rlc-focus: 0 0 0 2px var(--rlc-bg), 0 0 0 4px var(--rlc-gold);
  --rlc-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
  --rlc-speed: 160ms;

  --rlc-header-h: 84px;
  --rlc-tabs-h: 66px;
  --rlc-hints-h: 50px;
  --rlc-pad-x: 56px;
}
`;

const BASE = `
* { box-sizing: border-box; }
/* one scrollbar everywhere: thin, no arrow buttons */
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 5px; border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-thumb:hover { background-color: rgba(255,255,255,.2); }
:host { all: initial; font-family: var(--rlc-font); color: var(--rlc-text); -webkit-font-smoothing: antialiased; }
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus { outline: none; }
:focus-visible { box-shadow: var(--rlc-focus) !important; }
.rlc-icon { flex: none; }
.gp-focus { box-shadow: var(--rlc-focus) !important; }
.rlc-chrome-min .rlc-nav,.rlc-chrome-min .rlc-bumper{visibility:hidden!important;pointer-events:none!important}
.rlc-nav-item.gp-focus { box-shadow: none !important; color: var(--rlc-text); background: none !important; }
.rlc-nav-item.gp-focus:not(.active)::after { content: ""; position: absolute; left: 18px; right: 18px; bottom: 0; height: 3px; border-radius: 3px 3px 0 0; background: rgba(229,180,83,.4); }
:host(:not(.keys)) .gp-focus, :host(:not(.keys)) .rlc-nav-item.gp-focus { box-shadow: none !important; }
.num { font-family: var(--rlc-font-num); font-variant-numeric: tabular-nums; }

/* ---------- header ---------- */
.rlc-chrome { position: fixed; left: 0; right: 0; top: 0; pointer-events: none; z-index: 2; }
.rlc-chrome.hidden { display: none; }
.rlc-header {
  pointer-events: auto; height: var(--rlc-header-h); padding: 0 clamp(14px, 1.8vw, var(--rlc-pad-x)) 0 clamp(10px, 1.2vw, calc(var(--rlc-pad-x) - 12px));
  display: flex; align-items: center; gap: clamp(8px, 1.2vw, 20px);
  background: transparent;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.55);
}
.rlc-ident-slot { display: flex; align-items: center; min-width: 0; }
.rlc-brand { font-weight: 800; font-size: 20px; letter-spacing: -.01em; }
.rlc-brand b { color: var(--rlc-gold); }

.rlc-nav { display: flex; align-items: stretch; gap: 6px; height: 100%; }
.rlc-nav-item {
  position: relative; display: flex; align-items: center; gap: 10px; height: 100%;
  padding: 0 16px; border: 0; background: transparent; color: var(--rlc-text-dim);
  font-size: 15px; font-weight: 500; letter-spacing: .005em; white-space: nowrap;
  transition: color var(--rlc-speed);
}
.rlc-nav-item:hover { color: var(--rlc-text); }
.rlc-nav-item .rlc-icon { opacity: .85; }
.rlc-nav-item.active { color: var(--rlc-text); font-weight: 650; }
.rlc-nav-item.active .rlc-icon { color: var(--rlc-gold); opacity: 1; }
.rlc-nav-item.active::after {
  content: ""; position: absolute; left: 14px; right: 14px; bottom: -1px; height: 3px; border-radius: 3px 3px 0 0;
  background: var(--rlc-gold); box-shadow: 0 0 14px rgba(229, 180, 83, .55);
}
.rlc-nav-item:focus-visible { box-shadow: none !important; outline: none; background: none; }
/* every section names itself: the icon with its name under it, like the top bar of Rocket League (players could not
   tell the icons apart); the section you are in is gold with the bar under it */
.rlc-nav { gap: 2px; min-width: 0; flex-shrink: 1; }
.rlc-nav-item { flex-direction: column; justify-content: center; gap: 3px; padding: 0 clamp(6px, 0.7vw, 11px); min-width: clamp(46px, 4.2vw, 62px); }
.rlc-nav-item.active { padding: 0 clamp(6px, 0.7vw, 11px); }
.rlc-nav-label { display: block; font-size: 11px; font-weight: 600; letter-spacing: .02em; line-height: 1; white-space: nowrap; }
.rlc-nav-item.active .rlc-nav-label { color: var(--rlc-text); font-weight: 700; }
.rlc-nav-item.active::after { left: 10px; right: 10px; }
.rlc-nav-item .badge { position: absolute; top: 50%; left: 50%; margin: -24px 0 0 4px; transform: scale(.85); transform-origin: left center; }
.rlc-nav-tip { display: none; }
:host(:not(.keys)) .rlc-nav-item.gp-focus:not(.active)::after { display: none; }

.rlc-head-right { margin-left: auto; display: flex; align-items: center; gap: clamp(8px, 0.9vw, 14px); flex-shrink: 0; }
.rlc-head-item { display: flex; align-items: center; gap: 7px; color: var(--rlc-text); font-size: 13.5px; font-weight: 600; white-space: nowrap; }
.rlc-head-item .rlc-icon { color: var(--rlc-text-dim); }
.rlc-head-sep { width: 1px; height: 24px; background: var(--rlc-line-2); }
.rlc-coin { padding: 6px 12px 6px 10px; border-radius: 999px; background: rgba(255,255,255,.05); border: 1px solid var(--rlc-line); }
.rlc-coin .rlc-icon { color: var(--rlc-gold); }
.rlc-avatar {
  position: relative; z-index: 1; width: 40px; height: 40px; border-radius: 50%; padding: 0; border: 1px solid var(--rlc-line-2);
  background: var(--rlc-surface-2) center/cover no-repeat; display: grid; place-items: center; color: var(--rlc-text-dim);
}
.rlc-avatar::after { content: ""; position: absolute; right: 0; bottom: 1px; width: 11px; height: 11px; border-radius: 50%; background: var(--rlc-ok); border: 2px solid #0b0d11; }
/* a badge on the avatar (a plugin's addAvatarBadge): "LIVE" in red with a pulsing ring */
.rlc-avatar.badged::after { display: none; }
.rlc-avatar-badge { position: absolute; left: 50%; bottom: -7px; transform: translateX(-50%); padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: .06em; line-height: 14px; white-space: nowrap; color: #fff; background: var(--rlc-surface-3); border: 2px solid #0b0d11; pointer-events: none; }
.rlc-avatar.tone-live { border-color: #ff3b3b; box-shadow: 0 0 0 2px rgba(255,59,59,.35); animation: rlc-live-ring 1.6s ease-in-out infinite; }
.rlc-avatar.tone-live .rlc-avatar-badge { background: #e5262d; }
@keyframes rlc-live-ring { 50% { box-shadow: 0 0 0 5px rgba(255,59,59,.08); } }

/* ---------- tabs (pills) ---------- */
.rlc-tabs-row { pointer-events: auto; height: var(--rlc-tabs-h); padding: 12px var(--rlc-pad-x) 0; display: flex; align-items: center; gap: 14px; }
.rlc-tabs-row.hidden { display: none; }
.rlc-tabs { display: flex; align-items: center; gap: 6px; }
.rlc-tab:not(.active) { background: rgba(255,255,255,.035); }
.rlc-tab {
  position: relative; padding: 9px 22px; border: 0; border-radius: 12px; background: transparent;
  color: var(--rlc-text-dim); font-size: 14.5px; font-weight: 550; white-space: nowrap;
}
.rlc-tab:hover { color: var(--rlc-text); background: rgba(255,255,255,.04); }
.rlc-tab.active { background: linear-gradient(180deg, #f0c773, #dca947); color: var(--rlc-gold-ink); font-weight: 700; box-shadow: 0 4px 18px rgba(229,180,83,.25); }
.rlc-tab .badge, .rlc-nav-item .badge { display: inline-grid; place-items: center; min-width: 20px; height: 20px; margin-left: 8px; padding: 0 6px; border-radius: 10px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 12px; font-weight: 800; vertical-align: 1px; box-shadow: 0 0 0 3px rgba(229,180,83,.16); }
.rlc-tab.active .badge { background: var(--rlc-gold-ink); color: var(--rlc-gold-2); box-shadow: none; }
.rlc-tab .badge.dot, .rlc-nav-item .badge.dot, .rlc-quick-item .badge.dot { min-width: 9px; width: 9px; height: 9px; padding: 0; }
.rlc-tab-hint { display: flex; gap: 6px; opacity: .8; }

/* ---------- page host ---------- */
.rlc-host {
  position: fixed; left: 0; right: 0; top: calc(var(--rlc-header-h) + var(--rlc-tabs-h)); bottom: var(--rlc-hints-h);
  overflow: auto; pointer-events: auto; padding: 22px var(--rlc-pad-x) 40px; z-index: 1;
  background: transparent;
}
.rlc-host.no-tabs { top: var(--rlc-header-h); }
/* L1/R1 beside the sections, L2/R2 beside the tabs */
.rlc-bumper { pointer-events: auto; align-self: center; display: inline-flex; padding: 0; border: 0; background: none; opacity: .8; cursor: pointer; }
.rlc-bumper:hover { opacity: 1; }
.rlc-bumper.hidden { display: none; }
.rlc-header .rlc-bumper:first-of-type { margin-left: auto; }
.rlc-header .rlc-bumper + .rlc-nav { margin-left: 4px; }
.rlc-nav + .rlc-bumper { margin-left: 4px; }
.rlc-header .rlc-key { min-width: 22px; height: 22px; padding: 0 5px; font-size: 10.5px; border-radius: 6px; }
.rlc-header .rlc-hold-key { width: 30px; height: 30px; }

/* quick navigation */
.rlc-quick { position: fixed; inset: 0; z-index: 8; pointer-events: auto; background: rgba(5, 6, 9, .55); }
.rlc-quick.hidden { display: none; }
.rlc-quick-panel {
  position: absolute; left: 0; top: 0; bottom: 0; width: 440px; display: flex; flex-direction: column;
  padding: 34px 28px calc(var(--rlc-hints-h) + 18px); background: rgba(13, 15, 20, .97); border-right: 1px solid var(--rlc-line);
  box-shadow: 30px 0 80px rgba(0,0,0,.5); backdrop-filter: blur(14px); animation: rlc-slide var(--rlc-speed) ease-out;
}
@keyframes rlc-slide { from { transform: translateX(-30px); opacity: 0; } }
.rlc-quick-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
.rlc-quick-title b { display: block; font-size: 20px; font-weight: 700; }
.rlc-quick-title span { display: block; margin-top: 2px; color: var(--rlc-text-dim); font-size: 13px; }
.rlc-quick-list { flex: 1; overflow: auto; margin: 0 -6px; padding: 0 6px; }
.rlc-quick-foot { margin: 14px -6px 0; padding: 14px 6px 0; border-top: 1px solid var(--rlc-line); display: grid; gap: 6px; }
.rlc-quick-foot.hidden { display: none; }
.rlc-quick-sec { display: flex; align-items: center; gap: 8px; margin: 16px 0 6px; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.rlc-quick-sec:first-child { margin-top: 0; }
.rlc-quick-item {
  display: flex; align-items: center; gap: 12px; width: 100%; padding: 11px 16px; border: 1px solid transparent; border-radius: 12px;
  background: none; text-align: left; font-size: 16px; font-weight: 550; color: var(--rlc-text);
}
.rlc-quick-item:hover { background: rgba(255,255,255,.05); }
.rlc-quick-item.active { color: var(--rlc-gold); }
.rlc-quick-item.gp-focus, .rlc-quick-item:focus-visible {
  border-color: rgba(229,180,83,.75); background: linear-gradient(90deg, rgba(229,180,83,.18), rgba(229,180,83,.04)); box-shadow: none !important;
}
.rlc-quick-item .name { flex: 1; }
.rlc-quick-item .badge { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
/* ---------- held buttons in the header: L2 (quick navigation) and △ (side panel) ---------- */
.rlc-hold { pointer-events: auto; position: relative; display: inline-flex; align-items: center; gap: 10px; padding: 4px 12px 4px 4px;
  border: 1px solid transparent; border-radius: 999px; background: none; color: var(--rlc-text-dim); text-align: left;
  transition: background var(--rlc-speed), border-color var(--rlc-speed), color var(--rlc-speed); }
.rlc-hold.hidden { display: none; }
/* a live sign on the Navigation chip (music playing): three gold bars that move like a level meter */
.rlc-hold-note { display: inline-flex; align-items: flex-end; gap: 2px; height: 14px; margin-left: 2px; }
.rlc-hold-note i { display: block; width: 3px; height: 4px; border-radius: 2px; background: var(--rlc-gold); animation: rlc-eq 1.1s ease-in-out infinite; }
.rlc-hold-note i:nth-child(2) { animation-delay: -.35s; }
.rlc-hold-note i:nth-child(3) { animation-delay: -.7s; }
@keyframes rlc-eq { 0%, 100% { height: 4px; } 40% { height: 14px; } 70% { height: 8px; } }
:host(.lite) .rlc-hold-note i { height: 9px; }
.rlc-hold:hover { color: var(--rlc-text); background: rgba(255,255,255,.04); border-color: var(--rlc-line); }
.rlc-ident-slot { flex: none; }
.rlc-header .rlc-hold.nav { margin-left: 4px; margin-right: 42px; }
.rlc-header .rlc-hold.nav + .rlc-bumper { margin-left: auto; }
.rlc-header .rlc-hold.social { margin-left: auto; }
.rlc-header .rlc-hold.social:not(.hidden) + .rlc-head-right { margin-left: 0; }
.rlc-hold-key { position: relative; display: grid; place-items: center; width: 40px; height: 40px; flex: none; }
.rlc-hold-key > .rlc-key { position: relative; z-index: 1; }
.rlc-hold-ring { position: absolute; inset: 0; }
.rlc-hold-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); overflow: visible; }
.rlc-hold-ring circle { fill: none; stroke-width: 2.6; }
.rlc-hold-ring .track { stroke: rgba(255,255,255,.12); }
.rlc-hold-ring .fill { stroke: var(--rlc-gold); stroke-linecap: round; stroke-dasharray: 100; stroke-dashoffset: 100; opacity: 0;
  filter: drop-shadow(0 0 4px rgba(229,180,83,.65)); }
.charging .rlc-hold-ring .fill { opacity: 1; animation: rlc-hold-fill var(--hold-ms, 400ms) linear forwards; }
.fired .rlc-hold-ring .fill { opacity: 1; stroke-dashoffset: 0; }
.fired .rlc-hold-key { animation: rlc-hold-pop .26s ease-out; }
.charging .rlc-hold-key > .rlc-key, .fired .rlc-hold-key > .rlc-key { border-color: rgba(229,180,83,.7); }
@keyframes rlc-hold-fill { from { stroke-dashoffset: 100; } to { stroke-dashoffset: 0; } }
@keyframes rlc-hold-pop { 50% { transform: scale(1.14); } }
.rlc-hold-text { display: flex; flex-direction: column; line-height: 1.15; white-space: nowrap; }
.rlc-hold-text small { color: var(--rlc-text-faint); font-size: 10.5px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; }
.rlc-hold-text b { display: inline-flex; align-items: center; gap: 6px; color: var(--rlc-text); font-size: 13.5px; font-weight: 650; }
.rlc-hold-text b .rlc-icon { color: var(--rlc-gold); }
.rlc-hold > .badge { position: absolute; top: -2px; left: 28px; display: inline-grid; place-items: center; min-width: 19px; height: 19px; padding: 0 5px;
  border-radius: 10px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 11.5px; font-weight: 800; box-shadow: 0 0 0 2px #0b0d11; z-index: 2; }
.rlc-hold > .badge.dot { min-width: 10px; width: 10px; height: 10px; padding: 0; top: 2px; left: 32px; }
/* the key in its ring (it fills while held) and a small icon, no words: the header stays calm (the tip names it) */
.rlc-hold-mini { display: inline-flex; color: var(--rlc-gold); }
.rlc-hold-text { display: none; }
.rlc-hold { padding: 3px 6px 3px 3px; gap: 3px; }
.rlc-header .rlc-hold.nav { margin-left: 4px; margin-right: 42px; }
/* the ring on its own, near the edge where the panel opens (when the header is not on screen) */
.rlc-hold-float { position: fixed; top: 50%; right: 34px; z-index: 5; transform: translateY(-50%); pointer-events: none;
  padding: 10px; border-radius: 50%; background: rgba(13,15,20,.88); border: 1px solid var(--rlc-line-2); box-shadow: var(--rlc-shadow); }
.rlc-hold-float.left { right: auto; left: 34px; }
.rlc-hold-float.hidden { display: none; }
.rlc-hold-float .rlc-hold-key { width: 54px; height: 54px; }

/* ---------- side panel (hold △): the mirror of the quick navigation, on the right ---------- */
.rlc-side { position: fixed; inset: 0; z-index: 2; pointer-events: auto; background: rgba(5, 6, 9, .55); }
.rlc-side.hidden { display: none; }
.rlc-side-panel {
  position: absolute; right: 0; top: 0; bottom: 0; width: 480px; max-width: 92vw; display: flex; flex-direction: column;
  padding: 30px 0 var(--rlc-hints-h); background: rgba(13, 15, 20, .97); border-left: 1px solid var(--rlc-line);
  box-shadow: -30px 0 80px rgba(0,0,0,.5); backdrop-filter: blur(14px);
}
.rlc-side-panel.in { animation: rlc-slide-r var(--rlc-speed) ease-out; }
@keyframes rlc-slide-r { from { transform: translateX(30px); opacity: 0; } }
.rlc-side-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 0 28px; margin-bottom: 16px; }
.rlc-side-title { min-width: 0; } .rlc-side-end { display: flex; align-items: center; gap: 12px; flex: none; }
.rlc-side-out { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border: 1px solid var(--rlc-line); border-radius: 10px;
  background: rgba(255,255,255,.04); color: var(--rlc-text-dim); font: inherit; font-size: 13.5px; font-weight: 650; white-space: nowrap; cursor: pointer; }
.rlc-side-out:hover { color: var(--rlc-text); background: rgba(255,255,255,.09); }
.rlc-side-title b { display: block; font-size: 20px; font-weight: 700; }
.rlc-side-title span { display: block; margin-top: 2px; color: var(--rlc-text-dim); font-size: 13px; }
.rlc-side-tabrow { display: flex; align-items: center; gap: 8px; padding: 0 22px 14px; border-bottom: 1px solid var(--rlc-line); }
.rlc-side-tabrow .rlc-bumper { margin: 0; }
.rlc-side-tabs { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.rlc-side-tab { position: relative; flex: 1; display: grid; place-items: center; height: 46px; border: 1px solid transparent; border-radius: 12px;
  background: none; color: var(--rlc-text-dim); transition: color var(--rlc-speed), background var(--rlc-speed); }
.rlc-side-tab:hover { color: var(--rlc-text); background: rgba(255,255,255,.04); }
.rlc-side-tab.active { color: var(--rlc-gold); background: var(--rlc-gold-soft); border-color: rgba(229,180,83,.35); }
.rlc-side-tab.active::after { content: ""; position: absolute; left: 22%; right: 22%; bottom: -15px; height: 3px; border-radius: 3px 3px 0 0;
  background: var(--rlc-gold); box-shadow: 0 0 14px rgba(229,180,83,.55); }
.rlc-side-tab .badge { position: absolute; top: 3px; right: calc(50% - 22px); display: inline-grid; place-items: center; min-width: 18px; height: 18px;
  padding: 0 5px; border-radius: 9px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 11px; font-weight: 800; box-shadow: 0 0 0 2px #0d0f14; }
.rlc-side-tab .badge.dot { min-width: 9px; width: 9px; height: 9px; padding: 0; right: calc(50% - 15px); top: 8px; }
.rlc-side-tab-tip { position: absolute; top: calc(100% + 18px); left: 50%; transform: translate(-50%, -4px); padding: 5px 10px; border-radius: 8px; z-index: 3;
  background: var(--rlc-surface-solid); border: 1px solid var(--rlc-line); color: var(--rlc-text); font-size: 12.5px; font-weight: 600; white-space: nowrap;
  opacity: 0; pointer-events: none; transition: opacity .12s ease, transform .12s ease; }
.rlc-side-tab:hover .rlc-side-tab-tip { opacity: 1; transform: translate(-50%, 0); }
.rlc-side-body { flex: 1; overflow: auto; padding: 16px 22px 22px; }
.rlc-side-glyph { font: 800 21px/1 var(--rlc-font-num); letter-spacing: -.02em; }
.rlc-side-page { min-height: 100%; }
:host(.rlc-over) .rlc-host { visibility: hidden !important; }
.rlc-host.full { padding: 0; background: transparent; top: 0; bottom: 0; }
.rlc-host.hidden { display: none; }
.rlc-host::-webkit-scrollbar { width: 10px; }
.rlc-host::-webkit-scrollbar-thumb { background: rgba(255,255,255,.1); border-radius: 5px; border: 2px solid transparent; background-clip: padding-box; }
/* pages use the whole width, like the career home and the game's own screens */
.rlc-page { max-width: none; }
.rlc-host.full .rlc-page { max-width: none; min-height: 100%; display: flex; flex-direction: column; }
.rlc-host.full .rlc-page > * { flex: 1 0 auto; }
.rlc-page-head { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 24px; margin: clamp(2px, 1vh, 12px) 0 clamp(16px, 2.6vh, 28px); }
.rlc-page-head-t { min-width: 0; }
.rlc-page-kicker { color: var(--rlc-gold); font-size: 13px; font-weight: 650; letter-spacing: .28em; text-transform: uppercase; }
.rlc-page-kicker:empty { display: none; }
.rlc-page-title { margin: 4px 0 6px; font-size: clamp(40px, 5.4vh, 58px); font-weight: 800; letter-spacing: -.02em; line-height: 1.05; text-shadow: 0 2px 18px rgba(0,0,0,.6); }
.rlc-page-head-c { justify-self: center; display: flex; align-items: center; gap: 12px; }
.rlc-page-head-r { justify-self: end; display: flex; align-items: center; gap: 12px; }
.rlc-page-head .rlc-pills { margin: 0; }
/* a page that draws its own head (Ranked) hides the core's */
.rlc-own-head > .rlc-page-head, .rk-own-head > .rlc-page-head { display: none; }
@media (max-width: 1300px) { .rlc-page-head { grid-template-columns: minmax(0, 1fr) auto; } .rlc-page-head-c { grid-column: 1 / -1; grid-row: 2; justify-self: start; } }
/* the section's picture behind the title: a low strip across the whole width, subject on the right, darkened,
   fading into the page; the title moves down a little so it sits on the picture */
.rlc-page.has-banner { position: relative; isolation: isolate; }
.rlc-page-banner {
  position: absolute; z-index: -1; pointer-events: none;
  top: -22px; left: calc(-1 * var(--rlc-pad-x)); right: calc(-1 * var(--rlc-pad-x)); height: 168px;
  background: no-repeat right center / auto 100%; opacity: .55;
  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 14%, #000 48%, transparent 100%), linear-gradient(90deg, transparent 60%, #000 84%);
  -webkit-mask-composite: source-in;
  mask-image: linear-gradient(180deg, transparent 0%, #000 14%, #000 48%, transparent 100%), linear-gradient(90deg, transparent 60%, #000 84%);
  mask-composite: intersect;
  animation: rlc-banner-in .5s ease-out both;
}
.rlc-page.has-banner > .rlc-page-head { padding-top: 10px; }
@keyframes rlc-banner-in { from { opacity: 0; } }
:host(.lite) .rlc-page-banner { animation: none; }
.rlc-page-sub { max-width: 820px; margin: 0; color: var(--rlc-text-dim); font-size: 15px; line-height: 1.45; text-shadow: 0 1px 10px rgba(0,0,0,.7); }
.rlc-page-sub:empty { display: none; }

/* ---------- hints (bottom) ---------- */
.rlc-hints {
  position: fixed; left: 0; right: 0; bottom: 0; height: var(--rlc-hints-h); z-index: 3;
  display: flex; align-items: center; justify-content: flex-end; gap: 26px; padding: 0 var(--rlc-pad-x);
  background: transparent;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.7);
  color: var(--rlc-text-dim); font-size: 13.5px; font-weight: 500; pointer-events: auto;
}
.rlc-hints .left { margin-right: auto; display: flex; align-items: center; gap: 10px; color: var(--rlc-text-faint); font-size: 12.5px; }
.rlc-hint { display: flex; align-items: center; gap: 8px; white-space: nowrap; border: 0; background: none; padding: 0; color: inherit; font: inherit; }
.rlc-hint:hover { color: var(--rlc-text); }
.rlc-key {
  display: inline-grid; place-items: center; min-width: 26px; height: 26px; padding: 0 7px; border-radius: 7px;
  background: rgba(35, 39, 47, .78); border: 1px solid rgba(255,255,255,.16); border-bottom-width: 2px; text-shadow: none;
  color: var(--rlc-text); font: 700 12px/1 var(--rlc-font-num); letter-spacing: .02em;
}
/* performance mode (core setting "lite") */
:host(.lite) *, :host(.lite) *::before, :host(.lite) *::after {
  backdrop-filter: none !important; filter: none !important; transition: none !important; animation: none !important;
  box-shadow: none !important; text-shadow: none !important;
}
.rlc-key.picture { background: none; border: 0; padding: 0; min-width: 0; height: 30px; width: 30px; filter: drop-shadow(0 1px 4px rgba(0,0,0,.5)); }
.rlc-key.picture svg { display: block; }
.rlc-key.round { border-radius: 50%; min-width: 26px; padding: 0; font-size: 13px; }
.rlc-key.ps-cross { color: #8fb4ff; } .rlc-key.ps-circle { color: #ff8c8c; } .rlc-key.ps-square { color: #e59be6; } .rlc-key.ps-triangle { color: #69d6bd; }
.rlc-key.xb-a { color: #7fd36b; } .rlc-key.xb-b { color: #ff7b73; } .rlc-key.xb-x { color: #6fa8ff; } .rlc-key.xb-y { color: #f3cf55; }

/* ---------- toasts / dropdown ---------- */
.rlc-toasts { position: fixed; right: 28px; bottom: calc(var(--rlc-hints-h) + 18px); display: flex; flex-direction: column; gap: 10px; pointer-events: none; z-index: 4; }
.rlc-toast { max-width: 420px; padding: 12px 18px 12px 16px; border-radius: 14px; background: rgba(21,24,30,.97); border: 1px solid var(--rlc-line-2);
  box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 3px 0 0 var(--rlc-gold); font-size: 14px; font-weight: 550; line-height: 1.4; color: var(--rlc-text); animation: rlc-in var(--rlc-speed) ease-out; }
.rlc-toast.error { border-color: rgba(232,102,95,.55); box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 3px 0 0 var(--rlc-bad); }
@keyframes rlc-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.rlc-dropdown {
  position: fixed; top: calc(var(--rlc-header-h) - 6px); right: calc(var(--rlc-pad-x) - 8px); z-index: 5; min-width: 260px;
  padding: 8px; border-radius: 14px; background: #171a20; border: 1px solid var(--rlc-line-2); box-shadow: var(--rlc-shadow);
  pointer-events: auto; animation: rlc-in var(--rlc-speed) ease-out;
}
.rlc-dropdown.hidden { display: none; }
.rlc-dd-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 11px 12px; border: 0; border-radius: 10px; background: none; text-align: left; font-size: 14px; color: var(--rlc-text); }
.rlc-dd-item:hover, .rlc-dd-item:focus-visible { background: var(--rlc-surface-3); }
.rlc-dd-item .rlc-icon { color: var(--rlc-text-dim); }
.rlc-dd-item.danger { color: #f19590; } .rlc-dd-item.danger .rlc-icon { color: #f19590; }
.rlc-dd-sep { height: 1px; margin: 6px 4px; background: var(--rlc-line); }
/* list for <select> boxes */
.rlc-picker { position: fixed; inset: 0; pointer-events: auto; z-index: 8; }
.rlc-picker.hidden { display: none; }
.rlc-picker-list {
  position: fixed; overflow: auto; padding: 6px; border-radius: 14px; background: #171a20; border: 1px solid var(--rlc-line-2);
  box-shadow: 0 24px 60px rgba(0,0,0,.55); animation: rlc-in var(--rlc-speed) ease-out;
}
.rlc-picker-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 14px; border: 1px solid transparent; border-radius: 10px; background: none; text-align: left; font-size: 14.5px; font-weight: 550; color: var(--rlc-text); }
.rlc-picker-item span { flex: 1; }
.rlc-picker-item:hover { background: rgba(255,255,255,.05); }
.rlc-picker-item.active { color: var(--rlc-gold); }
.rlc-picker-item[disabled] { opacity: .4; }
.rlc-picker-item.gp-focus, .rlc-picker-item:focus-visible { border-color: rgba(229,180,83,.75); background: linear-gradient(90deg, rgba(229,180,83,.18), rgba(229,180,83,.04)); box-shadow: none !important; }
.rlc-picker-list::-webkit-scrollbar { width: 8px; }
.rlc-picker-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 4px; }

/* ---------- building blocks (core and plugin pages) ---------- */
.rlc-card { position: relative; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); border-radius: 22px; padding: 22px 30px 16px; margin-bottom: var(--rlc-gap); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.rlc-card h3 { margin: 0 0 4px; font-size: 19px; font-weight: 700; }
.rlc-card .meta, .meta { color: var(--rlc-text-faint); font-size: 13px; }
.rlc-section-title { margin: 26px 0 10px; font-size: 12.5px; font-weight: 650; letter-spacing: .06em; text-transform: uppercase; color: var(--rlc-text-dim); }
.rlc-row { display: flex; align-items: center; gap: 18px; padding: 14px 0; border-top: 1px solid var(--rlc-line); }
.rlc-row:first-of-type { border-top: 0; }
.rlc-row .label { flex: 1; min-width: 0; }
.rlc-row .label b { display: block; font-weight: 600; font-size: 15px; }
.rlc-row .label span { display: block; margin-top: 3px; color: var(--rlc-text-dim); font-size: 13px; }
.rlc-row.disabled { opacity: .45; }
.rlc-row.locked { opacity: 1; }
.rlc-row.locked > .label, .rlc-row.locked .rlc-locked-control { opacity: .4; }
.rlc-row.locked .rlc-locked-control { pointer-events: none; }
.rlc-locked { display: flex; align-items: center; gap: 16px; flex: none; }
.rlc-lock-note { max-width: 380px; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(229,180,83,.35); background: rgba(229,180,83,.08); color: var(--rlc-gold); font-size: 12.5px; line-height: 1.4; }

/* buttons (DESIGN.md §6): a quiet pill by default; "gold" is the one main action of a page; "primary" and
   "secondary" are the secondary pill with the gold border (History); "ghost" is the quietest */
.rlc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 9px; padding: 10px 18px; border: 1px solid rgba(255,255,255,.14); border-radius: 999px; background: rgba(12,14,20,.55); font-weight: 600; font-size: 14px; color: var(--rlc-text); white-space: nowrap; transition: background var(--rlc-speed), border-color var(--rlc-speed), transform .12s, box-shadow .12s; }
.rlc-btn:hover:not([disabled]), .rlc-btn.gp-focus { border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.06); }
.rlc-btn.primary, .rlc-btn.secondary { border-color: rgba(240,199,104,.55); background: rgba(12,14,20,.88); color: var(--rlc-text); font-weight: 650; box-shadow: 0 8px 24px rgba(0,0,0,.3); }
.rlc-btn.primary > .rlc-icon, .rlc-btn.secondary > .rlc-icon { color: var(--rlc-gold); }
.rlc-btn.primary:hover:not([disabled]), .rlc-btn.secondary:hover:not([disabled]), .rlc-btn.primary.gp-focus, .rlc-btn.secondary.gp-focus { border-color: var(--rlc-gold); background: rgba(30,26,16,.92); }
.rlc-btn.secondary.big { height: 52px; padding: 0 26px; font-size: 17px; }
.rlc-btn.gold { border-color: transparent; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font-weight: 750; box-shadow: 0 10px 30px rgba(229,180,83,.26), inset 0 1px 0 rgba(255,255,255,.4); }
.rlc-btn.gold:hover:not([disabled]), .rlc-btn.gold.gp-focus { transform: translateY(-1px); border-color: transparent; background: linear-gradient(180deg, #f6d687, #e0b250); box-shadow: 0 14px 36px rgba(229,180,83,.38), inset 0 1px 0 rgba(255,255,255,.4); }
.rlc-btn.gold.big { min-width: 320px; height: 62px; border-radius: 16px; font-size: 20px; }
.rlc-btn.ghost { background: transparent; border-color: rgba(255,255,255,.12); color: var(--rlc-text-dim); }
.rlc-btn.ghost:hover:not([disabled]), .rlc-btn.ghost.gp-focus { color: var(--rlc-text); }
.rlc-btn.small { padding: 7px 14px; font-size: 13px; }
.rlc-btn.danger { color: #f19590; border-color: rgba(232,102,95,.35); }

.rlc-toggle { position: relative; width: 46px; height: 26px; flex: none; border: 0; border-radius: 999px; background: #2b3038; transition: background var(--rlc-speed); }
.rlc-toggle::after { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%; background: #cfd1d6; transition: transform var(--rlc-speed), background var(--rlc-speed); }
.rlc-toggle.on { background: var(--rlc-gold); }
.rlc-toggle.on::after { transform: translateX(20px); background: #fff; }

.rlc-settings-searchbar { padding: 4px 0 8px; }
.rlc-settings-search { width: 100%; max-width: 520px; font-size: 15px; }
/* the settings by topic: a row to jump, the topics, each plugin a row that opens (slipz) */
.rlc-set-jump { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 6px; }
.rlc-set-jumpto { cursor: pointer; border: 1px solid var(--rlc-line); background: var(--rlc-surface, transparent); color: var(--rlc-text); padding: 6px 12px; font-size: 13px; }
.rlc-set-jumpto:hover, .rlc-set-jumpto:focus-visible { border-color: var(--rlc-gold); color: var(--rlc-gold); }
.rlc-set-cat { margin: 30px 0 10px; scroll-margin-top: 12px; }
.rlc-set-cat h2 { font-size: 18px; font-weight: 750; margin: 0; }
.rlc-set-cat small { display: block; margin-top: 2px; color: var(--rlc-text-faint); font-size: 12.5px; }
.rlc-set-group { display: grid; grid-template-columns: minmax(0, 1fr) auto 22px; align-items: center; gap: 12px; width: 100%; text-align: left; margin: 6px 0 0; padding: 11px 14px; border-radius: 10px; border: 1px solid var(--rlc-line); background: var(--rlc-card, rgba(255,255,255,.02)); color: var(--rlc-text); cursor: pointer; font: inherit; }
.rlc-set-group b { font-size: 14.5px; font-weight: 650; }
.rlc-set-group small { color: var(--rlc-text-faint); font-size: 12.5px; white-space: nowrap; }
.rlc-set-group:hover, .rlc-set-group:focus-visible { border-color: var(--rlc-gold); }
.rlc-set-group.open { border-color: color-mix(in srgb, var(--rlc-gold) 45%, var(--rlc-line)); }
.rlc-set-chev { font-style: normal; font-weight: 700; text-align: center; color: var(--rlc-text-dim); }
.rlc-set-body { margin: 8px 0 4px 10px; padding-left: 10px; border-left: 2px solid var(--rlc-line); }
.rlc-select, .rlc-input { min-width: 170px; padding: 9px 12px; border: 1px solid var(--rlc-line-2); border-radius: 10px; background: var(--rlc-surface-2); font-size: 14px; }
.rlc-select option { background: #1c2027; }
.rlc-range { width: 190px; accent-color: var(--rlc-gold); }
.rlc-value { min-width: 36px; text-align: right; color: var(--rlc-text-dim); font-family: var(--rlc-font-num); }

.rlc-chip { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 650; background: rgba(255,255,255,.07); color: var(--rlc-text-dim); vertical-align: 2px; }
.rlc-chip.ok { background: rgba(79,200,131,.13); color: var(--rlc-ok); }
.rlc-chip.warn { background: var(--rlc-gold-soft); color: var(--rlc-gold-2); }
.rlc-chip.bad { background: rgba(232,102,95,.14); color: var(--rlc-bad); }
.rlc-chip.gold { background: transparent; border: 1px solid rgba(229,180,83,.7); color: var(--rlc-gold-2); letter-spacing: .08em; text-transform: uppercase; font-size: 12px; }

.rlc-banner { display: flex; align-items: center; gap: 14px; padding: 14px 18px; margin-bottom: var(--rlc-gap); border-radius: var(--rlc-radius); background: var(--rlc-gold-soft); border: 1px solid rgba(229,180,83,.35); font-size: 14px; }
.rlc-banner .grow { flex: 1; }
/* empty state, one look everywhere (RLC.ui.empty builds it): a quiet dashed box, optional gold icon, a title and a line.
   .small: inside a card or list (no box, less room). .inline: a single faint line, e.g. "nothing found". */
.rlc-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 40px 24px; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.5; text-align: center; }
.rlc-empty > .rlc-empty-icon { display: inline-grid; place-items: center; width: 48px; height: 48px; margin-bottom: 4px; border-radius: 14px; background: var(--rlc-gold-soft); color: var(--rlc-gold); }
.rlc-empty > b, .rlc-empty > .rlc-empty-title { color: var(--rlc-text); font-size: 17px; font-weight: 700; }
.rlc-empty > span, .rlc-empty > p, .rlc-empty > div:not(.rlc-empty-actions) { max-width: 560px; margin: 0; }
.rlc-empty > .rlc-empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 8px; }
/* ---------- our pictures (core/assets) ----------
   .rlc-pic: any picture; .rlc-pic-stage: the one way a card shows its picture on top (cars, homes, trips, help, awards);
   .rlc-pic.thumb: a small picture beside a heading (rooms, investments) */
.rlc-pic { display: block; object-fit: contain; user-select: none; -webkit-user-drag: none; pointer-events: none; }
.rlc-pic-stage { position: relative; display: flex; align-items: center; justify-content: center; height: var(--rlc-pic-h, 132px); margin: 0 0 8px; isolation: isolate; }
.rlc-pic-stage::before { content: ""; position: absolute; z-index: -1; inset: 8% 16%; border-radius: 50%; background: radial-gradient(closest-side, rgba(229,180,83,.13), transparent); }
.rlc-pic-stage > .rlc-pic { height: 100%; width: auto; max-width: 100%; min-width: 0; filter: drop-shadow(0 10px 16px rgba(0,0,0,.45)); }
.rlc-pic.thumb { width: 48px; height: 48px; flex: none; }
.rlc-pic.dim, .dim > .rlc-pic { filter: grayscale(.85) brightness(.6); opacity: .7; }
/* wide subjects (cars) fill the width: the picture may reach into the stage's margins (its edges are empty) */
.rlc-pic-stage.wide > .rlc-pic { height: 160%; max-width: none; }
:host(.lite) .rlc-pic-stage > .rlc-pic { filter: none; }
/* a team without a logo: our empty shield, its short name on it; a player without a photo: our silhouette.
   Plugins add these classes only when ctx.ui.asset() gives a URL, so without pictures the old look stays. */
.rlc-ph-org { background: var(--rlc-art-org) center / contain no-repeat !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; color: #f4efe3 !important; text-shadow: 0 1px 3px rgba(0,0,0,.9); line-height: 1 !important; padding: 0 0 4% !important; letter-spacing: -.02em; font-family: var(--rlc-font) !important; font-weight: 800 !important; }
.rlc-ph-player { background: var(--rlc-art-player) center 85% / 92% no-repeat, var(--rlc-surface-3) !important; }
/* the large empty state shows our "empty garage" picture in place of the icon (set by main.js when the pictures load) */
.rlc-empty:not(.small):not(.inline)::before {
  content: ""; display: var(--rlc-art-empty-show, none); width: 92px; height: 92px; margin-bottom: 2px;
  background: var(--rlc-art-empty) center / contain no-repeat; opacity: .9;
}
.rlc-empty:not(.small):not(.inline) > .rlc-empty-icon { display: var(--rlc-art-empty-icon, inline-grid); }
.rlc-empty.small { padding: 22px 16px; border: 0; background: rgba(255,255,255,.02); font-size: 13.5px; gap: 6px; }
.rlc-empty.small > b, .rlc-empty.small > .rlc-empty-title { font-size: 15px; }
.rlc-empty.small > .rlc-empty-icon { width: 38px; height: 38px; border-radius: 11px; }
.rlc-empty.inline { display: block; padding: 14px 12px; border: 0; background: none; color: var(--rlc-text-faint); font-size: 14px; text-align: left; }
.rlc-problem { margin-top: 8px; color: var(--rlc-bad); font-size: 13px; }
.rlc-warning { margin-top: 6px; color: var(--rlc-gold-2); font-size: 13px; }

/* plugins page: list left, the plugin you are on right */
.rlc-pl-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.rlc-pl-wrap { display: grid; grid-template-columns: minmax(300px, 400px) minmax(0, 1fr); gap: 24px; align-items: start; }
.rlc-pl-list { display: flex; flex-direction: column; gap: 4px; }
.rlc-pl-row { display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: var(--rlc-radius-sm); border: 1px solid transparent; transition: background var(--rlc-speed), border-color var(--rlc-speed); }
.rlc-pl-row:hover { background: rgba(255,255,255,.03); }
.rlc-pl-row.sel { background: var(--rlc-surface); border-color: var(--rlc-line); }
.rlc-pl-row.sel .rlc-pl-name b { color: var(--rlc-gold); }
.rlc-pl-row.off .rlc-pl-name b { color: var(--rlc-text-dim); }
.rlc-pl-dot { width: 8px; height: 8px; flex: none; border-radius: 50%; background: #3a3f48; }
.rlc-pl-dot.ok { background: var(--rlc-ok); } .rlc-pl-dot.warn { background: var(--rlc-gold); } .rlc-pl-dot.bad { background: var(--rlc-bad); }
.rlc-pl-name { flex: 1; min-width: 0; }
.rlc-pl-name b { display: block; font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color var(--rlc-speed); }
.rlc-pl-name span { display: block; margin-top: 2px; font-size: 12.5px; color: var(--rlc-text-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rlc-pl-detail { position: sticky; top: 0; max-height: calc(100vh - var(--rlc-header-h) - var(--rlc-tabs-h) - var(--rlc-hints-h) - 40px); overflow-y: auto; background: var(--rlc-surface); border: 1px solid var(--rlc-line); border-radius: var(--rlc-radius); }
.rlc-pl-inner { padding: 26px 30px 24px; }
.rlc-pl-top { display: flex; align-items: flex-start; gap: 16px; }
.rlc-pl-top h2 { margin: 0 0 4px; font-size: 24px; font-weight: 700; letter-spacing: -.01em; }
.rlc-pl-trust { margin: 16px 0 0; padding: 12px 16px; font-size: 13.5px; line-height: 1.5; }
.rlc-pl-top > .rlc-chip { flex: none; }
.rlc-pl-desc { margin: 14px 0 0; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.55; }
.rlc-pl-block { margin-top: 22px; }
.rlc-pl-block h4 { margin: 0 0 10px; font-size: 12px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--rlc-text-faint); }
.rlc-pl-feats { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.rlc-pl-feats li { position: relative; padding-left: 18px; font-size: 14px; line-height: 1.45; }
.rlc-pl-feats li::before { content: ""; position: absolute; left: 2px; top: .58em; width: 6px; height: 6px; border-radius: 50%; background: var(--rlc-gold); }
.rlc-pl-feats.dim li { color: var(--rlc-text-dim); }
.rlc-pl-feats.dim li::before { background: var(--rlc-text-faint); }
.rlc-pl-where { display: flex; flex-wrap: wrap; gap: 8px; }
.rlc-pl-pill { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; border-radius: 999px; background: rgba(255,255,255,.05); font-size: 13.5px; font-weight: 600; }
.rlc-pl-pill i { font-style: normal; font-weight: 500; color: var(--rlc-text-faint); }
.rlc-pl-code { margin-top: 10px; font: 12px/1.6 Consolas, "Cascadia Mono", monospace; color: var(--rlc-text-faint); word-break: break-word; }
.rlc-pl-facts { display: grid; grid-template-columns: max-content 1fr; gap: 8px 20px; margin: 24px 0 0; padding-top: 18px; border-top: 1px solid var(--rlc-line); font-size: 13.5px; }
.rlc-pl-facts dt { color: var(--rlc-text-faint); }
.rlc-pl-facts dd { margin: 0; }
.rlc-pl-actions { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 20px; padding-top: 18px; border-top: 1px solid var(--rlc-line); }

/* label / value rows with a thin line between them, like Ranked's (.rk-kv) */
.rlc-kv { display: grid; grid-template-columns: minmax(0, 1fr) auto; margin: 0; font-size: 16px; }
.rlc-kv dt, .rlc-kv dd { padding: 11px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rlc-kv dt { color: var(--rlc-text-dim); }
.rlc-kv dd { margin: 0; text-align: right; font: 700 18px var(--rlc-font-num); font-variant-numeric: tabular-nums; color: var(--rlc-text); }
.rlc-kv dt:nth-last-of-type(1), .rlc-kv dd:last-of-type { border-bottom: 0; }
.rlc-log { max-height: 360px; overflow: auto; padding: 14px; border-radius: 12px; background: #08090c; border: 1px solid var(--rlc-line); font: 12px/1.6 Consolas, monospace; color: var(--rlc-text-dim); white-space: pre-wrap; word-break: break-word; }
.rlc-log .error { color: var(--rlc-bad); } .rlc-log .warn { color: var(--rlc-gold-2); }

.rlc-grid { display: grid; gap: var(--rlc-gap); }
.rlc-progress { height: 8px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; }
.rlc-progress > i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #d9a443, #f2cf83); box-shadow: 0 0 12px rgba(229,180,83,.4); }

/* ---------- the UI kit (kit.js: RLC.ui.kit / ctx.ui.kit) ---------- */
.rlc-card-kicker { margin-bottom: 6px; color: var(--rlc-gold); font-size: 11.5px; font-weight: 750; letter-spacing: .1em; text-transform: uppercase; }
.rlc-card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.rlc-card-head > .rlc-icon { color: var(--rlc-gold); }
.rlc-card-head > h3 { flex: 1; min-width: 0; margin: 0; }
.rlc-card-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
.rlc-card.clickable { cursor: pointer; transition: border-color var(--rlc-speed), background var(--rlc-speed); }
.rlc-card.clickable:hover, .rlc-card.clickable.gp-focus { border-color: rgba(229,180,83,.6); background: rgba(28,32,39,.92); }
.rlc-grid > .rlc-card { margin-bottom: 0; }
.rlc-grid + .rlc-grid, .rlc-grid + .rlc-card, .rlc-stats + .rlc-card, .rlc-stats + .rlc-grid { margin-top: var(--rlc-gap); }
.rlc-list { padding-top: 8px; padding-bottom: 8px; }
.rlc-list > .rlc-card-head { margin: 8px 0 4px; }
.rlc-row > .rlc-icon { color: var(--rlc-text-dim); }
.rlc-row-btn { padding: 14px 12px; margin: 0 -12px; width: calc(100% + 24px); border: 0; border-top: 1px solid var(--rlc-line); border-radius: 10px; background: none; text-align: left; color: inherit; font: inherit; }
.rlc-row-btn:first-of-type { border-top: 0; }
.rlc-row-btn:hover, .rlc-row-btn.gp-focus { background: rgba(255,255,255,.04); }
.rlc-row-btn[disabled] { cursor: default; }
.rlc-row-go { display: inline-flex; color: var(--rlc-text-faint); }
.rlc-stats { display: flex; flex-wrap: wrap; gap: 14px 44px; }
.rlc-stat { padding: 2px 0; min-width: 0; }
.rlc-stat > span { display: block; color: var(--rlc-text-faint); font-size: 11.5px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rlc-stat > b { display: block; margin-top: 4px; font: 800 30px/1.05 var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.rlc-stat > small { display: block; margin-top: 4px; color: var(--rlc-text-dim); font-size: 12.5px; }
.rlc-stat.ok > b { color: var(--rlc-ok); } .rlc-stat.bad > b { color: var(--rlc-bad); } .rlc-stat.gold > b { color: var(--rlc-gold); }
.rlc-btn[disabled] { opacity: .45; cursor: default; }
.rlc-btn > .rlc-icon { margin: 0 -2px; }
.rlc-field-control { display: flex; align-items: center; gap: 10px; flex: none; }
/* sub-tabs and filters: the switch of the Ranked page (small), one dark pill with the options inside */
.rlc-pills { display: inline-flex; flex-wrap: wrap; gap: 4px; padding: 4px; margin-bottom: var(--rlc-gap); border-radius: 999px; background: rgba(12,14,20,.72); border: 1px solid rgba(255,255,255,.08); backdrop-filter: blur(6px); }
.rlc-pill { position: relative; min-width: 84px; height: 42px; padding: 0 18px; border: 0; border-radius: 999px; background: transparent;
  color: var(--rlc-text); font-size: 16px; font-weight: 650; white-space: nowrap; transition: color var(--rlc-speed), background var(--rlc-speed); }
.rlc-pill:hover, .rlc-pill.gp-focus { color: var(--rlc-text); background: rgba(255,255,255,.06); }
.rlc-pill.active { background: linear-gradient(180deg, #f0c768, #d9a943); color: #17130a; font-weight: 650; box-shadow: 0 6px 22px rgba(229,180,83,.28); }
.rlc-pill .badge { display: inline-grid; place-items: center; min-width: 18px; height: 18px; margin-left: 8px; padding: 0 5px; border-radius: 9px; background: var(--rlc-gold); color: var(--rlc-gold-ink); font-size: 11.5px; font-weight: 800; vertical-align: 1px; }
.rlc-pill .badge.dot { min-width: 8px; width: 8px; height: 8px; padding: 0; }
.rlc-pill.active .badge { background: var(--rlc-gold-ink); color: var(--rlc-gold-2); }
.rlc-subhead { display: flex; align-items: center; gap: 16px; margin: 0 0 var(--rlc-gap); }
.rlc-subhead-title { flex: 1; min-width: 0; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -.015em; }
.rlc-subhead-actions { display: flex; gap: 8px; }
`;

module.exports = { css: TOKENS + BASE };
