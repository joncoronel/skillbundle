/**
 * What the site's pages get from the database, whichever one answers
 * (src/lib/backend.ts). Only the fields the pages use.
 */

/** A row in a list of skills. */
export type SkillListRow = {
  source: string;
  skillId: string;
  name: string;
  description?: string;
  installs: number;
  hasContentFetchError?: boolean;
  isGitHubOnly?: boolean;
  curatedOwner?: string;
  worstAuditStatus?: string;
  copyCount?: number;
};

/** One skill, for its own page. */
export type SkillDetail = {
  source: string;
  skillId: string;
  name: string;
  description?: string;
  installs: number;
  /** When the catalog first had it. */
  createdAt: number;
  contentUpdatedAt?: number;
  hasContentFetchError?: boolean;
  isDelisted?: boolean;
  isGitHubOnly?: boolean;
  curatedOwner?: string;
  /** "" when it was looked for and not found. */
  skillMdUrl?: string;
  tags?: string[];
  /** The SKILL.md without its frontmatter. */
  content?: string;
};

/** One provider's security verdict, as skills.sh gives it. */
export type SkillAuditEntry = {
  provider: string;
  slug: string;
  status: string;
  summary: string;
  auditedAt: string;
  riskLevel?: string;
  categories?: string[];
};
export type SkillAudits = SkillAuditEntry[];

export type SkillRef = { source: string; skillId: string };

export type SkillCopiesData = {
  /** The repo's current name, when this skill is listed under an old one. */
  renamedTo: SkillRef | null;
  /** The same repo under its other names. */
  aliases: (SkillRef & { installs: number; isLive: boolean })[];
  /** Other repos with the same file. */
  forks: (SkillRef & { installs: number })[];
  /** Someone else's much more installed skill of the same name. */
  popularNamesake: SkillRef | null;
};

/** One change to a SKILL.md. */
export type SkillVersion = {
  versionId: string;
  changedAt: number;
  frontmatterVersion?: string;
  previousFrontmatterVersion?: string;
  descriptionBefore?: string;
  descriptionAfter?: string;
  descriptionChanged: boolean;
  /** A starting point rather than an edit. */
  isBaseline: boolean;
  /** Where the browser gets the raw file, frontmatter included. */
  contentUrl: string | null;
};

export type OrgListing = {
  repos: {
    repo: string;
    source: string;
    skillCount: number;
    totalInstalls: number;
  }[];
  totalSkillCount: number;
  totalInstalls: number;
};

export type CuratedOwner = {
  owner: string;
  skillCount: number;
  repoCount: number;
};
