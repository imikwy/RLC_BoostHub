"use strict";

/** what the user and the agent say (written into the game's chat in the game's language) */
const L = (de, en) => ({ de, en });
module.exports = {
  ask: L("Hol mir ein Angebot von {club}.", "Get me an offer from {club}."),
  onIt: L("Ich rufe sie gleich an. In ein paar Tagen liegt ihr Angebot in deiner Post.", "I will call them now. Their offer will be in your inbox in a few days."),
  sent: L("{club} hat das Angebot geschickt, es liegt in deiner Post. Wenn du annimmst, muss dein Club noch zustimmen.", "{club} have sent their offer, it is in your inbox. If you accept, your club still has to agree."),
  noMoney: L("{club} hätte dich gern, kann sich die Ablöse aber gerade nicht leisten.", "{club} would like to have you, but they can't afford the fee right now."),
  noRoom: L("Aus {club} wird nichts: Sie haben keinen Platz mehr im Kader.", "Nothing will come of {club}: they have no place left in their squad."),
  shut: L("Das Fenster ist zu, {club} kann nicht mehr bieten. Frag mich, wenn es wieder öffnet.", "The window has shut, {club} can't bid any more. Ask me when it opens again."),
  gone: L("Dieser Club kommt gerade nicht in Frage. Frag deinen Agenten, wie der Markt aussieht.", "That club is not an option right now. Ask your agent how the market is looking."),
};
