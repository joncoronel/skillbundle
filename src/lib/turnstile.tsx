import { useSyncExternalStore } from "react";
import { Turnstile } from "@marsidev/react-turnstile";

/**
 * Cloudflare Turnstile for signed-out Match repo, the Workers replacement for
 * Vercel's BotID (app/(main)/actions.ts on Next). Rendered with
 * `@marsidev/react-turnstile`, the React library Cloudflare's docs recommend.
 *
 * `getTurnstileToken()` is called right before each signed-out match
 * (src/server/signed-out-repo-match.ts). It mounts a fresh widget in
 * `<TurnstileHost>` (in src/providers.tsx), waits for its token and removes
 * it again. A fresh widget per request because a token works once and
 * expires after 300 seconds. Nothing loads until the first signed-out match,
 * so other pages never fetch Cloudflare's script.
 *
 * `appearance: "interaction-only"`: most visitors never see it. When
 * Turnstile wants a click, the host shows the widget in a small card at the
 * bottom of the screen until it is solved.
 *
 * Without a site key (NEXT_PUBLIC_TURNSTILE_SITE_KEY) there is no widget and
 * no token; the server then refuses only if it has a secret to check with.
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
/** What the server checks the token's `action` against. */
export const TURNSTILE_ACTION = "repo_match";
/** Give up after this long (an unsolved interactive check, a blocked script). */
const TIMEOUT_MS = 60_000;

type Pending = {
  id: number;
  resolve: (token: string | null) => void;
  interactive: boolean;
};

let pending: Pending | null = null;
let nextId = 1;
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function setPending(next: Pending | null) {
  pending = next;
  for (const l of listeners) l();
}

/** A one-use Turnstile token, or null when there is no site key or the
 *  check failed. Calls run one at a time, each with its own widget. */
export function getTurnstileToken(): Promise<string | null> {
  if (!SITE_KEY || typeof window === "undefined") return Promise.resolve(null);
  const run = () =>
    new Promise<string | null>((resolve) => {
      const id = nextId++;
      const timer = setTimeout(() => finish(null), TIMEOUT_MS);
      function finish(token: string | null) {
        clearTimeout(timer);
        if (pending?.id === id) setPending(null);
        resolve(token);
      }
      setPending({ id, resolve: finish, interactive: false });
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
        className={
          current.interactive
            ? "rounded-xl border bg-popover p-4 text-sm text-popover-foreground shadow-lg"
            : undefined
        }
      >
        {current.interactive && (
          <p className="mb-3">One quick check before matching your repo.</p>
        )}
        <Turnstile
          key={current.id}
          siteKey={SITE_KEY}
          options={{
            action: TURNSTILE_ACTION,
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
      </div>
    </div>
  );
}
