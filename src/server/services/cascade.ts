import "server-only";
import { and, asc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type SparviaDatabase, type SparviaTransaction } from "@/db";
import { RoutingReasonsSchema, type RoutingReasons } from "@/db/jsonb";
import {
  businesses,
  cascadeCandidates,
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
  type CascadeEscalationReasonCode,
  type CascadeEvaluationBlockingReason,
  type CascadeProgressionState,
  type CascadeTimingMode,
  computeWave1Deadlines,
  computeWave2Deadlines,
  deriveCascadeSummary,
  DispatchWave1InputSchema,
  formatBlockingReasonMessage,
  formatEscalationReasonLabel,
  inferWaveTimingMode,
  isOfferSuitableFreshApproved,
} from "@/lib/cascade";
import { expireOverduePendingReservationsInTx } from "@/server/services/reservation-expiry";
import {
  AuthHttpError,
  ForbiddenError,
  NotFoundError,
} from "@/server/auth/errors";
import {
  assertPermission,
  canAccessDemoControls,
} from "@/server/auth/permissions";
import { TrustedOriginError } from "@/server/auth/request-origin";
import { requireAuthenticatedUserId } from "@/server/auth/session";
import {
  type AuthorisedWorkspaceContext,
  requireAuthorisedContext,
} from "@/server/auth/workspace";
import {
  ACTIVE_ENQUIRY_INCIDENT_STATUSES,
  GuestTokenError,
} from "@/server/services/guest-tokens";
import { discoverSuppliersForIncident } from "@/server/services/supplier-discovery";

const UuidSchema = z.string().uuid();

export type CascadeHttpStatus = 400 | 403 | 404 | 409 | 410 | 422;

export class CascadeError extends Error {
  readonly status: CascadeHttpStatus;
  readonly code: string;

  constructor(status: CascadeHttpStatus, code: string, message: string) {
    super(message);
    this.name = "CascadeError";
    this.status = status;
    this.code = code;
  }
}

export function toCascadeErrorResponse(
  error: unknown,
  headers: HeadersInit = { "Cache-Control": "no-store" },
): NextResponse {
  if (
    error instanceof CascadeError ||
    error instanceof GuestTokenError ||
    error instanceof AuthHttpError
  ) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status, headers },
    );
  }

  if (error instanceof TrustedOriginError) {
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

export interface PersistedDiscoveryCandidate {
  supplierBusinessId: string;
  supplierName: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
  rank: number;
  assignedWave: 1 | 2;
  score: number;
  routingReasons: RoutingReasons;
}

export interface DiscoverySnapshotResult {
  incidentId: string;
  incidentReference: string;
  incidentStatus: string;
  evaluatedAt: string;
  isRefresh: boolean;
  hasCoverageGap: boolean;
  candidateCount: number;
  wave1Count: number;
  wave2Count: number;
  candidates: PersistedDiscoveryCandidate[];
}

export interface PersistDiscoverySnapshotOptions {
  now?: Date;
}

/**
 * Evaluates deterministic supplier discovery under the incident lock and persists
 * an immutable-once-dispatched candidate snapshot in `cascade_candidates`.
 *
 * Pre-dispatch refreshes (while `incident.status === "open"` and zero waves exist)
 * cleanly replace the snapshot. Once Wave 1 starts, discovery snapshots cannot
 * be replaced or reordered.
 */
export async function persistIncidentDiscoverySnapshotInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  options: PersistDiscoverySnapshotOptions = {},
): Promise<DiscoverySnapshotResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  // Canonical lock order 1: incidents row
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        reference: incidents.reference,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        status: incidents.status,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, parsedIncidentId.data),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .for("update")
      .limit(1);

    if (!lockedIncident) {
      throw new NotFoundError("Incident not found");
    }

    const [existingWave] = await tx
      .select({ id: cascadeWaves.id, waveNumber: cascadeWaves.waveNumber })
      .from(cascadeWaves)
      .where(
        and(
          eq(cascadeWaves.workspaceId, ctx.workspaceId),
          eq(cascadeWaves.incidentId, lockedIncident.id),
        ),
      )
      .limit(1);

    if (existingWave) {
      throw new CascadeError(
        409,
        "SNAPSHOT_IMMUTABLE_AFTER_DISPATCH",
        "Candidate snapshot cannot be replaced once sourcing has started",
      );
    }

    if (lockedIncident.status !== "open") {
      throw new CascadeError(
        409,
        "INCIDENT_NOT_ELIGIBLE_FOR_DISCOVERY",
        "Only open pre-dispatch incidents can evaluate supplier discovery",
      );
    }

    const evaluatedAt = options.now ?? new Date();
    const discovery = await discoverSuppliersForIncident(
      ctx,
      lockedIncident.id,
      tx,
      { now: evaluatedAt },
    );

    const existingCandidates = await tx
      .select({ id: cascadeCandidates.id })
      .from(cascadeCandidates)
      .where(
        and(
          eq(cascadeCandidates.workspaceId, ctx.workspaceId),
          eq(cascadeCandidates.incidentId, lockedIncident.id),
        ),
      )
      .for("update");

    const isRefresh = existingCandidates.length > 0;
    if (isRefresh) {
      await tx
        .delete(cascadeCandidates)
        .where(
          and(
            eq(cascadeCandidates.workspaceId, ctx.workspaceId),
            eq(cascadeCandidates.incidentId, lockedIncident.id),
          ),
        );
    }

    if (discovery.candidates.length > 0) {
      await tx.insert(cascadeCandidates).values(
        discovery.candidates.map((candidate) => ({
          workspaceId: ctx.workspaceId,
          incidentId: lockedIncident.id,
          supplierBusinessId: candidate.supplierBusinessId,
          rank: candidate.rank,
          assignedWave: candidate.assignedWave,
          routingReasons: RoutingReasonsSchema.parse(candidate.routingReasons),
          score: candidate.score,
          createdAt: evaluatedAt,
        })),
      );
    }

    const candidates: PersistedDiscoveryCandidate[] = discovery.candidates.map(
      (candidate) => ({
        supplierBusinessId: candidate.supplierBusinessId,
        supplierName: candidate.supplierName,
        businessType: candidate.businessType,
        industrialArea: candidate.industrialArea,
        city: candidate.city,
        rank: candidate.rank,
        assignedWave: candidate.assignedWave,
        score: candidate.score,
        routingReasons: candidate.routingReasons,
      }),
    );

    const wave1Count =
      discovery.waves.find((w) => w.waveNumber === 1)?.candidateCount ?? 0;
    const wave2Count =
      discovery.waves.find((w) => w.waveNumber === 2)?.candidateCount ?? 0;

    return {
      incidentId: lockedIncident.id,
      incidentReference: lockedIncident.reference,
      incidentStatus: lockedIncident.status,
      evaluatedAt: evaluatedAt.toISOString(),
      isRefresh,
      hasCoverageGap: candidates.length === 0,
      candidateCount: candidates.length,
      wave1Count,
      wave2Count,
      candidates,
    };
}

