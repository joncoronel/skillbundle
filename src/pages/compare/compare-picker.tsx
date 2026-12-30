import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import { AuditIcon } from "@/components/audit-status";
import { COMPARE_COLORS } from "@/components/charts/compare-chart";
import {
  PlusTick,
  PLUS_TICK,
  skillKey,
  type SkillData,
} from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/cubby-ui/input-group";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/cubby-ui/sheet";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  skillPickerSearchOptions,
  useSkillPickerSearch,
} from "@/hooks/use-skill-picker-search";
import { homePopularQuery } from "@/lib/catalog-queries";
import { MAX_COMPARE_SKILLS, type SkillRef } from "@/lib/compare";
import { renderHighlight } from "@/lib/search/highlight";
import { cn, formatInstalls, plural } from "@/lib/utils";

type Pick = SkillRef & { name: string };

/** Picks what to compare: the picks on top, in the colours the chart gives them, then
 *  skills to choose from. It stays open, so several can be picked in a row. */
export function ComparePickerSheet({
  open,
  onOpenChange,
  picks,
  onAdd,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  picks: Pick[];
  onAdd: (skill: SkillRef) => void;
  onRemove: (source: string, skillId: string) => void;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const { effectiveQuery, isInputLoading } = useSkillPickerSearch(text);
  const picked = new Set(picks.map(skillKey));
  const isFull = picks.length >= MAX_COMPARE_SKILLS;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="sm:max-w-[34rem] sm:rounded-l-slab"
        // Not on touch, where it would bring the keyboard up over the list.
        initialFocus={() =>
          matchMedia("(pointer: fine)").matches ? input.current : close.current
        }
      >
        <SheetHeader className="gap-4 px-4 pb-3 sm:px-6">
          <SheetTitle className="text-title">Pick skills to compare</SheetTitle>
          <ul className="grid grid-cols-3 gap-2" aria-label="Picked">
            {Array.from({ length: MAX_COMPARE_SKILLS }, (_, i) => (
              <Slot
                key={picks[i] ? skillKey(picks[i]) : i}
                pick={picks[i]}
                index={i}
                onRemove={onRemove}
              />
            ))}
          </ul>
          <InputGroup>
            <InputGroupAddon>
              {isInputLoading ? (
                <Spinner size="xs" />
              ) : (
                <HugeiconsIcon icon={Search01Icon} strokeWidth={2.2} />
              )}
            </InputGroupAddon>
            <InputGroupInput
              ref={input}
              aria-label="Search skills or publishers"
              aria-busy={isInputLoading}
              placeholder="Search skills or publishers"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {text && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon"
                  aria-label="Clear search"
                  onClick={() => {
                    setText("");
                    input.current?.focus();
                  }}
                >
                  <HugeiconsIcon
                    icon={Cancel01Icon}
                    strokeWidth={2.2}
                    className="size-4"
                  />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <p role="status" className="px-2 text-sm text-muted-foreground">
            {isFull
              ? "That’s all three. Remove one to swap it."
              : text.trim()
                ? "Best matches"
                : "Popular skills"}
            <span className="sr-only">
              , {picks.length} of {MAX_COMPARE_SKILLS} picked
            </span>
          </p>
        </SheetHeader>
        <SheetBody className="px-2 sm:px-4">
          <Choices
            query={effectiveQuery}
            isStarting={text.trim() !== "" && effectiveQuery === ""}
          >
            {(skills) =>
              skills.map((skill) => {
                const isPicked = picked.has(skillKey(skill));
                return (
                  <Choice
                    key={skillKey(skill)}
                    skill={skill}
                    isPicked={isPicked}
                    disabled={isFull && !isPicked}
                    onToggle={() =>
                      isPicked
                        ? onRemove(skill.source, skill.skillId)
                        : onAdd(skill)
                    }
                  />
                );
              })
            }
          </Choices>
        </SheetBody>
        <SheetFooter className="px-4 sm:px-6">
          <SheetClose
            ref={close}
            render={
              <Button className="h-12 w-full rounded-2xl sm:not-pointer-coarse:h-12" />
            }
          >
            {picks.length < 2 ? "Done" : `Compare ${picks.length} skills`}
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** One of the three places. The bar is the skill's line on the chart. */
function Slot({
  pick,
  index,
  onRemove,
}: {
  pick: Pick | undefined;
  index: number;
  onRemove: (source: string, skillId: string) => void;
}) {
  if (!pick)
    return (
      <li className="grid h-19 place-items-center rounded-2xl border border-dashed border-foreground/20 text-sm text-muted-foreground">
        <span>
          <span className="sr-only">Empty: </span>Skill {index + 1}
        </span>
      </li>
    );
  return (
    <li className="relative flex h-19 flex-col justify-between rounded-2xl bg-muted p-3 transition-[opacity,scale] duration-200 ease-out motion-reduce:transition-none starting:scale-95 starting:opacity-0">
      <span
        aria-hidden="true"
        className="h-1.5 w-8 rounded-full"
        style={{ background: COMPARE_COLORS[index] }}
      />
      <span className="min-w-0">
        <span className="block truncate text-sm leading-tight font-semibold">
          {pick.name}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {pick.source}
        </span>
      </span>
      <button
        type="button"
        aria-label={`Remove ${pick.name} from ${pick.source}`}
        onClick={() => onRemove(pick.source, pick.skillId)}
        className="absolute top-0.5 right-0.5 grid size-9 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <HugeiconsIcon
          icon={Cancel01Icon}
          strokeWidth={2.4}
          className="size-3.5"
        />
      </button>
    </li>
  );
}

function Choice({
  skill,
  isPicked,
  disabled,
  onToggle,
}: {
  skill: SkillData;
  isPicked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="group/choice relative flex items-center gap-3 rounded-xl px-3 py-3 not-has-disabled:hover:bg-muted/70 sm:px-4">
      {/* Under the words, which stay readable on their own: the whole row is the button. */}
      <button
        type="button"
        aria-pressed={isPicked}
        aria-label={`Compare ${skill.name} from ${skill.source}`}
        disabled={disabled}
        onClick={onToggle}
        className="absolute inset-0 cursor-pointer rounded-xl outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-default"
      />
      <div className="pointer-events-none min-w-0 flex-1">
        <p className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <span className="truncate text-[1.0625rem] font-semibold sm:max-w-[70%] sm:shrink-0">
            {skill.nameHighlight
              ? renderHighlight(skill.nameHighlight)
              : skill.name}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {skill.source}
          </span>
        </p>
        {skill.description && (
          <p className="truncate text-sm text-muted-foreground max-sm:hidden">
            {skill.description}
          </p>
        )}
      </div>
      <AuditIcon
        status={skill.worstAuditStatus ?? "unknown"}
        className="pointer-events-none"
      />
      <span className="pointer-events-none min-w-12 text-right font-semibold tabular-nums">
        {formatInstalls(skill.installs)}
        <span className="sr-only"> installs</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          PLUS_TICK,
          "pointer-events-none group-active/choice:scale-92",
          isPicked && "bg-yolk text-yolk-foreground",
          disabled && "opacity-40",
        )}
      >
        <PlusTick isOn={isPicked} />
      </span>
    </li>
  );
}

/** The skills to choose from: what the search found, or the home page's popular list,
 *  which is already loaded when coming from there. */
function Choices({
  query,
  isStarting,
  children,
}: {
  query: string;
  /** A new search is typed and not asked for yet. */
  isStarting: boolean;
  children: (skills: readonly SkillData[]) => ReactNode;
}) {
  const popular = useQuery({ ...homePopularQuery(), enabled: !query });
  // The same query as useSkillPickerSearch in the sheet, so it runs once.
  const search = useQuery({
    ...skillPickerSearchOptions(query),
    enabled: query !== "",
  });
  const { isPending, isLoadingError, refetch } = query ? search : popular;
  const skills: readonly SkillData[] =
    (query ? search.data?.hits : popular.data?.page) ?? [];

  if (isStarting || isPending) return <ChoicesSkeleton />;
  if (isLoadingError)
    return (
      <Note>
        <p>
          {query
            ? "Search didn’t load."
            : "The popular skills didn’t load. You can still search."}
        </p>
        <Button variant="secondary" onClick={() => void refetch()}>
          Try again
        </Button>
      </Note>
    );
  if (skills.length === 0)
    return (
      <Note>
        <p className="wrap-anywhere">
          {query ? `No skill called “${query}”` : "No skills to show"}
        </p>
      </Note>
    );
  return (
    <ul aria-label={plural(skills.length, "skill")}>{children(skills)}</ul>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-12 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function ChoicesSkeleton() {
  return (
    <div aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-3 sm:px-4">
          <div className="h-12 min-w-0 flex-1 space-y-2.5 py-1">
            <Skeleton className={cn("h-4", ["w-40", "w-32", "w-48"][i % 3])} />
            <Skeleton className="h-3.5 w-full max-w-72" />
          </div>
          <Skeleton className="h-4 w-12" />
          <Skeleton className="size-10 rounded-full sm:size-9" />
        </div>
      ))}
    </div>
  );
}
