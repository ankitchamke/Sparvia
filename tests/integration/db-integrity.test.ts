import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

type TestDb = NodePgDatabase<typeof schema>;

let pool: Pool;

function assertSafeDevDatabaseTarget(): string {
  if (
    process.env.VERCEL_ENV === "production" ||
    process.env.NODE_ENV === "production"
  ) {
    throw new Error(
      "Refusing to run database integration tests in production environment.",
    );
  }

  const pooledRaw = process.env.DATABASE_URL?.trim();
  const directRaw = process.env.DATABASE_URL_UNPOOLED?.trim();
  if (!pooledRaw || !directRaw) {
    throw new Error(
      "Missing DATABASE_URL or DATABASE_URL_UNPOOLED for integration tests.",
    );
  }

  const pooledUrl = new URL(pooledRaw);
  const directUrl = new URL(directRaw);

  if (
    !pooledUrl.hostname.includes("-pooler.") ||
    directUrl.hostname.includes("-pooler.") ||
    pooledUrl.hostname.replace("-pooler.", ".") !== directUrl.hostname ||
    pooledUrl.pathname !== directUrl.pathname
  ) {
    throw new Error(
      "DATABASE_URL and DATABASE_URL_UNPOOLED must target the same Neon development branch.",
    );
  }

  return pooledRaw;
}

