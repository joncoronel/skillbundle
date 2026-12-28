/**
 * Minimal REST client for our self-hosted Typesense (Railway), for the jobs Worker.
 * The browser searches with its own key (src/lib/search/typesense.ts), and only takes
 * the document type from here.
 *
 * Reads the jobs Worker's secrets and config. Never give these to the site's Worker:
 * the admin key can delete everything.
 *   TYPESENSE_HOST           e.g. "typesense-production-0c4a.up.railway.app"
 *   TYPESENSE_ADMIN_API_KEY  the admin key from Railway (full read/write)
 *   TYPESENSE_COLLECTION     "skills" in production. No default, because this can drop
 *                            and rewrite the collection visitors search.
 *
 * Railway fronts Typesense with HTTPS on 443, so host + https is all we need.
 */

// The separator set lives in a dependency-free shared leaf: the browser
// highlight renderer needs the same characters, and a value import of THIS
// module (the admin transport) would put it on the client bundle path.
import { NAME_TOKEN_SEPARATORS } from "../src/lib/search/token-separators";

interface TypesenseConfig {
  host: string;
  apiKey: string;
  collection: string;
}

function getTypesenseConfig(): TypesenseConfig {
  const host = process.env.TYPESENSE_HOST;
  const apiKey = process.env.TYPESENSE_ADMIN_API_KEY;
  if (!host || !apiKey) {
    throw new Error(
      "Typesense not configured: TYPESENSE_HOST or TYPESENSE_ADMIN_API_KEY is missing.",
    );
  }
  const collection = process.env.TYPESENSE_COLLECTION;
  if (!collection) throw new Error("TYPESENSE_COLLECTION is not set.");
  return { host, apiKey, collection };
}

class TypesenseError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "TypesenseError";
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  /** JSON body — stringified and sent as application/json. */
  json?: unknown;
  /** Raw body (e.g. JSONL for /import) — sent verbatim with `contentType`. */
  body?: string;
  contentType?: string;
  /** Extra query string (already-encoded), without the leading "?". */
  query?: string;
}

/**
 * Low-level request against the Typesense REST API. Returns the parsed JSON
 * for JSON responses, or the raw text for JSONL endpoints (/import), which the
 * caller parses line-by-line.
 */
async function tsRequest(
  path: string,
  opts: RequestOptions = {},
): Promise<{ text: string; json: <T>() => T }> {
  const { host, apiKey } = getTypesenseConfig();
  const url = `https://${host}${path}${opts.query ? `?${opts.query}` : ""}`;

  const headers: Record<string, string> = { "X-TYPESENSE-API-KEY": apiKey };
  let body: string | undefined;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.body !== undefined) {
    headers["Content-Type"] = opts.contentType ?? "text/plain";
    body = opts.body;
  }

  const res = await fetch(url, { method: opts.method ?? "GET", headers, body });
  const text = await res.text();
  if (!res.ok) {
    throw new TypesenseError(
      res.status,
      `Typesense ${res.status} on ${opts.method ?? "GET"} ${path}: ${text.slice(0, 300)}`,
    );
  }
  return { text, json: <T>() => JSON.parse(text) as T };
}

// ---------------------------------------------------------------------------
// Collection schema
// ---------------------------------------------------------------------------

interface TypesenseField {
  name: string;
  type: string;
  facet?: boolean;
  optional?: boolean;
  index?: boolean;
  sort?: boolean;
  /** Extra characters (besides space/newline) that split text into tokens. */
  token_separators?: string[];
}

/**
 * The `skills` collection schema. Mirrors the queryable subset of the
 * `skills` table. Field roles:
 *   - search:   name, description
 *   - filters:  source, curatedOwner, isOfficial, isDuplicate,
 *               hasContentFetchError, worstAuditStatus, worstAuditRiskLevel
 *   - facets:   installs (range buckets) + all the filter fields above
 *   - sorts:    installs (default), momentum7d/30d, contentUpdatedAt
 *   - display:  skillId, installRank, copyCount (index:false = stored, not queryable)
 *
 * momentum* and contentUpdatedAt are there for sorts we don't have yet, and nothing
 * fills them.
 */
