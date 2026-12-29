import { useMemo, useState, type ReactNode } from "react";
import { hashKey, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { useExplorerState, useFacetScope } from "@/components/explorer-state";
import { InstallRange } from "@/components/install-range";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/cubby-ui/input-group";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { Switch } from "@/components/ui/cubby-ui/switch/switch";
import { Spinner } from "@/components/ui/spinner";
import {
  deriveInputLoading,
  isRefinement,
  useDebouncedQueryValue,
} from "@/hooks/use-debounced-query-value";
import type { AuditFilterValue } from "@/lib/search-params";
import { listFacetCounts, type FacetScope } from "@/lib/search/typesense";
import { cn, formatInstalls } from "@/lib/utils";
import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  type CategoryKey,
} from "@shared/categories";

/**
 * What each search filter offers. A panel over the results shows one of these, and the
 * sheet on a phone shows them all, one after another (src/components/search-filters.tsx).
 * A choice takes effect at once, and what's chosen is ink, here and on the filter.
 */
export type Surface = "panel" | "sheet";

/** One thing to pick. A real checkbox or radio under the paint. */
function Choice({
  type,
  name,
  isOn,
  onPick,
  hint,
  count,
  isPill = false,
  isAny = false,
  children,
}: {
  type: "checkbox" | "radio";
  name: string;
  isOn: boolean;
  onPick: () => void;
  hint?: string;
  /** How many skills it would leave. None can't be picked. */
  count?: number;
  isPill?: boolean;
  /** The choice that leaves nothing out. Ink means a filter is on, so this isn't ink. */
  isAny?: boolean;
  children: ReactNode;
}) {
  const isEmpty = count === 0 && !isOn;
  const isInk = isOn && !isAny;
  return (
    <label
      className={cn(
        "relative flex min-w-0 items-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-ring",
        isPill
          ? "h-10 justify-center gap-2 rounded-full px-4 has-focus-visible:outline-offset-2"
          : "min-h-9 justify-between gap-3 rounded-xl px-3 py-1.5 has-focus-visible:-outline-offset-2 pointer-coarse:min-h-11",
        isEmpty ? "opacity-45" : "cursor-pointer",
        isInk
          ? "bg-primary text-primary-foreground"
          : isOn
            ? "bg-foreground/12"
            : isPill
              ? "bg-foreground/5"
              : !isEmpty && "hover:bg-muted",
      )}
    >
      <input
        type={type}
        name={name}
        checked={isOn}
        disabled={isEmpty}
        onChange={onPick}
        className="pointer-events-none absolute size-px opacity-0"
      />
      <span className="min-w-0">
        <span className="block truncate">{children}</span>
        {hint && (
          <span
            className={cn(
              "block pb-0.5 font-normal",
              isInk ? "text-primary-foreground/75" : "text-muted-foreground",
            )}
          >
            {hint}
          </span>
        )}
      </span>
      {count !== undefined && (
        <span
          className={cn(
            "shrink-0 font-normal tabular-nums",
            isInk ? "text-primary-foreground/75" : "text-muted-foreground",
          )}
        >
          {formatInstalls(count)}
          <span className="sr-only"> skills</span>
        </span>
      )}
    </label>
  );
}

/** On or off, with what it leaves out. */
export function SwitchChoice({
  label,
  hint,
  isOn,
  onChange,
}: {
  label: string;
  hint?: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl px-3 py-2 text-sm">
      <span>
        <span className="block font-medium">{label}</span>
        {hint && <span className="block text-muted-foreground">{hint}</span>}
      </span>
      <Switch
        shape="squircle"
        motion="default"
        checked={isOn}
        onCheckedChange={onChange}
      />
    </label>
  );
}

const COUNTS_STALE_MS = 5 * 60_000;

const SKELETON_WIDTHS = ["w-28", "w-36", "w-24", "w-32"];
function ChoiceSkeletons({
  count,
  isPill,
}: {
  count: number;
  isPill: boolean;
}) {
  return Array.from({ length: count }, (_, i) =>
    isPill ? (
      <Skeleton key={i} className="h-10 w-32 rounded-full" />
    ) : (
      <div key={i} className="flex h-9 items-center px-3" aria-hidden="true">
        <Skeleton className={cn("h-3.5", SKELETON_WIDTHS[i % 4])} />
      </div>
    ),
  );
}

