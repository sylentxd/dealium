// Refreshes data.json (and the generated data.js).
//
//   node scripts/update-data.mjs          refresh everything (needs internet)
//   node scripts/update-data.mjs --sync   only rebuild data.js from data.json (no internet)
//   node scripts/update-data.mjs --price-groups  only rebuild the "Under €5" and "Under €10" sections
//   node scripts/update-data.mjs --easy     only rebuild "Easy 100% under €2"
//   node scripts/update-data.mjs --reviews  only refresh the review scores (stars)
//   node scripts/update-data.mjs --ends     only refresh when each discount ends ("ends in" tags)
//   node scripts/update-data.mjs --humble-value  only refresh the Humble Choice games' full Steam prices
//   node scripts/update-data.mjs --extras   only refresh achievement counts and Steam Deck Verified
//   node scripts/update-data.mjs --epic     only refresh the free games on the Epic Games Store
//   node scripts/update-data.mjs --lows     only refresh the lowest price on record (needs ITAD_API_KEY)
//   node scripts/update-data.mjs --version  only refresh the version shown in the footer (from GitHub)
//   (the flags above can be combined)
//
// What it refreshes:
//   - Steam deals in three percent sections and two price sections (under €5, under €10),
//     with Steam's own USD and EUR prices (never converted)
//   - "Easy 100% under €2": cheap games whose achievements are all easy (see lib/easy.mjs)
//   - "Biggest discount ever" and "First discounts" (needs ITAD_API_KEY, see README)
//   - each Steam game's lowest price on record, for "lowest ever" on the tiles (needs ITAD_API_KEY)
//   - this month's Humble Choice games
//   - the free games on the Epic Games Store (free now, and the next ones)
//   - the site's latest version on GitHub (footer)
//   - cover images: Steam's own, or a fallback when Steam has none (see lib/images.mjs)
//
// Anything that fails is skipped and the previous data is kept, so a broken
// endpoint never wipes the page.

import { config, historicalGroups } from "./lib/config.mjs";
import { readData, writeData, fingerprint, steamDealGroups, keepLowestEver } from "./lib/data-files.mjs";
import { log, warn } from "./lib/util.mjs";
import {
  scanBestReviewed, scanRecentReleases, buildTiers, buildPriceGroups,
  addReviews, addDiscountEnds, addHumbleValue, addSteamExtras,
} from "./lib/steam.mjs";
import { findBiggestDiscountsEver, findFirstDiscounts, addLowestPrices, keepPreviousLows } from "./lib/itad.mjs";
import { refreshHumble } from "./lib/humble.mjs";
import { refreshEpic } from "./lib/epic.mjs";
import { buildEasyGroup, EASY } from "./lib/easy.mjs";
import { latestVersion } from "./lib/version.mjs";

const data = await readData();

if (process.argv.includes("--sync")) {
  await writeData(data);
  log("data.js rebuilt from data.json");
  process.exit(0);
}

const before = fingerprint(data);

// Genres and images already stored (by you or an earlier run) are reused per game.
const knownGames = new Map();
for (const group of steamDealGroups(data)) {
  for (const game of group.games ?? []) {
    if (!knownGames.has(game.appid)) knownGames.set(game.appid, game);
  }
}

/** Free games on Epic. An empty answer keeps the previous list (the page hides games whose time is over). */
async function refreshEpicGames() {
  const games = await refreshEpic();
  if (games.length) data.epic = { games };
  else warn("no free Epic games found, keeping the previous list");
}

/**
 * The site's version for the footer: 0.0.N, where N is the number of commits on GitHub.
 * Only looked up in GitHub Actions, for the commit being deployed. Anywhere else, and when the lookup
 * fails, the version is removed, so an old number is never shown (the footer says "version unknown").
 */
async function refreshVersion() {
  if (!config.inGitHubActions) {
    if (data.version) log("version removed: it is only looked up when GitHub deploys the site");
    delete data.version;
    return;
  }
  try {
    data.version = await latestVersion();
    log(`version: ${data.version.name}`);
  } catch (error) {
    delete data.version;
    throw error;
  }
}

/** Lowest price on record. Every game first keeps the value it had, in case the lookup fails or is skipped. */
async function refreshLowestPrices() {
  keepPreviousLows(data, knownGames);
  if (!config.itadApiKey) {
    warn("ITAD_API_KEY not set: the lowest prices on the tiles are not refreshed");
    return;
  }
  await addLowestPrices(data);
}

/** Rebuild "Under €5" and "Under €10", skipping games already in a percent section. */
async function refreshPriceGroups(scannedGames) {
  const inTiers = (data.dealTiers ?? []).flatMap((tier) => tier.games.map((game) => game.appid));
  const groups = await buildPriceGroups(scannedGames, knownGames, data.priceGroups, inTiers);
  // "Easy 100%" is kept among the price sections too (refreshEasy below rebuilds it).
  const easy = data.priceGroups?.find((group) => group.id === EASY.id);
  if (groups.length) data.priceGroups = [...groups, ...(easy ? [easy] : [])];
}

/** Rebuild "Easy 100% under €2", after the other price sections. Keeps the previous list when too few are found. */
async function refreshEasy() {
  data.priceGroups = data.priceGroups ?? [];
  const index = data.priceGroups.findIndex((group) => group.id === EASY.id);
  const group = await buildEasyGroup(knownGames, data.priceGroups[index]);
  if (!group) return;
  if (index >= 0) data.priceGroups[index] = group;
  else data.priceGroups.push(group);
}

