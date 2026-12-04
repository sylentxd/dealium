// Free games on the Epic Games Store: the ones free to keep right now, and the ones announced next.
// Epic's own free-games page reads this public feed, so no key is needed. Like Steam, the feed is
// asked twice: the US store for dollar prices and a euro store (STEAM_CC_EUR, default "de") for
// euro prices. Prices are Epic's own normal prices, never converted.

import { config } from "./config.mjs";
import { http } from "./http.mjs";
import { log, warn, decodeHtml } from "./util.mjs";

const FEED = "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions";
export const EPIC_FREE_PAGE = "https://store.epicgames.com/en-US/free-games";

const feedUrl = (country) => `${FEED}?locale=en-US&country=${country}&allowCountries=${country}`;

// Picture types in the feed, best first. Wide pictures suit the tiles; "VaultClosed" is the
// mystery game's closed-vault picture.
const IMAGE_ORDER = ["OfferImageWide", "DieselStoreFrontWide", "VaultClosed", "Thumbnail", "OfferImageTall"];

/**
 * The free window in a list of promotions, or null.
 * Epic's "discountPercentage" is the part you still pay, so 0 means free.
 */
function freeWindow(promotionGroups) {
  for (const group of promotionGroups ?? []) {
    for (const offer of group.promotionalOffers ?? []) {
      if (offer.discountSetting?.discountPercentage === 0 && offer.startDate && offer.endDate) {
        return { freeFrom: offer.startDate, freeUntil: offer.endDate };
      }
    }
  }
  return null;
}

/** The game's store page, or the free-games page when it has none (e.g. a mystery game). */
function storeUrl(element) {
  const mappings = [...(element.offerMappings ?? []), ...(element.catalogNs?.mappings ?? [])];
  let slug = mappings.find((mapping) => mapping.pageType === "productHome" && mapping.pageSlug)?.pageSlug;
  if (!slug && element.productSlug && element.productSlug !== "[]") slug = element.productSlug.replace(/\/home$/, "");
  if (!slug) return EPIC_FREE_PAGE;
  return `https://store.epicgames.com/en-US/${element.offerType === "BUNDLE" ? "bundles" : "p"}/${slug}`;
}

function pickImage(element) {
  const images = element.keyImages ?? [];
  for (const type of IMAGE_ORDER) {
    const found = images.find((image) => image.type === type && image.url);
    if (found) return found.url;
  }
  return undefined;
}

/** Epic's normal price in whole currency units (17.99), only if it is in `currency`. */
function normalPrice(element, currency) {
  const total = element.price?.totalPrice;
  if (!total || total.currencyCode !== currency || !(total.originalPrice > 0)) return null;
  return total.originalPrice / 10 ** (total.currencyInfo?.decimals ?? 2);
}

/**
 * Read one feed answer. Returns the games that are free now or announced as free next,
 * each as { id, title, url, image, freeFrom, freeUntil, upcoming, price }.
 * Games on an ordinary discount (not free) are left out.
 */
export function parseFreeGames(feed, currency) {
  const elements = feed?.data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) throw new Error("free games list not found (the feed changed?)");

  const games = [];
  for (const element of elements) {
    const now = freeWindow(element.promotions?.promotionalOffers);
    const next = freeWindow(element.promotions?.upcomingPromotionalOffers);
    const free = now ?? next;
    if (!free || !element.id || !element.title) continue;

    const mystery = /mystery game/i.test(element.title);
    games.push({
      id: element.id,
      title: mystery ? "Mystery game" : decodeHtml(element.title),
      url: storeUrl(element),
      image: pickImage(element),
      ...free,
      upcoming: !now,
      ...(mystery && { mystery: true }),
      price: normalPrice(element, currency),
    });
  }
  return games;
}

/**
 * The games for the page: free now first, then the upcoming ones, earliest first.
 * Each has `usd` and `eur` when Epic gave a normal price in that currency.
 * Games whose free time is already over are left out.
 */
export async function refreshEpic(now = Date.now()) {
  const games = parseFreeGames(await http(feedUrl("US"), { json: true }), "USD");

  let euroPrices = new Map();
  try {
    const euroFeed = await http(feedUrl(config.euroCountry.toUpperCase()), { json: true });
    euroPrices = new Map(parseFreeGames(euroFeed, "EUR").map((game) => [game.id, game.price]));
  } catch (error) {
    warn(`Epic euro prices failed: ${error.message}`);
  }

  const result = games
    .filter((game) => Date.parse(game.freeUntil) > now)
    .sort((a, b) => Number(a.upcoming) - Number(b.upcoming) || Date.parse(a.freeFrom) - Date.parse(b.freeFrom))
    .map(({ price, upcoming, ...game }) => {
      const eur = euroPrices.get(game.id);
      return { ...game, ...(price != null && { usd: price }), ...(eur != null && { eur }) };
    });

  log(`Epic: ${result.filter((game) => Date.parse(game.freeFrom) <= now).length} free now, ` +
      `${result.filter((game) => Date.parse(game.freeFrom) > now).length} coming next`);
  return result;
}
