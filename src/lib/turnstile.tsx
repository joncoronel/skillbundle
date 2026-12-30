import { FLOATING } from "@/lib/floating";
import { useSyncExternalStore } from "react";
import { Turnstile } from "@marsidev/react-turnstile";
import { Button } from "@/components/ui/cubby-ui/button";

/**
 * Cloudflare Turnstile for Match repo and Add a skill (it replaced Vercel's
 * BotID when the app moved to Workers). Rendered with
 * `@marsidev/react-turnstile`, the React library Cloudflare's docs recommend.
 *
 * `getTurnstileToken()` is called right before each request
 * (src/server/repo-match.ts, src/server/add-skill.ts). It mounts a fresh widget in
 * `<TurnstileHost>` (in src/providers.tsx), waits for its token and removes
 * it again. A fresh widget per request because a token works once and
 * expires after 300 seconds. Nothing loads until the first one,
 * so other pages never fetch Cloudflare's script.
 *
 * `appearance: "interaction-only"`: most visitors never see it. When
 * Turnstile wants a click, the host shows the widget in a small card at the
 * bottom of the screen until it is solved. The card is a labelled non-modal
 * dialog that takes focus, so screen readers announce it, and Cancel or
 * Escape gives up at once instead of waiting out the timeout.
 *
 * Without a site key (VITE_TURNSTILE_SITE_KEY) there is no widget and
 * no token; the server then refuses only if it has a secret to check with.
 */
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
/** What the server checks the token's `action` against, so that a token for one can't be
 *  spent on the other. */
export type TurnstileAction = "repo_match" | "add_skill";
/** Give up after this long (an unsolved interactive check, a blocked script). */
const TIMEOUT_MS = 60_000;

type Pending = {
  id: number;
  action: TurnstileAction;
  resolve: (token: string | null) => void;
  /** The visitor backed out of the interactive check. */
  cancel: () => void;
  interactive: boolean;
};

/** Thrown by `getTurnstileToken` when the visitor cancels the check, so the
 *  caller can stop instead of sending a request without a token. */
export class TurnstileCancelled extends Error {
  constructor() {
    super("Turnstile check cancelled");
  }
}

let pending: Pending | null = null;
let nextId = 1;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function setPending(next: Pending | null) {
  pending = next;
  for (const l of listeners) l();
}

/** A one-use Turnstile token, or null when there is no site key or the
 *  check failed. Rejects with `TurnstileCancelled` if the visitor cancels.
 *  Calls run one at a time, each with its own widget. */
export function getTurnstileToken(
  action: TurnstileAction,
): Promise<string | null> {
  if (!SITE_KEY || typeof window === "undefined") return Promise.resolve(null);
  const run = () =>
    new Promise<string | null>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => finish(null), TIMEOUT_MS);
      function done() {
        clearTimeout(timer);
        if (pending?.id === id) setPending(null);
      }
      function finish(token: string | null) {
        done();
        resolve(token);
      }
      function cancel() {
        done();
        reject(new TurnstileCancelled());
      }
      setPending({ id, action, resolve: finish, cancel, interactive: false });
    });
  const result = queue.then(run, run);
  queue = result;
  return result;
}

/** Turnstile error codes marked "Retry: Yes" in Cloudflare's client-side
 *  error table (developers.cloudflare.com/turnstile/troubleshooting/
 *  client-side-errors/error-codes): timeouts, an iframe that didn't load,
 *  and the generic challenge failures (300*, 600*). */
function isRetryable(code: string): boolean {
  const family = Math.floor(Number(code) / 1000);
  return (
    family === 300 ||
    family === 600 ||
    code === "110600" ||
    code === "110620" ||
    code === "200500"
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const CHECK_LABEL_ID = "turnstile-check-label";

/** Stable, so React calls it once when the card appears, not every render. */
function focusOnMount(node: HTMLElement | null) {
  node?.focus();
}

/** Mounted once, in the providers. Renders nothing until a token is wanted. */
export function TurnstileHost() {
  const current = useSyncExternalStore(
    subscribe,
    () => pending,
    () => null,
  );
  if (!current || !SITE_KEY) return null;

  const setInteractive = (interactive: boolean) => {
    if (pending?.id === current.id) setPending({ ...current, interactive });
  };

  return (
    <div
      className={
        current.interactive
          ? "fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
          : "pointer-events-none fixed bottom-0 left-0 h-0 w-0 overflow-hidden"
      }
    >
      <div
        role={current.interactive ? "dialog" : undefined}
        aria-labelledby={current.interactive ? CHECK_LABEL_ID : undefined}
        tabIndex={current.interactive ? -1 : undefined}
        ref={current.interactive ? focusOnMount : undefined}
        onKeyDown={(e) => {
          if (current.interactive && e.key === "Escape") current.cancel();
        }}
        className={
          current.interactive
            ? `rounded-xl p-4 text-sm text-popover-foreground outline-none ${FLOATING}`
            : undefined
        }
      >
        {current.interactive && (
          <p id={CHECK_LABEL_ID} className="mb-3">
            One quick check before we read that repo.
          </p>
        )}
        <Turnstile
          key={current.id}
          siteKey={SITE_KEY}
          options={{
            action: current.action,
            appearance: "interaction-only",
            theme: "auto",
            refreshExpired: "never",
          }}
          onSuccess={(token) => current.resolve(token)}
          onError={(code) => {
            // Retryable errors (Cloudflare's client-side error table) are
            // left to Turnstile's own retry; the timeout above still caps
            // the wait. Anything else won't recover, so give up now.
            if (!isRetryable(code)) current.resolve(null);
            return true; // handled: no console warning from Turnstile
          }}
          onExpire={() => current.resolve(null)}
          onTimeout={() => current.resolve(null)}
          onUnsupported={() => current.resolve(null)}
          onBeforeInteractive={() => setInteractive(true)}
          onAfterInteractive={() => setInteractive(false)}
        />
        {current.interactive && (
          <div className="mt-3 flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => current.cancel()}>
              Cancel
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
