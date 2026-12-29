import { useMemo, useState } from "react";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/cubby-ui/sheet";
import {
  PickerPopularResults,
  PickerProvider,
  PickerSearchResults,
  SkillSearchField,
  skillKey,
  type PickerSkill,
} from "@/components/skill-picker";
import { useSkillPickerSearch } from "@/hooks/use-skill-picker-search";
import { MAX_COMPARE_SKILLS, type SkillRef } from "@/lib/compare";

/** Picks what to compare. It stays open, so several can be added in a row. */
export function ComparePickerSheet({
  open,
  onOpenChange,
  refs,
  onAdd,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  refs: SkillRef[];
  onAdd: (skill: PickerSkill) => void;
  onRemove: (source: string, skillId: string) => void;
}) {
  const [rawQuery, setRawQuery] = useState("");

  const { effectiveQuery, isInputLoading } = useSkillPickerSearch(rawQuery);

  // Memoized on refs: rawQuery state lives in this component, so an unmemoized
  // Set would be a fresh reference every keystroke and invalidate
  // PickerProvider's memoized context — re-rendering every row for nothing.
  const existingKeys = useMemo(
    () => new Set(refs.map((r) => skillKey(r.source, r.skillId))),
    [refs],
  );
  const atCap = refs.length >= MAX_COMPARE_SKILLS;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Compare skills</SheetTitle>
          <SheetDescription>
            Pick up to {MAX_COMPARE_SKILLS} skills.
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-3">
          <SkillSearchField
            value={rawQuery}
            onChange={setRawQuery}
            loading={isInputLoading}
          />

          <p className="text-xs text-muted-foreground tabular-nums">
            {refs.length} of {MAX_COMPARE_SKILLS} picked
          </p>

          <PickerProvider
            existingKeys={existingKeys}
            atCap={atCap}
            onAdd={onAdd}
            onRemove={onRemove}
          >
            {effectiveQuery ? (
              <PickerSearchResults query={effectiveQuery} />
            ) : (
              <PickerPopularResults />
            )}
          </PickerProvider>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
