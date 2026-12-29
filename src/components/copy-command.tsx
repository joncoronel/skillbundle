import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/cubby-ui/button";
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

const SURFACE = "flex min-h-13 items-center rounded-2xl bg-muted";

/** A command that breaks between its words when it has to, so "--skill" isn't cut at its
 *  dashes. */
export function CommandWords({ command }: { command: string }) {
  return command.split(" ").map((word, i) => (
    <span key={i}>
      {i > 0 && " "}
      <span className="inline-block max-w-full">{word}</span>
    </span>
  ));
}

/** An install command with its copy button. */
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
    <div className={cn(SURFACE, "gap-2 pr-1.5", className)}>
      {/* Focusable, so a long command can be scrolled with the keyboard. */}
      <pre
        tabIndex={0}
        className="min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto rounded-2xl py-3.5 pl-4 font-mono text-[0.8125rem] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-sm:wrap-anywhere max-sm:whitespace-pre-wrap"
      >
        <CommandWords command={command} />
      </pre>
      <CopyTextButton
        text={command}
        accessibleName="Copy the install command"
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
  return <div className={cn(SURFACE, className)} />;
}