// Partial refreshes: run only the named steps on the games already on the page.
// Several can be combined, e.g.  --reviews --ends
const partialSteps = {
  "--price-groups": async () => refreshPriceGroups(await scanBestReviewed()),
  "--easy": () => refreshEasy(),
  "--reviews": () => addReviews(data),
  "--ends": () => addDiscountEnds(data),
  "--humble-value": () => addHumbleValue(data),
  "--extras": () => addSteamExtras(data),
  "--epic": () => refreshEpicGames(),
  "--lows": () => refreshLowestPrices(),
  "--version": () => refreshVersion(),
};
const requested = Object.keys(partialSteps).filter((flag) => process.argv.includes(flag));
if (requested.length) {
  for (const flag of requested) await partialSteps[flag]();
  if (fingerprint(data) !== before) await writeData(data);
  log(`refreshed: ${requested.join(" ")}`);
  process.exit(0);
}

/** Put a history-based section into data.historicalDeals, keeping its stored title and text. */
function saveHistoricalGroup(id, games) {
  data.historicalDeals = data.historicalDeals ?? [];
  const existing = data.historicalDeals.find((group) => group.id === id);
  const group = {
    id,
    title: existing?.title ?? historicalGroups[id].title,
    about: existing?.about ?? historicalGroups[id].about,
    games,
  };
  if (existing) data.historicalDeals[data.historicalDeals.indexOf(existing)] = group;
  else data.historicalDeals.push(group);
}

// 1. Steam price sections ------------------------------------------------------
let scanned = [];
try {
  scanned = await scanBestReviewed();
  const tiers = await buildTiers(scanned, knownGames, data.dealTiers);
  if (tiers.length) data.dealTiers = tiers;
} catch (error) {
  warn(`Steam deals update failed: ${error.message}`);
}

// 1b. "Under €5" and "Under €10" ------------------------------------------------
try {
  if (scanned.length) await refreshPriceGroups(scanned);
} catch (error) {
  warn(`Price sections update failed: ${error.message}`);
}

// 1c. "Easy 100% under €2" -------------------------------------------------------
try {
  await refreshEasy();
} catch (error) {
  warn(`Easy 100% update failed: ${error.message}`);
}

// 2. History-based sections (optional) ------------------------------------------
if (!config.itadApiKey) {
  warn("ITAD_API_KEY not set: 'Biggest discount ever' and 'First discounts' keep their current lists");
} else {
  const alreadyShown = new Set([...(data.dealTiers ?? []), ...(data.priceGroups ?? [])].flatMap((group) => group.games.map((game) => game.appid)));

  try {
    const games = await findBiggestDiscountsEver(scanned, knownGames, alreadyShown);
    saveHistoricalGroup("biggest-ever", games);
    log(`Biggest discount ever: ${games.length} games`);
  } catch (error) {
    warn(`Biggest-discount lookup failed: ${error.message}`);
  }

  try {
    const recent = await scanRecentReleases();
    const games = await findFirstDiscounts(recent, knownGames);
    saveHistoricalGroup("first-discounts", games);
    log(`First discounts: ${games.length} games`);
  } catch (error) {
    warn(`First-discount lookup failed: ${error.message}`);
  }
}

// 3. Humble Choice -------------------------------------------------------------
try {
  const humble = await refreshHumble(data.humble);
  if (humble && humble.games.length >= 3) data.humble = humble;
  else warn("no usable Humble data, keeping the previous list");
} catch (error) {
  warn(`Humble update failed: ${error.message}`);
}

// 3b. Free games on the Epic Games Store ------------------------------------------
try {
  await refreshEpicGames();
} catch (error) {
  warn(`Epic free games update failed: ${error.message}`);
}

// 3c. The site's latest version on GitHub (footer) ---------------------------------
try {
  await refreshVersion();
} catch (error) {
  warn(`Version lookup failed: ${error.message}`);
}

// 4. Steam review scores (stars on every tile) -----------------------------------
try {
  await addReviews(data, scanned);
} catch (error) {
  warn(`Review update failed: ${error.message}`);
}

// 5. When each discount ends ("ends in" tag on Steam tiles) ----------------------
try {
  await addDiscountEnds(data);
} catch (error) {
  warn(`Discount end date update failed: ${error.message}`);
}

// 6. What this month's Humble Choice games cost on Steam at full price ------------
try {
  await addHumbleValue(data);
} catch (error) {
  warn(`Humble value update failed: ${error.message}`);
}

// 7. Achievement counts and Steam Deck Verified -----------------------------------
try {
  await addSteamExtras(data);
} catch (error) {
  warn(`Achievement / Steam Deck update failed: ${error.message}`);
}

// 7b. Lowest Steam price on record ("lowest ever" on the tiles) ----------------------
try {
  await refreshLowestPrices();
} catch (error) {
  warn(`Lowest price lookup failed: ${error.message}`);
}

// 7c. "Biggest discount ever": only games at their lowest price on record ----------------
keepLowestEver(data, (game) => log(`not the lowest ever, out of "Biggest discount ever": ${game.title}`));

// 8. Save if something changed, or Steam confirmed that nothing did ------------------
if (scanned.length || fingerprint(data) !== before) {
  data.updated = new Date().toISOString();
  await writeData(data);
  log("data.json and data.js updated");
} else {
  log("nothing changed");
}
