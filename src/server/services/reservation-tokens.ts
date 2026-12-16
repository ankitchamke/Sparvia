import "server-only";
import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  guestTokens,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { formatCategoryLabel } from "@/lib/incidents";
import {
  type GuestReservationPublicResponse,
  resolveEffectiveReservationStatus,
} from "@/lib/reservations";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import {
  computeReservationTokenExpiry,
  generateGuestTokenPair,
  hashGuestToken,
  parseCanonicalGuestToken,
} from "@/server/auth/guest-tokens";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  GuestTokenError,
  type SparviaTransaction,
} from "@/server/services/guest-tokens";

const UuidSchema = z.string().uuid();

export type ReservationTokenInvalidReason =
  | "malformed_token"
  | "not_found"
  | "wrong_purpose"
  | "inconsistent_scope"
  | "workspace_archived"
  | "inactive_business"
  | "revoked"
  | "incident_closed"
  | "reservation_cancelled"
  | "expired";

export interface IssuedReservationGuestTokenResult {
  token: string;
  tokenId: string;
  reservationId: string;
  incidentId: string;
  supplierBusinessId: string;
  expiresAt: Date;
  isReplacement: boolean;
  revokedPreviousCount: number;
}

export interface LockedReservationTokenContext {
  tokenId: string;
  workspaceId: string;
  incidentId: string;
  incidentReference: string;
  reservationId: string;
  offerId: string;
  supplierBusinessId: string;
  supplierName: string;
  tokenExpiresAt: Date;
  evaluatedAt: Date;
}

export function mapReservationTokenReasonToError(
  reason: ReservationTokenInvalidReason,
): GuestTokenError {
  switch (reason) {
    case "malformed_token":
      return new GuestTokenError(
        400,
        "INVALID_TOKEN_FORMAT",
        "Guest reservation link format is invalid.",
      );
    case "not_found":
    case "wrong_purpose":
    case "inconsistent_scope":
    case "workspace_archived":
    case "inactive_business":
      return new GuestTokenError(
        404,
        "GUEST_RESERVATION_LINK_UNAVAILABLE",
        "Guest reservation link is unavailable.",
      );
    case "revoked":
      return new GuestTokenError(
        410,
        "GUEST_LINK_REVOKED",
        "Guest reservation link has been revoked.",
      );
    case "expired":
      return new GuestTokenError(
        410,
        "GUEST_RESERVATION_EXPIRED",
        "This reservation hold link has expired.",
      );
    case "incident_closed":
      return new GuestTokenError(
        409,
        "INCIDENT_NOT_ACTIVE_FOR_RESERVATION",
        "This emergency request is no longer active.",
      );
    case "reservation_cancelled":
      return new GuestTokenError(
        409,
        "RESERVATION_CANCELLED",
        "This reservation hold has been cancelled.",
      );
  }
}

/**
 * Revokes unused, unrevoked `reservation_decision` guest tokens for a single
 * reservation while preserving consumed (`used_at IS NOT NULL`) audit records.
 */
export async function revokeReservationGuestTokensInTx(
  tx: SparviaTransaction,
  params: {
    workspaceId: string;
    incidentId: string;
    reservationId: string;
    supplierBusinessId: string;
    actorType: "operator" | "guest" | "system";
    actorId: string;
    reason: string;
    now: Date;
    excludeTokenId?: string;
  },
): Promise<{ revokedCount: number; revokedTokenIds: string[] }> {
  const activeTokens = await tx
    .select({ id: guestTokens.id })
    .from(guestTokens)
    .where(
      and(
        eq(guestTokens.workspaceId, params.workspaceId),
        eq(guestTokens.reservationId, params.reservationId),
        eq(guestTokens.purpose, "reservation_decision"),
        isNull(guestTokens.enquiryId),
        isNull(guestTokens.revokedAt),
        isNull(guestTokens.usedAt),
      ),
    )
    .orderBy(asc(guestTokens.id))
    .for("update");

  const revokedIds = activeTokens
    .map((t) => t.id)
    .filter((id) => id !== params.excludeTokenId);

  if (revokedIds.length > 0) {
    await tx
      .update(guestTokens)
      .set({ revokedAt: params.now })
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
      incidentId: params.incidentId,
      actorType: params.actorType,
      actorId: params.actorId,
      eventType: "guest_token_revoked",
      payload: {
        reservationId: params.reservationId,
        supplierBusinessId: params.supplierBusinessId,
        purpose: "reservation_decision",
        revokedCount: revokedIds.length,
        reason: params.reason,
      },
      createdAt: params.now,
    });
  }

  return { revokedCount: revokedIds.length, revokedTokenIds: revokedIds };
}

