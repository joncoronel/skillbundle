/**
 * Shared constants for the legal pages and anything that links to them.
 *
 * These live in one place because they appear in more than one document and a
 * privacy policy that names a different contact address than the terms is a
 * real problem, not a typo. `SUPPORT_EMAIL` is also what the footer links.
 *
 * Dependency-free on purpose: the footer is on every page, so anything this
 * file imports would ship with all of them.
 */

export const SUPPORT_EMAIL = "support@skillbundle.dev";

/** The operator named in both documents. Sole operator, no company entity. */
export const OPERATOR = "Jonathan Coronel";

/**
 * The jurisdiction whose law governs the terms, and whose courts hear a
 * dispute. Reads into the sentence as "governed by the laws of {this}".
 */
export const GOVERNING_LAW = "the State of California, United States";

/**
 * Last substantive revision, shown at the top of each document.
 *
 * A literal string rather than a `Date`: building this from the clock would
 * not mean what it says — a deploy timestamp is not a revision date.
 *
 * Update by hand when the text changes in a way that affects users. Changing a
 * typo is not that.
 */
export const LEGAL_LAST_UPDATED = "27 December 2026";

/**
 * The third parties that process user data, listed in the privacy policy.
 *
 * Kept as data rather than prose so adding a service means adding a row here,
 * next to the reason it is in the graph. If you wire up a new provider that
 * touches user data and this list does not grow, the policy has become false.
 */
export const SUBPROCESSORS = [
  {
    name: "Cloudflare",
    purpose:
      "Website hosting and delivery, our database, and bot protection (Turnstile)",
    href: "https://www.cloudflare.com/privacypolicy/",
  },
  {
    name: "Convex",
    purpose: "Our previous database, kept for a short time as a backup",
    href: "https://www.convex.dev/legal/privacy",
  },
  {
    name: "Typesense (Railway)",
    purpose: "Catalog search. Receives your search queries, not your identity",
    href: "https://typesense.org/privacy",
  },
  {
    name: "OpenPanel",
    purpose: "Privacy-focused, cookieless product analytics",
    href: "https://openpanel.dev/privacy",
  },
  {
    name: "GitHub",
    purpose: "Reading public repository contents to index and match skills",
    href: "https://docs.github.com/en/site-policy/privacy-policies",
  },
  {
    name: "Voyage AI",
    purpose:
      "Turning public skill text, and the summary of a repository you match, into vectors we can compare",
    href: "https://www.voyageai.com/privacy-policy",
  },
] as const;
