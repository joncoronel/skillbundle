# 012: Move off Convex to Cloudflare

Status: IN PROGRESS. Written Dec 26 2026 against `bc5650f`. The switch (step 6) is
written. The admin pages and the clean-up are left.

## Goal

The site, its database and its daily jobs all run on Cloudflare. Convex and Clerk
are gone. Visitors notice nothing.

## Why

- **Cost.** The last Convex bill was $42.40: $25 for the plan and $17.40 for
  136.9 GB of database reads and writes, mostly the daily sync. This cycle was
  heading for about $48. On Cloudflare the same work should add $0 to $3 a month,
  because D1 charges by rows, not bytes, and we stay inside what the $5 Workers
  plan includes (see "What it should cost").
- **We no longer use what Convex is best at.** Since accounts went away, nothing on
  the public site needs live updates. Install counts change once a day.
- **The redesign comes next.** Doing this first means the new pages are built once,
  on the backend they will keep.

**What it's worth, plainly:** about $500 a year, for a large piece of work. The
smaller option is to stay on Convex and only cut the sync's reads and writes under
the included 50 GB. That would land near $25 a month and is far less work. This plan
is right if you want the bill near zero and one platform instead of two.

## What Convex does today

191 functions, about 19,500 lines in `convex/` with comments. The public site calls
17 of them, and `/dev` calls about 20 more. The rest only run inside the jobs.

