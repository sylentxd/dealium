# dealium

dealium is a one-page website that shows game deals on a black, minimal background:

- a countdown to the next **Steam sale** and to the next **Humble Choice** bundle
- Steam games that are **90%, 70% and 50% off**, with real euro and dollar prices
- games at their **biggest discount ever**, and new games on their **first discount**
- this month's **Humble Choice** games
- games that are **free to keep on the Epic Games Store** right now, and the next ones
- a list of game **stores** with how many deals each has

Once it is set up, it **updates itself every 6 hours**. You don't have to do anything.

---

## 1. Look at it on your computer

Open the `site` folder and double-click `index.html`. That's it.

(Game cover images need an internet connection, because they load from Steam.)

---

## 2. Put it online for free (about 10 minutes)

You need a free GitHub account. GitHub will host the page and run the automatic updates.

1. On github.com, click **New repository**. Give it any name (for example `dealium`) and make it **Public**.
2. Upload **everything** in this folder, keeping the folders as they are.
   Make sure the hidden `.github` folder is uploaded too: it contains the automatic updater.
3. In your repository, go to **Settings → Pages**. Under **Source**, choose **GitHub Actions**.
4. Go to the **Actions** tab, click **Update data and deploy**, then **Run workflow**.
5. Wait for the green tick (a few minutes). Your site is now at
   `https://YOUR-GITHUB-NAME.github.io/YOUR-REPOSITORY-NAME/`

From now on it refreshes itself every 6 hours, and every time you change a file in the repository.

---

## 3. How it keeps itself up to date

Every 6 hours GitHub runs three small programs, in this order:

| Step | What it does |
| --- | --- |
| **Self-test** | Quick check that the code still works. |
| **Refresh** | Asks Steam which games are on sale, best reviewed first, and picks 16 games for each section (90%, 70%, 50% off). Also reads this month's Humble Choice games, and Steam's review score for every game (the stars on each tile), when each discount ends (the "ends in" tag), what the Humble Choice games cost on Steam at full price, how many achievements each game has and whether it is Steam Deck Verified. Also reads which games are free on the Epic Games Store now and next, with Epic's normal euro and dollar prices. |
| **Double-check games** | Asks Steam again about **every** game on the page. A game stays only if Steam confirms it is really on sale. Games whose sale ended are removed. |
| **Double-check stores** | Opens every store's link and reports broken ones. With the IsThereAnyDeal key, it also updates each store's deal count. |

Then it publishes the new page.

**Prices are never converted or guessed.** The dollar price comes from Steam's US store and the euro
price from Steam's euro store, exactly as Steam shows them.

The countdowns don't need any updating: they tick live in the visitor's browser. The Epic tiles work
the same way: a "Next" game turns into "Free" when its time comes, and disappears when it is over,
even between updates.

---

## 4. The few things you do by hand

### Add the next Steam sale

Valve announces its big sales (Summer, Autumn, Winter...) months ahead. When you know the dates, open
`site/data.json`, find `"steamSales"` and add a line like this one:

```json
{ "name": "Steam Summer Sale", "start": "2027-06-25T17:00:00Z", "end": "2027-07-09T17:00:00Z" }
```

Times are in UTC. Steam sales start at 10:00 US Pacific time, which is **18:00 UTC in winter** and
**17:00 UTC in summer**. The countdown always shows the sale that is running now, or the next one.
If none are listed, it says "no sale scheduled".

### Put in your own profile links

Open `site/index.html`, find the part marked `Footer bar`, and replace the links
(github, kick, youtube, steam) with the addresses of your own profiles.

### Store logos

Each store tile shows the store's logo. Steam and Humble use the files in `site/assets/`. The other
stores use the small icon of their own website, loaded automatically. To use a better picture, put the
file in `site/assets/` and add `"logo": "assets/your-file.png"` to that store in `site/data.json`.

### Store deal counts

The numbers in the store list ("31,344 deals") update by themselves once you add the free IsThereAnyDeal
key (section 5). Without it, you can edit `"stores"` and `"storesAsOf"` in `site/data.json` yourself.

---

## 5. Optional extras (free keys)

Everything above works without any keys. These make the page better. To add a key, go to your repository's
**Settings → Secrets and variables → Actions → New repository secret**, give it the name shown below
and paste the key as the value.

