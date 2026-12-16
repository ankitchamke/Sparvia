import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  businessMemberships,
  cascadeCandidates,
  cascadeWaves,
  enquiries,
  guestTokens,
  incidentEvents,
  incidents,
  workspaces,
} from "@/db/schema";
import { type CascadeTimingMode, inferWaveTimingMode } from "@/lib/cascade";
import {
  buildPreconfiguredDemoIncidentPayload,
  type CurrentDemoRunSummary,
  type DemoControlsSnapshot,
  type DemoStartMode,
  resolveEffectiveEnquiryStatus,
  RestartDemoScenarioInputSchema,
  StartDemoScenarioInputSchema,
} from "@/lib/demo-controls";
import { ConflictError, ForbiddenError } from "@/server/auth/errors";
import { provisionInitialDemoWorkspaceInTx } from "@/server/auth/demo-provisioning";
import {
  canAccessDemoControls,
  canInitialiseDemoWorkspace,
} from "@/server/auth/permissions";
import {
  type AuthorisedWorkspaceContext,
  resolveAuthorisedMembership,
} from "@/server/auth/workspace";
import {
  initiateWaveOneInTx,
  persistIncidentDiscoverySnapshotInTx,
} from "@/server/services/cascade";
import { createEmergencyIncidentInTx } from "@/server/services/incidents";

export class DemoValidationError extends Error {
  readonly status = 400 as const;
  readonly code = "INVALID_DEMO_INPUT" as const;

  constructor(message: string) {
    super(message);
    this.name = "DemoValidationError";
  }
}

export interface DemoControlsOptions {
  now?: Date;
  env?: Record<string, string | undefined>;
}

/**
 * Loads persisted demonstration state for an allowlisted demo owner without
 * exposing guest tokens, token hashes, or modifying any records.
 */
