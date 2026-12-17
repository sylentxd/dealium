// Settings for the updater. Change them here, or set the environment variables
// shown in the comments (for example in the GitHub workflow file).

const root = new URL("../../", import.meta.url);

export const paths = {
  dataJson: new URL("data.json", root),        // the data the page reads
  dataJs: new URL("data.js", root),            // generated copy, so the page also works by double-click
  humbleManual: new URL("humble.manual.json", root),
};

/** A positive whole number from the environment, or the default when it is missing, empty or not a number. */
function numberFromEnv(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export const config = {
  maxDealsPerSection: numberFromEnv("MAX_DEALS", 16),
  // The percent sections (tiers below) keep a bigger pool of their best-rated games: each visit, the
  // page shows maxDealsPerSection of them at random, so it isn't always the same games.
  tierPool: numberFromEnv("TIER_POOL", 40),
  scanLimit: numberFromEnv("SCAN_LIMIT", 1500),                   // how deep to read Steam's on-sale list
  newReleaseDays: numberFromEnv("FIRST_DISCOUNT_DAYS", 120),      // "recent release" window
  euroCountry: (process.env.STEAM_CC_EUR || "de").toLowerCase(),  // country whose euro prices Steam returns
  itadApiKey: process.env.ITAD_API_KEY ?? "",                     // optional, enables the historical sections
  steamGridDbKey: process.env.STEAMGRIDDB_API_KEY ?? "",          // optional, cover images Steam does not have
  braveApiKey: process.env.BRAVE_API_KEY ?? "",                   // optional, image search as the last resort
  // The GitHub repository whose version (its number of commits, as 0.0.N) the footer shows. In GitHub Actions it is the repository
  // the workflow runs in; DEALIUM_REPO overrides it.
  repository: process.env.DEALIUM_REPO || process.env.GITHUB_REPOSITORY || "sylentxd/dealium",
  githubToken: process.env.GITHUB_TOKEN ?? "",                    // optional, set by the workflow
  siteUrl: (process.env.DEALIUM_SITE || "https://dealium.sylent.eu").replace(/\/+$/, ""),   // see seed-from-live.mjs
  inGitHubActions: process.env.GITHUB_ACTIONS === "true",         // the version is only looked up there
  commitSha: process.env.GITHUB_SHA ?? "",                        // the commit being deployed
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

// The price sections on the page. A game goes into the first section whose range it fits.
export const tiers = [
  { id: "90", min: 90, max: 100, title: "Discounted 90% or more on Steam, best rated first" },
  { id: "70", min: 70, max: 89, title: "70% off or more", about: "70% to 89% off, best rated first" },
  { id: "50", min: 50, max: 69, title: "50% off or more", about: "50% to 69% off, best rated first" },
];

// The price sections: best-rated Steam deals by euro price ("under" = strictly below maxEur).
// A game already shown in a percent section above is not repeated here.
export const priceGroups = [
  { id: "under-5", minEur: 0, maxEur: 5, title: "Under €5", about: "Best rated Steam deals under €5" },
  { id: "under-10", minEur: 5, maxEur: 10, title: "Under €10", about: "Best rated Steam deals from €5 to €10" },
];

// The two history-based sections. Titles can be changed in data.json; these are the defaults.
export const historicalGroups = {
  "biggest-ever": { title: "Biggest discount ever", about: "Cheaper than these games have ever been" },
  "first-discounts": { title: "First discounts", about: "New releases on sale for the first time" },
};
