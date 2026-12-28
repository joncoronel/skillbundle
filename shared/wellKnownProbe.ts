/**
 * Asks a website for its skills index, for jobs/src/well-known.ts.
 *
 * A "well-known" source is a domain (e.g. "open.feishu.cn") that publishes its
 * skills under `/.well-known/skills/index.json` or
 * `/.well-known/agent-skills/index.json`, rather than a GitHub repo. This
 * module answers ONE question per domain: can the `skills` CLI install from it
 * given only the domain, and which skill names would it see?
 *
 * Why it has to ask at all — the command is not derivable from the source
 * string. Reading the CLI's own parser (`skills@1.7.0`, `parseSource`):
 *
 *   - `owner/repo` is GitHub shorthand, so `npx skills add bun.sh/bun` resolves
 *     to `github.com/bun.sh/bun.git` and fails. That is the command the site
 *     pages printed until this module existed.
 *   - A bare `bun.sh` has no slash, so it falls through to "treat as a git
 *     remote" and fails too.
 *   - The well-known branch requires an ABSOLUTE url: `npx skills add
 *     https://bun.sh/docs`. The CLI then tries the index under that url's path
 *     first and the domain root second.
 *
 * We can build `https://{source}` but never the base path, and skills.sh's API
 * returns `installUrl: null` for every well-known skill, so there is nothing to
 * copy either. Probing the root is the only thing left, and it is enough for
 * most of the catalog — measured against production Sep 2026: 20 of 26 domains
 * answer at one of BASE_PATHS, covering 128 of 161 well-known skills. The other
 * six stay silent, which is the point: bun.sh's index is gone entirely and
 * modelscope.cn serves its SPA at every path, so any command we printed for
 * them would fail.
 */

import { readTextUpTo } from "./readText";

// The two paths the CLI tries, in its order. First one to answer with a
// parseable index wins, which mirrors what the CLI itself would pick.
const WELL_KNOWN_PATHS = [".well-known/agent-skills", ".well-known/skills"];

// Where on the domain to look, in order. The root is where most publishers put
// it, but the CLI accepts any base path and several sources use one: skills.sh
// installs mintlify.com from `https://mintlify.com/docs`, and its index really
// does live there. We cannot read their base path from anywhere (their API
// returns `installUrl: null` for well-known skills), so the only way to find it
// is to look. Measured Sep 2026, these two recover four domains and 19 skills;
// `doc` and `ai` recover none.
//
// A fixed list, never a value from a response: the chosen base is interpolated
// into a copyable shell command, so it has to come from this file.
const BASE_PATHS = ["", "docs", "skills"];

// Per-request ceiling. A domain that cannot answer in this long would time the
// CLI's own discovery out as well, so a slow domain is a miss rather than
// something to wait out.
const PROBE_TIMEOUT_MS = 8_000;

// Caps on what a third party's index can put in our row. The largest real one
// holds 28 names; these exist so a huge or hostile `index.json` cannot push
// a row past D1's size limit and fail the write.
const MAX_INDEX_SKILLS = 500;
const MAX_SKILL_NAME_LENGTH = 200;

// Largest index body we will parse. The biggest real one is ~40 KB; this is the
// guard against a domain that answers 200 with something enormous.
const MAX_INDEX_BYTES = 2_000_000;

export type ProbeResult = {
  source: string;
  status: "ok" | "empty" | "error";
  // Which of BASE_PATHS answered: "" for the root, "docs", "skills". The
  // command is built by joining this onto the source, never from `indexUrl`.
  basePath: string | null;
  // The URL that answered, after redirects. Diagnostics only: a third party
  // controls it, so nothing user-facing may be derived from it.
  indexUrl: string | null;
  skillNames: string[];
};

/**
 * Is this source safe to interpolate into the probe URL?
 *
 * `isGitHubSource` is shape-only and says so in its own header: anything that
 * builds a URL out of a `source` has to validate separately. Catalog sources
 * come from the skills.sh API, so a value carrying `@`, `:`, `/`, `?` or `#`
 * would retarget the host or the path. Parsing the result back and demanding
 * the host equal the source is the check that cannot be reasoned around.
 */
