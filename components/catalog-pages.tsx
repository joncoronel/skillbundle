import Link from "next/link";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/cubby-ui/breadcrumbs";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { CatalogSkillList } from "@/components/catalog-skill-list";
import { LinkPending } from "@/components/link-pending";
import { JsonLd } from "@/components/json-ld";
import type { SkillData } from "@/components/skill-card";
import { breadcrumbLd, itemListLd } from "@/lib/structured-data";
import { SITE_URL } from "@/lib/site-url";
import { cn } from "@/lib/utils";
import {
  LISTING_TITLE_SCALE,
  rowPositionClassName,
} from "@/lib/listing-styles";
import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  type CategoryKey,
} from "@/convex/lib/categories";
import {
  categoryFilterHref,
  categoryHref,
  CATEGORIES_PATH,
  ownerHref,
  skillHref,
} from "@/lib/skill-urls";

/**
 * The markup of /official, /skills and /skills/[category], given their data.
 * Split out of the Next pages (which may only export Next's page fields) so
 * the TanStack Start routes render the same thing. The Next pages keep their
 * own loading, Suspense layout and metadata.
 *
 * Every skeleton is drawn to the resolved layout. Change a view, change its
 * skeleton in the same commit.
 */

type CuratedOwners = FunctionReturnType<typeof api.curated.listCuratedOwners>;

// ── /official ─────────────────────────────────────────────────────────────

export function OfficialHeader() {
  return (
    <header>
      <h1 className="text-display">Official.</h1>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        Skills published by the companies and organizations that build the
        technology. Curated by{" "}
        <a
          href="https://skills.sh/official"
          target="_blank"
          rel="noopener noreferrer"
          className="underline transition-colors hover:text-foreground"
        >
          skills.sh
        </a>
        .
      </p>
    </header>
  );
}

export function OfficialOwnersView({ owners }: { owners: CuratedOwners }) {
  if (owners.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Curated skills aren&apos;t available yet — check back after the next
        sync.
      </p>
    );
  }

  const totalSkills = owners.reduce((acc, o) => acc + o.skillCount, 0);

  return (
    <>
      <div className="mb-6 flex items-center gap-3 px-4 text-sm text-muted-foreground tabular-nums">
        <span>
          {owners.length} publisher{owners.length === 1 ? "" : "s"}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {totalSkills} skill{totalSkills === 1 ? "" : "s"}
        </span>
      </div>

      <div className="grid">
        {owners.map((owner, i) => (
          <Link
            key={owner.owner}
            href={ownerHref(owner.owner)}
            className={cn(
              "relative block rounded-2xl border bg-card px-4 py-3 dark:border-border/50",
              "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-surface-hover after:opacity-0 hover:after:opacity-100",
              rowPositionClassName(i, owners.length),
            )}
          >
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-sm font-semibold">
                  {owner.owner}
                </span>
                <LinkPending />
              </span>
              <span className="ml-auto flex shrink-0 items-baseline gap-3 text-xs text-muted-foreground tabular-nums">
                <span>
                  {owner.repoCount} repo{owner.repoCount === 1 ? "" : "s"}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {owner.skillCount} skill
                  {owner.skillCount === 1 ? "" : "s"}
                </span>
              </span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}

export function OfficialPageSkeleton() {
  return (
    <>
      <div className="mb-6 flex items-center gap-3 px-4 text-sm">
        <Skeleton className="h-4 w-20" />
        <span aria-hidden="true" className="text-muted-foreground">
          ·
        </span>
        <Skeleton className="h-4 w-24" />
      </div>

      <div className="grid">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "rounded-2xl border bg-card px-4 py-3 dark:border-border/50",
              rowPositionClassName(i, 8),
            )}
          >
            <div className="flex items-baseline gap-3">
              <Skeleton className="h-4 w-24" />
              <div className="ml-auto flex items-baseline gap-3">
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ── /skills: the category index ───────────────────────────────────────────

export function CategoriesHeader() {
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Categories", path: CATEGORIES_PATH },
        ])}
      />

      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Categories</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className={cn(LISTING_TITLE_SCALE, "mb-3 text-balance")}>
        Skills by category
      </h1>
      <p className="mb-10 max-w-[74ch] text-base leading-relaxed text-pretty text-muted-foreground">
        Every skill in the catalog is sorted into one or more of these
        categories, and each page lists the most installed skills in it.
      </p>
    </>
  );
}

