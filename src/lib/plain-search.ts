/**
 * Search params as plain strings, the way Next and the browser treat them.
 *
 * TanStack Router's default parser JSON-decodes each value (`?page=2` becomes
 * the number 2, `?x=true` a boolean) and its serializer JSON-encodes values
 * that would otherwise be ambiguous, writing `?page=%222%22`. This app's URL
 * state is owned by nuqs (lib/explorer-url-state.ts and friends), which
 * expects strings, and its shared URLs must keep their Next-era shape. So
 * the router reads and writes plain strings instead. A key repeated in the
 * URL becomes an array, as URLSearchParams.getAll would return it.
 *
 * Written with nuqs's `renderQueryString`, not URLSearchParams.toString:
 * the latter escapes `,` `/` `:`, so the router rewrote a shared
 * `/compare?skills=a/b:c,d/e:f` into `%2C`/`%2F`/`%3A` form on load. Same
 * link, two spellings, two cache entries. nuqs's encoding is what Next wrote.
 */
import { renderQueryString } from "nuqs/adapters/custom";

export function parsePlainSearch(searchStr: string): Record<string, unknown> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(searchStr)) {
    const prev = out[key];
    out[key] =
      prev === undefined
        ? value
        : Array.isArray(prev)
          ? [...prev, value]
          : [prev, value];
  }
  return out;
}

export function stringifyPlainSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null) continue;
    for (const v of Array.isArray(value) ? value : [value]) {
      params.append(key, typeof v === "string" ? v : JSON.stringify(v));
    }
  }
  return renderQueryString(params);
}
