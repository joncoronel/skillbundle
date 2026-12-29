import { HugeiconsIcon } from "@hugeicons/react";
import { FilterHorizontalIcon } from "@hugeicons/core-free-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/cubby-ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/cubby-ui/dropdown-menu";
import { Button } from "@/components/ui/cubby-ui/button";
import { Switch } from "@/components/ui/cubby-ui/switch/switch";
import { Toggle } from "@/components/ui/cubby-ui/toggle";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHandle,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/cubby-ui/drawer/drawer";
import { LabeledSection } from "@/components/labeled-section";
import { ItemCount } from "@/components/item-count";
import { PublisherSelect } from "@/components/publisher-select";
import { CategorySelect } from "@/components/category-select";
import {
  useCatalogFacets,
  useExplorerState,
} from "@/components/explorer-state";
import { formatInstalls, cn } from "@/lib/utils";
import type { FacetCount } from "@/lib/search/typesense";
import type { AuditFilterValue, CatalogSortValue } from "@/lib/search-params";

const SORT_LABELS: Record<CatalogSortValue, string> = {
  relevance: "Relevance",
  installs: "Most installed",
};

// Sentinel for "no narrowing" select/radio items — Base UI needs a non-null
// value, so the broad default gets an explicit one.
const ANY = "any";

const MIN_INSTALL_PRESETS = [100, 1_000, 10_000] as const;

// `stretch` lays the thumb out again every frame, which stuttered in the drawer.
const FILTER_SWITCH = {
  shape: "squircle",
  menuMotion: "stretch",
  sheetMotion: "default",
} as const;

// Single source for a preset's label and for parsing the select value back to
// the param, so the standalone select and the "More" radio group can't drift.
const minInstallLabel = (n: number) => `${formatInstalls(n)}+ installs`;
const parseMinInstalls = (v: string): number | null =>
  v === ANY ? null : Number(v);

const AUDIT_ITEMS = {
  [ANY]: "Any audit",
  pass: "No issues found",
  nofail: "Hide failed audits",
};
const MIN_INSTALL_ITEMS = {
  [ANY]: "Any installs",
  ...Object.fromEntries(
    MIN_INSTALL_PRESETS.map((n) => [String(n), minInstallLabel(n)]),
  ),
};

// In the drawer, selects must not lock the scroll again (the drawer already has) and
// their popups sit above it.
export type ControlSurface = "bar" | "sheet";
const surfaceProps = (surface: ControlSurface) =>
  ({
    inSheet: surface === "sheet",
    selectAlign: surface !== "sheet",
    selectModal: surface === "sheet" ? false : undefined,
    popupLevel: surface === "sheet" ? 7 : 5,
    triggerVariant: "default" as const,
  }) as const;

/** How many filters are on. Leave the element out at zero: Button makes room for any
 *  icon it's given, even an empty one. */
export function FilterCountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="flex size-4.5 items-center justify-center rounded-full bg-primary text-(length:--text-micro) font-medium text-primary-foreground tabular-nums">
      {count}
    </span>
  );
}

/** Relevance is only offered with a query: without one, everything ties. */
export function SortSelect({
  surface = "bar",
  className,
}: {
  surface?: ControlSurface;
  className?: string;
}) {
  const { effectiveSort, hasQuery, changeSort } = useExplorerState();
  const { inSheet, triggerVariant } = surfaceProps(surface);
  return (
    <Select
      value={effectiveSort}
      onValueChange={(v) => {
        if (v) changeSort(v as CatalogSortValue);
      }}
      items={SORT_LABELS}
      modal={inSheet ? false : undefined}
    >
      <SelectTrigger
        size="sm"
        variant={triggerVariant}
        aria-label="Sort catalog"
        className={className}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={!inSheet} level={inSheet ? 7 : 5}>
        <SelectItem value="relevance" disabled={!hasQuery}>
          Relevance
        </SelectItem>
        <SelectItem value="installs">Most installed</SelectItem>
      </SelectContent>
    </Select>
  );
}

function facetCount(
  facets: Record<string, FacetCount[]> | undefined,
  field: string,
  value: string,
): number | undefined {
  const counts = facets?.[field];
  if (!counts) return undefined;
  return counts.find((c) => c.value === value)?.count;
}

