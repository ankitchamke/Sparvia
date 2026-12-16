import "server-only";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  enquiries,
  incidentEvents,
  incidents,
  offers,
  workspaces,
} from "@/db/schema";
import {
  type GuestEnquiryPublicResponse,
  type GuestResponseSubmittedReceiptDto,
  type PostResponseCascadeEvaluationBoundary,
  validateGuestEnquiryResponseSubmission,
} from "@/lib/guest-responses";
import { formatCategoryLabel } from "@/lib/incidents";
import {
  AuthHttpError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { evaluateIncidentCascadeSystem } from "@/server/services/cascade";
import {
  ACTIVE_ENQUIRY_INCIDENT_STATUSES,
  consumeLockedEnquiryGuestTokenInTx,
  GUEST_TOKEN_SECURITY_HEADERS,
  GuestTokenError,
  type GuestTokenInvalidReason,
  lockAndValidateEnquiryTokenForMutationInTx,
  revokeEnquiryGuestTokensInTx,
  type SparviaTransaction,
  validateEnquiryGuestToken,
} from "@/server/services/guest-tokens";

const UuidSchema = z.string().uuid();

export type SupplierResponseChannel = "guest_link" | "registered_inbox";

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
    const isAlreadySubmitted = error.code === "ENQUIRY_ALREADY_RESPONDED";
    return NextResponse.json(
      isAlreadySubmitted
        ? {
            error: error.message,
            code: error.code,
            alreadySubmitted: true,
          }
        : { error: error.message, code: error.code },
      { status: error.status, headers: GUEST_TOKEN_SECURITY_HEADERS },
    );
  }

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500, headers: GUEST_TOKEN_SECURITY_HEADERS },
  );
}