export async function getDemoControlsSnapshot(
  clerkUserId: string,
  db: SparviaDatabase = getDb(),
  options: DemoControlsOptions = {},
): Promise<DemoControlsSnapshot> {
  const env = options.env ?? process.env;
  if (!canInitialiseDemoWorkspace(clerkUserId, env)) {
    throw new ForbiddenError(
      "Demo Controls require demonstration mode and an allowlisted demo account",
      "DEMO_CONTROLS_FORBIDDEN",
    );
  }

  const now = options.now ?? new Date();
  const membership = await resolveAuthorisedMembership(clerkUserId, {}, db);

  if (
    membership &&
    !canAccessDemoControls(clerkUserId, membership, {}, env)
  ) {
    throw new ForbiddenError(
      "Demo Controls cannot operate on standard or other-owner workspaces",
      "NON_DEMO_WORKSPACE_FORBIDDEN",
    );
  }

  const [archivedRow] = await db
    .select({
      count: sql<number>`count(*)::int`,
    })
    .from(workspaces)
    .where(
      and(
        eq(workspaces.ownerClerkId, clerkUserId),
        eq(workspaces.mode, "demo"),
        isNotNull(workspaces.archivedAt),
      ),
    );

  const archivedDemoWorkspacesCount = archivedRow?.count ?? 0;

  if (!membership) {
    return {
      workspaceActive: false,
      workspaceId: null,
      workspaceName: null,
      requestingBusinessName: null,
      archivedDemoWorkspacesCount,
      currentRun: null,
    };
  }

  const [latestIncident] = await db
    .select({
      id: incidents.id,
      reference: incidents.reference,
      componentName: incidents.componentName,
      status: incidents.status,
      createdAt: incidents.createdAt,
    })
    .from(incidents)
    .where(
      and(
        eq(incidents.workspaceId, membership.workspaceId),
        eq(incidents.requestingBusinessId, membership.businessId),
      ),
    )
    .orderBy(desc(incidents.createdAt), desc(incidents.id))
    .limit(1);

  if (!latestIncident) {
    return {
      workspaceActive: true,
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspaceName,
      requestingBusinessName: membership.businessName,
      archivedDemoWorkspacesCount,
      currentRun: null,
    };
  }

  const [candidateCountRow] = await db
    .select({
      count: sql<number>`count(*)::int`,
    })
    .from(cascadeCandidates)
    .where(
      and(
        eq(cascadeCandidates.workspaceId, membership.workspaceId),
        eq(cascadeCandidates.incidentId, latestIncident.id),
      ),
    );

  const candidateCount = candidateCountRow?.count ?? 0;

  const [wave1Row] = await db
    .select({
      id: cascadeWaves.id,
      status: cascadeWaves.status,
      startedAt: cascadeWaves.startedAt,
      responseDeadline: cascadeWaves.responseDeadline,
    })
    .from(cascadeWaves)
    .where(
      and(
        eq(cascadeWaves.workspaceId, membership.workspaceId),
        eq(cascadeWaves.incidentId, latestIncident.id),
        eq(cascadeWaves.waveNumber, 1),
      ),
    )
    .limit(1);

  let timingMode: CascadeTimingMode | null = null;
  if (wave1Row) {
    const [waveStartedEvent] = await db
      .select({ payload: incidentEvents.payload })
      .from(incidentEvents)
      .where(
        and(
          eq(incidentEvents.workspaceId, membership.workspaceId),
          eq(incidentEvents.incidentId, latestIncident.id),
          eq(incidentEvents.eventType, "wave_started"),
        ),
      )
      .orderBy(asc(incidentEvents.createdAt))
      .limit(1);

    timingMode = inferWaveTimingMode({
      startedAt: wave1Row.startedAt,
      responseDeadline: wave1Row.responseDeadline,
      explicitTimingMode: waveStartedEvent?.payload?.timingMode,
    });
  }

  const enquiryRows = await db
    .select({
      status: enquiries.status,
      expiresAt: enquiries.expiresAt,
    })
    .from(enquiries)
    .where(
      and(
        eq(enquiries.workspaceId, membership.workspaceId),
        eq(enquiries.incidentId, latestIncident.id),
      ),
    )
    .orderBy(asc(enquiries.expiresAt));

  let preparedCount = 0;
  let awaitingResponseCount = 0;
  let respondedCount = 0;
  let expiredCount = 0;

  for (const row of enquiryRows) {
    const eff = resolveEffectiveEnquiryStatus({
      status: row.status,
      expiresAt: row.expiresAt,
      now,
    });
    if (eff === "prepared") preparedCount += 1;
    else if (eff === "awaiting_response") awaitingResponseCount += 1;
    else if (eff === "responded") respondedCount += 1;
    else if (eff === "expired") expiredCount += 1;
  }

  const earliestExpiresAt =
    enquiryRows.length > 0 ? enquiryRows[0].expiresAt.toISOString() : null;
  const latestExpiresAt =
    enquiryRows.length > 0
      ? enquiryRows[enquiryRows.length - 1].expiresAt.toISOString()
      : null;

  const wave1WindowExpired = wave1Row
    ? wave1Row.responseDeadline.getTime() <= now.getTime()
    : false;

  const isTerminal =
    latestIncident.status === "resolved" ||
    latestIncident.status === "cancelled";

  const hasExpiredEnquiriesWithoutLiveOutreach =
    !isTerminal &&
    enquiryRows.length > 0 &&
    preparedCount === 0 &&
    awaitingResponseCount === 0 &&
    respondedCount === 0 &&
    expiredCount > 0;

  let sourcingStageLabel = "Open — awaiting discovery";
  if (isTerminal) {
    sourcingStageLabel =
      latestIncident.status === "resolved" ? "Resolved" : "Cancelled";
  } else if (latestIncident.status === "received") {
    sourcingStageLabel = "Component received — awaiting line restoration";
  } else if (latestIncident.status === "fulfilment") {
    sourcingStageLabel = "Fulfilment dispatch underway";
  } else if (latestIncident.status === "reserved") {
    sourcingStageLabel = "Reservation accepted — ready for fulfilment";
  } else if (latestIncident.status === "reservation_pending") {
    sourcingStageLabel = "Reservation hold awaiting supplier decision";
  } else if (hasExpiredEnquiriesWithoutLiveOutreach) {
    sourcingStageLabel = "Enquiries expired";
  } else if (respondedCount > 0 && awaitingResponseCount === 0 && preparedCount === 0) {
    sourcingStageLabel = "Supplier responses received";
  } else if (wave1Row) {
    sourcingStageLabel = wave1WindowExpired
      ? "Wave 1 deadline elapsed"
      : "Wave 1 sourcing active";
  } else if (candidateCount > 0) {
    sourcingStageLabel = "Candidates ranked — ready for Wave 1";
  }

  const currentRun: CurrentDemoRunSummary = {
    incidentId: latestIncident.id,
    reference: latestIncident.reference,
    componentName: latestIncident.componentName,
    incidentStatus: latestIncident.status,
    sourcingStageLabel,
    candidateCount,
    wave1StartedAt: wave1Row ? wave1Row.startedAt.toISOString() : null,
    wave1ResponseDeadline: wave1Row
      ? wave1Row.responseDeadline.toISOString()
      : null,
    wave1WindowExpired,
    timingMode,
    enquiries: {
      totalCount: enquiryRows.length,
      preparedCount,
      awaitingResponseCount,
      respondedCount,
      expiredCount,
      earliestExpiresAt,
      latestExpiresAt,
    },
    isExpired: hasExpiredEnquiriesWithoutLiveOutreach,
    canResume: !isTerminal && !hasExpiredEnquiriesWithoutLiveOutreach,
    createdAt: latestIncident.createdAt.toISOString(),
  };

  return {
    workspaceActive: true,
    workspaceId: membership.workspaceId,
    workspaceName: membership.workspaceName,
    requestingBusinessName: membership.businessName,
    archivedDemoWorkspacesCount,
    currentRun,
  };
}

