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
  workspaces,
} from "@/db/schema";
import {
  type CascadeTimingMode,
  computeWave1Deadlines,
  DispatchWave1InputSchema,
  inferWaveTimingMode,
} from "@/lib/cascade";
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
