import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type SectionLink = { id: string; label: string };

/**
 * The page's sections beside it. Each mark is as long as its section, so a glance says
 * what there is a lot of, and the one being read is yellow.
 */
export function SkillSections({
  sections,
  className,
}: {
  sections: SectionLink[];
  className?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const ids = sections.map((s) => s.id).join(" ");

  useEffect(() => {
    const parts = ids
      .split(" ")
      .map((id) => document.getElementById(id))
      .filter((el) => el !== null);
    // The last one whose top has passed a third of the way down the screen.
    const seen = new IntersectionObserver(
      () => {
        const line = innerHeight / 3;
        const current = parts.findLast(
          (el) => el.getBoundingClientRect().top <= line,
        );
        setActive(current?.id ?? null);
      },
      { rootMargin: "0px 0px -66% 0px", threshold: [0, 0.01] },
    );
    const sizes = new ResizeObserver(() =>
      setHeights(
        Object.fromEntries(parts.map((el) => [el.id, el.offsetHeight])),
      ),
    );
    for (const el of parts) {
      seen.observe(el);
      sizes.observe(el);
    }
    return () => {
      seen.disconnect();
      sizes.disconnect();
    };
  }, [ids]);

  const tallest = Math.max(1, ...Object.values(heights));
  return (
    <nav aria-label="On this page" className={className}>
      <ul className="px-4">
        {sections.map(({ id, label }) => {
          const isActive = active === id;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={isActive ? "location" : undefined}
                className={cn(
                  "group flex items-center justify-between gap-4 rounded-lg px-2 py-1.5 text-sm transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                  isActive
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {label}
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 rounded-full transition-[width,background-color] duration-300 ease-out-cubic motion-reduce:transition-none",
                    isActive
                      ? "bg-yolk"
                      : "bg-foreground/15 group-hover:bg-foreground/35",
                  )}
                  // By the root, or a long file would leave the rest as dots.
                  style={{
                    width: `${0.5 + 5.5 * Math.sqrt((heights[id] ?? 0) / tallest)}rem`,
                  }}
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
