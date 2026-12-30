import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  skillKey,
  SkillRow,
  SLAB,
  type Board,
  type SkillData,
} from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useInfiniteScrollSentinel } from "@/hooks/use-infinite-scroll-sentinel";
import { cn } from "@/lib/utils";

/** The list a footer is under. */
const ListContext = createContext<RefObject<HTMLUListElement | null> | null>(
  null,
);

/**
 * Rows of skills on a white slab. A Quick look stays open until it's closed: closing one
 * when another opens would pull the row just clicked up from under the pointer.
 */
export function SkillList({
  skills,
  board,
  hideSource,
  footer,
}: {
  skills: readonly SkillData[];
  board?: Board;
  hideSource?: boolean;
  /** Under the rows, on the same slab: what loads the next ones. */
  footer?: ReactNode;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback(
    (key: string) =>
      setOpen((now) => {
        const next = new Set(now);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [],
  );
  const list = useRef<HTMLUListElement>(null);
  return (
    <div className={cn(SLAB, "p-2")}>
      <ul ref={list}>
        {skills.map((skill) => {
          const key = skillKey(skill);
          return (
            <SkillRow
              key={key}
              skill={skill}
              board={board}
              hideSource={hideSource}
              isOpen={open.has(key)}
              onToggle={toggle}
            />
          );
        })}
      </ul>
      <ListContext value={list}>{footer}</ListContext>
    </div>
  );
}

export function EmptyList({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(SLAB, "flex flex-col items-center px-6 py-16 text-center")}
    >
      <p className="text-title">{title}</p>
      {children && (
        <div className="mt-2 flex max-w-[46ch] flex-col items-center gap-5 text-sm text-muted-foreground">
          {children}
        </div>
      )}
    </div>
  );
}

/** Pages a list loads by itself, the first one included. After that it asks, or the page
 *  would keep growing and its footer could never be reached. */
const PAGES_BY_SCROLLING = 3;

/** What a list that keeps going ends in, as its `footer`: the next rows as it's scrolled,
 *  then a button. */
export function MoreRows({
  pageCount,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
}: {
  pageCount: number;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
}) {
  const isAsking = pageCount >= PAGES_BY_SCROLLING;
  const sentinelRef = useInfiniteScrollSentinel({
    hasNextPage: hasNextPage && !isAsking,
    isFetchingNextPage,
    hasFailed: isFetchNextPageError,
    fetchNextPage,
  });

  // From the keyboard, the button leads into the rows it brought. They land above it, so
  // the next Tab would skip them all.
  const list = use(ListContext);
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    if (focusRow.current === null) return;
    const row = list?.current?.children[focusRow.current];
    row?.querySelector("a")?.focus();
    focusRow.current = null;
  }, [pageCount, list]);

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      {isFetchNextPageError && !isFetchingNextPage ? (
        <p
          role="status"
          className="flex items-center justify-center gap-3 py-4 text-sm text-muted-foreground"
        >
          The next skills didn’t load.
          <Button
            onClick={() => void fetchNextPage()}
            size="sm"
            variant="secondary"
          >
            Try again
          </Button>
        </p>
      ) : isAsking && hasNextPage ? (
        <div className="flex justify-center pt-3 pb-2">
          <Button
            variant="secondary"
            loading={isFetchingNextPage}
            onClick={(event) => {
              // No clicks counted means a key pressed it.
              focusRow.current =
                event.detail === 0
                  ? (list?.current?.children.length ?? null)
                  : null;
              void fetchNextPage();
            }}
          >
            Show more
          </Button>
        </div>
      ) : isFetchingNextPage ? (
        <p className="flex items-center justify-center gap-2.5 py-5 text-sm text-muted-foreground">
          <Spinner size="xs" />
          Loading more skills
        </p>
      ) : null}
    </>
  );
}
