// "Biggest discount ever", "First discounts" and the lowest price on each tile need price history,
// which Steam does not give out. IsThereAnyDeal (isthereanydeal.com) does, with a free API key.
// Lowest prices come from /games/storelow/v2 filtered to Steam: /games/historylow/v1 has no shop
// filter and answers with the lowest price at any shop. If a call fails the updater keeps the old lists.

import { config } from "./config.mjs";
import { http } from "./http.mjs";
import { sleep, log, warn } from "./util.mjs";
import { buildGame } from "./steam.mjs";
import { steamDealGroups } from "./data-files.mjs";

const STEAM_SHOP_ID = "61";
const FIRST_MIN_RATING = 70;      // "First discounts": % positive reviews of a well-liked game
const FIRST_MAX_LOOKUPS = 120;    // and price histories asked for, at most (one request per game)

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

/** [1..450] -> [[1..200], [201..400], [401..450]]: IsThereAnyDeal takes lists of up to 200. */
const chunks = (list, size = 200) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Steam app ids -> IsThereAnyDeal game ids (asked in lists of 200). */
async function lookUpIds(appids) {
  const ids = new Map();
  for (const part of chunks([...new Set(appids)])) {
    const response = await itad(`/lookup/id/shop/${STEAM_SHOP_ID}/v1`, {
      method: "POST",
      body: part.map((id) => `app/${id}`),
    });
    for (const appid of part) {
      if (response?.[`app/${appid}`]) ids.set(appid, response[`app/${appid}`]);
    }
  }
  return ids;
}

/** Games whose current Steam discount is at least the deepest one on record. */
export async function findBiggestDiscountsEver(scanned, knownGames, alreadyShown) {
  const pool = scanned.filter((game) => game.discount >= 40).slice(0, 200);
  const ids = await lookUpIds(pool.map((game) => game.appid));
  const gameIds = [...ids.values()];
  if (gameIds.length === 0) return [];

  const deepestCut = new Map();
  for (const part of chunks(gameIds)) {
    const lows = await itad("/games/storelow/v2", {
      method: "POST",
      params: { country: "US", shops: STEAM_SHOP_ID },
      body: part,
    });
    for (const entry of lows ?? []) {
      const low = steamLow(entry);
      if (entry?.id && low) deepestCut.set(entry.id, low.cut ?? 100);
    }
  }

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

/**
 * Recent releases in the order "First discounts" wants them: the well-liked ones by how many reviews they
 * have, then the ones without a score yet (newest first, as they come), then the poorly rated ones.
 */
export function likedFirst(recentReleases) {
  const rank = (game) => (!game.review ? 1 : game.review.percent >= FIRST_MIN_RATING ? 0 : 2);
  return recentReleases
    .map((game, index) => ({ game, index }))
    .sort((a, b) => rank(a.game) - rank(b.game) ||
      (b.game.review?.count ?? 0) - (a.game.review?.count ?? 0) || a.index - b.index)
    .map(({ game }) => game);
}

/** Recent releases whose current sale is their first, the well-liked ones before the rest. */
export async function findFirstDiscounts(recentReleases, knownGames) {
  const ids = await lookUpIds(recentReleases.map((game) => game.appid));
  const games = [];
  let lookedUp = 0;

  for (const candidate of likedFirst(recentReleases)) {
    if (lookedUp >= FIRST_MAX_LOOKUPS) break;
    if (games.length >= config.maxDealsPerSection) break;
    const id = ids.get(candidate.appid);
    if (!id) continue;
    lookedUp += 1;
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

/** Steam's record in one entry of IsThereAnyDeal's store-low answer ({ id, lows: [{ shop: { id }, price, cut }] }). */
const steamLow = (entry) => (entry?.lows ?? []).find((low) => String(low?.shop?.id) === STEAM_SHOP_ID) ?? null;

/**
 * IsThereAnyDeal's store-low answer -> Map of game id to Steam's lowest price (a number).
 * Entries without a Steam price are skipped.
 */
export function lowsById(entries) {
  const lows = new Map();
  for (const entry of entries ?? []) {
    const amount = steamLow(entry)?.price?.amount;
    if (entry?.id && Number.isFinite(amount)) lows.set(entry.id, amount);
  }
  return lows;
}

/**
 * Give games rebuilt this run the lowest price they had before (`knownGames`: the games before
 * this run), so a failed or skipped lookup never takes "lowest ever" off the page.
 */
export function keepPreviousLows(data, knownGames) {
  for (const group of steamDealGroups(data)) {
    for (const game of group.games ?? []) {
      const known = knownGames.get(game.appid)?.low;
      if (!game.low && known) game.low = known;
    }
  }
}

/**
 * Steam's lowest price on record for every Steam game on the page, in USD and EUR:
 * game.low = { usd, eur }. The page shows "lowest ever" when today's price is at or below it,
 * otherwise "lowest was €3.99". Steam only, so it compares with the Steam price on the tile.
 * A game with no answer keeps what it had (see keepPreviousLows).
 */
export async function addLowestPrices(data) {
  const games = steamDealGroups(data).flatMap((group) => group.games ?? []).filter((game) => game.appid);
  const ids = await lookUpIds(games.map((game) => game.appid));
  const gameIds = [...new Set(ids.values())];
  log(`lowest prices: ${gameIds.length} of ${games.length} games found on IsThereAnyDeal`);
  if (gameIds.length === 0) return;

  async function lowsIn(country) {
    const lows = new Map();
    for (const part of chunks(gameIds)) {
      const answer = await itad("/games/storelow/v2", {
        method: "POST",
        params: { country, shops: STEAM_SHOP_ID },
        body: part,
      });
      for (const [id, amount] of lowsById(answer)) lows.set(id, amount);
    }
    return lows;
  }
  const usd = await lowsIn("US");
  const eur = await lowsIn(config.euroCountry.toUpperCase());

  let found = 0;
  for (const game of games) {
    const id = ids.get(game.appid);
    const low = {};
    if (usd.has(id)) low.usd = usd.get(id);
    if (eur.has(id)) low.eur = eur.get(id);
    if (Object.keys(low).length === 0) continue;
    game.low = low;
    found += 1;
  }
  log(`lowest Steam price on record: ${found} of ${games.length} games`);
}
