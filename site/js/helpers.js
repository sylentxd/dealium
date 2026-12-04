/* dealium: helpers.js
   Tiny shared tools. Every other script reads them from window.dealium. */

window.dealium = {};

(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const pad2 = (n) => String(n).padStart(2, "0");

  /** Create an element: make("span", "game-title", "Dead Space"). */
  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  /** A link that opens in a new tab. */
  function makeLink(className, href) {
    const link = make("a", className);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  /** Remember small choices (currency, time zones) in the browser. */
  const memory = {
    get(key) {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* storage unavailable: fine */ }
    },
  };

  /** "Dec 4, 2026" in the visitor's own format. */
  function formatDate(value) {
    try {
      return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    } catch {
      return "";
    }
  }

  Object.assign(window.dealium, { byId, pad2, make, makeLink, memory, formatDate });
})();
