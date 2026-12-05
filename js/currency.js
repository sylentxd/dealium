/* dealium: currency.js
   The € | $ switch. Every price shown is Steam's own price in that currency; nothing is converted.
   A game with no euro price from Steam yet shows "price unknown" in euro mode. */

(() => {
  "use strict";
  const { memory } = window.dealium;

  const formats = {
    EUR: new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }),
    USD: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }),
  };
  const buttons = [...document.querySelectorAll(".currency-switch button")];

  let currency = memory.get("currency") === "USD" ? "USD" : "EUR";   // euros by default

  let humbleGames = [];

  /** The Humble Choice games, so their full Steam prices can be added up (see applyHumbleValue). */
  function setHumbleGames(games) {
    humbleGames = games ?? [];
    apply();
  }

  /** "Worth €213.24 on Steam at full price" under the Humble list, in the chosen currency. */
  function applyHumbleValue() {
    const line = document.getElementById("humble-value");
    if (!line) return;
    const key = currency === "EUR" ? "fullEur" : "fullUsd";
    const priced = humbleGames.filter((game) => typeof game[key] === "number");
    line.hidden = priced.length === 0;
    if (line.hidden) return;

    const total = priced.reduce((sum, game) => sum + game[key], 0);
    const atLeast = priced.length < humbleGames.length ? "at least " : "";
    line.replaceChildren(
      `${priced.length} games worth ${atLeast}`,
      Object.assign(document.createElement("strong"), { textContent: formats[currency].format(total) }),
      " on Steam at full price."
    );
  }

  /**
   * The line under a Steam price: "lowest ever" when today's price is at or below Steam's lowest on
   * record, otherwise "lowest was €3.99". Hidden when that currency has no record (or no price today).
   */
  function applyLowestPrices() {
    const key = currency === "EUR" ? "Eur" : "Usd";
    for (const line of document.querySelectorAll(".steam-low")) {
      const now = parseFloat(line.dataset[key.toLowerCase()]);
      const low = parseFloat(line.dataset[`low${key}`]);
      line.hidden = Number.isNaN(now) || Number.isNaN(low);
      if (line.hidden) continue;

      const lowest = now <= low + 0.005;
      line.classList.toggle("steam-low--best", lowest);
      line.textContent = lowest ? "lowest ever" : `lowest was ${formats[currency].format(low)}`;
      line.title = lowest
        ? "The lowest price this game has ever had on Steam (price history from isthereanydeal.com)"
        : `It has been cheaper before: the lowest price on Steam so far was ${formats[currency].format(low)} (price history from isthereanydeal.com)`;
    }
  }

  /** Write the right price into every .steam-price on the page. */
  function apply() {
    for (const price of document.querySelectorAll(".steam-price")) {
      const eur = parseFloat(price.dataset.eur);
      const usd = parseFloat(price.dataset.usd);

      const missingEuro = currency === "EUR" && Number.isNaN(eur);
      price.classList.toggle("steam-price--no-euro", missingEuro);
      price.title = missingEuro ? "No euro price from Steam yet: run scripts/verify-deals.mjs" : (price.dataset.tooltip ?? "");

      if (missingEuro) price.textContent = "price unknown";
      else if (currency === "EUR") price.textContent = formats.EUR.format(eur);
      else price.textContent = Number.isNaN(usd) ? "price unknown" : formats.USD.format(usd);
    }

    applyLowestPrices();
    applyHumbleValue();

    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.currency === currency));
    }
    for (const note of document.querySelectorAll("[data-currency-note]")) {
      note.textContent = currency === "EUR"
        ? "Prices in EUR. \u201cprice unknown\u201d means Steam\u2019s EUR price has not been fetched yet."
        : "Prices in USD. \u201cprice unknown\u201d means Steam\u2019s USD price has not been fetched yet.";
    }
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      currency = button.dataset.currency;
      memory.set("currency", currency);
      apply();
      document.dispatchEvent(new CustomEvent("dealium:currency"));   // e.g. re-sort by price
    });
  }

  /** "EUR" or "USD". */
  const current = () => currency;

  window.dealium.currency = { apply, setHumbleGames, current };
})();