export async function persistIncidentDiscoverySnapshot(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db?: SparviaDatabase,
  options: PersistDiscoverySnapshotOptions = {},
): Promise<DiscoverySnapshotResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  const database = db ?? getDb();
  return database.transaction((tx) =>
    persistIncidentDiscoverySnapshotInTx(tx, ctx, parsedIncidentId.data, options),
  );
}

export async function persistIncidentDiscoverySnapshotForAuthenticatedUser(
  incidentId: string,
  db?: SparviaDatabase,
  options: PersistDiscoverySnapshotOptions = {},
): Promise<DiscoverySnapshotResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, db);
  return persistIncidentDiscoverySnapshot(ctx, incidentId, db, options);
}

export interface Wave1InitiationEnquirySummary {
  enquiryId: string;
  supplierBusinessId: string;
  supplierName: string;
  status: string;
  preparedAt: string;
  expiresAt: string;
}

export interface InitiateWave1Result {
  alreadyInitiated: boolean;
  incidentId: string;
  incidentReference: string;
  incidentStatus: string;
  waveId: string;
  waveNumber: 1;
  waveStatus: string;
  timingMode: CascadeTimingMode;
  startedAt: string;
  responseDeadline: string;
  enquiryExpiresAt: string;
  enquiries: Wave1InitiationEnquirySummary[];
}

export interface InitiateWave1Options {
  timingMode?: unknown;
  now?: Date;
  env?: Record<string, string | undefined>;
}

/**
 * Initiates Wave 1 outreach strictly from a verified persisted candidate
 * snapshot under the `incidents` row lock.
 *
 * - Never auto-creates Wave 2 records or pre-issues plaintext guest tokens.
 * - Rejects stale/inactive Wave 1 candidates with `409 STALE_DISCOVERY_SNAPSHOT`.
 * - Handles duplicate/concurrent retries idempotently without duplicating rows,
 *   duplicating events, or resetting deadlines.
 */