export function CategoryGridView({
  counts,
}: {
  counts: Record<CategoryKey, number>;
}) {
  // Ordered by size rather than by the declaration order in categories.ts.
  // That file's order is editorial grouping (frontend, design, mobile, …),
  // which is a reasonable reading order but puts near-empty categories in the
  // first row. On a page whose job is to send readers somewhere, the biggest
  // buckets should be the ones they see first.
  const ordered = [...CATEGORY_KEYS].sort((a, b) => counts[b] - counts[a]);

  return (
    <>
      <JsonLd
        data={itemListLd(
          ordered.map((key) => ({
            name: CATEGORY_LABELS[key],
            url: `${SITE_URL}${categoryHref(key)}`,
          })),
          "Agent skill categories",
        )}
      />

      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {ordered.map((key) => (
          <li key={key}>
            {/* The app's surface idiom, not a hand-rolled border: a
                `bg-surface-N` paired with its matching
                `shadow-[var(--surface-shadow-N),var(--surface-rim-N)]`, which
                is how `RECORD_SURFACE` and the cubby-ui cards draw a raised
                panel (DESIGN.md §5). The rim IS the edge, so no `border` is
                needed and none is added — a border here would sit outside the
                rim and read as a double line in light mode.

                `rounded-xl` at `px-4 py-3`, one step down from the `rounded-2xl`
                the full-width record card uses: these tiles are a third of its
                width, and a 16px corner on a 360px card is the same optical
                weight as a 12px corner on a 120px one.

                `hover:bg-surface-hover` is the established hover fill (30 other
                call sites). `transition-colors` names its properties — never
                `transition-all`. `min-h-16` (64px) clears the 44px touch
                target on the shortest label with room to spare. */}
            <Link
              href={categoryHref(key)}
              className="flex min-h-16 items-center justify-between gap-3 rounded-xl bg-surface-3 px-4 py-3 shadow-[var(--surface-shadow-1),var(--surface-rim-1)] transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/50"
            >
              <span className="text-sm font-medium text-balance text-foreground">
                {CATEGORY_LABELS[key]}
              </span>
              {/* Tabular so 28 counts of differing width set on one right
                  edge instead of ragging across the grid.

                  "skills" is visually hidden rather than dropped: without it
                  the link's accessible name was "Frontend 1,057", an unlabelled
                  number repeated across 28 tiles, and no column header or
                  intro sentence says what it counts. */}
              <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                {counts[key].toLocaleString("en-US")}
                <span className="sr-only"> skills</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The grid's shape: 28 tiles at the same height the resolved ones take. */
export function CategoryGridSkeleton() {
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: CATEGORY_KEYS.length }).map((_, i) => (
        <li key={i}>
          <div className="flex min-h-16 items-center justify-between gap-3 rounded-xl bg-surface-3 px-4 py-3 shadow-[var(--surface-shadow-1),var(--surface-rim-1)]">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-10 shrink-0" />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ── /skills/[category] ────────────────────────────────────────────────────

/** `blurb` is categoryBlurb(category) (lib/category-blurb.ts), worked out on
 *  the server and passed in, so the ~11 KB of category definitions never
 *  reaches a browser bundle. */
export function CategoryHeaderView({
  category,
  blurb,
}: {
  category: CategoryKey;
  blurb: string;
}) {
  const label = CATEGORY_LABELS[category];

  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Categories", path: CATEGORIES_PATH },
          { name: label, path: categoryHref(category) },
        ])}
      />

      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href={CATEGORIES_PATH} />}>
              Categories
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{label}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className={cn(LISTING_TITLE_SCALE, "mb-3 text-balance")}>
        {label} skills
      </h1>

      {/* `text-pretty` rather than `text-balance`: balance is for headings of a
          few words, and on a 74ch paragraph it evens the last two lines at the
          cost of ragging the rest. Pretty only pulls orphans back. */}
      <p className="mb-10 max-w-[74ch] text-base leading-relaxed text-pretty text-muted-foreground">
        {blurb}
      </p>
    </>
  );
}

/**
 * The header's shape, for the shared App Shell.
 *
 * Two crumbs of this breadcrumb are REAL, not placeholders: "Home" and
 * "Categories" are fixed for every page in this route, so only the third is a
 * Skeleton. Built from the same breadcrumb primitives as the resolved header
 * so the separator is the same chevron — the org route records a bug where a
 * hand-drawn "/" in the shell swapped to a chevron on every navigation.
 *
 * The blurb placeholder is THREE lines, measured over all 28
 * `CATEGORY_DEFINITIONS[*].counts`: min 138 chars, median 181, max 255. At
 * `max-w-[74ch]` that is ~74 chars a line, so only 2 of 28 fit in two lines,
 * 20 need three and 6 need four. Three is the median and shifts 6 categories
 * by one line; two would have shifted 26. An earlier comment here claimed
 * "two is the mode" without measuring, and had it backwards.
 */
export function CategoryHeaderSkeleton() {
  return (
    <>
      <Breadcrumb size="sm" className="mb-8">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink render={<Link href={CATEGORIES_PATH} />}>
              Categories
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Skeleton className="h-4 w-32" />
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* Same font-size/leading as the real h1, so the swap doesn't shift
          anything below it. */}
      <div className={cn("mb-3", LISTING_TITLE_SCALE)}>
        <Skeleton className="h-[1em] w-72 max-w-full" />
      </div>

      <div className="mb-10 max-w-[74ch] space-y-2 text-base leading-relaxed">
        <Skeleton className="h-[1em] w-full" />
        <Skeleton className="h-[1em] w-full" />
        <Skeleton className="h-[1em] w-3/5" />
      </div>
    </>
  );
}

