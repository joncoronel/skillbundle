import { useState } from "react";
import { cn } from "@/lib/utils";

/** Longer than this is cut to four lines. Up to it is about five, which isn't worth a
 *  button. By length and not by measuring, so the server can decide. */
const LONG = 400;

/** Text that may run on, with a way to see the rest. It is all in the page either way, for
 *  search engines and the browser's own search. Only for text set on the page itself: the
 *  button covers the end of the last line in its colour. */
export function LongText({
  children: text,
  className,
}: {
  children: string;
  className?: string;
}) {
  const [showsAll, setShowsAll] = useState(false);
  if (text.length <= LONG) return <p className={className}>{text}</p>;
  return (
    <div className={cn("relative", className)}>
      <p className={cn(!showsAll && "max-h-[4lh] overflow-hidden")}>{text}</p>
      <button
        type="button"
        aria-expanded={showsAll}
        onClick={() => setShowsAll(!showsAll)}
        className={cn(
          "cursor-pointer rounded-xs font-medium text-foreground underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          showsAll
            ? "mt-1"
            : "absolute right-0 bottom-0 bg-background pl-1.5 before:absolute before:inset-y-0 before:right-full before:w-16 before:bg-linear-to-r before:from-transparent before:to-background",
        )}
      >
        {showsAll ? "Show less" : "Read more"}
      </button>
    </div>
  );
}
