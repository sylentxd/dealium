// Refreshes site/data.json: Steam deals (90%+ off, with real USD and EUR prices)
// and this month's Humble Choice games. Needs Node 18+ (built-in fetch), no packages.
//
// Anything that fails is skipped and the previous data is kept, so a broken
// endpoint never wipes the page. Unofficial Steam/Humble endpoints can change.

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const DATA_PATH = new URL("site/data.json", ROOT);
const MANUAL_PATH = new URL("humble.manual.json", ROOT);

const MIN_DISCOUNT = Number(process.env.MIN_DISCOUNT ?? 90);
const MAX_DEALS = Number(process.env.MAX_DEALS ?? 8);
const CC_EUR = process.env.STEAM_CC_EUR ?? "de"; // country code used for euro prices
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log("[update]", ...a);
const warn = (...a) => console.warn("[update] WARNING:", ...a);

async function http(url, { json = false, tries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9" },
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      return json ? await res.json() : await res.text();
    } catch (err) {
      lastErr = err;
      await sleep(1500 * (i + 1));
    }
  }
  throw new Error(`${url} -> ${lastErr?.message}`);
}

const decode = (s) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[\u2122\u00ae]/g, "")
    .trim();

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[\u2122\u00ae:'\u2019\-\u2013\u2014,.!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// ---------------------------------------------------------------- Steam ----

async function steamPrice(appid, cc) {
  const j = await http(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=${cc}&filters=price_overview`,
    { json: true }
  );
  const po = j?.[appid]?.data?.price_overview;
  return po ? { final: po.final / 100, discount: po.discount_percent } : null;
}

async function steamGenres(appid) {
  const j = await http(
    `https://store.steampowered.com/api/appdetails?appids=${appid}&cc=us&l=english&filters=genres`,
    { json: true }
  );
  const list = j?.[appid]?.data?.genres ?? [];
  return list
    .slice(0, 2)
    .map((g) => g.description.toLowerCase())
    .join(", ");
}

// Walks Steam's "on sale" search (best reviewed first) and collects games at MIN_DISCOUNT or more.
async function findDiscounted() {
  const found = [];
  const seen = new Set();
  for (let start = 0; start < 2000 && found.length < MAX_DEALS * 2; start += 100) {
    const qs = new URLSearchParams({
      query: "",
      start: String(start),
      count: "100",
      specials: "1",
      category1: "998", // games only (no DLC, software, etc.)
      sort_by: "Reviews_DESC",
      cc: "us",
      l: "english",
      infinite: "1",
    });
    const j = await http(`https://store.steampowered.com/search/results/?${qs}`, { json: true });
    const html = j.results_html ?? "";
    if (!html) break;
    const rows = html.match(/<a\b[^>]*class="[^"]*search_result_row[^"]*"[^>]*>[\s\S]*?<\/a>/g) ?? [];
    for (const row of rows) {
      const appid = /data-ds-appid="(\d+)"/.exec(row)?.[1];
      if (!appid || seen.has(appid)) continue;
      const disc = Number(
        /data-discount="(\d+)"/.exec(row)?.[1] ?? /discount_pct">-(\d+)%/.exec(row)?.[1] ?? 0
      );
      const title = /<span class="title">([^<]*)<\/span>/.exec(row)?.[1];
      if (!title || disc < MIN_DISCOUNT) continue;
      seen.add(appid);
      found.push({ appid: Number(appid), title: decode(title) });
    }
    if (start + 100 >= (j.total_count ?? 0)) break;
    await sleep(1000);
  }
  return found;
}

async function updateSteamDeals(existing) {
  const known = new Map((existing ?? []).map((d) => [d.appid, d]));
  const candidates = await findDiscounted();
  log(`Steam: ${candidates.length} candidates at ${MIN_DISCOUNT}%+ off`);
  const out = [];
  for (const c of candidates) {
    if (out.length >= MAX_DEALS) break;
    try {
      const usd = await steamPrice(c.appid, "us");
      await sleep(700);
      const eur = await steamPrice(c.appid, CC_EUR);
      await sleep(700);
      if (!usd || !eur || usd.discount < MIN_DISCOUNT) continue;
      let genre = known.get(c.appid)?.genre;
      if (!genre) {
        genre = await steamGenres(c.appid);
        await sleep(700);
      }
      out.push({
        appid: c.appid,
        title: c.title,
        discount: usd.discount,
        usd: usd.final,
        eur: eur.final,
        genre,
      });
    } catch (err) {
      warn(`skipping ${c.title}: ${err.message}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Humble ----

const findKey = (node, key) => {
  if (node && typeof node === "object") {
    if (key in node) return node[key];
    for (const v of Object.values(node)) {
      const r = findKey(v, key);
      if (r !== undefined) return r;
    }
  }
  return undefined;
};

async function scrapeHumble() {
  const html = await http("https://www.humblebundle.com/membership");
  const m = /<script[^>]*id="webpack-monthly-product-data"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error("monthly data not found (layout changed, or the request was blocked)");
  const gameData = findKey(JSON.parse(m[1]), "game_data");
  if (!gameData || typeof gameData !== "object") throw new Error("game_data missing");
  const titles = Object.values(gameData)
    .map((g) => g?.title)
    .filter(Boolean);
  if (titles.length < 3) throw new Error(`only ${titles.length} titles found`);
  return titles.slice(0, 12).map((title) => ({ title: decode(title) }));
}

async function manualHumble() {
  if (!existsSync(MANUAL_PATH)) return null;
  const m = JSON.parse(await readFile(MANUAL_PATH, "utf8"));
  if (!Array.isArray(m.games) || m.games.length === 0) return null;
  return {
    label: m.label,
    games: m.games.map((g) => (typeof g === "string" ? { title: g } : g)),
  };
}

async function steamAppId(title) {
  const j = await http(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=us`,
    { json: true }
  );
  const items = (j.items ?? []).filter((i) => i.type === "app");
  const t = norm(title);
  const hit =
    items.find((i) => norm(i.name) === t) ?? items.find((i) => norm(i.name).startsWith(t));
  return hit?.id ?? null;
}

// Label for the bundle that is live right now (a new one starts on the first Tuesday, 10:00 Pacific).
function ptBehindUtcMin(ms) {
  const floored = Math.floor(ms / 60000) * 60000;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(new Date(floored));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return (floored - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)) / 60000;
}
function ptToUtc(y, m, d, h) {
  const guess = Date.UTC(y, m, d, h);
  const t = guess + ptBehindUtcMin(guess) * 60000;
  return guess + ptBehindUtcMin(t) * 60000;
}
function currentChoiceLabel(now = Date.now()) {
  const d = new Date(now);
  for (let k = 0; k >= -1; k--) {
    const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1));
    const day = 1 + ((2 - first.getUTCDay() + 7) % 7);
    const t = ptToUtc(first.getUTCFullYear(), first.getUTCMonth(), day, 10);
    if (t <= now) {
      return first.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    }
  }
  return undefined;
}

