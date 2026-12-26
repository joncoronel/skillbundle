/** Where a raw SKILL.md is kept in R2. The hash is the SHA-256 of its bytes, so
 *  identical files share one object and its content never changes. */
export const versionFileKey = (hash: string) => `versions/${hash}`;
