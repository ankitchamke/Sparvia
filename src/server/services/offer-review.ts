import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  enquiries,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import { isOfferSuitableFreshApproved } from "@/lib/cascade";
import {
  type SerializedIncidentWorkspacePatch,
  serializeIncidentWorkspacePatch,
} from "@/lib/incident-workspace";
import {
  type OfferReviewDecision,
  validateOfferReviewInput,
} from "@/lib/offer-review";
import {
  AuthHttpError,
  ForbiddenError,
  NotFoundError,
} from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import { TrustedOriginError } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import {
  type AuthorisedWorkspaceContext,
  requireAuthorisedContext,
} from "@/server/auth/workspace";
import { evaluateIncidentCascadeSystem } from "@/server/services/cascade";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";

const UuidSchema = z.string().uuid();
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export type OfferReviewHttpStatus = 400 | 409 | 413 | 422;

export class OfferReviewError extends Error {
  readonly status: OfferReviewHttpStatus;
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(
    status: OfferReviewHttpStatus,
    code: string,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "OfferReviewError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function toOfferReviewErrorResponse(
  error: unknown,
  headers: HeadersInit = NO_STORE_HEADERS,
): NextResponse {
  if (error instanceof OfferReviewError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        fieldErrors: error.fieldErrors,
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

export interface ReviewSubmittedOfferOptions {
  now?: Date;
  beforeCommitHook?: () => Promise<void> | void;
}

export interface ReviewSubmittedOfferResult {
  offerId: string;
  incidentId: string;
  incidentReference: string;
  incidentStatus: string;
  incidentVersion: number;
  reviewStatus: OfferReviewDecision;
  reviewedAt: string | null;
  reviewNotes: string | null;
  hasSuitableFreshApprovedOffer: boolean;
  alreadyReviewed: boolean;
  changed: boolean;
  cascadeEvaluated: boolean;
  escalatedToWave2: boolean;
  evaluationErrorCaptured?: boolean;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch;
}

/**
 * Atomically records or reconsiders an authorised operator's human technical
 * compatibility decision on a submitted supplier offer inside `db.transaction`.
 *
 * Enforces:
 * - `offers:review` permission and strict `(workspaceId, requestingBusinessId)` ownership
 * - Unarchived active workspace and active requesting business
 * - Canonical row locking order (`incidents -> enquiries -> offers`)
 * - Freshness, non-withdrawn state, physical-stock confirmation, and active-reservation guard
 * - Idempotent replay safety (duplicate identical decision+notes emits no duplicate event)
 * - Synchronised `incidents.status` (`sourcing` <-> `review` via canonical suitability)
 * - Post-commit cascade evaluation when rejecting or leaving zero suitable approved offers
 */
export async function reviewSubmittedOffer(
  ctx: AuthorisedWorkspaceContext,
  offerId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: ReviewSubmittedOfferOptions = {},
): Promise<ReviewSubmittedOfferResult> {
  assertPermission(ctx.role, "offers:review");

  const parsedOfferId = UuidSchema.safeParse(offerId);
  if (!parsedOfferId.success) {
    throw new NotFoundError("Offer record could not be found.", "OFFER_NOT_FOUND");
  }

  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const [offerPrecheck] = await tx
      .select({
        id: offers.id,
        incidentId: offers.incidentId,
      })
      .from(offers)
      .where(
        and(
          eq(offers.id, parsedOfferId.data),
          eq(offers.workspaceId, ctx.workspaceId),
        ),
      )
      .limit(1);

    if (!offerPrecheck) {
      throw new NotFoundError(
        "Offer record could not be found.",
        "OFFER_NOT_FOUND",
      );
    }

    // Canonical lock order 1: incidents FOR UPDATE
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        reference: incidents.reference,
        quantity: incidents.quantity,
        acceptAlternatives: incidents.acceptAlternatives,
        requiredBy: incidents.requiredBy,
        status: incidents.status,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, offerPrecheck.incidentId),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      )
      .for("update")
      .limit(1);

    if (
      !lockedIncident ||
      lockedIncident.requestingBusinessId !== ctx.businessId
    ) {
      throw new NotFoundError(
        "Offer record could not be found.",
        "OFFER_NOT_FOUND",
      );
    }

    const [workspaceRow] = await tx
      .select({
        id: workspaces.id,
        archivedAt: workspaces.archivedAt,
      })
      .from(workspaces)
      .where(eq(workspaces.id, ctx.workspaceId))
      .limit(1);

    const [requestingBiz] = await tx
      .select({
        id: businesses.id,
        active: businesses.active,
      })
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
      !requestingBiz ||
      !requestingBiz.active
    ) {
      throw new ForbiddenError(
        "Active workspace and requesting business required to review offers.",
        "INACTIVE_WORKSPACE_OR_BUSINESS",
      );
    }

