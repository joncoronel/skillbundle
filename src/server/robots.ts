import { SITE_URL } from "@/lib/site-url";
import { SKILL_TAB_IDS } from "@/lib/skill-urls";
import { SERVER_FN_PATH } from "@/lib/server-fn-path";

/** Every non-Overview skill tab, derived so a new tab is blocked on arrival. */
const SKILL_TAB_SEGMENTS = SKILL_TAB_IDS.filter((tab) => tab !== "overview");

/**
 * Shared by every throttled group below. A crawler obeys only the most specific
 * `User-agent` group that matches it, so a named group must repeat these.
 */
const DISALLOW = [
  // The two route handlers under /api/: `revalidate` (secret-gated,
  // see src/routes/api/revalidate.ts) and `op` (the OpenPanel analytics
  // proxy, see src/server/openpanel-proxy.ts). Neither is a crawl target.
  //
  // This rule is NOT purely a prefix, contrary to what this comment
  // used to claim. `/[org]` is a root-level catch-all and the catalog
  // contains a GitHub org literally named `api` — `api/git`, 8 skills —
  // so this also blocks 9 real catalog pages. They stay blocked for
  // now, and `src/lib/sitemap-entries.ts` drops them from the sitemap so we
  // are at least not submitting URLs we forbid. If those pages ever
  // matter, the fix is to name the two handlers here rather than to
  // weaken the sitemap filter.
  "/api/",
  // Private and per-user routes (the guarded ones are in
  // src/lib/auth-gates.tsx). Nothing on them is worth indexing. Anchored
  // per the note on robots() below; the `/x/` half covers /dev/add-skill and
  // /sign-in/sso-callback.
  "/dashboard$",
  "/dashboard/",
  "/settings$",
  "/settings/",
  "/dev$",
  "/dev/",
  "/sign-in$",
  "/sign-in/",
  "/sign-up$",
  "/sign-up/",
  // Next's own RSC payloads, from when the site ran on Next; kept because
  // Google keeps old URLs in its queue for a while.
  // `<Link>` prefetches fetched the target route as `?_rsc=<hash>`, and
  // Googlebot renders with JS, so it fired them exactly like a browser did,
  // one per link that entered the viewport, on every page it rendered.
  //
  // Measured in Search Console, 9 Sep - 18 Sep 2026, the period after
  // the sitemap was submitted: **1.16M crawl requests, of which 89%
  // were "Other file type" and only 5% HTML**, with "by purpose" at
  // 94% Refresh against 6% Discovery. "Other file type" is this:
  // `text/x-component` is not a type Search Console has a bucket for.
  // A single Lighthouse run of the HOME page fires five of them
  // (`/?_rsc=`, `/sign-in?_rsc=`, `/sign-up?_rsc=` …); a catalog page
  // with a longer link list fires more.
  //
  // So roughly a million requests went to payloads that can never be a
  // search result, while 13,556 real URLs sat at "Discovered -
  // currently not indexed" — Google knowing the URL exists and never
  // having fetched it. Those two numbers are the same story: the crawl
  // budget was not short, it was spent on the wrong thing.
  //
  // Blocking these is safe, and the distinction that makes it safe is
  // worth stating: an `?_rsc=` URL is a SPECULATIVE FETCH OF THE NEXT
  // PAGE, not a resource the current page needs to render. Google's
  // renderer paints the page identically without it, the same way a
  // browser with a cold cache does. Nothing a user does is affected at
  // all — robots.txt is advisory to crawlers and invisible to browsers.
  //
  // `*_rsc=` rather than `*?_rsc=` because the param is not always
  // first in the query string, and `&_rsc=` has to match too. The
  // unanchored form is safe here: `=` cannot appear in a GitHub org,
  // repo or skill slug, so no real catalog path can contain "_rsc=".
  "/*_rsc=",
  // The one unbounded URL space on the site. `/compare` carries a
  // `?skills=a,b,c` param (the only multi-value query param in the app,
  // alongside the home page's bounded `?tab`), so the parameterised form
  // is combinatorial over the whole catalog. Needs no anchoring: a
  // literal `?` cannot appear in an org slug, and crawlers match the
  // query string as part of the path. The bare `/compare` is left
  // crawlable on purpose so shared comparison links still resolve for
  // preview fetchers that consult robots.txt.
  "/compare?",
  // Every non-Overview skill tab (see SKILL_TAB_SEGMENTS). Measured
  // 2026-09-18: tab routes were ~60% of the sampled requests that wrote
  // a Vercel ISR entry. The sitemap lists only Overviews, so crawlers
  // reach the tabs by following each skill's tab strip, which turns
  // ~16k skills into ~64k crawled URLs. On Next every one of them was
  // rewritten daily, because the morning sync changed the install count
  // they all rendered. The tabs add little to search that the Overview doesn't
  // already carry.
  //
  // Depth-anchored, because a skill can be NAMED like a tab: the
  // catalog has skills with the id `security`, whose Overview is
  // `/org/repo/security` (three segments). A tab is always four:
  // `/[org]/[repo]/[skillId]/<tab>` or `/site/[source]/[skillId]/<tab>`.
  // `*` can also match `/`, but four literal slashes still require at
  // least four segments, so the three-segment Overview never matches.
  // `$` stops `/org/repo/history-skill/...` style prefixes from
  // matching.
  ...SKILL_TAB_SEGMENTS.map((tab) => `/*/*/*/${tab}$`),
  // TanStack Start's data calls, what `?_rsc=` was on Next: a page's data
  // fetched ahead for a link (on hover here), never a page itself. A crawler
  // rendering a page doesn't need them, since a full page load carries its
  // data in the HTML.
  SERVER_FN_PATH,
];

