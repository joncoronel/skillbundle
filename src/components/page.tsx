import { useState, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import Link from "@/components/link";
import { SLAB } from "@/components/skill-row";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/cubby-ui/breadcrumbs";
import { Skeleton } from "@/components/ui/cubby-ui/skeleton/skeleton";
import { arrivingTitle } from "@/lib/page-transition";
import { cn } from "@/lib/utils";

/** The column every page but the skill page sits in. */
export const PAGE_WIDTH = "mx-auto max-w-[68rem] px-4 sm:px-6";

export function PageFrame({ children }: { children: ReactNode }) {
  return <div className={cn(PAGE_WIDTH, "pt-5 pb-8 sm:pt-10")}>{children}</div>;
}

/** Where this page is: `[label, href]` pairs, then the page itself. `null` is a part
 *  that hasn't loaded. */
export function Trail({
  crumbs = [],
  current,
}: {
  crumbs?: ([label: string, href: string] | null)[];
  current: string | null;
}) {
  return (
    <Breadcrumb size="sm" className="mb-5">
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink render={<Link href="/" />}>Home</BreadcrumbLink>
        </BreadcrumbItem>
        {crumbs.map((crumb, i) => (
          <Crumb key={crumb?.[1] ?? i}>
            {crumb ? (
              <BreadcrumbLink render={<Link href={crumb[1]} />}>
                {crumb[0]}
              </BreadcrumbLink>
            ) : (
              <Skeleton className="h-4 w-20" />
            )}
          </Crumb>
        ))}
        <Crumb>
          {current === null ? (
            <Skeleton className="h-4 w-28" />
          ) : (
            <BreadcrumbPage>{current}</BreadcrumbPage>
          )}
        </Crumb>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function Crumb({ children }: { children: ReactNode }) {
  return (
    <>
      <BreadcrumbSeparator />
      <BreadcrumbItem>{children}</BreadcrumbItem>
    </>
  );
}

/** A page's title and what it is, with what you can do to all of it on the right. */
export function PageHeader({
  title,
  path,
  after,
  children,
  actions,
}: {
  title: ReactNode;
  /** The page's own path, when its title is the name on the links to it: the name then
   *  travels between them (src/lib/page-transition.ts). */
  path?: string;
  /** The rest of the title, after that name. */
  after?: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
      <div className="min-w-0">
        <h1 className="text-display wrap-anywhere">
          {path ? (
            <span data-title={path} className="inline-block max-w-full">
              {title}
            </span>
          ) : (
            title
          )}
          {after}
        </h1>
        {children && (
          <div className="mt-3 max-w-[62ch] text-base text-muted-foreground">
            {children}
          </div>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** A page's title while the rest loads: the name that was clicked, or a bar without one.
 *  Never an h1: that comes with the page. */
export function TitleSkeleton({ after }: { after?: string }) {
  const path = useLocation({ select: (l) => l.pathname });
  const [title] = useState(() => arrivingTitle(path));
  return (
    <div className="text-display wrap-anywhere" aria-hidden="true">
      {title ? (
        <>
          <span data-title={path} className="inline-block max-w-full">
            {title}
          </span>
          {after}
        </>
      ) : (
        <Skeleton className="my-[0.03em] h-[1em] w-80 max-w-full" />
      )}
    </div>
  );
}

/** The same shape before its words are here. */
export function PageHeaderSkeleton({
  lines = 1,
  after,
}: {
  lines?: number;
  after?: string;
}) {
  return (
    <div className="mb-8" aria-hidden="true">
      <TitleSkeleton after={after} />
      <div className="mt-3 max-w-[62ch] space-y-2 text-base">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton
            key={i}
            className={cn("h-4", i === lines - 1 ? "w-3/5" : "w-full")}
          />
        ))}
      </div>
    </div>
  );
}

type LinkItem = {
  key: string;
  href: string;
  label: ReactNode;
  note: ReactNode;
};

/** A name and its number, all of it a link. */
function LinkRow({ href, label, note }: LinkItem) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="flex min-h-13 items-center justify-between gap-4 rounded-[1.125rem] px-4 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span data-title={href} className="min-w-0 truncate font-semibold">
          {label}
        </span>
        <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
          {note}
        </span>
      </Link>
    </li>
  );
}

/** A `LinkRow` while it loads. */
const RowSkeleton = ({ index }: { index: number }) => (
  <div className="flex min-h-13 items-center justify-between gap-4 px-4">
    <Skeleton className={cn("h-4", ["w-28", "w-36", "w-24"][index % 3])} />
    <Skeleton className="h-3.5 w-10" />
  </div>
);

const times = (count: number) => Array.from({ length: count }, (_, i) => i);

/** A ranking of any length, one to a line: an org's repos. */
export function LinkList({ items }: { items: LinkItem[] }) {
  return (
    <ul className={cn(SLAB, "p-2")}>
      {items.map((item) => (
        <LinkRow {...item} key={item.key} />
      ))}
    </ul>
  );
}

export function LinkListSkeleton({ count }: { count: number }) {
  return (
    <div aria-hidden="true" className={cn(SLAB, "p-2")}>
      {times(count).map((i) => (
        <RowSkeleton key={i} index={i} />
      ))}
    </div>
  );
}

/** Read down each column and then the next, so a ranking runs the way the eye does. */
const COLUMNS =
  "grid gap-x-2 p-2 sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-[repeat(var(--rows-in-2),auto)] lg:grid-cols-3 lg:grid-rows-[repeat(var(--rows-in-3),auto)]";

const rowsFor = (count: number) =>
  ({
    "--rows-in-2": Math.ceil(count / 2),
    "--rows-in-3": Math.ceil(count / 3),
  }) as CSSProperties;

/** A ranking short enough for its columns to fit on a screen: the categories. */
export function LinkColumns({ items }: { items: LinkItem[] }) {
  return (
    <ul className={cn(SLAB, COLUMNS)} style={rowsFor(items.length)}>
      {items.map((item) => (
        <LinkRow {...item} key={item.key} />
      ))}
    </ul>
  );
}

export function LinkColumnsSkeleton({ count }: { count: number }) {
  return (
    <div
      aria-hidden="true"
      className={cn(SLAB, COLUMNS)}
      style={rowsFor(count)}
    >
      {times(count).map((i) => (
        <RowSkeleton key={i} index={i} />
      ))}
    </div>
  );
}

const LETTER =
  "grid grid-cols-[1.75rem_minmax(0,1fr)] sm:grid-cols-[2.5rem_minmax(0,1fr)]";
const IN_LETTER = "grid gap-x-2 sm:grid-cols-2 lg:grid-cols-3";

/** A long A to Z, by first letter: the publishers. `items` come in order, and their keys
 *  are their names. */
export function LinkIndex({ items }: { items: LinkItem[] }) {
  const letters = new Map<string, LinkItem[]>();
  for (const item of items) {
    const letter = /^[a-z]/i.test(item.key) ? item.key[0].toUpperCase() : "#";
    letters.set(letter, [...(letters.get(letter) ?? []), item]);
  }
  return (
    <div className={cn(SLAB, "space-y-2 p-2 pl-4 sm:pl-6")}>
      {[...letters].map(([letter, group]) => (
        <section
          key={letter}
          aria-labelledby={`letter-${letter}`}
          className={LETTER}
        >
          <h2
            id={`letter-${letter}`}
            className="flex h-13 items-center font-bold text-muted-foreground"
          >
            {letter}
          </h2>
          <ul className={IN_LETTER}>
            {group.map((item) => (
              <LinkRow {...item} key={item.key} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function LinkIndexSkeleton() {
  return (
    <div aria-hidden="true" className={cn(SLAB, "space-y-2 p-2 pl-4 sm:pl-6")}>
      {[10, 6, 11].map((count, letter) => (
        <div key={letter} className={LETTER}>
          <div className="flex h-13 items-center">
            <Skeleton className="size-4" />
          </div>
          <div className={IN_LETTER}>
            {times(count).map((i) => (
              <RowSkeleton key={i} index={i} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