    if (
      lockedIncident.status !== "sourcing" &&
      lockedIncident.status !== "review"
    ) {
      throw new OfferReviewError(
        409,
        "INCIDENT_NOT_REVIEWABLE",
        "Offers cannot be reviewed once a reservation or closure stage is reached.",
      );
    }

    // Canonical lock order 2/3: enquiries -> offers
    await tx
      .select({ id: enquiries.id })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.workspaceId, ctx.workspaceId),
          eq(enquiries.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(enquiries.id))
      .for("update");

    const lockedOffers = await tx
      .select({
        id: offers.id,
        enquiryId: offers.enquiryId,
        supplierBusinessId: offers.supplierBusinessId,
        matchType: offers.matchType,
        quantityConfirmed: offers.quantityConfirmed,
        etaMinutes: offers.etaMinutes,
        physicalStockConfirmed: offers.physicalStockConfirmed,
        validUntil: offers.validUntil,
        reviewStatus: offers.reviewStatus,
        reviewedAt: offers.reviewedAt,
        reviewNotes: offers.reviewNotes,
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

    const incidentReservations = await tx
      .select({
        offerId: reservations.offerId,
        status: reservations.status,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(reservations.incidentId, lockedIncident.id),
          inArray(reservations.status, [
            "pending",
            "accepted",
            "dispatched",
            "received",
            "declined",
          ]),
        ),
      );

    if (
      incidentReservations.some(
        (r) =>
          r.status === "pending" ||
          r.status === "accepted" ||
          r.status === "dispatched" ||
          r.status === "received",
      )
    ) {
      throw new OfferReviewError(
        409,
        "ACTIVE_RESERVATION_EXISTS",
        "Offer review cannot be changed while a reservation hold is active on this incident.",
      );
    }

    const declinedOfferIds = new Set(
      incidentReservations
        .filter((r) => r.status === "declined")
        .map((r) => r.offerId),
    );

    // Authoritative server timestamp captured strictly after acquiring row locks
    const now = options.now ?? new Date();

    const targetOffer = lockedOffers.find((o) => o.id === parsedOfferId.data);
    if (!targetOffer) {
      throw new NotFoundError(
        "Offer record could not be found.",
        "OFFER_NOT_FOUND",
      );
    }

    if (targetOffer.withdrawnAt !== null) {
      throw new OfferReviewError(
        409,
        "OFFER_WITHDRAWN",
        "Withdrawn offers cannot be reviewed.",
      );
    }

    if (targetOffer.validUntil.getTime() <= now.getTime()) {
      throw new OfferReviewError(
        409,
        "OFFER_EXPIRED",
        "Expired supplier availability cannot be approved or re-reviewed.",
      );
    }

    const validation = validateOfferReviewInput({
      rawPayload,
      offerMatchType: targetOffer.matchType,
      acceptAlternatives: lockedIncident.acceptAlternatives,
    });

    if (!validation.ok) {
      throw new OfferReviewError(
        validation.code === "INVALID_REVIEW_PAYLOAD" ? 400 : 422,
        validation.code,
        validation.message,
        validation.fieldErrors,
      );
    }

    if (
      validation.data.decision === "approved" &&
      !targetOffer.physicalStockConfirmed
    ) {
      throw new OfferReviewError(
        409,
        "STOCK_NOT_CONFIRMED",
        "Offers without fresh physical stock confirmation cannot be approved.",
      );
    }

    const simulatedOffers = lockedOffers.map((item) =>
      item.id === targetOffer.id
        ? {
            ...item,
            reviewStatus: validation.data.decision,
          }
        : item,
    );

    const hasSuitableFreshApprovedOffer = simulatedOffers.some((item) =>
      isOfferSuitableFreshApproved({
        offer: {
          ...item,
          hasDeclinedReservation: declinedOfferIds.has(item.id),
        },
        incident: {
          quantity: lockedIncident.quantity,
          acceptAlternatives: lockedIncident.acceptAlternatives,
          requiredBy: lockedIncident.requiredBy,
        },
        now,
      }),
    );

    const nextIncidentStatus: "sourcing" | "review" =
      hasSuitableFreshApprovedOffer ? "review" : "sourcing";

    const existingNotes = targetOffer.reviewNotes ?? null;
    const sameDecision = targetOffer.reviewStatus === validation.data.decision;
    const sameNotes = existingNotes === validation.data.reviewNotes;
    const sameIncidentStatus = lockedIncident.status === nextIncidentStatus;

    if (sameDecision && sameNotes && sameIncidentStatus) {
      return {
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        incidentReference: lockedIncident.reference,
        incidentStatus: lockedIncident.status,
        incidentVersion: lockedIncident.version,
        offerId: targetOffer.id,
        reviewStatus: targetOffer.reviewStatus as OfferReviewDecision,
        reviewedAt: targetOffer.reviewedAt?.toISOString() ?? null,
        reviewNotes: targetOffer.reviewNotes,
        hasSuitableFreshApprovedOffer,
        alreadyReviewed: true,
        changed: false,
      };
    }

    const notesUpdatedOnly = sameDecision && !sameNotes;
    const offerMutated = !sameDecision || !sameNotes;

    if (offerMutated) {
      await tx
        .update(offers)
        .set({
          reviewStatus: validation.data.decision,
          reviewedBy: ctx.clerkUserId,
          reviewedAt: now,
          reviewNotes: validation.data.reviewNotes,
        })
        .where(
          and(
            eq(offers.workspaceId, ctx.workspaceId),
            eq(offers.incidentId, lockedIncident.id),
            eq(offers.id, targetOffer.id),
          ),
        );
    }

    const nextVersion = lockedIncident.version + 1;
    await tx
      .update(incidents)
      .set({
        status: nextIncidentStatus,
        version: nextVersion,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, lockedIncident.id),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      );

    if (offerMutated) {
      await tx.insert(incidentEvents).values({
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        eventType: "offer_reviewed",
        payload: {
          offerId: targetOffer.id,
          enquiryId: targetOffer.enquiryId,
          supplierBusinessId: targetOffer.supplierBusinessId,
          matchType: targetOffer.matchType,
          previousReviewStatus: targetOffer.reviewStatus,
          reviewStatus: validation.data.decision,
          hasReviewNotes: validation.data.reviewNotes !== null,
          notesUpdatedOnly,
        },
        createdAt: now,
      });
    }

    if (options.beforeCommitHook) {
      await options.beforeCommitHook();
    }

    return {
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      incidentReference: lockedIncident.reference,
      incidentStatus: nextIncidentStatus,
      incidentVersion: nextVersion,
      offerId: targetOffer.id,
      reviewStatus: validation.data.decision,
      reviewedAt: (offerMutated ? now : targetOffer.reviewedAt)?.toISOString() ?? null,
      reviewNotes: validation.data.reviewNotes,
      hasSuitableFreshApprovedOffer,
      alreadyReviewed: false,
      changed: true,
    };
  });

  let cascadeEvaluated = false;
  let escalatedToWave2 = false;
  let evaluationErrorCaptured = false;
  let finalIncidentStatus: string = committed.incidentStatus;
  let finalIncidentVersion = committed.incidentVersion;

  if (committed.changed && !committed.hasSuitableFreshApprovedOffer) {
    try {
      const evaluation = await evaluateIncidentCascadeSystem(database, {
        workspaceId: committed.workspaceId,
        incidentId: committed.incidentId,
        actorId: ctx.clerkUserId,
        now: options.now,
      });
      cascadeEvaluated = true;
      escalatedToWave2 = evaluation.escalatedToWave2;
      finalIncidentStatus = evaluation.incidentStatus;
      finalIncidentVersion = evaluation.incidentVersion;
    } catch {
      evaluationErrorCaptured = true;
    }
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
    offerId: committed.offerId,
    incidentId: committed.incidentId,
    incidentReference: committed.incidentReference,
    incidentStatus: finalIncidentStatus,
    incidentVersion: finalIncidentVersion,
    reviewStatus: committed.reviewStatus,
    reviewedAt: committed.reviewedAt,
    reviewNotes: committed.reviewNotes,
    hasSuitableFreshApprovedOffer: committed.hasSuitableFreshApprovedOffer,
    alreadyReviewed: committed.alreadyReviewed,
    changed: committed.changed || escalatedToWave2,
    cascadeEvaluated,
    escalatedToWave2,
    ...(evaluationErrorCaptured ? { evaluationErrorCaptured: true } : {}),
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}

export async function reviewSubmittedOfferForAuthenticatedUser(
  offerId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: ReviewSubmittedOfferOptions = {},
): Promise<ReviewSubmittedOfferResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, db);
  return reviewSubmittedOffer(ctx, offerId, rawPayload, db, options);
}
