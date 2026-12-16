import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, type SparviaDatabase } from "@/db";
import {
  businesses,
  enquiries,
  incidents,
  offers,
  workspaces,
} from "@/db/schema";
import { formatCategoryLabel } from "@/lib/incidents";
import {
  classifySupplierInboxEnquiry,
  compareSupplierInboxItems,
  filterSupplierInboxItems,
  type SupplierEnquiryDetailViewDto,
  type SupplierInboxCounts,
  type SupplierInboxFilter,
  type SupplierInboxItemDto,
  type SupplierInboxListResponseDto,
  type SupplierInboxSummaryDto,
} from "@/lib/supplier-inbox";
import { AuthHttpError, NotFoundError } from "@/server/auth/errors";
import { assertPermission } from "@/server/auth/permissions";
import type { AuthorisedWorkspaceContext } from "@/server/auth/workspace";
import {
  GuestResponseValidationError,
} from "@/server/services/guest-responses";
import { GuestTokenError } from "@/server/services/guest-tokens";

const UuidSchema = z.string().uuid();
const requestingBusinesses = alias(businesses, "requesting_business");
const supplierBusinesses = alias(businesses, "supplier_business");

export const SUPPLIER_INBOX_NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

interface RawAssignedEnquiryRow {
  enquiryId: string;
  enquiryStatus:
    | "prepared"
    | "awaiting_response"
    | "responded"
    | "expired"
    | "cancelled";
  responseKind: "exact" | "alternative" | "unavailable" | null;
  preparedAt: Date;
  openedAt: Date | null;
  respondedAt: Date | null;
  expiresAt: Date;
  incidentReference: string;
  incidentStatus: string;
  incidentVersion: number;
  componentName: string;
  category: string;
  manufacturer: string | null;
  partNumber: string | null;
  quantity: number;
  urgency: "normal" | "critical";
  requiredBy: Date;
  collectionPreference: "collection" | "delivery" | "either";
  acceptAlternatives: boolean;
  requestingBusinessName: string;
  supplierBusinessName: string;
}

function buildInboxSyncDigest(
  rows: readonly RawAssignedEnquiryRow[],
  now: Date,
): string {
  const sorted = [...rows].sort((a, b) =>
    a.enquiryId.localeCompare(b.enquiryId),
  );
  const hash = createHash("sha256");

  for (const row of sorted) {
    const classification = classifySupplierInboxEnquiry(
      {
        enquiryStatus: row.enquiryStatus,
        incidentStatus: row.incidentStatus,
        respondedAt: row.respondedAt,
        expiresAt: row.expiresAt,
      },
      now,
    );

    hash.update(
      [
        row.enquiryId,
        row.enquiryStatus,
        classification.derivedStatus,
        row.openedAt?.toISOString() ?? "",
        row.respondedAt?.toISOString() ?? "",
        row.expiresAt.toISOString(),
        row.incidentStatus,
        String(row.incidentVersion),
      ].join("|"),
    );
    hash.update("\n");
  }

  return hash.digest("hex");
}

