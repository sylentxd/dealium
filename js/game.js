/* dealium: game.js
   The page for one game: game.html?app=990080. Everything dealium knows about that Steam game
   (price, lowest price ever, when the discount ends, reviews, achievements, Steam Deck), with links
   to Steam, its price history, and a search for it on the other stores. Under that, more from Steam
   itself through the wishlist helper (worker/wishlist.js): all its tags, the description, developer
   and publisher, release date, platforms, age rating, features, languages and screenshots. And a
   "Gameplay" section: up to 3 YouTube videos (played right on the page), and a YouTube search.
   Opened from the "Details" button (and "All details" in the "⋯" menu) on every Steam tile. */

(() => {
  "use strict";
  const {
    byId, make, makeLink, isDate, loadData, objectsIn, steamGroupsIn,
    steamAppUrl, QUICK_LINKS, SEARCH_SITES, searchUrl, tiles, currency, wishlist,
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

  // --- More from Steam (through the wishlist helper) --------------------------------------------

  const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

  /** A row of small labels ("Open World", "RPG", …). */
  function makeChips(names, className = "") {
    const list = make("ul", `game-page-chips ${className}`.trim());
    for (const name of names) list.appendChild(make("li", "game-page-chip", name));
    return list;
  }

  /** One "label: value" pair of the details list (skipped when there is no value). */
  function addDetail(list, label, value) {
    if (!value || (Array.isArray(value) && !value.length)) return;
    list.append(make("dt", "", label), make("dd", "", Array.isArray(value) ? value.join(", ") : value));
  }

  function block(title, ...children) {
    const part = make("section", "game-page-block");
    part.appendChild(make("h2", "section-title", title));
    part.append(...children);
    return part;
  }

  // --- Gameplay: YouTube videos ------------------------------------------------------------------
  // The helper finds up to 3 videos (worker/wishlist.js, /videos). Each shows as its thumbnail
  // first; YouTube's player (youtube-nocookie.com) loads only when it is clicked. Without the
  // helper, or when it finds nothing, only the "More gameplay on YouTube" link is there.

  const youtubeSearchUrl = (title) =>
    `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} gameplay`)}`;

  /** A video as a thumbnail with a play mark; clicking it swaps in YouTube's player, playing. */
  function makeVideo(video) {
    const box = make("figure", "game-page-video");
    const start = make("button", "game-page-video-start");
    start.type = "button";
    start.title = `Play: ${video.title}`;
    const thumb = make("img");
    thumb.src = `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;
    thumb.alt = "";
    thumb.loading = "lazy";
    start.append(thumb, make("span", "game-page-video-play"));
    if (video.length) start.appendChild(make("span", "game-page-video-length", video.length));
    start.appendChild(make("span", "sr-only", `Play ${video.title}`));
    start.addEventListener("click", () => {
      const player = make("iframe", "game-page-video-player");
      player.src = `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`;
      player.title = video.title;
      player.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      player.allowFullscreen = true;
      start.replaceWith(player);
    });

    const caption = make("figcaption", "game-page-video-caption");
    caption.append(make("span", "game-page-video-title", video.title));
    if (video.channel) caption.appendChild(make("span", "game-page-video-channel", video.channel));
    box.append(start, caption);
    return box;
  }

  /** The "Gameplay" section; the videos arrive a moment later. */
  function makeGameplay(appid, title) {
    const more = makeLink("game-page-button", youtubeSearchUrl(title));
    more.textContent = "More gameplay on YouTube ↗";
    const list = make("div", "game-page-videos");
    const part = block("Gameplay", list, make("p", "game-page-video-more", ""));
    part.lastChild.appendChild(more);
    part.classList.add("game-page-gameplay");
    wishlist?.videos?.(appid, title).then((videos) => list.replaceChildren(...videos.map(makeVideo)));
    return part;
  }

  /** The sections built from Steam's answer. */
  function makeSteamDetails(info) {
    const parts = [];
    if (info.description) parts.push(block("About", make("p", "game-page-about", info.description)));
    if (info.tags?.length) parts.push(block("Tags", makeChips(info.tags)));

    const list = make("dl", "game-page-details");
    addDetail(list, "Developer", info.developers);
    addDetail(list, "Publisher", info.publishers);
    addDetail(list, "Series", info.franchises);
    const released = info.comingSoon
      ? (info.releaseNote || (info.released ? `Coming ${dateFormat.format(new Date(info.released))}` : "Coming soon"))
      : info.released ? dateFormat.format(new Date(info.released)) : null;
    addDetail(list, "Released", released && info.earlyAccess ? `${released} (Early Access)` : released);
    addDetail(list, "Platforms", [info.platforms?.windows && "Windows", info.platforms?.mac && "macOS",
      info.platforms?.linux && "Linux / SteamOS"].filter(Boolean));
    addDetail(list, "Steam Deck", info.deck);
    addDetail(list, "Age rating", info.ageRating
      ? info.ageRating + (info.ageNotes?.length ? ` (${info.ageNotes.join(", ")})` : "") : null);
    if (info.reviews?.count) {
      addDetail(list, "All reviews", `${info.reviews.label}, ${info.reviews.percent}% of ${info.reviews.count.toLocaleString()}`);
    }
    if (list.children.length) parts.push(block("Details", list));

    if (info.features?.length) parts.push(block("Features", makeChips(info.features, "game-page-chips--quiet")));

    if (info.languages?.length) {
      const voiced = info.languages.filter((language) => language.audio).map((language) => language.name);
      const text = make("p", "game-page-languages");
      text.append(make("span", "", info.languages.map((language) => language.name).join(", ")));
      if (voiced.length) text.append(make("span", "game-page-languages-audio", `Full audio: ${voiced.join(", ")}`));
      parts.push(block(`Languages (${info.languages.length})`, text));
    }

    if (info.screenshots?.length) {
      const shots = make("div", "game-page-shots");
      for (const url of info.screenshots) {
        const link = makeLink("game-page-shot", url.replace(".600x338.jpg", ".1920x1080.jpg"));
        const image = make("img");
        image.src = url;
        image.alt = "";
        image.loading = "lazy";
        link.appendChild(image);
        shots.appendChild(link);
      }
      const screenshots = block("Screenshots", shots);
      screenshots.classList.add("game-page-screenshots");
      parts.push(screenshots);
    }
    return parts;
  }

  /** Ask Steam (through the helper) and fill `container`; it stays empty when that fails. Resolves to Steam's answer. */
  async function fillSteamDetails(container, appid) {
    if (!wishlist?.enabled) return null;
    container.appendChild(make("p", "game-page-loading", "Loading more from Steam…"));
    const info = await wishlist.game(appid, currency.current());
    container.replaceChildren(...(info ? makeSteamDetails(info) : []));
    groupMedia();
    return info;
  }

  /** The screenshots go right above the gameplay videos: pictures and videos together. */
  function groupMedia() {
    const gameplay = page.querySelector(".game-page-gameplay");
    const screenshots = page.querySelector(".game-page-screenshots");
    if (gameplay && screenshots && screenshots.nextElementSibling !== gameplay) gameplay.before(screenshots);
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
    document.title = `${pageTitle(title, game, humble)} | Dealium`;
    document.querySelector('meta[name="description"]')
      ?.setAttribute("content", `${title} on Dealium: price, lowest price ever, reviews, and where else to buy it.`);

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
      info.appendChild(make("p", "game-page-sections", `On Dealium in: ${sections.join(" · ")}`));
    }

    const primary = humble
      ? makeButton("Get it in Humble Choice", HUMBLE_URL, true)
      : makeButton("View on Steam", steamAppUrl(appid), true);
    info.appendChild(makeActions(appid, primary));

    const hero = make("article", "game-page-hero");
    hero.append(makeCover(game), info);
    const steam = make("div", "game-page-steam");
    page.replaceChildren(hero, makeGameplay(appid, title), steam, makeStoreSearch(title));
    fillSteamDetails(steam, appid);
    currency.apply();
  }

  /** A Steam game that is not on dealium right now (its sale ended, or it dropped out of a section). */
  function showMissing(appid) {
    document.title = "Not on sale | Dealium";
    const info = make("div", "game-page-info");
    info.appendChild(make("h1", "game-page-title", "Not in Dealium's deals right now"));
    info.appendChild(make("p", "game-page-genre",
      "Its discount may have ended, or other deals took its place. Steam and its price history still have it."));
    info.appendChild(makeActions(appid, makeButton("View on Steam", steamAppUrl(appid), true)));

    const hero = make("article", "game-page-hero");
    hero.append(makeCover({ appid }), info);
    const steam = make("div", "game-page-steam");
    page.replaceChildren(hero, steam);
    // Its name comes from Steam: the gameplay videos follow once it is known.
    fillSteamDetails(steam, appid).then((details) => {
      if (details?.name) hero.after(makeGameplay(appid, details.name));
      groupMedia();
    });
  }

  /** A broken link, or no data at all. */
  function showProblem(heading, text) {
    document.title = "something isn't quite right | Dealium";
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
