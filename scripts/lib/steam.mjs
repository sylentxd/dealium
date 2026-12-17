// Everything that talks to Steam's store: the on-sale list, prices, genres and cover images.
// These are unofficial endpoints. If one stops working, only this file needs fixing.

import { config, tiers, priceGroups } from "./config.mjs";
import { steamDealGroups } from "./data-files.mjs";
import { http } from "./http.mjs";
import { sleep, log, warn, decodeHtml } from "./util.mjs";
import { pickCoverImage, firstWorkingImage } from "./images.mjs";

const POLITE_PAUSE_MS = 600;   // pause between Steam requests
const RECENT_LIMIT = 1500;     // how deep to read the newest games on sale (about three months of releases in December 2026)
const REVIEW_PAUSE_MS = 1500;  // review lookups use the search page, which rate-limits sooner

// --- Prices, genres, images --------------------------------------------------

/**
 * Price in one country's Steam store, exactly as Steam reports it:
 * { final, initial, discount, currency } (amounts in whole units, e.g. 5.99), or null when the
 * game has no price there (free, unreleased, not sold in that country).
 */
export async function steamPrice(appid, country) {
  const json = await http(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${country}&filters=price_overview`,
    { json: true }
  );
  const price = json?.[appid]?.data?.price_overview;
  if (!price) return null;
  return {
    final: price.final / 100,
    initial: price.initial / 100,
    discount: price.discount_percent,
    currency: price.currency,
  };
}

/** True only when Steam itself says the game is on sale: a discount and a lower final price. */
export function isOnSale(price) {
  return Boolean(price && price.discount > 0 && price.final < price.initial);
}

/** First two genres (lower case) and the exact header image address (it can contain a hash). */
export async function steamInfo(appid) {
  const json = await http(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=us&l=english`,
    { json: true }
  );
  const data = json?.[appid]?.data;
  return {
    genre: (data?.genres ?? [])
      .map((genre) => String(genre?.description ?? "").toLowerCase())
      .filter(Boolean)
      .slice(0, 2)
      .join(", "),
    image: data?.header_image,
  };
}

/**
 * Build the tile data for one game: USD and EUR price, discount, genre, cover image.
 * Both prices come straight from Steam (US store and a euro store); nothing is converted.
 * Genre and image already stored for this game are reused, to save requests.
 * Returns null when Steam has no price for it in either currency.
 */
export async function buildGame(candidate, knownGames) {
  const usd = await steamPrice(candidate.appid, "us");
  await sleep(POLITE_PAUSE_MS);
  const eur = await steamPrice(candidate.appid, config.euroCountry);
  await sleep(POLITE_PAUSE_MS);
  if (!usd || !eur) return null;

  const known = knownGames.get(candidate.appid);
  let genre = known?.genre;
  let image = await firstWorkingImage(known?.image);   // a stored picture that still loads
  let steamImage = null;
  if (!genre || !image) {
    const info = await steamInfo(candidate.appid);
    await sleep(POLITE_PAUSE_MS);
    genre = genre || info.genre;
    steamImage = info.image;
  }

  const game = {
    appid: candidate.appid,
    title: candidate.title,
    discount: usd.discount,
    usd: usd.final,
    eur: eur.final,
    genre,
  };
  const cover = image ?? (await pickCoverImage(game, steamImage));
  if (cover) game.image = cover;
  return game;
}

// --- Reading Steam's on-sale list --------------------------------------------

/** Pull the games out of one page of Steam search results (an HTML snippet). */
export function parseSearchRows(html) {
  const rows = html.match(/<a\b[^>]*class="[^"]*search_result_row[^"]*"[^>]*>[\s\S]*?<\/a>/g) ?? [];
  const games = [];
  for (const row of rows) {
    const appid = /data-ds-appid="(\d+)"/.exec(row)?.[1];   // bundles have "1,2,3" here and are skipped
    const title = /<span class="title">([^<]*)<\/span>/.exec(row)?.[1];
    if (!appid || !title) continue;

    const discount = Number(
      /data-discount="(\d+)"/.exec(row)?.[1] ?? /discount_pct">-(\d+)%/.exec(row)?.[1] ?? 0
    );
    const released = /search_released[^>]*>\s*([^<]*?)\s*<\/div>/.exec(row)?.[1] ?? "";
    const game = { appid: Number(appid), title: decodeHtml(title), discount, released };
    const priceCents = /data-price-final="(\d+)"/.exec(row)?.[1];
    if (priceCents) game.priceUsd = Number(priceCents) / 100;   // search is in the US store
    const review = parseReviewSummary(row);
    if (review) game.review = review;
    games.push(game);
  }
  return games;
}

