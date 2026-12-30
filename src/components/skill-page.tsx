import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  ArrowUpRight01Icon,
  GitCompareIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import type {
  SkillAudits,
  SkillDetail,
  SkillVersion,
} from "@/lib/catalog-types";
import Link from "@/components/link";
import {
  AuditIcon,
  AuditPill,
  worstAuditStatus,
} from "@/components/audit-status";
import { InstallChart } from "@/components/charts/install-chart";
import {
  CommandLine,
  CopyTextButton,
  NoCommand,
} from "@/components/copy-command";
import { DataErrorBoundary } from "@/components/data-error-boundary";
import type { AskedChange } from "@/components/file-history";
import { JsonLd } from "@/components/json-ld";
import { LongText } from "@/components/long-text";
import { TitleSkeleton, UpLink } from "@/components/page";
import { Peep } from "@/components/peep";
import { MIN_POINTS } from "@/components/skill-chart-shared";
import { SkillFile } from "@/components/skill-file";
import { SkillList } from "@/components/skill-list";
import { OfficialMark, SkillRowsSkeleton, SLAB } from "@/components/skill-row";
import {
  CopiesMini,
  FileMini,
  InstallsMini,
  SecurityMini,
  SimilarMini,
} from "@/components/section-minis";
import { SkillSections, type SectionLink } from "@/components/skill-sections";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { TextMorph } from "@/components/ui/cubby-ui/text-morph/text-morph";
import { useLiveInsights } from "@/hooks/use-live-insights";
import { compareHref } from "@/lib/compare";
import {
  buildSkillInstallCommand,
  uncoveredReason,
} from "@/lib/install-commands";
import { copiesQuery, similarQuery } from "@/lib/live-queries";
import { useIsSkillSelected, useSelectionActions } from "@/lib/selection";
import { copyCount } from "@/lib/skill-copies";
import {
  categoryHref,
  externalAuditDetailUrl,
  isGitHubSource,
  skillHref,
  sourceHref,
} from "@/lib/skill-urls";
import { skillBreadcrumbLd, skillLd } from "@/lib/structured-data";
import { cn, formatDate, formatInstalls, plural } from "@/lib/utils";
import type { PreHighlightedCode } from "@/lib/code-key";
import type { SkillPageData } from "@/server/skill-page";
import { CATEGORY_LABELS, isCategoryKey } from "@shared/categories";

/**
 * A skill's page, all of it: what it is and its command, then the file itself with its
 * history, its security audits, its installs, skills like it, and where else it is
 * published. The file is the one sheet; the rest is set straight on the page. The old tabs' addresses redirect to `#stats`, `#security`, `#history`
 * and `#copies` (src/server.ts), so those ids stay.
 *
 * It renders on the server and is cached for a week, so nothing here may depend on the
 * time or the visitor. Counts load in the browser.
 *
 * Change its shape and change `SkillPageSkeleton` with it.
 */
