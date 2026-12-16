import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { incidentEvents, offers, reservations } from "@/db/schema";
import type { SparviaTransaction } from "@/server/services/guest-tokens";
import { revokeReservationGuestTokensInTx } from "@/server/services/reservation-tokens";

export interface ExpirePendingReservationsResult {
  expiredCount: number;
  expiredReservationIds: string[];
}

/**
 * Transitions overdue or offer-invalidated `pending` reservations to `expired`,
 * revokes any unused `reservation_decision` guest tokens, and records genuine
 * `reservation_expired` events inside the caller's locked transaction.
 *
 * Strictly preserves already-`accepted`, `dispatched`, or `received` holds.
 * Expects caller to hold row lock on `incidents`.
 */
export async function expireOverduePendingReservationsInTx(
  tx: SparviaTransaction,
  params: {
    workspaceId: string;
    incidentId: string;
    now: Date;
    actorId?: string;
    lockedOffers?: ReadonlyArray<{
      id: string;
      supplierBusinessId: string;
      validUntil: Date;
      withdrawnAt: Date | null;
    }>;
  },
): Promise<ExpirePendingReservationsResult> {
  const { workspaceId, incidentId, now } = params;

  const offerRows =
    params.lockedOffers ??
    (await tx
      .select({
        id: offers.id,
        supplierBusinessId: offers.supplierBusinessId,
        validUntil: offers.validUntil,
        withdrawnAt: offers.withdrawnAt,
      })
      .from(offers)
      .where(
        and(eq(offers.workspaceId, workspaceId), eq(offers.incidentId, incidentId)),
      )
      .orderBy(asc(offers.id))
      .for("update"));

  const offerById = new Map(offerRows.map((o) => [o.id, o]));

  const pendingRows = await tx
    .select({
      id: reservations.id,
      offerId: reservations.offerId,
      decisionDeadline: reservations.decisionDeadline,
    })
    .from(reservations)
    .where(
      and(
        eq(reservations.workspaceId, workspaceId),
        eq(reservations.incidentId, incidentId),
        eq(reservations.status, "pending"),
      ),
    )
    .orderBy(asc(reservations.id))
    .for("update");

  const overdueRows: Array<{
    id: string;
    offerId: string;
    supplierBusinessId: string;
    reason:
      | "decision_deadline_elapsed"
      | "offer_validity_elapsed"
      | "offer_withdrawn";
  }> = [];

  for (const row of pendingRows) {
    const offer = offerById.get(row.offerId);
    if (!offer) continue;

    if (row.decisionDeadline.getTime() <= now.getTime()) {
      overdueRows.push({
        id: row.id,
        offerId: row.offerId,
        supplierBusinessId: offer.supplierBusinessId,
        reason: "decision_deadline_elapsed",
      });
    } else if (offer.withdrawnAt !== null) {
      overdueRows.push({
        id: row.id,
        offerId: row.offerId,
        supplierBusinessId: offer.supplierBusinessId,
        reason: "offer_withdrawn",
      });
    } else if (offer.validUntil.getTime() <= now.getTime()) {
      overdueRows.push({
        id: row.id,
        offerId: row.offerId,
        supplierBusinessId: offer.supplierBusinessId,
        reason: "offer_validity_elapsed",
      });
    }
  }

  if (overdueRows.length === 0) {
    return { expiredCount: 0, expiredReservationIds: [] };
  }

  const overdueIds = overdueRows.map((r) => r.id);
  await tx
    .update(reservations)
    .set({ status: "expired" })
    .where(
      and(
        eq(reservations.workspaceId, workspaceId),
        eq(reservations.incidentId, incidentId),
        inArray(reservations.id, overdueIds),
        eq(reservations.status, "pending"),
      ),
    );

  const actorId = params.actorId ?? "system:reservation-expiry";
  for (const row of overdueRows) {
    await revokeReservationGuestTokensInTx(tx, {
      workspaceId,
      incidentId,
      reservationId: row.id,
      supplierBusinessId: row.supplierBusinessId,
      actorType: "system",
      actorId,
      reason: "reservation_expired",
      now,
    });

    await tx.insert(incidentEvents).values({
      workspaceId,
      incidentId,
      actorType: "system",
      actorId,
      eventType: "reservation_expired",
      payload: {
        reservationId: row.id,
        offerId: row.offerId,
        supplierBusinessId: row.supplierBusinessId,
        reason: row.reason,
        expiredAt: now.toISOString(),
      },
      createdAt: now,
    });
  }

  return {
    expiredCount: overdueRows.length,
    expiredReservationIds: overdueIds,
  };
}
