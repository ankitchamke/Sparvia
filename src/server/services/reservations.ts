import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  cascadeWaves,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import {
  type CascadeTimingMode,
  inferWaveTimingMode,
  isOfferSuitableFreshApproved,
} from "@/lib/cascade";
import { formatCategoryLabel } from "@/lib/incidents";
import {
  serializeIncidentWorkspacePatch,
  type SerializedIncidentWorkspacePatch,
} from "@/lib/incident-workspace";
import {
  CancelReservationInputSchema,
  computeAgreedReservationTotalPaise,
  computeReservationDecisionDeadline,
  type GuestReservationPublicResponse,
  type ReservationDecisionReceiptDto,
  type ReservationPublicContextDetails,
  type ReservationStatus,
  resolveEffectiveReservationStatus,
  validateCreateReservationInput,
  validateReservationDecisionInput,
} from "@/lib/reservations";
import {
  AuthHttpError,
  ForbiddenError,
  NotFoundError,
} from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import { TrustedOriginError } from "@/server/auth/request-origin";
import { type AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { evaluateIncidentCascadeSystem } from "@/server/services/cascade";
import {
  GUEST_TOKEN_SECURITY_HEADERS,
  GuestTokenError,
  type SparviaTransaction,
} from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { expireOverduePendingReservationsInTx } from "@/server/services/reservation-expiry";
import {
  consumeLockedReservationGuestTokenInTx,
  type LockedReservationTokenContext,
  lockAndValidateReservationTokenForMutationInTx,
  revokeReservationGuestTokensInTx,
  validateReservationGuestToken,
} from "@/server/services/reservation-tokens";

const UuidSchema = z.string().uuid();
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

const requestingBusinesses = alias(businesses, "req_business");
const supplierBusinesses = alias(businesses, "sup_business");

export type ReservationHttpStatus = 400 | 409 | 410 | 413 | 415 | 422;

export class ReservationError extends Error {
  readonly status: ReservationHttpStatus;
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(
    status: ReservationHttpStatus,
    code: string,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ReservationError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function toReservationErrorResponse(
  error: unknown,
  headers: HeadersInit = NO_STORE_HEADERS,
): NextResponse {
  if (error instanceof ReservationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        fieldErrors: error.fieldErrors,
      },
      { status: error.status, headers },
    );
  }

  if (error instanceof GuestTokenError) {
    const isAlreadyDecided =
      error.code === "TOKEN_ALREADY_USED" ||
      error.code === "RESERVATION_ALREADY_ACCEPTED" ||
      error.code === "RESERVATION_ALREADY_DECLINED";
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(isAlreadyDecided ? { alreadyDecided: true } : {}),
      },
      { status: error.status, headers },
    );
  }

  if (error instanceof AuthHttpError || error instanceof TrustedOriginError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers },
    );
  }

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500, headers },
  );
}

function isPgUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const code = (error as { code?: string }).code;
  const causeCode = (error as { cause?: { code?: string } }).cause?.code;
  return code === "23505" || causeCode === "23505";
}

export interface RequestReservationResult {
  reservation: {
    id: string;
    incidentId: string;
    offerId: string;
    supplierBusinessId: string;
    quantity: number;
    agreedTotalPaise: number;
    status: ReservationStatus;
    requestedAt: string;
    decisionDeadline: string;
    collectionWindowStart: string | null;
    collectionWindowEnd: string | null;
  };
  alreadyPending: boolean;
  expiredPriorHoldsCount: number;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch;
}

export interface RequestReservationOptions {
  now?: Date;
  beforeCommitHook?: () => Promise<void> | void;
}

/**
 * Atomically requests one pending reservation hold for an eligible approved offer:
 * 1. Locks incident (`FOR UPDATE`), waves, offers, and reservations in canonical order.
 * 2. Revalidates operator `reservations:request`, workspace, active businesses & ownership.
 * 3. Expires any stale `pending` hold whose decision deadline or backing offer elapsed.
 * 4. Handles safe idempotent retry (`clientRequestId`) without extending deadline.
 * 5. Enforces single-active-reservation (`reservations_active_incident_uidx` + row guard).
 * 6. Revalidates full `isOfferSuitableFreshApproved` eligibility after locks.
 * 7. Persists server-authoritative `quantity`, `agreedTotalPaise`, `decisionDeadline`,
 *    `incidents.status = 'reservation_pending'`, and genuine `"reservation_requested"` event.
 */
