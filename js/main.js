/* dealium: main.js
   Loads the data and fills the page. Runs last. */

(() => {
  "use strict";
  const { byId, make, memory, formatDate, isDate, loadData, objectsIn, steamGroupsIn, isOver,
          countdowns, tiles, currency, seen, filters } = window.dealium;

  // The footer's "updated … ago" turns red when the data is older than this: two missed automatic
  // updates (every hour) plus some slack, which usually means the update is failing.
  const STALE_AFTER_HOURS = 3;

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

  // When the automatic update runs: every hour at 5 minutes past (00:05, 01:05, 02:05 … UTC).
  // Keep in step with the "crons" line in worker/wrangler.toml.
  const UPDATE_EVERY_HOURS = 1;
  /** "every hour", "every 3 hours". */
  const EVERY = UPDATE_EVERY_HOURS === 1 ? "every hour" : `every ${UPDATE_EVERY_HOURS} hours`;
  const UPDATE_MINUTE = 5;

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

  /** Footer line: "updated 20 minutes ago · updates every hour, next in ~40m · version 0.0.12". Keeps itself current. */
  function fillFooterMeta(data) {
    const parts = [];
    if (isDate(data.updated)) {
      const updated = make("span", "footer-updated");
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
      `Steam deals, Humble Choice, Epic free games and store counts refresh ${EVERY} ` +
      "(an update takes about 25 minutes). Countdowns and “ends in” tags run live.";
    const tickSchedule = () => {
      const next = nextUpdate();
      schedule.textContent = `Games update ${EVERY}, next update in ~${timeUntil(next)}`;
      schedule.dataset.next = next.toISOString();
    };
    tickSchedule();
    setInterval(tickSchedule, 60000);
    parts.push(schedule);
    // The version is in the bottom-left corner of the window (js/version.js).
    const line = byId("footer-meta");
    line.replaceChildren();
    parts.forEach((part, index) => {
      if (index > 0) line.appendChild(make("span", "", "\u00b7"));
      line.appendChild(part);
    });
  }

  /** Run one part of the page. If its data is broken, only that part stays empty; the rest still shows. */
  function draw(name, job) {
    try {
      job();
    } catch (error) {
      console.error(`dealium: could not show ${name}`, error);
    }
  }

  // A section with "shown" (the percent sections) holds a bigger pool of games, and each visit shows
  // that many of them at random: a new mix every visit, but fixed while the page is open, so changing
  // the filters doesn't reshuffle it. Each game gets its random place once, the first time it's needed.
  const visitPlace = new Map();
  const placeOf = (game) => {
    if (!visitPlace.has(game.appid)) visitPlace.set(game.appid, Math.random());
    return visitPlace.get(game.appid);
  };
  /** Of `games` (already filtered and in order), the ones this visit shows, still in that order. */
  function pick(group, games) {
    const shown = Number(group.shown);
    if (!Number.isInteger(shown) || shown <= 0 || games.length <= shown) return games;
    const chosen = new Set([...games].sort((a, b) => placeOf(a) - placeOf(b)).slice(0, shown));
    return games.filter((game) => chosen.has(game));
  }

  /** A Steam section as the Filter menu wants it: only matching games, in the chosen order. */
  function filtered(group) {
    const games = pick(group, filters.apply(group.games));
    const allOver = group.games?.length > 0 && group.games.every((game) => isOver(game));
    return {
      ...group,
      title: filters.describe(group.title),
      about: filters.describe(group.about),
      games,
      count: games.length,
      emptyNote: allOver ? "These deals have just ended. New ones are on their way."
        : group.games?.length ? "No games here match your filters." : null,
    };
  }

  // --- Section colours: a dot before each section's title, and the same colour on its jump link ---
  const SECTION_COLORS = {
    "90": "#ff5f5f",              // red
    "70": "#ff9b45",              // orange
    "50": "#ffd23f",              // yellow
    "under-5": "#4ade80",         // green
    "under-10": "#2dd4bf",        // teal
    "easy-100": "#a3e635",        // lime
    "biggest-ever": "#a78bfa",    // violet
    "first-discounts": "#f472b6", // pink
    humble: "#38bdf8",            // sky blue
    epic: "#e5e5e5",              // white
    stores: "#8a8a8a",            // grey
  };
  /** Gives `element` (and its title) the section's colour, as --section-color, and makes the title fold the section. */
  function paint(element, key) {
    const color = SECTION_COLORS[key];
    if (!element || !color) return;
    element.style.setProperty("--section-color", color);
    const title = element.matches(".section-title") ? element : element.querySelector(".section-title");
    if (!title) return;
    title.style.setProperty("--section-color", color);
    title.parentElement?.style.setProperty("--section-color", color);   // its tiles glow in it on hover
    title.classList.add("section-title--dot");
    makeFoldable(title, key);
  }

  // --- Folding: click a section's title to fold its games away; remembered in this browser ----------
  const STORED_FOLDED = "foldedSections";
  const folded = new Set((() => {
    try {
      const keys = JSON.parse(memory.get(STORED_FOLDED) ?? "[]");
      return Array.isArray(keys) ? keys.map(String) : [];
    } catch {
      return [];
    }
  })());

  /** The title's box (its section, or its column's lower half): everything after the title folds. */
  function setFolded(title, key, isFolded) {
    title.parentElement?.classList.toggle("section-folded", isFolded);
    title.setAttribute("aria-expanded", String(!isFolded));
    title.title = isFolded ? "Show this section" : "Fold this section away";
    if (isFolded) folded.add(key); else folded.delete(key);
    memory.set(STORED_FOLDED, JSON.stringify([...folded]));
  }

  function makeFoldable(title, key) {
    if (title.dataset.foldKey !== key) {
      title.dataset.foldKey = key;
      title.classList.add("section-title--toggle");
      title.setAttribute("role", "button");
      title.tabIndex = 0;
      const toggle = () => setFolded(title, key, title.getAttribute("aria-expanded") === "true");
      title.addEventListener("click", toggle);
      title.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
      });
    }
    setFolded(title, key, folded.has(key));
  }

  /** Opens a folded section (a jump link to it means you want to see it). */
  function unfold(element, key) {
    const title = element.matches(".section-title") ? element : element.querySelector(".section-title");
    if (title && folded.has(key)) setFolded(title, key, false);
  }

  // --- Jump links: a row of section names at the top that scroll to each section ------------
  // Buttons, not #links: the address's # holds the Filter menu's choices (filters.js).
  // The same links also come as a slim bar fixed at the top once the row has scrolled away, and the
  // link of the section on screen is lit in that section's colour.
  let jumpTargets = [];      // [{ key, element, buttons: [row button, bar button] }]
  const jumpBar = make("nav", "jump-bar");
  jumpBar.setAttribute("aria-label", "Sections");
  jumpBar.hidden = true;
  document.body.appendChild(jumpBar);

  function showJumpLinks(data) {
    const nav = byId("jump-links");
    if (!nav) return;
    const targets = [];
    const add = (label, element, key) => {
      paint(element, key);
      if (label && element && element.getClientRects().length) targets.push({ label, element, key, buttons: [] });
    };
    const tierLabel = (group) => (/^\d+$/.test(group.id ?? "") ? `${group.id}% off` : group.title);
    const [firstTier, ...otherTiers] = data.dealTiers ?? [];
    if (data.humble) add("Humble Choice", byId("humble-title"), "humble");
    if (firstTier) add(tierLabel(firstTier), byId("steam-title"), firstTier.id);
    for (const group of otherTiers) add(tierLabel(group), byId(`section-${group.id}`), group.id);
    for (const group of [...(data.priceGroups ?? []), ...(data.historicalDeals ?? [])]) add(group.title, byId(`section-${group.id}`), group.id);
    add("Free on Epic", byId("epic-free"), "epic");
    add("Stores", byId("stores"), "stores");

    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const makeButton = (target) => {
      const button = make("button", "jump-link", target.label);
      button.type = "button";
      if (SECTION_COLORS[target.key]) button.style.setProperty("--section-color", SECTION_COLORS[target.key]);
      button.addEventListener("click", () => {
        unfold(target.element, target.key);
        target.element.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
      });
      target.buttons.push(button);
      return button;
    };
    nav.replaceChildren(...targets.map(makeButton));
    jumpBar.replaceChildren(...targets.map(makeButton));
    nav.hidden = targets.length < 2;
    jumpTargets = nav.hidden ? [] : targets;
    updateJump();
  }

  /** Shows the bar once the row is out of sight, and lights the link of the section on screen. */
  function updateJump() {
    const nav = byId("jump-links");
    const showBar = Boolean(jumpTargets.length) && nav.getBoundingClientRect().bottom < 0;
    jumpBar.hidden = !showBar;

    // The section whose title is highest on screen but above 35% of the window (the first one wins a tie).
    const line = window.innerHeight * 0.35;
    let active = null;
    let activeTop = -Infinity;
    for (const target of jumpTargets) {
      const top = target.element.getBoundingClientRect().top;
      if (top <= line && top > activeTop) { active = target; activeTop = top; }
    }
    for (const target of jumpTargets) {
      for (const button of target.buttons) {
        button.classList.toggle("jump-link--active", target === active);
        if (target === active) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
      }
    }
    // Keep the lit link in view inside the bar (it scrolls sideways on narrow screens).
    const lit = active?.buttons[1];
    if (showBar && lit && (lit.offsetLeft < jumpBar.scrollLeft || lit.offsetLeft + lit.offsetWidth > jumpBar.scrollLeft + jumpBar.clientWidth)) {
      jumpBar.scrollLeft = lit.offsetLeft - (jumpBar.clientWidth - lit.offsetWidth) / 2;
    }
  }

  let jumpTicking = false;
  const queueJump = () => {
    if (!jumpTicking) { jumpTicking = true; requestAnimationFrame(() => { jumpTicking = false; updateJump(); }); }
  };
  window.addEventListener("scroll", queueJump, { passive: true });
  window.addEventListener("resize", queueJump);

  /** The first price section sits under the Steam countdown, the rest below both countdowns. */
  function showSteamSections(data) {
    const [firstTier, ...otherTiers] = data.dealTiers ?? [];
    if (firstTier) {
      const view = filtered(firstTier);
      tiles.fillGameGrid(byId("steam-games"), view.games, "steam", view.emptyNote);
      tiles.setSectionTitle(byId("steam-title"), view.title, view.count);
    }
    tiles.fillDealGroups([...otherTiers, ...(data.priceGroups ?? []), ...(data.historicalDeals ?? [])].map(filtered));
    showJumpLinks(data);
  }

  function showData(data) {
    // Only proper lists of games reach the page, so one malformed section cannot break the others.
    for (const key of ["dealTiers", "priceGroups", "historicalDeals"]) {
      data[key] = steamGroupsIn({ [key]: data[key] });
    }
    const steamGroups = steamGroupsIn(data);
    const humbleGames = objectsIn(data.humble?.games);
    const epicGames = objectsIn(data.epic?.games);

    draw("the countdowns", () => countdowns.setSteamSales(objectsIn(data.steamSales)));

    // The Steam sections follow the Filter menu: draw them now, and again whenever it changes.
    draw("the Steam deals", () => {
      filters.build(steamGroups.flatMap((group) => group.games));
      filters.onChange(() => {
        draw("the Steam deals", () => showSteamSections(data));
        currency.apply();
      });
      showSteamSections(data);
    });

    if (data.humble) {
      draw("Humble Choice", () => {
        tiles.fillGameGrid(byId("humble-games"), humbleGames, "humble");
        tiles.setSectionTitle(byId("humble-title"),
          data.humble.label ? `In ${data.humble.label} Humble Choice` : byId("humble-title").textContent, humbleGames.length);
        currency.setHumbleGames(humbleGames);
      });
      // Humble tiles show the wishlist hearts too (the Filter menu redraws the Steam sections itself).
      document.addEventListener("dealium:wishlist", () => draw("Humble Choice", () => {
        tiles.fillGameGrid(byId("humble-games"), humbleGames, "humble");
        currency.apply();
      }));
    }

    draw("the Epic free games", () => tiles.fillEpic(epicGames));
    draw("the stores", () => tiles.fillStores(objectsIn(data.stores)));
    draw("the dates", () => {
      if (isDate(data.updated)) byId("steam-updated").textContent = `Updated ${formatDate(data.updated)}.`;
      if (isDate(data.storesAsOf)) byId("stores-as-of").textContent = `Counts as of ${formatDate(data.storesAsOf)}.`;
    });
    draw("the footer", () => fillFooterMeta(data));
    draw("the jump links", () => showJumpLinks(data));   // again, now that Epic and the stores are in
    draw("the prices", () => currency.apply());

    // Remember every game shown now, so the next visit can mark the new ones. (Of a section with a
    // pool, the ones this visit shows: the others haven't been seen yet.)
    draw("the new-game dots", () => seen.remember([
      ...[...steamGroups.flatMap((group) => pick(group, group.games.filter((game) => !isOver(game)))), ...humbleGames].map((game) => game.appid),
      ...epicGames.map(tiles.epicKey),
    ]));
  }

  // --- Back keeps your place ------------------------------------------------------------------
  // The tiles are drawn only once the deals have loaded, too late for the browser's own scroll
  // memory. So the page remembers how far down it was when left, and goes back there after drawing,
  // when it is opened again with Back/Forward or reloaded.
  const SCROLL_KEY = "dealiumScroll";
  const here = () => location.pathname + location.search;
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  addEventListener("pagehide", () => {
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ page: here(), y: Math.round(scrollY) })); } catch { /* fine */ }
  });

  function restoreScroll() {
    const how = performance.getEntriesByType?.("navigation")?.[0]?.type;
    if (how !== "back_forward" && how !== "reload") return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? "null");
      if (saved?.page === here() && saved.y > 0) requestAnimationFrame(() => scrollTo(0, saved.y));
    } catch { /* fine */ }
  }

  // --- Offline -------------------------------------------------------------------------------
  /** "You're offline · deals as of 2 hours ago", at the bottom, while showing the copy sw.js kept. */
  function showOffline(data) {
    const note = make("div", "site-updating site-updating--offline");
    note.setAttribute("role", "status");
    const when = isDate(data.updated) ? ` · deals as of ${timeAgo(data.updated)}` : "";
    note.append(make("span", "site-updating-dot"), make("span", "site-updating-text", `You're offline${when}`));
    document.body.appendChild(note);
    addEventListener("online", () => note.remove(), { once: true });
  }

  loadData().then((data) => {
    if (data) {
      showData(data);
      if (window.dealium.dataSource === "offline") showOffline(data);
      restoreScroll();
    } else {
      countdowns.setSteamSales([]);
      // No deals at all: swap the grey placeholder tiles for a note.
      for (const grid of document.querySelectorAll(".game-grid")) {
        if (grid.querySelector(".game--skeleton")) {
          grid.replaceChildren(make("p", "grid-empty", "Couldn't load the deals. Check your connection and reload."));
        }
      }
    }
  });
})();
