// Small helpers used by the other files.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const log = (...args) => console.log("[update]", ...args);
export const warn = (...args) => console.warn("[update] WARNING:", ...args);

/** Turn "Dead Space&trade; &amp; more" into "Dead Space & more". */
export function decodeHtml(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&trade;|&reg;|[\u2122\u00ae]/g, "")   // trademark signs
    .trim();
}

/** Lower-case a title and strip punctuation, so "DOOM: The Dark Ages" matches "Doom The Dark Ages". */
export function normalizeTitle(title) {
  return title
    .toLowerCase()
    .replace(/[\u2122\u00ae:'\u2019\-\u2013\u2014,.!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