async function queryAssignedEnquiryRows(
  ctx: AuthorisedWorkspaceContext,
  db: SparviaDatabase,
): Promise<RawAssignedEnquiryRow[]> {
  return db
    .select({
      enquiryId: enquiries.id,
      enquiryStatus: enquiries.status,
      responseKind: enquiries.responseKind,
      preparedAt: enquiries.preparedAt,
      openedAt: enquiries.openedAt,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
      incidentReference: incidents.reference,
      incidentStatus: incidents.status,
      incidentVersion: incidents.version,
      componentName: incidents.componentName,
      category: incidents.category,
      manufacturer: incidents.manufacturer,
      partNumber: incidents.partNumber,
      quantity: incidents.quantity,
      urgency: incidents.urgency,
      requiredBy: incidents.requiredBy,
      collectionPreference: incidents.collectionPreference,
      acceptAlternatives: incidents.acceptAlternatives,
      requestingBusinessName: requestingBusinesses.name,
      supplierBusinessName: supplierBusinesses.name,
    })
    .from(enquiries)
    .innerJoin(
      workspaces,
      and(
        eq(enquiries.workspaceId, workspaces.id),
        isNull(workspaces.archivedAt),
      ),
    )
    .innerJoin(
      incidents,
      and(
        eq(enquiries.workspaceId, incidents.workspaceId),
        eq(enquiries.incidentId, incidents.id),
      ),
    )
    .innerJoin(
      requestingBusinesses,
      and(
        eq(incidents.workspaceId, requestingBusinesses.workspaceId),
        eq(incidents.requestingBusinessId, requestingBusinesses.id),
        eq(requestingBusinesses.active, true),
      ),
    )
    .innerJoin(
      supplierBusinesses,
      and(
        eq(enquiries.workspaceId, supplierBusinesses.workspaceId),
        eq(enquiries.supplierBusinessId, supplierBusinesses.id),
        eq(supplierBusinesses.active, true),
      ),
    )
    .where(
      and(
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(enquiries.supplierBusinessId, ctx.businessId),
      ),
    );
}

function buildInboxClassificationSummary(
  rows: readonly RawAssignedEnquiryRow[],
  now: Date,
): {
  summary: SupplierInboxSummaryDto;
  allItems: SupplierInboxItemDto[];
} {
  const counts: SupplierInboxCounts = {
    needsResponse: 0,
    responded: 0,
    expired: 0,
    all: rows.length,
  };

  const allItems: SupplierInboxItemDto[] = rows.map((row) => {
    const classification = classifySupplierInboxEnquiry(
      {
        enquiryStatus: row.enquiryStatus,
        incidentStatus: row.incidentStatus,
        respondedAt: row.respondedAt,
        expiresAt: row.expiresAt,
      },
      now,
    );

    if (classification.derivedStatus === "needs_response") {
      counts.needsResponse += 1;
    } else if (classification.derivedStatus === "responded") {
      counts.responded += 1;
    } else {
      counts.expired += 1;
    }

    return {
      enquiryId: row.enquiryId,
      incidentReference: row.incidentReference,
      requestingBusinessName: row.requestingBusinessName,
      componentName: row.componentName,
      category: row.category,
      categoryLabel: formatCategoryLabel(row.category),
      manufacturer: row.manufacturer,
      partNumber: row.partNumber,
      quantity: row.quantity,
      urgency: row.urgency,
      requiredBy: row.requiredBy.toISOString(),
      collectionPreference: row.collectionPreference,
      acceptAlternatives: row.acceptAlternatives,
      enquiryStatus: row.enquiryStatus,
      derivedStatus: classification.derivedStatus,
      isActionable: classification.isActionable,
      responseKind: row.responseKind,
      preparedAt: row.preparedAt.toISOString(),
      openedAt: row.openedAt?.toISOString() ?? null,
      respondedAt: row.respondedAt?.toISOString() ?? null,
      expiresAt: row.expiresAt.toISOString(),
    };
  });

  allItems.sort(compareSupplierInboxItems);

  return {
    summary: {
      actionableCount: counts.needsResponse,
      counts,
      syncDigest: buildInboxSyncDigest(rows, now),
      evaluatedAt: now.toISOString(),
    },
    allItems,
  };
}

/**
 * Counts strictly actionable enquiries currently assigned to the authenticated
 * business in its active workspace (shared source with the inbox list).
 */
export async function getAssignedEnquiryCount(
  ctx: AuthorisedWorkspaceContext,
  db: SparviaDatabase = getDb(),
  options: { now?: Date } = {},
): Promise<number> {
  const summary = await getSupplierInboxSummary(ctx, db, options);
  return summary.actionableCount;
}

/**
 * Lightweight assigned-enquiry summary and sync fingerprint used by shared
 * workspace navigation polling without exposing incident or offer lists.
 */
