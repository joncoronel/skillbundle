import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/cubby-ui/button";
import { ScrollArea } from "@/components/ui/cubby-ui/scroll-area/scroll-area";
import { TextMorph } from "@/components/ui/cubby-ui/text-morph/text-morph";
import { useCopyToClipboard } from "@/components/ui/cubby-ui/copy-button/hooks/use-copy-to-clipboard";
import type { UncoveredReason } from "@/lib/install-commands";
import { cn } from "@/lib/utils";

/** A copy button that says so: the icon and the word change in place. */
export function CopyTextButton({
  text,
  label = "Copy",
  accessibleName,
  size = "default",
  variant = "primary",
  className,
  onCopied,
}: {
  /** A function when only the browser can know it. */
  text: string | (() => string);
  label?: string;
  /** When "Copy" alone doesn't say what. */
  accessibleName?: string;
  size?: "sm" | "default" | "lg";
  variant?: "primary" | "secondary";
  className?: string;
  /** Called with true when it's copied, and with false once that has passed. */
  onCopied?: (copied: boolean) => void;
}) {
  const [failed, setFailed] = useState(false);
  const { isCopied, copyToClipboard } = useCopyToClipboard({
    timeout: 1800,
    onCopied: () => {
      setFailed(false);
      onCopied?.(true);
      setTimeout(() => onCopied?.(false), 1800);
    },
    onCopyError: () => setFailed(true),
  });
  const word = failed ? "Couldn’t copy" : isCopied ? "Copied" : label;
  return (
    <>
      <Button
        size={size}
        variant={variant}
        aria-label={accessibleName}
        onClick={() =>
          void copyToClipboard(typeof text === "string" ? text : text())
        }
        className={className}
        leadingIcon={
          <span className="grid size-4 *:[grid-area:1/1]">
            {[Copy01Icon, Tick02Icon].map((icon, i) => (
              <HugeiconsIcon
                key={i}
                icon={icon}
                strokeWidth={2.4}
                className={cn(
                  "size-4 transition-[opacity,scale] duration-200 motion-reduce:transition-none",
                  isCopied !== (i === 1) && "scale-50 opacity-0",
                )}
              />
            ))}
          </span>
        }
      >
        <TextMorph value={word} />
      </Button>
      <span role="status" className="sr-only">
        {isCopied ? "Copied" : failed ? "Couldn’t copy" : ""}
      </span>
    </>
  );
}

// The copy button is 6px in from it on every side, so its corners are 6px less round.
const SURFACE =
  "flex min-h-12 items-center rounded-2xl bg-muted max-sm:min-h-13 pointer-coarse:min-h-13";

/** Clear space after the last word, `px-4`. */
const END_SPACE = 16;

/**
 * A command on one line, as in a terminal. A long one fades out at the edge and scrolls.
 * Its last word is the skill's name, and a mouse has no easy way to scroll sideways, so
 * pointing at it slides it along to the end.
 */
export function CommandLine({
  command,
  className,
}: {
  command: string;
  className?: string;
}) {
  const viewport = useRef<HTMLDivElement | null>(null);
  const slideTo = (left: number) => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.current?.scrollTo({ left, behavior: reduced ? "auto" : "smooth" });
  };
  return (
    <ScrollArea
      fadeEdges="x"
      hideScrollbar
      contentMinWidth="fit-content"
      // Or the page wouldn't scroll with the pointer over it.
      overscrollBehavior="auto"
      viewportRef={(el) => {
        viewport.current = el;
      }}
      onPointerEnter={(e) => {
        const el = viewport.current;
        if (e.pointerType !== "mouse" || !el) return;
        // With only the space after it cut off, there's nothing to show.
        if (el.scrollWidth - el.clientWidth > END_SPACE)
          slideTo(el.scrollWidth);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") slideTo(0);
      }}
      className={cn(
        "h-auto min-w-0 rounded-2xl text-[0.8125rem] sm:text-sm",
        className,
      )}
    >
      <pre className="w-max px-4 py-3.5 font-mono leading-5">
        {/* What differs from one command to the next stands out from what doesn't. */}
        {command.split(/(?<= )/).map((word, i) => (
          <span
            key={i}
            className={
              i < 3 || word.startsWith("--")
                ? "text-muted-foreground"
                : "font-medium"
            }
          >
            {word}
          </span>
        ))}
      </pre>
    </ScrollArea>
  );
}

/** An install command with its copy button, as wide as the command. */
export function CopyCommand({
  command,
  className,
  onCopied,
}: {
  command: string;
  className?: string;
  onCopied?: (copied: boolean) => void;
}) {
  return (
    <div className={cn(SURFACE, "w-fit max-w-full gap-2 pr-1.5", className)}>
      <CommandLine command={command} className="flex-1" />
      <CopyTextButton
        text={command}
        accessibleName="Copy the install command"
        className="rounded-md"
        onCopied={onCopied}
      />
    </div>
  );
}

/** In the command's place, for a site whose skills the CLI can't install. */
export function NoCommand({
  source,
  skillId,
  reason,
  className,
}: {
  source: string;
  skillId?: string;
  reason: UncoveredReason;
  className?: string;
}) {
  return (
    <p
      className={cn(
        SURFACE,
        "px-4 py-3 text-sm text-muted-foreground",
        className,
      )}
    >
      {reason === "no-index"
        ? `No install command: ${source} publishes no skills index the CLI can read.`
        : skillId
          ? `No install command: ${source}'s skills index doesn't list ${skillId}.`
          : `No install command: ${source}'s skills index lists nothing we track.`}
    </p>
  );
}

export function CopyCommandSkeleton({ className }: { className?: string }) {
  return <div className={cn(SURFACE, "w-104 max-w-full", className)} />;
}
