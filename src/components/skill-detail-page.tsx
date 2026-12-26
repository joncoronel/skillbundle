import Link from "@/components/link";
import type { CSSProperties } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { GitCompareIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  InstallCommandBlock,
  InstallCommandBlockSkeleton,
  InstallCommandUnavailable,
} from "@/components/install-command-block";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import type { PreHighlightedCode } from "@/lib/code-key";
import { compareHref } from "@/lib/compare";
import { cn, formatDate } from "@/lib/utils";
import { extractOutline, normalizeOutline } from "@/lib/markdown-outline";
import { RECORD_SURFACE } from "@/components/skill-record";
import { SkillSidebar, SkillSidebarShell } from "@/components/skill-sidebar";
import { SkillSection } from "@/components/skill-section";
import {
  SkillSectionNavSkeleton,
  type SectionNavItem,
} from "@/components/skill-section-nav";
import { SkillDocument, SkillDocumentMeta } from "@/components/skill-document";
import { SelectionToggleButton } from "@/components/selection-toggle-button";
import { skillHref } from "@/lib/skill-urls";
import { isCategoryKey } from "@convex/lib/categories";
import type { UncoveredReason } from "@/lib/install-commands";
import { JsonLd } from "@/components/json-ld";
import { skillBreadcrumbLd, skillLd } from "@/lib/structured-data";
import { RecordInstallsSkeleton } from "@/components/skill-record";
import { copyCount } from "@/lib/skill-copies";
import type {
  loadAudits,
  loadSkill,
  loadSkillRelations,
} from "@/lib/skill-cache";

/**
 * The two-column geometry, as variables because the masthead's right padding
 * and the grid's second column have to be the same number and are set on
 * different elements.
 *
 * Applied to BOTH page containers and to the skeleton's own grid, which is the
 * fix for a real bug rather than belt and braces: an undefined var inside
 * `grid-cols-[minmax(0,1fr)_var(--skill-side)]` makes the whole declaration
 * invalid at computed-value time, so `grid-template-columns` falls back to
 * `none` and every child auto-places into one implicit column. The result is
 * not a subtly wrong layout, it is the sidebar sitting on top of the document —
 * and it only appeared in the loading state, whose container is a different
 * element that never carried these.
 *
 * Keeping them on the skeleton's own root means it renders correctly wherever
 * it is mounted, so the next component that reuses it cannot reintroduce this.
 */
export const LAYOUT_VARS = {
  "--skill-side": "17rem",
  "--skill-gap": "2.5rem",
} as CSSProperties;

export type SkillDetailData = {
  skill: NonNullable<Awaited<ReturnType<typeof loadSkill>>>;
  audits: Awaited<ReturnType<typeof loadAudits>>;
  copies: Awaited<ReturnType<typeof loadSkillRelations>>["copies"];
  stars: number | null;
  preHighlighted: PreHighlightedCode | undefined;
};

/**
 * The Overview body, given its data: the skill route renders it from its
 * loader data (src/lib/skill-routes.tsx). Synchronous and free of server-only
 * calls.
 */