const FIELDS = [
  { name: "name", type: "string" },
  { name: "description", type: "string", optional: true },
  { name: "source", type: "string", facet: true },
  // Publisher (the "owner" of "owner/repo"), derived from source at sync.
  // Faceted so the Publisher picker can typeahead + count. optional so the
  // field can be added to an existing collection without a destructive reset;
  // the sync always populates it, so filtering/faceting never skips a doc.
  { name: "owner", type: "string", facet: true, optional: true },
  { name: "skillId", type: "string", index: false, optional: true },
  { name: "installs", type: "int32", facet: true },
  { name: "installRank", type: "int32", index: false, optional: true },
  { name: "curatedOwner", type: "string", facet: true, optional: true },
  { name: "isOfficial", type: "bool", facet: true },
  // True for skills added straight from GitHub (not on skills.sh). Faceted
  // so the "Hide GitHub-only skills" filter can exclude them. optional so
  // docs indexed before a backfill don't fail import.
  //
  // DEPLOY NOTE: these fields only apply at collection CREATE time
  // (ensureCollection is create-if-missing; there is no alter path in this
  // codebase). A pre-existing collection doesn't know the field, and a
  // filter_by on a schema-missing field is a Typesense request error — the
  // filter breaks outright, it doesn't just under-match. Adding a field
  // therefore requires a rebuild (jobs/src/rebuild-search.ts), BEFORE the
  // site that uses the field deploys.
  { name: "isGitHubOnly", type: "bool", facet: true, optional: true },
  { name: "isDuplicate", type: "bool", facet: true },
  { name: "hasContentFetchError", type: "bool", facet: true },
  { name: "worstAuditStatus", type: "string", facet: true, optional: true },
  {
    name: "worstAuditRiskLevel",
    type: "string",
    facet: true,
    optional: true,
  },
  { name: "copyCount", type: "int32", index: false, optional: true },
  // Category keys, omitted on untagged docs.
  { name: "tags", type: "string[]", facet: true, optional: true },
  // Forward-declared sorts, not filled yet.
  { name: "momentum7d", type: "int32", optional: true },
  { name: "momentum30d", type: "int32", optional: true },
  { name: "contentUpdatedAt", type: "int64", optional: true },
  // Mark-and-sweep stamp: every sync run sets this to its start time on each
  // upserted doc; the sweep then deletes docs left with an older stamp (rows
  // that dropped out of the non-delisted set since the last run). Typesense
  // SKIPS docs missing a filtered field, so a doc without the stamp would be
  // permanently unsweepable — the sync stamps every doc unconditionally, and
  // any legacy doc indexed before this field existed self-heals on the next
  // full sync (upserts replace whole docs) as long as it's still live; a
  // dead unstamped doc would need a rebuild to clear.
  { name: "syncedAt", type: "int64", optional: true },
] as const satisfies readonly TypesenseField[];

function skillsCollectionSchema(name: string) {
  return {
    name,
    fields: FIELDS,
    // Collection-level (NOT field-level): this way the separators apply to both
    // indexing AND query tokenization, so a query like "vercel-compo" splits
    // into ["vercel", "compo"] and matches the split index tokens. Field-level
    // only splits the index, leaving the hyphenated query as one dead token.
    token_separators: NAME_TOKEN_SEPARATORS,
    // Used when a search specifies no sort_by. installs is required + numeric.
    default_sorting_field: "installs",
  };
}

/**
 * The document we push. The browser's `SkillHit` (src/lib/search/typesense.ts) derives
 * from it. Its fields must match FIELDS above, which the check below enforces.
 */
export type TypesenseSkillDoc = {
  /** `${source}::${skillId}` */
  id: string;
  name: string;
  description?: string;
  source: string;
  /** Publisher slug: the part before "/" in source. */
  owner: string;
  skillId: string;
  installs: number;
  installRank?: number;
  curatedOwner?: string;
  isOfficial: boolean;
  isGitHubOnly: boolean;
  isDuplicate: boolean;
  hasContentFetchError: boolean;
  worstAuditStatus?: string;
  worstAuditRiskLevel?: string;
  copyCount?: number;
  tags?: string[];
  momentum7d?: number;
  momentum30d?: number;
  contentUpdatedAt?: number;
  syncedAt?: number;
};

