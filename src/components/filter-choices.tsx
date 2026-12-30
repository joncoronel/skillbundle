import { useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { hashKey, useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon } from "@hugeicons/core-free-icons";
import { AuditIcon } from "@/components/audit-status";
import { useExplorerState, useFacetScope } from "@/components/explorer-state";
import { InstallRange } from "@/components/install-range";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/cubby-ui/input-group";
import { ScrollArea } from "@/components/ui/cubby-ui/scroll-area/scroll-area";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { Switch } from "@/components/ui/cubby-ui/switch/switch";
import { Spinner } from "@/components/ui/spinner";
import {
  deriveInputLoading,
  isRefinement,
  useDebouncedQueryValue,
} from "@/hooks/use-debounced-query-value";
import {
  categoryCounts,
  publisherCounts,
  verdictCounts,
} from "@/hooks/use-filter-counts";
import { useAnimatedHeight } from "@/hooks/cubby-ui/use-animated-height";
import { VERDICTS, type Verdict } from "@/lib/search-params";
import { cn, formatInstalls, plural } from "@/lib/utils";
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

/** One thing to tick. A real checkbox under the paint. */
function Choice({
  name,
  isOn,
  onPick,
  icon,
  count,
  isPill = false,
  children,
}: {
  name: string;
  isOn: boolean;
  onPick: () => void;
  icon?: ReactNode;
  /** How many skills it would leave. None can't be picked. */
  count?: number;
  isPill?: boolean;
  children: ReactNode;
}) {
  const isEmpty = count === 0 && !isOn;
  return (
    <label
      className={cn(
        "relative flex min-w-0 items-center text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-ring",
        isPill
          ? "h-10 gap-2 rounded-full px-4 has-focus-visible:outline-offset-2"
          : "min-h-9 gap-3 rounded-md px-3 py-1.5 has-focus-visible:-outline-offset-2 pointer-coarse:min-h-11",
        isEmpty ? "opacity-45" : "cursor-pointer",
        isOn
          ? "bg-primary text-primary-foreground"
          : isPill
            ? "bg-foreground/5"
            : !isEmpty && "hover:bg-muted",
      )}
    >
      <input
        type="checkbox"
        name={name}
        checked={isOn}
        disabled={isEmpty}
        onChange={onPick}
        className="pointer-events-none absolute size-px opacity-0"
      />
      {icon}
      <span className="min-w-0 truncate">{children}</span>
      {count !== undefined && (
        <span
          className={cn(
            "shrink-0 font-normal tabular-nums",
            !isPill && "ml-auto",
            isOn ? "text-primary-foreground/75" : "text-muted-foreground",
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
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2 text-sm">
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
  const { data: counts, isPending } = useQuery(categoryCounts(scope));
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

  const group = useRef<HTMLDivElement>(null);
  /** The button goes, so the focus goes on to the first one it brought. */
  const showAll = () => {
    const first = ordered.findIndex((key) => !shown.includes(key));
    flushSync(() => setShowsAll(true));
    const inputs = group.current!.querySelectorAll("input");
    [...inputs]
      .slice(first)
      .find((input) => !input.disabled)
      ?.focus();
  };

  return (
    <div
      ref={group}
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
        <Button variant="ghost" className="rounded-full" onClick={showAll}>
          All {CATEGORY_KEYS.length}
        </Button>
      )}
    </div>
  );
}

// ── Publisher ─────────────────────────────────────────────────────────────

/** The list's most, `max-h-80`, is in the height itself, or shrinking from a longer list
 *  would start late. */
const fitList = (height: number, list: HTMLElement) => {
  list.style.height = `min(${height}px, 20rem)`;
};

/** Any of the publishers: the ones with the most matches, or the ones typed for. */
export function PublisherChoices({ surface }: { surface: Surface }) {
  const { publisher, setParams } = useExplorerState();
  const scope = useFacetScope("owners");
  const [text, setText] = useState("");
  const trimmed = text.trim();
  const query = useDebouncedQueryValue(
    text,
    (t) => publisherCounts(t, scope).queryKey,
  );
  const owners = useQuery({
    ...publisherCounts(query, scope),
    // The old rows stay, dimmed, for the same search a letter on.
    placeholderData: (previous, previousQuery) =>
      previousQuery &&
      isRefinement(query, previousQuery.queryKey[1]) &&
      hashKey([previousQuery.queryKey[2]]) === hashKey([scope])
        ? previous
        : undefined,
  });
  const isLoading = deriveInputLoading(trimmed, query, owners);
  const { outerRef, innerRef } = useAnimatedHeight(fitList);
  // "" with text in the box is a new search on its way.
  const isStarting = trimmed !== "" && query === "";

  // Everything chosen since it opened, so letting go of one doesn't move the rest.
  const [pinned, setPinned] = useState(publisher);
  if (publisher.some((p) => !pinned.includes(p)))
    setPinned([...new Set([...pinned, ...publisher])]);
  const found = owners.data ?? [];
  const listed = found.slice(0, surface === "sheet" ? 6 : 40);
  const rows = [
    // What's chosen can always be let go of, whatever it's called and however few it has.
    ...(trimmed === ""
      ? pinned.filter((p) => !listed.some((o) => o.value === p))
      : []
    ).map((value) => ({
      value,
      count: found.find((o) => o.value === value)?.count,
    })),
    ...listed,
  ];
  const isBlank = isStarting || owners.isPending;
  // As many placeholders as there were rows, so the list doesn't grow only to shrink again.
  const most = surface === "sheet" ? 6 : 8;
  const [placeholders, setPlaceholders] = useState(most);
  const lines = Math.min(most, Math.max(1, rows.length));
  if (!isBlank && placeholders !== lines) setPlaceholders(lines);

  const toggle = (owner: string) =>
    setParams({
      publisher: publisher.includes(owner)
        ? publisher.filter((p) => p !== owner)
        : [...publisher, owner],
    });

  const nothing = owners.isError
    ? "The publishers didn’t load. Try again in a moment."
    : trimmed
      ? `No publisher called “${trimmed}” in these results.`
      : "No publishers in these results.";
  const list = (
    <div
      role="group"
      aria-label="Publisher"
      aria-busy={isLoading || owners.isPending}
      className={cn(
        "grid content-start gap-0.5",
        owners.isPlaceholderData && "opacity-55",
      )}
    >
      {isBlank ? (
        <ChoiceSkeletons count={placeholders} isPill={false} />
      ) : rows.length > 0 ? (
        rows.map(({ value, count }) => (
          <Choice
            key={value}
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
          {nothing}
        </p>
      )}
    </div>
  );

  return (
    <div>
      {/* What the typing led to, for those who can't see the list change. */}
      <p role="status" className="sr-only">
        {trimmed === "" || isBlank || isLoading
          ? ""
          : rows.length > 0
            ? plural(rows.length, "publisher")
            : nothing}
      </p>
      <InputGroup className="[--input-group-radius:var(--radius-md)]">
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
      {surface === "panel" ? (
        // To the panel's very edge, so rows don't end above a blank strip. As tall as
        // what's in it, and it glides there, or it would jump with every letter.
        <ScrollArea
          ref={outerRef}
          fadeEdges="y"
          className="-mx-1.5 -mb-1.5 h-auto max-h-80 w-auto transition-[height] duration-200 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none"
        >
          <div ref={innerRef} className="p-1.5">
            {list}
          </div>
        </ScrollArea>
      ) : (
        <div className="mt-2">{list}</div>
      )}
    </div>
  );
}

// ── Security ──────────────────────────────────────────────────────────────

const VERDICT_LABELS: Record<Verdict, string> = {
  pass: "No issues found",
  warn: "Warning",
  fail: "Failed",
  unknown: "Not audited",
};

/** What the filter is set to, in words. With one left out, that's the point of it. */
export function verdictsInWords(verdicts: readonly Verdict[]): string[] {
  const leftOut = VERDICTS.filter((v) => !verdicts.includes(v));
  return leftOut.length === 1
    ? [`All but ${VERDICT_LABELS[leftOut[0]].toLowerCase()}`]
    : verdicts.map((v) => VERDICT_LABELS[v]);
}

/** Any of the verdicts, with the icons the skills themselves wear. */
export function SecurityChoices() {
  const { audit, setParams } = useExplorerState();
  const scope = useFacetScope("verdicts");
  const { data: counts } = useQuery(verdictCounts(scope));
  const pick = (verdicts: Verdict[]) =>
    // All of them leaves nothing out, which is the filter being off.
    setParams({ audit: verdicts.length === VERDICTS.length ? [] : verdicts });
  return (
    <div role="group" aria-label="Security" className="grid gap-0.5">
      {VERDICTS.map((verdict) => {
        const isOn = audit.includes(verdict);
        return (
          <Choice
            key={verdict}
            name="audit"
            isOn={isOn}
            onPick={() =>
              pick(
                VERDICTS.filter((v) =>
                  v === verdict ? !isOn : audit.includes(v),
                ),
              )
            }
            icon={
              <span aria-hidden="true" className="flex">
                <AuditIcon
                  status={verdict}
                  className={cn(isOn && "text-current opacity-100")}
                />
              </span>
            }
            count={counts && (counts.get(verdict) ?? 0)}
          >
            {VERDICT_LABELS[verdict]}
          </Choice>
        );
      })}
    </div>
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
