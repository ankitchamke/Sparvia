import "server-only";
import { createHash, randomInt } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, type SparviaDatabase, type SparviaTransaction } from "@/db";
import { businesses, incidentEvents, incidents, workspaces } from "@/db/schema";
import {
  type ValidatedCreateIncidentData,
  validateCreateIncidentPayload,
  type ValidationFieldErrors,
} from "@/lib/incidents";
import { ConflictError, ForbiddenError } from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";

const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const REFERENCE_LENGTH = 6;
const MAX_REFERENCE_ATTEMPTS = 5;

export class IncidentValidationError extends Error {
  readonly status = 400 as const;
  readonly code = "VALIDATION_ERROR" as const;
  readonly fieldErrors: ValidationFieldErrors;

  constructor(message: string, fieldErrors: ValidationFieldErrors = {}) {
    super(message);
    this.name = "IncidentValidationError";
    this.fieldErrors = fieldErrors;
  }
}

export type IncidentRecord = typeof incidents.$inferSelect;

export interface CreateIncidentResult {
  status: "created" | "existing";
  incident: IncidentRecord;
}

export interface CreateIncidentOptions {
  now?: Date;
  generateReference?: (attempt: number) => string;
  afterIncidentInsert?: () => Promise<void> | void;
}

export interface RequestingBusinessProfile {
  id: string;
  name: string;
  businessType: "manufacturer" | "dealer" | "workshop";
  industrialArea: string;
  city: string;
}

/**
 * Generates an unambiguous uppercase human-readable Sparvia incident
 * reference (`SP-XXXXXX`) using cryptographic randomness.
 */
export function generateIncidentReference(): string {
  let suffix = "";
  for (let i = 0; i < REFERENCE_LENGTH; i += 1) {
    suffix += REFERENCE_ALPHABET[randomInt(0, REFERENCE_ALPHABET.length)];
  }
  return `SP-${suffix}`;
}

/**
 * Produces a deterministic SHA-256 fingerprint of the validated business payload
 * (excluding clientSubmissionId) to detect conflicting idempotency reuse.
 */
export function computeIncidentPayloadHash(
  data: ValidatedCreateIncidentData,
): string {
  const sortedSpecs = Object.keys(data.technicalSpecs)
    .sort()
    .reduce<Record<string, string | number | boolean>>((acc, key) => {
      acc[key] = data.technicalSpecs[key];
      return acc;
    }, {});

  const canonical = JSON.stringify({
    machineName: data.machineName,
    productionLine: data.productionLine,
    description: data.description,
    componentName: data.componentName,
    category: data.category,
    manufacturer: data.manufacturer,
    partNumber: data.partNumber,
    normalisedPartNumber: data.normalisedPartNumber,
    technicalSpecs: sortedSpecs,
    quantity: data.quantity,
    urgency: data.urgency,
    collectionPreference: data.collectionPreference,
    acceptAlternatives: data.acceptAlternatives,
    requiredBy: data.requiredBy.toISOString(),
    downtimeStartedAt: data.downtimeStartedAt.toISOString(),
    downtimeRatePaise: data.downtimeRatePaise,
  });

  return createHash("sha256").update(canonical).digest("hex");
}

function getPgErrorDetails(error: unknown): {
  code?: string;
  constraint?: string;
} {
  if (!error || typeof error !== "object") return {};
  const direct = error as { code?: string; constraint?: string; cause?: unknown };
  if (direct.code) {
    return { code: direct.code, constraint: direct.constraint };
  }
  if (direct.cause && typeof direct.cause === "object") {
    const cause = direct.cause as { code?: string; constraint?: string };
    return { code: cause.code, constraint: cause.constraint };
  }
  return {};
}

/**
 * Reads permitted location metadata for the caller's authorised requesting
 * business, enforcing workspace and active status invariants.
 */
export async function getRequestingBusinessProfile(
  ctx: AuthorisedWorkspaceContext,
  db: SparviaDatabase = getDb(),
): Promise<RequestingBusinessProfile | null> {
  const [row] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      businessType: businesses.businessType,
      industrialArea: businesses.industrialArea,
      city: businesses.city,
    })
    .from(businesses)
    .innerJoin(workspaces, eq(businesses.workspaceId, workspaces.id))
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        eq(businesses.id, ctx.businessId),
        eq(businesses.active, true),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);

  return row ?? null;
}

/**
 * Canonical server-side emergency incident creation service:
 * - Enforces `incidents:create` (`operator` only; `admin` fails closed).
 * - Derives workspace, requesting business, creator, status (`open`), and
 *   version (`1`) exclusively from server-side context.
 * - Uses transaction-scoped advisory locking + `incident_events` submission ID
 *   fingerprinting for idempotent retries and conflict detection.
 * - Uses PostgreSQL `SAVEPOINT` collision retry on `incidents_workspace_reference_uidx`.
 * - Persists the incident and `incident_created` event atomically.
 */