export interface DemoScenarioActionResult {
  action: "started" | "existing" | "restarted";
  workspaceId: string;
  incidentId: string;
  incidentReference: string;
  startMode: DemoStartMode;
  timingMode: CascadeTimingMode;
  retiredWorkspaceCount: number;
  redirectUrl: string;
}

async function findExistingDemoIncidentBySubmissionIdInTx(
  tx: Parameters<Parameters<SparviaDatabase["transaction"]>[0]>[0],
  params: {
    clerkUserId: string;
    clientSubmissionId: string | undefined;
    startMode: DemoStartMode;
    timingMode: CascadeTimingMode;
  },
): Promise<DemoScenarioActionResult | null> {
  if (!params.clientSubmissionId) {
    return null;
  }

  const [existingIncident] = await tx
    .select({
      workspaceId: workspaces.id,
      incidentId: incidents.id,
      incidentReference: incidents.reference,
    })
    .from(incidentEvents)
    .innerJoin(
      incidents,
      and(
        eq(incidentEvents.workspaceId, incidents.workspaceId),
        eq(incidentEvents.incidentId, incidents.id),
      ),
    )
    .innerJoin(workspaces, eq(incidents.workspaceId, workspaces.id))
    .where(
      and(
        eq(workspaces.ownerClerkId, params.clerkUserId),
        eq(workspaces.mode, "demo"),
        isNull(workspaces.archivedAt),
        eq(incidentEvents.eventType, "incident_created"),
        sql`${incidentEvents.payload}->>'submissionId' = ${params.clientSubmissionId}`,
      ),
    )
    .limit(1);

  if (!existingIncident) {
    return null;
  }

  const redirectUrl =
    params.startMode === "ready_to_source"
      ? `/incidents/${existingIncident.incidentId}`
      : `/incidents/${existingIncident.incidentId}?created=1&demoTiming=${params.timingMode}`;

  return {
    action: "existing",
    workspaceId: existingIncident.workspaceId,
    incidentId: existingIncident.incidentId,
    incidentReference: existingIncident.incidentReference,
    startMode: params.startMode,
    timingMode: params.timingMode,
    retiredWorkspaceCount: 0,
    redirectUrl,
  };
}

