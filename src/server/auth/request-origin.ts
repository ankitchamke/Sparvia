import "server-only";
import { ForbiddenError } from "./errors";

/**
 * Verifies same-origin guarantees on state-changing API routes by rejecting
 * cross-site `sec-fetch-site` headers and mismatched `Origin`/`Referer` hosts.
 */
export function assertSameOrigin(request: Request): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    throw new ForbiddenError("Cross-site mutation rejected", "INVALID_ORIGIN");
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const candidate = origin ?? referer;
  if (!candidate) {
    return;
  }

  const host = request.headers.get("host");
  let candidateHost: string;
  try {
    candidateHost = new URL(candidate).host;
  } catch {
    throw new ForbiddenError("Invalid request origin", "INVALID_ORIGIN");
  }

  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const allowedHosts = new Set<string>();
  if (host) allowedHosts.add(host);
  if (configuredUrl) {
    try {
      allowedHosts.add(new URL(configuredUrl).host);
    } catch {
      // Ignore malformed optional NEXT_PUBLIC_APP_URL during host check
    }
  }

  if (!allowedHosts.has(candidateHost)) {
    throw new ForbiddenError("Cross-origin mutation rejected", "INVALID_ORIGIN");
  }
}
