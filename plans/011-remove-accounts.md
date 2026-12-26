# 011: Remove accounts, billing and bundles

Status: done in the code and both databases (Dec 26 2026). What is left is by hand
in Clerk, Convex and Polar: TODO.md, "Finish removing accounts".

## Goal

SkillBundle becomes a public directory with no sign-in: search, browse, compare,
repo matching, version history and security audits. Accounts, Pro, saved bundles,
the dashboard and change alerts are removed.

This is also the first step of moving off Convex. Per-user live data is the
main thing Convex does that Cloudflare's D1 doesn't, so removing it makes that
move smaller.

## Why

Checked in production on Dec 26 2026:

| What          | Count | Detail                                                                                 |
| ------------- | ----- | -------------------------------------------------------------------------------------- |
| Accounts      | 20    | Newest created Dec 14 2026                                                             |
| Bundles       | 10    | 7 owners, 1 shared by link, last edited Dec 10                                         |
| Subscriptions | 0     | 2 past ones, both canceled. One was $8 a month and ended Sep 23 2026, the other was $0 |
| Skills added  | 36    | 33 by one account (created Jun 4), 1 each by three others                              |

The code for this is roughly 11,000 lines, plus three outside services' worth of
setup (Clerk, Polar, their webhooks).

**This gives up the product's stated differentiator.** PRODUCT.md positions
SkillBundle as the monitor for skills you depend on. After this it is a
directory with good history and audit data. PRODUCT.md has to say so.

## Decisions to confirm

The plan is written for the recommended answer. Changing one changes only the
steps named.

1. **Keep the floating selection bar?** Recommended: yes, without "Save bundle".
   You tick skills, then compare them or copy one install command. It lives in
   the browser and needs no account. Removing it too would also remove the row
   checkboxes. (Step 1.3)
2. **Keep the public "Add skill" page?** Recommended: no. It needs a signed-in
   person to blame for a bad entry, and only three skills came from anyone but
   the main account. The daily sync still finds new skills, and `/dev/add-skill`
   still works. (Steps 1.4, 2.3)
3. **How do you sign in to `/dev`?** Recommended: keep Clerk for `/dev` only,
   until the Convex move. `/dev` calls Convex directly and Convex checks your
   Clerk token, so replacing it now means building something the Convex move
   would throw away. After that move, Cloudflare Access replaces it. Visitors
   stop downloading Clerk either way. (Step 1.5)
4. **How many repo matches a day without an account?** It is 3 per IP today, and
   accounts were the way to get more. Recommended: 5. (Step 1.6)

Decided Dec 26 2026: **no notice period, and downtime is fine.** Nobody but the
owner uses accounts, so there is no banner, no emails and no staged rollout. It
is one branch, deployed in one go.

## Step 0: Before starting

- [ ] In the Polar dashboard, confirm no subscription is active, trialing or
      past due, then archive the three products. The table above is Convex's
      copy, not Polar's.
- [ ] Save a copy of the account tables outside the repo. Use
      `npx convex data <table> --prod --format jsonl` for `users`, `bundles` and
      `repoMatchQuota`. **Don't run `npx convex export`:** it reads the whole
      ~20 GB database and is billed as Database I/O.
      The files hold names and emails, so delete them when step 3 is done.

## Step 1: Remove it from the site

### 1.1 Delete the pages

- Routes: `_auth.tsx`, `_auth/`, `_main/dashboard.tsx`, `_main/settings.tsx`,
  `_main/pricing.tsx`, `_main/bundle/`, `_main/add.tsx`,
  `(og)/bundle.$id.og.$v.ts`, `(og)/pricing.opengraph-image.ts`
- Pages: `src/pages/{auth,dashboard,settings,pricing,bundle,add}`
- Server: `bundle-page.ts`, `settings.ts`, `settings-actions.ts`

### 1.2 Redirect the old addresses

`/$org` matches any single-segment path, so a deleted `/pricing` would load as a
GitHub org named "pricing" instead of a clean 404. In `src/server.ts`, before the
app handler, send a 301 to `/` for `/pricing`, `/dashboard`, `/settings`, `/add`,
`/sign-in`, `/sign-up` (and everything under the last two) and `/bundle/*`.

- [ ] Match exact first segments. `/add/some-repo` could be a real GitHub org.
- [ ] Keep these names in `RESERVED_ROOT_SEGMENTS`
      (`src/lib/sitemap-entries.ts`), since the addresses are still taken.
- [ ] Drop the matching robots.txt rules, or crawlers never see the redirects.
      `tests/sitemap-entries.test.ts` checks the two lists against each other.

### 1.3 Turn the bundle bar into a selection bar

The ranked rows, checkboxes and floating bar are kept design choices. Only what
the bar does changes.

- [ ] `bundle-bar.tsx`: remove "Save bundle" and `SaveBundleDialog`. "Copy
      install" becomes the primary button. Keep the blocked-source check and the
      well-known-source lookup that run before copying.