export async function initiateWaveOneInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  options: InitiateWave1Options = {},
): Promise<InitiateWave1Result> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  const parsedInput = DispatchWave1InputSchema.safeParse({
    timingMode: options.timingMode ?? "standard",
  });
  if (!parsedInput.success) {
    throw new CascadeError(
      400,
      "INVALID_DISPATCH_INPUT",
      "Invalid Wave 1 dispatch configuration",
    );
  }

  const requestedTimingMode = parsedInput.data.timingMode;

  // Canonical lock order 1: incidents row
    const [lockedIncident] = await tx
      .select({
        id: incidents.id,
        reference: incidents.reference,
        workspaceId: incidents.workspaceId,
        requestingBusinessId: incidents.requestingBusinessId,
        urgency: incidents.urgency,
        status: incidents.status,
        version: incidents.version,
      })
      .from(incidents)
      .where(
        and(
          eq(incidents.id, parsedIncidentId.data),
          eq(incidents.workspaceId, ctx.workspaceId),
          eq(incidents.requestingBusinessId, ctx.businessId),
        ),
      )
      .for("update")
      .limit(1);

    if (!lockedIncident) {
      throw new NotFoundError("Incident not found");
    }

    const [workspaceRow] = await tx
      .select({
        id: workspaces.id,
        mode: workspaces.mode,
        ownerClerkId: workspaces.ownerClerkId,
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
          eq(businesses.active, true),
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
        "Active workspace and requesting business required to initiate Wave 1",
        "INACTIVE_WORKSPACE_OR_BUSINESS",
      );
    }

    if (requestedTimingMode === "accelerated_demo") {
      const demoAllowed = canAccessDemoControls(
        ctx.clerkUserId,
        {
          workspaceMode: workspaceRow.mode,
          workspaceOwnerClerkId: workspaceRow.ownerClerkId,
        },
        {},
        options.env ?? process.env,
      );
      if (!demoAllowed) {
        throw new ForbiddenError(
          "Accelerated demonstration timing requires authorised demo mode access",
          "ACCELERATED_DEMO_TIMING_FORBIDDEN",
        );
      }
    }

    const [existingWave1] = await tx
      .select({
        id: cascadeWaves.id,
        waveNumber: cascadeWaves.waveNumber,
        status: cascadeWaves.status,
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
      .for("update")
      .limit(1);

    if (existingWave1) {
      if (lockedIncident.status !== "sourcing") {
        throw new CascadeError(
          409,
          "INCIDENT_NOT_ELIGIBLE_FOR_DISPATCH",
          "Incident sourcing has progressed beyond initial Wave 1 dispatch",
        );
      }

      const existingEnquiries = await tx
        .select({
          enquiryId: enquiries.id,
          supplierBusinessId: enquiries.supplierBusinessId,
          supplierName: businesses.name,
          status: enquiries.status,
          preparedAt: enquiries.preparedAt,
          expiresAt: enquiries.expiresAt,
        })
        .from(enquiries)
        .innerJoin(
          businesses,
          and(
            eq(enquiries.workspaceId, businesses.workspaceId),
            eq(enquiries.supplierBusinessId, businesses.id),
          ),
        )
        .where(
          and(
            eq(enquiries.workspaceId, ctx.workspaceId),
            eq(enquiries.incidentId, lockedIncident.id),
            eq(enquiries.waveId, existingWave1.id),
          ),
        )
        .orderBy(asc(enquiries.id));

      const [waveStartedEvent] = await tx
        .select({ payload: incidentEvents.payload })
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.workspaceId, ctx.workspaceId),
            eq(incidentEvents.incidentId, lockedIncident.id),
            eq(incidentEvents.eventType, "wave_started"),
          ),
        )
        .limit(1);

      const persistedTimingMode = inferWaveTimingMode({
        startedAt: existingWave1.startedAt,
        responseDeadline: existingWave1.responseDeadline,
        explicitTimingMode: waveStartedEvent?.payload?.timingMode,
      });

      const earliestExpiry =
        existingEnquiries[0]?.expiresAt ?? existingWave1.responseDeadline;

      return {
        alreadyInitiated: true,
        incidentId: lockedIncident.id,
        incidentReference: lockedIncident.reference,
        incidentStatus: lockedIncident.status,
        waveId: existingWave1.id,
        waveNumber: 1,
        waveStatus: existingWave1.status,
        timingMode: persistedTimingMode,
        startedAt: existingWave1.startedAt.toISOString(),
        responseDeadline: existingWave1.responseDeadline.toISOString(),
        enquiryExpiresAt: earliestExpiry.toISOString(),
        enquiries: existingEnquiries.map((row) => ({
          enquiryId: row.enquiryId,
          supplierBusinessId: row.supplierBusinessId,
          supplierName: row.supplierName,
          status: row.status,
          preparedAt: row.preparedAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
        })),
      };
    }

    if (lockedIncident.status !== "open") {
      throw new CascadeError(
        409,
        "INCIDENT_NOT_ELIGIBLE_FOR_DISPATCH",
        "Only open incidents can initiate Wave 1 sourcing",
      );
    }

    const persistedCandidates = await tx
      .select({
        id: cascadeCandidates.id,
        supplierBusinessId: cascadeCandidates.supplierBusinessId,
        rank: cascadeCandidates.rank,
        assignedWave: cascadeCandidates.assignedWave,
        score: cascadeCandidates.score,
      })
      .from(cascadeCandidates)
      .where(
        and(
          eq(cascadeCandidates.workspaceId, ctx.workspaceId),
          eq(cascadeCandidates.incidentId, lockedIncident.id),
        ),
      )
      .orderBy(
        asc(cascadeCandidates.rank),
        asc(cascadeCandidates.supplierBusinessId),
      )
      .for("update");

    if (persistedCandidates.length === 0) {
      throw new CascadeError(
        409,
        "DISCOVERY_SNAPSHOT_REQUIRED",
        "Evaluate supplier discovery before initiating Wave 1 outreach",
      );
    }

    const wave1Candidates = persistedCandidates.filter(
      (c) => c.assignedWave === 1,
    );
    const wave2Candidates = persistedCandidates.filter(
      (c) => c.assignedWave === 2,
    );

    if (wave1Candidates.length === 0) {
      throw new CascadeError(
        409,
        "NO_ELIGIBLE_WAVE1_CANDIDATES",
        "No Wave 1 suppliers are present in the candidate snapshot",
      );
    }

    const wave1SupplierIds = wave1Candidates.map((c) => c.supplierBusinessId);
    const activeSupplierRows = await tx
      .select({
        id: businesses.id,
        name: businesses.name,
        active: businesses.active,
      })
      .from(businesses)
      .where(
        and(
          eq(businesses.workspaceId, ctx.workspaceId),
          inArray(businesses.id, wave1SupplierIds),
          ne(businesses.id, lockedIncident.requestingBusinessId),
        ),
      );

    const activeSupplierById = new Map<string, string>();
    for (const row of activeSupplierRows) {
      if (row.active) {
        activeSupplierById.set(row.id, row.name);
      }
    }

    const startedAt = options.now ?? new Date();
    const freshDiscovery = await discoverSuppliersForIncident(
      ctx,
      lockedIncident.id,
      tx,
      { now: startedAt },
    );
    const freshEligibleIds = new Set(
      freshDiscovery.candidates.map(
        (candidate) => candidate.supplierBusinessId,
      ),
    );

    for (const candidate of wave1Candidates) {
      if (
        !activeSupplierById.has(candidate.supplierBusinessId) ||
        !freshEligibleIds.has(candidate.supplierBusinessId)
      ) {
        throw new CascadeError(
          409,
          "STALE_DISCOVERY_SNAPSHOT",
          "One or more Wave 1 suppliers are no longer active or eligible. Refresh supplier discovery before initiating Wave 1.",
        );
      }
    }

    const deadlines = computeWave1Deadlines({
      urgency: lockedIncident.urgency,
      timingMode: requestedTimingMode,
      startedAt,
    });

    const [insertedWave] = await tx
      .insert(cascadeWaves)
      .values({
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        waveNumber: 1,
        status: "active",
        startedAt,
        responseDeadline: deadlines.responseDeadline,
      })
      .returning({
        id: cascadeWaves.id,
        status: cascadeWaves.status,
        startedAt: cascadeWaves.startedAt,
        responseDeadline: cascadeWaves.responseDeadline,
      });

    const insertedEnquiries = await tx
      .insert(enquiries)
      .values(
        wave1Candidates.map((candidate) => ({
          workspaceId: ctx.workspaceId,
          incidentId: lockedIncident.id,
          waveId: insertedWave.id,
          supplierBusinessId: candidate.supplierBusinessId,
          status: "prepared" as const,
          preparedAt: startedAt,
          sharedAt: null,
          openedAt: null,
          respondedAt: null,
          expiresAt: deadlines.enquiryExpiresAt,
        })),
      )
      .returning({
        id: enquiries.id,
        supplierBusinessId: enquiries.supplierBusinessId,
        status: enquiries.status,
        preparedAt: enquiries.preparedAt,
        expiresAt: enquiries.expiresAt,
      });

    await tx
      .update(incidents)
      .set({
        status: "sourcing",
        version: sql`${incidents.version} + 1`,
        updatedAt: startedAt,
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
      eventType: "cascade_started",
      payload: {
        waveNumber: 1,
        timingMode: requestedTimingMode,
        candidateCount: persistedCandidates.length,
        wave1Count: wave1Candidates.length,
        wave2Count: wave2Candidates.length,
      },
      createdAt: startedAt,
    });

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "wave_started",
      payload: {
        waveId: insertedWave.id,
        waveNumber: 1,
        timingMode: requestedTimingMode,
        responseDeadline: deadlines.responseDeadline.toISOString(),
        enquiryExpiresAt: deadlines.enquiryExpiresAt.toISOString(),
        enquiryCount: insertedEnquiries.length,
      },
      createdAt: startedAt,
    });

    const enquirySummaries: Wave1InitiationEnquirySummary[] = [];
    for (const insertedEnquiry of insertedEnquiries) {
      await tx.insert(incidentEvents).values({
        workspaceId: ctx.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "operator",
        actorId: ctx.clerkUserId,
        eventType: "enquiry_prepared",
        payload: {
          enquiryId: insertedEnquiry.id,
          waveId: insertedWave.id,
          waveNumber: 1,
          supplierBusinessId: insertedEnquiry.supplierBusinessId,
          expiresAt: insertedEnquiry.expiresAt.toISOString(),
        },
        createdAt: startedAt,
      });

      enquirySummaries.push({
        enquiryId: insertedEnquiry.id,
        supplierBusinessId: insertedEnquiry.supplierBusinessId,
        supplierName:
          activeSupplierById.get(insertedEnquiry.supplierBusinessId) ??
          "Supplier",
        status: insertedEnquiry.status,
        preparedAt: insertedEnquiry.preparedAt.toISOString(),
        expiresAt: insertedEnquiry.expiresAt.toISOString(),
      });
    }

    return {
      alreadyInitiated: false,
      incidentId: lockedIncident.id,
      incidentReference: lockedIncident.reference,
      incidentStatus: "sourcing",
      waveId: insertedWave.id,
      waveNumber: 1,
      waveStatus: insertedWave.status,
      timingMode: requestedTimingMode,
      startedAt: insertedWave.startedAt.toISOString(),
      responseDeadline: insertedWave.responseDeadline.toISOString(),
      enquiryExpiresAt: deadlines.enquiryExpiresAt.toISOString(),
      enquiries: enquirySummaries,
    };
}

export async function initiateWaveOne(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db?: SparviaDatabase,
  options: InitiateWave1Options = {},
): Promise<InitiateWave1Result> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  const database = db ?? getDb();
  return database.transaction((tx) =>
    initiateWaveOneInTx(tx, ctx, parsedIncidentId.data, options),
  );
}