/**
 * The review summary in a search row's tooltip, e.g.
 * "Very Positive<br>94% of the 4,027 user reviews for this game are positive."
 * -> { label: "Very Positive", percent: 94, count: 4027 }. null when the game has no score yet.
 */
export function parseReviewSummary(row) {
  const tooltip = /search_review_summary[^"]*"\s+data-tooltip-html="([^"]*)"/.exec(row)?.[1];
  if (!tooltip) return null;
  const text = decodeHtml(tooltip.replace(/&lt;br&gt;/g, "\n"));
  const match = /^([^\n]+)\n(\d+)% of the ([\d,]+) user reviews/.exec(text);
  if (!match) return null;
  return { label: match[1].trim(), percent: Number(match[2]), count: Number(match[3].replace(/,/g, "")) };
}

/** Review summary for one game, found by searching Steam for its title. null if Steam has none. */
export async function steamReview(appid, title) {
  const query = new URLSearchParams({ term: title, count: "25", category1: "998", cc: "us", l: "english", infinite: "1" });
  const json = await http(`https://store.steampowered.com/search/results/?${query}`, { json: true });
  return parseSearchRows(json.results_html ?? "").find((game) => game.appid === appid)?.review ?? null;
}

/**
 * Give every game on the page a review summary: { label, percent, count }.
 * Games from the on-sale scan already have one; the rest (Humble, history sections) are looked up.
 * A failed lookup keeps whatever review the game had before.
 */
export async function addReviews(data, scanned = []) {
  const fromScan = new Map(scanned.filter((game) => game.review).map((game) => [game.appid, game.review]));
  const groups = [...steamDealGroups(data), data.humble].filter(Boolean);
  const looked = new Map();
  let found = 0;

  for (const game of groups.flatMap((group) => group.games ?? [])) {
    if (!game.appid) continue;
    let review = fromScan.get(game.appid) ?? looked.get(game.appid);
    if (review === undefined) {
      try {
        review = await steamReview(game.appid, game.title);
      } catch (error) {
        warn(`no review for ${game.title}: ${error.message}`);
        review = null;
      }
      looked.set(game.appid, review);
      await sleep(REVIEW_PAUSE_MS);
    }
    if (review) {
      game.review = review;
      found += 1;
    }
  }
  log(`reviews: ${found} games have a review score`);
}

/**
 * When each discount ends, from Steam's store-browse API (asks about 50 games per request).
 * Returns Map(appid -> ISO date) for games with an end date; games without one are left out.
 */
export async function steamDiscountEnds(appids) {
  const ends = new Map();
  for (const item of await storeItems(appids, { include_all_purchase_options: true })) {
    const dates = (item.best_purchase_option?.active_discounts ?? [])
      .map((discount) => Number(discount.discount_end_date))
      .filter((seconds) => seconds > 0);
    if (dates.length) ends.set(item.appid, new Date(Math.min(...dates) * 1000).toISOString());
  }
  return ends;
}

/** Steam's store-browse API: details for many games at once (50 per request). dataRequest picks what. */
async function storeItems(appids, dataRequest) {
  const items = [];
  for (let i = 0; i < appids.length; i += 50) {
    const input = {
      ids: appids.slice(i, i + 50).map((appid) => ({ appid })),
      context: { language: "english", country_code: "US" },
      data_request: dataRequest,
    };
    const json = await http(
      `https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${encodeURIComponent(JSON.stringify(input))}`,
      { json: true }
    );
    items.push(...(json?.response?.store_items ?? []));
    await sleep(POLITE_PAUSE_MS);
  }
  return items;
}

