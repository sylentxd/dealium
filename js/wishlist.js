/* dealium: wishlist.js
   The visitor's Steam wishlist: which games on the page they wishlisted.

   The visitor pastes their Steam profile link once (in the Filter menu). The wishlist helper
   (worker/wishlist.js, a Cloudflare Worker) asks Steam for that profile's wishlist and returns its
   app ids. The browser keeps the profile and the list, and refreshes the list when it is older than
   6 hours. Nothing is sent anywhere else, and "Forget" removes it all.

   Until WISHLIST_API is filled in (the helper's address, see worker/README.md), the feature stays hidden. */

(() => {
  "use strict";
  const { memory } = window.dealium;

  // The wishlist helper's address, e.g. "https://dealium-wishlist.<you>.workers.dev". Empty: feature off.
  const WISHLIST_API = "https://dealium-wishlist.marttinjx.workers.dev";

  const STORED = "steamWishlist";            // localStorage: { profile, steamid, appids, fetchedAt }
  const REFRESH_AFTER_MS = 6 * 3600000;

  let saved = readStored();
  let appids = new Set(saved?.appids ?? []);
  let status = { loading: false, error: "" };

  function readStored() {
    try {
      const value = JSON.parse(memory.get(STORED) ?? "null");
      return value && typeof value.profile === "string" && Array.isArray(value.appids) ? value : null;
    } catch {
      return null;
    }
  }

  /** Tell the page something changed (the list, or the loading state). */
  const announce = () => document.dispatchEvent(new CustomEvent("dealium:wishlist"));

  /** Ask the helper for a profile's wishlist and remember it. */
  async function load(profile) {
    profile = String(profile ?? "").trim();
    if (!WISHLIST_API || !profile) return;
    status = { loading: true, error: "" };
    announce();
    try {
      const response = await fetch(`${WISHLIST_API.replace(/\/+$/, "")}/wishlist?` +
        new URLSearchParams({ profile }), { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `The wishlist helper answered ${response.status}.`);
      saved = {
        profile,
        steamid: String(data.steamid ?? ""),
        appids: (Array.isArray(data.appids) ? data.appids : []).map(Number).filter(Number.isInteger),
        fetchedAt: new Date().toISOString(),
      };
      appids = new Set(saved.appids);
      memory.set(STORED, JSON.stringify(saved));
      status = { loading: false, error: "" };
    } catch (error) {
      status = { loading: false, error: error instanceof TypeError ? "Could not reach the wishlist helper." : error.message };
    }
    announce();
  }

  /** Remove the profile and the list from this browser. */
  function forget() {
    saved = null;
    appids = new Set();
    status = { loading: false, error: "" };
    try { localStorage.removeItem(STORED); } catch { /* storage unavailable: fine */ }
    announce();
  }

  // A list older than 6 hours is refreshed quietly; until then the stored one is used.
  if (WISHLIST_API && saved && !(Date.now() - Date.parse(saved.fetchedAt) < REFRESH_AFTER_MS)) {
    load(saved.profile);
  }

  window.dealium.wishlist = {
    enabled: Boolean(WISHLIST_API),
    /** True when the game (Steam app id) is on the visitor's wishlist. */
    has: (appid) => appids.has(Number(appid)),
    /** True once a wishlist has been loaded (even an empty one). */
    isSet: () => Boolean(saved),
    profile: () => saved?.profile ?? "",
    size: () => appids.size,
    status: () => status,
    load,
    forget,
  };
})();