export async function requestReservation(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: RequestReservationOptions = {},
): Promise<RequestReservationResult> {
  assertPermission(ctx.role, "reservations:request");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  const database = db ?? getDb();

  let committed: {
    workspaceId: string;
    incidentId: string;
    reservation: RequestReservationResult["reservation"];
    alreadyPending: boolean;
    expiredPriorHoldsCount: number;
  };

  try {
    committed = await database.transaction(async (tx) => {
      // Canonical lock order 1: incidents
      const [lockedIncident] = await tx
        .select({
          id: incidents.id,
          workspaceId: incidents.workspaceId,
          requestingBusinessId: incidents.requestingBusinessId,
          reference: incidents.reference,
          quantity: incidents.quantity,
          urgency: incidents.urgency,
          acceptAlternatives: incidents.acceptAlternatives,
          requiredBy: incidents.requiredBy,
          status: incidents.status,
          version: incidents.version,
        })
        .from(incidents)
        .where(
          and(
            eq(incidents.id, parsedIncidentId.data),
            eq(incidents.workspaceId, ctx.workspaceId),
          ),
        )
        .for("update")
        .limit(1);

      if (
        !lockedIncident ||
        lockedIncident.requestingBusinessId !== ctx.businessId
      ) {
        throw new NotFoundError("Incident not found");
      }

      const [workspaceRow] = await tx
        .select({ archivedAt: workspaces.archivedAt })
        .from(workspaces)
        .where(eq(workspaces.id, ctx.workspaceId))
        .limit(1);

      const [reqBiz] = await tx
        .select({ id: businesses.id, active: businesses.active })
        .from(businesses)
        .where(
          and(
            eq(businesses.workspaceId, ctx.workspaceId),
            eq(businesses.id, ctx.businessId),
          ),
        )
        .limit(1);

      if (
        !workspaceRow ||
        workspaceRow.archivedAt !== null ||
        !reqBiz ||
        !reqBiz.active
      ) {
        throw new ForbiddenError(
          "Active workspace and requesting business required to request reservations.",
          "INACTIVE_WORKSPACE_OR_BUSINESS",
        );
      }

      if (
        lockedIncident.status !== "sourcing" &&
        lockedIncident.status !== "review" &&
        lockedIncident.status !== "reservation_pending"
      ) {
        throw new ReservationError(
          409,
          "INCIDENT_NOT_ELIGIBLE_FOR_RESERVATION",
          "Reservations cannot be requested in the current incident state.",
        );
      }

      // Canonical lock order 2: wave 1 (derive active timing mode)
      const [wave1Row] = await tx
        .select({
          startedAt: cascadeWaves.startedAt,
          responseDeadline: cascadeWaves.responseDeadline,
        })
        .from(cascadeWaves)
        .where(
          and(
            eq(cascadeWaves.workspaceId, ctx.workspaceId),
            eq(cascadeWaves.incidentId, lockedIncident.id),
            eq(cascadeWaves.waveNumber, 1),
          ),
        )
        .limit(1);

      const [wave1Event] = await tx
        .select({ payload: incidentEvents.payload })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.workspaceId, ctx.workspaceId),
            eq(incidentEvents.incidentId, lockedIncident.id),
            eq(incidentEvents.eventType, "wave_started"),
          ),
        )
        .orderBy(asc(incidentEvents.createdAt))
        .limit(1);

      const timingMode: CascadeTimingMode = wave1Row
        ? inferWaveTimingMode({
            startedAt: wave1Row.startedAt,
            responseDeadline: wave1Row.responseDeadline,
            explicitTimingMode: wave1Event?.payload?.timingMode,
          })
        : "standard";

      // Canonical lock order 3: offers
      const lockedOffers = await tx
        .select({
          id: offers.id,
          enquiryId: offers.enquiryId,
          supplierBusinessId: offers.supplierBusinessId,
          matchType: offers.matchType,
          quantityConfirmed: offers.quantityConfirmed,
          unitPricePaise: offers.unitPricePaise,
          transportCostPaise: offers.transportCostPaise,
          etaMinutes: offers.etaMinutes,
          physicalStockConfirmed: offers.physicalStockConfirmed,
          validUntil: offers.validUntil,
          reviewStatus: offers.reviewStatus,
          withdrawnAt: offers.withdrawnAt,
        })
        .from(offers)
        .where(
          and(
            eq(offers.workspaceId, ctx.workspaceId),
            eq(offers.incidentId, lockedIncident.id),
          ),
        )
        .orderBy(asc(offers.id))
        .for("update");

      // Authoritative timestamp strictly after locks
      const now = options.now ?? new Date();

      const validatedInput = validateCreateReservationInput(rawPayload, now);
      if (!validatedInput.ok) {
        throw new ReservationError(
          400,
          validatedInput.code,
          validatedInput.message,
          validatedInput.fieldErrors,
        );
      }

      // Expire any stale overdue pending hold first so active constraint releases naturally
      const expiryResult = await expireOverduePendingReservationsInTx(tx, {
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        now,
        actorId: ctx.clerkUserId,
        lockedOffers,
      });

      // Canonical lock order 4: lock remaining reservations on this incident
      const activeReservations = await tx
        .select({
          id: reservations.id,
          incidentId: reservations.incidentId,
          offerId: reservations.offerId,
          quantity: reservations.quantity,
          agreedTotalPaise: reservations.agreedTotalPaise,
          status: reservations.status,
          requestedAt: reservations.requestedAt,
          decisionDeadline: reservations.decisionDeadline,
          collectionWindowStart: reservations.collectionWindowStart,
          collectionWindowEnd: reservations.collectionWindowEnd,
        })
        .from(reservations)
        .where(
          and(
            eq(reservations.workspaceId, ctx.workspaceId),
            eq(reservations.incidentId, lockedIncident.id),
            inArray(reservations.status, ["pending", "accepted", "dispatched"]),
          ),
        )
        .orderBy(asc(reservations.id))
        .for("update");

      if (activeReservations.length > 0) {
        const existing = activeReservations[0];
        const existingOffer = lockedOffers.find((o) => o.id === existing.offerId);

        if (
          existing.status === "pending" &&
          existing.offerId === validatedInput.data.offerId &&
          validatedInput.data.clientRequestId !== null &&
          existingOffer
        ) {
          const [matchingRetryEvent] = await tx
            .select({ id: incidentEvents.id })
            .from(incidentEvents)
            .where(
              and(
                eq(incidentEvents.workspaceId, ctx.workspaceId),
                eq(incidentEvents.incidentId, lockedIncident.id),
                eq(incidentEvents.eventType, "reservation_requested"),
                sql`${incidentEvents.payload}->>'reservationId' = ${existing.id}`,
                sql`${incidentEvents.payload}->>'clientRequestId' = ${validatedInput.data.clientRequestId}`,
              ),
            )
            .limit(1);

          if (matchingRetryEvent) {
            return {
              workspaceId: ctx.workspaceId,
              incidentId: lockedIncident.id,
              alreadyPending: true,
              expiredPriorHoldsCount: expiryResult.expiredCount,
              reservation: {
                id: existing.id,
                incidentId: existing.incidentId,
                offerId: existing.offerId,
                supplierBusinessId: existingOffer.supplierBusinessId,
                quantity: existing.quantity,
                agreedTotalPaise: existing.agreedTotalPaise,
                status: existing.status,
                requestedAt: existing.requestedAt.toISOString(),
                decisionDeadline: existing.decisionDeadline.toISOString(),
                collectionWindowStart:
                  existing.collectionWindowStart?.toISOString() ?? null,
                collectionWindowEnd:
                  existing.collectionWindowEnd?.toISOString() ?? null,
              },
            };
          }
        }

        throw new ReservationError(
          409,
          "ACTIVE_RESERVATION_EXISTS",
          existing.status === "accepted" || existing.status === "dispatched"
            ? "An accepted reservation commitment already holds this incident."
            : "A reservation request is already awaiting supplier decision for this incident.",
        );
      }

      const targetOffer = lockedOffers.find(
        (o) => o.id === validatedInput.data.offerId,
      );
      if (!targetOffer) {
        throw new NotFoundError(
          "Selected offer does not belong to this incident.",
          "OFFER_NOT_FOUND",
        );
      }

      const [supplierBiz] = await tx
        .select({ id: businesses.id, active: businesses.active })
        .from(businesses)
        .where(
          and(
            eq(businesses.workspaceId, ctx.workspaceId),
            eq(businesses.id, targetOffer.supplierBusinessId),
          ),
        )
        .limit(1);

      if (
        !supplierBiz ||
        !supplierBiz.active ||
        supplierBiz.id === lockedIncident.requestingBusinessId
      ) {
        throw new ReservationError(
          409,
          "SUPPLIER_NOT_ELIGIBLE",
          "Supplier business is inactive or invalid for reservation.",
        );
      }

      const declinedOfferCheckRows = await tx
        .select({ id: reservations.id })
        .from(reservations)
        .where(
          and(
            eq(reservations.workspaceId, ctx.workspaceId),
            eq(reservations.incidentId, lockedIncident.id),
            eq(reservations.offerId, targetOffer.id),
            eq(reservations.status, "declined"),
          ),
        )
        .limit(1);

      if (declinedOfferCheckRows.length > 0) {
        throw new ReservationError(
          409,
          "OFFER_RESERVATION_DECLINED",
          "The supplier already declined a reservation hold for this offer.",
        );
      }

      const offerIsEligible = isOfferSuitableFreshApproved({
        offer: targetOffer,
        incident: {
          quantity: lockedIncident.quantity,
          acceptAlternatives: lockedIncident.acceptAlternatives,
          requiredBy: lockedIncident.requiredBy,
        },
        now,
      });

      if (!offerIsEligible) {
        throw new ReservationError(
          409,
          "OFFER_NOT_ELIGIBLE_FOR_RESERVATION",
          "Only technically approved, fresh, full-quantity offers arriving within deadline can be reserved.",
        );
      }

      const agreedTotalPaise = computeAgreedReservationTotalPaise({
        unitPricePaise: targetOffer.unitPricePaise,
        quantityRequired: lockedIncident.quantity,
        transportCostPaise: targetOffer.transportCostPaise,
      });

      const decisionDeadline = computeReservationDecisionDeadline({
        now,
        urgency: lockedIncident.urgency,
        timingMode,
      });

      const [insertedReservation] = await tx
        .insert(reservations)
        .values({
          workspaceId: ctx.workspaceId,
          incidentId: lockedIncident.id,
          offerId: targetOffer.id,
          quantity: lockedIncident.quantity,
          agreedTotalPaise,
          status: "pending",
          requestedBy: ctx.clerkUserId,
          requestedAt: now,
          decisionDeadline,
          collectionWindowStart: validatedInput.data.collectionWindowStart,
          collectionWindowEnd: validatedInput.data.collectionWindowEnd,
          notes: validatedInput.data.notes,
        })
        .returning({
          id: reservations.id,
          incidentId: reservations.incidentId,
          offerId: reservations.offerId,
          quantity: reservations.quantity,
          agreedTotalPaise: reservations.agreedTotalPaise,
          status: reservations.status,
          requestedAt: reservations.requestedAt,
          decisionDeadline: reservations.decisionDeadline,
          collectionWindowStart: reservations.collectionWindowStart,
          collectionWindowEnd: reservations.collectionWindowEnd,
        });

      await tx
        .update(incidents)
        .set({
          status: "reservation_pending",
          version: lockedIncident.version + 1,
          updatedAt: now,
        })
        .where(
          and(
            eq(incidents.id, lockedIncident.id),
            eq(incidents.workspaceId, ctx.workspaceId),
          ),
        );

      await tx.insert(incidentEvents).values({
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        eventType: "reservation_requested",
        payload: {
          reservationId: insertedReservation.id,
          offerId: targetOffer.id,
          enquiryId: targetOffer.enquiryId,
          supplierBusinessId: targetOffer.supplierBusinessId,
          quantity: insertedReservation.quantity,
          agreedTotalPaise: insertedReservation.agreedTotalPaise,
          decisionDeadline: insertedReservation.decisionDeadline.toISOString(),
          timingMode,
          ...(validatedInput.data.clientRequestId
            ? { clientRequestId: validatedInput.data.clientRequestId }
            : {}),
        },
        createdAt: now,
      });

      if (options.beforeCommitHook) {
        await options.beforeCommitHook();
      }

      return {
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        alreadyPending: false,
        expiredPriorHoldsCount: expiryResult.expiredCount,
        reservation: {
          id: insertedReservation.id,
          incidentId: insertedReservation.incidentId,
          offerId: insertedReservation.offerId,
          supplierBusinessId: targetOffer.supplierBusinessId,
          quantity: insertedReservation.quantity,
          agreedTotalPaise: insertedReservation.agreedTotalPaise,
          status: insertedReservation.status,
          requestedAt: insertedReservation.requestedAt.toISOString(),
          decisionDeadline: insertedReservation.decisionDeadline.toISOString(),
          collectionWindowStart:
            insertedReservation.collectionWindowStart?.toISOString() ?? null,
          collectionWindowEnd:
            insertedReservation.collectionWindowEnd?.toISOString() ?? null,
        },
      };
    });
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new ReservationError(
        409,
        "ACTIVE_RESERVATION_EXISTS",
        "Another active reservation already exists for this incident.",
      );
    }
    throw error;
  }

  const syncFingerprint = await getIncidentSourcingSyncDigest(
    ctx,
    committed.incidentId,
    database,
    options.now,
  );
  const workspaceData = await getIncidentWorkspaceData(
    ctx,
    committed.incidentId,
    database,
    { now: options.now },
  );

  return {
    reservation: committed.reservation,
    alreadyPending: committed.alreadyPending,
    expiredPriorHoldsCount: committed.expiredPriorHoldsCount,
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}

