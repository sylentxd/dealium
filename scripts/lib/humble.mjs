// This month's Humble Choice games.
// Humble has no public API, so we read the membership page. If that fails (the page
// changed, or Humble blocked the request) we fall back to humble.manual.json.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { paths } from "./config.mjs";
import { http } from "./http.mjs";
import { sleep, log, warn, decodeHtml, normalizeTitle } from "./util.mjs";
import { steamInfo, findSteamAppId } from "./steam.mjs";
import { pickCoverImage, firstWorkingImage } from "./images.mjs";

// --- Reading the Humble page -------------------------------------------------

function findKey(node, key) {
  if (node && typeof node === "object") {
    if (key in node) return node[key];
    for (const value of Object.values(node)) {
      const found = findKey(value, key);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

async function scrapeHumblePage() {
  const html = await http("https://www.humblebundle.com/membership");
  const script = /<script[^>]*id="webpack-monthly-product-data"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!script) throw new Error("monthly data not found (layout changed, or the request was blocked)");

  const gameData = findKey(JSON.parse(script[1]), "game_data");
  if (!gameData || typeof gameData !== "object") throw new Error("game_data missing");

  const titles = Object.values(gameData).map((game) => game?.title).filter(Boolean);
  if (titles.length < 3) throw new Error(`only ${titles.length} titles found`);
  return titles.slice(0, 12).map((title) => ({ title: decodeHtml(title) }));
}

/** The hand-written fallback list, or null when it is empty. */
async function readManualList() {
  if (!existsSync(paths.humbleManual)) return null;
  const manual = JSON.parse(await readFile(paths.humbleManual, "utf8"));
  if (!Array.isArray(manual.games) || manual.games.length === 0) return null;
  return {
    label: manual.label,
    games: manual.games.map((game) => (typeof game === "string" ? { title: game } : game)),
  };
}

// --- Which month is it? -------------------------------------------------------
// A new bundle starts on the first Tuesday of the month at 10:00 Pacific time.

function pacificMinutesBehindUtc(ms) {
  const wholeMinute = Math.floor(ms / 60000) * 60000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  }).formatToParts(new Date(wholeMinute));
  const p = Object.fromEntries(parts.map((part) => [part.type, Number(part.value)]));
  return (wholeMinute - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)) / 60000;
}

function pacificToUtc(year, month, day, hour) {
  const guess = Date.UTC(year, month, day, hour);
  const firstTry = guess + pacificMinutesBehindUtc(guess) * 60000;
  return guess + pacificMinutesBehindUtc(firstTry) * 60000;
}

/** "December 2026": the bundle that is live at `now`. */
export function currentChoiceLabel(now = Date.now()) {
  const today = new Date(now);
  for (let monthsAhead = 0; monthsAhead >= -1; monthsAhead--) {
    const firstOfMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthsAhead, 1));
    const daysToTuesday = (2 - firstOfMonth.getUTCDay() + 7) % 7;
    const drop = pacificToUtc(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth(), 1 + daysToTuesday, 10);
    if (drop <= now) {
      return firstOfMonth.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    }
  }
  return undefined;
}

// --- Putting it together --------------------------------------------------------

/**
 * Returns { label, games } for this month, or null when nothing usable was found.
 * Games already in `previous` keep their stored app id, genre, image and Battle.net badge.
 */
export async function refreshHumble(previous) {
  let source;
  try {
    source = { games: await scrapeHumblePage() };
    log(`Humble: read ${source.games.length} games from the page`);
  } catch (error) {
    warn(`Humble page failed: ${error.message}`);
    source = await readManualList();
    if (source) log(`Humble: using humble.manual.json (${source.games.length} games)`);
  }
  if (!source) return null;

  const previousByTitle = new Map((previous?.games ?? []).map((game) => [normalizeTitle(game.title), game]));
  const games = [];

  for (const wanted of source.games) {
    const before = previousByTitle.get(normalizeTitle(wanted.title));
    let appid = before?.appid ?? wanted.appid ?? null;
    let genre = before?.genre ?? wanted.genre;
    const image = await firstWorkingImage(before?.image);   // a stored picture that still loads
    let steamImage = null;

    try {
      if (!appid) {
        appid = await findSteamAppId(wanted.title, normalizeTitle);
        await sleep(700);
      }
      if (appid && (!genre || !image)) {
        const info = await steamInfo(appid);
        await sleep(700);
        genre = genre || info.genre;
        steamImage = info.image;
      }
    } catch (error) {
      warn(`could not look up ${wanted.title}: ${error.message}`);
    }

    const game = { appid, title: wanted.title, genre: genre ?? "" };
    const cover = image ?? (await pickCoverImage(game, steamImage));
    if (cover) game.image = cover;
    if (before?.battlenetKey || wanted.battlenetKey) game.battlenetKey = true;
    games.push(game);
  }

  return { label: source.label || currentChoiceLabel(), games };
}
