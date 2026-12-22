/* dealium: updating.js
   "dealium is updating": a small notice at the bottom of the page while GitHub rebuilds the site.

<<<<<<< HEAD
   After a push (or the automatic hourly update), GitHub takes a few minutes to rebuild, and until it
=======
   After a push (or the automatic hourly update), GitHub takes about 25 minutes to rebuild, and until it
>>>>>>> 00240f79fc6851d04cdbf28e6fe94e416e8609e5
   is done the page shows the previous version. This asks GitHub's public API whether the
   "Update data and deploy" workflow is running. While it runs, the notice says so (with a rough time
   left); when it finishes, the notice offers to reload the page.

   It also fixes old copies. GitHub Pages lets browsers keep files for 10 minutes, so right after an
   update a visitor can still get the previous page. The deploy workflow stamps each page with its run
   id (<meta name="dealium-build">). When GitHub's latest successful run is newer than this page, the
   page reloads itself once, at an address the browser hasn't cached (?v=<run id>, removed again from
   the address bar right away).

   GitHub allows 60 of these questions an hour per visitor, so the page asks when it opens, then
   every POLL_MS while the tab is in view (asking only at the start would miss every update that
   starts while the page is open), and not while the tab is hidden (it asks again on coming back).
   All open tabs share one answer, so many tabs still count as one visitor; when GitHub refuses
   (the limit is reached), the page waits BACKOFF_MS before asking again. */

