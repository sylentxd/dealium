// Quick checks of the parts that do not need internet.  Run:  node scripts/selftest.mjs

import assert from "node:assert/strict";
import { parseSearchRows, parseReviewSummary, isOnSale } from "./lib/steam.mjs";
import { isFirstDiscount, lowsById } from "./lib/itad.mjs";
import { currentChoiceLabel } from "./lib/humble.mjs";
import { decodeHtml, normalizeTitle } from "./lib/util.mjs";
import { matchShop } from "./lib/stores.mjs";
import { parseFreeGames, EPIC_FREE_PAGE } from "./lib/epic.mjs";
import { countFromLinkHeader, versionName } from "./lib/version.mjs";

// A trimmed-down Steam search row.
const sampleRow = `
<a href="https://store.steampowered.com/app/1693980/Dead_Space/" data-ds-appid="1693980" class="search_result_row ds_collapse_flag">
  <span class="title">Dead Space&trade;</span>
  <div class="col search_released responsive_secondrow">Jan 27, 2023</div>
  <div class="discount_block search_discount_block" data-price-final="599" data-discount="90"><div class="discount_pct">-90%</div></div>
</a>
<a href="https://store.steampowered.com/bundle/1/" data-ds-appid="1,2,3" class="search_result_row">
  <span class="title">Some bundle</span>
</a>`;

const rows = parseSearchRows(sampleRow);
assert.equal(rows.length, 1, "bundles are skipped");
assert.deepEqual(rows[0], { appid: 1693980, title: "Dead Space", discount: 90, released: "Jan 27, 2023", priceUsd: 5.99 });

// Review summary from a search row's tooltip.
assert.deepEqual(
  parseReviewSummary(
    `<span class="search_review_summary positive" data-tooltip-html="Very Positive&lt;br&gt;94% of the 4,027 user reviews for this game are positive.&lt;br&gt;&lt;br&gt;The review score...">`
  ),
  { label: "Very Positive", percent: 94, count: 4027 }
);
assert.equal(parseReviewSummary(`<span class="title">No reviews</span>`), null);

assert.equal(isFirstDiscount([{ timestamp: "2026-01-01", deal: { cut: 0 } }, { timestamp: "2026-11-01", deal: { cut: 30 } }]), true);
assert.equal(
  isFirstDiscount([
    { timestamp: "2026-01-01", deal: { cut: 30 } },
    { timestamp: "2026-02-01", deal: { cut: 0 } },
    { timestamp: "2026-11-01", deal: { cut: 30 } },
  ]),
  false
);

// Steam's lowest prices from IsThereAnyDeal's store-low answer (other shops are ignored).
const lows = lowsById([
  { id: "a", lows: [{ shop: { id: 13 }, price: { amount: 3.5 }, cut: 80 }, { shop: { id: 61 }, price: { amount: 4.99, currency: "USD" }, cut: 75 }] },
  { id: "b", lows: [{ shop: { id: 13 }, price: { amount: 2 }, cut: 90 }] },
  { id: "c" },
]);
assert.equal(lows.get("a"), 4.99, "Steam's low, not another shop's");
assert.equal(lows.size, 1, "entries without a Steam price are skipped");
assert.equal(lowsById(null).size, 0);

// First Tuesday of December 2026 is the 1st, 10:00 Pacific = 18:00 UTC.
assert.equal(currentChoiceLabel(Date.UTC(2026, 11, 3, 12)), "December 2026");
assert.equal(currentChoiceLabel(Date.UTC(2026, 11, 1, 17)), "November 2026");   // an hour before the drop

assert.equal(decodeHtml("A &amp; B&#39;s&trade;"), "A & B's");
assert.equal(decodeHtml("Baldur&#x27;s Gate 3"), "Baldur's Gate 3", "hex entities");
assert.equal(decodeHtml("Fish &#128031; Game"), "Fish 🐟 Game", "characters beyond U+FFFF");
assert.equal(decodeHtml("Tom &amp;#39; Jerry"), "Tom &#39; Jerry", "text encoded twice is decoded once");
assert.equal(decodeHtml(undefined), "");
assert.equal(normalizeTitle("DOOM: The Dark Ages"), "doom the dark ages");

