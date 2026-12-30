import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "@/components/link";
import { Button } from "@/components/ui/cubby-ui/button";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { useLiveInsights } from "@/hooks/use-live-insights";
import { copiesQuery } from "@/lib/live-queries";
import { skillHref } from "@/lib/skill-urls";
import { cn, formatInstalls, plural } from "@/lib/utils";

/** How many copies show at first. After the first few they are nearly always tiny. */
const COPIES_SHOWN = 3;

/** Everywhere the same file is published, most installed first. The bars are against
 *  the first, so they show which one people really use. */
export function SkillCopies({
  source,
  skillId,
  rows,
}: {
  source: string;
  skillId: string;
  rows: number;
}) {
  const { data: self, failed } = useLiveInsights(source, skillId);
  const copies = useQuery(copiesQuery({ source, skillId }));
  const [showsAll, setShowsAll] = useState(false);
  if (copies.isLoadingError || failed)
    return (
      <p className="text-sm text-muted-foreground">
        The copies didn’t load. Reload the page to try again.
      </p>
    );
  if (!copies.data || !self)
    return (
      <div aria-busy="true" className="grid gap-5 py-2">
        {Array.from({ length: Math.min(rows, COPIES_SHOWN) }, (_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
    );
  const places = [
    { source, skillId, installs: self.installs ?? 0, note: "This page" },
    ...copies.data.aliases.map((a) => ({
      ...a,
      note: a.isLive ? "The repo’s name now" : "An old name of the repo",
    })),
    ...copies.data.forks.map((f) => ({ ...f, note: null })),
  ].sort((a, b) => b.installs - a.installs);
  const most = Math.max(1, places[0].installs);
  const isThis = (p: { source: string; skillId: string }) =>
    p.source === source && p.skillId === skillId;
  // This page's own place is always among them, or there's nothing to compare it to.
  const shown =
    showsAll || places.length <= COPIES_SHOWN + 1
      ? places
      : places.filter((p, i) => i < COPIES_SHOWN || isThis(p));
  return (
    <>
      <p className="-mt-1.5 mb-3 max-w-[62ch] text-sm text-muted-foreground">
        The same file is in {plural(places.length, "place")}, and each counts
        its own installs.
      </p>
      <ul className="-mx-3">
        {shown.map((p) => {
          const isSelf = isThis(p);
          const row = (
            <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4rem]">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {p.source}
                </span>
                {p.note && (
                  <span className="text-sm text-muted-foreground">
                    {p.note}
                  </span>
                )}
              </span>
              <span
                aria-hidden="true"
                className="order-last col-span-2 h-2.5 overflow-hidden rounded-full bg-foreground/8 sm:order-none sm:col-span-1"
              >
                <span
                  className={cn(
                    "block h-full rounded-full",
                    isSelf ? "bg-yolk" : "bg-foreground/70",
                  )}
                  style={{
                    width: `${Math.max(2, (p.installs / most) * 100)}%`,
                  }}
                />
              </span>
              <span className="text-right text-sm font-semibold tabular-nums">
                {formatInstalls(p.installs)}
                <span className="sr-only"> installs</span>
              </span>
            </span>
          );
          return (
            <li key={`${p.source}/${p.skillId}`}>
              {isSelf ? (
                row
              ) : (
                <Link
                  href={skillHref(p.source, p.skillId)}
                  className="block rounded-2xl hover:bg-foreground/4 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {row}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < places.length && (
        <Button
          variant="secondary"
          className="mt-3"
          onClick={() => setShowsAll(true)}
        >
          Show all {places.length}
        </Button>
      )}
    </>
  );
}
