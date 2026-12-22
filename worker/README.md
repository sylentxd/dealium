# The wishlist helper

dealium can mark the games on your **Steam wishlist** (a gold outline and a ♥) and filter the Steam
deals down to them. Visitors paste their Steam profile link once, in the **Filter** menu.

The page can't ask Steam for a wishlist by itself, so a tiny free helper does it: a
**Cloudflare Worker** (`wishlist.js` in this folder). It keeps your Steam API key secret and
only answers dealium's own pages.

Until you set it up, the wishlist part of the Filter menu stays hidden, and the rest of the site
works as before.

---

## Set it up (about 10 minutes, free)

You need:
- a free **Cloudflare** account: <https://dash.cloudflare.com/sign-up>
- a free **Steam Web API key**: <https://steamcommunity.com/dev/apikey>
  (any domain name works in the form, e.g. `sylent.eu`)
- **Node.js** on your computer: <https://nodejs.org>

Then, in a terminal, in this `worker` folder:

1. Sign in to Cloudflare:

   ```
   npx wrangler login
   ```

2. Save your Steam API key as a secret (paste it when asked):

   ```
   npx wrangler secret put STEAM_API_KEY
   ```

3. Put the helper online:

   ```
   npx wrangler deploy
   ```

   It prints the helper's address, like `https://dealium-wishlist.<you>.workers.dev`.

4. Open `js/wishlist.js` and put that address in `WISHLIST_API`:

   ```js
   const WISHLIST_API = "https://dealium-wishlist.<you>.workers.dev";
   ```

5. Commit and push. The site rebuilds, and the **Filter** menu now has **Your Steam wishlist**.

### The hourly update

The helper also starts the site's update every hour, at 5 minutes past. (GitHub's own timer skips most
hours: it is only kept as a backup.) It needs a GitHub token that may press "Run workflow":

1. Open <https://github.com/settings/personal-access-tokens/new> and fill in:
   - *Expiration*: up to you. When it expires the hourly updates stop until you make a new one.
   - *Repository access*: **Only select repositories** → **dealium**
   - *Permissions* → *Repositories* → **Actions**: **Read and write** (nothing else)
2. Save it as a secret (paste it when asked), then deploy:

   ```
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```

At the next 5 past, a run marked *workflow_dispatch* shows up under **Actions** on GitHub. If it doesn't,
Cloudflare's dashboard shows why: the Worker → **Settings** → **Trigger events** → **View events**.

### Which sites may use it

`ALLOWED_ORIGINS` in `wrangler.toml` lists them. It already has `https://sylentxd.github.io`, `https://dealium.sylent.eu`
and `https://sylent.eu`. If dealium moves to another address, add it there and run
`npx wrangler deploy` again.

---

## Good to know

- **The wishlist must be public.** In Steam: *Profile → Edit Profile → Privacy Settings →
  Game details: Public*. A private wishlist looks empty, and dealium says so.
- Only games that are **on dealium** get marked: the wishlist is compared with the deals on the page.
- The profile link and the list stay **in the visitor's browser**. The list refreshes itself when
  it's older than 6 hours; **Forget** in the menu removes both.
- The helper remembers each wishlist for 10 minutes, so Steam isn't asked again on every visit.
- Cloudflare's free plan allows 100,000 requests a day, far more than this needs.
