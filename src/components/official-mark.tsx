import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { CheckmarkBadge02Icon } from "@hugeicons/core-free-icons";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/cubby-ui/tooltip";
import { cn } from "@/lib/utils";

// Apart from the rows, so that the header doesn't bring those along to every page.

export function OfficialMark({
  owner,
  className,
}: {
  owner: string;
  className?: string;
}) {
  return (
    <Hint
      icon={CheckmarkBadge02Icon}
      label={`Official skill from ${owner}`}
      className={className}
    />
  );
}

/** A small sign with its meaning on hover. The label is also what a screen reader says,
 *  so it isn't a tab stop: sixty of those in a list would be in the way. */
export function Hint({
  icon,
  label,
  className,
}: {
  icon: IconSvgElement;
  label: string;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            aria-label={label}
            className={cn("relative z-1 inline-flex shrink-0", className)}
          />
        }
      >
        <HugeiconsIcon icon={icon} strokeWidth={2.2} className="size-4" />
      </TooltipTrigger>
      <TooltipContent variant="inverse" className="max-w-56">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
