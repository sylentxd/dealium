// Quick checks of the parts that do not need internet.  Run:  node scripts/selftest.mjs

import assert from "node:assert/strict";
import { parseSearchRows, parseReviewSummary, isOnSale } from "./lib/steam.mjs";
import { isFirstDiscount } from "./lib/itad.mjs";
import { currentChoiceLabel } from "./lib/humble.mjs";
import { decodeHtml, normalizeTitle } from "./lib/util.mjs";
import { matchShop } from "./lib/stores.mjs";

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

// First Tuesday of December 2026 is the 1st, 10:00 Pacific = 18:00 UTC.
assert.equal(currentChoiceLabel(Date.UTC(2026, 11, 3, 12)), "December 2026");
assert.equal(currentChoiceLabel(Date.UTC(2026, 11, 1, 17)), "November 2026");   // an hour before the drop

assert.equal(decodeHtml("A &amp; B&#39;s&trade;"), "A & B's");
assert.equal(normalizeTitle("DOOM: The Dark Ages"), "doom the dark ages");

assert.equal(isOnSale({ final: 5.99, initial: 59.99, discount: 90 }), true);
assert.equal(isOnSale({ final: 59.99, initial: 59.99, discount: 0 }), false);
assert.equal(isOnSale(null), false);

const shops = [{ title: "GreenManGaming", deals: 5 }, { title: "Epic Game Store", deals: 7 }, { title: "GamesPlanet US", deals: 9 }];
assert.equal(matchShop("Green Man Gaming", shops)?.deals, 5);
assert.equal(matchShop("Epic Games Store", shops)?.deals, 7);
assert.equal(matchShop("GamesPlanet", shops)?.deals, 9);
assert.equal(matchShop("GOG", shops), null);

console.log("selftest: all checks passed");
