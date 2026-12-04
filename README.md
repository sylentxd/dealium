# sylent site: self-updating version

A black, minimal page with live countdowns (Steam sale, Humble Choice), Steam deals at 90%+ off
with real euro and dollar prices, this month's Humble Choice games, and a bar of store and social links.

The page reads its games from `site/data.json`. A small script refreshes that file on a schedule
and republishes the site, so nothing needs to be edited by hand for the normal case.

```
site/index.html                          the page (loads data.json)
site/data.json                           the data: sales, deals, Humble games, stores
scripts/update-data.mjs                  the refresher (Node 18+, no packages)
humble.manual.json                       fallback list for Humble if scraping fails
.github/workflows/update-and-deploy.yml  runs the refresher every 6 hours and publishes
```

## Set it up (about 10 minutes, free)

1. Create a GitHub account if you don't have one, then make a **new repository** (public is fine).
2. Upload everything from this folder to it, keeping the folder structure
   (on the repo page: Add file, Upload files; make sure `.github/workflows/...` goes up too).
   Or with git: `git init`, `git add .`, `git commit`, `git push` to the new repo's `main` branch.
3. In the repo go to **Settings, then Pages**, and under **Build and deployment** set
   **Source** to **GitHub Actions**.
4. Open the **Actions** tab, pick **Update data and deploy**, and press **Run workflow**.
5. When it turns green, your site is live at `https://YOUR-USERNAME.github.io/REPO-NAME/`
   (the link is also shown in the run's summary).

From then on it refreshes itself every 6 hours, and also whenever you push a change to `main`.

## What updates by itself

| Part | How |
| --- | --- |
| Countdown timers, timezone pickers | live in the browser |
| Humble Choice countdown | computed: first Tuesday of each month, 10:00 Pacific |
| Steam deals at 90%+ | script reads Steam's on-sale list (best reviewed first) and fetches each game's own USD and EUR price and genre |
| Humble Choice games | script reads the Humble membership page; falls back to `humble.manual.json` |

## What you still do by hand

- **Steam sale dates.** Valve announces them about a year ahead. Add each one to `steamSales`
  in `site/data.json` (times in UTC; the sales start at 10:00 Pacific, which is 18:00 UTC in winter
  and 17:00 UTC in summer):
  ```json
  { "name": "Steam Summer Sale", "start": "2027-06-25T17:00:00Z", "end": "2027-07-09T17:00:00Z" }
  ```
  The page shows the live sale, otherwise the next one in the list, otherwise "no sale scheduled".
  Check the dates on the Steamworks "upcoming events" page before adding them.
- **Store deal counts** (the tiles in the Stores section) are a static snapshot from isthereanydeal.com
  (`stores` and `storesAsOf` in `data.json`). Edit them whenever you like.
- **Your profile links** in the bottom bar currently point to each site's homepage. In `site/index.html`
  search for `socials` and replace the URLs with your own.

## If Humble Choice stops updating

Humble has no public API and sometimes blocks automated requests. If the workflow log says
`Humble scrape failed`, the site keeps showing the last list. To fix it for the month, open
`humble.manual.json` and fill in the games (and `label`, e.g. "January 2027"); the next run uses it
and looks up the Steam links and genres for you. Mark Battle.net keys with `{"title": "...", "bnet": true}`.

## Settings (optional)

Set these as environment variables in the workflow step if you want to change the defaults:

- `MIN_DISCOUNT` (default 90): lowest discount to show
- `MAX_DEALS` (default 8): how many deals to show
- `STEAM_CC_EUR` (default `de`): country whose euro prices Steam should return

## Test locally

```
node scripts/update-data.mjs     # refreshes site/data.json
npx serve site                   # then open the address it prints
```
Opening `index.html` by double-click also works: it falls back to a copy of the data embedded in the page
(that copy only changes when the file is edited, so use the local server to see fresh data).

## Honest caveats

- The Steam and Humble endpoints used here are **not official or guaranteed**. Steam's are widely used
  and stable in practice; Humble's page format is the most likely thing to break.
- The script was written without being able to reach those sites, so the **first run may need a small
  fix**. Read the workflow log: every step prints what it found or why it skipped.
- If a refresh finds fewer than 3 deals or games, it keeps the previous data instead of replacing it.
- Game cover images load from Steam's image servers, so they work on GitHub Pages but not on claude.ai links.
- Steam's rate limits are generous but not unlimited; the script waits between requests.
