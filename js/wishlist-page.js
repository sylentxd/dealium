/* dealium: wishlist-page.js
   wishlist.html: the visitor's whole Steam wishlist with today's Steam prices.

     - No profile yet: a box for the Steam profile link.
     - Then: "On sale now" as tiles, and everything else as a list with its price, "free" or
       "coming soon". A Sort dropdown (your order, biggest discount, lowest price, name) and
       "Hide unreleased and unavailable" change both; the choices are remembered in this browser.

   Games that dealium lists too link to their dealium page; the rest link to Steam.
   The € / $ switch asks for the prices again in the other currency. */

(() => {
  "use strict";
  const { byId, make, makeLink, memory, loadData, steamGroupsIn, objectsIn, gamePageUrl, steamAppUrl,
          wishlist, tiles, currency } = window.dealium;

  const page = byId("wishlist-page");
  const formats = {
    EUR: new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }),
    USD: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }),
  };

  let onDealium = new Set();   // Steam app ids that are in dealium's own deals
  let requestId = 0;           // only the latest request may draw the page
  let shown = null;            // the wishlist on the page now: { data, profile }, to redraw without asking again

  // --- Sort and hide: remembered in this browser ------------------------------------------------
  const STORED_VIEW = "wishlistView";
  const SORTS = [
    { id: "discount", label: "Biggest discount", sale: "Biggest discount first", rest: "In your wishlist's order" },
    { id: "order", label: "Your order", sale: "In your wishlist's order", rest: "In your wishlist's order" },
    { id: "price", label: "Lowest price", sale: "Cheapest first", rest: "Cheapest first" },
    { id: "name", label: "Name", sale: "A to Z", rest: "A to Z" },
  ];
  let view = readView();

  function readView() {
    try {
      const stored = JSON.parse(memory.get(STORED_VIEW) ?? "{}");
      return {
        sort: SORTS.some((sort) => sort.id === stored?.sort) ? stored.sort : "discount",
        hideUnavailable: stored?.hideUnavailable === true,
      };
    } catch {
      return { sort: "discount", hideUnavailable: false };
    }
  }

  function setView(change) {
    view = { ...view, ...change };
    memory.set(STORED_VIEW, JSON.stringify(view));
    if (shown) showWishlist(shown.data, shown.profile);
  }

  /** The items in the chosen order. `sale`: the on-sale tiles (where "biggest discount" applies). */
  function sorted(items, sale) {
    const last = (value) => (value == null ? Infinity : value);
    const key = {
      discount: sale ? (item) => -item.discount : null,
      price: (item) => last(item.free ? 0 : item.price),
      name: null,
      order: null,
    }[view.sort];
    const indexed = items.map((item, index) => ({ item, index }));
    if (view.sort === "name") {
      indexed.sort((a, b) => a.item.name.localeCompare(b.item.name, undefined, { sensitivity: "base" }));
    } else if (key) {
      indexed.sort((a, b) => key(a.item) - key(b.item) || a.index - b.index);
    }
    return indexed.map(({ item }) => item);
  }

  /** The sort as a row of pill buttons, and "Hide unreleased" as a switch. */
  function makeControls() {
    const row = make("div", "wishlist-controls");

    const sorts = make("div", "wishlist-sorts");
    sorts.setAttribute("role", "group");
    sorts.setAttribute("aria-label", "Sort");
    for (const sort of SORTS) {
      const button = make("button", "wishlist-sort", sort.label);
      button.type = "button";
      button.setAttribute("aria-pressed", String(view.sort === sort.id));
      button.addEventListener("click", () => setView({ sort: sort.id }));
      sorts.appendChild(button);
    }

    const toggle = make("label", "wishlist-toggle");
    const box = make("input");
    box.type = "checkbox";
    box.setAttribute("role", "switch");
    box.checked = view.hideUnavailable;
    box.addEventListener("change", () => setView({ hideUnavailable: box.checked }));
    toggle.append(box, make("span", "wishlist-toggle-track"), make("span", "", "Hide unreleased and unavailable"));

    row.append(sorts, toggle);
    return row;
  }

  // --- The parts of the page ------------------------------------------------------------------

  function heading(text) {
    return make("h1", "wishlist-title", text);
  }

  /** The profile box. `value` fills it in (when changing the profile). */
  function showForm(value = "", error = "") {
    const form = make("form", "wishlist-form");
    const input = make("input", "wishlist-input");
    input.type = "text";
    input.placeholder = "steamcommunity.com/id/yourname";
    input.setAttribute("aria-label", "Your Steam profile link or custom name");
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = value;
    const go = make("button", "wishlist-go", "Show my wishlist");
    go.type = "submit";
    form.append(input, go);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) show(input.value.trim());
      else input.focus();
    });

    const card = make("div", "wishlist-start");
    const logo = make("img", "wishlist-start-logo");
    logo.src = "assets/steam.png";
    logo.alt = "";
    card.append(logo, heading("Your Steam wishlist"),
      make("p", "wishlist-lead", "Paste your Steam profile link or custom name to see what's on sale on your wishlist today."),
      form);
    if (error) card.appendChild(make("p", "wishlist-error", error));
    card.appendChild(make("p", "wishlist-note",
      "Your wishlist must be public: on Steam, Edit Profile → Privacy Settings → Game details: Public. " +
      "The link is remembered in this browser only."));
    page.replaceChildren(card);
    if (window.matchMedia("(pointer: fine)").matches) input.focus();
  }

  /** The title, with "Change" and "Forget" (the profile) on the right. */
  function makeHeader(profile) {
    const head = make("header", "wishlist-head");
    const text = make("div", "wishlist-head-text");
    text.append(make("p", "wishlist-eyebrow", "Steam wishlist"), heading("Your wishlist today"));
    const actions = make("div", "wishlist-actions");
    const change = make("button", "wishlist-action", "Change profile");
    change.type = "button";
    change.addEventListener("click", () => showForm(profile));
    const forget = make("button", "wishlist-action wishlist-action--quiet", "Forget");
    forget.type = "button";
    forget.title = "Remove your profile and wishlist from this browser";
    forget.addEventListener("click", () => { wishlist.forget(); showForm(); });
    actions.append(change, forget);
    head.append(text, actions);
    return head;
  }

  /** Four cards: games, on sale, what buying everything on sale saves today, the biggest discount. */
  function makeStats(items, onSale, currencyCode) {
    const saved = onSale.reduce((sum, item) => sum + Math.max(0, (item.original ?? item.price) - item.price), 0);
    const best = onSale.reduce((top, item) => (!top || item.discount > top.discount ? item : top), null);
    const card = (label, value, note, accent) => {
      const box = make("div", `wishlist-stat${accent ? ` wishlist-stat--${accent}` : ""}`);
      box.append(make("span", "wishlist-stat-label", label), make("span", "wishlist-stat-value", value));
      if (note) box.appendChild(make("span", "wishlist-stat-note", note));
      return box;
    };
    const row = make("div", "wishlist-stats");
    row.append(
      card("Games", items.length.toLocaleString(), "on your wishlist"),
      card("On sale", onSale.length.toLocaleString(), onSale.length ? "right now" : "nothing right now", onSale.length ? "sale" : ""),
      card("You'd save", formats[currencyCode].format(saved), onSale.length ? `if you buy all ${onSale.length}` : "", saved > 0 ? "save" : ""),
      card("Biggest discount", best ? `-${best.discount}%` : "–", best ? best.name : "", best ? "best" : ""),
    );
    return row;
  }

  /** Where a game links: its dealium page when dealium lists it, otherwise Steam. */
  function linkFor(item, className) {
    if (onDealium.has(item.appid)) {
      const link = make("a", className);
      link.href = gamePageUrl(item.appid);
      return link;
    }
    return makeLink(className, steamAppUrl(item.appid));
  }

  /** A game on sale, as a tile like the main page's: "-80%", ends in, price (was …), title. */
  function makeSaleTile(item, currencyCode) {
    const tile = linkFor(item, "game");
    tile.appendChild(tiles.makeFallbackImage("game-art", tiles.coverImageUrls({ appid: item.appid, image: item.image })));

    const top = make("span", "game-top");
    const left = make("span", "game-top-left");
    left.appendChild(make("span", "game-tag", `-${item.discount}%`));
    const ends = item.endsAt ? tiles.makeEndsTag(item.endsAt) : null;
    if (ends) left.appendChild(ends);

    const priceBox = tiles.makeSteamPrice(currencyCode === "USD" ? { usd: item.price } : { eur: item.price });
    if (item.original != null && item.original > item.price) {
      priceBox.appendChild(make("span", "wishlist-was", formats[currencyCode].format(item.original)));
    }
    top.append(left, priceBox);

    const info = make("span", "game-info");
    info.appendChild(make("span", "game-title", item.name));
    if (onDealium.has(item.appid)) info.appendChild(make("span", "steam-genre", "on Dealium"));
    tile.append(top, info);
    return tile;
  }

  /** A game that is not on sale, as a row: picture, name, price / free / coming soon. */
  function makeRow(item, currencyCode) {
    const row = linkFor(item, "wishlist-row");
    row.appendChild(tiles.makeFallbackImage("wishlist-row-art", tiles.coverImageUrls({ appid: item.appid, image: item.image })));
    row.appendChild(make("span", "wishlist-row-name", item.name));
    const [status, kind] = item.comingSoon ? ["coming soon", "soon"]
      : item.free ? ["free", "free"]
      : item.price != null ? [formats[currencyCode].format(item.price), "price"]
      : ["not for sale", "none"];
    row.appendChild(make("span", `wishlist-row-price wishlist-row-price--${kind}`, status));
    return row;
  }

  function section(title, about, body, color, count) {
    const part = make("section", "wishlist-section");
    const heading = make("p", "section-title section-title--dot", title);
    if (count != null) heading.appendChild(make("span", "wishlist-count", String(count)));
    heading.style.setProperty("--section-color", color);
    part.style.setProperty("--section-color", color);
    part.appendChild(heading);
    if (about) part.appendChild(make("p", "section-about", about));
    part.appendChild(body);
    return part;
  }

  function showWishlist(data, profile) {
    window.dealium.cheevioFeat?.("wishful-thinking");   // Cheevio's "Wishful Thinking" (js/helpers.js)
    shown = { data, profile };
    const currencyCode = data.currency === "USD" ? "USD" : "EUR";
    const items = objectsIn(data.items);
    const onSale = sorted(items.filter((item) => item.discount > 0 && item.price != null), true);
    const unavailable = (item) => item.comingSoon || (item.price == null && !item.free);
    const rest = sorted(items.filter((item) => !onSale.includes(item) && !(view.hideUnavailable && unavailable(item))), false);
    const sort = SORTS.find((item) => item.id === view.sort) ?? SORTS[0];

    const parts = [makeHeader(profile), makeStats(items, onSale, currencyCode)];
    if (items.length) parts.push(makeControls());
    if (!items.length) {
      parts.push(make("p", "wishlist-note",
        "Steam returned an empty wishlist. If yours isn't empty, it's private: on Steam, Edit Profile → " +
        "Privacy Settings → Game details: Public, then try again."));
    }
    if (onSale.length) {
      const grid = make("div", "game-grid");
      grid.append(...onSale.map((item) => makeSaleTile(item, currencyCode)));
      parts.push(section("On sale now", `${sort.sale}. Today's Steam prices.`, grid, "#4ade80", onSale.length));
    }
    if (rest.length) {
      const list = make("div", "wishlist-list");
      list.append(...rest.map((item) => makeRow(item, currencyCode)));
      parts.push(section("Not on sale", `${sort.rest}.`, list, "#8a8a8a", rest.length));
    }
    page.replaceChildren(...parts);
    currency.apply();
  }

  // --- Loading --------------------------------------------------------------------------------

  async function show(profile) {
    const id = ++requestId;
    page.replaceChildren(make("p", "game-page-loading", "Asking Steam for your wishlist…"));
    try {
      const data = await wishlist.details(profile, currency.current());
      if (id === requestId) showWishlist(data, profile);
    } catch (error) {
      if (id === requestId) showForm(profile, error.message);
    }
  }

  // The € / $ switch: the same wishlist, in the other currency.
  document.addEventListener("dealium:currency", () => {
    if (wishlist.profile() && page.querySelector(".wishlist-stats")) show(wishlist.profile());
  });

  async function start() {
    if (!wishlist.enabled) {
      page.replaceChildren(heading("Your Steam wishlist"),
        make("p", "wishlist-note", "The wishlist isn't set up on this copy of Dealium (see worker/README.md)."));
      return;
    }
    const data = await loadData();
    if (data) onDealium = new Set(steamGroupsIn(data).flatMap((group) => group.games.map((game) => game.appid)));

    if (wishlist.profile()) show(wishlist.profile());
    else showForm();
  }

  start();
})();
