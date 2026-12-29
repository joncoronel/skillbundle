import { useCallback, useState, type ReactNode } from "react";
import {
  skillKey,
  SkillRow,
  SLAB,
  type Board,
  type SkillData,
} from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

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
  return (
    <div className={cn(SLAB, "p-2")}>
      <ul>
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
      {footer}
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

/** What a list that keeps going ends in. */
export function MoreRows({
  sentinelRef,
  isLoading,
  hasFailed,
  onRetry,
}: {
  sentinelRef: React.Ref<HTMLDivElement>;
  isLoading: boolean;
  hasFailed: boolean;
  onRetry: () => void;
}) {
  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      {isLoading ? (
        <p className="flex items-center justify-center gap-2.5 py-5 text-sm text-muted-foreground">
          <Spinner size="xs" />
          Loading more skills
        </p>
      ) : hasFailed ? (
        <p
          role="status"
          className="flex items-center justify-center gap-3 py-4 text-sm text-muted-foreground"
        >
          The next skills didn’t load.
          <Button onClick={onRetry} size="sm" variant="secondary">
            Try again
          </Button>
        </p>
      ) : null}
    </>
  );
}
