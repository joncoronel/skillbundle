// `next/cache` has no meaning here: whole pages are cached by Workers Cache
// (see the route `headers()`), not individual functions. These keep the
// existing loaders importable; `'use cache'` directives are plain strings.
/* eslint-disable @typescript-eslint/no-unused-vars */
export function cacheLife(...args: unknown[]): void {}
export function cacheTag(...args: unknown[]): void {}
export function revalidateTag(...args: unknown[]): void {}
