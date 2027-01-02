import type { PageMeta } from "@/lib/page-head";
import { LegalDocument, LegalSection } from "@/components/legal-document";
import { OPERATOR, SUBPROCESSORS, SUPPORT_EMAIL } from "@/lib/legal";

/**
 * The privacy policy.
 *
 * Two things to keep true when editing, because both are load-bearing outside
 * this file:
 *
 *   1. **The subprocessor list is data, not prose.** It comes from
 *      `src/lib/legal.ts` so that adding a service that touches user data means
 *      adding a row there, beside the reason. Do not inline a service here.
 *   2. **This route shadows the `/[org]` catch-all.** `privacy` is registered
 *      in `RESERVED_ROOT_SEGMENTS` (`src/lib/sitemap-entries.ts`) so the sitemap
 *      never advertises a GitHub org of that name, whose page this page would
 *      win. Same for `/terms`.
 *
 * Fully static: no data fetching, no client components, nothing dynamic.
 */

export const metadata: PageMeta = {
  title: "Privacy Policy - Skillpeep",
  description: "What Skillpeep collects, why, and who processes it.",
  path: "/privacy",
};

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy Policy"
      summary="What Skillpeep collects, why it collects it, and who else processes it."
    >
      <p>
        Skillpeep is operated by {OPERATOR} as an individual, not through a
        company. This policy explains what happens to your data when you use{" "}
        <a href="https://skillpeep.dev">skillpeep.dev</a>. Questions about
        anything here go to{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>

      <LegalSection id="what-we-collect" heading="1. What we collect">
        <p>
          There are no accounts, so we hold no profile, password, or payment
          details for you. What we do handle is below.
        </p>
        <p>
          <strong>Skills you select.</strong> The skills you tick stay in your
          browser&apos;s local storage. While you have some selected, your
          browser asks our database whether their sources are blocked or need a
          special command. We keep no record of who asked. The answer is cached
          for a short time, for anyone who selects the same skills.
        </p>
        <p>
          <strong>Usage analytics.</strong> We run our own analytics, on
          Cloudflare. It records the pages you view, how long you look at them
          and how far you scroll, how fast they load, clicks on downloads and on
          links to other sites, the site or campaign that sent you here, and
          when repository matching runs or something fails. With that it keeps
          your country, region and city, and your browser, operating system and
          kind of device. It sets no cookies and does not follow you to other
          sites.
        </p>
        <p>
          To tell visitors apart, it turns your IP address and browser details
          into a one-way hash with a secret that changes every day. We store the
          hash, never the address itself, and can&apos;t recognize you from one
          day to the next.
        </p>
        <p>
          <strong>Repositories you point us at.</strong> If you use repository
          matching, we read the file listing and a few files (package manifests
          and the README) of the repository you specify, to work out which
          technologies it uses. Only public repositories work. We keep a short
          summary for up to 24 hours so repeat matches are fast: package and
          config file names, the description and topics, and the start of the
          README. We count your runs against a one-way hash of your IP address,
          never the address itself, and Cloudflare&apos;s bot protection checks
          that the request came from a real browser.
        </p>
        <p>
          <strong>Skills you add.</strong> If you ask us to list a skill, we
          read its file and some public facts about the repository from GitHub:
          its stars and when its owner&apos;s account was created. We keep the
          request, but not who made it. Requests are counted and checked for
          bots in the same way as repository matching.
        </p>
      </LegalSection>

      <LegalSection id="what-we-dont" heading="2. What we don't do">
        <p>
          We do not sell your data, share it with advertisers, or send you
          email.
        </p>
      </LegalSection>

      <LegalSection id="why" heading="3. Why we're allowed to hold it">
        <p>
          The basis is our legitimate interest in understanding whether the site
          works and in keeping it available to everyone.
        </p>
      </LegalSection>

      <LegalSection id="processors" heading="4. Who else processes your data">
        <p>
          Running Skillpeep means using other companies for hosting, storage,
          and search. Each one is listed below with what it is used for and a
          link to its own privacy policy.
        </p>
        <ul>
          {SUBPROCESSORS.map((processor) => (
            <li key={processor.name}>
              <a href={processor.href}>{processor.name}</a>: {processor.purpose}
              .
            </li>
          ))}
        </ul>
        <p>
          One of these is worth calling out because it is unusual. Catalog
          search runs directly from your browser to our search provider rather
          than passing through our servers, which is what makes it fast. That
          means your search queries and your IP address reach that provider
          directly.
        </p>
      </LegalSection>

      <LegalSection id="retention" heading="5. How long we keep it">
        <p>
          Analytics have no end date, but the daily secrets behind the visitor
          hashes are deleted after two days. Until January 2027 we used{" "}
          <a href="https://openpanel.dev/privacy">OpenPanel</a> for analytics,
          which may still hold visits from before then. Repository summaries are
          kept for up to 24 hours. The hashed IP counters used for repository
          matching and for adding skills hold no address and are deleted within
          a week. Cloudflare keeps backups of our database, so a deleted
          summary, counter or secret can stay in one for up to 30 more days.
        </p>
        <p>
          Skillpeep had accounts until December 2026. Those accounts and the
          bundles in them have been deleted. Payment records for past
          subscriptions are held by{" "}
          <a href="https://polar.sh/legal/privacy">Polar</a>, which was merchant
          of record, for as long as tax and accounting rules require.
        </p>
      </LegalSection>

      <LegalSection id="your-rights" heading="6. Your rights">
        <p>
          Depending on where you live, you may have the right to a copy of any
          data we hold about you, to have it deleted, to object to certain
          processing, or to complain to a data protection authority. To exercise
          any of these, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we will
          respond within 30 days.
        </p>
      </LegalSection>

      <LegalSection id="transfers" heading="7. Where your data is held">
        <p>
          Our providers operate in the United States and elsewhere, so your data
          may be processed outside your own country. Each provider linked in
          section 4 documents its own transfer safeguards.
        </p>
      </LegalSection>

      <LegalSection id="children" heading="8. Children">
        <p>
          Skillpeep is a tool for software developers and is not directed at
          children. We do not knowingly collect data from anyone under 16. If
          you believe we hold data about a child, email us and we will remove
          it.
        </p>
      </LegalSection>

      <LegalSection id="changes" heading="9. Changes to this policy">
        <p>
          If this policy changes in a way that meaningfully affects you, we will
          update the date at the top of this page and, for significant changes,
          show a notice in the app. Continuing to use Skillpeep after a change
          means you accept the updated policy.
        </p>
      </LegalSection>

      <LegalSection id="contact" heading="10. Contact">
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> for
          anything covered by this policy, including data access and deletion
          requests.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