export async function createEmergencyIncidentInTx(
  tx: SparviaTransaction,
  ctx: AuthorisedWorkspaceContext,
  rawInput: unknown,
  options: CreateIncidentOptions = {},
): Promise<CreateIncidentResult> {
  assertPermission(ctx.role, "incidents:create");

  const now = options.now ?? new Date();
  const validation = validateCreateIncidentPayload(rawInput, now);
  if (!validation.ok) {
    throw new IncidentValidationError(
      validation.message,
      validation.fieldErrors,
    );
  }

  const data = validation.data;
  const payloadHash = computeIncidentPayloadHash(data);
  const refGenerator = options.generateReference ?? (() => generateIncidentReference());

  // Re-verify active workspace and active requesting business inside tx
  const [activeBusiness] = await tx
    .select({ id: businesses.id })
    .from(businesses)
    .innerJoin(workspaces, eq(businesses.workspaceId, workspaces.id))
    .where(
      and(
        eq(businesses.workspaceId, ctx.workspaceId),
        eq(businesses.id, ctx.businessId),
        eq(businesses.active, true),
        isNull(workspaces.archivedAt),
      ),
    )
    .limit(1);

  if (!activeBusiness) {
    throw new ForbiddenError(
      "Active workspace and requesting business required to create incidents",
      "INACTIVE_WORKSPACE_OR_BUSINESS",
    );
  }

  // Transaction-scoped advisory lock scoped to workspace + business + submissionId
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('sparvia_inc_create'), hashtext(${`${ctx.workspaceId}:${ctx.businessId}:${data.clientSubmissionId}`}))`,
  );

  const existingRows = await tx
    .select({
      incident: incidents,
      eventPayload: incidentEvents.payload,
    })
    .from(incidentEvents)
    .innerJoin(
      incidents,
      and(
        eq(incidentEvents.workspaceId, incidents.workspaceId),
        eq(incidentEvents.incidentId, incidents.id),
      ),
    )
    .where(
      and(
        eq(incidentEvents.workspaceId, ctx.workspaceId),
        eq(incidents.requestingBusinessId, ctx.businessId),
        eq(incidentEvents.eventType, "incident_created"),
        sql`${incidentEvents.payload}->>'submissionId' = ${data.clientSubmissionId}`,
      ),
    )
    .limit(1);

  if (existingRows.length === 1) {
    const existing = existingRows[0];
    if (existing.eventPayload.payloadHash !== payloadHash) {
      throw new ConflictError(
        "This submission identifier was already used for a different emergency request.",
        "IDEMPOTENCY_KEY_CONFLICT",
      );
    }

    return {
      status: "existing",
      incident: existing.incident,
    };
  }

  let createdIncident: IncidentRecord | undefined;

  for (let attempt = 0; attempt < MAX_REFERENCE_ATTEMPTS; attempt += 1) {
    const reference = refGenerator(attempt);
    const savepoint = `sp_inc_ref_${attempt}`;
    await tx.execute(sql.raw(`SAVEPOINT ${savepoint}`));

    try {
      const [inserted] = await tx
        .insert(incidents)
        .values({
          workspaceId: ctx.workspaceId,
          requestingBusinessId: ctx.businessId,
          reference,
          createdBy: ctx.clerkUserId,
          componentName: data.componentName,
          machineName: data.machineName,
          productionLine: data.productionLine,
          description: data.description,
          category: data.category,
          manufacturer: data.manufacturer,
          partNumber: data.partNumber,
          normalisedPartNumber: data.normalisedPartNumber,
          technicalSpecs: data.technicalSpecs,
          quantity: data.quantity,
          urgency: data.urgency,
          collectionPreference: data.collectionPreference,
          acceptAlternatives: data.acceptAlternatives,
          downtimeRatePaise: data.downtimeRatePaise,
          requiredBy: data.requiredBy,
          downtimeStartedAt: data.downtimeStartedAt,
          status: "open",
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await tx.execute(sql.raw(`RELEASE SAVEPOINT ${savepoint}`));
      createdIncident = inserted;
      break;
    } catch (err) {
      await tx.execute(sql.raw(`ROLLBACK TO SAVEPOINT ${savepoint}`));
      await tx.execute(sql.raw(`RELEASE SAVEPOINT ${savepoint}`));
      const pgErr = getPgErrorDetails(err);
      if (
        pgErr.code === "23505" &&
        pgErr.constraint === "incidents_workspace_reference_uidx" &&
        attempt < MAX_REFERENCE_ATTEMPTS - 1
      ) {
        continue;
      }
      throw err;
    }
  }

  if (!createdIncident) {
    throw new ConflictError(
      "Unable to allocate a unique incident reference; please retry.",
      "REFERENCE_ALLOCATION_FAILED",
    );
  }

  if (options.afterIncidentInsert) {
    await options.afterIncidentInsert();
  }

  await tx.insert(incidentEvents).values({
    workspaceId: ctx.workspaceId,
    incidentId: createdIncident.id,
    actorType: "operator",
    actorId: ctx.clerkUserId,
    eventType: "incident_created",
    payload: {
      submissionId: data.clientSubmissionId,
      payloadHash,
      category: createdIncident.category,
      urgency: createdIncident.urgency,
      quantity: createdIncident.quantity,
    },
    createdAt: now,
  });

  return {
    status: "created",
    incident: createdIncident,
  };
}

export async function createEmergencyIncident(
  ctx: AuthorisedWorkspaceContext,
  rawInput: unknown,
  db: SparviaDatabase = getDb(),
  options: CreateIncidentOptions = {},
): Promise<CreateIncidentResult> {
  assertPermission(ctx.role, "incidents:create");
  return db.transaction((tx) =>
    createEmergencyIncidentInTx(tx, ctx, rawInput, options),
  );
}
