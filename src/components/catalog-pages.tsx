import { useState } from "react";
import type { CuratedOwner } from "@/lib/catalog-types";
import Link from "@/components/link";
import { AddAll } from "@/components/add-all";
import { JsonLd } from "@/components/json-ld";
import {
  LinkColumns,
  LinkColumnsSkeleton,
  LinkIndex,
  LinkIndexSkeleton,
  LinkList,
  PageHeader,
  PageHeaderSkeleton,
  Trail,
} from "@/components/page";
import { EmptyList, SkillList } from "@/components/skill-list";
import { SkillRowsSkeleton, type SkillData } from "@/components/skill-row";
import { Button } from "@/components/ui/cubby-ui/button";
import { Input } from "@/components/ui/cubby-ui/input";
import { SITE_URL } from "@/lib/site-url";
import {
  CATEGORIES_PATH,
  categoryFilterHref,
  categoryHref,
  ownerHref,
  skillHref,
} from "@/lib/skill-urls";
import { breadcrumbLd, itemListLd } from "@/lib/structured-data";
import { plural } from "@/lib/utils";
import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  type CategoryKey,
} from "@shared/categories";

/** The markup of /official, /skills and /skills/[category]. The routes load the data
 *  and show the skeletons, which have to keep the pages' shape. */

// ── /official ─────────────────────────────────────────────────────────────

export function PublishersHeader() {
  return (
    <>
      <Trail current="Publishers" />
      <PageHeader title="Official publishers">
        Skills from the companies that make the tools, as picked by{" "}
        <a
          href="https://skills.sh/official"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-3 hover:text-foreground"
        >
          skills.sh
        </a>
        .
      </PageHeader>
    </>
  );
}

export function PublishersView({ owners }: { owners: CuratedOwner[] }) {
  const [text, setText] = useState("");
  if (owners.length === 0)
    return (
      <EmptyList title="No publishers to show">
        <p>The list comes back with the next daily update.</p>
      </EmptyList>
    );
  const wanted = text.trim().toLowerCase();
  const shown = owners.filter((o) => o.owner.toLowerCase().includes(wanted));
  // Letters are for finding your way in a long list. A few would be lost in the columns.
  const Links = shown.length > 8 ? LinkIndex : LinkList;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Find a publisher"
          aria-label="Find a publisher"
          className="w-full bg-card shadow-slab sm:max-w-72"
        />
        <p
          role="status"
          className="px-1 text-sm text-muted-foreground tabular-nums"
        >
          {wanted ? `${shown.length} of ` : ""}
          {plural(owners.length, "publisher")}
        </p>
      </div>
      {shown.length === 0 ? (
        <EmptyList title={`No publisher called “${text.trim()}”`} />
      ) : (
        <Links
          items={shown.map((o) => ({
            key: o.owner,
            href: ownerHref(o.owner),
            label: o.owner,
            note: plural(o.skillCount, "skill"),
          }))}
        />
      )}
    </>
  );
}

export function PublishersSkeleton() {
  return (
    <>
      <div className="mb-4 h-10 sm:h-9" />
      <LinkIndexSkeleton />
    </>
  );
}

// ── /skills ───────────────────────────────────────────────────────────────

export function CategoriesHeader() {
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Categories", path: CATEGORIES_PATH },
        ])}
      />
      <Trail current="Categories" />
      <PageHeader title="Skills by category">
        The most installed skills, sorted by what they do.
      </PageHeader>
    </>
  );
}

export function CategoryGridView({
  counts,
}: {
  counts: Record<CategoryKey, number>;
}) {
  // Biggest first.
  const ordered = CATEGORY_KEYS.toSorted((a, b) => counts[b] - counts[a]);
  return (
    <>
      <JsonLd
        data={itemListLd(
          ordered.map((key) => ({
            name: CATEGORY_LABELS[key],
            url: `${SITE_URL}${categoryHref(key)}`,
          })),
          "Agent skill categories",
        )}
      />
      <LinkColumns
        items={ordered.map((key) => ({
          key,
          href: categoryHref(key),
          label: CATEGORY_LABELS[key],
          note: (
            <>
              {counts[key].toLocaleString("en-US")}
              <span className="sr-only"> skills</span>
            </>
          ),
        }))}
      />
    </>
  );
}

export function CategoryGridSkeleton() {
  return <LinkColumnsSkeleton count={CATEGORY_KEYS.length} />;
}

// ── /skills/[category] ────────────────────────────────────────────────────

/** `blurb` is worked out on the server, so the definitions it comes from never reach a
 *  browser (src/lib/category-blurb.ts). */
export function CategoryView({
  category,
  blurb,
  skills,
  found,
}: {
  category: CategoryKey;
  blurb: string;
  skills: SkillData[];
  found: number;
}) {
  const label = CATEGORY_LABELS[category];
  return (
    <>
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Categories", path: CATEGORIES_PATH },
          { name: label, path: categoryHref(category) },
        ])}
      />
      <Trail crumbs={[["Categories", CATEGORIES_PATH]]} current={label} />
      <PageHeader
        title={label}
        path={categoryHref(category)}
        after=" skills"
        actions={skills.length > 0 && <AddAll skills={skills} />}
      >
        {blurb}
      </PageHeader>
      {skills.length === 0 ? (
        // Not a 404: this is still the page for the category.
        <EmptyList title="Nothing here yet">
          <Button
            variant="secondary"
            nativeButton={false}
            render={<Link href={CATEGORIES_PATH} />}
          >
            See the other categories
          </Button>
        </EmptyList>
      ) : (
        <>
          <JsonLd
            data={itemListLd(
              skills.map((s) => ({
                name: s.name,
                url: `${SITE_URL}${skillHref(s.source, s.skillId)}`,
              })),
              `${label} skills`,
            )}
          />
          <p className="mb-3 px-3 text-sm text-muted-foreground tabular-nums">
            {found > skills.length
              ? `The ${skills.length} most installed of ${found.toLocaleString("en-US")}`
              : plural(found, "skill")}
          </p>
          <SkillList skills={skills} />
          {found > skills.length && (
            <div className="mt-5 flex justify-center">
              <Button
                variant="secondary"
                nativeButton={false}
                render={<Link href={categoryFilterHref(category)} />}
              >
                Browse all {found.toLocaleString("en-US")}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function CategorySkeleton() {
  return (
    <>
      <Trail crumbs={[["Categories", CATEGORIES_PATH]]} current={null} />
      <PageHeaderSkeleton lines={3} after=" skills" />
      <div className="mb-3 h-5.5" />
      <SkillRowsSkeleton rows={10} />
    </>
  );
}
