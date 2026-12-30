import { useRef, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  Cancel01Icon,
  CheckmarkBadge02Icon,
  FilterHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { useExplorerState } from "@/components/explorer-state";
import {
  CategoryChoices,
  InstallChoices,
  PublisherChoices,
  SecurityChoices,
  SwitchChoice,
  verdictsInWords,
} from "@/components/filter-choices";
import { installRangeLabel } from "@/lib/install-steps";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  Drawer,
  DrawerBody,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHandle,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/cubby-ui/drawer/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/cubby-ui/popover";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import type { CatalogSortValue } from "@/lib/search-params";
import { cn, plural } from "@/lib/utils";
import { CATEGORY_LABELS } from "@shared/categories";

/**
 * The filters over the search results: a row of them, each opening a panel of its
 * choices, or one sheet with all the choices on a phone. One that's on is ink, says what
 * was chosen, and has its own way off.
 */
export function SearchFilters({
  found,
}: {
  /** How many skills there are now, for the sheet's button. */
  found: number | null;
}) {
  const { filterCount, clearFilters } = useExplorerState();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 max-md:hidden">
        <Filters />
        {filterCount > 1 && (
          <Button variant="ghost" onClick={clearFilters}>
            Clear all
          </Button>
        )}
      </div>
      <Drawer>
        <DrawerTrigger
          render={
            <Button
              variant="field"
              className="w-full md:hidden"
              leadingIcon={
                <HugeiconsIcon icon={FilterHorizontalIcon} strokeWidth={2} />
              }
            />
          }
        >
          {filterCount > 0 ? plural(filterCount, "filter") : "Sort and filter"}
        </DrawerTrigger>
        <DrawerContent>
          <DrawerHandle />
          <DrawerHeader className="flex-row items-center justify-between">
            <DrawerTitle>Sort and filter</DrawerTitle>
            {filterCount > 0 && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                Clear all
              </Button>
            )}
          </DrawerHeader>
          <DrawerBody>
            <SheetChoices />
          </DrawerBody>
          <DrawerFooter>
            <DrawerClose
              render={<Button className="h-12 w-full rounded-2xl" />}
            >
              {found === null
                ? "Show the skills"
                : `Show ${found.toLocaleString("en-US")} ${found === 1 ? "skill" : "skills"}`}
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function Filters() {
  const {
    category,
    publisher,
    audit,
    minInstalls,
    maxInstalls,
    broken,
    official,
    setParams,
  } = useExplorerState();
  return (
    <>
      <Filter
        name="Category"
        chosen={category.map((key) => CATEGORY_LABELS[key])}
        onRemove={() => setParams({ category: [] })}
        className="w-[34rem] lg:w-[52rem]"
      >
        <CategoryChoices surface="panel" />
      </Filter>
      <Filter
        name="Publisher"
        chosen={publisher}
        onRemove={() => setParams({ publisher: [] })}
        className="w-80"
      >
        <PublisherChoices surface="panel" />
      </Filter>
      <Filter
        name="Security"
        chosen={verdictsInWords(audit)}
        onRemove={() => setParams({ audit: [] })}
        className="w-72"
      >
        <SecurityChoices />
      </Filter>
      <Filter
        name="Installs"
        chosen={[
          ...(minInstalls === null && maxInstalls === null
            ? []
            : [installRangeLabel(minInstalls, maxInstalls)]),
          ...(broken ? ["Installable"] : []),
        ]}
        onRemove={() =>
          setParams({ minInstalls: null, maxInstalls: null, broken: false })
        }
        className="w-96"
      >
        <InstallChoices />
      </Filter>
      <button
        type="button"
        aria-pressed={official}
        onClick={() => setParams({ official: !official })}
        className={cn(
          PILL,
          official ? `${ON} pr-3` : `${OFF} pr-4`,
          "gap-1.5 pl-3",
        )}
      >
        <HugeiconsIcon
          icon={CheckmarkBadge02Icon}
          strokeWidth={2.2}
          className="size-4"
        />
        Official
        {official && <Cross />}
      </button>
    </>
  );
}

const PILL =
  "flex h-9 cursor-pointer items-center rounded-full text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const ON = "bg-primary text-primary-foreground";
const OFF = "bg-foreground/5 hover:bg-foreground/9";

const Cross = () => (
  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2.4} className="size-3.5" />
);