/** Number of Steam achievements a game has (0 when it has none). */
export async function steamAchievementCount(appid) {
  const json = await http(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&filters=achievements`,
    { json: true }
  );
  const total = Number(json?.[appid]?.data?.achievements?.total ?? 0);
  return Number.isFinite(total) ? total : 0;
}

/**
 * Two small facts for every game on the page (Steam deals and Humble Choice):
 *   game.achievements = how many Steam achievements it has (left out when it has none)
 *   game.deckVerified = true when Steam lists it as "Steam Deck Verified" (left out otherwise)
 * A failed lookup keeps what the game had before.
 */
export async function addSteamExtras(data) {
  const groups = [...steamDealGroups(data), data.humble].filter(Boolean);
  const games = groups.flatMap((group) => group.games ?? []).filter((game) => game.appid);
  const appids = [...new Set(games.map((game) => game.appid))];

  // Steam Deck: compatibility category 3 = Verified (2 = Playable, 1 = Unsupported, 0 = unknown).
  try {
    const verified = new Set(
      (await storeItems(appids, { include_platforms: true }))
        .filter((item) => item.platforms?.steam_deck_compat_category === 3)
        .map((item) => item.appid)
    );
    for (const game of games) {
      if (verified.has(game.appid)) game.deckVerified = true;
      else delete game.deckVerified;
    }
  } catch (error) {
    warn(`Steam Deck lookup failed: ${error.message}`);
  }

  // Achievements: one request per game.
  const counts = new Map();
  for (const appid of appids) {
    try {
      counts.set(appid, await steamAchievementCount(appid));
    } catch (error) {
      warn(`no achievement count for ${appid}: ${error.message}`);
    }
    await sleep(POLITE_PAUSE_MS);
  }
  for (const game of games) {
    if (!counts.has(game.appid)) continue;
    if (counts.get(game.appid) > 0) game.achievements = counts.get(game.appid);
    else delete game.achievements;
  }

  log(`Steam Deck Verified: ${games.filter((g) => g.deckVerified).length}, ` +
      `with achievements: ${games.filter((g) => g.achievements).length} of ${games.length} games`);
}

/**
 * Full (not discounted) Steam price of each Humble Choice game, in USD and EUR:
 * game.fullUsd / game.fullEur. The page adds them up into "worth €… on Steam".
 * A game Steam has no price for keeps no value (the page then says "at least").
 */
export async function addHumbleValue(data) {
  const games = (data.humble?.games ?? []).filter((game) => game.appid);
  for (const game of games) {
    try {
      const usd = await steamPrice(game.appid, "us");
      await sleep(POLITE_PAUSE_MS);
      const eur = await steamPrice(game.appid, config.euroCountry);
      await sleep(POLITE_PAUSE_MS);
      if (usd) game.fullUsd = usd.initial; else delete game.fullUsd;
      if (eur) game.fullEur = eur.initial; else delete game.fullEur;
    } catch (error) {
      warn(`no Steam price for ${game.title}: ${error.message}`);
    }
  }
  const total = games.reduce((sum, game) => sum + (game.fullEur ?? 0), 0);
  log(`Humble Choice value: €${total.toFixed(2)} (${games.filter((g) => g.fullEur != null).length} of ${games.length} games priced)`);
}

/** Set game.endsAt (when the discount ends) on every Steam deal on the page. Humble games are skipped. */
export async function addDiscountEnds(data) {
  const games = steamDealGroups(data)
    .flatMap((group) => group.games ?? [])
    .filter((game) => game.appid);
  const ends = await steamDiscountEnds([...new Set(games.map((game) => game.appid))]);
  for (const game of games) {
    if (ends.has(game.appid)) game.endsAt = ends.get(game.appid);
    else delete game.endsAt;
  }
  log(`discount end dates: ${games.filter((game) => game.endsAt).length} of ${games.length} deals`);
}

async function fetchSearchPage(sortBy, start) {
  const query = new URLSearchParams({
    query: "",
    start: String(start),
    count: "100",
    specials: "1",        // only games on sale
    category1: "998",     // games only (no DLC, software, ...)
    sort_by: sortBy,
    cc: "us",
    l: "english",
    infinite: "1",
  });
  const json = await http(`https://store.steampowered.com/search/results/?${query}`, { json: true });
  return { games: parseSearchRows(json.results_html ?? ""), total: json.total_count ?? 0 };
}

/** Best-reviewed games that are at least 30% off, in review order. */
export async function scanBestReviewed() {
  const found = [];
  const seen = new Set();

  for (let start = 0; start < config.scanLimit; start += 100) {
    const { games, total } = await fetchSearchPage("Reviews_DESC", start);
    if (games.length === 0) break;

    for (const game of games) {
      if (game.discount >= 30 && !seen.has(game.appid)) {
        seen.add(game.appid);
        found.push(game);
      }
    }

    const everyTierHasEnough = tiers.every(
      (tier) =>
        found.filter((g) => g.discount >= tier.min && g.discount <= tier.max).length >=
        Math.max(config.tierPool, config.maxDealsPerSection * 2)
    );
    if ((everyTierHasEnough && found.length >= 250) || start + 100 >= total) break;
    await sleep(1000);
  }

  log(`Steam: scanned ${found.length} discounted games`);
  return found;
}

/** Games released in the last few months that are on sale right now (any discount). */
export async function scanRecentReleases() {
  const cutoff = Date.now() - config.newReleaseDays * 86400000;
  const found = [];

  for (let start = 0; start < RECENT_LIMIT; start += 100) {
    const { games } = await fetchSearchPage("Released_DESC", start);
    if (games.length === 0) break;

    let sawRecent = false;
    for (const game of games) {
      const releasedAt = Date.parse(game.released);
      if (!Number.isNaN(releasedAt) && releasedAt >= cutoff) {
        sawRecent = true;
        if (game.discount > 0) found.push(game);
      }
    }
    if (!sawRecent) break;   // the list is newest first, so we are past the window
    await sleep(1000);
  }

  log(`Steam: ${found.length} recent releases on sale`);
  return found;
}

/**
 * Fill each price section from the scanned games: its best-rated config.tierPool, of which the page
 * shows maxDealsPerSection at random each visit ("shown"). Keeps the old section if too few are found.
 */
export async function buildTiers(scanned, knownGames, previousTiers) {
  const result = [];

  for (const tier of tiers) {
    const previous = previousTiers?.find((t) => t.id === tier.id);
    const games = [];

    for (const candidate of scanned) {
      if (games.length >= config.tierPool) break;
      if (candidate.discount < tier.min || candidate.discount > tier.max) continue;
      try {
        const game = await buildGame(candidate, knownGames);
        if (game && game.discount >= tier.min && game.discount <= tier.max) games.push(game);
      } catch (error) {
        warn(`skipping ${candidate.title}: ${error.message}`);
      }
    }

    if (games.length >= 3) {
      result.push({
        id: tier.id,
        title: previous?.title ?? tier.title,
        ...(tier.about ? { about: previous?.about ?? tier.about } : {}),
        shown: config.maxDealsPerSection,   // the page picks this many of `games` at random each visit
        games,
      });
      log(`section ${tier.id}%+: ${games.length} games`);
    } else {
      warn(`section ${tier.id}%+: only ${games.length} found, keeping the previous list`);
      if (previous) result.push(previous);
    }
  }
  return result;
}

/**
 * Fill the "Under €5" and "Under €10" sections from the scanned games (best rated first).
 * Games already in a percent section are skipped, and no game appears in both price sections.
 * The US price from the search list picks likely candidates; the euro price from Steam decides.
 * Keeps the old section if too few are found.
 */
export async function buildPriceGroups(scanned, knownGames, previousGroups, alreadyShown) {
  const shown = new Set(alreadyShown);
  const result = [];

  for (const def of priceGroups) {
    const previous = previousGroups?.find((g) => g.id === def.id);
    const games = [];
    let tried = 0;

    for (const candidate of scanned) {
      if (games.length >= config.maxDealsPerSection || tried >= 80) break;
      if (shown.has(candidate.appid)) continue;
      // Euro and dollar prices are usually close: skip what is clearly outside the range.
      if (candidate.priceUsd != null && (candidate.priceUsd >= def.maxEur * 1.5 || candidate.priceUsd < def.minEur * 0.6)) continue;
      tried += 1;
      try {
        const game = await buildGame(candidate, knownGames);
        if (game && game.eur >= def.minEur && game.eur < def.maxEur) {
          games.push(game);
          shown.add(game.appid);
        }
      } catch (error) {
        warn(`skipping ${candidate.title}: ${error.message}`);
      }
    }

    if (games.length >= 3) {
      result.push({ id: def.id, title: previous?.title ?? def.title, about: previous?.about ?? def.about, maxEur: def.maxEur, minEur: def.minEur, games });
      log(`section ${def.title}: ${games.length} games`);
    } else {
      warn(`section ${def.title}: only ${games.length} found, keeping the previous list`);
      if (previous) result.push(previous);
    }
  }
  return result;
}

/** Find a game's Steam app id from its title (used for Humble Choice games). */
export async function findSteamAppId(title, normalizeTitle) {
  const json = await http(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=us`,
    { json: true }
  );
  const apps = (json.items ?? []).filter((item) => item.type === "app");
  const wanted = normalizeTitle(title);
  const match =
    apps.find((app) => normalizeTitle(app.name) === wanted) ??
    apps.find((app) => normalizeTitle(app.name).startsWith(wanted));
  return match?.id ?? null;
}