export function SkillPage({
  source,
  skillId,
  data,
  highlighted,
}: {
  source: string;
  skillId: string;
  data: SkillPageData;
  highlighted?: PreHighlightedCode;
}) {
  const { skill, audits, relations, stars, wellKnown } = data;
  const { copies, versions } = relations;
  const [asked, setAsked] = useState<AskedChange | null>(null);
  const isGitHub = isGitHubSource(source);
  const [org, repo] = source.split("/");
  const externalUrl = isGitHub
    ? `https://github.com/${source}`
    : `https://${source}`;
  const command = buildSkillInstallCommand(source, skillId, wellKnown);
  const categories = (skill.tags ?? []).filter(isCategoryKey);
  const places = copyCount(copies);

  const sections: SectionLink[] = [
    { id: "file", label: "The skill file", mini: <FileMini /> },
    {
      id: "security",
      label: "Security",
      mini: <SecurityMini audits={audits} />,
    },
    ...(skill.isGitHubOnly
      ? []
      : [
          {
            id: "stats",
            label: "Installs",
            mini: <InstallsMini source={source} skillId={skillId} />,
          },
        ]),
    { id: "similar", label: "Similar skills", mini: <SimilarMini /> },
    ...(places > 0
      ? [{ id: "copies", label: "Copies", mini: <CopiesMini count={places} /> }]
      : []),
  ];

  return (
    <Layout
      header={
        <>
          <JsonLd data={skillBreadcrumbLd(source, skillId)} />
          <JsonLd
            data={skillLd({
              source,
              skillId,
              name: skill.name,
              description: skill.description,
              installs: skill.installs,
              updatedAt: skill.contentUpdatedAt,
              externalUrl,
            })}
          />
          <h1
            data-title={skillHref(source, skillId)}
            className="w-fit max-w-full text-display wrap-anywhere"
          >
            {skill.name}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-base text-muted-foreground">
            by
            {isGitHub ? (
              <>
                <UpLink href={`/${org}`}>{org}</UpLink>
                <span aria-hidden="true">/</span>
                <UpLink href={`/${source}`}>{repo}</UpLink>
              </>
            ) : (
              <UpLink href={sourceHref(source)}>{source}</UpLink>
            )}
            {skill.curatedOwner && (
              <OfficialMark
                owner={skill.curatedOwner}
                className="text-foreground"
              />
            )}
          </p>
          {skill.description && (
            <LongText
              // The next skill's starts short again.
              key={skillHref(source, skillId)}
              className="mt-4 max-w-[68ch] text-[0.9375rem] leading-relaxed"
            >
              {skill.description}
            </LongText>
          )}
          <Notes skill={skill} copies={copies} />
        </>
      }
      aside={
        <>
          <InstallCard
            source={source}
            skillId={skillId}
            name={skill.name}
            command={command}
            missing={
              <NoCommand
                source={source}
                skillId={skillId}
                reason={uncoveredReason(source, wellKnown)}
              />
            }
          >
            <Fact label="Security">
              {audits?.length ? (
                <span data-pill="" className="-my-1 flex">
                  <AuditPill status={worstAuditStatus(audits)} />
                </span>
              ) : (
                "Not audited"
              )}
            </Fact>
            <Fact label={skill.contentUpdatedAt ? "Last changed" : "Added"}>
              {formatDate(skill.contentUpdatedAt ?? skill.createdAt)}
            </Fact>
            {stars !== null && (
              <Fact label="GitHub stars">{formatInstalls(stars)}</Fact>
            )}
            <Fact label={isGitHub ? "Repository" : "Website"}>
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1 underline-offset-3 hover:underline"
              >
                <span className="truncate">{isGitHub ? repo : source}</span>
                <HugeiconsIcon
                  icon={ArrowUpRight01Icon}
                  strokeWidth={2.2}
                  className="size-3.5 shrink-0"
                />
              </a>
            </Fact>
            {categories.length > 0 && (
              <Fact label="Category">
                {categories.map((key, i) => (
                  <span key={key}>
                    {i > 0 && ", "}
                    <Link
                      href={categoryHref(key)}
                      className="underline-offset-3 hover:underline"
                    >
                      {CATEGORY_LABELS[key]}
                    </Link>
                  </span>
                ))}
              </Fact>
            )}
          </InstallCard>
          <SkillSections sections={sections} className="mt-6 max-lg:hidden" />
        </>
      }
    >
      <DataErrorBoundary label="this skill's file">
        <SkillFile
          skill={skill}
          versions={versions}
          asked={asked}
          highlighted={highlighted}
        />
      </DataErrorBoundary>
      <Section id="security" title="Security">
        <Security
          source={source}
          skillId={skillId}
          audits={audits}
          isGitHubOnly={skill.isGitHubOnly ?? false}
        />
      </Section>
      {!skill.isGitHubOnly && (
        // The chart's marks are ringed in what's behind them, and that isn't a slab here.
        <Section
          id="stats"
          title="Installs"
          className="[--card:var(--background)]"
        >
          <Installs
            source={source}
            skillId={skillId}
            versions={versions}
            onOpenChange={(versionId) => setAsked({ versionId })}
          />
        </Section>
      )}
      <Similar source={source} skillId={skillId} />
      {places > 0 && (
        <Section id="copies" title="Copies">
          <Copies source={source} skillId={skillId} rows={places + 1} />
        </Section>
      )}
    </Layout>
  );
}

const WIDTH = "mx-auto max-w-[72rem] px-4 sm:px-6";

/** The text on the left, the install card on the right and staying in view. On a phone
 *  the card comes after the description. */
