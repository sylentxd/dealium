/* dealium: the wishlist helper (a Cloudflare Worker)

   dealium's pages cannot ask Steam for a wishlist themselves: Steam's API does not answer other
   websites' pages, and turning a custom profile name into an account id needs a Steam Web API key,
   which must stay secret. This small Worker does both and hands the page the list.

     GET /wishlist?profile=<profile link, custom name or 17-digit id>
       200 { "steamid": "7656…", "appids": [440, 570, …] }
       400 { "error": "…" }  the profile could not be read
       404 { "error": "…" }  no such profile
       502 { "error": "…" }  Steam did not answer

   A private wishlist looks the same as an empty one to Steam: both come back as an empty list.

   Setup: see worker/README.md. The API key is the STEAM_API_KEY secret; ALLOWED_ORIGINS in
   wrangler.toml lists the sites that may use the Worker. */

const STEAM_API = "https://api.steampowered.com";
const CACHE_SECONDS = 10 * 60;   // a wishlist is fetched from Steam at most every 10 minutes per profile
const WISHLIST_API = "https://dealium-wishlist.marttinjx.workers.dev";

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return reply({ error: "Only GET is supported." }, 405, cors);

    const url = new URL(request.url);
    if (url.pathname !== "/wishlist") return reply({ error: "Not found." }, 404, cors);

    const profile = (url.searchParams.get("profile") ?? "").trim().slice(0, 200);
    if (!profile) return reply({ error: "Paste your Steam profile link." }, 400, cors);

    try {
      const steamid = await resolveSteamId(profile, env);
      if (!steamid) return reply({ error: "No Steam profile with that link or name." }, 404, cors);

      // Same profile within 10 minutes: answer from the cache, not from Steam.
      const cache = caches.default;
      const cacheKey = new Request(`https://wishlist.cache/${steamid}`);
      let appids = await cache.match(cacheKey).then((hit) => (hit ? hit.json() : null));
      if (!appids) {
        appids = await fetchWishlist(steamid, env);
        ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(appids), {
          headers: { "Cache-Control": `max-age=${CACHE_SECONDS}` },
        })));
      }
      return reply({ steamid, appids }, 200, { ...cors, "Cache-Control": "no-store" });
    } catch (error) {
      console.error(error);
      return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
    }
  },
};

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

/** The app ids on a wishlist (empty when the wishlist is empty or private). */
async function fetchWishlist(steamid, env) {
  const params = new URLSearchParams({ steamid });
  if (env.STEAM_API_KEY) params.set("key", env.STEAM_API_KEY);
  const response = await fetch(`${STEAM_API}/IWishlistService/GetWishlist/v1/?${params}`);
  if (!response.ok) throw new Error(`GetWishlist: HTTP ${response.status}`);
  const data = await response.json();
  const items = Array.isArray(data?.response?.items) ? data.response.items : [];
  return items.map((item) => Number(item.appid)).filter((appid) => Number.isInteger(appid) && appid > 0);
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