/**
 * Issues or safely replaces an on-demand scoped `reservation_decision` token
 * under canonical lock order (`incidents -> offers -> reservations -> guest_tokens`).
 */
export async function issueReservationGuestTokenInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  reservationId: string,
  options: { now?: Date } = {},
): Promise<IssuedReservationGuestTokenResult> {
  assertPermission(ctx.role, "reservations:request");

  const parsedId = UuidSchema.safeParse(reservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }

  const [scopeMeta] = await tx
    .select({
      reservationId: reservations.id,
      incidentId: reservations.incidentId,
      offerId: reservations.offerId,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id, parsedId.data),
        eq(reservations.workspaceId, ctx.workspaceId),
      ),
    )
    .limit(1);

  if (!scopeMeta) {
    throw new NotFoundError("Reservation not found");
  }

  // Canonical lock order 1: incidents
  const [lockedIncident] = await tx
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      status: incidents.status,
      version: incidents.version,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, scopeMeta.incidentId),
        eq(incidents.workspaceId, ctx.workspaceId),
      ),
    )
    .for("update")
    .limit(1);

  if (
    !lockedIncident ||
    lockedIncident.requestingBusinessId !== ctx.businessId
  ) {
    throw new NotFoundError("Reservation not found");
  }

  // Canonical lock order 2: offers
  const [lockedOffer] = await tx
    .select({
      id: offers.id,
      supplierBusinessId: offers.supplierBusinessId,
      validUntil: offers.validUntil,
      withdrawnAt: offers.withdrawnAt,
    })
    .from(offers)
    .where(
      and(
        eq(offers.id, scopeMeta.offerId),
        eq(offers.workspaceId, ctx.workspaceId),
        eq(offers.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedOffer) {
    throw new NotFoundError("Reservation not found");
  }

  // Canonical lock order 3: reservations
  const [lockedReservation] = await tx
    .select({
      id: reservations.id,
      status: reservations.status,
      decisionDeadline: reservations.decisionDeadline,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id, scopeMeta.reservationId),
        eq(reservations.workspaceId, ctx.workspaceId),
        eq(reservations.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedReservation) {
    throw new NotFoundError("Reservation not found");
  }

  const now = options.now ?? new Date();

  const [workspaceRow] = await tx
    .select({ archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  const bizRows = await tx
    .select({ id: businesses.id, active: businesses.active })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        inArray(businesses.id, [
          lockedIncident.requestingBusinessId,
          lockedOffer.supplierBusinessId,
        ]),
      ),
    );

  const reqBiz = bizRows.find((b) => b.id === lockedIncident.requestingBusinessId);
  const supBiz = bizRows.find((b) => b.id === lockedOffer.supplierBusinessId);

  if (
    !workspaceRow ||
    workspaceRow.archivedAt !== null ||
    !reqBiz ||
    !reqBiz.active ||
    !supBiz ||
    !supBiz.active
  ) {
    throw new ForbiddenError(
      "Active workspace and active businesses required to issue reservation links.",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  if (
    lockedIncident.status !== "reservation_pending" ||
    lockedReservation.status !== "pending"
  ) {
    throw new GuestTokenError(
      409,
      "RESERVATION_NOT_PENDING",
      "Only pending reservation holds can issue decision links.",
    );
  }

  if (
    lockedOffer.withdrawnAt !== null ||
    now.getTime() >= lockedOffer.validUntil.getTime()
  ) {
    throw new GuestTokenError(
      410,
      "OFFER_EXPIRED",
      "Original offer availability is no longer valid for hold decisions.",
    );
  }

  const effectiveExpiresAt = computeReservationTokenExpiry(
    now,
    lockedReservation.decisionDeadline,
  );
  if (!effectiveExpiresAt) {
    throw new GuestTokenError(
      410,
      "RESERVATION_EXPIRED",
      "Reservation decision deadline has already elapsed.",
    );
  }

  // Canonical lock order 4: guest_tokens
  const revoked = await revokeReservationGuestTokensInTx(tx, {
    workspaceId: ctx.workspaceId,
    incidentId: lockedIncident.id,
    reservationId: lockedReservation.id,
    supplierBusinessId: lockedOffer.supplierBusinessId,
    actorType: "operator",
    actorId: ctx.clerkUserId,
    reason: "replaced",
    now,
  });

  const { rawToken, tokenHash } = generateGuestTokenPair();

  const [inserted] = await tx
    .insert(guestTokens)
    .values({
      workspaceId: ctx.workspaceId,
      enquiryId: null,
      reservationId: lockedReservation.id,
      tokenHash,
      purpose: "reservation_decision",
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
      reservationId: lockedReservation.id,
      supplierBusinessId: lockedOffer.supplierBusinessId,
      tokenId: inserted.id,
      purpose: "reservation_decision",
      expiresAt: effectiveExpiresAt.toISOString(),
      isReplacement: revoked.revokedCount > 0,
    },
    createdAt: now,
  });

  await tx
    .update(incidents)
    .set({
      version: lockedIncident.version + 1,
      updatedAt: now,
    })
    .where(
      and(
        eq(incidents.id, lockedIncident.id),
        eq(incidents.workspaceId, ctx.workspaceId),
      ),
    );

  return {
    token: rawToken,
    tokenId: inserted.id,
    reservationId: lockedReservation.id,
    incidentId: lockedIncident.id,
    supplierBusinessId: lockedOffer.supplierBusinessId,
    expiresAt: effectiveExpiresAt,
    isReplacement: revoked.revokedCount > 0,
    revokedPreviousCount: revoked.revokedCount,
  };
}

export async function issueReservationGuestToken(
  ctx: AuthorisedWorkspaceContext,
  reservationId: string,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<IssuedReservationGuestTokenResult> {
  assertPermission(ctx.role, "reservations:request");
  const parsedId = UuidSchema.safeParse(reservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }
  const database = db ?? getDb();
  return database.transaction((tx) =>
    issueReservationGuestTokenInTx(tx, ctx, parsedId.data, options),
  );
}

/**
 * Read-only validation of an untrusted reservation-decision guest token.
 * Strictly fails closed for `enquiry_response` tokens (`wrong_purpose`) and
 * never leaks competing offers, downtime rates, internal scores, Clerk IDs,
 * or token hashes.
 */
export async function validateReservationGuestToken(
  rawToken: unknown,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<GuestReservationPublicResponse> {
  const canonicalToken = parseCanonicalGuestToken(rawToken);
  if (!canonicalToken) {
    throw mapReservationTokenReasonToError("malformed_token");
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
    throw mapReservationTokenReasonToError("not_found");
  }

  if (
    tokenRow.purpose !== "reservation_decision" ||
    !tokenRow.reservationId ||
    tokenRow.enquiryId !== null
  ) {
    throw mapReservationTokenReasonToError("wrong_purpose");
  }

  const [resRow] = await database
    .select({
      id: reservations.id,
      workspaceId: reservations.workspaceId,
      incidentId: reservations.incidentId,
      offerId: reservations.offerId,
      quantity: reservations.quantity,
      agreedTotalPaise: reservations.agreedTotalPaise,
      status: reservations.status,
      decisionDeadline: reservations.decisionDeadline,
      acceptedAt: reservations.acceptedAt,
      collectionWindowStart: reservations.collectionWindowStart,
      collectionWindowEnd: reservations.collectionWindowEnd,
      notes: reservations.notes,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id, tokenRow.reservationId),
        eq(reservations.workspaceId, tokenRow.workspaceId),
      ),
    )
    .limit(1);

  if (!resRow) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  const [offerRow] = await database
    .select({
      id: offers.id,
      supplierBusinessId: offers.supplierBusinessId,
      matchType: offers.matchType,
      actualManufacturer: offers.actualManufacturer,
      actualPartNumber: offers.actualPartNumber,
      technicalSpecs: offers.technicalSpecs,
      condition: offers.condition,
      unitPricePaise: offers.unitPricePaise,
      transportCostPaise: offers.transportCostPaise,
      etaMinutes: offers.etaMinutes,
      validUntil: offers.validUntil,
      withdrawnAt: offers.withdrawnAt,
    })
    .from(offers)
    .where(
      and(
        eq(offers.id, resRow.offerId),
        eq(offers.workspaceId, tokenRow.workspaceId),
        eq(offers.incidentId, resRow.incidentId),
      ),
    )
    .limit(1);

  const [incidentRow] = await database
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      reference: incidents.reference,
      componentName: incidents.componentName,
      category: incidents.category,
      collectionPreference: incidents.collectionPreference,
      status: incidents.status,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, resRow.incidentId),
        eq(incidents.workspaceId, tokenRow.workspaceId),
      ),
    )
    .limit(1);

  const [workspaceRow] = await database
    .select({ archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, tokenRow.workspaceId))
    .limit(1);

  if (!offerRow || !incidentRow || !workspaceRow) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  const bizRows = await database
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
          offerRow.supplierBusinessId,
        ]),
      ),
    );

  const requestingBiz = bizRows.find(
    (b) => b.id === incidentRow.requestingBusinessId,
  );
  const supplierBiz = bizRows.find(
    (b) => b.id === offerRow.supplierBusinessId,
  );

  if (!requestingBiz || !supplierBiz) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  if (workspaceRow.archivedAt !== null) {
    throw mapReservationTokenReasonToError("workspace_archived");
  }
  if (!requestingBiz.active || !supplierBiz.active) {
    throw mapReservationTokenReasonToError("inactive_business");
  }

  if (
    incidentRow.status === "resolved" ||
    incidentRow.status === "cancelled"
  ) {
    throw mapReservationTokenReasonToError("incident_closed");
  }

  if (resRow.status === "cancelled") {
    throw mapReservationTokenReasonToError("reservation_cancelled");
  }

  // Replaced pre-decision token stays revoked even if a later decision ran on a newer token
  const wasReplacedBeforeDecision =
    tokenRow.revokedAt !== null &&
    tokenRow.usedAt === null &&
    resRow.status === "pending" &&
    tokenRow.revokedAt.getTime() < tokenRow.expiresAt.getTime();
  const wasRevokedBeforeAcceptance =
    tokenRow.revokedAt !== null &&
    tokenRow.usedAt === null &&
    resRow.acceptedAt !== null &&
    tokenRow.revokedAt.getTime() < resRow.acceptedAt.getTime();

  if (wasReplacedBeforeDecision || wasRevokedBeforeAcceptance) {
    throw mapReservationTokenReasonToError("revoked");
  }

  if (
    resRow.status === "accepted" ||
    resRow.status === "dispatched" ||
    resRow.status === "received"
  ) {
    return {
      status: "already_decided",
      canDecide: false,
      finalStatus: "accepted",
      reservation: {
        reservationId: resRow.id,
        incidentReference: incidentRow.reference,
        requestingBusinessName: requestingBiz.name,
        supplierBusinessName: supplierBiz.name,
        componentName: incidentRow.componentName,
        actualManufacturer: offerRow.actualManufacturer,
        actualPartNumber: offerRow.actualPartNumber,
        quantity: resRow.quantity,
        agreedTotalPaise: resRow.agreedTotalPaise,
        proposedCollectionWindowStart:
          resRow.collectionWindowStart?.toISOString() ?? null,
        proposedCollectionWindowEnd:
          resRow.collectionWindowEnd?.toISOString() ?? null,
        acceptedAt: resRow.acceptedAt?.toISOString() ?? null,
      },
    };
  }

  if (resRow.status === "declined") {
    return {
      status: "already_decided",
      canDecide: false,
      finalStatus: "declined",
      reservation: {
        reservationId: resRow.id,
        incidentReference: incidentRow.reference,
        requestingBusinessName: requestingBiz.name,
        supplierBusinessName: supplierBiz.name,
        componentName: incidentRow.componentName,
        actualManufacturer: offerRow.actualManufacturer,
        actualPartNumber: offerRow.actualPartNumber,
        quantity: resRow.quantity,
        agreedTotalPaise: resRow.agreedTotalPaise,
        proposedCollectionWindowStart:
          resRow.collectionWindowStart?.toISOString() ?? null,
        proposedCollectionWindowEnd:
          resRow.collectionWindowEnd?.toISOString() ?? null,
        acceptedAt: null,
      },
    };
  }

  if (tokenRow.revokedAt !== null && tokenRow.usedAt === null) {
    throw mapReservationTokenReasonToError("revoked");
  }

  const effectiveStatus = resolveEffectiveReservationStatus({
    status: resRow.status,
    decisionDeadline: resRow.decisionDeadline,
    offerValidUntil: offerRow.validUntil,
    offerWithdrawnAt: offerRow.withdrawnAt,
    now,
  });

  if (
    effectiveStatus === "expired" ||
    now.getTime() >= tokenRow.expiresAt.getTime()
  ) {
    throw mapReservationTokenReasonToError("expired");
  }

  if (tokenRow.usedAt !== null) {
    throw new GuestTokenError(
      409,
      "TOKEN_ALREADY_USED",
      "This reservation decision link has already been used.",
    );
  }

  return {
    status: "active",
    canDecide: true,
    reservation: {
      reservationId: resRow.id,
      incidentReference: incidentRow.reference,
      requestingBusinessName: requestingBiz.name,
      supplierBusinessName: supplierBiz.name,
      componentName: incidentRow.componentName,
      categoryLabel: formatCategoryLabel(incidentRow.category),
      matchType: offerRow.matchType,
      actualManufacturer: offerRow.actualManufacturer,
      actualPartNumber: offerRow.actualPartNumber,
      technicalSpecs: offerRow.technicalSpecs ?? {},
      condition: offerRow.condition,
      quantity: resRow.quantity,
      unitPricePaise: offerRow.unitPricePaise,
      transportCostPaise: offerRow.transportCostPaise,
      agreedTotalPaise: resRow.agreedTotalPaise,
      etaMinutes: offerRow.etaMinutes,
      collectionPreference: incidentRow.collectionPreference,
      proposedCollectionWindowStart:
        resRow.collectionWindowStart?.toISOString() ?? null,
      proposedCollectionWindowEnd:
        resRow.collectionWindowEnd?.toISOString() ?? null,
      requesterNotes: resRow.notes,
      offerValidUntil: offerRow.validUntil.toISOString(),
      decisionDeadline: resRow.decisionDeadline.toISOString(),
      status: effectiveStatus,
      acceptedAt: resRow.acceptedAt?.toISOString() ?? null,
    },
  };
}