async function updateHumble(existing) {
  let source;
  try {
    source = { games: await scrapeHumble() };
    log(`Humble: scraped ${source.games.length} games`);
  } catch (err) {
    warn(`Humble scrape failed: ${err.message}`);
    source = await manualHumble();
    if (source) log(`Humble: using humble.manual.json (${source.games.length} games)`);
  }
  if (!source) return null;

  const known = new Map((existing?.games ?? []).map((g) => [norm(g.title), g]));
  const games = [];
  for (const g of source.games) {
    const prev = known.get(norm(g.title));
    let appid = prev?.appid ?? g.appid ?? null;
    let note = prev?.note ?? g.note;
    try {
      if (!appid) {
        appid = await steamAppId(g.title);
        await sleep(700);
      }
      if (appid && !note) {
        note = await steamGenres(appid);
        await sleep(700);
      }
    } catch (err) {
      warn(`could not look up ${g.title}: ${err.message}`);
    }
    const entry = { appid, title: g.title, note: note ?? "" };
    if (prev?.bnet || g.bnet) entry.bnet = true;
    games.push(entry);
  }
  return { label: source.label ?? currentChoiceLabel(), games };
}

// ------------------------------------------------------------------ main ----

const data = JSON.parse(await readFile(DATA_PATH, "utf8"));
const snapshot = (d) => JSON.stringify({ ...d, updated: undefined });
const before = snapshot(data);

try {
  const deals = await updateSteamDeals(data.steamDeals);
  if (deals.length >= 3) data.steamDeals = deals;
  else warn(`only ${deals.length} Steam deals found, keeping the previous list`);
} catch (err) {
  warn(`Steam update failed: ${err.message}`);
}

try {
  const humble = await updateHumble(data.humble);
  if (humble && humble.games.length >= 3) data.humble = humble;
  else warn("no usable Humble data, keeping the previous list");
} catch (err) {
  warn(`Humble update failed: ${err.message}`);
}

if (snapshot(data) !== before) {
  data.updated = new Date().toISOString();
  await writeFile(DATA_PATH, JSON.stringify(data, null, 2) + "\n");
  log("data.json updated");
} else {
  log("nothing changed");
}
