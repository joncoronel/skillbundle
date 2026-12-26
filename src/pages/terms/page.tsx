import type { PageMeta } from "@/lib/page-head";
import Link from "@/components/link";
import { LegalDocument, LegalSection } from "@/components/legal-document";
import { GOVERNING_LAW, OPERATOR, SUPPORT_EMAIL } from "@/lib/legal";

/**
 * The terms of service.
 *
 * The clause that matters most here is section 5, the catalog disclaimer. This
 * product displays security verdicts about OTHER PEOPLE'S code, indexed
 * automatically, and shows how each skill has changed. If
 * someone installs a skill we called clean and it turns out not to be, the
 * question of what we promised is answered by that section and nowhere else.
 * Weakening it is a product decision, not an editing one.
 *
 * Like `/privacy`, this route shadows the `/[org]` catch-all and is registered
 * in `RESERVED_ROOT_SEGMENTS` (`src/lib/sitemap-entries.ts`) for that reason.
 */

export const metadata: PageMeta = {
  title: "Terms of Service - SkillBundle",
  description:
    "The rules for using SkillBundle, and what we promise about the catalog.",
  path: "/terms",
};

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of Service"
      summary="The rules for using SkillBundle, and what we do and don't promise about the skill catalog."
    >
      <p>
        These terms are an agreement between you and {OPERATOR}, who operates
        SkillBundle as an individual. By using skillbundle.dev you accept them.
        If you do not, please do not use the service.
      </p>

      <LegalSection id="service" heading="1. What SkillBundle is">
        <p>
          SkillBundle indexes AI coding assistant skills published on skills.sh
          and in public GitHub repositories. It lets you search them, compare
          them, and see their audits and change history. It is free, and it
          needs no account. It is a directory: it does not host, author, or
          distribute the skills themselves.
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" heading="2. Acceptable use">
        <p>Do not use SkillBundle to:</p>
        <ul>
          <li>
            Scrape the catalog at scale, circumvent rate limits, or otherwise
            place an unreasonable load on the service. The catalog is also
            available from its original sources.
          </li>
          <li>Attempt to gain access to data or systems that are not yours.</li>
          <li>Break the law, or infringe anyone&apos;s rights.</li>
        </ul>
        <p>We may block access for traffic that breaks these rules.</p>
      </LegalSection>

      <LegalSection
        id="catalog-disclaimer"
        heading="3. The catalog, and what we don't promise about it"
      >
        <p>
          Please read this section even if you skip the rest. It describes the
          single biggest limit on what SkillBundle can do for you.
        </p>
        <p>
          Skills in the catalog are written and published by third parties. We
          do not write them, review them by hand, control them, or vouch for
          them. Metadata, install counts, and descriptions are indexed
          automatically from skills.sh and from public GitHub repositories, and
          may be out of date, incomplete, or wrong.
        </p>
        <p>
          <strong>Security verdicts are automated and advisory.</strong> Where a
          skill shows a security assessment, that assessment is generated
          automatically. It is not a professional security audit and it is not a
          guarantee. A skill marked as showing no problems may still be harmful.
          A skill flagged as risky may be perfectly safe. You are responsible
          for reviewing any code or instructions before you install or run them,
          and for the consequences of doing so.
        </p>
        <p>
          <strong>Change history is best effort.</strong> We check skills on a
          schedule and report differences we detect. We do not promise to detect
          every change, to detect one within any particular time, or to remain
          available. Do not rely on SkillBundle as your only control against a
          supply chain risk.
        </p>
      </LegalSection>

      <LegalSection id="ip" heading="4. Intellectual property and takedowns">
        <p>
          Skills belong to their authors and remain subject to their own
          licences. SkillBundle&apos;s own name, design, and code are ours or
          our licensors&apos;.
        </p>
        <p>
          If material in the catalog infringes your copyright, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with enough
          detail to identify the work and the entry, where in the catalog it
          appears, your contact details, and a statement that you believe in
          good faith that the use is not authorised. We remove infringing
          entries promptly on a valid notice. Because our entries point to
          public repositories we do not control, a takedown at the original
          source is usually the more effective remedy, and we are happy to help
          you identify it.
        </p>
      </LegalSection>

      <LegalSection id="availability" heading="5. Availability and changes">
        <p>
          We may change, suspend, or discontinue any part of SkillBundle. It is
          provided without an uptime commitment.
        </p>
      </LegalSection>

      <LegalSection id="termination" heading="6. Ending this agreement">
        <p>
          You can stop using SkillBundle at any time. The sections on the
          catalog, the disclaimer, and liability survive the end of this
          agreement.
        </p>
      </LegalSection>

      <LegalSection id="warranty" heading="7. Disclaimer">
        <p>
          SkillBundle is provided &quot;as is&quot; and &quot;as
          available&quot;, without warranties of any kind, whether express or
          implied, including any implied warranties of merchantability, fitness
          for a particular purpose, or non-infringement. We do not warrant that
          the service will be uninterrupted, secure, or error free, or that the
          information in the catalog is accurate or current.
        </p>
      </LegalSection>

      <LegalSection id="liability" heading="8. Limitation of liability">
        <p>
          To the fullest extent the law allows, we are not liable for indirect,
          incidental, special, consequential, or punitive damages, or for lost
          profits, lost data, or business interruption, arising from your use of
          SkillBundle. Our total liability for any claim relating to the service
          is limited to the greater of the amount you paid us in the twelve
          months before the claim, or fifty US dollars.
        </p>
        <p>
          Nothing here limits liability that cannot be limited by law, including
          liability for fraud, or for death or personal injury caused by
          negligence. Some jurisdictions do not allow certain limitations, in
          which case the limitations above apply only as far as that
          jurisdiction permits.
        </p>
      </LegalSection>

      <LegalSection id="governing-law" heading="9. Governing law">
        <p>
          These terms are governed by the laws of {GOVERNING_LAW}, without
          regard to its conflict of law rules, and the courts there have
          exclusive jurisdiction over any dispute. If you are a consumer, this
          does not deprive you of the protection of the mandatory law of the
          country where you live.
        </p>
      </LegalSection>

      <LegalSection id="changes" heading="10. Changes to these terms">
        <p>
          We may update these terms. The date at the top of this page shows the
          last revision, and we will give notice in the app of any change that
          materially reduces your rights. Continuing to use SkillBundle after a
          change takes effect means you accept the updated terms.
        </p>
      </LegalSection>

      <LegalSection id="contact" heading="11. Contact">
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> with any
          question about these terms. See also our{" "}
          <Link href="/privacy">privacy policy</Link>.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
