# Skill lifecycle & sync state machine

How a skill enters the catalog, how its data (installs, content, relationships)
stays fresh, and when it's hidden. Keep this in sync with `convex/skills.ts`,
`convex/curated.ts`, `convex/duplicates.ts`, and `convex/crons.ts` when behavior
changes.

## Entry points

A skill row enters our DB one of three ways:

1. **All-time leaderboard** — `syncSkills` walks `GET /api/v1/skills?view=all-time`
   and upserts every row (no install floor; see [MIN_INSTALLS](#removed-min_installs)).
2. **Curated/official set** — `syncCurated` walks `GET /api/v1/skills/curated` and
   ensures each curated skill exists (Pass 0) + stamps `curatedOwner`.
3. **Manual add** — `addSkillManually` (admin-only `/dev/add-skill`) verifies a
   skill against the detail endpoint and inserts it (`leaderboard: "manual"`).
4. **GitHub-only add** — `addSkillFromGitHub` (same admin page, offered only
   after the detail endpoint 404s) verifies a SKILL.md directly in the GitHub
   repo and inserts with `installs: 0`, `leaderboard: "github"`, and
   `isGitHubOnly: true`. See [GitHub-only skills](#github-only-skills).

### An add is two steps, and the gap is visible

Both add paths write a row holding little more than a name and an install count,
then let the ordinary content chain fill in the SKILL.md later. That chain is
catalog-wide and staggered, so it lands seconds to minutes afterwards — and
`kickPostAddChain` busts the skill-page cache immediately (it has to: the path
may hold a cached `notFound()` from before the add). A page rendered in that gap
therefore publishes an empty skill and, on `loadSkill`'s `cacheLife("weeks")`,
keeps serving it.

Two things close that window, and both must stay:

- **Seeding.** Both adds have already downloaded the whole SKILL.md by the time
  they write the row — `addSkillManually` from the detail endpoint's `files[]`,
  `addSkillFromGitHub` from the repo — so `kickPostAddChain` writes the
  description and body through `seedAddedSkillContent` as its FIRST step, ahead
  of the cache bust. It lives in the chain rather than in the two callers
  because the ordering is the whole point and a caller can silently skip a step
  it owns (one of them did).

  Deliberately **no `syncHash`**: the seeded copy may lag GitHub's, and storing
  its hash would make the next GitHub fetch look like an upstream change. Also
  fill-only, so a relist can't overwrite real content with a stale copy.

- **Immediate publish.** When the content chain later writes a **user-added**
  row's first content, it pings the cache tags from inside that write's own
  transaction (`publishFirstUserAddedContent`) rather than at the chain's
  terminal. Scheduling it transactionally is what stops a publish being lost
  between the commit and a follow-up step; it covers the case where the seeded
  copy was behind GitHub's, and any add path with nothing to seed. Gated on
  user-added rows because each ping expires the content tag catalog-wide.

One consequence worth knowing: a manually added row reaches its first archived
version with **no previous hash**, so `recordSkillVersion` files it as a
`isBaseline` row — a starting point, not an edit — and strips the description
change it would otherwise infer from comparing the file against a row that only
the seed had filled in.

`leaderboard` is an **origin tag set on insert only** (never overwritten) — it
records how the row first appeared, nothing more. Values: `all-time` (leaderboard),
`curated`, `manual`. Note: `reconcileUnseenSkills` passes `leaderboard: "reconcile"`
to `upsertSkillsBatch`, but reconcile only ever patches **existing** rows (its
stale set is existing summaries), and the tag is set-on-insert only — so
`"reconcile"` is never actually persisted as an origin. It's inert; there is no
"reconcile" origin in the data.

## The jobs (production crons gated by `CRONS_ENABLED`)

| Job                            | Cadence (UTC)                                | What it does                                                                                                                                                                                              |
| ------------------------------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `syncSkills`                   | daily 06:00 (~1h walk)                       | Walk the full leaderboard; upsert installs + rank + daily snapshot; stamp `lastSeenInApi`. Owns leaderboard installs. Reschedules itself every 10 pages; retries a failed page. See "The sync walk".      |
| `syncCurated`                  | daily 06:30                                  | Ensure curated skills exist; stamp `curatedOwner`; clear stale `curatedOwner`. **Does not write installs** (`ownsInstalls:false`).                                                                        |
| `reconcileUnseenSkills`        | chained off syncSkills' end (~07:00)         | Keep alive + refresh **healthy off-board** skills via the detail endpoint (installs + snapshot + stamp). Skips broke + dead aliases. **Chains `typesense.syncCatalog` on its terminal exit** (see below). |
| `syncCatalog` (Typesense)      | chained off reconcile + daily 09:00 backstop | Mirror the non-delisted catalog into the Typesense search index (mark-and-sweep). See below.                                                                                                              |
| `markDelistedSkills`           | (chained off syncSkills)                     | Delist skills unseen for 30 days.                                                                                                                                                                         |
| `markStaleContent`             | (chained off syncSkills)                     | Re-flag content by age for re-fetch (GitHub 30 days, GitHub-only 7 days, sites daily, a failed file the next day); drives the discovery/content/audit pipeline.                                           |
| `resolveRepoIdentities`        | weekly Sun 08:00                             | Stamp `githubRepoId` + `repoLiveName` (rename detection) onto **never-resolved** summaries, cached per repo.                                                                                              |
| `refreshCuratedSkills`         | weekly Sun 09:00                             | Detail-refresh the **curated** skills off the leaderboard (their feed's counts aren't used) so their count + chart aren't frozen.                                                                         |
| `reresolveStaleRepoIdentities` | weekly Sun 10:00                             | Re-check **already-resolved** repos past their TTL against GitHub; re-stamp summaries when a repo renamed after it was first stamped.                                                                     |
| `refreshWellKnownIndexes`      | weekly Sun 11:00                             | Re-probe every well-known domain's skills index, at the root and under `BASE_PATHS`; record which skills it advertises. Decides whether the site pages can print an install command at all. See below.    |

### The sync walk

`syncSkills` walks the all-time listing 500 rows a page, ~187 pages for the
~93k-row leaderboard (Oct 2026), at roughly 1,400 rows a minute, so a full
walk takes about an hour. One action can't do that inside Convex's 10-minute
limit, so each invocation walks 10 pages and reschedules itself with its
position, the pinned snapshot `day` and its running totals.

A listing page that fails goes through `withTransientRetry` first (three quick
attempts), then up to 5 delayed retries a minute apart. Only after those does
the walk give up, logging `GAVE UP at page N`; it still runs its terminal
(cache pings, `markDelistedSkills`, `markStaleContent`, reconcile), because the
30-day delist window is what absorbs a bad day. An auth failure or 404 skips
the delayed retries, since it fails the same way every time.

The terminal chains `reconcileUnseenSkills`, passing the walk's `day`. It used
to be a fixed 07:00 cron, which breaks once the walk runs past 07:00: a
reconcile that starts mid-walk can spend calls on rows the walk is about to stamp.

**History, so the old symptom is recognisable.** Until Oct 2026 the walk was one
action that `break`-ed on any non-429 listing error and then finished as if it
had walked everything. skills.sh's listing returns intermittent 500s, so most
days' syncs silently stopped partway: on Oct 22 the walk stamped ~5.5k rows in
its first four minutes and stopped, leaving 48,048 of 58,971 live skills
(13,116 of them with 500+ installs) unstamped that day. Reconcile, which
then had a 3,000-row cap, gave up every day, and installs went days without updating.

## "Seen" and delisting

`lastSeenInApi` = the last time any sync touched a skill. It's stamped by
**`syncSkills`, `syncCurated`, `reconcileUnseenSkills`, and `refreshCuratedSkills`**
(and on manual add/relist) — plus, for `isGitHubOnly` rows only, by the content
pipeline itself (see [GitHub-only skills](#github-only-skills)).

- **`markDelistedSkills`** sets `isDelisted = true` on any non-delisted skill whose
  `lastSeenInApi` is older than **30 days** (`DELIST_THRESHOLD_MS`).
- So **delisted = "no sync kept it alive for 30 days."** Note: a skill off the
  leaderboard but kept fresh by `reconcile`/`refreshCuratedSkills` (i.e. healthy)
  never delists. The detail endpoint _is_ one of the "seen" signals via reconcile.

**What delisting does** (soft-delete, not a DB delete):

- `isDelisted = true`; hidden from all listing/search/recommendation queries (they
  filter `isDelisted = false`).
- Embedding row deleted (drops it from vector search); leaderboard denorm fields
  cleared; pipeline flags (`needsTagging` included) cleared. Tags stay on the
  rows, so a relisted skill keeps them until its re-tag lands.
- **Row is kept** (~1.3 KB summary + skills row) for the delisted count and a
  fast relist. If the skill reappears in a feed, `upsertSkillsBatch` relists it
  (`isDelisted = false`, re-fetch content).

## Blocked sources (`lib/blockedSources.ts`)

Delisting is not a way to take down a malicious skill: the next feed that reports
it relists it, and a delisted page still renders with its install command. For
that there is a blocklist, added Dec 2026 after the "LeaderboardCoup" campaign put
9,566 skills carrying or suspected of carrying a Windows infostealer in our
catalog (488 GitHub repos and 33 `surge.sh` sites). skills.sh's own audits had
rated 3,841 of them "pass", so **an audit verdict is not evidence of safety**.

- **Refused on the way in.** `upsertSkillsBatch` skips a blocked source before
  its relist path, which covers every sync and add. The add flows also refuse it
  up front with a message, and the selection bar leaves one out of a copied
  install command.
- **Nothing to read.** `getBySourceAndSkillId` answers null, so the page is a 404. The well-known prober never contacts a blocked site.
- **`blockedSources:purge`** delists what is already in the catalog, drops the
  sites' skills-index rows, then re-syncs Typesense and clears the listing pages.
  Run by hand after adding to the list, with `'{"dryRun": true}'` first. Then
  run `pnpm purge:production` once the search sync has finished: category pages
  are built from Typesense and carry no cache tag, so nothing else clears them. If the log says a
  Typesense sync was already running, run `typesense:syncCatalog` once it ends.

Unblocking is removing the entry and deploying: the next sync relists the rows.

## Held sources (`lib/sourceHold.ts`)

The blocklist only knows campaigns someone has reported. To catch the next one, a
source we have never seen is kept out when its first skill already has **500+
installs** (`HOLD_MIN_INSTALLS`). We sync daily, so an ordinary new publisher is
first seen with a handful. Measured over the eight weeks to Dec 22 2026, the rule
describes all 521 campaign sources and 54 of 1,457 legitimate ones.

- **Where.** `upsertSkillsBatch`'s insert path, for the all-time feed only. The
  listing is sorted by installs, so a source's most installed skill arrives first
  and decides for the rest. Curated sources and admin adds skip it. A row
  left by the old public add page (`publicAdd`) doesn't make its source count as
  known.
- **What a hold is.** A `heldSources` row and nothing in the catalog: no page, no
  search entry, no content fetch, no embedding.
- **Renamed repos are let in.** skills.sh carries installs over to a repo's new
  name, so a rename looks exactly like a popular stranger: 39 of those 54. After
  each sync `heldSources:releaseRenamed` asks GitHub for each waiting repo's id,
  which a rename doesn't change. If we list that repo under another name the hold
  is approved, and if that other name is blocked it is rejected. A repo whose old
  name has no id yet waits for the weekly `resolveRepoIdentities`. A skill renamed
  inside a repo we list was never held.
- **How it ends.** As above, or approve or "Keep hidden" on `/dev`, or, except for
  a same-day batch, by itself after 14 days if skills.sh still lists the source. Approved sources appear on
  the next sync. Decisions ignore letter case, as GitHub does.
- **Small sources wait for an account check.** A new GitHub source under 500
  installs gets an `unchecked` row. Right after the sync, `heldSources:checkAccounts`
  asks GitHub when each account was created and decides them together. When 5 or
  more (`SAME_DAY_ACCOUNTS`) first seen within 30 days share a creation day, those
  still waiting are held as a batch, and a batch never ends by itself. Ones let in
  on earlier days stay listed, and `/dev` names them. Days that could still become a
  batch wait while GitHub hasn't answered for every account. A new name for a
  blocked repo is recognised by its GitHub id and rejected. A source whose
  account GitHub no longer has is held like any other. The rest are approved and
  listed by the next sync, so a new publisher appears a day later than before.
  Dec 26 2026 is why: one operator got 57 repos in, with about 90 installs each,
  from 57 accounts created on one day. Among 822 real publishers first seen over six
  weeks, no more than 3 shared a day within a month.
- **What it misses.** A source that starts under 500 and is inflated later, an
  established repo that turns malicious, fakes whose accounts were created on
  different days, and many small repos from one account.
- **An empty catalog holds nothing** until its oldest row is a day old, so a fresh
  deployment can fill itself.

## GitHub-only skills

A skill can be wanted in the catalog while being **absent from skills.sh
entirely** — not on the leaderboard feed _and_ 404 on the detail endpoint. The
`/dev/add-skill` form offers this path only as a fallback: it tries
`addSkillManually` first, and on a detail 404 calls `previewGitHubSkill`, which
resolves the SKILL.md in the repo and shows the admin the exact file path +
parsed name to confirm before `addSkillFromGitHub` writes anything. The
confirmation step is deliberate — an automatic fallback would let a mistyped
slug silently bind to the wrong SKILL.md.

**The old public add page.** Until Dec 2026 any signed-in user could add a skill
at `/add`. The 36 rows it left are marked `publicAdd`, and they don't make their
source a known one for the new-source hold (`convex/lib/sourceHold.ts`).

**Kept out of search engines until adopted.** A row with `isGitHubOnly` is
excluded from `listSitemapEntries` and its pages carry `noindex`
(`skillOverviewHead` and `skillTabHead` in `src/lib/skill-routes.tsx`). Adoption
clears the flag, and the skill becomes indexable with no extra step. In-app
search still includes them.

**Slug aliasing (folder name vs frontmatter name).** skills.sh derives a skill's
slug from its SKILL.md frontmatter `name`, but a pasted GitHub deep link only
carries the SKILL.md's **folder** name — and repos that namespace their skills
make the two differ (`vercel-labs/agent-skills` ships
`skills/react-view-transitions/SKILL.md` named `vercel-react-view-transitions`).
So `previewGitHubCore` applies its priority rule twice: once under the typed
slug, then — only when the resolved file's frontmatter name canonicalises to
something else — again under that alias. The rule itself lives in ONE place
(`terminalFor`), so the two passes cannot drift; it mirrors `manualAddCore`'s
ordering, including the exception that a live **GitHub-only** row must not
short-circuit ahead of the listing check (that row is exactly what the adoption
path exists to upgrade). The alias pass can return `already_exists` (naming the
real row so the UI links it) or `on_skills_sh_as_alias`, which the clients use
to re-run Branch 1 under the slug that actually resolves. Without it, a listed
skill reads as "not on skills.sh".

The **confirm** action re-runs the whole probe, so it can return any of those
same statuses (the listing can appear in the seconds between preview and
confirm, which is what the re-check is for). It RETURNS them rather than
throwing, and the client routes them through one dispatch shared with the
preview — so a refusal at confirm time gets the same alias re-add and the same
sentence as the identical refusal a step earlier. Rate limits and network
failures still throw, because they aren't verdicts about the skill.

Adopting the alias as a row's **stored identity** is gated harder than merely
checking it, because a `skillId` is permanent and is also a single URL path
segment. All four must hold:

- `canonicalSlug` (convex/lib/skillMatch.ts) accepts it — `^[a-z0-9.-]+$`
  **plus at least one alphanumeric**, so `.`, `..` and `---` are rejected too
  (the charset alone admits them, and `encodeURIComponent` leaves `.` intact,
  so `..` would normalise a segment away in the skills.sh request path).
  `kebabCase` is a comparator that only lowercases and collapses `[\s_]+` runs, so
  `/`, `&`, `(` and friends survive it; persisting one writes a row whose
  detail page 404s forever and whose install command is dropped.
- The file was bound by **folder name** (`matchedBy === "dir"`), i.e. the
  caller pointed at this exact skill. A frontmatter match must never name a
  skill on a write. Since the resolver moved to `matchesSkillIdExactly` this
  gate is belt-and-braces for most of the write (an exact frontmatter match means
  the name equals the separator-folded typed slug, which also forces the slug
  all-lowercase — the `MySkill` → `myskill` adoption happens on the `"dir"` arm,
  not this one). What it still refuses here is padding: `canonicalSlug` trims and
  `kebabCase` does not. It also still governs whether
  `on_skills_sh_as_alias` may fire, and that status re-runs the add with no
  confirmation.
- **Nothing claims the typed slug.** A delisted row there gets RELISTED rather than orphaned beside a fresh alias row.
- Discovery will still bind the previewed file (`aliasBindsSameFile`) — its
  pass 1 is `skillMdByDir.get(skillId)`, so a different SKILL.md in a folder
  named like the alias would win instead, and the card would have vouched for a
  file the pipeline never fetches. False whenever the tree wasn't listed.

Failing the first two gates keeps the typed slug, which is safe because
discovery's folder pass binds it by construction.

Failing the LAST gate **refuses the add** (`alias_unverifiable`) instead. This
is the one case where we know the right slug and can't store it, and writing the
typed slug anyway would work in the narrow sense — discovery binds it — while
producing a slug skills.sh never emits, so the row could never be adopted and
reconcile would skip it forever. A permanently stuck row repairable only by
hand is worse than an error, especially since the realistic cause (a rate limit
or a GitHub blip) clears on its own. The refusal carries `cause`, naming the
obstruction rather than the remedy: `"conflict"` is a folder we SAW claim the
alias; `"unlisted"` is a file listing we never got, which `fetchRepoTree` cannot
distinguish between a transient rate limit and a permanently too-large tree — so
the copy hedges instead of promising a retry works. A delisted row already on the
typed slug is exempt: relisting it beats both writing a new row and erroring out.

Note the asymmetry with discovery this closes: discovery's own no-tree fallback
probes `skills/<skillId>/SKILL.md` from the STORED slug, so adopting an alias
without a verified folder list would leave discovery probing a path that doesn't
exist and stamping `skillMdUrl: ""` — a contentless row. Keeping the typed slug
is genuinely the only thing that _works_ there, which is why the gate refuses
rather than picking the other slug.

**Finding the ones that slipped through.** `githubOnlyAudit.auditGitHubOnlySlugs` (a
read-only admin **action**, behind a "Run audit" button on `/dev/add-skill`)
walks the `by_isGitHubOnly` index on `skillSummaries` and flags rows whose stored
`skillId` differs from `canonicalSlug(frontmatter name)`. It is **paginated,
newest first**: one call audits up to `AUDIT_PAGE_SIZE` (200) rows and returns a
`cursor`, and the card offers "check the next page" until the cursor comes back
null, accumulating into one report. So the whole population is reachable while
each call stays bounded, and what bounds it is the **fetch loop**: every row
costs a GitHub round trip inside an action that has a time limit. The DB read is
the cheap half (`skillSummaries` rows are ~1.3 KB, and `embeddingCoverageStatsBatch`
pages the same table 1000 at a time). The cursor lives on the client rather than
being persisted: an audit answers "is anything wrong right now", so resuming a
run from hours ago would be a stranger contract than continuing the one in front
of you.

Two ways such a row got written, **both now closed at the source**:

- The add took the folder slug outright, before the alias pass existed. The path
  that kept producing these (an unverifiable alias falling back to the folder
  slug) now refuses instead: `alias_unverifiable`, above.
- A **partial** name bound the file through `matchesSkillId`'s prefix arm while
  the typed slug was kept, so typing `owner/repo/panel` for a skill named
  `panel-review` wrote the row as `panel`. The resolver now uses
  `matchesSkillIdExactly`, so a partial name resolves to nothing and the caller
  gets told the slug must be the folder or the exact name from the file.

So the audit is now looking for history plus insurance against a regression,
rather than for a live leak. Production audited clean in Jul 2026 (zero
mismatches).

The prefix arm itself is untouched for **discovery**, where a loose match is the
safety net for skills.sh's non-obvious slug derivation. A wrong guess there is not
free: it binds the wrong file's URL and the content pipeline serves that body. But
it is **repairable** (tighten the rule, re-run discovery, the row rebinds) and it
never touches the row's identity, which is what made the same looseness
unacceptable on the add path. The two callers are deliberately different; see
`matchesSkillIdExactly`'s doc for why stricter-here is safe and looser-here would
not be.

Rows it can't judge (no discovered URL, fetch failed, gone (404), no frontmatter
`name`, a name that isn't sluggable) are reported separately from mismatches —
"we couldn't look" must not read as "we looked and it's wrong". It only reports;
re-slugging is a per-row human decision, and `githubOnlyAudit.ts`'s header
records why there is deliberately no fix button.

**Why it's an action and not a query.** `skills.content` is NOT the SKILL.md —
`extractBodyContent` strips the YAML frontmatter before storing, so `content` is
the markdown body alone and the frontmatter `name` is recorded nowhere in the
database. An audit reading `content` therefore finds no `name` on any row,
files every one as unjudgeable, and still reports zero mismatches: a false
negative shaped exactly like a clean bill of health. (That was the first
implementation; a run against a real deployment is what caught it.) So the audit
re-fetches each row's stored `skillMdUrl` — the URL discovery already bound,
which means it judges the same file the content pipeline fetches, the one whose
name decides the slug.

The feature lives in **`convex/githubOnly.ts`** (resolver + preview + confirm),
with the slug audit in **`convex/githubOnlyAudit.ts`** and the write policy it
shares with the preview in **`convex/lib/slugDecision.ts`** (pure, unit-tested).
SKILL.md-to-slug matching lives in `lib/skillMatch.ts`, but the two callers there
are deliberately different: the preview uses `matchesSkillIdExactly` (it invents a
permanent slug), discovery keeps the loose `matchesSkillId` (it hunts for the file
behind a slug skills.sh already assigned). They still bind the same file, by ORDER rather than by sharing a rule: discovery
tries the folder, then exact names across EVERY candidate, and only then its
loose loop. The global two-phase shape is the invariant — an earlier version ran
both rules inside one per-file loop, so a loose hit on an early file beat an
exact hit on a later one and the two sides could select different files. The lifecycle
consequences of the flag stay where the lifecycle lives: `skills.ts`
(heartbeat + adoption + cap exemption), `reconcile.ts` (skip), `devStats.ts`
(diagnostics exclusions).

Such a row carries **`isGitHubOnly: true`** (on both the skills row and the
summary, since the hot scans read summaries only) and `installs: 0`.

**Liveness: the GitHub heartbeat.** No skills.sh feed will ever stamp these
rows, so `updateDescription` stamps `lastSeenInApi` itself whenever a raw
SKILL.md fetch succeeds — on the unchanged-hash path too, since identical
content still proves the repo is serving the file. `markStaleContent` re-flags
their content every 7 days (`GITHUB_ONLY_REFRESH_MS`), comfortably inside the
30-day delist window. From Aug to Dec 2026 they shared the 30-day GitHub backstop,
and all four were delisted. **This is
why no delist exemption exists:** if the repo dies, fetches fail, the stamps
stop, and `markDelistedSkills` removes the row on the normal 30-day track.
(Discovery never permanently exhausts for these rows — they're exempt from the
`MAX_DISCOVERY_FAILURES` cap and retry on the rediscovery cadence, since no
feed ever resets their counter — but failed fetches produce no heartbeat
regardless, so the dead-repo path is unchanged.) "Seen" keeps meaning
"something proved it alive"; only the prover changes.

**Reconcile skips them** (`reconcile.ts`, alongside the dead-alias skip): the
detail endpoint can only 404, so a call is pure waste, and an unstamped "gone"
row would otherwise sit at the head of the oldest-first scan forever — the
starvation hazard documented at that batch slice.

**Adoption — two routes.** The moment any skills.sh feed reports the skill,
`upsertSkillsBatch` clears `isGitHubOnly` (the `adopting` branch) and ordinary
rules resume: reconcile refreshes it, `syncSkills` owns its installs and writes
snapshots, the 30-day delist applies normally. Adoption is forced through the
"something changed" sub-case so it can't land in the `nothingChanged` fast path,
which patches `lastSeenInApi` alone and would leave the marker (and reconcile's
skip) set permanently. Matching is purely on `(source, skillId)`, so nothing
else is needed — but the manually-entered source/slug must match what skills.sh
eventually publishes, or you get a second row instead of an adoption.

Feeds alone are NOT a guarantee, though: a skill can be listed on skills.sh
(detail 200) yet absent from every feed — the exact coverage gap manual add
exists for. So `addSkillManually` is the **on-demand adoption route**: its
precheck deliberately does NOT short-circuit to `already_exists` for a live
GitHub-only row; it probes the detail endpoint, and on 200 runs the normal
upsert (which fires the `adopting` transition) and reports `status: "adopted"`.
If detail still 404s, it reports `already_exists` — the row stays GitHub-only.
"Re-run the normal add once it's listed" is therefore a real recovery path, not
just advice.

**What's degraded** (none of it errors): `installs` reads 0 and `installRank` is
unset until adoption; the install chart never renders (too few snapshot points);
audits are permanently `"unknown"` because the audit endpoint 404s (handled
by design in `audits.ts`); Typesense indexes the row but it ranks last on
install-weighted sorts. Content, embeddings, `syncHash` fork/alias detection and
the install command all work unchanged — they were never skills.sh-dependent for
GitHub sources.

## Dead-but-installable skills & the "Fix 2" decision

**The case.** A skill can be **gone from skills.sh** (detail endpoint 404s, off the
leaderboard) while its **GitHub repo still serves SKILL.md**. Our content fetch keeps
succeeding, so it stays `isRefreshHealthy = true`, but `reconcile` can never stamp it
(detail 404s). It just ages out and `markDelistedSkills` removes it at **30 days**.

**Decision (2026-06): the 30-day timer handles this; do NOT add a faster delete.**
A read-only diagnostic (`devStats.countDeadButInstallable`) measured the standing
population on prod at **0** (at 3, 7, and 14 days unseen-but-healthy). The idea we
considered ("Fix 2": treat N consecutive detail-404s as a fast-delete signal) would
only ever shorten the grace period — the same removal already happens at 30 days —
so it trades robustness (against skills.sh outages, and against our own reconcile
stalling) for a fresher catalog, to solve a population that doesn't exist. It's
deferred, not rejected.

**Trigger to revisit (surfaced where you actually look — not buried in logs).** A
stats recalc counts this population (`syncStats.deadButInstallable`: healthy +
unseen >14 days, a week past its due refresh) and the **`/dev` dashboard shows it as
a stat card** that flips to a warning badge when it climbs (>500).

**That recalc is MANUAL as of Sep 2026** — it was chained off the daily sync and was
unchained because it full-scans `skillSummaries` to feed a page only an admin opens
(see `convex/leaderboards.ts` for the bandwidth argument). So the card is only as
fresh as the last press of "Recalculate stats"; `/dev` states its age and flags it
stale after 48h. Press it before reading this number, or the tripwire reads 0
because nobody asked, not because the population is 0. That's the primary signal. About 3% of
off-board skills are gone from skills.sh, so a few hundred is normal; a jump means
skills.sh dropped a batch of skills whose repos are still alive, or reconcile has
stalled. (Secondary breadcrumb: `reconcile` also `console.warn`s when a run's
`gone` crosses `RECONCILE_GONE_WARN` (500), for anyone streaming logs to alerting.)
To quantify on demand, run `devStats.countDeadButInstallable`.

**Pre-decided design IF it ever becomes real** (so this isn't re-litigated):

- A **consecutive-confirmed-404 counter at ~7 days** — NOT lowering `DELIST_THRESHOLD_MS`.
  The counter acts on positive evidence (skills.sh actually returned 404 N times); a
  shorter blanket timer would also fire when _our_ pipeline (reconcile) merely stalls.
- **Exempt `leaderboard: "manual"` skills** — they're deliberate admin curation, the one
  place a fast auto-delete is most likely to be wrong.

## Install-count ownership (who writes `installs`)

Who writes the install count, by skill state. The leaderboard's count wins. The detail
endpoint is for skills the leaderboard doesn't count: it is right for nearly all, but
far too low for a few, so it must never replace a leaderboard count:

- **On the leaderboard** → `syncSkills` (the leaderboard count is authoritative;
  it also sets `installRank` + writes the daily snapshot).
- **Off-board but healthy** (coverage-gap or manually-added) → `reconcileUnseenSkills`
  via the **detail endpoint** (reliable for live skills).
- **Curated, off the leaderboard** → `refreshCuratedSkills` via the detail endpoint,
  **weekly**. Nothing else covers these, because `syncCurated` marks them seen every
  day. It goes by whether the walk wrote a count in the last three days (one
  walk can stop partway), not by `installRank`, which
  outlives a place on the leaderboard: until Dec 2026 that left out 322 skills. It must
  not take the ones on the leaderboard. For a few the detail count is far too low, and
  on Dec 27 2026 it replaced `stripe-best-practices`' 111,055 with 34,878 for a day.
- **Dead renamed aliases** → nobody refreshes them (detail returns a stale,
  inflated count for a renamed repo's old name — see [dead-alias skip](#dead-alias-skip)).

Why not just use the **curated endpoint's** install number daily (cheap)? Because
the curated feed is a **periodic snapshot**, not a live count. Its `generatedAt`
lags weeks (measured **26 days stale** on 2026-06-23). The numbers are the right
_magnitude_ — never inflated — but frozen in the past, so they read low by however
much a skill grew since the snapshot (sampled ratios **0.83-0.99** vs the live
detail count, worst ~15% low for fast-growers like `nuxt/ui`). Two consequences:
(1) writing them over `syncSkills`'s live leaderboard count would drag accurate
counts backward and sawtooth the chart — hence `ownsInstalls:false`; (2) reading
them _daily_ buys nothing, since the snapshot only changes ~monthly (you'd get the
same frozen number for weeks, then a step). The **detail** endpoint is live
(though too low for a few skills), so these curated counts come from there, weekly, to
bound per-skill cost.
Re-check `generatedAt` periodically: if skills.sh starts regenerating curated
daily, using it directly could become viable.

## How a skill's SKILL.md gets found (`discoverSkillMdUrls`)

A row stores `source` + `skillId` + name. It does **not** store the file's path,
so the location is re-derived from the slug — at insert, whenever a content fetch
404s (which clears `skillMdUrl` and re-flags `needsDiscovery`), and on the
rediscovery cadence. Any reasoning of the form "we resolved the right file once,
so we're safe" is therefore wrong: the lookup runs repeatedly over a row's life.

Two passes over the repo tree, plus a probe fallback when the tree can't be
listed:

1. **Folder name matches the slug.** Bound straight from the tree, without
   opening the file.
2. **Exact frontmatter name across EVERY remaining candidate**, then and only
   then **the loose `matchesSkillId`** over what is left. The two phases are
   global, not per-file: running both rules inside one per-path loop let a loose
   hit on an early file beat an exact hit on a later one, which is how discovery
   and the (exact-only) preview could bind different files. The loose phase costs
   no extra requests — it reuses the bodies the exact phase already read.

The **tree-unavailable fallback** (409 too large, rate limit) probes the
conventional paths with a HEAD and binds the first that answers.

**A verification step in pass 1 was tried and reverted (Jul 2026), and the
measurement is worth keeping.** It opened each folder-matched file and refused the
bind when the file's own `name` was a _different_ known skill's slug, to catch a
folder holding the wrong skill's file. `bindAudit.ts` then asked the same question
across production: of **13,080 judged rows, ZERO** had a confirmable wrong bind,
and **12** would have had a healthy bind refused.

The clearest is `nextlevelbuilder/ui-ux-pro-max-skill`, which has two folders
named `slides` holding two different skills — and both files call themselves
`slides`. The check would have detached the file under `.claude/skills/slides`
from `ckm:slides` (~32k installs) on the strength of a name that does not identify
its owner.

**So the durable lesson is about the `name` field, not about the check.** A
SKILL.md's `name` is not a reliable identity claim:

- skills.sh derives slugs from it in ways `kebabCase` cannot reproduce — prefixes
  stripped (`webflow-mcp:site-activity` → `site-activity`), punctuation collapsed
  (`Update Pub/Sub Emulator` → `update-pubsub-emulator`). Underscore conversion
  used to be on this list; it is not, because `kebabCase` now folds `_` like the
  official CLI does.
- Sometimes the slug is not derived from the name at all — `tailwind` →
  `tailwind-css` can only have come from the folder. The rule stated elsewhere in
  this document as "skills.sh derives a slug from the frontmatter name" is a
  partial truth, reliable enough for the ADD path (where we invent the slug) and
  not reliable as an identity check on existing rows.
- Repos reuse the same name across folders.

A name/slug mismatch is therefore normal — **49 of 13,080 judged rows** in the
latest production run (Jul 2026, after the `kebabCase` underscore alignment) —
and is not evidence that the wrong file is attached. Detection now lives in
`bindAudit.ts`, run on demand, rather than in the nightly path; its module header
carries the breakdown of the 49.

The alignment is confirmed by that run: the pre-alignment count was 50, exactly
one row dropped out, and it is the one that motivated the change —
`github/gh-aw/http-mcp-headers`, whose file is named `http_mcp_headers`.

Cost: pass 1 fetches nothing (it reads only the tree), as it always did — the
verification step that added a fetch per folder-matched skill was reverted with
the check itself. Pass 2 changed: a skill matching only LOOSELY no longer ends the scan, because
every candidate must be read before the loose phase can begin. Exact matches still
exit early, and the worst case (nothing matches) is what it always was. Bounded
either way, and these are now fetched 10-wide where they used to be serial, so
wall-clock likely improved even where the request count rose.

**Where this lives (Jul 2026).** The decision is `convex/lib/discoveryPlacement.ts`
— `planDirPlacements` for pass 1, `planNamePlacements` for pass 2 — and it is
unit-tested there. `discoverSkillMdUrls` supplies the reads and applies the result;
it holds no part of the rule. Pass 2 takes its file reads as an injected
`NameReader`, so a test can watch which batches it asks for, which is what makes
"the loose phase waits for every candidate" and "an exact match cuts the walk
short" observable instead of merely argued. One consequence worth knowing: pass 2's
binds are applied after all reads finish, so a crash mid-walk persists none of them
rather than some — the row keeps `needsDiscovery` and the next sync retries.

## What the official CLI actually specifies (vercel-labs/skills)

Read from the source in Jul 2026, after a production bind audit showed 50 rows
whose stored slug disagrees with their file's `name`. Recorded here because this
repo had been reasoning from inference about rules that are written down.

**Name normalisation.** `src/skills.ts`:

```ts
function normalizeSkillName(name: string): string {
  return name.toLowerCase().replace(/[\s_]+/g, "-");
}
```

Our `kebabCase` is now identical. It previously omitted `_`, which was a
near-copy missing a character class rather than a decision, and it produced a
real false mismatch (`github/gh-aw`, file named `http_mcp_headers`, slug
`http-mcp-headers`).

**Identity is the frontmatter `name`.** The CLI matches on it and dedupes on it,
first-discovery-wins, with the directory basename only as a fallback when
matching lock entries. The README specifies `name` as a "unique identifier
(lowercase, hyphens allowed)" — so title-cased names like `Update Pub/Sub
Emulator` are spec violations, which is why any normalisation is needed at all.

**Search order is defined, and ours is not.** The CLI walks, in priority order:
the repo root (depth 1), then `skills/`, `skills/.curated/`,
`skills/.experimental/`, `skills/.system/`, then ~20 agent dirs (`.claude/skills`,
`.agents/skills`, …) — the containers two levels deep — and only falls back to a
recursive depth-5 scan. Our discovery walks the whole tree and takes any
`*/SKILL.md`, resolving a duplicate folder name by tree order (last wins). If a
`byDir` tie ever needs breaking, that priority order is the defensible rule; see
the two-`slides`-folders case above for a repo where it would matter.

**What the CLI does NOT tell us.** How skills.sh turns a name into a registry
slug. That is server-side and not in this repo, and the audit's evidence says it
is not a pure function of the name — see the derivation list above, which this
section deliberately does not restate. Treat "the slug is derived from the name"
as a good default for the ADD path, where we invent the slug, and not as an
identity check on existing rows.

## Content states (independent of delisting)

| State         | Meaning                                                             | In app?                       | Content    |
| ------------- | ------------------------------------------------------------------- | ----------------------------- | ---------- |
| Healthy       | working SKILL.md URL, no fetch error, discovery not exhausted       | yes                           | loads      |
| Content-error | 1st content-fetch failure, tried again the next day                 | yes, "install may fail" badge | last-good  |
| Exhausted     | discovery failed `MAX_DISCOVERY_FAILURES` (3) times → stop retrying | yes (degraded)                | stale/none |

These do **not** delist a skill — an exhausted skill stays listed, just degraded.
It only delists if it _also_ goes 30 days unseen. Active installs reset
`discoveryFailCount` (a live repo signal), unsticking a previously-exhausted skill.

## Snapshots (the install chart)

One `skillSnapshots` row per `(skillDocId, day)`, where `day` is the LA-timezone
calendar day. Written by whoever owns installs (`syncSkills`, `reconcile`,
`refreshCuratedSkills`) when `ownsInstalls` is true. **Day pinning:** jobs pin the
day once up front to the LA day of ~06:00 UTC, so a run that crosses LA
midnight, or a rate-limit reschedule, still files into one consistent bucket.
`syncSkills` pins it at its start and hands it to the reconcile it chains;
`reconcileUnseenSkills` falls back to `appDay(now - 1h)` when started by hand.

## Reconcile = keep-alive for off-board skills

`reconcileUnseenSkills` (chained off the end of the daily sync walk, ~07:00):

1. Scan stale rows via the `by_isDelisted_lastSeenInApi` index range
   (`eq("isDelisted", false).lt("lastSeenInApi", cutoff)`, cutoff =
   **23h** pinned once per run) — reads only the stale
   set, not the whole catalog. The same index backs `markDelistedSkills`' 30-day
   scan. Both `isDelisted` and `lastSeenInApi` are **required** fields, so the
   range has no `undefined` edge case (see Migration notes).
2. Keep only rows **due**: 500+ installs (`POPULAR_INSTALLS`), or unseen for
   `REFRESH_AFTER_MS` (7 days, less an hour for jitter). Of those, only **healthy** (`hasSkillMdUrl && !hasContentFetchError &&
discoveryFailCount < 3`), **not a dead alias** (`repoLiveName` equals `source`,
   ignoring case: skills.sh lowercases names and GitHub doesn't),
   and **not `isGitHubOnly`** (detail can only 404 for those — see
   [GitHub-only skills](#github-only-skills)).
3. Detail-refresh each (installs + snapshot + stamp), one page of 150 per
   invocation, self-scheduling with a cursor. Broke, renamed and 404ing skills are
   left unstamped, so they delist, and the cursor moves past them.
4. Stop after `MAX_REFRESH_PER_RUN` (5,000) calls. The next daily run carries on
   from the oldest. This is what keeps a long sync outage, when the whole catalog
   looks due, from flooding the API.

**Why so many skills are off-board.** The all-time listing is a full window:
skills.sh serves at most 100,000 rows, and ours comes to about 92,700. Every new
skill pushes the least-installed one out, so the lowest listed count rose from
about 45 to 62 installs between Nov 22 and Dec 22 2026 and a few hundred skills
left each day, 6,399 of them on Dec 22. They are still live: 62 of 64 sampled had
a page on skills.sh.

**Why weekly.** Off-board skills barely gain installs, and about 12,000 were due
in Dec 2026, so weekly is about 2,000 calls a day against a limit of 600 a minute.
Weekly also leaves three more weeks of tries before the 30-day delist. The cost is
an install chart with a point a week for these skills. The few live off-board
skills with 500+ installs (26 on Dec 23 2026) stay daily, because their counts do move.

**History.** Until Dec 2026 this ran daily and gave up entirely when more than
3,000 rows looked stale, taking that as a failed sync. The off-board population
passed 3,000 for good in November, so the job did nothing for a month and about
4,500 live skills, nearly all under 50 installs, were delisted.

## Category tagging (`tags.tagSkillsBatch`)

Every skill carries category tags from a fixed list of 28
(`convex/lib/categories.ts`), assigned by TypeSafe's Jev model. Jev returns
probabilities, not text: one request per skill asks a yes/no per category plus
a "pick one" main category, and `deriveTags` turns the answers into tags (the
main category when its confidence is 0.5+, plus any category at 0.6+).

- **Work-set.** `needsTagging` on the `skills` row only, with the
  `by_needsTagging` index. Set everywhere `needsEmbedding` is: insert, relist,
  and a real description/body change (`hasActualChange`, so a frontmatter-only
  `version:` bump doesn't re-tag). Cleared on success, on delist, when Jev
  rejects the input (`tagSkipReason`), and without a call for skills under the
  install floor (see "Embedding & tagging install floor" below).
- **Scheduling.** Started next to `embedSkillsBatch` at the end of both content
  chains. 25 skills per batch in parallel, 1.5s between batches, which stays
  under Jev's 1,200 requests/minute. A skill that errors (after the SDK's own
  retries) stays flagged and the chain moves on; only a batch where every
  request failed stops the chain, and the next content chain resumes it. If
  the content changes while a skill is being tagged, the new tags are stored
  but the flag stays set. No key (`TYPESAFE_API_KEY`) means a logged no-op, not
  a failure.
- **Storage.** `tags` (derived, main category first) is mirrored to the
  summary and indexed in Typesense as a filterable field. The raw answers
  (`tagScores`, `primaryCategory`, `primaryCategoryConfidence`) stay on the
  skills row so a cutoff change can be re-applied without calling Jev again.
  `tagsModel` pins the model version and `tagsVersion` the definitions version.
- **Why only on change.** Jev's scores move by about ±0.02 between identical
  requests, so re-tagging unchanged skills would make borderline tags flicker.
- **Lag.** Tags usually land before the chain's `publishSkillUpdate` and the
  07:00 Typesense sync. A large batch can miss both, and those tags then show
  up a day later. The chain sends no cache ping of its own.
- **Re-tagging** after a definitions change: bump `CATEGORIES_VERSION`, then
  `npx convex run tags:markAllForTagging [--prod]` (flags every live skill and
  starts the chain). `'{"limit": 200}'` flags a sample first. The first run on
  a deployment is also its backfill.

## Embedding & tagging install floor (`lib/aiFloor.ts`)

Only skills with **500+ installs** get the two paid enrichment steps: a Voyage
embedding (repo matching) and Jev category tags. GitHub-only and curated
"Official" rows are exempt. Everything is still synced, listed and
keyword-searchable; the floor only decides who gets a vector and fresh tags.

Why: the all-time leaderboard grew from ~16k to ~93k rows between Sep and Oct
2026, nearly all of it long tail (measured Oct 2026: ~650 installs at rank
16,000, ~100 at rank 50,000, ~47 at rank 80,000). The app runs at a loss, and
embedding plus tagging every row cost money for skills that almost never make
a useful repo match. 500 keeps roughly the top 19k.

- **Enforced by the workers, not at flag time.** `needsEmbedding` /
  `needsTagging` are still set everywhere they were. `embedSkillsBatch` and
  `tagSkillsBatch` clear the flag on a below-floor row without calling out,
  and chain without the rate-limit delay when a batch made no calls.
- **A below-floor skill loses its vector.** `dropEmbeddingsBelowFloor` deletes
  the `skillEmbeddings` row and clears `hasEmbedding` / `skillEmbeddingId` on
  the summary. Keeping it would risk leaving a vector from an older model in
  the index. Tags are kept: they cost nothing and the category filter still
  uses them.
- **Climbing past the floor re-queues.** `upsertSkillsBatch` sets both flags
  when a sync moves `installs` from under 500 to 500+. Falling below does
  nothing until the next content change sends the skill through a worker.

## Typesense search mirror (`syncCatalog`)

The home + picker search is served **browser-direct from a self-hosted Typesense**
(Railway), not from Convex. `typesense.syncCatalog` keeps that index a mirror of
the non-delisted catalog. It's the **terminal step of the daily pipeline** — the
detailed engine contract lives in `docs/search-overhaul.md`; what matters for the
lifecycle:

- **Scheduling.** NOT a fixed-time cron primarily: `reconcileUnseenSkills` chains
  it on its terminal exit (`reconcile.ts` `chainTypesenseSync`, gated on
  `CRONS_ENABLED` and skipped on `dryRun`), so it indexes installs/delist flags
  only after they've settled for the day. A **daily 09:00 backstop cron** exists
  because Convex doesn't retry actions — if reconcile throws mid-flight its chain
  link never fires, and the backstop bounds staleness to ~24h.
- **Run lock.** A single-row `typesenseSyncLock` table serializes runs: two
  overlapping mark-and-sweep walks could cross-stamp and delete live docs, so a
  second start is a loud no-op (and the backstop overlapping the chained run is
  therefore free). Released on every terminal exit AND on throw; a stale lock past
  a 1h TTL is stealable.
- **Mark-and-sweep.** Every non-delisted summary is upserted stamped with the run's
  start time; a doc left with an older stamp (delisted / renamed away) is swept.
  The walk uses the **immutable `by_isDelisted` index** (not `by_isDelisted_installs`)
  so a concurrent `installs` write can't reorder it and skip a live row. A doc that
  fails to import keeps its old stamp and is **excluded from the sweep** (by id) so
  it isn't dropped while live; only a mass failure (> `SWEEP_EXCLUDE_CAP`) skips the
  sweep wholesale. **The mirror can strand a stale doc for a run, but never deletes a
  live one.** A schema/validator mismatch is caught loudly at start by
  `assertSchemaMirror`.

## Duplicate / rename detection (Phase 2)

**Two unrelated notions of "duplicate" — don't conflate them:**

- **`isDuplicate`** is skills.sh's _own upstream fork flag_, mirrored onto the row.
  It only default-filters a row out of list/search/recommendations. We don't
  compute it.
- **Phase 2 (`copyCount` / `getSkillCopies`)** is _our_ content/rename detection
  below. It powers the "N copies" chip and the detail-page "Also available at".

They're independent: a row can be `isDuplicate: false` yet have `copyCount > 0`
(it has aliases/forks but skills.sh didn't flag it), or vice versa. The rest of
this section is only about the Phase 2 notion.

Two relationships, two signals (install count is **not** used — a dead alias can
have the most installs):

- **Aliases** (same repo, renamed): `resolveRepoIdentities` resolves each GitHub
  source to its stable `githubRepoId` + current `repoLiveName` (a renamed repo
  301-redirects to its live name, same id). Same `repoId` + slug under different
  `source` = aliases; the live one is the `source` matching `repoLiveName`.
  `resolveRepoIdentities` finds its work via the `needsRepoResolution` flag (set
  true on GitHub-row insert, cleared when stamped) + the `by_needsRepoResolution`
  index — the same work-set pattern as `needsDiscovery`/`needsContentFetch`/etc.,
  so it reads only unresolved rows instead of scanning the catalog. It stamps each
  **once**; `reresolveStaleRepoIdentities` re-checks aged repos (TTL
  `RERESOLVE_TTL_MS`) to catch a repo that renames _after_ it was first stamped
  (see edge cases).
- **Forks** (different repos, same content): same `syncHash` across different
  `githubRepoId`.

`copyCount` (aliases + forks) is denormalized onto each summary for the list
"N copies" marker. It's maintained solely by the weekly `computeCopyCounts`
full-recompute (chained off `resolveRepoIdentities`) — see the `copyCount`
maintenance edge case below.
`getSkillCopies(source, skillId)` returns `{ renamedTo, aliases, forks }` at
request time via two indexed lookups (`by_repo_skill`, `by_syncHash`).

**UI** (`skill-detail-page.tsx`, `skill-copies.tsx`, `skill-card.tsx`):

- Renamed alias → info banner linking to the live skill.
- "Also available at" section: "Other names for this repo" (aliases) + "Different
  repos, same content" (forks).
- List/search rows → quiet "N copies" chip when `copyCount > 0`.

### Dead-alias skip

`reconcile` and `getSkillCopies`/`copyCount` skip dead aliases
(`repoLiveName` set and ≠ `source`, ignoring case). The detail endpoint serves a stale, inflated
count for a renamed repo's old name (e.g. qu-skills detail = 320k vs real ~12), so
refreshing from it would re-introduce inflation. Dead aliases are duplicates of
the live repo; off-board ones simply delist.

## Edge cases & known non-issues

- **Curated endpoint installs unreliable** → curated counts come from detail
  (weekly), not the curated feed. (See ownership above.)
- **Detail unreliable for renamed aliases** → handled by the dead-alias skip.
- **Exhausted-stuck**: a skill that breaks (exhausted) then recovers but gets no
  new installs is never retried (`markStaleContent` only re-flags on activity).
  Rare; not currently fixed. A fix would be a periodic forced retry of exhausted
  skills.
- **`addSkillManually` seeds from detail** → manually adding a _renamed alias_
  would seed an inflated count. Admin-only + you'd add the live skill, so treated
  as a non-scenario (unfixed).
- **Weekly resolution lag**: a newly renamed/forked relationship isn't grouped
  until the weekly `resolveRepoIdentities` runs (it's GitHub-rate-limited; repos
  rarely rename). `copyCount` runs after resolution, so weekly is the right cadence.
  Same lag has a re-inflation edge: a just-renamed repo whose old-name row is
  **off the leaderboard and not yet resolved** has `repoLiveName === undefined`,
  so the reconcile dead-alias skip doesn't fire yet and reconcile can re-fetch
  its inflated detail count for up to a week (exactly the qu-skills inflation the
  skip prevents). Self-corrects at the next resolve; mitigated because an old
  name still _on_ the leaderboard is owned by `syncSkills` (never stale), so the
  window only applies to already-off-board renames.
- **`copyCount` maintenance**: `copyCount` is a denormalized counter maintained by
  a single mechanism — `resolveRepoIdentities` chains a full `computeCopyCounts`
  recompute **unconditionally** at the end of its weekly run, which revisits every
  non-delisted row. So any drift heals within ~7 days: a delist or relist changing
  a peer's group, a syncHash change on content re-fetch, etc. (There is no
  incremental delist decrement — it was removed in favor of this one recompute.)
  `reresolveStaleRepoIdentities` chains the recompute only on an actual repo-id
  _transition_ (a plain rename doesn't move group membership), so a normal
  re-resolve adds **no second full scan**. The full pass covers up to
  `FULL_SCAN_MAX_ROWS`; it `console.warn`s (never logs "done") if the catalog
  outgrows that, so truncation is never silent. The detail page is independent of
  the counter — `getSkillCopies` filters delisted rows at request time, so it's
  always correct; only the cached list chip relies on `copyCount`, and it can read
  one high for up to a week after a delist until the recompute heals it.
- **Rename after stamping** (handled by `reresolveStaleRepoIdentities`): a repo
  renamed _after_ we first resolved it would otherwise keep a stale
  `repoLiveName == source` forever — never recognized as a dead alias, so its
  off-board old-name row would never delist (reconcile keeps it alive) and could
  be re-inflated from the detail endpoint. The weekly re-resolution re-checks
  aged repos and re-stamps their summaries; once the old name's `repoLiveName`
  flips to the live name, reconcile skips it and it delists on the 30-day track.
  Detection cadence is ~2-3 weeks (TTL paired with the weekly cron), acceptable
  for a rare event whose only symptom is a single dead-alias page.

## Well-known install commands (`refreshWellKnownIndexes`)

A GitHub skill's install command is a string: `npx skills add owner/repo --skill
id`. A well-known skill's is not derivable at all, and the pages used to print
`npx skills add domain.com/id`, which the CLI parses as the GitHub repo
`github.com/domain.com/id` and fails on.

Reading the CLI's parser (`skills@1.7.0`, `parseSource`), the only shape it
accepts for a well-known source is an **absolute URL** — `npx skills add
https://bun.sh/docs`. It then looks for the index under that URL's path first
and the domain root second. We can build `https://{source}` but never a base
path, and skills.sh's API returns `installUrl: null` for every well-known skill,
so there is nothing to copy from upstream either.

So `convex/wellKnown.ts` asks the domains directly, weekly, and records the
answer in `wellKnownIndexes`:

- probe `.well-known/agent-skills/index.json` and `.../skills/index.json` (the
  CLI's two paths, in its order) under the domain root, then under `/docs` and
  `/skills`. The CLI accepts any base path and several sources use one:
  mintlify.com publishes under `/docs`, and nothing in the skills.sh API records
  that, so the only way to find it is to look. Those two bases recover four
  domains and 19 skills; `/doc` and `/ai` recover none. The chosen base is built
  from that fixed list, never from a response, because it ends up in a copyable
  shell command;
- a 200 only counts if it parses as JSON with a `skills` array — modelscope.cn
  serves its SPA's HTML and skills.volces.com a JSON error envelope, both with
  a 200, and a status-code-only check recorded both as installable;
- store the `name` of every entry. The CLI matches `--skill` against those, so
  a skill absent from its own domain's index gets no command either;
- distinguish "answered, with nothing usable" from "never answered". A 404 is a
  real answer and clears the row. A timeout, a TLS or DNS failure, a 5xx, a 429
  or a CDN's 403 is not: the previous row and its `checkedAt` are left alone, so
  one blip cannot cost a domain its commands until the next weekly run. A stale
  `checkedAt` beside a live index is the signal that this happened.

Measured against production Sep 2026: **20 of 26 domains** answer, covering
**128 of 161 well-known skills**. The gaps are real and the silence is the
point. bun.sh's index is gone entirely (its skills.sh entry is stale),
modelscope.cn serves its SPA at every path, and smithery.ai's index names one of
the eight skills we list for it.

Weekly rather than daily because the expensive half is a full walk of
`skillSummaries` to find the ~26 well-known sources — there is no index that
isolates them — while the cheap half (at most 26 x 3 bases x 2 paths = 156
requests) watches files that publishers change on the order of months. A site skill added mid-week has no
command until the job runs; `npx convex run wellKnown:refreshWellKnownIndexes`
is the manual path.

Readers: `src/lib/well-known-index.ts` (server functions behind cached pages) and
`src/hooks/use-well-known-indexes.ts` (the selection bar, over the
websocket). Both feed `src/lib/install-commands.ts`, where an absent entry means
"render no command" everywhere.

## Tuning constants

| Constant                        | Value                                                                                   | Where                                     |
| ------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------- |
| install floor                   | **removed** (was `MIN_INSTALLS = 50`)                                                   | `syncSkills` ingests the full leaderboard |
| `HOLD_MIN_INSTALLS`             | 500 on first sight of a new source (held for review)                                    | `lib/sourceHold.ts`                       |
| `SAME_DAY_ACCOUNTS`             | 5 accounts created on one day, first seen within `SAME_DAY_WINDOW_MS` (30 days)         | `lib/sourceHold.ts`                       |
| `AI_MIN_INSTALLS`               | 500 (embedding + Jev tagging only; sync is unaffected)                                  | `lib/aiFloor.ts`                          |
| `REFRESH_AFTER_MS`              | 7 days less an hour; 23h at `POPULAR_INSTALLS` (500) or more                            | `reconcile.ts`                            |
| `MAX_REFRESH_PER_RUN`           | 5000 detail calls a day, oldest first                                                   | `reconcile.ts`                            |
| `RECONCILE_PAGE`                | 150                                                                                     | `reconcile.ts`                            |
| `DELIST_THRESHOLD_MS`           | 30 days                                                                                 | `skills.ts`                               |
| `GITHUB_CONTENT_BACKSTOP_MS`    | 30 days: a GitHub file the sweep reports unchanged                                      | `skills.ts`                               |
| `CONTENT_RETRY_MS`              | 20 hours: a file that failed once                                                       | `skills.ts`                               |
| `GITHUB_ONLY_REFRESH_MS`        | 7 days: a GitHub-only skill's file, its proof of life                                   | `skills.ts`                               |
| `WELL_KNOWN_CONTENT_REFRESH_MS` | 1 day: a site's skill                                                                   | `skills.ts`                               |
| `MAX_DISCOVERY_FAILURES`        | 3                                                                                       | `devStats.ts`                             |
| `RERESOLVE_TTL_MS`              | 14 days (re-check a resolved repo's identity at most this often)                        | `duplicates.ts`                           |
| `RESTAMP_CAP`                   | 200 (max summaries re-stamped per repo)                                                 | `duplicates.ts`                           |
| `CATALOG_MAX_ROWS`              | 150000 (catalog headroom; sizes every full-catalog continuation cap; warns if exceeded) | `lib/pagination.ts`                       |

## Migration notes

**`lastSeenInApi` + `isDelisted` are required** (not optional) on `skillSummaries`,
and `by_isDelisted_lastSeenInApi` indexes them together. This lets the staleness
scans read only the stale set (`eq("isDelisted", false).lt("lastSeenInApi", cutoff)`)
instead of scanning the whole catalog and filtering in memory — and removes the
`undefined` edge cases that made an indexed range risky (an `undefined` would
otherwise be missed by `eq(false)` or wrongly swept in by an open `lt`).

Tightening an optional field to required is a **two-phase** migration, because
Convex validates the whole dataset on the deploy that tightens the schema:

1. **Backfill first** (schema still optional): `backfillLastSeenInApi` and the
   pre-existing `backfillIsDelistedFalse` (which covers both skills and summaries).
   Idempotent; both reported 0 on prod — every row already had a value, since the
   sole insert path sets them.
2. **Then tighten** the schema + add the index + switch the scans, in the next
   deploy. The required types now force every future insert to provide the
   fields, so the invariant can't regress (there's one insert path:
   `upsertSkillSummary`, which defaults `lastSeenInApi` to now and `isDelisted`
   to false). Re-run order matters: never tighten before the backfill has run.

When adding the next required field, follow the same backfill-then-tighten order.

<a id="removed-min_installs"></a>

### Removed: MIN_INSTALLS

`syncSkills` used to drop leaderboard rows under 50 installs. Removed because (a)
it barely filtered anything (~99% of leaderboard rows are 500+), and (b) it
stranded existing rows that dropped below it (e.g. a renamed repo collapsing to
~12 installs would freeze at its old inflated count). The sync now ingests the
full leaderboard.

Reason (a) stopped being true in Oct 2026, when the leaderboard grew to ~93k
rows and most of the new ones sit well under 500. The sync floor was not
brought back (reason (b) still holds); the cost was cut at the enrichment
step instead, by `AI_MIN_INSTALLS`. See "Embedding & tagging install floor".