- [ ] Rename it: `bundle-bar`, `bundle-toggle-button`, `global-bundle-bar`,
      `bundle-selection`, `bundle-selection-core` become `selection-*`.
      "Add to bundle" becomes "Select", "In bundle" becomes "Selected".
- [ ] Keep the storage key `skillbundle:selection`, so current selections stay.
- [ ] `bundle-limits.ts`: only the 100-skill cap survives. Move it into the
      selection file.
- [ ] Delete `src/components/{bundle,bundle-edit}/`, `bundle-card`,
      `save-bundle-dialog`, `local-bundle-importer`, `use-bundle-edit*` and
      `local-bundles*`.
- [ ] Leave `src/lib/monitoring/` alone here. `convex/skillVersions.ts` imports
      it, so it goes in step 2.2.

### 1.4 Remove adding, plans and the repo picker

- [ ] Delete `src/components/add-skill/`, except `slug-swap-note.tsx`, which the
      `/dev/add-skill` form uses. Keep `add-skill-copy.ts` and
      `use-add-skill-field-a11y.ts` for the same reason.
- [ ] `catalog-results.tsx` offers the add dialog when a search finds nothing.
      Remove it and rewrite that empty state.
- [ ] Delete `repo-picker.tsx`, `use-my-repos.ts`, `use-user-plan.ts`,
      `src/lib/plans.ts`, `src/components/auth/`, `header-auth-client.tsx`.
- [ ] Header and footer links: remove Add skill, Dashboard and Pricing. The mobile
      menu shares the same list. Compare is mobile-only today; there is now room
      to show it on desktop.

### 1.5 Move Clerk to `/dev` only

- [ ] `src/providers.tsx`: replace `ClerkProvider` + `ConvexProviderWithClerk` with
      the plain `ConvexProvider`.
- [ ] Add a `/dev` layout route that lazy-loads the two Clerk providers around the
      dev pages, on the same Convex client, and shows Clerk's own `<SignIn />`
      when signed out.
- [ ] `auth-gates.tsx`: keep only `AdminOnly`, and take `auth` out of the router
      context.
- [ ] `/dev` keeps its `noindex` and the server-side `assertAdmin` checks.

### 1.6 Simplify repo matching

- [ ] `analyzeRepoAnonymous`: let the free demo repo through without checking or
      using the daily allowance. Today the demo goes through `analyzeRepo`, which
      step 2 deletes. Without this, someone at their limit couldn't run the demo.
- [ ] Set `ANON_DAILY_ANALYSES` to 5.
- [ ] `repo-url-input.tsx`: send every match, the demo included, through
      `analyzeRepoSignedOut`.
- [ ] Remove the upgrade and sign-in prompts. "Sign in to match repos" is also in
      the bot-refused message in `src/server/signed-out-repo-match.ts`.

### 1.7 Copy, legal and tests

- [ ] Copy that promises saving or watching: home hero and metadata, skill
      description in `seo.ts`, History tab empty state, compare page and its share
      image, `__root.tsx` description, `public/llms.txt`.
- [ ] Privacy: remove accounts, bundles, subscriptions and settings. Remove Clerk
      and Polar from `SUBPROCESSORS`, except a line for the admin sign-in. Keep
      Polar's tax-record sentence, because at least one real payment exists there.
- [ ] Terms: remove sections 2 and 7, and the bundle parts of 1, 4, 5, 8 and 9.
      Fix the section numbers that section 9 refers to. Update
      `LEGAL_LAST_UPDATED`.
- [ ] `analytics.ts`: remove the sign-up, sign-in, bundle, checkout, password and
      skill-submitted events.
- [ ] e2e: delete `authenticated/dashboard.spec.ts` and `local-bundles.spec.ts`.
      Update `instant-navigation`, `landmarks`, `floating-bar-clearance` and
      `share-metadata`. Keep `auth.setup.ts` and `dev.spec.ts` for `/dev`.
- [ ] Remove the two Polar product ids from `vite.config.mts`' required values,
      `vite-env.d.ts`, `.env.example` and `test.yml`.

## Step 2: Remove it from Convex

### 2.1 Delete whole files

`bundles.ts`, `users.ts`, `polar.ts`, `subscriptions.ts`, `plans.ts`,
`lib/plans.ts`, `lib/checkout.ts`, `repoMatchQuota.ts`, `githubAccount.ts`,
`lib/clerkGithub.ts`, `lib/githubQuota.ts`, `devSeedFeed.ts`, and `http.ts`, which
holds only the Clerk and Polar webhooks.

`lib/githubQuota.ts` also defines `GITHUB_LEADERBOARD`, which the content pipeline
uses. Move it to `skills.ts` first.

### 2.2 Trim `skillVersions.ts`

Remove the feeds: `listRecentChangesForUser`, `listRecentChangesForSkills`,
`listChangesForBundle`, `listChangesForSkills` and the helpers only they use.
Keep `listForSkill`, `recordSkillVersion`, `changeRateHealth` and
`MASS_CHANGE_THRESHOLD`. `getVersions` and `getAuditChange` have no caller in `src`
or `convex` today, only in tests, so they can go too.

