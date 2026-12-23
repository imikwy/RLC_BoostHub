"use strict";

/** The look of the Road to Pro pages (rp-*: the pages, rtp-*: the Discord client and the 6Mans match screen). */

module.exports = (ctx) => ctx.ui.addStyle(`
.rtp-ico { display: inline-flex; align-items: center; justify-content: center; line-height: 0; vertical-align: middle; }
.rtp-inline-ico { display: inline-flex; vertical-align: -2px; margin-right: 4px; }
.clickable { cursor: pointer; }
.role-pro { color: #f2cf83 !important; }
.role-ssl { color: #7dd3fc !important; }
.role-gc { color: #fb7185 !important; }
.role-champ { color: #c084fc !important; }
.role-dia { color: #60a5fa !important; }
.rtp-discord { position: relative; display: grid; grid-template-columns: 66px 220px minmax(0, 1fr) 262px; height: calc(100vh - 186px); max-height: 670px; min-height: 440px; border-radius: 14px; overflow: hidden; border: 1px solid rgba(255,255,255,0.09); background: #1e1f22; box-shadow: 0 18px 44px rgba(0,0,0,0.42); }
.rtp-rail { background: #111318; border-right: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; align-items: center; gap: 9px; padding: 11px 0; overflow-y: auto; }
.rtp-rail-sep { width: 32px; height: 2px; background: rgba(255,255,255,0.1); border-radius: 2px; margin: 2px 0; }
.rtp-srv { position: relative; width: 44px; height: 44px; border-radius: 22px; border: 0; background: #23262f; color: #eceef2; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; transition: border-radius 0.14s, background 0.14s; flex: none; }
.rtp-srv:hover, .rtp-srv.on { border-radius: 14px; background: #2d3240; box-shadow: 0 0 0 2px #f2cf83; }
.rtp-srv.pinged { box-shadow: 0 0 0 2px #ed4245; }
.rtp-srv.rlcs-srv { background: #131b2c; padding: 4px; box-sizing: border-box; }
.rtp-srv-img { width: 100%; height: 100%; border-radius: inherit; object-fit: cover; display: block; }
.rtp-srv-img.contain { object-fit: contain; }
.rtp-srv-ic { width: 38px; height: 38px; border-radius: inherit; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.rtp-srv-svg { display: inline-flex; color: #dce1ec; }
.rtp-srv-txt { font-weight: 800; font-size: 13px; color: #f2cf83; }
.rtp-logo-img { display: block; object-fit: contain; }
.rtp-logo-svg { display: inline-flex; align-items: center; justify-content: center; }
.rtp-badge { position: absolute; right: -4px; bottom: -4px; display: flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 999px; background: #ed4245; color: #fff; font: 800 10.5px/1 inherit; border: 2px solid #111318; pointer-events: none; }
.rtp-side { background: #171920; border-right: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; min-height: 0; }
.rtp-srv-h { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 13px; border-bottom: 1px solid rgba(255,255,255,0.06); font-weight: 800; font-size: 14px; color: #f4f5f8; }
.rtp-srv-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-srv-online { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(79,200,131,0.14); color: #59d08c; font-variant-numeric: tabular-nums; }
.rtp-ch-list { flex: 1; overflow-y: auto; padding: 8px 6px; display: flex; flex-direction: column; gap: 2px; }
.rtp-cat { font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; color: #7e8696; padding: 10px 8px 4px; text-transform: uppercase; }
.rtp-ch { display: flex; align-items: center; gap: 7px; width: 100%; border: 0; background: transparent; color: #9ea6b6; padding: 6px 8px; border-radius: 7px; font: 600 13px/1.2 inherit; cursor: pointer; text-align: left; }
.rtp-ch:hover { background: rgba(255,255,255,0.05); color: #eceef2; }
.rtp-ch.on { background: rgba(242,207,131,0.14); color: #fff; }
.rtp-ch.unread { color: #f4f6fa; font-weight: 700; }
.rtp-ch.locked { opacity: 0.62; }
.rtp-ch-hash { width: 14px; display: inline-flex; align-items: center; justify-content: center; color: #7a8394; font-size: 13px; }
.rtp-ch-lbl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-ch-cnt { font-size: 11px; color: #8c95a6; font-variant-numeric: tabular-nums; }
.rtp-ch-ping { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: #ed4245; color: #fff; font-size: 10.5px; font-weight: 800; line-height: 1; }
.rtp-ch-soft { width: 6px; height: 6px; border-radius: 50%; background: rgba(236,240,248,0.85); flex: none; }
.rtp-av-clyde { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; line-height: 0; }
.rtp-dm-row { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; color: #c7cdd8; padding: 6px 8px; border-radius: 8px; font: 600 13px/1.2 inherit; cursor: pointer; }
.rtp-dm-row:hover { background: rgba(255,255,255,0.05); }
.rtp-dm-row.on { background: rgba(242,207,131,0.14); color: #fff; }
.rtp-dm-nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.rtp-side-empty { padding: 12px 10px; font-size: 12.5px; color: #8c95a6; line-height: 1.45; }
.rtp-me-bar { display: flex; align-items: center; gap: 9px; padding: 9px 10px; background: #12141a; border-top: 1px solid rgba(255,255,255,0.06); }
.rtp-me-txt { display: flex; flex-direction: column; min-width: 0; }
.rtp-me-txt b { font-size: 12.5px; color: #f4f5f8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-me-txt small { font-size: 11px; color: #9ea6b6; font-variant-numeric: tabular-nums; }
.rtp-chat { background: #1c1f27; display: flex; flex-direction: column; min-height: 0; }
.rtp-chat-h { display: flex; align-items: center; justify-content: space-between; padding: 11px 16px; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 14px; }
.rtp-chat-date { font-size: 12px; font-weight: 700; color: #f2cf83; background: rgba(242,207,131,0.1); border: 1px solid rgba(242,207,131,0.28); padding: 3px 10px; border-radius: 999px; }
.rtp-stream { flex: 1; overflow-y: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
.rtp-date-div { display: flex; align-items: center; gap: 10px; margin: 4px 0; }
.rtp-date-div::before, .rtp-date-div::after { content: ""; flex: 1; height: 1px; background: rgba(255,255,255,0.1); }
.rtp-date-div span { font-size: 11.5px; font-weight: 700; color: #c7d0e0; background: #232732; padding: 2px 10px; border-radius: 999px; }
.rtp-msg { display: flex; align-items: flex-start; gap: 11px; padding: 4px 6px; border-radius: 8px; }
.rtp-msg.pinged { background: rgba(242,207,131,0.11); border: 1px solid rgba(242,207,131,0.34); padding: 8px 10px; }
.rtp-msg-b { flex: 1; min-width: 0; }
.rtp-msg-h { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 3px; }
.rtp-msg-h b { font-size: 13.5px; color: #f2f4f8; }
.rtp-msg-h b.clickable:hover { text-decoration: underline; }
.rtp-msg-h b.gold { color: #f2cf83; }
.rtp-msg-h b.pro { color: #82b4ff; }
.rtp-msg-dt { font-size: 11.5px; font-weight: 600; color: #b6c0d2; }
.rtp-bot-tag { font-size: 9.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: #5865f2; color: #fff; letter-spacing: 0.04em; }
.rtp-msg-txt { font-size: 13.5px; line-height: 1.48; color: #dfe3ec; word-break: break-word; white-space: pre-line; }
.rtp-mention { background: rgba(88,101,242,0.24); color: #c6ceff; padding: 0 4px; border-radius: 4px; font-weight: 600; cursor: pointer; }
.rtp-mention:hover { background: rgba(88,101,242,0.42); }
.rtp-mention.me { background: rgba(242,207,131,0.28); color: #ffe7a8; cursor: default; }
.rtp-ann-rich { margin-top: 5px; padding: 12px 14px; border-radius: 10px; background: #141720; border: 1px solid rgba(255,255,255,0.08); box-shadow: inset 0 2px 0 var(--ann-accent, #f2cf83); display: grid; gap: 6px; }
.rtp-ann-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rtp-ann-badge { font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; color: #9ea8bc; text-transform: uppercase; }
.rtp-ann-h1 { font-size: 16.5px; font-weight: 850; color: #ffffff; letter-spacing: -0.015em; line-height: 1.2; }
.rtp-ann-h2 { font-size: 13px; font-weight: 700; color: #f2cf83; }
.rtp-ann-lead { margin: 2px 0 0; font-size: 13px; line-height: 1.5; color: #d5dce9; }
.rtp-ann-lead strong { color: #fff; }
.rtp-ann-ul { margin: 2px 0 0; padding-left: 18px; display: grid; gap: 3px; font-size: 12.5px; color: #c2cad9; }
.rtp-ann-ul strong { color: #f2f5fa; }
.rtp-ann-foot { font-size: 12px; color: #95a0b5; margin-top: 2px; }
.rtp-date-pill { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; background: rgba(88,140,255,0.16); color: #a9c7ff; font-weight: 700; font-size: 11.5px; margin-left: auto; }
.rtp-date-pill.live { background: rgba(237,66,69,0.22); color: #ff9a9c; }
.rtp-link-ch { justify-self: start; border: 0; background: rgba(88,101,242,0.22); color: #c9d1ff; padding: 5px 11px; border-radius: 7px; font: 700 12.5px/1.2 inherit; cursor: pointer; margin-top: 2px; }
.rtp-link-ch:hover { background: rgba(88,101,242,0.36); }
.rtp-inv-card { margin-top: 8px; max-width: 430px; border-radius: 11px; overflow: hidden; background: #14161d; border: 1px solid rgba(255,255,255,0.09); }
.rtp-inv-card.locked { opacity: 0.86; }
.rtp-inv-ban { height: 30px; }
.rtp-inv-body { display: flex; align-items: center; gap: 11px; padding: 10px 12px; }
.rtp-inv-logo { width: 42px; height: 42px; flex: none; border-radius: 11px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.rtp-inv-info { flex: 1; min-width: 0; display: grid; gap: 2px; }
.rtp-inv-info b { font-size: 13.5px; color: #f6f7fa; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-inv-info small { font-size: 11.5px; color: #9fa8b8; }
.rtp-inv-lock { font-size: 11.5px; color: #f2b46b; margin-top: 2px; line-height: 1.35; }
.rtp-inv-btn { flex: none; border: 0; border-radius: 8px; padding: 8px 14px; background: #248046; color: #fff; font: 700 12.5px/1 inherit; cursor: pointer; }
.rtp-inv-btn:hover { background: #1f6f3d; }
.rtp-inv-btn.joined { background: #2b3242; color: #e2e6ef; }
.rtp-btn-locked { flex: none; border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 8px 12px; background: rgba(255,255,255,0.04); color: #8c95a6; font: 700 12px/1 inherit; cursor: not-allowed; }
.rtp-tier { display: inline-block; padding: 2px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 800; letter-spacing: 0.04em; }
.rtp-tier.t-g { background: rgba(45,212,191,0.15); color: #5eead4; box-shadow: inset 0 0 0 1px rgba(94,234,212,.28); }
.rtp-tier.t-d { background: rgba(96,165,250,0.18); color: #93c5fd; }
.rtp-tier.t-c { background: rgba(192,132,252,0.18); color: #d8b4fe; }
.rtp-tier.t-b { background: rgba(251,146,60,0.2); color: #fdba74; }
.rtp-tier.t-a { background: rgba(59,130,246,0.24); color: #93c5fd; }
.rtp-tier.t-s { background: rgba(242,207,131,0.24); color: #f5d68a; }
.rtp-comp { padding: 10px 14px; border-top: 1px solid rgba(255,255,255,0.06); background: #181b22; display: flex; flex-direction: column; gap: 7px; }
.rtp-comp.locked { flex-direction: row; align-items: center; gap: 8px; color: #9aa3b4; font-size: 12.5px; padding: 12px 16px; }
.rtp-comp-row { display: flex; gap: 8px; }
.rtp-comp-hint { font-size: 11px; color: #7e8799; padding: 0 2px; transition: color 0.14s; }
.rtp-comp-hint.on { color: #f2cf83; font-weight: 600; }
.rtp-inp { flex: 1; background: #111319; border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; color: #eceef2; padding: 8px 12px; font: inherit; font-size: 13px; }
.rtp-inp:focus { outline: none; border-color: rgba(242,207,131,0.55); }
.rtp-tpls { display: flex; gap: 6px; flex-wrap: wrap; }
.rtp-tpl { border: 1px solid rgba(242,207,131,0.28); background: rgba(242,207,131,0.08); color: #f2cf83; border-radius: 7px; padding: 4px 9px; font: 600 11.5px/1.2 inherit; cursor: pointer; }
.rtp-tpl:hover, .rtp-tpl.on { background: rgba(242,207,131,0.22); }
.rtp-tpl.tone-spicy { border-color: rgba(251,113,133,0.4); background: rgba(251,113,133,0.1); color: #fda4af; }
.rtp-tpl.tone-hype { border-color: rgba(52,211,153,0.4); background: rgba(52,211,153,0.1); color: #6ee7b7; }
.rtp-tpl.tone-chill { border-color: rgba(96,165,250,0.4); background: rgba(96,165,250,0.1); color: #93c5fd; }
.rtp-empty, .rtp-empty-dm { margin: auto; text-align: center; max-width: 390px; color: #939cad; font-size: 13px; line-height: 1.5; padding: 24px 12px; }
.rtp-empty-dm b { display: block; font-size: 16px; color: #eef0f6; margin-bottom: 6px; }
.rtp-reg-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 13px; border-radius: 10px; background: #151820; border: 1px solid rgba(255,255,255,0.08); flex-wrap: wrap; }
.rtp-reg-l { display: flex; align-items: center; gap: 10px; min-width: 0; }
.rtp-reg-logo { width: 36px; height: 36px; flex: none; display: flex; align-items: center; justify-content: center; }
.rtp-reg-t { display: flex; align-items: center; gap: 7px; font-size: 13.5px; color: #f4f5f8; }
.rtp-reg-l small { display: block; color: #9aa3b4; font-size: 12px; margin-top: 2px; }
.rtp-err-chip { font-size: 11.5px; color: #f5b37f; background: rgba(245,179,127,0.12); padding: 4px 9px; border-radius: 7px; font-weight: 600; }
.rtp-brk-card { padding: 13px 15px; border-radius: 12px; background: #151820; border: 1px solid rgba(255,255,255,0.09); display: grid; gap: 8px; }
.rtp-brk-card.live { border-color: rgba(242,207,131,0.48); background: linear-gradient(135deg, rgba(242,207,131,0.08), #151820); }
.rtp-brk-h { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.rtp-brk-stage { font-size: 12.5px; color: #a7b0c0; }
.rtp-brk-vs { display: flex; align-items: center; gap: 10px; font-size: 15px; }
.rtp-brk-vs .vs { color: #f2cf83; font-weight: 800; font-size: 12px; }
.rtp-brk-acts { display: flex; gap: 8px; flex-wrap: wrap; }
.rtp-members { background: #16181f; border-left: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; min-height: 0; padding: 10px 8px; gap: 8px; }
.rtp-stack-mini { padding: 8px 10px; border-radius: 9px; background: #111319; border: 1px solid rgba(255,255,255,0.07); display: grid; gap: 6px; }
.rtp-stack-mh { display: flex; justify-content: space-between; font-size: 11.5px; font-weight: 800; color: #f2cf83; }
.rtp-stack-chips { display: flex; gap: 5px; flex-wrap: wrap; }
.rtp-sc-chip { font-size: 11px; padding: 2px 7px; border-radius: 6px; background: #232734; color: #e2e6ef; font-weight: 600; }
.rtp-sc-chip.me { background: rgba(242,207,131,0.2); color: #f2cf83; }
.rtp-sc-chip.open { background: transparent; border: 1px dashed rgba(255,255,255,0.18); color: #7e8696; }
.rtp-m-search { width: 100%; box-sizing: border-box; background: #101218; border: 1px solid rgba(255,255,255,0.09); border-radius: 7px; color: #e2e6ef; padding: 6px 9px; font: inherit; font-size: 12px; }
.rtp-m-search:focus { outline: none; border-color: rgba(242,207,131,0.55); }
.rtp-m-scroll { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
.rtp-m-grp { display: flex; align-items: center; width: 100%; border: 0; background: transparent; font: 800 10.5px/1.2 inherit; letter-spacing: 0.07em; padding: 9px 6px 4px; cursor: pointer; text-align: left; }
.rtp-m-grp:hover { opacity: 0.85; }
.rtp-m-row { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; color: #dce0ea; padding: 5px 6px; border-radius: 8px; cursor: pointer; text-align: left; }
.rtp-m-row:hover, .rtp-m-row.on { background: rgba(255,255,255,0.08); }
.rtp-m-info { flex: 1; min-width: 0; display: grid; gap: 1px; }
.rtp-m-top { display: flex; align-items: center; gap: 5px; min-width: 0; }
.rtp-m-nm { font-size: 13px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-m-st { font-size: 11px; color: #8c95a6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-m-more-btn { margin: 4px 4px 6px; border: 1px dashed rgba(255,255,255,0.16); background: rgba(255,255,255,0.03); color: #b5becf; border-radius: 7px; padding: 5px 8px; font: 600 11px/1.2 inherit; cursor: pointer; }
.rtp-m-more-btn:hover { background: rgba(242,207,131,0.12); color: #f2cf83; border-color: rgba(242,207,131,0.35); }
.rtp-ctag { font-size: 9.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.09); color: #cfd5e2; letter-spacing: 0.03em; flex: none; }
.rtp-ctag.org { background: rgba(242,207,131,0.16); color: #f2cf83; border: 1px solid rgba(242,207,131,0.3); }
.rtp-av { position: relative; border-radius: 50%; flex: none; background: #232732; display: flex; align-items: center; justify-content: center; }
.rtp-av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
.rtp-av-init { font-size: 12px; font-weight: 800; color: #c7d0e0; }
.rtp-dot { position: absolute; right: -1px; bottom: -1px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid #16181f; }
.rtp-dot.online { background: #23a55a; }
.rtp-dot.idle { background: #f0b232; }
.rtp-dot.dnd { background: #f23f43; }
.rtp-choice { padding: 12px; border-radius: 10px; background: rgba(242,207,131,0.1); border: 1px solid rgba(242,207,131,0.34); display: grid; gap: 7px; }
.rtp-choice-row { display: flex; gap: 7px; flex-wrap: wrap; }
.rtp-6m-go { margin-top: 8px; min-width: 310px; height: 56px; border: 0; border-radius: 14px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font: 800 18px/1 inherit; cursor: pointer; box-shadow: 0 10px 32px rgba(229,180,83,0.3); }
.rtp-6m-go.sm { min-width: 220px; height: 42px; font-size: 14px; margin-top: 0; }
.rtp-6m-go:hover:not(:disabled) { transform: translateY(-1px); }
.rtp-6m-go:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
.rtp-pan-chip { font-size: 11.5px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: rgba(242,207,131,0.12); color: #f2cf83; }
.rtp-p { margin: 0; font-size: 13px; color: #9ea6b6; line-height: 1.5; }
.rtp-row-acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.num { font-variant-numeric: tabular-nums; }
.rlc-ov.rtp-6m-ov { background: radial-gradient(1400px 700px at 50% -10%, rgba(229,180,83,.11), transparent 60%), radial-gradient(900px 600px at 0% 100%, rgba(47,116,216,.09), transparent 60%), radial-gradient(900px 600px at 100% 100%, rgba(224,123,44,.08), transparent 60%), #0b0d11 !important; }
.rtp-6m-ov .rlc-ov-body { padding: 0 !important; overflow: auto; }
.rtp-ms { box-sizing: border-box; min-height: 100vh; width: min(1320px, 100%); margin: 0 auto; padding: calc(var(--rlc-ui-top, 0px) + 32px) 48px 72px; display: flex; flex-direction: column; gap: 32px; justify-content: safe center; color: #f4f6fa; }
.rtp-ov-top { display: grid; justify-items: center; gap: 10px; text-align: center; }
.rtp-ms-kicker { display: inline-flex; align-items: center; gap: 12px; color: #f2cf83; font-size: 13px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
.rtp-ms-crest { line-height: 0; filter: drop-shadow(0 6px 16px rgba(0,0,0,0.5)); }
.rtp-ov-title { margin: 0; font-size: 40px; font-weight: 850; letter-spacing: -0.02em; display: inline-flex; align-items: center; gap: 12px; color: #ffffff; }
.rtp-ov-title.found { color: #f2cf83; }
.rtp-ov-title.error { color: #f87171; font-size: 32px; }
.rtp-live-dot { width: 12px; height: 12px; border-radius: 50%; background: #4ade80; box-shadow: 0 0 14px #4ade80; display: inline-block; }
.rtp-ms-stage { display: grid; grid-template-columns: minmax(0, 1fr) 140px minmax(0, 1fr); gap: 20px; align-items: center; }
.rtp-ms-col { display: grid; gap: 12px; }
.rtp-ms-ch { display: flex; align-items: center; gap: 10px; padding: 0 6px 10px; border-bottom: 1px solid rgba(255,255,255,0.08); }
.rtp-ms-col.blue .rtp-ms-ch { border-bottom-color: rgba(59,130,246,0.4); }
.rtp-ms-col.orange .rtp-ms-ch { border-bottom-color: rgba(249,115,22,0.4); flex-direction: row-reverse; }
.rtp-ms-side-t { font-size: 16px; font-weight: 800; letter-spacing: 0.02em; }
.rtp-ms-col.blue .rtp-ms-side-t { color: #93c5fd; }
.rtp-ms-col.orange .rtp-ms-side-t { color: #fdba74; }
.rtp-ms-avg { margin-left: auto; font-size: 12.5px; color: #8c96a8; font-weight: 700; }
.rtp-ms-col.orange .rtp-ms-avg { margin-left: 0; margin-right: auto; }
.rtp-ms-row { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 14px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); transition: border-color 0.14s; }
.rtp-ms-row.rev { flex-direction: row-reverse; text-align: right; }
.rtp-ms-row.me { background: rgba(242,207,131,0.08); border-color: rgba(242,207,131,0.45); }
.rtp-ms-info { flex: 1; min-width: 0; display: grid; gap: 3px; }
.rtp-ms-ntop { display: flex; align-items: center; gap: 7px; font-size: 16px; }
.rtp-ms-row.rev .rtp-ms-ntop { justify-content: flex-end; }
.rtp-ms-info small { font-size: 13px; color: #9ea8bc; }
.rtp-ms-rk { display: flex; align-items: center; gap: 8px; flex: none; }
.rtp-ms-row.rev .rtp-ms-rk { flex-direction: row-reverse; }
.rtp-ms-rk-img { width: 34px; height: 34px; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.45)); }
.rtp-ms-mid { display: grid; justify-items: center; gap: 4px; text-align: center; }
.rtp-ms-mid b { font-size: 32px; font-weight: 900; color: #f2cf83; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.rtp-ms-mid small { font-size: 12px; color: #8c96a8; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }
.rtp-ov-load { width: min(640px, 100%); margin: 0 auto; display: grid; gap: 10px; }
.rtp-ov-load.center { justify-items: center; text-align: center; }
.rtp-ov-track { height: 8px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.rtp-ov-track i { display: block; height: 100%; background: linear-gradient(90deg, #d9a943, #f6d57a); border-radius: 999px; transition: width 0.2s ease; }
.rtp-ov-lrow { display: flex; justify-content: space-between; align-items: center; font-size: 13.5px; color: #d5dce9; font-weight: 700; }
.rtp-ov-msg { font-size: 12.5px; color: #8c96a8; }
.rtp-ov-live-pill { display: inline-flex; align-items: center; gap: 9px; padding: 7px 16px; border-radius: 999px; background: rgba(74,222,128,0.1); border: 1px solid rgba(74,222,128,0.32); color: #86efac; font-weight: 700; font-size: 14px; }
.rtp-ov-note { margin: 0; font-size: 13.5px; color: #9ea8bc; }
.rtp-ov-err { margin: 0; font-size: 15px; font-weight: 700; color: #fca5a5; }
.rtp-ov-res { display: grid; justify-items: center; gap: 8px; }
.rtp-ov-score { font-size: 56px; font-weight: 900; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.rtp-ov-score.win, .rtp-ov-delta.win { color: #59d08c; }
.rtp-ov-score.loss, .rtp-ov-delta.loss { color: #f87171; }
.rtp-ov-delta { font-size: 20px; font-weight: 800; }
.rtp-ov-promo { padding: 7px 16px; border-radius: 999px; background: rgba(242,207,131,0.16); border: 1px solid rgba(242,207,131,0.45); color: #f2cf83; font-size: 13.5px; font-weight: 800; }
.rtp-ov-acts { display: flex; justify-content: center; align-items: center; gap: 14px; flex-wrap: wrap; }
.rtp-ghost-btn { border: 0; background: transparent; color: #8c96a8; font: 600 13.5px/1 inherit; padding: 10px 14px; border-radius: 8px; cursor: pointer; }
.rtp-ghost-btn:hover:not(:disabled) { color: #f4f6fa; background: rgba(255,255,255,0.06); }
.rtp-discord.no-right { grid-template-columns: 62px 214px minmax(0, 1fr); }
.rtp-dm-nav { display: flex; align-items: center; gap: 9px; width: 100%; padding: 8px 10px; border-radius: 7px; border: 0; background: transparent; color: #b5bac1; font: 700 13.5px/1 inherit; cursor: pointer; text-align: left; }
.rtp-dm-nav:hover { background: rgba(255,255,255,0.06); color: #f2f3f5; }
.rtp-dm-nav.on { background: rgba(242,207,131,0.14); color: #f2cf83; }
.rtp-dm-nav-ic { display: inline-flex; color: currentColor; }
.rtp-dm-col { display: grid; gap: 1px; flex: 1; min-width: 0; text-align: left; }
.rtp-dm-sub { font-size: 10.5px; color: #8c95a6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rtp-dm-sub.party { color: #59d08c; font-weight: 700; }
.rtp-grp-av { width: 26px; height: 26px; border-radius: 50%; background: linear-gradient(135deg, #d9a943, #7c5919); color: #141108; display: inline-flex; align-items: center; justify-content: center; flex: none; }
.rtp-dm-row.grp .rtp-dm-nm { color: #f2cf83; font-weight: 700; }
.rtp-fr-tabs { display: flex; gap: 6px; align-items: center; }
.rtp-fr-tab { padding: 4px 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); color: #9ea6b6; font: 700 12px/1.2 inherit; cursor: pointer; }
.rtp-fr-tab:hover { color: #f4f6fa; background: rgba(255,255,255,0.08); }
.rtp-fr-tab.on { background: rgba(242,207,131,0.16); border-color: rgba(242,207,131,0.45); color: #f2cf83; }
.rtp-friends-wrap { display: grid; gap: 12px; padding: 6px 2px 16px; }
.rtp-fr-search { width: 100%; box-sizing: border-box; margin: 0 !important; }
.rtp-fr-list { display: grid; gap: 8px; }
.rtp-fr-row { display: flex; align-items: center; gap: 12px; padding: 11px 14px; border-radius: 10px; background: rgba(255,255,255,0.025); border: 1px solid rgba(255,255,255,0.06); }
.rtp-fr-row.in-party { border-color: rgba(89,208,140,0.4); background: rgba(89,208,140,0.05); }
.rtp-fr-info { flex: 1; min-width: 0; display: grid; gap: 4px; }
.rtp-fr-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 14px; }
.rtp-fr-sub { font-size: 11.5px; color: #9ea6b6; }
.rtp-fr-badge { font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.03em; }
.rtp-fr-badge.party { background: rgba(89,208,140,0.16); color: #59d08c; border: 1px solid rgba(89,208,140,0.35); }
.rtp-fr-badge.stack { background: rgba(242,207,131,0.16); color: #f2cf83; border: 1px solid rgba(242,207,131,0.35); }
.rtp-fr-acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.rtp-chem-wrap { display: flex; align-items: center; gap: 8px; font-size: 11px; color: #9ea6b6; }
.rtp-chem-bar { flex: 1; max-width: 140px; height: 5px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.rtp-chem-bar i { display: block; height: 100%; background: linear-gradient(90deg, #d9a943, #59d08c); border-radius: 999px; }
.rtp-choice.gold-box { border-color: rgba(242,207,131,0.5) !important; background: rgba(242,207,131,0.09) !important; }
.rtp-danger-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 6px 9px; border-radius: 7px; border: 1px solid rgba(248,113,113,0.3); background: rgba(248,113,113,0.08); color: #fca5a5; font: 700 12px/1 inherit; cursor: pointer; }
.rtp-danger-btn:hover { background: rgba(248,113,113,0.18); border-color: rgba(248,113,113,0.55); }
.rtp-danger-btn.armed { background: #dc2626; border-color: #ef4444; color: #fff; }
.rtp-danger-btn.full { width: 100%; padding: 8px 10px; }
.rtp-tpl-cnt { margin-left: 5px; font-size: 10px; opacity: 0.65; font-variant-numeric: tabular-nums; }
.rtp-ft-toggle { display: inline-flex; align-items: center; gap: 5px; border-color: rgba(242,207,131,0.38) !important; color: #f2cf83 !important; }
.rtp-ft-toggle.on { background: rgba(242,207,131,0.2) !important; }
.rtp-ft-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 7px 9px; border-radius: 8px; background: rgba(242,207,131,0.06); border: 1px solid rgba(242,207,131,0.24); }
.rtp-ft-lbl { font-size: 10px; font-weight: 800; letter-spacing: 0.08em; color: #f2cf83; margin-right: 2px; }
.rtp-ft-pill { padding: 4px 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.1); background: rgba(16,19,27,0.85); color: #cfd5e2; font: 700 11.5px/1.2 inherit; cursor: pointer; }
.rtp-ft-pill:hover { border-color: rgba(242,207,131,0.45); color: #fff; }
.rtp-ft-pill.on { background: rgba(242,207,131,0.18); border-color: #f2cf83; color: #f2cf83; }
.rtp-ft-next { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; padding: 4px 9px; border-radius: 6px; border: 1px solid rgba(125,211,252,0.35); background: rgba(125,211,252,0.1); color: #7dd3fc; font: 700 11.5px/1.2 inherit; cursor: pointer; }
.rtp-ft-next:hover { background: rgba(125,211,252,0.2); }
.rtp-dm-prof { display: flex; flex-direction: column; overflow-y: auto; padding: 0 !important; }
.rtp-grp-rh { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 8px; font-size: 11px; color: #9ea6b6; letter-spacing: 0.05em; border-bottom: 1px solid rgba(255,255,255,0.06); }
.rtp-grp-mlist { display: grid; gap: 6px; padding: 10px 10px; }
.rtp-grp-mrow { display: flex; align-items: center; gap: 9px; padding: 7px 8px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.05); }
.rtp-grp-mrow.me { border-color: rgba(242,207,131,0.35); background: rgba(242,207,131,0.06); }
.rtp-grp-macts { display: flex; gap: 4px; }
.rtp-mini-btn { padding: 3px 7px; border-radius: 5px; border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05); color: #cfd5e2; font: 700 10.5px/1.2 inherit; cursor: pointer; }
.rtp-mini-btn:hover { background: rgba(255,255,255,0.12); color: #fff; }
.rtp-mini-btn.gold { border-color: rgba(89,208,140,0.45); color: #59d08c; background: rgba(89,208,140,0.12); }
.rtp-grp-foot { margin-top: auto; padding: 10px; display: grid; gap: 6px; border-top: 1px solid rgba(255,255,255,0.06); }
.rtp-grp-foot .rlc-btn { width: 100%; justify-content: center; }
.rtp-msg { position: relative; }
.rtp-msg-reply { opacity: 0; margin-left: auto; display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: #1a1e2b; color: #cfd5e2; font: 700 11px/1.2 inherit; cursor: pointer; transition: opacity 0.12s ease, border-color 0.12s ease; }
.rtp-msg:hover .rtp-msg-reply, .rtp-msg-reply:focus { opacity: 1; }
.rtp-msg-reply:hover { border-color: #f2cf83; color: #f2cf83; }
.rtp-reply-ref { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: #8c95a6; margin-bottom: 3px; padding: 2px 8px; border-left: 2px solid rgba(242,207,131,0.5); background: rgba(255,255,255,0.025); border-radius: 0 5px 5px 0; overflow: hidden; }
.rtp-reply-ref b { color: #cfd5e2; flex: none; }
.rtp-reply-ref span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rtp-reply-ref-ic { display: inline-flex; color: #f2cf83; flex: none; }
.rtp-reply-bar { display: grid; gap: 6px; padding: 8px 10px; border-radius: 9px; background: rgba(242,207,131,0.08); border: 1px solid rgba(242,207,131,0.34); }
.rtp-reply-bar-top { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #cfd5e2; }
.rtp-reply-snip { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #9ea6b6; font-style: italic; }
.rtp-reply-x { border: 0; background: transparent; color: #9ea6b6; cursor: pointer; display: inline-flex; padding: 2px; border-radius: 5px; }
.rtp-reply-x:hover { color: #fff; background: rgba(255,255,255,0.1); }
.rtp-risky-tag { display: inline-flex; align-items: center; margin-left: 5px; padding: 1px 6px; border-radius: 5px; background: rgba(248,113,113,0.18); border: 1px solid rgba(248,113,113,0.45); color: #fca5a5; font: 800 9.5px/1.3 inherit; letter-spacing: 0.05em; }
.rtp-tpl.risky-on { border-color: rgba(248,113,113,0.55) !important; background: rgba(248,113,113,0.1) !important; }
.rtp-chem-pill { font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; letter-spacing: 0.02em; }
.rtp-chem-pill.pos { background: rgba(89,208,140,0.16); color: #59d08c; }
.rtp-chem-pill.mid { background: rgba(242,207,131,0.14); color: #f2cf83; }
.rtp-chem-pill.neg { background: rgba(248,113,113,0.16); color: #fca5a5; }
.rtp-choose-row { margin-top: 6px; display: flex; gap: 8px; }
@media (max-width: 1220px) {
.rtp-discord { --rail: 58px; grid-template-columns: 58px 188px minmax(0, 1fr) 224px; }
.rtp-discord.no-right { grid-template-columns: 58px 188px minmax(0, 1fr); }
}

/* ---- Road to Pro pages: the measures of DESIGN.md */
.rp-page { display: grid; gap: 24px; min-width: 0; }
.rp-page.fill { height: calc(100vh - 420px); min-height: 480px; grid-template-rows: minmax(0, 1fr); }
.rp-ov .rlc-ov-title { overflow-wrap: anywhere; }
.rp-page .up, .rp-ov .up, .rtp-discord .up { color: var(--rlc-ok); }
.rp-page .down, .rp-ov .down, .rtp-discord .down { color: var(--rlc-bad); }
.rp-page b.gold, .rp-ov b.gold { color: var(--rlc-gold); }
.rp-page .dim, .rp-ov .dim { color: var(--rlc-text-faint); }
.rp-page .num, .rp-ov .num, .rp-person .num { font-family: var(--rlc-font-num); font-variant-numeric: tabular-nums; }
.rp-stage { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 1.15fr) minmax(0, 1fr); align-items: center; gap: 28px; }
.rp-stage > .rp-card { width: 100%; max-width: 430px; box-sizing: border-box; }
.rp-stage > .rp-card:last-child { justify-self: end; }
.rp-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; min-height: 0; align-items: start; }
.fill > .rp-two, .fill .rp-two { align-items: stretch; }
.rp-two.wide-left { grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); align-items: stretch; }
.rp-two.side { grid-template-columns: minmax(0, 1.9fr) minmax(330px, 1fr); }
.rp-two.cups { grid-template-columns: minmax(380px, 1fr) minmax(0, 1.35fr); }
.rp-three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; align-items: start; }
.rp-col { display: flex; flex-direction: column; gap: 20px; min-height: 0; min-width: 0; }
.fill .rp-col { overflow-y: auto; scrollbar-width: thin; }
.rp-card { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding: 22px 30px 18px; border-radius: 22px; box-sizing: border-box; background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 18px 40px rgba(0,0,0,.25); }
.rp-col > .rp-card { flex: none; }
.rp-two.side > .rp-card:not(.grow) { overflow-y: auto; scrollbar-width: thin; }
.rp-card-h { display: flex; align-items: center; gap: 14px; margin-bottom: 8px; min-height: 32px; flex: none; }
.rp-card-h h3 { margin: 0; font-size: 19px; font-weight: 700; overflow-wrap: anywhere; }
.rp-card-r { margin-left: auto; display: flex; align-items: center; gap: 10px; flex: none; }
.rp-card-r small { color: var(--rlc-text-faint); font-size: 13px; text-align: right; }
.rp-card h4, .rp-person h4, .rp-ov h4 { margin: 16px 0 6px; font-size: 14px; font-weight: 650; color: var(--rlc-text-dim); }
.rp-kv { display: flex; align-items: baseline; justify-content: space-between; gap: 18px; padding: 11px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-kv > span { color: var(--rlc-text-dim); font-size: 16px; }
.rp-kv > b { font-size: 18px; text-align: right; overflow-wrap: anywhere; }
.rp-card > .rp-kv:last-child { border-bottom: 0; }
.rp-bar { height: 6px; margin: 2px 0 8px; border-radius: 99px; background: rgba(255,255,255,.09); overflow: hidden; flex: none; }
.rp-bar i { display: block; height: 100%; border-radius: 99px; background: var(--rlc-gold); }
.rp-bar.bad i { background: var(--rlc-bad); }
.rp-note { margin: 10px 0 4px; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.5; }
.rp-say { margin: 10px 0 4px; font-size: 16px; line-height: 1.5; }
.rp-say.bad { color: var(--rlc-bad); }
.rp-say.ok { color: var(--rlc-ok); }
.rp-quote { margin: 12px 0 0; padding-left: 14px; border-left: 2px solid rgba(255,255,255,.16); color: var(--rlc-text-dim); font-size: 15px; line-height: 1.5; }
.rp-empty { display: grid; justify-items: center; align-content: center; gap: 12px; padding: 34px 10px; flex: 1; text-align: center; color: var(--rlc-text-dim); font-size: 16px; }
.rp-empty p { margin: 0; max-width: 460px; line-height: 1.5; }
.rp-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; }
.rp-acts:empty { display: none; }
.rp-page *, .rp-ov * { scrollbar-color: rgba(255,255,255,.2) transparent; }
.rp-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; padding-right: 6px; }
.rp-scroll.shows { flex: none; max-height: calc(100vh - 620px); min-height: 260px; }
.rp-scroll.short { max-height: 236px; }
.rp-page button, .rp-ov button { font-family: inherit; }
.rp-more { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; padding: 4px 0; border: 0; background: none; color: var(--rlc-gold); font-size: 15px; font-weight: 650; cursor: pointer; text-align: left; }
.rp-more:hover { color: var(--rlc-gold-2); }
.rp-name { padding: 0; border: 0; background: none; color: inherit; font-size: inherit; font-weight: 700; cursor: pointer; text-align: left; }
.rp-name:hover { color: var(--rlc-gold-2); text-decoration: underline; text-underline-offset: 3px; }
.rp-cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* the middle of a stage: no frame, one decision */
.rp-center { position: relative; display: grid; justify-items: center; text-align: center; gap: 8px; padding-top: 18px; min-width: 0; }
.rp-arc { position: absolute; left: 50%; top: -14px; width: min(1180px, 66vw); height: 300px; transform: translateX(-50%); border-radius: 50%; border-top: 2px solid rgba(240,199,104,.75); box-shadow: 0 -10px 30px -12px rgba(240,199,104,.55); -webkit-mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent); mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent); pointer-events: none; z-index: -1; }
.rp-hero-k { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 26px; color: var(--rlc-gold); font-size: 16px; font-weight: 700; }
.rp-hero-k span { color: var(--rlc-text-dim); font-weight: 500; }
.rp-hero-k.now span { color: var(--rlc-text); font-weight: 700; }
.rp-hero-t { margin: 6px 0 0; font-size: 38px; line-height: 1.12; font-weight: 750; text-wrap: balance; overflow-wrap: anywhere; }
.rp-hero-p { margin: 4px 0 0; max-width: 560px; color: var(--rlc-text-dim); font-size: 17px; line-height: 1.5; }
.rp-go { display: inline-flex; align-items: center; justify-content: center; min-width: 420px; min-height: 66px; margin-top: 16px; padding: 8px 26px; box-sizing: border-box; border: 0; border-radius: 16px; background: linear-gradient(180deg, #f3cd72, #d9a943); color: #17130a; font-size: 21px; font-weight: 750; cursor: pointer; box-shadow: 0 10px 34px rgba(229,180,83,.3), inset 0 1px 0 rgba(255,255,255,.4); transition: transform .12s, box-shadow .12s; }
.rp-go:hover:not(:disabled), .rp-go:focus-visible { transform: translateY(-1px); box-shadow: 0 14px 40px rgba(229,180,83,.42), inset 0 1px 0 rgba(255,255,255,.4); }
.rp-go:disabled { opacity: .45; cursor: default; box-shadow: none; }
.rp-acts .rp-go { min-width: 300px; min-height: 56px; margin-top: 0; font-size: 18px; }
.rp-risk { display: flex; align-items: flex-start; gap: 8px; max-width: 520px; margin: 10px 0 0; color: var(--rlc-text); font-size: 15px; line-height: 1.45; text-align: left; }
.rp-risk svg { flex: none; margin-top: 3px; color: var(--rlc-gold); }
.rp-sub { margin: 8px 0 0; color: var(--rlc-text-dim); font-size: 15px; max-width: 520px; }
.rp-six { overflow: visible; display: block; }
.rp-six-halo { transform-origin: 60px 58px; animation: rp-halo 4.5s ease-in-out infinite; }
@keyframes rp-halo { 0%, 100% { opacity: .55; transform: scale(.96); } 50% { opacity: 1; transform: scale(1.04); } }
@media (prefers-reduced-motion: reduce) { .rp-six-halo { animation: none; } }
.rtp-av.official { background: #12151e; overflow: hidden; box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); }
.rtp-av.official.rlcs img { object-fit: contain; padding: 3px; box-sizing: border-box; border-radius: 0; }
.rp-crest { height: 178px; display: grid; place-items: center; }
.rp-center-t { font-size: 34px; font-weight: 750; }
.rp-center-m { color: var(--rlc-text-dim); font-size: 18px; }
.rp-center-m b { color: var(--rlc-text); font-size: 24px; }

.rp-slots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.rp-slots > div { display: grid; gap: 2px; padding-top: 8px; border-top: 3px solid var(--rlc-gold); min-width: 0; }
.rp-slots > div.used { border-top-color: rgba(255,255,255,.18); }
.rp-slots small { color: var(--rlc-text-faint); font-size: 13px; }
.rp-slots span { font-size: 15px; overflow-wrap: anywhere; }
.rp-slots .used span { color: var(--rlc-text-dim); }
.rp-todo { display: grid; grid-template-columns: 92px minmax(0, 1fr) auto; gap: 18px; align-items: center; padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-todo:last-child { border-bottom: 0; }
.rp-todo-w { display: grid; }
.rp-todo-w small { color: var(--rlc-text-faint); font-size: 13px; }
.rp-todo-t b { font-size: 17px; }
.rp-todo-t p { margin: 2px 0 0; color: var(--rlc-text-dim); font-size: 14.5px; line-height: 1.45; }
.rp-todo.problem .rp-todo-t b { color: var(--rlc-bad); }
.rp-moment, .rp-log { display: grid; grid-template-columns: 76px minmax(0, 1fr) 16px; gap: 14px; align-items: center; width: 100%; padding: 10px 0; border: 0; border-bottom: 1px solid rgba(255,255,255,.07); background: none; color: inherit; text-align: left; font-size: 15px; }
.rp-moment:last-child, .rp-log:last-child { border-bottom: 0; }
.rp-moment small { display: block; color: var(--rlc-text-dim); font-size: 14px; }
button.rp-moment, button.rp-log, button.rp-line, button.rp-tr { cursor: pointer; }
button.rp-moment:hover, button.rp-log:hover, button.rp-line:hover, button.rp-tr:hover { background: rgba(255,255,255,.045); }

/* rows and tables */
.rp-line { display: grid; grid-template-columns: 136px minmax(0, 1fr) minmax(0, 1fr) auto; gap: 14px; align-items: center; width: 100%; padding: 10px 6px; box-sizing: border-box; border: 0; border-bottom: 1px solid rgba(255,255,255,.07); background: none; color: inherit; font-size: 15px; text-align: left; }
.rp-line.two { grid-template-columns: minmax(0, 1fr) auto; }
.rp-line.wide { grid-template-columns: 64px minmax(0, 1fr) 48px minmax(0, 1fr) 62px; }
.rp-line > :last-child { text-align: right; }
.rp-line .rlc-btn { justify-self: end; }
.rp-list > .rp-line:last-child { border-bottom: 0; }
.rp-sess { display: grid; grid-template-columns: 64px minmax(0, 1fr) auto 100px; gap: 14px; align-items: center; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 15px; }
.rp-sess small { display: block; color: var(--rlc-text-faint); font-size: 13.5px; }
.rp-sess > :last-child { text-align: right; }
.rp-list > .rp-sess:last-child { border-bottom: 0; }
.rp-tr { display: grid; align-items: center; gap: 14px; width: 100%; min-height: 48px; padding: 6px 12px; box-sizing: border-box; border: 0; border-bottom: 1px solid rgba(255,255,255,.06); border-left: 3px solid transparent; background: none; color: inherit; font-size: 16px; text-align: left; }
.rp-tr.th { min-height: 34px; color: var(--rlc-text-faint); font-size: 13.5px; flex: none; padding-right: 20px; }
.rp-tr.me { background: rgba(229,180,83,.12); border-left-color: var(--rlc-gold); }
.rp-tr.line { border-bottom: 2px solid var(--rlc-gold); }
.rp-tr.six { grid-template-columns: 44px minmax(0, 1fr) 150px 90px; }
.rp-tr.six > :last-child, .rp-tr.six > :nth-child(3) { text-align: right; }
.rp-tr-n { display: flex; align-items: center; gap: 12px; min-width: 0; }
.rp-tr-n small { color: var(--rlc-text-faint); }
.rp-tr.rlcs { grid-template-columns: 40px minmax(0, 1fr) 70px 130px 76px minmax(150px, .7fr); }
.rp-tr.runs { grid-template-columns: 116px minmax(0, 1.5fr) minmax(0, 1fr) 100px 110px 90px; }
.rp-tr.runs > :nth-child(n+5) { text-align: right; }
.rp-tr.money { grid-template-columns: 116px minmax(0, 1fr) minmax(0, 1.2fr) 100px; }
.rp-tr.money > :last-child { text-align: right; }
.rp-tr.squad { grid-template-columns: 44px minmax(0, 1fr) 140px 50px; min-height: 60px; }
.rp-state { flex: none; padding: 4px 11px; border-radius: 99px; border: 1px solid rgba(255,255,255,.14); color: var(--rlc-text-dim); font-size: 13.5px; font-weight: 650; white-space: nowrap; }
.rp-state.gold { border-color: rgba(229,180,83,.5); color: var(--rlc-gold); }
.rp-state.ok { border-color: rgba(79,200,131,.4); color: var(--rlc-ok); }
.rp-state.bad { border-color: rgba(232,102,95,.45); color: var(--rlc-bad); }

/* cups */
.rp-logo { flex: none; display: grid; place-items: center; }
.rp-logo img, .rp-logo svg { max-width: 100%; max-height: 100%; }
.rp-cup { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 14px; align-items: center; width: 100%; padding: 11px 12px; border: 0; border-left: 3px solid transparent; border-bottom: 1px solid rgba(255,255,255,.06); background: none; color: inherit; text-align: left; cursor: pointer; }
.rp-cup:hover { background: rgba(255,255,255,.045); }
.rp-cup.on { background: rgba(229,180,83,.12); border-left-color: var(--rlc-gold); }
.rp-cup-t { min-width: 0; }
.rp-cup-t b { display: block; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-cup-t small { color: var(--rlc-text-dim); font-size: 14px; }
.rp-cup-h { display: flex; align-items: center; gap: 20px; }
.rp-cup-h > div { flex: 1; min-width: 0; }
.rp-cup-h h2 { margin: 0 0 4px; font-size: 26px; line-height: 1.2; overflow-wrap: anywhere; }
.rp-cup-h > div > span { color: var(--rlc-text-dim); font-size: 15px; }
.rp-vs { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 20px; align-items: center; margin: 22px 0 8px; padding: 18px 0; border-top: 1px solid rgba(255,255,255,.08); border-bottom: 1px solid rgba(255,255,255,.08); }
.rp-vs > div { min-width: 0; }
.rp-vs > div:last-child { text-align: right; }
.rp-vs b { display: block; font-size: 23px; overflow-wrap: anywhere; }
.rp-vs small { color: var(--rlc-text-dim); font-size: 14px; }
.rp-vs > span { color: var(--rlc-text-faint); font-size: 18px; font-family: var(--rlc-font-num); }
.rp-facts { margin-top: 18px; }

/* RLCS */
.rp-rlcs { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 20px; min-height: 0; }
.rp-path { display: flex; min-width: 0; padding-top: 4px; overflow-x: auto; scrollbar-width: none; }
.rp-step { position: relative; flex: 1 0 92px; display: grid; justify-items: center; align-content: start; gap: 3px; padding: 0 4px; text-align: center; }
.rp-step::before { content: ""; position: absolute; top: 8px; left: 0; right: 0; height: 2px; background: rgba(255,255,255,.14); }
.rp-step:first-child::before { left: 50%; }
.rp-step:last-child::before { right: 50%; }
.rp-step i { position: relative; width: 14px; height: 14px; margin: 1px 0 6px; border-radius: 50%; background: #171a21; border: 2px solid rgba(255,255,255,.3); box-sizing: border-box; }
.rp-step.major i { width: 18px; height: 18px; margin: -1px 0 4px; border-radius: 5px; transform: rotate(45deg); }
.rp-step.done i { background: rgba(255,255,255,.5); }
.rp-step.near i { background: var(--rlc-gold); border-color: var(--rlc-gold); }
.rp-step b { font-size: 14px; line-height: 1.25; }
.rp-step small { color: var(--rlc-text-faint); font-size: 13px; }
.rp-step.near small { color: var(--rlc-gold); }
.rp-points { display: flex; flex-wrap: wrap; gap: 8px 20px; }
.rp-points > div { display: grid; }
.rp-points small { color: var(--rlc-text-faint); font-size: 13px; }

/* team */
.rp-mates { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; flex: none; }
.rp-mate { display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 8px 14px; align-items: center; padding: 16px 18px; border-radius: 18px; border: 1px solid rgba(255,255,255,.08); background: rgba(18,21,28,.8); color: inherit; text-align: left; cursor: pointer; min-height: 112px; align-content: center; }
.rp-mate:hover { border-color: rgba(255,255,255,.2); }
.rp-mate.on { border-color: var(--rlc-gold); background: rgba(229,180,83,.09); }
.rp-mate > div { min-width: 0; display: grid; gap: 2px; }
.rp-mate b { font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-mate span { color: var(--rlc-text-dim); font-size: 14.5px; }
.rp-mate small { color: var(--rlc-text-faint); font-size: 13.5px; }
.rp-mate-s { grid-column: 1 / -1; }
.rp-mate-s .rp-bar { margin: 2px 0 0; }
.rp-mate.free { grid-template-columns: 1fr; justify-items: center; border-style: dashed; background: none; }
.rp-cand { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto auto auto; gap: 18px; align-items: center; padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-cand > div { min-width: 0; }
.rp-cand small { display: block; color: var(--rlc-text-dim); font-size: 14px; }
.rp-fit { display: grid; font-size: 14px; }
.rp-ratings { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 14px 0 6px; }
.rp-ratings > div { display: grid; justify-items: center; align-content: start; gap: 2px; text-align: center; }
.rp-ratings img { width: 52px; height: 52px; object-fit: contain; }
.rp-ratings small { color: var(--rlc-text-faint); font-size: 13px; }
.rp-ratings b { font-size: 20px; }
.rp-ratings span { color: var(--rlc-text-dim); font-size: 13.5px; }
.rp-ratings .rp-lb-pos { color: var(--rlc-gold); font-size: 11.5px; font-weight: 700; margin-top: 2px; line-height: 1.25; }
.rtp-dm-prof .rp-ratings .rp-lb-pos { font-size: 10.5px; }
/* pre-match cup lineup & strength */
.rp-matchup { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; margin: 12px 0 10px; }
.rp-mcol { display: grid; gap: 8px; align-content: start; padding: 12px 14px; border-radius: 14px; background: rgba(255,255,255,.03); border: 1px solid rgba(255,255,255,.08); }
.rp-mcol.mine { border-top: 3px solid #4a8df0; }
.rp-mcol.opp { border-top: 3px solid #f0873a; }
.rp-mcol-h { display: flex; align-items: center; gap: 8px; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-mcol-h img { width: 26px; height: 26px; object-fit: contain; flex: none; }
.rp-mcol-h b { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rp-mcol-h small { margin-left: auto; color: var(--rlc-text-faint); font-size: 12px; white-space: nowrap; }
.rp-mrow { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 10px; background: rgba(255,255,255,.025); }
.rp-mrow-i { flex: 1; min-width: 0; display: grid; gap: 2px; }
.rp-mrow-n { display: flex; align-items: center; gap: 6px; font-size: 14px; }
.rp-mrow-sub { font-size: 12px; color: var(--rlc-text-dim); }
.rp-mrow-peak { font-size: 11px; color: var(--rlc-text-faint); }
.rp-mrow-rk { width: 32px; height: 32px; object-fit: contain; flex: none; filter: drop-shadow(0 3px 8px rgba(0,0,0,.45)); }
.rtp-brk-opp { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.rtp-brk-p { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 8px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.07); font-size: 12px; }
.rtp-brk-p img.rk { width: 20px; height: 20px; object-fit: contain; }
@media (max-width: 900px) { .rp-matchup { grid-template-columns: 1fr; } }

/* career */
.rp-path.levels { padding: 6px 0 4px; }
.rp-path.levels .rp-step b { font-size: 15px; }
.rp-ovr { display: flex; align-items: baseline; gap: 14px; }
.rp-ovr b { font-size: 52px; line-height: 1.1; color: var(--rlc-gold); }
.rp-ovr span { color: var(--rlc-text-dim); font-size: 15px; }
.rp-scout { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-scout small { display: block; color: var(--rlc-text-dim); font-size: 14px; }
.rp-scout > b { font-size: 22px; }
.rp-show { padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-show small { display: block; color: var(--rlc-text-dim); font-size: 14px; }
.rp-show .rp-acts { margin-top: 8px; }
.rp-offers { overflow-x: auto; scrollbar-width: thin; }
.rp-offer-r { display: grid; gap: 18px; align-items: start; padding: 11px 0; border-bottom: 1px solid rgba(255,255,255,.07); font-size: 16px; line-height: 1.4; }
.rp-offer-r > span:first-child { color: var(--rlc-text-dim); }
.rp-offer-r.head b { display: block; font-size: 20px; overflow-wrap: anywhere; }
.rp-offer-r.head small { color: var(--rlc-text-faint); font-size: 13.5px; }
.rp-offer-r.foot { border-bottom: 0; }
.rp-offer-r.foot .rp-acts { margin-top: 0; }

/* 6Mans */
.rp-strip { display: flex; align-items: center; gap: 20px; padding: 14px 24px; border-radius: 18px; border: 1px solid rgba(255,255,255,.08); background: rgba(18,21,28,.7); }
.rp-strip-l { display: flex; flex-wrap: wrap; gap: 10px; }
.rp-chip-b { display: inline-flex; gap: 8px; padding: 7px 14px; border-radius: 99px; border: 1px solid rgba(255,255,255,.12); background: none; color: inherit; font-size: 14.5px; cursor: pointer; }
.rp-chip-b:hover { border-color: rgba(255,255,255,.3); }

/* what opens over a page */
.rp-ov-b { display: grid; gap: 4px; }
.rp-ov-b .rp-acts { margin: 4px 0 8px; }
.rp-person { display: grid; gap: 10px; }
.rp-person-h { display: flex; align-items: center; gap: 18px; }
.rp-person-h > div:last-child { display: grid; gap: 2px; min-width: 0; }
.rp-person-h b { font-size: 21px; overflow-wrap: anywhere; }
.rp-person-h span { color: var(--rlc-text-dim); font-size: 14.5px; }
.rp-person-t { display: grid; gap: 4px; padding: 8px 0; }
.rp-person-t > small { color: var(--rlc-text-faint); font-size: 13.5px; }
.rp-person-t > div { display: flex; flex-wrap: wrap; gap: 6px 18px; }
.rp-person-t i { font-style: normal; color: var(--rlc-text-dim); }
.rp-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin: 14px 0; }
.rp-side { display: grid; gap: 8px; align-content: start; padding-top: 10px; border-top: 3px solid #4a8df0; }
.rp-side.orange { border-top-color: #f0873a; }
.rp-side > small { color: var(--rlc-text-dim); }
.rp-side > div { display: flex; justify-content: space-between; gap: 12px; }
.rp-run-h { display: flex; align-items: center; gap: 14px; color: var(--rlc-text-dim); }
.rp-run-h > b { margin-left: auto; font-size: 20px; color: var(--rlc-text); }
.rp-versus { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; margin: 8px 0 14px; color: var(--rlc-text-dim); }
.rp-versus b { font-size: 44px; }
.rp-versus b:first-child { text-align: right; }
.rp-home { display: grid; gap: 12px; justify-items: start; }
.rp-head-day { display: inline-flex; align-items: center; gap: 8px; padding: 7px 14px; border-radius: 99px; border: 1px solid rgba(229,180,83,.5); background: rgba(229,180,83,.1); color: var(--rlc-gold); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.rtp-dm-prof .rp-person { padding: 14px; }
.rtp-dm-prof .rp-person-h { flex-direction: column; align-items: flex-start; }
.rtp-dm-prof .rp-ratings img { width: 34px; height: 34px; }
.rtp-dm-prof .rp-ratings b { font-size: 15px; }
.rtp-dm-prof .rp-ratings span { font-size: 12px; }
.rtp-dm-prof .rp-kv { padding: 8px 0; }
.rtp-dm-prof .rp-kv > span, .rtp-dm-prof .rp-kv > b { font-size: 13.5px; }
.rtp-dm-prof .rp-sess { grid-template-columns: 1fr auto; font-size: 13px; }
.rtp-dm-prof .rp-sess > :nth-child(1), .rtp-dm-prof .rp-sess > :nth-child(3) { display: none; }
.rtp-dm-prof .rp-line { grid-template-columns: 1fr auto auto; font-size: 13px; padding: 8px 0; }
.rtp-dm-prof .rp-line > :nth-child(3) { display: none; }
.rtp-dm-prof > .rp-acts { padding: 0 14px 14px; }

@media (max-width: 1300px) {
  .rp-stage { grid-template-columns: 1fr 1fr; }
  .rp-stage > .rp-card { max-width: none; }
  .rp-center { grid-column: 1 / -1; order: -1; }
  .rp-go { min-width: 320px; }
  .rp-three { grid-template-columns: 1fr 1fr; }
  .rp-card { padding: 18px 22px 14px; }
  .rp-two.cups { grid-template-columns: minmax(320px, 1fr) minmax(0, 1.2fr); }
  .rp-tr.runs { grid-template-columns: 104px minmax(0, 1.5fr) 90px 100px; }
  .rp-tr.runs > :nth-child(3), .rp-tr.runs > :nth-child(6) { display: none; }
}
@media (max-width: 1100px) {
  .rp-page.fill { height: auto; }
  .rp-two, .rp-two.side, .rp-two.cups, .rp-two.wide-left, .rp-three { grid-template-columns: minmax(0, 1fr); }
  .rp-page.fill .rp-scroll { max-height: 56vh; }
  .rp-mates { grid-template-columns: 1fr; }
}
@media (max-width: 800px) {
  .rp-stage { grid-template-columns: minmax(0, 1fr); }
  .rp-go { min-width: 0; width: 100%; }
  .rp-todo { grid-template-columns: 1fr; gap: 6px; }
}

/* ---- Discord 2.1: rail pills, categories, dock, reactions, typing ---- */
.rtp-rail { overflow-x: visible; scrollbar-width: none; }
.rtp-srv { transition: border-radius .18s ease, background .18s ease, box-shadow .18s ease; }
.rtp-srv:hover, .rtp-srv.on { box-shadow: none; }
.rtp-srv.on { background: #3a3f52; }
.rtp-srv.pinged { box-shadow: 0 0 0 2px #ed4245; }
.rtp-srv::before { content: ""; position: absolute; left: calc((44px - var(--rail, 66px)) / 2); top: 50%; width: 4px; height: 38px; border-radius: 0 4px 4px 0; background: #fff; transform: translateY(-50%) scaleY(0); transition: transform .18s ease; }
.rtp-srv.unread::before { transform: translateY(-50%) scaleY(.22); }
.rtp-srv:hover::before { transform: translateY(-50%) scaleY(.55); }
.rtp-srv.on::before { transform: translateY(-50%) scaleY(1); }
.rtp-srv:focus-visible { outline: 2px solid #f2cf83; outline-offset: 2px; }
.rtp-srv-hn { display: grid; gap: 1px; min-width: 0; }
.rtp-vanity { justify-self: start; padding: 0; border: 0; background: none; color: #8fa3c7; font: 600 11.5px/1.35 ui-monospace, Consolas, monospace; cursor: pointer; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.rtp-vanity:hover, .rtp-vanity:focus-visible { color: #f2cf83; text-decoration: underline; }
.rtp-cat.btn { display: flex; align-items: center; gap: 5px; width: 100%; border: 0; background: none; cursor: pointer; text-align: left; font-family: inherit; }
.rtp-cat.btn:hover { color: #cfd6e4; }
.rtp-cat.btn i { font-style: normal; font-size: 10px; transition: transform .16s ease; }
.rtp-cat.btn.shut i { transform: rotate(-90deg); }
.rtp-me-txt { flex: 1; }
.rtp-me-txt small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rtp-dock { display: flex; gap: 1px; }
.rtp-dk { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 27px; height: 27px; border: 0; border-radius: 7px; background: none; color: #aeb7c8; cursor: pointer; transition: background .14s ease, color .14s ease, transform .1s ease; }
.rtp-dk:hover, .rtp-dk.on { background: rgba(255,255,255,.09); color: #fff; }
.rtp-dk:active { transform: scale(.92); }
.rtp-dk.off { color: #f0686b; }
.rtp-dk.off::after { content: ""; position: absolute; width: 19px; height: 2px; border-radius: 2px; background: currentColor; transform: rotate(-45deg); }
.rtp-chat-h { gap: 12px; }
.rtp-chat-h > b { flex: none; }
.rtp-topic { flex: 1; min-width: 0; padding-left: 12px; border-left: 1px solid rgba(255,255,255,.14); color: #99a3b5; font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rtp-new { display: flex; align-items: center; gap: 0; margin: 2px 0; }
.rtp-new::before { content: ""; flex: 1; height: 1px; background: #ed4245; }
.rtp-new span { padding: 1px 7px; border-radius: 4px; background: #ed4245; color: #fff; font-size: 10.5px; font-weight: 800; letter-spacing: .05em; }
.rtp-sys { padding: 2px 6px 2px 51px; color: #8e98ab; font-size: 12.5px; }
.rtp-msg:hover { background: rgba(255,255,255,.028); }
.rtp-msg.pinged:hover { background: rgba(242,207,131,0.14); }
.rtp-msg.slide { animation: rtp-in .22s ease-out; }
@keyframes rtp-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.rtp-hover { position: absolute; right: 10px; top: -13px; z-index: 2; display: flex; padding: 2px; border: 1px solid rgba(255,255,255,.12); border-radius: 9px; background: #242936; box-shadow: 0 5px 14px rgba(0,0,0,.35); opacity: 0; pointer-events: none; transform: translateY(3px); transition: opacity .12s ease, transform .12s ease; }
.rtp-msg:hover .rtp-hover { opacity: 1; pointer-events: auto; transform: none; }
.rtp-hover button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 26px; border: 0; border-radius: 7px; background: none; color: #cfd6e4; font-size: 14px; cursor: pointer; }
.rtp-hover button:hover { background: rgba(255,255,255,.1); }
.rtp-reacts { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
.rtp-react { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border: 1px solid rgba(255,255,255,.08); border-radius: 9px; background: rgba(255,255,255,.05); color: #c6cedd; font: 600 12px/1.5 inherit; cursor: pointer; transition: transform .1s ease, background .14s ease; }
.rtp-react:hover { background: rgba(255,255,255,.1); }
.rtp-react:active { transform: scale(.94); }
.rtp-react.mine { border-color: rgba(242,207,131,.6); background: rgba(242,207,131,.15); color: #f5dca4; }
.rtp-react b { font-variant-numeric: tabular-nums; }
.rtp-typing { display: flex; align-items: center; gap: 7px; padding: 2px 6px 4px 51px; color: #a4adbf; font-size: 12.5px; }
.rtp-dots { display: inline-flex; gap: 3px; margin-right: 3px; }
.rtp-dots i { width: 6px; height: 6px; border-radius: 50%; background: #c9d1e0; animation: rtp-dot 1s ease-in-out infinite; }
.rtp-dots i:nth-child(2) { animation-delay: .15s; }
.rtp-dots i:nth-child(3) { animation-delay: .3s; }
@keyframes rtp-dot { 0%, 60%, 100% { transform: none; opacity: .45; } 30% { transform: translateY(-4px); opacity: 1; } }
.rtp-lft-acts { display: flex; gap: 6px; margin-top: 6px; }
.rtp-lft-acts .rtp-mini-btn { padding: 4px 11px; font-size: 12.5px; line-height: 1.35; }
.rtp-tpl:disabled { opacity: .55; cursor: default; }
.rtp-discord .rp-try { flex: none; margin: 6px 0; padding: 16px 18px; }
@media (prefers-reduced-motion: reduce) { .rtp-msg.slide, .rtp-dots i { animation: none; } .rtp-srv, .rtp-srv::before, .rtp-hover, .rtp-react, .rtp-dk { transition: none; } }
/* a tryout: the ways to do it */
.rp-ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; margin: 8px 0 10px; }
.rp-way { display: grid; gap: 3px; padding: 11px 13px; border: 1px solid rgba(255,255,255,.1); border-radius: 11px; background: rgba(255,255,255,.03); color: inherit; font: inherit; text-align: left; cursor: pointer; transition: border-color .14s ease, background .14s ease; }
.rp-way:hover { background: rgba(255,255,255,.07); }
.rp-way.on { border-color: var(--rlc-gold); background: rgba(242,207,131,.1); }
.rp-way b { font-size: 14px; }
.rp-way small { color: var(--rlc-text-dim, #a4adbf); font-size: 12.5px; line-height: 1.35; }
/* ratings and the team's place on a player's card */
.rp-rate { justify-self: start; padding: 2px 8px; border-radius: 7px; background: rgba(242,207,131,.16); color: #f5dca4; font-size: 12.5px; font-weight: 800; font-variant-numeric: tabular-nums; }
.rp-rate.est { background: none; border: 1px dashed rgba(255,255,255,.28); color: #c3cbda; font-weight: 700; cursor: help; }
.rp-rate.est.sure { border-style: solid; }
.rp-tstand { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,.04); }
.rp-tstand div { display: grid; gap: 2px; min-width: 0; }
.rp-tstand small { color: #98a2b4; font-size: 12px; }
.rp-tstand b { font-size: 13px; }
.rtp-dm-prof .rp-tstand { grid-template-columns: 1fr; gap: 6px; }
/* the road is done */
.rp-goal { display: grid; grid-template-columns: 24px 1fr; gap: 10px; align-items: center; padding: 9px 0; border-bottom: 1px solid rgba(255,255,255,.07); }
.rp-goal:last-child { border-bottom: 0; }
.rp-goal i { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; border: 2px solid rgba(255,255,255,.22); font-style: normal; font-size: 12px; font-weight: 900; }
.rp-goal.met i { border-color: var(--rlc-ok); color: var(--rlc-ok); }
.rp-goal div { display: grid; gap: 1px; }
.rp-goal small { color: #98a2b4; font-size: 13px; }
.rp-pro-lead { margin: 0 0 14px; font-size: 17px; line-height: 1.45; }
.rp-pro-n { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
.rp-pro-n div { display: grid; gap: 3px; padding: 13px 14px; border-radius: 12px; background: rgba(242,207,131,.09); }
.rp-pro-n b { font-size: 21px; color: var(--rlc-gold); }
.rp-pro-n small { color: #a9b2c3; font-size: 12.5px; }
.rp-pro-six { display: flex; align-items: center; gap: 16px; margin-bottom: 8px; font-weight: 700; }

/* the road with a friend (duo-ui.js) */
.rp-duo-asks { display: grid; gap: 10px; margin-bottom: 18px; }
.rp-duo-ask { display: flex; align-items: center; gap: 20px; padding: 14px 26px; border-radius: 20px; background: linear-gradient(180deg, rgba(22,25,33,.92), rgba(14,16,22,.92)); border: 1px solid rgba(240,199,104,.45); }
.rp-duo-ask b { flex: 1; min-width: 0; font-size: 18px; }
.rp-duo-ask .rp-acts { margin: 0; }
.rp-duo-dot { display: inline-block; flex: none; width: 10px; height: 10px; margin-right: 8px; border-radius: 50%; background: rgba(255,255,255,.22); }
.rp-duo-dot.on { background: var(--rlc-ok); }
.rp-duo-dot.wait { background: var(--rlc-gold); }
.rp-duo-dot.bad { background: var(--rlc-bad); }
.rp-duo-line { display: grid; gap: 8px; margin: 14px 0 2px; }
.rp-duo-line > div { display: flex; align-items: center; gap: 6px; min-height: 34px; font-size: 16px; }
.rp-duo-line .rlc-btn { margin-left: 10px; }
.rp-duo-votes { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 12px 0 0; font-size: 16px; font-weight: 650; }
.rp-duo-stage { align-items: stretch; }
.rp-duo-page { height: calc(100vh - 420px); min-height: 600px; grid-template-rows: auto minmax(0, 1fr); }
.rp-duo-asks + .rp-page.fill, .rp-duo-asks + .rp-duo-page { height: calc(100vh - 510px); }
.rtp-dot.off { background: #747f8d; }
.rp-duo-stage .rp-center { align-content: start; gap: 6px; padding-top: 22px; }
.rp-duo-stage .rp-go { margin-top: 10px; }
.rp-duo-stage .rp-sub { margin: 4px 0 0; }
.rp-duo-stage .rp-acts { margin-top: 6px; }
.rp-duo-story { padding-top: 14px; }
.rp-duo-story .rp-two { flex: 1; align-items: stretch; gap: 48px; min-height: 0; }
.rp-duo-story .rp-two > div { display: flex; flex-direction: column; min-height: 0; }
.rp-duo-story h4 { margin: 0 0 4px; }
.rp-duo-none { padding: 60px 0 80px; }
.rp-duo-faces { display: flex; justify-content: center; }
.rp-duo-face { position: relative; display: block; border-radius: 50%; box-shadow: 0 0 0 4px rgba(12,14,20,.9), 0 14px 30px rgba(0,0,0,.5); }
.rp-duo-face + .rp-duo-face { margin-left: -16px; }
.rp-duo-face .rtp-dot { display: none; }
.rp-duo-face.off { filter: grayscale(1) brightness(.65); }
.rp-duo-who { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 20px; color: var(--rlc-text-dim); font-size: 16px; }
.rp-duo-rec { display: grid; justify-items: center; }
.rp-duo-rec b { font-size: 44px; line-height: 1.05; font-weight: 800; }
.rp-duo-rec span { color: var(--rlc-text-dim); font-size: 15px; }
.rp-duo-names { display: flex; justify-content: space-between; gap: 14px; padding: 4px 0 6px; font-size: 16px; }
.rp-duo-names b { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.rp-duo-stat { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: baseline; gap: 2px 10px; padding: 7px 0 8px; }
.rp-duo-stat b { font-size: 20px; }
.rp-duo-stat b:last-of-type { text-align: right; }
.rp-duo-stat span { color: var(--rlc-text-dim); font-size: 15px; }
.rp-duo-stat i { grid-column: 1 / -1; display: block; height: 4px; border-radius: 9px; background: rgba(255,255,255,.12); overflow: hidden; }
.rp-duo-stat u { display: block; height: 100%; background: var(--rlc-gold); }
.rp-duo-talk { height: 410px; }
.rp-duo-chat { display: flex; flex-direction: column; gap: 10px; }
.rp-duo-chat > div { align-self: flex-start; max-width: 86%; }
.rp-duo-chat > div.me { align-self: flex-end; text-align: right; }
.rp-duo-chat small { color: var(--rlc-text-faint); font-size: 12.5px; }
.rp-duo-chat p { margin: 2px 0 0; padding: 8px 14px; border-radius: 14px; background: rgba(255,255,255,.07); font-size: 15.5px; line-height: 1.4; overflow-wrap: anywhere; text-align: left; }
.rp-duo-chat .me p { background: rgba(229,180,83,.16); }
.rp-duo-chat > p.rp-note { background: none; padding: 0; }
.rp-duo-say { display: flex; align-items: center; gap: 10px; margin-top: 12px; }
.rp-duo-say .rlc-input { flex: 1; min-width: 0; }
.rp-duo-bar { display: flex; align-items: center; gap: 18px; width: 100%; padding: 16px 30px; box-sizing: border-box; border-radius: 24px; border: 1px solid rgba(255,255,255,.08); background: linear-gradient(180deg, rgba(22,25,33,.86), rgba(14,16,22,.86)); color: inherit; text-align: left; cursor: pointer; }
.rp-duo-bar:hover, .rp-duo-bar:focus-visible { border-color: rgba(240,199,104,.45); }
.rp-duo-bar > div { flex: 1; min-width: 0; display: grid; }
.rp-duo-bar b { font-size: 18px; }
.rp-duo-bar > div > span { color: var(--rlc-text-dim); font-size: 15px; }
.rp-duo-bar strong { font-size: 24px; }
.rp-duo-bar em { font-style: normal; color: var(--rlc-gold); font-weight: 650; font-size: 15px; }
.rp-duo-series { grid-template-columns: 76px minmax(0, 1.3fr) minmax(0, 1fr) auto; cursor: pointer; }
.rp-duo-big { display: grid; justify-items: center; gap: 2px; }
.rp-duo-big b { font-size: 64px; line-height: 1; font-weight: 800; }
.rp-duo-big span { color: var(--rlc-text); font-size: 20px; font-weight: 700; }
.rp-duo-big + .rp-note { text-align: center; margin-top: 6px; }
.rp-duo-lines { margin-top: 16px; }
.rp-duo-l { display: grid; grid-template-columns: minmax(0, 1fr) repeat(5, 84px); align-items: center; min-height: 44px; padding: 4px 14px; border-bottom: 1px solid rgba(255,255,255,.06); font-size: 16px; }
.rp-duo-l > span { text-align: center; color: var(--rlc-text-dim); }
.rp-duo-l.th { min-height: 32px; font-size: 13px; }
.rp-duo-l.human { background: rgba(229,180,83,.1); }
.rp-duo-l.human > span { color: var(--rlc-text); }
.rp-duo-l:not(.human) > b { font-weight: 500; color: var(--rlc-text-dim); }
.rp-duo-l:not(.opp) + .rp-duo-l.opp { border-top: 2px solid rgba(255,255,255,.18); }
.rp-duo-l em { margin-left: 10px; padding: 2px 9px; border-radius: 99px; background: rgba(240,199,104,.14); color: var(--rlc-gold); font-style: normal; font-size: 12px; font-weight: 700; }
@media (max-width: 1300px), (max-height: 940px) { .rp-page.rp-duo-page { height: auto; min-height: 0; grid-template-rows: auto auto; } .rp-duo-story .rp-scroll { max-height: 236px; } }
@media (max-width: 1300px) { .rp-duo-stage { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } .rp-duo-stage .rp-center { grid-column: 1 / -1; grid-row: 1; } .rp-duo-stage > .rp-card { max-width: none; } }
`);
