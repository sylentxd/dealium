/* dealium: game.js
   The page for one game: game.html?app=990080. Everything dealium knows about that Steam game
   (price, lowest price ever, when the discount ends, reviews, achievements, Steam Deck), with links
   to Steam, its price history, and a search for it on the other stores.
   Opened from "All details" in the "⋯" menu on every Steam tile. */

(() => {
  "use strict";
  const {
    byId, make, makeLink, isDate, loadData, objectsIn, steamGroupsIn,
    steamAppUrl, QUICK_LINKS, SEARCH_SITES, searchUrl, tiles, currency,
  } = window.dealium;

  const HUMBLE_URL = "https://www.humblebundle.com/membership";
  const page = byId("game-page");

  /** The Steam app id in the address, or null when there is none (or it is not a number). */
  function appidFromAddress() {
    const value = new URLSearchParams(location.search).get("app") ?? "";
    return /^\d{1,10}$/.test(value) ? Number(value) : null;
  }

  /** "Discounted 90% or more on Steam, best rated first" -> "Discounted 90% or more on Steam". */
  const shortTitle = (title) => String(title ?? "").replace(/,\s*best rated first$/i, "");

  /**
   * Where the game is on the main page: { game, sections, humble }.
   * `sections` are the Steam sections it is listed in; `humble` is set when it is a Humble Choice game.
   */
  function findGame(data, appid) {
    const sections = [];
    let game = null;
    for (const group of steamGroupsIn(data)) {
      const found = group.games.find((item) => item.appid === appid);
      if (!found) continue;
      game ??= found;
      if (group.title) sections.push(shortTitle(group.title));
    }
    if (game) return { game, sections, humble: null };

    const humbleGame = objectsIn(data.humble?.games).find((item) => item.appid === appid);
    if (humbleGame) return { game: humbleGame, sections: [], humble: data.humble };
    return null;
  }

  /** A button-style link (new tab). */
  function makeButton(text, href, primary = false) {
    const link = makeLink(primary ? "game-page-button game-page-button--primary" : "game-page-button", href);
    link.textContent = text;
    return link;
  }

  /** "Copy link": copies this page's address, for sharing the deal. */
  function makeCopyButton() {
    const button = make("button", "game-page-button", "Copy link");
    button.type = "button";
    let timer = 0;
    button.addEventListener("click", async () => {
      let copied = false;
      try {
        await navigator.clipboard.writeText(location.href);
        copied = true;
      } catch { /* no clipboard access (old browser, or the page opened from a file) */ }
      button.textContent = copied ? "Copied!" : "Copy the address bar";
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = "Copy link"; }, 2000);
    });
    return button;
  }

  /** The cover picture: the stored one first, then Steam's usual addresses. */
  function makeCover(game) {
    const cover = make("div", "game-page-cover");
    const urls = tiles.coverImageUrls(game);
    if (urls.length) cover.appendChild(tiles.makeFallbackImage("game-page-art", urls));
    return cover;
  }

  /** "Steam", "Price history", "Player stats", "Linux and Deck reports", plus "Copy link". */
  function makeActions(appid, primary) {
    const actions = make("div", "game-page-actions");
    actions.appendChild(primary);
    for (const link of QUICK_LINKS) {
      const button = makeButton(link.label, link.url(appid));
      button.title = `${link.label} on ${link.site} (new tab)`;
      actions.appendChild(button);
    }
    actions.appendChild(makeCopyButton());
    return actions;
  }

  /** "Search other stores": the title on each store's own search page. */
  function makeStoreSearch(title) {
    const section = make("section", "game-page-stores");
    section.appendChild(make("h2", "section-title", "Search other stores"));
    section.appendChild(make("p", "section-about",
      "Steam keys are often cheaper elsewhere. isthereanydeal.com compares every store at once."));
    const list = make("div", "game-page-store-list");
    for (const site of SEARCH_SITES.filter((item) => item.id !== "steam")) {
      const link = makeLink("game-page-store", searchUrl(site, title));
      link.textContent = `${site.label} ↗`;
      list.appendChild(link);
    }
    section.appendChild(list);
    return section;
  }

  /** The deal itself: "-90%", the price (with the lowest price ever) and when it ends. */
  function makeDeal(game) {
    const deal = make("div", "game-page-deal");
    if (Number.isFinite(Number(game.discount))) deal.appendChild(make("span", "game-page-discount", `-${game.discount}%`));
    deal.appendChild(tiles.makeSteamPrice(game));
    const ends = tiles.makeEndsTag(game.endsAt);
    if (ends) {
      const when = make("span", "game-page-ends");
      when.append(ends, make("span", "game-page-ends-date", ends.title.replace(/^Discount ends /, "until ")));
      deal.appendChild(when);
    }
    return deal;
  }

  /** A Humble Choice game: which month's bundle, and its full price on Steam. */
  function makeHumbleDeal(game, humble) {
    const deal = make("div", "game-page-deal");
    deal.appendChild(make("span", "game-page-discount game-page-discount--humble",
      humble.label ? `${humble.label} Humble Choice` : "Humble Choice"));
    if (game.fullUsd != null || game.fullEur != null) {
      const price = tiles.makeSteamPrice({ usd: game.fullUsd, eur: game.fullEur });
      price.title = "Full price on Steam";
      price.appendChild(make("span", "steam-price-note", "full price on Steam"));
      deal.appendChild(price);
    }
    return deal;
  }

  /** The tab title: "90% off Hades", "Hades in December 2026 Humble Choice", or just the name. */
  function pageTitle(title, game, humble) {
    if (humble) return humble.label ? `${title} in ${humble.label} Humble Choice` : `${title} in Humble Choice`;
    return game.discount != null && Number.isFinite(Number(game.discount)) ? `${game.discount}% off ${title}` : title;
  }

  function showGame(appid, { game, sections, humble }) {
    const title = String(game.title ?? `Steam app ${appid}`);
    document.title = `${pageTitle(title, game, humble)} | dealium`;
    document.querySelector('meta[name="description"]')
      ?.setAttribute("content", `${title} on dealium: price, lowest price ever, reviews, and where else to buy it.`);

    const info = make("div", "game-page-info");
    info.appendChild(make("h1", "game-page-title", title));
    const genre = [game.genre, game.note].filter(Boolean).join(" · ");
    if (genre) info.appendChild(make("p", "game-page-genre", genre));
    info.appendChild(humble ? makeHumbleDeal(game, humble) : makeDeal(game));

    const facts = tiles.makeFactsLine(game);
    if (facts) {
      facts.classList.add("game-page-facts");
      info.appendChild(facts);
    }
    if (sections.length) {
      info.appendChild(make("p", "game-page-sections", `On dealium in: ${sections.join(" · ")}`));
    }

    const primary = humble
      ? makeButton("Get it in Humble Choice", HUMBLE_URL, true)
      : makeButton("View on Steam", steamAppUrl(appid), true);
    info.appendChild(makeActions(appid, primary));

    const hero = make("article", "game-page-hero");
    hero.append(makeCover(game), info);
    page.replaceChildren(hero, makeStoreSearch(title));
    currency.apply();
  }

  /** A Steam game that is not on dealium right now (its sale ended, or it dropped out of a section). */
  function showMissing(appid) {
    document.title = "Not on sale | dealium";
    const info = make("div", "game-page-info");
    info.appendChild(make("h1", "game-page-title", "Not in dealium's deals right now"));
    info.appendChild(make("p", "game-page-genre",
      "Its discount may have ended, or other deals took its place. Steam and its price history still have it."));
    info.appendChild(makeActions(appid, makeButton("View on Steam", steamAppUrl(appid), true)));

    const hero = make("article", "game-page-hero");
    hero.append(makeCover({ appid }), info);
    page.replaceChildren(hero);
  }

  /** A broken link, or no data at all. */
  function showProblem(heading, text) {
    document.title = "something isn't quite right | dealium";
    const box = make("div", "game-page-info game-page-info--alone");
    box.append(make("h1", "game-page-title", heading), make("p", "game-page-genre", text));
    const back = make("a", "game-page-button game-page-button--primary", "See all deals");
    back.href = "./";
    const actions = make("div", "game-page-actions");
    actions.appendChild(back);
    box.appendChild(actions);
    page.replaceChildren(box);
  }

  const appid = appidFromAddress();
  if (appid === null) {
    showProblem("No game in this link", "The link is missing the game's Steam app id (game.html?app=…).");
    return;
  }

  loadData().then((data) => {
    if (!data) {
      showProblem("The deals could not be loaded", "Try again in a moment.");
      return;
    }
    const found = findGame(data, appid);
    if (found) showGame(appid, found);
    else showMissing(appid);
  });
})();
