import "server-only";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, type SparviaDatabase } from "@/db";
import { enquiries, incidentEvents, incidents, offers } from "@/db/schema";
import {
  type GuestEnquiryPublicResponse,
  type GuestResponseSubmittedReceiptDto,
  type PostResponseCascadeEvaluationBoundary,
  validateGuestEnquiryResponseSubmission,
} from "@/lib/guest-responses";
import { formatCategoryLabel } from "@/lib/incidents";
import { AuthHttpError } from "@/server/auth/errors";
import { evaluateIncidentCascadeSystem } from "@/server/services/cascade";
import {
  consumeLockedEnquiryGuestTokenInTx,
  GUEST_TOKEN_SECURITY_HEADERS,
  GuestTokenError,
  type GuestTokenInvalidReason,
  lockAndValidateEnquiryTokenForMutationInTx,
  validateEnquiryGuestToken,
} from "@/server/services/guest-tokens";

export type GuestResponseHttpStatus = 400 | 409 | 413 | 415 | 422;

export class GuestResponseValidationError extends Error {
  readonly status: GuestResponseHttpStatus;
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(
    status: GuestResponseHttpStatus,
    code: string,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "GuestResponseValidationError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function mapGuestTokenReasonToError(
  reason: GuestTokenInvalidReason,
): GuestTokenError {
  switch (reason) {
    case "malformed_token":
      return new GuestTokenError(
        400,
        "INVALID_TOKEN_FORMAT",
        "Guest enquiry link format is invalid.",
      );
    case "not_found":
    case "wrong_purpose":
    case "inconsistent_scope":
    case "workspace_archived":
    case "inactive_business":
      return new GuestTokenError(
        404,
        "GUEST_LINK_UNAVAILABLE",
        "Guest enquiry link is unavailable.",
      );
    case "revoked":
      return new GuestTokenError(
        410,
        "GUEST_LINK_REVOKED",
        "Guest enquiry link has been revoked.",
      );
    case "expired":
      return new GuestTokenError(
        410,
        "GUEST_LINK_EXPIRED",
        "Guest enquiry link has expired.",
      );
    case "incident_closed":
      return new GuestTokenError(
        409,
        "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
        "This emergency request is no longer accepting responses.",
      );
    case "enquiry_cancelled":
      return new GuestTokenError(
        409,
        "ENQUIRY_CANCELLED",
        "This enquiry has been cancelled.",
      );
  }
}

export function toGuestResponseErrorResponse(error: unknown): NextResponse {
  if (error instanceof GuestResponseValidationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        fieldErrors: error.fieldErrors,
      },
      { status: error.status, headers: GUEST_TOKEN_SECURITY_HEADERS },
    );
  }

  if (error instanceof GuestTokenError) {
    const isAlreadySubmitted =
      error.code === "TOKEN_ALREADY_USED" ||
      error.code === "ENQUIRY_ALREADY_RESPONDED";

    return NextResponse.json(
      isAlreadySubmitted
        ? {
            error: error.message,
            code: error.code,
            alreadySubmitted: true,
          }
        : {
            error: error.message,
            code: error.code,
          },
      { status: error.status, headers: GUEST_TOKEN_SECURITY_HEADERS },
    );
  }

  if (error instanceof AuthHttpError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers: GUEST_TOKEN_SECURITY_HEADERS },
    );
  }

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500, headers: GUEST_TOKEN_SECURITY_HEADERS },
  );
}

export interface GuestEnquiryViewOptions {
  now?: Date;
}

/**
 * Read-only guest enquiry retrieval reusing Task 06-02 `validateEnquiryGuestToken`.
 * Returns strictly allowlisted fields or minimal already-submitted status, and
 * never modifies `used_at`, `opened_at`, `shared_at`, or `incident_events`.
 */
