/* dealium: countdowns.js
   The two big timers (Steam sale, Humble Choice) and the time zone picker under each. */

(() => {
  "use strict";
  const { byId, pad2, make, memory, TIME_ZONES, nextHumbleDrop, formatTargetTime } = window.dealium;

  /**
   * Write a number one character per fixed-width box (.digit), so a narrow "1" and a wide "8" take
   * the same space and nothing moves while the countdown ticks. Only touches the page when it changed.
   */
  function setDigits(element, text) {
    if (element.dataset.value === text) return;
    element.dataset.value = text;
    element.replaceChildren(...[...text].map((char) => make("span", "digit", char)));
  }

  /**
   * Wire up one countdown card (id "steam" or "humble").
   * Returns { show(msLeft, targetMs, stateText) }.
   */
  function createCountdown(id) {
    const card = byId(id);
    const numbers = {
      days:    card.querySelector('[data-unit="days"]'),
      hours:   card.querySelector('[data-unit="hours"]'),
      minutes: card.querySelector('[data-unit="minutes"]'),
      seconds: card.querySelector('[data-unit="seconds"]'),
    };
    const stateLabel = card.querySelector(".countdown-state");
    const targetLabel = document.querySelector(`[data-target-for="${id}"]`);
    const picker = document.querySelector(`select[data-timezone-for="${id}"]`);

    let targetMs = null;
    let timeZone = "";

    // Fill the time zone picker and restore the last choice.
    for (const zone of TIME_ZONES) {
      const option = make("option", "", zone.label);
      option.value = zone.id;
      picker.appendChild(option);
    }
    const saved = memory.get(`timezone-${id}`);
    if (saved !== null && TIME_ZONES.some((zone) => zone.id === saved)) timeZone = saved;
    picker.value = timeZone;

    const showTargetTime = () => {
      targetLabel.textContent = targetMs ? formatTargetTime(targetMs, timeZone) : "\u00a0";
    };
    picker.addEventListener("change", () => {
      timeZone = picker.value;
      memory.set(`timezone-${id}`, timeZone);
      showTargetTime();
    });

    return {
      /** msLeft = null shows dashes. state = null leaves the label as it is. */
      show(msLeft, newTargetMs, state) {
        if (state !== null && stateLabel.textContent !== state) stateLabel.textContent = state;

        if (msLeft === null) {
          for (const number of Object.values(numbers)) setDigits(number, "--");
        } else {
          let seconds = Math.max(0, Math.floor(msLeft / 1000));
          const days = Math.floor(seconds / 86400);  seconds -= days * 86400;
          const hours = Math.floor(seconds / 3600);  seconds -= hours * 3600;
          const minutes = Math.floor(seconds / 60);  seconds -= minutes * 60;
          setDigits(numbers.days, pad2(days));
          setDigits(numbers.hours, pad2(hours));
          setDigits(numbers.minutes, pad2(minutes));
          setDigits(numbers.seconds, pad2(seconds));
        }

        if (targetMs !== newTargetMs) {
          targetMs = newTargetMs;
          showTargetTime();
        }
      },
    };
  }

  const steam = createCountdown("steam");
  const humble = createCountdown("humble");

  let steamSales = null;   // null until data.json has loaded

  /** The sale running now, otherwise the next one listed. Sales without proper dates are skipped. */
  function pickSteamSale(now) {
    let live = null;
    let next = null;
    for (const sale of steamSales) {
      const start = Date.parse(sale?.start);
      const end = Date.parse(sale?.end);
      if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
      if (now >= start && now < end) {
        if (!live) live = sale;
      } else if (start > now && (!next || start < Date.parse(next.start))) {
        next = sale;
      }
    }
    if (live) return { sale: live, isLive: true };
    if (next) return { sale: next, isLive: false };
    return null;
  }

  /* The banner over the countdowns: in the 24 hours before a sale ("starts in 5h 12m") and its first
     24 hours ("is on"), pointing to the visitor's wishlist. Closing it hides it for that sale and
     that phase, so it comes back once when the sale actually starts. */
  const BANNER_HOURS = 24;
  const BANNER_CLOSED = "saleBannerClosed";      // localStorage: the key of the last banner closed
  const banner = {
    box: byId("sale-banner"),
    text: byId("sale-banner-text"),
    link: byId("sale-banner-link"),
    key: "",
  };

  /** "5h 12m", "12m", "less than a minute". */
  function shortTime(ms) {
    const minutes = Math.floor(ms / 60000);
    if (minutes < 1) return "less than a minute";
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${pad2(minutes % 60)}m` : `${minutes}m`;
  }

  function updateBanner(pick, now) {
    if (!banner.box) return;
    let text = "";
    let key = "";
    if (pick) {
      const name = pick.sale.name || "The Steam sale";
      const start = Date.parse(pick.sale.start);
      const window_ = BANNER_HOURS * 3600000;
      if (!pick.isLive && start - now <= window_) {
        text = `${name} starts in ${shortTime(start - now)}`;
        key = `soon-${pick.sale.start}`;
      } else if (pick.isLive && now - start < window_) {
        text = `${name} is on`;
        key = `live-${pick.sale.start}`;
      }
    }
    if (!key || memory.get(BANNER_CLOSED) === key) {
      banner.box.hidden = true;
      return;
    }
    banner.key = key;
    if (banner.text.textContent !== text) banner.text.textContent = text;

    // With a wishlist: straight to it. Without one: the wishlist page asks for it.
    const wishlist = window.dealium.wishlist;
    const hasList = wishlist?.isSet?.();
    const live = key.startsWith("live-");
    const label = !wishlist?.enabled ? "See the deals on Steam →"
      : hasList ? (live ? "See what’s on sale from your wishlist →" : "Check your wishlist →")
      : "Add your Steam wishlist →";
    const href = wishlist?.enabled ? "wishlist.html" : "https://store.steampowered.com/";
    if (banner.link.textContent !== label) banner.link.textContent = label;
    if (banner.link.getAttribute("href") !== href) banner.link.setAttribute("href", href);
    banner.box.hidden = false;
  }

  byId("sale-banner-close")?.addEventListener("click", () => {
    memory.set(BANNER_CLOSED, banner.key);
    banner.box.hidden = true;
  });

  function update() {
    const now = Date.now();

    if (steamSales === null) {
      steam.show(null, 0, "");
    } else {
      const pick = pickSteamSale(now);
      updateBanner(pick, now);
      if (!pick) {
        steam.show(null, 0, "no sale scheduled");
      } else {
        const name = pick.sale.name || "Steam sale";
        const label = byId("steam-name");
        if (label.textContent !== name) label.textContent = name;
        const start = Date.parse(pick.sale.start);
        const end = Date.parse(pick.sale.end);
        if (pick.isLive) steam.show(end - now, end, "ends in");
        else steam.show(start - now, start, "starts in");
      }
    }

    const drop = nextHumbleDrop(now);
    if (drop) humble.show(drop - now, drop, null);
  }

  update();
  setInterval(update, 1000);

  /**
   * What "Add to calendar" saves for a countdown ("steam" or "humble"), or null when there is nothing.
   * Steam: the whole sale, with a reminder when it starts (or on its last day, when it is already on).
   * Humble: the moment the next bundle comes out.
   */
  function calendarEvent(id, now = Date.now()) {
    if (id === "steam") {
      const pick = steamSales && pickSteamSale(now);
      if (!pick) return null;
      return {
        key: `steam-${pick.sale.start}`,
        title: pick.sale.name || "Steam sale",
        start: Date.parse(pick.sale.start),
        end: Date.parse(pick.sale.end),
        details: "Steam's big sale. Deals on dealium: https://sylentxd.github.io/dealium/",
        url: "https://store.steampowered.com/",
        reminder: pick.isLive ? "last day" : "start",
      };
    }
    const drop = nextHumbleDrop(now);
    if (!drop) return null;
    return {
      key: `humble-${drop}`,
      title: "New Humble Choice bundle",
      start: drop,
      end: drop + 3600000,
      details: "This month's Humble Choice games are out.",
      url: "https://www.humblebundle.com/membership",
      reminder: "start",
    };
  }

  window.dealium.countdowns = {
    calendarEvent,
    /** Called once data.json has loaded. */
    setSteamSales(sales) {
      steamSales = Array.isArray(sales) ? sales : [];
      update();
    },
  };
})();
