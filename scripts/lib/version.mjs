// The site's version, from its GitHub repository, for the footer.
// Every commit on the main branch is one version: the first commit is 0.0.1, the 26th is 0.0.26.
// The count goes up to the commit being deployed (GITHUB_SHA), so the number matches exactly that version.
// In GitHub Actions the workflow's own token is used (GITHUB_TOKEN), so the lookup is never rate-limited.

import { config } from "./config.mjs";

/** "0.0.N" for the Nth commit. */
export const versionName = (commitCount) => `0.0.${commitCount}`;

/**
 * How many commits there are, from GitHub's page links: asked for one commit per page,
 * the number of the last page is the number of commits. No "last" link means there is only one.
 */
export function countFromLinkHeader(link) {
  const last = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link ?? "");
  return last ? Number(last[1]) : 1;
}

/** { name, url, date }: the version, a link to its commit, and when it was made (UTC). */
export async function latestVersion() {
  const headers = { accept: "application/vnd.github+json", "user-agent": "dealium-updater" };
  if (config.githubToken) headers.authorization = `Bearer ${config.githubToken}`;

  const from = config.commitSha ? `&sha=${encodeURIComponent(config.commitSha)}` : "";
  const response = await fetch(`https://api.github.com/repos/${config.repository}/commits?per_page=1${from}`, { headers });
  if (!response.ok) throw new Error(`GitHub commits -> ${response.status} ${response.statusText}`);
  const commits = await response.json();
  const head = Array.isArray(commits) ? commits[0] : null;
  if (!head?.sha) throw new Error("no commits found");

  return {
    name: versionName(countFromLinkHeader(response.headers.get("link"))),
    url: head.html_url,
    date: head.commit?.committer?.date,
  };
}