async function assertNoActiveNonDemoMembershipInTx(
  tx: Parameters<Parameters<SparviaDatabase["transaction"]>[0]>[0],
  clerkUserId: string,
): Promise<void> {
  const activeMemberships = await tx
    .select({
      workspaceMode: workspaces.mode,
      workspaceOwnerClerkId: workspaces.ownerClerkId,
    })
    .from(businessMemberships)
    .innerJoin(
      workspaces,
      eq(businessMemberships.workspaceId, workspaces.id),
    )
    .innerJoin(
      businesses,
      and(
        eq(businessMemberships.workspaceId, businesses.workspaceId),
        eq(businessMemberships.businessId, businesses.id),
      ),
    )
    .where(
      and(
        eq(businessMemberships.clerkUserId, clerkUserId),
        isNull(workspaces.archivedAt),
        eq(businesses.active, true),
      ),
    );

  for (const row of activeMemberships) {
    if (
      row.workspaceMode !== "demo" ||
      row.workspaceOwnerClerkId !== clerkUserId
    ) {
      throw new ForbiddenError(
        "Demo scenario actions cannot operate on standard or other-owner workspaces",
        "NON_DEMO_WORKSPACE_FORBIDDEN",
      );
    }
  }
}

/**
 * Creates a preconfigured emergency VFD demonstration incident inside the
 * authenticated demo owner's active isolated workspace (provisioning the
 * Nagpur 5-business workspace first if needed), optionally discovering
 * suppliers and initiating Wave 1 in `ready_to_source` mode.
 */
