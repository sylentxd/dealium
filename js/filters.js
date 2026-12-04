/* dealium: filters.js
   The "Filter" menu next to the currency switch. It applies to every Steam section (not Humble or Epic):
   Steam Deck Verified, new since the last visit, ending soon, rating, number of reviews, achievements,
   price and genre, plus the order. The choices are remembered in the browser. */

(() => {
  "use strict";
  const { byId, make, memory, seen } = window.dealium;

  const STORED = "steamFilters";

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
    deck: false, fresh: false, endingSoon: false,
    rating: 0, reviews: 0, achievements: 0, maxPrice: 0, genre: "", sort: "rating",
  };
  let state = readStored();
  let listener = () => {};
  let allGames = [];

  function readStored() {
    let stored = {};
    try {
      stored = JSON.parse(memory.get(STORED) ?? "{}") ?? {};
    } catch { /* broken: start over */ }
    if (stored.stars === true && !stored.rating) stored.rating = 80;   // the old "4+ stars" checkbox
    delete stored.stars;
    return { ...DEFAULTS, ...stored };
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

  /** Number of filters switched on (the order does not count). */
  const activeCount = () =>
    ["deck", "fresh", "endingSoon", "rating", "reviews", "achievements", "maxPrice", "genre"]
      .filter((key) => state[key]).length;

  /** The games that pass the filters, in the chosen order. */
  function apply(games) {
    const now = Date.now();
    const genre = GENRES.find((item) => item.id === state.genre);
    const shown = (games ?? []).filter((game) =>
      (!state.deck || game.deckVerified) &&
      (!state.fresh || seen.isNew(game.appid)) &&
      (!state.endingSoon || endsWithinADay(game, now)) &&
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
      state = { ...DEFAULTS };
      save();
      build();
      listener();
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
    head.append(make("p", "filters-heading", "Steam deals"), reset);

    menu.querySelector(".filters-panel").replaceChildren(head, checks, selects);
    showCount();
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
    listener();
  }

  // Close the menu on a click outside it, or with Escape.
  document.addEventListener("click", (event) => {
    if (menu?.open && !menu.contains(event.target)) menu.open = false;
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

  // "Ending within 24 hours" changes as time passes: check again every few minutes.
  setInterval(() => {
    if (state.endingSoon) listener();
  }, 5 * 60000);

  /** Called whenever the choices change, to redraw the Steam sections. */
  const onChange = (callback) => { listener = callback; };

  window.dealium.filters = { apply, describe, build, onChange };
})();
