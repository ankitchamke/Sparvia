import "server-only";
import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  workspaces,
} from "@/db/schema";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import {
  computeEnquiryTokenExpiry,
  generateGuestTokenPair,
  hashGuestToken,
  parseCanonicalGuestToken,
} from "@/server/auth/guest-tokens";
import { assertPermission } from "@/server/auth/permissions";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import {
  type AuthorisedWorkspaceContext,
  requireAuthorisedContext,
} from "@/server/auth/workspace";

const UuidSchema = z.string().uuid();

export type SparviaTransaction = Parameters<
  Parameters<SparviaDatabase["transaction"]>[0]
>[0];

export const GUEST_TOKEN_SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;

export const ACTIVE_ENQUIRY_INCIDENT_STATUSES = [
  "sourcing",
  "review",
  "reservation_pending",
] as const;

export const ACTIVE_ENQUIRY_ISSUANCE_STATUSES = [
  "prepared",
  "awaiting_response",
] as const;

export type GuestTokenHttpStatus = 400 | 404 | 409 | 410;

export class GuestTokenError extends Error {
  readonly status: GuestTokenHttpStatus;
  readonly code: string;

  constructor(status: GuestTokenHttpStatus, code: string, message: string) {
    super(message);
    this.name = "GuestTokenError";
    this.status = status;
    this.code = code;
  }
}

export interface IssueEnquiryGuestTokenOptions {
  now?: Date;
  /** Test-only fault-injection hook after revoking old tokens and before inserting replacement. */
  afterRevokeBeforeInsert?: () => Promise<void> | void;
}

export interface IssuedEnquiryGuestTokenResult {
  token: string;
  tokenId: string;
  enquiryId: string;
  incidentId: string;
  supplierBusinessId: string;
  expiresAt: Date;
  isReplacement: boolean;
  revokedPreviousCount: number;
}

export interface RevokeEnquiryGuestTokensParams {
  workspaceId: string;
  incidentId: string;
  enquiryId: string;
  actorType: "operator" | "system";
  actorId: string;
  reason: string;
  now?: Date;
}

export interface RevokeEnquiryGuestTokensOptions {
  now?: Date;
  reason?: string;
}

export interface RevokedEnquiryGuestTokensResult {
  enquiryId: string;
  incidentId: string;
  revokedCount: number;
  revokedTokenIds: string[];
}

export type GuestTokenInvalidReason =
  | "malformed_token"
  | "not_found"
  | "wrong_purpose"
  | "inconsistent_scope"
  | "workspace_archived"
  | "inactive_business"
  | "revoked"
  | "incident_closed"
  | "enquiry_cancelled"
  | "expired";

export interface ValidatedGuestEnquiryContext {
  tokenId: string;
  workspaceId: string;
  incidentId: string;
  incidentReference: string;
  enquiryId: string;
  supplierBusinessId: string;
  supplierName: string;
  requestingBusinessName: string;
  enquiryStatus: "prepared" | "awaiting_response";
  enquiryExpiresAt: Date;
  tokenExpiresAt: Date;
}

export interface MinimalSubmittedEnquiryContext {
  tokenId: string;
  workspaceId: string;
  incidentId: string;
  incidentReference: string;
  enquiryId: string;
  supplierBusinessId: string;
  supplierName: string;
  requestingBusinessName: string;
  respondedAt: Date | null;
  responseKind: "exact" | "alternative" | "unavailable" | null;
}

export type GuestEnquiryTokenValidationResult =
  | {
      status: "active";
      canRespond: true;
      context: ValidatedGuestEnquiryContext;
    }
  | {
      status: "already_submitted";
      canRespond: false;
      context: MinimalSubmittedEnquiryContext;
    }
  | {
      status: "invalid";
      canRespond: false;
      reason: GuestTokenInvalidReason;
    };

export interface ValidateEnquiryGuestTokenOptions {
  now?: Date;
}

export interface LockedEnquiryTokenContext {
  tokenId: string;
  workspaceId: string;
  incidentId: string;
  incidentReference: string;
  enquiryId: string;
  supplierBusinessId: string;
  supplierName: string;
  enquiryStatus: "prepared" | "awaiting_response";
  enquiryExpiresAt: Date;
  tokenExpiresAt: Date;
  acceptAlternatives: boolean;
  evaluatedAt: Date;
}

