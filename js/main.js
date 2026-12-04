/* dealium: main.js
   Loads the data and fills the page. Runs last. */

(() => {
  "use strict";
  const { byId, make, makeLink, formatDate, countdowns, tiles, currency, seen, filters } = window.dealium;

  // The footer's "updated … ago" turns red when the data is older than this: two missed automatic
  // updates (every 6 hours) plus some slack, which usually means the update is failing.
  const STALE_AFTER_HOURS = 13;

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

  // When the automatic update runs: every 6 hours at 17 minutes past (00:17, 06:17, 12:17, 18:17 UTC).
  // Keep in step with the "cron" line in .github/workflows/update-and-deploy.yml.
  const UPDATE_EVERY_HOURS = 6;
  const UPDATE_MINUTE = 17;

  /** The next scheduled update after now. */
  function nextUpdate(now = Date.now()) {
    const run = new Date(now);
    run.setUTCMinutes(UPDATE_MINUTE, 0, 0);
    run.setUTCHours(Math.floor(run.getUTCHours() / UPDATE_EVERY_HOURS) * UPDATE_EVERY_HOURS);
    while (run.getTime() <= now) run.setUTCHours(run.getUTCHours() + UPDATE_EVERY_HOURS);
    return run;
  }

  /** "2h 40m", "35m". */
  function timeUntil(date) {
    const minutes = Math.max(1, Math.ceil((date.getTime() - Date.now()) / 60000));
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  }

  /** Footer line: "updated 2 hours ago · updates every 6h, next in ~2h 40m · version 0.0.12". Keeps itself current. */
  function fillFooterMeta(data) {
    const parts = [];
    if (data.updated) {
      const updated = make("span", "footer-updated");
      updated.title = `Data last updated ${new Date(data.updated).toLocaleString()}`;
      const tick = () => {
        updated.textContent = `updated ${timeAgo(data.updated)}`;
        const stale = Date.now() - Date.parse(data.updated) > STALE_AFTER_HOURS * 3600000;
        updated.classList.toggle("footer-updated--stale", stale);
        updated.title = (stale
          ? `No new data for over ${STALE_AFTER_HOURS} hours: prices may be out of date. Last updated `
          : "Data last updated ") + new Date(data.updated).toLocaleString();
      };
      tick();
      setInterval(tick, 60000);
      parts.push(updated);
    }

    const schedule = make("span", "footer-schedule");
    schedule.title =
      `Steam deals, Humble Choice, Epic free games and store counts refresh every ${UPDATE_EVERY_HOURS} hours ` +
      "(GitHub can start a few minutes late). Countdowns and “ends in” tags run live.";
    const tickSchedule = () => {
      const next = nextUpdate();
      schedule.textContent = `Games update every ${UPDATE_EVERY_HOURS}h, next update in ~${timeUntil(next)}`;
      schedule.dataset.next = next.toISOString();
    };
    tickSchedule();
    setInterval(tickSchedule, 60000);
    parts.push(schedule);

    if (data.version?.name) {
      const version = makeLink("footer-version", data.version.url);
      version.textContent = `version ${data.version.name}`;
      if (data.version.date) version.title = `Latest commit on GitHub, from ${formatDate(data.version.date)}`;
      parts.push(version);
    } else {
      // Not deployed by the GitHub workflow (e.g. opened from your computer), or the lookup failed.
      const unknown = make("span", "footer-version", "version unknown");
      unknown.title = "The version is filled in when GitHub deploys the site";
      parts.push(unknown);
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

  /** A Steam section as the Filter menu wants it: only matching games, in the chosen order. */
  function filtered(group) {
    return {
      ...group,
      title: filters.describe(group.title),
      about: filters.describe(group.about),
      games: filters.apply(group.games),
      emptyNote: group.games?.length ? "No games here match your filters." : null,
    };
  }

  /** The first price section sits under the Steam countdown, the rest below both countdowns. */
  function showSteamSections(data) {
    const [firstTier, ...otherTiers] = data.dealTiers ?? [];
    if (firstTier) {
      const view = filtered(firstTier);
      tiles.fillGameGrid(byId("steam-games"), view.games, "steam", view.emptyNote);
      byId("steam-title").textContent = view.title;
    }
    tiles.fillDealGroups([...otherTiers, ...(data.priceGroups ?? []), ...(data.historicalDeals ?? [])].map(filtered));
  }

  function showData(data) {
    countdowns.setSteamSales(data.steamSales);

    // The Steam sections follow the Filter menu: draw them now, and again whenever it changes.
    const allSteamGames = [...(data.dealTiers ?? []), ...(data.priceGroups ?? []), ...(data.historicalDeals ?? [])]
      .flatMap((group) => group.games ?? []);
    filters.build(allSteamGames);
    filters.onChange(() => {
      showSteamSections(data);
      currency.apply();
    });
    showSteamSections(data);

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
