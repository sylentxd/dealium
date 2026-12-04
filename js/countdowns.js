/* dealium: countdowns.js
   The two big timers (Steam sale, Humble Choice) and the time zone picker under each. */

(() => {
  "use strict";
  const { byId, pad2, make, memory, TIME_ZONES, nextHumbleDrop, formatTargetTime } = window.dealium;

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
          for (const number of Object.values(numbers)) number.textContent = "--";
        } else {
          let seconds = Math.max(0, Math.floor(msLeft / 1000));
          const days = Math.floor(seconds / 86400);  seconds -= days * 86400;
          const hours = Math.floor(seconds / 3600);  seconds -= hours * 3600;
          const minutes = Math.floor(seconds / 60);  seconds -= minutes * 60;
          numbers.days.textContent = pad2(days);
          numbers.hours.textContent = pad2(hours);
          numbers.minutes.textContent = pad2(minutes);
          numbers.seconds.textContent = pad2(seconds);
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

  /** The sale running now, otherwise the next one listed. */
  function pickSteamSale(now) {
    let live = null;
    let next = null;
    for (const sale of steamSales) {
      const start = Date.parse(sale.start);
      const end = Date.parse(sale.end);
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

  function update() {
    const now = Date.now();

    if (steamSales === null) {
      steam.show(null, 0, "");
    } else {
      const pick = pickSteamSale(now);
      if (!pick) {
        steam.show(null, 0, "no sale scheduled");
      } else {
        byId("steam-name").textContent = pick.sale.name;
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

  window.dealium.countdowns = {
    /** Called once data.json has loaded. */
    setSteamSales(sales) {
      steamSales = sales ?? [];
      update();
    },
  };
})();