/**
 * Fails the type check when the document and FIELDS name different fields, or when
 * the document may leave out one that FIELDS requires. Both would otherwise go wrong
 * in production: Typesense stores a field it doesn't know without indexing it, so
 * every filter on it quietly matches nothing, and it refuses a document that is
 * missing a required one. Types aren't compared.
 */
type SchemaField = (typeof FIELDS)[number];
type RequiredField = Exclude<SchemaField, { optional: true }>["name"];
type DocField = Exclude<keyof TypesenseSkillDoc, "id">;
type Same<A, B> = [A, B] extends [B, A] ? true : never;
const _sameFields: Same<SchemaField["name"], DocField> = true;
const _requiredAreThere: undefined extends TypesenseSkillDoc[RequiredField]
  ? never
  : true = true;
void _sameFields;
void _requiredAreThere;

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

async function collectionExists(name: string): Promise<boolean> {
  try {
    await tsRequest(`/collections/${encodeURIComponent(name)}`);
    return true;
  } catch (e) {
    if (e instanceof TypesenseError && e.status === 404) return false;
    throw e;
  }
}

/** Create the collection if it doesn't exist. Returns true if created. */
export async function ensureCollection(): Promise<{
  created: boolean;
  name: string;
}> {
  const { collection } = getTypesenseConfig();
  if (await collectionExists(collection))
    return { created: false, name: collection };
  await tsRequest("/collections", {
    method: "POST",
    json: skillsCollectionSchema(collection),
  });
  return { created: true, name: collection };
}

/** Drop the collection (for a clean rebuild). No-op if it doesn't exist. */
export async function dropCollection(): Promise<void> {
  const { collection } = getTypesenseConfig();
  try {
    await tsRequest(`/collections/${encodeURIComponent(collection)}`, {
      method: "DELETE",
    });
  } catch (e) {
    if (e instanceof TypesenseError && e.status === 404) return;
    throw e;
  }
}

/**
 * Bulk upsert documents via the /import endpoint (JSONL). Returns the count of
 * failed rows plus their error lines (Typesense reports per-document success in
 * the JSONL response; a 200 overall can still contain individual failures).
 */
export async function importDocuments(docs: TypesenseSkillDoc[]): Promise<{
  imported: number;
  failed: number;
  errors: string[];
  failedIds: string[];
}> {
  if (docs.length === 0)
    return { imported: 0, failed: 0, errors: [], failedIds: [] };
  const { collection } = getTypesenseConfig();
  const jsonl = docs.map((d) => JSON.stringify(d)).join("\n");
  const { text } = await tsRequest(
    `/collections/${encodeURIComponent(collection)}/documents/import`,
    {
      method: "POST",
      body: jsonl,
      contentType: "text/plain",
      query: "action=upsert",
    },
  );
  // The /import response is JSONL with one result line PER INPUT DOC, in input
  // order — so line i corresponds to docs[i]. That lets us recover the id of
  // each failed doc, which the sweep needs to protect live-but-failing docs
  // (they keep their old syncedAt stamp) from deletion.
  let failed = 0;
  const errors: string[] = [];
  const failedIds: string[] = [];
  const lines = text.split("\n").filter((l) => l);
  for (let i = 0; i < lines.length; i++) {
    const result = JSON.parse(lines[i]) as { success: boolean; error?: string };
    if (!result.success) {
      failed++;
      failedIds.push(docs[i].id);
      if (errors.length < 5 && result.error) errors.push(result.error);
    }
  }
  return { imported: docs.length - failed, failed, errors, failedIds };
}

/**
 * Delete every document matching a Typesense `filter_by` expression.
 * Returns the number of documents removed. Search-index.ts uses it
 * to remove skills that left the catalog.
 */
export async function deleteByFilter(filterBy: string): Promise<number> {
  const { collection } = getTypesenseConfig();
  const { json } = await tsRequest(
    `/collections/${encodeURIComponent(collection)}/documents`,
    { method: "DELETE", query: `filter_by=${encodeURIComponent(filterBy)}` },
  );
  return json<{ num_deleted: number }>().num_deleted;
}