export function SkillDetailBodyView({
  source,
  skillId,
  installCommand,
  noCommandReason,
  externalUrl,
  externalIcon,
  externalLabel,
  skill,
  audits,
  copies,
  stars,
  preHighlighted,
}: SkillDetailData & {
  source: string;
  skillId: string;
  installCommand: string | null;
  noCommandReason: UncoveredReason;
  externalUrl: string;
  externalIcon: IconSvgElement;
  externalLabel: string;
}) {
  const updatedKind = skill.contentUpdatedAt ? "Updated" : "Added";
  const updatedDate = formatDate(skill.contentUpdatedAt ?? skill._creationTime);

  // The section nav is assembled here, during the server render, so the whole
  // outline is in the cached HTML: the rail is part of the page's structure, not
  // something that appears once JS lands. Page sections sit at level 0; the
  // SKILL.md's own headings nest under Documentation at level 1+, which is what
  // makes the nav readable as "these are our sections, and that last one is
  // their file".
  const navItems: SectionNavItem[] = [
    { id: "overview", title: "Overview", level: 0 },
    { id: "documentation", title: "Documentation", level: 0 },
    ...(skill.content
      ? normalizeOutline(extractOutline(skill.content)).map((heading) => ({
          id: heading.id,
          title: heading.title,
          level: heading.level,
        }))
      : []),
  ];

  return (
    // ONE grid for the whole body, not a masthead grid stacked on a content
    // grid. That was the tempting version — facts beside the lead, then a full
    // width run below — and it does not survive contact: two grids with
    // different column counts put the description's left edge and the
    // document's left edge on different x positions, and a page whose two main
    // text blocks do not share a margin reads as a mistake no amount of
    // spacing fixes. With one grid every left edge is the same line, and the
    // sidebar simply runs alongside from the lead to the end of the document.
    //
    // The sidebar is what recovered the space this layout was wasting: a lead
    // capped at a readable measure leaves roughly 45% of a 1152px page empty,
    // and the facts had been laid across the full width underneath it instead
    // of into the hole beside it.
    //
    // Two columns, one breakpoint, one sidebar — on the trailing side at every
    // width it exists. It used to be two sidebars that swapped sides at `xl`,
    // which meant the card jumped across the page on a resize and neither
    // column was ever affordable.
    //
    // The sidebar belongs on the trailing side because of which of the rail's
    // edges faces the document. Its entries indent rightward with heading
    // depth, so on the left it turned a ragged column of line-ends toward the
    // content and the gutter never resolved into a straight line. On the right
    // the flush edge — every marker starting at the same x — is the one the
    // reader sees against the text, and the depth indent runs away into the
    // margin where raggedness costs nothing.
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_var(--skill-side)] lg:gap-x-[var(--skill-gap)]">
      {/* Structured data. Rendered in the body rather than in the route's
          `head()` so it sits beside the data it describes — this component
          already has the skill row, so the graph costs no extra load. It is
          in the same HTML document either way.

          The tab routes get none, deliberately. src/server/robots.ts disallows them,
          and describing a page you have asked crawlers not to read is work with
          no reader. */}
      <JsonLd data={skillBreadcrumbLd(source, skillId)} />
      <JsonLd
        data={skillLd({
          source,
          skillId,
          name: skill.name,
          description: skill.description,
          // The cached row's count, which can be days old. The current count
          // loads in the browser (src/hooks/use-live-insights.ts); this cached
          // render never sees it.
          installs: skill.installs,
          updatedAt: skill.contentUpdatedAt,
          externalUrl,
        })}
      />
      {/* The lead, the warnings that qualify it, and the command. */}
      <div className="lg:col-start-1 lg:row-start-1">
        {skill.description && (
          // The lead, at full contrast. PRODUCT.md is explicit that a skill's
          // description is what decides when an agent invokes it, which makes
          // it the single most decision-relevant sentence on the page — it
          // stops being a muted caption under a heading and becomes the thing
          // the masthead is built around. The old "Overview" section label goes
          // with it: a heading that only ever introduced one sentence was a
          // section in name only, and it was one of the three labels the reader
          // could not tell apart.
          // 16px, one step over the 14px UI body and no more. At 18px this was
          // reading as a pull quote: a skill description is frequently a dense
          // 200-word trigger list rather than a tagline, and set that large it
          // filled the viewport before the reader reached anything else.
          <p className="max-w-[74ch] text-base leading-relaxed text-foreground">
            {skill.description}
          </p>
        )}

        <div className="mt-6 space-y-3">
          {skill.isDelisted && (
            <div className="rounded-lg border border-warning-border bg-warning px-4 py-3 text-sm text-warning-foreground">
              This skill is no longer listed on skills.sh
            </div>
          )}

          {skill.hasContentFetchError && !skill.isDelisted && (
            <div className="rounded-lg border border-warning-border bg-warning px-4 py-3 text-sm text-warning-foreground">
              This skill&apos;s source file could not be loaded. The install
              command may not work.
            </div>
          )}

          {skill.isGitHubOnly && !skill.isDelisted && (
            <div className="rounded-lg border border-info-border bg-info px-4 py-3 text-sm text-info-foreground">
              This skill is available only on GitHub, not through the skills.sh
              API. Install counts and security audits stay unavailable until
              it&apos;s listed on skills.sh.
            </div>
          )}

          {/* NOT a callout. The three blocks above are warnings: something is
              wrong and the install may not work. A rename is neither. GitHub
              301s an old repo name and the CLI clones through the redirect, so
              the command below works exactly as printed, and the content sweep
              follows the same redirect, so change alerts keep firing
              (convex/freshness.ts, convex/lib/github.ts).

              What a rename does cost is the numbers: `reconcile.ts` skips dead
              renamed aliases when refreshing install counts, because the v1
              detail endpoint serves a stale, inflated count for an old name.
              So this line says where the current name is and sends the reader
              to the ranked split, rather than implying breakage in a blue box
              that outweighed the description above it. */}
          {copies.renamedTo && (
            <p className="text-sm text-muted-foreground">
              This repo is now called{" "}
              <Link
                href={skillHref(
                  copies.renamedTo.source,
                  copies.renamedTo.skillId,
                )}
                className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
              >
                {copies.renamedTo.source}
              </Link>
              . Both names install the same content, but the install count here
              only covers this one.
            </p>
          )}

          {/* A plain line, not a warning: plenty of honest skills share a name
              (convex/duplicates.ts findPopularNamesake). */}
          {copies.popularNamesake && !copies.renamedTo && (
            <p className="text-sm text-muted-foreground">
              A more popular skill has the same name:{" "}
              <Link
                href={skillHref(
                  copies.popularNamesake.source,
                  copies.popularNamesake.skillId,
                )}
                className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
              >
                {copies.popularNamesake.source}
              </Link>
              . Check that this is the one you want before you install it.
            </p>
          )}
        </div>

        {/* The command to run, on its own. It used to be a labelled section;
            it needs no label, because a line reading `npx skills add …` beside
            a copy button is already the most legible thing on the page. The
            primary action is not beside it — it sits at the top of the sidebar,
            where the old design had it and where it does not have to share a
            row with a string the reader is meant to read.

            A well-known skill with no reachable index, or whose index does
            not name it, gets the note instead. There is no command the CLI would accept for it
            (convex/wellKnown.ts), and an empty slot reads as a missing feature
            rather than an unavailable one. Never reached by a GitHub skill:
            those always have a command, and a malformed ref 404s upstream. */}
        {installCommand ? (
          <InstallCommandBlock command={installCommand} className="mt-7" />
        ) : (
          <InstallCommandUnavailable
            source={source}
            skillId={skillId}
            reason={noCommandReason}
            className="mt-7"
          />
        )}
      </div>

      {/* The sidebar spans both content rows so its sticky child has the whole
          page to travel through. It sits BETWEEN the two content blocks in DOM
          order, which is the only thing deciding where it lands once the grid
          is off: below `lg` the action and the record follow the install
          command and precede the document, instead of being stranded past
          20,000px of someone else's markdown. */}
      <SkillSidebar
        className="mt-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0"
        navItems={navItems}
        detailBase={skillHref(source, skillId)}
        externalUrl={externalUrl}
        externalIcon={externalIcon}
        externalLabel={externalLabel}
        curatedOwner={skill.curatedOwner}
        copiesCount={copyCount(copies)}
        isRenamed={copies.renamedTo !== null}
        source={source}
        skillId={skillId}
        updatedKind={updatedKind}
        updatedDate={updatedDate}
        audits={audits}
        stars={stars}
        categories={(skill.tags ?? []).filter(isCategoryKey)}
        // Passed in rather than imported by the card, so the card stays free of
        // selection state and this server component keeps composing the sidebar.
        //
        // Both actions on this skill, ranked and adjacent — the same pairing
        // the quick-look sheet already uses in its footer. Compare survives the
        // card's fold with the primary, which is not a concession: "this is not
        // what I wanted, show me the alternatives" is a thought you have while
        // reading the file, not only before you start.
        action={
          <div className="space-y-2">
            <SelectionToggleButton
              source={source}
              skillId={skillId}
              name={skill.name}
            />
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              className="w-full"
              render={<Link href={compareHref([{ source, skillId }])} />}
              leadingIcon={
                <HugeiconsIcon
                  icon={GitCompareIcon}
                  strokeWidth={2}
                  className="size-3.5"
                />
              }
            >
              Compare
            </Button>
          </div>
        }
      />

      <div className="mt-14 space-y-14 lg:col-start-1 lg:row-start-2">
        {skill.content && (
          <SkillSection
            id="documentation"
            title="Documentation"
            // The file's name and a link to it ride on the heading's
            // baseline. That is what lets the document below need no header,
            // no frame, and no rule of its own — and, with `SKILL.md` and a
            // link to the source sitting right there, no sentence explaining
            // that the file belongs to its author either. The label is the
            // explanation.
            meta={<SkillDocumentMeta sourceUrl={skill.skillMdUrl ?? null} />}
          >
            <SkillDocument
              content={skill.content}
              preHighlighted={preHighlighted}
              sourceUrl={skill.skillMdUrl ?? null}
              // Extra air on top of the section's own `mt-6`. This is the
              // one place on the page where the voice changes, and with no
              // frame drawn around the file the gap is what marks the
              // handoff — the largest space inside any section, so the
              // author's first heading reads as a beginning rather than as
              // the next paragraph of ours.
              className="mt-4"
            />
          </SkillSection>
        )}

        {!skill.content && (
          <SkillSection id="documentation" title="Documentation">
            <p className="text-sm text-muted-foreground">
              This skill publishes no SKILL.md content that SkillBundle can
              read.
            </p>
          </SkillSection>
        )}
      </div>
    </div>
  );
}

