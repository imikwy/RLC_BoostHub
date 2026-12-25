"use strict";

/**
 * Which pictures of the recorded RLCS are there. BoostHub ships none of them (the crests and photos belong to the
 * clubs, photographers and players): they come from the player's own copy of the "RLCS Historical Career" ZIP
 * (../pictures.js). A crest that is not there is drawn by World plus in the club's colours, a photo stays empty (the
 * game's own silhouette, or a free photo from the player-photos plugin).
 */

const have = new Set();
let draw = null;
let drawn = null;

module.exports = {
  /** the picture ids that are in the game's art folder */
  setAvailable(ids) {
    have.clear();
    for (const id of ids || []) have.add(id);
  },
  /** crest(team) -> "custom:<key>" and isDrawn(team): from World plus, null without it */
  setCrests(crest, isDrawn) {
    draw = crest || null;
    drawn = isDrawn || null;
  },
  count: () => have.size,
  has: (id) => !!id && have.has(String(id).replace(/^custom:/, "")),
  /** a photo id when its picture is there */
  photo: (id) => (id && have.has(String(id).replace(/^custom:/, "")) ? String(id).replace(/^custom:/, "") : null),
  /** the drawn crest of a club ("custom:<key>"), or null */
  crest: (team) => (draw && team && team.name ? draw(team) : null),
  isDrawn: (team) => !team || !team.logo || !!(drawn && drawn(team)),
};