// ── Category ──────────────────────────────────────────────────────────────

/** How many the sheet shows before it's asked for the rest. */
const FIRST_CATEGORIES = 8;

/** Any of the categories, the ones with the most matches first. A panel has room for all
 *  of them, read down its columns. */
export function CategoryChoices({ surface }: { surface: Surface }) {
  const isPill = surface === "sheet";
  const { category, setParams } = useExplorerState();
  const [showsAll, setShowsAll] = useState(!isPill);
  const scope = useFacetScope("categories");
  const { data: counts, isPending } = useQuery({
    queryKey: ["typesense-category-counts", scope],
    queryFn: async ({ signal }) =>
      new Map(
        (await listFacetCounts("tags", { scope, signal })).map((c) => [
          c.value,
          c.count,
        ]),
      ),
    staleTime: COUNTS_STALE_MS,
    gcTime: COUNTS_STALE_MS,
  });
  // Without counts, if they don't load, they keep their own order.
  const ordered = useMemo(
    () =>
      counts
        ? CATEGORY_KEYS.toSorted(
            (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
          )
        : CATEGORY_KEYS,
    [counts],
  );
  const shown = showsAll
    ? ordered
    : ordered.filter(
        (key, i) => i < FIRST_CATEGORIES || category.includes(key),
      );

  const toggle = (key: CategoryKey) =>
    setParams({
      // In their own order, so the same choice is always the same address.
      category: CATEGORY_KEYS.filter((k) =>
        k === key ? !category.includes(k) : category.includes(k),
      ),
    });

  return (
    <div
      role="group"
      aria-label="Category"
      aria-busy={isPending}
      className={
        isPill
          ? "flex flex-wrap gap-2"
          : "grid grid-flow-col grid-cols-2 grid-rows-[repeat(14,auto)] gap-0.5 lg:grid-cols-3 lg:grid-rows-[repeat(10,auto)]"
      }
    >
      {isPending ? (
        <ChoiceSkeletons count={shown.length} isPill={isPill} />
      ) : (
        shown.map((key) => (
          <Choice
            key={key}
            type="checkbox"
            name="category"
            isPill={isPill}
            isOn={category.includes(key)}
            onPick={() => toggle(key)}
            count={counts && (counts.get(key) ?? 0)}
          >
            {CATEGORY_LABELS[key]}
          </Choice>
        ))
      )}
      {!showsAll && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setShowsAll(true)}
        >
          All {CATEGORY_KEYS.length}
        </Button>
      )}
    </div>
  );
}

// ── Publisher ─────────────────────────────────────────────────────────────

const ownersKey = (query: string, scope: FacetScope) =>
  ["typesense-owners", query, scope] as const;

