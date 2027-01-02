/**
 * Product analytics events, and the only place they are named.
 *
 * Our analytics (github.com/joncoronel/analytics) takes any name, so a typo
 * makes a second event in the dashboard with no way to merge the two
 * afterwards. The union below turns that into a compile error.
 *
 * `properties` must carry nothing that identifies a person or what they looked
 * for: no repo URL, no search query. Counts and enum-ish strings only.
 *
 * The script is only in the production build's pages (src/routes/__root.tsx),
 * so everywhere else every call here is a silent no-op. A miswired event will
 * not surface locally; check the dashboard after deploying.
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

declare global {
  interface Window {
    /** Set by the analytics script. */
    stats?: {
      track(event: string, properties?: AnalyticsProperties): void;
    };
  }
}

/** Counts an event, with the analytics script in the root document. */
export function track(
  event: AnalyticsEvent,
  properties?: AnalyticsProperties,
): void {
  const send = () => window.stats?.track(event, properties);
  if (window.stats) return send();
  // The app can start before the script has loaded, and an error boundary can
  // show right then. Where there is no script, or it's blocked, nothing is sent.
  document
    .querySelector("script[data-site]")
    ?.addEventListener("load", send, { once: true });
}