function Layout({
  header,
  aside,
  children,
}: {
  header: ReactNode;
  aside: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        WIDTH,
        "dense pt-5 pb-8 sm:pt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr] lg:gap-x-8",
      )}
    >
      <header className="min-w-0">{header}</header>
      <aside
        aria-label="Install"
        className="mt-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0"
      >
        {/* Sticks where it starts: the header plus this layout's top padding, or it slides
            up a little on the first scroll. While Peep is up it's in front of the header,
            whose soft edge would fade Peep's head, and only then: at the end of the page
            the card scrolls away under the header. */}
        <div className="transition-[z-index] delay-350 duration-0 has-data-peeping:delay-0 lg:sticky lg:top-27 lg:z-0 lg:has-data-peeping:z-41">
          {aside}
        </div>
      </aside>
      <div className="mt-8 grid min-w-0 content-start gap-11 lg:mt-9">
        {children}
      </div>
    </div>
  );
}

/** Lined up with the text on the file's sheet, not with its edge. */
function Section({
  id,
  title,
  className,
  children,
}: {
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn("min-w-0 scroll-mt-26 px-5 sm:px-6", className)}
    >
      <h2 id={`${id}-title`} className="mb-3 text-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

// ── The card ──────────────────────────────────────────────────────────────

/** The command and what to do with it. Peep comes up from behind it when it's copied. */
function InstallCard({
  source,
  skillId,
  name,
  command,
  missing,
  children,
}: {
  source: string;
  skillId: string;
  name: string;
  command: string | null;
  missing: ReactNode;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <div
        aria-hidden="true"
        data-peeping={copied || undefined}
        // As tall as the gap under the header, so Peep doesn't come up over it.
        className="absolute right-8 bottom-full h-8 overflow-hidden"
      >
        <Peep
          isBehindEdge
          happy
          className={cn(
            "h-8 transition-transform duration-350 ease-[cubic-bezier(.34,1.4,.5,1)] motion-reduce:transition-none",
            !copied && "translate-y-full",
          )}
        />
      </div>
      <div className={cn(SLAB, "relative p-2.5")}>
        {command ? (
          <>
            <CommandLine
              command={command}
              className="rounded-lg bg-muted sm:text-[0.8125rem]"
            />
            <CopyTextButton
              text={command}
              label="Copy install command"
              size="lg"
              onCopied={setCopied}
              className="mt-2 h-11 w-full rounded-lg text-[0.9375rem] font-semibold sm:not-pointer-coarse:h-11"
            />
          </>
        ) : (
          missing
        )}
        <div className="mt-2 grid grid-cols-2 gap-2">
          <AddToList source={source} skillId={skillId} name={name} />
          <Button
            variant="secondary"
            nativeButton={false}
            render={<Link href={compareHref([{ source, skillId }])} />}
            leadingIcon={
              <HugeiconsIcon icon={GitCompareIcon} strokeWidth={2.2} />
            }
          >
            Compare
          </Button>
        </div>
        <dl className="mt-4 grid gap-2 px-3 pb-2 text-sm">{children}</dl>
      </div>
    </div>
  );
}

function AddToList(skill: { source: string; skillId: string; name: string }) {
  const isAdded = useIsSkillSelected(skill.source, skill.skillId);
  const { toggleSkill } = useSelectionActions();
  return (
    <Button
      variant="secondary"
      aria-pressed={isAdded}
      onClick={() => toggleSkill(skill)}
      className={cn(
        isAdded &&
          "text-yolk-foreground [--btn-bg-active:var(--yolk)] [--btn-bg-hover:var(--yolk)] [--btn-bg:var(--yolk)]",
      )}
      leadingIcon={
        <HugeiconsIcon
          icon={isAdded ? Tick02Icon : Add01Icon}
          strokeWidth={2.4}
        />
      }
    >
      <TextMorph value={isAdded ? "In your list" : "Add to list"} />
    </Button>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 has-data-pill:items-center">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}

// ── Things to know before installing ──────────────────────────────────────

function Notes({
  skill,
  copies,
}: {
  skill: SkillDetail;
  copies: SkillPageData["relations"]["copies"];
}) {
  const warnings = [
    skill.isDelisted && "This skill is no longer listed on skills.sh.",
    skill.hasContentFetchError &&
      !skill.isDelisted &&
      "We couldn’t load this skill’s file, so installing it may fail.",
  ].filter((w) => typeof w === "string");
  const other = copies.renamedTo ?? copies.popularNamesake;
  return (
    <>
      {warnings.map((text) => (
        <p
          key={text}
          className="mt-5 rounded-2xl bg-warning px-5 py-4 text-sm font-medium text-warning-foreground"
        >
          {text}
        </p>
      ))}
      {skill.isGitHubOnly && !skill.isDelisted && (
        <p className="mt-5 max-w-[68ch] text-sm text-muted-foreground">
          This skill is only on GitHub, not on skills.sh, so it has no install
          count and no security audits.
        </p>
      )}
      {other && (
        <p className="mt-5 max-w-[68ch] text-sm text-muted-foreground">
          {copies.renamedTo
            ? "This repo has a new name: "
            : // Its author reads this too, so it says so and doesn't doubt the skill.
              "Another skill has this name too: "}
          <Link
            href={skillHref(other.source, other.skillId)}
            className="font-medium text-foreground underline underline-offset-3"
          >
            {other.source}
          </Link>
          {copies.renamedTo
            ? ". Both install the same thing, but the installs here only count this one."
            : "."}
        </p>
      )}
    </>
  );
}

// ── Sections ──────────────────────────────────────────────────────────────

const CHART_HEIGHT = "min-h-[22.25rem]";

function Installs({
  source,
  skillId,
  versions,
  onOpenChange,
}: {
  source: string;
  skillId: string;
  versions: SkillVersion[];
  onOpenChange: (versionId: string) => void;
}) {
  const { data, failed } = useLiveInsights(source, skillId);
  if (failed)
    return (
      <p className="text-sm text-muted-foreground">
        The install numbers didn’t load. Reload the page to try again.
      </p>
    );
  if (!data)
    return (
      <div className={CHART_HEIGHT} aria-busy="true">
        <Skeleton className="h-10 w-44" />
        <Skeleton className="mt-3 h-4 w-40" />
      </div>
    );
  if (data.snapshots.length < MIN_POINTS)
    return (
      <>
        <p className="text-[2.5rem] leading-none font-bold tabular-nums">
          {data.installs === null
            ? "Unknown"
            : data.installs.toLocaleString("en-US")}
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          We count once a day. The chart starts when there are two days to draw.
        </p>
      </>
    );
  return (
    <div className={CHART_HEIGHT}>
      <InstallChart
        insights={data}
        versions={versions}
        onOpenChange={onOpenChange}
      />
    </div>
  );
}

/** Auditors say NONE or SAFE as well as LOW to CRITICAL. */
const NO_RISK = "No risk found";
const riskInWords = (level: string) =>
  level === "NONE" || level === "SAFE" ? NO_RISK : `${inWords(level)} risk`;

/** "EXTERNAL_DOWNLOADS" to "External downloads". */
const inWords = (code: string) =>
  code.charAt(0) + code.slice(1).replace(/_/g, " ").toLowerCase();

function Security({
  source,
  skillId,
  audits,
  isGitHubOnly,
}: {
  source: string;
  skillId: string;
  audits: SkillAudits | null;
  isGitHubOnly: boolean;
}) {
  if (!audits?.length)
    return (
      <p className="max-w-[62ch] text-sm text-muted-foreground">
        {isGitHubOnly
          ? "Audits come from skills.sh, and this skill isn’t on it."
          : "Nobody has audited this skill yet."}{" "}
        Read its file before you install it.
      </p>
    );
  // What somebody found comes first.
  const ranked = audits.toSorted((a, b) => badness(b) - badness(a));
  return (
    <>
      <p className="max-w-[62ch]">{verdictInWords(audits)}</p>
      <ul className="mt-5 grid gap-5">
        {ranked.map((audit) => (
          <Audit
            key={audit.slug}
            audit={audit}
            href={externalAuditDetailUrl(source, skillId, audit.slug)}
          />
        ))}
      </ul>
    </>
  );
}

const badness = ({ status }: SkillAudits[number]) =>
  ["unknown", "pass", "warn", "fail"].indexOf(status);

/** All of them in a sentence. Never better than "found nothing": auditors have passed
 *  thousands of malicious skills. */
function verdictInWords(audits: SkillAudits) {
  const count = (status: string) =>
    audits.filter((a) => a.status === status).length;
  const [failed, warned, passed] = [
    count("fail"),
    count("warn"),
    count("pass"),
  ];
  const of = `of ${plural(audits.length, "auditor")}`;
  if (failed && warned)
    return `${failed} ${of} failed this skill, and ${warned} raised a warning.`;
  if (failed) return `${failed} ${of} failed this skill.`;
  if (warned) return `${warned} ${of} raised a warning.`;
  if (passed)
    return `${passed} ${of} looked and found nothing. That isn’t a promise that it’s safe.`;
  return "Its auditors haven’t reached a verdict.";
}

/** What one auditor said. Nearly all of them say a few words, and one writes a paragraph,
 *  so there's nothing to open. */
function Audit({ audit, href }: { audit: SkillAudits[number]; href: string }) {
  const day = Date.parse(audit.auditedAt);
  // NO_CODE is there when it found nothing to list.
  const noticed = (audit.categories ?? []).filter((c) => c !== "NO_CODE");
  const said = audit.summary
    // The risk comes first anyway.
    .replace(/^\s*risk:\s*[a-z]+\b\s*[·•\-–:]?\s*/i, "")
    .trim();
  const isShort = said.length <= 70;
  const risk = audit.riskLevel && riskInWords(audit.riskLevel);
  // "Critical risk, 2 issues". That there's no risk goes without saying, unless it's all
  // there is.
  const inShort = [
    risk !== NO_RISK || !isShort || said === "" ? risk : null,
    ...(isShort ? said.split(" · ") : []),
  ]
    .filter((part) => !!part)
    .map((part, i) =>
      i === 0 ? part! : part!.charAt(0).toLowerCase() + part!.slice(1),
    )
    .join(", ");
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-sm sm:grid-cols-[auto_10.5rem_minmax(0,1fr)_auto]">
      <AuditIcon status={audit.status} className="mt-px" />
      <h3 className="font-semibold">{audit.provider}</h3>
      <div className="max-sm:order-last max-sm:col-span-2 max-sm:col-start-2">
        {/* What somebody found stands out from what nobody did. */}
        <p
          className={
            audit.status === "fail"
              ? "font-medium text-danger-foreground"
              : audit.status === "warn"
                ? "font-medium text-warning-foreground"
                : "text-muted-foreground"
          }
        >
          {inShort}
        </p>
        {!isShort && (
          <LongText className="mt-1 max-w-[62ch] leading-relaxed text-muted-foreground">
            {said}
          </LongText>
        )}
        {noticed.length > 0 && (
          <p className="mt-1 max-w-[62ch] leading-relaxed text-muted-foreground">
            Noticed: {noticed.map(inWords).join(", ").toLowerCase()}
          </p>
        )}
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${audit.provider}'s full report`}
        className="inline-flex items-center gap-1 text-muted-foreground underline-offset-3 hover:text-foreground hover:underline"
      >
        {Number.isNaN(day) ? "Report" : formatDate(day)}
        <HugeiconsIcon
          icon={ArrowUpRight01Icon}
          strokeWidth={2.2}
          className="size-3.5"
        />
      </a>
    </li>
  );
}

/** How many copies show at first. After the first few they are nearly always tiny. */
const COPIES_SHOWN = 3;

/** Everywhere the same file is published, most installed first. The bars are against
 *  the first, so they show which one people really use. */
function Copies({
  source,
  skillId,
  rows,
}: {
  source: string;
  skillId: string;
  rows: number;
}) {
  const { data: self } = useLiveInsights(source, skillId);
  const copies = useQuery(copiesQuery({ source, skillId }));
  const [showsAll, setShowsAll] = useState(false);
  if (copies.isLoadingError)
    return (
      <p className="text-sm text-muted-foreground">
        The copies didn’t load. Reload the page to try again.
      </p>
    );
  if (!copies.data || !self)
    return (
      <div aria-busy="true" className="grid gap-5 py-2">
        {Array.from({ length: Math.min(rows, COPIES_SHOWN) }, (_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
    );
  const places = [
    { source, skillId, installs: self.installs ?? 0, note: "This page" },
    ...copies.data.aliases.map((a) => ({
      ...a,
      note: a.isLive ? "The repo’s name now" : "An old name of the repo",
    })),
    ...copies.data.forks.map((f) => ({ ...f, note: null })),
  ].sort((a, b) => b.installs - a.installs);
  const most = Math.max(1, places[0].installs);
  const isThis = (p: { source: string; skillId: string }) =>
    p.source === source && p.skillId === skillId;
  // This page's own place is always among them, or there's nothing to compare it to.
  const shown =
    showsAll || places.length <= COPIES_SHOWN + 1
      ? places
      : places.filter((p, i) => i < COPIES_SHOWN || isThis(p));
  return (
    <>
      <p className="-mt-1.5 mb-3 max-w-[62ch] text-sm text-muted-foreground">
        The same file is in {plural(places.length, "place")}, and each counts
        its own installs.
      </p>
      <ul className="-mx-3">
        {shown.map((p) => {
          const isSelf = isThis(p);
          const row = (
            <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem]">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {p.source}
                </span>
                {p.note && (
                  <span className="text-sm text-muted-foreground">
                    {p.note}
                  </span>
                )}
              </span>
              <span
                aria-hidden="true"
                className="order-last col-span-2 h-2.5 overflow-hidden rounded-full bg-foreground/8 sm:order-none sm:col-span-1"
              >
                <span
                  className={cn(
                    "block h-full rounded-full",
                    isSelf ? "bg-yolk" : "bg-foreground/70",
                  )}
                  style={{
                    width: `${Math.max(2, (p.installs / most) * 100)}%`,
                  }}
                />
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">
                {formatInstalls(p.installs)}
                <span className="sr-only"> installs</span>
              </span>
            </span>
          );
          return (
            <li key={`${p.source}/${p.skillId}`}>
              {isSelf ? (
                row
              ) : (
                <Link
                  href={skillHref(p.source, p.skillId)}
                  className="block rounded-2xl hover:bg-foreground/4 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {row}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < places.length && (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => setShowsAll(true)}
        >
          Show all {places.length}
        </Button>
      )}
    </>
  );
}

/** Not a slab of its own: it's a list like any other. */
function Similar({ source, skillId }: { source: string; skillId: string }) {
  const { data, isPending } = useQuery(similarQuery({ source, skillId }));
  return (
    <section
      id="similar"
      aria-labelledby="similar-title"
      className="scroll-mt-26"
    >
      <div className="mb-3 flex items-baseline justify-between gap-6 px-5 sm:px-6">
        <h2 id="similar-title" className="text-title">
          Similar skills
        </h2>
        {data && data.length > 0 && (
          <Link
            href={compareHref([
              { source, skillId },
              ...data
                .slice(0, 2)
                .map((s) => ({ source: s.source, skillId: s.skillId })),
            ])}
            className="text-sm font-medium underline underline-offset-3"
          >
            Compare with the top {Math.min(2, data.length)}
          </Link>
        )}
      </div>
      {isPending ? (
        <SkillRowsSkeleton rows={4} />
      ) : data?.length ? (
        <SkillList skills={data} />
      ) : (
        <p className="px-5 text-sm text-muted-foreground sm:px-6">
          No similar skills to show yet.
        </p>
      )}
    </section>
  );
}

/** The page while its data loads, in the same places. */
export function SkillPageSkeleton() {
  return (
    <Layout
      header={
        <>
          <TitleSkeleton />
          <Skeleton className="mt-3 h-4 w-48" />
          <div className="mt-5 max-w-[68ch] space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </>
      }
      aside={
        <div className={cn(SLAB, "p-2.5")} aria-hidden="true">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="mt-2 h-11 w-full rounded-lg" />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Skeleton className="h-10 rounded-lg sm:h-9" />
            <Skeleton className="h-10 rounded-lg sm:h-9" />
          </div>
          <div className="mt-5 grid gap-3 px-3 pb-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        </div>
      }
    >
      <div className={cn(SLAB, "p-5 sm:p-6")} aria-hidden="true">
        <Skeleton className="h-8 w-56" />
        <div className="mt-6 h-108 space-y-3">
          <Skeleton className="mb-5 h-5 w-52" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      </div>
      <Section id="security" title="Security">
        <Skeleton className="h-44 w-full" />
      </Section>
    </Layout>
  );
}
