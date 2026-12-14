import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { and, asc, eq } from "drizzle-orm";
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
import { ForbiddenError, NotFoundError } from "@/server/auth/errors";
import { hashGuestToken } from "@/server/auth/guest-tokens";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  acknowledgeEnquiryShared,
  CascadeError,
  initiateWaveOne,
  persistIncidentDiscoverySnapshot,
} from "@/server/services/cascade";
import {
  GuestTokenError,
  issueEnquiryGuestToken,
} from "@/server/services/guest-tokens";
import { getIncidentWorkspaceData } from "@/server/services/incident-queries";

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

async function cleanupWorkspace(db: TestDb, workspaceId: string) {
  await db
    .delete(incidentEvents)
    .where(eq(incidentEvents.workspaceId, workspaceId));
  await db.delete(guestTokens).where(eq(guestTokens.workspaceId, workspaceId));
  await db.delete(reservations).where(eq(reservations.workspaceId, workspaceId));
  await db.delete(offers).where(eq(offers.workspaceId, workspaceId));
  await db.delete(enquiries).where(eq(enquiries.workspaceId, workspaceId));
  await db.delete(cascadeWaves).where(eq(cascadeWaves.workspaceId, workspaceId));
  await db
    .delete(cascadeCandidates)
    .where(eq(cascadeCandidates.workspaceId, workspaceId));
  await db.delete(incidents).where(eq(incidents.workspaceId, workspaceId));
  await db
    .delete(businessCapabilities)
    .where(eq(businessCapabilities.workspaceId, workspaceId));
  await db
    .delete(businessMemberships)
    .where(eq(businessMemberships.workspaceId, workspaceId));
  await db.delete(businesses).where(eq(businesses.workspaceId, workspaceId));
  await db.delete(workspaces).where(eq(workspaces.id, workspaceId));
}

async function withIsolatedWorkspaces(
  fn: (db: TestDb, trackWorkspace: (wsId: string) => void) => Promise<void>,
): Promise<void> {
  const db = drizzle(pool, { schema });
  const createdWorkspaceIds: string[] = [];
  try {
    await fn(db, (wsId) => createdWorkspaceIds.push(wsId));
  } finally {
    for (const wsId of createdWorkspaceIds) {
      await cleanupWorkspace(db, wsId).catch(() => {});
    }
  }
}

interface NetworkFixture {
  workspaceId: string;
  requesterBusinessId: string;
  supplierOneId: string;
  supplierTwoId: string;
  supplierThreeId: string;
  inactiveSupplierId: string;
  incidentId: string;
  operatorCtx: AuthorisedWorkspaceContext;
  adminCtx: AuthorisedWorkspaceContext;
}