interface PersistDecisionCommitResult {
  workspaceId: string;
  incidentId: string;
  actorId: string;
  receipt: ReservationDecisionReceiptDto;
  shouldEvaluateCascade: boolean;
}

/**
 * Shared atomic state-machine transition for BOTH registered inbox decisions
 * (`reservations:decide_assigned`) and guest token decisions (`reservation_decision`).
 * Expects caller to hold locks in canonical order: `incidents -> offers -> reservations`.
 */
async function persistReservationDecisionInTx(
  tx: SparviaTransaction,
  params: {
    channel: "registered_inbox" | "guest_link";
    workspaceId: string;
    incidentRow: {
      id: string;
      reference: string;
      status: string;
      quantity: number;
      acceptAlternatives: boolean;
      requiredBy: Date;
      version: number;
    };
    lockedOffers: ReadonlyArray<{
      id: string;
      supplierBusinessId: string;
      matchType: "exact" | "alternative";
      quantityConfirmed: number;
      etaMinutes: number;
      physicalStockConfirmed: boolean;
      validUntil: Date;
      reviewStatus: "pending" | "approved" | "rejected";
      withdrawnAt: Date | null;
    }>;
    lockedOfferId: string;
    lockedReservation: {
      id: string;
      quantity: number;
      status: ReservationStatus;
      decisionDeadline: Date;
      notes: string | null;
    };
    actorType: "operator" | "guest";
    actorId: string;
    now: Date;
    lockedGuestToken?: LockedReservationTokenContext;
    beforeCommitHook?: () => Promise<void> | void;
  },
  rawPayload: unknown,
): Promise<PersistDecisionCommitResult> {
  const {
    channel,
    workspaceId,
    incidentRow,
    lockedOffers,
    lockedOfferId,
    lockedReservation,
    actorType,
    actorId,
    now,
    lockedGuestToken,
    beforeCommitHook,
  } = params;

  const targetOffer = lockedOffers.find((o) => o.id === lockedOfferId);
  if (!targetOffer) {
    throw new ReservationError(
      409,
      "OFFER_INCONSISTENT",
      "Backed offer for this reservation could not be located.",
    );
  }

  if (
    incidentRow.status === "resolved" ||
    incidentRow.status === "cancelled"
  ) {
    throw new ReservationError(
      409,
      "INCIDENT_CLOSED",
      "This emergency incident is already closed.",
    );
  }

  if (lockedReservation.status === "cancelled") {
    throw new ReservationError(
      409,
      "RESERVATION_CANCELLED",
      "This reservation hold was cancelled by the requesting business.",
    );
  }

  if (
    lockedReservation.status === "accepted" ||
    lockedReservation.status === "dispatched" ||
    lockedReservation.status === "received"
  ) {
    throw new ReservationError(
      409,
      "RESERVATION_ALREADY_ACCEPTED",
      "This reservation hold has already been accepted.",
    );
  }

  if (lockedReservation.status === "declined") {
    throw new ReservationError(
      409,
      "RESERVATION_ALREADY_DECLINED",
      "This reservation hold has already been declined.",
    );
  }

  if (
    lockedReservation.status === "expired" ||
    lockedReservation.decisionDeadline.getTime() <= now.getTime()
  ) {
    throw new ReservationError(
      410,
      "RESERVATION_EXPIRED",
      "The decision window for this reservation hold has expired.",
    );
  }

  if (
    targetOffer.withdrawnAt !== null ||
    targetOffer.validUntil.getTime() <= now.getTime()
  ) {
    throw new ReservationError(
      409,
      "OFFER_VALIDITY_EXPIRED",
      "Original stock confirmation expired or was withdrawn before hold acceptance.",
    );
  }

  const validation = validateReservationDecisionInput(rawPayload, now);
  if (!validation.ok) {
    throw new ReservationError(
      400,
      validation.code,
      validation.message,
      validation.fieldErrors,
    );
  }

  if (validation.data.decision === "accept") {
    if (
      targetOffer.reviewStatus !== "approved" ||
      !targetOffer.physicalStockConfirmed ||
      targetOffer.quantityConfirmed < lockedReservation.quantity ||
      (targetOffer.matchType === "alternative" && !incidentRow.acceptAlternatives)
    ) {
      throw new ReservationError(
        409,
        "OFFER_NO_LONGER_ELIGIBLE",
        "This offer no longer meets technical approval, physical stock, or quantity requirements.",
      );
    }

    const mergedNotes = [
      lockedReservation.notes,
      validation.data.notes ? `Supplier note: ${validation.data.notes}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    await tx
      .update(reservations)
      .set({
        status: "accepted",
        acceptedAt: now,
        collectionWindowStart: validation.data.collectionWindowStart,
        collectionWindowEnd: validation.data.collectionWindowEnd,
        notes: mergedNotes.length > 0 ? mergedNotes.slice(0, 500) : null,
      })
      .where(
        and(
          eq(reservations.id, lockedReservation.id),
          eq(reservations.workspaceId, workspaceId),
          eq(reservations.status, "pending"),
        ),
      );

    await tx
      .update(incidents)
      .set({
        status: "reserved",
        version: incidentRow.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, incidentRow.id),
          eq(incidents.workspaceId, workspaceId),
        ),
      );

    if (lockedGuestToken) {
      await consumeLockedReservationGuestTokenInTx(tx, lockedGuestToken);
    }

    await revokeReservationGuestTokensInTx(tx, {
      workspaceId,
      incidentId: incidentRow.id,
      reservationId: lockedReservation.id,
      supplierBusinessId: targetOffer.supplierBusinessId,
      actorType,
      actorId,
      reason:
        channel === "registered_inbox"
          ? "accepted_via_registered_inbox"
          : "accepted_via_guest_link",
      now,
      excludeTokenId: lockedGuestToken?.tokenId,
    });

    await tx.insert(incidentEvents).values({
      workspaceId,
      incidentId: incidentRow.id,
      actorType,
      actorId,
      eventType: "reservation_accepted",
      payload: {
        reservationId: lockedReservation.id,
        offerId: targetOffer.id,
        supplierBusinessId: targetOffer.supplierBusinessId,
        acceptedAt: now.toISOString(),
        collectionWindowStart:
          validation.data.collectionWindowStart.toISOString(),
        collectionWindowEnd: validation.data.collectionWindowEnd.toISOString(),
        decisionChannel: channel,
      },
      createdAt: now,
    });

    if (beforeCommitHook) {
      await beforeCommitHook();
    }

    return {
      workspaceId,
      incidentId: incidentRow.id,
      actorId,
      shouldEvaluateCascade: false,
      receipt: {
        status: "accepted",
        reservationId: lockedReservation.id,
        incidentReference: incidentRow.reference,
        decidedAt: now.toISOString(),
        collectionWindowStart:
          validation.data.collectionWindowStart.toISOString(),
        collectionWindowEnd: validation.data.collectionWindowEnd.toISOString(),
      },
    };
  }

  // Decline decision branch
  const declineMergedNotes = [
    lockedReservation.notes,
    `Decline reason: ${validation.data.notes}`,
  ]
    .filter(Boolean)
    .join(" · ");

  await tx
    .update(reservations)
    .set({
      status: "declined",
      notes: declineMergedNotes.slice(0, 500),
    })
    .where(
      and(
        eq(reservations.id, lockedReservation.id),
        eq(reservations.workspaceId, workspaceId),
        eq(reservations.status, "pending"),
      ),
    );

  const allIncidentReservations = await tx
    .select({
      offerId: reservations.offerId,
      status: reservations.status,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.workspaceId, workspaceId),
        eq(reservations.incidentId, incidentRow.id),
        eq(reservations.status, "declined"),
      ),
    );
  const declinedOfferIds = new Set(allIncidentReservations.map((r) => r.offerId));
  declinedOfferIds.add(targetOffer.id);

  const hasSuitableFreshApprovedOffer = lockedOffers.some((offer) =>
    isOfferSuitableFreshApproved({
      offer: {
        ...offer,
        hasDeclinedReservation: declinedOfferIds.has(offer.id),
      },
      incident: {
        quantity: incidentRow.quantity,
        acceptAlternatives: incidentRow.acceptAlternatives,
        requiredBy: incidentRow.requiredBy,
      },
      now,
    }),
  );

  const nextIncidentStatus: "review" | "sourcing" =
    hasSuitableFreshApprovedOffer ? "review" : "sourcing";

  await tx
    .update(incidents)
    .set({
      status: nextIncidentStatus,
      version: incidentRow.version + 1,
      updatedAt: now,
    })
    .where(
      and(
        eq(incidents.id, incidentRow.id),
        eq(incidents.workspaceId, workspaceId),
      ),
    );

  if (lockedGuestToken) {
    await consumeLockedReservationGuestTokenInTx(tx, lockedGuestToken);
  }

  await revokeReservationGuestTokensInTx(tx, {
    workspaceId,
    incidentId: incidentRow.id,
    reservationId: lockedReservation.id,
    supplierBusinessId: targetOffer.supplierBusinessId,
    actorType,
    actorId,
    reason:
      channel === "registered_inbox"
        ? "declined_via_registered_inbox"
        : "declined_via_guest_link",
    now,
    excludeTokenId: lockedGuestToken?.tokenId,
  });

  await tx.insert(incidentEvents).values({
    workspaceId,
    incidentId: incidentRow.id,
    actorType,
    actorId,
    eventType: "reservation_declined",
    payload: {
      reservationId: lockedReservation.id,
      offerId: targetOffer.id,
      supplierBusinessId: targetOffer.supplierBusinessId,
      declinedAt: now.toISOString(),
      hasDeclineNotes: true,
      decisionChannel: channel,
    },
    createdAt: now,
  });

  if (beforeCommitHook) {
    await beforeCommitHook();
  }

  return {
    workspaceId,
    incidentId: incidentRow.id,
    actorId,
    shouldEvaluateCascade: true,
    receipt: {
      status: "declined",
      reservationId: lockedReservation.id,
      incidentReference: incidentRow.reference,
      decidedAt: now.toISOString(),
      collectionWindowStart: null,
      collectionWindowEnd: null,
    },
  };
}

export interface SubmitDecisionOutcome {
  receipt: ReservationDecisionReceiptDto;
  cascadeEvaluated: boolean;
  escalatedToWave2: boolean;
  evaluationErrorCaptured?: boolean;
}

async function finalizePostDecisionEvaluation(
  database: SparviaDatabase,
  committed: PersistDecisionCommitResult,
  nowOverride?: Date,
): Promise<SubmitDecisionOutcome> {
  let cascadeEvaluated = false;
  let escalatedToWave2 = false;
  let evaluationErrorCaptured = false;

  if (committed.shouldEvaluateCascade) {
    try {
      const evaluation = await evaluateIncidentCascadeSystem(database, {
        workspaceId: committed.workspaceId,
        incidentId: committed.incidentId,
        actorId: committed.actorId,
        now: nowOverride,
      });
      cascadeEvaluated = true;
      escalatedToWave2 = evaluation.escalatedToWave2;
    } catch {
      evaluationErrorCaptured = true;
    }
  }

  return {
    receipt: committed.receipt,
    cascadeEvaluated,
    escalatedToWave2,
    ...(evaluationErrorCaptured ? { evaluationErrorCaptured: true } : {}),
  };
}

export async function getGuestReservationPublicView(
  rawToken: unknown,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<GuestReservationPublicResponse> {
  return validateReservationGuestToken(rawToken, db, options);
}

export async function submitGuestReservationDecision(
  rawToken: unknown,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: { now?: Date; beforeCommitHook?: () => Promise<void> | void } = {},
): Promise<SubmitDecisionOutcome> {
  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const locked = await lockAndValidateReservationTokenForMutationInTx(tx, {
      rawToken,
      now: options.now,
    });

    const [incidentRow] = await tx
      .select({
        id: incidents.id,
        reference: incidents.reference,
        status: incidents.status,
        quantity: incidents.quantity,
        acceptAlternatives: incidents.acceptAlternatives,
        requiredBy: incidents.requiredBy,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, locked.incidentId),
          eq(incidents.workspaceId, locked.workspaceId),
        ),
      )
      .limit(1);

    const lockedOffers = await tx
      .select({
        id: offers.id,
        supplierBusinessId: offers.supplierBusinessId,
        matchType: offers.matchType,
        quantityConfirmed: offers.quantityConfirmed,
        etaMinutes: offers.etaMinutes,
        physicalStockConfirmed: offers.physicalStockConfirmed,
        validUntil: offers.validUntil,
        reviewStatus: offers.reviewStatus,
        withdrawnAt: offers.withdrawnAt,
      })
      .from(offers)
      .where(
        and(
          eq(offers.workspaceId, locked.workspaceId),
          eq(offers.incidentId, locked.incidentId),
        ),
      )
      .orderBy(asc(offers.id))
      .for("update");

    const [lockedReservation] = await tx
      .select({
        id: reservations.id,
        quantity: reservations.quantity,
        status: reservations.status,
        decisionDeadline: reservations.decisionDeadline,
        notes: reservations.notes,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.id, locked.reservationId),
          eq(reservations.workspaceId, locked.workspaceId),
        ),
      )
      .limit(1);

    if (!incidentRow || !lockedReservation) {
      throw new NotFoundError("Reservation not found");
    }

    return persistReservationDecisionInTx(
      tx,
      {
        channel: "guest_link",
        workspaceId: locked.workspaceId,
        incidentRow,
        lockedOffers,
        lockedOfferId: locked.offerId,
        lockedReservation,
        actorType: "guest",
        actorId: `supplier:${locked.supplierBusinessId}`,
        now: locked.evaluatedAt,
        lockedGuestToken: locked,
        beforeCommitHook: options.beforeCommitHook,
      },
      rawPayload,
    );
  });

  return finalizePostDecisionEvaluation(database, committed, options.now);
}

/**
 * Authenticated registered supplier acceptance or decline on an assigned hold
 * (`reservations:decide_assigned`), sharing exact transactional mechanics and
 * revoking competing unused guest credentials.
 */
export async function submitRegisteredReservationDecision(
  ctx: AuthorisedWorkspaceContext,
  reservationId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: { now?: Date; beforeCommitHook?: () => Promise<void> | void } = {},
): Promise<SubmitDecisionOutcome> {
  assertPermission(ctx.role, "reservations:decide_assigned");

  const parsedId = UuidSchema.safeParse(reservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }

  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const [precheck] = await tx
      .select({
        id: reservations.id,
        incidentId: reservations.incidentId,
        offerId: reservations.offerId,
        supplierBusinessId: offers.supplierBusinessId,
      })
      .from(reservations)
      .innerJoin(
        offers,
        and(
          eq(reservations.workspaceId, offers.workspaceId),
          eq(reservations.incidentId, offers.incidentId),
          eq(reservations.offerId, offers.id),
        ),
      )
      .where(
        and(
          eq(reservations.id, parsedId.data),
          eq(reservations.workspaceId, ctx.workspaceId),
        ),
      )
      .limit(1);

    if (!precheck || precheck.supplierBusinessId !== ctx.businessId) {
      throw new NotFoundError("Reservation not found");
    }

    // Canonical lock order 1: incidents
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        requestingBusinessId: incidents.requestingBusinessId,
        reference: incidents.reference,
        status: incidents.status,
        quantity: incidents.quantity,
        acceptAlternatives: incidents.acceptAlternatives,
        requiredBy: incidents.requiredBy,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, precheck.incidentId),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      )
      .for("update")
      .limit(1);

    if (
      !lockedIncident ||
      lockedIncident.requestingBusinessId === ctx.businessId
    ) {
      throw new NotFoundError("Reservation not found");
    }

    // Canonical lock order 2: offers
    const lockedOffers = await tx
      .select({
        id: offers.id,
        supplierBusinessId: offers.supplierBusinessId,
        matchType: offers.matchType,
        quantityConfirmed: offers.quantityConfirmed,
        etaMinutes: offers.etaMinutes,
        physicalStockConfirmed: offers.physicalStockConfirmed,
        validUntil: offers.validUntil,
        reviewStatus: offers.reviewStatus,
        withdrawnAt: offers.withdrawnAt,
      })
      .from(offers)
      .where(
        and(
          eq(offers.workspaceId, ctx.workspaceId),
          eq(offers.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(offers.id))
      .for("update");

    // Canonical lock order 3: reservations
    const [lockedReservation] = await tx
      .select({
        id: reservations.id,
        offerId: reservations.offerId,
        quantity: reservations.quantity,
        status: reservations.status,
        decisionDeadline: reservations.decisionDeadline,
        notes: reservations.notes,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.id, precheck.id),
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

    const [wsRow] = await tx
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
            precheck.supplierBusinessId,
          ]),
        ),
      );

    const reqBiz = bizRows.find(
      (b) => b.id === lockedIncident.requestingBusinessId,
    );
    const supBiz = bizRows.find((b) => b.id === precheck.supplierBusinessId);

    if (
      !wsRow ||
      wsRow.archivedAt !== null ||
      !reqBiz ||
      !reqBiz.active ||
      !supBiz ||
      !supBiz.active
    ) {
      throw new ForbiddenError(
        "Active workspace and active businesses required to respond to reservations.",
        "INACTIVE_WORKSPACE_OR_BUSINESS",
      );
    }

    return persistReservationDecisionInTx(
      tx,
      {
        channel: "registered_inbox",
        workspaceId: ctx.workspaceId,
        incidentRow: lockedIncident,
        lockedOffers,
        lockedOfferId: lockedReservation.offerId,
        lockedReservation,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        now,
        beforeCommitHook: options.beforeCommitHook,
      },
      rawPayload,
    );
  });

  return finalizePostDecisionEvaluation(database, committed, options.now);
}

/**
 * Retrieves an allowlisted reservation detail DTO for the assigned registered
 * supplier (`/enquiries/reservations/[id]`). Strictly omits competing offers,
 * downtime rates, ranking reasons, and requester internal identifiers.
 */
export async function getRegisteredSupplierReservationDetail(
  ctx: AuthorisedWorkspaceContext,
  reservationId: string,
  db: SparviaDatabase = getDb(),
  options: { now?: Date } = {},
): Promise<{
  canDecide: boolean;
  reservation: ReservationPublicContextDetails;
}> {
  assertPermission(ctx.role, "enquiries:view_assigned");

  const parsedId = UuidSchema.safeParse(reservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }

  const now = options.now ?? new Date();

  const [row] = await db
    .select({
      reservationId: reservations.id,
      status: reservations.status,
      quantity: reservations.quantity,
      agreedTotalPaise: reservations.agreedTotalPaise,
      decisionDeadline: reservations.decisionDeadline,
      acceptedAt: reservations.acceptedAt,
      collectionWindowStart: reservations.collectionWindowStart,
      collectionWindowEnd: reservations.collectionWindowEnd,
      notes: reservations.notes,
      incidentReference: incidents.reference,
      incidentStatus: incidents.status,
      requestingBusinessId: incidents.requestingBusinessId,
      componentName: incidents.componentName,
      category: incidents.category,
      collectionPreference: incidents.collectionPreference,
      supplierBusinessId: offers.supplierBusinessId,
      matchType: offers.matchType,
      actualManufacturer: offers.actualManufacturer,
      actualPartNumber: offers.actualPartNumber,
      technicalSpecs: offers.technicalSpecs,
      condition: offers.condition,
      unitPricePaise: offers.unitPricePaise,
      transportCostPaise: offers.transportCostPaise,
      etaMinutes: offers.etaMinutes,
      offerValidUntil: offers.validUntil,
      offerWithdrawnAt: offers.withdrawnAt,
      requestingBusinessName: requestingBusinesses.name,
      supplierBusinessName: supplierBusinesses.name,
      workspaceArchivedAt: workspaces.archivedAt,
      requestingBusinessActive: requestingBusinesses.active,
      supplierBusinessActive: supplierBusinesses.active,
    })
    .from(reservations)
    .innerJoin(
      workspaces,
      eq(reservations.workspaceId, workspaces.id),
    )
    .innerJoin(
      incidents,
      and(
        eq(reservations.workspaceId, incidents.workspaceId),
        eq(reservations.incidentId, incidents.id),
      ),
    )
    .innerJoin(
      offers,
      and(
        eq(reservations.workspaceId, offers.workspaceId),
        eq(reservations.incidentId, offers.incidentId),
        eq(reservations.offerId, offers.id),
      ),
    )
    .innerJoin(
      requestingBusinesses,
      and(
        eq(incidents.workspaceId, requestingBusinesses.workspaceId),
        eq(incidents.requestingBusinessId, requestingBusinesses.id),
      ),
    )
    .innerJoin(
      supplierBusinesses,
      and(
        eq(offers.workspaceId, supplierBusinesses.workspaceId),
        eq(offers.supplierBusinessId, supplierBusinesses.id),
      ),
    )
    .where(
      and(
        eq(reservations.id, parsedId.data),
        eq(reservations.workspaceId, ctx.workspaceId),
        eq(offers.supplierBusinessId, ctx.businessId),
      ),
    )
    .limit(1);

  if (
    !row ||
    row.workspaceArchivedAt !== null ||
    !row.requestingBusinessActive ||
    !row.supplierBusinessActive ||
    row.requestingBusinessId === ctx.businessId
  ) {
    throw new NotFoundError("Reservation not found");
  }

  const effectiveStatus = resolveEffectiveReservationStatus({
    status: row.status,
    decisionDeadline: row.decisionDeadline,
    offerValidUntil: row.offerValidUntil,
    offerWithdrawnAt: row.offerWithdrawnAt,
    now,
  });

  const canDecide =
    effectiveStatus === "pending" &&
    row.incidentStatus !== "resolved" &&
    row.incidentStatus !== "cancelled";

  return {
    canDecide,
    reservation: {
      reservationId: row.reservationId,
      incidentReference: row.incidentReference,
      requestingBusinessName: row.requestingBusinessName,
      supplierBusinessName: row.supplierBusinessName,
      componentName: row.componentName,
      categoryLabel: formatCategoryLabel(row.category),
      matchType: row.matchType,
      actualManufacturer: row.actualManufacturer,
      actualPartNumber: row.actualPartNumber,
      technicalSpecs: row.technicalSpecs ?? {},
      condition: row.condition,
      quantity: row.quantity,
      unitPricePaise: row.unitPricePaise,
      transportCostPaise: row.transportCostPaise,
      agreedTotalPaise: row.agreedTotalPaise,
      etaMinutes: row.etaMinutes,
      collectionPreference: row.collectionPreference,
      proposedCollectionWindowStart:
        row.collectionWindowStart?.toISOString() ?? null,
      proposedCollectionWindowEnd:
        row.collectionWindowEnd?.toISOString() ?? null,
      requesterNotes: row.notes,
      offerValidUntil: row.offerValidUntil.toISOString(),
      decisionDeadline: row.decisionDeadline.toISOString(),
      status: effectiveStatus,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
    },
  };
}

export interface CancelReservationResult {
  reservationId: string;
  incidentId: string;
  incidentStatus: string;
  cancelledAt: string;
  cascadeEvaluated: boolean;
  escalatedToWave2: boolean;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch;
}

/**
 * Cancels an eligible `pending` or `accepted` reservation hold (`reservations:request`)
 * strictly before fulfilment dispatch/receipt, revoking unused tokens,
 * reconciling incident state, and triggering post-commit cascade evaluation.
 */
export async function cancelReservation(
  ctx: AuthorisedWorkspaceContext,
  reservationId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<CancelReservationResult> {
  assertPermission(ctx.role, "reservations:request");

  const parsedId = UuidSchema.safeParse(reservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }

  const parsedInput = CancelReservationInputSchema.safeParse(rawPayload);
  if (!parsedInput.success) {
    throw new ReservationError(
      400,
      "INVALID_CANCEL_PAYLOAD",
      parsedInput.error.issues[0]?.message ??
        "Provide a reason for cancelling this reservation.",
      { notes: parsedInput.error.issues[0]?.message ?? "Reason required." },
    );
  }

  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const [precheck] = await tx
      .select({
        id: reservations.id,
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

    if (!precheck) {
      throw new NotFoundError("Reservation not found");
    }

    // Canonical lock order 1: incidents
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        requestingBusinessId: incidents.requestingBusinessId,
        quantity: incidents.quantity,
        acceptAlternatives: incidents.acceptAlternatives,
        requiredBy: incidents.requiredBy,
        status: incidents.status,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, precheck.incidentId),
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

    const [wsRow] = await tx
      .select({ archivedAt: workspaces.archivedAt })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId))
      .limit(1);
    const [reqBiz] = await tx
      .select({ active: businesses.active })
      .from(businesses)
      .where(
        and(
          eq(businesses.workspaceId, ctx.workspaceId),
          eq(businesses.id, ctx.businessId),
        ),
      )
      .limit(1);

    if (!wsRow || wsRow.archivedAt !== null || !reqBiz || !reqBiz.active) {
      throw new ForbiddenError(
        "Active workspace and requesting business required to cancel reservations.",
        "INACTIVE_WORKSPACE_OR_BUSINESS",
      );
    }

    // Canonical lock order 2: offers
    const lockedOffers = await tx
      .select({
        id: offers.id,
        supplierBusinessId: offers.supplierBusinessId,
        matchType: offers.matchType,
        quantityConfirmed: offers.quantityConfirmed,
        etaMinutes: offers.etaMinutes,
        physicalStockConfirmed: offers.physicalStockConfirmed,
        validUntil: offers.validUntil,
        reviewStatus: offers.reviewStatus,
        withdrawnAt: offers.withdrawnAt,
      })
      .from(offers)
      .where(
        and(
          eq(offers.workspaceId, ctx.workspaceId),
          eq(offers.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(offers.id))
      .for("update");

    // Canonical lock order 3: reservations
    const [lockedReservation] = await tx
      .select({
        id: reservations.id,
        offerId: reservations.offerId,
        status: reservations.status,
        notes: reservations.notes,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.id, precheck.id),
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(reservations.incidentId, lockedIncident.id),
        ),
      )
      .for("update")
      .limit(1);

    if (!lockedReservation) {
      throw new NotFoundError("Reservation not found");
    }

    if (
      lockedReservation.status !== "pending" &&
      lockedReservation.status !== "accepted"
    ) {
      throw new ReservationError(
        409,
        "RESERVATION_CANNOT_BE_CANCELLED",
        "Only pending or accepted pre-dispatch reservations can be cancelled.",
      );
    }

    const backedOffer = lockedOffers.find(
      (o) => o.id === lockedReservation.offerId,
    );
    if (!backedOffer) {
      throw new NotFoundError("Backed offer not found");
    }

    const now = options.now ?? new Date();
    const cancelMergedNotes = [
      lockedReservation.notes,
      `Cancelled by requester: ${parsedInput.data.notes}`,
    ]
      .filter(Boolean)
      .join(" · ");

    await tx
      .update(reservations)
      .set({
        status: "cancelled",
        cancelledAt: now,
        notes: cancelMergedNotes.slice(0, 500),
      })
      .where(
        and(
          eq(reservations.id, lockedReservation.id),
          eq(reservations.workspaceId, ctx.workspaceId),
        ),
      );

    await revokeReservationGuestTokensInTx(tx, {
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      reservationId: lockedReservation.id,
      supplierBusinessId: backedOffer.supplierBusinessId,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      reason: "reservation_cancelled",
      now,
    });

    const hasSuitableFreshApprovedOffer = lockedOffers.some((offer) =>
      isOfferSuitableFreshApproved({
        offer,
        incident: {
          quantity: lockedIncident.quantity,
          acceptAlternatives: lockedIncident.acceptAlternatives,
          requiredBy: lockedIncident.requiredBy,
        },
        now,
      }),
    );

    const nextIncidentStatus: "review" | "sourcing" =
      hasSuitableFreshApprovedOffer ? "review" : "sourcing";

    await tx
      .update(incidents)
      .set({
        status: nextIncidentStatus,
        version: lockedIncident.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, lockedIncident.id),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      );

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "reservation_cancelled",
      payload: {
        reservationId: lockedReservation.id,
        offerId: lockedReservation.offerId,
        supplierBusinessId: backedOffer.supplierBusinessId,
        previousStatus: lockedReservation.status,
        cancelledAt: now.toISOString(),
        hasReason: true,
      },
      createdAt: now,
    });

    return {
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      reservationId: lockedReservation.id,
      incidentStatus: nextIncidentStatus,
      cancelledAt: now.toISOString(),
    };
  });

  let cascadeEvaluated = false;
  let escalatedToWave2 = false;
  let finalStatus: string = committed.incidentStatus;

  try {
    const evaluation = await evaluateIncidentCascadeSystem(database, {
      workspaceId: committed.workspaceId,
      incidentId: committed.incidentId,
      actorId: ctx.clerkUserId,
      now: options.now,
    });
    cascadeEvaluated = true;
    escalatedToWave2 = evaluation.escalatedToWave2;
    finalStatus = evaluation.incidentStatus;
  } catch {
    // Non-fatal post-commit cascade evaluation
  }

  const syncFingerprint = await getIncidentSourcingSyncDigest(
    ctx,
    committed.incidentId,
    database,
    options.now,
  );
  const workspaceData = await getIncidentWorkspaceData(
    ctx,
    committed.incidentId,
    database,
    { now: options.now },
  );

  return {
    reservationId: committed.reservationId,
    incidentId: committed.incidentId,
    incidentStatus: finalStatus,
    cancelledAt: committed.cancelledAt,
    cascadeEvaluated,
    escalatedToWave2,
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}

export { GUEST_TOKEN_SECURITY_HEADERS };
