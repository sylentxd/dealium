/* Dealium: preview.js
   Hover a game tile for a moment (with a mouse) and a card opens beside it: developer and release
   year, Steam's short description, a few tags and two screenshots. It comes from the same helper
   as the game page (wishlist.game), once per game per visit; nothing opens if the helper is not
   set up or does not answer. Touch screens skip this: a tap opens the game. */

(() => {
  "use strict";
  const { make, wishlist, currency } = window.dealium;
  if (!wishlist?.enabled || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

  const OPEN_AFTER_MS = 550;     // how long the pointer rests on a tile before the card opens
  const GAP = 12;                // space between the tile and the card, in pixels
  const answers = new Map();     // appid → Promise of the helper's answer (or null)

  const card = make("div", "game-preview");
  card.setAttribute("role", "tooltip");
  card.hidden = true;
  document.body.appendChild(card);

  let currentTile = null;
  let openTimer = 0;

  /** The Steam app id a tile leads to: store.steampowered.com/app/440/ or game.html?app=440. */
  function appidOf(tile) {
    const match = /[/?&]app[/=](\d+)/.exec(tile.getAttribute("href") ?? "");
    return match ? Number(match[1]) : null;
  }

  const fetchInfo = (appid) => {
    if (!answers.has(appid)) answers.set(appid, wishlist.game(appid, currency?.current?.() ?? "EUR").catch(() => null));
    return answers.get(appid);
  };

  function fill(info, title) {
    const parts = [make("p", "game-preview-title", info.name || title)];

    const year = info.released ? new Date(info.released).getFullYear() : null;
    const when = info.comingSoon ? (info.releaseNote || "Coming soon") : year;
    const by = [(info.developers ?? []).slice(0, 2).join(", "), when, info.earlyAccess ? "Early Access" : ""]
      .filter(Boolean).join(" · ");
    if (by) parts.push(make("p", "game-preview-meta", by));

    if (info.description) parts.push(make("p", "game-preview-text", info.description));

    const tags = (info.tags ?? []).slice(0, 5);
    if (tags.length) {
      const row = make("p", "game-preview-tags");
      for (const tag of tags) row.appendChild(make("span", "game-preview-tag", tag));
      parts.push(row);
    }

    const shots = (info.screenshots ?? []).slice(0, 2);
    if (shots.length) {
      const row = make("div", "game-preview-shots");
      for (const url of shots) {
        const image = make("img", "game-preview-shot");
        image.src = url;
        image.alt = "";
        image.loading = "eager";
        image.addEventListener("error", () => image.remove());
        row.appendChild(image);
      }
      parts.push(row);
    }
    card.replaceChildren(...parts);
  }

  /** Beside the tile: right if there is room, otherwise left, otherwise underneath. */
  function place(tile) {
    const box = tile.getBoundingClientRect();
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    let left;
    let top;
    if (box.right + GAP + width <= window.innerWidth - 8) {
      left = box.right + GAP;
      top = box.top;
    } else if (box.left - GAP - width >= 8) {
      left = box.left - GAP - width;
      top = box.top;
    } else {
      left = box.left;
      top = box.bottom + GAP;
    }
    top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    card.style.left = `${Math.round(left + window.scrollX)}px`;
    card.style.top = `${Math.round(top + window.scrollY)}px`;
  }

  async function open(tile) {
    const appid = appidOf(tile);
    if (!appid) return;
    const info = await fetchInfo(appid);
    if (currentTile !== tile || !info) return;      // moved on, or nothing to show
    fill(info, tile.querySelector(".game-title")?.textContent ?? "");
    card.hidden = false;
    place(tile);
    card.classList.add("game-preview--open");
  }

  function close() {
    clearTimeout(openTimer);
    currentTile = null;
    card.classList.remove("game-preview--open");
    card.hidden = true;
  }

  document.addEventListener("pointerover", (event) => {
    if (event.pointerType && event.pointerType !== "mouse") return;
    const tile = event.target.closest?.("a.game:not(.game--epic)");
    if (tile === currentTile) return;
    close();
    if (!tile || !appidOf(tile)) return;
    currentTile = tile;
    openTimer = setTimeout(() => open(tile), OPEN_AFTER_MS);
  });

  // An open ⋯ menu, a click, scrolling or Escape all close the card.
  document.addEventListener("pointerdown", close);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
  window.addEventListener("scroll", () => { if (!card.hidden) close(); }, { passive: true });
  document.addEventListener("toggle", (event) => { if (event.target.open) close(); }, true);
})();
