/* dealium: tiles.js
   Builds the game tiles (Steam and Humble), the extra deal sections and the store tiles. */

(() => {
  "use strict";
  const { byId, make, makeLink } = window.dealium;

  const HUMBLE_URL = "https://www.humblebundle.com/membership";
  const steamAppUrl = (appid) => `https://store.steampowered.com/app/${appid}/`;

  /**
   * Cover image addresses, tried in order until one loads.
   * game.image is the address the updater checked (Steam's own, or a fallback it found).
   * The rest are Steam's usual image locations, for games the updater has not seen yet.
   */
  function coverImageUrls(game) {
    const urls = [game.image];
    if (game.appid) {
      const modern = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/`;
      urls.push(
        `${modern}header.jpg`,
        `${modern}capsule_616x353.jpg`,
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.appid}/header.jpg`,
        `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`,
      );
    }
    return urls.filter(Boolean);
  }

  /** Cover image behind the tile. Tries each address, then gives up quietly (the tile stays dark). */
  function addCoverImage(tile, game) {
    const urls = coverImageUrls(game);
    if (urls.length === 0) return;

    const image = make("img", "game-art");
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
    tile.appendChild(image);
  }

  /** Price on a Steam tile. The text is filled in by currency.js. */
  function makeSteamPrice(game) {
    const price = make("span", "steam-price");
    price.dataset.usd = game.usd ?? "";
    price.dataset.eur = game.eur ?? "";
    return price;
  }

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
      top.appendChild(make("span", "game-tag", `-${game.discount}%`));
      top.appendChild(makeSteamPrice(game));
      const genreLine = [game.genre, game.note].filter(Boolean).join(" \u00b7 ");
      if (genreLine) info.appendChild(make("span", "steam-genre", genreLine));
    } else {
      top.appendChild(make("span", "game-tag", String(index + 1).padStart(2, "0")));
      if (game.battlenetKey) top.appendChild(makeBattlenetBadge());
      if (game.genre) info.appendChild(make("span", "humble-genre", game.genre));
    }

    tile.append(top, info);
    return tile;
  }

  function fillGameGrid(container, games, kind) {
    container.replaceChildren(...(games ?? []).map((game, index) => createGameTile(game, kind, index)));
  }

  /** The extra sections under the countdowns: 70%, 50%, biggest discount ever, first discounts. */
  function fillDealGroups(groups) {
    const sections = [];
    for (const group of groups) {
      if (!group.games?.length) continue;

      const section = make("div", "deal-group");
      section.appendChild(make("p", "section-title", group.title));
      if (group.about) section.appendChild(make("p", "section-about", group.about));

      const grid = make("div", "game-grid");
      fillGameGrid(grid, group.games, "steam");
      section.appendChild(grid);
      sections.push(section);
    }
    byId("deal-groups").replaceChildren(...sections);
  }

  function fillStores(stores) {
    const tiles = (stores ?? []).map((store) => {
      const tile = makeLink("store", store.url);
      const count = make("span", "store-count", Number(store.count).toLocaleString("en-US"));
      count.appendChild(make("small", "", "deals"));
      tile.append(make("span", "store-name", store.name), count);
      return tile;
    });
    byId("store-grid").replaceChildren(...tiles);
  }

  window.dealium.tiles = { fillGameGrid, fillDealGroups, fillStores };
})();
