import { useEffect } from "react";
import { useLocation } from "@tanstack/react-router";
import { HugeiconsIcon } from "@hugeicons/react";
import { Menu01Icon } from "@hugeicons/core-free-icons";
import Link from "@/components/link";
import { Peep, Wordmark } from "@/components/peep";
import { SearchBox } from "@/components/search-box";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Button } from "@/components/ui/cubby-ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/cubby-ui/dropdown-menu";
import { focusSearch, useHomeScene } from "@/lib/home-scene";
import { FLOATING, FLOATING_LEVEL } from "@/lib/floating";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/skills", label: "Categories" },
  { href: "/official", label: "Publishers" },
  { href: "/compare", label: "Compare" },
  { href: "/add", label: "Add a skill" },
] as const;

/**
 * The header. It holds the search box, except on the bare home page, where that is in the
 * middle (src/lib/home-scene.ts). Scrolling past it there brings it up here as well.
 *
 * It is 64px tall, 76px from `sm`. Sticky things below it and `scroll-mt` on anchors
 * are set clear of that.
 */
export function AppHeader() {
  const { isHome, inResults, heroGone, toHero } = useHomeScene();
  const pathname = useLocation({ select: (l) => l.pathname });
  const isBare = isHome && !inResults;
  const showBox = !isBare || heroGone;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.(
        "input, textarea, select, [contenteditable]",
      );
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || typing) return;
      e.preventDefault();
      focusSearch();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <header
      data-scene="header"
      className="sticky top-0 z-40 bg-background after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-linear-to-b after:from-background after:to-transparent"
    >
      <div className="mx-auto flex h-16 max-w-[84rem] items-center gap-3 px-4 sm:h-19 sm:gap-5 sm:px-8 lg:grid lg:grid-cols-[1fr_minmax(0,27rem)_1fr]">
        <Link
          href="/"
          onNavigate={(e) => {
            if (!inResults) return;
            e.preventDefault();
            toHero();
          }}
          className="flex shrink-0 items-end gap-2.5 justify-self-start rounded-lg outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Peep />
          <Wordmark className={cn("pb-px", showBox && "max-md:sr-only")} />
        </Link>

        <div className="flex min-w-0 flex-1 justify-center">
          {showBox && (
            <SearchBox
              size="bar"
              className={cn(
                "w-full",
                heroGone &&
                  isBare &&
                  "transition-[opacity,translate] duration-200 motion-reduce:transition-none starting:-translate-y-2 starting:opacity-0",
              )}
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-1">
          <nav
            aria-label="Main"
            className="flex items-center gap-0.5 max-lg:hidden"
          >
            {NAV.map(({ href, label }) => {
              const isActive =
                pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={isActive ? "page" : undefined}
                  className="rounded-xl px-2.5 py-2 text-sm font-medium whitespace-nowrap transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-ring aria-[current]:bg-surface-hover"
                >
                  {label}
                </Link>
              );
            })}
          </nav>
          <ThemeSwitcher className="max-lg:hidden" />

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Menu"
                  className="text-foreground lg:hidden"
                />
              }
            >
              <HugeiconsIcon icon={Menu01Icon} strokeWidth={2.2} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              level={FLOATING_LEVEL}
              className={cn("min-w-52", FLOATING)}
            >
              {NAV.map(({ href, label }) => (
                <DropdownMenuItem key={href} render={<Link href={href} />}>
                  {label}
                </DropdownMenuItem>
              ))}
              <div className="mt-1 flex items-center justify-between border-t border-border py-1 pr-1.5 pl-2.5 text-sm">
                Theme
                <ThemeSwitcher />
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