async function readAuthoritativeDbClockInTx(
  tx: SparviaTransaction,
): Promise<Date> {
  const result = await tx.execute(sql`SELECT NOW() AS db_now`);
  const raw = (
    result.rows[0] as { db_now?: Date | string } | undefined
  )?.db_now;
  if (raw instanceof Date) {
    return raw;
  }
  if (typeof raw === "string") {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

function isIncidentStatusAcceptingEnquiry(status: string): boolean {
  return (ACTIVE_ENQUIRY_INCIDENT_STATUSES as readonly string[]).includes(
    status,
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
interface PersistSupplierResponseInTxParams {
  channel: SupplierResponseChannel;
  workspaceId: string;
  incidentId: string;
  enquiryId: string;
  waveId: string;
  supplierBusinessId: string;
  incidentRow: {
    manufacturer: string | null;
    partNumber: string | null;
    normalisedPartNumber: string | null;
    acceptAlternatives: boolean;
    status: string;
  };
  enquiryPreparedAt: Date;
  actorType: "guest" | "operator";
  actorId: string;
  confirmedAt: Date;
  lockedGuestToken?: Awaited<
    ReturnType<typeof lockAndValidateEnquiryTokenForMutationInTx>
  >;
}

async function persistSupplierEnquiryResponseInTx(
  tx: SparviaTransaction,
  params: PersistSupplierResponseInTxParams,
  rawPayload: unknown,
  options: SubmitGuestEnquiryResponseOptions,
) {
  const {
    channel,
    workspaceId,
    incidentId,
    enquiryId,
    waveId,
    supplierBusinessId,
    incidentRow,
    enquiryPreparedAt,
    actorType,
    actorId,
    confirmedAt,
    lockedGuestToken,
  } = params;

  if (confirmedAt.getTime() < enquiryPreparedAt.getTime()) {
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
        eq(enquiries.id, enquiryId),
        eq(enquiries.workspaceId, workspaceId),
        inArray(enquiries.status, ["prepared", "awaiting_response"]),
        isNull(enquiries.respondedAt),
      ),
    )
    .returning({
      id: enquiries.id,
      respondedAt: enquiries.respondedAt,
    });

  if (!updatedEnquiry || !updatedEnquiry.respondedAt) {
    throw new ConflictError(
      "A response has already been submitted for this enquiry.",
      "ENQUIRY_ALREADY_RESPONDED",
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
        workspaceId,
        enquiryId,
        incidentId,
        supplierBusinessId,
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

  if (channel === "guest_link" && lockedGuestToken) {
    await consumeLockedEnquiryGuestTokenInTx(tx, lockedGuestToken);
  } else if (channel === "registered_inbox") {
    // Registered supplier submission supersedes any unused guest credentials
    await revokeEnquiryGuestTokensInTx(tx, {
      workspaceId,
      incidentId,
      enquiryId,
      actorType: "operator",
      actorId,
      reason: "Registered supplier submitted availability response",
      now: confirmedAt,
    });
  }

  await tx
    .update(incidents)
    .set({
      version: sql`${incidents.version} + 1`,
      updatedAt: confirmedAt,
    })
    .where(
      and(
        eq(incidents.id, incidentId),
        eq(incidents.workspaceId, workspaceId),
      ),
    );

  const channelPayload =
    channel === "registered_inbox"
      ? { responseChannel: "registered_inbox" }
      : {};

  await tx.insert(incidentEvents).values({
    workspaceId,
    incidentId,
    actorType,
    actorId,
    eventType: "enquiry_responded",
    payload: {
      enquiryId,
      waveId,
      supplierBusinessId,
      responseKind: validated.responseKind,
      respondedAt: confirmedAt.toISOString(),
      offerId: createdOfferId,
      ...channelPayload,
    },
    createdAt: confirmedAt,
  });

  if (
    createdOfferId &&
    (validated.responseKind === "exact" ||
      validated.responseKind === "alternative")
  ) {
    await tx.insert(incidentEvents).values({
      workspaceId,
      incidentId,
      actorType,
      actorId,
      eventType: "offer_submitted",
      payload: {
        offerId: createdOfferId,
        enquiryId,
        waveId,
        supplierBusinessId,
        matchType: validated.responseKind,
        reviewStatus: "pending",
        validUntil: validated.validUntil.toISOString(),
        physicalStockConfirmed: true,
        ...channelPayload,
      },
      createdAt: confirmedAt,
    });
  }

  if (options.beforeCommitHook) {
    await options.beforeCommitHook();
  }

  const [remainingRow] = await tx
    .select({
      remainingCount: sql<number>`count(*)::int`,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.workspaceId, workspaceId),
        eq(enquiries.incidentId, incidentId),
        eq(enquiries.waveId, waveId),
        inArray(enquiries.status, ["prepared", "awaiting_response"]),
        gt(enquiries.expiresAt, confirmedAt),
      ),
    );

  const remainingOpenEnquiriesInWave = remainingRow?.remainingCount ?? 0;

  return {
    workspaceId,
    incidentId,
    cascadeActorId: actorId,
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
      enquiryId,
      offerId: createdOfferId,
      cascadeEvaluationBoundary: {
        incidentId,
        waveId,
        remainingOpenEnquiriesInWave,
        shouldEvaluateEscalation:
          remainingOpenEnquiriesInWave === 0 && createdOfferId === null,
      },
    },
  };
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

    return persistSupplierEnquiryResponseInTx(
      tx,
      {
        channel: "guest_link",
        workspaceId: locked.workspaceId,
        incidentId: locked.incidentId,
        enquiryId: locked.enquiryId,
        waveId: enquiryRow.waveId,
        supplierBusinessId: locked.supplierBusinessId,
        incidentRow,
        enquiryPreparedAt: enquiryRow.preparedAt,
        actorType: "guest",
        actorId: `supplier:${locked.supplierBusinessId}`,
        confirmedAt: locked.evaluatedAt,
        lockedGuestToken: locked,
      },
      rawPayload,
      options,
    );
  });

  return finalizePostResponseEvaluation(database, committed, options);
}

async function lockVerifiedRegisteredEnquiryInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  nowOverride?: Date,
) {
  const [precheck] = await tx
    .select({
      incidentId: enquiries.incidentId,
      supplierBusinessId: enquiries.supplierBusinessId,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, enquiryId),
        eq(enquiries.workspaceId, ctx.workspaceId),
      ),
    )
    .limit(1);

  if (!precheck || precheck.supplierBusinessId !== ctx.businessId) {
    throw new NotFoundError("Enquiry not found");
  }

  // Canonical lock order matching guest link mutations: incidents -> enquiries
  const [lockedIncident] = await tx
    .select({
      id: incidents.id,
      requestingBusinessId: incidents.requestingBusinessId,
      manufacturer: incidents.manufacturer,
      partNumber: incidents.partNumber,
      normalisedPartNumber: incidents.normalisedPartNumber,
      acceptAlternatives: incidents.acceptAlternatives,
      status: incidents.status,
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

  if (!lockedIncident) {
    throw new NotFoundError("Enquiry not found");
  }

  const [lockedEnquiry] = await tx
    .select({
      id: enquiries.id,
      waveId: enquiries.waveId,
      supplierBusinessId: enquiries.supplierBusinessId,
      status: enquiries.status,
      preparedAt: enquiries.preparedAt,
      openedAt: enquiries.openedAt,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.id, enquiryId),
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(enquiries.incidentId, lockedIncident.id),
      ),
    )
    .for("update")
    .limit(1);

  if (!lockedEnquiry || lockedEnquiry.supplierBusinessId !== ctx.businessId) {
    throw new NotFoundError("Enquiry not found");
  }

  const [workspaceRow] = await tx
    .select({
      archivedAt: workspaces.archivedAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  if (!workspaceRow || workspaceRow.archivedAt !== null) {
    throw new ForbiddenError("Workspace is archived", "WORKSPACE_ARCHIVED");
  }

  const participatingBusinesses = await tx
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

  const activeSet = new Set(
    participatingBusinesses.filter((b) => b.active).map((b) => b.id),
  );
  if (
    !activeSet.has(lockedIncident.requestingBusinessId) ||
    !activeSet.has(lockedEnquiry.supplierBusinessId)
  ) {
    throw new ForbiddenError(
      "Business participation is currently inactive",
      "INACTIVE_BUSINESS",
    );
  }

  const evaluatedAt = nowOverride ?? (await readAuthoritativeDbClockInTx(tx));

  if (!isIncidentStatusAcceptingEnquiry(lockedIncident.status)) {
    throw new ConflictError(
      "This emergency request is no longer accepting responses.",
      "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
    );
  }

  if (lockedEnquiry.status === "cancelled") {
    throw new ConflictError(
      "This enquiry has been cancelled.",
      "ENQUIRY_CANCELLED",
    );
  }

  if (
    lockedEnquiry.status === "responded" ||
    lockedEnquiry.respondedAt !== null
  ) {
    throw new ConflictError(
      "A response has already been submitted for this enquiry.",
      "ENQUIRY_ALREADY_RESPONDED",
    );
  }

  if (
    lockedEnquiry.status === "expired" ||
    lockedEnquiry.expiresAt.getTime() <= evaluatedAt.getTime()
  ) {
    throw new GuestTokenError(
      410,
      "ENQUIRY_EXPIRED",
      "This enquiry has expired and can no longer accept responses.",
    );
  }

  return {
    lockedIncident,
    lockedEnquiry,
    evaluatedAt,
  };
}

/**
 * Atomically submits an availability response for an enquiry assigned to an
 * authenticated registered supplier business, sharing validation, offer persistence,
 * concurrency protection, guest-token revocation, and post-commit escalation evaluation.
 */
export async function submitRegisteredEnquiryResponse(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  rawPayload: unknown,
  db?: SparviaDatabase,
  options: SubmitGuestEnquiryResponseOptions = {},
): Promise<SubmitGuestResponseResult> {
  assertPermission(ctx.role, "enquiries:respond_assigned");

  const parsedId = UuidSchema.safeParse(enquiryId);
  if (!parsedId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const database = db ?? getDb();

  const committed = await database.transaction(async (tx) => {
    const { lockedIncident, lockedEnquiry, evaluatedAt } =
      await lockVerifiedRegisteredEnquiryInTx(
        tx,
        ctx,
        parsedId.data,
        options.now,
      );

    return persistSupplierEnquiryResponseInTx(
      tx,
      {
        channel: "registered_inbox",
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        enquiryId: lockedEnquiry.id,
        waveId: lockedEnquiry.waveId,
        supplierBusinessId: lockedEnquiry.supplierBusinessId,
        incidentRow: lockedIncident,
        enquiryPreparedAt: lockedEnquiry.preparedAt,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        confirmedAt: evaluatedAt,
      },
      rawPayload,
      options,
    );
  });

  return finalizePostResponseEvaluation(database, committed, options);
}

async function finalizePostResponseEvaluation(
  database: SparviaDatabase,
  committed: Awaited<ReturnType<typeof persistSupplierEnquiryResponseInTx>>,
  options: SubmitGuestEnquiryResponseOptions,
): Promise<SubmitGuestResponseResult> {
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
        actorId: committed.cascadeActorId,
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

async function recordEnquiryOpenedInTx(
  tx: SparviaTransaction,
  params: {
    channel: SupplierResponseChannel;
    workspaceId: string;
    incidentId: string;
    enquiryId: string;
    waveId: string;
    supplierBusinessId: string;
    preparedAt: Date;
    openedAt: Date | null;
    openedAtNow: Date;
    actorType: "guest" | "operator";
    actorId: string;
  },
): Promise<RecordGuestEnquiryOpenedResult> {
  if (params.openedAt !== null) {
    return {
      openedAt: params.openedAt.toISOString(),
      recordedNow: false,
    };
  }

  if (params.openedAtNow.getTime() < params.preparedAt.getTime()) {
    throw new GuestResponseValidationError(
      409,
      "INVALID_OPEN_TIMESTAMP",
      "Opened timestamp cannot precede enquiry preparation.",
    );
  }

  const [updated] = await tx
    .update(enquiries)
    .set({ openedAt: params.openedAtNow })
    .where(
      and(
        eq(enquiries.id, params.enquiryId),
        eq(enquiries.workspaceId, params.workspaceId),
        inArray(enquiries.status, ["prepared", "awaiting_response"]),
        isNull(enquiries.openedAt),
        isNull(enquiries.respondedAt),
      ),
    )
    .returning({ openedAt: enquiries.openedAt });

  if (!updated?.openedAt) {
    throw mapGuestTokenReasonToError("inconsistent_scope");
  }

  const channelPayload =
    params.channel === "registered_inbox"
      ? { responseChannel: "registered_inbox" }
      : {};

  await tx.insert(incidentEvents).values({
    workspaceId: params.workspaceId,
    incidentId: params.incidentId,
    actorType: params.actorType,
    actorId: params.actorId,
    eventType: "enquiry_opened",
    payload: {
      enquiryId: params.enquiryId,
      waveId: params.waveId,
      supplierBusinessId: params.supplierBusinessId,
      openedAt: updated.openedAt.toISOString(),
      ...channelPayload,
    },
    createdAt: updated.openedAt,
  });

  return {
    openedAt: updated.openedAt.toISOString(),
    recordedNow: true,
  };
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

    return recordEnquiryOpenedInTx(tx, {
      channel: "guest_link",
      workspaceId: locked.workspaceId,
      incidentId: locked.incidentId,
      enquiryId: locked.enquiryId,
      waveId: enquiryRow.waveId,
      supplierBusinessId: locked.supplierBusinessId,
      preparedAt: enquiryRow.preparedAt,
      openedAt: enquiryRow.openedAt,
      openedAtNow: locked.evaluatedAt,
      actorType: "guest",
      actorId: `supplier:${locked.supplierBusinessId}`,
    });
  });
}

/**
 * Explicitly records genuine registered supplier interaction (`openedAt` +
 * `enquiry_opened` event) when the operator engages with an assigned enquiry.
 */
export async function recordRegisteredEnquiryOpened(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  db?: SparviaDatabase,
  options: { now?: Date } = {},
): Promise<RecordGuestEnquiryOpenedResult> {
  assertPermission(ctx.role, "enquiries:respond_assigned");

  const parsedId = UuidSchema.safeParse(enquiryId);
  if (!parsedId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const database = db ?? getDb();

  return database.transaction(async (tx) => {
    const { lockedIncident, lockedEnquiry, evaluatedAt } =
      await lockVerifiedRegisteredEnquiryInTx(
        tx,
        ctx,
        parsedId.data,
        options.now,
      );

    return recordEnquiryOpenedInTx(tx, {
      channel: "registered_inbox",
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      enquiryId: lockedEnquiry.id,
      waveId: lockedEnquiry.waveId,
      supplierBusinessId: lockedEnquiry.supplierBusinessId,
      preparedAt: lockedEnquiry.preparedAt,
      openedAt: lockedEnquiry.openedAt,
      openedAtNow: evaluatedAt,
      actorType: "operator",
      actorId: ctx.clerkUserId,
    });
  });
}
