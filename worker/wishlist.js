/* dealium: the wishlist helper (a Cloudflare Worker)

   dealium's pages cannot ask Steam for a wishlist themselves: Steam's API does not answer other
   websites' pages, and turning a custom profile name into an account id needs a Steam Web API key,
   which must stay secret. This small Worker does both and hands the page the list.

     GET /wishlist?profile=<profile link, custom name or 17-digit id>
       200 { "steamid": "7656…", "appids": [440, 570, …] }

     GET /wishlist?profile=…&details=1&cc=DE      (cc: DE for euro prices, US for dollar prices)
       200 { "steamid", "appids", "currency": "EUR", "items": [
             { "appid", "name", "image", "price", "original", "discount", "endsAt", "free", "comingSoon" }, … ] }
           price/original are in euros or dollars (null when Steam sells no copy, e.g. not released yet);
           discount is 0 when the game is not on sale; endsAt is when the discount ends (or null).

     GET /game?appid=990080&cc=DE
       200 { "appid", "name", "description", "tags": ["Open World", …], "developers", "publishers",
             "franchises", "released", "comingSoon", "platforms": { "windows", "mac", "linux" },
             "deck": "Verified" | "Playable" | "Unsupported" | null, "ageRating", "features": [...],
             "languages": [{ "name", "audio", "subtitles" }], "screenshots": [urls], "reviews" }
           More about one game, for dealium's game page (game.html).

     GET /videos?appid=990080&title=Hogwarts%20Legacy
       200 { "videos": [{ "id", "title", "channel", "length" }, …] }   up to 3, from a YouTube search
           for "<title> gameplay" (videos with "gameplay" in their title first). Kept for a day.
           For the "Gameplay" section of the game page.

     GET /achievements?appid=990080
       200 { "achievements": [{ "name", "description", "icon", "hidden", "percent" }, …] }   every
           achievement of the game with the share of players who have it (most common first).
           Kept for a day. For the "Achievements" section of the game page.

     400 { "error": "…" }  the profile could not be read
     404 { "error": "…" }  no such profile
     502 { "error": "…" }  Steam did not answer

   A private wishlist looks the same as an empty one to Steam: both come back as an empty list.

   It also starts Dealium's update every hour (the "crons" line in wrangler.toml): GitHub's own timer
   skips most hours. See startUpdate.

   Setup: see worker/README.md. The API key is the STEAM_API_KEY secret; ALLOWED_ORIGINS lists the
   sites that may use the Worker. */

const STEAM_API = "https://api.steampowered.com";
const IMAGE_BASE = "https://shared.akamai.steamstatic.com/store_item_assets/";
const CACHE_SECONDS = 10 * 60;   // a wishlist is fetched from Steam at most every 10 minutes per profile
const ITEMS_PER_REQUEST = 100;   // Steam's store lookup takes this many games at a time
const CURRENCIES = { DE: "EUR", US: "USD" };

export default {
  /** Every hour, at 5 past (see wrangler.toml). A failure shows up under the Worker's cron events in Cloudflare. */
  async scheduled(controller, env) {
    await startUpdate(env);
  },

  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return reply({ error: "Only GET is supported." }, 405, cors);

    const url = new URL(request.url);
    if (url.pathname === "/game") return gameDetails(url, ctx, cors);
    if (url.pathname === "/videos") return gameplayVideos(url, ctx, cors);
    if (url.pathname === "/achievements") return gameAchievements(url, env, ctx, cors);
    if (url.pathname !== "/wishlist") return reply({ error: "Not found." }, 404, cors);

    const profile = (url.searchParams.get("profile") ?? "").trim().slice(0, 200);
    if (!profile) return reply({ error: "Paste your Steam profile link." }, 400, cors);
    const details = url.searchParams.get("details") === "1";
    const cc = CURRENCIES[url.searchParams.get("cc")] ? url.searchParams.get("cc") : "DE";

    try {
      const steamid = await resolveSteamId(profile, env);
      if (!steamid) return reply({ error: "No Steam profile with that link or name." }, 404, cors);

      // Same answer within 10 minutes comes from the cache, not from Steam.
      const appids = await cached(ctx, `${steamid}`, () => fetchWishlist(steamid, env));
      if (!details) return reply({ steamid, appids }, 200, { ...cors, "Cache-Control": "no-store" });

      const items = await cached(ctx, `${steamid}/${cc}`, () => fetchItems(appids, cc));
      return reply({ steamid, appids, currency: CURRENCIES[cc], items }, 200, { ...cors, "Cache-Control": "no-store" });
    } catch (error) {
      console.error(error);
      return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
    }
  },
};