export async function getGuestEnquiryPublicView(
  rawToken: unknown,
  db?: SparviaDatabase,
  options: GuestEnquiryViewOptions = {},
): Promise<GuestEnquiryPublicResponse> {
  const database = db ?? getDb();
  const validation = await validateEnquiryGuestToken(rawToken, database, {
    now: options.now,
  });

  if (validation.status === "invalid") {
    throw mapGuestTokenReasonToError(validation.reason);
  }

  if (validation.status === "already_submitted") {
    return {
      status: "already_submitted",
      canRespond: false,
      enquiry: {
        reference: validation.context.incidentReference,
        requestingBusinessName: validation.context.requestingBusinessName,
        supplierBusinessName: validation.context.supplierName,
        respondedAt: validation.context.respondedAt
          ? validation.context.respondedAt.toISOString()
          : null,
      },
    };
  }

  const [incidentSpecRow] = await database
    .select({
      componentName: incidents.componentName,
      category: incidents.category,
      manufacturer: incidents.manufacturer,
      partNumber: incidents.partNumber,
      technicalSpecs: incidents.technicalSpecs,
      quantity: incidents.quantity,
      requiredBy: incidents.requiredBy,
      collectionPreference: incidents.collectionPreference,
      acceptAlternatives: incidents.acceptAlternatives,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.id, validation.context.incidentId),
        eq(incidents.workspaceId, validation.context.workspaceId),
      ),
    )
    .limit(1);

  if (!incidentSpecRow) {
    throw mapGuestTokenReasonToError("inconsistent_scope");
  }

  return {
    status: "active",
    canRespond: true,
    enquiry: {
      reference: validation.context.incidentReference,
      requestingBusinessName: validation.context.requestingBusinessName,
      supplierBusinessName: validation.context.supplierName,
      componentName: incidentSpecRow.componentName,
      category: incidentSpecRow.category,
      categoryLabel: formatCategoryLabel(incidentSpecRow.category),
      manufacturer: incidentSpecRow.manufacturer,
      partNumber: incidentSpecRow.partNumber,
      technicalSpecs: incidentSpecRow.technicalSpecs,
      quantity: incidentSpecRow.quantity,
      requiredBy: incidentSpecRow.requiredBy.toISOString(),
      collectionPreference: incidentSpecRow.collectionPreference,
      acceptAlternatives: incidentSpecRow.acceptAlternatives,
      enquiryExpiresAt: validation.context.enquiryExpiresAt.toISOString(),
      enquiryStatus: validation.context.enquiryStatus,
    },
  };
}

export interface SubmitGuestResponseResult {
  receipt: GuestResponseSubmittedReceiptDto;
  enquiryId: string;
  offerId: string | null;
  cascadeEvaluationBoundary: PostResponseCascadeEvaluationBoundary;
}

export interface SubmitGuestEnquiryResponseOptions {
  now?: Date;
  beforeConsumeHook?: () => Promise<void> | void;
  beforeCommitHook?: () => Promise<void> | void;
  evaluateCascade?: boolean;
  beforeCascadeEvaluationHook?: () => Promise<void> | void;
}

/**
 * Atomically submits a supplier response (`exact`, `alternative`, or `unavailable`)
 * inside a single PostgreSQL transaction:
 * 1. Canonical row locks (`incidents -> enquiries -> guest_tokens`) + revalidation.
 * 2. Authoritative post-lock timestamp evaluation (`locked.evaluatedAt`).
 * 3. Payload validation against incident identity & alternative policy.
 * 4. Enquiry transition -> `responded` + optional pending-review offer insert.
 * 5. Atomic guest token consumption via `consumeLockedEnquiryGuestTokenInTx`.
 * 6. Incident version increment (preserving eligible sourcing state) & genuine events.
 * 7. Post-commit cascade escalation evaluation isolated so an evaluation fault never
 *    fails an already-committed supplier response.
 */
