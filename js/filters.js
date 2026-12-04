/* dealium: filters.js
   The "Filter" menu next to the currency switch: show only Steam Deck Verified games, only 4+ stars,
   or one genre, and change the order. It applies to every Steam section (not Humble or Epic).
   The choices are remembered in the browser. */

(() => {
  "use strict";
  const { byId, make, memory } = window.dealium;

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

  // The orders. "rating" is the order the sections come in (best rated first).
  const SORTS = [
    { id: "rating", label: "Best rated", phrase: "best rated first" },
    { id: "price", label: "Lowest price", phrase: "cheapest first" },
    { id: "discount", label: "Biggest discount", phrase: "biggest discount first" },
    { id: "ending", label: "Ending soonest", phrase: "ending soonest first" },
  ];

  const DEFAULTS = { deck: false, stars: false, genre: "", sort: "rating" };
  let state = { ...DEFAULTS, ...readStored() };
  let listener = () => {};

  function readStored() {
    try {
      const stored = JSON.parse(memory.get(STORED) ?? "{}");
      return stored && typeof stored === "object" ? stored : {};
    } catch {
      return {};
    }
  }

  const matchesGenre = (game, genre) =>
    genre.words.some((word) => (game.genre ?? "").toLowerCase().includes(word));

  /** Number of filters switched on (the sort does not count). */
  const activeCount = () => [state.deck, state.stars, state.genre].filter(Boolean).length;

  /** The games that pass the filters, in the chosen order. */
  function apply(games) {
    const genre = GENRES.find((item) => item.id === state.genre);
    const shown = (games ?? []).filter((game) =>
      (!state.deck || game.deckVerified) &&
      (!state.stars || (game.review?.percent ?? 0) >= 80) &&     // 80% positive = 4 stars
      (!genre || matchesGenre(game, genre)));

    const priceKey = window.dealium.currency?.current() === "USD" ? "usd" : "eur";
    const last = (value) => (value == null || Number.isNaN(value) ? Infinity : value);
    const byKey = {
      price: (game) => last(parseFloat(game[priceKey])),
      discount: (game) => -(game.discount ?? 0),
      ending: (game) => last(Date.parse(game.endsAt)),
    }[state.sort];
    return byKey ? shown.map((game, index) => ({ game, index }))
      .sort((a, b) => byKey(a.game) - byKey(b.game) || a.index - b.index)
      .map(({ game }) => game) : shown;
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
    box.checked = state[key];
    box.addEventListener("change", () => update({ [key]: box.checked }));
    row.append(box, make("span", "", label));
    return row;
  }

  function makeSelect(key, label, options) {
    const row = make("label", "filters-select");
    row.appendChild(make("span", "", label));
    const select = make("select");
    for (const [value, text] of options) {
      const option = make("option", "", text);
      option.value = value;
      select.appendChild(option);
    }
    select.value = options.some(([value]) => value === state[key]) ? state[key] : options[0][0];
    select.addEventListener("change", () => update({ [key]: select.value }));
    row.appendChild(select);
    return row;
  }

  /** Build the menu's controls. `games` are all the Steam games, to offer only the genres they have. */
  function build(games) {
    if (!menu) return;
    const genres = GENRES.filter((genre) => games.some((game) => matchesGenre(game, genre)));
    if (!genres.some((genre) => genre.id === state.genre)) state.genre = "";

    const reset = make("button", "filters-reset", "Reset");
    reset.type = "button";
    reset.addEventListener("click", () => {
      state = { ...DEFAULTS };
      save();
      build(games);
      listener();
    });

    menu.querySelector(".filters-panel").replaceChildren(
      make("p", "filters-heading", "Steam deals"),
      makeCheckbox("deck", "Steam Deck Verified"),
      makeCheckbox("stars", "4+ stars (80%+ positive)"),
      makeSelect("genre", "Genre", [["", "All genres"], ...genres.map((genre) => [genre.id, genre.label])]),
      makeSelect("sort", "Sort", SORTS.map((sort) => [sort.id, sort.label])),
      reset,
    );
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

  // Sorting by price follows the € / $ switch.
  document.addEventListener("dealium:currency", () => {
    if (state.sort === "price") listener();
  });

  /** Called whenever the choices change, to redraw the Steam sections. */
  const onChange = (callback) => { listener = callback; };

  window.dealium.filters = { apply, describe, build, onChange };
})();
