/* dealium: helpers.js
   Tiny shared tools. Every other script reads them from window.dealium. */

window.dealium = {};

(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const pad2 = (n) => String(n).padStart(2, "0");

  /** Create an element: make("span", "game-title", "Dead Space"). */
  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  /**
   * Only web addresses (and addresses on this site) are used as links; anything else
   * (e.g. "javascript:" from broken data) becomes a link that goes nowhere.
   */
  function safeUrl(href) {
    // file: only for the page opened by double-click, whose own files are file: addresses.
    const allowed = location.protocol === "file:" ? ["https:", "http:", "file:"] : ["https:", "http:"];
    try {
      const url = new URL(href, location.href);
      return allowed.includes(url.protocol) ? url.href : "#";
    } catch {
      return "#";
    }
  }

  /** A link that opens in a new tab. */
  function makeLink(className, href) {
    const link = make("a", className);
    link.href = safeUrl(href);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  /** Remember small choices (currency, time zones) in the browser. */
  const memory = {
    get(key) {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* storage unavailable: fine */ }
    },
  };

  /** "Dec 4, 2026" in the visitor's own format; "" for a missing or broken date. */
  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  /** True when the value is a date the browser can read. */
  const isDate = (value) => !Number.isNaN(Date.parse(value));

  // --- Addresses ----------------------------------------------------------------------------

  const steamAppUrl = (appid) => `https://store.steampowered.com/app/${encodeURIComponent(appid)}/`;

  /** dealium's own page for a game. */
  const gamePageUrl = (appid) => `game.html?app=${encodeURIComponent(appid)}`;

  // More about a Steam game elsewhere (the "⋯" menu on tiles, and the game page).
  /** Steam's widest picture of a game, for behind a page's top. Not every game has one there. */
  const heroImageUrl = (appid) =>
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${encodeURIComponent(appid)}/library_hero.jpg`;

  const QUICK_LINKS = [
    { label: "Price history", site: "isthereanydeal.com", url: (appid) => `https://isthereanydeal.com/steam/app/${encodeURIComponent(appid)}/` },
    { label: "Player stats", site: "SteamDB", url: (appid) => `https://steamdb.info/app/${encodeURIComponent(appid)}/` },
    { label: "Linux and Deck reports", site: "ProtonDB", url: (appid) => `https://www.protondb.com/app/${encodeURIComponent(appid)}` },
  ];

  // Searching a title on another site ("Search on" in the Filter menu, and the game page).
  // isthereanydeal.com searches every store at once; the rest are the stores from the Stores section.
  // {q} is the search text. DLGamer has no search page, so it is not here (isthereanydeal.com covers it).
  const SEARCH_SITES = [
    { id: "itad", label: "isthereanydeal.com (all stores)", url: "https://isthereanydeal.com/search/?q={q}" },
    { id: "steam", label: "Steam", url: "https://store.steampowered.com/search/?term={q}" },
    { id: "fanatical", label: "Fanatical", url: "https://www.fanatical.com/en/search?search={q}" },
    { id: "gamesplanet", label: "GamesPlanet", url: "https://us.gamesplanet.com/search?query={q}" },
    { id: "gamebillet", label: "GameBillet", url: "https://www.gamebillet.com/search?q={q}" },
    { id: "gog", label: "GOG", url: "https://www.gog.com/en/games?query={q}" },
    { id: "gamersgate", label: "GamersGate", url: "https://www.gamersgate.com/games/?query={q}" },
    { id: "wingamestore", label: "WinGameStore", url: "https://www.wingamestore.com/search/?SearchWord={q}" },
    { id: "indiegala", label: "IndieGala", url: "https://www.indiegala.com/search/{q}" },
    { id: "gmg", label: "Green Man Gaming", url: "https://www.greenmangaming.com/search?query={q}" },
    { id: "humble", label: "Humble Store", url: "https://www.humblebundle.com/store/search?search={q}" },
    { id: "epic", label: "Epic Games Store", url: "https://store.epicgames.com/en-US/browse?q={q}&sortBy=relevancy&sortDir=DESC" },
  ];

  /** A site's search address for some text. */
  const searchUrl = (site, text) => site.url.replace("{q}", encodeURIComponent(text));

  // --- The data -----------------------------------------------------------------------------

  const isData = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

  /** Load a script file now; resolves when it has run (or failed to load). */
  const loadScript = (src) => new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  /**
   * Fresh data.json if it loads; otherwise the copy in data.js, fetched only then (e.g. the page
   * opened by double-click), so a normal visit downloads the deals once.
   * Sets window.dealium.dataSource: "network", "offline" (the copy sw.js kept from an earlier visit)
   * or "bundled" (data.js).
   */
  async function loadData() {
    try {
      const response = await fetch("data.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (isData(data)) {
        window.dealium.dataSource = response.headers.get("X-Dealium-Offline") ? "offline" : "network";
        return data;
      }
    } catch { /* fall back to data.js */ }
    if (!isData(window.DEALIUM_DATA)) await loadScript("data.js");
    window.dealium.dataSource = "bundled";
    return isData(window.DEALIUM_DATA) ? window.DEALIUM_DATA : null;
  }

  // Offline copy: sw.js keeps the last pages and deals, so Dealium opens without a connection.
  // Only on the real site (and a local test server); a page opened from disk can't use it.
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => { /* fine without */ }));
  }

  /** True once a deal's discount has ended (its price is then no longer Steam's). */
  const isOver = (game, now = Date.now()) => Date.parse(game?.endsAt) <= now;

  /** The items of a list in the data that are objects; [] when it is missing or not a list. */
  const objectsIn = (value) =>
    (Array.isArray(value) ? value : []).filter((item) => item !== null && typeof item === "object");

  /** The Steam sections in the data (price, percent and history sections), each with a clean games list. */
  const steamGroupsIn = (data) =>
    ["dealTiers", "priceGroups", "historicalDeals"].flatMap((key) =>
      objectsIn(data[key]).map((group) => ({ ...group, games: objectsIn(group.games) })));

  Object.assign(window.dealium, {
    byId, pad2, make, makeLink, safeUrl, memory, formatDate, isDate,
    steamAppUrl, gamePageUrl, heroImageUrl, QUICK_LINKS, SEARCH_SITES, searchUrl,
    loadData, objectsIn, steamGroupsIn, isOver,
  });
})();

