import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, eq, inArray } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import * as schema from "@/db/schema";
import {
  businessCapabilities,
  businesses,
  businessMemberships,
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
import { assertSafeIntegrationDatabaseEnv } from "@/lib/env";
import { ForbiddenError } from "@/server/auth/errors";
import { resolveAuthorisedMembership } from "@/server/auth/workspace";
import {
  DemoValidationError,
  getDemoControlsSnapshot,
  restartDemoScenario,
  startDemoScenario,
} from "@/server/services/demo-controls";
import {
  getGuestEnquiryPublicView,
  submitGuestEnquiryResponse,
} from "@/server/services/guest-responses";
import { issueEnquiryGuestToken } from "@/server/services/guest-tokens";
import { getIncidentWorkspaceData } from "@/server/services/incident-queries";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

async function cleanupWorkspaceIds(db: TestDb, workspaceIds: string[]) {
  if (workspaceIds.length === 0) return;

  await db
    .delete(incidentEvents)
    .where(inArray(incidentEvents.workspaceId, workspaceIds));
  await db
    .delete(guestTokens)
    .where(inArray(guestTokens.workspaceId, workspaceIds));
  await db
    .delete(reservations)
    .where(inArray(reservations.workspaceId, workspaceIds));
  await db.delete(offers).where(inArray(offers.workspaceId, workspaceIds));
  await db
    .delete(enquiries)
    .where(inArray(enquiries.workspaceId, workspaceIds));
  await db
    .delete(cascadeWaves)
    .where(inArray(cascadeWaves.workspaceId, workspaceIds));
  await db
    .delete(cascadeCandidates)
    .where(inArray(cascadeCandidates.workspaceId, workspaceIds));
  await db
    .delete(incidents)
    .where(inArray(incidents.workspaceId, workspaceIds));
  await db
    .delete(businessMemberships)
    .where(inArray(businessMemberships.workspaceId, workspaceIds));

  const businessRows = await db
    .select({ id: businesses.id })
    .from(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  const businessIds = businessRows.map((row) => row.id);
  if (businessIds.length > 0) {
    await db
      .delete(businessCapabilities)
      .where(inArray(businessCapabilities.businessId, businessIds));
  }

  await db
    .delete(businesses)
    .where(inArray(businesses.workspaceId, workspaceIds));
  await db
    .delete(workspaces)
    .where(inArray(workspaces.id, workspaceIds));
}

async function cleanupOwnerDemoWorkspaces(db: TestDb, clerkUserId: string) {
  const rows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.ownerClerkId, clerkUserId));
  await cleanupWorkspaceIds(
    db,
    rows.map((r) => r.id),
  );
}

beforeAll(() => {
  assertSafeIntegrationDatabaseEnv();
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
});

afterAll(async () => {
  await pool.end();
});