function Filter({
  name,
  chosen,
  onRemove,
  className,
  children,
}: {
  name: string;
  /** What it's set to, in words. Nothing is off. */
  chosen: string[];
  onRemove: () => void;
  /** Its panel's width. */
  className: string;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const isOn = chosen.length > 0;
  return (
    <div className="relative">
      <Popover>
        <PopoverTrigger
          ref={trigger}
          aria-label={isOn ? `${name}: ${chosen.join(", ")}` : name}
          className={cn(
            PILL,
            "max-w-72 pl-4",
            isOn ? `${ON} pr-9` : `${OFF} pr-3 data-popup-open:bg-foreground/9`,
          )}
        >
          <span className="truncate">{isOn ? chosen[0] : name}</span>
          {chosen.length > 1 && (
            <span className="ml-1.5 text-primary-foreground/75 tabular-nums">
              +{chosen.length - 1}
            </span>
          )}
          {!isOn && (
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              strokeWidth={2.2}
              className="ml-1.5 size-4 text-muted-foreground"
            />
          )}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={name}
          // The slab's corner by its value: `cn` doesn't know `rounded-slab`, so the
          // popover's own would stay and win. A choice is 8px in and 8px less round.
          className={cn(
            "rounded-(--radius-slab) bg-surface-3 shadow-lift",
            className,
          )}
          viewportClassName="p-2"
        >
          {children}
        </PopoverContent>
      </Popover>
      {isOn && (
        <button
          type="button"
          aria-label={`Remove the ${name.toLowerCase()} filter`}
          onClick={() => {
            onRemove();
            // This button goes with it.
            trigger.current?.focus({ preventScroll: true });
          }}
          className="absolute inset-y-1 right-1 grid w-7 cursor-pointer place-items-center rounded-full text-primary-foreground hover:bg-primary-foreground/20 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-foreground"
        >
          <Cross />
        </button>
      )}
    </div>
  );
}

/** Without a search everything matches equally well, so there's nothing to choose. */
function SortChoice({ className }: { className?: string }) {
  const { effectiveSort, hasQuery, changeSort } = useExplorerState();
  if (!hasQuery) return null;
  return (
    <ToggleGroup
      aria-label="Sort by"
      size="sm"
      className={className}
      value={[effectiveSort]}
      onValueChange={(next: string[]) => {
        if (next[0]) changeSort(next[0] as CatalogSortValue);
      }}
    >
      <ToggleGroupItem value="installs">Most installed</ToggleGroupItem>
      <ToggleGroupItem value="relevance">Best match</ToggleGroupItem>
    </ToggleGroup>
  );
}

/** How a search looks and in what order, on the line with the number of results. These
 *  leave nothing out, so they aren't among the filters. */
export function SearchOptions() {
  const { hasQuery, searchDescriptions, setParams } = useExplorerState();
  if (!hasQuery) return null;
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2 max-md:hidden">
      <SwitchChoice
        label="Search descriptions too"
        isOn={searchDescriptions}
        onChange={(v) => setParams({ searchDescriptions: v })}
      />
      <SortChoice />
    </div>
  );
}

/** Everything at once, with nothing to open. */
function SheetChoices() {
  const { hasQuery, official, searchDescriptions, setParams } =
    useExplorerState();
  return (
    <div className="grid gap-7">
      {hasQuery && (
        <SheetSection title="Sort by">
          <SortChoice className="w-full *:flex-1" />
          <div className="-mx-3 mt-2">
            <SwitchChoice
              label="Search descriptions too"
              hint="Not only names and publishers"
              isOn={searchDescriptions}
              onChange={(v) => setParams({ searchDescriptions: v })}
            />
          </div>
        </SheetSection>
      )}
      <SheetSection title="Official">
        <div className="-mx-3">
          <SwitchChoice
            label="Only official skills"
            hint="From the companies that make the tools"
            isOn={official}
            onChange={(v) => setParams({ official: v })}
          />
        </div>
      </SheetSection>
      <SheetSection title="Category">
        <CategoryChoices surface="sheet" />
      </SheetSection>
      <SheetSection title="Publisher">
        <PublisherChoices surface="sheet" />
      </SheetSection>
      <SheetSection title="Security">
        <div className="-mx-3">
          <SecurityChoices />
        </div>
      </SheetSection>
      <SheetSection title="Installs">
        <InstallChoices />
      </SheetSection>
    </div>
  );
}

function SheetSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-2.5 font-semibold">{title}</h3>
      {children}
    </section>
  );
}
