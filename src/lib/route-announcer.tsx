import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";

/**
 * Reads the new page's title to screen readers after a client navigation.
 * A full page load is announced by the browser; a client navigation swaps the
 * page without telling anyone, and TanStack Router ships no announcer (Next
 * did). Mounted once, in the root document.
 *
 * Fires on `onRendered` for path changes only, so search-param updates
 * (filters, tabs kept in the URL) stay quiet. The title is read a frame later
 * because the head tags commit in an effect after the render.
 */
export function RouteAnnouncer() {
  const router = useRouter();
  const [message, setMessage] = useState("");

  useEffect(
    () =>
      router.subscribe("onRendered", (event) => {
        if (!event.fromLocation || !event.pathChanged) return;
        requestAnimationFrame(() => setMessage(document.title));
      }),
    [router],
  );

  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </div>
  );
}
