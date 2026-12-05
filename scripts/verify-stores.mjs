// Double-checks the store tiles (the stores listed on isthereanydeal.com).
//
//   node scripts/verify-stores.mjs             check, fix and save
//   node scripts/verify-stores.mjs --dry-run   only print the report, change nothing
//
// For each store on the page it:
//   - opens the store's link and reports it if it doesn't work (the store is kept; you decide)
//   - with ITAD_API_KEY set: replaces the deal count with IsThereAnyDeal's current number
//     and updates the "Counts as of" date
// Without the key, only the links are checked.

import { config } from "./lib/config.mjs";
import { readData, writeData, fingerprint } from "./lib/data-files.mjs";
import { matchShop, fetchShopCounts, checkLink } from "./lib/stores.mjs";
import { log, warn } from "./lib/util.mjs";

const dryRun = process.argv.includes("--dry-run");
const data = await readData();
const before = fingerprint(data);
const report = { linksOk: 0, linksBroken: 0, countsUpdated: 0, notFound: 0 };

// 1. Current deal counts from IsThereAnyDeal ------------------------------------
let shops = null;
if (!config.itadApiKey) {
  warn("ITAD_API_KEY not set: checking links only, deal counts stay as they are");
} else {
  try {
    shops = await fetchShopCounts();
    log(`IsThereAnyDeal: ${shops.length} shops`);
  } catch (error) {
    warn(`could not get deal counts from IsThereAnyDeal, counts stay as they are (${error.message})`);
  }
}

// 2. Check every store -----------------------------------------------------------
for (const store of data.stores ?? []) {
  const link = await checkLink(store.url);
  if (link.ok) {
    report.linksOk += 1;
  } else {
    report.linksBroken += 1;
    warn(`${store.name}: link does not work (${link.status}): ${store.url}`);
  }

  if (!shops) {
    log(`${link.ok ? "OK  " : "LINK"}  ${store.name}`);
    continue;
  }

  const shop = matchShop(store.name, shops);
  const count = Number(shop?.deals);
  if (!shop || !Number.isFinite(count)) {
    report.notFound += 1;
    warn(`${store.name}: not found on IsThereAnyDeal, count left at ${store.count}`);
  } else if (count !== store.count) {
    report.countsUpdated += 1;
    log(`FIX   ${store.name}: ${store.count} -> ${count} deals`);
    store.count = count;
  } else {
    log(`OK    ${store.name}: ${count} deals`);
  }
}

// "Counts as of" is the day the counts were last checked, whether or not any of them changed.
if (shops && data.stores?.length > report.notFound) data.storesAsOf = new Date().toISOString().slice(0, 10);

log(
  `done: ${report.linksOk} links work, ${report.linksBroken} broken, ` +
    `${report.countsUpdated} counts updated, ${report.notFound} stores not found on IsThereAnyDeal`
);

if (dryRun) {
  log("dry run: nothing saved");
} else if (fingerprint(data) !== before) {
  await writeData(data);
  log("data.json and data.js saved");
} else {
  log("nothing to change");
}
