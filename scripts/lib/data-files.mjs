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

/** Same shape without the timestamp, to tell whether anything really changed. */
export const fingerprint = (data) => JSON.stringify({ ...data, updated: undefined });