// Cheevio's site achievements (cheevio.sylent.eu): what's done here unlocks some there ("Ball-Knower": a deal
// opened; "Wishful Thinking": a wishlist shown). Kept in a cookie for every sylent.eu site ("sylent_feats":
// ids, comma-separated), which Cheevio reads; nothing is sent anywhere.
(() => {
  "use strict";
  function cheevioFeat(id) {
    try {
      const had = decodeURIComponent(document.cookie.match(/(?:^|;\s*)sylent_feats=([^;]*)/)?.[1] ?? "");
      const ids = new Set(had.split(",").filter(Boolean));
      if (ids.has(id)) return;
      ids.add(id);
      document.cookie = `sylent_feats=${encodeURIComponent([...ids].join(","))}; domain=.sylent.eu; path=/; max-age=31536000; SameSite=Lax; Secure`;
    } catch { /* cookies off: no achievement, nothing else changes */ }
  }
  window.dealium.cheevioFeat = cheevioFeat;

  const NOT_DEALS = /(^|\.)(youtube\.com|google\.com|sylent\.eu)$/;   // gameplay videos, calendars, Sylent's own sites
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.("a[href]");
    if (!link) return;
    let host = "";
    try { host = new URL(link.href, location.href).hostname; } catch { return; }
    if (host && host !== location.hostname && !NOT_DEALS.test(host)) cheevioFeat("ball-knower");
  }, true);
})();