export interface LockEnquiryTokenForMutationParams {
  rawToken: unknown;
  expectedWorkspaceId?: string;
  expectedEnquiryId?: string;
  now?: Date;
}

export interface ConsumedEnquiryTokenResult {
  tokenId: string;
  workspaceId: string;
  incidentId: string;
  enquiryId: string;
  supplierBusinessId: string;
  usedAt: Date;
}

function isIncidentAcceptingEnquiry(status: string): boolean {
  return (ACTIVE_ENQUIRY_INCIDENT_STATUSES as readonly string[]).includes(
    status,
  );
}

function isEnquiryOpenForIssuance(status: string): status is "prepared" | "awaiting_response" {
  return (ACTIVE_ENQUIRY_ISSUANCE_STATUSES as readonly string[]).includes(
    status,
  );
}

function mapInvalidReasonToGuestTokenError(
  reason: GuestTokenInvalidReason,
): GuestTokenError {
  switch (reason) {
    case "malformed_token":
      return new GuestTokenError(
        400,
        "INVALID_TOKEN_FORMAT",
        "Guest enquiry link format is invalid",
      );
    case "not_found":
    case "wrong_purpose":
    case "inconsistent_scope":
    case "workspace_archived":
    case "inactive_business":
      return new GuestTokenError(
        404,
        "GUEST_LINK_UNAVAILABLE",
        "Guest enquiry link is unavailable",
      );
    case "revoked":
      return new GuestTokenError(
        410,
        "GUEST_LINK_REVOKED",
        "Guest enquiry link has been revoked",
      );
    case "expired":
      return new GuestTokenError(
        410,
        "GUEST_LINK_EXPIRED",
        "Guest enquiry link has expired",
      );
    case "incident_closed":
      return new GuestTokenError(
        409,
        "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
        "This emergency request is no longer accepting responses",
      );
    case "enquiry_cancelled":
      return new GuestTokenError(
        409,
        "ENQUIRY_CANCELLED",
        "This enquiry has been cancelled",
      );
  }
}

/**
 * Issues or safely replaces a scoped `enquiry_response` guest token inside an
 * active caller-owned PostgreSQL transaction.
 *
 * Canonical lock order: `incidents` (FOR UPDATE) -> `enquiries` (FOR UPDATE)
 * -> active `guest_tokens` (FOR UPDATE).
 *
 * Preserves enquiry status, `sharedAt`, and `expiresAt` without simulating
 * delivery or supplier interaction.
 */
export async function issueEnquiryGuestTokenInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  options: IssueEnquiryGuestTokenOptions = {},
): Promise<IssuedEnquiryGuestTokenResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedEnquiryId = UuidSchema.safeParse(enquiryId);
  if (!parsedEnquiryId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const [scopeMeta] = await tx
    .select({
      enquiryId: enquiries.id,
      incidentId: enquiries.incidentId,
    })
    .from(enquiries)
    .innerJoin(
      incidents,
      and(
        eq(enquiries.workspaceId, incidents.workspaceId),
        eq(enquiries.incidentId, incidents.id),
      ),
    )
    .where(
      and(
        eq(enquiries.id, parsedEnquiryId.data),
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .limit(1);

  if (!scopeMeta) {
    throw new NotFoundError("Enquiry not found");
  }

  // Canonical lock order 1: incidents row
  const [lockedIncident] = await tx
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      status: incidents.status,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, scopeMeta.incidentId),
        eq(incidents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedIncident) {
    throw new NotFoundError("Enquiry not found");
  }

  // Canonical lock order 2: enquiries row
  const [lockedEnquiry] = await tx
    .select({
      id: enquiries.id,
      workspaceId: enquiries.workspaceId,
      incidentId: enquiries.incidentId,
      supplierBusinessId: enquiries.supplierBusinessId,
      status: enquiries.status,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, scopeMeta.enquiryId),
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(enquiries.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedEnquiry) {
    throw new NotFoundError("Enquiry not found");
  }

  const [workspaceRow] = await tx
    .select({
      id: workspaces.id,
      archivedAt: workspaces.archivedAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  const businessRows = await tx
    .select({
      id: businesses.id,
      active: businesses.active,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        inArray(businesses.id, [
          lockedIncident.requestingBusinessId,
          lockedEnquiry.supplierBusinessId,
        ]),
      ),
    );

  const requestingBiz = businessRows.find(
    (b) => b.id === lockedIncident.requestingBusinessId,
  );
  const supplierBiz = businessRows.find(
    (b) => b.id === lockedEnquiry.supplierBusinessId,
  );

  if (
    !workspaceRow ||
    workspaceRow.archivedAt !== null ||
    !requestingBiz ||
    !requestingBiz.active
  ) {
    throw new ForbiddenError(
      "Active workspace and requesting business required to issue guest tokens",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  if (!supplierBiz || !supplierBiz.active) {
    throw new GuestTokenError(
      409,
      "INACTIVE_SUPPLIER_BUSINESS",
      "Inactive supplier business cannot receive a guest link",
    );
  }

  if (!isIncidentAcceptingEnquiry(lockedIncident.status)) {
    throw new GuestTokenError(
      409,
      "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
      "Incident is not open for supplier enquiry links",
    );
  }

  if (
    lockedEnquiry.status === "responded" ||
    lockedEnquiry.respondedAt !== null
  ) {
    throw new GuestTokenError(
      409,
      "ENQUIRY_ALREADY_RESPONDED",
      "Supplier has already responded to this enquiry",
    );
  }

  if (lockedEnquiry.status === "cancelled") {
    throw new GuestTokenError(
      409,
      "ENQUIRY_CANCELLED",
      "Cancelled enquiry cannot receive a guest link",
    );
  }

  const now = options.now ?? new Date();

  if (
    lockedEnquiry.status === "expired" ||
    !isEnquiryOpenForIssuance(lockedEnquiry.status)
  ) {
    throw new GuestTokenError(
      410,
      "ENQUIRY_EXPIRED",
      "Expired enquiry cannot receive a guest link",
    );
  }

  const effectiveExpiresAt = computeEnquiryTokenExpiry(
    now,
    lockedEnquiry.expiresAt,
  );
  if (!effectiveExpiresAt) {
    throw new GuestTokenError(
      410,
      "ENQUIRY_EXPIRED",
      "No valid enquiry lifetime remains for guest token issuance",
    );
  }

  // Canonical lock order 3: lock all active unrevoked/unused tokens for this enquiry
  const activeTokens = await tx
    .select({ id: guestTokens.id })
    .from(guestTokens)
    .where(
      and(
        eq(guestTokens.workspaceId, ctx.workspaceId),
        eq(guestTokens.enquiryId, lockedEnquiry.id),
        eq(guestTokens.purpose, "enquiry_response"),
        isNull(guestTokens.reservationId),
        isNull(guestTokens.revokedAt),
        isNull(guestTokens.usedAt),
      ),
    )
    .for("update");

  const activeTokenIds = activeTokens.map((t) => t.id);

  if (activeTokenIds.length > 0) {
    await tx
      .update(guestTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(guestTokens.workspaceId, ctx.workspaceId),
          inArray(guestTokens.id, activeTokenIds),
          isNull(guestTokens.revokedAt),
          isNull(guestTokens.usedAt),
        ),
      );

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "guest_token_revoked",
      payload: {
        enquiryId: lockedEnquiry.id,
        supplierBusinessId: lockedEnquiry.supplierBusinessId,
        purpose: "enquiry_response",
        revokedCount: activeTokenIds.length,
        reason: "replaced",
      },
      createdAt: now,
    });
  }

  if (options.afterRevokeBeforeInsert) {
    await options.afterRevokeBeforeInsert();
  }

  const { rawToken, tokenHash } = generateGuestTokenPair();

  const [inserted] = await tx
    .insert(guestTokens)
    .values({
      workspaceId: ctx.workspaceId,
      enquiryId: lockedEnquiry.id,
      reservationId: null,
      tokenHash,
      purpose: "enquiry_response",
      expiresAt: effectiveExpiresAt,
      createdAt: now,
    })
    .returning({ id: guestTokens.id });

  await tx.insert(incidentEvents).values({
    workspaceId: ctx.workspaceId,
    incidentId: lockedIncident.id,
    actorType: "operator",
    actorId: ctx.clerkUserId,
    eventType: "guest_token_issued",
    payload: {
      enquiryId: lockedEnquiry.id,
      supplierBusinessId: lockedEnquiry.supplierBusinessId,
      tokenId: inserted.id,
      purpose: "enquiry_response",
      expiresAt: effectiveExpiresAt.toISOString(),
      isReplacement: activeTokenIds.length > 0,
    },
    createdAt: now,
  });

  return {
    token: rawToken,
    tokenId: inserted.id,
    enquiryId: lockedEnquiry.id,
    incidentId: lockedIncident.id,
    supplierBusinessId: lockedEnquiry.supplierBusinessId,
    expiresAt: effectiveExpiresAt,
    isReplacement: activeTokenIds.length > 0,
    revokedPreviousCount: activeTokenIds.length,
  };
}

/**
 * Issues or replaces a scoped `enquiry_response` guest token inside an
 * isolated PostgreSQL transaction. Returns the raw token once on commit.
 */
export async function issueEnquiryGuestToken(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  db?: SparviaDatabase,
  options: IssueEnquiryGuestTokenOptions = {},
): Promise<IssuedEnquiryGuestTokenResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedId = UuidSchema.safeParse(enquiryId);
  if (!parsedId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const database = db ?? getDb();
  return database.transaction((tx) =>
    issueEnquiryGuestTokenInTx(tx, ctx, parsedId.data, options),
  );
}

/**
 * Session-authenticated operator boundary for issuing or replacing a scoped
 * enquiry guest token.
 */
export async function issueEnquiryGuestTokenForAuthenticatedUser(
  enquiryId: string,
  options: IssueEnquiryGuestTokenOptions = {},
  db?: SparviaDatabase,
): Promise<IssuedEnquiryGuestTokenResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const database = db ?? getDb();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, database);
  return issueEnquiryGuestToken(ctx, enquiryId, database, options);
}

/**
 * Transaction-participating scoped revocation for active (unused, unrevoked)
 * enquiry tokens (for enquiry cancellation or incident closure workflows).
 */
export async function revokeEnquiryGuestTokensInTx(
  tx: SparviaTransaction,
  params: RevokeEnquiryGuestTokensParams,
): Promise<RevokedEnquiryGuestTokensResult> {
  const now = params.now ?? new Date();

  // Canonical lock order: incidents -> enquiries -> guest_tokens
  const [lockedIncident] = await tx
    .select({ id: incidents.id })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, params.incidentId),
        eq(incidents.workspaceId, params.workspaceId),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedIncident) {
    throw new NotFoundError("Enquiry not found");
  }

  const [lockedEnquiry] = await tx
    .select({
      id: enquiries.id,
      supplierBusinessId: enquiries.supplierBusinessId,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, params.enquiryId),
        eq(enquiries.workspaceId, params.workspaceId),
        eq(enquiries.incidentId, params.incidentId),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedEnquiry) {
    throw new NotFoundError("Enquiry not found");
  }

  const activeTokens = await tx
    .select({ id: guestTokens.id })
    .from(guestTokens)
    .where(
      and(
        eq(guestTokens.workspaceId, params.workspaceId),
        eq(guestTokens.enquiryId, params.enquiryId),
        eq(guestTokens.purpose, "enquiry_response"),
        isNull(guestTokens.reservationId),
        isNull(guestTokens.revokedAt),
        isNull(guestTokens.usedAt),
      ),
    )
    .for("update");

  const revokedIds = activeTokens.map((t) => t.id);

  if (revokedIds.length > 0) {
    await tx
      .update(guestTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(guestTokens.workspaceId, params.workspaceId),
          inArray(guestTokens.id, revokedIds),
          isNull(guestTokens.revokedAt),
          isNull(guestTokens.usedAt),
        ),
      );

    await tx.insert(incidentEvents).values({
      workspaceId: params.workspaceId,
      incidentId: lockedIncident.id,
      actorType: params.actorType,
      actorId: params.actorId,
      eventType: "guest_token_revoked",
      payload: {
        enquiryId: lockedEnquiry.id,
        supplierBusinessId: lockedEnquiry.supplierBusinessId,
        purpose: "enquiry_response",
        revokedCount: revokedIds.length,
        reason: params.reason,
      },
      createdAt: now,
    });
  }

  return {
    enquiryId: lockedEnquiry.id,
    incidentId: lockedIncident.id,
    revokedCount: revokedIds.length,
    revokedTokenIds: revokedIds,
  };
}

