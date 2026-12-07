// The store tiles ("Steam, 31,344 deals"): checking their links and deal counts.
// Deal counts come from IsThereAnyDeal's public shop list (isthereanydeal.com), which needs no API key.
// If the call fails, counts stay as they are.

import { config } from "./config.mjs";
import { http } from "./http.mjs";

/** "Green Man Gaming" -> "greenmangaming", so small spelling differences still match. */
const squash = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

// Store names on this page that IsThereAnyDeal writes differently.
const OTHER_NAMES = {
  epicgamesstore: ["epicgamestore"],
  indiegala: ["indiegalastore"],
  gamesplanet: ["gamesplanetus", "gamesplanetuk", "gamesplanetde", "gamesplanetfr"],
};

/** Find our store in IsThereAnyDeal's list of shops ({ title, deals }). Returns the shop or null. */
export function matchShop(storeName, shops) {
  const wanted = [squash(storeName), ...(OTHER_NAMES[squash(storeName)] ?? [])];
  for (const name of wanted) {
    const exact = shops.find((shop) => squash(shop.title ?? "") === name);
    if (exact) return exact;
  }
  return null;
}

/** IsThereAnyDeal's shop list with deal counts ([{ id, title, deals, games, update }]). No key needed. */
export async function fetchShopCounts() {
  const query = new URLSearchParams({ country: "US" });
  const shops = await http(`https://api.isthereanydeal.com/service/shops/v1?${query}`, { json: true });
  return Array.isArray(shops) ? shops : [];
}

/** Does the store's link open? Returns { ok, status }. */
export async function checkLink(url) {
  for (const method of ["HEAD", "GET"]) {   // some sites refuse HEAD
    try {
      const response = await fetch(url, { method, redirect: "follow", headers: { "user-agent": config.userAgent } });
      if (method === "GET") await response.body?.cancel();
      if (response.status < 400) return { ok: true, status: response.status };
      if (method === "GET") return { ok: false, status: response.status };
    } catch (error) {
      if (method === "GET") return { ok: false, status: error.message };
    }
  }
  return { ok: false, status: "no answer" };
}
