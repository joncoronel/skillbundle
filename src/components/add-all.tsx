import { useMemo } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { skillKey } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { TextMorph } from "@/components/ui/cubby-ui/text-morph/text-morph";
import { toast } from "@/components/ui/cubby-ui/toast/toast";
import { useHydrated } from "@/hooks/use-hydrated";
import {
  useSelectedSkills,
  useSelectionActions,
  type SelectedSkill,
} from "@/lib/selection";
import { plural } from "@/lib/utils";

/** Adds a whole list to the visitor's list, or takes it back out. */
export function AddAll({ skills }: { skills: readonly SelectedSkill[] }) {
  const selected = useSelectedSkills();
  const { addMany, removeMany, replaceSelection } = useSelectionActions();
  // The server can't know what this browser has kept.
  const hydrated = useHydrated();
  const allAdded = useMemo(() => {
    const have = new Set(selected.map(skillKey));
    return hydrated && skills.every((s) => have.has(skillKey(s)));
  }, [hydrated, selected, skills]);

  function toggle() {
    if (allAdded) {
      removeMany([...skills]);
      return;
    }
    const before = selected;
    const { added, skippedForCap } = addMany(
      skills.map(({ source, skillId, name }) => ({ source, skillId, name })),
    );
    if (skippedForCap === 0) return;
    const id = toast({
      title:
        added === 0
          ? "Your list is full"
          : `Added ${plural(added, "skill")}. There was no room for ${skippedForCap} more`,
      ...(added > 0 && {
        action: {
          label: "Undo",
          onClick: () => {
            replaceSelection(before);
            if (id) toast.dismiss(id);
          },
        },
      }),
    });
  }

  return (
    <Button
      variant={allAdded ? "secondary" : "primary"}
      onClick={toggle}
      leadingIcon={
        <HugeiconsIcon
          icon={allAdded ? Tick02Icon : Add01Icon}
          strokeWidth={2.4}
        />
      }
    >
      <TextMorph
        value={
          allAdded
            ? "All added"
            : skills.length === 1
              ? "Add it"
              : `Add all ${skills.length}`
        }
      />
    </Button>
  );
}