/**
 * Operator-authorised scoped revocation for active guest tokens on a single
 * workspace- and business-owned enquiry.
 */
export async function revokeEnquiryGuestTokens(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  db?: SparviaDatabase,
  options: RevokeEnquiryGuestTokensOptions = {},
): Promise<RevokedEnquiryGuestTokensResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedId = UuidSchema.safeParse(enquiryId);
  if (!parsedId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const database = db ?? getDb();

  return database.transaction(async (tx) => {
    const [scopeMeta] = await tx
      .select({
        enquiryId: enquiries.id,
        incidentId: enquiries.incidentId,
      })
      .from(enquiries)
      .innerJoin(
        incidents,
        and(
          eq(enquiries.workspaceId, incidents.workspaceId),
          eq(enquiries.incidentId, incidents.id),
        ),
      )
      .where(
        and(
          eq(enquiries.id, parsedId.data),
          eq(enquiries.workspaceId, ctx.workspaceId),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .limit(1);

    if (!scopeMeta) {
      throw new NotFoundError("Enquiry not found");
    }

    return revokeEnquiryGuestTokensInTx(tx, {
      workspaceId: ctx.workspaceId,
      incidentId: scopeMeta.incidentId,
      enquiryId: scopeMeta.enquiryId,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      reason: options.reason ?? "operator_revoked",
      now: options.now,
    });
  });
}

function wasTokenRevokedBeforeExpiry(params: {
  revokedAt: Date | null;
  tokenExpiresAt: Date;
  enquiryExpiresAt: Date;
}): boolean {
  if (params.revokedAt === null) return false;
  const revokedMs = params.revokedAt.getTime();
  return (
    revokedMs < params.tokenExpiresAt.getTime() &&
    revokedMs < params.enquiryExpiresAt.getTime()
  );
}

/**
 * Read-only validation of an untrusted raw guest token for enquiry access.
 *
 * - Never requires a Clerk session.
 * - Never consumes the token (`usedAt`), updates `openedAt`/`sharedAt`, or
 *   inserts audit events.
 * - Fails closed for malformed, unknown, wrong-purpose, revoked, expired,
 *   archived-workspace, inactive-business, cancelled-enquiry, or closed-incident
 *   states without exposing unrelated records or hashes.
 */
export async function validateEnquiryGuestToken(
  rawToken: unknown,
  db?: SparviaDatabase,
  options: ValidateEnquiryGuestTokenOptions = {},
): Promise<GuestEnquiryTokenValidationResult> {
  const canonicalToken = parseCanonicalGuestToken(rawToken);
  if (!canonicalToken) {
    return { status: "invalid", canRespond: false, reason: "malformed_token" };
  }

  const tokenHash = hashGuestToken(canonicalToken);
  const database = db ?? getDb();
  const now = options.now ?? new Date();

  const [tokenRow] = await database
    .select({
      id: guestTokens.id,
      workspaceId: guestTokens.workspaceId,
      enquiryId: guestTokens.enquiryId,
      reservationId: guestTokens.reservationId,
      purpose: guestTokens.purpose,
      expiresAt: guestTokens.expiresAt,
      usedAt: guestTokens.usedAt,
      revokedAt: guestTokens.revokedAt,
    })
    .from(guestTokens)
    .where(eq(guestTokens.tokenHash, tokenHash))
    .limit(1);

  if (!tokenRow) {
    return { status: "invalid", canRespond: false, reason: "not_found" };
  }

  if (
    tokenRow.purpose !== "enquiry_response" ||
    !tokenRow.enquiryId ||
    tokenRow.reservationId !== null
  ) {
    return { status: "invalid", canRespond: false, reason: "wrong_purpose" };
  }

  const [enquiryRow] = await database
    .select({
      id: enquiries.id,
      workspaceId: enquiries.workspaceId,
      incidentId: enquiries.incidentId,
      supplierBusinessId: enquiries.supplierBusinessId,
      status: enquiries.status,
      respondedAt: enquiries.respondedAt,
      responseKind: enquiries.responseKind,
      expiresAt: enquiries.expiresAt,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, tokenRow.enquiryId),
        eq(enquiries.workspaceId, tokenRow.workspaceId),
      ),
    )
    .limit(1);

  if (!enquiryRow) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "inconsistent_scope",
    };
  }

  const [incidentRow] = await database
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      reference: incidents.reference,
      status: incidents.status,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, enquiryRow.incidentId),
        eq(incidents.workspaceId, tokenRow.workspaceId),
      ),
    )
    .limit(1);

  const [workspaceRow] = await database
    .select({
      id: workspaces.id,
      archivedAt: workspaces.archivedAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, tokenRow.workspaceId))
    .limit(1);

  if (!incidentRow || !workspaceRow) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "inconsistent_scope",
    };
  }

  const businessRows = await database
    .select({
      id: businesses.id,
      name: businesses.name,
      active: businesses.active,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, tokenRow.workspaceId),
        inArray(businesses.id, [
          incidentRow.requestingBusinessId,
          enquiryRow.supplierBusinessId,
        ]),
      ),
    );

  const requestingBiz = businessRows.find(
    (b) => b.id === incidentRow.requestingBusinessId,
  );
  const supplierBiz = businessRows.find(
    (b) => b.id === enquiryRow.supplierBusinessId,
  );

  if (!requestingBiz || !supplierBiz) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "inconsistent_scope",
    };
  }

  if (workspaceRow.archivedAt !== null) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "workspace_archived",
    };
  }

  if (!requestingBiz.active || !supplierBiz.active) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "inactive_business",
    };
  }

  if (
    wasTokenRevokedBeforeExpiry({
      revokedAt: tokenRow.revokedAt,
      tokenExpiresAt: tokenRow.expiresAt,
      enquiryExpiresAt: enquiryRow.expiresAt,
    })
  ) {
    return { status: "invalid", canRespond: false, reason: "revoked" };
  }

  if (!isIncidentAcceptingEnquiry(incidentRow.status)) {
    return { status: "invalid", canRespond: false, reason: "incident_closed" };
  }

  if (enquiryRow.status === "cancelled") {
    return {
      status: "invalid",
      canRespond: false,
      reason: "enquiry_cancelled",
    };
  }

  if (
    now.getTime() >= tokenRow.expiresAt.getTime() ||
    enquiryRow.status === "expired" ||
    now.getTime() >= enquiryRow.expiresAt.getTime()
  ) {
    return { status: "invalid", canRespond: false, reason: "expired" };
  }

  if (
    tokenRow.usedAt !== null ||
    enquiryRow.status === "responded" ||
    enquiryRow.respondedAt !== null
  ) {
    return {
      status: "already_submitted",
      canRespond: false,
      context: {
        tokenId: tokenRow.id,
        workspaceId: tokenRow.workspaceId,
        incidentId: incidentRow.id,
        incidentReference: incidentRow.reference,
        enquiryId: enquiryRow.id,
        supplierBusinessId: supplierBiz.id,
        supplierName: supplierBiz.name,
        requestingBusinessName: requestingBiz.name,
        respondedAt: enquiryRow.respondedAt,
        responseKind: enquiryRow.responseKind,
      },
    };
  }

  if (!isEnquiryOpenForIssuance(enquiryRow.status)) {
    return {
      status: "invalid",
      canRespond: false,
      reason: "inconsistent_scope",
    };
  }

  return {
    status: "active",
    canRespond: true,
    context: {
      tokenId: tokenRow.id,
      workspaceId: tokenRow.workspaceId,
      incidentId: incidentRow.id,
      incidentReference: incidentRow.reference,
      enquiryId: enquiryRow.id,
      supplierBusinessId: supplierBiz.id,
      supplierName: supplierBiz.name,
      requestingBusinessName: requestingBiz.name,
      enquiryStatus: enquiryRow.status,
      enquiryExpiresAt: enquiryRow.expiresAt,
      tokenExpiresAt: tokenRow.expiresAt,
    },
  };
}