export async function submitGuestEnquiryResponse(
  rawToken: unknown,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: SubmitGuestEnquiryResponseOptions = {},
): Promise<SubmitGuestResponseResult> {
  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const locked = await lockAndValidateEnquiryTokenForMutationInTx(tx, {
      rawToken,
      now: options.now,
    });

    const confirmedAt = locked.evaluatedAt;

    const [incidentRow] = await tx
      .select({
        id: incidents.id,
        manufacturer: incidents.manufacturer,
        partNumber: incidents.partNumber,
        normalisedPartNumber: incidents.normalisedPartNumber,
        acceptAlternatives: incidents.acceptAlternatives,
        status: incidents.status,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, locked.incidentId),
          eq(incidents.workspaceId, locked.workspaceId),
        ),
      )
      .limit(1);

    const [enquiryRow] = await tx
      .select({
        id: enquiries.id,
        waveId: enquiries.waveId,
        preparedAt: enquiries.preparedAt,
      })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.id, locked.enquiryId),
          eq(enquiries.workspaceId, locked.workspaceId),
          eq(enquiries.incidentId, locked.incidentId),
        ),
      )
      .limit(1);

    if (!incidentRow || !enquiryRow) {
      throw mapGuestTokenReasonToError("inconsistent_scope");
    }

    if (confirmedAt.getTime() < enquiryRow.preparedAt.getTime()) {
      throw new GuestResponseValidationError(
        409,
        "INVALID_RESPONSE_TIMESTAMP",
        "Response confirmation timestamp cannot precede enquiry preparation.",
      );
    }

    const validation = validateGuestEnquiryResponseSubmission(
      rawPayload,
      {
        manufacturer: incidentRow.manufacturer,
        partNumber: incidentRow.partNumber,
        normalisedPartNumber: incidentRow.normalisedPartNumber,
        acceptAlternatives: incidentRow.acceptAlternatives,
      },
      confirmedAt,
    );

    if (!validation.ok) {
      throw new GuestResponseValidationError(
        422,
        validation.code,
        validation.message,
        validation.fieldErrors,
      );
    }

    const validated = validation.data;

    const [updatedEnquiry] = await tx
      .update(enquiries)
      .set({
        status: "responded",
        respondedAt: confirmedAt,
        responseKind: validated.responseKind,
        responseNotes: validated.notes,
      })
      .where(
        and(
          eq(enquiries.id, locked.enquiryId),
          eq(enquiries.workspaceId, locked.workspaceId),
          inArray(enquiries.status, ["prepared", "awaiting_response"]),
          isNull(enquiries.respondedAt),
        ),
      )
      .returning({
        id: enquiries.id,
        respondedAt: enquiries.respondedAt,
      });

    if (!updatedEnquiry || !updatedEnquiry.respondedAt) {
      throw new GuestTokenError(
        409,
        "ENQUIRY_ALREADY_RESPONDED",
        "A response has already been submitted for this enquiry.",
      );
    }

    let createdOfferId: string | null = null;
    let offerValidUntil: string | null = null;
    let physicalStockConfirmed: boolean | null = null;
    let requestedIdentifiersMatchedOrUnknown: {
      manufacturerKnown: boolean;
      partNumberKnown: boolean;
    } | null = null;

    if (
      validated.responseKind === "exact" ||
      validated.responseKind === "alternative"
    ) {
      const [insertedOffer] = await tx
        .insert(offers)
        .values({
          workspaceId: locked.workspaceId,
          enquiryId: locked.enquiryId,
          incidentId: locked.incidentId,
          supplierBusinessId: locked.supplierBusinessId,
          matchType: validated.responseKind,
          actualManufacturer: validated.actualManufacturer,
          actualPartNumber: validated.actualPartNumber,
          technicalSpecs: validated.technicalSpecs,
          quantityConfirmed: validated.quantityConfirmed,
          unitPricePaise: validated.unitPricePaise,
          transportCostPaise: validated.transportCostPaise,
          etaMinutes: validated.etaMinutes,
          condition: validated.condition,
          physicalStockConfirmed: validated.physicalStockConfirmed,
          confirmedAt,
          validUntil: validated.validUntil,
          reviewStatus: "pending",
        })
        .returning({
          id: offers.id,
          validUntil: offers.validUntil,
        });

      createdOfferId = insertedOffer.id;
      offerValidUntil = insertedOffer.validUntil.toISOString();
      physicalStockConfirmed = validated.physicalStockConfirmed;
      requestedIdentifiersMatchedOrUnknown = validated.requestedIdentifiersKnown;
    }

    if (options.beforeConsumeHook) {
      await options.beforeConsumeHook();
    }

    await consumeLockedEnquiryGuestTokenInTx(tx, locked);

    await tx
      .update(incidents)
      .set({
        version: sql`${incidents.version} + 1`,
        updatedAt: confirmedAt,
      })
      .where(
        and(
          eq(incidents.id, locked.incidentId),
          eq(incidents.workspaceId, locked.workspaceId),
        ),
      );

    const actorId = `supplier:${locked.supplierBusinessId}`;

    await tx.insert(incidentEvents).values({
      workspaceId: locked.workspaceId,
      incidentId: locked.incidentId,
      actorType: "guest",
      actorId,
      eventType: "enquiry_responded",
      payload: {
        enquiryId: locked.enquiryId,
        waveId: enquiryRow.waveId,
        supplierBusinessId: locked.supplierBusinessId,
        responseKind: validated.responseKind,
        respondedAt: confirmedAt.toISOString(),
        offerId: createdOfferId,
      },
      createdAt: confirmedAt,
    });

    if (
      createdOfferId &&
      (validated.responseKind === "exact" ||
        validated.responseKind === "alternative")
    ) {
      await tx.insert(incidentEvents).values({
        workspaceId: locked.workspaceId,
        incidentId: locked.incidentId,
        actorType: "guest",
        actorId,
        eventType: "offer_submitted",
        payload: {
          offerId: createdOfferId,
          enquiryId: locked.enquiryId,
          waveId: enquiryRow.waveId,
          supplierBusinessId: locked.supplierBusinessId,
          matchType: validated.responseKind,
          reviewStatus: "pending",
          validUntil: validated.validUntil.toISOString(),
          physicalStockConfirmed: true,
        },
        createdAt: confirmedAt,
      });
    }

    if (options.beforeCommitHook) {
      await options.beforeCommitHook();
    }

    // Integration boundary for future Task 06-06A cascade evaluation
    const [remainingRow] = await tx
      .select({
        remainingCount: sql<number>`count(*)::int`,
      })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.workspaceId, locked.workspaceId),
          eq(enquiries.incidentId, locked.incidentId),
          eq(enquiries.waveId, enquiryRow.waveId),
          inArray(enquiries.status, ["prepared", "awaiting_response"]),
          gt(enquiries.expiresAt, confirmedAt),
        ),
      );

    const remainingOpenEnquiriesInWave = remainingRow?.remainingCount ?? 0;

    return {
      workspaceId: locked.workspaceId,
      incidentId: locked.incidentId,
      supplierBusinessId: locked.supplierBusinessId,
      confirmedAt,
      result: {
        receipt: {
          status: "responded" as const,
          responseKind: validated.responseKind,
          respondedAt: confirmedAt.toISOString(),
          reviewStatus: (createdOfferId ? "pending" : null) as
            | "pending"
            | null,
          offerValidUntil,
          physicalStockConfirmed,
          requestedIdentifiersMatchedOrUnknown,
        },
        enquiryId: locked.enquiryId,
        offerId: createdOfferId,
        cascadeEvaluationBoundary: {
          incidentId: locked.incidentId,
          waveId: enquiryRow.waveId,
          remainingOpenEnquiriesInWave,
          shouldEvaluateEscalation:
            remainingOpenEnquiriesInWave === 0 && createdOfferId === null,
        },
      },
    };
  });

  let evaluationAttempted = false;
  let escalatedToWave2 = false;
  let evaluationErrorCaptured = false;

  if (options.evaluateCascade !== false) {
    evaluationAttempted = true;
    try {
      if (options.beforeCascadeEvaluationHook) {
        await options.beforeCascadeEvaluationHook();
      }
      const evaluation = await evaluateIncidentCascadeSystem(database, {
        workspaceId: committed.workspaceId,
        incidentId: committed.incidentId,
        actorId: `supplier:${committed.supplierBusinessId}`,
        now: committed.confirmedAt,
      });
      escalatedToWave2 = evaluation.escalatedToWave2;
    } catch {
      evaluationErrorCaptured = true;
    }
  }

  return {
    ...committed.result,
    cascadeEvaluationBoundary: {
      ...committed.result.cascadeEvaluationBoundary,
      evaluationAttempted,
      escalatedToWave2,
      evaluationErrorCaptured,
    },
  };
}

