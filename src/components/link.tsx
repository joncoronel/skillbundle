import {
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Link as RouterLink } from "@tanstack/react-router";

/**
 * The app's link: TanStack Router's <Link> for an `href` string built at
 * runtime ("/owner/repo/skill?tab=x#y"), which is how every component here
 * makes its links (src/lib/skill-urls.ts and friends). The string is split into
 * the router's `to`, `search` and `hash`. External and protocol links
 * (https:, mailto:, //host) render a plain <a>.
 *
 * Paths aren't checked against the route tree, since they are built from
 * data. Preloading follows the router's default (`defaultPreload: "intent"`
 * in src/router.tsx): on hover, focus or touch.
 */

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  /** Runs when the router is about to handle the click (a plain left click,
   *  not ctrl/cmd/shift or a new tab). Calling `preventDefault` on its event
   *  cancels the navigation. */
  onNavigate?: (event: { preventDefault: () => void }) => void;
  /** Replace the current history entry instead of adding one (the router's
   *  `replace`). Ignored on external links. */
  replace?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLAnchorElement>;
};

function parseHref(href: string) {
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

export default function Link({
  href,
  onNavigate,
  replace,
  onClick,
  children,
  ref,
  ...rest
}: Props) {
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
  if (isExternal(href)) {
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
      to={to as never}
      search={search as never}
      hash={hash}
      replace={replace}
      onClick={handleClick}
      {...rest}
    >
      {children}
    </RouterLink>
  );
}
