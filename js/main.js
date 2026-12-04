/* dealium: main.js
   Loads the data and fills the page. Runs last. */

(() => {
  "use strict";
  const { byId, make, makeLink, formatDate, countdowns, tiles, currency, seen } = window.dealium;

  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  /** "2 hours ago", "yesterday", "3 days ago". */
  function timeAgo(value) {
    const seconds = (Date.parse(value) - Date.now()) / 1000;
    const steps = [["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
    }
    return "just now";
  }

  /** Footer line: "updated 2 hours ago · version 26f99bc". The "ago" part keeps itself current. */
  function fillFooterMeta(data) {
    const parts = [];
    if (data.updated) {
      const updated = make("span", "footer-updated");
      updated.title = `Data last updated ${new Date(data.updated).toLocaleString()}`;
      const tick = () => { updated.textContent = `updated ${timeAgo(data.updated)}`; };
      tick();
      setInterval(tick, 60000);
      parts.push(updated);
    }
    if (data.version?.name) {
      const version = makeLink("footer-version", data.version.url);
      version.textContent = `version ${data.version.name}`;
      if (data.version.date) version.title = `Latest commit on GitHub, from ${formatDate(data.version.date)}`;
      parts.push(version);
    }
    const line = byId("footer-meta");
    parts.forEach((part, index) => {
      if (index > 0) line.appendChild(make("span", "", "\u00b7"));
      line.appendChild(part);
    });
  }

  /** Fresh data.json if it loads; otherwise the copy in data.js (e.g. the page opened by double-click). */
  async function loadData() {
    try {
      const response = await fetch("data.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch {
      return window.DEALIUM_DATA ?? null;
    }
  }

  function showData(data) {
    countdowns.setSteamSales(data.steamSales);

    // The first price section sits under the Steam countdown, the rest below both countdowns.
    const [firstTier, ...otherTiers] = data.dealTiers ?? [];
    if (firstTier) {
      tiles.fillGameGrid(byId("steam-games"), firstTier.games, "steam");
      byId("steam-title").textContent = firstTier.title;
    }
    tiles.fillDealGroups([...otherTiers, ...(data.priceGroups ?? []), ...(data.historicalDeals ?? [])]);

    if (data.humble) {
      tiles.fillGameGrid(byId("humble-games"), data.humble.games, "humble");
      if (data.humble.label) byId("humble-title").textContent = `In ${data.humble.label} Humble Choice`;
      currency.setHumbleGames(data.humble.games);
    }

    tiles.fillEpic(data.epic?.games);

    tiles.fillStores(data.stores);
    if (data.updated) byId("steam-updated").textContent = `Updated ${formatDate(data.updated)}.`;
    fillFooterMeta(data);
    if (data.storesAsOf) byId("stores-as-of").textContent = `Counts as of ${formatDate(data.storesAsOf)}.`;

    currency.apply();

    // Remember every game shown now, so the next visit can mark the new ones.
    const allGroups = [...(data.dealTiers ?? []), ...(data.priceGroups ?? []), ...(data.historicalDeals ?? []), data.humble].filter(Boolean);
    seen.remember([
      ...allGroups.flatMap((group) => (group.games ?? []).map((game) => game.appid)),
      ...(data.epic?.games ?? []).map(tiles.epicKey),
    ]);
  }

  loadData().then((data) => {
    if (data) showData(data);
    else countdowns.setSteamSales([]);
  });
})();
