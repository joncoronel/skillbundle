import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/cubby-ui/toggle-group";
import { RANGES, type RangeDays } from "./kit";

/** How far back a chart looks. Leaves out ranges longer than the history. */
export function RangePicker({
  value,
  onChange,
  recorded,
}: {
  value: RangeDays;
  onChange: (days: RangeDays) => void;
  /** Days of history there are. */
  recorded: number;
}) {
  const offered = RANGES.filter(
    (r, i) => i === 0 || RANGES[i - 1].days < recorded,
  );
  if (offered.length < 2) return null;
  // A range that's left out shows as much as the longest of these.
  const pressed = offered.some((r) => r.days === value)
    ? value
    : offered.at(-1)!.days;
  return (
    <ToggleGroup
      aria-label="How far back"
      size="sm"
      value={[String(pressed)]}
      onValueChange={(next: string[]) => {
        if (next[0]) onChange(Number(next[0]) as RangeDays);
      }}
    >
      {offered.map((r) => (
        <ToggleGroupItem key={r.days} value={String(r.days)}>
          {r.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