export async function getSupplierInboxSummary(
  ctx: AuthorisedWorkspaceContext,
  db: SparviaDatabase = getDb(),
  options: { now?: Date } = {},
): Promise<SupplierInboxSummaryDto> {
  assertPermission(ctx.role, "enquiries:view_assigned");
  const now = options.now ?? new Date();
  const rows = await queryAssignedEnquiryRows(ctx, db);
  return buildInboxClassificationSummary(rows, now).summary;
}

/**
 * Returns assigned enquiries strictly scoped to the authenticated supplier's
 * business within the active workspace, ordered by operational urgency.
 */
export async function getSupplierInboxData(
  ctx: AuthorisedWorkspaceContext,
  options: { filter?: SupplierInboxFilter; now?: Date } = {},
  db: SparviaDatabase = getDb(),
): Promise<SupplierInboxListResponseDto> {
  assertPermission(ctx.role, "enquiries:view_assigned");
  const now = options.now ?? new Date();
  const filter = options.filter ?? "needs_response";
  const rows = await queryAssignedEnquiryRows(ctx, db);
  const { summary, allItems } = buildInboxClassificationSummary(rows, now);

  return {
    ...summary,
    items: filterSupplierInboxItems(allItems, filter),
  };
}

/**
 * Returns a strict allowlist view of a single enquiry assigned to the
 * authenticated supplier's business for `/enquiries/[id]`.
 *
 * Never exposes downtime costs, candidate ranking signals, competing suppliers,
 * competing offers, or guest credentials.
 */
