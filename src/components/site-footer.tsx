import Link from "@/components/link";
import { BRAND, Peep, Wordmark } from "@/components/peep";
import { SUPPORT_EMAIL } from "@/lib/legal";

/**
 * The footer, on every page. No state and no data, so its links are in every page's
 * HTML: "Categories" is the one tier between the home page and the skill pages.
 *
 * It makes room below itself while a floating bar is open. A bar opts in with
 * `data-floating-bar`, and the pad follows `data-open`, so both move together.
 */
const LINKS = [
  { href: "/skills", label: "Categories" },
  { href: "/official", label: "Publishers" },
  { href: "/compare", label: "Compare" },
  { href: "/add", label: "Add a skill" },
  { href: `mailto:${SUPPORT_EMAIL}`, label: "Support" },
  { href: "https://github.com/joncoronel/skillbundle", label: "GitHub" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

export function SiteFooter() {
  return (
    <footer className="mt-24">
      <div className="mx-auto max-w-[84rem] px-4 pb-10 transition-[padding-bottom] duration-400 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none sm:px-8 [body:has([data-floating-bar][data-open])_&]:pb-32">
        <div className="flex flex-col gap-x-10 gap-y-6 border-t border-border pt-8 md:flex-row md:items-end md:justify-between">
          <Link
            href="/"
            className="flex items-end gap-2.5 self-start rounded-lg"
          >
            <Peep />
            <Wordmark className="pb-px" />
          </Link>
          <nav
            aria-label="Footer"
            className="flex flex-wrap gap-x-6 gap-y-2.5 text-sm"
          >
            {LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="rounded text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        {/* The year is typed in: a page cached before New Year would disagree with the
            browser's clock. */}
        <p className="mt-6 text-xs text-muted-foreground">
          © 2026 {BRAND}. Skill details come from{" "}
          <a
            href="https://skills.sh"
            className="underline underline-offset-2 hover:text-foreground"
          >
            skills.sh
          </a>{" "}
          and public GitHub repositories.
        </p>
      </div>
    </footer>
  );
}
