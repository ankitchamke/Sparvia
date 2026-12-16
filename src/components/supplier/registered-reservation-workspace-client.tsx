"use client";

import { useSupplierInbox } from "@/components/shell/supplier-inbox-context";
import {
  ReservationDecisionExperience,
  type ReservationDecisionInitialState,
} from "@/components/supplier/reservation-decision-experience";
import type { ReservationPublicContextDetails } from "@/lib/reservations";

function buildInitialState(detail: {
  canDecide: boolean;
  reservation: ReservationPublicContextDetails;
}): ReservationDecisionInitialState {
  const res = detail.reservation;
  if (
    res.status === "accepted" ||
    res.status === "dispatched" ||
    res.status === "received"
  ) {
    return {
      kind: "already_decided",
      data: {
        status: "already_decided",
        canDecide: false,
        finalStatus: "accepted",
        reservation: {
          reservationId: res.reservationId,
          incidentReference: res.incidentReference,
          requestingBusinessName: res.requestingBusinessName,
          supplierBusinessName: res.supplierBusinessName,
          componentName: res.componentName,
          actualManufacturer: res.actualManufacturer,
          actualPartNumber: res.actualPartNumber,
          quantity: res.quantity,
          agreedTotalPaise: res.agreedTotalPaise,
          proposedCollectionWindowStart: res.proposedCollectionWindowStart,
          proposedCollectionWindowEnd: res.proposedCollectionWindowEnd,
          acceptedAt: res.acceptedAt,
        },
      },
    };
  }

  if (res.status === "declined") {
    return {
      kind: "already_decided",
      data: {
        status: "already_decided",
        canDecide: false,
        finalStatus: "declined",
        reservation: {
          reservationId: res.reservationId,
          incidentReference: res.incidentReference,
          requestingBusinessName: res.requestingBusinessName,
          supplierBusinessName: res.supplierBusinessName,
          componentName: res.componentName,
          actualManufacturer: res.actualManufacturer,
          actualPartNumber: res.actualPartNumber,
          quantity: res.quantity,
          agreedTotalPaise: res.agreedTotalPaise,
          proposedCollectionWindowStart: res.proposedCollectionWindowStart,
          proposedCollectionWindowEnd: res.proposedCollectionWindowEnd,
          acceptedAt: null,
        },
      },
    };
  }

  if (res.status === "cancelled") {
    return { kind: "unavailable", reason: "reservation_cancelled" };
  }

  if (res.status === "expired" || !detail.canDecide) {
    return { kind: "unavailable", reason: "expired" };
  }

  return {
    kind: "active",
    data: {
      status: "active",
      canDecide: true,
      reservation: res,
    },
  };
}

export function RegisteredReservationWorkspaceClient({
  reservationId,
  initialDetail,
}: {
  reservationId: string;
  initialDetail: {
    canDecide: boolean;
    reservation: ReservationPublicContextDetails;
  };
}) {
  const inbox = useSupplierInbox();
  const initialState = buildInitialState(initialDetail);

  return (
    <div className="mx-auto max-w-2xl">
      <ReservationDecisionExperience
        channel="registered_inbox"
        decisionEndpointUrl={`/api/reservations/${encodeURIComponent(reservationId)}/decision`}
        initialState={initialState}
        backHref="/enquiries"
        backLabel="Back to Incoming Enquiries"
        onDecided={() => inbox?.refreshNow({ forceResetDigest: true })}
      />
    </div>
  );
}