export async function initiateWaveOneForAuthenticatedUser(
  incidentId: string,
  db?: SparviaDatabase,
  options: InitiateWave1Options = {},
): Promise<InitiateWave1Result> {
  const clerkUserId = await requireAuthenticatedUserId();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, db);
  return initiateWaveOne(ctx, incidentId, db, options);
}

export interface AcknowledgeEnquirySharedResult {
  alreadyShared: boolean;
  enquiryId: string;
  incidentId: string;
  supplierBusinessId: string;
  status: "awaiting_response";
  sharedAt: string;
  expiresAt: string;
}

export interface AcknowledgeEnquirySharedOptions {
  now?: Date;
}

/**
 * Records the operator's explicit manual sharing acknowledgement for a prepared
 * enquiry under canonical `incidents -> enquiries -> guest_tokens` locking.
 *
 * Requires an active unexpired `enquiry_response` guest token and transitions
 * `prepared -> awaiting_response` with `sharedAt = now`. Repeated calls on an
 * already shared active enquiry return idempotently without duplicate events.
 */
export async function acknowledgeEnquiryShared(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  db?: SparviaDatabase,
  options: AcknowledgeEnquirySharedOptions = {},
): Promise<AcknowledgeEnquirySharedResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedEnquiryId = UuidSchema.safeParse(enquiryId);
  if (!parsedEnquiryId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const database = db ?? getDb();

  return database.transaction(async (tx) => {
    const [scopeMeta] = await tx
      .select({
        enquiryId: enquiries.id,
        incidentId: incidents.id,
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
        waveId: enquiries.waveId,
        supplierBusinessId: enquiries.supplierBusinessId,
        status: enquiries.status,
        preparedAt: enquiries.preparedAt,
        sharedAt: enquiries.sharedAt,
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
        "Active workspace and requesting business required to share enquiries",
        "INACTIVE_WORKSPACE_OR_BUSINESS",
      );
    }

    if (!supplierBiz || !supplierBiz.active) {
      throw new CascadeError(
        409,
        "INACTIVE_SUPPLIER_BUSINESS",
        "Inactive supplier business cannot be marked shared",
      );
    }

    if (
      !(ACTIVE_ENQUIRY_INCIDENT_STATUSES as readonly string[]).includes(
        lockedIncident.status,
      )
    ) {
      throw new CascadeError(
        409,
        "INCIDENT_NOT_ACTIVE_FOR_ENQUIRY",
        "Incident is not active for supplier enquiry sharing",
      );
    }

    if (
      lockedEnquiry.status === "responded" ||
      lockedEnquiry.respondedAt !== null
    ) {
      throw new CascadeError(
        409,
        "ENQUIRY_ALREADY_RESPONDED",
        "Supplier has already responded to this enquiry",
      );
    }

    if (lockedEnquiry.status === "cancelled") {
      throw new CascadeError(
        409,
        "ENQUIRY_CANCELLED",
        "Cancelled enquiry cannot be marked shared",
      );
    }

    const now = options.now ?? new Date();

    if (
      lockedEnquiry.status === "expired" ||
      lockedEnquiry.expiresAt.getTime() <= now.getTime()
    ) {
      throw new CascadeError(
        410,
        "ENQUIRY_EXPIRED",
        "Expired enquiry cannot be marked shared",
      );
    }

    if (now.getTime() < lockedEnquiry.preparedAt.getTime()) {
      throw new CascadeError(
        409,
        "INVALID_SHARE_TIMESTAMP",
        "Sharing timestamp cannot precede enquiry preparation",
      );
    }

    if (
      lockedEnquiry.status === "awaiting_response" &&
      lockedEnquiry.sharedAt !== null
    ) {
      return {
        alreadyShared: true,
        enquiryId: lockedEnquiry.id,
        incidentId: lockedIncident.id,
        supplierBusinessId: lockedEnquiry.supplierBusinessId,
        status: "awaiting_response",
        sharedAt: lockedEnquiry.sharedAt.toISOString(),
        expiresAt: lockedEnquiry.expiresAt.toISOString(),
      };
    }

    if (lockedEnquiry.status !== "prepared") {
      throw new CascadeError(
        409,
        "ENQUIRY_NOT_SHAREABLE",
        "Enquiry cannot be marked shared in its current state",
      );
    }

    // Canonical lock order 3: require an active issued enquiry_response token
    const [activeToken] = await tx
      .select({ id: guestTokens.id })
      .from(guestTokens)
      .where(
        and(
          eq(guestTokens.workspaceId, ctx.workspaceId),
          eq(guestTokens.enquiryId, lockedEnquiry.id),
          eq(guestTokens.purpose, "enquiry_response"),
          isNull(guestTokens.revokedAt),
          isNull(guestTokens.usedAt),
          gt(guestTokens.expiresAt, now),
        ),
      )
      .for("update")
      .limit(1);

    if (!activeToken) {
      throw new CascadeError(
        409,
        "GUEST_LINK_REQUIRED_BEFORE_SHARE",
        "Generate a supplier guest link before marking this enquiry as shared",
      );
    }

    const [updated] = await tx
      .update(enquiries)
      .set({
        status: "awaiting_response",
        sharedAt: now,
      })
      .where(
        and(
          eq(enquiries.id, lockedEnquiry.id),
          eq(enquiries.workspaceId, ctx.workspaceId),
          eq(enquiries.status, "prepared"),
          isNull(enquiries.sharedAt),
        ),
      )
      .returning({
        sharedAt: enquiries.sharedAt,
        expiresAt: enquiries.expiresAt,
      });

    if (!updated || !updated.sharedAt) {
      throw new CascadeError(
        409,
        "ENQUIRY_STATE_CONFLICT",
        "Enquiry state changed concurrently during sharing acknowledgement",
      );
    }

    await tx.insert(incidentEvents).values({
      workspaceId: ctx.workspaceId,
      incidentId: lockedIncident.id,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      eventType: "enquiry_shared",
      payload: {
        enquiryId: lockedEnquiry.id,
        waveId: lockedEnquiry.waveId,
        supplierBusinessId: lockedEnquiry.supplierBusinessId,
        sharedAt: updated.sharedAt.toISOString(),
      },
      createdAt: now,
    });

    return {
      alreadyShared: false,
      enquiryId: lockedEnquiry.id,
      incidentId: lockedIncident.id,
      supplierBusinessId: lockedEnquiry.supplierBusinessId,
      status: "awaiting_response",
      sharedAt: updated.sharedAt.toISOString(),
      expiresAt: updated.expiresAt.toISOString(),
    };
  });
}

export async function acknowledgeEnquirySharedForAuthenticatedUser(
  enquiryId: string,
  db?: SparviaDatabase,
  options: AcknowledgeEnquirySharedOptions = {},
): Promise<AcknowledgeEnquirySharedResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, db);
  return acknowledgeEnquiryShared(ctx, enquiryId, db, options);
}

export type CascadeEvaluationMode = "auto" | "manual_expand";

