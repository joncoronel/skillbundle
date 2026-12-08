import type { AnalyticsEvent } from "../../lib/analytics";
import { op } from "~/lib/openpanel";

/**
 * lib/analytics.ts for the Start app. Same `track()` its 7 callers use; it
 * sends through the shared `@openpanel/web` instance (src/lib/openpanel.ts)
 * instead of the `window.op` global that Next's script tag creates. The
 * event list and the rules for adding one stay in lib/analytics.ts.
 */
export type { AnalyticsEvent };

export function track(
  event: AnalyticsEvent,
  properties?: Record<string, string | number | boolean>,
): void {
  op?.track(event, properties);
}