| Job                                            | Moves to                                         |
| ---------------------------------------------- | ------------------------------------------------ |
| Database, 18 tables, 122,585 skills            | **D1** (Cloudflare's SQL database)               |
| Raw SKILL.md files behind the History tab      | **R2** (file storage)                            |
| Skill vectors for repo matching, about 28,000  | **Vectorize**                                    |
| 16 scheduled jobs, and the chains they start   | **Workflows**, in a new Worker for jobs          |
| Live queries from the browser                  | Normal server functions, cached                  |
| Repo-match limits (`@convex-dev/rate-limiter`) | A D1 table, plus Cloudflare's limiter for bursts |
| Admin sign-in (Clerk) and `assertAdmin`        | **Cloudflare Access**                            |

**Stays as it is:** Typesense (search), Voyage AI (vectors), Jev (categories), the
skills.sh API with its small Vercel token relay, Turnstile, and the page cache.

## Decisions to confirm

1. **A second Worker for the jobs.** The sync code stays out of the site's Worker, so
   pages don't load it and a broken job can't take the site down. Both use the same
   database.
2. **Install counts stop being live.** They load through a normal request, cached for
   an hour. They only change once a day.
3. **Store an install count only when it changes.** In a sample of 160 skills, 73% of
   daily rows repeated the day before. The chart fills the gaps. This cuts the
   biggest table to about a quarter.
4. **Repo matching picks from 100 candidates, not 250.** 100 is Vectorize's maximum.
   Results could get slightly worse, so step 4 compares both on real repos before
   anything switches.
5. **Cloudflare Access for `/dev`.** You sign in with an emailed code or Google. It's
   free under 50 users and lets us delete Clerk.
6. **Both backends run side by side for a week** before the switch. That week costs
   nothing extra on Cloudflare, but skills.sh and GitHub get asked twice.

## How it's built

### The database (D1)

- **One skill table, not two.** `skillSummaries` exists only because Convex bills by
  bytes read. D1 bills by row, so its fields go back on `skills`. The SKILL.md text
  goes in its own table, `skill_content`, so listing queries don't carry it.
- **Whole-number ids,** with a unique index on `(source, skill_id)`.
- **Install history:** `install_history(skill, day, installs)`, keyed on the first two,
  with no separate id. Rows older than 180 days are pruned, as now, except each skill's
  latest one, or a skill that never changes would lose its history.
- **`needs*` flags become partial indexes,** which hold only the rows that need work.
- **No code generator or ORM.** Plain SQL in small typed functions, and numbered
  migration files.

Limits that shape the code:

| D1 limit                        | What it means here                                                            |
| ------------------------------- | ----------------------------------------------------------------------------- |
| 10 GB per database, fixed       | Fine. Expected size is 1.5 to 2 GB, with raw files in R2                      |
| 100 values per query            | Pass a batch as one JSON value and unpack it with `json_each`                 |
| 2 MB per row or value           | Same size check on SKILL.md files as today                                    |
| One query at a time             | Batches of 500 rows. Step 1 showed page loads don't need a pause between them |
| No transaction around API calls | Fetch first, then write everything for a batch in one `db.batch()`            |

### The files (R2)

Each raw SKILL.md is stored under its own SHA-256 hash, so identical copies are stored
once. The History tab reads them through a site address that can be cached forever,
because the content behind a hash never changes. Compute the hash ourselves:
`syncHash` for well-known sources is copied from skills.sh.

### The jobs (Workflows)

- Each chain becomes one Workflow with a step per batch. A step that fails is
  retried, and the run carries on from there. That replaces the self-rescheduling
  code, the hand-written retries, and tables like `sweepRuns` that exist to spot a
  chain that died.
- The daily sync is about 190 listing pages, one step each. The limit is 10,000 steps
  a run.
- A step can return at most 1 MB, so steps write to D1 and pass on counts, not rows.
- **Keep the logic, replace the plumbing.** Files in `convex/lib/` that don't touch
  Convex move over unchanged: skills.sh parsing, slug rules, the blocklist, health
  rules, category definitions.
- A job that changes a page still queues its tag and purges it through
  `/api/revalidate`, as now. Workers Cache belongs to the site's Worker, so the jobs
  Worker can't purge it directly.

### The admin pages

**Watch this one:** Access protects addresses, and it would protect `/dev`. TanStack's
server functions are all served from `/_serverFn/`, which Access would not cover. So
every admin call goes through its own route under `/dev/api/`, and each one also
checks Access's signed token (`Cf-Access-Jwt-Assertion`). Without that, anyone could
trigger a sync. `tests/admin-gate.test.ts` gets rewritten to prove it for every admin
route.

## Steps

Each step is its own PR, and the live site stays on Convex until step 6.

### Step 1: Set up, and prove the risky parts (M)

- [x] Write the schema and the first migration (`jobs/migrations/0001_init.sql`).
- [x] Set up tests that run against a local D1 (`jobs/tests/`, `pnpm test:jobs`).
- [x] Move the daily sync's write path and the new-source hold, brought forward from
      step 3 so there is something real to measure.
- [x] Run a full-size sync locally: 103,000 made-up skills, 27% of counts changing.
- [x] Create the staging D1 database (`skillbundle-staging`, eastern North America).
- [x] Repeat the full-size sync on staging, with page queries running beside it.
- [x] Create R2 and Vectorize for staging.
- [ ] Create the production resources when step 2 needs them. Pick D1's region then: it
      can't be changed later.

**Measured Dec 26 2026.** 103,000 made-up skills, 27% of counts changing.

| What                          | Result                                   |
| ----------------------------- | ---------------------------------------- |
| Rows written, one day's sync  | 158,620, about 5 million a month         |
| Rows written, first fill      | 1.13 million, once                       |
| Time, one day's sync          | 50 seconds, without waiting on skills.sh |
| Worker CPU, one day's sync    | about 1.2 seconds                        |
| A skill page's queries, idle  | 80 ms typical, 97 ms for 95% of them     |
| The same, while the sync runs | 81 ms typical, 98 ms for 95% of them     |

The sync doesn't slow pages down, and both limits below hold. Almost all of the 80 ms is
distance: the query itself takes 0.4 ms, and the test ran far from the database. Local
and staging runs wrote exactly the same number of rows, so row costs can be checked in
tests.

**Stop if** the sync writes more than 30 million rows a month at that rate, or page
queries go over 100 ms while it runs. The cost case would need another look.

### Step 2: Copy the data (M)

- [x] `jobs/import/convert.ts` turns a Convex export into load files, with repeated
      install counts collapsed.
- [x] The `ImportFiles` Workflow copies the SKILL.md files from Convex's storage
      straight to R2, and R2 checks each one against its hash.
- [x] The `ImportData` Workflow loads the rest into D1 and Vectorize. It can be run
      again safely, refuses a database holding anything else, and checks every table's
      row count at the end.
- [x] `jobs/import/compare.ts` checks random skills against the raw export: every
      column, the versions and their file hashes, and the install history.
- [x] Try all of it on staging with the dev database: 23,758 skills, every count right,
      200 skills and 10,847 values compared with none wrong. Dev has almost no install
      history, so that is covered mostly by tests until the production copy.
- [x] Copy production to staging (Dec 26 2026). 122,585 skills, 3,436,949 install
      history rows, 200,259 versions, 28,957 vectors and 185,401 files, every count
      right. 200 skills compared with the export: 24,156 values, none wrong. 40 random
      files looked up in R2: all there, at the right size. The database is 1.6 GB of
      D1's 10 GB. The tables took about 14 minutes to load and the files 85.
- [x] Copy production to the production database (Dec 27 2026). 122,589 skills, 3,442,785
      install history rows, 201,934 versions and 28,960 vectors, every count right. 200
      skills compared with the export: 23,198 values, none wrong. Convex's catalog jobs
      were paused first, so nothing changed during the copy.

**Don't put the SKILL.md files on a computer.** Strangers wrote them, some are
malicious, and Defender deleted 12 of them partway through the first try. Convex only
includes the list of files (`_storage/documents.jsonl`, which the converter needs) in
an export that has the files too. So the production copy
exported without `--include-file-storage`, and listed each file's id, `internalId` (the end
of its storage URL), hash and size with `npx convex run --prod --inline-query`. The staging
copy used an export with the files, and deleted them.

