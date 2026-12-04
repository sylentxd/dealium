import { config } from "./config.mjs";
import { sleep } from "./util.mjs";

/**
 * GET (or POST, via init) a URL and return text or JSON.
 * Retries a few times with a growing pause, then throws a short readable error.
 */
export async function http(url, { json = false, tries = 3, init = {} } = {}) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        headers: {
          "user-agent": config.userAgent,
          "accept-language": "en-US,en;q=0.9",
          ...(init.headers ?? {}),
        },
      });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return json ? await response.json() : await response.text();
    } catch (error) {
      lastError = error;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw new Error(`${url.split("?")[0]} -> ${lastError?.message}`);
}