/** Any of the publishers: the ones with the most matches, or the ones typed for. */
export function PublisherChoices({ surface }: { surface: Surface }) {
  const { publisher, setParams } = useExplorerState();
  const scope = useFacetScope("owners");
  const [text, setText] = useState("");
  const trimmed = text.trim();
  const query = useDebouncedQueryValue(text, (t) => ownersKey(t, scope));
  const owners = useQuery({
    queryKey: ownersKey(query, scope),
    queryFn: ({ signal }) =>
      listFacetCounts("owner", {
        scope,
        facetQuery: query || undefined,
        signal,
      }),
    // The old rows stay, dimmed, for the same search a letter on.
    placeholderData: (previous, previousQuery) =>
      previousQuery &&
      isRefinement(query, previousQuery.queryKey[1]) &&
      hashKey([previousQuery.queryKey[2]]) === hashKey([scope])
        ? previous
        : undefined,
    staleTime: COUNTS_STALE_MS,
    gcTime: COUNTS_STALE_MS,
  });
  const isLoading = deriveInputLoading(trimmed, query, owners);
  // "" with text in the box is a new search on its way.
  const isStarting = trimmed !== "" && query === "";

  // As it was on opening, so picking one doesn't move the rest.
  const [pinned] = useState(publisher);
  const found = owners.data ?? [];
  const rows = [
    // What's chosen can always be let go of, whatever it's called.
    ...(trimmed === ""
      ? pinned.filter((p) => !found.some((o) => o.value === p))
      : []
    ).map((value) => ({ value, count: undefined })),
    ...found.slice(0, surface === "sheet" ? 6 : 40),
  ];

  const toggle = (owner: string) =>
    setParams({
      publisher: publisher.includes(owner)
        ? publisher.filter((p) => p !== owner)
        : [...publisher, owner],
    });

  return (
    <div>
      <InputGroup>
        <InputGroupAddon>
          {isLoading ? (
            <Spinner size="xs" />
          ) : (
            <HugeiconsIcon icon={Search01Icon} strokeWidth={2.2} />
          )}
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Find a publisher"
          placeholder="Find a publisher"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </InputGroup>
      <div
        role="group"
        aria-label="Publisher"
        aria-busy={isLoading || owners.isPending}
        className={cn(
          "mt-2 grid content-start gap-0.5",
          // One height, so it doesn't jump with every letter.
          surface === "panel" && "h-76 overflow-y-auto overscroll-contain",
          owners.isPlaceholderData && "opacity-55",
        )}
      >
        {isStarting || owners.isPending ? (
          <ChoiceSkeletons count={surface === "sheet" ? 6 : 8} isPill={false} />
        ) : rows.length > 0 ? (
          rows.map(({ value, count }) => (
            <Choice
              key={value}
              type="checkbox"
              name="publisher"
              isOn={publisher.includes(value)}
              onPick={() => toggle(value)}
              count={count}
            >
              {value}
            </Choice>
          ))
        ) : (
          <p className="px-3 py-2 text-sm wrap-anywhere text-muted-foreground">
            {owners.isError
              ? "The publishers didn’t load. Try again in a moment."
              : trimmed
                ? `No publisher called “${trimmed}” in these results.`
                : "No publishers in these results."}
          </p>
        )}
      </div>
    </div>
  );
}

// ── Security ──────────────────────────────────────────────────────────────

export const AUDIT_LABELS: Record<AuditFilterValue, string> = {
  pass: "No issues found",
  nofail: "None failed",
};

export function SecurityChoices() {
  const { audit, hideGitHubOnly, setParams } = useExplorerState();
  const choices = [
    [null, "Any", "Audited or not"],
    ["pass", AUDIT_LABELS.pass, "Audited, and every auditor was happy"],
    [
      "nofail",
      AUDIT_LABELS.nofail,
      "Leaves out what an auditor failed, but not warnings",
    ],
  ] as const;
  return (
    <>
      <div role="radiogroup" aria-label="Security" className="grid gap-0.5">
        {choices.map(([value, label, hint]) => (
          <Choice
            key={label}
            type="radio"
            name="audit"
            isAny={value === null}
            isOn={audit === value}
            onPick={() => setParams({ audit: value })}
            hint={hint}
          >
            {label}
          </Choice>
        ))}
      </div>
      <div className="mt-2 border-t border-border pt-2">
        <SwitchChoice
          label="Hide GitHub-only skills"
          hint="They aren’t on skills.sh, so nobody audits them"
          isOn={hideGitHubOnly}
          onChange={(v) => setParams({ hideGitHubOnly: v })}
        />
      </div>
    </>
  );
}

// ── Installs ──────────────────────────────────────────────────────────────
// The slider is in install-range.tsx.

export function InstallChoices() {
  const { broken, setParams } = useExplorerState();
  return (
    <>
      <InstallRange />
      <div className="mt-3 border-t border-border pt-2 in-data-[slot=drawer-body]:-mx-3">
        <SwitchChoice
          label="Hide skills that may not install"
          hint="We couldn’t load their file"
          isOn={broken}
          onChange={(v) => setParams({ broken: v })}
        />
      </div>
    </>
  );
}
