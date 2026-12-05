import { config } from "./config.mjs";
import { sleep } from "./util.mjs";

/** Answers worth asking again: rate limits, time-outs and server errors. A 404 will not change. */
const isTemporary = (status) => status === 408 || status === 429 || status >= 500;

/**
 * GET (or POST, via init) a URL and return text or JSON.
 * Retries a few times with a growing pause (network errors and temporary answers only),
 * then throws a short readable error. The error never contains the query string, where API keys go.
 */
export async function http(url, { json = false, tries = 3, init = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) await sleep(1500 * attempt);
    let response;
    try {
      response = await fetch(url, {
        ...init,
        headers: {
          "user-agent": config.userAgent,
          "accept-language": "en-US,en;q=0.9",
          ...(init.headers ?? {}),
        },
      });
    } catch (error) {
      lastError = error;   // network trouble: try again
      continue;
    }
    if (response.ok) {
      try {
        return json ? await response.json() : await response.text();
      } catch (error) {
        lastError = error;   // cut-off or broken answer: try again
        continue;
      }
    }
    lastError = new Error(`${response.status} ${response.statusText}`);
    await response.body?.cancel();
    if (!isTemporary(response.status)) break;
  }
  throw new Error(`${url.split("?")[0]} -> ${lastError?.message}`);
}
