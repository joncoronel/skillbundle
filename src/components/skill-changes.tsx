import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon, ArrowRight02Icon } from "@hugeicons/core-free-icons";
import type { SkillVersion } from "@/lib/catalog-types";
import {
  versionDiffQueryOptions,
  type DiffPair,
} from "@/components/skill-history-diff-query";
import { Button } from "@/components/ui/cubby-ui/button";
import { TextMorph } from "@/components/ui/cubby-ui/text-morph/text-morph";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import { SKILL_VERSION_LIMIT } from "@/lib/skill-copies";
import { cn, formatDate, plural } from "@/lib/utils";

// The diff viewer is about 420 KB, so it loads the first time one is asked for.
type DiffView =
  (typeof import("@/components/skill-history-diff"))["VersionDiff"];
let diffView: Promise<DiffView> | null = null;
const loadDiffView = () =>
  (diffView ??= import("@/components/skill-history-diff").then(
    (m) => m.VersionDiff,
    (error: unknown) => {
      // Or the failure would be kept, and trying again couldn't work.
      diffView = null;
      throw error;
    },
  ));

type Against = "before" | "now";

/**
 * How a skill's file has changed: every version we've seen on one strip, oldest on the
 * left. Stepping along it changes the one diff underneath, so two edits can be told
 * apart by flicking between them. It opens on the newest.
 */
