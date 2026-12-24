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
    byId, make, makeLink, safeUrl, isDate, loadData, objectsIn, steamGroupsIn, isOver,
    heroImageUrl, steamAppUrl, QUICK_LINKS, SEARCH_SITES, searchUrl, tiles, currency, wishlist,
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

  /** The game's big picture, faded, behind the top of the page. */
  const makeBackdrop = (appid) => tiles.makeFallbackImage("game-page-backdrop", [heroImageUrl(appid)]);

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

  /** Tags as chips that open Steam's page for that tag. */
  function makeTagLinks(names) {
    const list = make("ul", "game-page-chips game-page-chips--links");
    for (const name of names) {
      const item = make("li");
      const link = makeLink("game-page-chip", `https://store.steampowered.com/tags/en/${encodeURIComponent(name)}/`);
      link.textContent = name;
      item.appendChild(link);
      list.appendChild(item);
    }
    return list;
  }

  // --- Feature icons: simple line icons (24×24, drawn with the text colour) ---------------------

  const ICON_PATHS = {
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 13.5a7 7 0 0 1 4 6.5"/>',
    swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5 14 2h3v3l-4.5 4.5M5 14l-2 2 4 4 2-2"/>',
    split: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 4v13M8 21h8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    gamepad: '<path d="M6 8h12a4 4 0 0 1 4 4v1a4 4 0 0 1-7 2.6L14 15h-4l-1 .6A4 4 0 0 1 2 13v-1a4 4 0 0 1 4-4Z"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r=".5"/><circle cx="18" cy="13.5" r=".5"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6"/>',
    cards: '<rect x="3" y="6" width="12" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v13"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 6.7-6.7M14.7 6.3 13 4.6a4 4 0 0 0-5.6 5.6L3 14.6V18h3.4l4.4-4.4"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18H7Z"/>',
    cast: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M9 10.5a4 4 0 0 1 6 0M11 13a1.5 1.5 0 0 1 2 0"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12L22 7H6"/>',
    captions: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/>',
    pencil: '<path d="M16 3l5 5L8 21H3v-5L16 3Z"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    home: '<path d="M3 11 12 3l9 8M5 9.5V21h14V9.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    vr: '<path d="M3 8h18v8h-5l-2-3h-4l-2 3H3V8Z"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v3"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    sound: '<path d="M4 9h4l5-4v14l-5-4H4V9Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    save: '<path d="M5 3h11l4 4v14H4V3h1Z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2ZM10 21h4"/>',
    dot: '<circle cx="12" cy="12" r="3"/>',
  };

  // First match wins, so the more specific words come first.
  const FEATURE_ICONS = [
    [/\bvr\b|tracked/i, "vr"],
    [/split screen|shared/i, "split"],
    [/pvp/i, "swords"],
    [/co-op/i, "users"],
    [/cross-platform|mmo/i, "globe"],
    [/multi-player|multiplayer/i, "users"],
    [/single-player/i, "user"],
    [/controller/i, "gamepad"],
    [/achievement/i, "trophy"],
    [/trading card|collectible/i, "cards"],
    [/workshop|sdk/i, "wrench"],
    [/level editor/i, "pencil"],
    [/cloud/i, "cloud"],
    [/remote play/i, "cast"],
    [/purchase|dlc|downloadable/i, "cart"],
    [/caption|subtitle|commentary|speech-to-text/i, "captions"],
    [/anti-cheat/i, "shield"],
    [/stats|leaderboard/i, "chart"],
    [/family/i, "home"],
    [/timeline|timed input/i, "clock"],
    [/hdr/i, "sun"],
    [/keyboard/i, "keyboard"],
    [/mouse/i, "mouse"],
    [/sound|volume|narrated|text-to-speech/i, "sound"],
    [/save/i, "save"],
    [/notification/i, "bell"],
    [/text size|color|colour|camera|difficulty/i, "sliders"],
  ];

  // The features worth noticing, each highlighted in its own colour (first match wins).
  const FEATURE_HIGHLIGHTS = [
    [/^steam cloud$/i, "#66c0f4"],                   // sky blue
    [/^full controller support$/i, "#4cd964"],      // green
    [/^steam achievements$/i, "#22d3ee"],           // cyan
    [/^online co-op$/i, "#c084fc"],                 // violet
    [/^cross-platform multiplayer$/i, "#2dd4bf"],   // teal
    [/^remote play together$/i, "#ff8a65"],         // coral
    [/^family sharing$/i, "#f472b6"],               // pink
    [/^steam workshop$/i, "#a3e635"],               // lime
  ];

  const featureHighlight = (name) => FEATURE_HIGHLIGHTS.find(([pattern]) => pattern.test(name))?.[1] ?? null;

  function featureIcon(name) {
    const key = FEATURE_ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? "dot";
    return `<svg class="game-page-chip-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" ` +
      `stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[key]}</svg>`;
  }

  /** Features as quiet chips, each with a small icon for what it is. */
  function makeFeatureChips(names) {
    const list = make("ul", "game-page-chips game-page-chips--quiet");
    // The highlighted ones lead, in Steam's order; the rest follow.
    const sorted = [...names.filter(featureHighlight), ...names.filter((name) => !featureHighlight(name))];
    for (const name of sorted) {
      const chip = make("li", "game-page-chip game-page-chip--icon");
      chip.innerHTML = featureIcon(name);   // a fixed icon from ICON_PATHS, never Steam's text
      chip.append(name);
      const colour = featureHighlight(name);
      if (colour) {
        chip.classList.add("game-page-chip--highlight");
        chip.style.setProperty("--feature-colour", colour);
      }
      list.appendChild(chip);
    }
    return list;
  }

  // Each of Steam's languages and the flag shown with it (assets/flags/<code>.svg).
  const LANGUAGE_FLAGS = {
    "English": "gb", "German": "de", "French": "fr", "Italian": "it", "Korean": "kr",
    "Spanish (Spain)": "es", "Simplified Chinese": "cn", "Traditional Chinese": "tw", "Russian": "ru",
    "Thai": "th", "Japanese": "jp", "Portuguese (Portugal)": "pt", "Polish": "pl", "Danish": "dk",
    "Dutch": "nl", "Finnish": "fi", "Norwegian": "no", "Swedish": "se", "Hungarian": "hu", "Czech": "cz",
    "Romanian": "ro", "Turkish": "tr", "Arabic": "sa", "Portuguese (Brazil)": "br", "Bulgarian": "bg",
    "Greek": "gr", "Ukrainian": "ua", "Spanish (Latin America)": "mx", "Vietnamese": "vn", "Indonesian": "id",
  };

  /** Languages as a wrapping row, each with its flag. */
  function makeLanguageList(names) {
    const list = make("ul", "game-page-language-list");
    for (const name of names) {
      const item = make("li", "game-page-language");
      const code = LANGUAGE_FLAGS[name];
      if (code) {
        const flag = make("img", "game-page-flag");
        flag.src = `assets/flags/${code}.svg`;
        flag.alt = "";
        flag.loading = "lazy";
        item.appendChild(flag);
      }
      item.append(name);
      if (name === "English") item.classList.add("game-page-language--highlight");
      list.appendChild(item);
    }
    return list;
  }

  /** One "label: value" pair of the details list (skipped when there is no value). */
  function addDetail(list, label, value) {
    if (!value || (Array.isArray(value) && !value.length)) return null;
    const dd = make("dd", "", Array.isArray(value) ? value.join(", ") : value);
    list.append(make("dt", "", label), dd);
    return dd;
  }

  const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  /** "3 years ago", "5 months ago", "2 weeks ago", "yesterday" for a past date. */
  function timeAgo(date) {
    const days = Math.round((Date.now() - date.getTime()) / 86400000);
    if (!Number.isFinite(days) || days < 0) return "";
    if (days >= 365) return relativeFormat.format(-Math.floor(days / 365.25), "year");
    if (days >= 30) return relativeFormat.format(-Math.floor(days / 30.44), "month");
    if (days >= 7) return relativeFormat.format(-Math.floor(days / 7), "week");
    return relativeFormat.format(-days, "day");
  }

  /** Steam's review wording to a tier, like a tier list: S (bright blue) down to F (red). */
  const REVIEW_TIERS = {
    "overwhelmingly positive": "s", "very positive": "a", "positive": "b", "mostly positive": "c",
    "mixed": "d", "mostly negative": "e", "negative": "f", "very negative": "f", "overwhelmingly negative": "f",
  };
  const reviewTier = (label) => REVIEW_TIERS[String(label || "").trim().toLowerCase()] || null;

  /** 307000 → "307k", 1250000 → "1.3m", 950 → "950". */
  const shortCount = (n) =>
    new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n).toLowerCase();

  /** "PEGI 18" → "18", "ESRB m" → "17": just the age. Ratings with no age stay as Steam gives them. */
  const ESRB_AGES = { ec: 3, e: 6, e10: 10, t: 13, m: 17, ao: 18 };
  function ageOnly(rating) {
    const digits = /\d+/.exec(rating)?.[0];
    if (digits) return `${digits}+`;
    const code = String(rating).trim().split(/\s+/).pop().toLowerCase().replace(/\W/g, "");
    return ESRB_AGES[code] != null ? `${ESRB_AGES[code]}+` : rating;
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

  // --- Achievements: Steam's list with how many players have each -------------------------------

  const ACHIEVEMENTS_SHOWN = 12;   // the rest behind "Show all"

  /** "12.3%", "0.4%", "<0.1%". */
  const formatPercent = (percent) =>
    percent < 0.1 ? "<0.1%" : `${percent >= 10 ? Math.round(percent) : percent.toFixed(1)}%`;

  /** One achievement: icon, name, description, and the share of players who unlocked it. */
  function makeAchievement(item) {
    const row = make("li", "game-page-achievement");
    const icon = make("img", "game-page-achievement-icon");
    icon.src = safeUrl(item.icon);
    icon.alt = "";
    icon.loading = "lazy";
    const text = make("div", "game-page-achievement-text");
    text.append(make("span", "game-page-achievement-name", item.name),
      make("span", "game-page-achievement-description", item.description));
    if (item.hidden) {
      // A secret one: blurred until clicked, so it isn't spoiled by accident.
      row.classList.add("game-page-achievement--secret");
      row.tabIndex = 0;
      row.title = "Hidden achievement: click to reveal";
      row.setAttribute("role", "button");
      row.setAttribute("aria-label", "Hidden achievement, click to reveal");
      const reveal = () => {
        row.classList.remove("game-page-achievement--secret");
        row.removeAttribute("title");
        row.removeAttribute("role");
        row.removeAttribute("aria-label");
        row.removeAttribute("tabindex");
      };
      row.addEventListener("click", reveal, { once: true });
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); reveal(); }
      });
    }
    row.append(icon, text);
    if (item.percent != null) {
      const rarity = make("span", "game-page-achievement-percent", formatPercent(item.percent));
      rarity.title = `${item.percent.toFixed(1)}% of players have this achievement`;
      if (item.percent < 10) rarity.classList.add("game-page-achievement-percent--rare");
      row.appendChild(rarity);
    }
    return row;
  }

  // A small trophy for the TrueSteamAchievements button (a generic icon, not their logo).
  const TROPHY_ICON = '<svg class="game-page-button-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.35A5 5 0 0 1 13 14.9V18h3v3H8v-3h3v-3.1A5 5 0 0 1 8.35 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.73V7Zm10 0v2.73A2 2 0 0 0 18 8V7h-1Z"/></svg>';

  // Cheevio (cheevio.sylent.eu): the sister site that tracks a player's Steam achievements.
  const CHEEVIO = "https://cheevio.sylent.eu/";

  /**
   * "Track your progress on Cheevio": with the Steam profile given on the wishlist page, straight to
   * this game in that player's Cheevio page; without one, Cheevio's front page (it asks for a profile).
   */
  function makeCheevioLink(appid) {
    const player = wishlist?.steamid?.() || wishlist?.profile?.() || "";
    const href = player ? `${CHEEVIO}?${new URLSearchParams({ u: player, app: String(appid) })}` : CHEEVIO;
    const link = makeLink("game-page-button game-page-button--cheevio", href);
    const mark = make("img", "game-page-button-icon");
    mark.src = `${CHEEVIO}assets/mark/cheevio-mark-for-dark-bg.svg`;
    mark.alt = "";
    link.append(mark, player ? "Your progress on Cheevio ↗" : "Track it on Cheevio ↗");
    link.title = player
      ? "How far you are in this game's achievements, on Cheevio"
      : "Track your achievements on Cheevio (add your Steam profile on the Wishlist page to come straight to this game)";
    return link;
  }

  /** The "Achievements (N)" section: hidden until the helper answers, and left out when there are none. */
  function makeAchievements(appid, title) {
    const list = make("ul", "game-page-achievements");
    const part = block("Achievements", list);
    const links = make("p", "game-page-achievements-links");
    if (title) {
      const tsa = makeLink("game-page-button game-page-button--tsa",
        `https://truesteamachievements.com/searchresults.aspx?search=${encodeURIComponent(title)}`);
      tsa.innerHTML = TROPHY_ICON;
      tsa.append("TrueSteamAchievements ↗");
      links.appendChild(tsa);
    }
    links.appendChild(makeCheevioLink(appid));
    part.appendChild(links);
    part.hidden = true;
    wishlist?.achievements?.(appid).then((items) => {
      if (!items.length) return part.remove();
      part.querySelector(".section-title").textContent = `Achievements (${items.length})`;
      list.replaceChildren(...items.slice(0, ACHIEVEMENTS_SHOWN).map(makeAchievement));
      if (items.length > ACHIEVEMENTS_SHOWN) {
        const more = make("button", "game-page-button game-page-achievements-more", `Show all ${items.length}`);
        more.type = "button";
        // Toggles: "Show all N" adds the rest, "Show less" takes them away again.
        let extra = null;
        more.addEventListener("click", () => {
          if (extra) {
            for (const row of extra) row.remove();
            extra = null;
            more.textContent = `Show all ${items.length}`;
            if (part.getBoundingClientRect().top < 0) part.scrollIntoView({ block: "start" });
          } else {
            extra = items.slice(ACHIEVEMENTS_SHOWN).map(makeAchievement);
            list.append(...extra);
            more.textContent = "Show less";
          }
        });
        links.prepend(more);
      }
      part.hidden = false;
    });
    return part;
  }

  /** The sections built from Steam's answer. */
  function makeSteamDetails(info, appid) {
    const parts = [];
    const about = info.description ? block("About", make("p", "game-page-about", info.description)) : null;

    const list = make("dl", "game-page-details");
    addDetail(list, "Developer", info.developers);
    addDetail(list, "Publisher", info.publishers);
    addDetail(list, "Series", info.franchises);
    const released = info.comingSoon
      ? (info.releaseNote || (info.released ? `Coming ${dateFormat.format(new Date(info.released))}` : "Coming soon"))
      : info.released ? dateFormat.format(new Date(info.released)) : null;
    const releasedCell = addDetail(list, "Released", released && info.earlyAccess ? `${released} (Early Access)` : released);
    const ago = !info.comingSoon && info.released ? timeAgo(new Date(info.released)) : "";
    if (releasedCell && ago) releasedCell.appendChild(make("span", "game-page-ago", ` (${ago})`));
    addDetail(list, "Platforms", [info.platforms?.windows && "Windows", info.platforms?.mac && "macOS",
      info.platforms?.linux && "Linux / SteamOS"].filter(Boolean));
    const deckCell = addDetail(list, "Steam Deck", info.deck);
    if (deckCell) {
      const supported = info.deck === "Verified" || info.deck === "Playable";
      const mark = make("span", `game-page-deck-mark game-page-deck-mark--${supported ? "yes" : "no"}`, supported ? "✓" : "✗");
      mark.setAttribute("aria-hidden", "true");
      if (info.deck === "Playable") mark.classList.add("game-page-deck-mark--partly");
      deckCell.prepend(mark);
    }
    const age = info.ageRating ? ageOnly(info.ageRating) : null;
    const ageCell = addDetail(list, "Age rating", age);
    const years = parseInt(age, 10);
    if (ageCell && years >= 16) {
      // A warning mark for mature ratings: amber for 16+ and 17+, red for 18+.
      const mark = make("span", `game-page-age-mark game-page-age-mark--${years >= 18 ? "adult" : "mature"}`, "!");
      mark.title = years >= 18 ? "Adults only" : "Mature content";
      ageCell.prepend(mark);
    }
    if (info.reviews?.count) {
      // Only Steam's wording is coloured (by tier); the percent and count keep the usual colour.
      const cell = addDetail(list, "All reviews", `, ${info.reviews.percent}% of ${shortCount(info.reviews.count)}`);
      const tier = reviewTier(info.reviews.label);
      cell.classList.add("game-page-reviews");
      cell.prepend(make("span", tier ? `game-page-review-tier game-page-review-tier--${tier}` : "", info.reviews.label));
      // The whole line opens the game's reviews on Steam.
      const link = makeLink("game-page-reviews-link", `https://steamcommunity.com/app/${encodeURIComponent(appid)}/reviews/`);
      link.append(...cell.childNodes);
      cell.appendChild(link);
    }
    const details = list.children.length ? block("Details", list) : null;

    // About on the left, Details beside it on the right (stacked on narrow screens).
    if (about && details) {
      const overview = make("div", "game-page-overview");
      overview.append(about, details);
      parts.push(overview);
    } else if (about || details) {
      parts.push(about || details);
    }
    if (info.tags?.length) parts.push(block("Tags", makeTagLinks(info.tags)));
    parts.push(makeAchievements(appid, info.name));

    if (info.features?.length) parts.push(block("Features", makeFeatureChips(info.features)));

    if (info.languages?.length) {
      const voiced = info.languages.filter((language) => language.audio).map((language) => language.name);
      const text = make("div", "game-page-languages");
      text.append(makeLanguageList(info.languages.map((language) => language.name)));
      if (voiced.length) {
        const audio = make("div", "game-page-languages-audio");
        audio.append(make("span", "game-page-languages-label", "Full audio:"), makeLanguageList(voiced));
        text.append(audio);
      }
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
    container.replaceChildren(...(info ? makeSteamDetails(info, appid) : []));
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
    if (isOver(game)) {   // the sale ended since the last update: the price is not today's any more
      deal.appendChild(make("span", "game-page-ends-date", "This discount has just ended. Steam has today's price."));
      return deal;
    }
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
    return !isOver(game) && game.discount != null && Number.isFinite(Number(game.discount)) ? `${game.discount}% off ${title}` : title;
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
    page.replaceChildren(makeBackdrop(appid), hero, makeGameplay(appid, title), steam, makeStoreSearch(title));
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
    page.replaceChildren(makeBackdrop(appid), hero, steam);
    // Its name comes from Steam: the gameplay videos follow once it is known.
    fillSteamDetails(steam, appid).then((details) => {
      if (details?.name) hero.after(makeGameplay(appid, details.name));
      groupMedia();
    });
  }

  /** A broken link, or no data at all. */
  function showProblem(heading, text) {
    document.title = "Something is missing | Dealium";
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

  // Cheevio's "Deal Hunter": opened 5 different game pages in one tab session.
  // The visited app ids live in sessionStorage, so the count resets when the tab closes.
  try {
    const seen = JSON.parse(sessionStorage.getItem("dealiumGamePages") ?? "[]");
    if (!seen.includes(appid)) {
      seen.push(appid);
      sessionStorage.setItem("dealiumGamePages", JSON.stringify(seen));
      if (seen.length >= 5) window.dealium.cheevioFeat?.("deal-hunter");
    }
  } catch { /* storage unavailable: no achievement, nothing else changes */ }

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
