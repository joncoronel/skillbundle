import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "@tanstack/react-router";
import { placeOf, ROW, rowsAt, scrollFor, type Rows } from "@/lib/lens";
import { cn } from "@/lib/utils";

export type SectionLink = {
  id: string;
  label: string;
  /** What's in it, as a small picture (src/components/section-minis.tsx). */
  mini: ReactNode;
};

/**
 * The page beside itself: a faded miniature, and a lens over the sections on screen. What
 * is under the lens is in full colour. Drag the lens to move the page.
 *
 * The lens holds whole rows, one or several. To move on, its front edge goes first and its
 * back edge follows, so it stretches and then lets go (`.lens` in globals.css).
 *
 * The colour version is a second copy of the list, cut to the lens. Both copies need the
 * same words in the same place and weight, or they don't meet at a moving edge.
 */
export function SkillSections({
  sections,
  className,
}: {
  sections: SectionLink[];
  className?: string;
}) {
  const navigate = useNavigate();
  const map = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; offset: number; moved: boolean }>(null);
  const [held, setHeld] = useState<Rows | null>(null);
  const [reading, setReading] = useState(-1);
  // The lens is over the link that has the keyboard's focus, so it draws the ring too.
  const [focused, setFocused] = useState<string | null>(null);
  const [isDragging, setDragging] = useState(false);
  const ids = sections.map((s) => s.id).join(" ");

  useEffect(() => {
    let now: Rows | null = null;
    const update = () => {
      const tops = measure(ids);
      if (!tops) return;
      const next = rowsAt(scrollY, innerHeight, tops, now);
      // The section being read: the last to pass a third of the way down.
      const line = scrollY + innerHeight / 3;
      const read = tops.slice(0, -1).findLastIndex((top) => top <= line);
      setReading(next ? Math.min(Math.max(read, next.first), next.last) : -1);
      if (next?.first === now?.first && next?.last === now?.last) return;
      const el = lens.current!;
      if (next) {
        const goesUp =
          now !== null && next.first + next.last < now.first + now.last;
        el.dataset.goes = goesUp ? "up" : "down";
        el.style.setProperty("--lens-top", `${next.first * ROW}px`);
        el.style.setProperty("--lens-bottom", `${(next.last + 1) * ROW}px`);
        // In place from the start: only later moves are animated.
        void el.offsetWidth;
        el.dataset.placed = "";
      }
      now = next;
      setHeld(next);
    };
    update();
    // Sections grow as their numbers load, and when they're unfolded.
    const sizes = new ResizeObserver(update);
    for (const id of ids.split(" ")) {
      const el = document.getElementById(id);
      if (el) sizes.observe(el);
    }
    addEventListener("scroll", update, { passive: true });
    addEventListener("resize", update);
    return () => {
      sizes.disconnect();
      removeEventListener("scroll", update);
      removeEventListener("resize", update);
    };
  }, [ids]);

  /** Goes there smoothly, so the lens is seen travelling. */
  const glideTo = (id: string) =>
    void navigate({
      to: ".",
      search: true,
      hash: id,
      replace: true,
      hashScrollIntoView: {
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      },
    });

  const yIn = (e: MouseEvent) =>
    e.clientY - map.current!.getBoundingClientRect().top;

  const down = (e: PointerEvent<HTMLDivElement>) => {
    const tops = measure(ids);
    if (e.button !== 0 || !tops) return;
    const y = yIn(e);
    const offset = y - placeOf(scrollY, innerHeight, tops);
    drag.current = { from: y, offset, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const now = drag.current;
    const tops = measure(ids);
    if (!now || !tops) return;
    const y = yIn(e);
    // A press that wobbles is still a press.
    if (!now.moved && Math.abs(y - now.from) < 4) return;
    now.moved = true;
    setDragging(true);
    scrollTo({
      top: scrollFor(y - now.offset, innerHeight, tops),
      behavior: "instant",
    });
  };
  const up = (e: PointerEvent) => {
    const now = drag.current;
    drag.current = null;
    setDragging(false);
    // The lens is over the links, so a press on it goes where the one below does.
    if (now && !now.moved && e.type === "pointerup") {
      const section = sections[Math.floor(now.from / ROW)];
      if (section) glideTo(section.id);
    }
  };

  const row =
    "flex h-8 items-center justify-between gap-4 px-6 text-sm font-medium";
  return (
    <nav aria-label="On this page" className={className}>
      <div ref={map} className="relative">
        <ul>
          {sections.map(({ id, label, mini }, i) => (
            <li key={id}>
              <a
                href={`#${id}`}
                draggable={false}
                onFocus={(e) => {
                  if (e.target.matches(":focus-visible")) setFocused(id);
                }}
                onBlur={() => setFocused(null)}
                aria-current={reading === i ? "location" : undefined}
                onClick={(e) => {
                  // From the keyboard it stays a plain link, which moves the focus too.
                  const isPlain =
                    e.detail > 0 && !(e.metaKey || e.ctrlKey || e.shiftKey);
                  if (!isPlain) return;
                  e.preventDefault();
                  glideTo(id);
                }}
                className={cn(
                  row,
                  "group rounded-xl text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                )}
              >
                {label}
                <span
                  aria-hidden="true"
                  className="opacity-40 grayscale transition-[opacity,filter] duration-200 group-hover:opacity-100 group-hover:grayscale-0 motion-reduce:transition-none"
                >
                  {mini}
                </span>
              </a>
            </li>
          ))}
        </ul>
        {/* The shadow is on the outside, because the lens is a cut and would cut it too. */}
        <div
          aria-hidden="true"
          className={cn(
            "lens-lift pointer-events-none absolute inset-0",
            isDragging && "is-held",
          )}
        >
          <div
            ref={lens}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            className={cn(
              "lens touch-none bg-card select-none",
              held ? "pointer-events-auto" : "opacity-0",
              isDragging ? "cursor-grabbing" : "cursor-grab",
            )}
          >
            {sections.map(({ id, label, mini }, i) => (
              <div
                key={id}
                data-active={
                  (held && i >= held.first && i <= held.last) || undefined
                }
                className={cn(
                  row,
                  focused === id &&
                    "rounded-xl outline-2 -outline-offset-2 outline-ring",
                )}
              >
                {label}
                {mini}
              </div>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}

/** Each section's place on the page, then the end of the last one. */
function measure(ids: string) {
  const parts = ids.split(" ").map((id) => document.getElementById(id));
  if (!parts.every((el) => el !== null)) return null;
  const boxes = parts.map((el) => el.getBoundingClientRect());
  return [...boxes.map((b) => b.top), boxes.at(-1)!.bottom].map(
    (top) => top + scrollY,
  );
}
