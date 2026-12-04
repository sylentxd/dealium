// Cover images for the game tiles.
//
// Order of preference:
//   1. Steam's own header image (from the store data)
//   2. SteamGridDB, a game-artwork site with a free API key (STEAMGRIDDB_API_KEY)
//   3. The best result of a web image search for the game's title (BRAVE_API_KEY)
//
// Google's image search API is closed to new users and is being shut down on 1 January 2027,
// so the web search here uses Brave Search instead. Each found address is checked before it is saved.

import { config } from "./config.mjs";
import { http } from "./http.mjs";
import { log, warn } from "./util.mjs";

const STEAMGRIDDB_API = "https://www.steamgriddb.com/api/v2";

/** True when the address answers with an image. */
export async function imageLoads(url) {
  if (!url) return false;
  const attempts = [
    { method: "HEAD", headers: {} },
    { method: "GET", headers: { range: "bytes=0-1023" } },   // some servers refuse HEAD
  ];
  for (const { method, headers } of attempts) {
    try {
      const response = await fetch(url, { method, headers: { "user-agent": config.userAgent, ...headers } });
      const type = response.headers.get("content-type") ?? "";
      if (method === "GET") await response.body?.cancel();
      if (response.ok && type.startsWith("image/")) return true;
    } catch {
      /* try the next way */
    }
  }
  return false;
}

/** The first address that loads, from one address or a list (as stored in data.json). Else null. */
export async function firstWorkingImage(imageOrList) {
  for (const url of [].concat(imageOrList ?? [])) {
    if (await imageLoads(url)) return url;
  }
  return null;
}

/** Wide artwork from SteamGridDB, found by Steam app id or by title. */
async function fromSteamGridDb(game) {
  if (!config.steamGridDbKey) return null;
  const init = { headers: { authorization: `Bearer ${config.steamGridDbKey}` } };

  let gridsPath;
  if (game.appid) {
    gridsPath = `/grids/steam/${game.appid}`;
  } else {
    const found = await http(`${STEAMGRIDDB_API}/search/autocomplete/${encodeURIComponent(game.title)}`, { json: true, init });
    const id = found?.data?.[0]?.id;
    if (!id) return null;
    gridsPath = `/grids/game/${id}`;
  }

  const grids = await http(`${STEAMGRIDDB_API}${gridsPath}?dimensions=460x215,920x430`, { json: true, init });
  return grids?.data?.[0]?.url ?? null;
}

/** The first image search result for "<title> game cover art" that actually loads. */
async function fromImageSearch(game) {
  if (!config.braveApiKey) return null;
  const query = new URLSearchParams({ q: `${game.title} game cover art`, count: "5", safesearch: "strict" });
  const json = await http(`https://api.search.brave.com/res/v1/images/search?${query}`, {
    json: true,
    init: { headers: { accept: "application/json", "x-subscription-token": config.braveApiKey } },
  });
  for (const result of json?.results ?? []) {
    const url = result?.properties?.url ?? result?.thumbnail?.src;
    if (await imageLoads(url)) return url;
  }
  return null;
}

/**
 * Choose the cover image for a game ({ appid, title }).
 * `steamImage` is Steam's own address (may be missing). Returns an address, or null.
 */
export async function pickCoverImage(game, steamImage) {
  if (await imageLoads(steamImage)) return steamImage;

  const fallbacks = [
    ["SteamGridDB", fromSteamGridDb],
    ["image search", fromImageSearch],
  ];
  for (const [name, find] of fallbacks) {
    try {
      const url = await find(game);
      if (url && (await imageLoads(url))) {
        log(`cover for ${game.title}: from ${name}`);
        return url;
      }
    } catch (error) {
      warn(`${name} failed for ${game.title}: ${error.message}`);
    }
  }
  // Nothing better found: keep Steam's address (its check may have failed only for a moment).
  return steamImage ?? null;
}