/**
 * The Overview's loading skeleton (via `SkillDetailPageLoading` below, the
 * route's `pendingComponent`).
 *
 * It traces the real page: the lead and the command in column 1, the action and
 * the record panel in the sidebar, then the two sections below. That
 * correspondence is load bearing and nothing tests it — the e2e guards assert a
 * shell commits instantly, not that it resembles the page — so a skeleton left
 * behind after a layout change reads to a user as one skeleton being replaced
 * by a different skeleton rather than as content arriving. Restructure the page,
 * restructure this in the same commit.
 */
export function SkillDetailPageSkeleton({
  installCommand,
}: {
  installCommand: string | null;
}) {
  return (
    <div
      className="lg:grid lg:grid-cols-[minmax(0,1fr)_var(--skill-side)] lg:gap-x-[var(--skill-gap)]"
      style={LAYOUT_VARS}
    >
      <div className="lg:col-start-1 lg:row-start-1">
        <div className="max-w-[74ch] space-y-2.5">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>

        {/* Always reserved. The body fills this slot either way, with the
            command or with the note explaining its absence, and both are the
            same 44px box. */}
        <InstallCommandBlockSkeleton
          command={installCommand ?? undefined}
          className="mt-7"
        />
      </div>

      <SkillSidebarShell className="mt-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0">
        {/* The record card itself, with only its values pending. Drawing the
              container rather than a plain block keeps the sidebar the same
              shape and the same material before and after. Always drawn
              unfolded: the fold is a scroll state, and the body resolves long
              before anyone has scrolled into the document. */}
        <div className={cn("divide-y divide-border", RECORD_SURFACE)}>
          {/* The action block. SelectionToggleButton renders its own skeleton
                until hydration, so the first of these reserves the same box it
                will; the second is Compare, which resolves with the shell. */}
          <div className="space-y-2 px-4 py-3">
            <Skeleton className="h-9 w-full rounded-lg sm:h-8" />
            <Skeleton className="h-9 w-full rounded-lg sm:h-8" />
          </div>
          {/* Installs: the card's own skeleton for while its numbers load, so
              this one and the one inside the loaded card are the same element
              and nothing changes when the body arrives. */}
          <div className="px-4 py-4">
            <RecordInstallsSkeleton />
          </div>
          {/* Repository: label, the repo link, and its star meta line. */}
          <div className="px-4 py-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-4 w-full max-w-40" />
            <div className="mt-2 flex items-center gap-1.5">
              <Skeleton className="size-3.5 shrink-0 rounded-full" />
              <Skeleton className="h-3 w-10" />
            </div>
          </div>
          {/* Categories: label and two chips, the common case. */}
          <div className="px-4 py-3">
            <Skeleton className="h-3 w-16" />
            <div className="mt-2 flex gap-1.5">
              <Skeleton className="h-6 w-24 rounded-md" />
              <Skeleton className="h-6 w-16 rounded-md" />
            </div>
          </div>
          {/* Security: always there, as a verdict with its provider line, or
              as a single "Not scanned" line. Reserves the first, the common
              case. */}
          <div className="px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-3 w-14" />
              <Skeleton className="h-5 w-24 rounded" />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-3 w-12" />
            </div>
          </div>
          {/* Updated. */}
          <div className="px-4 py-3">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-2 h-4 w-full max-w-40" />
          </div>
        </div>

        {/* The rail, under the card in the same column. Drawn from the rail's
              own module rather than re-typed here, so its spine, its indents
              and its row pitch cannot drift from the real one — see
              SkillSectionNavSkeleton for what it keeps real and what it leaves
              pending. */}
        <SkillSectionNavSkeleton className="mt-6" />
      </SkillSidebarShell>

      <div className="mt-14 space-y-14 lg:col-start-1 lg:row-start-2">
        {/* Drawn THROUGH the real section component, not by re-typing its
            header markup. The header is real text either way — the word
            "SKILL.md" doesn't depend on the data being loaded — and rendering
            it through `SkillSection` is what stops the skeleton's border,
            spacing and heading scale from drifting from the page's. */}
        <SkillSection
          id="documentation"
          title="Documentation"
          meta={<span className="font-mono text-foreground">SKILL.md</span>}
        >
          <div className="mt-4 space-y-3">
            <Skeleton className="h-6 w-64" />
            <div className="space-y-2 pt-2">
              <Skeleton className="h-4 w-full max-w-2xl" />
              <Skeleton className="h-4 w-full max-w-2xl" />
              <Skeleton className="h-4 w-2/3 max-w-md" />
            </div>
            <div className="space-y-2 pt-4">
              <Skeleton className="h-4 w-full max-w-2xl" />
              <Skeleton className="h-4 w-5/6 max-w-2xl" />
            </div>
          </div>
        </SkillSection>
      </div>
    </div>
  );
}

// The Overview route's `pendingComponent`. The router shows it under the
// layout's masthead + tab strip while a client navigation waits for the
// page's data; `SkillLayoutPending` (src/lib/skill-routes.tsx) also uses it
// when the whole skill layout is loading. A hard load gets finished HTML and
// never shows it. The masthead's own skeleton lives with the layout
// (SkillMastheadSkeleton) — this covers only the tab body.
//
// The placeholder command is a stand-in, not a claim. This takes no props,
// so it cannot know which skill it is covering, only that the slot
// will hold a 44px box: a command for every GitHub skill and for 128 of 161
// well-known ones, and the note explaining its absence for the other 33.
export function SkillDetailPageLoading() {
  return (
    <div className="mt-8">
      <SkillDetailPageSkeleton installCommand="npx skills add ..." />
    </div>
  );
}
