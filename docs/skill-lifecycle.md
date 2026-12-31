# Skill lifecycle & sync

How a skill enters the catalog, how its count, file and other data stay fresh, and when it is hidden.
Update this file when `jobs/src/` or the rules in `shared/` change.

## Where things are

The jobs Worker (`jobs/src/`) does all of this. It has no public address. It writes to D1
(`jobs/migrations/`, one row per skill in `skills`), R2 (raw SKILL.md files, under `versions/<sha256>`),
Vectorize (vectors, under the skill's row id; those under 500 installs are in D1) and Typesense (search). Rules the site needs too are in
`shared/`. The site reads D1 in `src/server/d1/`. The admin page is `/dev`. The test names in
`jobs/tests/` are a good summary of the rules.

A skill is identified by `source` and `skill_id`. The source is `owner/repo` for a GitHub repo, or a bare
domain for a "well-known" site. The slug is skills.sh's and is matched exactly, so case matters.

## The jobs

All times are UTC. Schedules are in `jobs/cloudflare.config.ts` and exist only in production. Staging
runs only what is started by hand.

| Workflow        | When             | What it does                                                                                                                                                                    |
| --------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DailySync`     | 06:00            | Everything in "The daily run" below.                                                                                                                                            |
| `HourlyLists`   | :15 every hour   | Trending and Hot, 500 of each asked for because fakes we don't list fill much of them. An empty answer is refused, or it would empty the tab. Also deletes old repo-match data. |
| `ClearPages`    | every 10 minutes | Sends the skill pages that changed to the site, which drops its cached copies.                                                                                                  |
| `AddRequested`  | from `/add`      | Lists skills people added, once their repo is approved. See [Added by hand](#added-by-hand).                                                                                    |
| `RebuildSearch` | by hand          | Empties the search index and fills it again. See [Search index](#search-index).                                                                                                 |

`LIVE_EFFECTS` decides whether the Worker may touch the search index and the site's cached pages
(`isLive` in `jobs/src/live.ts`). It is on only in production.

### The daily run

`DailySync` (`jobs/src/daily-sync.ts`) runs these parts in order:

1. **Take down blocked sources** (`delistBlocked`). First, so a source blocked today is gone before the
   hour-long parts.
2. **Official skills** (`updateCurated`). Before the walk, so that a skill seen again after this is known
   to be on the leaderboard.
3. **The leaderboard walk.** See [The sync walk](#the-sync-walk).
4. **Clear the listing pages** (`clearListings`). They show counts that just changed.
5. **Check accounts** (`checkAccounts`). Decides about new sources. See [Held sources](#held-sources).
6. **SKILL.md files** (`updateFiles`). Before the delisting, because fetching its file is what keeps a
   GitHub-only skill.
7. **Refresh the skills off the leaderboard** (`refresh-unseen.ts`). After the walk, so it asks only
   about skills the walk didn't see.
8. **Delist** (`delistUnseen`). Only if the refresh finished.
9. **Audits, vectors and categories** (`enrich`). After the delisting, so nothing is spent on a skill
   that just left.
10. **Upkeep** (`upkeep`). Repo identities, copy counts and the sites' skills indexes.
11. **Search index** (`updateSearch`). Late, so visitors find the day's changes in one go. Then the
    listing pages are cleared again.
12. **Prune old install counts** (`pruneHistory`).

**One part failing doesn't stop the ones after it.** Its name goes in the run's `failed` list, which
`/dev` shows, and the next run tries again. Most work is found from flags or dates in the database, so
what is left over is picked up the next day.

**Steps and retries** (`jobs/src/steps.ts`). Work is split into small Workflow steps. A step is retried 5
times, a minute apart. A rate limit is not a failure: the run sleeps as long as it was told to, up to 3
hours in total per part, then repeats the same chunk, which skips what was already done. A chunk that
keeps failing is passed over, and three in a row are taken for an outage, which ends the part. Those
lists come in random order, so the items next to a bad one aren't the same every day.

**Starting it by hand.** Use "Run sync now" on `/dev`, or
`cf workflows instances create daily-sync-production --instance-id <name>`.

### The sync walk

`walkLeaderboard` reads skills.sh's all-time list, 500 skills a page, one step per page. `upsertSkills`
writes each page: count, rank, name, duplicate flag and `last_seen_at`.

A page that still fails after its retries ends the walk. The skills after it keep yesterday's counts, the
log says `GAVE UP at page N`, and the rest of the run carries on. A refused key or a 404 isn't retried,
since it fails the same way every time. After an incomplete walk no new source is approved, because a
group of fakes may look smaller than it is, and official skills aren't refreshed off the list, because
nobody knows which are on it.

There is no install floor. A floor of 50 was removed because skills that dropped under it kept their old,
too high count. The cost of the long tail is limited at the paid steps instead. See
[the install floor](#embedding--tagging-install-floor).

**An early end must be visible.** Until Oct 2026 the walk stopped at the first listing error and then
finished as if it had read everything. skills.sh's list returns occasional 500s, so most days stopped
partway without a word. On Oct 22 the walk reached about 5,500 skills and left 48,048 of 58,971 without
an update. The live catalog then grew from about 59,000 to 103,000 skills once the walk finished.

**Unchanged rows are written separately,** setting only the rank and dates, which no index covers. D1
bills every index entry on a column in an `UPDATE`, even when the value is the same.

## Entry points

A skill gets a row in one of three ways, all through `upsertSkills`:

1. **The all-time leaderboard.** The only feed that holds back new sources.
2. **The official (curated) list.** These are skills.sh's own picks, so they aren't held.
3. **Added by hand** on `/add`, below. For skills that are on GitHub and not on skills.sh.

`origin` records which feed first listed a row and never changes. Older rows can also have `manual`, from
an admin form that was removed in Dec 2026.

A new row is put in every queue: file, audit, vector, categories and, for a GitHub repo, its identity. A
GitHub skill is searched for first. A site's skill is fetched directly. Its page is also cleared, because
an earlier visit may have cached a 404.

### Added by hand

Anyone can paste a GitHub link on `/add` and pick which of the repo's skills to list. There are no
accounts, so what guards it is a review: **a repo we have never listed waits until an admin approves it
on `/dev`. After that, more skills from it go straight in,** as they do from a repo that is already in
the catalog.

- **The site reads and saves** (`src/lib/run-add-skill.ts`, `src/server/d1/skill-requests.ts`). The repo
  has a row in `requested_repos` and each skill one in `skill_requests`. The browser only says which link
  and which files: names, descriptions and addresses are read from GitHub again when it's sent.
- **The jobs list** (`jobs/src/add-requested.ts`). Approving starts the `AddRequested` Workflow, which
  gives the skills a row, fetches their files and puts them in the search index, in a minute or so.
  Then it makes their vectors and categories, so their pages have similar skills from the start.
  The daily sync does the same for whatever it finds left over.
- **The file that was reviewed is the one that is listed.** Its address is saved with the request, so the
  usual search for a SKILL.md can't settle on another.
- **Refused:** private repos (our token can see ours), blocked ones, also under a new name, and ones an
  admin turned down here or hid on the hold list. A row left by the old public add page
  (`is_public_add`) doesn't make its repo a known one.
- **Known is the repo, not its name.** A name can be taken by someone else once its owner gives it up.
  So a listed repo is compared with the first one we found under that name
  (`repo_identities.first_repo_id`), and an approval is for the repo that was asked for
  (`requested_repos.github_repo_id`). Another one is reviewed.
- **Limits:** a bot check, 30 repos looked at and 10 requests a day per visitor, and 20 skills a request
  (`shared/matchLimits.ts`).
- The skills are GitHub-only until skills.sh lists them. See [GitHub-only skills](#github-only-skills).
- **To take one down again,** block its source (`shared/blockedSources.ts`). Approving can't be undone.

## "Seen" and delisting

`last_seen_at` is the last time something proved the skill is live:

- a feed listed it (the leaderboard or the official list);
- the refresh got an answer for it from skills.sh;
- for a GitHub-only skill, its file was fetched.

`delistUnseen` hides every skill unseen for **30 days**. It leaves out what the refresh couldn't settle:
skills it got no answer for, and skills it didn't reach because of its daily limit. If the refresh gave
up, nothing is delisted that day. Otherwise a broken key would empty the catalog after 30 days.

Delisting (`delist` in `jobs/src/delist.ts`) hides a skill and deletes nothing but its vector:

- `is_delisted = 1`, which takes it off every list, search and repo match.
- It leaves every work queue and the Trending and Hot lists.
- The row, history, versions and tags stay. Its page stays up and says it is no longer listed.

If a feed lists it again, `upsertSkills` brings it back and queues everything again, since the file may
have moved.

## Refreshing skills off the leaderboard

`listUnseen` picks the skills no feed has listed lately, oldest first, and `refreshBatch` asks
skills.sh's detail endpoint for each one's count. That also marks it seen. Without this job every skill
off the list would be delisted after 30 days, and most are still live.

**When a skill is due:** 7 days unseen, or 23 hours with 500 or more installs. The limits are an hour
short of a week and a day, because the run isn't at the same minute every day. Skills off the list barely
gain installs, so weekly is enough, and it leaves three more tries before the 30 days are up. The popular
ones do move, and a week-old count shows.

**Official skills off the leaderboard** need their own rule. Their feed marks them seen every day but has
no usable count. One that wasn't seen again after that feed isn't on the leaderboard, so it is asked for
here: daily when popular, else on one day of the week. The stored rank can't tell, because it outlives a
place on the leaderboard. Going by rank left 322 skills without a new count until Dec 2026.

**Who is left out** is one SQL condition, `REFRESHABLE` in `src/server/d1/refreshable.ts`, shared with
the health count on `/dev`:

- Broken skills: the last file fetch failed, or no file is known. Their count there is stale. A site's
  skill never has a file address, so only a failed fetch counts for those.
- A renamed repo's old name, and repos GitHub no longer has. See [the dead-alias skip](#dead-alias-skip).
- GitHub-only skills, which skills.sh can only answer with a 404.

A 404 leaves the skill unseen, so the 30 days take it.

**The limit is 25,000 calls a day** (`MAX_REFRESH_PER_RUN`), oldest first, so a long outage can't flood
skills.sh. A normal day needs about 18,000, half an hour at the limit of 600 a minute. On Dec 26 2026
about 70,000 refreshable skills were off the list, 9,500 of them with 500 or more installs. skills.sh's
list serves at most 100,000 rows and had shrunk a lot that week.

**A limit must cap the work, not cancel it.** The old job gave up when more than 3,000 skills looked
stale, taking that for a failed sync. The number passed 3,000 for good in Nov 2026, so it did nothing for
a month and about 4,500 live skills were delisted.

**Sites count too.** The old job skipped them for having no file address. The list dropped them all on
Dec 23 2026, which would have delisted about 1,800 live skills.

## Blocked sources

Delisting can't take down a malicious skill: the next feed that reports it brings it back, and a delisted
page still renders. `shared/blockedSources.ts` is the list for that. It dates from the Dec 2026
"LeaderboardCoup" campaign, which put 9,566 skills that carried or were suspected of carrying a Windows
infostealer in our catalog, from 488 GitHub repos and 33 `surge.sh` sites. skills.sh's audits had rated
3,841 of them "pass", so **an audit verdict is not evidence of safety**.

- `upsertSkills` drops a blocked source before anything else.
- `getSkill` answers null, so its pages are 404s. Its raw files aren't served either, unless a skill that
  isn't blocked has the same file.
- The site prober never contacts a blocked site.
- `delistBlocked` takes down what is already listed, and its skills index, in every daily run. It also
  has the repo's GitHub id looked up, so the repo is recognised under a new name.

The steps to block a source are in the header of `shared/blockedSources.ts`. The last one is a full cache
purge, because category pages are built from Typesense and have no cache tag. Block exact repos, never a
naming pattern: the campaign's repos all ended in "-kit", and so do `github/spec-kit` and dozens of other
real ones.

To unblock, remove the entry and deploy both Workers. The next sync that lists the source brings its
skills back.

## Held sources

The blocklist only knows campaigns someone has reported. The hold (`shared/sourceHold.ts`,
`jobs/src/source-hold.ts`, `jobs/src/check-accounts.ts`) is for the next one. It applies only to sources
we have never listed, on the leaderboard feed. A held source has a row in `held_sources` and nothing in
the catalog.

**Rule 1: new and already popular.** A new source whose first skill has 500 or more installs
(`HOLD_MIN_INSTALLS`) is held. We sync daily, so an ordinary publisher is first seen with a handful. Over
the eight weeks to Dec 22 2026 this described all 521 campaign sources and 54 of 1,457 real ones. The
list is sorted by installs, so a source's most installed skill comes first and decides for the rest.

**Rule 2: many small ones from one person.** A new GitHub source under 500 installs gets the status
`unchecked`. Right after the walk, `checkAccounts` asks GitHub when each account was created. When 5 or
more accounts (`SAME_DAY_ACCOUNTS`) first seen within 30 days share a creation day, all that still wait
are held as a batch. The rest are approved and listed by the next sync, so a small new publisher appears
a day later than it would. On Dec 26 2026 one operator got 57 repos in, with about 90 installs each, from
57 accounts created on one day. Among 822 real publishers over six weeks, no more than 3 shared a day
within a month.

- A day waits while GitHub hasn't answered for an account that could complete a batch.
- Batch members let in on an earlier day stay listed, and `/dev` names them.
- A source whose account GitHub no longer has is held.
- Small new sites are let in. They have no account to check.

**Renames.** skills.sh carries installs over to a repo's new name, so a rename looks like a popular
stranger: 39 of those 54. `checkAccounts` also saves the repo's GitHub id, which a rename doesn't change.
If we list that id under another name, the hold is approved. If that other name is blocked, it is
rejected. The check repeats daily, because the old name may get its id only later in the run.

**How a hold ends.** An admin approves or hides it on `/dev`, a rename settles it, or it ends by itself
after 14 days if skills.sh still lists the source. A batch never ends by itself. An approved source is
listed by the next sync. Decisions ignore letter case, as GitHub does.

**Exceptions.** Rows left by the old public add page (`is_public_add`) don't make their source a known
one, because anyone could have added them. A catalog under a day old holds nothing, so a new environment
can fill itself.

**What it misses.** A source that starts small and is inflated later, an established repo that turns
malicious, fakes whose accounts were created on different days, and many small repos from one account.

## GitHub-only skills

Skills [added by hand](#added-by-hand) from a GitHub repo that aren't on skills.sh at all
(`is_github_only = 1`).

- **Proof of life.** No feed lists them, so `saveFiles` sets `last_seen_at` when their file is fetched,
  changed or not. `markStale` queues that weekly. If the repo dies, the fetches fail and the 30 days take
  the skill, so no exemption from delisting is needed. From Aug to Dec 2026 they were fetched only every
  30 days, and all four were delisted.
- **Searches aren't limited to three.** A normal skill's count of failed searches is reset by new
  installs, which these never get.
- **Adoption.** When any skills.sh feed lists the skill, `upsertSkills` clears the flag and ordinary
  rules apply. It matches on source and slug, so if skills.sh uses another slug you get a second row
  instead.
- **What they lack.** No installs, no rank, no chart, and the audit is "unknown".
- **Search engines.** Their pages carry `noindex` and they aren't in the sitemap, like any skill with
  few installs (`src/lib/search-engines.ts`).
  Our own search includes them.

## Dead-but-installable skills & the "Fix 2" decision

**The case.** A skill can be gone from skills.sh (a 404, off the leaderboard) while its repo still serves
the file. Our fetches keep working, so it looks healthy, but nothing marks it seen. It leaves after 30
days.

**Decision (June 2026): the 30 days handle this. Don't add a faster delete.** The population was 0 when
measured at 3, 7 and 14 days. "Fix 2" would have treated repeated 404s as a signal to delete sooner. The
same removal already happens at 30 days, so it would only trade safety against outages, theirs and ours,
for a slightly fresher catalog.

**When to look again.** `/dev` counts these as "Dropped by skills.sh": healthy, but unseen for 14 days, a
week past their due refresh. A few hundred is normal. Look again when it passes 500. A jump means that
skills.sh dropped a group of skills whose repos are alive, or that the refresh isn't keeping up.

**The design, if it is ever needed:**

- Count confirmed 404s in a row, for about 7 days. Don't shorten the 30 days: a shorter timer would also
  fire when our own refresh stalls, while a 404 is real evidence.
- Exempt rows with `origin = 'manual'`, which someone added on purpose.

## Install-count ownership (who writes `installs`)

| Skill                     | Who writes the count                                     |
| ------------------------- | -------------------------------------------------------- |
| On the leaderboard        | The walk, daily. It also sets the rank.                  |
| Off it, healthy           | The refresh, from the detail endpoint, weekly or daily.  |
| Official and off it       | The refresh too. The official feed never writes a count. |
| A renamed repo's old name | Nobody, once it is off the leaderboard.                  |

`FEEDS` in `jobs/src/upsert-skills.ts` holds these rules, one entry per feed.

**The leaderboard's count wins.** The detail endpoint is right for nearly all skills but far too low for
a few. On Dec 27 2026 it replaced `stripe-best-practices`' 111,055 with 34,878 for a day. So it is asked
only for skills the leaderboard doesn't have.

**The official feed's counts aren't used,** because the feed is a snapshot. It was 26 days old when
measured on June 23 2026. Its numbers have the right size but are frozen, 0.83 to 0.99 of the live count
in a sample. Writing them would pull good counts backwards and put a sawtooth in the chart. If skills.sh
ever rebuilds the feed daily (`generatedAt`), this could change.

## Install history (the chart)

`install_history` has a row only for **days the count changed**, so a day without a row had the count of
the last day that has one. The first count always gets a row. `skills.counted_day` is the last day a
count was taken, which is where the chart ends. `last_seen_at` can't say that: the official feed sees
skills without counting them. The site fills in the days between (`everyDay` in `src/server/d1/live.ts`).

**Days are Los Angeles days** (`shared/appDay.ts`). The run starts near the end of that day, so a day's
count includes that day's installs. The day is taken once, from the time the run was due, so a run
that passes midnight still files everything under one day. The event's own `timestamp` won't do: Cloudflare
queues a scheduled run right after the one before it, so that time can be a day early.

`pruneHistory` deletes rows older than 180 days. The charts show 90. It keeps each skill's last row from
before the cutoff, because that is the count on the first day still shown.

## Keeping SKILL.md files current

`updateFiles` (`jobs/src/skill-files.ts`) runs these parts:

1. **Sweep** (`sweepRepos`). One request lists a repo's files with a hash for each, and it costs nothing
   when the repo hasn't changed (ETag, kept in `repo_sweeps`). A file whose hash changed is queued. The
   first hash we get for a file is only recorded.
2. **Queue by age** (`markStale`). For what the sweep can't see. See the table below.
3. **Find** (`findFiles`) the skills without a file address.
4. **Fetch** (`fetchFromGitHub`) what is queued.
5. **Find and fetch once more.** A file that failed for the second time has to be looked for again, and
   one that moved is then found the same night. Skipped after a GitHub outage.
6. **Fetch the sites' skills** from skills.sh (`fetchFromSkillsSh`). Only skills.sh has those.

| Queued by age              | After                                           |
| -------------------------- | ----------------------------------------------- |
| A GitHub file              | 30 days, only as a backstop                     |
| A GitHub-only skill's file | 7 days, because it is the proof of life         |
| A file that failed once    | the next day                                    |
| A site's skill             | daily, because sites have no file list          |
| A skill with no file found | 7 days, up to three times (GitHub-only: always) |

The backstop closes real gaps: some repos are too big to list, and a file that moved has to fail before
it is looked for. Don't remove it to save work.

**No answer is not a missing file.** A timeout, a 5xx or a rate limit leaves the skill waiting, and
nothing is recorded. Taking it for "no file" would send skills back to be searched for that have a
working file. A file nobody answers for counts as failed after 37 days without a fetch, or it would keep
its skill listed forever.

### Saving a file

`saveFiles` compares the file with `content_hash`: our SHA-256 for a GitHub file, and skills.sh's own
hash for a site's, which covers the skill's whole folder. When it changed:

- The raw file goes to R2 under its SHA-256, before the database is written. Repeating the step stores
  nothing twice, and copies share one object.
- The body, without its frontmatter, goes to `skill_content`. The description goes on the skill.
- `skill_versions` gets a row with both hashes, the `version:` values and the descriptions. The first
  copy we ever took is a **baseline** (`is_baseline`), a starting point and not an edit.
- A new vector and categories are queued only when the description or body changed. A new `version:` line
  is a version of the file, but no reason to pay again.

A file over 1.9 MB counts as missing, because D1 takes 2 MB in a value.

### Content states (independent of delisting)

| State     | In the database                                    | What happens                                                            |
| --------- | -------------------------------------------------- | ----------------------------------------------------------------------- |
| Healthy   | an address (or a site), no fetch error             | Refetched when it changes.                                              |
| Failed    | `has_content_fetch_error = 1`                      | The last good text stays, with a warning. Tried again the next day.     |
| Lost      | `skill_md_url = ''`, `needs_discovery = 1`         | After two failures in a row on GitHub. Looked for again the same night. |
| Not found | `skill_md_url = ''`, `has_content_fetch_error = 1` | Looked for weekly, until `discovery_fail_count` is 3.                   |

None of these hides a skill that skills.sh lists. A broken skill off the list isn't refreshed, so it
leaves after 30 days unseen. New installs reset `discovery_fail_count`, because they mean the repo is
alive.

### Work queues

Each queue is a flag on `skills`: `needs_discovery`, `needs_content_fetch`, `needs_audit`,
`needs_embedding`, `needs_tagging` and `needs_repo_resolution`. It is cleared in the same write as the
result, so a run that stops halfway loses nothing. If a file changed while its vector or categories were
being made, the skill stays queued.

## How a skill's SKILL.md gets found

We store the file's address (`skill_md_url`), but it is looked up again whenever a fetch fails twice, a
skill comes back, or none was found. So "we found the right file once" is no guarantee.

`findFiles` (`jobs/src/find-files.ts`) does the reading. Which file goes to which skill is decided in
`shared/discoveryPlacement.ts`, without any requests, so it can be tested. It asks for the repo's default
branch and lists only that one, since another branch could hold an old copy. Then:

1. **The folder is named exactly like the slug.** Decided from the file list alone. When two folders have
   the same name, the last one in the list wins.
2. **The usual places,** only when there is no file list or it was cut off: `skills/<slug>/SKILL.md`,
   `.claude/skills/<slug>/SKILL.md`, then `SKILL.md` in the root.
3. **The `name` in the file.** First an exact match over **every** remaining file
   (`matchesSkillIdExactly`), and only then the loose one (`matchesSkillId`), which also accepts a name
   that merely starts with the slug.

**Exact over all files, then loose.** With both rules in one loop, a loose match on an early file beats
an exact match on a later one. Given `a-sdk/SKILL.md` named `vercel-ai-sdk` before `z-ai/SKILL.md` named
`vercel-ai`, the slug `vercel-ai` would get the first. The loose rule is a safety net for how skills.sh
makes slugs. A wrong guess shows the wrong file, but it can be repaired by tightening the rule and
searching again.

**A slug goes into an address only when it is safe.** It comes from a feed, and `..` in it would point at
someone else's repo. An unusual slug, like `ckm:slides`, still gets the root file tried.

### Don't check a folder match against the file's name

This was tried and reverted in Jul 2026. It opened each file that matched by folder and refused it when
its `name` was another known skill's slug. An audit of production then found, of **13,080** rows judged,
**zero** with a wrong file, and **12** that the check would have cost a good one. In
`nextlevelbuilder/ui-ux-pro-max-skill`, two folders named `slides` hold two different skills, and both
files call themselves `slides`.

A file's `name` is not a reliable identity:

- skills.sh makes slugs from it in ways we can't reproduce. Prefixes are dropped
  (`webflow-mcp:site-activity` became `site-activity`) and punctuation collapses
  (`Update Pub/Sub Emulator` became `update-pubsub-emulator`).
- Sometimes the slug can only have come from the folder: `tailwind` became `tailwind-css`.
- Repos use one name in several folders.

A slug that differs from the name is normal, 49 of those 13,080, and doesn't mean the wrong file is
attached.

## What the official CLI actually specifies (vercel-labs/skills)

Read from its source in Jul 2026. Recorded here because this repo had been guessing at rules that are
written down.

**Name normalisation.** `src/skills.ts`:

```ts
function normalizeSkillName(name: string): string {
  return name.toLowerCase().replace(/[\s_]+/g, "-");
}
```

`kebabCase` in `shared/skillMatch.ts` is identical, and has to stay so. It once left out `_`, which made
`github/gh-aw`'s `http_mcp_headers` look like a mismatch for `http-mcp-headers`.

**Identity is the frontmatter `name`.** The CLI matches and removes duplicates by it, first one found
wins. The README asks for lowercase and hyphens, but many files don't follow that.

**Its search order is defined, and ours is not.** The CLI looks in the repo root, then `skills/`,
`skills/.curated/`, `skills/.experimental/`, `skills/.system/`, then about 20 agent folders
(`.claude/skills`, `.agents/skills` and so on), and only then scans five levels deep. We take any
`SKILL.md` in the repo. If a tie between two folders of one name ever needs breaking, that order is the
one to use.

**It doesn't say** how skills.sh turns a name into a slug. That happens on their server.

## Audits

`fetchAudits` (`jobs/src/audits.ts`) asks skills.sh for each skill's security verdicts, for new skills
and then weekly. Duplicates are skipped, since they have the verdict of the skill they copy.

- `worstVerdict` (`shared/auditVerdict.ts`) picks the worst status and risk level. A status we don't know
  must not read as a pass, so it gives "unknown" unless another provider said something worse.
- A 404 means nobody has audited the skill, or the verdict was withdrawn. It is stored as "unknown".
- An answer without a list is an error. Taken for "no audits", it would erase a "fail".
- A new date on the same verdict is stored but doesn't rebuild the page.

## Category tagging

Every skill with 100 or more installs gets tags from a fixed list of 28 (`shared/categories.ts`), chosen by
Celeris's decision model (`shared/categorize.ts`, `jobs/src/tag-skills.ts`). One request asks a yes/no per category
and for one main category. `deriveTags` turns that into tags: the main one at a confidence of 0.5 or
more, then every other category at 0.6 or more.

- **When.** A new or returning skill, a changed description or body, and climbing past 100 installs. Never
  on a timer: scores moved by about 0.02 (measured on Jev) between identical requests, so borderline tags would flicker.
- **What the model reads.** The name, the description and the first 6,000 characters.
- **What is stored.** `tags` is what the site and the search index use. The raw scores, the main category
  and its confidence are kept too, so a new cutoff doesn't need new calls. `tags_model` and
  `tags_version` say which model and definitions made them.
- **Failures.** A refused text keeps the tags it had and leaves the queue. No answer keeps it queued.
  Without `CELERIS_API_KEY` this part fails and the rest of the run carries on.
- The page is rebuilt only when the tags changed.
- **It was TypeSafe's Jev until Dec 2026,** from 500 installs. Celeris costs a tenth and answers in the same
  format. On 483 skills both picked the same main category for 82% (94% where Jev was sure), and neither was
  clearly better on the rest. Every skill was queued again for the switch (migration 0010).

**Changing what a category means.** Edit `shared/categoryDefinitions.ts`, bump `CATEGORIES_VERSION`, and
deploy the jobs Worker. That alone re-tags nothing. No command does it: set `needs_tagging = 1` on the
live skills in D1, and the next daily run tags those with 100 or more installs. Try a couple of hundred on staging
first.

## Embedding & tagging install floor

The two paid steps take **100 or more installs**: a Voyage vector, for similar skills and repo matching
(`jobs/src/embed-skills.ts`), and categories. GitHub-only and
official skills are exempt (`shared/aiFloor.ts`, `jobs/src/ai-floor.ts`). Everything else is still listed
and searchable. Without a vector it never comes up as a repo match, and its similar skills are its category's most
installed, or none without a category.

**Under 500 installs the vector is in D1** (`small_skill_vectors`) and not in Vectorize
(`jobs/src/vectors.ts`). Its page uses it to find similar skills, but repo matching and other pages never
return the skill. Repo matching goes by closeness and hardly by installs, so on 20 repos (Dec 2026)
skills with 100 to 499 installs put poor fits near the top.

**Why.** The leaderboard grew from about 16,000 to 93,000 skills between Sep and Oct 2026, nearly all
long tail. Rank 16,000 had about 650 installs, rank 50,000 about 100. Paying for each one bought almost
no useful matches. 500 kept roughly the top 19,000.
Vectors went down to 100 in Dec 2026, because so many skill pages had no similar skills and
`voyage-4-lite` is cheap: about $2 for the 39,000 it added. Categories followed with a cheaper model.

- **The flags are set for everyone.** `dropBelowFloor` clears them for small skills, before the paid
  services are called, so one being down never leaves small skills in the queue.
- **A small skill whose file changed loses its vector,** which describes the old text. Tags stay, since
  they cost nothing.
- **Climbing past a floor queues that step** (`upsertSkills`). Past 500 the vector is made again, which
  moves it to Vectorize. Falling below does nothing until the file changes.
- **A text too long for Voyage** is tried without its body, and refused if that is still too long
  (`embedding_skip_reason`).

Changing the model in `shared/embeddings.ts` makes every stored vector useless, so the whole catalog has
to be embedded again.

## Search index

The browser searches a Typesense server of our own directly. `updateSearch` (`jobs/src/search-index.ts`)
makes that index match the catalog once a day. More about the search itself is in
[search-overhaul.md](search-overhaul.md).

- Every live skill is sent, stamped with the run's start time. Whatever still has an older stamp has left
  the catalog and is removed.
- **A live skill must never be removed.** One that Typesense refused has an old stamp too, so it is left
  out of the removal. With more than 100 refused, nothing is removed.
- **Two runs at once** would remove each other's skills. The start time is saved in `app_state`, the last
  run to start wins, and the other stops before its next request.

**When the fields change** (`shared/typesense.ts`): deploy the jobs Worker, which holds the field list, run
`RebuildSearch`, and only then deploy the site that uses them. Typesense reads fields only when a collection is made, and a filter on a field it doesn't know
is an error. The steps are in the header of `jobs/src/rebuild-search.ts`. Search finds nothing for about
two minutes. Don't run it while the daily run is updating search. If it stops halfway, the next daily run
makes the collection again and fills it.

## Duplicates, renames and copies

Two different things are called a duplicate:

- **`is_duplicate`** is skills.sh's own flag, copied onto the row. It keeps a skill out of lists, repo
  matches and the sitemap. We don't compute it.
- **Copies** are what we find ourselves, below. A skill can have either without the other.

**Repo identities** (`jobs/src/repo-identities.ts`). GitHub gives each repo an id that a rename doesn't
change, and answers for an old name with the current one. A new repo is asked the same day, and every
repo again after 14 days. `applyIdentities` copies both to the skills. A repo GitHub doesn't have gets
the id -1 and an empty name.

A copy is one of two things. Install counts play no part, because a dead old name can have the most
installs.

- **Another name of the same repo:** the same repo id and slug under another source.
- **Another repo with the same file:** the same `content_hash` and a different repo id.

`copy_count` holds the number for the mark on a list row. It is recounted for the whole catalog daily, so
it corrects itself. The skill page doesn't use it: `getSkillCopies` looks the copies up. A GitHub skill
whose repo isn't identified yet has no copies, or every skill with its file would look like one.

The page of an old name links to the current one. A page also mentions a much more installed skill of the
same name from another owner (`findPopularNamesake`). It only says that the other one exists. Which one
is genuine can't be told from installs, which can be faked, and most of these pages belong to someone who
picked the same name in good faith.

### Dead-alias skip

For a renamed repo's old name, skills.sh's detail endpoint gives a stale count that is far too high:
320,000 for `qu-skills`, against about 12. So the refresh leaves out a skill whose `repo_live_name`
differs from its source, ignoring case, because skills.sh lowercases names and GitHub doesn't. Off the
leaderboard such a skill leaves after 30 days, and the live name stays.

## Well-known install commands

A GitHub skill's command is `npx skills add owner/repo --skill id`. A site's can't be worked out from its
name. `npx skills add domain.com/id` is read by the CLI as the GitHub repo `github.com/domain.com/id`,
and fails. The CLI (`skills@1.7.0`) accepts only a full address, like
`npx skills add https://bun.sh/docs`, and looks for an index under that path and then at the root.
skills.sh's API has no address for these skills either.

So `probeSource` (`shared/wellKnownProbe.ts`) asks each site, and `probeSites` (`jobs/src/well-known.ts`)
saves the answer in `well_known_indexes`:

- It tries `.well-known/agent-skills/index.json` and `.well-known/skills/index.json`, under the root,
  `/docs` and `/skills`. mintlify.com's is under `/docs`. That fixed list is the only source of the path,
  because it ends up in a command people copy.
- A 200 counts only if it is JSON with a `skills` list. modelscope.cn answers any path with its home
  page, and skills.volces.com with an error in JSON, both as a 200.
- The skill names are saved. The CLI matches `--skill` against them, so a skill missing from its site's
  index gets no command.
- **No answer keeps what we knew.** A 404 is an answer and clears the index. A timeout, a 5xx, a 429 or a
  403 is not, and the site is asked again the next day.

Each site is asked about once a week. A site whose skills are all gone is forgotten. Measured in Sep
2026, 20 of 26 sites answered, covering 128 of 161 skills. The gaps are real: where there is no index,
the site shows no command (`src/lib/install-commands.ts`).

## Clearing pages

Pages are cached whole, so a job that changes what one shows has to clear it.

- **Skill pages.** `queuePages` adds the page to `pending_purges`, in the same write as the change where
  possible. `ClearPages` sends the queue to the site every 10 minutes, up to 1,600 pages a run. A page
  leaves the queue only when the site accepted it and it didn't change again meanwhile. A new install
  count doesn't queue a page: the browser loads counts separately, and otherwise every page would be
  rebuilt every day.
- **Home and listing pages.** `clearListings` clears them by two shared tags, twice in the daily run. A
  failure is only logged, because they also expire by themselves.
- **Category pages** have no tag. Only `pnpm purge:production` clears them early.

The tags are in `src/lib/cache-tags.ts`. The cache itself is described in
[architecture.md](architecture.md).

## Known gaps

- **A skill given up on.** After three failed searches a skill on the leaderboard is looked for again
  only when its count changes. Rare, and not fixed.
- **A rename after we identified the repo** is noticed within about two weeks. Until then the old name
  isn't a dead alias, so if it is off the leaderboard its count can be too high.
- **A file that moved** is noticed when a fetch of it fails. The sweep doesn't queue one that is missing
  from the file list, so that can take until the 30-day backstop.
- **A small skill that becomes official** is exempt from the floors from then on, but it isn't queued for
  a vector and categories until its file changes. If it has a vector already, that stays in D1 until
  then, so repo matching doesn't return it.

## Tuning constants

| Constant               | Value                                      | Where                         |
| ---------------------- | ------------------------------------------ | ----------------------------- |
| `REFRESH_AFTER_MS`     | 7 days less an hour                        | `jobs/src/refresh-unseen.ts`  |
| `POPULAR_INSTALLS`     | 500: refreshed after 23 hours              | `jobs/src/refresh-unseen.ts`  |
| `MAX_REFRESH_PER_RUN`  | 25,000 calls a day, oldest first           | `jobs/src/refresh-unseen.ts`  |
| `DELIST_AFTER_MS`      | 30 days                                    | `jobs/src/delist.ts`          |
| `HOLD_MIN_INSTALLS`    | 500 on first sight of a source             | `shared/sourceHold.ts`        |
| `SAME_DAY_ACCOUNTS`    | 5, first seen within 30 days               | `shared/sourceHold.ts`        |
| ages in `markStale`    | 20 hours, 7 days, 30 days                  | `jobs/src/mark-stale.ts`      |
| `EMBED_MIN_INSTALLS`   | 100, for a vector                          | `shared/aiFloor.ts`           |
| `MATCH_MIN_INSTALLS`   | 500, for repo matching                     | `shared/aiFloor.ts`           |
| `TAG_MIN_INSTALLS`     | 100, for categories                        | `shared/aiFloor.ts`           |
| `REFRESH_AFTER_MS`     | 7 days between audits                      | `jobs/src/audits.ts`          |
| `CHECK_AGAIN_AFTER_MS` | 14 days between looks at a repo's identity | `jobs/src/repo-identities.ts` |
| `KEEP_DAYS`            | 180 days of install history                | `jobs/src/prune-history.ts`   |
| `MAX_WAIT_SECONDS`     | 3 hours of rate limits per part            | `jobs/src/steps.ts`           |