async function seedCascadeWorkspaceFixture(
  db: TestDb,
  now: Date,
  trackWorkspace: (wsId: string) => void,
  options: {
    mode?: "demo" | "standard";
    ownerClerkId?: string;
    urgency?: "normal" | "critical";
    eligibleSupplierCount?: 0 | 1 | 3;
  } = {},
): Promise<NetworkFixture> {
  const workspaceId = randomUUID();
  trackWorkspace(workspaceId);

  const ownerClerkId = options.ownerClerkId ?? `user_owner_${randomUUID()}`;
  const mode = options.mode ?? "demo";
  const urgency = options.urgency ?? "critical";
  const eligibleCount = options.eligibleSupplierCount ?? 3;

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Cascade Test WS ${workspaceId.slice(0, 6)}`,
    mode,
    ownerClerkId,
  });

  const requesterBusinessId = randomUUID();
  const supplierOneId = randomUUID();
  const supplierTwoId = randomUUID();
  const supplierThreeId = randomUUID();
  const inactiveSupplierId = randomUUID();

  // Order IDs deterministically so tie-breaking expectations stay stable
  const [sortedId1, sortedId2, sortedId3] = [
    supplierOneId,
    supplierTwoId,
    supplierThreeId,
  ].sort();

  await db.insert(businesses).values([
    {
      id: requesterBusinessId,
      workspaceId,
      name: "Test Requester Plant",
      businessType: "manufacturer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sortedId1,
      workspaceId,
      name: "Supplier Alpha",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sortedId2,
      workspaceId,
      name: "Supplier Beta",
      businessType: "workshop",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: sortedId3,
      workspaceId,
      name: "Supplier Gamma",
      businessType: "manufacturer",
      industrialArea: "Butibori MIDC",
      city: "Nagpur",
      active: true,
    },
    {
      id: inactiveSupplierId,
      workspaceId,
      name: "Inactive Supplier",
      businessType: "dealer",
      industrialArea: "Hingna MIDC",
      city: "Nagpur",
      active: false,
    },
  ]);

  const operatorMembershipId = randomUUID();
  const adminMembershipId = randomUUID();
  const adminClerkId = `user_admin_${randomUUID()}`;

  await db.insert(businessMemberships).values([
    {
      id: operatorMembershipId,
      workspaceId,
      businessId: requesterBusinessId,
      clerkUserId: ownerClerkId,
      role: "operator" as const,
    },
    {
      id: adminMembershipId,
      workspaceId,
      businessId: requesterBusinessId,
      clerkUserId: adminClerkId,
      role: "admin" as const,
    },
  ]);

  if (eligibleCount >= 1) {
    await db.insert(businessCapabilities).values([
      // Requester also carries vfd capability; must always be excluded
      { workspaceId, businessId: requesterBusinessId, category: "vfd" },
      // Inactive supplier carries vfd; must always be excluded
      { workspaceId, businessId: inactiveSupplierId, category: "vfd" },
      { workspaceId, businessId: sortedId1, category: "vfd" },
    ]);
  }
  if (eligibleCount === 3) {
    await db.insert(businessCapabilities).values([
      { workspaceId, businessId: sortedId2, category: "vfd" },
      { workspaceId, businessId: sortedId3, category: "vfd" },
    ]);
  }

  const incidentId = randomUUID();
  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: requesterBusinessId,
    reference: `SP-TST-${incidentId.slice(0, 6).toUpperCase()}`,
    createdBy: ownerClerkId,
    componentName: "7.5kW VFD Drive",
    category: "vfd",
    manufacturer: "Schneider Electric",
    partNumber: "ATV320U75N4B",
    normalisedPartNumber: "ATV320U75N4B",
    technicalSpecs: { power: "7.5kW" },
    quantity: 1,
    urgency,
    collectionPreference: "either",
    acceptAlternatives: true,
    requiredBy: new Date(now.getTime() + 4 * 60 * 60 * 1000),
    downtimeStartedAt: new Date(now.getTime() - 15 * 60 * 1000),
    status: "open",
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  return {
    workspaceId,
    requesterBusinessId,
    supplierOneId: sortedId1,
    supplierTwoId: sortedId2,
    supplierThreeId: sortedId3,
    inactiveSupplierId,
    incidentId,
    operatorCtx: {
      clerkUserId: ownerClerkId,
      workspaceId,
      workspaceName: "Cascade Test WS",
      workspaceMode: mode,
      workspaceOwnerClerkId: ownerClerkId,
      businessId: requesterBusinessId,
      businessName: "Test Requester Plant",
      businessType: "manufacturer",
      membershipId: operatorMembershipId,
      role: "operator",
    },
    adminCtx: {
      clerkUserId: adminClerkId,
      workspaceId,
      workspaceName: "Cascade Test WS",
      workspaceMode: mode,
      workspaceOwnerClerkId: ownerClerkId,
      businessId: requesterBusinessId,
      businessName: "Test Requester Plant",
      businessType: "manufacturer",
      membershipId: adminMembershipId,
      role: "admin",
    },
  };
}

describe("PostgreSQL integration: Phase 06-03 cascade snapshot, Wave 1 dispatch, links, and sharing", () => {
  beforeAll(() => {
    const validated = assertSafeIntegrationDatabaseEnv();
    pool = new Pool({
      connectionString: validated.pooledConnectionString,
      max: 8,
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it("persists deterministic candidate snapshots, supports pre-dispatch refresh, isolates workspaces, and stays immutable after Wave 1 starts", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const now = new Date("2026-12-12T08:00:00.000Z");
      const fx = await seedCascadeWorkspaceFixture(db, now, track);
      const otherFx = await seedCascadeWorkspaceFixture(db, now, track);

      // Admin lacks enquiries:discover_dispatch
      await expect(
        persistIncidentDiscoverySnapshot(fx.adminCtx, fx.incidentId, db, {
          now,
        }),
      ).rejects.toThrow(ForbiddenError);

      // Cross-workspace caller receives NotFoundError
      await expect(
        persistIncidentDiscoverySnapshot(otherFx.operatorCtx, fx.incidentId, db, {
          now,
        }),
      ).rejects.toThrow(NotFoundError);

      const snapshot = await persistIncidentDiscoverySnapshot(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { now },
      );

      expect(snapshot.isRefresh).toBe(false);
      expect(snapshot.candidateCount).toBe(3);
      expect(snapshot.wave1Count).toBe(2);
      expect(snapshot.wave2Count).toBe(1);
      expect(
        snapshot.candidates.map((c) => c.supplierBusinessId),
      ).not.toContain(fx.requesterBusinessId);
      expect(
        snapshot.candidates.map((c) => c.supplierBusinessId),
      ).not.toContain(fx.inactiveSupplierId);

      // Hingna MIDC candidates rank ahead (45 vs 30 Butibori MIDC)
      expect(snapshot.candidates[0].score).toBe(45);
      expect(snapshot.candidates[0].assignedWave).toBe(1);
      expect(snapshot.candidates[1].score).toBe(45);
      expect(snapshot.candidates[1].assignedWave).toBe(1);
      expect(snapshot.candidates[2].supplierBusinessId).toBe(fx.supplierThreeId);
      expect(snapshot.candidates[2].score).toBe(30);
      expect(snapshot.candidates[2].assignedWave).toBe(2);

      // Refresh before Wave 1 initiation replaces snapshot cleanly without duplicates
      await db
        .update(businesses)
        .set({ active: false })
        .where(eq(businesses.id, fx.supplierTwoId));

      const refreshed = await persistIncidentDiscoverySnapshot(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { now: new Date(now.getTime() + 5_000) },
      );
      expect(refreshed.isRefresh).toBe(true);
      expect(refreshed.candidateCount).toBe(2);

      const persistedRows = await db
        .select()
        .from(cascadeCandidates)
        .where(eq(cascadeCandidates.incidentId, fx.incidentId))
        .orderBy(asc(cascadeCandidates.rank));
      expect(persistedRows).toHaveLength(2);
      expect(persistedRows.map((r) => r.assignedWave)).toEqual([1, 1]);

      // Initiate Wave 1 -> snapshot must now become immutable
      await initiateWaveOne(fx.operatorCtx, fx.incidentId, db, {
        now: new Date(now.getTime() + 10_000),
      });

      await expect(
        persistIncidentDiscoverySnapshot(fx.operatorCtx, fx.incidentId, db, {
          now: new Date(now.getTime() + 20_000),
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: "SNAPSHOT_IMMUTABLE_AFTER_DISPATCH",
      });
    });
  });

  it("handles zero-candidate and single-candidate discovery safely without empty waves or false status transitions", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const now = new Date("2026-12-12T09:00:00.000Z");

      const emptyFx = await seedCascadeWorkspaceFixture(db, now, track, {
        eligibleSupplierCount: 0,
      });

      const emptySnapshot = await persistIncidentDiscoverySnapshot(
        emptyFx.operatorCtx,
        emptyFx.incidentId,
        db,
        { now },
      );
      expect(emptySnapshot.hasCoverageGap).toBe(true);
      expect(emptySnapshot.candidateCount).toBe(0);

      // Incident stays open and cannot initiate an empty wave
      await expect(
        initiateWaveOne(emptyFx.operatorCtx, emptyFx.incidentId, db, { now }),
      ).rejects.toMatchObject({
        status: 409,
        code: "DISCOVERY_SNAPSHOT_REQUIRED",
      });

      const [emptyIncidentRow] = await db
        .select({ status: incidents.status })
        .from(incidents)
        .where(eq(incidents.id, emptyFx.incidentId));
      expect(emptyIncidentRow.status).toBe("open");

      // Single eligible supplier -> Wave 1 has 1 enquiry, Wave 2 absent
      const singleFx = await seedCascadeWorkspaceFixture(db, now, track, {
        eligibleSupplierCount: 1,
      });
      await persistIncidentDiscoverySnapshot(
        singleFx.operatorCtx,
        singleFx.incidentId,
        db,
        { now },
      );
      const dispatch = await initiateWaveOne(
        singleFx.operatorCtx,
        singleFx.incidentId,
        db,
        { now },
      );
      expect(dispatch.enquiries).toHaveLength(1);
      expect(dispatch.enquiries[0].status).toBe("prepared");

      const waves = await db
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, singleFx.incidentId));
      expect(waves).toHaveLength(1);
      expect(waves[0].waveNumber).toBe(1);
    });
  });

  it("rejects stale Wave 1 candidates on dispatch without silent replacement or partial writes, and enforces demo timing authorisation", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const now = new Date("2026-12-12T10:00:00.000Z");
      const standardFx = await seedCascadeWorkspaceFixture(db, now, track, {
        mode: "standard",
        urgency: "critical",
      });

      await persistIncidentDiscoverySnapshot(
        standardFx.operatorCtx,
        standardFx.incidentId,
        db,
        { now },
      );

      // Deactivate Wave 1 candidate after discovery
      await db
        .update(businesses)
        .set({ active: false })
        .where(eq(businesses.id, standardFx.supplierOneId));

      await expect(
        initiateWaveOne(standardFx.operatorCtx, standardFx.incidentId, db, {
          now: new Date(now.getTime() + 5_000),
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: "STALE_DISCOVERY_SNAPSHOT",
      });

      // Verify full rollback / zero partial rows created
      const partialWaves = await db
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, standardFx.incidentId));
      expect(partialWaves).toHaveLength(0);

      // Re-activate and refresh cleanly
      await db
        .update(businesses)
        .set({ active: true })
        .where(eq(businesses.id, standardFx.supplierOneId));
      await persistIncidentDiscoverySnapshot(
        standardFx.operatorCtx,
        standardFx.incidentId,
        db,
        { now: new Date(now.getTime() + 10_000) },
      );

      // Standard workspace must be forbidden from accelerated_demo timing even if DEMO_MODE=true
      await expect(
        initiateWaveOne(standardFx.operatorCtx, standardFx.incidentId, db, {
          timingMode: "accelerated_demo",
          now: new Date(now.getTime() + 15_000),
          env: {
            DEMO_MODE: "true",
            DEMO_ADMIN_CLERK_IDS: standardFx.operatorCtx.clerkUserId,
          },
        }),
      ).rejects.toThrow(ForbiddenError);

      // Normal standard initiation uses critical 5m / 60m deadlines
      const standardStartedAt = new Date("2026-12-12T10:01:00.000Z");
      const standardRes = await initiateWaveOne(
        standardFx.operatorCtx,
        standardFx.incidentId,
        db,
        { timingMode: "standard", now: standardStartedAt },
      );
      expect(standardRes.responseDeadline).toBe("2026-12-12T10:06:00.000Z");
      expect(standardRes.enquiryExpiresAt).toBe("2026-12-12T11:01:00.000Z");

      // Authorised demo owner in demo workspace CAN initiate accelerated_demo (20s / 3m)
      const demoFx = await seedCascadeWorkspaceFixture(db, now, track, {
        mode: "demo",
      });
      await persistIncidentDiscoverySnapshot(
        demoFx.operatorCtx,
        demoFx.incidentId,
        db,
        { now },
      );
      const demoStartedAt = new Date("2026-12-12T10:02:00.000Z");
      const demoRes = await initiateWaveOne(
        demoFx.operatorCtx,
        demoFx.incidentId,
        db,
        {
          timingMode: "accelerated_demo",
          now: demoStartedAt,
          env: {
            DEMO_MODE: "true",
            DEMO_ADMIN_CLERK_IDS: demoFx.operatorCtx.clerkUserId,
          },
        },
      );
      expect(demoRes.timingMode).toBe("accelerated_demo");
      expect(demoRes.responseDeadline).toBe("2026-12-12T10:02:20.000Z");
      expect(demoRes.enquiryExpiresAt).toBe("2026-12-12T10:05:00.000Z");
    });
  });

  it("serialises concurrent Wave 1 initiation across real PostgreSQL connections without duplicate waves, enquiries, events, or deadline resets", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-12T11:00:00.000Z");
      const fx = await seedCascadeWorkspaceFixture(db, t0, track);
      await persistIncidentDiscoverySnapshot(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { now: t0 },
      );

      const firstAttempt = new Date("2026-12-12T11:00:10.000Z");
      const secondAttempt = new Date("2026-12-12T11:00:30.000Z");

      // Two independent connections racing concurrently through drizzle(pool)
      const dbA = drizzle(pool, { schema });
      const dbB = drizzle(pool, { schema });

      const [resA, resB] = await Promise.all([
        initiateWaveOne(fx.operatorCtx, fx.incidentId, dbA, {
          timingMode: "standard",
          now: firstAttempt,
        }),
        initiateWaveOne(fx.operatorCtx, fx.incidentId, dbB, {
          timingMode: "standard",
          now: secondAttempt,
        }),
      ]);

      expect(resA.waveId).toBe(resB.waveId);
      expect(resA.responseDeadline).toBe(resB.responseDeadline);
      expect(resA.enquiryExpiresAt).toBe(resB.enquiryExpiresAt);
      expect([resA.alreadyInitiated, resB.alreadyInitiated].sort()).toEqual([
        false,
        true,
      ]);

      const waveRows = await db
        .select()
        .from(cascadeWaves)
        .where(eq(cascadeWaves.incidentId, fx.incidentId));
      expect(waveRows).toHaveLength(1);
      expect(waveRows[0].waveNumber).toBe(1);

      const enquiryRows = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.incidentId, fx.incidentId));
      expect(enquiryRows).toHaveLength(2);
      for (const eqRow of enquiryRows) {
        expect(eqRow.status).toBe("prepared");
        expect(eqRow.sharedAt).toBeNull();
        expect(eqRow.openedAt).toBeNull();
        expect(eqRow.respondedAt).toBeNull();
      }

      // Zero automatic guest tokens before explicit link issuance
      const tokenRows = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.workspaceId, fx.workspaceId));
      expect(tokenRows).toHaveLength(0);

      // Genuine events: 1 cascade_started, 1 wave_started, 2 enquiry_prepared
      const events = await db
        .select({ eventType: incidentEvents.eventType })
        .from(incidentEvents)
        .where(eq(incidentEvents.incidentId, fx.incidentId));
      const counts = events.reduce<Record<string, number>>((acc, e) => {
        acc[e.eventType] = (acc[e.eventType] ?? 0) + 1;
        return acc;
      }, {});
      expect(counts).toEqual({
        cascade_started: 1,
        wave_started: 1,
        enquiry_prepared: 2,
      });

      const [updatedIncident] = await db
        .select({
          status: incidents.status,
          version: incidents.version,
        })
        .from(incidents)
        .where(eq(incidents.id, fx.incidentId));
      expect(updatedIncident.status).toBe("sourcing");
      expect(updatedIncident.version).toBe(2);
    });
  });

  it("enforces on-demand token issuance/replacement, explicit manual sharing acknowledgement, idempotency, and workspace query visibility", async () => {
    await withIsolatedWorkspaces(async (db, track) => {
      const t0 = new Date("2026-12-12T12:00:00.000Z");
      const fx = await seedCascadeWorkspaceFixture(db, t0, track);
      const otherFx = await seedCascadeWorkspaceFixture(db, t0, track);

      await persistIncidentDiscoverySnapshot(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { now: t0 },
      );
      const dispatched = await initiateWaveOne(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { timingMode: "standard", now: t0 },
      );

      const targetEnquiryId = dispatched.enquiries[0].enquiryId;
      const originalExpiry = dispatched.enquiries[0].expiresAt;

      // Manual share must fail before a guest token is generated
      await expect(
        acknowledgeEnquiryShared(fx.operatorCtx, targetEnquiryId, db, {
          now: new Date(t0.getTime() + 5_000),
        }),
      ).rejects.toMatchObject({
        status: 409,
        code: "GUEST_LINK_REQUIRED_BEFORE_SHARE",
      });

      // Cross-workspace caller cannot issue link or acknowledge share
      await expect(
        acknowledgeEnquiryShared(otherFx.operatorCtx, targetEnquiryId, db),
      ).rejects.toThrow(NotFoundError);

      // Generate token on demand -> hash only stored, enquiry remains "prepared"
      const firstIssued = await issueEnquiryGuestToken(
        fx.operatorCtx,
        targetEnquiryId,
        db,
        { now: new Date(t0.getTime() + 10_000) },
      );
      expect(firstIssued.isReplacement).toBe(false);

      const [storedToken1] = await db
        .select()
        .from(guestTokens)
        .where(eq(guestTokens.id, firstIssued.tokenId));
      expect(storedToken1.tokenHash).toBe(hashGuestToken(firstIssued.token));
      expect(storedToken1.tokenHash).not.toBe(firstIssued.token);

      const [afterIssueEnquiry] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, targetEnquiryId));
      expect(afterIssueEnquiry.status).toBe("prepared");
      expect(afterIssueEnquiry.sharedAt).toBeNull();

      // Replace token -> revokes previous, keeps prepared state & exact original enquiry expiry
      const replaced = await issueEnquiryGuestToken(
        fx.operatorCtx,
        targetEnquiryId,
        db,
        { now: new Date(t0.getTime() + 15_000) },
      );
      expect(replaced.isReplacement).toBe(true);
      expect(replaced.revokedPreviousCount).toBe(1);

      const [afterReplaceEnquiry] = await db
        .select()
        .from(enquiries)
        .where(eq(enquiries.id, targetEnquiryId));
      expect(afterReplaceEnquiry.status).toBe("prepared");
      expect(afterReplaceEnquiry.sharedAt).toBeNull();
      expect(afterReplaceEnquiry.expiresAt.toISOString()).toBe(originalExpiry);

      // Explicit manual sharing -> transitions prepared -> awaiting_response and records 1 event
      const shareTime = new Date(t0.getTime() + 20_000);
      const shared1 = await acknowledgeEnquiryShared(
        fx.operatorCtx,
        targetEnquiryId,
        db,
        { now: shareTime },
      );
      expect(shared1.alreadyShared).toBe(false);
      expect(shared1.status).toBe("awaiting_response");
      expect(shared1.sharedAt).toBe(shareTime.toISOString());

      // Repeated share acknowledgement is idempotent and adds zero duplicate events
      const shared2 = await acknowledgeEnquiryShared(
        fx.operatorCtx,
        targetEnquiryId,
        db,
        { now: new Date(t0.getTime() + 25_000) },
      );
      expect(shared2.alreadyShared).toBe(true);
      expect(shared2.sharedAt).toBe(shareTime.toISOString());
      expect(shared2.expiresAt).toBe(originalExpiry);

      const sharedEvents = await db
        .select()
        .from(incidentEvents)
        .where(
          and(
            eq(incidentEvents.incidentId, fx.incidentId),
            eq(incidentEvents.eventType, "enquiry_shared"),
          ),
        );
      expect(sharedEvents).toHaveLength(1);

      // Workspace query reports sourcing state safely (aggregate counts only, no hashes)
      const workspaceData = await getIncidentWorkspaceData(
        fx.operatorCtx,
        fx.incidentId,
        db,
        { now: new Date(t0.getTime() + 30_000) },
      );
      expect(workspaceData.sourcing.wave1?.waveNumber).toBe(1);
      expect(workspaceData.sourcing.wave2).toBeNull();
      expect(workspaceData.sourcing.candidates).toHaveLength(3);
      expect(workspaceData.sourcing.wave1Enquiries).toHaveLength(2);

      const sharedWorkspaceEnquiry =
        workspaceData.sourcing.wave1Enquiries.find(
          (e) => e.id === targetEnquiryId,
        )!;
      expect(sharedWorkspaceEnquiry.status).toBe("awaiting_response");
      expect(sharedWorkspaceEnquiry.activeTokenCount).toBe(1);
      expect(sharedWorkspaceEnquiry.revokedTokenCount).toBe(1);
      expect(sharedWorkspaceEnquiry.canMarkShared).toBe(false);
      expect(sharedWorkspaceEnquiry.canIssueOrReplaceLink).toBe(true);
      expect("tokenHash" in sharedWorkspaceEnquiry).toBe(false);

      const unsharedWorkspaceEnquiry =
        workspaceData.sourcing.wave1Enquiries.find(
          (e) => e.id !== targetEnquiryId,
        )!;
      expect(unsharedWorkspaceEnquiry.status).toBe("prepared");
      expect(unsharedWorkspaceEnquiry.activeTokenCount).toBe(0);
      expect(unsharedWorkspaceEnquiry.canMarkShared).toBe(false);
      expect(unsharedWorkspaceEnquiry.canIssueOrReplaceLink).toBe(true);

      // Expired enquiry rejects link & share mutations cleanly
      const afterExpiry = new Date(t0.getTime() + 61 * 60 * 1000);
      await expect(
        acknowledgeEnquiryShared(
          fx.operatorCtx,
          unsharedWorkspaceEnquiry.id,
          db,
          { now: afterExpiry },
        ),
      ).rejects.toThrow(CascadeError);
      await expect(
        issueEnquiryGuestToken(
          fx.operatorCtx,
          unsharedWorkspaceEnquiry.id,
          db,
          { now: afterExpiry },
        ),
      ).rejects.toThrow(GuestTokenError);
    });
  });
});