/**
 * Acquires canonical locks (`incidents` -> `enquiries` -> `guest_tokens`)
 * inside a caller-owned transaction and revalidates all token, enquiry,
 * incident, and workspace preconditions prior to response persistence.
 */
export async function lockAndValidateEnquiryTokenForMutationInTx(
  tx: SparviaTransaction,
  params: LockEnquiryTokenForMutationParams,
): Promise<LockedEnquiryTokenContext> {
  const canonicalToken = parseCanonicalGuestToken(params.rawToken);
  if (!canonicalToken) {
    throw mapInvalidReasonToGuestTokenError("malformed_token");
  }

  const tokenHash = hashGuestToken(canonicalToken);

  // Read immutable token target identifiers first to establish canonical lock order
  const [tokenMeta] = await tx
    .select({
      id: guestTokens.id,
      workspaceId: guestTokens.workspaceId,
      enquiryId: guestTokens.enquiryId,
      reservationId: guestTokens.reservationId,
      purpose: guestTokens.purpose,
    })
    .from(guestTokens)
    .where(eq(guestTokens.tokenHash, tokenHash))
    .limit(1);

  if (!tokenMeta) {
    throw mapInvalidReasonToGuestTokenError("not_found");
  }

  if (
    tokenMeta.purpose !== "enquiry_response" ||
    !tokenMeta.enquiryId ||
    tokenMeta.reservationId !== null
  ) {
    throw mapInvalidReasonToGuestTokenError("wrong_purpose");
  }

  if (
    (params.expectedWorkspaceId &&
      tokenMeta.workspaceId !== params.expectedWorkspaceId) ||
    (params.expectedEnquiryId && tokenMeta.enquiryId !== params.expectedEnquiryId)
  ) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }

  const [enquiryMeta] = await tx
    .select({
      id: enquiries.id,
      incidentId: enquiries.incidentId,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, tokenMeta.enquiryId),
        eq(enquiries.workspaceId, tokenMeta.workspaceId),
      ),
    )
    .limit(1);

  if (!enquiryMeta) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }

  // Canonical lock order 1: incidents row
  const [lockedIncident] = await tx
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      reference: incidents.reference,
      status: incidents.status,
      acceptAlternatives: incidents.acceptAlternatives,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, enquiryMeta.incidentId),
        eq(incidents.workspaceId, tokenMeta.workspaceId),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedIncident) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }

  // Canonical lock order 2: enquiries row
  const [lockedEnquiry] = await tx
    .select({
      id: enquiries.id,
      workspaceId: enquiries.workspaceId,
      incidentId: enquiries.incidentId,
      supplierBusinessId: enquiries.supplierBusinessId,
      status: enquiries.status,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, tokenMeta.enquiryId),
        eq(enquiries.workspaceId, tokenMeta.workspaceId),
        eq(enquiries.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedEnquiry) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }

  // Canonical lock order 3: guest_tokens row
  const [lockedToken] = await tx
    .select({
      id: guestTokens.id,
      workspaceId: guestTokens.workspaceId,
      enquiryId: guestTokens.enquiryId,
      reservationId: guestTokens.reservationId,
      purpose: guestTokens.purpose,
      expiresAt: guestTokens.expiresAt,
      usedAt: guestTokens.usedAt,
      revokedAt: guestTokens.revokedAt,
    })
    .from(guestTokens)
    .where(
      and(
        eq(guestTokens.id, tokenMeta.id),
        eq(guestTokens.workspaceId, tokenMeta.workspaceId),
        eq(guestTokens.enquiryId, lockedEnquiry.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedToken) {
    throw mapInvalidReasonToGuestTokenError("not_found");
  }

  // Revalidate mutable state and evaluate server time strictly under locks
  const now = params.now ?? new Date();
  const [workspaceRow] = await tx
    .select({ id: workspaces.id, archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, lockedToken.workspaceId))
    .limit(1);

  if (!workspaceRow) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }
  if (workspaceRow.archivedAt !== null) {
    throw mapInvalidReasonToGuestTokenError("workspace_archived");
  }

  const businessRows = await tx
    .select({
      id: businesses.id,
      name: businesses.name,
      active: businesses.active,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, lockedToken.workspaceId),
        inArray(businesses.id, [
          lockedIncident.requestingBusinessId,
          lockedEnquiry.supplierBusinessId,
        ]),
      ),
    );

  const requestingBiz = businessRows.find(
    (b) => b.id === lockedIncident.requestingBusinessId,
  );
  const supplierBiz = businessRows.find(
    (b) => b.id === lockedEnquiry.supplierBusinessId,
  );

  if (!requestingBiz || !supplierBiz) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }
  if (!requestingBiz.active || !supplierBiz.active) {
    throw mapInvalidReasonToGuestTokenError("inactive_business");
  }

  if (
    wasTokenRevokedBeforeExpiry({
      revokedAt: lockedToken.revokedAt,
      tokenExpiresAt: lockedToken.expiresAt,
      enquiryExpiresAt: lockedEnquiry.expiresAt,
    })
  ) {
    throw mapInvalidReasonToGuestTokenError("revoked");
  }

  if (!isIncidentAcceptingEnquiry(lockedIncident.status)) {
    throw mapInvalidReasonToGuestTokenError("incident_closed");
  }

  if (lockedEnquiry.status === "cancelled") {
    throw mapInvalidReasonToGuestTokenError("enquiry_cancelled");
  }

  if (
    now.getTime() >= lockedToken.expiresAt.getTime() ||
    lockedEnquiry.status === "expired" ||
    now.getTime() >= lockedEnquiry.expiresAt.getTime()
  ) {
    throw mapInvalidReasonToGuestTokenError("expired");
  }

  if (lockedToken.usedAt !== null) {
    throw new GuestTokenError(
      409,
      "TOKEN_ALREADY_USED",
      "This guest enquiry link has already been used",
    );
  }

  if (
    lockedEnquiry.status === "responded" ||
    lockedEnquiry.respondedAt !== null
  ) {
    throw new GuestTokenError(
      409,
      "ENQUIRY_ALREADY_RESPONDED",
      "A response has already been submitted for this enquiry",
    );
  }

  if (!isEnquiryOpenForIssuance(lockedEnquiry.status)) {
    throw mapInvalidReasonToGuestTokenError("inconsistent_scope");
  }

  return {
    tokenId: lockedToken.id,
    workspaceId: lockedToken.workspaceId,
    incidentId: lockedIncident.id,
    incidentReference: lockedIncident.reference,
    enquiryId: lockedEnquiry.id,
    supplierBusinessId: lockedEnquiry.supplierBusinessId,
    supplierName: supplierBiz.name,
    enquiryStatus: lockedEnquiry.status,
    enquiryExpiresAt: lockedEnquiry.expiresAt,
    tokenExpiresAt: lockedToken.expiresAt,
    acceptAlternatives: lockedIncident.acceptAlternatives,
    evaluatedAt: now,
  };
}