The copy, in order. Every folder stays outside the repo. The names are staging's;
for production, use the ones in brackets.

1. `npx convex export --prod --path <export>.zip`, then unzip it, and save the file
   list as `_storage/documents.jsonl` in the same folder.
2. `node --max-old-space-size=8192 jobs/import/convert.ts <export folder> <load folder> <Convex URL>`.
   Read its notes: each one counts something skipped, or a field on which a skill's two
   Convex rows disagree.
3. Start from an empty D1 with the migrations applied, and an empty vector index. To
   start over, delete both and create them again, then delete the jobs Worker and
   deploy it again: it holds on to the old database's id.
4. Upload every file in the load folder to the bucket `skillbundle-staging`
   (`skillbundle-production`), under `import/`:
   `cf r2 objects put import/<file> --bucket-name <bucket> --file <file>`.
   Eight at a time made 73 of 1,091 fail; three at a time sent those without trouble.
5. Start the load on the Workflow `import-data` (`import-data-production`):
   `cf workflows instances create import-data --instance-id <new name>`.
   Start the files on `import-files` (`import-files-production`), once for each shard
   from 0 to 7: add `--params '{"shard":0,"of":8}'`. Each reports the hashes of files
   that Convex no longer has.
6. `node jobs/import/compare.ts <export folder> <database id>`.
7. Check the vector count (`cf vectorize info`). Cloudflare indexes in the background,
   so it catches up some minutes later.
8. Delete `import/` from the bucket, both local folders, and the zip. The export holds
   the whole database, a cached skills.sh token included.

### Step 3: Move the jobs (L, the biggest step)

In this order, each with its tests moved first:

- [x] Daily sync, delisting, the new-source hold and the blocklist. All one Workflow,
      `DailySync`. The admin's hold review moves with the admin pages, including the
      list of batch members let in earlier, and the manual adds with their routes.
