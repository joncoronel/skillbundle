// Purges the whole Workers Cache. Run by hand: `pnpm start:purge:staging` or `start:purge:production`.
//
// Not part of deploys. A deploy already starts the cache empty: each Worker
// version keys its own entries (measured Dec 8 2026, see
// docs/tanstack-start-migration.md). This is for emergencies, like a bad page
// you want gone before its lifetime runs out.
//
// It can't help during a deploy's switchover: for a short while the previous
// version can still answer some requests, from its own cache. That ends by
// itself once the rollout finishes.
//
// Needs WORKER_URL (e.g. https://skillbundle.joncorone.workers.dev) and
// REVALIDATE_SECRET (the Worker's secret of the same name). `pnpm start:purge:<staging|production>`
// reads them from .env.local and .env.staging.local, or .env.production.local;
// values already in the environment win.

const url = process.env.WORKER_URL;
const secret = process.env.REVALIDATE_SECRET;

if (!url || !secret) {
  console.error(
    "purge-workers-cache: set WORKER_URL and REVALIDATE_SECRET (in .env.local).",
  );
  process.exit(1);
}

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