function isProbeableHost(source: string): boolean {
  if (!/^[a-z0-9.-]+$/i.test(source)) return false;
  if (!source.includes(".")) return false;

  // Public names only. Catalog sources are upstream data from skills.sh, and
  // this runs on a server with whatever egress that has, so a source
  // of `169.254.169.254` or `metadata.google.internal` would point the probe at
  // an internal endpoint. Any body shaped `{skills:[{name}]}` would then have
  // its names shown on the site.
  const host = source.toLowerCase();
  const labels = host.split(".");
  const last = labels[labels.length - 1];
  if (/^[0-9]+$/.test(last)) return false; // IPv4 literal, or an invalid TLD
  if (["internal", "local", "localhost", "home", "lan"].includes(last)) {
    return false;
  }

  try {
    return new URL(`https://${host}/`).host === host;
  } catch {
    return false;
  }
}

/**
 * Find one domain's index, trying each base in BASE_PATHS and both well-known
 * paths under it. First to answer with a parseable index wins.
 *
 * Deliberately strict about what counts as an answer: a 200 that isn't JSON, or
 * JSON without a `skills` array, is a miss. Both happen in the real catalog —
 * modelscope.cn serves its SPA's HTML for any path and skills.volces.com serves
 * a JSON error envelope, and both return 200 doing it. A parser that only
 * checked the status code recorded them as installable.
 *
 * Redirects are followed. Measured Sep 2026: evlog.dev answers 307 to
 * www.evlog.dev, so refusing them would drop a source that works, and the CLI
 * follows them too.
 */
export async function probeSource(source: string): Promise<ProbeResult> {
  const miss = (status: "empty" | "error"): ProbeResult => ({
    source,
    status,
    basePath: null,
    indexUrl: null,
    skillNames: [],
  });

  if (!isProbeableHost(source)) return miss("empty");

  // Only "we never got an answer" should preserve a stored index, so one
  // unreachable candidate is enough to make the whole probe inconclusive.
  let unreachable = false;

  for (const base of BASE_PATHS) {
    const baseUrl = base ? `https://${source}/${base}` : `https://${source}`;
    for (const path of WELL_KNOWN_PATHS) {
      const indexUrl = `${baseUrl}/${path}/index.json`;

      // The request, and only the request. A throw here is a timeout, a DNS or
      // TLS failure: we never reached the domain, so nothing it said before can
      // be contradicted.
      let res: Response;
      try {
        res = await fetch(indexUrl, {
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
          headers: { Accept: "application/json", "User-Agent": "SkillBundle" },
        });
      } catch {
        unreachable = true;
        continue;
      }

      if (!res.ok) {
        // 404 is a real answer: this domain does not publish here. A 5xx, a 429,
        // or the 403 a CDN hands a datacenter IP with a non-browser User-Agent
        // is not, and treating those as "publishes nothing" wipes the domain's
        // commands until the next run.
        if (res.status >= 500 || res.status === 429 || res.status === 403) {
          unreachable = true;
        }
        continue;
      }

      // Everything past here is the domain answering with something we can't
      // use, which IS an answer. `continue` without setting `unreachable`, so a
      // domain that starts serving its SPA at this path clears its stale row
      // rather than keeping it forever.
      let body: unknown;
      try {
        const text = await readTextUpTo(res, MAX_INDEX_BYTES);
        if (text === null) continue;
        body = JSON.parse(text);
      } catch {
        continue;
      }
      if (typeof body !== "object" || body === null) continue;
      const skills = (body as { skills?: unknown }).skills;
      if (!Array.isArray(skills)) continue;

      const skillNames = skills
        .slice(0, MAX_INDEX_SKILLS)
        .map((entry) =>
          typeof entry === "object" && entry !== null
            ? (entry as { name?: unknown }).name
            : undefined,
        )
        .filter(
          (name): name is string =>
            typeof name === "string" &&
            name.length > 0 &&
            name.length <= MAX_SKILL_NAME_LENGTH,
        );
      if (skillNames.length === 0) continue;

      // `basePath` is ours; `indexUrl` records where the bytes actually came
      // from, which differs after a redirect and is diagnostics only.
      return {
        source,
        status: "ok",
        basePath: base,
        indexUrl: res.url || indexUrl,
        skillNames,
      };
    }
  }
  return miss(unreachable ? "error" : "empty");
}
