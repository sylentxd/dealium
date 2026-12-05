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

  /**
   * Only web addresses (and addresses on this site) are used as links; anything else
   * (e.g. "javascript:" from broken data) becomes a link that goes nowhere.
   */
  function safeUrl(href) {
    // file: only for the page opened by double-click, whose own files are file: addresses.
    const allowed = location.protocol === "file:" ? ["https:", "http:", "file:"] : ["https:", "http:"];
    try {
      const url = new URL(href, location.href);
      return allowed.includes(url.protocol) ? url.href : "#";
    } catch {
      return "#";
    }
  }

  /** A link that opens in a new tab. */
  function makeLink(className, href) {
    const link = make("a", className);
    link.href = safeUrl(href);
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

  /** "Dec 4, 2026" in the visitor's own format; "" for a missing or broken date. */
  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  /** True when the value is a date the browser can read. */
  const isDate = (value) => !Number.isNaN(Date.parse(value));

  Object.assign(window.dealium, { byId, pad2, make, makeLink, safeUrl, memory, formatDate, isDate });
})();