(() => {
  "use strict";
  const { make } = window.dealium;

  // Keep in step with the repository and .github/workflows/update-and-deploy.yml.
  const REPO = "sylentxd/dealium";
  const WORKFLOW = "update-and-deploy.yml";
  let typicalMinutes = 26;            // how long an update takes, for "~N min left": then as long as the last ones took
  const POLL_MS = 90000;              // between checks (40 an hour: under GitHub's 60)

  const API = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=8`;
  const RUNNING = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

  // This page's build (a run id), or NaN when opened locally ("dev").
  const BUILD = Number(document.querySelector('meta[name="dealium-build"]')?.content);

  // Back from a fresh reload: tidy the address (keeps ?app= and #filters).
  const url = new URL(location.href);
  const freshFor = url.searchParams.get("v");
  if (freshFor !== null) {
    url.searchParams.delete("v");
    history.replaceState(history.state, "", url);
  }

  let notice = null;
  let opening = true;    // the first check, right as the page opens
  let timer = 0;
  let wasRunning = false;
  let skipped = false;   // a check was due while the tab was hidden
  let lastCheck = 0;     // when GitHub was last asked (ms)

  /** The latest run of the workflow, or null when GitHub can't be asked (offline, limit reached…).
   *  Open tabs share one answer (localStorage), so ten tabs still ask GitHub once per POLL_MS.
   *  When GitHub refuses (403, its hourly limit), this tab waits BACKOFF_MS before asking again. */
  const SHARED_KEY = "dealiumUpdateRun";   // localStorage: { at, run, backoffUntil }, shared by every tab
  const BACKOFF_MS = 10 * 60000;
  let backoffUntil = 0;                     // used when localStorage is unavailable

  async function latestRun() {
    const now = Date.now();
    let shared = null;
    try { shared = JSON.parse(localStorage.getItem(SHARED_KEY) ?? "null"); } catch { /* storage unavailable */ }
    // GitHub refused us (403, its hourly limit): every tab waits, not just this one.
    if (now < backoffUntil || (shared && now < (shared.backoffUntil ?? 0))) return null;
    // Another tab asked GitHub just now: use its answer instead of asking again.
    if (shared && now - shared.at < POLL_MS) return shared.run ?? null;
    try {
      const response = await fetch(API, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
      if (response.status === 403) {   // the hourly limit is reached: stop asking for a while
        backoffUntil = now + BACKOFF_MS;
        try { localStorage.setItem(SHARED_KEY, JSON.stringify({ at: now, run: null, backoffUntil })); } catch { /* fine */ }
        return null;
      }
      if (!response.ok) return null;
      const data = await response.json();
<<<<<<< HEAD
      const run = data?.workflow_runs?.[0] ?? null;
      try { localStorage.setItem(SHARED_KEY, JSON.stringify({ at: now, run })); } catch { /* fine */ }
      return run;
=======
      const runs = data?.workflow_runs ?? [];
      learnMinutes(runs);
      return runs[0] ?? null;
>>>>>>> 00240f79fc6851d04cdbf28e6fe94e416e8609e5
    } catch {
      return null;
    }
  }

  /** How long an update takes: the middle one of the last successful runs. */
  function learnMinutes(runs) {
    const minutes = runs.filter((run) => run.conclusion === "success")
      .map((run) => (Date.parse(run.updated_at) - Date.parse(run.run_started_at || run.created_at)) / 60000)
      .filter((value) => value > 1 && value < 120).sort((a, b) => a - b);
    if (minutes.length) typicalMinutes = minutes[Math.floor(minutes.length / 2)];
  }

  function show(className, text, action) {
    if (!notice) {
      notice = make("div", "site-updating");
      notice.setAttribute("role", "status");
      document.body.appendChild(notice);
    }
    notice.className = `site-updating ${className}`;
    notice.replaceChildren(make("span", "site-updating-dot"), make("span", "site-updating-text", text));
    if (action) notice.appendChild(action);
  }

  function hide() {
    notice?.remove();
    notice = null;
  }

  function reloadButton() {
    const button = make("button", "site-updating-action", "Reload");
    button.type = "button";
    button.addEventListener("click", () => freshReload(button.dataset.run));
    return button;
  }

  /** Load this page again at an address no cache has (?v=<run id>), so every file is new. */
  function freshReload(runId) {
    const fresh = new URL(location.href);
    fresh.searchParams.set("v", runId || String(Date.now()));
    location.replace(fresh);
  }

  /** True when GitHub has a newer successful build than this page. */
  const isNewer = (run) => Number.isFinite(BUILD) && run.conclusion === "success" && run.id > BUILD;

  /** "~6 min left", "almost done". */
  function timeLeft(run) {
    const started = Date.parse(run.run_started_at || run.created_at);
    const left = Math.round(typicalMinutes - (Date.now() - started) / 60000);
    return left > 1 ? `~${left} min left` : "almost done";
  }

  async function check() {
    clearTimeout(timer);
    if (document.hidden) { skipped = true; return; }
    skipped = false;
    lastCheck = Date.now();
    const run = await latestRun();
    const first = opening;
    opening = false;
    if (!run) { timer = setTimeout(check, POLL_MS); return; }   // GitHub didn't answer: say nothing, ask later

    // Opened from an old copy: reload once, straight away. (Already tried for this run: offer the
    // button instead, so a slow cache can never cause a reload loop.)
    if (first && isNewer(run) && freshFor !== String(run.id)) {
      freshReload(String(run.id));
      return;
    }

    if (RUNNING.has(run.status)) {
      wasRunning = true;
      const what = run.event === "push" ? "New version of Dealium on its way" : "Fetching new deals";
      show("site-updating--running", `${what} · ${timeLeft(run)}`);
      timer = setTimeout(check, POLL_MS);
      return;
    }

    // Finished while this page was open: offer a reload (a failed update changes nothing, so say nothing).
    if ((wasRunning && run.conclusion === "success") || isNewer(run)) {
      const button = reloadButton();
      button.dataset.run = String(run.id);
      show("site-updating--done", "Dealium is updated", button);
      return;   // nothing more to tell until the reload
    }
    wasRunning = false;   // a failed update changes nothing
    hide();
    timer = setTimeout(check, POLL_MS);
  }

  // A check that was due while the tab was hidden runs when the visitor comes back.
  // So does one when they come back after a while.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && (skipped || Date.now() - lastCheck >= POLL_MS)) check();
  });

  check();
})();