export async function startDemoScenario(
  clerkUserId: string,
  rawInput: unknown = {},
  db: SparviaDatabase = getDb(),
  options: DemoControlsOptions = {},
): Promise<DemoScenarioActionResult> {
  const env = options.env ?? process.env;
  if (!canInitialiseDemoWorkspace(clerkUserId, env)) {
    throw new ForbiddenError(
      "Demo scenario creation is restricted to allowlisted demo accounts",
      "DEMO_START_FORBIDDEN",
    );
  }

  const parsed = StartDemoScenarioInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new DemoValidationError("Invalid demo start configuration.");
  }

  const { startMode, timingMode, clientSubmissionId } = parsed.data;
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('sparvia_demo_init'), hashtext(${clerkUserId}))`,
    );

    await assertNoActiveNonDemoMembershipInTx(tx, clerkUserId);

    const existingResult = await findExistingDemoIncidentBySubmissionIdInTx(
      tx,
      {
        clerkUserId,
        clientSubmissionId,
        startMode,
        timingMode,
      },
    );
    if (existingResult) {
      return existingResult;
    }

    const provisioned = await provisionInitialDemoWorkspaceInTx(
      tx,
      clerkUserId,
      env,
    );

    if (provisioned.business.name !== "Vidarbha Precision Engineering") {
      throw new ConflictError(
        "Active demo requesting business does not match Vidarbha Precision Engineering",
        "UNEXPECTED_DEMO_REQUESTER_BUSINESS",
      );
    }

    const ctx: AuthorisedWorkspaceContext = {
      clerkUserId,
      workspaceId: provisioned.workspace.id,
      workspaceName: provisioned.workspace.name,
      workspaceMode: provisioned.workspace.mode,
      workspaceOwnerClerkId: provisioned.workspace.ownerClerkId,
      businessId: provisioned.business.id,
      businessName: provisioned.business.name,
      businessType: provisioned.business.businessType,
      membershipId: provisioned.membership.id,
      role: provisioned.membership.role,
    };

    const incidentPayload = buildPreconfiguredDemoIncidentPayload({
      now,
      clientSubmissionId: clientSubmissionId ?? randomUUID(),
    });

    const incidentResult = await createEmergencyIncidentInTx(
      tx,
      ctx,
      incidentPayload,
      { now },
    );

    if (
      startMode === "ready_to_source" &&
      incidentResult.incident.status === "open"
    ) {
      await persistIncidentDiscoverySnapshotInTx(
        tx,
        ctx,
        incidentResult.incident.id,
        { now },
      );
      await initiateWaveOneInTx(tx, ctx, incidentResult.incident.id, {
        timingMode,
        now,
        env,
      });
    }

    const redirectUrl =
      startMode === "ready_to_source"
        ? `/incidents/${incidentResult.incident.id}`
        : `/incidents/${incidentResult.incident.id}?created=1&demoTiming=${timingMode}`;

    return {
      action: incidentResult.status === "existing" ? "existing" : "started",
      workspaceId: ctx.workspaceId,
      incidentId: incidentResult.incident.id,
      incidentReference: incidentResult.incident.reference,
      startMode,
      timingMode,
      retiredWorkspaceCount: 0,
      redirectUrl,
    };
  });
}

/**
 * Safely restarts an isolated demo run:
 * 1. Verifies DEMO_MODE + allowlist + zero non-demo active workspace conflict.
 * 2. Archives the retired demo workspace (`archived_at = now`) and revokes any
 *    outstanding unused guest credentials without deleting or truncating records.
 * 3. Provisions a fresh isolated 5-business Nagpur demo workspace.
 * 4. Creates a fresh preconfigured VFD incident (plus discovery & Wave 1 when
 *    `startMode === "ready_to_source"`).
 */
export async function restartDemoScenario(
  clerkUserId: string,
  rawInput: unknown = {},
  db: SparviaDatabase = getDb(),
  options: DemoControlsOptions = {},
): Promise<DemoScenarioActionResult> {
  const env = options.env ?? process.env;
  if (!canInitialiseDemoWorkspace(clerkUserId, env)) {
    throw new ForbiddenError(
      "Demo reset is restricted to allowlisted demo accounts",
      "DEMO_RESET_FORBIDDEN",
    );
  }

  const parsed = RestartDemoScenarioInputSchema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new DemoValidationError(
      parsed.error.issues[0]?.message ?? "Invalid demo reset configuration.",
    );
  }

  const { startMode, timingMode, clientSubmissionId } = parsed.data;
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('sparvia_demo_init'), hashtext(${clerkUserId}))`,
    );

    await assertNoActiveNonDemoMembershipInTx(tx, clerkUserId);

    const existingResult = await findExistingDemoIncidentBySubmissionIdInTx(
      tx,
      {
        clerkUserId,
        clientSubmissionId,
        startMode,
        timingMode,
      },
    );
    if (existingResult) {
      return existingResult;
    }

    const activeDemoWorkspaces = await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.ownerClerkId, clerkUserId),
          eq(workspaces.mode, "demo"),
          isNull(workspaces.archivedAt),
        ),
      )
      .for("update");

    const retiredIds = activeDemoWorkspaces.map((w) => w.id);

    if (retiredIds.length > 0) {
      await tx
        .update(guestTokens)
        .set({ revokedAt: now })
        .where(
          and(
            inArray(guestTokens.workspaceId, retiredIds),
            isNull(guestTokens.revokedAt),
            isNull(guestTokens.usedAt),
          ),
        );

      await tx
        .update(workspaces)
        .set({ archivedAt: now })
        .where(
          and(
            inArray(workspaces.id, retiredIds),
            isNull(workspaces.archivedAt),
          ),
        );
    }

    const provisioned = await provisionInitialDemoWorkspaceInTx(
      tx,
      clerkUserId,
      env,
    );

    const ctx: AuthorisedWorkspaceContext = {
      clerkUserId,
      workspaceId: provisioned.workspace.id,
      workspaceName: provisioned.workspace.name,
      workspaceMode: provisioned.workspace.mode,
      workspaceOwnerClerkId: provisioned.workspace.ownerClerkId,
      businessId: provisioned.business.id,
      businessName: provisioned.business.name,
      businessType: provisioned.business.businessType,
      membershipId: provisioned.membership.id,
      role: provisioned.membership.role,
    };

    const incidentPayload = buildPreconfiguredDemoIncidentPayload({
      now,
      clientSubmissionId: clientSubmissionId ?? randomUUID(),
    });

    const incidentResult = await createEmergencyIncidentInTx(
      tx,
      ctx,
      incidentPayload,
      { now },
    );

    if (startMode === "ready_to_source") {
      await persistIncidentDiscoverySnapshotInTx(
        tx,
        ctx,
        incidentResult.incident.id,
        { now },
      );
      await initiateWaveOneInTx(tx, ctx, incidentResult.incident.id, {
        timingMode,
        now,
        env,
      });
    }

    const redirectUrl =
      startMode === "ready_to_source"
        ? `/incidents/${incidentResult.incident.id}`
        : `/incidents/${incidentResult.incident.id}?created=1&demoTiming=${timingMode}`;

    return {
      action: "restarted",
      workspaceId: ctx.workspaceId,
      incidentId: incidentResult.incident.id,
      incidentReference: incidentResult.incident.reference,
      startMode,
      timingMode,
      retiredWorkspaceCount: retiredIds.length,
      redirectUrl,
    };
  });
}