assert.equal(isOnSale({ final: 5.99, initial: 59.99, discount: 90 }), true);
assert.equal(isOnSale({ final: 59.99, initial: 59.99, discount: 0 }), false);
assert.equal(isOnSale(null), false);

const shops = [{ title: "GreenManGaming", deals: 5 }, { title: "Epic Game Store", deals: 7 }, { title: "GamesPlanet US", deals: 9 }];
assert.equal(matchShop("Green Man Gaming", shops)?.deals, 5);
assert.equal(matchShop("Epic Games Store", shops)?.deals, 7);
assert.equal(matchShop("GamesPlanet", shops)?.deals, 9);
assert.equal(matchShop("GOG", shops), null);

// Epic's free-games feed: free now (you pay 0%), free next, and an ordinary discount (left out).
const epicFeed = { data: { Catalog: { searchStore: { elements: [
  {
    id: "a1", title: "Strange Antiquities", offerType: "BASE_GAME", productSlug: null,
    offerMappings: [{ pageSlug: "strange-antiquities-e37660", pageType: "productHome" }],
    keyImages: [{ type: "OfferImageTall", url: "tall.jpg" }, { type: "OfferImageWide", url: "wide.jpg" }],
    price: { totalPrice: { originalPrice: 1799, discountPrice: 0, currencyCode: "USD", currencyInfo: { decimals: 2 } } },
    promotions: { promotionalOffers: [{ promotionalOffers: [{
      startDate: "2026-12-03T16:00:00.000Z", endDate: "2026-12-10T16:00:00.000Z",
      discountSetting: { discountType: "PERCENTAGE", discountPercentage: 0 } }] }], upcomingPromotionalOffers: [] },
  },
  {
    id: "m1", title: "Mystery Game 1 - Holiday Sale 2026", offerType: "OTHERS", productSlug: "[]",
    keyImages: [{ type: "VaultClosed", url: "vault.jpg" }],
    price: { totalPrice: { originalPrice: 0, discountPrice: 0, currencyCode: "USD", currencyInfo: { decimals: 2 } } },
    promotions: { promotionalOffers: [], upcomingPromotionalOffers: [{ promotionalOffers: [{
      startDate: "2026-12-10T16:00:00.000Z", endDate: "2026-12-17T16:00:00.000Z",
      discountSetting: { discountType: "PERCENTAGE", discountPercentage: 0 } }] }] },
  },
  {
    id: "d1", title: "TerraScape", offerType: "BASE_GAME",
    price: { totalPrice: { originalPrice: 1699, discountPrice: 1189, currencyCode: "USD", currencyInfo: { decimals: 2 } } },
    promotions: { promotionalOffers: [{ promotionalOffers: [{
      startDate: "2026-11-21T16:00:00.000Z", endDate: "2026-12-21T16:00:00.000Z",
      discountSetting: { discountType: "PERCENTAGE", discountPercentage: 70 } }] }] },
  },
] } } } };
const epicGames = parseFreeGames(epicFeed, "USD");
assert.equal(epicGames.length, 2, "a game that is only discounted is not a free game");
assert.deepEqual(epicGames[0], {
  id: "a1", title: "Strange Antiquities", url: "https://store.epicgames.com/en-US/p/strange-antiquities-e37660",
  image: "wide.jpg", freeFrom: "2026-12-03T16:00:00.000Z", freeUntil: "2026-12-10T16:00:00.000Z",
  upcoming: false, price: 17.99,
});
assert.equal(epicGames[1].title, "Mystery game");
assert.equal(epicGames[1].url, EPIC_FREE_PAGE);
assert.equal(epicGames[1].upcoming, true);
assert.equal(epicGames[1].price, null);
assert.equal(parseFreeGames(epicFeed, "EUR")[0].price, null, "a price in the wrong currency is not used");
assert.throws(() => parseFreeGames({}, "USD"));