export interface EvaluateIncidentCascadeOptions {
  mode?: CascadeEvaluationMode;
  now?: Date;
  beforeCommitHook?: () => Promise<void> | void;
}

export interface EvaluateIncidentCascadeResult {
  evaluatedAt: string;
  incidentId: string;
  incidentReference: string;
  incidentStatus: string;
  incidentVersion: number;
  progressionState: CascadeProgressionState;
  escalatedToWave2: boolean;
  escalationReason: CascadeEscalationReasonCode | null;
  escalationReasonLabel: string | null;
  wave2Id: string | null;
  wave2ResponseDeadline: string | null;
  wave2EnquiryCount: number;
  expiredEnquiriesCount: number;
  expiredWavesCount: number;
  completedWavesCount: number;
  blockedReason: CascadeEvaluationBlockingReason | null;
  message: string;
  changed: boolean;
  shouldPoll: boolean;
}

interface InternalEvaluationScope {
  workspaceId: string;
  incidentId: string;
  requestingBusinessId: string | null;
  actorType: "operator" | "system";
  actorId: string;
  mode: CascadeEvaluationMode;
}

async function evaluateIncidentCascadeCoreInTx(
  tx: SparviaTransaction,
  scope: InternalEvaluationScope,
  options: EvaluateIncidentCascadeOptions = {},
): Promise<EvaluateIncidentCascadeResult> {
  // Canonical lock order 1: incidents row
  const incidentConditions = [
    eq(incidents.id, scope.incidentId),
    eq(incidents.workspaceId, scope.workspaceId),
  ];
  if (scope.requestingBusinessId) {
    incidentConditions.push(
      eq(incidents.requestingBusinessId, scope.requestingBusinessId),
    );
  }

  const [lockedIncident] = await tx
    .select({
      id: incidents.id,
      workspaceId: incidents.workspaceId,
      requestingBusinessId: incidents.requestingBusinessId,
      reference: incidents.reference,
      status: incidents.status,
      quantity: incidents.quantity,
      acceptAlternatives: incidents.acceptAlternatives,
      requiredBy: incidents.requiredBy,
      version: incidents.version,
    })
    .from(incidents)
    .where(and(...incidentConditions))
    .for("update")
    .limit(1);

  if (!lockedIncident) {
    throw new NotFoundError("Incident not found");
  }

  const [workspaceRow] = await tx
    .select({
      id: workspaces.id,
      archivedAt: workspaces.archivedAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, lockedIncident.workspaceId))
    .limit(1);

  const [requestingBiz] = await tx
    .select({
      id: businesses.id,
      active: businesses.active,
    })
    .from(businesses)
    .where(
      and(
        eq(businesses.workspaceId, lockedIncident.workspaceId),
        eq(businesses.id, lockedIncident.requestingBusinessId),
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
      "Active workspace and requesting business required to evaluate cascade escalation",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  // Canonical lock order 1b/2: cascade_waves -> enquiries
  const lockedWaves = await tx
    .select({
      id: cascadeWaves.id,
      waveNumber: cascadeWaves.waveNumber,
      status: cascadeWaves.status,
      startedAt: cascadeWaves.startedAt,
      responseDeadline: cascadeWaves.responseDeadline,
      completedAt: cascadeWaves.completedAt,
      escalationReason: cascadeWaves.escalationReason,
    })
    .from(cascadeWaves)
    .where(
      and(
        eq(cascadeWaves.workspaceId, lockedIncident.workspaceId),
        eq(cascadeWaves.incidentId, lockedIncident.id),
      ),
    )
    .orderBy(asc(cascadeWaves.waveNumber))
    .for("update");

  const lockedEnquiries = await tx
    .select({
      id: enquiries.id,
      waveId: enquiries.waveId,
      supplierBusinessId: enquiries.supplierBusinessId,
      status: enquiries.status,
      preparedAt: enquiries.preparedAt,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
      responseKind: enquiries.responseKind,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.workspaceId, lockedIncident.workspaceId),
        eq(enquiries.incidentId, lockedIncident.id),
      ),
    )
    .orderBy(asc(enquiries.id))
    .for("update");

  // Authoritative server time captured strictly after locks are acquired
  const now = options.now ?? new Date();

  const isTerminalOrPostReservation =
    lockedIncident.status === "resolved" ||
    lockedIncident.status === "cancelled" ||
    lockedIncident.status === "reserved" ||
    lockedIncident.status === "fulfilment" ||
    lockedIncident.status === "received";

  const wave1Row = lockedWaves.find((w) => w.waveNumber === 1) ?? null;
  let wave2Row = lockedWaves.find((w) => w.waveNumber === 2) ?? null;

  if (isTerminalOrPostReservation || !wave1Row || lockedIncident.status === "open") {
    const blockedReason: CascadeEvaluationBlockingReason =
      !wave1Row || lockedIncident.status === "open"
        ? "wave1_not_started"
        : lockedIncident.status === "resolved" ||
            lockedIncident.status === "cancelled"
          ? "incident_not_active"
          : "active_reservation";

    const progressionState: CascadeProgressionState =
      lockedIncident.status === "resolved" ||
      lockedIncident.status === "cancelled"
        ? "closed"
        : blockedReason === "wave1_not_started"
          ? "not_started"
          : "blocked_reservation";

    return {
      evaluatedAt: now.toISOString(),
      incidentId: lockedIncident.id,
      incidentReference: lockedIncident.reference,
      incidentStatus: lockedIncident.status,
      incidentVersion: lockedIncident.version,
      progressionState,
      escalatedToWave2: false,
      escalationReason: null,
      escalationReasonLabel: null,
      wave2Id: wave2Row?.id ?? null,
      wave2ResponseDeadline: wave2Row?.responseDeadline.toISOString() ?? null,
      wave2EnquiryCount: 0,
      expiredEnquiriesCount: 0,
      expiredWavesCount: 0,
      completedWavesCount: 0,
      blockedReason,
      message: formatBlockingReasonMessage(blockedReason),
      changed: false,
      shouldPoll: false,
    };
  }

  const [wave1StartedEvent] = await tx
    .select({ payload: incidentEvents.payload })
    .from(incidentEvents)
    .where(
      and(
        eq(incidentEvents.workspaceId, lockedIncident.workspaceId),
        eq(incidentEvents.incidentId, lockedIncident.id),
        eq(incidentEvents.eventType, "wave_started"),
      ),
    )
    .orderBy(asc(incidentEvents.createdAt))
    .limit(1);

  const timingMode: CascadeTimingMode = inferWaveTimingMode({
    startedAt: wave1Row.startedAt,
    responseDeadline: wave1Row.responseDeadline,
    explicitTimingMode: wave1StartedEvent?.payload?.timingMode,
  });

  const wave2Deadlines = computeWave2Deadlines({
    wave1StartedAt: wave1Row.startedAt,
    timingMode,
    initiatedAt: now,
  });

  // Step 1: Persist expired unanswered enquiries (never touch responded enquiries)
  const newlyExpiredEnquiries = lockedEnquiries.filter(
    (e) =>
      (e.status === "prepared" || e.status === "awaiting_response") &&
      e.respondedAt === null &&
      e.expiresAt.getTime() <= now.getTime(),
  );

  let expiredEnquiriesCount = 0;
  if (newlyExpiredEnquiries.length > 0) {
    const expiredIds = newlyExpiredEnquiries.map((e) => e.id);

    // Canonical lock order 3: guest_tokens
    const tokensToRevoke = await tx
      .select({
        id: guestTokens.id,
        enquiryId: guestTokens.enquiryId,
      })
      .from(guestTokens)
      .where(
        and(
          eq(guestTokens.workspaceId, lockedIncident.workspaceId),
          inArray(guestTokens.enquiryId, expiredIds),
          eq(guestTokens.purpose, "enquiry_response"),
          isNull(guestTokens.revokedAt),
          isNull(guestTokens.usedAt),
        ),
      )
      .orderBy(asc(guestTokens.id))
      .for("update");

    if (tokensToRevoke.length > 0) {
      const revokedTokenIds = tokensToRevoke.map((t) => t.id);
      await tx
        .update(guestTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(guestTokens.workspaceId, lockedIncident.workspaceId),
            inArray(guestTokens.id, revokedTokenIds),
            isNull(guestTokens.revokedAt),
            isNull(guestTokens.usedAt),
          ),
        );

      const revokedCountByEnquiry = new Map<string, number>();
      for (const tokenRow of tokensToRevoke) {
        if (tokenRow.enquiryId) {
          revokedCountByEnquiry.set(
            tokenRow.enquiryId,
            (revokedCountByEnquiry.get(tokenRow.enquiryId) ?? 0) + 1,
          );
        }
      }

      for (const [enquiryId, revokedCount] of revokedCountByEnquiry.entries()) {
        await tx.insert(incidentEvents).values({
          workspaceId: lockedIncident.workspaceId,
          incidentId: lockedIncident.id,
          actorType: "system",
          actorId: "system:cascade-evaluator",
          eventType: "guest_token_revoked",
          payload: {
            enquiryId,
            revokedCount,
            reason: "enquiry_expired",
          },
          createdAt: now,
        });
      }
    }

    await tx
      .update(enquiries)
      .set({ status: "expired" })
      .where(
        and(
          eq(enquiries.workspaceId, lockedIncident.workspaceId),
          eq(enquiries.incidentId, lockedIncident.id),
          inArray(enquiries.id, expiredIds),
          inArray(enquiries.status, ["prepared", "awaiting_response"]),
          isNull(enquiries.respondedAt),
        ),
      );

    for (const expiredEnq of newlyExpiredEnquiries) {
      expiredEnq.status = "expired";
      await tx.insert(incidentEvents).values({
        workspaceId: lockedIncident.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "system",
        actorId: "system:cascade-evaluator",
        eventType: "enquiry_expired",
        payload: {
          enquiryId: expiredEnq.id,
          waveId: expiredEnq.waveId,
          supplierBusinessId: expiredEnq.supplierBusinessId,
          expiresAt: expiredEnq.expiresAt.toISOString(),
        },
        createdAt: now,
      });
    }

    expiredEnquiriesCount = newlyExpiredEnquiries.length;
  }

  const enquiryStateList = lockedEnquiries.map((e) => ({ ...e }));

  // Step 2: Transition overdue / completed active waves cleanly
  let expiredWavesCount = 0;
  let completedWavesCount = 0;

  async function evaluateActiveWaveStatus(
    wave: typeof wave1Row,
  ): Promise<void> {
    if (!wave || wave.status !== "active") return;
    const waveEnqs = enquiryStateList.filter((e) => e.waveId === wave.id);
    const hasOpenEnquiries = waveEnqs.some(
      (e) => e.status === "prepared" || e.status === "awaiting_response",
    );
    const allResponded =
      waveEnqs.length > 0 && waveEnqs.every((e) => e.status === "responded");
    const deadlinePassed = wave.responseDeadline.getTime() <= now.getTime();

    if (!hasOpenEnquiries && allResponded) {
      await tx
        .update(cascadeWaves)
        .set({
          status: "complete",
          completedAt: now,
        })
        .where(
          and(
            eq(cascadeWaves.id, wave.id),
            eq(cascadeWaves.workspaceId, lockedIncident.workspaceId),
            eq(cascadeWaves.status, "active"),
          ),
        );
      wave.status = "complete";
      wave.completedAt = now;
      completedWavesCount += 1;
      return;
    }

    if (deadlinePassed || !hasOpenEnquiries) {
      await tx
        .update(cascadeWaves)
        .set({
          status: "expired",
          completedAt: now,
        })
        .where(
          and(
            eq(cascadeWaves.id, wave.id),
            eq(cascadeWaves.workspaceId, lockedIncident.workspaceId),
            eq(cascadeWaves.status, "active"),
          ),
        );
      wave.status = "expired";
      wave.completedAt = now;
      expiredWavesCount += 1;

      await tx.insert(incidentEvents).values({
        workspaceId: lockedIncident.workspaceId,
        incidentId: lockedIncident.id,
        actorType: "system",
        actorId: "system:cascade-evaluator",
        eventType: "wave_expired",
        payload: {
          waveId: wave.id,
          waveNumber: wave.waveNumber,
          responseDeadline: wave.responseDeadline.toISOString(),
          timingMode,
        },
        createdAt: now,
      });
    }
  }

  await evaluateActiveWaveStatus(wave1Row);
  await evaluateActiveWaveStatus(wave2Row);

  // Step 3: Load offers, expire overdue pending holds cleanly, and check active reservations
  const offerRows = await tx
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
        eq(offers.workspaceId, lockedIncident.workspaceId),
        eq(offers.incidentId, lockedIncident.id),
      ),
    )
    .orderBy(asc(offers.id))
    .for("update");

  const expiredReservations = await expireOverduePendingReservationsInTx(tx, {
    workspaceId: lockedIncident.workspaceId,
    incidentId: lockedIncident.id,
    now,
    actorId: scope.actorId,
    lockedOffers: offerRows,
  });

  const allReservationRows = await tx
    .select({
      id: reservations.id,
      offerId: reservations.offerId,
      status: reservations.status,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.workspaceId, lockedIncident.workspaceId),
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

  const reservationRows = allReservationRows.filter(
    (r) => r.status !== "declined",
  );
  const declinedOfferIds = new Set(
    allReservationRows
      .filter((r) => r.status === "declined")
      .map((r) => r.offerId),
  );

  const persistedWave2Candidates = await tx
    .select({
      supplierBusinessId: cascadeCandidates.supplierBusinessId,
      rank: cascadeCandidates.rank,
      assignedWave: cascadeCandidates.assignedWave,
      isActiveSupplier: businesses.active,
    })
    .from(cascadeCandidates)
    .innerJoin(
      businesses,
      and(
        eq(cascadeCandidates.workspaceId, businesses.workspaceId),
        eq(cascadeCandidates.supplierBusinessId, businesses.id),
      ),
    )
    .where(
      and(
        eq(cascadeCandidates.workspaceId, lockedIncident.workspaceId),
        eq(cascadeCandidates.incidentId, lockedIncident.id),
        eq(cascadeCandidates.assignedWave, 2),
      ),
    )
    .orderBy(
      asc(cascadeCandidates.rank),
      asc(cascadeCandidates.supplierBusinessId),
    );

  const hasActiveReservation = reservationRows.length > 0;

  const hasSuitableFreshApprovedOffer = offerRows.some((offer) =>
    isOfferSuitableFreshApproved({
      offer: {
        ...offer,
        hasDeclinedReservation: declinedOfferIds.has(offer.id),
      },
      incident: {
        quantity: lockedIncident.quantity,
        acceptAlternatives: lockedIncident.acceptAlternatives,
        requiredBy: lockedIncident.requiredBy,
      },
      now,
    }),
  );

  const hasAnyFreshNonRejectedOffer = offerRows.some(
    (offer) =>
      offer.reviewStatus !== "rejected" &&
      offer.withdrawnAt === null &&
      offer.validUntil.getTime() > now.getTime(),
  );

  const contactedSupplierIds = new Set(
    enquiryStateList.map((e) => e.supplierBusinessId),
  );
  const eligibleWave2Candidates = persistedWave2Candidates.filter(
    (c) =>
      c.isActiveSupplier &&
      c.supplierBusinessId !== lockedIncident.requestingBusinessId &&
      !contactedSupplierIds.has(c.supplierBusinessId),
  );

  let escalatedToWave2 = false;
  let escalationReason: CascadeEscalationReasonCode | null = null;
  let wave2EnquiryCount = 0;
  let blockedReason: CascadeEvaluationBlockingReason | null = null;
  let updatedIncidentStatus =
    !hasActiveReservation && lockedIncident.status === "reservation_pending"
      ? hasSuitableFreshApprovedOffer
        ? "review"
        : "sourcing"
      : lockedIncident.status;

  const wave1Enquiries = enquiryStateList.filter(
    (e) => e.waveId === wave1Row.id,
  );
  const allWave1Unavailable =
    wave1Enquiries.length > 0 &&
    wave1Enquiries.every(
      (e) => e.status === "responded" && e.responseKind === "unavailable",
    );
  const wave1DeadlineElapsed =
    wave1Row.responseDeadline.getTime() <= now.getTime();

  // Step 4: Evaluate Wave 2 initiation guards if Wave 2 does not yet exist
  if (wave2Row !== null) {
    blockedReason = "wave2_already_initiated";
  } else if (
    updatedIncidentStatus !== "sourcing" &&
    updatedIncidentStatus !== "review"
  ) {
    blockedReason =
      updatedIncidentStatus === "reservation_pending"
        ? "active_reservation"
        : "incident_not_active";
  } else if (hasActiveReservation) {
    blockedReason = "active_reservation";
  } else if (hasSuitableFreshApprovedOffer) {
    blockedReason = "suitable_approved_offer";
  } else {
    let triggerReason: CascadeEscalationReasonCode | null = null;
    if (scope.mode === "manual_expand") {
      triggerReason = "operator_manual_expansion";
    } else if (allWave1Unavailable) {
      triggerReason = "all_wave1_unavailable";
    } else if (wave1DeadlineElapsed) {
      triggerReason = "wave1_deadline_elapsed";
    }

    if (!triggerReason) {
      blockedReason = "waiting_for_wave1";
    } else if (wave2Deadlines.remainingWindowMs <= 0) {
      blockedReason = "sourcing_window_expired";
    } else if (eligibleWave2Candidates.length === 0) {
      blockedReason = "no_remaining_candidates";
    } else {
      const [insertedWave2] = await tx
        .insert(cascadeWaves)
        .values({
          workspaceId: lockedIncident.workspaceId,
          incidentId: lockedIncident.id,
          waveNumber: 2,
          status: "active",
          startedAt: now,
          responseDeadline: wave2Deadlines.responseDeadline,
          escalationReason: triggerReason,
        })
        .returning({
          id: cascadeWaves.id,
          waveNumber: cascadeWaves.waveNumber,
          status: cascadeWaves.status,
          startedAt: cascadeWaves.startedAt,
          responseDeadline: cascadeWaves.responseDeadline,
          completedAt: cascadeWaves.completedAt,
          escalationReason: cascadeWaves.escalationReason,
        });

      const insertedWave2Enquiries = await tx
        .insert(enquiries)
        .values(
          eligibleWave2Candidates.map((candidate) => ({
            workspaceId: lockedIncident.workspaceId,
            incidentId: lockedIncident.id,
            waveId: insertedWave2.id,
            supplierBusinessId: candidate.supplierBusinessId,
            status: "prepared" as const,
            preparedAt: now,
            sharedAt: null,
            openedAt: null,
            respondedAt: null,
            expiresAt: wave2Deadlines.enquiryExpiresAt,
          })),
        )
        .returning({
          id: enquiries.id,
          waveId: enquiries.waveId,
          supplierBusinessId: enquiries.supplierBusinessId,
          status: enquiries.status,
          preparedAt: enquiries.preparedAt,
          respondedAt: enquiries.respondedAt,
          expiresAt: enquiries.expiresAt,
          responseKind: enquiries.responseKind,
        });

      for (const insertedEnq of insertedWave2Enquiries) {
        enquiryStateList.push(insertedEnq);
      }

      const eventActorType =
        triggerReason === "operator_manual_expansion"
          ? scope.actorType
          : "system";
      const eventActorId =
        triggerReason === "operator_manual_expansion"
          ? scope.actorId
          : "system:cascade-evaluator";

      await tx.insert(incidentEvents).values({
        workspaceId: lockedIncident.workspaceId,
        incidentId: lockedIncident.id,
        actorType: eventActorType,
        actorId: eventActorId,
        eventType: "wave_escalated",
        payload: {
          fromWaveNumber: 1,
          toWaveNumber: 2,
          waveId: insertedWave2.id,
          waveNumber: 2,
          escalationReason: triggerReason,
          timingMode,
          candidateCount: insertedWave2Enquiries.length,
        },
        createdAt: now,
      });

      await tx.insert(incidentEvents).values({
        workspaceId: lockedIncident.workspaceId,
        incidentId: lockedIncident.id,
        actorType: eventActorType,
        actorId: eventActorId,
        eventType: "wave_started",
        payload: {
          waveId: insertedWave2.id,
          waveNumber: 2,
          timingMode,
          responseDeadline: wave2Deadlines.responseDeadline.toISOString(),
          enquiryExpiresAt: wave2Deadlines.enquiryExpiresAt.toISOString(),
          enquiryCount: insertedWave2Enquiries.length,
        },
        createdAt: now,
      });

      for (const insertedEnq of insertedWave2Enquiries) {
        await tx.insert(incidentEvents).values({
          workspaceId: lockedIncident.workspaceId,
          incidentId: lockedIncident.id,
          actorType: eventActorType,
          actorId: eventActorId,
          eventType: "enquiry_prepared",
          payload: {
            enquiryId: insertedEnq.id,
            waveId: insertedWave2.id,
            waveNumber: 2,
            supplierBusinessId: insertedEnq.supplierBusinessId,
            expiresAt: insertedEnq.expiresAt.toISOString(),
          },
          createdAt: now,
        });
      }

      wave2Row = insertedWave2;
      escalatedToWave2 = true;
      escalationReason = triggerReason;
      wave2EnquiryCount = insertedWave2Enquiries.length;
      updatedIncidentStatus = "sourcing";
    }
  }

  if (
    updatedIncidentStatus === "review" &&
    !hasSuitableFreshApprovedOffer
  ) {
    updatedIncidentStatus = "sourcing";
  }

  const anyMutated =
    escalatedToWave2 ||
    expiredEnquiriesCount > 0 ||
    expiredWavesCount > 0 ||
    completedWavesCount > 0 ||
    expiredReservations.expiredCount > 0 ||
    updatedIncidentStatus !== lockedIncident.status;

  let nextVersion = lockedIncident.version;
  if (anyMutated) {
    nextVersion = lockedIncident.version + 1;
    await tx
      .update(incidents)
      .set({
        status: updatedIncidentStatus,
        version: nextVersion,
        updatedAt: now,
      })
      .where(
        and(
          eq(incidents.id, lockedIncident.id),
          eq(incidents.workspaceId, lockedIncident.workspaceId),
        ),
      );
  }

  if (options.beforeCommitHook) {
    await options.beforeCommitHook();
  }

  const openEnquiriesCount = enquiryStateList.filter(
    (e) =>
      (e.status === "prepared" || e.status === "awaiting_response") &&
      e.expiresAt.getTime() > now.getTime(),
  ).length;

  const remainingWave2EligibleAfter = escalatedToWave2
    ? 0
    : eligibleWave2Candidates.length;

  const summary = deriveCascadeSummary({
    incidentStatus: updatedIncidentStatus,
    hasWave1: true,
    wave1Status: wave1Row.status,
    wave1ResponseDeadline: wave1Row.responseDeadline,
    hasWave2: wave2Row !== null,
    wave2Status: wave2Row?.status ?? null,
    openEnquiriesCount,
    eligibleWave2CandidatesCount: remainingWave2EligibleAfter,
    hasActiveReservation,
    hasSuitableFreshApprovedOffer,
    hasAnyFreshNonRejectedOffer,
    overallSourcingEndsAt: wave2Deadlines.overallSourcingEndsAt,
    now,
  });

  const escalationReasonLabel = formatEscalationReasonLabel(
    escalationReason ?? wave2Row?.escalationReason,
  );

  let message = "Sourcing evaluation completed with no state changes.";
  if (escalatedToWave2) {
    message = `Escalated to Wave 2 with ${wave2EnquiryCount} prepared supplier enquiry(ies).`;
  } else if (expiredEnquiriesCount > 0 || expiredWavesCount > 0) {
    message =
      blockedReason && blockedReason !== "waiting_for_wave1"
        ? `Updated expired sourcing states. ${formatBlockingReasonMessage(blockedReason)}`
        : "Updated expired sourcing states.";
  } else if (blockedReason) {
    message = formatBlockingReasonMessage(blockedReason);
  }

  return {
    evaluatedAt: now.toISOString(),
    incidentId: lockedIncident.id,
    incidentReference: lockedIncident.reference,
    incidentStatus: updatedIncidentStatus,
    incidentVersion: nextVersion,
    progressionState: summary.progressionState,
    escalatedToWave2,
    escalationReason,
    escalationReasonLabel,
    wave2Id: wave2Row?.id ?? null,
    wave2ResponseDeadline: wave2Row?.responseDeadline.toISOString() ?? null,
    wave2EnquiryCount,
    expiredEnquiriesCount,
    expiredWavesCount,
    completedWavesCount,
    blockedReason,
    message,
    changed: anyMutated,
    shouldPoll: summary.shouldPoll,
  };
}

