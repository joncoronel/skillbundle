import { useEffect, useMemo, useRef, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import type { SkillVersion } from "@/lib/catalog-types";
import {
  versionDiffQueryOptions,
  type DiffPair,
} from "@/components/skill-history-diff-query";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { cn, formatDate } from "@/lib/utils";

export type AskedChange = { versionId: string };

/** How many are listed at first, and how many more each time. */
const FIRST = 5;
const MORE = 10;

/** The diff viewer is about 420 KB, so it loads when someone asks what changed. */
export const diffViewerQuery = queryOptions({
  queryKey: ["diff-viewer"],
  queryFn: () => import("@/components/skill-history-diff"),
  staleTime: Infinity,
  gcTime: Infinity,
});

/**
 * Every edit to a skill's file we've seen, newest first, each saying how much it changed.
 * One opens in place to show what. The newest is open from the start, so it's plain what
 * the list is for.
 */
export function FileHistory({
  versions,
  asked,
}: {
  versions: SkillVersion[];
  /** One to open and go to. A new object each time, so the same one can be asked for
   *  again. */
  asked: AskedChange | null;
}) {
  const [count, setCount] = useState(FIRST);
  // Only the one asked for, or the newest would load above it and push it away.
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set([asked?.versionId ?? versions[0].versionId]),
  );
  const [answered, setAnswered] = useState<AskedChange | null>(null);
  if (asked && asked !== answered) {
    setAnswered(asked);
    setOpen((now) => new Set(now).add(asked.versionId));
    const at = versions.findIndex((v) => v.versionId === asked.versionId);
    if (at >= count) setCount(at + 1);
  }
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!asked) return;
    const row = list.current?.querySelector<HTMLElement>(
      `[data-version="${asked.versionId}"]`,
    );
    row?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    row?.querySelector("button")?.focus({ preventScroll: true });
  }, [asked]);
  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const left = versions.length - count;
  return (
    <>
      <ul ref={list} className="-mx-3">
        {versions.slice(0, count).map((version, i) => (
          <Edit
            key={version.versionId}
            version={version}
            // Always older to newer, or added lines would show as removed ones.
            pair={
              version.isBaseline || i === versions.length - 1
                ? null
                : { from: versions[i + 1], to: version }
            }
            isOpen={open.has(version.versionId)}
            onToggle={() => toggle(version.versionId)}
          />
        ))}
      </ul>
      {left > 0 && (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => setCount(count + MORE)}
        >
          Show {Math.min(left, MORE)} more
        </Button>
      )}
    </>
  );
}

function Edit({
  version,
  pair,
  isOpen,
  onToggle,
}: {
  version: SkillVersion;
  /** Null for the first copy, which has nothing before it. */
  pair: DiffPair | null;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { data: viewer, isError } = useQuery(diffViewerQuery);
  // Kept once opened, so closing has something to close over.
  const [wasOpened, setWasOpened] = useState(isOpen);
  if (isOpen && !wasOpened) setWasOpened(true);
  const panelId = `edit-${version.versionId}`;
  const {
    frontmatterVersion: number,
    previousFrontmatterVersion: previous,
    descriptionChanged,
  } = version;
  const about = !pair
    ? "First time we saw it"
    : [
        number && number !== previous && `Version ${number}`,
        descriptionChanged &&
          (number && number !== previous
            ? "new description"
            : "New description"),
      ]
        .filter(Boolean)
        .join(", ");
  const line = (
    <>
      <span className="w-26 shrink-0 font-semibold tabular-nums">
        {formatDate(version.changedAt)}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground max-sm:order-last max-sm:basis-full">
        {about}
      </span>
    </>
  );
  const row =
    "flex w-full flex-wrap items-center gap-x-4 gap-y-0.5 rounded-2xl px-3 py-2.5 text-left text-sm sm:flex-nowrap";
  if (!pair) return <li className={row}>{line}</li>;
  return (
    <li
      data-version={version.versionId}
      className={cn(
        "scroll-mt-28 rounded-2xl",
        isOpen ? "bg-muted" : "hover:bg-muted/70",
      )}
    >
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          row,
          "cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        )}
      >
        {line}
        <span className="ml-auto text-muted-foreground tabular-nums">
          {viewer && <Size pair={pair} inWords={viewer.changeInWords} />}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          strokeWidth={2.2}
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-[rotate] duration-200 ease-out-cubic motion-reduce:transition-none",
            isOpen && "rotate-180",
          )}
        />
      </button>
      <div
        id={panelId}
        className={cn(
          "grid transition-[grid-template-rows,visibility,opacity] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none",
          isOpen
            ? "visible grid-rows-[1fr] opacity-100"
            : "invisible grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 min-w-0 overflow-hidden">
          <div className="px-2 pb-2">
            {isError ? (
              <p className="px-1 pb-2 text-sm">
                The comparison didn’t load. Reload the page to try again.
              </p>
            ) : !viewer ? (
              <Skeleton className="h-60 w-full" />
            ) : (
              wasOpened && <viewer.VersionDiff from={pair.from} to={pair.to} />
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

/** How much an edit changed. */
function Size({
  pair,
  inWords,
}: {
  pair: DiffPair;
  inWords: (before: string, after: string) => string;
}) {
  const { data } = useQuery(versionDiffQueryOptions(pair));
  const size = useMemo(
    () => data && inWords(data.before, data.after),
    [data, inWords],
  );
  return (
    size && (
      <span className="transition-opacity duration-200 starting:opacity-0">
        {size}
      </span>
    )
  );
}
