import {
  TextMorph,
  type TextMorphOverrides,
} from "@/components/ui/cubby-ui/text-morph/text-morph";

/**
 * TextMorph's own blend, with half its blur. The number changes on nearly every frame of a
 * sweep, and a roll with fades piles the old digits up into a smudge.
 */
const COUNT: TextMorphOverrides = { blur: 0.05 };

/** The number above a chart, always the day being pointed at. */
export function CountingNumber({ value }: { value: string }) {
  return <TextMorph value={value} options={COUNT} />;
}

/**
 * The date by that number. It changes at once while the chart is being pointed at, and
 * morphs back when the pointer leaves: morphing both doubled the work of a sweep.
 */
export function DayCaption({
  value,
  isPointing,
}: {
  value: string;
  isPointing: boolean;
}) {
  return <TextMorph value={value} disableAnimation={isPointing} />;
}
