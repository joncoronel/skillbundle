import {
  forwardRef,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Link as RouterLink } from "@tanstack/react-router";

// `next/link` on TanStack Router. Takes Next's `href` (a string or a
// `{ pathname, query, hash }` object) and hands TanStack its `to`, `search` and
// `hash`. External and protocol links render a plain <a>.

type UrlObject = {
  pathname?: string;
  query?: Record<string, string | number | boolean | undefined>;
  hash?: string;
};

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string | UrlObject;
  prefetch?: boolean | "auto" | null;
  replace?: boolean;
  scroll?: boolean;
  /** Next's onNavigate: runs when the router is about to handle the click (a
   *  plain left click, not ctrl/cmd/shift or a new tab). Calling
   *  `preventDefault` on its event cancels the navigation. */
  onNavigate?: (event: { preventDefault: () => void }) => void;
  children?: ReactNode;
};

function parseHref(href: string | UrlObject) {
  if (typeof href !== "string") {
    const search: Record<string, string> = {};
    for (const [k, v] of Object.entries(href.query ?? {})) {
      if (v !== undefined) search[k] = String(v);
    }
    return {
      to: href.pathname ?? ".",
      search,
      hash: href.hash?.replace(/^#/, ""),
    };
  }
  const hashAt = href.indexOf("#");
  const hash = hashAt >= 0 ? href.slice(hashAt + 1) : undefined;
  const beforeHash = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const queryAt = beforeHash.indexOf("?");
  const to = queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash;
  const search =
    queryAt >= 0
      ? Object.fromEntries(new URLSearchParams(beforeHash.slice(queryAt + 1)))
      : {};
  return { to: to || ".", search, hash };
}

const isExternal = (href: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href);

const Link = forwardRef<HTMLAnchorElement, Props>(function Link(
  { href, prefetch, replace, scroll, onNavigate, onClick, children, ...rest },
  ref,
) {
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (!onNavigate || e.defaultPrevented) return;
    const opensElsewhere =
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      (rest.target !== undefined && rest.target !== "_self");
    if (opensElsewhere) return;
    onNavigate({ preventDefault: () => e.preventDefault() });
  };
  if (typeof href === "string" && isExternal(href)) {
    return (
      <a ref={ref} href={href} onClick={handleClick} {...rest}>
        {children}
      </a>
    );
  }
  const { to, search, hash } = parseHref(href);
  return (
    <RouterLink
      ref={ref}
      // String paths aren't checked against the route tree here; the shared
      // components build hrefs at runtime.
      to={to as never}
      search={search as never}
      hash={hash}
      replace={replace}
      resetScroll={scroll !== false}
      preload={prefetch === false ? false : undefined}
      onClick={handleClick}
      {...rest}
    >
      {children}
    </RouterLink>
  );
});

export default Link;

/** Next's per-link pending state. Not wired up yet: always idle. */
export function useLinkStatus() {
  return { pending: false };
}
