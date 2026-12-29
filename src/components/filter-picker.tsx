import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import {
  ComboboxInput,
  ComboboxPopup,
} from "@/components/ui/cubby-ui/combobox/combobox";
import { Button } from "@/components/ui/cubby-ui/button";
import { cn } from "@/lib/utils";

/** Shared pieces of the catalog's combobox filters (Publisher, Category). */

/**
 * For ComboboxItem rows. The vendored `1fr` track can't shrink below its
 * content, so one unbreakable name made the list scroll sideways. Rows also
 * need their own flex wrapper: the item puts children in a plain block, so
 * ItemCount's `ml-auto` has nothing to push against.
 */
export const PICKER_ITEM_COLUMNS = "grid-cols-[minmax(0,1fr)_1rem]";

/** Shows `name` when empty, the selection otherwise; the accessible name
 *  always includes the selection. */
export function FilterPickerTrigger({
  triggerProps,
  name,
  selectionLabel,
  inSheet,
  className,
}: {
  triggerProps: React.ComponentProps<"button">;
  name: string;
  /** e.g. "Testing & QA", "3 categories"; null when nothing is selected. */
  selectionLabel: string | null;
  inSheet: boolean;
  className?: string;
}) {
  return (
    <Button
      {...triggerProps}
      size="sm"
      variant="field"
      aria-label={
        selectionLabel === null
          ? `Filter by ${name.toLowerCase()}`
          : `${name}: ${selectionLabel}`
      }
      className={cn(
        "justify-between gap-2",
        // Capped in the bar so a long selection doesn't wrap it. The button's own label
        // won't shrink without the min-w-0.
        "[&_[data-slot=button-content]>span]:min-w-0",
        !inSheet && "max-w-52",
        className,
      )}
      trailingIcon={
        <HugeiconsIcon
          icon={UnfoldMoreIcon}
          strokeWidth={2}
          className="size-4 text-muted-foreground"
        />
      }
    >
      <span
        title={selectionLabel ?? undefined}
        className={cn(
          // Padding keeps truncate's clip off ascenders and descenders (the
          // button trims the text box to cap height); -my keeps the layout.
          "-my-1 block truncate py-1",
          selectionLabel === null && "text-muted-foreground",
        )}
      >
        {selectionLabel ?? name}
      </span>
    </Button>
  );
}

/**
 * One width for every picker, fitting the longest category name. Longer
 * publisher domains wrap instead of the popup growing to fit, which would
 * jump in width as results change per keystroke.
 */
export function FilterPickerPopup({
  inSheet,
  children,
}: {
  inSheet: boolean;
  children: React.ReactNode;
}) {
  return (
    <ComboboxPopup
      level={inSheet ? 7 : 5}
      align="start"
      className="flex min-w-80 flex-col p-0"
    >
      {children}
    </ComboboxPopup>
  );
}

export function FilterPickerSearch({
  placeholder,
  busy,
  end,
}: {
  placeholder: string;
  busy?: boolean;
  end?: React.ReactNode;
}) {
  // cubby-ui's popup search field: row-sized, outline-filled, with its own
  // search icon and band, so it reads as part of the list below it.
  return (
    <ComboboxInput
      variant="popup"
      placeholder={placeholder}
      showClear={false}
      aria-busy={busy}
      end={end}
    />
  );
}

export function FilterPickerClear({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-border p-1">
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start text-muted-foreground"
        onClick={onClick}
        leadingIcon={
          <HugeiconsIcon
            icon={Cancel01Icon}
            strokeWidth={2}
            className="size-3.5"
          />
        }
      >
        {children}
      </Button>
    </div>
  );
}
