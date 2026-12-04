// "Biggest discount ever" and "First discounts" need price history, which Steam does not
// give out. IsThereAnyDeal (isthereanydeal.com) does, with a free API key.
// Not verified against the live API: if a call fails the updater keeps the old lists.

import { config } from "./config.mjs";
import { http } from "./http.mjs";
import { sleep, warn } from "./util.mjs";
import { buildGame } from "./steam.mjs";

const STEAM_SHOP_ID = "61";

async function itad(path, { method = "GET", body, params = {} } = {}) {
  const query = new URLSearchParams({ key: config.itadApiKey, ...params });
  return http(`https://api.isthereanydeal.com${path}?${query}`, {
    json: true,
    init: {
      method,
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    },
  });
}

/** Steam app ids -> IsThereAnyDeal game ids. */
async function lookUpIds(appids) {
  const response = await itad(`/lookup/id/shop/${STEAM_SHOP_ID}/v1`, {
    method: "POST",
    body: appids.map((id) => `app/${id}`),
  });
  const ids = new Map();
  for (const appid of appids) {
    if (response?.[`app/${appid}`]) ids.set(appid, response[`app/${appid}`]);
  }
  return ids;
}

/** Games whose current Steam discount is at least the deepest one on record. */
export async function findBiggestDiscountsEver(scanned, knownGames, alreadyShown) {
  const pool = scanned.filter((game) => game.discount >= 40).slice(0, 200);
  const ids = await lookUpIds(pool.map((game) => game.appid));
  const gameIds = [...ids.values()];
  if (gameIds.length === 0) return [];

  const lows = await itad("/games/historylow/v1", {
    method: "POST",
    params: { country: "US", shops: STEAM_SHOP_ID },
    body: gameIds,
  });
  const deepestCut = new Map((lows ?? []).map((entry) => [entry.id, entry.low?.cut ?? 100]));

  const matches = pool.filter((game) => {
    const id = ids.get(game.appid);
    return id && game.discount >= (deepestCut.get(id) ?? 100) && !alreadyShown.has(game.appid);
  });

  const games = [];
  for (const candidate of matches) {
    if (games.length >= config.maxDealsPerSection) break;
    try {
      const game = await buildGame(candidate, knownGames);
      if (game) games.push(game);
    } catch (error) {
      warn(`skipping ${candidate.title}: ${error.message}`);
    }
  }
  return games;
}

/**
 * True when the price history shows a discount but no earlier discount that had ended.
 * `entries` look like { timestamp, deal: { cut } }.
 */
export function isFirstDiscount(entries) {
  const sorted = [...(entries ?? [])].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let sawDiscount = false;
  for (const entry of sorted) {
    const cut = entry.deal?.cut ?? entry.cut ?? 0;
    if (cut > 0) sawDiscount = true;
    else if (sawDiscount) return false;   // a sale started and ended before: not the first
  }
  return sawDiscount;
}

/** Recent releases whose current sale is their first. */
export async function findFirstDiscounts(recentReleases, knownGames) {
  const ids = await lookUpIds(recentReleases.map((game) => game.appid));
  const games = [];

  for (const candidate of recentReleases) {
    if (games.length >= config.maxDealsPerSection) break;
    const id = ids.get(candidate.appid);
    if (!id) continue;
    try {
      const history = await itad("/games/history/v2", {
        params: { id, country: "US", shops: STEAM_SHOP_ID, since: "2000-01-01T00:00:00Z" },
      });
      await sleep(700);
      if (!isFirstDiscount(history)) continue;

      const game = await buildGame(candidate, knownGames);
      if (game) games.push({ ...game, note: candidate.released ? `released ${candidate.released}` : undefined });
    } catch (error) {
      warn(`skipping ${candidate.title}: ${error.message}`);
    }
  }
  return games;
}