export async function getSupplierEnquiryDetail(
  ctx: AuthorisedWorkspaceContext,
  enquiryId: string,
  db: SparviaDatabase = getDb(),
  options: { now?: Date } = {},
): Promise<SupplierEnquiryDetailViewDto> {
  assertPermission(ctx.role, "enquiries:view_assigned");

  const parsedId = UuidSchema.safeParse(enquiryId);
  if (!parsedId.success) {
    throw new NotFoundError("Enquiry not found");
  }

  const now = options.now ?? new Date();

  const [row] = await db
    .select({
      enquiryId: enquiries.id,
      enquiryStatus: enquiries.status,
      responseKind: enquiries.responseKind,
      openedAt: enquiries.openedAt,
      respondedAt: enquiries.respondedAt,
      expiresAt: enquiries.expiresAt,
      incidentReference: incidents.reference,
      incidentStatus: incidents.status,
      componentName: incidents.componentName,
      category: incidents.category,
      manufacturer: incidents.manufacturer,
      partNumber: incidents.partNumber,
      technicalSpecs: incidents.technicalSpecs,
      quantity: incidents.quantity,
      requiredBy: incidents.requiredBy,
      collectionPreference: incidents.collectionPreference,
      acceptAlternatives: incidents.acceptAlternatives,
      requestingBusinessName: requestingBusinesses.name,
      supplierBusinessName: supplierBusinesses.name,
    })
    .from(enquiries)
    .innerJoin(
      workspaces,
      and(
        eq(enquiries.workspaceId, workspaces.id),
        isNull(workspaces.archivedAt),
      ),
    )
    .innerJoin(
      incidents,
      and(
        eq(enquiries.workspaceId, incidents.workspaceId),
        eq(enquiries.incidentId, incidents.id),
      ),
    )
    .innerJoin(
      requestingBusinesses,
      and(
        eq(incidents.workspaceId, requestingBusinesses.workspaceId),
        eq(incidents.requestingBusinessId, requestingBusinesses.id),
        eq(requestingBusinesses.active, true),
      ),
    )
    .innerJoin(
      supplierBusinesses,
      and(
        eq(enquiries.workspaceId, supplierBusinesses.workspaceId),
        eq(enquiries.supplierBusinessId, supplierBusinesses.id),
        eq(supplierBusinesses.active, true),
      ),
    )
    .where(
      and(
        eq(enquiries.id, parsedId.data),
        eq(enquiries.workspaceId, ctx.workspaceId),
        eq(enquiries.supplierBusinessId, ctx.businessId),
      ),
    )
    .limit(1);

  if (!row) {
    throw new NotFoundError("Enquiry not found");
  }

  const enquirySummary = {
    enquiryId: row.enquiryId,
    reference: row.incidentReference,
    requestingBusinessName: row.requestingBusinessName,
    supplierBusinessName: row.supplierBusinessName,
    componentName: row.componentName,
    categoryLabel: formatCategoryLabel(row.category),
    expiresAt: row.expiresAt.toISOString(),
  };

  const classification = classifySupplierInboxEnquiry(
    {
      enquiryStatus: row.enquiryStatus,
      incidentStatus: row.incidentStatus,
      respondedAt: row.respondedAt,
      expiresAt: row.expiresAt,
    },
    now,
  );

  if (classification.derivedStatus === "responded") {
    const [latestOffer] =
      row.responseKind === "exact" || row.responseKind === "alternative"
        ? await db
            .select({
              validUntil: offers.validUntil,
              reviewStatus: offers.reviewStatus,
              physicalStockConfirmed: offers.physicalStockConfirmed,
            })
            .from(offers)
            .where(
              and(
                eq(offers.workspaceId, ctx.workspaceId),
                eq(offers.enquiryId, row.enquiryId),
                eq(offers.supplierBusinessId, ctx.businessId),
              ),
            )
            .orderBy(desc(offers.confirmedAt))
            .limit(1)
        : [];

    const responseKind = row.responseKind ?? "unavailable";

    return {
      status: "already_submitted",
      canRespond: false,
      reason: "already_responded",
      enquirySummary,
      receipt: {
        status: "responded",
        responseKind,
        respondedAt: (row.respondedAt ?? now).toISOString(),
        reviewStatus: latestOffer ? latestOffer.reviewStatus : null,
        offerValidUntil: latestOffer
          ? latestOffer.validUntil.toISOString()
          : null,
        physicalStockConfirmed: latestOffer
          ? latestOffer.physicalStockConfirmed
          : null,
        requestedIdentifiersMatchedOrUnknown: null,
      },
    };
  }

  if (classification.derivedStatus === "closed") {
    return {
      status: "unavailable",
      canRespond: false,
      reason:
        row.enquiryStatus === "cancelled"
          ? "enquiry_cancelled"
          : "incident_closed",
      enquirySummary,
    };
  }

  if (classification.derivedStatus === "expired") {
    return {
      status: "expired",
      canRespond: false,
      reason: "expired",
      enquirySummary,
    };
  }

  return {
    status: "active",
    canRespond: true,
    enquiryId: row.enquiryId,
    openedAt: row.openedAt?.toISOString() ?? null,
    enquiry: {
      reference: row.incidentReference,
      requestingBusinessName: row.requestingBusinessName,
      supplierBusinessName: row.supplierBusinessName,
      componentName: row.componentName,
      category: row.category,
      categoryLabel: formatCategoryLabel(row.category),
      manufacturer: row.manufacturer,
      partNumber: row.partNumber,
      technicalSpecs: row.technicalSpecs,
      quantity: row.quantity,
      requiredBy: row.requiredBy.toISOString(),
      collectionPreference: row.collectionPreference,
      acceptAlternatives: row.acceptAlternatives,
      enquiryExpiresAt: row.expiresAt.toISOString(),
      enquiryStatus:
        row.enquiryStatus === "awaiting_response"
          ? "awaiting_response"
          : "prepared",
    },
  };
}

export function toSupplierInboxErrorResponse(error: unknown): NextResponse {
  if (error instanceof GuestResponseValidationError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        fieldErrors: error.fieldErrors,
      },
      { status: error.status, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
    );
  }

  if (error instanceof GuestTokenError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
      },
      { status: error.status, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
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
        : {
            error: error.message,
            code: error.code,
          },
      { status: error.status, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
    );
  }

  return NextResponse.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    { status: 500, headers: SUPPLIER_INBOX_NO_STORE_HEADERS },
  );
}