/**
 * Operator-authorised transaction helper for Wave 2 escalation and expiry
 * evaluation (`POST /api/incidents/[id]/evaluate` and incident re-entry).
 */
export async function evaluateIncidentCascadeInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  options: EvaluateIncidentCascadeOptions = {},
): Promise<EvaluateIncidentCascadeResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  return evaluateIncidentCascadeCoreInTx(
    tx,
    {
      workspaceId: ctx.workspaceId,
      incidentId: parsedIncidentId.data,
      requestingBusinessId: ctx.businessId,
      actorType: "operator",
      actorId: ctx.clerkUserId,
      mode: options.mode ?? "auto",
    },
    options,
  );
}

/**
 * Operator-authorised Wave 2 escalation & overdue expiry evaluation service.
 */
export async function evaluateIncidentCascade(
  ctx: AuthorisedWorkspaceContext,
  incidentId: string,
  db?: SparviaDatabase,
  options: EvaluateIncidentCascadeOptions = {},
): Promise<EvaluateIncidentCascadeResult> {
  assertPermission(ctx.role, "enquiries:discover_dispatch");

  const parsedIncidentId = UuidSchema.safeParse(incidentId);
  if (!parsedIncidentId.success) {
    throw new NotFoundError("Incident not found");
  }

  const database = db ?? getDb();
  return database.transaction((tx) =>
    evaluateIncidentCascadeInTx(tx, ctx, parsedIncidentId.data, options),
  );
}