function AuditSelect({
  surface,
  className,
}: {
  surface: ControlSurface;
  className?: string;
}) {
  const { audit, setParams } = useExplorerState();
  const facets = useCatalogFacets();
  const { inSheet, selectAlign, selectModal, popupLevel, triggerVariant } =
    surfaceProps(surface);
  const passCount = facetCount(facets, "worstAuditStatus", "pass");
  return (
    <Select
      value={audit ?? ANY}
      onValueChange={(v) => {
        if (v) setParams({ audit: v === ANY ? null : (v as AuditFilterValue) });
      }}
      items={AUDIT_ITEMS}
      modal={selectModal}
    >
      <SelectTrigger
        size="sm"
        variant={triggerVariant}
        aria-label="Filter by security audit"
        className={cn(
          // The ghost variant rests muted; keep full foreground once a
          // narrowing value is set (state lives in the value text).
          !inSheet && audit && "text-foreground",
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={selectAlign} level={popupLevel}>
        {/* Labels come from AUDIT_ITEMS (single source, shared with the trigger
            display) — only the "pass" item adds a facet count. */}
        <SelectItem value={ANY}>{AUDIT_ITEMS[ANY]}</SelectItem>
        <SelectItem value="pass">
          {AUDIT_ITEMS.pass}
          <ItemCount count={passCount} />
        </SelectItem>
        <SelectItem value="nofail">{AUDIT_ITEMS.nofail}</SelectItem>
      </SelectContent>
    </Select>
  );
}

function MinInstallsSelect({
  surface,
  className,
}: {
  surface: ControlSurface;
  className?: string;
}) {
  const { minInstalls, setParams } = useExplorerState();
  const { selectAlign, selectModal, popupLevel, triggerVariant } =
    surfaceProps(surface);
  return (
    <Select
      value={minInstalls !== null ? String(minInstalls) : ANY}
      onValueChange={(v) => {
        if (v) setParams({ minInstalls: parseMinInstalls(v) });
      }}
      items={MIN_INSTALL_ITEMS}
      modal={selectModal}
    >
      <SelectTrigger
        size="sm"
        variant={triggerVariant}
        aria-label="Filter by minimum installs"
        className={className}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={selectAlign} level={popupLevel}>
        <SelectItem value={ANY}>Any installs</SelectItem>
        {MIN_INSTALL_PRESETS.map((n) => (
          <SelectItem key={n} value={String(n)}>
            {minInstallLabel(n)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The filters over the results. On a phone they are one button, which opens the same
 * ones in a drawer.
 */
export function FilterBar() {
  const {
    category,
    publisher,
    official,
    setParams,
    minInstalls,
    broken,
    hideGitHubOnly,
    searchDescriptions,
    filterCount,
    clearSheetFilters,
  } = useExplorerState();
  const moreCount = filterCount.more + (searchDescriptions ? 1 : 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 max-md:hidden">
        <CategorySelect
          value={category}
          onChange={(v) => setParams({ category: v })}
          surface="bar"
        />
        <PublisherSelect
          value={publisher}
          onChange={(v) => setParams({ publisher: v })}
          surface="bar"
        />
        <AuditSelect surface="bar" />
        <Toggle
          size="sm"
          variant="soft"
          pressed={official}
          onPressedChange={(v) => setParams({ official: v })}
        >
          Official
        </Toggle>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="field"
                size="sm"
                aria-label="More filters"
                leadingIcon={
                  <HugeiconsIcon
                    icon={FilterHorizontalIcon}
                    strokeWidth={2}
                    className="size-4"
                  />
                }
                trailingIcon={
                  moreCount > 0 ? <FilterCountBadge count={moreCount} /> : null
                }
              />
            }
          >
            More
          </DropdownMenuTrigger>
          {/* Lined up on the left, the edge that stays put when the count appears. */}
          <DropdownMenuContent side="bottom" align="start" className="min-w-60">
            <DropdownMenuLabel>Minimum installs</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={minInstalls !== null ? String(minInstalls) : ANY}
              onValueChange={(v) =>
                setParams({ minInstalls: parseMinInstalls(v) })
              }
            >
              <DropdownMenuRadioItem value={ANY} closeOnClick={false}>
                Any
              </DropdownMenuRadioItem>
              {MIN_INSTALL_PRESETS.map((n) => (
                <DropdownMenuRadioItem
                  key={n}
                  value={String(n)}
                  closeOnClick={false}
                >
                  {minInstallLabel(n)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            {(
              [
                [
                  "Search descriptions too",
                  searchDescriptions,
                  "searchDescriptions",
                ],
                ["Hide skills that may not install", broken, "broken"],
                ["Hide GitHub-only skills", hideGitHubOnly, "hideGitHubOnly"],
              ] as const
            ).map(([label, checked, param]) => (
              <DropdownMenuCheckboxItem
                key={param}
                indicator="switch"
                switchShape={FILTER_SWITCH.shape}
                switchMotion={FILTER_SWITCH.menuMotion}
                checked={checked}
                onCheckedChange={(v) => setParams({ [param]: !!v })}
                closeOnClick={false}
              >
                {label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {filterCount.sheet > 0 && (
          <Button variant="ghost" size="sm" onClick={clearSheetFilters}>
            Clear
          </Button>
        )}
        <SortSelect className="ml-auto" />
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
              trailingIcon={
                filterCount.sheet > 0 ? (
                  <FilterCountBadge count={filterCount.sheet} />
                ) : null
              }
            />
          }
        >
          Sort and filter
        </DrawerTrigger>
        <DrawerContent>
          <DrawerHandle />
          <DrawerHeader className="flex-row items-center justify-between">
            <DrawerTitle>Sort and filter</DrawerTitle>
            {filterCount.sheet > 0 && (
              <Button variant="ghost" size="sm" onClick={clearSheetFilters}>
                Clear
              </Button>
            )}
          </DrawerHeader>
          <DrawerBody>
            <CatalogControlsSheet />
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </>
  );
}

/** The drawer's filters, one under the other. Its Clear leaves the sort alone: that
 *  reorders and hides nothing. */
function CatalogControlsSheet() {
  const {
    category,
    publisher,
    official,
    searchDescriptions,
    broken,
    hideGitHubOnly,
    setParams,
  } = useExplorerState();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4">
        <Field label="Sort by">
          <SortSelect surface="sheet" className="w-full" />
        </Field>
        <SwitchRow
          label="Search descriptions"
          hint="Also match description text"
          checked={searchDescriptions}
          onCheckedChange={(v) => setParams({ searchDescriptions: v })}
        />
      </div>

      <LabeledSection label="Filters">
        <div className="flex flex-col gap-4">
          <Field label="Category">
            <CategorySelect
              value={category}
              onChange={(v) => setParams({ category: v })}
              surface="sheet"
              className="w-full"
            />
          </Field>
          <Field label="Publisher">
            <PublisherSelect
              value={publisher}
              onChange={(v) => setParams({ publisher: v })}
              surface="sheet"
              className="w-full"
            />
          </Field>
          <Field label="Security">
            <AuditSelect surface="sheet" className="w-full" />
          </Field>
          <Field label="Minimum installs">
            <MinInstallsSelect surface="sheet" className="w-full" />
          </Field>

          <SwitchRow
            label="Official skills only"
            hint="Only skills from verified publishers"
            checked={official}
            onCheckedChange={(v) => setParams({ official: v })}
          />
          <SwitchRow
            label="Hide skills that may not install"
            hint="We couldn’t load their file"
            checked={broken}
            onCheckedChange={(v) => setParams({ broken: v })}
          />
          <SwitchRow
            label="Hide GitHub-only skills"
            hint="Only skills available through the skills.sh API"
            checked={hideGitHubOnly}
            onCheckedChange={(v) => setParams({ hideGitHubOnly: v })}
          />
        </div>
      </LabeledSection>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="flex flex-col">
        <span className="text-sm">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch
        shape={FILTER_SWITCH.shape}
        motion={FILTER_SWITCH.sheetMotion}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </label>
  );
}