describe("Demo Controls PostgreSQL integration", () => {
  it("Guided Demo provisions an isolated Nagpur workspace and creates the preconfigured VFD incident with idempotency", async () => {
    const db = drizzle(pool, { schema });
    const ownerId = `user_demo_guided_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
    };
    const t0 = new Date("2026-12-15T10:00:00.000Z");
    const submissionId = randomUUID();

    try {
      const initialSnapshot = await getDemoControlsSnapshot(ownerId, db, {
        now: t0,
        env,
      });
      expect(initialSnapshot.workspaceActive).toBe(false);
      expect(initialSnapshot.currentRun).toBeNull();

      const started = await startDemoScenario(
        ownerId,
        {
          startMode: "guided",
          timingMode: "accelerated_demo",
          clientSubmissionId: submissionId,
        },
        db,
        { now: t0, env },
      );

      expect(started.action).toBe("started");
      expect(started.redirectUrl).toBe(
        `/incidents/${started.incidentId}?created=1&demoTiming=accelerated_demo`,
      );

      const retry = await startDemoScenario(
        ownerId,
        {
          startMode: "guided",
          timingMode: "accelerated_demo",
          clientSubmissionId: submissionId,
        },
        db,
        { now: new Date(t0.getTime() + 5_000), env },
      );
      expect(retry.action).toBe("existing");
      expect(retry.incidentId).toBe(started.incidentId);
      expect(retry.workspaceId).toBe(started.workspaceId);

      const ctx = await resolveAuthorisedMembership(ownerId, {}, db);
      expect(ctx).not.toBeNull();
      expect(ctx!.workspaceId).toBe(started.workspaceId);
      expect(ctx!.businessName).toBe("Vidarbha Precision Engineering");

      const workspaceBusinesses = await db
        .select()
        .from(businesses)
        .where(eq(businesses.workspaceId, started.workspaceId));
      expect(workspaceBusinesses).toHaveLength(5);

      const workspaceDetail = await getIncidentWorkspaceData(
        ctx!,
        started.incidentId,
        db,
      );
      expect(workspaceDetail).not.toBeNull();
      expect(workspaceDetail!.incident.status).toBe("open");
      expect(workspaceDetail!.incident.componentName).toBe(
        "Variable Frequency Drive (VFD)",
      );
      expect(workspaceDetail!.incident.category).toBe("drives");
      expect(workspaceDetail!.incident.manufacturer).toBe("SP Industrial");
      expect(workspaceDetail!.incident.partNumber).toBe("SP-VFD-075");
      expect(workspaceDetail!.incident.machineName).toBe(
        "CNC Machining Centre",
      );
      expect(workspaceDetail!.incident.productionLine).toBe(
        "Line 02 — Precision Machining",
      );
      expect(workspaceDetail!.incident.quantity).toBe(1);
      expect(workspaceDetail!.incident.urgency).toBe("critical");
      expect(workspaceDetail!.incident.downtimeRatePaise).toBe(1_200_000);
      expect(workspaceDetail!.incident.technicalSpecs).toEqual({
        rated_power: "7.5 kW",
        voltage: "415 V",
        electrical_phase: "three-phase",
      });
      expect(workspaceDetail!.incident.acceptAlternatives).toBe(true);
      expect(workspaceDetail!.incident.collectionPreference).toBe("either");
      expect(
        workspaceDetail!.incident.downtimeStartedAt?.toISOString(),
      ).toBe("2026-12-15T09:50:00.000Z");
      expect(workspaceDetail!.incident.requiredBy.toISOString()).toBe(
        "2026-12-15T14:00:00.000Z",
      );
      expect(workspaceDetail!.sourcing.candidates).toHaveLength(0);
      expect(workspaceDetail!.sourcing.wave1Enquiries).toHaveLength(0);

      const [persistedIncident] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, started.incidentId));
      expect(persistedIncident?.normalisedPartNumber).toBe("SPVFD075");

      const resumeSnapshot = await getDemoControlsSnapshot(ownerId, db, {
        now: new Date(t0.getTime() + 10_000),
        env,
      });
      expect(resumeSnapshot.workspaceActive).toBe(true);
      expect(resumeSnapshot.currentRun?.incidentId).toBe(started.incidentId);
      expect(resumeSnapshot.currentRun?.canResume).toBe(true);
      expect(resumeSnapshot.currentRun?.isExpired).toBe(false);
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerId);
    }
  });

  it("Ready to Source creates genuine deterministic candidates and Wave 1 prepared enquiries with approved deadlines", async () => {
    const db = drizzle(pool, { schema });
    const ownerId = `user_demo_ready_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
    };
    const t0 = new Date("2026-12-15T11:00:00.000Z");

    try {
      const result = await startDemoScenario(
        ownerId,
        {
          startMode: "ready_to_source",
          timingMode: "accelerated_demo",
        },
        db,
        { now: t0, env },
      );

      expect(result.action).toBe("started");
      expect(result.redirectUrl).toBe(`/incidents/${result.incidentId}`);

      const ctx = await resolveAuthorisedMembership(ownerId, {}, db);
      expect(ctx).not.toBeNull();

      const detail = await getIncidentWorkspaceData(
        ctx!,
        result.incidentId,
        db,
      );
      expect(detail).not.toBeNull();
      expect(detail!.incident.status).toBe("sourcing");
      const wave1Candidates = detail!.sourcing.candidates.filter(
        (c) => c.assignedWave === 1,
      );
      const wave2Candidates = detail!.sourcing.candidates.filter(
        (c) => c.assignedWave === 2,
      );
      expect(wave1Candidates.map((c) => c.supplierName).sort()).toEqual([
        "Axiswell Industrial Components",
        "Orange City Automation & Controls",
      ]);
      expect(wave1Candidates.every((c) => c.score === 45)).toBe(true);
      expect(wave2Candidates.map((c) => c.supplierName).sort()).toEqual([
        "Central India Packaging Works",
        "Mechora Industrial Services",
      ]);
      expect(wave2Candidates.every((c) => c.score === 30)).toBe(true);
      expect(detail!.sourcing.wave1).not.toBeNull();
      expect(detail!.sourcing.wave2).toBeNull();
      expect(detail!.sourcing.wave1!.waveNumber).toBe(1);
      expect(detail!.sourcing.wave1!.startedAt.toISOString()).toBe(
        "2026-12-15T11:00:00.000Z",
      );
      expect(detail!.sourcing.wave1!.responseDeadline.toISOString()).toBe(
        "2026-12-15T11:00:20.000Z",
      );
      expect(detail!.sourcing.wave1Enquiries).toHaveLength(2);
      for (const enquiry of detail!.sourcing.wave1Enquiries) {
        expect(enquiry.status).toBe("prepared");
        expect(enquiry.sharedAt).toBeNull();
        expect(enquiry.openedAt).toBeNull();
        expect(enquiry.respondedAt).toBeNull();
        expect(enquiry.expiresAt.toISOString()).toBe(
          "2026-12-15T11:03:00.000Z",
        );
      }

      const tokenRows = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.workspaceId, result.workspaceId));
      expect(tokenRows).toHaveLength(0);
      const offerRows = await db
        .select()
        .from(offers)
        .where(eq(offers.workspaceId, result.workspaceId));
      expect(offerRows).toHaveLength(0);

      const expiredSnapshot = await getDemoControlsSnapshot(ownerId, db, {
        now: new Date("2026-12-15T11:04:00.000Z"),
        env,
      });
      expect(expiredSnapshot.currentRun?.isExpired).toBe(true);
      expect(expiredSnapshot.currentRun?.canResume).toBe(false);
      expect(expiredSnapshot.currentRun?.enquiries.expiredCount).toBe(2);
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerId);
    }
  });

  it("Restart Demo requires confirmation, retires the old run non-destructively, revokes old tokens, and isolates a fresh workspace", async () => {
    const db = drizzle(pool, { schema });
    const ownerId = `user_demo_restart_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
    };
    const t0 = new Date("2026-12-15T12:00:00.000Z");
    const t1 = new Date("2026-12-15T12:05:00.000Z");

    try {
      const firstRun = await startDemoScenario(
        ownerId,
        {
          startMode: "ready_to_source",
          timingMode: "standard",
        },
        db,
        { now: t0, env },
      );

      const firstCtx = await resolveAuthorisedMembership(ownerId, {}, db);
      expect(firstCtx).not.toBeNull();

      const [firstEnquiry] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.incidentId, firstRun.incidentId));
      expect(firstEnquiry).toBeDefined();

      const issued = await issueEnquiryGuestToken(
        firstCtx!,
        firstEnquiry!.id,
        db,
        { now: t0 },
      );

      await expect(
        restartDemoScenario(
          ownerId,
          { startMode: "guided", timingMode: "accelerated_demo" },
          db,
          { now: t1, env },
        ),
      ).rejects.toBeInstanceOf(DemoValidationError);

      const resetSubmissionId = randomUUID();
      const restarted = await restartDemoScenario(
        ownerId,
        {
          startMode: "ready_to_source",
          timingMode: "accelerated_demo",
          confirmReset: true,
          clientSubmissionId: resetSubmissionId,
        },
        db,
        { now: t1, env },
      );

      expect(restarted.action).toBe("restarted");
      expect(restarted.retiredWorkspaceCount).toBe(1);
      expect(restarted.workspaceId).not.toBe(firstRun.workspaceId);
      expect(restarted.incidentId).not.toBe(firstRun.incidentId);

      const restartedRetry = await restartDemoScenario(
        ownerId,
        {
          startMode: "ready_to_source",
          timingMode: "accelerated_demo",
          confirmReset: true,
          clientSubmissionId: resetSubmissionId,
        },
        db,
        { now: new Date(t1.getTime() + 2_000), env },
      );
      expect(restartedRetry.action).toBe("existing");
      expect(restartedRetry.workspaceId).toBe(restarted.workspaceId);
      expect(restartedRetry.incidentId).toBe(restarted.incidentId);

      // Retired workspace and its records remain preserved in DB, never deleted.
      const [retiredWorkspace] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, firstRun.workspaceId));
      expect(retiredWorkspace?.archivedAt?.toISOString()).toBe(t1.toISOString());

      const [preservedIncident] = await db
        .select()
        .from(incidents)
        .where(eq(incidents.id, firstRun.incidentId));
      expect(preservedIncident?.id).toBe(firstRun.incidentId);

      // Old unused guest token is explicitly revoked and fails closed on guest routes.
      const [retiredToken] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.enquiryId, firstEnquiry!.id));
      expect(retiredToken?.revokedAt).not.toBeNull();

      await expect(
        getGuestEnquiryPublicView(issued.token, db, { now: t1 }),
      ).rejects.toMatchObject({
        status: 404,
        code: "GUEST_LINK_UNAVAILABLE",
      });

      await expect(
        submitGuestEnquiryResponse(
          issued.token,
          { kind: "unavailable", notes: "Delayed check" },
          db,
          { now: t1 },
        ),
      ).rejects.toMatchObject({
        status: 404,
        code: "GUEST_LINK_UNAVAILABLE",
      });

      // Operator membership resolves directly to the fresh workspace only.
      const nextCtx = await resolveAuthorisedMembership(ownerId, {}, db);
      expect(nextCtx?.workspaceId).toBe(restarted.workspaceId);

      const snapshotAfterReset = await getDemoControlsSnapshot(ownerId, db, {
        now: t1,
        env,
      });
      expect(snapshotAfterReset.workspaceId).toBe(restarted.workspaceId);
      expect(snapshotAfterReset.archivedDemoWorkspacesCount).toBe(1);
      expect(snapshotAfterReset.currentRun?.incidentId).toBe(
        restarted.incidentId,
      );
    } finally {
      await cleanupOwnerDemoWorkspaces(db, ownerId);
    }
  });

  it("handles concurrent Restart Demo calls cleanly via advisory transaction locking", async () => {
    const dbA = drizzle(pool, { schema });
    const dbB = drizzle(pool, { schema });
    const ownerId = `user_demo_conc_${randomUUID().slice(0, 8)}`;
    const env = {
      DEMO_MODE: "true",
      DEMO_ADMIN_CLERK_IDS: ownerId,
    };
    const t0 = new Date("2026-12-15T13:00:00.000Z");

    try {
      await startDemoScenario(
        ownerId,
        { startMode: "guided", timingMode: "standard" },
        dbA,
        { now: t0, env },
      );

      const [resA, resB] = await Promise.all([
        restartDemoScenario(
          ownerId,
          {
            startMode: "guided",
            timingMode: "accelerated_demo",
            confirmReset: true,
          },
          dbA,
          { now: new Date(t0.getTime() + 1_000), env },
        ),
        restartDemoScenario(
          ownerId,
          {
            startMode: "ready_to_source",
            timingMode: "accelerated_demo",
            confirmReset: true,
          },
          dbB,
          { now: new Date(t0.getTime() + 1_000), env },
        ),
      ]);

      expect(resA.workspaceId).not.toBe(resB.workspaceId);

      const allWorkspaces = await dbA
        .select()
        .from(workspaces)
        .where(eq(workspaces.ownerClerkId, ownerId));
      const activeWorkspaces = allWorkspaces.filter((w) => w.archivedAt === null);
      const archivedWorkspaces = allWorkspaces.filter(
        (w) => w.archivedAt !== null,
      );
      expect(activeWorkspaces).toHaveLength(1);
      expect(archivedWorkspaces).toHaveLength(2);
    } finally {
      await cleanupOwnerDemoWorkspaces(dbA, ownerId);
    }
  });

  it("blocks unauthorised users, disabled DEMO_MODE, and standard workspaces while leaving non-demo records intact", async () => {
    const db = drizzle(pool, { schema });
    const standardOwnerId = `user_std_${randomUUID().slice(0, 8)}`;
    const nonAllowlistedId = `user_other_${randomUUID().slice(0, 8)}`;
    const stdWorkspaceId = randomUUID();
    const stdBusinessId = randomUUID();
    const stdMembershipId = randomUUID();

    try {
      await db.insert(workspaces).values({
        id: stdWorkspaceId,
        name: "Protected Standard Factory",
        mode: "standard",
        ownerClerkId: standardOwnerId,
      });
      await db.insert(businesses).values({
        id: stdBusinessId,
        workspaceId: stdWorkspaceId,
        name: "Protected Standard Factory",
        businessType: "manufacturer",
        industrialArea: "Hingna MIDC",
        city: "Nagpur",
        contactName: "Ops Lead",
        contactChannel: "ops@protected.example",
        active: true,
      });
      await db.insert(businessMemberships).values({
        id: stdMembershipId,
        workspaceId: stdWorkspaceId,
        businessId: stdBusinessId,
        clerkUserId: standardOwnerId,
        role: "operator",
      });

      // Standard workspace owner cannot reset even if temporarily listed in DEMO_ADMIN_CLERK_IDS.
      await expect(
        restartDemoScenario(
          standardOwnerId,
          { confirmReset: true },
          db,
          {
            env: {
              DEMO_MODE: "true",
              DEMO_ADMIN_CLERK_IDS: standardOwnerId,
            },
          },
        ),
      ).rejects.toMatchObject({
        code: "NON_DEMO_WORKSPACE_FORBIDDEN",
        status: 403,
      });

      // Standard workspace remains completely unarchived.
      const [stillActive] = await db
        .select()
        .from(workspaces)
        .where(
          and(
            eq(workspaces.id, stdWorkspaceId),
            eq(workspaces.mode, "standard"),
          ),
        );
      expect(stillActive?.archivedAt).toBeNull();

      // Non-allowlisted user rejected.
      await expect(
        startDemoScenario(nonAllowlistedId, {}, db, {
          env: {
            DEMO_MODE: "true",
            DEMO_ADMIN_CLERK_IDS: standardOwnerId,
          },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);

      // DEMO_MODE=false rejected.
      await expect(
        getDemoControlsSnapshot(standardOwnerId, db, {
          env: {
            DEMO_MODE: "false",
            DEMO_ADMIN_CLERK_IDS: standardOwnerId,
          },
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      await cleanupWorkspaceIds(db, [stdWorkspaceId]);
      await cleanupOwnerDemoWorkspaces(db, nonAllowlistedId);
    }
  });
});