export interface RecordGuestEnquiryOpenedResult {
  openedAt: string;
  recordedNow: boolean;
}

/**
 * Explicitly records genuine supplier interaction (`openedAt` + `enquiry_opened`
 * event) when the supplier actively engages with an active enquiry in the UI.
 *
 * Never invoked during passive `GET` requests or link previews, never consumes
 * the guest token (`usedAt`), and remains idempotent across repeated interactions.
 */
export async function recordGuestEnquiryOpened(
  rawToken: unknown,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<RecordGuestEnquiryOpenedResult> {
  const database = db ?? getDb();

  return database.transaction(async (tx) => {
    const locked = await lockAndValidateEnquiryTokenForMutationInTx(tx, {
      rawToken,
      now: options.now,
    });

    const openedAtNow = locked.evaluatedAt;

    const [enquiryRow] = await tx
      .select({
        id: enquiries.id,
        waveId: enquiries.waveId,
        preparedAt: enquiries.preparedAt,
        openedAt: enquiries.openedAt,
      })
      .from(enquiries)
      .where(
        and(
          eq(enquiries.id, locked.enquiryId),
          eq(enquiries.workspaceId, locked.workspaceId),
          eq(enquiries.incidentId, locked.incidentId),
        ),
      )
      .limit(1);

    if (!enquiryRow) {
      throw mapGuestTokenReasonToError("inconsistent_scope");
    }

    if (enquiryRow.openedAt !== null) {
      return {
        openedAt: enquiryRow.openedAt.toISOString(),
        recordedNow: false,
      };
    }

    if (openedAtNow.getTime() < enquiryRow.preparedAt.getTime()) {
      throw new GuestResponseValidationError(
        409,
        "INVALID_OPEN_TIMESTAMP",
        "Opened timestamp cannot precede enquiry preparation.",
      );
    }

    const [updated] = await tx
      .update(enquiries)
      .set({ openedAt: openedAtNow })
      .where(
        and(
          eq(enquiries.id, locked.enquiryId),
          eq(enquiries.workspaceId, locked.workspaceId),
          inArray(enquiries.status, ["prepared", "awaiting_response"]),
          isNull(enquiries.openedAt),
          isNull(enquiries.respondedAt),
        ),
      )
      .returning({ openedAt: enquiries.openedAt });

    if (!updated?.openedAt) {
      throw mapGuestTokenReasonToError("inconsistent_scope");
    }

    await tx.insert(incidentEvents).values({
      workspaceId: locked.workspaceId,
      incidentId: locked.incidentId,
      actorType: "guest",
      actorId: `supplier:${locked.supplierBusinessId}`,
      eventType: "enquiry_opened",
      payload: {
        enquiryId: locked.enquiryId,
        waveId: enquiryRow.waveId,
        supplierBusinessId: locked.supplierBusinessId,
        openedAt: updated.openedAt.toISOString(),
      },
      createdAt: updated.openedAt,
    });

    return {
      openedAt: updated.openedAt.toISOString(),
      recordedNow: true,
    };
  });
}
