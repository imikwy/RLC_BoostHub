// @ts-check
"use strict";

/**
 * The invite to BoostHub's Discord server ("RLC BoostHub"), as this version was released with it. README.md and
 * docs/discord-invite.txt have the same one (a test looks).
 *
 * An invite can run out (Discord gives 30 days unless "Never" is chosen), and every version that is out keeps its link.
 * So the button first asks the repository for the invite of today (NOW: docs/discord-invite.txt on main): a new link
 * there reaches everybody. Without an answer it is the one here.
 */
const INVITE = "https://discord.gg/sRb9Y9nbd";
const NOW = "https://raw.githubusercontent.com/imikwy/RLC_BoostHub/main/docs/discord-invite.txt";

/** the invite in a text, null when it is not exactly one: nothing else is ever opened @param {any} text */
const inviteOf = (text) => (/^\s*(https:\/\/discord\.gg\/[A-Za-z0-9-]{2,64})\s*$/.exec(String(text || "")) || [])[1] || null;

module.exports = { INVITE, NOW, inviteOf };
