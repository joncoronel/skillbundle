import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  ButtonGroup,
  ButtonGroupText,
} from "@/components/ui/cubby-ui/button-group/button-group";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { useSelectionActions, useIsSkillSelected } from "@/lib/selection";
import { useHydrated } from "@/hooks/use-hydrated";

export function SelectionToggleButton({
  source,
  skillId,
  name,
}: {
  source: string;
  skillId: string;
  name: string;
}) {
  const isSelected = useIsSkillSelected(source, skillId);
  const { toggleSkill } = useSelectionActions();
  const hydrated = useHydrated();
  const toggle = () => toggleSkill({ source, skillId, name });

  if (!hydrated) {
    return <Skeleton className="h-9 w-full rounded-lg sm:h-8" />;
  }

  if (!isSelected) {
    return (
      <Button variant="primary" size="sm" className="w-full" onClick={toggle}>
        Select
      </Button>
    );
  }

  // Selected is a status, not an action: plain text confirmation with a
  // separate, explicit remove button beside it.
  return (
    <ButtonGroup className="w-full">
      <ButtonGroupText className="h-9 flex-1 justify-center text-muted-foreground sm:h-8">
        <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="size-4" />
        Selected
      </ButtonGroupText>
      <Button
        variant="outline"
        size="icon_sm"
        aria-label={`Unselect ${name}`}
        onClick={toggle}
        // Destructive tint via the --btn-* tokens, not `bg-*`: the recipe
        // paints on a ::before pseudo that sits above the root's background,
        // so `hover:bg-destructive/10` here would be hidden under outline's
        // opaque hover fill. --btn-bg-active is set too, else pressing snaps
        // back to outline's card darken mid-gesture.
        className="text-muted-foreground [--btn-bg-active:color-mix(in_oklab,var(--destructive)_15%,transparent)] [--btn-bg-hover:color-mix(in_oklab,var(--destructive)_10%,transparent)] hover:text-destructive"
      >
        <HugeiconsIcon
          icon={Cancel01Icon}
          strokeWidth={2}
          className="size-3.5"
        />
      </Button>
    </ButtonGroup>
  );
}
