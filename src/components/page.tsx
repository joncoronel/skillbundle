import { useState, type ReactNode } from "react";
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

/** Names with a number each, in columns: categories, publishers, an org's repos. */
export function LinkGrid({
  items,
  columns = 3,
}: {
  items: { key: string; href: string; label: ReactNode; note: ReactNode }[];
  columns?: 2 | 3;
}) {
  return (
    <ul
      className={cn(
        SLAB,
        "grid gap-x-2 p-2 sm:grid-cols-2",
        columns === 3 && "lg:grid-cols-3",
      )}
    >
      {items.map(({ key, href, label, note }) => (
        <li key={key} className="min-w-0">
          <Link
            href={href}
            className="flex min-h-13 items-center justify-between gap-4 rounded-[1.125rem] px-4 py-3 transition-colors duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <span data-title={href} className="min-w-0 truncate font-semibold">
              {label}
            </span>
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {note}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function LinkGridSkeleton({
  count,
  columns = 3,
}: {
  count: number;
  columns?: 2 | 3;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        SLAB,
        "grid gap-x-2 p-2 sm:grid-cols-2",
        columns === 3 && "lg:grid-cols-3",
      )}
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="flex min-h-13 items-center justify-between gap-4 px-4"
        >
          <Skeleton className={cn("h-4", ["w-28", "w-36", "w-24"][i % 3])} />
          <Skeleton className="h-3.5 w-10" />
        </div>
      ))}
    </div>
  );
}
