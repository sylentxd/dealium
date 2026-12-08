/* dealium: tiles.js
   Builds the game tiles (Steam, Humble and Epic), the extra deal sections and the store tiles. */

(() => {
  "use strict";
  const { byId, make, makeLink, isDate, seen, steamAppUrl, gamePageUrl, QUICK_LINKS } = window.dealium;

  const HUMBLE_URL = "https://www.humblebundle.com/membership";

  /**
   * Cover image addresses, tried in order until one loads.
   * game.image (one address or a list) comes first: what the updater checked, or what you set by hand.
   * The rest are Steam's usual image locations. Brand-new Steam games often have no picture there,
   * only at an address with a code in it, which is why the updater stores the exact address.
   */
  function coverImageUrls(game) {
    const urls = [].concat(game.image ?? []);
    if (game.appid) {
      const appid = encodeURIComponent(game.appid);
      const modern = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/`;
      urls.push(
        `${modern}header.jpg`,
        `${modern}capsule_616x353.jpg`,
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
        `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`,
      );
    }
    return urls.filter((url) => typeof url === "string" && url);
  }

  /** Cover image behind the tile. Tries each address, then gives up quietly (the tile stays dark). */
  function addCoverImage(tile, game) {
    const urls = coverImageUrls(game);
    if (urls.length) tile.appendChild(makeFallbackImage("game-art", urls));
  }

  /**
   * Price on a Steam tile, with the lowest price on record under it when known
   * ("lowest ever", or "lowest was €3.99"). The text of both is filled in by currency.js.
   */
  function makeSteamPrice(game) {
    const box = make("span", "steam-price-box");
    const price = make("span", "steam-price");
    price.dataset.usd = game.usd ?? "";
    price.dataset.eur = game.eur ?? "";
    box.appendChild(price);

    if (game.low && (game.low.usd != null || game.low.eur != null)) {
      const low = make("span", "steam-low");
      low.dataset.usd = game.usd ?? "";
      low.dataset.eur = game.eur ?? "";
      low.dataset.lowUsd = game.low.usd ?? "";
      low.dataset.lowEur = game.low.eur ?? "";
      box.appendChild(low);
    }
    return box;
  }

  /**
   * Steam review score as five stars (94% positive = 4.7 stars, partly filled), the percent
   * and the number of reviews. The tooltip gives Steam's own wording, e.g. "Very Positive".
   */
  function makeReviewStars(review) {
    const box = make("span", "review");
    const percent = Math.min(100, Math.max(0, Number(review.percent)));
    const count = Number(review.count);
    const hasCount = Number.isFinite(count) && count > 0;
    box.title = hasCount
      ? `${review.label}: ${percent}% of ${count.toLocaleString("en-US")} Steam reviews are positive`
      : `${review.label}: ${percent}% of Steam reviews are positive`;

    const stars = make("span", "review-stars");
    stars.setAttribute("aria-hidden", "true");
    stars.style.setProperty("--fill", `${percent}%`);
    stars.append(make("span", "review-stars-empty", "★★★★★"),
                 make("span", "review-stars-full", "★★★★★"));

    box.append(stars, make("span", "review-percent", `${percent}%`));
    if (hasCount) box.appendChild(make("span", "review-count", `(${compactCount(count)})`));
    box.appendChild(make("span", "sr-only", box.title));
    return box;
  }

  // Small line icons (fixed markup, no game data inside).
  const TROPHY_ICON =
    '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">' +
    '<path d="M4.5 2.5h7v3.5a3.5 3.5 0 0 1-7 0z"/><path d="M4.5 3.5H2.5v1a2 2 0 0 0 2 2M11.5 3.5h2v1a2 2 0 0 1-2 2"/>' +
    '<path d="M8 9.5v3M5.5 13.5h5"/></svg>';
  const DECK_ICON =
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="7" fill="currentColor"/>' +
    '<path d="M4.8 8.2l2.1 2.1 4.3-4.5" fill="none" stroke="#000" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /** A small icon with text beside it, a tooltip, and the same text for screen readers. */
  function makeIconFact(className, iconSvg, text, label) {
    const fact = make("span", className);
    fact.title = label;
    const icon = make("span", "fact-icon");
    icon.innerHTML = iconSvg;
    fact.appendChild(icon);
    if (text) fact.appendChild(make("span", "", text));
    fact.appendChild(make("span", "sr-only", label));
    return fact;
  }

  /**
   * The line under the title: review stars, achievement count and the Steam Deck Verified icon.
   * Each part only appears when the data has it; no line at all when there is nothing to show.
   */
  function makeFactsLine(game) {
    const parts = [];
    if (game.review?.percent != null && Number.isFinite(Number(game.review.percent))) parts.push(makeReviewStars(game.review));
    if (game.achievements > 0) {
      parts.push(makeIconFact("game-achievements", TROPHY_ICON, String(game.achievements),
        `${game.achievements} Steam achievements`));
    }
    // "Easy 100%" games: how many players have the rarest achievement (at most that many have them all).
    if (Number.isFinite(game.rarest)) {
      const rarest = `${Math.round(game.rarest)}%`;
      const fact = make("span", "game-rarest", `rarest ${rarest}`);
      fact.title = `The rarest achievement is held by ${rarest} of players: an easy 100%`;
      parts.push(fact);
    }
    if (game.deckVerified) {
      parts.push(makeIconFact("game-deck", DECK_ICON, "", "Steam Deck Verified"));
    }
    if (parts.length === 0) return null;

    const line = make("span", "game-review");
    line.append(...parts);
    return line;
  }

  /** 4027 -> "4K", 125300 -> "125K", 1500000 -> "1.5M". */
  function compactCount(n) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
  }

  /** "Thu, 10 Dec, 17:00" in the visitor's own format (only called with dates checked by isDate). */
  const formatMoment = (value) => new Date(value).toLocaleString(undefined, {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });

  /**
   * Small "ends in 2d" tag next to the discount. Its text is kept current by updateEndsTags().
   * Epic tiles also use it as "free in 2d" (label), without the red last-day warning (warnSoon).
   * Returns null when `endsAt` is not a date.
   */
  function makeEndsTag(endsAt, { label = "ends in", tooltip = "Discount ends", warnSoon = true } = {}) {
    if (!isDate(endsAt)) return null;
    const tag = make("span", "game-ends");
    tag.dataset.ends = endsAt;
    tag.dataset.label = label;
    if (warnSoon) tag.dataset.warnSoon = "";
    tag.title = `${tooltip} ${formatMoment(endsAt)}`;
    updateEndsTag(tag);
    return tag;
  }

  /** "ends in 3d", "ends in 5h", "ends in 40m"; hidden once the time is up. Last day is highlighted. */
  function updateEndsTag(tag) {
    const left = Date.parse(tag.dataset.ends) - Date.now();
    tag.hidden = !(left > 0);
    if (tag.hidden) return;
    const minutes = Math.floor(left / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const label = tag.dataset.label ?? "ends in";
    tag.textContent = `${label} ${days >= 1 ? `${days}d` : hours >= 1 ? `${hours}h` : `${Math.max(minutes, 1)}m`}`;
    tag.classList.toggle("game-ends--soon", "warnSoon" in tag.dataset && hours < 24);
  }

  function updateEndsTags() {
    for (const tag of document.querySelectorAll(".game-ends")) updateEndsTag(tag);
  }
  setInterval(updateEndsTags, 60000);

  function makeBattlenetBadge() {
    const badge = make("span", "humble-badge");
    const logo = make("img");
    logo.src = "assets/battlenet.png";
    logo.alt = "Battle.net key";
    logo.title = "Battle.net key";
    badge.appendChild(logo);
    return badge;
  }

  /**
   * One game tile.
   *   Steam:  "-90%" and the price on top; title and genre underneath.
   *   Humble: "01" (and a Battle.net badge) on top; title and genre underneath.
   */
  function createGameTile(game, kind, index) {
    const tile = makeLink("game", game.appid ? steamAppUrl(game.appid) : HUMBLE_URL);
    addCoverImage(tile, game);

    const top = make("span", "game-top");
    const info = make("span", "game-info");
    info.appendChild(make("span", "game-title", game.title));

    if (kind === "steam") {
      const left = make("span", "game-top-left");
      left.appendChild(make("span", "game-tag", `-${game.discount}%`));
      const ends = makeEndsTag(game.endsAt);
      if (ends) left.appendChild(ends);
      top.append(left, makeSteamPrice(game));
      const genreLine = [game.genre, game.note].filter(Boolean).join(" \u00b7 ");
      if (genreLine) info.appendChild(make("span", "steam-genre", genreLine));
    } else {
      top.appendChild(make("span", "game-tag", String(index + 1).padStart(2, "0")));
      if (game.battlenetKey) top.appendChild(makeBattlenetBadge());
      if (game.genre) info.appendChild(make("span", "humble-genre", game.genre));
    }
    const facts = makeFactsLine(game);
    if (facts) info.appendChild(facts);

    tile.append(top, info);
    addNewDot(tile, game.appid);
    markWishlisted(tile, game);
    if (kind === "steam" && game.appid) return withQuickLinks(tile, game);
    if (game.title) {
      // A Humble tile: only the "▶" (gameplay on YouTube), in the bottom right corner.
      const wrap = make("div", "game-wrap game-wrap--humble");
      wrap.append(tile, makePlayButton(game));
      return wrap;
    }
    return tile;
  }

  // --- Details button and quick links: the "ⓘ" and "⋯" in the corner of a Steam tile ---------
  // The tile is a link itself and a link cannot hold other links, so both sit next to it in a wrapper,
  // laid over the tile's bottom right corner. "ⓘ" opens dealium's own page for the game; "⋯" lists
  // the game on other sites.
  const MORE_ICON =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor">' +
    '<circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>';

  const INFO_ICON =
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">' +
    '<circle cx="8" cy="8" r="6.3"/><path d="M8 7.2v4" stroke-linecap="round"/>' +
    '<circle cx="8" cy="4.9" r="0.85" fill="currentColor" stroke="none"/></svg>';

  const PLAY_ICON =
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4">' +
    '<rect x="1.6" y="3.2" width="12.8" height="9.6" rx="2.6"/>' +
    '<path d="M6.6 5.9v4.2l3.6-2.1z" fill="currentColor" stroke="none"/></svg>';

  /** "▶": a YouTube search for the game's gameplay, in a new tab. */
  function makePlayButton(game) {
    const query = `${game.title} gameplay`;
    const play = makeLink("game-play-button", `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`);
    play.innerHTML = PLAY_ICON;
    play.title = "Gameplay on YouTube";
    play.appendChild(make("span", "sr-only", `${game.title} gameplay on YouTube`));
    return play;
  }

  function withQuickLinks(tile, game) {
    const wrap = make("div", "game-wrap");

    const info = make("a", "game-details-button");
    info.href = gamePageUrl(game.appid);
    info.innerHTML = INFO_ICON;
    info.title = "Details";
    info.appendChild(make("span", "sr-only", `Details about ${game.title}`));

    const menu = make("details", "game-more");
    const button = make("summary", "game-more-button");
    button.innerHTML = MORE_ICON;
    button.title = "More about this game";
    button.appendChild(make("span", "sr-only", `More about ${game.title}`));

    const list = make("span", "game-more-menu");
    list.appendChild(makeCopyItem(tile, game, menu));
    for (const link of QUICK_LINKS) {
      const item = makeLink("game-more-item", link.url(game.appid));
      item.append(make("span", "game-more-label", link.label), make("span", "game-more-site", link.site));
      item.addEventListener("click", () => { menu.open = false; });
      list.appendChild(item);
    }
    list.appendChild(makeHideItem(game, menu));
    menu.append(button, list);

    // One menu open at a time.
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      for (const other of document.querySelectorAll(".game-more[open]")) if (other !== menu) other.open = false;
    });

    wrap.append(tile, makePlayButton(game), info, menu);
    return wrap;
  }

  /** Put text on the clipboard; true when it worked. */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Older browsers, or no permission: the old way, through a hidden text box.
      const box = make("textarea");
      box.value = text;
      box.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.appendChild(box);
      box.select();
      const done = document.execCommand?.("copy") ?? false;
      box.remove();
      return done;
    }
  }

  /**
   * "Copy deal" in the ⋯ menu: puts "Hollow Knight: €1.49 (-90%) on Steam https://store…" on the
   * clipboard. The price is read from the tile when clicked, so it follows the € / $ switch.
   */
  function makeCopyItem(tile, game, menu) {
    const item = make("button", "game-more-item game-more-action");
    item.type = "button";
    const label = make("span", "game-more-label", "Copy deal");
    item.append(label, make("span", "game-more-site", "to clipboard"));
    item.addEventListener("click", async (event) => {
      event.preventDefault();
      const price = tile.querySelector(".steam-price")?.textContent.trim();
      const text = `${game.title}: ${price ? `${price} ` : ""}(-${game.discount}%) on Steam ${steamAppUrl(game.appid)}`;
      label.textContent = (await copyText(text)) ? "Copied!" : "Couldn't copy";
      setTimeout(() => {
        label.textContent = "Copy deal";
        menu.open = false;
      }, 1200);
    });
    return item;
  }

  /** "Not interested" in the ⋯ menu: hides the game from every Steam section (filters.js). */
  function makeHideItem(game, menu) {
    const item = make("button", "game-more-item game-more-action game-more-hide");
    item.type = "button";
    item.append(make("span", "game-more-label", "Not interested"), make("span", "game-more-site", "hide it"));
    item.addEventListener("click", (event) => {
      event.preventDefault();
      menu.open = false;
      window.dealium.filters?.hide(game.appid, game.title);
    });
    return item;
  }

  /** A section title with its number of games after it, muted: "Under €5  16". */
  function setSectionTitle(element, text, count) {
    element.replaceChildren(text ?? "");
    if (Number.isInteger(count)) element.appendChild(make("span", "section-count", String(count)));
  }

  // Close the open menu on a click outside it, or with Escape.
  document.addEventListener("click", (event) => {
    for (const menu of document.querySelectorAll(".game-more[open]")) {
      if (!menu.contains(event.target)) menu.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of document.querySelectorAll(".game-more[open]")) {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });

  /** The green "new since your last visit" dot, when the game was not on the page last time. */
  function addNewDot(tile, key) {
    if (!seen.isNew(key)) return;
    const dot = make("span", "game-new");
    dot.title = "New since your last visit";
    dot.appendChild(make("span", "sr-only", "New since your last visit"));
    tile.appendChild(dot);
  }

  /** A gold outline and a heart before the title when the game is on the visitor's Steam wishlist. */
  function markWishlisted(tile, game) {
    if (!game.appid || !window.dealium.wishlist?.has(game.appid)) return;
    tile.classList.add("game--wishlisted");
    const heart = make("span", "game-wish", "♥");
    heart.title = "On your Steam wishlist";
    heart.setAttribute("aria-label", "On your Steam wishlist");
    tile.querySelector(".game-title")?.prepend(heart);
  }

  /** Fill a grid with tiles. With no games and an `emptyNote`, the grid shows that note instead. */
  function fillGameGrid(container, games, kind, emptyNote) {
    stopFitting(container);
    container.replaceChildren(...(games ?? []).map((game, index) => createGameTile(game, kind, index)));
    if (!games?.length && emptyNote) container.appendChild(make("p", "grid-empty", emptyNote));
    startFitting(container);
  }

  // --- Long titles: shrink the text instead of growing the tile ---------------------------
  const MIN_TITLE_PX = 11;

  /** Make one title fit on one line: back to the normal size, then smaller until it fits. */
  function fitTitle(title) {
    title.style.fontSize = "";
    if (title.clientWidth === 0 || title.scrollWidth <= title.clientWidth) return;
    let size = parseFloat(getComputedStyle(title).fontSize);
    size = Math.max(MIN_TITLE_PX, Math.floor(size * (title.clientWidth / title.scrollWidth) * 2) / 2);
    title.style.fontSize = `${size}px`;
    while (title.scrollWidth > title.clientWidth && size > MIN_TITLE_PX) {   // fine-tune (rounding, kerning)
      size -= 0.5;
      title.style.fontSize = `${size}px`;
    }
  }

  // Re-fit whenever a title's width changes (window resize, layout changes).
  // Changing the font size does not change the title's width, so this never loops. The fitting waits
  // for the next frame: resizing inside the observer's own callback makes browsers log a warning.
  const titleWatcher = "ResizeObserver" in window
    ? new ResizeObserver((entries) => requestAnimationFrame(() => {
        for (const entry of entries) if (entry.target.isConnected) fitTitle(entry.target);
      }))
    : null;

  /** Watch the titles in `container`; stop watching them before its tiles are thrown away. */
  function startFitting(container) {
    for (const title of container.querySelectorAll(".game-title")) titleWatcher?.observe(title);
  }
  function stopFitting(container) {
    for (const title of container.querySelectorAll(".game-title")) titleWatcher?.unobserve(title);
  }

  // The web font changes text widths once it has loaded: fit everything again then.
  document.fonts?.ready.then(() => document.querySelectorAll(".game-title").forEach(fitTitle));

  /** The extra sections under the countdowns: 70%, 50%, biggest discount ever, first discounts. */
  function fillDealGroups(groups) {
    const sections = [];
    for (const group of groups) {
      if (!group.games?.length && !group.emptyNote) continue;

      const section = make("div", "deal-group");
      if (group.id) section.id = `section-${group.id}`;   // for the jump links at the top (main.js)
      const title = make("p", "section-title");
      setSectionTitle(title, group.title, group.count);
      section.appendChild(title);
      if (group.about) section.appendChild(make("p", "section-about", group.about));

      const grid = make("div", "game-grid");
      fillGameGrid(grid, group.games, "steam", group.emptyNote);
      section.appendChild(grid);
      sections.push(section);
    }
    const container = byId("deal-groups");
    stopFitting(container);
    container.replaceChildren(...sections);
  }

  // --- Free games on the Epic Games Store --------------------------------------------------
  const EPIC_FREE_PAGE = "https://store.epicgames.com/en-US/free-games";

  /** The key an Epic game has in the "new since your last visit" list (Steam games use their app id). */
  const epicKey = (game) => `epic:${game.id}`;

  /**
   * "free" (claim it now), "next" (announced, not free yet) or "over". Worked out from the dates, live.
   * A game without proper dates counts as "over", so every game on the page has both.
   */
  function epicState(game, now = Date.now()) {
    if (!isDate(game.freeFrom) || !(Date.parse(game.freeUntil) > now)) return "over";
    return Date.parse(game.freeFrom) > now ? "next" : "free";
  }

  /** "Thu, 10 Dec" in the visitor's own format. */
  const formatDay = (value) =>
    new Date(value).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

  /**
   * One Epic tile.
   *   Free now:  "Free", "ends in 5d" and the normal price crossed out on top; title and dates underneath.
   *   Next:      "Next" and "free in 6d" on top; title and dates underneath.
   */
  function createEpicTile(game, state) {
    const tile = makeLink("game game--epic", game.url || EPIC_FREE_PAGE);
    addCoverImage(tile, game);

    const top = make("span", "game-top");
    const left = make("span", "game-top-left");
    if (state === "free") {
      left.append(make("span", "game-tag", "Free"), makeEndsTag(game.freeUntil, { tooltip: "Free until" }));
    } else {
      left.append(make("span", "game-tag", "Next"),
                  makeEndsTag(game.freeFrom, { label: "free in", tooltip: "Free from", warnSoon: false }));
    }
    top.appendChild(left);

    // Epic's normal price, crossed out. Only when Epic gave both prices, so the € / $ switch always has one.
    if (game.usd != null && game.eur != null) {
      const price = makeSteamPrice(game);
      price.classList.add("epic-normal-price");
      price.dataset.tooltip = "Normal price on Epic";
      top.appendChild(price);
    }

    const info = make("span", "game-info");
    info.appendChild(make("span", "game-title", game.title));
    info.appendChild(make("span", "epic-when", state === "free"
      ? `Free to keep until ${formatDay(game.freeUntil)}`
      : `Free from ${formatDay(game.freeFrom)} to ${formatDay(game.freeUntil)}`));

    tile.append(top, info);
    addNewDot(tile, epicKey(game));
    return tile;
  }

  let epicGames = [];
  let epicShown = "";   // which games and states are on the page, so it redraws only when that changes

  /** Draw the Epic section: free games first, then the next ones. Hidden when there is nothing to show. */
  function renderEpic() {
    const now = Date.now();
    const visible = epicGames
      .map((game) => ({ game, state: epicState(game, now) }))
      .filter(({ state }) => state !== "over")
      .sort((a, b) => (a.state === "free" ? 0 : 1) - (b.state === "free" ? 0 : 1) ||
                      Date.parse(a.game.freeFrom) - Date.parse(b.game.freeFrom));

    const shown = visible.map(({ game, state }) => `${game.id}:${state}`).join();
    if (shown === epicShown) return;
    epicShown = shown;

    byId("epic-free").hidden = visible.length === 0;
    const grid = byId("epic-games");
    stopFitting(grid);
    grid.replaceChildren(...visible.map(({ game, state }) => createEpicTile(game, state)));
    startFitting(grid);
    window.dealium.currency?.apply();
  }

  /** The Epic games from data.json. The page moves them from "Next" to "Free", and off, by itself. */
  function fillEpic(games) {
    epicGames = games ?? [];
    renderEpic();
  }
  setInterval(renderEpic, 60000);

  /**
   * Logo addresses for a store, tried in order until one loads:
   * your own file (store.logo, e.g. "assets/steam.png"), then the store's own website icon.
   */
  function storeLogoUrls(store) {
    let domain = "";
    try { domain = new URL(store.url).hostname.replace(/^www\./, ""); } catch { /* bad url: no icon */ }
    return [
      store.logo,
      domain && `https://www.google.com/s2/favicons?domain=${domain}&sz=128`,
      domain && `https://icons.duckduckgo.com/ip3/${domain}.ico`,
      domain && `https://${domain}/favicon.ico`,
    ].filter(Boolean);
  }

  /** An <img> that tries each address in turn and removes itself if none load. */
  function makeFallbackImage(className, urls) {
    const image = make("img", className);
    image.alt = "";
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    let attempt = 0;
    image.onerror = () => {
      attempt += 1;
      if (attempt < urls.length) image.src = urls[attempt];
      else image.remove();
    };
    image.src = urls[0];
    return image;
  }

  /**
   * One store tile: small logo + name on top, deal count underneath,
   * and a large faded copy of the logo in the corner that lights up on hover (like the game covers).
   */
  function createStoreTile(store) {
    const tile = makeLink("store", store.url);
    const urls = storeLogoUrls(store);

    if (urls.length) tile.appendChild(makeFallbackImage("store-watermark", urls));

    const head = make("span", "store-head");
    if (urls.length) head.appendChild(makeFallbackImage("store-logo", urls));
    head.appendChild(make("span", "store-name", store.name));

    tile.appendChild(head);
    const deals = Number(store.count);
    if (store.count != null && Number.isFinite(deals)) {
      const count = make("span", "store-count", deals.toLocaleString("en-US"));
      count.appendChild(make("small", "", "deals"));
      tile.appendChild(count);
    }
    return tile;
  }

  function fillStores(stores) {
    byId("store-grid").replaceChildren(...(stores ?? []).map(createStoreTile));
  }

  window.dealium.tiles = {
    setSectionTitle,
    fillGameGrid, fillDealGroups, fillStores, fillEpic, epicKey,
    // Also used by the game page:
    coverImageUrls, makeFallbackImage, makeSteamPrice, makeFactsLine, makeEndsTag,
  };
})();
