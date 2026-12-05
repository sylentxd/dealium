/* dealium: filters.js
   The "Filter" menu next to the currency switch. It applies to every Steam section (not Humble or Epic):
   Steam Deck Verified, new since the last visit, ending soon, on the visitor's Steam wishlist, rating,
   number of reviews, achievements, price and genre, plus the order, and a title search. The choices are remembered in the browser;
   the search is not (it starts empty on every visit).
   The address bar always holds the current choices (#genre=rpg&maxPrice=5&q=cats), so the page can be
   shared as it is: opening such a link applies them. "Copy link" in the menu copies it. */

(() => {
  "use strict";
  const { byId, make, memory, seen, wishlist, SEARCH_SITES, searchUrl } = window.dealium;

  const STORED = "steamFilters";
  const STORED_SITE = "searchSite";

  // Broad genres for the menu. A game's genre text ("action RPG", "adventure, casual") matches every
  // genre whose words it contains. Only genres that at least one game on the page matches are offered.
  const GENRES = [
    { id: "action", label: "Action", words: ["action"] },
    { id: "adventure", label: "Adventure", words: ["adventure"] },
    { id: "rpg", label: "RPG", words: ["rpg"] },
    { id: "strategy", label: "Strategy", words: ["strategy", "tower defense", "city builder", "deckbuilder"] },
    { id: "sim", label: "Simulation", words: ["sim", "sandbox", "builder"] },
    { id: "shooter", label: "Shooter", words: ["shooter", "fps"] },
    { id: "horror", label: "Horror", words: ["horror"] },
    { id: "survival", label: "Survival", words: ["survival"] },
    { id: "roguelike", label: "Roguelike", words: ["rogue"] },
    { id: "puzzle", label: "Puzzle", words: ["puzzle"] },
    { id: "platformer", label: "Platformer", words: ["platformer"] },
    { id: "casual", label: "Casual", words: ["casual"] },
    { id: "indie", label: "Indie", words: ["indie"] },
    { id: "coop", label: "Co-op", words: ["co-op", "coop"] },
  ];

  // The dropdowns: [value, label]. "" (or 0) means "any". Prices follow the € / $ switch.
  const RATINGS = [[0, "Any rating"], [70, "3.5+ stars (70%+)"], [80, "4+ stars (80%+)"], [90, "4.5+ stars (90%+)"], [95, "95%+ positive"]];
  const REVIEWS = [[0, "Any number"], [1000, "1,000+ reviews"], [10000, "10,000+ reviews"], [100000, "100,000+ reviews"]];
  const ACHIEVEMENTS = [[0, "Any"], [1, "Has achievements"], [10, "10+ achievements"], [50, "50+ achievements"], [100, "100+ achievements"]];
  const PRICES = [0, 2, 5, 10, 20];

  // The orders. "rating" is the order the sections come in (best rated first).
  const SORTS = [
    { id: "rating", label: "Best rated", phrase: "best rated first" },
    { id: "price", label: "Lowest price", phrase: "cheapest first" },
    { id: "discount", label: "Biggest discount", phrase: "biggest discount first" },
    { id: "ending", label: "Ending soonest", phrase: "ending soonest first" },
    { id: "reviews", label: "Most reviews", phrase: "most reviewed first" },
    { id: "achievements", label: "Most achievements", phrase: "most achievements first" },
  ];

  const DEFAULTS = {
    deck: false, fresh: false, endingSoon: false, wishlist: false,
    rating: 0, reviews: 0, achievements: 0, maxPrice: 0, genre: "", sort: "rating",
  };
  let state = readStored();
  let search = "";        // the title search, as typed

  // --- Shareable links: the choices in the address bar --------------------------------------
  // "New since your last visit" and "On my wishlist" are left out: they depend on the visitor.
  const LINK_FLAGS = ["deck", "endingSoon"];
  const LINK_NUMBERS = ["rating", "reviews", "achievements", "maxPrice"];
  const LINK_TEXTS = ["genre", "sort"];

  /** The choices in a link, or null when the link has none. Unknown values are dropped by the menu. */
  function readLink() {
    const params = new URLSearchParams(location.hash.slice(1));
    const known = [...LINK_FLAGS, ...LINK_NUMBERS, ...LINK_TEXTS, "q"];
    if (!known.some((key) => params.has(key))) return null;
    const choices = { ...DEFAULTS, fresh: state.fresh, wishlist: state.wishlist };
    for (const key of LINK_FLAGS) choices[key] = params.get(key) === "1";
    for (const key of LINK_NUMBERS) choices[key] = Number(params.get(key)) || 0;
    for (const key of LINK_TEXTS) if (params.get(key)) choices[key] = params.get(key);
    return { choices, search: (params.get("q") ?? "").slice(0, 100) };
  }

  /** Put the current choices in the address bar (nothing after the # when everything is default). */
  function writeLink() {
    const params = new URLSearchParams();
    for (const key of LINK_FLAGS) if (state[key]) params.set(key, "1");
    for (const key of LINK_NUMBERS) if (state[key]) params.set(key, String(state[key]));
    for (const key of LINK_TEXTS) if (state[key] && state[key] !== DEFAULTS[key]) params.set(key, state[key]);
    if (search.trim()) params.set("q", search.trim());
    const hash = params.toString().replace(/\+/g, "%20");
    const url = location.pathname + location.search + (hash ? `#${hash}` : "");
    if (url !== location.pathname + location.search + location.hash) {
      try { history.replaceState(null, "", url); } catch { /* some file:// pages refuse: fine */ }
    }
  }

  const fromLink = readLink();
  if (fromLink) {
    state = fromLink.choices;
    search = fromLink.search;
    save();
  }
  let listener = () => {};
  let allGames = [];

  function readStored() {
    let stored = {};
    try {
      stored = JSON.parse(memory.get(STORED) ?? "{}");
    } catch { /* broken: start over */ }
    if (!stored || typeof stored !== "object") stored = {};
    if (stored.stars === true && !stored.rating) stored.rating = 80;   // the old "4+ stars" checkbox

    // Only known choices of the right type (the menu then drops values it does not offer).
    const choices = { ...DEFAULTS };
    for (const [key, fallback] of Object.entries(DEFAULTS)) {
      if (typeof stored[key] === typeof fallback) choices[key] = stored[key];
    }
    return choices;
  }

  const currencyNow = () => (window.dealium.currency?.current() === "USD" ? "USD" : "EUR");
  const priceOf = (game) => parseFloat(currencyNow() === "USD" ? game.usd : game.eur);
  const matchesGenre = (game, genre) =>
    genre.words.some((word) => (game.genre ?? "").toLowerCase().includes(word));

  /** True when the discount ends within the next 24 hours. */
  function endsWithinADay(game, now) {
    const left = Date.parse(game.endsAt) - now;
    return left > 0 && left <= 24 * 3600000;
  }

  /** Lower case, no accents, punctuation as spaces: "Pokémon: Let's Go" -> "pokemon let s go". */
  const normalize = (text) => (text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /** The search words. A title matches when it contains every one of them ("witcher 3" finds "The Witcher 3: Wild Hunt"). */
  const searchWords = () => normalize(search).split(" ").filter(Boolean);
  const matchesSearch = (game, words) => {
    const title = normalize(game.title);
    return words.every((word) => title.includes(word));
  };

  /** "Only my wishlist" counts only while there is a wishlist to filter by. */
  const wishlistOn = () => Boolean(state.wishlist && wishlist.enabled && wishlist.isSet());

  /** Number of filters switched on, the search included (the order does not count). */
  const activeCount = () =>
    ["deck", "fresh", "endingSoon", "rating", "reviews", "achievements", "maxPrice", "genre"]
      .filter((key) => state[key]).length + (wishlistOn() ? 1 : 0) + (searchWords().length ? 1 : 0);

  /** The games that pass the filters, in the chosen order. */
  function apply(games) {
    const now = Date.now();
    const genre = GENRES.find((item) => item.id === state.genre);
    const words = searchWords();
    const onlyWishlist = wishlistOn();
    const shown = (games ?? []).filter((game) =>
      (!words.length || matchesSearch(game, words)) &&
      (!state.deck || game.deckVerified) &&
      (!state.fresh || seen.isNew(game.appid)) &&
      (!state.endingSoon || endsWithinADay(game, now)) &&
      (!onlyWishlist || wishlist.has(game.appid)) &&
      (!state.rating || (game.review?.percent ?? 0) >= state.rating) &&
      (!state.reviews || (game.review?.count ?? 0) >= state.reviews) &&
      (!state.achievements || (game.achievements ?? 0) >= state.achievements) &&
      (!state.maxPrice || priceOf(game) < state.maxPrice) &&     // a missing price never passes
      (!genre || matchesGenre(game, genre)));

    const last = (value) => (value == null || Number.isNaN(value) ? Infinity : value);
    const byKey = {
      price: (game) => last(priceOf(game)),
      discount: (game) => -(game.discount ?? 0),
      ending: (game) => last(Date.parse(game.endsAt)),
      reviews: (game) => -(game.review?.count ?? 0),
      achievements: (game) => -(game.achievements ?? 0),
    }[state.sort];
    if (!byKey) return shown;
    return shown
      .map((game, index) => ({ game, index }))
      .sort((a, b) => byKey(a.game) - byKey(b.game) || a.index - b.index)
      .map(({ game }) => game);
  }

  /** A section title with its order phrase changed to the chosen order ("…, cheapest first"). */
  function describe(text) {
    if (!text) return text;
    const phrase = SORTS.find((sort) => sort.id === state.sort)?.phrase ?? SORTS[0].phrase;
    return text.replace(/best rated first/i, phrase);
  }

  // --- The menu --------------------------------------------------------------------------

  const menu = byId("steam-filters");
  const summaryCount = menu?.querySelector(".filters-count");

  function makeCheckbox(key, label) {
    const row = make("label", "filters-check");
    const box = make("input");
    box.type = "checkbox";
    box.checked = Boolean(state[key]);
    box.addEventListener("change", () => update({ [key]: box.checked }));
    row.append(box, make("span", "", label));
    return row;
  }

  /** A labelled dropdown. Numbers stay numbers in the saved choices. */
  function makeSelect(key, label, options) {
    const row = make("label", "filters-select");
    row.appendChild(make("span", "", label));
    const select = make("select");
    for (const [value, text] of options) {
      const option = make("option", "", text);
      option.value = String(value);
      select.appendChild(option);
    }
    const known = options.some(([value]) => String(value) === String(state[key]));
    if (!known) state[key] = options[0][0];
    select.value = String(state[key]);
    select.addEventListener("change", () => {
      const numeric = typeof options[0][0] === "number";
      update({ [key]: numeric ? Number(select.value) : select.value });
    });
    row.appendChild(select);
    return row;
  }

  /** The chosen "Search on" site (the last one used, or isthereanydeal.com). */
  const searchSite = () =>
    SEARCH_SITES.find((site) => site.id === memory.get(STORED_SITE)) ?? SEARCH_SITES[0];

  /** "Search on [site] ↗": a dropdown of sites and a link that runs the search there. */
  function makeSiteSearch() {
    const row = make("div", "filters-sites");
    const select = make("select");
    select.setAttribute("aria-label", "Site to search");
    for (const site of SEARCH_SITES) {
      const option = make("option", "", site.label);
      option.value = site.id;
      select.appendChild(option);
    }
    select.value = searchSite().id;

    const go = make("a", "filters-sites-go", "Search ↗");
    go.target = "_blank";
    go.rel = "noopener noreferrer";

    const refresh = () => {
      const site = searchSite();
      const text = search.trim();
      go.href = searchUrl(site, text);
      go.title = text ? `Search ${site.label} for "${text}" (new tab)` : "Type a title first";
      go.toggleAttribute("aria-disabled", !text);
      go.tabIndex = text ? 0 : -1;
    };
    select.addEventListener("change", () => { memory.set(STORED_SITE, select.value); refresh(); });
    go.addEventListener("click", (event) => { if (!search.trim()) event.preventDefault(); });

    row.append(make("span", "", "Search on"), select, go);
    row.refresh = refresh;
    refresh();
    return row;
  }

  /** The title search at the top of the menu. Redraws shortly after typing stops. */
  let searchTimer = 0;
  function makeSearch(siteSearch) {
    const input = make("input", "filters-search");
    input.type = "search";
    input.placeholder = "Search titles";
    input.setAttribute("aria-label", "Search Steam deals by title");
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = search;
    input.addEventListener("input", () => {
      search = input.value;
      siteSearch.refresh();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { showCount(); writeLink(); listener(); }, 150);
    });
    // Enter closes the menu so the results are in view (useful on phones, where the panel covers them).
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") menu.open = false;
    });
    return input;
  }

  /**
   * "Your Steam wishlist": a box for the profile link, then "N wishlisted · Change · Forget" and the
   * "Only games on my wishlist" checkbox once a wishlist is loaded. Hidden while the helper is not set up.
   */
  function makeWishlist() {
    const box = make("div", "filters-wishlist");
    const heading = make("p", "filters-wishlist-heading", "Your Steam wishlist");
    box.appendChild(heading);
    const status = wishlist.status();

    if (wishlist.isSet()) {
      const line = make("p", "filters-wishlist-line");
      const count = wishlist.size();
      line.append(make("span", "", status.loading ? "Updating…"
        : `${count.toLocaleString()} ${count === 1 ? "game" : "games"} wishlisted`));
      const change = make("button", "filters-link", "Change");
      change.type = "button";
      change.addEventListener("click", () => {
        box.replaceChildren(heading, makeWishlistForm(wishlist.profile()));
        box.querySelector("input")?.focus();
      });
      const forget = make("button", "filters-link", "Forget");
      forget.type = "button";
      forget.title = "Remove your profile and wishlist from this browser";
      forget.addEventListener("click", () => { state.wishlist = false; save(); wishlist.forget(); });
      line.append(change, forget);
      box.append(line, makeCheckbox("wishlist", "Only games on my wishlist"));
      if (!status.loading && count === 0) {
        box.appendChild(make("p", "filters-wishlist-note",
          "Empty, or private: set “Game details” to Public in your Steam privacy settings."));
      }
    } else {
      box.appendChild(makeWishlistForm(""));
    }
    if (status.error) box.appendChild(make("p", "filters-wishlist-note filters-wishlist-note--error", status.error));
    return box;
  }

  /** The profile link box and its "Show" button. */
  function makeWishlistForm(value) {
    const form = make("form", "filters-wishlist-form");
    const input = make("input", "filters-search");
    input.type = "text";
    input.placeholder = "Steam profile link or name";
    input.setAttribute("aria-label", "Your Steam profile link or custom name");
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = value;
    const go = make("button", "filters-reset", wishlist.status().loading ? "Loading…" : "Show");
    go.type = "submit";
    go.disabled = wishlist.status().loading;
    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!input.value.trim()) return input.focus();
      state.wishlist = true;   // loading a wishlist means "show me my wishlist"
      save();
      wishlist.load(input.value);
    });
    const wrap = make("div", "");
    wrap.append(form, make("p", "filters-wishlist-note",
      "Your wishlist must be public. The link stays in this browser."));
    return wrap;
  }

  function priceOptions() {
    const symbol = currencyNow() === "USD" ? "$" : "€";
    return PRICES.map((max) => [max, max ? `Under ${symbol}${max}` : "Any price"]);
  }

  /** Build the menu's controls. `games` are all the Steam games, to offer only the genres they have. */
  function build(games = allGames) {
    allGames = games;
    if (!menu) return;
    const genres = GENRES.filter((genre) => games.some((game) => matchesGenre(game, genre)));

    const reset = make("button", "filters-reset", "Reset");
    reset.type = "button";
    reset.addEventListener("click", () => {
      clearTimeout(searchTimer);
      state = { ...DEFAULTS };
      search = "";
      save();
      build();
      listener();
    });

    const copy = make("button", "filters-reset", "Copy link");
    copy.type = "button";
    copy.title = "Copy a link to the deals with these filters";
    let copyTimer = 0;
    copy.addEventListener("click", async () => {
      writeLink();
      let copied = false;
      try {
        await navigator.clipboard.writeText(location.href);
        copied = true;
      } catch { /* no clipboard access (old browser, or the page opened from a file) */ }
      copy.textContent = copied ? "Copied!" : "Copy the address bar";
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { copy.textContent = "Copy link"; }, 2000);
    });

    const checks = make("div", "filters-checks");
    checks.append(
      makeCheckbox("deck", "Steam Deck Verified"),
      makeCheckbox("fresh", "New since your last visit"),
      makeCheckbox("endingSoon", "Ending within 24 hours"),
    );

    const selects = make("div", "filters-selects");
    selects.append(
      makeSelect("rating", "Rating", RATINGS),
      makeSelect("reviews", "Reviews", REVIEWS),
      makeSelect("achievements", "Achievements", ACHIEVEMENTS),
      makeSelect("maxPrice", "Price", priceOptions()),
      makeSelect("genre", "Genre", [["", "All genres"], ...genres.map((genre) => [genre.id, genre.label])]),
      makeSelect("sort", "Sort", SORTS.map((sort) => [sort.id, sort.label])),
    );

    const head = make("div", "filters-head");
    const actions = make("span", "filters-actions");
    actions.append(copy, reset);
    head.append(make("p", "filters-heading", "Steam deals"), actions);

    const siteSearch = makeSiteSearch();
    const parts = [head, makeSearch(siteSearch), siteSearch, checks, selects];
    if (wishlist.enabled) parts.push(makeWishlist());
    menu.querySelector(".filters-panel").replaceChildren(...parts);
    save();
    showCount();
    writeLink();
  }

  function showCount() {
    if (!summaryCount) return;
    const count = activeCount();
    summaryCount.textContent = count ? String(count) : "";
    summaryCount.hidden = count === 0;
    menu.classList.toggle("steam-filters--active", count > 0 || state.sort !== "rating");
  }

  function save() {
    memory.set(STORED, JSON.stringify(state));
  }

  function update(change) {
    state = { ...state, ...change };
    save();
    showCount();
    writeLink();
    listener();
  }

  // A filter link pasted into the address bar of an open page: apply it.
  window.addEventListener("hashchange", () => {
    const link = readLink();
    if (!link) return;
    clearTimeout(searchTimer);
    state = link.choices;
    search = link.search;
    build();
    listener();
  });

  // Opening the menu with a mouse puts the cursor in the search (not on touch screens: no surprise keyboard).
  menu?.addEventListener("toggle", () => {
    if (menu.open && window.matchMedia("(pointer: fine)").matches) {
      menu.querySelector(".filters-search")?.focus();
    }
  });

  // Close the menu on a click outside it, or with Escape. The click's path is checked, not its target:
  // buttons that rebuild the menu (Reset, Change, Forget) are gone from the page by the time it arrives.
  document.addEventListener("click", (event) => {
    if (menu?.open && !event.composedPath().includes(menu)) menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu?.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });

  // The € / $ switch changes the price labels, and the games when filtering or sorting by price.
  document.addEventListener("dealium:currency", () => {
    build();
    if (state.maxPrice || state.sort === "price") listener();
  });

  // The wishlist loaded, changed or was forgotten: new menu, and new games when filtering by it.
  document.addEventListener("dealium:wishlist", () => {
    build();
    listener();
  });

  // "Ending within 24 hours" changes as time passes: check again every few minutes.
  setInterval(() => {
    if (state.endingSoon) listener();
  }, 5 * 60000);

  /** Called whenever the choices change, to redraw the Steam sections. */
  const onChange = (callback) => { listener = callback; };

  window.dealium.filters = { apply, describe, build, onChange };
})();
