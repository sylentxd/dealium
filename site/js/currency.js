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

  /** Write the right price into every .steam-price on the page. */
  function apply() {
    for (const price of document.querySelectorAll(".steam-price")) {
      const eur = parseFloat(price.dataset.eur);
      const usd = parseFloat(price.dataset.usd);

      const missingEuro = currency === "EUR" && Number.isNaN(eur);
      price.classList.toggle("steam-price--no-euro", missingEuro);
      price.title = missingEuro ? "No euro price from Steam yet: run scripts/verify-deals.mjs" : "";

      if (missingEuro) price.textContent = "price unknown";
      else if (currency === "EUR") price.textContent = formats.EUR.format(eur);
      else price.textContent = Number.isNaN(usd) ? "price unknown" : formats.USD.format(usd);
    }

    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.currency === currency));
    }
    for (const note of document.querySelectorAll("[data-currency-note]")) {
      note.textContent = currency === "EUR"
        ? "Prices are Steam\u2019s own. \u201cprice unknown\u201d means Steam\u2019s euro price has not been fetched yet."
        : "Prices in USD.";
    }
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      currency = button.dataset.currency;
      memory.set("currency", currency);
      apply();
    });
  }

  window.dealium.currency = { apply };
})();
