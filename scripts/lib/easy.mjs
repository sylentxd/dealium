// "Easy 100% under €2": well-rated Steam games on sale for under €2 whose achievements are all easy,
// going by Steam's global unlock rates. Made for achievement hunters (and Cheevio's visitors).
//
// How a game gets in:
//   1. Steam's on-sale list, cheapest first, only games with Steam achievements, read until the price
//      passes €2 (in the euro store: config.euroCountry).
//   2. Only well-rated ones (EASY.minRating% positive, at least EASY.minReviews reviews).
//   3. Steam's global achievement percentages (public, no key): the rarest achievement must be held by
//      at least EASY.minRarest% of players. Nobody can have every achievement more often than they have
//      the rarest one, so that's the most players who could have the game at 100%.
//   4. Easiest first (the highest "rarest"), checked against Steam's euro price like every other section.

import { config } from "./config.mjs";
import { http } from "./http.mjs";
import { buildGame, parseSearchRows } from "./steam.mjs";
import { sleep, log, warn } from "./util.mjs";

export const EASY = {
  id: "easy-100",
  title: "Easy 100% under €2",
  about: "Well-rated games where even the rarest achievement is held by 20% of players or more, easiest first",
  maxEur: 2,
  minRating: 80,       // % positive reviews
  minReviews: 100,
  minRarest: 20,       // % of players who have the rarest achievement
  maxChecked: 300,     // games whose achievement percentages are looked up, at most (most reviewed first)
};

const SEARCH_PAGES = 40;          // 100 games each: enough to get past €2 (about 2,800 games today)
const PERCENT_PAUSE_MS = 250;     // between achievement lookups (Steam's Web API: generous limits)

/** Games on sale with Steam achievements, cheapest first, under EASY.maxEur in the euro store. */
async function scanCheapWithAchievements() {
  const found = [];
  for (let start = 0; start < SEARCH_PAGES * 100; start += 100) {
    const query = new URLSearchParams({
      query: "", start: String(start), count: "100",
      specials: "1",          // on sale
      category1: "998",       // games only
      category2: "22",        // with Steam achievements
      sort_by: "Price_ASC",
      cc: config.euroCountry, l: "english", infinite: "1",
    });
    const json = await http(`https://store.steampowered.com/search/results/?${query}`, { json: true });
    const rows = parseSearchRows(json.results_html ?? "");
    if (!rows.length) break;
    // In this search (euro store) the parsed price is in euros, despite its name.
    found.push(...rows.filter((row) => row.priceUsd != null && row.priceUsd < EASY.maxEur));
    if (rows.at(-1).priceUsd >= EASY.maxEur) break;
    await sleep(800);
  }
  return found;
}

/** The share (%) of players who have the game's rarest achievement, and how many it has; null when unknown. */
export async function rarestAchievement(appid) {
  const json = await http(
    `https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`,
    { json: true }
  );
  const percents = (json?.achievementpercentages?.achievements ?? [])
    .map((item) => Number(item.percent)).filter(Number.isFinite);
  if (!percents.length) return null;
  return { rarest: Math.min(...percents), count: percents.length };
}

/**
 * The "Easy 100% under €2" section ({ id, title, about, minEur, maxEur, games }), or the previous one
 * when fewer than 3 games are found. Each game also gets `rarest` (the % of players with its rarest achievement).
 */
export async function buildEasyGroup(knownGames, previous) {
  const scanned = await scanCheapWithAchievements();
  const liked = scanned.filter((game) =>
    (game.review?.percent ?? 0) >= EASY.minRating && (game.review?.count ?? 0) >= EASY.minReviews);
  log(`Easy 100%: ${scanned.length} games on sale under €${EASY.maxEur} with achievements, ${liked.length} well rated`);

  const easy = [];
  for (const candidate of liked.sort((a, b) => b.review.count - a.review.count).slice(0, EASY.maxChecked)) {
    try {
      const stats = await rarestAchievement(candidate.appid);
      if (stats && stats.rarest >= EASY.minRarest) easy.push({ ...candidate, ...stats });
    } catch (error) {
      warn(`no achievement percentages for ${candidate.title}: ${error.message}`);
    }
    await sleep(PERCENT_PAUSE_MS);
  }
  easy.sort((a, b) => b.rarest - a.rarest || b.review.count - a.review.count);

  const games = [];
  for (const candidate of easy) {
    if (games.length >= config.maxDealsPerSection) break;
    try {
      const game = await buildGame(candidate, knownGames);
      if (!game || !(game.eur < EASY.maxEur) || !(game.discount > 0)) continue;
      game.rarest = Math.round(candidate.rarest * 10) / 10;
      game.achievements = candidate.count;
      games.push(game);
    } catch (error) {
      warn(`skipping ${candidate.title}: ${error.message}`);
    }
  }

  if (games.length < 3) {
    warn(`Easy 100%: only ${games.length} found, keeping the previous list`);
    return previous ?? null;
  }
  log(`Easy 100%: ${games.length} games`);
  return {
    id: EASY.id,
    title: previous?.title ?? EASY.title,
    about: previous?.about ?? EASY.about,
    minEur: 0,
    maxEur: EASY.maxEur,
    games,
  };
}
