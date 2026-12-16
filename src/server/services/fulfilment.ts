import "server-only";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  cascadeWaves,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  offers,
  reservations,
  workspaces,
} from "@/db/schema";
import {
  buildAuthoritativeDowntimeSummary,
  CancelIncidentInputSchema,
  type FulfilmentArrangement,
  RecordFulfilmentInputSchema,
  ResolveIncidentInputSchema,
  validateReceiptVerification,
} from "@/lib/fulfilment";
import {
  type IncidentResolutionOutcome,
  serializeIncidentWorkspacePatch,
  type SerializedIncidentWorkspacePatch,
} from "@/lib/incident-workspace";
import { type ReservationStatus } from "@/lib/reservations";
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import { type AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import { type SparviaTransaction } from "@/server/services/guest-tokens";
import {
  getIncidentSourcingSyncDigest,
  getIncidentWorkspaceData,
} from "@/server/services/incident-queries";
import { ReservationError } from "@/server/services/reservations";

const UuidSchema = z.string().uuid();

export interface FulfilmentMutationOptions {
  now?: Date;
}

export interface RecordFulfilmentResult {
  reservationId: string;
  incidentId: string;
  reservationStatus: ReservationStatus;
  incidentStatus: string;
  dispatchedAt: string | null;
  receivedAt: string | null;
  alreadyRecorded: boolean;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch;
}

export interface ResolveIncidentResult {
  incidentId: string;
  incidentStatus: "resolved" | "cancelled";
  resolutionOutcome: IncidentResolutionOutcome;
  resolvedAt: string;
  alreadyClosed: boolean;
  downtimeMinutes: number;
  estimatedDowntimeCostPaise: number | null;
  syncFingerprint: string;
  workspacePatch: SerializedIncidentWorkspacePatch;
}

async function assertActiveWorkspaceAndRequestingBusinessInTx(
  tx: SparviaTransaction,
  workspaceId: string,
  businessId: string,
  actionLabel: string,
): Promise<void> {
  const [wsRow] = await tx
    .select({ archivedAt: workspaces.archivedAt })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  const [reqBiz] = await tx
    .select({ active: businesses.active })
    .from(businesses)
    .where(
      and(eq(businesses.workspaceId, workspaceId), eq(businesses.id, businessId)),
    )
    .limit(1);

  if (!wsRow || wsRow.archivedAt !== null || !reqBiz || !reqBiz.active) {
    throw new ForbiddenError(
      `Active workspace and requesting business required to ${actionLabel}.`,
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }
}

async function closeRemainingSourcingArtifactsInTx(
  tx: SparviaTransaction,
  params: {
    workspaceId: string;
    incidentId: string;
    actorId: string;
    waveCloseStatus: "complete" | "cancelled";
    enquiryIds: readonly string[];
    reservationIds: readonly string[];
    offersById: ReadonlyMap<
      string,
      { id: string; supplierBusinessId: string }
    >;
    lockedReservations: readonly {
      id: string;
      offerId: string;
      status: ReservationStatus;
      notes: string | null;
    }[];
    closeNotes: string;
    now: Date;
  },
): Promise<{
  closedWaveCount: number;
  cancelledEnquiryCount: number;
  revokedTokenCount: number;
  cancelledReservationId: string | null;
}> {
  const {
    workspaceId,
    incidentId,
    actorId,
    waveCloseStatus,
    enquiryIds,
    reservationIds,
    offersById,
    lockedReservations,
    closeNotes,
    now,
  } = params;

  const updatedWaves = await tx
    .update(cascadeWaves)
    .set({
      status: waveCloseStatus,
      completedAt: now,
    })
    .where(
      and(
        eq(cascadeWaves.workspaceId, workspaceId),
        eq(cascadeWaves.incidentId, incidentId),
        eq(cascadeWaves.status, "active"),
      ),
    )
    .returning({ id: cascadeWaves.id });

  const updatedEnquiries = await tx
    .update(enquiries)
    .set({
      status: "cancelled",
    })
    .where(
      and(
        eq(enquiries.workspaceId, workspaceId),
        eq(enquiries.incidentId, incidentId),
        inArray(enquiries.status, ["prepared", "awaiting_response"]),
      ),
    )
    .returning({ id: enquiries.id });

  let revokedTokenCount = 0;
  if (enquiryIds.length > 0 || reservationIds.length > 0) {
    const scopeFilter =
      enquiryIds.length > 0 && reservationIds.length > 0
        ? or(
            inArray(guestTokens.enquiryId, [...enquiryIds]),
            inArray(guestTokens.reservationId, [...reservationIds]),
          )
        : enquiryIds.length > 0
          ? inArray(guestTokens.enquiryId, [...enquiryIds])
          : inArray(guestTokens.reservationId, [...reservationIds]);

    const revokedTokens = await tx
      .update(guestTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(guestTokens.workspaceId, workspaceId),
          scopeFilter,
          isNull(guestTokens.revokedAt),
          isNull(guestTokens.usedAt),
        ),
      )
      .returning({ id: guestTokens.id });

    revokedTokenCount = revokedTokens.length;
  }

  let cancelledReservationId: string | null = null;
  for (const res of lockedReservations) {
    if (res.status === "pending" || res.status === "accepted") {
      const mergedNotes = [res.notes, `Closed: ${closeNotes}`]
        .filter((part): part is string => Boolean(part && part.trim().length > 0))
        .join("\n")
        .slice(0, 1000);

      await tx
        .update(reservations)
        .set({
          status: "cancelled",
          cancelledAt: now,
          notes: mergedNotes || null,
        })
        .where(
          and(
            eq(reservations.id, res.id),
            eq(reservations.workspaceId, workspaceId),
            eq(reservations.incidentId, incidentId),
          ),
        );

      const backedOffer = offersById.get(res.offerId);
      await tx.insert(incidentEvents).values({
        workspaceId,
        incidentId,
        actorType: "operator",
        actorId,
        eventType: "reservation_cancelled",
        payload: {
          reservationId: res.id,
          offerId: res.offerId,
          supplierBusinessId: backedOffer?.supplierBusinessId ?? null,
          previousStatus: res.status,
          cancelledAt: now.toISOString(),
          hasReason: true,
        },
        createdAt: now,
      });
      cancelledReservationId = res.id;
    }
  }

  return {
    closedWaveCount: updatedWaves.length,
    cancelledEnquiryCount: updatedEnquiries.length,
    revokedTokenCount,
    cancelledReservationId,
  };
}

/**
 * Transitions an accepted reservation through genuine operational fulfilment
 * milestones (`accepted -> dispatched -> received`) under strict workspace,
 * requesting-business ownership, and canonical transaction locking.
 */
export async function recordReservationFulfilment(
  ctx: AuthorisedWorkspaceContext,
  rawReservationId: string,
  rawInput: unknown,
  database: SparviaDatabase = getDb(),
  options: FulfilmentMutationOptions = {},
): Promise<RecordFulfilmentResult> {
  assertPermission(ctx.role, "fulfilment:record_receipt");

  const parsedId = UuidSchema.safeParse(rawReservationId);
  if (!parsedId.success) {
    throw new NotFoundError("Reservation not found");
  }

  const parsedInput = RecordFulfilmentInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedInput.error.issues) {
      const key = issue.path[0] ? String(issue.path[0]) : "form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new ReservationError(
      400,
      "VALIDATION_ERROR",
      parsedInput.error.issues[0]?.message ??
        "Invalid fulfilment confirmation details.",
      fieldErrors,
    );
  }

  const input = parsedInput.data;

  const [precheck] = await database
    .select({
      id: reservations.id,
      incidentId: reservations.incidentId,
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

  const committed = await database.transaction(async (tx) => {
    // Canonical lock order 1: incident row
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        status: incidents.status,
        quantity: incidents.quantity,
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

    await assertActiveWorkspaceAndRequestingBusinessInTx(
      tx,
      ctx.workspaceId,
      ctx.businessId,
      "record fulfilment",
    );

    // Canonical lock order 2: offers
    const lockedOffers = await tx
      .select({
        id: offers.id,
        supplierBusinessId: offers.supplierBusinessId,
        reviewStatus: offers.reviewStatus,
        physicalStockConfirmed: offers.physicalStockConfirmed,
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

    // Canonical lock order 3: reservation row
    const [lockedReservation] = await tx
      .select({
        id: reservations.id,
        offerId: reservations.offerId,
        status: reservations.status,
        quantity: reservations.quantity,
        dispatchedAt: reservations.dispatchedAt,
        receivedAt: reservations.receivedAt,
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

    const backedOffer = lockedOffers.find(
      (o) => o.id === lockedReservation.offerId,
    );
    if (!backedOffer) {
      throw new NotFoundError("Backed offer not found");
    }

    if (
      lockedIncident.status === "resolved" ||
      lockedIncident.status === "cancelled"
    ) {
      throw new ReservationError(
        409,
        "INCIDENT_ALREADY_TERMINAL",
        "Cannot record fulfilment after incident closure.",
      );
    }

    const now = options.now ?? new Date();

    if (input.stage === "dispatch") {
      if (
        lockedReservation.status === "dispatched" &&
        lockedIncident.status === "fulfilment"
      ) {
        return {
          reservationId: lockedReservation.id,
          incidentId: lockedIncident.id,
          reservationStatus: "dispatched" as ReservationStatus,
          incidentStatus: lockedIncident.status,
          dispatchedAt:
            lockedReservation.dispatchedAt?.toISOString() ?? now.toISOString(),
          receivedAt: lockedReservation.receivedAt?.toISOString() ?? null,
          alreadyRecorded: true,
        };
      }

      if (lockedReservation.status === "received") {
        throw new ReservationError(
          409,
          "RESERVATION_STAGE_CONFLICT",
          "Cannot record dispatch after physical receipt has already been confirmed.",
        );
      }

      if (
        lockedReservation.status !== "accepted" ||
        lockedIncident.status !== "reserved"
      ) {
        throw new ReservationError(
          409,
          "RESERVATION_INVALID_STATE_FOR_DISPATCH",
          "Dispatch or collection can only be recorded for an accepted reservation.",
        );
      }

      await tx
        .update(reservations)
        .set({
          status: "dispatched",
          dispatchedAt: now,
        })
        .where(
          and(
            eq(reservations.id, lockedReservation.id),
            eq(reservations.workspaceId, ctx.workspaceId),
            eq(reservations.incidentId, lockedIncident.id),
          ),
        );

      await tx
        .update(incidents)
        .set({
          status: "fulfilment",
          version: lockedIncident.version + 1,
          updatedAt: now,
        })
        .where(
          and(
            eq(incidents.id, lockedIncident.id),
            eq(incidents.workspaceId, ctx.workspaceId),
          ),
        );

      const arrangement: FulfilmentArrangement = input.arrangement;
      await tx.insert(incidentEvents).values({
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        eventType: "reservation_dispatched",
        payload: {
          reservationId: lockedReservation.id,
          offerId: lockedReservation.offerId,
          supplierBusinessId: backedOffer.supplierBusinessId,
          arrangement,
          dispatchedAt: now.toISOString(),
          hasNotes: Boolean(input.notes),
          ...(input.notes ? { notes: input.notes } : {}),
          ...(input.clientRequestId
            ? { clientRequestId: input.clientRequestId }
            : {}),
        },
        createdAt: now,
      });

      return {
        reservationId: lockedReservation.id,
        incidentId: lockedIncident.id,
        reservationStatus: "dispatched" as ReservationStatus,
        incidentStatus: "fulfilment",
        dispatchedAt: now.toISOString(),
        receivedAt: null,
        alreadyRecorded: false,
      };
    }

    // stage === "receipt"
    if (
      lockedReservation.status === "received" &&
      lockedIncident.status === "received"
    ) {
      return {
        reservationId: lockedReservation.id,
        incidentId: lockedIncident.id,
        reservationStatus: "received" as ReservationStatus,
        incidentStatus: lockedIncident.status,
        dispatchedAt: lockedReservation.dispatchedAt?.toISOString() ?? null,
        receivedAt:
          lockedReservation.receivedAt?.toISOString() ?? now.toISOString(),
        alreadyRecorded: true,
      };
    }

    if (
      lockedReservation.status !== "dispatched" ||
      lockedIncident.status !== "fulfilment"
    ) {
      throw new ReservationError(
        409,
        "RESERVATION_INVALID_STATE_FOR_RECEIPT",
        "Physical receipt requires an active dispatch or collection first.",
      );
    }

    const verification = validateReceiptVerification({
      componentMatchedConfirmed: input.componentMatchedConfirmed,
      conditionAcceptableConfirmed: input.conditionAcceptableConfirmed,
      quantityReceived: input.quantityReceived,
      requiredQuantity: lockedReservation.quantity,
    });

    if (!verification.valid) {
      throw new ReservationError(
        422,
        "RECEIPT_VERIFICATION_FAILED",
        verification.message ??
          "Delivered component did not pass physical receipt verification.",
        verification.fieldErrors,
      );
    }

    await tx
      .update(reservations)
      .set({
        status: "received",
        receivedAt: now,
      })
      .where(
        and(
          eq(reservations.id, lockedReservation.id),
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(reservations.incidentId, lockedIncident.id),
        ),
      );

    await tx
      .update(incidents)
      .set({
        status: "received",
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
      eventType: "reservation_received",
      payload: {
        reservationId: lockedReservation.id,
        offerId: lockedReservation.offerId,
        supplierBusinessId: backedOffer.supplierBusinessId,
        quantityReceived: input.quantityReceived,
        requiredQuantity: lockedReservation.quantity,
        componentMatchedConfirmed: true,
        conditionAcceptableConfirmed: true,
        receivedAt: now.toISOString(),
        hasNotes: Boolean(input.notes),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.clientRequestId
          ? { clientRequestId: input.clientRequestId }
          : {}),
      },
      createdAt: now,
    });

    return {
      reservationId: lockedReservation.id,
      incidentId: lockedIncident.id,
      reservationStatus: "received" as ReservationStatus,
      incidentStatus: "received",
      dispatchedAt: lockedReservation.dispatchedAt?.toISOString() ?? null,
      receivedAt: now.toISOString(),
      alreadyRecorded: false,
    };
  });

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
    ...committed,
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}

/**
 * Resolves an incident explicitly with verified production restoration
 * (`resolved_through_network`, requiring genuine physical receipt + restoration
 * confirmation) or non-network closure (`sourced_externally` / `unresolved`).
 */
export async function resolveIncident(
  ctx: AuthorisedWorkspaceContext,
  rawIncidentId: string,
  rawInput: unknown,
  database: SparviaDatabase = getDb(),
  options: FulfilmentMutationOptions = {},
): Promise<ResolveIncidentResult> {
  assertPermission(ctx.role, "incidents:resolve");

  const parsedId = UuidSchema.safeParse(rawIncidentId);
  if (!parsedId.success) {
    throw new NotFoundError("Incident not found");
  }

  const parsedInput = ResolveIncidentInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedInput.error.issues) {
      const key = issue.path[0] ? String(issue.path[0]) : "form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new ReservationError(
      400,
      "VALIDATION_ERROR",
      parsedInput.error.issues[0]?.message ??
        "Invalid incident resolution details.",
      fieldErrors,
    );
  }

  const input = parsedInput.data;

  const committed = await database.transaction(async (tx) => {
    // Canonical lock order 1: incidents
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        status: incidents.status,
        resolutionOutcome: incidents.resolutionOutcome,
        resolvedAt: incidents.resolvedAt,
        downtimeStartedAt: incidents.downtimeStartedAt,
        downtimeRatePaise: incidents.downtimeRatePaise,
        updatedAt: incidents.updatedAt,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, parsedId.data),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .for("update")
      .limit(1);

    if (!lockedIncident) {
      throw new NotFoundError("Incident not found");
    }

    await assertActiveWorkspaceAndRequestingBusinessInTx(
      tx,
      ctx.workspaceId,
      ctx.businessId,
      "resolve incidents",
    );

    if (lockedIncident.status === "cancelled") {
      throw new ReservationError(
        409,
        "INCIDENT_ALREADY_CANCELLED",
        "Cancelled incidents cannot be transitioned to resolved.",
      );
    }

    const now = options.now ?? new Date();

    if (lockedIncident.status === "resolved") {
      if (lockedIncident.resolutionOutcome === input.outcome) {
        const downtime = buildAuthoritativeDowntimeSummary({
          status: "resolved",
          resolutionOutcome: lockedIncident.resolutionOutcome,
          downtimeStartedAt: lockedIncident.downtimeStartedAt,
          resolvedAt: lockedIncident.resolvedAt,
          updatedAt: lockedIncident.updatedAt,
          downtimeRatePaise: lockedIncident.downtimeRatePaise,
          now,
        });

        return {
          incidentId: lockedIncident.id,
          incidentStatus: "resolved" as const,
          resolutionOutcome: lockedIncident.resolutionOutcome,
          resolvedAt: (
            lockedIncident.resolvedAt ?? lockedIncident.updatedAt
          ).toISOString(),
          alreadyClosed: true,
          downtimeMinutes: downtime.durationMinutes,
          estimatedDowntimeCostPaise: downtime.estimatedCostPaise,
        };
      }

      throw new ReservationError(
        409,
        "INCIDENT_ALREADY_RESOLVED",
        "Incident has already been resolved under a different outcome.",
      );
    }

    // Canonical lock order 2: cascade_waves -> enquiries -> offers -> reservations -> guest_tokens
    const lockedWaves = await tx
      .select({ id: cascadeWaves.id })
      .from(cascadeWaves)
      .where(
        and(
          eq(cascadeWaves.workspaceId, ctx.workspaceId),
          eq(cascadeWaves.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(cascadeWaves.waveNumber))
      .for("update");

    const lockedEnquiries = await tx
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
        supplierBusinessId: offers.supplierBusinessId,
        reviewStatus: offers.reviewStatus,
        physicalStockConfirmed: offers.physicalStockConfirmed,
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

    const lockedReservations = await tx
      .select({
        id: reservations.id,
        offerId: reservations.offerId,
        status: reservations.status,
        notes: reservations.notes,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(reservations.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(reservations.id))
      .for("update");

    const enquiryIds = lockedEnquiries.map((e) => e.id);
    const reservationIds = lockedReservations.map((r) => r.id);

    if (enquiryIds.length > 0 || reservationIds.length > 0) {
      const tokenFilter =
        enquiryIds.length > 0 && reservationIds.length > 0
          ? or(
              inArray(guestTokens.enquiryId, enquiryIds),
              inArray(guestTokens.reservationId, reservationIds),
            )
          : enquiryIds.length > 0
            ? inArray(guestTokens.enquiryId, enquiryIds)
            : inArray(guestTokens.reservationId, reservationIds);

      await tx
        .select({ id: guestTokens.id })
        .from(guestTokens)
        .where(
          and(eq(guestTokens.workspaceId, ctx.workspaceId), tokenFilter),
        )
        .orderBy(asc(guestTokens.id))
        .for("update");
    }

    const offersById = new Map(lockedOffers.map((o) => [o.id, o]));
    let verifiedReceivedReservationId: string | null = null;
    let verifiedSupplierBusinessId: string | null = null;

    if (input.outcome === "resolved_through_network") {
      if (!input.productionRestoredConfirmed) {
        throw new ReservationError(
          422,
          "RESTORATION_CONFIRMATION_REQUIRED",
          "Confirm production restoration before completing network resolution.",
          {
            productionRestoredConfirmed:
              "Confirm that the replacement part is installed and the line is running.",
          },
        );
      }

      const receivedReservation = lockedReservations.find(
        (r) => r.status === "received",
      );
      const backedOffer = receivedReservation
        ? offersById.get(receivedReservation.offerId)
        : undefined;

      if (
        lockedIncident.status !== "received" ||
        !receivedReservation ||
        !backedOffer ||
        backedOffer.reviewStatus !== "approved" ||
        !backedOffer.physicalStockConfirmed ||
        backedOffer.withdrawnAt !== null
      ) {
        throw new ReservationError(
          409,
          "RECEIPT_REQUIRED_BEFORE_RESOLUTION",
          "Physical receipt of an approved network component is required before confirming production restoration.",
        );
      }

      verifiedReceivedReservationId = receivedReservation.id;
      verifiedSupplierBusinessId = backedOffer.supplierBusinessId;
    } else {
      const dispatchedReservation = lockedReservations.find(
        (r) => r.status === "dispatched",
      );
      if (dispatchedReservation && input.outcome === "sourced_externally") {
        throw new ReservationError(
          409,
          "ACTIVE_DISPATCH_CONFLICT",
          "A reserved network component is already dispatched. Record physical receipt or close as unresolved if not completed.",
        );
      }
    }

    const cleanup = await closeRemainingSourcingArtifactsInTx(tx, {
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorId: ctx.clerkUserId,
      waveCloseStatus:
        input.outcome === "resolved_through_network" ? "complete" : "cancelled",
      enquiryIds,
      reservationIds,
      offersById,
      lockedReservations,
      closeNotes:
        input.outcome === "resolved_through_network"
          ? "Resolved through Sparvia network"
          : input.notes ?? `Closed as ${input.outcome}`,
      now,
    });

    const outcome = input.outcome;
    await tx
      .update(incidents)
      .set({
        status: "resolved",
        resolutionOutcome: outcome,
        resolvedAt: now,
        resolutionNotes: input.notes ?? null,
        version: lockedIncident.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, lockedIncident.id),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      );

    const downtime = buildAuthoritativeDowntimeSummary({
      status: "resolved",
      resolutionOutcome: outcome,
      downtimeStartedAt: lockedIncident.downtimeStartedAt,
      resolvedAt: now,
      updatedAt: now,
      downtimeRatePaise: lockedIncident.downtimeRatePaise,
      now,
    });

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "incident_resolved",
      payload: {
        outcome,
        resolvedAt: now.toISOString(),
        productionRestoredConfirmed: outcome === "resolved_through_network",
        downtimeMinutes: downtime.durationMinutes,
        ...(downtime.estimatedCostPaise !== null
          ? { estimatedDowntimeCostPaise: downtime.estimatedCostPaise }
          : {}),
        ...(verifiedReceivedReservationId
          ? {
              reservationId: verifiedReceivedReservationId,
              supplierBusinessId: verifiedSupplierBusinessId,
            }
          : {}),
        closedWaveCount: cleanup.closedWaveCount,
        cancelledEnquiryCount: cleanup.cancelledEnquiryCount,
        revokedTokenCount: cleanup.revokedTokenCount,
        lockedWaveCount: lockedWaves.length,
        hasNotes: Boolean(input.notes),
        ...(input.clientRequestId
          ? { clientRequestId: input.clientRequestId }
          : {}),
      },
      createdAt: now,
    });

    return {
      incidentId: lockedIncident.id,
      incidentStatus: "resolved" as const,
      resolutionOutcome: outcome,
      resolvedAt: now.toISOString(),
      alreadyClosed: false,
      downtimeMinutes: downtime.durationMinutes,
      estimatedDowntimeCostPaise: downtime.estimatedCostPaise,
    };
  });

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
    ...committed,
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}

/**
 * Cancels an unresolved emergency incident prior to dispatch/receipt, revoking
 * open credentials and freezing elapsed downtime without creating false
 * restoration or fulfilment evidence.
 */
export async function cancelIncident(
  ctx: AuthorisedWorkspaceContext,
  rawIncidentId: string,
  rawInput: unknown,
  database: SparviaDatabase = getDb(),
  options: FulfilmentMutationOptions = {},
): Promise<ResolveIncidentResult> {
  assertPermission(ctx.role, "incidents:resolve");

  const parsedId = UuidSchema.safeParse(rawIncidentId);
  if (!parsedId.success) {
    throw new NotFoundError("Incident not found");
  }

  const parsedInput = CancelIncidentInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedInput.error.issues) {
      const key = issue.path[0] ? String(issue.path[0]) : "form";
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    throw new ReservationError(
      400,
      "VALIDATION_ERROR",
      parsedInput.error.issues[0]?.message ??
        "Invalid incident cancellation details.",
      fieldErrors,
    );
  }

  const input = parsedInput.data;

  const committed = await database.transaction(async (tx) => {
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        status: incidents.status,
        resolutionOutcome: incidents.resolutionOutcome,
        resolvedAt: incidents.resolvedAt,
        downtimeStartedAt: incidents.downtimeStartedAt,
        downtimeRatePaise: incidents.downtimeRatePaise,
        updatedAt: incidents.updatedAt,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, parsedId.data),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .for("update")
      .limit(1);

    if (!lockedIncident) {
      throw new NotFoundError("Incident not found");
    }

    await assertActiveWorkspaceAndRequestingBusinessInTx(
      tx,
      ctx.workspaceId,
      ctx.businessId,
      "cancel incidents",
    );

    if (lockedIncident.status === "resolved") {
      throw new ReservationError(
        409,
        "INCIDENT_ALREADY_RESOLVED",
        "Resolved incidents cannot be cancelled.",
      );
    }

    const now = options.now ?? new Date();

    if (lockedIncident.status === "cancelled") {
      const downtime = buildAuthoritativeDowntimeSummary({
        status: "cancelled",
        resolutionOutcome: "cancelled",
        downtimeStartedAt: lockedIncident.downtimeStartedAt,
        resolvedAt: lockedIncident.resolvedAt,
        updatedAt: lockedIncident.updatedAt,
        downtimeRatePaise: lockedIncident.downtimeRatePaise,
        now,
      });

      return {
        incidentId: lockedIncident.id,
        incidentStatus: "cancelled" as const,
        resolutionOutcome: "cancelled" as const,
        resolvedAt: (
          lockedIncident.resolvedAt ?? lockedIncident.updatedAt
        ).toISOString(),
        alreadyClosed: true,
        downtimeMinutes: downtime.durationMinutes,
        estimatedDowntimeCostPaise: downtime.estimatedCostPaise,
      };
    }

    // Lock waves -> enquiries -> offers -> reservations -> guest_tokens
    await tx
      .select({ id: cascadeWaves.id })
      .from(cascadeWaves)
      .where(
        and(
          eq(cascadeWaves.workspaceId, ctx.workspaceId),
          eq(cascadeWaves.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(cascadeWaves.waveNumber))
      .for("update");

    const lockedEnquiries = await tx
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
        supplierBusinessId: offers.supplierBusinessId,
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

    const lockedReservations = await tx
      .select({
        id: reservations.id,
        offerId: reservations.offerId,
        status: reservations.status,
        notes: reservations.notes,
      })
      .from(reservations)
      .where(
        and(
          eq(reservations.workspaceId, ctx.workspaceId),
          eq(reservations.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(asc(reservations.id))
      .for("update");

    const postDispatchReservation = lockedReservations.find(
      (r) => r.status === "dispatched" || r.status === "received",
    );
    if (postDispatchReservation) {
      throw new ReservationError(
        409,
        "INCIDENT_CANNOT_CANCEL_AFTER_DISPATCH",
        "Cannot cancel an incident after component dispatch or physical receipt; close with an explicit resolution outcome instead.",
      );
    }

    const enquiryIds = lockedEnquiries.map((e) => e.id);
    const reservationIds = lockedReservations.map((r) => r.id);

    if (enquiryIds.length > 0 || reservationIds.length > 0) {
      const tokenFilter =
        enquiryIds.length > 0 && reservationIds.length > 0
          ? or(
              inArray(guestTokens.enquiryId, enquiryIds),
              inArray(guestTokens.reservationId, reservationIds),
            )
          : enquiryIds.length > 0
            ? inArray(guestTokens.enquiryId, enquiryIds)
            : inArray(guestTokens.reservationId, reservationIds);

      await tx
        .select({ id: guestTokens.id })
        .from(guestTokens)
        .where(
          and(eq(guestTokens.workspaceId, ctx.workspaceId), tokenFilter),
        )
        .orderBy(asc(guestTokens.id))
        .for("update");
    }

    const offersById = new Map(lockedOffers.map((o) => [o.id, o]));

    const cleanup = await closeRemainingSourcingArtifactsInTx(tx, {
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorId: ctx.clerkUserId,
      waveCloseStatus: "cancelled",
      enquiryIds,
      reservationIds,
      offersById,
      lockedReservations,
      closeNotes: input.notes,
      now,
    });

    await tx
      .update(incidents)
      .set({
        status: "cancelled",
        resolutionOutcome: "cancelled",
        resolvedAt: now,
        resolutionNotes: input.notes,
        version: lockedIncident.version + 1,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, lockedIncident.id),
          eq(incidents.workspaceId, ctx.workspaceId),
        ),
      );

    const downtime = buildAuthoritativeDowntimeSummary({
      status: "cancelled",
      resolutionOutcome: "cancelled",
      downtimeStartedAt: lockedIncident.downtimeStartedAt,
      resolvedAt: now,
      updatedAt: now,
      downtimeRatePaise: lockedIncident.downtimeRatePaise,
      now,
    });

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "incident_cancelled",
      payload: {
        outcome: "cancelled",
        resolvedAt: now.toISOString(),
        downtimeMinutes: downtime.durationMinutes,
        closedWaveCount: cleanup.closedWaveCount,
        cancelledEnquiryCount: cleanup.cancelledEnquiryCount,
        revokedTokenCount: cleanup.revokedTokenCount,
        ...(cleanup.cancelledReservationId
          ? { cancelledReservationId: cleanup.cancelledReservationId }
          : {}),
        hasReason: true,
        ...(input.clientRequestId
          ? { clientRequestId: input.clientRequestId }
          : {}),
      },
      createdAt: now,
    });

    return {
      incidentId: lockedIncident.id,
      incidentStatus: "cancelled" as const,
      resolutionOutcome: "cancelled" as const,
      resolvedAt: now.toISOString(),
      alreadyClosed: false,
      downtimeMinutes: downtime.durationMinutes,
      estimatedDowntimeCostPaise: downtime.estimatedCostPaise,
    };
  });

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
    ...committed,
    syncFingerprint,
    workspacePatch: serializeIncidentWorkspacePatch(workspaceData),
  };
}
