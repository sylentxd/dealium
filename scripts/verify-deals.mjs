// Double-checks every Steam game on the page against Steam itself.
//
//   node scripts/verify-deals.mjs             check, fix and save
//   node scripts/verify-deals.mjs --dry-run   only print the report, change nothing
//
// For each game in the price sections and the historical sections it asks Steam's US store
// and a euro store (STEAM_CC_EUR, default "de") for the current price, then:
//   - keeps the game only if Steam confirms it is on sale (a discount AND a lower final price)
//   - drops it if it is no longer on sale, or now below its section's minimum (e.g. 70%)
//   - writes Steam's own current USD and EUR prices and discount (nothing is converted)
//   - checks the game's picture still loads, and if not, gets Steam's exact picture address
//     (or a fallback picture, see lib/images.mjs)
// If Steam cannot be reached for a game, that game is left exactly as it was.

import { config, tiers } from "./lib/config.mjs";
import { readData, writeData, fingerprint, steamDealGroups, isLowestEver } from "./lib/data-files.mjs";
import { steamPrice, isOnSale, steamInfo } from "./lib/steam.mjs";
import { firstWorkingImage, pickCoverImage } from "./lib/images.mjs";
import { sleep, log, warn } from "./lib/util.mjs";

const dryRun = process.argv.includes("--dry-run");
const data = await readData();
const before = fingerprint(data);

const minimumFor = (group) => tiers.find((tier) => tier.id === group.id)?.min ?? 1;
const report = { confirmed: 0, updated: 0, dropped: 0, unchecked: 0, noEuroPrice: 0, imagesFixed: 0 };

/** Keep a working picture; otherwise ask Steam for its exact address, then try the fallbacks. */
async function checkImage(game) {
  const working = await firstWorkingImage(game.image);
  if (working) return working;
  try {
    const info = await steamInfo(game.appid);
    await sleep(600);
    const found = await pickCoverImage(game, info.image);
    if (found) {
      report.imagesFixed += 1;
      log(`IMAGE ${game.title}: ${found}`);
      return found;
    }
  } catch (error) {
    warn(`could not look up a picture for ${game.title}: ${error.message}`);
  }
  return game.image;
}

async function checkGame(game, minimum) {
  let usd, eur;
  try {
    usd = await steamPrice(game.appid, "us");
    await sleep(600);
    eur = await steamPrice(game.appid, config.euroCountry);
    await sleep(600);
  } catch (error) {
    report.unchecked += 1;
    warn(`could not reach Steam for ${game.title}, left unchanged (${error.message})`);
    return game;
  }

  if (!isOnSale(usd)) {
    report.dropped += 1;
    log(`DROP  ${game.title}: not on sale on Steam any more`);
    return null;
  }
  if (usd.discount < minimum) {
    report.dropped += 1;
    log(`DROP  ${game.title}: now ${usd.discount}% off, below this section's ${minimum}%`);
    return null;
  }

  const checked = { ...game, discount: usd.discount, usd: usd.final, eur: eur ? eur.final : null };
  const image = await checkImage(game);
  if (image) checked.image = image;
  if (!eur) {
    report.noEuroPrice += 1;
    warn(`${game.title}: Steam has no euro price for it, showing dollars in euro mode`);
  } else if (!isOnSale(eur)) {
    warn(`${game.title}: on sale in the US store but not in the euro store (${eur.final} ${eur.currency})`);
  }

  const changed = checked.discount !== game.discount || checked.usd !== game.usd || checked.eur !== game.eur;
  if (changed) {
    report.updated += 1;
    log(`FIX   ${game.title}: -${checked.discount}%, $${checked.usd}, ${checked.eur === null ? "no euro price" : "\u20ac" + checked.eur}`);
  } else {
    report.confirmed += 1;
    log(`OK    ${game.title}: -${checked.discount}%`);
  }
  return checked;
}

for (const group of steamDealGroups(data)) {
  log(`--- ${group.title}`);
  const minimum = minimumFor(group);
  const kept = [];
  for (const game of group.games ?? []) {
    const result = await checkGame(game, minimum);
    if (!result) continue;
    // Price sections ("Under €5"): drop a game whose euro price is no longer in the range.
    if (group.maxEur != null && result.eur != null && (result.eur >= group.maxEur || result.eur < (group.minEur ?? 0))) {
      report.dropped += 1;
      log(`DROP  ${game.title}: now €${result.eur}, outside ${group.title}`);
      continue;
    }
    // "Biggest discount ever": the price checked just now must still be the lowest on record.
    if (group.id === "biggest-ever" && !isLowestEver(result)) {
      report.dropped += 1;
      log(`DROP  ${game.title}: no longer its lowest price ever`);
      continue;
    }
    kept.push(result);
  }
  group.games = kept;
}

log(
  `done: ${report.confirmed} confirmed, ${report.updated} corrected, ${report.dropped} dropped, ` +
    `${report.unchecked} not reachable, ${report.noEuroPrice} without a euro price, ${report.imagesFixed} pictures fixed`
);

if (dryRun) {
  log("dry run: nothing saved");
} else if (fingerprint(data) !== before) {
  data.updated = new Date().toISOString();
  await writeData(data);
  log("data.json and data.js saved");
} else {
  log("everything already correct, nothing saved");
}
