/* dealium: seen.js
   The "new since your last visit" dot on game tiles.

   The browser remembers which games (Steam app ids) were on the page last time. A game not in
   that list gets a dot. The comparison list is kept for the whole browser tab session, so the
   dots survive a reload and only clear on the next visit. A first visit shows no dots. */

(() => {
  "use strict";
  const { memory } = window.dealium;

  const STORED = "seenGames";        // localStorage: games on the page at the last visit
  const BASELINE = "seenBaseline";   // sessionStorage: the list this visit compares against

  function readList(text) {
    try {
      const list = JSON.parse(text);
      return Array.isArray(list) ? list : null;
    } catch {
      return null;
    }
  }

  function session(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      sessionStorage.setItem(key, value);
    } catch { /* storage unavailable: no dots */ }
    return null;
  }

  // Same tab session: keep comparing against the same list. New visit: use what was stored last time.
  let baselineText = session(BASELINE);
  if (baselineText === null) {
    baselineText = memory.get(STORED) ?? "null";
    session(BASELINE, baselineText);
  }
  const baseline = readList(baselineText);
  const before = baseline ? new Set(baseline) : null;

  /** True when the game was not on the page at the last visit (never on a first visit). */
  const isNew = (appid) => Boolean(before && appid && !before.has(appid));

  /** Store the games on the page now, for the next visit to compare against. */
  function remember(appids) {
    memory.set(STORED, JSON.stringify([...new Set(appids.filter(Boolean))]));
  }

  window.dealium.seen = { isNew, remember };
})();