/**
 * The list's shape. What this contributes to the shell is the meta row's
 * height and the "Skill / Installs" column headers, which are real text —
 * the same thing the source listing pages put in theirs.
 */
export function CategoryListSkeleton() {
  return (
    <>
      <div className="mb-12 flex items-center gap-3 text-sm">
        <Skeleton className="h-4 w-20" />
        <span aria-hidden="true" className="text-muted-foreground">
          ·
        </span>
        <Skeleton className="h-4 w-32" />
      </div>

      {/* The selection row CatalogSkillList renders above the column headers
          ("N skills on this page" + Add all). Omitting it dropped the headers
          and the whole list by its height on every navigation. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-9 w-28 rounded-lg sm:h-8" />
      </div>

      <div className="mb-2 flex items-center justify-between px-4 text-xs font-medium text-muted-foreground">
        <span>Skill</span>
        <span>Installs</span>
      </div>

      {/* Six placeholder rows, matching RepoListSkeleton. Without them the
          shell ended at the column headers and 60 resolved rows pushed the
          footer down by thousands of pixels. The sibling routes already
          reserved this height; the rename did not carry it across. */}
      <div className="grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "rounded-2xl border bg-card py-3 dark:border-border/50",
              rowPositionClassName(i, 6),
            )}
          >
            <div className="flex items-center gap-3 px-4">
              <Skeleton className="h-4 w-40" />
              <div className="ml-auto shrink-0">
                <Skeleton className="h-3 w-12" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export function CategoryListView({
  category,
  skills,
  found,
}: {
  category: CategoryKey;
  skills: SkillData[];
  found: number;
}) {
  const label = CATEGORY_LABELS[category];

  // A category with no skills is a real state — a new key tagged by a model
  // that has not yet found a match for it — and it is NOT a 404: the page is
  // still the right answer to "frontend skills", it just has nothing to list
  // yet. 404ing would also break the hub page's link to it.
  if (skills.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No skills are tagged {label} yet.{" "}
        <Link
          href={CATEGORIES_PATH}
          className="text-foreground underline underline-offset-4 transition-colors hover:text-primary"
        >
          Browse the other categories
        </Link>
        .
      </p>
    );
  }

  return (
    <>
      <JsonLd
        data={itemListLd(
          skills.map((s) => ({
            name: s.name,
            url: `${SITE_URL}${skillHref(s.source, s.skillId)}`,
          })),
          `${label} skills`,
        )}
      />

      {/* Same meta row as the source pages, so the three listing types read as
          one family. `tabular-nums` so the count does not shift against the
          categories either side of it.

          It states the CATEGORY's size and the list's ordering, and no second
          number, because the list header immediately below already prints how
          many rows are on the page. The first draft had three counts stacked
          within 80px — "410 skills · 1.6M installs across the top 60", then
          "60 skills in Code Review & Refactoring", then "Showing the 60 most
          installed" — which reads as a contradiction before it reads as a
          breakdown. The install subtotal went with it: a sum over 60 of 410
          rows is not a number anyone can use, and it had already needed a
          conditional label to stop being a lie. */}
      <div className="mb-12 flex items-center gap-3 text-sm text-muted-foreground">
        <span className="tabular-nums">
          {found.toLocaleString("en-US")} skill{found === 1 ? "" : "s"}
        </span>
        {found > skills.length && (
          <>
            <span aria-hidden="true">·</span>
            <span>Top {skills.length} by installs</span>
          </>
        )}
      </div>

      <CatalogSkillList
        skills={skills}
        // "60 skills on this page", against the "410 skills" above it. Naming
        // the page rather than the category is what keeps the two readable as
        // different facts rather than as disagreeing ones.
        scopeLabel="on this page"
        // Rows here come from many different repos, so the source is the only
        // thing distinguishing two skills that share a slug.
        showSource
      />

      {/* The way out of the top 60, and the only count left after the meta row
          was trimmed. A link, not a paginated page 2: see CATEGORY_PAGE_SIZE. */}
      {found > skills.length && (
        <p className="mt-8 text-sm text-muted-foreground">
          <Link
            href={categoryFilterHref(category)}
            className="text-foreground underline underline-offset-4 transition-colors hover:text-primary"
          >
            Browse all {found.toLocaleString("en-US")} {label} skills with
            filters
          </Link>
        </p>
      )}
    </>
  );
}