export async function evaluateIncidentCascadeForAuthenticatedUser(
  incidentId: string,
  db?: SparviaDatabase,
  options: EvaluateIncidentCascadeOptions = {},
): Promise<EvaluateIncidentCascadeResult> {
  const clerkUserId = await requireAuthenticatedUserId();
  const ctx = await requireAuthorisedContext(clerkUserId, {}, db);
  return evaluateIncidentCascade(ctx, incidentId, db, options);
}

/**
 * System-scoped escalation evaluation invoked cleanly after a committed guest
 * supplier response transaction via `PostResponseCascadeEvaluationBoundary`.
 */
export async function evaluateIncidentCascadeSystem(
  db: SparviaDatabase,
  params: {
    workspaceId: string;
    incidentId: string;
    actorId: string;
    now?: Date;
    beforeCommitHook?: () => Promise<void> | void;
  },
): Promise<EvaluateIncidentCascadeResult> {
  return db.transaction((tx) =>
    evaluateIncidentCascadeCoreInTx(
      tx,
      {
        workspaceId: params.workspaceId,
        incidentId: params.incidentId,
        requestingBusinessId: null,
        actorType: "system",
        actorId: params.actorId,
        mode: "auto",
      },
      {
        now: params.now,
        beforeCommitHook: params.beforeCommitHook,
      },
    ),
  );
}
