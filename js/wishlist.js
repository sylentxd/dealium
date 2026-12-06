/* dealium: wishlist.js
   The visitor's Steam wishlist, shared by the pages:
   - the main page puts a heart on tiles of wishlisted games, and shows the "♥ Wishlist" button;
   - wishlist.html (js/wishlist-page.js) shows the whole wishlist with today's prices;
   - game.html asks the same helper for more about a game (tags, developer, languages, screenshots).

   The visitor gives their Steam profile link once, on wishlist.html. The wishlist helper
   (worker/wishlist.js, a Cloudflare Worker) asks Steam for that profile's wishlist. The browser keeps
   the profile and the wishlist's game ids, and refreshes them when they are older than 6 hours.
   Nothing is sent anywhere else, and "Forget" removes it all.

   Until WISHLIST_API is filled in (the helper's address, see worker/README.md), the feature stays hidden. */

(() => {
  "use strict";
  const { memory } = window.dealium;

  // The wishlist helper's address (no slash at the end). Empty: feature off.
  const WISHLIST_API = "https://dealium-wishlist.marttinjx.workers.dev";

  const STORED = "steamWishlist";            // localStorage: { profile, steamid, appids, fetchedAt }
  const REFRESH_AFTER_MS = 6 * 3600000;

  let saved = readStored();
  let appids = new Set(saved?.appids ?? []);

  function readStored() {
    try {
      const value = JSON.parse(memory.get(STORED) ?? "null");
      return value && typeof value.profile === "string" && Array.isArray(value.appids) ? value : null;
    } catch {
      return null;
    }
  }

  /** Tell the page the list changed. */
  const announce = () => document.dispatchEvent(new CustomEvent("dealium:wishlist"));

  /** Remember a profile's wishlist (its game ids). */
  function remember(profile, data) {
    saved = {
      profile,
      steamid: String(data.steamid ?? ""),
      appids: (Array.isArray(data.appids) ? data.appids : []).map(Number).filter(Number.isInteger),
      fetchedAt: new Date().toISOString(),
    };
    appids = new Set(saved.appids);
    memory.set(STORED, JSON.stringify(saved));
    announce();
  }

  /**
   * Ask the helper. With `details`, the answer also has each game's name, image and today's price in
   * `currency` ("EUR" or "USD"). Throws an Error with a message for the visitor when it fails.
   */
  async function request(profile, { details = false, currency = "EUR" } = {}) {
    const params = new URLSearchParams({ profile });
    if (details) {
      params.set("details", "1");
      params.set("cc", currency === "USD" ? "US" : "DE");
    }
    let response;
    try {
      response = await fetch(`${WISHLIST_API}/wishlist?${params}`, { cache: "no-store" });
    } catch {
      throw new Error("Could not reach the wishlist helper. Check your connection and try again.");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `The wishlist helper answered ${response.status}.`);
    remember(profile, data);
    return data;
  }

  /** The wishlist with names and prices, for wishlist.html. Also refreshes the stored game ids. */
  const details = (profile, currency) => request(String(profile ?? "").trim(), { details: true, currency });

  /**
   * More about one game from Steam (tags, description, developer, languages, screenshots…), through
   * the same helper, for the game page. Resolves to null when it can't be had.
   */
  async function game(appid, currency = "EUR") {
    if (!WISHLIST_API) return null;
    try {
      const params = new URLSearchParams({ appid: String(appid), cc: currency === "USD" ? "US" : "DE" });
      const response = await fetch(`${WISHLIST_API}/game?${params}`);
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  /**
   * Up to 3 YouTube gameplay videos for a game ([{ id, title, channel, length }]), through the same
   * helper, for the game page. Resolves to [] when there are none or the helper can't be reached.
   */
  async function videos(appid, title) {
    if (!WISHLIST_API || !title) return [];
    try {
      const params = new URLSearchParams({ appid: String(appid), title: String(title).slice(0, 120) });
      const response = await fetch(`${WISHLIST_API}/videos?${params}`);
      const data = response.ok ? await response.json() : null;
      return Array.isArray(data?.videos) ? data.videos.filter((video) => /^[\w-]{11}$/.test(video?.id ?? "")) : [];
    } catch {
      return [];
    }
  }

  /**
   * Every achievement of a game ([{ name, description, icon, hidden, percent }], most common first),
   * through the same helper, for the game page. Resolves to [] when there are none or the helper
   * can't be reached.
   */
  async function achievements(appid) {
    if (!WISHLIST_API) return [];
    try {
      const response = await fetch(`${WISHLIST_API}/achievements?appid=${encodeURIComponent(appid)}`);
      const data = response.ok ? await response.json() : null;
      return Array.isArray(data?.achievements) ? data.achievements.filter((item) => item?.name) : [];
    } catch {
      return [];
    }
  }

  /** Remove the profile and the list from this browser. */
  function forget() {
    saved = null;
    appids = new Set();
    try { localStorage.removeItem(STORED); } catch { /* storage unavailable: fine */ }
    announce();
  }

  // A list older than 6 hours is refreshed quietly (for the hearts); until then the stored one is used.
  if (WISHLIST_API && saved && !(Date.now() - Date.parse(saved.fetchedAt) < REFRESH_AFTER_MS)) {
    request(saved.profile).catch(() => { /* keep the old list */ });
  }

  // The "♥ Wishlist" button on the main page: only when the helper is set up.
  if (WISHLIST_API) {
    for (const link of document.querySelectorAll("[data-wishlist-link]")) link.hidden = false;
  }

  window.dealium.wishlist = {
    enabled: Boolean(WISHLIST_API),
    /** True when the game (Steam app id) is on the visitor's wishlist. */
    has: (appid) => appids.has(Number(appid)),
    /** True once a wishlist has been loaded (even an empty one). */
    isSet: () => Boolean(saved),
    profile: () => saved?.profile ?? "",
    /** The profile's 17-digit Steam id, once the helper has answered ("" before). */
    steamid: () => (/^\d{17}$/.test(saved?.steamid ?? "") ? saved.steamid : ""),
    details,
    forget,
    game,
    videos,
    achievements,
  };
})();