// --- The hourly update ----------------------------------------------------------------------------

const GITHUB_API = "https://api.github.com";
const REPO = "sylentxd/dealium";
const WORKFLOW = "update-and-deploy.yml";
const BRANCH = "master";

/**
 * Press "Run workflow" on GitHub: the deals are refreshed and the site is published. When an update is already
 * running, GitHub starts this one after it. Needs the GITHUB_TOKEN secret (see worker/README.md).
 */
async function startUpdate(env) {
  if (!env.GITHUB_TOKEN) throw new Error("GITHUB_TOKEN is not set: the hourly update was not started");
  let problem = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 5000 * attempt));
    try {
      const response = await fetch(`${GITHUB_API}/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "dealium-updater",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: BRANCH }),
      });
      if (response.ok) return;
      problem = `GitHub answered ${response.status}`;
      if (response.status < 500 && response.status !== 429) break;   // a wrong or expired token won't get better
    } catch (error) {
      problem = error.message;
    }
  }
  throw new Error(`the hourly update was not started: ${problem}`);
}

/** A value from the Worker's cache, or made by `make` and kept for `seconds` (10 minutes by default). */
async function cached(ctx, key, make, seconds = CACHE_SECONDS) {
  const cache = caches.default;
  const cacheKey = new Request(`https://wishlist.cache/${key}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
    headers: { "Cache-Control": `max-age=${seconds}` },
  })));
  return value;
}