export function SkillChanges({ versions }: { versions: SkillVersion[] }) {
  // They come newest first.
  const steps = versions.toReversed();
  const last = steps.length - 1;
  const [at, setAt] = useState(last);
  const [against, setAgainst] = useState<Against>("before");
  /** The diff on screen. It stays until the next one is ready to take its place. */
  const [shown, setShown] = useState<{ pair: DiffPair; View: DiffView }>();
  const [status, setStatus] = useState<
    "closed" | "loading" | "open" | "failed"
  >("closed");
  const queryClient = useQueryClient();
  /** Only the latest request may put its diff up. */
  const request = useRef(0);
  const strip = useRef<HTMLOListElement>(null);

  // The newest is at the right end, which may be off screen on a phone.
  useEffect(() => {
    strip.current?.scrollTo({ left: strip.current.scrollWidth });
  }, []);

  if (steps.length < 2)
    return (
      <p className="text-sm text-muted-foreground">
        {steps.length === 0
          ? "We haven’t recorded this skill’s file yet."
          : `Nothing has changed since we first saw it on ${formatDate(steps[0].changedAt)}.`}
      </p>
    );

  const version = steps[at];
  const isNewest = at === last;
  const isFirst = at === 0;

  function pairFor(index: number, mode: Against): DiffPair | null {
    // Always older to newer, or added lines would show as removed ones.
    if (mode === "now")
      return index === last ? null : { from: steps[index], to: steps[last] };
    return index === 0 || steps[index].isBaseline
      ? null
      : { from: steps[index - 1], to: steps[index] };
  }

  async function show(index: number, mode: Against) {
    const pair = pairFor(index, mode);
    const mine = ++request.current;
    if (!pair) {
      setStatus("open");
      setShown(undefined);
      return;
    }
    setStatus("loading");
    try {
      const [View] = await Promise.all([
        loadDiffView(),
        queryClient.prefetchQuery(versionDiffQueryOptions(pair)),
      ]);
      if (mine !== request.current) return;
      setShown({ pair, View });
      setStatus("open");
    } catch {
      if (mine === request.current) setStatus("failed");
    }
  }

  function go(index: number, mode = index === last ? "before" : against) {
    setAt(index);
    setAgainst(mode);
    // Nothing is fetched until someone has asked for a diff.
    if (status !== "closed") void show(index, mode);
  }

  const label =
    isFirst || version.isBaseline
      ? "First seen"
      : version.frontmatterVersion &&
          version.frontmatterVersion !== version.previousFrontmatterVersion
        ? `Version ${version.frontmatterVersion}`
        : "Edited";
  const isCapped = versions.length >= SKILL_VERSION_LIMIT;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <p className="text-[1.625rem] leading-tight font-bold">
            <TextMorph value={formatDate(version.changedAt)} />
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            <TextMorph value={label} />
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Older version"
            disabled={isFirst}
            onClick={() => go(at - 1)}
          >
            <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={2.2} />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Newer version"
            disabled={isNewest}
            onClick={() => go(at + 1)}
          >
            <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2.2} />
          </Button>
        </div>
      </div>

      <ol
        ref={strip}
        className="-mx-2 mt-5 flex [scrollbar-width:none] overflow-x-auto px-2"
      >
        {steps.map((v, i) => (
          <li
            key={v.versionId}
            className={cn(
              "relative flex min-w-7 flex-1 justify-center first:justify-start last:justify-end",
              // The line, drawn as each step's own piece so it ends at both ends.
              "before:absolute before:inset-x-0 before:top-1/2 before:h-0.75 before:-translate-y-1/2 before:bg-foreground/12 first:before:left-3.5 last:before:right-3.5",
              i <= at && "before:bg-foreground/45",
            )}
          >
            <button
              type="button"
              aria-current={i === at ? "step" : undefined}
              aria-label={`${formatDate(v.changedAt)}${v.descriptionChanged ? ", description changed" : ""}`}
              onClick={() => go(i)}
              className="group/dot relative grid h-11 w-7 cursor-pointer place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span
                className={cn(
                  "rounded-full border-[3px] border-foreground transition-[width,height,background-color] duration-200 ease-[cubic-bezier(.34,1.4,.5,1)] motion-reduce:transition-none",
                  i === at
                    ? "size-6 bg-yolk"
                    : v.descriptionChanged
                      ? "size-4 bg-foreground group-hover/dot:size-5"
                      : "size-3.5 bg-card group-hover/dot:size-5",
                )}
              />
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-2 flex flex-wrap justify-between gap-x-6 text-xs text-muted-foreground">
        <span>
          {isCapped ? "The latest " : ""}
          {plural(steps.length - 1, "change")} since{" "}
          {formatDate(steps[0].changedAt)}
        </span>
        {steps.some((v) => v.descriptionChanged) && (
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full bg-foreground"
            />
            Description changed too
          </span>
        )}
      </p>

      {version.descriptionChanged && against === "before" && (
        <Described version={version} />
      )}

      <div className="mt-6">
        {status === "closed" ? (
          <Button variant="secondary" onClick={() => void show(at, against)}>
            Show what changed
          </Button>
        ) : (
          <>
            {!isNewest && (
              <ToggleGroup
                aria-label="Compare it with"
                size="sm"
                className="mb-4"
                value={[against]}
                onValueChange={(next: string[]) => {
                  if (next[0]) go(at, next[0] as Against);
                }}
              >
                <ToggleGroupItem value="before">
                  What this edit changed
                </ToggleGroupItem>
                <ToggleGroupItem value="now">
                  Everything since then
                </ToggleGroupItem>
              </ToggleGroup>
            )}
            {status === "failed" ? (
              <p role="alert" className="flex items-center gap-3 text-sm">
                The comparison didn’t load.
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void show(at, against)}
                >
                  Try again
                </Button>
              </p>
            ) : shown ? (
              <div
                aria-busy={status === "loading"}
                className={cn(
                  "transition-opacity duration-150",
                  status === "loading" && "opacity-55",
                )}
              >
                <shown.View from={shown.pair.from} to={shown.pair.to} />
              </div>
            ) : status === "loading" ? (
              <div className="h-40 rounded-2xl bg-muted" aria-busy="true" />
            ) : (
              <p className="text-sm text-muted-foreground">
                This is the oldest copy we have, so there is nothing before it
                to compare with.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The description before and after. It decides when an agent uses the skill, so it is
 *  worth more than one line of a diff. */
function Described({ version }: { version: SkillVersion }) {
  return (
    <dl className="mt-6 grid gap-x-8 gap-y-4 rounded-2xl bg-muted p-5 text-sm leading-relaxed md:grid-cols-2">
      <div>
        <dt className="mb-1 font-semibold">Description before</dt>
        <dd className="text-muted-foreground">
          {version.descriptionBefore || "None"}
        </dd>
      </div>
      <div>
        <dt className="mb-1 font-semibold">Description after</dt>
        <dd>{version.descriptionAfter || "None"}</dd>
      </div>
    </dl>
  );
}