async function withRollbackTx<T>(
  fn: (db: TestDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const db = drizzle(client, { schema });
    return await fn(db, client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

let savepointCounter = 0;

async function expectPgError(
  client: PoolClient,
  expectedCode: string,
  expectedConstraint: string,
  action: () => Promise<unknown>,
) {
  const sp = `sp_${++savepointCounter}`;
  await client.query(`SAVEPOINT ${sp}`);
  let captured: unknown;
  try {
    await action();
  } catch (err) {
    captured = err;
  } finally {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
  }

  expect(captured).toBeDefined();
  const pgErr = ((captured as { cause?: unknown })?.cause ?? captured) as {
    code?: string;
    constraint?: string;
  };
  expect(pgErr.code).toBe(expectedCode);
  expect(pgErr.constraint).toBe(expectedConstraint);
}

interface CoreFixtures {
  workspaceId: string;
  requesterId: string;
  supplierId: string;
  incidentId: string;
  wave1Id: string;
  enquiryId: string;
  offerId: string;
  now: Date;
}

async function seedCoreFixtures(
  db: TestDb,
  suffix: string,
): Promise<CoreFixtures> {
  const now = new Date("2026-12-12T18:00:00.000Z");
  const workspaceId = randomUUID();
  const requesterId = randomUUID();
  const supplierId = randomUUID();
  const incidentId = randomUUID();
  const wave1Id = randomUUID();
  const enquiryId = randomUUID();
  const offerId = randomUUID();

  await db.insert(workspaces).values({
    id: workspaceId,
    name: `Test Workspace ${suffix}`,
    mode: "demo",
    ownerClerkId: `user_owner_${suffix}`,
  });

  await db.insert(businesses).values([
    {
      id: requesterId,
      workspaceId,
      name: `Aster Engineering ${suffix}`,
      businessType: "manufacturer",
      industrialArea: "Peenya",
      city: "Bengaluru",
      active: true,
    },
    {
      id: supplierId,
      workspaceId,
      name: `TorqueBridge Controls ${suffix}`,
      businessType: "dealer",
      industrialArea: "Peenya",
      city: "Bengaluru",
      active: true,
    },
  ]);

  await db.insert(incidents).values({
    id: incidentId,
    workspaceId,
    requestingBusinessId: requesterId,
    reference: `INC-${suffix}`,
    createdBy: `user_op_${suffix}`,
    componentName: "Variable Frequency Drive",
    category: "drives",
    manufacturer: "SP Industrial",
    partNumber: "SP-VFD-075",
    normalisedPartNumber: "SPVFD075",
    technicalSpecs: { powerKw: 7.5 },
    quantity: 1,
    urgency: "critical",
    collectionPreference: "collection",
    acceptAlternatives: true,
    downtimeRatePaise: 1_200_000,
    requiredBy: new Date(now.getTime() + 2 * 60 * 60 * 1000),
    downtimeStartedAt: now,
    status: "sourcing",
  });

  await db.insert(cascadeWaves).values({
    id: wave1Id,
    workspaceId,
    incidentId,
    waveNumber: 1,
    status: "active",
    startedAt: now,
    responseDeadline: new Date(now.getTime() + 20 * 1000),
  });

  await db.insert(enquiries).values({
    id: enquiryId,
    workspaceId,
    incidentId,
    waveId: wave1Id,
    supplierBusinessId: supplierId,
    status: "responded",
    preparedAt: now,
    sharedAt: now,
    openedAt: new Date(now.getTime() + 1000),
    respondedAt: new Date(now.getTime() + 2000),
    expiresAt: new Date(now.getTime() + 180 * 1000),
    responseKind: "exact",
  });

  await db.insert(offers).values({
    id: offerId,
    workspaceId,
    enquiryId,
    incidentId,
    supplierBusinessId: supplierId,
    matchType: "exact",
    actualManufacturer: "SP Industrial",
    actualPartNumber: "SP-VFD-075",
    technicalSpecs: { powerKw: 7.5 },
    quantityConfirmed: 1,
    unitPricePaise: 120_000,
    transportCostPaise: 0,
    etaMinutes: 25,
    condition: "new",
    physicalStockConfirmed: true,
    confirmedAt: now,
    validUntil: new Date(now.getTime() + 30 * 60 * 1000),
    reviewStatus: "approved",
  });

  return {
    workspaceId,
    requesterId,
    supplierId,
    incidentId,
    wave1Id,
    enquiryId,
    offerId,
    now,
  };
}

describe("PostgreSQL schema migration and integrity verification", () => {
  beforeAll(() => {
    const connectionString = assertSafeDevDatabaseTarget();
    pool = new Pool({
      connectionString,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it("inserts and retrieves valid records across all twelve tables", async () => {
    await withRollbackTx(async (db) => {
      const fx = await seedCoreFixtures(db, "pos1");
      const membershipId = randomUUID();
      const capabilityId = randomUUID();
      const candidateId = randomUUID();
      const reservationId = randomUUID();
      const enquiryTokenId = randomUUID();
      const reservationTokenId = randomUUID();
      const eventId = randomUUID();

      await db.insert(businessMemberships).values({
        id: membershipId,
        workspaceId: fx.workspaceId,
        businessId: fx.requesterId,
        clerkUserId: "user_op_pos1",
        role: "operator",
      });

      await db.insert(businessCapabilities).values({
        id: capabilityId,
        workspaceId: fx.workspaceId,
        businessId: fx.supplierId,
        category: "drives",
      });

      await db.insert(cascadeCandidates).values({
        id: candidateId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        supplierBusinessId: fx.supplierId,
        rank: 1,
        assignedWave: 1,
        routingReasons: {
          summary: "Category and cluster match",
          factors: [{ code: "cluster", detail: "Peenya", weight: 20 }],
        },
        score: 20,
      });

      await db.insert(reservations).values({
        id: reservationId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        offerId: fx.offerId,
        quantity: 1,
        agreedTotalPaise: 120_000,
        status: "pending",
        requestedBy: "user_op_pos1",
        requestedAt: fx.now,
        decisionDeadline: new Date(fx.now.getTime() + 30 * 1000),
        collectionWindowStart: new Date(fx.now.getTime() + 10 * 60 * 1000),
        collectionWindowEnd: new Date(fx.now.getTime() + 40 * 60 * 1000),
      });

      await db.insert(guestTokens).values([
        {
          id: enquiryTokenId,
          workspaceId: fx.workspaceId,
          enquiryId: fx.enquiryId,
          tokenHash: `hash_enq_${randomUUID()}`,
          purpose: "enquiry_response",
          createdAt: fx.now,
          expiresAt: new Date(fx.now.getTime() + 60 * 60 * 1000),
        },
        {
          id: reservationTokenId,
          workspaceId: fx.workspaceId,
          reservationId,
          tokenHash: `hash_res_${randomUUID()}`,
          purpose: "reservation_decision",
          createdAt: fx.now,
          expiresAt: new Date(fx.now.getTime() + 10 * 60 * 1000),
        },
      ]);

      await db.insert(incidentEvents).values({
        id: eventId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        actorType: "operator",
        actorId: "user_op_pos1",
        eventType: "reservation_requested",
        payload: { reservationId },
      });

      const [ws] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, fx.workspaceId));
      const [res] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, reservationId));
      const [ev] = await db
        .select()
        .from(incidentEvents)
        .where(eq(incidentEvents.id, eventId));

      expect(ws?.mode).toBe("demo");
      expect(res?.agreedTotalPaise).toBe(120_000);
      expect(ev?.eventType).toBe("reservation_requested");
    });
  });

  it("enforces cross-workspace and parent-child composite foreign keys", async () => {
    await withRollbackTx(async (db, client) => {
      const fxA = await seedCoreFixtures(db, "fkA");
      const fxB = await seedCoreFixtures(db, "fkB");
      const otherIncidentId = randomUUID();
      const otherWaveId = randomUUID();
      const otherSupplierId = randomUUID();
      const otherEnquiryId = randomUUID();

      await db.insert(businesses).values({
        id: otherSupplierId,
        workspaceId: fxA.workspaceId,
        name: "Mechora Works fkA",
        businessType: "workshop",
        industrialArea: "Peenya",
        city: "Bengaluru",
      });

      await db.insert(incidents).values({
        id: otherIncidentId,
        workspaceId: fxA.workspaceId,
        requestingBusinessId: fxA.requesterId,
        reference: "INC-fkA-2",
        createdBy: "user_op_fkA",
        componentName: "Relay",
        category: "controls",
        quantity: 1,
        urgency: "normal",
        collectionPreference: "delivery",
        requiredBy: new Date(fxA.now.getTime() + 60 * 60 * 1000),
        downtimeStartedAt: fxA.now,
      });

      await db.insert(cascadeWaves).values({
        id: otherWaveId,
        workspaceId: fxA.workspaceId,
        incidentId: otherIncidentId,
        waveNumber: 1,
        status: "active",
        startedAt: fxA.now,
        responseDeadline: new Date(fxA.now.getTime() + 20 * 1000),
      });

      await db.insert(enquiries).values({
        id: otherEnquiryId,
        workspaceId: fxA.workspaceId,
        incidentId: otherIncidentId,
        waveId: otherWaveId,
        supplierBusinessId: otherSupplierId,
        status: "prepared",
        preparedAt: fxA.now,
        expiresAt: new Date(fxA.now.getTime() + 60 * 1000),
      });

      // Membership cannot reference a business from another workspace
      await expectPgError(
        client,
        "23503",
        "business_memberships_workspace_business_fk",
        () =>
          db.insert(businessMemberships).values({
            workspaceId: fxA.workspaceId,
            businessId: fxB.requesterId,
            clerkUserId: "user_cross_ws",
            role: "operator",
          }),
      );

      // Incident cannot reference a requesting business from another workspace
      await expectPgError(
        client,
        "23503",
        "incidents_workspace_requesting_business_fk",
        () =>
          db.insert(incidents).values({
            workspaceId: fxA.workspaceId,
            requestingBusinessId: fxB.requesterId,
            reference: "INC-CROSS-WS",
            createdBy: "user_op",
            componentName: "Pump",
            category: "pumps",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "either",
            requiredBy: new Date(fxA.now.getTime() + 60 * 60 * 1000),
            downtimeStartedAt: fxA.now,
          }),
      );

      // Enquiry cannot reference a wave belonging to another incident
      await expectPgError(
        client,
        "23503",
        "enquiries_workspace_incident_wave_fk",
        () =>
          db.insert(enquiries).values({
            workspaceId: fxA.workspaceId,
            incidentId: fxA.incidentId,
            waveId: otherWaveId,
            supplierBusinessId: otherSupplierId,
            status: "prepared",
            preparedAt: fxA.now,
            expiresAt: new Date(fxA.now.getTime() + 60 * 1000),
          }),
      );

      // Enquiry cannot reference a supplier from another workspace
      await expectPgError(
        client,
        "23503",
        "enquiries_workspace_supplier_fk",
        () =>
          db.insert(enquiries).values({
            workspaceId: fxA.workspaceId,
            incidentId: otherIncidentId,
            waveId: otherWaveId,
            supplierBusinessId: fxB.supplierId,
            status: "prepared",
            preparedAt: fxA.now,
            expiresAt: new Date(fxA.now.getTime() + 60 * 1000),
          }),
      );

      // Offer cannot reference an enquiry with a conflicting incident or supplier
      await expectPgError(
        client,
        "23503",
        "offers_enquiry_consistency_fk",
        () =>
          db.insert(offers).values({
            workspaceId: fxA.workspaceId,
            enquiryId: otherEnquiryId,
            incidentId: fxA.incidentId,
            supplierBusinessId: otherSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-RLY-01",
            quantityConfirmed: 1,
            unitPricePaise: 5000,
            transportCostPaise: 0,
            etaMinutes: 20,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fxA.now,
            validUntil: new Date(fxA.now.getTime() + 600_000),
          }),
      );

      await expectPgError(
        client,
        "23503",
        "offers_enquiry_consistency_fk",
        () =>
          db.insert(offers).values({
            workspaceId: fxA.workspaceId,
            enquiryId: otherEnquiryId,
            incidentId: otherIncidentId,
            supplierBusinessId: fxA.supplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-RLY-01",
            quantityConfirmed: 1,
            unitPricePaise: 5000,
            transportCostPaise: 0,
            etaMinutes: 20,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fxA.now,
            validUntil: new Date(fxA.now.getTime() + 600_000),
          }),
      );

      // Reservation cannot reference an offer belonging to another incident
      await expectPgError(
        client,
        "23503",
        "reservations_workspace_incident_offer_fk",
        () =>
          db.insert(reservations).values({
            workspaceId: fxA.workspaceId,
            incidentId: otherIncidentId,
            offerId: fxA.offerId,
            quantity: 1,
            agreedTotalPaise: 120_000,
            status: "pending",
            requestedBy: "user_op_fkA",
            requestedAt: fxA.now,
            decisionDeadline: new Date(fxA.now.getTime() + 30_000),
          }),
      );

      // Guest token cannot target a resource from another workspace
      await expectPgError(
        client,
        "23503",
        "guest_tokens_workspace_enquiry_fk",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fxA.workspaceId,
            enquiryId: fxB.enquiryId,
            tokenHash: `cross_ws_${randomUUID()}`,
            purpose: "enquiry_response",
            createdAt: fxA.now,
            expiresAt: new Date(fxA.now.getTime() + 60_000),
          }),
      );
    });
  });

  it("rejects duplicate references, candidates, waves, enquiries, offers, and token hashes", async () => {
    await withRollbackTx(async (db, client) => {
      const fx = await seedCoreFixtures(db, "dup1");
      const tokenHash = `dup_hash_${randomUUID()}`;

      await db.insert(cascadeCandidates).values({
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        supplierBusinessId: fx.supplierId,
        rank: 1,
        assignedWave: 1,
        routingReasons: { summary: "Match", factors: [] },
        score: 10,
      });

      await db.insert(guestTokens).values({
        workspaceId: fx.workspaceId,
        enquiryId: fx.enquiryId,
        tokenHash,
        purpose: "enquiry_response",
        createdAt: fx.now,
        expiresAt: new Date(fx.now.getTime() + 60_000),
      });

      await expectPgError(
        client,
        "23505",
        "incidents_workspace_reference_uidx",
        () =>
          db.insert(incidents).values({
            workspaceId: fx.workspaceId,
            requestingBusinessId: fx.requesterId,
            reference: "INC-dup1",
            createdBy: "user_op",
            componentName: "Drive",
            category: "drives",
            quantity: 1,
            urgency: "normal",
            collectionPreference: "collection",
            requiredBy: new Date(fx.now.getTime() + 60_000),
            downtimeStartedAt: fx.now,
          }),
      );

      await expectPgError(
        client,
        "23505",
        "cascade_candidates_incident_supplier_uidx",
        () =>
          db.insert(cascadeCandidates).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            supplierBusinessId: fx.supplierId,
            rank: 2,
            assignedWave: 2,
            routingReasons: { summary: "Duplicate", factors: [] },
            score: 5,
          }),
      );

      await expectPgError(
        client,
        "23505",
        "cascade_waves_incident_wave_number_uidx",
        () =>
          db.insert(cascadeWaves).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            waveNumber: 1,
            status: "active",
            startedAt: fx.now,
            responseDeadline: new Date(fx.now.getTime() + 20_000),
          }),
      );

      await expectPgError(
        client,
        "23505",
        "enquiries_incident_supplier_uidx",
        () =>
          db.insert(enquiries).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            waveId: fx.wave1Id,
            supplierBusinessId: fx.supplierId,
            status: "prepared",
            preparedAt: fx.now,
            expiresAt: new Date(fx.now.getTime() + 60_000),
          }),
      );

      await expectPgError(client, "23505", "offers_enquiry_id_uidx", () =>
        db.insert(offers).values({
          workspaceId: fx.workspaceId,
          enquiryId: fx.enquiryId,
          incidentId: fx.incidentId,
          supplierBusinessId: fx.supplierId,
          matchType: "exact",
          actualManufacturer: "SP Industrial",
          actualPartNumber: "SP-VFD-075",
          quantityConfirmed: 1,
          unitPricePaise: 120_000,
          transportCostPaise: 0,
          etaMinutes: 25,
          condition: "new",
          physicalStockConfirmed: true,
          confirmedAt: fx.now,
          validUntil: new Date(fx.now.getTime() + 60_000),
        }),
      );

      await expectPgError(
        client,
        "23505",
        "guest_tokens_token_hash_uidx",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fx.workspaceId,
            enquiryId: fx.enquiryId,
            tokenHash,
            purpose: "enquiry_response",
            createdAt: fx.now,
            expiresAt: new Date(fx.now.getTime() + 60_000),
          }),
      );
    });
  });

  it("enforces active reservation uniqueness, inactive coexistence, and collection windows", async () => {
    await withRollbackTx(async (db, client) => {
      const fx = await seedCoreFixtures(db, "res1");

      // Inactive reservations (declined, expired, cancelled) must not block a new active reservation
      await db.insert(reservations).values([
        {
          workspaceId: fx.workspaceId,
          incidentId: fx.incidentId,
          offerId: fx.offerId,
          quantity: 1,
          agreedTotalPaise: 120_000,
          status: "declined",
          requestedBy: "user_op",
          requestedAt: fx.now,
          decisionDeadline: new Date(fx.now.getTime() + 30_000),
        },
        {
          workspaceId: fx.workspaceId,
          incidentId: fx.incidentId,
          offerId: fx.offerId,
          quantity: 1,
          agreedTotalPaise: 120_000,
          status: "expired",
          requestedBy: "user_op",
          requestedAt: fx.now,
          decisionDeadline: new Date(fx.now.getTime() + 30_000),
        },
        {
          workspaceId: fx.workspaceId,
          incidentId: fx.incidentId,
          offerId: fx.offerId,
          quantity: 1,
          agreedTotalPaise: 120_000,
          status: "cancelled",
          requestedBy: "user_op",
          requestedAt: fx.now,
          decisionDeadline: new Date(fx.now.getTime() + 30_000),
        },
      ]);

      const activeId = randomUUID();
      await db.insert(reservations).values({
        id: activeId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        offerId: fx.offerId,
        quantity: 1,
        agreedTotalPaise: 120_000,
        status: "pending",
        requestedBy: "user_op",
        requestedAt: fx.now,
        decisionDeadline: new Date(fx.now.getTime() + 30_000),
      });

      // Second active reservation rejected while status is pending, accepted, or dispatched
      for (const activeState of ["pending", "accepted", "dispatched"] as const) {
        await db
          .update(reservations)
          .set({ status: activeState })
          .where(eq(reservations.id, activeId));

        await expectPgError(
          client,
          "23505",
          "reservations_active_incident_uidx",
          () =>
            db.insert(reservations).values({
              workspaceId: fx.workspaceId,
              incidentId: fx.incidentId,
              offerId: fx.offerId,
              quantity: 1,
              agreedTotalPaise: 120_000,
              status: "pending",
              requestedBy: "user_op",
              requestedAt: fx.now,
              decisionDeadline: new Date(fx.now.getTime() + 30_000),
            }),
        );
      }

      // Invalid collection-window ordering (end <= start)
      await expectPgError(
        client,
        "23514",
        "reservations_collection_window_ordered_chk",
        () =>
          db.insert(reservations).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            offerId: fx.offerId,
            quantity: 1,
            agreedTotalPaise: 120_000,
            status: "cancelled",
            requestedBy: "user_op",
            requestedAt: fx.now,
            decisionDeadline: new Date(fx.now.getTime() + 30_000),
            collectionWindowStart: new Date(fx.now.getTime() + 60_000),
            collectionWindowEnd: new Date(fx.now.getTime() + 30_000),
          }),
      );

      // Collection window containing only one timestamp
      await expectPgError(
        client,
        "23514",
        "reservations_collection_window_ordered_chk",
        () =>
          db.insert(reservations).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            offerId: fx.offerId,
            quantity: 1,
            agreedTotalPaise: 120_000,
            status: "cancelled",
            requestedBy: "user_op",
            requestedAt: fx.now,
            decisionDeadline: new Date(fx.now.getTime() + 30_000),
            collectionWindowStart: new Date(fx.now.getTime() + 60_000),
          }),
      );
    });
  });

  it("enforces guest-token target, purpose, and expiration invariants", async () => {
    await withRollbackTx(async (db, client) => {
      const fx = await seedCoreFixtures(db, "tok1");
      const reservationId = randomUUID();
      await db.insert(reservations).values({
        id: reservationId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        offerId: fx.offerId,
        quantity: 1,
        agreedTotalPaise: 120_000,
        status: "pending",
        requestedBy: "user_op",
        requestedAt: fx.now,
        decisionDeadline: new Date(fx.now.getTime() + 30_000),
      });

      // Neither target
      await expectPgError(
        client,
        "23514",
        "guest_tokens_target_and_purpose_chk",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fx.workspaceId,
            tokenHash: `none_${randomUUID()}`,
            purpose: "enquiry_response",
            createdAt: fx.now,
            expiresAt: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Both targets
      await expectPgError(
        client,
        "23514",
        "guest_tokens_target_and_purpose_chk",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fx.workspaceId,
            enquiryId: fx.enquiryId,
            reservationId,
            tokenHash: `both_${randomUUID()}`,
            purpose: "enquiry_response",
            createdAt: fx.now,
            expiresAt: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Purpose inconsistent with target
      await expectPgError(
        client,
        "23514",
        "guest_tokens_target_and_purpose_chk",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fx.workspaceId,
            enquiryId: fx.enquiryId,
            tokenHash: `mismatch_${randomUUID()}`,
            purpose: "reservation_decision",
            createdAt: fx.now,
            expiresAt: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Expiration before creation
      await expectPgError(
        client,
        "23514",
        "guest_tokens_expires_after_created_chk",
        () =>
          db.insert(guestTokens).values({
            workspaceId: fx.workspaceId,
            enquiryId: fx.enquiryId,
            tokenHash: `exp_${randomUUID()}`,
            purpose: "enquiry_response",
            createdAt: fx.now,
            expiresAt: new Date(fx.now.getTime() - 1000),
          }),
      );
    });
  });

  it("enforces numeric, wave-number, and temporal check constraints", async () => {
    await withRollbackTx(async (db, client) => {
      const fx = await seedCoreFixtures(db, "num1");
      const secondSupplierId = randomUUID();
      const secondEnquiryId = randomUUID();

      await db.insert(businesses).values({
        id: secondSupplierId,
        workspaceId: fx.workspaceId,
        name: "Rivetline num1",
        businessType: "manufacturer",
        industrialArea: "Peenya",
        city: "Bengaluru",
      });

      await db.insert(enquiries).values({
        id: secondEnquiryId,
        workspaceId: fx.workspaceId,
        incidentId: fx.incidentId,
        waveId: fx.wave1Id,
        supplierBusinessId: secondSupplierId,
        status: "responded",
        preparedAt: fx.now,
        expiresAt: new Date(fx.now.getTime() + 60_000),
      });

      // Zero incident quantity
      await expectPgError(
        client,
        "23514",
        "incidents_quantity_positive_chk",
        () =>
          db.insert(incidents).values({
            workspaceId: fx.workspaceId,
            requestingBusinessId: fx.requesterId,
            reference: "INC-ZERO-QTY",
            createdBy: "user_op",
            componentName: "Valve",
            category: "valves",
            quantity: 0,
            urgency: "normal",
            collectionPreference: "collection",
            requiredBy: new Date(fx.now.getTime() + 60_000),
            downtimeStartedAt: fx.now,
          }),
      );

      // Negative offer price
      await expectPgError(
        client,
        "23514",
        "offers_unit_price_non_negative_chk",
        () =>
          db.insert(offers).values({
            workspaceId: fx.workspaceId,
            enquiryId: secondEnquiryId,
            incidentId: fx.incidentId,
            supplierBusinessId: secondSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: -1,
            transportCostPaise: 0,
            etaMinutes: 10,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fx.now,
            validUntil: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Negative transport cost
      await expectPgError(
        client,
        "23514",
        "offers_transport_cost_non_negative_chk",
        () =>
          db.insert(offers).values({
            workspaceId: fx.workspaceId,
            enquiryId: secondEnquiryId,
            incidentId: fx.incidentId,
            supplierBusinessId: secondSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 1000,
            transportCostPaise: -5,
            etaMinutes: 10,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fx.now,
            validUntil: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Negative ETA
      await expectPgError(
        client,
        "23514",
        "offers_eta_minutes_non_negative_chk",
        () =>
          db.insert(offers).values({
            workspaceId: fx.workspaceId,
            enquiryId: secondEnquiryId,
            incidentId: fx.incidentId,
            supplierBusinessId: secondSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 1000,
            transportCostPaise: 0,
            etaMinutes: -1,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fx.now,
            validUntil: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Zero confirmed quantity
      await expectPgError(
        client,
        "23514",
        "offers_quantity_confirmed_positive_chk",
        () =>
          db.insert(offers).values({
            workspaceId: fx.workspaceId,
            enquiryId: secondEnquiryId,
            incidentId: fx.incidentId,
            supplierBusinessId: secondSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 0,
            unitPricePaise: 1000,
            transportCostPaise: 0,
            etaMinutes: 10,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fx.now,
            validUntil: new Date(fx.now.getTime() + 60_000),
          }),
      );

      // Invalid wave number
      await expectPgError(
        client,
        "23514",
        "cascade_waves_number_valid_chk",
        () =>
          db.insert(cascadeWaves).values({
            workspaceId: fx.workspaceId,
            incidentId: fx.incidentId,
            waveNumber: 3,
            status: "active",
            startedAt: fx.now,
            responseDeadline: new Date(fx.now.getTime() + 20_000),
          }),
      );

      // Invalid offer validity ordering (valid_until <= confirmed_at)
      await expectPgError(
        client,
        "23514",
        "offers_valid_until_after_confirmed_chk",
        () =>
          db.insert(offers).values({
            workspaceId: fx.workspaceId,
            enquiryId: secondEnquiryId,
            incidentId: fx.incidentId,
            supplierBusinessId: secondSupplierId,
            matchType: "exact",
            actualManufacturer: "SP Industrial",
            actualPartNumber: "SP-VFD-075",
            quantityConfirmed: 1,
            unitPricePaise: 1000,
            transportCostPaise: 0,
            etaMinutes: 10,
            condition: "new",
            physicalStockConfirmed: true,
            confirmedAt: fx.now,
            validUntil: fx.now,
          }),
      );
    });
  });
});
