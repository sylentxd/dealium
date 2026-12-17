// Puts the deals now on the site into data.json, before the update refreshes them (used by the workflow).
//
//   node scripts/seed-from-live.mjs
//
// The copy in the repository is only as new as the last commit that changed it. Starting from the site's
// own copy means a step that fails keeps the deals of the last update, and known games aren't looked up again.
// What is written by hand stays as it is in the repository: see mergeLive in lib/data-files.mjs.

import { config } from "./lib/config.mjs";
import { http } from "./lib/http.mjs";
import { readData, writeData, mergeLive } from "./lib/data-files.mjs";
import { log, warn } from "./lib/util.mjs";

try {
  const repository = await readData();
  const live = await http(`${config.siteUrl}/data.json?t=${Date.now()}`, { json: true });
  const merged = mergeLive(repository, live);
  if (merged === repository) {
    log("the repository's deals are as new as the site's: nothing to take over");
  } else {
    await writeData(merged);
    log(`starting from the site's deals of ${live.updated}`);
  }
} catch (error) {
  warn(`could not read the site's deals, starting from the repository's: ${error.message}`);
}
