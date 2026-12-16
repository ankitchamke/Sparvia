import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  CANONICAL_GUEST_TOKEN_LENGTH,
  computeEnquiryTokenExpiry,
  generateGuestToken,
  generateGuestTokenPair,
  GUEST_ENQUIRY_TOKEN_MAX_TTL_MS,
  GUEST_TOKEN_BYTE_LENGTH,
  GUEST_TOKEN_HASH_HEX_LENGTH,
  GUEST_TOKEN_PURPOSES,
  hashGuestToken,
  isCanonicalGuestToken,
  parseCanonicalGuestToken,
} from "@/server/auth/guest-tokens";
import { UnauthenticatedError } from "@/server/auth/errors";
import {
  GUEST_TOKEN_SECURITY_HEADERS,
  GuestTokenError,
} from "@/server/services/guest-tokens";

const mockAuth = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({
  auth: () => mockAuth(),
}));

vi.mock("server-only", () => ({}));

describe("Guest token cryptography and canonical validation", () => {
  // Canonical 43-char base64url encoding of 32 zero bytes ("A" repeated 43 times)
  const canonicalAllZeroToken = "A".repeat(43);

  it("generates canonical 256-bit URL-safe tokens without padding and pairs them with SHA-256 hex hashes", () => {
    const token = generateGuestToken();
    expect(token).toHaveLength(CANONICAL_GUEST_TOKEN_LENGTH);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(token).not.toContain("=");
    expect(token).not.toContain("+");
    expect(token).not.toContain("/");
    expect(isCanonicalGuestToken(token)).toBe(true);
    expect(Buffer.from(token, "base64url")).toHaveLength(
      GUEST_TOKEN_BYTE_LENGTH,
    );

    const pair = generateGuestTokenPair();
    expect(isCanonicalGuestToken(pair.rawToken)).toBe(true);
    expect(pair.tokenHash).toHaveLength(GUEST_TOKEN_HASH_HEX_LENGTH);
    expect(pair.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(pair.tokenHash).toBe(hashGuestToken(pair.rawToken));
    expect(pair.rawToken).not.toBe(token);
  });

  it("produces deterministic SHA-256 hashes independently of random token generation", () => {
    const expectedHash = createHash("sha256")
      .update(canonicalAllZeroToken, "utf8")
      .digest("hex");
    expect(hashGuestToken(canonicalAllZeroToken)).toBe(expectedHash);
    expect(hashGuestToken(canonicalAllZeroToken)).toBe(expectedHash);
    expect(hashGuestToken(canonicalAllZeroToken)).toHaveLength(64);
  });

  it("rejects empty, malformed, oversized, non-URL-safe, and noncanonical token encodings without echoing inputs", () => {
    // Empty and non-string
    expect(isCanonicalGuestToken("")).toBe(false);
    expect(isCanonicalGuestToken(null)).toBe(false);
    expect(isCanonicalGuestToken(undefined)).toBe(false);
    expect(isCanonicalGuestToken(12345)).toBe(false);
    expect(parseCanonicalGuestToken("")).toBeNull();

    // Wrong length & oversized
    expect(isCanonicalGuestToken("A".repeat(42))).toBe(false);
    expect(isCanonicalGuestToken("A".repeat(44))).toBe(false);
    expect(isCanonicalGuestToken("A".repeat(512))).toBe(false);

    // Non-URL-safe characters and base64 padding
    expect(isCanonicalGuestToken(`${"A".repeat(42)}+`)).toBe(false);
    expect(isCanonicalGuestToken(`${"A".repeat(42)}/`)).toBe(false);
    expect(isCanonicalGuestToken(`${"A".repeat(42)}=`)).toBe(false);
    expect(isCanonicalGuestToken(` ${"A".repeat(42)}`)).toBe(false);

    // Noncanonical 43rd character ('B' sets trailing unused padding bit in 256-bit base64url)
    const nonCanonical = `${"A".repeat(42)}B`;
    expect(Buffer.from(nonCanonical, "base64url")).toHaveLength(32);
    expect(isCanonicalGuestToken(nonCanonical)).toBe(false);
    expect(parseCanonicalGuestToken(nonCanonical)).toBeNull();

    let errMessage = "";
    try {
      hashGuestToken(nonCanonical);
    } catch (err) {
      errMessage = err instanceof Error ? err.message : String(err);
    }
    expect(errMessage).toBe("Invalid canonical guest token format");
    expect(errMessage).not.toContain(nonCanonical);
  });

  it("enforces 24-hour maximum lifetime and enquiry expiry boundaries", () => {
    const now = new Date("2026-12-14T00:00:00.000Z");

    // Enquiry expires sooner than 24h -> bounded by enquiry expiry
    const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    expect(computeEnquiryTokenExpiry(now, twoHoursLater)?.toISOString()).toBe(
      twoHoursLater.toISOString(),
    );

    // Enquiry expires after 24h -> capped at exactly 24h
    const fortyEightHoursLater = new Date(now.getTime() + 48 * 60 * 60 * 1000);
    expect(
      computeEnquiryTokenExpiry(now, fortyEightHoursLater)?.getTime(),
    ).toBe(now.getTime() + GUEST_ENQUIRY_TOKEN_MAX_TTL_MS);

    // Exact boundary: 1ms remaining is valid, 0ms or negative is null
    const oneMsLater = new Date(now.getTime() + 1);
    expect(computeEnquiryTokenExpiry(now, oneMsLater)?.getTime()).toBe(
      oneMsLater.getTime(),
    );
    expect(computeEnquiryTokenExpiry(now, now)).toBeNull();
    expect(
      computeEnquiryTokenExpiry(now, new Date(now.getTime() - 1)),
    ).toBeNull();
    expect(computeEnquiryTokenExpiry(now, new Date("invalid"))).toBeNull();
  });

  it("preserves token-purpose discrimination, HTTP security headers, and fail-closed session auth", async () => {
    expect(GUEST_TOKEN_PURPOSES).toEqual([
      "enquiry_response",
      "reservation_decision",
    ]);
    expect(GUEST_TOKEN_SECURITY_HEADERS).toEqual({
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    });

    const err = new GuestTokenError(410, "GUEST_LINK_REVOKED", "Revoked");
    expect(err.status).toBe(410);
    expect(err.code).toBe("GUEST_LINK_REVOKED");

    mockAuth.mockReset();
    mockAuth.mockResolvedValue({ userId: null });
    const { issueEnquiryGuestTokenForAuthenticatedUser } = await import(
      "@/server/services/guest-tokens"
    );
    await expect(
      issueEnquiryGuestTokenForAuthenticatedUser(
        "00000000-0000-4000-8000-000000000001",
      ),
    ).rejects.toBeInstanceOf(UnauthenticatedError);
  });
});
