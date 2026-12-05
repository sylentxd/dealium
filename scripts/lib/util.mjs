// Small helpers used by the other files.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const log = (...args) => console.log("[update]", ...args);
export const warn = (...args) => console.warn("[update] WARNING:", ...args);

/** A character from its number, or "" for numbers that are not characters. */
function fromCode(code) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

/**
 * Turn "Dead Space&trade; &amp; more" into "Dead Space & more".
 * "&amp;" is decoded last, so text that was encoded twice ("&amp;#39;") is only decoded once.
 */
export function decodeHtml(text) {
  return String(text ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => fromCode(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => fromCode(Number(code)))
    .replace(/&trade;|&reg;|[\u2122\u00ae]/g, "")   // trademark signs
    .replace(/&amp;/g, "&")
    .trim();
}

/** Lower-case a title and strip punctuation, so "DOOM: The Dark Ages" matches "Doom The Dark Ages". */
export function normalizeTitle(title) {
  return String(title ?? "")
    .toLowerCase()
    .replace(/[\u2122\u00ae:'\u2019\-\u2013\u2014,.!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
