import { op } from "@/lib/openpanel";

/**
 * Product analytics events, and the only place they are named.
 *
 * OpenPanel creates an event the first time it sees a name, so a typo makes a
 * second event in the dashboard with no way to merge the two afterwards. The
 * union below turns that into a compile error.
 *
 * `properties` must carry nothing that identifies a person or what they looked
 * for: no repo URL, no search query. Counts and enum-ish strings only.
 *
 * Analytics runs only in a production build on the site's own host
 * (src/lib/openpanel.ts), so everywhere else every call here is a silent
 * no-op. A miswired event will not surface locally; check the OpenPanel
 * dashboard after deploying.
 */
export type AnalyticsEvent =
  /** A repo was submitted for technology matching. */
  | "repo_match_run"
  /**
   * An error boundary rendered instead of the content it was guarding.
   *
   * NOT error monitoring: a count and the boundary's name, with no stack
   * trace, grouping, or alerting. Good for noticing the error rate moved;
   * Sentry is the real tool.
   */
  | "error_boundary_shown";

type AnalyticsProperties = Record<string, string | number | boolean>;

/** Sends an event through the shared OpenPanel instance (src/lib/openpanel.ts). */
export function track(
  event: AnalyticsEvent,
  properties?: AnalyticsProperties,
): void {
  op?.track(event, properties);
}