Then delete `src/lib/monitoring/` and `src/components/monitoring/`, and the
`resolveCondition` cases in `tests/blocked-sources.test.ts`.

### 2.3 Remove public adding, and keep the safety rule behind it

Remove `addSkillManuallyPublic`, `myGitHubAddQuota`, `getGitHubAddQuota`,
`previewGitHubSkillPublic`, `addSkillFromGitHubPublic`, and the quota arguments on
`upsertSkillsBatch`.

**Don't just clear `addedBy`.** The malicious-source hold reads it
(`lib/sourceHold.ts` and `heldSources.ts`): a skill added by the public doesn't
make its source trusted. If the field simply disappeared, those 36 rows would
start vouching for their sources and could let a repo skip the hold.

- [ ] Add `publicAdd: v.optional(v.boolean())` to `skills`.
- [ ] A one-shot `convex/addedByRepair.ts` (delete-on-completion header and a
      TODO.md entry, per AGENTS.md) sets `publicAdd: true` and clears `addedBy` on
      the 36 rows. Run it on dev, then production.
- [ ] Point the two hold checks and `isUserAddedRow` at `publicAdd`. Until the
      second deploy they check `addedBy` too, so nothing slips through before the
      repair has run. Update
      `tests/source-hold.test.ts`, which covers this rule.
- [ ] Remove `addedBy` and its index in a **second** deploy. Convex refuses a
      schema that existing rows don't match.

### 2.4 Everything else

- [ ] `recommendations.ts`: delete `analyzeRepo`, keep `analyzeRepoAnonymous`.
- [ ] `rateLimits.ts`: keep the three `repoAnalysis*` limits, `peek`, `enforce` and
      `pruneStale`, and the rate limiter component. Remove the add, repo-list and
      billing limits. The daily message still says "upgrade to Pro".
- [ ] `convex.config.ts`: remove the Polar component.
- [ ] `schema.ts`: remove `users`, `bundles` and `repoMatchQuota`, after step 3
      has emptied them.
- [ ] Keep `auth.config.ts` and the admin check: `/dev` still uses them.
- [ ] Packages: remove `@convex-dev/polar`, `svix`, and `@clerk/backend` if only
      the e2e setup still needs it (then make it a dev dependency).
- [ ] Tests: delete `bundles`, `bundle-unread`, `local-bundles`, `users`, `plans`,
      `github-quota`, `checkout-request` and `verified-email-gates`. First move the
      last one's `isAdmin` tests to their own file: they guard `/dev`. Trim `recommendations-gate`,
      `rate-limits`, `blocked-sources` and `skill-versions-read`.

### 2.5 Deploy

One PR for steps 1, 2 and 4. The site breaks for a few minutes between the two
deploys, which is fine.

1. Merge, which deploys the site.
2. `npx convex deploy`, with `addedBy` and the three account tables still in the
   schema.
3. Run `addedByRepair` on production.
4. Do step 3, then a small second PR and deploy that removes `addedBy`, its index,
   the three tables and the repair file.

**Done when:** `pnpm check` and `pnpm e2e` pass, no public page requests anything
from Clerk, `/dev` works for you and shows nothing to anyone else, old addresses
redirect, a repo match works on production, and the next daily sync finishes
without errors.

## Step 3: Delete the data and close the services

This can't be undone, so do it last, once production works.

- [ ] Empty `users`, `bundles` and `repoMatchQuota` in production and dev, then
      deploy the schema without them.
- [ ] Delete every Clerk account except yours. Turn off sign-ups, the Clerk webhook
      and any sign-in method you don't use yourself.
- [ ] Polar: remove the webhook. Leave the organisation open, because it holds the
      payment record.
- [ ] Remove unused secrets. Convex: `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SECRET`,
      `POLAR_*`. Workers: `CLERK_SECRET_KEY`. Keep `CLERK_JWT_ISSUER_DOMAIN` and
      `ADMIN_EMAILS`.
- [ ] Delete the backup files from step 0.

## Step 4: Docs

- [ ] PRODUCT.md: users, positioning, access model, capabilities, billing.
- [ ] AGENTS.md: overview, tech stack, the table and module lists.
- [ ] docs/architecture.md: sections 3, 4, 7, 11 and 13, and the route table.
- [ ] docs/environment.md, README.md, CONTRIBUTING.md, SECURITY.md.
- [ ] Delete docs/polar-launch-checklist.md.
- [ ] TODO.md: close the bundle, billing and account items.

## Rolling back

Until step 3, revert the PR and redeploy both. The data is still there. After
step 3, only the step 0 copies remain.

## Not in this plan

- One page per skill instead of separate tab pages.
- Trimming the sitemap.
- Moving off Convex.

This plan won't lower the Convex bill much on its own. Last cycle's extra $17.40
was mostly the daily catalog sync, which this doesn't touch.