- [x] Finding, fetching and archiving SKILL.md files. They run inside `DailySync` too
      (`jobs/src/skill-files.ts`), before the delisting. The re-check of old audits
      (the other half of Convex's `markStaleContent`) moves with the audits.
- [x] Audits, vectors and categories (`jobs/src/enrich.ts`), also inside `DailySync`,
      after the delisting. Marking everything to be tagged again after a change to the
      category definitions (`tags:markAllForTagging`) moves with the admin pages.
- [x] Trending and hot lists, curated owners, and the Sunday jobs. The two lists are
      an hourly Workflow of their own, `HourlyLists`. There are no weekly jobs left:
      `DailySync` does a share of that work every day (`jobs/src/upkeep.ts`).
- [x] The Typesense sync (`jobs/src/search-index.ts`) and the page purge queue
      (`jobs/src/live.ts`). The daily, hourly and 10-minute schedules are in
      `jobs/cloudflare.config.ts`, for production only.
- [x] One full `DailySync` on staging, with `LIVE_EFFECTS` off (Dec 27 2026). It took
      3 hours 51 minutes, about 50 minutes of it waiting for GitHub's hourly limit,
      because a first run has every repo's name to check. Only categories failed: there
      are no TypeSafe credits. Its catalog matched the live one: 102,761 skills listed
      against 102,843, none missing, and every kind of difference was traced to a cause.
- [x] Deploy the fixes from that run to staging and run it again (Dec 27 2026, 54
      minutes, 748 steps). Nothing gave up but the categories: Jev still answers none. All
      298 moved files were found, at the address live has, and 102 more that live
      doesn't have. Every search worked first time. Not covered: the audits, as only 13
      were due, and the second pass, which had nothing left to find.
- [x] Sign in to skills.sh with the relay's token (`skills-token-relay/`), as Convex
      does (`convex/skillsAuth.ts`), and keep `SKILLS_SH_API_KEY` as the fallback
      (`jobs/src/skills-auth.ts`). The daily result's `walk.pagesOnKey` is 0 when the
      token works. It covers only the leaderboard: for the parts after it and the hourly
      lists, a warning or an error in the log says that the key was used.
- [x] Give staging `SKILLS_TOKEN_SECRET` and check that skills.sh takes the token (Dec 27
      2026: two runs of `hourly-lists`, and neither logged that it used the key).

27 test files run against Convex's test database. They describe years of fixed bugs,
so port the test before the code, and don't drop one without writing down why.

**Changed on purpose in the first part** (`jobs/src/refresh-unseen.ts`, `delist.ts`):

- **Site-hosted skills are refreshed too.** Convex skips them because they have no
  SKILL.md address. The skills.sh list dropped them all on Dec 23 2026, so without
  this about 1,800 live ones are delisted from Jan 21 2027. **If the switch won't
  happen by about Jan 14, make this fix in `convex/reconcile.ts` too.**
- **25,000 refreshes a day instead of 5,000.** That list shrank a lot. On Dec 26
  about 70,000 skills the refresh can ask for were off it, 9,500 of them with 500+
  installs and so due daily: 9,500 + 60,500 / 7 is about 18,000 calls on a normal day.
- **Delisting runs after the refresh, and not at all if the refresh gave up.** Skills
  it couldn't ask about, or got no answer for, stay for another day. On
  Convex it runs first, and a broken key for 30 days would empty the catalog.
- **Blocked sources are taken down by the daily run.** No purge to run by hand.

**And in the second part** (`jobs/src/skill-files.ts` and the files it uses):

- **A file that failed once is tried again the next day,** and a GitHub-only skill's
  file is fetched weekly. Both waited 30 days on Convex, which left about 1,600 skills
  with a warning and delisted all four GitHub-only ones. Fixed there too.
- **A GitHub rate limit leaves skills waiting.** Convex then guessed at paths and could
  record "no file" for skills that have one.
- **An outage doesn't count as every file failing.** Two failures send a skill back to
  be looked for.

**And in the third part:** a skill's page is rebuilt when its categories change, and
skills under the install floor leave the queues first, so a paid service being down
doesn't keep them there. Also fixed on Convex: a provider's "SAFE" hid higher risk
levels, so about 91,000 skills have a wrong `worst_audit_risk_level`. No page shows it.
It corrects itself within a week of the next Convex deploy, as each is audited again.

**And in the fourth part:**

- **Official skills off the leaderboard get new counts again.** They keep their old
  rank, and on Convex that kept them out of the only job that would ask: 322 had no
  new count after Oct 5 2026. Fixed there too.
- **Renamed repos are noticed within two weeks instead of three,** and a new repo's id
  is known the same day.
- **An empty Trending or Hot answer is refused.** On Convex it would empty the tab.
- **A website that didn't answer is asked again the next day,** not after a week.

**And in the fifth part:** search is updated once a day, at the end of the run, and the
listing pages are cleared twice a day instead of about five times. If two runs update
the search index at once, the newer one wins. (Cloudflare's limit on runs at once
wouldn't prevent that: it doesn't count a run that is sleeping.)

The next deploy of the jobs Worker needs these secrets, and staging's database needs
migrations `0002` and `0003`:

- `SKILLS_TOKEN_SECRET`, `SKILLS_SH_API_KEY`, `GITHUB_TOKEN`, `VOYAGE_API_KEY` and
  `TYPESAFE_API_KEY`.
- `TYPESENSE_HOST`, `TYPESENSE_ADMIN_API_KEY`, `SITE_REVALIDATE_URL` and
  `REVALIDATE_SECRET`. Nothing reads them while `LIVE_EFFECTS` is off, but a deploy
  wants a value, so a placeholder will do on staging.

A setting in `jobs/cloudflare.config.ts`, `LIVE_EFFECTS`, stays off until step 6. While
it's off the jobs write only to D1, R2 and Vectorize. They don't touch Typesense or
purge the live site, and the purge queue is emptied without sending it.

### Step 4: Move the site's reads (M)

In three PRs: what the server reads, what the browser reads, then repo matching.

- [x] Pick the backend with one build setting, `VITE_BACKEND`, so staging can use D1
      while production stays on Convex (`src/lib/backend.ts`).
- [x] The skill pages and their history, the org, repo and site listings, `/official`,
      the sitemap and the share images read D1 (`src/server/d1/catalog.ts`). Checked
      against live on 38 skills (Dec 27 2026): the only differences came from staging
      having synced later. Raw SKILL.md files come from `/api/skill-file/<hash>`.
      Staging needs migration `0004` first, which it has.
- [x] What the browser loads: the popular list, install counts, compare, the
      leaderboards, copies, the skill sheet and the selection bar's checks
      (`src/lib/live-queries.ts`, `src/server/live.ts`). They are requests cached for an
      hour, 10 minutes for the leaderboards and a day for the popular list. Checked against live on 40 skills (Dec 27
      2026): every count matched but Dec 26's, which staging was copied before.
      The jobs now save the day a count was taken (`counted_day`, migration `0005`), so a
      staging deploy of either Worker needs that first, which it has.
      The blocked-source check and the compare picker's popular list no longer ask
      Convex in any build.
- [x] Repo matching runs in the site's Worker (`src/server/d1/repo-match.ts`). The steps
      and the ranking are shared with Convex (`convex/lib/repoMatch.ts`). Its limits live
      in a D1 table: 5 new matches a day, 20 tries a day, 10 a minute. A D1 build needs
      the `VOYAGE_API_KEY` secret and migration `0006`.
- [x] `HourlyLists` empties old rows from that table and from `repo_match_cache`
      (`jobs/src/match-cleanup.ts`). Hourly and not daily, because the privacy page
      promises repo summaries are kept up to 24 hours and hashed visitor IPs a week, and
      a daily job can miss the first by almost a day.
- [x] Compare repo matches on 30 public repos (Dec 27 2026). Vectorize's 100, against the
      true nearest 250, both ranked by our code. As it came, 8.4 of the first 10 rows were
      the same, because Vectorize orders by rounded scores. Scored again with the real
      vectors: 9.9 of the first 10 and 19.3 of the first 20.

**Stop if** the matches are clearly worse. The fallback is to load the vectors into the
Worker and compare them directly, which has no 100 limit.

### Step 5: Run side by side for a week (dropped)

Dropped on Dec 27 2026, to stop paying for Convex sooner. Staging had already run the
whole daily sync twice with results that matched live, the site has few visitors, and it
can go back to Convex until that is deleted.

### Step 6: Switch (S)

1. [x] Pause Convex's catalog jobs: `SYNC_PAUSED`, then a Convex deploy. Not
       `CRONS_ENABLED`, which also keeps test commands off production. Page clearing and the
       privacy clean-ups go on until the site no longer uses Convex.
2. [x] Copy the data (step 2).
3. Give the production jobs Worker its keys, and the site's Worker `VOYAGE_API_KEY`.
4. Merge the switch: a production build now uses D1. The privacy page changes with it. A
   tab left open from before asks Convex for the next page of the popular list with a D1
   cursor, and gets "Couldn't load more" until it is reloaded.
5. The same day, `pnpm deploy:jobs:production`. That starts its schedules and
   `LIVE_EFFECTS`, for the first time anywhere. Its hourly job is also what deletes
   visitors' repo summaries within the promised 24 hours.
6. Check a skill page, history, search, compare, a repo match and the sitemap.
7. Watch the first daily sync finish (06:00 UTC), with its search update.
8. Move the admin page. It shows how the last sync went, reviews held sources, starts a
   sync and counts the catalog. Adding skills by hand and the retry buttons were dropped.
   Cloudflare Access replaces Clerk (docs/architecture.md §3).

### Step 7: Clean up (M)

Wait two weeks first, so going back stays possible.

- [ ] First move what `jobs/` and the site import from `convex/lib/` out of it, and
      replace the `convex/values` import in `typesense.ts`.
- [ ] Port the commands in `convex/typesense.ts` that create and reset the search
      collection and make its browser key. Without them a change to its fields can't be
      applied. Nothing has created `skills_staging` yet, so staging needs them first if
      its `LIVE_EFFECTS` is ever turned on.
- [ ] Delete `convex/`, `src/lib/parse-skill-input.ts`, the Convex packages, their env values and
      `VITE_BACKEND`.
- [ ] Delete the import: `jobs/import/`, `jobs/src/import-data.ts` and its export in
      `jobs/src/index.ts`, the `ImportData` and `ImportFiles` Workflows and the raised `limits` in
      `jobs/cloudflare.config.ts`, `jobs/tests/import-*.ts` and `jobs/tests/worker.ts`, their lines in
      `jobs/vitest.config.mts`, `jobs/tests/setup.ts` and `jobs/tsconfig.json`, and the
      `import` row in `app_state`. Keep `convex/lib/versionFiles.ts`, moved like the rest.
- [ ] Update AGENTS.md, docs/architecture.md, docs/skill-lifecycle.md,
      docs/environment.md, the README and the privacy page (it names Convex as a
      provider).
- [ ] CI uses a local, seeded D1 instead of the dev Convex deployment.
- [ ] Keep one last export, then cancel the Convex plan and delete both deployments.
- [ ] Delete the Clerk app. That also finishes the Clerk part of the list left over
      from plan 011.

## Going back

1. In `jobs/cloudflare.config.ts`, make `every` return `false` and `LIVE_EFFECTS` "off",
   then `pnpm deploy:jobs:production`. Reverting the switch PR doesn't stop the
   schedules, and both backends would sync.
2. Set `SYNC_PAUSED` to `false` and deploy Convex. It is out of date only by the days
   since the switch, and its next sync catches up. File changes made in between would be
   missing from its history.
3. Set `VITE_BACKEND=convex` for production builds, and deploy. Don't revert the switch PR:
   later changes build on it, and it would take these steps out with it. `/dev` stops
   working, because a Convex build has no D1. The held sources are then Convex's again.
4. Empty `repo_match_cache` and `rate_limits` in D1, or the last visitors' summaries and
   hashed IPs stay there: only the hourly job deletes them.

- **D1 itself** can be restored to any minute of the last 30 days, at no cost.

## What it should cost

Prices from Cloudflare's docs, Dec 26 2026. Usage is estimated from today's catalog;
step 1 measures it.

| What            | Expected each month                                                | Included in the $5 plan | Extra cost  |
| --------------- | ------------------------------------------------------------------ | ----------------------- | ----------- |
| D1 rows written | 5 to 10 million                                                    | 50 million              | $0          |
| D1 rows read    | under 2 billion                                                    | 25 billion              | $0          |
| D1 storage      | 1.5 to 2 GB                                                        | 5 GB                    | $0          |
| R2 storage      | about 2 GB                                                         | 10 GB free              | $0          |
| Vectorize       | 14 million stored, 512 per vector                                  | 10 million              | under $0.10 |
| Workflow steps  | under 100,000                                                      | 500,000                 | $0          |
| Worker CPU      | the daily sync is about 36,000 ms; the other jobs are not measured | 30 million ms           | $0 to $3    |

The rows-written figure is the one to watch. Every index on a changed column adds a
row, so the columns the sync changes on every skill (rank and last seen) are in no
index. Adding one there would cost about 3 million rows a month.

## Risks

- **The jobs are the hard part.** Most of the 19,500 lines are rules learned from past
  bugs. Rewriting them quickly would bring those bugs back. That's why the tests move
  first and step 5 exists.
- **D1 is one database in one place.** The page cache hides that for most visits. If
  uncached pages feel slow from far away, turn on read replicas, which are free.
- **Two syncs for a week** ask skills.sh and GitHub for everything twice. If either
  starts refusing, run the new one every other day.
- **Convex's price keeps running** until step 7, so a long pause halfway costs about
  $45 a month and gains nothing. Start when there's time to finish.

## Not in this plan

- The redesign and one page per skill. They come after.
- Replacing Typesense. It has its own hosting and its own bill, so it's a separate
  decision.
- New features. Every page should behave exactly as it does now.
