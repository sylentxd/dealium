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

     400 { "error": "…" }  the profile could not be read
     404 { "error": "…" }  no such profile
     502 { "error": "…" }  Steam did not answer

   A private wishlist looks the same as an empty one to Steam: both come back as an empty list.

   Setup: see worker/README.md. The API key is the STEAM_API_KEY secret; ALLOWED_ORIGINS lists the
   sites that may use the Worker. */

const STEAM_API = "https://api.steampowered.com";
const IMAGE_BASE = "https://shared.akamai.steamstatic.com/store_item_assets/";
const CACHE_SECONDS = 10 * 60;   // a wishlist is fetched from Steam at most every 10 minutes per profile
const ITEMS_PER_REQUEST = 100;   // Steam's store lookup takes this many games at a time
const CURRENCIES = { DE: "EUR", US: "USD" };

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return reply({ error: "Only GET is supported." }, 405, cors);

    const url = new URL(request.url);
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

/** A value from the Worker's cache, or made by `make` and kept for 10 minutes. */
async function cached(ctx, key, make) {
  const cache = caches.default;
  const cacheKey = new Request(`https://wishlist.cache/${key}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
    headers: { "Cache-Control": `max-age=${CACHE_SECONDS}` },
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
