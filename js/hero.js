/* dealium: hero.js
   The big picture at the top of the main page: five of today's best Steam deals, one at a time. It moves
   on by itself every few seconds until you point at it, pick one, or have asked for less motion. */

(() => {
  "use strict";
  const { byId, make, makeLink, steamAppUrl, gamePageUrl, heroImageUrl, tiles, currency } = window.dealium;

  const SHOWN = 5;
  const POOL = 20;               // picked at random from this many of the best known, so it differs per visit
  const LOWEST_DISCOUNT = 75;
  const NEXT_AFTER_MS = 8000;

  const box = byId("hero");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  function pick(games) {
    const good = [...new Map(games.map((game) => [game.appid, game])).values()]
      .filter((game) => game.appid && game.discount >= LOWEST_DISCOUNT && game.review?.percent >= 80)
      .sort((a, b) => (b.review.count ?? 0) - (a.review.count ?? 0))
      .slice(0, POOL);
    return good.map((game) => [Math.random(), game]).sort((a, b) => a[0] - b[0]).slice(0, SHOWN).map(([, game]) => game);
  }

  function makeText(game) {
    const text = make("div", "hero-text");
    const count = Number(game.review.count);
    const reviews = count > 0 ? `${game.review.percent}% of ${count.toLocaleString("en-US")} reviews like it` : `${game.review.percent}% of reviews like it`;

    const steam = makeLink("hero-button hero-button--main", steamAppUrl(game.appid));
    steam.append(tiles.makeSteamPrice({ usd: game.usd, eur: game.eur }), make("span", "", "on Steam"));
    const details = make("a", "hero-button", "Details");
    details.href = gamePageUrl(game.appid);
    const buy = make("div", "hero-buy");
    buy.append(make("span", "game-tag", `-${game.discount}%`), steam, details);

    text.append(make("p", "hero-kicker", "Top deal right now"), make("h2", "hero-title", game.title),
      make("p", "hero-facts", ["★ " + reviews, game.genre].filter(Boolean).join(" · ")), buy);
    return text;
  }

  function show(games) {
    const picks = pick(games);
    box.hidden = picks.length === 0;
    if (box.hidden) return;

    const inner = make("div", "hero-inner");
    const row = make("div", "hero-picks");
    const art = [];              // each game's big picture, loaded when it's nearly its turn
    let now = -1;
    let stopped = calm.matches;

    const loadArt = (index) => {
      if (art[index]) return art[index];
      const game = picks[index];
      art[index] = tiles.makeFallbackImage("hero-art", [heroImageUrl(game.appid), ...tiles.coverImageUrls(game)]);
      art[index].loading = "eager";
      box.prepend(art[index]);
      return art[index];
    };

    function turnTo(index) {
      now = index;
      loadArt(index);
      art.forEach((image, i) => image.classList.toggle("hero-art--on", i === index));
      inner.replaceChildren(makeText(picks[index]), row);
      buttons.forEach((button, i) => {
        if (i === index) button.setAttribute("aria-current", "true"); else button.removeAttribute("aria-current");
      });
      currency.apply();
      if (!stopped) loadArt((index + 1) % picks.length);
    }

    const buttons = picks.map((game, index) => {
      const button = make("button", "hero-pick");
      button.type = "button";
      button.title = game.title;
      button.setAttribute("aria-label", `Show ${game.title}`);
      const cover = tiles.makeFallbackImage("", tiles.coverImageUrls(game));
      cover.loading = "eager";
      button.appendChild(cover);
      button.addEventListener("click", () => { stopped = true; turnTo(index); button.focus(); });
      return button;
    });
    row.append(...buttons);
    box.replaceChildren(inner);
    turnTo(0);

    setInterval(() => {
      if (stopped || document.hidden || box.matches(":hover, :focus-within") || box.getBoundingClientRect().bottom < 0) return;
      turnTo((now + 1) % picks.length);
    }, NEXT_AFTER_MS);

    // The bar at the top is see-through while it's over the picture.
    const update = () => document.documentElement.classList.toggle("over-hero", window.scrollY < 60);
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  window.dealium.hero = { show };
})();
