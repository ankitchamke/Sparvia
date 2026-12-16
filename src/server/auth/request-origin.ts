import "server-only";
import { ForbiddenError } from "./errors";

export class TrustedOriginError extends Error {
  readonly code = "TRUSTED_ORIGIN_UNCONFIGURED";
  readonly status = 500;

  constructor(message: string) {
    super(message);
    this.name = "TrustedOriginError";
  }
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Resolves the authoritative application origin for constructing shareable URLs.
 *
 * Uses configured `NEXT_PUBLIC_APP_URL` first and ignores `Host`/`X-Forwarded-Host`
 * proxy headers. Falls back to `request.url` only for unproxied local loopback
 * requests without conflicting `Host` or `X-Forwarded-Host` headers.
 */
export function resolveTrustedAppOrigin(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    let parsed: URL;
    try {
      parsed = new URL(configured);
    } catch {
      throw new TrustedOriginError(
        "Configured NEXT_PUBLIC_APP_URL must be a valid HTTP(S) origin",
      );
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      Boolean(parsed.username) ||
      Boolean(parsed.password)
    ) {
      throw new TrustedOriginError(
        "Configured NEXT_PUBLIC_APP_URL must be a valid HTTP(S) origin",
      );
    }
    return parsed.origin;
  }

  if (request.headers.get("x-forwarded-host")?.trim()) {
    throw new TrustedOriginError(
      "Trusted application origin requires NEXT_PUBLIC_APP_URL when served behind a proxy",
    );
  }

  let parsedRequestUrl: URL;
  try {
    parsedRequestUrl = new URL(request.url);
  } catch {
    throw new TrustedOriginError(
      "Trusted application origin could not be resolved",
    );
  }

  const hostHeader = request.headers.get("host")?.trim();
  if (
    (parsedRequestUrl.protocol !== "http:" &&
      parsedRequestUrl.protocol !== "https:") ||
    !LOOPBACK_HOSTNAMES.has(parsedRequestUrl.hostname) ||
    (hostHeader && hostHeader !== parsedRequestUrl.host)
  ) {
    throw new TrustedOriginError(
      "Trusted application origin requires NEXT_PUBLIC_APP_URL",
    );
  }

  return parsedRequestUrl.origin;
}

/**
 * Builds the scoped guest enquiry path (`/guest/[token]`) and full URL using
 * the resolved trusted application origin.
 */
export function buildGuestEnquiryLink(params: {
  request: Request;
  rawToken: string;
  env?: Record<string, string | undefined>;
}): { guestPath: string; guestUrl: string } {
  const origin = resolveTrustedAppOrigin(params.request, params.env);
  const guestPath = `/guest/${params.rawToken}`;
  return {
    guestPath,
    guestUrl: `${origin}${guestPath}`,
  };
}

/**
 * Builds the scoped guest reservation decision path (`/guest/reservations/[token]`)
 * and full URL using the resolved trusted application origin.
 */
export function buildGuestReservationLink(params: {
  request: Request;
  rawToken: string;
  env?: Record<string, string | undefined>;
}): { guestPath: string; guestUrl: string } {
  const origin = resolveTrustedAppOrigin(params.request, params.env);
  const guestPath = `/guest/reservations/${params.rawToken}`;
  return {
    guestPath,
    guestUrl: `${origin}${guestPath}`,
  };
}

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