// Version from the commit count in GitHub's page links.
assert.equal(countFromLinkHeader(
  '<https://api.github.com/repositories/1/commits?per_page=1&page=2>; rel="next", ' +
  '<https://api.github.com/repositories/1/commits?per_page=1&page=26>; rel="last"'), 26);
assert.equal(countFromLinkHeader(null), 1, "no page links: only one commit");
assert.equal(versionName(1), "0.0.1");


// "Biggest discount ever" keeps only games at or below their lowest price on record.
{
  const { isLowestEver, keepLowestEver } = await import("./lib/data-files.mjs");
  assert.equal(isLowestEver({ usd: 9.99, eur: 9.99, low: { usd: 9.99, eur: 9.99 } }), true, "equal to the low counts");
  assert.equal(isLowestEver({ usd: 14.99, eur: 14.99, low: { usd: 11.89, eur: 11.89 } }), false, "dearer than before");
  assert.equal(isLowestEver({ usd: 5, eur: 6, low: { usd: 5, eur: 5.5 } }), false, "dearer in euros only");
  assert.equal(isLowestEver({ usd: 5, eur: 5 }), true, "no record: kept");
  const data = { historicalDeals: [{ id: "biggest-ever", games: [
    { title: "Woodo", usd: 14.99, eur: 14.99, low: { usd: 11.89, eur: 11.89 } },
    { title: "Skate Story", usd: 11.99, eur: 11.99, low: { usd: 11.99, eur: 11.99 } },
  ] }] };
  keepLowestEver(data);
  assert.deepEqual(data.historicalDeals[0].games.map((game) => game.title), ["Skate Story"]);
}

// The update starts from the site's deals, but keeps what is written by hand in the repository.
{
  const { mergeLive } = await import("./lib/data-files.mjs");
  const repository = {
    updated: "2026-12-04T00:00:00Z", steamSales: [{ name: "Spring" }],
    dealTiers: [{ id: "90", title: "My title", games: [{ appid: 1 }] }],
    humble: { label: "Old", games: [{ title: "A", battlenetKey: true }] },
    stores: [{ name: "Steam", count: 1, url: "new" }, { name: "Added", count: 5 }],
  };
  const live = {
    updated: "2026-12-17T00:00:00Z", steamSales: [], version: { name: "0.0.1" },
    dealTiers: [{ id: "90", title: "Old title", games: [{ appid: 2 }] }],
    humble: { label: "New", games: [{ title: "A" }, { title: "B" }] }, epic: { games: [] },
    stores: [{ name: "Steam", count: 9, url: "old" }, { name: "Removed", count: 3 }], storesAsOf: "2026-12-17",
  };
  const merged = mergeLive(repository, live);
  assert.deepEqual(merged.dealTiers, [{ id: "90", title: "My title", games: [{ appid: 2 }] }]);
  assert.deepEqual(merged.steamSales, [{ name: "Spring" }]);
  assert.deepEqual(merged.stores, [{ name: "Steam", count: 9, url: "new" }, { name: "Added", count: 5 }]);
  assert.deepEqual(merged.humble, { label: "New", games: [{ title: "A", battlenetKey: true }, { title: "B" }] });
  assert.equal(merged.updated, live.updated);
  assert.equal(mergeLive(repository, { ...live, updated: "2026-12-01T00:00:00Z" }), repository, "an older copy is not used");
  assert.equal(mergeLive(repository, { ...live, dealTiers: [] }), repository, "nor an empty one");
  assert.equal(mergeLive(repository, null), repository, "nor a broken one");
}

// "First discounts": liked games by their number of reviews, then the unrated ones, then the disliked ones.
{
  const { likedFirst } = await import("./lib/itad.mjs");
  const game = (title, percent, count) => ({ title, ...(percent && { review: { percent, count } }) });
  assert.deepEqual(likedFirst([game("new"), game("bad", 40, 900), game("small", 95, 20), game("newer"), game("big", 80, 500)])
    .map((item) => item.title), ["big", "small", "new", "newer", "bad"]);
}

console.log("selftest: all checks passed");