/** The 17-digit account id from a profile link, a custom name or the id itself; null when there is none. */
async function resolveSteamId(input, env) {
  const text = input.replace(/[?#].*$/, "").replace(/\/+$/, "");

  const id = text.match(/(?:^|\/profiles\/)(7656\d{13})$/);
  if (id) return id[1];

  // steamcommunity.com/id/<name>, or just the name.
  const custom = text.match(/\/id\/([^/]+)$/)?.[1] ?? (/^[\w-]{2,32}$/.test(text) ? text : null);
  if (!custom) return null;
  if (!env.STEAM_API_KEY) throw new Error("STEAM_API_KEY is not set");

  const response = await fetch(`${STEAM_API}/ISteamUser/ResolveVanityURL/v1/?` + new URLSearchParams({
    key: env.STEAM_API_KEY, vanityurl: custom,
  }));
  if (!response.ok) throw new Error(`ResolveVanityURL: HTTP ${response.status}`);
  const data = await response.json();
  return data?.response?.success === 1 ? String(data.response.steamid) : null;
}

/** The app ids on a wishlist, in the owner's order (empty when the wishlist is empty or private). */
async function fetchWishlist(steamid, env) {
  const params = new URLSearchParams({ steamid });
  if (env.STEAM_API_KEY) params.set("key", env.STEAM_API_KEY);
  const response = await fetch(`${STEAM_API}/IWishlistService/GetWishlist/v1/?${params}`);
  if (!response.ok) throw new Error(`GetWishlist: HTTP ${response.status}`);
  const data = await response.json();
  const items = Array.isArray(data?.response?.items) ? data.response.items : [];
  // Ranked games first (priority 1, 2, 3…), then the unranked ones (priority 0), newest first.
  items.sort((a, b) => (a.priority || Infinity) - (b.priority || Infinity) || (b.date_added ?? 0) - (a.date_added ?? 0));
  return items.map((item) => Number(item.appid)).filter((appid) => Number.isInteger(appid) && appid > 0);
}

/** Name, cover image and today's price for each game, from Steam's store, in batches of 100. */
async function fetchItems(appids, cc) {
  const batches = [];
  for (let i = 0; i < appids.length; i += ITEMS_PER_REQUEST) batches.push(appids.slice(i, i + ITEMS_PER_REQUEST));

  const results = await Promise.all(batches.map(async (batch) => {
    const input = {
      ids: batch.map((appid) => ({ appid })),
      context: { language: "english", country_code: cc },
      data_request: { include_assets: true, include_release: true },
    };
    const response = await fetch(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?` +
      new URLSearchParams({ input_json: JSON.stringify(input) }));
    if (!response.ok) throw new Error(`GetItems: HTTP ${response.status}`);
    const data = await response.json();
    return Array.isArray(data?.response?.store_items) ? data.response.store_items : [];
  }));

  const byId = new Map(results.flat().filter((item) => item?.success === 1).map((item) => [Number(item.appid ?? item.id), item]));
  return appids.filter((appid) => byId.has(appid)).map((appid) => toItem(appid, byId.get(appid)));
}

/** One game as the page wants it. */
function toItem(appid, item) {
  const option = item.best_purchase_option ?? null;
  const cents = (value) => (value == null || value === "" ? null : Number(value) / 100);
  const price = cents(option?.final_price_in_cents);
  const original = cents(option?.original_price_in_cents) ?? price;
  const ends = option?.active_discounts?.[0]?.discount_end_date;

  const assets = item.assets ?? {};
  const file = assets.header || assets.main_capsule || assets.small_capsule;
  const image = file && assets.asset_url_format
    ? IMAGE_BASE + assets.asset_url_format.replace("${FILENAME}", file)
    : `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;

  return {
    appid,
    name: String(item.name ?? `Steam app ${appid}`),
    image,
    price,
    original,
    discount: Number(option?.discount_pct) || 0,
    endsAt: ends ? new Date(ends * 1000).toISOString() : null,
    free: Boolean(item.is_free) || price === 0,
    comingSoon: Boolean(item.release?.is_coming_soon),
  };
}

// --- /game: more about one game ---------------------------------------------------------------

const DAY = 24 * 3600;
const DECK = { 1: "Unsupported", 2: "Playable", 3: "Verified" };

// Steam's language numbers (ELanguage) and their names.
const LANGUAGES = [
  "English", "German", "French", "Italian", "Korean", "Spanish (Spain)", "Simplified Chinese",
  "Traditional Chinese", "Russian", "Thai", "Japanese", "Portuguese (Portugal)", "Polish", "Danish",
  "Dutch", "Finnish", "Norwegian", "Swedish", "Hungarian", "Czech", "Romanian", "Turkish", "Arabic",
  "Portuguese (Brazil)", "Bulgarian", "Greek", "Ukrainian", "Spanish (Latin America)", "Vietnamese",
  "Indonesian",
];

async function gameDetails(url, ctx, cors) {
  const appid = Number(url.searchParams.get("appid"));
  if (!Number.isInteger(appid) || appid <= 0) return reply({ error: "No game in the request." }, 400, cors);
  const cc = CURRENCIES[url.searchParams.get("cc")] ? url.searchParams.get("cc") : "DE";
  try {
    const game = await cached(ctx, `game/${appid}/${cc}`, () => fetchGame(appid, cc, ctx), 6 * 3600);
    if (!game) return reply({ error: "Steam has no store page for this game." }, 404, cors);
    return reply(game, 200, { ...cors, "Cache-Control": "public, max-age=3600" });
  } catch (error) {
    console.error(error);
    return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
  }
}

/** Steam's names for its tag and feature numbers (they rarely change: kept for a day). */
const tagNames = (ctx) => cached(ctx, "tag-names", async () => {
  const response = await fetch(`${STEAM_API}/IStoreService/GetTagList/v1/?language=english`);
  if (!response.ok) throw new Error(`GetTagList: HTTP ${response.status}`);
  const tags = (await response.json())?.response?.tags ?? [];
  return Object.fromEntries(tags.map((tag) => [tag.tagid, tag.name]));
}, DAY);

const featureNames = (ctx) => cached(ctx, "feature-names", async () => {
  const response = await fetch(`${STEAM_API}/IStoreBrowseService/GetStoreCategories/v1/?language=english`);
  if (!response.ok) throw new Error(`GetStoreCategories: HTTP ${response.status}`);
  const categories = (await response.json())?.response?.categories ?? [];
  return Object.fromEntries(categories.map((item) => [item.categoryid, item.display_name]));
}, DAY);

async function fetchGame(appid, cc, ctx) {
  const input = {
    ids: [{ appid }],
    context: { language: "english", country_code: cc },
    data_request: {
      include_basic_info: true, include_tag_count: 40, include_release: true, include_platforms: true,
      include_ratings: true, include_screenshots: true, include_supported_languages: true, include_reviews: true,
    },
  };
  const [response, tags, features] = await Promise.all([
    fetch(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?` + new URLSearchParams({ input_json: JSON.stringify(input) })),
    tagNames(ctx),
    featureNames(ctx),
  ]);
  if (!response.ok) throw new Error(`GetItems: HTTP ${response.status}`);
  const item = (await response.json())?.response?.store_items?.[0];
  if (!item || item.success !== 1) return null;

  const names = (list) => (list ?? []).map((entry) => entry?.name).filter(Boolean);
  const release = item.release ?? {};
  const platforms = item.platforms ?? {};
  const rating = item.game_rating ?? {};
  const agency = /game_ratings\/([A-Za-z]+)\//.exec(rating.image_url ?? "")?.[1];
  const categories = item.categories ?? {};
  const reviews = item.reviews?.summary_filtered;

  return {
    appid,
    name: String(item.name ?? ""),
    description: String(item.basic_info?.short_description ?? ""),
    tags: (item.tagids ?? []).map((id) => tags[id]).filter(Boolean),
    developers: names(item.basic_info?.developers),
    publishers: names(item.basic_info?.publishers),
    franchises: names(item.basic_info?.franchises),
    released: release.steam_release_date ? new Date(release.steam_release_date * 1000).toISOString() : null,
    comingSoon: Boolean(release.is_coming_soon),
    releaseNote: release.custom_release_date_message ?? null,
    earlyAccess: Boolean(release.is_early_access),
    platforms: { windows: Boolean(platforms.windows), mac: Boolean(platforms.mac), linux: Boolean(platforms.steamos_linux) },
    deck: DECK[platforms.steam_deck_compat_category] ?? null,
    ageRating: rating.rating ? `${agency && agency !== "default" ? `${agency} ` : ""}${rating.rating}` : null,
    ageNotes: Array.isArray(rating.descriptors) ? rating.descriptors : [],
    features: [
      ...(categories.supported_player_categoryids ?? []),
      ...(categories.feature_categoryids ?? []),
      ...(categories.controller_categoryids ?? []),
    ].map((id) => features[id]).filter((name, index, all) => name && all.indexOf(name) === index),
    languages: (item.supported_languages ?? [])
      .filter((entry) => entry.supported && LANGUAGES[entry.elanguage])
      .map((entry) => ({ name: LANGUAGES[entry.elanguage], audio: Boolean(entry.full_audio), subtitles: Boolean(entry.subtitles) })),
    screenshots: (item.screenshots?.all_ages_screenshots ?? [])
      .slice(0, 8)
      .map((shot) => IMAGE_BASE + String(shot.filename).replace(/\.jpg(\?|$)/, ".600x338.jpg$1")),
    reviews: reviews ? { label: reviews.review_score_label, percent: reviews.percent_positive, count: reviews.review_count } : null,
  };
}

// --- Achievements (Steam's list and how many players have each) ---------------------------------

async function gameAchievements(url, env, ctx, cors) {
  const appid = Number(url.searchParams.get("appid"));
  if (!Number.isInteger(appid) || appid <= 0) return reply({ error: "No game in the request." }, 400, cors);
  try {
    const achievements = await cached(ctx, `achievements2/${appid}`, () => fetchAchievements(appid, env), DAY);   // (2: with the DLC's percentages)
    return reply({ achievements }, 200, { ...cors, "Cache-Control": "public, max-age=3600" });
  } catch (error) {
    console.error(error);
    return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
  }
}

/**
 * Names, descriptions and icons (needs the API key) joined with the global unlock percentages. Steam's global
 * list leaves out the achievements of extra sets (DLC): those percentages come from the store's own list.
 */
async function fetchAchievements(appid, env) {
  if (!env.STEAM_API_KEY) throw new Error("STEAM_API_KEY is not set");
  const [schemaResponse, percentResponse, listed] = await Promise.all([
    fetch(`${STEAM_API}/ISteamUserStats/GetSchemaForGame/v2/?` +
      new URLSearchParams({ key: env.STEAM_API_KEY, appid: String(appid), l: "english" })),
    fetch(`${STEAM_API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`),
    storeAchievements(appid).catch(() => []),
  ]);
  if (!schemaResponse.ok) throw new Error(`GetSchemaForGame: HTTP ${schemaResponse.status}`);
  const schema = (await schemaResponse.json())?.game?.availableGameStats?.achievements ?? [];
  // A game without achievements answers 403 here: that is "none", not a failure.
  const percents = percentResponse.ok
    ? (await percentResponse.json())?.achievementpercentages?.achievements ?? []
    : [];
  const percentOf = new Map([
    ...listed.filter((entry) => entry.player_percent_unlocked).map((entry) => [entry.internal_name, Number(entry.player_percent_unlocked)]),
    ...percents.map((entry) => [entry.name, Number(entry.percent)]),
  ]);

  return schema
    .map((entry) => ({
      name: String(entry.displayName ?? entry.name ?? ""),
      description: String(entry.description ?? ""),
      icon: String(entry.icon ?? ""),
      hidden: entry.hidden === 1,
      percent: Number.isFinite(percentOf.get(entry.name)) ? percentOf.get(entry.name) : null,
    }))
    .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
}

/** The store's own list of a game's achievements, extra sets included (no key needed). */
async function storeAchievements(appid) {
  const response = await fetch(`${STEAM_API}/IPlayerService/GetGameAchievements/v1/?` +
    new URLSearchParams({ appid: String(appid), language: "english" }));
  return response.ok ? (await response.json())?.response?.achievements ?? [] : [];
}

// --- Gameplay videos (YouTube search) ------------------------------------------------------------

const VIDEOS_SHOWN = 3;

async function gameplayVideos(url, ctx, cors) {
  const appid = Number(url.searchParams.get("appid"));
  const title = (url.searchParams.get("title") ?? "").trim().slice(0, 120);
  if (!Number.isInteger(appid) || appid <= 0 || !title) return reply({ error: "No game in the request." }, 400, cors);
  try {
    const videos = await cached(ctx, `videos/${appid}`, () => searchYouTube(`${title} gameplay`), DAY);
    return reply({ videos }, 200, { ...cors, "Cache-Control": "public, max-age=3600" });
  } catch (error) {
    console.error(error);
    return reply({ error: "YouTube did not answer." }, 502, cors);
  }
}

/** The first videos YouTube finds for `query` (videos only), through the API its own search page uses. */
async function searchYouTube(query) {
  const response = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
    body: JSON.stringify({
      context: { client: { clientName: "WEB", clientVersion: "2.20250101.00.00", hl: "en", gl: "US" } },
      query,
      params: "EgIQAQ==",   // "Type: Video"
    }),
  });
  if (!response.ok) throw new Error(`YouTube answered ${response.status}`);

  const found = [];
  const walk = (value) => {
    if (found.length >= 20 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const item of value) walk(item); return; }
    const video = value.videoRenderer;
    if (video?.videoId && /^[\w-]{11}$/.test(video.videoId)) {
      found.push({
        id: video.videoId,
        title: String(video.title?.runs?.[0]?.text ?? ""),
        channel: String(video.ownerText?.runs?.[0]?.text ?? ""),
        length: String(video.lengthText?.simpleText ?? ""),
      });
    }
    for (const item of Object.values(value)) walk(item);
  };
  walk(await response.json());

  // Live streams (no length) are skipped; titles that say "gameplay" come first, in YouTube's order.
  const videos = found.filter((video) => video.length);
  const gameplay = videos.filter((video) => /gameplay/i.test(video.title));
  return [...gameplay, ...videos.filter((video) => !gameplay.includes(video))].slice(0, VIDEOS_SHOWN);
}

/** Only dealium's own pages (ALLOWED_ORIGINS) may read the answers. */
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const headers = { "Access-Control-Allow-Methods": "GET, OPTIONS", Vary: "Origin" };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
