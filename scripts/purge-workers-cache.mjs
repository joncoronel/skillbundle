// Purges the whole Workers Cache after `wrangler deploy` (pnpm start:deploy).
//
// Why: a deploy does not reliably empty Workers Cache (measured Dec 8 2026,
// see src/routes/api/revalidate.ts). Without this, pages cached by the old
// version keep being served after a deploy, including 404s for routes the new
// version has, and HTML pointing at the previous build's JS.
//
// Needs WORKER_URL (e.g. https://skillbundle.joncorone.workers.dev) and
// REVALIDATE_SECRET (the Worker's secret of the same name). `pnpm
// start:deploy` runs this with `--env-file-if-exists=.env.local`, so both are
// read from .env.local; values already in the environment win. Skips with a
// warning when either is missing, so a deploy never fails on it.
//
// Purges twice, 30s apart, starting 30s after the deploy. The previous version
// kept answering (and caching) requests for ~40s after the Dec 8 deploy, so a
// single purge straight away could be undone by it.

const url = process.env.WORKER_URL;
const secret = process.env.REVALIDATE_SECRET;

if (!url || !secret) {
  console.warn(
    "purge-workers-cache: WORKER_URL or REVALIDATE_SECRET not set; skipped. " +
      "Old cached pages may be served until they expire.",
  );
  process.exit(0);
}

const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function purgeAll() {
  const res = await fetch(new URL("/api/revalidate", url), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-revalidate-secret": secret,
    },
    body: JSON.stringify({ all: true }),
  });
  const body = await res.text();
  if (!res.ok) {
    console.error(`purge-workers-cache: ${res.status} ${body}`);
    process.exit(1);
  }
  console.log(`purge-workers-cache: purged everything (${res.status})`);
}

for (const round of [1, 2]) {
  console.log(`purge-workers-cache: waiting 30s for the rollout (${round}/2)`);
  await wait(30);
  await purgeAll();
}
