import { readFile, writeFile } from "node:fs/promises";
import { paths } from "./config.mjs";

export async function readData() {
  return JSON.parse(await readFile(paths.dataJson, "utf8"));
}

/**
 * Write data.json (what the page loads) and data.js (a copy for opening the page by double-click,
 * where browsers do not allow loading data.json).
 */
export async function writeData(data) {
  const json = JSON.stringify(data, null, 2);
  await writeFile(paths.dataJson, json + "\n");
  await writeFile(
    paths.dataJs,
    "// Generated from data.json by scripts/update-data.mjs. Do not edit by hand.\n" +
      `window.DEALIUM_DATA = ${json};\n`
  );
}

/** Every Steam deal section on the page: percent sections, price sections, history sections. */
export const steamDealGroups = (data) => [
  ...(data.dealTiers ?? []),
  ...(data.priceGroups ?? []),
  ...(data.historicalDeals ?? []),
];

/**
 * True when the game's price today is at or below Steam's lowest on record (game.low), in every
 * currency where both are known: what "Biggest discount ever" promises ("cheaper than ever") and
 * what the tile labels "lowest ever". Without a record to compare with, true (nothing to go on).
 */
export function isLowestEver(game) {
  const atOrBelow = (now, low) => now == null || low == null || now <= low + 0.005;
  return !game.low || (atOrBelow(game.usd, game.low.usd) && atOrBelow(game.eur, game.low.eur));
}

/**
 * Keep only the games really at their lowest price ever in "Biggest discount ever". A deep
 * discount isn't enough: the same percentage off a higher full price can cost more than before.
 */
export function keepLowestEver(data, report = () => {}) {
  const group = (data.historicalDeals ?? []).find((item) => item.id === "biggest-ever");
  if (!group) return;
  group.games = (group.games ?? []).filter((game) => {
    if (isLowestEver(game)) return true;
    report(game);
    return false;
  });
}

/** Same shape without the timestamp, to tell whether anything really changed. */
export const fingerprint = (data) => JSON.stringify({ ...data, updated: undefined });