/**
 * Atomically consumes a previously locked and validated enquiry token using a
 * conditional UPDATE inside the caller's transaction. Safe to invoke after
 * updating `enquiries`/`offers` within the same transaction.
 */
export async function consumeLockedEnquiryGuestTokenInTx(
  tx: SparviaTransaction,
  locked: LockedEnquiryTokenContext,
): Promise<ConsumedEnquiryTokenResult> {
  const updated = await tx
    .update(guestTokens)
    .set({ usedAt: locked.evaluatedAt })
    .where(
      and(
        eq(guestTokens.id, locked.tokenId),
        eq(guestTokens.workspaceId, locked.workspaceId),
        eq(guestTokens.enquiryId, locked.enquiryId),
        eq(guestTokens.purpose, "enquiry_response"),
        isNull(guestTokens.reservationId),
        isNull(guestTokens.usedAt),
        isNull(guestTokens.revokedAt),
        gt(guestTokens.expiresAt, locked.evaluatedAt),
      ),
    )
    .returning({
      tokenId: guestTokens.id,
      workspaceId: guestTokens.workspaceId,
      enquiryId: guestTokens.enquiryId,
      usedAt: guestTokens.usedAt,
    });

  if (updated.length !== 1 || !updated[0]?.usedAt) {
    throw new GuestTokenError(
      409,
      "TOKEN_CONSUMPTION_CONFLICT",
      "Guest enquiry token could not be consumed",
    );
  }

  return {
    tokenId: updated[0].tokenId,
    workspaceId: updated[0].workspaceId,
    incidentId: locked.incidentId,
    enquiryId: locked.enquiryId,
    supplierBusinessId: locked.supplierBusinessId,
    usedAt: updated[0].usedAt,
  };
}

/**
 * Acquires canonical locks, revalidates all token/target/workspace preconditions,
 * and atomically consumes an `enquiry_response` guest token inside a caller-owned
 * database transaction. Never commits independently.
 */
export async function consumeEnquiryGuestTokenInTx(
  tx: SparviaTransaction,
  params: LockEnquiryTokenForMutationParams,
): Promise<ConsumedEnquiryTokenResult> {
  const locked = await lockAndValidateEnquiryTokenForMutationInTx(tx, params);
  return consumeLockedEnquiryGuestTokenInTx(tx, locked);
}