/**
 * Crawler guidance. The site had none before this, which matters more here than
 * on a typical app: the catalog is ~16k skill pages, each one rendered on
 * demand, so an unguided crawl was a direct bill item on Vercel (ISR writes),
 * and every cache miss still costs Worker CPU and Convex reads.
 *
 * Deliberately still permissive on the catalog itself. Organic search is the
 * discovery path for this product, so `/[org]`, `/[org]/[repo]` and the skill
 * Overviews stay fully crawlable. What's blocked is the stuff that is either
 * private, useless to index, or unbounded, plus the skill tabs, which cost far
 * more to crawl than they are worth in search (see the rule itself).
 *
 * **Every private route below is anchored, and that is load-bearing.**
 * robots.txt paths are PREFIX matches — only `*` and `$` are special — and
 * `/[org]` is a root-level single-segment route, so a bare `Disallow: /dev`
 * would also block `/devcontainers`, `/developit` and every other org slug
 * starting "dev". `Allow: /` does not rescue them: longest-match-wins hands the
 * 4-character disallow priority over the 1-character allow. So each private
 * route is written as a pair — `/x$` for the route itself, `/x/` for anything
 * beneath it.
 *
 * `Crawl-delay` is ignored by Googlebot (it uses its own budget from Search
 * Console) but honoured by Bing and Yandex, so this throttles the secondary
 * crawlers without costing anything in Google.
 */
/** One group of robots.txt rules. */
export type RobotsRule = {
  userAgent: string[];
  allow?: string[];
  disallow: string[];
  crawlDelay?: number;
};

export type RobotsConfig = {
  rules: RobotsRule[];
  sitemap: string;
};

export default function robots(): RobotsConfig {
  return {
    rules: [
      {
        // Blocked outright, not throttled. Measured 2026-08-12 over 24h:
        // amazonbot alone was 755 of ~5.1k total edge requests (15%), semrush
        // another 163 — together ~18% of all traffic, and concentrated on the
        // ~16k skill detail pages, which cache at only 5.3% because traffic
        // that thin over that many URLs means an entry is almost never still
        // alive when the next visitor arrives. So each of those crawls is a
        // cold render.
        //
        // Neither sends referral traffic: amazonbot feeds Amazon's own
        // assistants, SemrushBot feeds an SEO index. Contrast the crawlers left
        // alone below. Deliberately NOT blocking gptbot (47 req, 89% cached) —
        // being known to ChatGPT is a plausible discovery channel for a
        // developer-tool catalog, and the volume is noise either way.
        // On the live site it IS blocked anyway: Cloudflare's managed robots.txt
        // (kept on, Dec 9 2026) puts its own group in front of these rules that
        // disallows GPTBot and other AI training crawlers. Turn that off in the
        // Cloudflare dashboard (AI Crawl Control) to let these rules decide.
        //
        // Reversible in one line. Note the one real cost: if you ever run a
        // Semrush site audit against this domain, check whether it uses this
        // agent — the audit crawler is usually a different one, but confirm
        // before concluding the tool is broken.
        //
        // Both were verified crawlers in Vercel's dashboard, so they honour
        // this. If that ever stops being true, escalate to a Cloudflare
        // firewall rule — robots.txt stops the request being made, a firewall
        // rule only stops it reaching the Worker.
        //
        // Added 2026-10-11 after a bot-driven cost spike (25k ISR writes in
        // 24h, under 100 search referrals). AhrefsBot was 27% of writes, an
        // SEO index like Semrush. Amzn-SearchBot (7%) is a separate agent from
        // Amazonbot and ignored the rule above. PetalBot and Bytespider
        // together were ~3%, and neither sends traffic to an English developer
        // tool. All four were crawling ~1 distinct page per request, so each
        // was a fresh render after the daily `skill-sync` invalidation.
        //
        // ClaudeBot added 2026-10-12: it appeared the day after the above and
        // was 27% of writes (~320/hour). It is Anthropic's training crawler;
        // Claude's search and user fetches use Claude-SearchBot and
        // Claude-User, which this does not block.
        userAgent: [
          "Amazonbot",
          "Amzn-SearchBot",
          "SemrushBot",
          "AhrefsBot",
          "PetalBot",
          "Bytespider",
          "ClaudeBot",
        ],
        disallow: ["/"],
      },
      {
        // Throttled, not blocked: it feeds Claude's search, a plausible
        // discovery channel. Measured 2026-10-14 it honoured the `*` group's
        // Crawl-delay exactly (one request per 10.2s) and still reached ~8.4k
        // distinct pages a day, 42% of ISR writes, because each page was a
        // cold render. A crawler obeys only its most specific group, so it
        // gets the full disallow list again here.
        userAgent: ["Claude-SearchBot"],
        allow: ["/"],
        disallow: DISALLOW,
        crawlDelay: 60,
      },
      {
        userAgent: ["*"],
        allow: ["/"],
        disallow: DISALLOW,
        crawlDelay: 10,
      },
    ],
    // Absolute by requirement, not by preference: a `Sitemap:` line is the one
    // part of robots.txt that is not resolved against the host it was served
    // from, so a relative path here is simply ignored. The point of advertising
    // it is the one measured in the block rule above: Googlebot made ONE
    // request to this site in 24h. src/lib/sitemap-files.ts carries the full argument.
    sitemap: `${SITE_URL}/sitemap.xml`,
    // Note that the OG image routes (src/routes/(og)/, ~16k URLs, one per
    // skill) are deliberately NOT blocked: social preview fetchers need them,
    // and they are advertised in every page's `og:image`. They are the most
    // expensive per-request surface in the catalog, so if crawler load on them
    // ever shows up in the bill, throttle it with a per-user-agent rule array
    // rather than a blanket disallow that would break link previews.
  };
}
