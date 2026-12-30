import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { isHistoryCut } from "@/lib/skill-copies";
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
            isCut={i === versions.length - 1 && isHistoryCut(versions)}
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
  isCut,
  isOpen,
  onToggle,
}: {
  version: SkillVersion;
  /** Null for the first copy, which has nothing before it. */
  pair: DiffPair | null;
  /** The last of the list, though there were others before it. */
  isCut: boolean;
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
    ? isCut
      ? "The oldest one we show"
      : "First time we saw it"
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
      {/* On a phone it and the arrow are the first line, and the rest is the second. */}
      <span className="w-26 shrink-0 font-semibold tabular-nums max-sm:flex-1 max-sm:basis-[calc(100%-2rem)]">
        {formatDate(version.changedAt)}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground max-sm:order-last max-sm:flex-initial empty:max-sm:hidden">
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
        "scroll-mt-36 rounded-2xl sm:scroll-mt-38",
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
        {/* Its line is kept on a phone, because the words come later. */}
        <span className="ml-auto text-muted-foreground tabular-nums max-sm:order-last max-sm:ml-0 max-sm:min-h-[1lh]">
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
        <div className="min-h-0 min-w-0 overflow-hidden px-2">
          {wasOpened && (
            <Comparison>
              {isError ? (
                <p className="px-1 py-4 text-sm">
                  The comparison didn’t load. Reload the page to try again.
                </p>
              ) : (
                viewer && <viewer.VersionDiff from={pair.from} to={pair.to} />
              )}
            </Comparison>
          )}
        </div>
      </div>
    </li>
  );
}

/** What the viewer is tall before it has drawn anything. */
const UNDRAWN = 40;

/**
 * Holds a comparison's place until it's on screen, then goes to its height once.
 *
 * It arrives in steps (the viewer, the two files, then the viewer drawing them a moment
 * after it mounts), and each used to have a height of its own, so the page jumped at
 * every one. Now only something drawn counts, and what's under it moves once.
 */
function Comparison({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setHeight(entry.borderBoxSize[0].blockSize),
    );
    observer.observe(content.current!);
    return () => observer.disconnect();
  }, []);
  const isDrawn = height > UNDRAWN;
  return (
    <div
      aria-busy={!isDrawn}
      className="relative h-80 overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none"
      style={isDrawn ? { height } : undefined}
    >
      <div
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0 bottom-2 space-y-3 rounded-xl bg-card p-4 transition-opacity duration-200 motion-reduce:transition-none",
          isDrawn && "opacity-0",
        )}
      >
        {["w-24", "w-2/5", "w-full", "w-4/5", "w-full", "w-3/5"].map(
          (width, i) => (
            <Skeleton key={i} className={cn("h-3.5", width)} />
          ),
        )}
      </div>
      <div
        ref={content}
        className={cn(
          "relative pb-2 transition-opacity duration-200 motion-reduce:transition-none",
          !isDrawn && "opacity-0",
        )}
      >
        {children}
      </div>
    </div>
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
