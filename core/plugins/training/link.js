"use strict";

/**
 * Is the open Rocket League one that RLBot can start something in?
 *
 * The game's drills and our Heatseeker take an open Rocket League only while RLBot's server runs beside it, else they
 * say "Rocket League is open in normal mode. Close the game". That was right as long as every open game had come from a
 * match. The menu inside Rocket League opens the game with the hub, without that server: whoever trained before their
 * first match with bots (a co-op friend never has one of their own) got that message every time, and could not close
 * the game without closing the menu they were in (PaLeRider). The game has RLBot's link all the same ("-rlbot" on its
 * command line), so all that is missing is the server.
 *
 * ready() says how it stands and does what is missing:
 *   closed   not running: whoever needs it opens it
 *   server   the server runs already
 *   linked   the game has the link and the server was started for it now
 *   normal   started by hand, without the link: only the player can close it
 *   failed   the server did not start
 *
 * @param {{
 *   running: (exe: string) => Promise<boolean|null>,
 *   forUs: () => Promise<boolean|null>,
 *   relink?: (() => Promise<boolean>) | null,
 *   env: () => (Record<string, any>|null),
 *   start: (env: Record<string, any>) => Promise<boolean>,
 *   log: any,
 * }} io  forUs: was the open game started with RLBot's link; relink: closes it and opens it with the link (only where
 *        the player has no way to do that: the menu inside Rocket League); start: starts the server, true once it listens;
 *        env: what the hub starts its own server with (rlbotEnv). The server stays for the matches after the training, and
 *        every bot gets its environment from it: one started without it had bots that did not find numpy, and no match
 *        came up any more until Rocket League was closed. So without it none is started
 */
module.exports = function makeLink(io) {
  /** @type {Promise<string>|null} */
  let asking = null;

  async function look() {
    if ((await io.running("RocketLeague.exe")) !== true) return "closed";
    if ((await io.running("RLBotServer.exe")) !== false) return "server"; // null: cannot be told, left to the game
    let ours = await io.forUs();
    // surely not (null: nobody closes a game on a guess)
    if (ours === false && io.relink) {
      io.log.info("training: the open Rocket League has no link to RLBot: it is opened again with it");
      ours = await io.relink();
    }
    if (ours !== true) return "normal";
    const env = io.env();
    if (env && (await io.start(env))) return "linked";
    io.log.warn(`training: RLBot's server did not start${env ? "" : ": the hub's environment for the bots was not found"}`);
    return "failed";
  }

  return {
    /** two presses at once are one */
    ready: () => (asking = asking || look().finally(() => (asking = null))),
  };
};
