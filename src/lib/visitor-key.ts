import "@tanstack/react-start/server-only";
import { createHmac } from "node:crypto";

/** The secret the key below is made with. Undefined when the Worker has none, and then
 *  nothing that is counted by visitor can run. `pnpm dev` has nobody to protect. */
export const visitorSecret = (): string | undefined =>
  process.env.REPO_MATCH_SECRET || (import.meta.env.DEV ? "dev" : undefined);

/**
 * The key the allowances of repo matching and /add are counted under: an HMAC of the
 * IP, so no address is stored. Pseudonymous rather than anonymous, since
 * whoever holds the secret can check an address against it.
 *
 * The IP is CF-Connecting-IP (src/server/repo-match.ts). Not
 * X-Real-IP or X-Forwarded-For: on Workers the visitor sets both.
 */
export function visitorKey(ip: string, secret: string): string {
  return createHmac("sha256", secret).update(normalizeIp(ip)).digest("hex");
}

/**
 * Collapse an IP to the unit one visitor controls: IPv4 whole, IPv6 to its
 * /64 (one connection gets a whole /64), mapped IPv4 unwrapped. Anything
 * unparseable is returned lowercased as-is.
 */
export function normalizeIp(ip: string): string {
  const raw = ip.trim().toLowerCase();
  if (!raw.includes(":")) return raw;

  // Drop a zone id (`fe80::1%eth0`).
  const addr = raw.split("%")[0];
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return mapped[1];

  const groups = expandIpv6(addr);
  if (!groups) return raw;
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/** The eight 16-bit groups of an IPv6 address, zero-padded, or null. */
function expandIpv6(addr: string): string[] | null {
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(missing).fill("0"), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0"));
}
