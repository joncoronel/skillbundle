# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary audience:** Developers, indie hackers, and vibe coders who use AI coding assistants (Cursor, Claude Code, etc.) and want to customize their skill setup.

**Situation on arrival:** Mostly discovery ("what skills exist for my stack?"), and often from a search engine straight onto one skill's page, where the question is "should I install this?". Browsing should feel interesting, and that question should have an immediate, honest answer.

**Job to be done:** Find the right AI coding skills for their tech stack, and judge one before installing it: who made it, how many use it, what the audits say, and how it has changed.

**Access model:** A free, public directory with no accounts. The only thing kept for a visitor is the set of skills they have ticked, in their own browser. Accounts, the paid plan, bundles and change alerts were removed in December 2026: almost nobody signed in, and nobody was paying.

## Product Purpose

SkillBundle is a catalog of AI coding-assistant skills. It syncs the public skills.sh ecosystem into its own catalog, then lets developers browse (leaderboards, per-owner/per-repo pages, a curated "official" directory), discover (full-text search, or paste a GitHub repo to get skills matched to that codebase), compare skills side by side, and check one before installing it.

Success looks like a developer finding a skill that fits and knowing what they are about to install.

## Positioning

skills.sh already lists skills. What SkillBundle adds is what helps someone choose:

1. **A record of change.** A skill can change upstream silently, and its _description_ can change too, which is what decides when an agent invokes it. SkillBundle keeps every version it has seen and shows the diffs. Nothing in the registry does.
2. **Independence.** A registry's metric is installs going up. Audit results, copies, a more popular namesake, and an install that may fail are shown here plainly.
3. **Repo-aware matching.** Paste a repo and get skills fingerprint- and vector-matched to that actual codebase.

## Operating Context

- **Upstream dependency:** the public skills.sh ecosystem and its v1 API, plus GitHub (Tree walks for SKILL.md discovery, repo-identity resolution). skills.sh only exposes a point-in-time install count, so history and momentum are reconstructed from daily snapshots. Note that skills.sh is operated by Vercel and its API is moving toward Vercel OIDC authentication; see TODO.md for the token-relay fallback.
- **Distribution target:** the `npx skills add owner/repo --skill …` CLI. Selecting several skills copies one command, grouped per source repo and joined with `&&` across repos.
- **Data pipeline:** skills enter via all-time leaderboard sync, the curated/official set, or an admin adding one by hand, then are enriched (content, install history, leaderboard ranks, security audits, embeddings, duplicate detection) on a daily Convex cron chain. Skills unseen for 30 days are soft-delisted.
- **Change capture:** every detected change to a skill writes a version record holding a unified patch plus the raw SKILL.md, so any two versions can be compared and any single version read in full. Measured change rate is roughly 27% of the catalog per month.
- **Sharing surface:** every catalog page and a comparison (`/compare?skills=…`) can be shared as a link, and unfurls in chat apps via OG tags.

## Capabilities and Constraints

**Capabilities:**

- Browse leaderboards (Popular / Trending / Hot), owner and repo catalog pages, and a curated `/official` directory.
- Search over skill names and descriptions, with filters for publisher, official skills, install count, audit status, and skills whose install may fail.
- GitHub repo analysis: paste a repo, get matched skills. Public repos only, 5 new matches a day per IP (a repo that can't be read doesn't count). The `shadcn-ui/ui` demo is always available.
- Side-by-side skill comparison (`/compare`).
- Skill detail: rendered SKILL.md, install count + rank, installs-over-time chart with momentum, security audit panel, copyable install command, variants across forks/aliases.
- Version history per skill: a timeline of changes, adjacent diffs, arbitrary version comparison, and full historical content.
- Selection: tick skills anywhere in the catalog, then copy one install command or compare up to three. Kept in the browser.

**Constraints / undecided:**

- Search runs on Typesense (self-hosted, queried browser-direct with a search-only key) and is mirrored from Convex by a daily sync. That move is decided and shipped; `docs/search-overhaul.md` tracks what shipped and what is still open.
- No accounts, no billing, no email. Bringing any of them back is a product decision, not a feature.
- Runs as cheaply as possible. New work should not add a per-visitor cost.
- Removed deliberately: accounts, the Pro plan, bundles, the dashboard and change alerts (Dec 2026), and before that the public `/explore` directory with its stars, forks and copy counts.
- Explicitly out of scope: skill generation/editing, automatic compatibility detection between skills, reading a user's locally installed skills, and a native mobile app.

## Brand Commitments

- **Name:** SkillBundle. The name predates the removal of bundles. What is left of it is selecting several skills and installing them with one command.
- **Voice, three words:** Sharp, fast, inviting. It feels like a well-made developer tool that respects your time: confident and opinionated, never tentative or generic, with a cleverness to the interactions and copy that reads as built by someone who actually uses these tools. It moves quickly, communicates clearly, and does not waste space on ceremony.
- **Emotional goals:** confidence (I know what I am installing), efficiency (this is fast), and a quiet sense of delight (this feels good to use). Warnings must inform without alarming.
- **Identity constraint:** the near-monochrome field with one blue signal is binding, and so is the single-family typography — one sans across every role, with the display end built from weight and tracking. Do not add a second display family. (The Geist Pixel face and the dot-matrix loader were previously named here as binding; both were retired in August 2026 because the pixel face was rendering at 18-36px across the app, well under the size it needs to read as pixels. DESIGN.md §1 records why, and remains the authority for the full visual world, palette, typography, and references.)

## Evidence on Hand

- **Real catalog data:** live skills synced daily from skills.sh (content, install counts, ranks), real security audit verdicts from named providers, and real repo fingerprints. Not mock data.
- **Real change history:** actual upstream edits to real skills, with real diffs and real dates. This is the proof that the problem exists, and it accumulates on its own.
- **No fabricated proof:** there are no invented testimonials, customer logos, benchmarks, or press, and no social counts to lean on now that they are removed. Use the catalog and the change record as the proof.

## Product Principles

1. **Answer "should I install this?" on the skill's own page.** Most visitors land there first. The command, the audits, the installs and what changed belong in reach without hunting.
2. **Speed is a feature.** Fast in fact and in feel. Immediate interactions, no layout shift, a short path from discovery to an install command.
3. **Show real signal, honestly.** Lean on real install counts, ranks, audits, and change history as proof. Never invent it, say "not audited" when it isn't, and flag when a skill's install may fail.
4. **Security information is never held back.** Everyone sees the same warnings at the same time.
5. **Confidence without arrogance.** A clear point of view that still welcomes people in. Invite them, then get out of their way.

## Accessibility & Inclusion

- Target WCAG 2.1 AA as a minimum across both light and dark themes.
- Sufficient contrast (4.5:1 normal text, 3:1 large text and UI components).
- Support reduced-motion preferences with `prefers-reduced-motion` alternatives for all animations.
- Fully keyboard navigable; screen-reader friendly (semantic HTML, proper ARIA, meaningful alt text).
- Color is never the sole indicator of state; pair with icons, text, or patterns.
- Diffs must not use color alone to distinguish additions from removals.
