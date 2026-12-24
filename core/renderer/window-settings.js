"use strict";

/**
 * The settings as the window knows them. The main process is the source of truth; here they are cached, so get() needs
 * no wait. A value that was just set is there at once: whoever sets one and draws again must not see the old one.
 */
function createSettings({ invoke, first }) {
  let described = first || [];
  const find = (owner, key) => {
    const g = described.find((x) => x.owner === owner);
    return (g && g.settings.find((x) => x.key === key)) || null;
  };
  return {
    async describe() {
      described = await invoke("core", "settings.describe");
      return described;
    },
    get(owner, key) {
      const s = find(owner, key);
      return s ? s.value : undefined;
    },
    async set(owner, key, value) {
      const now = await invoke("core", "settings.set", { owner, key, value });
      const s = find(owner, key);
      if (s) s.value = now;
      return now;
    },
  };
}

module.exports = { createSettings };