| Secret name | What it unlocks | Where to get it |
| --- | --- | --- |
| `ITAD_API_KEY` | Keeps **Biggest discount ever** and **First discounts** up to date (they need price history, which Steam doesn't share), and keeps the **store deal counts** current. Without the key, these keep what they have now. | Free account on isthereanydeal.com, then register an app on its API page. |
| `STEAMGRIDDB_API_KEY` | Cover art for games that have **no image on Steam**. | Free account on steamgriddb.com, then the API section of your profile settings. |
| `BRAVE_API_KEY` | Last resort for missing covers: the **best result of an image search** for the game. | Brave Search API website. Check its current plans and limits first. |

Why not Google Images? Google closed its image search API to new users and is shutting it down on
1 January 2027, so it can't be used.

---

## 6. When something looks wrong

**Some games say "price unknown" in euro mode.**
Those games don't have their euro price from Steam yet. The next update fetches it. To fix it right away,
run the double-check yourself (see section 8). Switch to $ to see their dollar price meanwhile.

**A game is shown that isn't on sale anymore.**
The page is at most 6 hours old. The next update removes it. To do it now, run the double-check.

**Humble Choice still shows last month's games.**
Humble sometimes blocks automatic visits. Open `humble.manual.json`, write the month and the game names, like this:

```json
{ "label": "January 2027", "games": ["Game One", "Game Two", { "title": "A Battle.net game", "battlenetKey": true }] }
```

The next update uses this list and finds the Steam links, genres and covers by itself.
(`"battlenetKey": true` adds the Battle.net logo to that game.)

**A game has no cover, or the wrong one.**
Brand-new Steam games keep their pictures at addresses Steam adds a code to, so the page can't guess them.
Run the double-check (section 8): it asks Steam for each game's exact picture address and saves it.
You can also set it yourself: in `site/data.json`, set the game's `"image"` to a picture address, or to a
list of addresses (the page uses the first one that loads).

**The Epic section is missing.**
It hides itself when there is no free game to show. If Epic has one and the page doesn't, look for
`Epic` in the Actions log, or run `node scripts/update-data.mjs --epic`.

**Something else broke.**
Open the **Actions** tab, click the latest run, and read the log. Every step writes in plain words what it
found, what it changed and what failed. A failed step never wipes the page: it keeps the previous data.

---

## 7. Changing how it looks

All styling is in `site/css/styles.css`, split into numbered sections. The colors are at the very top.
The names describe what they style:

| Name | What it is on the page |
| --- | --- |
| `.countdown` | a big countdown block |
| `.unit-number` | the big digits (days, hours, minutes, seconds) |
| `.game` | one game tile |
| `.game-tag` | the big "-90%" on a Steam tile, or "01" on a Humble tile |
| `.game-title` | the game's name |
| `.steam-price` | the price on a Steam tile |
| `.steam-genre` | the genre line under a Steam game's name |
| `.humble-genre` | the genre line under a Humble game's name (a little smaller) |
| `.humble-badge` | the Battle.net logo on a Humble tile |
| `.game--epic` | one tile in the Epic free games section |
| `.epic-normal-price` | the crossed-out normal price on an Epic tile |
| `.epic-when` | the "Free to keep until …" line on an Epic tile |
| `.store` | one store tile |
| `.store-logo`, `.store-watermark` | the small logo next to a store's name, and the big faded one in the corner |
| `.site-footer` | the bar at the bottom |

The time zones in the countdown dropdowns are listed at the top of `site/js/time.js`.

---

## 8. Running things yourself (optional)

You only need this if you want to update or test on your own computer instead of waiting for GitHub.
Install **Node.js** (version 18 or newer) from nodejs.org, open a terminal in this folder, and type:

| Command | What it does |
| --- | --- |
| `node scripts/update-data.mjs` | Full refresh: finds new deals and Humble games. |
| `node scripts/verify-deals.mjs` | Double-checks every game with Steam, fetches the real euro and dollar prices, and fixes missing pictures. |
| `node scripts/verify-deals.mjs --dry-run` | Same check, but only shows what it would change. Saves nothing. |
| `node scripts/verify-stores.mjs` | Checks every store link, and updates deal counts (needs the IsThereAnyDeal key). |
| `node scripts/verify-stores.mjs --dry-run` | Same check, but only shows what it would change. |
| `node scripts/selftest.mjs` | Quick check that the code works. Needs no internet. |
| `node scripts/update-data.mjs --sync` | Run this after you edit `data.json` by hand (see below). |
| `node scripts/update-data.mjs --reviews` | Only refreshes the review scores (stars) for the games already on the page. |
| `node scripts/update-data.mjs --ends` | Only refreshes when each discount ends (the "ends in" tags). |
| `node scripts/update-data.mjs --humble-value` | Only refreshes the Humble Choice games' full Steam prices (the "worth …" line). |
| `node scripts/update-data.mjs --extras` | Only refreshes achievement counts and the Steam Deck Verified icons. |
| `node scripts/update-data.mjs --epic` | Only refreshes the free games on the Epic Games Store. These flags can be combined. |

Why `--sync`? The page reads `data.json` when it is online. When you open it by double-click, browsers
don't allow that, so it reads `data.js` instead, which is a copy. `--sync` updates that copy.

---

## 9. Reference

### Where things are

```
site/                       the website itself
  index.html                the page's layout
  css/styles.css            how it looks
  js/                       what it does, one job per file:
    helpers.js                small shared tools
    time.js                   time zones and the Humble Choice date
    countdowns.js             the two countdowns
    tiles.js                  the game and store tiles
    currency.js               the € / $ switch
    main.js                   loads the data and fills the page
  data.json                 all the games, prices and dates
  data.js                   automatic copy of data.json (for double-click)
  assets/                   the Steam, Humble and Battle.net logos

scripts/                    the programs that update data.json
  update-data.mjs           full refresh
  verify-deals.mjs          double-check the games
  verify-stores.mjs         double-check the store tiles
  selftest.mjs              code check
  lib/                      the parts they share:
    config.mjs                settings
    steam.mjs                 talking to Steam
    humble.mjs                Humble Choice
    epic.mjs                  free games on the Epic Games Store
    itad.mjs                  price history (IsThereAnyDeal)
    images.mjs                cover images and fallbacks
    stores.mjs                store links and deal counts
    http.mjs, util.mjs,       small helpers
    data-files.mjs

humble.manual.json          your backup list for Humble Choice
.github/workflows/          the schedule GitHub follows (every 6 hours)
```

### What's in data.json

| Part | What it holds |
| --- | --- |
| `steamSales` | each Steam sale: `name`, `start`, `end` (in UTC) |
| `dealTiers` | the 90%, 70% and 50% sections. Each has a `title` and a list of `games`. |
| `historicalDeals` | the "biggest discount ever" and "first discounts" sections, same layout |
| a game in those sections | `appid` (Steam's number for it), `title`, `discount`, `usd`, `eur` (empty until Steam's euro price is fetched), `genre`, `image` (one address or a list), and sometimes a `note` |
| `humble` | the month (`label`) and its `games`, each with `title`, `genre`, `appid`, `image`, and `battlenetKey` if it's a Battle.net key |
| `epic` | the Epic free games: each has `id`, `title`, `url`, `image`, `freeFrom` and `freeUntil` (UTC), Epic's normal price as `usd` and `eur`, and `mystery` for a game Epic hasn't revealed yet |
| `stores`, `storesAsOf` | the store tiles (`name`, `count`, `url`, optional `logo`) and the date their counts are from |

### Settings

The defaults are in `scripts/lib/config.mjs`. You can change them there:

| Setting | Default | Meaning |
| --- | --- | --- |
| `MAX_DEALS` | 16 | games per section |
| `SCAN_LIMIT` | 1500 | how far down Steam's sale list to look |
| `FIRST_DISCOUNT_DAYS` | 120 | how new a game must be to count as a "first discount" |
| `STEAM_CC_EUR` | `de` | which country's store gives the euro prices (Steam and Epic) |

---

## 10. Good to know

- Steam, Humble and Epic don't offer an official way to read their deals, so dealium reads them the way their
  own websites do. If one of them changes its site, an update may stop working until the code is
  adjusted. The page keeps showing the last good data in the meantime.
- The update programs were tested with sample data, not yet against the real Steam and Humble sites.
  The **first real run may need a small fix**: the Actions log will show what went wrong.
- Covers found by image search come from other websites and can occasionally be the wrong picture.
