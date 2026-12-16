import "server-only";
import { createHash, randomBytes } from "node:crypto";

export const GUEST_TOKEN_BYTE_LENGTH = 32;
export const CANONICAL_GUEST_TOKEN_LENGTH = 43;
export const GUEST_TOKEN_HASH_HEX_LENGTH = 64;
export const GUEST_ENQUIRY_TOKEN_MAX_TTL_MS = 24 * 60 * 60 * 1000;

export const GUEST_TOKEN_PURPOSES = [
  "enquiry_response",
  "reservation_decision",
] as const;

export type GuestTokenPurpose = (typeof GUEST_TOKEN_PURPOSES)[number];

const CANONICAL_BASE64URL_43_REGEX = /^[A-Za-z0-9_-]{43}$/;

/**
 * Generates a 256-bit (32-byte) cryptographically random opaque token encoded
 * as canonical unpadded URL-safe Base64 (43 characters).
 */
export function generateGuestToken(): string {
  return randomBytes(GUEST_TOKEN_BYTE_LENGTH).toString("base64url");
}

/**
 * Validates that an untrusted input is strictly a canonical 43-character
 * unpadded base64url encoding of exactly 32 bytes (rejecting padding, invalid
 * characters, excessive length, and non-zero trailing unused bits).
 */
export function isCanonicalGuestToken(rawToken: unknown): rawToken is string {
  if (typeof rawToken !== "string") {
    return false;
  }
  if (rawToken.length !== CANONICAL_GUEST_TOKEN_LENGTH) {
    return false;
  }
  if (!CANONICAL_BASE64URL_43_REGEX.test(rawToken)) {
    return false;
  }

  const decoded = Buffer.from(rawToken, "base64url");
  if (decoded.length !== GUEST_TOKEN_BYTE_LENGTH) {
    return false;
  }

  return decoded.toString("base64url") === rawToken;
}

/**
 * Parses an untrusted guest token and returns the canonical string or null.
 */
export function parseCanonicalGuestToken(rawToken: unknown): string | null {
  return isCanonicalGuestToken(rawToken) ? rawToken : null;
}

/**
 * Computes the lowercase hex SHA-256 digest of a validated canonical guest
 * token. Fails closed without ever echoing the raw token in error messages.
 */
export function hashGuestToken(rawToken: string): string {
  if (!isCanonicalGuestToken(rawToken)) {
    throw new Error("Invalid canonical guest token format");
  }
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Generates a fresh opaque guest token alongside its SHA-256 storage hash.
 * Callers must return `rawToken` only once at the issuance boundary and
 * persist only `tokenHash`.
 */
export function generateGuestTokenPair(): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = generateGuestToken();
  return {
    rawToken,
    tokenHash: hashGuestToken(rawToken),
  };
}

/**
 * Computes the effective expiry for an enquiry-response guest token using
 * the authoritative server clock: the earlier of `now + 24 hours` and
 * `enquiryExpiresAt`. Returns `null` if no positive lifetime remains.
 */
export function computeEnquiryTokenExpiry(
  now: Date,
  enquiryExpiresAt: Date,
): Date | null {
  const nowMs = now.getTime();
  const enquiryExpMs = enquiryExpiresAt.getTime();
  if (Number.isNaN(nowMs) || Number.isNaN(enquiryExpMs)) {
    return null;
  }

  const maxTokenExpMs = nowMs + GUEST_ENQUIRY_TOKEN_MAX_TTL_MS;
  const effectiveMs = Math.min(maxTokenExpMs, enquiryExpMs);

  if (effectiveMs <= nowMs) {
    return null;
  }

  return new Date(effectiveMs);
}

/**
 * Computes the effective expiry for a `reservation_decision` guest token.
 * Strictly capped at `reservationDecisionDeadline` without substituting
 * `enquiryExpiresAt` or silently extending supplier offer validity.
 */
export function computeReservationTokenExpiry(
  now: Date,
  decisionDeadline: Date,
): Date | null {
  const nowMs = now.getTime();
  const deadlineMs = decisionDeadline.getTime();
  if (Number.isNaN(nowMs) || Number.isNaN(deadlineMs)) {
    return null;
  }
  return deadlineMs > nowMs ? new Date(deadlineMs) : null;
}