/**
 * Acquires canonical locks (`incidents -> offers -> reservations -> guest_tokens`)
 * inside a caller-owned transaction and revalidates token + reservation state.
 */
export async function lockAndValidateReservationTokenForMutationInTx(
  tx: SparviaTransaction,
  params: { rawToken: unknown; now?: Date },
): Promise<LockedReservationTokenContext> {
  const canonicalToken = parseCanonicalGuestToken(params.rawToken);
  if (!canonicalToken) {
    throw mapReservationTokenReasonToError("malformed_token");
  }

  const tokenHash = hashGuestToken(canonicalToken);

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
    throw mapReservationTokenReasonToError("not_found");
  }

  if (
    tokenMeta.purpose !== "reservation_decision" ||
    !tokenMeta.reservationId ||
    tokenMeta.enquiryId !== null
  ) {
    throw mapReservationTokenReasonToError("wrong_purpose");
  }

  const [resMeta] = await tx
    .select({
      id: reservations.id,
      incidentId: reservations.incidentId,
      offerId: reservations.offerId,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id, tokenMeta.reservationId),
        eq(reservations.workspaceId, tokenMeta.workspaceId),
      ),
    )
    .limit(1);

  if (!resMeta) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  // Canonical lock order 1: incidents
  const [lockedIncident] = await tx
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
        eq(incidents.id, resMeta.incidentId),
        eq(incidents.workspaceId, tokenMeta.workspaceId),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedIncident) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  // Canonical lock order 2: offers
  const [lockedOffer] = await tx
    .select({
      id: offers.id,
      supplierBusinessId: offers.supplierBusinessId,
      validUntil: offers.validUntil,
      withdrawnAt: offers.withdrawnAt,
    })
    .from(offers)
    .where(
      and(
        eq(offers.id, resMeta.offerId),
        eq(offers.workspaceId, tokenMeta.workspaceId),
        eq(offers.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedOffer) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  // Canonical lock order 3: reservations
  const [lockedReservation] = await tx
    .select({
      id: reservations.id,
      status: reservations.status,
      decisionDeadline: reservations.decisionDeadline,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.id, resMeta.id),
        eq(reservations.workspaceId, tokenMeta.workspaceId),
        eq(reservations.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedReservation) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }

  // Canonical lock order 4: guest_tokens
  const [lockedToken] = await tx
    .select({
      id: guestTokens.id,
      expiresAt: guestTokens.expiresAt,
      usedAt: guestTokens.usedAt,
      revokedAt: guestTokens.revokedAt,
    })
    .from(guestTokens)
    .where(
      and(
        eq(guestTokens.id, tokenMeta.id),
        eq(guestTokens.workspaceId, tokenMeta.workspaceId),
        eq(guestTokens.reservationId, lockedReservation.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedToken) {
    throw mapReservationTokenReasonToError("not_found");
  }

  const now = params.now ?? new Date();

  const [workspaceRow] = await tx
    .select({ archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, tokenMeta.workspaceId))
    .limit(1);

  if (!workspaceRow) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }
  if (workspaceRow.archivedAt !== null) {
    throw mapReservationTokenReasonToError("workspace_archived");
  }

  const bizRows = await tx
    .select({ id: businesses.id, name: businesses.name, active: businesses.active })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, tokenMeta.workspaceId),
        inArray(businesses.id, [
          lockedIncident.requestingBusinessId,
          lockedOffer.supplierBusinessId,
        ]),
      ),
    );

  const reqBiz = bizRows.find((b) => b.id === lockedIncident.requestingBusinessId);
  const supBiz = bizRows.find((b) => b.id === lockedOffer.supplierBusinessId);
  if (!reqBiz || !supBiz) {
    throw mapReservationTokenReasonToError("inconsistent_scope");
  }
  if (!reqBiz.active || !supBiz.active) {
    throw mapReservationTokenReasonToError("inactive_business");
  }

  if (
    lockedIncident.status === "resolved" ||
    lockedIncident.status === "cancelled"
  ) {
    throw mapReservationTokenReasonToError("incident_closed");
  }

  if (lockedReservation.status === "cancelled") {
    throw mapReservationTokenReasonToError("reservation_cancelled");
  }

  if (
    lockedToken.revokedAt !== null &&
    lockedToken.usedAt === null &&
    lockedToken.revokedAt.getTime() < lockedToken.expiresAt.getTime() &&
    lockedReservation.status === "pending"
  ) {
    throw mapReservationTokenReasonToError("revoked");
  }

  if (
    lockedReservation.status === "accepted" ||
    lockedReservation.status === "dispatched" ||
    lockedReservation.status === "received"
  ) {
    throw new GuestTokenError(
      409,
      "RESERVATION_ALREADY_ACCEPTED",
      "This reservation hold has already been accepted.",
    );
  }

  if (lockedReservation.status === "declined") {
    throw new GuestTokenError(
      409,
      "RESERVATION_ALREADY_DECLINED",
      "This reservation hold has already been declined.",
    );
  }

  if (lockedToken.revokedAt !== null && lockedToken.usedAt === null) {
    throw mapReservationTokenReasonToError("revoked");
  }

  if (lockedToken.usedAt !== null) {
    throw new GuestTokenError(
      409,
      "TOKEN_ALREADY_USED",
      "This guest reservation decision link has already been used.",
    );
  }

  const effectiveStatus = resolveEffectiveReservationStatus({
    status: lockedReservation.status,
    decisionDeadline: lockedReservation.decisionDeadline,
    offerValidUntil: lockedOffer.validUntil,
    offerWithdrawnAt: lockedOffer.withdrawnAt,
    now,
  });

  if (
    effectiveStatus === "expired" ||
    now.getTime() >= lockedToken.expiresAt.getTime()
  ) {
    throw mapReservationTokenReasonToError("expired");
  }

  return {
    tokenId: lockedToken.id,
    workspaceId: tokenMeta.workspaceId,
    incidentId: lockedIncident.id,
    incidentReference: lockedIncident.reference,
    reservationId: lockedReservation.id,
    offerId: lockedOffer.id,
    supplierBusinessId: lockedOffer.supplierBusinessId,
    supplierName: supBiz.name,
    tokenExpiresAt: lockedToken.expiresAt,
    evaluatedAt: now,
  };
}

export async function consumeLockedReservationGuestTokenInTx(
  tx: SparviaTransaction,
  locked: LockedReservationTokenContext,
): Promise<{ tokenId: string; usedAt: Date }> {
  const updated = await tx
    .update(guestTokens)
    .set({ usedAt: locked.evaluatedAt })
    .where(
      and(
        eq(guestTokens.id, locked.tokenId),
        eq(guestTokens.workspaceId, locked.workspaceId),
        eq(guestTokens.reservationId, locked.reservationId),
        eq(guestTokens.purpose, "reservation_decision"),
        isNull(guestTokens.enquiryId),
        isNull(guestTokens.usedAt),
        isNull(guestTokens.revokedAt),
        gt(guestTokens.expiresAt, locked.evaluatedAt),
      ),
    )
    .returning({ tokenId: guestTokens.id, usedAt: guestTokens.usedAt });

  if (updated.length !== 1 || !updated[0]?.usedAt) {
    throw new GuestTokenError(
      409,
      "TOKEN_CONSUMPTION_CONFLICT",
      "Guest reservation decision token could not be consumed.",
    );
  }

  return { tokenId: updated[0].tokenId, usedAt: updated[0].usedAt };
}
