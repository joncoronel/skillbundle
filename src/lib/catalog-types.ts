/** What the site's pages get from the database. Only the fields the pages use. */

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
  /** Its main category, a key of `CATEGORY_LABELS`. */
  category?: string;
};

/** A row in Hot or Trending. */
export type LeaderboardRow = SkillListRow & {
  hotChange?: number;
  hotInstallsYesterday?: number;
  trendingInstalls?: number;
};

/** 30 of the most installed skills, and where the next 30 start. */
export type PopularPage = {
  page: SkillListRow[];
  isDone: boolean;
  continueCursor: string;
};

/** A skill's count, and what it was on each day we recorded. */
export type SkillInsights = {
  /** null for a skill we don't have: show a dash rather than a zero. */
  installs: number | null;
  installRank: number | null;
  /** When its file last changed, null when we haven't seen it change. */
  contentUpdatedAt: number | null;
  /** Oldest first. */
  snapshots: { day: string; installs: number }[];
};

export type CompareInsights = {
  skills: (SkillRef & SkillInsights & { name: string; installs: number })[];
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
  worstAuditStatus?: string;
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
  /** The most any one skill has. */
  topInstalls: number;
};

export type CuratedOwner = {
  owner: string;
  skillCount: number;
  repoCount: number;
};
